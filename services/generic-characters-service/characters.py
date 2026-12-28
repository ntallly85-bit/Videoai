#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Generic Characters Service — independent module (v2 artwork).

Draws four reusable generic characters (man, woman, boy, girl) as clean
flat artwork with Pillow. Clothing, hair, accessories and facial
expressions are interchangeable layers, so the same character works for
any video type. All characters here are original generic figures.

Nothing here imports or modifies the main Videoai project code.
"""
from __future__ import annotations

from PIL import Image, ImageDraw

SKIN_TONES = {
    "light":  (0xF7, 0xD9, 0xBC),
    "medium": (0xED, 0xBE, 0x94),
    "tan":    (0xCE, 0x90, 0x5E),
    "brown":  (0xA1, 0x69, 0x44),
    "deep":   (0x73, 0x45, 0x28),
}
HAIR_COLORS = {
    "black": (0x2A, 0x23, 0x26),
    "brown": (0x63, 0x42, 0x2E),
    "blond": (0xEC, 0xC8, 0x72),
    "red":   (0xB4, 0x59, 0x2B),
    "grey":  (0xBC, 0xBC, 0xBC),
    "white": (0xF4, 0xF4, 0xF4),
}
OUTLINE = (0x33, 0x26, 0x22)
SHOE = (0x5A, 0x3E, 0x30)

OUTFITS = {
    "galabeya_white":  ("galabeya", (250, 248, 240), (214, 196, 160)),
    "galabeya_teal":   ("galabeya", (20, 132, 138),   (12, 96, 104)),
    "galabeya_maroon": ("galabeya", (140, 46, 68),    (104, 32, 50)),
    "abaya_black":     ("abaya",    (40, 38, 48),     (196, 166, 96)),
    "abaya_plum":      ("abaya",    (86, 52, 92),     (220, 180, 120)),
    "dress_blue":      ("dress",    (64, 112, 192),   (250, 248, 240)),
    "dress_rose":      ("dress",    (218, 112, 152),   (250, 240, 244)),
    "dress_green":     ("dress",    (44, 150, 106),   (250, 248, 240)),
    "casual_jeans":    ("casual",   (72, 112, 182),   (238, 104, 84)),
    "casual_green":    ("casual",   (54, 162, 112),   (250, 248, 240)),
    "casual_mustard":  ("casual",   (228, 172, 60),   (70, 80, 120)),
    "suit_navy":       ("suit",     (38, 50, 90),     (204, 42, 62)),
    "suit_grey":       ("suit",     (100, 100, 108),  (42, 42, 50)),
    "doctor_white":    ("coat",     (248, 248, 248),  (30, 150, 160)),
    "teacher_red":     ("casual",   (202, 62, 62),    (42, 42, 62)),
    "sport_blue":      ("sport",    (42, 132, 222),   (255, 255, 255)),
    "sport_pink":      ("sport",    (237, 112, 172),  (255, 255, 255)),
    "sport_green":     ("sport",    (44, 168, 96),    (255, 255, 255)),
    "farmer_brown":    ("casual",   (152, 112, 72),   (102, 76, 50)),
    "uniform_school":  ("sport",    (72, 92, 162),    (250, 248, 240)),
    "royal_purple":    ("robe",     (122, 62, 152),   (232, 192, 84)),
    "robe_green":      ("robe",     (32, 112, 82),    (232, 192, 84)),
    "robe_blue":       ("robe",     (48, 84, 150),    (232, 192, 84)),
}
HEADWEAR = [None, "turban", "crown", "cap", "hat", "hijab", "keffiyeh", "glasses"]
EXPRESSIONS = ["neutral", "happy", "sad", "angry", "surprised", "thinking", "proud"]
POSES = ["stand", "walk", "run", "point", "wave", "sit", "reach", "hold"]


def _arm(d, shoulder, hand, color, width=40):
    """Capsule arm: outline pass then colour pass, round hand on top."""
    d.line([shoulder, hand], fill=OUTLINE, width=width + 10, joint="curve")
    d.line([shoulder, hand], fill=color, width=width, joint="curve")
    d.ellipse([shoulder[0] - width // 2 - 4, shoulder[1] - width // 2 - 4,
               shoulder[0] + width // 2 + 4, shoulder[1] + width // 2 + 4], fill=color, outline=OUTLINE, width=4)
    return hand


def _hand(d, pt, skin, r=17):
    d.ellipse([pt[0] - r, pt[1] - r, pt[0] + r, pt[1] + r], fill=skin, outline=OUTLINE, width=4)


def _body(d, cx, neck_y, hem_y, kind, main, accent, skin, pose):
    hip_y = neck_y + int((hem_y - neck_y) * 0.42)
    top_w = 196
    if kind in ("galabeya", "abaya", "dress", "robe"):
        bot_w = 248 if kind != "dress" else 272
        pts = [(cx - top_w // 2, neck_y), (cx + top_w // 2, neck_y),
               (cx + bot_w // 2, hem_y), (cx - bot_w // 2, hem_y)]
        d.polygon(pts, fill=main)
        d.line(pts + [pts[0]], fill=OUTLINE, width=5, joint="curve")
        # centre placket line
        d.line([(cx, neck_y + 8), (cx, hem_y - 14)], fill=accent, width=6)
        # belt
        d.rectangle([cx - bot_w // 2 + 16, hip_y - 12, cx + bot_w // 2 - 16, hip_y + 12], fill=accent, outline=OUTLINE, width=4)
        # arms (attached at shoulders, resting along body)
        for sx in (-1, 1):
            sh = (cx + sx * (top_w // 2 - 8), neck_y + 26)
            hand_pt = (cx + sx * (bot_w // 2 - 14), hip_y + 108)
            if pose == "point" and sx == 1:
                hand_pt = (cx + sx * (bot_w // 2 + 74), neck_y + 6)
            elif pose == "point_a" and sx == 1:
                hand_pt = (cx + sx * (bot_w // 2 + 78), neck_y - 4)
            elif pose == "point_b" and sx == 1:
                hand_pt = (cx + sx * (bot_w // 2 + 62), neck_y + 26)
            elif pose == "wave" and sx == 1:
                hand_pt = (cx + sx * (bot_w // 2 + 56), neck_y - 66)
            elif pose == "wave_a" and sx == 1:
                hand_pt = (cx + sx * (bot_w // 2 + 76), neck_y - 84)
            elif pose == "wave_b" and sx == 1:
                hand_pt = (cx + sx * (bot_w // 2 + 34), neck_y - 62)
            elif pose == "walk":
                hand_pt = (cx + sx * (bot_w // 2 - 6), hip_y + 96 + (26 if sx < 0 else -10))
            elif pose == "run":
                # bent pumping arms: front arm up, back arm down
                hand_pt = (cx + sx * (bot_w // 2 + 40), neck_y + 40) if sx > 0 else (cx + sx * (bot_w // 2 + 10), hip_y + 70)
            elif pose == "sit":
                # one forearm forward (drawing/writing on a surface)
                hand_pt = (cx + sx * (bot_w // 2 - 20), hip_y + 60) if sx > 0 else (cx + sx * (bot_w // 2 - 14), hip_y + 108)
            elif pose == "draw_a" and sx == 1:
                hand_pt = (cx + sx * (bot_w // 2 - 34), hip_y + 44)
            elif pose == "draw_b" and sx == 1:
                hand_pt = (cx + sx * (bot_w // 2 - 6), hip_y + 76)
            elif pose == "hold":
                hand_pt = (cx + sx * (bot_w // 2 + 30), hip_y + 30) if sx > 0 else (cx + sx * (bot_w // 2 - 14), hip_y + 108)
            elif pose == "reach":
                hand_pt = (cx + sx * (bot_w // 2 + 66), neck_y + 30) if sx > 0 else (cx + sx * (bot_w // 2 - 14), hip_y + 108)
            end = _arm(d, sh, hand_pt, main, width=44)
            _hand(d, end, skin)
        # shoes peeking under hem
        for sx in (-1, 1):
            x = cx + sx * 58
            d.ellipse([x - 30, hem_y - 6, x + 30, hem_y + 18], fill=SHOE, outline=OUTLINE, width=4)
    else:
        # torso
        pts = [(cx - top_w // 2, neck_y), (cx + top_w // 2, neck_y),
               (cx + top_w // 2, hip_y), (cx - top_w // 2, hip_y)]
        d.polygon(pts, fill=main)
        d.line(pts + [pts[0]], fill=OUTLINE, width=5, joint="curve")
        if kind == "suit":
            d.polygon([(cx - 44, neck_y), (cx + 44, neck_y), (cx, neck_y + 128)], fill=(252, 252, 252), outline=OUTLINE, width=4)
            d.polygon([(cx - 16, neck_y + 10), (cx + 16, neck_y + 10), (cx, neck_y + 104)], fill=accent, outline=OUTLINE, width=3)
            d.line([(cx, neck_y + 100), (cx, hip_y)], fill=OUTLINE, width=4)
        elif kind == "coat":
            d.line([(cx, neck_y), (cx, hip_y)], fill=accent, width=7)
            d.polygon([(cx - 40, neck_y), (cx, neck_y + 62), (cx - 6, neck_y)], fill=accent)
            d.polygon([(cx + 40, neck_y), (cx, neck_y + 62), (cx + 6, neck_y)], fill=accent)
        # arms
        for sx in (-1, 1):
            sh = (cx + sx * (top_w // 2 - 8), neck_y + 26)
            hand_pt = (cx + sx * (top_w // 2 + 30), hip_y + 44)
            if pose == "point" and sx == 1:
                hand_pt = (cx + sx * (top_w // 2 + 104), neck_y + 2)
            elif pose == "point_a" and sx == 1:
                hand_pt = (cx + sx * (top_w // 2 + 110), neck_y - 10)
            elif pose == "point_b" and sx == 1:
                hand_pt = (cx + sx * (top_w // 2 + 92), neck_y + 26)
            elif pose == "wave" and sx == 1:
                hand_pt = (cx + sx * (top_w // 2 + 82), neck_y - 72)
            elif pose == "wave_a" and sx == 1:
                hand_pt = (cx + sx * (top_w // 2 + 96), neck_y - 92)
            elif pose == "wave_b" and sx == 1:
                hand_pt = (cx + sx * (top_w // 2 + 54), neck_y - 64)
            elif pose == "walk":
                hand_pt = (cx + sx * (top_w // 2 + 40), hip_y + 34 + (20 if sx < 0 else -8))
            elif pose == "run":
                hand_pt = (cx + sx * (top_w // 2 + 52), neck_y + 36) if sx > 0 else (cx + sx * (top_w // 2 + 16), hip_y + 60)
            elif pose == "sit":
                hand_pt = (cx + sx * (top_w // 2 - 14), hip_y + 56) if sx > 0 else (cx + sx * (top_w // 2 + 30), hip_y + 44)
            elif pose == "draw_a" and sx == 1:
                hand_pt = (cx + sx * (top_w // 2 - 30), hip_y + 40)
            elif pose == "draw_b" and sx == 1:
                hand_pt = (cx + sx * (top_w // 2 - 2), hip_y + 70)
            elif pose == "hold":
                hand_pt = (cx + sx * (top_w // 2 + 46), hip_y + 26) if sx > 0 else (cx + sx * (top_w // 2 + 30), hip_y + 44)
            elif pose == "reach":
                hand_pt = (cx + sx * (top_w // 2 + 88), neck_y + 24) if sx > 0 else (cx + sx * (top_w // 2 + 30), hip_y + 44)
            end = _arm(d, sh, hand_pt, main, width=44)
            _hand(d, end, skin)
        # belt / waistband
        d.rectangle([cx - top_w // 2, hip_y - 13, cx + top_w // 2, hip_y + 13], fill=accent, outline=OUTLINE, width=4)
        # legs
        leg_end = hem_y - (54 if kind == "sport" else 18)
        leg_col = (250, 250, 250) if kind == "sport" else (54, 60, 88)
        if kind == "sport":
            leg_col = accent
        step = 22 if pose == "walk" else (46 if pose == "run" else 0)
        if pose in ("sit", "draw_a", "draw_b"):
            # thighs horizontal, shins dropped: reads as seated on a bench
            for sx in (-1, 1):
                kx, ky = cx + sx * 52, hip_y + int((hem_y - hip_y) * 0.30)
                fx = kx + sx * 30
                d.line([kx, ky - 26, fx, hem_y - 8], fill=OUTLINE, width=58, joint="curve")
                d.line([kx, ky - 26, fx, hem_y - 8], fill=leg_col, width=46, joint="curve")
                d.ellipse([fx - 34, hem_y - 14, fx + 34, hem_y + 8], fill=SHOE, outline=OUTLINE, width=4)
            return
        for sx in (-1, 1):
            lx = cx + sx * 52 + (step if sx > 0 else -step // 2)
            pts = [(lx - 42, hip_y + 10), (lx + 42, hip_y + 10), (lx + 40, leg_end), (lx - 40, leg_end)]
            d.polygon(pts, fill=leg_col)
            d.line(pts + [pts[0]], fill=OUTLINE, width=5, joint="curve")
            d.ellipse([lx - 44, leg_end - 2, lx + 48, leg_end + 22], fill=SHOE, outline=OUTLINE, width=4)
            if kind == "sport":  # socks
                d.rectangle([lx - 38, leg_end - 26, lx + 38, leg_end - 6], fill=(250, 250, 250), outline=OUTLINE, width=3)


def _face(d, cx, cy, hr, expr, beard, beard_color, mouth_only=False):
    eye_y = cy - int(hr * 0.08)
    ex = int(hr * 0.44)
    my = cy + int(hr * 0.52)
    mw = int(hr * 0.34)
    # beard: thinner arc along the jaw only (not a mask over the face)
    if beard:
        bw = int(hr * 0.30)
        d.arc([cx - hr + 8, cy - int(hr * 0.30), cx + hr - 8, cy + int(hr * 1.30)], 22, 158, fill=beard_color, width=bw)
        if beard_color in (HAIR_COLORS["white"], HAIR_COLORS["grey"]):
            chin = [(cx - int(hr * 0.34), cy + int(hr * 0.82)), (cx + int(hr * 0.34), cy + int(hr * 0.82)),
                    (cx, cy + int(hr * 1.12))]
            d.polygon(chin, fill=beard_color)
            d.line(chin + [chin[0]], fill=OUTLINE, width=4, joint="curve")
    # brows
    for sx in (-1, 1):
        bx0, bx1 = cx + sx * ex - int(hr * 0.30), cx + sx * ex + int(hr * 0.30)
        by = eye_y - int(hr * 0.36)
        if expr == "angry":
            d.line([bx0, by + int(hr * (0.22 if sx < 0 else 0)), bx1, by + int(hr * (0 if sx < 0 else 0.22))], fill=OUTLINE, width=6)
        elif expr == "sad":
            d.line([bx0, by + int(hr * (0 if sx < 0 else 0.20)), bx1, by + int(hr * (0.20 if sx < 0 else 0))], fill=OUTLINE, width=6)
        elif expr == "thinking":
            d.line([bx0, by + int(hr * (0.14 if sx < 0 else 0)), bx1, by + int(hr * (0 if sx < 0 else 0.14))], fill=OUTLINE, width=6)
        else:
            d.line([bx0, by, bx1, by], fill=OUTLINE, width=6)
    # eyes
    for sx in (-1, 1):
        exx = cx + sx * ex
        if expr == "happy":
            d.arc([exx - int(hr * 0.22), eye_y - int(hr * 0.14), exx + int(hr * 0.22), eye_y + int(hr * 0.20)], 180, 360, fill=OUTLINE, width=6)
        elif expr == "surprised":
            d.ellipse([exx - int(hr * 0.14), eye_y - int(hr * 0.18), exx + int(hr * 0.14), eye_y + int(hr * 0.18)], fill=(255, 255, 255), outline=OUTLINE, width=3)
            d.ellipse([exx - int(hr * 0.07), eye_y - int(hr * 0.09), exx + int(hr * 0.07), eye_y + int(hr * 0.09)], fill=OUTLINE)
        else:
            d.ellipse([exx - int(hr * 0.11), eye_y - int(hr * 0.15), exx + int(hr * 0.11), eye_y + int(hr * 0.15)], fill=OUTLINE)
            d.ellipse([exx - int(hr * 0.04), eye_y - int(hr * 0.09), exx + int(hr * 0.04), eye_y - int(hr * 0.03)], fill=(255, 255, 255))
    # nose
    d.line([cx + int(hr * 0.06), cy + int(hr * 0.12), cx - int(hr * 0.08), cy + int(hr * 0.34)], fill=OUTLINE, width=5)
    # mouth (drawn after beard so it stays visible)
    if expr == "happy":
        d.arc([cx - mw, my - int(hr * 0.24), cx + mw, my + int(hr * 0.36)], 15, 165, fill=OUTLINE, width=6)
    elif expr == "sad":
        d.arc([cx - mw, my - int(hr * 0.08), cx + mw, my + int(hr * 0.44)], 195, 345, fill=OUTLINE, width=6)
    elif expr == "angry":
        d.line([cx - mw, my + int(hr * 0.10), cx + mw, my + int(hr * 0.10)], fill=OUTLINE, width=6)
    elif expr == "surprised":
        d.ellipse([cx - int(hr * 0.17), my - int(hr * 0.08), cx + int(hr * 0.17), my + int(hr * 0.32)], fill=(126, 52, 52), outline=OUTLINE, width=3)
    elif expr == "thinking":
        d.line([cx - int(hr * 0.20), my + int(hr * 0.12), cx + int(hr * 0.20), my + int(hr * 0.04)], fill=OUTLINE, width=6)
    elif expr == "proud":
        d.arc([cx - int(hr * 0.27), my - int(hr * 0.20), cx + int(hr * 0.27), my + int(hr * 0.28)], 25, 155, fill=OUTLINE, width=6)
    else:
        d.line([cx - int(hr * 0.24), my + int(hr * 0.08), cx + int(hr * 0.24), my + int(hr * 0.08)], fill=OUTLINE, width=6)
    if expr in ("happy", "proud"):
        for sx in (-1, 1):
            d.ellipse([cx + sx * int(hr * 0.74) - 12, cy + int(hr * 0.30), cx + sx * int(hr * 0.74) + 12, cy + int(hr * 0.50)], fill=(244, 152, 142))


def _headwear(d, cx, cy, hr, kind):
    top_y = cy - hr
    if kind == "turban":
        # wrapped cloth: stacked horizontal wraps sitting above the brows
        cloth = (252, 250, 244)
        # three wraps; the lowest ends at top_y+0.30hr, safely above brows
        wraps = [(1.10, -0.62, -0.28), (1.16, -0.30, 0.04), (1.08, 0.02, 0.30)]
        for wf, y0f, y1f in wraps:
            d.rounded_rectangle([cx - int(hr * wf), top_y + int(hr * y0f),
                                 cx + int(hr * wf), top_y + int(hr * y1f)],
                                radius=int(hr * 0.16), fill=cloth, outline=OUTLINE, width=5)
        # seam lines between wraps
        for sf in (-0.28, 0.02):
            d.line([cx - int(hr * 1.10), top_y + int(hr * sf),
                    cx + int(hr * 1.10), top_y + int(hr * sf)], fill=(214, 206, 188), width=4)
        # small gold pin at centre front
        d.ellipse([cx - 11, top_y - int(hr * 0.52), cx + 11, top_y - int(hr * 0.30)], fill=(232, 192, 84), outline=OUTLINE, width=3)
        # hanging tail on character's left, ending at shoulder height
        d.rounded_rectangle([cx + int(hr * 0.84), top_y + int(hr * 0.30),
                             cx + int(hr * 1.20), cy + int(hr * 0.95)], radius=16, fill=cloth, outline=OUTLINE, width=5)
    elif kind == "crown":
        band_y = top_y + int(hr * 0.18)
        pts = [(cx - int(hr * 1.02), band_y), (cx - int(hr * 1.02), top_y - int(hr * 0.52)),
               (cx - int(hr * 0.52), top_y - int(hr * 0.10)), (cx, top_y - int(hr * 0.66)),
               (cx + int(hr * 0.52), top_y - int(hr * 0.10)), (cx + int(hr * 1.02), top_y - int(hr * 0.52)),
               (cx + int(hr * 1.02), band_y)]
        d.polygon(pts, fill=(236, 188, 66))
        d.line(pts + [pts[0]], fill=OUTLINE, width=5, joint="curve")
        for gx, gc in ((-0.62, (200, 52, 62)), (0, (52, 150, 200)), (0.62, (52, 170, 100))):
            gx_px = cx + int(hr * gx)
            d.ellipse([gx_px - 11, band_y - 16, gx_px + 11, band_y + 6], fill=gc, outline=OUTLINE, width=3)
    elif kind == "cap":
        d.pieslice([cx - int(hr * 1.05), cy - int(hr * 1.30), cx + int(hr * 1.05), cy + int(hr * 0.55)], 180, 360, fill=(204, 52, 52), outline=OUTLINE, width=5)
        d.rounded_rectangle([cx - int(hr * 0.10), cy - int(hr * 0.42), cx + int(hr * 1.42), cy - int(hr * 0.16)], radius=12, fill=(204, 52, 52), outline=OUTLINE, width=5)
        d.ellipse([cx - 10, cy - int(hr * 1.38), cx + 10, cy - int(hr * 1.18)], fill=(204, 52, 52), outline=OUTLINE, width=3)
    elif kind == "hat":
        d.rounded_rectangle([cx - int(hr * 1.42), top_y + int(hr * 0.10), cx + int(hr * 1.42), top_y + int(hr * 0.36)], radius=14, fill=(154, 114, 72), outline=OUTLINE, width=5)
        d.rounded_rectangle([cx - int(hr * 0.64), top_y - int(hr * 0.62), cx + int(hr * 0.64), top_y + int(hr * 0.16)], radius=18, fill=(154, 114, 72), outline=OUTLINE, width=5)
        d.rectangle([cx - int(hr * 0.64), top_y - int(hr * 0.04), cx + int(hr * 0.64), top_y + int(hr * 0.16)], fill=(96, 66, 40))
    elif kind == "keffiyeh":
        d.pieslice([cx - int(hr * 1.20), cy - int(hr * 1.28), cx + int(hr * 1.20), cy + int(hr * 1.55)], 180, 360, fill=(246, 246, 246), outline=OUTLINE, width=5)
        d.rounded_rectangle([cx - int(hr * 1.20), cy - int(hr * 0.10), cx + int(hr * 1.20), cy + int(hr * 1.55)], radius=int(hr * 0.4), fill=(246, 246, 246), outline=OUTLINE, width=5)
        for gx in (-0.8, -0.4, 0, 0.4, 0.8):
            x0 = cx + int(hr * gx)
            d.line([x0, cy - int(hr * 0.95), x0, cy + int(hr * 1.35)], fill=(42, 42, 42), width=3)
        # black agal band
        d.arc([cx - int(hr * 0.95), cy - int(hr * 1.30), cx + int(hr * 0.95), cy + int(hr * 0.55)], 180, 360, fill=(30, 30, 30), width=12)


def draw_character(kind="man", outfit="casual_jeans", hair_style="short",
                   hair_color="black", skin="medium", expression="neutral",
                   headwear=None, beard=False, beard_color=None, pose="stand", size=(420, 760),
                   flip=False):
    """Return a transparent RGBA image of one generic character."""
    global skin_global
    hair_rgb = HAIR_COLORS.get(hair_color, HAIR_COLORS["black"])
    beard_rgb = HAIR_COLORS.get(beard_color, hair_rgb) if beard_color else hair_rgb
    skin_rgb = SKIN_TONES.get(skin, SKIN_TONES["medium"])
    skin_global = skin_rgb
    garment, main, accent = OUTFITS.get(outfit, OUTFITS["casual_jeans"])
    if kind == "woman" and hair_style == "short":
        hair_style = "long"
    if headwear in ("hijab", "keffiyeh"):
        hair_style = "covered"  # no loose hair shapes under headwear
    img = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    W, H = size
    cx = W // 2
    hr = int(H * 0.145)          # head radius (~29% of height diameter)
    cy = hr + int(H * 0.11)      # head centre (room above for headwear)
    neck_y = cy + hr + int(H * 0.045)
    hem_y = H - int(H * 0.035)

    # long hair behind everything
    if hair_style == "long":
        d.rounded_rectangle([cx - int(hr * 1.28), cy - int(hr * 0.95), cx + int(hr * 1.28), neck_y + int(H * 0.34)],
                            radius=int(hr * 0.55), fill=hair_rgb, outline=OUTLINE, width=5)
    # neck
    d.rectangle([cx - int(hr * 0.34), cy + int(hr * 0.82), cx + int(hr * 0.34), neck_y + 22], fill=skin_rgb, outline=OUTLINE, width=4)
    # body
    _body(d, cx, neck_y, hem_y, garment, main, accent, skin_rgb, pose)
    d = ImageDraw.Draw(img)

    if headwear == "hijab":
        # cloth shape first, then face oval, then features only
        d.pieslice([cx - int(hr * 1.24), cy - int(hr * 1.34), cx + int(hr * 1.24), cy + int(hr * 1.85)], 180, 360, fill=(242, 236, 246), outline=OUTLINE, width=5)
        d.rounded_rectangle([cx - int(hr * 1.24), cy - int(hr * 0.20), cx + int(hr * 1.24), cy + int(hr * 1.85)], radius=int(hr * 0.5), fill=(242, 236, 246), outline=OUTLINE, width=5)
        d.ellipse([cx - int(hr * 0.82), cy - int(hr * 0.92), cx + int(hr * 0.82), cy + int(hr * 0.92)], fill=skin_rgb, outline=OUTLINE, width=4)
        _face(d, cx, cy, int(hr * 0.82), expression, False, beard_rgb)
        # shoulder drape line
        d.line([cx - int(hr * 1.24), cy + int(hr * 1.45), cx + int(hr * 1.24), cy + int(hr * 1.45)], fill=OUTLINE, width=4)
    elif headwear == "keffiyeh":
        d.ellipse([cx - hr, cy - hr, cx + hr, cy + hr], fill=skin_rgb, outline=OUTLINE, width=5)
        _headwear(d, cx, cy, hr, "keffiyeh")
        # face opening redraw (cloth frame stays, face features on skin)
        d.ellipse([cx - int(hr * 0.80), cy - int(hr * 0.88), cx + int(hr * 0.80), cy + int(hr * 0.88)], fill=skin_rgb, outline=OUTLINE, width=4)
        _face(d, cx, cy, int(hr * 0.80), expression, beard, beard_rgb)
    else:
        # face
        d.ellipse([cx - hr, cy - hr, cx + hr, cy + hr], fill=skin_rgb, outline=OUTLINE, width=5)
        # ears
        for sx in (-1, 1):
            d.ellipse([cx + sx * hr - 9, cy - int(hr * 0.18), cx + sx * hr + 9, cy + int(hr * 0.24)], fill=skin_rgb, outline=OUTLINE, width=4)
        # hair cap
        if hair_style == "short":
            # shallow cap: hairline ends well above the brows (eye_y-0.44hr)
            d.pieslice([cx - hr - 2, cy - hr - int(hr * 0.30), cx + hr + 2, cy + int(hr * 0.10)], 180, 360, fill=hair_rgb, outline=OUTLINE, width=4)
            d.rectangle([cx - hr - 2, cy - int(hr * 0.78), cx + hr + 2, cy - int(hr * 0.56)], fill=hair_rgb)
        elif hair_style == "long":
            d.pieslice([cx - hr - 2, cy - hr - int(hr * 0.32), cx + hr + 2, cy + int(hr * 0.16)], 180, 360, fill=hair_rgb, outline=OUTLINE, width=4)
            d.rectangle([cx - int(hr * 0.34), cy - hr - int(hr * 0.26), cx + int(hr * 0.34), cy - int(hr * 0.56)], fill=hair_rgb)
        elif hair_style == "bun":
            d.pieslice([cx - hr - 2, cy - hr - int(hr * 0.28), cx + hr + 2, cy + int(hr * 0.12)], 180, 360, fill=hair_rgb, outline=OUTLINE, width=4)
            d.rectangle([cx - hr - 2, cy - int(hr * 0.78), cx + hr + 2, cy - int(hr * 0.56)], fill=hair_rgb)
            d.ellipse([cx - int(hr * 0.36), cy - hr - int(hr * 0.66), cx + int(hr * 0.36), cy - int(hr * 0.08)], fill=hair_rgb, outline=OUTLINE, width=4)
        # face features + beard
        _face(d, cx, cy, hr, expression, beard, beard_rgb)
        # headwear above hair
        if headwear == "glasses":
            eye_y = cy - int(hr * 0.08)
            ex = int(hr * 0.44)
            for sx in (-1, 1):
                d.ellipse([cx + sx * ex - int(hr * 0.36), eye_y - int(hr * 0.34), cx + sx * ex + int(hr * 0.36), eye_y + int(hr * 0.36)], outline=OUTLINE, width=5)
            d.line([cx - ex + int(hr * 0.36), eye_y, cx + ex - int(hr * 0.36), eye_y], fill=OUTLINE, width=5)
        elif headwear:
            _headwear(d, cx, cy, hr, headwear)

    if flip:
        img = img.transpose(Image.FLIP_LEFT_RIGHT)
    return img


BASE_CHARACTERS = {
    "man":   dict(kind="man",   outfit="casual_jeans",   hair_style="short", hair_color="black", skin="medium", expression="neutral", headwear=None, beard=False),
    "woman": dict(kind="woman", outfit="dress_blue",     hair_style="long",  hair_color="brown", skin="light",  expression="neutral", headwear=None, beard=False),
    "boy":   dict(kind="boy",   outfit="sport_blue",     hair_style="short", hair_color="black", skin="medium", expression="happy",   headwear="cap",  beard=False),
    "girl":  dict(kind="girl",  outfit="sport_pink",     hair_style="long",  hair_color="brown", skin="light",  expression="happy",   headwear=None,   beard=False),
}

ROLE_COSTUMES = {
    "judge":   dict(outfit="robe_green",    headwear="turban", beard=True,  hair_color="grey",  beard_color="grey", expression="proud"),
    "king":    dict(outfit="royal_purple",  headwear="crown",  beard=True,  expression="proud"),
    "vizier":  dict(outfit="galabeya_teal", headwear="turban", expression="thinking"),
    "elder":   dict(outfit="galabeya_white", beard=True, hair_color="white", expression="happy"),
    "doctor":  dict(outfit="doctor_white",  expression="happy"),
    "teacher": dict(outfit="teacher_red",   expression="happy", headwear="glasses"),
    "farmer":  dict(outfit="farmer_brown",  headwear="hat", expression="neutral"),
    "student": dict(outfit="uniform_school", expression="happy"),
    "mother":  dict(outfit="abaya_plum",    headwear="hijab", expression="happy"),
}

skin_global = SKIN_TONES["medium"]
