#!/usr/bin/env bash
# Raja Emas Edge for Linux — installer for Orange Pi (Armbian / Ubuntu / Debian), mini PC or laptop.
#
#   git clone https://github.com/syuhadahanif13/monitor-cs.git && cd monitor-cs
#   sudo bash apps/agent/linux/install.sh                        # install / update
#   sudo bash apps/agent/linux/install.sh 'rajaemas-edge://setup?server=…&token=…'   # + pair
#
# Installs: Node.js 22 (if missing), ffmpeg, adb; the edge to /opt/rajaemas-edge; a systemd
# service "rajaemas-edge" that starts on boot and restarts on failure; the `rajaemas-edge` command.
set -euo pipefail

[ "$(id -u)" -eq 0 ] || { echo "Jalankan dengan sudo: sudo bash $0 $*"; exit 1; }
SRC="$(cd "$(dirname "$0")/.." && pwd)"     # apps/agent
APP=/opt/rajaemas-edge
ETC=/etc/rajaemas-edge
VAR=/var/lib/rajaemas-edge
USER_NAME=rajaemas-edge

echo "==> Paket sistem (ffmpeg, adb)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl ffmpeg adb >/dev/null
apt-get install -y -qq android-sdk-platform-tools-common >/dev/null 2>&1 || true   # udev rules for Android devices

need_node=1
if command -v node >/dev/null; then
  major="$(node -p 'process.versions.node.split(".")[0]')"
  [ "$major" -ge 20 ] && need_node=0
fi
if [ "$need_node" -eq 1 ]; then
  echo "==> Node.js 22"
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
echo "    node $(node -v), ffmpeg $(ffmpeg -version | head -1 | awk '{print $3}'), $(adb version | head -1)"

echo "==> Pengguna layanan & folder"
id "$USER_NAME" >/dev/null 2>&1 || useradd --system --home-dir "$VAR" --shell /usr/sbin/nologin "$USER_NAME"
for g in plugdev video; do getent group "$g" >/dev/null && usermod -aG "$g" "$USER_NAME"; done
install -d -o "$USER_NAME" -g "$USER_NAME" -m 0750 "$VAR"
install -d -o "$USER_NAME" -g "$USER_NAME" -m 0700 "$ETC"

echo "==> Aplikasi edge -> $APP"
install -d "$APP"
rm -rf "$APP/src"
cp -r "$SRC/src" "$APP/src"
cp "$SRC/package.json" "$APP/package.json"
# ffmpeg-static (optional) is skipped: the system ffmpeg is used. --ignore-scripts: the SQLCipher
# module ships prebuilt binaries (linux-arm64 / linux-x64), nothing needs compiling on the board.
(cd "$APP" && npm install --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund --loglevel=error)

echo "==> Akses USB ke alat XRF (ADB) tanpa root"
install -d /etc/udev/rules.d
cat > /etc/udev/rules.d/51-rajaemas-edge-adb.rules <<'RULES'
# Raja Emas Edge: the TrueX XRF analyzer is an Android device reached over ADB.
# Dedicated edge box: let the plugdev group open USB devices (ADB needs raw USB access).
SUBSYSTEM=="usb", ENV{DEVTYPE}=="usb_device", MODE="0664", GROUP="plugdev"
RULES
udevadm control --reload-rules && udevadm trigger || true

echo "==> Layanan systemd"
install -d /etc/systemd/system
cat > /etc/systemd/system/rajaemas-edge.service <<UNIT
[Unit]
Description=Raja Emas Edge (kamera counter + alat XRF TrueX)
After=network-online.target
Wants=network-online.target

[Service]
User=$USER_NAME
Group=$USER_NAME
SupplementaryGroups=plugdev video
Environment=HOME=$VAR
Environment=RAJAEMAS_EDGE_CONFIG=$ETC/config.json
Environment=RAJAEMAS_EDGE_STATE=$VAR/state.json
Environment=NODE_ENV=production
WorkingDirectory=$APP
ExecStart=$(command -v node) $APP/src/index.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

cat > /usr/local/bin/rajaemas-edge <<CLI
#!/usr/bin/env bash
# rajaemas-edge setup '<link>' | status | logs | restart | stop | start
set -e
case "\${1:-status}" in
  setup)
    [ -n "\${2:-}" ] || { echo "Pakai: sudo rajaemas-edge setup 'rajaemas-edge://setup?server=…&token=…'"; exit 1; }
    sudo -u $USER_NAME RAJAEMAS_EDGE_CONFIG=$ETC/config.json $(command -v node) $APP/src/index.js setup "\$2"
    systemctl restart rajaemas-edge && echo "Layanan dijalankan ulang." ;;
  status)  systemctl --no-pager status rajaemas-edge | head -5; echo; curl -fsS http://127.0.0.1:8090/status 2>/dev/null && echo ;;
  logs)    journalctl -u rajaemas-edge -f -n 100 ;;
  restart|stop|start) systemctl "\$1" rajaemas-edge ;;
  *) echo "rajaemas-edge setup '<link>' | status | logs | restart | stop | start"; exit 1 ;;
esac
CLI
chmod 0755 /usr/local/bin/rajaemas-edge

systemctl daemon-reload
systemctl enable rajaemas-edge >/dev/null

if [ -n "${1:-}" ]; then
  rajaemas-edge setup "$1"
else
  systemctl restart rajaemas-edge
fi

IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
cat <<DONE

Selesai. Raja Emas Edge berjalan sebagai layanan (otomatis menyala saat boot).
  Halaman status : http://${IP:-<ip-orange-pi>}:8090
  Pasang counter : sudo rajaemas-edge setup '<link dari /admin/pengaturan → Pasang tablet edge → Salin perintah Linux>'
  Log            : rajaemas-edge logs
  Config         : $ETC/config.json
DONE
