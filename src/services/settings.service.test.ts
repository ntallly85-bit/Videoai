import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { JsonCatalogRepository, type PresetRecord, type ProjectRecord } from '../infrastructure/persistence/catalog-repository.js';
import { StudioSettingsRepository } from '../infrastructure/persistence/studio-settings-repository.js';
import { SettingsService } from './settings.service.js';

function tempDir(): string {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'settings-service-'));
}

function build(dir = tempDir()) {
    const studio = new StudioSettingsRepository(path.join(dir, 'studio.json'));
    const presets = new JsonCatalogRepository<PresetRecord>(path.join(dir, 'presets.json'));
    const projects = new JsonCatalogRepository<ProjectRecord>(path.join(dir, 'projects.json'));
    const service = new SettingsService({ studio, presets, projects });
    return { dir, studio, presets, projects, service };
}

test('resolution order is project overrides > preset > studio defaults', () => {
    const { service, projects } = build();
    service.updateStudio({ production: { quality: 'high' } });
    const preset = service.createPreset({ name: 'Draft', settings: { production: { quality: 'draft', orientation: 'landscape' } } });
    const project = projects.create({ kind: 'project', name: 'Client A', archived: false });

    let effective = service.effective({ projectId: project.id, presetId: preset.id });
    assert.equal(effective.settings.production.quality, 'draft');
    assert.equal(effective.settings.production.orientation, 'landscape');

    service.updateProjectSettings(project.id, { production: { quality: 'standard' } });
    effective = service.effective({ projectId: project.id, presetId: preset.id });
    assert.equal(effective.settings.production.quality, 'standard');
    assert.equal(effective.settings.production.orientation, 'landscape', 'other preset values still apply');

    service.clearProjectSettings(project.id);
    effective = service.effective({ projectId: project.id, presetId: preset.id });
    assert.equal(effective.settings.production.quality, 'draft');

    effective = service.effective({});
    assert.equal(effective.settings.production.quality, 'high');
    assert.equal(effective.settings.production.orientation, 'portrait');
});

test('projects can pin media assets without touching studio defaults', () => {
    const { service, projects } = build();
    const project = projects.create({ kind: 'project', name: 'Media project', archived: false });
    service.updateProjectSettings(project.id, { media: { boundAssets: ['clip-a.mp4', 'voice-b.wav'] } });
    const effective = service.effective({ projectId: project.id });
    assert.deepEqual(effective.settings.media.boundAssets, ['clip-a.mp4', 'voice-b.wav']);
    assert.deepEqual(service.getStudio().media.boundAssets, []);
});

test('a preset only overrides the fields it stores', () => {
    const { service } = build();
    service.updateStudio({ production: { orientation: 'landscape', quality: 'high' } });
    const preset = service.createPreset({ name: 'Quality only', settings: { production: { quality: 'draft' } } });
    const effective = service.effective({ presetId: preset.id });
    assert.equal(effective.settings.production.quality, 'draft');
    assert.equal(effective.settings.production.orientation, 'landscape', 'untouched studio values must survive a preset');
});

test('editing one project never changes another project', () => {
    const { service, projects } = build();
    const a = projects.create({ kind: 'project', name: 'A', archived: false });
    const b = projects.create({ kind: 'project', name: 'B', archived: false });
    service.updateProjectSettings(a.id, { audio: { voice: 'ar-voice-a' } });
    service.updateProjectSettings(b.id, { audio: { voice: 'ar-voice-b' } });

    assert.equal(service.effective({ projectId: a.id }).settings.audio.voice, 'ar-voice-a');
    assert.equal(service.effective({ projectId: b.id }).settings.audio.voice, 'ar-voice-b');

    service.cloneProjectSettings(a.id, b.id);
    assert.equal(service.effective({ projectId: b.id }).settings.audio.voice, 'ar-voice-a');
    assert.equal(service.effective({ projectId: a.id }).settings.audio.voice, 'ar-voice-a', 'source is untouched');
});

test('applyJobDefaults fills missing fields but never overrides explicit request values', () => {
    const { service } = build();
    service.updateStudio({
        production: { orientation: 'landscape', showText: false },
        audio: { language: 'arabic', voice: 'ar-eg-male' },
        media: { defaultVideo: 'brand.mp4' },
        preview: { beforeExport: false },
    });

    const filled = service.applyJobDefaults({ title: 'T', script: 'a long enough script' });
    assert.equal(filled.orientation, 'landscape');
    assert.equal(filled.voice, 'ar-eg-male');
    assert.equal(filled.defaultVideo, 'brand.mp4');
    assert.equal(filled.showText, false);
    assert.equal(filled.skipReview, true);

    const explicit = service.applyJobDefaults({ title: 'T', script: 'a long enough script', orientation: 'portrait', voice: 'custom' });
    assert.equal(explicit.orientation, 'portrait');
    assert.equal(explicit.voice, 'custom');
});

test('settings export and import round-trip without leaking provider secrets', () => {
    const first = build();
    first.service.updateStudio({ identity: { brandName: 'Studio X' } });
    first.service.createPreset({ name: 'Arabic male', settings: { audio: { voice: 'ar-male', language: 'arabic' } } });
    const project = first.projects.create({ kind: 'project', name: 'P', archived: false });
    first.service.updateProjectSettings(project.id, { production: { quality: 'draft' } });

    const bundle = first.service.exportBundle();
    const serialized = JSON.stringify(bundle);
    assert.ok(!serialized.includes('apiKey'), 'bundle must not contain provider credentials');

    const second = build();
    const result = second.service.importBundle(bundle, 'merge');
    assert.equal(result.presets, 1);
    assert.equal(second.service.getStudio().identity.brandName, 'Studio X');
    assert.equal(second.service.listPresets()[0].name, 'Arabic male');
});

test('last used provider/model is persisted for the studio', () => {
    const { service, studio } = build();
    service.recordLastUsed({ providerId: 'ai_1', providerName: 'FreeLLMAPI', model: 'auto', presetId: 'p1', projectId: null });
    const settings = studio.get();
    assert.equal(settings.meta.lastProviderId, 'ai_1');
    assert.equal(settings.meta.lastModel, 'auto');
    assert.equal(settings.meta.lastPresetId, 'p1');
});

test('invalid layer values are normalized instead of reaching a job', () => {
    const { service } = build();
    service.updateStudio({ production: { orientation: 'diagonal', quality: 'ultra', textConfig: { fontSize: 9999 } } });
    const settings = service.getStudio();
    assert.equal(settings.production.orientation, 'portrait');
    assert.equal(settings.production.quality, 'high');
    assert.equal(settings.production.textConfig.fontSize, 144);
});
