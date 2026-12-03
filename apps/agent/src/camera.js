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

/** USB webcam formats tried in turn (see spawn / exit). */
const V4L2_STEPS = [
  ['-input_format', 'mjpeg', '-video_size', '1280x720'],
  ['-input_format', 'mjpeg', '-video_size', '640x480'],
  ['-input_format', 'mjpeg', '-video_size', '320x240'],
  [],
];
const V4L2_LABEL = ['MJPEG 1280x720', 'MJPEG 640x480', 'MJPEG 320x240', 'bawaan webcam'];
/** Last step that still uses MJPEG: a USB bandwidth error never goes below it to the uncompressed default. */
const V4L2_LAST_MJPEG = 2;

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
        ? // MJPEG keeps USB bandwidth and CPU low: 1280x720, then 640x480 (several webcams on one USB 2.0
          // bus run out of bandwidth), and only a webcam without MJPEG gets its own default format
          // -framerate: a UVC webcam reserves USB bandwidth for its frame rate (30 fps by default) although
          // the edge usually needs 1–4 pictures a second; asking for 5 (or the rate that is set, up to 20) lets several webcams share one USB 2.0 bus
          ['-f', 'v4l2', '-framerate', String(Math.max(5, Math.ceil(this.fps))), ...V4L2_STEPS[Math.min(this.v4l2Step ?? 0, V4L2_STEPS.length - 1)], '-i', u.slice(5)]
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
    this.startedAt = Date.now();
    this.buf = Buffer.alloc(0);
    p.stdout.on('data', (chunk) => this.onData(chunk));
    let errText = '';
    p.stderr.on('data', (d) => {
      const text = maskSecret(d.toString().trim());
      errText = (errText + '\n' + text).slice(-2000);
      this.lastError = text.split('\n').at(-1).slice(0, 120);
      if (u.startsWith('v4l2:')) {
        const dev = u.slice(5);
        // UVC webcams make a second /dev/videoN for metadata; it cannot be opened as a camera
        if (/Inappropriate ioctl for device/i.test(text)) this.lastError = `${dev} bukan node gambar (node metadata webcam) — pilih webcam lain di pengaturan kamera`;
        // the number now belongs to another device (webcam re-plugged / dropped off USB) — e.g. the SoC decoder
        else if (/Permission denied/i.test(text)) this.lastError = `tidak boleh membuka ${dev} — nomor webcam berubah setelah terputus? Pilih ulang webcam (per port USB) di pengaturan`;
        else if (/No such file|No such device/i.test(text)) this.lastError = `webcam ${dev} tidak ada — terputus dari USB? Cek kabel/hub (pakai hub USB berdaya)`;
        else if (/No space left on device/i.test(text)) this.lastError = 'bandwidth USB penuh (terlalu banyak webcam di satu port) — resolusi diturunkan; pakai port USB lain bila tetap gagal';
      }
      this.log.warn(`[cam ${this.role}] ${text}`);
    });
    p.on('exit', (code) => {
      if (this.proc === p) this.proc = null;
      // No picture at all from this try, and not a missing / wrong / forbidden device: step down the format
      // (MJPEG 1280x720 → 640x480 → 320x240 → the webcam's own format). USB bandwidth errors stop at the
      // last MJPEG step — the uncompressed default needs far more bandwidth.
      const step = this.v4l2Step ?? 0;
      const deviceProblem = /Inappropriate ioctl|Permission denied|No such file|No such device/i.test(errText);
      const bandwidth = /No space left on device/i.test(errText);
      if (u.startsWith('v4l2:') && this.lastFrameAt < (this.startedAt ?? 0) && !deviceProblem && step < (bandwidth ? V4L2_LAST_MJPEG : V4L2_STEPS.length - 1)) {
        this.v4l2Step = step + 1;
        this.log.warn(`[cam ${this.role}] webcam: format ${V4L2_LABEL[step]} gagal — dicoba ${V4L2_LABEL[step + 1]}`);
      }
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
