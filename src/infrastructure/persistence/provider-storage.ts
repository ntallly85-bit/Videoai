/**
 * provider-storage.ts — pluggable persistence for the AI provider catalog.
 *
 * Two interchangeable backends keep the repository free of storage details:
 *  - JsonProviderStorage: atomic, locked JSON file (default; no native deps)
 *  - SqliteProviderStorage: SQLite via the built-in `node:sqlite` module, for
 *    deployments where several processes share the same catalog.
 *
 * Both expose the same contract: a normalized snapshot on read, and a
 * serialized read-modify-write cycle where a thrown error aborts the write.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import { ServiceUnavailableError } from '../../lib/errors.js';
import { logInfo } from '../../shared/logging/runtime-logging.js';
import type { AiProviderRecord } from './ai-provider-repository.js';

/** Turns a raw persisted object into a record, or null when it is unusable. */
export type RecordNormalizer = (raw: unknown) => AiProviderRecord | null;

export interface ProviderStorage {
    /** Location shown in logs and diagnostics. */
    readonly label: string;
    read(): AiProviderRecord[];
    write(records: AiProviderRecord[]): void;
    transaction<T>(run: (records: AiProviderRecord[]) => T): T;
}

const LOCK_WAIT_MS = 5000;
const LOCK_STALE_MS = 10000;

function sleepSync(ms: number): void {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Serialize read-modify-write cycles across processes with a lock file.
 * Without this, two concurrent requests each read the same snapshot and the
 * last writer silently drops the other's provider (or key).
 */
function withFileLock<T>(lockPath: string, run: () => T): T {
    fs.mkdirSync(path.dirname(lockPath), { recursive: true });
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

export class JsonProviderStorage implements ProviderStorage {
    readonly label: string;
    private readonly backupPath: string;
    private readonly lockPath: string;

    constructor(private readonly filePath: string, private readonly normalize: RecordNormalizer) {
        this.label = filePath;
        this.backupPath = `${filePath}.bak`;
        this.lockPath = `${filePath}.lock`;
    }

    private parse(file: string): AiProviderRecord[] | null {
        try {
            const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (!Array.isArray(parsed)) return null;
            return parsed.map((item) => this.normalize(item)).filter((item): item is AiProviderRecord => Boolean(item));
        } catch {
            return null;
        }
    }

    /**
     * A corrupt file is recovered from the previous snapshot. With no backup the
     * read raises instead of returning `[]`, because an empty list would let the
     * next write erase every provider and every stored key.
     */
    read(): AiProviderRecord[] {
        const primary = this.parse(this.filePath);
        if (primary) return primary;
        const backup = this.parse(this.backupPath);
        if (backup) {
            logInfo('[PROVIDERS] primary storage unreadable — restored from backup');
            try {
                this.write(backup);
            } catch {
                // keep serving the recovered data even if the rewrite fails
            }
            return backup;
        }
        if (!fs.existsSync(this.filePath)) return [];
        throw new ServiceUnavailableError('AI provider storage is unreadable and no backup is available; refusing to overwrite it.');
    }

    /** Durable write: fsync to a unique temp file, snapshot the previous file, rename. */
    write(records: AiProviderRecord[]): void {
        fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
        const tmp = `${this.filePath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
        const fd = fs.openSync(tmp, 'w', 0o600);
        try {
            fs.writeFileSync(fd, JSON.stringify(records, null, 2));
            fs.fsyncSync(fd);
        } finally {
            fs.closeSync(fd);
        }
        if (fs.existsSync(this.filePath)) {
            try {
                fs.copyFileSync(this.filePath, this.backupPath);
            } catch {
                // a missing backup must not block the write
            }
        }
        fs.renameSync(tmp, this.filePath);
        try { fs.chmodSync(this.filePath, 0o600); } catch { /* best effort on Windows */ }
    }

    transaction<T>(run: (records: AiProviderRecord[]) => T): T {
        return withFileLock(this.lockPath, () => {
            const records = this.read();
            const result = run(records);
            this.write(records);
            return result;
        });
    }
}

interface SqliteStatement {
    run(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
    get(...params: unknown[]): unknown;
}

interface SqliteDatabase {
    exec(sql: string): void;
    prepare(sql: string): SqliteStatement;
    close(): void;
}

interface SqliteModule {
    DatabaseSync: new (file: string) => SqliteDatabase;
}

function loadSqlite(): SqliteModule {
    try {
        // node:sqlite ships with Node 22.5+ (behind --experimental-sqlite there)
        // and is on by default from Node 23. The require stays lazy so the JSON
        // backend keeps working on every runtime.
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        return require('node:sqlite') as SqliteModule;
    } catch {
        throw new ServiceUnavailableError(
            'AI_PROVIDER_STORAGE=sqlite needs node:sqlite (Node 23+, or Node 22.5+ with --experimental-sqlite); set AI_PROVIDER_STORAGE=json instead.',
        );
    }
}

/** True when the running Node exposes node:sqlite, so callers can fall back. */
export function isSqliteAvailable(): boolean {
    try {
        loadSqlite();
        return true;
    } catch {
        return false;
    }
}

export class SqliteProviderStorage implements ProviderStorage {
    readonly label: string;
    private db: SqliteDatabase | null = null;

    constructor(
        private readonly dbPath: string,
        private readonly normalize: RecordNormalizer,
        /** Legacy JSON catalog imported once, when the table is empty. */
        private readonly importFrom?: string,
    ) {
        this.label = dbPath;
    }

    private open(): SqliteDatabase {
        if (this.db) return this.db;
        fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
        const { DatabaseSync } = loadSqlite();
        const db = new DatabaseSync(this.dbPath);
        db.exec('PRAGMA journal_mode = WAL');
        db.exec('PRAGMA synchronous = FULL');
        db.exec(`CREATE TABLE IF NOT EXISTS providers (
            id TEXT PRIMARY KEY,
            position INTEGER NOT NULL,
            record TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )`);
        this.db = db;
        this.importLegacyJson();
        return db;
    }

    private importLegacyJson(): void {
        if (!this.importFrom || !fs.existsSync(this.importFrom) || !this.db) return;
        const row = this.db.prepare('SELECT COUNT(*) AS c FROM providers').get() as { c?: number } | undefined;
        if (Number(row?.c ?? 0) > 0) return;
        const legacy = new JsonProviderStorage(this.importFrom, this.normalize).read();
        if (legacy.length === 0) return;
        this.replace(this.db, legacy);
        logInfo(`[PROVIDERS] imported ${legacy.length} provider(s) from ${this.importFrom} into ${this.dbPath}`);
    }

    private rows(db: SqliteDatabase): AiProviderRecord[] {
        const rows = db.prepare('SELECT record FROM providers ORDER BY position').all() as { record: string }[];
        return rows
            .map((row) => {
                try {
                    return this.normalize(JSON.parse(row.record));
                } catch {
                    return null;
                }
            })
            .filter((record): record is AiProviderRecord => Boolean(record));
    }

    private replace(db: SqliteDatabase, records: AiProviderRecord[]): void {
        db.exec('DELETE FROM providers');
        const insert = db.prepare('INSERT INTO providers (id, position, record, updated_at) VALUES (?, ?, ?, ?)');
        const now = new Date().toISOString();
        records.forEach((record, index) => insert.run(record.id, index, JSON.stringify(record), now));
    }

    read(): AiProviderRecord[] {
        return this.rows(this.open());
    }

    write(records: AiProviderRecord[]): void {
        const db = this.open();
        db.exec('BEGIN IMMEDIATE');
        try {
            this.replace(db, records);
            db.exec('COMMIT');
        } catch (error) {
            try { db.exec('ROLLBACK'); } catch { /* nothing to roll back */ }
            throw error;
        }
    }

    transaction<T>(run: (records: AiProviderRecord[]) => T): T {
        const db = this.open();
        db.exec('BEGIN IMMEDIATE');
        try {
            const records = this.rows(db);
            const result = run(records);
            this.replace(db, records);
            db.exec('COMMIT');
            return result;
        } catch (error) {
            try { db.exec('ROLLBACK'); } catch { /* nothing to roll back */ }
            throw error;
        }
    }

    close(): void {
        this.db?.close();
        this.db = null;
    }
}

export type ProviderStorageKind = 'json' | 'sqlite';

export function resolveStorageKind(value?: string): ProviderStorageKind {
    return (value ?? process.env.AI_PROVIDER_STORAGE ?? 'json').trim().toLowerCase() === 'sqlite' ? 'sqlite' : 'json';
}

export function createProviderStorage(options: {
    filePath: string;
    dbPath: string;
    normalize: RecordNormalizer;
    kind?: string;
}): ProviderStorage {
    if (resolveStorageKind(options.kind) === 'sqlite') {
        return new SqliteProviderStorage(options.dbPath, options.normalize, options.filePath);
    }
    return new JsonProviderStorage(options.filePath, options.normalize);
}
