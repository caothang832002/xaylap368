// Nhập dự toán Excel (Eta, GXD) vào BOQ hợp đồng và/hoặc dự toán nội bộ, giữ mã định mức.
// PL-51 CHUA-DOI-CHIEU: không khẳng định đúng cấu trúc dự toán nhà nước. Luôn xem trước.
import { randomUUID } from 'node:crypto';
import { BadRequestException, Body, Controller, ForbiddenException, Param, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { assertVersionEditable, getVersionOr404 } from '../contracts/versioning.js';
import { projectOr404 } from '../fieldwork/fieldwork-queries.js';
import { formatQuantity, lineAmount, roundingRuleOf } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { enforceSub01, parentLineMatcher } from '../subcontracts/sub01-guard.js';
import { selfQuantities } from '../subcontracts/sub01.js';
import { costBudgetOr404, MAX_COST_ROWS, MAX_COST_UPLOAD_BYTES, readUploadedWorkbook, type UploadedExcel } from './cost-queries.js';
import { ESTIMATE_FIELDS, estimatePreview, presentEstimateRow, type EstimateMapping, type EstimateRow } from './estimate-import.js';

const Fields = z.object({
  trangTinh: z.string().optional(),
  dongTieuDe: z.coerce.number().int().min(1).max(10_000).optional(),
  banGhep: z.string().optional(),
  chapNhanLech: z.enum(['true', 'false']).optional(),
  dich: z.enum(['BOQ', 'DU_TOAN', 'CA_HAI']).optional(),
  hopDongId: zUuid.optional(),
  phienBanId: zUuid.optional(),
  phanId: zUuid.optional(),
  duToanId: zUuid.optional(),
});

const MappingInput = z.record(z.enum(ESTIMATE_FIELDS), z.number().int().min(0).max(200));

/** Cùng quy tắc với nhập BOQ Excel: phụ lục giữ lineKey theo mã hiệu, nội dung và đơn vị. */
function lineKeyMatcher(baseLines: { lineKey: string; code: string | null; description: string; unit: string | null }[]) {
  const queues = new Map<string, string[]>();
  const keyOf = (code: string | null, description: string, unit: string | null) =>
    `${(code ?? '').trim().toLowerCase()}|${description.trim().toLowerCase()}|${(unit ?? '').trim().toLowerCase()}`;
  for (const line of baseLines) {
    const key = keyOf(line.code, line.description, line.unit);
    queues.set(key, [...(queues.get(key) ?? []), line.lineKey]);
  }
  return (code: string | null, description: string, unit: string | null) => queues.get(keyOf(code, description, unit))?.shift() ?? randomUUID();
}

@Controller()
export class EstimateImportController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('du-an/:projectId/du-toan-excel/doc-thu')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_COST_UPLOAD_BYTES } }))
  async preview(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @UploadedFile() file: UploadedExcel | undefined, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    this.assertCanRead(me, projectId);
    const fields = parseInput(Fields, body ?? {});
    const preview = await this.read(file, fields, projectId);
    return {
      ...preview,
      dong: preview.dong.map(presentEstimateRow),
      tongDong: preview.dong.length,
      soDongLech: preview.dong.filter((r) => r.lech).length,
    };
  }

  @Post('du-an/:projectId/du-toan-excel/ghi')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_COST_UPLOAD_BYTES } }))
  async commit(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @UploadedFile() file: UploadedExcel | undefined, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const fields = parseInput(Fields, body ?? {});
    const dich = fields.dich ?? 'BOQ';
    if (dich !== 'DU_TOAN') requirePermission(me, 'HOP_DONG_SUA', projectId);
    if (dich !== 'BOQ') requirePermission(me, 'CHI_PHI_DU_TOAN_SUA', projectId);
    const preview = await this.read(file, fields, projectId);
    if (preview.loi.length) throw new BadRequestException({ message: 'Tệp còn lỗi nên chưa ghi.', loi: preview.loi, canhBao: preview.canhBao });
    if (!preview.dong.length) throw new BadRequestException('Không có dòng nào để ghi.');
    if (preview.dong.length > MAX_COST_ROWS) throw new BadRequestException(`Tệp có ${preview.dong.length} dòng, vượt ${MAX_COST_ROWS}.`);
    if (preview.dong.some((r) => r.lech) && fields.chapNhanLech !== 'true') {
      throw new BadRequestException({ message: 'Thành tiền tính lại lệch tệp. Gửi chapNhanLech=true nếu vẫn ghi.', soDongLech: preview.dong.filter((r) => r.lech).length });
    }

    let boq = 0;
    let duToan = 0;
    // Kiểm tra cả hai đích trước khi ghi. Ghi BOQ rồi mới báo thiếu dự toán sẽ để BOQ đã bị thay.
    if (dich === 'BOQ' || dich === 'CA_HAI') {
      if (!fields.hopDongId || !fields.phienBanId || !fields.phanId) throw new BadRequestException('Ghi vào BOQ cần hopDongId, phienBanId và phanId.');
    }
    if (dich === 'DU_TOAN' || dich === 'CA_HAI') {
      if (!fields.duToanId) throw new BadRequestException('Ghi vào dự toán nội bộ cần duToanId của phiên bản nháp.');
      await this.prepareBudget(me, projectId, fields.duToanId, preview.dong);
    }
    if (dich === 'BOQ' || dich === 'CA_HAI') {
      boq = await this.writeBoq(me, projectId, fields.hopDongId!, fields.phienBanId!, fields.phanId!, preview.dong);
    }
    if (dich === 'DU_TOAN' || dich === 'CA_HAI') {
      duToan = await this.writeBudget(me, projectId, fields.duToanId!, preview.dong);
    }
    return { daGhi: true, dich, soDongBoq: boq, soDongDuToan: duToan, phanMem: preview.phanMem, ghiChu: preview.ghiChu };
  }

  private assertCanRead(me: UserContext, projectId: string) {
    if (!can(me, 'HOP_DONG_SUA', projectId) && !can(me, 'CHI_PHI_DU_TOAN_SUA', projectId)) {
      throw new ForbiddenException('Cần quyền sửa hợp đồng hoặc sửa dự toán nội bộ để xem thử tệp dự toán.');
    }
  }

  private async read(file: UploadedExcel | undefined, fields: z.infer<typeof Fields>, _projectId: string) {
    const sheets = await readUploadedWorkbook(file);
    let mapping: EstimateMapping | undefined;
    if (fields.banGhep) {
      let raw: unknown;
      try {
        raw = JSON.parse(fields.banGhep);
      } catch {
        throw new BadRequestException('Cách ghép cột (banGhep) không phải JSON hợp lệ.');
      }
      mapping = parseInput(MappingInput, raw) as EstimateMapping;
    }
    return estimatePreview(sheets, { sheetName: fields.trangTinh, headerRow: fields.dongTieuDe, mapping });
  }

  private async writeBoq(me: UserContext, projectId: string, contractId: string, versionId: string, partId: string, rows: EstimateRow[]) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, contractId);
    if (contract.projectId !== projectId) throw new BadRequestException('Hợp đồng không thuộc dự án này.');
    const version = await getVersionOr404(scoped, versionId);
    if (version.contractId !== contract.id) throw new BadRequestException('Phiên bản không thuộc hợp đồng này.');
    assertVersionEditable(version);
    const part = await scoped.contractPart.findFirst({ where: { id: partId, contractId: contract.id } });
    if (!part) throw new BadRequestException('Phần hợp đồng không thuộc hợp đồng này.');
    const rule = roundingRuleOf(contract);
    // Cùng cách nhập BOQ Excel: phụ lục giữ lineKey theo mã hiệu, nội dung, đơn vị; giao thầu phải qua SUB-01.
    const baseLines = version.basedOnVersionId
      ? await scoped.boqLine.findMany({
        where: { versionId: version.basedOnVersionId, partId },
        orderBy: { sortOrder: 'asc' },
        select: { lineKey: true, code: true, description: true, unit: true },
      })
      : [];
    const nextKey = lineKeyMatcher(baseLines);
    let parentKeyOf: ReturnType<typeof parentLineMatcher> = () => null;
    if (contract.direction === 'GIAO_THAU' && contract.parentContractId) {
      const { parentVersionId } = await selfQuantities(scoped, contract.parentContractId);
      const parentLines = parentVersionId
        ? await scoped.boqLine.findMany({ where: { versionId: parentVersionId }, select: { lineKey: true, code: true, description: true, unit: true } })
        : [];
      parentKeyOf = parentLineMatcher(parentLines);
    }
    await scoped.$transaction(async (tx) => {
      await tx.boqLine.deleteMany({ where: { versionId: version.id, partId } });
      await tx.boqLine.createMany({
        data: rows.map((row, i) => ({
          projectId, contractId: contract.id, versionId: version.id, partId,
          lineKey: nextKey(row.code, row.description, row.unit),
          parentLineKey: parentKeyOf(row.code, row.description, row.unit),
          code: row.code, normCode: row.normCode, description: row.description, unit: row.unit,
          quantity: formatQuantity(row.quantity), unitPrice: row.unitPrice, amount: lineAmount(row.quantity, row.unitPrice, rule),
          isSubcontract: contract.direction === 'GIAO_THAU', sortOrder: i,
        })),
      });
      await enforceSub01(tx, contract, version.id, me.userId);
      await writeAudit(tx, { entityType: 'ContractVersion', entityId: version.id, action: 'NHAP_DU_TOAN_EXCEL', projectId, userId: me.userId, after: { soDong: rows.length, coMaDinhMuc: rows.filter((r) => r.normCode).length } });
    });
    return rows.length;
  }

  /** Kiểm tra phiên bản nháp và khoản mục trước khi ghi. Gọi lại lúc ghi để không dùng số đã cũ. */
  private async prepareBudget(me: UserContext, projectId: string, budgetId: string, rows: EstimateRow[]) {
    const scoped = this.prisma.forUser(me);
    const budget = await costBudgetOr404(scoped, budgetId);
    if (budget.projectId !== projectId) throw new BadRequestException('Dự toán không thuộc dự án này.');
    if (budget.status !== 'NHAP') throw new BadRequestException('Chỉ ghi vào phiên bản dự toán còn nháp.');
    const codes = await this.prisma.costCode.findMany({ where: { code: { in: ['VL', 'NC', 'MTC', 'K'] }, active: true } });
    const codeOf = new Map(codes.map((c) => [c.code, c.id]));
    const lines: { costCodeId: string; amount: bigint; note: string | null; normCode: string | null; quantity: string | null; internalUnitPrice: bigint | null }[] = [];
    for (const row of rows) {
      const parts: [string, bigint | null][] = [['VL', row.materialPrice], ['NC', row.laborPrice], ['MTC', row.machinePrice]];
      const split = parts.filter((p): p is [string, bigint] => p[1] !== null && p[1] > 0n);
      if (split.length) {
        for (const [code, price] of split) {
          const costCodeId = codeOf.get(code);
          if (!costCodeId) throw new BadRequestException(`Chưa có khoản mục ${code} đang dùng. Hãy bật khoản mục trước khi tách vật liệu, nhân công, máy.`);
          lines.push({
            costCodeId, amount: lineAmount(row.quantity, price), normCode: row.normCode,
            note: row.description.slice(0, 500), quantity: formatQuantity(row.quantity), internalUnitPrice: price,
          });
        }
      } else {
        const costCodeId = codeOf.get('K') ?? codes[0]?.id;
        if (!costCodeId) throw new BadRequestException('Chưa có khoản mục chi phí để ghi dự toán nội bộ.');
        lines.push({
          costCodeId, amount: row.amount, normCode: row.normCode, note: row.description.slice(0, 500),
          quantity: formatQuantity(row.quantity), internalUnitPrice: row.unitPrice,
        });
      }
    }
    return { budget, lines };
  }

  private async writeBudget(me: UserContext, projectId: string, budgetId: string, rows: EstimateRow[]) {
    const scoped = this.prisma.forUser(me);
    const { budget, lines } = await this.prepareBudget(me, projectId, budgetId, rows);
    await scoped.$transaction(async (tx) => {
      await tx.costBudgetLine.deleteMany({ where: { budgetId: budget.id } });
      await tx.costBudgetLine.createMany({
        data: lines.map((l, i) => ({
          projectId, budgetId: budget.id, costCodeId: l.costCodeId, amount: l.amount, note: l.note, normCode: l.normCode,
          quantity: l.quantity, internalUnitPrice: l.internalUnitPrice, sortOrder: i,
        })),
      });
      await writeAudit(tx, { entityType: 'CostBudget', entityId: budget.id, action: 'NHAP_DU_TOAN_EXCEL', projectId, userId: me.userId, after: { soDong: lines.length } });
    });
    return lines.length;
  }
}
