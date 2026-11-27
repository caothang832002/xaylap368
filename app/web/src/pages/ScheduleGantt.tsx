// M12-4 (docs/48 mục 6.1): biểu đồ Gantt vẽ bằng SVG trong mã của mình (không thêm thư viện Gantt). Mỗi dòng cao bằng một dòng của
// bảng cây bên trái. Thanh kế hoạch, phần đã làm tô đậm (theo % thực tế máy chủ trả), thanh baseline mảnh bên dưới, mốc hình thoi,
// đường "ngày đang xem". Ở đây chỉ đổi ngày ra tọa độ — không tính % hay ngày nào.
import { useEffect, useRef } from 'react';
import { formatDate } from '../format';
import { dayNumber, GANTT_HEAD, GANTT_ROW, ganttBars, ganttRange, ganttWidth, minorTicks, monthTicks, SCALE_PX, type GanttBar, type GanttScale, type ProgressTask } from '../schedule/model';

const BAR_TOP = 9;
const BAR_HEIGHT = 14;

function diamond(cx: number, cy: number, r: number): string {
  return `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`;
}

function Bar({ bar, px, href }: { bar: GanttBar; px: number; href: string }) {
  const top = GANTT_HEAD + bar.row * GANTT_ROW;
  const tone = bar.tone ? ` ui-gantt-${bar.tone}` : '';
  return (
    <a href={href} className={`ui-gantt-viec${tone}${bar.critical ? ' ui-gantt-gang' : ''}${bar.width > 0 && bar.doneWidth >= bar.width ? ' ui-gantt-xong' : ''}`} data-loai={bar.kind}>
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
        </>
      )}
    </a>
  );
}

export function ScheduleGantt({ tasks, at, scale, link }: { tasks: ProgressTask[]; at: string; scale: GanttScale; link: (taskId: string) => string }) {
  const frame = useRef<HTMLDivElement>(null);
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
        {ganttBars(tasks, range, scale).map((bar) => (
          <Bar key={bar.id} bar={bar} px={px} href={link(bar.id)} />
        ))}
        <line className="ui-gantt-hom-nay" x1={todayX} y1={GANTT_HEAD - 4} x2={todayX} y2={height}>
          <title>Ngày đang xem: {formatDate(at)}</title>
        </line>
      </svg>
    </div>
  );
}
