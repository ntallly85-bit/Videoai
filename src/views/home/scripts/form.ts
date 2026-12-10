export function formLogic(): string {
    return `
// ─── Mobile studio form ───────────────────────────────────────────────────────

const studioForm = document.getElementById('generate-form');
const studioTitle = document.getElementById('title');
const studioScript = document.getElementById('script');
const studioStartButton = document.getElementById('generate-start-btn');
const studioStartLabel = document.getElementById('generate-btn-label');
const studioNarratorMode = document.getElementById('narratorMode');
const studioLanguage = document.getElementById('language');
const studioVoice = document.getElementById('voice');
const studioShowText = document.getElementById('showText');
const studioSubtitleConfig = document.getElementById('subtitle-config');
const studioOrientation = document.getElementById('orientation');
const studioVoiceSummary = document.getElementById('voice-summary');
const studioStyleSummary = document.getElementById('style-summary');
const studioInlineStatus = document.getElementById('form-status');

let studioLastRetryAction = null;

const studioCatalogFields = [
    ['projectId', '/api/projects'],
    ['templateId', '/api/templates'],
    ['characterId', '/api/characters'],
    ['channelId', '/api/channels']
];

const studioSampleScript = '[Visual: مدينة عربية في الصباح الباكر]\\nيبدأ الروبوت الصغير يومه بحثًا عن صديق يشاركه اللعب.\\n\\n[Visual: حديقة مليئة بالأطفال]\\nتتغير رحلته عندما يلتقي بطفلة تحب الرسم وتقرر تعليمه كيف يرسم ابتسامة.\\n\\n[Visual: سماء برتقالية عند الغروب]\\nيعود الروبوت إلى بيته وهو يحمل أول لوحة رسمها بيده.';

const studioShortScript = '[Visual: غرفة دافئة عند المساء]\\nقطة صغيرة تجلس بجانب النافذة وتنتظر صديقها.\\n\\n[Visual: باب يفتح بهدوء]\\nيدخل صديقها حاملًا علبة صغيرة، فتقفز فرحًا لاستقباله.';

function studioGet(id) {
    return document.getElementById(id);
}

function studioValue(id) {
    const element = studioGet(id);
    return element ? element.value : '';
}

function studioChecked(id) {
    const element = studioGet(id);
    return element ? element.checked : false;
}

function studioSelectedText(select) {
    if (!select || select.selectedIndex < 0) return '';
    return (select.options[select.selectedIndex].textContent || '').trim();
}

function studioShowMessage(message, ok) {
    if (!studioInlineStatus) return;
    studioInlineStatus.textContent = message;
    studioInlineStatus.hidden = false;
    studioInlineStatus.classList.toggle('success', !!ok);
}

function studioRefreshMetrics() {
    if (typeof updateScriptMetrics === 'function') updateScriptMetrics();
}

function studioRefreshSubtitleVisibility() {
    if (!studioSubtitleConfig) return;
    studioSubtitleConfig.hidden = !(studioShowText && studioShowText.checked);
}

function studioRefreshNarratorPanels() {
    const isAi = !studioNarratorMode || studioNarratorMode.value === 'ai';
    const aiPanel = studioGet('ai-voice-settings');
    const personalPanel = studioGet('personal-audio-settings');
    if (aiPanel) aiPanel.hidden = !isAi;
    if (personalPanel) personalPanel.hidden = isAi;
}

function studioRefreshVoiceSummary() {
    if (!studioVoiceSummary) return;
    const mode = studioNarratorMode ? studioNarratorMode.value : 'ai';
    if (mode === 'personal') {
        studioVoiceSummary.textContent = 'تسجيل شخصي · بدون صوت آلي';
        return;
    }
    const language = studioLanguage && studioLanguage.value ? studioSelectedText(studioLanguage) : 'لغة تلقائية';
    const voice = studioVoice && studioVoice.value ? studioSelectedText(studioVoice) : 'صوت تلقائي';
    studioVoiceSummary.textContent = language + ' · ' + voice;
}

function studioRefreshStyleSummary() {
    if (!studioStyleSummary) return;
    const orientation = studioSelectedText(studioOrientation) || 'عمودي 9:16';
    const subtitle = studioShowText && studioShowText.checked ? 'مع ترجمة' : 'بدون ترجمة';
    studioStyleSummary.textContent = orientation + ' · ' + subtitle;
}

function studioSetLoading(isLoading) {
    if (!studioStartButton) return;
    studioStartButton.disabled = isLoading;
    if (isLoading) {
        studioStartButton.setAttribute('aria-busy', 'true');
        if (studioStartLabel) studioStartLabel.textContent = 'جارٍ التوليد...';
    } else {
        studioStartButton.removeAttribute('aria-busy');
        if (studioStartLabel) studioStartLabel.textContent = 'توليد الفيديو';
    }
}

function studioHumanizeError(rawMessage) {
    const text = String(rawMessage || '').trim();
    if (!text) return 'حدث خطأ غير متوقع أثناء تجهيز الفيديو. حاول مرة أخرى.';
    if (/GEMINI_API_KEY|Gemini API Key|API key is not set/i.test(text)) {
        return 'خدمة الذكاء الاصطناعي غير مُعدّة على الخادم. راجع إعدادات المزوّد ثم أعد المحاولة.';
    }
    if (/Failed to fetch|NetworkError|Load failed|Network request failed/i.test(text)) {
        return 'تعذّر الاتصال بالخادم. تحقق من اتصال الإنترنت ثم أعد المحاولة.';
    }
    if (/timed out|timeout|ETIMEDOUT|ECONNRESET/i.test(text)) {
        return 'استغرق الخادم وقتًا أطول من المتوقع. أعد المحاولة بعد لحظات.';
    }
    if (/Validation|required|invalid/i.test(text)) {
        return 'تحقق من العنوان والقصة ومن بيانات الخيارات، ثم أعد المحاولة.';
    }
    return text;
}

function studioOpenError(title, message, retryAction) {
    const modal = studioGet('generate-error-modal');
    if (!modal) return;
    const titleElement = studioGet('generate-error-title');
    const messageElement = studioGet('generate-error-message');
    if (titleElement) titleElement.textContent = title;
    if (messageElement) messageElement.textContent = message;
    studioLastRetryAction = typeof retryAction === 'function' ? retryAction : null;
    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('studio-modal-open');
    const retryButton = studioGet('generate-retry-btn');
    if (retryButton) setTimeout(function () { retryButton.focus(); }, 30);
}

function studioCloseError() {
    const modal = studioGet('generate-error-modal');
    if (!modal) return;
    modal.hidden = true;
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('studio-modal-open');
}

function studioSubmitRetry() {
    if (!studioForm) return;
    if (typeof studioForm.requestSubmit === 'function') studioForm.requestSubmit();
    else studioForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
}

async function loadCatalogs() {
    const statusElement = studioGet('catalog-status');
    try {
        const responses = await Promise.all(studioCatalogFields.map(function (field) { return fetch(field[1]); }));
        const payloads = await Promise.all(responses.map(function (response) { return response.json(); }));
        if (payloads.some(function (payload) { return !payload.success; })) throw new Error('Catalog API failed');
        studioCatalogFields.forEach(function (field, index) {
            const select = studioGet(field[0]);
            if (!select) return;
            const records = Array.isArray(payloads[index].data) ? payloads[index].data : [];
            records.forEach(function (record) {
                const option = document.createElement('option');
                option.value = record.id;
                option.textContent = record.name + (record.platform ? ' (' + record.platform + ')' : '');
                select.appendChild(option);
            });
        });
        if (statusElement) statusElement.textContent = 'تم تحميل ملفات المشروع والقالب والشخصية والقناة.';
    } catch (error) {
        if (statusElement) statusElement.textContent = 'تعذّر تحميل الملفات الاختيارية. يمكنك المتابعة بدونها.';
        console.error('Failed to load catalog profiles:', error);
    }
}

loadCatalogs();

studioForm?.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (!studioForm || (studioStartButton && studioStartButton.disabled)) return;

    const title = studioTitle ? studioTitle.value.trim() : '';
    const script = studioScript ? studioScript.value.trim() : '';
    if (!title || !script) {
        studioOpenError(
            'أضف بيانات الفيديو أولًا',
            !title
                ? 'اكتب عنوانًا قصيرًا للفيديو قبل الضغط على زر التوليد.'
                : 'اكتب القصة أو الفكرة في المساحة الكبيرة قبل الضغط على زر التوليد.',
            function () {
                if (!title && studioTitle) studioTitle.focus();
                else if (studioScript) studioScript.focus();
            }
        );
        return;
    }

    studioSetLoading(true);
    studioShowMessage('جارٍ إرسال الفيديو إلى خط الإنتاج...', true);

    const payload = {
        title: title,
        script: script,
        orientation: studioValue('orientation'),
        language: studioNarratorMode && studioNarratorMode.value === 'ai' ? (studioValue('language') || undefined) : undefined,
        voice: studioNarratorMode && studioNarratorMode.value === 'ai' ? (studioValue('voice') || undefined) : undefined,
        personalAudio: studioNarratorMode && studioNarratorMode.value === 'personal' ? studioValue('personalAudio') : undefined,
        backgroundMusic: studioValue('backgroundMusic'),
        defaultVideo: studioValue('defaultVideo'),
        projectId: studioValue('projectId') || undefined,
        templateId: studioValue('templateId') || undefined,
        characterId: studioValue('characterId') || undefined,
        channelId: studioValue('channelId') || undefined,
        showText: studioChecked('showText'),
        skipReview: !studioChecked('enableReview'),
        textConfig: {
            animation: studioValue('subtitle-animation'),
            position: studioValue('subtitle-position'),
            color: studioValue('subtitle-color'),
            fontSize: parseInt(studioValue('subtitle-fontSize'), 10) || 52,
            background: studioValue('subtitle-background'),
            glow: studioChecked('subtitle-glow')
        }
    };

    try {
        const response = await fetch('/generate-video', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const json = await response.json();
        if (!response.ok || !json.success) {
            throw new Error(json.error || 'Unable to start render.');
        }
        const statusUrl = new URL(json.data.statusPageUrl, window.location.origin);
        statusUrl.hash = 'job-status';
        window.location.href = statusUrl.toString();
    } catch (error) {
        const message = studioHumanizeError(error instanceof Error ? error.message : 'Unable to start render.');
        studioSetLoading(false);
        studioShowMessage('تعذّر بدء التوليد. راجع الرسالة ثم أعد المحاولة.', false);
        studioOpenError('تعذّر توليد الفيديو', message, studioSubmitRetry);
    }
});

// ─── AI script draft ───────────────────────────────────────────────────────────

const studioAiButton = studioGet('generate-ai');
const studioAiPrompt = studioGet('ai-prompt');

studioAiPrompt?.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') {
        event.preventDefault();
        if (studioAiButton) studioAiButton.click();
    }
});

studioAiButton?.addEventListener('click', async function () {
    const prompt = studioAiPrompt ? studioAiPrompt.value.trim() : '';
    if (!prompt) {
        studioShowMessage('اكتب فكرة مختصرة أولًا، ثم اطلب من الذكاء الاصطناعي إنشاء المسودة.', false);
        if (studioAiPrompt) studioAiPrompt.focus();
        return;
    }

    const originalText = studioAiButton.textContent || 'أنشئ مسودة';
    studioAiButton.textContent = 'جارٍ الإنشاء...';
    studioAiButton.disabled = true;
    studioShowMessage('جارٍ إنشاء مسودة القصة...', true);

    try {
        const response = await fetch('/api/ai/generate-script', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt: prompt })
        });
        const json = await response.json();
        if (!response.ok || !json.success) {
            throw new Error(json.error || 'Failed to generate script');
        }
        if (studioTitle) studioTitle.value = json.data.title || '';
        if (studioScript) studioScript.value = json.data.script || '';
        studioRefreshMetrics();
        studioShowMessage('تم إنشاء المسودة. راجعها وعدّلها قبل التوليد.', true);
        const ideaHeading = studioGet('idea-heading');
        if (ideaHeading) ideaHeading.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
        const message = studioHumanizeError(error instanceof Error ? error.message : 'Failed to generate script');
        studioShowMessage('تعذّر إنشاء المسودة. أعد المحاولة أو اكتب القصة بنفسك.', false);
        studioOpenError('تعذّر إنشاء المسودة', message, function () {
            if (studioAiButton) studioAiButton.click();
        });
    } finally {
        studioAiButton.textContent = originalText;
        studioAiButton.disabled = false;
    }
});

// ─── Presets, summaries, and accordion behaviour ─────────────────────────────

studioGet('fill-sample')?.addEventListener('click', function () {
    if (studioTitle) studioTitle.value = 'الروبوت الصغير وأول لوحة رسم';
    if (studioScript) studioScript.value = studioSampleScript;
    if (studioLanguage) studioLanguage.value = 'arabic';
    if (studioNarratorMode) studioNarratorMode.value = 'ai';
    if (typeof renderVoices === 'function') renderVoices();
    studioRefreshNarratorPanels();
    studioRefreshVoiceSummary();
    studioRefreshMetrics();
    if (studioScript) studioScript.focus();
});

studioGet('fill-hello')?.addEventListener('click', function () {
    if (studioTitle) studioTitle.value = 'قطة تنتظر صديقها';
    if (studioScript) studioScript.value = studioShortScript;
    if (studioLanguage) studioLanguage.value = 'arabic';
    if (studioNarratorMode) studioNarratorMode.value = 'ai';
    if (typeof renderVoices === 'function') renderVoices();
    studioRefreshNarratorPanels();
    studioRefreshVoiceSummary();
    studioRefreshMetrics();
    if (studioScript) studioScript.focus();
});

studioScript?.addEventListener('input', studioRefreshMetrics);
studioLanguage?.addEventListener('change', function () {
    if (typeof renderVoices === 'function') renderVoices();
    studioRefreshVoiceSummary();
});
studioVoice?.addEventListener('change', studioRefreshVoiceSummary);
studioNarratorMode?.addEventListener('change', function () {
    studioRefreshNarratorPanels();
    studioRefreshVoiceSummary();
});
studioOrientation?.addEventListener('change', studioRefreshStyleSummary);
studioShowText?.addEventListener('change', function () {
    studioRefreshSubtitleVisibility();
    studioRefreshStyleSummary();
});

if (studioVoice) {
    const voiceObserver = new MutationObserver(studioRefreshVoiceSummary);
    voiceObserver.observe(studioVoice, { childList: true });
}

document.querySelectorAll('#workspace details.option-sheet').forEach(function (sheet) {
    sheet.addEventListener('toggle', function () {
        if (!sheet.open) return;
        document.querySelectorAll('#workspace details.option-sheet').forEach(function (other) {
            if (other !== sheet && other.open) other.open = false;
        });
    });
});

studioGet('generate-error-close')?.addEventListener('click', studioCloseError);
document.querySelectorAll('[data-close-error]').forEach(function (element) {
    element.addEventListener('click', studioCloseError);
});
studioGet('generate-retry-btn')?.addEventListener('click', function () {
    const action = studioLastRetryAction;
    studioCloseError();
    if (action) setTimeout(action, 40);
});
document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') studioCloseError();
});

studioRefreshNarratorPanels();
studioRefreshSubtitleVisibility();
studioRefreshVoiceSummary();
studioRefreshStyleSummary();
studioRefreshMetrics();
`;
}
