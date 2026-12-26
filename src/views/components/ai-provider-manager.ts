export type ProviderGroup = 'gateways' | 'direct';

/**
 * Shared provider manager used by the Settings Center (AI Gateways tab) and the
 * AI Providers & Models page. Both groups talk to the same registry and the same
 * LlmGateway, so a change here changes production behaviour immediately.
 */
export function providerManagerMarkup(group: ProviderGroup): string {
    const title = group === 'gateways' ? 'بوابات الذكاء الاصطناعي' : 'المزوّدات المباشرة';
    const hint =
        group === 'gateways'
            ? '5 بوابات تجميع وتوجيه عبر /v1. للمزوّدات المباشرة (أكثر من 100) افتح <a href="/ai-providers#direct">دليل المزوّدين</a>.'
            : 'أكثر من 100 مزوّد مباشر: Ollama وOpenAI-compatible وGemini وGroq وOpenRouter وغيرها. اختر من الدليل ثم أضف مفتاحك.';
    return `
    <section class="provider-manager" data-provider-group="${group}">
        <div class="pm-head">
            <div>
                <h3 style="margin:0 0 4px">${title}</h3>
                <p class="muted" style="margin:0;font-size:13px">${hint}</p>
            </div>
            <div class="pm-toolbar">
                <button type="button" class="secondary pm-refresh">تحديث</button>
                <button type="button" class="pm-open-add">+ إضافة</button>
            </div>
        </div>

        <div class="pm-catalog">
            <div class="pm-catalog-bar">
                <h4 style="margin:0">دليل المزوّدين <span class="pm-catalog-count muted"></span></h4>
                <input class="pm-catalog-search" type="search" placeholder="ابحث بالاسم أو العنوان..." aria-label="بحث في المزوّدين">
            </div>
            <div class="pm-catalog-filters" role="group" aria-label="تصفية المزوّدين">
                <button type="button" class="pm-filter active" data-catalog-filter="all">الكل</button>
                <button type="button" class="pm-filter" data-catalog-filter="text">نص</button>
                <button type="button" class="pm-filter" data-catalog-filter="local">محلي</button>
                <button type="button" class="pm-filter" data-catalog-filter="image">صور</button>
                <button type="button" class="pm-filter" data-catalog-filter="audio">صوت</button>
                <button type="button" class="pm-filter" data-catalog-filter="video">فيديو</button>
            </div>
            <div class="pm-catalog-grid" aria-live="polite"></div>
            <p class="pm-catalog-empty muted" hidden>لا يوجد مزوّد مطابق. جرّب بحثًا آخر.</p>
        </div>

        <form class="pm-add" hidden style="display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));margin-top:14px;padding:14px;border:1px dashed var(--line-strong);border-radius:16px">
            <label style="display:grid;gap:4px">النوع
                <select class="pm-add-kind"></select>
            </label>
            <label style="display:grid;gap:4px">الاسم
                <input class="pm-add-name" placeholder="FreeLLMAPI" required>
            </label>
            <label style="display:grid;gap:4px">عنوان API
                <input class="pm-add-url" type="url" placeholder="http://127.0.0.1:3001/v1" required>
            </label>
            <label style="display:grid;gap:4px">النموذج الافتراضي
                <input class="pm-add-model" placeholder="auto" required>
            </label>
            <label style="display:grid;gap:4px">مفتاح API (يُشفّر على الخادم)
                <input class="pm-add-key" type="password" autocomplete="new-password" placeholder="اختياري">
            </label>
            <label style="display:grid;gap:4px">الأولوية (1 = الأعلى)
                <input class="pm-add-priority" type="number" min="1" max="1000" value="100">
            </label>
            <div style="grid-column:1/-1;display:flex;gap:14px;flex-wrap:wrap;align-items:center">
                <label style="display:flex;gap:6px;align-items:center"><input class="pm-add-auto" type="checkbox"> دعم "auto" في هذه البوابة</label>
                <label style="display:flex;gap:6px;align-items:center"><input class="pm-add-default" type="checkbox"> اجعلها الافتراضية</label>
                <button type="submit">حفظ</button>
                <button type="button" class="secondary pm-cancel-add">إلغاء</button>
            </div>
            <label style="grid-column:1/-1;display:grid;gap:4px">محوّل الصور (JSON اختياري)
                <textarea class="pm-add-image-adapter" name="imageAdapter" rows="2" placeholder='{"request":{"path":"/v1/images/generations","body":{"prompt":"{{prompt}}"}},"response":{"urlPath":"data[0].url"}}' style="font-family:ui-monospace,monospace;font-size:12px"></textarea>
            </label>
            <p class="muted" style="grid-column:1/-1;font-size:12px;margin:0">مزوّد صور بلا محوّل مدمج؟ أضف المواصفة في IMAGE_ADAPTERS_JSON أو في الحقل أعلاه مباشرة.</p>
            <p class="pm-add-note muted" style="grid-column:1/-1;font-size:12px;margin:0"></p>
        </form>

        <div class="pm-list" style="display:grid;gap:12px;margin-top:16px">
            <p class="muted">جارٍ تحميل المزوّدين...</p>
        </div>
        <p class="pm-feedback muted" role="status" style="margin-top:10px"></p>
    </section>`;
}

export function providerManagerScript(): string {
    return `
(function () {
    var GROUPS = {
        gateways: ['freellmapi', 'freellmapi-extended', 'omniroute', 'free-llm-gateway', 'freellmpool'],
        direct: ['ollama', 'openai-compatible', 'gemini', 'groq', 'openrouter', 'cloudflare', 'sambanova']
    };
    var KIND_LABELS = {
        freellmapi: 'FreeLLMAPI', 'freellmapi-extended': 'FreeLLMAPI Extended', omniroute: 'OmniRoute',
        'free-llm-gateway': 'Free LLM Gateway', freellmpool: 'freellmpool',
        ollama: 'Ollama', 'openai-compatible': 'OpenAI-compatible', gemini: 'Google Gemini',
        groq: 'Groq', openrouter: 'OpenRouter', cloudflare: 'Cloudflare', sambanova: 'SambaNova'
    };
    var PRESETS = [];
    var ALL = [];
    var RESULTS = {};
    var GATEWAY_KINDS = ['freellmapi', 'freellmapi-extended', 'omniroute', 'free-llm-gateway', 'freellmpool'];
    function isGateway(kind) { return GATEWAY_KINDS.indexOf(kind) >= 0; }
    var CATEGORY_LABELS = { all: 'الكل', text: 'نص', local: 'محلي', image: 'صور', audio: 'صوت', video: 'فيديو', gateway: 'بوابة' };
    function catalogCategory(preset) {
        if (isGateway(preset.id)) return 'gateway';
        return CATEGORY_LABELS[preset.group] ? preset.group : 'text';
    }
    function renderCatalog(root, group) {
        var grid = root.querySelector('.pm-catalog-grid');
        if (!grid) return;
        var count = root.querySelector('.pm-catalog-count');
        var empty = root.querySelector('.pm-catalog-empty');
        var query = (root._catalogQuery || '').trim().toLowerCase();
        var filter = root._catalogFilter || 'all';
        var items = (root._catalog || []).filter(function (preset) {
            if (!preset || !preset.id) return false;
            if (group === 'gateways' ? !isGateway(preset.id) : isGateway(preset.id)) return false;
            if (query && (preset.label || '').toLowerCase().indexOf(query) < 0 && (preset.defaultBaseUrl || '').toLowerCase().indexOf(query) < 0) return false;
            return filter === 'all' || catalogCategory(preset) === filter;
        }).sort(function (a, b) { return String(a.label || '').localeCompare(String(b.label || ''), 'ar'); });
        if (count) count.textContent = '(' + items.length + ')';
        if (empty) empty.hidden = items.length > 0;
        grid.innerHTML = items.map(function (preset) {
            return '<button type="button" class="pm-catalog-item" data-catalog-kind="' + esc(preset.id) + '" title="' + esc(preset.defaultBaseUrl || '') + '">' +
                '<span class="pm-catalog-name">' + esc(preset.label || preset.id) + '</span>' +
                '<span class="pm-cat-tag">' + esc(CATEGORY_LABELS[catalogCategory(preset)] || catalogCategory(preset)) + '</span>' +
                '<small>' + esc(preset.defaultModel || '—') + '</small>' +
            '</button>';
        }).join('');
    }

    function esc(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function fmtTime(iso) { if (!iso) return 'لم يُستخدم'; var d = new Date(iso); return isNaN(d.getTime()) ? '—' : d.toLocaleString(); }
    function statusBadge(p) {
        var excluded = p.excludedUntil && new Date(p.excludedUntil).getTime() > Date.now();
        if (excluded) return '<span class="pm-badge warn">مستبعد حتى ' + esc(new Date(p.excludedUntil).toLocaleTimeString()) + '</span>';
        if (!p.enabled) return '<span class="pm-badge off">معطّل</span>';
        if (p.status === 'healthy') return '<span class="pm-badge ok">متصل</span>';
        if (p.status === 'failed') return '<span class="pm-badge bad">فشل</span>';
        return '<span class="pm-badge">غير مُختبَر</span>';
    }
    function api(url, options) {
        var opts = {};
        if (options) for (var k in options) if (Object.prototype.hasOwnProperty.call(options, k)) opts[k] = options[k];
        var timeoutMs = opts.timeoutMs || 30000;
        var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        var timer = controller ? setTimeout(function () { controller.abort(); }, timeoutMs) : null;
        if (controller) opts.signal = controller.signal;
        return fetch(url, opts).then(function (response) {
            return response.json().catch(function () { return { success: false, error: 'استجابة غير صالحة' }; }).then(function (json) {
                if (!response.ok || !json.success) {
                    var error = new Error(json.error || ('HTTP ' + response.status));
                    error.status = response.status;
                    throw error;
                }
                return json.data;
            });
        }, function (error) {
            if (error && error.name === 'AbortError') {
                var timeoutError = new Error('انتهت مهلة الطلب (' + Math.round(timeoutMs / 1000) + 'ث) — تحقق من الاتصال ثم أعد المحاولة.');
                timeoutError.status = 0;
                throw timeoutError;
            }
            throw error;
        }).then(function (value) {
            if (timer) clearTimeout(timer);
            return value;
        }, function (error) {
            if (timer) clearTimeout(timer);
            throw error;
        });
    }
    function feedback(root, message, ok) {
        var el = root.querySelector('.pm-feedback');
        if (!el) return;
        el.textContent = message;
        el.style.color = ok ? 'var(--success)' : 'var(--error)';
    }
    // Re-fetch the catalog and re-render so every action works on the server's
    // current provider ids, never a stale id captured when the page was loaded.
    function refresh(root, group) {
        return api('/api/ai/providers').then(function (list) {
            ALL = list || [];
            render(root, group);
            return ALL;
        });
    }
    function actionError(root, group, error, prefix) {
        if (error && error.status === 404) {
            load(root, group);
            feedback(root, (prefix || '') + 'المعرّف قديم أو لم يعد موجودًا، وحُدّثت القائمة. السبب: ' + error.message, false);
            return;
        }
        feedback(root, (prefix || '') + error.message, false);
    }
    function presetFor(kind) {
        for (var i = 0; i < PRESETS.length; i += 1) if (PRESETS[i].kind === kind) return PRESETS[i];
        return null;
    }
    function optionsFor(kinds, selected) {
        var list = kinds.slice();
        if (selected && list.indexOf(selected) < 0) list.push(selected);
        return list.map(function (kind) {
            return '<option value="' + kind + '"' + (kind === selected ? ' selected' : '') + '>' + esc(KIND_LABELS[kind] || kind) + '</option>';
        }).join('');
    }

    function credentialsBlock(p) {
        var items = (p.credentials || []).map(function (credential) {
            var cooling = credential.status === 'cooldown' && credential.cooldownUntil ? ' · تهدئة حتى ' + new Date(credential.cooldownUntil).toLocaleTimeString() : '';
            return '<li>' + esc(credential.label || 'مفتاح') + ' · ' + esc(credential.hint) + ' · استُخدم ' + esc(credential.useCount) + ' مرة' + esc(cooling) +
                ' <button type="button" class="secondary" data-remove-cred="' + esc(p.id) + '" data-cred="' + esc(credential.id) + '">حذف</button></li>';
        }).join('');
        return '<div class="pm-creds"><h4 style="margin:0">المفاتيح (' + (p.credentials || []).length + ')</h4>' +
            '<ul style="margin:4px 0;padding-inline-start:18px">' + (items || '<li class="muted">لا توجد مفاتيح محفوظة.</li>') + '</ul>' +
            '<form class="pm-cred-add" data-cred-form="' + esc(p.id) + '" style="display:flex;gap:6px;flex-wrap:wrap">' +
                '<input name="apiKey" type="password" autocomplete="new-password" placeholder="مفتاح إضافي" style="flex:1;min-width:160px">' +
                '<input name="label" placeholder="تسمية" style="width:120px">' +
                '<button type="submit" class="secondary">إضافة مفتاح</button>' +
            '</form></div>';
    }

    function card(p, group) {
        var others = ALL.filter(function (item) { return item.id !== p.id && item.enabled; });
        var modelItems = modelsOf(p).map(function (model) {
            return '<li><label><input type="radio" name="modelPick" value="' + esc(model) + '"' + (model === p.model ? ' checked' : '') + '> ' + esc(model) + '</label></li>';
        }).join('');
        return '<article class="pm-card" data-id="' + esc(p.id) + '">' +
            '<div class="pm-card-head"><strong>' + esc(p.name) + '</strong> ' + statusBadge(p) + ' <span class="pm-kind">' + esc(KIND_LABELS[p.kind] || p.kind) + '</span></div>' +
            '<div class="pm-meta muted">' + esc(p.baseUrl) + ' · النموذج: ' + esc(p.model || '—') + ' · الأولوية: ' + esc(p.priority) + (p.isDefault ? ' · افتراضي' : '') + (p.hasApiKey ? ' · مفتاح محفوظ' : ' · بدون مفتاح') + '</div>' +
            '<div class="pm-stats muted">نجاح: ' + esc(p.stats && p.stats.successes) + ' · فشل: ' + esc(p.stats && p.stats.failures) + ' · آخر استخدام: ' + esc(fmtTime(p.lastUsedAt)) + (p.stats && p.stats.lastModel ? ' · آخر نموذج: ' + esc(p.stats.lastModel) : '') + ' · آخر اختبار: ' + esc(fmtTime(p.lastTestAt)) + '</div>' +
            credentialsBlock(p) +
            (p.lastError ? '<div class="pm-error">' + esc(p.lastError) + '</div>' : '') +
            '<div class="pm-actions">' +
                '<button type="button" data-action="test" aria-label="اختبار المزوّد">اختبار المزوّد</button>' +
                '<button type="button" data-action="test-image">اختبار صورة</button>' +
                '<button type="button" data-action="generate">توليد تجريبي</button>' +
                '<button type="button" data-action="models">اكتشاف النماذج</button>' +
                '<button type="button" data-action="toggle">' + (p.enabled ? 'تعطيل' : 'تفعيل') + '</button>' +
                (p.isDefault ? '' : '<button type="button" data-action="default">تعيين افتراضي</button>') +
                (p.excludedUntil && new Date(p.excludedUntil).getTime() > Date.now()
                    ? '<button type="button" data-action="include">إلغاء الاستبعاد</button>'
                    : '<button type="button" data-action="exclude">استبعاد 30 د</button>') +
                '<button type="button" data-action="up">▲</button><button type="button" data-action="down">▼</button>' +
                '<button type="button" data-action="edit">تعديل</button>' +
                '<button type="button" data-action="delete" class="danger">حذف</button>' +
            '</div>' +
            '<div class="pm-result" aria-live="polite"' + (RESULTS[p.id] ? '' : ' hidden') + '>' + (RESULTS[p.id] || '') + '</div>' +
            '<form class="pm-edit" hidden data-edit="' + esc(p.id) + '">' +
                '<label>الاسم<input name="name" value="' + esc(p.name) + '" required></label>' +
                '<label>النوع<select name="kind">' + optionsFor(GROUPS[group] || Object.keys(KIND_LABELS), p.kind) + '</select></label>' +
                '<label>عنوان API<input name="baseUrl" type="url" value="' + esc(p.baseUrl) + '" required></label>' +
                '<label>النموذج' +
                    (modelItems ? '<ul class="pm-model-list">' + modelItems + '</ul>' : '<span class="muted" style="font-size:12px;font-weight:400">لم تُكتشف نماذج بعد — استخدم "اكتشاف النماذج"</span>') +
                    '<input name="model" value="' + esc(p.model) + '" placeholder="auto أو اسم النموذج" required>' +
                '</label>' +
                '<label>مفتاح API جديد<input name="apiKey" type="password" autocomplete="new-password" placeholder="اتركه فارغًا للإبقاء على الحالي"></label>' +
                '<label>الأولوية<input name="priority" type="number" min="1" max="1000" value="' + esc(p.priority) + '"></label>' +
                '<label>سياسة التوجيه<select name="routingMode">' +
                    '<option value="inherit"' + (p.routingMode === 'inherit' ? ' selected' : '') + '>وراثة الإعداد العام</option>' +
                    '<option value="round-robin"' + (p.routingMode === 'round-robin' ? ' selected' : '') + '>Round Robin</option>' +
                    '<option value="auto-routing"' + (p.routingMode === 'auto-routing' ? ' selected' : '') + '>Auto Routing</option>' +
                '</select></label>' +
                '<label>محاولات هذه البوابة (0 = تلقائي)<input name="maxAttempts" type="number" min="0" max="10" value="' + esc(p.maxAttempts || 0) + '"></label>' +
                '<label>مهلة الاتصال (ms)<input name="timeoutMs" type="number" min="100" max="300000" value="' + esc(p.timeoutMs || 60000) + '"></label>' +
                '<label>البديل عند الفشل (متعدد)<select name="fallbackProviderIds" multiple size="3">' + others.map(function (item) {
                    return '<option value="' + esc(item.id) + '"' + ((p.fallbackProviderIds || []).indexOf(item.id) >= 0 ? ' selected' : '') + '>' + esc(item.name) + '</option>';
                }).join('') + '</select></label>' +
                '<label>نماذج مستبعدة (فاصلة)<input name="excludedModels" value="' + esc((p.excludedModels || []).join(', ')) + '"></label>' +
                '<label>النماذج المتاحة (فاصلة)<input name="models" value="' + esc(modelsOf(p).join(', ')) + '"></label>' +
                '<div class="pm-edit-flags">' +
                    '<label><input name="autoModel" type="checkbox"' + (p.autoModel ? ' checked' : '') + '> دعم auto</label>' +
                    '<label><input name="modelRotation" type="checkbox"' + (p.modelRotation ? ' checked' : '') + '> تدوير النماذج داخل البوابة</label>' +
                '</div>' +
                '<div class="pm-edit-actions"><button type="submit">حفظ</button><button type="button" data-action="cancel-edit" class="secondary">إلغاء</button></div>' +
            '</form>' +
        '</article>';
    }

    function modelsOf(p) {
        return Array.isArray(p && p.models) ? p.models : [];
    }
    function render(root, group) {
        var list = root.querySelector('.pm-list');
        if (!list) return;
        var items = (Array.isArray(ALL) ? ALL : []).filter(function (p) { return group === 'gateways' ? isGateway(p.kind) : !isGateway(p.kind); });
        items.sort(function (a, b) { return (a.priority == null ? 999 : a.priority) - (b.priority == null ? 999 : b.priority); });
        if (items.length === 0) {
            list.innerHTML = '<p class="muted">لا توجد عناصر في هذه المجموعة بعد. اضغط "+ إضافة".</p>';
            return;
        }
        // A single malformed record must not blank out the whole list.
        list.innerHTML = items.map(function (p) {
            try { return card(p, group); }
            catch (error) { return '<article class="pm-card"><p class="pm-error">تعذر عرض المزوّد ' + esc(p && p.id) + ': ' + esc(error.message) + '</p></article>'; }
        }).join('');
    }

    function load(root, group) {
        var list = root.querySelector('.pm-list');
        if (!list) return;
        var token = (root.__pmLoad = (root.__pmLoad || 0) + 1);
        var current = function () { return token === root.__pmLoad; };
        list.innerHTML = '<p class="muted">جارٍ تحميل المزوّدين...</p>';

        // Providers render as soon as they arrive — never wait for presets.
        api('/api/ai/providers', { timeoutMs: 20000 }).then(function (providers) {
            if (!current()) return;
            ALL = Array.isArray(providers) ? providers : [];
            render(root, group);
        }).catch(function (error) {
            if (!current()) return;
            list.innerHTML = '<p class="pm-error">تعذر تحميل المزوّدين: ' + esc(error.message) +
                ' <button type="button" class="secondary pm-retry">إعادة المحاولة</button></p>';
            var retry = list.querySelector('.pm-retry');
            if (retry) retry.addEventListener('click', function () { load(root, group); });
        });

        // Presets only feed the "add" form; a failure there must not block listing.
        api('/api/ai/providers/presets', { timeoutMs: 20000 }).then(function (data) {
            if (!current()) return;
            PRESETS = (data && Array.isArray(data.presets)) ? data.presets : [];
            var presets = PRESETS.filter(function (p) { return group === 'gateways' ? isGateway(p.kind) : !isGateway(p.kind); });
            var select = root.querySelector('.pm-add-kind');
            if (select) {
                select.innerHTML = presets.map(function (p) { return '<option value="' + esc(p.kind) + '">' + esc(p.label) + '</option>'; }).join('');
                applyPreset(root, presets[0]);
            }
            if (group === 'direct') loadCatalog(root, presets);
        }).catch(function (error) {
            if (!current()) return;
            var select = root.querySelector('.pm-add-kind');
            if (select) select.innerHTML = '<option value="">تعذر تحميل القوالب: ' + esc(error.message) + '</option>';
        });
    }

    function parsedAdapter(raw) {
        var text = String(raw || '').trim();
        if (!text) return undefined;
        try { return JSON.parse(text); } catch (error) { throw new Error('مواصفة محوّل الصور ليست JSON صالحًا.'); }
    }

    function loadCatalog(root, existing) {
        api('/api/ai/provider-presets').then(function (catalog) {
            if (!Array.isArray(catalog)) return;
            var known = {};
            existing.forEach(function (preset) { known[preset.kind] = true; });
            var extra = catalog
                .filter(function (preset) { return preset && preset.id && !known[preset.id] && !isGateway(preset.id); })
                .map(function (preset) {
                    return { kind: preset.id, label: preset.label || preset.id, baseUrl: preset.defaultBaseUrl || '', model: preset.defaultModel || '', supportsAutoModel: false, notes: '' };
                });
            if (extra.length === 0) return;
            PRESETS = PRESETS.concat(extra);
            var select = root.querySelector('.pm-add-kind');
            var current = select.value;
            select.innerHTML = PRESETS.filter(function (p) { return !isGateway(p.kind); })
                .map(function (p) { return '<option value="' + p.kind + '">' + esc(p.label) + '</option>'; }).join('');
            if (current) select.value = current;
        }).catch(function () { /* catalog is optional */ });
    }

    function applyPreset(root, preset) {
        if (!preset) return;
        root.querySelector('.pm-add-url').value = preset.baseUrl;
        root.querySelector('.pm-add-model').value = preset.model;
        root.querySelector('.pm-add-auto').checked = !!preset.supportsAutoModel;
        var note = root.querySelector('.pm-add-note');
        if (note) note.textContent = preset.notes || '';
        var name = root.querySelector('.pm-add-name');
        if (name && !name.value) name.value = preset.label;
    }

    function resultBox(root, id, html) {
        if (html == null) delete RESULTS[id]; else RESULTS[id] = html;
        var article = root.querySelector('.pm-card[data-id="' + id + '"]');
        if (!article) return;
        var box = article.querySelector('.pm-result');
        if (!box) return;
        box.hidden = html == null;
        box.innerHTML = html || '';
    }

    function orderedIds(group) {
        return ALL.filter(function (p) { return (GROUPS[group] || []).indexOf(p.kind) >= 0; })
            .sort(function (a, b) { return a.priority - b.priority; })
            .map(function (p) { return p.id; });
    }

    function init(root) {
        var group = root.getAttribute('data-provider-group');
        var addForm = root.querySelector('.pm-add');
        root.querySelector('.pm-open-add').addEventListener('click', function () { addForm.hidden = false; });
        root.querySelector('.pm-cancel-add').addEventListener('click', function () { addForm.hidden = true; });
        root.querySelector('.pm-refresh').addEventListener('click', function () { load(root, group); });
        root.querySelector('.pm-add-kind').addEventListener('change', function (event) {
            applyPreset(root, presetFor(event.target.value));
        });

        root._catalog = [];
        root._catalogFilter = 'all';
        root._catalogQuery = '';
        var catalogSource = group === 'gateways'
            ? api('/api/ai/providers/presets').then(function (data) {
                return (data.presets || []).filter(function (preset) { return isGateway(preset.kind); }).map(function (preset) {
                    return { id: preset.kind, label: preset.label, defaultBaseUrl: preset.baseUrl, defaultModel: preset.model, group: 'gateway' };
                });
            })
            : api('/api/ai/provider-presets');
        catalogSource.then(function (list) {
            root._catalog = Array.isArray(list) ? list : [];
            renderCatalog(root, group);
        }).catch(function () { renderCatalog(root, group); });
        var search = root.querySelector('.pm-catalog-search');
        if (search) search.addEventListener('input', function () {
            root._catalogQuery = this.value;
            renderCatalog(root, group);
        });
        root.querySelectorAll('[data-catalog-filter]').forEach(function (button) {
            button.addEventListener('click', function () {
                root._catalogFilter = button.getAttribute('data-catalog-filter');
                root.querySelectorAll('[data-catalog-filter]').forEach(function (item) {
                    item.classList.toggle('active', item === button);
                });
                renderCatalog(root, group);
            });
        });
        if (group === 'gateways') {
            var filters = root.querySelector('.pm-catalog-filters');
            if (filters) filters.hidden = true;
        }

        addForm.addEventListener('submit', function (event) {
            event.preventDefault();
            var payload = {
                name: root.querySelector('.pm-add-name').value.trim(),
                kind: root.querySelector('.pm-add-kind').value,
                baseUrl: root.querySelector('.pm-add-url').value.trim(),
                model: root.querySelector('.pm-add-model').value.trim(),
                apiKey: root.querySelector('.pm-add-key').value || undefined,
                priority: Number(root.querySelector('.pm-add-priority').value) || 100,
                autoModel: root.querySelector('.pm-add-auto').checked,
                enabled: true,
                isDefault: root.querySelector('.pm-add-default').checked
            };
            try {
                payload.imageAdapter = parsedAdapter(root.querySelector('.pm-add-image-adapter').value);
            } catch (error) {
                feedback(root, error.message, false);
                return;
            }
            feedback(root, 'جارٍ الحفظ...', true);
            api('/api/ai/providers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
                .then(function () {
                    addForm.reset();
                    addForm.hidden = true;
                    feedback(root, 'تم حفظ المزوّد. اختبر الاتصال لاكتشاف النماذج.', true);
                    load(root, group);
                })
                .catch(function (error) { feedback(root, 'تعذر الحفظ: ' + error.message, false); });
        });

        root.addEventListener('click', function (event) {
            var catalogItem = event.target.closest('[data-catalog-kind]');
            if (catalogItem) {
                var kind = catalogItem.getAttribute('data-catalog-kind');
                var preset = (root._catalog || []).filter(function (item) { return item.id === kind; })[0];
                if (!preset) return;
                addForm.hidden = false;
                var kindSelect = root.querySelector('.pm-add-kind');
                if (!kindSelect.querySelector('option[value="' + kind + '"]')) {
                    var option = document.createElement('option');
                    option.value = kind;
                    option.textContent = preset.label || kind;
                    kindSelect.appendChild(option);
                }
                kindSelect.value = kind;
                root.querySelector('.pm-add-name').value = preset.label || kind;
                root.querySelector('.pm-add-url').value = preset.defaultBaseUrl || '';
                root.querySelector('.pm-add-model').value = preset.defaultModel || '';
                root.querySelector('.pm-add-auto').checked = false;
                root.querySelector('.pm-add').scrollIntoView({ behavior: 'smooth', block: 'center' });
                root.querySelector('.pm-add-key').focus();
                return;
            }
            var button = event.target.closest('button[data-action]');
            if (!button) return;
            var article = button.closest('.pm-card');
            if (!article) return;
            var id = article.getAttribute('data-id');
            var action = button.getAttribute('data-action');
            var provider = ALL.filter(function (p) { return p.id === id; })[0];
            if (!provider) return;

            if (action === 'edit') {
                refresh(root, group).then(function (list) {
                    var fresh = list.filter(function (p) { return p.id === id; })[0];
                    if (!fresh) {
                        feedback(root, 'هذا المزوّد لم يعد موجودًا في القائمة الحالية (معرّف قديم). حُدّثت القائمة؛ افتح المزوّد الظاهر الآن.', false);
                        return;
                    }
                    var live = root.querySelector('.pm-card[data-id="' + id + '"]');
                    if (live) live.querySelector('.pm-edit').hidden = false;
                }).catch(function (error) { feedback(root, 'تعذر تحديث قائمة المزوّدين: ' + error.message, false); });
                return;
            }
            if (action === 'cancel-edit') { article.querySelector('.pm-edit').hidden = true; return; }
            if (action === 'delete') {
                if (!confirm('حذف المزوّد "' + provider.name + '"؟ لا يمكن التراجع.')) return;
                api('/api/ai/providers/' + encodeURIComponent(id), { method: 'DELETE' })
                    .then(function () { feedback(root, 'تم الحذف.', true); load(root, group); })
                    .catch(function (error) { feedback(root, 'تعذر الحذف: ' + error.message, false); });
                return;
            }
            if (action === 'toggle') {
                api('/api/ai/providers/' + encodeURIComponent(id), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: !provider.enabled }) })
                    .then(function () { load(root, group); })
                    .catch(function (error) { actionError(root, group, error, 'تعذر التحديث: '); });
                return;
            }
            if (action === 'default') {
                api('/api/ai/providers/' + encodeURIComponent(id), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ isDefault: true, enabled: true }) })
                    .then(function () { feedback(root, 'تم تعيين المزوّد الافتراضي.', true); load(root, group); })
                    .catch(function (error) { actionError(root, group, error, 'تعذر التعيين: '); });
                return;
            }
            if (action === 'exclude') {
                api('/api/ai/providers/' + encodeURIComponent(id) + '/exclude', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ minutes: 30 }) })
                    .then(function () { feedback(root, 'تم استبعاد المزوّد مؤقتًا.', true); load(root, group); })
                    .catch(function (error) { feedback(root, error.message, false); });
                return;
            }
            if (action === 'include') {
                api('/api/ai/providers/' + encodeURIComponent(id) + '/include', { method: 'POST' })
                    .then(function () { feedback(root, 'تم إلغاء الاستبعاد.', true); load(root, group); })
                    .catch(function (error) { feedback(root, error.message, false); });
                return;
            }
            if (action === 'test') {
                var testLabel = button.textContent;
                button.disabled = true;
                button.textContent = 'جارٍ الاختبار...';
                resultBox(root, id, '<p class="muted">جارٍ اختبار "' + esc(provider.name) + '" عبر ' + esc(provider.baseUrl) + '...</p>');
                api('/api/ai/providers/' + encodeURIComponent(id) + '/test', { method: 'POST' })
                    .then(function (data) {
                        var mode = data.mode === 'image' ? 'صورة' : data.mode === 'models' ? 'نماذج' : 'نص';
                        var detail = data.mode === 'image'
                            ? ' · الصورة: ' + esc(data.bytes) + ' بايت'
                            : data.mode === 'models'
                                ? ' · النماذج المكتشفة: ' + esc(data.models)
                                : ' · النموذج: ' + esc(data.model);
                        var reply = data.mode === 'text' && data.reply
                            ? '<pre class="pm-pre">' + esc(data.reply) + '</pre>'
                            : '';
                        resultBox(root, id, '<p class="ok"><strong>نجح الاختبار</strong> · ' + mode + detail + ' · ' + esc(data.latencyMs) + 'ms</p>' + reply);
                        load(root, group);
                    })
                    .catch(function (error) {
                        resultBox(root, id, '<p class="bad"><strong>فشل الاختبار:</strong> ' + esc(error.message) + '</p><p class="muted">تحقق من العنوان والمفتاح، أو استخدم «اختبار صورة» لمزوّدات الصور.</p>');
                        load(root, group);
                    })
                    .finally(function () {
                        button.disabled = false;
                        button.textContent = testLabel;
                    });
                return;
            }
            if (action === 'test-image') {
                resultBox(root, id, '<p class="muted">جارٍ توليد صورة اختبار عبر المزوّد...</p>');
                api('/api/ai/providers/' + encodeURIComponent(id) + '/test-image', { method: 'POST' })
                    .then(function (data) { resultBox(root, id, '<p class="ok">نجح توليد صورة اختبار (' + esc(data.bytes) + ' بايت).</p>'); load(root, group); })
                    .catch(function (error) { resultBox(root, id, '<p class="bad">فشل اختبار الصورة: ' + esc(error.message) + '</p>'); });
                return;
            }
            if (action === 'generate') {
                resultBox(root, id, '<p class="muted">جارٍ توليد نص حقيقي عبر هذه البوابة...</p>');
                api('/api/ai/complete', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ providerId: id, prompt: 'اكتب جملة عربية واحدة قصيرة عن صناعة الفيديو.', maxTokens: 120, system: 'أجب بالعربية فقط.' })
                }).then(function (data) {
                    resultBox(root, id, '<p class="ok">تم التوليد عبر ' + esc(data.providerName) + ' · ' + esc(data.model) + ' · محاولات: ' + esc(data.attempts) + ' · ' + esc(data.durationMs) + 'ms</p><pre class="pm-pre">' + esc(data.content) + '</pre>');
                    load(root, group);
                }).catch(function (error) {
                    resultBox(root, id, '<p class="bad">فشل التوليد: ' + esc(error.message) + '</p>');
                });
                return;
            }
            if (action === 'models') {
                resultBox(root, id, '<p class="muted">جارٍ اكتشاف النماذج...</p>');
                api('/api/ai/providers/' + encodeURIComponent(id) + '/models')
                    .then(function (models) {
                        resultBox(root, id, '<p class="ok">تم اكتشاف ' + models.length + ' نموذجًا: ' + esc(models.join(', ') || 'لا يوجد') + '</p>');
                        load(root, group);
                    })
                    .catch(function (error) { resultBox(root, id, '<p class="bad">تعذر الاكتشاف: ' + esc(error.message) + '</p>'); });
                return;
            }
            if (action === 'up' || action === 'down') {
                var ids = orderedIds(group);
                var index = ids.indexOf(id);
                var target = action === 'up' ? index - 1 : index + 1;
                if (index < 0 || target < 0 || target >= ids.length) return;
                var swapped = ids.slice();
                swapped[index] = ids[target];
                swapped[target] = ids[index];
                api('/api/ai/providers/reorder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: swapped }) })
                    .then(function () { load(root, group); })
                    .catch(function (error) { feedback(root, 'تعذر تغيير الترتيب: ' + error.message, false); });
            }
        });

        root.addEventListener('click', function (event) {
            var remove = event.target.closest('button[data-remove-cred]');
            if (!remove) return;
            if (!confirm('حذف هذا المفتاح؟')) return;
            api('/api/ai/providers/' + encodeURIComponent(remove.getAttribute('data-remove-cred')) + '/credentials/' + encodeURIComponent(remove.getAttribute('data-cred')), { method: 'DELETE' })
                .then(function () { feedback(root, 'تم حذف المفتاح.', true); load(root, group); })
                .catch(function (error) { feedback(root, 'تعذر حذف المفتاح: ' + error.message, false); });
        });

        root.addEventListener('submit', function (event) {
            var credForm = event.target.closest('form[data-cred-form]');
            if (credForm) {
                event.preventDefault();
                api('/api/ai/providers/' + encodeURIComponent(credForm.getAttribute('data-cred-form')) + '/credentials', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ apiKey: credForm.elements.apiKey.value, label: credForm.elements.label.value || undefined })
                }).then(function () { feedback(root, 'تمت إضافة المفتاح.', true); load(root, group); })
                    .catch(function (error) { feedback(root, 'تعذر إضافة المفتاح: ' + error.message, false); });
                return;
            }
            var form = event.target.closest('.pm-edit');
            if (!form) return;
            event.preventDefault();
            var id = form.getAttribute('data-edit');
            var picked = form.querySelector('input[name="modelPick"]:checked');
            var modelValue = form.querySelector('input[name="model"]').value.trim();
            var selectedFallbacks = Array.prototype.slice.call(form.querySelector('select[name="fallbackProviderIds"]').selectedOptions).map(function (option) { return option.value; });
            var payload = {
                name: form.querySelector('input[name="name"]').value.trim(),
                kind: form.querySelector('select[name="kind"]').value,
                baseUrl: form.querySelector('input[name="baseUrl"]').value.trim(),
                model: picked ? picked.value : modelValue,
                priority: Number(form.querySelector('input[name="priority"]').value) || 100,
                routingMode: form.querySelector('select[name="routingMode"]').value,
                maxAttempts: Number(form.querySelector('input[name="maxAttempts"]').value) || 0,
                timeoutMs: Number(form.querySelector('input[name="timeoutMs"]').value) || 60000,
                fallbackProviderIds: selectedFallbacks,
                excludedModels: form.querySelector('input[name="excludedModels"]').value.split(',').map(function (v) { return v.trim(); }).filter(Boolean),
                models: form.querySelector('input[name="models"]').value.split(',').map(function (v) { return v.trim(); }).filter(Boolean),
                autoModel: form.querySelector('input[name="autoModel"]').checked,
                modelRotation: form.querySelector('input[name="modelRotation"]').checked
            };
            var key = form.querySelector('input[name="apiKey"]').value;
            if (key) payload.apiKey = key;
            api('/api/ai/providers/' + encodeURIComponent(id), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
                .then(function () { feedback(root, 'تم حفظ إعدادات المزوّد.', true); load(root, group); })
                .catch(function (error) { actionError(root, group, error, 'تعذر الحفظ: '); });
        });

        root.addEventListener('change', function (event) {
            if (event.target.name === 'modelPick') {
                event.target.closest('.pm-edit').querySelector('input[name="model"]').value = event.target.value;
            }
        });

        load(root, group);
    }

    document.querySelectorAll('[data-provider-group]').forEach(init);
})();
`;
}

export const providerManagerStyles = `
.provider-manager { display: grid; gap: 8px; }
.pm-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
.pm-toolbar { display: flex; gap: 8px; flex-wrap: wrap; }
.pm-card { border: 1px solid var(--line); border-radius: 16px; padding: 14px; background: var(--surface); display: grid; gap: 8px; }
.pm-card-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.pm-kind { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: var(--surface-soft); border: 1px solid var(--line); }
.pm-badge { font-size: 11px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--line); background: var(--surface-soft); }
.pm-badge.ok { color: var(--success); border-color: var(--success); background: var(--success-soft); }
.pm-badge.bad { color: var(--error); border-color: var(--error); background: rgba(239,68,68,.08); }
.pm-badge.warn { color: var(--warning); border-color: var(--warning); background: rgba(245,158,11,.1); }
.pm-badge.off { opacity: .7; }
.pm-meta, .pm-stats { font-size: 12px; }
.pm-error { font-size: 12px; color: var(--error); background: rgba(239,68,68,.06); padding: 6px 8px; border-radius: 8px; }
.pm-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.pm-actions button { padding: 6px 10px; font-size: 12px; border-radius: 9px; background: var(--surface-soft); color: var(--ink); border: 1px solid var(--line); }
.pm-actions button.danger { color: var(--error); }
.pm-edit { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); border-top: 1px dashed var(--line-strong); padding-top: 12px; margin-top: 6px; }
.pm-edit label, .pm-add label { display: grid; gap: 4px; font-size: 12px; font-weight: 600; }
.pm-edit input, .pm-edit select, .pm-add input, .pm-add select { padding: 9px 10px; border-radius: 10px; border: 1px solid var(--line); background: var(--surface-soft); color: var(--ink); font-size: 13px; }
.pm-model-list { list-style: none; padding: 0; margin: 0 0 6px; max-height: 120px; overflow: auto; font-weight: 400; }
.pm-edit-flags { grid-column: 1/-1; display: flex; gap: 16px; flex-wrap: wrap; }
.pm-edit-actions { grid-column: 1/-1; display: flex; gap: 8px; }
.pm-result p { margin: 4px 0; font-size: 13px; }
.pm-catalog { border: 1px dashed var(--line-strong); border-radius: 14px; padding: 12px; background: var(--surface-soft); display: grid; gap: 10px; }
.pm-catalog-bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.pm-catalog-bar h4 { font-size: 14px; }
.pm-catalog-search { flex: 1; min-width: 200px; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--line); background: var(--surface); color: var(--ink); font-size: 13px; }
.pm-catalog-filters { display: flex; gap: 6px; flex-wrap: wrap; }
.pm-filter { padding: 5px 10px; border-radius: 999px; border: 1px solid var(--line); background: var(--surface); color: var(--ink); font-size: 12px; cursor: pointer; }
.pm-filter.active { border-color: var(--brand); color: var(--brand); background: var(--brand-soft, rgba(124,58,237,.12)); }
.pm-catalog-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 8px; max-height: 300px; overflow: auto; }
.pm-catalog-item { display: grid; gap: 3px; text-align: right; padding: 9px; border: 1px solid var(--line); border-radius: 11px; background: var(--surface); color: var(--ink); cursor: pointer; }
.pm-catalog-item:hover { border-color: var(--brand); }
.pm-catalog-name { font-size: 13px; font-weight: 700; }
.pm-cat-tag { justify-self: start; font-size: 10px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--line); color: var(--muted); }
.pm-catalog-item small { font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pm-result .ok { color: var(--success); }
.pm-result .bad { color: var(--error); }
.pm-pre { white-space: pre-wrap; background: var(--surface-soft); border: 1px solid var(--line); border-radius: 10px; padding: 10px; font-size: 12px; max-height: 160px; overflow: auto; }
`;
