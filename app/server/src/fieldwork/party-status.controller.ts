// M27-3 (docs/58 mục F.3, F.4, F.5): API trạng thái theo từng bên.
// - Tạo đối tượng (ở bộ điều khiển M10) sinh dòng CHUA_XEM theo cấu hình dự án.
// - Tài khoản ngoài (tư vấn giám sát, chủ đầu tư) chỉ đổi cột của bên mình.
// - Người trong công ty đổi cột nhà thầu, và ghi nhận hộ cột bên ngoài khi bên đó chưa có tài khoản
//   (bắt buộc tên người và tệp — tệp tải lên đối tượng PartyStatusEvidence cùng mã đối tượng).
// - Mỗi lần đổi là một dòng mới. Không có đường dẫn sửa, xóa.
// Cấu hình dự án: người có HO_SO_DU_AN_QUAN_LY trên dự án, hoặc quản trị (NGUOI_DUNG_QUAN_LY). Không thêm quyền mới.
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { BEN_GIAM_SAT, ExternalAllowed, externalGateOpen, hasExternalRole } from '../access/external-access.js';
import type { Permission } from '../access/permissions.js';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { projectOr404, userNames, zOptionalText } from './fieldwork-queries.js';
import {
  decidePartyUpdate,
  latestByParty,
  normalizeParties,
  PARTY_CONFIG_TYPES,
  PARTY_OBJECT_TYPES,
  PARTY_PROCESS_PERMISSIONS,
  PARTY_SIDES,
  PARTY_STATES,
  trackingFromRow,
  type PartyObjectType,
  type PartySide,
  type PartyState,
  type PartyTracking,
} from './party-status.js';

const EVIDENCE = 'PartyStatusEvidence';

const ConfigInput = z.object({
  TON_TAI: z.array(z.enum(PARTY_SIDES)).max(PARTY_SIDES.length),
  HOI_DAP: z.array(z.enum(PARTY_SIDES)).max(PARTY_SIDES.length),
  DE_TRINH: z.array(z.enum(PARTY_SIDES)).max(PARTY_SIDES.length),
}).superRefine((value, ctx) => {
  for (const key of PARTY_CONFIG_TYPES) {
    if (new Set(value[key]).size !== value[key].length) ctx.addIssue({ code: 'custom', path: [key], message: 'Mỗi bên chỉ khai một lần.' });
  }
});

const UpdateInput = z.object({
  ben: z.enum(PARTY_SIDES),
  trangThai: z.enum(PARTY_STATES),
  ghiChu: zOptionalText(2000),
  tenNguoi: zOptionalText(200),
  tepDinhKemId: zUuid.nullable().optional(),
});

const MISSING: Record<PartyObjectType, string> = {
  TON_TAI: 'Không tìm thấy tồn tại.',
  HOI_DAP: 'Không tìm thấy phiếu hỏi đáp.',
  DE_TRINH: 'Không tìm thấy đề trình.',
  NCR: 'Không tìm thấy NCR.',
};

type StatusRow = {
  id: string;
  party: PartySide;
  status: PartyState;
  seq: number;
  note: string | null;
  recordedName: string | null;
  onBehalf: boolean;
  attachmentId: string | null;
  updatedById: string | null;
  createdAt: Date;
};

@Controller()
export class PartyStatusController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/trang-thai-ben/cau-hinh')
  async getConfig(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    return this.configView(await this.trackingOf(scoped, projectId));
  }

  @Put('du-an/:projectId/trang-thai-ben/cau-hinh')
  async setConfig(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    if (!can(me, 'HO_SO_DU_AN_QUAN_LY', projectId) && !can(me, 'NGUOI_DUNG_QUAN_LY', null)) {
      throw new ForbiddenException('Bạn không có quyền sửa cấu hình trạng thái theo bên của dự án (cần quyền HO_SO_DU_AN_QUAN_LY).');
    }
    const input = parseInput(ConfigInput, body);
    const tracking: PartyTracking = {
      TON_TAI: normalizeParties(input.TON_TAI),
      HOI_DAP: normalizeParties(input.HOI_DAP),
      DE_TRINH: normalizeParties(input.DE_TRINH),
    };
    const before = await this.trackingOf(scoped, projectId);
    await scoped.projectPartySetting.upsert({
      where: { projectId },
      create: { projectId, tonTai: tracking.TON_TAI, hoiDap: tracking.HOI_DAP, deTrinh: tracking.DE_TRINH, updatedById: me.userId },
      update: { tonTai: tracking.TON_TAI, hoiDap: tracking.HOI_DAP, deTrinh: tracking.DE_TRINH, updatedById: me.userId },
    });
    await writeAudit(this.prisma, {
      entityType: 'ProjectPartySetting', entityId: projectId, action: 'SUA', projectId, userId: me.userId, before, after: { macDinh: false, ...tracking },
    });
    return this.configView({ macDinh: false, tracking });
  }

  // M27-4: trạng thái hiện tại (seq lớn nhất của từng bên) cho danh sách. Chỉ đối tượng người này xem được,
  // nên nháp đề trình không lọt sang tư vấn giám sát dù dòng PartyStatus không tự lọc theo tài khoản ngoài.
  @ExternalAllowed(...BEN_GIAM_SAT)
  @Get('du-an/:projectId/trang-thai-ben')
  async listCurrent(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('loai') loai?: string) {
    if (!loai || !(PARTY_OBJECT_TYPES as readonly string[]).includes(loai)) {
      throw new BadRequestException('Cần loại đối tượng TON_TAI, HOI_DAP, DE_TRINH hoặc NCR.');
    }
    const objectType = loai as PartyObjectType;
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    if (objectType === 'NCR') assertNcrGate(me, projectId);
    const ids = await this.visibleIds(scoped, objectType, projectId);
    const rows = ids.length === 0
      ? []
      : await scoped.partyStatus.findMany({
          where: { objectType, objectId: { in: ids } },
          select: { objectId: true, party: true, status: true, seq: true },
        });
    const grouped = new Map<string, typeof rows>();
    for (const row of rows) {
      const list = grouped.get(row.objectId) ?? [];
      list.push(row);
      grouped.set(row.objectId, list);
    }
    return {
      loai: objectType,
      muc: ids.map((doiTuongId) => ({
        doiTuongId,
        hienTai: latestByParty(grouped.get(doiTuongId) ?? []).map((row) => ({ ben: row.party, trangThai: row.status })),
      })),
    };
  }

  @ExternalAllowed(...BEN_GIAM_SAT)
  @Get('ton-tai/:id/trang-thai-ben')
  issueGet(@CurrentUser() me: UserContext, @Param('id') id: string) {
    return this.read(me, 'TON_TAI', id);
  }

  @ExternalAllowed(...BEN_GIAM_SAT)
  @Post('ton-tai/:id/trang-thai-ben')
  issuePost(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.update(me, 'TON_TAI', id, body);
  }

  @ExternalAllowed(...BEN_GIAM_SAT)
  @Get('hoi-dap/:id/trang-thai-ben')
  rfiGet(@CurrentUser() me: UserContext, @Param('id') id: string) {
    return this.read(me, 'HOI_DAP', id);
  }

  @ExternalAllowed(...BEN_GIAM_SAT)
  @Post('hoi-dap/:id/trang-thai-ben')
  rfiPost(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.update(me, 'HOI_DAP', id, body);
  }

  @ExternalAllowed(...BEN_GIAM_SAT)
  @Get('de-trinh/:id/trang-thai-ben')
  submittalGet(@CurrentUser() me: UserContext, @Param('id') id: string) {
    return this.read(me, 'DE_TRINH', id);
  }

  @ExternalAllowed(...BEN_GIAM_SAT)
  @Post('de-trinh/:id/trang-thai-ben')
  submittalPost(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.update(me, 'DE_TRINH', id, body);
  }

  // M31-3 (docs/64 mục 4.2, 10): trạng thái theo bên của NCR. Tư vấn giám sát chỉ khi dự án bật `tuVanGiamSatXemChatLuong`; chủ đầu tư không mở.
  @ExternalAllowed('TU_VAN_GIAM_SAT')
  @Get('chat-luong/ncr/:id/trang-thai-ben')
  ncrGet(@CurrentUser() me: UserContext, @Param('id') id: string) {
    return this.read(me, 'NCR', id);
  }

  @ExternalAllowed('TU_VAN_GIAM_SAT')
  @Post('chat-luong/ncr/:id/trang-thai-ben')
  ncrPost(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.update(me, 'NCR', id, body);
  }

  private async read(me: UserContext, objectType: PartyObjectType, objectId: string) {
    const scoped = this.prisma.forUser(me);
    const projectId = await this.projectOf(scoped, objectType, objectId);
    if (objectType === 'NCR') assertNcrGate(me, projectId);
    return this.view(me, scoped, objectType, objectId, projectId);
  }

  private async update(me: UserContext, objectType: PartyObjectType, objectId: string, body: unknown) {
    const scoped = this.prisma.forUser(me);
    const projectId = await this.projectOf(scoped, objectType, objectId);
    if (objectType === 'NCR') assertNcrGate(me, projectId);
    const input = parseInput(UpdateInput, body);
    const name = input.tenNguoi?.trim() || null;
    const fileId = input.tepDinhKemId || null;
    const rows = await this.rowsOf(scoped, objectType, objectId);
    const tracked = [...new Set(rows.map((row) => row.party))];
    const decision = decidePartyUpdate({
      external: me.external === true,
      ownParties: ownParties(me, projectId),
      party: input.ben,
      tracked,
      permissions: permissionsOf(me, projectId),
      objectType,
      partyHasAccount: input.ben === 'NHA_THAU' ? false : await this.partyHasAccount(projectId, input.ben),
      hasName: Boolean(name),
      hasFile: Boolean(fileId),
    });
    if (!decision.ok) {
      if (decision.httpStatus === 403) throw new ForbiddenException(decision.message);
      throw new BadRequestException(decision.message);
    }
    if (decision.mode === 'ghi-nhan-ho') await this.assertEvidence(scoped, projectId, objectId, fileId!);

    await scoped.$transaction(async (tx) => {
      await lockObject(tx, objectType, objectId);
      if (decision.mode === 'ghi-nhan-ho' && await tx.partyStatus.findFirst({ where: { attachmentId: fileId! }, select: { id: true } })) {
        throw new BadRequestException('Tệp này đã được dùng cho một lần ghi nhận.');
      }
      const max = await tx.partyStatus.aggregate({ where: { objectType, objectId, party: input.ben }, _max: { seq: true } });
      const seq = (max._max.seq ?? 0) + 1;
      if (seq === 1) throw new BadRequestException('Bên này không được theo dõi trên đối tượng này.');
      const created = await tx.partyStatus.create({
        data: {
          projectId,
          objectType,
          objectId,
          party: input.ben,
          status: input.trangThai,
          seq,
          note: input.ghiChu || null,
          recordedName: decision.mode === 'ghi-nhan-ho' ? name : null,
          onBehalf: decision.mode === 'ghi-nhan-ho',
          attachmentId: decision.mode === 'ghi-nhan-ho' ? fileId : null,
          updatedById: me.userId,
        },
      });
      await writeAudit(tx, {
        entityType: 'PartyStatus',
        entityId: created.id,
        action: 'CAP_NHAT',
        projectId,
        userId: me.userId,
        after: { loai: objectType, doiTuongId: objectId, ben: input.ben, trangThai: input.trangThai, ghiNhanHo: decision.mode === 'ghi-nhan-ho', tenNguoi: decision.mode === 'ghi-nhan-ho' ? name : null },
      });
    });
    return this.view(me, scoped, objectType, objectId, projectId);
  }

  private async projectOf(scoped: ScopedPrisma, objectType: PartyObjectType, objectId: string): Promise<string> {
    if (!zUuid.safeParse(objectId).success) throw new NotFoundException(MISSING[objectType]);
    const row = objectType === 'TON_TAI'
      ? await scoped.siteIssue.findUnique({ where: { id: objectId }, select: { projectId: true } })
      : objectType === 'NCR'
        ? await scoped.nonConformance.findUnique({ where: { id: objectId }, select: { projectId: true } })
      : objectType === 'HOI_DAP'
        ? await scoped.rfi.findUnique({ where: { id: objectId }, select: { projectId: true } })
        : await scoped.submittal.findUnique({ where: { id: objectId }, select: { projectId: true } });
    if (!row) throw new NotFoundException(MISSING[objectType]);
    return row.projectId;
  }

  private async rowsOf(scoped: ScopedPrisma, objectType: PartyObjectType, objectId: string): Promise<StatusRow[]> {
    return scoped.partyStatus.findMany({ where: { objectType, objectId }, orderBy: [{ seq: 'asc' }, { createdAt: 'asc' }] });
  }

  private async view(me: UserContext, scoped: ScopedPrisma, objectType: PartyObjectType, objectId: string, projectId: string) {
    const rows = await this.rowsOf(scoped, objectType, objectId);
    const names = await userNames(this.prisma, rows.map((row) => row.updatedById));
    const viewOf = (row: StatusRow) => ({
      id: row.id,
      ben: row.party,
      trangThai: row.status,
      ghiChu: row.note,
      tenNguoi: row.recordedName,
      ghiNhanHo: row.onBehalf,
      tepId: row.attachmentId,
      nguoiCapNhatId: row.updatedById,
      nguoiCapNhat: row.updatedById ? (names.get(row.updatedById) ?? null) : null,
      luc: row.createdAt,
      thuTu: row.seq,
    });
    // Tài khoản ngoài không được biết bên kia đã có tài khoản hay chưa. Người trong công ty dùng cờ này để ẩn nút ghi nhận hộ.
    const coTaiKhoan = me.external
      ? null
      : {
          TU_VAN_GIAM_SAT: await this.partyHasAccount(projectId, 'TU_VAN_GIAM_SAT'),
          CHU_DAU_TU: await this.partyHasAccount(projectId, 'CHU_DAU_TU'),
        };
    return { loai: objectType, doiTuongId: objectId, duAnId: projectId, coTaiKhoan, hienTai: latestByParty(rows).map(viewOf), lichSu: rows.map(viewOf) };
  }

  /** Cùng cửa sổ 1000 dòng, mới nhất trước, với danh sách đề trình / hỏi đáp / tồn tại — và đã qua lọc tài khoản ngoài. */
  private async visibleIds(scoped: ScopedPrisma, objectType: PartyObjectType, projectId: string): Promise<string[]> {
    const where = { projectId };
    const rows = objectType === 'TON_TAI'
      ? await scoped.siteIssue.findMany({ where, orderBy: { seq: 'desc' }, take: 1000, select: { id: true } })
      : objectType === 'NCR'
        ? await scoped.nonConformance.findMany({ where, orderBy: { seq: 'desc' }, take: 1000, select: { id: true } })
      : objectType === 'HOI_DAP'
        ? await scoped.rfi.findMany({ where, orderBy: { seq: 'desc' }, take: 1000, select: { id: true } })
        : await scoped.submittal.findMany({ where, orderBy: { seq: 'desc' }, take: 1000, select: { id: true } });
    return rows.map((row) => row.id);
  }

  private async trackingOf(scoped: ScopedPrisma, projectId: string): Promise<{ macDinh: boolean; tracking: PartyTracking }> {
    const row = await scoped.projectPartySetting.findUnique({ where: { projectId } });
    return trackingFromRow(row);
  }

  private configView(value: { macDinh: boolean; tracking: PartyTracking }) {
    return { macDinh: value.macDinh, ...value.tracking };
  }

  /** Tài khoản ngoài còn hiệu lực của đúng bên trên dự án (hết hạn, đã khóa, đã xóa dữ liệu = chưa có tài khoản). */
  private async partyHasAccount(projectId: string, party: 'TU_VAN_GIAM_SAT' | 'CHU_DAU_TU'): Promise<boolean> {
    const now = new Date();
    const found = await this.prisma.roleAssignment.findFirst({
      where: {
        projectId,
        role: party,
        user: { external: true, active: true, personalDataErasedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      },
      select: { id: true },
    });
    return Boolean(found);
  }

  private async assertEvidence(scoped: ScopedPrisma, projectId: string, objectId: string, fileId: string): Promise<void> {
    const file = await scoped.attachment.findUnique({ where: { id: fileId }, select: { projectId: true, entityType: true, entityId: true } });
    if (!file || file.projectId !== projectId || file.entityType !== EVIDENCE || file.entityId !== objectId) {
      throw new BadRequestException('Tệp đính kèm không thuộc đối tượng này hoặc không phải văn bản ghi nhận hộ.');
    }
  }
}

/** M31-3: NCR chỉ mở cho tư vấn giám sát khi dự án bật cờ chất lượng (tài khoản trong công ty: bỏ qua). */
function assertNcrGate(me: UserContext, projectId: string): void {
  if (!externalGateOpen(me, projectId, { TU_VAN_GIAM_SAT: 'tuVanGiamSatXemChatLuong' })) throw new ForbiddenException('Dự án chưa mở dữ liệu chất lượng cho tài khoản của bạn.');
}

function ownParties(me: UserContext, projectId: string): PartySide[] {
  if (!me.external) return [];
  return PARTY_SIDES.filter((party) => party !== 'NHA_THAU' && hasExternalRole(me, projectId, party));
}

function permissionsOf(me: UserContext, projectId: string): Permission[] {
  const all = [...new Set(PARTY_OBJECT_TYPES.flatMap((objectType) => PARTY_PROCESS_PERMISSIONS[objectType]))] as Permission[];
  return all.filter((permission) => can(me, permission, projectId));
}

/** Khóa dòng đối tượng để hai lần cập nhật cùng lúc không trùng seq. */
async function lockObject(tx: { $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown> }, objectType: PartyObjectType, objectId: string): Promise<void> {
  if (objectType === 'TON_TAI') await tx.$queryRaw`SELECT id FROM "SiteIssue" WHERE id = ${objectId}::uuid FOR UPDATE`;
  else if (objectType === 'NCR') await tx.$queryRaw`SELECT id FROM "NonConformance" WHERE id = ${objectId}::uuid FOR UPDATE`;
  else if (objectType === 'HOI_DAP') await tx.$queryRaw`SELECT id FROM "Rfi" WHERE id = ${objectId}::uuid FOR UPDATE`;
  else await tx.$queryRaw`SELECT id FROM "Submittal" WHERE id = ${objectId}::uuid FOR UPDATE`;
}
