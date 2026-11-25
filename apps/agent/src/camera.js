import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';

const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);

/**
 * Pulls JPEG frames from a Tapo RTSP stream (or an ffmpeg lavfi source for
 * simulation) and calls onFrame(buffer). Restarts ffmpeg if it dies.
 */
export class Camera {
  constructor(role, url, { fps = 1, width = 960, onFrame, log = console }) {
    Object.assign(this, { role, url, fps, width, onFrame, log });
    this.proc = null;
    this.running = false;
    this.buf = Buffer.alloc(0);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.spawn();
  }

  stop() {
    this.running = false;
    this.proc?.kill('SIGKILL');
    this.proc = null;
  }

  spawn() {
    const input = this.url.startsWith('lavfi:')
      ? ['-re', '-f', 'lavfi', '-i', this.url.slice(6)]
      : ['-rtsp_transport', 'tcp', '-timeout', '5000000', '-i', this.url];
    const args = [
      '-hide_banner', '-loglevel', 'error',
      ...input,
      '-an',
      '-vf', `fps=${this.fps},scale=${this.width}:-2`,
      '-q:v', '6',
      '-f', 'image2pipe', '-vcodec', 'mjpeg', 'pipe:1',
    ];
    const p = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    this.proc = p;
    this.buf = Buffer.alloc(0);
    p.stdout.on('data', (chunk) => this.onData(chunk));
    p.stderr.on('data', (d) => this.log.warn(`[cam ${this.role}] ${d.toString().trim()}`));
    p.on('exit', (code) => {
      if (this.proc === p) this.proc = null;
      if (this.running) {
        this.log.warn(`[cam ${this.role}] ffmpeg keluar (${code}), coba lagi 3 detik`);
        setTimeout(() => this.running && !this.proc && this.spawn(), 3000);
      }
    });
  }

  onData(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    for (;;) {
      const s = this.buf.indexOf(SOI);
      if (s < 0) { this.buf = Buffer.alloc(0); return; }
      const e = this.buf.indexOf(EOI, s + 2);
      if (e < 0) { if (s > 0) this.buf = this.buf.subarray(s); return; }
      const frame = this.buf.subarray(s, e + 2);
      this.buf = this.buf.subarray(e + 2);
      this.onFrame(Buffer.from(frame));
    }
  }
}
