// GY-0004 (phiếu góp ý 18/12/2026, tài khoản giám đốc): (1) ô "Phải thu đã quá hạn" ra bảng công nợ quá hạn; (2) thẻ Khởi tạo dự án không
// dẫn người thiếu quyền tới trang báo lỗi, bước mẫu nhật ký có đúng chỗ cấu hình; (3) mở việc ở Điều hành rồi quay lại đúng chỗ. Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions';
import { defaultStepConfig } from '../../app/server/src/projects/setup';
import { setToken } from '../../app/web/src/api';
import { BackToCommand } from '../../app/web/src/command/BackToCommand';
import { attentionElementId, readReturnPoint, saveReturnPoint } from '../../app/web/src/command/return-point';
import { OverviewHeadline } from '../../app/web/src/overview/OverviewHeadline';
import type { Overview } from '../../app/web/src/overview/model';
import { overdueRows, overdueTotal } from '../../app/web/src/overview/overdue-debt';
import { CommandCenterPage } from '../../app/web/src/pages/CommandCenterPage';
import { DiaryProjectPage } from '../../app/web/src/pages/DiaryProjectPage';
import { OverdueDebtPage } from '../../app/web/src/pages/OverdueDebtPage';
import { ProjectSetupCard } from '../../app/web/src/pages/ProjectSetupCard';
import { SETUP_STEP_ACCESS } from '../../app/web/src/projects/setup-step-access';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const PERMS = ROLE_PERMISSIONS as Record<string, readonly string[]>;
const me = (role: string, duAnId: string | null = null) => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro: role, duAnId, quyen: [...PERMS[role]] }], quyenCapRieng: [] });

let session = 0;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  session += 1;
  setToken(`token-gia-lap-gy-0004-${session}`);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.location.hash = '';
  setToken(null);
});

// ---------------------------------------------------------------- (1) Phải thu đã quá hạn

const debtRow = (o: Record<string, unknown>) => ({ hopDongId: 'h1', soHopDong: 'HD-GL-01', duAnId: 'p1', loaiCongNo: 'PHAI_THU' as const, doiTac: 'Ban quản lý giả lập', laLienDanh: false, conLai368: '900', quaHan368: '300', ...o });
const DEBT = {
  ngay: '2026-12-18',
  dong: [
    debtRow({}),
    debtRow({ hopDongId: 'h2', soHopDong: 'HD-GL-02', quaHan368: '9007199254740993' }),
    debtRow({ hopDongId: 'h3', soHopDong: 'HD-GL-03', quaHan368: '0' }),
    debtRow({ hopDongId: 'h4', soHopDong: 'HD-GL-04', loaiCongNo: 'PHAI_TRA' as const, quaHan368: '500' }),
    debtRow({ hopDongId: 'h5', soHopDong: 'HD-GL-05', duAnId: 'p2', quaHan368: '700' }),
    debtRow({ hopDongId: 'h9', soHopDong: 'HD-GL-09', duAnId: 'p-ngoai-bo-loc', quaHan368: '100' }),
  ],
};
const overview = (overdue: string, hidden: Record<string, number> = {}) =>
  ({ ngay: '2026-12-18', duAn: [{ duAnId: 'p1', ma: 'B-01', ten: 'Cầu giả lập' }, { duAnId: 'p2', ma: 'A-02', ten: 'Đường giả lập' }], tong: { phaiThuQuaHan368: overdue, soDuAnKhongCong: hidden } }) as unknown as Overview;

describe('GY-0004 (1): bảng công nợ phải thu quá hạn', () => {
  it('chỉ lấy hợp đồng nhận thầu quá hạn của dự án đang xem, xếp theo dự án rồi số quá hạn, cộng bằng số nguyên', () => {
    const rows = overdueRows(DEBT, overview('0').duAn);
    expect(rows.map((r) => r.soHopDong)).toEqual(['HD-GL-05', 'HD-GL-02', 'HD-GL-01']);
    expect(overdueTotal(rows)).toBe('9007199254741993');
  });

  it('ô số ở Tổng quan nhiều dự án mở bảng công nợ kèm bộ lọc, không mở Nhắc hạn; một dự án vẫn mở thẻ Công nợ của dự án', () => {
    const totals = { ...overview('700').tong } as never;
    const { unmount } = render(<OverviewHeadline totals={totals} projectCount={2} today="2026-12-18" overdueQuery="?giaiDoan=THI_CONG" />);
    const link = () => screen.getByRole('link', { name: /Phải thu đã quá hạn/ });
    expect(link()).toHaveAttribute('href', '#/cong-no-qua-han?giaiDoan=THI_CONG');
    expect(parseRoute('#/cong-no-qua-han?giaiDoan=THI_CONG')).toEqual({ page: 'cong-no-qua-han' });
    unmount();
    render(<OverviewHeadline totals={totals} projectCount={1} today="2026-12-18" singleProjectLink={() => 'du-an/p1/dong-tien/cong-no'} />);
    expect(link()).toHaveAttribute('href', '#/du-an/p1/dong-tien/cong-no');
  });

  it('trang hiện theo dự án, hợp đồng; bấm hợp đồng ra đúng thẻ Công nợ; giữ bộ lọc khi hỏi máy chủ và khi về Tổng quan', async () => {
    window.location.hash = '#/cong-no-qua-han?giaiDoan=THI_CONG';
    const { calls } = mockServer({ '/api/tong-quan': overview('9007199254741993'), '/api/cong-no': DEBT });
    render(<OverdueDebtPage />);
    expect(await screen.findByRole('link', { name: 'HD-GL-05' })).toHaveAttribute('href', '#/du-an/p2/dong-tien/cong-no/h5');
    expect(screen.queryByText('HD-GL-03')).toBeNull();
    expect(screen.queryByText('HD-GL-09')).toBeNull();
    expect(screen.queryByText(/Ô số ở Tổng quan là/)).toBeNull();
    expect(calls.some((c) => c.url === '/api/tong-quan?giaiDoan=THI_CONG')).toBe(true);
    expect(screen.getByRole('link', { name: 'Tổng quan' })).toHaveAttribute('href', '#/tong-quan?giaiDoan=THI_CONG');
  });

  it('số khác ô Tổng quan (dự án có số đầu kỳ) thì nói rõ lý do; thiếu quyền ở một phần dự án thì ghi đã cộng mấy dự án', async () => {
    mockServer({ '/api/tong-quan': overview('700', { phaiThuQuaHan368: 1 }), '/api/cong-no': DEBT });
    render(<OverdueDebtPage />);
    expect(await screen.findByText(/Ô số ở Tổng quan là 700 đ/)).toBeInTheDocument();
    expect(screen.getByText(/Đã cộng 1\/2 dự án/)).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------- (2) Khởi tạo dự án

const setupStep = (ma: string, duongDan: string) => ({ ma, ten: `Bước ${ma}`, batBuoc: true, duongDan, trangThai: 'CHUA', chiTiet: 'Chưa.', lyDo: null, nguoi: null, luc: null });
const SETUP = {
  xong: false, soDat: 0, soBuoc: 3, an: [],
  buoc: [setupStep('GAN_NGUOI', 'quan-tri/nguoi-dung'), setupStep('MAU_NHAT_KY_VA_KY', 'du-an/p1/nhat-ky/mau'), setupStep('DU_TOAN_NOI_BO', 'du-an/p1/chi-phi')],
  danhMuc: { nhom: [], linhVuc: [], giaiDoan: [] }, thongTin: { nhom: null, linhVuc: null, giaiDoan: null }, nguoiTheoDoi: [], nguoiNoiBo: null, duocSua: false,
};
const stepRow = async (ma: string) => (await screen.findByText(`Bước ${ma}`)).closest('li') as HTMLElement;

describe('GY-0004 (2): thẻ Khởi tạo dự án theo quyền', () => {
  it('bảng quyền của bước khớp máy chủ: đủ mọi bước mặc định, vai trò phụ trách thật sự có quyền', () => {
    for (const { ma } of defaultStepConfig().buoc) expect(SETUP_STEP_ACCESS[ma], ma).toBeDefined();
    for (const [ma, access] of Object.entries(SETUP_STEP_ACCESS)) {
      for (const role of access.roles) expect(access.anyPermission.some((p) => PERMS[role].includes(p)), `${ma}: ${role}`).toBe(true);
    }
  });

  it('ban giám đốc: bước không làm được thì thấy người phụ trách, không có nút; bước duyệt được vẫn có nút', async () => {
    mockServer({ '/api/toi': me('BAN_GIAM_DOC'), '/api/du-an/p1/khoi-tao': SETUP });
    render(<ProjectSetupCard projectId="p1" />);
    expect(await screen.findByText('Người phụ trách: Quản trị.')).toBeInTheDocument();
    expect(within(await stepRow('GAN_NGUOI')).queryByRole('link')).toBeNull();
    expect(within(await stepRow('MAU_NHAT_KY_VA_KY')).getByText('Người phụ trách: Giám đốc dự án hoặc Chỉ huy trưởng.')).toBeInTheDocument();
    expect(within(await stepRow('DU_TOAN_NOI_BO')).getByRole('link', { name: 'Làm bước này' })).toHaveAttribute('href', '#/du-an/p1/chi-phi');
  });

  it('chỉ huy trưởng: bước mẫu nhật ký mở thẻ Mẫu nhật ký; chỉ huy trưởng ở dự án khác thì không', async () => {
    mockServer({ '/api/toi': me('CHI_HUY_TRUONG', 'p1'), '/api/du-an/p1/khoi-tao': SETUP });
    const { unmount } = render(<ProjectSetupCard projectId="p1" />);
    await waitFor(async () => expect(within(await stepRow('MAU_NHAT_KY_VA_KY')).getByRole('link')).toHaveAttribute('href', '#/du-an/p1/nhat-ky/mau'));
    unmount();
    mockServer({ '/api/toi': me('CHI_HUY_TRUONG', 'p2'), '/api/du-an/p1/khoi-tao': SETUP });
    render(<ProjectSetupCard projectId="p1" />);
    await waitFor(async () => expect(within(await stepRow('MAU_NHAT_KY_VA_KY')).getByText(/Người phụ trách/)).toBeInTheDocument());
  });

  const TEMPLATE = { truongBatBuoc: ['thoiTiet'], vaiTroXacNhan: ['CHI_HUY_TRUONG'], laMacDinh: true, canCu: null, trangThaiDoiChieu: 'CHUA-DOI-CHIEU', cacTruong: [{ ma: 'thoiTiet', ten: 'Thời tiết' }, { ma: 'vatTu', ten: 'Vật tư' }] };
  const diaryRoutes = (role: string) => ({ '/api/toi': me(role), '/api/du-an/p1': { id: 'p1', code: 'GL-01', name: 'Dự án giả lập' }, '/api/du-an/p1/nhat-ky/mau': TEMPLATE, 'PUT /api/du-an/p1/nhat-ky/mau': TEMPLATE });

  it('thẻ Mẫu nhật ký: người có quyền chọn mục bắt buộc rồi lưu; phải có ít nhất một vai trò xác nhận', async () => {
    const { calls } = mockServer(diaryRoutes('CHI_HUY_TRUONG'));
    render(<DiaryProjectPage projectId="p1" tab="mau" />);
    fireEvent.click(await screen.findByLabelText('Vật tư'));
    fireEvent.click(screen.getByLabelText('Chỉ huy trưởng'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu mẫu nhật ký' }));
    expect(await screen.findByText('Cần ít nhất một vai trò xác nhận nhật ký.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    fireEvent.click(screen.getByLabelText('Chỉ huy trưởng'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu mẫu nhật ký' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'PUT')!.body))).toEqual({ truongBatBuoc: ['thoiTiet', 'vatTu'], vaiTroXacNhan: ['CHI_HUY_TRUONG'], canCu: null });
  });

  it('thẻ Mẫu nhật ký: ban giám đốc mở thẳng thì chỉ xem, không có nút lưu', async () => {
    mockServer(diaryRoutes('BAN_GIAM_DOC'));
    render(<DiaryProjectPage projectId="p1" tab="mau" />);
    expect(await screen.findByText(/Bạn chỉ xem được mẫu này/)).toBeInTheDocument();
    expect(screen.getByLabelText('Vật tư')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Lưu mẫu nhật ký' })).toBeNull();
  });
});

// ---------------------------------------------------------------- (3) Điều hành: quay lại đúng chỗ

const attention = (n: number) => ({
  khoa: `BAO_LANH:g${n}`, loai: 'BAO_LANH', tenLoai: 'Bảo lãnh', nguonId: `g${n}`, khoaNhac: `bl:g${n}`, duAnId: 'p1', muc: 'DO', tieuDe: `Việc giả lập ${n}`, lyDo: 'Quá hạn.', hetHan: '2026-12-01',
  soNgayQuaHan: 3, soTien: null, deXuat: 'Gia hạn', soCanhBao: 1, trangThai: null, daXem: false, daGiaoViec: null, giaoViec: { tieuDe: 'x', han: '2026-12-20', duAnId: 'p1', duongDan: 'cong-viec/giao' },
});
const LIST = { ngay: '2026-12-18', quyTacXepHang: 'Đỏ trước.', tongHop: { tong: 14, do: 14, vang: 0, dangAn: 0, hienToiDa: 30 }, viec: Array.from({ length: 14 }, (_, i) => attention(i + 1)) };
const commandRoutes = { '/api/toi': me('BAN_GIAM_DOC'), '/api/du-an': [{ id: 'p1', code: 'GL-01', name: 'Cầu giả lập' }], '/api/dieu-hanh/viec-can-xu-ly': LIST };

describe('GY-0004 (3): mở một việc ở Điều hành rồi quay lại', () => {
  it('ghi nhớ dự án đang lọc, danh sách đã mở hết và việc vừa mở; quay lại thì hiện như cũ và cuộn tới đúng việc', async () => {
    const scroll = vi.fn();
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: scroll });
    const { calls } = mockServer(commandRoutes);
    const first = render(<CommandCenterPage />);
    await screen.findByText('Việc giả lập 1');
    expect(scroll).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Dự án'), { target: { value: 'p1' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Xem thêm 4 việc' }));
    const open = within(screen.getByText('Việc giả lập 13').closest('li')!).getByRole('link', { name: 'Mở' });
    // Giữ Ctrl để mở thẻ trình duyệt mới thì không ghi nhớ.
    fireEvent.click(open, { ctrlKey: true });
    expect(readReturnPoint()).toBeNull();
    fireEvent.click(open);
    expect(readReturnPoint()).toEqual({ duAnId: 'p1', all: true, khoa: 'BAO_LANH:g13' });
    first.unmount();

    calls.length = 0;
    render(<CommandCenterPage />);
    const card = (await screen.findByText('Việc giả lập 13')).closest('li')!;
    expect(card.id).toBe(attentionElementId('BAO_LANH:g13'));
    await waitFor(() => expect(scroll.mock.contexts).toContain(card));
    await waitFor(() => expect(screen.getByLabelText('Dự án')).toHaveValue('p1'));
    expect(calls.some((c) => c.url === '/api/dieu-hanh/viec-can-xu-ly?duAnId=p1')).toBe(true);
    // Chỉ dùng một lần: lần mở sau bắt đầu từ đầu.
    expect(readReturnPoint()).toBeNull();
  });

  it('trang đích có lối "Về Điều hành"; bấm mục khác trên menu thì lối này mất', () => {
    const { rerender, container } = render(<BackToCommand page="bao-lanh" />);
    expect(container).toBeEmptyDOMElement();
    saveReturnPoint({ duAnId: '', all: false, khoa: 'BAO_LANH:g1' });
    rerender(<BackToCommand page="hop-dong" />);
    expect(screen.getByRole('link', { name: 'Về Điều hành' })).toHaveAttribute('href', '#/dieu-hanh');
    const menu = document.createElement('aside');
    menu.className = 'bo-cuc-menu';
    menu.innerHTML = '<a href="#/lich">Lịch</a>';
    document.body.append(menu);
    fireEvent.click(menu.querySelector('a')!);
    expect(screen.queryByRole('link', { name: 'Về Điều hành' })).toBeNull();
    expect(readReturnPoint()).toBeNull();
    menu.remove();
  });
});
