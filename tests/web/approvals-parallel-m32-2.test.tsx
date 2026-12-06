// M32-2 (docs/67 mục 6.1, 6.2, 6.4): màn hình duyệt song song — khung Luồng duyệt hiện nhánh, hộp duyệt theo nhánh có việc kiểm, dòng nhánh ở
// Chờ tôi duyệt. Ai thuộc nhánh nào, nhánh nào còn chờ đều do máy chủ trả; giao diện chỉ hiện và kiểm trước cùng quy tắc với máy chủ. Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ApprovalFlow } from '../../app/web/src/approvals/ApprovalFlow';
import { BranchDecisionGate, draftResults } from '../../app/web/src/approvals/BranchDecision';
import { branchDecisionProblem, inboxLevelText, type ChecklistItem, type FlowBranch, type FlowRound, type InboxItem } from '../../app/web/src/approvals/model';
import { ApprovalInboxPage } from '../../app/web/src/pages/ApprovalInboxPage';
import { mockServer } from './helpers';

const CHECKS: ChecklistItem[] = [
  { ma: 'CONG_NO', noiDung: 'Công nợ nhà cung cấp', batBuoc: true, lienKet: 'CONG_NO_NCC' },
  { ma: 'HOA_DON', noiDung: 'Hóa đơn', batBuoc: true },
  { ma: 'KHAC', noiDung: 'Ghi chú khác', batBuoc: false },
];

const item = (change: Partial<InboxItem> = {}): InboxItem => ({
  id: 'r1', loai: 'DON_MUA', tenLoai: 'Đơn mua', chungTuId: 'o1', tieuDe: 'Đơn mua DM-0001 (giả lập)', duAnId: 'p1', maDuAn: 'DA-GL-01', tenDuAn: 'Dự án giả lập', soTien: '25000000',
  nguoiTrinh: { id: 'u2', hoTen: 'Phòng vật tư giả lập' }, trinhLuc: '2026-12-06T02:00:00.000Z', choTu: '2026-12-06T02:00:00.000Z', soGioCho: 3, cap: 2, tongCap: 3, cuaToi: true, thayCho: [],
  songSong: true, nhanh: [{ ma: 'PTC', ten: 'Phòng tài chính', cuaToi: true, viecKiem: CHECKS }], conNhanh: 2, tongNhanh: 2, moTaCap: 'Cấp 2/3 — nhánh Phòng tài chính (song song, còn 2/2 nhánh)', ...change,
});

const branch = (change: Partial<FlowBranch>): FlowBranch => ({ ma: 'A', ten: 'Nhánh', vaiTro: ['GIAM_DOC_DU_AN'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24, viecKiem: [], trangThai: 'CHO', buoc: [], dangCho: null, ...change });

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M32-2: hàm thuần', () => {
  it('kiểm việc kiểm như máy chủ: thiếu mục bắt buộc, "Không đạt" chỉ trả lại, "Không áp dụng" cần ghi chú, trả lại cần ý kiến, mục không bắt buộc để trống được', () => {
    expect(branchDecisionProblem(CHECKS, [{ ma: 'CONG_NO', ketQua: 'DAT' }], 'DUYET', '')).toBe('Chưa ghi kết quả mục bắt buộc: Hóa đơn.');
    expect(branchDecisionProblem(CHECKS, [{ ma: 'CONG_NO', ketQua: 'DAT' }, { ma: 'HOA_DON', ketQua: 'DAT' }], 'DUYET', '')).toBeNull();
    expect(branchDecisionProblem(CHECKS, [{ ma: 'CONG_NO', ketQua: 'KHONG_DAT' }, { ma: 'HOA_DON', ketQua: 'DAT' }], 'DUYET', '')).toContain('chỉ trả lại được');
    expect(branchDecisionProblem(CHECKS, [{ ma: 'CONG_NO', ketQua: 'KHONG_DAT' }], 'TRA_LAI', 'Sai công nợ')).toBeNull();
    expect(branchDecisionProblem(CHECKS, [], 'TRA_LAI', '  ')).toBe('Trả lại phải ghi ý kiến.');
    expect(branchDecisionProblem(CHECKS, [{ ma: 'CONG_NO', ketQua: 'KHONG_AP_DUNG' }, { ma: 'HOA_DON', ketQua: 'DAT' }], 'DUYET', '')).toContain('phải kèm ghi chú');
    expect(branchDecisionProblem(CHECKS, [{ ma: 'CONG_NO', ketQua: 'KHONG_AP_DUNG', ghiChu: 'Mua lẻ' }, { ma: 'HOA_DON', ketQua: 'DAT' }], 'DUYET', '')).toBeNull();
    expect(branchDecisionProblem([], [], 'DUYET', '')).toBeNull();
    expect(draftResults({ CONG_NO: { ketQua: 'DAT', ghiChu: ' ' }, KHAC: { ketQua: '', ghiChu: 'x' }, HOA_DON: { ketQua: 'KHONG_AP_DUNG', ghiChu: ' Mua lẻ ' } })).toEqual([
      { ma: 'CONG_NO', ketQua: 'DAT' },
      { ma: 'HOA_DON', ketQua: 'KHONG_AP_DUNG', ghiChu: 'Mua lẻ' },
    ]);
  });

  it('cột Cấp: cấp thường "k/n"; cấp song song ghi nhánh và còn x/y nhánh', () => {
    expect(inboxLevelText(item({ songSong: false }))).toBe('2/3');
    expect(inboxLevelText(item())).toBe('2/3 — nhánh Phòng tài chính (song song, còn 2/2 nhánh)');
  });
});

describe('M32-2: màn hình', () => {
  it('khung Luồng duyệt: cấp song song thành các thẻ nhánh, nhãn "song song", nhánh trả lại có ý kiến, xem việc kiểm', async () => {
    const round: FlowRound = {
      id: 'r1', loai: 'DON_MUA', tenLoai: 'Đơn mua', lan: 1, trangThai: 'TRA_LAI', capDangCho: null, bangHanMuc: { id: 'b1', phienBan: 2, macDinh: false, bac: 3 }, nguoiTrinh: { id: 'u2', hoTen: 'Phòng vật tư giả lập' },
      trinhLuc: '2026-12-06T02:00:00.000Z', ketThucLuc: '2026-12-06T05:00:00.000Z', lyDoHuy: null,
      cap: [
        { cap: 1, vaiTro: ['DOI_TRUONG'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24, buoc: [{ quyetDinh: 'DUYET', nguoi: { id: 'u3', hoTen: 'Đội trưởng giả lập' }, thayCho: null, yKien: null, luc: '2026-12-06T03:00:00.000Z' }], dangCho: null },
        {
          cap: 2, vaiTro: [], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24, buoc: [], dangCho: null, songSong: true,
          nhanh: [
            branch({ ma: 'KV', ten: 'PGĐ khu vực', trangThai: 'DA_DUYET', buoc: [{ quyetDinh: 'DUYET', nguoi: { id: 'u4', hoTen: 'Người duyệt thay giả lập' }, thayCho: { id: 'u5', hoTen: 'PGĐ khu vực giả lập' }, yKien: null, luc: '2026-12-06T04:00:00.000Z', nhanh: 'KV' }] }),
            branch({
              ma: 'PTC', ten: 'Phòng tài chính', vaiTro: ['KE_TOAN_TRUONG'], viecKiem: CHECKS, trangThai: 'TRA_LAI',
              buoc: [{ quyetDinh: 'TRA_LAI', nguoi: { id: 'u6', hoTen: 'Kế toán trưởng giả lập' }, thayCho: null, yKien: 'Hóa đơn sai mã số thuế', luc: '2026-12-06T05:00:00.000Z', nhanh: 'PTC', ketQuaKiem: [{ ma: 'CONG_NO', ketQua: 'DAT' }, { ma: 'HOA_DON', ketQua: 'KHONG_DAT', ghiChu: 'Sai MST' }] }],
            }),
          ],
        },
      ],
    };
    mockServer({ '/api/luong-duyet': { lanTrinh: [round] } });
    render(<ApprovalFlow loai="DON_MUA" chungTuId="o1" />);
    expect(await screen.findByText('song song')).toBeTruthy();
    const kv = screen.getByRole('group', { name: 'Nhánh PGĐ khu vực' });
    expect(kv.textContent).toContain('Đã duyệt');
    expect(kv.textContent).toContain('duyệt thay cho PGĐ khu vực giả lập');
    const ptc = screen.getByRole('group', { name: 'Nhánh Phòng tài chính' });
    expect(ptc.className).toContain('ui-the-nhanh-loi');
    expect(ptc.textContent).toContain('Trả lại');
    expect(ptc.textContent).toContain('Hóa đơn sai mã số thuế');
    expect(screen.getByText(/đã xong 1\/2 nhánh/)).toBeTruthy();
    fireEvent.click(within(ptc).getByRole('button', { name: 'Xem việc kiểm (3)' }));
    const list = within(ptc).getByRole('list', { name: 'Việc kiểm nhánh Phòng tài chính' });
    expect(list.textContent).toContain('Hóa đơn (bắt buộc): Không đạt “Sai MST”');
    expect(list.textContent).toContain('Ghi chú khác: chưa ghi');
    // Cấp thường vẫn hiện như cũ.
    expect(screen.getByText(/Cấp 1\/2: Đội trưởng|Cấp 1\/2: DOI_TRUONG/)).toBeTruthy();
  });

  it('hộp duyệt theo nhánh: nút Duyệt khóa đến khi đủ mục bắt buộc; "Không đạt" chỉ trả lại; gửi kèm mã nhánh và việc kiểm tới trang gốc', async () => {
    mockServer({ '/api/cho-toi-duyet': { tong: 1, cacLoai: [], muc: [item()] } });
    const send = vi.fn(async () => ({}));
    const onDone = vi.fn();
    render(
      <BranchDecisionGate loai="DON_MUA" chungTuId="o1" send={send} onDone={onDone}>
        <button type="button">Duyệt đơn</button>
      </BranchDecisionGate>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt / trả lại theo nhánh' }));
    expect(screen.queryByRole('button', { name: 'Duyệt đơn' })).toBeNull();
    const dialog = screen.getByRole('dialog');
    const approve = within(dialog).getByRole('button', { name: 'Duyệt nhánh Phòng tài chính' }) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    expect(dialog.textContent).toContain('Đối chiếu với công nợ nhà cung cấp');
    const group = (name: string) => within(dialog).getByRole('group', { name: new RegExp(`^${name}`) });
    fireEvent.click(within(group('Công nợ nhà cung cấp')).getByLabelText('Đạt'));
    expect(approve.disabled).toBe(true);
    fireEvent.click(within(group('Hóa đơn')).getByLabelText('Không đạt'));
    expect(approve.disabled).toBe(true);
    expect(dialog.textContent).toContain('chỉ trả lại được');
    // Trả lại không có ý kiến thì không gửi.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Trả lại' }));
    expect(send).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('alert').textContent).toContain('Trả lại phải ghi ý kiến.');
    // Đổi sang Đạt → duyệt được (mục không bắt buộc để trống).
    fireEvent.click(within(group('Hóa đơn')).getByLabelText('Đạt'));
    expect(approve.disabled).toBe(false);
    fireEvent.click(approve);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send).toHaveBeenCalledWith('DUYET', { nhanh: 'PTC', viecKiem: [{ ma: 'CONG_NO', ketQua: 'DAT' }, { ma: 'HOA_DON', ketQua: 'DAT' }] }, '');
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });

  it('trả lại theo nhánh gửi ý kiến; người thuộc hai nhánh chọn nhánh; cấp thường hoặc chứng từ khác thì giữ nút cũ', async () => {
    const two = item({ nhanh: [{ ma: 'KV', ten: 'PGĐ khu vực', cuaToi: true, viecKiem: [] }, { ma: 'PTC', ten: 'Phòng tài chính', cuaToi: true, viecKiem: CHECKS }] });
    mockServer({ '/api/cho-toi-duyet': { tong: 2, cacLoai: [], muc: [two, item({ id: 'r9', chungTuId: 'o9', songSong: false, nhanh: [] })] } });
    const send = vi.fn(async () => ({}));
    render(
      <>
        <BranchDecisionGate loai="DON_MUA" chungTuId="o1" send={send} onDone={() => undefined}>
          <button type="button">Duyệt đơn o1</button>
        </BranchDecisionGate>
        <BranchDecisionGate loai="DON_MUA" chungTuId="o9" send={send} onDone={() => undefined}>
          <button type="button">Duyệt đơn o9</button>
        </BranchDecisionGate>
      </>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt / trả lại theo nhánh' }));
    expect(screen.getByRole('button', { name: 'Duyệt đơn o9' })).toBeTruthy();
    const dialog = screen.getByRole('dialog');
    // Nhánh đầu không có việc kiểm → duyệt được ngay; đổi sang nhánh có việc kiểm thì phải ghi.
    expect((within(dialog).getByRole('button', { name: 'Duyệt nhánh PGĐ khu vực' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(within(dialog).getByLabelText('Duyệt với tư cách nhánh'), { target: { value: 'PTC' } });
    expect((within(dialog).getByRole('button', { name: 'Duyệt nhánh Phòng tài chính' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Ý kiến'), { target: { value: 'Thiếu hóa đơn (giả lập)' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Trả lại' }));
    await waitFor(() => expect(send).toHaveBeenCalledWith('TRA_LAI', { nhanh: 'PTC', viecKiem: [] }, 'Thiếu hóa đơn (giả lập)'));
  });

  it('hóa đơn nhà cung cấp (chỉ duyệt trả) không có nút Trả lại; lỗi máy chủ hiện trong hộp', async () => {
    mockServer({ '/api/cho-toi-duyet': { tong: 1, cacLoai: [], muc: [item({ loai: 'HOA_DON_NCC_TRA', chungTuId: 'h1', nhanh: [{ ma: 'KV', ten: 'PGĐ khu vực', cuaToi: true, viecKiem: [] }] })] } });
    const send = vi.fn(async () => {
      throw new Error('Hồ sơ đã bị trả lại ở nhánh Phòng tài chính.');
    });
    render(
      <BranchDecisionGate loai="HOA_DON_NCC_TRA" chungTuId="h1" canReturn={false} send={send} onDone={() => undefined}>
        <button type="button">Duyệt trả</button>
      </BranchDecisionGate>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt theo nhánh' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: 'Trả lại' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Duyệt nhánh PGĐ khu vực' }));
    expect((await within(dialog).findByRole('alert')).textContent).toContain('Hồ sơ đã bị trả lại ở nhánh Phòng tài chính.');
  });

  it('Chờ tôi duyệt: cột Cấp ghi nhánh và còn x/y nhánh', async () => {
    mockServer({ '/api/cho-toi-duyet': { tong: 1, cacLoai: [{ loai: 'DON_MUA', ten: 'Đơn mua' }], muc: [item({ conNhanh: 1 })] }, '/api/du-an': [] });
    render(<ApprovalInboxPage />);
    const table = await screen.findByRole('table', { name: 'Chứng từ đang chờ tôi duyệt' });
    expect(table.textContent).toContain('2/3 — nhánh Phòng tài chính (song song, còn 1/2 nhánh)');
  });
});
