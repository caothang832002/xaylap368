// M20-3 (docs/53 mục 6.1, 6.5, 6.6; kiểm thử 15 phần việc): Việc của tôi, giao việc, chi tiết việc.
// Tràn ngang 390px đo bằng trình duyệt thật (scripts/chup-anh-giao-dien.cjs). Bài này kiểm cấu trúc: một cột lưới,
// thẻ gọn, nút đúng trạng thái và quyền.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { AppShell } from '../../app/web/src/layout/AppShell';
import { MENU, visibleMenu } from '../../app/web/src/layout/menu';
import { WorkAssignPage } from '../../app/web/src/pages/WorkAssignPage';
import { WorkBoardPage } from '../../app/web/src/pages/WorkBoardPage';
import { WorkDetailPage } from '../../app/web/src/pages/WorkDetailPage';
import { WorkInboxPage } from '../../app/web/src/pages/WorkInboxPage';
import { parseRoute } from '../../app/web/src/router';
import { AssignWorkButton } from '../../app/web/src/work/AssignWorkButton';
import { assignPreset, cardActions, detailActions, onTimeByPerson, punctuality, todayInVietnam, type WorkDetail, type WorkListItem } from '../../app/web/src/work/model';
import { mockServer } from './helpers';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const TASK = '33333333-3333-4333-8333-333333333333';
const PROJECT = '44444444-4444-4444-8444-444444444444';

function viewer(quyen: string[] = ['GIAO_VIEC'], extra: Record<string, unknown> = {}) {
  return { id: ME, hoTen: 'Tôi giả lập', vaiTro: [{ vaiTro: 'DOI_TRUONG', duAnId: null, quyen }], ...extra };
}

function listItem(over: Partial<WorkListItem> & Pick<WorkListItem, 'id' | 'trangThai' | 'nguoiThucHienId'>): WorkListItem {
  return {
    so: 'CV-00001',
    tieuDe: 'Việc',
    uuTien: 'BINH_THUONG',
    riengTu: false,
    duAnId: PROJECT,
    donViId: null,
    hanHieuLuc: '2026-06-20',
    phanTram: 10,
    nguoiGiaoId: OTHER,
    ...over,
  };
}

function detail(over: Partial<WorkDetail> = {}): WorkDetail {
  return {
    id: TASK,
    so: 'CV-00001',
    tieuDe: 'Kiểm tra cốt thép',
    moTa: 'Mô tả việc giả lập',
    trangThai: 'CHO_NHAN',
    uuTien: 'BINH_THUONG',
    nguoiGiao: { id: OTHER, hoTen: 'Người giao' },
    nguoiThucHien: { id: ME, hoTen: 'Tôi giả lập' },
    duAnId: null,
    donViId: null,
    viecChaId: null,
    hanGoc: '2026-06-18',
    hanHieuLuc: '2026-06-20',
    hanChiNgay: true,
    canDuyetKetQua: true,
    riengTu: false,
    phanTram: 0,
    cheDoTienDo: 'NHAP_TAY',
    tuHoanThanh: false,
    soLanGiaHan: 0,
    soLanTraLai: 0,
    nguon: 'TAY',
    nguoiDuyetKetQuaId: null,
    ketQua: null,
    danhMuc: [],
    viecCon: [],
    lienKet: [{ loai: 'TON_TAI', nhan: 'Tồn tại không mở được', moDuoc: false }],
    suKien: [{ id: 'ev1', loai: 'GIAO', nguoiId: OTHER, luc: '2026-06-01T01:00:00.000Z', noiDung: 'Giao việc.' }],
    danhGia: null,
    giaHanCho: null,
    ...over,
  };
}

afterEach(() => {
  setToken(null);
  window.location.hash = '';
});

describe('M20-3 quy tắc nút và đúng hạn', () => {
  const base = { meId: ME, coQuyenGiao: true };

  it('nút trên thẻ chỉ hiện với việc M20, đúng người thực hiện và đúng trạng thái', () => {
    expect(cardActions({ ...base, maNguon: 'CONG_VIEC', trangThai: 'CHO_NHAN', nguoiThucHienId: ME })).toEqual(['NHAN']);
    expect(cardActions({ ...base, maNguon: 'CONG_VIEC', trangThai: 'DA_NHAN', nguoiThucHienId: ME })).toEqual(['CAP_NHAT', 'BAO_XONG']);
    expect(cardActions({ ...base, maNguon: 'CONG_VIEC', trangThai: 'DANG_LAM', nguoiThucHienId: ME })).toEqual(['CAP_NHAT', 'BAO_XONG']);
    expect(cardActions({ ...base, maNguon: 'CONG_VIEC', trangThai: 'TAM_DUNG', nguoiThucHienId: ME })).toEqual([]);
    expect(cardActions({ ...base, maNguon: 'CONG_VIEC', trangThai: 'CHO_NHAN', nguoiThucHienId: OTHER })).toEqual([]);
    expect(cardActions({ ...base, maNguon: 'NHAT_KY', trangThai: 'CHO_NHAN', nguoiThucHienId: ME })).toEqual([]);
    expect(cardActions({ ...base, coQuyenGiao: false, maNguon: 'CONG_VIEC', trangThai: 'CHO_NHAN', nguoiThucHienId: ME })).toEqual([]);
  });

  it('nút chi tiết theo vai trò: người làm không tự duyệt, người giao không nhận hộ', () => {
    const open = { ...base, nguoiGiaoId: OTHER, nguoiThucHienId: ME, nguoiDuyetId: null, coGiaHanCho: false };
    expect(detailActions({ ...open, trangThai: 'CHO_NHAN' })).toEqual(['NHAN', 'TU_CHOI', 'VIEC_CON', 'BINH_LUAN']);
    expect(detailActions({ ...open, trangThai: 'DANG_LAM' })).toEqual(['CAP_NHAT', 'BAO_XONG', 'GIA_HAN', 'VIEC_CON', 'BINH_LUAN']);
    expect(detailActions({ ...open, trangThai: 'CHO_DUYET_KET_QUA', meId: OTHER, nguoiThucHienId: ME, nguoiGiaoId: OTHER })).toEqual(['DUYET_KET_QUA', 'TRA_LAI', 'HUY', 'CHUYEN_NGUOI', 'BINH_LUAN']);
    expect(detailActions({ ...open, trangThai: 'CHO_DUYET_KET_QUA' })).not.toContain('DUYET_KET_QUA');
    expect(detailActions({ ...open, trangThai: 'DANG_LAM', meId: OTHER, nguoiGiaoId: OTHER, nguoiThucHienId: ME, coGiaHanCho: true })).toEqual(['DUYET_GIA_HAN', 'TAM_DUNG', 'HUY', 'CHUYEN_NGUOI', 'BINH_LUAN']);
    expect(detailActions({ ...open, trangThai: 'TAM_DUNG', meId: OTHER, nguoiGiaoId: OTHER, nguoiThucHienId: ME })).toEqual(['TIEP_TUC', 'HUY', 'CHUYEN_NGUOI', 'BINH_LUAN']);
    expect(detailActions({ ...open, coQuyenGiao: false, trangThai: 'CHO_NHAN' })).toEqual([]);
  });

  it('đúng hạn bỏ việc hủy; quá hạn là việc còn mở đã qua hạn hiệu lực', () => {
    expect(punctuality({ trangThai: 'HUY', hanHieuLuc: '2026-06-01' }, '2026-06-20')).toBe('KHONG_TINH');
    expect(punctuality({ trangThai: 'DANG_LAM', hanHieuLuc: '2026-06-01T00:00:00.000Z' }, '2026-06-20')).toBe('QUA_HAN');
    expect(punctuality({ trangThai: 'HOAN_THANH', hanHieuLuc: '2026-06-01' }, '2026-06-20')).toBe('DUNG_HAN');
    expect(punctuality({ trangThai: 'DANG_LAM', hanHieuLuc: '2026-06-20' }, '2026-06-20')).toBe('DUNG_HAN');
    expect(onTimeByPerson([
      { nguoiThucHienId: 'b', trangThai: 'DANG_LAM', hanHieuLuc: '2026-06-01' },
      { nguoiThucHienId: 'a', trangThai: 'HUY', hanHieuLuc: '2026-06-01' },
      { nguoiThucHienId: 'a', trangThai: 'HOAN_THANH', hanHieuLuc: '2026-06-01' },
    ], '2026-06-20')).toEqual([
      { nguoiId: 'b', soViec: 1, dungHan: 0, quaHan: 1 },
      { nguoiId: 'a', soViec: 1, dungHan: 1, quaHan: 0 },
    ]);
    expect(todayInVietnam(new Date('2026-06-01T17:30:00.000Z'))).toBe('2026-06-02');
  });
});

describe('M20-3 menu, đường dẫn, thanh trên', () => {
  it('nhóm Công việc không nằm thanh dưới; cấu hình chỉ người xem toàn công ty', () => {
    const group = MENU.find((item) => item.title === 'Công việc');
    expect(group?.items.map((item) => item.label)).toEqual(['Việc của tôi', 'Bảng việc', 'Khối lượng việc', 'Chuyển giao việc', 'Lịch', 'Cuộc họp', 'Việc định kỳ', 'Báo cáo định kỳ', 'Cấu hình giao việc']);
    expect(group?.items.every((item) => !item.mobile)).toBe(true);
    expect(group?.items.find((item) => item.label === 'Việc của tôi')?.anyPermission).toEqual(['GIAO_VIEC']);
    expect(group?.items.find((item) => item.label === 'Cấu hình giao việc')?.anyPermission).toEqual(['GIAO_VIEC_XEM_TOAN_CONG_TY']);
    const plain = { vaiTro: [{ vaiTro: 'DOI_TRUONG', duAnId: null, quyen: ['DU_AN_XEM'] }] };
    const worker = { vaiTro: [{ vaiTro: 'DOI_TRUONG', duAnId: null, quyen: ['GIAO_VIEC'] }] };
    const director = { vaiTro: [{ vaiTro: 'BAN_GIAM_DOC', duAnId: null, quyen: ['GIAO_VIEC', 'GIAO_VIEC_XEM_TOAN_CONG_TY'] }] };
    expect(visibleMenu(plain).flatMap((item) => item.items.map((row) => row.label))).not.toContain('Việc của tôi');
    expect(visibleMenu(worker).flatMap((item) => item.items.map((row) => row.label))).toEqual(expect.arrayContaining(['Việc của tôi', 'Bảng việc', 'Việc định kỳ']));
    expect(visibleMenu(worker).flatMap((item) => item.items.map((row) => row.label))).not.toContain('Cấu hình giao việc');
    expect(visibleMenu(director).flatMap((item) => item.items.map((row) => row.label))).toContain('Cấu hình giao việc');
  });

  it('địa chỉ việc và tham số giao nhanh', () => {
    expect(parseRoute('#/cong-viec')).toEqual({ page: 'viec-cua-toi' });
    expect(parseRoute('#/cong-viec/giao?duAnId=x')).toEqual({ page: 'giao-viec' });
    expect(parseRoute('#/cong-viec/bang')).toEqual({ page: 'bang-viec' });
    expect(parseRoute('#/cong-viec/cau-hinh')).toEqual({ page: 'cau-hinh-giao-viec' });
    expect(parseRoute('#/cong-viec/dinh-ky')).toEqual({ page: 'viec-dinh-ky' });
    expect(parseRoute('#/cong-viec/dinh-ky/mau-1')).toEqual({ page: 'mau-viec', id: 'mau-1' });
    expect(parseRoute('#/cong-viec/cv-1')).toEqual({ page: 'chi-tiet-viec', id: 'cv-1' });
    expect(assignPreset(`#/cong-viec/giao?duAnId=${PROJECT}&viecChaId=${TASK}&loai=TON_TAI&ma=${TASK}&nhan=Tồn tại 1`)).toEqual({
      duAnId: PROJECT,
      viecChaId: TASK,
      lienKet: { loai: 'TON_TAI', ma: TASK, nhan: 'Tồn tại 1' },
      tieuDe: null,
      han: null,
      dieuHanh: null,
    });
    expect(assignPreset('#/cong-viec/giao?loai=KHONG_RO&ma=abc&nhan=Loại lạ')).toEqual({ duAnId: null, viecChaId: null, lienKet: null, tieuDe: null, han: null, dieuHanh: null });
    // M22-1 (docs/55 mục 4.1): điền sẵn từ trung tâm điều hành; hạn sai dạng, khóa lạ thì bỏ.
    expect(assignPreset('#/cong-viec/giao?tieuDe=Gia hạn bảo lãnh&han=2026-12-20&dieuHanh=BAO_LANH:abc')).toMatchObject({ tieuDe: 'Gia hạn bảo lãnh', han: '2026-12-20', dieuHanh: 'BAO_LANH:abc' });
    expect(assignPreset('#/cong-viec/giao?han=20/12/2026&dieuHanh=<script>')).toMatchObject({ han: null, dieuHanh: null });
  });

  it('biểu tượng thanh trên lấy số quá hạn cộng đến hạn hôm nay', async () => {
    mockServer({ '/api/du-an': [], '/api/nhac-han': { muc: [] }, '/api/cho-toi-duyet': { tong: 0 }, '/api/viec-cua-toi': { so: 4 } });
    render(<AppShell me={{ hoTen: 'Kỹ thuật giả lập', vaiTro: [] }} route={{ page: 'du-an' }} onLogout={() => undefined}><p>x</p></AppShell>);
    expect(await screen.findByRole('link', { name: 'Việc của tôi: 4 việc quá hạn hoặc đến hạn hôm nay' })).toHaveAttribute('href', '#/cong-viec');
    const bells = screen.getAllByRole('link', { name: 'Nhắc hạn' });
    expect(bells.some((link) => link.getAttribute('href') === '#/nhac-han' && link.classList.contains('bo-cuc-chuong'))).toBe(true);
  });

  it('nút Giao việc ở phân hệ khác chỉ hiện khi có quyền', async () => {
    const hidden = mockServer({ '/api/toi': viewer([]) });
    const { unmount } = render(<AssignWorkButton projectId={PROJECT} loai="TON_TAI" ma={TASK} nhan="Tồn tại 1" />);
    await waitFor(() => expect(hidden.calls.some((call) => call.url === '/api/toi')).toBe(true));
    expect(screen.queryByRole('link', { name: 'Giao việc' })).toBeNull();
    unmount();
    mockServer({ '/api/toi': viewer() });
    render(<AssignWorkButton projectId={PROJECT} loai="TON_TAI" ma={TASK} nhan="Tồn tại 1" />);
    const link = await screen.findByRole('link', { name: 'Giao việc' });
    expect(link).toHaveAttribute('href', `#/cong-viec/giao?duAnId=${PROJECT}&loai=TON_TAI&ma=${TASK}&nhan=T%E1%BB%93n+t%E1%BA%A1i+1`);
  });
});

describe('M20-3 kiểm thử 15 phần việc', () => {
  const inboxItem = (over: Record<string, unknown>) => ({
    maNguon: 'CONG_VIEC',
    tenNguon: 'Việc',
    loai: 'CONG_VIEC',
    duAnId: PROJECT,
    tenDuAn: 'Cầu giả lập',
    han: '2026-06-20',
    mucGap: 'BINH_THUONG',
    duongDan: 'cong-viec/cv',
    nhom: 'TOI_LAM',
    ...over,
  });

  it('thẻ Việc của tôi: nút Nhận, Cập nhật, Báo xong đúng trạng thái; thẻ gọn không dùng nút trần', async () => {
    const tasks = [
      listItem({ id: 'cho', trangThai: 'CHO_NHAN', nguoiThucHienId: ME, tieuDe: 'Việc chờ nhận' }),
      listItem({ id: 'lam', trangThai: 'DANG_LAM', nguoiThucHienId: ME, tieuDe: 'Việc đang làm' }),
      listItem({ id: 'khac', trangThai: 'DA_NHAN', nguoiThucHienId: OTHER, tieuDe: 'Việc của người khác' }),
      listItem({ id: 'dung', trangThai: 'TAM_DUNG', nguoiThucHienId: ME, tieuDe: 'Việc tạm dừng' }),
    ];
    const server = mockServer({
      '/api/toi': viewer(),
      '/api/cau-hinh/nhac-cong-viec': { theoDoi: true },
      '/api/cong-viec': tasks,
      '/api/viec-cua-toi': {
        so: 1,
        kpi: { quaHan: 1, denHanHomNay: 2, choToiNhan: 3, choToiDuyet: 4 },
        muc: [],
        nhom: {
          TOI_LAM: [
            inboxItem({ tieuDe: 'Việc chờ nhận', doiTuongId: 'cho', duongDan: 'cong-viec/cho' }),
            inboxItem({ tieuDe: 'Việc đang làm', doiTuongId: 'lam', duongDan: 'cong-viec/lam' }),
            inboxItem({ tieuDe: 'Việc của người khác', doiTuongId: 'khac', duongDan: 'cong-viec/khac' }),
            inboxItem({ tieuDe: 'Việc tạm dừng', doiTuongId: 'dung', duongDan: 'cong-viec/dung' }),
            inboxItem({ tieuDe: 'Nhật ký công trường', doiTuongId: 'nk', maNguon: 'NHAT_KY', tenNguon: 'Nhật ký', duongDan: 'du-an/p/nhat-ky' }),
          ],
          TOI_DUYET: [],
          TOI_GIAO: [],
          TOI_THEO_DOI: [],
        },
        loiNguon: [],
      },
    });
    setToken('t');
    render(<WorkInboxPage />);
    expect(await screen.findByRole('heading', { name: 'Việc của tôi' })).toBeInTheDocument();
    expect(screen.getAllByText('Quá hạn').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Đến hạn hôm nay').length).toBeGreaterThan(0);
    const waiting = screen.getByText('Việc chờ nhận').closest('li')!;
    expect(waiting).toHaveClass('ui-the-gon', 'ui-the-viec');
    expect(within(waiting).getByRole('button', { name: 'Nhận' })).toHaveClass('ui-nut');
    expect(within(waiting).queryByRole('button', { name: 'Cập nhật' })).toBeNull();
    expect(within(waiting).queryByRole('button', { name: 'Báo xong' })).toBeNull();
    const doing = screen.getByText('Việc đang làm').closest('li')!;
    expect(within(doing).getByRole('button', { name: 'Cập nhật' })).toBeInTheDocument();
    expect(within(doing).getByRole('button', { name: 'Báo xong' })).toBeInTheDocument();
    expect(within(doing).queryByRole('button', { name: 'Nhận' })).toBeNull();
    expect(within(screen.getByText('Việc của người khác').closest('li')!).queryByRole('button')).toBeNull();
    expect(within(screen.getByText('Việc tạm dừng').closest('li')!).queryByRole('button')).toBeNull();
    expect(within(screen.getByText('Nhật ký công trường').closest('li')!).queryByRole('button')).toBeNull();
    fireEvent.click(within(waiting).getByRole('button', { name: 'Nhận' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'POST' && call.url === '/api/cong-viec/cho/nhan')).toBe(true));
  });

  it('trang giao việc dùng lưới ô; không gắn dự án thì không đính kèm tệp', async () => {
    window.location.hash = `#/cong-viec/giao?duAnId=${PROJECT}&loai=TON_TAI&ma=${TASK}&nhan=Tồn tại móng`;
    const server = mockServer({
      '/api/toi': viewer(),
      '/api/du-an': [{ id: PROJECT, code: 'DA-1', name: 'Cầu giả lập' }],
      '/api/don-vi': [],
      '/api/cong-viec/nguoi': [{ id: OTHER, hoTen: 'Nguyễn An', donViId: null, tenDonVi: 'Đội 1', capDuoi: true, cungDuAn: true }],
      'POST /api/cong-viec': detail({ id: TASK, trangThai: 'CHO_NHAN' }),
    });
    setToken('t');
    render(<WorkAssignPage />);
    expect(await screen.findByText('Tồn tại móng')).toBeInTheDocument();
    expect(document.querySelector('.ui-luoi-o')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Làm' }));
    fireEvent.change(screen.getByLabelText('Hạn'), { target: { value: '2026-06-30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Giao việc' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'POST' && call.url === '/api/cong-viec')).toBe(true));
    const posted = server.calls.find((call) => call.method === 'POST' && call.url === '/api/cong-viec');
    const body = JSON.parse(String(posted?.body)) as { nguon?: string; lienKet?: { loai: string }[]; nguoiThucHienId: string };
    expect(body.nguon).toBe('DOI_TUONG');
    expect(body.lienKet?.[0].loai).toBe('TON_TAI');
    expect(body.nguoiThucHienId).toBe(OTHER);
    fireEvent.change(screen.getByLabelText('Dự án'), { target: { value: '' } });
    expect(screen.getByText('Việc không gắn dự án thì chưa đính kèm tệp được.')).toBeInTheDocument();
  });

  it('M22-1 kiểm thử M22 số 2: giao việc từ trung tâm điều hành — form điền sẵn, chưa bấm gửi thì không tạo việc; gửi xong ghi "đã giao việc"', async () => {
    window.location.hash = `#/cong-viec/giao?duAnId=${PROJECT}&tieuDe=${encodeURIComponent('Giao phòng hợp đồng gia hạn bảo hiểm: BH-01')}&han=2026-12-20&dieuHanh=BAO_HIEM:${TASK}`;
    const server = mockServer({
      '/api/toi': viewer(),
      '/api/du-an': [{ id: PROJECT, code: 'DA-1', name: 'Cầu giả lập' }],
      '/api/don-vi': [],
      '/api/cong-viec/nguoi': [{ id: OTHER, hoTen: 'Nguyễn An', donViId: null, tenDonVi: 'Đội 1', capDuoi: true, cungDuAn: true }],
      'POST /api/cong-viec': detail({ id: TASK, trangThai: 'CHO_NHAN' }),
      'PUT /api/dieu-hanh/viec-can-xu-ly/trang-thai': { khoa: `BAO_HIEM:${TASK}`, trangThai: 'DA_GIAO_VIEC', viecId: TASK },
    });
    setToken('t');
    render(<WorkAssignPage />);
    expect(await screen.findByDisplayValue('Giao phòng hợp đồng gia hạn bảo hiểm: BH-01')).toBeInTheDocument();
    expect(screen.getByLabelText('Hạn')).toHaveValue('2026-12-20');
    fireEvent.click(await screen.findByRole('button', { name: 'Làm' }));
    expect(server.calls.some((call) => call.method !== 'GET')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Giao việc' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'PUT' && call.url === '/api/dieu-hanh/viec-can-xu-ly/trang-thai')).toBe(true));
    const posted = JSON.parse(String(server.calls.find((call) => call.method === 'POST' && call.url === '/api/cong-viec')?.body)) as { tieuDe: string; han: string; duAnId: string };
    expect(posted).toMatchObject({ tieuDe: 'Giao phòng hợp đồng gia hạn bảo hiểm: BH-01', han: '2026-12-20', duAnId: PROJECT });
    const marked = JSON.parse(String(server.calls.find((call) => call.method === 'PUT')?.body));
    expect(marked).toEqual({ khoa: `BAO_HIEM:${TASK}`, trangThai: 'DA_GIAO_VIEC', viecId: TASK });
  });

  it('chi tiết việc: nút theo quyền, liên kết không mở được chỉ còn nhãn, lưới ô một cột', async () => {
    mockServer({ '/api/toi': viewer(), [`/api/cong-viec/${TASK}`]: detail() });
    setToken('t');
    render(<WorkDetailPage id={TASK} />);
    expect(await screen.findByRole('heading', { name: /CV-00001 — Kiểm tra cốt thép/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nhận' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Từ chối' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Duyệt kết quả' })).toBeNull();
    expect(screen.getByText('Tồn tại không mở được')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Tồn tại không mở được' })).toBeNull();
    expect(document.querySelector('.ui-luoi-o')).toBeTruthy();
    expect(screen.getByText('Giao việc.')).toBeInTheDocument();
  });

  it('bảng việc trên điện thoại là danh sách, trên máy tính là cột', async () => {
    const the = {
      id: 'cv', so: 'CV-1', tieuDe: 'Đổ bê tông', trangThai: 'DANG_LAM', uuTien: 'BINH_THUONG',
      nguoiThucHien: { id: ME, hoTen: 'Tôi giả lập' },
      nguoiGiao: { id: OTHER, hoTen: 'Người giao' },
      hanHieuLuc: '2026-06-20', hanChiNgay: true, quaHan: false,
      duAnId: PROJECT, donViId: null, nhan: [],
      buocChuyen: { buoc: [], chan: [] },
      phanTram: 10, viecCon: { xong: 0, tong: 0 }, danhMuc: { xong: 0, tong: 0 },
    };
    mockServer({
      '/api/cong-viec/bang': { cat: false, thongBao: null, tong: 1, gioiHan: 300, anTheoCot: {}, cot: [{ trangThai: 'DANG_LAM', the: [the], an: 0 }], hang: null },
    });
    setToken('t');
    const { unmount } = render(<WorkBoardPage narrow />);
    expect(await screen.findByText(/Đổ bê tông/)).toBeInTheDocument();
    expect(document.querySelector('.ui-bang-cot')).toBeNull();
    expect(document.querySelector('.ui-kanban-doc')).toBeTruthy();
    expect(document.querySelector('.ui-ds-the')).toBeTruthy();
    expect(screen.getAllByText('Tôi giả lập').length).toBeGreaterThan(0);
    unmount();
    render(<WorkBoardPage narrow={false} />);
    expect(await screen.findByText(/Đổ bê tông/)).toBeInTheDocument();
    expect(document.querySelector('.ui-kanban')).toBeTruthy();
    expect(document.querySelector('.ui-bang-cot')).toBeNull();
  });

  it('mã nguồn các trang việc không có bảng trần, nút trần, hay min-width quá 390px', () => {
    const files = ['WorkInboxPage.tsx', 'WorkAssignPage.tsx', 'WorkDetailPage.tsx', 'WorkBoardPage.tsx', 'WorkKanban.tsx', 'WorkRecurringPage.tsx', 'WorkConfigPage.tsx'];
    for (const file of files) {
      const source = readFileSync(join(process.cwd(), 'app/web/src/pages', file), 'utf8');
      expect(source, file).not.toMatch(/<table[\s>]/);
      expect(source, file).not.toMatch(/<button[\s>]/);
      for (const match of source.matchAll(/min-width:\s*(\d+)px/g)) expect(Number(match[1]), file).toBeLessThanOrEqual(390);
    }
    const css = readFileSync(join(process.cwd(), 'app/web/src/components/ui/ui.css'), 'utf8');
    expect(css).toContain('.ui-the-viec .ui-thanh .ui-nut');
    expect(css).toContain('minmax(220px, 1fr)');
  });
});
