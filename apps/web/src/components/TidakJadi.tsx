// "Tidak jadi": why the customer does not go through with the transaction. The customer picks a reason on
// the tablet, or CS records it in the console. One tap is enough; only "Lainnya" needs a note.
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ALASAN_LAINNYA, alasanBatalFor, type TxJenis } from '@rajaemas/shared';

export interface AlasanBody {
  alasanKode: string;
  catatan?: string;
}

const JUDUL: Record<TxJenis, string> = { jual: 'Tidak jadi menjual?', beli: 'Tidak jadi membeli?', cek: 'Batalkan Cek Emas?', tukar: 'Tidak jadi tukar tambah?' };

export default function TidakJadi({
  jenis,
  petugas = false,
  onClose,
  onSubmit,
}: {
  jenis: TxJenis;
  petugas?: boolean;
  onClose: () => void;
  onSubmit: (b: AlasanBody) => Promise<unknown> | void;
}) {
  const [kode, setKode] = useState<string | null>(null);
  const [catatan, setCatatan] = useState('');
  const [busy, setBusy] = useState(false);
  const lainnya = kode === ALASAN_LAINNYA;
  const siap = !!kode && (!lainnya || catatan.trim().length >= 3);
  return createPortal(
    <div className="pair-overlay" role="dialog" aria-modal="true" aria-label={JUDUL[jenis]} onClick={onClose}>
      <div className="card pair-dialog tidak-jadi" onClick={(e) => e.stopPropagation()}>
        <header>
          {JUDUL[jenis]}
          <button className="icon-btn" aria-label="Tutup" onClick={onClose}>
            ✕
          </button>
        </header>
        <div className="body">
          <p className="muted" style={{ marginTop: 0 }}>
            {petugas ? 'Pilih alasan pelanggan. Tercatat di riwayat dan CRM.' : 'Tidak apa-apa. Boleh kami tahu alasannya?'}
          </p>
          <div className="chips">
            {alasanBatalFor(jenis, petugas).map((a) => (
              <button type="button" key={a.kode} className={`chip ${kode === a.kode ? 'on' : ''}`} aria-pressed={kode === a.kode} onClick={() => setKode(a.kode)}>
                {a.label}
              </button>
            ))}
          </div>
          {(petugas || lainnya) && (
            <>
              <label className="f" htmlFor="tidak-jadi-catatan">
                {lainnya ? 'Alasannya' : 'Catatan (opsional)'}
              </label>
              <textarea
                id="tidak-jadi-catatan"
                className="in"
                rows={2}
                maxLength={300}
                placeholder={petugas && !lainnya ? 'Mis. minta harga Rp 2.350.000/g' : 'Tulis alasannya di sini'}
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
              />
            </>
          )}
          <div className="tidak-jadi-aksi">
            <button className="btn ghost lg" onClick={onClose}>
              Kembali
            </button>
            <button
              className="btn danger lg"
              disabled={!siap || busy}
              onClick={async () => {
                setBusy(true);
                await onSubmit({ alasanKode: kode!, catatan: catatan.trim() || undefined });
                setBusy(false);
              }}
            >
              {petugas ? 'Batalkan transaksi' : 'Tidak jadi'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.querySelector('.display') ?? document.body,
  );
}
