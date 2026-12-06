// M31-9 (docs/64 mục 6.4, 6.7; kiểm thử M31 số 10 và số 15 — phần giao diện): thẻ Đánh giá trong hợp đồng giao thầu, bản đánh giá,
// huy hiệu và cảnh báo khi chọn bên B (không chặn), điểm đối tác và xu hướng, Quản trị → Đánh giá thầu phụ.
// QUY CHẾ NỘI BỘ CỦA 368, không phải quy định pháp luật (không có quy tắc PL nào ở đây). Dữ liệu giả lập tự soạn. Máy chủ (M31-8) tính điểm,
// chia trọng số và xếp loại; giao diện chỉ hiển thị, nên bài kiểm thử kiểm số máy chủ trả hiện đúng và nội dung gửi lên đúng.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ADMIN_MENU_PERMISSIONS, ADMIN_TAB_PERMISSION, visibleAdminTabs } from '../../app/web/src/admin/model';
import { AdminPage } from '../../app/web/src/pages/AdminPage';
import { ContractPage } from '../../app/web/src/pages/ContractPage';
import { ContractCreateForm } from '../../app/web/src/pages/CreateForms';
import {
  configPayload, configProblems, countsText, draftProblems, editPayload, gradeTone, lineDraft, parseCoefInput, parseScoreInput, parseWeightInput, scoreText, trendPoints, weightText,
  type EvalConfig, type EvalDetail, type EvalLine, type EvalSummary,
} from '../../app/web/src/quality/eval-model';
import { mockServer } from './helpers';

const ME = 'u-lap';
const OTHER = 'u-duyet';
const EVAL_ID = 'e1';

beforeEach(() => setToken('tok'));
afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const user = (id: string, quyen: string[]) => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen }], quyenCapRieng: [] });
const evaluator = user(ME, ['THAU_PHU_DANH_GIA', 'HOP_DONG_SUA']);
const approver = user(OTHER, ['THAU_PHU_DANH_GIA_XEM']);

const SUB_CONTRACT = {
  id: 'c1', projectId: 'p1', number: 'HĐTP-GL-01', title: 'Thầu phụ giả lập', direction: 'GIAO_THAU', signedDate: '2026-08-01T00:00:00.000Z', effectiveDate: null, value: '5000000000',
  vatRateBp: 800, durationDays: 200, paymentTerms: null, roundingMode: 'HALF_UP', roundingUnit: '1', regimeStatus: 'DA_XAC_NHAN',
  partyA: { name: 'Xây lắp 368 (giả lập)' }, partyB: { name: 'Thầu phụ giả lập' }, parentContract: { id: 'c0', number: 'HĐ-GL-01' }, subcontracts: [], parts: [],
  versions: [],
};
const MAIN_CONTRACT = { ...SUB_CONTRACT, id: 'c0', number: 'HĐ-GL-01', direction: 'NHAN_THAU', parentContract: null };

function summary(over: Partial<EvalSummary> = {}): EvalSummary {
  return {
    id: EVAL_ID, duAnId: 'p1', hopDongId: 'c1', soHopDong: 'HĐTP-GL-01', doiTacId: 'tp', loai: 'DINH_KY', ky: '2026-Q3', tuNgay: '2026-07-01', denNgay: '2026-09-30', phienBanCauHinh: 0,
    trangThai: 'NHAP', diemTong: null, xepLoai: null, nhanXet: null, deXuat: null, tuDong: false, lyDoTraLai: null, nguoiLapId: ME, nguoiTrinhId: null, ...over,
  };
}

function line(over: Partial<EvalLine> & Pick<EvalLine, 'id' | 'ma' | 'ten'>): EvalLine {
  return {
    nhom: 'CHAT_LUONG', kieu: 'TU_DONG', chiSo: 'NCR_DIEM', trongSoGoc: 3500, trongSoDung: 3500, coSoLieu: true, lyDoKhongCoSoLieu: null, soDem: { NHE: 2, QUA_HAN: 1 }, soBanGhi: 3,
    diemMayTinh: '4.00', diemDieuChinh: null, lyDoDieuChinh: null, biDieuChinh: false, diemNhapTay: null, diemDung: '4.00', ghiChu: null, ...over,
  };
}

/** Bản có một tiêu chí bị bỏ (an toàn chưa có số liệu): máy chủ đã chia lại trọng số 3500/3000/1500 → 4375/3750/1875. */
function detail(over: Partial<EvalDetail> = {}): EvalDetail {
  return {
    ...summary(),
    tenDoiTac: 'Thầu phụ giả lập',
    laSoChup: false,
    bangXepLoai: [{ ten: 'A', tuDiem: '4.50' }, { ten: 'B', tuDiem: '3.50' }, { ten: 'C', tuDiem: '2.50' }, { ten: 'D', tuDiem: '0.00' }],
    tieuChiBiBo: [{ ma: 'AN_TOAN', ten: 'An toàn', lyDo: 'Dự án chưa ghi nhận gì về an toàn trong kỳ' }],
    coDieuChinh: false,
    dong: [
      line({ id: 'l1', ma: 'CHAT_LUONG', ten: 'Chất lượng (NCR)', trongSoGoc: 3500, trongSoDung: 4375 }),
      line({ id: 'l2', ma: 'TIEN_DO', ten: 'Tiến độ (mốc hợp đồng)', nhom: 'TIEN_DO', chiSo: 'MOC_TRE_DIEM', trongSoGoc: 3000, trongSoDung: 3750, soDem: { SO_MOC_TRE: 1, SO_NGAY_TRE: 4 }, soBanGhi: 1, diemMayTinh: '4.30', diemDung: '4.30' }),
      line({ id: 'l3', ma: 'AN_TOAN', ten: 'An toàn', nhom: 'AN_TOAN', chiSo: 'AN_TOAN_DIEM', trongSoGoc: 2000, trongSoDung: 0, coSoLieu: false, lyDoKhongCoSoLieu: 'Dự án chưa ghi nhận gì về an toàn trong kỳ', soDem: null, soBanGhi: 0, diemMayTinh: null, diemDung: null }),
      line({ id: 'l4', ma: 'HO_SO', ten: 'Hồ sơ (đầy đủ, đúng hạn)', nhom: 'HO_SO', kieu: 'NHAP_TAY', chiSo: null, trongSoGoc: 1500, trongSoDung: 1875, soDem: null, soBanGhi: 0, diemMayTinh: null, diemDung: null }),
    ],
    ...over,
  };
}

const FLOW = { '/api/luong-duyet': { lanTrinh: [] } };
const type = (labelText: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(labelText), { target: { value } });
const sent = (server: ReturnType<typeof mockServer>, method: string, url: string) => {
  const call = server.calls.find((c) => c.method === method && c.url === url);
  return call ? (JSON.parse(String(call.body)) as Record<string, unknown>) : undefined;
};

// ------------------------------------------------------------ hàm thuần

describe('M31-9: hàm thuần của màn hình đánh giá thầu phụ', () => {
  it('M31 số 9, 10: điểm hiện dấu phẩy, trọng số phần vạn → phần trăm bằng số nguyên, đọc điểm và hệ số', () => {
    expect(scoreText('4.25')).toBe('4,25');
    expect(scoreText(null)).toBe('—');
    expect(weightText(3500)).toBe('35%');
    expect(weightText(4375)).toBe('43,75%');
    expect(weightText(3750)).toBe('37,5%');
    expect(weightText(1)).toBe('0,01%');
    expect(parseWeightInput('12,5')).toBe(1250);
    expect(parseWeightInput('35')).toBe(3500);
    expect(parseWeightInput('0')).toBeNull();
    expect(parseWeightInput('101')).toBeNull();
    expect(parseWeightInput('a')).toBeNull();
    expect(parseScoreInput('4,25')).toBe(425);
    expect(parseScoreInput('0,5')).toBeNull();
    expect(parseScoreInput('6')).toBeNull();
    expect(parseCoefInput('0,25')).toBe(25);
    expect(parseCoefInput('0')).toBe(0);
    expect(parseCoefInput('5,01')).toBeNull();
  });

  it('M31 số 10: màu huy hiệu theo vị trí trong bảng xếp loại (cao nhất xanh lá, thấp nhất đỏ), không có bảng thì A–D', () => {
    const table = [{ ten: 'A', tuDiem: 450 }, { ten: 'B', tuDiem: 350 }, { ten: 'C', tuDiem: 250 }, { ten: 'D', tuDiem: 0 }];
    expect(gradeTone('A', table)).toBe('dat');
    expect(gradeTone('B', table)).toBe('tin');
    expect(gradeTone('C', table)).toBe('cho');
    expect(gradeTone('D', table)).toBe('loi');
    expect(gradeTone('D')).toBe('loi');
    expect(gradeTone(null)).toBe('nhap');
    expect(countsText({ NHE: 2, QUA_HAN: 1, TRUNG_BINH: 0 })).toBe('2 NCR nhẹ, 1 NCR quá hạn chưa đóng');
    expect(countsText({ NHE: 0 })).toBe('Không có');
  });

  it('M31 số 10: xu hướng chỉ lấy bản đã duyệt, xếp từ cũ đến mới', () => {
    const rows = [
      summary({ id: 'a', ky: '2026-Q3', denNgay: '2026-09-30', trangThai: 'DA_DUYET', diemTong: '3.80', xepLoai: 'B' }),
      summary({ id: 'b', ky: '2026-Q2', denNgay: '2026-06-30', trangThai: 'DA_DUYET', diemTong: '4.60', xepLoai: 'A' }),
      summary({ id: 'c', ky: '2026-Q4', denNgay: '2026-12-31', trangThai: 'NHAP', diemTong: null }),
    ];
    expect(trendPoints(rows).map((p) => [p.label, p.value, p.grade])).toEqual([['2026-Q2', 460, 'A'], ['2026-Q3', 380, 'B']]);
  });

  it('M31 số 9: điều chỉnh không có lý do bị chặn ở máy khách; chỉ gửi dòng đã đổi; nhập tay nguyên 1–5', () => {
    const d = detail();
    const drafts = Object.fromEntries(d.dong.map((l) => [l.id, lineDraft(l)]));
    expect(draftProblems(d.dong, drafts)).toEqual([]);
    expect(editPayload(d, drafts, '', '').dong).toEqual([]);
    drafts.l1 = { ...drafts.l1!, diemDieuChinh: '3,5' };
    expect(draftProblems(d.dong, drafts)).toEqual(['Điều chỉnh điểm "Chất lượng (NCR)" phải ghi lý do.']);
    drafts.l1 = { ...drafts.l1!, lyDoDieuChinh: 'NCR do chủ đầu tư đổi bản vẽ' };
    drafts.l4 = { ...drafts.l4!, diemNhapTay: '3,5' };
    expect(draftProblems(d.dong, drafts)).toEqual(['Điểm nhập tay của "Hồ sơ (đầy đủ, đúng hạn)" phải là số nguyên từ 1 đến 5.']);
    drafts.l4 = { ...drafts.l4!, diemNhapTay: '4' };
    expect(editPayload(d, drafts, ' Làm tốt ', 'HOP_TAC_CO_DIEU_KIEN')).toEqual({
      nhanXet: 'Làm tốt',
      deXuat: 'HOP_TAC_CO_DIEU_KIEN',
      dong: [
        { dongId: 'l1', ghiChu: null, diemDieuChinh: '3.5', lyDoDieuChinh: 'NCR do chủ đầu tư đổi bản vẽ' },
        { dongId: 'l4', ghiChu: null, diemNhapTay: '4' },
      ],
    });
  });

  it('M31 số 9: kiểm cấu hình ở máy khách — tổng trọng số 100%, mã không trùng, xếp loại thấp nhất ≤ 1,00; nội dung gửi bỏ hệ số thừa', () => {
    const ok: EvalConfig = {
      ky: 'QUY', danhGiaKhiKetThuc: true, soBanGanNhat: 4, batBuocLyDoKhiChonLoaiThap: false,
      tieuChi: [
        { ma: 'CL', ten: 'Chất lượng', nhom: 'CHAT_LUONG', trongSoPhanVan: 6000, kieu: 'TU_DONG', chiSo: 'NCR_DIEM', quyDoi: { heSo: { NHE: 25, MOC: 99 } } },
        { ma: 'HS', ten: 'Hồ sơ', nhom: 'HO_SO', trongSoPhanVan: 4000, kieu: 'NHAP_TAY', chiSo: 'NCR_DIEM', quyDoi: { heSo: { NHE: 25 } } },
      ],
      xepLoai: [{ ten: 'A', tuDiem: 400 }, { ten: 'B', tuDiem: 0 }],
    };
    expect(configProblems(ok)).toEqual([]);
    const body = configPayload(ok, '2027-01-01');
    expect(body.tieuChi[0]!.quyDoi).toEqual({ heSo: { NHE: 25, TRUNG_BINH: 0, NGHIEM_TRONG: 0, QUA_HAN: 0, TRA_LAI: 0 } });
    expect(body.tieuChi[1]).toMatchObject({ kieu: 'NHAP_TAY', chiSo: null, quyDoi: null });
    const bad = { ...ok, tieuChi: [{ ...ok.tieuChi[0]!, trongSoPhanVan: 5000 }, { ...ok.tieuChi[0]!, trongSoPhanVan: 4000 }], xepLoai: [{ ten: 'A', tuDiem: 400 }, { ten: 'B', tuDiem: 200 }] };
    expect(configProblems(bad)).toEqual([
      'Tổng trọng số phải bằng 100%, hiện là 90%.',
      'Mã các tiêu chí không được trùng nhau.',
      'Xếp loại thấp nhất phải có điểm từ không quá 1,00 để mọi điểm đều có xếp loại.',
    ]);
  });
});

// ------------------------------------------------------------ thẻ Đánh giá trong hợp đồng

describe('M31-9: thẻ Đánh giá trong chi tiết hợp đồng giao thầu', () => {
  it('M31 số 10: chỉ hợp đồng giao thầu có thẻ Đánh giá; hợp đồng nhận thầu không có', async () => {
    mockServer({ '/api/toi': evaluator, '/api/hop-dong/c0': MAIN_CONTRACT });
    const first = render(<ContractPage id="c0" tab="thong-tin" />);
    await screen.findByRole('heading', { level: 1 });
    expect(within(screen.getByRole('navigation', { name: 'Các phần của hợp đồng' })).queryByRole('link', { name: 'Đánh giá' })).not.toBeInTheDocument();
    first.unmount();
    mockServer({ '/api/toi': evaluator, '/api/hop-dong/c1': SUB_CONTRACT });
    render(<ContractPage id="c1" tab="thong-tin" />);
    await screen.findByRole('heading', { level: 1 });
    expect(within(screen.getByRole('navigation', { name: 'Các phần của hợp đồng' })).getByRole('link', { name: 'Đánh giá' })).toHaveAttribute('href', '#/hop-dong/c1/danh-gia');
  });

  it('M31 số 10: danh sách bản theo kỳ có điểm, huy hiệu xếp loại kèm chữ, đề xuất; lập bản định kỳ gửi nhãn kỳ rồi mở bản vừa lập', async () => {
    const created = detail({ id: 'e2', ky: '2026-Q4' });
    const server = mockServer({
      ...FLOW,
      '/api/toi': evaluator,
      '/api/hop-dong/c1': SUB_CONTRACT,
      '/api/hop-dong/c1/danh-gia-thau-phu': [
        summary({ trangThai: 'DA_DUYET', diemTong: '3.85', xepLoai: 'B', deXuat: 'HOP_TAC_CO_DIEU_KIEN' }),
        summary({ id: 'e0', ky: '2026-Q2', tuNgay: '2026-04-01', denNgay: '2026-06-30', trangThai: 'NHAP', tuDong: true }),
      ],
      'POST /api/hop-dong/c1/danh-gia-thau-phu': created,
      '/api/danh-gia-thau-phu/e2': created,
    });
    render(<ContractPage id="c1" tab="danh-gia" />);
    const table = await screen.findByRole('table', { name: 'Các bản đánh giá của hợp đồng' });
    const rows = within(table).getAllByRole('row');
    expect(within(rows[1]!).getByText('Loại B')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('3,85')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Hợp tác có điều kiện')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('máy sinh nháp')).toBeInTheDocument();
    expect(screen.getByText(/không phải quy định pháp luật/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Lập bản đánh giá' }));
    type('Kỳ đánh giá', '2026-Q4');
    fireEvent.click(screen.getByRole('button', { name: 'Lập bản' }));
    await waitFor(() => expect(sent(server, 'POST', '/api/hop-dong/c1/danh-gia-thau-phu')).toEqual({ loai: 'DINH_KY', ky: '2026-Q4' }));
    expect(await screen.findByText('Kỳ')).toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'Tiêu chí của bản đánh giá' })).toBeInTheDocument();
  });

  it('M31 số 10: người không có quyền lập đánh giá không thấy nút Lập bản đánh giá', async () => {
    mockServer({ '/api/toi': approver, '/api/hop-dong/c1': SUB_CONTRACT, '/api/hop-dong/c1/danh-gia-thau-phu': [summary()] });
    render(<ContractPage id="c1" tab="danh-gia" />);
    await screen.findByRole('table', { name: 'Các bản đánh giá của hợp đồng' });
    expect(screen.queryByRole('button', { name: 'Lập bản đánh giá' })).not.toBeInTheDocument();
  });

  it('M31 số 9: bản đánh giá hiện trọng số gốc → dùng, tiêu chí bị bỏ ghi rõ lý do, số máy chủ trả không bị giao diện tính lại', async () => {
    mockServer({ ...FLOW, '/api/toi': evaluator, '/api/hop-dong/c1': SUB_CONTRACT, '/api/hop-dong/c1/danh-gia-thau-phu': [summary()], [`/api/danh-gia-thau-phu/${EVAL_ID}`]: detail() });
    render(<ContractPage id="c1" tab="danh-gia" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở bản 2026-Q3' }));
    const table = await screen.findByRole('table', { name: 'Tiêu chí của bản đánh giá' });
    const rowOf = (name: string) => within(table).getByText(name).closest('tr')!;
    expect(within(rowOf('Chất lượng (NCR)')).getByText(/35% → 43,75%/)).toBeInTheDocument();
    expect(within(rowOf('Tiến độ (mốc hợp đồng)')).getByText(/30% → 37,5%/)).toBeInTheDocument();
    expect(within(rowOf('Hồ sơ (đầy đủ, đúng hạn)')).getByText(/15% → 18,75%/)).toBeInTheDocument();
    const dropped = rowOf('An toàn');
    expect(within(dropped).getByText('Chưa có số liệu')).toBeInTheDocument();
    expect(within(dropped).getByText(/20% → bỏ \(0%\)/)).toBeInTheDocument();
    expect(screen.getByText(/Tiêu chí chưa có số liệu, bị bỏ và đã chia lại trọng số/).closest('.ui-thong-bao')).toHaveTextContent(/An toàn \(Dự án chưa ghi nhận gì về an toàn trong kỳ\)/);
    expect(within(rowOf('Chất lượng (NCR)')).getByText('2 NCR nhẹ, 1 NCR quá hạn chưa đóng')).toBeInTheDocument();
    // Bản nháp chưa đủ điểm: máy chủ chưa trả điểm tổng nên giao diện hiện gạch ngang, không tự cộng.
    expect(screen.getByText('Điểm tổng (thang 1–5)').closest('.ui-so-lieu')).toHaveTextContent('—');
  });

  it('M31 số 9: bấm số ra danh sách bản ghi nguồn; bản đã trình nói rõ là số đã chụp', async () => {
    const records = { chiSo: 'NCR_DIEM', laSoChup: true, soDem: { NHE: 2 }, banGhi: [
      { loai: 'NCR', id: 'n1', so: 'NCR-0001', moTa: 'Bê tông bệ trụ T1 thiếu chiều dày bảo vệ', nhom: 'MO_TRONG_KY', ngay: '2026-08-10', mucDo: 'NHE' },
      { loai: 'MOC_HOP_DONG', id: 'm1', so: 'MOC-02', moTa: 'Hoàn thành phần móng', nhom: 'MOC_TRE', ngay: '2026-09-05', soNgayTre: 4 },
    ] };
    mockServer({
      ...FLOW, '/api/toi': evaluator, '/api/hop-dong/c1': SUB_CONTRACT, '/api/hop-dong/c1/danh-gia-thau-phu': [summary({ trangThai: 'CHO_DUYET' })],
      [`/api/danh-gia-thau-phu/${EVAL_ID}`]: detail({ trangThai: 'CHO_DUYET', laSoChup: true, diemTong: '4.10', xepLoai: 'B', nguoiTrinhId: ME }),
      [`/api/danh-gia-thau-phu/${EVAL_ID}/dong/l1/ban-ghi`]: records,
    });
    render(<ContractPage id="c1" tab="danh-gia" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở bản 2026-Q3' }));
    expect(await screen.findByText('Loại B', { selector: '.ui-nhan' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Xem 3 bản ghi — Chất lượng (NCR)' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('NCR-0001')).toBeInTheDocument();
    expect(within(dialog).getByText('Mốc hợp đồng')).toBeInTheDocument();
    expect(within(dialog).getByText(/trễ 4 ngày/)).toBeInTheDocument();
    expect(within(dialog).getByText(/sửa số gốc sau đó không làm đổi bản đã trình/)).toBeInTheDocument();
  });

  it('M31 số 9: điều chỉnh điểm bắt buộc lý do (không gọi máy chủ khi thiếu), lưu gửi đúng nội dung, trình duyệt lưu rồi trình', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const server = mockServer({
      ...FLOW, '/api/toi': evaluator, '/api/hop-dong/c1': SUB_CONTRACT, '/api/hop-dong/c1/danh-gia-thau-phu': [summary()], [`/api/danh-gia-thau-phu/${EVAL_ID}`]: detail(),
      [`PUT /api/danh-gia-thau-phu/${EVAL_ID}`]: detail(),
      [`POST /api/danh-gia-thau-phu/${EVAL_ID}/trinh-duyet`]: detail({ trangThai: 'CHO_DUYET' }),
    });
    render(<ContractPage id="c1" tab="danh-gia" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở bản 2026-Q3' }));
    await screen.findByRole('table', { name: 'Tiêu chí của bản đánh giá' });
    // Tiêu chí tự động: có điểm điều chỉnh, không có ô nhập tay; tiêu chí nhập tay: ngược lại.
    expect(screen.queryByLabelText('Điểm nhập tay — Chất lượng (NCR)')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Điểm điều chỉnh — Hồ sơ (đầy đủ, đúng hạn)')).not.toBeInTheDocument();
    type('Điểm điều chỉnh — Chất lượng (NCR)', '3,5');
    type('Điểm nhập tay — Hồ sơ (đầy đủ, đúng hạn)', '4');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Điều chỉnh điểm "Chất lượng (NCR)" phải ghi lý do.');
    expect(server.calls.some((c) => c.method === 'PUT')).toBe(false);
    type('Lý do điều chỉnh — Chất lượng (NCR)', 'NCR do chủ đầu tư đổi bản vẽ');
    type('Nhận xét chung', 'Làm tốt, hồ sơ nộp trễ một lần');
    type('Đề xuất', 'HOP_TAC_CO_DIEU_KIEN');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
    await waitFor(() => expect(sent(server, 'PUT', `/api/danh-gia-thau-phu/${EVAL_ID}`)).toBeDefined());
    expect(sent(server, 'PUT', `/api/danh-gia-thau-phu/${EVAL_ID}`)).toEqual({
      nhanXet: 'Làm tốt, hồ sơ nộp trễ một lần',
      deXuat: 'HOP_TAC_CO_DIEU_KIEN',
      dong: [
        { dongId: 'l1', ghiChu: null, diemDieuChinh: '3.5', lyDoDieuChinh: 'NCR do chủ đầu tư đổi bản vẽ' },
        { dongId: 'l4', ghiChu: null, diemNhapTay: '4' },
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Trình duyệt' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === `/api/danh-gia-thau-phu/${EVAL_ID}/trinh-duyet`)).toBe(true));
  });

  it('M31 số 9: bản chờ duyệt — dòng bị điều chỉnh hiện cả điểm máy tính và lý do; người lập không thấy nút Duyệt; người khác duyệt và trả lại (bắt buộc lý do)', async () => {
    const adjusted = detail({
      trangThai: 'CHO_DUYET', laSoChup: true, diemTong: '3.90', xepLoai: 'B', coDieuChinh: true, nguoiLapId: ME, nguoiTrinhId: ME,
    });
    adjusted.dong[0] = line({ id: 'l1', ma: 'CHAT_LUONG', ten: 'Chất lượng (NCR)', trongSoGoc: 3500, trongSoDung: 4375, diemMayTinh: '4.00', diemDieuChinh: '3.50', biDieuChinh: true, lyDoDieuChinh: 'NCR do chủ đầu tư đổi bản vẽ', diemDung: '3.50' });
    const routes = {
      ...FLOW, '/api/hop-dong/c1': SUB_CONTRACT, '/api/hop-dong/c1/danh-gia-thau-phu': [summary({ trangThai: 'CHO_DUYET' })], [`/api/danh-gia-thau-phu/${EVAL_ID}`]: adjusted,
      [`POST /api/danh-gia-thau-phu/${EVAL_ID}/duyet`]: { ...adjusted, trangThai: 'DA_DUYET' },
      [`POST /api/danh-gia-thau-phu/${EVAL_ID}/tra-lai`]: { ...adjusted, trangThai: 'TRA_LAI' },
    };
    mockServer({ ...routes, '/api/toi': evaluator });
    const mine = render(<ContractPage id="c1" tab="danh-gia" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở bản 2026-Q3' }));
    expect(await screen.findByText('Đã điều chỉnh: 3,50')).toBeInTheDocument();
    expect(screen.getByText(/NCR do chủ đầu tư đổi bản vẽ/)).toBeInTheDocument();
    expect(screen.getByText(/Có dòng bị điều chỉnh điểm so với điểm máy tính/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Duyệt' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rút trình' })).toBeInTheDocument();
    expect(screen.getByText(/Người lập hoặc người trình không tự duyệt/)).toBeInTheDocument();
    mine.unmount();

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const server = mockServer({ ...routes, '/api/toi': approver });
    render(<ContractPage id="c1" tab="danh-gia" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở bản 2026-Q3' }));
    await screen.findByRole('table', { name: 'Tiêu chí của bản đánh giá' });
    fireEvent.click(screen.getByRole('button', { name: 'Trả lại' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Trả lại' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Phải ghi lý do trả lại.');
    expect(server.calls.some((c) => c.url.endsWith('/tra-lai'))).toBe(false);
    fireEvent.change(within(dialog).getByLabelText('Lý do trả lại'), { target: { value: 'Thiếu căn cứ điều chỉnh' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Trả lại' }));
    await waitFor(() => expect(sent(server, 'POST', `/api/danh-gia-thau-phu/${EVAL_ID}/tra-lai`)).toEqual({ lyDo: 'Thiếu căn cứ điều chỉnh' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === `/api/danh-gia-thau-phu/${EVAL_ID}/duyet`)).toBe(true));
  });

  it('M31 số 9: bản bị trả lại hiện lý do trả lại và sửa được như bản nháp', async () => {
    mockServer({
      ...FLOW, '/api/toi': evaluator, '/api/hop-dong/c1': SUB_CONTRACT, '/api/hop-dong/c1/danh-gia-thau-phu': [summary({ trangThai: 'TRA_LAI' })],
      [`/api/danh-gia-thau-phu/${EVAL_ID}`]: detail({ trangThai: 'TRA_LAI', lyDoTraLai: 'Thiếu căn cứ điều chỉnh' }),
    });
    render(<ContractPage id="c1" tab="danh-gia" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở bản 2026-Q3' }));
    expect(await screen.findByText('Thiếu căn cứ điều chỉnh')).toBeInTheDocument();
    expect(screen.getByLabelText('Điểm điều chỉnh — Chất lượng (NCR)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Trình duyệt' })).toBeInTheDocument();
  });
});

// ------------------------------------------------------------ huy hiệu khi chọn bên B

describe('M31-9: huy hiệu và cảnh báo khi chọn thầu phụ ở form hợp đồng giao thầu', () => {
  const partners = [
    { id: 'cdt', code: 'CDT-GL', name: 'Ban QLDA giả lập', roles: ['CHU_DAU_TU'] },
    { id: 'tp', code: 'TP-GL', name: 'Thầu phụ giả lập', roles: ['THAU_PHU'] },
  ];
  const props = { projectId: 'p1', bidPackages: [], contracts: [{ id: 'c0', number: 'HĐ-01', direction: 'NHAN_THAU' }] };
  const badge = {
    doiTacId: 'tp', chuaDanhGia: false, diem: '2.10', xepLoai: 'D', soBan: 3, ngayGanNhat: '2026-09-30', deXuatGanNhat: 'KHONG_HOP_TAC', laLoaiThap: true,
    canhBao: 'Lần đánh giá gần nhất (2026-09-30): xếp loại D, đề xuất không hợp tác. Điểm trung bình 3 bản gần nhất: 2.10 (D).', batBuocLyDoKhiChonLoaiThap: false,
  };

  it('M31 số 10: chọn bên nhận là thầu phụ xếp loại thấp hiện huy hiệu, điểm và khung cảnh báo vàng nhưng vẫn lập được hợp đồng', async () => {
    const server = mockServer({
      '/api/toi': evaluator, '/api/doi-tac': partners, '/api/thau-phu/goi-y': [badge],
      'POST /api/du-an/p1/hop-dong': { status: 201, body: { id: 'c-moi' } },
    });
    render(<ContractCreateForm {...props} />);
    await screen.findAllByRole('option', { name: 'TP-GL — Thầu phụ giả lập' });
    type('Chiều hợp đồng', 'GIAO_THAU');
    expect(server.calls.some((c) => c.url.startsWith('/api/thau-phu/goi-y'))).toBe(false);
    type('Bên nhận', 'tp');
    const hint = await screen.findByLabelText('Đánh giá nhà thầu phụ của bên B');
    expect(within(hint).getByText('Loại D')).toBeInTheDocument();
    expect(within(hint).getByText('2,10 điểm (3 bản)')).toBeInTheDocument();
    expect(within(hint).getByText('đề xuất: Không hợp tác')).toBeInTheDocument();
    expect(within(hint).getByRole('note')).toHaveTextContent('vẫn lập được hợp đồng');
    expect(server.calls.find((c) => c.url.startsWith('/api/thau-phu/goi-y'))?.url).toBe('/api/thau-phu/goi-y?doiTacIds=tp');
    // Không chặn: nút lập hợp đồng vẫn bấm được và chạy tới việc kiểm tra ô bắt buộc như thường.
    const submit = screen.getByRole('button', { name: 'Lập hợp đồng' });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần nhập');
  });

  it('M31 số 10: thầu phụ chưa có bản nào hiện "Chưa đánh giá", không có cảnh báo; hợp đồng nhận thầu không gọi gợi ý', async () => {
    const server = mockServer({
      '/api/toi': evaluator, '/api/doi-tac': partners,
      '/api/thau-phu/goi-y': [{ ...badge, chuaDanhGia: true, diem: null, xepLoai: null, soBan: 0, ngayGanNhat: null, deXuatGanNhat: null, laLoaiThap: false, canhBao: null }],
    });
    render(<ContractCreateForm {...props} />);
    await screen.findAllByRole('option', { name: 'TP-GL — Thầu phụ giả lập' });
    type('Chiều hợp đồng', 'NHAN_THAU');
    type('Bên nhận', 'tp');
    expect(server.calls.some((c) => c.url.startsWith('/api/thau-phu/goi-y'))).toBe(false);
    type('Chiều hợp đồng', 'GIAO_THAU');
    const hint = await screen.findByLabelText('Đánh giá nhà thầu phụ của bên B');
    expect(within(hint).getByText('Chưa đánh giá')).toBeInTheDocument();
    expect(within(hint).queryByRole('note')).not.toBeInTheDocument();
  });

  it('M31 số 10: người không có quyền xem điểm (máy chủ từ chối) không thấy khối gợi ý và vẫn lập được form', async () => {
    mockServer({ '/api/toi': evaluator, '/api/doi-tac': partners, '/api/thau-phu/goi-y': () => ({ status: 403, body: { message: 'Bạn không có quyền xem điểm đánh giá thầu phụ.' } }) });
    render(<ContractCreateForm {...props} />);
    await screen.findAllByRole('option', { name: 'TP-GL — Thầu phụ giả lập' });
    type('Chiều hợp đồng', 'GIAO_THAU');
    type('Bên nhận', 'tp');
    await waitFor(() => expect(screen.queryByLabelText('Đánh giá nhà thầu phụ của bên B')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Lập hợp đồng' })).toBeEnabled();
  });
});

// ------------------------------------------------------------ Quản trị

describe('M31-9: Quản trị → Đánh giá thầu phụ', () => {
  const BOARD = {
    hienHanh: {
      phienBan: 0, hieuLucTu: '2000-01-01', ky: 'QUY', danhGiaKhiKetThuc: true, soBanGanNhat: 4, batBuocLyDoKhiChonLoaiThap: false,
      tieuChi: [
        { ma: 'CHAT_LUONG', ten: 'Chất lượng (NCR)', nhom: 'CHAT_LUONG', trongSoPhanVan: 3500, kieu: 'TU_DONG', chiSo: 'NCR_DIEM', quyDoi: { heSo: { NHE: 25, TRUNG_BINH: 50, NGHIEM_TRONG: 150, QUA_HAN: 50, TRA_LAI: 0 } } },
        { ma: 'TIEN_DO', ten: 'Tiến độ (mốc hợp đồng)', nhom: 'TIEN_DO', trongSoPhanVan: 3000, kieu: 'TU_DONG', chiSo: 'MOC_TRE_DIEM', quyDoi: { heSo: { SO_MOC_TRE: 50, SO_NGAY_TRE: 5 } } },
        { ma: 'AN_TOAN', ten: 'An toàn', nhom: 'AN_TOAN', trongSoPhanVan: 2000, kieu: 'TU_DONG', chiSo: 'AN_TOAN_DIEM', quyDoi: { heSo: { TON_TAI_AN_TOAN: 50, SU_CO: 100 } } },
        { ma: 'HO_SO', ten: 'Hồ sơ (đầy đủ, đúng hạn)', nhom: 'HO_SO', trongSoPhanVan: 1500, kieu: 'NHAP_TAY', chiSo: null, quyDoi: null },
      ],
      xepLoai: [{ ten: 'A', tuDiem: 450 }, { ten: 'B', tuDiem: 350 }, { ten: 'C', tuDiem: 250 }, { ten: 'D', tuDiem: 0 }],
    },
    phienBan: [],
    ghiChu: 'Quy chế nội bộ của 368, không phải quy định pháp luật.',
  };
  const configurer = { id: 'u-ch', hoTen: 'Ban giám đốc giả lập', vaiTro: [{ vaiTro: 'BAN_GIAM_DOC', duAnId: null, quyen: ['THAU_PHU_DANH_GIA_CAU_HINH', 'THAU_PHU_DANH_GIA_XEM'] }], quyenCapRieng: [] };
  const viewer = { id: 'u-xem', hoTen: 'Giám đốc dự án giả lập', vaiTro: [{ vaiTro: 'GIAM_DOC_DU_AN', duAnId: 'p1', quyen: ['THAU_PHU_DANH_GIA_XEM'] }], quyenCapRieng: [] };

  it('M31 số 15: thẻ hiện cho người có quyền xem điểm ở ít nhất một dự án; người không có quyền thì không thấy; có trong quyền mở menu Quản trị', () => {
    expect(ADMIN_TAB_PERMISSION['danh-gia-thau-phu']).toBe('THAU_PHU_DANH_GIA_XEM');
    expect(visibleAdminTabs(viewer)).toContain('danh-gia-thau-phu');
    expect(visibleAdminTabs(configurer)).toContain('danh-gia-thau-phu');
    expect(visibleAdminTabs({ vaiTro: [{ vaiTro: 'THU_KHO', duAnId: 'p1', quyen: ['KHO_XEM'] }] })).not.toContain('danh-gia-thau-phu');
    expect(ADMIN_MENU_PERMISSIONS).toEqual(expect.arrayContaining(['THAU_PHU_DANH_GIA_XEM', 'THAU_PHU_DANH_GIA_CAU_HINH']));
  });

  it('M31 số 10: điểm đối tác — bảng huy hiệu, điểm, số bản; chưa đánh giá ghi rõ; xem chi tiết có xu hướng SVG và các bản', async () => {
    mockServer({
      '/api/toi': viewer,
      '/api/doi-tac': [{ id: 'tp1', code: 'TP-01', name: 'Thầu phụ A giả lập' }, { id: 'tp2', code: 'TP-02', name: 'Thầu phụ B giả lập' }],
      '/api/thau-phu/goi-y': [
        { doiTacId: 'tp1', chuaDanhGia: false, diem: '3.85', xepLoai: 'B', soBan: 2, ngayGanNhat: '2026-09-30', deXuatGanNhat: 'TIEP_TUC_HOP_TAC', laLoaiThap: false, canhBao: null, batBuocLyDoKhiChonLoaiThap: false },
        { doiTacId: 'tp2', chuaDanhGia: true, diem: null, xepLoai: null, soBan: 0, ngayGanNhat: null, deXuatGanNhat: null, laLoaiThap: false, canhBao: null, batBuocLyDoKhiChonLoaiThap: false },
      ],
      '/api/doi-tac/tp1/danh-gia-thau-phu': {
        doiTacId: 'tp1', tenDoiTac: 'Thầu phụ A giả lập', chuaDanhGia: false, diem: '3.85', xepLoai: 'B', soBan: 2, ngayGanNhat: '2026-09-30', deXuatGanNhat: 'TIEP_TUC_HOP_TAC', laLoaiThap: false, canhBao: null, batBuocLyDoKhiChonLoaiThap: false,
        ban: [
          summary({ id: 'x1', ky: '2026-Q2', denNgay: '2026-06-30', trangThai: 'DA_DUYET', diemTong: '3.60', xepLoai: 'B' }),
          summary({ id: 'x2', ky: '2026-Q3', denNgay: '2026-09-30', trangThai: 'DA_DUYET', diemTong: '4.10', xepLoai: 'B', deXuat: 'TIEP_TUC_HOP_TAC' }),
          summary({ id: 'x3', ky: '2026-Q4', denNgay: '2026-12-31', trangThai: 'NHAP' }),
        ],
      },
    });
    render(<AdminPage tab="danh-gia-thau-phu" />);
    const table = await screen.findByRole('table', { name: 'Điểm đánh giá của thầu phụ' });
    const a = within(table).getByText('Thầu phụ A giả lập').closest('tr')!;
    expect(within(a).getByText('Loại B')).toBeInTheDocument();
    expect(within(a).getByText('3,85')).toBeInTheDocument();
    expect(within(a).getByText('Tiếp tục hợp tác')).toBeInTheDocument();
    expect(within(within(table).getByText('Thầu phụ B giả lập').closest('tr')!).getByText('Chưa đánh giá')).toBeInTheDocument();
    // Người chỉ có quyền xem không thấy phần cấu hình ghi được: nút Lập phiên bản mới ở phần cấu hình bị ẩn.
    fireEvent.click(within(a).getByRole('button', { name: 'Xem đánh giá Thầu phụ A giả lập' }));
    const chart = await screen.findByRole('img', { name: /Xu hướng điểm đánh giá: 2026-Q2 3,60; 2026-Q3 4,10/ });
    expect(chart.tagName.toLowerCase()).toBe('svg');
    expect(screen.getByText(/2026-Q2 3,60 loại B → 2026-Q3 4,10 loại B/)).toBeInTheDocument();
    const list = screen.getByRole('table', { name: 'Các bản đánh giá của thầu phụ' });
    expect(within(list).getAllByRole('row')).toHaveLength(4);
    expect(within(list).getAllByRole('link', { name: 'HĐTP-GL-01' })[0]).toHaveAttribute('href', '#/hop-dong/c1/danh-gia');
  });

  it('M31 số 15: người chỉ có quyền xem điểm thấy cấu hình hiện hành nhưng không có nút lập phiên bản mới hay sinh bản nháp', async () => {
    mockServer({ '/api/toi': viewer, '/api/doi-tac': [], '/api/cau-hinh/danh-gia-thau-phu': BOARD });
    render(<AdminPage tab="danh-gia-thau-phu" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cấu hình đánh giá' }));
    expect(await screen.findByText(/Cấu hình đang hiệu lực — phiên bản mặc định/)).toBeInTheDocument();
    expect(screen.getByText(/Đang dùng bộ mặc định do phần mềm đặt để chạy thử, chưa phải quy chế của 368/)).toBeInTheDocument();
    expect(screen.getByText('35%')).toBeInTheDocument();
    expect(screen.getByText(/A từ 4,50 · B từ 3,50 · C từ 2,50 · D từ 0,00/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lập phiên bản mới' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sinh bản nháp kỳ vừa qua' })).not.toBeInTheDocument();
  });

  it('M31 số 9: lập phiên bản cấu hình mới — tổng trọng số khác 100% bị chặn ở máy khách, hợp lệ thì gửi trọng số phần vạn và hệ số phần trăm điểm', async () => {
    const server = mockServer({
      '/api/toi': configurer, '/api/doi-tac': [], '/api/cau-hinh/danh-gia-thau-phu': BOARD,
      'PUT /api/cau-hinh/danh-gia-thau-phu': { ...BOARD.hienHanh, phienBan: 1, hieuLucTu: '2027-01-01' },
      'POST /api/thau-phu/danh-gia/sinh-nhap': { ky: '2026-Q4', soHopDong: 3, daSinh: 2, canLapKetThuc: ['c9'] },
    });
    render(<AdminPage tab="danh-gia-thau-phu" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cấu hình đánh giá' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Sinh bản nháp kỳ vừa qua' }));
    expect(await screen.findByText(/Kỳ 2026-Q4: 3 hợp đồng còn hiệu lực, đã sinh 2 bản nháp mới, 1 hợp đồng cần lập bản khi kết thúc/)).toBeInTheDocument();
    expect(sent(server, 'POST', '/api/thau-phu/danh-gia/sinh-nhap')).toEqual({});

    fireEvent.click(screen.getByRole('button', { name: 'Lập phiên bản mới' }));
    const form = await screen.findByRole('form', { name: 'Cấu hình đánh giá thầu phụ' });
    expect(within(form).getByText('Tổng trọng số: 100%')).toBeInTheDocument();
    type('Có hiệu lực từ ngày', '2027-01-01');
    type('Trọng số tiêu chí 4 (%)', '25');
    expect(within(form).getByText('Tổng trọng số: 110%')).toBeInTheDocument();
    fireEvent.click(within(form).getByRole('button', { name: 'Lưu phiên bản mới' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('Tổng trọng số phải bằng 100%, hiện là 110%.');
    expect(server.calls.some((c) => c.method === 'PUT')).toBe(false);

    type('Trọng số tiêu chí 4 (%)', '15');
    type('Trừ điểm mỗi NCR nhẹ (tiêu chí 1)', '0,3');
    type('Tên xếp loại 1', 'A+');
    fireEvent.click(within(form).getByRole('button', { name: 'Lưu phiên bản mới' }));
    await waitFor(() => expect(sent(server, 'PUT', '/api/cau-hinh/danh-gia-thau-phu')).toBeDefined());
    const body = sent(server, 'PUT', '/api/cau-hinh/danh-gia-thau-phu') as ReturnType<typeof configPayload>;
    expect(body.hieuLucTu).toBe('2027-01-01');
    expect(body.tieuChi.map((t) => t.trongSoPhanVan)).toEqual([3500, 3000, 2000, 1500]);
    expect(body.tieuChi[0]!.quyDoi).toEqual({ heSo: { NHE: 30, TRUNG_BINH: 50, NGHIEM_TRONG: 150, QUA_HAN: 50, TRA_LAI: 0 } });
    expect(body.tieuChi[3]).toMatchObject({ kieu: 'NHAP_TAY', chiSo: null, quyDoi: null });
    expect(body.xepLoai[0]).toEqual({ ten: 'A+', tuDiem: 450 });
    // Số nguyên khắp nơi: không có số thực nào bị gửi lên.
    expect(JSON.stringify(body)).not.toMatch(/\d\.\d/);
  });
});

describe('M31-9: kiểu dáng', () => {
  it('M31 số 15: tệp kiểu của màn hình chỉ dùng biến màu của theme.css, không có màu viết cứng; bảng cuộn trong khung riêng nên trang không tràn ngang', () => {
    const css = readFileSync(join(__dirname, '../../app/web/src/quality/eval.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\brgba?\(/);
    expect(css).toMatch(/var\(--/);
    expect(css).not.toMatch(/\bwidth:\s*\d{4,}px/);
    const main = readFileSync(join(__dirname, '../../app/web/src/main.tsx'), 'utf8');
    expect(main).toContain("import './quality/eval.css';");
  });
});
