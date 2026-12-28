#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Generic Characters Service — story director (text -> shots).

The analyzer (script_analyzer.py) already knows WHO is in each scene and
WHAT the narration says. This module decides HOW it should be filmed:

  * environment per scene (house door, garden, street, palace, school...)
    inferred from Arabic location cues in the narration
  * shot list per scene: the scene text is split at action beats
    (ثم / بعد ذلك / فـ / وعندما...) and each beat becomes its own shot with
    its own framing (wide establishing -> medium action -> close reaction)
  * actor tracks per shot: enter through the door, walk across the garden,
    search/look around, approach the other character, sit and draw with a
    prop in hand... all derived from verb cues, positions normalised to
    the stage width (0..1) so spatial relations stay continuous
  * props detected from the text (كرة، كتاب، ورقة وقلم...)

Output is attached to each scene as scene["shots"] — an additive field.
Old story JSON without "shots" keeps rendering through the legacy path,
and scenes the director cannot improve stay a single static shot.
"""
from __future__ import annotations

import re

# ------------------------------------------------------------------- cues
ENV_CUES = [
    # (keywords, environment)
    (("منزل", "بيت", "دار", "باب", "خرج من"), "house_out"),
    (("غرفة", "داخل", "جلس في"), "house_in"),
    (("حديقة", "بستان", "أشجار", "زهور", "عشب"), "garden"),
    (("شارع", "طريق", "زقاق"), "street"),
    (("قصر", "عرش", "مملكة", "ملك", "وزير"), "palace"),
    (("مدرسة", "فصل", "معلم", "تلميذ", "طالب"), "school"),
    (("حقل", "مزرعة", "قرية", "فلاح"), "field"),
    (("سوق", "متجر", "باعة"), "market"),
    (("ليل", "قمر", "نجوم", "مساء"), "night"),
]
PROP_CUES = [
    (("كرة", "الكرة"), "ball"),
    (("كتاب", "الكتاب", "دفتر"), "book"),
    (("ورقة", "أوراق"), "paper"),
    (("قلم", "أقلام"), "pencil"),
    (("حقيبة", "محفظة"), "bag"),
    (("مصباح", "فانوس"), "lamp"),
    (("زهرة", "وردة"), "flower"),
    (("عصا",), "stick"),
    (("مفتاح"), "key"),
    (("كوب", "فنجان"), "cup"),
    (("مظلة"), "umbrella"),
]
# beat separators: a new visual beat starts after these connectors
BEAT_SPLIT = re.compile(r"(?<=[.!؟?؛])\s+|،\s*(?:ثم|بعد ذلك|بعدها|وبعدها|عندها|حينها|فجأة)\s+|،\s*ف(?=[\u0600-\u06FF])|؛\s*|\s+ثم\s+")
# (pattern, action) — checked against each beat's text
ACTION_CUES = [
    # Ordered most-specific first. "شاهد/رأى" (spotting someone) beats the
    # walk that follows in the same beat; explicit running beats walking;
    # approach beats walk; drawing beats sitting.
    (("شاهد", "رأى", "لاحظ", "لمح"), "wave"),
    (("لوّح", "يلوّح", "لوح", "رحّب"), "wave"),
    (("رسم", "يرسم", "يرسمان", "كتب", "يكتب", "رسمت"), "draw"),
    (("خرج", "خرجت", "غادر", "انطلق من الباب"), "exit_door"),
    (("بحث", "يبحث", "فتّش", "ينظر حوله", "تلفت"), "search"),
    (("اقترب", "اقتربت", "دنا", "قرب منه", "قربت منه", "لحق به"), "approach"),
    (("ركض", "جرى", "أسرع", "هرع"), "run"),
    (("لعب", "يلعب", "يلعبان", "ركلوا"), "play"),
    (("أمسك", "حمل", "حملت", "أخذ", "أخذت"), "hold"),
    (("دخل", "دخلت", "عاد إلى المنزل", "عادا"), "enter_door"),
    (("مشى", "يمشي", "سار", "توجه", "ذهب إلى", "انطلق"), "walk"),
    (("جلس", "جلست", "قعد", "جلسا"), "sit"),
    (("وقف", "وقفت", "نهض", "قام"), "stand_up"),
    (("أشار", "يشير", "دلّ", "أومأ"), "point"),
    (("نطق", "قال", "قالت", "سأل", "سألت", "أجاب", "أجابت"), "talk"),
]
EXPR_CUES = [
    (("فرح", "سعيد", "ضحك", "ابتسم", "مسرور", "بهجة"), "happy"),
    (("حزين", "حزن", "بكى", "دموع"), "sad"),
    (("غضب", "غاضب", "صرخ"), "angry"),
    (("تفاجأ", "دهش", "مندهش", "مفاجأة"), "surprised"),
    (("فكّر", "يفكر", "تأمل", "حيرة"), "thinking"),
    (("فخور", "اعتز", "انتصار"), "proud"),
]


def _contains_any(text, words):
    return any(w in text for w in words)


def detect_env(text, default="generic", prev=None):
    for words, env in ENV_CUES:
        if _contains_any(text, words):
            return env
    return prev or default


def detect_prop(text):
    # Whole-word match first (earliest mention wins); substring search is
    # only a fallback and never matches single letters.
    best = None
    best_pos = None
    tokens = re.findall(r"[\u0600-\u06FF]+", text or "")
    for item in PROP_CUES:
        words, prop = item[0], item[1]
        if isinstance(words, str):
            words = (words,)
        for w in words:
            if w in tokens:
                pos = tokens.index(w)
                if best_pos is None or pos < best_pos:
                    best, best_pos = prop, pos
    if best:
        return best
    for item in PROP_CUES:
        words, prop = item[0], item[1]
        if isinstance(words, str):
            words = (words,)
        for w in words:
            if len(w) >= 3 and w in (text or ""):
                return prop
    return "none"


def detect_action(text):
    for words, action in ACTION_CUES:
        if _contains_any(text, words):
            return action
    return None


def detect_expression(text, default="neutral"):
    for words, expr in EXPR_CUES:
        if _contains_any(text, words):
            return expr
    return default


def split_beats(text):
    """Split scene narration into visual beats (one shot each)."""
    parts = [p.strip(" ،؛") for p in BEAT_SPLIT.split(text or "") if p and p.strip(" ،؛")]
    beats = [p for p in parts if len(p) >= 6]
    if not beats:
        beats = [text.strip()] if text and text.strip() else []
    return beats[:5]


def _subject_ref(beat, members):
    """Which cast member (index) the beat is mainly about."""
    for i, m in enumerate(members):
        name = m.get("name") or ""
        role = m.get("role") or ""
        if name and name in beat:
            return i
        if role and role in beat:
            return i
    return 0


def _slot(i, n):
    """Normalised stage x for actor i of n (keeps spacing continuous)."""
    if n <= 1:
        return 0.5
    return 0.22 + 0.56 * (i / (n - 1))


def direct_scene(scene, cast_by_id, prev_env=None):
    """Attach a shot list to one analyzed scene. Returns (env, shots)."""
    text = scene.get("narration") or scene.get("text") or ""
    chars = scene.get("characters") or []
    members = []
    for ch in chars:
        member = cast_by_id.get(ch.get("ref_id")) or {}
        members.append({
            "ref_id": ch.get("ref_id") or f"s{i}" if False else ch.get("ref_id") or "",
            "name": member.get("name") or "",
            "role": member.get("role") or ch.get("role") or "",
        })
    env = detect_env(text, prev=prev_env)
    beats = split_beats(text)
    if not beats or not chars:
        return env, []
    # Scene default env = env of the FIRST beat (later beats may travel
    # home; that must not pull the opening beat to the destination).
    first_env = detect_env(beats[0], prev=prev_env)
    if first_env != "generic":
        env = first_env
    elif prev_env:
        env = prev_env
    n = len(members)
    # stable home slots per actor in this scene
    homes = [_slot(i, n) for i in range(n)]
    # the partner an actor approaches: nearest other member
    partner = {}
    for i in range(n):
        partner[i] = 1 if n > 1 and i == 0 else 0
    # plural/group actions apply to every present character at once
    group_actions = ("draw", "play", "sit", "wave", "enter_door", "exit_door", "walk")

    shots = []
    total_dur = float(scene.get("duration_sec") or max(2.2, len(text) / 13.0))
    weights = [max(1.0, len(b)) for b in beats]
    wsum = sum(weights) or 1.0
    for bi, beat in enumerate(beats):
        is_group = any(g in beat for g in ("جلسا", "يلعبان", "يرسمان", "معًا", "معا", "وهما", "عادا", "رجعا"))
        dur = total_dur * weights[bi] / wsum
        action = detect_action(beat)
        subj = _subject_ref(beat, members)
        prop = detect_prop(beat)
        expr = detect_expression(beat, None)
        actors = []
        for i, m in enumerate(members):
            ref = m["ref_id"] or f"a{i}"
            home = homes[i]
            applies = (i == subj) or (is_group and action in group_actions and n > 1)
            if action == "exit_door" and applies:
                if is_group and n > 1:
                    # sequential door crossing: members emerge one by one
                    track = {"ref_id": ref, "action": "door_seq", "x0": 0.37, "x1": home,
                             "pose": "walk", "prop": prop, "expression": expr,
                             "seq": i, "seq_n": n}
                else:
                    track = {"ref_id": ref, "action": "enter", "x0": 0.37, "x1": home,
                             "pose": "walk", "prop": prop, "expression": expr}
            elif action == "enter_door" and applies:
                if is_group and n > 1:
                    # sequential door crossing: members enter one by one,
                    # each vanishing into the doorway before the next moves
                    track = {"ref_id": ref, "action": "door_seq", "x0": home, "x1": 0.37,
                             "pose": "walk", "prop": prop, "expression": expr,
                             "seq": i, "seq_n": n}
                else:
                    track = {"ref_id": ref, "action": "exit", "x0": home, "x1": 0.37,
                             "pose": "walk", "prop": prop, "expression": expr}
            elif action == "run" and i == subj:
                track = {"ref_id": ref, "action": "run", "x0": max(0.08, home - 0.18),
                         "x1": min(0.92, home + 0.18), "pose": "run",
                         "prop": prop, "expression": expr}
            elif action == "walk" and applies:
                track = {"ref_id": ref, "action": "walk", "x0": max(0.10, home - 0.22),
                         "x1": min(0.90, home + 0.22), "pose": "walk",
                         "prop": prop, "expression": expr}
            elif action == "search" and i == subj:
                track = {"ref_id": ref, "action": "search", "x0": home, "x1": min(0.9, home + 0.16),
                         "pose": "walk", "prop": prop, "expression": expr}
            elif action == "approach" and i == subj and n > 1:
                target = homes[partner[i]]
                track = {"ref_id": ref, "action": "approach", "x0": home,
                         "x1": target + (0.14 if home < target else -0.14),
                         "pose": "walk", "prop": prop, "expression": expr}
            elif action == "sit" and applies:
                track = {"ref_id": ref, "action": "sit", "x0": home, "x1": home,
                         "pose": "sit", "prop": prop, "expression": expr}
            elif action == "draw" and applies:
                # sit around the drawing table (garden anchor x~0.47);
                # sprites are ~0.45 stage-widths wide, so keep >=0.38 apart
                draw_x = 0.33 if i == 0 else (0.71 if n > 1 else home)
                if n == 1:
                    draw_x = 0.47
                track = {"ref_id": ref, "action": "draw", "x0": draw_x, "x1": draw_x,
                         "pose": "sit", "prop": "paper",
                         "expression": expr}
            elif action == "play" and applies:
                track = {"ref_id": ref, "action": "play", "x0": max(0.12, home - 0.10),
                         "x1": min(0.88, home + 0.10), "pose": "run",
                         "prop": prop if prop != "none" else "ball", "expression": expr}
            elif action == "hold" and applies:
                track = {"ref_id": ref, "action": "hold", "x0": home, "x1": home,
                         "pose": "hold", "prop": prop, "expression": expr}
            elif action == "point" and applies:
                track = {"ref_id": ref, "action": "point", "x0": home, "x1": home,
                         "pose": "point", "prop": prop, "expression": expr}
            elif action == "wave" and applies:
                track = {"ref_id": ref, "action": "wave", "x0": home, "x1": home,
                         "pose": "wave", "prop": prop, "expression": expr}
            elif action == "talk" and i == subj:
                track = {"ref_id": ref, "action": "point", "x0": home, "x1": home,
                         "pose": "point", "prop": "none", "expression": expr}
            elif action in ("exit_door", "search") and i != subj and not is_group:
                # the partner is elsewhere while the subject leaves/searches:
                # keep them off-stage instead of standing in frame idly
                track = {"ref_id": ref, "action": "hidden", "x0": home, "x1": home,
                         "pose": "stand", "prop": "none", "expression": None}
            else:
                # bystander: stay at home slot, gentle idle; if the subject
                # is drawing/playing nearby, face the action
                act = "idle"
                track = {"ref_id": ref, "action": act, "x0": home, "x1": home,
                         "pose": "stand", "prop": "none", "expression": None}
            if track.get("expression") is None:
                track.pop("expression", None)
            actors.append(track)
        # framing: establish wide, action medium, reaction close
        if bi == 0 and len(beats) > 1:
            shot_kind = "wide"
        elif action in ("enter_door", "exit_door"):
            shot_kind = "wide"  # door crossings need the whole stage
        elif action in ("draw", "hold", "talk") and n >= 1:
            shot_kind = "medium"
        elif bi == len(beats) - 1 and len(beats) > 2:
            shot_kind = "medium"
        else:
            shot_kind = "medium" if action else "wide"
        # reorder actors so the subject is the camera focus (first = lead)
        if actors:
            lead = actors[subj]
            actors = [lead] + [a for j, a in enumerate(actors) if j != subj]
        # per-beat environment: a beat that names a new place moves the
        # camera there (e.g. "مشى في الحديقة" leaves the house door);
        # a beat with no place keeps the previous beat's environment.
        beat_env = detect_env(beat, prev=shots[-1]["env"] if shots else env)
        if action in ("exit_door",) and bi == 0:
            beat_env = "house_out"
        shots.append({"env": beat_env, "shot": shot_kind, "duration_sec": round(dur, 2),
                      "beat": beat[:120], "actors": actors})
    return env, shots


def direct_story(story):
    """Add scene['shots'] + scene['env'] to every scene of an analyzed
    story. Additive only: existing fields are untouched."""
    cast_by_id = {}
    for m in story.get("characters") or []:
        if m.get("id"):
            cast_by_id[m["id"]] = m
    prev_env = None
    for scene in story.get("scenes") or []:
        env, shots = direct_scene(scene, cast_by_id, prev_env)
        if shots:
            scene["shots"] = shots
            scene["env"] = env
        prev_env = env
    return story
