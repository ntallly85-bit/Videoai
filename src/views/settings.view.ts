import type { Request } from 'express';
import { escapeHtml, layout } from './layout.view.js';
import { PROJECT_NAME } from '../constants/config.js';
import { settingsService } from '../services/settings.service.js';
import { providerManagerMarkup, providerManagerScript, providerManagerStyles } from './components/ai-provider-manager.js';
import type { StudioSettings } from '../infrastructure/persistence/studio-settings-repository.js';

function esc(value: unknown): string {
    return escapeHtml(String(value ?? ''));
}

function textField(label: string, path: string, value: unknown, type = 'text', extra = ''): string {
    return `<label>${esc(label)}<input type="${type}" data-path="${esc(path)}" value="${esc(value)}" ${extra}></label>`;
}

function numberField(label: string, path: string, value: unknown, min: number, max: number, step = '1'): string {
    return `<label>${esc(label)}<input type="number" data-path="${esc(path)}" value="${esc(value)}" min="${min}" max="${max}" step="${step}"></label>`;
}

function toggleField(label: string, path: string, checked: boolean): string {
    return `<label class="toggle-line"><input type="checkbox" data-path="${esc(path)}" ${checked ? 'checked' : ''}> ${esc(label)}</label>`;
}

function selectField(label: string, path: string, value: unknown, options: Array<[string, string]>): string {
    return `<label>${esc(label)}<select data-path="${esc(path)}">${options
        .map(([optionValue, optionLabel]) => `<option value="${esc(optionValue)}" ${String(value) === optionValue ? 'selected' : ''}>${esc(optionLabel)}</option>`)
        .join('')}</select></label>`;
}

function sectionHeader(title: string, description: string, saveKey: string): string {
    return `<div class="section-head"><div><h2>${esc(title)}</h2><p class="muted">${esc(description)}</p></div>
        <div class="section-actions"><button type="button" data-save-section="${saveKey}">حفظ القسم</button><span class="save-status" data-status-for="${saveKey}"></span></div></div>`;
}

export function settingsPage(req: Request, nonce?: string): string {
    const settings: StudioSettings = settingsService.getStudio();

    const production = settings.production;
    const identity = settings.identity;
    const audio = settings.audio;
    const media = settings.media;
    const assistant = settings.assistant;
    const services = settings.services;
    const preview = settings.preview;

    const body = `<main class="settings-page" dir="rtl">
        <style>
            ${providerManagerStyles}
            .settings-page { max-width: 1180px; margin: 0 auto; padding: 26px 16px 60px; display: grid; gap: 16px; }
            .settings-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
            .settings-tabs { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
            .settings-tabs a { white-space: nowrap; padding: 8px 13px; border-radius: 999px; border: 1px solid var(--line); font-size: 13px; font-weight: 700; color: var(--ink); text-decoration: none; background: var(--surface); }
            .settings-tabs a.active { background: var(--brand); border-color: var(--brand); color: #fff; }
            .settings-panel[hidden] { display: none; }
            .settings-panel { display: grid; gap: 14px; }
            .settings-card { background: var(--surface); border: 1px solid var(--line); border-radius: 20px; padding: 18px; display: grid; gap: 14px; }
            .section-head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; flex-wrap: wrap; }
            .section-head h2 { margin: 0 0 3px; font-size: 18px; }
            .section-head p { margin: 0; font-size: 12px; }
            .section-actions { display: flex; gap: 10px; align-items: center; }
            .save-status { font-size: 12px; color: var(--muted); }
            .grid-fields { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); }
            .grid-fields label { display: grid; gap: 5px; font-size: 12px; font-weight: 700; }
            .grid-fields input, .grid-fields select, .grid-fields textarea, .stack-fields input, .stack-fields select, .stack-fields textarea {
                padding: 9px 10px; border-radius: 11px; border: 1px solid var(--line); background: var(--surface-soft); color: var(--ink); font-size: 13px; width: 100%;
            }
            .stack-fields { display: grid; gap: 10px; }
            .stack-fields label { display: grid; gap: 5px; font-size: 12px; font-weight: 700; }
            .toggle-line { display: flex; align-items: center; gap: 7px; font-size: 13px; font-weight: 600; }
            .toggle-line input { width: auto; }
            .inline-list { display: flex; gap: 14px; flex-wrap: wrap; }
            .mini-table { width: 100%; border-collapse: collapse; font-size: 12px; }
            .mini-table th, .mini-table td { padding: 6px; border-bottom: 1px solid var(--line); text-align: right; }
            .mini-table button { padding: 4px 9px; font-size: 11px; border-radius: 8px; }
            .chips { display: flex; gap: 8px; flex-wrap: wrap; }
            .chip { padding: 5px 10px; border-radius: 999px; background: var(--surface-soft); border: 1px solid var(--line); font-size: 12px; }
            .sub-card { border: 1px dashed var(--line-strong); border-radius: 14px; padding: 12px; display: grid; gap: 10px; }
            .sub-card h3 { margin: 0; font-size: 14px; }
            .crud-form { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); align-items: end; }
            .crud-form label { display: grid; gap: 4px; font-size: 12px; font-weight: 700; }
            .crud-form input, .crud-form select, .crud-form textarea { padding: 8px; border-radius: 9px; border: 1px solid var(--line); background: var(--surface-soft); color: var(--ink); width: 100%; }
            .note { font-size: 12px; background: var(--brand-soft); border: 1px solid var(--line); border-radius: 12px; padding: 9px 11px; }
            .ok { color: var(--success); } .bad { color: var(--error); }
            .wide { grid-column: 1/-1; }
            pre.preview-json { background: var(--surface-soft); border: 1px solid var(--line); border-radius: 10px; padding: 10px; font-size: 11px; max-height: 220px; overflow: auto; white-space: pre-wrap; }
        </style>

        <div class="settings-top">
            <div>
                <p style="margin:0"><a href="/dashboard">← لوحة التحكم</a> · <a href="/">استوديو البناء</a> · <a href="/ai-providers">مركز الذكاء الاصطناعي</a></p>
                <h1 style="margin:8px 0 4px">مركز إعدادات الاستوديو</h1>
                <p class="muted" style="margin:0">كل إعدادات الإنتاج والشخصيات والصوت والوسائط والتكاملات في مكان واحد. تُحفظ دائمًا وتُطبق على المشروعات الجديدة.</p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button type="button" id="export-settings" class="secondary">تصدير الإعدادات</button>
                <label class="button secondary" style="cursor:pointer;margin:0;display:inline-flex;align-items:center">استيراد
                    <input type="file" id="import-settings" accept="application/json" hidden>
                </label>
            </div>
        </div>

        <nav class="settings-tabs" role="tablist">
            <a href="#production" data-tab="production" class="active">الإنتاج</a>
            <a href="#identity" data-tab="identity">الشخصيات والهوية</a>
            <a href="#audio" data-tab="audio">الصوت والتعليق</a>
            <a href="#media" data-tab="media">مكتبة الوسائط</a>
            <a href="#assistant" data-tab="assistant">المساعد الذكي</a>
            <a href="#services" data-tab="services">الخدمات والتكاملات</a>
            <a href="#preview" data-tab="preview">المعاينة</a>
            <a href="#gateways" data-tab="gateways">بوابات الذكاء الاصطناعي</a>
            <a href="#presets" data-tab="presets">الملفات الشخصية والمشروعات</a>
        </nav>

        <section class="settings-panel" data-panel="production">
            <div class="settings-card" data-section="production">
                ${sectionHeader('إعدادات الإنتاج', 'الأبعاد والدقة والجودة والانتقالات والفيديو الاحتياطي والترجمة.', 'production')}
                <div class="grid-fields">
                    ${selectField('اتجاه الفيديو', 'production.orientation', production.orientation, [['portrait', 'عمودي 9:16'], ['landscape', 'أفقي 16:9']])}
                    ${selectField('دقة الإخراج', 'production.resolution', production.resolution, [['720p', '720p'], ['1080p', '1080p'], ['1440p', '1440p'], ['4k', '4K']])}
                    ${selectField('جودة التصدير', 'production.quality', production.quality, [['draft', 'مسودة'], ['standard', 'قياسية'], ['high', 'عالية']])}
                    ${selectField('انتقال المشاهد', 'production.sceneTransition', production.sceneTransition, [['none', 'بدون'], ['fade', 'تلاشي'], ['slide', 'انزلاق'], ['zoom', 'تكبير']])}
                    ${numberField('مدة المشهد (ثانية)', 'production.sceneDurationSec', production.sceneDurationSec, 1, 60)}
                    ${textField('الفيديو الاحتياطي', 'production.defaultVideo', production.defaultVideo)}
                    ${toggleField('إظهار الترجمة على الفيديو', 'production.showText', production.showText)}
                </div>
                <div class="sub-card">
                    <h3>تنسيق الترجمة</h3>
                    <div class="grid-fields">
                        ${selectField('الحركة', 'production.textConfig.animation', production.textConfig.animation, [['fade', 'تلاشي'], ['slide', 'انزلاق'], ['zoom', 'تكبير'], ['typewriter', 'كتابة تدريجية'], ['pop', 'ظهور مرن']])}
                        ${selectField('الموضع', 'production.textConfig.position', production.textConfig.position, [['top', 'أعلى'], ['center', 'وسط'], ['bottom', 'أسفل']])}
                        ${selectField('الخلفية', 'production.textConfig.background', production.textConfig.background, [['none', 'بدون'], ['box', 'صندوق'], ['glass', 'زجاجي']])}
                        ${textField('لون النص', 'production.textConfig.color', production.textConfig.color, 'color')}
                        ${numberField('حجم الخط', 'production.textConfig.fontSize', production.textConfig.fontSize, 16, 144)}
                        ${toggleField('توهج النص', 'production.textConfig.glow', production.textConfig.glow)}
                    </div>
                </div>
                <div class="sub-card">
                    <h3>القوالب</h3>
                    <form class="crud-form" data-crud="templates">
                        <label>الاسم<input name="name" required></label>
                        <label>الاتجاه<select name="orientation"><option value="portrait">عمودي</option><option value="landscape">أفقي</option></select></label>
                        <label class="wide">السيناريو<textarea name="script" rows="3" required></textarea></label>
                        <div><button type="submit">إضافة قالب</button></div>
                    </form>
                    <div id="templates-list" class="muted">جارٍ التحميل...</div>
                    <p class="note">القالب المحدد هنا يُستخدم كقيمة افتراضية عند إنشاء مشروع جديد. يمكن تجاوزه لكل مشروع.</p>
                </div>
            </div>
        </section>

        <section class="settings-panel" data-panel="identity" hidden>
            <div class="settings-card" data-section="identity">
                ${sectionHeader('الشخصيات والهوية', 'مظهر الشخصية وحركتها وصوتها وهوية القناة والعلامة المائية.', 'identity')}
                <div class="grid-fields">
                    ${textField('اسم الشخصية', 'identity.characterName', identity.characterName)}
                    ${textField('صوت الشخصية', 'identity.characterVoice', identity.characterVoice)}
                    <label>القناة النشطة للصوت<select data-path="identity.channelId" id="active-channel"><option value="">إعداد عام</option></select></label>
                    ${selectField('ستايل المظهر', 'identity.appearance.style', identity.appearance.style, [['realistic', 'واقعي'], ['cartoon', 'كرتوني'], ['anime', 'أنيمي'], ['3d', 'ثلاثي الأبعاد']])}
                    ${selectField('لوحة الألوان', 'identity.appearance.palette', identity.appearance.palette, [['warm', 'دافئة'], ['cool', 'باردة'], ['neutral', 'محايدة'], ['vivid', 'زاهية']])}
                    ${textField('الملابس', 'identity.appearance.outfit', identity.appearance.outfit)}
                    ${numberField('شدة الحركة', 'identity.motion.intensity', identity.motion.intensity, 0, 100)}
                    ${selectField('حركة الكاميرا', 'identity.motion.camera', identity.motion.camera, [['static', 'ثابتة'], ['slow-pan', 'تحريك بطيء'], ['dynamic', 'ديناميكية']])}
                    ${textField('اسم العلامة', 'identity.brandName', identity.brandName)}
                    ${textField('اللون الأساسي', 'identity.primaryColor', identity.primaryColor, 'color')}
                    ${textField('اللون الثانوي', 'identity.secondaryColor', identity.secondaryColor, 'color')}
                </div>
                <div class="sub-card">
                    <h3>العلامة المائية</h3>
                    <div class="grid-fields">
                        ${toggleField('تفعيل العلامة المائية', 'identity.watermark.enabled', identity.watermark.enabled)}
                        ${textField('نص العلامة', 'identity.watermark.text', identity.watermark.text)}
                        ${selectField('الموضع', 'identity.watermark.position', identity.watermark.position, [['top-left', 'أعلى اليسار'], ['top-right', 'أعلى اليمين'], ['bottom-left', 'أسفل اليسار'], ['bottom-right', 'أسفل اليمين']])}
                        ${numberField('الشفافية %', 'identity.watermark.opacity', identity.watermark.opacity, 0, 100)}
                    </div>
                </div>
                <div class="sub-card">
                    <h3>الشخصيات المحفوظة</h3>
                    <form class="crud-form" data-crud="characters">
                        <label>الاسم<input name="name" required></label>
                        <label>الصوت<input name="voice" placeholder="اسم الصوت"></label>
                        <label>المظهر<select name="style"><option value="realistic">واقعي</option><option value="cartoon">كرتوني</option><option value="anime">أنيمي</option><option value="3d">3D</option></select></label>
                        <label>الكاميرا<select name="camera"><option value="static">ثابتة</option><option value="slow-pan">تحريك بطيء</option><option value="dynamic">ديناميكية</option></select></label>
                        <div><button type="submit">إضافة شخصية</button></div>
                    </form>
                    <div id="characters-list" class="muted">جارٍ التحميل...</div>
                </div>
                <div class="sub-card">
                    <h3>قنوات النشر</h3>
                    <form class="crud-form" data-crud="channels">
                        <label>الاسم<input name="name" required></label>
                        <label>المنصة<select name="platform"><option value="youtube">YouTube</option><option value="tiktok">TikTok</option><option value="instagram">Instagram</option><option value="facebook">Facebook</option></select></label>
                        <label>المعرّف<input name="handle" placeholder="@channel"></label>
                        <div><button type="submit">إضافة قناة</button></div>
                    </form>
                    <div id="channels-list" class="muted">جارٍ التحميل...</div>
                </div>
            </div>
        </section>

        <section class="settings-panel" data-panel="audio" hidden>
            <div class="settings-card" data-section="audio">
                ${sectionHeader('الصوت والتعليق الصوتي', 'مزوّد الصوت واللغة والنبرة والسرعة والموسيقى والمؤثرات وملفات الصوت المحفوظة.', 'audio')}
                <div class="grid-fields">
                    ${selectField('طريقة السرد', 'audio.narratorMode', audio.narratorMode, [['ai', 'صوت الذكاء الاصطناعي'], ['personal', 'تسجيلي الشخصي']])}
                    ${selectField('مزوّد الصوت', 'audio.provider', audio.provider, [['edge-tts', 'Edge TTS (مجاني)'], ['elevenlabs', 'ElevenLabs'], ['voicebox', 'Voicebox'], ['openai-local', 'OpenAI محلي'], ['xtts', 'XTTS']])}
                    ${toggleField('استخدام ElevenLabs كمحرك الصوت الافتراضي عند توفره', 'audio.elevenLabsEnabled', audio.elevenLabsEnabled)}
                    ${toggleField('السماح بالتحويل إلى المحرك البديل عند فشل ElevenLabs', 'audio.elevenLabsFallback', audio.elevenLabsFallback)}
                    <label>اللغة<select data-path="audio.language" id="audio-language" data-current="${esc(audio.language)}"></select></label>
                    <label>الصوت العربي<select data-path="audio.voice" id="audio-voice" data-current="${esc(audio.voice)}"></select></label>
                    <label>نموذج ElevenLabs<select data-path="audio.model" id="audio-model" data-current="${esc(audio.model)}"><option value="${esc(audio.model)}">${esc(audio.model)} (محفوظ)</option></select></label>
                    ${numberField('السرعة', 'audio.speed', audio.speed, -100, 100)}
                    ${numberField('النبرة', 'audio.pitch', audio.pitch, -50, 50)}
                    ${textField('الملف الصوتي الشخصي', 'audio.personalAudio', audio.personalAudio)}
                    ${textField('الموسيقى الخلفية', 'audio.backgroundMusic', audio.backgroundMusic)}
                    ${numberField('مستوى الموسيقى (0-1)', 'audio.musicVolume', audio.musicVolume, 0, 1, '0.05')}
                    ${numberField('مستوى المؤثرات (0-1)', 'audio.sfxVolume', audio.sfxVolume, 0, 1, '0.05')}
                    ${toggleField('تفعيل المؤثرات الصوتية', 'audio.sfxEnabled', audio.sfxEnabled)}
                </div>
                <audio id="eleven-voice-preview" controls hidden></audio>
                <p id="eleven-usage" class="muted" role="status"></p>
                <div class="sub-card">
                    <h3>ملفات صوت محفوظة</h3>
                    <div class="inline-list">
                        <button type="button" id="save-voice-profile">حفظ الصوت الحالي كملف</button>
                    </div>
                    <div id="saved-voices" class="muted"></div>
                </div>
                <p class="note">الصوت الرجالي العربي الفصيح متاح ضمن قائمة الأصوات (ابحث عن Saudi/Levantine/Egyptian بصيغة Male). الصوت المحفوظ هنا يُستخدم تلقائيًا في كل مشروع جديد ما لم يتجاوزه المشروع.</p>
            </div>
        </section>

        <section class="settings-panel" data-panel="media" hidden>
            <div class="settings-card" data-section="media">
                ${sectionHeader('مكتبة الوسائط', 'الصور والفيديوهات والأصوات المحلية وإعادة استخدامها مع فحص قبل الاستخدام.', 'media')}
                <div class="grid-fields">
                    ${textField('الفيديو الاحتياطي', 'media.defaultVideo', media.defaultVideo)}
                    ${toggleField('إعادة استخدام الوسائط المخزّنة', 'media.reuseAssets', media.reuseAssets)}
                    ${toggleField('فحص الملفات قبل الاستخدام', 'media.verifyAssets', media.verifyAssets)}
                    ${toggleField('جلب الوسائط تلقائيًا', 'media.autoFetch', media.autoFetch)}
                    <label class="wide">الامتدادات المسموحة (فاصلة)<input data-path="media.allowedExtensions" value="${esc(media.allowedExtensions.join(', '))}"></label>
                    <label class="wide">مزوّد توليد الصور (مستقل عن مزوّد المحادثة)
                        <select data-path="media.imageProviderId" id="media-image-provider">
                            <option value="">تلقائي (الأفضل المتاح ثم المحلي)</option>
                        </select>
                    </label>
                    <p id="media-image-provider-status" class="muted">جارٍ تحميل مزوّدي الصور...</p>
                </div>
                <div class="sub-card">
                    <h3>استيراد ملف من الجهاز</h3>
                    <div class="inline-list">
                        <input id="media-import-path" placeholder="/sdcard/Download/clip.mp4 أو مسار داخل المشروع" style="flex:1;min-width:220px">
                        <button type="button" id="media-import-btn">استيراد إلى المكتبة</button>
                    </div>
                    <p id="media-import-status" class="muted"></p>
                </div>
                <div class="sub-card">
                    <h3>الملفات المتاحة</h3>
                    <div id="media-list" class="muted">جارٍ التحميل...</div>
                </div>
            </div>
        </section>

        <section class="settings-panel" data-panel="assistant" hidden>
            <div class="settings-card" data-section="assistant">
                ${sectionHeader('المساعد الذكي', 'اختيار المزوّد والنموذج وتحديد المهام والصلاحيات وطريقة التخطيط.', 'assistant')}
                <div class="grid-fields">
                    ${toggleField('تفعيل المساعد', 'assistant.enabled', assistant.enabled)}
                    <label>المزوّد<select data-path="assistant.providerId" id="assistant-provider"><option value="">حسب سياسة التناوب</option></select></label>
                    ${textField('النموذج', 'assistant.model', assistant.model, 'text', 'placeholder="auto أو اسم النموذج"')}
                    ${selectField('درجة الاستقلالية', 'assistant.autonomy', assistant.autonomy, [['suggest', 'اقتراح فقط'], ['auto', 'تنفيذ تلقائي']])}
                    ${numberField('عدد المشاهد المخطط لها', 'assistant.planning.sceneCount', assistant.planning.sceneCount, 1, 30)}
                    ${toggleField('تحليل السيناريو', 'assistant.planning.analyzeScript', assistant.planning.analyzeScript)}
                    ${toggleField('إنشاء وصف المشاهد', 'assistant.planning.describeScenes', assistant.planning.describeScenes)}
                    ${toggleField('الافتتاحية أولًا', 'assistant.planning.hookFirst', assistant.planning.hookFirst)}
                    <label class="wide">المهام المسموحة (فاصلة)<input data-path="assistant.allowedTasks" value="${esc(assistant.allowedTasks.join(', '))}"></label>
                </div>
                <p class="note">كل استدعاءات المساعد تمر من طبقة المزوّدات الموحدة؛ لا يوجد مفتاح أو عنوان API في المتصفح.</p>
            </div>
        </section>

        <section class="settings-panel" data-panel="services" hidden>
            <div class="settings-card" data-section="services">
                ${sectionHeader('الخدمات والتكاملات', 'خدمات الإنتاج ومزوّدات الوسائط والصوت والتكاملات الخارجية وحالة الاتصال.', 'services')}
                <div class="grid-fields">
                    ${selectField('خدمة الإنتاج', 'services.productionService', services.productionService, [['agentic', 'Agentic (افتراضي)'], ['remotion', 'Remotion'], ['local', 'محلي']])}
                    ${selectField('مزوّد الصوت', 'services.audioProvider', services.audioProvider, [['edge-tts', 'Edge TTS'], ['elevenlabs', 'ElevenLabs'], ['voicebox', 'Voicebox'], ['openai-local', 'OpenAI محلي'], ['xtts', 'XTTS']])}
                    ${toggleField('Openverse', 'services.mediaProviders.openverse', services.mediaProviders.openverse)}
                    ${toggleField('Pexels', 'services.mediaProviders.pexels', services.mediaProviders.pexels)}
                    ${toggleField('Pixabay', 'services.mediaProviders.pixabay', services.mediaProviders.pixabay)}
                    ${toggleField('YouTube', 'services.integrations.youtube', services.integrations.youtube)}
                    ${toggleField('TikTok', 'services.integrations.tiktok', services.integrations.tiktok)}
                    ${toggleField('Instagram', 'services.integrations.instagram', services.integrations.instagram)}
                    ${toggleField('Facebook', 'services.integrations.facebook', services.integrations.facebook)}
                </div>
                <div class="sub-card">
                    <h3>حالة الخدمات</h3>
                    <div id="service-status" class="muted">جارٍ الفحص...</div>
                </div>
                <div class="sub-card">
                    <h3>ElevenLabs</h3>
                    <div class="crud-form">
                        <label>المفتاح<input id="eleven-key" type="password" autocomplete="new-password" placeholder="لا يُعرض بعد الحفظ"></label>
                        <div style="display:flex;gap:8px;flex-wrap:wrap">
                            <button type="button" id="eleven-save">حفظ مشفّر</button>
                            <button type="button" id="eleven-test" class="secondary">اختبار</button>
                            <button type="button" id="eleven-remove" class="secondary">حذف</button>
                        </div>
                    </div>
                    <p id="eleven-status" class="muted"></p>
                </div>
                <div class="sub-card">
                    <h3>مفاتيح مصادر الوسائط والمساعد</h3>
                    <div class="crud-form">
                        <label>Pexels API Key<input id="service-pexels" type="password" autocomplete="new-password"></label>
                        <label>Pixabay API Key<input id="service-pixabay" type="password" autocomplete="new-password"></label>
                        <label>Gemini API Key<input id="service-gemini" type="password" autocomplete="new-password"></label>
                        <div><button type="button" id="services-save">حفظ المفاتيح</button></div>
                    </div>
                    <p id="services-status" class="muted"></p>
                </div>
            </div>
        </section>

        <section class="settings-panel" data-panel="preview" hidden>
            <div class="settings-card" data-section="preview">
                ${sectionHeader('المعاينة قبل التصدير', 'تحكم في فتح محرر المونتاج ومعلومات الثقة والصورة المصغرة.', 'preview')}
                <div class="grid-fields">
                    ${toggleField('فتح محرر المونتاج قبل التصدير', 'preview.beforeExport', preview.beforeExport)}
                    ${toggleField('فتح المعاينة تلقائيًا', 'preview.autoOpen', preview.autoOpen)}
                    ${toggleField('إظهار درجة الثقة', 'preview.showConfidence', preview.showConfidence)}
                    ${toggleField('إنشاء صورة مصغرة', 'preview.generateThumbnail', preview.generateThumbnail)}
                </div>
            </div>
        </section>

        <section class="settings-panel" data-panel="gateways" hidden>
            <div class="settings-card">
                <div>
                    <h2 style="margin:0 0 4px">بوابات الذكاء الاصطناعي AI Gateways</h2>
                    <p class="muted" style="margin:0">مجموعة مستقلة لبوابات التجميع والتوجيه: FreeLLMAPI وFreeLLMAPI Extended وOmniRoute وFree LLM Gateway وfreellmpool. المزوّدات المباشرة (OpenAI وGoogle وGroq وOllama) في <a href="/ai-providers#direct">مركز الذكاء الاصطناعي</a>.</p>
                </div>
                ${providerManagerMarkup('gateways')}
            </div>
            <div class="settings-card">
                <h2 style="margin:0;font-size:16px">سياسة التناوب بين البوابات</h2>
                <p class="muted" style="margin:0;font-size:12px">تُدار السياسة العامة والتناوب والسجل من صفحة <a href="/ai-providers#routing">التناوب والسجل</a>. كل بوابة يمكنها تجاوزها (توجيه/محاولات/مهلة/بديل/استبعاد نماذج) من بطاقتها أعلاه.</p>
            </div>
        </section>

        <section class="settings-panel" data-panel="presets" hidden>
            <div class="settings-card">
                <div class="section-head"><div><h2>الملفات الشخصية Presets</h2><p class="muted">إعدادات محفوظة قابلة لإعادة الاستخدام في واجهة البناء.</p></div></div>
                <form class="crud-form" id="preset-form">
                    <label>الاسم<input name="name" required placeholder="مثال: فيديو عربي رجالي"></label>
                    <label style="display:flex;gap:6px;align-items:center;font-weight:600"><input type="checkbox" name="fromCurrent" checked> انسخ إعدادات الاستوديو الحالية</label>
                    <div><button type="submit">إنشاء ملف شخصي</button></div>
                </form>
                <div id="presets-list" class="muted">جارٍ التحميل...</div>
            </div>

            <div class="settings-card">
                <div class="section-head"><div><h2>إعدادات المشروعات</h2><p class="muted">الأولوية عند التعارض: إعدادات المشروع ← الملف الشخصي ← إعدادات الاستوديو.</p></div></div>
                <div class="crud-form">
                    <label>المشروع<select id="project-select"><option value="">اختر مشروعًا</option></select></label>
                    <label>نسخ الإعدادات من مشروع<select id="clone-source"><option value="">بدون</option></select></label>
                    <div style="display:flex;gap:8px;flex-wrap:wrap">
                        <button type="button" id="project-copy">نسخ إلى المشروع</button>
                        <button type="button" id="project-clear" class="secondary">مسح تخصيصات المشروع</button>
                        <button type="button" id="project-save">حفظ التخصيصات</button>
                    </div>
                </div>
                <label style="display:grid;gap:6px;font-size:12px;font-weight:700">وسائط المكتبة المرتبطة بالمشروع
                    <select id="project-assets" multiple size="6" style="padding:10px;border-radius:10px;border:1px solid var(--line);background:var(--surface-soft);color:var(--ink)"></select>
                </label>
                <label style="display:grid;gap:6px;font-size:12px;font-weight:700">تخصيصات المشروع (JSON)
                    <textarea id="project-settings" rows="6" style="padding:10px;border-radius:10px;border:1px solid var(--line);background:var(--surface-soft);color:var(--ink);font-family:ui-monospace,monospace;font-size:12px" placeholder='{"audio":{"voice":"ar-SA-HamedNeural"}}'></textarea>
                </label>
                <p id="project-feedback" class="muted"></p>
                <pre id="effective-preview" class="preview-json">اختر مشروعًا لعرض الإعدادات الفعالة.</pre>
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
    function setStatus(key, message, ok) {
        var el = document.querySelector('[data-status-for="' + key + '"]');
        if (!el) return;
        el.textContent = message;
        el.style.color = ok ? 'var(--success)' : 'var(--error)';
    }
    function setPath(target, path, value) {
        var parts = path.split('.');
        var node = target;
        for (var i = 0; i < parts.length - 1; i += 1) {
            if (!node[parts[i]] || typeof node[parts[i]] !== 'object') node[parts[i]] = {};
            node = node[parts[i]];
        }
        node[parts[parts.length - 1]] = value;
    }

    // Tabs
    var links = document.querySelectorAll('.settings-tabs a[data-tab]');
    function activate(tab) {
        links.forEach(function (link) { link.classList.toggle('active', link.getAttribute('data-tab') === tab); });
        document.querySelectorAll('.settings-panel').forEach(function (panel) { panel.hidden = panel.getAttribute('data-panel') !== tab; });
    }
    links.forEach(function (link) {
        link.addEventListener('click', function (event) {
            event.preventDefault();
            var tab = link.getAttribute('data-tab');
            history.replaceState(null, '', '#' + tab);
            activate(tab);
        });
    });
    var initial = location.hash.slice(1);
    activate(Array.prototype.some.call(links, function (l) { return l.getAttribute('data-tab') === initial; }) ? initial : 'production');

    // Section saves
    document.querySelectorAll('[data-save-section]').forEach(function (button) {
        button.addEventListener('click', function () {
            var key = button.getAttribute('data-save-section');
            var card = button.closest('[data-section]');
            var patch = {};
            card.querySelectorAll('[data-path]').forEach(function (input) {
                var path = input.getAttribute('data-path');
                var value;
                if (input.type === 'checkbox') value = input.checked;
                else if (input.type === 'number') value = Number(input.value);
                else if (path === 'media.allowedExtensions' || path === 'assistant.allowedTasks') value = input.value.split(',').map(function (v) { return v.trim(); }).filter(Boolean);
                else if (path === 'media.imageProviderId') value = input.value || null;
                else value = input.value;
                setPath(patch, path, value);
            });
            setStatus(key, 'جارٍ الحفظ...', true);
            api('/api/settings/studio', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ settings: patch }) })
                .then(function () { setStatus(key, 'تم الحفظ ✓', true); })
                .catch(function (error) { setStatus(key, 'تعذر الحفظ: ' + error.message, false); });
        });
    });

    // Export / import
    document.getElementById('export-settings').addEventListener('click', function () {
        api('/api/settings/export').then(function (bundle) {
            var blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
            var link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = 'videoai-settings.json';
            link.click();
            URL.revokeObjectURL(link.href);
        }).catch(function (error) { alert('تعذر التصدير: ' + error.message); });
    });
    document.getElementById('import-settings').addEventListener('change', function (event) {
        var file = event.target.files && event.target.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
            try {
                var bundle = JSON.parse(String(reader.result));
                api('/api/settings/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bundle: bundle, mode: 'merge' }) })
                    .then(function (result) { alert('تم الاستيراد: ' + result.presets + ' ملف شخصي، ' + result.projects + ' مشروع.'); location.reload(); })
                    .catch(function (error) { alert('تعذر الاستيراد: ' + error.message); });
            } catch (error) { alert('ملف غير صالح.'); }
        };
        reader.readAsText(file);
    });

    // Catalog CRUD
    var CRUD = {
        templates: { url: '/api/templates', list: 'templates-list', label: function (r) { return r.name + ' · ' + r.orientation; }, build: function (form) { return { name: form.name.value.trim(), script: form.script.value.trim(), orientation: form.orientation.value, tags: [] }; } },
        characters: { url: '/api/characters', list: 'characters-list', label: function (r) { return r.name + (r.voice ? ' · ' + r.voice : ''); }, build: function (form) { return { name: form.name.value.trim(), voice: form.voice.value.trim() || undefined, appearance: { style: form.style.value }, motion: { camera: form.camera.value } }; } },
        channels: { url: '/api/channels', list: 'channels-list', label: function (r) { return r.name + ' · ' + r.platform + (r.handle ? ' · ' + r.handle : ''); }, build: function (form) { return { name: form.name.value.trim(), platform: form.platform.value, handle: form.handle.value.trim() || undefined, enabled: true }; } }
    };
    function renderCrud(kind) {
        var spec = CRUD[kind];
        var box = document.getElementById(spec.list);
        if (!box) return;
        api(spec.url).then(function (items) {
            box.innerHTML = items.length ? '<table class="mini-table"><thead><tr><th>الاسم</th><th>التفاصيل</th><th></th></tr></thead><tbody>' + items.map(function (item) {
                return '<tr><td>' + esc(item.name) + '</td><td>' + esc(JSON.stringify(item.appearance || item.brand || '').slice(0, 120)) + '</td><td><button type="button" data-delete-kind="' + kind + '" data-id="' + esc(item.id) + '">حذف</button></td></tr>';
            }).join('') + '</tbody></table>' : '<p class="muted">لا توجد عناصر.</p>';
        }).catch(function (error) { box.textContent = 'تعذر التحميل: ' + error.message; });
    }
    Object.keys(CRUD).forEach(function (kind) {
        renderCrud(kind);
        var form = document.querySelector('form[data-crud="' + kind + '"]');
        if (!form) return;
        form.addEventListener('submit', function (event) {
            event.preventDefault();
            api(CRUD[kind].url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(CRUD[kind].build(form)) })
                .then(function () { form.reset(); renderCrud(kind); })
                .catch(function (error) { alert('تعذر الإضافة: ' + error.message); });
        });
    });
    var activeAudioChannel = document.getElementById('active-channel');
    api('/api/channels').then(function (channels) {
        return api('/api/settings/studio').then(function (settings) {
            activeAudioChannel.innerHTML = '<option value="">إعداد عام</option>' + channels.map(function (channel) {
                return '<option value="' + esc(channel.id) + '">' + esc(channel.name) + '</option>';
            }).join('');
            activeAudioChannel.value = settings.identity.channelId || '';
        });
    }).catch(function () {});
    activeAudioChannel.addEventListener('change', function () {
        api('/api/settings/studio', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ settings: { identity: { channelId: activeAudioChannel.value || null } } }) })
            .catch(function (error) { setStatus('identity', 'تعذر حفظ القناة النشطة: ' + error.message, false); });
    });
    document.addEventListener('click', function (event) {
        var button = event.target.closest('[data-delete-kind]');
        if (!button) return;
        var kind = button.getAttribute('data-delete-kind');
        if (!confirm('حذف العنصر؟')) return;
        api(CRUD[kind].url + '/' + encodeURIComponent(button.getAttribute('data-id')), { method: 'DELETE' })
            .then(function () { renderCrud(kind); }).catch(function (error) { alert('تعذر الحذف: ' + error.message); });
    });

    // Voices
    function loadVoices() {
        var providerSelect = document.querySelector('[data-path="audio.provider"]');
        var languageSelect = document.getElementById('audio-language');
        var voiceSelect = document.getElementById('audio-voice');
        if (providerSelect && providerSelect.value === 'elevenlabs') {
            var modelSelect = document.getElementById('audio-model');
            var savedModel = modelSelect.getAttribute('data-current') || 'eleven_multilingual_v2';
            api('/api/tts/elevenlabs/models').then(function (models) {
                modelSelect.innerHTML = models.map(function (m) { return '<option value="' + esc(m.model_id) + '"' + (m.model_id === savedModel ? ' selected' : '') + '>' + esc(m.name) + ' (' + esc(m.model_id) + ')</option>'; }).join('');
                if (!models.some(function (m) { return m.model_id === savedModel; })) modelSelect.value = models[0] ? models[0].model_id : '';
            }).catch(function (error) { modelSelect.innerHTML = '<option value="' + esc(savedModel) + '">' + esc(savedModel) + ' (تعذر تحديث القائمة: ' + esc(error.message) + ')</option>'; });
            api('/api/tts/elevenlabs/voices').then(function (voices) {
                var selected = voiceSelect.getAttribute('data-current') || '';
                voiceSelect.innerHTML = '<option value="">اختر صوتاً من الحساب</option>' + voices.map(function (v) {
                    return '<option value="' + esc(v.voice_id) + '" data-preview="' + esc(v.preview_url || '') + '"' + (v.voice_id === selected ? ' selected' : '') + '>' + esc(v.name) + ' · ' + esc(v.voice_id) + '</option>';
                }).join('');
                languageSelect.innerHTML = '<option value="ar" selected>العربية</option>';
            }).catch(function (error) { voiceSelect.innerHTML = '<option value="">تعذر جلب الأصوات: ' + esc(error.message) + '</option>'; });
            api('/api/tts/elevenlabs/usage').then(function (usage) {
                document.getElementById('eleven-usage').textContent = 'استهلاك الحساب: ' + usage.character_count + ' / ' + usage.character_limit + ' حرفاً' + (usage.tier ? ' · ' + usage.tier : '');
            }).catch(function (error) { document.getElementById('eleven-usage').textContent = 'بيانات الاستخدام غير متاحة: ' + error.message; });
            return;
        }
        api('/api/voices').then(function (data) {
            var languages = new Set();
            var byLanguage = {};
            Object.keys(data || {}).forEach(function (lang) {
                languages.add(lang);
                var entries = data[lang] || [];
                if (Array.isArray(entries)) {
                    byLanguage[lang] = {
                        female: entries.filter(function (entry) { return entry && entry.gender === 'Female'; }).map(function (entry) { return entry.name; }),
                        male: entries.filter(function (entry) { return entry && entry.gender === 'Male'; }).map(function (entry) { return entry.name; })
                    };
                } else {
                    byLanguage[lang] = { female: entries.female || [], male: entries.male || [] };
                }
            });
            var languageSelect = document.getElementById('audio-language');
            var voiceSelect = document.getElementById('audio-voice');
            if (!languageSelect || !voiceSelect) return;
            var savedVoice = voiceSelect.getAttribute('data-current') || '';
            var currentLanguage = languageSelect.getAttribute('data-current') || 'arabic';
            if (!languages.has(currentLanguage)) languages.add(currentLanguage);
            languageSelect.innerHTML = Array.from(languages).sort().map(function (lang) {
                return '<option value="' + esc(lang) + '"' + (lang === currentLanguage ? ' selected' : '') + '>' + esc(lang) + '</option>';
            }).join('');
            function fillVoices() {
                var lang = languageSelect.value;
                var groups = byLanguage[lang] || { female: [], male: [] };
                voiceSelect.innerHTML = '<option value="">صوت تلقائي</option>' +
                    (groups.male || []).map(function (v) { return '<option value="' + esc(v) + '"' + (v === savedVoice ? ' selected' : '') + '>👨 ' + esc(v) + '</option>'; }).join('') +
                    (groups.female || []).map(function (v) { return '<option value="' + esc(v) + '"' + (v === savedVoice ? ' selected' : '') + '>👩 ' + esc(v) + '</option>'; }).join('');
                if (savedVoice && voiceSelect.value !== savedVoice) {
                    var option = document.createElement('option');
                    option.value = savedVoice;
                    option.textContent = savedVoice + ' (محفوظ)';
                    option.selected = true;
                    voiceSelect.appendChild(option);
                }
            }
            languageSelect.addEventListener('change', fillVoices);
            fillVoices();
        }).catch(function () {});
    }
    loadVoices();
    document.querySelector('[data-path="audio.provider"]').addEventListener('change', loadVoices);
    document.getElementById('audio-voice').addEventListener('change', function () {
        var option = this.options[this.selectedIndex];
        var preview = document.getElementById('eleven-voice-preview');
        var url = option && option.getAttribute('data-preview');
        if (url) { preview.src = url; preview.hidden = false; } else { preview.removeAttribute('src'); preview.hidden = true; }
    });

    // Saved voice profiles
    function renderSavedVoices() {
        api('/api/settings/studio').then(function (settings) {
            var box = document.getElementById('saved-voices');
            var voices = settings.audio.savedVoices || [];
            box.innerHTML = voices.length ? '<table class="mini-table"><thead><tr><th>الاسم</th><th>المزوّد</th><th>الصوت</th><th>الموديل</th><th>القناة</th><th>اللغة</th><th></th></tr></thead><tbody>' + voices.map(function (v, index) {
                return '<tr><td>' + esc(v.name) + '</td><td>' + esc(v.provider) + '</td><td>' + esc(v.voice) + '</td><td>' + esc(v.model || '—') + '</td><td>' + esc(v.channelId || 'عام') + '</td><td>' + esc(v.language) + '</td><td><button type="button" data-remove-voice="' + index + '">حذف</button></td></tr>';
            }).join('') + '</tbody></table>' : '<p class="muted">لا توجد ملفات صوت محفوظة.</p>';
        }).catch(function () {});
    }
    document.getElementById('save-voice-profile').addEventListener('click', function () {
        var name = prompt('اسم ملف الصوت:');
        if (!name) return;
        var provider = document.querySelector('[data-path="audio.provider"]').value;
        var language = document.getElementById('audio-language').value;
        var voice = document.getElementById('audio-voice').value;
        var model = document.getElementById('audio-model').value;
        api('/api/settings/studio').then(function (settings) {
            var saved = (settings.audio.savedVoices || []).slice();
            saved.push({ id: 'voice_' + Date.now(), name: name, provider: provider, voice: voice, model: model, channelId: activeAudioChannel.value || null, language: language, speed: Number(settings.audio.speed), pitch: Number(settings.audio.pitch) });
            return api('/api/settings/studio', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ settings: { audio: { savedVoices: saved } } }) });
        }).then(function () { renderSavedVoices(); }).catch(function (error) { alert('تعذر الحفظ: ' + error.message); });
    });
    document.addEventListener('click', function (event) {
        var button = event.target.closest('[data-remove-voice]');
        if (!button) return;
        var index = Number(button.getAttribute('data-remove-voice'));
        api('/api/settings/studio').then(function (settings) {
            var saved = (settings.audio.savedVoices || []).slice();
            saved.splice(index, 1);
            return api('/api/settings/studio', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ settings: { audio: { savedVoices: saved } } }) });
        }).then(renderSavedVoices).catch(function (error) { alert('تعذر الحذف: ' + error.message); });
    });
    renderSavedVoices();

    // Media library
    var mediaCache = [];
    function formatBytes(bytes) {
        if (!bytes) return '0 B';
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    }
    function renderProjectAssets() {
        var select = document.getElementById('project-assets');
        if (!select) return;
        var current = Array.prototype.map.call(select.selectedOptions || [], function (option) { return option.value; });
        select.innerHTML = mediaCache.map(function (asset) {
            return '<option value="' + esc(asset.filename) + '"' + (current.indexOf(asset.filename) >= 0 ? ' selected' : '') + '>' + esc(asset.filename) + '</option>';
        }).join('');
    }
    function loadMedia() {
        var box = document.getElementById('media-list');
        if (!box) return;
        api('/api/fs/assets').then(function (data) {
            var assets = Array.isArray(data) ? data : (data.assets || []);
            mediaCache = assets.map(function (asset) {
                return typeof asset === 'string' ? { filename: asset, assetUrl: '/api/fs/view?path=' + encodeURIComponent(asset), kind: 'video', sizeBytes: 0 } : asset;
            });
            box.innerHTML = mediaCache.length ? '<table class="mini-table"><thead><tr><th>الملف</th><th>النوع</th><th>الحجم</th><th>الإجراء</th></tr></thead><tbody>' + mediaCache.map(function (asset) {
                var link = asset.assetUrl || ('/api/fs/view?path=' + encodeURIComponent(asset.filename));
                return '<tr><td>' + esc(asset.filename) + '</td><td>' + esc(asset.kind || '-') + '</td><td>' + formatBytes(asset.sizeBytes) + '</td><td><a href="' + esc(link) + '" target="_blank" rel="noopener">عرض</a> · <button type="button" data-verify-asset="' + esc(asset.filename) + '">فحص</button> · <button type="button" data-delete-asset="' + esc(asset.filename) + '">حذف</button></td></tr>';
            }).join('') + '</tbody></table>' : '<p class="muted">لا توجد ملفات في مكتبة الوسائط.</p>';
            renderProjectAssets();
        }).catch(function (error) { box.textContent = 'تعذر التحميل: ' + error.message; });
    }
    loadMedia();
    // Independent image-provider selector (separate from the LLM default).
    (function initImageProviderSelect() {
        var select = document.getElementById('media-image-provider');
        var statusText = document.getElementById('media-image-provider-status');
        if (!select) return;
        var saved = ${JSON.stringify(media.imageProviderId || '')};
        api('/api/ai/image-providers').then(function (list) {
            var usable = (Array.isArray(list) ? list : []).filter(function (p) { return p && p.supportsImageGeneration; });
            var options = ['<option value="">تلقائي (الأفضل المتاح ثم المحلي)</option>'];
            usable.forEach(function (p) {
                options.push('<option value="' + esc(p.providerId) + '">' + esc(p.name) + ' — ' + esc(p.model || p.kind || '') + (p.isLocal ? ' (محلي)' : '') + '</option>');
            });
            if (saved && !usable.some(function (p) { return p.providerId === saved; })) {
                options.push('<option value="' + esc(saved) + '">المحدد سابقًا: ' + esc(saved) + ' (غير متاح الآن)</option>');
            }
            select.innerHTML = options.join('');
            if (saved) select.value = saved;
            statusText.textContent = usable.length ? (usable.length + ' مزوّد صور صالح.') : 'لا يوجد مزوّد صور جاهز؛ سيعمل ComfyUI المحلي إن كان متاحًا وإلا يُستخدم البديل.';
        }).catch(function (error) { statusText.textContent = 'تعذر تحميل مزوّدي الصور: ' + error.message; });
    })();
    var importButton = document.getElementById('media-import-btn');
    if (importButton) {
        importButton.addEventListener('click', function () {
            var pathInput = document.getElementById('media-import-path');
            var status = document.getElementById('media-import-status');
            var sourcePath = pathInput.value.trim();
            if (!sourcePath) { status.textContent = 'أدخل مسار ملف أولًا.'; return; }
            status.textContent = 'جارٍ الاستيراد...';
            api('/api/fs/assets/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: sourcePath }) })
                .then(function (asset) {
                    pathInput.value = '';
                    status.textContent = 'تم استيراد ' + asset.filename + ' (' + formatBytes(asset.sizeBytes) + ').';
                    loadMedia();
                })
                .catch(function (error) { status.textContent = 'تعذر الاستيراد: ' + error.message; });
        });
    }
    document.addEventListener('click', function (event) {
        var verifyButton = event.target.closest('[data-verify-asset]');
        if (verifyButton) {
            var target = verifyButton.getAttribute('data-verify-asset');
            api('/api/fs/assets/' + encodeURIComponent(target) + '/verify').then(function (result) {
                var warnings = (result.warnings || []).map(function (warning) { return '• ' + warning; }).join('\\n');
                alert((result.ok ? 'الملف صالح للاستخدام.' : 'الملف يحتاج مراجعة:') + '\\n' + target + '\\n' + formatBytes(result.asset.sizeBytes) + '\\n' + warnings);
            }).catch(function (error) { alert('تعذر الفحص: ' + error.message); });
            return;
        }
        var button = event.target.closest('[data-delete-asset]');
        if (!button) return;
        if (!confirm('حذف الملف من المكتبة؟')) return;
        api('/api/fs/assets/' + encodeURIComponent(button.getAttribute('data-delete-asset')), { method: 'DELETE' }).then(loadMedia).catch(function (error) { alert('تعذر الحذف: ' + error.message); });
    });

    // Assistant providers
    api('/api/ai/providers').then(function (providers) {
        var select = document.getElementById('assistant-provider');
        var stored = select.value;
        providers.forEach(function (p) {
            var option = document.createElement('option');
            option.value = p.id;
            option.textContent = p.name + ' · ' + p.model + (p.enabled ? '' : ' (معطّل)');
            option.selected = p.id === stored;
            select.appendChild(option);
        });
    }).catch(function () {});

    // Services status + credentials
    function loadServiceStatus() {
        Promise.all([api('/api/setup/status'), api('/api/tts/elevenlabs')]).then(function (results) {
            var setup = results[0] || {};
            var eleven = results[1] || {};
            document.getElementById('service-status').innerHTML = [
                'Pexels: ' + (setup.hasPexelsKey ? '✅ جاهز' : '— غير مضبوط'),
                'Pixabay: ' + (setup.hasPixabayKey ? '✅ جاهز' : '— غير مضبوط'),
                'Gemini: ' + (setup.hasGeminiKey ? '✅ جاهز' : '— غير مضبوط'),
                'ElevenLabs: ' + (eleven.hasApiKey ? '✅ مفتاح محفوظ' : '— غير مضبوط')
            ].map(function (line) { return '<span class="chip">' + esc(line) + '</span>'; }).join(' ');
            document.getElementById('eleven-status').textContent = eleven.hasApiKey ? ('مفتاح محفوظ ' + (eleven.apiKeyHint || '')) : 'لا يوجد مفتاح محفوظ.';
        }).catch(function (error) { document.getElementById('service-status').textContent = 'تعذر الفحص: ' + error.message; });
    }
    loadServiceStatus();
    document.getElementById('eleven-save').addEventListener('click', function () {
        var key = document.getElementById('eleven-key').value;
        api('/api/tts/elevenlabs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: key }) })
            .then(function () { document.getElementById('eleven-key').value = ''; document.getElementById('eleven-status').textContent = 'تم الحفظ مشفّرًا.'; loadServiceStatus(); })
            .catch(function (error) { document.getElementById('eleven-status').textContent = 'تعذر الحفظ: ' + error.message; });
    });
    document.getElementById('eleven-test').addEventListener('click', function () {
        document.getElementById('eleven-status').textContent = 'جارٍ الاختبار...';
        api('/api/tts/elevenlabs/test', { method: 'POST' })
            .then(function () { document.getElementById('eleven-status').textContent = 'اتصال ElevenLabs ناجح.'; })
            .catch(function (error) { document.getElementById('eleven-status').textContent = 'فشل: ' + error.message; });
    });
    document.getElementById('eleven-remove').addEventListener('click', function () {
        if (!confirm('حذف مفتاح ElevenLabs؟')) return;
        api('/api/tts/elevenlabs', { method: 'DELETE' }).then(loadServiceStatus).catch(function (error) { alert(error.message); });
    });
    document.getElementById('services-save').addEventListener('click', function () {
        var payload = {};
        if (document.getElementById('service-pexels').value) payload.PEXELS_API_KEY = document.getElementById('service-pexels').value;
        if (document.getElementById('service-pixabay').value) payload.PIXABAY_API_KEY = document.getElementById('service-pixabay').value;
        if (document.getElementById('service-gemini').value) payload.GEMINI_API_KEY = document.getElementById('service-gemini').value;
        if (!Object.keys(payload).length) { document.getElementById('services-status').textContent = 'أدخل مفتاحًا واحدًا على الأقل.'; return; }
        api('/api/setup/env', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
            .then(function () { document.getElementById('services-status').textContent = 'تم حفظ المفاتيح على الخادم.'; document.getElementById('service-pexels').value = ''; document.getElementById('service-pixabay').value = ''; document.getElementById('service-gemini').value = ''; loadServiceStatus(); })
            .catch(function (error) { document.getElementById('services-status').textContent = 'تعذر الحفظ: ' + error.message; });
    });

    // Presets + project overrides
    var studioCache = null;
    function renderPresets() {
        api('/api/presets').then(function (presets) {
            var box = document.getElementById('presets-list');
            box.innerHTML = presets.length ? '<table class="mini-table"><thead><tr><th>الاسم</th><th>الافتراضي</th><th></th></tr></thead><tbody>' + presets.map(function (preset) {
                return '<tr><td>' + esc(preset.name) + '</td><td>' + (preset.isDefault ? '★' : '') + '</td><td>' +
                    (preset.isDefault ? '' : '<button type="button" data-preset-default="' + esc(preset.id) + '">تعيين افتراضي</button> ') +
                    '<button type="button" data-preset-delete="' + esc(preset.id) + '">حذف</button></td></tr>';
            }).join('') + '</tbody></table>' : '<p class="muted">لا توجد ملفات شخصية.</p>';
        }).catch(function (error) { document.getElementById('presets-list').textContent = 'تعذر التحميل: ' + error.message; });
    }
    renderPresets();
    document.getElementById('preset-form').addEventListener('submit', function (event) {
        event.preventDefault();
        var form = event.target;
        api('/api/settings/studio').then(function (settings) {
            var body = { name: form.name.value.trim() };
            if (form.fromCurrent.checked) body.settings = settings;
            return api('/api/presets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        }).then(function () { form.reset(); form.fromCurrent.checked = true; renderPresets(); })
          .catch(function (error) { alert('تعذر الإنشاء: ' + error.message); });
    });
    document.addEventListener('click', function (event) {
        var del = event.target.closest('[data-preset-delete]');
        var def = event.target.closest('[data-preset-default]');
        if (del) {
            if (!confirm('حذف الملف الشخصي؟')) return;
            api('/api/presets/' + encodeURIComponent(del.getAttribute('data-preset-delete')), { method: 'DELETE' }).then(renderPresets).catch(function (error) { alert(error.message); });
        }
        if (def) {
            api('/api/presets/' + encodeURIComponent(def.getAttribute('data-preset-default')), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ isDefault: true }) })
                .then(renderPresets).catch(function (error) { alert(error.message); });
        }
    });

    var projectSelect = document.getElementById('project-select');
    var cloneSource = document.getElementById('clone-source');
    function loadProjects() {
        api('/api/projects').then(function (projects) {
            var options = '<option value="">اختر مشروعًا</option>' + projects.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('');
            projectSelect.innerHTML = options;
            cloneSource.innerHTML = '<option value="">بدون</option>' + projects.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('');
        }).catch(function () {});
    }
    loadProjects();
    function loadProjectSettings() {
        var id = projectSelect.value;
        var feedback = document.getElementById('project-feedback');
        var preview = document.getElementById('effective-preview');
        if (!id) { document.getElementById('project-settings').value = ''; preview.textContent = 'اختر مشروعًا لعرض الإعدادات الفعالة.'; return; }
        api('/api/projects/' + encodeURIComponent(id) + '/settings').then(function (data) {
            document.getElementById('project-settings').value = JSON.stringify(data.settings || {}, null, 2);
            var bound = (data.settings && data.settings.media && data.settings.media.boundAssets) || [];
            var assetSelect = document.getElementById('project-assets');
            Array.prototype.forEach.call(assetSelect.options, function (option) { option.selected = bound.indexOf(option.value) >= 0; });
            return api('/api/settings/effective?projectId=' + encodeURIComponent(id));
        }).then(function (effective) {
            preview.textContent = JSON.stringify({ sources: effective.sources, production: effective.settings.production, audio: effective.settings.audio, identity: effective.settings.identity }, null, 2);
            feedback.textContent = 'تم تحميل تخصيصات المشروع.';
        }).catch(function (error) { feedback.textContent = 'تعذر التحميل: ' + error.message; });
    }
    projectSelect.addEventListener('change', loadProjectSettings);
    document.getElementById('project-save').addEventListener('click', function () {
        var id = projectSelect.value;
        if (!id) { alert('اختر مشروعًا أولًا.'); return; }
        var parsed;
        try { parsed = JSON.parse(document.getElementById('project-settings').value || '{}'); } catch (error) { alert('JSON غير صالح.'); return; }
        var selectedAssets = Array.prototype.map.call(document.getElementById('project-assets').selectedOptions || [], function (option) { return option.value; });
        parsed.media = Object.assign({}, parsed.media || {}, { boundAssets: selectedAssets });
        api('/api/projects/' + encodeURIComponent(id) + '/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ settings: parsed, replace: true }) })
            .then(function () { document.getElementById('project-feedback').textContent = 'تم حفظ تخصيصات المشروع.'; loadProjectSettings(); })
            .catch(function (error) { document.getElementById('project-feedback').textContent = 'تعذر الحفظ: ' + error.message; });
    });
    document.getElementById('project-clear').addEventListener('click', function () {
        var id = projectSelect.value;
        if (!id) return;
        if (!confirm('مسح كل تخصيصات هذا المشروع؟')) return;
        api('/api/projects/' + encodeURIComponent(id) + '/settings', { method: 'DELETE' })
            .then(loadProjectSettings).catch(function (error) { alert(error.message); });
    });
    document.getElementById('project-copy').addEventListener('click', function () {
        var id = projectSelect.value;
        var source = cloneSource.value;
        if (!id || !source) { alert('اختر المشروع الهدف والمشروع المصدر.'); return; }
        if (id === source) { alert('اختر مشروعين مختلفين.'); return; }
        api('/api/projects/' + encodeURIComponent(id) + '/settings/clone', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ toProjectId: id }) })
            .then(function (data) { document.getElementById('project-feedback').textContent = 'تم نسخ الإعدادات من المشروع المصدر.'; document.getElementById('project-settings').value = JSON.stringify(data.settings, null, 2); loadProjectSettings(); })
            .catch(function (error) { alert(error.message); });
    });
})();
`;
    return layout(
        `مركز الإعدادات | ${PROJECT_NAME}`,
        body,
        {
            cspNonce: nonce,
            lang: 'ar',
            dir: 'rtl',
            description: 'مركز إعدادات VideoAI: الإنتاج، الشخصيات، الصوت، الوسائط، المساعد، الخدمات وبوابات الذكاء الاصطناعي.',
        },
        script,
    );
}
