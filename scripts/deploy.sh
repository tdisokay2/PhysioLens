#!/usr/bin/env bash
# Frontend trên Vercel, backend FastAPI + SQLite trên máy này, nối qua Cloudflare quick tunnel.
#
#   scripts/deploy.sh up        chạy API (:8002) và web cục bộ (:3002) trong tmux "physiolens"
#   scripts/deploy.sh tunnel    mở hoặc kiểm tra tunnel tới API (URL đổi mỗi lần mở lại)
#   scripts/deploy.sh deploy    sao lưu DB, mở tunnel, deploy thư mục frontend hiện tại lên production
#   scripts/deploy.sh status    kiểm tra API, tunnel và website
#   scripts/deploy.sh backup    sao lưu SQLite
#   scripts/deploy.sh down      dừng API, web cục bộ và tunnel
#
# Khi tunnel đổi URL (khởi động lại máy, mất mạng lâu), chạy lại "deploy".
# Khóa API, mật khẩu website, log và bản sao lưu nằm ngoài repository, trong $STATE.
# Lần đầu: "npx vercel login", rồi "npx vercel link" trong frontend/.
set -euo pipefail
umask 077

REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
STATE=${PHYSIOLENS_STATE:-$HOME/.local/state/physiolens}
PY=$REPO/backend/.venv/bin/python
DB=$REPO/backend/data/physiolens.sqlite3
CLOUDFLARED=${CLOUDFLARED:-$(command -v cloudflared || true)}
NODE_DIR=${PHYSIOLENS_NODE_DIR:-}
[[ -z $NODE_DIR ]] || PATH=$NODE_DIR:$PATH
SESSION=physiolens API_PORT=8002 WEB_PORT=3002
API=http://127.0.0.1:$API_PORT
mkdir -p "$STATE/backups"

die() { printf '✗ %s\n' "$*" >&2; exit 1; }
secret() { # secret <file> <bytes>: tạo một lần rồi dùng lại
  [[ -s $STATE/$1 ]] || "$PY" -c "import secrets; print(secrets.token_urlsafe($2), end='')" > "$STATE/$1"
  cat "$STATE/$1"
}
healthy() { curl -s -m "${2:-5}" "$1/health" | grep -q '"ok"'; }
busy() { ss -ltn "( sport = :$1 )" | grep -q LISTEN; }
# curl đọc thông tin đăng nhập từ stdin để không lộ trong danh sách tiến trình.
api_code() { # api_code <base> [khóa]
  printf 'header = "X-PhysioLens-Key: %s"\n' "${2:-}" |
    curl -s -m 20 -K - -o /dev/null -w '%{http_code}' "$1/api/v1/patients" || true
}
site_code() { # site_code <url> <path>
  printf 'user = "physiolens:%s"\n' "$(secret site-password 12)" |
    curl -s -m 30 -K - -o /dev/null -w '%{http_code}' "$1$2" || true
}
window() { # window <tên> <thư mục> <lệnh>
  if tmux has-session -t "=$SESSION" 2>/dev/null; then
    tmux kill-window -t "=$SESSION:$1" 2>/dev/null || true
  fi
  if tmux has-session -t "=$SESSION" 2>/dev/null; then
    tmux new-window -d -t "=$SESSION:" -n "$1" -c "$2" "$3"
  else
    tmux new-session -d -s "$SESSION" -n "$1" -c "$2" "$3"
  fi
}

up() {
  [[ -x $PY ]] || die "Thiếu backend/.venv (Python 3.13). Xem README, mục Kiểm tra."
  secret api-key 32 >/dev/null
  if ! healthy "$API"; then
    busy $API_PORT && die "Cổng $API_PORT đang bị tiến trình khác giữ."
    window api "$REPO/backend" "PHYSIOLENS_API_KEY=\$(cat '$STATE/api-key') PHYSIOLENS_SQLITE_PATH='$DB' exec '$PY' -m uvicorn app.main:app --host 127.0.0.1 --port $API_PORT 2>&1 | tee -a '$STATE/backend.log'"
    for _ in $(seq 60); do healthy "$API" && break; sleep 0.5; done
    healthy "$API" || die "API không lên. Xem $STATE/backend.log"
  fi
  [[ $(api_code "$API") == 401 ]] || die "API ở cổng $API_PORT đang chạy không có khóa. Dừng nó rồi chạy lại."
  [[ $(api_code "$API" "$(secret api-key 32)") == 200 ]] || die "API không nhận khóa trong $STATE/api-key."
  echo "API: $API"
  if ! busy $WEB_PORT; then
    if [[ -s $REPO/frontend/.next/BUILD_ID ]]; then
      window web "$REPO/frontend" "PATH='$PATH' PHYSIOLENS_API_KEY=\$(cat '$STATE/api-key') exec node node_modules/next/dist/bin/next start -H 127.0.0.1 -p $WEB_PORT 2>&1 | tee -a '$STATE/frontend.log'"
    else
      echo "Chưa có bản build: PHYSIOLENS_BACKEND_URL=$API npm run build trong frontend/."
    fi
  fi
}

backup() {
  [[ -s $DB ]] || die "Không thấy $DB"
  "$PY" - "$DB" "$STATE/backups/physiolens-$(date +%Y%m%d-%H%M%S).sqlite3" <<'PY'
import sqlite3
import sys

source, target = (sqlite3.connect(path) for path in sys.argv[1:])
source.backup(target)
print("Đã sao lưu:", sys.argv[2])
PY
}

tunnel() {
  up
  [[ -n $CLOUDFLARED ]] || die "Chưa cài cloudflared."
  local url attempt
  url=$(cat "$STATE/tunnel-url" 2>/dev/null || true)
  if [[ -n $url ]] && healthy "$url" 15; then echo "Tunnel: $url"; return; fi
  # Quick tunnel đôi khi cấp tên miền không có DNS, nên thử tối đa ba lần.
  for attempt in 1 2 3; do
    : > "$STATE/tunnel.log"
    window tunnel "$REPO" "exec '$CLOUDFLARED' tunnel --no-autoupdate --url $API 2>&1 | tee -a '$STATE/tunnel.log'"
    url=
    for _ in $(seq 30); do
      url=$(grep -oE 'https://[a-z0-9]+(-[a-z0-9]+)+\.trycloudflare\.com' "$STATE/tunnel.log" | head -1 || true)
      [[ -n $url ]] && break
      sleep 1
    done
    [[ -n $url ]] || continue
    for _ in $(seq 20); do
      if healthy "$url" 8; then echo "$url" > "$STATE/tunnel-url"; echo "Tunnel: $url"; return; fi
      sleep 2
    done
    echo "Lần $attempt chưa thông, mở tunnel mới…"
  done
  die "Không mở được tunnel. Xem $STATE/tunnel.log"
}

set_env() { # set_env <tên> <giá trị>: ghi đè biến production, giá trị đi qua stdin
  printf '%s' "$2" | npx --yes vercel env add "$1" --environment production --force ${3:+"$3"} >/dev/null 2>"$STATE/vercel-env.log" ||
    die "Không đặt được $1 trên Vercel. Xem $STATE/vercel-env.log"
}

deploy() {
  cd "$REPO/frontend"
  [[ -s .vercel/project.json ]] || die "Chưa link Vercel: chạy 'npx vercel link' trong frontend/."
  tunnel
  backup
  set_env PHYSIOLENS_BACKEND_URL "$(cat "$STATE/tunnel-url")"
  set_env PHYSIOLENS_API_KEY "$(secret api-key 32)" --sensitive
  set_env PHYSIOLENS_SITE_PASSWORD "$(secret site-password 12)" --sensitive
  npx --yes vercel deploy --prod --yes 2>&1 | tee "$STATE/vercel.log"
  local site
  site=$(sed -n 's/.*"productionUrl": "\([^"]*\)".*/\1/p' "$STATE/vercel.log" | head -1)
  site=${PHYSIOLENS_SITE:-$site}
  [[ -z $site ]] || echo "$site" > "$STATE/site-url"
  status
}

status() {
  local url site
  url=$(cat "$STATE/tunnel-url" 2>/dev/null || true)
  site=${PHYSIOLENS_SITE:-$(cat "$STATE/site-url" 2>/dev/null || true)}
  echo "API cục bộ : $(healthy "$API" && echo OK || echo 'không chạy')"
  if [[ -n $url ]]; then
    echo "Tunnel     : $(healthy "$url" 15 && echo OK || echo 'không thông') · không có khóa trả $(api_code "$url") (cần 401) · $url"
  else echo "Tunnel     : chưa mở"; fi
  if [[ -n $site ]]; then
    echo "Website    : $site · không mật khẩu trả $(curl -s -m 30 -o /dev/null -w '%{http_code}' "$site/" || true) (cần 401)"
    echo "             có mật khẩu: trang chủ $(site_code "$site" /), dữ liệu $(site_code "$site" /api/v1/patients) (cần 200)"
    echo "Đăng nhập  : tên physiolens, mật khẩu trong $STATE/site-password"
  else echo "Website    : chưa có địa chỉ (đặt PHYSIOLENS_SITE)"; fi
}

down() { tmux kill-session -t "=$SESSION" 2>/dev/null && echo "Đã dừng." || echo "Không có gì đang chạy."; }

case "${1:-}" in
  up | tunnel | deploy | status | backup | down) "$1" ;;
  *) sed -n '2,15p' "$0"; exit 1 ;;
esac
