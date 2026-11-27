// Màn hình 6.5: bảng nhắc hạn (bảo lãnh, chứng chỉ chỉ huy trưởng, nhật ký thi công chờ xác nhận) theo các mốc cấu hình.
// GD-2 (docs/60): dùng bộ thành phần chung — đầu trang, ô số liệu, bảng, ô trống.
import { BellRing, CalendarClock, TriangleAlert } from 'lucide-react';
import { api } from '../api';
import { Status, useLoad } from '../components/common';
import { DataTable, Kpi, KpiRow, PageHeader, StatusBadge, type Column } from '../components/ui';
import { formatDate } from '../format';

interface Item {
  loai: 'BAO_LANH' | 'CHUNG_CHI' | 'NHAT_KY' | 'THANH_TOAN' | 'HOA_DON' | 'DE_TRINH' | 'HOI_DAP' | 'TON_TAI' | 'BAO_HIEM' | 'KIEM_DINH' | 'BAO_HANH' | 'SUA_CHUA_BAO_HANH' | 'TON_TAI_NGHIEM_THU';
  id: string;
  moTa: string;
  hetHan: string;
  muc: { kind: 'QUA_HAN'; daysLeft: number } | { kind: 'MOC'; moc: number; daysLeft: number };
}

interface Board {
  mocNgay: number[];
  muc: Item[];
}

const KIND: Record<Item['loai'], string> = { BAO_LANH: 'Bảo lãnh', CHUNG_CHI: 'Chứng chỉ', NHAT_KY: 'Nhật ký', THANH_TOAN: 'Thanh toán', HOA_DON: 'Hóa đơn', DE_TRINH: 'Đề trình', HOI_DAP: 'Hỏi đáp kỹ thuật', TON_TAI: 'Tồn tại', BAO_HIEM: 'Bảo hiểm', KIEM_DINH: 'Kiểm định thiết bị', BAO_HANH: 'Bảo hành', SUA_CHUA_BAO_HANH: 'Sửa chữa bảo hành', TON_TAI_NGHIEM_THU: 'Tồn tại nghiệm thu' }; // M10-1: ba loại cuối

const columns: Column<Item>[] = [
  { key: 'muc', header: 'Mức', render: (m) => (m.muc.kind === 'QUA_HAN' ? <StatusBadge tone="loi">Hết hạn</StatusBadge> : <StatusBadge tone="cho">Cảnh báo</StatusBadge>) },
  { key: 'loai', header: 'Loại', render: (m) => KIND[m.loai] },
  { key: 'moTa', header: 'Nội dung', wide: true, render: (m) => m.moTa },
  { key: 'hetHan', header: 'Hết hạn', render: (m) => `hết hạn ${formatDate(m.hetHan)}` },
  { key: 'con', header: 'Còn lại', render: (m) => (m.muc.kind === 'QUA_HAN' ? `quá hạn ${-m.muc.daysLeft} ngày` : `còn ${m.muc.daysLeft} ngày, mốc ${m.muc.moc} ngày`) },
];

export function RemindersPage() {
  const board = useLoad(() => api.get<Board>('/nhac-han'), []);
  return (
    <section>
      <PageHeader title="Nhắc hạn" />
      <Status state={board}>
        {(b) => {
          const overdue = b.muc.filter((m) => m.muc.kind === 'QUA_HAN').length;
          return (
            <>
              <KpiRow>
                <Kpi label="Đã quá hạn" value={overdue} tone={overdue ? 'loi' : 'dat'} icon={<TriangleAlert />} />
                <Kpi label="Sắp đến hạn" value={b.muc.length - overdue} tone={b.muc.length - overdue ? 'cho' : 'dat'} icon={<CalendarClock />} />
                <Kpi label="Mốc nhắc" value={`${b.mocNgay.join(', ')} ngày`} note="trước hạn" tone="tin" icon={<BellRing />} />
              </KpiRow>
              <p className="ui-chu-phu">Mốc nhắc: {b.mocNgay.join(', ')} ngày trước hạn.</p>
              <DataTable
                caption="Các hạn cần nhắc"
                columns={columns}
                rows={b.muc}
                rowKey={(m) => `${m.loai}-${m.id}`}
                rowTone={(m) => (m.muc.kind === 'QUA_HAN' ? 'loi' : undefined)}
                empty={{ title: 'Không có hạn nào cần nhắc.', hint: 'Bảo lãnh, chứng chỉ và nhật ký chờ xác nhận sẽ hiện ở đây khi đến mốc nhắc.' }}
              />
            </>
          );
        }}
      </Status>
    </section>
  );
}
