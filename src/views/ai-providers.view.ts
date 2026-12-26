import { escapeHtml, layout } from './layout.view.js';
import { PROJECT_NAME } from '../constants/config.js';
import { PROVIDER_PRESETS } from '../lib/ai/provider-catalog.js';
import { providerManagerMarkup, providerManagerScript, providerManagerStyles } from './components/ai-provider-manager.js';
import { imageProvidersService, type ImageSupport } from '../services/image-providers.service.js';
import type { Request } from 'express';

const IMAGE_SUPPORT_LABEL: Record<ImageSupport, string> = {
    verified: 'مؤكّد (نجح توليد حقيقي)',
    declared: 'مُعلن (محوّل متاح)',
    candidate: 'مرشّح (يتطلب اختباراً)',
    'chat-only': 'محادثة فقط',
    incompatible: 'غير متوافق',
    unknown: 'غير معروف (اكتشاف)',
};

/** Read-only unified image-provider table across FreeLLMAPI + VideoAI (no keys). */
function imageProvidersSection(): string {
    let rows: ReturnType<typeof imageProvidersService.list> = [];
    let order: string[] = [];
    try {
        rows = imageProvidersService.list();
        order = imageProvidersService
            .rank({ allowPaidFallback: true, maxCandidates: 50 })
            .ordered.map((row) => row.id);
    } catch {
        rows = [];
        order = [];
    }
    const freeLlm = rows.filter((row) => row.source === 'FreeLLMAPI');
    const tableRows = rows.length
        ? rows
              .map((row) => {
                  const testLabel = row.lastTestResult === 'ok' ? 'ناجح' : row.lastTestResult === 'failed' ? 'فاشل' : '—';
                  const rank = order.indexOf(row.id);
                  const models = row.imageModels.length ? row.imageModels.slice(0, 3).join(', ') : '—';
                  return `<tr>
                    <td>${escapeHtml(row.source)}</td>
                    <td>${escapeHtml(row.name)}</td>
                    <td>${escapeHtml(row.effectiveModel || row.model || '—')}</td>
                    <td>${escapeHtml(models)}</td>
                    <td>${escapeHtml(row.protocol)}</td>
                    <td class="${row.connected ? 'ok' : 'muted'}">${row.connected ? 'متصل' : 'غير متصل'}</td>
                    <td>${escapeHtml(IMAGE_SUPPORT_LABEL[row.imageSupport])}</td>
                    <td>${row.hasApiKey ? 'محفوظ' : 'غير محفوظ'}</td>
                    <td>${row.isDefault ? 'نعم' : 'لا'}</td>
                    <td>${rank >= 0 ? rank + 1 : '—'}</td>
                    <td>${escapeHtml(testLabel)}</td>
                    <td><button type="button" data-image-test="${escapeHtml(row.providerId)}">اختبار صورة</button></td>
                </tr>`;
              })
              .join('')
        : '<tr><td colspan="12" class="muted">لا توجد مزوّدات مسجّلة بعد.</td></tr>';
    const options = freeLlm.length
        ? freeLlm.map((row) => `<option value="${escapeHtml(row.providerId)}">${escapeHtml(row.name)}</option>`).join('')
        : '<option value="">لا يوجد مزوّد FreeLLMAPI</option>';
    return `<div class="card-block" id="image-providers" style="margin-top:18px">
        <h3 style="margin:0 0 6px">مزوّدات الصور الموحّدة</h3>
        <p class="muted" style="margin:0 0 12px">مزوّدات FreeLLMAPI ومزوّدات VideoAI في قائمة واحدة، والمفاتيح محفوظة ومشفّرة ولا تُعرض هنا. «ترتيب fallback» هو الترتيب الفعلي الذي يولّد به المحرّك المشاهد. FreeLLMAPI يصبح «مرشّحاً» بعد اكتشاف واجهة <code>/v1/images/generations</code>، و«مؤكّداً» بعد نجاح توليد صورة حقيقية.</p>
        <div style="overflow:auto">
            <table class="stats-table">
                <thead><tr>
                    <th>مصدر المفتاح</th><th>المزوّد</th><th>نموذج الطلب</th><th>نماذج الصور</th><th>البروتوكول</th>
                    <th>الاتصال</th><th>دعم الصور</th><th>المفتاح</th><th>افتراضي</th><th>ترتيب fallback</th><th>آخر اختبار</th><th>اختبار</th>
                </tr></thead>
                <tbody>${tableRows}</tbody>
            </table>
        </div>
        <pre id="img-test-result" class="muted" style="white-space:pre-wrap;margin:10px 0 0"></pre>
        <div style="margin-top:16px;border-top:1px dashed var(--line-strong);padding-top:14px">
            <h4 style="margin:0 0 6px">اكتشاف دعم الصور في FreeLLMAPI (مجاني)</h4>
            <p class="muted" style="margin:0 0 8px">طلبات GET فقط (نماذج + فحص واجهة الصور). لا يولّد صورة ولا يستهلك رصيداً.</p>
            <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
                <select id="img-discover-provider" style="flex:1;min-width:220px;padding:9px;border-radius:10px;border:1px solid var(--line);background:var(--surface-soft);color:var(--ink)">${options}</select>
                <button id="img-discover-btn" type="button">اكتشاف</button>
            </div>
            <pre id="img-discover-result" class="muted" style="white-space:pre-wrap;margin:10px 0 0"></pre>
        </div>
    </div>`;
}

export function aiProvidersPage(_req: Request, nonce?: string): string {
    const directCount = PROVIDER_PRESETS.length;
    const body = `<main class="settings-shell" style="max-width:1180px;margin:0 auto;padding:32px 18px;direction:rtl">
        <style>
            ${providerManagerStyles}
            .settings-shell { display: grid; gap: 18px; }
            .tab-nav { display: flex; gap: 8px; flex-wrap: wrap; border-bottom: 1px solid var(--line); padding-bottom: 10px; }
            .tab-nav a { padding: 8px 14px; border-radius: 999px; border: 1px solid var(--line); text-decoration: none; color: var(--ink); font-size: 13px; font-weight: 600; background: var(--surface); }
            .tab-nav a.active { background: var(--brand); color: #fff; border-color: var(--brand); }
            .tab-panel[hidden] { display: none; }
            .tab-panel { display: grid; gap: 14px; }
            .card-block { border: 1px solid var(--line); border-radius: 18px; padding: 18px; background: var(--surface); }
            .kv { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px,1fr)); gap: 10px; }
            .kv div { background: var(--surface-soft); border-radius: 12px; padding: 10px; }
            .kv strong { display: block; font-size: 18px; }
            .log-table, .stats-table { width: 100%; border-collapse: collapse; font-size: 12px; }
            .log-table th, .log-table td, .stats-table th, .stats-table td { padding: 6px; border-bottom: 1px solid var(--line); text-align: right; }
            .ok { color: var(--success); } .bad { color: var(--error); }
            #preview-form textarea { width: 100%; min-height: 120px; }
            .preview-table { width: 100%; border-collapse: collapse; font-size: 13px; }
            .preview-table th, .preview-table td { padding: 7px; border-bottom: 1px solid var(--line); text-align: right; }
            .grid-4 { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(170px,1fr)); }
            .grid-4 label { display: grid; gap: 4px; font-size: 12px; font-weight: 600; }
            .grid-4 input, .grid-4 select { padding: 9px; border-radius: 10px; border: 1px solid var(--line); background: var(--surface-soft); color: var(--ink); }
            .inline-checks { display: flex; gap: 16px; flex-wrap: wrap; font-size: 13px; }
        </style>

        <header>
            <p style="margin:0"><a href="/dashboard">← لوحة التحكم</a> · <a href="/settings">مركز الإعدادات</a> · <a href="/">استوديو البناء</a></p>
            <h1 style="margin:8px 0 4px">مركز الذكاء الاصطناعي</h1>
            <p class="muted" style="margin:0">بوابات ومزوّدات ونماذج وتناوب تلقائي. كل استدعاءات LLM في VideoAI تمر من هنا.</p>
        </header>

        <nav class="tab-nav" role="tablist">
            <a href="#direct" data-tab="direct" class="active">المزوّدات المباشرة (${directCount})</a>
            <a href="#gateways" data-tab="gateways">بوابات الذكاء الاصطناعي (5)</a>
            <a href="#routing" data-tab="routing">التناوب والسجل</a>
            <a href="#director" data-tab="director">المخرج الذكي</a>
            <a href="#identity" data-tab="identity">الهوية والصوت</a>
        </nav>

        <section class="tab-panel" data-panel="direct">
            <div class="card-block">
                ${providerManagerMarkup('direct')}
                <div style="margin-top:16px;border-top:1px dashed var(--line-strong);padding-top:14px">
                    <h3 style="margin:0 0 8px">اكتشاف Ollama المحلي</h3>
                    <form id="ollama-form" style="display:flex;gap:10px;flex-wrap:wrap">
                        <input name="baseUrl" type="url" value="http://127.0.0.1:11434" style="flex:1;min-width:220px;padding:9px;border-radius:10px;border:1px solid var(--line);background:var(--surface-soft);color:var(--ink)">
                        <button type="submit">اكتشاف النماذج</button>
                    </form>
                    <p id="ollama-feedback" class="muted" role="status"></p>
                </div>
            </div>
        </section>

        <section class="tab-panel" data-panel="gateways" hidden>
            <div class="card-block">
                <p class="muted" style="margin:0 0 10px">هذه المجموعة مخصّصة لبوابات التجميع والتوجيه فقط: FreeLLMAPI وOmniRoute وFreeLLMAPI Extended وFree LLM Gateway وfreellmpool. لكل بوابة مفتاحها وعنوانها ونماذجها واستبعاداتها، ولا تُخلط مع غيرها.</p>
                ${providerManagerMarkup('gateways')}
            </div>
            ${imageProvidersSection()}
        </section>

        <section class="tab-panel" data-panel="routing" hidden>
            <div class="card-block">
                <h2 style="margin:0 0 6px">سياسة التناوب</h2>
                <p class="muted" style="margin:0 0 12px">Round Robin يبدّل المزوّد بعد كل عملية ناجحة. Auto Routing يترك اختيار النموذج للبوابة عبر "auto". تدوير النماذج داخل المزوّد إعداد منفصل.</p>
                <form id="routing-form" class="grid-4">
                    <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="enabled"> تفعيل التناوب التلقائي</label>
                    <label>الوضع
                        <select name="mode"><option value="round-robin">Round Robin</option><option value="auto-routing">Auto Routing</option></select>
                    </label>
                    <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="rotateModels"> تدوير النماذج داخل المزوّد</label>
                    <label>عدد المحاولات الكلي<input type="number" name="maxAttempts" min="1" max="10" value="3"></label>
                    <label>الانتظار بين المحاولات (ms)<input type="number" name="retryDelayMs" min="0" max="60000" value="500"></label>
                    <label>مهلة الطلب (ms)<input type="number" name="requestTimeoutMs" min="100" max="300000" value="60000"></label>
                    <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap">
                        <button type="submit">حفظ السياسة</button>
                        <button type="button" id="routing-reset" class="secondary">تصفير مؤشر التناوب</button>
                        <button type="button" id="logs-clear" class="secondary">مسح السجل</button>
                    </div>
                </form>
                <p id="routing-feedback" class="muted" role="status"></p>
                <div id="routing-cursor" class="muted"></div>
            </div>
            <div class="card-block">
                <h3 style="margin:0 0 8px">الإجماليات</h3>
                <div id="routing-totals" class="kv"></div>
            </div>
            <div class="card-block">
                <h3 style="margin:0 0 8px">أداء المزوّدين</h3>
                <div style="overflow:auto"><table class="stats-table"><thead><tr><th>المزوّد</th><th>نجاح</th><th>فشل</th><th>آخر استخدام</th><th>آخر نموذج</th></tr></thead><tbody id="routing-stats"></tbody></table></div>
            </div>
            <div class="card-block">
                <h3 style="margin:0 0 8px">سجل الاستخدام</h3>
                <div style="overflow:auto"><table class="log-table"><thead><tr><th>الوقت</th><th>المهمة</th><th>المزوّد</th><th>النموذج</th><th>النتيجة</th><th>المحاولات</th><th>المدة</th><th>خطأ</th></tr></thead><tbody id="routing-log"></tbody></table></div>
            </div>
        </section>

        <section class="tab-panel" data-panel="director" hidden>
            <div class="card-block">
                <h2 style="margin:0 0 6px">توجيهات المخرج الذكي</h2>
                <p class="muted">عند تعطيل التوجيه أو فشل المزوّد يعود المخرج تلقائيًا إلى التخطيط الحتمي دون إيقاف الإنتاج.</p>
                <form id="director-form" class="grid-4">
                    <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="enabled"> تفعيل التوجيه الذكي</label>
                    <label>المزوّد
                        <select name="providerId" id="director-provider"><option value="">تلقائي — حسب سياسة التناوب</option></select>
                    </label>
                    <label>لغة التوجيه
                        <select name="directionLanguage"><option value="ar">العربية</option><option value="en">English</option></select>
                    </label>
                    <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="hookFirst"> افتتاحية من أقوى مشهد</label>
                    <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="variablePacing"> إيقاع متغير حسب الطاقة</label>
                    <div><button type="submit">حفظ التوجيهات</button></div>
                </form>
                <p id="director-status" class="muted"></p>
                <p id="director-feedback" class="muted" role="status"></p>
            </div>
            <div class="card-block">
                <h3 style="margin-top:0">معاينة على سيناريو</h3>
                <p class="muted">يحلل السيناريو بمحلل المشاهد الحقيقي ثم يعرض توجيهات المخرج دون تشغيل الرندر.</p>
                <form id="preview-form" style="display:grid;gap:10px">
                    <textarea name="script" rows="5" required placeholder="اكتب السيناريو هنا، مع وسوم [Visual: ...] اختياريًا">هل تعلم أن الصحراء تخفي كنوزًا؟ [Visual: desert dunes sunrise]
الماء كان أساس الحياة في القوافل القديمة. [Visual: ancient caravan water well]
اليوم تحوّلت تلك الطرق إلى قصص يرويها المسافرون. [Visual: travelers desert night]</textarea>
                    <div style="display:flex;gap:10px;flex-wrap:wrap">
                        <input name="title" placeholder="العنوان" style="flex:1;min-width:160px;padding:9px;border-radius:10px;border:1px solid var(--line);background:var(--surface-soft);color:var(--ink)">
                        <select name="orientation"><option value="portrait">عمودي</option><option value="landscape">أفقي</option><option value="square">مربع</option></select>
                        <select name="language"><option value="ar">والعربية</option><option value="en">English</option></select>
                        <button type="submit">معاينة التوجيهات</button>
                    </div>
                </form>
                <div id="preview-results" style="margin-top:12px"></div>
            </div>
            <div class="card-block">
                <h3 style="margin-top:0">تحليلات المخرج</h3>
                <div id="director-analytics" class="muted">جارٍ تحميل التقرير...</div>
            </div>
        </section>

        <section class="tab-panel" data-panel="identity" hidden>
            <div class="card-block">
                <h2 style="margin:0 0 6px">الهوية البصرية</h2>
                <p class="muted">هوية واحدة تُطبَّق على الصور المولّدة: شخصية متكررة + علامة تجارية + أسلوب فني. لا تُحفظ أي مفاتيح هنا، فقط أوصاف ومسارات صور مرجعية محلية.</p>
                <form id="identity-form" class="grid-4">
                    <label>اسم الهوية<input name="name" required placeholder="مثال: شخصية المذيع"></label>
                    <label>الوصف<input name="description" placeholder="اختياري"></label>
                    <label>الشخصية — وصف<input name="characterName" placeholder="اسم الشخصية"></label>
                    <label>الشخصية — برومبت<input name="characterPrompt" placeholder="رجل أربعيني، لحية قصيرة…"></label>
                    <label>الشخصية — سلبي<input name="characterNegative" placeholder="بدون نظارات…"></label>
                    <label>صور مرجعية (مفصولة بفاصلة)<input name="characterRefs" placeholder="workspace/refs/face.png"></label>
                    <label>المراجع — الطريقة<select name="referenceStrategy"><option value="collage">دمج في لوحة واحدة</option><option value="first">الصورة الأولى فقط</option><option value="all">كل الصور</option></select></label>
                    <label>Seed<input name="seed" type="number" min="0" placeholder="12345"></label>
                    <label>العلامة — الاسم<input name="brandName" placeholder="اسم القناة"></label>
                    <label>العلامة — الألوان<input name="brandColors" placeholder="#1f6feb, #0b1220"></label>
                    <label>العلامة — الشعار<input name="brandLogo" placeholder="workspace/refs/logo.png"></label>
                    <label>العلامة — التوقيع<input name="brandTagline" placeholder="شعار قصير"></label>
                    <label>الأسلوب — برومبت<input name="stylePrompt" placeholder="إضاءة سينمائية، عدسة 35mm…"></label>
                    <label>الأسلوب — سلبي<input name="styleNegative" placeholder="بدون ضباب…"></label>
                    <label>الأسلوب — التدرّج<input name="styleGrade" placeholder="cinematic"></label>
                    <div><button type="submit">حفظ الهوية</button></div>
                </form>
                <p id="identity-feedback" class="muted" role="status"></p>
                <div id="identities" style="display:grid;gap:12px"></div>
            </div>
            <div class="card-block">
                <h2 style="margin:0 0 6px">ElevenLabs — أصوات الفيديو</h2>
                <p class="muted">يُشفّر المفتاح داخل التخزين المحلي ولا يُعاد إلى المتصفح. سيستخدمه محرك الصوت تلقائيًا عند اختيار ElevenLabs.</p>
                <form id="eleven-form" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
                    <input name="apiKey" type="password" autocomplete="new-password" placeholder="مفتاح ElevenLabs" style="flex:1;min-width:240px">
                    <button type="submit">حفظ المفتاح</button>
                    <button type="button" id="eleven-test" class="secondary">اختبار الاتصال</button>
                    <button type="button" id="eleven-remove" class="secondary">حذف المفتاح</button>
                </form>
                <p id="eleven-status" class="muted" role="status">جارٍ تحميل حالة المفتاح...</p>
                <div id="eleven-voices" class="muted"></div>
            </div>
        </section>
    </main>`;

    const script = `
${providerManagerScript()}

(function () {
    var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); };
    function api(url, options) {
        return fetch(url, options).then(function (r) {
            return r.json().catch(function () { return { success: false, error: 'استجابة غير صالحة' }; }).then(function (j) {
                if (!r.ok || !j.success) throw new Error(j.error || ('HTTP ' + r.status));
                return j.data;
            });
        });
    }

    // Tabs
    var links = document.querySelectorAll('.tab-nav a[data-tab]');
    function activate(tab) {
        links.forEach(function (link) { link.classList.toggle('active', link.getAttribute('data-tab') === tab); });
        document.querySelectorAll('.tab-panel').forEach(function (panel) { panel.hidden = panel.getAttribute('data-panel') !== tab; });
    }
    links.forEach(function (link) {
        link.addEventListener('click', function (event) { event.preventDefault(); var tab = link.getAttribute('data-tab'); history.replaceState(null, '', '#' + tab); activate(tab); });
    });
    activate(['gateways','direct','routing','director','identity'].indexOf(location.hash.slice(1)) >= 0 ? location.hash.slice(1) : 'direct');

    // Routing policy
    var routingForm = document.getElementById('routing-form');
    var routingFeedback = document.getElementById('routing-feedback');
    var cursorBox = document.getElementById('routing-cursor');
    var totalsBox = document.getElementById('routing-totals');
    var statsBody = document.getElementById('routing-stats');
    var logBody = document.getElementById('routing-log');

    function renderRouting(snapshot) {
        var s = snapshot.settings;
        routingForm.elements.enabled.checked = s.enabled;
        routingForm.elements.mode.value = s.mode;
        routingForm.elements.rotateModels.checked = s.rotateModels;
        routingForm.elements.maxAttempts.value = s.maxAttempts;
        routingForm.elements.retryDelayMs.value = s.retryDelayMs;
        routingForm.elements.requestTimeoutMs.value = s.requestTimeoutMs;
        var last = snapshot.cursor && snapshot.cursor.lastProviderId;
        cursorBox.textContent = last ? ('آخر مزوّد استُخدم: ' + last + ' — العملية القادمة تبدأ من التالي.') : 'لم يبدأ التناوب بعد.';
        var t = snapshot.totals || {};
        totalsBox.innerHTML = [
            '<div><strong>' + esc(t.requests || 0) + '</strong><span class="muted">إجمالي الطلبات</span></div>',
            '<div><strong class="ok">' + esc(t.successes || 0) + '</strong><span class="muted">نجاح</span></div>',
            '<div><strong class="bad">' + esc(t.failures || 0) + '</strong><span class="muted">فشل</span></div>',
            '<div><strong>' + esc(t.totalTokens || 0) + '</strong><span class="muted">توكنز</span></div>'
        ].join('');
        statsBody.innerHTML = (snapshot.perProvider || []).map(function (p) {
            return '<tr><td>' + esc(p.providerName) + '</td><td class="ok">' + esc(p.success) + '</td><td class="bad">' + esc(p.failure) + '</td><td>' + esc(p.lastUsedAt ? new Date(p.lastUsedAt).toLocaleString() : '—') + '</td><td>' + esc(p.lastModel || '—') + '</td></tr>';
        }).join('') || '<tr><td colspan="5" class="muted">لا توجد بيانات بعد.</td></tr>';
        logBody.innerHTML = (snapshot.entries || []).map(function (e) {
            return '<tr><td>' + esc(new Date(e.at).toLocaleString()) + '</td><td>' + esc(e.task) + '</td><td>' + esc(e.providerName) + '</td><td>' + esc(e.model) + '</td><td class="' + (e.ok ? 'ok' : 'bad') + '">' + (e.ok ? 'ناجح' : 'فاشل') + '</td><td>' + esc(e.attempts) + '</td><td>' + esc(e.durationMs) + 'ms</td><td>' + esc(e.error || '') + '</td></tr>';
        }).join('') || '<tr><td colspan="8" class="muted">السجل فارغ.</td></tr>';
    }
    function loadRouting() {
        return api('/api/ai/routing').then(renderRouting).catch(function (error) { routingFeedback.textContent = 'تعذر تحميل السياسة: ' + error.message; });
    }
    routingForm.addEventListener('submit', function (event) {
        event.preventDefault();
        var body = {
            enabled: routingForm.elements.enabled.checked,
            mode: routingForm.elements.mode.value,
            rotateModels: routingForm.elements.rotateModels.checked,
            maxAttempts: Number(routingForm.elements.maxAttempts.value),
            retryDelayMs: Number(routingForm.elements.retryDelayMs.value),
            requestTimeoutMs: Number(routingForm.elements.requestTimeoutMs.value)
        };
        api('/api/ai/routing', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
            .then(function (data) { routingFeedback.textContent = 'تم حفظ سياسة التناوب.'; renderRouting(data.snapshot); })
            .catch(function (error) { routingFeedback.textContent = 'تعذر الحفظ: ' + error.message; });
    });
    document.getElementById('routing-reset').addEventListener('click', function () {
        api('/api/ai/routing/reset', { method: 'POST' }).then(function (snapshot) { routingFeedback.textContent = 'تم تصفير مؤشر التناوب.'; renderRouting(snapshot); }).catch(function (error) { routingFeedback.textContent = error.message; });
    });
    document.getElementById('logs-clear').addEventListener('click', function () {
        if (!confirm('مسح سجل الاستخدام؟')) return;
        api('/api/ai/routing/logs', { method: 'DELETE' }).then(loadRouting).catch(function (error) { routingFeedback.textContent = error.message; });
    });

    // Director
    var directorForm = document.getElementById('director-form');
    var directorProvider = document.getElementById('director-provider');
    var directorStatus = document.getElementById('director-status');
    var directorFeedback = document.getElementById('director-feedback');
    var previewForm = document.getElementById('preview-form');
    var previewResults = document.getElementById('preview-results');
    var analyticsResults = document.getElementById('director-analytics');

    function renderDirectorOptions(providers, selected) {
        var options = ['<option value="">تلقائي — حسب سياسة التناوب</option>'];
        var found = !selected;
        providers.forEach(function (p) {
            if (p.id === selected) found = true;
            options.push('<option value="' + esc(p.id) + '"' + (p.id === selected ? ' selected' : '') + '>' + esc(p.name) + ' — ' + esc(p.model) + (p.enabled ? '' : ' (معطّل)') + '</option>');
        });
        if (!found) options.push('<option value="' + esc(selected) + '" selected>مزوّد غير متاح</option>');
        directorProvider.innerHTML = options.join('');
    }
    function renderDirectorStatus(data) {
        var s = data.settings; var rt = data.runtime;
        if (!s.enabled) { directorStatus.textContent = 'التوجيه الذكي معطّل: يستخدم خط الإنتاج المخرج الحتمي.'; return; }
        if (rt.mode === 'ai') directorStatus.textContent = 'التوجيه مفعّل عبر ' + (rt.provider ? rt.provider.name + ' (' + rt.provider.model + ')' : 'المزوّد الافتراضي') + '.';
        else directorStatus.textContent = 'المخرج الحتمي نشط: ' + (rt.reason || 'لا يوجد مزوّد متاح');
    }
    function loadDirector() {
        return api('/api/ai/director/settings').then(function (data) {
            renderDirectorOptions(data.providers, data.settings.providerId);
            directorForm.elements.enabled.checked = data.settings.enabled;
            directorForm.elements.hookFirst.checked = data.settings.hookFirst;
            directorForm.elements.variablePacing.checked = data.settings.variablePacing;
            directorForm.elements.directionLanguage.value = data.settings.directionLanguage;
            renderDirectorStatus(data);
        }).catch(function (error) { directorStatus.textContent = 'تعذر تحميل إعدادات المخرج: ' + error.message; });
    }
    function loadAnalytics() {
        return api('/api/ai/director/analytics?limit=8').then(function (d) {
            var t = d.totals; var rate = t.aiRuns ? Math.round(t.successfulAiRuns / t.aiRuns * 100) : 0;
            var recent = (d.recent || []).map(function (e) { return '<li>' + esc(new Date(e.at).toLocaleString()) + ' · ' + esc(e.mode) + (e.providerName ? ' · ' + esc(e.providerName) : '') + ' · ' + esc(e.durationMs) + 'ms' + (e.fallback ? ' · fallback' : '') + '</li>'; }).join('');
            analyticsResults.innerHTML = '<p><strong>' + t.runs + '</strong> تشغيل · AI: <strong>' + t.aiRuns + '</strong> · fallback: <strong>' + t.fallbackRuns + '</strong> · نجاح AI: <strong>' + rate + '%</strong> · متوسط الزمن: <strong>' + t.averageDurationMs + 'ms</strong></p><p>التوجيهات: ' + t.directionsApplied + ' مطبقة / ' + t.directionsReceived + ' مستلمة · غير صالحة: ' + t.invalidDirections + ' · tokens: ' + t.totalTokens + '</p><ul>' + (recent || '<li>لا توجد بيانات بعد.</li>') + '</ul>';
        }).catch(function (error) { analyticsResults.textContent = 'تعذر تحميل تحليلات المخرج: ' + error.message; });
    }
    directorForm.addEventListener('submit', function (event) {
        event.preventDefault();
        var body = {
            enabled: directorForm.elements.enabled.checked,
            providerId: directorForm.elements.providerId.value || null,
            hookFirst: directorForm.elements.hookFirst.checked,
            variablePacing: directorForm.elements.variablePacing.checked,
            directionLanguage: directorForm.elements.directionLanguage.value
        };
        directorFeedback.textContent = 'جارٍ الحفظ...';
        api('/api/ai/director/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
            .then(function (data) { directorFeedback.textContent = 'تم حفظ توجيهات المخرج.'; renderDirectorStatus(data); renderDirectorOptions(data.providers, data.settings.providerId); })
            .catch(function (error) { directorFeedback.textContent = 'تعذر الحفظ: ' + error.message; });
    });
    previewForm.addEventListener('submit', function (event) {
        event.preventDefault();
        previewResults.innerHTML = '<p class="muted">جارٍ بناء الخطة وتوجيه المشاهد...</p>';
        api('/api/ai/director/preview', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ script: previewForm.elements.script.value, title: previewForm.elements.title.value || undefined, orientation: previewForm.elements.orientation.value, language: previewForm.elements.language.value })
        }).then(function (data) {
            var mode = data.director.mode === 'ai' ? 'توجيه AI عبر ' + esc(data.director.providerName || data.director.model || 'المزوّد') : 'تخطيط حتمي' + (data.director.reason ? ' — ' + esc(data.director.reason) : '');
            var rows = data.beats.map(function (b, i) {
                var scene = data.plan.scenes[i] || {};
                return '<tr><td>' + esc(b.sceneIndex + 1) + '</td><td>' + esc(scene.voiceoverText || '') + '</td><td>' + esc(b.beat) + '</td><td>' + esc(b.shotSize) + '</td><td>' + esc(b.cameraMove) + '</td><td>' + esc(b.pacingSec) + '</td></tr>';
            }).join('');
            previewResults.innerHTML = '<p>' + mode + ' · ' + esc(data.plan.sceneCount) + ' مشاهد · Timeline ' + (data.timeline.valid ? 'صالح' : 'فيه ملاحظات') + ' · ' + esc(data.timeline.durationSec) + ' ث</p><div style="overflow:auto"><table class="preview-table"><thead><tr><th>#</th><th>النص</th><th>الدور</th><th>اللقطة</th><th>الكاميرا</th><th>الثواني</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
        }).catch(function (error) { previewResults.innerHTML = '<p class="muted">تعذرت المعاينة: ' + esc(error.message) + '</p>'; });
    });

    // Ollama discovery
    var ollamaForm = document.getElementById('ollama-form');
    var ollamaFeedback = document.getElementById('ollama-feedback');
    ollamaForm.addEventListener('submit', function (event) {
        event.preventDefault();
        var url = String(ollamaForm.elements.baseUrl.value || '').trim();
        var payload = url ? { baseUrl: url } : {};
        ollamaFeedback.textContent = 'جارٍ فحص Ollama...';
        api('/api/ai/ollama/discover', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), timeoutMs: 30000 })
            .then(function (data) {
                var info = Array.isArray(data.modelInfo) ? data.modelInfo : [];
                var lines = info.map(function (m) {
                    var parts = [m.name];
                    if (m.parameterSize) parts.push(m.parameterSize);
                    if (typeof m.size === 'number' && m.size > 0) parts.push(Math.round(m.size / 1e6) + 'MB');
                    return parts.join(' · ');
                });
                ollamaFeedback.textContent = 'تم الاتصال عبر ' + data.baseUrl + '. النماذج (' + data.models.length + '): ' + (lines.join(' | ') || data.models.join(', ') || 'لا توجد نماذج مثبتة — شغّل "ollama pull" ثم أعد الاكتشاف');
            })
            .catch(function (error) { ollamaFeedback.textContent = 'تعذر اكتشاف Ollama: ' + error.message; });
    });

    // ElevenLabs + visual identity
    function splitList(value) { return String(value || '').split(',').map(function (item) { return item.trim(); }).filter(Boolean); }
    function loadEleven() {
        var status = document.getElementById('eleven-status');
        return api('/api/tts/elevenlabs').then(function (data) {
            status.textContent = data.hasApiKey ? ('مفتاح محفوظ ' + (data.apiKeyHint || '') + '. لا يتم عرض قيمته.') : 'لا يوجد مفتاح محفوظ.';
        }).catch(function (error) { status.textContent = 'تعذر تحميل حالة ElevenLabs: ' + error.message; });
    }
    document.getElementById('eleven-form').addEventListener('submit', function (event) {
        event.preventDefault();
        var form = event.target;
        var status = document.getElementById('eleven-status');
        api('/api/tts/elevenlabs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: form.elements.apiKey.value }) })
            .then(function () { form.reset(); status.textContent = 'تم حفظ المفتاح مشفرًا.'; })
            .catch(function (error) { status.textContent = 'تعذر حفظ المفتاح: ' + error.message; });
    });
    document.getElementById('eleven-test').addEventListener('click', function () {
        var status = document.getElementById('eleven-status');
        status.textContent = 'جارٍ اختبار الاتصال...';
        api('/api/tts/elevenlabs/test', { method: 'POST' })
            .then(function () { status.textContent = 'اتصال ElevenLabs ناجح.'; })
            .catch(function (error) { status.textContent = 'فشل اتصال ElevenLabs: ' + error.message; });
    });
    document.getElementById('eleven-remove').addEventListener('click', function () {
        if (!confirm('حذف مفتاح ElevenLabs؟')) return;
        var status = document.getElementById('eleven-status');
        api('/api/tts/elevenlabs', { method: 'DELETE' })
            .then(function () { status.textContent = 'تم حذف المفتاح.'; })
            .catch(function (error) { status.textContent = 'تعذر حذف المفتاح: ' + error.message; });
    });

    var identityForm = document.getElementById('identity-form');
    var identityFeedback = document.getElementById('identity-feedback');
    var identitiesEl = document.getElementById('identities');
    function loadIdentities() {
        return api('/api/visual-identities').then(function (items) {
            identitiesEl.innerHTML = (items || []).map(function (item) {
                var character = item.character || {}; var brand = item.brand || {}; var style = item.style || {};
                return '<article class="card-block"><h3 style="margin:0 0 4px">' + esc(item.name) + '</h3><p class="muted" style="margin:0 0 6px">' + esc(item.description || '') + '</p><p style="margin:0">الشخصية: ' + esc(character.name || '—') + ' · ' + esc(character.promptFragment || '') + '</p><p style="margin:0">العلامة: ' + esc(brand.name || '—') + ' · ' + esc((brand.colors || []).join(' ')) + '</p><p style="margin:0">الأسلوب: ' + esc(style.promptFragment || '—') + ' · تدرّج: ' + esc(style.grade || '—') + '</p><button class="secondary" data-identity-delete="' + esc(item.id) + '" style="margin-top:8px">حذف</button></article>';
            }).join('') || '<p class="muted">لا توجد هويات محفوظة.</p>';
        }).catch(function (error) { identitiesEl.textContent = 'تعذر تحميل الهويات: ' + error.message; });
    }
    identityForm.addEventListener('submit', function (event) {
        event.preventDefault();
        var f = identityForm.elements;
        var body = { name: f.name.value, description: f.description.value || undefined };
        var character = {};
        if (f.characterName.value) character.name = f.characterName.value;
        if (f.characterPrompt.value) character.promptFragment = f.characterPrompt.value;
        if (f.characterNegative.value) character.negativePrompt = f.characterNegative.value;
        var refs = splitList(f.characterRefs.value);
        if (refs.length) character.referenceImages = refs;
        if (f.referenceStrategy.value) character.referenceStrategy = f.referenceStrategy.value;
        if (f.seed.value !== '') character.seed = Number(f.seed.value);
        if (Object.keys(character).length) body.character = character;
        var brand = {};
        if (f.brandName.value) brand.name = f.brandName.value;
        var colors = splitList(f.brandColors.value);
        if (colors.length) brand.colors = colors;
        if (f.brandLogo.value) brand.logo = f.brandLogo.value;
        if (f.brandTagline.value) brand.tagline = f.brandTagline.value;
        if (Object.keys(brand).length) body.brand = brand;
        var style = {};
        if (f.stylePrompt.value) style.promptFragment = f.stylePrompt.value;
        if (f.styleNegative.value) style.negativePrompt = f.styleNegative.value;
        if (f.styleGrade.value) style.grade = f.styleGrade.value;
        if (Object.keys(style).length) body.style = style;
        api('/api/visual-identities', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
            .then(function () { identityFeedback.textContent = 'تم حفظ الهوية.'; identityForm.reset(); loadIdentities(); })
            .catch(function (error) { identityFeedback.textContent = 'تعذر الحفظ: ' + error.message; });
    });
    identitiesEl.addEventListener('click', function (event) {
        var button = event.target.closest('button[data-identity-delete]');
        if (!button) return;
        if (!confirm('حذف الهوية؟')) return;
        api('/api/visual-identities/' + button.getAttribute('data-identity-delete'), { method: 'DELETE' })
            .then(function () { identityFeedback.textContent = 'تم الحذف.'; loadIdentities(); })
            .catch(function (error) { identityFeedback.textContent = 'تعذر الحذف: ' + error.message; });
    });

    loadRouting();
    loadDirector();
    loadAnalytics();
    loadEleven();
    loadIdentities();

    // One explicit image test per provider (spends one provider call, user-initiated).
    var imgTestOut = document.getElementById('img-test-result');
    document.addEventListener('click', function (event) {
        var button = event.target.closest('button[data-image-test]');
        if (!button) return;
        var id = button.getAttribute('data-image-test');
        if (!id) return;
        if (!confirm('توليد صورة اختبار واحدة عبر هذا المزوّد؟ قد يستهلك طلباً واحداً من رصيدك.')) return;
        if (imgTestOut) imgTestOut.textContent = 'جارٍ توليد صورة اختبار...';
        api('/api/ai/providers/' + encodeURIComponent(id) + '/test-image', { method: 'POST' })
            .then(function (data) {
                var text = data && data.ok
                    ? 'نجح توليد صورة اختبار (' + (data.bytes || 0) + ' بايت).'
                    : 'فشل: ' + ((data && data.error) || 'سبب غير معروف');
                if (imgTestOut) imgTestOut.textContent = text;
            })
            .catch(function (error) { if (imgTestOut) imgTestOut.textContent = 'فشل الاختبار: ' + error.message; });
    });

    // Unified image providers: free image-capability discovery (GET-only) for FreeLLMAPI.
    var imgDiscBtn = document.getElementById('img-discover-btn');
    var imgDiscSelect = document.getElementById('img-discover-provider');
    var imgDiscOut = document.getElementById('img-discover-result');
    if (imgDiscBtn && imgDiscSelect && imgDiscOut) {
        imgDiscBtn.addEventListener('click', function () {
            var id = imgDiscSelect.value;
            if (!id) { imgDiscOut.textContent = 'اختر مزوّد FreeLLMAPI أولاً.'; return; }
            imgDiscOut.textContent = 'جارٍ الاكتشاف (طلبات GET مجانية فقط)...';
            api('/api/ai/providers/' + encodeURIComponent(id) + '/image-discovery', { method: 'POST' })
                .then(function (data) {
                    var lines = [
                        'قابل للوصول: ' + (data.reachable ? 'نعم' : 'لا'),
                        'واجهة الصور: ' + data.imagesEndpoint,
                        'نموذج auto متاح: ' + (data.autoModelAvailable ? 'نعم' : 'لا'),
                        'نماذج رؤية (ليست توليداً): ' + (data.visionModels && data.visionModels.length ? data.visionModels.slice(0, 5).join(', ') : 'لا يوجد'),
                        'نماذج صور مرشحة: ' + (data.imageModels && data.imageModels.length ? data.imageModels.join(', ') : 'لا يوجد'),
                        data.reason ? 'ملاحظة: ' + data.reason : ''
                    ];
                    imgDiscOut.textContent = lines.filter(Boolean).join('\\n');
                })
                .catch(function (error) { imgDiscOut.textContent = 'فشل الاكتشاف: ' + error.message; });
        });
    }
})();
`;
    return layout(
        `مركز الذكاء الاصطناعي | ${PROJECT_NAME}`,
        body,
        { cspNonce: nonce, lang: 'ar', dir: 'rtl', description: 'إدارة بوابات ومزوّدي ونماذج الذكاء الاصطناعي والتناوب التلقائي في VideoAI.' },
        script,
    );
}
