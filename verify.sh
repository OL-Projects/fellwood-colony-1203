#!/usr/bin/env bash
# verify.sh — the entry's own acceptance test. Exit 0 only if every gate passes.
#
# A make.fun game entry is refused or scored badly for things a syntax check cannot see: a scene
# that throws, a shot that renders differently on every run, a screenshot that breaks a cap, a
# dossier the kit refuses. Each of those cost a live attempt once, so each is a check here.
#
# usage: make test        (or ./verify.sh)
set -uo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
NODE=/opt/homebrew/opt/node@22/bin/node
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
PORT=8137
SHOTS=(start play build ledger)
FAILS=0
pass() { printf '  PASS  %s\n' "$*"; }
fail() { printf '  FAIL  %s\n' "$*"; FAILS=$((FAILS + 1)); }

trap '[ -n "${SRV:-}" ] && kill "$SRV" 2>/dev/null' EXIT

echo "1. syntax"
for f in game/game.js main.ts; do
  if "$NODE" --check "$ROOT/$f" >/dev/null 2>&1; then pass "$f parses"; else fail "$f does not parse"; fi
done

echo "2. static serve"
( cd "$ROOT" && exec "$NODE" serve.ts --port "$PORT" >/tmp/verify-serve.log 2>&1 ) & SRV=$!
for _ in $(seq 1 20); do curl -sf -m 1 -o /dev/null "http://localhost:$PORT/" && break; sleep 0.25; done
for path in / /game.js; do
  code=$(curl -s -o /dev/null -m 3 -w '%{http_code}' "http://localhost:$PORT$path")
  [ "$code" = 200 ] && pass "GET $path 200" || fail "GET $path $code"
done

echo "3. every scene renders with no script error"
TMP=$(mktemp -d)
for s in "${SHOTS[@]}"; do
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --enable-logging=stderr --v=0 \
    --window-size=1280,720 --virtual-time-budget=4000 \
    --screenshot="$TMP/$s.png" "http://localhost:$PORT/?shot=$s&seed=1" >/dev/null 2>"$TMP/$s.log"
  errs=$(grep -icE 'uncaught|ReferenceError|TypeError|SyntaxError' "$TMP/$s.log")
  if [ -s "$TMP/$s.png" ] && [ "$errs" = 0 ]; then pass "$s rendered, no script error"
  else fail "$s rendered=$([ -s "$TMP/$s.png" ] && echo yes || echo no) errors=$errs"; fi
done

echo "4. a shot frame is reproducible"
"$CHROME" --headless=new --disable-gpu --hide-scrollbars --window-size=1280,720 \
  --virtual-time-budget=4000 --screenshot="$TMP/again.png" "http://localhost:$PORT/?shot=play&seed=1" >/dev/null 2>&1
if python3 - "$TMP/play.png" "$TMP/again.png" <<'PY'
import sys, hashlib
from PIL import Image
h = [hashlib.sha256(Image.open(p).convert('RGB').tobytes()).hexdigest() for p in sys.argv[1:3]]
sys.exit(0 if h[0] == h[1] else 1)
PY
then pass "same seed renders identical pixels"
else fail "same seed renders different pixels (non-deterministic scene)"; fi

echo "5. the live game advances"
"$CHROME" --headless=new --disable-gpu --hide-scrollbars --window-size=1280,720 \
  --virtual-time-budget=1500 --screenshot="$TMP/live-a.png" "http://localhost:$PORT/" >/dev/null 2>&1
"$CHROME" --headless=new --disable-gpu --hide-scrollbars --window-size=1280,720 \
  --virtual-time-budget=9000 --screenshot="$TMP/live-b.png" "http://localhost:$PORT/" >/dev/null 2>&1
if python3 - "$TMP/live-a.png" "$TMP/live-b.png" <<'PY'
import sys
from PIL import Image, ImageChops
a, b = (Image.open(p).convert('RGB') for p in sys.argv[1:3])
sys.exit(0 if sum(1 for p in ImageChops.difference(a, b).getdata() if sum(p) > 12) > 200 else 1)
PY
then pass "simulation animates without ?shot"; else fail "simulation is frozen without ?shot"; fi

echo "6. screenshots meet the dossier caps"
python3 - "$ROOT/screenshots" <<'PY' || FAILS=$((FAILS + 1))
import os, sys
from PIL import Image
d = sys.argv[1]
msgs, bad = [], []
files = sorted(f for f in os.listdir(d) if not f.startswith('.'))
if not 3 <= len(files) <= 4: bad.append(f'{len(files)} screenshots (need 3-4)')
seen = set()
for f in files:
    p = os.path.join(d, f); size = os.path.getsize(p)
    im = Image.open(p).convert('RGB')
    if im.size != (1280, 720): bad.append(f'{f} is {im.size}')
    if size > 262144: bad.append(f'{f} is {size}B (cap 262144)')
    h = hash(im.tobytes())
    if h in seen: bad.append(f'{f} duplicates another shot')
    seen.add(h)
    msgs.append(f'{f} {im.size[0]}x{im.size[1]} {size // 1024}KiB')
print('  ' + ('FAIL  ' if bad else 'PASS  ') + 'screenshots: ' + ', '.join(bad or msgs))
sys.exit(1 if bad else 0)
PY

echo "7. the kit accepts the dossier"
rm -rf "$TMP/out"
if MAKEFUN_OUTPUT_DIR="$TMP/out" "$NODE" "$ROOT/main.ts" >/dev/null 2>&1 \
   && python3 -c "
import json,sys; d=json.load(open('$TMP/out/dossier.json'))
sys.exit(0 if d['schema']=='makefun/dossier/v1' and len(d['images'])==4 and d['text'] else 1)"
then pass "main.ts builds a dossier with 4 images and text"
else fail "main.ts refused or wrote an incomplete dossier"; fi

echo
if [ "$FAILS" -eq 0 ]; then echo "ALL CHECKS PASSED"; exit 0; fi
echo "$FAILS CHECK(S) FAILED"; exit 1
