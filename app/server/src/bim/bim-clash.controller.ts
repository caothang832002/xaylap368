// VC-7 (docs/74): kiểm xung đột giữa hai mô hình IFC theo hộp bao cấu kiện, tạo tồn tại hiện trường ghim trên mô hình.
// Lưu ý: kết quả kiểm theo hộp bao chỉ là gợi ý để kỹ sư xem lại; không thay kiểm tra thiết kế chi tiết.
// Tài khoản ngoài bị chặn mặc định (không gắn @ExternalAllowed), mọi truy vấn theo dự án đi qua PrismaService.forUser(me).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { readStoredFile } from '../attachments/file-store.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { ISSUE_KINDS, ISSUE_SEVERITIES, numberOf } from '../fieldwork/fieldwork-calc.js';
import { linkProblems, userNames, zOptionalText, zText } from '../fieldwork/fieldwork-queries.js';
import { seedPartyStatus } from '../fieldwork/party-status.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { CLASH_DISCLAIMER, CLASH_LIMIT, detectBoxClashes, extractIfcBoundingBoxes } from './ifc-clash.js';

const BATCH_CREATE_LIMIT = 100;

const RunClashInput = z.object({
  moHinhAId: zUuid,
  moHinhBId: zUuid,
  dungSaiMm: z.number().int().min(0).max(5000).optional(),
  ghiChu: zOptionalText(1000),
});

const CreateIssueFromClashInput = z.object({
  loai: z.enum(ISSUE_KINDS).optional(),
  mucDo: z.enum(ISSUE_SEVERITIES).optional(),
  tieuDe: zOptionalText(300),
  moTa: zOptionalText(5000),
  viTri: zOptionalText(300),
  hangMucId: zUuid.nullable().optional(),
  nguoiChiuTrachNhiem: zText(200, 'Phải ghi người hoặc đơn vị chịu trách nhiệm sửa.'),
  doiTacChiuTrachNhiemId: zUuid.nullable().optional(),
  hanSua: zDate,
});

const BatchCreateIssuesInput = z.object({
  xungDotIds: z.array(zUuid).min(1).max(BATCH_CREATE_LIMIT).optional(),
  loai: z.enum(ISSUE_KINDS).optional(),
  mucDo: z.enum(ISSUE_SEVERITIES).optional(),
  hangMucId: zUuid.nullable().optional(),
  nguoiChiuTrachNhiem: zText(200, 'Phải ghi người hoặc đơn vị chịu trách nhiệm sửa.'),
  doiTacChiuTrachNhiemId: zUuid.nullable().optional(),
  hanSua: zDate,
});

const IgnoreInput = z.object({
  lyDo: zOptionalText(1000),
});

function canRunClash(me: UserContext, projectId: string): boolean {
  return can(me, 'BAN_VE_SUA', projectId) || can(me, 'TON_TAI_MO', projectId);
}

function shortElementLabel(expressId: number, type: string, name: string | null): string {
  return name ? `${name} (#${expressId})` : `${type} #${expressId}`;
}

function fullElementLabel(expressId: number, type: string, name: string | null, globalId: string | null): string {
  const base = name ? `${name} (#${expressId}, ${type})` : `${type} #${expressId}`;
  return globalId ? `${base} [GlobalId: ${globalId}]` : base;
}

function defaultClashTitle(item: { expressIdA: number; typeA: string; nameA: string | null; expressIdB: number; typeB: string; nameB: string | null }): string {
  const a = shortElementLabel(item.expressIdA, item.typeA, item.nameA);
  const b = shortElementLabel(item.expressIdB, item.typeB, item.nameB);
  return `Xung đột BIM: ${a} ↔ ${b}`.slice(0, 300);
}

function defaultClashLocation(
  run: { modelAName: string; modelBName: string },
  item: { expressIdA: number; expressIdB: number; centerXM: number; centerYM: number; centerZM: number },
): string {
  return `${run.modelAName} (#${item.expressIdA}) ↔ ${run.modelBName} (#${item.expressIdB}) · tâm (${item.centerXM}; ${item.centerYM}; ${item.centerZM}) m`.slice(0, 300);
}

function defaultClashDescription(
  run: { modelAName: string; modelBName: string },
  item: {
    expressIdA: number;
    globalIdA: string | null;
    typeA: string;
    nameA: string | null;
    expressIdB: number;
    globalIdB: string | null;
    typeB: string;
    nameB: string | null;
    penetrationMm: number;
    overlapXMm: number;
    overlapYMm: number;
    overlapZMm: number;
    centerXM: number;
    centerYM: number;
    centerZM: number;
  },
): string {
  return [
    'Gợi ý từ kiểm xung đột hộp bao cấu kiện giữa hai mô hình IFC (cần kỹ sư xem lại trên mô hình chi tiết):',
    `- Mô hình A (${run.modelAName}): ${fullElementLabel(item.expressIdA, item.typeA, item.nameA, item.globalIdA)}`,
    `- Mô hình B (${run.modelBName}): ${fullElementLabel(item.expressIdB, item.typeB, item.nameB, item.globalIdB)}`,
    `- Độ xâm nhập nhỏ nhất: ${item.penetrationMm} mm (vùng giao ${item.overlapXMm} × ${item.overlapYMm} × ${item.overlapZMm} mm, tâm ${item.centerXM}; ${item.centerYM}; ${item.centerZM} m).`,
  ].join('\n');
}

@Controller()
export class BimClashController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/mo-hinh/xung-dot')
  async listRuns(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    const runs = await scoped.bimClashRun.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { items: { select: { status: true } } },
    });
    const names = await userNames(this.prisma, runs.map((r) => r.createdById));
    return runs.map((run) => {
      let choXem = 0;
      let daTaoTonTai = 0;
      let boQua = 0;
      for (const it of run.items) {
        if (it.status === 'DA_TAO_TON_TAI') daTaoTonTai += 1;
        else if (it.status === 'BO_QUA') boQua += 1;
        else choXem += 1;
      }
      return {
        id: run.id,
        duAnId: run.projectId,
        moHinhAId: run.modelAId,
        moHinhBId: run.modelBId,
        tenMoHinhA: run.modelAName,
        tenMoHinhB: run.modelBName,
        dungSaiMm: run.toleranceMm,
        soHopBaoA: run.boxCountA,
        soHopBaoB: run.boxCountB,
        soXungDot: run.clashCount,
        cat: run.truncated,
        ghiChu: run.note,
        nguoiKiem: run.createdById ? (names.get(run.createdById) ?? null) : null,
        luc: run.createdAt,
        demTrangThai: { choXem, daTaoTonTai, boQua },
      };
    });
  }

  @Post('du-an/:projectId/mo-hinh/kiem-xung-dot')
  async runClashCheck(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    if (!canRunClash(me, projectId)) {
      throw new ForbiddenException('Bạn không có quyền chạy kiểm xung đột mô hình ở dự án này.');
    }
    const input = parseInput(RunClashInput, body);
    if (input.moHinhAId === input.moHinhBId) {
      throw new BadRequestException('Hãy chọn hai mô hình khác nhau để kiểm xung đột.');
    }
    const [modelA, modelB] = await Promise.all([
      scoped.bimModel.findFirst({ where: { id: input.moHinhAId, projectId }, select: { id: true, name: true, seq: true, label: true, storageKey: true } }),
      scoped.bimModel.findFirst({ where: { id: input.moHinhBId, projectId }, select: { id: true, name: true, seq: true, label: true, storageKey: true } }),
    ]);
    if (!modelA || !modelB) {
      throw new NotFoundException('Không tìm thấy một hoặc cả hai mô hình trong dự án này.');
    }

    let bytesA: Buffer;
    let bytesB: Buffer;
    try {
      [bytesA, bytesB] = await Promise.all([readStoredFile(modelA.storageKey), readStoredFile(modelB.storageKey)]);
    } catch {
      throw new BadRequestException('Không đọc được tệp IFC của mô hình đã chọn.');
    }

    const parsedA = extractIfcBoundingBoxes(bytesA.toString('utf8'));
    const parsedB = extractIfcBoundingBoxes(bytesB.toString('utf8'));
    const toleranceMm = input.dungSaiMm ?? 0;
    const detected = detectBoxClashes(parsedA.boxes, parsedB.boxes, { toleranceMm, limit: CLASH_LIMIT });

    const labelOf = (m: { name: string; seq: number; label: string | null }) =>
      `${m.name} (Bản ${m.seq}${m.label ? ` - ${m.label}` : ''})`.slice(0, 220);
    const nameA = labelOf(modelA);
    const nameB = labelOf(modelB);

    const run = await scoped.$transaction(async (tx) => {
      const savedRun = await tx.bimClashRun.create({
        data: {
          projectId,
          modelAId: modelA.id,
          modelBId: modelB.id,
          modelAName: nameA,
          modelBName: nameB,
          toleranceMm,
          boxCountA: parsedA.boxes.length,
          boxCountB: parsedB.boxes.length,
          clashCount: detected.clashes.length,
          truncated: detected.truncated,
          note: input.ghiChu || null,
          createdById: me.userId,
        },
      });
      if (detected.clashes.length > 0) {
        await tx.bimClashItem.createMany({
          data: detected.clashes.map((c, idx) => ({
            projectId,
            runId: savedRun.id,
            seq: idx + 1,
            expressIdA: c.expressIdA,
            globalIdA: c.globalIdA,
            typeA: c.typeA,
            nameA: c.nameA,
            expressIdB: c.expressIdB,
            globalIdB: c.globalIdB,
            typeB: c.typeB,
            nameB: c.nameB,
            penetrationMm: c.penetrationMm,
            overlapXMm: c.overlapXMm,
            overlapYMm: c.overlapYMm,
            overlapZMm: c.overlapZMm,
            centerXM: c.centerXM,
            centerYM: c.centerYM,
            centerZM: c.centerZM,
          })),
        });
      }
      await writeAudit(tx, {
        entityType: 'BimClashRun',
        entityId: savedRun.id,
        action: 'KIEM_XUNG_DOT',
        projectId,
        userId: me.userId,
        after: {
          moHinhAId: modelA.id,
          moHinhBId: modelB.id,
          dungSaiMm: toleranceMm,
          soHopBaoA: parsedA.boxes.length,
          soHopBaoB: parsedB.boxes.length,
          soXungDot: detected.clashes.length,
          cat: detected.truncated,
        },
      });
      return savedRun;
    });

    return this.runDetailView(scoped, run.id);
  }

  @Get('luot-xung-dot-bim/:runId')
  async runDetail(@CurrentUser() me: UserContext, @Param('runId') runId: string) {
    const scoped = this.prisma.forUser(me);
    if (!zUuid.safeParse(runId).success) throw new NotFoundException('Không tìm thấy lượt kiểm xung đột.');
    return this.runDetailView(scoped, runId);
  }

  @Post('xung-dot-bim/:clashId/tao-ton-tai')
  async createIssueFromClash(@CurrentUser() me: UserContext, @Param('clashId') clashId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const item = await this.itemOr404(scoped, clashId);
    requirePermission(me, 'TON_TAI_MO', item.projectId);
    if (item.status === 'DA_TAO_TON_TAI' || item.siteIssueId) {
      throw new ConflictException('Xung đột này đã được tạo tồn tại rồi.');
    }
    const input = parseInput(CreateIssueFromClashInput, body);
    const problems = await linkProblems(scoped, this.prisma, item.projectId, {
      wbsNodeId: input.hangMucId,
      partnerId: input.doiTacChiuTrachNhiemId,
    });
    if (problems.length) throw new BadRequestException({ message: 'Thông tin tồn tại chưa hợp lệ.', chiTiet: problems });

    const title = input.tieuDe?.trim() || defaultClashTitle(item);
    const location = input.viTri?.trim() || defaultClashLocation(item.run, item);
    const description = input.moTa?.trim() || defaultClashDescription(item.run, item);
    const kind = input.loai ?? 'CHAT_LUONG';
    const severity = input.mucDo ?? 'TRUNG_BINH';

    const result = await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${item.projectId}::uuid FOR UPDATE`;
      const fresh = await tx.bimClashItem.findUnique({ where: { id: item.id } });
      if (!fresh || fresh.siteIssueId || fresh.status === 'DA_TAO_TON_TAI') {
        throw new ConflictException('Xung đột này đã được tạo tồn tại rồi.');
      }
      const seq = ((await tx.siteIssue.aggregate({ where: { projectId: item.projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const issue = await tx.siteIssue.create({
        data: {
          projectId: item.projectId,
          seq,
          number: numberOf('TT', seq),
          kind,
          severity,
          title,
          description,
          location,
          wbsNodeId: input.hangMucId ?? null,
          responsibleName: input.nguoiChiuTrachNhiem,
          responsiblePartnerId: input.doiTacChiuTrachNhiemId ?? null,
          dueDate: input.hanSua,
          sourceType: 'XUNG_DOT_BIM',
          sourceId: item.id,
          createdById: me.userId,
        },
      });
      await seedPartyStatus(tx, item.projectId, 'TON_TAI', issue.id);
      await writeAudit(tx, { entityType: 'SiteIssue', entityId: issue.id, action: 'MO', projectId: item.projectId, userId: me.userId, after: issue });

      const pinTitle = `${issue.number} ${issue.title}`.slice(0, 300);
      const pinA = await tx.bimPin.create({
        data: {
          projectId: item.projectId,
          modelId: item.run.modelAId,
          expressId: item.expressIdA,
          globalId: item.globalIdA,
          kind: 'TON_TAI',
          siteIssueId: issue.id,
          title: pinTitle,
          note: `Xung đột với ${item.run.modelBName}: ${shortElementLabel(item.expressIdB, item.typeB, item.nameB)} (xâm nhập ${item.penetrationMm} mm).`,
          createdById: me.userId,
        },
      });
      const pinB = await tx.bimPin.create({
        data: {
          projectId: item.projectId,
          modelId: item.run.modelBId,
          expressId: item.expressIdB,
          globalId: item.globalIdB,
          kind: 'TON_TAI',
          siteIssueId: issue.id,
          title: pinTitle,
          note: `Xung đột với ${item.run.modelAName}: ${shortElementLabel(item.expressIdA, item.typeA, item.nameA)} (xâm nhập ${item.penetrationMm} mm).`,
          createdById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'BimPin', entityId: pinA.id, action: 'TAO', projectId: item.projectId, userId: me.userId, after: { moHinhId: pinA.modelId, expressId: pinA.expressId, tonTaiId: issue.id, xungDotId: item.id } });
      await writeAudit(tx, { entityType: 'BimPin', entityId: pinB.id, action: 'TAO', projectId: item.projectId, userId: me.userId, after: { moHinhId: pinB.modelId, expressId: pinB.expressId, tonTaiId: issue.id, xungDotId: item.id } });

      await tx.bimClashItem.update({
        where: { id: item.id },
        data: { status: 'DA_TAO_TON_TAI', siteIssueId: issue.id, pinAId: pinA.id, pinBId: pinB.id, ignoreReason: null, ignoredById: null, ignoredAt: null },
      });
      return { issue, pinA, pinB };
    });

    return {
      xungDotId: item.id,
      trangThai: 'DA_TAO_TON_TAI',
      tonTai: { id: result.issue.id, so: result.issue.number, tieuDe: result.issue.title, trangThai: result.issue.status },
      ghimA: { id: result.pinA.id, moHinhId: result.pinA.modelId, expressId: result.pinA.expressId },
      ghimB: { id: result.pinB.id, moHinhId: result.pinB.modelId, expressId: result.pinB.expressId },
    };
  }

  @Post('luot-xung-dot-bim/:runId/tao-ton-tai-hang-loat')
  async batchCreateIssues(@CurrentUser() me: UserContext, @Param('runId') runId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const run = zUuid.safeParse(runId).success ? await scoped.bimClashRun.findUnique({ where: { id: runId } }) : null;
    if (!run) throw new NotFoundException('Không tìm thấy lượt kiểm xung đột.');
    requirePermission(me, 'TON_TAI_MO', run.projectId);
    const input = parseInput(BatchCreateIssuesInput, body);
    const problems = await linkProblems(scoped, this.prisma, run.projectId, {
      wbsNodeId: input.hangMucId,
      partnerId: input.doiTacChiuTrachNhiemId,
    });
    if (problems.length) throw new BadRequestException({ message: 'Thông tin tồn tại chưa hợp lệ.', chiTiet: problems });

    const kind = input.loai ?? 'CHAT_LUONG';
    const severity = input.mucDo ?? 'TRUNG_BINH';

    const result = await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${run.projectId}::uuid FOR UPDATE`;
      const items = input.xungDotIds
        ? await tx.bimClashItem.findMany({ where: { runId: run.id, id: { in: input.xungDotIds } }, orderBy: { seq: 'asc' } })
        : await tx.bimClashItem.findMany({ where: { runId: run.id, status: 'CHO_XEM', siteIssueId: null }, orderBy: { seq: 'asc' }, take: BATCH_CREATE_LIMIT });

      if (input.xungDotIds && items.length !== new Set(input.xungDotIds).size) {
        throw new BadRequestException('Có mã xung đột không thuộc lượt kiểm này.');
      }

      let seq = (await tx.siteIssue.aggregate({ where: { projectId: run.projectId }, _max: { seq: true } }))._max.seq ?? 0;
      const created: { xungDotId: string; tonTaiId: string; soTonTai: string; ghimAId: string; ghimBId: string }[] = [];
      let skipped = 0;

      for (const item of items) {
        if (item.status !== 'CHO_XEM' || item.siteIssueId) {
          skipped += 1;
          continue;
        }
        seq += 1;
        const title = defaultClashTitle(item);
        const issue = await tx.siteIssue.create({
          data: {
            projectId: run.projectId,
            seq,
            number: numberOf('TT', seq),
            kind,
            severity,
            title,
            description: defaultClashDescription(run, item),
            location: defaultClashLocation(run, item),
            wbsNodeId: input.hangMucId ?? null,
            responsibleName: input.nguoiChiuTrachNhiem,
            responsiblePartnerId: input.doiTacChiuTrachNhiemId ?? null,
            dueDate: input.hanSua,
            sourceType: 'XUNG_DOT_BIM',
            sourceId: item.id,
            createdById: me.userId,
          },
        });
        await seedPartyStatus(tx, run.projectId, 'TON_TAI', issue.id);
        await writeAudit(tx, { entityType: 'SiteIssue', entityId: issue.id, action: 'MO', projectId: run.projectId, userId: me.userId, after: issue });

        const pinTitle = `${issue.number} ${issue.title}`.slice(0, 300);
        const pinA = await tx.bimPin.create({
          data: {
            projectId: run.projectId,
            modelId: run.modelAId,
            expressId: item.expressIdA,
            globalId: item.globalIdA,
            kind: 'TON_TAI',
            siteIssueId: issue.id,
            title: pinTitle,
            note: `Xung đột với ${run.modelBName}: ${shortElementLabel(item.expressIdB, item.typeB, item.nameB)} (xâm nhập ${item.penetrationMm} mm).`,
            createdById: me.userId,
          },
        });
        const pinB = await tx.bimPin.create({
          data: {
            projectId: run.projectId,
            modelId: run.modelBId,
            expressId: item.expressIdB,
            globalId: item.globalIdB,
            kind: 'TON_TAI',
            siteIssueId: issue.id,
            title: pinTitle,
            note: `Xung đột với ${run.modelAName}: ${shortElementLabel(item.expressIdA, item.typeA, item.nameA)} (xâm nhập ${item.penetrationMm} mm).`,
            createdById: me.userId,
          },
        });
        await tx.bimClashItem.update({
          where: { id: item.id },
          data: { status: 'DA_TAO_TON_TAI', siteIssueId: issue.id, pinAId: pinA.id, pinBId: pinB.id },
        });
        created.push({ xungDotId: item.id, tonTaiId: issue.id, soTonTai: issue.number, ghimAId: pinA.id, ghimBId: pinB.id });
      }
      return { daTao: created.length, boQua: skipped, danhSach: created };
    });

    return result;
  }

  @Post('xung-dot-bim/:clashId/bo-qua')
  async ignoreClash(@CurrentUser() me: UserContext, @Param('clashId') clashId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const item = await this.itemOr404(scoped, clashId);
    if (!canRunClash(me, item.projectId)) {
      throw new ForbiddenException('Bạn không có quyền xử lý mục xung đột ở dự án này.');
    }
    if (item.status === 'DA_TAO_TON_TAI' || item.siteIssueId) {
      throw new ConflictException('Xung đột đã tạo tồn tại; hãy xử lý trên phiếu tồn tại thay vì bỏ qua.');
    }
    const { lyDo } = parseInput(IgnoreInput, body ?? {});
    const saved = await scoped.$transaction(async (tx) => {
      const updated = await tx.bimClashItem.update({
        where: { id: item.id },
        data: { status: 'BO_QUA', ignoreReason: lyDo || null, ignoredById: me.userId, ignoredAt: new Date() },
      });
      await writeAudit(tx, {
        entityType: 'BimClashItem',
        entityId: item.id,
        action: 'BO_QUA',
        projectId: item.projectId,
        userId: me.userId,
        after: { trangThai: 'BO_QUA', ghiChu: lyDo || null },
      });
      return updated;
    });
    return { id: saved.id, trangThai: saved.status, lyDoBoQua: saved.ignoreReason };
  }

  @Post('xung-dot-bim/:clashId/mo-lai')
  async reopenClash(@CurrentUser() me: UserContext, @Param('clashId') clashId: string) {
    const scoped = this.prisma.forUser(me);
    const item = await this.itemOr404(scoped, clashId);
    if (!canRunClash(me, item.projectId)) {
      throw new ForbiddenException('Bạn không có quyền xử lý mục xung đột ở dự án này.');
    }
    if (item.status !== 'BO_QUA') {
      throw new ConflictException('Chỉ mở lại được mục xung đột đang ở trạng thái Đã bỏ qua.');
    }
    const saved = await scoped.$transaction(async (tx) => {
      const updated = await tx.bimClashItem.update({
        where: { id: item.id },
        data: { status: 'CHO_XEM', ignoreReason: null, ignoredById: null, ignoredAt: null },
      });
      await writeAudit(tx, {
        entityType: 'BimClashItem',
        entityId: item.id,
        action: 'MO_LAI',
        projectId: item.projectId,
        userId: me.userId,
        after: { trangThai: 'CHO_XEM' },
      });
      return updated;
    });
    return { id: saved.id, trangThai: saved.status };
  }

  private async runDetailView(scoped: ScopedPrisma, runId: string) {
    const run = await scoped.bimClashRun.findUnique({
      where: { id: runId },
      include: { items: { orderBy: { seq: 'asc' } } },
    });
    if (!run) throw new NotFoundException('Không tìm thấy lượt kiểm xung đột.');
    const issueIds = run.items.map((i) => i.siteIssueId).filter((v): v is string => Boolean(v));
    const issues = issueIds.length
      ? await scoped.siteIssue.findMany({ where: { id: { in: issueIds } }, select: { id: true, number: true, title: true, status: true } })
      : [];
    const issueMap = new Map(issues.map((i) => [i.id, i]));
    const names = await userNames(this.prisma, [run.createdById, ...run.items.map((i) => i.ignoredById)]);

    let choXem = 0;
    let daTaoTonTai = 0;
    let boQua = 0;
    const danhSach = run.items.map((item) => {
      if (item.status === 'DA_TAO_TON_TAI') daTaoTonTai += 1;
      else if (item.status === 'BO_QUA') boQua += 1;
      else choXem += 1;
      const issue = item.siteIssueId ? issueMap.get(item.siteIssueId) ?? null : null;
      return {
        id: item.id,
        thuTu: item.seq,
        trangThai: item.status,
        cauKienA: { expressId: item.expressIdA, globalId: item.globalIdA, loai: item.typeA, ten: item.nameA },
        cauKienB: { expressId: item.expressIdB, globalId: item.globalIdB, loai: item.typeB, ten: item.nameB },
        doXamNhapMm: item.penetrationMm,
        vungGiaoMm: { x: item.overlapXMm, y: item.overlapYMm, z: item.overlapZMm },
        tamM: { x: item.centerXM, y: item.centerYM, z: item.centerZM },
        tonTai: issue ? { id: issue.id, so: issue.number, tieuDe: issue.title, trangThai: issue.status } : null,
        ghimAId: item.pinAId,
        ghimBId: item.pinBId,
        lyDoBoQua: item.ignoreReason,
        nguoiBoQua: item.ignoredById ? (names.get(item.ignoredById) ?? null) : null,
        boQuaLuc: item.ignoredAt,
      };
    });

    return {
      id: run.id,
      duAnId: run.projectId,
      moHinhAId: run.modelAId,
      moHinhBId: run.modelBId,
      tenMoHinhA: run.modelAName,
      tenMoHinhB: run.modelBName,
      dungSaiMm: run.toleranceMm,
      soHopBaoA: run.boxCountA,
      soHopBaoB: run.boxCountB,
      soXungDot: run.clashCount,
      cat: run.truncated,
      ghiChu: run.note,
      nguoiKiem: run.createdById ? (names.get(run.createdById) ?? null) : null,
      luc: run.createdAt,
      luuY: CLASH_DISCLAIMER,
      demTrangThai: { choXem, daTaoTonTai, boQua },
      xungDot: danhSach,
    };
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async itemOr404(scoped: ScopedPrisma, id: string) {
    const item = zUuid.safeParse(id).success
      ? await scoped.bimClashItem.findUnique({ where: { id }, include: { run: true } })
      : null;
    if (!item) throw new NotFoundException('Không tìm thấy mục xung đột BIM.');
    return item;
  }
}
