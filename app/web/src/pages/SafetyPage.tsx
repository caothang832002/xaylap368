// M23-9 (docs/56 mục 6.1, 6.4; kiểm thử M23 số 13 phần giao diện): trang An toàn của dự án trên máy tính — thẻ Tổng quan, Họp đầu ca,
// Kiểm tra, Môi trường, Tài liệu. M23-10 thêm thẻ Rủi ro – Giấy phép, Sự cố (SafetyRiskEvents.tsx); M23-10b thêm Huấn luyện – Thẻ (SafetyTraining.tsx).
// - Phạm vi và che do máy chủ quyết (lớp lọc dự án, đội trưởng chỉ thấy tổ mình, tài khoản ngoài theo cờ): trang chỉ hiển thị điều máy chủ trả,
//   máy chủ từ chối thì hiện lý do. Nút lập chỉ hiện khi có quyền, máy chủ vẫn kiểm lại.
// - Mọi quy tắc pháp lý của M23 chỉ CANH_BAO, CHUA-DOI-CHIEU: cảnh báo đầu trang là cảnh báo, không chặn.
// - Số liệu tiền không có ở đây; số thập phân (khối lượng chất thải, giá trị đo) giữ dạng chuỗi, cộng bằng số nguyên (desk-model.ts).
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, canDo, errorText, Status, useLoad, type Me } from '../components/common';
import {
  Button, ButtonLink, Card, ChartFrame, chartColorVar, CheckInput, DataTable, DateInput, Dialog, EmptyState, FormActions, Kpi, KpiRow, Notice, PageHeader, PagedDataTable,
  SelectInput, StatusBadge, Tabs, TextArea, TextInput, type Column,
} from '../components/ui';
import { formatDate } from '../format';
import { href } from '../router';
import { EventsTab, RiskPermitTab } from './SafetyRiskEvents';
import { TrainingTab } from './SafetyTraining';
import { remainingText, vnToday, EVENT_KIND_OPTIONS } from '../safety/model';
import {
  addDays, basisPointsText, CHECKLIST_GROUP_LABELS, CONFIRM_METHOD_LABELS, crewsNotBriefed, FREQUENCY_LABELS, isSafetyTab, monthLabel, monthsBackStart, ROUND_STATUS_LABELS,
  SAFETY_TAB_LABELS, SAFETY_TABS, SEVERITY_LABELS, shortDay, wasteByMonth, weekOf, type SafetyTab,
} from '../safety/desk-model';

type MeRow = Me & { id?: string };
interface Crew { id: string; ma: string; ten: string }

export function SafetyPage({ projectId, tab }: { projectId: string; tab: SafetyTab }) {
  const me = useLoad(() => api.get<MeRow>('/toi'), []);
  const active = isSafetyTab(tab) ? tab : 'tong-quan';
  const can = (p: string) => (me.data ? canDo(me.data, p, projectId) : false);
  return (
    <section>
      <PageHeader
        title="An toàn"
        actions={
          <>
            {can('HOP_AN_TOAN_LAP') && <ButtonLink variant="phu" href={href(`du-an/${projectId}/an-toan-hien-truong/hop-dau-ca`)}>Họp đầu ca</ButtonLink>}
            {can('SU_CO_BAO') && <ButtonLink variant="phu" href={href(`du-an/${projectId}/an-toan-hien-truong/su-co`)}>Báo sự cố</ButtonLink>}
          </>
        }
      />
      <Tabs label="Các phần của An toàn" active={active} items={SAFETY_TABS.map((t) => ({ id: t, label: SAFETY_TAB_LABELS[t], href: href(`du-an/${projectId}/an-toan/${t}`) }))} />
      {active === 'tong-quan' && <OverviewTab projectId={projectId} />}
      {active === 'hop-dau-ca' && <BriefingsTab projectId={projectId} />}
      {active === 'rui-ro' && <RiskPermitTab projectId={projectId} can={can} />}
      {active === 'su-co' && <EventsTab projectId={projectId} can={can} />}
      {active === 'huan-luyen' && <TrainingTab projectId={projectId} canEdit={can('HUAN_LUYEN_AT_SUA')} />}
      {active === 'kiem-tra' && <InspectionsTab projectId={projectId} canCreate={can('KIEM_TRA_AN_TOAN_LAP')} />}
      {active === 'moi-truong' && <EnvironmentTab projectId={projectId} canCreate={can('KIEM_TRA_AN_TOAN_LAP')} />}
      {active === 'tai-lieu' && <DocumentsTab projectId={projectId} canEdit={can('AN_TOAN_TAI_LIEU_SUA')} />}
    </section>
  );
}

// ------------------------------------------------------------ Tổng quan

interface Metrics {
  tuNgay: string;
  denNgay: string;
  gioCong: { gio: number };
  ngayKhongTaiNan: { soNgay: number | null; tinhTu: string | null; coTaiNan: boolean };
  tyLeHop: { phanVan: string | null; soNgayToCoHop: number; soNgayToCoThe: number };
  kiemTraDungHan: { phanVan: string | null; dungHan: number; tong: number };
  tonTaiQuaHan: { tong: number; nghiemTrong: number };
  suCo: { tong: number; theoLoai: Record<string, number>; theoThang: { thang: string; theoLoai: Record<string, number> }[] };
  nhanLoaiSuCo?: Record<string, string>;
  ghiChu?: string;
}
interface Profile { nguoiPhuTrach: { id: string; hoTen: string; tuNgay: string | null; denNgay: string | null; conHieuLuc: boolean }[]; canhBao: { ma: string; noiDung: string }[] }
interface Permit { id: string; so: string; viTri: string | null; trangThai: string; hieuLucDen: string | null }
interface Round { keHoachId: string; maMau: string; ngay: string; han: string; trangThai: string }
interface BriefingRow { id: string; so: string; ngay: string; tenCa: string | null; trangThai: string; conHieuLuc: boolean; tinhLaDaHop: boolean; soNguoiDu: number; thoiLuongPhut: number; toDoiIds: string[]; coPhoBienNoiQuy: boolean }
interface NotBriefed { batCanhBao: boolean; congNhan: { congNhanId: string; hoTen: string | null; toDoiId: string | null }[] }
interface Equipment { id: string; ma: string; ten: string; trangThai: string; duDieuKienSuDung: boolean; lyDo: string[] }

const optional = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

export function OverviewTab({ projectId, today = vnToday() }: { projectId: string; today?: string }) {
  const state = useLoad(async () => {
    const base = `/du-an/${projectId}/an-toan`;
    const [hoSo, thang, bayNgay, sauThang, giayPhep, luot, hop, chuaHop, toDoi, thietBi] = await Promise.all([
      api.get<Profile>(`${base}/ho-so`),
      api.get<Metrics>(`${base}/chi-so`),
      api.get<Metrics>(`${base}/chi-so?tuNgay=${addDays(today, -6)}&denNgay=${today}`),
      api.get<Metrics>(`${base}/chi-so?tuNgay=${monthsBackStart(today, 6)}&denNgay=${today}`),
      optional(api.get<Permit[]>(`${base}/giay-phep`)),
      optional(api.get<Round[]>(`${base}/luot-kiem-tra?tuNgay=${today}&denNgay=${today}`)),
      optional(api.get<BriefingRow[]>(`${base}/hop-dau-ca?tuNgay=${today}&denNgay=${today}`)),
      optional(api.get<NotBriefed>(`${base}/hop-dau-ca/chua-hop?ngay=${today}`)),
      optional(api.get<Crew[]>('/to-doi?tatCa=1')),
      optional(api.get<Equipment[]>(`/du-an/${projectId}/thiet-bi`)),
    ]);
    return { hoSo, thang, bayNgay, sauThang, giayPhep: giayPhep ?? [], luot: luot ?? [], hop: hop ?? [], chuaHop, toDoi: toDoi ?? [], thietBi: thietBi ?? [] };
  }, [projectId, today]);
  return (
    <Status state={state}>
      {(d) => {
        const crewName = (id: string) => d.toDoi.find((c) => c.id === id)?.ten ?? 'Tổ chưa rõ';
        const openPermits = d.giayPhep.filter((p) => ['DA_CAP', 'TAM_DUNG', 'HET_HAN'].includes(p.trangThai));
        const badEquipment = d.thietBi.filter((e) => e.trangThai === 'DANG_DUNG' && !e.duDieuKienSuDung);
        const roundsToday = d.luot.filter((r) => r.trangThai !== 'DA_KIEM');
        const notBriefedCrews = d.chuaHop?.batCanhBao ? crewsNotBriefed(d.chuaHop.congNhan, crewName) : [];
        const days = d.thang.ngayKhongTaiNan;
        return (
          <>
            {(d.hoSo.canhBao.length > 0 || badEquipment.length > 0) && (
              <Notice tone="cho" title="Cần chú ý (chỉ cảnh báo):">
                <ul className="ui-danh-sach-gon">
                  {d.hoSo.canhBao.map((c, i) => <li key={`cb-${i}`}>{c.noiDung}</li>)}
                  {badEquipment.map((e) => <li key={e.id}>Thiết bị {e.ma} — {e.ten} đang dùng ở dự án nhưng không đủ điều kiện kiểm định: {e.lyDo.join(' ')}</li>)}
                </ul>
              </Notice>
            )}
            <KpiRow>
              <Kpi label="Ngày không tai nạn mất ngày công" value={days.soNgay ?? '—'} note={days.tinhTu ? `tính từ ${formatDate(days.tinhTu)}` : 'chưa có mốc tính'} tone={days.coTaiNan ? 'cho' : 'dat'} />
              <Kpi label="Giờ công tháng này" value={d.thang.gioCong.gio.toLocaleString('vi-VN')} note="từ thẻ chấm công đã duyệt" />
              <Kpi label="Tỷ lệ họp 7 ngày" value={basisPointsText(d.bayNgay.tyLeHop.phanVan)} note={`${d.bayNgay.tyLeHop.soNgayToCoHop}/${d.bayNgay.tyLeHop.soNgayToCoThe} ngày – tổ`} />
              <Kpi label="Kiểm tra đúng hạn (tháng)" value={basisPointsText(d.thang.kiemTraDungHan.phanVan)} note={`${d.thang.kiemTraDungHan.dungHan}/${d.thang.kiemTraDungHan.tong} lượt`} />
              <Kpi label="Tồn tại an toàn quá hạn" value={d.thang.tonTaiQuaHan.tong} note={`${d.thang.tonTaiQuaHan.nghiemTrong} nghiêm trọng`} tone={d.thang.tonTaiQuaHan.tong ? 'loi' : 'dat'} />
              <Kpi label="Giấy phép đang hiệu lực" value={openPermits.filter((p) => p.trangThai === 'DA_CAP').length} />
            </KpiRow>
            {d.thang.ghiChu && <p className="ui-chu-phu">{d.thang.ghiChu}</p>}
            <Card title="Hôm nay">
              <h3>Buổi họp đã ghi</h3>
              {d.hop.length ? (
                <ul className="ui-danh-sach-gon">{d.hop.map((b) => <li key={b.id}>{b.so} — {b.tenCa ?? 'không ca'}, {b.soNguoiDu} người dự, tổ: {b.toDoiIds.map(crewName).join(', ') || '—'}</li>)}</ul>
              ) : <p className="ui-chu-phu">Chưa có buổi họp nào được ghi hôm nay.</p>}
              <h3>Tổ chưa họp</h3>
              {!d.chuaHop?.batCanhBao ? <p className="ui-chu-phu">Cảnh báo người có mặt chưa dự họp đang tắt trong cấu hình an toàn.</p>
                : notBriefedCrews.length ? (
                  <ul className="ui-danh-sach-gon">{notBriefedCrews.map((c) => <li key={c.toDoiId}>{c.ten}: {c.soNguoi} người có mặt ở thẻ chấm công đã duyệt chưa dự họp</li>)}</ul>
                ) : <p className="ui-chu-phu">Không có tổ nào có người có mặt mà chưa họp.</p>}
              <h3>Giấy phép đang mở</h3>
              {openPermits.length ? (
                <ul className="ui-danh-sach-gon">{openPermits.map((p) => <li key={p.id}>{p.so} — {p.viTri ?? ''} <StatusBadge status={p.trangThai} /> {remainingText(p.hieuLucDen)}</li>)}</ul>
              ) : <p className="ui-chu-phu">Không có giấy phép đang mở.</p>}
              <h3>Lượt kiểm tra đến hạn</h3>
              {roundsToday.length ? (
                <ul className="ui-danh-sach-gon">{roundsToday.map((r) => <li key={`${r.keHoachId}-${r.ngay}`}>Mẫu {r.maMau}, hạn {formatDate(r.han)} — {ROUND_STATUS_LABELS[r.trangThai] ?? r.trangThai}</li>)}</ul>
              ) : <p className="ui-chu-phu">Không có lượt kiểm tra đến hạn hôm nay.</p>}
            </Card>
            <EventChart metrics={d.sauThang} />
            <ActionButton variant="phu" action={() => downloadFile(`/du-an/${projectId}/an-toan/chi-so/xuat-excel?kieu=THANG&thang=${today.slice(0, 7)}`, `chi-so-an-toan-${today.slice(0, 7)}.xlsx`)}>
              Xuất Excel chỉ số tháng này
            </ActionButton>
          </>
        );
      }}
    </Status>
  );
}

/** Biểu đồ cột chồng SVG: sự cố theo loại, theo tháng (vẽ trong mã của mình như các biểu đồ đã có). */
export function EventChart({ metrics }: { metrics: Metrics }) {
  const kindLabel = (k: string) => metrics.nhanLoaiSuCo?.[k] ?? EVENT_KIND_OPTIONS.find(([v]) => v === k)?.[1] ?? k;
  const kinds = EVENT_KIND_OPTIONS.map(([k]) => k).filter((k) => metrics.suCo.theoThang.some((m) => (m.theoLoai[k] ?? 0) > 0));
  const months = metrics.suCo.theoThang;
  const max = Math.max(1, ...months.map((m) => Object.values(m.theoLoai).reduce((a, b) => a + b, 0)));
  const width = 560;
  const height = 200;
  const barW = Math.min(56, (width - 40) / Math.max(1, months.length) - 12);
  return (
    <ChartFrame
      title="Sự cố theo loại theo tháng"
      isEmpty={metrics.suCo.tong === 0}
      empty={{ title: 'Không có sự cố nào trong 6 tháng gần đây.' }}
      legend={kinds.map((k, i) => ({ key: k, label: kindLabel(k), colorVar: chartColorVar(undefined, i) }))}
      tableColumns={[{ key: 'thang', header: 'Tháng' }, ...kinds.map((k) => ({ key: k, header: kindLabel(k), numeric: true }))]}
      tableRows={months.map((m) => ({ key: m.thang, cells: [monthLabel(m.thang), ...kinds.map((k) => m.theoLoai[k] ?? 0)] }))}
    >
      <svg viewBox={`0 0 ${width} ${height + 24}`} role="img" aria-label="Biểu đồ cột sự cố theo loại theo tháng" className="ui-bieu-do-svg">
        {months.map((m, i) => {
          const x = 30 + i * ((width - 40) / Math.max(1, months.length));
          let y = height;
          return (
            <g key={m.thang}>
              {kinds.map((k, j) => {
                const v = m.theoLoai[k] ?? 0;
                if (!v) return null;
                const h = (v / max) * (height - 10);
                y -= h;
                return <rect key={k} x={x} y={y} width={barW} height={h} fill={chartColorVar(undefined, j)}><title>{`${monthLabel(m.thang)} — ${kindLabel(k)}: ${v}`}</title></rect>;
              })}
              <text x={x + barW / 2} y={height + 16} textAnchor="middle" fontSize="11">{monthLabel(m.thang)}</text>
            </g>
          );
        })}
      </svg>
    </ChartFrame>
  );
}

// ------------------------------------------------------------ Họp đầu ca

interface BriefingDetail {
  id: string; so: string; ngay: string; tenCa: string | null; trangThai: string; nguoiChuTri: string | null; gioBatDau: string | null; thoiLuongPhut: number;
  chuDe: { id: string; ma: string | null; tieuDe: string | null }[]; noiDungThem: string | null; thoiTiet: string | null; ghiChu: string | null; coPhoBienNoiQuy: boolean;
  lyDoDinhChinh: string | null; canhBao?: string[];
  nguoiDu: { id: string; loai: string; hoTen: string | null; ma: string | null; donVi: string | null; cachXacNhan: string; choChuKy: boolean; veSom: boolean }[];
}
const ATTENDEE_KIND: Record<string, string> = { CONG_NHAN: 'Công nhân', NHAN_VIEN: 'Nhân viên', NGUOI_DUNG: 'Người dùng', KHACH: 'Khách' };

export function BriefingsTab({ projectId, today = vnToday() }: { projectId: string; today?: string }) {
  const [day, setDay] = useState(today);
  const [crew, setCrew] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const week = weekOf(day);
  const list = useLoad(() => api.get<BriefingRow[]>(`/du-an/${projectId}/an-toan/hop-dau-ca?tuNgay=${week[0]}&denNgay=${week[6]}`), [projectId, week[0]]);
  const crews = useLoad(() => optional(api.get<Crew[]>('/to-doi?tatCa=1')), []);
  const crewName = (id: string) => crews.data?.find((c) => c.id === id)?.ten ?? 'Tổ chưa rõ';
  return (
    <>
      <div className="ui-thanh">
        <Button variant="phu" small onClick={() => setDay(addDays(week[0], -7))}>Tuần trước</Button>
        <span>Tuần {formatDate(week[0])} – {formatDate(week[6])}</span>
        <Button variant="phu" small onClick={() => setDay(addDays(week[0], 7))}>Tuần sau</Button>
        <SelectInput label="Tổ đội" value={crew} onChange={(e) => setCrew(e.target.value)}>
          <option value="">Mọi tổ</option>
          {(crews.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.ma} — {c.ten}</option>)}
        </SelectInput>
      </div>
      <Status state={list}>
        {(rows) => {
          const shown = rows.filter((b) => !crew || b.toDoiIds.includes(crew));
          return (
            <div className="ui-lich-tuan">
              {week.map((d) => {
                const ofDay = shown.filter((b) => b.ngay === d);
                return (
                  <Card key={d} title={`${shortDay(d)} (${ofDay.length})`}>
                    {ofDay.length === 0 ? <p className="ui-chu-phu">Không có buổi họp.</p> : (
                      <ul className="ui-danh-sach-gon">
                        {ofDay.map((b) => (
                          <li key={b.id}>
                            <Button variant="chu" small onClick={() => setOpenId(b.id)}>{b.so}</Button> {b.tenCa ?? ''} · {b.soNguoiDu} người · {b.thoiLuongPhut} phút
                            {' '}<StatusBadge status={b.trangThai} />
                            {!b.conHieuLuc && <StatusBadge tone="nhap">Đã đính chính</StatusBadge>}
                            {!b.tinhLaDaHop && b.trangThai === 'DA_GHI' && <StatusBadge tone="cho">Chưa đủ thời lượng</StatusBadge>}
                            <div className="ui-chu-phu">Tổ: {b.toDoiIds.map(crewName).join(', ') || '—'}{b.coPhoBienNoiQuy ? ' · có phổ biến nội quy' : ''}</div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Card>
                );
              })}
            </div>
          );
        }}
      </Status>
      {openId && <BriefingDetailDialog id={openId} onClose={() => setOpenId(null)} />}
    </>
  );
}

function BriefingDetailDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const detail = useLoad(() => api.get<BriefingDetail>(`/an-toan/hop-dau-ca/${id}`), [id]);
  return (
    <Dialog open title={detail.data ? `Buổi họp ${detail.data.so}` : 'Buổi họp'} onClose={onClose}>
      <Status state={detail}>
        {(b) => (
          <>
            <p>Ngày {formatDate(b.ngay)} · {b.tenCa ?? 'không ca'} · chủ trì: {b.nguoiChuTri ?? '—'} · {b.thoiLuongPhut} phút {b.gioBatDau ? `từ ${b.gioBatDau}` : ''}</p>
            {b.canhBao?.map((c, i) => <Notice key={i} tone="cho" passive>{c}</Notice>)}
            {b.lyDoDinhChinh && <p>Đính chính: {b.lyDoDinhChinh}</p>}
            <h3>Chủ đề</h3>
            <ul className="ui-danh-sach-gon">{b.chuDe.map((t) => <li key={t.id}>{t.ma} — {t.tieuDe}</li>)}</ul>
            {b.noiDungThem && <p>{b.noiDungThem}</p>}
            <h3>Người dự ({b.nguoiDu.length})</h3>
            <DataTable
              caption="Người dự buổi họp"
              rowKey={(a) => a.id}
              rows={b.nguoiDu}
              columns={[
                { key: 'ten', header: 'Họ tên', wide: true, render: (a) => `${a.hoTen ?? '—'}${a.ma ? ` (${a.ma})` : ''}${a.donVi ? ` — ${a.donVi}` : ''}` },
                { key: 'loai', header: 'Loại', render: (a) => ATTENDEE_KIND[a.loai] ?? a.loai },
                { key: 'xn', header: 'Xác nhận', render: (a) => `${CONFIRM_METHOD_LABELS[a.cachXacNhan] ?? a.cachXacNhan}${a.choChuKy ? ' (chờ ảnh chữ ký)' : ''}` },
                { key: 'vs', header: 'Về sớm', render: (a) => (a.veSom ? 'Có' : '') },
              ]}
            />
          </>
        )}
      </Status>
    </Dialog>
  );
}

// ------------------------------------------------------------ Kiểm tra

interface Schedule { id: string; maMau: string; tanSuat: string; tuNgay: string; denNgay: string | null; trangThai: string; luotQuaHan: { ngay: string; han: string }[]; luotKeTiep: { ngay: string; han: string } | null }
interface InspectionRow { id: string; so: string; nhom: string; ngayGio: string | null; khuVuc: string | null; trangThai: string; tyLeDatPhanVan: string | number | null; soMuc: { DAT: number; KHONG_DAT: number; KHONG_AP_DUNG: number; CHUA_CHAM: number } }
interface InspectionDetail extends InspectionRow {
  tenMau: string; maMau: string; canhBao: string[]; congThucTyLeDat?: string;
  ketQua: { id: string; thuTu: number; noiDung: string; mucDo: string | null; ketQua: string | null; ghiChu: string | null; nguoiChiuTrachNhiem: string | null; tonTai: { id: string; so: string; trangThai: string; hanSua: string | null } | null }[];
}
interface TemplateLite { id: string; ma: string; ten: string; nhom: string; tanSuat: string }

function inspectionColumns(onOpen: (id: string) => void): Column<InspectionRow>[] {
  return [
    { key: 'so', header: 'Số', render: (r) => <Button variant="chu" small onClick={() => onOpen(r.id)}>{r.so}</Button> },
    { key: 'nhom', header: 'Nhóm', render: (r) => CHECKLIST_GROUP_LABELS[r.nhom] ?? r.nhom },
    { key: 'ngay', header: 'Ngày', render: (r) => formatDate(r.ngayGio) },
    { key: 'kv', header: 'Khu vực', wide: true, render: (r) => r.khuVuc ?? '' },
    { key: 'tl', header: 'Tỷ lệ đạt', numeric: true, render: (r) => basisPointsText(r.tyLeDatPhanVan) },
    { key: 'kd', header: 'Không đạt', numeric: true, render: (r) => r.soMuc.KHONG_DAT },
    { key: 'tt', header: 'Trạng thái', render: (r) => <StatusBadge status={r.trangThai} /> },
  ];
}

export function InspectionsTab({ projectId, canCreate }: { projectId: string; canCreate: boolean }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const base = `/du-an/${projectId}/an-toan`;
  const data = useLoad(async () => {
    const [keHoach, luot, phieu] = await Promise.all([api.get<Schedule[]>(`${base}/ke-hoach-kiem-tra`), api.get<Round[]>(`${base}/luot-kiem-tra`), api.get<InspectionRow[]>(`${base}/kiem-tra`)]);
    return { keHoach, luot, phieu };
  }, [projectId]);
  return (
    <Status state={data}>
      {(d) => (
        <>
          <Card title="Kế hoạch kiểm tra" actions={canCreate ? <Button small onClick={() => setCreating(true)}>Thêm kế hoạch</Button> : undefined}>
            <DataTable
              caption="Kế hoạch kiểm tra"
              rowKey={(s) => s.id}
              rows={d.keHoach}
              empty={{ title: 'Chưa có kế hoạch kiểm tra.' }}
              rowTone={(s) => (s.luotQuaHan.length ? 'loi' : undefined)}
              columns={[
                { key: 'mau', header: 'Mẫu', render: (s) => s.maMau },
                { key: 'ts', header: 'Tần suất', render: (s) => FREQUENCY_LABELS[s.tanSuat] ?? s.tanSuat },
                { key: 'tu', header: 'Từ ngày', render: (s) => formatDate(s.tuNgay) },
                { key: 'qh', header: 'Lượt quá hạn', numeric: true, render: (s) => s.luotQuaHan.length },
                { key: 'kt', header: 'Lượt kế tiếp', render: (s) => (s.luotKeTiep ? `${formatDate(s.luotKeTiep.ngay)} (hạn ${formatDate(s.luotKeTiep.han)})` : '—') },
                { key: 'tt', header: 'Trạng thái', render: (s) => <StatusBadge status={s.trangThai} /> },
              ]}
            />
          </Card>
          <Card title="Lượt kiểm tra 7 ngày trước và sau">
            <DataTable
              caption="Lượt kiểm tra"
              rowKey={(r) => `${r.keHoachId}-${r.ngay}`}
              rows={d.luot}
              empty={{ title: 'Không có lượt kiểm tra trong khoảng này.' }}
              rowTone={(r) => (r.trangThai === 'QUA_HAN' ? 'loi' : undefined)}
              columns={[
                { key: 'ngay', header: 'Ngày', render: (r) => formatDate(r.ngay) },
                { key: 'mau', header: 'Mẫu', render: (r) => r.maMau },
                { key: 'han', header: 'Hạn', render: (r) => formatDate(r.han) },
                { key: 'tt', header: 'Trạng thái', render: (r) => ROUND_STATUS_LABELS[r.trangThai] ?? r.trangThai },
              ]}
            />
          </Card>
          <Card title="Phiếu kiểm tra" actions={canCreate ? <ButtonLink small variant="phu" href={href(`du-an/${projectId}/an-toan-hien-truong/kiem-tra`)}>Lập phiếu</ButtonLink> : undefined}>
            <PagedDataTable caption="Phiếu kiểm tra" rowKey={(r) => r.id} rows={d.phieu} empty={{ title: 'Chưa có phiếu kiểm tra.' }} columns={inspectionColumns(setOpenId)} />
          </Card>
          {openId && <InspectionDetailDialog projectId={projectId} id={openId} onClose={() => setOpenId(null)} />}
          {creating && <ScheduleDialog projectId={projectId} onClose={() => setCreating(false)} onDone={() => { setCreating(false); data.reload(); }} />}
        </>
      )}
    </Status>
  );
}

function InspectionDetailDialog({ projectId, id, onClose }: { projectId: string; id: string; onClose: () => void }) {
  const detail = useLoad(() => api.get<InspectionDetail>(`/an-toan/kiem-tra/${id}`), [id]);
  return (
    <Dialog open title={detail.data ? `Phiếu kiểm tra ${detail.data.so}` : 'Phiếu kiểm tra'} onClose={onClose}>
      <Status state={detail}>
        {(r) => (
          <>
            <p>{r.maMau} — {r.tenMau} · {formatDate(r.ngayGio)} · tỷ lệ đạt {basisPointsText(r.tyLeDatPhanVan)}</p>
            {r.congThucTyLeDat && <p className="ui-chu-phu">{r.congThucTyLeDat}</p>}
            {r.canhBao.map((c, i) => <Notice key={i} tone="cho" passive>{c}</Notice>)}
            <DataTable
              caption="Kết quả từng mục"
              rowKey={(x) => x.id}
              rows={r.ketQua}
              rowTone={(x) => (x.ketQua === 'KHONG_DAT' ? 'loi' : undefined)}
              columns={[
                { key: 'tt', header: 'Mục', numeric: true, render: (x) => x.thuTu },
                { key: 'nd', header: 'Nội dung', wide: true, render: (x) => x.noiDung },
                { key: 'md', header: 'Mức độ', render: (x) => (x.mucDo ? SEVERITY_LABELS[x.mucDo] ?? x.mucDo : '') },
                { key: 'kq', header: 'Kết quả', render: (x) => <StatusBadge status={x.ketQua ?? 'CHUA_CHAM'} /> },
                {
                  key: 'tontai', header: 'Tồn tại sinh ra', render: (x) => (x.tonTai ? <a href={href(`du-an/${projectId}/hien-truong/ton-tai/${x.tonTai.id}`)}>{x.tonTai.so}</a> : ''),
                },
              ]}
            />
          </>
        )}
      </Status>
    </Dialog>
  );
}

function ScheduleDialog({ projectId, onClose, onDone }: { projectId: string; onClose: () => void; onDone: () => void }) {
  const templates = useLoad(() => api.get<TemplateLite[]>('/an-toan/mau-kiem-tra'), []);
  const [maMau, setMaMau] = useState('');
  const [tuNgay, setTuNgay] = useState(vnToday());
  const [tanSuat, setTanSuat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    try {
      await api.post(`/du-an/${projectId}/an-toan/ke-hoach-kiem-tra`, { maMau, tuNgay, ...(tanSuat ? { tanSuat } : {}) });
      onDone();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Dialog open title="Thêm kế hoạch kiểm tra" onClose={onClose} footer={<FormActions><Button onClick={save} disabled={!maMau}>Lưu</Button><Button variant="phu" onClick={onClose}>Hủy</Button></FormActions>}>
      {error && <Notice tone="loi">{error}</Notice>}
      <SelectInput label="Mẫu kiểm tra" required value={maMau} onChange={(e) => setMaMau(e.target.value)}>
        <option value="">— Chọn mẫu —</option>
        {(templates.data ?? []).map((t) => <option key={t.id} value={t.ma}>{t.ma} — {t.ten}</option>)}
      </SelectInput>
      <SelectInput label="Tần suất" value={tanSuat} onChange={(e) => setTanSuat(e.target.value)} hint="Để trống thì theo tần suất gợi ý của mẫu.">
        <option value="">Theo mẫu</option>
        {Object.entries(FREQUENCY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </SelectInput>
      <DateInput label="Từ ngày" required value={tuNgay} onChange={(e) => setTuNgay(e.target.value)} />
    </Dialog>
  );
}

// ------------------------------------------------------------ Môi trường

interface Waste { id: string; ngay: string; loai: string; tenLoai: string; khoiLuong: string; donVi: string; noiDo: string | null; soChungTu: string | null }
interface Measurement { id: string; ngay: string; viTri: string; thongSo: string; tenThongSo: string; giaTri: string; donVi: string; nguong: string | null; vuotNguong: boolean }
interface CatalogConfig { loaiChatThai: { ma: string; ten: string; donVi: string }[]; thongSoQuanTrac: { ma: string; ten: string; donVi: string }[] }

export function EnvironmentTab({ projectId, canCreate }: { projectId: string; canCreate: boolean }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<'chat-thai' | 'quan-trac' | null>(null);
  const base = `/du-an/${projectId}/an-toan`;
  const data = useLoad(async () => {
    const [chatThai, quanTrac, phieu] = await Promise.all([
      api.get<Waste[]>(`${base}/chat-thai`),
      api.get<Measurement[]>(`${base}/quan-trac`),
      api.get<InspectionRow[]>(`${base}/kiem-tra?nhom=VE_SINH_MOI_TRUONG`),
    ]);
    return { chatThai, quanTrac, phieu };
  }, [projectId]);
  return (
    <Status state={data}>
      {(d) => (
        <>
          <Card title="Chất thải theo tháng" actions={canCreate ? <Button small onClick={() => setForm('chat-thai')}>Ghi chất thải</Button> : undefined}>
            <DataTable
              caption="Chất thải theo tháng"
              rowKey={(r) => `${r.thang}-${r.loai}-${r.donVi}`}
              rows={wasteByMonth(d.chatThai)}
              empty={{ title: 'Chưa ghi chất thải.' }}
              columns={[
                { key: 'thang', header: 'Tháng', render: (r) => monthLabel(r.thang) },
                { key: 'loai', header: 'Loại', wide: true, render: (r) => r.tenLoai },
                { key: 'tong', header: 'Khối lượng', numeric: true, render: (r) => `${r.tong} ${r.donVi}` },
                { key: 'lan', header: 'Số lần ghi', numeric: true, render: (r) => r.soLan },
              ]}
            />
            <p className="ui-chu-phu">Phần mềm chỉ ghi số liệu, không tự kết luận đúng sai. Danh mục loại chất thải chưa đối chiếu văn bản gốc.</p>
          </Card>
          <Card title="Kết quả quan trắc" actions={canCreate ? <Button small onClick={() => setForm('quan-trac')}>Ghi kết quả đo</Button> : undefined}>
            <PagedDataTable
              caption="Kết quả quan trắc"
              rowKey={(m) => m.id}
              rows={d.quanTrac}
              empty={{ title: 'Chưa có kết quả quan trắc.' }}
              rowTone={(m) => (m.vuotNguong ? 'loi' : undefined)}
              columns={[
                { key: 'ngay', header: 'Ngày', render: (m) => formatDate(m.ngay) },
                { key: 'vt', header: 'Vị trí', wide: true, render: (m) => m.viTri },
                { key: 'ts', header: 'Thông số', render: (m) => m.tenThongSo },
                { key: 'gt', header: 'Giá trị', numeric: true, render: (m) => `${m.giaTri} ${m.donVi}` },
                { key: 'ng', header: 'Ngưỡng đã nhập', numeric: true, render: (m) => m.nguong ?? '—' },
                { key: 'vn', header: '', render: (m) => (m.vuotNguong ? <StatusBadge tone="loi">Vượt ngưỡng</StatusBadge> : '') },
              ]}
            />
          </Card>
          <Card title="Phiếu kiểm tra vệ sinh môi trường">
            <DataTable caption="Phiếu kiểm tra vệ sinh môi trường" rowKey={(r) => r.id} rows={d.phieu} empty={{ title: 'Chưa có phiếu kiểm tra vệ sinh môi trường.' }} columns={inspectionColumns(setOpenId)} />
          </Card>
          {openId && <InspectionDetailDialog projectId={projectId} id={openId} onClose={() => setOpenId(null)} />}
          {form && <EnvironmentDialog projectId={projectId} kind={form} onClose={() => setForm(null)} onDone={() => { setForm(null); data.reload(); }} />}
        </>
      )}
    </Status>
  );
}

function EnvironmentDialog({ projectId, kind, onClose, onDone }: { projectId: string; kind: 'chat-thai' | 'quan-trac'; onClose: () => void; onDone: () => void }) {
  const config = useLoad(() => api.get<CatalogConfig>('/an-toan/cau-hinh'), []);
  const [v, setV] = useState({ ngay: vnToday(), ma: '', so: '', viTri: '', nguong: '', ghiChu: '' });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const catalog = kind === 'chat-thai' ? config.data?.loaiChatThai : config.data?.thongSoQuanTrac;
  const save = async () => {
    setError(null);
    const so = v.so.trim().replace(',', '.');
    try {
      if (kind === 'chat-thai') {
        await api.post(`/du-an/${projectId}/an-toan/chat-thai`, { ngay: v.ngay, loai: v.ma, khoiLuong: so, ...(v.ghiChu.trim() ? { ghiChu: v.ghiChu.trim() } : {}) });
      } else {
        await api.post(`/du-an/${projectId}/an-toan/quan-trac`, {
          ngay: v.ngay, viTri: v.viTri, thongSo: v.ma, giaTri: so, nguong: v.nguong.trim() ? v.nguong.trim().replace(',', '.') : null, ...(v.ghiChu.trim() ? { ghiChu: v.ghiChu.trim() } : {}),
        });
      }
      onDone();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Dialog open title={kind === 'chat-thai' ? 'Ghi chất thải' : 'Ghi kết quả quan trắc'} onClose={onClose} footer={<FormActions><Button onClick={save} disabled={!v.ma || !v.so.trim()}>Lưu</Button><Button variant="phu" onClick={onClose}>Hủy</Button></FormActions>}>
      {error && <Notice tone="loi">{error}</Notice>}
      <DateInput label="Ngày" required value={v.ngay} onChange={set('ngay')} />
      <SelectInput label={kind === 'chat-thai' ? 'Loại chất thải' : 'Thông số'} required value={v.ma} onChange={set('ma')}>
        <option value="">— Chọn —</option>
        {(catalog ?? []).map((c) => <option key={c.ma} value={c.ma}>{c.ten} ({c.donVi})</option>)}
      </SelectInput>
      {kind === 'quan-trac' && <TextInput label="Vị trí đo" required value={v.viTri} onChange={set('viTri')} />}
      <TextInput label={kind === 'chat-thai' ? 'Khối lượng' : 'Giá trị'} required inputMode="decimal" value={v.so} onChange={set('so')} hint="Tối đa 4 chữ số lẻ." />
      {kind === 'quan-trac' && <TextInput label="Ngưỡng so sánh (theo hồ sơ môi trường của dự án)" inputMode="decimal" value={v.nguong} onChange={set('nguong')} hint="Để trống thì không so. Phần mềm không có ngưỡng mặc định." />}
      <TextArea label="Ghi chú" value={v.ghiChu} onChange={set('ghiChu')} />
    </Dialog>
  );
}

// ------------------------------------------------------------ Tài liệu

interface SafetyDoc { id: string; so: string; phienBan: number; loai: string; tenLoai: string; batBuoc: boolean; ten: string; trangThai: string; duyetLuc: string | null; nguoiLapId: string }
interface DocTypeConfig { loaiTaiLieu: { ma: string; ten: string; batBuoc: boolean }[] }

export function DocumentsTab({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const [allVersions, setAllVersions] = useState(false);
  const [creating, setCreating] = useState(false);
  const base = `/du-an/${projectId}/an-toan`;
  const data = useLoad(async () => {
    const [hoSo, taiLieu] = await Promise.all([api.get<Profile>(`${base}/ho-so`), api.get<SafetyDoc[]>(`${base}/tai-lieu${allVersions ? '?tatCaPhienBan=1' : ''}`)]);
    return { hoSo, taiLieu };
  }, [projectId, allVersions]);
  return (
    <Status state={data}>
      {(d) => (
        <>
          <Card title="Người phụ trách an toàn" actions={<ButtonLink small variant="phu" href={href(`du-an/${projectId}`)}>Nhân sự chủ chốt</ButtonLink>}>
            {d.hoSo.nguoiPhuTrach.length === 0 ? (
              <EmptyState title="Chưa có người phụ trách an toàn." hint="Nhập ở Nhân sự chủ chốt của dự án, vai trò Phụ trách an toàn." />
            ) : (
              <ul className="ui-danh-sach-gon">
                {d.hoSo.nguoiPhuTrach.map((p) => (
                  <li key={p.id}>{p.hoTen} {p.tuNgay || p.denNgay ? `(${formatDate(p.tuNgay)} – ${formatDate(p.denNgay)})` : ''} {p.conHieuLuc ? <StatusBadge tone="dat">Còn hiệu lực</StatusBadge> : <StatusBadge tone="nhap">Hết hiệu lực</StatusBadge>}</li>
                ))}
              </ul>
            )}
          </Card>
          {d.hoSo.canhBao.map((c, i) => <Notice key={i} tone="cho" passive>{c.noiDung}</Notice>)}
          <Card title="Tài liệu an toàn" actions={canEdit ? <Button small onClick={() => setCreating(true)}>Lập tài liệu</Button> : undefined}>
            <CheckInput checked={allVersions} onChange={(e) => setAllVersions(e.target.checked)}>Hiện cả phiên bản cũ</CheckInput>
            <DataTable
              caption="Tài liệu an toàn"
              rowKey={(t) => t.id}
              rows={[...d.taiLieu].sort((a, b) => a.tenLoai.localeCompare(b.tenLoai, 'vi') || a.so.localeCompare(b.so) || b.phienBan - a.phienBan)}
              empty={{ title: 'Chưa có tài liệu an toàn.' }}
              columns={[
                { key: 'loai', header: 'Loại', render: (t) => `${t.tenLoai}${t.batBuoc ? ' (bắt buộc)' : ''}` },
                { key: 'so', header: 'Số', render: (t) => t.so },
                { key: 'ten', header: 'Tên', wide: true, render: (t) => t.ten },
                { key: 'pb', header: 'Phiên bản', numeric: true, render: (t) => t.phienBan },
                { key: 'tt', header: 'Trạng thái', render: (t) => <StatusBadge status={t.trangThai} /> },
                { key: 'nd', header: 'Ngày duyệt', render: (t) => formatDate(t.duyetLuc) },
                {
                  key: 'nut', header: '', render: (t) =>
                    canEdit && t.trangThai === 'NHAP' ? <ActionButton small variant="phu" action={() => api.post(`/an-toan/tai-lieu/${t.id}/gui-duyet`)} onDone={() => data.reload()}>Gửi duyệt</ActionButton>
                      : canEdit && t.trangThai === 'CHO_DUYET' ? <ActionButton small variant="phu" action={() => api.post(`/an-toan/tai-lieu/${t.id}/duyet`)} onDone={() => data.reload()}>Duyệt</ActionButton>
                        : null,
                },
              ]}
            />
            <p className="ui-chu-phu">Danh sách loại tài liệu và loại nào bắt buộc chưa đối chiếu văn bản gốc — 368 sửa ở Quản trị → An toàn.</p>
          </Card>
          {creating && <DocumentDialog projectId={projectId} onClose={() => setCreating(false)} onDone={() => { setCreating(false); data.reload(); }} />}
        </>
      )}
    </Status>
  );
}

function DocumentDialog({ projectId, onClose, onDone }: { projectId: string; onClose: () => void; onDone: () => void }) {
  const config = useLoad(() => api.get<DocTypeConfig>('/an-toan/cau-hinh'), []);
  const [loai, setLoai] = useState('');
  const [ten, setTen] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    try {
      await api.post(`/du-an/${projectId}/an-toan/tai-lieu`, { loai, ten: ten.trim() });
      onDone();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Dialog open title="Lập tài liệu an toàn" onClose={onClose} footer={<FormActions><Button onClick={save} disabled={!loai || !ten.trim()}>Lưu nháp</Button><Button variant="phu" onClick={onClose}>Hủy</Button></FormActions>}>
      {error && <Notice tone="loi">{error}</Notice>}
      <SelectInput label="Loại tài liệu" required value={loai} onChange={(e) => setLoai(e.target.value)}>
        <option value="">— Chọn loại —</option>
        {(config.data?.loaiTaiLieu ?? []).map((t) => <option key={t.ma} value={t.ma}>{t.ten}</option>)}
      </SelectInput>
      <TextInput label="Tên tài liệu" required value={ten} onChange={(e) => setTen(e.target.value)} />
    </Dialog>
  );
}

// ------------------------------------------------------------ Ô trên trang tổng quan dự án (M23-10, docs/56 mục 6.4)

/** Ô "Số ngày không tai nạn" và tồn tại an toàn quá hạn trên trang tổng quan dự án — chỉ hiện với người xem an toàn của dự án. */
export function ProjectSafetyKpis({ projectId }: { projectId: string }) {
  const metrics = useLoad(() => api.get<Metrics>(`/du-an/${projectId}/an-toan/chi-so`), [projectId]);
  if (!metrics.data) return null;
  const m = metrics.data;
  return (
    <>
      <Kpi label="Số ngày không tai nạn" value={m.ngayKhongTaiNan.soNgay ?? '—'} note="tai nạn mất ngày công" tone={m.ngayKhongTaiNan.coTaiNan ? 'cho' : 'dat'} href={href(`du-an/${projectId}/an-toan/tong-quan`)} />
      <Kpi label="Tồn tại an toàn quá hạn" value={m.tonTaiQuaHan.tong} tone={m.tonTaiQuaHan.tong ? 'loi' : 'dat'} href={href(`du-an/${projectId}/an-toan/kiem-tra`)} />
    </>
  );
}
