# Settings Center

The build screen and the customization screens are intentionally separate. `/` only creates
a video; everything reusable lives in `/settings`.

## Screens

### `/` — build

Title, script, optional saved preset, generate button, live progress, and the result preview.
The page contains no settings panels or settings shortcuts; navigation lives in the top bar.

### `/dashboard` — control panel

The entry point that ties the pages into one system:

- primary actions: create video, settings center, AI providers, job monitor;
- one card per studio area (`/settings#production`, `#identity`, `#audio`, `#media`,
  `#assistant`, `#services`, `#gateways`, `#presets`, `#preview`) plus `/ai-providers`;
- live metrics, recent jobs and device checks with Arabic status labels.

The top navigation exposes dashboard, build, library, settings, AI providers and download,
and marks the current page as active. Settings and AI pages carry a dashboard breadcrumb.

### `/settings` — Settings Center

| Tab | Arabic label | Contents |
| --- | --- | --- |
| production | إعدادات الإنتاج | template, orientation, resolution, export quality, scene transition/duration, `default.mp4`, caption style |
| identity | الشخصيات والهوية | character appearance, motion, character voice, channel brand colors, watermark, saved characters, publishing channels |
| audio | الصوت والتعليق | TTS provider, language/dialect, voice, speed, pitch, personal narration, music and SFX volumes, saved voice profiles |
| media | مكتبة الوسائط | local images/video/audio, upload, verify, bind to projects, reuse |
| assistant | المساعد الذكي | enablement, model/provider, allowed tasks, planning and script analysis |
| services | الخدمات والتكاملات | production service, media providers, audio service, social integrations, live status |
| gateways | بوابات الذكاء الاصطناعي | gateway registry and global rotation policy (see `docs/AI_GATEWAYS.md`) |
| preview | المعاينة قبل التصدير | preview before export, auto-open, confidence display, thumbnail |
| presets | الملفات الشخصية | create/update presets, project settings, copy settings between projects |

“Characters”, “publishing channels”, and “saved voices” are collections inside their tabs,
not pages of their own.

## Settings model

```ts
{
  production: { templateId, orientation, resolution, quality, sceneTransition, sceneDurationSec,
                defaultVideo, showText, textConfig },
  identity:   { characterId, characterName, appearance, motion, characterVoice, channelId,
                brandName, primaryColor, secondaryColor, watermark },
  audio:      { narratorMode, provider, language, voice, speed, pitch, personalAudio,
                backgroundMusic, musicVolume, sfxEnabled, sfxVolume, savedVoices },
  media:      { defaultVideo, reuseAssets, verifyAssets, autoFetch, allowedExtensions, boundAssets },
  assistant:  { enabled, providerId, model, autonomy, allowedTasks, planning },
  services:   { productionService, mediaProviders, audioProvider, integrations },
  preview:    { beforeExport, autoOpen, showConfidence, generateThumbnail },
  meta:       { lastProviderId, lastProviderName, lastModel, lastPresetId, lastProjectId },
  updatedAt
}
```

`src/infrastructure/persistence/studio-settings-repository.ts` owns normalization and
validation, so unknown or malformed values never reach a render job.

## Precedence

Highest wins:

1. **Project overrides** — `project.settings`
2. **Preset** — selected preset, otherwise the preset marked `isDefault`
3. **Studio defaults** — `studio-settings.json`

`SettingsService.effective({ projectId, presetId })` performs the merge and returns the
resolved settings plus the source ids. Presets store only the keys the user actually supplied
(`pickProvided`), so a preset does not freeze unrelated studio defaults it inherited.

Before a job is created, `applyJobDefaults()` fills only missing fields from the effective
settings; explicit request values always win.

## Persistence

All paths are under `workspace/catalog/` and are git-ignored:

| File | Contents |
| --- | --- |
| `studio-settings.json` | global studio settings, last used provider/model |
| `presets.json` | saved presets |
| `projects.json` | projects and their per-project settings |
| `ai-providers.json` (or SQLite) | provider registry and encrypted credentials |
| `llm-routing.json` | rotation policy, cursor, usage log, stats |

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET/PATCH/PUT | `/api/settings/studio` | read, patch, replace studio settings |
| GET | `/api/settings/effective?projectId=&presetId=` | resolved settings |
| GET | `/api/settings/export` | bundle (no provider secrets) |
| POST | `/api/settings/import` | `{ bundle, mode: "merge" \| "replace" }` |
| GET/POST | `/api/presets` | list/create presets |
| GET/PATCH/DELETE | `/api/presets/:id` | read/update/delete a preset |
| GET/PATCH/DELETE | `/api/projects/:id/settings` | project overrides |
| POST | `/api/projects/:id/settings/clone` | copy settings from another project |

## Export and import

`SettingsBundle` version 1 contains `studio`, `presets`, and `projects` only. It never
contains API keys or provider credentials. Import validates the version and normalizes every
layer; `merge` patches existing entries, `replace` replaces the studio layer and upserts
presets/projects by name/id.

Back up `AI_PROVIDER_ENCRYPTION_KEY` separately — without it, imported or existing provider
keys cannot be decrypted.

## Verified behavior

- project `720p` overrode preset `1080p`, and preset `landscape` overrode studio `portrait`;
- settings and the rotation cursor survived a server restart;
- export/import round-trip succeeded;
- both `/settings` and `/ai-providers` load with zero JavaScript errors and all nine settings tabs are present;
- the build form exposes only `title`, `script`, and `presetId`.
