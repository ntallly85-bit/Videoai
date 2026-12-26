/**
 * External or model-backed media generation is disabled unless the application
 * is explicitly running in production. This keeps development and test runs
 * from reaching paid APIs or starting heavyweight local model jobs by default.
 */
export function isSafeDevelopmentMode(): boolean {
    return process.env.NODE_ENV !== 'production';
}
