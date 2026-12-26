/**
 * External or model-backed media generation is disabled unless the run is
 * explicitly allowed. This keeps tests and development tooling from reaching
 * paid APIs or starting heavyweight local model jobs by default.
 *
 * Opt-outs, in order of intent:
 *   - NODE_ENV=production          the deployed runtime
 *   - ALLOW_MEDIA_GENERATION=true  a local production run (server scripts set it)
 *   - SAFE_DEVELOPMENT_MODE=false  the explicit kill switch
 */
export function isSafeDevelopmentMode(): boolean {
    if (process.env.NODE_ENV === 'production') return false;
    if (process.env.ALLOW_MEDIA_GENERATION === 'true') return false;
    if (process.env.SAFE_DEVELOPMENT_MODE === 'false') return false;
    return true;
}

/** Explains a blocked run instead of failing silently. */
export const SAFE_DEVELOPMENT_MODE_HINT =
    'Set ALLOW_MEDIA_GENERATION=true (or NODE_ENV=production) to allow real generation.';
