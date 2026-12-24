export function formLogic(): string {
    return `
// ─── Build form: title + script + preset + generate ───────────────────────────
const buildForm = document.getElementById('generate-form');
const buildTitle = document.getElementById('title');
const buildScript = document.getElementById('script');
const buildPreset = document.getElementById('presetId');
const buildStatus = document.getElementById('form-status');
const buildStart = document.getElementById('generate-start-btn');
const buildLabel = document.getElementById('generate-btn-label');
const buildSummary = {
    production: document.getElementById('summary-production'),
    audio: document.getElementById('summary-audio'),
    identity: document.getElementById('summary-identity'),
    ai: document.getElementById('summary-ai')
};
let buildEffective = null;
let buildLastRetry = null;

const buildSampleScript = '[Visual: مدينة عربية في الصباح الباكر]\\nيبدأ الروبوت الصغير يومه بحثًا عن صديق يشاركه اللعب.\\n\\n[Visual: حديقة مليئة بالأطفال]\\nتتغير رحلته عندما يلتقي بطفلة تحب الرسم وتقرر تعليمه كيف يرسم ابتسامة.\\n\\n[Visual: سماء برتقالية عند الغروب]\\nيعود الروبوت إلى بيته وهو حاملًا أول لوحة رسمها بيده.';
const buildShortScript = '[Visual: غرفة دافئة عند المساء]\\nقطة صغيرة تجلس بجانب النافذة وتنتظر صديقها.\\n\\n[Visual: باب يفتح بهدوء]\\nيدخل صديقها حاملًا علبة صغيرة، فتقفز فرحًا لاستقباله.';

function buildShowStatus(message, ok) {
    if (!buildStatus) return;
    buildStatus.textContent = message;
    buildStatus.hidden = false;
    buildStatus.classList.toggle('success', Boolean(ok));
}

function buildSetLoading(loading) {
    if (!buildStart) return;
    buildStart.disabled = loading;
    if (buildLabel) buildLabel.textContent = loading ? 'جارٍ التوليد...' : 'توليد الفيديو';
}

function buildHumanize(message) {
    var text = String(message || '').trim();
    if (!text) return 'حدث خطأ غير متوقع. حاول مرة أخرى.';
    if (/No enabled AI provider|provider/i.test(text) && /configured|enabled/i.test(text)) {
        return 'لا يوجد مزوّد ذكاء اصطناعي مفعّل. افتح مركز الذكاء الاصطناعي وأضف بوابة أو Ollama.';
    }
    if (/Failed to fetch|NetworkError|Load failed/i.test(text)) return 'تعذّر الاتصال بالخادم. تحقق من الاتصال ثم أعد المحاولة.';
    if (/timed out|timeout|ETIMEDOUT|ECONNRESET/i.test(text)) return 'استغرق الخادم وقتًا أطول من المتوقع. أعد المحاولة بعد لحظات.';
    if (/Validation|required|invalid/i.test(text)) return 'تحقق من العنوان والسيناريو ثم أعد المحاولة.';
    return text;
}

function buildOpenError(message, retryAction) {
    var modal = document.getElementById('generate-error-modal');
    if (!modal) return;
    var messageEl = document.getElementById('generate-error-message');
    if (messageEl) messageEl.textContent = message;
    buildLastRetry = typeof retryAction === 'function' ? retryAction : null;
    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');
}

function buildCloseError() {
    var modal = document.getElementById('generate-error-modal');
    if (!modal) return;
    modal.hidden = true;
    modal.setAttribute('aria-hidden', 'true');
}

function buildSubmitRetry() {
    if (!buildForm) return;
    if (typeof buildForm.requestSubmit === 'function') buildForm.requestSubmit();
    else buildForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
}

function buildRenderSummary() {
    if (!buildSummary.production) return;
    if (!buildEffective) {
        buildSummary.production.textContent = 'غير متاح';
        buildSummary.audio.textContent = 'غير متاح';
        buildSummary.identity.textContent = 'غير متاح';
        return;
    }
    var settings = buildEffective.settings;
    var orientation = settings.production.orientation === 'landscape' ? 'أفقي 16:9' : 'عمودي 9:16';
    buildSummary.production.textContent = orientation + ' · ' + settings.production.resolution + ' · ' + settings.production.quality;
    var narrator = settings.audio.narratorMode === 'personal' ? 'تسجيل شخصي' : (settings.audio.voice || 'صوت تلقائي');
    buildSummary.audio.textContent = settings.audio.provider + ' · ' + narrator + ' · ' + settings.audio.language;
    var identity = settings.identity.characterName || 'بدون شخصية';
    buildSummary.identity.textContent = identity + ' · ' + (settings.identity.brandName || 'بدون علامة');
    if (buildSummary.ai) {
        var meta = settings.meta || {};
        buildSummary.ai.textContent = meta.lastProviderName ? (meta.lastProviderName + ' · ' + (meta.lastModel || '')) : 'حسب سياسة التناوب';
    }
}

async function buildRefreshEffective() {
    var presetId = buildPreset && buildPreset.value ? buildPreset.value : '';
    try {
        var url = '/api/settings/effective' + (presetId ? ('?presetId=' + encodeURIComponent(presetId)) : '');
        var response = await fetch(url, { cache: 'no-store' });
        var json = await response.json();
        if (!response.ok || !json.success) throw new Error(json.error || 'تعذر تحميل الإعدادات');
        buildEffective = json.data;
        buildRenderSummary();
    } catch (error) {
        if (buildSummary.production) buildSummary.production.textContent = 'تعذر تحميل الإعدادات';
        console.error('Failed to load effective settings', error);
    }
}

async function buildLoadPresets() {
    if (!buildPreset) return;
    try {
        var results = await Promise.all([
            fetch('/api/presets', { cache: 'no-store' }).then(function (r) { return r.json(); }),
            fetch('/api/settings/studio', { cache: 'no-store' }).then(function (r) { return r.json(); })
        ]);
        var presets = (results[0].success && Array.isArray(results[0].data)) ? results[0].data : [];
        var lastPresetId = results[1].success && results[1].data && results[1].data.meta ? results[1].data.meta.lastPresetId : null;
        presets.forEach(function (preset) {
            var option = document.createElement('option');
            option.value = preset.id;
            option.textContent = preset.name + (preset.isDefault ? ' (افتراضي)' : '');
            if (preset.id === lastPresetId) option.selected = true;
            buildPreset.appendChild(option);
        });
    } catch (error) {
        console.error('Failed to load presets', error);
    }
    buildRefreshEffective();
}

buildPreset?.addEventListener('change', buildRefreshEffective);

buildForm?.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (!buildForm || (buildStart && buildStart.disabled)) return;

    var title = buildTitle ? buildTitle.value.trim() : '';
    var script = buildScript ? buildScript.value.trim() : '';
    if (!title || !script) {
        buildOpenError(!title ? 'اكتب عنوانًا قصيرًا للفيديو أولًا.' : 'اكتب السيناريو قبل التوليد.', function () {
            if (!title && buildTitle) buildTitle.focus();
            else if (buildScript) buildScript.focus();
        });
        return;
    }

    buildSetLoading(true);
    buildShowStatus('جارٍ إرسال الفيديو إلى خط الإنتاج...', true);

    var payload = { title: title, script: script };
    if (buildPreset && buildPreset.value) payload.presetId = buildPreset.value;

    try {
        var response = await fetch('/generate-video', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        var json = await response.json();
        if (!response.ok || !json.success) throw new Error(json.error || 'Unable to start render.');
        buildShowStatus('تم بدء الإنتاج. جارٍ فتح صفحة التقدم...', true);
        var statusUrl = new URL(json.data.statusPageUrl, window.location.origin);
        statusUrl.hash = 'job-status';
        window.location.href = statusUrl.toString();
    } catch (error) {
        buildSetLoading(false);
        var message = buildHumanize(error instanceof Error ? error.message : 'Unable to start render.');
        buildShowStatus('تعذّر بدء التوليد. راجع الرسالة.', false);
        buildOpenError(message, buildSubmitRetry);
    }
});

document.getElementById('fill-sample')?.addEventListener('click', function () {
    if (buildTitle) buildTitle.value = 'الروبوت الصغير وأول لوحة رسم';
    if (buildScript) buildScript.value = buildSampleScript;
    if (typeof updateScriptMetrics === 'function') updateScriptMetrics();
    if (buildScript) buildScript.focus();
});
document.getElementById('fill-hello')?.addEventListener('click', function () {
    if (buildTitle) buildTitle.value = 'قطة تنتظر صديقها';
    if (buildScript) buildScript.value = buildShortScript;
    if (typeof updateScriptMetrics === 'function') updateScriptMetrics();
    if (buildScript) buildScript.focus();
});
buildScript?.addEventListener('input', function () {
    if (typeof updateScriptMetrics === 'function') updateScriptMetrics();
});

document.getElementById('generate-error-close')?.addEventListener('click', buildCloseError);
document.querySelectorAll('[data-close-error]').forEach(function (element) { element.addEventListener('click', buildCloseError); });
document.getElementById('generate-retry-btn')?.addEventListener('click', function () {
    var action = buildLastRetry;
    buildCloseError();
    if (action) setTimeout(action, 40);
});
document.addEventListener('keydown', function (event) { if (event.key === 'Escape') buildCloseError(); });

buildLoadPresets();
`;
}
