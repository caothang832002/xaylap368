// BẢN THỬ unslop (nhánh thu-giao-dien-unslop): các hình vẽ tay kiểu nét mực trên bản vẽ thi công, tự vẽ dần khi hiện ra.
// Tự vẽ bằng SVG, không dùng ảnh hay hình của bên nào khác. Chỉ để trang trí nên ẩn với trình đọc màn hình.
// Mỗi nét là một <path pathLength={1}> để CSS chạy nét vẽ; lớp nv-i-N là thứ tự vẽ (không dùng style rời để giữ quy ước của bộ thành phần).
import { useEffect, useState, type ReactNode } from 'react';

export function strokes(d: string, i: number, cls?: string): ReactNode[] {
  return d.split('M').filter(Boolean).map((seg, k) => (
    <path key={`${i}-${k}`} className={`nv-i-${Math.min(9, Math.round(i + k * 0.12))}${cls ? ` ${cls}` : ''}`} d={`M${seg.trim()}`} pathLength={1} />
  ));
}

/** Bộ lọc làm nét hơi run như vẽ tay. */
export function HandFilter({ id, scale = 1.6 }: { id: string; scale?: number }) {
  return (
    <filter id={id} x="-5%" y="-10%" width="110%" height="120%">
      <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="11" result="n" />
      <feDisplacementMap in="SourceGraphic" in2="n" scale={scale} />
    </filter>
  );
}

function Sun({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const rays = Array.from({ length: 10 }, (_, k) => {
    const a = (k * Math.PI) / 5;
    return `M${(cx + Math.cos(a) * (r + 4)).toFixed(1)} ${(cy + Math.sin(a) * (r + 4)).toFixed(1)} L${(cx + Math.cos(a) * (r + 10)).toFixed(1)} ${(cy + Math.sin(a) * (r + 10)).toFixed(1)}`;
  }).join(' ');
  return (
    <g className="nv-mat-troi">
      <circle cx={cx} cy={cy} r={r} />
      <path className="nv-tia" d={rays} />
    </g>
  );
}

function Cloud({ x, y, cls }: { x: number; y: number; cls?: string }) {
  return <path className={`nv-may ${cls ?? ''}`} d={`M${x} ${y} q4 -10 14 -6 q5 -9 15 -3 q10 -3 11 7 q7 2 2 8 h-42 q-7 -3 0 -6z`} />;
}

/** Hôm nay: công trường — cần cẩu tháp đang cẩu dầm (móc đung đưa), máy xúc, đống vật liệu, cọc tiêu. */
function SiteScene() {
  return (
    <svg className="nv-canh" viewBox="0 0 320 112" aria-hidden="true" focusable="false">
      <defs><HandFilter id="nv-tay-ct" /></defs>
      <Sun cx={286} cy={22} r={9} />
      <Cloud x={176} y={22} />
      <g className="nv-net" filter="url(#nv-tay-ct)">
        {strokes('M4 102 L316 102', 0, 'nv-mo')}
        {strokes('M78 102 L78 24 M88 102 L88 24 M78 102 L88 90 L78 78 L88 66 L78 54 L88 42 L78 30', 1)}
        {strokes('M44 24 L206 24 M83 24 L83 8 L44 24 M83 8 L206 24 M44 24 L44 36 L60 36 L60 24 M88 24 L100 24 L100 34 L88 34', 2)}
        {strokes('M96 24 L104 16 L112 24 L120 16 L128 24 L136 17 L144 24 L152 18 L160 24 L168 19 L176 24 L184 20 L192 24', 3, 'nv-mo')}
        {strokes('M228 90 L262 90 L262 78 L250 78 L246 66 L232 66 L228 78 Z M222 94 h46 a5 5 0 0 1 0 10 h-46 a5 5 0 0 1 0 -10 M250 72 L276 46 L294 64 L288 82 M288 82 l9 2 l-2 9 l-9 -3 z', 4)}
        {strokes('M8 102 Q24 76 40 102 M16 92 l4 -3 M26 90 l4 3', 5, 'nv-mo')}
        {strokes('M124 102 L130 86 L136 102 M121 102 L139 102 M127 94 L133 94', 5.5, 'nv-cam')}
        <g className="nv-moc">
          {strokes('M170 24 L170 60 M170 60 L156 70 M170 60 L184 70 M152 70 L188 70 L188 77 L152 77 Z', 6, 'nv-cam')}
        </g>
      </g>
    </svg>
  );
}

/** Tổng quan: con đường chạy về chân trời (vạch tim đường chạy), cột cây số, máy toàn đạc trên chân ba càng. */
function RoadScene() {
  return (
    <svg className="nv-canh" viewBox="0 0 320 112" aria-hidden="true" focusable="false">
      <defs><HandFilter id="nv-tay-dg" /></defs>
      <Sun cx={184} cy={30} r={10} />
      <Cloud x={56} y={24} />
      <Cloud x={238} y={18} cls="nv-may-cham" />
      <g className="nv-net" filter="url(#nv-tay-dg)">
        {strokes('M0 62 Q50 40 104 56 T208 50 T320 60', 0, 'nv-mo')}
        {strokes('M96 108 L172 52 M268 108 L192 52', 1)}
        {strokes('M30 108 L30 82 Q30 72 40 72 Q50 72 50 82 L50 108 M30 84 L50 84', 2, 'nv-cam')}
        {strokes('M284 108 L292 76 M306 108 L292 76 M294 108 L292 76 M285 66 h14 v10 h-14 z M299 70 l9 -3', 3)}
        {strokes('M120 62 l0 -12 l5 4 l-5 3 M232 64 l0 -12 l5 4 l-5 3', 4, 'nv-mo')}
      </g>
      <path className="nv-tim-duong" d="M182 108 L182 54" />
    </svg>
  );
}

const SMALL: Record<string, ReactNode> = {
  // Sổ nhật ký và cây bút chì
  so: <>{strokes('M20 22 L64 16 L64 86 L20 92 Z M64 16 L108 22 L108 92 L64 86', 0)}{strokes('M28 36 L56 32 M28 48 L56 44 M28 60 L50 57 M72 32 L100 36 M72 44 L100 48', 1, 'nv-mo')}{strokes('M92 84 L124 44 L130 49 L98 89 Z M92 84 L90 94 L98 89', 2, 'nv-cam')}</>,
  // Máy xúc
  may: <>{strokes('M6 98 L136 98', 0, 'nv-mo')}{strokes('M24 80 L66 80 L66 64 L52 64 L47 50 L30 50 L24 64 Z M16 84 h58 a6 6 0 0 1 0 12 h-58 a6 6 0 0 1 0 -12', 1)}{strokes('M52 58 L86 22 L110 46 L102 70 M102 70 l12 3 l-3 12 l-12 -4 z', 2, 'nv-cam')}</>,
  // Mũ bảo hộ và cọc tiêu
  mu: <>{strokes('M6 98 L136 98', 0, 'nv-mo')}{strokes('M18 78 Q18 40 52 40 Q86 40 86 78 M10 78 L94 78 L94 86 L10 86 Z M52 40 L52 30 M40 42 L40 60 M64 42 L64 60', 1)}{strokes('M108 98 L118 56 L128 98 M103 98 L133 98 M112 80 L124 80 M115 68 L121 68', 2, 'nv-cam')}</>,
  // Ê ke và com pa
  eke: <>{strokes('M14 94 L14 30 L86 94 Z M28 80 L28 62 L48 80 Z', 0)}{strokes('M14 44 l6 0 M14 58 l6 0 M14 72 l6 0', 1, 'nv-mo')}{strokes('M108 18 L92 92 M108 18 L126 92 M100 54 L117 54 M108 18 L108 10', 2, 'nv-cam')}</>,
  // Sổ cái và chồng tiền xu
  tien: <>{strokes('M14 26 L84 26 L84 94 L14 94 Z M14 40 L84 40 M36 26 L36 94', 0)}{strokes('M42 52 L76 52 M42 64 L76 64 M42 76 L66 76', 1, 'nv-mo')}{strokes('M98 86 a14 5 0 1 0 28 0 a14 5 0 1 0 -28 0 M98 86 L98 74 M126 86 L126 74 M98 74 a14 5 0 1 0 28 0 a14 5 0 1 0 -28 0 M98 74 L98 62 M126 74 L126 62 M98 62 a14 5 0 1 0 28 0 a14 5 0 1 0 -28 0', 2, 'nv-cam')}</>,
};

function smallKey(title: string): keyof typeof SMALL {
  const t = title.toLowerCase();
  if (/(máy|thiết bị|vật tư|kho|xe|ca máy|nhiên liệu)/.test(t)) return 'may';
  if (/(an toàn|nhân sự|chấm công|nhân viên|lao động|nghỉ phép|tổ đội)/.test(t)) return 'mu';
  if (/(tiền|thanh toán|hợp đồng|chi phí|kế toán|hóa đơn|bảo lãnh|dự toán|lương)/.test(t)) return 'tien';
  if (/(bản vẽ|nghiệm thu|khối lượng|tiến độ|đo|bim|thầu|chất lượng)/.test(t)) return 'eke';
  return 'so';
}

/** Hình vẽ ở đầu trang, chọn theo tên trang. Trang Điều hành đã có cây cầu riêng nên không vẽ thêm. */
export function PageSketch({ title }: { title: string }) {
  if (title === 'Điều hành') return null;
  if (title === 'Hôm nay') return <SiteScene />;
  if (title === 'Tổng quan') return <RoadScene />;
  const key = smallKey(title);
  return (
    <svg className="nv-canh nv-canh-nho" viewBox="0 0 140 104" aria-hidden="true" focusable="false">
      <defs><HandFilter id={`nv-tay-${key}`} /></defs>
      <g className="nv-net" filter={`url(#nv-tay-${key})`}>{SMALL[key]}</g>
    </svg>
  );
}

/** Ô trống: trang sổ để mở, cây bút chì đang chờ. */
export function EmptySketch() {
  return (
    <svg className="nv-canh nv-canh-trong" viewBox="0 0 140 104" aria-hidden="true" focusable="false">
      <defs><HandFilter id="nv-tay-trong" /></defs>
      <g className="nv-net" filter="url(#nv-tay-trong)">{SMALL.so}</g>
    </svg>
  );
}

/**
 * Con số chạy từ 0 lên khi vừa hiện (chỉ là chuyển động). Chạy xong thì trả đúng nguyên chuỗi máy chủ đã định dạng.
 * Không chạy khi người dùng tắt chuyển động, và không chạy trong kiểm thử.
 */
export function useCountUp(text: string | number, ms = 1100): string | number {
  const raw = String(text);
  const m = /^(\d{1,3}(?:\.\d{3})*|\d+)(,\d+)?(.*)$/.exec(raw);
  const mode = (import.meta as { env?: { MODE?: string } }).env?.MODE; // viết như brand.ts để tsconfig của bài kiểm thử (không có vite/client) vẫn biên dịch
  const can = Boolean(m) && mode !== 'test' && typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [shown, setShown] = useState<string | null>(can ? '0' : null);
  useEffect(() => {
    if (!can || !m) { setShown(null); return; }
    const decimals = m[2] ? m[2].length - 1 : 0;
    const target = Number(m[1].replace(/\./g, '') + (m[2] ? `.${m[2].slice(1)}` : ''));
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      if (t >= 1) { setShown(null); return; }
      const eased = 1 - Math.pow(1 - t, 4);
      setShown((target * eased).toLocaleString('vi-VN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + m[3]);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw, can, ms]);
  return shown ?? text;
}
