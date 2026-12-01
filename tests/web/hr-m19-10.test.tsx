// M19-10 (docs/52 mục 6.5; kiểm thử M19 số 12, 14, 17): màn hình bảng lương — danh sách kỳ, một kỳ (Bảng lương có ô "Không được xem" theo
// quyền, nguồn "gợi ý chưa xác nhận", sửa ô có lý do, lấy gợi ý cả cột; Kiểm tra; Xuất), tạm ứng lương, thành phần lương có xem trước trên
// nhân viên mẫu. Tính lương, che lương, tách nhiệm vụ ở máy chủ (đã kiểm ở M19-5, M19-6, payroll-m19-10); bài này kiểm giao diện.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { advanceActions, groupChecks, nextMonth, parseDaysBp, payrollRights, periodActions, scopeLabel, suggestTargets, sumMoney, type PeriodDetail, type PeriodLine } from '../../app/web/src/hr/payroll';
import { visibleMenu } from '../../app/web/src/layout/menu';
import { PayrollPeriodPage, PayrollPeriodsPage } from '../../app/web/src/pages/PayrollPage';
import { componentBody, draftOf, PayComponentsPage, SalaryAdvancesPage } from '../../app/web/src/pages/PayrollSetupPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const PID = '44444444-4444-4444-8444-444444444444';
const C_LUONG = '55555555-5555-4555-8555-555555555551';
const C_BH = '55555555-5555-4555-8555-555555555552';

function viewer(quyen: string[], id = 'u-ke-toan') {
  return { id, hoTen: 'Kế toán giả lập', vaiTro: [{ vaiTro: 'KE_TOAN', duAnId: null, quyen }] };
}

function line(over: Partial<PeriodLine> & { id: string; hoTen: string }): PeriodLine {
  return {
    nhanVienId: `nv-${over.id}`, ma: `NV-${over.id}`, laCuaToi: false, congTinhLuong: 21.5, congChuan: 26,
    khoan: [
      { thanhPhanId: C_LUONG, soTien: '10000000', nguon: 'TINH', goiY: null, maQuyTac: null, phienBanQuyTac: null, daSuaTay: false, lyDoSua: null },
      { thanhPhanId: C_BH, soTien: null, nguon: 'NHAP_TAY', goiY: '1050000', maQuyTac: 'PL-59-BAO-HIEM-BAT-BUOC', phienBanQuyTac: 1, daSuaTay: false, lyDoSua: null },
    ],
    tongThuNhap: '10000000', tongKhauTru: '0', truTamUng: '0', thucLinh: '10000000', congTyDong: '0',
    ...over,
  };
}

function period(over: Partial<PeriodDetail> = {}): PeriodDetail {
  return {
    id: PID, thang: '2036-05', phamVi: 'CT', donViId: null, trangThai: 'NHAP', congChuan: 26, lanChot: 0, nguoiLapId: 'u-ke-toan', trinhLuc: null, duyetLuc: null, chotLuc: null, huyChotLuc: null,
    lyDoHuyChot: null, ghiChu: null, ngayChi: null, chungTuChi: null,
    thongBaoPhapLy: 'Các khoản bảo hiểm, thuế đang nhập tay hoặc theo gợi ý chưa được pháp chế xác nhận.',
    thanhPhan: [
      { id: C_LUONG, ma: 'LUONG', ten: 'Lương chính', loai: 'THU_NHAP', cachTinh: 'THEO_CONG', maQuyTac: null },
      { id: C_BH, ma: 'BHXH_NLD', ten: 'Bảo hiểm người lao động', loai: 'KHAU_TRU', cachTinh: 'THEO_QUY_TAC_PHAP_LY', maQuyTac: 'PL-59-BAO-HIEM-BAT-BUOC' },
    ],
    dong: [line({ id: 'a', hoTen: 'Nhân viên A giả lập' }), line({ id: 'b', hoTen: 'Nhân viên B giả lập', laCuaToi: true })],
    ...over,
  };
}

/** Dòng như máy chủ trả cho người không có LUONG_XEM: mọi số tiền null (trừ dòng của chính họ). */
function masked(p: PeriodDetail): PeriodDetail {
  return { ...p, dong: p.dong.map((l) => (l.laCuaToi ? l : { ...l, khoan: l.khoan.map((k) => ({ ...k, soTien: null, goiY: null })), tongThuNhap: null, tongKhauTru: null, truTamUng: null, thucLinh: null, congTyDong: null })) };
}

afterEach(() => {
  setToken(null);
  window.location.hash = '';
  vi.unstubAllGlobals();
});

describe('M19-10 đường dẫn, menu, hàm thuần', () => {
  it('đường dẫn bảng lương, một kỳ (năm thẻ), tạm ứng, thành phần', () => {
    expect(parseRoute('#/nhan-su/luong')).toEqual({ page: 'bang-luong' });
    expect(parseRoute('#/nhan-su/luong/tam-ung')).toEqual({ page: 'tam-ung-luong' });
    expect(parseRoute('#/nhan-su/luong/thanh-phan')).toEqual({ page: 'thanh-phan-luong' });
    expect(parseRoute(`#/nhan-su/luong/${PID}`)).toEqual({ page: 'ky-luong', id: PID, tab: 'bang' });
    expect(parseRoute(`#/nhan-su/luong/${PID}/kiem-tra`)).toEqual({ page: 'ky-luong', id: PID, tab: 'kiem-tra' });
    expect(parseRoute(`#/nhan-su/luong/${PID}/la`)).toEqual({ page: 'ky-luong', id: PID, tab: 'bang' });
    // Chi tiết nhân viên vẫn đúng.
    expect(parseRoute('#/nhan-su/abc/hop-dong')).toMatchObject({ page: 'nhan-vien', id: 'abc' });
  });

  it('mục menu "Bảng lương" chỉ với LUONG_XEM, LUONG_LAP, LUONG_CHOT toàn công ty; tài khoản ngoài không thấy', () => {
    const ids = (u: ReturnType<typeof viewer> & { taiKhoanNgoai?: boolean }) => visibleMenu(u).flatMap((g) => g.items.map((i) => i.id));
    expect(ids(viewer([]))).not.toContain('bang-luong');
    for (const p of ['LUONG_XEM', 'LUONG_LAP', 'LUONG_CHOT']) expect(ids(viewer([p]))).toContain('bang-luong');
    expect(ids({ ...viewer(['LUONG_XEM']), taiKhoanNgoai: true })).not.toContain('bang-luong');
    expect(payrollRights({ vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['LUONG_XEM'] }] }).vao).toBe(false);
  });

  it('nút theo trạng thái: người lập không chốt kỳ của mình; kỳ đã chốt lần nào thì không xóa; chưa có quyền lập thì không tính lại, trình', () => {
    const lap = payrollRights(viewer(['LUONG_LAP', 'LUONG_XEM']));
    const ktt = payrollRights(viewer(['LUONG_CHOT', 'LUONG_XEM'], 'u-ktt'));
    expect(periodActions({ trangThai: 'NHAP', nguoiLapId: 'u1', lanChot: 0 }, lap, 'u1')).toEqual(['TINH_LAI', 'TRINH', 'XOA']);
    expect(periodActions({ trangThai: 'NHAP', nguoiLapId: 'u1', lanChot: 1 }, lap, 'u1')).toEqual(['TINH_LAI', 'TRINH']);
    expect(periodActions({ trangThai: 'NHAP', nguoiLapId: 'u1', lanChot: 0 }, ktt, 'u-ktt')).toEqual([]);
    expect(periodActions({ trangThai: 'DA_DUYET', nguoiLapId: 'u-ktt', lanChot: 0 }, ktt, 'u-ktt')).toEqual([]);
    expect(periodActions({ trangThai: 'DA_DUYET', nguoiLapId: 'u1', lanChot: 0 }, ktt, 'u-ktt')).toEqual(['CHOT']);
    expect(periodActions({ trangThai: 'DA_CHOT', nguoiLapId: 'u1', lanChot: 1 }, ktt, 'u-ktt')).toEqual(['HUY_CHOT', 'DA_CHI']);
    expect(periodActions({ trangThai: 'DA_CHI', nguoiLapId: 'u1', lanChot: 1 }, ktt, 'u-ktt')).toEqual([]);
  });

  it('lấy gợi ý cả cột bỏ dòng của chính mình và ô đã lấy gợi ý; cộng tiền bằng BigInt, ô bị che làm tổng bị che', () => {
    const p = period();
    p.dong.push(line({ id: 'c', hoTen: 'Nhân viên C giả lập', khoan: [{ thanhPhanId: C_BH, soTien: '1050000', nguon: 'GOI_Y_CHUA_XAC_NHAN', goiY: '1050000', maQuyTac: null, phienBanQuyTac: null, daSuaTay: true, lyDoSua: null }] }));
    expect(suggestTargets(p.dong, C_BH).map((x) => x.hoTen)).toEqual(['Nhân viên A giả lập']);
    expect(suggestTargets(p.dong, C_LUONG)).toEqual([]);
    expect(sumMoney(['9007199254740993', '1'])).toBe('9007199254740994');
    expect(sumMoney(['1', null])).toBeNull();
    expect(parseDaysBp('21,5', 'Công')).toBe(215_000);
    expect(parseDaysBp('26', 'Công')).toBe(260_000);
    expect(() => parseDaysBp('21.5.1', 'Công')).toThrow(/Công phải là số ngày công/);
    expect(nextMonth('2036-12')).toBe('2037-01');
    expect(scopeLabel('CT')).toBe('Toàn công ty');
    expect(scopeLabel('DV:x', [{ id: 'x', name: 'Phòng giả lập' }])).toBe('Đơn vị Phòng giả lập');
    expect(groupChecks([{ loai: 'THUC_LINH_AM', nhanVienId: null, noiDung: 'a' }, { loai: 'THUC_LINH_AM', nhanVienId: null, noiDung: 'b' }]).map((g) => [g.ten, g.muc.length])).toEqual([['Thực lĩnh âm', 2]]);
  });

  it('tạm ứng: nút theo trạng thái; thành phần: ô không dùng của cách tính gửi null, tiền qua chuỗi số nguyên', () => {
    const lap = payrollRights(viewer(['LUONG_LAP']));
    expect(advanceActions({ trangThai: 'NHAP' }, lap)).toEqual(['SUA', 'TRINH', 'HUY']);
    expect(advanceActions({ trangThai: 'DA_TRU' }, lap)).toEqual([]);
    expect(advanceActions({ trangThai: 'CHO_DUYET' }, payrollRights(viewer(['LUONG_XEM'])))).toEqual(['DUYET', 'TU_CHOI']);
    const body = componentBody({ ...draftOf(null), ma: 'pc_an', ten: 'Phụ cấp ăn', cachTinh: 'THEO_CONG', soTien: '730.000', bieuThuc: 'X', maQuyTac: 'Y' });
    expect(body).toMatchObject({ ma: 'PC_AN', soTien: '730000', bieuThuc: null, maQuyTac: null, loaiGio: null, donViLamTron: '1' });
  });
});

describe('M19-10 màn hình một kỳ lương', () => {
  it('người không có LUONG_XEM: ô số tiền "Không được xem" trừ dòng của chính mình, không có ô sửa (kiểm thử M19 số 17)', async () => {
    mockServer({ '/api/toi': viewer(['LUONG_LAP']), '/api/don-vi': [], [`/api/bang-luong/${PID}`]: masked(period()) });
    render(<PayrollPeriodPage id={PID} tab="bang" />);
    expect((await screen.findAllByText('Bảng lương tháng 05/2036')).length).toBeGreaterThan(0);
    expect(screen.getByText(/Bạn không có quyền xem lương từng người/)).toBeTruthy();
    expect(screen.getByLabelText('Nhân viên A giả lập, Lương chính: Không được xem (Tính tự động)')).toBeTruthy();
    expect(screen.getByLabelText('Nhân viên B giả lập, Lương chính: 10.000.000 đồng (Tính tự động)')).toBeTruthy();
    expect(document.querySelectorAll('button.ui-o-sua')).toHaveLength(0);
    // Tổng bị che vì có ô bị che.
    const kpi = screen.getByText('Tổng thực lĩnh').closest('div')!;
    expect(within(kpi.parentElement!).getByText('Không được xem')).toBeTruthy();
  });

  it('người lập lương: dải thông báo pháp lý; sửa ô tính tự động phải có lý do; lấy gợi ý cả cột chỉ gửi dòng người khác', async () => {
    const { calls } = mockServer({
      '/api/toi': viewer(['LUONG_LAP', 'LUONG_XEM']),
      '/api/don-vi': [],
      [`/api/bang-luong/${PID}`]: period(),
      'PUT /api/bang-luong/*': period(),
    });
    render(<PayrollPeriodPage id={PID} tab="bang" />);
    expect(await screen.findByText('Các khoản bảo hiểm, thuế đang nhập tay hoặc theo gợi ý chưa được pháp chế xác nhận.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tính lại' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Trình duyệt' })).toBeTruthy();
    // Dòng của chính mình không có ô sửa.
    expect(screen.queryByRole('button', { name: /^Nhân viên B giả lập, Lương chính/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Nhân viên A giả lập, Lương chính/ }));
    const dialog = await screen.findByRole('dialog');
    const save = within(dialog).getByRole('button', { name: 'Lưu' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/Lý do sửa/), { target: { value: 'Điều chỉnh giả lập' } });
    fireEvent.change(within(dialog).getByLabelText('Số tiền (đồng)'), { target: { value: '9.500.000' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url === `/api/bang-luong/${PID}/dong/a/khoan/${C_LUONG}`)).toBe(true));
    const sent = calls.find((c) => c.method === 'PUT')!;
    expect(JSON.parse(String(sent.body))).toEqual({ soTien: '9500000', lyDo: 'Điều chỉnh giả lập' });
    // Lấy gợi ý cả cột bảo hiểm: một dòng (A), dòng B của chính mình bị bỏ.
    fireEvent.click(await screen.findByRole('button', { name: 'Lấy gợi ý cả cột Bảo hiểm người lao động (1)' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT' && c.url.endsWith(`/khoan/${C_BH}`))).toHaveLength(1));
    expect(calls.find((c) => c.url.endsWith(`/khoan/${C_BH}`))!.url).toBe(`/api/bang-luong/${PID}/dong/a/khoan/${C_BH}`);
    expect(screen.getAllByText(/gợi ý 1\.050\.000/).length).toBeGreaterThan(0);
  });

  it('trình bị chặn: hiện danh sách lỗi chặn máy chủ trả; thẻ Kiểm tra gom lỗi chặn, cảnh báo theo loại', async () => {
    const chan = [{ loai: 'THUC_LINH_AM', nhanVienId: 'nv-a', noiDung: 'NV-a — Nhân viên A giả lập: thực lĩnh âm.' }];
    mockServer({
      '/api/toi': viewer(['LUONG_LAP', 'LUONG_XEM']),
      '/api/don-vi': [],
      [`/api/bang-luong/${PID}`]: period(),
      [`POST /api/bang-luong/${PID}/trinh`]: () => ({ status: 409, body: { message: 'Kỳ lương còn lỗi chặn — chưa trình được.', chan, canhBao: [] } }),
      [`/api/bang-luong/${PID}/kiem-tra`]: { chan, canhBao: [{ loai: 'TAM_UNG_CHUA_TRU', nhanVienId: 'nv-b', noiDung: 'NV-b: tạm ứng chưa trừ.' }] },
    });
    render(<PayrollPeriodPage id={PID} tab="kiem-tra" />);
    expect(await screen.findByText('Lỗi chặn (1)')).toBeTruthy();
    expect(screen.getByText('Thực lĩnh âm (1)')).toBeTruthy();
    expect(screen.getByText('Tạm ứng đã duyệt chưa trừ (1)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Trình duyệt' }));
    expect(await screen.findByText('Kỳ lương còn lỗi chặn — chưa trình được.')).toBeTruthy();
    expect(screen.getAllByText('NV-a — Nhân viên A giả lập: thực lĩnh âm.').length).toBe(2);
  });

  it('thẻ Xuất: danh sách chuyển khoản chỉ kế toán trưởng và kỳ đã chốt; phiếu lương khi đã chốt; bảng tổng hợp cần quyền xem lương', async () => {
    mockServer({ '/api/toi': viewer(['LUONG_LAP', 'LUONG_XEM']), '/api/don-vi': [], [`/api/bang-luong/${PID}`]: period({ trangThai: 'DA_CHOT', lanChot: 1 }) });
    render(<PayrollPeriodPage id={PID} tab="xuat" />);
    const transfer = (await screen.findByRole('button', { name: 'Danh sách chuyển khoản (Excel)' })) as HTMLButtonElement;
    expect(transfer.disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Phiếu lương' }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: 'Bảng tổng hợp (Excel)' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('kế toán trưởng chốt kỳ đã duyệt qua hộp thoại; hủy chốt cần lý do', async () => {
    const { calls } = mockServer({
      '/api/toi': viewer(['LUONG_CHOT', 'LUONG_XEM'], 'u-ktt'),
      '/api/don-vi': [],
      [`/api/bang-luong/${PID}`]: period({ trangThai: 'DA_CHOT', lanChot: 1 }),
      [`POST /api/bang-luong/${PID}/huy-chot`]: period(),
    });
    render(<PayrollPeriodPage id={PID} tab="bang" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hủy chốt' }));
    const dialog = await screen.findByRole('dialog');
    const go = within(dialog).getByRole('button', { name: 'Hủy chốt' }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Lý do hủy chốt (bắt buộc)'), { target: { value: 'Sai phụ cấp (giả lập)' } });
    fireEvent.click(go);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/huy-chot'))).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.url.endsWith('/huy-chot'))!.body))).toEqual({ lyDo: 'Sai phụ cấp (giả lập)' });
  });
});

describe('M19-10 danh sách kỳ, tạm ứng, thành phần lương', () => {
  it('danh sách kỳ: tổng tiền bị che hiện "Không được xem"; người lập có khối lập kỳ', async () => {
    const { calls } = mockServer({
      '/api/toi': viewer(['LUONG_LAP']),
      '/api/don-vi': [{ id: 'dv1', code: 'PGL', name: 'Phòng giả lập' }],
      '/api/bang-luong': [{ ...period(), soNguoi: 12, tongThuNhap: null, tongThucLinh: null, tongCongTyDong: null }],
      'POST /api/bang-luong': { ...period(), id: 'moi' },
    });
    render(<PayrollPeriodsPage />);
    expect(await screen.findByText('05/2036')).toBeTruthy();
    expect(screen.getAllByText('Không được xem').length).toBe(3);
    const month = screen.getAllByLabelText('Tháng')[0] as HTMLInputElement;
    await waitFor(() => expect(month.value).toBe('2036-06'));
    fireEvent.change(screen.getByLabelText('Phạm vi'), { target: { value: 'dv1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập kỳ lương' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/bang-luong')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.body))).toEqual({ thang: '2036-06', donViId: 'dv1', ghiChu: null });
    await waitFor(() => expect(window.location.hash).toBe('#/nhan-su/luong/moi'));
  });

  it('tạm ứng: người lập thấy nút theo trạng thái; số tiền bị che hiện "Không được xem"', async () => {
    mockServer({
      '/api/toi': viewer(['LUONG_LAP']),
      '/api/tam-ung-luong': [
        { id: 't1', nhanVienId: 'nv-a', ma: 'NV-A', hoTen: 'Nhân viên A giả lập', ngay: '2036-05-10', soTien: null, lyDo: 'Ốm đau giả lập', truVaoThang: '2036-05', trangThai: 'NHAP', daTruVaoKy: null, nguoiLapId: 'u-ke-toan', yKien: null },
        { id: 't2', nhanVienId: 'nv-b', ma: 'NV-B', hoTen: 'Nhân viên B giả lập', ngay: '2036-04-10', soTien: null, lyDo: 'Việc riêng giả lập', truVaoThang: '2036-04', trangThai: 'DA_TRU', daTruVaoKy: PID, nguoiLapId: 'u-ke-toan', yKien: null },
      ],
    });
    render(<SalaryAdvancesPage />);
    expect(await screen.findByText('NV-A — Nhân viên A giả lập')).toBeTruthy();
    expect(screen.getAllByText('Không được xem')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Trình' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Sửa' })).toHaveLength(1);
    expect(within(screen.getByRole('table')).getByText('Đã trừ vào lương')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Lập tạm ứng' })).toBeTruthy();
  });

  it('thành phần lương: kế toán trưởng thêm, xem trước trên nhân viên mẫu gửi công dạng phần vạn và hiện kết quả', async () => {
    const { calls } = mockServer({
      '/api/toi': viewer(['LUONG_CHOT', 'LUONG_XEM'], 'u-ktt'),
      '/api/thanh-phan-luong': [{ id: C_LUONG, ma: 'LUONG', ten: 'Lương chính', loai: 'THU_NHAP', cachTinh: 'THEO_CONG', khoanHopDong: 'LUONG', soTien: null, loaiGio: null, bieuThuc: null, maQuyTac: null, phanQuyTac: null, chiuThue: true, tinhBaoHiem: true, thuTu: 10, lamTron: 'HALF_UP', donViLamTron: '1', dangDung: true, ghiChu: null }],
      'POST /api/thanh-phan-luong/xem-truoc': {
        khoan: [{ ma: 'PC_AN', ten: 'Phụ cấp ăn', loai: 'THU_NHAP', laBanNhap: true, soTien: '603846', nguon: 'TINH', goiY: null, ghiChu: null }],
        tongThuNhap: '603846', tongKhauTru: '0', thucLinh: '603846', congTyDong: '0', thongBaoPhapLy: null,
      },
    });
    render(<PayComponentsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm thành phần' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Mã/), { target: { value: 'pc_an' } });
    fireEvent.change(within(dialog).getByLabelText('Tên'), { target: { value: 'Phụ cấp ăn' } });
    fireEvent.change(within(dialog).getByLabelText('Cách tính'), { target: { value: 'THEO_CONG' } });
    fireEvent.change(within(dialog).getByLabelText('Số tiền một tháng đủ công (đồng)'), { target: { value: '730.000' } });
    fireEvent.change(within(dialog).getByLabelText('Công tính lương'), { target: { value: '21,5' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xem trước' }));
    expect(await within(dialog).findByText('Phụ cấp ăn (đang soạn)')).toBeTruthy();
    const sent = JSON.parse(String(calls.find((c) => c.url === '/api/thanh-phan-luong/xem-truoc')!.body));
    expect(sent.mau).toMatchObject({ luong: '10000000', congPhanVan: 215_000, congChuanPhanVan: 260_000 });
    expect(sent.thanhPhan).toMatchObject({ ma: 'PC_AN', cachTinh: 'THEO_CONG', soTien: '730000', id: null, thuTu: 20 });
    expect(within(dialog).getByText(/thực lĩnh 603\.846 đồng/)).toBeTruthy();
  });

  it('thành phần lương: người không phải kế toán trưởng không có nút thêm, sửa', async () => {
    mockServer({ '/api/toi': viewer(['LUONG_LAP']), '/api/thanh-phan-luong': [] });
    render(<PayComponentsPage />);
    expect(await screen.findByText('Chỉ kế toán trưởng sửa được thành phần lương.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Thêm thành phần' })).toBeNull();
  });
});
