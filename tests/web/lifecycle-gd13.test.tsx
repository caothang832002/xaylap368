// GD-13 (docs/60 mục 15.8): thanh các bước vòng đời (thành phần dùng chung) và trang chi tiết dự án hai cột có thẻ tab.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { LifecycleSteps, type LifecycleData } from '../../app/web/src/components/ui';
import { ProjectDetailPage } from '../../app/web/src/pages/ProjectsPage';
import { mockServer } from './helpers';

const steps = (current: number): LifecycleData => ({
  buoc: ['Chuẩn bị', 'Thi công', 'Nghiệm thu', 'Bàn giao', 'Quyết toán'].map((ten, i) => ({
    ma: `B${i}`,
    ten,
    trangThai: i < current ? 'XONG' : i === current ? 'DANG' : 'CHUA',
  })),
  giaiDoan: { ma: 'THI_CONG', ten: 'Thi công' },
  ghiChu: null,
});

describe('GD-13: thanh các bước vòng đời', () => {
  it('vẽ đúng trạng thái máy chủ trả: bước trước đã xong, bước hiện tại đánh dấu aria-current, bước sau chưa tới', () => {
    render(<LifecycleSteps data={steps(1)} />);
    const nav = screen.getByRole('navigation', { name: 'Các bước vòng đời dự án' });
    const items = within(nav).getAllByRole('listitem');
    expect(items.map((li) => li.className.split(' ').at(-1))).toEqual(['ui-vong-doi-xong', 'ui-vong-doi-dang', 'ui-vong-doi-chua', 'ui-vong-doi-chua', 'ui-vong-doi-chua']);
    expect(items[1]).toHaveAttribute('aria-current', 'step');
    expect(items[0]).not.toHaveAttribute('aria-current');
    expect(items[0]).toHaveTextContent('Chuẩn bị — đã xong');
    expect(items[1]).toHaveTextContent('Thi công — đang ở bước này');
    expect(items[4]).toHaveTextContent('Quyết toán — chưa tới');
    expect(nav).toHaveTextContent('Giai đoạn: Thi công.');
  });

  it('không tự suy bước từ mã giai đoạn: mọi bước "CHUA" thì không bước nào đang chọn, hiện ghi chú máy chủ', () => {
    const data: LifecycleData = { buoc: steps(-1).buoc.map((b) => ({ ...b, trangThai: 'CHUA' })), giaiDoan: null, ghiChu: 'Dự án chưa chọn giai đoạn.' };
    render(<LifecycleSteps data={data} />);
    expect(document.querySelector('[aria-current]')).toBeNull();
    expect(screen.getByText('Dự án chưa chọn giai đoạn.')).toBeInTheDocument();
  });

  it('không có dữ liệu hoặc danh sách bước rỗng thì không vẽ gì', () => {
    const { container, rerender } = render(<LifecycleSteps data={undefined} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<LifecycleSteps data={{ buoc: [] }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('kiểu riêng chỉ dùng biến của theme.css (không màu rời rạc) và xếp một cột dưới 900px', () => {
    const css = readFileSync(join(__dirname, '../../app/web/src/components/ui/lifecycle.css'), 'utf8');
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/);
    expect(css.replace(/\s+/g, ' ')).toMatch(/@media \(max-width: 900px\) \{ \.ui-du-an-hai-cot \{ grid-template-columns: minmax\(0, 1fr\); \} \}/);
    expect(readFileSync(join(__dirname, '../../app/web/src/main.tsx'), 'utf8')).toContain("import './components/ui/lifecycle.css';");
  });
});

describe('GD-13: trang chi tiết dự án hai cột', () => {
  beforeEach(() => setToken('token'));
  afterEach(() => vi.unstubAllGlobals());

  const routes = (vaiTro: unknown[]) => ({
    '/api/toi': { vaiTro },
    '/api/du-an/p1': {
      id: 'p1', code: 'DA-GL-13', name: 'Dự án cầu giả lập GD-13', location: 'Tỉnh giả lập', phaseCode: 'THI_CONG',
      investor: { name: 'Chủ đầu tư giả lập' }, pmu: null, supervisor: null, investmentDecisionDate: null, bidPackages: [], vongDoi: steps(1),
    },
    '/api/du-an/p1/hop-dong': [],
    '/api/du-an/p1/nhan-su': [],
    '/api/du-an/p1/bao-cao/gia-tri': { tongGiaTri368: '0' },
  });

  it('thanh bước ở đầu trang lấy từ máy chủ; cột trái có tóm tắt và nút làm nhanh; cột phải có bốn thẻ, mở đầu ở Tổng quan', async () => {
    mockServer(routes([]));
    render(<ProjectDetailPage id="p1" />);
    const nav = await screen.findByRole('navigation', { name: 'Các bước vòng đời dự án' });
    expect(within(nav).getByText('Thi công', { selector: '.ui-vong-doi-ten' }).closest('li')).toHaveAttribute('aria-current', 'step');
    const aside = screen.getByRole('complementary', { name: 'Tóm tắt dự án' });
    expect(aside).toHaveTextContent('DA-GL-13');
    expect(aside).toHaveTextContent('Chủ đầu tư giả lập');
    expect(within(aside).getByRole('link', { name: 'Nhật ký thi công' })).toHaveAttribute('href', '#/du-an/p1/nhat-ky');
    expect(within(aside).getByRole('link', { name: 'Nghiệm thu' })).toHaveAttribute('href', '#/du-an/p1/nghiem-thu');
    // Không có quyền: không thấy nút số liệu đầu kỳ, lưu thành mẫu.
    expect(within(aside).queryByRole('link', { name: 'Số liệu đầu kỳ' })).toBeNull();
    expect(within(aside).queryByRole('button', { name: 'Lưu dự án này thành mẫu' })).toBeNull();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Tổng quan', 'Hợp đồng và gói thầu', 'Nhân sự chủ chốt', 'Thông tin dự án']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'du-an-tab-tong-quan');
    expect(screen.queryByRole('heading', { name: 'Thông tin dự án' })).toBeNull();
  });

  it('bấm thẻ hoặc phím mũi tên đổi nội dung bên phải', async () => {
    mockServer(routes([]));
    render(<ProjectDetailPage id="p1" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Thông tin dự án' }));
    expect(screen.getByRole('heading', { name: 'Thông tin dự án' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Thông tin dự án' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Thông tin dự án' }), { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Tổng quan' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Tổng quan' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Tổng quan' }), { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: 'Thông tin dự án' })).toHaveAttribute('aria-selected', 'true');
  });

  it('có quyền thì nút làm nhanh hiện thêm Số liệu đầu kỳ và Lưu dự án này thành mẫu', async () => {
    mockServer(routes([{ vaiTro: 'KE_TOAN_TRUONG', duAnId: null, quyen: ['SO_DAU_KY_DUYET', 'DU_AN_MAU_SUA'] }]));
    render(<ProjectDetailPage id="p1" />);
    const aside = await screen.findByRole('complementary', { name: 'Tóm tắt dự án' });
    expect(await within(aside).findByRole('link', { name: 'Số liệu đầu kỳ' })).toHaveAttribute('href', '#/du-an/p1/so-dau-ky');
    expect(within(aside).getByRole('button', { name: 'Lưu dự án này thành mẫu' })).toBeInTheDocument();
  });
});
