// SX-6b (docs/43 mục SX-6; docs/73): màn hình "Mức sẵn sàng hồ sơ thanh toán" — bảng các kỳ thanh toán đang mở: thiếu tài liệu gì,
// khâu nào, ai đang giữ, giữ bao lâu, quá hạn bao lâu; thời gian duyệt trung bình. MÁY CHỦ TÍNH TẤT CẢ (GET /muc-san-sang-ho-so),
// giao diện chỉ hiện và xếp theo thứ tự máy chủ trả. Không có số tiền nào.
// - Lọc theo dự án (?duAnId=). Dòng quá hạn tô đỏ VÀ có chữ "Quá hạn N ngày" (không chỉ dựa vào màu). Bấm số kỳ mở trang kỳ thanh toán.
// - Ngưỡng quá hạn là cấu hình (mặc định hợp lý, không phải quy định) — ghi chú của máy chủ hiện nguyên văn.
// Phần gói hồ sơ nghiệm thu (biên bản M3 chờ ký) tách sang việc SX-6c (cần máy chủ tính thêm).
import { useState } from 'react';
import { api } from '../api';
import { Status, useLoad } from '../components/common';
import { Breadcrumb, Card, DataTable, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, type Column } from '../components/ui';
import { formatDate } from '../format';
import { href } from '../router';

export interface ReadinessRow {
  kyId: string;
  duAn: { id: string; ma: string | null; ten: string | null };
  hopDong: { id: string; so: string; chieu: string };
  soKy: number;
  tuNgay: string | null;
  denNgay: string | null;
  trangThai: string;
  khau: string;
  duHoSo: boolean;
  thieu: string[];
  soTaiLieuBatBuoc: number;
  dangGiu: { vaiTro: string; nguoi: string[]; soNguoiKhac: number };
  batDauGiu: string | null;
  soNgayGiu: number;
  han: string | null;
  nguonHan: 'HAN_THANH_TOAN' | 'CAU_HINH' | null;
  quaHan: boolean;
  soNgayQuaHan: number;
}

interface Average {
  soNgay: number | null;
  soKy: number;
}

export interface ReadinessBoard {
  ngayTinh: string;
  cauHinh: { soNgayXetTrungBinh: number };
  tongHop: { tongKy: number; kyDuHoSo: number; kyThieuHoSo: number; kyQuaHan: number };
  trungBinh: { trinhDenDuyet: Average; guiDenChapNhan: Average; cuoiKyDenGui: Average };
  ky: ReadinessRow[];
  ghiChu: string;
}

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

/** "2,5 ngày (4 kỳ)" — số ngày máy chủ đã làm tròn một chữ số lẻ, chỉ để tham khảo. */
export function averageText(a: Average): string {
  return a.soNgay === null ? 'Chưa có số liệu' : `${String(a.soNgay).replace('.', ',')} ngày`;
}

export function holderText(h: ReadinessRow['dangGiu']): string {
  const names = h.nguoi.join(', ');
  const more = h.soNguoiKhac > 0 ? ` và ${h.soNguoiKhac} người khác` : '';
  return names ? `${names}${more}` : '—';
}

export function DossierReadinessPage() {
  const [projectId, setProjectId] = useState('');
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an').catch(() => [] as ProjectOption[]), []);
  const board = useLoad(() => api.get<ReadinessBoard>(`/muc-san-sang-ho-so${projectId ? `?duAnId=${projectId}` : ''}`), [projectId]);
  const columns: Column<ReadinessRow>[] = [
    {
      key: 'ky',
      header: 'Kỳ thanh toán',
      render: (r) => (
        <>
          <a href={href(`thanh-toan/${r.kyId}`)}>
            Kỳ {r.soKy} — HĐ {r.hopDong.so}
          </a>
          <div className="ui-chu-phu ui-chu-nho">
            {[r.duAn.ma, r.duAn.ten].filter(Boolean).join(' — ')}
            {r.denNgay && ` · đến ${formatDate(r.denNgay)}`}
          </div>
        </>
      ),
    },
    { key: 'khau', header: 'Khâu', render: (r) => r.khau },
    {
      key: 'thieu',
      header: 'Thiếu gì',
      wide: true,
      render: (r) =>
        r.thieu.length === 0 ? (
          <StatusBadge tone="dat">Đủ hồ sơ</StatusBadge>
        ) : (
          <>
            <StatusBadge tone="cho">
              Thiếu {r.thieu.length}/{r.soTaiLieuBatBuoc}
            </StatusBadge>
            <ul className="ui-ds-gon">
              {r.thieu.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </>
        ),
    },
    {
      key: 'giu',
      header: 'Ai đang giữ',
      wide: true,
      render: (r) => (
        <>
          <div>{holderText(r.dangGiu)}</div>
          <div className="ui-chu-phu ui-chu-nho">{r.dangGiu.vaiTro}</div>
        </>
      ),
    },
    { key: 'ngay', header: 'Giữ (ngày)', numeric: true, render: (r) => r.soNgayGiu },
    {
      key: 'han',
      header: 'Hạn',
      render: (r) => (
        <>
          {r.han ? formatDate(r.han) : 'Không xét'}
          {r.nguonHan === 'HAN_THANH_TOAN' && <div className="ui-chu-phu ui-chu-nho">hạn thanh toán kế toán ghi</div>}
          {r.quaHan && (
            <div>
              <StatusBadge tone="loi">Quá hạn {r.soNgayQuaHan} ngày</StatusBadge>
            </div>
          )}
        </>
      ),
    },
  ];
  return (
    <section>
      <Breadcrumb items={[{ label: 'Mức sẵn sàng hồ sơ' }]} />
      <PageHeader title="Mức sẵn sàng hồ sơ thanh toán" />
      <SelectInput label="Dự án" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
        <option value="">Tất cả dự án tôi được xem</option>
        {(projects.data ?? []).map((p) => (
          <option key={p.id} value={p.id}>
            {p.code} — {p.name}
          </option>
        ))}
      </SelectInput>
      <Status state={board}>
        {(b) => (
          <>
            <KpiRow>
              <Kpi label="Kỳ đang mở" value={b.tongHop.tongKy} />
              <Kpi label="Đủ hồ sơ" value={b.tongHop.kyDuHoSo} tone="dat" />
              <Kpi label="Thiếu hồ sơ" value={b.tongHop.kyThieuHoSo} tone={b.tongHop.kyThieuHoSo > 0 ? 'cho' : undefined} />
              <Kpi label="Quá hạn" value={b.tongHop.kyQuaHan} tone={b.tongHop.kyQuaHan > 0 ? 'loi' : undefined} />
            </KpiRow>
            <Card title="Các kỳ thanh toán đang mở">
              <DataTable
                caption="Mức sẵn sàng hồ sơ của các kỳ thanh toán đang mở"
                columns={columns}
                rows={b.ky}
                rowKey={(r) => r.kyId}
                rowTone={(r) => (r.quaHan ? 'loi' : undefined)}
                empty={{ title: 'Không có kỳ thanh toán nào đang mở.', hint: 'Kỳ đã chốt hoặc đã hủy không hiện trên bảng.' }}
              />
              <p className="ui-chu-phu ui-chu-nho">Xếp quá hạn nhiều nhất lên đầu, rồi thiếu nhiều tài liệu, rồi giữ lâu. Tính lúc {formatDate(b.ngayTinh)}.</p>
            </Card>
            <Card title={`Thời gian trung bình (${b.cauHinh.soNgayXetTrungBinh} ngày gần nhất, chỉ để tham khảo)`}>
              <KpiRow>
                <Kpi label="Trình → duyệt" value={averageText(b.trungBinh.trinhDenDuyet)} note={`${b.trungBinh.trinhDenDuyet.soKy} kỳ`} />
                <Kpi label="Gửi → được chấp nhận" value={averageText(b.trungBinh.guiDenChapNhan)} note={`${b.trungBinh.guiDenChapNhan.soKy} kỳ`} />
                <Kpi label="Cuối kỳ → gửi" value={averageText(b.trungBinh.cuoiKyDenGui)} note={`${b.trungBinh.cuoiKyDenGui.soKy} kỳ`} />
              </KpiRow>
            </Card>
            <Notice tone="tin" passive>
              {b.ghiChu}
            </Notice>
          </>
        )}
      </Status>
    </section>
  );
}
