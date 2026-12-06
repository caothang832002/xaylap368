// M14 (docs/51 mục M14.3–M14.5; IAM-02): ủy quyền duyệt khi vắng mặt — có thời hạn, loại chứng từ, dự án, trần số tiền.
// - UY_QUYEN_LAP: lập, thu hồi ủy quyền của chính mình. UY_QUYEN_QUAN_LY (toàn công ty): lập hộ (phải có văn bản), thu hồi của người khác.
// - Chỉ ủy quyền phần quyền duyệt mình đang có (vai trò của chính mình trong các bảng hạn mức); người được ủy quyền KHÔNG ủy quyền tiếp
//   (người không tự có vai trò duyệt thì không lập được ủy quyền; lúc duyệt thay cũng chỉ tính vai trò của chính người ủy quyền).
// - Hết hạn hoặc thu hồi có hiệu lực ngay ở lần duyệt tiếp theo. Đây là ủy quyền duyệt NỘI BỘ trong phần mềm, không thay giấy ủy quyền
//   pháp lý (liên quan đề xuất PL-49 — CHUA-DOI-CHIEU).
import { expandRoleScopes } from '../access/region-scope.js';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zMoney, zUuid } from '../common/validation.js';
import type { Role } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { effectiveDelegationStatus, isPersonLevel } from './approval-calc.js';
import { DOC_TYPE_DEFS, DOC_TYPES, defaultPolicyFor, type DocType } from './approval-doc-types.js';
import { POLICY_INCLUDE, policySpecOf } from './approval-service.js';

export const DELEGATION_NOTE = 'Ủy quyền duyệt nội bộ trong phần mềm, không thay giấy ủy quyền pháp lý (ủy quyền ký, đại diện doanh nghiệp).';

const zInstant = z.iso.datetime({ offset: true, message: 'Thời điểm phải theo dạng ISO 8601.' }).transform((v) => new Date(v));
const DelegationInput = z
  .object({
    nguoiUyQuyenId: zUuid.optional(),
    nguoiDuocUyQuyenId: zUuid,
    loaiChungTu: z.array(z.enum(DOC_TYPES)).max(DOC_TYPES.length).default([]),
    duAnIds: z.array(zUuid).max(200).default([]),
    tranSoTien: zMoney.nullable().optional(),
    tuLuc: zInstant,
    denLuc: zInstant,
    lyDo: z.string().trim().min(1, 'Phải ghi lý do ủy quyền.').max(1000),
    vanBan: z.string().trim().max(500).nullable().optional(),
  })
  .strict();
const RevokeInput = z.object({ lyDo: z.string().trim().max(1000).nullable().optional() }).strict();

type DelegationRow = Awaited<ReturnType<PrismaService['approvalDelegation']['findUniqueOrThrow']>>;

@Controller()
export class DelegationsController {
  constructor(private readonly prisma: PrismaService) {}

  private async view(rows: DelegationRow[]) {
    const ids = [...new Set(rows.flatMap((r) => [r.delegatorId, r.delegateId]))];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const now = new Date();
    return rows.map((r) => ({
      id: r.id,
      nguoiUyQuyen: { id: r.delegatorId, hoTen: names.get(r.delegatorId) ?? null },
      nguoiDuocUyQuyen: { id: r.delegateId, hoTen: names.get(r.delegateId) ?? null },
      loaiChungTu: r.docTypes,
      tenLoai: r.docTypes.map((t) => DOC_TYPE_DEFS[t as DocType]?.ten ?? t),
      duAnIds: r.projectIds,
      tranSoTien: r.maxAmount === null ? null : r.maxAmount.toString(),
      tuLuc: r.validFrom,
      denLuc: r.validTo,
      lyDo: r.reason,
      vanBan: r.documentRef,
      trangThai: effectiveDelegationStatus(r, now),
      nguoiLapId: r.createdById,
      lapLuc: r.createdAt,
      thuHoiLuc: r.revokedAt,
    }));
  }

  /** Vai trò có quyền duyệt (xuất hiện trong bảng hạn mức hiệu lực hoặc bảng mặc định) của các loại chứng từ. */
  private async approvalRoles(docTypes: readonly DocType[]): Promise<Set<Role>> {
    return (await this.approvalLevels(docTypes)).roles;
  }

  /** Vai trò xuất hiện ở các cấp duyệt của các loại chứng từ, và có cấp "trưởng đơn vị của nhân viên" hay không (M20-6e). */
  private async approvalLevels(docTypes: readonly DocType[]): Promise<{ roles: Set<Role>; personLevel: boolean }> {
    const types = docTypes.length ? docTypes : [...DOC_TYPES];
    const rows = await this.prisma.approvalPolicy.findMany({ where: { docType: { in: [...types] }, status: 'HIEU_LUC' }, include: POLICY_INCLUDE });
    const specs = [...rows.map((r) => policySpecOf(r as Parameters<typeof policySpecOf>[0])), ...(await Promise.all(types.map((t) => defaultPolicyFor(this.prisma, t))))];
    // M32-1: cấp song song — vai trò và loại người duyệt nằm ở từng nhánh.
    const levels = specs.flatMap((p) => p.bac.flatMap((t) => t.cap.flatMap((c) => [c, ...(c.nhanh ?? [])])));
    return { roles: new Set(levels.flatMap((c) => c.vaiTro)), personLevel: levels.some(isPersonLevel) };
  }

  /**
   * M20-6e: trưởng đơn vị (nhân viên chưa nghỉ việc đang là trưởng một đơn vị) tự có quyền duyệt ở cấp "trưởng đơn vị của nhân viên" nên ủy quyền
   * được phần đó cho các loại chứng từ có cấp này, dù không giữ vai trò duyệt nào.
   */
  private async headDelegable(userId: string, docTypes: readonly DocType[]): Promise<boolean> {
    if (!(await this.approvalLevels(docTypes)).personLevel) return false;
    const employee = await this.prisma.employee.findUnique({ where: { userId }, select: { id: true, status: true } });
    if (!employee || employee.status === 'DA_NGHI') return false;
    return !!(await this.prisma.orgUnit.findFirst({ where: { headEmployeeId: employee.id }, select: { id: true } }));
  }

  /** Ủy quyền của tôi (tôi ủy quyền, tôi được ủy quyền); `tatCa=1` — người có UY_QUYEN_QUAN_LY xem tất cả. */
  @Get('uy-quyen')
  async list(@CurrentUser() me: UserContext, @Query('tatCa') tatCa?: string) {
    const all = tatCa === '1' || tatCa === 'true';
    if (all && !can(me, 'UY_QUYEN_QUAN_LY', null)) throw new ForbiddenException('Bạn không có quyền xem mọi ủy quyền (cần UY_QUYEN_QUAN_LY toàn công ty).');
    const rows = await this.prisma.approvalDelegation.findMany({ where: all ? {} : { OR: [{ delegatorId: me.userId }, { delegateId: me.userId }] }, orderBy: { createdAt: 'desc' } });
    const items = await this.view(rows);
    return { ghiChu: DELEGATION_NOTE, cuaToi: items.filter((i) => i.nguoiUyQuyen.id === me.userId), toiNhan: items.filter((i) => i.nguoiDuocUyQuyen.id === me.userId), ...(all ? { tatCa: items } : {}) };
  }

  /**
   * M14-3b (docs/51 mục M14.6 màn hình 3): danh sách tài khoản nội bộ đang hoạt động (chỉ mã và họ tên) để chọn người được ủy quyền
   * (và người ủy quyền khi lập hộ). Chỉ người lập được ủy quyền (UY_QUYEN_LAP ở bất kỳ đâu hoặc UY_QUYEN_QUAN_LY) mới gọi được.
   */
  @Get('uy-quyen/nguoi-dung')
  async people(@CurrentUser() me: UserContext) {
    if (!canAnywhere(me, 'UY_QUYEN_LAP') && !can(me, 'UY_QUYEN_QUAN_LY', null)) throw new ForbiddenException('Bạn không có quyền lập ủy quyền (cần UY_QUYEN_LAP).');
    const users = await this.prisma.user.findMany({ where: { active: true, external: false }, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' } });
    return users.map((u) => ({ id: u.id, hoTen: u.fullName }));
  }

  @Post('uy-quyen')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(DelegationInput, body);
    const delegatorId = input.nguoiUyQuyenId ?? me.userId;
    const onBehalf = delegatorId !== me.userId;
    if (onBehalf) {
      if (!can(me, 'UY_QUYEN_QUAN_LY', null)) throw new ForbiddenException('Lập ủy quyền hộ người khác cần quyền UY_QUYEN_QUAN_LY toàn công ty.');
      if (!input.vanBan) throw new BadRequestException('Lập ủy quyền hộ người khác phải ghi văn bản ủy quyền.');
    } else if (!canAnywhere(me, 'UY_QUYEN_LAP') && !(await this.headDelegable(me.userId, input.loaiChungTu))) {
      throw new ForbiddenException('Bạn không có quyền lập ủy quyền (cần UY_QUYEN_LAP).');
    }
    const problems: string[] = [];
    if (input.denLuc.getTime() <= input.tuLuc.getTime()) problems.push('Thời điểm kết thúc phải sau thời điểm bắt đầu.');
    if (input.denLuc.getTime() <= Date.now()) problems.push('Thời điểm kết thúc phải ở tương lai.');
    if (input.nguoiDuocUyQuyenId === delegatorId) problems.push('Không tự ủy quyền cho chính mình.');
    if (problems.length) throw new BadRequestException({ message: 'Ủy quyền chưa hợp lệ.', chiTiet: problems });
    const users = await this.prisma.user.findMany({ where: { id: { in: [delegatorId, input.nguoiDuocUyQuyenId] } }, select: { id: true, active: true, external: true, roles: { select: { role: true, projectId: true, orgUnitId: true } } } });
    const delegator = users.find((u) => u.id === delegatorId);
    const delegate = users.find((u) => u.id === input.nguoiDuocUyQuyenId);
    if (!delegator || !delegator.active) throw new NotFoundException('Không tìm thấy người ủy quyền.');
    if (!delegate || !delegate.active || delegate.external) throw new BadRequestException('Người được ủy quyền phải là tài khoản nội bộ đang hoạt động.');
    // Chỉ ủy quyền phần quyền duyệt mình đang có — tính vai trò CỦA CHÍNH người ủy quyền, không tính quyền được người khác ủy quyền
    // (người được ủy quyền không ủy quyền tiếp).
    const approvalRoles = await this.approvalRoles(input.loaiChungTu);
    // M32-3: vai trò theo khu vực/đội tính như vai trò ở từng dự án của đơn vị (không thành vai trò toàn công ty).
    const ownRoles = (await expandRoleScopes(this.prisma, delegator.roles)).filter((r) => approvalRoles.has(r.role) && (input.duAnIds.length === 0 || r.projectId === null || input.duAnIds.includes(r.projectId)));
    if (ownRoles.length === 0 && !(await this.headDelegable(delegatorId, input.loaiChungTu))) throw new ForbiddenException('Người ủy quyền không tự có vai trò duyệt các loại chứng từ, dự án này nên không ủy quyền được (người được ủy quyền không ủy quyền tiếp).');
    const created = await this.prisma.$transaction(async (tx) => {
      const d = await tx.approvalDelegation.create({
        data: { delegatorId, delegateId: input.nguoiDuocUyQuyenId, docTypes: [...new Set(input.loaiChungTu)], projectIds: [...new Set(input.duAnIds)], maxAmount: input.tranSoTien ?? null, validFrom: input.tuLuc, validTo: input.denLuc, reason: input.lyDo, documentRef: input.vanBan ?? null, createdById: me.userId },
      });
      await writeAudit(tx, { entityType: 'ApprovalDelegation', entityId: d.id, action: 'TAO', projectId: null, userId: me.userId, after: d });
      return d;
    });
    return { ghiChu: DELEGATION_NOTE, ...(await this.view([created]))[0] };
  }

  @Post('uy-quyen/:id/thu-hoi')
  async revoke(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const { lyDo } = parseInput(RevokeInput, body ?? {});
    const d = await this.prisma.approvalDelegation.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!d) throw new NotFoundException('Không tìm thấy ủy quyền.');
    const own = d.delegatorId === me.userId && canAnywhere(me, 'UY_QUYEN_LAP');
    if (!own && !can(me, 'UY_QUYEN_QUAN_LY', null)) throw new ForbiddenException('Chỉ người ủy quyền hoặc người có UY_QUYEN_QUAN_LY thu hồi được ủy quyền.');
    if (effectiveDelegationStatus(d, new Date()) !== 'HIEU_LUC') throw new ConflictException('Ủy quyền không còn hiệu lực.');
    const saved = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.approvalDelegation.updateMany({ where: { id: d.id, status: 'HIEU_LUC' }, data: { status: 'THU_HOI', revokedAt: new Date(), revokedById: me.userId } });
      if (changed.count !== 1) throw new ConflictException('Ủy quyền vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'ApprovalDelegation', entityId: d.id, action: 'THU_HOI', projectId: null, userId: me.userId, before: { trangThai: d.status }, after: { trangThai: 'THU_HOI', lyDo: lyDo ?? null } });
      return tx.approvalDelegation.findUniqueOrThrow({ where: { id: d.id } });
    });
    return (await this.view([saved]))[0];
  }
}
