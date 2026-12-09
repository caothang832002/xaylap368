// M12-4 (docs/48 mục 6.1): màn hình TIẾN ĐỘ của dự án — chọn bản tiến độ và baseline đang so, ô số liệu, bảng cây công việc và
// biểu đồ Gantt (máy tính), danh sách cây có thanh % (điện thoại, không Gantt), chụp và duyệt baseline.
// - Mọi con số do máy chủ trả (M12-3): % thực tế chỉ tính nhật ký ĐÃ XÁC NHẬN, % kế hoạch tuyến tính theo ngày làm việc. Giao diện
//   không tự tính, không tự dời lịch.
// - Nguy cơ trễ mốc hợp đồng lấy từ M11 (liên quan PL-27, CHUA-DOI-CHIEU): chỉ là cảnh báo, không chặn gì.
// - Tiến độ không có số tiền (docs/48 mục 4.8). Nút chỉ ẩn bớt theo quyền; máy chủ vẫn là nơi quyết định.
// M12-11 (docs/58 mục A.4.2, A.4.3, A.6 số 1): nút "Cột" (chọn, sắp cột theo người), ô chọn kiểu so, các cột mới do máy chủ tính,
// kéo thả thanh Gantt có hộp xác nhận và lý do, thẻ Lịch sử chỉnh. Cột tiền chỉ hiện khi máy chủ báo người xem được đơn giá.
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { CalendarCheck, Camera, Columns3, ChevronDown, ChevronRight, FileSpreadsheet, FileUp, Flag, Gauge, ListPlus, TriangleAlert } from 'lucide-react';
import { useState, type CSSProperties } from 'react';
import { api, downloadFile } from '../api';
import { ApprovalFlow } from '../approvals/ApprovalFlow';
import { ActionButton, errorText, Status, useLoad, usePermission, type Me } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, Collapsible, DataTable, DateInput, Dialog, EmptyState, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Table, Tabs, TextArea, TextInput, type Column } from '../components/ui';
import { formatDate, formatRateBp } from '../format';
import { href } from '../router';
import {
  baselineOption, COMPARE_KIND_LABELS, COMPARE_KINDS, comparedText, defaultSchedule, delayLabel, delayTone, dragDates, SCALE_LABELS, SCHEDULE_COLUMN_LABELS, SCHEDULE_TABLE_CODE, scheduleOption, shownColumns, STATUS_LABELS, STATUS_TONE,
  toBaselinePayload, varianceText, visibleTasks,
  type BaselineView, type ColumnPreference, type CompareKind, type DragBox, type DragMode, type GanttScale, type Progress, type ProgressTask, type ScheduleColumn, type ScheduleDetail, type ScheduleRow,
} from '../schedule/model';
import { ChangeHistory, ColumnChooser, DragConfirm, NUMERIC_COLUMNS, scheduleCell } from './ScheduleBoardExtras';
import { LookaheadPanel, ShiftProposalPanel } from './ScheduleCpmPanels';
import { useNarrow } from '../schedule/useNarrow';
import { BaselineEditDialog, ProjectCalendar, ScheduleManage, TaskDialog } from './ScheduleEdit';
import { ScheduleGantt, type GanttDrag } from './ScheduleGantt';
import { PeriodPlanTab } from './SchedulePeriodPlans';
import { ScheduleTaskView } from './ScheduleTask';
import type { TaskTab } from '../schedule/cost-center-model';

interface ContractOption {
  id: string;
  number: string;
}

const go = (path: string) => {
  window.location.hash = href(path);
};
const taskPath = (projectId: string, scheduleId: string, taskId: string) => `du-an/${projectId}/tien-do/${scheduleId}/viec/${taskId}`;
/** Lề theo cấp của cây (biến CSS, kiểu dáng nằm ở ui.css). */
const levelStyle = (level: number) => ({ '--cap': level - 1 }) as CSSProperties;
const percentStyle = (bp: number) => ({ '--ty-le': `${bp / 100}%` }) as CSSProperties;

function DelayBadge({ task }: { task: ProgressTask }) {
  const text = delayLabel(task);
  return text ? <StatusBadge tone={delayTone(task) ?? 'cho'}>{text}</StatusBadge> : null;
}

/** Form lập bản tiến độ mới (tên, hợp đồng gắn — không bắt buộc). */
function CreateSchedule({ projectId, onCreated }: { projectId: string; onCreated: (id: string) => void }) {
  // Người không xem được danh sách hợp đồng vẫn lập được bản tiến độ không gắn hợp đồng.
  const contracts = useLoad(() => api.get<ContractOption[]>(`/du-an/${projectId}/hop-dong`).catch(() => [] as ContractOption[]), [projectId]);
  const [form, setForm] = useState({ ten: '', hopDongId: '' });
  return (
    <div className="ui-luoi-o">
      <TextInput label="Tên bản tiến độ" required value={form.ten} onChange={(e) => setForm({ ...form, ten: e.target.value })} />
      <SelectInput label="Hợp đồng" hint="Gắn hợp đồng để lấy % thực tế theo khối lượng của các dòng BOQ." value={form.hopDongId} onChange={(e) => setForm({ ...form, hopDongId: e.target.value })}>
        <option value="">Không gắn hợp đồng</option>
        {(contracts.data ?? []).map((c) => (
          <option key={c.id} value={c.id}>
            {c.number}
          </option>
        ))}
      </SelectInput>
      <ActionButton action={() => api.post<{ id: string }>(`/du-an/${projectId}/tien-do`, { ten: form.ten, hopDongId: form.hopDongId || null })} onDone={(r) => onCreated((r as { id: string }).id)}>
        Lập bản tiến độ
      </ActionButton>
    </div>
  );
}

/** Hộp thoại chụp baseline: tên, lý do (bắt buộc từ baseline thứ hai), căn cứ là một thay đổi gia hạn đã được chấp thuận (M11). */
function CaptureBaseline({ detail, onClose, onDone }: { detail: ScheduleDetail; onClose: () => void; onDone: () => void }) {
  const extensions = useLoad(
    () => api.get<{ id: string; so: string; tieuDe: string; trangThai: string }[]>(`/du-an/${detail.duAnId}/thay-doi?loai=GIA_HAN`).catch(() => []),
    [detail.duAnId],
  );
  const [form, setForm] = useState({ ten: '', lyDo: '', thayDoiCanCuId: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const approved = (extensions.data ?? []).filter((c) => ['CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN', 'DA_VAO_PHU_LUC'].includes(c.trangThai));
  const first = detail.baseline.length === 0;

  async function save() {
    setError(null);
    setBusy(true);
    try {
      await api.post(`/tien-do/${detail.id}/baseline`, { ...toBaselinePayload(form, detail.baseline.length), thayDoiCanCuId: form.thayDoiCanCuId || null });
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      title="Chụp baseline"
      onClose={onClose}
      footer={
        <>
          {error && <span className="ui-chu-loi" role="alert">{error}</span>}
          <Button variant="phu" onClick={onClose}>
            Thôi
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy ? 'Đang chụp…' : 'Chụp baseline'}
          </Button>
        </>
      }
    >
      <p className="ui-chu-phu">
        Baseline ghi lại ngày kế hoạch hiện tại của mọi công việc để đem ra so về sau. {first ? 'Đây là baseline đầu tiên (kế hoạch gốc).' : 'Bản tiến độ đã có baseline: phải ghi lý do chụp lại.'} Baseline phải được người
        có quyền duyệt (không phải người chụp) duyệt rồi mới thành mốc so mặc định.
      </p>
      <TextInput label="Tên baseline" hint="Bỏ trống thì phần mềm tự đặt (Baseline 0, Baseline 1…)." value={form.ten} onChange={(e) => setForm({ ...form, ten: e.target.value })} />
      <TextArea label="Lý do" required={!first} value={form.lyDo} onChange={(e) => setForm({ ...form, lyDo: e.target.value })} />
      {approved.length > 0 && (
        <SelectInput label="Căn cứ: thay đổi gia hạn đã được chấp thuận" value={form.thayDoiCanCuId} onChange={(e) => setForm({ ...form, thayDoiCanCuId: e.target.value })}>
          <option value="">Không chọn</option>
          {approved.map((c) => (
            <option key={c.id} value={c.id}>
              {c.so} — {c.tieuDe}
            </option>
          ))}
        </SelectInput>
      )}
    </Dialog>
  );
}

/** Bảng baseline của bản tiến độ; người có quyền duyệt (không phải người chụp) duyệt baseline nháp. */
function Baselines({ detail, canEdit, canApprove, myId, onChanged }: { detail: ScheduleDetail; canEdit: boolean; canApprove: boolean; myId: string | null; onChanged: () => void }) {
  const [editing, setEditing] = useState<BaselineView | null>(null);
  const columns: Column<BaselineView>[] = [
    { key: 'ten', header: 'Baseline', render: (b) => <span className="ui-khong-xuong-dong">{b.ten}</span> },
    { key: 'trang-thai', header: 'Trạng thái', render: (b) => <StatusBadge tone={b.trangThai === 'DA_DUYET' ? 'dat' : 'cho'}>{b.trangThai === 'DA_DUYET' ? 'Đã duyệt' : 'Nháp, chờ duyệt'}</StatusBadge> },
    { key: 'chup', header: 'Chụp', render: (b) => `${formatDate(b.ngayChup)}${b.nguoiChup ? ` — ${b.nguoiChup}` : ''}` },
    { key: 'duyet', header: 'Duyệt', render: (b) => (b.duyetLuc ? `${formatDate(b.duyetLuc)}${b.nguoiDuyet ? ` — ${b.nguoiDuyet}` : ''}` : '—') },
    { key: 'ly-do', header: 'Lý do', wide: true, render: (b) => b.lyDo ?? '—' },
    {
      key: 'thao-tac',
      header: 'Thao tác',
      render: (b) => {
        if (b.trangThai !== 'NHAP' || detail.trangThai === 'LUU_TRU') return null;
        return (
          <>
            {/* docs/48 mục 4.4: người chụp không tự duyệt (máy chủ cũng từ chối). */}
            {canApprove &&
              (myId && b.nguoiChupId === myId ? (
                <span className="ui-chu-phu">Bạn là người chụp nên không tự duyệt</span>
              ) : (
                <ActionButton small action={() => api.post(`/baseline-tien-do/${b.id}/duyet`)} onDone={onChanged} confirm={`Duyệt ${b.ten}? Baseline đã duyệt không sửa, không xóa được.`}>
                  Duyệt
                </ActionButton>
              ))}
            {/* M12-4b: baseline còn nháp thì người lập tiến độ sửa tên, lý do, căn cứ hoặc xóa để chụp lại. */}
            {canEdit && (
              <>
                {' '}
                <Button variant="chu" small aria-label={`Sửa ${b.ten}`} onClick={() => setEditing(b)}>
                  Sửa
                </Button>{' '}
                <ActionButton variant="chu" small action={() => api.delete(`/baseline-tien-do/${b.id}`)} onDone={onChanged} confirm={`Xóa ${b.ten} (còn nháp)? Muốn có lại thì chụp baseline mới.`}>
                  Xóa nháp
                </ActionButton>
              </>
            )}
          </>
        );
      },
    },
  ];
  return (
    <Card title="Baseline">
      <DataTable columns={columns} rows={detail.baseline} rowKey={(b) => b.id} caption="Baseline của bản tiến độ" empty={{ title: 'Chưa có baseline', hint: 'Chụp baseline để giữ lại kế hoạch gốc; về sau so thực tế với baseline đã duyệt.' }} />
      {/* M14-3b (docs/51 mục M14.6 màn hình 4): khung Luồng duyệt dùng chung của từng baseline (baseline chưa có lần duyệt nào thì không hiện). */}
      {detail.baseline.map((b) => (
        <ApprovalFlow key={`${b.id}-${b.trangThai}`} loai="BASELINE_TIEN_DO" chungTuId={b.id} title={`Luồng duyệt — ${b.ten}`} />
      ))}
      {editing && (
        <BaselineEditDialog
          baseline={editing}
          projectId={detail.duAnId}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}
    </Card>
  );
}

/** Máy tính: bảng cây bên trái (cột theo người dùng chọn), Gantt bên phải; hai bên cùng chiều cao dòng nên thẳng hàng. */
function TreeAndGantt({ progress, rows, columns, collapsed, toggle, scale, link, drag }: { progress: Progress; rows: ProgressTask[]; columns: ScheduleColumn[]; collapsed: ReadonlySet<string>; toggle: (id: string) => void; scale: GanttScale; link: (taskId: string) => string; drag?: GanttDrag }) {
  const parents = new Set(progress.congViec.map((t) => t.chaId).filter(Boolean));
  return (
    <div className="ui-gantt">
      <Table className="ui-gantt-bang" aria-label="Cây công việc">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c} scope="col" className={NUMERIC_COLUMNS.has(c) ? 'num' : undefined}>
                {SCHEDULE_COLUMN_LABELS[c]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id} className={delayTone(t) ? `ui-dong-${delayTone(t)}` : undefined}>
              {columns.map((c) =>
                c === 'ten' ? (
                  <td key={c} className="ui-gantt-ten" style={levelStyle(t.cap)}>
                    {parents.has(t.id) ? (
                      <Button variant="chu" small className="ui-gantt-mo" aria-expanded={!collapsed.has(t.id)} aria-label={`${collapsed.has(t.id) ? 'Mở' : 'Thu gọn'} ${t.ten}`} onClick={() => toggle(t.id)}>
                        {collapsed.has(t.id) ? <ChevronRight size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
                      </Button>
                    ) : (
                      <span className="ui-gantt-mo" aria-hidden="true" />
                    )}
                    <a href={link(t.id)} title={t.ten} className={t.loai === 'TOM_TAT' ? 'ui-gantt-tom-tat' : undefined}>
                      {t.ten}
                    </a>
                  </td>
                ) : (
                  <td key={c} className={NUMERIC_COLUMNS.has(c) ? 'num' : undefined}>
                    {scheduleCell(c, t)}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </Table>
      <ScheduleGantt tasks={rows} at={progress.ngay} scale={scale} link={link} drag={drag} />
    </div>
  );
}

/** Điện thoại (dưới 900px): danh sách cây có thanh % gọn, không có Gantt, không có bảng rộng. */
function TreeList({ rows, link }: { rows: ProgressTask[]; link: (taskId: string) => string }) {
  return (
    <ul className="ui-tien-do-ds" aria-label="Danh sách công việc">
      {rows.map((t) => (
        <li key={t.id} style={levelStyle(t.cap)} className={delayTone(t) ? `ui-tien-do-${delayTone(t)}` : undefined}>
          <a href={link(t.id)} className={t.loai === 'TOM_TAT' ? 'ui-gantt-tom-tat' : undefined}>
            {t.ma} {t.ten}
          </a>
          <span className="ui-chu-phu ui-chu-nho">
            {t.loai === 'MOC' ? `Mốc ${formatDate(t.batDau)}` : `${formatDate(t.batDau)} – ${formatDate(t.ketThuc)}`} <DelayBadge task={t} />
          </span>
          <span className="ui-tien-trinh" role="img" aria-label={`Thực tế ${formatRateBp(t.tyLeThucTePhanVan)}, kế hoạch ${formatRateBp(t.tyLeKeHoachPhanVan)}`}>
            <span style={percentStyle(t.tyLeThucTePhanVan)} />
          </span>
          <span className="ui-chu-nho">
            Thực tế {formatRateBp(t.tyLeThucTePhanVan)} · kế hoạch {formatRateBp(t.tyLeKeHoachPhanVan)} · chênh {varianceText(t.chenhLechPhanVan)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Một bản tiến độ: đầu trang, ô số liệu, cây và Gantt, baseline. */
function ScheduleBoard({ projectId, rows, schedule, taskId, taskTab, boardTab, me, reloadList }: { projectId: string; rows: ScheduleRow[]; schedule: ScheduleRow; taskId: string | null; taskTab?: TaskTab; boardTab?: 'lich-su-chinh' | 'nhin-truoc' | 'de-xuat-dich'; me: (Me & { id?: string }) | null; reloadList: () => void }) {
  const [baselineId, setBaselineId] = useState('');
  const [compareKind, setCompareKind] = useState<CompareKind | ''>('');
  const [choosingColumns, setChoosingColumns] = useState(false);
  const [pending, setPending] = useState<{ box: DragBox; dates: { batDau: string; ketThuc?: string } } | null>(null);
  const [dragError, setDragError] = useState<string | null>(null);
  // Cột theo người (M12-10 `UserTablePreference`); chưa đọc được thì dùng cột mặc định ở máy.
  const columnPref = useLoad(() => api.get<ColumnPreference>(`/tuy-chinh-bang/${SCHEDULE_TABLE_CODE}`).catch(() => null), []);
  // Cấu hình kéo thả (bật/tắt); không đọc được thì để máy chủ quyết định khi thả.
  const scheduleConfig = useLoad(() => api.get<{ keoTha?: { bat?: boolean } }>('/cau-hinh-tien-do').catch(() => null), []);
  const [at, setAt] = useState('');
  const [scale, setScale] = useState<GanttScale>('tuan');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [capturing, setCapturing] = useState(false);
  const [adding, setAdding] = useState(false);
  const narrow = useNarrow();
  const canEdit = usePermission('TIEN_DO_SUA', projectId);
  const canApprove = usePermission('TIEN_DO_DUYET', projectId);
  const detail = useLoad(() => api.get<ScheduleDetail>(`/tien-do/${schedule.id}`), [schedule.id]);
  const query = [baselineId ? `baselineId=${baselineId}` : '', at ? `ngay=${at}` : '', compareKind ? `kieuSo=${compareKind}` : ''].filter(Boolean).join('&');
  const progress = useLoad(() => api.get<Progress>(`/tien-do/${schedule.id}/tinh-hinh${query ? `?${query}` : ''}`), [schedule.id, query]);
  const editable = schedule.trangThai !== 'LUU_TRU';
  const link = (id: string) => href(taskPath(projectId, schedule.id, id));
  const reload = () => {
    detail.reload();
    progress.reload();
    reloadList();
  };
  const dragOn = canEdit && editable && scheduleConfig.data?.keoTha?.bat !== false && !narrow;
  const drag: GanttDrag | undefined = dragOn
    ? {
        canDrag: (t) => t.loai !== 'TOM_TAT',
        onDrop: (t: ProgressTask, mode: DragMode, days: number) => {
          const dates = dragDates(t, mode, days);
          if (!dates) return;
          setDragError(null);
          // Bước xem trước: máy chủ làm tròn ngày làm việc và tính cảnh báo, chưa ghi gì.
          api
            .post<DragBox>(`/cong-viec-tien-do/${t.id}/keo-tha`, { ...dates, xemTruoc: true })
            .then((box) => setPending({ box, dates }))
            .catch((e) => setDragError(errorText(e)));
        },
      }
    : undefined;
  const toggle = (id: string) =>
    setCollapsed((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (taskId) {
    return (
      <Status state={progress}>
        {(p) => <Status state={detail}>{(d) => <ScheduleTaskView key={taskId} projectId={projectId} detail={d} progress={p} taskId={taskId} tab={taskTab} canEdit={canEdit && editable} onChanged={reload} />}</Status>}
      </Status>
    );
  }

  return (
    <>
      <PageHeader
        title={schedule.ten}
        status={<StatusBadge tone={STATUS_TONE[schedule.trangThai]}>{STATUS_LABELS[schedule.trangThai]}</StatusBadge>}
        actions={
          <>
            {canEdit && editable && (
              <ButtonLink variant="phu" href={href(`tien-do/${schedule.id}/nhap-tep`)} icon={<FileUp />}>
                Nhập tệp
              </ButtonLink>
            )}
            {canEdit && editable && (
              <Button variant="phu" icon={<ListPlus />} onClick={() => setAdding(true)}>
                Thêm công việc
              </Button>
            )}
            {!narrow && (
              <Button variant="phu" icon={<Columns3 />} onClick={() => setChoosingColumns(true)}>
                Cột
              </Button>
            )}
            <ActionButton variant="phu" action={() => downloadFile(`/tien-do/${schedule.id}/xuat-excel`, `tien-do-${schedule.id.slice(0, 8)}.xlsx`)}>
              <FileSpreadsheet size={18} aria-hidden="true" /> Xuất Excel
            </ActionButton>
            {canEdit && editable && (
              <Button variant="phu" icon={<Camera />} onClick={() => setCapturing(true)}>
                Chụp baseline
              </Button>
            )}
            {canApprove && schedule.trangThai !== 'DANG_DUNG' && schedule.soCongViec > 0 && (
              <ActionButton action={() => api.post(`/tien-do/${schedule.id}/dat-dang-dung`)} onDone={reload} confirm="Đặt bản này làm bản đang dùng? Bản đang dùng cũ của cùng hợp đồng sẽ chuyển sang lưu trữ.">
                Đặt làm bản đang dùng
              </ActionButton>
            )}
          </>
        }
      >
        <p className="ui-chu-phu">{schedule.soHopDong ? `Hợp đồng ${schedule.soHopDong}. ` : 'Chưa gắn hợp đồng. '}Phần mềm không tự dời lịch; việc chậm và phụ thuộc bị vi phạm chỉ được cảnh báo.</p>
      </PageHeader>

      <div className="ui-thanh ui-thanh-khung" role="group" aria-label="Chọn bản tiến độ và cách xem">
        <SelectInput label="Bản tiến độ" value={schedule.id} onChange={(e) => go(`du-an/${projectId}/tien-do/${e.target.value}`)}>
          {rows.map((r) => (
            <option key={r.id} value={r.id}>
              {scheduleOption(r)}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="So với baseline" value={baselineId} onChange={(e) => setBaselineId(e.target.value)}>
          <option value="">Baseline đã duyệt mới nhất</option>
          {(detail.data?.baseline ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              {baselineOption(b)}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Kiểu so" value={compareKind} onChange={(e) => setCompareKind(e.target.value as CompareKind | '')}>
          <option value="">Mặc định (có baseline thì baseline so với thực tế)</option>
          {COMPARE_KINDS.map((k) => (
            <option key={k} value={k}>
              {COMPARE_KIND_LABELS[k]}
            </option>
          ))}
        </SelectInput>
        <DateInput label="Xem tại ngày (trống là hôm nay)" value={at} onChange={(e) => setAt(e.target.value)} />
        {!narrow && (
          <SelectInput label="Tỷ lệ Gantt" value={scale} onChange={(e) => setScale(e.target.value as GanttScale)}>
            {(Object.keys(SCALE_LABELS) as GanttScale[]).map((s) => (
              <option key={s} value={s}>
                {SCALE_LABELS[s]}
              </option>
            ))}
          </SelectInput>
        )}
      </div>

      <Tabs
        label="Phần của bản tiến độ"
        active={boardTab ?? 'bang'}
        items={[
          { id: 'bang', label: 'Bảng và Gantt', href: href(`du-an/${projectId}/tien-do/${schedule.id}`) },
          { id: 'nhin-truoc', label: 'Nhìn trước', href: href(`du-an/${projectId}/tien-do/${schedule.id}/nhin-truoc`) },
          { id: 'de-xuat-dich', label: 'Đề xuất dời', href: href(`du-an/${projectId}/tien-do/${schedule.id}/de-xuat-dich`) },
          { id: 'lich-su-chinh', label: 'Lịch sử chỉnh', href: href(`du-an/${projectId}/tien-do/${schedule.id}/lich-su-chinh`) },
        ]}
      />

      {boardTab === 'lich-su-chinh' ? (
        <ChangeHistory scheduleId={schedule.id} />
      ) : boardTab === 'nhin-truoc' ? (
        <LookaheadPanel scheduleId={schedule.id} />
      ) : boardTab === 'de-xuat-dich' ? (
        <ShiftProposalPanel scheduleId={schedule.id} projectId={projectId} meId={me?.id ?? null} />
      ) : (
      <Status state={progress}>
        {(p) => {
          const shown = visibleTasks(p.congViec, collapsed);
          const columns = shownColumns(columnPref.data?.cot, Boolean(p.xemDuocTien));
          const total = p.tongHop;
          return (
            <>
              <KpiRow>
                <Kpi label="% thực tế toàn bản" value={formatRateBp(total.tyLeThucTePhanVan)} tone="tin" note={`tại ngày ${formatDate(p.ngay)}`} icon={<Gauge />} />
                <Kpi label="% kế hoạch" value={formatRateBp(total.tyLeKeHoachPhanVan)} tone="nhap" note={`chênh ${varianceText(total.chenhLechPhanVan)} điểm %`} icon={<CalendarCheck />} />
                <Kpi label="Số việc chậm" value={total.soViecCham} tone={total.soViecChamDo ? 'loi' : total.soViecCham ? 'cho' : 'dat'} note={total.soViecCham ? `${total.soViecChamDo} việc chậm nhiều hoặc quá ngày` : 'không có'} icon={<TriangleAlert />} />
                <Kpi label="Mốc hợp đồng nguy cơ trễ" value={total.soMocNguyCoTre} tone={total.soMocNguyCoTre ? 'loi' : 'dat'} note={total.soMocNguyCoTre ? 'theo ngày hiện hành của mốc' : 'không có'} icon={<Flag />} />
              </KpiRow>
              <Notice passive tone="tin">
                {p.moTaKieuSo ? `Kiểu so: ${p.moTaKieuSo}. ` : ''}
                {comparedText(p)} {p.ghiChu} Ngưỡng chậm: vàng từ {p.nguong.chamVangDiem} điểm %, đỏ từ {p.nguong.chamDoDiem} điểm % hoặc quá ngày kết thúc kế hoạch.
              </Notice>
              {p.canhBao.length > 0 && (
                <Collapsible title={`Cảnh báo (${p.canhBao.length})`}>
                  <ul className="ui-canh-bao" aria-label="Cảnh báo tiến độ">
                    {p.canhBao.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </Collapsible>
              )}
              {p.congViec.length === 0 ? (
                <EmptyState
                  title="Bản tiến độ chưa có công việc"
                  hint="Nhập tiến độ từ tệp XML của Microsoft Project hoặc tệp Excel theo mẫu, hoặc bấm Thêm công việc để lập bằng tay."
                  action={canEdit && editable ? <ButtonLink href={href(`tien-do/${schedule.id}/nhap-tep`)}>Nhập tệp</ButtonLink> : undefined}
                />
              ) : narrow ? (
                <TreeList rows={shown} link={link} />
              ) : (
                <>
                  {dragOn && <p className="ui-chu-phu ui-chu-nho">Kéo thân thanh trên Gantt để dời công việc, kéo mép phải để đổi ngày kết thúc; thả ra sẽ có hộp xác nhận, chưa lưu gì.</p>}
                  {dragError && (
                    <Notice tone="loi" passive>
                      {dragError}
                    </Notice>
                  )}
                  <TreeAndGantt progress={p} rows={shown} columns={columns} collapsed={collapsed} toggle={toggle} scale={scale} link={link} drag={drag} />
                </>
              )}
            </>
          );
        }}
      </Status>
      )}
      {choosingColumns && (
        <ColumnChooser
          pref={columnPref.data ?? null}
          canSeeMoney={Boolean(progress.data?.xemDuocTien)}
          onClose={() => setChoosingColumns(false)}
          onSaved={() => {
            setChoosingColumns(false);
            columnPref.reload();
          }}
        />
      )}
      {pending && (
        <DragConfirm
          box={pending.box}
          dates={pending.dates}
          onClose={() => setPending(null)}
          onSaved={() => {
            setPending(null);
            reload();
          }}
        />
      )}

      <Status state={detail}>{(d) => <Baselines detail={d} canEdit={canEdit && editable} canApprove={canApprove} myId={me?.id ?? null} onChanged={reload} />}</Status>
      {/* M12-4b: ngày nghỉ riêng của dự án; đổi tên, lưu trữ, xóa bản tiến độ. */}
      <Collapsible title="Lịch làm việc và ngày nghỉ của dự án">
        <ProjectCalendar projectId={projectId} canApprove={canApprove} onChanged={reload} />
      </Collapsible>
      {(canEdit || canApprove) && (
        <Collapsible title="Quản lý bản tiến độ này">
          <ScheduleManage
            schedule={schedule}
            canEdit={canEdit}
            canApprove={canApprove}
            onChanged={reload}
            onDeleted={() => {
              reloadList();
              go(`du-an/${projectId}/tien-do`);
            }}
          />
        </Collapsible>
      )}
      {adding && detail.data && (
        <TaskDialog
          detail={detail.data}
          task={null}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            reload();
          }}
        />
      )}
      {capturing && detail.data && (
        <CaptureBaseline
          detail={detail.data}
          onClose={() => setCapturing(false)}
          onDone={() => {
            setCapturing(false);
            reload();
          }}
        />
      )}
    </>
  );
}

/**
 * Tìm bản tiến độ cần mở: theo địa chỉ; từ dòng nhắc hạn (chỉ có mã công việc) thì dò trong các bản đang dùng trước; không có gì
 * thì mở bản đang dùng (hoặc bản lập gần nhất).
 */
async function resolveSchedule(rows: ScheduleRow[], scheduleId: string | null, taskId: string | null): Promise<ScheduleRow | null> {
  if (scheduleId) return rows.find((r) => r.id === scheduleId) ?? null;
  if (taskId) {
    const ordered = [...rows.filter((r) => r.trangThai === 'DANG_DUNG'), ...rows.filter((r) => r.trangThai !== 'DANG_DUNG')];
    for (const row of ordered) {
      const detail = await api.get<ScheduleDetail>(`/tien-do/${row.id}`);
      if (detail.congViec.some((t) => t.id === taskId)) return row;
    }
    return null;
  }
  return defaultSchedule(rows);
}

export function ScheduleProjectPage({
  projectId,
  scheduleId,
  taskId,
  taskTab,
  boardTab,
  tab = 'tien-do',
  planId = null,
}: {
  projectId: string;
  scheduleId: string | null;
  taskId: string | null;
  taskTab?: TaskTab;
  boardTab?: 'lich-su-chinh' | 'nhin-truoc' | 'de-xuat-dich';
  tab?: 'tien-do' | 'ke-hoach-ky';
  planId?: string | null;
}) {
  const project = useLoad(() => api.get<{ code: string; name: string }>(`/du-an/${projectId}`), [projectId]);
  const me = useLoad(() => api.get<Me & { id?: string }>('/toi'), []);
  const list = useLoad(() => api.get<ScheduleRow[]>(`/du-an/${projectId}/tien-do`), [projectId]);
  const canEdit = usePermission('TIEN_DO_SUA', projectId);
  const rows = list.data;
  const chosen = useLoad(() => (tab === 'tien-do' && rows ? resolveSchedule(rows, scheduleId, taskId) : Promise.resolve(null)), [tab, rows, scheduleId, taskId]);

  return (
    <section>
      <Breadcrumb
        items={[
          { label: 'Dự án', href: href('du-an') },
          { label: project.data?.code ?? '…', href: href(`du-an/${projectId}`) },
          ...(tab === 'ke-hoach-ky'
            ? [{ label: 'Tiến độ', href: href(`du-an/${projectId}/tien-do`) }, { label: 'Kế hoạch kỳ' }]
            : taskId && chosen.data
              ? [{ label: 'Tiến độ', href: href(`du-an/${projectId}/tien-do/${chosen.data.id}`) }, { label: 'Công việc' }]
              : [{ label: 'Tiến độ' }]),
        ]}
      />
      {!taskId && (
        <Tabs
          label="Các phần của tiến độ"
          active={tab}
          items={[
            { id: 'tien-do', label: 'Tiến độ tổng', href: href(`du-an/${projectId}/tien-do`) },
            { id: 'ke-hoach-ky', label: 'Kế hoạch kỳ', href: href(`du-an/${projectId}/tien-do/ke-hoach-ky`) },
          ]}
        />
      )}
      {tab === 'ke-hoach-ky' ? (
        <PeriodPlanTab projectId={projectId} planId={planId} me={me.data} schedules={rows ?? []} />
      ) : (
        <>
          <Status state={list}>
            {(all) =>
              all.length === 0 ? (
                <>
                  <PageHeader title={`Tiến độ thi công${project.data ? ` — ${project.data.name}` : ''}`} />
                  <EmptyState
                    title="Dự án chưa có bản tiến độ"
                    hint={canEdit ? 'Lập một bản tiến độ rồi nhập công việc từ tệp Microsoft Project (XML) hoặc Excel theo mẫu.' : 'Chỉ huy trưởng hoặc giám đốc dự án lập bản tiến độ; bạn sẽ thấy tiến độ ở đây khi đã có.'}
                  />
                  {canEdit && (
                    <Card title="Lập bản tiến độ">
                      <CreateSchedule projectId={projectId} onCreated={(id) => go(`tien-do/${id}/nhap-tep`)} />
                    </Card>
                  )}
                </>
              ) : (
                <Status state={chosen}>
                  {(schedule) => schedule && (
                    <>
                      <ScheduleBoard key={schedule.id} projectId={projectId} rows={all} schedule={schedule} taskId={taskId} taskTab={taskTab} boardTab={boardTab} me={me.data} reloadList={list.reload} />
                      {canEdit && !taskId && (
                        <Collapsible title="Lập bản tiến độ mới">
                          <CreateSchedule
                            projectId={projectId}
                            onCreated={(id) => {
                              list.reload();
                              go(`du-an/${projectId}/tien-do/${id}`);
                            }}
                          />
                        </Collapsible>
                      )}
                    </>
                  )}
                </Status>
              )
            }
          </Status>
          {rows && rows.length > 0 && !chosen.loading && !chosen.data && !chosen.error && (
            <Notice tone="cho" passive>
              Không tìm thấy bản tiến độ hoặc công việc này trong dự án. <a href={href(`du-an/${projectId}/tien-do`)}>Mở bản tiến độ đang dùng</a>
            </Notice>
          )}
        </>
      )}
    </section>
  );
}
