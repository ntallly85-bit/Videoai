# SECURITY_POLICY

Security and privacy requirements for Automated Video Generator. This file is binding for all
future changes made under `OPENHANDS_MASTER_SPECIFICATION.md`.

**Assessment basis:** configuration and code structure inspected statically. No penetration
test was performed and no vulnerability scanner was run in this session.

---

## 1. Threat model

| Asset | Threat | Mitigation in place |
|---|---|---|
| API keys (Pexels, Pixabay, Gemini, OpenRouter, ElevenLabs, upload-post) | Leak via logs, API responses, generated files | `ERROR_SANITIZE=true`, sanitising logger `[E]` |
| User files under `input/` | Path traversal, overwrite | `src/lib/path-safety.ts` `[E]` |
| Local machine | Remote admin access | `HOST=127.0.0.1` default, `local-only` middleware, `ALLOW_UNSAFE_REMOTE_ADMIN=0` `[E]` |
| Rendered output | Unintended publication | Publishing opt-in (`UPLOAD_POST_ENABLED=false`), `--post` explicit `[E]` |
| Downloaded media | Malicious file / zip bomb / oversized download | `MAX_DOWNLOAD_BYTES`, ffprobe validation `[E]` |
| Dependencies | Supply-chain compromise | Dependabot, `dependency-review.yml`, CodeQL `[E]` |
| User privacy | Telemetry leaking scripts/media | No telemetry found `[E]` |

## 2. Mandatory controls

### 2.1 Secrets

- **SEC-1** Secrets come only from the environment (`.env` or process env). Never committed.
- **SEC-2** No secret may appear in: logs, HTTP responses, error messages, job files,
  `output/`, or `workspace/` artefacts.
- **SEC-3** `ERROR_SANITIZE` defaults to `true` and must not be disabled in shipped defaults.
- **SEC-4** Any new code path that logs an HTTP request/response must pass through the
  sanitiser, including provider error bodies (they sometimes echo the key).
- **SEC-5** `.env` is git-ignored; `.env.example` contains placeholders only. This must be
  verified in CI (a secret-scan step is recommended).

### 2.2 Network exposure

- **SEC-6** Default bind is loopback. Binding to `0.0.0.0` is a deliberate operator action.
- **SEC-7** Admin/unsafe routes stay behind `local-only.ts` unless `ALLOW_UNSAFE_REMOTE_ADMIN=1`
  is set, and then only `GET`/`HEAD` are permitted.
- **SEC-8** `TRUST_PROXY` stays `0` unless a reverse proxy is genuinely in front.
- **SEC-9** CORS is same-origin unless `ALLOWED_ORIGINS` lists explicit origins. Never `*`.
- **SEC-10** Rate limiting applies to the portal/API (`src/middleware/rate-limit.ts`).

### 2.3 Filesystem

- **SEC-11** All user-supplied paths resolve through `path-safety.ts`; reject `..`, absolute
  paths outside the roots, and symlink escapes.
- **SEC-12** Writes are confined to `output/`, `workspace/`, and the music cache.
- **SEC-13** Destructive operations (delete, overwrite, truncate) require
  `ALLOW_UNSAFE_MCP_TOOLS=1` when exposed through MCP.
- **SEC-14** Temp files are created inside the workspace and cleaned on failure.

### 2.4 Untrusted media

- **SEC-15** Enforce `MAX_DOWNLOAD_BYTES` per file and a stall timeout.
- **SEC-16** Validate content with ffprobe before use; reject unparseable media.
- **SEC-17** Never execute anything from a downloaded artefact.

### 2.5 Agent safety

- **SEC-18** An agent may read, plan, fetch and render. It may **not** publish, upload, delete
  user data, or change credentials without explicit confirmation.
- **SEC-19** MCP tools must declare destructive behaviour and be off by default.
- **SEC-20** Agent-driven runs must record every decision (source chosen, asset approved,
  gate result) in the run log so a human can audit the output.

### 2.6 Supply chain

- **SEC-21** `npm ci` from the committed lockfile only.
- **SEC-22** New dependencies require a `DECISION_LOG.md` entry with the maintenance status and
  licence of the package.
- **SEC-23** `npm audit --omit=dev` stays free of high/critical findings; advisories are
  triaged within one release cycle.
- **SEC-24** GitHub Actions stay pinned to major versions and are reviewed before major bumps.

## 3. Privacy

- **SEC-25** No analytics, telemetry or crash reporting that transmits user content, paths,
  scripts, or media.
- **SEC-26** The only outbound traffic is to providers the user explicitly configured.
- **SEC-27** `UPDATE_CHECK_ENABLED=true` performs a version check only; it must not send
  identifying data.
- **SEC-28** Logs are local files; retention is the operator's responsibility.

## 4. Incident response

1. Stop the affected surface (unset the key, stop the server).
2. Rotate the exposed credential at the provider.
3. Search logs/artefacts for the leaked value and purge.
4. Add a regression test (SEC-2/SEC-4) that would have caught it.
5. Record in `KNOWN_ISSUES.md` and, if user-visible, in `CHANGELOG.md`.

## 5. Open security questions

| ID | Question | Needs |
|---|---|---|
| SQ-1 | Is there a secret-scanning step in CI? | Check workflows (CodeQL present; secret scan not observed) |
| SQ-2 | Does the portal expose any route without rate limiting? | Route inventory audit |
| SQ-3 | Are uploaded/generated files served with safe content types? | Check `file-routes.ts` static handling |
| SQ-4 | Does the MCP server validate tool arguments against schemas? | Check `register-*.ts` zod usage |

These are recorded, not assumed resolved.
