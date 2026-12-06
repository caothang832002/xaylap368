// M13-8b (docs/49 mục 4.10, 6.4, 6.5): bảng điều phối máy, tổ đội giữa các công trường và khối "Sắp về – sắp đi".
// - Máy tính: lưới hàng là máy (nhóm theo loại) hoặc tổ đội, cột là ngày trong tầm nhìn 2/4 tuần; ô tô màu theo dự án; điều động kế hoạch
//   nét đứt, đã xác nhận/đang ở nét liền; trùng lịch (máy chủ trả) tô đỏ; máy hỏng, đang sửa, bảo dưỡng đến hạn có dấu. Bấm ô trống để lập
//   điều động, bấm ô có điều động để sửa ngày, xác nhận, kết thúc, hủy (hộp thoại; không kéo thả ở bản này). Vẽ bằng bảng HTML/CSS trong mã,
//   không thêm thư viện lịch.
// - Điện thoại: danh sách theo máy (tổ), mỗi hàng một dòng thời gian gọn (các đoạn điều động).
// Giao diện không tự quyết trùng lịch, quyền hay nơi đang ở: đều do máy chủ (M13-8).
// - M21-8b (docs/54 mục 4.9 gạch cuối): dưới tên mỗi loại máy (và đầu bảng tổ đội) có hàng "nhu cầu" theo tuần, đọc từ kế hoạch huy
//   động của M21 (`GET /dieu-phoi/nhu-cau`); tuần thiếu tô đỏ kèm dự án thiếu. Máy chủ chưa trả hoặc từ chối thì không có hàng này.
import { CalendarRange, Plus, TriangleAlert, Wrench } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../api';
import { ActionButton, canDo, errorText, Status, useLoad, type Me } from '../components/common';
import { Breadcrumb, Button, Card, CheckInput, DateInput, Dialog, EmptyState, Notice, PageHeader, SelectInput, Skeleton, StatusBadge, Table, TextInput } from '../components/ui';
import { todayVietnam } from '../diary/model';
import { formatDate, formatQuantity } from '../format';
import {
  addDays, ASSIGNMENT_ACTION_LABELS, ASSIGNMENT_NEXT, assignmentsOn, demandCellHasData, demandCellText, isFree, KIND_LABELS, newAssignmentPayload, projectColors, segmentsOf, visibleDays, weekdayOf, weekStart, withDestinationKey,
  type Assignment, type BoardDemand, type DemandCell, type Movement, type ResourceKind,
} from '../machines/dispatch';
import { MACHINE_STATUS, type MachineBoard, type MachineRow } from '../machines/model';
import { parseMoneyInput } from '../payments/model';
import { href } from '../router';
import { HeldTools } from '../tools/HeldTools';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}
interface CrewOption {
  id: string;
  ma: string;
  ten: string;
  dangDung: boolean;
}
interface RowItem {
  id: string;
  label: string;
  group: string;
  marks: string[];
  free: boolean;
}

const useMe = () => useLoad(() => api.get<Me>('/toi'), []);

export function DispatchPage() {
  const me = useMe();
  const config = useLoad(() => api.get<{ soTuanDieuPhoi?: number }>('/cau-hinh-may-thi-cong').catch(() => ({ soTuanDieuPhoi: 4 })), []);
  const [kind, setKind] = useState<'MAY' | 'TO_DOI'>('MAY');
  const [weeks, setWeeks] = useState<number | null>(null);
  const [start, setStart] = useState(weekStart(todayVietnam()));
  const span = weeks ?? config.data?.soTuanDieuPhoi ?? 4;
  const days = useMemo(() => visibleDays(start, span), [start, span]);
  const end = days[days.length - 1];
  // Chờ cấu hình tầm nhìn rồi mới tải (khỏi tải hai lần khi tầm nhìn cấu hình khác mặc định).
  const ready = weeks !== null || config.data !== null;
  const assignments = useLoad(() => (ready ? api.get<{ dieuDong: Assignment[] }>(`/dieu-dong?loai=${kind}&tuNgay=${start}&denNgay=${end}`) : new Promise<{ dieuDong: Assignment[] }>(() => undefined)), [ready, kind, start, end]);
  const machines = useLoad(() => (kind === 'MAY' ? api.get<MachineRow[]>('/may') : Promise.resolve([] as MachineRow[])), [kind]);
  const crews = useLoad(() => (kind === 'TO_DOI' ? api.get<CrewOption[]>('/to-doi') : Promise.resolve([] as CrewOption[])), [kind]);
  const board = useLoad(() => api.get<MachineBoard>('/may-tong-quan').catch(() => null), []);
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an').catch(() => [] as ProjectOption[]), []);
  const [typeFilter, setTypeFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [onlyFree, setOnlyFree] = useState(false);
  const demand = useLoad(
    () => (ready ? api.get<BoardDemand>(`/dieu-phoi/nhu-cau?tuNgay=${start}&soTuan=${span}${projectFilter ? `&duAnId=${projectFilter}` : ''}`).catch(() => null) : Promise.resolve(null)),
    [ready, start, span, projectFilter],
  );
  // M31-12c: khối "Công cụ đang giữ" của tổ đội (docs/64 mục 6 số 6).
  const [heldCrew, setHeldCrew] = useState<{ id: string; label: string } | null>(null);
  const [dialog, setDialog] = useState<{ mode: 'new'; targetId: string; label: string; day: string } | { mode: 'edit'; assignment: Assignment } | null>(null);

  const list = useMemo(() => (assignments.data?.dieuDong ?? []).map(withDestinationKey), [assignments.data]);
  const colors = useMemo(() => projectColors([...list.map((a) => a.duAnId), ...(projects.data ?? []).map((p) => p.id)]), [list, projects.data]);
  const projectCode = (id: string) => (projects.data ?? []).find((p) => p.id === id)?.code ?? list.find((a) => a.duAnId === id)?.maDuAn ?? 'Dự án khác';
  const editable = (projectId: string | null) => (me.data ? canDo(me.data, 'DIEU_PHOI_SUA', projectId ?? 'BAT_KY') || (kind === 'TO_DOI' && canDo(me.data, 'NHAN_CONG_DANH_MUC_SUA', projectId ?? 'BAT_KY')) : false);
  const boardOf = new Map((board.data?.may ?? []).map((b) => [b.mayId, b]));

  const rows: RowItem[] = (
    kind === 'MAY'
      ? (machines.data ?? [])
          .filter((m) => m.trangThai !== 'NGUNG_DUNG' && m.trangThai !== 'DA_TRA')
          .map((m) => {
            const marks: string[] = [];
            if (m.trangThai === 'HONG' || m.trangThai === 'DANG_SUA') marks.push(MACHINE_STATUS[m.trangThai][0]);
            const next = boardOf.get(m.id)?.baoDuongKeTiep;
            if (next && next.trangThai !== 'CHUA_DEN_HAN') marks.push(next.trangThai === 'DEN_HAN' ? 'Bảo dưỡng đến hạn' : 'Sắp bảo dưỡng');
            return { id: m.id, label: `${m.ma} – ${m.ten}`, group: m.loaiMay, marks, free: m.trangThai === 'SAN_SANG' && isFree(list, m.id, start, end) };
          })
      : (crews.data ?? []).filter((c) => c.dangDung).map((c) => ({ id: c.id, label: `${c.ma} – ${c.ten}`, group: 'Tổ đội', marks: [], free: isFree(list, c.id, start, end) }))
  )
    .filter((r) => !typeFilter || r.group === typeFilter)
    .filter((r) => !projectFilter || list.some((a) => a.doiTuongId === r.id && a.duAnId === projectFilter))
    .filter((r) => !onlyFree || r.free)
    .sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label));
  const groups = [...new Set(rows.map((r) => r.group))];
  const types = [...new Set((machines.data ?? []).map((m) => m.loaiMay))].sort();
  const today = todayVietnam();
  const demandOf = new Map((demand.data?.may ?? []).map((m) => [m.loaiMay, m.tuan]));
  const laborDemand = demand.data && demand.data.nhanCong.tuan.some(demandCellHasData) ? demand.data.nhanCong.tuan : null;
  // Loại máy có nhu cầu nhưng không có nhóm nào trên bảng (chưa có máy loại đó, hoặc đang lọc): báo riêng dưới bảng.
  const orphanDemand = kind === 'MAY' ? (demand.data?.may ?? []).filter((m) => !groups.includes(m.loaiMay) && (!typeFilter || m.loaiMay === typeFilter) && m.tuan.some(demandCellHasData)) : [];
  const shortWeeks = demand.data
    ? (kind === 'MAY' ? demand.data.may.flatMap((m) => m.tuan.filter((c) => c.coThieu).map((c) => ({ label: m.loaiMay, unit: 'giờ', c }))) : demand.data.nhanCong.tuan.filter((c) => c.coThieu).map((c) => ({ label: 'Nhân công', unit: 'công', c })))
    : [];

  return (
    <section>
      <Breadcrumb items={[{ label: 'Điều phối' }]} />
      <PageHeader title="Điều phối máy, tổ đội">
        <p className="ui-chu-phu">Bấm ô trống để lập điều động, bấm ô có điều động để sửa ngày, xác nhận, kết thúc. Trùng lịch tô đỏ; điều động kế hoạch viền nét đứt.</p>
      </PageHeader>
      <Card>
        <div className="ui-thanh" role="search" aria-label="Lọc bảng điều phối">
          <SelectInput label="Bảng" value={kind} onChange={(e) => setKind(e.target.value as 'MAY' | 'TO_DOI')}>
            <option value="MAY">Máy</option>
            <option value="TO_DOI">Tổ đội</option>
          </SelectInput>
          <SelectInput label="Tầm nhìn" value={String(span)} onChange={(e) => setWeeks(Number(e.target.value))}>
            <option value="2">2 tuần</option>
            <option value="4">4 tuần</option>
            {span !== 2 && span !== 4 && <option value={String(span)}>{span} tuần</option>}
          </SelectInput>
          <DateInput label="Từ tuần có ngày" value={start} onChange={(e) => e.target.value && setStart(weekStart(e.target.value))} />
          {kind === 'MAY' && (
            <SelectInput label="Loại máy" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="">Tất cả</option>
              {types.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </SelectInput>
          )}
          {kind === 'TO_DOI' && rows.length > 0 && (
            <SelectInput label="Xem công cụ tổ đang giữ" value="" onChange={(e) => { const r = rows.find((x) => x.id === e.target.value); if (r) setHeldCrew({ id: r.id, label: r.label }); }}>
              <option value="">Chọn tổ</option>
              {rows.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </SelectInput>
          )}
          <SelectInput label="Dự án" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
            <option value="">Tất cả</option>
            {(projects.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.name}
              </option>
            ))}
          </SelectInput>
          <CheckInput checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)}>
            {kind === 'MAY' ? 'Chỉ máy rảnh' : 'Chỉ tổ rảnh'}
          </CheckInput>
          <Button variant="phu" small onClick={() => setStart(addDays(start, -7))}>
            Tuần trước
          </Button>
          <Button variant="phu" small onClick={() => setStart(addDays(start, 7))}>
            Tuần sau
          </Button>
        </div>
        <Status state={assignments}>
          {() =>
            (kind === 'MAY' ? !machines.data || machines.loading : !crews.data || crews.loading) ? (
              <Skeleton quiet />
            ) : rows.length === 0 ? (
              <EmptyState title={kind === 'MAY' ? 'Không có máy nào khớp bộ lọc.' : 'Không có tổ đội nào khớp bộ lọc.'} />
            ) : (
              <>
                <div className="bo-cuc-chi-may-tinh">
                  <Table className="ui-dp-luoi" aria-label={`Bảng điều phối ${KIND_LABELS[kind].toLowerCase()} từ ${formatDate(start)} đến ${formatDate(end)}`}>
                    <thead>
                      <tr>
                        <th scope="col" className="ui-dp-ten">
                          {KIND_LABELS[kind]}
                        </th>
                        {days.map((d) => (
                          <th key={d} scope="col" className={`ui-dp-ngay${d === today ? ' ui-dp-hom-nay' : ''}${weekdayOf(d) === 'CN' ? ' ui-dp-chu-nhat' : ''}`}>
                            <span className="ui-chu-nho">{weekdayOf(d)}</span>
                            <br />
                            {d.slice(8, 10)}/{d.slice(5, 7)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    {kind === 'TO_DOI' && laborDemand && (
                      <tbody>
                        <DemandRow label="Nhu cầu nhân công" unit="công" cells={laborDemand} weeks={span} />
                      </tbody>
                    )}
                    {groups.map((g) => (
                      <tbody key={g}>
                        {kind === 'MAY' && (
                          <tr className="ui-dp-nhom">
                            <th scope="rowgroup" colSpan={days.length + 1}>
                              {g}
                            </th>
                          </tr>
                        )}
                        {kind === 'MAY' && demandOf.get(g)?.some(demandCellHasData) && <DemandRow label={`Nhu cầu ${g}`} unit="giờ" cells={demandOf.get(g)!} weeks={span} />}
                        {rows
                          .filter((r) => r.group === g)
                          .map((r) => (
                            <tr key={r.id}>
                              <th scope="row" className="ui-dp-ten">
                                {kind === 'MAY' ? <a href={href(`may/${r.id}/dieu-dong`)}>{r.label}</a> : r.label}
                                {r.marks.map((mk) => (
                                  <span key={mk} className="ui-dp-dau" title={mk}>
                                    {mk.startsWith('Hỏng') || mk.startsWith('Đang sửa') ? <Wrench aria-hidden="true" size={12} /> : <TriangleAlert aria-hidden="true" size={12} />} {mk}
                                  </span>
                                ))}
                              </th>
                              {days.map((d) => {
                                const here = assignmentsOn(list, r.id, d);
                                const a = here[0];
                                if (!a)
                                  return (
                                    <td key={d} className="ui-dp-o">
                                      {editable(null) && (
                                        <Button variant="chu" className="ui-dp-nut-trong" aria-label={`Lập điều động ${r.label} từ ${formatDate(d)}`} onClick={() => setDialog({ mode: 'new', targetId: r.id, label: r.label, day: d })} />
                                      )}
                                    </td>
                                  );
                                const conflict = here.length > 1 || a.trungLich.length > 0;
                                const first = a.tuNgay === d || d === start;
                                return (
                                  <td key={d} className="ui-dp-o">
                                    <Button
                                      variant="chu"
                                      className={`ui-dp-thanh ui-dp-mau-${colors.get(a.duAnId) ?? 0}${a.trangThai === 'KE_HOACH' ? ' ui-dp-ke-hoach' : ''}${conflict ? ' ui-dp-trung' : ''}`}
                                      aria-label={`${r.label}: ${a.maDuAn ?? projectCode(a.duAnId)}, ${a.nhanTrangThai}, ${formatDate(a.tuNgay)}–${a.denNgay ? formatDate(a.denNgay) : 'chưa biết'}${conflict ? ', trùng lịch' : ''}`}
                                      onClick={() => setDialog({ mode: 'edit', assignment: a })}
                                    >
                                      {first ? (a.maDuAn ?? projectCode(a.duAnId)) : ''}
                                    </Button>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                      </tbody>
                    ))}
                  </Table>
                </div>
                {orphanDemand.length > 0 && (
                  <Notice tone="cho" title="Loại máy có nhu cầu nhưng không có máy trên bảng" passive>
                    {orphanDemand.map((m) => `${m.loaiMay}: ${m.tuan.filter(demandCellHasData).map((c) => `tuần ${formatDate(c.tuNgay)} ${demandCellText(c, 'giờ', formatQuantity)}`).join('; ')}`).join('. ')}
                  </Notice>
                )}
                {shortWeeks.length > 0 && (
                  <ul className="ui-ds-gon bo-cuc-chi-dien-thoai" aria-label="Tuần thiếu nguồn lực">
                    {shortWeeks.map((w) => (
                      <li key={`${w.label}-${w.c.tuNgay}`}>
                        <StatusBadge tone="loi">Thiếu</StatusBadge> Tuần {formatDate(w.c.tuNgay)} · {w.label}: {demandCellText(w.c, w.unit, formatQuantity)}
                      </li>
                    ))}
                  </ul>
                )}
                {demand.data && (demand.data.may.length > 0 || laborDemand) && <p className="ui-chu-phu ui-chu-nho">{demand.data.nhan}{demand.data.vuotGioiHan ? ' Nhiều dự án quá, chỉ tính một phần — lọc theo dự án để xem đủ.' : ''}</p>}
                <ul className="ui-ds-the bo-cuc-chi-dien-thoai" aria-label="Điều động theo máy, tổ">
                  {rows.map((r) => {
                    const segs = segmentsOf(list, r.id, days);
                    return (
                      <li key={r.id} className={`ui-the ${segs.some((s) => s.assignment.trungLich.length) ? 'ui-the-loi' : ''}`}>
                        <strong>{r.label}</strong> {r.marks.map((mk) => <StatusBadge key={mk} tone="cho">{mk}</StatusBadge>)}
                        {segs.length === 0 ? (
                          <p className="ui-chu-phu ui-chu-nho">Rảnh trong tầm nhìn.</p>
                        ) : (
                          <ul className="ui-ds-gon">
                            {segs.map((s) => (
                              <li key={`${s.assignment.id}-${s.from}`}>
                                <Button variant="chu" small className={`ui-dp-thanh-gon ui-dp-mau-${colors.get(s.assignment.duAnId) ?? 0}${s.assignment.trangThai === 'KE_HOACH' ? ' ui-dp-ke-hoach' : ''}`} onClick={() => setDialog({ mode: 'edit', assignment: s.assignment })}>
                                  {s.assignment.maDuAn ?? projectCode(s.assignment.duAnId)}
                                </Button>{' '}
                                {formatDate(s.from)} – {formatDate(s.to)} · {s.assignment.nhanTrangThai}
                                {s.assignment.trungLich.length > 0 && <StatusBadge tone="loi">Trùng lịch</StatusBadge>}
                              </li>
                            ))}
                          </ul>
                        )}
                        {editable(null) && (
                          <Button variant="chu" small icon={<Plus aria-hidden="true" />} onClick={() => setDialog({ mode: 'new', targetId: r.id, label: r.label, day: start < today ? today : start })}>
                            Lập điều động
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <Legend projects={(projects.data ?? []).filter((p) => list.some((a) => a.duAnId === p.id))} colors={colors} />
              </>
            )
          }
        </Status>
      </Card>
      {heldCrew && (
        <Dialog open title={`Công cụ đang giữ: ${heldCrew.label}`} onClose={() => setHeldCrew(null)} footer={<Button variant="phu" onClick={() => setHeldCrew(null)}>Đóng</Button>}>
          <HeldTools holder={{ toDoiId: heldCrew.id }} title="Công cụ tổ đang giữ" explainDenied />
        </Dialog>
      )}
      {dialog?.mode === 'new' && (
        <NewAssignmentDialog
          kind={kind}
          targetId={dialog.targetId}
          label={dialog.label}
          day={dialog.day}
          projects={(projects.data ?? []).filter((p) => editable(p.id))}
          canMoney={me.data ? canDo(me.data, 'DON_GIA_NOI_BO_XEM', 'BAT_KY') : false}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            assignments.reload();
          }}
        />
      )}
      {dialog?.mode === 'edit' && (
        <EditAssignmentDialog
          assignment={dialog.assignment}
          canEdit={editable(dialog.assignment.duAnId)}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            assignments.reload();
          }}
        />
      )}
    </section>
  );
}

/** Hàng "nhu cầu" theo tuần (mỗi ô phủ 7 ngày): cần – có – thiếu do máy chủ tính; tuần thiếu tô đỏ. */
function DemandRow({ label, unit, cells, weeks }: { label: string; unit: string; cells: DemandCell[]; weeks: number }) {
  return (
    <tr className="ui-dp-nhu-cau">
      <th scope="row" className="ui-dp-ten">
        {label} ({unit})
      </th>
      {cells.slice(0, weeks).map((c) => (
        <td key={c.tuNgay} colSpan={7} className={c.coThieu ? 'ui-dp-thieu' : undefined} aria-label={`${label} tuần ${formatDate(c.tuNgay)}: ${demandCellText(c, unit, formatQuantity)}`}>
          {demandCellHasData(c) ? demandCellText(c, unit, formatQuantity) : '—'}
        </td>
      ))}
    </tr>
  );
}

function Legend({ projects, colors }: { projects: ProjectOption[]; colors: ReadonlyMap<string, number> }) {
  if (!projects.length) return null;
  return (
    <ul className="ui-dp-chu-giai" aria-label="Màu theo dự án">
      {projects.map((p) => (
        <li key={p.id}>
          <span className={`ui-dp-o-mau ui-dp-mau-${colors.get(p.id) ?? 0}`} aria-hidden="true" /> {p.code} — {p.name}
        </li>
      ))}
      <li>
        <span className="ui-dp-o-mau ui-dp-ke-hoach" aria-hidden="true" /> Kế hoạch (chưa xác nhận)
      </li>
      <li>
        <span className="ui-dp-o-mau ui-dp-trung" aria-hidden="true" /> Trùng lịch
      </li>
    </ul>
  );
}

function ConflictList({ items }: { items: Assignment['trungLich'] }) {
  if (!items.length) return null;
  return (
    <Notice tone="loi" title="Trùng lịch" passive>
      {items.map((c) => `${c.duAn}: ${formatDate(c.tuNgay)}–${c.denNgay ? formatDate(c.denNgay) : 'chưa biết'} (${c.nhanTrangThai})`).join('; ')}. Còn trùng thì chưa xác nhận được.
    </Notice>
  );
}

function NewAssignmentDialog({ kind, targetId, label, day, projects, canMoney, onClose, onDone }: { kind: ResourceKind; targetId: string; label: string; day: string; projects: ProjectOption[]; canMoney: boolean; onClose: () => void; onDone: () => void }) {
  const [projectId, setProjectId] = useState(projects.length === 1 ? projects[0].id : '');
  const [from, setFrom] = useState(day);
  const [to, setTo] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState('');
  const [cost, setCost] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<Assignment['trungLich']>([]);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setError(null);
    setBusy(true);
    try {
      const created = await api.post<Assignment>('/dieu-dong', newAssignmentPayload({ loai: kind, doiTuongId: targetId, duAnId: projectId, tuNgay: from, denNgay: to, xacNhan: confirm, ghiChu: note, chiPhi: kind === 'MAY' && canMoney && cost.trim() ? parseMoneyInput(cost, 'Chi phí vận chuyển') : null }));
      if (created.trungLich.length) {
        setConflicts(created.trungLich);
        setError('Đã lưu ở trạng thái kế hoạch nhưng đang trùng lịch; xử lý trùng rồi xác nhận sau.');
        setBusy(false);
        return;
      }
      onDone();
    } catch (e) {
      const data = (e as { body?: { trungLich?: Assignment['trungLich'] } }).body;
      if (data?.trungLich) setConflicts(data.trungLich);
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title={`Lập điều động: ${label}`}
      onClose={conflicts.length ? onDone : onClose}
      footer={
        <>
          <Button variant="phu" onClick={conflicts.length ? onDone : onClose}>
            {conflicts.length ? 'Đóng' : 'Thôi'}
          </Button>
          {!conflicts.length && (
            <Button disabled={busy} icon={<CalendarRange aria-hidden="true" />} onClick={() => void save()}>
              {busy ? 'Đang lưu…' : 'Lưu điều động'}
            </Button>
          )}
        </>
      }
    >
      <SelectInput label="Dự án đến" required value={projectId} onChange={(e) => setProjectId(e.target.value)}>
        <option value="">— Chọn —</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.code} — {p.name}
          </option>
        ))}
      </SelectInput>
      <DateInput label="Từ ngày" required value={from} onChange={(e) => setFrom(e.target.value)} />
      <DateInput label="Đến ngày (để trống nếu chưa biết)" value={to} onChange={(e) => setTo(e.target.value)} />
      <TextInput label="Ghi chú" value={note} onChange={(e) => setNote(e.target.value)} />
      {kind === 'MAY' && canMoney && <TextInput label="Chi phí vận chuyển (đồng)" inputMode="numeric" value={cost} onChange={(e) => setCost(e.target.value)} />}
      <CheckInput checked={confirm} onChange={(e) => setConfirm(e.target.checked)}>
        Xác nhận luôn (chỉ được khi không trùng lịch)
      </CheckInput>
      <ConflictList items={conflicts} />
      {error && <Notice tone={conflicts.length ? 'cho' : 'loi'}>{error}</Notice>}
    </Dialog>
  );
}

function EditAssignmentDialog({ assignment: a, canEdit, onClose, onDone }: { assignment: Assignment; canEdit: boolean; onClose: () => void; onDone: () => void }) {
  const [from, setFrom] = useState(a.tuNgay);
  const [to, setTo] = useState(a.denNgay ?? '');
  const [note, setNote] = useState(a.ghiChu ?? '');
  const [endDay, setEndDay] = useState(todayVietnam());
  const open = a.trangThai !== 'KET_THUC' && a.trangThai !== 'HUY';
  return (
    <Dialog open title={`Điều động: ${a.tenDoiTuong}`} onClose={onClose} footer={<Button variant="phu" onClick={onClose}>Đóng</Button>}>
      <p>
        <strong>{a.maDuAn ? `${a.maDuAn} — ${a.tenDuAn ?? ''}` : 'Dự án khác'}</strong> · <StatusBadge tone={a.trangThai === 'KE_HOACH' ? 'cho' : a.trangThai === 'HUY' || a.trangThai === 'KET_THUC' ? 'nhap' : 'dat'}>{a.nhanTrangThai}</StatusBadge>
      </p>
      <ConflictList items={a.trungLich} />
      {canEdit && open ? (
        <>
          <DateInput label="Từ ngày" value={from} onChange={(e) => setFrom(e.target.value)} />
          <DateInput label="Đến ngày (để trống nếu chưa biết)" value={to} onChange={(e) => setTo(e.target.value)} />
          <TextInput label="Ghi chú" value={note} onChange={(e) => setNote(e.target.value)} />
          <ActionButton variant="phu" action={() => api.patch(`/dieu-dong/${a.id}`, { tuNgay: from, denNgay: to || null, ghiChu: note || null })} onDone={onDone}>
            Lưu ngày, ghi chú
          </ActionButton>
          <div className="ui-thanh" role="group" aria-label="Chuyển trạng thái điều động">
            {ASSIGNMENT_NEXT[a.trangThai].includes('KET_THUC') && <DateInput label="Ngày kết thúc" value={endDay} onChange={(e) => setEndDay(e.target.value)} />}
            {ASSIGNMENT_NEXT[a.trangThai].map((s) => (
              <ActionButton
                key={s}
                small
                variant={s === 'HUY' ? 'nguy-hiem' : s === 'XAC_NHAN' ? 'chinh' : 'phu'}
                confirm={s === 'HUY' ? 'Hủy điều động này?' : undefined}
                action={() => api.post(`/dieu-dong/${a.id}/chuyen`, { trangThai: s, ...(s === 'KET_THUC' ? { ngay: endDay } : {}) })}
                onDone={onDone}
              >
                {ASSIGNMENT_ACTION_LABELS[s]}
              </ActionButton>
            ))}
          </div>
        </>
      ) : (
        <p>
          {formatDate(a.tuNgay)} – {a.denNgay ? formatDate(a.denNgay) : 'chưa biết'}
          {a.ghiChu ? ` · ${a.ghiChu}` : ''}
        </p>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Khối "Sắp về – sắp đi"

/**
 * Khối "Sắp về – sắp đi" (docs/49 mục 4.10, 6 điểm 5) trên tổng quan dự án và màn hình Chấm công: máy, tổ, người được điều đến hoặc
 * điều đi khỏi dự án trong 14 ngày tới. Máy chủ chưa có API hoặc người xem không có quyền thì khối tự ẩn.
 */
export function UpcomingMovesCard({ projectId }: { projectId: string }) {
  const moves = useLoad(() => api.get<{ tuNgay: string; denNgay: string; muc: Movement[] }>(`/du-an/${projectId}/sap-ve-sap-di`).catch(() => null), [projectId]);
  if (!moves.data) return null;
  return (
    <Card title="Sắp về – sắp đi (14 ngày tới)">
      {moves.data.muc.length === 0 ? (
        <p className="ui-chu-phu">Không có máy, tổ đội, công nhân nào được điều đến hoặc điều đi trong 14 ngày tới.</p>
      ) : (
        <ul className="ui-ds-gon" aria-label="Sắp về – sắp đi">
          {moves.data.muc.map((m) => (
            <li key={`${m.dieuDongId}-${m.huong}`}>
              <StatusBadge tone={m.huong === 'DEN' ? 'dat' : 'cho'}>{m.huong === 'DEN' ? 'Sắp về' : 'Sắp đi'}</StatusBadge> <strong>{formatDate(m.ngay)}</strong> · {KIND_LABELS[m.loai]} {m.tenDoiTuong}
              {m.duAnDen ? ` → ${m.duAnDen.ma}` : ''} · {m.nhanTrangThai}
              {m.ghiChu ? ` · ${m.ghiChu}` : ''}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
