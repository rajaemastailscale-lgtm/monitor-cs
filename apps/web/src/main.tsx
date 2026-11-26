import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import './styles.css';

// Two sides, loaded separately so the customer tablet never downloads staff code.
// Admin / petugas
const Login = lazy(() => import('./pages/admin/Login'));
const Console = lazy(() => import('./pages/admin/Console'));
const Riwayat = lazy(() => import('./pages/admin/Riwayat'));
const Pengaturan = lazy(() => import('./pages/admin/Pengaturan'));
const Kamera = lazy(() => import('./pages/admin/Kamera'));
// Customer (no login: tablet uses the counter token in the URL, documents use signed links)
const Home = lazy(() => import('./pages/customer/Home'));
const Tablet = lazy(() => import('./pages/customer/Tablet'));
const Laporan = lazy(() => import('./pages/customer/Laporan'));
const Nota = lazy(() => import('./pages/customer/Nota'));

function LegacyTablet() {
  const { token } = useParams();
  return <Navigate to={`/tablet/${token}`} replace />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Suspense fallback={null}>
        <Routes>
          <Route path="/admin/login" element={<Login />} />
          <Route path="/admin" element={<Console />} />
          <Route path="/admin/riwayat" element={<Riwayat />} />
          <Route path="/admin/pengaturan" element={<Pengaturan />} />
          <Route path="/admin/kamera" element={<Kamera />} />

          <Route path="/" element={<Home />} />
          <Route path="/tablet/:token" element={<Tablet />} />
          <Route path="/tampilan/:token" element={<LegacyTablet />} />
          <Route path="/laporan/:slug" element={<Laporan />} />
          <Route path="/nota/:slug" element={<Nota />} />

          <Route path="/admin/*" element={<Navigate to="/admin" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  </StrictMode>,
);
