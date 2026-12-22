// SX-7c (docs/73 mục SX-7): màn hình thiết kế biểu mẫu nội bộ (Quản trị → Biểu mẫu nội bộ) — danh sách, lập, thêm/xóa/sắp xếp trường,
// loại trường, bắt buộc, lựa chọn, danh mục gốc, vai trò được nhập, cờ cần duyệt (SX-7b), xem phiên bản, ngừng dùng.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_MENU_PERMISSIONS, ADMIN_TAB_PERMISSION, ADMIN_TABS, visibleAdminTabs } from '../../app/web/src/admin/model';
import {
  changesDefinition, createPayload, draftFromForm, draftProblems, emptyDraft, emptyField, fieldCodeFromLabel, fieldsPayload, moveField, parseOptions,
  roleOptions, toggleActivePayload, updatePayload, type InternalFormView,
} from '../../app/web/src/admin/internal-forms-model';
import { setToken } from '../../app/web/src/api';
import { InternalFormsAdminTab } from '../../app/web/src/pages/InternalFormsAdmin';
import { mockServer } from './helpers';

const form: InternalFormView = {
  id: 'f1',
  ma: 'SO-BE-TONG',
  ten: 'Sổ theo dõi đổ bê tông',
  loai: 'SO_THEO_DOI',
  moTa: null,
  dangDung: true,
  canDuyet: false,
  phienBan: 2,
  truong: [
    { ma: 'ngay_do', nhan: 'Ngày đổ', loai: 'NGAY', batBuoc: true },
    { ma: 'khoi_luong', nhan: 'Khối lượng', loai: 'SO', batBuoc: true, donVi: 'm3' },
    { ma: 'hang_muc', nhan: 'Hạng mục', loai: 'DANH_MUC', batBuoc: false, danhMuc: 'HANG_MUC' },
  ],
  vaiTroNhap: ['CHI_HUY_TRUONG', 'KY_THUAT_HIEN_TRUONG'],
  cacPhienBan: [
    { phienBan: 2, ngayLap: '2026-12-09T03:00:00.000Z', soTruong: 3 },
    { phienBan: 1, ngayLap: '2026-12-01T03:00:00.000Z', soTruong: 2 },
  ],
};

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('SX-7c: mô hình dữ liệu màn hình thiết kế biểu mẫu', () => {
  it('gợi ý mã trường từ tên tiếng Việt; lựa chọn mỗi dòng một mục; đổi chỗ trường trong biên', () => {
    expect(fieldCodeFromLabel('Khối lượng đổ')).toBe('khoi_luong_do');
    expect(fieldCodeFromLabel('Đội trưởng ký')).toBe('doi_truong_ky');
    expect(fieldCodeFromLabel('2 lớp')).toBe('t_2_lop');
    expect(parseOptions(' Đạt \n\nKhông đạt\n')).toEqual(['Đạt', 'Không đạt']);
    expect(moveField(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveField(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveField(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
    expect(moveField(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });

  it('báo lỗi trước khi gửi: mã biểu mẫu, tên, vai trò, mã trường trùng, loại chọn thiếu lựa chọn, danh mục chưa chọn', () => {
    const d = emptyDraft();
    d.ma = 'so be tong';
    d.truong = [
      { ...emptyField(), nhan: 'Kết quả', ma: 'ket_qua', loai: 'CHON', luaChon: '' },
      { ...emptyField(), nhan: 'Hạng mục', ma: 'ket_qua', loai: 'DANH_MUC' },
    ];
    const errs = draftProblems(d, true);
    expect(errs).toEqual(expect.arrayContaining([
      expect.stringContaining('Mã biểu mẫu'),
      'Phải ghi tên biểu mẫu.',
      'Phải chọn ít nhất một vai trò được nhập.',
      'Mã trường "ket_qua" bị trùng.',
      'Trường "Kết quả" loại chọn phải có ít nhất một lựa chọn.',
      'Trường "Hạng mục" loại danh mục phải chọn danh mục gốc.',
    ]));
    // Sửa biểu mẫu đã có: không kiểm mã biểu mẫu (không đổi được).
    const e = draftFromForm(form);
    e.ma = 'sai';
    expect(draftProblems(e, false)).toEqual([]);
  });

  it('thân gửi chỉ giữ thuộc tính hợp với loại trường; không có trường tiền; sửa không gửi mã, loại', () => {
    const d = emptyDraft();
    d.ma = 'PKT-NB';
    d.ten = 'Phiếu kiểm tra nội bộ';
    d.vaiTroNhap = ['CHI_HUY_TRUONG'];
    d.truong = [
      { ...emptyField(), nhan: 'Kết quả', ma: 'ket_qua', loai: 'CHON', luaChon: 'Đạt\nKhông đạt', donVi: 'm3', danhMuc: 'TO_DOI' },
      { ...emptyField(), nhan: 'Khối lượng', ma: 'kl', loai: 'SO', donVi: ' m3 ', luaChon: 'x' },
    ];
    expect(draftProblems(d, true)).toEqual([]);
    expect(fieldsPayload(d.truong)).toEqual([
      { ma: 'ket_qua', nhan: 'Kết quả', loai: 'CHON', batBuoc: false, luaChon: ['Đạt', 'Không đạt'] },
      { ma: 'kl', nhan: 'Khối lượng', loai: 'SO', batBuoc: false, donVi: 'm3' },
    ]);
    expect(createPayload(d)).toMatchObject({ ma: 'PKT-NB', loai: 'SO_THEO_DOI', canDuyet: false, moTa: null });
    const u = updatePayload(draftFromForm(form));
    expect(u).not.toHaveProperty('ma');
    expect(u).not.toHaveProperty('loai');
    expect(u.truong).toEqual(form.truong);
    // Vai trò ngoài không có trong ô chọn.
    expect(roleOptions().map((r) => r.code)).not.toEqual(expect.arrayContaining(['THAU_PHU']));
  });

  it('chỉ báo phiên bản mới khi đổi bộ trường hoặc vai trò; ngừng dùng giữ nguyên định nghĩa', () => {
    const d = draftFromForm(form);
    expect(changesDefinition(form, d)).toBe(false);
    d.ten = 'Đổi tên';
    d.canDuyet = true;
    d.vaiTroNhap = [...form.vaiTroNhap].reverse();
    expect(changesDefinition(form, d)).toBe(false);
    d.truong = moveField(d.truong, 0, 1);
    expect(changesDefinition(form, d)).toBe(true);
    expect(toggleActivePayload(form)).toEqual({ ten: form.ten, moTa: null, dangDung: false, canDuyet: false, truong: form.truong, vaiTroNhap: form.vaiTroNhap });
  });

  it('thẻ Quản trị "Biểu mẫu nội bộ" theo quyền BIEU_MAU_NOI_BO_CAU_HINH toàn công ty', () => {
    expect(ADMIN_TABS).toContain('bieu-mau-noi-bo');
    expect(ADMIN_TAB_PERMISSION['bieu-mau-noi-bo']).toBe('BIEU_MAU_NOI_BO_CAU_HINH');
    expect(ADMIN_MENU_PERMISSIONS).toContain('BIEU_MAU_NOI_BO_CAU_HINH');
    expect(visibleAdminTabs({ vaiTro: [{ vaiTro: 'BAN_GIAM_DOC', duAnId: null, quyen: ['BIEU_MAU_NOI_BO_CAU_HINH'] }] })).toContain('bieu-mau-noi-bo');
    expect(visibleAdminTabs({ vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['BIEU_MAU_NOI_BO_CAU_HINH'] }] })).not.toContain('bieu-mau-noi-bo');
  });
});

describe('SX-7c: màn hình Quản trị → Biểu mẫu nội bộ', () => {
  it('danh sách; lập biểu mẫu mới: thêm trường, gợi ý mã, loại chọn, sắp xếp, xóa trường, vai trò, cần duyệt', async () => {
    const server = mockServer({ '/api/bieu-mau-noi-bo': [], 'POST /api/bieu-mau-noi-bo': { ...form, id: 'f2' } });
    render(<InternalFormsAdminTab />);
    expect(await screen.findByText('Chưa có biểu mẫu nội bộ nào.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lập biểu mẫu' }));

    fireEvent.change(screen.getByLabelText(/^Mã biểu mẫu/), { target: { value: 'pkt-nb' } });
    fireEvent.change(screen.getByLabelText(/^Tên biểu mẫu/), { target: { value: 'Phiếu kiểm tra nội bộ' } });
    fireEvent.click(screen.getByLabelText(/^Cần duyệt/));
    fireEvent.click(screen.getByLabelText('Chỉ huy trưởng'));

    const ten1 = screen.getByLabelText(/^Tên trường 1/);
    // GY-0035: phần Các trường đứng trước danh sách vai trò dài.
    expect(ten1.compareDocumentPosition(screen.getByLabelText('Chỉ huy trưởng')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.change(ten1, { target: { value: 'Ngày kiểm tra' } });
    fireEvent.blur(ten1);
    expect((screen.getByLabelText(/^Mã trường 1/) as HTMLInputElement).value).toBe('ngay_kiem_tra');
    fireEvent.change(screen.getByLabelText(/^Loại trường 1/), { target: { value: 'NGAY' } });
    fireEvent.click(screen.getByLabelText('Bắt buộc nhập'));

    fireEvent.click(screen.getByRole('button', { name: 'Thêm trường' }));
    const ten2 = screen.getByLabelText(/^Tên trường 2/);
    fireEvent.change(ten2, { target: { value: 'Kết quả' } });
    fireEvent.blur(ten2);
    fireEvent.change(screen.getByLabelText(/^Loại trường 2/), { target: { value: 'CHON' } });
    fireEvent.change(screen.getByLabelText(/^Lựa chọn trường 2/), { target: { value: 'Đạt\nKhông đạt' } });

    fireEvent.click(screen.getByRole('button', { name: 'Thêm trường' }));
    fireEvent.change(screen.getByLabelText(/^Tên trường 3/), { target: { value: 'Bỏ đi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xóa trường thứ 3' }));
    expect(screen.queryByLabelText(/^Tên trường 3/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Đưa trường thứ 2 lên' }));
    expect((screen.getByLabelText(/^Tên trường 1/) as HTMLInputElement).value).toBe('Kết quả');

    fireEvent.click(screen.getAllByRole('button', { name: 'Lập biểu mẫu' }).at(-1)!);
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST')).toBe(true));
    const body = JSON.parse(String(server.calls.find((c) => c.method === 'POST')!.body));
    expect(body).toEqual({
      ma: 'PKT-NB',
      ten: 'Phiếu kiểm tra nội bộ',
      loai: 'SO_THEO_DOI',
      moTa: null,
      canDuyet: true,
      vaiTroNhap: ['CHI_HUY_TRUONG'],
      truong: [
        { ma: 'ket_qua', nhan: 'Kết quả', loai: 'CHON', batBuoc: false, luaChon: ['Đạt', 'Không đạt'] },
        { ma: 'ngay_kiem_tra', nhan: 'Ngày kiểm tra', loai: 'NGAY', batBuoc: true },
      ],
    });
    expect(await screen.findByText('Đã lập biểu mẫu PKT-NB.')).toBeTruthy();
  });

  it('không gửi khi bản soạn còn lỗi, hiện danh sách lỗi', async () => {
    const server = mockServer({ '/api/bieu-mau-noi-bo': [] });
    render(<InternalFormsAdminTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lập biểu mẫu' }));
    fireEvent.change(screen.getByLabelText(/^Loại trường 1/), { target: { value: 'DANH_MUC' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Lập biểu mẫu' }).at(-1)!);
    expect(await screen.findByText('Phải ghi tên biểu mẫu.')).toBeTruthy();
    expect(screen.getByText('Phải chọn ít nhất một vai trò được nhập.')).toBeTruthy();
    expect(screen.getByText(/loại danh mục phải chọn danh mục gốc/)).toBeTruthy();
    expect(server.calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('sửa biểu mẫu: mã, loại khóa; xem phiên bản; đổi bộ trường báo lập phiên bản mới rồi lưu', async () => {
    const server = mockServer({ '/api/bieu-mau-noi-bo': [form], 'PUT /api/bieu-mau-noi-bo/f1': { ...form, phienBan: 3 } });
    render(<InternalFormsAdminTab />);
    const row = (await screen.findByText('SO-BE-TONG')).closest('tr')!;
    expect(within(row).getByText('Sổ theo dõi')).toBeTruthy();
    expect(within(row).getByText('Đang dùng')).toBeTruthy();
    fireEvent.click(within(row).getByRole('button', { name: 'Sửa SO-BE-TONG' }));

    expect((screen.getByLabelText(/^Mã biểu mẫu/) as HTMLInputElement).readOnly).toBe(true);
    expect((screen.getByLabelText(/^Loại biểu mẫu/) as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByLabelText(/^Danh mục gốc trường 3/) as HTMLSelectElement).value).toBe('HANG_MUC');
    expect((screen.getByLabelText(/^Đơn vị trường 2/) as HTMLInputElement).value).toBe('m3');
    const versions = screen.getByRole('list', { name: 'Các phiên bản của biểu mẫu' });
    expect(within(versions).getAllByRole('listitem')).toHaveLength(2);
    expect(within(versions).getByText(/Phiên bản 2 .*3 trường \(đang dùng\)/)).toBeTruthy();

    expect(screen.queryByText(/lưu sẽ lập phiên bản 3/)).toBeNull();
    fireEvent.click(screen.getAllByLabelText('Bắt buộc nhập')[2]!);
    expect(screen.getByText(/lưu sẽ lập phiên bản 3/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'PUT')).toBe(true));
    const body = JSON.parse(String(server.calls.find((c) => c.method === 'PUT')!.body));
    expect(body.truong[2]).toEqual({ ma: 'hang_muc', nhan: 'Hạng mục', loai: 'DANH_MUC', batBuoc: true, danhMuc: 'HANG_MUC' });
    expect(body).toMatchObject({ ten: 'Sổ theo dõi đổ bê tông', dangDung: true, canDuyet: false, vaiTroNhap: ['CHI_HUY_TRUONG', 'KY_THUAT_HIEN_TRUONG'] });
    expect(await screen.findByText('Đã lưu biểu mẫu SO-BE-TONG, lập phiên bản mới.')).toBeTruthy();
  });

  it('ngừng dùng: hỏi lại, gửi PUT giữ nguyên định nghĩa với dangDung=false', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const server = mockServer({ '/api/bieu-mau-noi-bo': [form], 'PUT /api/bieu-mau-noi-bo/f1': { ...form, dangDung: false } });
    render(<InternalFormsAdminTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ngừng dùng' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(window.confirm).toHaveBeenCalled();
    expect(JSON.parse(String(server.calls.find((c) => c.method === 'PUT')!.body))).toEqual(toggleActivePayload(form));
    expect(await screen.findByText('Đã ngừng dùng biểu mẫu SO-BE-TONG.')).toBeTruthy();
  });

  it('báo lỗi máy chủ (ví dụ mã đã có) mà không rời màn hình soạn', async () => {
    mockServer({ '/api/bieu-mau-noi-bo': [], 'POST /api/bieu-mau-noi-bo': () => ({ status: 409, body: { message: 'Mã biểu mẫu PKT-NB đã có.' } }) });
    render(<InternalFormsAdminTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lập biểu mẫu' }));
    fireEvent.change(screen.getByLabelText(/^Mã biểu mẫu/), { target: { value: 'PKT-NB' } });
    fireEvent.change(screen.getByLabelText(/^Tên biểu mẫu/), { target: { value: 'Phiếu' } });
    fireEvent.click(screen.getByLabelText('Chỉ huy trưởng'));
    fireEvent.change(screen.getByLabelText(/^Tên trường 1/), { target: { value: 'Ghi chú' } });
    fireEvent.change(screen.getByLabelText(/^Mã trường 1/), { target: { value: 'ghi_chu' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Lập biểu mẫu' }).at(-1)!);
    expect(await screen.findByText(/Mã biểu mẫu PKT-NB đã có\./)).toBeTruthy();
    expect(screen.getByLabelText(/^Tên trường 1/)).toBeTruthy();
  });
});
