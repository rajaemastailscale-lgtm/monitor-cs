import { useEffect, useState } from 'react';
import { api, setToken } from '../api';

/**
 * Nama cabang di app bar. Untuk admin pusat (superadmin) menjadi pilihan cabang: memilih cabang
 * menerbitkan sesi baru untuk cabang itu lalu memuat ulang halaman.
 */
export default function BranchSwitch({ role, nama }: { role?: string; nama: string }) {
  const [list, setList] = useState<{ current: string; branches: { id: string; nama: string }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (role === 'superadmin') api<typeof list>('/api/admin/branches').then(setList).catch(() => {});
  }, [role]);
  if (role !== 'superadmin' || !list) return <>{nama}</>;
  return (
    <select
      className="branch-switch"
      value={list.current}
      disabled={busy}
      title="Admin pusat: pilih cabang"
      onChange={async (e) => {
        setBusy(true);
        try {
          const r = await api<{ token: string }>('/api/admin/branch', { body: { branchId: e.target.value } });
          setToken(r.token);
          localStorage.removeItem('re_counter');
          location.reload();
        } catch (err: any) {
          alert(err.message);
          setBusy(false);
        }
      }}
    >
      {list.branches.map((b) => (
        <option key={b.id} value={b.id}>
          {b.nama.replace(/^RAJA EMAS\s*-\s*/i, '')}
        </option>
      ))}
    </select>
  );
}
