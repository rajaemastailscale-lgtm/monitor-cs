import { useEffect, useRef, useState } from 'react';

/**
 * Device cameras (laptop webcam, tablet camera, USB camera) through the browser.
 * Browsers only allow this on HTTPS or localhost.
 */

export interface VideoDevice {
  deviceId: string;
  label: string;
}

export const cameraSupported = () => !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;

/** Asks camera permission once, then lists the cameras (labels are empty before permission). */
export function useVideoDevices(enabled = true) {
  const [devices, setDevices] = useState<VideoDevice[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) return;
    if (!cameraSupported()) {
      setError('Kamera perangkat butuh HTTPS (atau localhost) dan browser yang mendukung.');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const probe = await navigator.mediaDevices.getUserMedia({ video: true });
        probe.getTracks().forEach((t) => t.stop());
        const list = (await navigator.mediaDevices.enumerateDevices())
          .filter((d) => d.kind === 'videoinput')
          .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Kamera ${i + 1}` }));
        if (!cancelled) setDevices(list);
      } catch (e: any) {
        if (!cancelled) setError(e.name === 'NotAllowedError' ? 'Izin kamera ditolak. Izinkan kamera di pengaturan browser.' : `Kamera tidak bisa dibuka: ${e.message}`);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return { devices, error };
}

/** Live preview of one device camera; exposes the <video> element through `videoRef`. */
export function DeviceVideo({
  deviceId,
  videoRef,
  style,
}: {
  deviceId: string;
  videoRef?: React.MutableRefObject<HTMLVideoElement | null>;
  style?: React.CSSProperties;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;
    setErr('');
    const ukuran = { width: { ideal: 3840 }, height: { ideal: 2160 } }; // the camera's best: photos keep their original (foto mentah)
    navigator.mediaDevices
      .getUserMedia({ video: { deviceId: deviceId ? { exact: deviceId } : undefined, ...ukuran } })
      // a camera remembered from before may be gone or renamed on this device: any camera rather than none
      .catch((e) => (deviceId ? navigator.mediaDevices.getUserMedia({ video: ukuran }) : Promise.reject(e)))
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (ref.current) {
          ref.current.srcObject = s;
          void ref.current.play().catch(() => {});
        }
      })
      .catch((e) => setErr(`Kamera tidak bisa dibuka: ${e.message}`));
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [deviceId]);
  return (
    <div className="panel" style={style}>
      {err ? (
        <div className="empty">{err}</div>
      ) : (
        <video
          ref={(el) => {
            ref.current = el;
            if (videoRef) videoRef.current = el;
          }}
          autoPlay
          playsInline
          muted
          style={{ width: '100%', height: '100%', objectFit: 'cover', position: 'absolute', inset: 0 }}
        />
      )}
    </div>
  );
}

/**
 * Grabs the current video frame as a JPEG data URL (null if the camera has no picture yet). A canvas too big for the
 * device (some tablets at 4K) gives an empty image: then a smaller one.
 */
export function captureJpeg(video: HTMLVideoElement | null, maxWidth = 1600, quality = 0.85): string | null {
  if (!video || !video.videoWidth) return null;
  for (const batas of [maxWidth, 2560, 1600]) {
    const scale = Math.min(1, batas / video.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.length > 1000) return url;
  }
  return null;
}

/** Like captureJpeg, but waits up to `ms` for the camera's first picture (just opened or switched). */
export async function captureJpegTunggu(video: () => HTMLVideoElement | null, maxWidth = 1600, quality = 0.85, ms = 3000): Promise<string | null> {
  for (let t = 0; t <= ms; t += 200) {
    const v = video();
    if (v?.videoWidth) return captureJpeg(v, maxWidth, quality);
    if (v?.paused) void v.play().catch(() => {});
    await new Promise((r) => setTimeout(r, 200));
  }
  return null;
}
