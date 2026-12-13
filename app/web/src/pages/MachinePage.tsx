// M13-7 (docs/49 mục 6.2, 6.3, 6.6): màn hình máy thi công.
// - Danh sách máy toàn công ty (không cần chọn dự án): dải KPI, bảng máy có lọc, thêm máy.
// - Chi tiết máy theo thẻ: Thông tin (sửa hồ sơ, đổi trạng thái, ghi đồng hồ, đơn giá giờ máy), Giờ máy (biểu đồ cột giờ chạy/giờ chờ
//   theo ngày, đồng hồ), Nhiên liệu (lần đổ, tiêu hao so định mức), Bảo dưỡng – sửa chữa (kế hoạch, lệnh), Kiểm định, Điều động (M13-8),
//   Thuê (hợp đồng thuê, ghi trả, đối chiếu).
// - Lệnh sửa chữa: cột theo trạng thái trên máy tính, danh sách trên điện thoại; báo hỏng trên điện thoại có chụp ảnh; chi tiết lệnh có
//   dòng thời gian trạng thái, phụ tùng đã xuất, chi phí.
// - Cấu hình mayThiCong và danh mục của chamCong (nghề, lý do vắng, lý do máy chờ); đơn giá nội bộ (công theo nghề × bậc, theo người;
//   giờ máy) cho người có DON_GIA_NOI_BO_XEM.
// Giao diện KHÔNG tự quyết trạng thái, đến hạn, tiêu hao, nằm không, che tiền hay quyền: đều do máy chủ. Nút chỉ ẩn bớt theo quyền.
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { EvidencePhotos, resolveSource } from '../evidence/EvidencePhotos';
import { captureMeta, currentPosition, evidenceForm, type CaptureMeta } from '../evidence/photo';
import { Camera, Plus, Wrench } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, canDo, errorText, Field, Status, useLoad, type Me } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, CheckInput, DataTable, DateInput, EmptyState, FormActions, FormSection, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextArea, TextInput, PagedDataTable, type Column } from '../components/ui';
import { todayVietnam } from '../diary/model';
import { formatDate, formatMoney } from '../format';
import {
  barHeights, EMPTY_FILTER, filterMachines, KIND_LABELS, linesToList, MACHINE_MENU_PERMISSIONS, MACHINE_STATUS, machineTabsFor, MEASURE_LABELS, METER_SOURCE_LABELS, minutesText, ordersByStatus, OWNERSHIP_LABELS, PLAN_STATE, NO_MINIMUM_UNITS, RENTAL_STATE, RENTAL_UNIT_LABELS, scaledText, SEVERITY_LABELS,
  TRANSITION_LABELS, WORK_ORDER_COLUMNS, WORK_ORDER_NEXT, WORK_ORDER_STATUS,
  type HoursReport, type MachineBoard, type MachineBoardRow, type MachineDetail, type MachineFilter, type MachineRateRow, type MachineRow, type MachineSection, type MachineStatus, type MachineTab, type WorkOrderDetail, type WorkOrderRow, type WorkOrderStatus,
} from '../machines/model';
import { MachineLabelTab } from './MachineLabelTab';
import { parseMoneyInput } from '../payments/model';
import { href } from '../router';
import { AssignWorkButton } from '../work/AssignWorkButton';
import { parseHours } from '../timesheet/model';
import { goTo } from './CreateForms';

type MeInfo = Me & { id?: string };
interface ProjectOption {
  id: string;
  code: string;
  name: string;
}
interface Supplier {
  id: string;
  ma: string;
  ten: string;
}
interface MachineConfig {
  danhMucLoaiMay: string[];
  phutLechDongHoChoPhep: number;
  nguongLechTieuHaoPhanTram: number;
  soNgayDanhGiaTieuHao: number;
  soNgayNhacLenhTon: number;
  soNgayNhacTruocTraMay: number;
  soNgayMayThueNamKhong: number;
  /** M13-8b: tầm nhìn mặc định của bảng điều phối (tuần). */
  soTuanDieuPhoi?: number;
  /** M13-9: tỷ lệ tính giờ máy chờ vào chi phí ca máy (phần vạn), mặc định 0. */
  tyLeGioChoPhanVan?: number;
  macDinh?: unknown;
}
interface LaborConfig {
  phutMotCong: number;
  phutToiDaMotCa: number;
  buocPhut: number;
  heSoLamThemPhanVan: number;
  danhMucNghe: string[];
  lyDoVang: string[];
  lyDoMayCho: string[];
  soNgayNhacChuaDuyet: number;
  /** CC-QR-1 (docs/76 mục 2; PL-86): ảnh khuôn mặt khi chấm công, mặc định tắt. */
  anhKhuonMat?: { bat: boolean; soNgayLuu: number | null; noiDungThongBao: string | null };
  macDinh?: unknown;
}

const useMe = () => useLoad(() => api.get<MeInfo>('/toi'), []);
const can = (me: MeInfo | null, permission: string, projectId: string | null | 'BAT_KY' = 'BAT_KY') => (me ? canDo(me, permission, projectId) : false);

function machineBadge(status: MachineStatus) {
  const [text, tone] = MACHINE_STATUS[status] ?? [status, 'nhap'];
  return <StatusBadge tone={tone}>{text}</StatusBadge>;
}
function orderBadge(status: WorkOrderStatus) {
  const [text, tone] = WORK_ORDER_STATUS[status] ?? [status, 'nhap'];
  return <StatusBadge tone={tone}>{text}</StatusBadge>;
}
function toneBadge(map: Record<string, [string, 'dat' | 'cho' | 'loi' | 'nhap' | 'tin']>, code: string) {
  const [text, tone] = map[code] ?? [code, 'nhap'];
  return <StatusBadge tone={tone}>{text}</StatusBadge>;
}
const dateTime = (v: string | null | undefined) => (v ? `${formatDate(v.slice(0, 10))} ${new Date(v).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })}` : '—');
const meterUnit = (m: Pick<MachineRow, 'cachDo'>) => (m.cachDo === 'KM' ? 'km' : 'giờ');

/** Thanh chuyển giữa các phần của mục Máy thi công; phần cần quyền riêng chỉ hiện với người có quyền. */
function SectionTabs({ me, active }: { me: MeInfo | null; active: MachineSection }) {
  const items = [
    { id: 'danh-sach', label: 'Danh sách máy', href: href('may-thi-cong') },
    { id: 'lenh-sua-chua', label: 'Lệnh sửa chữa', href: href('may-thi-cong/lenh-sua-chua') },
    ...(can(me, 'MAY_CAU_HINH', null) ? [{ id: 'cau-hinh', label: 'Cấu hình', href: href('may-thi-cong/cau-hinh') }] : []),
    ...(can(me, 'DON_GIA_NOI_BO_XEM') ? [{ id: 'don-gia-noi-bo', label: 'Đơn giá nội bộ', href: href('may-thi-cong/don-gia-noi-bo') }] : []),
  ];
  return <Tabs label="Các phần của máy thi công" active={active} items={items} />;
}

/** Trang chung của mục Máy thi công theo phần. */
export function MachineSectionPage({ section, machineId }: { section: MachineSection; machineId?: string | null }) {
  const me = useMe();
  const title = { 'danh-sach': 'Máy thi công', 'lenh-sua-chua': 'Lệnh sửa chữa, bảo dưỡng', 'bao-hong': 'Báo hỏng máy', 'cau-hinh': 'Cấu hình máy thi công, chấm công', 'don-gia-noi-bo': 'Đơn giá nội bộ' }[section];
  const canReport = can(me.data, 'MAY_BAO_HONG') || can(me.data, 'MAY_SUA_CHUA_XU_LY');
  const canViewMachines = MACHINE_MENU_PERMISSIONS.some((p) => p !== 'MAY_CAU_HINH' && can(me.data, p));
  return (
    <section>
      <Breadcrumb items={section === 'danh-sach' ? [{ label: 'Máy thi công' }] : [{ label: 'Máy thi công', href: href('may-thi-cong') }, { label: title }]} />
      <PageHeader
        title={title}
        actions={
          section !== 'bao-hong' && canReport ? (
            <ButtonLink variant="phu" href={href('may-thi-cong/bao-hong')} icon={<Wrench aria-hidden="true" />}>
              Báo hỏng
            </ButtonLink>
          ) : undefined
        }
      />
      {section !== 'bao-hong' && <SectionTabs me={me.data} active={section} />}
      {(section === 'danh-sach' || section === 'lenh-sua-chua') &&
        me.data &&
        (canViewMachines ? (
          section === 'danh-sach' ? <MachineList me={me.data} /> : <WorkOrderBoard />
        ) : (
          <Notice tone="tin">Bạn chỉ có quyền cấu hình máy thi công, chấm công; danh sách máy và lệnh sửa chữa dành cho người có quyền về máy, chấm công, đơn giá nội bộ hoặc điều phối.</Notice>
        ))}
      {(section === 'danh-sach' || section === 'lenh-sua-chua') && me.error && <Notice tone="loi">{me.error}</Notice>}
      {section === 'bao-hong' && <ReportBreakdown me={me.data} presetMachineId={machineId ?? null} />}
      {section === 'cau-hinh' && <ConfigScreen me={me.data} />}
      {section === 'don-gia-noi-bo' && <InternalRates me={me.data} />}
    </section>
  );
}

// ---------------------------------------------------------------- Danh sách máy

export function MachineList({ me }: { me: MeInfo | null }) {
  const machines = useLoad(() => api.get<MachineRow[]>('/may'), []);
  const board = useLoad(() => api.get<MachineBoard>('/may-tong-quan'), []);
  const config = useLoad(() => api.get<MachineConfig>('/cau-hinh-may-thi-cong'), []);
  const [filter, setFilter] = useState<MachineFilter>(EMPTY_FILTER);
  const [adding, setAdding] = useState(false);
  const boardOf = useMemo(() => new Map((board.data?.may ?? []).map((b) => [b.mayId, b])), [board.data]);
  const projects = useMemo(() => {
    const seen = new Map<string, { id: string; ma: string; ten: string }>();
    (board.data?.may ?? []).forEach((b) => b.duAnDangO && seen.set(b.duAnDangO.id, b.duAnDangO));
    return [...seen.values()].sort((a, b) => a.ma.localeCompare(b.ma));
  }, [board.data]);
  const set = (patch: Partial<MachineFilter>) => setFilter((f) => ({ ...f, ...patch }));
  const k = board.data?.kpi;
  const columns: Column<MachineRow>[] = [
    { key: 'ma', header: 'Mã', render: (m) => <a href={href(`may/${m.id}`)}>{m.ma}</a> },
    { key: 'ten', header: 'Tên máy', wide: true, render: (m) => m.ten },
    { key: 'loai', header: 'Loại', render: (m) => m.loaiMay },
    { key: 'soHuu', header: 'Sở hữu', render: (m) => OWNERSHIP_LABELS[m.soHuu] ?? m.soHuu },
    { key: 'trangThai', header: 'Trạng thái', render: (m) => machineBadge(m.trangThai) },
    { key: 'duAn', header: 'Đang ở dự án', render: (m) => boardOf.get(m.id)?.duAnDangO?.ma ?? '—' },
    { key: 'gio', header: 'Giờ máy hiện tại', numeric: true, render: (m) => (m.cachDo === 'CA' ? 'Theo ca' : m.dongHoHienTai ? `${scaledText(m.dongHoHienTai)} ${meterUnit(m)}` : '—') },
    { key: 'kiemDinh', header: 'Kiểm định còn hạn đến', render: (m) => (!m.canKiemDinh ? 'Không thuộc diện' : m.dieuKienSuDung && !m.dieuKienSuDung.duDieuKienSuDung ? <StatusBadge tone="loi">Không đủ điều kiện</StatusBadge> : formatDate(m.kiemDinhConHanDen)) },
    { key: 'baoDuong', header: 'Bảo dưỡng kế tiếp', render: (m) => nextMaintenance(boardOf.get(m.id)) },
  ];
  return (
    <>
      {k && (
        <KpiRow>
          <Kpi label="Tổng máy đang dùng" value={k.tongMay} />
          <Kpi label="Đang làm" value={k.dangLam} tone="dat" />
          <Kpi label="Hỏng, đang sửa" value={k.hongDangSua} tone={k.hongDangSua ? 'loi' : undefined} />
          <Kpi label="Máy thuê nằm không" value={k.mayThueNamKhong} tone={k.mayThueNamKhong ? 'cho' : undefined} note={`≥ ${k.nguongNamKhong} ngày làm việc không có giờ chạy`} />
          <Kpi label="Bảo dưỡng đến hạn" value={k.baoDuongDenHan} tone={k.baoDuongDenHan ? 'loi' : undefined} />
        </KpiRow>
      )}
      {board.error && <Notice tone="loi">{board.error}</Notice>}
      <Card
        title="Danh sách máy"
        actions={
          can(me, 'MAY_SUA') && !adding ? (
            <Button icon={<Plus aria-hidden="true" />} onClick={() => setAdding(true)}>
              Thêm máy
            </Button>
          ) : undefined
        }
      >
        {adding && config.data && <MachineForm config={config.data} onCancel={() => setAdding(false)} onSaved={(m) => goTo(`may/${m.id}`)} />}
        <div className="ui-thanh" role="search" aria-label="Lọc máy">
          <TextInput label="Tìm mã, tên, biển số" value={filter.tim} onChange={(e) => set({ tim: e.target.value })} />
          <SelectInput label="Loại máy" value={filter.loai} onChange={(e) => set({ loai: e.target.value })}>
            <option value="">Tất cả</option>
            {(config.data?.danhMucLoaiMay ?? []).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </SelectInput>
          <SelectInput label="Trạng thái" value={filter.trangThai} onChange={(e) => set({ trangThai: e.target.value })}>
            <option value="">Tất cả</option>
            {Object.entries(MACHINE_STATUS).map(([code, [text]]) => (
              <option key={code} value={code}>
                {text}
              </option>
            ))}
          </SelectInput>
          <SelectInput label="Sở hữu" value={filter.soHuu} onChange={(e) => set({ soHuu: e.target.value })}>
            <option value="">Tất cả</option>
            <option value="CUA_368">Của 368</option>
            <option value="THUE">Thuê</option>
          </SelectInput>
          <SelectInput label="Đang ở dự án" value={filter.duAnId} onChange={(e) => set({ duAnId: e.target.value })}>
            <option value="">Tất cả</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.ma} — {p.ten}
              </option>
            ))}
          </SelectInput>
        </div>
        <Status state={machines}>
          {(rows) => (
            <PagedDataTable
              resetKey={JSON.stringify(filter)}
              caption="Máy thi công"
              columns={columns}
              rows={filterMachines(rows, boardOf, filter)}
              rowKey={(m) => m.id}
              rowTone={(m) => (m.trangThai === 'HONG' ? 'loi' : boardOf.get(m.id)?.baoDuongKeTiep?.trangThai === 'DEN_HAN' ? 'cho' : undefined)}
              empty={{ title: rows.length ? 'Không có máy nào khớp bộ lọc.' : 'Chưa có máy nào trong danh mục.', hint: rows.length ? undefined : 'Phòng thiết bị thêm máy bằng nút "Thêm máy".' }}
            />
          )}
        </Status>
        {board.data && <p className="ui-chu-phu ui-chu-nho">{board.data.ghiChu}</p>}
      </Card>
    </>
  );
}

function nextMaintenance(b: MachineBoardRow | undefined): ReactNode {
  const n = b?.baoDuongKeTiep;
  if (!n) return '—';
  const left = [n.conGio !== null ? `còn ${scaledText(n.conGio)} giờ` : '', n.conNgay !== null ? `còn ${n.conNgay} ngày` : ''].filter(Boolean).join(', ');
  return (
    <span>
      {toneBadge(PLAN_STATE, n.trangThai)} {n.ten}
      {left && <span className="ui-chu-phu ui-chu-nho"> · {left}</span>}
    </span>
  );
}

// ---------------------------------------------------------------- Lập, sửa hồ sơ máy

interface MachineFormValue {
  ma: string;
  ten: string;
  loaiMay: string;
  hang: string;
  doi: string;
  bienSo: string;
  soKhungSoMay: string;
  soHuu: 'CUA_368' | 'THUE';
  cachDo: 'GIO_MAY' | 'CA' | 'KM';
  dinhMucNhienLieu: string;
  canKiemDinh: boolean;
  ghiChu: string;
  trangThai: MachineStatus;
}

function formOf(m: MachineRow | null): MachineFormValue {
  return {
    ma: m?.ma ?? '', ten: m?.ten ?? '', loaiMay: m?.loaiMay ?? '', hang: m?.hang ?? '', doi: m?.doi ? String(m.doi) : '', bienSo: m?.bienSo ?? '', soKhungSoMay: m?.soKhungSoMay ?? '',
    soHuu: m?.soHuu ?? 'CUA_368', cachDo: m?.cachDo ?? 'GIO_MAY', dinhMucNhienLieu: m?.dinhMucNhienLieu ? scaledText(m.dinhMucNhienLieu).replace(/\./g, '') : '', canKiemDinh: m?.canKiemDinh ?? false, ghiChu: m?.ghiChu ?? '', trangThai: m?.trangThai ?? 'SAN_SANG',
  };
}

/** Đầu vào gửi máy chủ (M13-4). Đời máy là số nguyên; định mức tiêu hao gửi dạng chữ để máy chủ đọc đúng 4 chữ số lẻ. */
export function machinePayload(v: MachineFormValue, editing: boolean): Record<string, unknown> {
  const doi = v.doi.trim();
  if (doi && !/^\d{4}$/.test(doi)) throw new Error('Đời máy ghi năm, ví dụ 2019.');
  const norm = v.dinhMucNhienLieu.trim().replace(',', '.');
  if (norm && !/^\d+(\.\d{1,4})?$/.test(norm)) throw new Error('Định mức tiêu hao ghi số, ví dụ 12,5.');
  const body: Record<string, unknown> = {
    ten: v.ten, loaiMay: v.loaiMay, hang: v.hang || null, doi: doi ? Number(doi) : null, bienSo: v.bienSo || null, soKhungSoMay: v.soKhungSoMay || null, soHuu: v.soHuu, cachDo: v.cachDo,
    dinhMucNhienLieu: norm || null, canKiemDinh: v.canKiemDinh, ghiChu: v.ghiChu || null,
  };
  if (editing) body.trangThai = v.trangThai;
  else body.ma = v.ma;
  return body;
}

function MachineForm({ config, machine, onCancel, onSaved }: { config: MachineConfig; machine?: MachineRow; onCancel: () => void; onSaved: (m: MachineRow) => void }) {
  const [v, setV] = useState<MachineFormValue>(() => formOf(machine ?? null));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<MachineFormValue>) => setV((x) => ({ ...x, ...patch }));
  const save = async () => {
    setError(null);
    setBusy(true);
    try {
      const body = machinePayload(v, Boolean(machine));
      const saved = machine ? await api.patch<MachineRow>(`/may/${machine.id}`, body) : await api.post<MachineRow>('/may', body);
      onSaved(saved);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const statuses = (Object.keys(MACHINE_STATUS) as MachineStatus[]).filter((s) => s !== 'DA_TRA' || v.soHuu === 'THUE');
  return (
    <form onSubmit={(e) => e.preventDefault()} aria-label={machine ? 'Sửa hồ sơ máy' : 'Thêm máy'}>
      <FormSection title={machine ? 'Sửa hồ sơ máy' : 'Thêm máy vào danh mục'}>
        <div className="ui-luoi-o">
          {!machine && <TextInput label="Mã máy" required value={v.ma} onChange={(e) => set({ ma: e.target.value })} />}
          <TextInput label="Tên máy" required value={v.ten} onChange={(e) => set({ ten: e.target.value })} />
          <SelectInput label="Loại máy" required value={v.loaiMay} onChange={(e) => set({ loaiMay: e.target.value })}>
            <option value="">— Chọn —</option>
            {config.danhMucLoaiMay.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </SelectInput>
          <TextInput label="Hãng" value={v.hang} onChange={(e) => set({ hang: e.target.value })} />
          <TextInput label="Đời (năm)" inputMode="numeric" value={v.doi} onChange={(e) => set({ doi: e.target.value })} />
          <TextInput label="Biển số" value={v.bienSo} onChange={(e) => set({ bienSo: e.target.value })} />
          <TextInput label="Số khung, số máy" value={v.soKhungSoMay} onChange={(e) => set({ soKhungSoMay: e.target.value })} />
          <SelectInput label="Sở hữu" value={v.soHuu} onChange={(e) => set({ soHuu: e.target.value as MachineFormValue['soHuu'] })}>
            <option value="CUA_368">Của 368</option>
            <option value="THUE">Thuê</option>
          </SelectInput>
          <SelectInput label="Cách đo" value={v.cachDo} onChange={(e) => set({ cachDo: e.target.value as MachineFormValue['cachDo'] })}>
            {Object.entries(MEASURE_LABELS).map(([code, text]) => (
              <option key={code} value={code}>
                {text}
              </option>
            ))}
          </SelectInput>
          <TextInput
            label={`Định mức tiêu hao (${v.cachDo === 'KM' ? 'lít/100 km' : v.cachDo === 'CA' ? 'lít/ca' : 'lít/giờ'})`}
            hint="368 nhập theo tài liệu máy hoặc thực tế; để trống thì không đánh giá tiêu hao."
            inputMode="decimal"
            value={v.dinhMucNhienLieu}
            onChange={(e) => set({ dinhMucNhienLieu: e.target.value })}
          />
          {machine && (
            <SelectInput label="Trạng thái" value={v.trangThai} onChange={(e) => set({ trangThai: e.target.value as MachineStatus })} hint="Hỏng, đang sửa thường tự chuyển theo lệnh sửa chữa.">
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {MACHINE_STATUS[s][0]}
                </option>
              ))}
            </SelectInput>
          )}
        </div>
        <CheckInput checked={v.canKiemDinh} onChange={(e) => set({ canKiemDinh: e.target.checked })}>
          Thuộc diện kiểm định
        </CheckInput>
        <TextArea label="Ghi chú" value={v.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
      </FormSection>
      {error && <Notice tone="loi">{error}</Notice>}
      <FormActions>
        <Button variant="phu" onClick={onCancel}>
          Thôi
        </Button>
        <Button disabled={busy} onClick={() => void save()}>
          {busy ? 'Đang lưu…' : 'Lưu'}
        </Button>
      </FormActions>
    </form>
  );
}

// ---------------------------------------------------------------- Chi tiết máy

export function MachineDetailPage({ id, tab }: { id: string; tab: MachineTab }) {
  const me = useMe();
  const detail = useLoad(() => api.get<MachineDetail>(`/may/${id}`), [id]);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Máy thi công', href: href('may-thi-cong') }, { label: detail.data?.ma ?? '…' }]} />
      <Status state={detail}>
        {(m) => {
          const tabs = machineTabsFor(m);
          const active = tabs.some(([code]) => code === tab) ? tab : 'thong-tin';
          return (
            <>
              <PageHeader
                title={`${m.ma} — ${m.ten}`}
                status={machineBadge(m.trangThai)}
                actions={
                  <div className="ui-thanh">
                    <AssignWorkButton projectId={null} loai="MAY" ma={m.id} nhan={`${m.ma} — ${m.ten}`} />
                    {(can(me.data, 'MAY_BAO_HONG') || can(me.data, 'MAY_SUA_CHUA_XU_LY')) && m.trangThai !== 'NGUNG_DUNG' && m.trangThai !== 'DA_TRA' && (
                      <ButtonLink variant="phu" href={href(`may-thi-cong/bao-hong/${m.id}`)} icon={<Wrench aria-hidden="true" />}>
                        Báo hỏng
                      </ButtonLink>
                    )}
                  </div>
                }
              >
                <p className="ui-chu-phu">
                  {m.loaiMay} · {OWNERSHIP_LABELS[m.soHuu]} · {MEASURE_LABELS[m.cachDo]}
                </p>
              </PageHeader>
              <Tabs label="Các phần của hồ sơ máy" active={active} items={tabs.map(([code, text]) => ({ id: code, label: text, href: href(`may/${m.id}/${code}`) }))} />
              {active === 'thong-tin' && <InfoTab me={me.data} machine={m} onChanged={detail.reload} />}
              {active === 'gio-may' && <HoursTab machine={m} />}
              {active === 'nhien-lieu' && <FuelTab me={me.data} machine={m} />}
              {active === 'bao-duong' && <MaintenanceTab me={me.data} machine={m} />}
              {active === 'kiem-dinh' && <InspectionTab me={me.data} machine={m} onChanged={detail.reload} />}
              {active === 'nhan' && <MachineLabelTab machineId={m.id} me={me.data} />}
              {active === 'dieu-dong' && <DispatchTab machine={m} />}
              {active === 'thue' && <RentalTab me={me.data} machine={m} />}
            </>
          );
        }}
      </Status>
    </section>
  );
}

function InfoRows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="ui-thong-tin">
      {rows.map(([k, v]) => (
        <Fragment key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

function InfoTab({ me, machine: m, onChanged }: { me: MeInfo | null; machine: MachineDetail; onChanged: () => void }) {
  const config = useLoad(() => api.get<MachineConfig>('/cau-hinh-may-thi-cong'), []);
  const [editing, setEditing] = useState(false);
  return (
    <>
      <Card title="Hồ sơ máy" actions={can(me, 'MAY_SUA') && !editing ? <Button variant="phu" onClick={() => setEditing(true)}>Sửa hồ sơ</Button> : undefined}>
        {editing && config.data ? (
          <MachineForm
            config={config.data}
            machine={m}
            onCancel={() => setEditing(false)}
            onSaved={() => {
              setEditing(false);
              onChanged();
            }}
          />
        ) : (
          <InfoRows
            rows={[
              ['Mã', m.ma],
              ['Loại máy', m.loaiMay],
              ['Hãng, đời', [m.hang, m.doi].filter(Boolean).join(' · ') || '—'],
              ['Biển số', m.bienSo ?? '—'],
              ['Số khung, số máy', m.soKhungSoMay ?? '—'],
              ['Sở hữu', OWNERSHIP_LABELS[m.soHuu]],
              ['Cách đo', MEASURE_LABELS[m.cachDo]],
              ['Định mức tiêu hao', m.dinhMucNhienLieu ? `${scaledText(m.dinhMucNhienLieu)} ${m.cachDo === 'KM' ? 'lít/100 km' : m.cachDo === 'CA' ? 'lít/ca' : 'lít/giờ'}` : 'Chưa nhập (không đánh giá tiêu hao)'],
              ['Đồng hồ hiện tại', m.cachDo === 'CA' ? 'Máy chấm theo ca' : m.dongHoHienTai ? `${scaledText(m.dongHoHienTai)} ${meterUnit(m)} (${dateTime(m.dongHoLuc)})` : 'Chưa ghi'],
              ['Kiểm định', !m.canKiemDinh ? 'Không thuộc diện kiểm định' : (m.dieuKienSuDung?.nhan ?? '—')],
              ['Ghi chú', m.ghiChu ?? '—'],
            ]}
          />
        )}
      </Card>
      {m.cachDo !== 'CA' && (can(me, 'MAY_BAO_HONG') || can(me, 'MAY_SUA')) && <MeterForm machine={m} onDone={onChanged} />}
      {m.donGia !== null && <MachineRates machine={m} />}
    </>
  );
}

function MeterForm({ machine, onDone }: { machine: MachineDetail; onDone: () => void }) {
  const [value, setValue] = useState('');
  const [reset, setReset] = useState(false);
  const [reason, setReason] = useState('');
  const [warning, setWarning] = useState<string | null>(null);
  return (
    <Card title="Ghi số đồng hồ">
      <div className="ui-thanh">
        <TextInput label={`Số đồng hồ (${meterUnit(machine)})`} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
        <CheckInput checked={reset} onChange={(e) => setReset(e.target.checked)}>
          Thay đồng hồ
        </CheckInput>
        {reset && <TextInput label="Lý do thay đồng hồ" required value={reason} onChange={(e) => setReason(e.target.value)} />}
        <ActionButton
          action={() => api.post<{ canhBao: string | null }>(`/may/${machine.id}/dong-ho`, { soDongHo: value.trim().replace(',', '.'), ...(reset ? { thayDongHo: true, lyDo: reason } : {}) })}
          onDone={(r) => {
            setWarning((r as { canhBao: string | null }).canhBao);
            setValue('');
            setReset(false);
            setReason('');
            onDone();
          }}
        >
          Ghi đồng hồ
        </ActionButton>
      </div>
      {warning && <Notice tone="cho">{warning}</Notice>}
    </Card>
  );
}

/** Đơn giá giờ máy (chỉ người có DON_GIA_NOI_BO_XEM — máy chủ trả null với người khác nên khối này không hiện). */
function MachineRates({ machine }: { machine: MachineDetail }) {
  const rates = useLoad(() => api.get<MachineRateRow[]>(`/may/${machine.id}/don-gia`), [machine.id]);
  return (
    <Card title="Đơn giá giờ máy nội bộ">
      <Status state={rates}>{(rows) => <RateTable rows={rows} onChanged={rates.reload} />}</Status>
      <RateForm machine={machine} onDone={rates.reload} />
    </Card>
  );
}

function RateTable({ rows, onChanged }: { rows: MachineRateRow[]; onChanged: () => void }) {
  const today = todayVietnam();
  const columns: Column<MachineRateRow>[] = [
    { key: 'tuNgay', header: 'Hiệu lực từ', render: (r) => formatDate(r.tuNgay) },
    { key: 'soTien', header: 'Đơn giá (đồng)', numeric: true, render: (r) => formatMoney(r.soTien) },
    { key: 'donVi', header: 'Tính theo', render: (r) => (r.donVi === 'CA' ? 'đồng/ca' : 'đồng/giờ') },
    { key: 'nl', header: 'Đã gồm nhiên liệu', render: (r) => (r.daGomNhienLieu ? 'Có' : 'Không') },
    { key: 'ghiChu', header: 'Ghi chú', render: (r) => r.ghiChu ?? '' },
    { key: 'xoa', header: '', render: (r) => (r.tuNgay > today ? <ActionButton variant="chu" small confirm="Xóa dòng đơn giá chưa đến ngày hiệu lực?" action={() => api.delete(`/don-gia-may/${r.id}`)} onDone={onChanged}>Xóa</ActionButton> : null) },
  ];
  return <DataTable caption="Đơn giá giờ máy" columns={columns} rows={rows} rowKey={(r) => r.id} empty={{ title: 'Chưa có đơn giá giờ máy.' }} />;
}

function RateForm({ machine, onDone }: { machine: Pick<MachineRow, 'id' | 'cachDo'>; onDone: () => void }) {
  const [from, setFrom] = useState(todayVietnam());
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState<'GIO' | 'CA'>(machine.cachDo === 'CA' ? 'CA' : 'GIO');
  const [fuel, setFuel] = useState(false);
  return (
    <div className="ui-thanh" role="group" aria-label="Thêm đơn giá giờ máy">
      <DateInput label="Hiệu lực từ ngày" value={from} onChange={(e) => setFrom(e.target.value)} />
      <TextInput label="Đơn giá (đồng)" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <SelectInput label="Tính theo" value={unit} onChange={(e) => setUnit(e.target.value as 'GIO' | 'CA')}>
        {machine.cachDo !== 'CA' && <option value="GIO">đồng/giờ</option>}
        <option value="CA">đồng/ca</option>
      </SelectInput>
      <CheckInput checked={fuel} onChange={(e) => setFuel(e.target.checked)}>
        Đã gồm nhiên liệu
      </CheckInput>
      <ActionButton
        action={() => api.post(`/may/${machine.id}/don-gia`, { tuNgay: from, soTien: parseMoneyInput(amount, 'Đơn giá'), donVi: unit, daGomNhienLieu: fuel })}
        onDone={() => {
          setAmount('');
          onDone();
        }}
      >
        Thêm đơn giá
      </ActionButton>
    </div>
  );
}

// ---------------------------------------------------------------- Giờ máy

function shiftDate(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Biểu đồ cột giờ chạy (đậm) và giờ chờ (nhạt) theo ngày — vẽ bằng SVG trong mã, không thêm thư viện biểu đồ. */
export function HoursChart({ report }: { report: HoursReport }) {
  const bars = barHeights(report.ngay);
  const w = 14;
  const gap = 4;
  const h = 160;
  const width = Math.max(1, bars.length) * (w + gap);
  return (
    <div className="ui-bieu-do-cot">
      <svg width={width} height={h + 20} viewBox={`0 0 ${width} ${h + 20}`} role="img" aria-label={`Biểu đồ giờ máy từ ${formatDate(report.tuNgay)} đến ${formatDate(report.denNgay)}: chạy ${minutesText(report.tongPhutChay)} giờ, chờ ${minutesText(report.tongPhutCho)} giờ`}>
        {bars.map((b, i) => {
          const run = Math.round((b.chay * h) / 1000);
          const idle = Math.round((b.cho * h) / 1000);
          const x = i * (w + gap);
          const day = report.ngay[i];
          return (
            <g key={b.ngay}>
              <title>{`${formatDate(b.ngay)}: chạy ${minutesText(day.phutChay)} giờ, chờ ${minutesText(day.phutCho)} giờ`}</title>
              <rect className="ui-bieu-do-cot-chay" x={x} y={h - run} width={w} height={run} />
              <rect className="ui-bieu-do-cot-cho" x={x} y={h - run - idle} width={w} height={idle} />
              {(i === 0 || i === bars.length - 1 || b.ngay.endsWith('-01')) && (
                <text className="ui-bieu-do-cot-chu" x={x} y={h + 14}>
                  {b.ngay.slice(8, 10)}/{b.ngay.slice(5, 7)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <p className="ui-chu-phu ui-chu-nho">
        <span className="ui-bieu-do-cot-chu-giai ui-bieu-do-cot-chay-mau" aria-hidden="true" /> Giờ chạy · <span className="ui-bieu-do-cot-chu-giai ui-bieu-do-cot-cho-mau" aria-hidden="true" /> Giờ chờ
      </p>
    </div>
  );
}

function HoursTab({ machine: m }: { machine: MachineDetail }) {
  const [to, setTo] = useState(todayVietnam());
  const [from, setFrom] = useState(shiftDate(todayVietnam(), -29));
  const hours = useLoad(() => api.get<HoursReport>(`/may/${m.id}/gio-may?tuNgay=${from}&denNgay=${to}`), [m.id, from, to]);
  const meterColumns: Column<MachineDetail['dongHo'][number]>[] = [
    { key: 'luc', header: 'Thời điểm', render: (r) => dateTime(r.thoiDiem) },
    { key: 'so', header: `Số đồng hồ (${meterUnit(m)})`, numeric: true, render: (r) => scaledText(r.soDongHo) },
    { key: 'nguon', header: 'Nguồn', render: (r) => METER_SOURCE_LABELS[r.nguon] ?? r.nguon },
    { key: 'ghiChu', header: 'Ghi chú', wide: true, render: (r) => [r.thayDongHo ? `Thay đồng hồ: ${r.lyDo ?? ''}` : '', r.canhBao ?? ''].filter(Boolean).join(' · ') },
  ];
  return (
    <>
      <Card title="Giờ chạy, giờ chờ theo ngày">
        <div className="ui-thanh">
          <DateInput label="Từ ngày" value={from} onChange={(e) => setFrom(e.target.value)} />
          <DateInput label="Đến ngày" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <Status state={hours}>
          {(r) => (
            <>
              <KpiRow>
                <Kpi label="Tổng giờ chạy" value={minutesText(r.tongPhutChay)} />
                <Kpi label="Tổng giờ chờ" value={minutesText(r.tongPhutCho)} />
              </KpiRow>
              {r.tongPhutChay + r.tongPhutCho === 0 ? <EmptyState title="Không có giờ máy đã duyệt trong khoảng này." /> : <HoursChart report={r} />}
              <p className="ui-chu-phu ui-chu-nho">{r.ghiChu}</p>
            </>
          )}
        </Status>
      </Card>
      {m.cachDo !== 'CA' && (
        <Card title="Đồng hồ (50 lần ghi gần nhất)">
          <DataTable caption="Lần ghi đồng hồ" columns={meterColumns} rows={m.dongHo} rowKey={(r) => r.id} rowTone={(r) => (r.canhBao ? 'cho' : undefined)} empty={{ title: 'Chưa có lần ghi đồng hồ nào.' }} />
        </Card>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Nhiên liệu

interface FuelReport {
  tuNgay: string;
  denNgay: string;
  lanDo: { id: string; duAnId: string; ngay: string; soLit: string; nguon: 'KHO' | 'NGOAI'; phieuKhoId: string | null; soChungTu: string | null; soTien: string | null; soDongHo: string | null; ghiChu: string | null }[];
  tieuHao: { tongLit: string; donVi: string; thucTe: string | null; dinhMuc: string | null; lechPhanTram: number | null; batThuong: boolean; ghiChu: string } | null;
  ghiChuTieuHao: string;
  duocXemTien: boolean;
}

function useProjects() {
  return useLoad(() => api.get<ProjectOption[]>('/du-an').catch(() => [] as ProjectOption[]), []);
}

function FuelTab({ me, machine: m }: { me: MeInfo | null; machine: MachineDetail }) {
  const [to, setTo] = useState(todayVietnam());
  const [from, setFrom] = useState(shiftDate(todayVietnam(), -29));
  const fuel = useLoad(() => api.get<FuelReport>(`/may/${m.id}/nhien-lieu?tuNgay=${from}&denNgay=${to}`), [m.id, from, to]);
  const projects = useProjects();
  const projectName = (id: string) => (projects.data ?? []).find((p) => p.id === id)?.code ?? '';
  return (
    <>
      <Card title="Lần đổ nhiên liệu">
        <div className="ui-thanh">
          <DateInput label="Từ ngày" value={from} onChange={(e) => setFrom(e.target.value)} />
          <DateInput label="Đến ngày" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <Status state={fuel}>
          {(r) => (
            <>
              {r.tieuHao ? <ConsumptionBox value={r.tieuHao} /> : <p className="ui-chu-phu">Chọn một dự án mới tính được tiêu hao (bạn chỉ xem được một số dự án).</p>}
              <p className="ui-chu-phu ui-chu-nho">{r.ghiChuTieuHao}</p>
              <DataTable
                caption="Lần đổ nhiên liệu"
                columns={[
                  { key: 'ngay', header: 'Ngày', render: (f) => formatDate(f.ngay) },
                  { key: 'duAn', header: 'Dự án', render: (f) => projectName(f.duAnId) },
                  { key: 'lit', header: 'Số lít', numeric: true, render: (f) => scaledText(f.soLit) },
                  { key: 'nguon', header: 'Nguồn', render: (f) => (f.nguon === 'KHO' ? (f.phieuKhoId ? <a href={href(`phieu-kho/${f.phieuKhoId}`)}>Xuất kho</a> : 'Xuất kho') : `Đổ ngoài${f.soChungTu ? ` (${f.soChungTu})` : ''}`) },
                  { key: 'dongHo', header: 'Đồng hồ lúc đổ', numeric: true, render: (f) => scaledText(f.soDongHo) },
                  ...(r.duocXemTien ? [{ key: 'tien', header: 'Số tiền (đồng)', numeric: true, render: (f: FuelReport['lanDo'][number]) => (f.soTien ? formatMoney(f.soTien) : '') }] : []),
                  { key: 'ghiChu', header: 'Ghi chú', render: (f) => f.ghiChu ?? '' },
                ]}
                rows={r.lanDo}
                rowKey={(f) => f.id}
                empty={{ title: 'Chưa có lần đổ nhiên liệu nào trong khoảng này.' }}
              />
            </>
          )}
        </Status>
      </Card>
      {can(me, 'MAY_BAO_HONG') && m.trangThai !== 'NGUNG_DUNG' && m.trangThai !== 'DA_TRA' && (
        <OutsideFuelForm me={me} machine={m} projects={(projects.data ?? []).filter((p) => can(me, 'MAY_BAO_HONG', p.id))} onDone={fuel.reload} />
      )}
    </>
  );
}

function ConsumptionBox({ value: t }: { value: NonNullable<FuelReport['tieuHao']> }) {
  return (
    <KpiRow>
      <Kpi label="Tổng nhiên liệu" value={`${scaledText(t.tongLit)} lít`} />
      <Kpi label={`Tiêu hao thực tế (${t.donVi})`} value={t.thucTe ? scaledText(t.thucTe) : '—'} tone={t.batThuong ? 'loi' : undefined} note={t.ghiChu || undefined} />
      <Kpi label={`Định mức (${t.donVi})`} value={t.dinhMuc ? scaledText(t.dinhMuc) : 'Chưa nhập'} note={t.lechPhanTram !== null ? `Lệch ${String(t.lechPhanTram).replace('.', ',')}%` : undefined} />
    </KpiRow>
  );
}

function OutsideFuelForm({ me, machine, projects, onDone }: { me: MeInfo | null; machine: MachineDetail; projects: ProjectOption[]; onDone: () => void }) {
  const [projectId, setProjectId] = useState('');
  const [day, setDay] = useState(todayVietnam());
  const [liters, setLiters] = useState('');
  const [doc, setDoc] = useState('');
  const [amount, setAmount] = useState('');
  const [meter, setMeter] = useState('');
  const showMoney = can(me, 'DON_GIA_NOI_BO_XEM');
  return (
    <Card title="Ghi lần đổ ngoài (cây xăng)">
      <p className="ui-chu-phu ui-chu-nho">Đổ từ kho công trình thì lập phiếu xuất kho cho máy ở mục Vật tư kho; phần mềm tự tạo lần đổ khi phiếu ghi sổ.</p>
      <div className="ui-luoi-o">
        <SelectInput label="Dự án" required value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">— Chọn —</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} — {p.name}
            </option>
          ))}
        </SelectInput>
        <DateInput label="Ngày đổ" value={day} onChange={(e) => setDay(e.target.value)} />
        <TextInput label="Số lít" required inputMode="decimal" value={liters} onChange={(e) => setLiters(e.target.value)} />
        <TextInput label="Số chứng từ" value={doc} onChange={(e) => setDoc(e.target.value)} />
        {showMoney && <TextInput label="Số tiền (đồng)" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />}
        {machine.cachDo !== 'CA' && <TextInput label={`Số đồng hồ lúc đổ (${meterUnit(machine)})`} inputMode="decimal" value={meter} onChange={(e) => setMeter(e.target.value)} />}
      </div>
      <FormActions>
        <ActionButton
          action={() =>
            api.post(`/may/${machine.id}/nhien-lieu`, {
              duAnId: projectId, ngay: day, soLit: liters.trim().replace(',', '.'), soChungTu: doc || null,
              ...(showMoney && amount.trim() ? { soTien: parseMoneyInput(amount, 'Số tiền') } : {}), ...(meter.trim() ? { soDongHo: meter.trim().replace(',', '.') } : {}),
            })
          }
          onDone={() => {
            setLiters('');
            setDoc('');
            setAmount('');
            setMeter('');
            onDone();
          }}
        >
          Ghi lần đổ
        </ActionButton>
      </FormActions>
    </Card>
  );
}

// ---------------------------------------------------------------- Bảo dưỡng – sửa chữa

interface PlanRow {
  id: string;
  mayId: string | null;
  loaiMay: string | null;
  ten: string;
  chuKyGio: string | null;
  chuKyNgay: number | null;
  baoTruocMacDinh: string | null;
  dangDung: boolean;
  mayApDung?: { mayId: string; trangThai: string; lyDo: string | null; conGio: string | null; conNgay: number | null; lanGanNhat: { soDongHo: string | null; ngay: string | null }; lenhMoId: string | null }[];
}

function MaintenanceTab({ me, machine: m }: { me: MeInfo | null; machine: MachineDetail }) {
  const plans = useLoad(() => api.get<PlanRow[]>(`/bao-duong?mayId=${m.id}`), [m.id]);
  const orders = useLoad(() => api.get<WorkOrderRow[]>(`/lenh-sua-chua?mayId=${m.id}`), [m.id]);
  const [adding, setAdding] = useState(false);
  return (
    <>
      <Card title="Kế hoạch bảo dưỡng" actions={can(me, 'MAY_SUA') && !adding ? <Button variant="phu" icon={<Plus aria-hidden="true" />} onClick={() => setAdding(true)}>Thêm kế hoạch</Button> : undefined}>
        {adding && (
          <PlanForm
            machine={m}
            onCancel={() => setAdding(false)}
            onDone={() => {
              setAdding(false);
              plans.reload();
              orders.reload();
            }}
          />
        )}
        <Status state={plans}>
          {(rows) => (
            <DataTable
              caption="Kế hoạch bảo dưỡng áp dụng cho máy"
              columns={[
                { key: 'ten', header: 'Việc bảo dưỡng', wide: true, render: (p) => `${p.ten}${p.loaiMay ? ` (mọi ${p.loaiMay})` : ''}${p.dangDung ? '' : ' — đã tắt'}` },
                { key: 'chuKy', header: 'Chu kỳ', render: (p) => [p.chuKyGio ? `${scaledText(p.chuKyGio)} giờ` : '', p.chuKyNgay ? `${p.chuKyNgay} ngày` : ''].filter(Boolean).join(' hoặc ') },
                { key: 'gan', header: 'Lần làm gần nhất', render: (p) => { const s = p.mayApDung?.[0]; return s ? [formatDate(s.lanGanNhat.ngay), s.lanGanNhat.soDongHo ? `${scaledText(s.lanGanNhat.soDongHo)} giờ` : ''].filter(Boolean).join(' · ') : '—'; } },
                { key: 'trangThai', header: 'Tình trạng', render: (p) => { const s = p.mayApDung?.[0]; return s ? <span>{toneBadge(PLAN_STATE, s.trangThai)} {s.lyDo ?? ''}</span> : '—'; } },
                { key: 'lenh', header: 'Lệnh đang mở', render: (p) => { const s = p.mayApDung?.[0]; return s?.lenhMoId ? <a href={href(`lenh-sua-chua/${s.lenhMoId}`)}>Mở lệnh</a> : '—'; } },
              ]}
              rows={rows}
              rowKey={(p) => p.id}
              rowTone={(p) => (p.mayApDung?.[0]?.trangThai === 'DEN_HAN' ? 'loi' : p.mayApDung?.[0]?.trangThai === 'SAP_DEN_HAN' ? 'cho' : undefined)}
              empty={{ title: 'Chưa có kế hoạch bảo dưỡng cho máy này.' }}
            />
          )}
        </Status>
      </Card>
      <Card title="Lệnh sửa chữa, bảo dưỡng của máy">
        <Status state={orders}>{(rows) => <OrderTable rows={rows} />}</Status>
      </Card>
    </>
  );
}

function PlanForm({ machine, onCancel, onDone }: { machine: MachineDetail; onCancel: () => void; onDone: () => void }) {
  const [name, setName] = useState('');
  const [scope, setScope] = useState<'MAY' | 'LOAI'>('MAY');
  const [hours, setHours] = useState('');
  const [days, setDays] = useState('');
  const [lastDate, setLastDate] = useState('');
  const [lastMeter, setLastMeter] = useState('');
  const toNum = (t: string) => t.trim().replace(',', '.');
  return (
    <form onSubmit={(e) => e.preventDefault()} aria-label="Thêm kế hoạch bảo dưỡng">
      <div className="ui-luoi-o">
        <TextInput label="Tên việc bảo dưỡng" required value={name} onChange={(e) => setName(e.target.value)} />
        <SelectInput label="Áp dụng cho" value={scope} onChange={(e) => setScope(e.target.value as 'MAY' | 'LOAI')}>
          <option value="MAY">Riêng máy {machine.ma}</option>
          <option value="LOAI">Mọi máy loại {machine.loaiMay}</option>
        </SelectInput>
        {machine.cachDo !== 'CA' && <TextInput label="Chu kỳ giờ máy" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} />}
        <TextInput label="Chu kỳ ngày" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
        {scope === 'MAY' && <DateInput label="Ngày làm gần nhất (nếu biết)" value={lastDate} onChange={(e) => setLastDate(e.target.value)} />}
        {scope === 'MAY' && machine.cachDo !== 'CA' && <TextInput label="Số đồng hồ lần làm gần nhất" inputMode="decimal" value={lastMeter} onChange={(e) => setLastMeter(e.target.value)} />}
      </div>
      <p className="ui-chu-phu ui-chu-nho">Đến hạn theo giờ máy hoặc theo ngày, cái nào trước; báo trước mặc định 10% chu kỳ. Đến hạn thì phần mềm tự tạo lệnh bảo dưỡng.</p>
      <FormActions>
        <Button variant="phu" onClick={onCancel}>
          Thôi
        </Button>
        <ActionButton
          action={() => {
            if (days.trim() && !/^\d+$/.test(days.trim())) return Promise.reject(new Error('Chu kỳ ngày ghi số nguyên.'));
            return api.post('/bao-duong', {
              ten: name, ...(scope === 'MAY' ? { mayId: machine.id } : { loaiMay: machine.loaiMay }),
              chuKyGio: hours.trim() ? toNum(hours) : null, chuKyNgay: days.trim() ? Number(days.trim()) : null,
              ...(scope === 'MAY' && lastDate ? { lanGanNhatNgay: lastDate } : {}), ...(scope === 'MAY' && lastMeter.trim() ? { lanGanNhatDongHo: toNum(lastMeter) } : {}),
            });
          }}
          onDone={onDone}
        >
          Lưu kế hoạch
        </ActionButton>
      </FormActions>
    </form>
  );
}

function OrderTable({ rows }: { rows: WorkOrderRow[] }) {
  const columns: Column<WorkOrderRow>[] = [
    { key: 'so', header: 'Số lệnh', render: (o) => <a href={href(`lenh-sua-chua/${o.id}`)}>{o.soLenh}</a> },
    { key: 'loai', header: 'Loại', render: (o) => KIND_LABELS[o.loai] ?? o.loai },
    { key: 'moTa', header: 'Nội dung', wide: true, render: (o) => o.moTa },
    { key: 'trangThai', header: 'Trạng thái', render: (o) => orderBadge(o.trangThai) },
    { key: 'bao', header: 'Báo lúc', render: (o) => dateTime(o.baoLuc) },
    { key: 'dung', header: 'Dừng máy (giờ)', numeric: true, render: (o) => (o.phutDungMay ? minutesText(o.phutDungMay) : '') },
  ];
  return <DataTable caption="Lệnh sửa chữa, bảo dưỡng" columns={columns} rows={rows} rowKey={(o) => o.id} rowTone={(o) => (o.dangDungMay ? 'loi' : undefined)} empty={{ title: 'Chưa có lệnh nào.' }} />;
}

// ---------------------------------------------------------------- Kiểm định

function InspectionTab({ me, machine: m, onChanged }: { me: MeInfo | null; machine: MachineDetail; onChanged: () => void }) {
  const projects = useProjects();
  const [form, setForm] = useState({ duAnId: '', loaiKiemDinh: '', soGiayChungNhan: '', toChucKiemDinh: '', ngayKiemDinh: todayVietnam(), hanKiemDinh: '', ketQua: 'DAT' });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const projectName = (id: string) => (projects.data ?? []).find((p) => p.id === id)?.code ?? '';
  const e = m.dieuKienSuDung;
  return (
    <>
      <Card title="Kiểm định (PL-11 — chỉ cảnh báo)">
        {!m.canKiemDinh ? (
          <p>Máy không thuộc diện kiểm định.</p>
        ) : (
          e && (
            <Notice tone={e.duDieuKienSuDung ? 'dat' : 'loi'} title={e.nhan} passive>
              {e.lyDo.length ? e.lyDo.join(' ') : `Còn hạn đến ${formatDate(m.kiemDinhConHanDen)}.`}
            </Notice>
          )
        )}
        <DataTable
          caption="Lần kiểm định"
          columns={[
            { key: 'loai', header: 'Loại kiểm định', render: (i) => i.loaiKiemDinh },
            { key: 'so', header: 'Số giấy chứng nhận', render: (i) => i.soGiayChungNhan },
            { key: 'toChuc', header: 'Tổ chức kiểm định', render: (i) => i.toChucKiemDinh },
            { key: 'ngay', header: 'Ngày kiểm định', render: (i) => formatDate(i.ngayKiemDinh) },
            { key: 'han', header: 'Hạn', render: (i) => formatDate(i.hanKiemDinh) },
            { key: 'ketQua', header: 'Kết quả', render: (i) => (i.ketQua === 'DAT' ? <StatusBadge tone="dat">Đạt</StatusBadge> : <StatusBadge tone="loi">Không đạt</StatusBadge>) },
            { key: 'duAn', header: 'Dự án', render: (i) => projectName(i.duAnId) },
          ]}
          rows={m.kiemDinh}
          rowKey={(i) => i.id}
          empty={{ title: 'Chưa có lần kiểm định nào bạn được xem.' }}
        />
      </Card>
      {can(me, 'MAY_SUA') && (
        <Card title="Ghi lần kiểm định">
          <div className="ui-luoi-o">
            <SelectInput label="Dự án nơi máy đang làm" required value={form.duAnId} onChange={(ev) => set({ duAnId: ev.target.value })}>
              <option value="">— Chọn —</option>
              {(projects.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </SelectInput>
            <TextInput label="Loại kiểm định" required value={form.loaiKiemDinh} onChange={(ev) => set({ loaiKiemDinh: ev.target.value })} />
            <TextInput label="Số giấy chứng nhận, biên bản" required value={form.soGiayChungNhan} onChange={(ev) => set({ soGiayChungNhan: ev.target.value })} />
            <TextInput label="Tổ chức kiểm định" required value={form.toChucKiemDinh} onChange={(ev) => set({ toChucKiemDinh: ev.target.value })} />
            <DateInput label="Ngày kiểm định" value={form.ngayKiemDinh} onChange={(ev) => set({ ngayKiemDinh: ev.target.value })} />
            <DateInput label="Hạn kiểm định" required value={form.hanKiemDinh} onChange={(ev) => set({ hanKiemDinh: ev.target.value })} />
            <SelectInput label="Kết quả" value={form.ketQua} onChange={(ev) => set({ ketQua: ev.target.value })}>
              <option value="DAT">Đạt</option>
              <option value="KHONG_DAT">Không đạt</option>
            </SelectInput>
          </div>
          <FormActions>
            <ActionButton action={() => api.post(`/may/${m.id}/kiem-dinh`, form)} onDone={onChanged}>
              Ghi kiểm định
            </ActionButton>
          </FormActions>
        </Card>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Điều động (M13-8)

interface AssignmentView {
  id: string;
  maDuAn: string | null;
  tenDuAn: string | null;
  tuNgay: string;
  denNgay: string | null;
  trangThai: string;
  nhanTrangThai: string;
  ghiChu: string | null;
  trungLich: { duAn: string; tuNgay: string; denNgay: string | null }[];
}

/** Lịch sử điều động của máy (máy chủ lọc theo dự án người xem được thấy). Lập, xác nhận điều động trên bảng Điều phối (việc M13-8b). */
function DispatchTab({ machine: m }: { machine: MachineDetail }) {
  const rows = useLoad(() => api.get<{ dieuDong: AssignmentView[] }>(`/dieu-dong?loai=MAY&doiTuongId=${m.id}&tuNgay=2000-01-01&denNgay=2100-12-31&trangThai=KE_HOACH,XAC_NHAN,DANG_O,KET_THUC,HUY`), [m.id]);
  return (
    <Card title="Điều động">
      <Status state={rows}>
        {(r) => (
          <DataTable
            caption="Lịch sử điều động"
            columns={[
              { key: 'duAn', header: 'Dự án', wide: true, render: (a) => (a.maDuAn ? `${a.maDuAn} — ${a.tenDuAn ?? ''}` : '—') },
              { key: 'tu', header: 'Từ ngày', render: (a) => formatDate(a.tuNgay) },
              { key: 'den', header: 'Đến ngày', render: (a) => (a.denNgay ? formatDate(a.denNgay) : 'Chưa biết') },
              { key: 'tt', header: 'Trạng thái', render: (a) => <StatusBadge tone={a.trangThai === 'XAC_NHAN' || a.trangThai === 'DANG_O' ? 'dat' : a.trangThai === 'KE_HOACH' ? 'cho' : 'nhap'}>{a.nhanTrangThai}</StatusBadge> },
              { key: 'trung', header: 'Trùng lịch', render: (a) => (a.trungLich.length ? a.trungLich.map((c) => `${c.duAn} (${formatDate(c.tuNgay)}–${c.denNgay ? formatDate(c.denNgay) : '…'})`).join('; ') : '') },
              { key: 'ghiChu', header: 'Ghi chú', render: (a) => a.ghiChu ?? '' },
            ]}
            rows={[...r.dieuDong].reverse()}
            rowKey={(a) => a.id}
            rowTone={(a) => (a.trungLich.length ? 'loi' : undefined)}
            empty={{ title: 'Chưa có điều động nào bạn được xem.', hint: 'Máy chưa có điều động thì dự án đang ở lấy theo lần dùng gần nhất (thẻ chấm công, lần đổ nhiên liệu).' }}
          />
        )}
      </Status>
    </Card>
  );
}

// ---------------------------------------------------------------- Thuê

interface RentalRow {
  id: string;
  duAnId: string;
  mayId: string;
  nhaCungCapId: string;
  soHopDong: string | null;
  ngayNhan: string;
  ngayTraDuKien: string;
  ngayTraThucTe: string | null;
  donGia: string | null;
  coDonGia: boolean;
  donViTinh: string;
  toiThieu: { soLuong: string; theo: string } | null;
  gomNguoiLai: boolean;
  gomNhienLieu: boolean;
  duocXemTien: boolean;
  trangThai: string;
  conNgayDenHanTra: number | null;
  namKhong: { soNgay: number; tuNgay: string | null; canhBao: boolean; tienUocTinh: string | null };
}
interface RentalValue {
  tuNgay: string;
  denNgay: string;
  donViTinh: string;
  soLuongThucTe: string;
  soLuongTinhTien: string;
  giaTri: string | null;
  dienGiai: string[];
  duocXemTien: boolean;
}

function RentalTab({ me, machine: m }: { me: MeInfo | null; machine: MachineDetail }) {
  const rentals = useLoad(() => api.get<RentalRow[]>(`/thue-may?mayId=${m.id}`), [m.id]);
  const suppliers = useLoad(() => api.get<Supplier[]>('/nha-cung-cap').catch(() => [] as Supplier[]), []);
  const projects = useProjects();
  const [adding, setAdding] = useState(false);
  const supplierName = (id: string) => (suppliers.data ?? []).find((s) => s.id === id)?.ten ?? '';
  const projectName = (id: string) => (projects.data ?? []).find((p) => p.id === id)?.code ?? '';
  return (
    <>
      <Card title="Hợp đồng thuê máy" actions={can(me, 'MAY_SUA') && !adding ? <Button variant="phu" icon={<Plus aria-hidden="true" />} onClick={() => setAdding(true)}>Lập hợp đồng thuê</Button> : undefined}>
        {adding && (
          <RentalForm
            me={me}
            machine={m}
            projects={projects.data ?? []}
            suppliers={suppliers.data ?? []}
            onCancel={() => setAdding(false)}
            onDone={() => {
              setAdding(false);
              rentals.reload();
            }}
          />
        )}
        <Status state={rentals}>
          {(rows) =>
            rows.length === 0 ? (
              <EmptyState title="Chưa có hợp đồng thuê nào bạn được xem." />
            ) : (
              <ul className="ui-ds-the" aria-label="Hợp đồng thuê">
                {rows.map((r) => (
                  <li key={r.id} className={`ui-the ${r.trangThai === 'QUA_HAN_TRA' || r.namKhong.canhBao ? 'ui-the-loi' : ''}`}>
                    <RentalCard me={me} rental={r} supplier={supplierName(r.nhaCungCapId)} project={projectName(r.duAnId)} onChanged={rentals.reload} />
                  </li>
                ))}
              </ul>
            )
          }
        </Status>
      </Card>
    </>
  );
}

function RentalCard({ me, rental: r, supplier, project, onChanged }: { me: MeInfo | null; rental: RentalRow; supplier: string; project: string; onChanged: () => void }) {
  const [value, setValue] = useState<RentalValue | null>(null);
  const [returnDate, setReturnDate] = useState(todayVietnam());
  return (
    <div>
      <p>
        <strong>{r.soHopDong ?? 'Hợp đồng thuê'}</strong> {toneBadge(RENTAL_STATE, r.trangThai)} · {supplier} · dự án {project}
      </p>
      <InfoRows
        rows={[
          ['Nhận máy', formatDate(r.ngayNhan)],
          ['Trả dự kiến', `${formatDate(r.ngayTraDuKien)}${r.conNgayDenHanTra !== null && r.conNgayDenHanTra >= 0 ? ` (còn ${r.conNgayDenHanTra} ngày)` : ''}`],
          ['Trả thực tế', r.ngayTraThucTe ? formatDate(r.ngayTraThucTe) : 'Chưa trả'],
          ['Tính tiền theo', `${RENTAL_UNIT_LABELS[r.donViTinh] ?? r.donViTinh}${r.toiThieu ? ` · tối thiểu ${scaledText(r.toiThieu.soLuong)} ${RENTAL_UNIT_LABELS[r.donViTinh]}/${RENTAL_UNIT_LABELS[r.toiThieu.theo]}` : ''}`],
          ['Đơn giá', r.duocXemTien ? (r.donGia ? `${formatMoney(r.donGia)} đồng/${RENTAL_UNIT_LABELS[r.donViTinh]}` : 'Chưa ghi') : r.coDonGia ? 'Đã ghi (bạn không xem được)' : 'Chưa ghi'],
          ['Gồm', [r.gomNguoiLai ? 'người lái' : '', r.gomNhienLieu ? 'nhiên liệu' : ''].filter(Boolean).join(', ') || 'Không gồm người lái, nhiên liệu'],
        ]}
      />
      {r.namKhong.canhBao && (
        <Notice tone="cho" passive>
          Máy thuê nằm không {r.namKhong.soNgay} ngày làm việc (từ {formatDate(r.namKhong.tuNgay)}){r.namKhong.tienUocTinh ? `, tiền thuê ước tính ${formatMoney(r.namKhong.tienUocTinh)} đồng` : ''}.
        </Notice>
      )}
      <div className="ui-thanh">
        <ActionButton variant="phu" small action={() => api.get<RentalValue>(`/thue-may/${r.id}/doi-chieu`)} onDone={(v) => setValue(v as RentalValue)}>
          Giá trị theo chấm công
        </ActionButton>
        {!r.ngayTraThucTe && can(me, 'MAY_SUA') && (
          <>
            <DateInput label="Ngày trả máy" value={returnDate} onChange={(e) => setReturnDate(e.target.value)} />
            <ActionButton small confirm="Ghi trả máy? Sau khi ghi trả chỉ còn sửa được đơn giá." action={() => api.post(`/thue-may/${r.id}/tra`, { ngayTra: returnDate })} onDone={onChanged}>
              Ghi trả máy
            </ActionButton>
          </>
        )}
      </div>
      {value && (
        <Notice tone="tin" title={`Từ ${formatDate(value.tuNgay)} đến ${formatDate(value.denNgay)}`} passive>
          Thực tế {scaledText(value.soLuongThucTe)} {RENTAL_UNIT_LABELS[value.donViTinh]}, tính tiền {scaledText(value.soLuongTinhTien)} {RENTAL_UNIT_LABELS[value.donViTinh]}
          {value.duocXemTien ? (value.giaTri ? `, giá trị ${formatMoney(value.giaTri)} đồng` : ', chưa có đơn giá') : ''}. {value.dienGiai.join(' ')}
        </Notice>
      )}
    </div>
  );
}

function RentalForm({ me, machine, projects, suppliers, onCancel, onDone }: { me: MeInfo | null; machine: MachineDetail; projects: ProjectOption[]; suppliers: Supplier[]; onCancel: () => void; onDone: () => void }) {
  const [f, setF] = useState({ duAnId: '', nhaCungCapId: '', soHopDong: '', ngayNhan: todayVietnam(), ngayTraDuKien: '', donViTinh: 'NGAY', donGia: '', toiThieuSoLuong: '', toiThieuTheo: 'THANG', gomNguoiLai: false, gomNhienLieu: false });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const showMoney = can(me, 'DON_GIA_NOI_BO_XEM');
  return (
    <form onSubmit={(e) => e.preventDefault()} aria-label="Lập hợp đồng thuê máy">
      <div className="ui-luoi-o">
        <SelectInput label="Dự án" required value={f.duAnId} onChange={(e) => set({ duAnId: e.target.value })}>
          <option value="">— Chọn —</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} — {p.name}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Đơn vị cho thuê" required value={f.nhaCungCapId} onChange={(e) => set({ nhaCungCapId: e.target.value })}>
          <option value="">— Chọn —</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.ma} — {s.ten}
            </option>
          ))}
        </SelectInput>
        <TextInput label="Số hợp đồng" value={f.soHopDong} onChange={(e) => set({ soHopDong: e.target.value })} />
        <DateInput label="Ngày nhận máy" value={f.ngayNhan} onChange={(e) => set({ ngayNhan: e.target.value })} />
        <DateInput label="Ngày trả dự kiến" required value={f.ngayTraDuKien} onChange={(e) => set({ ngayTraDuKien: e.target.value })} />
        <SelectInput label="Tính tiền theo" value={f.donViTinh} onChange={(e) => set({ donViTinh: e.target.value })}>
          {Object.entries(RENTAL_UNIT_LABELS).map(([code, text]) => (
            <option key={code} value={code}>
              {text}
            </option>
          ))}
        </SelectInput>
        {showMoney && <TextInput label="Đơn giá thuê (đồng)" inputMode="numeric" value={f.donGia} onChange={(e) => set({ donGia: e.target.value })} />}
        {!NO_MINIMUM_UNITS.includes(f.donViTinh) && <TextInput label="Mức tối thiểu (số lượng, để trống nếu không có)" inputMode="decimal" value={f.toiThieuSoLuong} onChange={(e) => set({ toiThieuSoLuong: e.target.value })} />}
        {!NO_MINIMUM_UNITS.includes(f.donViTinh) && f.toiThieuSoLuong.trim() && (
          <SelectInput label="Tối thiểu mỗi" value={f.toiThieuTheo} onChange={(e) => set({ toiThieuTheo: e.target.value })}>
            {f.donViTinh !== 'NGAY' && <option value="NGAY">ngày</option>}
            <option value="THANG">tháng</option>
          </SelectInput>
        )}
      </div>
      <CheckInput checked={f.gomNguoiLai} onChange={(e) => set({ gomNguoiLai: e.target.checked })}>
        Giá gồm người lái
      </CheckInput>
      <CheckInput checked={f.gomNhienLieu} onChange={(e) => set({ gomNhienLieu: e.target.checked })}>
        Giá gồm nhiên liệu
      </CheckInput>
      <FormActions>
        <Button variant="phu" onClick={onCancel}>
          Thôi
        </Button>
        <ActionButton
          action={() =>
            api.post('/thue-may', {
              mayId: machine.id, duAnId: f.duAnId, nhaCungCapId: f.nhaCungCapId, soHopDong: f.soHopDong || null, ngayNhan: f.ngayNhan, ngayTraDuKien: f.ngayTraDuKien, donViTinh: f.donViTinh,
              gomNguoiLai: f.gomNguoiLai, gomNhienLieu: f.gomNhienLieu,
              ...(showMoney && f.donGia.trim() ? { donGia: parseMoneyInput(f.donGia, 'Đơn giá thuê') } : {}),
              ...(!NO_MINIMUM_UNITS.includes(f.donViTinh) && f.toiThieuSoLuong.trim() ? { toiThieu: { soLuong: f.toiThieuSoLuong.trim().replace(',', '.'), theo: f.donViTinh === 'NGAY' ? 'THANG' : f.toiThieuTheo } } : {}),
            })
          }
          onDone={onDone}
        >
          Lưu hợp đồng thuê
        </ActionButton>
      </FormActions>
    </form>
  );
}

/** Từ dòng nhắc máy thuê (mã là mã hợp đồng thuê): tra máy của hợp đồng rồi mở thẻ Thuê. */
export function RentalRedirectPage({ id }: { id: string }) {
  const rental = useLoad(() => api.get<RentalRow>(`/thue-may/${id}`), [id]);
  useEffect(() => {
    if (rental.data) window.location.replace(href(`may/${rental.data.mayId}/thue`));
  }, [rental.data]);
  return <Status state={rental}>{() => <p>Đang mở hợp đồng thuê…</p>}</Status>;
}

// ---------------------------------------------------------------- Lệnh sửa chữa

export function WorkOrderBoard() {
  const [kind, setKind] = useState('');
  const [showCancelled, setShowCancelled] = useState(false);
  const orders = useLoad(() => api.get<WorkOrderRow[]>(`/lenh-sua-chua${kind ? `?loai=${kind}` : ''}`), [kind]);
  return (
    <Card title="Lệnh sửa chữa, bảo dưỡng">
      <div className="ui-thanh" role="search" aria-label="Lọc lệnh">
        <SelectInput label="Loại lệnh" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Tất cả</option>
          <option value="SUA_CHUA">Sửa chữa</option>
          <option value="BAO_DUONG">Bảo dưỡng</option>
        </SelectInput>
        <CheckInput checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)}>
          Hiện lệnh đã hủy
        </CheckInput>
      </div>
      <Status state={orders}>
        {(rows) => {
          const groups = ordersByStatus(rows);
          const columns = showCancelled ? [...WORK_ORDER_COLUMNS, 'HUY' as const] : WORK_ORDER_COLUMNS;
          const visible = rows.filter((o) => showCancelled || o.trangThai !== 'HUY');
          if (visible.length === 0) return <EmptyState title="Chưa có lệnh sửa chữa, bảo dưỡng nào." hint="Người ở công trường báo hỏng bằng nút &quot;Báo hỏng&quot;; lệnh bảo dưỡng tự tạo khi đến hạn." />;
          return (
            <>
              <div className="ui-cot-trang-thai bo-cuc-chi-may-tinh" aria-label="Lệnh theo trạng thái">
                {columns.map((s) => (
                  <section key={s} className="ui-cot-trang-thai-cot" aria-label={`${WORK_ORDER_STATUS[s][0]}: ${groups[s].length} lệnh`}>
                    <h3>
                      {WORK_ORDER_STATUS[s][0]} <span className="ui-chu-phu">({groups[s].length})</span>
                    </h3>
                    {groups[s].map((o) => (
                      <OrderCard key={o.id} order={o} />
                    ))}
                  </section>
                ))}
              </div>
              <ul className="ui-ds-the bo-cuc-chi-dien-thoai" aria-label="Danh sách lệnh">
                {visible.map((o) => (
                  <li key={o.id} className={`ui-the ${o.dangDungMay ? 'ui-the-loi' : ''}`}>
                    <OrderCard order={o} withStatus />
                  </li>
                ))}
              </ul>
            </>
          );
        }}
      </Status>
    </Card>
  );
}

function OrderCard({ order: o, withStatus }: { order: WorkOrderRow; withStatus?: boolean }) {
  return (
    <a className={`ui-the ui-the-chon ${o.dangDungMay ? 'ui-the-loi' : ''}`} href={href(`lenh-sua-chua/${o.id}`)}>
      <strong>
        {o.soLenh} · {o.maMay}
      </strong>{' '}
      {withStatus && orderBadge(o.trangThai)}
      <span className="ui-chu-nho">
        {' '}
        {KIND_LABELS[o.loai]}
        {o.mucDo ? ` · ${SEVERITY_LABELS[o.mucDo] ?? o.mucDo}` : ''}
      </span>
      <br />
      <span>{o.moTa}</span>
      <br />
      <span className="ui-chu-phu ui-chu-nho">
        {dateTime(o.baoLuc)}
        {o.phutDungMay ? ` · dừng máy ${minutesText(o.phutDungMay)} giờ` : ''}
      </span>
    </a>
  );
}

interface PhotoItem {
  key: string;
  file: File;
  /** M22-6b: giờ chụp, tọa độ, mã băm tính trên điện thoại ngay lúc chụp. */
  meta: CaptureMeta | null;
}

/** Báo hỏng trên điện thoại: chọn máy, dự án nơi máy đang ở, mô tả, mức độ, chụp ảnh (cùng kiểu ô chụp ảnh của nhật ký). */
export function ReportBreakdown({ me, presetMachineId }: { me: MeInfo | null; presetMachineId: string | null }) {
  const machines = useLoad(() => api.get<MachineRow[]>('/may'), []);
  const board = useLoad(() => api.get<MachineBoard>('/may-tong-quan').catch(() => null), []);
  const projects = useProjects();
  const [machineId, setMachineId] = useState(presetMachineId ?? '');
  const [projectId, setProjectId] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState<'DUNG_MAY' | 'VAN_CHAY'>('DUNG_MAY');
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const usable = (machines.data ?? []).filter((m) => m.trangThai !== 'NGUNG_DUNG' && m.trangThai !== 'DA_TRA');
  const myProjects = (projects.data ?? []).filter((p) => can(me, 'MAY_BAO_HONG', p.id) || can(me, 'MAY_SUA_CHUA_XU_LY', p.id));
  // Gợi ý dự án theo nơi máy đang ở (máy chủ trả); người báo vẫn chọn lại được.
  useEffect(() => {
    const at = board.data?.may.find((b) => b.mayId === machineId)?.duAnDangO?.id;
    if (at && myProjects.some((p) => p.id === at)) setProjectId(at);
    else if (!projectId && myProjects.length === 1) setProjectId(myProjects[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machineId, board.data, projects.data]);
  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      if (!machineId) throw new Error('Chưa chọn máy.');
      const created = await api.post<WorkOrderDetail>('/lenh-sua-chua', { mayId: machineId, duAnId: projectId || null, moTa: description, mucDo: severity });
      const failed: string[] = [];
      for (const p of photos) {
        const form = evidenceForm(p.file, p.file.name || 'anh.jpg', { doiTuong: 'WorkOrder', doiTuongId: created.id }, p.meta);
        try {
          await api.upload('/tep', form);
        } catch {
          failed.push(p.file.name);
        }
      }
      goTo(`lenh-sua-chua/${created.id}${failed.length ? '?anhLoi=1' : ''}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => e.preventDefault()} aria-label="Báo hỏng máy">
      <Card title="Máy hỏng">
        <SelectInput label="Máy" required value={machineId} onChange={(e) => setMachineId(e.target.value)}>
          <option value="">— Chọn máy —</option>
          {usable.map((m) => (
            <option key={m.id} value={m.id}>
              {m.ma} — {m.ten}
              {m.bienSo ? ` (${m.bienSo})` : ''}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Dự án nơi máy đang ở" required={!can(me, 'MAY_SUA_CHUA_XU_LY', null)} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">— Chọn dự án —</option>
          {myProjects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} — {p.name}
            </option>
          ))}
        </SelectInput>
        <TextArea label="Mô tả hỏng hóc" required rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
        <Field label="Mức độ">
          <div className="ui-nhom-o-dong" role="radiogroup" aria-label="Mức độ">
            <Button variant={severity === 'DUNG_MAY' ? 'nguy-hiem' : 'phu'} aria-pressed={severity === 'DUNG_MAY'} onClick={() => setSeverity('DUNG_MAY')}>
              Dừng máy
            </Button>
            <Button variant={severity === 'VAN_CHAY' ? 'chinh' : 'phu'} aria-pressed={severity === 'VAN_CHAY'} onClick={() => setSeverity('VAN_CHAY')}>
              Máy vẫn chạy được
            </Button>
          </div>
        </Field>
        {severity === 'DUNG_MAY' && <p className="ui-chu-phu ui-chu-nho">Máy sẽ chuyển sang "Hỏng" ngay và bắt đầu tính thời gian dừng máy.</p>}
      </Card>
      <Card title="Ảnh hỏng hóc">
        <Field label="Chụp hoặc chọn ảnh">
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (fileInput.current) fileInput.current.value = '';
              void (async () => {
                // Ô này mở máy ảnh (capture) nên coi là chụp trong ứng dụng; máy tính chọn tệp thì là tải lên.
                const position = await currentPosition();
                const added: PhotoItem[] = [];
                for (const [i, file] of files.entries()) {
                  added.push({ key: `${Date.now()}-${i}-${file.name}`, file, meta: await captureMeta(file, resolveSource(file, 'CHON') === 'TAI_LEN' ? 'TAI_LEN' : 'UNG_DUNG', position) });
                }
                setPhotos((list) => [...list, ...added]);
              })();
            }}
          />
        </Field>
        {photos.length > 0 && (
          <ul className="ui-ds-gon" aria-label="Ảnh sẽ gửi">
            {photos.map((p) => (
              <li key={p.key}>
                <Camera aria-hidden="true" size={16} /> {p.file.name || 'anh.jpg'}{' '}
                <Button variant="chu" small onClick={() => setPhotos((list) => list.filter((x) => x.key !== p.key))}>
                  Bỏ ảnh
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {error && <Notice tone="loi">{error}</Notice>}
      <FormActions>
        <Button disabled={busy} onClick={() => void submit()}>
          {busy ? 'Đang gửi…' : 'Gửi báo hỏng'}
        </Button>
      </FormActions>
    </form>
  );
}

export function WorkOrderDetailPage({ id }: { id: string }) {
  const me = useMe();
  const order = useLoad(() => api.get<WorkOrderDetail>(`/lenh-sua-chua/${id}`), [id]);
  const photoFailed = typeof window !== 'undefined' && window.location.hash.includes('anhLoi=1');
  return (
    <section>
      <Breadcrumb items={[{ label: 'Máy thi công', href: href('may-thi-cong') }, { label: 'Lệnh sửa chữa', href: href('may-thi-cong/lenh-sua-chua') }, { label: order.data?.soLenh ?? '…' }]} />
      <Status state={order}>
        {(o) => (
          <>
            <PageHeader title={`Lệnh ${o.soLenh} — ${o.maMay} ${o.tenMay}`} status={orderBadge(o.trangThai)}>
              <p className="ui-chu-phu">
                {KIND_LABELS[o.loai]}
                {o.mucDo ? ` · ${SEVERITY_LABELS[o.mucDo] ?? o.mucDo}` : ''} · <a href={href(`may/${o.mayId}`)}>Hồ sơ máy</a>
              </p>
            </PageHeader>
            {photoFailed && <Notice tone="cho">Đã báo hỏng nhưng có ảnh chưa gửi được; hãy đính kèm lại ở khối "Ảnh, biên bản".</Notice>}
            {o.canhBaoDongHo && <Notice tone="cho">{o.canhBaoDongHo}</Notice>}
            <Card title="Nội dung">
              <InfoRows
                rows={[
                  ['Mô tả', o.moTa],
                  ['Báo lúc', dateTime(o.baoLuc)],
                  ['Người, đơn vị sửa', o.tenNguoiSua ?? '—'],
                  ['Dừng máy', o.phutDungMay ? `${minutesText(o.phutDungMay)} giờ${o.dangDungMay ? ' (đang dừng)' : ''}` : 'Không'],
                  ['Kết quả', o.ketQua ?? '—'],
                  ...(o.duocXemTien ? ([['Chi phí ngoài', o.chiPhiNgoai ? `${formatMoney(o.chiPhiNgoai)} đồng${o.soChungTuChiPhi ? ` (chứng từ ${o.soChungTuChiPhi})` : ''}` : '—']] as [string, ReactNode][]) : []),
                ]}
              />
            </Card>
            {can(me.data, 'MAY_SUA_CHUA_XU_LY', o.duAnId) && WORK_ORDER_NEXT[o.trangThai].length > 0 && <TransitionPanel order={o} onDone={order.reload} />}
            <Card title="Dòng thời gian trạng thái">
              <ol className="ui-ds-gon" aria-label="Lịch sử trạng thái">
                {o.lichSu.map((e, i) => (
                  <li key={i}>
                    <strong>{dateTime(e.luc)}</strong> — {e.tuTrangThai ? `${WORK_ORDER_STATUS[e.tuTrangThai][0]} → ` : ''}
                    {WORK_ORDER_STATUS[e.sangTrangThai][0]}
                    {e.ghiChu ? `: ${e.ghiChu}` : ''}
                  </li>
                ))}
              </ol>
            </Card>
            <Card title="Phụ tùng đã xuất">
              <DataTable
                caption="Phụ tùng đã xuất cho lệnh"
                columns={[
                  { key: 'phieu', header: 'Phiếu xuất', render: (p) => <a href={href(`phieu-kho/${p.phieuId}`)}>{p.soPhieu}</a> },
                  { key: 'ngay', header: 'Ngày', render: (p) => formatDate(p.ngay) },
                  { key: 'vt', header: 'Vật tư', wide: true, render: (p) => `${p.maVatTu} — ${p.tenVatTu}` },
                  { key: 'sl', header: 'Số lượng', numeric: true, render: (p) => `${scaledText(p.soLuong)} ${p.donVi}` },
                  ...(o.duocXemTien ? [{ key: 'gt', header: 'Giá trị (đồng)', numeric: true, render: (p: WorkOrderDetail['phuTung'][number]) => (p.giaTri ? formatMoney(p.giaTri) : '') }] : []),
                ]}
                rows={o.phuTung}
                rowKey={(p, i) => `${p.phieuId}-${i}`}
                empty={{ title: 'Chưa xuất phụ tùng nào.', hint: 'Thủ kho lập phiếu xuất cho máy và chọn lệnh ở từng dòng.' }}
              />
            </Card>
            <OrderAttachments orderId={o.id} canAdd={can(me.data, 'MAY_BAO_HONG', o.duAnId) || can(me.data, 'MAY_SUA_CHUA_XU_LY', o.duAnId)} />
          </>
        )}
      </Status>
    </section>
  );
}

function TransitionPanel({ order: o, onDone }: { order: WorkOrderDetail; onDone: () => void }) {
  const [target, setTarget] = useState<WorkOrderStatus | null>(null);
  const [note, setNote] = useState('');
  const [repairer, setRepairer] = useState(o.tenNguoiSua ?? '');
  const [result, setResult] = useState('');
  const [meter, setMeter] = useState('');
  const [cost, setCost] = useState('');
  const [doc, setDoc] = useState('');
  const body = (): Record<string, unknown> => {
    const b: Record<string, unknown> = { trangThai: target, ghiChu: note || null };
    if (target === 'DA_DUYET' || target === 'DANG_SUA') b.tenNguoiSua = repairer || null;
    if (target === 'XONG') {
      b.ketQua = result || null;
      if (meter.trim()) b.soDongHo = meter.trim().replace(',', '.');
      if (o.duocXemTien && cost.trim()) b.chiPhiNgoai = parseMoneyInput(cost, 'Chi phí ngoài');
      if (doc.trim()) b.soChungTuChiPhi = doc;
    }
    return b;
  };
  return (
    <Card title="Xử lý lệnh">
      <div className="ui-thanh" role="group" aria-label="Bước tiếp theo">
        {WORK_ORDER_NEXT[o.trangThai].map((s) => (
          <Button key={s} variant={s === 'HUY' ? 'nguy-hiem' : target === s ? 'chinh' : 'phu'} aria-pressed={target === s} onClick={() => setTarget(s)}>
            {TRANSITION_LABELS[s]}
          </Button>
        ))}
      </div>
      {target && (
        <form onSubmit={(e) => e.preventDefault()} aria-label={TRANSITION_LABELS[target]}>
          <div className="ui-luoi-o">
            {(target === 'DA_DUYET' || target === 'DANG_SUA') && <TextInput label="Người hoặc đơn vị sửa" value={repairer} onChange={(e) => setRepairer(e.target.value)} />}
            {target === 'XONG' && <TextArea label="Kết quả sửa chữa, bảo dưỡng" required value={result} onChange={(e) => setResult(e.target.value)} />}
            {target === 'XONG' && <TextInput label="Số đồng hồ lúc xong" hint="Bắt buộc với máy có đồng hồ." inputMode="decimal" value={meter} onChange={(e) => setMeter(e.target.value)} />}
            {target === 'XONG' && o.duocXemTien && <TextInput label="Chi phí ngoài (đồng)" inputMode="numeric" value={cost} onChange={(e) => setCost(e.target.value)} />}
            {target === 'XONG' && <TextInput label="Số chứng từ chi phí" value={doc} onChange={(e) => setDoc(e.target.value)} />}
            <TextInput label="Ghi chú" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <FormActions>
            <ActionButton
              variant={target === 'HUY' ? 'nguy-hiem' : 'chinh'}
              confirm={target === 'HUY' ? 'Hủy lệnh này?' : undefined}
              action={() => api.post(`/lenh-sua-chua/${o.id}/chuyen`, body())}
              onDone={() => {
                setTarget(null);
                onDone();
              }}
            >
              Xác nhận: {TRANSITION_LABELS[target]}
            </ActionButton>
          </FormActions>
        </form>
      )}
    </Card>
  );
}

// M22-6b: ảnh báo hỏng máy, biên bản sửa chữa — thành phần ảnh có dấu (PDF biên bản vẫn tải lên được).
function OrderAttachments({ orderId, canAdd }: { orderId: string; canAdd: boolean }) {
  return (
    <Card title="Ảnh, biên bản">
      <EvidencePhotos title="Tệp của lệnh" doiTuong="WorkOrder" doiTuongId={orderId} canAdd={canAdd} allowFiles emptyText="Chưa có ảnh, biên bản." />
    </Card>
  );
}

// ---------------------------------------------------------------- Cấu hình

/** Bỏ trường `macDinh` máy chủ trả kèm (đầu vào cấu hình của máy chủ không nhận trường lạ). */
function withoutDefaults<T extends { macDinh?: unknown }>(value: T): Omit<T, 'macDinh'> {
  const { macDinh: _ignored, ...rest } = value;
  return rest;
}

function ListArea({ label, value, onChange, hint }: { label: string; value: string[]; onChange: (v: string[]) => void; hint?: string }) {
  const [text, setText] = useState(value.join('\n'));
  return (
    <TextArea
      label={label}
      hint={hint ?? 'Mỗi dòng một mục.'}
      rows={Math.min(10, Math.max(3, value.length + 1))}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(linesToList(e.target.value));
      }}
    />
  );
}

export function ConfigScreen({ me }: { me: MeInfo | null }) {
  const machine = useLoad(() => api.get<MachineConfig>('/cau-hinh-may-thi-cong'), []);
  const labor = useLoad(() => api.get<LaborConfig>('/cau-hinh-cham-cong'), []);
  if (me && !can(me, 'MAY_CAU_HINH', null)) return <Notice tone="loi">Bạn không có quyền sửa cấu hình máy thi công, chấm công (cần quyền MAY_CAU_HINH toàn công ty).</Notice>;
  return (
    <>
      <Status state={machine}>{(c) => <MachineConfigForm initial={c} onSaved={machine.reload} />}</Status>
      <Status state={labor}>{(c) => <LaborConfigForm initial={c} onSaved={labor.reload} />}</Status>
    </>
  );
}

function NumberInput({ label, value, onChange, hint }: { label: string; value: number; onChange: (v: number) => void; hint?: string }) {
  return <TextInput label={label} hint={hint} inputMode="numeric" value={String(value)} onChange={(e) => onChange(/^\d+$/.test(e.target.value) ? Number(e.target.value) : 0)} />;
}

function MachineConfigForm({ initial, onSaved }: { initial: MachineConfig; onSaved: () => void }) {
  const [c, setC] = useState(() => withoutDefaults(initial));
  const [saved, setSaved] = useState(false);
  const set = (patch: Partial<typeof c>) => {
    setSaved(false);
    setC((x) => ({ ...x, ...patch }));
  };
  return (
    <Card title="Máy thi công (mayThiCong)">
      <ListArea label="Danh mục loại máy" value={c.danhMucLoaiMay} onChange={(v) => set({ danhMucLoaiMay: v })} />
      <div className="ui-luoi-o">
        <NumberInput label="Lệch đồng hồ cho phép (phút)" value={c.phutLechDongHoChoPhep} onChange={(v) => set({ phutLechDongHoChoPhep: v })} />
        <NumberInput label="Ngưỡng lệch tiêu hao (%)" value={c.nguongLechTieuHaoPhanTram} onChange={(v) => set({ nguongLechTieuHaoPhanTram: v })} />
        <NumberInput label="Số ngày đánh giá tiêu hao" value={c.soNgayDanhGiaTieuHao} onChange={(v) => set({ soNgayDanhGiaTieuHao: v })} />
        <NumberInput label="Nhắc lệnh tồn sau (ngày)" value={c.soNgayNhacLenhTon} onChange={(v) => set({ soNgayNhacLenhTon: v })} />
        <NumberInput label="Nhắc trước ngày trả máy thuê (ngày)" value={c.soNgayNhacTruocTraMay} onChange={(v) => set({ soNgayNhacTruocTraMay: v })} />
        <NumberInput label="Máy thuê nằm không từ (ngày làm việc)" value={c.soNgayMayThueNamKhong} onChange={(v) => set({ soNgayMayThueNamKhong: v })} />
        <NumberInput label="Tầm nhìn bảng điều phối (tuần)" value={c.soTuanDieuPhoi ?? 4} onChange={(v) => set({ soTuanDieuPhoi: v })} />
        <NumberInput
          label="Tính giờ máy chờ vào chi phí (%)"
          hint="Do 368 quyết; 0 = giờ chờ không tính. Áp cho thẻ duyệt sau khi lưu."
          value={Math.round((c.tyLeGioChoPhanVan ?? 0) / 100)}
          onChange={(v) => set({ tyLeGioChoPhanVan: Math.min(v, 100) * 100 })}
        />
      </div>
      {saved && <Notice tone="dat">Đã lưu cấu hình máy thi công.</Notice>}
      <FormActions>
        <ActionButton
          action={() => api.put('/cau-hinh-may-thi-cong', c)}
          onDone={() => {
            setSaved(true);
            onSaved();
          }}
        >
          Lưu cấu hình máy
        </ActionButton>
      </FormActions>
    </Card>
  );
}

function LaborConfigForm({ initial, onSaved }: { initial: LaborConfig; onSaved: () => void }) {
  const [c, setC] = useState(() => withoutDefaults(initial));
  const [hours, setHours] = useState({ motCong: minutesText(initial.phutMotCong), toiDa: minutesText(initial.phutToiDaMotCa) });
  const [saved, setSaved] = useState(false);
  const set = (patch: Partial<typeof c>) => {
    setSaved(false);
    setC((x) => ({ ...x, ...patch }));
  };
  return (
    <Card title="Chấm công (chamCong)">
      <div className="ui-luoi-o">
        <TextInput label="Số giờ một công" inputMode="decimal" value={hours.motCong} onChange={(e) => setHours((h) => ({ ...h, motCong: e.target.value }))} />
        <TextInput label="Giờ tối đa một ca (chặn nhập nhầm)" inputMode="decimal" value={hours.toiDa} onChange={(e) => setHours((h) => ({ ...h, toiDa: e.target.value }))} />
        <NumberInput label="Bước nhập giờ (phút)" value={c.buocPhut} onChange={(v) => set({ buocPhut: v })} />
        <NumberInput label="Nhắc thẻ chưa duyệt sau (ngày)" value={c.soNgayNhacChuaDuyet} onChange={(v) => set({ soNgayNhacChuaDuyet: v })} />
      </div>
      <ListArea label="Danh mục nghề" value={c.danhMucNghe} onChange={(v) => set({ danhMucNghe: v })} />
      <ListArea label="Lý do vắng" value={c.lyDoVang} onChange={(v) => set({ lyDoVang: v })} />
      <ListArea label="Lý do máy chờ" value={c.lyDoMayCho} onChange={(v) => set({ lyDoMayCho: v })} />
      <FaceConfigFields value={c.anhKhuonMat ?? { bat: false, soNgayLuu: null, noiDungThongBao: null }} onChange={(anhKhuonMat) => set({ anhKhuonMat })} />
      {saved && <Notice tone="dat">Đã lưu cấu hình chấm công.</Notice>}
      <FormActions>
        <ActionButton
          action={async () => api.put('/cau-hinh-cham-cong', { ...c, phutMotCong: parseHours(hours.motCong, 'Số giờ một công'), phutToiDaMotCa: parseHours(hours.toiDa, 'Giờ tối đa một ca') })}
          onDone={() => {
            setSaved(true);
            onSaved();
          }}
        >
          Lưu cấu hình chấm công
        </ActionButton>
      </FormActions>
    </Card>
  );
}

/** CC-QR-1 (docs/76 mục 2; PL-86 CHUA-DOI-CHIEU): bật chụp ảnh khuôn mặt khi chấm công. Không bật được khi chưa có số ngày lưu. */
function FaceConfigFields({ value, onChange }: { value: NonNullable<LaborConfig['anhKhuonMat']>; onChange: (v: NonNullable<LaborConfig['anhKhuonMat']>) => void }) {
  const [days, setDays] = useState(value.soNgayLuu === null ? '' : String(value.soNgayLuu));
  return (
    <FormSection title="Ảnh khuôn mặt khi chấm công">
      <Notice passive>
        Chỉ chụp người đã tự bấm đồng ý; máy không nhận diện khuôn mặt. Chỉ người chấm và chỉ huy xem ảnh, mỗi lần mở đều ghi nhật ký. Ảnh tự xóa sau số ngày lưu. Pháp chế 368 cần xem nội dung thông báo và số ngày lưu trước khi dùng trên dữ liệu thật (PL-86, chưa đối chiếu văn bản gốc).
      </Notice>
      <CheckInput checked={value.bat} onChange={(e) => onChange({ ...value, bat: e.target.checked })}>Bật chụp ảnh khuôn mặt khi chấm vào / ra</CheckInput>
      <TextInput
        label="Số ngày lưu ảnh"
        inputMode="numeric"
        hint="Để trống thì không bật được. Phần mềm không tự đặt con số này."
        value={days}
        onChange={(e) => {
          setDays(e.target.value);
          const n = e.target.value.trim();
          onChange({ ...value, soNgayLuu: /^\d+$/.test(n) ? Number(n) : null });
        }}
      />
      <TextArea
        label="Nội dung thông báo xin đồng ý (để trống dùng câu mặc định của phần mềm)"
        rows={4}
        voice={false}
        value={value.noiDungThongBao ?? ''}
        onChange={(e) => onChange({ ...value, noiDungThongBao: e.target.value.trim() ? e.target.value : null })}
      />
    </FormSection>
  );
}

// ---------------------------------------------------------------- Đơn giá nội bộ

interface LaborRateRow {
  id: string;
  congNhanId: string | null;
  maCongNhan: string | null;
  tenCongNhan: string | null;
  nghe: string | null;
  bac: number | null;
  tuNgay: string;
  soTien: string;
  ghiChu: string | null;
}
interface WorkerOption {
  id: string;
  ma: string | null;
  hoTen: string | null;
}

export function InternalRates({ me }: { me: MeInfo | null }) {
  if (me && !can(me, 'DON_GIA_NOI_BO_XEM')) return <Notice tone="loi">Bạn không có quyền xem đơn giá nội bộ (cần quyền DON_GIA_NOI_BO_XEM).</Notice>;
  return (
    <>
      <LaborRates />
      <MachineRatesByMachine />
    </>
  );
}

function LaborRates() {
  const rates = useLoad(() => api.get<LaborRateRow[]>('/don-gia-cong'), []);
  const config = useLoad(() => api.get<LaborConfig>('/cau-hinh-cham-cong'), []);
  const workers = useLoad(() => api.get<WorkerOption[]>('/cong-nhan').catch(() => [] as WorkerOption[]), []);
  const [kind, setKind] = useState<'NGHE' | 'NGUOI'>('NGHE');
  const [trade, setTrade] = useState('');
  const [grade, setGrade] = useState('');
  const [workerId, setWorkerId] = useState('');
  const [from, setFrom] = useState(todayVietnam());
  const [amount, setAmount] = useState('');
  const today = todayVietnam();
  const columns: Column<LaborRateRow>[] = [
    { key: 'ap', header: 'Áp dụng cho', wide: true, render: (r) => (r.congNhanId ? `Riêng ${r.maCongNhan ?? ''} ${r.tenCongNhan ?? ''}`.trim() : `${r.nghe}${r.bac ? ` bậc ${r.bac}` : ' (mọi bậc)'}`) },
    { key: 'tuNgay', header: 'Hiệu lực từ', render: (r) => formatDate(r.tuNgay) },
    { key: 'soTien', header: 'Đơn giá (đồng/công)', numeric: true, render: (r) => formatMoney(r.soTien) },
    { key: 'ghiChu', header: 'Ghi chú', render: (r) => r.ghiChu ?? '' },
    { key: 'xoa', header: '', render: (r) => (r.tuNgay > today ? <ActionButton variant="chu" small confirm="Xóa dòng đơn giá chưa đến ngày hiệu lực?" action={() => api.delete(`/don-gia-cong/${r.id}`)} onDone={rates.reload}>Xóa</ActionButton> : null) },
  ];
  return (
    <Card title="Đơn giá công nội bộ">
      <p className="ui-chu-phu ui-chu-nho">Thứ tự tra: riêng công nhân → nghề × bậc → nghề (mọi bậc). Đổi giá thì thêm dòng mới với ngày hiệu lực mới; chỉ xóa được dòng chưa đến ngày hiệu lực.</p>
      <Status state={rates}>{(rows) => <DataTable caption="Đơn giá công" columns={columns} rows={rows} rowKey={(r) => r.id} empty={{ title: 'Chưa có đơn giá công nào.' }} />}</Status>
      <div className="ui-thanh" role="group" aria-label="Thêm đơn giá công">
        <SelectInput label="Áp dụng theo" value={kind} onChange={(e) => setKind(e.target.value as 'NGHE' | 'NGUOI')}>
          <option value="NGHE">Nghề × bậc</option>
          <option value="NGUOI">Riêng một công nhân</option>
        </SelectInput>
        {kind === 'NGHE' ? (
          <>
            <SelectInput label="Nghề" value={trade} onChange={(e) => setTrade(e.target.value)}>
              <option value="">— Chọn —</option>
              {(config.data?.danhMucNghe ?? []).map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </SelectInput>
            <TextInput label="Bậc (để trống: mọi bậc)" inputMode="numeric" value={grade} onChange={(e) => setGrade(e.target.value)} />
          </>
        ) : (
          <SelectInput label="Công nhân" value={workerId} onChange={(e) => setWorkerId(e.target.value)}>
            <option value="">— Chọn —</option>
            {(workers.data ?? []).map((w) => (
              <option key={w.id} value={w.id}>
                {w.ma ?? ''} {w.hoTen ?? ''}
              </option>
            ))}
          </SelectInput>
        )}
        <DateInput label="Hiệu lực từ ngày" value={from} onChange={(e) => setFrom(e.target.value)} />
        <TextInput label="Đơn giá (đồng/công)" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <ActionButton
          action={() => {
            if (grade.trim() && !/^\d+$/.test(grade.trim())) return Promise.reject(new Error('Bậc ghi số nguyên.'));
            return api.post('/don-gia-cong', {
              ...(kind === 'NGHE' ? { nghe: trade || null, bac: grade.trim() ? Number(grade.trim()) : null } : { congNhanId: workerId || null }),
              tuNgay: from, soTien: parseMoneyInput(amount, 'Đơn giá'),
            });
          }}
          onDone={() => {
            setAmount('');
            rates.reload();
          }}
        >
          Thêm đơn giá công
        </ActionButton>
      </div>
    </Card>
  );
}

function MachineRatesByMachine() {
  const machines = useLoad(() => api.get<MachineRow[]>('/may'), []);
  const [machineId, setMachineId] = useState('');
  const selected = (machines.data ?? []).find((m) => m.id === machineId) ?? null;
  const rates = useLoad(() => (machineId ? api.get<MachineRateRow[]>(`/may/${machineId}/don-gia`) : Promise.resolve([] as MachineRateRow[])), [machineId]);
  return (
    <Card title="Đơn giá giờ máy nội bộ">
      <Status state={machines}>
        {(rows) => (
          <DataTable
            caption="Đơn giá giờ máy hiện hành"
            columns={[
              { key: 'ma', header: 'Máy', render: (m) => <a href={href(`may/${m.id}`)}>{m.ma}</a> },
              { key: 'ten', header: 'Tên', wide: true, render: (m) => m.ten },
              { key: 'gia', header: 'Đơn giá hiện hành', numeric: true, render: (m) => (m.donGiaHienHanh ? `${formatMoney(m.donGiaHienHanh)} đồng/${m.donViDonGia === 'CA' ? 'ca' : 'giờ'}` : 'Chưa có') },
              { key: 'nl', header: 'Gồm nhiên liệu', render: (m) => (m.donGiaGomNhienLieu === null ? '' : m.donGiaGomNhienLieu ? 'Có' : 'Không') },
              { key: 'chon', header: '', render: (m) => <Button variant="chu" small onClick={() => setMachineId(m.id)}>Xem, thêm</Button> },
            ]}
            rows={rows.filter((m) => m.soHuu === 'CUA_368')}
            rowKey={(m) => m.id}
            empty={{ title: 'Chưa có máy của 368 trong danh mục.' }}
          />
        )}
      </Status>
      {selected && (
        <FormSection title={`Đơn giá của ${selected.ma} — ${selected.ten}`}>
          <Status state={rates}>{(rows) => <RateTable rows={rows} onChanged={() => { rates.reload(); machines.reload(); }} />}</Status>
          <RateForm machine={selected} onDone={() => { rates.reload(); machines.reload(); }} />
        </FormSection>
      )}
      <p className="ui-chu-phu ui-chu-nho">Máy thuê không có đơn giá giờ máy nội bộ; đơn giá thuê ghi ở hợp đồng thuê (thẻ Thuê của máy).</p>
    </Card>
  );
}
