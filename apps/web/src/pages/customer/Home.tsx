import { Navigate } from 'react-router-dom';
import { LOGO_URL } from '../../config';

export const TABLET_KEY = 're_tablet_token';

/**
 * The customer side only runs on the tablet at the CS desk (no login).
 * If this tablet was paired before, go straight back to its counter view.
 */
export default function Home() {
  const token = localStorage.getItem(TABLET_KEY);
  if (token) return <Navigate to={`/tablet/${token}`} replace />;
  return (
    <div className="display">
      <div className="idle" style={{ padding: 24 }}>
        <div style={{ maxWidth: 480 }}>
          <img className="logo" src={LOGO_URL} alt="Raja Emas Indonesia" />
          <h2>Tablet belum terhubung ke counter</h2>
          <p style={{ opacity: 0.8, lineHeight: 1.6 }}>
            Admin: buka <b>/admin/pengaturan</b>, lalu buka <b>link tablet pelanggan</b> counter ini di tablet. Setelah itu tablet akan selalu
            kembali ke counter tersebut.
          </p>
        </div>
      </div>
    </div>
  );
}
