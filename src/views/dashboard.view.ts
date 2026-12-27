import { Request } from 'express';
import { PROJECT_NAME } from '../constants/config';
import { layout } from './layout.view';

const CONTROL_SECTIONS: Array<{ href: string; icon: string; title: string; description: string }> = [
    { href: '/settings#production', icon: 'clapperboard', title: 'الإنتاج والقوالب', description: 'الأبعاد، الدقة، الجودة، الانتقالات، الفيديو الافتراضي.' },
    { href: '/settings#identity', icon: 'user-round', title: 'الشخصيات والهوية', description: 'الشخصيات المحفوظة، المظهر، الحركة، العلامة المائية.' },
    { href: '/settings#audio', icon: 'mic', title: 'الصوت والتعليق', description: 'مزوّدات TTS، الصوت العربي، السرعة، الموسيقى والمؤثرات.' },
    { href: '/settings#media', icon: 'images', title: 'مكتبة الوسائط', description: 'الصور والفيديو والأصوات المحلية وربطها بالمشروعات.' },
    { href: '/settings#assistant', icon: 'bot', title: 'المساعد الذكي', description: 'النموذج، المهام المسموحة، تخطيط المشاهد وتحليل السيناريو.' },
    { href: '/settings#services', icon: 'plug', title: 'الخدمات والتكاملات', description: 'خدمات الإنتاج والوسائط والصوت وقنوات النشر.' },
    { href: '/settings#gateways', icon: 'network', title: 'بوابات الذكاء الاصطناعي', description: 'FreeLLMAPI وOmniRoute وسياسة التناوب.' },
    { href: '/settings#presets', icon: 'bookmark', title: 'الملفات الشخصية', description: 'إعدادات محفوظة وإعدادات كل مشروع ونسخها.' },
    { href: '/ai-providers', icon: 'sparkles', title: 'مزوّدو AI والنماذج', description: 'إضافة مزوّد، مفاتيح، نماذج، اختبار، ترتيب الأولوية.' },
    { href: '/settings#preview', icon: 'eye', title: 'المعاينة والتصدير', description: 'المعاينة قبل التصدير، الصورة المصغرة، الثقة.' },
];

function sectionCard(item: (typeof CONTROL_SECTIONS)[number]): string {
    return `<a class="control-card" href="${item.href}">
        <span class="control-icon" aria-hidden="true"><i data-lucide="${item.icon}"></i></span>
        <strong>${item.title}</strong>
        <span class="control-desc">${item.description}</span>
        <span class="control-go">فتح <i data-lucide="arrow-left"></i></span>
    </a>`;
}

export function dashboardPage(_req: Request, cspNonce?: string): string {
    const body = `
    <style>
      .control-shell { direction: rtl; text-align: right; max-width: 1180px; margin: 0 auto; padding: 28px 18px 64px; display: grid; gap: 26px; font-family: 'Cairo', 'Inter', system-ui, sans-serif; }
      .control-hero { position: relative; overflow: hidden; padding: 30px; border-radius: 26px; border: 1px solid var(--line); background: linear-gradient(135deg, var(--surface), var(--brand-soft)); }
      .control-hero h1 { margin: 8px 0 6px; font-size: clamp(1.7rem, 5vw, 2.5rem); }
      .control-hero p { margin: 0; color: var(--muted); max-width: 640px; }
      .control-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 20px; }
      .control-metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
      .metric-card { background: var(--surface); border: 1px solid var(--line); border-radius: 18px; padding: 16px; display: grid; gap: 4px; }
      .metric-card span { color: var(--muted); font-size: 12px; font-weight: 700; }
      .metric-card strong { font-size: 30px; line-height: 1.2; }
      .control-title-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
      .control-title-row h2 { margin: 0; font-size: 20px; }
      .control-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 14px; }
      .control-card { position: relative; display: grid; gap: 5px; padding: 18px; border-radius: 20px; border: 1px solid var(--line); background: var(--surface); color: var(--ink); text-decoration: none; transition: transform .16s ease, border-color .16s ease, box-shadow .16s ease; }
      .control-card:hover { transform: translateY(-3px); border-color: var(--brand); box-shadow: var(--shadow); }
      .control-icon { width: 40px; height: 40px; border-radius: 13px; display: grid; place-items: center; background: var(--brand-soft); color: var(--brand); margin-bottom: 4px; }
      .control-icon i { width: 20px; height: 20px; }
      .control-desc { color: var(--muted); font-size: 12px; line-height: 1.7; }
      .control-go { display: inline-flex; align-items: center; gap: 4px; margin-top: 6px; color: var(--brand); font-size: 12px; font-weight: 800; }
      .control-go i { width: 14px; height: 14px; }
      .control-columns { display: grid; grid-template-columns: 1.4fr 1fr; gap: 18px; }
      .control-panel { background: var(--surface); border: 1px solid var(--line); border-radius: 20px; padding: 20px; }
      .control-panel h2 { margin: 0 0 12px; font-size: 18px; }
      .job-list { display: grid; gap: 8px; }
      .job-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 11px 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface-soft); }
      .job-row strong { font-size: 13px; display: block; }
      .job-row small { color: var(--muted); font-size: 11px; }
      .job-status { font-size: 11px; font-weight: 800; padding: 4px 9px; border-radius: 999px; background: var(--brand-soft); color: var(--brand); white-space: nowrap; }
      .device-list { display: grid; gap: 8px; }
      .device-row { border-bottom: 1px solid var(--line); padding-bottom: 8px; font-size: 12px; }
      .device-row:last-child { border-bottom: none; padding-bottom: 0; }
      .device-row span { color: var(--muted); display: block; }
      .control-libraries { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }
      .library-link { display: grid; gap: 2px; padding: 14px; border-radius: 15px; background: var(--surface-soft); border: 1px solid var(--line); text-decoration: none; color: var(--ink); }
      .library-link span { color: var(--muted); font-size: 11px; font-weight: 700; }
      .library-link strong { font-size: 22px; }
      @media (max-width: 860px) { .control-columns { grid-template-columns: 1fr; } .control-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @media (max-width: 460px) { .control-metrics { grid-template-columns: 1fr; } .control-hero { padding: 22px; } }
    </style>
    <div class="control-shell">
      <section class="control-hero">
        <span class="eyebrow">VideoAI Control Center</span>
        <h1>لوحة التحكم</h1>
        <p>كل صفحات الاستوديو تعمل كمنظومة واحدة: أنشئ الفيديو من هنا، وخصّص الإنتاج والصوت والشخصيات والمزوّدين من مركز الإعدادات.</p>
        <div class="control-actions">
          <a class="button" href="/"><i data-lucide="plus-circle" style="width:17px;height:17px;vertical-align:middle;margin-inline-end:5px;"></i> إنشاء فيديو</a>
          <a class="button secondary" href="/settings"><i data-lucide="settings" style="width:17px;height:17px;vertical-align:middle;margin-inline-end:5px;"></i> مركز الإعدادات</a>
          <a class="button secondary" href="/storyboard"><i data-lucide="images" style="width:17px;height:17px;vertical-align:middle;margin-inline-end:5px;"></i> فيديو من صورك</a>
          <a class="button secondary" href="/ai-providers"><i data-lucide="sparkles" style="width:17px;height:17px;vertical-align:middle;margin-inline-end:5px;"></i> مزوّدو الذكاء الاصطناعي</a>
          <a class="button secondary" href="/jobs"><i data-lucide="activity" style="width:17px;height:17px;vertical-align:middle;margin-inline-end:5px;"></i> مراقبة المهام</a>
        </div>
      </section>

      <section class="control-metrics" aria-label="مؤشرات عامة">
        <div class="metric-card"><span>إجمالي المهام</span><strong id="metric-total">—</strong></div>
        <div class="metric-card"><span>قيد المعالجة</span><strong id="metric-processing">—</strong></div>
        <div class="metric-card"><span>مكتملة</span><strong id="metric-completed">—</strong></div>
        <div class="metric-card"><span>حالة الجهاز</span><strong id="metric-device">—</strong></div>
      </section>

      <section>
        <div class="control-title-row"><h2>أقسام الاستوديو</h2><a href="/settings" class="nav-link">إدارة كل الإعدادات</a></div>
        <div class="control-grid" style="margin-top:14px;">
          ${CONTROL_SECTIONS.map(sectionCard).join('')}
        </div>
      </section>

      <section>
        <div class="control-title-row"><h2>المكتبة والتصدير</h2><a href="/#recent-videos" class="nav-link">كل الفيديوهات</a></div>
        <div class="control-libraries" style="margin-top:14px;">
          <a class="library-link" href="/settings#presets"><span>المشروعات</span><strong id="metric-projects">—</strong></a>
          <a class="library-link" href="/settings#production"><span>القوالب</span><strong id="metric-templates">—</strong></a>
          <a class="library-link" href="/settings#identity"><span>الشخصيات</span><strong id="metric-characters">—</strong></a>
          <a class="library-link" href="/settings#identity"><span>قنوات النشر</span><strong id="metric-channels">—</strong></a>
          <a class="library-link" href="/video-download"><span>تنزيل الفيديو</span><strong>↧</strong></a>
        </div>
      </section>

      <section class="control-columns">
        <div class="control-panel"><h2>أحدث المهام</h2><div id="dashboard-jobs" class="job-list"><p class="muted">جارٍ تحميل المهام...</p></div></div>
        <div class="control-panel"><h2>فحوصات الجهاز</h2><div id="dashboard-device" class="device-list"><p class="muted">جارٍ تحميل الحالة...</p></div></div>
      </section>
    </div>`;

    const script = `
      const escapeText = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
      const STATUS_AR = { pending: 'بالانتظار', processing: 'قيد المعالجة', completed: 'مكتملة', failed: 'فاشلة', cancelled: 'ملغاة' };
      const DEVICE_AR = { ok: 'سليم', pass: 'سليم', healthy: 'سليم', degraded: 'متوسط', warning: 'تحذير', fail: 'متعطل', unhealthy: 'متعطل', unknown: 'غير معروف' };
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
          const overall = overview.data.device.overall;
          document.getElementById('metric-device').textContent = DEVICE_AR[overall] || overall;
          document.getElementById('metric-projects').textContent = overview.data.catalogs.projects;
          document.getElementById('metric-templates').textContent = overview.data.catalogs.templates;
          document.getElementById('metric-characters').textContent = overview.data.catalogs.characters;
          document.getElementById('metric-channels').textContent = overview.data.catalogs.channels;
          document.getElementById('dashboard-jobs').innerHTML = (jobs.data || []).map((job) => '<div class="job-row"><div><strong>' + escapeText(job.title || job.id) + '</strong><small>' + escapeText(job.message || '') + '</small></div><span class="job-status">' + escapeText(STATUS_AR[job.status] || job.status) + '</span></div>').join('') || '<p class="muted">لا توجد مهام بعد. ابدأ بإنشاء فيديو.</p>';
          document.getElementById('dashboard-device').innerHTML = (device.data.checks || []).map((check) => '<div class="device-row"><strong>' + escapeText(check.name) + '</strong><span>' + escapeText(DEVICE_AR[check.status] || check.status) + ' — ' + escapeText(check.detail) + '</span></div>').join('') || '<p class="muted">لا توجد فحوصات.</p>';
        } catch (error) {
          document.getElementById('dashboard-jobs').innerHTML = '<p class="muted">تعذّر تحميل المهام.</p>';
          document.getElementById('dashboard-device').innerHTML = '<p class="muted">حالة الجهاز غير متاحة.</p>';
          console.error(error);
        }
      };
      loadDashboard();
      const dashboardTimer = window.setInterval(loadDashboard, 10000);
      window.addEventListener('pagehide', () => window.clearInterval(dashboardTimer));
    `;
    return layout(`لوحة التحكم | ${PROJECT_NAME}`, body, {
        robots: 'noindex, nofollow',
        cspNonce,
        lang: 'ar',
        dir: 'rtl',
        description: 'لوحة تحكم VideoAI: إنشاء الفيديو، مركز الإعدادات، مزوّدو الذكاء الاصطناعي، المكتبة، وحالة الإنتاج.',
    }, script);
}
