// M30-2 (docs/63 mục 6.1, kiểm thử 3 và 15): bảng Kanban. Kéo thả viết bằng sự kiện con trỏ, không thêm thư viện.
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { GitBranch, ListChecks } from 'lucide-react';
import { api } from '../api';
import { canDo, errorText, useLoad } from '../components/common';
import { Button, Collapsible, Dialog, EmptyState, Field, FormActions, Notice, SelectInput, StatusBadge, TextArea, TextInput } from '../components/ui';
import { formatDate } from '../format';
import { href } from '../router';
import {
  INVALID_DROP,
  LABEL_COLOR_NAMES,
  LABEL_COLORS,
  LABEL_SCOPE_LABELS,
  STEP_DIALOG_TITLE,
  actionPath,
  barPercent,
  blocksDrag,
  columnFromPoint,
  columnGroups,
  columnLabel,
  decideDrop,
  isFoldedColumn,
  labelClass,
  nameInitial,
  progressSourceLabel,
  stepNeedsDialog,
  visibleLabels,
  DRAG_THRESHOLD,
  type KanbanBoard,
  type KanbanCard,
  type KanbanColumn,
  type KanbanStep,
  type LabelCatalogItem,
} from '../work/kanban';
import { CARD_ACTION_LABELS, TASK_PRIORITY_LABELS, cardActions, priorityTone, statusTone, type CardAction, type MeView, type WorkDetail } from '../work/model';
import { isNewProgressMode, percentTextFromBp, reportBody } from '../work/progress';
import { ProgressReportFields } from '../work/WorkProgress';

type ViewMode = 'bang' | 'danh-sach';
type Note = { tone: 'cho' | 'loi'; text: string };
type OpenDialog =
  | { kind: 'buoc'; card: KanbanCard; step: KanbanStep }
  | { kind: 'cap-nhat'; card: KanbanCard }
  | { kind: 'nhan'; card: KanbanCard };

interface DragSession {
  card: KanbanCard;
  x: number;
  y: number;
  active: boolean;
  el: HTMLElement;
}

function cls(...parts: (string | false | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

function cardBind(props: CardProps) {
  return {
    phone: props.phone,
    me: props.me,
    onMenu: props.setMenuFor,
    onPick: props.onPick,
    onLabel: props.onLabel,
    onPhone: props.onPhone,
    onPointerDown: props.onPointerDown,
    onClickCapture: props.onClickCapture,
  };
}

export function WorkKanban({
  board,
  labels,
  me,
  phone,
  view,
  reload,
}: {
  board: KanbanBoard;
  labels: LabelCatalogItem[];
  me: MeView | null;
  phone: boolean;
  view: ViewMode;
  reload: () => void;
}) {
  const dragEnabled = !phone && view === 'bang';
  const [dragging, setDragging] = useState<KanbanCard | null>(null);
  const [openFolded, setOpenFolded] = useState<Set<string>>(() => new Set());
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const justDragged = useRef(false);
  const reloadRef = useRef(reload);
  reloadRef.current = reload;

  useEffect(() => () => cleanupRef.current?.(), []);

  const rememberFold = (status: string | null) => {
    if (!status || !isFoldedColumn(status)) return;
    setOpenFolded((prev) => {
      if (prev.has(status)) return prev;
      const next = new Set(prev);
      next.add(status);
      return next;
    });
  };

  const runImmediate = async (card: KanbanCard, step: KanbanStep, path: string) => {
    setNote(null);
    try {
      await api.post(`/cong-viec/${card.id}/${path}`, {});
      rememberFold(step.den);
      reloadRef.current();
    } catch (error) {
      setNote({ tone: 'loi', text: errorText(error) });
    }
  };

  const pickStep = (card: KanbanCard, step: KanbanStep) => {
    setMenuFor(null);
    setNote(null);
    if (stepNeedsDialog(step)) {
      setDialog({ kind: 'buoc', card, step });
      return;
    }
    const path = actionPath(step.ma);
    if (!path) {
      setNote({ tone: 'cho', text: `${card.so}: ${INVALID_DROP}` });
      return;
    }
    void runImmediate(card, step, path);
  };

  const phoneAction = (card: KanbanCard, action: CardAction) => {
    setNote(null);
    if (action === 'CAP_NHAT') {
      setDialog({ kind: 'cap-nhat', card });
      return;
    }
    const ma = action === 'NHAN' ? 'NHAN' : 'BAO_XONG';
    const step = card.buocChuyen.buoc.find((item) => item.ma === ma);
    if (!step) {
      const blocked = card.buocChuyen.chan.find((item) => item.ma === ma);
      setNote({ tone: 'cho', text: `${card.so}: ${blocked?.lyDo ?? INVALID_DROP}` });
      return;
    }
    if (stepNeedsDialog(step)) setDialog({ kind: 'buoc', card, step });
    else void runImmediate(card, step, actionPath(step.ma) ?? ma.toLowerCase());
  };

  const beginDrag = (event: ReactPointerEvent<HTMLElement>, card: KanbanCard) => {
    if (!dragEnabled || event.button !== 0 || blocksDrag(event.target) || dragRef.current || dialog) return;
    const el = event.currentTarget;
    const session: DragSession = { card, x: event.clientX, y: event.clientY, active: false, el };
    dragRef.current = session;
    try {
      el.setPointerCapture(event.pointerId);
    } catch {
      // jsdom không có setPointerCapture. Sự kiện trên window vẫn đủ.
    }
    const move = (native: PointerEvent) => {
      const current = dragRef.current;
      if (!current || current.active) return;
      if (Math.hypot(native.clientX - current.x, native.clientY - current.y) < DRAG_THRESHOLD) return;
      current.active = true;
      setDragging(current.card);
      setOpenFolded((prev) => {
        const next = new Set(prev);
        for (const step of current.card.buocChuyen.buoc) if (isFoldedColumn(step.den)) next.add(step.den);
        return next;
      });
    };
    const finish = (native: PointerEvent, cancelled: boolean) => {
      const current = dragRef.current;
      detach();
      if (current?.active) justDragged.current = true;
      setDragging(null);
      if (!current?.active || cancelled) return;
      const column = columnFromPoint(native.clientX, native.clientY, current.el);
      const status = column?.getAttribute('data-cot');
      if (!status || status === current.card.trangThai) return;
      const decision = decideDrop(current.card.buocChuyen, status);
      if (decision.kind === 'o-lai') {
        setNote({ tone: 'cho', text: `${current.card.so}: ${decision.lyDo}` });
        return;
      }
      if (decision.kind === 'hop-thoai') {
        setNote(null);
        setMenuFor(null);
        setDialog({ kind: 'buoc', card: current.card, step: decision.step });
        return;
      }
      void runImmediate(current.card, decision.step, decision.path);
    };
    const onMove = (native: PointerEvent) => move(native);
    const onUp = (native: PointerEvent) => finish(native, false);
    const onCancel = (native: PointerEvent) => finish(native, true);
    const detach = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      dragRef.current = null;
      cleanupRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    cleanupRef.current = detach;
  };

  const swallowClick = (event: MouseEvent) => {
    if (!justDragged.current) return;
    event.preventDefault();
    event.stopPropagation();
    justDragged.current = false;
  };

  const closeDialog = () => setDialog(null);

  return (
    <>
      {board.thongBao && <Notice tone="cho">{board.thongBao}</Notice>}
      {note && <Notice tone={note.tone}>{note.text}</Notice>}
      {board.tong === 0 ? (
        <EmptyState title="Chưa có việc trong bộ lọc này." />
      ) : view === 'danh-sach' ? (
        <div className="ui-kanban-doc" data-keo="khong">
          {columnGroups(board).map((group) => (
            <section key={group.key}>
              {group.title && <h2>{group.title}</h2>}
              <ul className="ui-ds-the">
                {group.cot.flatMap((column) => column.the).map((card) => (
                  <TaskCard
                    key={card.id}
                    card={card}
                    showStatus
                    phone={phone}
                    me={me}
                    menuOpen={menuFor === card.id}
                    onMenu={setMenuFor}
                    onPick={pickStep}
                    onLabel={(item) => { setMenuFor(null); setDialog({ kind: 'nhan', card: item }); }}
                    onPhone={phoneAction}
                    onPointerDown={beginDrag}
                    onClickCapture={swallowClick}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : phone ? (
        <div className="ui-kanban-doc" data-keo="khong">
          {columnGroups(board).map((group) => (
            <section key={group.key}>
              {group.title && <h2>{group.title}</h2>}
              {group.cot.map((column) => (
                <PhoneColumn
                  key={`${group.key}-${column.trangThai}`}
                  column={column}
                  cardProps={{
                    phone, me, menuFor, setMenuFor, onPick: pickStep, onPhone: phoneAction,
                    onLabel: (item) => { setMenuFor(null); setDialog({ kind: 'nhan', card: item }); },
                    onPointerDown: beginDrag, onClickCapture: swallowClick,
                  }}
                />
              ))}
            </section>
          ))}
        </div>
      ) : (
        <div className="ui-kanban" data-keo="co">
          {columnGroups(board).map((group) => (
            <section key={group.key}>
              {group.title && <h2>{group.title}</h2>}
              <div className="ui-kanban-hang">
                {group.cot.map((column) => (
                  <DeskColumn
                    key={`${group.key}-${column.trangThai}`}
                    column={column}
                    dragging={dragging}
                    openFolded={openFolded}
                    onOpen={(status) => rememberFold(status)}
                    onClose={(status) => setOpenFolded((prev) => {
                      const next = new Set(prev);
                      next.delete(status);
                      return next;
                    })}
                    cardProps={{
                      phone, me, menuFor, setMenuFor, onPick: pickStep, onPhone: phoneAction,
                      onLabel: (item) => { setMenuFor(null); setDialog({ kind: 'nhan', card: item }); },
                      onPointerDown: beginDrag, onClickCapture: swallowClick,
                    }}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      {dialog?.kind === 'nhan' && (
        <LabelDialog card={dialog.card} catalog={labels} onClose={closeDialog} onDone={() => { closeDialog(); reloadRef.current(); }} />
      )}
      {dialog && dialog.kind !== 'nhan' && (
        <StepDialog
          card={dialog.card}
          step={dialog.kind === 'buoc' ? dialog.step : null}
          onClose={closeDialog}
          onDone={(status) => { closeDialog(); rememberFold(status); reloadRef.current(); }}
          onFileMiss={(message) => { closeDialog(); setNote({ tone: 'loi', text: message }); reloadRef.current(); }}
        />
      )}
    </>
  );
}

interface CardProps {
  phone: boolean;
  me: MeView | null;
  menuFor: string | null;
  setMenuFor: (id: string | null) => void;
  onPick: (card: KanbanCard, step: KanbanStep) => void;
  onLabel: (card: KanbanCard) => void;
  onPhone: (card: KanbanCard, action: CardAction) => void;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>, card: KanbanCard) => void;
  onClickCapture: (event: MouseEvent) => void;
}

function TaskCard({
  card, showStatus, phone, me, menuOpen, onMenu, onPick, onLabel, onPhone, onPointerDown, onClickCapture,
}: {
  card: KanbanCard;
  showStatus: boolean;
  menuOpen: boolean;
  onMenu: (id: string | null) => void;
} & Omit<CardProps, 'menuFor' | 'setMenuFor'>) {
  const percent = barPercent(card);
  const source = progressSourceLabel(card.nguonTienDo);
  const labels = visibleLabels(card.nhan);
  const actions = phone && me
    ? cardActions({ maNguon: 'CONG_VIEC', trangThai: card.trangThai, nguoiThucHienId: card.nguoiThucHien.id, meId: me.id, coQuyenGiao: canDo(me, 'GIAO_VIEC', 'BAT_KY') })
    : [];
  const barStyle = { '--ty-le': `${percent ?? 0}%` } as CSSProperties;
  return (
    <li
      className="ui-the ui-the-gon ui-the-viec"
      data-the={card.id}
      onPointerDown={(event) => onPointerDown(event, card)}
      onClickCapture={onClickCapture}
    >
      <div className="ui-the-gon-dau">
        <a href={href(`cong-viec/${card.id}`)}>{card.so} — {card.tieuDe}</a>
        <span className="ui-thanh">
          {showStatus && <StatusBadge tone={statusTone(card.trangThai)}>{columnLabel(card.trangThai)}</StatusBadge>}
          <StatusBadge tone={priorityTone(card.uuTien)}>{TASK_PRIORITY_LABELS[card.uuTien] ?? card.uuTien}</StatusBadge>
        </span>
      </div>
      <p>
        <span className="ui-kanban-avatar" aria-hidden="true">{nameInitial(card.nguoiThucHien.hoTen)}</span>
        {' '}{card.nguoiThucHien.hoTen}
      </p>
      <p className={card.quaHan ? 'ui-kanban-han-qua' : undefined}>
        {card.quaHan ? `Hạn ${formatDate(card.hanHieuLuc)} · quá hạn` : `Hạn ${formatDate(card.hanHieuLuc)}`}
      </p>
      {labels.shown.length > 0 && (
        <p>
          {labels.shown.map((label) => (
            <span key={label.id} className={label.dangDung ? labelClass(label.mau) : 'ui-kanban-nhan ui-kanban-nhan-ngung'}>{label.ten}</span>
          ))}
          {labels.extra > 0 && <span className="ui-kanban-nhan">+{labels.extra}</span>}
        </p>
      )}
      {percent !== null && (
        <p>
          <span className="ui-tien-trinh" style={barStyle} role="img" aria-label={source ? `Tiến độ ${percent}%, nguồn ${source}` : `Tiến độ ${percent}%`}><span /></span>
          {source && <span className="ui-chu-nho"> {source}</span>}
        </p>
      )}
      {card.duKienTre && <p>Dự kiến trễ</p>}
      {card.viecCon && card.viecCon.tong > 0 && (
        <p><GitBranch size={16} aria-hidden="true" /> Việc con {card.viecCon.xong}/{card.viecCon.tong}</p>
      )}
      {card.danhMuc && card.danhMuc.tong > 0 && (
        <p><ListChecks size={16} aria-hidden="true" /> Danh mục {card.danhMuc.xong}/{card.danhMuc.tong}</p>
      )}
      <div className="ui-thanh">
        <MoveMenu card={card} open={menuOpen} onOpen={(open) => onMenu(open ? card.id : null)} onPick={(step) => onPick(card, step)} />
        <Button variant="chu" small onClick={() => onLabel(card)}>Nhãn</Button>
        {actions.map((action) => (
          <Button key={action} small variant={action === 'NHAN' ? 'chinh' : 'phu'} onClick={() => onPhone(card, action)}>
            {CARD_ACTION_LABELS[action]}
          </Button>
        ))}
      </div>
    </li>
  );
}

function MoveMenu({ card, open, onOpen, onPick }: { card: KanbanCard; open: boolean; onOpen: (open: boolean) => void; onPick: (step: KanbanStep) => void }) {
  const steps = card.buocChuyen.buoc;
  const menuId = useId();
  const buttonId = useId();
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = steps.length === 0 ? 0 : Math.min(active, steps.length - 1);

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onOpen(false);
    };
    document.addEventListener('pointerdown', onDoc);
    return () => document.removeEventListener('pointerdown', onDoc);
  }, [open, onOpen]);

  if (steps.length === 0) {
    return <Button variant="phu" small disabled title="Không có bước chuyển">Chuyển sang…</Button>;
  }

  const choose = (index: number) => {
    const step = steps[index];
    if (!step) return;
    onOpen(false);
    onPick(step);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) { setActive(0); onOpen(true); }
      else setActive((value) => Math.min(steps.length - 1, value + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) { setActive(Math.max(0, steps.length - 1)); onOpen(true); }
      else setActive((value) => Math.max(0, value - 1));
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!open) { setActive(0); onOpen(true); }
      else choose(current);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      onOpen(false);
    } else if (event.key === 'Tab' && open) onOpen(false);
  };

  return (
    <div className="ui-kanban-menu" ref={rootRef}>
      <Button
        id={buttonId}
        variant="phu"
        small
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-activedescendant={open ? `${menuId}-${current}` : undefined}
        onKeyDown={onKeyDown}
        onClick={() => { if (open) onOpen(false); else { setActive(0); onOpen(true); } }}
      >
        Chuyển sang…
      </Button>
      {open && (
        <ul id={menuId} role="menu" aria-labelledby={buttonId}>
          {steps.map((step, index) => (
            <li key={`${step.ma}-${step.den}`} role="none">
              <Button
                id={`${menuId}-${index}`}
                role="menuitem"
                variant="chu"
                className={index === current ? 'ui-kanban-muc-chon' : undefined}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(index)}
              >
                {`Chuyển sang ${columnLabel(step.den)}`}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DeskColumn({
  column, dragging, openFolded, onOpen, onClose, cardProps,
}: {
  column: KanbanColumn;
  dragging: KanbanCard | null;
  openFolded: Set<string>;
  onOpen: (status: string) => void;
  onClose: (status: string) => void;
  cardProps: CardProps;
}) {
  const status = column.trangThai;
  const count = column.the.length + column.an;
  const valid = dragging ? dragging.buocChuyen.buoc.some((step) => step.den === status) : false;
  const expanded = !isFoldedColumn(status) || openFolded.has(status) || (dragging !== null && valid);
  return (
    <section data-cot={status} className={cls('ui-kanban-cot', dragging ? (valid ? 'ui-kanban-cot-tha' : 'ui-kanban-cot-mo') : false, !expanded && 'ui-kanban-cot-gap')}>
      <h2>{columnLabel(status)} <StatusBadge tone={statusTone(status)}>{count}</StatusBadge></h2>
      {column.an > 0 && <p className="ui-chu-nho">Ẩn {column.an} thẻ</p>}
      {expanded ? (
        <ul className="ui-ds-the">
          {column.the.map((card) => <TaskCard key={card.id} card={card} showStatus={false} menuOpen={cardProps.menuFor === card.id} {...cardBind(cardProps)} />)}
          {column.the.length === 0 && <li className="ui-chu-phu">Chưa có việc</li>}
        </ul>
      ) : (
        <Button variant="chu" small onClick={() => onOpen(status)}>Hiện thẻ</Button>
      )}
      {isFoldedColumn(status) && expanded && <Button variant="chu" small onClick={() => onClose(status)}>Gập lại</Button>}
    </section>
  );
}

function PhoneColumn({ column, cardProps }: { column: KanbanColumn; cardProps: CardProps }) {
  const count = column.the.length + column.an;
  return (
    <div data-cot={column.trangThai} className="ui-kanban-cot">
      <Collapsible title={`${columnLabel(column.trangThai)} (${count})`} defaultOpen={!isFoldedColumn(column.trangThai)}>
        {column.an > 0 && <p className="ui-chu-nho">Ẩn {column.an} thẻ</p>}
        <ul className="ui-ds-the">
          {column.the.map((card) => <TaskCard key={card.id} card={card} showStatus={false} menuOpen={cardProps.menuFor === card.id} {...cardBind(cardProps)} />)}
          {column.the.length === 0 && <li className="ui-chu-phu">Chưa có việc</li>}
        </ul>
      </Collapsible>
    </div>
  );
}

function StepDialog({
  card, step, onClose, onDone, onFileMiss,
}: {
  card: KanbanCard;
  step: KanbanStep | null;
  onClose: () => void;
  onDone: (status: string | null) => void;
  onFileMiss: (message: string) => void;
}) {
  const needsDetail = step?.ma === 'BAO_XONG' || step === null;
  const detail = useLoad(async (): Promise<WorkDetail | null> => {
    if (!needsDetail) return null;
    return api.get<WorkDetail>(`/cong-viec/${card.id}`);
  }, [card.id, needsDetail]);
  const waiting = needsDetail && (detail.loading || detail.error !== null || detail.data === null);
  const [reason, setReason] = useState('');
  const [result, setResult] = useState('');
  const [note, setNote] = useState('');
  const [percent, setPercent] = useState('');
  const [qty, setQty] = useState('');
  const [expected, setExpected] = useState('');
  const [quality, setQuality] = useState('5');
  const [skips, setSkips] = useState<Record<string, string>>({});
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => {
    if (!detail.data || step !== null) return;
    if (isNewProgressMode(detail.data.cheDoTienDo)) {
      const reported = detail.data.tienDo?.bao;
      const bp = reported?.phanTramPhanVan ?? detail.data.tienDo?.phanTramHieuLuc;
      setPercent(detail.data.cheDoTienDo === 'TU_NHAP' && bp != null ? percentTextFromBp(bp) : '');
      setQty(reported?.khoiLuongDaLam ?? '');
      setExpected('');
      setNote('');
      return;
    }
    setPercent(String(detail.data.phanTram));
  }, [detail.data, step]);

  const reporting = step === null && detail.data != null && isNewProgressMode(detail.data.cheDoTienDo);
  const title = step ? (STEP_DIALOG_TITLE[step.ma] ?? 'Chuyển trạng thái') : reporting ? 'Cập nhật tiến độ' : 'Cập nhật';
  const openItems = (detail.data?.danhMuc ?? []).filter((item) => !item.xong && !item.lyDoBoQua);

  const send = async (path: string, body: unknown, attachment: File | null) => {
    setBusy(true);
    setError(null);
    try {
      const saved = await api.post<{ suKien?: { id: string; loai: string }[] }>(`/cong-viec/${card.id}/${path}`, body);
      if (attachment) {
        const event = [...(saved.suKien ?? [])].reverse().find((row) => row.loai === 'BAO_XONG');
        if (!card.duAnId || !event) {
          onFileMiss('Đã chuyển trạng thái nhưng chưa đính kèm được tệp.');
          return;
        }
        try {
          const form = new FormData();
          form.set('tep', attachment);
          form.set('doiTuong', 'WorkTaskEvent');
          form.set('doiTuongId', event.id);
          await api.upload('/tep', form);
        } catch (uploadError) {
          onFileMiss(`Đã chuyển trạng thái nhưng chưa đính kèm được tệp. ${errorText(uploadError)}`);
          return;
        }
      }
      onDone(step?.den ?? null);
    } catch (postError) {
      if (alive.current) setError(errorText(postError));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const submit = () => {
    if (waiting || busy) return;
    if (step === null) {
      if (detail.data && isNewProgressMode(detail.data.cheDoTienDo)) {
        if (detail.data.cheDoTienDo !== 'TU_NHAP' && detail.data.cheDoTienDo !== 'KHOI_LUONG' && detail.data.tienDo?.phanTramMayTinh == null) {
          setError('Chưa tính được tiến độ.');
          return;
        }
        const built = reportBody({ mode: detail.data.cheDoTienDo, percentText: percent, qtyText: qty, expected, note });
        if ('error' in built) {
          setError(built.error);
          return;
        }
        void send('bao-tien-do', built.body, null);
        return;
      }
      const manual = detail.data?.cheDoTienDo === 'NHAP_TAY';
      const body: { phanTram?: number; noiDung?: string } = {};
      if (manual) {
        const value = Number(percent);
        if (!Number.isInteger(value) || value < 0 || value > 100) {
          setError('Phần trăm phải là số nguyên từ 0 đến 100.');
          return;
        }
        body.phanTram = value;
      }
      if (note.trim()) body.noiDung = note.trim();
      void send('cap-nhat', body, null);
      return;
    }
    if (step.ma === 'BAO_XONG') {
      if (step.batBuoc.includes('ketQua') && !result.trim()) {
        setError('Phải ghi kết quả.');
        return;
      }
      if (openItems.some((item) => !skips[item.id]?.trim())) {
        setError('Mỗi mục kiểm chưa xong phải có lý do bỏ qua.');
        return;
      }
      const body: { ketQua?: string; boQua?: { mucId: string; lyDo: string }[] } = {};
      if (result.trim()) body.ketQua = result.trim();
      if (openItems.length > 0) body.boQua = openItems.map((item) => ({ mucId: item.id, lyDo: skips[item.id].trim() }));
      void send('bao-xong', body, file);
      return;
    }
    const path = actionPath(step.ma);
    if (!path) {
      setError(INVALID_DROP);
      return;
    }
    if (step.ma === 'DUYET_KET_QUA' || step.batBuoc.includes('chatLuong')) {
      const chatLuong = Number(quality);
      if (!Number.isInteger(chatLuong) || chatLuong < 1 || chatLuong > 5) {
        setError('Chất lượng phải từ 1 đến 5.');
        return;
      }
      void send(path, note.trim() ? { chatLuong, nhanXet: note.trim() } : { chatLuong }, null);
      return;
    }
    if (!reason.trim()) {
      setError('Phải ghi lý do.');
      return;
    }
    void send(path, { lyDo: reason.trim() }, null);
  };

  return (
    <Dialog open title={title} onClose={onClose} footer={<FormActions><Button onClick={() => submit()} disabled={busy || waiting}>{busy ? 'Đang xử lý…' : 'Ghi'}</Button><Button variant="phu" onClick={onClose}>Hủy</Button></FormActions>}>
      {waiting && !detail.error && <p className="ui-chu-phu">Đang tải…</p>}
      {detail.error && <Notice tone="loi">{detail.error}</Notice>}
      {reporting && detail.data && (
        <ProgressReportFields
          mode={detail.data.cheDoTienDo}
          computerBp={detail.data.tienDo?.phanTramMayTinh ?? null}
          plannedQty={detail.data.khoiLuongPhaiLam ?? null}
          unit={detail.data.donViKhoiLuong ?? null}
          percent={percent}
          onPercent={setPercent}
          qty={qty}
          onQty={setQty}
          expected={expected}
          onExpected={setExpected}
          note={note}
          onNote={setNote}
        />
      )}
      {step === null && detail.data && !isNewProgressMode(detail.data.cheDoTienDo) && (
        <>
          {detail.data.cheDoTienDo === 'NHAP_TAY' && <TextInput label="Phần trăm" type="number" min={0} max={100} value={percent} onChange={(event) => setPercent(event.target.value)} required />}
          <TextArea label="Nội dung" value={note} onChange={(event) => setNote(event.target.value)} />
          {detail.data.cheDoTienDo !== 'NHAP_TAY' && <p className="ui-chu-phu">Việc tính theo danh mục kiểm hoặc việc con thì phần trăm không nhập ở đây.</p>}
        </>
      )}
      {step?.ma === 'BAO_XONG' && !waiting && (
        <>
          <TextArea label="Kết quả" value={result} onChange={(event) => setResult(event.target.value)} required={step.batBuoc.includes('ketQua')} />
          {openItems.map((item) => (
            <TextInput key={item.id} label={`Lý do bỏ qua: ${item.noiDung}`} value={skips[item.id] ?? ''} onChange={(event) => setSkips({ ...skips, [item.id]: event.target.value })} required />
          ))}
          {card.duAnId ? (
            <Field label="Tệp">
              <input type="file" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
            </Field>
          ) : (
            <p className="ui-chu-phu">Việc không gắn dự án thì chưa đính kèm tệp được.</p>
          )}
        </>
      )}
      {step && step.ma !== 'BAO_XONG' && (step.ma === 'DUYET_KET_QUA' || step.batBuoc.includes('chatLuong')) && (
        <>
          <SelectInput label="Chất lượng" value={quality} onChange={(event) => setQuality(event.target.value)}>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </SelectInput>
          <TextArea label="Nhận xét" value={note} onChange={(event) => setNote(event.target.value)} />
        </>
      )}
      {step && step.ma !== 'BAO_XONG' && step.batBuoc.includes('lyDo') && (
        <TextArea label="Lý do" value={reason} onChange={(event) => setReason(event.target.value)} required />
      )}
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

function LabelDialog({ card, catalog, onClose, onDone }: { card: KanbanCard; catalog: LabelCatalogItem[]; onClose: () => void; onDone: () => void }) {
  const attached = new Set(card.nhan.map((label) => label.id));
  const available = catalog.filter((label) => label.dangDung && !attached.has(label.id));
  const stopped = catalog.filter((label) => !label.dangDung);
  const [picked, setPicked] = useState(available[0]?.id ?? '');
  const [ten, setTen] = useState('');
  const [mau, setMau] = useState<string>(LABEL_COLORS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      onDone();
    } catch (postError) {
      setError(errorText(postError));
    } finally {
      setBusy(false);
    }
  };

  const create = () => {
    const name = ten.trim();
    if (!name) {
      setError('Phải ghi tên nhãn.');
      return;
    }
    if (!(LABEL_COLORS as readonly string[]).includes(mau)) {
      setError('Màu phải là một trong 8 màu cố định.');
      return;
    }
    void run(() => api.post('/cong-viec/nhan', { ten: name, mau, phamVi: 'CA_NHAN' }));
  };

  return (
    <Dialog open title="Nhãn" onClose={onClose} footer={<FormActions><Button variant="phu" onClick={onClose}>Hủy</Button></FormActions>}>
      {card.nhan.length === 0 && <p className="ui-chu-phu">Chưa gắn nhãn.</p>}
      {card.nhan.map((label) => (
        <div key={label.id} className="ui-dong-lap">
          <span className={label.dangDung ? labelClass(label.mau) : 'ui-kanban-nhan ui-kanban-nhan-ngung'}>{label.ten}</span>
          <Button variant="phu" small disabled={busy} onClick={() => void run(() => api.delete(`/cong-viec/${card.id}/gan-nhan/${label.id}`))}>Gỡ</Button>
        </div>
      ))}
      {available.length > 0 && (
        <>
          <SelectInput label="Nhãn chưa gắn" value={picked} onChange={(event) => setPicked(event.target.value)}>
            {available.map((label) => <option key={label.id} value={label.id}>{label.ten} · {LABEL_SCOPE_LABELS[label.phamVi] ?? label.phamVi}</option>)}
          </SelectInput>
          <Button disabled={busy || !picked} onClick={() => void run(() => api.post(`/cong-viec/${card.id}/gan-nhan`, { nhanId: picked }))}>Gắn</Button>
        </>
      )}
      {stopped.length > 0 && (
        <p className="ui-chu-phu">Ngừng dùng: {stopped.map((label) => label.ten).join(', ')}. Không gắn thêm được.</p>
      )}
      <TextInput label="Tên nhãn mới" value={ten} onChange={(event) => setTen(event.target.value)} />
      <SelectInput label="Màu" value={mau} onChange={(event) => setMau(event.target.value)}>
        {LABEL_COLORS.map((color) => <option key={color} value={color}>{LABEL_COLOR_NAMES[color]}</option>)}
      </SelectInput>
      <p className="ui-chu-phu">Phạm vi: Cá nhân</p>
      <Button variant="phu" disabled={busy} onClick={create}>Tạo nhãn</Button>
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}
