import { useRef, useState } from 'react';
import { api } from '../api';

/** Shrinks a photo to a square-ish JPEG (max 600 px) before upload: a profile photo needs no more. */
async function kecilkan(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => fail(new Error('Foto tidak terbaca'));
      i.src = url;
    });
    const k = Math.min(1, 600 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * The signed-in officer's own profile photo, shown to the customer on the tablet ("Dilayani oleh").
 * Click to take or choose a new one.
 */
export function FotoProfil({ foto, nama, onChange, onError }: { foto: string | null | undefined; nama: string; onChange: (foto: string | null) => void; onError: (msg: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pilih = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const r = await api<{ foto: string | null }>('/api/me/foto', { body: { image: await kecilkan(file) } });
      onChange(r.foto);
    } catch (e: any) {
      onError(e.message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  return (
    <button
      type="button"
      className={`foto-profil ${busy ? 'busy' : ''}`}
      title={foto ? 'Ganti foto profil (tampil di tablet pelanggan)' : 'Pasang foto profil — tampil di tablet pelanggan'}
      onClick={() => input.current?.click()}
    >
      {foto ? <img src={foto} alt={`Foto ${nama}`} /> : <span>{nama.trim().charAt(0).toUpperCase() || '?'}</span>}
      {!foto && <i className="foto-profil-plus">+</i>}
      <input ref={input} type="file" accept="image/jpeg,image/png" capture="user" hidden onChange={(e) => pilih(e.target.files?.[0])} />
    </button>
  );
}

/** Round photo of the officer for the customer screens (initial when there is no photo). */
export function FotoCs({ foto, nama, size = 40 }: { foto: string | null | undefined; nama: string; size?: number }) {
  // Foto yang gagal dimuat (file hilang di storage) jatuh ke inisial nama, bukan lingkaran kosong.
  const [gagal, setGagal] = useState<string | null>(null);
  const tampil = foto && gagal !== foto;
  return (
    <span className="foto-cs" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {tampil ? <img src={foto} alt={`Foto ${nama}`} onError={() => setGagal(foto)} /> : nama.trim().charAt(0).toUpperCase()}
    </span>
  );
}
