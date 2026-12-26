/**
 * error-sanitize.ts — Security-conscious error message sanitization.
 *
 * Strips API keys, tokens, passwords, and URLs with credentials from
 * error messages before they are logged or displayed to users.
 */

const URL_USERINFO_RE = /((?:https?|wss?):\/\/)([^/\s?#@]*:[^/\s?#@]*@)/gi;
const API_KEY_RE = /([?&](?:api[_-]?key|access[_-]?token|token|key|secret|password)=)([^&\s]+)/gi;
const BEARER_RE = /(Bearer\s+)[A-Za-z0-9._-]+/gi;
const BASIC_RE = /(Basic\s+)[A-Za-z0-9+/=]+/gi;
// Provider-style headers/fields (e.g. "xi-api-key: abc123", "apiKey=abc123",
// "Authorization: abc") that do NOT use a Bearer prefix.
const HEADER_KEY_RE = /\b(x[-_]?api[-_]?key|api[-_]?key|apikey|authorization|secret)\b(\s*[:=]\s*["']?)([A-Za-z0-9._\-]{6,})["']?/gi;
// OpenAI/Anthropic-style literal keys ("sk-...", "sk-ant-...") inline in text.
const SK_KEY_RE = /\bsk-[A-Za-z0-9._\-]{6,}/g;

/** Sanitize an error message to remove sensitive information */
export function sanitizeError(error: unknown): string {
    let message: string;
    
    if (error instanceof Error) {
        message = error.message;
    } else if (typeof error === 'string') {
        message = error;
    } else {
        message = String(error);
    }

    // Strip URLs with embedded credentials
    message = message.replace(URL_USERINFO_RE, '$1***:***@');
    
    // Strip API keys from query parameters
    message = message.replace(API_KEY_RE, '$1***');
    
    // Strip Bearer tokens
    message = message.replace(BEARER_RE, '$1***');
    
    // Strip Basic auth
    message = message.replace(BASIC_RE, '$1***');

    // Strip provider-style header/field keys (xi-api-key, api_key, authorization, …)
    message = message.replace(HEADER_KEY_RE, '$1$2***');

    // Strip inline OpenAI/Anthropic-style keys (sk-…)
    message = message.replace(SK_KEY_RE, 'sk-***');

    return message;
}

/** Sanitize a URL to remove query parameters with potential secrets */
export function sanitizeUrl(url: string): string {
    try {
        const parsed = new URL(url);
        const params = parsed.searchParams;
        for (const key of Array.from(params.keys())) {
            if (/api[_-]?key|access[_-]?token|token|key|secret|password/i.test(key)) {
                params.set(key, '***');
            }
        }
        return parsed.toString();
    } catch {
        return url;
    }
}

/** Create a sanitized error (for re-throwing) */
export function createSanitizedError(original: Error): Error {
    const sanitized = sanitizeError(original.message);
    const error = new Error(sanitized);
    error.stack = original.stack;
    return error;
}
