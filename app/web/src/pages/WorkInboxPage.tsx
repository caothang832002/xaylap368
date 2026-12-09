// M20-3 (docs/53 mục 6.1, kiểm thử 15 phần việc): Việc của tôi — ô số, bốn nhóm, thẻ gọn trên điện thoại.
// Số KPI lấy từ lần tải không lọc. Lọc dự án và mức gấp chỉ lọc danh sách, để ô số không nhảy theo bộ lọc.
import { useState } from 'react';
import { api } from '../api';
import { canDo, errorText, Status, useLoad } from '../components/common';
import { Button, ButtonLink, CheckInput, Dialog, EmptyState, FormActions, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, TextArea, TextInput } from '../components/ui';
import { formatDate } from '../format';
import { href } from '../router';
import { MergedNotice } from '../ux/MergedNotice';
import { GROUP_LABELS, URGENCY_LABELS, urgencyTone } from '../today/model';
import { CARD_ACTION_LABELS, TASK_STATUS_LABELS, cardActions, statusTone, type CardAction, type InboxItem, type MeView, type WorkInbox, type WorkListItem } from '../work/model';

const GROUPS = ['TOI_LAM', 'TOI_DUYET', 'TOI_GIAO', 'TOI_THEO_DOI'] as const;

interface Bundle {
  board: WorkInbox;
  tasks: WorkListItem[];
  theoDoi: boolean;
}

export function WorkInboxPage() {
  const me = useLoad(() => api.get<MeView>('/toi'), []);
  const state = useLoad(async (): Promise<Bundle> => {
    const [board, tasks, watch] = await Promise.all([
      api.get<WorkInbox>('/viec-cua-toi'),
      api.get<WorkListItem[]>('/cong-viec').catch(() => [] as WorkListItem[]),
      api.get<{ theoDoi: boolean }>('/cau-hinh/nhac-cong-viec').catch(() => ({ theoDoi: false })),
    ]);
    return { board, tasks, theoDoi: watch.theoDoi };
  }, []);
  return (
    <section>
      <PageHeader
        title="Việc của tôi"
        actions={me.data && canDo(me.data, 'GIAO_VIEC', 'BAT_KY') ? <ButtonLink href={href('cong-viec/giao')}>Giao việc</ButtonLink> : undefined}
      >
        <p className="ui-chu-phu">Việc giao trong phần mềm và việc từ các phân hệ khác đang chờ mình.</p>
      </PageHeader>
      <MergedNotice name="Việc của tôi" />
      <Status state={state}>{(data) => <Inbox me={me.data} data={data} reload={state.reload} />}</Status>
    </section>
  );
}

function Inbox({ me, data, reload }: { me: MeView | null; data: Bundle; reload: () => void }) {
  const [group, setGroup] = useState<(typeof GROUPS)[number]>('TOI_LAM');
  const [projectId, setProjectId] = useState('');
  const [urgency, setUrgency] = useState('');
  const [watch, setWatch] = useState<boolean | null>(null);
  const [watchError, setWatchError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'cap-nhat' | 'bao-xong'; id: string; title: string } | null>(null);
  const [note, setNote] = useState('');
  const [percent, setPercent] = useState('0');
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const taskOf = new Map(data.tasks.map((task) => [task.id, task]));
  const allowed = me ? canDo(me, 'GIAO_VIEC', 'BAT_KY') : false;
  const projects = [...new Map(data.board.muc.filter((item) => item.duAnId).map((item) => [item.duAnId as string, item.tenDuAn ?? 'Dự án'])).entries()];
  const rows = data.board.nhom[group].filter((item) => (!projectId || item.duAnId === projectId) && (!urgency || item.mucGap === urgency));
  const theoDoi = watch ?? data.theoDoi;

  const saveWatch = async (next: boolean) => {
    setWatch(next);
    setWatchError(null);
    try {
      await api.put('/cau-hinh/nhac-cong-viec', { theoDoi: next });
    } catch (e) {
      setWatch(!next);
      setWatchError(errorText(e));
    }
  };

  const accept = async (id: string) => {
    await api.post(`/cong-viec/${id}/nhan`, {});
    reload();
  };

  const submitDialog = async () => {
    if (!dialog) return;
    setBusy(true);
    setError(null);
    try {
      if (dialog.kind === 'cap-nhat') {
        const phanTram = Number(percent);
        if (!Number.isInteger(phanTram) || phanTram < 0 || phanTram > 100) throw new Error('Phần trăm phải là số nguyên từ 0 đến 100.');
        await api.post(`/cong-viec/${dialog.id}/cap-nhat`, { phanTram, noiDung: note });
      } else {
        await api.post(`/cong-viec/${dialog.id}/bao-xong`, { ketQua: result });
      }
      setDialog(null);
      reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <KpiRow>
        <Kpi label="Quá hạn" value={data.board.kpi.quaHan} tone="loi" />
        <Kpi label="Đến hạn hôm nay" value={data.board.kpi.denHanHomNay} tone="cho" />
        <Kpi label="Chờ tôi nhận" value={data.board.kpi.choToiNhan} tone="tin" />
        <Kpi label="Chờ tôi duyệt" value={data.board.kpi.choToiDuyet} tone="cho" />
      </KpiRow>
      {data.board.loiNguon.map((row) => (
        <Notice key={row.ma} tone="cho" title={row.ten}>{row.ghiChu}</Notice>
      ))}
      <div className="ui-thanh">
        {GROUPS.map((key) => (
          <Button key={key} variant={group === key ? 'chinh' : 'phu'} aria-pressed={group === key} onClick={() => setGroup(key)}>{GROUP_LABELS[key]}</Button>
        ))}
      </div>
      <div className="ui-thanh ui-thanh-khung">
        <SelectInput label="Dự án" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">Mọi dự án</option>
          {projects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </SelectInput>
        <SelectInput label="Mức gấp" value={urgency} onChange={(e) => setUrgency(e.target.value)}>
          <option value="">Mọi mức</option>
          {Object.entries(URGENCY_LABELS).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
        </SelectInput>
        <CheckInput checked={theoDoi} onChange={(e) => void saveWatch(e.target.checked)}>Nhận nhắc việc tôi theo dõi</CheckInput>
      </div>
      {watchError && <Notice tone="loi">{watchError}</Notice>}
      {rows.length === 0 ? (
        <EmptyState title="Không có việc trong nhóm này." hint="Đổi nhóm, đổi bộ lọc, hoặc giao việc mới." />
      ) : (
        <ul className="ui-ds-the">
          {rows.map((item) => (
            <TaskCard key={`${group}-${item.maNguon}-${item.doiTuongId}`} item={item} task={taskOf.get(item.doiTuongId) ?? null} meId={me?.id ?? ''} allowed={allowed} onAccept={accept} onOpen={(kind) => { setError(null); setNote(''); setResult(''); setPercent(String(taskOf.get(item.doiTuongId)?.phanTram ?? 0)); setDialog({ kind, id: item.doiTuongId, title: item.tieuDe }); }} />
          ))}
        </ul>
      )}
      <Dialog open={dialog !== null} title={dialog?.kind === 'bao-xong' ? 'Báo xong' : 'Cập nhật việc'} onClose={() => setDialog(null)} footer={<FormActions><Button onClick={() => void submitDialog()} disabled={busy}>{busy ? 'Đang xử lý…' : 'Ghi'}</Button><Button variant="phu" onClick={() => setDialog(null)}>Đóng</Button></FormActions>}>
        {dialog && <p className="ui-chu-phu">{dialog.title}</p>}
        {dialog?.kind === 'cap-nhat' && (
          <>
            <TextInput label="Phần trăm" type="number" min={0} max={100} value={percent} onChange={(e) => setPercent(e.target.value)} required />
            <TextArea label="Nội dung" value={note} onChange={(e) => setNote(e.target.value)} />
            <p className="ui-chu-phu">Việc tính theo danh mục kiểm hoặc việc con thì mở trang chi tiết để cập nhật.</p>
          </>
        )}
        {dialog?.kind === 'bao-xong' && (
          <>
            <TextArea label="Kết quả" value={result} onChange={(e) => setResult(e.target.value)} />
            <p className="ui-chu-phu">Còn mục kiểm chưa xong thì mở trang chi tiết để ghi lý do bỏ qua.</p>
          </>
        )}
        {error && <Notice tone="loi">{error}</Notice>}
      </Dialog>
    </>
  );
}

function TaskCard({ item, task, meId, allowed, onAccept, onOpen }: {
  item: InboxItem;
  task: WorkListItem | null;
  meId: string;
  allowed: boolean;
  onAccept: (id: string) => Promise<void>;
  onOpen: (kind: 'cap-nhat' | 'bao-xong') => void;
}) {
  const actions = cardActions({ maNguon: item.maNguon, trangThai: task?.trangThai ?? null, nguoiThucHienId: task?.nguoiThucHienId ?? null, meId, coQuyenGiao: allowed });
  return (
    <li className="ui-the ui-the-gon ui-the-viec">
      <div className="ui-the-gon-dau">
        <a href={href(item.duongDan)}>{item.tieuDe}</a>
        <span className="ui-thanh">
          <StatusBadge tone={urgencyTone(item.mucGap)}>{URGENCY_LABELS[item.mucGap] ?? item.mucGap}</StatusBadge>
          {task && <StatusBadge tone={statusTone(task.trangThai)}>{TASK_STATUS_LABELS[task.trangThai] ?? task.trangThai}</StatusBadge>}
        </span>
      </div>
      <p className="ui-chu-phu">{[item.tenNguon, item.tenDuAn ?? 'Không gắn dự án', item.han ? `hạn ${formatDate(item.han)}` : ''].filter(Boolean).join(' · ')}</p>
      {actions.length > 0 && (
        <div className="ui-thanh">
          {actions.map((action) => (
            <CardButton key={action} action={action} onAccept={() => onAccept(item.doiTuongId)} onOpen={() => onOpen(action === 'BAO_XONG' ? 'bao-xong' : 'cap-nhat')} />
          ))}
        </div>
      )}
    </li>
  );
}

function CardButton({ action, onAccept, onOpen }: { action: CardAction; onAccept: () => Promise<void>; onOpen: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const click = async () => {
    if (action !== 'NHAN') {
      onOpen();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onAccept();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="ui-hanh-dong">
      <Button variant={action === 'BAO_XONG' ? 'chinh' : 'phu'} disabled={busy} onClick={() => void click()}>{busy ? 'Đang xử lý…' : CARD_ACTION_LABELS[action]}</Button>
      {error && <span className="ui-chu-loi" role="alert">{error}</span>}
    </span>
  );
}
