// M12-14 (docs/58 mục A.4.5, A.5, A.6 số 3): thẻ KẾ HOẠCH KỲ trong mục Tiến độ của dự án.
// - Máy tính: chọn hợp đồng, tháng/tuần, trạng thái; danh sách kế hoạch kỳ; chi tiết một kỳ với bảng dòng (công việc,
//   dòng BOQ, hạng mục, tổ đội/thầu phụ, khối lượng kế hoạch, thực hiện, % đạt, thành tiền theo quyền), nút Sinh từ tiến độ,
//   Lập thủ công, Sinh kế hoạch tuần từ tháng đã giao, Sửa dòng nháp (kể cả dòng ngoài tiến độ), Giao, Đóng kỳ, Tạo phiên bản mới,
//   Xuất Excel.
// - Điện thoại (dưới 900px): xem kế hoạch tuần / kế hoạch kỳ dạng thẻ theo tổ đội / thầu phụ, có thanh % đạt, không tràn ngang.
// - Mọi con số do máy chủ trả (M12-13); tiền của hợp đồng giao thầu khi không có quyền XEM_DON_GIA_GIAO_THAU hiện "không được xem".
// - Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui và biến trong theme.css.
import { CalendarPlus, CheckCircle2, CopyPlus, FileSpreadsheet, Lock, Pencil, Plus, Send, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useState, type CSSProperties } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, errorText, Status, useLoad, usePermission, type Me } from '../components/common';
import {
  Button, Card, CheckInput, Collapsible, DataTable, DateInput, Dialog, EmptyState, FormActions, Kpi, KpiRow, Notice, PageHeader,
  SelectInput, StatusBadge, TextArea, TextInput, type Column,
} from '../components/ui';
import { flattenWbs, type WbsNode } from '../diary/model';
import { formatDate, formatQuantity, formatRateBp } from '../format';
import { href } from '../router';
import {
  canIssuePeriodPlanUi, contractOptionLabel, currentMonthInput, currentWeekMonday, defaultPeriodPlan, DIRECTION_LABELS,
  emptyLineForm, excelFileName, executorText, groupLinesByExecutor, isMondayIso, linesToForm, MEASURE_LABELS, moneyDisplay,
  periodPlanListQuery, periodRangeLabel, PLAN_KIND_LABELS, PLAN_KIND_SHORT, PLAN_STATUS_LABELS, PLAN_STATUS_TONE,
  progressBarPct, sundayOfWeek, toGeneratePayload, toManualCreatePayload, toUpdatePlanPayload, toWeekFromMonthPayload,
  weeksInMonthRange,
  type ContractBrief, type CrewBrief, type ExecutorGroupAggregate, type GenerateForm, type ManualCreateForm,
  type PeriodPlanDetail, type PeriodPlanFilters, type PeriodPlanKind, type PeriodPlanLineForm, type PeriodPlanLineView,
  type PeriodPlanStatus, type PeriodPlanSummary, type UnitAggregate, type WbsGroupAggregate,
} from '../schedule/period-plan-model';
import type { ScheduleRow } from '../schedule/model';
import { useNarrow } from '../schedule/useNarrow';

interface BoqLineOption {
  lineKey: string;
  code: string | null;
  description: string;
  unit: string | null;
  wbsNodeId?: string | null;
}

const percentBarStyle = (bp: number | null) => ({ '--ty-le': `${progressBarPct(bp)}%` }) as CSSProperties;

const go = (path: string) => {
  window.location.hash = href(path);
};

function unitSummaryText(units: readonly UnitAggregate[]): string {
  if (units.length === 0) return 'Chưa có dòng gắn BOQ';
  return units
    .map((u) => `${formatQuantity(u.thucHien)}/${formatQuantity(u.keHoach)} ${u.donVi}${u.tyLeDatPhanVan !== null ? ` (${formatRateBp(u.tyLeDatPhanVan)})` : ''}`)
    .join(' · ');
}

function useSubmit(onDone: (result: unknown) => void) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<unknown>) {
    setError(null);
    setBusy(true);
    try {
      const result = await fn();
      onDone(result);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return { error, busy, run };
}

/** Hộp thoại sinh kế hoạch kỳ từ bản tiến độ đang dùng (hoặc bản chọn). */
function GenerateFromScheduleDialog({
  projectId,
  contracts,
  schedules,
  defaultContractId,
  defaultKind,
  onClose,
  onCreated,
}: {
  projectId: string;
  contracts: readonly ContractBrief[];
  schedules: readonly ScheduleRow[];
  defaultContractId: string;
  defaultKind: PeriodPlanKind;
  onClose: () => void;
  onCreated: (plan: PeriodPlanDetail) => void;
}) {
  const [form, setForm] = useState<GenerateForm>(() => ({
    hopDongId: defaultContractId || contracts[0]?.id || '',
    tienDoId: '',
    loai: defaultKind,
    thang: currentMonthInput(),
    tuNgay: currentWeekMonday(),
    truDaThucHienTruocKy: true,
    ghiChu: '',
  }));
  const submit = useSubmit((res) => onCreated(res as PeriodPlanDetail));
  const set = (patch: Partial<GenerateForm>) => setForm((old) => ({ ...old, ...patch }));
  const matchingSchedules = schedules.filter((s) => !s.hopDongId || s.hopDongId === form.hopDongId);

  return (
    <Dialog
      open
      title="Sinh kế hoạch kỳ từ tiến độ"
      onClose={onClose}
      footer={
        <>
          {submit.error && <span className="ui-chu-loi" role="alert">{submit.error}</span>}
          <Button variant="phu" onClick={onClose}>
            Thôi
          </Button>
          <Button
            disabled={submit.busy}
            onClick={() =>
              submit.run(async () => {
                const payload = toGeneratePayload(form);
                return api.post<PeriodPlanDetail>(`/du-an/${projectId}/ke-hoach-ky/sinh-tu-tien-do`, payload);
              })
            }
          >
            {submit.busy ? 'Đang sinh…' : 'Sinh kế hoạch'}
          </Button>
        </>
      }
    >
      <p className="ui-chu-phu">
        Phần mềm chia khối lượng kế hoạch của từng công việc theo số ngày làm việc rơi vào kỳ (phần lẻ dồn vào kỳ cuối của công việc). Kết quả tạo bản nháp để kiểm tra, sửa rồi mới giao.
      </p>
      <SelectInput label="Hợp đồng" required value={form.hopDongId} onChange={(e) => set({ hopDongId: e.target.value, tienDoId: '' })}>
        <option value="">Chọn hợp đồng</option>
        {contracts.map((c) => (
          <option key={c.id} value={c.id}>
            {contractOptionLabel(c)}
          </option>
        ))}
      </SelectInput>
      <SelectInput
        label="Bản tiến độ nguồn"
        hint="Bỏ trống để dùng bản tiến độ đang dùng gắn với hợp đồng đã chọn."
        value={form.tienDoId}
        onChange={(e) => set({ tienDoId: e.target.value })}
      >
        <option value="">Bản đang dùng của hợp đồng (mặc định)</option>
        {matchingSchedules.map((s) => (
          <option key={s.id} value={s.id}>
            {s.ten} ({s.trangThai === 'DANG_DUNG' ? 'Đang dùng' : s.trangThai === 'NHAP' ? 'Nháp' : 'Lưu trữ'})
          </option>
        ))}
      </SelectInput>
      <SelectInput label="Loại kỳ" value={form.loai} onChange={(e) => set({ loai: e.target.value as PeriodPlanKind })}>
        <option value="THANG">Kế hoạch tháng</option>
        <option value="TUAN">Kế hoạch tuần</option>
      </SelectInput>
      {form.loai === 'THANG' ? (
        <TextInput label="Tháng" required placeholder="2026-11" hint="Ghi theo dạng YYYY-MM (ví dụ 2026-11)." value={form.thang} onChange={(e) => set({ thang: e.target.value })} />
      ) : (
        <DateInput
          label="Ngày bắt đầu tuần (thứ Hai)"
          required
          hint={form.tuNgay && isMondayIso(form.tuNgay) ? `Tuần từ ${formatDate(form.tuNgay)} đến ${formatDate(sundayOfWeek(form.tuNgay))}.` : 'Kỳ tuần kéo dài 7 ngày từ thứ Hai đến Chủ nhật.'}
          value={form.tuNgay}
          onChange={(e) => set({ tuNgay: e.target.value })}
        />
      )}
      <CheckInput checked={form.truDaThucHienTruocKy} onChange={(e) => set({ truDaThucHienTruocKy: e.target.checked })}>
        Trừ khối lượng đã thực hiện trước kỳ — kế hoạch kỳ = min(phần theo lịch + phần chậm trước đó, khối lượng còn lại)
      </CheckInput>
      <TextArea label="Ghi chú" value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
    </Dialog>
  );
}

/** Hộp thoại lập kế hoạch kỳ thủ công (không sinh từ tiến độ — phù hợp khi muốn tự thêm dòng hoặc hợp đồng giao thầu). */
function ManualCreateDialog({
  projectId,
  contracts,
  defaultContractId,
  defaultKind,
  onClose,
  onCreated,
}: {
  projectId: string;
  contracts: readonly ContractBrief[];
  defaultContractId: string;
  defaultKind: PeriodPlanKind;
  onClose: () => void;
  onCreated: (plan: PeriodPlanDetail) => void;
}) {
  const [form, setForm] = useState<ManualCreateForm>(() => ({
    hopDongId: defaultContractId || contracts[0]?.id || '',
    loai: defaultKind,
    thang: currentMonthInput(),
    tuNgay: currentWeekMonday(),
    ghiChu: '',
  }));
  const submit = useSubmit((res) => onCreated(res as PeriodPlanDetail));
  const set = (patch: Partial<ManualCreateForm>) => setForm((old) => ({ ...old, ...patch }));

  return (
    <Dialog
      open
      title="Lập kế hoạch kỳ thủ công"
      onClose={onClose}
      footer={
        <>
          {submit.error && <span className="ui-chu-loi" role="alert">{submit.error}</span>}
          <Button variant="phu" onClick={onClose}>
            Thôi
          </Button>
          <Button
            disabled={submit.busy}
            onClick={() =>
              submit.run(async () => {
                const payload = toManualCreatePayload(form);
                return api.post<PeriodPlanDetail>(`/du-an/${projectId}/ke-hoach-ky`, payload);
              })
            }
          >
            {submit.busy ? 'Đang lập…' : 'Lập bản nháp'}
          </Button>
        </>
      }
    >
      <p className="ui-chu-phu">Tạo bản nháp trống rồi thêm từng dòng công việc (gắn dòng BOQ hoặc ghi dòng ngoài tiến độ) và phân tổ đội / thầu phụ.</p>
      <SelectInput label="Hợp đồng" required value={form.hopDongId} onChange={(e) => set({ hopDongId: e.target.value })}>
        <option value="">Chọn hợp đồng</option>
        {contracts.map((c) => (
          <option key={c.id} value={c.id}>
            {contractOptionLabel(c)}
          </option>
        ))}
      </SelectInput>
      <SelectInput label="Loại kỳ" value={form.loai} onChange={(e) => set({ loai: e.target.value as PeriodPlanKind })}>
        <option value="THANG">Kế hoạch tháng</option>
        <option value="TUAN">Kế hoạch tuần</option>
      </SelectInput>
      {form.loai === 'THANG' ? (
        <TextInput label="Tháng" required placeholder="2026-11" hint="Ghi theo dạng YYYY-MM (ví dụ 2026-11)." value={form.thang} onChange={(e) => set({ thang: e.target.value })} />
      ) : (
        <DateInput
          label="Ngày bắt đầu tuần (thứ Hai)"
          required
          hint={form.tuNgay && isMondayIso(form.tuNgay) ? `Tuần từ ${formatDate(form.tuNgay)} đến ${formatDate(sundayOfWeek(form.tuNgay))}.` : 'Kỳ tuần kéo dài 7 ngày từ thứ Hai đến Chủ nhật.'}
          value={form.tuNgay}
          onChange={(e) => set({ tuNgay: e.target.value })}
        />
      )}
      <TextArea label="Ghi chú" value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
    </Dialog>
  );
}

/** Hộp thoại sinh kế hoạch tuần từ kế hoạch tháng đã giao (docs/58 mục A.4.5). */
function GenerateWeekDialog({
  monthPlan,
  onClose,
  onCreated,
}: {
  monthPlan: PeriodPlanDetail;
  onClose: () => void;
  onCreated: (plan: PeriodPlanDetail) => void;
}) {
  const weeks = weeksInMonthRange(monthPlan.tuNgay, monthPlan.denNgay);
  const [tuNgay, setTuNgay] = useState(weeks[0]?.tuNgay ?? '');
  const [ghiChu, setGhiChu] = useState('');
  const submit = useSubmit((res) => onCreated(res as PeriodPlanDetail));

  return (
    <Dialog
      open
      title="Sinh kế hoạch tuần từ kế hoạch tháng"
      onClose={onClose}
      footer={
        <>
          {submit.error && <span className="ui-chu-loi" role="alert">{submit.error}</span>}
          <Button variant="phu" onClick={onClose}>
            Thôi
          </Button>
          <Button
            disabled={submit.busy}
            onClick={() =>
              submit.run(async () => {
                const payload = toWeekFromMonthPayload({ tuNgay, ghiChu });
                return api.post<PeriodPlanDetail>(`/ke-hoach-ky/${monthPlan.id}/sinh-tuan`, payload);
              })
            }
          >
            {submit.busy ? 'Đang sinh…' : 'Sinh kế hoạch tuần'}
          </Button>
        </>
      }
    >
      <p className="ui-chu-phu">
        Nguồn: <strong>{periodRangeLabel(monthPlan.loai, monthPlan.tuNgay, monthPlan.denNgay)}</strong> (phiên bản {monthPlan.phienBan}). Khối lượng từng dòng được chia theo số ngày làm việc của tuần (cộng tất cả các tuần giao với tháng bằng đúng kế hoạch tháng).
      </p>
      <SelectInput label="Chọn tuần" required value={tuNgay} onChange={(e) => setTuNgay(e.target.value)}>
        <option value="">Chọn tuần</option>
        {weeks.map((w) => (
          <option key={w.tuNgay} value={w.tuNgay}>
            {w.label}
          </option>
        ))}
      </SelectInput>
      <TextArea label="Ghi chú" value={ghiChu} onChange={(e) => setGhiChu(e.target.value)} />
    </Dialog>
  );
}

/** Chỉnh sửa dòng và ghi chú của bản kế hoạch kỳ còn nháp. Mỗi dòng là một khối xếp dọc (.ui-dong-lap) dùng được cả trên điện thoại. */
function PeriodPlanLineEditor({
  projectId,
  detail,
  contracts,
  onCancel,
  onSaved,
}: {
  projectId: string;
  detail: PeriodPlanDetail;
  contracts: readonly ContractBrief[];
  onCancel: () => void;
  onSaved: (updated: PeriodPlanDetail) => void;
}) {
  const boq = useLoad(() => api.get<{ dong: BoqLineOption[] }>(`/hop-dong/${detail.hopDongId}/boq`).then((r) => r.dong).catch(() => [] as BoqLineOption[]), [detail.hopDongId]);
  const wbs = useLoad(() => api.get<WbsNode[]>(`/du-an/${projectId}/hang-muc`).catch(() => [] as WbsNode[]), [projectId]);
  const crews = useLoad(() => api.get<CrewBrief[]>('/to-doi').catch(() => [] as CrewBrief[]), []);
  const [ghiChu, setGhiChu] = useState(detail.ghiChu ?? '');
  const [rows, setRows] = useState<PeriodPlanLineForm[]>(() => linesToForm(detail.dong));
  const submit = useSubmit((res) => onSaved(res as PeriodPlanDetail));

  const boqLines = boq.data ?? [];
  const wbsOptions = flattenWbs(wbs.data ?? []);
  const crewOptions = crews.data ?? [];
  const subcontracts = contracts.filter((c) => c.direction === 'GIAO_THAU' && c.id !== detail.hopDongId);

  const patchRow = (index: number, patch: Partial<PeriodPlanLineForm>) =>
    setRows((old) => old.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  return (
    <Card title={`Sửa dòng kế hoạch kỳ — phiên bản ${detail.phienBan}`}>
      <TextArea label="Ghi chú kế hoạch" value={ghiChu} onChange={(e) => setGhiChu(e.target.value)} />
      {rows.length === 0 && <p className="ui-chu-phu">Chưa có dòng nào. Bấm "Thêm dòng" hoặc "Thêm dòng ngoài tiến độ".</p>}
      {rows.map((r, i) => {
        const selectedBoq = boqLines.find((b) => b.lineKey === r.dongBoqKey);
        return (
          <div className="ui-dong-lap" key={i} role="group" aria-label={`Dòng kế hoạch ${i + 1}`}>
            <SelectInput
              label={`Dòng BOQ ${i + 1}`}
              value={r.dongBoqKey}
              onChange={(e) => {
                const key = e.target.value;
                const found = boqLines.find((b) => b.lineKey === key);
                patchRow(i, {
                  dongBoqKey: key,
                  ...(found && !r.noiDung.trim() ? { noiDung: found.description } : {}),
                  ...(found?.unit && !r.donVi.trim() ? { donVi: found.unit } : {}),
                  ...(found?.wbsNodeId && !r.hangMucId ? { hangMucId: found.wbsNodeId } : {}),
                });
              }}
            >
              <option value="">Không gắn BOQ (ghi tay)</option>
              {r.dongBoqKey && !selectedBoq && <option value={r.dongBoqKey}>Dòng BOQ đang gắn</option>}
              {boqLines.map((b) => (
                <option key={b.lineKey} value={b.lineKey}>
                  {b.code ? `${b.code} — ` : ''}
                  {b.description}
                </option>
              ))}
            </SelectInput>
            <TextInput label={`Nội dung công việc ${i + 1}`} required={!r.dongBoqKey} value={r.noiDung} onChange={(e) => patchRow(i, { noiDung: e.target.value })} />
            <TextInput label={`Đơn vị ${i + 1}`} value={r.donVi} onChange={(e) => patchRow(i, { donVi: e.target.value })} />
            <TextInput label={`Khối lượng kế hoạch ${i + 1}`} required inputMode="decimal" value={r.khoiLuongKeHoach} onChange={(e) => patchRow(i, { khoiLuongKeHoach: e.target.value })} />
            <SelectInput label={`Hạng mục ${i + 1}`} value={r.hangMucId} onChange={(e) => patchRow(i, { hangMucId: e.target.value })}>
              <option value="">Không chọn</option>
              {wbsOptions.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.label}
                </option>
              ))}
            </SelectInput>
            <SelectInput label={`Tổ đội ${i + 1}`} value={r.toDoiId} onChange={(e) => patchRow(i, { toDoiId: e.target.value })}>
              <option value="">Chưa phân tổ đội</option>
              {crewOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.ma} — {c.ten}
                </option>
              ))}
            </SelectInput>
            {subcontracts.length > 0 && (
              <SelectInput label={`Thầu phụ ${i + 1}`} value={r.hopDongGiaoThauId} onChange={(e) => patchRow(i, { hopDongGiaoThauId: e.target.value })}>
                <option value="">Không gắn thầu phụ</option>
                {subcontracts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.number}
                    {s.title ? ` — ${s.title}` : ''}
                  </option>
                ))}
              </SelectInput>
            )}
            <TextInput label={`Ghi chú dòng ${i + 1}`} value={r.ghiChu} onChange={(e) => patchRow(i, { ghiChu: e.target.value })} />
            <CheckInput checked={r.ngoaiTienDo} onChange={(e) => patchRow(i, { ngoaiTienDo: e.target.checked })}>
              Ngoài tiến độ
            </CheckInput>
            <Button variant="chu" small aria-label={`Gỡ dòng ${i + 1}`} onClick={() => setRows((old) => old.filter((_, j) => j !== i))}>
              Gỡ dòng
            </Button>
          </div>
        );
      })}
      <div className="ui-thanh">
        <Button variant="phu" icon={<Plus />} onClick={() => setRows((old) => [...old, emptyLineForm(false)])}>
          Thêm dòng
        </Button>
        <Button variant="phu" icon={<Plus />} onClick={() => setRows((old) => [...old, emptyLineForm(true)])}>
          Thêm dòng ngoài tiến độ
        </Button>
      </div>
      {submit.error && <Notice tone="loi">{submit.error}</Notice>}
      <FormActions>
        <Button variant="phu" onClick={onCancel}>
          Thôi
        </Button>
        <Button
          disabled={submit.busy}
          onClick={() =>
            submit.run(async () => {
              const payload = toUpdatePlanPayload(ghiChu, rows);
              return api.put<PeriodPlanDetail>(`/ke-hoach-ky/${detail.id}`, payload);
            })
          }
        >
          {submit.busy ? 'Đang lưu…' : 'Lưu kế hoạch'}
        </Button>
      </FormActions>
    </Card>
  );
}

/** Điện thoại (dưới 900px): xem kế hoạch tuần / kỳ dạng thẻ gom theo tổ đội / thầu phụ (docs/58 mục A.6 số 3). */
function ExecutorCardsMobile({ detail }: { detail: PeriodPlanDetail }) {
  const groups = groupLinesByExecutor(detail);
  if (detail.dong.length === 0) {
    return <EmptyState title="Kế hoạch kỳ chưa có dòng công việc" hint="Mở mục Sửa dòng để thêm công việc cần làm trong kỳ." />;
  }
  return (
    <div aria-label="Kế hoạch theo tổ đội">
      {groups.map(({ key, group, lines }) => (
        <Card
          key={key}
          title={group.ten}
          actions={
            <StatusBadge tone={group.soDongCoBoq > 0 && group.soDongDat === group.soDongCoBoq ? 'dat' : 'tin'}>
              Đạt {group.soDongDat}/{group.soDongCoBoq} dòng
            </StatusBadge>
          }
        >
          <p className="ui-chu-phu ui-chu-nho">{unitSummaryText(group.theoDonVi)}</p>
          <ul className="ui-ds-the" aria-label={`Công việc của ${group.ten}`}>
            {lines.map((l) => (
              <li key={l.id} className={`ui-the ui-the-gon${l.dangBiLenhDung ? ' ui-the-cho' : ''}`}>
                <div className="ui-the-gon-dau">
                  <strong>
                    {l.maDong ? `${l.maDong} — ` : ''}
                    {l.noiDung}
                  </strong>
                  <span>
                    {l.ngoaiTienDo && <StatusBadge tone="cho">Ngoài tiến độ</StatusBadge>}{' '}
                    {l.dangBiLenhDung && <StatusBadge tone="loi">Lệnh dừng</StatusBadge>}
                  </span>
                </div>
                {l.tenHangMuc && (
                  <span className="ui-chu-phu ui-chu-nho">
                    Hạng mục: {l.maHangMuc ? `${l.maHangMuc} ` : ''}
                    {l.tenHangMuc}
                  </span>
                )}
                {l.tyLeDatPhanVan !== null && (
                  <span className="ui-tien-trinh" role="img" aria-label={`Đạt ${formatRateBp(l.tyLeDatPhanVan)}`}>
                    <span style={percentBarStyle(l.tyLeDatPhanVan)} />
                  </span>
                )}
                <span className="ui-chu-nho">
                  Kế hoạch: <strong>{formatQuantity(l.khoiLuongKeHoach)}</strong> {l.donVi ?? ''} · Thực hiện:{' '}
                  <strong>{l.khoiLuongThucHien !== null ? formatQuantity(l.khoiLuongThucHien) : '—'}</strong> {l.donVi ?? ''} · Đạt:{' '}
                  <strong>{l.tyLeDatPhanVan !== null ? formatRateBp(l.tyLeDatPhanVan) : '—'}</strong>
                </span>
                {l.ghiChu && <span className="ui-chu-phu ui-chu-nho">Ghi chú: {l.ghiChu}</span>}
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}

/** Máy tính: bảng dòng kế hoạch kỳ đầy đủ cột (công việc, BOQ, hạng mục, tổ đội/thầu phụ, KH, TH, % đạt, thành tiền theo quyền). */
function LinesTableDesktop({ detail }: { detail: PeriodPlanDetail }) {
  const columns: Column<PeriodPlanLineView>[] = [
    {
      key: 'noiDung',
      header: 'Công việc / dòng BOQ',
      wide: true,
      render: (l) => (
        <>
          <div>
            {l.maDong && <strong>{l.maDong} — </strong>}
            {l.noiDung}
          </div>
          {(l.ngoaiTienDo || l.dangBiLenhDung || l.ghiChu) && (
            <div className="ui-chu-nho ui-chu-phu">
              {l.ngoaiTienDo && <StatusBadge tone="cho">Ngoài tiến độ</StatusBadge>}{' '}
              {l.dangBiLenhDung && <StatusBadge tone="loi">Lệnh dừng</StatusBadge>}{' '}
              {l.ghiChu}
            </div>
          )}
        </>
      ),
    },
    {
      key: 'hangMuc',
      header: 'Hạng mục',
      render: (l) => (l.tenHangMuc ? `${l.maHangMuc ? `${l.maHangMuc} ` : ''}${l.tenHangMuc}` : '—'),
    },
    { key: 'toDoi', header: 'Tổ đội / Thầu phụ', render: (l) => executorText(l) },
    { key: 'donVi', header: 'Đơn vị', render: (l) => l.donVi ?? '—' },
    { key: 'klKeHoach', header: 'KL kế hoạch', numeric: true, render: (l) => formatQuantity(l.khoiLuongKeHoach) },
    { key: 'klThucHien', header: 'KL thực hiện', numeric: true, render: (l) => (l.khoiLuongThucHien !== null ? formatQuantity(l.khoiLuongThucHien) : '—') },
    { key: 'tyLe', header: '% đạt', numeric: true, render: (l) => (l.tyLeDatPhanVan !== null ? formatRateBp(l.tyLeDatPhanVan) : '—') },
    { key: 'ttKeHoach', header: 'Thành tiền KH (đồng)', numeric: true, render: (l) => moneyDisplay(l.thanhTienKeHoach, detail.daCheDonGia) },
    { key: 'ttThucHien', header: 'Thành tiền TH (đồng)', numeric: true, render: (l) => moneyDisplay(l.thanhTienThucHien, detail.daCheDonGia) },
  ];

  return (
    <Card title="Bảng dòng kế hoạch kỳ">
      <DataTable
        caption="Dòng kế hoạch kỳ"
        columns={columns}
        rows={detail.dong}
        rowKey={(l) => l.id}
        rowTone={(l) => (l.dangBiLenhDung ? 'cho' : undefined)}
        empty={{ title: 'Kế hoạch kỳ chưa có dòng công việc', hint: 'Bấm "Sửa dòng" để thêm công việc theo dòng BOQ hoặc dòng ngoài tiến độ.' }}
      />
    </Card>
  );
}

/** Chi tiết một kế hoạch kỳ: đầu trang, KPI, cảnh báo, bảng dòng (hoặc thẻ theo tổ đội trên điện thoại), tổng hợp và lịch sử phiên bản. */
function PeriodPlanDetailPanel({
  projectId,
  planId,
  contracts,
  canEdit,
  canIssue,
  narrow,
  initialEditing,
  onSelectPlan,
  onListChanged,
}: {
  projectId: string;
  planId: string;
  contracts: readonly ContractBrief[];
  canEdit: boolean;
  canIssue: boolean;
  narrow: boolean;
  initialEditing: boolean;
  onSelectPlan: (id: string | null) => void;
  onListChanged: () => void;
}) {
  const state = useLoad(() => api.get<PeriodPlanDetail>(`/ke-hoach-ky/${planId}`), [planId]);
  const [editing, setEditing] = useState(initialEditing);
  const [creatingWeek, setCreatingWeek] = useState(false);

  const reloadAll = () => {
    state.reload();
    onListChanged();
  };

  return (
    <Status state={state}>
      {(detail) => {
        const execCols: Column<ExecutorGroupAggregate>[] = [
          { key: 'ten', header: 'Tổ đội / Thầu phụ', wide: true, render: (g) => g.ten },
          { key: 'soDong', header: 'Số dòng', numeric: true, render: (g) => `${g.soDongDat}/${g.soDongCoBoq} đạt (${g.soDong} dòng)` },
          { key: 'khoiLuong', header: 'Khối lượng theo đơn vị', wide: true, render: (g) => unitSummaryText(g.theoDonVi) },
          { key: 'ttKh', header: 'Thành tiền KH (đồng)', numeric: true, render: (g) => moneyDisplay(g.tongThanhTienKeHoach, detail.daCheDonGia) },
          { key: 'ttTh', header: 'Thành tiền TH (đồng)', numeric: true, render: (g) => moneyDisplay(g.tongThanhTienThucHien, detail.daCheDonGia) },
          { key: 'tyLe', header: '% giá trị', numeric: true, render: (g) => (detail.daCheDonGia ? 'không được xem' : g.tyLeDatGiaTriPhanVan !== null ? formatRateBp(g.tyLeDatGiaTriPhanVan) : '—') },
        ];
        const wbsCols: Column<WbsGroupAggregate>[] = [
          { key: 'ten', header: 'Hạng mục', wide: true, render: (g) => (g.maHangMuc ? `${g.maHangMuc} ${g.tenHangMuc}` : g.tenHangMuc) },
          { key: 'soDong', header: 'Số dòng', numeric: true, render: (g) => `${g.soDongDat}/${g.soDongCoBoq} đạt (${g.soDong} dòng)` },
          { key: 'khoiLuong', header: 'Khối lượng theo đơn vị', wide: true, render: (g) => unitSummaryText(g.theoDonVi) },
          { key: 'ttKh', header: 'Thành tiền KH (đồng)', numeric: true, render: (g) => moneyDisplay(g.tongThanhTienKeHoach, detail.daCheDonGia) },
          { key: 'ttTh', header: 'Thành tiền TH (đồng)', numeric: true, render: (g) => moneyDisplay(g.tongThanhTienThucHien, detail.daCheDonGia) },
        ];

        return (
          <>
            <Card
              title={`${PLAN_KIND_LABELS[detail.loai]} — ${periodRangeLabel(detail.loai, detail.tuNgay, detail.denNgay)}`}
              actions={
                <>
                  <StatusBadge tone={PLAN_STATUS_TONE[detail.trangThai]}>{PLAN_STATUS_LABELS[detail.trangThai]}</StatusBadge>
                  <StatusBadge tone="nhap">Phiên bản {detail.phienBan}</StatusBadge>
                </>
              }
            >
              <p className="ui-chu-phu">
                Hợp đồng <strong>{detail.soHopDong}</strong> ({DIRECTION_LABELS[detail.chieuHopDong]})
                {detail.nguoiLap ? ` · Lập bởi ${detail.nguoiLap}` : ''}
                {detail.giaoLuc ? ` · Giao ngày ${formatDate(detail.giaoLuc)}${detail.nguoiGiao ? ` (${detail.nguoiGiao})` : ''}` : ''}
                {detail.dongLuc ? ` · Đóng ngày ${formatDate(detail.dongLuc)}${detail.tuDongDong ? ' (tự đóng)' : detail.nguoiDong ? ` (${detail.nguoiDong})` : ''}` : ''}
              </p>
              {detail.ghiChu && <p>{detail.ghiChu}</p>}

              <div className="ui-thanh" role="group" aria-label="Thao tác kế hoạch kỳ">
                {canEdit && detail.trangThai === 'NHAP' && !editing && (
                  <Button variant="phu" icon={<Pencil />} onClick={() => setEditing(true)}>
                    Sửa dòng
                  </Button>
                )}
                {canIssue && detail.trangThai === 'NHAP' && detail.dong.length > 0 && (
                  <ActionButton
                    action={() => api.post(`/ke-hoach-ky/${detail.id}/giao`)}
                    onDone={() => {
                      setEditing(false);
                      reloadAll();
                    }}
                    confirm="Giao kế hoạch kỳ này cho hiện trường? Nếu cùng kỳ đã có bản đã giao trước đó, bản cũ sẽ tự chuyển sang Đã đóng và giữ nguyên."
                  >
                    <Send size={16} aria-hidden="true" /> Giao
                  </ActionButton>
                )}
                {canEdit && detail.loai === 'THANG' && detail.trangThai === 'DA_GIAO' && (
                  <Button variant="phu" icon={<CalendarPlus />} onClick={() => setCreatingWeek(true)}>
                    Sinh kế hoạch tuần
                  </Button>
                )}
                {canIssue && detail.trangThai === 'DA_GIAO' && (
                  <ActionButton
                    variant="phu"
                    action={() => api.post(`/ke-hoach-ky/${detail.id}/dong`)}
                    onDone={reloadAll}
                    confirm="Đóng kế hoạch kỳ này và chụp số liệu so sánh hiện tại?"
                  >
                    <Lock size={16} aria-hidden="true" /> Đóng kỳ
                  </ActionButton>
                )}
                {canEdit && detail.trangThai !== 'NHAP' && (
                  <ActionButton
                    variant="phu"
                    action={() => api.post<PeriodPlanDetail>(`/ke-hoach-ky/${detail.id}/phien-ban-moi`)}
                    onDone={(created) => {
                      const next = created as PeriodPlanDetail;
                      onListChanged();
                      onSelectPlan(next.id);
                    }}
                  >
                    <CopyPlus size={16} aria-hidden="true" /> Tạo phiên bản mới
                  </ActionButton>
                )}
                <ActionButton
                  variant="phu"
                  action={() => downloadFile(`/ke-hoach-ky/${detail.id}/xuat-excel`, excelFileName(detail))}
                >
                  <FileSpreadsheet size={16} aria-hidden="true" /> Xuất Excel
                </ActionButton>
                {canEdit && detail.trangThai === 'NHAP' && (
                  <ActionButton
                    variant="nguy-hiem"
                    action={() => api.delete(`/ke-hoach-ky/${detail.id}`)}
                    onDone={() => {
                      onSelectPlan(null);
                      onListChanged();
                    }}
                    confirm="Xóa bản kế hoạch kỳ nháp này?"
                  >
                    <Trash2 size={16} aria-hidden="true" /> Xóa nháp
                  </ActionButton>
                )}
              </div>

              {detail.cacPhienBan.length > 1 && (
                <div className="ui-thanh">
                  <SelectInput
                    label="Chọn phiên bản của kỳ này"
                    value={detail.id}
                    onChange={(e) => {
                      setEditing(false);
                      onSelectPlan(e.target.value);
                    }}
                  >
                    {detail.cacPhienBan.map((v) => (
                      <option key={v.id} value={v.id}>
                        Phiên bản {v.phienBan} — {PLAN_STATUS_LABELS[v.trangThai]}
                        {v.giaoLuc ? ` (giao ${formatDate(v.giaoLuc)})` : ''}
                      </option>
                    ))}
                  </SelectInput>
                </div>
              )}
            </Card>

            <KpiRow>
              <Kpi
                label="Số dòng kế hoạch"
                value={detail.tongHop.soDong}
                tone="tin"
                note={detail.tongHop.soDongNgoaiTienDo > 0 ? `${detail.tongHop.soDongNgoaiTienDo} dòng ngoài tiến độ` : `${detail.tongHop.soDongCoBoq} dòng gắn BOQ`}
              />
              <Kpi
                label="Dòng đạt kế hoạch"
                value={`${detail.tongHop.soDongDat}/${detail.tongHop.soDongCoBoq}`}
                tone={detail.tongHop.soDongCoBoq > 0 && detail.tongHop.soDongDat === detail.tongHop.soDongCoBoq ? 'dat' : 'cho'}
                note="theo khối lượng gắn BOQ"
                icon={<CheckCircle2 />}
              />
              <Kpi
                label="Giá trị kế hoạch"
                value={moneyDisplay(detail.tongHop.tongThanhTienKeHoach, detail.daCheDonGia, true)}
                tone="nhap"
                note={detail.daCheDonGia ? 'che theo quyền đơn giá giao thầu' : 'theo phiên bản hợp đồng hiệu lực'}
              />
              <Kpi
                label="Giá trị thực hiện"
                value={moneyDisplay(detail.tongHop.tongThanhTienThucHien, detail.daCheDonGia, true)}
                tone={detail.daCheDonGia ? 'nhap' : 'tin'}
                note={detail.daCheDonGia ? 'không được xem' : detail.tongHop.tyLeDatGiaTriPhanVan !== null ? `Đạt ${formatRateBp(detail.tongHop.tyLeDatGiaTriPhanVan)}` : 'chưa có giá trị'}
              />
            </KpiRow>

            <Notice passive tone="tin">
              <strong>Cách tính:</strong> {detail.cachTinh} <strong>Thước đo thực hiện:</strong> {MEASURE_LABELS[detail.thuocDoThucHien]}.
              {detail.daCheDonGia && ' Đơn giá và thành tiền hợp đồng giao thầu đã được che theo phân quyền.'}
              {detail.duLieuChotTuSnapshot && ` Số liệu đã được chốt lúc ${formatDate(detail.chupSoLieuLuc)}${detail.tuDongDong ? ' (tự đóng sau kỳ)' : ''}.`}
            </Notice>

            {detail.canhBao.length > 0 && (
              <Collapsible title={`Cảnh báo (${detail.canhBao.length})`}>
                <ul className="ui-canh-bao" aria-label="Cảnh báo kế hoạch kỳ">
                  {detail.canhBao.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </Collapsible>
            )}

            {editing && detail.trangThai === 'NHAP' ? (
              <PeriodPlanLineEditor
                projectId={projectId}
                detail={detail}
                contracts={contracts}
                onCancel={() => setEditing(false)}
                onSaved={() => {
                  setEditing(false);
                  reloadAll();
                }}
              />
            ) : narrow ? (
              <ExecutorCardsMobile detail={detail} />
            ) : (
              <LinesTableDesktop detail={detail} />
            )}

            {!narrow && detail.theoDonViThucHien.length > 0 && (
              <Collapsible title={`Tổng hợp theo tổ đội / thầu phụ (${detail.theoDonViThucHien.length})`}>
                <DataTable
                  caption="Tổng hợp kế hoạch kỳ theo tổ đội và thầu phụ"
                  columns={execCols}
                  rows={detail.theoDonViThucHien}
                  rowKey={(g) => `${g.loai}:${g.toDoiId ?? g.hopDongGiaoThauId ?? 'none'}`}
                />
              </Collapsible>
            )}

            {detail.theoHangMuc.length > 0 && (
              <Collapsible title={`Tổng hợp theo hạng mục (${detail.theoHangMuc.length})`}>
                {narrow ? (
                  <ul className="ui-ds-the" aria-label="Tổng hợp theo hạng mục">
                    {detail.theoHangMuc.map((g) => (
                      <li key={g.hangMucId ?? 'chung'} className="ui-the ui-the-gon">
                        <strong>
                          {g.maHangMuc ? `${g.maHangMuc} ` : ''}
                          {g.tenHangMuc}
                        </strong>
                        <span className="ui-chu-nho">
                          Đạt {g.soDongDat}/{g.soDongCoBoq} dòng · {unitSummaryText(g.theoDonVi)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <DataTable
                    caption="Tổng hợp kế hoạch kỳ theo hạng mục"
                    columns={wbsCols}
                    rows={detail.theoHangMuc}
                    rowKey={(g) => g.hangMucId ?? 'chung'}
                  />
                )}
              </Collapsible>
            )}

            {creatingWeek && (
              <GenerateWeekDialog
                monthPlan={detail}
                onClose={() => setCreatingWeek(false)}
                onCreated={(weekPlan) => {
                  setCreatingWeek(false);
                  onListChanged();
                  onSelectPlan(weekPlan.id);
                }}
              />
            )}
          </>
        );
      }}
    </Status>
  );
}

/** Thẻ Kế hoạch kỳ đặt trong trang Tiến độ của dự án. */
export function PeriodPlanTab({
  projectId,
  planId,
  me,
  schedules,
}: {
  projectId: string;
  planId: string | null;
  me: (Me & { id?: string }) | null;
  schedules: readonly ScheduleRow[];
}) {
  const narrow = useNarrow();
  const canEdit = usePermission('TIEN_DO_SUA', projectId);
  const canIssue = canIssuePeriodPlanUi(me, projectId);
  const contracts = useLoad(() => api.get<ContractBrief[]>(`/du-an/${projectId}/hop-dong`).catch(() => [] as ContractBrief[]), [projectId]);
  const [filters, setFilters] = useState<PeriodPlanFilters>({
    hopDongId: '',
    loai: '',
    trangThai: '',
    chiMoiNhat: true,
  });
  const qs = periodPlanListQuery(filters);
  const list = useLoad(() => api.get<PeriodPlanSummary[]>(`/du-an/${projectId}/ke-hoach-ky${qs}`), [projectId, qs]);

  const [selectedId, setSelectedId] = useState<string | null>(planId);
  const [openEditForId, setOpenEditForId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'generate' | 'manual' | null>(null);

  useEffect(() => {
    setSelectedId(planId);
  }, [planId]);

  const updateFilters = (patch: Partial<PeriodPlanFilters>) => {
    setFilters((old) => ({ ...old, ...patch }));
    setSelectedId(null);
  };

  const selectPlan = (id: string | null) => {
    setSelectedId(id);
    setOpenEditForId(null);
    go(id ? `du-an/${projectId}/tien-do/ke-hoach-ky/${id}` : `du-an/${projectId}/tien-do/ke-hoach-ky`);
  };

  const contractList = contracts.data ?? [];
  const activeId = selectedId;

  const listColumns: Column<PeriodPlanSummary>[] = [
    {
      key: 'hopDong',
      header: 'Hợp đồng',
      render: (r) => (
        <span className="ui-khong-xuong-dong">
          {r.soHopDong ?? '—'} {r.chieuHopDong ? `(${DIRECTION_LABELS[r.chieuHopDong]})` : ''}
        </span>
      ),
    },
    {
      key: 'ky',
      header: 'Kỳ',
      wide: true,
      render: (r) => (
        <>
          <strong>{PLAN_KIND_SHORT[r.loai]}</strong> · {periodRangeLabel(r.loai, r.tuNgay, r.denNgay)}
        </>
      ),
    },
    { key: 'pb', header: 'Phiên bản', numeric: true, render: (r) => `pb ${r.phienBan}` },
    { key: 'trangThai', header: 'Trạng thái', render: (r) => <StatusBadge tone={PLAN_STATUS_TONE[r.trangThai]}>{PLAN_STATUS_LABELS[r.trangThai]}</StatusBadge> },
    { key: 'soDong', header: 'Số dòng', numeric: true, render: (r) => r.soDong },
    { key: 'giaTri', header: 'Giá trị KH (đồng)', numeric: true, render: (r) => moneyDisplay(r.tongThanhTienKeHoach, r.daCheDonGia) },
    {
      key: 'xem',
      header: '',
      render: (r) => (
        <Button variant={r.id === activeId ? 'chinh' : 'phu'} small onClick={() => selectPlan(r.id)}>
          {r.id === activeId ? 'Đang xem' : 'Xem'}
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Kế hoạch kỳ (tháng, tuần)"
        actions={
          canEdit && (
            <>
              <Button icon={<Sparkles />} onClick={() => setDialog('generate')}>
                Sinh từ tiến độ
              </Button>
              <Button variant="phu" icon={<Plus />} onClick={() => setDialog('manual')}>
                Lập thủ công
              </Button>
            </>
          )
        }
      >
        <p className="ui-chu-phu">
          Lập kế hoạch tháng hoặc tuần theo hợp đồng nhận thầu và giao thầu, giao cho hiện trường và đối chiếu thực hiện.
        </p>
      </PageHeader>

      <div className="ui-thanh ui-thanh-khung" role="group" aria-label="Lọc kế hoạch kỳ">
        <SelectInput label="Hợp đồng" value={filters.hopDongId} onChange={(e) => updateFilters({ hopDongId: e.target.value })}>
          <option value="">Tất cả hợp đồng</option>
          {contractList.map((c) => (
            <option key={c.id} value={c.id}>
              {contractOptionLabel(c)}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Loại kỳ" value={filters.loai} onChange={(e) => updateFilters({ loai: e.target.value as PeriodPlanFilters['loai'] })}>
          <option value="">Tháng và tuần</option>
          <option value="THANG">Kế hoạch tháng</option>
          <option value="TUAN">Kế hoạch tuần</option>
        </SelectInput>
        <SelectInput label="Trạng thái" value={filters.trangThai} onChange={(e) => updateFilters({ trangThai: e.target.value as PeriodPlanFilters['trangThai'] })}>
          <option value="">Mọi trạng thái</option>
          <option value="NHAP">Nháp</option>
          <option value="DA_GIAO">Đã giao</option>
          <option value="DA_DONG">Đã đóng</option>
        </SelectInput>
        <CheckInput checked={filters.chiMoiNhat} onChange={(e) => updateFilters({ chiMoiNhat: e.target.checked })}>
          Chỉ hiện phiên bản mới nhất
        </CheckInput>
      </div>

      <Status state={list}>
        {(rows) => {
          const detailId = activeId ?? defaultPeriodPlan(rows, null)?.id ?? null;
          return (
            <>
              {rows.length === 0 ? (
                <EmptyState
                  title="Chưa có kế hoạch kỳ nào"
                  hint={canEdit ? 'Bấm "Sinh từ tiến độ" để chia khối lượng theo ngày làm việc, hoặc "Lập thủ công" để tự thêm dòng.' : 'Kế hoạch tháng, tuần sau khi lập sẽ hiện ở đây.'}
                  action={canEdit ? <Button onClick={() => setDialog('generate')}>Sinh từ tiến độ</Button> : undefined}
                />
              ) : narrow ? (
                <Card title={`Danh sách kế hoạch kỳ (${rows.length})`}>
                  <ul className="ui-ds-the" aria-label="Danh sách kế hoạch kỳ">
                    {rows.map((r) => (
                      <li key={r.id}>
                        <div className="ui-the ui-the-gon">
                          <div className="ui-the-gon-dau">
                            <strong>{periodRangeLabel(r.loai, r.tuNgay, r.denNgay)}</strong>
                            <StatusBadge tone={PLAN_STATUS_TONE[r.trangThai]}>{PLAN_STATUS_LABELS[r.trangThai]}</StatusBadge>
                          </div>
                          <span className="ui-chu-phu ui-chu-nho">
                            {r.soHopDong ?? '—'} · pb {r.phienBan} · {r.soDong} dòng
                          </span>
                          <div>
                            <Button variant={detailId === r.id ? 'chinh' : 'phu'} small onClick={() => selectPlan(r.id)}>
                              {detailId === r.id ? 'Đang xem' : 'Mở kế hoạch'}
                            </Button>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </Card>
              ) : (
                <Card title={`Danh sách kế hoạch kỳ (${rows.length})`}>
                  <DataTable caption="Danh sách kế hoạch kỳ" columns={listColumns} rows={rows} rowKey={(r) => r.id} />
                </Card>
              )}

              {detailId && (
                <PeriodPlanDetailPanel
                  key={`${detailId}:${openEditForId === detailId ? 'edit' : 'view'}`}
                  projectId={projectId}
                  planId={detailId}
                  contracts={contractList}
                  canEdit={canEdit}
                  canIssue={canIssue}
                  narrow={narrow}
                  initialEditing={openEditForId === detailId}
                  onSelectPlan={selectPlan}
                  onListChanged={list.reload}
                />
              )}
            </>
          );
        }}
      </Status>

      {dialog === 'generate' && (
        <GenerateFromScheduleDialog
          projectId={projectId}
          contracts={contractList}
          schedules={schedules}
          defaultContractId={filters.hopDongId}
          defaultKind={filters.loai || 'THANG'}
          onClose={() => setDialog(null)}
          onCreated={(plan) => {
            setDialog(null);
            setSelectedId(plan.id);
            setOpenEditForId(null);
            list.reload();
            go(`du-an/${projectId}/tien-do/ke-hoach-ky/${plan.id}`);
          }}
        />
      )}

      {dialog === 'manual' && (
        <ManualCreateDialog
          projectId={projectId}
          contracts={contractList}
          defaultContractId={filters.hopDongId}
          defaultKind={filters.loai || 'TUAN'}
          onClose={() => setDialog(null)}
          onCreated={(plan) => {
            setDialog(null);
            setSelectedId(plan.id);
            setOpenEditForId(plan.id);
            list.reload();
            go(`du-an/${projectId}/tien-do/ke-hoach-ky/${plan.id}`);
          }}
        />
      )}
    </>
  );
}
