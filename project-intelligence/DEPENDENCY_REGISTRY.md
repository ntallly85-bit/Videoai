# DEPENDENCY_REGISTRY

Every direct dependency, why it exists, and the rules for changing it.

Source: `package.json`, `requirements.txt`, `.github/workflows/*` `[E]`.

---

## 1. Runtime dependencies (15)

| Package | Version range | Why it is here | Replaceable? |
|---|---|---|---|
| `@modelcontextprotocol/sdk` | ^1.30.0 | MCP server transport and schemas | No — core product surface |
| `@remotion/cli` | ^4.0.503 | Render/studio CLI | No |
| `@remotion/renderer` | ^4.0.503 | Programmatic render | No |
| `@remotion/captions` | ^4.0.503 | Caption data model | Partially |
| `@remotion/media-utils` | ^4.0.503 | Media probing in compositions | Partially |
| `@remotion/shapes` | ^4.0.503 | Decorative shapes | Yes, but low value |
| `@remotion/paths` | ^4.0.503 | SVG path animation | Yes, but low value |
| `@remotion/motion-blur` | ^4.0.503 | Motion blur effects | Yes |
| `@remotion/transitions` | ^4.0.503 | Scene transitions | Partially (custom transitions exist) |
| `axios` | ^1.19.0 | HTTP client for providers | Yes (Node `fetch`), but not worth churn |
| `dotenv` | ^16.4.7 | `.env` loading | Yes (Node 20+ `--env-file`) |
| `express` | ^4.21.2 | HTTP server | No — every adapter depends on it |
| `ffmpeg-static` | ^5.3.0 | Bundled ffmpeg binary | Fallback to system ffmpeg |
| `react` / `react-dom` | ^19.2.4 | Remotion compositions | No |
| `tsx` | ^4.19.2 | TS execution without a build step | Yes, at a large DX cost |
| `zod` | 3.22.3 (pinned) | Schema validation | No — pinned deliberately |

**Observation:** the dependency graph is dominated by Remotion (8 packages). That is inherent to
the product. Everything else is small and replaceable.

**Pinned version:** `zod` is pinned exactly (`3.22.3`). Do not bump it without checking the MCP
SDK's peer expectations.

## 2. Development dependencies (14)

| Package | Purpose |
|---|---|
| `typescript` ^5.7.3 | Type checking |
| `eslint` ^9.39.5 + `@eslint/js` ^9.39.5 + `typescript-eslint` ^8.0.0 | Lint |
| `eslint-config-prettier` ^10.0.0, `prettier` ^3.5.0 | Formatting |
| `@types/node` ^22.10.5, `@types/express` ^5.0.0, `@types/react` ^19.2.13, `@types/react-dom` ^19.2.3 | Types |
| `electron` ^41.1.1, `electron-builder` ^26.8.1 | Desktop |
| `ffprobe-static` ^3.1.0 | Media probing |
| `sharp` ^0.34.5 | Image processing |
| `png-to-ico` ^3.0.1 | Icon generation |

## 3. Python dependencies (2)

| Package | Purpose | Notes |
|---|---|---|
| `edge-tts` | Free Microsoft Edge neural TTS | Network required |
| `yt-dlp` | Media download | Used by download workflows |

Optional, user-installed: `diffusers`, `transformers`, `accelerate`, `torch`, `realesrgan`,
`basicsr`, `rembg` (see `README.md`).

## 4. CI actions in use

| Action | Current | Pending bump |
|---|---|---|
| `actions/checkout` | v4 | → v7 (PR #5) |
| `actions/setup-node` | v4 | → v7 (PR #4) |
| `actions/upload-artifact` | v4 | — |
| `docker/build-push-action` | v6 | → v7 (PR #3) |
| `softprops/action-gh-release` | v2 | → v3 (PR #2) |
| `actions/dependency-review-action` | v4 | → v5 (PR #1) |

## 5. Pending upgrades (from open Dependabot PRs)

| Package | From → To | Risk |
|---|---|---|
| `@remotion/cli` | 4.0.504 → 4.0.548 | Low (patch/minor within v4) |
| `sharp` | 0.34.5 → 0.35.6 | Medium (native binding; verify icon pipeline) |
| `@eslint/js` | 9.39.5 → 10.0.1 | **High** (major; flat-config rules may change) |
| `eslint-config-prettier` | 10.1.8 → 10.1.9 | Low |
| `png-to-ico` | 3.0.1 → 3.0.2 | Low |

## 6. Rules

1. **`npm ci` only.** Never `npm install` in CI; the lockfile is the contract.
2. **One upgrade per commit**, with `typecheck + lint + test:unit` green.
3. **Majors get a changelog read** and a `DECISION_LOG.md` entry.
4. **No new test framework, HTTP framework, or state manager.**
5. **No dependency that requires a daemon** (the product must stay `npm ci && npm run dev`).
6. **Justify every addition**: what code it deletes, or what capability it unlocks that would
   take more than a day to build.
7. **Licence check**: MIT/Apache-2.0/BSD only, unless recorded otherwise.
8. **Python stays minimal**; new packages must be optional and degrade gracefully.

## 7. Health signals to watch

| Signal | Command | Threshold |
|---|---|---|
| Advisories | `npm audit --omit=dev` | 0 high/critical |
| Outdated | `npm outdated` | Review quarterly |
| Bundle/install time | `time npm ci` | Regression > 30 s is suspicious |
| Node support | `engines.node` vs CI | Must match (`>=18`, CI 22) |
| Unused deps | `npx depcheck` (optional) | Remove what is unused |

## 8. Uncertainty

`npm audit` result is **not verified in this session** (no install). The project claims
"0 vulnerabilities" in `docs/IMPROVEMENT_ASSESSMENT.md` `[C]` — treat as a claim until
reproduced in P0.
