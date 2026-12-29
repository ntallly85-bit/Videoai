/**
 * Generic Characters Service — independent dashboard route (TypeScript).
 *
 * Mounted by the main Videoai app at:  /generic-characters
 *
 * Studio flow (4 steps):
 *   1. Paste the full script
 *   2. "حلّل السكربت وأنشئ المشاهد" — offline Arabic analyzer (script_analyzer.py)
 *   3. Review/edit cast + scene cards (advanced manual editor stays available)
 *   4. "أنشئ الفيديو كاملاً" — existing FFmpeg engine (make_video.py)
 *
 * This module is intentionally self-contained:
 *  - it only reads/writes inside services/generic-characters-service/
 *  - it shells out to the existing Python renderer (make_video.py) and the
 *    offline analyzer (script_analyzer.py); no external AI API is assumed
 *  - it never imports or modifies the main app's pipeline, jobs or data
 *
 * Delete the mount line in src/app.ts and this whole feature disappears
 * without affecting the main project.
 */
import { Router, type Request, type Response } from 'express';
import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveProjectPath } from '../../src/shared/runtime/paths';

const SERVICE_DIR = resolveProjectPath('services', 'generic-characters-service');
const STORIES_DIR = path.join(SERVICE_DIR, 'stories');
const OUT_DIR = path.join(SERVICE_DIR, 'output');
const EXAMPLES_DIR = path.join(SERVICE_DIR, 'examples');
const MAKE_VIDEO = path.join(SERVICE_DIR, 'make_video.py');
const ANALYZER = path.join(SERVICE_DIR, 'script_analyzer.py');

fs.mkdirSync(STORIES_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

// ---------------------------------------------------------------- options
const BASES: Record<string, string> = {
    man: 'رجل', woman: 'امرأة', boy: 'ولد', girl: 'بنت',
    haj_ibrahim: 'الحاج إبراهيم', umm_khalid: 'أم خالد', youssef: 'يوسف الشاب',
    abed: 'الأخ عابد', sara: 'سارة', salem: 'سالم الأرنب', noura: 'الجدة نورة',
    jaafar: 'جعفر', zulaim: 'ظليم',
    nawwaf: 'عم نوّاف (المؤذن)', majed: 'عم ماجد (سقّاء زمزم)', rima: 'ريما (الحافظة)',
    abu_rami: 'أبو رامي (المعتمر)', ghassan: 'غسان التائب', salwa: 'الجدة سلوى',
    hadday: 'الهدهد هدّاي', thurayya: 'النملة ثريّا', rajaa: 'رجاء التابعي',
    amin: 'الشبل أمين (رمضان)',
};
const ROLES: Record<string, string> = {
    '': 'بدون دور جاهز', king: 'ملك', vizier: 'وزير', judge: 'قاضٍ', elder: 'شيخ',
    guard: 'حارس',
    doctor: 'طبيب', teacher: 'معلّم', farmer: 'فلّاح', student: 'طالب', mother: 'أم',
    haj_ibrahim: 'الحاج إبراهيم', umm_khalid: 'أم خالد', youssef: 'يوسف الشاب',
    abed: 'الأخ عابد (عامل النظافة)', sara: 'سارة', salem: 'سالم الأرنب',
    noura: 'الجدة نورة (الراوية)', narrator: 'الراوي الحكيم',
    jaafar: 'جعفر (الشرير)', zulaim: 'ظليم (التابع)',
    nawwaf: 'عم نوّاف (مؤذن الحرم)', majed: 'عم ماجد (سقّاء زمزم)',
    rima: 'ريما (حافظة القرآن)', abu_rami: 'أبو رامي (المعتمر الذي يرى بالقلب)',
    ghassan: 'غسان التائب', salwa: 'الجدة سلوى (المعتمرة)',
    hadday: 'الهدهد هدّاي (طائر الأنبياء)', thurayya: 'النملة ثريّا (نملة الوادي)',
    rajaa: 'رجاء التابعي (راوي السيرة)', amin: 'الشبل أمين (الصبي الرمضاني)',
};
const EXPRESSIONS: Record<string, string> = {
    neutral: 'عادي', happy: 'سعيد', sad: 'حزين', angry: 'غاضب',
    surprised: 'متفاجئ', thinking: 'مفكّر', proud: 'فخور',
};
const POSES: Record<string, string> = {
    stand: 'واقف', walk: 'يمشي', point: 'يشير', wave: 'يلوّح', sit: 'جالس',
};
const HEADWEARS: Record<string, string> = {
    '': 'شعر طبيعي', turban: 'عمامة', crown: 'تاج', cap: 'قبعة رياضية',
    hat: 'برنيطة', hijab: 'حجاب', keffiyeh: 'كوفية', glasses: 'نظارة',
    shemagh: 'شماغ أبيض وعقال', round_glasses: 'نظارة ذهبية دائرية',
    cane: 'عصا وسبحة الحاج', mustache: 'شارب مرفوع', ponytail: 'ذيل حصان ووردة',
    rabbit_ears: 'أذنا أرنب (سالم)', gold_narrator: 'كتاب وريشة الراوي الذهبي',
    ghutra_agal: 'غترة بيضاء وعقال (نوّاف)', zamzam_tray: 'صينية زمزم (ماجد)',
    quran_necklace: 'طرحة بيضاء ومصحف ذهبي (ريما)', sunglasses: 'نظارة سوداء (أبو رامي)',
    white_cane: 'عصا بيضاء حمراء', photo_frame: 'طرحة سماوية وصورة الزوج (سلوى)',
    hoopoe_crest: 'تاج هدهد برتقالي (هدّاي)', ant_antennae: 'قرونا استشعار (ثريّا)',
    scroll_wallet: 'عمامة ومحفظة المخطوطات (رجاء)', ramadan_lantern: 'طاقية وفانوس رمضان (أمين)',
    tassel_cap: 'طاقية بيضاء بشرابة',
};
const OUTFITS = [
    'galabeya_white', 'galabeya_teal', 'galabeya_maroon', 'abaya_black', 'abaya_plum',
    'dress_blue', 'dress_rose', 'dress_green', 'casual_jeans', 'casual_green',
    'casual_mustard', 'suit_navy', 'suit_grey', 'doctor_white', 'teacher_red',
    'sport_blue', 'sport_pink', 'sport_green', 'farmer_brown', 'uniform_school',
    'royal_purple', 'robe_green', 'robe_blue',
    'ihram_white', 'abaya_white_trim', 'uniform_grey', 'dress_sky',
    'abaya_fuchsia', 'thobe_gold', 'suit_black',
    'muezzin_white', 'zamzam_white', 'galabeya_pink', 'pilgrim_white',
    'ghassan_shirt', 'abaya_sky', 'linen_beige', 'thobe_ramadan',
];
const HAIR_STYLES: Record<string, string> = { short: 'قصير', long: 'طويل', bun: 'كعكة' };
const HAIR_COLORS = ['black', 'brown', 'blond', 'red', 'grey', 'white'];
const SKINS = ['light', 'medium', 'tan', 'brown', 'deep'];
const VOICES = ['ar-EG-SalmaNeural', 'ar-EG-ShakirNeural', 'ar-SA-ZariyahNeural', 'ar-SA-HamedNeural'];
const DEFAULT_PALETTE: unknown = [[[30, 34, 66], [84, 52, 96]], [[24, 44, 52], [46, 96, 88]], [[52, 38, 28], [96, 64, 40]]];

type CastMember = {
    id?: string; name?: string; base?: string; role?: string; outfit?: string;
    headwear?: string; hair_style?: string; hair_color?: string; skin?: string;
    beard?: boolean; beard_color?: string; age_hint?: string; notes?: string;
};
type Scene = {
    text?: string; narration?: string; description?: string; duration_sec?: number;
    env?: string;
    shots?: Array<Record<string, unknown>>;
    characters?: Array<Record<string, unknown>>;
};
type Story = {
    title?: string; subtitle?: string; palette?: unknown;
    characters?: CastMember[]; scenes: Scene[];
    meta?: Record<string, unknown>;
};

const DEFAULT_STORY: Story = {
    title: 'قصتي الجديدة',
    subtitle: '',
    palette: DEFAULT_PALETTE,
    characters: [],
    scenes: [
        {
            text: 'كان يا ما كان في قديم الزمان',
            narration: 'كان يا ما كان في قديم الزمان',
            description: 'المشهد الافتتاحي',
            duration_sec: 4,
            characters: [{ base: 'man', expression: 'happy' }],
        },
    ],
};

const SAMPLE_SCRIPT = `حكاية الملك الشجاع
كان في قديم الزمان ملك عادل يحكم قرية صغيرة. أحب الملك رعيته وكان يمشي بينهم كل يوم.

وفي يوم من الأيام جاءت مريم إلى القصر وهي حزينة، فقد ضاع خروفها الصغير. سأل الملك مريم عن الخبر فتفاجأ بحزنها.

فكّر الملك قليلًا ثم أشار إلى الحراس ولوّح بيده. فرحت مريم وابتسمت ابتسامة كبيرة.

وفي النهاية وجد الحراس الخروف وعاد إلى القرية، فعمّ الفرح الجميع.`;

// ---------------------------------------------------------------- helpers
function esc(s: unknown): string {
    return String(s ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function safeName(name: string): string {
    const cleaned = name.trim().replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^[._]+|[._]+$/g, '');
    return (cleaned || 'story').slice(0, 60);
}

function listStories(): Array<{ file: string; title: string }> {
    const out: Array<{ file: string; title: string }> = [];
    try {
        for (const f of fs.readdirSync(STORIES_DIR).filter((x) => x.endsWith('.json')).sort()) {
            let title = f.replace(/\.json$/, '');
            try {
                const d = JSON.parse(fs.readFileSync(path.join(STORIES_DIR, f), 'utf8')) as Story;
                if (d.title) title = String(d.title);
            } catch { /* keep stem */ }
            out.push({ file: f, title });
        }
    } catch { /* stories dir may be empty */ }
    try {
        for (const f of fs.readdirSync(EXAMPLES_DIR).filter((x) => x.endsWith('.json')).sort()) {
            out.push({ file: `examples/${f}`, title: `مثال: ${f.replace(/\.json$/, '')}` });
        }
    } catch { /* examples optional */ }
    return out;
}

function resolveStoryPath(rel: string): string {
    const p = path.resolve(SERVICE_DIR, rel);
    if (p !== SERVICE_DIR && !p.startsWith(SERVICE_DIR + path.sep)) {
        throw new Error('invalid path');
    }
    return p;
}

function validateStory(data: unknown): asserts data is Story {
    if (!data || typeof data !== 'object') throw new Error('القصة يجب أن تكون كائنًا');
    const scenes = (data as Story).scenes;
    if (!Array.isArray(scenes) || scenes.length === 0) throw new Error('يجب وجود مشهد واحد على الأقل');
    for (let i = 0; i < scenes.length; i++) {
        const sc = scenes[i];
        if (!sc || typeof sc !== 'object') throw new Error(`المشهد ${i + 1} غير سليم`);
        const chars = Array.isArray(sc.characters) ? sc.characters : [];
        if (chars.length > 4) throw new Error(`المشهد ${i + 1} فيه أكثر من 4 شخصيات`);
        for (const ch of chars) {
            if (!ch || typeof ch !== 'object') throw new Error(`شخصية غير سليمة في المشهد ${i + 1}`);
            const c = ch as Record<string, unknown>;
            if (c.base !== undefined && !(String(c.base) in BASES)) throw new Error(`قيمة base غير معروفة في المشهد ${i + 1}`);
            if (c.expression !== undefined && !(String(c.expression) in EXPRESSIONS)) throw new Error(`تعبير غير معروف في المشهد ${i + 1}`);
            if (c.pose !== undefined && !(String(c.pose) in POSES)) throw new Error(`وضعية غير معروفة في المشهد ${i + 1}`);
            if (c.headwear && !(String(c.headwear) in HEADWEARS)) throw new Error(`غطاء رأس غير معروف في المشهد ${i + 1}`);
            if (c.role && !(String(c.role) in ROLES)) throw new Error(`دور غير معروف في المشهد ${i + 1}`);
            if (c.outfit && !OUTFITS.includes(String(c.outfit))) throw new Error(`ملابس غير معروفة في المشهد ${i + 1}`);
        }
    }
}

function saveStory(name: string, data: Story): string {
    validateStory(data);
    const file = `${safeName(name)}.json`;
    fs.writeFileSync(path.join(STORIES_DIR, file), JSON.stringify(data, null, 2), 'utf8');
    return file;
}

// Rebuild the script-box text from the story's own scenes, so reopening or
// saving a story never shows the built-in sample script instead of the
// user's story. Falls back to the scene narrations/texts in order.
function storyScriptText(story: Story): string {
    const parts: string[] = [];
    if (story.title) parts.push(String(story.title));
    for (const sc of story.scenes ?? []) {
        const t = String(sc.narration || sc.text || '').trim();
        if (t) parts.push(t);
    }
    return parts.join('\n\n').trim();
}

// Safe story deletion: only a plain "<name>.json" directly inside stories/,
// never an example, never a path with separators or traversal, and only
// when the caller confirms with the exact file name (confirm === file).
// Returns the deleted file name; throws with an Arabic message otherwise.
function deleteStory(file: string, confirm: string): string {
    const name = String(file ?? '').trim();
    if (!name || name.includes('/') || name.includes('\\') || name.includes('..')) {
        throw new Error('اسم ملف غير آمن للحذف');
    }
    if (!/^[^\s/\\]+\.json$/i.test(name)) {
        throw new Error('اسم الملف يجب أن ينتهي بـ .json');
    }
    if (confirm !== name) {
        throw new Error('لم يصل تأكيد الحذف باسم الملف نفسه؛ لم يُحذف شيء');
    }
    const p = path.resolve(STORIES_DIR, name);
    if (path.dirname(p) !== STORIES_DIR) {
        throw new Error('المسار خارج مجلد القصص');
    }
    if (!fs.existsSync(p)) {
        throw new Error('الملف غير موجود أصلًا');
    }
    fs.unlinkSync(p);
    return name;
}

// Upgrade an old story (no shots/env, or missing cast) to a cinematic plan
// before saving, using the same director rules as the analyzer. Runs the
// Python director synchronously so the saved file is always the upgraded one.
const DIRECT_SCRIPT = `
import sys, json
sys.path.insert(0, ".")
story = json.loads(sys.stdin.read() or "{}")
try:
    from director import direct_story
    direct_story(story)
    story.setdefault("meta", {})["director"] = "shots-v1"
except Exception:
    pass
sys.stdout.write(json.dumps(story, ensure_ascii=False))
`;

function directStory(data: Story): Story {
    try {
        const r = spawnSync(pythonBin(), ['-c', DIRECT_SCRIPT], {
            cwd: SERVICE_DIR, input: JSON.stringify(data), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
        });
        if (r.status === 0 && r.stdout) {
            const upgraded = JSON.parse(r.stdout) as Story;
            if (Array.isArray(upgraded.scenes) && upgraded.scenes.length) return upgraded;
        }
    } catch { /* keep original story on any failure */ }
    return data;
}

// ---------------------------------------------------------------- analyzer
function pythonBin(): string {
    return process.env.GENERIC_CHARACTERS_PYTHON || 'python3';
}

function runAnalyzer(script: string): Promise<Story> {
    return new Promise((resolve, reject) => {
        const child = spawn(pythonBin(), [ANALYZER], { cwd: SERVICE_DIR });
        let out = '';
        let err = '';
        const killer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('انتهت مهلة تحليل السكربت')); }, 60_000);
        child.stdout.on('data', (d) => { out += String(d); });
        child.stderr.on('data', (d) => { err += String(d); });
        child.stdin.write(script);
        child.stdin.end();
        child.on('error', (e) => { clearTimeout(killer); reject(new Error(`تعذّر تشغيل محلل السكربت: ${e.message}`)); });
        child.on('close', (code) => {
            clearTimeout(killer);
            if (code !== 0) {
                reject(new Error(`فشل محلل السكربت: ${err.slice(-400) || `exit ${code}`}`));
                return;
            }
            try {
                resolve(JSON.parse(out) as Story);
            } catch {
                reject(new Error('ناتج محلل السكربت غير صالح'));
            }
        });
    });
}

// ---------------------------------------------------------------- render job
type Job = {
    state: 'idle' | 'running' | 'done' | 'error'; msg: string; file: string; log: string;
    stages: string[]; durationSec: number;
};
const job: Job = { state: 'idle', msg: '', file: '', log: '', stages: [], durationSec: 0 };

function runRender(storyFile: string, useTts: boolean, voice: string): void {
    job.state = 'running'; job.msg = 'جارٍ إنتاج الفيديو...'; job.file = ''; job.log = ''; job.durationSec = 0;
    job.stages = [
        'تجهيز الشخصيات والمراجع البصرية', 'رسم المشاهد',
        useTts ? 'توليد التعليق الصوتي' : 'تخطي الصوت (صامت)',
        'تركيب المشاهد والترجمة', 'التحقق من ملف الفيديو',
    ];
    const out = path.join(OUT_DIR, 'short.mp4');
    // enforce the motion QA gate so a "cinematic" render that stayed frozen
    // fails loudly instead of silently shipping a static video
    const args = [MAKE_VIDEO, '--story', path.join(STORIES_DIR, storyFile), '--out', out, '--min-motion', '0.35'];
    if (useTts) args.push('--tts', '--voice', voice || VOICES[0]);
    const child = spawn(pythonBin(), args, { cwd: SERVICE_DIR });
    let log = '';
    const killer = setTimeout(() => { child.kill('SIGKILL'); }, 20 * 60 * 1000);
    child.stdout.on('data', (d) => { log += String(d); });
    child.stderr.on('data', (d) => { log += String(d); });
    child.on('error', (err) => {
        clearTimeout(killer);
        job.state = 'error'; job.msg = `تعذّر تشغيل Python: ${err.message}`; job.log = log;
    });
    child.on('close', (code) => {
        clearTimeout(killer);
        job.log = log.slice(-4000);
        let ok = false;
        try { ok = code === 0 && fs.existsSync(out) && fs.statSync(out).size > 10000; } catch { ok = false; }
        if (!ok) {
            job.state = 'error'; job.msg = 'حدث خطأ أثناء الإنتاج، راجع السجل أسفل الصفحة';
            return;
        }
        // verify the file is playable before calling it done
        const probe = spawn('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out]);
        let pout = '';
        probe.stdout.on('data', (d) => { pout += String(d); });
        probe.on('error', () => {
            job.state = 'error'; job.msg = 'تعذّر التحقق من ملف الفيديو (ffprobe غير متاح)';
        });
        probe.on('close', (pcode) => {
            const dur = parseFloat(pout.trim());
            if (pcode === 0 && Number.isFinite(dur) && dur > 0) {
                job.state = 'done';
                job.durationSec = dur;
                job.msg = `اكتمل الفيديو بنجاح (المدة ${dur.toFixed(1)} ثانية) — الملف صالح وقابل للتشغيل`;
                job.file = 'short.mp4';
            } else {
                job.state = 'error'; job.msg = 'أُنتج ملف لكن مدته غير صالحة، راجع السجل';
            }
        });
    });
}

// ---------------------------------------------------------------- HTML page
function opts(map: Record<string, string>, selected = ''): string {
    return Object.entries(map)
        .map(([k, v]) => `<option value="${esc(k)}"${k === selected ? ' selected' : ''}>${esc(v)}</option>`)
        .join('');
}
function optsList(list: string[], selected = '', emptyLabel = ''): string {
    const head = emptyLabel ? `<option value="">${esc(emptyLabel)}</option>` : '';
    return head + list.map((v) => `<option value="${esc(v)}"${v === selected ? ' selected' : ''}>${esc(v)}</option>`).join('');
}

function charEditor(ch: Record<string, unknown>): string {
    const g = (k: string) => String(ch[k] ?? '');
    return `
    <div class="char" data-char>
      <img class="charprev" alt="معاينة الشخصية">
      <div class="charfields">
        <label>الشخصية <select data-f="base">${opts(BASES, g('base') || 'man')}</select></label>
        <label>الدور الجاهز <select data-f="role">${opts(ROLES, g('role'))}</select></label>
        <label>الملابس <select data-f="outfit">${optsList(OUTFITS, g('outfit'), 'افتراضي حسب الشخصية/الدور')}</select></label>
        <label>غطاء الرأس <select data-f="headwear">${opts(HEADWEARS, g('headwear'))}</select></label>
        <label>التعبير <select data-f="expression">${opts(EXPRESSIONS, g('expression') || 'neutral')}</select></label>
        <label>الوضعية <select data-f="pose">${opts(POSES, g('pose') || 'stand')}</select></label>
        <label>الشعر <select data-f="hair_style">${optsList(Object.keys(HAIR_STYLES), g('hair_style'), 'افتراضي')}</select></label>
        <label>لون الشعر <select data-f="hair_color">${optsList(HAIR_COLORS, g('hair_color'), 'افتراضي')}</select></label>
        <label>البشرة <select data-f="skin">${optsList(SKINS, g('skin'), 'افتراضي')}</select></label>
        <label class="chk"><input type="checkbox" data-f="beard"${ch.beard ? ' checked' : ''}> لحية</label>
        <label class="chk"><input type="checkbox" data-f="flip"${ch.flip ? ' checked' : ''}> عكس أفقي</label>
        <button type="button" class="danger" data-remove-char="1">حذف الشخصية</button>
      </div>
    </div>`;
}

function sceneEditor(si: number, sc: Scene): string {
    const chars = Array.isArray(sc.characters) && sc.characters.length ? sc.characters : [{ base: 'man' }];
    const dur = sc.duration_sec ? `${sc.duration_sec} ث` : '';
    return `
    <section class="scene" data-scene>
      <div class="scenehead">
        <strong>المشهد ${si + 1}</strong>
        <span class="dur">⏱ <span data-dur="${esc(sc.duration_sec ?? '')}">${esc(dur)}</span></span>
        <span>
          <button type="button" data-move="-1">↑ فوق</button>
          <button type="button" data-move="1">↓ تحت</button>
          <button type="button" class="danger" data-remove-scene="1">حذف المشهد</button>
        </span>
      </div>
      <label>وصف الحدث <textarea data-f="description" rows="2">${esc(sc.description ?? '')}</textarea></label>
      <label>نص الشاشة (الترجمة) <textarea data-f="text" rows="2">${esc(sc.text ?? '')}</textarea></label>
      <label>نص التعليق الصوتي <textarea data-f="narration" rows="2">${esc(sc.narration ?? '')}</textarea></label>
      <input type="hidden" data-keep value="${esc(JSON.stringify({ env: sc.env || '', shots: sc.shots || [], characters: (sc.characters || []).map((c) => ({ ref_id: (c as Record<string, unknown>).ref_id || '' })) }))}">
      <div class="chars">${chars.map((c) => charEditor(c as Record<string, unknown>)).join('')}</div>
      <button type="button" data-add-char="1">+ إضافة شخصية لهذا المشهد</button>
      <div class="scene-preview">
        <button type="button" data-scene-preview="1">▶ معاينة متحركة للمشهد</button>
        <span class="hint">${sc.shots && sc.shots.length ? `${sc.shots.length} لقطة سينمائية — المعاينة تولّد مقطعًا قصيرًا من اللقطات الحالية كما ستظهر في الفيديو` : 'هذا المشهد بلا لقطات سينمائية (يُنتج كصورة ثابتة) — أعد تحليل السكربت لإنشاء اللقطات'}</span>
      </div>
      <video class="scenevideo hidden" controls muted loop playsinline preload="none"></video>
    </section>`;
}

function castCard(m: CastMember): string {
    const cfg: Record<string, unknown> = { base: m.base || 'man' };
    for (const k of ['role', 'outfit', 'headwear', 'hair_style', 'hair_color', 'skin', 'beard', 'beard_color']) {
        const v = (m as Record<string, unknown>)[k];
        if (v !== undefined && v !== '' && v !== false) cfg[k] = v;
    }
    const meta = [BASES[m.base || 'man'] || '', ROLES[m.role || ''] || '', m.age_hint || ''].filter(Boolean).join(' · ');
    return `
    <div class="castcard" data-cast="${esc(m.id || '')}">
      <img class="castprev" src="/generic-characters/charpreview?cfg=${esc(JSON.stringify(cfg))}" alt="مرجع ${esc(m.name || '')}" loading="lazy">
      <div class="castinfo">
        <strong>${esc(m.name || '')}</strong>
        <div class="hint">${esc(meta)}</div>
        ${m.notes ? `<div class="hint">${esc(m.notes)}</div>` : ''}
      </div>
    </div>`;
}

function pageHtml(story: Story = DEFAULT_STORY, currentFile = '', message = '', scriptText = SAMPLE_SCRIPT, step = 1, cspNonce = ''): string {
    const cast = Array.isArray(story.characters) ? story.characters : [];
    const scenesHtml = (story.scenes ?? []).map((sc, i) => sceneEditor(i, sc)).join('');
    const castHtml = cast.map(castCard).join('');
    const storiesOpts = listStories()
        .map((s) => `<option value="${esc(s.file)}"${s.file === currentFile ? ' selected' : ''}>${esc(s.title)} (${esc(s.file)})</option>`)
        .join('');
    const voicesOpts = VOICES.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
    const saveName = currentFile && !currentFile.includes('/') ? currentFile.replace(/\.json$/, '') : 'mystory';
    const dataJson = JSON.stringify({ BASES, ROLES, EXPRESSIONS, POSES, HEADWEARS, HAIR_STYLES, OUTFITS, HAIR_COLORS, SKINS });
    const stagesHtml = job.stages.length
        ? `<ol class="stages">${job.stages.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : '';
    const stepCls = (n: number) => (step >= n ? ' on' : '');
    return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>استوديو الشخصيات العامة — لوحة التحكم</title>
<style>
  *{box-sizing:border-box}
  body{font-family:system-ui,sans-serif;background:#16121f;color:#f3efe6;margin:0;padding:14px}
  h1{font-size:21px} h2{font-size:16px;margin-top:22px}
  label{display:block;margin:8px 0;font-size:14px}
  input,select,textarea{width:100%;margin-top:4px;padding:10px;border-radius:8px;border:1px solid #4a4066;background:#241d38;color:#fff;font-size:15px}
  button{padding:11px 16px;border-radius:10px;border:0;background:#6c4fd8;color:#fff;font-size:15px;margin:4px 2px;cursor:pointer;min-height:44px}
  button.danger{background:#a33} button.primary{background:#1d9e75;font-size:17px;padding:13px 20px;width:100%}
  button.analyze{background:#2f6fd8;font-size:17px;padding:13px 20px;width:100%}
  .scene{background:#201a33;border:1px solid #3d3358;border-radius:12px;padding:12px;margin:14px 0}
  .scene-preview{margin-top:10px} .scenevideo{display:block;width:200px;max-width:60vw;margin-top:8px;border-radius:10px}
  .scenehead{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
  .dur{color:#b9aed6;font-size:13px}
  .char{display:flex;gap:10px;background:#191327;border-radius:10px;padding:10px;margin:10px 0}
  .charprev{width:92px;height:166px;object-fit:contain;background:#282040;border-radius:8px}
  .charfields{flex:1} .chk{display:inline-block;margin-left:12px}
  .chk input{width:auto} .msg{background:#2c4a3a;padding:10px;border-radius:8px;margin:10px 0}
  .err{background:#5a2430;padding:10px;border-radius:8px;margin:10px 0;white-space:pre-wrap}
  .row{display:flex;gap:8px;flex-wrap:wrap;align-items:end} .row>div{flex:1;min-width:140px}
  pre.log{background:#0d0a16;padding:10px;border-radius:8px;overflow:auto;font-size:12px;direction:ltr;text-align:left}
  .hint{color:#b9aed6;font-size:13px} a.back{color:#8affc1}
  .steps{display:flex;gap:6px;margin:12px 0}
  .step{flex:1;text-align:center;padding:8px 4px;border-radius:8px;background:#241d38;color:#b9aed6;font-size:13px}
  .step.on{background:#6c4fd8;color:#fff;font-weight:bold}
  .castwrap{display:flex;gap:10px;overflow-x:auto;padding:6px 0}
  .castcard{display:flex;gap:8px;background:#201a33;border:1px solid #3d3358;border-radius:10px;padding:8px;min-width:210px;align-items:center}
  .castprev{width:56px;height:100px;object-fit:contain;background:#282040;border-radius:8px}
  details{background:#1d1830;border:1px solid #3d3358;border-radius:10px;padding:10px;margin:12px 0}
  summary{cursor:pointer;font-weight:bold;padding:4px}
  ol.stages{margin:8px 0;padding-right:22px}
  .hidden{display:none}
</style>
</head>
<body>
<p><a class="back" href="/dashboard">← العودة إلى لوحة تحكم VideoAI</a></p>
<h1>🎬 استوديو الشخصيات العامة</h1>
<div class="steps">
  <div class="step${stepCls(1)}">١ السكربت</div>
  <div class="step${stepCls(2)}">٢ تحليل المشاهد</div>
  <div class="step${stepCls(3)}">٣ مراجعة الشخصيات والمشاهد</div>
  <div class="step${stepCls(4)}">٤ إنتاج الفيديو</div>
</div>
<p class="hint">مسار مستقل داخل لوحة التحكم: الصق السكربت كاملًا واضغط زر التحليل: سيقسّمه النظام تلقائيًا إلى مشاهد ويستخرج الشخصيات، ثم تراجع وتضغط «أنشئ الفيديو كاملًا». لا يؤثر هذا القسم على بقية المشروع.</p>
${message ? `<div class="msg">${esc(message)}</div>` : ''}

<h2>١) السكربت</h2>
<form method="post" action="/generic-characters/analyze" id="analyzeForm">
  <label>عنوان الفيديو
    <input name="title" value="${esc(story.title ?? '')}"></label>
  <label>السكربت الكامل (الصق القصة هنا)
    <textarea name="script" rows="10" placeholder="الصق قصتك كاملة هنا…">${esc(scriptText)}</textarea></label>
  <details>
    <summary>إعدادات اختيارية</summary>
    <label>نسبة الفيديو
      <select name="aspect"><option value="9:16" selected>عمودي 9:16 (شورت)</option><option value="16:9">أفقي 16:9</option></select></label>
    <label>أسلوب الرسم
      <select name="style"><option value="flat" selected>مسطّح (المحرك الحالي)</option></select></label>
    <label>لغة السكربت
      <select name="lang"><option value="ar" selected>العربية</option></select></label>
    <label>المدة المستهدفة بالثواني (تؤثر في تقسيم المشاهد تقريبًا)
      <input name="target_seconds" type="number" min="10" max="600" value="45"></label>
    <p class="hint">ملاحظة: محرك الإنتاج الحالي يرندر عموديًا 9:16 فقط وبأسلوب مسطّح؛ بقية الخيارات محفوظة للواجهة ولا تغيّر المحرك حاليًا.</p>
  </details>
  <button type="submit" class="analyze">🔍 حلّل السكربت وأنشئ المشاهد</button>
</form>

<div id="reviewBlock" class="${step < 2 ? 'hidden' : ''}">
<h2>٢ + ٣) الشخصيات المستخرجة والمشاهد (راجع وعدّل)</h2>
<div class="castwrap">${castHtml || '<span class="hint">لا توجد شخصيات مستخرجة بعد — حلّل السكربت أولًا.</span>'}</div>

<h2>فتح قصة محفوظة أو مثال (الوضع المتقدم اليدوي)</h2>
<form method="get" action="/generic-characters">
  <div class="row">
    <div><select name="open">${storiesOpts}</select></div>
    <div><button type="submit">فتح القصة</button></div>
  </div>
</form>

<h2>حذف قصة محفوظة</h2>
<p class="hint">يحذف ملف القصة المحددة فقط من مجلد <span dir="ltr">stories/</span>. لا تُحذف الأمثلة الجاهزة ولا أي ملفات أخرى. اكتب اسم الملف كما هو في خانة التأكيد ثم اضغط الزر.</p>
<form method="post" action="/generic-characters/delete" id="deleteForm">
  <div class="row">
    <div><select name="deletefile" id="deleteFileSel">${storiesOpts}</select></div>
    <div><input name="confirm" id="deleteConfirm" placeholder="اكتب اسم الملف للتأكيد" autocomplete="off"></div>
    <div><button type="submit" class="danger" id="deleteBtn">حذف القصة بالكامل</button></div>
  </div>
</form>
<script nonce="${esc(cspNonce)}">
document.getElementById('deleteForm').addEventListener('submit', function (e) {
  var sel = document.getElementById('deleteFileSel');
  var conf = document.getElementById('deleteConfirm').value.trim();
  var f = sel.value;
  if (conf !== f) { e.preventDefault(); alert('اكتب اسم الملف كما هو (' + f + ') للتأكيد على الحذف.'); return; }
  if (!confirm('حذف القصة «' + f + '» نهائيًا؟ لا يمكن التراجع.')) e.preventDefault();
});
</script>

<form method="post" action="/generic-characters/save" id="storyForm">
  <input type="hidden" name="storyjson" id="storyjsonField" value="">
  <input type="hidden" name="castjson" id="castField" value="${esc(JSON.stringify(story.characters ?? []))}">
  <h2>بيانات القصة</h2>
  <label>اسم ملف الحفظ (بدون .json)
    <input name="savename" value="${esc(saveName)}"></label>
  <label>عنوان الفيديو
    <input name="title2" value="${esc(story.title ?? '')}"></label>
  <label>سطر فرعي تحت العنوان
    <input name="subtitle" value="${esc(story.subtitle ?? '')}"></label>

  <h2>المشاهد</h2>
  <div id="scenes">${scenesHtml}</div>
  <button type="button" id="addSceneBtn">+ إضافة مشهد جديد</button>

  <h2>٤) إنتاج الفيديو</h2>
  <label class="chk"><input type="checkbox" name="tts" checked> توليد تعليق صوتي عربي تلقائيًا (Edge-TTS)</label>
  <label>الصوت <select name="voice">${voicesOpts}</select></label>
  <p>
    <button type="submit" name="action" value="save">حفظ القصة فقط</button>
    <button type="submit" name="action" value="render" class="primary">🎬 أنشئ الفيديو كاملًا</button>
  </p>
</form>
</div>

<h2>حالة الإنتاج</h2>
<div>
  <p>الحالة: <strong>${esc(job.state)}</strong> — ${esc(job.msg)}</p>
  ${stagesHtml}
  ${job.file ? '<p><a href="/generic-characters/download" style="color:#8affc1;font-size:17px">⬇ تنزيل الفيديو short.mp4</a></p>' : ''}
  ${job.log ? `<pre class="log">${esc(job.log)}</pre>` : ''}
  <form method="get" action="/generic-characters"><button type="submit">تحديث الصفحة</button></form>
</div>

<script nonce="${esc(cspNonce)}">
const OPTS = ${dataJson};
const BASES = OPTS.BASES, ROLES = OPTS.ROLES, EXPRESSIONS = OPTS.EXPRESSIONS,
      POSES = OPTS.POSES, HEADWEARS = OPTS.HEADWEARS, HAIR_STYLES = OPTS.HAIR_STYLES,
      OUTFITS = OPTS.OUTFITS, HAIR_COLORS = OPTS.HAIR_COLORS, SKINS = OPTS.SKINS;
function opts(map, sel, emptyLabel){
  let h = "";
  if (emptyLabel) h += '<option value="">' + emptyLabel + '</option>';
  for (const k in map) h += '<option value="' + k + '"' + (k===sel?' selected':'') + '>' + map[k] + '</option>';
  return h;
}
function optsList(list, sel, emptyLabel){
  let h = "";
  if (emptyLabel) h += '<option value="">' + emptyLabel + '</option>';
  for (const v of list) h += '<option value="' + v + '"' + (v===sel?' selected':'') + '>' + v + '</option>';
  return h;
}
function charHTML(){ return \`
  <div class="char" data-char>
    <img class="charprev" alt="معاينة الشخصية">
    <div class="charfields">
      <label>الشخصية <select data-f="base">\${opts(BASES,'man')}</select></label>
      <label>الدور الجاهز <select data-f="role">\${opts(ROLES,'')}</select></label>
      <label>الملابس <select data-f="outfit">\${optsList(OUTFITS,'','افتراضي حسب الشخصية/الدور')}</select></label>
      <label>غطاء الرأس <select data-f="headwear">\${opts(HEADWEARS,'')}</select></label>
      <label>التعبير <select data-f="expression">\${opts(EXPRESSIONS,'neutral')}</select></label>
      <label>الوضعية <select data-f="pose">\${opts(POSES,'stand')}</select></label>
      <label>الشعر <select data-f="hair_style">\${optsList(Object.keys(HAIR_STYLES),'','افتراضي')}</select></label>
      <label>لون الشعر <select data-f="hair_color">\${optsList(HAIR_COLORS,'','افتراضي')}</select></label>
      <label>البشرة <select data-f="skin">\${optsList(SKINS,'','افتراضي')}</select></label>
      <label class="chk"><input type="checkbox" data-f="beard"> لحية</label>
      <label class="chk"><input type="checkbox" data-f="flip"> عكس أفقي</label>
      <button type="button" class="danger" data-remove-char="1">حذف الشخصية</button>
    </div>
  </div>\`; }
function sceneHTML(){ return \`
  <section class="scene" data-scene>
    <div class="scenehead"><strong>مشهد جديد</strong>
      <span>
        <button type="button" data-move="-1">↑ فوق</button>
        <button type="button" data-move="1">↓ تحت</button>
        <button type="button" class="danger" data-remove-scene="1">حذف المشهد</button>
      </span>
    </div>
    <label>وصف الحدث <textarea data-f="description" rows="2"></textarea></label>
    <label>نص الشاشة (الترجمة) <textarea data-f="text" rows="2"></textarea></label>
    <label>نص التعليق الصوتي <textarea data-f="narration" rows="2"></textarea></label>
    <div class="chars">\${charHTML()}</div>
    <button type="button" data-add-char="1">+ إضافة شخصية لهذا المشهد</button>
  </section>\`; }
function addScene(){ document.getElementById('scenes').insertAdjacentHTML('beforeend', sceneHTML()); renumber(); refreshAllPreviews(); }
function addChar(btn){
  const wrap = btn.parentElement.querySelector('.chars');
  if (wrap.children.length >= 4) { alert('الحد الأقصى 4 شخصيات في المشهد الواحد'); return; }
  wrap.insertAdjacentHTML('beforeend', charHTML());
  refreshPreview(wrap.lastElementChild);
}
function removeScene(btn){ btn.closest('[data-scene]').remove(); renumber(); }
function removeChar(btn){ btn.closest('[data-char]').remove(); }
function moveScene(btn, dir){
  const s = btn.closest('[data-scene]');
  if (dir < 0 && s.previousElementSibling) s.parentElement.insertBefore(s, s.previousElementSibling);
  if (dir > 0 && s.nextElementSibling) s.parentElement.insertBefore(s.nextElementSibling, s);
  renumber();
}
function renumber(){
  document.querySelectorAll('[data-scene]').forEach((s,i)=>{
    const h = s.querySelector('.scenehead strong'); if (h) h.textContent = 'المشهد ' + (i+1);
  });
}
function collectChar(el){
  const o = {};
  el.querySelectorAll('[data-f]').forEach(f=>{
    if (f.type === 'checkbox') { if (f.checked) o[f.dataset.f] = true; }
    else if (f.value !== '') o[f.dataset.f] = f.value;
  });
  if (!o.base) o.base = 'man';
  return o;
}
function refreshPreview(charEl){
  const img = charEl.querySelector('.charprev'); if (!img) return;
  const cfg = collectChar(charEl);
  img.src = '/generic-characters/charpreview?cfg=' + encodeURIComponent(JSON.stringify(cfg));
}
function refreshAllPreviews(){ document.querySelectorAll('[data-char]').forEach(refreshPreview); }
function previewScene(btn){
  const sec = btn.closest('[data-scene]');
  const vid = sec.querySelector('.scenevideo');
  const hint = sec.querySelector('.scene-preview .hint');
  if (!vid) return;
  if (!vid.classList.contains('hidden') && vid.src) { vid.play(); return; }
  btn.disabled = true;
  if (hint) hint.textContent = 'جارٍ توليد المعاينة المتحركة… قد تستغرق ثوانٍ على الهاتف.';
  const sc = {};
  sec.querySelectorAll(':scope > label textarea').forEach(t=>{ sc[t.dataset.f] = t.value; });
  const durEl = sec.querySelector('[data-dur]');
  if (durEl && durEl.dataset.dur) sc.duration_sec = parseFloat(durEl.dataset.dur);
  // carry director shots/env + ref_ids exactly like the save path, so the
  // preview renders the same shots that will be saved
  const keep = sec.querySelector('[data-keep]');
  if (keep && keep.value) {
    try {
      const kept = JSON.parse(keep.value);
      if (kept.env) sc.env = kept.env;
      if (Array.isArray(kept.shots) && kept.shots.length) sc.shots = kept.shots;
      if (Array.isArray(kept.characters)) {
        sec.querySelectorAll('[data-char]').forEach((cEl, ci)=>{
          const orig = kept.characters[ci];
          if (orig && orig.ref_id) cEl.dataset.refId = orig.ref_id;
        });
      }
    } catch (err) {}
  }
  sc.characters = [];
  sec.querySelectorAll('[data-char]').forEach(c=>{
    const cc = collectChar(c);
    if (c.dataset.refId) cc.ref_id = c.dataset.refId;
    sc.characters.push(cc);
  });
  const payload = { story: {
    title: document.querySelector('[name="title2"]').value,
    subtitle: document.querySelector('[name="subtitle"]').value,
    palette: ${JSON.stringify(DEFAULT_PALETTE)},
    characters: [], scenes: [sc], meta: {}
  }};
  try { payload.story.characters = JSON.parse((document.getElementById('castField')||{}).value || '[]'); } catch (err) {}
  try { payload.story.meta = { director: sc.shots && sc.shots.length ? 'shots-v1' : '' }; } catch (err) {}
  fetch('/generic-characters/scenepreview', {
    method: 'POST',
    headers: {'Content-Type':'application/json'},
    body: JSON.stringify(payload)
  }).then(async r=>{
    if (!r.ok) throw new Error(await r.text());
    const blob = await r.blob();
    vid.src = URL.createObjectURL(blob);
    vid.classList.remove('hidden');
    vid.load();
    vid.play().catch(()=>{});
    if (hint) hint.textContent = 'معاينة متحركة من لقطات المشهد الحالية (تُحفظ اللقطات كما هي عند الحفظ).';
  }).catch(err=>{
    if (hint) hint.textContent = 'تعذّر توليد المعاينة: ' + err.message;
  }).finally(()=>{ btn.disabled = false; });
}
document.addEventListener('change', e=>{
  const c = e.target.closest('[data-char]');
  if (c) refreshPreview(c);
});
document.getElementById('storyForm').addEventListener('submit', e=>{
  const scenes = [];
  document.querySelectorAll('[data-scene]').forEach(s=>{
    const sc = {};
    s.querySelectorAll(':scope > label textarea').forEach(t=>{ sc[t.dataset.f] = t.value; });
    const durEl = s.querySelector('[data-dur]');
    if (durEl && durEl.dataset.dur) sc.duration_sec = parseFloat(durEl.dataset.dur);
    // preserve director shots/env + character ref_ids exactly as analyzed,
    // so saving never silently downgrades a cinematic scene to static
    const keep = s.querySelector('[data-keep]');
    if (keep && keep.value) {
      try {
        const kept = JSON.parse(keep.value);
        if (kept.env) sc.env = kept.env;
        if (Array.isArray(kept.shots) && kept.shots.length) sc.shots = kept.shots;
        if (Array.isArray(kept.characters)) {
          const byIndex = kept.characters;
          s.querySelectorAll('[data-char]').forEach((cEl, ci)=>{
            const orig = byIndex[ci];
            if (orig && orig.ref_id) cEl.dataset.refId = orig.ref_id;
          });
        }
      } catch (err) {}
    }
    sc.characters = [];
    s.querySelectorAll('[data-char]').forEach(c=>{
      const cc = collectChar(c);
      if (c.dataset.refId) cc.ref_id = c.dataset.refId;
      sc.characters.push(cc);
    });
    scenes.push(sc);
  });
  if (!scenes.length) {
    e.preventDefault();
    alert('لا توجد مشاهد لحفظها: حلّل السكربت أولًا أو أضف مشهدًا، ثم حاول مرة أخرى.');
    return;
  }
  const data = {
    title: document.querySelector('[name="title2"]').value,
    subtitle: document.querySelector('[name="subtitle"]').value,
    palette: ${JSON.stringify(DEFAULT_PALETTE)},
    characters: [],
    scenes: scenes
  };
  try { data.characters = JSON.parse((document.getElementById('castField')||{}).value || '[]'); } catch (err) {}
  const field = document.getElementById('storyjsonField');
  if (field) field.value = JSON.stringify(data);
});
document.getElementById('storyForm').addEventListener('click', e=>{
  const mv = e.target.closest('[data-move]');
  if (mv) { moveScene(mv, parseInt(mv.dataset.move, 10)); return; }
  if (e.target.closest('[data-remove-scene]')) { removeScene(e.target.closest('[data-remove-scene]')); return; }
  if (e.target.closest('[data-remove-char]')) { removeChar(e.target.closest('[data-remove-char]')); return; }
  const ac = e.target.closest('[data-add-char]');
  if (ac) { addChar(ac); return; }
  const pv = e.target.closest('[data-scene-preview]');
  if (pv) { previewScene(pv); return; }
});
const addSceneBtn = document.getElementById('addSceneBtn');
if (addSceneBtn) addSceneBtn.addEventListener('click', ()=>{ addScene(); });
renumber();
refreshAllPreviews();
</script>
</body>
</html>`;
}

// ---------------------------------------------------------------- router
const router = Router();

router.get('/', (req: Request, res: Response) => {
    const open = typeof req.query.open === 'string' ? req.query.open : '';
    if (open) {
        try {
            const rel = open.includes('/') ? open : `stories/${open}`;
            const story = JSON.parse(fs.readFileSync(resolveStoryPath(rel), 'utf8')) as Story;
            res.type('html').send(pageHtml(story, open, '', storyScriptText(story), 2, String(res.locals.cspNonce ?? '')));
            return;
        } catch (e) {
            res.type('html').send(pageHtml(DEFAULT_STORY, '', `تعذّر فتح الملف: ${(e as Error).message}`, SAMPLE_SCRIPT, 1, String(res.locals.cspNonce ?? '')));
            return;
        }
    }
    res.type('html').send(pageHtml(DEFAULT_STORY, '', '', SAMPLE_SCRIPT, 1, String(res.locals.cspNonce ?? '')));
});

router.post('/delete', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const nonce = String(res.locals.cspNonce ?? '');
    const file = String(body.deletefile ?? '');
    try {
        const deleted = deleteStory(file, String(body.confirm ?? ''));
        res.type('html').send(pageHtml(
            DEFAULT_STORY, '',
            `تم حذف القصة ${deleted} نهائيًا من مجلد stories/. بقيت بقية القصص كما هي.`,
            SAMPLE_SCRIPT, 1, nonce,
        ));
    } catch (e) {
        res.status(400).type('html').send(pageHtml(
            DEFAULT_STORY, '',
            `تعذّر الحذف: ${(e as Error).message} — لم يُحذف أي ملف.`,
            SAMPLE_SCRIPT, 1, nonce,
        ));
    }
});

router.post('/analyze', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const script = String(body.script ?? '');
    if (!script.trim()) {
        res.status(400).type('html').send(pageHtml(DEFAULT_STORY, '', 'السكربت فارغ: الصق نص القصة أولًا.', script, 1, String(res.locals.cspNonce ?? '')));
        return;
    }
    try {
        const story = await runAnalyzer(script);
        if (String(body.title ?? '').trim()) story.title = String(body.title);
        res.type('html').send(pageHtml(
            story, '',
            `تم تحليل السكربت: ${(story.scenes ?? []).length} مشهدًا و${(story.characters ?? []).length} شخصية. راجع البطاقات بالأسفل ثم اضغط «أنشئ الفيديو كاملًا».`,
            script, 3, String(res.locals.cspNonce ?? ''),
        ));
    } catch (e) {
        res.status(400).type('html').send(pageHtml(
            DEFAULT_STORY, '', `تعذّر تحليل السكربت: ${(e as Error).message}`, script, 1, String(res.locals.cspNonce ?? ''),
        ));
    }
});

router.get('/charpreview', (req: Request, res: Response) => {
    let cfg: Record<string, unknown> = {};
    try { cfg = JSON.parse(String(req.query.cfg ?? '{}')) as Record<string, unknown>; } catch { cfg = {}; }
    const keys = ['base', 'role', 'outfit', 'headwear', 'expression', 'pose', 'hair_style', 'hair_color', 'skin', 'beard', 'beard_color', 'flip'];
    const clean: Record<string, unknown> = {};
    for (const k of keys) if (cfg[k] !== undefined) clean[k] = cfg[k];
    const child = spawn(pythonBin(), ['-c', PREVIEW_SCRIPT], { cwd: SERVICE_DIR });
    let out = Buffer.alloc(0);
    let err = '';
    child.stdout.on('data', (d) => { out = Buffer.concat([out, d as Buffer]); });
    child.stderr.on('data', (d) => { err += String(d); });
    child.stdin.write(JSON.stringify(clean));
    child.stdin.end();
    child.on('error', () => { res.status(500).type('text/plain').send('preview failed'); });
    child.on('close', (code) => {
        if (code === 0 && out.length > 100) {
            res.type('png').send(out);
        } else {
            res.status(500).type('text/plain').send(`preview failed: ${err.slice(-300)}`);
        }
    });
});

// Animated per-scene preview: renders the scene's current cinematic shots
// (exactly as they will appear in the final video) into a short silent MP4.
// The browser sends the whole edited story; we render only the requested
// scene index. Scenes without shots fall back to the legacy static frame,
// still as a (static) clip so the button never dead-ends.
router.post('/scenepreview', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const storyIn = (body.story ?? {}) as Story;
    const scenes = Array.isArray(storyIn.scenes) ? storyIn.scenes : [];
    // the browser sends exactly the one edited scene to preview
    const scene = scenes[0];
    if (!scene) {
        res.status(400).type('text/plain').send('لا يوجد مشهد للمعاينة');
        return;
    }
    // Re-attach director shots: the browser form does not carry them, so the
    // preview re-directs from the scene text with the same director rules.
    const previewStory: Story = {
        title: storyIn.title || 'معاينة',
        subtitle: storyIn.subtitle || '',
        palette: storyIn.palette,
        characters: Array.isArray(storyIn.characters) ? storyIn.characters : [],
        scenes: [{ ...scene, duration_sec: scene.duration_sec || 4 }],
    };
    const payload = JSON.stringify({ story: previewStory });
    const child = spawn(pythonBin(), ['-c', SCENE_PREVIEW_SCRIPT], { cwd: SERVICE_DIR });
    const chunks: Buffer[] = [];
    let err = '';
    const killer = setTimeout(() => { child.kill('SIGKILL'); }, 180_000);
    child.stdout.on('data', (d) => { chunks.push(d as Buffer); });
    child.stderr.on('data', (d) => { err += String(d); });
    child.stdin.write(payload);
    child.stdin.end();
    child.on('error', () => { clearTimeout(killer); res.status(500).type('text/plain').send('scene preview failed to start'); });
    child.on('close', (code) => {
        clearTimeout(killer);
        const out = Buffer.concat(chunks);
        if (code === 0 && out.length > 5000) {
            res.type('mp4').send(out);
        } else {
            res.status(500).type('text/plain').send(`scene preview failed: ${err.slice(-300)}`);
        }
    });
});

router.get('/download', (_req: Request, res: Response) => {
    const p = path.join(OUT_DIR, 'short.mp4');
    if (fs.existsSync(p)) {
        res.download(p, 'short.mp4');
    } else {
        res.status(404).type('html').send(pageHtml(DEFAULT_STORY, '', 'لا يوجد فيديو جاهز بعد. أنتج الفيديو أولًا.', SAMPLE_SCRIPT, 1, String(res.locals.cspNonce ?? '')));
    }
});

router.post('/save', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const nonce = String(res.locals.cspNonce ?? '');
    const raw = String(body.storyjson ?? '').trim();
    const fail = (msg: string) => {
        res.status(400).type('html').send(pageHtml(
            DEFAULT_STORY, '',
            `تعذّر الحفظ: ${msg} لم تُفقد بياناتك: أعد تحليل السكربت ثم اضغط الحفظ مرة أخرى، أو حدّث الصفحة وجرّب من جديد.`,
            SAMPLE_SCRIPT, 3, nonce,
        ));
    };
    if (!raw) {
        fail('لم تصل بيانات القصة من المتصفح (الحقل المخفي فارغ). حدّث الصفحة ثم جرّب الحفظ مرة أخرى.');
        return;
    }
    let data: Story;
    try {
        data = JSON.parse(raw) as Story;
    } catch {
        fail('بيانات القصة المرسلة غير صالحة (JSON تالف). حدّث الصفحة وجرّب مرة أخرى.');
        return;
    }
    try {
        // upgrade legacy stories (no shots/env or missing cast) with the
        // same director the analyzer uses, so the saved file is cinematic
        data = directStory(data);
        const fname = saveStory(String(body.savename ?? 'mystory'), data);
        if (body.action === 'render') {
            if (job.state === 'running') {
                res.type('html').send(pageHtml(data, fname, 'يوجد إنتاج جارٍ بالفعل، انتظر اكتماله ثم حدّث الصفحة.', storyScriptText(data), 4, nonce));
                return;
            }
            runRender(fname, body.tts === 'on' || body.tts === 'true', String(body.voice ?? ''));
            res.type('html').send(pageHtml(data, fname, 'تم حفظ القصة وبدأ إنتاج الفيديو في الخلفية. حدّث الصفحة بعد قليل لمتابعة الحالة وتنزيل الفيديو.', storyScriptText(data), 4, nonce));
            return;
        }
    } catch (e) {
        fail((e as Error).message);
    }
});

const PREVIEW_SCRIPT = `
import sys, json
sys.path.insert(0, ".")
from characters import draw_character, BASE_CHARACTERS, ROLE_COSTUMES
from PIL import Image
from io import BytesIO
cfg = json.loads(sys.stdin.read() or "{}")
base = dict(BASE_CHARACTERS.get(cfg.get("base", "man"), BASE_CHARACTERS["man"]))
role = cfg.get("role")
if role and role in ROLE_COSTUMES:
    base.update(ROLE_COSTUMES[role])
for k in ("outfit","hair_style","hair_color","skin","expression","headwear","beard","beard_color","pose"):
    if k in cfg and cfg[k] not in (None, ""):
        base[k] = cfg[k]
kind = base.pop("kind", cfg.get("base", "man"))
img = draw_character(kind=kind, size=(420,760), flip=bool(cfg.get("flip")), **base)
bg = Image.new("RGBA", img.size, (40, 36, 64, 255))
bg.alpha_composite(img)
buf = BytesIO()
bg.convert("RGB").save(buf, format="PNG")
sys.stdout.buffer.write(buf.getvalue())
`;

// Renders ONE scene (as sent by the browser) to a short silent MP4 on
// stdout. Uses the same director/stage engine as the final render, so the
// preview is truthful. If the scene has no shots yet, the director creates
// them from its text; the final save reuses the same rules, keeping preview
// and saved story consistent.
const SCENE_PREVIEW_SCRIPT = `
import sys, json, io, os, tempfile, shutil, subprocess
sys.path.insert(0, ".")
from pathlib import Path
data = json.loads(sys.stdin.read() or "{}")
story = data.get("story") or {}
scenes = story.get("scenes") or []
if not scenes:
    sys.exit("no scene")
sc = scenes[0]
# ensure director shots exist (same rules as analyzer)
if not sc.get("shots"):
    try:
        from director import direct_story
        cast = {c.get("id"): c for c in (story.get("characters") or []) if c.get("id")}
        # synthesize cast entries from scene characters when the browser
        # sent an empty cast list
        if not cast:
            for i, ch in enumerate(sc.get("characters") or []):
                ref = ch.get("ref_id") or f"c{i+1}"
                cast[ref] = {"id": ref, "name": ch.get("name") or "", "base": ch.get("base") or "man", "role": ch.get("role") or ""}
                ch.setdefault("ref_id", ref)
        story2 = {"characters": list(cast.values()), "scenes": [sc]}
        direct_story(story2)
        sc = story2["scenes"][0]
    except Exception as e:
        sys.stderr.write(f"director skipped: {e}")
# render via the real engine into a temp mp4, then stream bytes to stdout
tmp = Path(tempfile.mkdtemp(prefix="gcs_preview_"))
story_file = tmp / "story.json"
out_file = tmp / "preview.mp4"
story_file.write_text(json.dumps(story, ensure_ascii=False), encoding="utf-8")
try:
    r = subprocess.run([sys.executable, "make_video.py", "--story", str(story_file), "--out", str(out_file)],
                       capture_output=True, text=True, timeout=170)
    if r.returncode != 0 or not out_file.exists():
        sys.stderr.write((r.stderr or "")[-1500:])
        sys.exit(2)
    sys.stdout.buffer.write(out_file.read_bytes())
finally:
    shutil.rmtree(tmp, ignore_errors=True)
`;

export default router;
