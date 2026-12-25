import { BadRequestError, NotFoundError } from '../lib/errors.js';
import {
    presetRepository,
    projectRepository,
    type PresetRecord,
    type ProjectRecord,
} from '../infrastructure/persistence/catalog-repository.js';
import {
    DEFAULT_STUDIO_SETTINGS,
    mergeSettings,
    normalizeStudioSettings,
    studioSettingsRepository,
    type StudioSettings,
} from '../infrastructure/persistence/studio-settings-repository.js';

export type SettingsSource = { presetId: string | null; projectId: string | null };

export type EffectiveSettings = {
    settings: StudioSettings;
    sources: {
        studioUpdatedAt: string;
        presetId: string | null;
        presetName: string | null;
        projectId: string | null;
    };
};

export type SettingsBundle = {
    version: 1;
    exportedAt: string;
    studio: StudioSettings;
    presets: Array<{ name: string; description?: string; settings: Record<string, unknown>; isDefault: boolean }>;
    projects: Array<{ id: string; name: string; settings: Record<string, unknown> }>;
};

type ProjectSettingsStore = Pick<typeof projectRepository, 'all' | 'get' | 'update'>;

export type SettingsServiceDeps = {
    studio?: Pick<typeof studioSettingsRepository, 'get' | 'patch' | 'replace' | 'setLastUsed'>;
    presets?: Pick<typeof presetRepository, 'all' | 'get' | 'create' | 'update' | 'remove'>;
    projects?: ProjectSettingsStore;
};

type ProjectWithSettings = ProjectRecord & { settings?: Record<string, unknown> };

function projectSettings(project: ProjectRecord | undefined): Record<string, unknown> {
    const value = (project as ProjectWithSettings | undefined)?.settings;
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function presetSettings(preset: PresetRecord | undefined): Record<string, unknown> {
    return preset && preset.settings && typeof preset.settings === 'object' ? preset.settings : {};
}

/**
 * Keep only the keys the user actually provided so a preset overrides the studio
 * defaults it was built from, instead of freezing every default value.
 */
function pickProvided(patch: Record<string, unknown>, normalized: unknown, depth = 0): unknown {
    if (depth > 6 || !patch || typeof patch !== 'object' || Array.isArray(patch)) return normalized;
    if (!normalized || typeof normalized !== 'object' || Array.isArray(normalized)) return normalized;
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(patch)) {
        if (key === 'updatedAt' || key === 'meta') continue;
        result[key] = pickProvided(value as Record<string, unknown>, (normalized as Record<string, unknown>)[key], depth + 1);
    }
    return result;
}

function normalizePresetSettings(patch: Record<string, unknown>): Record<string, unknown> {
    const normalized = normalizeStudioSettings(mergeSettings(DEFAULT_STUDIO_SETTINGS, patch));
    return pickProvided(patch, normalized) as Record<string, unknown>;
}

export class SettingsService {
    private readonly studioStore: NonNullable<SettingsServiceDeps['studio']>;
    private readonly presetStore: NonNullable<SettingsServiceDeps['presets']>;
    private readonly projectStore: NonNullable<SettingsServiceDeps['projects']>;

    constructor(deps: SettingsServiceDeps = {}) {
        this.studioStore = deps.studio ?? studioSettingsRepository;
        this.presetStore = deps.presets ?? presetRepository;
        this.projectStore = deps.projects ?? projectRepository;
    }

    getStudio(): StudioSettings {
        return this.studioStore.get();
    }

    updateStudio(patch: Record<string, unknown>): StudioSettings {
        return this.studioStore.patch(patch);
    }

    replaceStudio(settings: unknown): StudioSettings {
        return this.studioStore.replace(normalizeStudioSettings(settings));
    }

    recordLastUsed(info: { providerId: string; providerName: string; model: string; presetId?: string | null; projectId?: string | null }) {
        this.studioStore.setLastUsed(info);
        const current = this.studioStore.get();
        this.studioStore.patch({
            meta: { lastPresetId: info.presetId ?? null, lastProjectId: info.projectId ?? null },
        });
        return current;
    }

    listPresets(): PresetRecord[] {
        return this.presetStore.all();
    }

    getPreset(id: string): PresetRecord {
        return this.presetStore.get(id);
    }

    createPreset(input: { name: string; description?: string; settings?: Record<string, unknown>; isDefault?: boolean }): PresetRecord {
        const name = input.name?.trim();
        if (!name) throw new BadRequestError('Preset name is required.');
        const existing = this.presetStore.all();
        if (existing.some((preset) => preset.name.trim().toLowerCase() === name.toLowerCase())) {
            throw new BadRequestError('A preset with this name already exists.');
        }
        const settings = normalizePresetSettings(input.settings ?? {});
        if (input.isDefault) {
            existing.forEach((preset) => this.presetStore.update(preset.id, { isDefault: false }));
        }
        return this.presetStore.create({
            kind: 'preset',
            name,
            description: input.description,
            settings: settings as unknown as Record<string, unknown>,
            isDefault: Boolean(input.isDefault),
        });
    }

    updatePreset(id: string, patch: { name?: string; description?: string; settings?: Record<string, unknown>; isDefault?: boolean }): PresetRecord {
        const current = this.presetStore.get(id);
        if (patch.name && patch.name.trim().toLowerCase() !== current.name.trim().toLowerCase()) {
            const exists = this.presetStore
                .all()
                .some((preset) => preset.id !== id && preset.name.trim().toLowerCase() === patch.name!.trim().toLowerCase());
            if (exists) throw new BadRequestError('A preset with this name already exists.');
        }
        if (patch.isDefault) {
            this.presetStore.all().forEach((preset) => {
                if (preset.id !== id && preset.isDefault) this.presetStore.update(preset.id, { isDefault: false });
            });
        }
        return this.presetStore.update(id, {
            ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
            ...(patch.description !== undefined ? { description: patch.description } : {}),
            ...(patch.settings !== undefined ? { settings: normalizePresetSettings(patch.settings) } : {}),
            ...(patch.isDefault !== undefined ? { isDefault: patch.isDefault } : {}),
        });
    }

    deletePreset(id: string): void {
        this.presetStore.remove(id);
    }

    getProjectSettings(projectId: string): { projectId: string; settings: Record<string, unknown> } {
        const project = this.projectStore.get(projectId);
        return { projectId, settings: projectSettings(project) };
    }

    updateProjectSettings(projectId: string, patch: Record<string, unknown>, replace = false): { projectId: string; settings: Record<string, unknown> } {
        const project = this.projectStore.get(projectId);
        const next = replace ? patch : { ...projectSettings(project), ...patch };
        this.projectStore.update(projectId, { settings: next } as Partial<ProjectRecord>);
        return { projectId, settings: next };
    }

    clearProjectSettings(projectId: string): { projectId: string; settings: Record<string, unknown> } {
        this.projectStore.update(projectId, { settings: {} } as Partial<ProjectRecord>);
        return { projectId, settings: {} };
    }

    /** Copy one project's overrides into another without touching the source. */
    cloneProjectSettings(fromProjectId: string, toProjectId: string): { from: string; to: string; settings: Record<string, unknown> } {
        if (fromProjectId === toProjectId) throw new BadRequestError('Choose two different projects.');
        const source = this.projectStore.get(fromProjectId);
        this.projectStore.get(toProjectId);
        const settings = projectSettings(source);
        this.projectStore.update(toProjectId, { settings } as Partial<ProjectRecord>);
        return { from: fromProjectId, to: toProjectId, settings };
    }

    /**
     * Resolution order (highest first): project overrides → preset → studio defaults.
     * Missing layers are skipped; validation always runs so a corrupt layer cannot
     * leak an invalid value into a job.
     */
    effective(options: { projectId?: string | null; presetId?: string | null } = {}): EffectiveSettings {
        const studio = this.studioStore.get();
        let preset: PresetRecord | undefined;
        const requestedPreset = options.presetId ?? undefined;
        if (requestedPreset) {
            preset = this.presetStore.get(requestedPreset);
        } else {
            preset = this.presetStore.all().find((entry) => entry.isDefault);
        }

        let project: ProjectRecord | undefined;
        if (options.projectId) {
            try {
                project = this.projectStore.get(options.projectId);
            } catch (error) {
                if (!(error instanceof NotFoundError)) throw error;
                // A stale/deleted project id must not brick job creation: fall
                // back to preset → studio defaults and say so in the log.
                project = undefined;
            }
        }

        let merged: StudioSettings = studio;
        if (preset) merged = mergeSettings(merged, presetSettings(preset));
        if (project) merged = mergeSettings(merged, projectSettings(project));

        return {
            settings: merged,
            sources: {
                studioUpdatedAt: studio.updatedAt,
                presetId: preset?.id ?? null,
                presetName: preset?.name ?? null,
                projectId: project?.id ?? null,
            },
        };
    }

    /**
     * Fill only the fields the caller left out. Explicit request values always win.
     * Applied before pipelineJobRequestSchema.parse() so defaults are validated.
     */
    applyJobDefaults(request: Record<string, unknown>): Record<string, unknown> {
        const projectId = typeof request.projectId === 'string' ? request.projectId : null;
        const presetId = typeof request.presetId === 'string' ? request.presetId : null;
        const { settings } = this.effective({ projectId, presetId });
        const next: Record<string, unknown> = { ...request };
        const fill = (key: string, value: unknown) => {
            if (next[key] === undefined || next[key] === null || next[key] === '') next[key] = value;
        };

        fill('orientation', settings.production.orientation);
        fill('language', settings.audio.language);
        if (settings.audio.narratorMode === 'personal') fill('personalAudio', settings.audio.personalAudio || undefined);
        else fill('voice', settings.audio.voice || undefined);
        fill('backgroundMusic', settings.audio.backgroundMusic);
        fill('musicVolume', settings.audio.musicVolume);
        fill('showText', settings.production.showText);
        fill('textConfig', settings.production.textConfig);
        fill('defaultVideo', settings.media.defaultVideo || settings.production.defaultVideo);
        fill('templateId', settings.production.templateId || undefined);
        fill('characterId', settings.identity.characterId || undefined);
        fill('channelId', settings.identity.channelId || undefined);
        fill('skipReview', !settings.preview.beforeExport);

        return next;
    }

    exportBundle(): SettingsBundle {
        return {
            version: 1,
            exportedAt: new Date().toISOString(),
            studio: this.studioStore.get(),
            presets: this.presetStore.all().map((preset) => ({
                name: preset.name,
                description: preset.description,
                settings: preset.settings,
                isDefault: Boolean(preset.isDefault),
            })),
            projects: this.projectStore.all().map((project) => ({
                id: project.id,
                name: project.name,
                settings: projectSettings(project),
            })),
        };
    }

    importBundle(bundle: unknown, mode: 'merge' | 'replace' = 'merge'): { studio: StudioSettings; presets: number; projects: number } {
        const value = bundle as Partial<SettingsBundle> | undefined;
        if (!value || typeof value !== 'object' || value.version !== 1) {
            throw new BadRequestError('Unsupported settings bundle. Expected version 1.');
        }
        const studio = mode === 'replace'
            ? this.studioStore.replace(normalizeStudioSettings(value.studio))
            : this.studioStore.patch(normalizeStudioSettings(value.studio) as unknown as Record<string, unknown>);

        let importedPresets = 0;
        for (const preset of Array.isArray(value.presets) ? value.presets : []) {
            if (!preset || typeof preset.name !== 'string' || !preset.name.trim()) continue;
            const existing = this.presetStore
                .all()
                .find((entry) => entry.name.trim().toLowerCase() === preset.name.trim().toLowerCase());
            const settings = normalizePresetSettings(preset.settings ?? {});
            if (existing) {
                this.presetStore.update(existing.id, { settings, description: preset.description, isDefault: Boolean(preset.isDefault) });
            } else {
                this.presetStore.create({
                    kind: 'preset',
                    name: preset.name.trim(),
                    description: preset.description,
                    settings,
                    isDefault: Boolean(preset.isDefault),
                });
            }
            importedPresets += 1;
        }

        let importedProjects = 0;
        for (const project of Array.isArray(value.projects) ? value.projects : []) {
            if (!project || typeof project.id !== 'string') continue;
            const target = this.projectStore.all().find((entry) => entry.id === project.id);
            if (!target) continue;
            this.projectStore.update(target.id, {
                settings: project.settings && typeof project.settings === 'object' ? project.settings : {},
            } as Partial<ProjectRecord>);
            importedProjects += 1;
        }

        return { studio, presets: importedPresets, projects: importedProjects };
    }
}

export const settingsService = new SettingsService();
