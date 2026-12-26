export interface ServerBinding {
    host: string;
    port: number;
}

/**
 * Resolve the local HTTP bind address without assuming that the traditional
 * development port is available. AVG_PORT remains a backwards-compatible
 * override; PORT is the documented primary setting.
 */
export function resolveServerBinding(env: NodeJS.ProcessEnv = process.env): ServerBinding {
    const host = env.HOST?.trim() || '127.0.0.1';
    const configuredPort = env.AVG_PORT?.trim() || env.PORT?.trim();
    const port = configuredPort ? Number(configuredPort) : 3003;

    if (!Number.isInteger(port) || port < 0 || port > 65535) {
        throw new Error(`Invalid server port "${configuredPort}". Set PORT to an integer from 0 to 65535.`);
    }

    return { host, port };
}
