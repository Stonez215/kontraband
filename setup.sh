#!/bin/sh
# KontraBand one-time setup: asks for a password, finds your fal key, writes .env, starts the app.
set -e
cd "$(dirname "$0")"
trap 'stty echo 2>/dev/null || true' EXIT
trap 'stty echo 2>/dev/null || true; exit 130' INT TERM
q() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/\\\\'/g")"; }
# Reads KEY=value from the first of the given files that has it (Reel Quick's settings).
find_key() {
  k=$1; shift
  for f in "$@"; do
    [ -f "$f" ] || continue
    v=$(grep -E "^$k=" "$f" | tail -n 1 | cut -d= -f2- | sed "s/^['\"]//; s/['\"]$//")
    [ -n "$v" ] && { printf '%s' "$v"; return 0; }
  done
  return 0
}
if [ -f .env ]; then
  echo "Settings already exist (.env). Starting the app with them."
else
  while :; do
    printf "Pick a KontraBand password (at least 8 characters, typing is hidden): "
    stty -echo; IFS= read -r PW || PW=''; stty echo; echo
    case "$PW" in *\\*) echo "Don't use a backslash. Try again."; continue;; esac
    [ ${#PW} -ge 8 ] && break
    echo "Too short. Try again."
  done
  RQ="/opt/reelquick/worker/.env /opt/reelquick-worker/.env /opt/reelquick/.env /opt/worker/.env"
  FAL=$(find_key FAL_KEY $RQ)
  if [ -n "$FAL" ]; then
    echo "Found your fal key in Reel Quick's settings. Using the same one."
  else
    printf "Type your fal key (from fal.ai, Keys page; typing is hidden; press Enter to add it later): "
    stty -echo; IFS= read -r FAL || FAL=''; stty echo; echo
  fi
  ANT=$(find_key ANTHROPIC_API_KEY $RQ)
  [ -n "$ANT" ] && echo "Found the Anthropic key in Reel Quick's settings, so Upgrade my prompt is on."
  SECRET=$(openssl rand -hex 32 2>/dev/null || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
  cat > .env <<ENV
PUBLIC_URL=https://kingjordanapps.com
BASE_PATH=/kontraband
ADMIN_PASSWORD=$(q "$PW")
APP_SECRET=$SECRET
FAL_KEY=$(q "$FAL")
ANTHROPIC_API_KEY=$(q "$ANT")
MAX_UPLOAD_MB=95
JOBS_AT_ONCE=3
ENV
  chmod 600 .env
  echo "Settings saved."
fi
mkdir -p data
docker compose up -d --build
echo ""
echo "KontraBand is starting. In a minute open https://kingjordanapps.com/kontraband/health. It should show {\"ok\":true}."
