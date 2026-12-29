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


def _raqm_available():
    try:
        from PIL import features
        return bool(features.check("raqm"))
    except Exception:
        return False


RAQM = _raqm_available()


def shape_arabic(text):
    """Shape Arabic for display: with Raqm/HarfBuzz Pillow does shaping and
    bidi itself (letters stay connected, correct RTL order). Without Raqm,
    fall back to arabic_reshaper + python-bidi when available (Termux)."""
    if RAQM or not text:
        return text
    try:
        import arabic_reshaper  # type: ignore
        from bidi.algorithm import get_display  # type: ignore
        return get_display(arabic_reshaper.reshape(text))
    except Exception:
        return text


def wrap(draw, text, fnt, max_w):
    text = shape_arabic(text)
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


def draw_text_block(draw, text, cx, y, size, fill=(255, 255, 255), stroke=6, max_w=W - 90, line_h=1.35):
    fnt = font(size)
    lines = wrap(draw, text, fnt, max_w)
    total_h = len(lines) * size * line_h
    yy = y - total_h / 2
    for ln in lines:
        w = draw.textlength(ln, font=fnt)
        # direction="rtl" with Raqm keeps shaping correct; without Raqm the
        # text is already reshaped/reordered by shape_arabic()
        kw = {"direction": "rtl", "language": "ar"} if RAQM else {}
        draw.text((cx - w / 2, yy), ln, font=fnt, fill=fill, stroke_width=stroke, stroke_fill=(20, 16, 14), **kw)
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


# ---------------------------------------------------------------- animated
def _char_config_for(cfg, cast_by_id):
    """Merge a scene character entry with its cast definition (ref_id)."""
    base_cfg = dict(BASE_CHARACTERS.get(cfg.get("base", "man"), BASE_CHARACTERS["man"]))
    member = cast_by_id.get(cfg.get("ref_id") or "") or {}
    for src in (member, cfg):
        role = src.get("role")
        if role and role in ROLE_COSTUMES:
            base_cfg.update(ROLE_COSTUMES[role])
        for k in ("outfit", "hair_style", "hair_color", "skin", "headwear", "beard", "beard_color"):
            if src.get(k) not in (None, ""):
                base_cfg[k] = src[k]
    if cfg.get("expression"):
        base_cfg["expression"] = cfg["expression"]
    kind = base_cfg.pop("kind", cfg.get("base") or member.get("base", "man"))
    return kind, base_cfg


def build_sprite_set(scene, cast_by_id):
    """Pre-render every pose sprite each actor needs in this scene.
    Returns {ref_id: {pose: image}} plus the actor order list."""
    from characters import POSES as CHAR_POSES
    sprites = {}
    order = []
    poses_needed = set(CHAR_POSES) | {"stand", "walk", "run", "sit", "point", "wave", "reach", "hold",
                                      "wave_a", "wave_b", "point_a", "point_b", "draw_a", "draw_b",
                                      "walk_a", "walk_b", "run_a", "run_b", "talk_a", "talk_b"}
    for i, cfg in enumerate(scene.get("characters") or []):
        ref = cfg.get("ref_id") or f"a{i}"
        order.append(ref)
        kind, base_cfg = _char_config_for(cfg, cast_by_id)
        flip = bool(cfg.get("flip"))
        per_pose = {}
        for pose in poses_needed:
            kw = dict(base_cfg)
            # draw_character accepts any pose string (wave_a/wave_b etc. are
            # handled inside characters._body); never collapse to "stand".
            kw["pose"] = pose
            try:
                per_pose[pose] = draw_character(kind=kind, size=(420, 760), flip=flip, **kw)
            except Exception:
                continue
        sprites[ref] = per_pose
    return sprites, order


def _frame_diff(a, b):
    """Mean absolute pixel difference between two RGB frames (0..255)."""
    import numpy as _np  # local: numpy is optional in the legacy path
    aa = _np.asarray(a.resize((180, 320)), dtype=_np.int16)
    bb = _np.asarray(b.resize((180, 320)), dtype=_np.int16)
    return float(abs(aa - bb).mean())


def _draw_caption(img, text):
    if not text:
        return img
    d = ImageDraw.Draw(img)
    # soft dark band behind the caption for legibility
    d.rectangle([0, H - 210, W, H], fill=(0, 0, 0))
    band = Image.new("RGBA", (W, 210), (0, 0, 0, 0))
    bd = ImageDraw.Draw(band)
    bd.rectangle([0, 0, W, 210], fill=(18, 14, 26, 190))
    img.paste(band, (0, H - 210), band)
    d = ImageDraw.Draw(img)
    draw_text_block(d, text, W // 2, H - 105, 46, max_w=W - 72)
    return img


def render_scene_animated(scene, cast_by_id, palette_pair, first_idx, frames_dir, qa_report):
    """Render a scene as a sequence of moving shots. Returns next frame
    index. Appends QA evidence to qa_report (motion scores + frame diffs)
    so the caller can reject a scene that stayed frozen."""
    from stage import Shot, render_shot_frame, shot_motion_score
    shots_data = scene.get("shots") or []
    sprites, _order = build_sprite_set(scene, cast_by_id)
    idx = first_idx
    scene_text = scene.get("text", "")
    prev_last = None  # last rendered frame (for dissolve blending)
    for sh_i, shd in enumerate(shots_data):
        shot = Shot.from_dict(shd)
        trans = getattr(shot, "transition", "cut") or "cut"
        # per-actor expression override from the track
        local_sprites = {}
        for ref, per_pose in sprites.items():
            track = next((a for a in shot.actors if a.get("ref_id") == ref), None)
            expr = (track or {}).get("expression") if track else None
            if expr:
                cfg = next((c for c in scene.get("characters") or [] if (c.get("ref_id") or "") == ref), {})
                kind, base_cfg = _char_config_for(cfg, cast_by_id)
                base_cfg["expression"] = expr
                per_pose = {}
                for pose in ("stand", "walk", "run", "sit", "point", "wave", "hold", "reach",
                             "wave_a", "wave_b", "point_a", "point_b", "draw_a", "draw_b",
                             "walk_a", "walk_b", "run_a", "run_b", "talk_a", "talk_b"):
                    kw = dict(base_cfg)
                    kw["pose"] = pose
                    try:
                        per_pose[pose] = draw_character(kind=kind, size=(420, 760), flip=bool(cfg.get("flip")), **kw)
                    except Exception:
                        continue
            local_sprites[ref] = per_pose
        n = max(1, int(round(shot.duration * FPS)))
        # QA samples at 4 phases of the shot so a two-phase gesture can
        # never alias to identical frames at both sampled instants.
        samples = {}
        sample_idx = {0, n // 4, n // 2, (3 * n) // 4}
        # transition length in frames (dissolve/fade_in only; cut = none)
        trans_frames = 0
        if trans == "dissolve" and prev_last is not None:
            trans_frames = min(n, max(4, int(0.45 * FPS)))
        elif trans == "fade_in":
            trans_frames = min(n, max(4, int(0.5 * FPS)))
        for f in range(n):
            t = f / max(1, n - 1) if n > 1 else 0.0
            frame = render_shot_frame(shot, t, W, H, local_sprites, palette_pair)
            frame = _draw_caption(frame, scene_text)
            if trans_frames and f < trans_frames:
                a = (f + 1) / (trans_frames + 1)
                if trans == "fade_in":
                    black = Image.new("RGB", frame.size, (0, 0, 0))
                    frame = Image.blend(black, frame, a)
                elif prev_last is not None:
                    frame = Image.blend(prev_last, frame, a)
            if f in sample_idx:
                samples[f] = frame.copy()
            frame.save(frames_dir / f"f{idx:06d}.png")
            prev_last = frame.copy()
            idx += 1
        try:
            keys = sorted(samples)
            diff = 0.0
            for a_i in range(len(keys)):
                for b_i in range(a_i + 1, len(keys)):
                    diff = max(diff, _frame_diff(samples[keys[a_i]], samples[keys[b_i]]))
        except Exception:
            diff = 0.0
        qa_report.append({
            "shot": sh_i, "env": shot.env, "framing": shot.shot,
            "duration_sec": round(shot.duration, 2),
            "motion_score": round(shot_motion_score(shot), 3),
            "frame_diff": round(diff, 3),
            "actors": [a.get("ref_id") for a in shot.actors],
            "actions": [a.get("action") for a in shot.actors],
            "transition": trans,
        })
    return idx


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
    ap.add_argument("--legacy", action="store_true",
                    help="use the old static-frame renderer (one image repeated per scene)")
    ap.add_argument("--qa", default="", help="write a JSON QA report to this path")
    ap.add_argument("--min-motion", type=float, default=0.0,
                    help="reject shots whose frame-diff is below this (0 = report only)")
    a = ap.parse_args()

    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        sys.exit("ffmpeg/ffprobe not found on PATH")
    story = json.loads(Path(a.story).read_text(encoding="utf-8"))
    # Auto-upgrade legacy stories (no shots/env) with the same director the
    # analyzer uses, so old saved files render cinematically too. --legacy
    # keeps the old static path untouched.
    if not a.legacy:
        try:
            from director import direct_story
            direct_story(story)
        except Exception:
            pass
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
    cast_by_id = {}
    for m in story.get("characters") or []:
        if m.get("id"):
            cast_by_id[m["id"]] = m
    qa_report = []
    for si, sc in enumerate(scenes):
        top = tuple(palette[si % len(palette)][0])
        bot = tuple(palette[si % len(palette)][1]) if len(palette[si % len(palette)]) > 1 else tuple(palette[si % len(palette)][0])
        shots = sc.get("shots") or []
        if shots and not a.legacy:
            # animated path: rescale shot durations to the scene's audio
            # duration so narration and motion stay in sync
            target = durations[si]
            shot_total = sum(float(s.get("duration_sec") or 0) for s in shots) or target
            for s in shots:
                s["duration_sec"] = round(float(s.get("duration_sec") or 0) * target / shot_total, 2)
            idx = render_scene_animated(sc, cast_by_id, (top, bot), idx, frames, qa_report)
        else:
            n = int(durations[si] * FPS)
            # Legacy fast path: render the static scene frame once, duplicate.
            fr = scene_frame(sc, top, bot, progress=0.5)
            first = frames / f"f{idx:06d}.png"
            fr.save(first)
            idx += 1
            for _ in range(n - 1):
                shutil.copyfile(first, frames / f"f{idx:06d}.png")
                idx += 1
            qa_report.append({"shot": 0, "env": sc.get("env", "generic"), "framing": "legacy-static",
                              "duration_sec": round(durations[si], 2), "motion_score": 0.0,
                              "frame_diff": 0.0, "actors": [c.get("ref_id") for c in sc.get("characters") or []],
                              "actions": ["legacy-static"]})
    total_frames = idx

    # ---- QA gate: a moving shot must actually move ---------------------
    frozen = [q for q in qa_report
              if q.get("framing") != "legacy-static" and q.get("motion_score", 0) > 0.05
              and q.get("frame_diff", 0) < 0.35]
    if a.qa:
        Path(a.qa).write_text(json.dumps({
            "shots": qa_report,
            "frozen_shots": frozen,
            "engine": "legacy" if a.legacy else "cinematic",
        }, ensure_ascii=False, indent=2), encoding="utf-8")
    if frozen and a.min_motion > 0:
        print(json.dumps({"ok": False, "error": "frozen shots detected",
                          "frozen": frozen}, ensure_ascii=False))
        sys.exit(3)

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
                      "audio": ("tts" if scene_audio else ("file" if a.audio else "silent")),
                      "engine": "legacy" if a.legacy else "cinematic",
                      "frozen_shots": len(frozen)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
