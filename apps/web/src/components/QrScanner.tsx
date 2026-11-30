// Camera QR scanner (rear camera, falls back to any camera). Decodes with jsQR so it works in the Android
// WebView of the customer-tablet app, where the browser BarcodeDetector API is not available.
import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

export function QrScanner({ onCode, paused }: { onCode: (text: string) => void; paused?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [err, setErr] = useState('');
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const cb = useRef(onCode);
  cb.current = onCode;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    let last = '';
    (async () => {
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        const ctx = canvas.current!.getContext('2d', { willReadFrequently: true })!;
        let frame = 0;
        const tick = () => {
          if (stopped) return;
          raf = requestAnimationFrame(tick);
          if (pausedRef.current || v.readyState < 2 || frame++ % 4) return; // ~15 scans/s is plenty
          const w = Math.min(v.videoWidth, 800);
          const h = Math.round((v.videoHeight / v.videoWidth) * w);
          if (!w || !h) return;
          canvas.current!.width = w;
          canvas.current!.height = h;
          ctx.drawImage(v, 0, 0, w, h);
          const r = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
          if (r?.data && r.data !== last) {
            last = r.data;
            cb.current(r.data);
            setTimeout(() => (last = ''), 3000); // the same QR may be retried after an error
          }
        };
        tick();
      } catch (e: any) {
        setErr(
          /NotAllowed|Permission/i.test(String(e?.name ?? e?.message))
            ? 'Izin kamera ditolak. Izinkan kamera untuk aplikasi ini di Pengaturan Android, lalu buka ulang.'
            : 'Kamera tidak bisa dibuka di perangkat ini.',
        );
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="qr-scanner">
      <video ref={video} playsInline muted />
      <canvas ref={canvas} hidden />
      <div className="qr-frame" aria-hidden />
      {err && <div className="qr-err">{err}</div>}
    </div>
  );
}
