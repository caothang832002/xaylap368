// M13-3 (docs/49 mục 6.1; kiểm thử 4): màn hình chấm công của dự án.
// - Điện thoại: lập thẻ theo tổ – ngày – ca, có mặt/vắng một chạm, giờ bằng nút tăng giảm 0,5 giờ, phân bổ giờ cho dòng công việc
//   (hiện giờ còn chưa phân bổ của từng người, đỏ khi lệch), khối lượng tùy chọn; nháp lưu trong máy, mất mạng vẫn lập được và tự gửi
//   khi có mạng (hàng đợi dùng lại cách làm của nhật ký), xung đột giữ cả hai bản.
// - Web: danh sách thẻ có lọc, duyệt nhiều thẻ, chi tiết thẻ có lỗi chặn – cảnh báo – PL-52 của máy chủ, từ chối, đính chính;
//   bảng công tháng theo người và theo dòng công việc, xuất Excel.
// Giao diện KHÔNG tự quyết lỗi, cảnh báo, PL-52, quy đổi công hay quyền: đều do máy chủ (M13-2). Nút chỉ ẩn bớt theo quyền.
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { Minus, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, Badge, canDo, errorText, Status, useLoad, type Me } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, CheckInput, DataTable, DateInput, EmptyState, FormActions, FormSection, Kpi, KpiRow, Notice, PagedDataTable, PageHeader, SelectInput, Skeleton, StatusBadge, Table, Tabs, TextArea, TextInput, type Column } from '../components/ui';
import { cachedGet } from '../diary/cache';
import { loadProjectHeader } from '../external/model';
import { flattenWbs, newSyncKey, todayVietnam, type Shift, type WbsNode } from '../diary/model';
import { shiftCode, shiftName, shiftOptions, useShifts } from '../shifts';
import { startAutoSync } from '../diary/queue';
import { formatDate } from '../format';
import { href } from '../router';
import { boqLineLabel, defaultBoqContract, uniqueBoqLines, type BoqLineOption } from '../stock/model';
import {
  ATTENDANCE_LABELS, contentFromSheet, crewCostNotice, currentMonth, emptyMachineLine, emptyQuantity, MACHINE_STATUS_LABELS, machinesOf, usableMachines, emptyTimesheetContent, groupByCrew, hoursText, isBalanced, newAllocation, SHEET_STATUS_LABELS, SHEET_STATUS_TONE, sheetShiftName, STEP_MINUTES, stepMinutes,
  TIMESHEET_TABS, toggleAttendance, toTimesheetPayload, unallocated, workdayText, workerEntryOf,
  type AllocationRow, type Attendance, type MachineLineRow, type MachineOption, type MonthReport, type SheetDetail, type SheetSummary, type TimesheetContent, type TimesheetTab, type WorkerEntry,
} from '../timesheet/model';
import { timesheetQueue, type TimesheetDraft, type TimesheetDraftStatus, type TimesheetQueue, type TimesheetSyncOutcome } from '../timesheet/queue';
import { goTo } from './CreateForms';
import { allocationDefaultsFromTask, type TaskPrefill } from '../schedule/cost-center-model';
import { TaskPrefillNotice, useTaskPrefill } from '../schedule/task-prefill';
import { UpcomingMovesCard } from './DispatchPage';
import { SiteCheckPanel } from './SiteCheckPanel';
import { GateCodesCard } from './GateCodesCard';
import { useOnline } from './DiaryEditPage';

type MeInfo = Me & { id?: string };
interface CrewOption {
  id: string;
  ma: string;
  ten: string;
  loai: string;
  toTruongId: string | null;
  dangDung: boolean;
}
interface WorkerOption {
  id: string;
  ma: string | null;
  hoTen: string | null;
}
interface ContractOption {
  id: string;
  number: string;
  direction: string;
}

const DRAFT_STATUS: Record<TimesheetDraftStatus, [string, 'nhap' | 'cho' | 'loi']> = {
  TRONG_MAY: ['Đang soạn — đã lưu trong máy', 'nhap'],
  CHO_GUI: ['Chờ gửi lên máy chủ', 'cho'],
  XUNG_DOT: ['Xung đột — cần chọn bản', 'loi'],
  LOI: ['Máy chủ từ chối — cần sửa', 'loi'],
};

/**
 * Đội trưởng chỉ lập thẻ cho tổ mình là tổ trưởng (máy chủ chặn, M13-2). Người có quyền lập qua vai trò khác thì thấy mọi tổ.
 * Chỉ để danh sách gọn; máy chủ vẫn là nơi từ chối.
 */
export function crewsFor(me: MeInfo, crews: readonly CrewOption[], projectId: string): CrewOption[] {
  const active = crews.filter((c) => c.dangDung);
  const otherRole = (me.vaiTro ?? []).some((r) => r.vaiTro !== 'DOI_TRUONG' && r.quyen.includes('CHAM_CONG_LAP') && (r.duAnId === null || r.duAnId === projectId));
  const leader = (me.vaiTro ?? []).some((r) => r.vaiTro === 'DOI_TRUONG');
  return leader && !otherRole ? active.filter((c) => c.toTruongId === me.id) : active;
}

function useMeCached() {
  return useLoad(() => cachedGet<MeInfo>('/toi'), []);
}

function useDrafts(queue: TimesheetQueue, ownerId: string | undefined, projectId: string): TimesheetDraft[] {
  const [version, setVersion] = useState(0);
  useEffect(() => queue.subscribe(() => setVersion((v) => v + 1)), [queue]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (ownerId ? queue.list(ownerId, projectId) : []), [queue, ownerId, projectId, version]);
}

// ---------------------------------------------------------------- Trang của dự án (thẻ)

export function TimesheetProjectPage({ projectId, tab, queue = timesheetQueue }: { projectId: string; tab: TimesheetTab; queue?: TimesheetQueue }) {
  const me = useMeCached();
  const canCreate = me.data ? canDo(me.data, 'CHAM_CONG_LAP', projectId) : false;
  const seesAll = me.data ? canDo(me.data, 'CHAM_CONG_XEM', projectId) || canDo(me.data, 'CHAM_CONG_DUYET', projectId) : false;
  const tabs = TIMESHEET_TABS.filter(([code]) => code === 'the' || code === 'vi-tri' || seesAll);
  const project = useLoad(() => loadProjectHeader(projectId, false).catch(() => null), [projectId]);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: project.data?.code ?? '…', href: href(`du-an/${projectId}`) }, { label: 'Chấm công' }]} />
      <PageHeader title={`Chấm công${project.data ? ` — ${project.data.name}` : ''}`} actions={canCreate ? <ButtonLink href={href(`du-an/${projectId}/cham-cong/lap`)} icon={<Plus aria-hidden="true" />}>Lập thẻ chấm công</ButtonLink> : undefined} />
      {tabs.length > 1 && <Tabs label="Các phần của chấm công" active={tab} items={tabs.map(([code, text]) => ({ id: code, label: text, href: href(`du-an/${projectId}/cham-cong/${code}`) }))} />}
      {tab === 'the' && (
        <>
          <SyncPanel projectId={projectId} ownerId={me.data?.id} queue={queue} />
          {/* M13-8b: tổ, người, máy sắp về – sắp đi trong 14 ngày. */}
          <UpcomingMovesCard projectId={projectId} />
          <SheetList projectId={projectId} canApprove={me.data ? canDo(me.data, 'CHAM_CONG_DUYET', projectId) : false} meId={me.data?.id} />
        </>
      )}
      {tab === 'vi-tri' && <SiteCheckPanel projectId={projectId} me={me.data} />}
      {/* CC-QR-1 (docs/76 mục 1): chỉ huy lập, in, đổi mã QR cổng chấm công. */}
      {tab === 'vi-tri' && me.data && canDo(me.data, 'CHAM_CONG_DUYET', projectId) && <GateCodesCard projectId={projectId} projectName={project.data ? `${project.data.code} — ${project.data.name}` : null} />}
      {tab === 'bang-cong' && seesAll && <MonthTab projectId={projectId} kind="nguoi" />}
      {tab === 'theo-cong-viec' && seesAll && <MonthTab projectId={projectId} kind="cong-viec" />}
    </section>
  );
}

/** Trạng thái đồng bộ và nháp trong máy (như nhật ký): tự gửi khi mở màn hình và khi có mạng trở lại. */
export function SyncPanel({ projectId, ownerId, queue }: { projectId: string; ownerId: string | undefined; queue: TimesheetQueue }) {
  const shifts = useShifts();
  const online = useOnline();
  const drafts = useDrafts(queue, ownerId, projectId);
  const [lastSync, setLastSync] = useState<string | null>(null);
  const report = (outcomes: TimesheetSyncOutcome[]) => {
    const sent = outcomes.filter((o) => o.ketQua === 'DA_GUI').length;
    const waiting = outcomes.filter((o) => o.ketQua === 'CHO_MANG').length;
    const problems = outcomes.length - sent - waiting;
    setLastSync([sent ? `Đã gửi ${sent} thẻ lên máy chủ.` : '', waiting ? `${waiting} thẻ chưa gửi được, sẽ thử lại khi có mạng.` : '', problems ? `${problems} thẻ cần bạn xem lại.` : ''].filter(Boolean).join(' '));
  };
  useEffect(() => {
    if (!ownerId) return undefined;
    return startAutoSync(queue, ownerId, report);
  }, [queue, ownerId]);
  const waiting = drafts.filter((d) => d.trangThai === 'CHO_GUI').length;
  if (drafts.length === 0 && online && !lastSync) return null;
  return (
    <Card title="Thẻ trong máy này" tone={online ? undefined : 'cho'}>
      <div role="status" aria-label="Trạng thái đồng bộ chấm công">
        <p>
          {online ? <Badge code="CO_MANG" tone="ok" /> : <Badge code="MAT_MANG" tone="bad" />}{' '}
          {waiting === 0 ? 'Không có thẻ nào chờ gửi.' : `${waiting} thẻ chờ gửi lên máy chủ${online ? '.' : '; sẽ tự gửi khi có mạng.'}`}
        </p>
        {lastSync && <p className="ui-chu-phu ui-chu-nho">{lastSync}</p>}
        {ownerId && waiting > 0 && (
          <ActionButton variant="phu" action={() => queue.sync(ownerId)} onDone={(o) => report(o as TimesheetSyncOutcome[])}>
            Gửi ngay
          </ActionButton>
        )}
      </div>
      {drafts.length > 0 && (
        <ul className="ui-ds-the" aria-label="Thẻ chấm công trong máy">
          {drafts.map((d) => (
            <li key={d.khoaDongBo} className={`ui-the ${d.trangThai === 'XUNG_DOT' || d.trangThai === 'LOI' ? 'ui-the-loi' : ''}`}>
              <strong>
                {d.tenToDoi ?? 'Tổ đội'} · {formatDate(d.ngay)} · {shiftName(shifts, d.ca)}
              </strong>{' '}
              <StatusBadge tone={DRAFT_STATUS[d.trangThai][1]}>{DRAFT_STATUS[d.trangThai][0]}</StatusBadge>
              {d.dinhChinhChoId && <span className="ui-chu-phu ui-chu-nho"> · đính chính</span>}
              {d.guiDuyet && d.trangThai === 'CHO_GUI' && <span className="ui-chu-phu ui-chu-nho"> · gửi duyệt luôn khi có mạng</span>}
              <div className="ui-chu-phu ui-chu-nho">
                {d.noiDung.congNhan.length} công nhân · {d.noiDung.phanBo.length} dòng phân bổ{machinesOf(d.noiDung).length ? ` · ${machinesOf(d.noiDung).length} dòng máy` : ''}
              </div>
              {d.trangThai === 'LOI' && d.loi && <p className="ui-chu-loi">{d.loi}</p>}
              {d.trangThai === 'XUNG_DOT' && d.theTrungId ? (
                <div>
                  <p>
                    Tổ này đã có thẻ trên máy chủ cho ngày và ca này. Phần mềm giữ cả hai bản, bạn chọn bản cần giữ:{' '}
                    <a href={href(`du-an/${projectId}/cham-cong/lap/${d.khoaDongBo}`)}>xem bản trong máy</a> · <a href={href(`cham-cong/${d.theTrungId}`)}>xem bản trên máy chủ</a>
                  </p>
                  <div className="ui-thanh">
                    <ActionButton
                      confirm="Ghi nội dung bản trong máy vào thẻ trên máy chủ? (Chỉ được khi thẻ đó là nháp của bạn.)"
                      action={async () => {
                        queue.keepLocal(d.khoaDongBo);
                        return ownerId ? queue.sync(ownerId) : [];
                      }}
                      onDone={(o) => report(o as TimesheetSyncOutcome[])}
                    >
                      Giữ bản trong máy
                    </ActionButton>
                    <ActionButton variant="phu" confirm="Bỏ bản trong máy, giữ bản trên máy chủ?" action={async () => queue.keepServer(d.khoaDongBo)}>
                      Giữ bản trên máy chủ
                    </ActionButton>
                  </div>
                </div>
              ) : (
                <div className="ui-thanh">
                  <a href={href(`du-an/${projectId}/cham-cong/lap/${d.khoaDongBo}`)}>Mở để sửa</a>
                  {d.theId === null && (
                    <ActionButton variant="phu" confirm="Xóa thẻ này khỏi máy?" action={async () => queue.remove(d.khoaDongBo)}>
                      Xóa khỏi máy
                    </ActionButton>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Danh sách thẻ trên máy chủ: lọc theo ngày, tổ, trạng thái; người duyệt chọn nhiều thẻ chờ duyệt để duyệt một lần. */
export function SheetList({ projectId, canApprove, meId }: { projectId: string; canApprove: boolean; meId: string | undefined }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [crew, setCrew] = useState('');
  const [status, setStatus] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [result, setResult] = useState<{ soDaDuyet: number; ketQua: { id: string; daDuyet: boolean; loi: string | null }[] } | null>(null);
  const query = new URLSearchParams(Object.entries({ tuNgay: from, denNgay: to, toDoiId: crew, trangThai: status }).filter(([, v]) => v)).toString();
  const sheets = useLoad(() => api.get<SheetSummary[]>(`/du-an/${projectId}/cham-cong${query ? `?${query}` : ''}`), [projectId, query]);
  const crews = useLoad(() => cachedGet<CrewOption[]>('/to-doi').catch(() => [] as CrewOption[]), []);
  // Người lập không tự duyệt (IAM-02): thẻ của chính mình không có ô chọn.
  const selectable = (s: SheetSummary) => canApprove && s.trangThai === 'CHO_DUYET' && s.nguoiLapId !== meId;
  const columns: Column<SheetSummary>[] = [
    ...(canApprove
      ? [{ key: 'chon', header: 'Chọn', render: (s: SheetSummary) => (selectable(s) ? <CheckInput aria-label={`Chọn thẻ ${s.tenToDoi ?? ''} ngày ${formatDate(s.ngay)}`} checked={picked.includes(s.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id)))} /> : null) } as Column<SheetSummary>]
      : []),
    { key: 'ngay', header: 'Ngày', render: (s) => <a href={href(`cham-cong/${s.id}`)}>{formatDate(s.ngay)}</a> },
    { key: 'ca', header: 'Ca', render: (s) => sheetShiftName(s) },
    { key: 'to', header: 'Tổ đội', render: (s) => s.tenToDoi ?? '—' },
    { key: 'tt', header: 'Trạng thái', render: (s) => (
      <>
        <StatusBadge tone={SHEET_STATUS_TONE[s.trangThai] ?? 'nhap'}>{SHEET_STATUS_LABELS[s.trangThai] ?? s.trangThai}</StatusBadge>
        {s.laDinhChinh && <span className="ui-chu-phu ui-chu-nho"> đính chính</span>}
        {!s.conHieuLuc && <span className="ui-chu-phu ui-chu-nho"> hết hiệu lực</span>}
      </>
    ) },
    { key: 'cn', header: 'Công nhân', numeric: true, render: (s) => s.soCongNhan },
    { key: 'gio', header: 'Giờ thường', numeric: true, render: (s) => hoursText(s.tongPhutThuong) },
    { key: 'lt', header: 'Giờ làm thêm', numeric: true, render: (s) => hoursText(s.tongPhutLamThem) },
    { key: 'nl', header: 'Người lập', render: (s) => s.nguoiLap ?? '—' },
  ];
  return (
    <>
      <div className="ui-thanh ui-thanh-khung" role="group" aria-label="Lọc thẻ chấm công">
        <DateInput label="Từ ngày" value={from} onChange={(e) => setFrom(e.target.value)} />
        <DateInput label="Đến ngày" value={to} onChange={(e) => setTo(e.target.value)} />
        <SelectInput label="Tổ đội" value={crew} onChange={(e) => setCrew(e.target.value)}>
          <option value="">Tất cả tổ</option>
          {(crews.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.ma} – {c.ten}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Trạng thái" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Tất cả</option>
          {Object.entries(SHEET_STATUS_LABELS).map(([code, text]) => (
            <option key={code} value={code}>
              {text}
            </option>
          ))}
        </SelectInput>
      </div>
      {canApprove && (
        <div className="ui-thanh">
          <ActionButton
            action={() => (picked.length ? api.post<NonNullable<typeof result>>(`/du-an/${projectId}/cham-cong/duyet-nhieu`, { ids: picked }) : Promise.reject(new Error('Chưa chọn thẻ nào để duyệt.')))}
            onDone={(r) => {
              setResult(r as NonNullable<typeof result>);
              setPicked([]);
              sheets.reload();
            }}
          >
            Duyệt các thẻ đã chọn{picked.length ? ` (${picked.length})` : ''}
          </ActionButton>
        </div>
      )}
      {result && (
        <Notice tone={result.ketQua.every((r) => r.daDuyet) ? 'dat' : 'cho'} title={`Đã duyệt ${result.soDaDuyet}/${result.ketQua.length} thẻ`} onClose={() => setResult(null)}>
          {result.ketQua.some((r) => !r.daDuyet) && (
            <ul className="ui-ds-gon">
              {result.ketQua.filter((r) => !r.daDuyet).map((r) => {
                const s = sheets.data?.find((x) => x.id === r.id);
                return (
                  <li key={r.id}>
                    {s ? `${s.tenToDoi ?? 'Tổ'} ngày ${formatDate(s.ngay)}` : 'Thẻ'}: {r.loi}
                  </li>
                );
              })}
            </ul>
          )}
        </Notice>
      )}
      <Status state={sheets}>
        {(rows) => (rows.length === 0 ? <EmptyState title="Chưa có thẻ chấm công nào" hint="Thẻ lập trên điện thoại sẽ hiện ở đây sau khi gửi lên máy chủ." /> : <PagedDataTable caption="Danh sách thẻ chấm công" columns={columns} rows={rows} rowKey={(s) => s.id} resetKey={query} />)}
      </Status>
    </>
  );
}

// ---------------------------------------------------------------- Bảng công tháng

export function MonthTab({ projectId, kind }: { projectId: string; kind: 'nguoi' | 'cong-viec' }) {
  const [month, setMonth] = useState(currentMonth());
  const report = useLoad(() => api.get<MonthReport>(`/du-an/${projectId}/cham-cong/bang-cong?thang=${month}`), [projectId, month]);
  return (
    <>
      <div className="ui-thanh ui-thanh-khung">
        <TextInput label="Tháng" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        <ActionButton variant="phu" action={() => downloadFile(`/du-an/${projectId}/cham-cong/bang-cong/xuat-excel?thang=${month}&kieu=${kind}`, `bang-cong-${month}${kind === 'cong-viec' ? '-theo-cong-viec' : ''}.xlsx`)}>
          Xuất Excel
        </ActionButton>
      </div>
      <Status state={report}>
        {(r) => (
          <>
            <KpiRow>
              <Kpi label="Thẻ đã duyệt" value={r.soThe} />
              <Kpi label="Tổng công" value={workdayText(r.tong.cong) || '0'} />
              <Kpi label="Giờ làm thêm" value={hoursText(r.tong.phutLamThem)} note={`${workdayText(r.tong.congLamThem) || '0'} công`} />
              <Kpi label="Vượt giờ làm thêm (PL-52)" value={r.gioLamThem.coNguong ? r.gioLamThem.soNguoiVuot : 'chưa có ngưỡng'} tone={r.gioLamThem.soNguoiVuot ? 'cho' : undefined} />
            </KpiRow>
            {!r.gioLamThem.coNguong && <p className="ui-chu-phu ui-chu-nho">{r.gioLamThem.thongBao}</p>}
            <p className="ui-chu-phu ui-chu-nho">Chỉ tính thẻ đã duyệt còn hiệu lực. Bảng không có đơn giá, tiền công.</p>
            {kind === 'nguoi' ? <MonthByWorker report={r} /> : <MonthByLine report={r} />}
          </>
        )}
      </Status>
    </>
  );
}

function MonthByWorker({ report }: { report: MonthReport }) {
  if (report.congNhan.length === 0) return <EmptyState title="Tháng này chưa có thẻ chấm công đã duyệt" />;
  return (
    <Table className="ui-bang-cong" aria-label={`Bảng công tháng ${report.thang} theo người`}>
        <thead>
          <tr>
            <th scope="col">Công nhân</th>
            {report.ngay.map((d) => (
              <th key={d} scope="col" className="ui-bang-cong-ngay">
                {d.slice(8, 10)}
              </th>
            ))}
            <th scope="col">Tổng công</th>
            <th scope="col">Giờ làm thêm</th>
          </tr>
        </thead>
        {groupByCrew(report.congNhan).map((g) => (
          <tbody key={g.toDoiId}>
            <tr>
              <th scope="rowgroup" colSpan={report.ngay.length + 3} className="ui-bang-cong-to">
                {g.tenToDoi}
              </th>
            </tr>
            {g.rows.map((w) => (
              <tr key={`${g.toDoiId}:${w.congNhanId}`} className={w.vuotPL52.length ? 'ui-dong-cho' : undefined}>
                <th scope="row">
                  {w.hoTen ?? w.ma}
                  {w.vuotPL52.length > 0 && (
                    <div className="ui-chu-nho" role="note">
                      <StatusBadge tone="cho">PL-52</StatusBadge> {w.vuotPL52.join('; ')} (chỉ cảnh báo)
                    </div>
                  )}
                </th>
                {report.ngay.map((d) => (
                  <td key={d} className="ui-bang-cong-ngay">
                    {workdayText(w.theoNgay[d])}
                  </td>
                ))}
                <td className="num">{workdayText(w.tongCong) || '0'}</td>
                <td className="num">{hoursText(w.tongPhutLamThem)}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </Table>
  );
}

function MonthByLine({ report }: { report: MonthReport }) {
  const columns: Column<MonthReport['theoDongCongViec'][number]>[] = [
    { key: 'hm', header: 'Hạng mục', render: (l) => l.hangMuc ?? '—' },
    { key: 'boq', header: 'Dòng BOQ', render: (l) => l.dongBoq ?? '—' },
    { key: 'cv', header: 'Công việc tiến độ', render: (l) => l.congViecTienDo ?? '—' },
    { key: 'mt', header: 'Mô tả', render: (l) => l.moTa ?? '' },
    { key: 'gt', header: 'Giờ thường', numeric: true, render: (l) => hoursText(l.phutThuong) },
    { key: 'lt', header: 'Giờ làm thêm', numeric: true, render: (l) => hoursText(l.phutLamThem) },
    { key: 'c', header: 'Công', numeric: true, render: (l) => workdayText(l.cong) || '0' },
  ];
  return (
    <>
      <DataTable caption={`Giờ công tháng ${report.thang} theo dòng công việc`} columns={columns} rows={report.theoDongCongViec} rowKey={(l) => [l.hangMucId, l.dongBoqKey, l.congViecTienDoId, l.moTa].join('|')} empty={{ title: "Tháng này chưa có giờ công đã duyệt nào được phân bổ." }} />
      <p className="ui-chu-phu ui-chu-nho">{report.gioMay}</p>
    </>
  );
}

// ---------------------------------------------------------------- Lập, sửa thẻ (điện thoại)

function newDraft(projectId: string, syncKey: string, ownerId: string): TimesheetDraft {
  return {
    khoaDongBo: syncKey, nguoiLapId: ownerId, duAnId: projectId, ngay: todayVietnam(), ca: 'CA_NGAY', toDoiId: '', tenToDoi: null, noiDung: emptyTimesheetContent(), trangThai: 'TRONG_MAY', guiDuyet: false, theId: null, daGhiNoiDung: false,
    dinhChinhChoId: null, lyDoDinhChinh: '', theTrungId: null, loi: null, capNhatLuc: new Date().toISOString(),
  };
}

export function TimesheetEditPage({ projectId, syncKey, queue = timesheetQueue }: { projectId: string; syncKey: string | null; queue?: TimesheetQueue }) {
  const me = useMeCached();
  const key = useMemo(() => syncKey ?? newSyncKey(), [syncKey]);
  // M12-9b: "Lập nhanh" thẻ chấm công từ công việc tiến độ — chỉ khi lập thẻ mới (đường dẫn chưa có khóa nháp).
  const taskPrefill = useTaskPrefill('THE_CHAM_CONG', projectId, syncKey === null);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Chấm công', href: href(`du-an/${projectId}/cham-cong`) }, { label: 'Lập thẻ chấm công' }]} />
      <PageHeader title="Thẻ chấm công" />
      <TaskPrefillNotice prefill={taskPrefill} what="Dòng phân bổ, máy, khối lượng thêm mới được chọn sẵn hạng mục, dòng BOQ và công việc; bạn vẫn sửa hoặc bỏ được." />
      <Status state={me}>{(user) => <SheetForm key={key} initial={() => queue.get(key) ?? newDraft(projectId, key, user.id ?? '')} owner={user} queue={queue} taskPrefill={taskPrefill} />}</Status>
    </section>
  );
}

/** Đính chính thẻ đã duyệt: chép nội dung thẻ về máy thành nháp mới (khóa đồng bộ mới), ghi lý do; gửi lên là thẻ mới chờ duyệt. */
export function TimesheetCorrectionPage({ id, queue = timesheetQueue }: { id: string; queue?: TimesheetQueue }) {
  const me = useMeCached();
  const sheet = useLoad(() => api.get<SheetDetail>(`/cham-cong/${id}`), [id]);
  const key = useMemo(() => newSyncKey(), []);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Thẻ chấm công', href: href(`cham-cong/${id}`) }, { label: 'Đính chính' }]} />
      <PageHeader title="Đính chính thẻ chấm công" />
      <Status state={sheet}>
        {(s) =>
          s.trangThai !== 'DA_DUYET' || !s.conHieuLuc ? (
            <Notice tone="cho">Chỉ đính chính thẻ đã duyệt còn hiệu lực. Thẻ chưa duyệt thì sửa trực tiếp.</Notice>
          ) : !me.data ? (
            <Skeleton />
          ) : (
            <SheetForm
              initial={() => ({ ...newDraft(s.duAnId, key, me.data!.id ?? ''), ngay: s.ngay, ca: s.maCa ?? s.ca, toDoiId: s.toDoiId, tenToDoi: s.tenToDoi, noiDung: contentFromSheet(s), dinhChinhChoId: s.id, guiDuyet: true })}
              owner={me.data}
              queue={queue}
            />
          )
        }
      </Status>
    </section>
  );
}

function SheetForm({ initial, owner, queue, taskPrefill = null }: { initial: () => TimesheetDraft; owner: MeInfo; queue: TimesheetQueue; taskPrefill?: TaskPrefill | null }) {
  const shifts = useShifts();
  const [draft, setDraft] = useState<TimesheetDraft>(() => {
    const d = initial();
    return d.nguoiLapId === owner.id ? d : { ...d, nguoiLapId: owner.id ?? '' };
  });
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(() => (draft.trangThai === 'LOI' && draft.loi ? { tone: 'error', text: draft.loi } : null));
  const [busy, setBusy] = useState(false);
  const online = useOnline();
  const projectId = draft.duAnId;
  const locked = draft.theId !== null || draft.dinhChinhChoId !== null; // ngày, ca, tổ giữ nguyên khi thẻ đã có trên máy chủ
  const correction = draft.dinhChinhChoId !== null;

  const crews = useLoad(() => cachedGet<CrewOption[]>('/to-doi'), []);
  const config = useLoad(() => cachedGet<{ phutMotCong: number; lyDoMayCho?: string[] }>('/cau-hinh-cham-cong').catch(() => ({ phutMotCong: 480, lyDoMayCho: [] as string[] })), []);
  const perDay = config.data?.phutMotCong ?? 480;
  // M13-4b: danh mục máy (giữ một bản trong máy để chọn khi mất mạng); không có quyền xem máy thì danh sách trống, không chặn thẻ.
  const machines = useLoad(() => cachedGet<MachineOption[]>('/may').catch(() => [] as MachineOption[]), []);
  const machineOptions = usableMachines(machines.data ?? []);
  const idleReasons = config.data?.lyDoMayCho ?? [];
  const workers = useLoad(() => (draft.toDoiId ? cachedGet<WorkerOption[]>(`/cong-nhan?toDoiId=${draft.toDoiId}`) : Promise.resolve([] as WorkerOption[])), [draft.toDoiId]);
  const wbs = useLoad(() => cachedGet<WbsNode[]>(`/du-an/${projectId}/hang-muc`).catch(() => [] as WbsNode[]), [projectId]);
  const contracts = useLoad(() => cachedGet<ContractOption[]>(`/du-an/${projectId}/hop-dong`).catch(() => [] as ContractOption[]), [projectId]);
  const contractList = contracts.data ?? [];
  // M12-9b: hợp đồng của dòng BOQ công việc (nếu có trong dự án) để ô dòng BOQ hiện đúng dòng đã chọn sẵn.
  const contractId = (taskPrefill?.hopDongId && contractList.some((c) => c.id === taskPrefill.hopDongId) ? taskPrefill.hopDongId : defaultBoqContract(contractList)?.id) ?? '';
  const taskDefaults = taskPrefill ? allocationDefaultsFromTask(taskPrefill) : null;
  const boq = useLoad(() => (contractId ? cachedGet<{ dong: BoqLineOption[] }>(`/hop-dong/${contractId}/boq?ngay=${draft.ngay}`).catch(() => ({ dong: [] as BoqLineOption[] })) : Promise.resolve({ dong: [] as BoqLineOption[] })), [contractId, draft.ngay]);
  const wbsOptions = flattenWbs(wbs.data ?? []);
  const boqOptions = uniqueBoqLines(boq.data?.dong ?? []);
  const crewOptions = crewsFor(owner, crews.data ?? [], projectId);

  /** Mọi thay đổi lưu ngay vào máy; không tự gửi cho tới khi bấm lưu. */
  const update = (change: Partial<TimesheetDraft>) => {
    const next: TimesheetDraft = { ...draft, ...change, trangThai: 'TRONG_MAY', guiDuyet: correction, daGhiNoiDung: false, loi: null };
    setDraft(next);
    queue.save(next);
  };
  const setContent = (change: Partial<TimesheetContent>) => update({ noiDung: { ...draft.noiDung, ...change } });
  const setWorker = (id: string, change: Partial<WorkerEntry>) => setContent({ congNhan: draft.noiDung.congNhan.map((w) => (w.congNhanId === id ? { ...w, ...change } : w)) });
  const setRow = (i: number, change: Partial<AllocationRow>) => setContent({ phanBo: draft.noiDung.phanBo.map((r, j) => (j === i ? { ...r, ...change } : r)) });
  const machineRows = machinesOf(draft.noiDung);
  const setMachine = (i: number, change: Partial<MachineLineRow>) => setContent({ may: machineRows.map((r, j) => (j === i ? { ...r, ...change } : r)) });

  // Chọn tổ (thẻ mới, chưa có công nhân): điền sẵn công nhân đang làm của tổ, mặc định có mặt và đủ một công.
  useEffect(() => {
    if (locked || !workers.data || draft.noiDung.congNhan.length > 0 || !draft.toDoiId) return;
    if (!workers.data.length) return;
    const congNhan = workers.data.map((w) => workerEntryOf(w, perDay));
    // M12-9b: mở từ công việc tiến độ thì có sẵn một dòng phân bổ cả tổ cho công việc đó (chưa có dòng nào mới thêm).
    const phanBo = taskDefaults && draft.noiDung.phanBo.length === 0 ? [{ ...newAllocation({ ...draft.noiDung, congNhan }), ...taskDefaults }] : draft.noiDung.phanBo;
    setContent({ congNhan, phanBo });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workers.data]);

  const balance = unallocated(draft.noiDung);
  const save = async (submit: boolean) => {
    setMessage(null);
    if (!draft.toDoiId) return setMessage({ tone: 'error', text: 'Hãy chọn tổ đội.' });
    if (correction && !draft.lyDoDinhChinh.trim()) return setMessage({ tone: 'error', text: 'Phải ghi lý do đính chính.' });
    try {
      toTimesheetPayload(draft.noiDung);
    } catch (e) {
      return setMessage({ tone: 'error', text: errorText(e) });
    }
    setBusy(true);
    const next: TimesheetDraft = { ...draft, trangThai: 'CHO_GUI', guiDuyet: correction || submit, loi: null };
    setDraft(next);
    queue.save(next);
    try {
      const outcome = (await queue.sync(owner.id ?? '')).find((o) => o.khoaDongBo === draft.khoaDongBo);
      const after = queue.get(draft.khoaDongBo);
      if (after) setDraft(after);
      if (!outcome || outcome.ketQua === 'CHO_MANG') setMessage({ tone: 'ok', text: `Đã lưu trong máy. Chưa gửi được lên máy chủ; phần mềm sẽ tự gửi${next.guiDuyet ? ' và gửi duyệt' : ''} khi có mạng.` });
      else if (outcome.ketQua === 'DA_GUI') goTo(`cham-cong/${outcome.theId}`);
      else if (outcome.ketQua === 'XUNG_DOT') setMessage({ tone: 'error', text: 'Tổ này đã có thẻ trên máy chủ cho ngày và ca này. Phần mềm giữ cả hai bản; hãy vào danh sách chấm công để chọn bản cần giữ.' });
      else setMessage({ tone: 'error', text: outcome.thongBao });
    } finally {
      setBusy(false);
    }
  };

  const syncText = draft.trangThai === 'CHO_GUI' ? 'Đang chờ gửi lên máy chủ' : draft.trangThai === 'XUNG_DOT' ? 'Xung đột với thẻ trên máy chủ' : draft.trangThai === 'LOI' ? 'Máy chủ từ chối, cần sửa' : 'Đã lưu trong máy';
  return (
    <form
      className="ui-bieu-mau"
      onSubmit={(e) => {
        e.preventDefault();
        void save(true);
      }}
    >
      <p role="status" className="ui-chu-phu ui-chu-nho">
        {online ? <Badge code="CO_MANG" tone="ok" /> : <Badge code="MAT_MANG" tone="bad" />} {syncText}.
        {!online && ' Đang mất mạng. Thẻ lưu trong máy, có mạng phần mềm tự gửi.'}
      </p>
      {message && (
        <Notice tone={message.tone === 'ok' ? 'dat' : 'loi'} onClose={() => setMessage(null)}>
          {message.text}
        </Notice>
      )}
      <FormSection title="Ngày, ca, tổ">
        <div className="ui-luoi-o">
          <DateInput label="Ngày" value={draft.ngay} max={todayVietnam()} disabled={locked} onChange={(e) => update({ ngay: e.target.value })} required />
          <SelectInput label="Ca" value={shiftCode(shifts, draft.ca)} disabled={locked} onChange={(e) => update({ ca: e.target.value as Shift })}>
            {shiftOptions(shifts, draft.ca).map(([code, text]) => (
              <option key={code} value={code}>
                {text}
              </option>
            ))}
          </SelectInput>
          <SelectInput
            label="Tổ đội"
            value={draft.toDoiId}
            disabled={locked}
            required
            hint={crews.error ? crews.error : !crews.loading && crewOptions.length === 0 ? 'Bạn chưa phụ trách tổ nào, hoặc chưa có tổ đội trong danh mục.' : undefined}
            onChange={(e) => {
              const c = crewOptions.find((x) => x.id === e.target.value);
              update({ toDoiId: e.target.value, tenToDoi: c ? `${c.ma} – ${c.ten}` : null, noiDung: { ...draft.noiDung, congNhan: [], phanBo: [] } });
            }}
          >
            <option value="">— Chọn tổ —</option>
            {crewOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.ma} – {c.ten}
              </option>
            ))}
          </SelectInput>
        </div>
        {correction && <TextArea label="Lý do đính chính" hint="Bắt buộc." value={draft.lyDoDinhChinh} onChange={(e) => update({ lyDoDinhChinh: e.target.value })} />}
      </FormSection>

      <FormSection title={`Công nhân (${draft.noiDung.congNhan.filter((w) => w.coMat === 'CO_MAT').length}/${draft.noiDung.congNhan.length} có mặt)`}>
        {draft.toDoiId && workers.loading && draft.noiDung.congNhan.length === 0 && <Skeleton lines={2} />}
        {draft.toDoiId && workers.error && draft.noiDung.congNhan.length === 0 && <Notice tone="loi">{workers.error}</Notice>}
        <ul className="ui-ds-the ui-cham-cong-ds" aria-label="Công nhân của thẻ">
          {draft.noiDung.congNhan.map((w) => (
            <li key={w.congNhanId} className="ui-the" role="group" aria-label={w.hoTen ?? w.ma ?? 'Công nhân'}>
              <div className="ui-cham-cong-dau">
                <strong>{w.hoTen ?? w.ma}</strong>
                <Button variant={w.coMat === 'CO_MAT' ? 'chinh' : 'phu'} small aria-pressed={w.coMat === 'CO_MAT'} onClick={() => setWorker(w.congNhanId, toggleAttendance(w, perDay))}>
                  {w.coMat === 'CO_MAT' ? 'Có mặt' : 'Vắng'}
                </Button>
              </div>
              {w.coMat === 'CO_MAT' ? (
                <div className="ui-cham-cong-gio">
                  <HourStepper label="Giờ thường" value={w.phutThuong} onChange={(v) => setWorker(w.congNhanId, { phutThuong: v })} />
                  <HourStepper label="Giờ làm thêm" value={w.phutLamThem} onChange={(v) => setWorker(w.congNhanId, { phutLamThem: v })} />
                </div>
              ) : (
                <SelectInput label="Lý do vắng" value={w.coMat} onChange={(e) => setWorker(w.congNhanId, { coMat: e.target.value as Attendance })}>
                  {(Object.keys(ATTENDANCE_LABELS) as Attendance[])
                    .filter((a) => a !== 'CO_MAT')
                    .map((a) => (
                      <option key={a} value={a}>
                        {ATTENDANCE_LABELS[a]}
                      </option>
                    ))}
                </SelectInput>
              )}
            </li>
          ))}
        </ul>
      </FormSection>

      <FormSection title="Phân bổ công việc">
        <p className="ui-chu-phu ui-chu-nho">Giờ của mỗi người phải phân bổ hết cho các dòng công việc (máy chủ kiểm khi gửi duyệt).</p>
        {draft.noiDung.phanBo.map((r, i) => (
          <fieldset key={i} className="ui-nhom-o ui-nhom-o-dong" aria-label={`Phân bổ ${i + 1}`}>
            <legend>Dòng {i + 1}</legend>
            <div className="ui-luoi-o">
              <SelectInput label="Hạng mục" value={r.hangMucId} onChange={(e) => setRow(i, { hangMucId: e.target.value })}>
                <option value="">— Không chọn —</option>
                {wbsOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </SelectInput>
              <SelectInput label="Dòng BOQ" value={r.dongBoqKey} onChange={(e) => setRow(i, { dongBoqKey: e.target.value })}>
                <option value="">— Không chọn —</option>
                {boqOptions.map((l) => (
                  <option key={l.lineKey} value={l.lineKey}>
                    {boqLineLabel(l)}
                  </option>
                ))}
              </SelectInput>
              <TextInput label="Mô tả" value={r.moTa} onChange={(e) => setRow(i, { moTa: e.target.value })} />
            </div>
            {r.congViecTienDoId && (
              <p className="ui-chu-phu ui-chu-nho">
                Gắn công việc tiến độ{taskPrefill && r.congViecTienDoId === taskPrefill.congViecTienDoId && taskPrefill.tenCongViec ? `: ${taskPrefill.tenCongViec}` : ''}.{' '}
                <Button variant="chu" small onClick={() => setRow(i, { congViecTienDoId: '' })}>
                  Bỏ gắn công việc dòng {i + 1}
                </Button>
              </p>
            )}
            <div className="ui-cham-cong-gio">
              <HourStepper label="Giờ thường mỗi người" value={r.phutThuong} onChange={(v) => setRow(i, { phutThuong: v })} />
              <HourStepper label="Giờ làm thêm mỗi người" value={r.phutLamThem} onChange={(v) => setRow(i, { phutLamThem: v })} />
            </div>
            <div className="ui-thanh" role="group" aria-label={`Người của dòng ${i + 1}`}>
              {draft.noiDung.congNhan
                .filter((w) => w.coMat === 'CO_MAT')
                .map((w) => (
                  <CheckInput key={w.congNhanId} checked={r.congNhanIds.includes(w.congNhanId)} onChange={(e) => setRow(i, { congNhanIds: e.target.checked ? [...r.congNhanIds, w.congNhanId] : r.congNhanIds.filter((x) => x !== w.congNhanId) })}>
                    {w.hoTen ?? w.ma}
                  </CheckInput>
                ))}
            </div>
            <Button variant="chu" small onClick={() => setContent({ phanBo: draft.noiDung.phanBo.filter((_, j) => j !== i) })}>
              Bỏ dòng {i + 1}
            </Button>
          </fieldset>
        ))}
        <Button variant="phu" icon={<Plus aria-hidden="true" />} onClick={() => setContent({ phanBo: [...draft.noiDung.phanBo, { ...newAllocation(draft.noiDung), ...(taskDefaults ?? {}) }] })} disabled={draft.noiDung.congNhan.length === 0}>
          Thêm dòng phân bổ
        </Button>
        {balance.length > 0 && (
          <ul className="ui-ds-gon" aria-label="Giờ chưa phân bổ">
            {balance.map((u) => (
              <li key={u.congNhanId} className={isBalanced(u) ? 'ui-chu-dat' : 'ui-chu-loi'}>
                {u.hoTen}: {isBalanced(u) ? 'đã phân bổ đủ' : `còn ${hoursText(u.phutThuong)} giờ thường, ${hoursText(u.phutLamThem)} giờ làm thêm chưa phân bổ`}
              </li>
            ))}
          </ul>
        )}
      </FormSection>

      <FormSection title="Máy">
        <p className="ui-chu-phu ui-chu-nho">Máy chạy cho tổ trong ca: giờ chạy, giờ chờ (có lý do), số đồng hồ nếu máy có đồng hồ. Cảnh báo máy hỏng, hết kiểm định, người vận hành thiếu chứng chỉ do máy chủ kiểm khi lưu.</p>
        {machineRows.map((m, i) => {
          const picked = machineOptions.find((x) => x.id === m.mayId) ?? (machines.data ?? []).find((x) => x.id === m.mayId);
          return (
            <fieldset key={i} className="ui-nhom-o ui-nhom-o-dong" aria-label={`Máy ${i + 1}`}>
              <legend>Máy {i + 1}</legend>
              <div className="ui-luoi-o">
                <SelectInput
                  label="Máy"
                  value={m.mayId}
                  hint={
                    picked
                      ? [picked.trangThai === 'HONG' || picked.trangThai === 'DANG_SUA' ? `Máy đang ${MACHINE_STATUS_LABELS[picked.trangThai].toLowerCase()}.` : '', picked.dieuKienSuDung && !picked.dieuKienSuDung.duDieuKienSuDung ? `${picked.dieuKienSuDung.nhan} (PL-11).` : ''].filter(Boolean).join(' ') || undefined
                      : machines.loading
                        ? undefined
                        : machineOptions.length === 0
                          ? 'Chưa có máy trong danh mục, hoặc bạn chưa được xem danh mục máy.'
                          : undefined
                  }
                  onChange={(e) => setMachine(i, { mayId: e.target.value, ...(machineOptions.find((x) => x.id === e.target.value)?.cachDo === 'CA' ? { dongHoDau: '', dongHoCuoi: '' } : {}) })}
                >
                  <option value="">— Chọn máy —</option>
                  {machineOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.ma} – {o.ten}
                    </option>
                  ))}
                </SelectInput>
                <SelectInput label="Người vận hành" value={m.nguoiVanHanhId} onChange={(e) => setMachine(i, { nguoiVanHanhId: e.target.value })}>
                  <option value="">— Không ghi —</option>
                  {draft.noiDung.congNhan
                    .filter((w) => w.coMat === 'CO_MAT')
                    .map((w) => (
                      <option key={w.congNhanId} value={w.congNhanId}>
                        {w.hoTen ?? w.ma}
                      </option>
                    ))}
                </SelectInput>
                <SelectInput label="Hạng mục" value={m.hangMucId} onChange={(e) => setMachine(i, { hangMucId: e.target.value })}>
                  <option value="">— Không chọn —</option>
                  {wbsOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </SelectInput>
                <SelectInput label="Dòng BOQ" value={m.dongBoqKey} onChange={(e) => setMachine(i, { dongBoqKey: e.target.value })}>
                  <option value="">— Không chọn —</option>
                  {boqOptions.map((l) => (
                    <option key={l.lineKey} value={l.lineKey}>
                      {boqLineLabel(l)}
                    </option>
                  ))}
                </SelectInput>
              </div>
              <div className="ui-cham-cong-gio">
                <HourStepper label="Giờ chạy" value={m.phutChay} onChange={(v) => setMachine(i, { phutChay: v })} />
                <HourStepper label="Giờ chờ" value={m.phutCho} onChange={(v) => setMachine(i, { phutCho: v, ...(v === 0 ? { lyDoCho: '' } : {}) })} />
              </div>
              <div className="ui-luoi-o">
                {m.phutCho > 0 && (
                  <SelectInput label="Lý do chờ" value={m.lyDoCho} onChange={(e) => setMachine(i, { lyDoCho: e.target.value })}>
                    <option value="">— Chọn lý do —</option>
                    {[...new Set([...idleReasons, ...(m.lyDoCho ? [m.lyDoCho] : [])])].map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </SelectInput>
                )}
                {picked?.cachDo !== 'CA' && (
                  <>
                    <TextInput label={picked?.cachDo === 'KM' ? 'Đồng hồ km đầu ca' : 'Đồng hồ đầu ca'} inputMode="decimal" value={m.dongHoDau} onChange={(e) => setMachine(i, { dongHoDau: e.target.value })} />
                    <TextInput label={picked?.cachDo === 'KM' ? 'Đồng hồ km cuối ca' : 'Đồng hồ cuối ca'} inputMode="decimal" value={m.dongHoCuoi} onChange={(e) => setMachine(i, { dongHoCuoi: e.target.value })} />
                  </>
                )}
              </div>
              <Button variant="chu" small onClick={() => setContent({ may: machineRows.filter((_, j) => j !== i) })}>
                Bỏ máy {i + 1}
              </Button>
            </fieldset>
          );
        })}
        <Button variant="phu" icon={<Plus aria-hidden="true" />} onClick={() => setContent({ may: [...machineRows, { ...emptyMachineLine(), ...(taskDefaults ?? {}) }] })}>
          Thêm máy
        </Button>
      </FormSection>

      <FormSection title="Khối lượng (không bắt buộc)">
        {draft.noiDung.khoiLuong.map((q, i) => (
          <fieldset key={i} className="ui-nhom-o ui-nhom-o-dong" aria-label={`Khối lượng ${i + 1}`}>
            <legend>Khối lượng {i + 1}</legend>
            <div className="ui-luoi-o">
              <SelectInput label="Hạng mục" value={q.hangMucId} onChange={(e) => setContent({ khoiLuong: draft.noiDung.khoiLuong.map((x, j) => (j === i ? { ...x, hangMucId: e.target.value } : x)) })}>
                <option value="">— Không chọn —</option>
                {wbsOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </SelectInput>
              <SelectInput
                label="Dòng BOQ"
                value={q.dongBoqKey}
                onChange={(e) => {
                  const line = boqOptions.find((l) => l.lineKey === e.target.value);
                  setContent({ khoiLuong: draft.noiDung.khoiLuong.map((x, j) => (j === i ? { ...x, dongBoqKey: e.target.value, donVi: x.donVi || line?.unit || '' } : x)) });
                }}
              >
                <option value="">— Không chọn —</option>
                {boqOptions.map((l) => (
                  <option key={l.lineKey} value={l.lineKey}>
                    {boqLineLabel(l)}
                  </option>
                ))}
              </SelectInput>
              <TextInput label="Khối lượng" inputMode="decimal" value={q.khoiLuong} onChange={(e) => setContent({ khoiLuong: draft.noiDung.khoiLuong.map((x, j) => (j === i ? { ...x, khoiLuong: e.target.value } : x)) })} />
              <TextInput label="Đơn vị" value={q.donVi} onChange={(e) => setContent({ khoiLuong: draft.noiDung.khoiLuong.map((x, j) => (j === i ? { ...x, donVi: e.target.value } : x)) })} />
            </div>
            <Button variant="chu" small onClick={() => setContent({ khoiLuong: draft.noiDung.khoiLuong.filter((_, j) => j !== i) })}>
              Bỏ khối lượng {i + 1}
            </Button>
          </fieldset>
        ))}
        <Button variant="phu" icon={<Plus aria-hidden="true" />} onClick={() => setContent({ khoiLuong: [...draft.noiDung.khoiLuong, { ...emptyQuantity(), ...(taskDefaults ? { hangMucId: taskDefaults.hangMucId, dongBoqKey: taskDefaults.dongBoqKey } : {}) }] })}>
          Thêm khối lượng
        </Button>
      </FormSection>

      <FormSection title="Ghi chú">
        <TextArea label="Ghi chú của thẻ" value={draft.noiDung.ghiChu} onChange={(e) => setContent({ ghiChu: e.target.value })} />
      </FormSection>

      <FormActions>
        {!correction && (
          <Button variant="phu" disabled={busy} onClick={() => void save(false)}>
            Lưu nháp
          </Button>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? 'Đang xử lý…' : correction ? 'Gửi bản đính chính' : 'Lưu và gửi duyệt'}
        </Button>
      </FormActions>
    </form>
  );
}

/** Ô giờ bằng nút tăng giảm 0,5 giờ (vùng bấm ≥ 44px). Hiện giờ kiểu Việt Nam (8,5). */
// QV-3 (11/12/2026): bấm nhanh liên tiếp (trước khi màn hình kịp vẽ lại) từng chỉ tăng một bước vì mỗi lần bấm tính từ số cũ.
// Giữ số mới nhất trong ref để mỗi lần bấm cộng đúng 0,5 giờ (30 phút, số nguyên phút).
export function HourStepper({ label, value, onChange }: { label: string; value: number; onChange: (minutes: number) => void }) {
  const latest = useRef(value);
  latest.current = value;
  const step = (delta: number) => {
    const next = stepMinutes(latest.current, delta);
    latest.current = next;
    onChange(next);
  };
  return (
    <div className="ui-buoc-gio" role="group" aria-label={label}>
      <span className="ui-chu-phu ui-chu-nho">{label}</span>
      <div className="ui-buoc-gio-hang">
        <Button variant="phu" className="ui-nut-bieu-tuong" aria-label={`Giảm ${label.toLowerCase()} 0,5 giờ`} onClick={() => step(-STEP_MINUTES)} disabled={value <= 0}>
          <Minus aria-hidden="true" />
        </Button>
        <output aria-label={`${label}: ${hoursText(value)} giờ`}>{hoursText(value)} giờ</output>
        <Button variant="phu" className="ui-nut-bieu-tuong" aria-label={`Tăng ${label.toLowerCase()} 0,5 giờ`} onClick={() => step(STEP_MINUTES)}>
          <Plus aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Chi tiết thẻ

export function TimesheetDetailPage({ id, queue = timesheetQueue }: { id: string; queue?: TimesheetQueue }) {
  const me = useMeCached();
  const sheet = useLoad(() => api.get<SheetDetail>(`/cham-cong/${id}`), [id]);
  const [reason, setReason] = useState('');
  return (
    <section>
      <Status state={sheet}>
        {(s) => {
          const mine = me.data?.id === s.nguoiLapId;
          const canApprove = me.data ? canDo(me.data, 'CHAM_CONG_DUYET', s.duAnId) : false;
          const canCreate = me.data ? canDo(me.data, 'CHAM_CONG_LAP', s.duAnId) : false;
          const editable = mine && (s.trangThai === 'NHAP' || s.trangThai === 'TU_CHOI');
          const pendingCorrection = s.dinhChinhBoi.find((c) => c.status !== 'DA_DUYET');
          return (
            <>
              <Breadcrumb items={[{ label: 'Chấm công', href: href(`du-an/${s.duAnId}/cham-cong`) }, { label: `${s.tenToDoi ?? 'Tổ'} · ${formatDate(s.ngay)}` }]} />
              <PageHeader title={`Thẻ chấm công ${s.tenToDoi ?? ''} — ${formatDate(s.ngay)}, ${sheetShiftName(s).toLowerCase()}`} status={<StatusBadge tone={SHEET_STATUS_TONE[s.trangThai] ?? 'nhap'}>{SHEET_STATUS_LABELS[s.trangThai] ?? s.trangThai}</StatusBadge>} />
              {!s.conHieuLuc && <Notice tone="cho">Thẻ này đã hết hiệu lực vì đã có bản đính chính được duyệt.</Notice>}
              {s.dinhChinhChoId && (
                <Notice tone="tin">
                  Bản đính chính của <a href={href(`cham-cong/${s.dinhChinhChoId}`)}>thẻ đã duyệt trước đó</a>. Lý do: {s.lyDoDinhChinh}
                </Notice>
              )}
              {s.trangThai === 'TU_CHOI' && s.lyDoTuChoi && <Notice tone="loi" title={`Bị từ chối${s.nguoiTuChoi ? ` bởi ${s.nguoiTuChoi}` : ''}`}>{s.lyDoTuChoi}</Notice>}
              {s.loi.length > 0 && (
                <Notice tone="loi" title="Còn lỗi phải sửa trước khi gửi duyệt">
                  <ul className="ui-ds-gon">
                    {s.loi.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                </Notice>
              )}
              {s.canhBao.length > 0 && (
                <Notice tone="cho" title="Cảnh báo (không chặn)">
                  <ul className="ui-ds-gon">
                    {s.canhBao.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </Notice>
              )}
              {crewCostNotice(s.cheDoChiPhiToDoi) && <Notice tone="tin" title="Sổ chi phí">{crewCostNotice(s.cheDoChiPhiToDoi)}</Notice>}
              <p className="ui-chu-phu ui-chu-nho">Giờ làm thêm (PL-52): {s.gioLamThem.coNguong ? 'đã có ngưỡng, phần mềm cảnh báo người vượt (chỉ cảnh báo, vẫn duyệt được).' : 'chưa có ngưỡng.'}</p>
              <Card title="Công nhân">
                <DataTable
                  caption="Công nhân của thẻ"
                  columns={[
                    { key: 'ten', header: 'Công nhân', render: (w) => w.hoTen ?? w.ma },
                    { key: 'cm', header: 'Có mặt', render: (w) => ATTENDANCE_LABELS[w.coMat] },
                    { key: 'gt', header: 'Giờ thường', numeric: true, render: (w) => hoursText(w.phutThuong) },
                    { key: 'lt', header: 'Giờ làm thêm', numeric: true, render: (w) => hoursText(w.phutLamThem) },
                    { key: 'c', header: 'Công', numeric: true, render: (w) => workdayText(w.congThuong) || '0' },
                    { key: 'clt', header: 'Công làm thêm', numeric: true, render: (w) => workdayText(w.congLamThem) || '0' },
                  ]}
                  rows={s.congNhan}
                  rowKey={(w) => w.congNhanId}
                />
              </Card>
              <Card title="Phân bổ công việc">
                <DataTable
                  caption="Phân bổ giờ theo dòng công việc"
                  columns={[
                    { key: 'ten', header: 'Công nhân', render: (l) => l.hoTen ?? '—' },
                    { key: 'mt', header: 'Dòng công việc', render: (l) => l.moTa ?? (l.dongBoqKey ? 'Dòng BOQ' : l.hangMucId ? 'Hạng mục' : 'Công việc tiến độ') },
                    { key: 'gt', header: 'Giờ thường', numeric: true, render: (l) => hoursText(l.phutThuong) },
                    { key: 'lt', header: 'Giờ làm thêm', numeric: true, render: (l) => hoursText(l.phutLamThem) },
                  ]}
                  rows={s.phanBo}
                  rowKey={(l) => `${l.congNhanId}:${l.hangMucId}:${l.dongBoqKey}:${l.moTa}`}
                  empty={{ title: "Chưa phân bổ giờ nào." }}
                />
              </Card>
              {(s.may ?? []).length > 0 && (
                <Card title="Máy">
                  <DataTable
                    caption="Giờ máy của thẻ"
                    columns={[
                      { key: 'may', header: 'Máy', render: (m) => (m.maMay ? `${m.maMay} – ${m.tenMay ?? ''}` : '—') },
                      { key: 'vh', header: 'Người vận hành', render: (m) => m.nguoiVanHanh ?? '—' },
                      { key: 'cv', header: 'Dòng công việc', render: (m) => m.moTa ?? (m.dongBoqKey ? 'Dòng BOQ' : m.hangMucId ? 'Hạng mục' : '—') },
                      { key: 'chay', header: 'Giờ chạy', numeric: true, render: (m) => hoursText(m.phutChay) },
                      { key: 'cho', header: 'Giờ chờ', numeric: true, render: (m) => (m.phutCho ? `${hoursText(m.phutCho)} (${m.lyDoCho ?? ''})` : '0') },
                      { key: 'dh', header: 'Đồng hồ đầu – cuối', render: (m) => (m.dongHoDau || m.dongHoCuoi ? `${workdayText(m.dongHoDau) || '?'} – ${workdayText(m.dongHoCuoi) || '?'}` : '—') },
                    ]}
                    rows={s.may ?? []}
                    rowKey={(m) => `${m.mayId}:${m.hangMucId}:${m.dongBoqKey}:${m.phutChay}:${m.phutCho}`}
                  />
                </Card>
              )}
              {s.ghiChu && <Card title="Ghi chú">{s.ghiChu}</Card>}
              <p className="ui-chu-phu ui-chu-nho">
                Người lập: {s.nguoiLap ?? '—'}
                {s.nguoiDuyet ? ` · Người duyệt: ${s.nguoiDuyet}` : ''}
              </p>
              <div className="ui-thanh">
                {editable && (
                  <Button
                    variant="phu"
                    onClick={() => {
                      // Sửa trên điện thoại: chép thẻ về máy thành nháp cùng khóa đồng bộ, gắn với thẻ đã có.
                      queue.save({ ...newDraft(s.duAnId, s.khoaDongBo, me.data?.id ?? ''), ngay: s.ngay, ca: s.maCa ?? s.ca, toDoiId: s.toDoiId, tenToDoi: s.tenToDoi, noiDung: contentFromSheet(s), theId: s.id, daGhiNoiDung: true });
                      goTo(`du-an/${s.duAnId}/cham-cong/lap/${s.khoaDongBo}`);
                    }}
                  >
                    Sửa thẻ
                  </Button>
                )}
                {editable && (
                  <ActionButton action={() => api.post(`/cham-cong/${s.id}/gui-duyet`)} onDone={() => sheet.reload()}>
                    Gửi duyệt
                  </ActionButton>
                )}
                {canApprove && !mine && s.trangThai === 'CHO_DUYET' && (
                  <ActionButton action={() => api.post(`/cham-cong/${s.id}/duyet`)} onDone={() => sheet.reload()}>
                    Duyệt
                  </ActionButton>
                )}
                {canCreate && s.trangThai === 'DA_DUYET' && s.conHieuLuc && !pendingCorrection && <ButtonLink variant="phu" href={href(`cham-cong/${s.id}/dinh-chinh`)}>Đính chính</ButtonLink>}
                {pendingCorrection && <a href={href(`cham-cong/${pendingCorrection.id}`)}>Xem bản đính chính đang chờ duyệt</a>}
              </div>
              {canApprove && !mine && s.trangThai === 'CHO_DUYET' && (
                <div className="ui-thanh">
                  <TextInput label="Lý do từ chối" value={reason} onChange={(e) => setReason(e.target.value)} />
                  <ActionButton variant="nguy-hiem" action={() => (reason.trim() ? api.post(`/cham-cong/${s.id}/tu-choi`, { lyDo: reason.trim() }) : Promise.reject(new Error('Phải ghi lý do từ chối.')))} onDone={() => sheet.reload()}>
                    Từ chối
                  </ActionButton>
                </div>
              )}
              {mine && s.trangThai === 'CHO_DUYET' && <p className="ui-chu-phu ui-chu-nho">Bạn là người lập nên không tự duyệt thẻ này.</p>}
            </>
          );
        }}
      </Status>
    </section>
  );
}


