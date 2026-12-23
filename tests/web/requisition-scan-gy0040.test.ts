// GY-0040 (phiếu góp ý): vai trò không có quyền lập đề xuất vật tư, không có quyền đọc phiếu (ví dụ đội trưởng) thì thẻ Đề xuất không
// gọi ngầm `doc-phieu/kha-dung?loai=DE_NGHI_VAT_TU` (máy chủ trả 403). Cùng điều kiện với máy chủ.
import { describe, expect, it } from 'vitest';
import { canSeeRequisitionScan } from '../../app/web/src/pages/StockDocReader';

const me = (quyen: string[], duAnId: string | null = 'p1', grants: { projectId: string; permission: string }[] = []) => ({ vaiTro: [{ vaiTro: 'X', duAnId, quyen }], quyenCapRieng: grants });

describe('GY-0040: ai thấy phần "Chụp phiếu đề nghị"', () => {
  it('có quyền lập đề xuất hoặc đọc phiếu ở dự án thì thấy', () => {
    expect(canSeeRequisitionScan(me(['VAT_TU_DE_XUAT']), 'p1')).toBe(true);
    expect(canSeeRequisitionScan(me(['DOC_PHIEU']), 'p1')).toBe(true);
    expect(canSeeRequisitionScan(me(['DOC_PHIEU'], null), 'p1')).toBe(true);
    expect(canSeeRequisitionScan(me([], 'p1', [{ projectId: 'p1', permission: 'VAT_TU_DE_XUAT' }]), 'p1')).toBe(true);
  });
  it('không có hai quyền đó (hoặc chỉ có ở dự án khác) thì không thấy, không gọi máy chủ', () => {
    expect(canSeeRequisitionScan(me(['KHO_XEM', 'DU_AN_XEM']), 'p1')).toBe(false);
    expect(canSeeRequisitionScan(me(['VAT_TU_DE_XUAT'], 'p2'), 'p1')).toBe(false);
  });
});
