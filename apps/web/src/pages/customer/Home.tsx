import { Navigate } from 'react-router-dom';

export const TABLET_KEY = 're_tablet_token';

/**
 * The customer side only runs on the tablet at the CS desk.
 * Paired before → straight back to its counter; otherwise a CS signs in and picks the counter.
 */
export default function Home() {
  const token = localStorage.getItem(TABLET_KEY);
  return <Navigate to={token ? `/tablet/${token}` : '/tablet'} replace />;
}
