import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request } from 'express';
import { jobPage } from './job-status.view.js';

test('job scene view keeps polling while the saved scene manifest is partial', () => {
    const html = jobPage({} as Request, 'fixture-job');
    assert.match(
        html,
        /sceneState === 'creating' \|\| sceneState === 'not_started' \|\| result\.partial === true/,
    );
    assert.match(html, /lastSceneFetchAt = 0; loadScenes\(\)/);
});
