// M19-11 (docs/52 mục 6.6; kiểm thử M19 số 16 phần giao diện, số 17): màn hình năng lực và đào tạo — khung năng lực, yêu cầu chức danh,
// khoảng thiếu, khóa, kế hoạch năm (kế hoạch – thực hiện theo quý), buổi đào tạo; một buổi: điểm danh bấm một chạm trên điện thoại, ghi và
// xác nhận kết quả. Quy tắc năng lực, sinh chứng chỉ, quyền ở máy chủ đã kiểm ở M19-7, M19-7b, M19-7c; bài này kiểm giao diện.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  attendancePayload, canEditSession, competencyBody, competencyDraft, courseBody, courseDraft, doneText, gapNeedText, planBody, planDraft, requirementBody, requirementText, resizeLevels, resultPayload,
  sessionBody, sessionDraft, sumMoneyText, trainingRights, visibleTrainingTabs, vnClock, vnInstant, type Learner, type SessionDetail,
} from '../../app/web/src/hr/training';
import { visibleMenu } from '../../app/web/src/layout/menu';
import { TrainingPage } from '../../app/web/src/pages/TrainingPage';
import { TrainingSessionPage } from '../../app/web/src/pages/TrainingSessionPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const SID = '66666666-6666-4666-8666-666666666661';
const PRJ = '77777777-7777-4777-8777-777777777771';
const C1 = '88888888-8888-4888-8888-888888888881';
const K1 = '99999999-9999-4999-8999-999999999991';

function viewer(quyen: string[], duAnId: string | null = null) {
  return { id: 'u-dao-tao', hoTen: 'Người đào tạo giả lập', vaiTro: [{ vaiTro: 'PHONG_NHAN_SU', duAnId, quyen }] };
}

function learner(over: Partial<Learner> & { id: string; hoTen: string }): Learner {
  return { nhanVienId: `nv-${over.id}`, congNhanId: null, ma: `GL-NV-${over.id}`, coMat: false, ketQua: 'CHUA_CO', diem: null, chungChiId: null, nguoiXacNhanId: null, xacNhanLuc: null, ...over };
}

function session(over: Partial<SessionDetail> = {}): SessionDetail {
  return {
    id: SID, khoa: { id: K1, ma: 'GL-KHOA-AT', ten: 'Khóa an toàn giả lập' }, keHoachId: null, tu: '2026-06-10T01:00:00.000Z', den: '2026-06-10T04:30:00.000Z', ngay: '2026-06-10',
    diaDiem: 'Phòng họp giả lập', duAnId: PRJ, giangVienNhanVienId: null, giangVien: 'Giảng viên giả lập', donViToChucId: null, chiPhiThucTe: '1500000', ghiChu: null,
    nguoiHoc: [
      learner({ id: 'a', hoTen: 'Học viên A giả lập' }),
      learner({ id: 'b', hoTen: 'Học viên B giả lập', coMat: true }),
      learner({ id: 'c', hoTen: 'Học viên C giả lập', coMat: true, ketQua: 'DAT', xacNhanLuc: '2026-06-10T05:00:00.000Z', chungChiId: 'cc-1' }),
      learner({ id: 'd', hoTen: 'Công nhân D giả lập', nhanVienId: null, congNhanId: 'cn-d', ma: 'GL-CN-D' }),
    ],
    tep: [],
    ...over,
  };
}

afterEach(() => {
  setToken(null);
  window.location.hash = '';
  vi.unstubAllGlobals();
});

describe('M19-11 đường dẫn, menu, quyền, hàm thuần', () => {
  it('đường dẫn năng lực và đào tạo (sáu thẻ), một buổi; chi tiết nhân viên vẫn đúng', () => {
    expect(parseRoute('#/nhan-su/nang-luc')).toEqual({ page: 'nang-luc-dao-tao', tab: 'khung' });
    expect(parseRoute('#/nhan-su/nang-luc/ke-hoach')).toEqual({ page: 'nang-luc-dao-tao', tab: 'ke-hoach' });
    expect(parseRoute('#/nhan-su/nang-luc/la')).toEqual({ page: 'nang-luc-dao-tao', tab: 'khung' });
    expect(parseRoute('#/nhan-su/dao-tao')).toEqual({ page: 'nang-luc-dao-tao', tab: 'buoi' });
    expect(parseRoute(`#/nhan-su/dao-tao/${SID}`)).toEqual({ page: 'buoi-dao-tao', id: SID });
    expect(parseRoute('#/nhan-su/abc/nang-luc')).toMatchObject({ page: 'nhan-vien', id: 'abc', tab: 'nang-luc' });
  });

  it('mục menu với người đào tạo (cả chỉ huy trưởng theo dự án), người cấu hình, người xem hồ sơ; không với tài khoản khác hay tài khoản ngoài', () => {
    const ids = (u: ReturnType<typeof viewer> & { taiKhoanNgoai?: boolean }) => visibleMenu(u).flatMap((g) => g.items.map((i) => i.id));
    expect(ids(viewer(['DU_AN_XEM']))).not.toContain('nang-luc-dao-tao');
    for (const p of ['DAO_TAO_SUA', 'NHAN_SU_CAU_HINH', 'NHAN_SU_HO_SO_XEM', 'NANG_LUC_DANH_GIA']) expect(ids(viewer([p]))).toContain('nang-luc-dao-tao');
    expect(ids(viewer(['DAO_TAO_SUA'], PRJ))).toContain('nang-luc-dao-tao');
    expect(trainingRights({ ...viewer(['DAO_TAO_SUA']), taiKhoanNgoai: true }).vao).toBe(false);
  });

  it('thẻ theo quyền: chỉ huy trưởng không thấy khoảng thiếu, kế hoạch năm; sửa buổi chỉ ở dự án mình', () => {
    const cht = trainingRights(viewer(['DAO_TAO_SUA'], PRJ));
    expect(cht).toMatchObject({ daoTao: false, lapBuoi: true, xemKeHoach: false, xemKhoangThieu: false, cauHinh: false });
    expect(visibleTrainingTabs(cht)).toEqual(['khung', 'yeu-cau', 'khoa', 'buoi']);
    expect(visibleTrainingTabs(trainingRights(viewer(['NHAN_SU_HO_SO_XEM'])))).toEqual(['khung', 'yeu-cau', 'khoang-thieu', 'khoa', 'ke-hoach', 'buoi']);
    expect(canEditSession(viewer(['DAO_TAO_SUA'], PRJ), { duAnId: PRJ })).toBe(true);
    expect(canEditSession(viewer(['DAO_TAO_SUA'], PRJ), { duAnId: null })).toBe(false);
    expect(canEditSession(viewer(['DAO_TAO_SUA'], PRJ), { duAnId: 'khac' })).toBe(false);
    expect(canEditSession(viewer(['DAO_TAO_SUA']), { duAnId: null })).toBe(true);
  });

  it('chữ yêu cầu, thân gửi yêu cầu chỉ có trường của đúng loại; dòng thiếu năng lực ghép tên', () => {
    const comps = [{ id: C1, ma: 'GL-NL-1', ten: 'Đọc bản vẽ', nhom: 'CHUYEN_MON' as const, soCap: 4, moTaCap: [], dangDung: true }];
    const base = { nangLucId: null, capToiThieu: null, loaiChungChi: null, hangToiThieu: null, soThangToiThieu: null, loaiCongTrinh: null, capCongTrinh: null, soCongTrinhToiThieu: null, ghiChu: null };
    expect(requirementText({ ...base, loai: 'NANG_LUC', nangLucId: C1, capToiThieu: 3 }, comps)).toBe('Đọc bản vẽ từ cấp 3');
    expect(requirementText({ ...base, loai: 'CHUNG_CHI', loaiChungChi: 'HANH_NGHE', hangToiThieu: 'II' }, [], [{ ma: 'HANH_NGHE', ten: 'Chứng chỉ hành nghề' }])).toBe('Chứng chỉ hành nghề hạng II trở lên còn hạn');
    expect(requirementText({ ...base, loai: 'KINH_NGHIEM', soThangToiThieu: 36 })).toBe('Kinh nghiệm từ 36 tháng');
    expect(requirementText({ ...base, loai: 'CONG_TRINH', soCongTrinhToiThieu: 2, capCongTrinh: 'II' })).toBe('2 công trình Cấp II trở lên (đã xác nhận)');
    const body = requirementBody([{ ...base, loai: 'NANG_LUC', nangLucId: C1, capToiThieu: 2, soThangToiThieu: 99, ghiChu: '  ' }]);
    expect(body.yeuCau[0]).toMatchObject({ loai: 'NANG_LUC', nangLucId: C1, capToiThieu: 2, soThangToiThieu: null, loaiChungChi: null, ghiChu: null });
    expect(gapNeedText({ loai: 'NANG_LUC', canCo: 'cấp 3', nangLucId: C1 }, comps)).toBe('Đọc bản vẽ cấp 3');
    expect(gapNeedText({ loai: 'KINH_NGHIEM', canCo: '36 tháng', nangLucId: null }, comps)).toBe('36 tháng');
  });

  it('khung năng lực: đổi số cấp giữ mô tả đã viết; mã in hoa; năng lực cũ gửi trạng thái, không gửi mã', () => {
    const d = { ...competencyDraft(null), ma: 'gl_nl', ten: ' Đọc bản vẽ ', moTaCap: ['a', 'b', 'c', 'd'] };
    expect(resizeLevels(d, 2).moTaCap).toEqual(['a', 'b']);
    expect(resizeLevels(resizeLevels(d, 2), 5).moTaCap).toEqual(['a', 'b', '', '', '']);
    expect(resizeLevels(d, 99).soCap).toBe(10);
    expect(competencyBody(d, true)).toEqual({ ma: 'GL_NL', ten: 'Đọc bản vẽ', nhom: 'CHUYEN_MON', soCap: 4, moTaCap: ['a', 'b', 'c', 'd'] });
    expect(competencyBody(d, false)).not.toHaveProperty('ma');
    expect(competencyBody(d, false)).toHaveProperty('dangDung', true);
  });

  it('khóa: không cấp chứng chỉ thì bỏ số tháng, loại máy; số không hợp lệ báo lỗi; kế hoạch: kinh phí là chuỗi số nguyên đồng', () => {
    const c = { ...courseDraft(null), ma: 'gl-k1', ten: 'Khóa giả lập', soThangHieuLuc: '24', loaiMay: 'Máy đào', thoiLuongGio: '8' };
    expect(courseBody(c, true)).toMatchObject({ ma: 'GL-K1', loaiChungChi: null, soThangHieuLuc: null, loaiMay: null, thoiLuongGio: 8 });
    expect(courseBody({ ...c, loaiChungChi: 'VAN_HANH_MAY' }, true)).toMatchObject({ loaiChungChi: 'VAN_HANH_MAY', soThangHieuLuc: 24, loaiMay: 'Máy đào' });
    expect(() => courseBody({ ...c, thoiLuongGio: '7,5' }, true)).toThrow(/Thời lượng phải là số nguyên/);
    const p = { ...planDraft(null), khoaId: K1, soNguoiDuKien: '20', kinhPhiDuKien: '12.500.000', quyDuKien: 3 };
    expect(planBody(p, 2036)).toEqual({ nam: 2036, khoaId: K1, chucDanhId: null, donViId: null, nhanVienIds: [], soNguoiDuKien: 20, quyDuKien: 3, kinhPhiDuKien: '12500000', trangThai: 'DU_KIEN', ghiChu: null });
    expect(sumMoneyText(['9007199254740993', '1', ''])).toBe('9007199254740994');
    expect(doneText(12, 20)).toBe('12/20 người');
    expect(doneText(3, 0)).toBe('3 người');
  });

  it('buổi: giờ Việt Nam gửi có +07:00; kết thúc phải sau bắt đầu; hiện lại đúng giờ', () => {
    expect(vnInstant('2036-06-10', '08:00')).toBe('2036-06-10T08:00:00+07:00');
    expect(vnClock('2026-06-10T01:00:00.000Z')).toBe('08:00');
    const d = { ...sessionDraft(null, '2036-06-10'), khoaId: K1, chiPhiThucTe: '1.500.000' };
    expect(sessionBody(d)).toMatchObject({ tu: '2036-06-10T08:00:00+07:00', den: '2036-06-10T11:30:00+07:00', chiPhiThucTe: '1500000', duAnId: null, keHoachId: null });
    expect(() => sessionBody({ ...d, denGio: '07:00' })).toThrow(/Giờ kết thúc phải sau giờ bắt đầu/);
    expect(sessionDraft(session(), '2036-01-01')).toMatchObject({ ngay: '2026-06-10', tuGio: '08:00', denGio: '11:30' });
  });

  it('điểm danh chỉ gửi dòng đổi, bỏ người đã xác nhận đạt; kết quả: đạt mà vắng bị chặn, điểm 0–100, dòng chưa đổi không gửi', () => {
    const s = session();
    expect(attendancePayload(s.nguoiHoc, { a: true, b: true, c: false })).toEqual([{ nguoiHocId: 'a', coMat: true, ketQua: 'CHUA_CO', diem: null }]);
    const r = resultPayload(s.nguoiHoc, { a: { ketQua: 'DAT', diem: '' }, b: { ketQua: 'DAT', diem: '101' }, c: { ketQua: 'KHONG_DAT', diem: '' }, d: { ketQua: 'CHUA_CO', diem: '' } });
    expect(r.problems).toEqual(['Học viên A giả lập: vắng mặt thì không ghi đạt được.', 'Học viên B giả lập: điểm là số nguyên từ 0 đến 100.']);
    expect(r.rows.map((x) => x.nguoiHocId)).toEqual(['a', 'b']);
    const ok = resultPayload(s.nguoiHoc, { b: { ketQua: 'DAT', diem: '85' } });
    expect(ok).toEqual({ rows: [{ nguoiHocId: 'b', coMat: true, ketQua: 'DAT', diem: 85 }], problems: [] });
  });
});

describe('M19-11 màn hình', () => {
  it('khung năng lực: người cấu hình thêm năng lực, gửi mã in hoa và mô tả từng cấp', async () => {
    const { calls } = mockServer({
      '/api/toi': viewer(['NHAN_SU_CAU_HINH']),
      '/api/nang-luc': [{ id: C1, ma: 'GL-NL-1', ten: 'Đọc bản vẽ giả lập', nhom: 'CHUYEN_MON', soCap: 2, moTaCap: ['Đọc được', 'Hướng dẫn được'], dangDung: true }],
      'POST /api/nang-luc': { id: 'moi' },
    });
    render(<TrainingPage tab="khung" />);
    expect(await screen.findByText('Đọc bản vẽ giả lập')).toBeTruthy();
    expect(screen.getByText('Cấp 2: Hướng dẫn được')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Thêm năng lực' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Mã/), { target: { value: 'gl-nl-2' } });
    fireEvent.change(within(dialog).getByLabelText('Tên năng lực'), { target: { value: 'Lập biện pháp giả lập' } });
    fireEvent.change(within(dialog).getByLabelText('Số cấp'), { target: { value: '2' } });
    fireEvent.change(within(dialog).getByLabelText('Mô tả cấp 1'), { target: { value: 'Biết' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/nang-luc')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.body))).toEqual({ ma: 'GL-NL-2', ten: 'Lập biện pháp giả lập', nhom: 'CHUYEN_MON', soCap: 2, moTaCap: ['Biết', ''] });
  });

  it('khung năng lực: người không cấu hình không có nút thêm, sửa', async () => {
    mockServer({ '/api/toi': viewer(['NHAN_SU_HO_SO_XEM']), '/api/nang-luc': [{ id: C1, ma: 'GL-NL-1', ten: 'Đọc bản vẽ giả lập', nhom: 'CHUYEN_MON', soCap: 4, moTaCap: [], dangDung: true }] });
    render(<TrainingPage tab="khung" />);
    expect(await screen.findByText('Đọc bản vẽ giả lập')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Thêm năng lực' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sửa' })).toBeNull();
  });

  it('yêu cầu chức danh: chọn chức danh hiện yêu cầu thành chữ; sửa rồi lưu thay cả danh sách', async () => {
    const TID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
    const { calls } = mockServer({
      '/api/toi': viewer(['NHAN_SU_CAU_HINH']),
      '/api/chuc-danh': [{ id: TID, ma: 'KS', ten: 'Kỹ sư hiện trường giả lập', nhom: 'KY_THUAT', nghe: null, dangDung: true }],
      '/api/nang-luc': [{ id: C1, ma: 'GL-NL-1', ten: 'Đọc bản vẽ giả lập', nhom: 'CHUYEN_MON', soCap: 4, moTaCap: [], dangDung: true }],
      '/api/cau-hinh/nhan-su': { loaiChungChi: [], loaiKhoaDaoTao: [] },
      [`/api/chuc-danh/${TID}/yeu-cau`]: { chucDanh: { id: TID, ma: 'KS', ten: 'Kỹ sư hiện trường giả lập' }, ghiChu: 'Yêu cầu nội bộ của 368.', yeuCau: [{ id: 'r1', loai: 'KINH_NGHIEM', nangLucId: null, capToiThieu: null, loaiChungChi: null, hangToiThieu: null, soThangToiThieu: 24, loaiCongTrinh: null, capCongTrinh: null, soCongTrinhToiThieu: null, ghiChu: null }] },
      [`PUT /api/chuc-danh/${TID}/yeu-cau`]: { ok: true },
    });
    render(<TrainingPage tab="yeu-cau" />);
    const select = await screen.findByLabelText('Chức danh');
    await waitFor(() => expect(within(select).getByText('Kỹ sư hiện trường giả lập')).toBeTruthy());
    fireEvent.change(select, { target: { value: TID } });
    expect(await screen.findByText('Kinh nghiệm từ 24 tháng')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sửa yêu cầu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Thêm yêu cầu' }));
    const second = screen.getByRole('group', { name: 'Yêu cầu 2' });
    fireEvent.change(within(second).getByLabelText('Năng lực'), { target: { value: C1 } });
    fireEvent.change(within(second).getByLabelText('Cấp tối thiểu'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu yêu cầu' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const sent = JSON.parse(String(calls.find((c) => c.method === 'PUT')!.body));
    expect(sent.yeuCau).toHaveLength(2);
    expect(sent.yeuCau[1]).toMatchObject({ loai: 'NANG_LUC', nangLucId: C1, capToiThieu: 3 });
  });

  it('khoảng thiếu: số người đủ – thiếu, dòng theo yêu cầu có tên năng lực, mô tả thiếu từng người', async () => {
    mockServer({
      '/api/toi': viewer(['NHAN_SU_HO_SO_XEM']),
      '/api/don-vi': [], '/api/chuc-danh': [],
      '/api/nang-luc': [{ id: C1, ma: 'GL-NL-1', ten: 'Đọc bản vẽ giả lập', nhom: 'CHUYEN_MON', soCap: 4, moTaCap: [], dangDung: true }],
      '/api/nang-luc/khoang-thieu': {
        ngay: '2036-06-01', soNguoi: 5, soNguoiDu: 3,
        theoYeuCau: [{ yeuCauId: 'r1', loai: 'NANG_LUC', canCo: 'cấp 3', nangLucId: C1, soNguoiThieu: 2 }],
        nguoi: [{ nhanVienId: 'nv-1', ma: 'GL-NV-1', hoTen: 'Nhân viên thiếu giả lập', donViId: null, chucDanhId: null, thieu: [{ yeuCauId: 'r1', loai: 'NANG_LUC', canCo: 'cấp 3', hienCo: 'cấp 1', moTa: 'Năng lực "Đọc bản vẽ giả lập": cần cấp 3, hiện cấp 1.', nangLucId: C1 }] }],
      },
    });
    render(<TrainingPage tab="khoang-thieu" />);
    expect(await screen.findByText('Nhân viên thiếu giả lập', { exact: false })).toBeTruthy();
    expect(screen.getByText('Năng lực "Đọc bản vẽ giả lập": cần cấp 3, hiện cấp 1.')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Đọc bản vẽ giả lập cấp 3')).toBeTruthy());
    expect(screen.getByText('Còn thiếu')).toBeTruthy();
  });

  it('kế hoạch năm: bảng kế hoạch – thực hiện theo quý, dòng chưa có buổi mới có nút xóa', async () => {
    const line = { id: 'l1', nam: 2036, khoa: { id: K1, ma: 'GL-KHOA-AT', ten: 'Khóa an toàn giả lập' }, chucDanhId: null, donViId: null, nhanVienIds: [], soNguoiDuKien: 20, quyDuKien: 2, kinhPhiDuKien: '10000000', trangThai: 'DA_DUYET', ghiChu: null };
    mockServer({
      '/api/toi': viewer(['DAO_TAO_SUA']),
      '/api/dao-tao/khoa': [], '/api/chuc-danh': [], '/api/don-vi': [],
      '/api/dao-tao/ke-hoach/thuc-hien': {
        nam: 2036,
        theoQuy: [1, 2, 3, 4].map((quy) => ({ quy, soNguoiDuKien: quy === 2 ? 20 : 0, soNguoiDaHoc: quy === 2 ? 12 : 0, kinhPhiDuKien: quy === 2 ? '10000000' : '0', kinhPhiThucTe: quy === 2 ? '7500000' : '0' })),
        ngoaiKeHoach: { soBuoi: 0, soNguoiDaHoc: 0, kinhPhiThucTe: '0' },
        theoDong: [{ ...line, soBuoi: 2, soNguoiDaHoc: 12, kinhPhiThucTe: '7500000' }, { ...line, id: 'l2', quyDuKien: 4, soBuoi: 0, soNguoiDaHoc: 0, kinhPhiThucTe: '0', trangThai: 'DU_KIEN' }],
      },
    });
    render(<TrainingPage tab="ke-hoach" />);
    expect((await screen.findAllByText('12/20 người')).length).toBeGreaterThan(0);
    expect(screen.getByText('Quý 2')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Xóa' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Sửa' })).toHaveLength(2);
  });

  it('buổi đào tạo: chỉ huy trưởng lập buổi phải chọn dự án của mình; lập xong mở buổi', async () => {
    const { calls } = mockServer({
      '/api/toi': viewer(['DAO_TAO_SUA'], PRJ),
      '/api/dao-tao/buoi': [],
      '/api/dao-tao/khoa': [{ id: K1, ma: 'GL-KHOA-AT', ten: 'Khóa an toàn giả lập', loai: 'NOI_BO', loaiChungChi: null, loaiMay: null, soThangHieuLuc: null, thoiLuongGio: 4, dangDung: true, nangLuc: [] }],
      '/api/du-an': [{ id: PRJ, code: 'GL-DA-1', name: 'Dự án giả lập' }, { id: 'khac', code: 'GL-DA-2', name: 'Dự án khác' }],
      'POST /api/dao-tao/buoi': { id: SID },
    });
    render(<TrainingPage tab="buoi" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lập buổi đào tạo' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByText('GL-KHOA-AT — Khóa an toàn giả lập')).toBeTruthy());
    fireEvent.change(within(dialog).getByLabelText('Khóa'), { target: { value: K1 } });
    const create = within(dialog).getByRole('button', { name: 'Lập buổi' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    const project = within(dialog).getByLabelText('Dự án (đào tạo tại công trường)');
    expect(within(project).queryByText(/GL-DA-2/)).toBeNull();
    fireEvent.change(project, { target: { value: PRJ } });
    expect(create.disabled).toBe(false);
    fireEvent.click(create);
    await waitFor(() => expect(window.location.hash).toBe(`#/nhan-su/dao-tao/${SID}`));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.body))).toMatchObject({ khoaId: K1, duAnId: PRJ, tu: expect.stringMatching(/\+07:00$/) });
  });

  it('một buổi: điểm danh bấm một chạm, chỉ gửi dòng đổi; người đã xác nhận đạt bị khóa; công nhân không hồ sơ vẫn có trong danh sách', async () => {
    const { calls } = mockServer({
      '/api/toi': viewer(['DAO_TAO_SUA'], PRJ),
      [`/api/dao-tao/buoi/${SID}`]: session(),
      [`POST /api/dao-tao/buoi/${SID}/ket-qua`]: { soDong: 1, soChungChiSinhRa: 0, soDanhGiaSinhRa: 0, ngayBuoi: '2026-06-10', hanChungChi: null, ghiChu: [] },
    });
    render(<TrainingSessionPage id={SID} />);
    expect(await screen.findByText('Người học (2/4 có mặt)')).toBeTruthy();
    expect(screen.getByText('Công nhân D giả lập')).toBeTruthy();
    const locked = within(screen.getByRole('group', { name: 'Học viên C giả lập' })).getByRole('button', { name: 'Có mặt' }) as HTMLButtonElement;
    expect(locked.disabled).toBe(true);
    // /toi và buổi tải song song: chờ nút bấm được (quyền sửa đã biết) rồi mới bấm, tránh bấm vào nút còn khóa.
    const tapA = await waitFor(() => {
      const button = within(screen.getByRole('group', { name: 'Học viên A giả lập' })).getByRole('button', { name: 'Vắng' }) as HTMLButtonElement;
      expect(button.disabled).toBe(false);
      return button;
    });
    expect(tapA.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(tapA);
    expect(await screen.findByText('Người học (3/4 có mặt)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu điểm danh (1)' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.body))).toEqual({ ketQua: [{ nguoiHocId: 'a', coMat: true, ketQua: 'CHUA_CO', diem: null }] });
  });

  it('một buổi: xác nhận kết quả qua hộp thoại, báo số chứng chỉ sinh ra; đạt mà vắng bị chặn trước khi gửi', async () => {
    const { calls } = mockServer({
      '/api/toi': viewer(['DAO_TAO_SUA']),
      [`/api/dao-tao/buoi/${SID}`]: session(),
      [`POST /api/dao-tao/buoi/${SID}/ket-qua`]: { soDong: 1, soChungChiSinhRa: 1, soDanhGiaSinhRa: 2, ngayBuoi: '2026-06-10', hanChungChi: '2028-06-10', ghiChu: [] },
    });
    render(<TrainingSessionPage id={SID} />);
    const groupB = await screen.findByRole('group', { name: 'Học viên B giả lập' });
    // /toi và buổi tải song song: ô nhập chỉ có khi đã biết quyền sửa.
    fireEvent.change(await within(groupB).findByLabelText('Kết quả'), { target: { value: 'DAT' } });
    fireEvent.change(within(groupB).getByLabelText('Điểm'), { target: { value: '90' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận kết quả (1)' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Học viên B giả lập: Đạt, 90 điểm/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));
    expect(await screen.findByText(/sinh 1 chứng chỉ \(hạn 10\/06\/2028\), 2 đánh giá năng lực/)).toBeTruthy();
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.body))).toEqual({ ketQua: [{ nguoiHocId: 'b', coMat: true, ketQua: 'DAT', diem: 90 }] });
  });

  it('một buổi: chọn kết quả ngay khi ô vừa hiện thì không bị xóa mất (GD-22f)', async () => {
    mockServer({ '/api/toi': viewer(['DAO_TAO_SUA']), [`/api/dao-tao/buoi/${SID}`]: session() });
    // Bấm đúng lúc trang vừa vẽ xong, trước các hiệu ứng chạy sau khi vẽ: trước đây phần dọn "chưa lưu" chạy trễ xóa mất lựa chọn đầu tiên.
    let picked = false;
    const observer = new MutationObserver(() => {
      const group = document.querySelector('[role="group"][aria-label="Học viên B giả lập"]');
      const select = group?.querySelector('select');
      if (!select || picked) return;
      picked = true;
      fireEvent.change(select, { target: { value: 'DAT' } });
    });
    observer.observe(document.body, { childList: true, subtree: true });
    try {
      render(<TrainingSessionPage id={SID} />);
      const group = await screen.findByRole('group', { name: 'Học viên B giả lập' });
      const select = await within(group).findByLabelText('Kết quả') as HTMLSelectElement;
      await waitFor(() => expect(picked).toBe(true));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(select.value).toBe('DAT');
      expect(screen.getByRole('button', { name: 'Xác nhận kết quả (1)' })).toBeTruthy();
    } finally {
      observer.disconnect();
    }
  });

  it('một buổi: người không có quyền đào tạo ở dự án của buổi chỉ xem, không có nút điểm danh, thêm người', async () => {
    mockServer({ '/api/toi': viewer(['NHAN_SU_HO_SO_XEM']), [`/api/dao-tao/buoi/${SID}`]: session() });
    render(<TrainingSessionPage id={SID} />);
    expect(await screen.findByText('Học viên A giả lập')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Lưu điểm danh/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Thêm người học' })).toBeNull();
    expect((within(screen.getByRole('group', { name: 'Học viên A giả lập' })).getByRole('button', { name: 'Vắng' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('một buổi trên điện thoại (390px): danh sách thẻ bấm một chạm, không bảng nhiều cột (kiểm thử M19 số 17)', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('900px'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    mockServer({ '/api/toi': viewer(['DAO_TAO_SUA']), [`/api/dao-tao/buoi/${SID}`]: session() });
    render(<TrainingSessionPage id={SID} />);
    expect(await screen.findByText(/bấm vào nút từng người để đổi Có mặt \/ Vắng/)).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Điểm danh người học' }).className).toContain('ui-cham-cong-ds');
    expect(document.querySelector('table')).toBeNull();
  });

  it('mã nguồn màn hình năng lực, đào tạo không viết <table>, <button> trần, không viết màu; trang một buổi không dùng bảng nhiều cột', () => {
    for (const file of ['TrainingPage.tsx', 'TrainingSessionPage.tsx']) {
      const src = readFileSync(join(__dirname, '../../app/web/src/pages', file), 'utf8');
      expect(src, file).not.toMatch(/<table|<button/);
      expect(src, file).not.toMatch(/#[0-9a-fA-F]{6}\b|style=\{\{/);
    }
    expect(readFileSync(join(__dirname, '../../app/web/src/pages/TrainingSessionPage.tsx'), 'utf8')).not.toMatch(/<DataTable|<Table/);
  });
});
