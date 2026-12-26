import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

const configState: { HOST: string; PORT: number } = { HOST: '127.0.0.1', PORT: 3003 };
const execCalls: string[] = [];
const initializeQueue = mock.fn();
const mockServers: Array<EventEmitter & { listening: boolean; close: (callback?: (error?: Error) => void) => void }> = [];
let nextListenError: NodeJS.ErrnoException | undefined;

const mockApp = {
    listen: mock.fn((port: number, host: string) => {
        const server = new EventEmitter() as EventEmitter & {
            listening: boolean;
            close: (callback?: (error?: Error) => void) => void;
        };
        server.listening = false;
        server.close = (callback) => {
            server.listening = false;
            setImmediate(() => callback?.());
        };
        mockServers.push(server);
        const failure = nextListenError;
        nextListenError = undefined;
        setImmediate(() => {
            if (failure) {
                server.emit('error', failure);
            } else {
                server.listening = true;
                server.emit('listening');
            }
        });
        return server as any;
    }),
    use: () => {}, get: () => {}, post: () => {}, delete: () => {}, set: () => {}, disable: () => {},
};

mock.module('child_process', {
    namedExports: {
        execFile: mock.fn((cmd: string, args: string[], _callback?: (error: Error | null) => void) => {
            execCalls.push(`${cmd} ${args.join(' ')}`);
            return {} as any;
        }),
    },
});
mock.module('../../constants/config', {
    namedExports: { get HOST() { return configState.HOST; }, get PORT() { return configState.PORT; } },
});
mock.module('../../agentic/operations/security.js', {
    namedExports: { redactSecrets: (value: string) => value },
});
mock.module('../../app', { defaultExport: mockApp, namedExports: { expressApp: mockApp } });
mock.module('../../services/job.service', { namedExports: { initializeJobQueue: initializeQueue } });

async function bootstrap() {
    return import('./server-bootstrap.js');
}

test('server-bootstrap exports the mocked Express app', async () => {
    const mod = await bootstrap();
    assert.equal(mod.expressApp, mockApp);
});

test('server-bootstrap reports normal, Electron-main, and background-worker startup modes', async () => {
    const mod = await bootstrap();
    delete (process.versions as any).electron;
    delete process.env.ELECTRON_BACKEND_SERVER;
    assert.deepEqual(mod.shouldAutoStartServer(), { shouldStart: true, isBackgroundWorker: false });

    (process.versions as any).electron = '28.0.0';
    assert.deepEqual(mod.shouldAutoStartServer(), { shouldStart: false, isBackgroundWorker: false });
    process.env.ELECTRON_BACKEND_SERVER = '1';
    assert.deepEqual(mod.shouldAutoStartServer(), { shouldStart: true, isBackgroundWorker: true });
    delete process.env.ELECTRON_BACKEND_SERVER;
    delete (process.versions as any).electron;
});

test('startServer honors a custom port and is idempotent for the same endpoint', async () => {
    const mod = await bootstrap();
    const before = mockApp.listen.mock.calls.length;
    const first = mod.startServer(3456, '127.0.0.1');
    const second = mod.startServer(3456, '127.0.0.1');
    assert.equal(first, second);
    await Promise.all([first, second]);
    assert.equal(mockApp.listen.mock.calls.length, before + 1);
    assert.equal(mockApp.listen.mock.calls.at(-1)?.arguments[0], 3456);
    assert.equal(mod.getServerReadiness().state, 'ready');
    await assert.rejects(mod.startServer(3457), /refusing to create a second server/);
    await mod.stopServer();
    assert.equal(mod.getServerReadiness().state, 'stopped');
});

test('EADDRINUSE gives a clear error and leaves the existing service untouched', async () => {
    const mod = await bootstrap();
    const before = mockApp.listen.mock.calls.length;
    const conflict = Object.assign(new Error('address already in use'), { code: 'EADDRINUSE' });
    nextListenError = conflict;
    await assert.rejects(mod.startServer(), (error: any) =>
        error.code === 'EADDRINUSE' && /PORT and\/or HOST/.test(error.message) && /No other service was stopped/.test(error.message),
    );
    assert.equal(mockApp.listen.mock.calls.length, before + 1);
    assert.equal(mockServers.at(-1)?.listening, false);
    assert.equal(execCalls.length, 0);
    assert.equal(mod.getServerReadiness().state, 'failed');
});

test('a failed bind can be retried and invalid ports never call listen', async () => {
    const mod = await bootstrap();
    const before = mockApp.listen.mock.calls.length;
    await assert.rejects(mod.startServer(-1), /Invalid PORT/);
    assert.equal(mockApp.listen.mock.calls.length, before);
    await mod.startServer(0);
    assert.equal(mod.getServerReadiness().state, 'ready');
    await mod.stopServer();
});

test('runServerEntry initializes the job queue after the HTTP listener is ready', async () => {
    const mod = await bootstrap();
    const before = initializeQueue.mock.calls.length;
    process.env.PREFIX = '/termux-test';
    process.env.OPEN_BROWSER = '0';
    try {
        await mod.runServerEntry();
        assert.equal(initializeQueue.mock.calls.length, before + 1);
        assert.equal(mod.getServerReadiness().state, 'ready');
    } finally {
        delete process.env.PREFIX;
        delete process.env.OPEN_BROWSER;
        await mod.stopServer();
    }
});
