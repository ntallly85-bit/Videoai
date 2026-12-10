import {
    characterRepository,
    channelRepository,
    projectRepository,
    templateRepository,
    CharacterRecord,
    ChannelRecord,
    ProjectRecord,
    TemplateRecord,
} from '../infrastructure/persistence/catalog-repository';

export const catalogAppService = {
    projects: projectRepository,
    templates: templateRepository,
    characters: characterRepository,
    channels: channelRepository,
};

export type CatalogKind = 'projects' | 'templates' | 'characters' | 'channels';
export type CatalogRecordByKind = {
    projects: ProjectRecord;
    templates: TemplateRecord;
    characters: CharacterRecord;
    channels: ChannelRecord;
};
