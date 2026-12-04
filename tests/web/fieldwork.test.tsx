// M10-2 (docs/46 mục M10): màn hình đề trình hồ sơ, hỏi đáp kỹ thuật, tồn tại hiện trường. Phần giao diện của các bài bắt buộc:
// quá hạn thì báo rõ (theo cờ máy chủ), trình lại giữ lịch sử các vòng, người mở không tự đóng (IAM-02). Giao diện không tự quyết
// quá hạn, quyền hay luồng; nút chỉ ẩn bớt theo quyền, máy chủ vẫn là nơi từ chối. Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  EMPTY_ANSWER_FORM, EMPTY_IMPACT_FORM, EMPTY_ISSUE_FORM, EMPTY_RESPOND_FORM, EMPTY_RFI_FORM, EMPTY_SUBMITTAL_FORM, impactText, isFieldworkTab, issueToForm, overdueText, requiredReason, toAnswerPayload, toImpactPayload, toIssuePayload,
  toRespondPayload, toRfiPayload, toRoundPayload, toSubmittalPayload, type Issue, type Rfi, type Submittal,
} from '../../app/web/src/fieldwork/model';
import { MENU, projectOfRoute, visibleMenu } from '../../app/web/src/layout/menu';
import { FieldworkProjectPage, IssuesTab, RfisTab, SubmittalsTab } from '../../app/web/src/pages/FieldworkPage';
import { RemindersPage } from '../../app/web/src/pages/RemindersPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (id: string, vaiTro: string, quyen: string[]) => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const ENGINEER = role('u-kt', 'KY_THUAT_HIEN_TRUONG', ['DE_TRINH_LAP', 'TON_TAI_MO', 'TON_TAI_SUA']);
const CHIEF = role('u-cht', 'CHI_HUY_TRUONG', ['DE_TRINH_LAP', 'DE_TRINH_TRA_LOI', 'TON_TAI_MO', 'TON_TAI_SUA', 'TON_TAI_DONG']);
const DIRECTOR = role('u-gd', 'GIAM_DOC_DU_AN', ['DE_TRINH_TRA_LOI', 'TON_TAI_MO', 'TON_TAI_DONG']);
const KEEPER = role('u-tk', 'THU_KHO', ['KHO_XEM']);
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const sent = (server: ReturnType<typeof mockServer>, method: string) => server.calls.filter((c) => c.method === method);
const WBS = [{ id: 'w1', code: 'T2', name: 'Trụ T2', children: [] }];
const BASE = { '/api/du-an/p1/hang-muc': WBS, '/api/tep': [] };

const due = { quaHan: false, soNgayQuaHan: 0 };
const SUBMITTAL: Submittal = {
  id: 'dt1', projectId: 'p1', so: 'DT-0001', loai: 'BIEN_PHAP_THI_CONG', tieuDe: 'Biện pháp thi công thân trụ T2 (giả lập)', nguoiNhan: 'Tư vấn giám sát giả lập', hangMucId: 'w1', trangThai: 'TRINH_LAI', soVong: 1, nguoiLapId: 'u-kt',
  lapLuc: '2026-11-20T02:00:00.000Z', hanTraLoi: '2026-11-25T00:00:00.000Z', ...due, nguoiLap: 'Kỹ thuật giả lập', lyDoHuy: null, duocTrinhLai: true,
  vong: [{ id: 'v1', vong: 1, noiDung: 'Vòng 1: biện pháp đổ bê tông', hanTraLoi: '2026-11-25T00:00:00.000Z', nguoiTrinhId: 'u-kt', nguoiTrinh: 'Kỹ thuật giả lập', trinhLuc: '2026-11-20T03:00:00.000Z', ketQua: 'TRINH_LAI', yKien: 'Bổ sung tính toán ván khuôn', nguoiTraLoi: 'Kỹ sư tư vấn giả lập', nguoiGhiNhan: 'Chỉ huy trưởng giả lập', traLoiLuc: '2026-11-24T03:00:00.000Z' }],
  lichSu: [{ thaoTac: 'LAP', luc: '2026-11-20T02:00:00.000Z', nguoi: 'Kỹ thuật giả lập', ghiChu: null }, { thaoTac: 'TRINH', luc: '2026-11-20T03:00:00.000Z', nguoi: 'Kỹ thuật giả lập', ghiChu: null }, { thaoTac: 'TRA_LOI', luc: '2026-11-24T03:00:00.000Z', nguoi: 'Chỉ huy trưởng giả lập', ghiChu: 'Bổ sung tính toán ván khuôn' }],
};
const ROUND2 = { id: 'v2', vong: 2, noiDung: 'Vòng 2: đã bổ sung tính toán', hanTraLoi: '2026-12-01T00:00:00.000Z', nguoiTrinhId: 'u-kt', nguoiTrinh: 'Kỹ thuật giả lập', trinhLuc: '2026-11-26T03:00:00.000Z', ketQua: null, yKien: null, nguoiTraLoi: null, nguoiGhiNhan: null, traLoiLuc: null };
const WAITING: Submittal = { ...SUBMITTAL, trangThai: 'CHO_TRA_LOI', soVong: 2, duocTrinhLai: false, hanTraLoi: ROUND2.hanTraLoi, quaHan: true, soNgayQuaHan: 3, vong: [...SUBMITTAL.vong, ROUND2] };
const header = (s: Submittal) => ({ ...s, vong: undefined, lichSu: undefined });
const RFI: Rfi = {
  id: 'h1', projectId: 'p1', so: 'HOI-0001', tieuDe: 'Chiều dài neo thép chờ (giả lập)', banVe: 'KC-T2-03 (giả lập)', viTri: 'Trụ T2', hangMucId: null, nguoiTraLoi: 'Tư vấn thiết kế giả lập', hanTraLoi: '2026-11-28T00:00:00.000Z', trangThai: 'CHO_TRA_LOI',
  anhHuongChiPhi: null, anhHuongTienDo: null, ghiChuAnhHuong: null, nguoiHoiId: 'u-kt', lapLuc: '2026-11-25T02:00:00.000Z', ...due, nguoiHoi: 'Kỹ thuật giả lập', nguoiDong: null, dongLuc: null, lyDoHuy: null,
  luot: [{ id: 'l1', loai: 'HOI', noiDung: 'Bản vẽ không ghi chiều dài neo thép chờ D25.', nguoiTraLoi: null, nguoiGhi: 'Kỹ thuật giả lập', luc: '2026-11-25T02:00:00.000Z' }],
  lichSu: [{ thaoTac: 'LAP', luc: '2026-11-25T02:00:00.000Z', nguoi: 'Kỹ thuật giả lập', ghiChu: null }],
};
const ANSWERED: Rfi = { ...RFI, trangThai: 'DA_TRA_LOI', anhHuongChiPhi: false, anhHuongTienDo: true, ghiChuAnhHuong: 'Chờ 2 ngày', luot: [...RFI.luot, { id: 'l2', loai: 'TRA_LOI', noiDung: 'Neo 40d theo ghi chú chung.', nguoiTraLoi: 'Kỹ sư thiết kế giả lập', nguoiGhi: 'Chỉ huy trưởng giả lập', luc: '2026-11-26T02:00:00.000Z' }] };
const ISSUE: Issue = {
  id: 't1', projectId: 'p1', so: 'TT-0001', loai: 'CHAT_LUONG', mucDo: 'NGHIEM_TRONG', tieuDe: 'Rỗ bề mặt bê tông thân trụ T2 (giả lập)', viTri: 'Trụ T2, mặt thượng lưu', hangMucId: 'w1', nguoiChiuTrachNhiem: 'Tổ bê tông giả lập', hanSua: '2026-11-24T00:00:00.000Z',
  trangThai: 'MO', soLanTraLai: 1, nguoiMoId: 'u-cht', moLuc: '2026-11-20T02:00:00.000Z', quaHan: true, soNgayQuaHan: 3, moTa: 'Rỗ tổ ong khoảng 0,5 m2', nguoiMo: 'Chỉ huy trưởng giả lập', ghiChuSua: null, nguoiSua: null, suaLuc: null,
  lyDoTraLai: 'Bề mặt còn lệch màu', ghiChuDong: null, nguoiDong: null, dongLuc: null, lyDoHuy: null, soAnh: 1, soAnhSauSua: 1, nguoiMoKhongTuDong: false,
  lichSu: [{ thaoTac: 'MO', luc: '2026-11-20T02:00:00.000Z', nguoi: 'Chỉ huy trưởng giả lập', ghiChu: null }, { thaoTac: 'TRA_LAI', luc: '2026-11-23T02:00:00.000Z', nguoi: 'Giám đốc dự án giả lập', ghiChu: 'Bề mặt còn lệch màu' }],
};
const FIXED: Issue = { ...ISSUE, trangThai: 'DA_SUA', quaHan: false, soNgayQuaHan: 0, ghiChuSua: 'Đã mài lại', nguoiSua: 'Kỹ thuật giả lập', suaLuc: '2026-11-26T02:00:00.000Z', soAnhSauSua: 2 };

beforeEach(() => {
  setToken('token-thu');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M10-2: hàm thuần, đường dẫn, menu', () => {
  it('đề trình: kiểm tra đủ loại, tiêu đề, người nhận; trình phải có nội dung và hạn; trả lời không "chấp thuận" phải có ý kiến, người trình tự ghi nhận phải ghi tên người trả lời', () => {
    expect(() => toSubmittalPayload(EMPTY_SUBMITTAL_FORM)).toThrow('Cần chọn loại đề trình.');
    expect(() => toSubmittalPayload({ ...EMPTY_SUBMITTAL_FORM, loai: 'VAT_LIEU', tieuDe: ' ' })).toThrow('Cần ghi tiêu đề đề trình.');
    expect(() => toSubmittalPayload({ ...EMPTY_SUBMITTAL_FORM, loai: 'VAT_LIEU', tieuDe: 'Thép' })).toThrow(/người nhận/);
    expect(toSubmittalPayload({ loai: 'VAT_LIEU', tieuDe: ' Thép D16 ', nguoiNhan: ' Tư vấn ', hangMucId: '' })).toEqual({ loai: 'VAT_LIEU', tieuDe: 'Thép D16', nguoiNhan: 'Tư vấn', hangMucId: null });
    expect(() => toRoundPayload({ noiDung: ' ', hanTraLoi: '2026-12-01' })).toThrow('Cần ghi nội dung trình.');
    expect(() => toRoundPayload({ noiDung: 'Trình', hanTraLoi: '' })).toThrow('Cần chọn hạn trả lời.');
    expect(toRoundPayload({ noiDung: ' Trình ', hanTraLoi: '2026-12-01' })).toEqual({ noiDung: 'Trình', hanTraLoi: '2026-12-01' });
    expect(() => toRespondPayload(EMPTY_RESPOND_FORM, false)).toThrow('Cần chọn kết quả trả lời.');
    expect(() => toRespondPayload({ ...EMPTY_RESPOND_FORM, ketQua: 'TRINH_LAI' }, false)).toThrow(/cần ghi ý kiến/);
    expect(() => toRespondPayload({ ...EMPTY_RESPOND_FORM, ketQua: 'CHAP_THUAN' }, true)).toThrow(/Bạn là người trình/);
    expect(toRespondPayload({ ...EMPTY_RESPOND_FORM, ketQua: 'CHAP_THUAN' }, false)).toEqual({ ketQua: 'CHAP_THUAN', yKien: null, nguoiTraLoi: null });
    expect(toRespondPayload({ ketQua: 'KHONG_CHAP_THUAN', yKien: ' Thiếu chứng chỉ ', nguoiTraLoi: ' Ban QLDA ' }, true)).toEqual({ ketQua: 'KHONG_CHAP_THUAN', yKien: 'Thiếu chứng chỉ', nguoiTraLoi: 'Ban QLDA' });
  });

  it('hỏi đáp: ảnh hưởng chi phí, tiến độ để trống thì KHÔNG gửi (giữ đánh giá đang có); "không" vẫn gửi false', () => {
    expect(() => toRfiPayload(EMPTY_RFI_FORM)).toThrow('Cần ghi tiêu đề câu hỏi.');
    expect(() => toRfiPayload({ ...EMPTY_RFI_FORM, tieuDe: 'a', cauHoi: 'b', nguoiTraLoi: 'c' })).toThrow('Cần chọn hạn trả lời.');
    expect(toRfiPayload({ tieuDe: ' Neo thép ', cauHoi: ' Hỏi ', banVe: ' ', viTri: ' Trụ T2 ', hangMucId: 'w1', nguoiTraLoi: ' Tư vấn ', hanTraLoi: '2026-12-01' })).toEqual({ tieuDe: 'Neo thép', cauHoi: 'Hỏi', banVe: null, viTri: 'Trụ T2', hangMucId: 'w1', nguoiTraLoi: 'Tư vấn', hanTraLoi: '2026-12-01' });
    expect(toImpactPayload(EMPTY_IMPACT_FORM)).toEqual({});
    expect(toImpactPayload({ anhHuongChiPhi: 'KHONG', anhHuongTienDo: 'CO', ghiChuAnhHuong: ' Chờ 2 ngày ' })).toEqual({ anhHuongChiPhi: false, anhHuongTienDo: true, ghiChuAnhHuong: 'Chờ 2 ngày' });
    expect(() => toAnswerPayload(EMPTY_ANSWER_FORM, false)).toThrow('Cần ghi nội dung trả lời.');
    expect(() => toAnswerPayload({ ...EMPTY_ANSWER_FORM, noiDung: 'Neo 40d' }, true)).toThrow(/Bạn là người hỏi/);
    expect(toAnswerPayload({ ...EMPTY_ANSWER_FORM, noiDung: ' Neo 40d ', anhHuongChiPhi: 'KHONG' }, false)).toEqual({ noiDung: 'Neo 40d', nguoiTraLoi: null, anhHuongChiPhi: false });
    expect([impactText(null), impactText(true), impactText(false)]).toEqual(['chưa đánh giá', 'có', 'không']);
  });

  it('tồn tại: phải đủ loại, mức độ, tiêu đề, vị trí, người chịu trách nhiệm, hạn sửa; lý do hủy, trả lại bắt buộc; chữ quá hạn theo số ngày máy chủ trả', () => {
    expect(() => toIssuePayload(EMPTY_ISSUE_FORM)).toThrow('Cần chọn loại tồn tại.');
    const form = issueToForm(ISSUE);
    expect(form).toEqual({ loai: 'CHAT_LUONG', mucDo: 'NGHIEM_TRONG', tieuDe: ISSUE.tieuDe, moTa: 'Rỗ tổ ong khoảng 0,5 m2', viTri: 'Trụ T2, mặt thượng lưu', hangMucId: 'w1', nguoiChiuTrachNhiem: 'Tổ bê tông giả lập', hanSua: '2026-11-24' });
    expect(toIssuePayload(form)).toEqual({ ...form, moTa: 'Rỗ tổ ong khoảng 0,5 m2' });
    expect(() => toIssuePayload({ ...form, hanSua: '' })).toThrow('Cần chọn hạn sửa.');
    expect(() => toIssuePayload({ ...form, nguoiChiuTrachNhiem: ' ' })).toThrow(/chịu trách nhiệm/);
    expect(toIssuePayload({ ...form, moTa: ' ', hangMucId: '' })).toMatchObject({ moTa: null, hangMucId: null });
    expect(() => requiredReason(' ', 'lý do trả lại')).toThrow('Cần ghi lý do trả lại.');
    expect(requiredReason(' Chưa đạt ')).toEqual({ lyDo: 'Chưa đạt' });
    expect(overdueText({ quaHan: true, soNgayQuaHan: 3 })).toBe('quá hạn 3 ngày');
    expect(overdueText({ quaHan: false, soNgayQuaHan: 0 })).toBeNull();
  });

  it('đường dẫn và menu: du-an/<mã>/hien-truong/<thẻ>/<phiếu>; mục "Đề trình, tồn tại" hiện với mọi người xem được dự án', () => {
    expect(parseRoute('#/du-an/p1/hien-truong')).toEqual({ page: 'hien-truong-du-an', id: 'p1', tab: 'de-trinh', itemId: null });
    expect(parseRoute('#/du-an/p1/hien-truong/ton-tai/t1')).toEqual({ page: 'hien-truong-du-an', id: 'p1', tab: 'ton-tai', itemId: 't1' });
    expect(parseRoute('#/du-an/p1/hien-truong/khong-co')).toMatchObject({ tab: 'de-trinh' });
    expect(isFieldworkTab('hoi-dap')).toBe(true);
    expect(projectOfRoute(parseRoute('#/du-an/p1/hien-truong/hoi-dap'))).toBe('p1');
    const item = MENU.flatMap((g) => g.items).find((i) => i.id === 'hien-truong')!;
    expect(item.path('p1')).toBe('du-an/p1/hien-truong');
    expect(item.soon).toBeUndefined();
    expect(visibleMenu(KEEPER).flatMap((g) => g.items).some((i) => i.id === 'hien-truong')).toBe(true);
  });
});

describe('M10-2: đề trình hồ sơ', () => {
  it('danh sách báo quá hạn theo cờ máy chủ; kỹ thuật lập nháp đề trình; người chỉ xem không có form lập', async () => {
    const rows = [header(WAITING), { ...header(SUBMITTAL), id: 'dt2', so: 'DT-0002', trangThai: 'CHAP_THUAN', duocTrinhLai: false }];
    const server = mockServer({ ...BASE, '/api/toi': ENGINEER, '/api/du-an/p1/de-trinh': rows, 'POST /api/du-an/p1/de-trinh': () => ({ status: 201, body: { id: 'dt9' } }) });
    const { unmount } = render(<SubmittalsTab projectId="p1" itemId={null} />);
    const table = await screen.findByRole('table', { name: 'Đề trình hồ sơ của công trình' });
    expect(within(table).getByRole('link', { name: 'DT-0001' })).toHaveAttribute('href', '#/du-an/p1/hien-truong/de-trinh/dt1');
    expect(within(table).getByText('quá hạn 3 ngày')).toBeInTheDocument();
    expect(within(table).getByText('Chấp thuận')).toBeInTheDocument();
    expect(screen.getByText('Chờ trả lời quá hạn').closest('div')?.parentElement).toHaveTextContent('1');
    fireEvent.click(screen.getByText('Lập đề trình'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp đề trình' }));
    expect(await screen.findByText('Cần chọn loại đề trình.')).toBeInTheDocument();
    expect(sent(server, 'POST')).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Loại đề trình'), { target: { value: 'VAT_LIEU' } });
    fireEvent.change(screen.getByLabelText('Tiêu đề đề trình'), { target: { value: 'Thép D16 lô 05 (giả lập)' } });
    fireEvent.change(screen.getByLabelText('Người nhận'), { target: { value: 'Tư vấn giám sát giả lập' } });
    await waitFor(() => expect(within(screen.getByLabelText('Hạng mục')).getAllByRole('option')).toHaveLength(2));
    fireEvent.change(screen.getByLabelText('Hạng mục'), { target: { value: 'w1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp đề trình' }));
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/hien-truong/de-trinh/dt9'));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ loai: 'VAT_LIEU', tieuDe: 'Thép D16 lô 05 (giả lập)', nguoiNhan: 'Tư vấn giám sát giả lập', hangMucId: 'w1' });
    unmount();

    mockServer({ ...BASE, '/api/toi': KEEPER, '/api/du-an/p1/de-trinh': rows });
    render(<SubmittalsTab projectId="p1" itemId={null} />);
    expect(await screen.findByRole('table', { name: 'Đề trình hồ sơ của công trình' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Lập đề trình')).toBeNull());
  });

  it('bài bắt buộc (giao diện) — trình lại giữ lịch sử các vòng: vòng 1 hiện nguyên kết quả, ý kiến, người trả lời; trình lại gửi vòng mới, không sửa vòng cũ', async () => {
    const server = mockServer({ ...BASE, '/api/toi': ENGINEER, '/api/du-an/p1/de-trinh': [header(SUBMITTAL)], '/api/de-trinh/dt1': SUBMITTAL, 'POST /api/de-trinh/dt1/trinh-lai': () => ({ status: 201, body: WAITING }) });
    render(<SubmittalsTab projectId="p1" itemId="dt1" />);
    const rounds = await screen.findByRole('table', { name: 'Các vòng trình của đề trình DT-0001' });
    const row1 = within(rounds).getAllByRole('row')[1];
    expect(row1).toHaveTextContent('Vòng 1: biện pháp đổ bê tông');
    expect(row1).toHaveTextContent('Yêu cầu trình lại');
    expect(row1).toHaveTextContent('Bổ sung tính toán ván khuôn');
    expect(row1).toHaveTextContent('Kỹ sư tư vấn giả lập');
    expect(row1).toHaveTextContent('ghi nhận: Chỉ huy trưởng giả lập');
    expect(screen.getByText(/các vòng trước giữ nguyên nội dung, kết quả và tệp/)).toBeInTheDocument();
    // Kỹ thuật không có quyền ghi nhận trả lời; vòng cũ không có nút sửa.
    expect(screen.queryByText(/^Ghi nhận trả lời/)).toBeNull();
    expect(screen.queryByText('Sửa đề trình nháp')).toBeNull();
    expect(screen.getByRole('group', { name: 'Tệp của vòng 1' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Trình lại' }));
    expect(await screen.findByText('Cần ghi nội dung trình lại.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Nội dung trình lại'), { target: { value: 'Vòng 2: đã bổ sung tính toán' } });
    fireEvent.change(screen.getByLabelText('Hạn trả lời'), { target: { value: '2026-12-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Trình lại' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(sent(server, 'POST')[0].url).toBe('/api/de-trinh/dt1/trinh-lai');
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ noiDung: 'Vòng 2: đã bổ sung tính toán', hanTraLoi: '2026-12-01' });
    expect(sent(server, 'PUT')).toHaveLength(0);
  });

  it('đề trình chờ trả lời quá hạn: báo rõ; chỉ huy trưởng ghi nhận trả lời vòng mới nhất; hai vòng cùng hiện; người trình tự ghi nhận phải ghi tên người trả lời', async () => {
    const server = mockServer({ ...BASE, '/api/toi': CHIEF, '/api/du-an/p1/de-trinh': [header(WAITING)], '/api/de-trinh/dt1': WAITING, 'POST /api/de-trinh/dt1/tra-loi': () => ({ status: 201, body: WAITING }) });
    const { unmount } = render(<SubmittalsTab projectId="p1" itemId="dt1" />);
    expect(await screen.findByText('Chờ trả lời quá hạn 3 ngày')).toBeInTheDocument();
    const rounds = screen.getByRole('table', { name: 'Các vòng trình của đề trình DT-0001' });
    expect(within(rounds).getAllByRole('row')).toHaveLength(3);
    expect(within(rounds).getAllByRole('row')[2]).toHaveTextContent('chờ trả lời');
    expect(screen.queryByRole('button', { name: 'Trình lại' })).toBeNull(); // đang chờ trả lời thì chưa trình lại
    expect(screen.getByText('Ghi nhận trả lời vòng 2')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Kết quả trả lời'), { target: { value: 'CHAP_THUAN_CO_Y_KIEN' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi nhận trả lời' }));
    expect(await screen.findByText(/cần ghi ý kiến/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Ý kiến của bên nhận'), { target: { value: 'Lưu ý bảo dưỡng 7 ngày' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi nhận trả lời' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ ketQua: 'CHAP_THUAN_CO_Y_KIEN', yKien: 'Lưu ý bảo dưỡng 7 ngày', nguoiTraLoi: null });
    unmount();

    // Chỉ huy trưởng chính là người trình vòng đang chờ: phải ghi tên người trả lời của bên nhận.
    const own = { ...WAITING, vong: [WAITING.vong[0], { ...ROUND2, nguoiTrinhId: 'u-cht' }] };
    const second = mockServer({ ...BASE, '/api/toi': CHIEF, '/api/du-an/p1/de-trinh': [header(own)], '/api/de-trinh/dt1': own, 'POST /api/de-trinh/dt1/tra-loi': () => ({ status: 201, body: own }) });
    render(<SubmittalsTab projectId="p1" itemId="dt1" />);
    fireEvent.change(await screen.findByLabelText('Kết quả trả lời'), { target: { value: 'CHAP_THUAN' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi nhận trả lời' }));
    expect(await screen.findByText(/Bạn là người trình: cần ghi tên người trả lời/)).toBeInTheDocument();
    expect(sent(second, 'POST')).toHaveLength(0);
  });

  it('đề trình nháp: người lập trình vòng đầu, sửa nháp, hủy có lý do; người khác không thấy các nút này', async () => {
    const draft: Submittal = { ...SUBMITTAL, trangThai: 'NHAP', soVong: 0, duocTrinhLai: false, vong: [], hanTraLoi: null };
    const routes = { ...BASE, '/api/du-an/p1/de-trinh': [header(draft)], '/api/de-trinh/dt1': draft };
    const server = mockServer({ ...routes, '/api/toi': ENGINEER, 'POST /api/de-trinh/dt1/gui': () => ({ status: 201, body: draft }), 'PUT /api/de-trinh/dt1': draft, 'POST /api/de-trinh/dt1/huy': () => ({ status: 201, body: draft }) });
    const { unmount } = render(<SubmittalsTab projectId="p1" itemId="dt1" />);
    fireEvent.change(await screen.findByLabelText('Nội dung trình'), { target: { value: 'Trình biện pháp' } });
    fireEvent.change(screen.getByLabelText('Hạn trả lời'), { target: { value: '2026-12-05' } });
    fireEvent.click(screen.getByRole('button', { name: 'Trình' }));
    await waitFor(() => expect(sent(server, 'POST').some((c) => c.url === '/api/de-trinh/dt1/gui')).toBe(true));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ noiDung: 'Trình biện pháp', hanTraLoi: '2026-12-05' });
    fireEvent.click(screen.getByText('Sửa đề trình nháp'));
    expect((screen.getByLabelText('Tiêu đề đề trình (sửa)') as HTMLInputElement).value).toBe(draft.tieuDe);
    fireEvent.change(screen.getByLabelText('Người nhận (sửa)'), { target: { value: 'Ban quản lý dự án giả lập' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu đề trình đã sửa' }));
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(1));
    expect(jsonOf(sent(server, 'PUT')[0].body)).toEqual({ loai: 'BIEN_PHAP_THI_CONG', tieuDe: draft.tieuDe, nguoiNhan: 'Ban quản lý dự án giả lập', hangMucId: 'w1' });
    fireEvent.click(screen.getByRole('button', { name: 'Hủy đề trình' }));
    expect(await screen.findByText('Cần ghi lý do hủy đề trình.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Lý do hủy đề trình'), { target: { value: 'Lập nhầm' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hủy đề trình' }));
    await waitFor(() => expect(sent(server, 'POST').some((c) => c.url === '/api/de-trinh/dt1/huy')).toBe(true));
    expect(jsonOf(sent(server, 'POST').find((c) => c.url === '/api/de-trinh/dt1/huy')!.body)).toEqual({ lyDo: 'Lập nhầm' });
    unmount();

    mockServer({ ...routes, '/api/toi': CHIEF }); // có quyền lập nhưng không phải người lập
    render(<SubmittalsTab projectId="p1" itemId="dt1" />);
    expect(await screen.findByText(/chưa trình/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Trình' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Hủy đề trình' })).toBeNull();
  });
});

describe('M10-2: hỏi đáp kỹ thuật', () => {
  it('lập câu hỏi gắn bản vẽ, vị trí; chỉ huy trưởng ghi nhận trả lời kèm ảnh hưởng chi phí, tiến độ', async () => {
    const server = mockServer({ ...BASE, '/api/toi': ENGINEER, '/api/du-an/p1/hoi-dap': [{ ...RFI, quaHan: true, soNgayQuaHan: 2, luot: undefined, lichSu: undefined }], 'POST /api/du-an/p1/hoi-dap': () => ({ status: 201, body: { id: 'h9' } }) });
    const { unmount } = render(<RfisTab projectId="p1" itemId={null} />);
    const table = await screen.findByRole('table', { name: 'Hỏi đáp kỹ thuật của công trình' });
    expect(within(table).getByText('quá hạn 2 ngày')).toBeInTheDocument();
    expect(within(table).getByText('KC-T2-03 (giả lập) · Trụ T2')).toBeInTheDocument();
    expect(within(table).getByText('chưa đánh giá · chưa đánh giá')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Lập câu hỏi kỹ thuật'));
    fireEvent.change(screen.getByLabelText('Tiêu đề câu hỏi'), { target: { value: 'Mác bê tông bệ trụ (giả lập)' } });
    fireEvent.change(screen.getByLabelText('Nội dung câu hỏi'), { target: { value: 'Bản vẽ ghi M300, chỉ dẫn ghi M350?' } });
    fireEvent.change(screen.getByLabelText('Bản vẽ liên quan'), { target: { value: 'KC-T2-01 (giả lập)' } });
    fireEvent.change(screen.getByLabelText('Người trả lời'), { target: { value: 'Tư vấn thiết kế giả lập' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi câu hỏi' }));
    expect(await screen.findByText('Cần chọn hạn trả lời.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Hạn trả lời'), { target: { value: '2026-12-02' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi câu hỏi' }));
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/hien-truong/hoi-dap/h9'));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ tieuDe: 'Mác bê tông bệ trụ (giả lập)', cauHoi: 'Bản vẽ ghi M300, chỉ dẫn ghi M350?', banVe: 'KC-T2-01 (giả lập)', viTri: null, hangMucId: null, nguoiTraLoi: 'Tư vấn thiết kế giả lập', hanTraLoi: '2026-12-02' });
    unmount();

    const answer = mockServer({ ...BASE, '/api/toi': CHIEF, '/api/du-an/p1/hoi-dap': [], '/api/hoi-dap/h1': RFI, 'POST /api/hoi-dap/h1/tra-loi': () => ({ status: 201, body: ANSWERED }) });
    render(<RfisTab projectId="p1" itemId="h1" />);
    expect(await screen.findByText('Bản vẽ không ghi chiều dài neo thép chờ D25.')).toBeInTheDocument();
    expect(screen.queryByText('Đóng câu hỏi (đã rõ)')).toBeNull(); // chưa có trả lời
    fireEvent.change(screen.getByLabelText('Nội dung trả lời'), { target: { value: 'Neo 40d theo ghi chú chung.' } });
    fireEvent.change(screen.getByLabelText('Tên người trả lời'), { target: { value: 'Kỹ sư thiết kế giả lập' } });
    fireEvent.change(screen.getByLabelText('Ảnh hưởng tiến độ'), { target: { value: 'CO' } });
    fireEvent.change(screen.getByLabelText('Ảnh hưởng chi phí'), { target: { value: 'KHONG' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi nhận câu trả lời' }));
    await waitFor(() => expect(sent(answer, 'POST')).toHaveLength(1));
    expect(jsonOf(sent(answer, 'POST')[0].body)).toEqual({ noiDung: 'Neo 40d theo ghi chú chung.', nguoiTraLoi: 'Kỹ sư thiết kế giả lập', anhHuongChiPhi: false, anhHuongTienDo: true });
  });

  it('câu hỏi đã có trả lời: hiện đủ từng lượt và ảnh hưởng; người hỏi đóng hoặc hỏi lại; người khác không đóng được', async () => {
    const routes = { ...BASE, '/api/du-an/p1/hoi-dap': [], '/api/hoi-dap/h1': ANSWERED };
    const server = mockServer({ ...routes, '/api/toi': ENGINEER, 'POST /api/hoi-dap/h1/dong': () => ({ status: 201, body: ANSWERED }), 'POST /api/hoi-dap/h1/hoi-lai': () => ({ status: 201, body: ANSWERED }) });
    const { unmount } = render(<RfisTab projectId="p1" itemId="h1" />);
    const turns = await screen.findByRole('list', { name: 'Các lượt hỏi, trả lời của HOI-0001' });
    expect(within(turns).getAllByRole('listitem')).toHaveLength(2);
    expect(within(turns).getAllByRole('listitem')[1]).toHaveTextContent('Kỹ sư thiết kế giả lập (ghi nhận: Chỉ huy trưởng giả lập)');
    expect(screen.getByText(/Ảnh hưởng chi phí:/).closest('p')).toHaveTextContent('Ảnh hưởng chi phí: không · ảnh hưởng tiến độ: có — Chờ 2 ngày');
    expect(screen.queryByText('Ghi nhận câu trả lời')).toBeNull();
    fireEvent.change(screen.getByLabelText('Nội dung hỏi lại'), { target: { value: 'Tính từ mặt bệ hay mạch ngừng?' } });
    fireEvent.change(screen.getByLabelText('Hạn trả lời'), { target: { value: '2026-12-03' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hỏi lại' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ noiDung: 'Tính từ mặt bệ hay mạch ngừng?', hanTraLoi: '2026-12-03' });
    // Đóng: không chọn gì thì không gửi đánh giá (giữ như đang có).
    fireEvent.click(screen.getByRole('button', { name: 'Đóng câu hỏi' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(2));
    expect(sent(server, 'POST')[1].url).toBe('/api/hoi-dap/h1/dong');
    expect(jsonOf(sent(server, 'POST')[1].body)).toEqual({});
    unmount();

    mockServer({ ...routes, '/api/toi': CHIEF });
    render(<RfisTab projectId="p1" itemId="h1" />);
    expect(await screen.findByRole('button', { name: 'Hỏi lại' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Đóng câu hỏi' })).toBeNull());
  });
});

describe('M10-2: tồn tại hiện trường', () => {
  it('mở tồn tại từ form; danh sách có mức độ và báo quá hạn; người chỉ xem không có form', async () => {
    const rows = [{ ...ISSUE, lichSu: undefined }];
    const server = mockServer({ ...BASE, '/api/toi': ENGINEER, '/api/du-an/p1/ton-tai': rows, 'POST /api/du-an/p1/ton-tai': () => ({ status: 201, body: { id: 't9' } }) });
    const { unmount } = render(<IssuesTab projectId="p1" itemId={null} />);
    const table = await screen.findByRole('table', { name: 'Tồn tại hiện trường của công trình' });
    expect(within(table).getByText('Nghiêm trọng')).toBeInTheDocument();
    expect(within(table).getByText('quá hạn 3 ngày')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Mở tồn tại', { selector: 'summary' }));
    fireEvent.change(screen.getByLabelText('Loại tồn tại'), { target: { value: 'AN_TOAN' } });
    fireEvent.change(screen.getByLabelText('Mức độ'), { target: { value: 'TRUNG_BINH' } });
    fireEvent.change(screen.getByLabelText('Tiêu đề tồn tại'), { target: { value: 'Lan can thiếu thanh giữa (giả lập)' } });
    fireEvent.change(screen.getByLabelText('Vị trí'), { target: { value: 'Sàn công tác trụ T2' } });
    fireEvent.change(screen.getByLabelText('Người chịu trách nhiệm sửa'), { target: { value: 'Tổ giàn giáo giả lập' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mở tồn tại' }));
    expect(await screen.findByText('Cần chọn hạn sửa.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Hạn sửa'), { target: { value: '2026-11-30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mở tồn tại' }));
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/hien-truong/ton-tai/t9'));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ loai: 'AN_TOAN', mucDo: 'TRUNG_BINH', tieuDe: 'Lan can thiếu thanh giữa (giả lập)', moTa: null, viTri: 'Sàn công tác trụ T2', hangMucId: null, nguoiChiuTrachNhiem: 'Tổ giàn giáo giả lập', hanSua: '2026-11-30' });
    unmount();

    mockServer({ ...BASE, '/api/toi': KEEPER, '/api/du-an/p1/ton-tai': rows, '/api/ton-tai/t1': ISSUE });
    render(<IssuesTab projectId="p1" itemId="t1" />);
    expect(await screen.findByText('Chưa sửa, quá hạn 3 ngày')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Báo đã sửa' })).toBeNull());
    expect(within(screen.getByRole('group', { name: 'Ảnh sau sửa (1)' })).queryByLabelText('Chụp ảnh')).toBeNull();
    expect(screen.queryByText('Mở tồn tại')).toBeNull();
  });

  it('tồn tại bị trả lại: kỹ thuật chụp ảnh sau sửa (đối tượng SiteIssueFix) rồi báo đã sửa; không có nút đóng', async () => {
    const server = mockServer({ ...BASE, '/api/toi': ENGINEER, '/api/du-an/p1/ton-tai': [], '/api/ton-tai/t1': ISSUE, 'POST /api/tep': () => ({ status: 201, body: { id: 'f9' } }), 'POST /api/ton-tai/t1/da-sua': () => ({ status: 201, body: FIXED }) });
    render(<IssuesTab projectId="p1" itemId="t1" />);
    expect(await screen.findByText('Đã bị trả lại 1 lần vì sửa chưa đạt')).toBeInTheDocument();
    expect(screen.getByText(/Lý do lần gần nhất: Bề mặt còn lệch màu/)).toBeInTheDocument();
    const after = screen.getByRole('group', { name: 'Ảnh sau sửa (1)' });
    // M22-6b: nút "Chụp ảnh" mở máy ảnh; chọn xong gửi ngay kèm mã băm tính trên máy và nguồn UNG_DUNG.
    const input = within(after).getByLabelText('Chụp ảnh') as HTMLInputElement;
    expect(input).toHaveAttribute('accept', 'image/*');
    expect(input).toHaveAttribute('capture', 'environment'); // mở máy ảnh trên điện thoại
    fireEvent.change(input, { target: { files: [new File(['ảnh giả lập'], 'sau-sua.jpg', { type: 'image/jpeg' })] } });
    await waitFor(() => expect(sent(server, 'POST').some((c) => c.url === '/api/tep')).toBe(true));
    const upload = sent(server, 'POST').find((c) => c.url === '/api/tep')!.body as FormData;
    expect(upload.get('nguonAnh')).toBe('UNG_DUNG');
    expect(upload.get('maBamThietBi')).toMatch(/^[0-9a-f]{64}$/);
    expect(upload.get('doiTuong')).toBe('SiteIssueFix');
    expect(upload.get('doiTuongId')).toBe('t1');
    fireEvent.change(screen.getByLabelText('Ghi chú đã sửa'), { target: { value: 'Đã mài lại' } });
    fireEvent.click(screen.getByRole('button', { name: 'Báo đã sửa' }));
    await waitFor(() => expect(sent(server, 'POST').some((c) => c.url === '/api/ton-tai/t1/da-sua')).toBe(true));
    expect(jsonOf(sent(server, 'POST').find((c) => c.url === '/api/ton-tai/t1/da-sua')!.body)).toEqual({ ghiChu: 'Đã mài lại' });
    expect(screen.queryByRole('button', { name: /Đóng tồn tại/ })).toBeNull();
    expect(screen.queryByText('Sửa nội dung tồn tại')).toBeNull(); // không phải người mở
  });

  it('bài bắt buộc (giao diện) — người mở không tự đóng tồn tại chất lượng: báo rõ, không có nút đóng; người khác có quyền thì đóng hoặc trả lại có lý do', async () => {
    const mine = { ...FIXED, nguoiMoKhongTuDong: true };
    const routes = { ...BASE, '/api/du-an/p1/ton-tai': [] };
    const chief = mockServer({ ...routes, '/api/toi': CHIEF, '/api/ton-tai/t1': mine });
    const { unmount } = render(<IssuesTab projectId="p1" itemId="t1" />);
    expect(await screen.findByText('Bạn là người mở tồn tại này')).toBeInTheDocument();
    expect(screen.getByText(/Người mở không tự đóng tồn tại loại này/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Đóng tồn tại/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Trả lại, sửa chưa đạt' })).toBeInTheDocument();
    expect(sent(chief, 'POST')).toHaveLength(0);
    unmount();

    const server = mockServer({ ...routes, '/api/toi': DIRECTOR, '/api/ton-tai/t1': FIXED, 'POST /api/ton-tai/t1/dong': () => ({ status: 201, body: FIXED }), 'POST /api/ton-tai/t1/tra-lai': () => ({ status: 201, body: ISSUE }) });
    render(<IssuesTab projectId="p1" itemId="t1" />);
    expect(await screen.findByText(/Đã báo sửa: Kỹ thuật giả lập/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Trả lại, sửa chưa đạt' }));
    expect(await screen.findByText('Cần ghi lý do trả lại.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Lý do trả lại'), { target: { value: 'Còn lệch màu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Trả lại, sửa chưa đạt' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(sent(server, 'POST')[0].url).toBe('/api/ton-tai/t1/tra-lai');
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ lyDo: 'Còn lệch màu' });
    fireEvent.change(screen.getByLabelText('Ghi chú kiểm tra'), { target: { value: 'Đạt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đóng tồn tại (sửa đạt)' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(2));
    expect(jsonOf(sent(server, 'POST')[1].body)).toEqual({ ghiChu: 'Đạt' });
    expect(screen.queryByRole('button', { name: 'Báo đã sửa' })).toBeNull(); // giám đốc dự án không có quyền báo sửa
  });
});

describe('M10-2: trang và nhắc hạn', () => {
  it('trang của dự án có ba thẻ theo đường dẫn; bảng nhắc hạn hiện tên ba loại mới', async () => {
    mockServer({ ...BASE, '/api/toi': KEEPER, '/api/du-an/p1': { code: 'DA-GL-01', name: 'Cầu vượt sông giả lập' }, '/api/du-an/p1/ton-tai': [] });
    const { unmount } = render(<FieldworkProjectPage projectId="p1" tab="ton-tai" itemId={null} />);
    const tabs = await screen.findByRole('navigation', { name: 'Các phần của đề trình, hỏi đáp, tồn tại' });
    expect(within(tabs).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Đề trình hồ sơ', '#/du-an/p1/hien-truong/de-trinh'], ['Hỏi đáp kỹ thuật', '#/du-an/p1/hien-truong/hoi-dap'], ['Tồn tại hiện trường', '#/du-an/p1/hien-truong/ton-tai'],
    ]);
    expect(within(tabs).getByRole('link', { name: 'Tồn tại hiện trường' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByText('Chưa có tồn tại nào.')).toBeInTheDocument();
    unmount();

    const muc = (loai: string, id: string, moTa: string) => ({ loai, id, duAnId: 'p1', moTa, hetHan: '2026-11-24T00:00:00.000Z', muc: { kind: 'QUA_HAN', daysLeft: -3 } });
    mockServer({ '/api/nhac-han': { ngay: '2026-11-27', mocNgay: [30, 15, 7], muc: [muc('DE_TRINH', 'dt1', 'Đề trình DT-0001 (vòng 2) chờ trả lời'), muc('HOI_DAP', 'h1', 'Hỏi đáp kỹ thuật HOI-0001 chờ trả lời'), muc('TON_TAI', 't1', 'Tồn tại TT-0001 chưa sửa')] } });
    render(<RemindersPage />);
    const table = await screen.findByRole('table', { name: 'Các hạn cần nhắc' });
    for (const text of ['Đề trình', 'Hỏi đáp kỹ thuật', 'Tồn tại']) expect(within(table).getByText(text, { selector: 'td' })).toBeInTheDocument();
    expect(within(table).getAllByText('quá hạn 3 ngày')).toHaveLength(3);
  });
});
