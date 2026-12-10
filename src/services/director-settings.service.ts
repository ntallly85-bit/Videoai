import { BadRequestError } from '../lib/errors.js';
import {
    directorSettingsRepository,
    type DirectorSettings,
    type DirectorSettingsRepository,
} from '../infrastructure/persistence/director-settings-repository.js';
import { aiProviderService } from './ai-provider.service.js';
import type { AiProviderRecord } from '../infrastructure/persistence/ai-provider-repository.js';

type ProviderResolver = Pick<typeof aiProviderService, 'get' | 'selectProvider'>;

export type DirectorRuntime =
    | { mode: 'ai'; settings: DirectorSettings; provider: AiProviderRecord }
    | { mode: 'heuristic'; settings: DirectorSettings; provider: null; reason: string };

export class DirectorSettingsService {
    constructor(
        private readonly repository: Pick<DirectorSettingsRepository, 'get' | 'update'> = directorSettingsRepository,
        private readonly providers: ProviderResolver = aiProviderService,
    ) {}

    get(): DirectorSettings {
        return this.repository.get();
    }

    update(patch: Partial<Omit<DirectorSettings, 'updatedAt'>>): DirectorSettings {
        if (patch.providerId) {
            const provider = this.providers.get(patch.providerId);
            if (!provider.enabled) {
                throw new BadRequestError('The selected AI provider is disabled. Enable it before assigning it to the director.');
            }
        }
        return this.repository.update(patch);
    }

    /** Decide how the next timeline run is directed. Never throws: a missing provider means heuristic mode. */
    resolve(): DirectorRuntime {
        const settings = this.repository.get();
        if (!settings.enabled) {
            return { mode: 'heuristic', settings, provider: null, reason: 'AI direction is disabled.' };
        }
        try {
            const provider = settings.providerId ? this.providers.get(settings.providerId) : this.providers.selectProvider();
            if (!provider.enabled) throw new Error('The selected AI provider is disabled.');
            return { mode: 'ai', settings, provider };
        } catch (error) {
            return {
                mode: 'heuristic',
                settings,
                provider: null,
                reason: error instanceof Error ? error.message : String(error),
            };
        }
    }
}

export const directorSettingsService = new DirectorSettingsService();
