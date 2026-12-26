import { EventEmitter } from 'node:events';
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const child = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter;
    stderr: EventEmitter;
    pid: number;
    kill: (signal: string) => boolean;
};
child.stdout = new EventEmitter();
child.stderr = new EventEmitter();
child.pid = 4242;
const killSignals: string[] = [];
child.kill = (signal: string) => { killSignals.push(signal); return true; };

mock.module('child_process', {
    namedExports: {
        spawnSync: () => ({ status: 0, stdout: '', stderr: '', error: undefined }),
        spawn: () => child,
    },
});

test('runEdgeTtsAsync: abort terminates child and waits for close', async () => {
    const previousPath = process.env.EDGE_TTS_PATH;
    process.env.EDGE_TTS_PATH = '/mock/edge-tts';
    try {
        const { runEdgeTtsAsync } = await import('./voice-engine.js');
        const controller = new AbortController();
        let settled = false;
        const operation = runEdgeTtsAsync(['--text', 'mock only'], 10_000, controller.signal)
            .finally(() => { settled = true; });

        controller.abort(new Error('test cancellation'));
        await new Promise((resolve) => setImmediate(resolve));
        assert.deepEqual(killSignals, ['SIGTERM']);
        assert.equal(settled, false, 'promise must wait for subprocess close');

        child.emit('close', null);
        await assert.rejects(operation, /test cancellation/);
        assert.equal(settled, true);
    } finally {
        if (previousPath === undefined) delete process.env.EDGE_TTS_PATH;
        else process.env.EDGE_TTS_PATH = previousPath;
    }
});
