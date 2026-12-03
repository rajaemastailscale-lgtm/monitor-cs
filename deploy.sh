#!/usr/bin/env bash
# Raja Emas — CS Monitor: deploy dengan Docker dalam satu perintah.
#
#   ./deploy.sh                pasang / perbarui (buat .env bila belum ada, build, jalan, cek)
#   ./deploy.sh --local-db     sama, tapi pakai Postgres bawaan di Docker (untuk .env baru)
#   ./deploy.sh update         git pull lalu deploy ulang
#   ./deploy.sh logs           log aplikasi
#   ./deploy.sh status         status container + kesehatan
#   ./deploy.sh backup         cadangkan file (foto, KTP, PDF) + database bawaan ke ./backups
#   ./deploy.sh stop           hentikan
set -euo pipefail
cd "$(dirname "$0")"

say() { printf '\033[1;35m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31mGagal:\033[0m %s\n' "$*" >&2; exit 1; }
rand() { (set +o pipefail; LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c "${1:-40}"); }
envget() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- || true; }
envset() { # envset KEY VALUE  (tambah atau ganti baris KEY=)
  if grep -qE "^$1=" .env; then
    local tmp; tmp="$(mktemp)"; awk -v k="$1" -v v="$2" 'BEGIN{FS=OFS="="} $1==k{$0=k"="v} {print}' .env >"$tmp" && cat "$tmp" >.env && rm -f "$tmp"
  else printf '%s=%s\n' "$1" "$2" >>.env; fi
}

command -v docker >/dev/null || die "Docker belum terpasang (https://docs.docker.com/engine/install/)"
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 belum ada (paket docker-compose-plugin)"
DC=(docker compose)

health() {
  local port; port="$(envget APP_PORT)"; port="${port:-8787}"
  for _ in $(seq 1 60); do
    if curl -fsS "http://127.0.0.1:${port}/api/health" >/dev/null 2>&1; then return 0; fi
    sleep 3
  done
  return 1
}

make_env() {
  [ -f .env ] && return
  say "Membuat .env dari .env.example"
  cp .env.example .env
  chmod 600 .env
  envset APP_SECRET "$(rand 64)"
  if [ "${LOCAL_DB:-0}" = 1 ]; then
    local pw; pw="$(rand 32)"
    envset COMPOSE_PROFILES local-db
    envset POSTGRES_PASSWORD "$pw"
    envset DATABASE_URL "postgres://rajaemas:${pw}@db:5432/rajaemas"
  fi
  if [ -t 0 ]; then
    read -rp "Alamat publik aplikasi (mis. https://monitor-cs.rajaemas.cloud): " url
    [ -n "$url" ] && envset PUBLIC_WEB_URL "${url%/}"
    if [ "${LOCAL_DB:-0}" != 1 ]; then
      read -rp "DATABASE_URL Postgres (kosong = pakai Postgres bawaan Docker): " db
      if [ -n "$db" ]; then envset DATABASE_URL "$db"; else
        local pw; pw="$(rand 32)"; envset COMPOSE_PROFILES local-db; envset POSTGRES_PASSWORD "$pw"
        envset DATABASE_URL "postgres://rajaemas:${pw}@db:5432/rajaemas"
      fi
    fi
    read -rp "Username admin pertama: " au
    read -rsp "Password admin pertama (min. 8 karakter): " ap; echo
    [ -n "$au" ] && envset ADMIN_USERNAME "$au"
    [ -n "$ap" ] && envset ADMIN_PASSWORD "$ap"
    echo "Kunci API lain (AI_API_KEY, API_CO_ID_KEY, WA_DIAL_URL, WA_DIAL_TOKEN, …) bisa diisi di .env kapan saja."
  else
    say "Isi .env (DATABASE_URL, PUBLIC_WEB_URL, ADMIN_USERNAME/ADMIN_PASSWORD, kunci API) lalu jalankan ulang ./deploy.sh"
    exit 0
  fi
}

deploy() {
  make_env
  [ -n "$(envget APP_SECRET)" ] || envset APP_SECRET "$(rand 64)"
  grep -qE '^DATABASE_URL=postgres://USER:' .env && die "DATABASE_URL di .env masih contoh — isi dulu"
  say "Build & jalankan container"
  "${DC[@]}" up -d --build --remove-orphans
  say "Menunggu aplikasi siap…"
  if health; then
    local port; port="$(envget APP_PORT)"
    say "Siap: http://127.0.0.1:${port:-8787}  (publik: $(envget PUBLIC_WEB_URL))"
    "${DC[@]}" logs app 2>/dev/null | grep -E '\[bootstrap\]' | tail -5 || true
    docker image prune -f >/dev/null 2>&1 || true
  else
    "${DC[@]}" logs --tail 40 app
    die "aplikasi belum sehat — lihat log di atas (sering: DATABASE_URL salah / IP server belum diizinkan di database)"
  fi
}

case "${1:-deploy}" in
  deploy|install) deploy ;;
  --local-db) LOCAL_DB=1 deploy ;;
  update) say "git pull"; git pull --ff-only; deploy ;;
  logs) "${DC[@]}" logs -f --tail 200 app ;;
  status) "${DC[@]}" ps; health && echo "Sehat" || echo "Tidak sehat" ;;
  stop) "${DC[@]}" down ;;
  backup)
    mkdir -p backups; ts="$(date +%Y%m%d-%H%M%S)"
    say "Cadangkan file → backups/files-$ts.tgz"
    "${DC[@]}" exec -T app tar czf - -C /data storage >"backups/files-$ts.tgz"
    if "${DC[@]}" ps --services --status running | grep -qx db; then
      say "Cadangkan database bawaan → backups/db-$ts.sql.gz"
      "${DC[@]}" exec -T db pg_dump -U rajaemas rajaemas | gzip >"backups/db-$ts.sql.gz"
    else
      echo "Database luar (mis. Layerbase): cadangkan dari dashboard penyedia."
    fi
    ;;
  *) sed -n '2,12p' "$0"; exit 1 ;;
esac
