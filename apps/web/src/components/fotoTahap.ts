// Customer tablet: one front-camera photo per transaction, for documentation, taken when the transaction opens (the
// customer is at the counter) and retried until it is in. Nothing is shown on the screen; the camera is turned off
// right after that photo. Server: POST /api/display/:token/foto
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

/**
 * One front-camera photo per transaction, without fail: while the transaction is on the counter and the server has
 * no photo of it (tx.fotoTablet), the tablet keeps trying — opening the camera, taking the picture, sending it — with
 * growing pauses (2 s up to 30 s). The camera goes off once the photo is in, or when the transaction leaves.
 */
export function useFotoTahap(token: string, tx: Transaction | null) {
  const txId = tx?.id ?? null;
  const sudah = (tx?.fotoTablet ?? 0) > 0;
  const tahapRef = useRef<string | null>(null);
  tahapRef.current = tx ? tahapFoto(tx) : null;

  useEffect(() => {
    if (!txId || sudah || !cameraSupported()) return;
    let batal = false;
    let stream: MediaStream | null = null;
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.setAttribute('aria-hidden', 'true');
    // In the page (some browsers give no frames to a detached video) but invisible and untouchable.
    Object.assign(v.style, { position: 'fixed', left: '0', top: '0', width: '1px', height: '1px', opacity: '0', pointerEvents: 'none', zIndex: '-1' });
    document.body.appendChild(v);
    const matikan = () => {
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      v.srcObject = null;
    };
    (async () => {
      for (let coba = 0, jeda = 2000; !batal; coba++, jeda = Math.min(jeda * 2, 30_000)) {
        try {
          // a camera that stopped (another app, the tablet slept) is opened again
          if (!stream || stream.getVideoTracks().every((t) => t.readyState === 'ended')) {
            matikan();
            stream = await bukaKameraDepan();
            if (batal) break;
            v.srcObject = stream;
            void v.play().catch(() => {});
          }
          // wait for the camera's first frames, then a moment for its exposure to settle
          for (let i = 0; i < 40 && !batal && !v.videoWidth; i++) await tunggu(250);
          if (!batal && v.videoWidth) await tunggu(coba ? 400 : 1200);
          const foto = batal ? null : captureJpeg(v, 1280, 0.75);
          if (foto) {
            const r = await fetch(`/api/display/${encodeURIComponent(token)}/foto`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ txId, tahap: tahapRef.current, foto }),
            });
            // ok: stored (or already there); ok false: this transaction left the counter. Either way: done.
            if (r.ok) break;
          }
        } catch {
          /* no camera, no permission yet, or offline: try again after the pause */
        }
        if (!batal) await tunggu(jeda);
      }
      matikan();
    })();
    return () => {
      batal = true;
      matikan();
      v.remove();
    };
  }, [token, txId, sudah]);
}
