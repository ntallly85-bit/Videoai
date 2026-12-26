import assert from 'node:assert/strict';
import test from 'node:test';
import { withDeadline } from './with-deadline';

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
