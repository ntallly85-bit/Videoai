import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { ServerManager } from './server-manager';

const appRoot = path.join(__dirname, 'test-fixtures', 'server-manager');
const tsxCliPath = path.join(appRoot, 'fake-tsx-cli.mjs');

function createManager(port: number, startupTimeoutMs = 1500): ServerManager {
    return new ServerManager({ appRoot, host: '127.0.0.1', port, startupTimeoutMs, tsxCliPath });
}

test('ServerManager starts once after readiness and stop waits for process close', async () => {
    const manager = createManager(3987);
    const firstStart = manager.startServer();
    const secondStart = manager.startServer();
    await Promise.all([firstStart, secondStart]);
    assert.equal(manager.hasServerProcess(), true);

    await manager.stopServer();
    assert.equal(manager.hasServerProcess(), false);
    await manager.stopServer();
});

test('ServerManager rejects startup when readiness times out and cleans up the child', async () => {
    const manager = createManager(3999, 100);
    await assert.rejects(manager.startServer(), /did not report readiness/);
    assert.equal(manager.hasServerProcess(), false);
});
