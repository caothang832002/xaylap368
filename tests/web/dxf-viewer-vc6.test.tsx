// VC-6 (docs/74): xem bản vẽ DXF trên trình duyệt. Bản vẽ giả lập data/gia-lap/vc6-ban-ve-gia-lap.dxf (viết tay, không phải bản vẽ thật).
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DxfViewer, { parseDxfScene } from '../../app/web/src/docstore/DxfViewer';
import { bulgePoints, cssColor, dxfEncoding, fitViewBox, plainMtext } from '../../app/web/src/docstore/dxf-render';
import { previewKindOf } from '../../app/web/src/docstore/model';

const FIXTURE = readFileSync(join(process.cwd(), 'data/gia-lap/vc6-ban-ve-gia-lap.dxf'));
const bytes = () => FIXTURE.buffer.slice(FIXTURE.byteOffset, FIXTURE.byteOffset + FIXTURE.byteLength) as ArrayBuffer;

afterEach(() => vi.unstubAllGlobals());

describe('VC-6: đọc và dựng bản vẽ DXF (hàm thuần)', () => {
  it('nhận đúng loại tệp: DXF xem được, DWG chỉ tải về', () => {
    expect(previewKindOf(null, 'Mat bang tang 2.DXF')).toBe('dxf');
    expect(previewKindOf('image/vnd.dxf', 'ban-ve')).toBe('dxf');
    expect(previewKindOf('application/acad', 'Mat bang.dwg')).toBeNull();
  });

  it('dựng nét theo lớp và màu lớp, mở khối (hàng × cột), chữ, đếm phần chưa hiện; trục y lật cho SVG', () => {
    const scene = parseDxfScene(bytes());
    // LINE, LWPOLYLINE, ARC, TEXT, MTEXT + 4 vòng tròn của khối cọc (2 hàng × 2 cột)
    expect(scene.drawn).toBe(9);
    expect(scene.skipped).toEqual({ DIMENSION: 1 });
    expect(scene.layers).toEqual([
      { name: 'COC', count: 4 },
      { name: 'TRUC', count: 5 },
    ]);
    const coc = scene.groups.find((g) => g.layer === 'COC')!;
    expect(coc.color).toBe('#00ff00'); // màu 3 của AutoCAD theo lớp
    expect(coc.d.match(/M/g)).toHaveLength(4);
    const truc = scene.groups.find((g) => g.layer === 'TRUC')!;
    expect(truc.color).toBe('#ff0000');
    expect(truc.texts.map((t) => t.value)).toEqual(['Trục A – cọc khoan nhồi giả lập', 'Ghi chú\ndòng hai']);
    expect(truc.texts[0]).toMatchObject({ x: 1, y: 1, h: 0.5 });
    expect(truc.texts[0]!.rot).toBeCloseTo(0);
    // Bao: x 0..12 (cọc tới 6.15), y lật: 7 → -7, -1 → 1.
    expect(scene.bounds!.minX).toBeCloseTo(0);
    expect(scene.bounds!.maxX).toBeCloseTo(12);
    expect(scene.bounds!.minY).toBeLessThanOrEqual(-7);
    expect(scene.bounds!.maxY).toBeCloseTo(1);
    expect(scene.truncated).toBe(false);
  });

  it('đoạn phình nửa vòng (bulge 1) đi qua điểm giữa cung; màu trắng đen dùng màu chữ hiện hành; bỏ mã định dạng MTEXT', () => {
    const pts = bulgePoints(0, 0, 2, 0, 1);
    const last = pts[pts.length - 1]!;
    expect(last[0]).toBeCloseTo(2);
    expect(last[1]).toBeCloseTo(0);
    expect(Math.min(...pts.map((p) => p[1]))).toBeCloseTo(-1, 1); // ngược chiều kim đồng hồ từ (0,0) tới (2,0) đi phía dưới
    expect(cssColor(0xffffff)).toBe('currentColor');
    expect(cssColor(undefined)).toBe('currentColor');
    expect(cssColor(0x0000ff)).toBe('#0000ff');
    expect(plainMtext('{\\fArial|b1;\\H2.5;Cao độ\\P%%c600}')).toBe('Cao độ\nØ600');
    expect(fitViewBox({ minX: 0, minY: 0, maxX: 100, maxY: 50 })).toEqual({ x: -2, y: -2, w: 104, h: 54 });
  });

  it('bảng mã: AutoCAD 2007 trở đi là UTF-8; bản cũ theo $DWGCODEPAGE (tiếng Việt ANSI_1258)', () => {
    expect(dxfEncoding('9\n$ACADVER\n1\nAC1027\n')).toBe('utf-8');
    expect(dxfEncoding('9\n$ACADVER\n1\nAC1015\n9\n$DWGCODEPAGE\n3\nANSI_1258\n')).toBe('windows-1258');
    expect(dxfEncoding('0\nSECTION\n')).toBe('utf-8');
  });
});

describe('VC-6: bộ xem trên màn hình', () => {
  it('hiện bản vẽ, nút phóng to / thu nhỏ / vừa khung, báo phần chưa hiện; tắt lớp thì ẩn nét của lớp đó', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(bytes())));
    const { container } = render(<DxfViewer url="blob:gia-lap" fileName="Mat bang coc.dxf" />);
    const svg = await screen.findByRole('img', { name: 'Bản vẽ Mat bang coc.dxf: 9 đối tượng, 2 lớp' });
    expect(screen.getByText(/Chưa hiện: 1 kích thước/)).toBeInTheDocument();
    const before = svg.getAttribute('viewBox')!;
    fireEvent.click(screen.getByRole('button', { name: 'Phóng to' }));
    const zoomed = svg.getAttribute('viewBox')!;
    expect(Number(zoomed.split(' ')[2])).toBeLessThan(Number(before.split(' ')[2]));
    fireEvent.click(screen.getByRole('button', { name: 'Vừa khung' }));
    expect(svg.getAttribute('viewBox')).toBe(before);
    expect(container.querySelector('[data-lop="COC"]')).not.toBeNull();
    fireEvent.click(screen.getByText('Lớp bản vẽ (2)'));
    fireEvent.click(screen.getByLabelText('COC (4)'));
    await waitFor(() => expect(container.querySelector('[data-lop="COC"]')).toBeNull());
    expect(container.querySelector('[data-lop="TRUC"]')).not.toBeNull();
  });

  it('tệp hỏng: báo không đọc được, gợi ý dùng nút Tải', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('day khong phai DXF')));
    render(<DxfViewer url="blob:hong" fileName="hong.dxf" />);
    expect(await screen.findByText(/Dùng nút Tải/)).toBeInTheDocument();
  });
});
