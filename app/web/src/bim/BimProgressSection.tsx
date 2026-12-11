// SX-9 (docs/73): tô màu tiến độ trên mô hình IFC theo trạng thái cấu kiện và bóc khối lượng đã nghiệm thu từ mô hình để đối chiếu.
// Giao diện không tự tính trạng thái hay khối lượng: máy chủ trả trạng thái, màu và số (chuỗi 4 chữ số lẻ). Số từ mô hình chỉ để
// đối chiếu, không thay số nghiệm thu. Chỉ dùng bộ thành phần app/web/src/components/ui (docs/60).
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Card, CheckInput, DataTable, DateInput, Notice, type Column } from '../components/ui';
import { formatQuantity, formatRateBp } from '../format';
import { ELEMENT_STATE_LABELS, type ElementState } from '../../../server/src/bim/bim-progress';

export interface ProgressTaskBrief { id: string; ten: string; tienDo: string; trangThai: ElementState; tyLeThucTePhanVan: number }
export interface ProgressElement { expressId: number; globalId: string | null; trangThai: ElementState; mau: string; congViec: ProgressTaskBrief[] }
export interface ModelProgress {
  id: string;
  ngay: string;
  ghiChu: string;
  chuThich: { trangThai: ElementState; nhan: string; mau: string; soPhanTu: number }[];
  phanTu: ProgressElement[];
}
export interface TakeoffGroup { loaiIfc: string; tenKhoiLuong: string; loai: string; donVi: string; soPhanTu: number; soPhanTuDaNghiemThu: number; toanMoHinh: string; daGanTienDo: string; daNghiemThu: string }
export interface TakeoffTask {
  congViecId: string;
  ten: string;
  tienDo: string;
  trangThai: ElementState;
  soPhanTu: number;
  khoiLuongMoHinh: { tenKhoiLuong: string; loai: string; donVi: string; soPhanTu: number; tong: string }[];
  dongBoq: { dongBoqKey: string; maDong: string | null; noiDung: string | null; donVi: string | null; keHoach: string; daNghiemThu: string }[];
}
export interface ModelTakeoff { id: string; ngay: string; ghiChu: string; cachChia: string; coKhoiLuong: boolean; canhBao: string[]; nhom: TakeoffGroup[]; theoCongViec: TakeoffTask[] }

/** Bảng màu cho bộ xem: expressId → màu. Chỉ cấu kiện đã gắn tiến độ; còn lại bộ xem tô xám nhạt. */
export function colorMapOf(progress: ModelProgress): Map<number, string> {
  return new Map(progress.phanTu.map((e) => [e.expressId, e.mau]));
}

function Swatch({ color }: { color: string }) {
  return <span aria-hidden="true" style={{ display: 'inline-block', width: '0.9em', height: '0.9em', borderRadius: 3, background: color, marginRight: 6, verticalAlign: 'middle' }} />;
}

const stateText = (state: ElementState) => ELEMENT_STATE_LABELS[state] ?? state;

export function BimProgressSection({ modelId, onColors }: { modelId: string; onColors: (colors: Map<number, string> | null) => void }) {
  const [day, setDay] = useState('');
  const [painted, setPainted] = useState(false);
  const [takeoff, setTakeoff] = useState<ModelTakeoff | null>(null);
  const query = day ? `?ngay=${day}` : '';
  const progress = useLoad(() => api.get<ModelProgress>(`/mo-hinh/${modelId}/tien-do${query}`), [modelId, query]);

  const elementColumns: Column<ProgressElement>[] = [
    { key: 'phan-tu', header: 'Cấu kiện', render: (e) => `#${e.expressId}${e.globalId ? ` (${e.globalId})` : ''}` },
    { key: 'trang-thai', header: 'Trạng thái', render: (e) => (<><Swatch color={e.mau} />{stateText(e.trangThai)}</>) },
    { key: 'cong-viec', header: 'Công việc tiến độ', wide: true, render: (e) => e.congViec.map((t) => `${t.ten} — ${t.tienDo} (${formatRateBp(t.tyLeThucTePhanVan)}, ${stateText(t.trangThai)})`).join('; ') },
  ];
  const groupColumns: Column<TakeoffGroup>[] = [
    { key: 'loai', header: 'Loại cấu kiện', render: (g) => g.loaiIfc },
    { key: 'ten', header: 'Khối lượng', render: (g) => g.tenKhoiLuong },
    { key: 'don-vi', header: 'Đơn vị', render: (g) => g.donVi },
    { key: 'so', header: 'Số cấu kiện', numeric: true, render: (g) => g.soPhanTu.toLocaleString('vi-VN') },
    { key: 'toan', header: 'Toàn mô hình', numeric: true, render: (g) => formatQuantity(g.toanMoHinh) },
    { key: 'gan', header: 'Đã gắn tiến độ', numeric: true, render: (g) => formatQuantity(g.daGanTienDo) },
    { key: 'nt', header: 'Đã nghiệm thu', numeric: true, render: (g) => `${formatQuantity(g.daNghiemThu)} (${g.soPhanTuDaNghiemThu} cấu kiện)` },
  ];
  const taskColumns: Column<TakeoffTask>[] = [
    { key: 'viec', header: 'Công việc', wide: true, render: (t) => `${t.ten} — ${t.tienDo}` },
    { key: 'trang-thai', header: 'Trạng thái', render: (t) => stateText(t.trangThai) },
    { key: 'mo-hinh', header: 'Khối lượng từ mô hình', wide: true, render: (t) => (t.khoiLuongMoHinh.length ? t.khoiLuongMoHinh.map((q) => `${q.tenKhoiLuong}: ${formatQuantity(q.tong)} ${q.donVi}`).join('; ') : '—') },
    { key: 'boq', header: 'Dòng BOQ: kế hoạch / đã nghiệm thu', wide: true, render: (t) => (t.dongBoq.length ? t.dongBoq.map((l) => `${l.maDong ?? l.noiDung ?? 'Dòng BOQ'}: ${formatQuantity(l.keHoach)} / ${formatQuantity(l.daNghiemThu)}${l.donVi ? ` ${l.donVi}` : ''}`).join('; ') : '—') },
  ];

  return (
    <>
      <Card title="Tiến độ trên mô hình">
        <DateInput label="Xem tại ngày" value={day} onChange={(event) => setDay(event.target.value)} hint="Để trống là hôm nay." />
        <Status state={progress}>
          {(data) => (
            <>
              <Notice passive>{data.ghiChu}</Notice>
              <ul aria-label="Chú thích màu tiến độ">
                {data.chuThich.map((item) => (
                  <li key={item.trangThai}>
                    <Swatch color={item.mau} />
                    {item.nhan}: {item.soPhanTu.toLocaleString('vi-VN')} cấu kiện
                  </li>
                ))}
              </ul>
              <CheckInput
                checked={painted}
                onChange={(event) => {
                  setPainted(event.target.checked);
                  onColors(event.target.checked ? colorMapOf(data) : null);
                }}
              >
                Tô màu theo tiến độ trên bộ xem 3D
              </CheckInput>
              {data.phanTu.length ? (
                <DataTable caption="Cấu kiện đã gắn tiến độ" columns={elementColumns} rows={data.phanTu} rowKey={(e) => String(e.expressId)} />
              ) : (
                <Notice passive>Chưa có cấu kiện nào gắn công việc tiến độ. Chọn phần tử rồi bấm Gắn tiến độ ở trên.</Notice>
              )}
            </>
          )}
        </Status>
      </Card>
      <Card title="Bóc khối lượng từ mô hình (để đối chiếu)">
        <ActionButton action={async () => setTakeoff(await api.get<ModelTakeoff>(`/mo-hinh/${modelId}/boc-khoi-luong${query}`))}>Bóc khối lượng</ActionButton>
        {takeoff && (
          <>
            <Notice tone="cho">{takeoff.ghiChu}</Notice>
            {takeoff.canhBao.map((text) => (
              <Notice key={text} tone="cho">{text}</Notice>
            ))}
            {takeoff.nhom.length > 0 && <DataTable caption="Khối lượng theo loại cấu kiện" columns={groupColumns} rows={takeoff.nhom} rowKey={(g) => `${g.loaiIfc}|${g.loai}|${g.tenKhoiLuong}`} />}
            {takeoff.theoCongViec.length > 0 && <DataTable caption="Đối chiếu theo công việc tiến độ" columns={taskColumns} rows={takeoff.theoCongViec} rowKey={(t) => t.congViecId} />}
          </>
        )}
      </Card>
    </>
  );
}
