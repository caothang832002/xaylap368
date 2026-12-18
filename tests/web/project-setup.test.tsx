// M26-3 (docs/58 mục C.5 số 2): khối khởi tạo trên trang chi tiết dự án.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ProjectDetailPage } from '../../app/web/src/pages/ProjectsPage';
import { mockServer } from './helpers';

beforeEach(() => setToken('tok'));
afterEach(() => vi.unstubAllGlobals());

const PROJECT = {
  // GY-0004: nút "Làm bước này" chỉ hiện với người có quyền làm bước đó.
  '/api/toi': { vaiTro: [{ vaiTro: 'GIAM_DOC_DU_AN', duAnId: 'p1', quyen: ['TIEN_DO_SUA'] }] },
  '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập', location: 'Tỉnh giả lập', fundingSource: null, workGrade: null, investor: null, pmu: null, supervisor: null, investmentDecisionDate: null, bidPackages: [] },
  '/api/du-an/p1/hop-dong': [],
  '/api/du-an/p1/nhan-su': [],
  '/api/du-an/p1/bao-cao/gia-tri': { tongGiaTri368: '0' },
};

function step(patch: Record<string, unknown> = {}) {
  return {
    ma: 'TIEN_DO_DANG_DUNG', ten: 'Tiến độ đang dùng', batBuoc: true, duongDan: 'du-an/p1/tien-do', trangThai: 'CHUA',
    chiTiet: 'Chưa có bản tiến độ đang dùng.', lyDo: null, nguoi: null, luc: null, ...patch,
  };
}

function view(patch: Record<string, unknown> = {}) {
  return {
    xong: false, soDat: 0, soBuoc: 1, buoc: [step()], an: [],
    danhMuc: {
      nhom: [{ ma: 'CHUNG', ten: 'Chung' }],
      linhVuc: [{ ma: 'GT_CAU', ten: 'Giao thông – cầu' }],
      giaiDoan: [{ ma: 'THI_CONG', ten: 'Thi công' }],
    },
    thongTin: { nhom: null, linhVuc: null, giaiDoan: null },
    nguoiTheoDoi: [],
    nguoiNoiBo: [{ id: 'u1', hoTen: 'Nguyễn Văn A', tenDangNhap: 'nguyen.a' }],
    duocSua: true,
    ...patch,
  };
}

describe('M26-3: khối khởi tạo trên trang dự án', () => {
  it('hiện tiến độ, trạng thái và nút làm bước; lý do trống thì không gửi', async () => {
    const { calls } = mockServer({ ...PROJECT, '/api/du-an/p1/khoi-tao': view() });
    render(<ProjectDetailPage id="p1" />);
    expect(await screen.findByRole('heading', { name: 'Khởi tạo dự án' })).toBeInTheDocument();
    expect(screen.getByText('0/1 bước')).toBeInTheDocument();
    expect(screen.getByText('Chưa')).toBeInTheDocument();
    expect(screen.getByText('Tiến độ đang dùng')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Làm bước này' })).toHaveAttribute('href', '#/du-an/p1/tien-do');
    expect(screen.getByText('Người theo dõi nhận nhắc tóm tắt, không được thêm quyền xem dự án.')).toBeInTheDocument();
    expect(screen.queryByText('Đã khởi tạo xong')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Không áp dụng' }));
    fireEvent.click(screen.getByRole('button', { name: 'Đánh dấu không áp dụng' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần ghi lý do không áp dụng.');
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0);
    expect(document.body.textContent).not.toContain('KHONG_AP_DUNG');
  });

  it('đã xong thì thu thành một dòng và vẫn mở lại được các bước', async () => {
    mockServer({
      ...PROJECT,
      '/api/du-an/p1/khoi-tao': view({ xong: true, soDat: 1, buoc: [step({ trangThai: 'DAT', chiTiet: 'Đã có bản tiến độ đang dùng.' })] }),
    });
    render(<ProjectDetailPage id="p1" />);
    const summary = await screen.findByText('Đã khởi tạo xong');
    const box = summary.closest('details');
    expect(box).toHaveProperty('open', false);
    const link = await screen.findByRole('link', { name: 'Làm bước này' });
    expect(box).toContainElement(link);
    expect(link).toHaveAttribute('href', '#/du-an/p1/tien-do');
    fireEvent.click(summary);
    expect(box).toHaveProperty('open', true);
  });

  it('máy chủ không trả khối khởi tạo thì trang dự án vẫn mở, không hiện cảnh báo của khối này', async () => {
    mockServer(PROJECT);
    render(<ProjectDetailPage id="p1" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Dự án cầu giả lập' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Khởi tạo dự án' })).toBeNull();
    expect(screen.queryByText('Đã khởi tạo xong')).toBeNull();
  });
});
