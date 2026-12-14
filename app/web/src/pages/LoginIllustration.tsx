// GD-1 (docs/60 mục 4): hình minh họa công trình cầu đường ở nửa trái trang đăng nhập. Tự vẽ bằng SVG (không dùng ảnh,
// logo hay hình của bên nào khác), chỉ để trang trí nên ẩn với trình đọc màn hình.
// BẢN THỬ unslop: vẽ lại như nét phấn trên bản vẽ nền xanh — cầu tự vẽ dần, xe chạy qua cầu, móc cẩu đung đưa, sóng trôi.
import { HandFilter, strokes } from '../ux/NetVe';

export function LoginIllustration() {
  const fan = (x: number, dir: 1 | -1) => [0, 1, 2, 3, 4, 5].map((k) => `M${x} ${262 + k * 24} L${x + dir * (6 - k) * 42} 560`).join(' ');
  const rays = Array.from({ length: 14 }, (_, k) => { const a = (k * Math.PI) / 7; return `M${(640 + Math.cos(a) * 70).toFixed(1)} ${(170 + Math.sin(a) * 70).toFixed(1)} L${(640 + Math.cos(a) * 92).toFixed(1)} ${(170 + Math.sin(a) * 92).toFixed(1)}`; }).join(' ');
  return (
    <svg className="dn-tranh" viewBox="0 0 800 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <pattern id="luoi" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M40 0H0V40" fill="none" stroke="#ffffff" strokeOpacity="0.07" strokeWidth="1" />
        </pattern>
        <HandFilter id="dn-tay" scale={3} />
      </defs>
      <rect width="800" height="900" fill="url(#luoi)" />
      <g className="dn-mat-troi">
        <circle cx="640" cy="170" r="54" />
        <path className="dn-tia" d={rays} />
      </g>
      <path className="dn-may" d="M120 190 q12 -30 42 -18 q16 -28 46 -8 q30 -10 34 20 q20 6 6 24 h-126 q-22 -8 -2 -18z" />
      <path className="dn-may dn-may-2" d="M380 120 q9 -22 31 -13 q12 -20 34 -6 q22 -7 25 15 q15 4 4 18 h-93 q-16 -6 -1 -14z" />
      <path className="dn-chim" d="M300 300 q9 -11 18 0 q9 -11 18 0 M352 276 q7 -9 14 0 q7 -9 14 0 M270 262 q6 -8 12 0 q6 -8 12 0" />
      <g className="dn-net" filter="url(#dn-tay)">
        {strokes('M0 520 Q160 440 320 500 T640 470 T800 500', 0, 'dn-mo')}
        {strokes('M-20 556 L820 556 M-20 572 L820 572', 1, 'dn-day')}
        {strokes('M236 600 L245 250 L255 250 L264 600 M240 430 L260 430 M243 330 L257 330 M546 600 L555 250 L565 250 L574 600 M550 430 L570 430 M553 330 L567 330', 2, 'dn-day')}
        {strokes(fan(250, -1), 3)}
        {strokes(fan(250, 1), 3.6)}
        {strokes(fan(560, -1), 4.2)}
        {strokes(fan(560, 1), 4.8)}
        {strokes('M66 578 L66 690 M78 578 L78 690 M400 578 L400 690 M412 578 L412 690 M730 578 L730 690 M742 578 L742 690', 5.4)}
        {strokes('M250 640 L560 640 M250 626 L250 654 M560 626 L560 654 M240 650 L260 630 M550 650 L570 630', 6.4, 'dn-cam')}
        {strokes('M708 556 L708 330 M660 350 L790 350 M708 330 L700 350 M708 330 L760 350', 7, 'dn-cam')}
        <g className="dn-moc">{strokes('M770 350 L770 420 M760 420 L780 420 L780 436 L760 436 Z', 7.6, 'dn-cam')}</g>
        <g className="dn-xe"><path d="M0 0 h44 v-22 h-44 z M44 0 h20 v-13 l-8 -9 h-12 z" /><circle cx="13" cy="3" r="5.5" /><circle cx="50" cy="3" r="5.5" /></g>
        <g className="dn-xe dn-xe-2"><path d="M0 0 h30 l5 -18 h-35 z M36 0 h17 v-12 l-7 -7 h-10 z" /><circle cx="11" cy="3" r="5" /><circle cx="43" cy="3" r="5" /></g>
      </g>
      <g className="dn-song">
        <path d="M-80 730 q20 -9 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0" />
        <path className="dn-song-2" d="M-80 772 q20 -9 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0" />
        <path d="M-80 814 q20 -9 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0" />
      </g>
    </svg>
  );
}
