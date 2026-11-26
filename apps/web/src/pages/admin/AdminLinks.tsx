import { NavLink, useNavigate } from 'react-router-dom';
import { setToken } from '../../api';

/** Navigation for the staff/admin side. */
export default function AdminLinks({ role }: { role?: string }) {
  const nav = useNavigate();
  const style = ({ isActive }: { isActive: boolean }) => ({
    color: isActive ? '#fff' : 'var(--gold-2)',
    fontWeight: isActive ? 700 : 500,
    marginLeft: 12,
  });
  return (
    <span style={{ fontSize: 13 }}>
      <NavLink to="/admin" end style={style}>
        Konsol
      </NavLink>
      <NavLink to="/admin/riwayat" style={style}>
        Riwayat
      </NavLink>
      <NavLink to="/admin/kamera" style={style}>
        Kamera
      </NavLink>
      {role !== 'cs' && (
        <NavLink to="/admin/pengaturan" style={style}>
          Pengaturan
        </NavLink>
      )}
      <a
        href="#"
        style={{ color: 'var(--gold-2)', marginLeft: 12 }}
        onClick={(e) => {
          e.preventDefault();
          setToken(null);
          nav('/admin/login');
        }}
      >
        Keluar
      </a>
    </span>
  );
}
