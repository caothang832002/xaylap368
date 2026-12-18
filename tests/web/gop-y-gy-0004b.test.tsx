// GY-0004b (phiếu góp ý GY-0004), PL-01: bước "Mẫu nhật ký" có chỗ lưu thật; người không có quyền thấy vai trò phụ trách
// thay cho nút dẫn tới trang bị từ chối. Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions';
import { setToken } from '../../app/web/src/api';
import { DiaryProjectPage } from '../../app/web/src/pages/DiaryProjectPage';
import { ProjectSetupCard } from '../../app/web/src/pages/ProjectSetupCard';
import { mockServer } from './helpers';

const me = (role: string) => ({
  id: 'u1',
  hoTen: 'Người dùng giả lập',
  vaiTro: [{ vaiTro: role, duAnId: null, quyen: [...(ROLE_PERMISSIONS as Record<string, readonly string[]>)[role]] }],
  quyenCapRieng: [],
});

const TEMPLATE = {
  truongBatBuoc: ['thoiTiet', 'congViec'],
  laMacDinh: true,
  canCu: null,
  trangThaiDoiChieu: 'CHUA-DOI-CHIEU',
  cacTruong: [{ ma: 'thoiTiet', ten: 'Thời tiết' }, { ma: 'congViec', ten: 'Công việc' }, { ma: 'vatTu', ten: 'Vật tư' }],
};

beforeEach(() => {
  localStorage.clear();
  setToken('token-gia-lap-gy-0004b');
});
afterEach(() => {
  localStorage.clear();
  setToken(null);
  vi.unstubAllGlobals();
});

const openDiary = (role: string, tab: string) => {
  const server = mockServer({
    '/api/toi': me(role),
    '/api/du-an/p1': { id: 'p1', code: 'GL-01', name: 'Dự án giả lập' },
    '/api/du-an/p1/nhat-ky': [],
    '/api/du-an/p1/nhat-ky/mau': TEMPLATE,
    'PUT /api/du-an/p1/nhat-ky/mau': { ...TEMPLATE, laMacDinh: false },
  });
  render(<DiaryProjectPage projectId="p1" tab={tab} />);
  return server;
};

describe('GY-0004b, PL-01: thẻ Mẫu nhật ký', () => {
  it('chỉ huy trưởng chọn mục bắt buộc rồi lưu; không gửi vai trò xác nhận; được chỉ sang thành phần ký', async () => {
    const { calls } = openDiary('CHI_HUY_TRUONG', 'mau');
    const material = await screen.findByRole('checkbox', { name: 'Vật tư' });
    expect(screen.getByRole('checkbox', { name: 'Thời tiết' })).toBeChecked();
    expect(material).not.toBeChecked();
    expect(screen.getByText(/CHUA-DOI-CHIEU/)).toBeInTheDocument();
    fireEvent.click(material);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Công việc' }));
    fireEvent.change(screen.getByLabelText(/Căn cứ/), { target: { value: ' Biên bản giả lập 01 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu mẫu nhật ký' }));
    expect(await screen.findByRole('link', { name: 'chọn thành phần ký nghiệm thu' })).toHaveAttribute('href', '#/du-an/p1/nghiem-thu/cau-hinh');
    expect(JSON.parse(String(calls.find((call) => call.method === 'PUT')?.body))).toEqual({ truongBatBuoc: ['thoiTiet', 'vatTu'], canCu: 'Biên bản giả lập 01' });
  });

  it('kế toán trưởng mở thẳng đường dẫn: chỉ xem, không có nút lưu', async () => {
    openDiary('KE_TOAN_TRUONG', 'mau');
    expect(await screen.findByText('Bạn chỉ xem được mẫu này.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Vật tư' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Lưu mẫu nhật ký' })).toBeNull();
  });

  it('thẻ chỉ hiện cho người có quyền sửa mẫu', async () => {
    openDiary('KY_THUAT_HIEN_TRUONG', 'cua-toi');
    expect(await screen.findByRole('link', { name: 'Lệnh dừng' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Mẫu nhật ký' })).toBeNull());
  });
});

describe('GY-0004b: khối Khởi tạo dự án theo quyền', () => {
  const step = (patch: Record<string, unknown>) => ({ batBuoc: true, trangThai: 'CHUA', chiTiet: '', lyDo: null, nguoi: null, luc: null, ...patch });
  it('bước không làm được ghi vai trò phụ trách, bước làm được vẫn có nút', async () => {
    mockServer({
      '/api/du-an/p1/khoi-tao': {
        xong: false, soDat: 0, soBuoc: 2, an: [], danhMuc: { nhom: [], linhVuc: [], giaiDoan: [] },
        thongTin: { nhom: null, linhVuc: null, giaiDoan: null }, nguoiTheoDoi: [], nguoiNoiBo: null, duocSua: false,
        buoc: [
          step({ ma: 'MAU_NHAT_KY_VA_KY', ten: 'Mẫu nhật ký', duongDan: 'du-an/p1/nhat-ky/mau', lamDuoc: false, vaiTroPhuTrach: ['GIAM_DOC_DU_AN', 'CHI_HUY_TRUONG'] }),
          step({ ma: 'TIEN_DO_DANG_DUNG', ten: 'Tiến độ', duongDan: 'du-an/p1/tien-do', lamDuoc: true, vaiTroPhuTrach: ['CHI_HUY_TRUONG'] }),
        ],
      },
    });
    render(<ProjectSetupCard projectId="p1" />);
    expect(await screen.findByText('Vai trò phụ trách: Giám đốc dự án, Chỉ huy trưởng.')).toBeInTheDocument();
    const links = screen.getAllByRole('link', { name: 'Làm bước này' });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '#/du-an/p1/tien-do');
  });
});
