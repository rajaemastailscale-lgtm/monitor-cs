// Shows a PDF as page images (pdf.js), so it also appears where the browser cannot show a PDF itself
// (the Android tablet's WebView). Used for letters stamped with e-meterai: the stamped PDF is the letter.
import { useEffect, useRef, useState } from 'react';

export default function PdfHalaman({ url, gagal }: { url: string; gagal: () => void }) {
  const wadah = useRef<HTMLDivElement | null>(null);
  const [memuat, setMemuat] = useState(true);
  useEffect(() => {
    let batal = false;
    const el = wadah.current;
    if (!el) return;
    el.replaceChildren();
    (async () => {
      try {
        // legacy build: also runs on older Android WebViews
        const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
        const worker = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
        pdfjs.GlobalWorkerOptions.workerSrc = worker;
        const pdf = await pdfjs.getDocument({ url }).promise;
        const lebar = Math.min(el.clientWidth || 820, 820);
        const rasio = Math.min(window.devicePixelRatio || 1, 2);
        for (let n = 1; n <= pdf.numPages && !batal; n++) {
          const hal = await pdf.getPage(n);
          const v0 = hal.getViewport({ scale: 1 });
          const vp = hal.getViewport({ scale: (lebar / v0.width) * rasio });
          const c = document.createElement('canvas');
          c.width = Math.floor(vp.width);
          c.height = Math.floor(vp.height);
          c.className = 'pdf-halaman';
          c.setAttribute('aria-label', `Halaman ${n} dari ${pdf.numPages}`);
          await hal.render({ canvasContext: c.getContext('2d')!, viewport: vp }).promise;
          if (!batal) el.appendChild(c);
        }
        if (!batal) setMemuat(false);
      } catch {
        if (!batal) gagal(); // fall back to the letter as signed
      }
    })();
    return () => {
      batal = true;
    };
  }, [url]);
  return (
    <div className="pdf-dokumen">
      {memuat && <div className="muted" style={{ textAlign: 'center', padding: 24 }}>Memuat surat bermeterai…</div>}
      <div ref={wadah} />
    </div>
  );
}
