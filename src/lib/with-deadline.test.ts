import assert from 'node:assert/strict';
import test from 'node:test';
import { describeStageFailure, runAbortableStage, withDeadline } from './with-deadline';

test('withDeadline resolves when the operation finishes before the deadline', async () => {
    const result = await withDeadline(async () => 'done', Date.now() + 1000, 'test stage');
    assert.equal(result, 'done');
});

test('withDeadline rejects an operation that does not settle before the deadline', async () => {
    await assert.rejects(
        withDeadline(() => new Promise<string>(() => undefined), Date.now() + 15, 'stuck stage'),
        /Pipeline deadline exceeded during stuck stage\./,
    );
});

test('withDeadline rejects immediately when the deadline has already expired', async () => {
    await assert.rejects(
        withDeadline(async () => 'late', Date.now() - 1, 'expired stage'),
        /Pipeline deadline exceeded during expired stage\./,
    );
});

test('runAbortableStage resolves successful operations and logs safe metadata', async () => {
    const originalInfo = console.info;
    const entries: unknown[][] = [];
    console.info = (...args: unknown[]) => { entries.push(args); };
    try {
        assert.equal(await runAbortableStage({
            jobId: 'job-1', stage: 'render', timeoutMs: 1000, shouldCancel: () => false,
            operation: async () => 'ok',
        }), 'ok');
        assert.equal(entries.length, 2);
        assert.deepEqual(entries.map((entry) => (entry[1] as { event: string }).event), ['start', 'end']);
        assert.equal((entries[0][1] as { timeoutMs: number }).timeoutMs, 1000);
        assert.equal((entries[1][1] as { jobId: string }).jobId, 'job-1');
    } finally {
        console.info = originalInfo;
    }
});

test('runAbortableStage aborts on timeout and waits for the original operation finally block', async () => {
    let finalized = false;
    await assert.rejects(runAbortableStage({
        jobId: 'job-2', stage: 'upload', timeoutMs: 10, shouldCancel: () => false,
        operation: async (signal) => {
            try {
                await new Promise<void>((resolve) => {
                    if (signal.aborted) resolve();
                    else signal.addEventListener('abort', () => resolve(), { once: true });
                });
                await new Promise((resolve) => setTimeout(resolve, 15));
                return 'finished';
            } finally {
                finalized = true;
            }
        },
    }), /timeout/);
    assert.equal(finalized, true);
});

test('describeStageFailure redacts secrets and keeps provider/operation context', () => {
    const error = new Error(
        'request failed: Bearer goodlookingtoken123 xi-api-key: abcdef123456 api_key=supersecret99 sk-proj-abcdefghij',
    ) as Error & { provider?: string; operation?: string };
    error.provider = 'ElevenLabs';
    error.operation = 'text-to-speech';

    const failure = describeStageFailure(error);
    assert.equal(failure.provider, 'ElevenLabs');
    assert.equal(failure.operation, 'text-to-speech');
    for (const secret of ['goodlookingtoken123', 'abcdef123456', 'supersecret99', 'sk-proj-abcdefghij']) {
        assert.ok(!failure.errorMessage.includes(secret), `message must not leak ${secret}`);
    }
});

test('runAbortableStage logs a secret-redacted operation-error cause with provider and operation', async () => {
    const originalInfo = console.info;
    const entries: unknown[][] = [];
    console.info = (...args: unknown[]) => {
        entries.push(args);
    };
    try {
        const error = new Error('provider boom while Bearer secret-token-xyz') as Error & {
            provider?: string;
            operation?: string;
        };
        error.provider = 'Saved Provider';
        error.operation = 'image-generation';
        await assert.rejects(
            runAbortableStage({
                jobId: 'job-op-error',
                stage: 'scene-image-generation-1',
                timeoutMs: 1000,
                shouldCancel: () => false,
                operation: async () => {
                    throw error;
                },
            }),
            /provider boom/,
        );
        const errorEntry = entries
            .map((entry) => entry[1] as Record<string, unknown>)
            .find((fields) => fields && fields.event === 'error');
        assert.ok(errorEntry, 'an error log entry must be emitted');
        assert.equal(errorEntry?.reason, 'operation-error');
        assert.equal(errorEntry?.provider, 'Saved Provider');
        assert.equal(errorEntry?.operation, 'image-generation');
        assert.match(String(errorEntry?.errorMessage), /provider boom/);
        assert.ok(!JSON.stringify(errorEntry).includes('secret-token-xyz'), 'log must not leak the bearer token');
    } finally {
        console.info = originalInfo;
    }
});

test('runAbortableStage supports manual cancellation and waits for operation cleanup', async () => {
    let cancel = false;
    let finalized = false;
    const result = runAbortableStage({
        jobId: 'job-3', stage: 'process', timeoutMs: 1000, shouldCancel: () => cancel,
        operation: async (signal) => {
            try {
                await new Promise<void>((resolve) => {
                    if (signal.aborted) resolve();
                    else signal.addEventListener('abort', () => resolve(), { once: true });
                });
            } finally {
                finalized = true;
            }
            return 'cleaned';
        },
    });
    cancel = true;
    await assert.rejects(result, /manual-cancellation/);
    assert.equal(finalized, true);
});
