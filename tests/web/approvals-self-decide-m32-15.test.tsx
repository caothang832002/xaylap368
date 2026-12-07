// M32-15 (docs/67 mục 11 điểm 3): màn hình bậc "đội tự quyết" — soạn kiểu bậc ở Cấu hình hạn mức (chỉ đơn mua, đề nghị chi), khung Luồng duyệt
// ghi rõ khoản tự quyết (người lập, không phải người duyệt), tên loại thông báo. Máy chủ đã có kiểm thử ngưỡng (tests/server/approvals-self-decide-m32-15.test.ts).
// Dữ liệu giả lập.
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ApprovalFlow } from '../../app/web/src/approvals/ApprovalFlow';
import type { FlowRound } from '../../app/web/src/approvals/model';
import { draftFromTiers, emptyCondition, emptyLevel, policyPayload, SELF_DECIDE_DOC_TYPES, type PolicyDraft } from '../../app/web/src/approvals/settings-model';
import { kindLabel, sourcePath } from '../../app/web/src/reminders/model';
import { mockServer } from './helpers';

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M32-15: hàm thuần', () => {
  it('bảng nháp → thân lệnh: bậc tự quyết gửi kieu TU_QUYET, không gửi cấp; bậc cuối không được là tự quyết; đọc lại giữ kiểu bậc', () => {
    const draft: PolicyDraft = {
      hieuLucTu: '2026-12-07', soQuyetDinh: '', canCu: '', ghiChu: '',
      bac: [
        { kieu: 'TU_QUYET', dieuKien: [{ ...emptyCondition(), den: '10.000.000' }], cap: [emptyLevel()] },
        { dieuKien: [], cap: [{ ...emptyLevel(), vaiTro: ['BAN_DIEU_HANH_KV'] }] },
      ],
    };
    const payload = policyPayload(draft);
    expect(payload.bac[0]).toEqual({ kieu: 'TU_QUYET', dieuKien: [{ loai: 'SO_TIEN', tu: null, den: '10000000' }], cap: [] });
    expect(payload.bac[1]).not.toHaveProperty('kieu');
    expect(() => policyPayload({ ...draft, bac: [{ ...draft.bac[1]!, dieuKien: [{ ...emptyCondition(), den: '5' }] }, { ...draft.bac[1]!, kieu: 'TU_QUYET' }] })).toThrow('bậc cuối không được là bậc "đội tự quyết"');
    const back = draftFromTiers([{ bac: 1, kieu: 'TU_QUYET', dieuKien: [{ loai: 'SO_TIEN', den: '10000000' }], cap: [] }, { bac: 2, dieuKien: [], cap: [{ cap: 1, vaiTro: ['BAN_DIEU_HANH_KV'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24 }] }], '2026-12-07');
    expect(back.bac[0]).toMatchObject({ kieu: 'TU_QUYET', cap: [] });
    expect(SELF_DECIDE_DOC_TYPES).toEqual(['DON_MUA', 'DE_NGHI_CHI']);
    expect(kindLabel('TU_QUYET')).toBe('Đội tự quyết');
    expect(sourcePath('TU_QUYET' as never, 'r1', 'p1')).toBeNull();
  });
});

describe('M32-15: khung Luồng duyệt', () => {
  it('phiên tự quyết hiện nhãn "Tự quyết", người lập, ngày; không có cấp duyệt', async () => {
    const round: FlowRound = {
      id: 'r1', loai: 'DON_MUA', tenLoai: 'Đơn mua', lan: 1, trangThai: 'DA_DUYET', capDangCho: null, bangHanMuc: { id: 'b1', phienBan: 3, macDinh: false, bac: 1 },
      nguoiTrinh: { id: 'u1', hoTen: 'Đội trưởng giả lập' }, trinhLuc: '2026-12-07T02:00:00.000Z', ketThucLuc: '2026-12-07T02:00:00.000Z', lyDoHuy: null, cap: [],
      tuQuyet: { nguoiLap: { id: 'u1', hoTen: 'Đội trưởng giả lập' }, luc: '2026-12-07T02:00:00.000Z', ghiChu: 'Tự quyết theo hạn mức' },
    } as FlowRound;
    mockServer({ '/api/luong-duyet': { lanTrinh: [round] } });
    render(<ApprovalFlow loai="DON_MUA" chungTuId="o1" />);
    expect(await screen.findByText('Tự quyết')).toBeTruthy();
    expect(screen.getByText(/Tự quyết theo hạn mức — Đội trưởng giả lập \(đội trưởng, người lập\)/)).toBeTruthy();
    expect(screen.getByText(/đã báo Phòng Tổng hợp và PGĐ khu vực/)).toBeTruthy();
  });
});
