// docs/70: công nhân, đội trưởng chấm vào / ra trên điện thoại kèm GPS.
// CC-QR-1 (docs/76): chấm qua mã QR dán ở cổng gửi thêm maCong — vẫn lấy GPS, vẫn gắn cờ ngoài bán kính.
// Ngoài bán kính công trường thì gắn cờ và câu cảnh báo, vẫn lưu. Chỉ huy (CHAM_CONG_DUYET) ghi nhận ngoại lệ — cờ vẫn còn.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { conflictException, isUniqueViolation, minuteWindow, zSyncKey } from '../offline/sync-key.js';
import { laborConfig } from './labor.controller.js';
import { checkInRadiusM, flagLocation, vietnamDayRange } from './site-check.js';

const PunchInput = z.object({
  loai: z.enum(['VAO', 'RA']),
  viDo: z.number().min(-90).max(90),
  kinhDo: z.number().min(-180).max(180),
  doChinhXacM: z.number().int().min(0).max(100_000).nullable().optional(),
  ghiChu: z.string().trim().max(500).nullable().optional(),
  luc: z.iso.datetime({ offset: true }).optional(),
  /** docs/71: máy sinh khi chấm (kể cả lúc mất mạng). Gửi lại cùng khóa thì trả lượt đã có. */
  khoaDongBo: zSyncKey.optional(),
  /** Người lập chọn giữ cả hai khi đã có lượt cùng loại trong cùng phút. */
  chapNhanTrung: z.boolean().optional(),
  /** CC-QR-1 (docs/76 mục 1): mã QR của cổng vừa quét. Cổng ngừng hoặc mã đã đổi thì từ chối. */
  maCong: z.string().trim().min(1).max(80).optional(),
});

const OverrideInput = z.object({
  lyDo: z.string().trim().min(3, 'Cần ghi lý do ghi nhận (ít nhất 3 ký tự).').max(500),
});

type CheckRow = {
  id: string;
  projectId: string;
  userId: string;
  kind: 'VAO' | 'RA';
  at: Date;
  latitude: { toString(): string };
  longitude: { toString(): string };
  accuracyM: number | null;
  distanceM: number | null;
  radiusM: number | null;
  outsideRadius: boolean;
  unchecked: boolean;
  warning: string | null;
  overrideById: string | null;
  overrideReason: string | null;
  overrideAt: Date | null;
  note: string | null;
  syncKey: string | null;
  gateCodeId: string | null;
  photoStorageKey: string | null;
  photoAt: Date | null;
  photoDeletedAt: Date | null;
};

function view(row: CheckRow, names: Map<string, string>, gates: Map<string, string> = new Map()) {
  return {
    id: row.id,
    duAnId: row.projectId,
    nguoiDungId: row.userId,
    nguoiDung: names.get(row.userId) ?? null,
    loai: row.kind,
    luc: row.at,
    viDo: row.latitude.toString(),
    kinhDo: row.longitude.toString(),
    doChinhXacM: row.accuracyM,
    khoangCachM: row.distanceM,
    banKinhM: row.radiusM,
    ngoaiPhamVi: row.outsideRadius,
    chuaDoiChieu: row.unchecked,
    canhBao: row.warning,
    daGhiNhan: row.overrideAt !== null,
    nguoiGhiNhan: row.overrideById ? (names.get(row.overrideById) ?? null) : null,
    lyDoGhiNhan: row.overrideReason,
    ghiNhanLuc: row.overrideAt,
    ghiChu: row.note,
    khoaDongBo: row.syncKey,
    // CC-QR-1 (docs/76): cách chấm và ảnh khuôn mặt (chỉ cờ; ảnh xem qua đường riêng có ghi nhật ký).
    quaCong: row.gateCodeId ? (gates.get(row.gateCodeId) ?? 'Cổng đã xóa') : null,
    coAnhMat: row.photoStorageKey !== null,
    anhMatLuc: row.photoAt,
    anhMatDaXoa: row.photoDeletedAt !== null,
  };
}

@Controller()
export class SiteCheckController {
  constructor(private readonly prisma: PrismaService) {}

  private seesAll(me: UserContext, projectId: string): boolean {
    return can(me, 'CHAM_CONG_XEM', projectId) || can(me, 'CHAM_CONG_DUYET', projectId);
  }

  @Get('du-an/:projectId/cham-cong-vi-tri')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('tuNgay') from?: string, @Query('denNgay') to?: string, @Query('ngoaiPhamVi') outside?: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    if (!this.seesAll(me, projectId) && !can(me, 'CHAM_CONG_LAP', projectId)) throw new ForbiddenException('Bạn không có quyền xem chấm công theo vị trí của dự án này.');
    const rows = await scoped.siteCheckIn.findMany({
      where: {
        projectId,
        ...(this.seesAll(me, projectId) ? {} : { userId: me.userId }),
        ...(outside === '1' ? { outsideRadius: true } : {}),
        ...(from || to
          ? {
              at: {
                ...(from ? { gte: vietnamDayRange(parseInput(zDate, from)).from } : {}),
                ...(to ? { lt: vietnamDayRange(parseInput(zDate, to)).to } : {}),
              },
            }
          : {}),
      },
      orderBy: { at: 'desc' },
      take: 500,
    });
    const names = await this.names(rows.flatMap((row) => [row.userId, row.overrideById].filter((id): id is string => Boolean(id))));
    const gates = await this.gateNames(rows.map((row) => row.gateCodeId));
    return rows.map((row) => view(row, names, gates));
  }

  @Post('du-an/:projectId/cham-cong-vi-tri')
  async punch(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const project = await this.projectOr404(scoped, projectId);
    requirePermission(me, 'CHAM_CONG_LAP', projectId);
    const input = parseInput(PunchInput, body);
    const at = input.luc ? new Date(input.luc) : new Date();
    if (Number.isNaN(at.getTime()) || at.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException('Thời điểm chấm không được ở tương lai.');
    if (input.khoaDongBo) {
      const again = await this.bySyncKey(input.khoaDongBo, me.userId, projectId);
      if (again) {
        const names = await this.names([again.userId]);
        return { ...view(again, names, await this.gateNames([again.gateCodeId])), daCo: true };
      }
    }
    let gate: { id: string; name: string } | null = null;
    if (input.maCong) {
      const found = await this.prisma.siteGateCode.findUnique({ where: { qrCode: input.maCong } });
      if (!found || found.projectId !== projectId) throw new BadRequestException('Mã cổng không thuộc dự án này. Hãy quét lại mã đang dán ở cổng.');
      if (!found.active) throw new BadRequestException(`Cổng "${found.name}" đã ngừng dùng mã này. Hãy quét lại mã đang dán ở cổng.`);
      gate = { id: found.id, name: found.name };
    }
    const config = await laborConfig(this.prisma);
    const radius = checkInRadiusM(config, project.siteRadiusM);
    const siteLat = project.siteLatitude === null ? null : Number(project.siteLatitude);
    const siteLon = project.siteLongitude === null ? null : Number(project.siteLongitude);
    const flag = flagLocation({ latitude: input.viDo, longitude: input.kinhDo, siteLatitude: siteLat, siteLongitude: siteLon, radiusM: radius });
    if (input.khoaDongBo && !input.chapNhanTrung) {
      const window = minuteWindow(at);
      const clash = await scoped.siteCheckIn.findFirst({
        where: { projectId, userId: me.userId, kind: input.loai, at: { gte: window.from, lt: window.to } },
        select: { id: true },
      });
      if (clash) throw conflictException('Đã có lượt chấm cùng loại trong cùng phút. Giữ cả hai (gửi lại) hoặc bỏ bản trong máy.', clash.id);
    }
    let created: CheckRow;
    try {
      created = await scoped.siteCheckIn.create({
        data: {
          projectId,
          userId: me.userId,
          kind: input.loai,
          at,
          latitude: input.viDo,
          longitude: input.kinhDo,
          accuracyM: input.doChinhXacM ?? null,
          distanceM: flag.khoangCachM,
          radiusM: flag.banKinhM,
          outsideRadius: flag.ngoaiPhamVi,
          unchecked: flag.chuaDoiChieu,
          warning: flag.canhBao,
          note: input.ghiChu || null,
          syncKey: input.khoaDongBo ?? null,
          gateCodeId: gate?.id ?? null,
        },
      });
    } catch (error) {
      if (input.khoaDongBo && isUniqueViolation(error)) {
        const again = await this.bySyncKey(input.khoaDongBo, me.userId, projectId);
        if (again) {
          const names = await this.names([again.userId]);
          return { ...view(again, names, await this.gateNames([again.gateCodeId])), daCo: true };
        }
      }
      throw error;
    }
    await writeAudit(this.prisma, { entityType: 'SiteCheckIn', entityId: created.id, action: 'CHAM', projectId, userId: me.userId, after: { loai: input.loai, ngoaiPhamVi: flag.ngoaiPhamVi, khoangCachM: flag.khoangCachM, khoaDongBo: input.khoaDongBo ?? null, congId: gate?.id ?? null } });
    const names = await this.names([me.userId]);
    return view(created, names, new Map(gate ? [[gate.id, gate.name]] : []));
  }

  /** Ghi nhận ngoại lệ: không xóa cờ ngoài phạm vi, chỉ lưu người ghi nhận và lý do. */
  @Post('cham-cong-vi-tri/:id/ghi-nhan')
  async override(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await this.rowOr404(scoped, id);
    requirePermission(me, 'CHAM_CONG_DUYET', row.projectId);
    if (!row.outsideRadius) throw new BadRequestException('Lượt chấm này không nằm ngoài bán kính nên không cần ghi nhận ngoại lệ.');
    if (row.overrideAt) throw new BadRequestException('Lượt chấm này đã được ghi nhận.');
    const { lyDo } = parseInput(OverrideInput, body);
    const saved = await scoped.siteCheckIn.update({
      where: { id: row.id },
      data: { overrideById: me.userId, overrideReason: lyDo, overrideAt: new Date() },
    });
    await writeAudit(this.prisma, { entityType: 'SiteCheckIn', entityId: row.id, action: 'GHI_NHAN_NGOAI_LE', projectId: row.projectId, userId: me.userId, after: { lyDo } });
    const names = await this.names([saved.userId, me.userId]);
    return view(saved, names, await this.gateNames([saved.gateCodeId]));
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success
      ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true, siteLatitude: true, siteLongitude: true, siteRadiusM: true } })
      : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    return project;
  }

  private async rowOr404(scoped: ScopedPrisma, id: string): Promise<CheckRow> {
    const row = zUuid.safeParse(id).success ? await scoped.siteCheckIn.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy lượt chấm công.');
    return row;
  }

  /** Bản đã ghi với đúng khóa, đúng người, đúng dự án. Khóa của người khác thì từ chối. */
  private async bySyncKey(syncKey: string, userId: string, projectId: string): Promise<CheckRow | null> {
    const row = await this.prisma.siteCheckIn.findUnique({ where: { syncKey } });
    if (!row) return null;
    if (row.userId !== userId || row.projectId !== projectId) throw new ConflictException('Khóa đồng bộ này đã gắn với lượt chấm khác.');
    return row;
  }

  private async gateNames(ids: (string | null)[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (!unique.length) return new Map();
    const gates = await this.prisma.siteGateCode.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
    return new Map(gates.map((gate) => [gate.id, gate.name]));
  }

  private async names(ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const users = await this.prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true } });
    return new Map(users.map((user) => [user.id, user.fullName]));
  }
}
