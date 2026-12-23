set -e
P="$PWD"
python3 -m venv /tmp/venv && . /tmp/venv/bin/activate
pip install -q edge-tts playwright numpy pillow
mkdir -p /tmp/n && cd /tmp/n && npm install --silent --no-audit --no-fund d3-geo@3.1.1 d3-array@3.2.4 topojson-client@3.1.0 world-atlas@2.0.2 @fontsource/cairo@5.1.0
command -v ffmpeg >/dev/null || { sudo apt-get update -qq && sudo apt-get install -y -qq ffmpeg >/dev/null; }
command -v google-chrome >/dev/null || playwright install --with-deps chromium
cd "$P"
PYTHONDONTWRITEBYTECODE=1 timeout -s KILL 520 python make.py
