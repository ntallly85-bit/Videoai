#!/data/data/com.termux/files/usr/bin/bash
# ============================================================
#  Generic Characters Service — Termux setup (one time only)
#  Run from inside the service folder:
#      bash setup-termux.sh
#  It installs Python, Pillow, FFmpeg and Edge-TTS, then
#  verifies everything and renders a quick silent test.
# ============================================================
set -e
cd "$(dirname "$0")"

echo "==> [1/4] Updating Termux packages..."
pkg update -y
pkg install -y python ffmpeg

echo "==> [2/4] Installing Python libraries..."
pip install --upgrade pip
pip install Pillow edge-tts
# Arabic shaping fallback (used only when Pillow has no Raqm/HarfBuzz):
# shapes letters and orders RTL text correctly on Termux/Android.
pip install arabic-reshaper python-bidi

echo "==> [3/4] Checking tools..."
python3 -c "import PIL, edge_tts; print('Pillow + edge-tts OK')"
python3 -c "from PIL import features; print('Raqm/HarfBuzz:', features.check('raqm'))" || echo "Raqm check unavailable (fallback shaping will be used)"
ffmpeg -version | head -1
ffprobe -version | head -1
test -f fonts/NotoSansArabic-Bold.ttf && echo "Bundled Arabic font OK" || echo "WARNING: bundled font missing, system font will be used"

echo "==> [4/4] Rendering a quick silent test..."
python3 make_video.py --story examples/story-sample.json --out test-termux.mp4
echo ""
echo "DONE. Test video: test-termux.mp4"
echo "To make a narrated short:"
echo "  python3 make_video.py --story examples/story-sample.json --tts --out short.mp4"
