#!/usr/bin/env bash
# KT-VT-6: dựng và dọn MÔI TRƯỜNG THỬ RIÊNG cho bộ kiểm thử vai trò (Playwright) trên máy của người chạy.
# Không đụng máy demo hay máy thật: cơ sở dữ liệu riêng (mặc định xl368e2e trên PostgreSQL cục bộ), máy chủ và giao diện chạy ở
# 127.0.0.1. Chỉ nạp dữ liệu giả lập (data/gia-lap). Mật khẩu tài khoản giả lập lấy từ E2E_MAT_KHAU, không in ra.
# GitHub Actions dựng môi trường tương tự trong .github/workflows/kiem-thu-vai-tro.yml (PostgreSQL trong container, bỏ sau mỗi lần).
#
#   E2E_MAT_KHAU=... AUTH_SECRET=... scripts/e2e-moi-truong.sh khoi-tao   # xóa CSDL thử cũ, tạo mới, migration, nạp giả lập
#   E2E_MAT_KHAU=... AUTH_SECRET=... scripts/e2e-moi-truong.sh chay       # chạy máy chủ (3100) và giao diện (4173) nền
#   scripts/e2e-moi-truong.sh don-dep                                      # tắt máy chủ, giao diện thử và xóa CSDL thử
#
# Biến: E2E_DB (tên CSDL, mặc định xl368e2e), E2E_DB_URL_GOC (mặc định postgresql://xl368:xl368@localhost:5432),
# E2E_MIGRATION=psql để áp migration bằng psql (máy không tải được bộ máy Prisma), mặc định "prisma migrate deploy".
set -euo pipefail
cd "$(dirname "$0")/.."

DB="${E2E_DB:-xl368e2e}"
GOC="${E2E_DB_URL_GOC:-postgresql://xl368:xl368@localhost:5432}"
case "$DB" in
  *[!a-z0-9_]* | "") echo "Tên CSDL thử không hợp lệ: chỉ chữ thường, số, gạch dưới." >&2; exit 1 ;;
esac
# Chặn nhầm: tên CSDL thử phải có "e2e" hoặc "thu" để không bao giờ xóa CSDL dùng thật.
case "$DB" in *e2e* | *thu*) ;; *) echo "Tên CSDL thử phải chứa 'e2e' hoặc 'thu' (đang là $DB)." >&2; exit 1 ;; esac
URL="$GOC/$DB"
THU_MUC_TAM="${TMPDIR:-/tmp}/xl368-e2e"
mkdir -p "$THU_MUC_TAM"

can_bien() { for v in "$@"; do [ -n "${!v:-}" ] || { echo "Thiếu biến môi trường $v." >&2; exit 1; }; done; }

khoi_tao() {
  can_bien E2E_MAT_KHAU AUTH_SECRET
  psql "$GOC/postgres" -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS \"$DB\" WITH (FORCE)" -c "CREATE DATABASE \"$DB\""
  if [ "${E2E_MIGRATION:-prisma}" = "psql" ]; then
    for f in app/server/prisma/migrations/*/migration.sql; do psql "$URL" -v ON_ERROR_STOP=1 -q -f "$f" > /dev/null; done
  else
    DATABASE_URL="$URL" npm run db:deploy -w app/server
  fi
  echo "Đang nạp dữ liệu giả lập (vài phút)…"
  DATABASE_URL="$URL" SEED_CONG_TY_GIAY=3600 SEED_PASSWORD="$E2E_MAT_KHAU" node app/server/dist/seed/cli.js > "$THU_MUC_TAM/nap-du-lieu.log" 2>&1 || { tail -30 "$THU_MUC_TAM/nap-du-lieu.log"; exit 1; }
  echo "Đã dựng CSDL thử $DB với dữ liệu giả lập."
}

chay() {
  can_bien AUTH_SECRET
  (DATABASE_URL="$URL" PORT=3100 nohup node app/server/dist/main.js > "$THU_MUC_TAM/may-chu.log" 2>&1 & echo $! > "$THU_MUC_TAM/may-chu.pid")
  for _ in $(seq 1 60); do curl -sf http://127.0.0.1:3100/api/suc-khoe > /dev/null && break; sleep 1; done
  (cd app/web && API_URL=http://127.0.0.1:3100 nohup npx vite preview --port 4173 --strictPort --host 127.0.0.1 > "$THU_MUC_TAM/giao-dien.log" 2>&1 & echo $! > "$THU_MUC_TAM/giao-dien.pid")
  for _ in $(seq 1 60); do curl -sf http://127.0.0.1:4173/api/suc-khoe > /dev/null && { echo "Môi trường thử chạy ở http://127.0.0.1:4173"; return 0; }; sleep 1; done
  echo "Môi trường thử không lên; xem $THU_MUC_TAM/*.log" >&2
  exit 1
}

don_dep() {
  for f in giao-dien may-chu; do
    if [ -f "$THU_MUC_TAM/$f.pid" ]; then kill "$(cat "$THU_MUC_TAM/$f.pid")" 2>/dev/null || true; rm -f "$THU_MUC_TAM/$f.pid"; fi
  done
  psql "$GOC/postgres" -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS \"$DB\" WITH (FORCE)"
  echo "Đã tắt môi trường thử và xóa CSDL thử $DB."
}

case "${1:-}" in
  khoi-tao) khoi_tao ;;
  chay) chay ;;
  don-dep) don_dep ;;
  *) echo "Dùng: $0 khoi-tao | chay | don-dep" >&2; exit 2 ;;
esac
