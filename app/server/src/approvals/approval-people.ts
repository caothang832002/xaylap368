// M20-6e (docs/53 mục 4.6; docs/51 mục M14.3): tìm người duyệt theo người cụ thể cho bộ luồng duyệt chung — "trưởng đơn vị của nhân viên".
// Đọc sơ đồ tổ chức bằng client không lọc phạm vi dự án (đơn vị, nhân viên không thuộc dự án). Chỉ trả mã người dùng, không trả hồ sơ.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface SubjectEmployee {
  /** Người dùng của trưởng đơn vị tìm được; null = không tìm được. */
  headUserId: string | null;
  /** Nhân viên là trưởng một đơn vị nào đó, hoặc giữ vai trò chỉ huy trưởng (ở dự án nào đó hay toàn công ty). */
  isManagerial: boolean;
}

/**
 * Trưởng đơn vị của nhân viên: đơn vị của nhân viên; đơn vị không có trưởng thì đơn vị cha gần nhất. Bỏ qua (đi tiếp lên đơn vị cha) khi trưởng
 * là chính nhân viên đó, đã nghỉ việc (`DA_NGHI`), không có tài khoản, hoặc tài khoản đã khóa / là tài khoản ngoài.
 */
export async function subjectEmployeeOf(db: Db, employeeId: string | null | undefined): Promise<SubjectEmployee> {
  if (!employeeId) return { headUserId: null, isManagerial: false };
  const employee: { id: string; userId: string | null; orgUnitId: string | null } | null = await db.employee.findUnique({ where: { id: employeeId }, select: { id: true, userId: true, orgUnitId: true } });
  if (!employee) return { headUserId: null, isManagerial: false };
  const isHead = !!(await db.orgUnit.findFirst({ where: { headEmployeeId: employee.id }, select: { id: true } }));
  const isCht = !!(employee.userId && (await db.roleAssignment.findFirst({ where: { userId: employee.userId, role: 'CHI_HUY_TRUONG' }, select: { id: true } })));
  let headUserId: string | null = null;
  const seen = new Set<string>();
  let unitId: string | null = employee.orgUnitId;
  for (let guard = 0; unitId && guard < 30 && !seen.has(unitId); guard += 1) {
    seen.add(unitId);
    const unit: { headEmployeeId: string | null; parentId: string | null } | null = await db.orgUnit.findUnique({ where: { id: unitId }, select: { headEmployeeId: true, parentId: true } });
    if (unit?.headEmployeeId && unit.headEmployeeId !== employee.id) {
      const head: { userId: string | null; status: string; user: { active: boolean; external: boolean } | null } | null = await db.employee.findUnique({
        where: { id: unit.headEmployeeId },
        select: { userId: true, status: true, user: { select: { active: true, external: true } } },
      });
      if (head?.userId && head.status !== 'DA_NGHI' && head.user?.active && !head.user.external) {
        headUserId = head.userId;
        break;
      }
    }
    unitId = unit?.parentId ?? null;
  }
  return { headUserId, isManagerial: isHead || isCht };
}
