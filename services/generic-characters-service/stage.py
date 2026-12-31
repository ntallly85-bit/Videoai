#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Generic Characters Service — cinematic stage engine (v2).

Turns a story scene into a *moving* frame sequence instead of one static
image repeated for the whole scene duration:

  * environments drawn procedurally with Pillow (house exterior/interior,
    garden/park, street, palace hall, school room, field, market, night...)
    with story-relevant props (door, path, trees, desk, paper, ball...)
  * per-character animation tracks: entering/exiting the frame, walking or
    running across the stage, approaching another character, sitting down,
    gesturing (point/wave), looking around, holding/using a prop
  * camera work: shot scales (wide / medium / close), smooth follow pans
    that track the moving actor, and gentle push-ins
  * continuity: characters keep their cast identity (ref_id) and spatial
    relations across shots; props persist inside their environment

This module is deliberately dependency-light (Pillow only, no GPU, no large
models) so it runs comfortably on Android/Termux. It is consumed by
make_video.py; the legacy static renderer stays available via --legacy.
"""
from __future__ import annotations

import math

# ------------------------------------------------------------------- options
ENVIRONMENTS = [
    "house_out", "house_in", "garden", "street", "palace", "school",
    "field", "market", "night", "generic",
]
ENV_LABELS = {
    "house_out": "خارج المنزل", "house_in": "داخل المنزل", "garden": "حديقة",
    "street": "شارع", "palace": "قصر", "school": "فصل دراسي",
    "field": "حقل", "market": "سوق", "night": "ليل", "generic": "عام",
}
# prop catalogue drawn inside environments / held by characters
PROPS = [
    "none", "ball", "book", "paper", "pencil", "bag", "lamp", "flower",
    "stick", "key", "cup", "umbrella", "sheep",
]
PROP_LABELS = {
    "none": "بدون غرض", "ball": "كرة", "book": "كتاب", "paper": "ورقة",
    "pencil": "قلم", "bag": "حقيبة", "lamp": "مصباح", "flower": "زهرة",
    "stick": "عصا", "key": "مفتاح", "cup": "كوب", "umbrella": "مظلة",
    "sheep": "خروف",
}
# character motion verbs (one per shot segment)
ACTIONS = [
    "idle", "enter", "exit", "walk", "run", "approach", "sit", "stand_up",
    "point", "wave", "look_around", "search", "hold", "draw", "play",
]
ACTION_LABELS = {
    "idle": "واقف ثابت", "enter": "يدخل", "exit": "يخرج", "walk": "يمشي",
    "run": "يركض", "approach": "يقترب", "sit": "يجلس", "stand_up": "يقف",
    "point": "يشير", "wave": "يلوّح", "look_around": "ينظر حوله",
    "search": "يبحث", "hold": "يمسك غرضًا", "draw": "يرسم", "play": "يلعب",
}
SHOTS = ["wide", "medium", "close"]
SHOT_LABELS = {"wide": "واسعة", "medium": "متوسطة", "close": "قريبة"}
# poses understood by characters.py (plus our animated extensions)
ANIM_POSES = ["stand", "walk", "run", "sit", "point", "wave", "reach", "hold", "talk"]


def _lerp(a, b, t):
    return a + (b - a) * t


def _clamp01(x):
    return max(0.0, min(1.0, x))


def _ease(t):
    """Smoothstep easing for camera/actor moves."""
    t = _clamp01(t)
    return t * t * (3.0 - 2.0 * t)


def _bob(t, amp, freq):
    return math.sin(t * freq * 2.0 * math.pi) * amp


# ------------------------------------------------------------------- props
def draw_prop(d, kind, cx, cy, s=1.0, flip=False):
    """Draw a small story prop centred near (cx, cy). s scales the prop."""
    if not kind or kind == "none":
        return
    f = -1 if flip else 1
    if kind == "ball":
        r = int(26 * s)
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(204, 52, 52), outline=(40, 30, 30), width=4)
        d.arc([cx - r, cy - r, cx + r, cy + r], 200, 340, fill=(255, 255, 255), width=max(2, int(5 * s)))
    elif kind == "book":
        w, h = int(44 * s), int(56 * s)
        d.rounded_rectangle([cx - w, cy - h, cx + w, cy + h], radius=int(8 * s), fill=(52, 130, 200), outline=(40, 30, 30), width=4)
        d.rectangle([cx - w + int(8 * s), cy - h + int(10 * s), cx + w - int(8 * s), cy - int(6 * s)], fill=(250, 248, 240))
        for i in range(3):
            y = cy - h + int(18 * s) + i * int(12 * s)
            d.line([cx - w + int(14 * s), y, cx + w - int(14 * s), y], fill=(120, 120, 140), width=max(2, int(3 * s)))
    elif kind == "paper":
        w, h = int(40 * s), int(52 * s)
        d.rectangle([cx - w, cy - h, cx + w, cy + h], fill=(253, 252, 245), outline=(90, 80, 70), width=3)
        d.line([cx - w + int(10 * s), cy - int(10 * s), cx + w - int(10 * s), cy - int(10 * s)], fill=(150, 160, 200), width=max(2, int(3 * s)))
        d.arc([cx - int(18 * s), cy - int(34 * s), cx + int(18 * s), cy + int(2 * s)], 180, 360, fill=(220, 90, 90), width=max(2, int(4 * s)))
    elif kind == "pencil":
        x0, y0 = cx - int(30 * s) * f, cy + int(20 * s)
        x1, y1 = cx + int(30 * s) * f, cy - int(20 * s)
        d.line([x0, y0, x1, y1], fill=(240, 180, 40), width=max(3, int(9 * s)))
        d.line([x1, y1, x1 + int(10 * s) * f, y1 - int(8 * s)], fill=(240, 200, 150), width=max(2, int(6 * s)))
    elif kind == "bag":
        w, h = int(30 * s), int(36 * s)
        d.rounded_rectangle([cx - w, cy - h, cx + w, cy + h], radius=int(10 * s), fill=(160, 100, 60), outline=(40, 30, 30), width=4)
        d.arc([cx - int(16 * s), cy - h - int(16 * s), cx + int(16 * s), cy - h + int(10 * s)], 180, 360, fill=(120, 74, 44), width=max(3, int(6 * s)))
    elif kind == "lamp":
        d.line([cx, cy + int(30 * s), cx, cy - int(6 * s)], fill=(70, 60, 50), width=max(3, int(6 * s)))
        d.polygon([(cx - int(22 * s), cy - int(6 * s)), (cx + int(22 * s), cy - int(6 * s)),
                   (cx + int(12 * s), cy - int(30 * s)), (cx - int(12 * s), cy - int(30 * s))], fill=(250, 214, 90), outline=(70, 60, 50))
        d.ellipse([cx - int(8 * s), cy - int(18 * s), cx + int(8 * s), cy - int(4 * s)], fill=(255, 244, 190))
    elif kind == "flower":
        d.line([cx, cy + int(26 * s), cx, cy], fill=(44, 150, 106), width=max(2, int(4 * s)))
        for a in range(6):
            ang = a * math.pi / 3.0
            px = cx + int(math.cos(ang) * 14 * s)
            py = cy - int(8 * s) + int(math.sin(ang) * 12 * s)
            d.ellipse([px - int(9 * s), py - int(9 * s), px + int(9 * s), py + int(9 * s)], fill=(240, 120, 170), outline=(150, 60, 100), width=2)
        d.ellipse([cx - int(6 * s), cy - int(14 * s), cx + int(6 * s), cy - int(2 * s)], fill=(250, 214, 90))
    elif kind == "stick":
        d.line([cx - int(8 * s) * f, cy + int(30 * s), cx + int(22 * s) * f, cy - int(28 * s)], fill=(120, 84, 52), width=max(3, int(8 * s)))
    elif kind == "key":
        d.ellipse([cx - int(4 * s), cy - int(10 * s), cx + int(16 * s), cy + int(10 * s)], outline=(220, 180, 60), width=max(3, int(5 * s)))
        d.line([cx + int(12 * s), cy, cx + int(34 * s), cy], fill=(220, 180, 60), width=max(3, int(5 * s)))
        d.line([cx + int(28 * s), cy, cx + int(28 * s), cy + int(10 * s)], fill=(220, 180, 60), width=max(3, int(5 * s)))
    elif kind == "cup":
        w, h = int(20 * s), int(24 * s)
        d.polygon([(cx - w, cy - h), (cx + w, cy - h), (cx + int(w * 0.8), cy + h), (cx - int(w * 0.8), cy + h)], fill=(250, 248, 240), outline=(90, 80, 70), width=3)
        d.arc([cx + int(w * 0.7), cy - int(h * 0.6), cx + int(w * 1.7), cy + int(h * 0.4)], -80, 80, fill=(90, 80, 70), width=max(2, int(4 * s)))
    elif kind == "umbrella":
        d.pieslice([cx - int(44 * s), cy - int(48 * s), cx + int(44 * s), cy + int(28 * s)], 180, 360, fill=(52, 130, 200), outline=(40, 30, 30), width=3)
        d.line([cx, cy - int(10 * s), cx, cy + int(34 * s)], fill=(70, 60, 50), width=max(2, int(4 * s)))
    elif kind == "sheep":
        # small fluffy sheep: woolly body, head with ears, four legs
        d.ellipse([cx - int(42 * s), cy - int(18 * s), cx + int(30 * s), cy + int(14 * s)],
                  fill=(245, 240, 230), outline=(120, 110, 100), width=3)
        for dx, dy in ((-30, -14), (-8, -22), (16, -12), (-18, 2), (4, -4)):
            d.ellipse([cx + int(dx * s) - int(14 * s), cy + int(dy * s) - int(12 * s),
                       cx + int(dx * s) + int(14 * s), cy + int(dy * s) + int(12 * s)],
                      fill=(250, 246, 238))
        hx, hy = cx + int(34 * s) * f, cy - int(10 * s)
        d.ellipse([hx - int(16 * s), hy - int(13 * s), hx + int(16 * s), hy + int(13 * s)],
                  fill=(232, 222, 208), outline=(120, 110, 100), width=3)
        d.ellipse([hx - int(10 * s) * f, hy - int(14 * s), hx - int(2 * s) * f, hy - int(4 * s)], fill=(200, 190, 175))
        d.ellipse([hx + int(2 * s) * f, hy - int(14 * s), hx + int(10 * s) * f, hy - int(4 * s)], fill=(200, 190, 175))
        d.ellipse([hx + int(4 * s) * f, hy - int(4 * s), hx + int(8 * s) * f, hy], fill=(40, 36, 36))
        for lx in (-30, -12, 8, 24):
            d.line([cx + int(lx * s), cy + int(12 * s), cx + int(lx * s), cy + int(26 * s)], fill=(120, 110, 100), width=max(2, int(4 * s)))


# ------------------------------------------------------------------- scenery
def _house(d, W, H, ground_y, night=False):
    """House facade with a real door the actor can emerge from."""
    wall = (238, 226, 200) if not night else (120, 110, 110)
    roof = (170, 80, 60) if not night else (90, 60, 70)
    x0, x1 = int(W * 0.10), int(W * 0.62)
    top = ground_y - int(H * 0.34)
    d.rectangle([x0, top, x1, ground_y], fill=wall, outline=(60, 48, 40), width=5)
    d.polygon([(x0 - 26, top), ((x0 + x1) // 2, top - int(H * 0.13)), (x1 + 26, top)], fill=roof, outline=(60, 48, 40))
    # windows
    for wx in (x0 + int(W * 0.06), x1 - int(W * 0.13)):
        wy = top + int(H * 0.07)
        d.rectangle([wx, wy, wx + int(W * 0.09), wy + int(H * 0.10)], fill=(255, 236, 150) if night else (170, 210, 235), outline=(60, 48, 40), width=4)
        d.line([wx + int(W * 0.045), wy, wx + int(W * 0.045), wy + int(H * 0.10)], fill=(60, 48, 40), width=3)
    # door (actor spawn point): centre of the facade
    dx0, dx1 = int(W * 0.30), int(W * 0.44)
    d.rounded_rectangle([dx0, ground_y - int(H * 0.20), dx1, ground_y], radius=10, fill=(130, 84, 52), outline=(50, 36, 28), width=5)
    d.ellipse([dx1 - int(W * 0.035), ground_y - int(H * 0.11), dx1 - int(W * 0.02), ground_y - int(H * 0.095)], fill=(240, 200, 90))
    return (dx0 + dx1) // 2


def _tree(d, x, ground_y, s=1.0):
    d.rectangle([x - int(10 * s), ground_y - int(120 * s), x + int(10 * s), ground_y], fill=(110, 76, 48))
    for dx, dy, r in ((0, -170, 74), (-52, -140, 52), (52, -140, 52), (0, -118, 58)):
        cx, cy = x + int(dx * s), ground_y + int(dy * s)
        d.ellipse([cx - int(r * s), cy - int(r * s), cx + int(r * s), cy + int(r * s)], fill=(64, 150, 84), outline=(36, 92, 52), width=3)


_ENV_CACHE = {}
_ENV_CACHE_MAX = 32


def clear_env_cache():
    """Clear the cached procedural environment backgrounds."""
    _ENV_CACHE.clear()


def _palette_key(palette_pair):
    if not palette_pair:
        return None
    try:
        return tuple(tuple(int(c) for c in pair) for pair in palette_pair)
    except Exception:
        return None


def draw_environment(kind, W, H, palette_pair=None):
    """Return (base_image, anchors) where anchors map prop/actor anchor
    names to (x, ground_y) stage coordinates. The ground line sits at
    H*0.80 so captions can live in the lower fifth.

    Results are cached per (kind, W, H, palette_pair); callers must treat
    the returned image as read-only (copy/resize before drawing on it)."""
    from PIL import Image, ImageDraw
    key = (kind, int(W), int(H), _palette_key(palette_pair))
    cached = _ENV_CACHE.get(key)
    if cached is not None:
        return cached[0], dict(cached[1])
    img = Image.new("RGB", (W, H), (30, 30, 50))
    d = ImageDraw.Draw(img)
    gy = int(H * 0.80)
    night = kind == "night"
    # sky
    if night:
        top, bot = (16, 18, 44), (44, 40, 84)
    elif kind in ("house_in", "palace", "school"):
        top, bot = (120, 96, 84), (150, 124, 104)
    elif kind in ("house_out", "garden", "street", "field", "market"):
        # bright daytime sky regardless of the legacy palette pair
        top, bot = (110, 175, 235), (205, 232, 250)
    elif palette_pair:
        top, bot = tuple(palette_pair[0]), tuple(palette_pair[1])
    else:
        top, bot = (120, 180, 235), (200, 230, 250)
    for y in range(gy):
        t = y / max(1, gy)
        c = tuple(int(top[i] + (bot[i] - top[i]) * t) for i in range(3))
        d.line([(0, y), (W, y)], fill=c)
    anchors = {}
    if kind in ("house_out", "garden", "field"):
        d.ellipse([int(W * 0.08), int(H * 0.05), int(W * 0.08) + 62, int(H * 0.05) + 62], fill=(250, 220, 90), outline=(230, 180, 60), width=3)
    if night:
        # moon + stars
        d.ellipse([int(W * 0.72), int(H * 0.06), int(W * 0.72) + 74, int(H * 0.06) + 74], fill=(245, 240, 200))
        d.ellipse([int(W * 0.72) + 26, int(H * 0.06) + 8, int(W * 0.72) + 84, int(H * 0.06) + 66], fill=bot)
        import random
        rnd = random.Random(7)
        for _ in range(46):
            sx, sy = rnd.randrange(W), rnd.randrange(int(H * 0.4))
            d.ellipse([sx, sy, sx + 3, sy + 3], fill=(255, 255, 240))
        d.rectangle([0, gy, W, H], fill=(30, 34, 52))
        _tree(d, int(W * 0.16), gy, 0.9)
        _tree(d, int(W * 0.86), gy, 1.05)
    elif kind == "house_out":
        d.rectangle([0, gy, W, H], fill=(96, 150, 92))
        # path from the door to the street
        d.polygon([(int(W * 0.33), gy), (int(W * 0.47), gy), (int(W * 0.58), H), (int(W * 0.20), H)], fill=(196, 178, 146))
        door_x = _house(d, W, H, gy)
        anchors["door"] = (door_x, gy)
        _tree(d, int(W * 0.80), gy, 1.15)
        _tree(d, int(W * 0.70), gy, 0.8)
        draw_prop(d, "flower", int(W * 0.16), gy - 26)
        draw_prop(d, "flower", int(W * 0.24), gy - 18)
    elif kind == "house_in":
        d.rectangle([0, gy, W, H], fill=(140, 104, 78))
        d.rectangle([0, 0, W, int(H * 0.05)], fill=(100, 76, 60))
        # rug + lamp + picture
        d.ellipse([int(W * 0.18), gy - int(H * 0.05), int(W * 0.82), gy + int(H * 0.10)], fill=(168, 92, 92), outline=(120, 60, 60))
        draw_prop(d, "lamp", int(W * 0.86), gy - int(H * 0.16))
        d.rectangle([int(W * 0.62), int(H * 0.12), int(W * 0.82), int(H * 0.30)], fill=(180, 200, 220), outline=(90, 70, 50), width=5)
        d.rectangle([int(W * 0.12), int(H * 0.12), int(W * 0.30), int(H * 0.28)], fill=(220, 200, 170), outline=(90, 70, 50), width=5)
        anchors["door"] = (int(W * 0.08), gy)
    elif kind == "garden":
        d.rectangle([0, gy, W, H], fill=(84, 150, 84))
        # winding path
        d.polygon([(int(W * 0.42), gy), (int(W * 0.58), gy), (int(W * 0.66), H), (int(W * 0.30), H)], fill=(205, 190, 155))
        _tree(d, int(W * 0.18), gy, 1.2)
        _tree(d, int(W * 0.85), gy, 1.35)
        _tree(d, int(W * 0.68), gy, 0.9)
        for fx in (0.10, 0.30, 0.62, 0.92):
            draw_prop(d, "flower", int(W * fx), gy - 20)
        # bench
        bx, by = int(W * 0.78), gy - int(H * 0.055)
        d.rectangle([bx, by, bx + int(W * 0.20), by + int(H * 0.022)], fill=(130, 90, 58), outline=(70, 50, 34), width=3)
        d.rectangle([bx + 8, by + int(H * 0.022), bx + 24, gy], fill=(110, 74, 48))
        d.rectangle([bx + int(W * 0.20) - 24, by + int(H * 0.022), bx + int(W * 0.20) - 8, gy], fill=(110, 74, 48))
        anchors["bench"] = (bx + int(W * 0.10), gy)
        # drawing table on the grass (actors sit around it while drawing)
        tx, ty = int(W * 0.30), gy - int(H * 0.075)
        d.rectangle([tx, ty, tx + int(W * 0.34), ty + int(H * 0.018)], fill=(170, 124, 78), outline=(100, 70, 42), width=3)
        d.rectangle([tx + 10, ty + int(H * 0.018), tx + 24, gy], fill=(130, 92, 56))
        d.rectangle([tx + int(W * 0.34) - 24, ty + int(H * 0.018), tx + int(W * 0.34) - 10, gy], fill=(130, 92, 56))
        draw_prop(d, "paper", tx + int(W * 0.17), ty - int(H * 0.012), s=0.85)
        anchors["table"] = (tx + int(W * 0.17), gy)
    elif kind == "street":
        d.rectangle([0, gy, W, H], fill=(92, 92, 104))
        for i in range(6):
            x = int(W * (0.08 + i * 0.16))
            d.rectangle([x, gy + int(H * 0.055), x + int(W * 0.07), gy + int(H * 0.075)], fill=(245, 240, 220))
        # simple buildings behind
        for i, bh in enumerate((0.30, 0.38, 0.26, 0.34)):
            x0 = int(W * (0.02 + i * 0.25))
            d.rectangle([x0, gy - int(H * bh), x0 + int(W * 0.20), gy], fill=(150 + i * 16, 130, 118), outline=(70, 60, 55), width=4)
            for wy in range(3):
                for wx in range(2):
                    d.rectangle([x0 + int(W * 0.03) + wx * int(W * 0.07), gy - int(H * bh) + int(H * 0.04) + wy * int(H * 0.08),
                                 x0 + int(W * 0.07) + wx * int(W * 0.07), gy - int(H * bh) + int(H * 0.10) + wy * int(H * 0.08)],
                                fill=(180, 215, 240), outline=(70, 60, 55), width=3)
    elif kind == "palace":
        d.rectangle([0, gy, W, H], fill=(150, 118, 84))
        d.rectangle([0, 0, W, int(H * 0.06)], fill=(120, 92, 60))
        for i in range(4):
            x = int(W * (0.08 + i * 0.24))
            d.rectangle([x, int(H * 0.10), x + int(W * 0.10), gy], fill=(214, 192, 150), outline=(120, 92, 60), width=5)
            d.rectangle([x - 8, int(H * 0.10) - 14, x + int(W * 0.10) + 8, int(H * 0.10) + 6], fill=(232, 196, 96), outline=(120, 92, 60), width=3)
        # throne dais centre-back
        d.rectangle([int(W * 0.38), gy - int(H * 0.10), int(W * 0.62), gy], fill=(170, 60, 70), outline=(110, 40, 50), width=4)
        d.rectangle([int(W * 0.44), gy - int(H * 0.26), int(W * 0.56), gy - int(H * 0.10)], fill=(150, 52, 62), outline=(110, 40, 50), width=4)
        anchors["throne"] = (W // 2, gy)
    elif kind == "school":
        d.rectangle([0, gy, W, H], fill=(150, 130, 96))
        # blackboard
        d.rectangle([int(W * 0.30), int(H * 0.08), int(W * 0.78), int(H * 0.34)], fill=(52, 84, 70), outline=(110, 80, 54), width=8)
        d.rectangle([int(W * 0.12), int(H * 0.12), int(W * 0.24), int(H * 0.30)], fill=(210, 225, 240), outline=(110, 80, 54), width=5)
        # desks row
        for i in range(3):
            dx = int(W * (0.12 + i * 0.28))
            d.rectangle([dx, gy - int(H * 0.075), dx + int(W * 0.20), gy - int(H * 0.055)], fill=(170, 124, 78), outline=(100, 70, 42), width=3)
            d.rectangle([dx + 10, gy - int(H * 0.055), dx + 24, gy], fill=(130, 92, 56))
            d.rectangle([dx + int(W * 0.20) - 24, gy - int(H * 0.055), dx + int(W * 0.20) - 10, gy], fill=(130, 92, 56))
        anchors["desk"] = (int(W * 0.40), gy)
    elif kind == "field":
        d.rectangle([0, gy, W, H], fill=(120, 165, 90))
        for i in range(5):
            y = gy + int(H * (0.02 + i * 0.035))
            d.line([(0, y), (W, y)], fill=(96, 140, 72), width=6)
        _tree(d, int(W * 0.88), gy, 1.2)
        # sun
        d.ellipse([int(W * 0.08), int(H * 0.05), int(W * 0.08) + 66, int(H * 0.05) + 66], fill=(250, 220, 90), outline=(230, 180, 60), width=3)
    elif kind == "market":
        d.rectangle([0, gy, W, H], fill=(168, 148, 116))
        for i in range(3):
            x0 = int(W * (0.04 + i * 0.33))
            d.rectangle([x0, gy - int(H * 0.16), x0 + int(W * 0.28), gy], fill=(196, 164, 120), outline=(110, 84, 54), width=4)
            d.polygon([(x0 - 10, gy - int(H * 0.16)), (x0 + int(W * 0.14), gy - int(H * 0.26)), (x0 + int(W * 0.28) + 10, gy - int(H * 0.16))],
                      fill=(190, 90, 80) if i % 2 == 0 else (80, 140, 170), outline=(90, 60, 50))
            for j, col in enumerate(((220, 120, 60), (240, 200, 80), (120, 180, 90))):
                cx = x0 + int(W * (0.06 + j * 0.08))
                d.ellipse([cx, gy - int(H * 0.13), cx + 26, gy - int(H * 0.13) + 26], fill=col, outline=(90, 70, 50), width=2)
    else:  # generic: keep palette gradient + ground (legacy look)
        d.rectangle([0, gy, W, H], fill=(30, 24, 22))
    anchors.setdefault("ground", gy)
    if len(_ENV_CACHE) >= _ENV_CACHE_MAX:
        _ENV_CACHE.pop(next(iter(_ENV_CACHE)))
    _ENV_CACHE[key] = (img, dict(anchors))
    return img, dict(anchors)


# ------------------------------------------------------------------- shots
class Shot:
    """One camera shot: a slice of a scene with its own framing and the
    actor tracks that play inside it."""

    def __init__(self, env, shot="wide", actors=None, duration=4.0, palette=None, beat=""):
        self.env = env if env in ENVIRONMENTS else "generic"
        self.shot = shot if shot in SHOTS else "wide"
        self.actors = actors or []          # list of dicts (see actor_track)
        self.duration = max(0.8, float(duration))
        self.palette = palette
        self.transition = "cut"             # how this shot enters (set by director)
        self.beat = beat or ""

    def to_dict(self):
        out = {"env": self.env, "shot": self.shot, "duration_sec": round(self.duration, 2),
               "transition": self.transition, "actors": self.actors}
        if self.beat:
            out["beat"] = self.beat
        return out

    @staticmethod
    def from_dict(d):
        s = Shot(d.get("env", "generic"), d.get("shot", "wide"),
                 d.get("actors", []), d.get("duration_sec", 4.0),
                 beat=d.get("beat", "") or "")
        s.transition = d.get("transition", "cut") or "cut"
        return s


def actor_track(ref_id, action, x0, x1, pose=None, prop="none", expr=None, flip=None):
    return {"ref_id": ref_id, "action": action, "x0": float(x0), "x1": float(x1),
            "pose": pose, "prop": prop, "expression": expr, "flip": flip}


def _pose_for(action, pose):
    if pose:
        return pose
    return {
        "walk": "walk", "run": "run", "enter": "walk", "exit": "walk",
        "approach": "walk", "search": "walk", "sit": "sit", "stand_up": "stand",
        "point": "point", "wave": "wave", "look_around": "stand",
        "hold": "hold", "draw": "sit", "play": "run", "idle": "stand",
    }.get(action, "stand")


def _cyclic_pose(base_pose, action, t):
    """Two-phase variants so gestures visibly move instead of freezing.
    Frequency 3*pi guarantees t=0 and t=0.5 land in opposite phases
    (1.5 cycles per shot), which the QA sampler relies on."""
    if action == "wave" or base_pose == "wave":
        return "wave_a" if math.sin(t * math.pi * 3) >= 0 else "wave_b"
    if action == "point" or base_pose == "point":
        return "point_a" if math.sin(t * math.pi * 3) >= 0 else "point_b"
    if action == "draw" or base_pose == "draw_a" or base_pose == "draw_b":
        return "draw_a" if math.sin(t * math.pi * 3) >= 0 else "draw_b"
    if base_pose in ("walk", "walk_a", "walk_b") or action in ("walk", "enter", "exit", "approach", "search"):
        return "walk_a" if math.sin(t * math.pi * 4) >= 0 else "walk_b"
    if base_pose in ("run", "run_a", "run_b") or action in ("run", "play"):
        return "run_a" if math.sin(t * math.pi * 6) >= 0 else "run_b"
    if action == "talk" or base_pose in ("talk_a", "talk_b"):
        return "talk_a" if math.sin(t * math.pi * 8) >= 0 else "talk_b"
    return base_pose


def _actor_state(track, t, W):
    """Interpolate one actor track at normalised shot time t in [0,1].
    Returns (x_px, pose, visible, held_prop, flip)."""
    action = track.get("action", "idle")
    x0 = float(track.get("x0", 0.5)) * W
    x1 = float(track.get("x1", x0 / W)) * W
    pose = _pose_for(action, track.get("pose"))
    pose = _cyclic_pose(pose, action, t)
    prop = track.get("prop", "none")
    flip = track.get("flip")
    if action == "hidden":
        return x1, pose, False, prop, False
    if action in ("enter", "exit", "walk", "run", "approach", "search"):
        e = _ease(t) if action != "search" else (0.5 - 0.5 * math.cos(t * 2 * math.pi))
        x = _lerp(x0, x1, e)
        visible = True
        if action == "enter":
            visible = t > 0.02
        if action == "exit":
            visible = t < 0.98
    elif action == "sit":
        x = x1
        pose = "sit" if t > 0.25 else "stand"
        visible = True
    elif action == "stand_up":
        x = x1
        pose = "stand" if t > 0.3 else "sit"
        visible = True
    elif action == "look_around":
        x = x1
        visible = True
    elif action == "draw":
        x = x1
        # keep the cyclic draw_a/draw_b pose computed above; never freeze
        pose = pose if pose in ("draw_a", "draw_b") else "sit"
        visible = True
        if prop == "none":
            prop = "paper"
    elif action == "door_seq":
        # Sequential door crossing: actor i waits off-frame left, walks to
        # the door during their slot, and vanishes into the doorway. Slots
        # are derived from the actor index so group members never overlap.
        idx = int(track.get("seq", 0))
        n_actors = max(1, int(track.get("seq_n", 1)))
        slot = 1.0 / n_actors
        start = idx * slot
        local_t = _clamp01((t - start) / slot) if slot > 0 else 1.0
        x = _lerp(x0, x1, _ease(local_t))
        visible = (t >= start - 0.02) and (local_t < 0.97)
    else:
        x = x1
        visible = True
    if flip is None:
        flip = x1 < x0 - 4
    return x, pose, visible, prop, flip


def _shot_transform(shot, actors_x, t, W, H):
    """Camera: returns (scale, offx, offy) mapping stage->screen.
    Wide frames everything; medium/close follow the actors' midpoint so
    a two-character interaction never crops the partner out."""
    if shot == "wide":
        return 1.0, 0, 0
    if not actors_x:
        focus = W // 2
    elif len(actors_x) == 1:
        focus = actors_x[0]
    else:
        focus = (min(actors_x) + max(actors_x)) / 2.0
    if shot == "medium":
        s = 1.30
    else:  # close
        s = 1.65
    # gentle push-in over the shot
    s *= 1.0 + 0.06 * t
    offx = int(W // 2 - focus * s)
    offx = max(int(W - W * s), min(0, offx))
    if shot == "close":
        # anchor the head near the top of frame; feet may overflow below
        # the caption band (a true close-up crops the legs, never the head)
        offy = int(H * 0.03 - (H * 0.80 - 760) * s)
    else:
        offy = int(H * 0.80 - H * 0.80 * s)  # keep feet near ground line
    return s, offx, offy


def _actor_height_frac(shot_kind, n_visible):
    """Target character height as a fraction of frame height, by shot type.
    Wide keeps the environment dominant (~35%); medium brings the subject
    forward; close is a true close-up. More actors shrink everyone so
    nobody overlaps or leaves the frame."""
    base = {"wide": 0.35, "medium": 0.55, "close": 0.80}.get(shot_kind, 0.35)
    if n_visible >= 3:
        base *= 0.78
    elif n_visible == 2:
        base *= 0.88
    return base


def render_shot_frame(shot, t, W, H, char_images, palette_pair=None):
    """Render one frame of a shot at normalised time t.

    char_images: dict ref_id -> {pose: PIL image} pre-rendered sprites.
    Returns a PIL RGB image of size (W, H)."""
    from PIL import Image
    base, _anchors = draw_environment(shot.env, W, H, palette_pair)
    # actor positions first (needed for camera follow)
    states = []
    for tr in shot.actors:
        x, pose, vis, prop, flip = _actor_state(tr, t, W)
        states.append((tr, x, pose, vis, prop, flip))
    xs = [x for (_tr, x, _p, vis, _pr, _f) in states if vis]
    # A true close-up only makes sense for a single visible actor. With two
    # or more actors the camera must stay wide enough that EVERY body fits
    # inside the frame (the old 1.65x crop sliced partners at the edges).
    cam_shot = shot.shot
    if len(xs) >= 2 and cam_shot == "close":
        cam_shot = "medium"
    scale, offx, offy = _shot_transform(cam_shot, xs, t, W, H)
    frame = base.resize((int(W * scale), int(H * scale))) if scale != 1.0 else base.copy()
    canvas = Image.new("RGB", (W, H), (24, 20, 36))
    canvas.paste(frame, (offx, offy))
    from PIL import ImageDraw as _ID
    ground_screen = int(H * 0.80 * scale) + offy
    # composition: size characters by shot type so the environment keeps
    # its share of the frame (wide ~35% of frame height, not a giant figure)
    n_vis = max(1, len(xs))
    hfrac = _actor_height_frac(cam_shot, n_vis)
    target_h = int(H * hfrac)
    placed = []
    for (tr, x, pose, vis, prop, flip) in states:
        if not vis:
            continue
        ref = tr.get("ref_id", "")
        poses = char_images.get(ref) or {}
        sprite = poses.get(pose) or poses.get("stand") or next(iter(poses.values()), None)
        if sprite is None:
            continue
        sx = int(x * scale) + offx
        # walk/run leg bob + idle breathing
        if pose in ("walk", "run"):
            bob = int(abs(math.sin(t * (10 if pose == "run" else 7) * math.pi)) * (10 if pose == "run" else 6) * scale)
        elif pose == "sit":
            bob = 0
        else:
            bob = int(math.sin(t * 6.28) * 2 * scale)
        # sitting lowers the body onto the seat line
        drop = int(sprite.height * 0.16 * scale) if pose == "sit" else 0
        # scale the sprite to the shot's target height (independent of the
        # camera zoom so wide shots stay wide even in medium framing)
        fit = target_h / max(1, sprite.height)
        sw = max(8, int(sprite.width * fit))
        sh = max(8, int(sprite.height * fit))
        sp = sprite.resize((sw, sh))
        # keep the whole body inside the frame horizontally, and never let
        # the head leave the top (close-ups crop legs, not faces/partners)
        margin = max(6, int(W * 0.03))
        px = max(margin, min(W - margin - sw, sx - sw // 2))
        py = ground_screen - sh + bob + drop
        py = max(margin, py)
        placed.append((tr, sx, px, py, sw, sh, fit, pose, prop, flip, sp))
    # soft contact shadows beneath each grounded actor
    if placed and cam_shot != "close":
        shadow_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        sd = _ID.Draw(shadow_layer)
        for (_tr, _sx, px, _py, sw, sh, _fit, pose, _prop, _flip, _sp) in placed:
            cx = px + sw // 2
            rx = max(14, int(sw * (0.34 if pose == "sit" else 0.28)))
            ry = max(5, int(sh * 0.03))
            sy = ground_screen - ry // 2
            sd.ellipse([cx - rx, sy - ry, cx + rx, sy + ry], fill=(16, 12, 22, 85))
        canvas = Image.alpha_composite(canvas.convert("RGBA"), shadow_layer).convert("RGB")
    d = _ID.Draw(canvas)
    for (tr, sx, px, py, sw, sh, fit, pose, prop, flip, sp) in placed:
        canvas.paste(sp, (px, py), sp)
        # held prop near the character's hand side
        if prop and prop != "none":
            hs = fit * (0.9 if pose == "sit" else 1.15)
            hx = sx + int((sw * 0.34) * (-1 if flip else 1))
            hy = py + int(sh * (0.52 if pose == "sit" else 0.46))
            if tr.get("action") == "draw":
                hy = py + int(sh * 0.62)
            draw_prop(d, prop, hx, hy, s=hs, flip=bool(flip))
    return canvas


def shot_motion_score(shot, W=720):
    """Rough motion magnitude of a shot (0..1): used by the QA gate to
    prove frames actually differ when the story asks for movement."""
    total = 0.0
    for tr in shot.actors:
        dist = abs(float(tr.get("x1", 0.5)) - float(tr.get("x0", 0.5)))
        total += dist
        if tr.get("action") not in ("idle", "hold"):
            total += 0.08
    return min(1.0, total)
