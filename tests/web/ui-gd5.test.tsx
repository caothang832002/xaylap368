// GD-5 (docs/60 mục 15): kiểm thử bộ thành phần Giao diện 2.0 —
// 1) Thẻ chỉ số (Kpi) có biểu tượng tròn nền màu, xu hướng theo nghĩa và bấm mở danh sách gốc;
// 2) Nhãn trạng thái viên thuốc dùng chung (một bảng ánh xạ trạng thái → màu cho mọi phân hệ);
// 3) Vòng chữ viết tắt (Avatar) có màu ổn định theo người và tương phản WCAG AA cả sáng lẫn tối;
// 4) Danh sách việc sắp đến hạn (DueTaskList): ô đánh dấu, hạn "Hôm nay" đỏ, "Ngày mai" cam, việc xong gạch ngang.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Wallet } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { Badge } from '../../app/web/src/components/common';
import {
  AVATAR_PALETTE_SIZE,
  Avatar,
  DueTaskList,
  Kpi,
  STATUS_TONES,
  StatusBadge,
  avatarColorIndex,
  dueBadgeInfo,
  personInitials,
  resolveTrendTone,
  statusTone,
  type DueTaskItem,
} from '../../app/web/src/components/ui';

const SRC = join(process.cwd(), 'app/web/src');
const themeCss = readFileSync(join(SRC, 'theme.css'), 'utf8');
const uiCss = readFileSync(join(SRC, 'components/ui/ui.css'), 'utf8');
const schemaPrisma = readFileSync(join(process.cwd(), 'app/server/prisma/schema.prisma'), 'utf8').replace(/\r/g, '');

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

describe('GD-5: thẻ chỉ số 2.0 (biểu tượng tròn, xu hướng theo nghĩa, bấm mở nguồn)', () => {
  it('màu xu hướng theo nghĩa chứ không theo chiều: chi phí tăng là đỏ, thu tiền tăng là xanh, chi phí giảm là xanh', () => {
    expect(resolveTrendTone({ direction: 'up', polarity: 'higherIsBetter' })).toBe('dat');
    expect(resolveTrendTone({ direction: 'down', polarity: 'higherIsBetter' })).toBe('loi');
    expect(resolveTrendTone({ direction: 'up', polarity: 'lowerIsBetter' })).toBe('loi');
    expect(resolveTrendTone({ direction: 'down', polarity: 'lowerIsBetter' })).toBe('dat');
    expect(resolveTrendTone({ direction: 'flat', polarity: 'lowerIsBetter' })).toBe('nhap');
    // Truyền sentiment trực tiếp ưu tiên hơn polarity.
    expect(resolveTrendTone({ direction: 'up', polarity: 'higherIsBetter', sentiment: 'bad' })).toBe('loi');
    expect(resolveTrendTone({ direction: 'down', polarity: 'higherIsBetter', sentiment: 'good' })).toBe('dat');
    expect(resolveTrendTone({ direction: 'up', sentiment: 'neutral' })).toBe('nhap');
  });

  it('hiển thị biểu tượng tròn nền màu, số tiền đồng và dòng xu hướng theo nghĩa', () => {
    const { container } = render(
      <>
        <Kpi
          label="Tiền đã thu tháng này"
          value="1.250.000.000 đ"
          tone="dat"
          icon={<Wallet />}
          trend={{ direction: 'up', text: '+14% so tháng trước', polarity: 'higherIsBetter' }}
        />
        <Kpi
          label="Chi phí thi công tháng này"
          value="980.000.000 đ"
          tone="cho"
          iconTone="loi"
          icon={<Wallet />}
          trend={{ direction: 'up', text: '+9% so tháng trước', polarity: 'lowerIsBetter' }}
        />
        <Kpi
          label="Công nợ quá hạn"
          value="0 đ"
          trend={{ direction: 'flat', text: 'Không đổi so tháng trước' }}
        />
      </>,
    );

    const icons = container.querySelectorAll('.ui-so-lieu-bieu-tuong');
    expect(icons).toHaveLength(2);
    expect(icons[0]).toHaveClass('ui-so-lieu-bieu-tuong-dat');
    expect(icons[0]).toHaveAttribute('aria-hidden', 'true');
    expect(icons[1]).toHaveClass('ui-so-lieu-bieu-tuong-loi');

    const revenueTrend = screen.getByText('+14% so tháng trước').closest('.ui-so-lieu-xu-huong');
    expect(revenueTrend).toHaveClass('ui-so-lieu-xu-huong-dat');
    expect(revenueTrend).toHaveTextContent('Tăng: +14% so tháng trước');

    const costTrend = screen.getByText('+9% so tháng trước').closest('.ui-so-lieu-xu-huong');
    expect(costTrend).toHaveClass('ui-so-lieu-xu-huong-loi');
    expect(costTrend).toHaveTextContent('Tăng: +9% so tháng trước');

    const flatTrend = screen.getByText('Không đổi so tháng trước').closest('.ui-so-lieu-xu-huong');
    expect(flatTrend).toHaveClass('ui-so-lieu-xu-huong-nhap');

    expect(uiCss).toMatch(/\.ui-so-lieu-bieu-tuong\s*\{[^}]*border-radius:\s*999px/);
  });

  it('bấm thẻ mở danh sách gốc qua href (thẻ liên kết) hoặc onClick (nút), và có khung chờ khi đang tải', () => {
    const onOpen = vi.fn();
    render(
      <>
        <Kpi label="Hồ sơ đang chờ duyệt" value={6} href="#/cho-toi-duyet" ariaLabel="Mở danh sách chờ duyệt" />
        <Kpi label="Dự án cần chú ý" value={3} onClick={onOpen} />
        <Kpi label="Sản lượng tháng" value="0 đ" loading />
      </>,
    );

    const linkCard = screen.getByRole('link', { name: 'Mở danh sách chờ duyệt' });
    expect(linkCard).toHaveAttribute('href', '#/cho-toi-duyet');
    expect(linkCard).toHaveClass('ui-so-lieu', 'ui-so-lieu-bam');

    const buttonCard = screen.getByRole('button', { name: /Dự án cần chú ý/ });
    expect(buttonCard).toHaveClass('ui-so-lieu', 'ui-so-lieu-bam');
    fireEvent.click(buttonCard);
    expect(onOpen).toHaveBeenCalledTimes(1);

    expect(screen.getByRole('status', { name: 'Đang tải Sản lượng tháng' })).toBeInTheDocument();
  });
});

describe('GD-5: nhãn trạng thái viên thuốc và bảng ánh xạ dùng chung cho mọi phân hệ', () => {
  it('một bảng ánh xạ phủ toàn bộ các enum *Status của mọi phân hệ trong schema.prisma', () => {
    const missing: Record<string, string[]> = {};
    for (const match of schemaPrisma.matchAll(/enum\s+(\w*Status)\s*\{([^}]*)\}/g)) {
      const enumName = match[1];
      const values = match[2]
        .split('\n')
        .map((line) => line.replace(/\/\/.*$/, '').trim())
        .filter(Boolean);
      const unmapped = values.filter((v) => !(v in STATUS_TONES));
      if (unmapped.length > 0) missing[enumName] = unmapped;
    }
    expect(missing).toEqual({});
  });

  it('tra màu thống nhất giữa các phân hệ, hỗ trợ ghi đè theo phân hệ cho mã trùng không dấu và viên thuốc chữ đậm', () => {
    // Tốt / đạt / hiệu lực → xanh lá (dat)
    expect(statusTone('HIEU_LUC')).toBe('dat');
    expect(statusTone('DA_DUYET')).toBe('dat');
    expect(statusTone('DA_CHOT')).toBe('dat');
    expect(statusTone('HOAN_THANH')).toBe('dat');
    expect(statusTone('TRUNG')).toBe('dat');
    expect(statusTone('KHOP')).toBe('dat');

    // Cần chú ý / chờ / cảnh báo → cam (cho)
    expect(statusTone('CHO_DUYET')).toBe('cho');
    expect(statusTone('CHO_KY')).toBe('cho');
    expect(statusTone('GIU_LAI')).toBe('cho');
    expect(statusTone('DAT_CO_DIEU_KIEN')).toBe('cho');

    // Trễ / vượt / lỗi / không đạt → đỏ (loi)
    expect(statusTone('QUA_HAN')).toBe('loi');
    expect(statusTone('KHONG_DAT')).toBe('loi');
    expect(statusTone('TU_CHOI')).toBe('loi');
    expect(statusTone('TRUOT')).toBe('loi');
    expect(statusTone('MAT_TIN_HIEU')).toBe('loi');

    // Nháp / hủy / chưa bắt đầu → xám (nhap)
    expect(statusTone('NHAP')).toBe('nhap');
    expect(statusTone('HUY')).toBe('nhap');
    expect(statusTone('LUU_TRU')).toBe('nhap');
    expect(statusTone('CHUA_CO')).toBe('nhap');
    expect(statusTone('KHONG_TON_TAI_MA_LA')).toBe('nhap');

    // Mã trùng không dấu: DANG_DUNG mặc định là "Đang dùng" (xanh), ở lệnh dừng là "Đang dừng" (đỏ).
    expect(statusTone('DANG_DUNG')).toBe('dat');
    expect(statusTone('DANG_DUNG', 'lenhDung')).toBe('loi');
    expect(statusTone('MO')).toBe('cho');
    expect(statusTone('MO', 'kyQuanTri')).toBe('tin');

    render(
      <>
        <StatusBadge status="DA_DUYET" />
        <StatusBadge status="QUA_HAN">Quá hạn 3 ngày</StatusBadge>
        <StatusBadge status="DANG_DUNG" domain="lenhDung">
          Đang dừng
        </StatusBadge>
        <Badge code="DANG_DUNG" />
      </>,
    );

    expect(screen.getByText('Đã duyệt')).toHaveClass('ui-nhan', 'ui-nhan-dat');
    expect(screen.getByText('Quá hạn 3 ngày')).toHaveClass('ui-nhan', 'ui-nhan-loi');
    for (const stopped of screen.getAllByText('Đang dừng')) {
      expect(stopped).toHaveClass('ui-nhan', 'ui-nhan-loi');
    }

    // Kiểu viên thuốc màu nhạt chữ đậm trong ui.css.
    expect(uiCss).toMatch(/\.ui-nhan\s*\{[^}]*border-radius:\s*999px/);
    expect(uiCss).toMatch(/\.ui-nhan\s*\{[^}]*font-weight:\s*700/);
  });
});

describe('GD-5: vòng chữ viết tắt có màu ổn định theo người', () => {
  it('rút chữ viết tắt chuẩn tiếng Việt và bỏ phần chú thích trong ngoặc', () => {
    expect(personInitials('Nguyễn Văn An')).toBe('NA');
    expect(personInitials('Đỗ Quốc Hùng')).toBe('ĐH');
    expect(personInitials('Trần Thị Bình (giả lập)')).toBe('TB');
    expect(personInitials('An')).toBe('AN');
    expect(personInitials('  ')).toBe('?');
    expect(personInitials(null)).toBe('?');
  });

  it('màu ổn định theo người (cùng mã/tên luôn ra cùng màu, phân bố trên nhiều màu khác nhau)', () => {
    const first = avatarColorIndex('user-cht-01');
    const second = avatarColorIndex('user-cht-01');
    expect(first).toBe(second);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(AVATAR_PALETTE_SIZE);
    // Không phân biệt khoảng trắng thừa hoặc hoa/thường.
    expect(avatarColorIndex('  Nguyễn Văn An ')).toBe(avatarColorIndex('nguyễn văn an'));

    const samples = [
      'Nguyễn Văn An',
      'Trần Thị Bình',
      'Lê Minh Cường',
      'Phạm Thu Dung',
      'Hoàng Quốc Em',
      'Vũ Ngọc F',
      'Đỗ Hữu Giang',
      'Bùi Khánh Hà',
      'Ngô Thanh Inh',
      'Dương Văn Khoa',
    ];
    const distinctColors = new Set(samples.map((s) => avatarColorIndex(s)));
    expect(distinctColors.size).toBeGreaterThanOrEqual(4);
  });

  it('tất cả 8 cặp màu vòng chữ viết tắt đều đạt tương phản WCAG AA (≥ 4,5:1) ở cả chế độ sáng và tối', () => {
    const light = extractBlock(themeCss, ':root {');
    const dark = extractBlock(themeCss, "[data-theme='toi']");
    for (let i = 0; i < AVATAR_PALETTE_SIZE; i++) {
      expect(contrast(tokenFrom(light, `av-${i}-chu`), tokenFrom(light, `av-${i}-nen`)), `sáng av-${i}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tokenFrom(dark, `av-${i}-chu`), tokenFrom(dark, `av-${i}-nen`)), `tối av-${i}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('hiển thị đúng kích thước, chế độ kèm tên và thuộc tính trợ năng', () => {
    const { container } = render(
      <>
        <Avatar name="Nguyễn Văn An" seed="u-an" size="sm" />
        <Avatar name="Trần Thị Bình" seed="u-binh" size="lg" showName subtitle="Chỉ huy trưởng" />
        <Avatar name="Lê Minh" decorative />
      </>,
    );

    const anAvatar = screen.getByRole('img', { name: 'Nguyễn Văn An' });
    expect(anAvatar).toHaveTextContent('NA');
    expect(anAvatar).toHaveClass('ui-vong-nguoi', 'ui-vong-nguoi-sm', `ui-vong-mau-${avatarColorIndex('u-an')}`);

    expect(screen.getByText('Trần Thị Bình')).toHaveClass('ui-nguoi-ten');
    expect(screen.getByText('Chỉ huy trưởng')).toHaveClass('ui-nguoi-phu');
    const binhCircle = container.querySelector('.ui-vong-nguoi-lg');
    expect(binhCircle).toHaveTextContent('TB');
    expect(binhCircle).toHaveAttribute('aria-hidden', 'true');

    const decorative = screen.getByText('LM');
    expect(decorative).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('GD-5: danh sách việc sắp đến hạn', () => {
  const REF_DATE = '2026-12-03';

  it('phân loại nhãn và màu hạn chuẩn: quá hạn đỏ, "Hôm nay" đỏ, "Ngày mai" cam, ngày sau xám, xong thì hạ màu xám', () => {
    expect(dueBadgeInfo('2026-12-01', REF_DATE)).toEqual({ label: 'Quá hạn 2 ngày', tone: 'loi', urgency: 'overdue' });
    expect(dueBadgeInfo('2026-12-03T17:00:00+07:00', REF_DATE)).toEqual({ label: 'Hôm nay', tone: 'loi', urgency: 'today' });
    expect(dueBadgeInfo('2026-12-04', REF_DATE)).toEqual({ label: 'Ngày mai', tone: 'cho', urgency: 'tomorrow' });
    expect(dueBadgeInfo('2026-12-10', REF_DATE)).toEqual({ label: '10/12/2026', tone: 'nhap', urgency: 'upcoming' });
    expect(dueBadgeInfo(null, REF_DATE)).toEqual({ label: 'Không có hạn', tone: 'nhap', urgency: 'none' });
    expect(dueBadgeInfo('2026-12-03', REF_DATE, true)).toEqual({ label: '03/12/2026', tone: 'nhap', urgency: 'done' });
  });

  it('hiển thị ô đánh dấu, "Hôm nay" đỏ, "Ngày mai" cam, việc xong gạch ngang, liên kết gốc và vòng chữ viết tắt', () => {
    const onToggle = vi.fn();
    const items: DueTaskItem[] = [
      {
        id: 't1',
        title: 'Duyệt kỳ thanh toán số 2',
        dueDate: '2026-12-03',
        href: '#/thanh-toan/p2',
        meta: 'Cầu vượt giả lập · Thanh toán',
        assignee: { name: 'Nguyễn Văn An', seed: 'u1' },
      },
      {
        id: 't2',
        title: 'Ký biên bản nghiệm thu trụ T2',
        dueDate: '2026-12-04',
        href: '#/nghiem-thu/bb2',
        meta: 'Cầu vượt giả lập · Nghiệm thu',
      },
      {
        id: 't3',
        title: 'Nộp nhật ký thi công ca ngày',
        dueDate: '2026-12-03',
        completed: true,
      },
    ];

    render(<DueTaskList items={items} today={REF_DATE} onToggle={onToggle} />);

    const list = screen.getByRole('list', { name: 'Việc sắp đến hạn' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(3);

    // Việc 1: hạn Hôm nay → đỏ, có liên kết và vòng chữ viết tắt.
    expect(within(rows[0]).getByRole('link', { name: 'Duyệt kỳ thanh toán số 2' })).toHaveAttribute('href', '#/thanh-toan/p2');
    expect(within(rows[0]).getByText('Hôm nay')).toHaveClass('ui-nhan', 'ui-nhan-loi');
    expect(within(rows[0]).getByRole('img', { name: 'Nguyễn Văn An' })).toHaveTextContent('NA');

    // Việc 2: hạn Ngày mai → cam.
    expect(within(rows[1]).getByText('Ngày mai')).toHaveClass('ui-nhan', 'ui-nhan-cho');

    // Việc 3: đã hoàn thành → ô đánh dấu chọn sẵn, lớp gạch ngang ui-viec-han-xong, nhãn hạ màu xám.
    expect(rows[2]).toHaveClass('ui-viec-han-xong');
    expect(within(rows[2]).getByRole('checkbox', { name: 'Đánh dấu hoàn thành: Nộp nhật ký thi công ca ngày' })).toBeChecked();
    expect(within(rows[2]).getByText('03/12/2026')).toHaveClass('ui-nhan-nhap');
    expect(uiCss).toMatch(/\.ui-viec-han-xong\s+\.ui-viec-han-ten\s*\{[^}]*text-decoration:\s*line-through/);

    // Bấm ô đánh dấu việc 1 → gọi onToggle('t1', true); bỏ đánh dấu việc 3 → gọi onToggle('t3', false).
    fireEvent.click(within(rows[0]).getByRole('checkbox', { name: 'Đánh dấu hoàn thành: Duyệt kỳ thanh toán số 2' }));
    fireEvent.click(within(rows[2]).getByRole('checkbox', { name: 'Đánh dấu hoàn thành: Nộp nhật ký thi công ca ngày' }));
    expect(onToggle.mock.calls).toEqual([
      ['t1', true],
      ['t3', false],
    ]);
  });

  it('hiện khung chờ khi đang tải và ô trống khi không có việc', () => {
    const { rerender } = render(<DueTaskList items={[]} loading />);
    expect(screen.getByRole('status', { name: 'Đang tải danh sách việc sắp đến hạn…' })).toBeInTheDocument();

    rerender(<DueTaskList items={[]} empty={{ title: 'Không có việc gấp nào.', hint: 'Mọi đầu việc đều đúng tiến độ.' }} />);
    expect(screen.getByText('Không có việc gấp nào.')).toBeInTheDocument();
    expect(screen.getByText('Mọi đầu việc đều đúng tiến độ.')).toBeInTheDocument();
  });

  it('phần kiểu dáng GD-5 trong ui.css chỉ dùng biến chủ đề, không viết mã màu cứng', () => {
    const gd5Section = uiCss.slice(uiCss.indexOf('/* ------------------------------------------------------------ GD-5:'));
    expect(gd5Section.length).toBeGreaterThan(200);
    expect(gd5Section).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(gd5Section).not.toMatch(/\brgba?\(/i);
  });
});
