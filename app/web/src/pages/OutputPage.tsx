// M21-9 (docs/54 mục 6.1, ba thẻ đầu): màn hình SẢN LƯỢNG của dự án. Ba thẻ sau (Năng suất, Hao hụt, Huy động nguồn lực) là M21-10, ở OutputMore.tsx.
// - Kế hoạch – thực hiện: chọn năm, hợp đồng, phiên bản kế hoạch đang so, thước đo chính; ô số liệu; bảng tháng × (kế hoạch, nhật ký,
//   nghiệm thu, thanh toán, %) có dòng cộng quý; biểu đồ cột SVG tự vẽ (như Gantt M12); bảng theo hạng mục; bấm ô ra bản ghi gốc; xuất Excel.
// - Kế hoạch: các phiên bản; lưới hạng mục/dòng BOQ × tháng (ô nhập khối lượng, dòng không có BOQ nhập giá trị); khởi tạo từ tiến độ, nhập
//   Excel (đọc thử rồi mới ghi), trình duyệt, duyệt, trả lại, hủy; cảnh báo vượt khối lượng hợp đồng (máy chủ trả, không chặn).
// - Giá thành ngày: chọn ngày; bảng dòng công việc có hoạt động (khối lượng, giờ công/đv, giờ máy/đv, vật tư chính/đv, so định mức tô màu,
//   đơn giá và so dự toán chỉ khi có CHI_PHI_XEM, cờ thiếu số liệu); bấm dòng ra chi tiết ngày (chứng từ gốc) và biểu đồ đường hao phí.
//   Dưới 900px: mỗi dòng một thẻ gọn đỏ/vàng/xanh, không tràn ngang ở 390px.
// Mọi con số do máy chủ trả; số tiền người không được xem là null → "không được xem". Nút chỉ ẩn bớt theo quyền, máy chủ vẫn quyết.
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { FileSpreadsheet, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import {
  Breadcrumb, Button, Card, CheckInput, DataTable, DateInput, Dialog, FormActions, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextInput, type Column,
} from '../components/ui';
import { formatDate, formatMoney, formatQuantity, formatRateBp } from '../format';
import {
  addGridRow, barChart, buildPlanGrid, consumptionPoints, FLAG_LABELS, gridToLines, LEVEL_LABELS, levelTone, mainMaterial, MEASURES, measureValue, monthRange, MONTHS,
  monthTableRows, OUTPUT_TABS, PLAN_STATUS_LABELS, PLAN_STATUS_TONES, rowLevel, sourceHref,
  type BoqLineOption, type DailyReport, type DailySeries, type DailySources, type GridRow, type Measure, type MonthTableRow, type OutputReport, type OutputTab, type PlanDetail,
  type PlanImportResult, type PlanList, type SourceList,
} from '../output/model';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';
import { LossTab, ProductivityTab, ResourceTab } from './OutputMore';

interface ContractOption {
  id: string;
  number: string;
  direction: string;
}
const money = (v: string | null) => (v === null ? 'không được xem' : formatMoney(v));
const thisYear = () => new Date().getFullYear();
const todayIso = () => {
  const d = new Date(Date.now() + 7 * 3_600_000);
  return d.toISOString().slice(0, 10);
};
const YEARS = () => [thisYear() - 2, thisYear() - 1, thisYear(), thisYear() + 1, thisYear() + 2];

function useMainContracts(projectId: string) {
  return useLoad(() => api.get<ContractOption[]>(`/du-an/${projectId}/hop-dong`).then((r) => r.filter((c) => c.direction === 'NHAN_THAU')).catch(() => [] as ContractOption[]), [projectId]);
}

// ---------------------------------------------------------------- Kế hoạch – thực hiện

function BarChart({ report, measure }: { report: OutputReport; measure: Measure }) {
  const { bars, coSo } = barChart(report.thang, measure);
  if (!report.duocXemGiaTri || !coSo) return null;
  const W = 640;
  const H = 200;
  const pad = 24;
  const slot = (W - pad * 2) / 12;
  const bw = slot * 0.32;
  const y = (r: number) => H - pad - r * (H - pad * 2);
  const label = `Biểu đồ cột kế hoạch – thực hiện ${MEASURES.find(([m]) => m === measure)?.[1].toLowerCase() ?? ''} theo tháng năm ${report.nam}`;
  return (
    <figure className="ui-bieu-do-cot">
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        <line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} stroke="currentColor" strokeOpacity={0.3} />
        {bars.map((b, i) => {
          const x0 = pad + i * slot + slot * 0.15;
          return (
            <g key={b.thang}>
              <rect className="mo-cot" x={x0} y={y(b.keHoach)} width={bw} height={H - pad - y(b.keHoach)} fill="var(--chu-phu)" fillOpacity={0.45}>
                <title>{`Tháng ${b.thang} — kế hoạch ${money(report.thang[i]!.keHoach)} đ`}</title>
              </rect>
              <rect className="mo-cot" x={x0 + bw + 2} y={y(b.thucHien)} width={bw} height={H - pad - y(b.thucHien)} fill="var(--mau-chinh)">
                <title>{`Tháng ${b.thang} — thực hiện ${money(measureValue(report.thang[i]!, measure))} đ`}</title>
              </rect>
              <text x={x0 + bw} y={H - 8} textAnchor="middle" fontSize={10} fill="currentColor">
                {`T${b.thang}`}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="ui-chu-phu">Cột xám: kế hoạch · cột màu: thực hiện ({MEASURES.find(([m]) => m === measure)?.[1].toLowerCase()}). Số chi tiết ở bảng bên dưới.</figcaption>
    </figure>
  );
}

interface SourceQuery {
  title: string;
  thuocDo: Measure;
  tuNgay: string;
  denNgay: string;
  hangMucId?: string;
  dongBoqKey?: string;
}

function SourcesDialog({ projectId, contractId, query, onClose }: { projectId: string; contractId: string; query: SourceQuery; onClose: () => void }) {
  const qs = new URLSearchParams({ thuocDo: query.thuocDo, tuNgay: query.tuNgay, denNgay: query.denNgay });
  if (contractId) qs.set('hopDongId', contractId);
  if (query.hangMucId) qs.set('hangMucId', query.hangMucId);
  if (query.dongBoqKey) qs.set('dongBoqKey', query.dongBoqKey);
  const state = useLoad(() => api.get<SourceList>(`/du-an/${projectId}/san-luong/thuc-hien/goc?${qs.toString()}`), [qs.toString()]);
  return (
    <Dialog open title={`Bản ghi gốc — ${query.title}`} onClose={onClose}>
      <Status state={state}>
        {(s) => (
          <>
            <DataTable
              caption="Bản ghi gốc của ô sản lượng"
              columns={[
                { key: 'ngay', header: 'Ngày', render: (r) => formatDate(r.ngay) },
                { key: 'nhan', header: 'Bản ghi', wide: true, render: (r) => <a href={href(sourceHref(r))}>{r.nhan}</a> },
                { key: 'hd', header: 'Hợp đồng', render: (r) => r.soHopDong },
                { key: 'gt', header: 'Giá trị phần 368', numeric: true, render: (r) => money(r.giaTri) },
              ]}
              rows={s.banGhi}
              rowKey={(r) => `${r.loai}|${r.id}|${r.hopDongId}`}
              empty={{ title: 'Không có bản ghi nào trong khoảng này.' }}
            />
            <p className="ui-chu-phu">
              Tổng {money(s.tong)} · {s.ghiChu}
            </p>
          </>
        )}
      </Status>
    </Dialog>
  );
}

function ActualTab({ projectId }: { projectId: string }) {
  const contracts = useMainContracts(projectId);
  const [year, setYear] = useState(thisYear());
  const [contractId, setContractId] = useState('');
  const [version, setVersion] = useState('');
  const [measure, setMeasure] = useState<Measure | ''>('');
  const [month, setMonth] = useState('');
  const [source, setSource] = useState<SourceQuery | null>(null);
  const qs = new URLSearchParams({ nam: String(year) });
  if (contractId) qs.set('hopDongId', contractId);
  if (contractId && version !== '') qs.set('phienBan', version);
  if (measure) qs.set('thuocDo', measure);
  const reportQs = new URLSearchParams(qs);
  if (month) reportQs.set('thang', month);
  const report = useLoad(() => api.get<OutputReport>(`/du-an/${projectId}/san-luong/thuc-hien?${reportQs.toString()}`), [projectId, reportQs.toString()]);
  const plans = useLoad(() => (contractId ? api.get<PlanList>(`/du-an/${projectId}/san-luong/ke-hoach?nam=${year}&hopDongId=${contractId}`) : Promise.resolve(null)), [projectId, year, contractId]);
  const approved = (plans.data?.phienBan ?? []).filter((p) => p.trangThai === 'DA_DUYET');
  return (
    <>
      <div className="ui-luoi-o">
        <SelectInput label="Năm" value={year} onChange={(e) => { setYear(Number(e.target.value)); setVersion(''); }}>
          {YEARS().map((y) => <option key={y} value={y}>{y}</option>)}
        </SelectInput>
        <SelectInput label="Hợp đồng nhận thầu" value={contractId} onChange={(e) => { setContractId(e.target.value); setVersion(''); }}>
          <option value="">Tất cả</option>
          {(contracts.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.number}</option>)}
        </SelectInput>
        <SelectInput label="Phiên bản kế hoạch đang so" value={version} onChange={(e) => setVersion(e.target.value)} disabled={!contractId} hint={contractId ? undefined : 'Chọn một hợp đồng để so với phiên bản khác.'}>
          <option value="">Bản đã duyệt đang hiệu lực</option>
          {approved.map((p) => <option key={p.id} value={p.phienBan}>{`Phiên bản ${p.phienBan}${p.phienBan === 0 ? ' (gốc)' : ''}`}</option>)}
        </SelectInput>
        <SelectInput label="Thước đo chính" value={measure} onChange={(e) => setMeasure(e.target.value as Measure | '')}>
          <option value="">Theo cấu hình</option>
          {MEASURES.map(([m, l]) => <option key={m} value={m}>{l}</option>)}
        </SelectInput>
      </div>
      <Status state={report}>
        {(r) => {
          const m = r.thuocDoTinhPhanTram;
          const thisMonth = r.thang.find((t) => t.thang === r.luyKeTuDauNam.denThang) ?? null;
          const open = (title: string, thuocDo: Measure, range: { tuNgay: string; denNgay: string }, extra: Partial<SourceQuery> = {}) => setSource({ title, thuocDo, ...range, ...extra });
          const cell = (row: { keHoach: string | null } & Record<'nhatKy' | 'nghiemThu' | 'thanhToan', string | null>, which: Measure, title: string, range: { tuNgay: string; denNgay: string }, extra: Partial<SourceQuery> = {}) => {
            const v = measureValue(row, which);
            return r.duocXemGiaTri ? <Button small variant="phu" onClick={() => open(title, which, range, extra)}>{formatMoney(v)}</Button> : money(v);
          };
          const rangeOf = (row: MonthTableRow) => (row.kind === 'thang' ? monthRange(r.nam, row.thang) : { tuNgay: monthRange(r.nam, row.quy * 3 - 2).tuNgay, denNgay: monthRange(r.nam, row.quy * 3).denNgay });
          const nameOf = (row: MonthTableRow) => (row.kind === 'thang' ? `Tháng ${row.thang}/${r.nam}` : `Cộng quý ${row.quy}`);
          const monthCols: Column<MonthTableRow>[] = [
            { key: 'ky', header: 'Kỳ', render: (row) => (row.kind === 'quy' ? <strong>{nameOf(row)}</strong> : nameOf(row)) },
            { key: 'kh', header: 'Kế hoạch', numeric: true, render: (row) => money(row.keHoach) },
            { key: 'nk', header: 'Theo nhật ký', numeric: true, render: (row) => cell(row, 'NHAT_KY', `${nameOf(row)} — nhật ký`, rangeOf(row)) },
            { key: 'nt', header: 'Theo nghiệm thu', numeric: true, render: (row) => cell(row, 'NGHIEM_THU', `${nameOf(row)} — nghiệm thu`, rangeOf(row)) },
            { key: 'tt', header: 'Theo thanh toán chốt', numeric: true, render: (row) => cell(row, 'THANH_TOAN_CHOT', `${nameOf(row)} — thanh toán`, rangeOf(row)) },
            { key: 'tl', header: '% hoàn thành', numeric: true, render: (row) => formatRateBp(row.tyLeHoanThanhPhanVan) },
          ];
          type WbsRow = OutputReport['bangHangMuc']['dong'][number];
          const table = { tuNgay: r.bangHangMuc.tuNgay, denNgay: r.bangHangMuc.denNgay };
          const wbsCols: Column<WbsRow>[] = [
            { key: 'hm', header: 'Hạng mục', wide: true, render: (h) => `${h.ma ?? ''} ${h.ten}`.trim() },
            { key: 'kh', header: 'Kế hoạch', numeric: true, render: (h) => money(h.keHoach) },
            { key: 'nk', header: 'Theo nhật ký', numeric: true, render: (h) => cell(h, 'NHAT_KY', `${h.ten} — nhật ký`, table, { hangMucId: h.hangMucId ?? 'CHUNG' }) },
            { key: 'nt', header: 'Theo nghiệm thu', numeric: true, render: (h) => cell(h, 'NGHIEM_THU', `${h.ten} — nghiệm thu`, table, { hangMucId: h.hangMucId ?? 'CHUNG' }) },
            { key: 'tt', header: 'Theo thanh toán chốt', numeric: true, render: (h) => cell(h, 'THANH_TOAN_CHOT', `${h.ten} — thanh toán`, table, { hangMucId: h.hangMucId ?? 'CHUNG' }) },
            { key: 'tl', header: '% hoàn thành', numeric: true, render: (h) => formatRateBp(h.tyLeHoanThanhPhanVan) },
          ];
          return (
            <>
              <div className="ui-luoi-o">
                <Button variant="phu" onClick={() => void downloadFile(`/du-an/${projectId}/san-luong/thuc-hien/xuat-excel?${qs.toString()}`, `san-luong-${r.nam}.xlsx`)}>
                  <FileSpreadsheet size={16} aria-hidden="true" /> Xuất Excel
                </Button>
                <Button variant="phu" onClick={() => { window.location.hash = href(`du-an/${projectId}/san-luong/ke-hoach`); }}>
                  <Plus size={16} aria-hidden="true" /> Lập kế hoạch
                </Button>
              </div>
              {!r.duocXemGiaTri && <Notice tone="cho">Bạn không được xem giá trị sản lượng (cần quyền xem sản lượng); vẫn xem được tỷ lệ hoàn thành.</Notice>}
              <p className="ui-chu-phu">
                {r.hopDong.length === 0 ? 'Dự án chưa có hợp đồng nhận thầu. ' : r.hopDong.map((h) => `Hợp đồng ${h.so}: ${h.dangSoVoi ? `so với ${h.dangSoVoi.nhan}` : 'chưa có kế hoạch đã duyệt'}${h.coLienDanh ? ' (liên danh — chỉ phần 368)' : ''}.`).join(' ')}{' '}
                % hoàn thành tính {r.nhanThuocDo}.
              </p>
              <KpiRow>
                <Kpi label={`Kế hoạch năm ${r.nam}`} value={money(r.tongNam.keHoach)} />
                <Kpi label="Thực hiện lũy kế (nhật ký)" value={money(r.luyKeTuDauDuAn.nhatKy)} note={`Từ đầu dự án đến ${formatDate(r.luyKeTuDauDuAn.denNgay)}`} />
                <Kpi label="% hoàn thành từ đầu năm" value={formatRateBp(r.luyKeTuDauNam.tyLeHoanThanhPhanVan)} note={r.luyKeTuDauNam.denThang ? `Đến hết tháng ${r.luyKeTuDauNam.denThang}` : 'Chưa tới năm này'} />
                <Kpi label="Tháng này" value={thisMonth ? money(measureValue(thisMonth, m)) : '—'} note={thisMonth ? `Kế hoạch ${money(thisMonth.keHoach)} · ${formatRateBp(thisMonth.tyLeHoanThanhPhanVan)}` : undefined} />
              </KpiRow>
              {(r.nhatKyChuaGanDongBoq > 0 || r.nhatKyChuaCoDonGia > 0) && (
                <Notice tone="cho">
                  {r.nhatKyChuaGanDongBoq > 0 ? `${r.nhatKyChuaGanDongBoq} ngày nhật ký có khối lượng chưa gắn dòng BOQ. ` : ''}
                  {r.nhatKyChuaCoDonGia > 0 ? `${r.nhatKyChuaCoDonGia} ngày nhật ký có dòng chưa có đơn giá. ` : ''}Phần đó chưa vào sản lượng theo nhật ký.
                </Notice>
              )}
              <DataTable caption="Kế hoạch – thực hiện theo tháng và quý" columns={monthCols} rows={monthTableRows(r)} rowKey={(row) => (row.kind === 'thang' ? `t${row.thang}` : `q${row.quy}`)} />
              <BarChart report={r} measure={m} />
              <h3>Theo hạng mục</h3>
              <div className="ui-luoi-o">
                <SelectInput label="Bảng hạng mục của" value={month} onChange={(e) => setMonth(e.target.value)}>
                  <option value="">Cả năm</option>
                  {MONTHS.map((t) => <option key={t} value={t}>{`Tháng ${t}`}</option>)}
                </SelectInput>
              </div>
              <DataTable caption="Kế hoạch – thực hiện theo hạng mục" columns={wbsCols} rows={r.bangHangMuc.dong} rowKey={(h) => h.hangMucId ?? 'chung'} empty={{ title: 'Chưa có kế hoạch hay thực hiện nào trong kỳ.' }} />
              {r.ghiChu.map((g) => <p key={g} className="ui-chu-phu">{g}</p>)}
              {source && <SourcesDialog projectId={projectId} contractId={contractId} query={source} onClose={() => setSource(null)} />}
            </>
          );
        }}
      </Status>
    </>
  );
}

// ---------------------------------------------------------------- Kế hoạch: phiên bản và lưới nhập

function ReasonDialog({ title, label, onSubmit, onClose }: { title: string; label: string; onSubmit: (lyDo: string) => Promise<unknown>; onClose: () => void }) {
  const [text, setText] = useState('');
  return (
    <Dialog open title={title} onClose={onClose}>
      <TextInput label={label} required value={text} onChange={(e) => setText(e.target.value)} />
      <FormActions>
        <Button variant="phu" onClick={onClose}>Đóng</Button>
        <ActionButton action={() => (text.trim() ? onSubmit(text.trim()) : Promise.reject(new Error('Phải ghi lý do.')))} onDone={onClose}>Xác nhận</ActionButton>
      </FormActions>
    </Dialog>
  );
}

function NewVersionDialog({ projectId, contractId, year, adjusting, onCreated, onClose }: { projectId: string; contractId: string; year: number; adjusting: boolean; onCreated: (id: string) => void; onClose: () => void }) {
  const [form, setForm] = useState({ ngayHieuLuc: todayIso(), lyDo: '', sao: true });
  return (
    <Dialog open title={adjusting ? `Lập phiên bản điều chỉnh năm ${year}` : `Lập kế hoạch sản lượng năm ${year}`} onClose={onClose}>
      <DateInput label="Ngày hiệu lực" value={form.ngayHieuLuc} onChange={(e) => setForm({ ...form, ngayHieuLuc: e.target.value })} />
      {adjusting && (
        <>
          <TextInput label="Lý do điều chỉnh" required value={form.lyDo} onChange={(e) => setForm({ ...form, lyDo: e.target.value })} />
          <CheckInput checked={form.sao} onChange={(e) => setForm({ ...form, sao: e.target.checked })}>Chép các dòng của phiên bản đã duyệt mới nhất</CheckInput>
        </>
      )}
      <FormActions>
        <Button variant="phu" onClick={onClose}>Đóng</Button>
        <ActionButton
          action={() => api.post<PlanDetail>(`/du-an/${projectId}/san-luong/ke-hoach`, { hopDongId: contractId || null, nam: year, ngayHieuLuc: form.ngayHieuLuc, lyDo: form.lyDo || null, ...(adjusting ? { saoTuPhienBanDaDuyet: form.sao } : {}) })}
          onDone={(r) => onCreated((r as PlanDetail).id)}
        >
          Lập phiên bản
        </ActionButton>
      </FormActions>
    </Dialog>
  );
}

function ImportDialog({ planId, onDone, onClose }: { planId: string; onDone: () => void; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [append, setAppend] = useState(false);
  const [result, setResult] = useState<PlanImportResult | null>(null);
  const run = async (write: boolean) => {
    const form = new FormData();
    form.append('tep', file!);
    const q = new URLSearchParams();
    if (write) q.set('ghi', '1');
    if (append) q.set('them', '1');
    const r = await api.upload<PlanImportResult>(`/ke-hoach-san-luong/${planId}/nhap-excel${q.toString() ? `?${q.toString()}` : ''}`, form);
    setResult(r);
    if (r.daGhi) onDone();
    return r;
  };
  return (
    <Dialog open title="Nhập kế hoạch từ Excel" onClose={onClose}>
      <p className="ui-chu-phu">
        Dùng <a href="#" onClick={(e) => { e.preventDefault(); void downloadFile('/tep-mau-ke-hoach-san-luong', 'mau-nhap-ke-hoach-san-luong.xlsx'); }}>tệp mẫu</a> của phần mềm: mỗi dòng một tháng × hạng mục (× dòng BOQ).
      </p>
      <TextInput label="Tệp Excel kế hoạch" type="file" accept=".xlsx" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); }} />
      <CheckInput checked={append} onChange={(e) => setAppend(e.target.checked)}>Thêm vào các dòng đang có (không chọn: thay hết)</CheckInput>
      {result && (
        <Notice tone={result.loi.length ? 'loi' : 'dat'}>
          {result.daGhi ? 'Đã ghi. ' : 'Đọc thử: '}
          {result.soDongHopLe}/{result.soDongDoc} dòng hợp lệ ở trang "{result.trangTinh}"; tổng giá trị {money(result.tongGiaTri)}.
          {result.loi.length > 0 && <span> {result.loi.slice(0, 10).join(' ')}</span>}
        </Notice>
      )}
      <FormActions>
        <Button variant="phu" onClick={onClose}>Đóng</Button>
        {file && <ActionButton variant="phu" action={() => run(false)}>Đọc thử</ActionButton>}
        {file && result && !result.daGhi && result.loi.length === 0 && <ActionButton action={() => run(true)}>Ghi vào kế hoạch</ActionButton>}
      </FormActions>
    </Dialog>
  );
}

function PlanGridEditor({ plan, contractId, editable, onSaved }: { plan: PlanDetail; contractId: string; editable: boolean; onSaved: () => void }) {
  const initial = buildPlanGrid(plan.dong);
  const [rows, setRows] = useState<GridRow[]>(initial.rows);
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [pick, setPick] = useState('');
  // Chỉ nạp lại lưới khi có dữ liệu mới từ máy chủ; lượt chạy đầu sau khi hiện không được xóa ô người dùng vừa gõ.
  const shownPlan = useRef(plan);
  useEffect(() => {
    if (shownPlan.current === plan) return;
    shownPlan.current = plan;
    setRows(buildPlanGrid(plan.dong).rows);
    setDirty(false);
    setErrors([]);
  }, [plan]);
  const canEdit = editable && !initial.nhieuDongMotO;
  const boq = useLoad(() => (canEdit ? api.get<{ dong: BoqLineOption[] }>(`/hop-dong/${contractId}/boq`).then((r) => r.dong) : Promise.resolve([] as BoqLineOption[])), [contractId, canEdit]);
  const setCell = (key: string, m: number, v: string) => {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, o: { ...r.o, [m]: v } } : r)));
    setDirty(true);
  };
  const total = (m: number) => plan.theoThang.find((t) => t.thang === m)?.giaTri ?? null;
  const columns: Column<GridRow>[] = [
    { key: 'nhan', header: 'Hạng mục / dòng BOQ', wide: true, render: (r) => <>{r.nhan}{r.donVi ? <span className="ui-chu-phu"> ({r.donVi})</span> : null}</> },
    ...MONTHS.map((m) => ({
      key: `t${m}`,
      header: `T${m}`,
      numeric: true,
      render: (r: GridRow) => (canEdit
        ? <input className="ui-o-luoi" aria-label={`${r.nhan} tháng ${m}`} inputMode="decimal" value={r.o[m] ?? ''} onChange={(e) => setCell(r.key, m, e.target.value)} size={7} />
        : (r.o[m] ?? '')),
    })),
  ];
  const used = new Set(rows.map((r) => r.dongBoqKey).filter(Boolean));
  const save = async () => {
    const { dong, loi } = gridToLines(rows);
    setErrors(loi);
    if (loi.length) throw new Error('Lưới còn ô chưa hợp lệ.');
    await api.put<PlanDetail>(`/ke-hoach-san-luong/${plan.id}/dong`, { dong });
    setDirty(false);
    onSaved();
  };
  return (
    <>
      {initial.nhieuDongMotO && editable && <Notice tone="cho">Có ô gồm nhiều dòng (ví dụ chia theo tổ đội) nên lưới chỉ để xem; hãy sửa bằng nhập Excel.</Notice>}
      <p className="ui-chu-phu">Dòng BOQ nhập khối lượng (phần mềm tự tính giá trị theo đơn giá hợp đồng); dòng không có BOQ nhập giá trị bằng đồng. Dùng dấu phẩy cho phần lẻ. Hàng cuối "Kế hoạch nghiệm thu" ghi doanh thu dự kiến nghiệm thu với chủ đầu tư theo tháng (đồng, sau thuế), dùng chung phiên bản và duyệt với kế hoạch sản lượng.</p>
      <DataTable
        caption="Lưới kế hoạch sản lượng theo tháng"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.key}
        empty={{ title: 'Phiên bản chưa có dòng nào.', hint: canEdit ? 'Thêm dòng BOQ bên dưới, khởi tạo từ tiến độ hoặc nhập Excel.' : undefined }}
        footer={(c, i) => (i === 0 ? 'Giá trị sản lượng (đ)' : c.key.startsWith('t') ? money(total(Number(c.key.slice(1)))) : null)}
      />
      {plan.tongNamNghiemThu !== undefined && <p className="ui-chu-phu">Kế hoạch nghiệm thu cả năm: {money(plan.tongNamNghiemThu ?? null)}</p>}
      {errors.length > 0 && <Notice tone="loi">{errors.slice(0, 10).join(' ')}</Notice>}
      {canEdit && (
        <div className="ui-luoi-o">
          <SelectInput label="Thêm dòng" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">— chọn —</option>
            <option value="CHUNG">Chung toàn dự án (nhập giá trị)</option>
            {(boq.data ?? []).filter((b) => !used.has(b.lineKey)).map((b) => <option key={b.lineKey} value={b.lineKey}>{`${b.code ?? ''} ${b.description}`.trim()}</option>)}
          </SelectInput>
          <Button variant="phu" disabled={!pick} onClick={() => { setRows((rs) => addGridRow(rs, pick === 'CHUNG' ? null : (boq.data ?? []).find((b) => b.lineKey === pick) ?? null)); setPick(''); }}>
            <Plus size={16} aria-hidden="true" /> Thêm
          </Button>
          <ActionButton action={save}>{dirty ? 'Lưu lưới' : 'Lưu lưới (chưa đổi)'}</ActionButton>
        </div>
      )}
    </>
  );
}

function PlanDetailView({ planId, contractId, meId, can, onChanged }: { planId: string; contractId: string; meId: string | null; can: { sua: boolean; duyet: boolean }; onChanged: () => void }) {
  const state = useLoad(() => api.get<PlanDetail>(`/ke-hoach-san-luong/${planId}`), [planId]);
  const [dialog, setDialog] = useState<'nhap-excel' | 'tra-lai' | 'huy' | null>(null);
  const reload = () => { state.reload(); onChanged(); };
  return (
    <Status state={state}>
      {(p) => {
        const canEdit = can;
        return (
          <Card>
            <h3>
              Phiên bản {p.phienBan}{p.phienBan === 0 ? ' (gốc)' : ''} — hợp đồng {p.soHopDong}, năm {p.nam}{' '}
              <StatusBadge tone={PLAN_STATUS_TONES[p.trangThai]}>{PLAN_STATUS_LABELS[p.trangThai]}</StatusBadge>
            </h3>
            <p className="ui-chu-phu">
              Hiệu lực từ {formatDate(p.ngayHieuLuc)}{p.lyDo ? ` · lý do: ${p.lyDo}` : ''}{p.nguoiLap ? ` · người lập: ${p.nguoiLap}` : ''}{p.nguoiDuyet ? ` · người duyệt: ${p.nguoiDuyet} (${formatDate(p.duyetLuc)})` : ''}
              {' '}· tổng năm {money(p.tongNam)}
            </p>
            {p.lyDoTraLai && p.trangThai === 'NHAP' && <Notice tone="cho">Bị trả lại: {p.lyDoTraLai}</Notice>}
            {p.canhBao.length > 0 && <Notice tone="cho">{p.canhBao.join(' ')} (Chỉ cảnh báo, vẫn lưu được.)</Notice>}
            <PlanGridEditor plan={p} contractId={contractId || p.hopDongId} editable={p.trangThai === 'NHAP' && canEdit.sua} onSaved={reload} />
            <FormActions>
              {p.trangThai === 'NHAP' && canEdit.sua && (
                <>
                  <ActionButton variant="phu" confirm="Khởi tạo từ bản tiến độ đang dùng sẽ THAY các dòng hiện có. Tiếp tục?" action={() => api.post(`/ke-hoach-san-luong/${p.id}/khoi-tao-tu-tien-do`, { cheDo: 'THAY' })} onDone={reload}>
                    Khởi tạo từ tiến độ
                  </ActionButton>
                  <Button variant="phu" onClick={() => setDialog('nhap-excel')}><FileSpreadsheet size={16} aria-hidden="true" /> Nhập Excel</Button>
                  <ActionButton action={() => api.post(`/ke-hoach-san-luong/${p.id}/trinh-duyet`)} onDone={reload}>Trình duyệt</ActionButton>
                </>
              )}
              {p.trangThai === 'CHO_DUYET' && canEdit.duyet && p.nguoiLapId !== meId && (
                <>
                  <ActionButton action={() => api.post(`/ke-hoach-san-luong/${p.id}/duyet`)} onDone={reload}>Duyệt</ActionButton>
                  <Button variant="phu" onClick={() => setDialog('tra-lai')}>Trả lại</Button>
                </>
              )}
              {p.trangThai === 'CHO_DUYET' && p.nguoiLapId === meId && <span className="ui-chu-phu">Người lập không tự duyệt.</span>}
              {(p.trangThai === 'NHAP' || p.trangThai === 'CHO_DUYET') && canEdit.sua && <Button variant="phu" onClick={() => setDialog('huy')}>Hủy phiên bản</Button>}
            </FormActions>
            <p className="ui-chu-phu">{p.ghiChuCachTinh}</p>
            {dialog === 'nhap-excel' && <ImportDialog planId={p.id} onDone={reload} onClose={() => setDialog(null)} />}
            {dialog === 'tra-lai' && <ReasonDialog title="Trả lại kế hoạch" label="Lý do trả lại" onSubmit={(lyDo) => api.post(`/ke-hoach-san-luong/${p.id}/tra-lai`, { lyDo }).then(reload)} onClose={() => setDialog(null)} />}
            {dialog === 'huy' && <ReasonDialog title="Hủy phiên bản kế hoạch" label="Lý do hủy" onSubmit={(lyDo) => api.post(`/ke-hoach-san-luong/${p.id}/huy`, { lyDo }).then(reload)} onClose={() => setDialog(null)} />}
          </Card>
        );
      }}
    </Status>
  );
}

function PlanTab({ projectId, meId }: { projectId: string; meId: string | null }) {
  const contracts = useMainContracts(projectId);
  const canEdit = usePermission('SAN_LUONG_KE_HOACH_SUA', projectId);
  const canApprove = usePermission('SAN_LUONG_KE_HOACH_DUYET', projectId);
  const [year, setYear] = useState(thisYear());
  const [contractId, setContractId] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const list = useLoad(() => api.get<PlanList>(`/du-an/${projectId}/san-luong/ke-hoach?nam=${year}${contractId ? `&hopDongId=${contractId}` : ''}`), [projectId, year, contractId]);
  const single = contracts.data?.length === 1 ? contracts.data[0]!.id : '';
  const effectiveContract = contractId || single;
  type V = PlanList['phienBan'][number];
  const columns: Column<V>[] = [
    { key: 'hd', header: 'Hợp đồng', render: (v) => (contracts.data ?? []).find((c) => c.id === v.hopDongId)?.number ?? '' },
    { key: 'pb', header: 'Phiên bản', render: (v) => `${v.phienBan}${v.phienBan === 0 ? ' (gốc)' : ''}` },
    { key: 'tt', header: 'Trạng thái', render: (v) => <StatusBadge tone={PLAN_STATUS_TONES[v.trangThai]}>{PLAN_STATUS_LABELS[v.trangThai]}</StatusBadge> },
    { key: 'hl', header: 'Hiệu lực', render: (v) => formatDate(v.ngayHieuLuc) },
    { key: 'ld', header: 'Lý do', wide: true, render: (v) => v.lyDo ?? v.lyDoHuy ?? '' },
    { key: 'sd', header: 'Số dòng', numeric: true, render: (v) => v.soDong },
    { key: 'gt', header: 'Tổng giá trị', numeric: true, render: (v) => money(v.tongGiaTri) },
    { key: 'mo', header: '', render: (v) => <Button small variant="phu" onClick={() => setOpenId(v.id)}>Mở</Button> },
  ];
  const ofContract = (list.data?.phienBan ?? []).filter((v) => !effectiveContract || v.hopDongId === effectiveContract);
  const hasOpen = ofContract.some((v) => v.trangThai === 'NHAP' || v.trangThai === 'CHO_DUYET');
  const adjusting = ofContract.some((v) => v.trangThai === 'DA_DUYET');
  return (
    <>
      <div className="ui-luoi-o">
        <SelectInput label="Năm" value={year} onChange={(e) => { setYear(Number(e.target.value)); setOpenId(null); }}>
          {YEARS().map((y) => <option key={y} value={y}>{y}</option>)}
        </SelectInput>
        <SelectInput label="Hợp đồng nhận thầu" value={contractId} onChange={(e) => { setContractId(e.target.value); setOpenId(null); }}>
          <option value="">{single ? 'Hợp đồng duy nhất' : 'Tất cả'}</option>
          {(contracts.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.number}</option>)}
        </SelectInput>
        {canEdit && (
          <Button disabled={!effectiveContract || hasOpen} onClick={() => setCreating(true)}>
            <Plus size={16} aria-hidden="true" /> {adjusting ? 'Lập phiên bản điều chỉnh' : 'Lập kế hoạch'}
          </Button>
        )}
      </div>
      {canEdit && !effectiveContract && <p className="ui-chu-phu">Chọn hợp đồng nhận thầu để lập kế hoạch.</p>}
      {canEdit && hasOpen && <p className="ui-chu-phu">Hợp đồng đang có phiên bản nháp hoặc chờ duyệt — hoàn tất hoặc hủy phiên bản đó trước khi lập phiên bản mới.</p>}
      <Status state={list}>
        {(l) => <DataTable caption="Các phiên bản kế hoạch sản lượng" columns={columns} rows={l.phienBan} rowKey={(v) => v.id} empty={{ title: `Chưa có kế hoạch sản lượng năm ${year}.` }} />}
      </Status>
      {openId && <PlanDetailView key={openId} planId={openId} contractId={effectiveContract} meId={meId} can={{ sua: canEdit, duyet: canApprove }} onChanged={list.reload} />}
      {creating && (
        <NewVersionDialog projectId={projectId} contractId={effectiveContract} year={year} adjusting={adjusting} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); list.reload(); setOpenId(id); }} />
      )}
    </>
  );
}

// ---------------------------------------------------------------- Giá thành ngày

function LevelBadge({ level }: { level: ReturnType<typeof rowLevel> }) {
  const tone = levelTone(level);
  return level && tone ? <StatusBadge tone={tone}>{LEVEL_LABELS[level]}</StatusBadge> : null;
}
const bp = (v: number | null) => (v === null ? '' : ` (${v >= 0 ? '+' : ''}${formatRateBp(v)})`);
const vsNorm = (thucTe: string | null, dinhMuc: string | null, lech: number | null) => (thucTe === null ? '—' : `${formatQuantity(thucTe)}${dinhMuc !== null ? ` / ĐM ${formatQuantity(dinhMuc)}${bp(lech)}` : ''}`);

function SeriesChart({ series, unit }: { series: DailySeries; unit: string }) {
  const { points, dinhMucTiLe } = consumptionPoints(series.ngay);
  const drawn = points.map((p, i) => ({ ...p, i })).filter((p) => p.tiLe !== null);
  if (drawn.length === 0) return <p className="ui-chu-phu">Chưa có ngày nào đủ số liệu để vẽ hao phí.</p>;
  const W = 560;
  const H = 160;
  const pad = 20;
  const x = (i: number) => pad + (points.length <= 1 ? 0 : (i * (W - pad * 2)) / (points.length - 1));
  const y = (r: number) => H - pad - r * (H - pad * 2);
  const path = drawn.map((p, k) => `${k === 0 ? 'M' : 'L'}${x(p.i).toFixed(1)},${y(p.tiLe!).toFixed(1)}`).join(' ');
  return (
    <figure>
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Giờ công trên một ${unit} theo ngày: ${drawn.map((p) => `${formatDate(p.ngay)} ${formatQuantity(p.giaTri)}`).join(', ')}`}>
        <line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} stroke="currentColor" strokeOpacity={0.3} />
        {dinhMucTiLe !== null && <line x1={pad} y1={y(dinhMucTiLe)} x2={W - pad} y2={y(dinhMucTiLe)} stroke="var(--loi)" strokeDasharray="4 3" />}
        <path d={path} fill="none" stroke="var(--mau-chinh)" strokeWidth={2} />
        {drawn.map((p) => <circle key={p.ngay} cx={x(p.i)} cy={y(p.tiLe!)} r={3} fill="var(--mau-chinh)"><title>{`${formatDate(p.ngay)}: ${formatQuantity(p.giaTri)} giờ công/${unit}`}</title></circle>)}
      </svg>
      <figcaption className="ui-chu-phu">Đường: giờ công trên một {unit} từng ngày{dinhMucTiLe !== null ? ' · nét đứt đỏ: định mức' : ''}.</figcaption>
    </figure>
  );
}

function DailyDetailDialog({ projectId, row, onClose }: { projectId: string; row: DailyReport['dong'][number]; onClose: () => void }) {
  const key = row.dongBoq.lineKey;
  const sources = useLoad(() => api.get<DailySources>(`/du-an/${projectId}/gia-thanh-ngay/goc?ngay=${row.ngay}&dongBoq=${key}`), [projectId, row.ngay, key]);
  const series = useLoad(() => api.get<DailySeries>(`/du-an/${projectId}/gia-thanh-ngay/dong/${key}?denNgay=${row.ngay}`), [projectId, row.ngay, key]);
  const unit = row.donViChuan ?? row.dongBoq.donVi ?? 'đv';
  return (
    <Dialog open title={`${row.dongBoq.ma ?? ''} ${row.dongBoq.noiDung ?? ''} — ${formatDate(row.ngay)}`.trim()} onClose={onClose}>
      <p>
        Khối lượng {formatQuantity(row.khoiLuong)} {row.dongBoq.donVi ?? ''} · {formatQuantity(row.gioCong)} giờ công ({formatQuantity(row.cong)} công)
        {row.gioMay.length > 0 && ` · máy: ${row.gioMay.map((m) => `${m.loaiMay} ${formatQuantity(m.gio)} giờ`).join(', ')}`}
        {row.tongTien !== null && ` · tiền trực tiếp ${formatMoney(row.tongTien)} đ`}
      </p>
      <Status state={sources}>
        {(s) => (
          <ul>
            {s.nhatKy.map((d) => <li key={d.id}><a href={href(`nhat-ky/${d.id}`)}>Nhật ký {formatDate(d.ngay)}{d.ca ? ` ca ${d.ca}` : ''}{d.dinhChinh ? ' (đính chính)' : ''}</a></li>)}
            {s.theChamCong.map((t) => <li key={t.id}><a href={href(`cham-cong/${t.id}`)}>Thẻ chấm công {formatDate(t.ngay)}{t.ca ? ` ca ${t.ca}` : ''}</a></li>)}
            {s.phieuKho.map((v) => <li key={v.id}><a href={href(`phieu-kho/${v.id}`)}>{v.loai === 'PHIEU_HOAN' ? 'Phiếu hoàn' : 'Phiếu xuất'} {v.so ?? ''}</a></li>)}
            {s.nhatKy.length + s.theChamCong.length + s.phieuKho.length === 0 && <li>Không tìm thấy chứng từ gốc của ngày này.</li>}
          </ul>
        )}
      </Status>
      <h3>Hao phí 30 ngày gần nhất</h3>
      <Status state={series}>{(s) => <SeriesChart series={s} unit={unit} />}</Status>
    </Dialog>
  );
}

function DailyTab({ projectId }: { projectId: string }) {
  const [ngay, setNgay] = useState(todayIso());
  const [open, setOpen] = useState<DailyReport['dong'][number] | null>(null);
  const narrow = useNarrow();
  const state = useLoad(() => api.get<DailyReport>(`/du-an/${projectId}/gia-thanh-ngay?ngay=${ngay}`), [projectId, ngay]);
  return (
    <>
      <div className="ui-luoi-o">
        <DateInput label="Ngày" value={ngay} onChange={(e) => e.target.value && setNgay(e.target.value)} />
      </div>
      <Status state={state}>
        {(r) => {
          type Row = DailyReport['dong'][number];
          const name = (d: Row) => `${d.dongBoq.ma ?? ''} ${d.dongBoq.noiDung ?? ''}`.trim();
          const unit = (d: Row) => d.donViChuan ?? d.dongBoq.donVi ?? 'đv';
          const flags = (d: Row) => d.co.map((c) => <StatusBadge key={c} tone="nhap">{FLAG_LABELS[c]}</StatusBadge>);
          const machine = (d: Row) => d.danhGia.may.map((m) => `${m.loaiMay}: ${vsNorm(m.thucTe, m.dinhMuc, m.lechPhanVan)}`).join('; ') || '—';
          const material = (d: Row) => {
            const v = mainMaterial(d.danhGia);
            if (!v) return '—';
            const ten = d.vatTu.find((x) => x.vatTuId === v.vatTuId)?.ten ?? 'Vật tư';
            return `${ten}: ${vsNorm(v.thucTe, v.dinhMuc, v.lechPhanVan)}`;
          };
          const columns: Column<Row>[] = [
            { key: 'dong', header: 'Dòng công việc', wide: true, render: (d) => <Button small variant="phu" onClick={() => setOpen(d)}>{name(d) || 'Dòng BOQ'}</Button> },
            { key: 'kl', header: 'Khối lượng', numeric: true, render: (d) => `${formatQuantity(d.khoiLuong)} ${d.dongBoq.donVi ?? ''}` },
            { key: 'gc', header: 'Giờ công/đv', numeric: true, render: (d) => vsNorm(d.danhGia.nhanCong.thucTe, d.danhGia.nhanCong.dinhMuc, d.danhGia.nhanCong.lechPhanVan) },
            { key: 'gm', header: 'Giờ máy/đv', render: machine },
            { key: 'vt', header: 'Vật tư chính/đv', render: material },
            { key: 'muc', header: 'So định mức', render: (d) => (d.co.length ? flags(d) : <LevelBadge level={d.mucHaoPhi} />) },
            ...(r.duocXemTien
              ? [
                { key: 'dg', header: 'Đơn giá trực tiếp/đv', numeric: true, render: (d: Row) => formatMoney(d.danhGia.donGia.thucTe) },
                { key: 'dt', header: 'So dự toán', render: (d: Row) => (d.danhGia.donGia.duToan === null ? '—' : <>{`Dự toán ${formatMoney(d.danhGia.donGia.duToan)}${bp(d.danhGia.donGia.lechPhanVan)}`} <LevelBadge level={d.mucDonGia} /></>) },
              ]
              : []),
            { key: 'lk', header: 'Lũy kế', render: (d) => `${d.luyKe.soNgay} ngày · ${formatQuantity(d.luyKe.khoiLuong)} ${d.dongBoq.donVi ?? ''}` },
          ];
          return (
            <>
              <Notice tone="tin">{r.nhan}</Notice>
              {!r.duocXemTien && <p className="ui-chu-phu">Bạn xem được hao phí; đơn giá và tiền chỉ hiện với người có quyền xem chi phí.</p>}
              <p className="ui-chu-phu">
                {r.tinhLuc ? `Tính lúc ${new Date(r.tinhLuc).toLocaleString('vi-VN')}.` : 'Ngày này chưa được tính.'} Vàng từ lệch {formatRateBp(r.nguong.vangPhanVan)}, đỏ từ {formatRateBp(r.nguong.doPhanVan)}. Ngày thiếu số liệu có cờ và không báo lệch.
              </p>
              {narrow ? (
                <div className="ui-sl-the-ds">
                  {r.dong.length === 0 && <p>Không có dòng công việc nào có hoạt động trong ngày.</p>}
                  {r.dong.map((d) => {
                    const lv = rowLevel(d);
                    return (
                      <Button variant="phu" key={d.dongBoq.lineKey} className={`ui-sl-the ui-sl-the-${levelTone(lv) ?? 'nhap'}`} onClick={() => setOpen(d)} aria-label={`${name(d)}: ${lv ? LEVEL_LABELS[lv] : d.co.length ? 'thiếu số liệu' : 'chưa so được'}`}>
                        <strong>{name(d) || 'Dòng BOQ'}</strong>
                        <span>{formatQuantity(d.khoiLuong)} {d.dongBoq.donVi ?? ''} · {formatQuantity(d.danhGia.nhanCong.thucTe)} giờ công/{unit(d)}</span>
                        <span>{d.co.length ? d.co.map((c) => FLAG_LABELS[c]).join(', ') : lv ? LEVEL_LABELS[lv] : 'Chưa có định mức để so'}</span>
                        {r.duocXemTien && d.danhGia.donGia.thucTe !== null && <span>Đơn giá {formatMoney(d.danhGia.donGia.thucTe)} đ/{unit(d)}</span>}
                      </Button>
                    );
                  })}
                </div>
              ) : (
                <DataTable
                  caption="Giá thành theo ngày từng dòng công việc"
                  columns={columns}
                  rows={r.dong}
                  rowKey={(d) => d.dongBoq.lineKey}
                  rowTone={(d) => { const t = levelTone(rowLevel(d)); return t === 'loi' ? 'loi' : t === 'cho' ? 'cho' : undefined; }}
                  empty={{ title: 'Không có dòng công việc nào có hoạt động trong ngày.' }}
                />
              )}
              {open && <DailyDetailDialog projectId={projectId} row={open} onClose={() => setOpen(null)} />}
            </>
          );
        }}
      </Status>
    </>
  );
}

// ---------------------------------------------------------------- Trang

export function OutputProjectPage({ projectId, tab }: { projectId: string; tab: OutputTab }) {
  const project = useLoad(() => api.get<{ code: string }>(`/du-an/${projectId}`), [projectId]);
  const me = useLoad(() => api.get<{ id: string }>('/toi').catch(() => null), []);
  return (
    <>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: project.data?.code ?? '…', href: href(`du-an/${projectId}`) }, { label: 'Sản lượng' }]} />
      <PageHeader title="Sản lượng" />
      <Tabs label="Sản lượng" active={tab} items={OUTPUT_TABS.map(([id, label]) => ({ id, label, href: href(`du-an/${projectId}/san-luong/${id}`) }))} />
      <Card>
        {tab === 'ke-hoach-thuc-hien' && <ActualTab projectId={projectId} />}
        {tab === 'ke-hoach' && <PlanTab projectId={projectId} meId={me.data?.id ?? null} />}
        {tab === 'gia-thanh-ngay' && <DailyTab projectId={projectId} />}
        {/* M21-10: ba thẻ sau ở OutputMore.tsx. */}
        {tab === 'nang-suat' && <ProductivityTab projectId={projectId} />}
        {tab === 'hao-hut' && <LossTab projectId={projectId} />}
        {tab === 'huy-dong' && <ResourceTab projectId={projectId} />}
      </Card>
    </>
  );
}

