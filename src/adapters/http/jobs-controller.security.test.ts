import test from 'node:test';
import assert from 'node:assert/strict';
import { redactJobDetails } from './jobs-controller.js';

test('job log details redact API keys and bearer tokens', () => {
    const result = redactJobDetails('provider apiKey=sk-test123 Authorization: Bearer secret-token password=hunter2');
    assert.equal(result?.includes('sk-test123'), false);
    assert.equal(result?.includes('secret-token'), false);
    assert.equal(result?.includes('hunter2'), false);
    assert.match(result || '', /\[REDACTED\]/);
});
