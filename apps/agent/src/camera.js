import { execFileSync, spawn } from 'node:child_process';

/**
 * ffmpeg: FFMPEG env, else the system ffmpeg (Linux / Orange Pi: apt install ffmpeg — can use
 * the board's hardware decoders), else the bundled ffmpeg-static (laptops).
 */
export const ffmpegPath = await (async () => {
  if (process.env.FFMPEG) return process.env.FFMPEG;
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return 'ffmpeg';
  } catch {
    // laptops: bundled ffmpeg-static; not installed (e.g. the .deb, which depends on the system
    // ffmpeg) → keep "ffmpeg" so only the cameras fail, never the whole edge (scale / XRF keep running)
    try {
      return (await import('ffmpeg-static')).default ?? 'ffmpeg';
    } catch {
      return 'ffmpeg';
    }
  }
})();

/** rtsp://akun:sandi@host → rtsp://akun:•••@host — ffmpeg errors quote the URL; never show or log the camera password. */
export const maskSecret = (t) => String(t).replace(/(rtsp:\/\/[^:/@\s]+):[^@\s]*@/gi, '$1:•••@');

const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);

/**
 * Pulls JPEG frames from a camera and calls onFrame(buffer). Restarts ffmpeg if it dies.
 * Sources: rtsp://… (Tapo), v4l2:/dev/video0 (USB webcam on Linux / Orange Pi),
 * avf:0 (macOS webcam), lavfi:… (simulation).
 */
export class Camera {
  constructor(role, url, { fps = 1, width = 960, onFrame, log = console }) {
    Object.assign(this, { role, url, fps, width, onFrame, log });
    this.proc = null;
    this.running = false;
    this.buf = Buffer.alloc(0);
    this.lastFrameAt = 0;
    this.lastError = '';
  }

  get status() {
    if (!this.running) return 'Standby';
    if (Date.now() - this.lastFrameAt < 5000) return 'Live';
    return this.lastError ? `Putus: ${this.lastError}` : 'Menyambung…';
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
    const u = this.url;
    const input = u.startsWith('lavfi:')
      ? ['-re', '-f', 'lavfi', '-i', u.slice(6)]
      : u.startsWith('v4l2:')
        ? ['-f', 'v4l2', '-input_format', 'mjpeg', '-video_size', '1280x720', '-i', u.slice(5)]
        : u.startsWith('avf:')
          ? ['-f', 'avfoundation', '-framerate', '30', '-i', u.slice(4)]
          : ['-rtsp_transport', 'tcp', '-timeout', '5000000', '-i', u];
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
    p.stderr.on('data', (d) => {
      const text = maskSecret(d.toString().trim());
      this.lastError = text.split('\n').at(-1).slice(0, 120);
      this.log.warn(`[cam ${this.role}] ${text}`);
    });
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
      this.lastFrameAt = Date.now();
      this.lastError = '';
      this.onFrame(Buffer.from(frame));
    }
  }
}
