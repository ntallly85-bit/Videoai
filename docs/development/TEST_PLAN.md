# Test Plan

## Automated checks

    npm run typecheck        # tsc --noEmit
    npm run verify:termux    # media layer
    npm test                 # unit + render (subset)

## Manual checks (Termux)

- `curl http://127.0.0.1:3003/` returns 200 by default (or the configured `PORT`).
- Portal page loads in browser.
- `/api/health` (if exists) reports OK.
- Assets (logo, manifest) serve.

## Acceptance criteria — Phase 1

- A single scene renders to MP4 with a still image and voiceover.
- ffprobe confirms duration, codec, resolution.
- Audio is audible and synced.

## Regression policy

Before any structural change:

1. Run `npm run typecheck`.
2. Run `npm run verify:termux`.
3. Run `npm run serve:termux` and confirm HTTP 200.
