// M12-4b (docs/48 mục 5, 6.1–6.2; ghi chú mục 11, 14): SỬA TAY bản tiến độ trên màn hình — thêm, sửa, xóa công việc và phụ thuộc;
// gắn hạng mục, dòng BOQ (khối lượng kế hoạch), mốc hợp đồng; ngày nghỉ riêng của dự án; đổi tên, lưu trữ, xóa bản tiến độ; sửa, xóa
// baseline nháp. API đã có từ M12-1; ở đây chỉ là biểu mẫu.
// - Máy chủ là nơi kiểm và quyết định (vòng lặp phụ thuộc, việc cha hợp lệ, baseline đã duyệt không sửa…); lỗi của máy chủ hiện
//   nguyên văn cạnh nút. Phần mềm không tự dời lịch: sửa một việc không làm đổi ngày của việc khác (trừ việc tóm tắt lấy theo việc con).
// - Mốc hợp đồng là của M11 (PL-27, CHUA-DOI-CHIEU): ở đây chỉ gắn công việc vào mốc đã có, không lập, không sửa mốc.
// - Không có số tiền: dòng BOQ chỉ lấy mã, nội dung, đơn vị, khối lượng.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, errorText, Status, useLoad } from '../components/common';
import { Button, CheckInput, DateInput, Dialog, Notice, SelectInput, StatusBadge, TextArea, TextInput } from '../components/ui';
import type { MilestoneBoard } from '../changes/model';
import { flattenWbs, type WbsNode } from '../diary/model';
import { formatDate, formatQuantity } from '../format';
import {
  addHoliday, datesChanged, DEPENDENCY_LABELS, EMPTY_TASK_FORM, parentOptions, quantityRows, taskToForm, toBaselineEditPayload, toDependencyPayload, toQuantitiesPayload, toTaskPayload, weekdaysText,
  type BaselineView, type CalendarView, type ChangeWarning, type DependencyView, type QuantityRow, type ScheduleDetail, type ScheduleRow, type ScheduleTaskView, type TaskForm,
} from '../schedule/model';

interface BoqLine {
  lineKey: string;
  code: string | null;
  description: string;
  unit: string | null;
  quantity: string;
}

/** Hàng nút cuối hộp thoại: lỗi (của ô hoặc của máy chủ) hiện ngay cạnh nút; hộp thoại chỉ đóng khi làm xong. */
function DialogFooter({ error, busy, onClose, onSave, saveLabel }: { error: string | null; busy: boolean; onClose: () => void; onSave: () => void; saveLabel: string }) {
  return (
    <>
      {error && <span className="ui-chu-loi" role="alert">{error}</span>}
      <Button variant="phu" onClick={onClose}>
        Thôi
      </Button>
      <Button onClick={onSave} disabled={busy}>
        {busy ? 'Đang lưu…' : saveLabel}
      </Button>
    </>
  );
}

/** Chạy một thao tác ghi: kiểm ở máy trước (ném lỗi tiếng Việt), gọi máy chủ, báo lỗi cạnh nút. */
function useSave(onDone: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<unknown>) {
    setError(null);
    setBusy(true);
    try {
      await action();
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return { error, busy, run };
}

/** Thêm công việc mới (`task` = null) hoặc sửa một công việc. */
export function TaskDialog({ detail, task, parentId, onClose, onSaved }: { detail: ScheduleDetail; task: ScheduleTaskView | null; parentId?: string | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<TaskForm>(() => (task ? taskToForm(task) : { ...EMPTY_TASK_FORM, chaId: parentId ?? '' }));
  const wbs = useLoad(() => api.get<WbsNode[]>(`/du-an/${detail.duAnId}/hang-muc`).catch(() => [] as WbsNode[]), [detail.duAnId]);
  const milestones = useLoad(() => (detail.hopDongId ? api.get<MilestoneBoard>(`/hop-dong/${detail.hopDongId}/moc`).then((b) => b.moc).catch(() => []) : Promise.resolve([])), [detail.hopDongId]);
  // M12-11 (docs/58 mục A.3, A.4.3): đổi ngày kế hoạch bằng form (cách sửa ngày trên điện thoại, nơi không có Gantt) — ô lý do, bản
  // đang dùng bắt buộc (máy chủ kiểm theo cấu hình); máy chủ ghi lịch sử chỉnh và trả cảnh báo lúc lưu, hộp thoại hiện lại rồi mới đóng.
  const [reason, setReason] = useState('');
  const [savedWarnings, setSavedWarnings] = useState<ChangeWarning[] | null>(null);
  const save = useSave(() => {});
  const summary = task?.loai === 'TOM_TAT';
  const set = (change: Partial<TaskForm>) => setForm((old) => ({ ...old, ...change }));
  const changingDates = Boolean(task && !summary && datesChanged(task, form));
  const reasonRequired = detail.trangThai === 'DANG_DUNG';

  if (savedWarnings) {
    return (
      <Dialog
        open
        title="Đã lưu công việc"
        onClose={onSaved}
        footer={<Button onClick={onSaved}>Đã xem</Button>}
      >
        <Notice passive tone="cho">
          Đã lưu ngày kế hoạch mới và ghi vào lịch sử chỉnh. Phần mềm không tự dời việc khác; các điểm cần xem lại:
        </Notice>
        <ul className="ui-canh-bao" aria-label="Cảnh báo khi đổi ngày">
          {savedWarnings.map((w) => (
            <li key={w.noiDung}>{w.noiDung}</li>
          ))}
        </ul>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      title={task ? `Sửa công việc ${task.ma}` : 'Thêm công việc'}
      onClose={onClose}
      footer={
        <DialogFooter
          error={save.error}
          busy={save.busy}
          onClose={onClose}
          saveLabel={task ? 'Lưu công việc' : 'Thêm công việc'}
          onSave={() =>
            save.run(async () => {
              const payload = toTaskPayload(form, summary);
              if (!task) {
                await api.post(`/tien-do/${detail.id}/cong-viec`, payload);
                onSaved();
                return;
              }
              const result = await api.put<{ canhBaoDoiNgay?: ChangeWarning[]; deXuatDich?: { id: string; soViec: number } | null }>(`/cong-viec-tien-do/${task.id}`, { ...payload, ...(changingDates && reason.trim() ? { lyDo: reason.trim() } : {}) });
              const extra: ChangeWarning[] = result?.deXuatDich
                ? [{ loai: 'PHU_THUOC', noiDung: `Đã lập đề xuất dời ${result.deXuatDich.soViec} việc kế tiếp. Ngày của việc sau chưa đổi. Người khác có quyền duyệt tiến độ cần duyệt trước khi ngày đó được ghi.`, doiTuongId: result.deXuatDich.id }]
                : [];
              const warnings = [...(result?.canhBaoDoiNgay ?? []), ...extra];
              if (warnings.length) setSavedWarnings(warnings);
              else onSaved();
            })
          }
        />
      }
    >
      <TextInput label="Tên công việc" required value={form.ten} onChange={(e) => set({ ten: e.target.value })} />
      <TextInput label="Mã WBS" hint="Bỏ trống thì hiện số thứ tự theo cây (1.2.3)." value={form.ma} onChange={(e) => set({ ma: e.target.value })} />
      <SelectInput label="Việc cha" hint="Việc có việc con tự thành việc tóm tắt, ngày lấy theo việc con." value={form.chaId} onChange={(e) => set({ chaId: e.target.value })}>
        <option value="">Không có (việc gốc)</option>
        {parentOptions(detail.congViec, task?.id ?? null).map((t) => (
          <option key={t.id} value={t.id}>
            {'— '.repeat(Math.max(0, t.cap - 1))}
            {t.ma} {t.ten}
          </option>
        ))}
      </SelectInput>
      {summary ? (
        <Notice passive tone="tin">
          Đây là việc tóm tắt: ngày bắt đầu, kết thúc lấy theo các việc con ({formatDate(task.batDau)} – {formatDate(task.ketThuc)}), không sửa ở đây.
        </Notice>
      ) : (
        <>
          <SelectInput label="Loại" value={form.loai} onChange={(e) => set({ loai: e.target.value as TaskForm['loai'] })}>
            <option value="CONG_VIEC">Công việc</option>
            <option value="MOC">Mốc (một ngày, không có thời lượng)</option>
          </SelectInput>
          <DateInput label={form.loai === 'MOC' ? 'Ngày của mốc' : 'Bắt đầu kế hoạch'} required value={form.batDau} onChange={(e) => set({ batDau: e.target.value })} />
          {form.loai !== 'MOC' && <DateInput label="Kết thúc kế hoạch" required value={form.ketThuc} onChange={(e) => set({ ketThuc: e.target.value })} />}
          {changingDates && (
            <TextArea
              label="Lý do đổi ngày kế hoạch"
              required={reasonRequired}
              hint={reasonRequired ? 'Bản tiến độ đang dùng: bắt buộc ghi lý do. Lý do được lưu vào lịch sử chỉnh.' : 'Lý do được lưu vào lịch sử chỉnh.'}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </>
      )}
      <SelectInput label="Hạng mục của dự án" value={form.hangMucId} onChange={(e) => set({ hangMucId: e.target.value })}>
        <option value="">Không gắn</option>
        {flattenWbs(wbs.data ?? []).map((n) => (
          <option key={n.id} value={n.id}>
            {n.label}
          </option>
        ))}
      </SelectInput>
      {detail.hopDongId && (
        <SelectInput label="Mốc hợp đồng" hint="Gắn để được cảnh báo khi công việc có nguy cơ trễ mốc." value={form.mocHopDongId} onChange={(e) => set({ mocHopDongId: e.target.value })}>
          <option value="">Không gắn</option>
          {(milestones.data ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.ma} — {m.ten} (ngày hiện hành {formatDate(m.ngayHienHanh)})
            </option>
          ))}
        </SelectInput>
      )}
      <DateInput label="Bắt đầu thực tế" hint="Bỏ trống thì tự lấy ngày nhật ký đầu tiên." value={form.batDauThucTe} onChange={(e) => set({ batDauThucTe: e.target.value })} />
      <DateInput label="Kết thúc thực tế" value={form.ketThucThucTe} onChange={(e) => set({ ketThucThucTe: e.target.value })} />
      <CheckInput checked={form.gang} onChange={(e) => set({ gang: e.target.checked })}>
        Việc găng (phần mềm không tự tính đường găng; đánh dấu theo tiến độ được duyệt)
      </CheckInput>
    </Dialog>
  );
}

const KINDS = Object.keys(DEPENDENCY_LABELS) as DependencyView['kieu'][];

/** Sửa kiểu và độ trễ của một phụ thuộc đang có. */
function DependencyDialog({ dependency, names, onClose, onDone }: { dependency: DependencyView; names: Map<string, string>; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState({ kieu: dependency.kieu, doTre: String(dependency.doTre) });
  const save = useSave(onDone);
  return (
    <Dialog
      open
      title="Sửa phụ thuộc"
      onClose={onClose}
      footer={
        <DialogFooter
          error={save.error}
          busy={save.busy}
          onClose={onClose}
          saveLabel="Lưu phụ thuộc"
          onSave={() => save.run(async () => api.put(`/phu-thuoc-tien-do/${dependency.id}`, { kieu: form.kieu, doTre: toDependencyPayload({ viecTruocId: dependency.viecTruocId, kieu: form.kieu, doTre: form.doTre }, dependency.viecSauId).doTre }))}
        />
      }
    >
      <p>
        <strong>{names.get(dependency.viecSauId)}</strong> chờ <strong>{names.get(dependency.viecTruocId)}</strong>.
      </p>
      <SelectInput label="Kiểu" value={form.kieu} onChange={(e) => setForm({ ...form, kieu: e.target.value as DependencyView['kieu'] })}>
        {KINDS.map((k) => (
          <option key={k} value={k}>
            {k} — {DEPENDENCY_LABELS[k]}
          </option>
        ))}
      </SelectInput>
      <TextInput label="Độ trễ (ngày làm việc)" inputMode="numeric" hint="Số âm là cho bắt đầu sớm hơn." value={form.doTre} onChange={(e) => setForm({ ...form, doTre: e.target.value })} />
    </Dialog>
  );
}

/** Thêm việc trước cho công việc đang xem; sửa, gỡ các phụ thuộc đang có. Đặt trong thẻ "Phụ thuộc" của chi tiết công việc. */
export function DependencyEditor({ detail, taskId, onChanged }: { detail: ScheduleDetail; taskId: string; onChanged: () => void }) {
  const [form, setForm] = useState<{ viecTruocId: string; kieu: DependencyView['kieu']; doTre: string }>({ viecTruocId: '', kieu: 'FS', doTre: '' });
  const [editing, setEditing] = useState<DependencyView | null>(null);
  const save = useSave(() => {
    setForm({ viecTruocId: '', kieu: 'FS', doTre: '' });
    onChanged();
  });
  const names = new Map(detail.congViec.map((t) => [t.id, `${t.ma} ${t.ten}`]));
  const mine = detail.phuThuoc.filter((d) => d.viecSauId === taskId || d.viecTruocId === taskId);
  const taken = new Set(detail.phuThuoc.filter((d) => d.viecSauId === taskId).map((d) => d.viecTruocId));
  const candidates = detail.congViec.filter((t) => t.id !== taskId && !taken.has(t.id));

  return (
    <>
      {mine.length > 0 && (
        <ul className="ui-ds-gon" aria-label="Sửa phụ thuộc">
          {mine.map((d) => (
            <li key={d.id}>
              {d.viecSauId === taskId ? `Chờ ${names.get(d.viecTruocId)}` : `${names.get(d.viecSauId)} chờ việc này`} ({d.kieu}
              {d.doTre ? `, ${d.doTre > 0 ? '+' : ''}${d.doTre} ngày` : ''}){' '}
              <Button variant="chu" small onClick={() => setEditing(d)}>
                Sửa
              </Button>{' '}
              <ActionButton variant="chu" small action={() => api.delete(`/phu-thuoc-tien-do/${d.id}`)} onDone={onChanged} confirm="Gỡ phụ thuộc này?">
                Gỡ
              </ActionButton>
            </li>
          ))}
        </ul>
      )}
      <div className="ui-thanh" role="group" aria-label="Thêm việc trước">
        <SelectInput label="Thêm việc trước" value={form.viecTruocId} onChange={(e) => setForm({ ...form, viecTruocId: e.target.value })}>
          <option value="">Chọn công việc</option>
          {candidates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.ma} {t.ten}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Kiểu" value={form.kieu} onChange={(e) => setForm({ ...form, kieu: e.target.value as DependencyView['kieu'] })}>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {k} — {DEPENDENCY_LABELS[k]}
            </option>
          ))}
        </SelectInput>
        <TextInput label="Độ trễ (ngày làm việc)" inputMode="numeric" value={form.doTre} onChange={(e) => setForm({ ...form, doTre: e.target.value })} />
        <Button variant="phu" disabled={save.busy} onClick={() => save.run(async () => api.post(`/tien-do/${detail.id}/phu-thuoc`, toDependencyPayload(form, taskId)))}>
          Thêm việc trước
        </Button>
      </div>
      {save.error && <Notice tone="loi">{save.error}</Notice>}
      {editing && (
        <DependencyDialog
          dependency={editing}
          names={names}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}
    </>
  );
}

/** Gắn dòng BOQ và khối lượng kế hoạch cho một công việc. Mỗi dòng một khối ô xếp dọc (dùng được trên điện thoại). */
export function QuantityEditor({ detail, task, onChanged }: { detail: ScheduleDetail; task: ScheduleTaskView; onChanged: () => void }) {
  const boq = useLoad(() => api.get<{ dong: BoqLine[] }>(`/hop-dong/${detail.hopDongId}/boq`).then((r) => r.dong), [detail.hopDongId]);
  const [rows, setRows] = useState<QuantityRow[]>(() => quantityRows(task));
  const [saved, setSaved] = useState(false);
  const save = useSave(() => {
    setSaved(true);
    onChanged();
  });
  const change = (index: number, patch: Partial<QuantityRow>) => {
    setSaved(false);
    setRows((old) => old.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  return (
    <Status state={boq}>
      {(lines) => (
        <>
          {rows.length === 0 && <p className="ui-chu-phu">Chưa gắn dòng BOQ nào. Bấm "Thêm dòng BOQ" để gắn.</p>}
          {rows.map((r, i) => {
            const line = lines.find((l) => l.lineKey === r.dongBoqKey);
            return (
              <div className="ui-dong-lap" key={i} role="group" aria-label={`Dòng khối lượng ${i + 1}`}>
                <SelectInput label={`Dòng BOQ ${i + 1}`} value={r.dongBoqKey} onChange={(e) => change(i, { dongBoqKey: e.target.value })}>
                  <option value="">Chọn dòng BOQ</option>
                  {/* Dòng đang gắn mà không còn trong phiên bản hợp đồng hiện hành vẫn hiện để người dùng thấy và gỡ. */}
                  {r.dongBoqKey && !line && <option value={r.dongBoqKey}>Dòng không còn trong phiên bản hợp đồng hiện hành</option>}
                  {lines.map((l) => (
                    <option key={l.lineKey} value={l.lineKey}>
                      {l.code ? `${l.code} — ` : ''}
                      {l.description}
                    </option>
                  ))}
                </SelectInput>
                <TextInput
                  label={`Khối lượng kế hoạch ${i + 1}`}
                  inputMode="decimal"
                  hint={line ? `Khối lượng hợp đồng: ${formatQuantity(line.quantity)} ${line.unit ?? ''}. Bỏ trống thì lấy khối lượng hợp đồng.` : undefined}
                  value={r.khoiLuong}
                  onChange={(e) => change(i, { khoiLuong: e.target.value })}
                />
                <Button
                  variant="chu"
                  small
                  aria-label={`Gỡ dòng ${i + 1}`}
                  onClick={() => {
                    setSaved(false);
                    setRows((old) => old.filter((_, j) => j !== i));
                  }}
                >
                  Gỡ dòng
                </Button>
              </div>
            );
          })}
          <div className="ui-thanh">
            <Button
              variant="phu"
              onClick={() => {
                setSaved(false);
                setRows((old) => [...old, { dongBoqKey: '', khoiLuong: '' }]);
              }}
            >
              Thêm dòng BOQ
            </Button>
            <Button disabled={save.busy} onClick={() => save.run(async () => api.put(`/cong-viec-tien-do/${task.id}/khoi-luong`, toQuantitiesPayload(rows)))}>
              {save.busy ? 'Đang lưu…' : 'Lưu dòng khối lượng'}
            </Button>
          </div>
          {save.error && <Notice tone="loi">{save.error}</Notice>}
          {saved && <Notice tone="dat">Đã lưu dòng khối lượng của công việc.</Notice>}
          <p className="ui-chu-phu ui-chu-nho">Một dòng BOQ gắn nhiều công việc thì phải ghi khối lượng kế hoạch của từng việc; tổng lớn hơn khối lượng hợp đồng chỉ bị cảnh báo.</p>
        </>
      )}
    </Status>
  );
}

/** Lịch làm việc của dự án: ngày làm việc trong tuần (cấu hình chung) và ngày nghỉ riêng của dự án (thay hẳn danh sách chung). */
export function ProjectCalendar({ projectId, canApprove, onChanged }: { projectId: string; canApprove: boolean; onChanged: () => void }) {
  const calendar = useLoad(() => api.get<CalendarView>(`/du-an/${projectId}/tien-do/lich`), [projectId]);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [date, setDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const done = () => {
    setDraft(null);
    calendar.reload();
    onChanged();
  };

  return (
    <Status state={calendar}>
      {(c) => {
        const days = draft ?? c.ngayNghi;
        return (
          <>
            <p>
              Ngày làm việc trong tuần: <strong>{weekdaysText(c.ngayLamViec)}</strong> (cấu hình chung của công ty). Ngày nghỉ đang áp dụng:{' '}
              <StatusBadge tone={c.nguonNgayNghi === 'DU_AN' ? 'tin' : 'nhap'}>{c.nguonNgayNghi === 'DU_AN' ? 'Riêng của dự án' : 'Danh sách chung'}</StatusBadge>
            </p>
            {days.length === 0 ? (
              <p className="ui-chu-phu">Chưa có ngày nghỉ nào.</p>
            ) : (
              <ul className="ui-ds-gon" aria-label="Ngày nghỉ">
                {days.map((d) => (
                  <li key={d}>
                    {formatDate(d)}{' '}
                    {canApprove && (
                      <Button variant="chu" small aria-label={`Bỏ ngày nghỉ ${formatDate(d)}`} onClick={() => setDraft(days.filter((x) => x !== d))}>
                        Bỏ
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {canApprove && (
              <>
                <div className="ui-thanh">
                  <DateInput label="Thêm ngày nghỉ" value={date} error={error} onChange={(e) => setDate(e.target.value)} />
                  <Button
                    variant="phu"
                    onClick={() => {
                      try {
                        setDraft(addHoliday(days, date));
                        setDate('');
                        setError(null);
                      } catch (e) {
                        setError(errorText(e));
                      }
                    }}
                  >
                    Thêm vào danh sách
                  </Button>
                  {draft !== null && (
                    <ActionButton action={() => api.put(`/du-an/${projectId}/tien-do/ngay-nghi`, { ngayNghi: draft })} onDone={done}>
                      Lưu ngày nghỉ riêng của dự án
                    </ActionButton>
                  )}
                  {c.nguonNgayNghi === 'DU_AN' && draft === null && (
                    <ActionButton variant="phu" action={() => api.put(`/du-an/${projectId}/tien-do/ngay-nghi`, { ngayNghi: null })} onDone={done} confirm="Bỏ ngày nghỉ riêng của dự án và dùng lại danh sách chung?">
                      Dùng lại danh sách chung
                    </ActionButton>
                  )}
                </div>
                {draft !== null && <Notice passive tone="cho">Danh sách đang sửa chưa được lưu. Ngày nghỉ riêng của dự án thay hẳn danh sách chung; thời lượng và % kế hoạch của các công việc tính lại theo lịch mới.</Notice>}
              </>
            )}
          </>
        );
      }}
    </Status>
  );
}

/** Đổi tên, lưu trữ, xóa bản tiến độ. Xóa chỉ được khi còn nháp và chưa có baseline đã duyệt (máy chủ kiểm). */
export function ScheduleManage({ schedule, canEdit, canApprove, onChanged, onDeleted }: { schedule: ScheduleRow; canEdit: boolean; canApprove: boolean; onChanged: () => void; onDeleted: () => void }) {
  const [name, setName] = useState(schedule.ten);
  const locked = schedule.trangThai === 'LUU_TRU';
  return (
    <div className="ui-thanh">
      {canEdit && !locked && (
        <>
          <TextInput label="Tên bản tiến độ" value={name} onChange={(e) => setName(e.target.value)} />
          <ActionButton variant="phu" action={() => api.put(`/tien-do/${schedule.id}`, { ten: name })} onDone={onChanged}>
            Lưu tên
          </ActionButton>
        </>
      )}
      {canApprove && !locked && (
        <ActionButton variant="phu" action={() => api.post(`/tien-do/${schedule.id}/luu-tru`)} onDone={onChanged} confirm="Lưu trữ bản tiến độ này? Bản lưu trữ chỉ để xem; muốn dùng lại thì đặt làm bản đang dùng.">
          Lưu trữ
        </ActionButton>
      )}
      {canEdit && schedule.trangThai === 'NHAP' && (
        <ActionButton variant="nguy-hiem" action={() => api.delete(`/tien-do/${schedule.id}`)} onDone={onDeleted} confirm={`Xóa bản tiến độ nháp "${schedule.ten}" cùng mọi công việc của nó? Không khôi phục được.`}>
          Xóa bản nháp
        </ActionButton>
      )}
      {locked && <span className="ui-chu-phu">Bản tiến độ đã lưu trữ: chỉ để xem. Người có quyền duyệt đặt lại làm bản đang dùng thì mới sửa được.</span>}
    </div>
  );
}

/** Sửa tên, lý do, căn cứ của baseline còn nháp. Ngày đã chụp không sửa: muốn khác thì xóa nháp và chụp lại. */
export function BaselineEditDialog({ baseline, projectId, onClose, onDone }: { baseline: BaselineView; projectId: string; onClose: () => void; onDone: () => void }) {
  const extensions = useLoad(() => api.get<{ id: string; so: string; tieuDe: string; trangThai: string }[]>(`/du-an/${projectId}/thay-doi?loai=GIA_HAN`).catch(() => []), [projectId]);
  const [form, setForm] = useState({ ten: baseline.ten, lyDo: baseline.lyDo ?? '', thayDoiCanCuId: baseline.thayDoiCanCuId ?? '' });
  const save = useSave(onDone);
  const approved = (extensions.data ?? []).filter((c) => ['CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN', 'DA_VAO_PHU_LUC'].includes(c.trangThai));
  return (
    <Dialog
      open
      title={`Sửa ${baseline.ten}`}
      onClose={onClose}
      footer={<DialogFooter error={save.error} busy={save.busy} onClose={onClose} saveLabel="Lưu baseline" onSave={() => save.run(async () => api.put(`/baseline-tien-do/${baseline.id}`, toBaselineEditPayload(form, baseline.so)))} />}
    >
      <p className="ui-chu-phu">Chụp ngày {formatDate(baseline.ngayChup)}. Ngày kế hoạch đã chụp không sửa được; muốn khác thì xóa baseline nháp này rồi chụp lại.</p>
      <TextInput label="Tên baseline" required value={form.ten} onChange={(e) => setForm({ ...form, ten: e.target.value })} />
      <TextArea label="Lý do" required={baseline.so > 0} value={form.lyDo} onChange={(e) => setForm({ ...form, lyDo: e.target.value })} />
      <SelectInput label="Căn cứ: thay đổi gia hạn đã được chấp thuận" value={form.thayDoiCanCuId} onChange={(e) => setForm({ ...form, thayDoiCanCuId: e.target.value })}>
        <option value="">Không chọn</option>
        {approved.map((c) => (
          <option key={c.id} value={c.id}>
            {c.so} — {c.tieuDe}
          </option>
        ))}
      </SelectInput>
    </Dialog>
  );
}
