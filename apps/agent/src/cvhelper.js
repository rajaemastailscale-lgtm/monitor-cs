// Runs lcd_cv.py (OpenCV) next to the edge: straightens the scale display from the 4 corners set in
// the console and evens out glare, before lcdreader.js reads the 7 segments.
// Optional: without python3-opencv (or when the helper dies) the reader works as before, in
// JavaScript only. Install on the Orange Pi: sudo apt install python3-opencv (the .deb recommends it).
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lcd_cv.py');
const PYTHON = process.env.RAJAEMAS_PYTHON || 'python3';
const TIMEOUT_MS = 3000;

function frame(head, data = Buffer.alloc(0)) {
  const h = Buffer.from(JSON.stringify(head));
  const a = Buffer.alloc(4), b = Buffer.alloc(4);
  a.writeUInt32BE(h.length);
  b.writeUInt32BE(data.length);
  return Buffer.concat([a, h, b, data]);
}

export class CvHelper {
  constructor({ log = console } = {}) {
    this.log = log;
    this.proc = null;
    this.ready = false;
    this.version = null;
    this.state = 'mati';
    this.buf = Buffer.alloc(0);
    this.waiting = null; // { resolve, reject, timer } — one request at a time
    this.restarts = 0;
  }

  start() {
    if (this.proc) return;
    let p;
    try {
      p = spawn(PYTHON, ['-u', SCRIPT], { stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) {
      this.state = `tidak bisa dijalankan: ${e.message}`;
      return;
    }
    this.proc = p;
    this.state = 'menyala…';
    this.buf = Buffer.alloc(0);
    p.stdout.on('data', (c) => this.onData(c));
    let err = '';
    p.stderr.on('data', (d) => (err = (err + d).slice(-600)));
    p.on('error', (e) => (this.state = `tidak bisa dijalankan: ${e.message}`));
    p.on('exit', (code) => {
      const wasReady = this.ready;
      this.proc = null;
      this.ready = false;
      this.fail(new Error('OpenCV berhenti'));
      if (/No module named .?cv2|ModuleNotFoundError/.test(err)) {
        this.state = 'python3-opencv belum terpasang (sudo apt install python3-opencv)';
        this.log.warn('[lcd] OpenCV tidak ada — layar timbangan dibaca tanpa OpenCV. Pasang: sudo apt install python3-opencv');
        return; // no restart loop: it will not appear by itself
      }
      this.state = `berhenti (${code})${err ? ': ' + err.trim().split('\n').at(-1) : ''}`;
      if (wasReady && this.restarts++ < 5) setTimeout(() => this.start(), 3000);
    });
  }

  stop() {
    this.proc?.kill();
    this.proc = null;
    this.ready = false;
  }

  fail(e) {
    const w = this.waiting;
    if (!w) return;
    this.waiting = null;
    clearTimeout(w.timer);
    w.reject(e);
  }

  onData(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    for (;;) {
      if (this.buf.length < 4) return;
      const n = this.buf.readUInt32BE(0);
      if (this.buf.length < 8 + n) return;
      const m = this.buf.readUInt32BE(4 + n);
      if (this.buf.length < 8 + n + m) return;
      const head = JSON.parse(this.buf.subarray(4, 4 + n).toString());
      const data = Buffer.from(this.buf.subarray(8 + n, 8 + n + m));
      this.buf = this.buf.subarray(8 + n + m);
      if (head.ready) {
        this.ready = true;
        this.version = head.cv;
        this.state = `aktif (OpenCV ${head.cv})`;
        this.log.info(`[lcd] OpenCV ${head.cv} aktif — layar timbangan diluruskan dari 4 sudut`);
        continue;
      }
      const w = this.waiting;
      if (!w) continue;
      this.waiting = null;
      clearTimeout(w.timer);
      if (head.error) w.reject(new Error(head.error));
      else w.resolve({ w: head.w, h: head.h, gray: new Uint8Array(data.buffer, data.byteOffset, data.length), roi: head.roi, ms: head.ms, sharp: head.sharp });
    }
  }

  /** JPEG + 4 corners (fractions) → { w, h, gray, roi } upright display with a border around it. */
  straighten(jpeg, quad) {
    if (!this.ready || !this.proc) return Promise.reject(new Error('OpenCV belum siap'));
    if (this.waiting) return Promise.reject(new Error('OpenCV sibuk'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new Error('OpenCV terlalu lama')), TIMEOUT_MS);
      this.waiting = { resolve, reject, timer };
      this.proc.stdin.write(frame({ quad }, jpeg));
    });
  }
}
