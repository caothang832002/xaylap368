// M30-7 (docs/63 mục 6.3): biểu đồ cột tải theo ngày của một người — SVG tự viết (như Gantt M12), không thêm thư viện.
// Cột cao theo giờ dồn vào ngày; đường nét đứt là sức chứa ngày (100%) và ngưỡng quá tải khi có. Ngày nghỉ tô nền nhạt.
import { dayLabel, dayTitle, dayTone, minutesText, type DayLoad } from './workload';

const W = 640;
const H = 220;
const PAD_L = 44;
const PAD_B = 28;
const PAD_T = 12;

export function WorkloadChart({ days, minutesPerDay, thresholdBp, name }: { days: DayLoad[]; minutesPerDay: number; thresholdBp: number | null; name: string }) {
  if (days.length === 0) return null;
  const capacityTop = Math.max(minutesPerDay, ...days.map((d) => d.sucChua));
  const thresholdMinutes = thresholdBp === null ? 0 : Math.ceil((minutesPerDay * thresholdBp) / 10_000);
  const max = Math.max(capacityTop, thresholdMinutes, ...days.map((d) => d.phut), 60);
  const plotH = H - PAD_B - PAD_T;
  const slot = (W - PAD_L) / days.length;
  const y = (minutes: number) => PAD_T + plotH - (minutes / max) * plotH;
  const ticks = [0, Math.round(max / 2), max];
  return (
    <svg className="kl-bieu-do" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Biểu đồ tải theo ngày của ${name}`}>
      {days.map((d, i) => (d.sucChua === 0 ? <rect key={`n-${d.ngay}`} className="kl-nen-nghi" x={PAD_L + i * slot} y={PAD_T} width={slot} height={plotH} /> : null))}
      {ticks.map((t) => (
        <g key={t}>
          <line className="kl-truc" x1={PAD_L} x2={W} y1={y(t)} y2={y(t)} />
          <text x={PAD_L - 4} y={y(t) + 3} textAnchor="end">{t === 0 ? '0' : `${Math.round(t / 6) / 10}g`}</text>
        </g>
      ))}
      {thresholdMinutes > 0 && <line className="kl-nguong" x1={PAD_L} x2={W} y1={y(thresholdMinutes)} y2={y(thresholdMinutes)}><title>Ngưỡng quá tải</title></line>}
      {days.map((d, i) => {
        const tone = dayTone(d);
        const h = (d.phut / max) * plotH;
        const label = dayLabel(d.ngay);
        return (
          <g key={d.ngay}>
            {d.phut > 0 && (
              <rect className={`kl-cot-svg-${tone}`} x={PAD_L + i * slot + slot * 0.18} y={PAD_T + plotH - h} width={slot * 0.64} height={h}>
                <title>{dayTitle(d)}</title>
              </rect>
            )}
            {(days.length <= 14 || i % 2 === 0) && (
              <text x={PAD_L + i * slot + slot / 2} y={H - PAD_B + 12} textAnchor="middle">{label.ngay}</text>
            )}
            {(days.length <= 14 || i % 2 === 0) && (
              <text x={PAD_L + i * slot + slot / 2} y={H - PAD_B + 24} textAnchor="middle">{label.thu}</text>
            )}
          </g>
        );
      })}
      <desc>{days.map((d) => `${d.ngay}: ${minutesText(d.phut)}`).join('; ')}</desc>
    </svg>
  );
}
