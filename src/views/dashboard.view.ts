import { Request } from 'express';
import { PROJECT_NAME } from '../constants/config';
import { layout } from './layout.view';

export function dashboardPage(_req: Request, cspNonce?: string): string {
    const body = `
    <style>
      .dashboard-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:16px; margin:24px 0; }
      .dashboard-card { background:var(--surface); border:1px solid var(--line); border-radius:var(--radius-lg); padding:20px; }
      .dashboard-card strong { display:block; font-size:32px; margin-top:8px; }
      .dashboard-columns { display:grid; grid-template-columns:1.4fr 1fr; gap:24px; }
      #dashboard-jobs { display:grid; gap:10px; }
      .dashboard-job { display:flex; justify-content:space-between; gap:16px; align-items:center; padding:14px; border:1px solid var(--line); border-radius:var(--radius-md); }
      @media (max-width: 760px) { .dashboard-grid,.dashboard-columns { grid-template-columns:1fr 1fr; } }
      @media (max-width: 420px) { .dashboard-grid,.dashboard-columns { grid-template-columns:1fr; } }
    </style>
    <section class="hero-surface">
      <span class="eyebrow">VideoAI Control Center</span>
      <h1>Dashboard Overview</h1>
      <p class="lead small">Live status from the job store, renderer and local device.</p>
      <div class="toolbar" style="margin-top:20px; gap:12px;">
        <a class="button" href="/">Create video</a>
        <a class="button secondary" href="/jobs">Open job monitor</a>
      </div>
    </section>
    <section class="dashboard-grid" aria-label="Overview metrics">
      <div class="dashboard-card"><span class="muted">All jobs</span><strong id="metric-total">—</strong></div>
      <div class="dashboard-card"><span class="muted">Processing</span><strong id="metric-processing">—</strong></div>
      <div class="dashboard-card"><span class="muted">Completed</span><strong id="metric-completed">—</strong></div>
      <div class="dashboard-card"><span class="muted">Device</span><strong id="metric-device">—</strong></div>
    </section>
    <section class="dashboard-grid" aria-label="Production libraries">
      <a class="dashboard-card" href="/#workspace"><span class="muted">Projects</span><strong id="metric-projects">—</strong></a>
      <a class="dashboard-card" href="/#workspace"><span class="muted">Templates</span><strong id="metric-templates">—</strong></a>
      <a class="dashboard-card" href="/#workspace"><span class="muted">Characters</span><strong id="metric-characters">—</strong></a>
      <a class="dashboard-card" href="/#workspace"><span class="muted">Channels</span><strong id="metric-channels">—</strong></a>
    </section>
    <section class="dashboard-columns">
      <div class="panel glass" style="padding:24px;"><h2>Recent jobs</h2><div id="dashboard-jobs"><p class="muted">Loading jobs...</p></div></div>
      <div class="panel glass" style="padding:24px;"><h2>Device checks</h2><div id="dashboard-device"><p class="muted">Loading device status...</p></div></div>
    </section>`;
    const script = `
      const escapeText = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
      const loadDashboard = async () => {
        try {
          const [overviewResponse, jobsResponse, deviceResponse] = await Promise.all([
            fetch('/api/overview'), fetch('/api/jobs?page=1&pageSize=8'), fetch('/api/device')
          ]);
          const overview = await overviewResponse.json();
          const jobs = await jobsResponse.json();
          const device = await deviceResponse.json();
          if (!overview.success || !jobs.success || !device.success) throw new Error('Dashboard API failed');
          const counts = overview.data.jobs.byStatus || {};
          document.getElementById('metric-total').textContent = overview.data.jobs.total;
          document.getElementById('metric-processing').textContent = (counts.processing || 0) + (counts.pending || 0);
          document.getElementById('metric-completed').textContent = counts.completed || 0;
          document.getElementById('metric-device').textContent = overview.data.device.overall;
          document.getElementById('metric-projects').textContent = overview.data.catalogs.projects;
          document.getElementById('metric-templates').textContent = overview.data.catalogs.templates;
          document.getElementById('metric-characters').textContent = overview.data.catalogs.characters;
          document.getElementById('metric-channels').textContent = overview.data.catalogs.channels;
          document.getElementById('dashboard-jobs').innerHTML = (jobs.data || []).map((job) => '<div class="dashboard-job"><div><strong>' + escapeText(job.title || job.id) + '</strong><div class="muted">' + escapeText(job.message || '') + '</div></div><span class="eyebrow">' + escapeText(job.status) + '</span></div>').join('') || '<p class="muted">No jobs yet.</p>';
          document.getElementById('dashboard-device').innerHTML = (device.data.checks || []).map((check) => '<p><strong>' + escapeText(check.name) + '</strong><br><span class="muted">' + escapeText(check.status) + ' — ' + escapeText(check.detail) + '</span></p>').join('');
        } catch (error) {
          document.getElementById('dashboard-jobs').innerHTML = '<p class="muted">Unable to load dashboard data.</p>';
          document.getElementById('dashboard-device').innerHTML = '<p class="muted">Device status unavailable.</p>';
          console.error(error);
        }
      };
      loadDashboard();
      const dashboardTimer = window.setInterval(loadDashboard, 10000);
      window.addEventListener('pagehide', () => window.clearInterval(dashboardTimer));
    `;
    return layout(`Dashboard | ${PROJECT_NAME}`, body, { robots: 'noindex, nofollow', cspNonce }, script);
}
