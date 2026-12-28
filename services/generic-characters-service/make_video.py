#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Generic Characters Service — standalone short-video maker.

Reads a simple JSON story (scenes with characters, expressions, poses and
Arabic on-screen text + narration lines) and renders a vertical MP4 with:
  * flat generic characters drawn by characters.py (original, reusable)
  * big bold title card, per-scene Arabic captions
  * narration audio if provided (or a silent track placeholder is NOT used:
    the tool refuses to fake audio — supply --audio or --tts)

Audio options:
  --audio FILE     finished narration track; scenes are timed proportionally
                   to their text length if no per-scene durations are given.
  --tts            use Edge-TTS (pip install edge-tts) with --voice.
  (if neither is given, the video is rendered silent and labelled as such)

Independence: this file only uses ffmpeg/ffprobe + Pillow. It does not
import, call, or modify anything from the main Videoai project.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from characters import BASE_CHARACTERS, ROLE_COSTUMES, draw_character  # noqa: E402
from PIL import Image, ImageDraw, ImageFilter, ImageFont  # noqa: E402

W, H, FPS = 720, 1280, 30


def find_arabic_font(bold=True):
    cands = [
        str(HERE / "fonts" / "NotoSansArabic-Bold.ttf"),          # bundled fallback (Termux/cloud)
        "/data/data/com.termux/files/usr/share/fonts/NotoSansArabic-Bold.ttf",
        "/data/data/com.termux/files/usr/share/fonts/NotoKufiArabic-Bold.ttf",
        "/usr/share/fonts/truetype/noto/NotoKufiArabic-Bold.ttf",
        "/usr/share/fonts/truetype/noto/NotoKufiArabic-Black.ttf",
        "/usr/share/fonts/truetype/noto/NotoSansArabic-Bold.ttf",
        "/usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf",
        "/usr/share/fonts/opentype/fonts-hosny-amiri/Amiri-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ]
    for c in cands:
        if os.path.exists(c):
            return c
    return None


FONT_PATH = find_arabic_font()


def font(size):
    if FONT_PATH:
        return ImageFont.truetype(FONT_PATH, size)
    return ImageFont.load_default()


def wrap(draw, text, fnt, max_w):
    words, lines, cur = text.split(), [], ""
    for w in words:
        trial = (cur + " " + w).strip()
        if draw.textlength(trial, font=fnt) <= max_w or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def draw_text_block(draw, text, cx, y, size, fill=(255, 255, 255), stroke=6, max_w=W - 90, line_h=1.25):
    fnt = font(size)
    lines = wrap(draw, text, fnt, max_w)
    total_h = len(lines) * size * line_h
    yy = y - total_h / 2
    for ln in lines:
        w = draw.textlength(ln, font=fnt)
        draw.text((cx - w / 2, yy), ln, font=fnt, fill=fill, stroke_width=stroke, stroke_fill=(20, 16, 14))
        yy += size * line_h
    return total_h


def gradient_bg(top, bottom):
    img = Image.new("RGB", (W, H), top)
    d = ImageDraw.Draw(img)
    for y in range(H):
        t = y / H
        c = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3))
        d.line([(0, y), (W, y)], fill=c)
    return img


def build_character(cfg):
    base = dict(BASE_CHARACTERS.get(cfg.get("base", "man"), BASE_CHARACTERS["man"]))
    role = cfg.get("role")
    if role and role in ROLE_COSTUMES:
        base.update(ROLE_COSTUMES[role])
    for k in ("outfit", "hair_style", "hair_color", "skin", "expression", "headwear", "beard", "beard_color", "pose"):
        if k in cfg:
            base[k] = cfg[k]
    kind = base.pop("kind", cfg.get("base", "man"))
    return draw_character(kind=kind, size=(420, 760), flip=bool(cfg.get("flip")), **base)


def scene_frame(scene, bg_top, bg_bottom, progress=1.0):
    img = gradient_bg(bg_top, bg_bottom)
    d = ImageDraw.Draw(img)
    # ground
    d.rectangle([0, H - 210, W, H], fill=(0, 0, 0))
    ground = Image.new("RGBA", (W, 210), (0, 0, 0, 0))
    gd = ImageDraw.Draw(ground)
    gd.rectangle([0, 0, W, 210], fill=(30, 24, 22, 255))
    img.paste(ground, (0, H - 210), ground)
    d = ImageDraw.Draw(img)
    chars = scene.get("characters", [])
    n = len(chars) or 1
    for i, cfg in enumerate(chars):
        ch = build_character(cfg)
        ch = ch.resize((int(420 * 0.92), int(760 * 0.92)))
        x = int(W * (i + 1) / (n + 1) - ch.width / 2)
        bob = int(6 * abs(progress - 0.5) * (1 if i % 2 == 0 else -1))
        y = H - 210 - ch.height + 26 + bob
        img.paste(ch, (x, y), ch)
    d = ImageDraw.Draw(img)
    # caption (narration line) lower third
    text = scene.get("text", "")
    if text:
        draw_text_block(d, text, W // 2, H - 330, 44, max_w=W - 80)
    return img


def title_frame(title, subtitle=""):
    img = gradient_bg((26, 22, 48), (70, 44, 90))
    d = ImageDraw.Draw(img)
    draw_text_block(d, title, W // 2, H // 2 - 60, 84, fill=(255, 214, 90), stroke=8, max_w=W - 80)
    if subtitle:
        draw_text_block(d, subtitle, W // 2, H // 2 + 130, 42, max_w=W - 100)
    return img


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"command failed: {' '.join(cmd[:3])}...\n{r.stderr[-1500:]}")
    return r


def probe_duration(path):
    r = run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)])
    return float(r.stdout.strip())


def make_tts(scenes, voice, out_dir):
    import asyncio  # noqa
    try:
        import edge_tts  # noqa
    except ImportError:
        raise RuntimeError("edge-tts not installed: pip install edge-tts (or pass --audio)")
    clips = []
    for i, sc in enumerate(scenes):
        txt = (sc.get("narration") or sc.get("text") or "").strip()
        if not txt:
            continue
        p = Path(out_dir) / f"tts_{i:02d}.mp3"

        async def _gen(t=txt, o=str(p), v=voice):
            await edge_tts.Communicate(t, v).save(o)

        asyncio.run(_gen())
        clips.append((i, p))
    return clips


def main():
    ap = argparse.ArgumentParser(description="Generic-characters standalone short maker")
    ap.add_argument("--story", required=True, help="story JSON file")
    ap.add_argument("--out", default="output.mp4")
    ap.add_argument("--audio", help="finished narration audio (wav/mp3)")
    ap.add_argument("--tts", action="store_true", help="synthesize narration with Edge-TTS")
    ap.add_argument("--voice", default="ar-EG-SalmaNeural")
    ap.add_argument("--seconds-per-scene", type=float, default=0,
                    help="fixed seconds per scene (0 = auto from audio/text)")
    a = ap.parse_args()

    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        sys.exit("ffmpeg/ffprobe not found on PATH")
    story = json.loads(Path(a.story).read_text(encoding="utf-8"))
    scenes = story["scenes"]
    title = story.get("title", "قصة جديدة")
    subtitle = story.get("subtitle", "")
    tmp = Path(tempfile.mkdtemp(prefix="gcs_"))
    frames = tmp / "frames"
    frames.mkdir()

    # ---- timing -------------------------------------------------------
    scene_audio = {}  # index -> file
    total_audio_dur = None
    if a.tts:
        clips = make_tts(scenes, a.voice, tmp)
        for i, p in clips:
            scene_audio[i] = p
    if a.audio:
        total_audio_dur = probe_duration(a.audio)

    durations = []
    for i, sc in enumerate(scenes):
        if a.seconds_per_scene > 0:
            durations.append(a.seconds_per_scene)
        elif i in scene_audio:
            durations.append(probe_duration(scene_audio[i]) + 0.35)
        elif total_audio_dur:
            weights = [max(1, len((s.get("narration") or s.get("text") or ""))) for s in scenes]
            durations.append(total_audio_dur * weights[i] / sum(weights))
        else:
            durations.append(max(2.2, len(sc.get("text", "")) / 13.0))

    # ---- render frames -------------------------------------------------
    idx = 0
    # title card 1.6s
    img = title_frame(title, subtitle)
    img.save(frames / f"f{idx:06d}.png")
    first_title = frames / f"f{idx:06d}.png"
    idx += 1
    for _ in range(int(1.6 * FPS) - 1):
        shutil.copyfile(first_title, frames / f"f{idx:06d}.png")
        idx += 1
    palette = story.get("palette", [[36, 30, 62], [96, 58, 96]])
    for si, sc in enumerate(scenes):
        top = tuple(palette[si % len(palette)][0])
        bot = tuple(palette[si % len(palette)][1]) if len(palette[si % len(palette)]) > 1 else tuple(palette[si % len(palette)][0])
        n = int(durations[si] * FPS)
        # Fast path: render the static scene frame once, duplicate the PNG.
        fr = scene_frame(sc, top, bot, progress=0.5)
        first = frames / f"f{idx:06d}.png"
        fr.save(first)
        idx += 1
        for _ in range(n - 1):
            shutil.copyfile(first, frames / f"f{idx:06d}.png")
            idx += 1
    total_frames = idx

    # ---- audio track ----------------------------------------------------
    audio_file = None
    if scene_audio:
        parts = []
        for i, sc in enumerate(scenes):
            if i in scene_audio:
                parts.append(scene_audio[i])
            else:
                dur = durations[i]
                silence = tmp / f"sil_{i}.mp3"
                run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
                     "-t", str(dur), str(silence)])
                parts.append(silence)
        concat_list = tmp / "concat.txt"
        concat_list.write_text("".join(f"file '{p.resolve()}'\n" for p in parts))
        mixed = tmp / "voice.mp3"
        run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(concat_list),
             "-c:a", "libmp3lame", "-q:a", "4", str(mixed)])
        audio_file = mixed
    elif a.audio:
        audio_file = Path(a.audio)

    # ---- encode ----------------------------------------------------------
    cmd = ["ffmpeg", "-y", "-framerate", str(FPS), "-i", str(frames / "f%06d.png")]
    if audio_file:
        cmd += ["-i", str(audio_file)]
    video_dur = total_frames / FPS
    cmd += ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-preset", "veryfast"]
    if audio_file:
        cmd += ["-c:a", "aac", "-b:a", "160k", "-shortest"]
    cmd += ["-movflags", "+faststart", str(a.out)]
    run(cmd)
    dur = probe_duration(a.out)
    print(json.dumps({"ok": True, "output": str(a.out), "duration_sec": round(dur, 2),
                      "frames": total_frames, "scenes": len(scenes),
                      "audio": ("tts" if scene_audio else ("file" if a.audio else "silent"))}, ensure_ascii=False))


if __name__ == "__main__":
    main()
