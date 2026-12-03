import { useState } from 'react';
import type { Transaction } from '@rajaemas/shared';
import { api } from '../api';

const LABEL = { antre: 'E-meterai: antre', proses: 'E-meterai: diproses', selesai: 'Surat bermeterai', gagal: 'E-meterai gagal' } as const;

/** Staff: e-meterai state of the ownership letter, with the stamped PDF or the reason + "Coba lagi". */
export default function MeteraiInfo({ tx, run }: { tx: Transaction; run: (fn: () => Promise<unknown>, ok?: string) => unknown }) {
  const [busy, setBusy] = useState(false);
  const m = tx.documents.find((d) => d.kind === 'kepemilikan')?.meterai;
  if (!m) return null;
  if (m.status === 'selesai' && m.pdfUrl)
    return (
      <a className="btn ghost sm" style={{ textDecoration: 'none' }} href={m.pdfUrl} target="_blank" rel="noreferrer">
        {LABEL.selesai} (PDF) ↗
      </a>
    );
  const masalah = m.status === 'gagal' || !!m.error;
  return (
    <>
      <span className={`pill ${m.status === 'gagal' ? 'bad' : 'wait'}`}>{LABEL[m.status]}</span>
      {masalah && (
        <>
          <button
            className="btn ghost sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await run(() => api(`/api/tx/${tx.id}/meterai`, { body: {} }), 'E-meterai dicoba lagi');
              setBusy(false);
            }}
          >
            Coba lagi
          </button>
          {m.error && (
            <span className="muted" style={{ flexBasis: '100%', fontSize: 13 }}>
              {m.error}. Transaksi tetap bisa dilanjutkan.
            </span>
          )}
        </>
      )}
    </>
  );
}
