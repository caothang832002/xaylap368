// GD-1 (docs/60): bộ biến thiết kế, bộ thành phần dùng chung, khung bố cục (menu theo vai trò, thanh trên, thanh dưới), trang
// đăng nhập. Tràn ngang ở 390px và 1280px cần trình duyệt thật để đo: tập lệnh scripts/chup-anh-giao-dien.cjs kiểm và báo lỗi.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/web/src/App';
import { setToken } from '../../app/web/src/api';
import { BRAND, isTrialMode } from '../../app/web/src/brand';
import { Breadcrumb, Button, ButtonLink, Card, DataTable, DateInput, Dialog, EmptyState, Kpi, Notice, PageHeader, Pagination, SelectInput, Skeleton, StatusBadge, Tabs, TextInput } from '../../app/web/src/components/ui';
import { AppShell } from '../../app/web/src/layout/AppShell';
import { MENU, roleText, visibleMenu } from '../../app/web/src/layout/menu';
import { LoginPage } from '../../app/web/src/pages/LoginPage';
import { formatMoney } from '../../app/web/src/format';
import { mockServer } from './helpers';

// Bài kiểm thử chạy từ thư mục gốc của kho (npm test).
const theme = readFileSync(join(process.cwd(), 'app/web/src/theme.css'), 'utf8');
const token = (name: string): string => {
  const match = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6});`).exec(theme);
  if (!match) throw new Error(`Thiếu biến màu --${name} trong theme.css`);
  return match[1];
};
/** Độ tương phản WCAG 2.x giữa hai màu dạng #rrggbb. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const admin = { hoTen: 'Quản trị giả lập', vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['DU_AN_XEM', 'NGUOI_DUNG_QUAN_LY', 'THANH_TOAN_LAP', 'TAM_UNG_SUA', 'NHAT_KY_LAP', 'DONG_TIEN_XEM', 'KHO_XEM'] }] };
const engineer = { hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP', 'NGHIEM_THU_LAP'] }] };
const accountant = { hoTen: 'Kế toán giả lập', vaiTro: [{ vaiTro: 'KE_TOAN', duAnId: 'p1', quyen: ['DU_AN_XEM', 'TAM_UNG_SUA', 'THANH_TOAN_CHOT', 'DONG_TIEN_XEM', 'DONG_TIEN_SUA', 'KHO_XEM', 'CONG_NO_NCC_XEM'] }] }; // M5: kế toán có quyền dòng tiền; M9: xem kho, công nợ nhà cung cấp
const projects = [
  { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' },
  { id: 'p2', code: 'DA-GL-02', name: 'Dự án đường giả lập' },
];

beforeEach(() => {
  setToken(null);
  localStorage.clear();
  window.location.hash = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GD-1: biến thiết kế', () => {
  it('màu chính xanh lá đậm (GD-17, bản mẫu điều hành V2), màu nhấn cam; mọi cặp chữ/nền đạt tương phản WCAG AA (≥ 4,5:1)', () => {
    expect(token('mau-chinh').toLowerCase()).toBe('#14594d');
    expect(token('mau-nhan').toLowerCase()).toBe('#f28c4b');
    const pairs: [string, string][] = [
      ['chu', 'nen'], ['chu', 'be-mat'], ['chu-phu', 'be-mat'], ['chu-phu', 'nen'], ['chu-phu', 'be-mat-phu'], ['mau-chinh', 'be-mat'], ['mau-chinh', 'mau-chinh-nhat'], ['mau-chinh', 'nen'],
      ['chu-tren-nhan', 'mau-nhan'], ['dat', 'dat-nen'], ['cho', 'cho-nen'], ['loi', 'loi-nen'], ['loi', 'be-mat'], ['nhap', 'nhap-nen'], ['tin', 'tin-nen'],
      ['menu-chu', 'menu-nen'], ['menu-chu-noi', 'menu-nen-noi'], ['menu-tieu-de', 'menu-nen'], ['menu-chu', 'menu-nen-noi'], ['menu-chon-chu', 'menu-chon-nen'],
    ];
    for (const [text, background] of pairs) expect(contrast(token(text), token(background)), `${text} trên ${background}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#ffffff', token('mau-chinh'))).toBeGreaterThanOrEqual(4.5); // chữ trắng trên nút chính
    expect(contrast('#ffffff', token('loi'))).toBeGreaterThanOrEqual(4.5); // chữ trắng trên nút nguy hiểm, số trên chuông
  });

  it('phông Be Vietnam Pro, cỡ chữ thân 15px trên máy tính và 16px trên điện thoại; tên biến cũ trỏ sang biến mới', () => {
    expect(theme).toMatch(/--phong:\s*'Be Vietnam Pro'/);
    expect(theme).toMatch(/--co-chu:\s*15px/);
    expect(theme).toMatch(/@media \(max-width: 720px\) \{\s*:root \{\s*--co-chu:\s*16px/);
    expect(theme).toMatch(/--vung-bam:\s*44px/);
    for (const old of ['bg', 'surface', 'text', 'muted', 'line', 'accent', 'ok', 'warn', 'bad']) expect(theme).toMatch(new RegExp(`--${old}:\\s*var\\(--`));
  });
});

describe('GD-1: bộ thành phần dùng chung', () => {
  it('Nút có bốn kiểu; Ô nhập, Chọn, Ngày có nhãn trên ô và báo lỗi tiếng Việt ngay dưới ô', () => {
    render(
      <>
        <Button>Lưu</Button>
        <Button variant="phu">Hủy bỏ</Button>
        <Button variant="nguy-hiem" disabled>Xóa</Button>
        <Button variant="chu" small>Xem thêm</Button>
        <ButtonLink href="#/du-an" variant="phu">Về danh sách</ButtonLink>
        <TextInput label="Số hợp đồng" required error="Phải nhập số hợp đồng." defaultValue="" />
        <SelectInput label="Loại giá" hint="Theo hợp đồng đã ký."><option>Trọn gói</option></SelectInput>
        <DateInput label="Ngày ký" defaultValue="2026-11-27" />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Lưu' })).toHaveClass('ui-nut', 'ui-nut-chinh');
    expect(screen.getByRole('button', { name: 'Lưu' })).toHaveAttribute('type', 'button');
    expect(screen.getByRole('button', { name: 'Hủy bỏ' })).toHaveClass('ui-nut-phu');
    expect(screen.getByRole('button', { name: 'Xóa' })).toHaveClass('ui-nut-nguy-hiem');
    expect(screen.getByRole('button', { name: 'Xóa' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Xem thêm' })).toHaveClass('ui-nut-chu', 'ui-nut-nho');
    expect(screen.getByRole('link', { name: 'Về danh sách' })).toHaveAttribute('href', '#/du-an');
    const input = screen.getByLabelText('Số hợp đồng');
    expect(input).toBeRequired();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Phải nhập số hợp đồng.');
    expect(screen.getByRole('alert')).toHaveTextContent('Phải nhập số hợp đồng.');
    expect(screen.getByLabelText('Loại giá')).toHaveAccessibleDescription('Theo hợp đồng đã ký.');
    expect(screen.getByLabelText('Ngày ký')).toHaveAttribute('type', 'date');
  });

  it('Bảng: cột tiền căn phải dạng 1.234.567.890, tô dòng theo trạng thái; không có dòng thì hiện ô trống có hướng dẫn', () => {
    const rows = [{ id: 'a', ten: 'Bê tông thân trụ', tien: '1234567890' }, { id: 'b', ten: 'Cốt thép', tien: '25309241' }];
    const columns = [
      { key: 'ten', header: 'Nội dung', wide: true, render: (r: (typeof rows)[number]) => r.ten },
      { key: 'tien', header: 'Thành tiền (đ)', numeric: true, render: (r: (typeof rows)[number]) => formatMoney(r.tien) },
    ];
    const { unmount } = render(<DataTable caption="Dòng hợp đồng" columns={columns} rows={rows} rowKey={(r) => r.id} rowTone={(r) => (r.id === 'b' ? 'loi' : undefined)} />);
    const table = screen.getByRole('table', { name: 'Dòng hợp đồng' });
    expect(within(table).getByRole('columnheader', { name: 'Thành tiền (đ)' })).toHaveClass('num');
    const money = within(table).getByText('1.234.567.890');
    expect(money).toHaveClass('num');
    expect(within(table).getByText('Bê tông thân trụ')).toHaveClass('ui-cot-rong');
    expect(within(table).getByText('Cốt thép').closest('tr')).toHaveClass('ui-dong-loi');
    unmount();
    render(<DataTable columns={columns} rows={[]} rowKey={(r) => r.id} empty={{ title: 'Chưa có dòng nào', hint: 'Nhập BOQ từ Excel để bắt đầu.', action: <Button>Nhập BOQ</Button> }} />);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('Chưa có dòng nào')).toBeInTheDocument();
    expect(screen.getByText('Nhập BOQ từ Excel để bắt đầu.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nhập BOQ' })).toBeInTheDocument();
  });

  it('Thẻ, ô số liệu, đầu trang, nhãn trạng thái, thông báo, ô trống, khung tải, thanh thẻ, vị trí, phân trang, hộp thoại', () => {
    const onPage = vi.fn();
    const onClose = vi.fn();
    render(
      <>
        <Breadcrumb items={[{ label: 'Dự án', href: '#/du-an' }, { label: 'DA-GL-01' }]} />
        <PageHeader title="Hợp đồng HĐ-GL-01" status={<StatusBadge tone="dat">Hiệu lực</StatusBadge>} actions={<Button>Lập phụ lục</Button>} />
        <Kpi label="Giá trị hợp đồng" value="100.000.000.000 đ" note="Phần của 368: 40 tỷ" tone="cho" />
        <Card title="Tạm ứng" actions={<Button variant="phu" small>Sửa</Button>}>Nội dung thẻ</Card>
        <Notice tone="loi" title="Không lưu được.">Kiểm tra lại số tiền.</Notice>
        <Notice tone="dat">Đã lưu.</Notice>
        <EmptyState title="Chưa có nhật ký" hint="Bấm Lập nhật ký để ghi ngày đầu tiên." />
        <Skeleton lines={4} />
        <Tabs label="Phần của hợp đồng" active="boq" items={[{ id: 'thong-tin', label: 'Thông tin', href: '#/hop-dong/c1' }, { id: 'boq', label: 'BOQ', href: '#/hop-dong/c1/boq' }]} />
        <Pagination page={2} pageSize={20} total={45} onChange={onPage} />
        <Dialog open title="Xác nhận hủy" onClose={onClose} footer={<Button variant="nguy-hiem">Hủy phụ lục</Button>}>Phải ghi lý do hủy.</Dialog>
      </>,
    );
    expect(within(screen.getByRole('navigation', { name: 'Vị trí' })).getByRole('link', { name: 'Dự án' })).toHaveAttribute('href', '#/du-an');
    expect(screen.getByText('DA-GL-01')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Hợp đồng HĐ-GL-01');
    expect(screen.getByText('Hiệu lực')).toHaveClass('ui-nhan', 'ui-nhan-dat');
    expect(screen.getByText('100.000.000.000 đ')).toHaveClass('ui-so-lieu-gia-tri');
    expect(screen.getByRole('heading', { name: 'Tạm ứng' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Không lưu được. Kiểm tra lại số tiền.');
    expect(screen.getByText('Đã lưu.').closest('[role="status"]')).toHaveClass('ui-thong-bao-dat');
    expect(screen.getByText('Bấm Lập nhật ký để ghi ngày đầu tiên.')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Đang tải…' }).children).toHaveLength(4);
    const tabs = screen.getByRole('navigation', { name: 'Phần của hợp đồng' });
    expect(within(tabs).getByRole('link', { name: 'BOQ' })).toHaveAttribute('aria-current', 'page');
    expect(within(tabs).getByRole('link', { name: 'Thông tin' })).not.toHaveAttribute('aria-current');
    const paging = screen.getByRole('navigation', { name: 'Phân trang' });
    expect(paging).toHaveTextContent('21–40 trong 45');
    fireEvent.click(within(paging).getByRole('button', { name: 'Trang sau' }));
    fireEvent.click(within(paging).getByRole('button', { name: 'Trang trước' }));
    expect(onPage.mock.calls).toEqual([[3], [1]]);
    const dialog = screen.getByRole('dialog', { name: 'Xác nhận hủy' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đóng' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('Phân trang ẩn khi chỉ có một trang; hộp thoại đóng thì không hiện', () => {
    render(
      <>
        <Pagination page={1} pageSize={20} total={20} onChange={() => undefined} />
        <Dialog open={false} title="Ẩn" onClose={() => undefined}>x</Dialog>
      </>,
    );
    expect(screen.queryByRole('navigation', { name: 'Phân trang' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('GD-1: khung bố cục', () => {
  const labels = (me: Parameters<typeof visibleMenu>[0]) => visibleMenu(me).flatMap((g) => g.items.map((i) => i.label));

  it('thanh menu nhóm theo phân hệ và hiện đúng mục theo vai trò', () => {
    expect(MENU.flatMap((g) => g.items.map((i) => i.label))).toEqual(['Hôm nay', 'Điều hành', 'Tổng quan', 'Dự án', 'Báo giá', 'Đơn mua', 'Của tôi', 'Chờ tôi duyệt', 'Báo cáo', 'Việc của tôi', 'Bảng việc', 'Khối lượng việc', 'Chuyển giao việc', 'Lịch', 'Cuộc họp', 'Việc định kỳ', 'Báo cáo định kỳ', 'Cấu hình giao việc', 'Nhân viên', 'Hợp đồng lao động', 'Chấm công văn phòng', 'Đơn nghỉ', 'Bảng lương', 'Năng lực và đào tạo', 'Cấu hình nhân sự', 'Nhật ký', 'Nghiệm thu', 'Hồ sơ thông minh', 'Chấm công', 'Chất lượng', 'An toàn', 'An toàn hiện trường', 'Máy thi công', 'Điều phối', 'Trạm trộn', 'Nhận vé giao', 'Chuyến xe', 'Tiến độ', 'Báo cáo tuần nhanh', 'Sản lượng', 'Năng suất – danh mục', 'Vật tư kho', 'Hóa đơn điện tử', 'Công cụ dụng cụ', 'Đề trình, tồn tại', 'Điều hành kỹ thuật', 'Camera', 'Hồ sơ dự án', 'Hồ sơ hoàn thành', 'Mô hình BIM', 'Ảnh 360', 'Ảnh flycam, toàn tuyến', 'Tem vị trí', 'Album ảnh', 'Sổ nội bộ', 'Album được chia sẻ', 'Phiếu chuyển giao đến', 'Tin nhắn', 'Kho hồ sơ', 'Văn thư', 'Tìm hồ sơ', 'Hợp đồng', 'Thay đổi hợp đồng', 'Bàn giao dở dang', 'Thanh toán', 'Mức sẵn sàng hồ sơ', 'Chi phí', 'Hiệu quả', 'Dòng tiền', 'Sổ bảo lãnh', 'Kết nối kế toán', 'Đấu thầu', 'Hồ sơ năng lực', 'Bảo hiểm, bảo hành', 'Nhắc hạn', 'Chỉ tiêu', 'Mã định danh', 'Quản trị']);
    // M8-11: "Báo giá", "Đơn mua" chỉ dành cho tài khoản ngoài vai trò nhà cung cấp (externalOnly) — người trong công ty không thấy.
    expect(labels(admin)).toEqual(['Hôm nay', 'Tổng quan', 'Dự án', 'Của tôi', 'Chờ tôi duyệt', 'Báo cáo', 'Nhật ký', 'Nghiệm thu', 'Hồ sơ thông minh', 'Tiến độ', 'Báo cáo tuần nhanh', 'Sản lượng', 'Vật tư kho', 'Đề trình, tồn tại', 'Điều hành kỹ thuật', 'Hồ sơ dự án', 'Hồ sơ hoàn thành', 'Mô hình BIM', 'Ảnh 360', 'Ảnh flycam, toàn tuyến', 'Tem vị trí', 'Album ảnh', 'Sổ nội bộ', 'Tìm hồ sơ', 'Hợp đồng', 'Thay đổi hợp đồng', 'Bàn giao dở dang', 'Thanh toán', 'Mức sẵn sàng hồ sơ', 'Dòng tiền', 'Sổ bảo lãnh', 'Bảo hiểm, bảo hành', 'Nhắc hạn', 'Quản trị']);
    // M21-9: mục Sản lượng (sau Tiến độ) hiện với mọi người xem được dự án; giá trị che ở máy chủ.
    // Kỹ thuật hiện trường: không có Vật tư kho (M9-5: chỉ người có quyền về kho, đề xuất, đơn mua, công nợ nhà cung cấp), Thanh toán, Dòng tiền, Quản trị.
    // M10-2: mục Đề trình, tồn tại hiện với mọi người xem được dự án.
    // M11-5: mục Thay đổi hợp đồng hiện với mọi người có quyền xem dự án (DU_AN_XEM).
    // M14-3: mục Chờ tôi duyệt hiện với mọi tài khoản nội bộ.
    // M28-12: mục Tìm hồ sơ (nhóm Văn phòng) hiện với người có KHO_HO_SO_XEM hoặc DU_AN_XEM; máy chủ lọc quyền trong câu truy vấn.
    // M25-5: mục Báo cáo ở nhóm Chung hiện với tài khoản nội bộ (máy chủ lọc danh mục theo quyền).
    expect(labels(engineer)).toEqual(['Hôm nay', 'Tổng quan', 'Dự án', 'Của tôi', 'Chờ tôi duyệt', 'Báo cáo', 'Nhật ký', 'Nghiệm thu', 'Hồ sơ thông minh', 'Tiến độ', 'Báo cáo tuần nhanh', 'Sản lượng', 'Đề trình, tồn tại', 'Điều hành kỹ thuật', 'Hồ sơ dự án', 'Hồ sơ hoàn thành', 'Mô hình BIM', 'Ảnh 360', 'Ảnh flycam, toàn tuyến', 'Tem vị trí', 'Album ảnh', 'Sổ nội bộ', 'Tìm hồ sơ', 'Hợp đồng', 'Thay đổi hợp đồng', 'Bàn giao dở dang', 'Sổ bảo lãnh', 'Bảo hiểm, bảo hành', 'Nhắc hạn']);
    // Kế toán: có Thanh toán, Dòng tiền, hóa đơn điện tử đầu vào; không có Quản trị.
    expect(labels(accountant)).toEqual(['Hôm nay', 'Tổng quan', 'Dự án', 'Của tôi', 'Chờ tôi duyệt', 'Báo cáo', 'Nhật ký', 'Nghiệm thu', 'Hồ sơ thông minh', 'Tiến độ', 'Báo cáo tuần nhanh', 'Sản lượng', 'Vật tư kho', 'Hóa đơn điện tử', 'Đề trình, tồn tại', 'Điều hành kỹ thuật', 'Hồ sơ dự án', 'Hồ sơ hoàn thành', 'Mô hình BIM', 'Ảnh 360', 'Ảnh flycam, toàn tuyến', 'Tem vị trí', 'Album ảnh', 'Sổ nội bộ', 'Tìm hồ sơ', 'Hợp đồng', 'Thay đổi hợp đồng', 'Bàn giao dở dang', 'Thanh toán', 'Mức sẵn sàng hồ sơ', 'Dòng tiền', 'Sổ bảo lãnh', 'Bảo hiểm, bảo hành', 'Nhắc hạn']);
    // Chưa tải được thông tin người dùng: chỉ hiện mục không cần quyền riêng.
    expect(labels(null)).not.toContain('Quản trị');
    expect(roleText(engineer)).toBe('Kỹ thuật hiện trường');
    expect(roleText({ vaiTro: [...admin.vaiTro, ...accountant.vaiTro, ...admin.vaiTro] })).toBe('Quản trị, Kế toán');
  });

  it('thanh trên: chọn dự án đang làm, tìm dự án, chuông nhắc hạn có số, tên và vai trò; mục theo dự án dẫn tới dự án đang chọn', async () => {
    mockServer({ '/api/du-an': projects, '/api/nhac-han': { muc: [{}, {}, {}] } });
    const onLogout = vi.fn();
    render(
      <AppShell me={engineer} route={{ page: 'du-an' }} onLogout={onLogout} footer={<p>chân trang</p>}>
        <p>Nội dung trang</p>
      </AppShell>,
    );
    expect(screen.getByText('Nội dung trang')).toBeInTheDocument();
    const menu = screen.getByRole('navigation', { name: 'Chức năng chính' });
    expect(within(menu).getByRole('link', { name: 'Dự án' })).toHaveAttribute('aria-current', 'page');
    expect(within(menu).queryByText('Quản trị')).toBeNull();
    // TQ-1: Tổng quan đã có màn hình nên là đường dẫn, không còn nhãn "Sắp có".
    fireEvent.click(screen.getByRole('button', { name: 'Tất cả chức năng' })); // GY-0025b: vai trò nào cũng mở menu gọn trước
    expect(within(menu).getByRole('link', { name: 'Tổng quan' })).toHaveAttribute('href', '#/tong-quan');
    expect(within(menu).queryByText('Sắp có')).toBeNull();
    // M9-5: Vật tư kho đã có màn hình nhưng kỹ thuật hiện trường không có quyền về kho nên không thấy mục này.
    expect(within(menu).queryByText('Vật tư kho')).toBeNull();
    // Chuông có số mục cần xem.
    expect(await screen.findByRole('link', { name: 'Nhắc hạn: 3 mục cần xem' })).toHaveAttribute('href', '#/nhac-han');
    // Dự án đầu tiên được chọn sẵn; mục Nhật ký, Nghiệm thu, Hợp đồng dẫn tới dự án đó.
    const select = screen.getByLabelText('Dự án đang làm') as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('p1'));
    // Menu đổi theo dự án đang chọn ở lượt vẽ kế tiếp: chờ cho ổn định (bài này từng hỏng ngẫu nhiên khoảng 1/40 lần chạy).
    await waitFor(() => expect(within(menu).getByRole('link', { name: 'Nhật ký' })).toHaveAttribute('href', '#/du-an/p1/nhat-ky'));
    expect(within(menu).getByRole('link', { name: 'Nghiệm thu' })).toHaveAttribute('href', '#/du-an/p1/nghiem-thu');
    expect(within(menu).getByRole('link', { name: 'Hợp đồng' })).toHaveAttribute('href', '#/du-an/p1/hop-dong');
    fireEvent.change(select, { target: { value: 'p2' } });
    expect(window.location.hash).toBe('#/du-an/p2');
    expect(within(menu).getByRole('link', { name: 'Nhật ký' })).toHaveAttribute('href', '#/du-an/p2/nhat-ky');
    expect(localStorage.getItem('xaylap368.du-an-dang-lam')).toBe('p2');
    // Tìm dự án theo mã hoặc tên; không thấy thì báo.
    const search = screen.getByLabelText('Tìm dự án');
    fireEvent.change(search, { target: { value: 'không có' } });
    fireEvent.submit(search.closest('form')!);
    expect(screen.getByText('Không tìm thấy dự án.')).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'cầu' } });
    fireEvent.submit(search.closest('form')!);
    expect(screen.getByRole('link', { name: /Dự án cầu giả lập/ })).toHaveAttribute('href', '#/du-an/p1');
    expect(window.location.hash).toBe('#/du-an/p2');
    // Tên, vai trò, đăng xuất.
    expect(screen.getByText('Kỹ thuật giả lập')).toBeInTheDocument();
    expect(screen.getByText('Kỹ thuật hiện trường')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it('điện thoại: thanh dưới có các mục chính và nút Thêm mở menu đầy đủ; nút thêm nhanh lập nhật ký chỉ hiện với người được lập', async () => {
    mockServer({ '/api/du-an': projects, '/api/nhac-han': { muc: [] } });
    localStorage.setItem('xaylap368.du-an-dang-lam', 'p2'); // lần trước đang làm dự án p2
    const { unmount } = render(
      <AppShell me={engineer} route={{ page: 'nhat-ky-du-an', id: 'p1', tab: 'cua-toi' }} onLogout={() => undefined}>
        <p>x</p>
      </AppShell>,
    );
    const bottom = screen.getByRole('navigation', { name: 'Chức năng chính trên điện thoại' });
    expect(within(bottom).getAllByRole('link').map((a) => a.textContent)).toEqual(['Hôm nay', 'Nhật ký', 'Nghiệm thu', 'Nhắc hạn']);
    // Trang đang mở thuộc dự án p1: dự án đang làm đổi theo trang.
    expect(within(bottom).getByRole('link', { name: 'Nhật ký' })).toHaveAttribute('aria-current', 'page');
    await waitFor(() => expect(within(bottom).getByRole('link', { name: 'Nghiệm thu' })).toHaveAttribute('href', '#/du-an/p1/nghiem-thu'));
    expect(screen.getByRole('link', { name: 'Thêm nhanh: lập nhật ký thi công' })).toHaveAttribute('href', '#/du-an/p1/nhat-ky/lap');
    const more = within(bottom).getByRole('button', { name: 'Thêm' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Đóng menu' }));
    expect(more).toHaveAttribute('aria-expanded', 'false');
    // Chuông không có mục nào thì không hiện số.
    expect(screen.queryByRole('link', { name: /mục cần xem/ })).toBeNull();
    // Thu gọn menu trên máy tính, nhớ lựa chọn.
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn menu' }));
    expect(screen.getByRole('button', { name: 'Mở rộng menu' })).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem('xaylap368.menu-thu-gon')).toBe('1');
    unmount();
    // Kế toán không lập nhật ký: không có nút thêm nhanh.
    render(
      <AppShell me={accountant} route={{ page: 'nhat-ky-du-an', id: 'p1', tab: 'cua-toi' }} onLogout={() => undefined}>
        <p>x</p>
      </AppShell>,
    );
    expect(screen.queryByRole('link', { name: 'Thêm nhanh: lập nhật ký thi công' })).toBeNull();
  });

  it('ứng dụng sau đăng nhập nằm trong khung mới; đăng xuất quay về trang đăng nhập', async () => {
    setToken('tok');
    window.location.hash = '#/du-an';
    mockServer({ '/api/toi': admin, '/api/du-an': projects.map((p) => ({ ...p, location: null, fundingSource: 'DAU_TU_CONG', workGrade: 'II', investor: null })), '/api/nhac-han': { mocNgay: [30], muc: [] } });
    render(<App loadHealth={async () => ({ trangThai: 'ok' as const, coSoDuLieu: 'ok' as const, thoiDiem: '' })} />);
    expect(await screen.findByRole('link', { name: 'DA-GL-01' })).toBeInTheDocument();
    const menu = screen.getByRole('navigation', { name: 'Chức năng chính' });
    expect(await within(menu).findByText('Quản trị')).toBeInTheDocument();
    expect(screen.getByText('Quản trị giả lập')).toBeInTheDocument();
    for (const brand of screen.getAllByRole('link', { name: BRAND.name })) expect(brand).toHaveAttribute('href', '#/du-an');
    fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));
    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Chức năng chính' })).toBeNull();
  });
});

describe('GD-1: trang đăng nhập', () => {
  it('có biểu trưng, tên phần mềm, khung đăng nhập; chế độ thử ghi rõ "Bản chạy thử — dữ liệu giả"', () => {
    const { unmount } = render(<LoginPage onLoggedIn={() => undefined} trial />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Xây lắp 368 — Phần mềm quản trị');
    expect(screen.getByText('368')).toBeInTheDocument();
    expect(screen.getByText('Bản chạy thử — dữ liệu giả')).toBeInTheDocument();
    expect(screen.getByLabelText('Tên đăng nhập')).toBeRequired();
    expect(screen.getByLabelText('Mật khẩu')).toHaveAttribute('type', 'password');
    // Hình minh họa chỉ để trang trí: ẩn với trình đọc màn hình.
    expect(document.querySelector('.dang-nhap-hinh svg')).toHaveAttribute('aria-hidden', 'true');
    unmount();
    render(<LoginPage onLoggedIn={() => undefined} trial={false} />);
    expect(screen.queryByText('Bản chạy thử — dữ liệu giả')).toBeNull();
  });

  it('chế độ thử nhận theo tên miền bắt đầu bằng "demo" (cấu hình trong brand.ts)', () => {
    expect(isTrialMode('demo368.vi-du.test')).toBe(true);
    expect(isTrialMode('quantri.vi-du.test')).toBe(false);
    expect(isTrialMode('localhost')).toBe(false);
  });
});
