// CON-01, mục 3: dòng BOQ theo phần hợp đồng VÀ phiên bản; nhập từ Excel; xuất Excel đã che trường.
// - Không sửa đè dòng của phiên bản đã HIEU_LUC (assertVersionEditable).
// - lineKey giữ ổn định qua các phiên bản: phụ lục chép dòng và giữ lineKey; nhập lại Excel vào phiên bản
//   có phiên bản gốc thì ghép lại lineKey theo (mã hiệu, nội dung, đơn vị).
import { ExternalAllowed } from '../access/external-access.js';
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { canSeeContractPriceTotals, outputContextFor, toOutput } from '../access/redaction.js';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { assertContractGate, getContractOr404 } from '../contracts/contracts.controller.js';
import { assertVersionEditable, effectiveVersionAt, getVersionOr404, today } from '../contracts/versioning.js';
import { formatQuantity, lineAmount, parseQuantity, roundingRuleOf, sumMoney } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { selfQuantities } from '../subcontracts/sub01.js';
import { enforceSub01, parentLineMatcher } from '../subcontracts/sub01-guard.js';
import { parseBoqRows, type ParsedBoq } from './boq-parser.js';
import { readWorkbook, UnsupportedFileError, writeTableXlsx } from './excel.js';
import { detectHeader } from './readers/header-detection.js';
import { detectBoqLayout, listBoqPlugins } from './readers/registry.js';
import { BOQ_FIELDS, type ColumnMapping } from './readers/types.js';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

const zQuantity = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const q = parseQuantity(String(value));
  if (q === null || q < 0n) {
    ctx.addIssue({ code: 'custom', message: 'Khối lượng phải là số không âm (tối đa 4 chữ số lẻ).' });
    return z.NEVER;
  }
  return q;
});

const LineInput = z.object({
  phanId: zUuid,
  maHieu: z.string().nullable().optional(),
  noiDung: z.string().min(1),
  donVi: z.string().nullable().optional(),
  khoiLuong: zQuantity,
  donGia: zMoney.refine((v) => v >= 0n, 'Đơn giá không được âm.'),
  hangMucId: zUuid.nullable().optional(),
  dongChaLineKey: zUuid.nullable().optional(),
  thuTu: z.number().int().optional(),
});

const LineUpdateInput = LineInput.omit({ phanId: true }).partial();

const MappingInput = z
  .object(Object.fromEntries(BOQ_FIELDS.map((f) => [f, z.number().int().min(0).optional()])) as Record<string, z.ZodOptional<z.ZodNumber>>)
  .refine((m) => m.description !== undefined && m.quantity !== undefined, 'Cần ghép ít nhất cột nội dung và cột khối lượng.');

/** Trường gửi kèm tệp (multipart): đều là chuỗi. */
const PreviewFields = z.object({
  trangTinh: z.string().optional(),
  dongTieuDe: z.coerce.number().int().min(1).optional(),
  banGhep: z.string().optional(),
});

const ImportFields = PreviewFields.extend({
  phienBanId: zUuid,
  phanId: zUuid,
  chapNhanLech: z.enum(['true', 'false']).optional(),
});

interface UploadedExcel {
  buffer: Buffer;
  originalname: string;
  size: number;
}

/** Ghép lại lineKey của phiên bản gốc theo (mã hiệu, nội dung, đơn vị), lần lượt theo thứ tự. */
function lineKeyMatcher(baseLines: { lineKey: string; code: string | null; description: string; unit: string | null }[]) {
  const queues = new Map<string, string[]>();
  const keyOf = (code: string | null, description: string, unit: string | null) =>
    `${(code ?? '').trim().toLowerCase()}|${description.trim().toLowerCase()}|${(unit ?? '').trim().toLowerCase()}`;
  for (const l of baseLines) {
    const k = keyOf(l.code, l.description, l.unit);
    queues.set(k, [...(queues.get(k) ?? []), l.lineKey]);
  }
  return (code: string | null, description: string, unit: string | null) =>
    queues.get(keyOf(code, description, unit))?.shift() ?? randomUUID();
}

@Controller()
export class BoqController {
  constructor(private readonly prisma: PrismaService) {}

  /** Danh sách phần mềm dự toán bộ đọc nhận dạng được (plugin). */
  @Get('boq/phan-mem-ho-tro')
  plugins() {
    return listBoqPlugins().map((p) => ({ ma: p.id, ten: p.name, trangThaiMau: p.sampleStatus }));
  }

  /** BOQ theo phiên bản (`phienBanId`) hoặc theo ngày (`ngay`, lấy phiên bản hiệu lực tại ngày đó). */
  // M8-4: thầu phụ xem BOQ hợp đồng giao thầu của mình (đơn giá giao thầu vẫn bị che như với mọi người không có quyền — chờ 368
  // quyết có cho thầu phụ thấy đơn giá của chính họ trên phần mềm không); chủ đầu tư xem BOQ hợp đồng nhận thầu.
  // M8-6: tư vấn giám sát xem khi dự án bật cờ; thầu phụ thấy đơn giá của chính hợp đồng mình khi dự án bật cờ (che theo hợp đồng).
  @ExternalAllowed('THAU_PHU', 'CHU_DAU_TU', 'TU_VAN_GIAM_SAT')
  @Get('hop-dong/:id/boq')
  async list(
    @CurrentUser() me: UserContext,
    @Param('id') id: string,
    @Query('phienBanId') versionId?: string,
    @Query('ngay') ngay?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    assertContractGate(me, contract.projectId);
    const version = await this.resolveVersion(scoped, contract.id, versionId, ngay);
    if (!version) return { phienBan: null, dong: [], tong: '0' };
    const lines = await scoped.boqLine.findMany({
      where: { versionId: version.id },
      orderBy: [{ part: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: { part: { select: { code: true, name: true, priceType: true } } },
    });
    // Tổng thành tiền suy ra từ đơn giá: che như đơn giá giao thầu (mục 5).
    const tong = canSeeContractPriceTotals(outputContextFor(me), contract) ? sumMoney(lines.map((l) => l.amount)) : null;
    return { phienBan: version, dong: lines, tong };
  }

  @Get('hop-dong/:id/boq/xuat-excel')
  async exportExcel(
    @CurrentUser() me: UserContext,
    @Param('id') id: string,
    @Query('phienBanId') versionId?: string,
    @Query('ngay') ngay?: string,
  ): Promise<StreamableFile> {
    const data = await this.list(me, id, versionId, ngay);
    // Che trường theo quyền TRƯỚC khi ghi tệp: cùng hàm toOutput như API (mục 5).
    const safe = toOutput(data.dong, outputContextFor(me)) as Record<string, unknown>[];
    const contract = await getContractOr404(this.prisma.forUser(me), id);
    const rows = safe.map((l, i) => ({
      stt: i + 1,
      maHieu: l.code,
      noiDung: l.description,
      donVi: l.unit,
      khoiLuong: l.quantity,
      donGia: l.unitPrice ?? (l.daCheDonGia ? '(không có quyền xem)' : null),
      thanhTien: l.amount ?? (l.daCheDonGia ? '(không có quyền xem)' : null),
    }));
    const buffer = await writeTableXlsx(
      'BOQ',
      `Bảng khối lượng hợp đồng ${contract.number}`,
      [
        { header: 'STT', key: 'stt', width: 6 },
        { header: 'Mã hiệu', key: 'maHieu', width: 14 },
        { header: 'Nội dung công việc', key: 'noiDung', width: 50 },
        { header: 'Đơn vị', key: 'donVi', width: 10 },
        { header: 'Khối lượng', key: 'khoiLuong', width: 14 },
        { header: 'Đơn giá (đồng)', key: 'donGia', width: 18 },
        { header: 'Thành tiền (đồng)', key: 'thanhTien', width: 20 },
      ],
      rows,
    );
    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="boq-${encodeURIComponent(contract.number)}.xlsx"`,
    });
  }

  @Post('phien-ban/:versionId/boq')
  async addLine(@CurrentUser() me: UserContext, @Param('versionId') versionId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const version = await getVersionOr404(scoped, versionId);
    requirePermission(me, 'HOP_DONG_SUA', version.projectId);
    assertVersionEditable(version);
    const input = parseInput(LineInput, body);
    const contract = await getContractOr404(scoped, version.contractId);
    await this.assertPart(scoped, contract.id, input.phanId);
    const sortOrder = input.thuTu ?? (await scoped.boqLine.count({ where: { versionId } }));
    return scoped.$transaction(async (tx) => {
    const line = await tx.boqLine.create({
      data: {
        projectId: version.projectId,
        contractId: contract.id,
        versionId,
        partId: input.phanId,
        lineKey: randomUUID(),
        code: input.maHieu ?? null,
        description: input.noiDung,
        unit: input.donVi ?? null,
        quantity: formatQuantity(input.khoiLuong),
        unitPrice: input.donGia,
        amount: lineAmount(input.khoiLuong, input.donGia, roundingRuleOf(contract)),
        wbsNodeId: input.hangMucId ?? null,
        isSubcontract: contract.direction === 'GIAO_THAU',
        parentLineKey: input.dongChaLineKey ?? null,
        sortOrder,
      },
    });
    await enforceSub01(tx, contract, versionId, me.userId);
    return line;
    });
  }

  @Patch('boq/:lineId')
  async updateLine(@CurrentUser() me: UserContext, @Param('lineId') lineId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const line = zUuid.safeParse(lineId).success ? await scoped.boqLine.findUnique({ where: { id: lineId } }) : null;
    if (!line) throw new NotFoundException('Không tìm thấy dòng BOQ.');
    requirePermission(me, 'HOP_DONG_SUA', line.projectId);
    assertVersionEditable(await getVersionOr404(scoped, line.versionId));
    const input = parseInput(LineUpdateInput, body);
    const contract = await getContractOr404(scoped, line.contractId);
    const quantity = input.khoiLuong ?? parseQuantity(line.quantity.toFixed(4))!;
    const unitPrice = input.donGia ?? line.unitPrice;
    return scoped.$transaction(async (tx) => {
      const updated = await tx.boqLine.update({
        where: { id: lineId },
        data: {
          code: input.maHieu,
          description: input.noiDung,
          unit: input.donVi,
          quantity: formatQuantity(quantity),
          unitPrice,
          amount: lineAmount(quantity, unitPrice, roundingRuleOf(contract)),
          wbsNodeId: input.hangMucId,
          parentLineKey: input.dongChaLineKey,
          sortOrder: input.thuTu,
        },
      });
      await enforceSub01(tx, contract, line.versionId, me.userId);
      return updated;
    });
  }

  @Delete('boq/:lineId')
  async deleteLine(@CurrentUser() me: UserContext, @Param('lineId') lineId: string) {
    const scoped = this.prisma.forUser(me);
    const line = zUuid.safeParse(lineId).success ? await scoped.boqLine.findUnique({ where: { id: lineId } }) : null;
    if (!line) throw new NotFoundException('Không tìm thấy dòng BOQ.');
    requirePermission(me, 'HOP_DONG_SUA', line.projectId);
    assertVersionEditable(await getVersionOr404(scoped, line.versionId));
    await scoped.boqLine.delete({ where: { id: lineId } });
    return { daXoa: true };
  }

  /** Đọc thử tệp Excel: tự nhận dạng phần mềm, dòng tiêu đề, cột; cộng lại tổng và báo dòng lệch. Không ghi gì. */
  @Post('hop-dong/:id/boq/doc-thu')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  async preview(
    @CurrentUser() me: UserContext,
    @Param('id') id: string,
    @UploadedFile() file: UploadedExcel | undefined,
    @Body() body: unknown,
  ) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    requirePermission(me, 'HOP_DONG_SUA', contract.projectId);
    const fields = parseInput(PreviewFields, body ?? {});
    const result = await this.analyse(file, fields, roundingRuleOf(contract));
    return result;
  }

  /** Nhận BOQ từ tệp Excel vào một phần của phiên bản nháp (thay các dòng cũ của phần đó). */
  @Post('hop-dong/:id/boq/nhap')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  async import(
    @CurrentUser() me: UserContext,
    @Param('id') id: string,
    @UploadedFile() file: UploadedExcel | undefined,
    @Body() body: unknown,
  ) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    requirePermission(me, 'HOP_DONG_SUA', contract.projectId);
    const fields = parseInput(ImportFields, body ?? {});
    const version = await getVersionOr404(scoped, fields.phienBanId);
    if (version.contractId !== contract.id) throw new BadRequestException('Phiên bản không thuộc hợp đồng này.');
    assertVersionEditable(version);
    await this.assertPart(scoped, contract.id, fields.phanId);

    const analysis = await this.analyse(file, fields, roundingRuleOf(contract));
    if (analysis.loi.length > 0) {
      throw new BadRequestException({ message: 'Tệp còn dòng lỗi, chưa nhận. Sửa tệp hoặc cách ghép cột rồi thử lại.', ...analysis });
    }
    if (analysis.dong.length === 0) throw new BadRequestException('Không tìm thấy dòng BOQ nào trong tệp.');
    const hasMismatch = analysis.dongLech.length > 0 || analysis.tongLech;
    if (hasMismatch && fields.chapNhanLech !== 'true') {
      throw new BadRequestException({
        message: 'Thành tiền tính lại lệch so với tệp gốc. Kiểm tra các dòng lệch, rồi gửi chapNhanLech=true nếu vẫn nhận.',
        ...analysis,
      });
    }

    const baseLines = version.basedOnVersionId
      ? await scoped.boqLine.findMany({
          where: { versionId: version.basedOnVersionId, partId: fields.phanId },
          orderBy: { sortOrder: 'asc' },
        })
      : [];
    const nextKey = lineKeyMatcher(baseLines);
    // SUB-01: dòng giao thầu tự ghép với dòng hợp đồng cha theo (mã hiệu, nội dung, đơn vị).
    let parentKeyOf: ReturnType<typeof parentLineMatcher> = () => null;
    if (contract.direction === 'GIAO_THAU' && contract.parentContractId) {
      const { parentVersionId } = await selfQuantities(scoped, contract.parentContractId);
      const parentLines = parentVersionId ? await scoped.boqLine.findMany({ where: { versionId: parentVersionId } }) : [];
      parentKeyOf = parentLineMatcher(parentLines);
    }

    return scoped.$transaction(async (tx) => {
      const removed = await tx.boqLine.deleteMany({ where: { versionId: version.id, partId: fields.phanId } });
      await tx.boqLine.createMany({
        data: analysis.dong.map((l, i) => ({
          projectId: contract.projectId,
          contractId: contract.id,
          versionId: version.id,
          partId: fields.phanId,
          lineKey: nextKey(l.code, l.description, l.unit),
          code: l.code,
          description: l.description,
          unit: l.unit,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          amount: l.amount,
          isSubcontract: contract.direction === 'GIAO_THAU',
          parentLineKey: parentKeyOf(l.code, l.description, l.unit),
          sortOrder: i,
          section: l.section,
        })),
      });
      const sub01 = await enforceSub01(tx, contract, version.id, me.userId);
      await writeAudit(tx, {
        entityType: 'ContractVersion',
        entityId: version.id,
        action: 'NHAP_BOQ_EXCEL',
        projectId: contract.projectId,
        userId: me.userId,
        after: {
          tep: file?.originalname,
          phanMem: analysis.phanMem.ma,
          phanId: fields.phanId,
          soDongCu: removed.count,
          soDongMoi: analysis.dong.length,
          tong: analysis.tongTinhLai,
          chapNhanLech: hasMismatch,
        },
      });
      return {
        daNhan: analysis.dong.length,
        tong: analysis.tongTinhLai,
        phanMem: analysis.phanMem,
        dongChuaGhepDongCha: sub01?.dongKhongCoDongCha ?? 0,
      };
    });
  }

  private async analyse(
    file: UploadedExcel | undefined,
    fields: z.infer<typeof PreviewFields>,
    rule: ReturnType<typeof roundingRuleOf>,
  ) {
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp Excel (trường "tep").');
    let sheets;
    try {
      sheets = await readWorkbook(file.buffer);
    } catch (error) {
      if (error instanceof UnsupportedFileError) throw new BadRequestException(error.message);
      throw error;
    }
    const detection = detectBoqLayout(sheets, fields.trangTinh);
    if (!detection) throw new BadRequestException('Không tìm thấy trang tính phù hợp trong tệp.');
    const { sheet, plugin } = detection;

    let headerRow = detection.header?.headerRow ?? null;
    let mapping: ColumnMapping | null = detection.header?.mapping ?? null;
    if (fields.dongTieuDe) {
      headerRow = fields.dongTieuDe - 1;
      mapping = mapping ?? detectHeader({ name: sheet.name, rows: sheet.rows.slice(headerRow, headerRow + 1) })?.mapping ?? null;
    }
    if (fields.banGhep) {
      let raw: unknown;
      try {
        raw = JSON.parse(fields.banGhep);
      } catch {
        throw new BadRequestException('Cách ghép cột (banGhep) không phải JSON hợp lệ.');
      }
      mapping = parseInput(MappingInput, raw) as ColumnMapping;
    }
    if (headerRow === null || !mapping) {
      throw new BadRequestException({
        message: 'Không nhận dạng được dòng tiêu đề. Hãy chỉ rõ dòng tiêu đề (dongTieuDe) và cách ghép cột (banGhep).',
        trangTinh: sheets.map((s) => s.name),
      });
    }
    const parsed: ParsedBoq = parseBoqRows(sheet, headerRow, mapping, plugin, rule);
    const tongLech =
      (parsed.fileTotal !== null && parsed.fileTotal !== parsed.computedTotal) ||
      (parsed.fileLinesTotal !== null && parsed.fileLinesTotal !== parsed.computedTotal);
    return {
      tep: file.originalname,
      phanMem: { ma: plugin.id, ten: plugin.name, trangThaiMau: plugin.sampleStatus },
      trangTinh: sheet.name,
      cacTrangTinh: sheets.map((s) => s.name),
      dongTieuDe: headerRow + 1,
      banGhep: mapping,
      tieuDeCot: (sheet.rows[headerRow] ?? []).map((c) => (c === null ? null : String(c))),
      dong: parsed.lines,
      loi: parsed.errors,
      dongLech: parsed.mismatchedRows,
      tongTinhLai: parsed.computedTotal,
      tongDongTep: parsed.fileLinesTotal,
      tongCongTep: parsed.fileTotal,
      tongLech,
    };
  }

  private async resolveVersion(scoped: ScopedPrisma, contractId: string, versionId?: string, ngay?: string) {
    if (versionId) {
      const version = await getVersionOr404(scoped, versionId);
      if (version.contractId !== contractId) throw new BadRequestException('Phiên bản không thuộc hợp đồng này.');
      return version;
    }
    const at = ngay ? parseInput(zDate, ngay) : today();
    const effective = await effectiveVersionAt(scoped, contractId, at);
    if (effective || ngay) return effective;
    // Chưa có phiên bản hiệu lực (hợp đồng mới lập): trả phiên bản mới nhất để xem, nhập.
    return scoped.contractVersion.findFirst({ where: { contractId }, orderBy: { seq: 'desc' } });
  }

  private async assertPart(scoped: ScopedPrisma, contractId: string, partId: string) {
    const part = await scoped.contractPart.findUnique({ where: { id: partId } });
    if (!part || part.contractId !== contractId) throw new BadRequestException('Phần hợp đồng không thuộc hợp đồng này.');
    return part;
  }
}

