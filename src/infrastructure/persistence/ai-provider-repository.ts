import * as path from 'node:path';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { resolveWorkspacePath } from '../../shared/runtime/paths.js';
import { ConflictError, NotFoundError, ServiceUnavailableError } from '../../lib/errors.js';
import {
    createProviderStorage,
    JsonProviderStorage,
    type ProviderStorage,
} from './provider-storage.js';
import type { GenericImageAdapterSpec } from '../../lib/ai/image-providers/generic-http.js';

/** A preset id from the provider catalog (e.g. 'groq'), or a custom slug. */
export type AiProviderKind = string;
export type AiProviderStatus = 'unknown' | 'healthy' | 'degraded' | 'failed';

/**
 * One credential (API key) belonging to a provider. A provider may hold many so
 * a rate-limited or exhausted key can be rotated out without editing the record.
 */
export type ProviderCredentialRecord = {
    id: string;
    encryptedValue: string;
    hint: string;
    label?: string;
    status: 'active' | 'cooldown';
    cooldownUntil?: string;
    lastUsedAt?: string;
    lastError?: string;
    useCount: number;
    createdAt: string;
};

export type PublicCredential = Omit<ProviderCredentialRecord, 'encryptedValue'>;

/**
 * Cached result of a free image-capability discovery on a router (FreeLLMAPI
 * and forks). Stored so ranking does not re-probe on every scene; a successful
 * image test stamps `verifiedAt`, which is the only proof of generation.
 */
export type StoredImageSupport = {
    endpoint: 'supported' | 'unsupported' | 'unknown';
    /** Image-generator model ids the router listed (never vision/chat ids). */
    models: string[];
    /** The images route accepts `model: "auto"`. */
    autoModel: boolean;
    checkedAt: string;
    verifiedAt?: string;
    error?: string;
};

export type AiProviderRecord = {
    id: string;
    name: string;
    kind: AiProviderKind;
    baseUrl: string;
    model: string;
    enabled: boolean;
    isDefault: boolean;
    credentials: ProviderCredentialRecord[];
    models: string[];
    status: AiProviderStatus;
    /** Optional data-driven image adapter (see image-providers/generic-http.ts). */
    imageAdapter?: GenericImageAdapterSpec;
    /** Cached, free image-capability discovery for OpenAI-compatible routers. */
    imageSupport?: StoredImageSupport;
    /** Rotation order: lower numbers are tried first. */
    priority?: number;
    autoModel?: boolean;
    modelRotation?: boolean;
    routingMode?: 'inherit' | 'round-robin' | 'auto-routing';
    maxAttempts?: number;
    timeoutMs?: number;
    fallbackProviderIds?: string[];
    excludedModels?: string[];
    excludedUntil?: string;
    lastUsedAt?: string;
    modelCursor?: number;
    stats?: ProviderStats;
    lastTestAt?: string;
    lastError?: string;
    createdAt: string;
    updatedAt: string;
};

export type ProviderStats = {
    requests: number;
    successes: number;
    failures: number;
    totalDurationMs: number;
    lastModel?: string;
    lastUsedAt?: string;
};

type PublicProvider = Omit<AiProviderRecord, 'credentials'> & {
    hasApiKey: boolean;
    apiKeyHint?: string;
    credentials: PublicCredential[];
};
export type AiProviderUpdate = Partial<Omit<AiProviderRecord, 'credentials'>> & { apiKey?: string };

const PROVIDERS_FILE = resolveWorkspacePath('catalog', 'ai-providers.json');
function providersDbPath(): string {
    const override = process.env.AI_PROVIDER_DB_PATH?.trim();
    if (!override) return resolveWorkspacePath('catalog', 'ai-providers.db');
    return path.isAbsolute(override) ? override : resolveWorkspacePath(override);
}
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

function credentialCooldownMs(): number {
    const raw = Number(process.env.AI_PROVIDER_KEY_COOLDOWN_MS ?? 60000);
    if (!Number.isFinite(raw)) return 60000;
    return Math.min(3_600_000, Math.max(1000, Math.round(raw)));
}

function encryptionKey(): Buffer {
    const raw = process.env.AI_PROVIDER_ENCRYPTION_KEY?.trim();
    if (!raw) {
        throw new ServiceUnavailableError('AI_PROVIDER_ENCRYPTION_KEY must be configured before saving provider credentials.');
    }
    return createHash('sha256').update(raw).digest();
}

function encrypt(value: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, encryptionKey(), iv);
    const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url');
}

function decrypt(value: string): string {
    const packed = Buffer.from(value, 'base64url');
    if (packed.length <= IV_BYTES + TAG_BYTES) throw new Error('Invalid encrypted provider credential.');
    const decipher = createDecipheriv(ALGORITHM, encryptionKey(), packed.subarray(0, IV_BYTES));
    decipher.setAuthTag(packed.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([decipher.update(packed.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString('utf8');
}

function hintFor(value: string): string {
    return `••••${value.slice(-4)}`;
}

function newCredential(value: string, label?: string): ProviderCredentialRecord {
    return {
        id: `cred_${Date.now()}_${randomBytes(4).toString('hex')}`,
        encryptedValue: encrypt(value),
        hint: hintFor(value),
        label: label?.trim() || undefined,
        status: 'active',
        useCount: 0,
        createdAt: new Date().toISOString(),
    };
}

/**
 * Migration: older records stored a single `encryptedApiKey`. Fold it into the
 * credentials array so nothing is lost and the legacy field leaves disk.
 */
function normalizeRecord(raw: any): AiProviderRecord {
    const credentials: ProviderCredentialRecord[] = Array.isArray(raw?.credentials)
        ? raw.credentials.filter((item: any) => item && typeof item.encryptedValue === 'string')
        : [];
    if (typeof raw?.encryptedApiKey === 'string' && raw.encryptedApiKey) {
        credentials.unshift({
            id: `cred_legacy_${raw.id ?? 'x'}`,
            encryptedValue: raw.encryptedApiKey,
            hint: typeof raw.apiKeyHint === 'string' ? raw.apiKeyHint : '••••',
            status: 'active',
            useCount: 0,
            createdAt: raw.createdAt ?? new Date().toISOString(),
        });
    }
    const { encryptedApiKey: _legacyKey, apiKeyHint: _legacyHint, ...rest } = raw ?? {};
    return { ...rest, credentials } as AiProviderRecord;
}

/**
 * NotFound that names the requested id. A provider id can be stale (the record was
 * recreated or the page cached an old list); naming the id makes that diagnosable
 * from the UI without exposing any secret.
 */
function providerNotFound(id: string): NotFoundError {
    return new NotFoundError(`AI provider not found: ${id}. Refresh the provider list and retry.`);
}

function publicCredential(credential: ProviderCredentialRecord): PublicCredential {
    const { encryptedValue, ...safe } = credential;
    return safe;
}

function publicRecord(record: AiProviderRecord): PublicProvider {
    const credentials = (record.credentials ?? []).map(publicCredential);
    return {
        ...record,
        credentials,
        hasApiKey: credentials.length > 0,
        apiKeyHint: credentials[0]?.hint,
    };
}

/**
 * Order credentials for the next attempt: keys that are not cooling down, least
 * recently used first (never-used keys first), then least used. Pure and
 * exported so rotation policy is unit-testable without touching disk.
 */
export function orderCredentialsForUse(
    credentials: ProviderCredentialRecord[],
    nowMs: number = Date.now(),
): ProviderCredentialRecord[] {
    const available = credentials.filter((credential) => {
        if (credential.status !== 'cooldown') return true;
        return credential.cooldownUntil ? Date.parse(credential.cooldownUntil) <= nowMs : true;
    });
    return [...available].sort((left, right) => {
        const leftUsed = left.lastUsedAt ? Date.parse(left.lastUsedAt) : 0;
        const rightUsed = right.lastUsedAt ? Date.parse(right.lastUsedAt) : 0;
        if (leftUsed !== rightUsed) return leftUsed - rightUsed;
        if (left.useCount !== right.useCount) return left.useCount - right.useCount;
        return left.createdAt.localeCompare(right.createdAt);
    });
}

export class AiProviderRepository {
    private readonly storage: ProviderStorage;

    /**
     * A path keeps the JSON backend (and stays the default for tests); passing a
     * storage instance or nothing lets `AI_PROVIDER_STORAGE` choose the backend.
     */
    constructor(target?: string | ProviderStorage) {
        if (typeof target === 'string') {
            this.storage = new JsonProviderStorage(target, normalizeRecord);
        } else {
            this.storage = target ?? createProviderStorage({
                filePath: PROVIDERS_FILE,
                dbPath: providersDbPath(),
                normalize: normalizeRecord,
            });
        }
    }

    all(): PublicProvider[] { return this.storage.read().map(publicRecord); }

    get(id: string): AiProviderRecord {
        const record = this.storage.read().find((item) => item.id === id);
        if (!record) throw providerNotFound(id);
        return record;
    }

    getDefault(): AiProviderRecord | undefined {
        return this.storage.read().find((item) => item.enabled && item.isDefault);
    }

    /** Run a read-modify-write cycle under the storage lock (throws abort the write). */
    private mutate<T>(run: (records: AiProviderRecord[]) => T): T {
        return this.storage.transaction(run);
    }

    create(input: {
        name: string; kind: AiProviderKind; baseUrl: string; model: string; apiKey?: string;
        enabled?: boolean; isDefault?: boolean; imageAdapter?: GenericImageAdapterSpec;
        priority?: number; autoModel?: boolean; modelRotation?: boolean;
        routingMode?: 'inherit' | 'round-robin' | 'auto-routing'; maxAttempts?: number;
        timeoutMs?: number; fallbackProviderIds?: string[]; excludedModels?: string[]; models?: string[];
    }): PublicProvider {
        return this.mutate((records) => {
            if (records.some((item) => item.name.trim().toLowerCase() === input.name.trim().toLowerCase())) {
                throw new ConflictError('An AI provider with this name already exists.');
            }
            const now = new Date().toISOString();
            const record: AiProviderRecord = {
                id: `ai_${Date.now()}_${randomBytes(4).toString('hex')}`,
                name: input.name.trim(), kind: input.kind, baseUrl: input.baseUrl.trim(), model: input.model.trim(),
                enabled: input.enabled !== false, isDefault: Boolean(input.isDefault),
                credentials: input.apiKey ? [newCredential(input.apiKey)] : [],
                models: input.models ?? [], status: 'unknown', createdAt: now, updatedAt: now,
                priority: input.priority ?? records.length + 1,
                stats: { requests: 0, successes: 0, failures: 0, totalDurationMs: 0 },
            };
            if (input.autoModel !== undefined) record.autoModel = input.autoModel;
            if (input.modelRotation !== undefined) record.modelRotation = input.modelRotation;
            if (input.routingMode) record.routingMode = input.routingMode;
            if (input.maxAttempts !== undefined) record.maxAttempts = input.maxAttempts;
            if (input.timeoutMs !== undefined) record.timeoutMs = input.timeoutMs;
            if (input.fallbackProviderIds) record.fallbackProviderIds = input.fallbackProviderIds;
            if (input.excludedModels) record.excludedModels = input.excludedModels;
            if (input.imageAdapter) record.imageAdapter = input.imageAdapter;
            if (record.isDefault) records.forEach((item) => { item.isDefault = false; });
            records.push(record);
            return publicRecord(record);
        });
    }

    update(id: string, patch: AiProviderUpdate): PublicProvider {
        return this.mutate((records) => {
            const index = records.findIndex((item) => item.id === id);
            if (index < 0) throw providerNotFound(id);
            const current = records[index];
            const { apiKey, ...safePatch } = patch;
            const next = { ...current, ...safePatch, updatedAt: new Date().toISOString() } as AiProviderRecord;
            if (apiKey !== undefined) {
                if (!apiKey) {
                    next.credentials = [];
                } else if (next.credentials.length === 0) {
                    next.credentials = [newCredential(apiKey)];
                } else {
                    // Replace the primary key in place; extra keys are managed explicitly.
                    next.credentials = [
                        { ...newCredential(apiKey), id: next.credentials[0].id, label: next.credentials[0].label, createdAt: next.credentials[0].createdAt },
                        ...next.credentials.slice(1),
                    ];
                }
            }
            if (next.isDefault) records.forEach((item) => { item.isDefault = item.id === id; });
            records[index] = next;
            return publicRecord(next);
        });
    }

    remove(id: string): void {
        this.mutate((records) => {
            const index = records.findIndex((item) => item.id === id);
            if (index < 0) throw providerNotFound(id);
            records.splice(index, 1);
        });
    }

    /** Full credential records (still encrypted) in rotation order. */
    credentials(id: string): ProviderCredentialRecord[] {
        return orderCredentialsForUse(this.get(id).credentials ?? []);
    }

    listCredentials(id: string): PublicCredential[] {
        return (this.get(id).credentials ?? []).map(publicCredential);
    }

    addCredential(id: string, apiKey: string, label?: string): PublicCredential {
        return this.mutate((records) => {
            const index = records.findIndex((item) => item.id === id);
            if (index < 0) throw providerNotFound(id);
            const value = apiKey.trim();
            if (!value) throw new ConflictError('Credential cannot be empty.');
            const credential = newCredential(value, label);
            records[index] = {
                ...records[index],
                credentials: [...(records[index].credentials ?? []), credential],
                updatedAt: new Date().toISOString(),
            };
            return publicCredential(credential);
        });
    }

    removeCredential(id: string, credentialId: string): void {
        this.mutate((records) => {
            const index = records.findIndex((item) => item.id === id);
            if (index < 0) throw providerNotFound(id);
            const existing = records[index].credentials ?? [];
            const remaining = existing.filter((credential) => credential.id !== credentialId);
            if (remaining.length === existing.length) throw new NotFoundError('Provider credential not found.');
            records[index] = { ...records[index], credentials: remaining, updatedAt: new Date().toISOString() };
        });
    }

    /** Record the outcome of using one credential; failures trigger a cooldown. */
    markCredentialResult(id: string, credentialId: string, ok: boolean, error?: string): void {
        this.mutate((records) => {
            const index = records.findIndex((item) => item.id === id);
            if (index < 0) return;
            const credentials = (records[index].credentials ?? []).map((credential) => {
                if (credential.id !== credentialId) return credential;
                const now = new Date();
                return ok
                    ? { ...credential, status: 'active' as const, cooldownUntil: undefined, lastError: undefined, lastUsedAt: now.toISOString(), useCount: credential.useCount + 1 }
                    : {
                          ...credential,
                          status: 'cooldown' as const,
                          cooldownUntil: new Date(now.getTime() + credentialCooldownMs()).toISOString(),
                          lastUsedAt: now.toISOString(),
                          lastError: (error ?? 'request failed').slice(0, 300),
                          useCount: credential.useCount + 1,
                      };
            });
            records[index] = { ...records[index], credentials };
        });
    }

    /** Credential id + decrypted value pairs in rotation order. */
    secretEntries(id: string): { credentialId: string; value: string }[] {
        return this.credentials(id).map((credential) => ({
            credentialId: credential.id,
            value: decrypt(credential.encryptedValue),
        }));
    }

    /** Decrypted keys in rotation order (active/cooldown-expired only). */
    secrets(id: string): string[] {
        return this.credentials(id).map((credential) => decrypt(credential.encryptedValue));
    }

    /** Decrypted primary key, or undefined when the provider has none. */
    secret(id: string): string | undefined {
        const [first] = this.secrets(id);
        return first;
    }

    find(id: string): AiProviderRecord | undefined {
        return this.storage.read().find((item) => item.id === id);
    }

    reorder(ids: string[]): PublicProvider[] {
        return this.mutate((records) => {
            const order = new Map(ids.map((id, index) => [id, index + 1]));
            records.forEach((record) => {
                const next = order.get(record.id);
                if (next) record.priority = next;
            });
            return records
                .sort((left, right) => (left.priority ?? 999) - (right.priority ?? 999))
                .map(publicRecord);
        });
    }

    recordSuccess(id: string, info: { model: string; latencyMs: number }): void {
        this.mutate((records) => {
            const record = records.find((item) => item.id === id);
            if (!record) return;
            const now = new Date().toISOString();
            const stats = record.stats ?? { requests: 0, successes: 0, failures: 0, totalDurationMs: 0 };
            record.stats = {
                ...stats,
                requests: stats.requests + 1,
                successes: stats.successes + 1,
                totalDurationMs: stats.totalDurationMs + Math.max(0, Math.round(info.latencyMs)),
                lastModel: info.model,
                lastUsedAt: now,
            };
            record.status = 'healthy';
            record.lastUsedAt = now;
            record.lastError = undefined;
            record.updatedAt = now;
        });
    }

    recordFailure(id: string, error: string): void {
        this.mutate((records) => {
            const record = records.find((item) => item.id === id);
            if (!record) return;
            const now = new Date().toISOString();
            const stats = record.stats ?? { requests: 0, successes: 0, failures: 0, totalDurationMs: 0 };
            record.stats = {
                ...stats,
                requests: stats.requests + 1,
                failures: stats.failures + 1,
                lastUsedAt: now,
            };
            record.status = 'failed';
            record.lastError = error.slice(0, 500);
            record.updatedAt = now;
        });
    }

    advanceModel(id: string, models: string[]): void {
        if (models.length < 2) return;
        this.mutate((records) => {
            const record = records.find((item) => item.id === id);
            if (!record) return;
            record.modelCursor = ((record.modelCursor ?? 0) + 1) % models.length;
            record.updatedAt = new Date().toISOString();
        });
    }

    excludeFor(id: string, ms: number): PublicProvider {
        return this.mutate((records) => {
            const record = records.find((item) => item.id === id);
            if (!record) throw providerNotFound(id);
            record.excludedUntil = new Date(Date.now() + Math.max(1000, ms)).toISOString();
            record.updatedAt = new Date().toISOString();
            return publicRecord(record);
        });
    }

    clearExclusion(id: string): PublicProvider {
        return this.mutate((records) => {
            const record = records.find((item) => item.id === id);
            if (!record) throw providerNotFound(id);
            delete record.excludedUntil;
            record.updatedAt = new Date().toISOString();
            return publicRecord(record);
        });
    }
}

export const aiProviderRepository = new AiProviderRepository();
export type { PublicProvider };
