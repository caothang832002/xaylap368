// Màn hình 6.5: bảng nhắc hạn (bảo lãnh, chứng chỉ chỉ huy trưởng, nhật ký thi công chờ xác nhận) theo các mốc cấu hình.
import { api } from '../api';
import { Badge, Status, useLoad } from '../components/common';
import { formatDate } from '../format';

interface Board {
  mocNgay: number[];
  muc: {
    loai: 'BAO_LANH' | 'CHUNG_CHI' | 'NHAT_KY';
    id: string;
    moTa: string;
    hetHan: string;
    muc: { kind: 'QUA_HAN'; daysLeft: number } | { kind: 'MOC'; moc: number; daysLeft: number };
  }[];
}

export function RemindersPage() {
  const board = useLoad(() => api.get<Board>('/nhac-han'), []);
  return (
    <section>
      <h1>Nhắc hạn</h1>
      <Status state={board}>
        {(b) => (
          <>
            <p className="muted">Mốc nhắc: {b.mocNgay.join(', ')} ngày trước hạn.</p>
            {b.muc.length === 0 ? (
              <p>Không có hạn nào cần nhắc.</p>
            ) : (
              <ul className="cards">
                {b.muc.map((m) => (
                  <li key={`${m.loai}-${m.id}`} className={`card ${m.muc.kind === 'QUA_HAN' ? 'card-bad' : ''}`}>
                    {m.muc.kind === 'QUA_HAN' ? <Badge code="HET_HAN" /> : <Badge code="CANH_BAO" />} {m.moTa} — hết hạn {formatDate(m.hetHan)} (
                    {m.muc.kind === 'QUA_HAN' ? `quá hạn ${-m.muc.daysLeft} ngày` : `còn ${m.muc.daysLeft} ngày, mốc ${m.muc.moc} ngày`})
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Status>
    </section>
  );
}
