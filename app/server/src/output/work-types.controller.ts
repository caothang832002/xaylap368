// M21-1 (docs/54 mục 3.1, 5): danh mục loại công việc (cây toàn công ty) và gắn dòng BOQ với loại công việc
// kèm hệ số quy đổi đơn vị và gợi ý từ các dòng đã gắn ở dự án khác.
// - Danh mục loại công việc là cấu hình quản trị nội bộ của 368 (đề xuất PL-51, CHUA-DOI-CHIEU).
// - Xem danh mục loại công việc: mọi người dùng nội bộ đã đăng nhập (chỉ có mã, tên, đơn vị chuẩn; không có tiền).
// - Sửa danh mục loại công việc: NANG_SUAT_SUA toàn công ty (phòng kế hoạch, phòng hợp đồng, quản trị).
// - Gắn dòng BOQ của hợp đồng với loại công việc: NANG_SUAT_SUA trên dự án của hợp đồng (chỉ huy trưởng, phòng hợp đồng,
//   phòng kế hoạch nếu được gán dự án, quản trị). Một dòng BOQ tối đa một loại công việc.
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { effectiveVersionAt, today } from '../contracts/versioning.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  formatNormRate,
  NORM_SCALE,
  parseConversionFactor,
  suggestWorkTypeForBoqLine,
  workTypeDescendants,
  workTypeOutline,
  type BoqLineCandidate,
} from './productivity-calc.js';

const MAX_ASSIGN_ROWS = 5000;

const zCode = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/, 'Mã loại công việc chỉ gồm chữ không dấu, số, dấu chấm, gạch (tối đa 50 ký tự).')
  .transform((v) => v.toUpperCase());
const zName = z.string().trim().min(1, 'Phải ghi tên loại công việc.').max(300);
const zUnit = z.string().trim().min(1, 'Phải ghi đơn vị chuẩn.').max(50);
const zNote = z.string().trim().max(1000).nullable().optional();
const zOrder = z.number().int().min(0).max(1_000_000);
const zStatus = z.enum(['DANG_DUNG', 'NGUNG_DUNG']);

const CreateWorkTypeInput = z
  .object({
    ma: zCode,
    ten: zName,
    chaId: zUuid.nullable().optional(),
    laNhom: z.boolean().optional(),
    donViChuan: z.string().trim().max(50).nullable().optional(),
    thuTu: zOrder.optional(),
    ghiChu: zNote,
  })
  .strict();

const UpdateWorkTypeInput = z
  .object({
    ten: zName.optional(),
    chaId: zUuid.nullable().optional(),
    laNhom: z.boolean().optional(),
    donViChuan: z.string().trim().max(50).nullable().optional(),
    thuTu: zOrder.optional(),
    trangThai: zStatus.optional(),
    ghiChu: zNote,
  })
  .strict();

const zFactor = z
  .union([z.string(), z.number()])
  .transform((value, ctx) => {
    const scaled = parseConversionFactor(value);
    if (scaled === null) {
      ctx.addIssue({ code: 'custom', message: 'Hệ số quy đổi phải là số lớn hơn 0, tối đa 6 chữ số lẻ.' });
      return z.NEVER;
    }
    return scaled;
  });

const AssignBoqInput = z
  .object({
    dong: z
      .array(
        z
          .object({
            dongBoqKey: zUuid,
            /** null = bỏ gắn loại công việc cho dòng BOQ này. */
            loaiCongViecId: zUuid.nullable(),
            heSoQuyDoi: zFactor.optional(),
            ghiChu: zNote,
          })
          .strict(),
      )
      .min(1)
      .max(MAX_ASSIGN_ROWS),
  })
  .strict();

export async function workTypeOr404(prisma: PrismaService, id: string) {
  const row = zUuid.safeParse(id).success ? await prisma.workType.findUnique({ where: { id } }) : null;
  if (!row) throw new NotFoundException('Không tìm thấy loại công việc.');
  return row;
}

/** Chọn phiên bản hợp đồng để hiển thị danh sách dòng BOQ: theo `phienBanId`, hoặc bản hiệu lực tại ngày, hoặc bản mới nhất chưa hủy. */
export async function resolveContractVersionForBoq(scoped: ScopedPrisma, contractId: string, versionId?: string, at?: Date) {
  if (versionId) {
    if (!zUuid.safeParse(versionId).success) throw new NotFoundException('Không tìm thấy phiên bản hợp đồng.');
    const v = await scoped.contractVersion.findFirst({ where: { id: versionId, contractId } });
    if (!v) throw new NotFoundException('Không tìm thấy phiên bản hợp đồng.');
    return v;
  }
  const effective = await effectiveVersionAt(scoped, contractId, at ?? today());
  if (effective) return effective;
  return scoped.contractVersion.findFirst({
    where: { contractId, status: { not: 'HUY' } },
    orderBy: { seq: 'desc' },
  });
}

type WorkTypeRow = Awaited<ReturnType<PrismaService['workType']['findMany']>>[number];

function workTypeView(rows: readonly WorkTypeRow[], filters?: { status?: string; onlyWorkTypes?: boolean }) {
  return workTypeOutline(rows)
    .filter(({ node }) => {
      if (filters?.status && node.status !== filters.status) return false;
      if (filters?.onlyWorkTypes && node.isGroup) return false;
      return true;
    })
    .map(({ node, level, groupId, groupCode, groupName }) => ({
      id: node.id,
      ma: node.code,
      ten: node.name,
      chaId: node.parentId,
      cap: level,
      laNhom: node.isGroup,
      nhomId: groupId,
      nhomMa: groupCode,
      nhomTen: groupName,
      donViChuan: node.standardUnit,
      thuTu: node.sortOrder,
      trangThai: node.status,
      ghiChu: node.note,
    }));
}

@Controller()
export class WorkTypesController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Danh mục loại công việc (cây toàn công ty)

  @Get('loai-cong-viec')
  async list(@Query('trangThai') status?: string, @Query('chiLoaiCongViec') onlyWorkTypes?: string) {
    const rows = await this.prisma.workType.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });
    return workTypeView(rows, {
      status: status === 'DANG_DUNG' || status === 'NGUNG_DUNG' ? status : undefined,
      onlyWorkTypes: onlyWorkTypes === '1' || onlyWorkTypes === 'true',
    });
  }

  @Post('loai-cong-viec')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'NANG_SUAT_SUA', null);
    const input = parseInput(CreateWorkTypeInput, body);
    const isGroup = input.laNhom ?? false;
    const unit = input.donViChuan?.trim() || null;
    if (!isGroup && !unit) throw new BadRequestException('Loại công việc cụ thể phải ghi đơn vị chuẩn (m³, m², tấn, m, cái…).');
    if (unit) parseInput(zUnit, unit);

    const all = await this.prisma.workType.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });
    if (all.some((w) => w.code.toUpperCase() === input.ma)) throw new ConflictException(`Mã loại công việc "${input.ma}" đã có.`);
    if (input.chaId && !all.some((w) => w.id === input.chaId)) throw new BadRequestException('Không tìm thấy loại công việc cha.');

    const created = await this.prisma.$transaction(async (tx) => {
      const sortOrder = input.thuTu ?? all.filter((w) => w.parentId === (input.chaId ?? null)).length + 1;
      const row = await tx.workType.create({
        data: {
          code: input.ma,
          name: input.ten,
          parentId: input.chaId ?? null,
          isGroup,
          standardUnit: unit,
          sortOrder,
          note: input.ghiChu || null,
          createdById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'WorkType', entityId: row.id, action: 'LAP', projectId: null, userId: me.userId, after: row });
      return row;
    });
    const rows = await this.prisma.workType.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });
    return { mucMoi: workTypeView(rows).find((x) => x.id === created.id), danhMuc: workTypeView(rows) };
  }

  /** Sửa tên, cha, đơn vị chuẩn, thứ tự, trạng thái, ghi chú. Mã không đổi để giữ ổn định cho tệp Excel và tham chiếu. */
  @Put('loai-cong-viec/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'NANG_SUAT_SUA', null);
    const before = await workTypeOr404(this.prisma, id);
    const input = parseInput(UpdateWorkTypeInput, body);
    const all = await this.prisma.workType.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });

    if (input.chaId) {
      if (!all.some((w) => w.id === input.chaId)) throw new BadRequestException('Không tìm thấy loại công việc cha.');
      if (input.chaId === id || workTypeDescendants(all, id).has(input.chaId)) {
        throw new BadRequestException('Không chuyển loại công việc vào chính nó hoặc vào mục con của nó.');
      }
    }
    const nextIsGroup = input.laNhom ?? before.isGroup;
    const nextUnit = input.donViChuan === undefined ? before.standardUnit : input.donViChuan?.trim() || null;
    if (!nextIsGroup && !nextUnit) {
      throw new BadRequestException('Loại công việc cụ thể phải ghi đơn vị chuẩn (m³, m², tấn, m, cái…).');
    }
    if (nextIsGroup && !before.isGroup) {
      const [links, norms] = await Promise.all([
        this.prisma.boqLineWorkType.count({ where: { workTypeId: id } }),
        this.prisma.productivityNorm.count({ where: { workTypeId: id } }),
      ]);
      if (links || norms) {
        throw new ConflictException('Loại công việc đã gắn dòng BOQ hoặc có định mức hao phí nên không chuyển thành nhóm phân loại được.');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      const after = await tx.workType.update({
        where: { id },
        data: {
          name: input.ten ?? before.name,
          parentId: input.chaId === undefined ? before.parentId : input.chaId,
          isGroup: nextIsGroup,
          standardUnit: nextUnit,
          sortOrder: input.thuTu ?? before.sortOrder,
          status: input.trangThai ?? before.status,
          note: input.ghiChu === undefined ? before.note : input.ghiChu || null,
        },
      });
      await writeAudit(tx, { entityType: 'WorkType', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after });
    });
    const rows = await this.prisma.workType.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });
    return { muc: workTypeView(rows).find((x) => x.id === id), danhMuc: workTypeView(rows) };
  }

  /** Xóa loại công việc lập nhầm: chỉ khi chưa có mục con, chưa gắn dòng BOQ và chưa có định mức hao phí. */
  @Delete('loai-cong-viec/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requirePermission(me, 'NANG_SUAT_SUA', null);
    const before = await workTypeOr404(this.prisma, id);
    if (await this.prisma.workType.count({ where: { parentId: id } })) {
      throw new ConflictException('Loại công việc còn mục con nên chưa xóa được.');
    }
    const [links, norms] = await Promise.all([
      this.prisma.boqLineWorkType.count({ where: { workTypeId: id } }),
      this.prisma.productivityNorm.count({ where: { workTypeId: id } }),
    ]);
    if (links || norms) {
      throw new ConflictException('Loại công việc đã gắn dòng BOQ hoặc có định mức hao phí nên không xóa được; hãy chuyển sang ngừng dùng.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.workType.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'WorkType', entityId: id, action: 'XOA', projectId: null, userId: me.userId, before });
    });
    return { daXoa: true };
  }

  // ---------------------------------------------------------------- Gắn dòng BOQ với loại công việc + gợi ý

  /** Danh sách dòng BOQ của hợp đồng kèm loại công việc đã gắn (nếu có) và gợi ý gắn từ dữ liệu đã gắn ở hợp đồng khác. */
  @Get('hop-dong/:contractId/boq-loai-cong-viec')
  async listBoqLinks(
    @CurrentUser() me: UserContext,
    @Param('contractId') contractId: string,
    @Query('phienBanId') versionId?: string,
    @Query('ngay') dateText?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, contractId);
    const at = dateText ? parseInput(zDate, dateText) : today();
    const version = await resolveContractVersionForBoq(scoped, contract.id, versionId, at);
    const lines = version
      ? await scoped.boqLine.findMany({
          where: { versionId: version.id },
          select: { lineKey: true, code: true, description: true, unit: true, wbsNodeId: true },
          orderBy: { sortOrder: 'asc' },
        })
      : [];
    const links = await scoped.boqLineWorkType.findMany({
      where: { contractId: contract.id },
      include: { workType: true },
    });
    const linkByKey = new Map(links.map((l) => [l.boqLineKey, l]));
    const unlinked = lines.filter((l) => !linkByKey.has(l.lineKey));
    const candidates = unlinked.length ? await this.loadSuggestionCandidates(contract.id) : [];

    return {
      hopDongId: contract.id,
      phienBanId: version?.id ?? null,
      dong: lines.map((line) => {
        const assigned = linkByKey.get(line.lineKey) ?? null;
        const suggestion = assigned ? null : suggestWorkTypeForBoqLine(line, candidates);
        return {
          dongBoqKey: line.lineKey,
          maDong: line.code,
          noiDung: line.description,
          donViDong: line.unit,
          hangMucId: line.wbsNodeId,
          daGan: assigned
            ? {
                id: assigned.id,
                loaiCongViecId: assigned.workTypeId,
                maLoaiCongViec: assigned.workType.code,
                tenLoaiCongViec: assigned.workType.name,
                donViChuan: assigned.workType.standardUnit,
                heSoQuyDoi: assigned.conversionFactor.toFixed(6),
                ghiChu: assigned.note,
              }
            : null,
          goiY: suggestion
            ? {
                loaiCongViecId: suggestion.workTypeId,
                maLoaiCongViec: suggestion.workTypeCode,
                tenLoaiCongViec: suggestion.workTypeName,
                donViChuan: suggestion.standardUnit,
                heSoQuyDoiGoiY: suggestion.conversionFactor,
                lyDo: suggestion.reason,
                soLanDaDung: suggestion.matchCount,
                khacDonViChuan: suggestion.unitDiffers,
              }
            : null,
        };
      }),
    };
  }

  /** Chỉ trả danh sách gợi ý cho các dòng BOQ chưa gắn của hợp đồng (chỉ gợi ý, người xác nhận mới lưu). */
  @Get('hop-dong/:contractId/boq-loai-cong-viec/goi-y')
  async suggestBoqLinks(
    @CurrentUser() me: UserContext,
    @Param('contractId') contractId: string,
    @Query('phienBanId') versionId?: string,
    @Query('ngay') dateText?: string,
  ) {
    const result = await this.listBoqLinks(me, contractId, versionId, dateText);
    return {
      hopDongId: result.hopDongId,
      phienBanId: result.phienBanId,
      goiY: result.dong.filter((d) => !d.daGan && d.goiY).map((d) => ({ dongBoqKey: d.dongBoqKey, maDong: d.maDong, noiDung: d.noiDung, donViDong: d.donViDong, ...d.goiY! })),
    };
  }

  /** Gắn hoặc cập nhật (hoặc bỏ gắn khi loaiCongViecId = null) loại công việc cho từng dòng BOQ của hợp đồng. */
  @Put('hop-dong/:contractId/boq-loai-cong-viec')
  async saveBoqLinks(@CurrentUser() me: UserContext, @Param('contractId') contractId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, contractId);
    requirePermission(me, 'NANG_SUAT_SUA', contract.projectId);
    const input = parseInput(AssignBoqInput, body);

    const existingBoqKeys = new Set(
      (
        await scoped.boqLine.findMany({
          where: { contractId: contract.id, version: { status: { not: 'HUY' } } },
          select: { lineKey: true },
          distinct: ['lineKey'],
        })
      ).map((l) => l.lineKey),
    );

    const requestedWorkTypeIds = [...new Set(input.dong.map((d) => d.loaiCongViecId).filter((id): id is string => id !== null))];
    const workTypes = requestedWorkTypeIds.length
      ? new Map((await this.prisma.workType.findMany({ where: { id: { in: requestedWorkTypeIds } } })).map((w) => [w.id, w]))
      : new Map<string, WorkTypeRow>();

    const problems: string[] = [];
    const seenKeys = new Set<string>();
    input.dong.forEach((d, idx) => {
      if (seenKeys.has(d.dongBoqKey)) problems.push(`Dòng ${idx + 1}: dòng BOQ ghi lặp.`);
      seenKeys.add(d.dongBoqKey);
      if (!existingBoqKeys.has(d.dongBoqKey)) problems.push(`Dòng ${idx + 1}: dòng BOQ không thuộc hợp đồng này.`);
      if (d.loaiCongViecId !== null) {
        const wt = workTypes.get(d.loaiCongViecId);
        if (!wt) problems.push(`Dòng ${idx + 1}: không tìm thấy loại công việc.`);
        else if (wt.isGroup) problems.push(`Dòng ${idx + 1}: "${wt.name}" là nhóm phân loại, hãy chọn loại công việc cụ thể.`);
        else if (wt.status !== 'DANG_DUNG') problems.push(`Dòng ${idx + 1}: loại công việc "${wt.name}" đã ngừng dùng.`);
      }
    });
    if (problems.length) throw new BadRequestException({ message: 'Dữ liệu gắn loại công việc chưa hợp lệ.', chiTiet: problems });

    await scoped.$transaction(async (tx) => {
      const before = await tx.boqLineWorkType.findMany({
        where: { contractId: contract.id, boqLineKey: { in: [...seenKeys] } },
      });
      const oldMap = new Map(before.map((b) => [b.boqLineKey, b]));
      for (const d of input.dong) {
        const existing = oldMap.get(d.dongBoqKey);
        if (d.loaiCongViecId === null) {
          if (existing) await tx.boqLineWorkType.delete({ where: { id: existing.id } });
        } else {
          const factorText = formatNormRate(d.heSoQuyDoi ?? NORM_SCALE);
          if (existing) {
            await tx.boqLineWorkType.update({
              where: { id: existing.id },
              data: {
                workTypeId: d.loaiCongViecId,
                conversionFactor: factorText,
                note: d.ghiChu === undefined ? existing.note : d.ghiChu || null,
                assignedById: me.userId,
              },
            });
          } else {
            await tx.boqLineWorkType.create({
              data: {
                projectId: contract.projectId,
                contractId: contract.id,
                boqLineKey: d.dongBoqKey,
                workTypeId: d.loaiCongViecId,
                conversionFactor: factorText,
                note: d.ghiChu || null,
                assignedById: me.userId,
              },
            });
          }
        }
      }
      await writeAudit(tx, {
        entityType: 'BoqLineWorkType',
        entityId: contract.id,
        action: 'GAN_LOAI_CONG_VIEC',
        projectId: contract.projectId,
        userId: me.userId,
        before: before.map((b) => ({ dongBoqKey: b.boqLineKey, loaiCongViecId: b.workTypeId, heSoQuyDoi: b.conversionFactor.toFixed(6) })),
        after: input.dong.map((d) => ({ dongBoqKey: d.dongBoqKey, loaiCongViecId: d.loaiCongViecId, heSoQuyDoi: d.loaiCongViecId ? formatNormRate(d.heSoQuyDoi ?? NORM_SCALE) : null })),
      });
    });

    return this.listBoqLinks(me, contractId);
  }

  /**
   * Nạp tập ứng viên gợi ý từ các dòng BOQ đã gắn ở hợp đồng khác (docs/54 mục 3.1).
   * Dùng client hệ thống CHỈ để đối chiếu (mã dòng, nội dung, đơn vị) → loại công việc đang dùng; KHÔNG trả bất kỳ thông tin
   * dự án, hợp đồng, đơn giá hay tiền nào của dự án khác.
   */
  private async loadSuggestionCandidates(excludeContractId: string): Promise<BoqLineCandidate[]> {
    const links = await this.prisma.boqLineWorkType.findMany({
      where: {
        contractId: { not: excludeContractId },
        workType: { status: 'DANG_DUNG', isGroup: false },
      },
      include: { workType: { select: { id: true, code: true, name: true, standardUnit: true } } },
      orderBy: { updatedAt: 'desc' },
      take: 5000,
    });
    if (!links.length) return [];
    const contractIds = [...new Set(links.map((l) => l.contractId))];
    const lineKeys = [...new Set(links.map((l) => l.boqLineKey))];
    const boqLines = await this.prisma.boqLine.findMany({
      where: { contractId: { in: contractIds }, lineKey: { in: lineKeys }, version: { status: { not: 'HUY' } } },
      select: { contractId: true, lineKey: true, code: true, description: true, unit: true, version: { select: { seq: true } } },
      orderBy: { version: { seq: 'desc' } },
    });
    const latestBoq = new Map<string, { code: string | null; description: string; unit: string | null }>();
    for (const b of boqLines) {
      const k = `${b.contractId}:${b.lineKey}`;
      if (!latestBoq.has(k)) latestBoq.set(k, { code: b.code, description: b.description, unit: b.unit });
    }
    const candidates: BoqLineCandidate[] = [];
    for (const link of links) {
      const boq = latestBoq.get(`${link.contractId}:${link.boqLineKey}`);
      if (!boq) continue;
      candidates.push({
        boqCode: boq.code,
        boqDescription: boq.description,
        boqUnit: boq.unit,
        workTypeId: link.workType.id,
        workTypeCode: link.workType.code,
        workTypeName: link.workType.name,
        standardUnit: link.workType.standardUnit,
        conversionFactor: link.conversionFactor.toFixed(6),
        updatedAt: link.updatedAt,
      });
    }
    return candidates;
  }
}
