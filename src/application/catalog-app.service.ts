import {
    characterRepository,
    channelRepository,
    presetRepository,
    projectRepository,
    templateRepository,
    CharacterRecord,
    ChannelRecord,
    PresetRecord,
    ProjectRecord,
    TemplateRecord,
} from '../infrastructure/persistence/catalog-repository';

export const catalogAppService = {
    projects: projectRepository,
    templates: templateRepository,
    characters: characterRepository,
    channels: channelRepository,
    presets: presetRepository,
};

export type CatalogKind = 'projects' | 'templates' | 'characters' | 'channels' | 'presets';
export type CatalogRecordByKind = {
    projects: ProjectRecord;
    templates: TemplateRecord;
    characters: CharacterRecord;
    channels: ChannelRecord;
    presets: PresetRecord;
};
