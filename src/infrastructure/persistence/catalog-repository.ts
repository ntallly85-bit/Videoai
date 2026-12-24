import * as fs from 'fs';
import * as path from 'path';
import { randomBytes } from 'crypto';
import { ConflictError, NotFoundError } from '../../lib/errors';
import { resolveWorkspacePath } from '../../shared/runtime/paths';

export type CatalogRecord = {
    id: string;
    createdAt: string;
    updatedAt: string;
    [key: string]: unknown;
};

export class JsonCatalogRepository<T extends CatalogRecord> {
    private records = new Map<string, T>();

    constructor(private readonly filePath: string) {
        this.load();
    }

    private load(): void {
        if (!fs.existsSync(this.filePath)) return;
        try {
            const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
            if (Array.isArray(parsed)) {
                for (const item of parsed) {
                    if (item && typeof item.id === 'string') this.records.set(item.id, item as T);
                }
            }
        } catch {
            // A corrupt optional catalog starts empty; existing files are never deleted.
        }
    }

    private persist(): void {
        fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
        const tempPath = `${this.filePath}.${process.pid}.tmp`;
        fs.writeFileSync(tempPath, JSON.stringify(Array.from(this.records.values()), null, 2));
        fs.renameSync(tempPath, this.filePath);
    }

    all(): T[] {
        return Array.from(this.records.values()).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    }

    get(id: string): T {
        const record = this.records.get(id);
        if (!record) throw new NotFoundError('Catalog record not found.');
        return record;
    }

    create(input: Omit<T, 'id' | 'createdAt' | 'updatedAt'>): T {
        const now = new Date().toISOString();
        const id = `${String(input.kind || 'item')}_${Date.now()}_${randomBytes(4).toString('hex')}`;
        const record = { ...input, id, createdAt: now, updatedAt: now } as T;
        this.records.set(id, record);
        this.persist();
        return record;
    }

    update(id: string, patch: Partial<Omit<T, 'id' | 'createdAt'>>): T {
        const current = this.get(id);
        const updated = { ...current, ...patch, id: current.id, createdAt: current.createdAt, updatedAt: new Date().toISOString() } as T;
        this.records.set(id, updated);
        this.persist();
        return updated;
    }

    remove(id: string): void {
        if (!this.records.has(id)) throw new NotFoundError('Catalog record not found.');
        this.records.delete(id);
        this.persist();
    }

    ensureUniqueName(name: string, exceptId?: string): void {
        const normalized = name.trim().toLocaleLowerCase();
        if (this.all().some((record) => record.id !== exceptId && String(record.name || '').trim().toLocaleLowerCase() === normalized)) {
            throw new ConflictError('A record with this name already exists.');
        }
    }
}

export type ProjectRecord = CatalogRecord & {
    kind: 'project';
    name: string;
    description?: string;
    archived: boolean;
    /** Per-project overrides; resolved above presets and studio defaults. */
    settings?: Record<string, unknown>;
};
export type TemplateRecord = CatalogRecord & {
    kind: 'template';
    name: string;
    description?: string;
    script: string;
    orientation: 'portrait' | 'landscape';
    tags: string[];
    settings?: Record<string, unknown>;
};
export type CharacterRecord = CatalogRecord & {
    kind: 'character';
    name: string;
    description?: string;
    voice?: string;
    appearance?: { style?: string; palette?: string; outfit?: string };
    motion?: { intensity?: number; camera?: string };
    voiceSettings?: { provider?: string; language?: string; speed?: number; pitch?: number };
};
export type ChannelRecord = CatalogRecord & {
    kind: 'channel';
    name: string;
    platform: 'youtube' | 'tiktok' | 'instagram' | 'facebook';
    handle?: string;
    enabled: boolean;
    brand?: { primaryColor?: string; secondaryColor?: string; watermark?: string };
};
export type PresetRecord = CatalogRecord & {
    kind: 'preset';
    name: string;
    description?: string;
    /** Partial StudioSettings merged between studio defaults and project overrides. */
    settings: Record<string, unknown>;
    isDefault: boolean;
};

const catalogPath = (name: string) => resolveWorkspacePath('catalog', `${name}.json`);
export const projectRepository = new JsonCatalogRepository<ProjectRecord>(catalogPath('projects'));
export const templateRepository = new JsonCatalogRepository<TemplateRecord>(catalogPath('templates'));
export const characterRepository = new JsonCatalogRepository<CharacterRecord>(catalogPath('characters'));
export const channelRepository = new JsonCatalogRepository<ChannelRecord>(catalogPath('channels'));
export const presetRepository = new JsonCatalogRepository<PresetRecord>(catalogPath('presets'));
