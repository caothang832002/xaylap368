// GL-8b (docs/59 mục 3, 4): ảnh và bản vẽ của bộ công ty giả lập — bản vẽ có phiên bản (thiết kế, điều chỉnh, hoàn công), theo dõi và xác
// nhận đã xem, đánh dấu và ghim trên bản vẽ; điểm chụp 360 theo ngày, ảnh 360 đặt tay, ghim lỗi trên ảnh 360; đợt bay flycam, ảnh flycam
// theo lý trình và ảnh toàn tuyến; hồ sơ dự án có phiên bản; tem vị trí gắn bản vẽ, ảnh, hồ sơ, lỗi; album ảnh và chia sẻ cho tư vấn
// giám sát. Nạp QUA API bằng đúng vai trò. Chỉ dữ liệu GIẢ: mọi ảnh do máy tự vẽ (fake-image-draw.ts) và ghi "ẢNH GIẢ LẬP"; bản vẽ,
// văn bản là tệp PDF tự dựng ghi "GIẢ LẬP"; số quyết định, tên người duyệt là giả.
//
// Cách dựng (phiên tự động quyết cho dữ liệu giả, ghi ở docs/01 dòng GL-8b):
// - Kỹ thuật hiện trường lập bản vẽ: một mặt bằng tổng thể tuyến (MB-01) và bố trí chung cho tối đa 4 hạng mục (ưu tiên cấp 2); bản
//   thiết kế "A" do giám đốc dự án ghi nhận duyệt theo quyết định giả lập của chủ đầu tư. Chỉ huy trưởng theo dõi cả dự án, kỹ thuật
//   theo dõi hạng mục đầu. MB-01 có bản điều chỉnh "B" đã chia sẻ rồi duyệt (bản A bị thay thế → dòng chờ xác nhận đã xem; chỉ huy
//   trưởng đã xem, người khác còn chờ); bản vẽ thứ hai có điều chỉnh còn nháp, thứ ba có điều chỉnh đang chia sẻ chờ duyệt, thứ tư có bản
//   hoàn công đã duyệt. Chỉ huy trưởng đánh dấu (khung đỏ, mũi tên, ghi chú) và ghim tồn tại có sẵn lên MB-01 bản B.
// - Bốn điểm chụp 360 trên MB-01 bản B, mỗi điểm ba ngày chụp (28, 14, 2 ngày trước), cảnh công trường tiến triển theo ngày; một ảnh 360
//   đặt tay trên bản vẽ hạng mục đầu. Ảnh mới nhất của ba điểm đầu có ghim lỗi: an toàn (mở phiếu mới, hạn 5 ngày), chất lượng (phiếu
//   mới, quá hạn 1 ngày), vệ sinh (gắn tồn tại đã có).
// - Ba đợt bay flycam (75, 35, 4 ngày trước), mỗi đợt 5 ảnh flycam chia đều lý trình và 1 ảnh toàn tuyến; phần đã thi công trên ảnh theo
//   tỷ lệ thực tế của kịch bản × 15%, 70%, 100%.
// - Hồ sơ dự án: 2 văn bản pháp lý, 2 tài liệu kỹ thuật, 1 thư mục "Khảo sát và biện pháp thi công" có 2 tài liệu; biện pháp thi công
//   có phiên bản 2.
// - Tem vị trí cho trụ, nhịp, đoạn tuyến (tối đa 4), gắn bản vẽ, ảnh 360, hồ sơ, lỗi và ảnh hiện trường của dự án.
// - Chỉ huy trưởng lập hai album (tiến độ tuần, ảnh 360 tháng) và chia sẻ album đầu cho tư vấn giám sát của dự án (có tài khoản ngoài),
//   hạn 14 ngày, không cho tải.
import { readFile } from 'node:fs/promises';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, StandardFonts, type PDFFont } from 'pdf-lib';
import { renderTextPdf } from '../signature/pdf-text.js';
import type { ApiClient } from './fake-data-loader.js';
import { Raster, type Rgb } from './fake-image-draw.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const DAY_MS = 86_400_000;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00.000Z`) + n * DAY_MS).toISOString().slice(0, 10);
const viDay = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Lý trình (mét) → chữ "Km13+400". */
export function chainageText(m: number): string {
  const v = Math.max(0, Math.round(m));
  return `Km${Math.floor(v / 1000)}+${String(v % 1000).padStart(3, '0')}`;
}

/** Chữ "Km13+400" → mét; null nếu không đọc được. */
export function chainageMeters(text: string | null | undefined): number | null {
  const m = /^\s*Km\s*(\d+)\s*\+\s*(\d{1,3}(?:[.,]\d+)?)\s*$/i.exec(text ?? '');
  return m ? Number(m[1]) * 1000 + Math.round(Number(m[2]!.replace(',', '.'))) : null;
}

/** Chia khoảng lý trình [from, to] thành `n` đoạn liền nhau (mét nguyên). */
export function splitChainage(from: number, to: number, n: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) out.push([Math.round(from + ((to - from) * i) / n), Math.round(from + ((to - from) * (i + 1)) / n)]);
  return out;
}

/** Ba đợt bay: số ngày trước hôm nay và hệ số phần đã thi công (× tỷ lệ thực tế của kịch bản). */
export const DRONE_BATCHES = [
  { truoc: 75, heSo: 0.15, ten: 'Đợt 1 — Trước khi thi công đại trà' },
  { truoc: 35, heSo: 0.7, ten: 'Đợt 2 — Kiểm tra tiến độ tháng' },
  { truoc: 4, heSo: 1, ten: 'Đợt 3 — Cập nhật hiện trạng' },
] as const;

/** Ngày chụp ảnh 360 của mỗi điểm (số ngày trước hôm nay). */
export const PANO_DAYS = [28, 14, 2] as const;

const GRASS: Rgb = [104, 142, 78];
const EARTH: Rgb = [172, 132, 92];
const BASE: Rgb = [196, 190, 176];
const ASPHALT: Rgb = [70, 72, 76];
const WATER: Rgb = [92, 140, 178];
const CONCRETE: Rgb = [208, 208, 204];
const YELLOW: Rgb = [242, 186, 34];
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [20, 22, 24];

export interface SceneInfo {
  code: string;
  /** Lý trình tuyến của dự án (mét). */
  from: number;
  to: number;
  /** Khoảng lý trình của ảnh (mét). */
  viewFrom: number;
  viewTo: number;
  /** Tỷ lệ đã thi công 0..1. */
  progress: number;
  /** Khoảng lý trình có cầu (mét), nếu dự án có cầu. */
  bridge: [number, number] | null;
  /** Trụ cầu (mét). */
  piers: number[];
  title: string;
  date: string;
  seed: number;
}

/** Ảnh flycam (nhìn từ trên xuống) hoặc ảnh toàn tuyến của một khoảng lý trình. */
export function droneImage(s: SceneInfo, width: number, height: number): Buffer {
  const r = new Raster(width, height, GRASS);
  r.speckle(0, 0, width, height, [84, 120, 62], Math.round((width * height) / 260), s.seed);
  // Ruộng, vườn hai bên tuyến.
  for (let i = 0; i < 14; i++) {
    const x = ((s.seed * (i + 3)) % width), y = ((s.seed * (i + 7) * 13) % height);
    r.rect(x, y, 90 + ((s.seed + i * 37) % 160), 60 + ((s.seed + i * 53) % 110), i % 2 ? [128, 160, 86] : [96, 128, 70], 0.7);
  }
  const span = Math.max(1, s.viewTo - s.viewFrom);
  const xOf = (m: number) => ((m - s.viewFrom) / span) * width;
  const cy = height * 0.52;
  const yOf = (x: number) => cy + Math.sin((x / width) * Math.PI * 1.4 + s.seed) * height * 0.06;
  const band = (m0: number, m1: number, half: number, c: Rgb) => {
    const a = Math.max(s.viewFrom, m0), b = Math.min(s.viewTo, m1);
    if (b <= a) return;
    const pts: [number, number][] = [];
    const steps = 24;
    for (let i = 0; i <= steps; i++) { const x = xOf(a + ((b - a) * i) / steps); pts.push([x, yOf(x) - half]); }
    for (let i = steps; i >= 0; i--) { const x = xOf(a + ((b - a) * i) / steps); pts.push([x, yOf(x) + half]); }
    r.polygon(pts, c);
  };
  // Sông dưới cầu.
  if (s.bridge) {
    const [b0, b1] = s.bridge;
    const mid = (Math.max(b0, s.viewFrom) + Math.min(b1, s.viewTo)) / 2;
    if (b1 > s.viewFrom && b0 < s.viewTo) {
      const w = Math.max(60, (xOf(b1) - xOf(b0)) * 0.6);
      const pts: [number, number][] = [];
      for (let y = 0; y <= height; y += 20) pts.push([xOf(mid) - w / 2 + Math.sin(y / 70 + s.seed) * 30, y]);
      for (let y = height; y >= 0; y -= 20) pts.push([xOf(mid) + w / 2 + Math.sin(y / 70 + s.seed) * 30, y]);
      r.polygon(pts, WATER);
    }
  }
  const half = height * 0.07;
  const built = s.from + (s.to - s.from) * s.progress;
  const onBridge = (m: number) => s.bridge !== null && m >= s.bridge[0] && m <= s.bridge[1];
  // Hành lang tuyến (đất đã dọn), móng (đá dăm), mặt (bê tông nhựa) theo phần đã thi công.
  band(s.from, s.to, half * 1.35, EARTH);
  band(s.from, Math.min(s.to, built + (s.to - s.from) * 0.12), half, BASE);
  band(s.from, built, half * 0.8, ASPHALT);
  if (s.bridge) {
    const [b0, b1] = s.bridge;
    for (const p of s.piers) {
      if (p < s.viewFrom || p > s.viewTo) continue;
      const x = xOf(p);
      r.rect(x - 9, yOf(x) - half * 0.9, 18, half * 1.8, CONCRETE);
      r.rect(x - 9, yOf(x) - half * 0.9, 18, half * 1.8, BLACK, 0.12);
    }
    if (built > b0) band(b0, Math.min(b1, built), half * 0.55, CONCRETE);
  }
  // Vạch tim đường trên phần đã có mặt đường.
  for (let m = s.from; m < built; m += 20) {
    if (m < s.viewFrom || m > s.viewTo || onBridge(m)) continue;
    const x = xOf(m);
    r.rect(x, yOf(x) - 1, Math.max(3, xOf(m + 10) - x), 3, WHITE);
  }
  // Máy thi công ở đầu mũi thi công.
  for (let k = 0; k < 4; k++) {
    const m = built + (k - 1.5) * span * 0.04;
    if (m < s.viewFrom || m > s.viewTo) continue;
    const x = xOf(m), y = yOf(x) + (k % 2 ? -half * 0.5 : half * 0.4);
    r.rect(x - 14, y - 8, 28, 16, YELLOW);
    r.rect(x + 6, y - 8, 8, 16, BLACK, 0.4);
  }
  // Cọc lý trình mỗi 100 m (hoặc 500 m với ảnh toàn tuyến).
  const step = span > 2500 ? 500 : 100;
  for (let m = Math.ceil(s.viewFrom / step) * step; m <= s.viewTo; m += step) {
    const x = xOf(m), y = yOf(x) + half * 1.5;
    r.rect(x - 1, y, 3, 14, WHITE);
    const t = chainageText(m).toUpperCase();
    r.label(t, x - Raster.textWidth(t, 2) / 2, y + 26, 2, WHITE, BLACK, 0.55);
  }
  // Mũi tên hướng Bắc.
  r.polygon([[width - 40, 30], [width - 52, 66], [width - 40, 58], [width - 28, 66]], WHITE);
  r.text('B', width - 43, 74, 2, WHITE);
  r.label(s.title, 18, 26, 2, WHITE, BLACK);
  r.label(`${s.code} · ${chainageText(s.viewFrom)} – ${chainageText(s.viewTo)} · ${viDay(s.date)}`, 18, 62, 2, WHITE, BLACK);
  r.label('ẢNH GIẢ LẬP — KHÔNG PHẢI ẢNH CÔNG TRÌNH THẬT', 18, height - 30, 2, [255, 230, 120], BLACK);
  return r.toPng();
}

export interface PanoInfo {
  code: string;
  spot: string;
  date: string;
  /** Tỷ lệ đã thi công tại điểm 0..1. */
  progress: number;
  bridge: boolean;
  seed: number;
}

/** Ảnh 360 dạng equirectangular (rộng gấp đôi cao): trời, đồi xa, mặt đường chạy về phía trước và sau, trụ, máy, người. */
export function panoImage(s: PanoInfo, width = 1600): Buffer {
  const height = width / 2;
  const r = new Raster(width, height);
  const hz = height * 0.5;
  r.gradient(0, hz, [120, 170, 222], [214, 232, 246]);
  r.gradient(hz, height, [150, 128, 96], [112, 92, 66]);
  // Mây.
  for (let i = 0; i < 6; i++) {
    const x = (s.seed * (i + 1) * 97) % width, y = 60 + ((s.seed + i * 31) % (hz * 0.4));
    for (let k = 0; k < 4; k++) r.circle(x + k * 26, y + (k % 2) * 8, 22 + (k % 3) * 6, WHITE, 0.85);
  }
  // Đồi xa sát chân trời.
  const hills: [number, number][] = [[0, hz]];
  for (let x = 0; x <= width; x += 40) hills.push([x, hz - 18 - Math.abs(Math.sin(x / 210 + s.seed)) * 46]);
  hills.push([width, hz]);
  r.polygon(hills, [96, 134, 96]);
  r.rect(0, hz - 2, width, 4, [88, 110, 80]);
  // Mặt đường: phía trước (giữa ảnh) và phía sau (hai mép ảnh) loe ra về phía dưới.
  const road = (cx: number) => {
    r.polygon([[cx - 8, hz], [cx + 8, hz], [cx + width * 0.16, height], [cx - width * 0.16, height]], s.progress > 0.5 ? ASPHALT : BASE);
    if (s.progress > 0.5) for (let k = 0; k < 6; k++) { const t0 = k / 6, t1 = t0 + 0.06; r.polygon([[cx - 1 - t0 * 4, hz + t0 * hz], [cx + 1 + t0 * 4, hz + t0 * hz], [cx + 1 + t1 * 4, hz + t1 * hz], [cx - 1 - t1 * 4, hz + t1 * hz]], WHITE); }
  };
  road(width / 2);
  road(0);
  road(width);
  // Trụ cầu hoặc cột tường chắn hai bên, cao dần theo tiến độ.
  for (const [i, x] of [width * 0.27, width * 0.73].entries()) {
    const h = (hz * 0.25 + hz * 0.55 * s.progress) * (i ? 0.8 : 1);
    r.rect(x - 34, hz + 40 - h, 68, h, CONCRETE);
    r.rect(x + 18, hz + 40 - h, 16, h, BLACK, 0.12);
    if (s.bridge && s.progress > 0.6) r.rect(x - 120, hz + 40 - h - 18, 240, 18, CONCRETE);
    if (s.progress < 0.9) for (let k = 0; k < 6; k++) r.line(x - 44 + k * 18, hz + 40 - h - 30, x - 44 + k * 18, hz + 40, 2, [130, 90, 50]);
  }
  // Máy đào, xe ben.
  const ex = width * (0.38 + ((s.seed % 7) / 100));
  r.rect(ex - 50, hz + 70, 100, 40, YELLOW);
  r.rect(ex - 60, hz + 108, 120, 16, BLACK, 0.7);
  r.line(ex + 30, hz + 72, ex + 90, hz + 20, 10, YELLOW);
  r.line(ex + 90, hz + 20, ex + 120, hz + 80, 9, YELLOW);
  const tx = width * 0.86;
  r.rect(tx - 60, hz + 40, 80, 46, [200, 70, 48]);
  r.rect(tx + 20, hz + 52, 34, 34, [210, 210, 214]);
  r.circle(tx - 40, hz + 92, 10, BLACK);
  r.circle(tx + 30, hz + 92, 10, BLACK);
  // Công nhân (mũ vàng, áo phản quang cam) và rào tạm đỏ trắng.
  for (let k = 0; k < 5; k++) {
    const x = width * (0.55 + k * 0.025), y = hz + 120 + (k % 2) * 30;
    r.circle(x, y - 34, 7, YELLOW);
    r.rect(x - 7, y - 26, 14, 24, [250, 120, 30]);
    r.rect(x - 6, y - 2, 4, 20, [40, 50, 80]);
    r.rect(x + 2, y - 2, 4, 20, [40, 50, 80]);
  }
  for (let k = 0; k < 16; k++) r.rect(width * 0.08 + k * 26, hz + 160, 24, 10, k % 2 ? WHITE : [210, 40, 40]);
  r.label(`ẢNH 360 GIẢ LẬP · ${s.code} · ${s.spot}`, 24, 34, 3, WHITE, BLACK);
  r.label(`NGÀY ${viDay(s.date)}`, 24, 86, 3, WHITE, BLACK);
  r.label('ẢNH GIẢ LẬP — KHÔNG PHẢI ẢNH CÔNG TRÌNH THẬT', width / 2 - Raster.textWidth('ẢNH GIẢ LẬP — KHÔNG PHẢI ẢNH CÔNG TRÌNH THẬT', 2) / 2, height - 30, 2, [255, 230, 120], BLACK);
  return r.toPng();
}

const PDF_FONTS = [process.env.PDF_FONT, '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'].filter((p): p is string => Boolean(p));
async function pdfFont(doc: PDFDocument): Promise<{ font: PDFFont; ascii: boolean }> {
  for (const path of PDF_FONTS) {
    try {
      const bytes = await readFile(path);
      doc.registerFontkit(fontkit);
      return { font: await doc.embedFont(bytes, { subset: true }), ascii: false };
    } catch {
      // Thử phông kế tiếp; không có thì chữ không dấu.
    }
  }
  return { font: await doc.embedFont(StandardFonts.Helvetica), ascii: true };
}
const plain = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');

export interface SheetInfo {
  code: string;
  projectName: string;
  number: string;
  title: string;
  revision: string;
  kind: string;
  date: string;
  from: number;
  to: number;
  piers: number[];
  /** Ghi chú điều chỉnh (đám mây sửa đổi) — chỉ bản điều chỉnh. */
  change?: string;
}

/** Bản vẽ PDF khổ A3 ngang: khung, mặt bằng tuyến có cọc lý trình, trụ, khung tên; ghi "BẢN VẼ GIẢ LẬP". */
export async function drawingPdf(s: SheetInfo): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const { font, ascii } = await pdfFont(doc);
  const T = (t: string) => (ascii ? plain(t) : t);
  const page = doc.addPage([1191, 842]);
  const ink = rgb(0.1, 0.18, 0.32);
  page.drawRectangle({ x: 20, y: 20, width: 1151, height: 802, borderColor: ink, borderWidth: 2 });
  page.drawRectangle({ x: 30, y: 30, width: 1131, height: 782, borderColor: ink, borderWidth: 0.6 });
  // Mặt bằng tuyến.
  const x0 = 80, x1 = 1110, y = 520;
  const xOf = (m: number) => x0 + ((m - s.from) / Math.max(1, s.to - s.from)) * (x1 - x0);
  page.drawLine({ start: { x: x0, y: y + 22 }, end: { x: x1, y: y + 22 }, thickness: 1.2, color: ink });
  page.drawLine({ start: { x: x0, y: y - 22 }, end: { x: x1, y: y - 22 }, thickness: 1.2, color: ink });
  page.drawLine({ start: { x: x0, y }, end: { x: x1, y }, thickness: 0.6, color: rgb(0.8, 0.1, 0.1), dashArray: [12, 4, 2, 4] });
  const step = s.to - s.from > 2500 ? 500 : 100;
  for (let m = Math.ceil(s.from / step) * step; m <= s.to; m += step) {
    page.drawLine({ start: { x: xOf(m), y: y - 34 }, end: { x: xOf(m), y: y - 26 }, thickness: 1, color: ink });
    page.drawText(chainageText(m), { x: xOf(m) - 22, y: y - 48, size: 8, font, color: ink });
  }
  for (const [i, p] of s.piers.entries()) {
    page.drawRectangle({ x: xOf(p) - 6, y: y - 30, width: 12, height: 60, borderColor: ink, borderWidth: 1, color: rgb(0.92, 0.92, 0.9) });
    page.drawText(`T${i + 1}`, { x: xOf(p) - 6, y: y + 38, size: 9, font, color: ink });
  }
  page.drawText(T('MẶT BẰNG TUYẾN — TỶ LỆ 1:1000 (GIẢ LẬP)'), { x: x0, y: 760, size: 16, font, color: ink });
  page.drawText(T(s.title), { x: x0, y: 736, size: 12, font, color: ink });
  if (s.change) {
    const cx = xOf((s.from + s.to) / 2);
    page.drawEllipse({ x: cx, y: y + 70, xScale: 150, yScale: 40, borderColor: rgb(0.85, 0.1, 0.1), borderWidth: 1.5 });
    page.drawText(T(`ĐIỀU CHỈNH ${s.revision}: ${s.change}`).slice(0, 120), { x: cx - 140, y: y + 66, size: 8, font, color: rgb(0.85, 0.1, 0.1) });
  }
  // Khung tên.
  const bx = 740, by = 40;
  page.drawRectangle({ x: bx, y: by, width: 421, height: 150, borderColor: ink, borderWidth: 1 });
  const rows: [string, string][] = [
    ['Dự án', `${s.code} — ${s.projectName}`], ['Bản vẽ', s.title], ['Số hiệu', s.number], ['Phiên bản', `${s.revision} (${s.kind})`], ['Ngày', viDay(s.date)], ['Đơn vị lập', 'Công ty CP Xây lắp 368 (giả lập)'],
  ];
  rows.forEach(([k, v], i) => {
    const yy = by + 150 - 22 - i * 22;
    page.drawLine({ start: { x: bx, y: yy - 6 }, end: { x: bx + 421, y: yy - 6 }, thickness: 0.4, color: ink });
    page.drawText(T(k), { x: bx + 8, y: yy, size: 8, font, color: ink });
    page.drawText(T(v).slice(0, 70), { x: bx + 90, y: yy, size: 8, font, color: ink });
  });
  page.drawText(T('BẢN VẼ GIẢ LẬP — KHÔNG DÙNG ĐỂ THI CÔNG'), { x: 80, y: 60, size: 18, font, color: rgb(0.8, 0.1, 0.1) });
  return doc.save();
}

export interface MediaActors {
  engineer: string;
  siteManager: string;
  director: string;
}

export interface MediaSpec {
  code: string;
  projectName: string;
  projectId: string;
  today: string;
  /** Lý trình tuyến (mét). */
  from: number;
  to: number;
  /** Tỷ lệ thực tế của kịch bản 0..1. */
  actual: number;
  ownerName: string;
  /** Id người dùng của chỉ huy trưởng (người xử lý lỗi). */
  siteManagerId: string;
  /** Id tài khoản ngoài (tư vấn giám sát, chủ đầu tư) của dự án để chia sẻ album; null nếu không có. */
  externalViewerId: string | null;
  seed: number;
}

interface TreeNode {
  id: string;
  code: string;
  name: string;
  chainageFromM?: number | null;
  chainageToM?: number | null;
  children?: TreeNode[];
}

export interface MediaCount {
  banVe: number;
  phienBan: number;
  anh360: number;
  anhFlycam: number;
  hoSo: number;
  tem: number;
  album: number;
}

/** Dấu hiệu dự án đã có hồ sơ mẫu (GY-0023c). */
export const SAMPLE_DOC_NAME = 'Biên bản bàn giao mặt bằng thi công';

export type ProjectDocsSpec = Pick<MediaSpec, 'code' | 'projectName' | 'projectId' | 'today' | 'from' | 'to' | 'ownerName' | 'seed'>;

/**
 * Hồ sơ mẫu của một dự án: 6 tài liệu, một tài liệu có hai phiên bản. GY-0023c: dự án tạo trước khi có thư mục hồ sơ (M27-1, 30/11) không
 * có thư mục nào nên trước đây bước này lặng lẽ bỏ qua (tìm "ban giao mat bang" ở GLC-NA-01 ra 0) — nay bổ sung thư mục từ mẫu trước
 * (không đổi thư mục đã có). Tài liệu trùng tên đã có trong đúng thư mục thì không tạo lại.
 */
export async function loadProjectDocs(api: ApiClient, engineer: string, manager: string, s: ProjectDocsSpec): Promise<{ id: string; ten: string }[]> {
  if (!api.upload) throw new Error('Lệnh nạp cần gửi được tệp (hồ sơ giả lập).');
  const upload = api.upload.bind(api);
  const call = (method: string, path: string, body?: unknown) => api.call(method, path, body ?? {}, engineer);
  const day = (n: number) => addDays(s.today, n);
  const base = `/du-an/${s.projectId}/ho-so`;
  const tree = async () => (await call('GET', `${base}/thu-muc`)) as Json[];
  let folders = await tree();
  if (!folders.some((f) => f.loai !== 'TU_GOM')) {
    await api.call('POST', `${base}/bo-sung-tu-mau`, {}, manager);
    folders = await tree();
  }
  const legal = folders.find((f) => f.loai !== 'TU_GOM' && /pháp lý/i.test(f.ten)) ?? folders.find((f) => f.loai !== 'TU_GOM');
  const technical = folders.find((f) => f.loai !== 'TU_GOM' && /tiêu chuẩn|kỹ thuật/i.test(f.ten)) ?? legal;
  if (!legal || !technical) throw new Error(`Dự án giả lập ${s.code} không có thư mục hồ sơ để nạp tài liệu.`);
  const docs: { id: string; ten: string }[] = [];
  const pdfDoc = async (folderId: string, ten: string, meta: Record<string, string>, lines: string[]): Promise<{ id: string; moi: boolean }> => {
    const have = ((await call('GET', `${base}/thu-muc/${folderId}`)) as Json).taiLieu.find((d: Json) => d.ten === ten);
    if (have) return { id: have.id, moi: false };
    const bytes = await renderTextPdf(`${ten} — ${s.code} (GIẢ LẬP)`, [`Dự án: ${s.projectName}`, ...lines, 'Tài liệu giả lập, không có giá trị pháp lý.']);
    const row = await upload(`${base}/tai-lieu`, { thuMucId: folderId, ten, ...meta }, { name: `${plain(ten).replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}-${s.code}.pdf`, type: 'application/pdf', content: bytes }, engineer);
    const id = row.id ?? row.taiLieu?.id;
    docs.push({ id, ten });
    return { id, moi: true };
  };
  await pdfDoc(legal.id, 'Quyết định phê duyệt thiết kế bản vẽ thi công', { soVanBan: `${150 + (s.seed % 500)}/QĐ-BQLDA`, ngayVanBan: day(-70), noiBanHanh: s.ownerName, chieu: 'DEN', trichYeu: 'Phê duyệt thiết kế bản vẽ thi công và dự toán (giả lập)', nguoiKy: 'Giám đốc ban QLDA (giả lập)' }, ['Phê duyệt hồ sơ thiết kế bản vẽ thi công các hạng mục chính.']);
  await pdfDoc(legal.id, SAMPLE_DOC_NAME, { soVanBan: `BB-${s.code}-01`, ngayVanBan: day(-68), noiBanHanh: s.ownerName, chieu: 'DEN', trichYeu: `Bàn giao mặt bằng ${chainageText(s.from)} – ${chainageText(s.to)} (giả lập)` }, [`Phạm vi bàn giao: ${chainageText(s.from)} – ${chainageText(s.to)}.`, 'Các bên đã kiểm tra mốc tọa độ, cao độ tại hiện trường.']);
  await pdfDoc(technical.id, 'Chỉ dẫn kỹ thuật của dự án', { noiBanHanh: 'Tư vấn thiết kế (giả lập)', chieu: 'DEN' }, ['Yêu cầu vật liệu, thi công và nghiệm thu áp dụng cho gói thầu.']);
  await pdfDoc(technical.id, 'Quy trình kiểm tra chất lượng nội bộ', { chieu: 'NOI_BO', noiBanHanh: 'Ban chỉ huy công trường 368 (giả lập)' }, ['Trình tự tự kiểm tra trước khi mời tư vấn giám sát nghiệm thu.']);
  const surveyName = 'Khảo sát và biện pháp thi công';
  const sub = folders.find((f) => f.ten === surveyName) ?? (await call('POST', `${base}/thu-muc`, { ten: surveyName, chaId: technical.id }));
  await pdfDoc(sub.id, 'Báo cáo khảo sát địa chất bổ sung', { ngayVanBan: day(-50), noiBanHanh: 'Đơn vị khảo sát (giả lập)', chieu: 'DEN' }, ['Kết quả 6 lỗ khoan bổ sung dọc tuyến; mực nước ngầm ổn định.']);
  const method = await pdfDoc(sub.id, 'Biện pháp thi công tổng thể', { ngayVanBan: day(-45), chieu: 'DI', noiBanHanh: 'Công ty CP Xây lắp 368 (giả lập)' }, ['Trình tự thi công, bố trí mặt bằng công trường, an toàn giao thông.']);
  if (!method.moi) return docs;
  const v2 = await renderTextPdf(`Biện pháp thi công tổng thể — ${s.code} — phiên bản 2 (GIẢ LẬP)`, [`Dự án: ${s.projectName}`, 'Cập nhật theo ý kiến tư vấn giám sát: bổ sung rào chắn và đèn cảnh báo ban đêm.', 'Tài liệu giả lập, không có giá trị pháp lý.']);
  await upload(`${base}/tai-lieu/${method.id}/phien-ban`, { ghiChu: 'Cập nhật theo ý kiến tư vấn giám sát (giả lập)' }, { name: `bien-phap-thi-cong-v2-${s.code}.pdf`, type: 'application/pdf', content: v2 }, engineer);
  return docs;
}

export async function loadProjectMedia(api: ApiClient, a: MediaActors, s: MediaSpec): Promise<MediaCount> {
  if (!api.upload) throw new Error('Lệnh nạp cần gửi được tệp (ảnh, bản vẽ giả lập).');
  const upload = api.upload.bind(api);
  const call = (token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? {}, token);
  const day = (n: number) => addDays(s.today, n);
  const count: MediaCount = { banVe: 0, phienBan: 0, anh360: 0, anhFlycam: 0, hoSo: 0, tem: 0, album: 0 };

  // Hạng mục, trụ, cầu từ cây hạng mục của dự án.
  const tree = (await call(a.siteManager, 'GET', `/du-an/${s.projectId}/hang-muc`)) as TreeNode[];
  const all: TreeNode[] = [];
  const walk = (nodes: TreeNode[]) => nodes.forEach((n) => { all.push(n); walk(n.children ?? []); });
  walk(tree);
  const isBridge = (n: TreeNode) => /cầu/i.test(n.name);
  const bridgeNode = all.find(isBridge);
  const piers = all.filter((n) => /^T\d+$/.test(n.code) && typeof n.chainageFromM === 'number').map((n) => n.chainageFromM!);
  const bridge: [number, number] | null = bridgeNode
    ? [piers.length ? Math.min(...piers) - 40 : s.from, piers.length ? Math.max(...piers) + 40 : Math.min(s.to, s.from + 300)]
    : null;
  // Bản vẽ bố trí chung cho tối đa 4 hạng mục: ưu tiên hạng mục cấp 2 (mố, trụ, đoạn tuyến), xen kẽ giữa các hạng mục cấp 1.
  const second = tree.map((n) => n.children ?? []);
  const interleaved: TreeNode[] = [];
  for (let i = 0; interleaved.length < 4 && second.some((c) => c.length > i); i++) for (const c of second) if (c[i] && interleaved.length < 4) interleaved.push(c[i]!);
  const top = interleaved.length >= 2 ? interleaved : tree.slice(0, 4);

  // 1. Bản vẽ.
  const attachPdf = async (revisionId: string, sheet: SheetInfo) => {
    const bytes = await drawingPdf(sheet);
    await upload('/tep', { doiTuong: 'DrawingRevision', doiTuongId: revisionId }, { name: `${sheet.number}-${sheet.revision}.pdf`, type: 'application/pdf', content: bytes }, a.engineer);
  };
  const revOf = (d: Json, label: string) => (d.phienBan as Json[]).find((r) => r.kyHieu === label);
  const addRevision = async (drawingId: string, number: string, title: string, label: string, kind: string, date: string, change?: string) => {
    const d = await call(a.engineer, 'POST', `/ban-ve/${drawingId}/phien-ban`, { kyHieu: label, loai: kind, noiDungThayDoi: change ?? (kind === 'HOAN_CONG' ? 'Bản vẽ hoàn công theo thực tế thi công (giả lập).' : null) });
    const rev = revOf(d, label);
    await attachPdf(rev.id, { code: s.code, projectName: s.projectName, number, title, revision: label, kind, date, from: s.from, to: s.to, piers, change });
    count.phienBan++;
    return rev.id as string;
  };
  // GL-8b2 (docs/74 VC-1): luôn chia sẻ để xem xét rồi mới ghi nhận duyệt. Công ty bật cấu hình "bắt buộc chia sẻ trước khi phát hành" thì máy
  // chủ từ chối duyệt thẳng, làm cả phần ảnh của dự án bị xếp dở dang.
  const share = (revisionId: string, note: string) => call(a.engineer, 'POST', `/ban-ve/phien-ban/${revisionId}/chia-se`, { ghiChu: note });
  const shareAndApprove = async (revisionId: string, date: string, ref: string, note = 'Gửi giám đốc dự án xem xét trước khi ghi nhận duyệt (giả lập).') => {
    await share(revisionId, note);
    await call(a.director, 'POST', `/ban-ve/phien-ban/${revisionId}/duyet`, { nguoiDuyet: `${s.ownerName}`, vanBanDuyet: ref, ngayDuyet: date });
  };
  const newDrawing = async (number: string, title: string, discipline: string, wbsId: string | null) => {
    const d = await call(a.engineer, 'POST', `/du-an/${s.projectId}/ban-ve`, { soHieu: number, ten: title, boMon: discipline, hangMucId: wbsId });
    count.banVe++;
    return d.id as string;
  };

  const planNo = `${s.code}-MB-01`;
  const planTitle = `Mặt bằng tổng thể tuyến ${chainageText(s.from)} – ${chainageText(s.to)}`;
  const plan = await newDrawing(planNo, planTitle, 'Tổng thể', null);
  const planA = await addRevision(plan, planNo, planTitle, 'A', 'THIET_KE', day(-62));
  await shareAndApprove(planA, day(-60), `QĐ số ${100 + (s.seed % 800)}/QĐ-BQLDA ngày ${viDay(day(-60))} (giả lập)`);
  const sheets: { id: string; number: string; title: string; wbsId: string; revA: string }[] = [];
  for (const [i, node] of top.entries()) {
    const number = `${s.code}-BV-${String(i + 1).padStart(2, '0')}`;
    const title = `Bố trí chung ${node.name}`;
    const id = await newDrawing(number, title, /cầu|mố|trụ|nhịp|dầm/i.test(node.name) ? 'Kết cấu cầu' : 'Đường', node.id);
    const revA = await addRevision(id, number, title, 'A', 'THIET_KE', day(-58));
    await shareAndApprove(revA, day(-56), `QĐ số ${200 + i + (s.seed % 700)}/QĐ-BQLDA ngày ${viDay(day(-56))} (giả lập)`);
    sheets.push({ id, number, title, wbsId: node.id, revA });
  }
  // Theo dõi: chỉ huy trưởng cả dự án, kỹ thuật hạng mục đầu.
  await call(a.siteManager, 'POST', `/du-an/${s.projectId}/ban-ve/theo-doi`, { phamVi: 'DU_AN' });
  if (sheets[0]) await call(a.engineer, 'POST', `/du-an/${s.projectId}/ban-ve/theo-doi`, { phamVi: 'HANG_MUC', hangMucId: sheets[0].wbsId });
  await call(a.engineer, 'POST', `/ban-ve/phien-ban/${planA}/da-xem`);
  // MB-01 bản B: điều chỉnh, chia sẻ, duyệt → bản A bị thay thế, người theo dõi có dòng chờ xác nhận.
  const midKm = chainageText((s.from + s.to) / 2);
  const planB = await addRevision(plan, planNo, planTitle, 'B', 'DIEU_CHINH', day(-22), `Điều chỉnh tuyến đường công vụ tạm và bãi tập kết vật liệu quanh ${midKm} (giả lập)`);
  await shareAndApprove(planB, day(-20), `Văn bản số ${300 + (s.seed % 600)}/BQLDA-KT ngày ${viDay(day(-20))} (giả lập)`, 'Gửi chỉ huy trưởng, giám đốc dự án xem xét (giả lập).');
  await call(a.siteManager, 'POST', `/ban-ve/phien-ban/${planB}/da-xem`);
  if (sheets[1]) await addRevision(sheets[1].id, sheets[1].number, sheets[1].title, 'B', 'DIEU_CHINH', day(-3), 'Bổ sung chi tiết rãnh dọc đoạn qua khu dân cư (giả lập)');
  if (sheets[2]) {
    const rev = await addRevision(sheets[2].id, sheets[2].number, sheets[2].title, 'B', 'DIEU_CHINH', day(-6), 'Thay đổi cao độ đáy móng theo kết quả khoan bổ sung (giả lập)');
    await share(rev, 'Chờ giám đốc dự án xem xét (giả lập).');
  }
  if (sheets[3]) {
    const rev = await addRevision(sheets[3].id, sheets[3].number, sheets[3].title, 'HC-01', 'HOAN_CONG', day(-9));
    await shareAndApprove(rev, day(-7), `Biên bản nghiệm thu hoàn thành hạng mục ngày ${viDay(day(-8))} (giả lập)`);
  }
  // Đánh dấu và ghim trên MB-01 bản B.
  await call(a.siteManager, 'POST', `/ban-ve/phien-ban/${planB}/danh-dau`, { loai: 'KHUNG', mau: 'DO', xPhanVan: 4200, yPhanVan: 3800, rongPhanVan: 1600, caoPhanVan: 1400, noiDung: 'Khu vực bãi tập kết mới — kiểm tra lại thoát nước (giả lập)' });
  await call(a.siteManager, 'POST', `/ban-ve/phien-ban/${planB}/danh-dau`, { loai: 'MUI_TEN', mau: 'XANH_DAM', xPhanVan: 2500, yPhanVan: 6000, x2PhanVan: 4100, y2PhanVan: 4700, noiDung: 'Hướng xe vận chuyển vào bãi (giả lập)' });
  await call(a.siteManager, 'POST', `/ban-ve/phien-ban/${planB}/danh-dau`, { loai: 'GHI_CHU', mau: 'VANG', xPhanVan: 7000, yPhanVan: 2500, noiDung: 'Đã thống nhất với tư vấn giám sát tại cuộc họp tuần (giả lập)' });
  if (sheets[0]) await call(a.siteManager, 'POST', `/ban-ve/phien-ban/${sheets[0].revA}/danh-dau`, { loai: 'TO', mau: 'XANH', xPhanVan: 3000, yPhanVan: 3000, rongPhanVan: 2000, caoPhanVan: 1500, noiDung: 'Phần đã thi công xong (giả lập)' });
  const issues = (await call(a.siteManager, 'GET', `/du-an/${s.projectId}/ton-tai`)) as Json[];
  const openIssue = issues.find((i) => i.trangThai === 'MO') ?? issues[0];
  if (openIssue) {
    await call(a.siteManager, 'POST', `/ban-ve/phien-ban/${planB}/ghim`, { loai: 'TON_TAI', tonTaiId: openIssue.id, xPhanVan: 5200, yPhanVan: 4400, ghiChu: 'Vị trí tồn tại trên mặt bằng (giả lập)', nguoiXuLyId: s.siteManagerId });
  }

  // 2. Điểm chụp 360 trên MB-01 bản B, ba ngày chụp mỗi điểm; một ảnh 360 đặt tay.
  const spots = splitChainage(s.from, s.to, 4).map(([m0, m1], i) => ({ name: `P${i + 1} — ${chainageText((m0 + m1) / 2)}`, m: (m0 + m1) / 2, x: 1200 + i * 2400 }));
  const latest: { id: string; m: number }[] = [];
  for (const [i, spot] of spots.entries()) {
    const point = await call(a.engineer, 'POST', `/du-an/${s.projectId}/diem-chup-360`, { phienBanId: planB, ten: spot.name, xPhanVan: spot.x, yPhanVan: 5000, ghiChu: 'Điểm chụp cố định, đặt máy trên cọc mốc (giả lập)' });
    let last = '';
    for (const before of PANO_DAYS) {
      const date = day(-before);
      const progress = Math.min(1, s.actual * (1 - before / 60) + (spot.m <= s.from + (s.to - s.from) * s.actual ? 0.25 : 0));
      const png = panoImage({ code: s.code, spot: spot.name, date, progress, bridge: Boolean(bridge && spot.m >= bridge[0] && spot.m <= bridge[1]), seed: s.seed + i * 17 + before });
      const photo = await upload(`/diem-chup-360/${point.id}/anh`, { ngay: date, ghiChu: `Chụp định kỳ ${before} ngày trước (giả lập)` }, { name: `360-${s.code}-P${i + 1}-${date}.png`, type: 'image/png', content: png }, a.engineer);
      last = photo.id;
      count.anh360++;
    }
    latest.push({ id: last, m: spot.m });
  }
  if (sheets[0]) {
    const date = day(-5);
    const png = panoImage({ code: s.code, spot: `Đặt tay — ${sheets[0].number}`, date, progress: s.actual, bridge: Boolean(bridge), seed: s.seed + 99 });
    await upload(`/ban-ve/phien-ban/${sheets[0].revA}/anh-360`, { diem: `Kiểm tra ${top[0]!.name}`.slice(0, 80), xPhanVan: '5000', yPhanVan: '5000', ngay: date, ghiChu: 'Ảnh kiểm tra hiện trường hạng mục (giả lập)' }, { name: `360-${s.code}-dat-tay.png`, type: 'image/png', content: png }, a.engineer);
    count.anh360++;
  }
  const wbsAt = (m: number) => all.filter((n) => typeof n.chainageFromM === 'number' && n.chainageFromM! <= m).sort((x, y) => (y.chainageFromM ?? 0) - (x.chainageFromM ?? 0))[0]?.id ?? top[0]?.id ?? null;
  if (latest[0]) await call(a.engineer, 'POST', `/anh-360/${latest[0].id}/ghim`, { loai: 'AN_TOAN', xPhanVan: 5600, yPhanVan: 6200, mucDo: 'TRUNG_BINH', tieuDe: 'Công nhân làm việc gần máy đào không có người cảnh giới (giả lập)', moTa: 'Phát hiện khi xem ảnh 360 định kỳ.', hangMucId: wbsAt(latest[0].m), nguoiXuLyId: s.siteManagerId, hanSua: day(5) });
  if (latest[1]) await call(a.engineer, 'POST', `/anh-360/${latest[1].id}/ghim`, { loai: 'CHAT_LUONG', xPhanVan: 2700, yPhanVan: 5200, mucDo: 'NHE', tieuDe: 'Ván khuôn thân trụ hở mạch, cần chèn kín trước khi đổ bê tông (giả lập)', hangMucId: wbsAt(latest[1].m), nguoiXuLyId: s.siteManagerId, hanSua: day(-1) });
  if (latest[2] && openIssue) await call(a.engineer, 'POST', `/anh-360/${latest[2].id}/ghim`, { loai: 'VE_SINH', xPhanVan: 900, yPhanVan: 7000, tonTaiId: openIssue.id, ghiChu: 'Cùng vị trí với tồn tại đã mở (giả lập)' });

  // 3. Flycam: ba đợt bay, mỗi đợt 5 ảnh flycam theo lý trình và 1 ảnh toàn tuyến.
  for (const [b, batch] of DRONE_BATCHES.entries()) {
    const date = day(-batch.truoc);
    const created = await call(a.engineer, 'POST', `/du-an/${s.projectId}/anh-tuyen/dot`, { ten: batch.ten, ngayChup: date, lyTrinhTu: chainageText(s.from), lyTrinhDen: chainageText(s.to), ghiChu: 'Bay bằng flycam của ban chỉ huy, độ cao 80–120 m (giả lập)' });
    const progress = s.actual * batch.heSo;
    for (const [i, [m0, m1]] of splitChainage(s.from, s.to, 5).entries()) {
      const png = droneImage({ code: s.code, from: s.from, to: s.to, viewFrom: m0, viewTo: m1, progress, bridge, piers, title: `ẢNH FLYCAM GIẢ LẬP — ${batch.ten.split(' — ')[0]!}`, date, seed: s.seed + b * 31 + i * 7 }, 1200, 800);
      await upload(`/anh-tuyen/dot/${created.id}/anh`, {
        loai: 'FLYCAM', lyTrinhTu: chainageText(m0), lyTrinhDen: chainageText(m1), ngayChup: date, tieuDe: `Flycam ${chainageText(m0)} – ${chainageText(m1)}`,
        hangMucId: wbsAt((m0 + m1) / 2) ?? '', doCaoMet: String(80 + ((s.seed + i * 13) % 40)), huongDo: String((s.seed + i * 47) % 360), ghiChu: 'Ảnh nhìn thẳng xuống (giả lập)',
      }, { name: `flycam-${s.code}-d${b + 1}-${i + 1}.png`, type: 'image/png', content: png }, a.engineer);
      count.anhFlycam++;
    }
    const whole = droneImage({ code: s.code, from: s.from, to: s.to, viewFrom: s.from, viewTo: s.to, progress, bridge, piers, title: `ẢNH TOÀN TUYẾN GIẢ LẬP — ${batch.ten.split(' — ')[0]!}`, date, seed: s.seed + b * 31 }, 2000, 520);
    await upload(`/anh-tuyen/dot/${created.id}/anh`, { loai: 'TOAN_TUYEN', lyTrinhTu: chainageText(s.from), lyTrinhDen: chainageText(s.to), ngayChup: date, tieuDe: 'Ảnh ghép toàn tuyến', doCaoMet: '150', ghiChu: 'Ghép từ các ảnh flycam của đợt (giả lập)' }, { name: `toan-tuyen-${s.code}-d${b + 1}.png`, type: 'image/png', content: whole }, a.engineer);
    count.anhFlycam++;
  }

  // 4. Hồ sơ dự án.
  const docs = await loadProjectDocs(api, a.engineer, a.director, s);
  count.hoSo += docs.length;

  // 5. Tem vị trí gắn bản vẽ, ảnh 360, hồ sơ, lỗi, ảnh hiện trường.
  const tagNodes = [
    ...all.filter((n) => /^T\d+$/.test(n.code)).slice(0, 2).map((n) => ({ loai: 'TRU', n })),
    ...all.filter((n) => /^N\d+$/.test(n.code)).slice(0, 1).map((n) => ({ loai: 'NHIP', n })),
  ];
  const fallback = splitChainage(s.from, s.to, Math.max(1, 4 - tagNodes.length));
  const photos360 = ((await call(a.engineer, 'GET', `/du-an/${s.projectId}/anh-360`)) as Json).anh as Json[];
  const fieldIssues = (await call(a.engineer, 'GET', `/du-an/${s.projectId}/ton-tai`)) as Json[];
  const imageAttachment = await firstIssueImage(call, a.engineer, fieldIssues);
  const makeTag = async (loai: string, ten: string, wbsId: string | null, m0: number | null, m1: number | null) => {
    const tag = await call(a.engineer, 'POST', `/du-an/${s.projectId}/tem-vi-tri`, { loai, ten, hangMucId: wbsId, lyTrinhTu: m0 === null ? null : chainageText(m0), lyTrinhDen: m1 === null ? null : chainageText(m1), ghiChu: 'Tem dán tại hiện trường, quét mã để xem hồ sơ vị trí (giả lập)' });
    count.tem++;
    return tag.id as string;
  };
  const link = (tagId: string, loai: string, id: string | null | undefined) => (id ? call(a.engineer, 'POST', `/tem-vi-tri/${tagId}/gan`, { loai, doiTuongId: id }) : Promise.resolve(null));
  const tagIds: string[] = [];
  for (const { loai, n } of tagNodes) tagIds.push(await makeTag(loai, `${n.code} — ${n.name}`.slice(0, 120), n.id, n.chainageFromM ?? null, n.chainageToM ?? null));
  for (const [m0, m1] of fallback) tagIds.push(await makeTag('LY_TRINH', `Đoạn ${chainageText(m0)} – ${chainageText(m1)}`, wbsAt((m0 + m1) / 2), m0, m1));
  for (const [i, tagId] of tagIds.entries()) {
    await link(tagId, 'BAN_VE', i === 0 && sheets[0] ? sheets[0].id : plan);
    await link(tagId, 'ANH_360', photos360[i % Math.max(1, photos360.length)]?.id);
    if (i === 0) {
      await link(tagId, 'HO_SO', docs[0]?.id);
      await link(tagId, 'LOI', fieldIssues[0]?.id);
      await link(tagId, 'ANH', imageAttachment);
    }
  }

  // 6. Album ảnh: tiến độ tuần, ảnh 360 tháng; chia sẻ album đầu cho tư vấn giám sát (nếu dự án có tài khoản ngoài).
  const candidates = (await call(a.siteManager, 'GET', `/du-an/${s.projectId}/album-anh/anh-ung-vien`)) as Json;
  const pool: Json[] = Array.isArray(candidates) ? candidates : [...(candidates.anh360 ?? []), ...(candidates.anhHienTruong ?? []), ...(candidates.anh ?? [])];
  const weekly = await call(a.siteManager, 'POST', `/du-an/${s.projectId}/album-anh`, { ten: `Ảnh giao ban tuần ${viDay(day(-6))} – ${viDay(s.today)}`, tuNgay: day(-6), denNgay: s.today, ghiChu: 'Ảnh gửi tư vấn giám sát trước cuộc họp tuần (giả lập)' });
  const recent = pool.filter((p) => p.loai === 'ANH_HIEN_TRUONG' || String(p.ngay ?? p.ngayChup ?? '').slice(0, 10) >= day(-6)).slice(0, 8);
  if (recent.length) await call(a.siteManager, 'POST', `/album-anh/${weekly.id}/anh`, { anh: recent.map((p) => ({ loai: p.loai, id: p.id, chuThich: p.loai === 'ANH_360' ? `Ảnh 360 ${p.diem ?? ''}`.trim() : 'Ảnh hiện trường' })) });
  count.album++;
  const monthly = await call(a.siteManager, 'POST', `/du-an/${s.projectId}/album-anh`, { ten: 'Ảnh 360 các điểm chụp trong tháng', tuNgay: day(-30), denNgay: s.today });
  const all360 = pool.filter((p) => p.loai === 'ANH_360').slice(0, 20);
  if (all360.length) await call(a.siteManager, 'POST', `/album-anh/${monthly.id}/anh`, { anh: all360.map((p) => ({ loai: 'ANH_360', id: p.id })) });
  count.album++;
  if (s.externalViewerId) {
    await call(a.siteManager, 'POST', `/album-anh/${weekly.id}/chia-se`, { nguoiDungId: s.externalViewerId, choTai: false, hetHan: `${day(14)}T23:59:00.000Z`, lyDo: 'Gửi tư vấn giám sát xem trước cuộc họp giao ban tuần (giả lập)' });
  }
  return count;
}

/** Ảnh đính kèm đầu tiên của các tồn tại hiện trường (ảnh giả lập của GL-5d2) — để gắn vào tem vị trí. */
async function firstIssueImage(call: (t: string, m: string, p: string, b?: unknown) => Promise<Json>, token: string, issues: Json[]): Promise<string | null> {
  for (const issue of issues.slice(0, 4)) {
    try {
      const files = (await call(token, 'GET', `/tep?doiTuong=SiteIssue&doiTuongId=${issue.id}`)) as Json[];
      const img = files.find((f) => String(f.loaiTep ?? f.mimeType ?? f.kieu ?? '').startsWith('image/'));
      if (img) return img.id;
    } catch {
      // Không đọc được tệp thì bỏ qua phần gắn ảnh hiện trường.
    }
  }
  return null;
}
