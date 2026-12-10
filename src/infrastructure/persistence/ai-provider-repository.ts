import * as fs from 'node:fs';
import * as path from 'node:path';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { resolveWorkspacePath } from '../../shared/runtime/paths.js';
import { ConflictError, NotFoundError, ServiceUnavailableError } from '../../lib/errors.js';

export type AiProviderKind = 'ollama' | 'gemini' | 'groq' | 'openrouter' | 'cloudflare' | 'sambanova' | 'openai-compatible';
export type AiProviderStatus = 'unknown' | 'healthy' | 'degraded' | 'failed';

export type AiProviderRecord = {
    id: string;
    name: string;
    kind: AiProviderKind;
    baseUrl: string;
    model: string;
    enabled: boolean;
    isDefault: boolean;
    encryptedApiKey?: string;
    apiKeyHint?: string;
    models: string[];
    status: AiProviderStatus;
    lastTestAt?: string;
    lastError?: string;
    createdAt: string;
    updatedAt: string;
};

type PublicProvider = Omit<AiProviderRecord, 'encryptedApiKey'> & { hasApiKey: boolean };
export type AiProviderUpdate = Partial<Omit<AiProviderRecord, 'encryptedApiKey'>> & { apiKey?: string };

const PROVIDERS_FILE = resolveWorkspacePath('catalog', 'ai-providers.json');
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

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

function readRecords(): AiProviderRecord[] {
    if (!fs.existsSync(PROVIDERS_FILE)) return [];
    try {
        const parsed = JSON.parse(fs.readFileSync(PROVIDERS_FILE, 'utf8'));
        return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.id === 'string') : [];
    } catch {
        return [];
    }
}

function writeRecords(records: AiProviderRecord[]): void {
    fs.mkdirSync(path.dirname(PROVIDERS_FILE), { recursive: true });
    const tmp = `${PROVIDERS_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(records, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, PROVIDERS_FILE);
    try { fs.chmodSync(PROVIDERS_FILE, 0o600); } catch { /* best effort on Windows */ }
}

function publicRecord(record: AiProviderRecord): PublicProvider {
    const { encryptedApiKey, ...safe } = record;
    return { ...safe, hasApiKey: Boolean(encryptedApiKey) };
}

export class AiProviderRepository {
    all(): PublicProvider[] { return readRecords().map(publicRecord); }

    get(id: string): AiProviderRecord {
        const record = readRecords().find((item) => item.id === id);
        if (!record) throw new NotFoundError('AI provider not found.');
        return record;
    }

    getDefault(): AiProviderRecord | undefined {
        return readRecords().find((item) => item.enabled && item.isDefault);
    }

    create(input: { name: string; kind: AiProviderKind; baseUrl: string; model: string; apiKey?: string; enabled?: boolean; isDefault?: boolean }): PublicProvider {
        const records = readRecords();
        if (records.some((item) => item.name.trim().toLowerCase() === input.name.trim().toLowerCase())) {
            throw new ConflictError('An AI provider with this name already exists.');
        }
        const now = new Date().toISOString();
        const record: AiProviderRecord = {
            id: `ai_${Date.now()}_${randomBytes(4).toString('hex')}`,
            name: input.name.trim(), kind: input.kind, baseUrl: input.baseUrl.trim(), model: input.model.trim(),
            enabled: input.enabled !== false, isDefault: Boolean(input.isDefault),
            encryptedApiKey: input.apiKey ? encrypt(input.apiKey) : undefined,
            apiKeyHint: input.apiKey ? `••••${input.apiKey.slice(-4)}` : undefined,
            models: [], status: 'unknown', createdAt: now, updatedAt: now,
        };
        if (record.isDefault) records.forEach((item) => { item.isDefault = false; });
        records.push(record); writeRecords(records); return publicRecord(record);
    }

    update(id: string, patch: AiProviderUpdate): PublicProvider {
        const records = readRecords();
        const index = records.findIndex((item) => item.id === id);
        if (index < 0) throw new NotFoundError('AI provider not found.');
        const current = records[index];
        const { apiKey, ...safePatch } = patch;
        const next = { ...current, ...safePatch, updatedAt: new Date().toISOString() } as AiProviderRecord;
        if (apiKey !== undefined) {
            next.encryptedApiKey = apiKey ? encrypt(apiKey) : undefined;
            next.apiKeyHint = apiKey ? `••••${apiKey.slice(-4)}` : undefined;
        }
        if (next.isDefault) records.forEach((item) => { item.isDefault = item.id === id; });
        records[index] = next; writeRecords(records); return publicRecord(next);
    }

    remove(id: string): void {
        const records = readRecords();
        if (!records.some((item) => item.id === id)) throw new NotFoundError('AI provider not found.');
        writeRecords(records.filter((item) => item.id !== id));
    }

    secret(id: string): string | undefined {
        const value = this.get(id).encryptedApiKey;
        return value ? decrypt(value) : undefined;
    }
}

export const aiProviderRepository = new AiProviderRepository();
export type { PublicProvider };
