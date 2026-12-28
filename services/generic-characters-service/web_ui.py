#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Generic Characters Service — web UI (independent, no extra dependencies).

Run:  python3 web_ui.py            (listens on 127.0.0.1:8765)
Then open in the phone browser:  http://127.0.0.1:8765

You write/edit the story in the page, save it as a JSON file inside
stories/, preview the characters, and render the vertical short.
Only Python stdlib + the existing service modules are used.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

STORIES_DIR = HERE / "stories"
OUT_DIR = HERE / "output"
STORIES_DIR.mkdir(exist_ok=True)
OUT_DIR.mkdir(exist_ok=True)

PORT = 8765

# ----------------------------- options data -----------------------------
BASES = {"man": "رجل", "woman": "امرأة", "boy": "ولد", "girl": "بنت"}
ROLES = {
    "": "بدون دور جاهز",
    "king": "ملك", "vizier": "وزير", "judge": "قاضٍ", "elder": "شيخ",
    "doctor": "طبيب", "teacher": "معلّم", "farmer": "فلّاح",
    "student": "طالب", "mother": "أم",
}
EXPRESSIONS = {
    "neutral": "عادي", "happy": "سعيد", "sad": "حزين", "angry": "غاضب",
    "surprised": "متفاجئ", "thinking": "مفكّر", "proud": "فخور",
}
POSES = {
    "stand": "واقف", "walk": "يمشي", "point": "يشير",
    "wave": "يلوّح", "sit": "جالس",
}
HEADWEARS = {
    "": "شعر طبيعي", "turban": "عمامة", "crown": "تاج", "cap": "قبعة رياضية",
    "hat": "برنيطة", "hijab": "حجاب", "keffiyeh": "كوفية", "glasses": "نظارة",
}
OUTFITS = [
    "galabeya_white", "galabeya_teal", "galabeya_maroon",
    "abaya_black", "abaya_plum",
    "dress_blue", "dress_rose", "dress_green",
    "casual_jeans", "casual_green", "casual_mustard",
    "suit_navy", "suit_grey", "doctor_white", "teacher_red",
    "sport_blue", "sport_pink", "sport_green",
    "farmer_brown", "uniform_school",
    "royal_purple", "robe_green", "robe_blue",
]
HAIR_STYLES = {"short": "قصير", "long": "طويل", "bun": "كعكة"}
HAIR_COLORS = ["black", "brown", "blond", "red", "grey", "white"]
SKINS = ["light", "medium", "tan", "brown", "deep"]
VOICES = ["ar-EG-SalmaNeural", "ar-EG-ShakirNeural", "ar-SA-ZariyahNeural", "ar-SA-HamedNeural"]

DEFAULT_STORY = {
    "title": "قصتي الجديدة",
    "subtitle": "",
    "palette": [[[30, 34, 66], [84, 52, 96]], [[24, 44, 52], [46, 96, 88]]],
    "scenes": [
        {
            "text": "كان يا ما كان في قديم الزمان",
            "narration": "كان يا ما كان في قديم الزمان",
            "characters": [{"base": "man", "expression": "happy"}],
        }
    ],
}

# ----------------------------- helpers -----------------------------
def safe_name(name: str) -> str:
    name = (name or "").strip()
    name = re.sub(r"[^\w\u0600-\u06FF-]+", "_", name, flags=re.UNICODE)
    name = name.strip("._") or "story"
    return name[:60]


def list_stories():
    out = []
    for p in sorted(STORIES_DIR.glob("*.json")):
        try:
            d = json.loads(p.read_text(encoding="utf-8"))
            title = d.get("title", p.stem)
        except Exception:
            title = p.stem
        out.append({"file": p.name, "title": title})
    # also offer the bundled examples (read-only sources to copy from)
    ex = HERE / "examples"
    if ex.exists():
        for p in sorted(ex.glob("*.json")):
            out.append({"file": f"examples/{p.name}", "title": f"مثال: {p.stem}"})
    return out


def read_story(rel: str):
    p = (HERE / rel).resolve()
    if HERE not in p.parents and p.parent != HERE:
        raise ValueError("invalid path")
    return json.loads(p.read_text(encoding="utf-8"))


def save_story(name: str, data: dict):
    validate_story(data)
    p = STORIES_DIR / f"{safe_name(name)}.json"
    p.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return p.name


def validate_story(data):
    if not isinstance(data, dict):
        raise ValueError("القصة يجب أن تكون كائنًا")
    scenes = data.get("scenes")
    if not scenes or not isinstance(scenes, list):
        raise ValueError("يجب وجود مشهد واحد على الأقل في scenes")
    for i, sc in enumerate(scenes):
        if not isinstance(sc, dict):
            raise ValueError(f"المشهد {i+1} غير سليم")
        chars = sc.get("characters") or []
        if len(chars) > 4:
            raise ValueError(f"المشهد {i+1} فيه أكثر من 4 شخصيات")
        for ch in chars:
            if not isinstance(ch, dict):
                raise ValueError(f"شخصية غير سليمة في المشهد {i+1}")
            if ch.get("base", "man") not in BASES:
                raise ValueError(f"قيمة base غير معروفة في المشهد {i+1}")
            if ch.get("expression", "neutral") not in EXPRESSIONS:
                raise ValueError(f"تعبير غير معروف في المشهد {i+1}")
            if ch.get("pose", "stand") not in POSES:
                raise ValueError(f"وضعية غير معروفة في المشهد {i+1}")
            if ch.get("headwear") not in (None, "") and ch.get("headwear") not in HEADWEARS:
                raise ValueError(f"غطاء رأس غير معروف في المشهد {i+1}")
            if ch.get("role", "") not in ROLES:
                raise ValueError(f"دور غير معروف في المشهد {i+1}")
            if ch.get("outfit") and ch.get("outfit") not in OUTFITS:
                raise ValueError(f"ملابس غير معروفة في المشهد {i+1}")
    return True


def char_preview_png(cfg: dict) -> bytes:
    from characters import draw_character, BASE_CHARACTERS, ROLE_COSTUMES
    from io import BytesIO
    base = dict(BASE_CHARACTERS.get(cfg.get("base", "man"), BASE_CHARACTERS["man"]))
    role = cfg.get("role")
    if role and role in ROLE_COSTUMES:
        base.update(ROLE_COSTUMES[role])
    for k in ("outfit", "hair_style", "hair_color", "skin", "expression",
              "headwear", "beard", "beard_color", "pose"):
        if k in cfg and cfg[k] not in (None, ""):
            base[k] = cfg[k]
    kind = base.pop("kind", cfg.get("base", "man"))
    img = draw_character(kind=kind, size=(420, 760), flip=bool(cfg.get("flip")), **base)
    from PIL import Image
    bg = Image.new("RGBA", img.size, (40, 36, 64, 255))
    bg.alpha_composite(img)
    buf = BytesIO()
    bg.convert("RGB").save(buf, format="PNG")
    return buf.getvalue()


# ----------------------------- render job -----------------------------
JOB = {"state": "idle", "msg": "", "file": "", "log": ""}


def run_render(story_file: str, use_tts: bool, voice: str):
    JOB.update({"state": "running", "msg": "جارٍ إنتاج الفيديو...", "file": "", "log": ""})
    out = OUT_DIR / "short.mp4"
    cmd = [sys.executable, str(HERE / "make_video.py"), "--story", str(HERE / "stories" / story_file),
           "--out", str(out)]
    if use_tts:
        cmd += ["--tts", "--voice", voice or VOICES[0]]
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=1200, cwd=str(HERE))
        JOB["log"] = (r.stdout or "") + (r.stderr or "")
        if r.returncode == 0 and out.exists():
            JOB.update({"state": "done", "msg": "اكتمل الفيديو بنجاح", "file": "short.mp4"})
        else:
            JOB.update({"state": "error", "msg": "حدث خطأ أثناء الإنتاج، راجع السجل"})
    except subprocess.TimeoutExpired:
        JOB.update({"state": "error", "msg": "انتهت مهلة الإنتاج (20 دقيقة)"})
    except Exception as e:
        JOB.update({"state": "error", "msg": f"خطأ غير متوقع: {e}"})


# ----------------------------- HTML page -----------------------------
def options_html(mapping, selected=""):
    parts = []
    for k, v in mapping.items():
        sel = " selected" if k == selected else ""
        parts.append(f'<option value="{k}"{sel}>{v}</option>')
    return "".join(parts)


def outfit_options(selected=""):
    parts = ['<option value="">افتراضي حسب الشخصية/الدور</option>']
    for o in OUTFITS:
        sel = " selected" if o == selected else ""
        parts.append(f'<option value="{o}"{sel}>{o}</option>')
    return "".join(parts)


def simple_options(values, selected=""):
    parts = ['<option value="">افتراضي</option>']
    for v in values:
        sel = " selected" if v == selected else ""
        parts.append(f'<option value="{v}"{sel}>{v}</option>')
    return "".join(parts)


def char_editor_html(si, ci, ch):
    base = ch.get("base", "man")
    role = ch.get("role", "")
    expr = ch.get("expression", "neutral")
    pose = ch.get("pose", "stand")
    hw = ch.get("headwear") or ""
    outfit = ch.get("outfit", "")
    hs = ch.get("hair_style", "")
    hc = ch.get("hair_color", "")
    skin = ch.get("skin", "")
    beard_checked = " checked" if ch.get("beard") else ""
    flip_checked = " checked" if ch.get("flip") else ""
    preview = f"/preview?scene={si}&char={ci}&t={int(time.time())}"
    return f"""
    <div class="char" data-char>
      <img class="charprev" src="{preview}" alt="معاينة الشخصية" loading="lazy">
      <div class="charfields">
        <label>الشخصية
          <select data-f="base">{options_html(BASES, base)}</select></label>
        <label>الدور الجاهز
          <select data-f="role">{options_html(ROLES, role)}</select></label>
        <label>الملابس
          <select data-f="outfit">{outfit_options(outfit)}</select></label>
        <label>غطاء الرأس
          <select data-f="headwear">{options_html(HEADWEARS, hw)}</select></label>
        <label>التعبير
          <select data-f="expression">{options_html(EXPRESSIONS, expr)}</select></label>
        <label>الوضعية
          <select data-f="pose">{options_html(POSES, pose)}</select></label>
        <label>الشعر
          <select data-f="hair_style">{options_html(HAIR_STYLES, hs) if False else simple_options(list(HAIR_STYLES.keys()), hs)}</select></label>
        <label>لون الشعر
          <select data-f="hair_color">{simple_options(HAIR_COLORS, hc)}</select></label>
        <label>البشرة
          <select data-f="skin">{simple_options(SKINS, skin)}</select></label>
        <label class="chk"><input type="checkbox" data-f="beard" {beard_checked}> لحية</label>
        <label class="chk"><input type="checkbox" data-f="flip" {flip_checked}> عكس أفقي</label>
        <button type="button" class="danger" onclick="removeChar(this)">حذف الشخصية</button>
      </div>
    </div>"""


def scene_editor_html(si, sc):
    chars = sc.get("characters") or [{"base": "man"}]
    chars_html = "".join(char_editor_html(si, ci, ch) for ci, ch in enumerate(chars))
    text = (sc.get("text") or "").replace('"', "&quot;")
    narr = (sc.get("narration") or "").replace('"', "&quot;")
    return f"""
    <section class="scene" data-scene>
      <div class="scenehead">
        <strong>المشهد {si+1}</strong>
        <span>
          <button type="button" onclick="moveScene(this,-1)">↑ فوق</button>
          <button type="button" onclick="moveScene(this,1)">↓ تحت</button>
          <button type="button" class="danger" onclick="removeScene(this)">حذف المشهد</button>
        </span>
      </div>
      <label>نص الشاشة (الترجمة)
        <textarea data-f="text" rows="2">{text}</textarea></label>
      <label>نص التعليق الصوتي
        <textarea data-f="narration" rows="2">{narr}</textarea></label>
      <div class="chars">{chars_html}</div>
      <button type="button" onclick="addChar(this)">+ إضافة شخصية لهذا المشهد</button>
    </section>"""


def page_html(story=None, current_file="", message=""):
    story = story or DEFAULT_STORY
    title = (story.get("title") or "").replace('"', "&quot;")
    subtitle = (story.get("subtitle") or "").replace('"', "&quot;")
    scenes_html = "".join(scene_editor_html(i, sc) for i, sc in enumerate(story.get("scenes", [])))
    stories_opts = "".join(
        f'<option value="{s["file"]}">{s["title"]} ({s["file"]})</option>' for s in list_stories())
    voices_opts = "".join(f'<option value="{v}">{v}</option>' for v in VOICES)
    job_state = JOB.get("state", "idle")
    return f"""<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>استوديو الشخصيات العامة</title>
<style>
  body{{font-family:system-ui,sans-serif;background:#16121f;color:#f3efe6;margin:0;padding:14px}}
  h1{{font-size:20px}} h2{{font-size:16px;margin-top:22px}}
  label{{display:block;margin:8px 0;font-size:14px}}
  input,select,textarea{{width:100%;box-sizing:border-box;margin-top:4px;padding:10px;border-radius:8px;border:1px solid #4a4066;background:#241d38;color:#fff;font-size:15px}}
  button{{padding:9px 14px;border-radius:8px;border:0;background:#6c4fd8;color:#fff;font-size:14px;margin:4px 2px;cursor:pointer}}
  button.danger{{background:#a33}} button.primary{{background:#1d9e75;font-size:16px;padding:12px 20px}}
  .scene{{background:#201a33;border:1px solid #3d3358;border-radius:12px;padding:12px;margin:14px 0}}
  .scenehead{{display:flex;justify-content:space-between;align-items:center}}
  .char{{display:flex;gap:10px;background:#191327;border-radius:10px;padding:10px;margin:10px 0}}
  .charprev{{width:92px;height:166px;object-fit:contain;background:#282040;border-radius:8px}}
  .charfields{{flex:1}} .chk{{display:inline-block;margin-left:12px}}
  .chk input{{width:auto}} .msg{{background:#2c4a3a;padding:10px;border-radius:8px;margin:10px 0}}
  .err{{background:#5a2430;padding:10px;border-radius:8px;margin:10px 0;white-space:pre-wrap}}
  .row{{display:flex;gap:8px;flex-wrap:wrap;align-items:end}} .row>div{{flex:1;min-width:140px}}
  pre.log{{background:#0d0a16;padding:10px;border-radius:8px;overflow:auto;font-size:12px;direction:ltr;text-align:left}}
  .hint{{color:#b9aed6;font-size:13px}}
</style>
</head>
<body>
<h1>🎬 استوديو الشخصيات العامة</h1>
<p class="hint">اكتب قصتك وعدّل المشاهد والشخصيات هنا، احفظها، ثم أنتج الفيديو بضغطة واحدة.</p>
{f'<div class="msg">{message}</div>' if message else ''}

<h2>فتح قصة محفوظة أو مثال</h2>
<form method="get" action="/">
  <div class="row">
    <div><select name="open">{stories_opts}</select></div>
    <div><button type="submit">فتح القصة</button></div>
  </div>
</form>

<form method="post" action="/save" id="storyForm">
  <h2>بيانات القصة</h2>
  <label>اسم ملف الحفظ (بدون .json)
    <input name="savename" value="{(current_file[:-5] if current_file.endswith('.json') and '/' not in current_file else 'mystory')}"></label>
  <label>عنوان الفيديو
    <input name="title" value="{title}"></label>
  <label>سطر فرعي تحت العنوان
    <input name="subtitle" value="{subtitle}"></label>

  <h2>المشاهد</h2>
  <div id="scenes">{scenes_html}</div>
  <button type="button" onclick="addScene()">+ إضافة مشهد جديد</button>

  <h2>حفظ وإنتاج</h2>
  <label class="chk"><input type="checkbox" name="tts" checked> توليد تعليق صوتي عربي تلقائيًا (Edge-TTS)</label>
  <label>الصوت
    <select name="voice">{voices_opts}</select></label>
  <p>
    <button type="submit" name="action" value="save">حفظ القصة فقط</button>
    <button type="submit" name="action" value="render" class="primary">حفظ + إنتاج الفيديو الآن</button>
  </p>
</form>

<h2>حالة الإنتاج</h2>
<div>
  <p>الحالة: <strong>{job_state}</strong> — {JOB.get('msg','')}</p>
  {f'<p><a href="/download" style="color:#8affc1;font-size:17px">⬇ تنزيل الفيديو short.mp4</a></p>' if JOB.get('file') else ''}
  {f'<pre class="log">{JOB.get("log","")}</pre>' if JOB.get('log') else ''}
  <form method="get" action="/"><button type="submit">تحديث الصفحة</button></form>
</div>

<script>
const BASES = {json.dumps(BASES, ensure_ascii=False)};
const ROLES = {json.dumps(ROLES, ensure_ascii=False)};
const EXPRESSIONS = {json.dumps(EXPRESSIONS, ensure_ascii=False)};
const POSES = {json.dumps(POSES, ensure_ascii=False)};
const HEADWEARS = {json.dumps(HEADWEARS, ensure_ascii=False)};
const HAIR_STYLES = {json.dumps(HAIR_STYLES, ensure_ascii=False)};
const OUTFITS = {json.dumps(OUTFITS)};
const HAIR_COLORS = {json.dumps(HAIR_COLORS)};
const SKINS = {json.dumps(SKINS)};

function opts(map, sel, emptyLabel){{
  let h = "";
  if (emptyLabel) h += `<option value="">${{emptyLabel}}</option>`;
  for (const k in map) h += `<option value="${{k}}"${{k===sel?' selected':''}}>${{map[k]}}</option>`;
  return h;
}}
function optsList(list, sel, emptyLabel){{
  let h = "";
  if (emptyLabel) h += `<option value="">${{emptyLabel}}</option>`;
  for (const v of list) h += `<option value="${{v}}"${{v===sel?' selected':''}}>${{v}}</option>`;
  return h;
}}
function charHTML(){{ return `
  <div class="char" data-char>
    <img class="charprev" alt="معاينة الشخصية">
    <div class="charfields">
      <label>الشخصية <select data-f="base">${{opts(BASES,'man')}}</select></label>
      <label>الدور الجاهز <select data-f="role">${{opts(ROLES,'')}}</select></label>
      <label>الملابس <select data-f="outfit">${{optsList(OUTFITS,'','افتراضي حسب الشخصية/الدور')}}</select></label>
      <label>غطاء الرأس <select data-f="headwear">${{opts(HEADWEARS,'')}}</select></label>
      <label>التعبير <select data-f="expression">${{opts(EXPRESSIONS,'neutral')}}</select></label>
      <label>الوضعية <select data-f="pose">${{opts(POSES,'stand')}}</select></label>
      <label>الشعر <select data-f="hair_style">${{optsList(Object.keys(HAIR_STYLES),'','افتراضي')}}</select></label>
      <label>لون الشعر <select data-f="hair_color">${{optsList(HAIR_COLORS,'','افتراضي')}}</select></label>
      <label>البشرة <select data-f="skin">${{optsList(SKINS,'','افتراضي')}}</select></label>
      <label class="chk"><input type="checkbox" data-f="beard"> لحية</label>
      <label class="chk"><input type="checkbox" data-f="flip"> عكس أفقي</label>
      <button type="button" class="danger" onclick="removeChar(this)">حذف الشخصية</button>
    </div>
  </div>`; }}
function sceneHTML(){{ return `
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
    <div class="chars">${{charHTML()}}</div>
    <button type="button" onclick="addChar(this)">+ إضافة شخصية لهذا المشهد</button>
  </section>`; }}
function addScene(){{ document.getElementById('scenes').insertAdjacentHTML('beforeend', sceneHTML()); renumber(); }}
function addChar(btn){{
  const wrap = btn.parentElement.querySelector('.chars');
  if (wrap.children.length >= 4) {{ alert('الحد الأقصى 4 شخصيات في المشهد الواحد'); return; }}
  wrap.insertAdjacentHTML('beforeend', charHTML());
}}
function removeScene(btn){{ btn.closest('[data-scene]').remove(); renumber(); }}
function removeChar(btn){{ btn.closest('[data-char]').remove(); }}
function moveScene(btn, dir){{
  const s = btn.closest('[data-scene]');
  if (dir < 0 && s.previousElementSibling) s.parentElement.insertBefore(s, s.previousElementSibling);
  if (dir > 0 && s.nextElementSibling) s.parentElement.insertBefore(s.nextElementSibling, s);
  renumber();
}}
function renumber(){{
  document.querySelectorAll('[data-scene]').forEach((s,i)=>{{
    const h = s.querySelector('.scenehead strong'); if (h) h.textContent = 'المشهد ' + (i+1);
  }});
}}
function collectChar(el){{
  const o = {{}};
  el.querySelectorAll('[data-f]').forEach(f=>{{
    if (f.type === 'checkbox') {{ if (f.checked) o[f.dataset.f] = true; }}
    else if (f.value !== '') o[f.dataset.f] = f.value;
  }});
  if (!o.base) o.base = 'man';
  return o;
}}
function refreshPreview(charEl){{
  const img = charEl.querySelector('.charprev'); if (!img) return;
  const cfg = collectChar(charEl);
  const enc = encodeURIComponent(JSON.stringify(cfg));
  img.src = '/charpreview?cfg=' + enc;
}}
document.addEventListener('change', e=>{{
  const c = e.target.closest('[data-char]');
  if (c) refreshPreview(c);
}});
document.getElementById('storyForm').addEventListener('submit', e=>{{
  const scenes = [];
  document.querySelectorAll('[data-scene]').forEach(s=>{{
    const sc = {{}};
    s.querySelectorAll(':scope > label textarea').forEach(t=>{{ sc[t.dataset.f] = t.value; }});
    sc.characters = [];
    s.querySelectorAll('[data-char]').forEach(c=> sc.characters.push(collectChar(c)));
    scenes.push(sc);
  }});
  const data = {{
    title: document.querySelector('[name="title"]').value,
    subtitle: document.querySelector('[name="subtitle"]').value,
    palette: [[[30,34,66],[84,52,96]],[[24,44,52],[46,96,88]]],
    scenes: scenes
  }};
  const hidden = document.createElement('input');
  hidden.type = 'hidden'; hidden.name = 'storyjson';
  hidden.value = JSON.stringify(data);
  e.target.appendChild(hidden);
}});
renumber();
</script>
</body>
</html>"""


# ----------------------------- HTTP handler -----------------------------
class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send_bytes(self, body: bytes, ctype: str, code=200):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_html(self, html: str, code=200):
        self.send_bytes(html.encode("utf-8"), "text/html; charset=utf-8", code)

    def do_GET(self):
        u = urlparse(self.path)
        qs = {}
        if u.query:
            for part in u.query.split("&"):
                if "=" in part:
                    k, v = part.split("=", 1)
                    from urllib.parse import unquote_plus
                    qs[k] = unquote_plus(v)
        try:
            if u.path == "/charpreview":
                from urllib.parse import unquote_plus
                cfg = json.loads(unquote_plus(qs.get("cfg", "{}")))
                self.send_bytes(char_preview_png(cfg), "image/png")
                return
            if u.path == "/preview":
                # preview from the currently saved/opened story file is complex;
                # serve the man default preview so layout never breaks.
                self.send_bytes(char_preview_png({"base": "man"}), "image/png")
                return
            if u.path == "/download":
                p = OUT_DIR / "short.mp4"
                if p.exists():
                    data = p.read_bytes()
                    self.send_response(200)
                    self.send_header("Content-Type", "video/mp4")
                    self.send_header("Content-Disposition", 'attachment; filename="short.mp4"')
                    self.send_header("Content-Length", str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                else:
                    self.send_html(page_html(message="لا يوجد فيديو جاهز بعد. أنتج الفيديو أولًا."), 404)
                return
            # main page
            open_file = qs.get("open", "")
            story, cur = None, ""
            if open_file:
                try:
                    story = read_story(open_file)
                    cur = open_file
                except Exception as e:
                    self.send_html(page_html(message=f"تعذّر فتح الملف: {e}"))
                    return
            self.send_html(page_html(story, cur))
        except Exception as e:
            self.send_html(f"<div class='err'>خطأ: {e}</div>", 500)

    def do_POST(self):
        u = urlparse(self.path)
        length = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(length).decode("utf-8", "ignore")
        from urllib.parse import parse_qs
        form = {k: v[0] for k, v in parse_qs(raw).items()}
        if u.path != "/save":
            self.send_html(page_html(message="مسار غير معروف"), 404)
            return
        try:
            data = json.loads(form.get("storyjson", "{}"))
            name = form.get("savename", "mystory")
            fname = save_story(name, data)
            if form.get("action") == "render":
                if JOB.get("state") == "running":
                    self.send_html(page_html(data, fname, "يوجد إنتاج جارٍ بالفعل، انتظر اكتماله ثم حدّث الصفحة."))
                    return
                t = threading.Thread(
                    target=run_render,
                    args=(fname, form.get("tts") == "on", form.get("voice", "")),
                    daemon=True,
                )
                t.start()
                self.send_html(page_html(data, fname,
                    "تم حفظ القصة وبدأ إنتاج الفيديو في الخلفية. حدّث الصفحة بعد قليل لمتابعة الحالة وتنزيل الفيديو."))
            else:
                self.send_html(page_html(data, fname, f"تم حفظ القصة في stories/{fname} بنجاح."))
        except Exception as e:
            self.send_html(f"<div class='err'>تعذّر الحفظ: {e}</div><p><a href='/'>رجوع</a></p>", 400)


def main():
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"Generic Characters UI running at http://127.0.0.1:{PORT}")
    print("Open that address in your phone browser. Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
