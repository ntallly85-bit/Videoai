import * as fs from 'node:fs';
import * as path from 'node:path';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { resolveWorkspacePath } from '../../shared/runtime/paths.js';
import { ServiceUnavailableError } from '../../lib/errors.js';

const CREDENTIALS_FILE = resolveWorkspacePath('catalog', 'secure-credentials.json');
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

type CredentialRecord = { encryptedValue: string; hint: string; updatedAt: string };
type CredentialFile = Record<string, CredentialRecord>;

function encryptionKey(): Buffer {
    const raw = process.env.AI_PROVIDER_ENCRYPTION_KEY?.trim();
    if (!raw) throw new ServiceUnavailableError('AI_PROVIDER_ENCRYPTION_KEY must be configured before saving credentials.');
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
    if (packed.length <= IV_BYTES + TAG_BYTES) throw new Error('Invalid encrypted credential.');
    const decipher = createDecipheriv(ALGORITHM, encryptionKey(), packed.subarray(0, IV_BYTES));
    decipher.setAuthTag(packed.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([decipher.update(packed.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString('utf8');
}

function read(): CredentialFile {
    if (!fs.existsSync(CREDENTIALS_FILE)) return {};
    try {
        const value = JSON.parse(fs.readFileSync(CREDENTIALS_FILE, 'utf8'));
        return value && typeof value === 'object' ? value as CredentialFile : {};
    } catch { return {}; }
}

function write(value: CredentialFile): void {
    fs.mkdirSync(path.dirname(CREDENTIALS_FILE), { recursive: true });
    const tmp = `${CREDENTIALS_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, CREDENTIALS_FILE);
    try { fs.chmodSync(CREDENTIALS_FILE, 0o600); } catch { /* best effort */ }
}

export class SecureCredentialRepository {
    has(id: string): boolean { return Boolean(read()[id]?.encryptedValue); }
    hint(id: string): string | undefined { return read()[id]?.hint; }
    get(id: string): string | undefined {
        const record = read()[id];
        return record?.encryptedValue ? decrypt(record.encryptedValue) : undefined;
    }
    set(id: string, value: string): { hasValue: true; hint: string } {
        const normalized = value.trim();
        if (!normalized) throw new Error('Credential cannot be empty.');
        const records = read();
        records[id] = { encryptedValue: encrypt(normalized), hint: `••••${normalized.slice(-4)}`, updatedAt: new Date().toISOString() };
        write(records);
        return { hasValue: true, hint: records[id].hint };
    }
    remove(id: string): void {
        const records = read();
        if (records[id]) { delete records[id]; write(records); }
    }
}

export const secureCredentialRepository = new SecureCredentialRepository();
