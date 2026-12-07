// M32-16f (docs/66 mục 7): đích phân bổ "nợ phiếu giá đầu kỳ" ở thẻ Thu chi. Số liệu giả lập.
import { describe, expect, it } from 'vitest';
import { mergeAllocation, openingTarget, toAllocation, type CashEntry } from '../../app/web/src/cashflow/model';

describe('M32-16f: phân bổ tiền thu vào nợ đầu kỳ (giao diện)', () => {
  it('đích "dk:" thành dòng noDauKyId; cùng đích thì thay số, đích khác giữ nguyên', () => {
    expect(toAllocation('dk:o1', '5000')).toEqual({ noDauKyId: 'o1', soTien: '5000' });
    const entry = { allocations: [{ id: 'a1', invoiceId: null, paymentPeriodId: null, openingBalanceId: 'o1', amount: '3000' }, { id: 'a2', invoiceId: null, paymentPeriodId: 'k1', amount: '1000' }] } as unknown as CashEntry;
    expect(mergeAllocation(entry, 'dk:o1', '4.000')).toEqual([{ kyThanhToanId: 'k1', soTien: '1000' }, { noDauKyId: 'o1', soTien: '4000' }]);
    expect(mergeAllocation(entry, 'hd:h1', '1')).toEqual([{ noDauKyId: 'o1', soTien: '3000' }, { kyThanhToanId: 'k1', soTien: '1000' }, { hoaDonId: 'h1', soTien: '1' }]);
  });

  it('nhãn đích ghi ngày chốt, nợ còn lại và chỉ nhận tiền thu sau ngày chốt', () => {
    const t = openingTarget({ id: 'o1', ngayChot: '2026-03-31', noPhieuGia: '70000000', daPhanBo: '30000000', conLai: '40000000' });
    expect(t.value).toBe('dk:o1');
    expect(t.text).toContain('31/03/2026');
    expect(t.text).toContain('40.000.000');
    expect(t.text).toContain('chỉ tiền thu sau ngày chốt');
  });
});
