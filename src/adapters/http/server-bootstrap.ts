import { execFile } from 'child_process';
import type { Server } from 'node:http';
import { HOST, PORT } from '../../constants/config';
import app from '../../app';
import { initializeJobQueue } from '../../services/job.service';
import { redactSecrets } from '../../agentic/operations/security.js';

export { app as expressApp };

export type ServerReadinessState = 'stopped' | 'starting' | 'ready' | 'failed';
export interface ServerReadiness {
    state: ServerReadinessState;
    host: string;
    port: number;
    error?: string;
}

let readiness: ServerReadiness = { state: 'stopped', host: HOST, port: PORT };
let activeServer: Server | null = null;
let startPromise: Promise<void> | null = null;
let crashGuardsInstalled = false;

/** Install process-level crash reporting once without exposing secrets. */
function installCrashGuards(): void {
    if (crashGuardsInstalled) return;
    crashGuardsInstalled = true;
    let unhandledRejectionCount = 0;
    let uncaughtExceptionCount = 0;

    process.on('unhandledRejection', (reason: unknown) => {
        unhandledRejectionCount++;
        const raw = reason instanceof Error ? `${reason.message}\n${reason.stack ?? ''}` : String(reason);
        console.error(`[SERVER] Unhandled rejection #${unhandledRejectionCount}: ${redactSecrets(raw)}`);
    });

    process.on('uncaughtException', (error: Error, origin: string) => {
        uncaughtExceptionCount++;
        const raw = `${error.message}\n${error.stack ?? ''}`;
        console.error(`[SERVER] Uncaught exception #${uncaughtExceptionCount} (${origin}): ${redactSecrets(raw)}`);
    });

    const memoryCheck = setInterval(() => {
        const usage = process.memoryUsage();
        const heapUsedMB = Math.round(usage.heapUsed / 1024 / 1024);
        if (heapUsedMB > 512) {
            console.warn(`[SERVER] High memory usage: heap=${heapUsedMB}MB, rss=${Math.round(usage.rss / 1024 / 1024)}MB`);
        }
    }, 60_000);
    memoryCheck.unref();
}

export function getServerReadiness(): ServerReadiness {
    return { ...readiness };
}

export function startServer(port?: number, host?: string): Promise<void> {
    const listenPort = port ?? PORT;
    const listenHost = host?.trim() || HOST;
    if (!Number.isInteger(listenPort) || listenPort < 0 || listenPort > 65535) {
        return Promise.reject(new Error(`Invalid PORT ${listenPort}. Choose an integer from 0 to 65535.`));
    }

    if (activeServer || startPromise) {
        if (readiness.port === listenPort && readiness.host === listenHost && startPromise) return startPromise;
        return Promise.reject(new Error(
            `VideoAI HTTP server is already ${readiness.state} at ${readiness.host}:${readiness.port}; refusing to create a second server.`,
        ));
    }

    installCrashGuards();
    readiness = { state: 'starting', host: listenHost, port: listenPort };

    let resolveStart!: () => void;
    let rejectStart!: (error: Error) => void;
    const promise = new Promise<void>((resolve, reject) => {
        resolveStart = resolve;
        rejectStart = reject;
    });
    startPromise = promise;

    const resetFailedStart = (error: NodeJS.ErrnoException) => {
        const detail = error.code === 'EADDRINUSE'
            ? `VideoAI cannot bind to ${listenHost}:${listenPort} because the address is already in use. Set PORT and/or HOST to a free address. No other service was stopped.`
            : `VideoAI HTTP server failed to start at ${listenHost}:${listenPort}: ${error.message}`;
        readiness = { state: 'failed', host: listenHost, port: listenPort, error: detail };
        console.error(`[SERVER] ${detail}`);
        activeServer = null;
        startPromise = null;
        rejectStart(Object.assign(new Error(detail), { code: error.code }));
    };

    try {
        const server = app.listen(listenPort, listenHost) as Server;
        activeServer = server;
        server.once('listening', () => {
            readiness = { state: 'ready', host: listenHost, port: listenPort };
            resolveStart();
        });
        server.on('error', (error: NodeJS.ErrnoException) => {
            if (readiness.state === 'starting') {
                resetFailedStart(error);
                return;
            }
            readiness = {
                state: 'failed',
                host: listenHost,
                port: listenPort,
                error: `HTTP server error at ${listenHost}:${listenPort}: ${error.message}`,
            };
            console.error(`[SERVER] ${readiness.error}`);
        });
    } catch (error) {
        resetFailedStart(error as NodeJS.ErrnoException);
    }

    return promise;
}

export async function stopServer(): Promise<void> {
    const server = activeServer;
    if (!server) {
        if (readiness.state !== 'failed') readiness = { state: 'stopped', host: HOST, port: PORT };
        startPromise = null;
        return;
    }

    if (server.listening) {
        await new Promise<void>((resolve, reject) => {
            server.close((error) => error ? reject(error) : resolve());
        });
    }
    if (activeServer === server) {
        activeServer = null;
        startPromise = null;
        readiness = { state: 'stopped', host: HOST, port: PORT };
    }
}

export function shouldAutoStartServer(): { shouldStart: boolean; isBackgroundWorker: boolean } {
    const isElectronMain = !!(process.versions as any).electron && !process.env.ELECTRON_BACKEND_SERVER;
    const isBackgroundWorker = !!process.env.ELECTRON_BACKEND_SERVER;
    return { shouldStart: !isElectronMain || isBackgroundWorker, isBackgroundWorker };
}

export async function runServerEntry(): Promise<void> {
    const { shouldStart, isBackgroundWorker } = shouldAutoStartServer();
    if (!shouldStart) return;

    try {
        await startServer();
        initializeJobQueue();
        console.log(`[SERVER] VideoAI HTTP server ready at http://${HOST}:${PORT}`);
        if (!isBackgroundWorker && !process.env.PREFIX && process.env.OPEN_BROWSER !== '0' && process.platform !== 'win32') {
            const command = process.platform === 'darwin' ? 'open' : 'xdg-open';
            execFile(command, [`http://${HOST}:${PORT}`], (error) => {
                if (error) console.warn(`[SERVER] Could not open a browser automatically: ${error.message}`);
            });
        }
    } catch (error) {
        await stopServer().catch((stopError) => {
            console.error(`[SERVER] Failed to close HTTP server after startup failure: ${String(stopError)}`);
        });
        process.exitCode = 1;
        console.error(`[SERVER] Startup aborted: ${error instanceof Error ? error.message : String(error)}`);
    }
}
