// M32-15b (docs/67 mục 11 điểm 3): thẻ "Hoàn ứng đội" — đội trưởng thấy thẻ, người duyệt thấy danh sách khoản tự quyết kèm liên kết chứng từ
// gốc (đơn mua có trang; tạm ứng lương chưa có trang riêng thì chỉ hiện chữ). Máy chủ có kiểm thử gom khoản và luồng duyệt
// (tests/server/team-reimbursement-m32-15b.test.ts). Dữ liệu giả lập.
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { documentPath } from '../../app/web/src/approvals/model';
import { DOC_TYPE_NAMES } from '../../app/web/src/approvals/settings-model';
import { ReimbursementsTab } from '../../app/web/src/pages/StockReimbursements';
import { visibleStockTabs } from '../../app/web/src/stock/model';
import { itemLink, periodProblem, type Reimbursement } from '../../app/web/src/stock/reimbursement-model';
import { mockServer } from './helpers';

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

const LEAD = { vaiTro: [{ vaiTro: 'DOI_TRUONG', duAnId: 'p1', quyen: ['HOAN_UNG_LAP', 'DU_AN_XEM'] }] };

describe('M32-15b: hàm thuần', () => {
  it('kỳ, liên kết chứng từ gốc, tên loại, thẻ theo quyền', () => {
    expect(periodProblem('', '2026-11-30')).toBe('Cần chọn ngày bắt đầu và ngày kết thúc kỳ.');
    expect(periodProblem('2026-12-01', '2026-11-30')).toBe('Ngày bắt đầu kỳ phải trước hoặc bằng ngày kết thúc.');
    expect(periodProblem('2026-11-01', '2026-11-01')).toBeNull();
    expect(itemLink({ loai: 'DON_MUA', chungTuId: 'o1' }, 'p1')).toBe('du-an/p1/kho/don-mua/o1');
    expect(itemLink({ loai: 'DE_NGHI_CHI', chungTuId: 'a1' }, 'p1')).toBeNull();
    expect(documentPath('DE_NGHI_HOAN_UNG', 'h1', 'p1')).toBe('du-an/p1/kho/hoan-ung/h1');
    expect(DOC_TYPE_NAMES.DE_NGHI_HOAN_UNG).toBe('Đề nghị hoàn ứng của đội');
    expect(visibleStockTabs(LEAD, 'p1').map(([c]) => c)).toEqual(['hoan-ung']);
    expect(visibleStockTabs(LEAD, 'p2')).toEqual([]);
  });
});

describe('M32-15b: chi tiết đề nghị', () => {
  it('người duyệt thấy tổng, các khoản kèm liên kết sang đơn mua, nút duyệt và trả lại', async () => {
    const detail: Reimbursement = {
      id: 'h1', duAnId: 'p1', so: 'HU-0001', tuNgay: '2026-11-01', denNgay: '2026-11-30', trangThai: 'CHO_DUYET', tongTien: '15000000', ghiChu: null,
      nguoiLap: { id: 'u1', hoTen: 'Đội trưởng giả lập' }, trinhLuc: '2026-12-01T02:00:00.000Z', nguoiQuyetDinh: null, quyetDinhLuc: null, yKien: null,
      khoan: [
        { phienDuyetId: 'r1', loai: 'DON_MUA', tenLoai: 'Đơn mua', chungTuId: 'o1', tieuDe: 'Đơn mua DM-001', soTien: '10000000', ngay: '2026-11-03' },
        { phienDuyetId: 'r2', loai: 'DE_NGHI_CHI', tenLoai: 'Đề nghị chi', chungTuId: 'a1', tieuDe: 'Tạm ứng giả lập', soTien: '5000000', ngay: '2026-11-20' },
      ],
      laNguoiLap: false, suaDuoc: false,
    };
    mockServer({ '/api/hoan-ung/h1': detail, '/api/du-an/p1/hoan-ung': [], '/api/luong-duyet': { lanTrinh: [] }, '/api/toi': { vaiTro: [] } });
    render(<ReimbursementsTab projectId="p1" itemId="h1" />);
    const link = await screen.findByRole('link', { name: 'Đơn mua DM-001' });
    expect(link.getAttribute('href')).toBe('#/du-an/p1/kho/don-mua/o1');
    expect(screen.getByText('Tạm ứng giả lập').closest('a')).toBeNull();
    expect(screen.getByText(/2 khoản tự quyết/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Duyệt' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Trả lại' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Hủy đề nghị' })).toBeNull();
  });
});
