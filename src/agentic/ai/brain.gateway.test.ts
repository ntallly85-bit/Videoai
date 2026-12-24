import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgentBrain, type BrainGateway } from './brain.js';

test('AgentBrain sends creative decisions through the unified provider gateway', async () => {
    const calls: Parameters<BrainGateway['completeJson']>[0][] = [];
    const gateway: BrainGateway = {
        hasEligibleProvider: () => true,
        async completeJson<T>(request: Parameters<BrainGateway['completeJson']>[0]) {
            calls.push(request);
            return { data: { script: 'unified gateway script' } as T };
        },
    };
    const brain = new AgentBrain({ gateway });
    const result = await brain.completeJSONTask<{ script: string }>('system', 'prompt', '{"script":"..."}');
    assert.deepEqual(result, { script: 'unified gateway script' });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].task, 'agentic-brain');
    assert.match(calls[0].messages[0].content, /valid minified JSON/);
});
