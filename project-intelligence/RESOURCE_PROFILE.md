# RESOURCE_PROFILE

What this product costs to run, and the constraints any change must respect.

**Measurement status:** the numbers in §1 are from the repository (file sizes, configured
limits). The numbers in §4 are **not measured in this session** — they are the targets the
project documents or implies, and must be replaced with real measurements during P0.

---

## 1. Repository footprint (measured)

| Item | Value | Source |
|---|---|---|
| Clone size | 119 MB (incl. `.git` and demo media) | `du -sh` |
| Tracked files | 1,148 | `git ls-files` |
| TypeScript/TSX | ~98,747 lines | `wc -l` |
| Python | ~19,491 lines | `wc -l` |
| Docs | 80 files under `docs/` | `ls docs` |
| Committed media | 11 `.mp4`, 4 `.png` (demo assets) | `git ls-files` |

## 2. Runtime requirements (from configuration and docs)

| Resource | Requirement | Evidence |
|---|---|---|
| Node.js | ≥ 18 (CI uses 22) | `package.json` `engines`, `ci.yml` |
| Python | Needed for Edge-TTS / `yt-dlp` speech paths | `requirements.txt` |
| FFmpeg / FFprobe | Required for render and edit operations; bundled via `ffmpeg-static` with a system fallback | `package.json`, `README.md` pitfalls |
| RAM | Must work on 6 GB; AI jobs serialised deliberately | `README.md` "6GB RAM safe"; `docs/ROADMAP.md` |
| CPU | Render-bound; GPU optional | `Dockerfile.gpu`, `--gpu` flag |
| Disk | Media cache + `output/`; per-file download cap 150 MB | `MAX_DOWNLOAD_BYTES=157286400` |
| Network | Optional by design; offline path exists (bundled media, procedural music) | `.env.example`, `README.md` |

## 3. Configured safety limits

| Limit | Default | Env var |
|---|---|---|
| Concurrent jobs | 1 | `MAX_CONCURRENT_JOBS` |
| Max download size | 150 MB | `MAX_DOWNLOAD_BYTES` |
| Download stall timeout | 30 s | `DOWNLOAD_STALL_TIMEOUT_MS` |
| FFmpeg op timeout | 30 s | `AGENTIC_FFMPEG_TIMEOUT_MS` |
| FFprobe timeout | 15 s | `AGENTIC_FFPROBE_TIMEOUT_MS` |
| Fetch retries | 2 | `ACQUIRE_FETCH_ATTEMPTS` |
| Fetch soft deadline | 150 s | `ACQUIRE_FETCH_DEADLINE_MS` |
| Download soft deadline | 90 s | `ACQUIRE_SOFT_DEADLINE_MS` |
| Outer pipeline timebox | 300 s | `ACQUIRE_TIMEBOX_MS` |
| Music provider timeout | 15 s | `MUSIC_PROVIDER_TIMEOUT` |
| LLM (brain) timeout | 20 s | `BRAIN_TIMEOUT_MS` |
| Ollama timeout | 120 s | `OLLAMA_TIMEOUT_MS` |
| Gemini timeout | 30 s | `GEMINI_TIMEOUT_MS` |

## 4. Performance targets (⚠ unmeasured — to be replaced in P0)

| Metric | Target | How to measure |
|---|---|---|
| Cold install → first video | ≤ 15 min (4-core/8 GB, network) | Time the README quick start |
| 60 s portrait render wall time | ≤ 3 min on 4-core | `time npm run agentic -- ...` |
| Peak RSS during render | < 2 GB | `/usr/bin/time -v` or a sampler in the E2E test |
| Portal non-render route p95 | < 300 ms | `request-context` timings |
| Render success rate | ≥ 98% | Batch run log |
| Resume without re-fetch | 100% of completed scenes | `--resume` run |

## 5. Constraints for future changes

1. **No new always-on service.** The product must stay `npm ci && npm run dev`.
2. **No mandatory GPU.** GPU paths must degrade to CPU.
3. **No mandatory API key.** Every capability needs a LOCAL or FREE path.
4. **Serialise heavy AI work by default** (6 GB machines are the reference).
5. **Bound every external call** with a timeout and every download with a size cap.
6. **Do not add build steps** that lengthen the install path by more than ~30 s.

## 6. Cost model (self-hosted)

| Component | Cost |
|---|---|
| Remotion, Express, React, TypeScript, Node | $0 |
| Edge-TTS / Voicebox / Kokoro | $0 |
| Openverse / Wikimedia / Internet Archive / ccMixter | $0 |
| Pexels / Pixabay | $0 with a free key |
| Ollama local vision | $0 (electricity) |
| Gemini / OpenRouter / ElevenLabs / SiliconFlow | Paid or quota-limited — **opt-in only** |

The only recurring cost is hardware and electricity. Any change that introduces a mandatory
paid dependency breaks the product's core promise.
