import { Request, Response } from 'express';
import { catalogAppService } from '../../application/catalog-app.service';
import {
    CharacterRecord,
    ChannelRecord,
    JsonCatalogRepository,
    ProjectRecord,
    TemplateRecord,
} from '../../infrastructure/persistence/catalog-repository';

function list<T extends ProjectRecord | TemplateRecord | CharacterRecord | ChannelRecord>(repository: JsonCatalogRepository<T>, res: Response) {
    res.json({ success: true, data: repository.all() });
}

function create<T extends ProjectRecord | TemplateRecord | CharacterRecord | ChannelRecord>(
    repository: JsonCatalogRepository<T>,
    kind: T['kind'],
    req: Request,
    res: Response,
) {
    const body = req.body as Record<string, unknown>;
    repository.ensureUniqueName(String(body.name));
    const record = repository.create({ ...body, kind } as unknown as Omit<T, 'id' | 'createdAt' | 'updatedAt'>);
    res.status(201).json({ success: true, data: record });
}

function get<T extends ProjectRecord | TemplateRecord | CharacterRecord | ChannelRecord>(repository: JsonCatalogRepository<T>, req: Request, res: Response) {
    res.json({ success: true, data: repository.get(String(req.params.id)) });
}

function update<T extends ProjectRecord | TemplateRecord | CharacterRecord | ChannelRecord>(repository: JsonCatalogRepository<T>, req: Request, res: Response) {
    const id = String(req.params.id);
    const body = req.body as Record<string, unknown>;
    if (typeof body.name === 'string') repository.ensureUniqueName(body.name, id);
    res.json({ success: true, data: repository.update(id, body as Partial<Omit<T, 'id' | 'createdAt'>>) });
}

function remove<T extends ProjectRecord | TemplateRecord | CharacterRecord | ChannelRecord>(repository: JsonCatalogRepository<T>, req: Request, res: Response) {
    repository.remove(String(req.params.id));
    res.status(204).end();
}

export const listProjects = (_req: Request, res: Response) => list(catalogAppService.projects, res);
export const createProject = (req: Request, res: Response) => create(catalogAppService.projects, 'project', req, res);
export const getProject = (req: Request, res: Response) => get(catalogAppService.projects, req, res);
export const updateProject = (req: Request, res: Response) => update(catalogAppService.projects, req, res);
export const deleteProject = (req: Request, res: Response) => remove(catalogAppService.projects, req, res);

export const listTemplates = (_req: Request, res: Response) => list(catalogAppService.templates, res);
export const createTemplate = (req: Request, res: Response) => create(catalogAppService.templates, 'template', req, res);
export const getTemplate = (req: Request, res: Response) => get(catalogAppService.templates, req, res);
export const updateTemplate = (req: Request, res: Response) => update(catalogAppService.templates, req, res);
export const deleteTemplate = (req: Request, res: Response) => remove(catalogAppService.templates, req, res);

export const listCharacters = (_req: Request, res: Response) => list(catalogAppService.characters, res);
export const createCharacter = (req: Request, res: Response) => create(catalogAppService.characters, 'character', req, res);
export const getCharacter = (req: Request, res: Response) => get(catalogAppService.characters, req, res);
export const updateCharacter = (req: Request, res: Response) => update(catalogAppService.characters, req, res);
export const deleteCharacter = (req: Request, res: Response) => remove(catalogAppService.characters, req, res);

export const listChannels = (_req: Request, res: Response) => list(catalogAppService.channels, res);
export const createChannel = (req: Request, res: Response) => create(catalogAppService.channels, 'channel', req, res);
export const getChannel = (req: Request, res: Response) => get(catalogAppService.channels, req, res);
export const updateChannel = (req: Request, res: Response) => update(catalogAppService.channels, req, res);
export const deleteChannel = (req: Request, res: Response) => remove(catalogAppService.channels, req, res);
