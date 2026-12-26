import test from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { downloadPinterestImage, searchPinterestImages } from './pinflow.js';

test('Pinterest connection rejection returns no results, not a successful fake image', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () => { throw new Error('mock offline'); });
    try {
        assert.deepEqual(await searchPinterestImages('mountain lake'), []);
    } finally {
        fetchMock.mock.restore();
    }
});

test('Pinterest body-read failure is bounded by its abort signal and returns no download', async () => {
    let signal: AbortSignal | undefined;
    const fetchMock = mock.method(globalThis, 'fetch', async (_input: any, init?: RequestInit) => {
        signal = init?.signal as AbortSignal;
        return { ok: true, json: async () => { throw new Error('mock body read failure'); } } as unknown as Response;
    });
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-pinflow-'));
    try {
        assert.deepEqual(await searchPinterestImages('forest'), []);
        assert.equal(signal?.aborted, false);
        const failDownload = mock.method(globalThis, 'fetch', async () => { throw new Error('mock offline'); });
        try {
            assert.equal(await downloadPinterestImage('https://i.pinimg.com/736x/mock.jpg', root, 'image.jpg'), '');
            assert.equal(fs.existsSync(path.join(root, 'image.jpg')), false);
        } finally {
            failDownload.mock.restore();
        }
    } finally {
        fetchMock.mock.restore();
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('Pinterest download rejects successful non-image responses without writing a file', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () => ({
        ok: true,
        headers: { get: () => 'text/html; charset=utf-8' },
        arrayBuffer: async () => Buffer.from('<html>not an image</html>'),
    }) as unknown as Response);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-pinflow-content-type-'));
    const destination = path.join(root, 'not-an-image.jpg');
    try {
        assert.equal(await downloadPinterestImage('https://i.pinimg.com/736x/mock.jpg', root, 'not-an-image.jpg'), '');
        assert.equal(fs.existsSync(destination), false);
    } finally {
        fetchMock.mock.restore();
        fs.rmSync(root, { recursive: true, force: true });
    }
});
