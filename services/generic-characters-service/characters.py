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
    # --- "Habbit Aqolak" channel cast (حبيت أقولك) — signature outfits ---
    "ihram_white":     ("galabeya", (250, 248, 240), (214, 196, 160)),
    "abaya_white_trim": ("abaya",   (40, 38, 48),    (250, 248, 240)),
    "uniform_grey":    ("casual",   (168, 172, 176), (212, 172, 84)),
    "dress_sky":       ("dress",    (120, 196, 232), (250, 248, 240)),
    "abaya_fuchsia":   ("abaya",    (208, 48, 128),  (232, 192, 84)),
    "thobe_gold":      ("galabeya", (250, 248, 240), (200, 162, 60)),
    "suit_black":      ("casual",   (28, 26, 32),    (28, 26, 32)),
    # --- Spiritual channel world (عالم القناة الرسوحاني) — signature outfits ---
    "muezzin_white":   ("galabeya", (250, 248, 240), (186, 146, 96)),   # عم نوّاف
    "zamzam_white":    ("galabeya", (250, 248, 240), (160, 164, 168)),  # عم ماجد
    "galabeya_pink":   ("galabeya", (248, 196, 212), (250, 248, 240)),  # ريما
    "pilgrim_white":   ("galabeya", (250, 248, 240), (214, 196, 160)),  # أبو رامي
    "ghassan_shirt":   ("casual",   (250, 248, 240), (120, 124, 128)),  # غسان التائب
    "abaya_sky":       ("abaya",    (150, 202, 236), (250, 248, 240)),  # الجدة سلوى
    "linen_beige":     ("galabeya", (216, 196, 164), (150, 150, 150)),  # رجاء التابعي
    "thobe_ramadan":   ("galabeya", (250, 248, 240), (44, 168, 96)),    # أمين الشبل
}
HEADWEAR = [None, "turban", "crown", "cap", "hat", "hijab", "keffiyeh", "glasses",
            "shemagh", "round_glasses", "cane", "mustache", "ponytail", "rabbit_ears",
            "gold_narrator",
            # spiritual-world accessories (عالم القناة الرسوحاني)
            "ghutra_agal", "zamzam_tray", "quran_necklace", "sunglasses",
            "white_cane", "photo_frame", "hoopoe_crest", "ant_antennae",
            "scroll_wallet", "ramadan_lantern", "tassel_cap"]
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
            elif pose == "walk_b":
                hand_pt = (cx + sx * (bot_w // 2 - 6), hip_y + 96 + (-10 if sx < 0 else 26))
            elif pose == "walk_a":
                hand_pt = (cx + sx * (bot_w // 2 - 6), hip_y + 96 + (26 if sx < 0 else -10))
            elif pose == "run":
                # bent pumping arms: front arm up, back arm down
                hand_pt = (cx + sx * (bot_w // 2 + 40), neck_y + 40) if sx > 0 else (cx + sx * (bot_w // 2 + 10), hip_y + 70)
            elif pose == "run_b":
                hand_pt = (cx + sx * (bot_w // 2 + 10), hip_y + 70) if sx > 0 else (cx + sx * (bot_w // 2 + 40), neck_y + 40)
            elif pose == "run_a":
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
            elif pose == "walk_b":
                hand_pt = (cx + sx * (top_w // 2 + 40), hip_y + 34 + (-8 if sx < 0 else 20))
            elif pose == "walk_a":
                hand_pt = (cx + sx * (top_w // 2 + 40), hip_y + 34 + (20 if sx < 0 else -8))
            elif pose == "run":
                hand_pt = (cx + sx * (top_w // 2 + 52), neck_y + 36) if sx > 0 else (cx + sx * (top_w // 2 + 16), hip_y + 60)
            elif pose == "run_b":
                hand_pt = (cx + sx * (top_w // 2 + 16), hip_y + 60) if sx > 0 else (cx + sx * (top_w // 2 + 52), neck_y + 36)
            elif pose == "run_a":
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
        # two gait phases so walk/run legs visibly alternate stride
        phase = 1 if pose in ("walk_b", "run_b") else 0
        for sx in (-1, 1):
            stride = step if (sx > 0) == (phase == 0) else -step // 2
            lx = cx + sx * 52 + stride
            pts = [(lx - 42, hip_y + 10), (lx + 42, hip_y + 10), (lx + 40, leg_end), (lx - 40, leg_end)]
            d.polygon(pts, fill=leg_col)
            d.line(pts + [pts[0]], fill=OUTLINE, width=5, joint="curve")
            d.ellipse([lx - 44, leg_end - 2, lx + 48, leg_end + 22], fill=SHOE, outline=OUTLINE, width=4)
            if kind == "sport":  # socks
                d.rectangle([lx - 38, leg_end - 26, lx + 38, leg_end - 6], fill=(250, 250, 250), outline=OUTLINE, width=3)


def _face(d, cx, cy, hr, expr, beard, beard_color, mouth_only=False, gaze=0, mouth_open=False):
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
        gx = int(gaze * hr * 0.09)  # pupils shift toward the look direction
        if expr == "happy":
            d.arc([exx - int(hr * 0.22), eye_y - int(hr * 0.14), exx + int(hr * 0.22), eye_y + int(hr * 0.20)], 180, 360, fill=OUTLINE, width=6)
        elif expr == "surprised":
            d.ellipse([exx - int(hr * 0.14), eye_y - int(hr * 0.18), exx + int(hr * 0.14), eye_y + int(hr * 0.18)], fill=(255, 255, 255), outline=OUTLINE, width=3)
            d.ellipse([exx + gx - int(hr * 0.07), eye_y - int(hr * 0.09), exx + gx + int(hr * 0.07), eye_y + int(hr * 0.09)], fill=OUTLINE)
        else:
            d.ellipse([exx - int(hr * 0.11), eye_y - int(hr * 0.15), exx + int(hr * 0.11), eye_y + int(hr * 0.15)], fill=OUTLINE)
            d.ellipse([exx + gx - int(hr * 0.04), eye_y - int(hr * 0.09), exx + gx + int(hr * 0.04), eye_y - int(hr * 0.03)], fill=(255, 255, 255))
    # nose
    d.line([cx + int(hr * 0.06), cy + int(hr * 0.12), cx - int(hr * 0.08), cy + int(hr * 0.34)], fill=OUTLINE, width=5)
    # mouth (drawn after beard so it stays visible)
    if mouth_open:
        # speaking: open oval mouth (animated by the stage's talk phases)
        d.ellipse([cx - int(hr * 0.16), my - int(hr * 0.04), cx + int(hr * 0.16), my + int(hr * 0.30)],
                  fill=(126, 52, 52), outline=OUTLINE, width=3)
    elif expr == "happy":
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

    elif kind == "shemagh":
        # white ghutra with black agal, framing the face (Jaafar's arrogant look)
        d.pieslice([cx - int(hr * 1.22), cy - int(hr * 1.30), cx + int(hr * 1.22), cy + int(hr * 1.60)], 180, 360, fill=(250, 248, 240), outline=OUTLINE, width=5)
        d.rounded_rectangle([cx - int(hr * 1.22), cy - int(hr * 0.10), cx + int(hr * 1.22), cy + int(hr * 1.60)], radius=int(hr * 0.4), fill=(250, 248, 240), outline=OUTLINE, width=5)
        d.ellipse([cx - int(hr * 0.80), cy - int(hr * 0.88), cx + int(hr * 0.80), cy + int(hr * 0.88)], fill=skin_global, outline=OUTLINE, width=4)
        d.arc([cx - int(hr * 0.98), cy - int(hr * 1.32), cx + int(hr * 0.98), cy + int(hr * 0.58)], 180, 360, fill=(24, 22, 26), width=14)
        _face(d, cx, cy, int(hr * 0.80), "proud", False, (0, 0, 0))
        # upturned thick mustache (signature)
        mw = int(hr * 0.62)
        my = cy + int(hr * 0.40)
        d.line([cx - mw, my - int(hr * 0.16), cx - int(hr * 0.10), my], fill=(24, 22, 26), width=13)
        d.line([cx + mw, my - int(hr * 0.16), cx + int(hr * 0.10), my], fill=(24, 22, 26), width=13)
        d.ellipse([cx - mw - 9, my - int(hr * 0.22), cx - mw + 9, my - int(hr * 0.10)], fill=(24, 22, 26))
        d.ellipse([cx + mw - 9, my - int(hr * 0.22), cx + mw + 9, my - int(hr * 0.10)], fill=(24, 22, 26))
    elif kind == "round_glasses":
        eye_y = cy - int(hr * 0.08)
        ex = int(hr * 0.44)
        for sx in (-1, 1):
            d.ellipse([cx + sx * ex - int(hr * 0.38), eye_y - int(hr * 0.38), cx + sx * ex + int(hr * 0.38), eye_y + int(hr * 0.38)], outline=(196, 154, 52), width=7)
        d.line([cx - ex + int(hr * 0.38), eye_y - int(hr * 0.10), cx + ex - int(hr * 0.38), eye_y - int(hr * 0.10)], fill=(196, 154, 52), width=6)
        for sx in (-1, 1):
            d.line([cx + sx * ex + sx * int(hr * 0.38), eye_y - int(hr * 0.12), cx + sx * (ex + int(hr * 0.62)), eye_y - int(hr * 0.30)], fill=(196, 154, 52), width=6)
    elif kind == "mustache":
        mw = int(hr * 0.48)
        my = cy + int(hr * 0.40)
        d.line([cx - mw, my - int(hr * 0.08), cx - int(hr * 0.08), my], fill=(40, 30, 26), width=11)
        d.line([cx + mw, my - int(hr * 0.08), cx + int(hr * 0.08), my], fill=(40, 30, 26), width=11)
    elif kind == "ponytail":
        # side ponytail with white band + tiny flower (Sara) — offset outward
        # so the silhouette reads against the long hair behind it
        tx = cx - int(hr * 1.18)
        ty = cy - int(hr * 0.62)
        d.line([tx, ty, tx - int(hr * 0.42), ty + int(hr * 1.30)], fill=HAIR_COLORS["black"], width=int(hr * 0.40))
        d.ellipse([tx - 13, ty - 13, tx + 13, ty + 13], fill=(250, 250, 250), outline=OUTLINE, width=4)
        for ang in range(0, 360, 72):
            import math as _m
            px = tx + int(17 * _m.cos(_m.radians(ang)))
            py = ty - 20 + int(17 * _m.sin(_m.radians(ang)))
            d.ellipse([px - 8, py - 8, px + 8, py + 8], fill=(244, 140, 180), outline=OUTLINE, width=2)
        d.ellipse([tx - 5, ty - 25, tx + 5, ty - 15], fill=(250, 214, 90), outline=OUTLINE, width=2)
    elif kind == "rabbit_ears":
        # Salem the rabbit: tall ears + rosy cheeks; kept inside the canvas
        # (cy - 2.05hr would clip at the top for the default 420x760 size)
        for sx in (-1, 1):
            ex0 = cx + sx * int(hr * 0.48)
            d.rounded_rectangle([ex0 - int(hr * 0.26), cy - int(hr * 1.78), ex0 + int(hr * 0.26), cy - int(hr * 0.55)], radius=int(hr * 0.24), fill=(250, 246, 236), outline=OUTLINE, width=5)
            d.rounded_rectangle([ex0 - int(hr * 0.13), cy - int(hr * 1.62), ex0 + int(hr * 0.13), cy - int(hr * 0.72)], radius=int(hr * 0.12), fill=(240, 178, 186))
        for sx in (-1, 1):
            d.ellipse([cx + sx * int(hr * 0.70) - 16, cy + int(hr * 0.28), cx + sx * int(hr * 0.70) + 16, cy + int(hr * 0.52)], fill=(248, 170, 176))
    elif kind == "cane":
        # olive-brown walking cane resting by the character's right side (Ibrahim)
        x0 = cx + int(hr * 1.55)
        y_top = cy + int(hr * 1.15)
        y_bot = cy + int(hr * 4.55)
        d.arc([x0 - 26, y_top - 40, x0 + 30, y_top + 40], 180, 360, fill=(112, 76, 42), width=12)
        d.line([x0 + 28, y_top, x0 + 28, y_bot], fill=(112, 76, 42), width=12)
        # brown prayer-bead loop hanging from the right hand side
        bx = cx + int(hr * 1.28)
        by = cy + int(hr * 2.55)
        for i in range(10):
            import math as _m2
            a = _m2.radians(i * 36)
            px = bx + int(30 * _m2.cos(a))
            py = by + int(42 * _m2.sin(a))
            d.ellipse([px - 9, py - 9, px + 9, py + 9], fill=(128, 84, 48), outline=OUTLINE, width=3)
    elif kind == "ghutra_agal":
        # white ghutra + black agal framing the face (عم نوّاف المؤذن)
        d.pieslice([cx - int(hr * 1.18), cy - int(hr * 1.26), cx + int(hr * 1.18), cy + int(hr * 1.45)], 180, 360, fill=(250, 248, 240), outline=OUTLINE, width=5)
        d.rounded_rectangle([cx - int(hr * 1.18), cy - int(hr * 0.10), cx + int(hr * 1.18), cy + int(hr * 1.45)], radius=int(hr * 0.4), fill=(250, 248, 240), outline=OUTLINE, width=5)
        d.ellipse([cx - int(hr * 0.80), cy - int(hr * 0.88), cx + int(hr * 0.80), cy + int(hr * 0.88)], fill=skin_global, outline=OUTLINE, width=4)
        d.arc([cx - int(hr * 0.96), cy - int(hr * 1.28), cx + int(hr * 0.96), cy + int(hr * 0.52)], 180, 360, fill=(24, 22, 26), width=13)
        _face(d, cx, cy, int(hr * 0.80), "proud", True, HAIR_COLORS["white"])
    elif kind == "zamzam_tray":
        # shining metal tray of water cups at chest height (عم ماجد السقّاء)
        ty = cy + int(hr * 2.30)
        tw = int(hr * 1.30)
        d.ellipse([cx - tw, ty - int(hr * 0.20), cx + tw, ty + int(hr * 0.20)], fill=(196, 206, 216), outline=OUTLINE, width=5)
        for i, fx in enumerate((-0.72, -0.24, 0.24, 0.72)):
            x0 = cx + int(hr * fx)
            d.rounded_rectangle([x0 - 20, ty - int(hr * 0.52), x0 + 20, ty - int(hr * 0.08)], radius=8, fill=(214, 228, 240), outline=OUTLINE, width=4)
            d.ellipse([x0 - 20, ty - int(hr * 0.60), x0 + 20, ty - int(hr * 0.44)], fill=(150, 200, 232), outline=OUTLINE, width=3)
        # small towel hanging at the belt line
        d.rounded_rectangle([cx - int(hr * 0.95), cy + int(hr * 3.55), cx - int(hr * 0.62), cy + int(hr * 4.35)], radius=10, fill=(250, 248, 240), outline=OUTLINE, width=4)
    elif kind == "quran_necklace":
        # small white headscarf + tiny Quran on a golden cord (ريما الحافظة)
        d.pieslice([cx - int(hr * 1.12), cy - int(hr * 1.22), cx + int(hr * 1.12), cy + int(hr * 0.55)], 180, 360, fill=(250, 248, 240), outline=OUTLINE, width=5)
        d.rounded_rectangle([cx - int(hr * 1.12), cy - int(hr * 0.30), cx - int(hr * 0.82), cy + int(hr * 1.15)], radius=14, fill=(250, 248, 240), outline=OUTLINE, width=4)
        d.rounded_rectangle([cx + int(hr * 0.82), cy - int(hr * 0.30), cx + int(hr * 1.12), cy + int(hr * 1.15)], radius=14, fill=(250, 248, 240), outline=OUTLINE, width=4)
        by = cy + int(hr * 1.95)
        d.arc([cx - int(hr * 0.62), cy + int(hr * 0.95), cx + int(hr * 0.62), cy + int(hr * 2.25)], 15, 165, fill=(196, 154, 52), width=6)
        d.rounded_rectangle([cx - 30, by, cx + 30, by + 52], radius=8, fill=(250, 242, 214), outline=OUTLINE, width=4)
        d.rectangle([cx - 30, by, cx + 30, by + 14], fill=(150, 90, 60))
        d.line([cx, by + 16, cx, by + 48], fill=(196, 154, 52), width=4)
    elif kind == "sunglasses":
        # black sunglasses worn always (أبو رامي يرى بالقلب)
        eye_y = cy - int(hr * 0.08)
        ex = int(hr * 0.44)
        for sx in (-1, 1):
            d.rounded_rectangle([cx + sx * ex - int(hr * 0.40), eye_y - int(hr * 0.28), cx + sx * ex + int(hr * 0.40), eye_y + int(hr * 0.28)], radius=12, fill=(24, 22, 26), outline=OUTLINE, width=4)
            d.line([cx + sx * ex - int(hr * 0.28), eye_y - int(hr * 0.10), cx + sx * ex - int(hr * 0.05), eye_y - int(hr * 0.24)], fill=(250, 250, 250), width=4)
        d.line([cx - ex + int(hr * 0.40), eye_y - int(hr * 0.08), cx + ex - int(hr * 0.40), eye_y - int(hr * 0.08)], fill=(24, 22, 26), width=6)
        # short white-and-red cane at his right side (أبو رامي)
        x0 = cx + int(hr * 1.42)
        y_top = cy + int(hr * 1.55)
        y_bot = cy + int(hr * 4.05)
        d.line([x0, y_top, x0, y_bot], fill=(250, 248, 240), width=11)
        d.line([x0, y_top, x0, y_top + int(hr * 0.55)], fill=(204, 52, 62), width=11)
        d.line([x0, y_bot - int(hr * 0.55), x0, y_bot], fill=(204, 52, 62), width=11)
        d.ellipse([x0 - 12, y_top - 10, x0 + 12, y_top + 10], fill=(204, 52, 62), outline=OUTLINE, width=3)
    elif kind == "white_cane":
        # short white-and-red cane (أبو رامي)
        x0 = cx + int(hr * 1.45)
        y_top = cy + int(hr * 1.60)
        y_bot = cy + int(hr * 4.10)
        d.line([x0, y_top, x0, y_bot], fill=(250, 248, 240), width=11)
        d.line([x0, y_top, x0, y_top + int(hr * 0.55)], fill=(204, 52, 62), width=11)
        d.line([x0, y_bot - int(hr * 0.55), x0, y_bot], fill=(204, 52, 62), width=11)
        d.ellipse([x0 - 12, y_top - 10, x0 + 12, y_top + 10], fill=(204, 52, 62), outline=OUTLINE, width=3)
    elif kind == "photo_frame":
        # sky-blue embroidered headscarf + photo of the late husband (الجدة سلوى)
        d.pieslice([cx - int(hr * 1.16), cy - int(hr * 1.26), cx + int(hr * 1.16), cy + int(hr * 0.60)], 180, 360, fill=(150, 202, 236), outline=OUTLINE, width=5)
        d.rounded_rectangle([cx - int(hr * 1.16), cy - int(hr * 0.30), cx - int(hr * 0.84), cy + int(hr * 1.30)], radius=14, fill=(150, 202, 236), outline=OUTLINE, width=4)
        d.rounded_rectangle([cx + int(hr * 0.84), cy - int(hr * 0.30), cx + int(hr * 1.16), cy + int(hr * 1.30)], radius=14, fill=(150, 202, 236), outline=OUTLINE, width=4)
        d.arc([cx - int(hr * 0.95), cy - int(hr * 1.05), cx + int(hr * 0.95), cy + int(hr * 0.30)], 180, 360, fill=(250, 248, 240), width=4)
        fy = cy + int(hr * 1.95)
        d.rounded_rectangle([cx - 38, fy, cx + 38, fy + 56], radius=8, fill=(250, 242, 214), outline=(150, 110, 60), width=6)
        d.ellipse([cx - 13, fy + 10, cx + 13, fy + 36], fill=(214, 196, 160), outline=OUTLINE, width=3)
        d.arc([cx - 20, fy + 26, cx + 20, fy + 58], 180, 360, fill=(150, 110, 60), width=8)
        # oud prayer-bead loop at the neck
        for i in range(9):
            import math as _m3
            a = _m3.radians(20 + i * 17.5)
            px = cx + int(int(hr * 0.62) * _m3.cos(a))
            py = cy + int(hr * 1.55) + int(int(hr * 0.55) * _m3.sin(a))
            d.ellipse([px - 8, py - 8, px + 8, py + 8], fill=(122, 82, 42), outline=OUTLINE, width=3)
    elif kind == "hoopoe_crest":
        # orange feather crown + long curved beak (الهدهد هدّاي) — drawn over the face
        for i, fx in enumerate((-0.62, -0.32, 0.0, 0.32, 0.62)):
            x0 = cx + int(hr * fx)
            tip_y = cy - int(hr * 1.72)
            base_y = cy - int(hr * 0.78)
            d.polygon([(x0 - int(hr * 0.16), base_y), (x0, tip_y), (x0 + int(hr * 0.16), base_y)], fill=(238, 140, 44), outline=OUTLINE, width=4)
            d.ellipse([x0 - 7, tip_y - 7, x0 + 7, tip_y + 7], fill=(30, 26, 24))
        # long curved beak pointing down-right
        bx, by = cx + int(hr * 0.30), cy + int(hr * 0.38)
        d.polygon([(bx, by - 16), (bx + int(hr * 0.95), by + int(hr * 0.55)), (bx + int(hr * 0.10), by + 22)], fill=(238, 170, 60), outline=OUTLINE, width=4)
        # rolled message tied at the leg side
        mx, my = cx - int(hr * 1.25), cy + int(hr * 2.60)
        d.rounded_rectangle([mx - 14, my, mx + 14, my + 52], radius=10, fill=(250, 242, 214), outline=OUTLINE, width=4)
        d.line([mx - 14, my + 26, mx + 14, my + 26], fill=(196, 154, 52), width=5)
    elif kind == "ant_antennae":
        # listening antennae with knob tips (النملة ثريّا)
        for sx in (-1, 1):
            x0 = cx + sx * int(hr * 0.42)
            tip_x, tip_y = x0 + sx * int(hr * 0.55), cy - int(hr * 1.85)
            mid_x, mid_y = x0 + sx * int(hr * 0.30), cy - int(hr * 1.25)
            d.line([x0, cy - int(hr * 0.82), mid_x, mid_y, tip_x, tip_y], fill=(122, 72, 36), width=8, joint="curve")
            d.ellipse([tip_x - 12, tip_y - 12, tip_x + 12, tip_y + 12], fill=(238, 150, 60), outline=OUTLINE, width=4)
    elif kind == "scroll_wallet":
        # simple white turban + old leather wallet of scrolls (رجاء التابعي)
        d.pieslice([cx - int(hr * 1.08), cy - int(hr * 1.38), cx + int(hr * 1.08), cy + int(hr * 0.30)], 180, 360, fill=(252, 250, 244), outline=OUTLINE, width=5)
        d.rectangle([cx - int(hr * 1.08), cy - int(hr * 0.80), cx + int(hr * 1.08), cy - int(hr * 0.58)], fill=(252, 250, 244))
        d.line([cx - int(hr * 1.08), cy - int(hr * 0.58), cx + int(hr * 1.08), cy - int(hr * 0.58)], fill=(214, 206, 188), width=4)
        wy = cy + int(hr * 2.05)
        d.rounded_rectangle([cx - 44, wy, cx + 44, wy + 58], radius=12, fill=(140, 102, 62), outline=OUTLINE, width=5)
        d.line([cx - 44, wy + 18, cx + 44, wy + 18], fill=(96, 66, 40), width=5)
        for fx in (-0.45, 0.0, 0.45):
            x0 = cx + int(hr * fx * 0.8)
            d.rounded_rectangle([x0 - 9, wy - 20, x0 + 9, wy + 6], radius=6, fill=(250, 242, 214), outline=OUTLINE, width=3)
        d.ellipse([cx - 9, wy + 26, cx + 9, wy + 44], fill=(232, 192, 84), outline=OUTLINE, width=3)
    elif kind == "ramadan_lantern":
        # white prayer cap + green Ramadan lantern + date basket (أمين الشبل)
        d.pieslice([cx - int(hr * 1.02), cy - int(hr * 1.26), cx + int(hr * 1.02), cy + int(hr * 0.42)], 180, 360, fill=(250, 248, 240), outline=OUTLINE, width=5)
        d.rectangle([cx - int(hr * 1.02), cy - int(hr * 0.72), cx + int(hr * 1.02), cy - int(hr * 0.52)], fill=(250, 248, 240))
        d.line([cx - int(hr * 1.02), cy - int(hr * 0.52), cx + int(hr * 1.02), cy - int(hr * 0.52)], fill=OUTLINE, width=4)
        d.line([cx, cy - int(hr * 1.26), cx, cy - int(hr * 1.52)], fill=(196, 154, 52), width=5)
        d.ellipse([cx - 9, cy - int(hr * 1.62), cx + 9, cy - int(hr * 1.44)], fill=(44, 150, 96), outline=OUTLINE, width=3)
        lx, ly = cx - int(hr * 1.22), cy + int(hr * 2.30)
        d.line([lx, ly - 26, lx, ly], fill=(196, 154, 52), width=5)
        d.polygon([(lx - 24, ly), (lx + 24, ly), (lx + 14, ly + 16), (lx - 14, ly + 16)], fill=(44, 150, 96), outline=OUTLINE, width=4)
        d.rounded_rectangle([lx - 20, ly + 16, lx + 20, ly + 58], radius=8, fill=(250, 214, 90), outline=OUTLINE, width=4)
        d.polygon([(lx - 14, ly + 58), (lx + 14, ly + 58), (lx, ly + 78)], fill=(44, 150, 96), outline=OUTLINE, width=4)
        # strap with a small basket of dates over the opposite shoulder
        d.line([cx - int(hr * 0.95), cy + int(hr * 1.05), cx + int(hr * 0.95), cy + int(hr * 2.75)], fill=(150, 110, 60), width=7)
        bx2, by2 = cx + int(hr * 1.05), cy + int(hr * 2.75)
        d.polygon([(bx2 - 30, by2), (bx2 + 30, by2), (bx2 + 20, by2 + 30), (bx2 - 20, by2 + 30)], fill=(196, 166, 96), outline=OUTLINE, width=4)
        for fx in (-16, 0, 16):
            d.ellipse([bx2 + fx - 9, by2 - 12, bx2 + fx + 9, by2 + 6], fill=(150, 90, 50), outline=OUTLINE, width=3)
    elif kind == "tassel_cap":
        # white prayer cap (طاقية) with a small tassel (أمين الشبل)
        d.pieslice([cx - int(hr * 1.02), cy - int(hr * 1.28), cx + int(hr * 1.02), cy + int(hr * 0.42)], 180, 360, fill=(250, 248, 240), outline=OUTLINE, width=5)
        d.rectangle([cx - int(hr * 1.02), cy - int(hr * 0.72), cx + int(hr * 1.02), cy - int(hr * 0.52)], fill=(250, 248, 240))
        d.line([cx - int(hr * 1.02), cy - int(hr * 0.52), cx + int(hr * 1.02), cy - int(hr * 0.52)], fill=OUTLINE, width=4)
        d.line([cx, cy - int(hr * 1.28), cx, cy - int(hr * 1.62)], fill=(196, 154, 52), width=5)
        d.ellipse([cx - 9, cy - int(hr * 1.74), cx + 9, cy - int(hr * 1.56)], fill=(44, 150, 96), outline=OUTLINE, width=3)


def _hoopoe(d, cx, cy, hr, size):
    """هدّاي the hoopoe: orange crest, striped wings, long curved beak, message scroll."""
    W, H = size
    # legs
    for sx in (-1, 1):
        lx = cx + sx * int(hr * 0.45)
        d.line([lx, cy + int(hr * 2.30), lx, H - int(H * 0.06)], fill=(122, 72, 36), width=10)
        d.line([lx, H - int(H * 0.06), lx + sx * 26, H - int(H * 0.06)], fill=(122, 72, 36), width=8)
    # body (egg shape)
    d.ellipse([cx - int(hr * 1.15), cy - int(hr * 0.55), cx + int(hr * 1.15), cy + int(hr * 2.45)], fill=(244, 186, 120), outline=OUTLINE, width=6)
    # belly
    d.ellipse([cx - int(hr * 0.62), cy + int(hr * 0.55), cx + int(hr * 0.62), cy + int(hr * 2.20)], fill=(250, 240, 222))
    # striped wings
    for sx in (-1, 1):
        wx = cx + sx * int(hr * 1.05)
        d.ellipse([wx - int(hr * 0.55), cy + int(hr * 0.10), wx + int(hr * 0.55), cy + int(hr * 2.05)], fill=(250, 248, 240), outline=OUTLINE, width=5)
        for i in range(3):
            yy = cy + int(hr * (0.55 + i * 0.5))
            d.line([wx - int(hr * 0.48), yy, wx + int(hr * 0.48), yy + int(hr * 0.25)], fill=(30, 26, 24), width=12)
    # tail feathers
    for fx in (-0.45, 0.0, 0.45):
        tx = cx + int(hr * fx)
        d.polygon([(tx - int(hr * 0.20), cy + int(hr * 2.20)), (tx, cy + int(hr * 2.95)), (tx + int(hr * 0.20), cy + int(hr * 2.20))], fill=(244, 186, 120), outline=OUTLINE, width=4)
    # head
    d.ellipse([cx - hr, cy - hr, cx + hr, cy + hr], fill=(244, 186, 120), outline=OUTLINE, width=6)
    # crest (tall orange crown feathers)
    for fx in (-0.62, -0.32, 0.0, 0.32, 0.62):
        x0 = cx + int(hr * fx)
        d.polygon([(x0 - int(hr * 0.17), cy - int(hr * 0.72)), (x0, cy - int(hr * 1.52)), (x0 + int(hr * 0.17), cy - int(hr * 0.72))], fill=(238, 140, 44), outline=OUTLINE, width=4)
        d.ellipse([x0 - 8, cy - int(hr * 1.60), x0 + 8, cy - int(hr * 1.44)], fill=(30, 26, 24))
    # eyes (clever)
    for sx in (-1, 1):
        exx = cx + sx * int(hr * 0.44)
        d.ellipse([exx - int(hr * 0.16), cy - int(hr * 0.28), exx + int(hr * 0.16), cy + int(hr * 0.04)], fill=(255, 255, 255), outline=OUTLINE, width=4)
        d.ellipse([exx - int(hr * 0.08), cy - int(hr * 0.20), exx + int(hr * 0.08), cy - int(hr * 0.04)], fill=(30, 26, 24))
    # long curved beak
    bx, by = cx + int(hr * 0.18), cy + int(hr * 0.30)
    d.polygon([(bx - 14, by - 18), (bx + int(hr * 1.25), by + int(hr * 0.85)), (bx + int(hr * 0.05), by + 26)], fill=(238, 170, 60), outline=OUTLINE, width=5)
    # rolled message tied to one leg
    mx, my = cx - int(hr * 0.95), cy + int(hr * 2.85)
    d.rounded_rectangle([mx - 16, my, mx + 16, my + 64], radius=12, fill=(250, 242, 214), outline=OUTLINE, width=4)
    d.line([mx - 16, my + 32, mx + 16, my + 32], fill=(196, 154, 52), width=6)
    d.ellipse([mx - 8, my + 24, mx + 8, my + 40], fill=(196, 154, 52), outline=OUTLINE, width=3)


def _ant(d, cx, cy, hr, size):
    """ثريّا the ant: big wise head, listening antennae, golden paper coat, six legs."""
    W, H = size
    # six legs
    for sx in (-1, 1):
        for i in range(3):
            hip_x = cx + sx * int(hr * (0.55 + i * 0.28))
            hip_y = cy + int(hr * (1.55 + i * 0.42))
            knee_x = hip_x + sx * int(hr * 0.55)
            knee_y = hip_y + int(hr * 0.55)
            foot_y = H - int(H * 0.05)
            d.line([hip_x, hip_y, knee_x, knee_y, knee_x + sx * 10, foot_y], fill=(122, 72, 36), width=9, joint="curve")
    # abdomen (back segment) with golden paper coat
    d.ellipse([cx - int(hr * 0.95), cy + int(hr * 1.35), cx + int(hr * 0.95), cy + int(hr * 3.15)], fill=(196, 120, 58), outline=OUTLINE, width=6)
    d.polygon([(cx - int(hr * 0.80), cy + int(hr * 1.55)), (cx + int(hr * 0.80), cy + int(hr * 1.55)),
               (cx + int(hr * 0.55), cy + int(hr * 2.75)), (cx - int(hr * 0.55), cy + int(hr * 2.75))], fill=(232, 192, 84), outline=OUTLINE, width=4)
    d.line([cx, cy + int(hr * 1.55), cx, cy + int(hr * 2.75)], fill=(180, 140, 44), width=5)
    # thorax
    d.ellipse([cx - int(hr * 0.62), cy + int(hr * 0.75), cx + int(hr * 0.62), cy + int(hr * 1.70)], fill=(206, 132, 66), outline=OUTLINE, width=5)
    # big head
    d.ellipse([cx - hr, cy - hr, cx + hr, cy + hr], fill=(214, 140, 72), outline=OUTLINE, width=6)
    # wide intelligent eyes
    for sx in (-1, 1):
        exx = cx + sx * int(hr * 0.42)
        d.ellipse([exx - int(hr * 0.20), cy - int(hr * 0.34), exx + int(hr * 0.20), cy + int(hr * 0.06)], fill=(255, 255, 255), outline=OUTLINE, width=4)
        d.ellipse([exx - int(hr * 0.09), cy - int(hr * 0.26), exx + int(hr * 0.09), cy - int(hr * 0.02)], fill=(30, 26, 24))
        d.ellipse([exx - int(hr * 0.04), cy - int(hr * 0.18), exx + int(hr * 0.04), cy - int(hr * 0.10)], fill=(255, 255, 255))
    # small smile + cheek dots
    d.arc([cx - int(hr * 0.26), cy + int(hr * 0.28), cx + int(hr * 0.26), cy + int(hr * 0.62)], 15, 165, fill=OUTLINE, width=5)
    for sx in (-1, 1):
        d.ellipse([cx + sx * int(hr * 0.68) - 10, cy + int(hr * 0.22), cx + sx * int(hr * 0.68) + 10, cy + int(hr * 0.42)], fill=(238, 150, 100))
    # listening antennae
    for sx in (-1, 1):
        x0 = cx + sx * int(hr * 0.42)
        tip_x, tip_y = x0 + sx * int(hr * 0.62), cy - int(hr * 1.62)
        mid_x, mid_y = x0 + sx * int(hr * 0.34), cy - int(hr * 1.28)
        d.line([x0, cy - int(hr * 0.82), mid_x, mid_y, tip_x, tip_y], fill=(122, 72, 36), width=9, joint="curve")
        d.ellipse([tip_x - 13, tip_y - 13, tip_x + 13, tip_y + 13], fill=(238, 150, 60), outline=OUTLINE, width=4)


def _gold_narrator(d, cx, cy, hr):
    """Wise Narrator (الراوي الحكيم): glowing golden book + quill, no figure."""
    import math as _m
    # book floats at chest height so the face stays visible above it;
    # kept compact so it does not swallow the torso in scene composites
    cx0, cy0 = cx, cy + int(hr * 2.20)
    # soft glow halo
    for rr, al in ((int(hr * 1.05), 26), (int(hr * 0.85), 40)):
        d.ellipse([cx0 - rr, cy0 - rr, cx0 + rr, cy0 + rr], fill=(250, 214, 110, al))
    # swirling light particles
    for i in range(14):
        a = _m.radians(i * 25.7)
        rr = hr * (0.70 + 0.30 * ((i * 7) % 3) / 2)
        px = cx0 + int(rr * _m.cos(a))
        py = cy0 + int(rr * 0.72 * _m.sin(a))
        s = 5 + (i % 3) * 3
        d.ellipse([px - s, py - s, px + s, py + s], fill=(255, 230, 150, 235))
    # open ancient book (brown cover, cream pages, golden edges)
    bw, bh = int(hr * 1.00), int(hr * 0.60)
    d.rounded_rectangle([cx0 - bw - 10, cy0 - bh - 8, cx0 + bw + 10, cy0 + bh + 8], radius=18, fill=(122, 82, 42), outline=OUTLINE, width=6)
    d.polygon([(cx0, cy0 - bh), (cx0 - bw, cy0 - bh + 16), (cx0 - bw, cy0 + bh), (cx0, cy0 + bh + 14)], fill=(250, 242, 214), outline=OUTLINE, width=5)
    d.polygon([(cx0, cy0 - bh), (cx0 + bw, cy0 - bh + 16), (cx0 + bw, cy0 + bh), (cx0, cy0 + bh + 14)], fill=(250, 242, 214), outline=OUTLINE, width=5)
    for k in range(4):
        yy = cy0 - bh + 34 + k * 30
        d.line([cx0 - bw + 22, yy, cx0 - 26, yy + 10], fill=(196, 166, 96), width=5)
        d.line([cx0 + 26, yy + 10, cx0 + bw - 22, yy], fill=(196, 166, 96), width=5)
    d.line([(cx0, cy0 - bh), (cx0, cy0 + bh + 14)], fill=(200, 162, 60), width=7)
    # golden quill writing above the book
    qx, qy = cx0 + int(hr * 0.95), cy0 - int(hr * 0.95)
    d.polygon([(qx - 16, qy + 66), (qx + 52, qy - 64), (qx + 66, qy - 40), (qx + 6, qy + 52)], fill=(255, 228, 130), outline=OUTLINE, width=4)
    d.line([qx, qy + 58, qx + 54, qy - 44], fill=(180, 140, 44), width=5)
    d.ellipse([qx - 8, qy + 56, qx + 8, qy + 72], fill=(180, 140, 44))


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
    if headwear in ("shemagh", "rabbit_ears"):
        hair_style = "covered"  # cloth / ears replace the hair cap
    if headwear in ("ghutra_agal", "tassel_cap"):
        hair_style = "covered"  # ghutra / prayer cap replace the hair cap
    img = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    W, H = size
    cx = W // 2
    hr = int(H * 0.145)          # head radius (~29% of height diameter)
    cy = hr + int(H * 0.11)      # head centre (room above for headwear)
    # head tilt / gaze from pose: thinking looks down-side, sad drops the
    # head, talking faces the partner; walk/run keep the head forward
    _gaze = 0
    _mouth_open = False
    if pose in ("point_a", "point"):
        _gaze = 1
    elif pose in ("point_b",):
        _gaze = -1
    elif expression == "sad":
        cy += int(hr * 0.18)
        _gaze = -1
    elif expression == "thinking":
        cy += int(hr * 0.10)
        cx += int(hr * 0.12)
        _gaze = 1
    elif expression == "surprised":
        _gaze = 1
    if pose in ("talk_a", "talk_b"):
        _mouth_open = (pose == "talk_a")
        _gaze = 1
    neck_y = cy + hr + int(H * 0.045)
    hem_y = H - int(H * 0.035)

    # non-human cast members get their own full-body drawings
    if kind == "hoopoe":
        _hoopoe(d, cx, cy, hr, size)
        return img.transpose(Image.FLIP_LEFT_RIGHT) if flip else img
    if kind == "ant":
        _ant(d, cx, cy, hr, size)
        return img.transpose(Image.FLIP_LEFT_RIGHT) if flip else img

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
    elif headwear == "shemagh":
        d.ellipse([cx - hr, cy - hr, cx + hr, cy + hr], fill=skin_rgb, outline=OUTLINE, width=5)
        _headwear(d, cx, cy, hr, "shemagh")
    elif headwear == "ghutra_agal":
        d.ellipse([cx - hr, cy - hr, cx + hr, cy + hr], fill=skin_rgb, outline=OUTLINE, width=5)
        _headwear(d, cx, cy, hr, "ghutra_agal")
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
        _face(d, cx, cy, hr, expression, beard, beard_rgb, gaze=_gaze, mouth_open=_mouth_open)
        # headwear above hair
        if headwear == "gold_narrator":
            _gold_narrator(d, cx, cy, hr)
        elif headwear == "glasses":
            eye_y = cy - int(hr * 0.08)
            ex = int(hr * 0.44)
            for sx in (-1, 1):
                d.ellipse([cx + sx * ex - int(hr * 0.36), eye_y - int(hr * 0.34), cx + sx * ex + int(hr * 0.36), eye_y + int(hr * 0.36)], outline=OUTLINE, width=5)
            d.line([cx - ex + int(hr * 0.36), eye_y, cx + ex - int(hr * 0.36), eye_y], fill=OUTLINE, width=5)
        elif headwear:
            _headwear(d, cx, cy, hr, headwear)

    # signature accessories drawn over the finished figure (cane, tray, lantern…)
    if headwear in ("cane", "ponytail", "zamzam_tray", "quran_necklace", "white_cane",
                    "photo_frame", "scroll_wallet", "ramadan_lantern", "tassel_cap"):
        _headwear(d, cx, cy, hr, headwear)
    elif headwear == "sunglasses":
        _headwear(d, cx, cy, hr, "sunglasses")
    elif headwear == "ant_antennae":
        _headwear(d, cx, cy, hr, "ant_antennae")
    elif headwear == "hoopoe_crest":
        _headwear(d, cx, cy, hr, "hoopoe_crest")

    if flip:
        img = img.transpose(Image.FLIP_LEFT_RIGHT)
    return img


BASE_CHARACTERS = {
    "man":   dict(kind="man",   outfit="casual_jeans",   hair_style="short", hair_color="black", skin="medium", expression="neutral", headwear=None, beard=False),
    "woman": dict(kind="woman", outfit="dress_blue",     hair_style="long",  hair_color="brown", skin="light",  expression="neutral", headwear=None, beard=False),
    "boy":   dict(kind="boy",   outfit="sport_blue",     hair_style="short", hair_color="black", skin="medium", expression="happy",   headwear="cap",  beard=False),
    "girl":  dict(kind="girl",  outfit="sport_pink",     hair_style="long",  hair_color="brown", skin="light",  expression="happy",   headwear=None,   beard=False),
    # "حبيت أقولك" cast bases — signature looks from the character sheets
    "haj_ibrahim":  dict(kind="man",   outfit="ihram_white",    hair_style="short", hair_color="white", skin="tan",    expression="happy",   headwear="cane",     beard=True,  beard_color="white"),
    "umm_khalid":   dict(kind="woman", outfit="abaya_white_trim", hair_style="covered", hair_color="grey", skin="light", expression="happy",  headwear="hijab",    beard=False),
    "youssef":      dict(kind="man",   outfit="galabeya_white", hair_style="short", hair_color="black", skin="tan",    expression="neutral", headwear=None,       beard=True,  beard_color="black"),
    "abed":         dict(kind="man",   outfit="uniform_grey",   hair_style="short", hair_color="black", skin="brown",  expression="happy",   headwear="cap",      beard=False),
    "sara":         dict(kind="girl",  outfit="dress_sky",      hair_style="long",  hair_color="black", skin="tan",    expression="happy",   headwear="ponytail", beard=False),
    "salem":        dict(kind="girl",  outfit="casual_green",   hair_style="covered", hair_color="white", skin="light", expression="happy",  headwear="rabbit_ears", beard=False),
    "noura":        dict(kind="woman", outfit="abaya_fuchsia",  hair_style="long",  hair_color="white", skin="light", expression="happy",  headwear="round_glasses", beard=False),
    "jaafar":       dict(kind="man",   outfit="thobe_gold",     hair_style="short", hair_color="black", skin="light",  expression="proud",   headwear="shemagh",  beard=False),
    "zulaim":       dict(kind="man",   outfit="suit_black",     hair_style="short", hair_color="black", skin="tan",    expression="angry",   headwear="mustache", beard=True,  beard_color="black"),
    # Spiritual channel world (عالم القناة الرسوحاني) — Haram-bound cast
    "nawwaf":       dict(kind="man",   outfit="muezzin_white",  hair_style="covered", hair_color="white", skin="brown",  expression="proud",   headwear="ghutra_agal", beard=True,  beard_color="white"),
    "majed":        dict(kind="man",   outfit="zamzam_white",   hair_style="short", hair_color="black", skin="tan",    expression="happy",   headwear="zamzam_tray", beard=False),
    "rima":         dict(kind="girl",  outfit="galabeya_pink",  hair_style="covered", hair_color="brown", skin="light", expression="happy",   headwear="quran_necklace", beard=False),
    "abu_rami":     dict(kind="man",   outfit="pilgrim_white",  hair_style="short", hair_color="black", skin="brown",  expression="proud",   headwear="sunglasses", beard=False),
    "ghassan":      dict(kind="man",   outfit="ghassan_shirt",  hair_style="short", hair_color="black", skin="tan",    expression="sad",     headwear=None,          beard=True,  beard_color="black"),
    "salwa":        dict(kind="woman", outfit="abaya_sky",      hair_style="covered", hair_color="white", skin="light", expression="happy",   headwear="photo_frame", beard=False),
    "hadday":       dict(kind="hoopoe", outfit="casual_green",  hair_style="covered", hair_color="red",   skin="light", expression="happy",   headwear="hoopoe_crest", beard=False),
    "thurayya":     dict(kind="ant",    outfit="casual_mustard", hair_style="covered", hair_color="red",  skin="tan",   expression="happy",   headwear="ant_antennae", beard=False),
    "rajaa":        dict(kind="man",   outfit="linen_beige",    hair_style="short", hair_color="black", skin="tan",    expression="neutral", headwear="scroll_wallet", beard=True, beard_color="black"),
    "amin":         dict(kind="boy",   outfit="thobe_ramadan",  hair_style="short", hair_color="black", skin="tan",    expression="happy",   headwear="ramadan_lantern", beard=False),
}

ROLE_COSTUMES = {
    "judge":   dict(outfit="robe_green",    headwear="turban", beard=True,  hair_color="grey",  beard_color="grey", expression="proud"),
    "king":    dict(outfit="royal_purple",  headwear="crown",  beard=True,  expression="proud"),
    "vizier":  dict(outfit="galabeya_teal", headwear="turban", expression="thinking"),
    "guard":   dict(outfit="suit_navy",     headwear="cap",    expression="neutral"),
    "elder":   dict(outfit="galabeya_white", beard=True, hair_color="white", expression="happy"),
    "doctor":  dict(outfit="doctor_white",  expression="happy"),
    "teacher": dict(outfit="teacher_red",   expression="happy", headwear="glasses"),
    "farmer":  dict(outfit="farmer_brown",  headwear="hat", expression="neutral"),
    "student": dict(outfit="uniform_school", expression="happy"),
    "mother":  dict(outfit="abaya_plum",    headwear="hijab", expression="happy"),
    # "حبيت أقولك" cast roles — selecting the role reproduces the signature look
    "haj_ibrahim": dict(outfit="ihram_white", headwear="cane", beard=True, beard_color="white", hair_color="white", skin="tan", expression="happy"),
    "umm_khalid":  dict(outfit="abaya_white_trim", headwear="hijab", skin="light", expression="happy"),
    "youssef":     dict(outfit="galabeya_white", beard=True, beard_color="black", skin="tan", expression="neutral"),
    "abed":        dict(outfit="uniform_grey", headwear="cap", skin="brown", expression="happy"),
    "sara":        dict(outfit="dress_sky", headwear="ponytail", skin="tan", expression="happy"),
    "salem":       dict(outfit="casual_green", headwear="rabbit_ears", hair_color="white", skin="light", expression="happy"),
    "noura":       dict(outfit="abaya_fuchsia", headwear="round_glasses", hair_style="long", hair_color="white", skin="light", expression="happy"),
    "narrator":    dict(outfit="robe_blue", headwear="gold_narrator", expression="neutral"),
    "jaafar":      dict(outfit="thobe_gold", headwear="shemagh", skin="light", expression="proud"),
    "zulaim":      dict(outfit="suit_black", headwear="mustache", beard=True, beard_color="black", skin="tan", expression="angry"),
    # Spiritual channel world roles — selecting the role reproduces the signature look
    "nawwaf":    dict(outfit="muezzin_white", headwear="ghutra_agal", beard=True, beard_color="white", hair_color="white", skin="brown", expression="proud"),
    "majed":     dict(outfit="zamzam_white", headwear="zamzam_tray", skin="tan", expression="happy"),
    "rima":      dict(outfit="galabeya_pink", headwear="quran_necklace", skin="light", expression="happy"),
    "abu_rami":  dict(outfit="pilgrim_white", headwear="sunglasses", skin="brown", expression="proud"),
    "ghassan":   dict(outfit="ghassan_shirt", beard=True, beard_color="black", skin="tan", expression="sad"),
    "salwa":     dict(outfit="abaya_sky", headwear="photo_frame", skin="light", expression="happy"),
    "hadday":    dict(outfit="casual_green", headwear="hoopoe_crest", expression="happy"),
    "thurayya":  dict(outfit="casual_mustard", headwear="ant_antennae", expression="happy"),
    "rajaa":     dict(outfit="linen_beige", headwear="scroll_wallet", beard=True, beard_color="black", skin="tan", expression="neutral"),
    "amin":      dict(outfit="thobe_ramadan", headwear="ramadan_lantern", skin="tan", expression="happy"),
}

skin_global = SKIN_TONES["medium"]
