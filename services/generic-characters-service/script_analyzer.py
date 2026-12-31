#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Generic Characters Service — script analyzer.

Turns a pasted Arabic script (plain text) into the same story JSON that
make_video.py already consumes. This is a deterministic, offline analyzer
(no external AI/API is assumed): it understands story flow by sentence
and paragraph boundaries, extracts recurring character names, maps common
Arabic role words to the existing role costumes, and picks expressions /
poses from simple Arabic cues in each scene.

Output contract (consumed by web_ui.py and dashboard-route.ts):
{
  "title": str, "subtitle": str,
  "characters": [ {id, name, base, role, outfit, headwear, hair_style,
                   hair_color, skin, beard, beard_color, age_hint, notes} ],
  "scenes": [ {text, narration, description, duration_sec,
               characters: [{ref_id, base, role, outfit, headwear,
                             hair_style, hair_color, skin, beard,
                             beard_color, expression, pose, flip}] } ]
}
"""
from __future__ import annotations

import re
import hashlib
import unicodedata
from collections import Counter, OrderedDict

# ------------------------------------------------------------------- lexicon
# Arabic cue -> existing character option (must match characters.py exactly)
ROLE_CUES = [
    # (keywords, role, base_hint)
    (("الملك", "ملكاً", "ملكًا"), "king", "man"),
    (("الوزير", "وزيره", "الوزير"), "vizier", "man"),
    (("الحراس", "الحرس", "حارس", "حراس"), "guard", "man"),
    (("القاضي", "قاضٍ", "قاضياً"), "judge", "man"),
    (("الشيخ", "شيخ القرية", "الشيخ الحكيم"), "elder", "man"),
    (("الطبيب", "الطبيبة"), "doctor", None),
    (("المعلم", "المعلّم", "المعلمة", "معلم", "مدرس"), "teacher", None),
    (("الفلاح", "الفلاحة"), "farmer", None),
    (("الطالب", "الطالبة", "تلميذ"), "student", None),
    (("الأم", "امه", "أمه"), "mother", "woman"),
    # --- "حبيت أقولك" channel cast (must match characters.py BASE_CHARACTERS) ---
    (("الحاج إبراهيم", "إبراهيم", "الحاج"), "haj_ibrahim", "haj_ibrahim"),
    (("أم خالد", "فاطمة"), "umm_khalid", "umm_khalid"),
    (("يوسف", "الشاب يوسف"), "youssef", "youssef"),
    (("عابد", "الأخ عابد", "عامل النظافة"), "abed", "abed"),
    (("سارة",), "sara", "sara"),
    (("سالم", "الأرنب سالم"), "salem", "salem"),
    (("الجدة نورة", "نورة", "الجدّة"), "noura", "noura"),
    (("الراوي الحكيم", "الراوي"), "narrator", "man"),
    (("جعفر",), "jaafar", "jaafar"),
    (("ظليم",), "zulaim", "zulaim"),
    # --- Spiritual channel world (عالم القناة الرسوحاني) — Haram-bound cast ---
    (("عم نوّاف", "نوّاف", "المؤذن", "مؤذن الحرم"), "nawwaf", "nawwaf"),
    (("عم ماجد", "ماجد", "سقّاء زمزم", "سقاء زمزم"), "majed", "majed"),
    (("ريما",), "rima", "rima"),
    (("أبو رامي", "رامي"), "abu_rami", "abu_rami"),
    (("غسان", "غسان التائب"), "ghassan", "ghassan"),
    (("الجدة سلوى", "سلوى"), "salwa", "salwa"),
    (("هدّاي", "الهدهد"), "hadday", "hadday"),
    (("ثريّا", "النملة"), "thurayya", "thurayya"),
    (("رجاء التابعي", "رجاء"), "rajaa", "rajaa"),
    (("الشبل أمين", "أمين"), "amin", "amin"),
]
# Display labels for role-only cast members (no personal name found in script)
ROLE_LABELS = {
    "haj_ibrahim": "الحاج إبراهيم", "umm_khalid": "أم خالد", "youssef": "يوسف",
    "abed": "الأخ عابد", "sara": "سارة", "salem": "سالم الأرنب",
    "noura": "الجدة نورة", "narrator": "الراوي الحكيم",
    "jaafar": "جعفر", "zulaim": "ظليم",
    "nawwaf": "عم نوّاف", "majed": "عم ماجد", "rima": "ريما",
    "abu_rami": "أبو رامي", "ghassan": "غسان التائب", "salwa": "الجدة سلوى",
    "hadday": "الهدهد هدّاي", "thurayya": "النملة ثريّا",
    "rajaa": "رجاء التابعي", "amin": "الشبل أمين",
}
# First-name token -> (base, role, signature note) for the channel cast
NAME_ALIASES = {
    "إبراهيم": ("haj_ibrahim", "haj_ibrahim", "شيخ الحرم: إحرام أبيض وعصا وسبحة"),
    "خالد": ("umm_khalid", "umm_khalid", "جدة الحرم: عباية سوداء وطرحة بيضاء"),
    "يوسف": ("youssef", "youssef", "الشاب الحالم: ثوب أبيض بسيط"),
    "عابد": ("abed", "abed", "عامل نظافة الحرم: زي رمادي وقبعة بيضاء"),
    "سارة": ("sara", "sara", "بطلة قصص العدالة: فستان سماوي وذيل حصان"),
    "سالم": ("salem", "salem", "الأرنب الكرتوني: معطف أخضر ووشاح أحمر"),
    "نورة": ("noura", "noura", "راوية القناة: عباءة فوشيا ونظارة ذهبية"),
    "جعفر": ("jaafar", "jaafar", "الظالم الكبير: ثوب ذهبي وشماغ"),
    "ظليم": ("zulaim", "zulaim", "التابع الأعمى: لباس أسود كامل"),
    "نوّاف": ("nawwaf", "nawwaf", "مؤذن الحرم: غترة بيضاء وعقال ولحية بيضاء"),
    "ماجد": ("majed", "majed", "سقّاء زمزم: صينية أكواب لامعة ومنشفة على الحزام"),
    "ريما": ("rima", "rima", "الطفلة الحافظة: جلباب وردي ومصحف ذهبي على الصدر"),
    "رامي": ("abu_rami", "abu_rami", "المعتمر الذي يرى بالقلب: نظارة سوداء وعصا بيضاء حمراء"),
    "غسان": ("ghassan", "ghassan", "الشاب التائب: قميص أبيض بسيط ولحية خفيفة"),
    "سلوى": ("salwa", "salwa", "الجدة المعتمرة: عباءة سماوية وصورة زوجها الراحل"),
    "هدّاي": ("hadday", "hadday", "هدهد الأنبياء: تاج برتقالي ورسالة ملفوفة في قدمه"),
    "ثريّا": ("thurayya", "thurayya", "نملة الوادي: قرونا استشعار ومعطف ورقي ذهبي"),
    "رجاء": ("rajaa", "rajaa", "راوي السيرة: عمامة بيضاء ومحفظة مخطوطات جلدية"),
    "أمين": ("amin", "amin", "الشبل الرمضاني: طاقية وفانوس أخضر وسلة تمر"),
}
FEMALE_WORDS = ("امرأة", "فتاة", "بنت", "أم", "ملكة", "أميرة", "زوجة", "سيدة", "جدّة", "جدة")
MALE_WORDS = ("رجل", "ولد", "شاب", "ملك", "شيخ", "أب", "جد", "صبي", "فتى")
CHILD_WORDS = ("ولد", "بنت", "طفل", "طفلة", "صبي", "صغيرة", "صغير")
EXPRESSION_CUES = [
    (("فرح", "سعيد", "ضحك", "ابتسم", "مسرور", "بهجة"), "happy"),
    (("حزين", "حزن", "بكى", "دموع", "يأس"), "sad"),
    (("غضب", "غاضب", "صرخ", "ثائر"), "angry"),
    (("تفاجأ", "دهش", "مندهش", "مفاجأة", "عجب"), "surprised"),
    (("فكّر", "يفكر", "تأمل", "حيرة", "احتار"), "thinking"),
    (("فخور", "اعتز", "نصر", "انتصار", "مجيد"), "proud"),
]
POSE_CUES = [
    (("مشى", "يمشي", "سار", "ركض", "جرى", "رحل", "ذهب"), "walk"),
    (("أشار", "يشير", "أومأ", "دلّ"), "point"),
    (("لوّح", "يلوح", "رحّب"), "wave"),
    (("جلس", "يجلس", "قعد", "استقر"), "sit"),
]
OUTFIT_CUES = [
    (("جلابية", "جلابه"), ["galabeya_white", "galabeya_teal", "galabeya_maroon"]),
    (("عباية",), ["abaya_black", "abaya_plum"]),
    (("بدلة", "بدله"), ["suit_navy", "suit_grey"]),
    (("بالطو أبيض", "روب أبيض", "معطف الطبيب"), ["doctor_white"]),
    (("رياضي", "ملابس رياضية"), ["sport_blue", "sport_pink", "sport_green"]),
    (("فستان",), ["dress_blue", "dress_rose", "dress_green"]),
]
HEADWEAR_CUES = [
    (("عمامة", "عمامه"), "turban"),
    (("تاج", "تاجه"), "crown"),
    (("قبعة رياضية", "كاب"), "cap"),
    (("برنيطة", "قبعة"), "hat"),
    (("حجاب", "محجبة"), "hijab"),
    (("كوفية", "شماغ", "غترة"), "keffiyeh"),
    (("نظارة", "نظاره"), "glasses"),
]
# Name-like words that are not character names
NAME_STOP = {
    "كان", "كانت", "في", "من", "إلى", "على", "أن", "إن", "ما", "لا", "لم", "لن",
    "هذا", "هذه", "ذلك", "التي", "الذي", "مع", "بعد", "قبل", "عند", "لدى",
    "يوم", "يوماً", "ذات", "مرة", "زمان", "قرية", "مدينة", "المدينة", "القرية",
    "الله", "رب", "الناس", "الجميع", "كل", "بعض", "آخر", "أخرى", "الأخرى",
    "أحد", "إحدى", "رجل", "امرأة", "ولد", "بنت", "فتاة", "شاب", "شيخ",
    "ملك", "وزير", "قاض", "قاضي", "طبيب", "معلم", "فلاح", "طالب",
    "قال", "قالت", "سأل", "سألت", "أجاب", "أجابت", "رد", "ردت",
    "وفي", "وفى", "ثم", "حتى", "إذا", "لما", "عندما", "حين", "بينما",
    "أحب", "جاءت", "جاء", "ذهب", "ذهبت", "كانت", "كانوا", "أصبح", "أصبحت",
    "عم", "وجد", "عاد", "عادت", "فرحت", "فرح", "ابتسمت", "حزينة", "حزين",
    "صغيرة", "صغير", "كبيرة", "كبير", "جديدة", "جديد", "أول", "أخير",
    "يا", "بني", "ابني", "يا", "أيها", "أيتها", "توقف", "اتق", "الله",
    "حبيبتي", "حبيبي", "آية", "ايه", "رسالة", "رساله",
    "قليلًا", "قليلاً", "قليل", "كثير", "كل", "النهاية", "البداية", "الأيام",
    # common verbs / pronouns / adverbs that recur but are never names
    "خرج", "خرجت", "دخل", "دخلت", "مشى", "يمشي", "ركض", "جرى", "ذهب", "عاد", "عادت", "عن",
    "يبحث", "بحث", "نطق", "قال", "قالت", "شاهد", "رأى", "رأت", "نظر", "ينظر", "حوله", "حولها",
    "عنها", "عنه", "منها", "منه", "لها", "له", "معًا", "معا", "وهما", "وهو", "وهي",
    "أمسك", "حمل", "أخذ", "جلس", "جلست", "جلسا", "وقف", "وقفت", "أشار", "لوّح", "اقترب", "اقتربت",
    "يرسم", "يرسمان", "يلعب", "يلعبان", "ضحك", "ضحكا", "فرح", "فرحين", "سعيد", "سعيدة",
    "صديقه", "صديقته", "صديقيه", "أخيه", "أخته", "منزله", "منزلها", "بيده", "بيدها",
    "الآن", "اليوم", "أمس", "غدًا", "هناك", "هنا", "أين", "متى", "كيف", "لماذا",
    # prepositions / place adverbs / common nouns: frequent but never names
    # ("جلسا معًا تحت الشجرة" must not produce a character named «تحت»)
    "تحت", "فوق", "أمام", "أمامه", "أمامها", "خلف", "خلفه", "خلفها", "بين", "بينهما",
    "حول", "قرب", "قربه", "بجانب", "يمين", "يسار", "وسط", "داخل", "خارج",
    "منذ", "خلال", "حتى", "لدى", "عند", "قبل", "بعد",
    "جاء", "ذهبت", "خرجوا", "دخلوا", "ركضت", "ركضوا", "قرآ", "قرأ", "قرأت",
    "وجدت", "وجدوا", "أطفال", "أخيها", "أخوها", "أخاها",
    "قصة", "قصص", "حكاية", "حديقة", "شجرة", "مقعد", "كتاب", "كرة", "منزل",
    # attached pronouns / plurals / collectives that must never become names:
    # "يمشي معها" -> «معها» is not a person, "بينهم" likewise, and a bare
    # plural role word ("حراس" without «ال») is a group cue, not a name.
    "معها", "معه", "بينهم", "بينها", "بينهما", "حولهم", "حواليها", "حوليه",
    "حراس", "حرس", "جنود", "نساء", "رجال", "طلاب", "فلاحون", "معلمون",
    "خروفها", "خروفهم", "خروف", "بقرتها", "بقرة", "دجاجتها", "كلبها", "قطتها",
    "رعيته", "رعيتها", "مملكته", "مملكتها", "قريته", "قريتها", "بيته", "بيتها",
    "قصته", "قصتها", "يدها", "يده", "عينيها", "عينيه", "قلبها", "قلبه",
    "صديقتها", "صديقها", "أمها", "أمه", "أباها", "أباه", "أخوها", "أخاها",
    "أختها", "أختاه", "ابنتها", "ابنها", "زوجتها", "زوجها", "جارتها", "جارها",
}
DIALOGUE_VERBS = ("قال", "قالت", "سأل", "سألت", "أجاب", "أجابت", "ردّ", "ردت", "صرخ", "همس", "نطق", "تحدث", "حدّث")
# Leading roles that stay in the cast even when personal names also exist
# (a story told about "الملك" and "مريم" needs both, not مريم alone).
LEAD_ROLES = {"king", "mother", "elder"}


def _norm(text: str) -> str:
    text = unicodedata.normalize("NFKC", text or "")
    return text


def _clean_token(tok: str) -> str:
    """Strip attached punctuation/clitics so 'ليلى،' and 'سامي.' count as
    the bare name 'ليلى' / 'سامي'."""
    t = tok.strip("،؛.!؟?؛:«»\"'()[]")
    t = t.lstrip("و") if len(t) > 3 else t
    return t


def _contains_any(text: str, words) -> bool:
    return any(w in text for w in words)


def _arabic_name_in_text(text: str, name: str) -> bool:
    """Match a character name respecting Arabic word boundaries (allowing
    common proclitics و/ف/ب/ك/ل) so short names do not match substrings."""
    if not text or not name:
        return False
    n = name.strip()
    if not n:
        return False
    if " " in n:
        return n in text
    pattern = rf"(?<![\u0600-\u06FF])[وفبكل]?{re.escape(n)}(?![\u0600-\u06FF])"
    return re.search(pattern, text) is not None


def _pick(seq, i=0):
    return seq[i % len(seq)] if seq else None


# ------------------------------------------------------------------- splitting
def split_script(script: str, target_seconds: float = 45.0):
    """Split pasted text into logical scenes.

    Paragraph breaks are scene breaks. Inside a paragraph, sentences are
    grouped so each scene lasts roughly 4-10 seconds of narration
    (Arabic narration ~13 chars/sec in the renderer timing model).
    """
    text = _norm(script).replace("\r\n", "\n").replace("\r", "\n")
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    if not paragraphs:
        paragraphs = [p.strip() for p in text.splitlines() if p.strip()]
    scenes_text = []
    for para in paragraphs:
        # sentences: keep Arabic/English terminators attached
        sentences = [s.strip() for s in re.findall(r"[^.!؟?؛;\n]+[.!؟?؛;]?", para) if s.strip()]
        if not sentences:
            sentences = [para]
        buf, buf_len = "", 0
        for s in sentences:
            slen = len(s)
            if buf and (buf_len + slen > 130 or buf_len >= 55):
                scenes_text.append(buf.strip())
                buf, buf_len = s, slen
            else:
                buf = f"{buf} {s}".strip() if buf else s
                buf_len += slen
        if buf.strip():
            scenes_text.append(buf.strip())
    if not scenes_text and text.strip():
        scenes_text = [text.strip()]
    return scenes_text


def extract_title(script: str, fallback="قصتي الجديدة"):
    lines = [l.strip() for l in _norm(script).splitlines() if l.strip()]
    if not lines:
        return fallback, ""
    first = lines[0]
    # A short first line (<= 60 chars) followed by a blank-ish break reads as a title.
    if len(first) <= 60 and len(lines) > 1:
        return first.strip("# ").strip(), ""
    return fallback, ""


# ------------------------------------------------------------------- characters
def _detect_base(name: str, context: str, role: str | None):
    first = name.split()[0] if name.split() else name
    if first in NAME_ALIASES:
        return NAME_ALIASES[first][0]
    if role:
        for words, r, base_hint in ROLE_CUES:
            if r == role and base_hint:
                return base_hint
    low = f"{name} {context}"
    female_names = {"مريم", "فاطمة", "عائشة", "خديجة", "زينب", "هند", "ليلى", "نور", "سارة", "ريم", "منى", "هدى", "أسماء", "رنا", "دينا", "شيماء", "إيمان", "حنان", "سعاد", "جميلة", "كريمة", "لطيفة", "نادية", "سلوى", "وفاء", "ابتسام", "أمل", "فرح", "ياسمين", "لينا", "رشا"}
    if name.split()[0] in female_names:
        return "girl" if _contains_any(low, CHILD_WORDS) else "woman"
    if _contains_any(low, ("هي", "لها", "ابنتها", "أمها")) and not _contains_any(low, ("هو", "له")):
        return "girl" if _contains_any(low, CHILD_WORDS) else "woman"
    if _contains_any(low, CHILD_WORDS):
        return "girl" if _contains_any(low, FEMALE_WORDS) else "boy"
    if _contains_any(low, FEMALE_WORDS):
        return "woman"
    if _contains_any(low, MALE_WORDS):
        return "man"
    return "man"


def _role_near_name(name: str, scenes_text, scene_ids):
    """Role of a named character from role words in the SAME sentence/clause
    as the name (within ~6 words), so another character's role never leaks."""
    for si in scene_ids:
        st = scenes_text[si]
        for sentence in re.split(r"[.!؟?؛;\n]", st):
            toks = sentence.split()
            for i, tok in enumerate(toks):
                if tok.strip("،,") == name:
                    window = " ".join(toks[max(0, i - 6): i + 7])
                    for words, role, _b in ROLE_CUES:
                        if _contains_any(window, words):
                            return role
                    if _contains_any(window, ("أميرة", "الأميرة")):
                        return "mother"
                    return ""
    return ""


def extract_characters(scenes_text):
    """Find recurring proper names and role mentions; build a unified cast."""
    full = "\n".join(scenes_text)
    # candidate names: capitalised-ish Arabic tokens followed/preceded by verbs or vocatives
    token_re = re.compile(r"[\u0600-\u06FF]{2,18}")
    freq = Counter()
    contexts = {}
    for idx, st in enumerate(scenes_text):
        for tok in token_re.findall(st):
            tok = _clean_token(tok)
            if tok in NAME_STOP or tok.startswith("ال"):
                continue
            freq[tok] += 1
            contexts.setdefault(tok, []).append(idx)
    # vocative / speech patterns give strong name signals
    strong = Counter()
    for st in scenes_text:
        for m in re.findall(r"(?:يا|أيها|أيتها)\s+([\u0600-\u06FF]{2,18})", st):
            m = _clean_token(m)
            if m not in NAME_STOP:
                strong[m] += 1
        for m in re.findall(r"([\u0600-\u06FF]{2,18})\s+(?:قال|قالت|سأل|سألت|أجاب|أجابت|ردّ|صرخ|همس)", st):
            m = _clean_token(m)
            if m not in NAME_STOP:
                strong[m] += 1
        # Arabic VSO order: the token right after a motion/speech verb is
        # the subject ("جاء ساميُ أخوها"، "وجدت ليلى الكرةَ") — this catches
        # names mentioned only once, which frequency alone would miss
        for m in re.findall(r"(?:^|[\s،؛.])(?:جاء|جاءت|ذهب|ذهبت|عاد|عادت|خرج|خرجت|دخل|دخلت|ركض|ركضت|مشى|يمشي|سار|جلس|جلست|وقف|وقفت|نظر|نظرت|وجد|وجدت|وجدوا|أمسك|أمسكت|حمل|حملت|أخذ|أخذت|بحث|يبحث|قال|قالت|سأل|سألت|أجاب|أجابت|صرخ|همس|نطق|تحدث)\s+([\u0600-\u06FF]{2,18})", st):
            m = _clean_token(m)
            if m not in NAME_STOP and not m.startswith("ال"):
                strong[m] += 1
    names = [n for n, c in freq.items() if c >= 2 or strong.get(n, 0) >= 1]
    names = [n for n in names if not _contains_any(n, ("يوم", "ليلة", "صباح", "مساء"))]
    # keep the most frequent; cap at 20 so both channel casts fit together
    names.sort(key=lambda n: (-(freq[n] + 3 * strong.get(n, 0)), n))
    # drop a bare first name when a fuller form of the same channel character
    # is also present (e.g. "إبراهيم" next to "الحاج إبراهيم"), and never add
    # two cast members with the same channel role
    seen_roles = set()
    uniq_names = []
    for n in sorted(names, key=lambda x: -len(x)):
        alias = NAME_ALIASES.get(n.split()[0]) if n.split() else None
        if alias and alias[1] in seen_roles:
            continue
        uniq_names.append(n)
        if alias:
            seen_roles.add(alias[1])
    names = uniq_names
    names = names[:20]

    # role-only characters (e.g. "الملك" with no personal name) still deserve a cast entry
    cast = []
    used_roles = set()
    for name in names:
        ids = contexts.get(name, [])
        ctx = " ".join(scenes_text[i] for i in ids)
        role = _role_near_name(name, scenes_text, ids)
        base = _detect_base(name, ctx, role or None)
        notes = ""
        if name.split()[0] in NAME_ALIASES:
            base, role, notes = NAME_ALIASES[name.split()[0]]
        cast.append({
            "id": f"c{len(cast)+1}", "name": name, "base": base, "role": role,
            "outfit": "", "headwear": "", "hair_style": "", "hair_color": "",
            "skin": "", "beard": False, "beard_color": "",
            "age_hint": ("طفل" if base in ("boy", "girl") else "بالغ"),
            "notes": notes,
            "_scenes": set(contexts.get(name, [])),
        })
        if role:
            used_roles.add(role)
    # add generic role figures mentioned but never named
    for words, role, base_hint in ROLE_CUES:
        if role in used_roles:
            continue
        # keep the hero role even beside personal names; other role figures
        # are added only when no personal name already covers that role
        if role not in LEAD_ROLES and cast:
            continue
        if _contains_any(full, words):
            base = base_hint or _detect_base(role, full, role)
            label = ROLE_LABELS.get(role) or (words[0].replace("ال", "", 1) if words else role)
            cast.append({
                "id": f"c{len(cast)+1}", "name": label, "base": base, "role": role,
                "outfit": "", "headwear": "", "hair_style": "", "hair_color": "",
                "skin": "", "beard": False, "beard_color": "",
                "age_hint": "بالغ",
                "notes": ("شخصية مذكورة بدورها فقط"
                          + (" — " + ROLE_LABELS[role] if role in ROLE_LABELS else "")),
                "_scenes": set(i for i, st in enumerate(scenes_text) if _contains_any(st, words)),
            })
            used_roles.add(role)
        if len(cast) >= 20:
            break
    if not cast:
        cast = [{
            "id": "c1", "name": "الراوي البصري", "base": "man", "role": "",
            "outfit": "", "headwear": "", "hair_style": "", "hair_color": "",
            "skin": "", "beard": False, "beard_color": "",
            "age_hint": "بالغ", "notes": "شخصية افتراضية عند غياب أسماء صريحة",
            "_scenes": set(range(len(scenes_text))),
        }]
    # apply outfit/headwear cues from the whole script to each cast member
    for member in cast:
        ctx = " ".join(scenes_text[i] for i in sorted(member["_scenes"])) or full
        if member["name"] in ctx or _contains_any(ctx, (member["role"],)):
            for words, outfits in OUTFIT_CUES:
                if _contains_any(ctx, words):
                    member["outfit"] = _pick(outfits, int(member["id"][1:]) - 1)
                    break
            for words, hw in HEADWEAR_CUES:
                if _contains_any(ctx, words):
                    member["headwear"] = hw
                    break
        if member["role"] == "mother" and not member["headwear"]:
            member["headwear"] = "hijab"
        if member["role"] == "elder":
            member["beard"] = True
            member["beard_color"] = "grey"
            member["hair_color"] = "white"
    return cast


# ------------------------------------------------------------------- scenes
def _scene_expression(text: str, default="neutral"):
    for words, expr in EXPRESSION_CUES:
        if _contains_any(text, words):
            return expr
    return default


def _scene_pose(text: str, default="stand"):
    for words, pose in POSE_CUES:
        if _contains_any(text, words):
            return pose
    return default


def _short_caption(text: str, limit=90):
    t = " ".join(text.split())
    if len(t) <= limit:
        return t
    cut = t[:limit]
    # prefer a clause boundary
    for sep in ("،", "؛", ":", " "):
        pos = cut.rfind(sep)
        if pos > 40:
            return cut[:pos].strip() + "…"
    return cut.strip() + "…"


def _description(text: str, members):
    who = "، ".join(m["name"] for m in members) if members else "بدون شخصية ظاهرة"
    return f"يظهر في المشهد: {who}. الحدث: {' '.join(text.split())[:110]}"


def analyze_script(script: str, target_seconds: float = 45.0):
    script = _norm(script or "")
    if not script.strip():
        raise ValueError("السكربت فارغ: الصق نص القصة أولًا")
    title, subtitle = extract_title(script)
    body = script
    first_lines = [l.strip() for l in script.splitlines() if l.strip()]
    if first_lines and first_lines[0].strip("# ").strip() == title and title != "قصتي الجديدة":
        body = "\n".join(script.splitlines()[1:])
    scenes_text = split_script(body, target_seconds)
    if not scenes_text:
        raise ValueError("تعذّر تقسيم السكربت إلى مشاهد")
    cast = extract_characters(scenes_text)

    scenes = []
    for si, st in enumerate(scenes_text):
        present = []
        for member in cast:
            appears = _arabic_name_in_text(st, member["name"]) or (
                bool(member["role"]) and _contains_any(st, (member["role"],))
            )
            if si in member["_scenes"] or appears:
                present.append(member)
        # dual pronouns (جلسا، عادا، وهما...) mean "both of them": when a
        # scene refers to the pair without naming anyone, bring the two
        # most-present cast members on stage together.
        if not present and len(cast) >= 2 and _contains_any(st, ("جلسا", "عادا", "وهما", "معًا", "معا", "يلعبان", "يرسمان", "ضحكا", "فرحا")):
            ranked = sorted(cast, key=lambda m: -len(m["_scenes"]))
            present = ranked[:2]
        elif len(present) == 1 and len(cast) >= 2 and _contains_any(st, ("جلسا", "عادا", "وهما", "معًا", "معا", "معاً", "يلعبان", "يرسمان", "ضحكا", "فرحا")):
            # dual pronoun with only one partner named ("جاء سامي... جلسا"):
            # bring the other most-present cast member on stage with them
            ranked = sorted(cast, key=lambda m: -len(m["_scenes"]))
            for cand in ranked:
                if cand is not present[0]:
                    present.append(cand)
                    break
        present = present[:4]
        if not present:
            present = [cast[0]]
        expr = _scene_expression(st)
        pose = _scene_pose(st)
        chars = []
        for ci, member in enumerate(present):
            cfg = {
                "ref_id": member["id"],
                "base": member["base"],
                "expression": expr,
                "pose": pose if ci == 0 else "stand",
            }
            for k in ("role", "outfit", "headwear", "hair_style", "hair_color", "skin", "beard_color"):
                if member.get(k):
                    cfg[k] = member[k]
            if member.get("beard"):
                cfg["beard"] = True
            if ci >= 2:
                cfg["flip"] = True
            chars.append(cfg)
        duration = max(2.2, len(st) / 13.0)
        scenes.append(OrderedDict([
            ("text", _short_caption(st)),
            ("narration", st),
            ("description", _description(st, present)),
            ("duration_sec", round(duration, 1)),
            ("characters", chars),
        ]))

    public_cast = []
    for member in cast:
        m = dict(member)
        m.pop("_scenes", None)
        public_cast.append(m)
    story = {
        "title": title,
        "subtitle": subtitle,
        "palette": [[[30, 34, 66], [84, 52, 96]], [[24, 44, 52], [46, 96, 88]], [[52, 38, 28], [96, 64, 40]]],
        "characters": public_cast,
        "scenes": scenes,
        "meta": {
            "engine": "offline-arabic-analyzer",
            "scenes": len(scenes),
            "characters": len(public_cast),
            "target_seconds": target_seconds,
            "source_sha256": hashlib.sha256(script.encode("utf-8")).hexdigest()[:16],
        },
    }
    # cinematic layer: environments + shot lists + actor tracks (additive;
    # old consumers that ignore "shots" keep working unchanged)
    try:
        from director import direct_story
        story = direct_story(story)
        story["meta"]["director"] = "shots-v1"
    except Exception:
        pass
    return story


if __name__ == "__main__":
    import json, sys
    text = sys.stdin.read() if len(sys.argv) < 2 else open(sys.argv[1], encoding="utf-8").read()
    print(json.dumps(analyze_script(text), ensure_ascii=False, indent=2))
# Leading roles that stay in the cast even when personal names also exist
# (a story told about "الملك" and "مريم" needs both, not مريم alone).
