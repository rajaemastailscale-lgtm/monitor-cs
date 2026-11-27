// Raja Emas edge for Linux (Orange Pi / mini PC / laptop) — same job as the Android edge tablet:
//  - streams the counter cameras (Tapo RTSP, USB webcam) to the server while a transaction is
//    active, or during "Uji kamera";
//  - pulls the TrueX XRF analyzer results over ADB and sends them to the server;
//  - shows a small status page on the local network (http://<ip>:8090).
//
//   node src/index.js [--config path]                     run
//   node src/index.js setup "rajaemas-edge://setup?…"     write the config from the QR link
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { Camera, ffmpegPath } from './camera.js';
import { XrfPuller, DEFAULT_XRF_PATH } from './xrf.js';

const argi = process.argv.indexOf('--config');
const configPath = path.resolve(argi > 0 ? process.argv[argi + 1] : process.env.RAJAEMAS_EDGE_CONFIG || 'config.json');
const statePath = process.env.RAJAEMAS_EDGE_STATE || path.join(path.dirname(configPath), 'state.json');

// ---------- setup from the QR link (/admin/pengaturan → "Pasang tablet edge") ----------
if (process.argv[2] === 'setup') {
  const link = process.argv[3];
  let u;
  try {
    u = new URL(link);
  } catch {
    u = null;
  }
  if (!u || u.protocol !== 'rajaemas-edge:' || !u.searchParams.get('server') || !u.searchParams.get('token')) {
    console.error('Pakai: node src/index.js setup "rajaemas-edge://setup?server=…&token=…"');
    process.exit(1);
  }
  const old = fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : {};
  const q = (k) => u.searchParams.get(k);
  const cam = (k) => {
    const v = q(k);
    if (v == null) return old.cameras?.[k] ?? '';
    if (v === 'tablet') return 'v4l2:/dev/video0'; // "kamera perangkat ini" = USB webcam on Linux
    return /^(rtsp:\/\/|v4l2:|avf:|lavfi:)/i.test(v) ? v : '';
  };
  const xd = q('xrfdevice');
  const cfg = {
    serverUrl: q('server'),
    agentToken: q('token'),
    cameras: { baki: cam('baki'), timbangan: cam('timbangan'), xrf: cam('xrf') },
    fps: Number(q('fps')) || old.fps || 1,
    width: Number(q('width')) || old.width || 960,
    xrf: xd
      ? { mode: xd.startsWith('wifi') ? 'wifi' : xd === 'usb' ? 'usb' : 'off', host: xd.startsWith('wifi:') ? xd.slice(5) : '', path: q('xrfpath') || DEFAULT_XRF_PATH }
      : (old.xrf ?? { mode: 'off', host: '', path: DEFAULT_XRF_PATH }),
    statusPort: old.statusPort ?? 8090,
  };
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  console.log(`Tersimpan: ${configPath}\n  server ${cfg.serverUrl}\n  kamera ${JSON.stringify(cfg.cameras)}\n  alat XRF ${cfg.xrf.mode}`);
  process.exit(0);
}

if (!fs.existsSync(configPath)) {
  // Not paired yet (fresh install): wait instead of exiting, so the service does not restart-loop.
  console.error(
    `Edge belum dipasangkan ke counter (config tidak ada: ${configPath}).\n` +
      'Pasang dengan: sudo rajaemas-edge setup "rajaemas-edge://setup?server=…&token=…"\n' +
      '(atau salin config.example.json menjadi config.json lalu isi)',
  );
  while (!fs.existsSync(configPath)) await new Promise((r) => setTimeout(r, 5000));
}
const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const wsUrl = cfg.serverUrl.replace(/\/$/, '').replace(/^http/, 'ws') + '/ws/agent';

const log = {
  info: (...a) => console.log(new Date().toLocaleTimeString('id-ID'), ...a),
  warn: (...a) => console.warn(new Date().toLocaleTimeString('id-ID'), ...a),
};

let ws = null;
let connected = false;
let active = false;
let testUntil = 0;
const lastSent = {};

function sendFrame(role, buf) {
  // Drop frames instead of queueing when the branch uplink is slow.
  if (ws?.readyState === WebSocket.OPEN && ws.bufferedAmount < 2_000_000) {
    ws.send(JSON.stringify({ type: 'frame', cam: role, data: buf.toString('base64') }));
    lastSent[role] = Date.now();
  }
}

const cameras = Object.entries(cfg.cameras ?? {})
  .filter(([, url]) => url)
  .map(([role, url]) => new Camera(role, url, { fps: cfg.fps ?? 1, width: cfg.width ?? 960, log, onFrame: (b) => sendFrame(role, b) }));

const testing = () => testUntil > Date.now();
function applyCameras() {
  const on = active || testing();
  for (const c of cameras) (on ? c.start() : c.stop());
}

function setActive(on) {
  if (on === active) return;
  active = on;
  log.info(on ? 'Transaksi aktif — kamera menyala' : 'Tidak ada transaksi — kamera dimatikan');
  applyCameras();
}

/** "Uji kamera": cameras on without a transaction, for [minutes]. */
function startTest(minutes = 5) {
  testUntil = Date.now() + minutes * 60_000;
  log.info(`Uji kamera ${minutes} menit`);
  applyCameras();
}
function stopTest() {
  testUntil = 0;
  applyCameras();
}
setInterval(() => {
  if (testUntil && !testing()) stopTest();
}, 1000);

function connect() {
  ws = new WebSocket(wsUrl, { headers: { 'x-agent-token': cfg.agentToken } });
  ws.on('open', () => {
    connected = true;
    log.info('Terhubung ke server');
  });
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.type === 'active') setActive(!!msg.on);
  });
  ws.on('close', (code) => {
    connected = false;
    log.warn(`Koneksi server terputus (${code}), sambung ulang 3 detik`);
    setActive(false);
    setTimeout(connect, 3000);
  });
  ws.on('error', (e) => log.warn('WS error:', e.message));
}

const xrf = new XrfPuller(cfg, { log, statePath });

// ---------- local status page (no secrets on it) ----------
function statusJson() {
  return {
    server: cfg.serverUrl,
    connected,
    active,
    testing: testing(),
    testLeftSec: testing() ? Math.round((testUntil - Date.now()) / 1000) : 0,
    cameras: cameras.map((c) => ({ role: c.role, status: c.status, lastSentSecAgo: lastSent[c.role] ? Math.round((Date.now() - lastSent[c.role]) / 1000) : null })),
    xrf: { mode: xrf.xrf.mode, ...xrf.status },
    host: os.hostname(),
  };
}

const PAGE = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Raja Emas · Edge</title><style>
body{margin:0;font-family:system-ui,-apple-system,Roboto,sans-serif;background:#281a2d;color:#fff}
main{max-width:720px;margin:0 auto;padding:20px}h1{color:#e6c770;font-size:22px;margin:0 0 14px}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px}.chip{background:rgba(255,255,255,.08);border-radius:999px;padding:6px 12px;font-size:14px}
.ok{color:#5fd38d}.bad{color:#ff8a80}.gold{color:#e6c770}.card{background:#3a1b47;border-radius:14px;padding:14px 16px;margin-bottom:10px;display:flex;justify-content:space-between;gap:12px}
small{color:#b9afc0}button{background:#e6c770;color:#281a2d;border:0;border-radius:20px;padding:10px 18px;font-weight:600;font-size:15px}
</style></head><body><main><h1>RAJA EMAS · EDGE</h1><div class="chips" id="chips"></div><div id="cams"></div>
<p><button id="test"></button></p><p><small id="host"></small></p></main><script>
async function load(){const s=await (await fetch('/status')).json();
const chip=(t,c)=>'<span class="chip '+c+'">'+t+'</span>';
let h=chip(s.connected?'Server terhubung':'Server terputus',s.connected?'ok':'bad')+chip(s.active?'Melayani pelanggan':s.testing?'Uji kamera · '+Math.floor(s.testLeftSec/60)+':'+String(s.testLeftSec%60).padStart(2,'0'):'Standby',s.active||s.testing?'gold':'');
if(s.xrf.mode!=='off')h+=chip(s.xrf.ok?'Alat XRF terhubung'+(s.xrf.lastReading!=null?' · #'+s.xrf.lastReading:''):'Alat XRF: '+s.xrf.state,s.xrf.ok?'ok':'bad');
document.getElementById('chips').innerHTML=h;
document.getElementById('cams').innerHTML=s.cameras.map(c=>'<div class="card"><b>'+c.role+'</b><span class="'+(c.status==='Live'?'ok':'')+'">'+c.status+(c.lastSentSecAgo!=null?' <small>· terkirim '+c.lastSentSecAgo+' dtk lalu</small>':'')+'</span></div>').join('')||'<small>Belum ada kamera diatur.</small>';
const b=document.getElementById('test');b.textContent=s.testing?'■ Hentikan uji':'▶ Uji kamera (5 menit)';b.style.display=s.active||!s.cameras.length?'none':'';b.onclick=async()=>{await fetch(s.testing?'/test/stop':'/test/start',{method:'POST'});load()};
document.getElementById('host').textContent=s.host+' · '+s.server;}
load();setInterval(load,2000);</script></body></html>`;

const statusPort = cfg.statusPort ?? 8090;
if (statusPort) {
  http
    .createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE);
      if (req.method === 'GET' && req.url === '/status') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(statusJson()));
      if (req.method === 'POST' && req.url === '/test/start') {
        if (!active) startTest();
        return res.writeHead(204).end();
      }
      if (req.method === 'POST' && req.url === '/test/stop') {
        stopTest();
        return res.writeHead(204).end();
      }
      res.writeHead(404).end();
    })
    .on('error', (e) => log.warn(`Halaman status tidak bisa dibuka di port ${statusPort}: ${e.message}`))
    .listen(statusPort, () => log.info(`Halaman status: http://${os.hostname()}:${statusPort}`));
}

log.info(`Kamera: ${cameras.map((c) => c.role).join(', ') || '(tidak ada)'} · ffmpeg: ${ffmpegPath}`);
log.info(`Alat XRF: ${xrf.xrf.mode}`);
connect();
xrf.start();

for (const sig of ['SIGINT', 'SIGTERM'])
  process.on(sig, () => {
    cameras.forEach((c) => c.stop());
    xrf.stop();
    process.exit(0);
  });
