// Edge agent for a counter laptop: streams the 3 Tapo cameras to the server
// while a transaction is active. XRF results are uploaded as PDF from the CS console.
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { Camera } from './camera.js';

const argi = process.argv.indexOf('--config');
const configPath = path.resolve(argi > 0 ? process.argv[argi + 1] : 'config.json');
if (!fs.existsSync(configPath)) {
  console.error(`Config tidak ditemukan: ${configPath}\nSalin config.example.json menjadi config.json lalu isi.`);
  process.exit(1);
}
const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const wsUrl = cfg.serverUrl.replace(/\/$/, '').replace(/^http/, 'ws') + '/ws/agent';

const log = {
  info: (...a) => console.log(new Date().toLocaleTimeString('id-ID'), ...a),
  warn: (...a) => console.warn(new Date().toLocaleTimeString('id-ID'), ...a),
};

let ws = null;
let active = false;

function sendFrame(role, buf) {
  // Drop frames instead of queueing when the branch uplink is slow.
  if (ws?.readyState === WebSocket.OPEN && ws.bufferedAmount < 2_000_000) {
    ws.send(JSON.stringify({ type: 'frame', cam: role, data: buf.toString('base64') }));
  }
}

const cameras = Object.entries(cfg.cameras ?? {})
  .filter(([, url]) => url)
  .map(([role, url]) => new Camera(role, url, { fps: cfg.fps ?? 1, width: cfg.width ?? 960, log, onFrame: (b) => sendFrame(role, b) }));

function setActive(on) {
  if (on === active) return;
  active = on;
  log.info(on ? 'Transaksi aktif — kamera menyala' : 'Tidak ada transaksi — kamera dimatikan');
  for (const c of cameras) (on ? c.start() : c.stop());
}

function connect() {
  ws = new WebSocket(wsUrl, { headers: { 'x-agent-token': cfg.agentToken } });
  ws.on('open', () => log.info('Terhubung ke server'));
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.type === 'active') setActive(!!msg.on);
  });
  ws.on('close', (code) => {
    log.warn(`Koneksi server terputus (${code}), sambung ulang 3 detik`);
    setActive(false);
    setTimeout(connect, 3000);
  });
  ws.on('error', (e) => log.warn('WS error:', e.message));
}

log.info(`Kamera: ${cameras.map((c) => c.role).join(', ') || '(tidak ada)'}`);
connect();

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { cameras.forEach((c) => c.stop()); process.exit(0); });
