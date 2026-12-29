#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Generic Characters Studio — smart web UI (independent, no extra dependencies).

Flow (4 steps):
  1. Paste the full script  ->  2. "حلّل السكربت وأنشئ المشاهد" (offline analyzer)
  -> 3. Review/edit scenes & cast cards  ->  4. "أنشئ الفيديو كاملاً" (existing FFmpeg engine)

The advanced manual editor (every field per scene/character) stays available
under a collapsed "الوضع المتقدم" section. Rendering still goes through
make_video.py exactly as before; nothing here touches the main Videoai app.

Run:  python3 web_ui.py            (listens on 127.0.0.1:8765)
Then open in the phone browser:  http://127.0.0.1:8765
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, unquote_plus, parse_qs

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

STORIES_DIR = HERE / "stories"
OUT_DIR = HERE / "output"
STORIES_DIR.mkdir(exist_ok=True)
OUT_DIR.mkdir(exist_ok=True)

PORT = 8765

# ----------------------------- options data -----------------------------
BASES = {
    "man": "رجل", "woman": "امرأة", "boy": "ولد", "girl": "بنت",
    "haj_ibrahim": "الحاج إبراهيم", "umm_khalid": "أم خالد",
    "youssef": "يوسف الشاب", "abed": "الأخ عابد", "sara": "سارة",
    "salem": "سالم الأرنب", "noura": "الجدة نورة",
    "jaafar": "جعفر", "zulaim": "ظليم",
    "nawwaf": "عم نوّاف (المؤذن)", "majed": "عم ماجد (سقّاء زمزم)",
    "rima": "ريما (الحافظة)", "abu_rami": "أبو رامي (المعتمر)",
    "ghassan": "غسان التائب", "salwa": "الجدة سلوى",
    "hadday": "الهدهد هدّاي", "thurayya": "النملة ثريّا",
    "rajaa": "رجاء التابعي", "amin": "الشبل أمين (رمضان)",
}
ROLES = {
    "": "بدون دور جاهز",
    "king": "ملك", "vizier": "وزير", "judge": "قاضٍ", "elder": "شيخ",
    "guard": "حارس",
    "doctor": "طبيب", "teacher": "معلّم", "farmer": "فلّاح",
    "student": "طالب", "mother": "أم",
    "haj_ibrahim": "الحاج إبراهيم", "umm_khalid": "أم خالد",
    "youssef": "يوسف الشاب", "abed": "الأخ عابد (عامل النظافة)",
    "sara": "سارة", "salem": "سالم الأرنب",
    "noura": "الجدة نورة (الراوية)", "narrator": "الراوي الحكيم",
    "jaafar": "جعفر (الشرير)", "zulaim": "ظليم (التابع)",
    "nawwaf": "عم نوّاف (مؤذن الحرم)", "majed": "عم ماجد (سقّاء زمزم)",
    "rima": "ريما (حافظة القرآن)", "abu_rami": "أبو رامي (المعتمر الذي يرى بالقلب)",
    "ghassan": "غسان التائب", "salwa": "الجدة سلوى (المعتمرة)",
    "hadday": "الهدهد هدّاي (طائر الأنبياء)", "thurayya": "النملة ثريّا (نملة الوادي)",
    "rajaa": "رجاء التابعي (راوي السيرة)", "amin": "الشبل أمين (الصبي الرمضاني)",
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
    "shemagh": "شماغ أبيض وعقال", "round_glasses": "نظارة ذهبية دائرية",
    "cane": "عصا وسبحة الحاج", "mustache": "شارب مرفوع",
    "ponytail": "ذيل حصان ووردة", "rabbit_ears": "أذنا أرنب (سالم)",
    "gold_narrator": "كتاب وريشة الراوي الذهبي",
    "ghutra_agal": "غترة بيضاء وعقال (نوّاف)", "zamzam_tray": "صينية زمزم (ماجد)",
    "quran_necklace": "طرحة بيضاء ومصحف ذهبي (ريما)", "sunglasses": "نظارة سوداء (أبو رامي)",
    "white_cane": "عصا بيضاء حمراء", "photo_frame": "طرحة سماوية وصورة الزوج (سلوى)",
    "hoopoe_crest": "تاج هدهد برتقالي (هدّاي)", "ant_antennae": "قرونا استشعار (ثريّا)",
    "scroll_wallet": "عمامة ومحفظة المخطوطات (رجاء)", "ramadan_lantern": "طاقية وفانوس رمضان (أمين)",
    "tassel_cap": "طاقية بيضاء بشرابة",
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
    "ihram_white", "abaya_white_trim", "uniform_grey", "dress_sky",
    "abaya_fuchsia", "thobe_gold", "suit_black",
    "muezzin_white", "zamzam_white", "galabeya_pink", "pilgrim_white",
    "ghassan_shirt", "abaya_sky", "linen_beige", "thobe_ramadan",
]
HAIR_STYLES = {"short": "قصير", "long": "طويل", "bun": "كعكة"}
HAIR_COLORS = ["black", "brown", "blond", "red", "grey", "white"]
SKINS = ["light", "medium", "tan", "brown", "deep"]
VOICES = ["ar-EG-SalmaNeural", "ar-EG-ShakirNeural", "ar-SA-ZariyahNeural", "ar-SA-HamedNeural"]
DEFAULT_PALETTE = [[[30, 34, 66], [84, 52, 96]], [[24, 44, 52], [46, 96, 88]], [[52, 38, 28], [96, 64, 40]]]

DEFAULT_STORY = {
    "title": "قصتي الجديدة",
    "subtitle": "",
    "palette": DEFAULT_PALETTE,
    "characters": [],
    "scenes": [
        {
            "text": "كان يا ما كان في قديم الزمان",
            "narration": "كان يا ما كان في قديم الزمان",
            "description": "المشهد الافتتاحي",
            "duration_sec": 4.0,
            "characters": [{"base": "man", "expression": "happy"}],
        }
    ],
}

SAMPLE_SCRIPT = """حكاية الملك الشجاع
كان في قديم الزمان ملك عادل يحكم قرية صغيرة. أحب الملك رعيته وكان يمشي بينهم كل يوم.

وفي يوم من الأيام جاءت مريم إلى القصر وهي حزينة، فقد ضاع خروفها الصغير. سأل الملك مريم عن الخبر فتفاجأ بحزنها.

فكّر الملك قليلًا ثم أشار إلى الحراس ولوّح بيده. فرحت مريم وابتسمت ابتسامة كبيرة.

وفي النهاية وجد الحراس الخروف وعاد إلى القرية، فعمّ الفرح الجميع."""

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
    ex = HERE / "examples"
    if ex.exists():
        for p in sorted(ex.glob("*.json")):
            out.append({"file": f"examples/{p.name}", "title": f"مثال: {p.stem}"})
    return out


def read_story(rel: str):
    if "/" not in rel:
        rel = f"stories/{rel}"
    p = (HERE / rel).resolve()
    if HERE not in p.parents and p.parent != HERE:
        raise ValueError("invalid path")
    return json.loads(p.read_text(encoding="utf-8"))


def save_story(name: str, data: dict):
    validate_story(data)
    # upgrade legacy stories (no shots/env) with the analyzer's director
    # so the saved file is always the cinematic plan, never a downgrade
    try:
        from director import direct_story
        direct_story(data)
        data.setdefault("meta", {})["director"] = "shots-v1"
    except Exception:
        pass
    p = STORIES_DIR / f"{safe_name(name)}.json"
    p.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return p.name


def story_script_text(story: dict) -> str:
    """Rebuild the script-box text from the story's own scenes, so reopening
    or saving never shows the built-in sample instead of the user's story."""
    parts = []
    if story.get("title"):
        parts.append(str(story["title"]))
    for sc in story.get("scenes") or []:
        t = str(sc.get("narration") or sc.get("text") or "").strip()
        if t:
            parts.append(t)
    return "\n\n".join(parts).strip()


def delete_story(file: str, confirm: str) -> str:
    """Delete one plain '<name>.json' directly inside stories/ only.

    Examples, nested paths and traversal are refused, and the caller must
    confirm with the exact file name (confirm == file). Returns the name.
    """
    name = (file or "").strip()
    if not name or "/" in name or "\\" in name or ".." in name:
        raise ValueError("اسم ملف غير آمن للحذف")
    if not re.fullmatch(r"[^\s/\\]+\.json", name, flags=re.IGNORECASE):
        raise ValueError("اسم الملف يجب أن ينتهي بـ .json")
    if confirm != name:
        raise ValueError("لم يصل تأكيد الحذف باسم الملف نفسه؛ لم يُحذف شيء")
    p = (STORIES_DIR / name).resolve()
    if p.parent != STORIES_DIR.resolve():
        raise ValueError("المسار خارج مجلد القصص")
    if not p.exists():
        raise ValueError("الملف غير موجود أصلًا")
    p.unlink()
    return name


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


def analyze(script: str, target_seconds: float):
    from script_analyzer import analyze_script
    return analyze_script(script, target_seconds)


# ----------------------------- render job -----------------------------
JOB = {"state": "idle", "msg": "", "file": "", "log": "", "stages": []}


def run_render(story_file: str, use_tts: bool, voice: str):
    JOB.update({"state": "running", "msg": "جارٍ إنتاج الفيديو...",
                "file": "", "log": "",
                "stages": ["تجهيز الشخصيات والمراجع البصرية", "رسم المشاهد",
                           ("توليد التعليق الصوتي" if use_tts else "تخطي الصوت (صامت)"),
                           "تركيب المشاهد والترجمة", "التحقق من ملف الفيديو"]})
    out = OUT_DIR / "short.mp4"
    cmd = [sys.executable, str(HERE / "make_video.py"), "--story", str(HERE / "stories" / story_file),
           "--out", str(out), "--min-motion", "0.35"]
    if use_tts:
        cmd += ["--tts", "--voice", voice or VOICES[0]]
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=1200, cwd=str(HERE))
        JOB["log"] = (r.stdout or "") + (r.stderr or "")
        ok = r.returncode == 0 and out.exists() and out.stat().st_size > 10000
        if ok:
            # verify the file is actually playable before calling it done
            probe = subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries", "format=duration",
                 "-of", "csv=p=0", str(out)], capture_output=True, text=True)
            try:
                dur = float((probe.stdout or "").strip())
            except Exception:
                dur = 0.0
            if dur > 0:
                JOB.update({"state": "done", "msg": f"اكتمل الفيديو بنجاح (المدة {dur:.1f} ثانية) — الملف صالح وقابل للتشغيل",
                            "file": "short.mp4"})
            else:
                JOB.update({"state": "error", "msg": "أُنتج ملف لكن مدته غير صالحة، راجع السجل"})
        else:
            JOB.update({"state": "error", "msg": "حدث خطأ أثناء الإنتاج، راجع السجل أسفل الصفحة"})
    except subprocess.TimeoutExpired:
        JOB.update({"state": "error", "msg": "انتهت مهلة الإنتاج (20 دقيقة)"})
    except Exception as e:
        JOB.update({"state": "error", "msg": f"خطأ غير متوقع: {e}"})


# ----------------------------- HTML building -----------------------------
def esc(s) -> str:
    return (str(s or "").replace("&", "&amp;").replace("<", "&lt;")
            .replace(">", "&gt;").replace('"', "&quot;"))


def options_html(mapping, selected=""):
    parts = []
    for k, v in mapping.items():
        sel = " selected" if k == selected else ""
        parts.append(f'<option value="{esc(k)}"{sel}>{esc(v)}</option>')
    return "".join(parts)


def outfit_options(selected=""):
    parts = ['<option value="">افتراضي حسب الشخصية/الدور</option>']
    for o in OUTFITS:
        sel = " selected" if o == selected else ""
        parts.append(f'<option value="{esc(o)}"{sel}>{esc(o)}</option>')
    return "".join(parts)


def simple_options(values, selected=""):
    parts = ['<option value="">افتراضي</option>']
    for v in values:
        sel = " selected" if v == selected else ""
        parts.append(f'<option value="{esc(v)}"{sel}>{esc(v)}</option>')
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
    preview = f"/charpreview?cfg={esc(json.dumps(ch, ensure_ascii=False))}"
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
          <select data-f="hair_style">{simple_options(list(HAIR_STYLES.keys()), hs)}</select></label>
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
    return f"""
    <section class="scene" data-scene>
      <div class="scenehead">
        <strong>المشهد {si+1}</strong>
        <span class="dur">⏱ <span data-dur>{esc(sc.get('duration_sec') or '')}</span> ث</span>
        <span>
          <button type="button" onclick="moveScene(this,-1)">↑ فوق</button>
          <button type="button" onclick="moveScene(this,1)">↓ تحت</button>
          <button type="button" class="danger" onclick="removeScene(this)">حذف المشهد</button>
        </span>
      </div>
      <label>وصف الحدث
        <textarea data-f="description" rows="2">{esc(sc.get('description') or '')}</textarea></label>
      <label>نص الشاشة (الترجمة)
        <textarea data-f="text" rows="2">{esc(sc.get('text') or '')}</textarea></label>
      <label>نص التعليق الصوتي
        <textarea data-f="narration" rows="2">{esc(sc.get('narration') or '')}</textarea></label>
      <input type="hidden" data-keep value="{esc(json.dumps({'env': sc.get('env') or '', 'shots': sc.get('shots') or [], 'characters': [{'ref_id': c.get('ref_id') or ''} for c in (sc.get('characters') or [])]}, ensure_ascii=False))}">
      <div class="chars">{chars_html}</div>
      <button type="button" onclick="addChar(this)">+ إضافة شخصية لهذا المشهد</button>
    </section>"""


def cast_card_html(member):
    ref = esc(member.get("id", ""))
    cfg = {k: member.get(k) for k in ("base", "role", "outfit", "headwear", "hair_style", "hair_color", "skin", "beard", "beard_color") if member.get(k) not in (None, "", False)}
    cfg.setdefault("base", "man")
    preview = f"/charpreview?cfg={esc(json.dumps(cfg, ensure_ascii=False))}"
    role_label = ROLES.get(member.get("role", ""), "")
    base_label = BASES.get(member.get("base", "man"), "")
    meta = " · ".join(x for x in [base_label, role_label, member.get("age_hint", "")] if x)
    return f"""
    <div class="castcard" data-cast="{ref}">
      <img class="castprev" src="{preview}" alt="مرجع {esc(member.get('name',''))}" loading="lazy">
      <div class="castinfo">
        <strong>{esc(member.get('name', ''))}</strong>
        <div class="hint">{esc(meta)}</div>
        {'<div class="hint">' + esc(member.get('notes')) + '</div>' if member.get('notes') else ''}
      </div>
    </div>"""


def page_html(story=None, current_file="", message="", script_text="", step=1):
    story = story or DEFAULT_STORY
    cast = story.get("characters") or []
    scenes = story.get("scenes") or []
    scenes_html = "".join(scene_editor_html(i, sc) for i, sc in enumerate(scenes))
    cast_html = "".join(cast_card_html(m) for m in cast)
    stories_opts = "".join(
        f'<option value="{esc(s["file"])}">{esc(s["title"])} ({esc(s["file"])})</option>' for s in list_stories())
    voices_opts = "".join(f'<option value="{esc(v)}">{esc(v)}</option>' for v in VOICES)
    job_state = JOB.get("state", "idle")
    stages_html = ""
    if JOB.get("stages"):
        items = "".join(f"<li>{esc(x)}</li>" for x in JOB["stages"])
        stages_html = f"<ol class='stages'>{items}</ol>"
    save_name = (current_file[:-5] if current_file.endswith('.json') and '/' not in current_file else 'mystory')
    analyzed = "hidden" if step < 2 else ""
    return f"""<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>استوديو الشخصيات العامة</title>
<style>
  *{{box-sizing:border-box}}
  body{{font-family:system-ui,sans-serif;background:#16121f;color:#f3efe6;margin:0;padding:14px}}
  h1{{font-size:21px}} h2{{font-size:16px;margin-top:22px}}
  label{{display:block;margin:8px 0;font-size:14px}}
  input,select,textarea{{width:100%;margin-top:4px;padding:10px;border-radius:8px;border:1px solid #4a4066;background:#241d38;color:#fff;font-size:15px}}
  button{{padding:11px 16px;border-radius:10px;border:0;background:#6c4fd8;color:#fff;font-size:15px;margin:4px 2px;cursor:pointer;min-height:44px}}
  button.danger{{background:#a33}} button.primary{{background:#1d9e75;font-size:17px;padding:13px 20px;width:100%}}
  button.analyze{{background:#2f6fd8;font-size:17px;padding:13px 20px;width:100%}}
  .scene{{background:#201a33;border:1px solid #3d3358;border-radius:12px;padding:12px;margin:14px 0}}
  .scenehead{{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}}
  .dur{{color:#b9aed6;font-size:13px}}
  .char{{display:flex;gap:10px;background:#191327;border-radius:10px;padding:10px;margin:10px 0}}
  .charprev{{width:92px;height:166px;object-fit:contain;background:#282040;border-radius:8px}}
  .charfields{{flex:1}} .chk{{display:inline-block;margin-left:12px}}
  .chk input{{width:auto}} .msg{{background:#2c4a3a;padding:10px;border-radius:8px;margin:10px 0}}
  .err{{background:#5a2430;padding:10px;border-radius:8px;margin:10px 0;white-space:pre-wrap}}
  .row{{display:flex;gap:8px;flex-wrap:wrap;align-items:end}} .row>div{{flex:1;min-width:140px}}
  pre.log{{background:#0d0a16;padding:10px;border-radius:8px;overflow:auto;font-size:12px;direction:ltr;text-align:left}}
  .hint{{color:#b9aed6;font-size:13px}}
  .steps{{display:flex;gap:6px;margin:12px 0}}
  .step{{flex:1;text-align:center;padding:8px 4px;border-radius:8px;background:#241d38;color:#b9aed6;font-size:13px}}
  .step.on{{background:#6c4fd8;color:#fff;font-weight:bold}}
  .castwrap{{display:flex;gap:10px;overflow-x:auto;padding:6px 0}}
  .castcard{{display:flex;gap:8px;background:#201a33;border:1px solid #3d3358;border-radius:10px;padding:8px;min-width:210px;align-items:center}}
  .castprev{{width:56px;height:100px;object-fit:contain;background:#282040;border-radius:8px}}
  details{{background:#1d1830;border:1px solid #3d3358;border-radius:10px;padding:10px;margin:12px 0}}
  summary{{cursor:pointer;font-weight:bold;padding:4px}}
  ol.stages{{margin:8px 0;padding-right:22px}}
  .hidden{{display:none}}
</style>
</head>
<body>
<h1>🎬 استوديو الشخصيات العامة</h1>
<div class="steps">
  <div class="step {'on' if step>=1 else ''}">١ السكربت</div>
  <div class="step {'on' if step>=2 else ''}">٢ تحليل المشاهد</div>
  <div class="step {'on' if step>=3 else ''}">٣ مراجعة الشخصيات والمشاهد</div>
  <div class="step {'on' if step>=4 else ''}">٤ إنتاج الفيديو</div>
</div>
<p class="hint">الصق السكربت كاملًا واضغط زر التحليل: سيقسّمه النظام تلقائيًا إلى مشاهد ويستخرج الشخصيات، ثم تراجع وتضغط «أنشئ الفيديو كاملًا».</p>
{f'<div class="msg">{message}</div>' if message else ''}

<h2>١) السكربت</h2>
<form method="post" action="/analyze" id="analyzeForm">
  <label>عنوان الفيديو
    <input name="title" value="{esc(story.get('title') or '')}"></label>
  <label>السكربت الكامل (الصق القصة هنا)
    <textarea name="script" rows="10" placeholder="الصق قصتك كاملة هنا…">{esc(script_text or SAMPLE_SCRIPT)}</textarea></label>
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

<div id="reviewBlock" class="{analyzed}">
<h2>٢ + ٣) الشخصيات المستخرجة والمشاهد (راجع وعدّل)</h2>
<div class="castwrap">{cast_html or '<span class="hint">لا توجد شخصيات مستخرجة بعد — حلّل السكربت أولًا.</span>'}</div>

<h2>فتح قصة محفوظة أو مثال (الوضع المتقدم اليدوي)</h2>
<form method="get" action="/">
  <div class="row">
    <div><select name="open">{stories_opts}</select></div>
    <div><button type="submit">فتح القصة</button></div>
  </div>
</form>

<h2>حذف قصة محفوظة</h2>
<p class="hint">يحذف ملف القصة المحددة فقط من مجلد <span dir="ltr">stories/</span>. لا تُحذف الأمثلة الجاهزة ولا أي ملفات أخرى. اكتب اسم الملف كما هو في خانة التأكيد ثم اضغط الزر.</p>
<form method="post" action="/delete" id="deleteForm" onsubmit="return confirmDeleteStory()">
  <div class="row">
    <div><select name="deletefile" id="deleteFileSel">{stories_opts}</select></div>
    <div><input name="confirm" id="deleteConfirm" placeholder="اكتب اسم الملف للتأكيد" autocomplete="off"></div>
    <div><button type="submit" class="danger">حذف القصة بالكامل</button></div>
  </div>
</form>
<script>
function confirmDeleteStory() {{
  var f = document.getElementById('deleteFileSel').value;
  var c = document.getElementById('deleteConfirm').value.trim();
  if (c !== f) {{ alert('اكتب اسم الملف كما هو (' + f + ') للتأكيد على الحذف.'); return false; }}
  return confirm('حذف القصة «' + f + '» نهائيًا؟ لا يمكن التراجع.');
}}
</script>

<form method="post" action="/save" id="storyForm">
  <input type="hidden" id="castField" value="{esc(json.dumps(story.get('characters') or [], ensure_ascii=False))}">
  <h2>بيانات القصة</h2>
  <label>اسم ملف الحفظ (بدون .json)
    <input name="savename" value="{esc(save_name)}"></label>
  <label>عنوان الفيديو
    <input name="title2" value="{esc(story.get('title') or '')}"></label>
  <label>سطر فرعي تحت العنوان
    <input name="subtitle" value="{esc(story.get('subtitle') or '')}"></label>

  <h2>المشاهد</h2>
  <div id="scenes">{scenes_html}</div>
  <button type="button" onclick="addScene()">+ إضافة مشهد جديد</button>

  <h2>٤) إنتاج الفيديو</h2>
  <label class="chk"><input type="checkbox" name="tts" checked> توليد تعليق صوتي عربي تلقائيًا (Edge-TTS)</label>
  <label>الصوت
    <select name="voice">{voices_opts}</select></label>
  <p>
    <button type="submit" name="action" value="save">حفظ القصة فقط</button>
    <button type="submit" name="action" value="render" class="primary">🎬 أنشئ الفيديو كاملًا</button>
  </p>
</form>
</div>

<h2>حالة الإنتاج</h2>
<div>
  <p>الحالة: <strong>{esc(job_state)}</strong> — {esc(JOB.get('msg',''))}</p>
  {stages_html}
  {f'<p><a href="/download" style="color:#8affc1;font-size:17px">⬇ تنزيل الفيديو short.mp4</a></p>' if JOB.get('file') else ''}
  {f'<pre class="log">{esc(JOB.get("log",""))}</pre>' if JOB.get('log') else ''}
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
    <label>وصف الحدث <textarea data-f="description" rows="2"></textarea></label>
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
function moveScene(btn){{
  const s = btn.closest('[data-scene]');
  if (btn.textContent.includes('فوق') && s.previousElementSibling) s.parentElement.insertBefore(s, s.previousElementSibling);
  if (btn.textContent.includes('تحت') && s.nextElementSibling) s.parentElement.insertBefore(s.nextElementSibling, s);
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
    const durEl = s.querySelector('[data-dur]');
    if (durEl && durEl.textContent.trim()) sc.duration_sec = parseFloat(durEl.textContent);
    // preserve director shots/env + character ref_ids exactly as analyzed
    const keep = s.querySelector('[data-keep]');
    if (keep && keep.value) {{
      try {{
        const kept = JSON.parse(keep.value);
        if (kept.env) sc.env = kept.env;
        if (Array.isArray(kept.shots) && kept.shots.length) sc.shots = kept.shots;
        if (Array.isArray(kept.characters)) {{
          s.querySelectorAll('[data-char]').forEach((cEl, ci)=>{{
            const orig = kept.characters[ci];
            if (orig && orig.ref_id) cEl.dataset.refId = orig.ref_id;
          }});
        }}
      }} catch (err) {{}}
    }}
    sc.characters = [];
    s.querySelectorAll('[data-char]').forEach(c=>{{
      const cc = collectChar(c);
      if (c.dataset.refId) cc.ref_id = c.dataset.refId;
      sc.characters.push(cc);
    }});
    scenes.push(sc);
  }});
  const data = {{
    title: document.querySelector('[name="title2"]').value,
    subtitle: document.querySelector('[name="subtitle"]').value,
    palette: {json.dumps(DEFAULT_PALETTE)},
    characters: [],
    scenes: scenes
  }};
  try {{ data.characters = JSON.parse(document.getElementById('castField').value || '[]'); }} catch (err) {{}}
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

    def _form(self):
        length = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(length).decode("utf-8", "ignore")
        return {k: v[0] for k, v in parse_qs(raw).items()}

    def do_GET(self):
        u = urlparse(self.path)
        qs = {}
        if u.query:
            for part in u.query.split("&"):
                if "=" in part:
                    k, v = part.split("=", 1)
                    qs[k] = unquote_plus(v)
        try:
            if u.path == "/charpreview":
                cfg = json.loads(unquote_plus(qs.get("cfg", "{}")))
                self.send_bytes(char_preview_png(cfg), "image/png")
                return
            if u.path == "/preview":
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
            open_file = qs.get("open", "")
            story, cur = None, ""
            if open_file:
                try:
                    story = read_story(open_file)
                    cur = open_file
                except Exception as e:
                    self.send_html(page_html(message=f"تعذّر فتح الملف: {e}"))
                    return
            self.send_html(page_html(story, cur, script_text=story_script_text(story) if story else "", step=2 if story else 1))
        except Exception as e:
            self.send_html(f"<div class='err'>خطأ: {e}</div>", 500)

    def do_POST(self):
        u = urlparse(self.path)
        form = self._form()
        if u.path == "/delete":
            try:
                deleted = delete_story(form.get("deletefile", ""), form.get("confirm", ""))
                self.send_html(page_html(message=f"تم حذف القصة {deleted} نهائيًا من مجلد stories/. بقيت بقية القصص كما هي.", step=1))
            except Exception as e:
                self.send_html(page_html(message=f"تعذّر الحذف: {e} — لم يُحذف أي ملف.", step=1), 400)
            return
        if u.path == "/analyze":
            script = form.get("script", "")
            try:
                target = float(form.get("target_seconds") or 45)
            except Exception:
                target = 45.0
            try:
                story = analyze(script, target)
                if form.get("title"):
                    story["title"] = form["title"]
                # keep the analyzed cast/scenes as the current draft for review
                self.send_html(page_html(
                    story, "", f"تم تحليل السكربت: {len(story['scenes'])} مشهدًا و{len(story['characters'])} شخصية. راجع البطاقات بالأسفل ثم اضغط «أنشئ الفيديو كاملًا».",
                    script_text=script, step=3))
            except Exception as e:
                self.send_html(page_html(message=f"تعذّر تحليل السكربت: {e}", script_text=script, step=1), 400)
            return
        if u.path != "/save":
            self.send_html(page_html(message="مسار غير معروف"), 404)
            return
        try:
            data = json.loads(form.get("storyjson", "{}"))
            name = form.get("savename", "mystory")
            fname = save_story(name, data)
            if form.get("action") == "render":
                if JOB.get("state") == "running":
                    self.send_html(page_html(data, fname, "يوجد إنتاج جارٍ بالفعل، انتظر اكتماله ثم حدّث الصفحة.", script_text=story_script_text(data), step=4))
                    return
                t = threading.Thread(
                    target=run_render,
                    args=(fname, form.get("tts") == "on", form.get("voice", "")),
                    daemon=True,
                )
                t.start()
                self.send_html(page_html(data, fname,
                    "تم حفظ القصة وبدأ إنتاج الفيديو في الخلفية. حدّث الصفحة بعد قليل لمتابعة الحالة وتنزيل الفيديو.", script_text=story_script_text(data), step=4))
            else:
                self.send_html(page_html(data, fname, f"تم حفظ القصة في stories/{fname} بنجاح.", script_text=story_script_text(data), step=3))
        except Exception as e:
            self.send_html(f"<div class='err'>تعذّر الحفظ: {e}</div><p><a href='/'>رجوع</a></p>", 400)


def main():
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"Generic Characters Studio running at http://127.0.0.1:{PORT}")
    print("Open that address in your phone browser. Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
