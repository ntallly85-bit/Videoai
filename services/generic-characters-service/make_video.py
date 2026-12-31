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
import hashlib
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


def _sprite_cache_key(kind, base_cfg, pose, flip):
    items = tuple(sorted((k, str(v)) for k, v in base_cfg.items()))
    return (kind, items, pose, bool(flip))


def _get_actor_poses(cfg, cast_by_id, expr_override=None, sprite_cache=None):
    """Return {pose: PIL image} for one actor, reusing sprites from sprite_cache."""
    from characters import POSES as CHAR_POSES
    kind, base_cfg = _char_config_for(cfg, cast_by_id)
    if expr_override:
        base_cfg["expression"] = expr_override
    flip = bool(cfg.get("flip"))
    poses_needed = set(CHAR_POSES) | {
        "stand", "walk", "run", "sit", "point", "wave", "reach", "hold",
        "wave_a", "wave_b", "point_a", "point_b", "draw_a", "draw_b",
        "walk_a", "walk_b", "run_a", "run_b", "talk_a", "talk_b",
    }
    cache = sprite_cache if sprite_cache is not None else {}
    per_pose = {}
    for pose in poses_needed:
        ckey = _sprite_cache_key(kind, base_cfg, pose, flip)
        img = cache.get(ckey)
        if img is None:
            kw = dict(base_cfg)
            kw["pose"] = pose
            try:
                img = draw_character(kind=kind, size=(420, 760), flip=flip, **kw)
            except Exception:
                continue
            cache[ckey] = img
        per_pose[pose] = img
    return per_pose


def build_sprite_set(scene, cast_by_id, sprite_cache=None):
    """Pre-render every pose sprite each actor needs in this scene.
    Returns {ref_id: {pose: image}} plus the actor order list."""
    sprites = {}
    order = []
    for i, cfg in enumerate(scene.get("characters") or []):
        ref = cfg.get("ref_id") or f"a{i}"
        order.append(ref)
        sprites[ref] = _get_actor_poses(cfg, cast_by_id, sprite_cache=sprite_cache)
    return sprites, order


def _frame_diff(a, b):
    """Mean absolute pixel difference between two RGB frames (0..255).
    Uses Pillow's ImageChops/ImageStat so QA works even without numpy (Termux)."""
    from PIL import ImageChops, ImageStat
    aa = a.convert("RGB").resize((180, 320))
    bb = b.convert("RGB").resize((180, 320))
    diff = ImageChops.difference(aa, bb)
    means = ImageStat.Stat(diff).mean
    return float(sum(means) / max(1, len(means)))


_CAPTION_BAND_CACHE = {}


def _get_caption_band(w, h=210, alpha=185):
    key = (int(w), int(h), int(alpha))
    band = _CAPTION_BAND_CACHE.get(key)
    if band is None:
        band = Image.new("RGBA", (int(w), int(h)), (18, 14, 26, int(alpha)))
        _CAPTION_BAND_CACHE[key] = band
    return band


def _draw_caption(img, text):
    if not text:
        return img
    # Composite a real semi-transparent band so the environment shows through
    # (no opaque black rectangle beneath it).
    band = _get_caption_band(W, 210, 185)
    base = img.convert("RGBA")
    base.alpha_composite(band, (0, H - 210))
    img = base.convert("RGB")
    d = ImageDraw.Draw(img)
    draw_text_block(d, text, W // 2, H - 105, 44, max_w=W - 72)
    return img


def render_scene_animated(scene, cast_by_id, palette_pair, first_idx, frames_dir, qa_report,
                          frame_sink=None, sprite_cache=None):
    """Render a scene as a sequence of moving shots. Returns next frame
    index. Appends QA evidence to qa_report (motion scores + frame diffs)
    so the caller can reject a scene that stayed frozen.

    When frame_sink is provided (callable taking a PIL RGB frame), frames are
    streamed directly instead of written as PNG files to frames_dir."""
    from stage import Shot, render_shot_frame, shot_motion_score
    shots_data = scene.get("shots") or []
    cache = sprite_cache if sprite_cache is not None else {}
    chars = scene.get("characters") or []
    char_by_ref = {}
    for i, cfg in enumerate(chars):
        char_by_ref[cfg.get("ref_id") or f"a{i}"] = cfg
    idx = first_idx
    scene_text = scene.get("text", "")
    prev_stage_last = None  # last stage frame BEFORE captions (clean dissolves)
    for sh_i, shd in enumerate(shots_data):
        shot = Shot.from_dict(shd)
        trans = getattr(shot, "transition", "cut") or "cut"
        active_text = shot.beat if (len(shots_data) > 1 and shot.beat) else scene_text
        # Resolve actor sprites lazily through the shared cache so repeated
        # (actor, expression, pose) tuples are drawn only once across the video.
        local_sprites = {}
        for ref, cfg in char_by_ref.items():
            track = next((a for a in shot.actors if a.get("ref_id") == ref), None)
            expr = (track or {}).get("expression") if track else None
            local_sprites[ref] = _get_actor_poses(cfg, cast_by_id, expr_override=expr, sprite_cache=cache)
        n = max(1, int(round(shot.duration * FPS)))
        # QA samples at 4 phases of the shot so a two-phase gesture can
        # never alias to identical frames at both sampled instants.
        samples = {}
        sample_idx = {0, n // 4, n // 2, (3 * n) // 4}
        # transition length in frames (dissolve/fade_in only; cut = none)
        trans_frames = 0
        if trans == "dissolve" and prev_stage_last is not None:
            trans_frames = min(n, max(4, int(0.45 * FPS)))
        elif trans == "fade_in":
            trans_frames = min(n, max(4, int(0.5 * FPS)))
        for f in range(n):
            t = f / max(1, n - 1) if n > 1 else 0.0
            stage_frame = render_shot_frame(shot, t, W, H, local_sprites, palette_pair)
            raw_stage = stage_frame
            if trans_frames and f < trans_frames:
                a = (f + 1) / (trans_frames + 1)
                if trans == "fade_in":
                    black = Image.new("RGB", stage_frame.size, (0, 0, 0))
                    stage_frame = Image.blend(black, stage_frame, a)
                elif prev_stage_last is not None:
                    stage_frame = Image.blend(prev_stage_last, stage_frame, a)
            prev_stage_last = raw_stage
            frame = _draw_caption(stage_frame, active_text)
            if f in sample_idx:
                samples[f] = frame.copy()
            if frame_sink is not None:
                frame_sink(frame)
            else:
                frame.save(frames_dir / f"f{idx:06d}.png")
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


def _tts_cache_path(voice, text, cache_dir):
    digest = hashlib.sha256(f"{voice}\0{text}".encode("utf-8")).hexdigest()[:24]
    return Path(cache_dir) / f"{digest}.mp3"


def make_tts(scenes, voice, out_dir, cache_dir=None):
    import asyncio  # noqa
    try:
        import edge_tts  # noqa
    except ImportError:
        raise RuntimeError("edge-tts not installed: pip install edge-tts (or pass --audio)")
    cdir = Path(cache_dir) if cache_dir is not None else (HERE / "cache" / "tts")
    try:
        cdir.mkdir(parents=True, exist_ok=True)
    except OSError:
        cdir = None
    clips = []
    for i, sc in enumerate(scenes):
        txt = (sc.get("narration") or sc.get("text") or "").strip()
        if not txt:
            continue
        p = Path(out_dir) / f"tts_{i:02d}.mp3"
        cached = _tts_cache_path(voice, txt, cdir) if cdir is not None else None
        if cached is not None and cached.exists() and cached.stat().st_size > 256:
            shutil.copyfile(cached, p)
            clips.append((i, p))
            continue

        async def _gen(t=txt, o=str(p), v=voice):
            await edge_tts.Communicate(t, v).save(o)

        asyncio.run(_gen())
        if cached is not None and p.exists() and p.stat().st_size > 256:
            try:
                shutil.copyfile(p, cached)
            except OSError:
                pass
        clips.append((i, p))
    return clips


def _build_audio_track(scenes, scene_audio, durations, audio_arg, tmp):
    if scene_audio:
        parts = []
        for i, _sc in enumerate(scenes):
            if i in scene_audio:
                parts.append(scene_audio[i])
            else:
                dur = durations[i]
                silence = tmp / f"sil_{i}.mp3"
                run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
                     "-t", str(dur), str(silence)])
                parts.append(silence)
        concat_list = tmp / "concat.txt"
        concat_list.write_text("".join(f"file '{p.resolve()}'\n" for p in parts), encoding="utf-8")
        mixed = tmp / "voice.mp3"
        run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(concat_list),
             "-c:a", "libmp3lame", "-q:a", "4", str(mixed)])
        return mixed
    if audio_arg:
        return Path(audio_arg)
    return None


def _open_ffmpeg_pipe(out_path, audio_file):
    cmd = [
        "ffmpeg", "-y", "-v", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{W}x{H}", "-r", str(FPS),
        "-i", "-",
    ]
    if audio_file:
        cmd += ["-i", str(audio_file)]
    cmd += ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-preset", "veryfast"]
    if audio_file:
        cmd += ["-c:a", "aac", "-b:a", "160k", "-shortest"]
    cmd += ["-movflags", "+faststart", str(out_path)]
    return subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)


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
    ap.add_argument("--keep-frames", action="store_true",
                    help="write PNG frames to disk before encoding instead of piping directly to ffmpeg")
    ap.add_argument("--no-tts-cache", action="store_true",
                    help="disable the local Edge-TTS cache")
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
    if a.keep_frames:
        frames.mkdir()

    # ---- timing & audio -----------------------------------------------
    scene_audio = {}  # index -> file
    total_audio_dur = None
    if a.tts:
        tts_cache_dir = (tmp / "nocache") if a.no_tts_cache else None
        clips = make_tts(scenes, a.voice, tmp, cache_dir=tts_cache_dir)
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

    audio_file = _build_audio_track(scenes, scene_audio, durations, a.audio, tmp)

    # ---- render frames (pipe directly to ffmpeg unless --keep-frames) --
    use_pipe = not a.keep_frames
    ff_proc = _open_ffmpeg_pipe(a.out, audio_file) if use_pipe else None

    def _emit_frame(fr):
        rgb = fr if fr.mode == "RGB" else fr.convert("RGB")
        try:
            ff_proc.stdin.write(rgb.tobytes())
        except BrokenPipeError:
            err = ff_proc.stderr.read().decode("utf-8", errors="replace") if ff_proc.stderr else ""
            raise RuntimeError(f"ffmpeg pipe broke early:\n{err[-1500:]}")

    frame_sink = _emit_frame if use_pipe else None
    idx = 0
    # title card 1.6s
    t_img = title_frame(title, subtitle).convert("RGB")
    t_count = max(1, int(1.6 * FPS))
    palette = story.get("palette", [[36, 30, 62], [96, 58, 96]])
    cast_by_id = {}
    for m in story.get("characters") or []:
        if m.get("id"):
            cast_by_id[m["id"]] = m
    qa_report = []
    sprite_cache = {}
    render_error = None
    try:
        if use_pipe:
            t_bytes = t_img.tobytes()
            for _ in range(t_count):
                ff_proc.stdin.write(t_bytes)
                idx += 1
        else:
            first_title = frames / f"f{idx:06d}.png"
            t_img.save(first_title)
            idx += 1
            for _ in range(t_count - 1):
                shutil.copyfile(first_title, frames / f"f{idx:06d}.png")
                idx += 1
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
                idx = render_scene_animated(
                    sc, cast_by_id, (top, bot), idx, frames, qa_report,
                    frame_sink=frame_sink, sprite_cache=sprite_cache,
                )
            else:
                n = max(1, int(durations[si] * FPS))
                fr = scene_frame(sc, top, bot, progress=0.5).convert("RGB")
                if use_pipe:
                    f_bytes = fr.tobytes()
                    for _ in range(n):
                        ff_proc.stdin.write(f_bytes)
                        idx += 1
                else:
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
    except Exception as exc:
        render_error = exc
        raise
    finally:
        if ff_proc is not None:
            try:
                if ff_proc.stdin:
                    ff_proc.stdin.close()
            except Exception:
                pass
            stderr = ff_proc.stderr.read().decode("utf-8", errors="replace") if ff_proc.stderr else ""
            rc = ff_proc.wait()
            if rc != 0 and render_error is None:
                raise RuntimeError(f"ffmpeg failed (rc={rc}):\n{stderr[-1500:]}")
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
        if use_pipe and Path(a.out).exists():
            try:
                Path(a.out).unlink()
            except OSError:
                pass
        print(json.dumps({"ok": False, "error": "frozen shots detected",
                          "frozen": frozen}, ensure_ascii=False))
        sys.exit(3)

    # ---- encode (only when --keep-frames wrote PNGs) -------------------
    if not use_pipe:
        cmd = ["ffmpeg", "-y", "-framerate", str(FPS), "-i", str(frames / "f%06d.png")]
        if audio_file:
            cmd += ["-i", str(audio_file)]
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
                      "pipe": use_pipe,
                      "frozen_shots": len(frozen)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
