import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveWorkspacePath } from '../../shared/runtime/paths.js';

export type DirectorDirectionLanguage = 'ar' | 'en';

export type DirectorSettings = {
    enabled: boolean;
    providerId: string | null;
    hookFirst: boolean;
    variablePacing: boolean;
    directionLanguage: DirectorDirectionLanguage;
    updatedAt: string;
};

const DEFAULTS: Omit<DirectorSettings, 'updatedAt'> = {
    enabled: true,
    providerId: null,
    hookFirst: true,
    variablePacing: true,
    directionLanguage: 'ar',
};

function asBoolean(value: unknown, fallback: boolean): boolean {
    return typeof value === 'boolean' ? value : fallback;
}

function normalize(raw: unknown): Omit<DirectorSettings, 'updatedAt'> {
    const value = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    return {
        enabled: asBoolean(value.enabled, DEFAULTS.enabled),
        providerId: typeof value.providerId === 'string' && value.providerId.trim() ? value.providerId.trim() : null,
        hookFirst: asBoolean(value.hookFirst, DEFAULTS.hookFirst),
        variablePacing: asBoolean(value.variablePacing, DEFAULTS.variablePacing),
        directionLanguage: value.directionLanguage === 'en' ? 'en' : value.directionLanguage === 'ar' ? 'ar' : DEFAULTS.directionLanguage,
    };
}

export class DirectorSettingsRepository {
    constructor(private readonly file: string = resolveWorkspacePath('catalog', 'director-settings.json')) {}

    get(): DirectorSettings {
        let stored: unknown;
        if (fs.existsSync(this.file)) {
            try {
                stored = JSON.parse(fs.readFileSync(this.file, 'utf8'));
            } catch {
                stored = undefined;
            }
        }
        const settings = normalize(stored);
        const updatedAt =
            stored && typeof (stored as Record<string, unknown>).updatedAt === 'string'
                ? String((stored as Record<string, unknown>).updatedAt)
                : new Date(0).toISOString();
        return { ...settings, updatedAt };
    }

    update(patch: Partial<Omit<DirectorSettings, 'updatedAt'>>): DirectorSettings {
        const current = this.get();
        const next: DirectorSettings = {
            ...current,
            ...patch,
            providerId: patch.providerId === undefined ? current.providerId : patch.providerId,
            updatedAt: new Date().toISOString(),
        };
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        const tmp = `${this.file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
        fs.renameSync(tmp, this.file);
        return next;
    }
}

export const directorSettingsRepository = new DirectorSettingsRepository();
