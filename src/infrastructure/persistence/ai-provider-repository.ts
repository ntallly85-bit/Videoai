import * as fs from 'node:fs';
import * as path from 'node:path';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { resolveWorkspacePath } from '../../shared/runtime/paths.js';
import { logInfo } from '../../shared/logging/runtime-logging.js';
import { ConflictError, NotFoundError, ServiceUnavailableError } from '../../lib/errors.js';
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
    lastTestAt?: string;
    lastError?: string;
    createdAt: string;
    updatedAt: string;
};

type PublicProvider = Omit<AiProviderRecord, 'credentials'> & {
    hasApiKey: boolean;
    apiKeyHint?: string;
    credentials: PublicCredential[];
};
export type AiProviderUpdate = Partial<Omit<AiProviderRecord, 'credentials'>> & { apiKey?: string };

const PROVIDERS_FILE = resolveWorkspacePath('catalog', 'ai-providers.json');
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

const LOCK_WAIT_MS = 5000;
const LOCK_STALE_MS = 10000;

function backupPathFor(filePath: string): string {
    return `${filePath}.bak`;
}

function parseRecordsFile(file: string): AiProviderRecord[] | null {
    try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!Array.isArray(parsed)) return null;
        return parsed.filter((item) => item && typeof item.id === 'string').map(normalizeRecord);
    } catch {
        return null;
    }
}

/**
 * Read the catalog, recovering from the previous snapshot when the primary file
 * is unreadable. A corrupt file with no backup raises instead of returning an
 * empty list — silently returning `[]` would let the next write erase every
 * provider and every stored key.
 */
function readRecords(filePath: string): AiProviderRecord[] {
    const primary = parseRecordsFile(filePath);
    if (primary) return primary;
    const backup = parseRecordsFile(backupPathFor(filePath));
    if (backup) {
        logInfo('[PROVIDERS] primary storage unreadable — restored from backup');
        try {
            writeRecords(filePath, backup);
        } catch {
            // keep serving the recovered data even if the rewrite fails
        }
        return backup;
    }
    if (!fs.existsSync(filePath)) return [];
    throw new ServiceUnavailableError('AI provider storage is unreadable and no backup is available; refusing to overwrite it.');
}

/** Durable write: fsync to a unique temp file, snapshot the previous file, rename. */
function writeRecords(filePath: string, records: AiProviderRecord[]): void {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    const fd = fs.openSync(tmp, 'w', 0o600);
    try {
        fs.writeFileSync(fd, JSON.stringify(records, null, 2));
        fs.fsyncSync(fd);
    } finally {
        fs.closeSync(fd);
    }
    if (fs.existsSync(filePath)) {
        try {
            fs.copyFileSync(filePath, backupPathFor(filePath));
        } catch {
            // a missing backup must not block the write
        }
    }
    fs.renameSync(tmp, filePath);
    try { fs.chmodSync(filePath, 0o600); } catch { /* best effort on Windows */ }
}

function sleepSync(ms: number): void {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Serialize read-modify-write cycles across processes with a lock file.
 * Without this, two concurrent requests each read the same snapshot and the
 * last writer silently drops the other's provider (or key).
 */
function withFileLock<T>(filePath: string, run: () => T): T {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const lockPath = `${filePath}.lock`;
    const deadline = Date.now() + LOCK_WAIT_MS;
    let fd: number | null = null;
    while (fd === null) {
        try {
            fd = fs.openSync(lockPath, 'wx', 0o600);
        } catch (error) {
            if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') throw error;
            try {
                if (Date.now() - fs.statSync(lockPath).mtimeMs > LOCK_STALE_MS) {
                    fs.rmSync(lockPath, { force: true });
                    continue;
                }
            } catch {
                continue;
            }
            if (Date.now() > deadline) {
                throw new ServiceUnavailableError('AI provider storage is busy; retry shortly.');
            }
            sleepSync(5);
        }
    }
    try {
        return run();
    } finally {
        try { fs.closeSync(fd); } catch { /* already closed */ }
        try { fs.rmSync(lockPath, { force: true }); } catch { /* lock already gone */ }
    }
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
    constructor(private readonly filePath: string = PROVIDERS_FILE) {}

    all(): PublicProvider[] { return readRecords(this.filePath).map(publicRecord); }

    get(id: string): AiProviderRecord {
        const record = readRecords(this.filePath).find((item) => item.id === id);
        if (!record) throw new NotFoundError('AI provider not found.');
        return record;
    }

    getDefault(): AiProviderRecord | undefined {
        return readRecords(this.filePath).find((item) => item.enabled && item.isDefault);
    }

    /** Run a read-modify-write cycle under the storage lock (throws abort the write). */
    private mutate<T>(run: (records: AiProviderRecord[]) => T): T {
        return withFileLock(this.filePath, () => {
            const records = readRecords(this.filePath);
            const result = run(records);
            writeRecords(this.filePath, records);
            return result;
        });
    }

    create(input: { name: string; kind: AiProviderKind; baseUrl: string; model: string; apiKey?: string; enabled?: boolean; isDefault?: boolean; imageAdapter?: GenericImageAdapterSpec }): PublicProvider {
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
                models: [], status: 'unknown', createdAt: now, updatedAt: now,
            };
            if (input.imageAdapter) record.imageAdapter = input.imageAdapter;
            if (record.isDefault) records.forEach((item) => { item.isDefault = false; });
            records.push(record);
            return publicRecord(record);
        });
    }

    update(id: string, patch: AiProviderUpdate): PublicProvider {
        return this.mutate((records) => {
            const index = records.findIndex((item) => item.id === id);
            if (index < 0) throw new NotFoundError('AI provider not found.');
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
            if (index < 0) throw new NotFoundError('AI provider not found.');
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
            if (index < 0) throw new NotFoundError('AI provider not found.');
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
            if (index < 0) throw new NotFoundError('AI provider not found.');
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
}

export const aiProviderRepository = new AiProviderRepository();
export type { PublicProvider };
