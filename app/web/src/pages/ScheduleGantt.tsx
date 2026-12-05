// M12-4 (docs/48 mục 6.1): biểu đồ Gantt vẽ bằng SVG trong mã của mình (không thêm thư viện Gantt). Mỗi dòng cao bằng một dòng của
// bảng cây bên trái. Thanh kế hoạch, phần đã làm tô đậm (theo % thực tế máy chủ trả), thanh baseline mảnh bên dưới, mốc hình thoi,
// đường "ngày đang xem". Ở đây chỉ đổi ngày ra tọa độ — không tính % hay ngày nào.
// M12-11 (docs/58 mục A.4.3, A.6 số 1): kéo thả khi được phép — kéo thân thanh dời cả việc, kéo mép phải đổi ngày kết thúc; mốc chỉ
// dời; việc tóm tắt không kéo. Khi kéo hiện bóng thanh mờ; thả ra chỉ báo số ngày đã kéo cho trang mở hộp xác nhận — thanh thật không
// đổi chỗ cho đến khi máy chủ lưu (Hủy là thanh vẫn ở chỗ cũ). Không tự dời việc khác.
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { formatDate } from '../format';
import { dayNumber, dragDays, GANTT_HEAD, GANTT_ROW, ganttBars, ganttRange, ganttWidth, minorTicks, monthTicks, SCALE_PX, type DragMode, type GanttBar, type GanttScale, type ProgressTask } from '../schedule/model';

const BAR_TOP = 9;
const BAR_HEIGHT = 14;

function diamond(cx: number, cy: number, r: number): string {
  return `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`;
}

const HANDLE = 6;

interface DragState {
  id: string;
  mode: DragMode;
  startX: number;
  dx: number;
}

function Bar({ bar, px, href, draggable, onGrab, wasDragged }: { bar: GanttBar; px: number; href: string; draggable: boolean; onGrab: (e: ReactMouseEvent, mode: DragMode) => void; wasDragged: () => boolean }) {
  const top = GANTT_HEAD + bar.row * GANTT_ROW;
  const tone = bar.tone ? ` ui-gantt-${bar.tone}` : '';
  return (
    <a
      href={href}
      className={`ui-gantt-viec${tone}${bar.critical ? ' ui-gantt-gang' : ''}${bar.width > 0 && bar.doneWidth >= bar.width ? ' ui-gantt-xong' : ''}${draggable ? ' ui-gantt-keo' : ''}`}
      data-loai={bar.kind}
      onMouseDown={draggable ? (e) => onGrab(e, 'move') : undefined}
      // Vừa kéo xong thì không mở trang công việc.
      onClick={(e) => {
        if (wasDragged()) e.preventDefault();
      }}
    >
      <title>{bar.title}</title>
      {bar.kind === 'MOC' ? (
        <>
          {bar.baseline && <polygon className="ui-gantt-baseline" points={diamond(bar.baseline.x + px / 2, top + GANTT_ROW - 9, 4)} />}
          <polygon className="ui-gantt-moc" points={diamond(bar.x + px / 2, top + BAR_TOP + BAR_HEIGHT / 2, 8)} />
        </>
      ) : (
        <>
          <rect className={bar.kind === 'TOM_TAT' ? 'ui-gantt-tom-tat-thanh' : 'ui-gantt-ke-hoach'} x={bar.x} y={top + BAR_TOP + (bar.kind === 'TOM_TAT' ? 4 : 0)} width={bar.width} height={bar.kind === 'TOM_TAT' ? 6 : BAR_HEIGHT} rx={3} />
          {bar.doneWidth > 0 && <rect className="ui-gantt-da-lam" x={bar.x} y={top + BAR_TOP + (bar.kind === 'TOM_TAT' ? 4 : 0)} width={bar.doneWidth} height={bar.kind === 'TOM_TAT' ? 6 : BAR_HEIGHT} rx={3} />}
          {/* Việc tóm tắt lấy ngày theo việc con nên không vẽ thanh baseline riêng (đỡ rối). */}
          {bar.baseline && bar.kind !== 'TOM_TAT' && <rect className="ui-gantt-baseline" x={bar.baseline.x} y={top + BAR_TOP + BAR_HEIGHT + 4} width={bar.baseline.width} height={4} rx={2} />}
          {draggable && bar.kind === 'CONG_VIEC' && (
            <rect
              className="ui-gantt-mep"
              data-mep="phai"
              x={bar.x + bar.width - HANDLE}
              y={top + BAR_TOP}
              width={HANDLE}
              height={BAR_HEIGHT}
              onMouseDown={(e) => {
                e.stopPropagation();
                onGrab(e, 'end');
              }}
            >
              <title>Kéo mép phải để đổi ngày kết thúc</title>
            </rect>
          )}
        </>
      )}
    </a>
  );
}

/** Bóng thanh mờ ở chỗ sẽ thả (chỉ để nhìn; ngày thật do máy chủ làm tròn và xác nhận). */
function Ghost({ bar, drag, px }: { bar: GanttBar; drag: DragState; px: number }) {
  const top = GANTT_HEAD + bar.row * GANTT_ROW;
  const shift = drag.mode === 'move' ? drag.dx : 0;
  if (bar.kind === 'MOC') return <polygon className="ui-gantt-bong" points={diamond(bar.x + px / 2 + shift, top + BAR_TOP + BAR_HEIGHT / 2, 8)} />;
  const width = drag.mode === 'end' ? Math.max(px, bar.width + drag.dx) : bar.width;
  return <rect className="ui-gantt-bong" x={bar.x + shift} y={top + BAR_TOP} width={width} height={BAR_HEIGHT} rx={3} />;
}

export interface GanttDrag {
  /** Việc này kéo được không (quyền, bản lưu trữ, cấu hình — trang quyết định; máy chủ vẫn kiểm). */
  canDrag: (task: ProgressTask) => boolean;
  /** Thả ra sau khi kéo ít nhất một ngày. */
  onDrop: (task: ProgressTask, mode: DragMode, days: number) => void;
}

export function ScheduleGantt({ tasks, at, scale, link, drag }: { tasks: ProgressTask[]; at: string; scale: GanttScale; link: (taskId: string) => string; drag?: GanttDrag }) {
  const frame = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<DragState | null>(null);
  const moved = useRef(false);
  const live = useRef<DragState | null>(null);
  const range = ganttRange(tasks, at);
  const px = SCALE_PX[scale];
  const width = ganttWidth(range, scale);
  const height = GANTT_HEAD + tasks.length * GANTT_ROW;
  const todayX = (dayNumber(at) - range.start) * px + px / 2;
  const months = monthTicks(range, scale);
  const minors = minorTicks(range, scale);

  // Mở ra là thấy ngay vùng quanh ngày đang xem.
  useEffect(() => {
    if (frame.current) frame.current.scrollLeft = Math.max(0, todayX - 160);
  }, [todayX, scale]);

  // Theo dõi chuột trên cả cửa sổ khi đang kéo (chuột có thể ra ngoài thanh).
  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      const current = live.current;
      if (!current) return;
      const next = { ...current, dx: e.clientX - current.startX };
      if (Math.abs(next.dx) >= 3) moved.current = true;
      live.current = next;
      setDragging(next);
    };
    const onUp = (e: MouseEvent) => {
      const current = live.current;
      live.current = null;
      setDragging(null);
      if (!current || !drag) return;
      const days = dragDays(e.clientX - current.startX, scale);
      const task = tasks.find((t) => t.id === current.id);
      if (task && days !== 0) drag.onDrop(task, current.mode, days);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragging !== null, drag, scale, tasks]);

  const grab = (task: ProgressTask) => (e: ReactMouseEvent, mode: DragMode) => {
    if (e.button !== 0) return;
    e.preventDefault();
    moved.current = false;
    const state = { id: task.id, mode, startX: e.clientX, dx: 0 };
    live.current = state;
    setDragging(state);
  };
  const wasDragged = () => {
    const value = moved.current;
    moved.current = false;
    return value;
  };
  const bars = ganttBars(tasks, range, scale);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const ghostBar = dragging ? bars.find((b) => b.id === dragging.id) : undefined;

  return (
    <div className="ui-gantt-khung" ref={frame}>
      <svg className="ui-gantt-ve" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Biểu đồ Gantt: ${tasks.length} công việc, ngày đang xem ${formatDate(at)}`}>
        <rect className="ui-gantt-dau" x={0} y={0} width={width} height={GANTT_HEAD} />
        {months.map((m) => (
          <g key={m.label}>
            <line className="ui-gantt-vach-thang" x1={m.x} y1={0} x2={m.x} y2={height} />
            <text className="ui-gantt-chu" x={m.x + 6} y={16}>
              {m.label}
            </text>
          </g>
        ))}
        {minors.map((m) => (
          <g key={m.x}>
            <line className="ui-gantt-vach" x1={m.x} y1={GANTT_HEAD - 20} x2={m.x} y2={height} />
            <text className="ui-gantt-chu-nho" x={m.x + 3} y={GANTT_HEAD - 7}>
              {m.label}
            </text>
          </g>
        ))}
        {tasks.map((t, i) => (
          <line key={t.id} className="ui-gantt-dong" x1={0} y1={GANTT_HEAD + (i + 1) * GANTT_ROW} x2={width} y2={GANTT_HEAD + (i + 1) * GANTT_ROW} />
        ))}
        {bars.map((bar) => {
          const task = byId.get(bar.id)!;
          const can = Boolean(drag && task.loai !== 'TOM_TAT' && drag.canDrag(task));
          return <Bar key={bar.id} bar={bar} px={px} href={link(bar.id)} draggable={can} onGrab={grab(task)} wasDragged={wasDragged} />;
        })}
        {ghostBar && dragging && <Ghost bar={ghostBar} drag={dragging} px={px} />}
        <line className="ui-gantt-hom-nay" x1={todayX} y1={GANTT_HEAD - 4} x2={todayX} y2={height}>
          <title>Ngày đang xem: {formatDate(at)}</title>
        </line>
      </svg>
    </div>
  );
}
