// GD-6 (docs/60 mục 15; docs/32): kiểm thử bốn biểu đồ Giao diện 2.0 (tự vẽ SVG, không thêm thư viện ngoài):
// 1) Định dạng tiền nguyên đồng (BigInt) — rút gọn "tỷ", "triệu" trên trục, đủ số đồng khi rê chuột;
// 2) Tương phản WCAG AA (≥ 4,5:1) cho 8 màu biểu đồ ở cả sáng và tối, ui.css không viết mã màu cứng;
// 3) AreaLineChart (đường–vùng), HorizontalBarChart (cột ngang), DonutChart (vành khuyên có số ở giữa), FunnelChart (phễu);
// 4) Bảng số thay thế cho trình đọc màn hình (bật/tắt được), bấm mở danh sách gốc (href / onSelect / bàn phím), khung chờ và ô trống.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  AreaLineChart,
  CHART_PALETTE_SIZE,
  DonutChart,
  FunnelChart,
  HorizontalBarChart,
  chartColorVar,
  formatCompactMoney,
  formatFullMoney,
  formatPercentShare,
  niceAxisScale,
  toBigIntValue,
} from '../../app/web/src/components/ui';

const SRC = join(process.cwd(), 'app/web/src');
const themeCss = readFileSync(join(SRC, 'theme.css'), 'utf8');
const uiCss = readFileSync(join(SRC, 'components/ui/ui.css'), 'utf8');
const webPkg = JSON.parse(readFileSync(join(process.cwd(), 'app/web/package.json'), 'utf8')) as {
  dependencies?: Record<string, string>;
};

function extractBlock(css: string, selector: string): string {
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`Không thấy khối ${selector}`);
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') {
      depth--;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  throw new Error(`Khối ${selector} chưa đóng ngoặc`);
}

function tokenFrom(block: string, name: string): string {
  const match = new RegExp(`--${name}:\\s*([^;]+);`).exec(block);
  if (!match) throw new Error(`Thiếu biến --${name}`);
  return match[1].trim();
}

function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('GD-6: định dạng tiền đồng, tỷ trọng, chia vạch và bảng màu biểu đồ', () => {
  it('rút gọn tiền đồng trên trục ("tỷ", "triệu", "nghìn", "đ") và định dạng đủ số bằng số nguyên BigInt', () => {
    expect(formatCompactMoney(0)).toBe('0 đ');
    expect(formatCompactMoney('500')).toBe('500 đ');
    expect(formatCompactMoney('250000')).toBe('250 nghìn');
    expect(formatCompactMoney('1500000')).toBe('1,5 triệu');
    expect(formatCompactMoney('500000000')).toBe('500 triệu');
    expect(formatCompactMoney('999999999')).toBe('1 tỷ');
    expect(formatCompactMoney('1500000000')).toBe('1,5 tỷ');
    expect(formatCompactMoney('1250000000')).toBe('1,25 tỷ');
    expect(formatCompactMoney('1234000000000')).toBe('1.234 tỷ');
    expect(formatCompactMoney('-2500000000')).toBe('-2,5 tỷ');

    // Số rất lớn vượt Number.MAX_SAFE_INTEGER vẫn giữ nguyên từng chữ số đồng.
    expect(formatFullMoney('9007199254740993')).toBe('9.007.199.254.740.993 đ');
    expect(formatFullMoney(1234567890)).toBe('1.234.567.890 đ');
    expect(toBigIntValue('không phải số')).toBe(0n);

    expect(formatPercentShare(1n, 3n)).toBe('33,3%');
    expect(formatPercentShare(2n, 3n)).toBe('66,7%');
    expect(formatPercentShare(50n, 100n)).toBe('50%');
    expect(formatPercentShare(0n, 0n)).toBe('0%');
  });

  it('chia vạch trục đẹp dạng số nguyên và ánh xạ đúng biến màu ngữ nghĩa', () => {
    const scale = niceAxisScale(1_800_000_000, 4);
    expect(scale.ticks[0]).toBe(0);
    expect(scale.max).toBeGreaterThanOrEqual(1_800_000_000);
    expect(scale.ticks[scale.ticks.length - 1]).toBe(scale.max);
    for (const tick of scale.ticks) expect(Number.isInteger(tick)).toBe(true);

    expect(niceAxisScale(0)).toEqual({ max: 1, ticks: [0] });
    expect(chartColorVar('dat', 0)).toBe('var(--dat)');
    expect(chartColorVar('loi', 1)).toBe('var(--loi)');
    expect(chartColorVar('chinh', 2)).toBe('var(--mau-chinh)');
    expect(chartColorVar(3, 0)).toBe('var(--bd-mau-3)');
    expect(chartColorVar(undefined, 9)).toBe('var(--bd-mau-1)');
  });

  it('tất cả 8 màu biểu đồ đạt tương phản WCAG AA (≥ 4,5:1) ở cả chế độ sáng và tối; ui.css không viết mã màu cứng; không thêm thư viện biểu đồ ngoài', () => {
    const light = extractBlock(themeCss, ':root {');
    const dark = extractBlock(themeCss, "[data-theme='toi']");
    const lightSurface = tokenFrom(light, 'be-mat');
    const darkSurface = tokenFrom(dark, 'be-mat');

    for (let i = 0; i < CHART_PALETTE_SIZE; i++) {
      expect(contrast(tokenFrom(light, `bd-mau-${i}`), lightSurface), `sáng bd-mau-${i}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tokenFrom(dark, `bd-mau-${i}`), darkSurface), `tối bd-mau-${i}`).toBeGreaterThanOrEqual(4.5);
    }

    const gd6Section = uiCss.slice(uiCss.indexOf('/* ------------------------------------------------------------ GD-6:'));
    expect(gd6Section.length).toBeGreaterThan(200);
    expect(gd6Section).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(gd6Section).not.toMatch(/\brgba?\(/i);

    // Tự vẽ SVG thuần, không thêm recharts hay thư viện biểu đồ ngoài vào package.json.
    expect(Object.keys(webPkg.dependencies ?? {})).not.toContain('recharts');
  });
});

describe('GD-6: AreaLineChart (biểu đồ đường – vùng theo tháng)', () => {
  it('vẽ đường và vùng, rút gọn tỷ/triệu trên trục, rê chuột hiện đủ số đồng, bấm điểm mở danh sách gốc và có bảng số thay thế', () => {
    const onPointSelect = vi.fn();
    const { container } = render(
      <AreaLineChart
        title="Giá trị thực hiện và tiền thu theo tháng"
        categories={['T10/2026', 'T11/2026', 'T12/2026']}
        series={[
          {
            key: 'thuc-hien',
            label: 'Giá trị thực hiện',
            color: 'chinh',
            points: [
              { value: '1250000000', href: '#/tong-quan/tien?thang=2026-10' },
              { value: '2400000000', href: '#/tong-quan/tien?thang=2026-11' },
              { value: '1850000000', href: '#/tong-quan/tien?thang=2026-12' },
            ],
          },
          {
            key: 'tien-thu',
            label: 'Tiền đã thu',
            color: 'dat',
            points: ['980000000', '1950000000', '1500000000'],
          },
        ]}
        onPointSelect={onPointSelect}
      />,
    );

    const svg = screen.getByRole('img', { name: 'Giá trị thực hiện và tiền thu theo tháng' });
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(svg.parentElement).toHaveClass('ui-bieu-do-cuon');
    expect(container.querySelectorAll('.ui-bieu-do-duong')).toHaveLength(2);
    expect(container.querySelectorAll('.ui-bieu-do-vung')).toHaveLength(2);

    // Trục tung rút gọn tiền đồng theo tỷ / triệu / 0 đ.
    const axisLabels = Array.from(container.querySelectorAll('.ui-bieu-do-nhan-truc')).map((el) => el.textContent);
    expect(axisLabels).toContain('0 đ');
    expect(axisLabels.some((t) => Boolean(t && (t.includes('tỷ') || t.includes('triệu'))))).toBe(true);

    // Rê chuột vào điểm tháng 10 → vùng gợi ý hiện đủ số tiền đồng.
    const pointLink = screen.getByRole('link', { name: 'Giá trị thực hiện — T10/2026: 1.250.000.000 đ' });
    expect(pointLink).toHaveAttribute('href', '#/tong-quan/tien?thang=2026-10');
    fireEvent.mouseEnter(pointLink);
    const tooltip = screen.getByRole('status');
    expect(tooltip).toHaveTextContent('T10/2026');
    expect(tooltip).toHaveTextContent('1.250.000.000 đ');
    expect(tooltip).toHaveTextContent('980.000.000 đ');

    // Bấm điểm không có href nhưng có onPointSelect (bằng chuột và bàn phím).
    const cashPoint = screen.getByRole('button', { name: 'Tiền đã thu — T11/2026: 1.950.000.000 đ' });
    fireEvent.click(cashPoint);
    fireEvent.keyDown(cashPoint, { key: 'Enter' });
    expect(onPointSelect).toHaveBeenCalledTimes(2);
    expect(onPointSelect).toHaveBeenLastCalledWith(
      expect.objectContaining({ seriesKey: 'tien-thu', category: 'T11/2026', value: '1950000000' }),
    );

    // Bảng số thay thế cho trình đọc màn hình luôn có trong DOM, bật/tắt hiện trực quan được.
    const table = screen.getByRole('table', { name: 'Bảng số liệu: Giá trị thực hiện và tiền thu theo tháng' });
    expect(table.closest('.ui-an')).not.toBeNull();
    expect(within(table).getByText('2.400.000.000 đ')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: '1.250.000.000 đ' })).toHaveAttribute('href', '#/tong-quan/tien?thang=2026-10');

    const toggle = screen.getByRole('button', { name: 'Xem bảng số' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Ẩn bảng số' })).toHaveAttribute('aria-expanded', 'true');
    expect(table.closest('.ui-an')).toBeNull();
  });

  it('xử lý an toàn khung chờ, ô trống, dữ liệu chỉ có 1 kỳ và toàn số 0', () => {
    const { rerender, container } = render(
      <AreaLineChart title="Dòng tiền theo tháng" categories={[]} series={[]} loading />,
    );
    expect(screen.getByRole('status', { name: 'Đang tải biểu đồ Dòng tiền theo tháng…' })).toBeInTheDocument();

    rerender(
      <AreaLineChart
        title="Dòng tiền theo tháng"
        categories={[]}
        series={[]}
        empty={{ title: 'Chưa có số liệu tháng nào.', hint: 'Chọn khoảng thời gian khác.' }}
      />,
    );
    expect(screen.getByText('Chưa có số liệu tháng nào.')).toBeInTheDocument();

    rerender(
      <AreaLineChart
        title="Một kỳ bằng 0"
        categories={['T12/2026']}
        series={[{ key: 's1', label: 'Sản lượng', points: ['0'] }]}
      />,
    );
    expect(container.innerHTML).not.toContain('NaN');
  });
});

describe('GD-6: HorizontalBarChart (biểu đồ cột ngang)', () => {
  it('vẽ thanh ngang với tiền đồng rút gọn, rê chuột hiện đủ số, bấm thanh mở danh sách gốc và có bảng số thay thế', () => {
    const onSelect = vi.fn();
    render(
      <HorizontalBarChart
        title="Công nợ phải thu theo chủ đầu tư"
        items={[
          { key: 'cdt1', label: 'Ban QLDA Giao thông tỉnh A', value: '2450000000', sublabel: '3 kỳ quá hạn', color: 'loi', href: '#/dong-tien?doiTac=cdt1' },
          { key: 'cdt2', label: 'Tổng công ty Hạ tầng B', value: '750000000', sublabel: 'Trong hạn', color: 'chinh' },
        ]}
        onSelect={onSelect}
      />,
    );

    expect(screen.getByRole('img', { name: 'Công nợ phải thu theo chủ đầu tư' })).toBeInTheDocument();
    expect(screen.getByText('2,45 tỷ')).toBeInTheDocument();
    expect(screen.getByText('750 triệu')).toBeInTheDocument();

    const firstBar = screen.getByRole('link', { name: 'Ban QLDA Giao thông tỉnh A: 2.450.000.000 đ' });
    expect(firstBar).toHaveAttribute('href', '#/dong-tien?doiTac=cdt1');
    fireEvent.mouseEnter(firstBar);
    expect(screen.getByRole('status')).toHaveTextContent('2.450.000.000 đ');
    expect(screen.getByRole('status')).toHaveTextContent('3 kỳ quá hạn');

    const secondBar = screen.getByRole('button', { name: 'Tổng công ty Hạ tầng B: 750.000.000 đ' });
    fireEvent.keyDown(secondBar, { key: ' ' });
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ key: 'cdt2', value: '750000000' }));

    const table = screen.getByRole('table', { name: 'Bảng số liệu: Công nợ phải thu theo chủ đầu tư' });
    expect(within(table).getByText('2.450.000.000 đ')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'Ban QLDA Giao thông tỉnh A' })).toHaveAttribute('href', '#/dong-tien?doiTac=cdt1');
  });

  it('hiện khung chờ và ô trống khi không có mục nào', () => {
    const { rerender } = render(<HorizontalBarChart title="Công nợ" items={[]} loading />);
    expect(screen.getByRole('status', { name: 'Đang tải biểu đồ Công nợ…' })).toBeInTheDocument();

    rerender(<HorizontalBarChart title="Công nợ" items={[]} empty={{ title: 'Không có công nợ.' }} />);
    expect(screen.getByText('Không có công nợ.')).toBeInTheDocument();
  });
});

describe('GD-6: DonutChart (biểu đồ vành khuyên có số ở giữa)', () => {
  it('hiển thị số ở giữa, mảnh theo tỷ trọng, rê chuột hiện đủ số, bấm mở danh sách gốc và có bảng số thay thế', () => {
    const onSelect = vi.fn();
    render(
      <DonutChart
        title="Dự án theo trạng thái"
        centerLabel="Tổng dự án"
        unit="dự án"
        segments={[
          { key: 'dang-lam', label: 'Đang thi công', value: 6, color: 'dat', href: '#/du-an?trangThai=DANG_THI_CONG' },
          { key: 'cho', label: 'Đang chuẩn bị', value: 4, color: 'cho' },
          { key: 'tre', label: 'Cần chú ý', value: 2, color: 'loi' },
        ]}
        onSelect={onSelect}
      />,
    );

    const svg = screen.getByRole('img', { name: 'Dự án theo trạng thái' });
    expect(svg).toHaveTextContent('12 dự án');
    expect(svg).toHaveTextContent('Tổng dự án');

    const sliceLink = screen.getByRole('link', { name: 'Đang thi công: 6 dự án (50%)' });
    expect(sliceLink).toHaveAttribute('href', '#/du-an?trangThai=DANG_THI_CONG');
    fireEvent.mouseEnter(sliceLink);
    expect(screen.getByRole('status')).toHaveTextContent('Đang thi công');
    expect(screen.getByRole('status')).toHaveTextContent('50%');

    const sliceBtn = screen.getByRole('button', { name: 'Đang chuẩn bị: 4 dự án (33,3%)' });
    fireEvent.click(sliceBtn);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ key: 'cho', value: 4 }));

    const table = screen.getByRole('table', { name: 'Bảng số liệu: Dự án theo trạng thái' });
    expect(within(table).getByText('33,3%')).toBeInTheDocument();
    expect(within(table).getByText('16,7%')).toBeInTheDocument();
  });

  it('vẽ khép kín khi chỉ có một mảnh chiếm 100%, và an toàn khi toàn bộ bằng 0 hoặc đang tải', () => {
    const { rerender, container } = render(
      <DonutChart
        title="Một trạng thái"
        segments={[{ key: 'only', label: 'Hiệu lực', value: 5, color: 'dat' }]}
      />,
    );
    expect(container.querySelectorAll('path')).toHaveLength(1);
    expect(container.innerHTML).not.toContain('NaN');

    rerender(
      <DonutChart
        title="Toàn bằng 0"
        segments={[{ key: 'zero', label: 'Trống', value: 0 }]}
      />,
    );
    expect(container.querySelector('circle')).not.toBeNull();

    rerender(<DonutChart title="Trạng thái" segments={[]} loading />);
    expect(screen.getByRole('status', { name: 'Đang tải biểu đồ Trạng thái…' })).toBeInTheDocument();
  });
});

describe('GD-6: FunnelChart (biểu đồ phễu giai đoạn)', () => {
  it('vẽ phễu dự thầu → nộp → trúng → ký kèm số tiền đồng, tỷ lệ giữ lại, gợi ý đủ số và bấm mở nguồn', () => {
    const onSelect = vi.fn();
    const { container } = render(
      <FunnelChart
        title="Phễu cơ hội dự thầu"
        unit="gói"
        stages={[
          { key: 'co-hoi', label: 'Cơ hội dự thầu', value: 20, amount: '500000000000', color: 0, href: '#/du-thau?buoc=CO_HOI' },
          { key: 'da-nop', label: 'Đã nộp hồ sơ', value: 12, amount: '310500000000', color: 3 },
          { key: 'trung', label: 'Trúng thầu', value: 6, amount: '165000000000', color: 'cho' },
          { key: 'da-ky', label: 'Đã ký hợp đồng', value: 4, amount: '120500000000', color: 'dat' },
        ]}
        onSelect={onSelect}
      />,
    );

    expect(screen.getByRole('img', { name: 'Phễu cơ hội dự thầu' })).toBeInTheDocument();
    expect(container.querySelectorAll('polygon')).toHaveLength(4);
    expect(screen.getByText('500 tỷ')).toBeInTheDocument();
    expect(screen.getByText('120,5 tỷ')).toBeInTheDocument();

    const firstStage = screen.getByRole('link', { name: /Cơ hội dự thầu: 20 gói/ });
    expect(firstStage).toHaveAttribute('href', '#/du-thau?buoc=CO_HOI');

    const lastStage = screen.getByRole('button', { name: /Đã ký hợp đồng: 4 gói/ });
    fireEvent.mouseEnter(lastStage);
    const tooltip = screen.getByRole('status');
    expect(tooltip).toHaveTextContent('120.500.000.000 đ');
    expect(tooltip).toHaveTextContent('20% so với đầu');
    expect(tooltip).toHaveTextContent('66,7% so với bước trước');

    fireEvent.click(lastStage);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ key: 'da-ky', value: 4 }));

    const table = screen.getByRole('table', { name: 'Bảng số liệu: Phễu cơ hội dự thầu' });
    expect(within(table).getByText('310.500.000.000 đ')).toBeInTheDocument();
    expect(within(table).getByText('60%')).toBeInTheDocument();
    expect(within(table).getByText('20%')).toBeInTheDocument();
  });

  it('hiện khung chờ và ô trống khi không có giai đoạn nào', () => {
    const { rerender } = render(<FunnelChart title="Phễu" stages={[]} loading />);
    expect(screen.getByRole('status', { name: 'Đang tải biểu đồ Phễu…' })).toBeInTheDocument();

    rerender(<FunnelChart title="Phễu" stages={[]} empty={{ title: 'Chưa có cơ hội dự thầu.' }} />);
    expect(screen.getByText('Chưa có cơ hội dự thầu.')).toBeInTheDocument();
  });
});
