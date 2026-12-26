import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveServerBinding } from './server-config.js';

test('server binding uses a dedicated VideoAI port and loopback by default', () => {
    assert.deepEqual(resolveServerBinding({}), { host: '127.0.0.1', port: 3003 });
});

test('server binding honors PORT and HOST from the environment', () => {
    assert.deepEqual(resolveServerBinding({ PORT: '4123', HOST: '0.0.0.0' }), { host: '0.0.0.0', port: 4123 });
});

test('legacy AVG_PORT override remains supported without changing PORT semantics', () => {
    assert.deepEqual(resolveServerBinding({ PORT: '4123', AVG_PORT: '4124' }), { host: '127.0.0.1', port: 4124 });
});

test('invalid port values fail clearly instead of silently binding an unintended port', () => {
    assert.throws(() => resolveServerBinding({ PORT: 'not-a-port' }), /Invalid server port/);
    assert.throws(() => resolveServerBinding({ PORT: '65536' }), /Invalid server port/);
});
