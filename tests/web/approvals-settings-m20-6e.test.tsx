// M20-6e (docs/53 mục 4.6): màn hình bảng hạn mức giữ được cấp "trưởng đơn vị của nhân viên" và điều kiện NHAN_VIEN_THUONG khi lập phiên bản
// mới từ bảng mặc định loại KPI. Máy chủ vẫn kiểm lại (kiểm thử tests/server/kpi-m20-6e.test.ts). Dữ liệu giả lập.
import { describe, expect, it } from 'vitest';
import { conditionText, draftFromTiers, levelText, policyPayload, type Tier } from '../../app/web/src/approvals/settings-model';

describe('M20-6e: mô hình bảng hạn mức trên giao diện', () => {
  const kpiDefault: Tier[] = [
    { bac: 1, dieuKien: [{ loai: 'NHAN_VIEN_THUONG' }], cap: [{ cap: 1, nguoiDuyet: 'TRUONG_DON_VI_NHAN_VIEN', vaiTro: [], phamVi: 'TOAN_CONG_TY', cach: 'MOT_NGUOI', soGioNhac: 24 }] },
    { bac: 2, dieuKien: [], cap: [{ cap: 1, vaiTro: ['BAN_GIAM_DOC'], phamVi: 'TOAN_CONG_TY', cach: 'MOT_NGUOI', soGioNhac: 24 }] },
  ];

  it('câu đọc được của điều kiện và cấp trưởng đơn vị', () => {
    expect(conditionText({ loai: 'NHAN_VIEN_THUONG' })).toContain('nhân viên thường');
    expect(levelText(kpiDefault[0]!.cap[0]!)).toContain('trưởng đơn vị của nhân viên');
    expect(levelText(kpiDefault[1]!.cap[0]!)).not.toContain('trưởng đơn vị của nhân viên');
  });

  it('lập phiên bản mới từ bảng mặc định: giữ loại người duyệt, cấp trưởng đơn vị không cần vai trò; cấp vai trò thiếu vai trò vẫn báo lỗi', () => {
    const draft = draftFromTiers(kpiDefault, '2027-01-01');
    expect(draft.bac[0]!.cap[0]!.nguoiDuyet).toBe('TRUONG_DON_VI_NHAN_VIEN');
    const payload = policyPayload(draft);
    expect(payload.bac[0]).toEqual({ dieuKien: [{ loai: 'NHAN_VIEN_THUONG' }], cap: [{ nguoiDuyet: 'TRUONG_DON_VI_NHAN_VIEN', phamVi: 'TOAN_CONG_TY', cach: 'MOT_NGUOI', soGioNhac: 24 }] });
    expect(payload.bac[1]!.cap[0]).toMatchObject({ vaiTro: ['BAN_GIAM_DOC'] });
    draft.bac[1]!.cap[0]!.vaiTro = [];
    expect(() => policyPayload(draft)).toThrow('ít nhất một vai trò');
  });
});
