// GD-23b: hiệu ứng chuyển động theo bản mẫu anh Thắng duyệt 17/12. Kiểm: con số chạy lên giữ đúng định dạng tiếng Việt,
// hiệu ứng tắt thì hiện ngay chuỗi gốc, và điều kiện bật/tắt (webdriver, giảm chuyển động, jsdom, ?hieu-ung=1).
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CountUp } from '../../app/web/src/motion/CountUp';
import { easeOutCubic, formatFigureAt, formatVnNumber, parseFigure } from '../../app/web/src/motion/count-up';
import { applyMotionClass, MOTION_CLASS, motionAllowed, motionOn } from '../../app/web/src/motion/motion-env';
import { routeKeyOf } from '../../app/web/src/motion/usePageTransition';
import { Kpi } from '../../app/web/src/components/ui';

const browser = { search: '', hash: '#/tong-quan', webdriver: false, userAgent: 'Mozilla/5.0 Chrome/140', matchMedia: () => ({ matches: false }) };

afterEach(() => {
  document.documentElement.classList.remove(MOTION_CLASS);
  document.documentElement.removeAttribute('data-hieu-ung-ep');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('GD-23b: phân tích và định dạng số kiểu Việt Nam', () => {
  it('tách con số đầu tiên, giữ chữ trước/sau, dấu chấm nghìn, dấu phẩy thập phân', () => {
    expect(parseFigure('1.248,6 tỷ')).toEqual({ before: '', sign: '', abs: 1248.6, decimals: 1, grouped: true, after: ' tỷ' });
    expect(parseFigure('712.400.000.000 đ')).toEqual({ before: '', sign: '', abs: 712400000000, decimals: 0, grouped: true, after: ' đ' });
    expect(parseFigure('57%')).toMatchObject({ abs: 57, decimals: 0, after: '%' });
    expect(parseFigure('-9 ngày')).toMatchObject({ before: '', sign: '-', abs: 9, after: ' ngày' });
    expect(parseFigure('0 đ')).toMatchObject({ abs: 0, after: ' đ' });
  });

  it('chuỗi không có số hoặc là ngày/giờ thì không chạy', () => {
    expect(parseFigure('—')).toBeNull();
    expect(parseFigure('không được xem')).toBeNull();
    expect(parseFigure('17/12/2026')).toBeNull();
    expect(parseFigure('13:45')).toBeNull();
  });

  it('định dạng lại đúng chuỗi gốc ở giá trị cuối và đúng kiểu ở giá trị giữa chừng', () => {
    for (const text of ['1.248,6 tỷ', '712.400.000.000 đ', '57%', '-9 ngày', '0 đ', 'Còn 3 việc']) {
      const f = parseFigure(text)!;
      expect(formatFigureAt(f, f.sign ? -f.abs : f.abs)).toBe(text);
    }
    expect(formatFigureAt(parseFigure('1.248,6 tỷ')!, 624.3)).toBe('624,3 tỷ');
    expect(formatFigureAt(parseFigure('712.400.000.000 đ')!, 356_200_000_000)).toBe('356.200.000.000 đ');
    expect(formatFigureAt(parseFigure('-9 ngày')!, -4.2)).toBe('-4 ngày');
    expect(formatFigureAt(parseFigure('-9 ngày')!, -0.2)).toBe('0 ngày');
    expect(formatFigureAt(parseFigure('57%')!, 0)).toBe('0%');
    expect(formatVnNumber(1234567.891, 2)).toBe('1.234.567,89');
    expect(formatVnNumber(2026, 0, false)).toBe('2026');
  });

  it('easeOutCubic đi từ 0 tới 1', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeCloseTo(0.875);
  });
});

describe('GD-23b: điều kiện bật hiệu ứng', () => {
  it('trình duyệt thường thì bật', () => {
    expect(motionAllowed(browser)).toBe(true);
  });

  it('trình duyệt tự động (webdriver) thì tắt', () => {
    expect(motionAllowed({ ...browser, webdriver: true })).toBe(false);
  });

  it('người dùng chọn giảm chuyển động thì tắt', () => {
    expect(motionAllowed({ ...browser, matchMedia: (q: string) => ({ matches: q.includes('reduce') }) })).toBe(false);
  });

  it('jsdom hoặc không có matchMedia thì tắt', () => {
    expect(motionAllowed({ ...browser, matchMedia: null })).toBe(false);
    expect(motionAllowed({ ...browser, userAgent: 'Mozilla/5.0 (linux) jsdom/26' })).toBe(false);
  });

  it('?hieu-ung=1 bật kể cả khi webdriver hay giảm chuyển động; ?hieu-ung=0 tắt', () => {
    expect(motionAllowed({ ...browser, webdriver: true, search: '?hieu-ung=1' })).toBe(true);
    expect(motionAllowed({ ...browser, webdriver: true, search: '', hash: '#/dieu-hanh?hieu-ung=1' })).toBe(true);
    expect(motionAllowed({ ...browser, matchMedia: () => ({ matches: true }), search: '?hieu-ung=1' })).toBe(true);
    expect(motionAllowed({ ...browser, search: '?hieu-ung=0' })).toBe(false);
  });

  it('applyMotionClass đặt hoặc gỡ lớp co-hieu-ung trên thẻ html', () => {
    applyMotionClass({ ...browser, webdriver: true, search: '?hieu-ung=1' });
    expect(motionOn()).toBe(true);
    expect(document.documentElement.hasAttribute('data-hieu-ung-ep')).toBe(true);
    applyMotionClass({ ...browser, webdriver: true });
    expect(motionOn()).toBe(false);
    expect(document.documentElement.hasAttribute('data-hieu-ung-ep')).toBe(false);
    // Môi trường kiểm thử thật (jsdom) thì tắt.
    expect(applyMotionClass()).toBe(false);
  });

  it('khóa trang không đổi khi chỉ đổi bộ lọc', () => {
    expect(routeKeyOf({ page: 'du-an', den: 'DO' })).toBe(routeKeyOf({ page: 'du-an' }));
    expect(routeKeyOf({ page: 'tong-quan', tab: 'tien' })).not.toBe(routeKeyOf({ page: 'tong-quan', tab: 'thi-cong' }));
  });
});

describe('GD-23b: CountUp', () => {
  it('hiệu ứng tắt thì hiện ngay chuỗi gốc, không bọc thêm phần tử', () => {
    const { container } = render(
      <p>
        <CountUp value="1.248,6 tỷ" /> | <CountUp value={42} /> | <CountUp value="—" />
      </p>,
    );
    expect(container.textContent).toBe('1.248,6 tỷ | 42 | —');
    expect(container.querySelector('.mo-dem')).toBeNull();
  });

  it('thẻ Kpi hiện đúng giá trị gốc; giá trị là phần tử React thì để nguyên', () => {
    render(
      <>
        <Kpi label="Đã thu" value="712.400.000.000 đ" />
        <Kpi label="Khác" value={<em>mục riêng</em>} />
      </>,
    );
    expect(screen.getByText('712.400.000.000 đ')).toBeInTheDocument();
    expect(screen.getByText('mục riêng').tagName).toBe('EM');
  });

  it('hiệu ứng bật: chạy từ 0, trình đọc màn hình đọc giá trị thật, chạy xong hiện nguyên chuỗi gốc', () => {
    document.documentElement.classList.add(MOTION_CLASS);
    let now = 0;
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { container } = render(<CountUp value="1.248,6 tỷ" />);
    expect(container.querySelector('[aria-hidden="true"]')?.textContent).toBe('0,0 tỷ');
    expect(container.querySelector('.ui-an')?.textContent).toBe('1.248,6 tỷ');
    const step = (t: number) => {
      now = t;
      const cb = frames.shift();
      act(() => cb?.(t));
    };
    step(600);
    const mid = container.querySelector('[aria-hidden="true"]')?.textContent ?? '';
    expect(mid).toMatch(/^1\.\d{3},\d tỷ$/);
    step(1300);
    expect(container.textContent).toBe('1.248,6 tỷ');
    expect(container.querySelector('.mo-dem')).toBeNull();
    vi.restoreAllMocks();
  });
});
