import { escapeHtml } from '../../layout.view';

/**
 * Build screen: title, script, saved preset, generate, progress, preview.
 * Audio/character/provider/library controls live in /settings and are only
 * surfaced here as shortcuts — never duplicated as form fields.
 */
export function workspaceSection(
    defaultTitle: string,
    defaultScript: string,
    _musicOptions = '',
    _voiceOptions = '',
    _languageOptions = '',
): string {
    return `
    <style>
        #workspace.mobile-studio {
            direction: rtl; text-align: right; max-width: 760px; margin: 24px auto 120px; padding: 0 14px;
            color: var(--ink); font-family: 'Cairo', 'Inter', system-ui, sans-serif;
        }
        #workspace.mobile-studio .studio-shell { display: grid; gap: 16px; }
        #workspace.mobile-studio .studio-appbar { display: flex; align-items: center; justify-content: space-between; gap: 14px; }
        #workspace.mobile-studio .studio-brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
        #workspace.mobile-studio .studio-mark {
            width: 48px; height: 48px; border-radius: 16px; display: grid; place-items: center; flex: 0 0 auto;
            color: #fff; font-size: 22px; background: linear-gradient(145deg, var(--brand), #f09a62);
        }
        #workspace.mobile-studio .studio-kicker { display: block; font-size: 11px; font-weight: 800; color: var(--brand); }
        #workspace.mobile-studio .studio-title { margin: 2px 0 0; font-size: clamp(1.4rem, 5.6vw, 1.9rem); line-height: 1.25; }
        #workspace.mobile-studio .studio-subtitle { margin: 4px 0 0; font-size: 12px; color: var(--muted); }
        #workspace.mobile-studio .studio-card {
            background: var(--surface); border: 1px solid var(--line); border-radius: 24px; padding: 18px;
            box-shadow: 0 18px 55px rgba(15, 23, 42, .08); display: grid; gap: 14px;
        }
        #workspace.mobile-studio .section-heading { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
        #workspace.mobile-studio .section-heading h2 { margin: 0; font-size: 16px; display: flex; align-items: center; gap: 8px; }
        #workspace.mobile-studio .step-number {
            width: 28px; height: 28px; border-radius: 9px; display: grid; place-items: center; background: var(--brand); color: #fff; font-size: 12px; font-weight: 800;
        }
        #workspace.mobile-studio .field { display: grid; gap: 6px; }
        #workspace.mobile-studio label { font-size: 12px; font-weight: 800; }
        #workspace.mobile-studio input, #workspace.mobile-studio textarea, #workspace.mobile-studio select {
            width: 100%; min-height: 46px; padding: 12px 14px; border-radius: 14px; border: 1px solid var(--line);
            background: var(--surface-soft); color: var(--ink); font-size: 14px;
        }
        #workspace.mobile-studio textarea { min-height: 240px; line-height: 1.85; resize: vertical; }
        #workspace.mobile-studio input:focus, #workspace.mobile-studio textarea:focus, #workspace.mobile-studio select:focus {
            outline: none; border-color: var(--brand); box-shadow: 0 0 0 4px var(--brand-soft); background: var(--surface);
        }
        #workspace.mobile-studio .editor-bar {
            display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; color: var(--muted);
            padding: 6px 2px 0; flex-wrap: wrap;
        }
        #workspace.mobile-studio .script-metrics { display: flex; gap: 6px; flex-wrap: wrap; }
        #workspace.mobile-studio .quick-actions { display: flex; flex-wrap: wrap; gap: 7px; }
        #workspace.mobile-studio .chip-button {
            padding: 7px 11px; border-radius: 999px; border: 1px solid var(--line); background: var(--surface-soft);
            color: var(--ink); font-size: 11px; font-weight: 700; box-shadow: none; width: auto;
        }
        #workspace.mobile-studio .build-summary { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
        #workspace.mobile-studio .summary-chip {
            border: 1px solid var(--line); border-radius: 14px; padding: 9px 11px; background: var(--surface-soft); font-size: 11px; display: grid; gap: 2px;
        }
        #workspace.mobile-studio .summary-chip strong { font-size: 12px; }
        #workspace.mobile-studio .summary-chip a { color: var(--brand); text-decoration: none; font-size: 10px; }
        #workspace.mobile-studio .settings-links { display: flex; flex-wrap: wrap; gap: 8px; }
        #workspace.mobile-studio .settings-links a {
            flex: 1; min-width: 140px; text-align: center; padding: 10px 12px; border-radius: 13px; border: 1px solid var(--line);
            background: var(--surface); color: var(--ink); text-decoration: none; font-size: 12px; font-weight: 700;
        }
        #workspace.mobile-studio .inline-status { padding: 10px 12px; border-radius: 12px; background: var(--surface-soft); border: 1px solid var(--line); font-size: 11px; }
        #workspace.mobile-studio .inline-status.success { background: var(--success-soft); border-color: var(--success); color: var(--success); }
        #workspace.mobile-studio .generate-dock {
            position: fixed; left: 0; right: 0; bottom: 0; z-index: 140; padding: 10px 14px calc(10px + env(safe-area-inset-bottom));
            background: linear-gradient(180deg, rgba(4, 7, 17, 0), var(--glass-bg) 30%); backdrop-filter: blur(18px);
            border-top: 1px solid var(--glass-border);
        }
        #workspace.mobile-studio .dock-inner { max-width: 732px; margin: 0 auto; display: flex; align-items: center; gap: 12px; }
        #workspace.mobile-studio .dock-note { display: flex; flex-direction: column; min-width: 92px; }
        #workspace.mobile-studio .dock-note strong { font-size: 11px; }
        #workspace.mobile-studio .dock-note small { font-size: 9px; color: var(--muted); }
        #workspace.mobile-studio .generate-button {
            flex: 1; min-height: 54px; border-radius: 17px; padding: 14px 18px; font-size: 16px; font-weight: 800;
            background: linear-gradient(135deg, var(--brand), var(--brand-strong)); box-shadow: 0 14px 28px hsla(var(--brand-h), var(--brand-s), var(--brand-l), .32);
        }
        #workspace.mobile-studio .generate-button:disabled { opacity: .78; cursor: wait; }
        #workspace.mobile-studio .modal { position: fixed; inset: 0; z-index: 220; display: flex; align-items: center; justify-content: center; padding: 20px; }
        #workspace.mobile-studio .modal-backdrop { position: absolute; inset: 0; background: rgba(2, 6, 23, .58); }
        #workspace.mobile-studio .modal-card {
            position: relative; width: min(100%, 370px); padding: 22px; border-radius: 22px; background: var(--surface);
            border: 1px solid var(--line); text-align: center; display: grid; gap: 10px;
        }
        #workspace.mobile-studio .modal-actions { display: flex; gap: 8px; justify-content: center; }
        #workspace.mobile-studio [hidden] { display: none !important; }
    </style>

    <section id="workspace" class="mobile-studio" dir="rtl" lang="ar">
        <div class="studio-shell">
            <header class="studio-appbar">
                <div class="studio-brand">
                    <div class="studio-mark" aria-hidden="true">🎬</div>
                    <div>
                        <span class="studio-kicker">VIDEOAI STUDIO</span>
                        <h1 class="studio-title">أنشئ الفيديو</h1>
                        <p class="studio-subtitle">اكتب الفكرة، اختر إعدادًا محفوظًا، ثم ولّد. كل التخصيصات في مركز الإعدادات.</p>
                    </div>
                </div>
            </header>

            <form id="generate-form" class="studio-card">
                <div class="field">
                    <label for="title">عنوان الفيديو</label>
                    <input id="title" name="title" maxlength="80" value="${escapeHtml(defaultTitle)}" placeholder="عنوان قصير وجذاب">
                </div>

                <div class="field">
                    <label for="script">السيناريو</label>
                    <textarea id="script" name="script" placeholder="اكتب القصة هنا. يمكنك استخدام [Visual: وصف المشهد] قبل كل مقطع.">${escapeHtml(defaultScript)}</textarea>
                    <div class="editor-bar">
                        <div id="script-metrics" class="script-metrics"></div>
                        <span>استخدم [Visual: ...] لتوجيه المشاهد</span>
                    </div>
                </div>

                <div class="quick-actions">
                    <button type="button" id="fill-sample" class="chip-button">استخدم مثالًا</button>
                    <button type="button" id="fill-hello" class="chip-button">قصة قصيرة</button>
                </div>

                <div class="field">
                    <label for="presetId">إعداد محفوظ (اختياري)</label>
                    <select id="presetId"><option value="">إعدادات الاستوديو الافتراضية</option></select>
                    <div class="editor-bar"><span>الملفات الشخصية تُدار من <a href="/settings#presets">مركز الإعدادات</a>.</span></div>
                </div>

                <div class="build-summary" id="build-summary" aria-live="polite">
                    <div class="summary-chip"><span>الإنتاج</span><strong id="summary-production">جارٍ التحميل...</strong><a href="/settings#production">تعديل</a></div>
                    <div class="summary-chip"><span>الصوت</span><strong id="summary-audio">جارٍ التحميل...</strong><a href="/settings#audio">تعديل</a></div>
                    <div class="summary-chip"><span>الشخصية والقناة</span><strong id="summary-identity">جارٍ التحميل...</strong><a href="/settings#identity">تعديل</a></div>
                    <div class="summary-chip"><span>الذكاء الاصطناعي</span><strong id="summary-ai">حسب سياسة التناوب</strong><a href="/ai-providers">إدارة</a></div>
                </div>

                <div class="settings-links" aria-label="اختصارات الإعدادات">
                    <a href="/settings#audio">الصوت والتعليق</a>
                    <a href="/settings#identity">الشخصيات والهوية</a>
                    <a href="/settings#media">مكتبة الوسائط</a>
                    <a href="/settings#gateways">بوابات AI</a>
                </div>

                <div id="form-status" class="inline-status" role="status" hidden></div>
            </form>

            <div class="generate-dock">
                <div class="dock-inner">
                    <div class="dock-note">
                        <strong>جاهز للتوليد</strong>
                        <small>قد يستغرق عدة دقائق</small>
                    </div>
                    <button type="submit" form="generate-form" id="generate-start-btn" class="generate-button">
                        <span id="generate-btn-label">توليد الفيديو</span> 🚀
                    </button>
                </div>
            </div>
        </div>

        <div id="generate-error-modal" class="modal" hidden aria-hidden="true">
            <div class="modal-backdrop" data-close-error></div>
            <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="generate-error-title">
                <h2 id="generate-error-title">تعذّر توليد الفيديو</h2>
                <p id="generate-error-message">حدث خطأ غير متوقع. حاول مرة أخرى.</p>
                <div class="modal-actions">
                    <button type="button" id="generate-retry-btn">إعادة المحاولة</button>
                    <button type="button" id="generate-error-close" class="secondary">إغلاق</button>
                </div>
            </div>
        </div>
    </section>`;
}
