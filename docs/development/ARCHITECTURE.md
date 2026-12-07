# Architecture — Current State

> This document records what exists, not what is planned.

## Entry points

- `src/server.ts` — HTTP portal (Express).
- `src/cli.ts` — batch CLI.
- `src/adapters/cli/agentic-modular.ts` — modular pipeline CLI.
- `bin/agentic-run.ts` — agentic orchestration.

## Media layer (central)

- `src/lib/ffmpeg.ts` — canonical ffmpeg runner.
- `src/lib/ffprobe-static-shim.cjs` — Termux shim for ffprobe.
- `src/lib/remotion-bundler-shim.cjs` — Termux shim for Remotion bundler.
- `scripts/link-media-shims.cjs` — postinstall linker for the above.

## Motion engine (existing)

- `src/agentic/plugins/motion/ken-burns-pro.ts`
- `src/agentic/plugins/motion/parallax.ts`
- `src/agentic/plugins/motion/punch-in.ts`
- `src/agentic/plugins/motion/shake.ts`
- `src/agentic/plugins/motion/speed-ramp.ts`
- `src/agentic/orchestrator/render.ts` — applies motion via FFmpeg filtergraph.

## Timeline / scenes

- `src/agentic/orchestrator/types.ts` — scene model.
- `src/agentic/timeline/*` — timeline construction and integration.
- `src/agentic/media/motion-resolver.ts` — resolves `[Motion: ...]` tags.

## Pipeline stages

- Plan / acquire / gate / verify: `src/agentic/pipeline/*`
- Compose / edit / export: `src/agentic/operations/*`
- Render orchestration: `src/agentic/orchestrator/render.ts`

## Providers

- Images: `src/lib/free-image/providers/*`
- Video: `src/lib/free-video/providers/*`
- Music: `src/music-system/providers/*`
- Voice: `src/agentic/media/tts.ts` + `src/lib/voice-engine.ts`

## UI

- `src/views/` — server-rendered portal.
- `remotion/` — Remotion compositions (non-Termux).
