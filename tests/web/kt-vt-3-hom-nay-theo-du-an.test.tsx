// KT-VT-3 (issue #53, góp ý của GPT lúc 20:20 ngày 13/12/2026): trang Hôm nay theo đúng dự án đang chọn.
// 1) Người kiêm nhiệm (kế toán ở A, đội trưởng ở B) đứng ở B nhận việc của đội trưởng, không có lối tắt tài chính.
// 2) Đổi từ dự án A (có thời tiết nhật ký) sang B (chưa có nhật ký) thì xóa thời tiết của A.
// 3) Lỗi tải đèn sức khỏe dự án báo lỗi và cho thử lại, không kết luận "không có công trình đèn đỏ".
// 4) Bấm ô "Quá hạn"/"Đến hạn hôm nay" chỉ hiện việc ở mức đó; ô "Chờ tôi xử lý" (đếm mọi việc) mở Tất cả.
// Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { TodayPage } from '../../app/web/src/pages/TodayPage';
import type { TodayView } from '../../app/web/src/today/model';
import { RoleToday } from '../../app/web/src/ux/RoleToday';
import { roleFamily, roleFamilyAt } from '../../app/web/src/ux/role-menu';
import { mockServer } from './helpers';

const KIEM_NHIEM = {
  hoTen: 'Người kiêm nhiệm giả lập',
  vaiTro: [
    { vaiTro: 'KE_TOAN', duAnId: 'pA', quyen: ['THANH_TOAN_CHOT', 'DONG_TIEN_XEM'] }, // KT-VT-4: đúng quyền KE_TOAN trong ma trận
    { vaiTro: 'DOI_TRUONG', duAnId: 'pB', quyen: ['CHAM_CONG_LAP'] },
  ],
};

let session = 0;
beforeEach(() => {
  localStorage.clear();
  // Mỗi bài một phiên riêng để bộ nhớ đệm đèn sức khỏe (theo phiên) không dùng lại kết quả của bài khác.
  session += 1;
  setToken(`token-gia-lap-kt-vt-3-${session}`);
});
afterEach(() => {
  localStorage.clear();
  setToken(null);
});

describe('KT-VT-3: vai trò theo dự án đang chọn', () => {
  it('KT-VT-3: roleFamilyAt chỉ xét vai trò toàn công ty và vai trò ở đúng dự án', () => {
    expect(roleFamily(KIEM_NHIEM)).toBe('ke-toan');
    expect(roleFamilyAt(KIEM_NHIEM, 'pA')).toBe('ke-toan');
    expect(roleFamilyAt(KIEM_NHIEM, 'pB')).toBe('doi-truong');
    expect(roleFamilyAt(KIEM_NHIEM, 'pC')).toBeNull();
    expect(roleFamilyAt(KIEM_NHIEM, null)).toBe('ke-toan');
    const congTy = { vaiTro: [{ vaiTro: 'KE_TOAN_TRUONG', duAnId: null, quyen: [] }, { vaiTro: 'DOI_TRUONG', duAnId: 'pB', quyen: [] }] };
    expect(roleFamilyAt(congTy, 'pB')).toBe('ke-toan');
  });

  it('KT-VT-3: kế toán ở A, đội trưởng ở B, đứng ở B: không có nút Kỳ thanh toán, Dòng tiền của B', async () => {
    mockServer({ '/api/toi': KIEM_NHIEM });
    render(<RoleToday projectId="pB" tasks={[]} />);
    expect(await screen.findByText('Việc của đội trưởng')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Chấm công hôm nay' })).toHaveAttribute('href', '#/du-an/pB/cham-cong/lap');
    expect(screen.queryByText('Việc của kế toán')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Kỳ thanh toán' })).toBeNull();
    expect(document.querySelector('a[href="#/du-an/pB/thanh-toan"]')).toBeNull();
    expect(document.querySelector('a[href="#/du-an/pB/dong-tien"]')).toBeNull();
  });

  it('KT-VT-3: cùng người đó đứng ở A vẫn thấy việc của kế toán', async () => {
    mockServer({ '/api/toi': KIEM_NHIEM });
    render(<RoleToday projectId="pA" tasks={[]} />);
    expect(await screen.findByText('Việc của kế toán')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Kỳ thanh toán' })).toHaveAttribute('href', '#/du-an/pA/thanh-toan');
  });
});

describe('KT-VT-3: thời tiết nhật ký khi đổi dự án', () => {
  it('KT-VT-3: A có thời tiết, đổi sang B chưa có nhật ký thì không còn thời tiết của A', async () => {
    mockServer({
      '/api/toi': { hoTen: 'Chỉ huy giả lập', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: null, quyen: [] }] },
      '/api/du-an/pA/nhat-ky': [{ weatherMorning: 'Nắng', weatherAfternoon: null, weatherNight: null }],
      '/api/du-an/pB/nhat-ky': [],
    });
    const view = render(<RoleToday projectId="pA" tasks={[]} />);
    expect(await screen.findByText(/Thời tiết nhật ký hôm nay: Sáng Nắng/)).toBeInTheDocument();
    view.rerender(<RoleToday projectId="pB" tasks={[]} />);
    await waitFor(() => expect(screen.queryByText(/Sáng Nắng/)).toBeNull());
    expect(screen.getByText(/Chưa có thời tiết trong nhật ký hôm nay/)).toBeInTheDocument();
  });
});

describe('KT-VT-3: lỗi tải đèn sức khỏe dự án', () => {
  it('KT-VT-3: máy chủ lỗi thì báo lỗi, không nói "không có công trình đèn đỏ"; bấm Thử lại tải lại được', async () => {
    let fail = true;
    const { calls } = mockServer({
      '/api/toi': { hoTen: 'Giám đốc giả lập', vaiTro: [{ vaiTro: 'BAN_GIAM_DOC', duAnId: null, quyen: [] }] },
      '/api/tong-quan/den-suc-khoe': () =>
        fail
          ? { status: 500, body: { message: 'Lỗi giả lập.' } }
          : { body: { ngay: '2026-12-13', duAn: [{ duAnId: 'pA', ma: 'DA-A', ten: 'Cầu giả lập A', den: { tong: { mau: 'DO' } } }], demDen: {} } },
      '/api/dong-tien/du-bao': { khoang: [] },
    });
    render(<RoleToday projectId={null} tasks={[]} />);
    expect(await screen.findByText(/Chưa tải được đèn sức khỏe dự án/)).toBeInTheDocument();
    expect(screen.queryByText(/Không có công trình đèn đỏ/)).toBeNull();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    const list = await screen.findByRole('list', { name: 'Công trình đèn đỏ' });
    expect(within(list).getByText('Cầu giả lập A')).toBeInTheDocument();
    expect(screen.queryByText(/Chưa tải được đèn sức khỏe dự án/)).toBeNull();
    expect(calls.filter((c) => c.url.startsWith('/api/tong-quan/den-suc-khoe')).length).toBe(2);
  });
});

const QUA = {
  maNguon: 'ton-tai', tenNguon: 'Tồn tại', loai: 'TON_TAI', tieuDe: 'Việc quá hạn giả lập', duAnId: 'pA', tenDuAn: 'Cầu giả lập A',
  han: '2026-11-01', mucGap: 'QUA_HAN', duongDan: 'du-an/pA/hien-truong/ton-tai/t1', nhom: 'TOI_DUYET', doiTuongId: 't1',
};
const DEN = {
  maNguon: 'nhat-ky', tenNguon: 'Nhật ký', loai: 'NHAT_KY', tieuDe: 'Việc đến hạn giả lập', duAnId: 'pA', tenDuAn: 'Cầu giả lập A',
  han: '2026-12-13', mucGap: 'DEN_HAN', duongDan: 'nhat-ky/d1', nhom: 'TOI_LAM', doiTuongId: 'd1',
};
const TRONG = { ...DEN, tieuDe: 'Việc trong hạn giả lập', mucGap: 'BINH_THUONG', doiTuongId: 'd2' };

function view(): TodayView {
  return {
    kpi: { quaHan: 1, denHanHomNay: 1, choToiXuLy: 3, nhacHanChuaDoc: 0 },
    muc: [QUA, DEN, TRONG],
    nhom: { TOI_LAM: [DEN, TRONG], TOI_DUYET: [QUA], TOI_GIAO: [], TOI_THEO_DOI: [] },
    loiNguon: [],
    keHoachTuan: { coPhanHe: false, ghiChu: null, tu: '2026-12-07T00:00:00.000Z', den: '2026-12-13T00:00:00.000Z', keHoach: [] },
    banTinSang: { coPhanHe: false, ghiChu: null },
    duAnGanDay: [],
    lamNhanh: [],
    duAnDangChon: null,
    ghiChuLamNhanh: null,
    nhacHan: { chuaDoc: 0, muc: [] },
  };
}

function titles(): string[] {
  return within(screen.getByRole('list', { name: 'Việc hôm nay' }))
    .getAllByRole('link')
    .map((a) => a.querySelector('strong')?.textContent ?? '');
}

describe('KT-VT-3: ô chỉ số trên Hôm nay mở đúng danh sách', () => {
  it('KT-VT-3: Quá hạn chỉ hiện việc quá hạn, Đến hạn hôm nay chỉ hiện việc đến hạn, Chờ tôi xử lý hiện tất cả', async () => {
    mockServer({ '/api/hom-nay': view(), '/api/toi': { hoTen: 'Người giả lập', vaiTro: [] }, '/api/trang-dau': { trang: 'HOM_NAY', macDinh: true, doiDuoc: false, luaChon: [] } });
    render(<TodayPage projectId={null} />);
    await screen.findByRole('list', { name: 'Việc hôm nay' });
    expect(titles()).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: /^Quá hạn: 1/ }));
    expect(titles()).toEqual(['Việc quá hạn giả lập']);
    expect(screen.getByText(/Đang lọc: Quá hạn \(1 việc\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Đến hạn hôm nay: 1/ }));
    expect(titles()).toEqual(['Việc đến hạn giả lập']);

    // Số của ô bằng số việc hiện ra.
    fireEvent.click(screen.getByRole('button', { name: /^Chờ tôi xử lý: 3/ }));
    expect(titles()).toHaveLength(3);
    expect(screen.queryByText(/Đang lọc:/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^Quá hạn: 1/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ lọc' }));
    expect(titles()).toHaveLength(3);
  });
});
