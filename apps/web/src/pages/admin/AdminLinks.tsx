import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { NavLink, useNavigate } from 'react-router-dom';
import { setToken } from '../../api';
import { LOGO_URL } from '../../config';

const COUNTER = ['cs', 'admin', 'superadmin'];
const ADMIN = ['admin', 'superadmin'];
const ITEMS = [
  { to: '/admin', label: 'Konsol', icon: 'point_of_sale', end: true, roles: COUNTER },
  { to: '/admin/riwayat', label: 'Riwayat', icon: 'history', roles: [...COUNTER, 'headstore', 'checker', 'finance'] },
  { to: '/admin/kamera', label: 'Kamera', icon: 'videocam', roles: COUNTER },
  { to: '/headstore', label: 'Head Store', icon: 'verified_user', roles: ['headstore', ...ADMIN] },
  { to: '/finance', label: 'Finance', icon: 'payments', roles: ['finance', 'superadmin'] },
  { to: '/checker', label: 'Checker', icon: 'fact_check', roles: ['checker', 'headstore', ...ADMIN] },
  { to: '/edge', label: 'Edge', icon: 'router', roles: ADMIN },
  { to: '/admin/pengaturan', label: 'Pengaturan', icon: 'settings', roles: ADMIN },
];
/** One-page roles: nothing to switch to, so no menu (the logout button stays). Every role has Riwayat now. */
const NO_MENU: string[] = [];

/**
 * Staff/admin navigation: a floating menu at the bottom of the screen (see .appnav in styles.css),
 * rendered into <body> so the glass app bar (backdrop-filter) never traps its fixed position.
 * The logout button stays in the top app bar.
 */
export default function AdminLinks({ role }: { role?: string }) {
  const nav = useNavigate();
  const menu = !NO_MENU.includes(role ?? '');
  // Page layout for screens with this menu hangs on html/body.has-appnav. A class, not
  // body:has(.appnav): the WebView on Huawei tablets (no Google services) and older Android does not
  // support :has(), and every rule using it would be dropped there.
  useEffect(() => {
    document.documentElement.classList.add('has-appnav');
    document.body.classList.add('has-appnav');
    return () => {
      document.documentElement.classList.remove('has-appnav');
      document.body.classList.remove('has-appnav');
    };
  }, []);
  useEffect(() => {
    document.body.classList.toggle('no-menu', !menu);
    return () => document.body.classList.remove('no-menu');
  }, [menu]);
  return (
    <>
      <button
        type="button"
        className="icon-btn on-dark"
        title="Keluar"
        aria-label="Keluar"
        onClick={() => {
          setToken(null);
          nav('/admin/login');
        }}
      >
        <span className="ms">logout</span>
      </button>
      {menu && createPortal(
      <nav className="appnav" aria-label="Menu petugas">
        {/* tablet/laptop: the sidebar runs full height, logo on top like an iPad app */}
        <div className="appnav-brand">
          <img src={LOGO_URL} alt="Raja Emas Indonesia" />
        </div>
        <div className="appnav-title">Menu</div>
        {ITEMS.filter((i) => i.roles.includes(role ?? 'cs')).map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end} className="appnav-item">
            <span className="appnav-ind">
              <span className="ms">{i.icon}</span>
            </span>
            <span className="appnav-label">{i.label}</span>
          </NavLink>
        ))}
      </nav>,
        document.body,
      )}
    </>
  );
}
