// Customer tablet: one front-camera photo per transaction, for documentation, taken when the transaction opens (the
// customer is at the counter). Nothing is shown on the screen; the camera is turned off right after that photo. Server: POST /api/display/:token/foto
// (stored privately, opened by admins from the history page).
import { useEffect, useRef } from 'react';
import type { Transaction } from '@rajaemas/shared';
import { captureJpeg, cameraSupported } from './deviceCam';

const tunggu = (ms: number) => new Promise((r) => setTimeout(r, ms));
const UKURAN = { width: { ideal: 1280 }, height: { ideal: 720 } };
const DEPAN = /front|depan|user|facetime|selfie/i;
const BELAKANG = /back|rear|belakang|environment/i;
const hadapan = (s: MediaStream) => s.getVideoTracks()[0]?.getSettings().facingMode;
const tutup = (s: MediaStream) => s.getTracks().forEach((t) => t.stop());

/**
 * Always the front (customer-facing) camera. "facingMode: user" alone is only a preference and some tablets still
 * open the back camera, so: require it; else pick the camera whose name says front; else the preference.
 */
export async function bukaKameraDepan(): Promise<MediaStream> {
  const md = navigator.mediaDevices;
  try {
    return await md.getUserMedia({ video: { facingMode: { exact: 'user' }, ...UKURAN }, audio: false });
  } catch {
    /* the browser cannot require it: look further */
  }
  const s = await md.getUserMedia({ video: { facingMode: 'user', ...UKURAN }, audio: false });
  if (hadapan(s) === 'user') return s;
  // camera names are known once access was granted
  const kamera = (await md.enumerateDevices().catch(() => [] as MediaDeviceInfo[])).filter((d) => d.kind === 'videoinput');
  const sekarang = s.getVideoTracks()[0]?.getSettings().deviceId;
  const depan = kamera.find((d) => DEPAN.test(d.label)) ?? (BELAKANG.test(kamera.find((d) => d.deviceId === sekarang)?.label ?? '') ? kamera.find((d) => d.deviceId !== sekarang && !BELAKANG.test(d.label)) : undefined);
  if (!depan || depan.deviceId === sekarang) return s;
  try {
    const lain = await md.getUserMedia({ video: { deviceId: { exact: depan.deviceId }, ...UKURAN }, audio: false });
    tutup(s);
    return lain;
  } catch {
    return s;
  }
}

/** The step as photographed: the step itself while the transaction runs, then step + status (waiting, paid, …). */
export const tahapFoto = (tx: Pick<Transaction, 'step' | 'status'>) => (tx.status === 'aktif' ? tx.step : `${tx.step}:${tx.status}`);

export function useFotoTahap(token: string, tx: Transaction | null) {
  const video = useRef<HTMLVideoElement | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const terkirim = useRef(new Set<string>());
  const txId = tx?.id ?? null;
  const tahap = tx ? tahapFoto(tx) : null;

  // Camera on when a transaction arrives and has no photo yet; off after the photo or when it leaves.
  useEffect(() => {
    if (!txId || !cameraSupported() || [...terkirim.current].some((k) => k.startsWith(`${txId}|`))) return;
    let batal = false;
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.setAttribute('aria-hidden', 'true');
    // In the page (some browsers give no frames to a detached video) but invisible and untouchable.
    Object.assign(v.style, { position: 'fixed', left: '0', top: '0', width: '1px', height: '1px', opacity: '0', pointerEvents: 'none', zIndex: '-1' });
    document.body.appendChild(v);
    bukaKameraDepan()
      .then((s) => {
        if (batal) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        v.srcObject = s;
        video.current = v;
        void v.play().catch(() => {});
      })
      .catch(() => {}); // no camera or no permission: the transaction goes on without photos
    return () => {
      batal = true;
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
      video.current = null;
      v.remove();
    };
  }, [txId]);

  // One photo per transaction: at the first step this tablet sees.
  useEffect(() => {
    if (!txId || !tahap) return;
    const kunci = `${txId}|${tahap}`;
    if ([...terkirim.current].some((k) => k.startsWith(`${txId}|`))) return;
    let batal = false;
    (async () => {
      // wait for the camera's first frames, then a moment for its exposure to settle
      for (let i = 0; i < 40 && !batal && !video.current?.videoWidth; i++) await tunggu(250);
      await tunggu(1200);
      if (batal || terkirim.current.has(kunci)) return;
      const foto = captureJpeg(video.current, 1280, 0.75);
      if (!foto) return;
      terkirim.current.add(kunci);
      // the only photo of this transaction: the camera goes off at once
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
      fetch(`/api/display/${encodeURIComponent(token)}/foto`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ txId, tahap, foto }),
      }).catch(() => terkirim.current.delete(kunci));
    })();
    return () => {
      batal = true;
    };
  }, [token, txId, tahap]);
}
