/**
 * Generic Characters Service — independent dashboard route (TypeScript).
 *
 * Mounted by the main Videoai app at:  /generic-characters
 *
 * This module is intentionally self-contained:
 *  - it only reads/writes inside services/generic-characters-service/
 *  - it shells out to the existing Python renderer (make_video.py)
 *  - it never imports or modifies the main app's pipeline, jobs or data
 *
 * Delete the mount line in src/app.ts and this whole feature disappears
 * without affecting the main project.
 */
import { Router, type Request, type Response } from 'express';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveProjectPath } from '../../src/shared/runtime/paths';

const SERVICE_DIR = resolveProjectPath('services', 'generic-characters-service');
const STORIES_DIR = path.join(SERVICE_DIR, 'stories');
const OUT_DIR = path.join(SERVICE_DIR, 'output');
const EXAMPLES_DIR = path.join(SERVICE_DIR, 'examples');
const MAKE_VIDEO = path.join(SERVICE_DIR, 'make_video.py');

fs.mkdirSync(STORIES_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

// ---------------------------------------------------------------- options
const BASES: Record<string, string> = { man: 'رجل', woman: 'امرأة', boy: 'ولد', girl: 'بنت' };
const ROLES: Record<string, string> = {
    '': 'بدون دور جاهز', king: 'ملك', vizier: 'وزير', judge: 'قاضٍ', elder: 'شيخ',
    doctor: 'طبيب', teacher: 'معلّم', farmer: 'فلّاح', student: 'طالب', mother: 'أم',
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
};
const OUTFITS = [
    'galabeya_white', 'galabeya_teal', 'galabeya_maroon', 'abaya_black', 'abaya_plum',
    'dress_blue', 'dress_rose', 'dress_green', 'casual_jeans', 'casual_green',
    'casual_mustard', 'suit_navy', 'suit_grey', 'doctor_white', 'teacher_red',
    'sport_blue', 'sport_pink', 'sport_green', 'farmer_brown', 'uniform_school',
    'royal_purple', 'robe_green', 'robe_blue',
];
const HAIR_STYLES: Record<string, string> = { short: 'قصير', long: 'طويل', bun: 'كعكة' };
const HAIR_COLORS = ['black', 'brown', 'blond', 'red', 'grey', 'white'];
const SKINS = ['light', 'medium', 'tan', 'brown', 'deep'];
const VOICES = ['ar-EG-SalmaNeural', 'ar-EG-ShakirNeural', 'ar-SA-ZariyahNeural', 'ar-SA-HamedNeural'];

type Story = {
    title?: string;
    subtitle?: string;
    palette?: unknown;
    scenes: Array<{ text?: string; narration?: string; characters?: Array<Record<string, unknown>> }>;
};

const DEFAULT_STORY: Story = {
    title: 'قصتي الجديدة',
    subtitle: '',
    palette: [[[30, 34, 66], [84, 52, 96]], [[24, 44, 52], [46, 96, 88]]],
    scenes: [
        {
            text: 'كان يا ما كان في قديم الزمان',
            narration: 'كان يا ما كان في قديم الزمان',
            characters: [{ base: 'man', expression: 'happy' }],
        },
    ],
};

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

// ---------------------------------------------------------------- render job
type Job = { state: 'idle' | 'running' | 'done' | 'error'; msg: string; file: string; log: string };
const job: Job = { state: 'idle', msg: '', file: '', log: '' };

function pythonBin(): string {
    return process.env.GENERIC_CHARACTERS_PYTHON || 'python3';
}

function runRender(storyFile: string, useTts: boolean, voice: string): void {
    job.state = 'running'; job.msg = 'جارٍ إنتاج الفيديو...'; job.file = ''; job.log = '';
    const out = path.join(OUT_DIR, 'short.mp4');
    const args = [MAKE_VIDEO, '--story', path.join(STORIES_DIR, storyFile), '--out', out];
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
        if (code === 0 && fs.existsSync(out)) {
            job.state = 'done'; job.msg = 'اكتمل الفيديو بنجاح'; job.file = 'short.mp4';
        } else {
            job.state = 'error'; job.msg = 'حدث خطأ أثناء الإنتاج، راجع السجل';
        }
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
        <button type="button" class="danger" onclick="removeChar(this)">حذف الشخصية</button>
      </div>
    </div>`;
}

function sceneEditor(si: number, sc: Story['scenes'][number]): string {
    const chars = Array.isArray(sc.characters) && sc.characters.length ? sc.characters : [{ base: 'man' }];
    return `
    <section class="scene" data-scene>
      <div class="scenehead">
        <strong>المشهد ${si + 1}</strong>
        <span>
          <button type="button" onclick="moveScene(this,-1)">↑ فوق</button>
          <button type="button" onclick="moveScene(this,1)">↓ تحت</button>
          <button type="button" class="danger" onclick="removeScene(this)">حذف المشهد</button>
        </span>
      </div>
      <label>نص الشاشة (الترجمة) <textarea data-f="text" rows="2">${esc(sc.text ?? '')}</textarea></label>
      <label>نص التعليق الصوتي <textarea data-f="narration" rows="2">${esc(sc.narration ?? '')}</textarea></label>
      <div class="chars">${chars.map((c) => charEditor(c as Record<string, unknown>)).join('')}</div>
      <button type="button" onclick="addChar(this)">+ إضافة شخصية لهذا المشهد</button>
    </section>`;
}

function pageHtml(story: Story = DEFAULT_STORY, currentFile = '', message = ''): string {
    const scenesHtml = (story.scenes ?? []).map((sc, i) => sceneEditor(i, sc)).join('');
    const storiesOpts = listStories()
        .map((s) => `<option value="${esc(s.file)}"${s.file === currentFile ? ' selected' : ''}>${esc(s.title)} (${esc(s.file)})</option>`)
        .join('');
    const voicesOpts = VOICES.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
    const saveName = currentFile && !currentFile.includes('/') ? currentFile.replace(/\.json$/, '') : 'mystory';
    const dataJson = JSON.stringify({ BASES, ROLES, EXPRESSIONS, POSES, HEADWEARS, HAIR_STYLES, OUTFITS, HAIR_COLORS, SKINS });
    return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>استوديو الشخصيات العامة — لوحة التحكم</title>
<style>
  body{font-family:system-ui,sans-serif;background:#16121f;color:#f3efe6;margin:0;padding:14px}
  h1{font-size:20px} h2{font-size:16px;margin-top:22px}
  label{display:block;margin:8px 0;font-size:14px}
  input,select,textarea{width:100%;box-sizing:border-box;margin-top:4px;padding:10px;border-radius:8px;border:1px solid #4a4066;background:#241d38;color:#fff;font-size:15px}
  button{padding:9px 14px;border-radius:8px;border:0;background:#6c4fd8;color:#fff;font-size:14px;margin:4px 2px;cursor:pointer}
  button.danger{background:#a33} button.primary{background:#1d9e75;font-size:16px;padding:12px 20px}
  .scene{background:#201a33;border:1px solid #3d3358;border-radius:12px;padding:12px;margin:14px 0}
  .scenehead{display:flex;justify-content:space-between;align-items:center}
  .char{display:flex;gap:10px;background:#191327;border-radius:10px;padding:10px;margin:10px 0}
  .charprev{width:92px;height:166px;object-fit:contain;background:#282040;border-radius:8px}
  .charfields{flex:1} .chk{display:inline-block;margin-left:12px}
  .chk input{width:auto} .msg{background:#2c4a3a;padding:10px;border-radius:8px;margin:10px 0}
  .err{background:#5a2430;padding:10px;border-radius:8px;margin:10px 0;white-space:pre-wrap}
  .row{display:flex;gap:8px;flex-wrap:wrap;align-items:end} .row>div{flex:1;min-width:140px}
  pre.log{background:#0d0a16;padding:10px;border-radius:8px;overflow:auto;font-size:12px;direction:ltr;text-align:left}
  .hint{color:#b9aed6;font-size:13px} a.back{color:#8affc1}
</style>
</head>
<body>
<p><a class="back" href="/dashboard">← العودة إلى لوحة تحكم VideoAI</a></p>
<h1>🎬 استوديو الشخصيات العامة</h1>
<p class="hint">مسار مستقل داخل لوحة التحكم: اكتب قصتك وعدّل المشاهد والشخصيات، احفظها، ثم أنتج الفيديو بضغطة واحدة. لا يؤثر هذا القسم على بقية المشروع.</p>
${message ? `<div class="msg">${esc(message)}</div>` : ''}

<h2>فتح قصة محفوظة أو مثال</h2>
<form method="get" action="/generic-characters">
  <div class="row">
    <div><select name="open">${storiesOpts}</select></div>
    <div><button type="submit">فتح القصة</button></div>
  </div>
</form>

<form method="post" action="/generic-characters/save" id="storyForm">
  <h2>بيانات القصة</h2>
  <label>اسم ملف الحفظ (بدون .json)
    <input name="savename" value="${esc(saveName)}"></label>
  <label>عنوان الفيديو
    <input name="title" value="${esc(story.title ?? '')}"></label>
  <label>سطر فرعي تحت العنوان
    <input name="subtitle" value="${esc(story.subtitle ?? '')}"></label>

  <h2>المشاهد</h2>
  <div id="scenes">${scenesHtml}</div>
  <button type="button" onclick="addScene()">+ إضافة مشهد جديد</button>

  <h2>حفظ وإنتاج</h2>
  <label class="chk"><input type="checkbox" name="tts" checked> توليد تعليق صوتي عربي تلقائيًا (Edge-TTS)</label>
  <label>الصوت <select name="voice">${voicesOpts}</select></label>
  <p>
    <button type="submit" name="action" value="save">حفظ القصة فقط</button>
    <button type="submit" name="action" value="render" class="primary">حفظ + إنتاج الفيديو الآن</button>
  </p>
</form>

<h2>حالة الإنتاج</h2>
<div>
  <p>الحالة: <strong>${esc(job.state)}</strong> — ${esc(job.msg)}</p>
  ${job.file ? '<p><a href="/generic-characters/download" style="color:#8affc1;font-size:17px">⬇ تنزيل الفيديو short.mp4</a></p>' : ''}
  ${job.log ? `<pre class="log">${esc(job.log)}</pre>` : ''}
  <form method="get" action="/generic-characters"><button type="submit">تحديث الصفحة</button></form>
</div>

<script>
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
function charHTML(){ return '
  <div class="char" data-char>
    <img class="charprev" alt="معاينة الشخصية">
    <div class="charfields">
      <label>الشخصية <select data-f="base">' + opts(BASES,'man') + '</select></label>
      <label>الدور الجاهز <select data-f="role">' + opts(ROLES,'') + '</select></label>
      <label>الملابس <select data-f="outfit">' + optsList(OUTFITS,'','افتراضي حسب الشخصية/الدور') + '</select></label>
      <label>غطاء الرأس <select data-f="headwear">' + opts(HEADWEARS,'') + '</select></label>
      <label>التعبير <select data-f="expression">' + opts(EXPRESSIONS,'neutral') + '</select></label>
      <label>الوضعية <select data-f="pose">' + opts(POSES,'stand') + '</select></label>
      <label>الشعر <select data-f="hair_style">' + optsList(Object.keys(HAIR_STYLES),'','افتراضي') + '</select></label>
      <label>لون الشعر <select data-f="hair_color">' + optsList(HAIR_COLORS,'','افتراضي') + '</select></label>
      <label>البشرة <select data-f="skin">' + optsList(SKINS,'','افتراضي') + '</select></label>
      <label class="chk"><input type="checkbox" data-f="beard"> لحية</label>
      <label class="chk"><input type="checkbox" data-f="flip"> عكس أفقي</label>
      <button type="button" class="danger" onclick="removeChar(this)">حذف الشخصية</button>
    </div>
  </div>'; }
function sceneHTML(){ return '
  <section class="scene" data-scene>
    <div class="scenehead"><strong>مشهد جديد</strong>
      <span>
        <button type="button" onclick="moveScene(this,-1)">↑ فوق</button>
        <button type="button" onclick="moveScene(this,1)">↓ تحت</button>
        <button type="button" class="danger" onclick="removeScene(this)">حذف المشهد</button>
      </span>
    </div>
    <label>نص الشاشة (الترجمة) <textarea data-f="text" rows="2"></textarea></label>
    <label>نص التعليق الصوتي <textarea data-f="narration" rows="2"></textarea></label>
    <div class="chars">' + charHTML() + '</div>
    <button type="button" onclick="addChar(this)">+ إضافة شخصية لهذا المشهد</button>
  </section>'; }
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
document.addEventListener('change', e=>{
  const c = e.target.closest('[data-char]');
  if (c) refreshPreview(c);
});
document.getElementById('storyForm').addEventListener('submit', e=>{
  const scenes = [];
  document.querySelectorAll('[data-scene]').forEach(s=>{
    const sc = {};
    s.querySelectorAll(':scope > label textarea').forEach(t=>{ sc[t.dataset.f] = t.value; });
    sc.characters = [];
    s.querySelectorAll('[data-char]').forEach(c=> sc.characters.push(collectChar(c)));
    scenes.push(sc);
  });
  const data = {
    title: document.querySelector('[name="title"]').value,
    subtitle: document.querySelector('[name="subtitle"]').value,
    palette: [[[30,34,66],[84,52,96]],[[24,44,52],[46,96,88]]],
    scenes: scenes
  };
  const hidden = document.createElement('input');
  hidden.type = 'hidden'; hidden.name = 'storyjson';
  hidden.value = JSON.stringify(data);
  e.target.appendChild(hidden);
});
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
            const story = JSON.parse(fs.readFileSync(resolveStoryPath(open), 'utf8')) as Story;
            res.type('html').send(pageHtml(story, open));
            return;
        } catch (e) {
            res.type('html').send(pageHtml(DEFAULT_STORY, '', `تعذّر فتح الملف: ${(e as Error).message}`));
            return;
        }
    }
    res.type('html').send(pageHtml());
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

router.get('/download', (_req: Request, res: Response) => {
    const p = path.join(OUT_DIR, 'short.mp4');
    if (fs.existsSync(p)) {
        res.download(p, 'short.mp4');
    } else {
        res.status(404).type('html').send(pageHtml(DEFAULT_STORY, '', 'لا يوجد فيديو جاهز بعد. أنتج الفيديو أولًا.'));
    }
});

router.post('/save', (req: Request, res: Response) => {
    try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const data = JSON.parse(String(body.storyjson ?? '{}')) as Story;
        const fname = saveStory(String(body.savename ?? 'mystory'), data);
        if (body.action === 'render') {
            if (job.state === 'running') {
                res.type('html').send(pageHtml(data, fname, 'يوجد إنتاج جارٍ بالفعل، انتظر اكتماله ثم حدّث الصفحة.'));
                return;
            }
            runRender(fname, body.tts === 'on' || body.tts === 'true', String(body.voice ?? ''));
            res.type('html').send(pageHtml(data, fname, 'تم حفظ القصة وبدأ إنتاج الفيديو في الخلفية. حدّث الصفحة بعد قليل لمتابعة الحالة وتنزيل الفيديو.'));
            return;
        }
        res.type('html').send(pageHtml(data, fname, `تم حفظ القصة في stories/${fname} بنجاح.`));
    } catch (e) {
        res.status(400).type('html').send(
            `<div class="err">تعذّر الحفظ: ${esc((e as Error).message)}</div><p><a href="/generic-characters">رجوع</a></p>`,
        );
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
bg = Image.new("RGBA", img.size, (40,36,64,255))
bg.alpha_composite(img)
buf = BytesIO()
bg.convert("RGB").save(buf, format="PNG")
sys.stdout.buffer.write(buf.getvalue())
`;

export default router;
