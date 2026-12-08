import { useState } from 'react';
import type { Transaction } from '@rajaemas/shared';
import { api, fmtTime } from '../api';
import { SignaturePad } from './SignaturePad';

/**
 * CS signs the nota. Jual: "Dibayar oleh", after the customer and before the Head Store, who cannot validate until then.
 * Beli: "Diterbitkan oleh", once the payment is recorded.
 */
export function TtdCs({ tx, run }: { tx: Transaction; run: (fn: () => Promise<unknown>, ok?: string) => void }) {
  const [ttd, setTtd] = useState<string | null>(null);
  const beli = tx.jenis === 'beli';
  if (tx.ttdCs)
    return (
      <div className="ttd-cs-done">
        <img src={tx.ttdCs.url} alt="Tanda tangan CS" />
        <span>
          ✓ Nota ditandatangani CS <b>{tx.ttdCs.nama}</b> · {fmtTime(tx.ttdCs.at)}.{beli ? '' : ' Menunggu tanda tangan Head Store.'}
        </span>
      </div>
    );
  return (
    <div className="ttd-cs">
      {!beli && (
        <div className="ttd-urutan">
          <span className="ok">✓ Pelanggan</span>
          <span className="now">CS — Anda</span>
          <span className="wait">Head Store</span>
        </div>
      )}
      <label className="f">Tanda tangan CS di nota ({beli ? 'Diterbitkan oleh' : 'Dibayar oleh'})</label>
      <SignaturePad onChange={setTtd} />
      <button
        className="btn gold"
        disabled={!ttd}
        style={{ marginTop: 8 }}
        onClick={() => run(() => api(`/api/tx/${tx.id}/ttd-cs`, { body: { ttd } }), beli ? 'Nota ditandatangani CS' : 'Nota ditandatangani — diteruskan ke Head Store')}
      >
        Tanda tangani nota
      </button>
    </div>
  );
}
