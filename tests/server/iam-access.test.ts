// IAM-01, IAM-02 (bản tối thiểu): ma trận quyền, che trường, đăng nhập. Hàm thuần, không cần CSDL.
import { describe, expect, it } from 'vitest';
import { outputContextFor, toOutput } from '../../app/server/src/access/redaction.js';
import { can, projectsWith, seesAllSharedData, type UserContext } from '../../app/server/src/access/user-context.js';
import { hashPassword, verifyPassword } from '../../app/server/src/auth/password.js';
import { issueToken, verifyToken } from '../../app/server/src/auth/token.js';
import { requireDifferentApprover } from '../../app/server/src/common/guards.js';

const PROJECT_A = '00000000-0000-4000-8000-00000000000a';
const PROJECT_B = '00000000-0000-4000-8000-00000000000b';

function user(roles: UserContext['roles'], grants: UserContext['grants'] = []): UserContext {
  return { userId: 'u1', username: 'u1', fullName: 'U1', roles, grants };
}

describe('IAM-01: ma trận quyền theo vai trò và dự án', () => {
  it('chỉ huy trưởng xem được dự án mình, không sửa hợp đồng, không thấy đơn giá giao thầu', () => {
    const cht = user([{ role: 'CHI_HUY_TRUONG', projectId: PROJECT_A }]);
    expect(can(cht, 'DU_AN_XEM', PROJECT_A)).toBe(true);
    expect(can(cht, 'DU_AN_XEM', PROJECT_B)).toBe(false);
    expect(can(cht, 'HOP_DONG_SUA', PROJECT_A)).toBe(false);
    expect(can(cht, 'XEM_DON_GIA_GIAO_THAU', PROJECT_A)).toBe(false);
  });

  it('quyền cấp riêng cho chỉ huy trưởng xem đơn giá giao thầu chỉ áp ở dự án được cấp', () => {
    const cht = user(
      [{ role: 'CHI_HUY_TRUONG', projectId: PROJECT_A }],
      [{ projectId: PROJECT_A, permission: 'XEM_DON_GIA_GIAO_THAU' }],
    );
    expect(can(cht, 'XEM_DON_GIA_GIAO_THAU', PROJECT_A)).toBe(true);
    expect(can(cht, 'XEM_DON_GIA_GIAO_THAU', PROJECT_B)).toBe(false);
  });

  it('vai trò toàn công ty áp cho mọi dự án; chỉ ban giám đốc, kế toán trưởng, quản trị thấy hết dữ liệu dùng chung', () => {
    expect(projectsWith(user([{ role: 'BAN_GIAM_DOC', projectId: null }]), 'DU_AN_XEM')).toBe('ALL');
    expect(seesAllSharedData(user([{ role: 'KE_TOAN_TRUONG', projectId: null }]))).toBe(true);
    expect(seesAllSharedData(user([{ role: 'PHONG_HOP_DONG', projectId: PROJECT_A }]))).toBe(false);
  });

  it('kế toán lập tạm ứng, bảo lãnh nhưng không sửa hợp đồng; giám đốc dự án duyệt phụ lục', () => {
    const accountant = user([{ role: 'KE_TOAN', projectId: PROJECT_A }]);
    expect(can(accountant, 'TAM_UNG_SUA', PROJECT_A)).toBe(true);
    expect(can(accountant, 'HOP_DONG_SUA', PROJECT_A)).toBe(false);
    const pd = user([{ role: 'GIAM_DOC_DU_AN', projectId: PROJECT_A }]);
    expect(can(pd, 'PHU_LUC_DUYET', PROJECT_A)).toBe(true);
    expect(can(pd, 'PHU_LUC_DUYET', PROJECT_B)).toBe(false);
  });

  it('IAM-02: người lập không tự duyệt', () => {
    expect(() => requireDifferentApprover('u1', 'u1')).toThrow(/không được tự duyệt/);
    expect(() => requireDifferentApprover('u1', 'u2')).not.toThrow();
  });
});

describe('IAM-01: che đơn giá giao thầu ở máy chủ (mọi đường ra dùng toOutput)', () => {
  const subcontractLine = { projectId: PROJECT_A, isSubcontract: true, unitPrice: 1_250_000n, amount: 12_500_000n };
  const mainLine = { projectId: PROJECT_A, isSubcontract: false, unitPrice: 1_500_000n, amount: 15_000_000n };

  it('chỉ huy trưởng không được cấp: che đơn giá và thành tiền giao thầu, giữ dòng nhận thầu', () => {
    const out = outputContextFor(user([{ role: 'CHI_HUY_TRUONG', projectId: PROJECT_A }]));
    expect(toOutput({ lines: [subcontractLine, mainLine] }, out)).toEqual({
      lines: [
        { projectId: PROJECT_A, isSubcontract: true, unitPrice: null, amount: null, daCheDonGia: true },
        { projectId: PROJECT_A, isSubcontract: false, unitPrice: '1500000', amount: '15000000' },
      ],
    });
  });

  it('đóng khi không chắc: đối tượng có đơn giá mà thiếu cờ giao thầu thì bị che', () => {
    const out = outputContextFor(user([{ role: 'CHI_HUY_TRUONG', projectId: PROJECT_A }]));
    expect(toOutput({ unitPrice: 5n }, out)).toEqual({ unitPrice: null, daCheDonGia: true });
  });

  it('phòng hợp đồng thấy đơn giá giao thầu; bigint trả ra dạng chuỗi chính xác', () => {
    const out = outputContextFor(user([{ role: 'PHONG_HOP_DONG', projectId: PROJECT_A }]));
    expect(toOutput({ ...subcontractLine, unitPrice: 999_999_999_999n }, out)).toMatchObject({
      unitPrice: '999999999999',
    });
  });
});

describe('IAM-01: đăng nhập', () => {
  it('mật khẩu băm scrypt kiểm đúng, sai mật khẩu bị từ chối', async () => {
    const hash = await hashPassword('mat-khau-thu');
    expect(hash).not.toContain('mat-khau-thu');
    expect(await verifyPassword('mat-khau-thu', hash)).toBe(true);
    expect(await verifyPassword('sai', hash)).toBe(false);
  });

  it('mã thông báo bị sửa hoặc hết hạn thì không hợp lệ', () => {
    const token = issueToken('user-1', 'bi-mat-thu');
    expect(verifyToken(token, 'bi-mat-thu')?.sub).toBe('user-1');
    expect(verifyToken(token, 'bi-mat-khac')).toBeNull();
    expect(verifyToken(`${token}x`, 'bi-mat-thu')).toBeNull();
    expect(verifyToken(issueToken('user-1', 'bi-mat-thu', -10), 'bi-mat-thu')).toBeNull();
  });
});
