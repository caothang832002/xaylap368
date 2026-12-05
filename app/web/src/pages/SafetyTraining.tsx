// M23-10b (docs/56 mục 3.6, 4.6, 6.1; kiểm thử M23 số 11 phần giao diện): thẻ Huấn luyện – Thẻ của trang An toàn.
// - Bảng người đang ở dự án tại ngày xem × trạng thái: đã phổ biến nội quy, nhóm đối tượng, thẻ còn hạn đến, đủ điều kiện chung và theo
//   từng loại việc nguy hiểm; lọc "thiếu" / "sắp hết hạn". Một lần gọi máy chủ cho cả bảng (máy chủ tính sẵn, không gọi từng người).
// - "Thiếu" và "Đủ điều kiện" CHỈ là cảnh báo (PL-67, CHUA-DOI-CHIEU); chưa có yêu cầu nào thì ghi "chưa có quy định được nhập".
// - In thẻ an toàn khổ thẻ (85,6 × 54 mm) bằng trình duyệt: QR chỉ chứa mã ngẫu nhiên của thẻ (không họ tên, không số giấy tờ); họ tên in
//   bằng chữ. Thẻ chưa có mã thì người phụ trách bấm "Cấp mã QR" trước. Nút in chỉ hiện khi có HUAN_LUYEN_AT_SUA; máy chủ kiểm lại.
// - Phạm vi do máy chủ quyết (đội trưởng chỉ thấy tổ mình là tổ trưởng).
import { useState } from 'react';
import { api, ApiError } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Button, DataTable, DateInput, Dialog, FormActions, Kpi, KpiRow, Notice, QrCode, SelectInput, StatusBadge, type Column } from '../components/ui';
import { formatDate } from '../format';
import { vnToday } from '../safety/model';
import { cardValidText, daysLeftText, ELIGIBILITY_TEXT, ELIGIBILITY_TONE, TRAINING_FILTERS, type EligibilityState } from '../safety/desk-model';

interface RosterCard { id: string; loai: string; tenLoai: string; so: string | null; ngayHetHan: string | null; conHan: boolean; coMaQr: boolean }
export interface RosterRow {
  khoa: string;
  congNhanId: string | null;
  nhanVienId: string | null;
  hoTen: string;
  loai: 'CONG_NHAN' | 'NHAN_VIEN';
  toDoiId: string | null;
  nhomId: string | null;
  daPhoBienNoiQuy: boolean;
  the: RosterCard[];
  theConHanDen: string | null;
  theKhongThoiHan: boolean;
  sapHetHan: { loai: string; tenLoai: string; hetHan: string; conNgay: number }[];
  duDieuKienChung: EligibilityState;
  loaiViec: Record<string, EligibilityState>;
  thieu: string[];
}
export interface Roster {
  duAnId: string;
  ngay: string;
  loc: string | null;
  chiToMinh: boolean;
  soNgayBaoTruoc: number;
  loaiViec: { id: string; ma: string; ten: string }[];
  toDoi: { id: string; ma: string; ten: string }[];
  nhom: { id: string; ma: string; ten: string }[];
  tong: number;
  soThieu: number;
  soSapHetHan: number;
  coYeuCau: boolean;
  ghiChu: string | null;
  nguoi: RosterRow[];
}
interface PrintData { chungChiId: string; hoTen: string; to: string | null; tenLoai: string; so: string | null; ngayCap: string | null; ngayHetHan: string | null; conHan: boolean; maQr: string }

function Eligible({ state }: { state: EligibilityState | undefined }) {
  const s = state ?? 'CHUA_CO_YEU_CAU';
  return <StatusBadge tone={ELIGIBILITY_TONE[s]}>{ELIGIBILITY_TEXT[s]}</StatusBadge>;
}

export function TrainingTab({ projectId, canEdit, today = vnToday() }: { projectId: string; canEdit: boolean; today?: string }) {
  const [day, setDay] = useState(today);
  const [filter, setFilter] = useState('');
  const [printing, setPrinting] = useState<{ card: RosterCard; hoTen: string } | null>(null);
  const state = useLoad(
    () => api.get<Roster>(`/du-an/${projectId}/an-toan/huan-luyen?ngay=${day}${filter ? `&loc=${filter}` : ''}`),
    [projectId, day, filter],
  );
  return (
    <>
      <div className="ui-thanh">
        <DateInput label="Ngày xem" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
        <SelectInput label="Lọc" value={filter} onChange={(e) => setFilter(e.target.value)}>
          {TRAINING_FILTERS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </SelectInput>
      </div>
      <Status state={state}>
        {(d) => {
          const crewName = (id: string | null) => (id ? d.toDoi.find((c) => c.id === id)?.ten ?? 'Tổ chưa rõ' : '—');
          const groupName = (id: string | null) => (id ? d.nhom.find((g) => g.id === id)?.ten ?? '—' : 'Chưa xếp nhóm');
          const columns: Column<RosterRow>[] = [
            { key: 'ten', header: 'Họ tên', wide: true, render: (r) => <>{r.hoTen}<div className="ui-chu-phu ui-chu-nho">{r.loai === 'CONG_NHAN' ? 'Công nhân' : 'Nhân viên'}</div></> },
            { key: 'to', header: 'Tổ', render: (r) => crewName(r.toDoiId) },
            { key: 'nhom', header: 'Nhóm đối tượng', render: (r) => groupName(r.nhomId) },
            { key: 'nq', header: 'Phổ biến nội quy', render: (r) => (r.daPhoBienNoiQuy ? <StatusBadge tone="dat">Đã phổ biến</StatusBadge> : <StatusBadge tone="loi">Chưa</StatusBadge>) },
            {
              key: 'the', header: 'Thẻ còn hạn đến', render: (r) => (
                <>
                  {cardValidText(r, formatDate)}
                  {r.sapHetHan.map((s) => <div key={s.loai}><StatusBadge tone="cho">{s.tenLoai}: {daysLeftText(s.conNgay)}</StatusBadge></div>)}
                </>
              ),
            },
            { key: 'chung', header: 'Đủ điều kiện chung', render: (r) => <Eligible state={r.duDieuKienChung} /> },
            ...d.loaiViec.map((w): Column<RosterRow> => ({ key: `lv-${w.id}`, header: w.ten, render: (r) => <Eligible state={r.loaiViec[w.id]} /> })),
            { key: 'thieu', header: 'Thiếu', wide: true, render: (r) => (r.thieu.length ? <ul className="ui-danh-sach-gon">{r.thieu.map((t) => <li key={t}>{t}</li>)}</ul> : '') },
            ...(canEdit
              ? [{
                  key: 'in', header: 'In thẻ', render: (r: RosterRow) => (
                    r.the.filter((c) => c.conHan).map((c) => (
                      <div key={c.id}><Button variant="phu" small onClick={() => setPrinting({ card: c, hoTen: r.hoTen })}>In {c.tenLoai}</Button></div>
                    ))
                  ),
                }]
              : []),
          ];
          return (
            <>
              <KpiRow>
                <Kpi label="Người đang ở dự án" value={d.tong} note={`ngày ${formatDate(d.ngay)}`} />
                <Kpi label="Thiếu" value={d.soThieu} tone={d.soThieu ? 'loi' : undefined} note="chưa phổ biến nội quy hoặc thiếu chứng chỉ" onClick={() => setFilter('thieu')} />
                <Kpi label="Sắp hết hạn" value={d.soSapHetHan} tone={d.soSapHetHan ? 'cho' : undefined} note={`trong ${d.soNgayBaoTruoc} ngày tới`} onClick={() => setFilter('sap-het-han')} />
              </KpiRow>
              {d.ghiChu && <Notice tone="tin" passive>{d.ghiChu}</Notice>}
              {d.chiToMinh && <Notice tone="tin" passive>Bạn đang xem người của tổ mình phụ trách.</Notice>}
              <p className="ui-chu-phu ui-chu-nho">Chỉ là cảnh báo theo quy tắc {`PL-67`} (chưa đối chiếu văn bản gốc): không chặn chấm công hay vào cổng. Cột loại việc nguy hiểm cho biết đã đủ chứng chỉ để giao việc đó hay chưa, không tính vào "Thiếu".</p>
              <DataTable
                caption="Người đang ở dự án và trạng thái huấn luyện"
                rowKey={(r) => r.khoa}
                rows={d.nguoi}
                columns={columns}
                rowTone={(r) => (r.thieu.length ? 'loi' : undefined)}
                empty={{ title: filter ? 'Không có người nào khớp bộ lọc.' : 'Chưa có ai được điều động về dự án vào ngày này.' }}
              />
            </>
          );
        }}
      </Status>
      {printing && <PrintCardDialog card={printing.card} hoTen={printing.hoTen} onClose={() => setPrinting(null)} />}
    </>
  );
}

/** Hộp in thẻ: lấy dữ liệu in (máy chủ ghi vết thao tác), chưa có mã QR thì cấp mã trước. */
export function PrintCardDialog({ card, hoTen, onClose }: { card: RosterCard; hoTen: string; onClose: () => void }) {
  const [version, setVersion] = useState(0);
  const state = useLoad(async () => {
    try {
      return await api.get<PrintData>(`/an-toan/chung-chi/${card.id}/in-the`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) return null; // chưa có mã QR
      throw e;
    }
  }, [card.id, version]);
  const print = () => {
    document.body.classList.add('ui-dang-in-the');
    try {
      window.print();
    } finally {
      document.body.classList.remove('ui-dang-in-the');
    }
  };
  return (
    <Dialog
      open
      title={`In thẻ an toàn — ${hoTen}`}
      onClose={onClose}
      footer={<FormActions>{state.data && <Button onClick={print}>In thẻ</Button>}<Button variant="phu" onClick={onClose}>Đóng</Button></FormActions>}
    >
      {state.loading && !state.data ? <p className="ui-chu-phu">Đang tải…</p> : state.error ? <Notice tone="loi">{state.error}</Notice> : !state.data ? (
        <>
          <Notice tone="cho">Thẻ chưa có mã QR. Cấp mã để in; mã chỉ là chuỗi ngẫu nhiên, không chứa họ tên.</Notice>
          <ActionButton action={() => api.post(`/an-toan/chung-chi/${card.id}/qr`, {})} onDone={() => setVersion((v) => v + 1)}>Cấp mã QR</ActionButton>
        </>
      ) : (
        <>
          {!state.data.conHan && <Notice tone="loi">Thẻ đã hết hạn.</Notice>}
          <SafetyCard data={state.data} />
          <p className="ui-chu-phu ui-chu-nho">In khổ thẻ 85,6 × 54 mm. Thu hồi thẻ = cấp lại mã QR (mã cũ hết dùng ngay).</p>
        </>
      )}
    </Dialog>
  );
}

/** Thẻ an toàn khổ thẻ. QR = mã thẻ; mã in nhỏ bên dưới để gõ tay khi máy không quét được. */
export function SafetyCard({ data }: { data: PrintData }) {
  return (
    <div className="ui-the-an-toan" data-testid="the-an-toan">
      <div className="ui-the-an-toan-qr">
        <QrCode value={data.maQr} size={112} label="Mã QR của thẻ an toàn" />
        <code className="ui-the-an-toan-ma">{data.maQr}</code>
      </div>
      <div className="ui-the-an-toan-chu">
        <strong className="ui-the-an-toan-tieu-de">THẺ AN TOÀN</strong>
        <div className="ui-the-an-toan-ten">{data.hoTen}</div>
        {data.to && <div>Tổ: {data.to}</div>}
        <div>{data.tenLoai}{data.so ? ` · Số ${data.so}` : ''}</div>
        <div>Hạn đến: {data.ngayHetHan ? formatDate(data.ngayHetHan) : 'không thời hạn'}</div>
        <div className="ui-chu-nho">Xây lắp 368</div>
      </div>
    </div>
  );
}

