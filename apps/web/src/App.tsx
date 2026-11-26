import { useEffect, useState } from 'react';

type HealthStatus = { ung_dung: string; co_so_du_lieu: string; phien_ban: string };
type LoadState = { kind: 'dang_tai' } | { kind: 'ok'; data: HealthStatus } | { kind: 'loi' };

export function App() {
  const [state, setState] = useState<LoadState>({ kind: 'dang_tai' });

  useEffect(() => {
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: HealthStatus) => setState({ kind: 'ok', data }))
      .catch(() => setState({ kind: 'loi' }));
  }, []);

  return (
    <main className="khung">
      <h1>Phần mềm quản trị Xây lắp 368</h1>
      <p>Bản khung của giai đoạn 1. Các màn hình hợp đồng, tạm ứng, bảo lãnh sẽ có từ việc 9.</p>
      <section aria-label="Tình trạng hệ thống">
        <h2>Tình trạng hệ thống</h2>
        {state.kind === 'dang_tai' && <p>Đang kiểm tra…</p>}
        {state.kind === 'loi' && <p className="loi">Không kết nối được máy chủ.</p>}
        {state.kind === 'ok' && (
          <ul>
            <li>Máy chủ: {state.data.ung_dung === 'chay' ? 'đang chạy' : 'lỗi'}</li>
            <li>Cơ sở dữ liệu: {state.data.co_so_du_lieu === 'ket_noi' ? 'đã kết nối' : 'chưa kết nối'}</li>
            <li>Phiên bản: {state.data.phien_ban}</li>
          </ul>
        )}
      </section>
    </main>
  );
}
