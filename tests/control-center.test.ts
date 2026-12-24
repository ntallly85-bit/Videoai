import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { dashboardPage } from '../src/views/dashboard.view';

describe('control center view', () => {
    const html = dashboardPage({} as never);

    it('links every studio area from one control panel', () => {
        for (const href of [
            '/settings#production',
            '/settings#identity',
            '/settings#audio',
            '/settings#media',
            '/settings#assistant',
            '/settings#services',
            '/settings#gateways',
            '/settings#presets',
            '/settings#preview',
            '/ai-providers',
            '/dashboard',
            '/',
        ]) {
            assert.match(html, new RegExp(`href="${ href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }"`), `missing ${href}`);
        }
        assert.match(html, /لوحة التحكم/);
        assert.match(html, /أقسام الاستوديو/);
    });

    it('renders Arabic RTL and keeps the live status hooks', () => {
        assert.match(html, /dir="rtl"/);
        assert.match(html, /lang="ar"/);
        for (const id of ['metric-total', 'metric-processing', 'metric-completed', 'metric-device', 'dashboard-jobs', 'dashboard-device']) {
            assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
        }
    });
});
