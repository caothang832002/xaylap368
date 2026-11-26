import { useEffect, useState } from 'react';
import { fetchHealth } from './api';

type ServerState =
  | { kind: 'dang-kiem-tra' }
  | { kind: 'ok' }
  | { kind: 'loi'; message: string };

export function App({ loadHealth = fetchHealth }: { loadHealth?: typeof fetchHealth }) {
  const [server, setServer] = useState<ServerState>({ kind: 'dang-kiem-tra' });

  useEffect(() => {
    let cancelled = false;
    loadHealth()
      .then(() => !cancelled && setServer({ kind: 'ok' }))
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : 'Lỗi không xác định.';
        setServer({ kind: 'loi', message });
      });
    return () => {
      cancelled = true;
    };
  }, [loadHealth]);

  return (
    <main className="khung">
      <h1>Xây lắp 368 — Phần mềm quản trị</h1>
      <p>Phân hệ M1: Dự án, hợp đồng, tạm ứng, tiền giữ lại, bảo lãnh (đang xây dựng).</p>
      <p role="status">
        {server.kind === 'dang-kiem-tra' && 'Đang kiểm tra kết nối máy chủ…'}
        {server.kind === 'ok' && 'Máy chủ và cơ sở dữ liệu: hoạt động bình thường.'}
        {server.kind === 'loi' && `Không kết nối được máy chủ: ${server.message}`}
      </p>
    </main>
  );
}
