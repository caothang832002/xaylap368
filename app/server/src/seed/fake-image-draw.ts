// GL-8b (docs/59): bộ vẽ ảnh đơn giản cho dữ liệu GIẢ LẬP — vẽ điểm ảnh bằng mã, ghi ra PNG (pngjs). Không dùng ảnh có sẵn, không tải ảnh
// trên mạng. Chữ dùng phông chấm 5×7 tự vẽ, có dấu tiếng Việt (tách dấu bằng chuẩn hóa NFD), chỉ chữ in hoa.
import { createRequire } from 'node:module';

// pngjs (MIT) không kèm khai báo kiểu: khai báo phần dùng tới, như overview/field-photo-thumbnail.ts.
interface PngImage {
  data: Buffer;
}
interface PngCtor {
  new (opts: { width: number; height: number }): PngImage;
  sync: { write(png: PngImage, opts?: { colorType?: number }): Buffer };
}
const { PNG } = createRequire(import.meta.url)('pngjs') as { PNG: PngCtor };

export type Rgb = readonly [number, number, number];

/** Phông chấm 5×7: mỗi ký tự 7 hàng, mỗi hàng 5 điểm ('#' là điểm sáng). */
const GLYPHS: Record<string, string> = {
  A: '.###.|#...#|#...#|#####|#...#|#...#|#...#', B: '####.|#...#|#...#|####.|#...#|#...#|####.', C: '.###.|#...#|#....|#....|#....|#...#|.###.',
  D: '####.|#...#|#...#|#...#|#...#|#...#|####.', E: '#####|#....|#....|####.|#....|#....|#####', F: '#####|#....|#....|####.|#....|#....|#....',
  G: '.###.|#...#|#....|#.###|#...#|#...#|.###.', H: '#...#|#...#|#...#|#####|#...#|#...#|#...#', I: '.###.|..#..|..#..|..#..|..#..|..#..|.###.',
  J: '..###|...#.|...#.|...#.|...#.|#..#.|.##..', K: '#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#', L: '#....|#....|#....|#....|#....|#....|#####',
  M: '#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#', N: '#...#|##..#|#.#.#|#..##|#...#|#...#|#...#', O: '.###.|#...#|#...#|#...#|#...#|#...#|.###.',
  P: '####.|#...#|#...#|####.|#....|#....|#....', Q: '.###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#', R: '####.|#...#|#...#|####.|#.#..|#..#.|#...#',
  S: '.####|#....|#....|.###.|....#|....#|####.', T: '#####|..#..|..#..|..#..|..#..|..#..|..#..', U: '#...#|#...#|#...#|#...#|#...#|#...#|.###.',
  V: '#...#|#...#|#...#|#...#|#...#|.#.#.|..#..', W: '#...#|#...#|#...#|#.#.#|#.#.#|##.##|#...#', X: '#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#',
  Y: '#...#|#...#|.#.#.|..#..|..#..|..#..|..#..', Z: '#####|....#|...#.|..#..|.#...|#....|#####',
  '0': '.###.|#...#|#..##|#.#.#|##..#|#...#|.###.', '1': '..#..|.##..|..#..|..#..|..#..|..#..|.###.', '2': '.###.|#...#|....#|...#.|..#..|.#...|#####',
  '3': '####.|....#|....#|.###.|....#|....#|####.', '4': '...#.|..##.|.#.#.|#..#.|#####|...#.|...#.', '5': '#####|#....|####.|....#|....#|#...#|.###.',
  '6': '.###.|#....|#....|####.|#...#|#...#|.###.', '7': '#####|....#|...#.|..#..|.#...|.#...|.#...', '8': '.###.|#...#|#...#|.###.|#...#|#...#|.###.',
  '9': '.###.|#...#|#...#|.####|....#|....#|.###.', '+': '.....|..#..|..#..|#####|..#..|..#..|.....', '-': '.....|.....|.....|#####|.....|.....|.....',
  '.': '.....|.....|.....|.....|.....|.##..|.##..', ',': '.....|.....|.....|.....|.##..|..#..|.#...', ':': '.....|.##..|.##..|.....|.##..|.##..|.....',
  '/': '....#|....#|...#.|..#..|.#...|#....|#....', '(': '...#.|..#..|.#...|.#...|.#...|..#..|...#.', ')': '.#...|..#..|...#.|...#.|...#.|..#..|.#...',
  '%': '##..#|##..#|...#.|..#..|.#...|#..##|#..##', '–': '.....|.....|.....|#####|.....|.....|.....', '—': '.....|.....|.....|#####|.....|.....|.....',
  '×': '.....|#...#|.#.#.|..#..|.#.#.|#...#|.....', ' ': '.....|.....|.....|.....|.....|.....|.....',
};

/** Dấu (ký tự kết hợp sau NFD) → các điểm (cột, hàng) so với góc trên của chữ; hàng âm là phía trên. */
const MARKS: Record<string, [number, number][]> = {
  '̀': [[1, -3], [2, -2]], // huyền
  '́': [[3, -3], [2, -2]], // sắc
  '̉': [[1, -4], [2, -4], [3, -3], [2, -2]], // hỏi
  '̃': [[0, -2], [1, -3], [2, -2], [3, -3]], // ngã
  '̂': [[1, -1], [2, -2], [3, -1]], // mũ
  '̆': [[1, -2], [2, -1], [3, -2]], // trăng
  '̛': [[5, 0], [5, -1]], // móc (Ơ, Ư)
  '̣': [[2, 8]], // nặng
};
const STACKED = new Set(['̂', '̆']);

export class Raster {
  readonly data: Buffer;
  readonly width: number;
  readonly height: number;
  constructor(width: number, height: number, background: Rgb = [255, 255, 255]) {
    this.width = width;
    this.height = height;
    this.data = Buffer.alloc(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      this.data[i * 4] = background[0];
      this.data[i * 4 + 1] = background[1];
      this.data[i * 4 + 2] = background[2];
      this.data[i * 4 + 3] = 255;
    }
  }

  private put(x: number, y: number, c: Rgb, alpha = 1): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 4;
    if (alpha >= 1) {
      this.data[i] = c[0];
      this.data[i + 1] = c[1];
      this.data[i + 2] = c[2];
    } else {
      this.data[i] = Math.round(this.data[i]! * (1 - alpha) + c[0] * alpha);
      this.data[i + 1] = Math.round(this.data[i + 1]! * (1 - alpha) + c[1] * alpha);
      this.data[i + 2] = Math.round(this.data[i + 2]! * (1 - alpha) + c[2] * alpha);
    }
  }

  rect(x: number, y: number, w: number, h: number, c: Rgb, alpha = 1): void {
    const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.width, Math.round(x + w)), y1 = Math.min(this.height, Math.round(y + h));
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) this.put(xx, yy, c, alpha);
  }

  /** Tô đa giác (quy tắc chẵn – lẻ, quét theo hàng). */
  polygon(points: readonly (readonly [number, number])[], c: Rgb, alpha = 1): void {
    if (points.length < 3) return;
    const ys = points.map((p) => p[1]);
    const yMin = Math.max(0, Math.floor(Math.min(...ys))), yMax = Math.min(this.height - 1, Math.ceil(Math.max(...ys)));
    for (let y = yMin; y <= yMax; y++) {
      const sy = y + 0.5;
      const xs: number[] = [];
      for (let i = 0; i < points.length; i++) {
        const [ax, ay] = points[i]!;
        const [bx, by] = points[(i + 1) % points.length]!;
        if ((ay <= sy && by > sy) || (by <= sy && ay > sy)) xs.push(ax + ((sy - ay) / (by - ay)) * (bx - ax));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const from = Math.max(0, Math.round(xs[k]!)), to = Math.min(this.width, Math.round(xs[k + 1]!));
        for (let x = from; x < to; x++) this.put(x, y, c, alpha);
      }
    }
  }

  /** Đoạn thẳng có bề dày (tô thành hình chữ nhật xoay). */
  line(x0: number, y0: number, x1: number, y1: number, thick: number, c: Rgb, alpha = 1): void {
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * (thick / 2), ny = (dx / len) * (thick / 2);
    this.polygon([[x0 + nx, y0 + ny], [x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x0 - nx, y0 - ny]], c, alpha);
  }

  polyline(points: readonly (readonly [number, number])[], thick: number, c: Rgb, alpha = 1): void {
    for (let i = 0; i + 1 < points.length; i++) this.line(points[i]![0], points[i]![1], points[i + 1]![0], points[i + 1]![1], thick, c, alpha);
  }

  circle(cx: number, cy: number, r: number, c: Rgb, alpha = 1): void {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) this.put(x, y, c, alpha);
    }
  }

  /** Dải màu dọc từ màu `top` đến `bottom` trong khoảng hàng [y0, y1). */
  gradient(y0: number, y1: number, top: Rgb, bottom: Rgb): void {
    for (let y = Math.max(0, y0); y < Math.min(this.height, y1); y++) {
      const t = (y - y0) / Math.max(1, y1 - y0 - 1);
      const c: Rgb = [top[0] + (bottom[0] - top[0]) * t, top[1] + (bottom[1] - top[1]) * t, top[2] + (bottom[2] - top[2]) * t].map(Math.round) as unknown as Rgb;
      for (let x = 0; x < this.width; x++) this.put(x, y, c);
    }
  }

  /** Chấm lốm đốm theo hạt giống (cỏ, sỏi) — tất định. */
  speckle(x: number, y: number, w: number, h: number, c: Rgb, count: number, seed: number): void {
    let s = seed >>> 0 || 1;
    const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
    for (let i = 0; i < count; i++) this.rect(x + rnd() * w, y + rnd() * h, 2, 2, c, 0.6);
  }

  /** Độ rộng (điểm ảnh) của dòng chữ với cỡ `scale`. */
  static textWidth(text: string, scale: number): number {
    return [...text.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '')].length * 6 * scale - scale;
  }

  /** Chữ in hoa phông chấm; (x, y) là góc trên của chữ (dấu vẽ phía trên y). */
  text(text: string, x: number, y: number, scale: number, c: Rgb): void {
    let cx = x;
    for (const cluster of text.toUpperCase().normalize('NFC')) {
      const parts = [...cluster.normalize('NFD')];
      const base = parts[0] === 'Đ' ? 'D' : parts[0]!;
      const glyph = (GLYPHS[base] ?? GLYPHS[' ']!).split('|');
      glyph.forEach((row, ry) => [...row].forEach((ch, rx) => ch === '#' && this.rect(cx + rx * scale, y + ry * scale, scale, scale, c)));
      if (parts[0] === 'Đ') for (const px of [-1, 0, 1, 2]) this.rect(cx + px * scale, y + 3 * scale, scale, scale, c);
      const stacked = parts.some((m) => STACKED.has(m));
      for (const mark of parts.slice(1)) {
        const lift = stacked && !STACKED.has(mark) && mark !== '̣' && mark !== '̛' ? -2 : 0;
        for (const [mx, my] of MARKS[mark] ?? []) this.rect(cx + mx * scale, y + (my + lift) * scale, scale, scale, c);
      }
      cx += 6 * scale;
    }
  }

  /** Nhãn chữ trên nền hộp màu (đệm 1 ô chữ quanh chữ, chừa chỗ cho dấu). */
  label(text: string, x: number, y: number, scale: number, fg: Rgb, bg: Rgb, alpha = 0.85): void {
    const w = Raster.textWidth(text, scale);
    this.rect(x - 2 * scale, y - 6 * scale, w + 4 * scale, 16 * scale, bg, alpha);
    this.text(text, x, y, scale, fg);
  }

  toPng(): Buffer {
    const png = new PNG({ width: this.width, height: this.height });
    this.data.copy(png.data);
    return PNG.sync.write(png, { colorType: 2 });
  }
}

/**
 * Ảnh hiện trường giả lập dạng PNG (320×180): trời, nền đất, một vệt đường và máy đơn giản, nhãn "ẢNH GIẢ LẬP" và dòng chú thích.
 * Thay cho ảnh SVG trước đây: máy chủ chỉ làm ảnh thu nhỏ cho JPEG/PNG (không nhận SVG vì có thể chứa mã), nên ảnh SVG hiện thành ô trống.
 * Cùng chú thích cho cùng ảnh (màu theo mã băm của chữ), để chạy lại không sinh khác.
 */
export function fakeSitePhotoPng(caption: string): Buffer {
  let h = 0;
  for (const ch of caption) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  const r = new Raster(320, 180);
  r.gradient(0, 110, [182, 214, 236], [226, 238, 245]);
  r.rect(0, 110, 320, 70, [176 + (h % 20), 150 + (h % 16), 116]);
  r.speckle(0, 112, 320, 66, [140, 118, 90], 260, h);
  r.polygon([[110, 180], [150, 110], [176, 110], [230, 180]], [96, 98, 102]);
  r.line(163, 116, 163, 178, 2, [236, 236, 230], 0.8);
  const x = 30 + (h % 140);
  r.rect(x, 96, 46, 18, [232, 160, 32]);
  r.rect(x + 30, 84, 16, 14, [232, 160, 32]);
  r.line(x + 40, 86, x + 72, 66, 4, [210, 140, 24]);
  r.line(x + 72, 66, x + 86, 92, 4, [210, 140, 24]);
  r.circle(x + 8, 116, 6, [40, 40, 40]);
  r.circle(x + 38, 116, 6, [40, 40, 40]);
  r.label('ẢNH GIẢ LẬP', 8, 8, 2, [255, 255, 255], [180, 30, 30]);
  r.label(caption.slice(0, 44), 8, 158, 1, [255, 255, 255], [20, 40, 34]);
  return r.toPng();
}
