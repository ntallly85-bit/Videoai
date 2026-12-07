# Implementation Roadmap

> Ordered by dependency. Each phase requires the previous.

## Phase 0 — Media foundation (done 2026-12-07)

- [x] Env vars `FFMPEG_BIN`, `FFPROBE_BIN`.
- [x] ffprobe shim.
- [x] Remotion bundler shim.
- [x] `postinstall` linker.
- [x] `verify:termux` check.
- [x] Server boots on Termux.

## Phase 1 — End-to-end smoke test

- [ ] Generate a single scene with a static image.
- [ ] Generate voiceover via edge-tts.
- [ ] Compose to MP4.
- [ ] Verify output with ffprobe.

## Phase 2 — Motion verification

- [ ] Confirm Ken Burns applied on a still image.
- [ ] Confirm Parallax / Punch-in / Shake produce expected output.
- [ ] Compare against desktop-rendered reference.

## Phase 3 — Real content

- [ ] Full script → scenes → assets → voice → render.
- [ ] Measure memory and disk usage on the phone.
- [ ] Document pitfalls.

## Phase 4 — Polish

- [ ] Add `serve:termux` health endpoint (optional).
- [ ] Adapt UI touch ergonomics if needed.
- [ ] Update upstream `README` with a Termux note (only if approved).
