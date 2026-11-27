// TrueX XRF analyzer (LANScientific, an Android device) → server.
// Same job as the Android edge tablet: over ADB (USB cable or Wi-Fi) pull the results DB
// basedata/sample.dat (SQLCipher v3), read readings newer than the last one sent, pull the photo
// pic/#N.png, and POST each reading to /api/agent/xrf-readings with the counter's agent token.
//
// Needs the `adb` program (Debian/Ubuntu/Armbian: apt install adb).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import Database from 'better-sqlite3-multiple-ciphers';

const run = promisify(execFile);
const KEY = 'lanscientific_info_truex'; // from the TrueX app (libtruex-jni.so)
export const DEFAULT_XRF_PATH = '/mnt/media_rw/extsd/TrueX';

async function adb(args, timeout = 30_000) {
  const { stdout } = await run(process.env.ADB || 'adb', args, { timeout, maxBuffer: 64 * 1024 * 1024 });
  return stdout;
}

/** Serial of the analyzer: USB = the LANSCIENTIFIC device (or the only device); Wi-Fi = host:port. */
async function findDevice(xrf) {
  if (xrf.mode === 'wifi') {
    const target = xrf.host.includes(':') ? xrf.host : `${xrf.host}:5555`;
    const out = await adb(['connect', target], 15_000);
    if (/unable|failed|refused|cannot/i.test(out)) throw new Error(`alat XRF ${target} tidak terjangkau (adb tcpip 5555 aktif?)`);
    const line = (await adb(['devices'])).split('\n').find((l) => l.startsWith(target + '\t')) ?? '';
    if (/unauthorized/.test(line)) throw new Error('izinkan debugging di layar alat XRF (centang "Selalu izinkan")');
    if (!/\tdevice/.test(line)) throw new Error(`status alat XRF: ${line.split('\t')[1] || 'tidak tersambung'}`);
    return target;
  }
  const lines = (await adb(['devices', '-l'])).split('\n').slice(1).filter((l) => l.trim());
  const pick = lines.find((l) => /model:LANSCIENTIFIC/i.test(l)) ?? (lines.length === 1 ? lines[0] : null);
  if (!pick) throw new Error(lines.length ? 'beberapa perangkat Android tersambung — cabut selain alat XRF' : 'alat XRF belum tersambung kabel USB (USB debugging aktif?)');
  const [serial, state] = pick.trim().split(/\s+/);
  if (state === 'unauthorized') throw new Error('izinkan debugging di layar alat XRF (centang "Selalu izinkan")');
  if (state !== 'device') throw new Error(`status alat XRF: ${state}`);
  return serial;
}

function readDb(file, afterNo) {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    db.pragma("cipher='sqlcipher'");
    db.pragma('legacy=3');
    db.pragma(`key='${KEY}'`);
    const cols = new Set(db.prepare('PRAGMA table_info(sample)').all().map((c) => c.name));
    const meta = ['readingNo', 'name', 'mode', 'method', 'unit', 'time', 'timestamp', 'serialNumber', 'bestMatch',
      'bestMatchNumber', 'model', 'totalTestTime', 'sample', 'origin', 'type', 'batch'].filter((c) => cols.has(c));
    if (!cols.has('readingNo') || !cols.has('elemContent')) return [];
    return db
      .prepare(`SELECT ${meta.join(',')}, elemContent FROM sample WHERE readingNo > ? ORDER BY readingNo`)
      .all(afterNo)
      .map((row) => {
        const rec = Object.fromEntries(meta.map((c) => [c, row[c] ?? null]));
        rec.readingNo = Number(rec.readingNo);
        rec.timestamp = Number(rec.timestamp);
        if (rec.serialNumber != null) rec.serialNumber = String(rec.serialNumber);
        try {
          rec.elements = JSON.parse(row.elemContent || '[]').map((e) => ({
            element: e.caption,
            value: e.content || e.displayVal,
            error: e.marginalError || e.displayErrorVal,
            lod: e.lodValue,
            units: e.units,
          }));
        } catch (err) {
          rec.elements = [];
          rec._parse_error = String(err.message);
        }
        return rec;
      });
  } finally {
    db.close();
  }
}

export class XrfPuller {
  constructor(cfg, { log, statePath }) {
    this.cfg = cfg;
    this.xrf = { mode: 'off', host: '', path: DEFAULT_XRF_PATH, ...(cfg.xrf ?? {}) };
    this.log = log;
    this.statePath = statePath;
    this.status = { ok: false, state: this.xrf.mode === 'off' ? 'Tidak dipakai' : 'Menyambung…', lastReading: null, sent: 0 };
    this.lastStat = null;
    this.timer = null;
    this.tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rajaemas-xrf-'));
  }

  start() {
    if (this.xrf.mode === 'off') return;
    const loop = async () => {
      let wait = 4000;
      try {
        await this.cycle();
      } catch (e) {
        const msg = e.code === 'ENOENT' ? 'program adb belum terpasang (apt install adb)' : String(e.message || e).split('\n')[0];
        if (msg !== this.status.state) this.log.warn(`[xrf] ${msg}`);
        this.status = { ...this.status, ok: false, state: msg };
        wait = 8000;
      }
      this.timer = setTimeout(loop, wait);
    };
    loop();
  }

  stop() {
    clearTimeout(this.timer);
  }

  loadState() {
    try {
      return JSON.parse(fs.readFileSync(this.statePath, 'utf8'));
    } catch {
      return {};
    }
  }

  saveState(s) {
    fs.writeFileSync(this.statePath, JSON.stringify(s, null, 2));
  }

  async cycle() {
    const serial = await findDevice(this.xrf);
    const base = this.xrf.path.replace(/\/$/, '');
    const dbPath = `${base}/basedata/sample.dat`;
    const stat = (await adb(['-s', serial, 'shell', `stat -c '%s %Y' '${dbPath}' 2>/dev/null || echo missing`])).trim();
    if (stat === 'missing' || !stat) throw new Error(`file hasil ukur tidak ditemukan di alat (${dbPath})`);
    if (stat === this.lastStat) {
      this.status = { ...this.status, ok: true, state: 'Terhubung' };
      return;
    }
    const local = path.join(this.tmp, 'sample.dat');
    await adb(['-s', serial, 'pull', dbPath, local]);

    const all = readDb(local, 0);
    const sn = all.at(-1)?.serialNumber ?? 'unknown';
    const state = this.loadState();
    const key = `xrf_last_${sn}`;
    let last = state[key] ?? -1;
    const maxNo = Math.max(0, ...all.map((r) => r.readingNo));
    if (last > maxNo) last = -1; // analyzer data was reset
    let fresh;
    if (last < 0) {
      // First time with this analyzer: only the last 24 h, not its whole history.
      const since = Date.now() - 24 * 3600_000;
      fresh = all.filter((r) => r.timestamp >= since);
      state[key] = (fresh[0]?.readingNo ?? maxNo + 1) - 1;
      this.saveState(state);
    } else fresh = all.filter((r) => r.readingNo > last);

    for (const r of fresh) {
      let photo;
      const pic = path.join(this.tmp, 'pic.png');
      try {
        fs.rmSync(pic, { force: true });
        await adb(['-s', serial, 'pull', `${base}/sample_data/pic/#${r.readingNo}.png`, pic]);
        photo = fs.readFileSync(pic).toString('base64');
      } catch {
        /* no photo for this reading */
      }
      await this.upload(r, photo);
      state[key] = r.readingNo;
      this.saveState(state);
      this.status.sent++;
      this.log.info(`[xrf] hasil #${r.readingNo} terkirim (Au ${r.elements.find((e) => e.element === 'Au')?.value ?? '–'}%)`);
    }
    this.lastStat = stat;
    this.status = { ...this.status, ok: true, state: 'Terhubung', lastReading: state[key] ?? null, serial: sn };
  }

  async upload(reading, photo) {
    const res = await fetch(this.cfg.serverUrl.replace(/\/$/, '') + '/api/agent/xrf-readings', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-token': this.cfg.agentToken },
      body: JSON.stringify({ reading, ...(photo ? { photo } : {}) }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(`server menolak hasil XRF: ${body.error ?? `HTTP ${res.status}`}`);
    }
  }
}
