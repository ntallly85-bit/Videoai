import { MAX_TITLE_LENGTH, DEFAULT_FALLBACK_VIDEO } from '../../../constants/config';
import { escapeHtml } from '../../layout.view';

export function workspaceSection(
    defaultTitle: string,
    defaultScript: string,
    musicOptions: string,
    voiceOptions: string,
    languageOptions: string,
): string {
    return `
    <style>
        /* MOBILE VIDEO STUDIO — scoped mobile-first experience */
        #workspace.mobile-studio {
            direction: rtl;
            text-align: right;
            font-family: 'Cairo', 'Inter', system-ui, sans-serif;
            max-width: 760px;
            margin: 24px auto 130px;
            padding: 0 14px;
            color: var(--ink);
        }
        #workspace.mobile-studio h1,
        #workspace.mobile-studio h2,
        #workspace.mobile-studio h3,
        #workspace.mobile-studio button,
        #workspace.mobile-studio input,
        #workspace.mobile-studio textarea,
        #workspace.mobile-studio select { font-family: 'Cairo', 'Inter', system-ui, sans-serif; }
        #workspace.mobile-studio [hidden] { display: none !important; }
        #workspace.mobile-studio .studio-shell { display: grid; gap: 16px; }
        #workspace.mobile-studio .studio-appbar { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 2px 2px 4px; }
        #workspace.mobile-studio .studio-brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
        #workspace.mobile-studio .studio-mark {
            width: 48px; height: 48px; border-radius: 16px; display: grid; place-items: center; flex: 0 0 auto;
            color: #fff; font-size: 22px; background: linear-gradient(145deg, var(--brand), #f09a62);
            box-shadow: 0 12px 26px hsla(var(--brand-h), var(--brand-s), var(--brand-l), .28);
        }
        #workspace.mobile-studio .studio-kicker { display: block; font-size: 11px; font-weight: 800; color: var(--brand); letter-spacing: .04em; }
        #workspace.mobile-studio .studio-title { margin: 2px 0 0; font-size: clamp(1.45rem, 6vw, 1.95rem); line-height: 1.25; letter-spacing: -.03em; }
        #workspace.mobile-studio .studio-subtitle { margin: 5px 0 0; font-size: 12px; line-height: 1.7; color: var(--muted); }
        #workspace.mobile-studio .studio-ready {
            display: inline-flex; align-items: center; gap: 7px; flex: 0 0 auto; padding: 7px 10px; border-radius: 999px;
            background: var(--success-soft); color: var(--success); font-size: 10px; font-weight: 800; white-space: nowrap;
        }
        #workspace.mobile-studio .studio-ready-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--success); box-shadow: 0 0 0 4px hsla(142, 70%, 45%, .12); }
        #workspace.mobile-studio .studio-card {
            background: var(--surface); border: 1px solid var(--line); border-radius: 26px; padding: 18px;
            box-shadow: 0 18px 55px rgba(15, 23, 42, .08);
        }
        #workspace.mobile-studio .section-heading { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; }
        #workspace.mobile-studio .section-heading-copy { display: flex; align-items: center; gap: 10px; }
        #workspace.mobile-studio .step-number {
            width: 30px; height: 30px; border-radius: 10px; display: grid; place-items: center; background: var(--brand); color: #fff;
            font-size: 13px; font-weight: 800; box-shadow: 0 6px 14px hsla(var(--brand-h), var(--brand-s), var(--brand-l), .22);
        }
        #workspace.mobile-studio .section-heading h2 { margin: 0; font-size: 17px; letter-spacing: -.02em; }
        #workspace.mobile-studio .section-heading p { margin: 2px 0 0; font-size: 11px; color: var(--muted); line-height: 1.5; }
        #workspace.mobile-studio .required-pill {
            color: var(--brand); background: var(--brand-soft); border: 1px solid hsla(var(--brand-h), var(--brand-s), var(--brand-l), .12);
            padding: 4px 8px; border-radius: 999px; font-size: 10px; font-weight: 800; white-space: nowrap;
        }
        #workspace.mobile-studio .field { display: grid; gap: 6px; }
        #workspace.mobile-studio .field + .field { margin-top: 14px; }
        #workspace.mobile-studio .field label { display: flex; align-items: center; gap: 5px; font-size: 12px; font-weight: 800; color: var(--ink); }
        #workspace.mobile-studio .required-mark { color: var(--brand); font-size: 14px; }
        #workspace.mobile-studio .field-help,
        #workspace.mobile-studio .input-help { margin: 0; color: var(--muted); font-size: 11px; line-height: 1.65; }
        #workspace.mobile-studio input,
        #workspace.mobile-studio textarea,
        #workspace.mobile-studio select {
            width: 100%; min-height: 48px; padding: 12px 14px; border-radius: 15px; border: 1px solid var(--line);
            background: var(--surface-soft); color: var(--ink); font-size: 14px;
            transition: border-color .18s ease, box-shadow .18s ease, background .18s ease;
        }
        #workspace.mobile-studio select {
            appearance: none; -webkit-appearance: none; padding-left: 42px; padding-right: 14px;
            background-image: url("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAYAAADgdz34AAAAXElEQVR4nGNgGAWjYBQMLJiyeMd/StUxEdJEyBJC6nBakBPrwUjIhcjiyOqJsoCQJcQYTtACXJYQazgDAwMDXklkgC2YCBnOwECED3AZRozhZAFik+4oGAVDCAAAPgAysr/b3wMAAAAASUVORK5CYII=");
            background-repeat: no-repeat;
            background-position: left 15px center;
            background-size: 14px 14px;
        }
        #workspace.mobile-studio input[type="color"] {
            width: 58px; min-height: 48px; padding: 4px; justify-self: start; cursor: pointer;
        }
        #workspace.mobile-studio input[type="color"]::-webkit-color-swatch-wrapper { padding: 0; }
        #workspace.mobile-studio input[type="color"]::-webkit-color-swatch { border: 0; border-radius: 10px; }
        #workspace.mobile-studio input::placeholder,
        #workspace.mobile-studio textarea::placeholder { color: var(--muted); opacity: .8; }
        #workspace.mobile-studio input:focus,
        #workspace.mobile-studio textarea:focus,
        #workspace.mobile-studio select:focus { outline: none; border-color: var(--brand); background: var(--surface); box-shadow: 0 0 0 4px var(--brand-soft); }
        #workspace.mobile-studio .idea-editor {
            overflow: hidden; border: 1px solid var(--line); border-radius: 20px; background: var(--surface);
            transition: border-color .18s ease, box-shadow .18s ease;
        }
        #workspace.mobile-studio .idea-editor:focus-within { border-color: var(--brand); box-shadow: 0 0 0 4px var(--brand-soft); }
        #workspace.mobile-studio .idea-editor textarea {
            min-height: 280px; border: 0; border-radius: 0; box-shadow: none; background: transparent; resize: vertical;
            font-size: 16px; line-height: 1.85; padding: 16px;
        }
        #workspace.mobile-studio .idea-editor textarea:focus { box-shadow: none; }
        #workspace.mobile-studio .editor-bar {
            display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 12px;
            border-top: 1px solid var(--line); background: var(--surface-soft); font-size: 11px; color: var(--muted);
        }
        #workspace.mobile-studio .script-metrics { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
        #workspace.mobile-studio .script-metrics .helper-badge { padding: 0; border: 0; background: transparent; color: var(--muted); font-size: 11px; font-weight: 700; box-shadow: none; }
        #workspace.mobile-studio .script-metrics .metric-dot { opacity: .45; }
        #workspace.mobile-studio .editor-caption { color: var(--muted); white-space: nowrap; font-size: 10px; }
        #workspace.mobile-studio .input-guide {
            display: flex; gap: 10px; padding: 12px; border-radius: 16px; background: var(--brand-soft);
            border: 1px solid hsla(var(--brand-h), var(--brand-s), var(--brand-l), .12);
        }
        #workspace.mobile-studio .input-guide-icon { width: 28px; height: 28px; flex: 0 0 auto; display: grid; place-items: center; border-radius: 9px; background: var(--surface); font-size: 14px; }
        #workspace.mobile-studio .input-guide strong { display: block; font-size: 12px; margin-bottom: 2px; }
        #workspace.mobile-studio .input-guide p { margin: 0; font-size: 11px; line-height: 1.7; color: var(--muted); }
        #workspace.mobile-studio .input-guide code {
            direction: ltr; display: inline-block; padding: 1px 4px; border-radius: 5px; background: var(--surface);
            color: var(--brand); font-size: 10px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        }
        #workspace.mobile-studio .quick-actions { display: flex; flex-wrap: wrap; gap: 7px; }
        #workspace.mobile-studio .chip-button {
            padding: 7px 11px; border-radius: 999px; border: 1px solid var(--line); background: var(--surface-soft);
            color: var(--ink); box-shadow: none; font-size: 11px; font-weight: 700; gap: 5px;
        }
        #workspace.mobile-studio .chip-button:hover { background: var(--line); transform: none; box-shadow: none; }
        #workspace.mobile-studio .options-stack { display: grid; gap: 9px; margin-top: 2px; }
        #workspace.mobile-studio .option-sheet {
            border: 1px solid var(--line); border-radius: 19px; background: var(--surface); overflow: hidden;
            transition: border-color .18s ease, box-shadow .18s ease;
        }
        #workspace.mobile-studio .option-sheet[open] { border-color: hsla(var(--brand-h), var(--brand-s), var(--brand-l), .35); box-shadow: 0 0 0 3px var(--brand-soft); }
        #workspace.mobile-studio .option-sheet summary { list-style: none; display: flex; align-items: center; gap: 10px; padding: 13px 14px; cursor: pointer; user-select: none; }
        #workspace.mobile-studio .option-sheet summary::-webkit-details-marker { display: none; }
        #workspace.mobile-studio .option-sheet summary:hover { background: var(--surface-soft); }
        #workspace.mobile-studio .option-icon {
            width: 36px; height: 36px; flex: 0 0 auto; border-radius: 12px; display: grid; place-items: center;
            background: var(--brand-soft); color: var(--brand); font-size: 17px;
        }
        #workspace.mobile-studio .option-copy { flex: 1; min-width: 0; }
        #workspace.mobile-studio .option-copy strong { display: block; font-size: 13px; line-height: 1.4; }
        #workspace.mobile-studio .option-copy small { display: block; margin-top: 1px; color: var(--muted); font-size: 10px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        #workspace.mobile-studio .option-chevron { color: var(--muted); font-size: 17px; line-height: 1; transition: transform .18s ease; }
        #workspace.mobile-studio .option-sheet[open] .option-chevron { transform: rotate(180deg); color: var(--brand); }
        #workspace.mobile-studio .option-body { display: grid; gap: 13px; padding: 13px 14px 14px; border-top: 1px solid var(--line); }
        #workspace.mobile-studio .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        #workspace.mobile-studio .grid-2 .full { grid-column: 1 / -1; }
        #workspace.mobile-studio .toggle-row {
            display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 12px;
            border-radius: 15px; background: var(--surface-soft); border: 1px solid var(--line); font-size: 12px;
        }
        #workspace.mobile-studio .toggle-row input[type="checkbox"] {
            appearance: none; -webkit-appearance: none; position: relative; flex: 0 0 auto;
            width: 44px; height: 26px; min-height: 26px; padding: 0; border: 0; border-radius: 999px;
            background: var(--line-strong); cursor: pointer; transition: background .18s ease;
        }
        #workspace.mobile-studio .toggle-row input[type="checkbox"]::after {
            content: ""; position: absolute; top: 3px; right: 3px; width: 20px; height: 20px; border-radius: 50%;
            background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, .22); transition: transform .18s ease;
        }
        #workspace.mobile-studio .toggle-row input[type="checkbox"]:checked { background: var(--brand); }
        #workspace.mobile-studio .toggle-row input[type="checkbox"]:checked::after { transform: translateX(-18px); }
        #workspace.mobile-studio .subtle-box { display: grid; gap: 10px; padding: 12px; border-radius: 15px; background: var(--surface-soft); border: 1px solid var(--line); }
        #workspace.mobile-studio .subtle-box-title { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; font-weight: 800; }
        #workspace.mobile-studio .media-gallery { margin-top: 2px; }
        #workspace.mobile-studio .media-gallery .asset-gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(76px, 1fr)); gap: 8px; }
        #workspace.mobile-studio .media-gallery .asset-item { border-radius: 13px; padding: 6px; background: var(--surface-soft); border: 1px solid var(--line); }
        #workspace.mobile-studio .media-gallery .asset-preview { border-radius: 9px; }
        #workspace.mobile-studio .inline-status { padding: 10px 12px; border-radius: 13px; background: var(--surface-soft); border: 1px solid var(--line); font-size: 11px; line-height: 1.6; }
        #workspace.mobile-studio .inline-status.success { background: var(--success-soft); border-color: var(--success); color: var(--success); }
        #workspace.mobile-studio .generate-dock {
            position: fixed; left: 0; right: 0; bottom: 0; z-index: 140; padding: 10px 14px calc(10px + env(safe-area-inset-bottom));
            background: linear-gradient(180deg, rgba(4, 7, 17, 0), var(--glass-bg) 30%);
            backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); border-top: 1px solid var(--glass-border);
        }
        #workspace.mobile-studio .dock-inner { max-width: 732px; margin: 0 auto; display: flex; align-items: center; gap: 12px; }
        #workspace.mobile-studio .dock-note { display: flex; flex-direction: column; gap: 1px; min-width: 82px; }
        #workspace.mobile-studio .dock-note strong { font-size: 11px; line-height: 1.4; }
        #workspace.mobile-studio .dock-note small { font-size: 9px; color: var(--muted); line-height: 1.4; }
        #workspace.mobile-studio .generate-button {
            flex: 1; min-height: 56px; border-radius: 18px; padding: 14px 18px; font-size: 16px; font-weight: 800;
            letter-spacing: -.01em; background: linear-gradient(135deg, var(--brand), var(--brand-strong));
            box-shadow: 0 14px 28px hsla(var(--brand-h), var(--brand-s), var(--brand-l), .32);
        }
        #workspace.mobile-studio .generate-button:hover { transform: translateY(-1px); }
        #workspace.mobile-studio .generate-button:disabled { opacity: .78; cursor: wait; transform: none; }
        #workspace.mobile-studio .generate-button .rocket { font-size: 18px; }
        #workspace.mobile-studio .modal { position: fixed; inset: 0; z-index: 220; display: flex; align-items: center; justify-content: center; padding: 20px; direction: rtl; }
        #workspace.mobile-studio .modal-backdrop { position: absolute; inset: 0; background: rgba(2, 6, 23, .58); backdrop-filter: blur(7px); -webkit-backdrop-filter: blur(7px); }
        #workspace.mobile-studio .modal-card {
            position: relative; width: min(100%, 370px); padding: 24px 20px 20px; border-radius: 26px; background: var(--surface);
            border: 1px solid var(--line); box-shadow: 0 30px 80px rgba(0, 0, 0, .28); text-align: center; animation: studio-pop .2s ease-out;
        }
        #workspace.mobile-studio .modal-icon {
            width: 54px; height: 54px; margin: 0 auto 13px; border-radius: 18px; display: grid; place-items: center;
            background: rgba(239, 68, 68, .11); color: var(--error); font-size: 25px; font-weight: 800;
        }
        #workspace.mobile-studio .modal-card h2 { margin: 0 0 6px; font-size: 18px; }
        #workspace.mobile-studio .modal-card p { margin: 0 auto 18px; max-width: 30ch; color: var(--muted); font-size: 12px; line-height: 1.8; }
        #workspace.mobile-studio .modal-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
        #workspace.mobile-studio .modal-actions button { min-height: 46px; font-size: 12px; font-weight: 800; }
        #workspace.mobile-studio .modal-actions .retry { background: var(--brand); color: #fff; }
        #workspace.mobile-studio .modal-actions .close { background: var(--surface-soft); color: var(--ink); border: 1px solid var(--line); box-shadow: none; }
        body.studio-modal-open { overflow: hidden; }
        @keyframes studio-pop { from { opacity: 0; transform: translateY(12px) scale(.98); } to { opacity: 1; transform: translateY(0) scale(1); } }
        @media (max-width: 640px) {
            #workspace.mobile-studio { padding: 0 10px; margin-top: 16px; }
            #workspace.mobile-studio .studio-card { padding: 15px; border-radius: 23px; }
            #workspace.mobile-studio .studio-appbar { align-items: flex-start; }
            #workspace.mobile-studio .studio-ready { margin-top: 3px; }
            #workspace.mobile-studio .grid-2 { grid-template-columns: 1fr; }
            #workspace.mobile-studio .grid-2 .full { grid-column: auto; }
            #workspace.mobile-studio .idea-editor textarea { min-height: 260px; }
            #workspace.mobile-studio .dock-note { display: none; }
            #workspace.mobile-studio .generate-button { width: 100%; }
        }
        @media (max-width: 390px) {
            #workspace.mobile-studio .studio-ready { display: none; }
            #workspace.mobile-studio .section-heading h2 { font-size: 16px; }
        }
    </style>

    <section id="workspace" class="mobile-studio" dir="rtl" lang="ar">
        <div class="studio-shell">
            <header class="studio-appbar">
                <div class="studio-brand">
                    <div class="studio-mark" aria-hidden="true">✦</div>
                    <div>
                        <span class="studio-kicker">استوديو الإنتاج</span>
                        <h1 class="studio-title">إنشاء فيديو جديد</h1>
                        <p class="studio-subtitle">حوّل فكرتك إلى قصة متحركة، ثم اترك الباقي للاستوديو.</p>
                    </div>
                </div>
                <span class="studio-ready"><span class="studio-ready-dot"></span> جاهز للإنتاج</span>
            </header>

            <form id="generate-form" class="studio-shell" novalidate>
                <section class="studio-card" aria-labelledby="idea-heading">
                    <div class="section-heading">
                        <div class="section-heading-copy">
                            <span class="step-number">1</span>
                            <div>
                                <h2 id="idea-heading">فكرتك</h2>
                                <p>ابدأ بجملة واحدة، ويمكنك توسيعها كما تشاء.</p>
                            </div>
                        </div>
                        <span class="required-pill">مطلوب</span>
                    </div>

                    <div class="field">
                        <label for="title">عنوان الفيديو <span class="required-mark">*</span></label>
                        <input id="title" value="${escapeHtml(defaultTitle)}" placeholder="مثال: رحلة الروبوت الصغير إلى المدينة" maxlength="${MAX_TITLE_LENGTH}" required>
                        <p class="input-help">عنوان قصير وواضح، يظهر في صفحة النتيجة ويُستخدم لاسم الملف.</p>
                    </div>

                    <div class="field">
                        <label for="script">القصة أو الفكرة <span class="required-mark">*</span></label>
                        <div class="idea-editor">
                            <textarea id="script" placeholder="اكتب فكرتك هنا...&#10;&#10;مثال:&#10;[Visual: مدينة عربية في الصباح]&#10;يبدأ الروبوت الصغير يومه بحثًا عن صديق.&#10;&#10;[Visual: حديقة مليئة بالأطفال]&#10;تتغير رحلته عندما يلتقي بطفلة تحب الرسم." required>${escapeHtml(defaultScript)}</textarea>
                            <div class="editor-bar">
                                <div id="script-metrics" class="script-metrics" aria-live="polite">
                                    <span class="helper-badge">0 كلمة</span>
                                    <span class="metric-dot">·</span>
                                    <span class="helper-badge">~0 مشهد</span>
                                    <span class="metric-dot">·</span>
                                    <span class="helper-badge">~0 ثانية</span>
                                </div>
                                <span class="editor-caption">تحرير مباشر</span>
                            </div>
                        </div>
                    </div>

                    <div class="input-guide" role="note">
                        <div class="input-guide-icon" aria-hidden="true">💡</div>
                        <div>
                            <strong>كيف تكتب قصة جاهزة للإنتاج؟</strong>
                            <p>اكتب 3–5 جمل قصيرة، واجعل كل سطر مشهدًا جديدًا. أضف وصفًا بصريًا بصيغة <code>[Visual: ...]</code> إذا أردت توجيه الصور، ويمكنك ترك الاستوديو يختار المشاهد تلقائيًا.</p>
                        </div>
                    </div>

                    <div class="quick-actions" aria-label="اختصارات كتابة القصة">
                        <button type="button" id="fill-sample" class="chip-button">استخدم مثالًا</button>
                        <button type="button" id="fill-hello" class="chip-button">قصة قصيرة</button>
                        <button type="button" id="add-media-btn" class="chip-button">إضافة صورة أو فيديو</button>
                    </div>
                </section>

                <div class="options-stack" aria-label="خيارات الفيديو">
                    <details class="option-sheet" id="voice-sheet">
                        <summary>
                            <span class="option-icon" aria-hidden="true">🎙️</span>
                            <span class="option-copy">
                                <strong>الصوت والسرد</strong>
                                <small id="voice-summary">صوت تلقائي · لغة تلقائية</small>
                            </span>
                            <span class="option-chevron" aria-hidden="true">⌄</span>
                        </summary>
                        <div class="option-body">
                            <div class="field">
                                <label for="narratorMode">طريقة السرد</label>
                                <select id="narratorMode">
                                    <option value="ai">صوت الذكاء الاصطناعي</option>
                                    <option value="personal">تسجيلي الشخصي</option>
                                </select>
                                <p class="field-help">اختر صوتًا مناسبًا لجمهورك، أو استخدم تسجيلك الخاص.</p>
                            </div>

                            <div id="ai-voice-settings" class="grid-2">
                                <div class="field">
                                    <label for="language">اللغة</label>
                                    <select id="language">
                                        <option value="">اكتشاف تلقائي</option>
                                        ${languageOptions}
                                    </select>
                                </div>
                                <div class="field">
                                    <label for="voice">الصوت</label>
                                    <select id="voice">
                                        <option value="">اختر صوتًا</option>
                                    </select>
                                </div>
                                <p id="voice-hint" class="field-help full">سيتم عرض الأصوات المتاحة بعد تحميل القائمة.</p>
                            </div>

                            <div id="personal-audio-settings" class="field" hidden>
                                <label for="personalAudio">ملف التسجيل <span class="required-mark">*</span></label>
                                <div class="grid-2">
                                    <select id="personalAudio">
                                        ${voiceOptions}
                                    </select>
                                    <button type="button" id="browse-personal-audio-btn" class="chip-button">استعراض الملفات</button>
                                </div>
                                <p class="field-help">اختر ملفًا صوتيًا بطول قريب من مدة القصة. الصيغ المدعومة: MP3 وWAV وM4A.</p>
                            </div>
                        </div>
                    </details>

                    <details class="option-sheet" id="style-sheet">
                        <summary>
                            <span class="option-icon" aria-hidden="true">🎨</span>
                            <span class="option-copy">
                                <strong>الستايل والتنسيق</strong>
                                <small id="style-summary">عمودي 9:16 · مع ترجمة</small>
                            </span>
                            <span class="option-chevron" aria-hidden="true">⌄</span>
                        </summary>
                        <div class="option-body">
                            <div class="grid-2">
                                <div class="field">
                                    <label for="orientation">اتجاه الفيديو</label>
                                    <select id="orientation">
                                        <option value="portrait">عمودي 9:16</option>
                                        <option value="landscape">أفقي 16:9</option>
                                    </select>
                                    <p class="field-help">مناسب لـTikTok وReels وShorts.</p>
                                </div>
                                <div class="field">
                                    <label for="backgroundMusic">الموسيقى</label>
                                    <div class="grid-2">
                                        <select id="backgroundMusic">
                                            ${musicOptions}
                                        </select>
                                        <button type="button" id="browse-music-btn" class="chip-button">استعراض</button>
                                    </div>
                                    <p class="field-help">اختيارية، ويمكن تركها فارغة.</p>
                                </div>
                            </div>

                            <div class="toggle-row">
                                <span><strong>إظهار الترجمة على الفيديو</strong></span>
                                <input id="showText" type="checkbox" checked aria-label="إظهار الترجمة على الفيديو">
                            </div>

                            <div id="subtitle-config" class="subtle-box">
                                <div class="subtle-box-title">
                                    <span>تنسيق الترجمة</span>
                                    <span class="field-help">اختياري</span>
                                </div>
                                <div class="grid-2">
                                    <div class="field">
                                        <label for="subtitle-animation">الحركة</label>
                                        <select id="subtitle-animation">
                                            <option value="fade">تلاشي</option>
                                            <option value="slide">انزلاق لأعلى</option>
                                            <option value="zoom">تكبير</option>
                                            <option value="typewriter">كتابة تدريجية</option>
                                            <option value="pop">ظهور مرن</option>
                                        </select>
                                    </div>
                                    <div class="field">
                                        <label for="subtitle-position">الموضع</label>
                                        <select id="subtitle-position">
                                            <option value="bottom">أسفل الشاشة</option>
                                            <option value="center">منتصف الشاشة</option>
                                            <option value="top">أعلى الشاشة</option>
                                        </select>
                                    </div>
                                    <div class="field">
                                        <label for="subtitle-color">اللون</label>
                                        <input id="subtitle-color" type="color" value="#ffffff">
                                    </div>
                                    <div class="field">
                                        <label for="subtitle-fontSize">حجم الخط</label>
                                        <input id="subtitle-fontSize" type="number" value="52" min="10" max="120">
                                    </div>
                                    <div class="field">
                                        <label for="subtitle-background">الخلفية</label>
                                        <select id="subtitle-background">
                                            <option value="none">بدون</option>
                                            <option value="box">صندوق داكن</option>
                                            <option value="glass">زجاجي</option>
                                        </select>
                                    </div>
                                    <div class="field">
                                        <label class="toggle-row" for="subtitle-glow">
                                            <span>توهج النص</span>
                                            <input id="subtitle-glow" type="checkbox">
                                        </label>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </details>

                    <details class="option-sheet" id="advanced-sheet">
                        <summary>
                            <span class="option-icon" aria-hidden="true">⚙️</span>
                            <span class="option-copy">
                                <strong>خيارات متقدمة</strong>
                                <small>المشروع، الشخصية، المكتبة، والمونتاج</small>
                            </span>
                            <span class="option-chevron" aria-hidden="true">⌄</span>
                        </summary>
                        <div class="option-body">
                            <div class="grid-2">
                                <div class="field">
                                    <label for="projectId">المشروع</label>
                                    <select id="projectId"><option value="">بدون مشروع</option></select>
                                </div>
                                <div class="field">
                                    <label for="templateId">القالب</label>
                                    <select id="templateId"><option value="">بدون قالب</option></select>
                                </div>
                                <div class="field">
                                    <label for="characterId">الشخصية</label>
                                    <select id="characterId"><option value="">بدون شخصية</option></select>
                                </div>
                                <div class="field">
                                    <label for="channelId">قناة النشر</label>
                                    <select id="channelId"><option value="">بدون قناة</option></select>
                                </div>
                            </div>
                            <p id="catalog-status" class="field-help" role="status">جارٍ تحميل ملفات المشروع...</p>

                            <div class="field">
                                <label for="defaultVideo">الفيديو الاحتياطي</label>
                                <input id="defaultVideo" value="${escapeHtml(DEFAULT_FALLBACK_VIDEO)}" placeholder="default.mp4">
                                <p class="field-help">يُستخدم إذا لم يتوفر مشهد مناسب من مصادر الوسائط.</p>
                            </div>

                            <label class="toggle-row" for="enableReview">
                                <span><strong>فتح محرر المونتاج قبل التصدير</strong><br><small class="field-help">راجع المشاهد وعدّل ترتيبها قبل الرندر النهائي.</small></span>
                                <input id="enableReview" type="checkbox">
                            </label>

                            <div class="subtle-box media-gallery">
                                <div class="subtle-box-title">
                                    <span>مكتبة الوسائط المحلية</span>
                                    <button type="button" id="add-media-btn" class="chip-button">+ إضافة</button>
                                </div>
                                <p class="field-help">أضف صورًا أو فيديوهات، ثم اضغط على الوسم لإدخاله في القصة.</p>
                                <div id="asset-gallery" class="asset-gallery"></div>
                            </div>
                        </div>
                    </details>

                    <details class="option-sheet" id="ai-sheet">
                        <summary>
                            <span class="option-icon" aria-hidden="true">✨</span>
                            <span class="option-copy">
                                <strong>مساعدة الذكاء الاصطناعي</strong>
                                <small>أنشئ مسودة سريعة من فكرة قصيرة</small>
                            </span>
                            <span class="option-chevron" aria-hidden="true">⌄</span>
                        </summary>
                        <div class="option-body">
                            <div class="field">
                                <label for="ai-prompt">فكرة مختصرة للذكاء الاصطناعي</label>
                                <input id="ai-prompt" placeholder="مثال: قصة كرتونية عن قط يبحث عن صديق في المدينة">
                                <p class="field-help">ستحل المسودة محل العنوان والنص الحاليين بعد إنشائها. يمكنك تعديلها قبل التوليد.</p>
                            </div>
                            <button type="button" id="generate-ai" class="chip-button" style="justify-self:start">أنشئ مسودة</button>
                            <div id="form-status" class="inline-status" role="status" hidden></div>
                        </div>
                    </details>

                    <details class="option-sheet" id="provider-sheet">
                        <summary>
                            <span class="option-icon" aria-hidden="true">🔌</span>
                            <span class="option-copy">
                                <strong>مزود الذكاء والمفتاح</strong>
                                <small id="provider-summary">جارٍ تحميل المزودين...</small>
                            </span>
                            <span class="option-chevron" aria-hidden="true">⌄</span>
                        </summary>
                        <div class="option-body">
                            <div class="field">
                                <label for="ai-provider-select">المزود المستخدم</label>
                                <select id="ai-provider-select"><option value="">جارٍ التحميل...</option></select>
                                <p class="field-help">يُعيّن الاختيار كمزود افتراضي لمسارات الذكاء الاصطناعي.</p>
                            </div>
                            <div id="ai-provider-form" class="subtle-box">
                                <div class="subtle-box-title"><span>إضافة أو تحديث مزود</span><span class="field-help">المفتاح لا يظهر بعد الحفظ</span></div>
                                <div class="field">
                                    <label for="ai-provider-name">اسم المزود</label>
                                    <input id="ai-provider-name" placeholder="Free LLM / Ollama" required>
                                </div>
                                <div class="grid-2">
                                    <div class="field">
                                        <label for="ai-provider-kind">النوع</label>
                                        <select id="ai-provider-kind">
                                            <option value="ollama">Ollama</option>
                                            <option value="openai-compatible">OpenAI-compatible / Free LLM</option>
                                            <option value="gemini">Google Gemini</option>
                                            <option value="openrouter">OpenRouter</option>
                                        </select>
                                    </div>
                                    <div class="field">
                                        <label for="ai-provider-model">النموذج</label>
                                        <input id="ai-provider-model" value="qwen2.5:0.5b" required>
                                    </div>
                                    <div class="field full">
                                        <label for="ai-provider-url">عنوان API</label>
                                        <input id="ai-provider-url" value="http://127.0.0.1:11434" type="url" required>
                                    </div>
                                    <div class="field full">
                                        <label for="ai-provider-key">مفتاح API اختياري</label>
                                        <input id="ai-provider-key" type="password" autocomplete="new-password" placeholder="لا يُحفظ في المتصفح">
                                    </div>
                                </div>
                                <button type="button" id="ai-provider-save" class="chip-button">حفظ وتعيين كمزود افتراضي</button>
                            </div>
                            <div id="ai-provider-status" class="inline-status" role="status"></div>
                        </div>
                    </details>

                    <details class="option-sheet" id="services-sheet">
                        <summary>
                            <span class="option-icon" aria-hidden="true">🔐</span>
                            <span class="option-copy">
                                <strong>خدمات الإنتاج والمفاتيح</strong>
                                <small id="services-summary">ElevenLabs والوسائط والذكاء الاصطناعي</small>
                            </span>
                            <span class="option-chevron" aria-hidden="true">⌄</span>
                        </summary>
                        <div class="option-body">
                            <div class="subtle-box">
                                <div class="subtle-box-title"><span>ElevenLabs</span><span id="eleven-status" class="field-help">جارٍ التحقق...</span></div>
                                <div class="field">
                                    <label for="eleven-api-key">مفتاح ElevenLabs</label>
                                    <input id="eleven-api-key" type="password" autocomplete="new-password" placeholder="لا يتم عرضه بعد الحفظ">
                                </div>
                                <div class="quick-actions">
                                    <button type="button" id="eleven-save" class="chip-button">حفظ مشفّر</button>
                                    <button type="button" id="eleven-test" class="chip-button">اختبار الاتصال</button>
                                    <button type="button" id="eleven-remove" class="chip-button">حذف</button>
                                </div>
                            </div>
                            <div class="subtle-box">
                                <div class="subtle-box-title"><span>مصادر الوسائط ومساعد النص</span><span class="field-help">تُحفظ في إعدادات الخادم</span></div>
                                <div class="field">
                                    <label for="service-pexels">Pexels API Key</label>
                                    <input id="service-pexels" type="password" autocomplete="new-password" placeholder="اختياري للبحث عن الفيديوهات">
                                </div>
                                <div class="field">
                                    <label for="service-pixabay">Pixabay API Key</label>
                                    <input id="service-pixabay" type="password" autocomplete="new-password" placeholder="اختياري كمصدر احتياطي">
                                </div>
                                <div class="field">
                                    <label for="service-gemini">Gemini API Key</label>
                                    <input id="service-gemini" type="password" autocomplete="new-password" placeholder="اختياري لمساعد النص">
                                </div>
                                <button type="button" id="services-save" class="chip-button">حفظ مفاتيح الخدمات</button>
                            </div>
                            <div id="services-status" class="inline-status" role="status"></div>
                        </div>
                    </details>
                </div>

                <div class="generate-dock" id="generate-dock">
                    <div class="dock-inner">
                        <div class="dock-note">
                            <strong>جاهز للتوليد</strong>
                            <small>قد يستغرق عدة دقائق</small>
                        </div>
                        <button type="submit" id="generate-start-btn" class="generate-button">
                            <span id="generate-btn-label">توليد الفيديو</span>
                            <span class="rocket" aria-hidden="true">🚀</span>
                        </button>
                    </div>
                </div>
            </form>
        </div>

        <div id="generate-error-modal" class="modal" hidden aria-hidden="true">
            <div class="modal-backdrop" data-close-error></div>
            <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="generate-error-title">
                <div class="modal-icon" aria-hidden="true">!</div>
                <h2 id="generate-error-title">تعذّر توليد الفيديو</h2>
                <p id="generate-error-message">حدث خطأ غير متوقع. حاول مرة أخرى، وإذا تكرر الخطأ تحقق من إعدادات الخادم.</p>
                <div class="modal-actions">
                    <button type="button" id="generate-retry-btn" class="retry">إعادة المحاولة</button>
                    <button type="button" id="generate-error-close" class="close">إغلاق</button>
                </div>
            </div>
        </div>
    </section>`;
}
