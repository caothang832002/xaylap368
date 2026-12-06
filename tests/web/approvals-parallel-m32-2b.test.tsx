// M32-2b (docs/67 mục 3.1, 4.1 điểm 8, 6.3; docs/51 ghi chú 9.24 điểm 5): phần còn lại của màn hình duyệt song song —
// soạn cấp kiểu Thường/Song song ở Cấu hình hạn mức (bảng nhánh thêm, xóa, đổi thứ tự; bảng việc kiểm của nhánh), xem trước hiện nhánh và
// người duyệt được từng nhánh, cảnh báo nhánh không ai giữ (không chặn); form "Duyệt theo số lượng từng dòng" của đề xuất vật tư qua hộp nhánh.
// Máy chủ vẫn là nơi kiểm bảng và quyền duyệt (kiểm thử máy chủ M32-1). Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import type { InboxItem } from '../../app/web/src/approvals/model';
import {
  branchText,
  draftFromTiers,
  emptyLevel,
  levelText,
  moveItem,
  policyPayload,
  switchLevelKind,
  type Branch,
  type PolicyList,
  type Tier,
} from '../../app/web/src/approvals/settings-model';
import { ApprovalPoliciesPage } from '../../app/web/src/pages/ApprovalPoliciesPage';
import { RequisitionApproveForm } from '../../app/web/src/pages/StockMore';
import type { Requisition } from '../../app/web/src/stock/model';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[], duAnId: string | null = null) => ({ vaiTro, duAnId, quyen });
const ADMIN = { id: 'u-admin', hoTen: 'Quản trị giả lập', vaiTro: [role('QUAN_TRI', ['HAN_MUC_CAU_HINH'])], quyenCapRieng: [] };
const PROJECTS = [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án giả lập' }];
const lvl = (cap: number, vaiTro: string[], extra: object = {}) => ({ cap, vaiTro, phamVi: 'THEO_DU_AN' as const, cach: 'MOT_NGUOI' as const, soGioNhac: 24, ...extra });
const PTC: Branch = { ma: 'PTC', ten: 'Phòng tài chính', vaiTro: ['KE_TOAN_TRUONG'], phamVi: 'TOAN_CONG_TY', cach: 'MOT_NGUOI', soGioNhac: 24, viecKiem: [{ ma: 'CONG_NO', noiDung: 'Đối chiếu công nợ', batBuoc: true, lienKet: 'CONG_NO_NCC' }, { ma: 'HOA_DON', noiDung: 'Hóa đơn', batBuoc: false }] };
const KV: Branch = { ma: 'PGD_KV', ten: 'Phó giám đốc khu vực', vaiTro: ['BAN_GIAM_DOC'], phamVi: 'TOAN_CONG_TY', cach: 'MOT_NGUOI', soGioNhac: 48, viecKiem: [] };
const PARALLEL_TIERS: Tier[] = [
  { bac: 1, dieuKien: [{ loai: 'SO_TIEN', den: '20000000' }], cap: [lvl(1, ['GIAM_DOC_DU_AN'])] },
  { bac: 2, dieuKien: [], cap: [lvl(1, ['GIAM_DOC_DU_AN']), lvl(2, [], { nhanh: [KV, PTC] })] },
];
const policyList = (bac: Tier[]): PolicyList => ({
  ghiChu: 'Mặc định do phần mềm đặt để giữ cách duyệt hiện có, chưa phải quy chế của 368.',
  loai: [{ loai: 'DON_MUA', tenLoai: 'Đơn mua', soTien: 'SAU_THUE', dangDungMacDinh: true, macDinh: { ghiChu: 'Mặc định do phần mềm đặt, chưa phải quy chế của 368.', bac }, phienBan: [] }],
});
const sent = (calls: { method: string; url: string; body: unknown }[], method: string, url: string) => calls.filter((c) => c.method === method && c.url === url).map((c) => JSON.parse(String(c.body ?? '{}')));

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M32-2b: hàm thuần soạn cấp song song', () => {
  it('câu đọc cấp song song và nhánh; bảng có nhánh → bản nháp → nội dung gửi giữ nguyên nhánh, việc kiểm, số liệu đọc sẵn', () => {
    expect(branchText(PTC)).toBe('Phòng tài chính (Kế toán trưởng — người có vai trò toàn công ty, một người, nhắc sau 24 giờ; 2 mục việc kiểm)');
    expect(levelText(lvl(2, [], { nhanh: [KV, PTC] }))).toMatch(/^Cấp 2: song song 2 nhánh, mọi nhánh duyệt mới sang cấp sau — Phó giám đốc khu vực \(.*\) ∥ Phòng tài chính \(/);
    const draft = draftFromTiers(PARALLEL_TIERS, '2026-12-10');
    expect(draft.bac[1]!.cap[0]!.kieu).toBe('THUONG');
    expect(draft.bac[1]!.cap[1]!.kieu).toBe('SONG_SONG');
    expect(draft.bac[1]!.cap[1]!.nhanh[1]!.viecKiem[0]).toEqual({ ma: 'CONG_NO', noiDung: 'Đối chiếu công nợ', batBuoc: true, lienKet: 'CONG_NO_NCC' });
    const body = policyPayload(draft);
    expect(body.bac[0]!.cap[0]).toEqual({ vaiTro: ['GIAM_DOC_DU_AN'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24 }); // cấp thường không đổi
    expect(body.bac[1]!.cap[1]).toEqual({
      vaiTro: [], phamVi: 'TOAN_CONG_TY', cach: 'MOT_NGUOI', soGioNhac: 48,
      nhanh: [
        { ma: 'PGD_KV', ten: 'Phó giám đốc khu vực', vaiTro: ['BAN_GIAM_DOC'], phamVi: 'TOAN_CONG_TY', cach: 'MOT_NGUOI', soGioNhac: 48, viecKiem: [] },
        { ma: 'PTC', ten: 'Phòng tài chính', vaiTro: ['KE_TOAN_TRUONG'], phamVi: 'TOAN_CONG_TY', cach: 'MOT_NGUOI', soGioNhac: 24, viecKiem: [{ ma: 'CONG_NO', noiDung: 'Đối chiếu công nợ', batBuoc: true, lienKet: 'CONG_NO_NCC' }, { ma: 'HOA_DON', noiDung: 'Hóa đơn', batBuoc: false }] },
      ],
    });
  });

  it('kiểm trước cùng quy tắc máy chủ: ít hơn 2 nhánh, mã sai hoặc trùng, nhánh thiếu tên hoặc vai trò, việc kiểm thiếu nội dung hoặc trùng mã', () => {
    const base = () => draftFromTiers(PARALLEL_TIERS, '2026-12-10');
    const withLevel = (change: (l: ReturnType<typeof base>['bac'][number]['cap'][number]) => void) => {
      const d = base();
      change(d.bac[1]!.cap[1]!);
      return () => policyPayload(d);
    };
    expect(withLevel((l) => (l.nhanh = l.nhanh.slice(0, 1)))).toThrow('Bậc 2, cấp 2: cấp song song cần ít nhất 2 nhánh.');
    expect(withLevel((l) => (l.nhanh[1]!.ma = 'pgd kv'))).toThrow('Bậc 2, cấp 2, nhánh 2: mã nhánh chỉ gồm chữ in hoa, số, gạch dưới, tối đa 20 ký tự.');
    expect(withLevel((l) => (l.nhanh[1]!.ma = 'PGD_KV'))).toThrow('Bậc 2, cấp 2, nhánh 2: mã nhánh "PGD_KV" bị trùng.');
    expect(withLevel((l) => (l.nhanh[0]!.ten = ' '))).toThrow('Bậc 2, cấp 2, nhánh 1: phải ghi tên nhánh.');
    expect(withLevel((l) => (l.nhanh[0]!.vaiTro = []))).toThrow('Bậc 2, cấp 2, nhánh 1: phải chọn ít nhất một vai trò.');
    expect(withLevel((l) => (l.nhanh[1]!.viecKiem[1]!.noiDung = ''))).toThrow('Bậc 2, cấp 2, nhánh 2, việc kiểm 2: phải ghi nội dung việc kiểm.');
    expect(withLevel((l) => (l.nhanh[1]!.viecKiem[1]!.ma = 'CONG_NO'))).toThrow('Bậc 2, cấp 2, nhánh 2, việc kiểm 2: mã "CONG_NO" bị trùng.');
    // Nhánh theo trưởng đơn vị không cần vai trò.
    const d = base();
    d.bac[1]!.cap[1]!.nhanh[0]!.nguoiDuyet = 'TRUONG_DON_VI_NHAN_VIEN';
    d.bac[1]!.cap[1]!.nhanh[0]!.vaiTro = [];
    expect((policyPayload(d).bac[1]!.cap[1] as { nhanh: unknown[] }).nhanh[0]).toEqual({ ma: 'PGD_KV', ten: 'Phó giám đốc khu vực', nguoiDuyet: 'TRUONG_DON_VI_NHAN_VIEN', phamVi: 'TOAN_CONG_TY', cach: 'MOT_NGUOI', soGioNhac: 48, viecKiem: [] });
  });

  it('đổi kiểu cấp: sang song song tạo sẵn 2 nhánh (nhánh 1 lấy vai trò của cấp), về thường giữ vai trò; đổi thứ tự trong danh sách', () => {
    const parallel = switchLevelKind(emptyLevel(), 'SONG_SONG');
    expect(parallel.kieu).toBe('SONG_SONG');
    expect(parallel.nhanh.map((b) => [b.ma, b.vaiTro])).toEqual([['NHANH_1', ['GIAM_DOC_DU_AN']], ['NHANH_2', []]]);
    expect(switchLevelKind(parallel, 'THUONG')).toMatchObject({ kieu: 'THUONG', vaiTro: ['GIAM_DOC_DU_AN'] });
    expect(moveItem(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
  });
});

describe('M32-2b: màn hình Cấu hình hạn mức', () => {
  it('bảng đang áp dụng hiện cấp song song; soạn cấp song song: thêm nhánh, việc kiểm có số liệu đọc sẵn, đổi thứ tự, bỏ nhánh — gửi đúng nội dung', async () => {
    const { calls } = mockServer({
      '/api/toi': ADMIN,
      '/api/han-muc': policyList([{ bac: 1, dieuKien: [], cap: [lvl(1, ['GIAM_DOC_DU_AN'])] }]),
      '/api/du-an': PROJECTS,
      'POST /api/han-muc': () => ({ status: 201, body: {} }),
    });
    render(<ApprovalPoliciesPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lập phiên bản mới' }));
    const dialog = await screen.findByRole('dialog', { name: 'Lập phiên bản bảng hạn mức — Đơn mua' });
    fireEvent.change(within(dialog).getByLabelText('Hiệu lực từ ngày'), { target: { value: '2026-12-10' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm cấp — bậc 1' }));
    fireEvent.change(within(dialog).getByLabelText('Bậc 1, cấp 2: kiểu cấp'), { target: { value: 'SONG_SONG' } });
    const branches = within(dialog).getByRole('group', { name: 'Bậc 1, cấp 2: các nhánh song song' });
    expect(within(branches).getAllByRole('group', { name: /^Bậc 1, cấp 2, nhánh \d$/ })).toHaveLength(2);
    // Hai nhánh là tối thiểu: chưa bỏ được.
    expect(within(branches).getByRole('button', { name: 'Bỏ bậc 1, cấp 2, nhánh 1' })).toBeDisabled();

    // Nhánh 1: Ban giám đốc (đổi vai trò mặc định lấy từ cấp), mã PGD_KV.
    fireEvent.change(within(branches).getByLabelText('Bậc 1, cấp 2, nhánh 1: mã nhánh'), { target: { value: 'pgd_kv' } });
    fireEvent.change(within(branches).getByLabelText('Bậc 1, cấp 2, nhánh 1: tên nhánh'), { target: { value: 'Phó giám đốc khu vực' } });
    const roles1 = within(branches).getByRole('group', { name: 'Bậc 1, cấp 2, nhánh 1: vai trò được duyệt' });
    fireEvent.click(within(roles1).getByRole('checkbox', { name: 'Giám đốc dự án' }));
    fireEvent.click(within(roles1).getByRole('checkbox', { name: 'Ban giám đốc' }));
    // Nhánh 2: Kế toán trưởng toàn công ty, hai mục việc kiểm; mục 1 gắn công nợ nhà cung cấp, mục 2 không bắt buộc.
    fireEvent.change(within(branches).getByLabelText('Bậc 1, cấp 2, nhánh 2: mã nhánh'), { target: { value: 'PTC' } });
    fireEvent.change(within(branches).getByLabelText('Bậc 1, cấp 2, nhánh 2: tên nhánh'), { target: { value: 'Phòng tài chính' } });
    fireEvent.click(within(within(branches).getByRole('group', { name: 'Bậc 1, cấp 2, nhánh 2: vai trò được duyệt' })).getByRole('checkbox', { name: 'Kế toán trưởng' }));
    fireEvent.change(within(branches).getByLabelText('Bậc 1, cấp 2, nhánh 2: phạm vi vai trò'), { target: { value: 'TOAN_CONG_TY' } });
    fireEvent.click(within(branches).getByRole('button', { name: 'Thêm việc kiểm — bậc 1, cấp 2, nhánh 2' }));
    fireEvent.click(within(branches).getByRole('button', { name: 'Thêm việc kiểm — bậc 1, cấp 2, nhánh 2' }));
    fireEvent.change(within(branches).getByLabelText('Bậc 1, cấp 2, nhánh 2, việc kiểm 1: nội dung'), { target: { value: 'Đối chiếu công nợ nhà cung cấp' } });
    fireEvent.change(within(branches).getByLabelText('Bậc 1, cấp 2, nhánh 2, việc kiểm 1: số liệu đọc sẵn'), { target: { value: 'CONG_NO_NCC' } });
    fireEvent.change(within(branches).getByLabelText('Bậc 1, cấp 2, nhánh 2, việc kiểm 2: mã'), { target: { value: 'hoa_don' } });
    fireEvent.change(within(branches).getByLabelText('Bậc 1, cấp 2, nhánh 2, việc kiểm 2: nội dung'), { target: { value: 'Hóa đơn đúng nội dung' } });
    fireEvent.click(within(branches).getByRole('checkbox', { name: 'Bắt buộc (bậc 1, cấp 2, nhánh 2, việc kiểm 2)' }));
    // Đưa mục 2 lên đầu.
    fireEvent.click(within(branches).getByRole('button', { name: 'Đưa lên — Bậc 1, cấp 2, nhánh 2, việc kiểm 2' }));
    // Thêm nhánh 3 rồi bỏ; đưa nhánh 2 (PTC) lên đầu.
    fireEvent.click(within(branches).getByRole('button', { name: 'Thêm nhánh — bậc 1, cấp 2' }));
    expect(within(branches).getAllByRole('group', { name: /^Bậc 1, cấp 2, nhánh \d$/ })).toHaveLength(3);
    fireEvent.click(within(branches).getByRole('button', { name: 'Bỏ bậc 1, cấp 2, nhánh 3' }));
    fireEvent.click(within(branches).getByRole('button', { name: 'Đưa lên — Bậc 1, cấp 2, nhánh 2' }));

    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu nháp' }));
    await waitFor(() => expect(sent(calls, 'POST', '/api/han-muc')).toHaveLength(1));
    const body = sent(calls, 'POST', '/api/han-muc')[0];
    expect(body.bac[0].cap[0]).toEqual({ vaiTro: ['GIAM_DOC_DU_AN'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24 });
    expect(body.bac[0].cap[1]).toEqual({
      vaiTro: [], phamVi: 'TOAN_CONG_TY', cach: 'MOT_NGUOI', soGioNhac: 24,
      nhanh: [
        { ma: 'PTC', ten: 'Phòng tài chính', vaiTro: ['KE_TOAN_TRUONG'], phamVi: 'TOAN_CONG_TY', cach: 'MOT_NGUOI', soGioNhac: 24, viecKiem: [
          { ma: 'HOA_DON', noiDung: 'Hóa đơn đúng nội dung', batBuoc: false },
          { ma: 'KIEM_1', noiDung: 'Đối chiếu công nợ nhà cung cấp', batBuoc: true, lienKet: 'CONG_NO_NCC' },
        ] },
        { ma: 'PGD_KV', ten: 'Phó giám đốc khu vực', vaiTro: ['BAN_GIAM_DOC'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24, viecKiem: [] },
      ],
    });
  });

  it('lỗi soạn nhánh hiện ngay trong hộp, không gửi; bảng có cấp song song hiện câu đọc ở bảng đang áp dụng', async () => {
    const { calls } = mockServer({ '/api/toi': ADMIN, '/api/han-muc': policyList(PARALLEL_TIERS), '/api/du-an': PROJECTS, 'POST /api/han-muc': () => ({ status: 201, body: {} }) });
    render(<ApprovalPoliciesPage />);
    const current = await screen.findByRole('table', { name: 'Bậc và cấp đang áp dụng — Đơn mua' });
    expect(within(current).getByText(/Cấp 2: song song 2 nhánh, mọi nhánh duyệt mới sang cấp sau — Phó giám đốc khu vực/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lập phiên bản mới' }));
    const dialog = await screen.findByRole('dialog', { name: 'Lập phiên bản bảng hạn mức — Đơn mua' });
    expect(within(dialog).getByLabelText('Bậc 2, cấp 2: kiểu cấp')).toHaveValue('SONG_SONG');
    fireEvent.change(within(dialog).getByLabelText('Bậc 2, cấp 2, nhánh 2: mã nhánh'), { target: { value: 'PGD_KV' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu nháp' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Bậc 2, cấp 2, nhánh 2: mã nhánh "PGD_KV" bị trùng.');
    expect(sent(calls, 'POST', '/api/han-muc')).toHaveLength(0);
  });

  it('xem trước: cấp song song hiện từng nhánh và người duyệt được; nhánh không ai giữ thì cảnh báo, không chặn', async () => {
    mockServer({
      '/api/toi': ADMIN,
      '/api/han-muc': policyList(PARALLEL_TIERS),
      '/api/du-an': PROJECTS,
      'POST /api/han-muc/xem-truoc': () => ({
        status: 201,
        body: {
          ngay: '2026-12-10', bangHanMuc: { id: null, phienBan: 0, macDinh: true, ghiChu: 'x' }, bac: 2, dieuKien: [], giaHopDong: null,
          cap: [
            { ...lvl(1, ['GIAM_DOC_DU_AN']), nguoiDuyetDuoc: [{ id: 'u-dir', hoTen: 'Giám đốc dự án giả lập' }] },
            { ...lvl(2, []), nguoiDuyetDuoc: null, nhanh: [{ ...KV, nguoiDuyetDuoc: [{ id: 'u-board', hoTen: 'Ban giám đốc giả lập' }], canhBao: null }, { ...PTC, nguoiDuyetDuoc: [], canhBao: 'Nhánh Phòng tài chính chưa có ai duyệt được (vai trò KE_TOAN_TRUONG).' }] },
          ],
        },
      }),
    });
    render(<ApprovalPoliciesPage />);
    fireEvent.change(await screen.findByLabelText('Số tiền chứng từ (đồng)'), { target: { value: '25.000.000' } });
    fireEvent.change(screen.getByLabelText('Dự án', { selector: 'select' }), { target: { value: 'p1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }));
    const result = await screen.findByRole('region', { name: 'Kết quả xem trước' });
    const parallel = within(result).getByRole('group', { name: 'Cấp 2 song song' });
    expect(parallel).toHaveTextContent('song song');
    expect(parallel).toHaveTextContent('2 nhánh — mọi nhánh duyệt mới sang cấp sau');
    expect(within(parallel).getByText('Người duyệt được: Ban giám đốc giả lập')).toBeInTheDocument();
    expect(within(parallel).getByText('Nhánh Phòng tài chính chưa có ai duyệt được (vai trò KE_TOAN_TRUONG).')).toBeInTheDocument();
    expect(within(result).getByText('Người duyệt được: Giám đốc dự án giả lập')).toBeInTheDocument();
    expect(result).toHaveTextContent('cũng không duyệt hai nhánh của cùng cấp');
  });
});

describe('M32-2b: duyệt đề xuất vật tư theo số lượng qua hộp nhánh', () => {
  const requisition = {
    id: 'rq1', dong: [
      { id: 'l1', vatTuId: 'v1', maVatTu: 'XM', tenVatTu: 'Xi măng giả lập', donVi: 'tấn', soLuong: '10', soLuongDuyet: null, ngayCan: null, ghiChu: null, daDatMua: '0', daNhan: '0', conDuocMua: null, donMua: [], dinhMuc: null },
      { id: 'l2', vatTuId: 'v2', maVatTu: 'CAT', tenVatTu: 'Cát giả lập', donVi: 'm3', soLuong: '5', soLuongDuyet: null, ngayCan: null, ghiChu: null, daDatMua: '0', daNhan: '0', conDuocMua: null, donMua: [], dinhMuc: null },
    ],
  } as unknown as Requisition;
  const inboxItem = (change: Partial<InboxItem> = {}): InboxItem => ({
    id: 'ar1', loai: 'DE_XUAT_VAT_TU', tenLoai: 'Đề xuất vật tư', chungTuId: 'rq1', tieuDe: 'Đề xuất DX-0001 (giả lập)', duAnId: 'p1', maDuAn: 'DA-GL-01', tenDuAn: 'Dự án giả lập', soTien: null,
    nguoiTrinh: { id: 'u2', hoTen: 'Chỉ huy trưởng giả lập' }, trinhLuc: '2026-12-06T02:00:00.000Z', choTu: '2026-12-06T02:00:00.000Z', soGioCho: 1, cap: 1, tongCap: 1, cuaToi: true, thayCho: [],
    songSong: true, nhanh: [{ ma: 'KY_THUAT', ten: 'Kỹ thuật', cuaToi: true, viecKiem: [{ ma: 'DINH_MUC', noiDung: 'Đúng định mức', batBuoc: true }] }], conNhanh: 2, tongNhanh: 2, moTaCap: 'Cấp 1/1 — nhánh Kỹ thuật (song song, còn 2/2 nhánh)', ...change,
  });

  it('cấp song song: nút "Duyệt theo số đã ghi (theo nhánh)" mở hộp nhánh, gửi số lượng từng dòng kèm nhánh và việc kiểm; không có nút trả lại trong hộp', async () => {
    const { calls } = mockServer({
      '/api/cho-toi-duyet': { muc: [inboxItem()] },
      'POST /api/de-xuat-vat-tu/rq1/duyet': () => ({ status: 201, body: {} }),
    });
    const onDone = vi.fn();
    render(<RequisitionApproveForm r={requisition} onDone={onDone} />);
    fireEvent.change(screen.getByLabelText('Số lượng duyệt Xi măng giả lập'), { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText('Ý kiến người duyệt'), { target: { value: 'Duyệt bớt xi măng (giả lập)' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt theo số đã ghi (theo nhánh)' }));
    expect(screen.queryByRole('button', { name: 'Duyệt theo số đã ghi' })).not.toBeInTheDocument();
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Duyệt theo số lượng đã ghi ở từng dòng của form');
    expect(within(dialog).queryByRole('button', { name: 'Trả lại' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Duyệt nhánh Kỹ thuật' })).toBeDisabled(); // thiếu mục bắt buộc
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Đạt' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Duyệt nhánh Kỹ thuật' }));
    await waitFor(() => expect(sent(calls, 'POST', '/api/de-xuat-vat-tu/rq1/duyet')).toHaveLength(1));
    expect(sent(calls, 'POST', '/api/de-xuat-vat-tu/rq1/duyet')[0]).toEqual({ ghiChu: 'Duyệt bớt xi măng (giả lập)', dong: [{ id: 'l1', soLuongDuyet: '8' }], nhanh: 'KY_THUAT', viecKiem: [{ ma: 'DINH_MUC', ketQua: 'DAT' }] });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });

  it('cấp thường: giữ nguyên nút "Duyệt theo số đã ghi" như trước', async () => {
    const { calls } = mockServer({
      '/api/cho-toi-duyet': { muc: [inboxItem({ songSong: false, nhanh: [] })] },
      'POST /api/de-xuat-vat-tu/rq1/duyet': () => ({ status: 201, body: {} }),
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<RequisitionApproveForm r={requisition} onDone={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Số lượng duyệt Cát giả lập'), { target: { value: '0' } });
    await waitFor(() => expect(calls.some((c) => c.url.startsWith('/api/cho-toi-duyet'))).toBe(true));
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt theo số đã ghi' }));
    await waitFor(() => expect(sent(calls, 'POST', '/api/de-xuat-vat-tu/rq1/duyet')).toHaveLength(1));
    expect(sent(calls, 'POST', '/api/de-xuat-vat-tu/rq1/duyet')[0]).toEqual({ ghiChu: null, dong: [{ id: 'l2', soLuongDuyet: '0' }] });
  });
});
