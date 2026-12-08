// GD-15 (docs/60 mục 15.9): đèn giao thông sức khỏe dự án ở giao diện — chỉ vẽ màu máy chủ trả, luôn kèm biểu tượng và chữ.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { HealthDot, HealthPanel, HealthStrip, type ProjectHealthData } from '../../app/web/src/components/ui';
import { AppShell } from '../../app/web/src/layout/AppShell';
import { provinceHealthText } from '../../app/web/src/overview/dashboard-v2';
import { ProjectDetailPage, ProjectsPage } from '../../app/web/src/pages/ProjectsPage';
import { filterByHealth, resetProjectHealthCache } from '../../app/web/src/projects/health-model';
import { href, parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const light = (mau: 'XANH' | 'VANG' | 'DO' | 'CHUA_RO', ...lyDo: string[]) => ({ mau, lyDo });
const RED: ProjectHealthData = {
  tong: light('DO', 'An toàn: 1 tai nạn lao động hoặc sự cố mức nghiêm trọng trở lên trong 30 ngày gần nhất.'),
  tienDo: light('XANH', 'Đúng hoặc nhanh hơn kế hoạch (thực tế 50%, kế hoạch 50%).'),
  tien: null,
  chatLuong: light('VANG', '2 NCR đang mở, chưa có NCR quá hạn.'),
  anToan: light('DO', '1 tai nạn lao động hoặc sự cố mức nghiêm trọng trở lên trong 30 ngày gần nhất.'),
};
const GREEN: ProjectHealthData = { tong: light('XANH', 'Các mặt đang theo dõi đều ổn.'), tienDo: light('XANH', 'Ổn.'), tien: light('XANH', 'Không có nợ phải thu quá hạn.'), chatLuong: light('XANH', 'Không có NCR đang mở.'), anToan: light('XANH', 'Không có sự cố.') };
const HEALTH = {
  ngay: '2026-12-08',
  duAn: [
    { duAnId: 'p1', ma: 'DA-01', ten: 'Cầu giả lập một', den: RED },
    { duAnId: 'p2', ma: 'DA-02', ten: 'Đường giả lập hai', den: GREEN },
  ],
  demDen: { XANH: 1, VANG: 0, DO: 1, CHUA_RO: 0 },
};
const PROJECTS = [
  { id: 'p1', code: 'DA-01', name: 'Cầu giả lập một', location: null, fundingSource: null, workGrade: null },
  { id: 'p2', code: 'DA-02', name: 'Đường giả lập hai', location: null, fundingSource: null, workGrade: null },
];

describe('GD-15: thành phần đèn', () => {
  it('GD-15: chấm đèn luôn có biểu tượng và chữ (không để màu tự nói); dạng gọn vẫn có chữ cho trình đọc màn hình', () => {
    const { container, rerender } = render(<HealthDot mau="DO" label="Sức khỏe" />);
    expect(container.querySelector('.ui-den-do svg')).not.toBeNull();
    expect(container).toHaveTextContent('Sức khỏe: Chậm hoặc vượt');
    rerender(<HealthDot mau="VANG" compact />);
    expect(container.querySelector('.ui-den-vang .ui-an')).toHaveTextContent('Cần chú ý');
    rerender(<HealthDot mau="CHUA_RO" />);
    expect(container).toHaveTextContent('Chưa rõ');
  });

  it('GD-15: khung đèn ở trang chi tiết có đèn tổng và 4 đèn nhỏ; bấm đèn xem lý do; đèn không được xem ghi rõ, không hiện màu', () => {
    render(<HealthPanel health={RED} />);
    const panel = screen.getByRole('region', { name: 'Sức khỏe dự án' });
    expect(panel).toHaveTextContent('Sức khỏe dự án: Chậm hoặc vượt');
    expect(panel).toHaveTextContent('Tiền: không được xem');
    expect(panel.querySelectorAll('details')).toHaveLength(3);
    const safety = within(panel).getByText('An toàn: Chậm hoặc vượt').closest('details')!;
    expect(safety.open).toBe(false);
    fireEvent.click(safety.querySelector('summary')!);
    expect(safety.open).toBe(true);
    expect(within(safety).getByText('1 tai nạn lao động hoặc sự cố mức nghiêm trọng trở lên trong 30 ngày gần nhất.')).toBeInTheDocument();
  });

  it('GD-15: dải đèn đầu Tổng quan hiện số máy chủ đếm, bấm ra danh sách dự án lọc theo màu; "chưa rõ" chỉ hiện khi có', () => {
    render(<HealthStrip counts={{ XANH: 4, VANG: 2, DO: 1, CHUA_RO: 0 }} linkOf={(mau) => href(`du-an/den/${mau}`)} />);
    const strip = screen.getByRole('navigation', { name: 'Sức khỏe các dự án' });
    const links = within(strip).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['#/du-an/den/DO', '#/du-an/den/VANG', '#/du-an/den/XANH']);
    expect(links[0]).toHaveAccessibleName('1 dự án chậm hoặc vượt — mở danh sách');
    expect(links[0]).toHaveTextContent('1Chậm hoặc vượt');
  });

  it('GD-15: đường dẫn lọc theo đèn, lọc danh sách, chữ đèn của tỉnh', () => {
    expect(parseRoute('#/du-an/den/DO')).toEqual({ page: 'du-an', den: 'DO' });
    expect(parseRoute('#/du-an/den/TIM')).toEqual({ page: 'du-an' });
    expect(parseRoute('#/du-an/p1')).toEqual({ page: 'chi-tiet-du-an', id: 'p1' });
    const map = new Map([['p1', RED], ['p2', GREEN]]);
    expect(filterByHealth(PROJECTS, map, 'DO').map((p) => p.id)).toEqual(['p1']);
    expect(filterByHealth(PROJECTS, map, null)).toHaveLength(2);
    expect(provinceHealthText({ XANH: 3, VANG: 1, DO: 2, CHUA_RO: 0 })).toBe(' · 🔴 2 chậm hoặc vượt, 🟡 1 cần chú ý');
    expect(provinceHealthText({ XANH: 3, VANG: 0, DO: 0, CHUA_RO: 1 })).toBe('');
    expect(provinceHealthText(undefined)).toBe('');
  });

  it('GD-15: kiểu đèn chỉ dùng biến màu trạng thái của theme.css và được nạp ở main.tsx', () => {
    const css = readFileSync(join(__dirname, '../../app/web/src/components/ui/health.css'), 'utf8');
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/);
    expect(css).toMatch(/\.ui-den-xanh \{[^}]*var\(--dat\)/);
    expect(css).toMatch(/\.ui-den-vang \{[^}]*var\(--cho\)/);
    expect(css).toMatch(/\.ui-den-do \{[^}]*var\(--loi\)/);
    expect(readFileSync(join(__dirname, '../../app/web/src/main.tsx'), 'utf8')).toContain("import './components/ui/health.css';");
  });
});

describe('GD-15: đèn trên các màn hình', () => {
  beforeEach(() => {
    setToken('token');
    resetProjectHealthCache();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('GD-15: danh sách dự án có chấm đèn cạnh tên; lọc theo màu từ dải đèn', async () => {
    mockServer({ '/api/du-an': PROJECTS, '/api/toi': { vaiTro: [] }, '/api/tong-quan/den-suc-khoe': HEALTH });
    render(<ProjectsPage den="DO" />);
    expect(await screen.findByText(/Đang lọc các dự án có đèn sức khỏe "Chậm hoặc vượt" \(1\/2 dự án\)/)).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByText('Cầu giả lập một').closest('td')).toHaveTextContent('Chậm hoặc vượt');
    expect(within(table).queryByText('Đường giả lập hai')).toBeNull();
  });

  it('GD-15: không lấy được đèn (máy chủ lỗi) thì danh sách vẫn hiện đủ, chỉ không có chấm đèn', async () => {
    mockServer({ '/api/du-an': PROJECTS, '/api/toi': { vaiTro: [] } });
    render(<ProjectsPage />);
    expect(await screen.findByText('Đường giả lập hai')).toBeInTheDocument();
    expect(document.querySelector('.ui-den')).toBeNull();
  });

  it('GD-15: trang chi tiết dự án hiện 4 đèn nhỏ lấy theo mã dự án', async () => {
    const { calls } = mockServer({
      '/api/toi': { vaiTro: [] },
      '/api/du-an/p1': { id: 'p1', code: 'DA-01', name: 'Cầu giả lập một', location: null, fundingSource: null, workGrade: null, investor: null, pmu: null, supervisor: null, investmentDecisionDate: null, bidPackages: [] },
      '/api/du-an/p1/hop-dong': [],
      '/api/du-an/p1/nhan-su': [],
      '/api/du-an/p1/bao-cao/gia-tri': { tongGiaTri368: '0' },
      '/api/tong-quan/den-suc-khoe': { ...HEALTH, duAn: [HEALTH.duAn[0]] },
    });
    render(<ProjectDetailPage id="p1" />);
    const panel = await screen.findByRole('region', { name: 'Sức khỏe dự án' });
    expect(panel).toHaveTextContent('Tiến độ: Ổn');
    expect(panel).toHaveTextContent('Chất lượng: Cần chú ý');
    expect(calls.some((c) => c.url === '/api/tong-quan/den-suc-khoe?duAnId=p1')).toBe(true);
  });

  it('GD-15: ô chọn dự án ở thanh trên ghi ký hiệu màu kèm chữ tình trạng, cạnh ô có chấm đèn của dự án đang chọn', async () => {
    mockServer({ '/api/du-an': PROJECTS, '/api/tong-quan/den-suc-khoe': HEALTH, '/api/nhac-han/dem': { chuaDoc: 0 } });
    render(
      <AppShell me={{ hoTen: 'Người giả lập', vaiTro: [] }} route={{ page: 'chi-tiet-du-an', id: 'p1' }} onLogout={() => undefined}>
        <p>x</p>
      </AppShell>,
    );
    const select = screen.getByLabelText('Dự án đang làm');
    expect(await within(select).findByRole('option', { name: 'DA-01 — Cầu giả lập một (🔴 chậm hoặc vượt)' })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: 'DA-02 — Đường giả lập hai (🟢 ổn)' })).toBeInTheDocument();
    expect(document.querySelector('.ui-chon-du-an-den')).toHaveTextContent('Sức khỏe dự án đang chọn: Chậm hoặc vượt');
  });
});
