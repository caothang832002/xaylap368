// M17-3 (docs/51 mục M17.3 "Giá dự thầu", M17.4, M17.5; BID-02; PL-51 — đề xuất, CHUA-DOI-CHIEU): giá dự thầu có phương án và phiên bản.
// - Lập, sửa, tạo phương án, phiên bản mới, trình duyệt: GIA_DU_THAU_SUA ở vai trò toàn công ty.
// - Xem chi tiết (đơn giá, phân tích, bảng giá, so sánh): GIA_DU_THAU_XEM (hoặc GIA_DU_THAU_SUA) ở bất kỳ phạm vi nào. Người chỉ có
//   DAU_THAU_XEM xem được danh sách phương án và dòng (mã, nội dung, đơn vị, khối lượng) nhưng nhận `null` ở đơn giá, thành tiền, phân tích,
//   bảng giá, tỷ lệ (kiểm thử M17 số 7, phần che).
// - Phương án độc lập: tạo từ phương án khác là CHÉP toàn bộ dòng, phân tích, bảng giá (kiểm thử M17 số 4). Chỉ phiên bản NHAP sửa được;
//   phiên bản đã trình, đã duyệt muốn sửa thì tạo phiên bản mới (chép).
// - Duyệt giá qua bộ luồng duyệt M14 loại GIA_DU_THAU (chứng từ không thuộc dự án; số tiền so hạn mức = tổng giá trước thuế).
// M17-3b (docs/51 mục M17.4, mục 9.18): nhập BOQ mời thầu từ Excel (bộ đọc chung `boq/readers`, chỉ khối lượng), xuất Excel bảng giá
// phương án và phần chênh tới dòng khi so sánh (kiểm thử M17 số 4, phần xuất), ô tham khảo khi nhập hao phí — năng suất thực tế (DS-7,
// chưa có → "chưa có số liệu thực tế") và giá mua gần nhất từ đơn mua M9-3 đã duyệt, chỉ cho người có DON_MUA_XEM, chỉ đơn ở dự án người
// đó có quyền (kiểm thử M17 số 7, phần giá mua gần nhất). "Dùng số này" do người lập bấm: thành phần gửi kèm nguồn và mã nguồn.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { canAnywhere, projectsWith, type UserContext } from '../access/user-context.js';
import type { DocInfo } from '../approvals/approval-doc-types.js';
import { cancelDocumentApproval, decideDocumentApproval, startDocumentApproval } from '../approvals/module-link.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zMoney, zRateBp, zUuid } from '../common/validation.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { parseBoqRows } from '../boq/boq-parser.js';
import { readWorkbook, UnsupportedFileError } from '../boq/excel.js';
import { detectHeader } from '../boq/readers/header-detection.js';
import { detectBoqLayout } from '../boq/readers/registry.js';
import type { ColumnMapping } from '../boq/readers/types.js';
import { XLSX_MIME } from '../cost/cost-queries.js';
import { FINAL_STATUSES } from './bid-calc.js';
import { ACTUAL_HINT, comparisonWorkbook, estimateWorkbook, invitationLines, mergePlan, NO_ACTUAL_DATA, useThisNumber, type PurchaseRef } from './estimate-io.js';
import {
  COST_KIND_LABELS,
  COST_KINDS,
  compareEstimates,
  estimateTotals,
  ESTIMATE_NOTE,
  formatScaled,
  nextOptionName,
  NORM_DECIMALS,
  parseScaled,
  PRICE_SOURCES,
  priceKey,
  type CostKind,
  type EstimateTotals,
  type LineInput,
} from './estimate-calc.js';

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zQty = z.string().refine((s) => parseScaled(s, 4) !== null, 'Khối lượng phải là số không âm, tối đa 4 chữ số lẻ.');
const zNorm = z.string().refine((s) => parseScaled(s, NORM_DECIMALS) !== null, `Hao phí phải là số không âm, tối đa ${NORM_DECIMALS} chữ số lẻ.`);
const zPrice = zMoney.refine((v) => v >= 0n, 'Đơn giá không được âm.');

const CreateInput = z.object({ phuongAn: z.string().trim().regex(/^[A-Z]{1,3}$/, 'Tên phương án là chữ in A, B, C…').optional(), tuGiaDuThauId: zUuid.optional(), ghiChu: zText(2000) }).strict();
const HeaderInput = z
  .object({ ghiChu: zText(2000), tyLeChiPhiChung: zRateBp.nullable().optional(), tyLeDuPhong: zRateBp.nullable().optional(), tyLeLoiNhuan: zRateBp.nullable().optional(), tinhThue: z.boolean().optional(), thueSuat: zRateBp.nullable().optional() })
  .strict();
const CostItem = z
  .object({
    loai: z.enum(COST_KINDS),
    ma: z.string().trim().min(1).max(100),
    ten: z.string().trim().min(1).max(300),
    vatTuId: zUuid.nullable().optional(),
    haoPhi: zNorm,
    donGia: zPrice.nullable().optional(),
    nguon: z.enum(PRICE_SOURCES).default('NHAP_TAY'),
    maNguon: zText(200),
  })
  .strict()
  .refine((c) => c.nguon === 'BANG_GIA_PHUONG_AN' || (c.donGia !== undefined && c.donGia !== null), 'Thành phần không lấy theo bảng giá phương án phải có đơn giá.')
  // M17-3b: "dùng số này" ghi nguồn — giá mua gần nhất phải chỉ rõ vật tư và đơn mua; thực tế công trình phải có mã bộ số liệu.
  .refine((c) => c.nguon !== 'GIA_MUA_GAN_NHAT' || (!!c.vatTuId && !!c.maNguon), 'Thành phần lấy giá mua gần nhất phải có vật tư và mã nguồn (đơn mua).')
  .refine((c) => c.nguon !== 'THUC_TE_CONG_TRINH' || !!c.maNguon, 'Thành phần lấy số thực tế công trình phải có mã bộ số liệu.');
const LinesInput = z
  .object({
    dong: z
      .array(z.object({ ma: z.string().trim().min(1).max(50), noiDung: z.string().trim().min(1).max(1000), donVi: z.string().trim().min(1).max(50), khoiLuong: zQty, hangMuc: zText(300), phanTich: z.array(CostItem).max(100).default([]) }).strict())
      .max(5000),
  })
  .strict()
  .refine((v) => new Set(v.dong.map((l) => l.ma)).size === v.dong.length, 'Mã dòng bị trùng.');
const PricesInput = z
  .object({ bangGia: z.array(z.object({ loai: z.enum(COST_KINDS), ma: z.string().trim().min(1).max(100), ten: z.string().trim().min(1).max(300), donVi: zText(50), donGia: zPrice }).strict()).max(2000) })
  .strict()
  .refine((v) => new Set(v.bangGia.map((p) => priceKey(p.loai, p.ma))).size === v.bangGia.length, 'Bảng giá có mục trùng (cùng loại, cùng mã).');
/** Trường gửi kèm tệp BOQ mời thầu (multipart, đều là chuỗi). `docThu=true`: chỉ đọc thử, không ghi. */
const ImportFields = z.object({ trangTinh: z.string().optional(), dongTieuDe: z.coerce.number().int().min(1).optional(), banGhep: z.string().optional(), docThu: z.enum(['true', 'false']).optional() });
const MappingInput = z
  .object({ code: z.number().int().min(0).optional(), description: z.number().int().min(0), unit: z.number().int().min(0).optional(), quantity: z.number().int().min(0) })
  .strip();
const ReferenceQuery = z.object({ loai: z.enum(COST_KINDS), vatTuId: zUuid.optional(), loaiCongViec: z.string().max(100).optional() });
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const PURCHASE_REF_LIMIT = 5;

interface UploadedExcel {
  buffer: Buffer;
  originalname: string;
  size: number;
}

const DecideInput = z.object({ quyetDinh: z.enum(['DUYET', 'TRA_LAI']), yKien: zText(2000), thayCho: zUuid.nullable().optional() }).strict();

export const FULL = { lines: { include: { costs: { orderBy: { sortOrder: 'asc' } } }, orderBy: { sortOrder: 'asc' } }, prices: { orderBy: [{ kind: 'asc' }, { objectKey: 'asc' }] } } satisfies Prisma.BidEstimateInclude;
export type EstimateFull = Prisma.BidEstimateGetPayload<{ include: typeof FULL }>;

export function estimateInputs(e: EstimateFull): { lines: LineInput[]; sheet: Map<string, bigint> } {
  return {
    lines: e.lines.map((l) => ({
      code: l.code,
      quantity: parseScaled(l.quantity.toFixed(4), 4)!,
      costs: l.costs.map((c) => ({ kind: c.kind, objectKey: c.objectKey, norm: parseScaled(c.norm.toFixed(NORM_DECIMALS), NORM_DECIMALS)!, unitPrice: c.unitPrice, priceSource: c.priceSource })),
    })),
    sheet: new Map(e.prices.map((p) => [priceKey(p.kind, p.objectKey), p.unitPrice])),
  };
}

export function totalsOf(e: EstimateFull): EstimateTotals {
  const { lines, sheet } = estimateInputs(e);
  return estimateTotals(lines, sheet, { overheadBp: e.overheadBp, contingencyBp: e.contingencyBp, profitBp: e.profitBp, vatEnabled: e.vatEnabled, vatRateBp: e.vatRateBp });
}

function docInfo(e: { option: string; version: number; createdById: string | null }, code: string, amount: bigint): DocInfo {
  return { projectId: null, contractId: null, amount, days: null, creatorId: e.createdById, title: `Giá dự thầu ${code} — phương án ${e.option}, phiên bản ${e.version}` };
}

@Controller()
export class EstimatesController {
  constructor(private readonly prisma: PrismaService) {}

  private canSeePrices(me: UserContext) {
    return canAnywhere(me, 'GIA_DU_THAU_XEM') || canAnywhere(me, 'GIA_DU_THAU_SUA');
  }

  private requireView(me: UserContext) {
    if (!canAnywhere(me, 'DAU_THAU_XEM') && !this.canSeePrices(me)) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền DAU_THAU_XEM).');
  }

  private requireEdit(me: UserContext) {
    requirePermission(me, 'GIA_DU_THAU_SUA', null);
  }

  @Get('dau-thau/co-hoi/:id/gia-du-thau')
  async list(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireView(me);
    const o = await this.findOpportunity(id);
    const rows = await this.prisma.bidEstimate.findMany({ where: { opportunityId: o.id }, include: FULL, orderBy: [{ option: 'asc' }, { version: 'asc' }] });
    const see = this.canSeePrices(me);
    return { ghiChuCachTinh: ESTIMATE_NOTE, giaDuThau: rows.map((e) => ({ ...this.header(e, see), tong: see ? this.totalsView(totalsOf(e)) : null, soDong: e.lines.length })) };
  }

  @Get('dau-thau/gia-du-thau/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireView(me);
    return this.detail(await this.findEstimate(id), this.canSeePrices(me));
  }

  /** Tạo phương án mới (trống hoặc chép toàn bộ từ một giá dự thầu khác của cùng cơ hội) — phiên bản 1. */
  @Post('dau-thau/co-hoi/:id/gia-du-thau')
  async create(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const o = await this.findOpportunity(id);
    if (FINAL_STATUSES.includes(o.status) || o.status === 'DA_NOP') throw new ConflictException('Cơ hội đã nộp hoặc đã kết thúc, không lập phương án giá mới.');
    const input = parseInput(CreateInput, body ?? {});
    const source = input.tuGiaDuThauId ? await this.findEstimate(input.tuGiaDuThauId) : null;
    if (source && source.opportunityId !== o.id) throw new BadRequestException('Giá dự thầu nguồn không thuộc cơ hội này.');
    const existing = await this.prisma.bidEstimate.findMany({ where: { opportunityId: o.id }, select: { option: true } });
    const option = input.phuongAn ?? nextOptionName(existing.map((e) => e.option));
    if (existing.some((e) => e.option === option)) throw new ConflictException(`Phương án ${option} đã có; muốn sửa thì tạo phiên bản mới.`);
    const created = await this.prisma.$transaction(async (tx) => {
      const e = await this.copyInto(tx, me, o.id, option, 1, source, input.ghiChu ?? source?.assumptions ?? null);
      await writeAudit(tx, { entityType: 'BidEstimate', entityId: e.id, action: 'TAO', projectId: null, userId: me.userId, after: { coHoi: o.code, phuongAn: option, phienBan: 1, chepTu: source?.id ?? null } });
      return e;
    });
    return this.detail(await this.findEstimate(created.id), true);
  }

  /** Phiên bản mới của cùng phương án: chép toàn bộ phiên bản này (thường là bản đã trình, đã duyệt). */
  @Post('dau-thau/gia-du-thau/:id/phien-ban-moi')
  async newVersion(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireEdit(me);
    const source = await this.findEstimate(id);
    const o = await this.findOpportunity(source.opportunityId);
    if (FINAL_STATUSES.includes(o.status)) throw new ConflictException('Cơ hội đã kết thúc.');
    const last = await this.prisma.bidEstimate.findFirst({ where: { opportunityId: o.id, option: source.option }, orderBy: { version: 'desc' } });
    if (last && last.status === 'NHAP') throw new ConflictException(`Phương án ${source.option} đang có phiên bản ${last.version} ở trạng thái nháp; sửa bản đó.`);
    const created = await this.prisma.$transaction(async (tx) => {
      const e = await this.copyInto(tx, me, o.id, source.option, (last?.version ?? 0) + 1, source, source.assumptions);
      await writeAudit(tx, { entityType: 'BidEstimate', entityId: e.id, action: 'PHIEN_BAN_MOI', projectId: null, userId: me.userId, after: { phuongAn: source.option, phienBan: e.version, chepTu: source.id } });
      return e;
    });
    return this.detail(await this.findEstimate(created.id), true);
  }

  @Put('dau-thau/gia-du-thau/:id')
  async updateHeader(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const before = await this.editable(id);
    const input = parseInput(HeaderInput, body);
    await this.prisma.$transaction(async (tx) => {
      const after = await tx.bidEstimate.update({
        where: { id },
        data: { assumptions: input.ghiChu, overheadBp: input.tyLeChiPhiChung, contingencyBp: input.tyLeDuPhong, profitBp: input.tyLeLoiNhuan, vatEnabled: input.tinhThue, vatRateBp: input.thueSuat },
      });
      await writeAudit(tx, { entityType: 'BidEstimate', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before: this.header(before, true), after: this.header({ ...after, lines: [], prices: [] }, true) });
    });
    return this.detail(await this.findEstimate(id), true);
  }

  /** Thay toàn bộ dòng và phân tích đơn giá (bản nháp). */
  @Put('dau-thau/gia-du-thau/:id/dong')
  async replaceLines(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const before = await this.editable(id);
    const input = parseInput(LinesInput, body);
    const materialIds = [...new Set(input.dong.flatMap((l) => l.phanTich.map((c) => c.vatTuId).filter((x): x is string => !!x)))];
    if (materialIds.length && (await this.prisma.material.count({ where: { id: { in: materialIds } } })) !== materialIds.length) throw new BadRequestException('Có vật tư không có trong danh mục.');
    const beforeTotals = totalsOf(before);
    await this.prisma.$transaction(async (tx) => {
      await tx.bidEstimateLine.deleteMany({ where: { estimateId: id } });
      for (const [i, l] of input.dong.entries()) {
        await tx.bidEstimateLine.create({
          data: {
            estimateId: id,
            code: l.ma,
            content: l.noiDung,
            unit: l.donVi,
            quantity: formatScaled(parseScaled(l.khoiLuong, 4)!, 4),
            wbsName: l.hangMuc ?? null,
            sortOrder: i,
            costs: { create: l.phanTich.map((c, j) => ({ kind: c.loai, objectKey: c.ma, objectName: c.ten, materialId: c.vatTuId ?? null, norm: formatScaled(parseScaled(c.haoPhi, NORM_DECIMALS)!, NORM_DECIMALS), unitPrice: c.nguon === 'BANG_GIA_PHUONG_AN' ? null : c.donGia!, priceSource: c.nguon, sourceRef: c.maNguon ?? null, sortOrder: j })) },
          },
        });
      }
      await tx.bidEstimate.update({ where: { id }, data: { updatedAt: new Date() } });
      await writeAudit(tx, { entityType: 'BidEstimate', entityId: id, action: 'SUA_DONG', projectId: null, userId: me.userId, before: { soDong: before.lines.length, tongTrucTiep: beforeTotals.tongTrucTiep }, after: { soDong: input.dong.length } });
    });
    return this.detail(await this.findEstimate(id), true);
  }

  /** Thay bảng giá phương án (bản nháp): đổi một chỗ, mọi thành phần lấy theo bảng giá của phương án đổi theo. */
  @Put('dau-thau/gia-du-thau/:id/bang-gia')
  async replacePrices(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const before = await this.editable(id);
    const input = parseInput(PricesInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.bidPriceItem.deleteMany({ where: { estimateId: id } });
      if (input.bangGia.length) await tx.bidPriceItem.createMany({ data: input.bangGia.map((p) => ({ estimateId: id, kind: p.loai, objectKey: p.ma, name: p.ten, unit: p.donVi ?? null, unitPrice: p.donGia })) });
      await tx.bidEstimate.update({ where: { id }, data: { updatedAt: new Date() } });
      await writeAudit(tx, { entityType: 'BidEstimate', entityId: id, action: 'SUA_BANG_GIA', projectId: null, userId: me.userId, before: before.prices.map((p) => ({ loai: p.kind, ma: p.objectKey, donGia: p.unitPrice })), after: input.bangGia.map((p) => ({ loai: p.loai, ma: p.ma, donGia: p.donGia })) });
    });
    return this.detail(await this.findEstimate(id), true);
  }

  @Post('dau-thau/gia-du-thau/:id/trinh')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireEdit(me);
    const e = await this.editable(id);
    if (!e.lines.length) throw new BadRequestException('Giá dự thầu chưa có dòng nào.');
    const o = await this.findOpportunity(e.opportunityId);
    const totals = totalsOf(e);
    const result = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.bidEstimate.updateMany({ where: { id, status: 'NHAP' }, data: { status: 'CHO_DUYET', submittedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Giá dự thầu vừa được người khác đổi trạng thái. Hãy tải lại.');
      const approval = await startDocumentApproval(tx, this.prisma, me, 'GIA_DU_THAU', id, docInfo(e, o.code, totals.tongTruocThue));
      await writeAudit(tx, { entityType: 'BidEstimate', entityId: id, action: 'TRINH', projectId: null, userId: me.userId, after: { tongTruocThue: totals.tongTruocThue, tongGia: totals.tongGia, thanhPhanThieuGia: totals.thieuGia } });
      return approval;
    });
    return { ...(await this.detail(await this.findEstimate(id), true)), canhBaoLuongDuyet: result.canhBao, canhBao: totals.thieuGia ? [`Còn ${totals.thieuGia} thành phần chưa có đơn giá (tính như 0).`] : [] };
  }

  @Post('dau-thau/gia-du-thau/:id/quyet-dinh')
  async decide(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireView(me);
    const input = parseInput(DecideInput, body);
    const e = await this.findEstimate(id);
    if (e.status !== 'CHO_DUYET') throw new ConflictException('Giá dự thầu không ở trạng thái chờ duyệt.');
    const o = await this.findOpportunity(e.opportunityId);
    await this.prisma.$transaction(async (tx) => {
      const saved = await decideDocumentApproval(tx, this.prisma, me, 'GIA_DU_THAU', id, { decision: input.quyetDinh, comment: input.yKien ?? null, onBehalfOfId: input.thayCho ?? null, legacy: { info: docInfo(e, o.code, totalsOf(e).tongTruocThue), submittedById: e.createdById, submittedAt: e.submittedAt } });
      if (saved.status === 'DANG_DUYET') return;
      const next = saved.status === 'DA_DUYET' ? 'DA_DUYET' : 'NHAP';
      const changed = await tx.bidEstimate.updateMany({ where: { id, status: 'CHO_DUYET' }, data: { status: next, approvedAt: next === 'DA_DUYET' ? new Date() : null } });
      if (changed.count !== 1) throw new ConflictException('Giá dự thầu vừa được người khác đổi trạng thái. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'BidEstimate', entityId: id, action: next === 'DA_DUYET' ? 'DUYET' : 'TRA_LAI', projectId: null, userId: me.userId, after: { trangThai: next, yKien: input.yKien ?? null } });
    });
    return this.detail(await this.findEstimate(id), this.canSeePrices(me));
  }

  /** Rút lại bản đang chờ duyệt về nháp (hủy phiên duyệt đang dở). */
  @Post('dau-thau/gia-du-thau/:id/rut-lai')
  async withdraw(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireEdit(me);
    const e = await this.findEstimate(id);
    if (e.status !== 'CHO_DUYET') throw new ConflictException('Chỉ rút lại được bản đang chờ duyệt.');
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.bidEstimate.updateMany({ where: { id, status: 'CHO_DUYET' }, data: { status: 'NHAP', submittedAt: null } });
      if (changed.count !== 1) throw new ConflictException('Giá dự thầu vừa được người khác đổi trạng thái. Hãy tải lại.');
      await cancelDocumentApproval(tx, me, 'GIA_DU_THAU', id, 'Người lập rút lại để sửa.');
      await writeAudit(tx, { entityType: 'BidEstimate', entityId: id, action: 'RUT_LAI', projectId: null, userId: me.userId });
    });
    return this.detail(await this.findEstimate(id), true);
  }

  /** So sánh hai giá dự thầu của cùng cơ hội (B − A): theo tổng, theo loại chi phí, theo từng dòng; `dongChenh` là phần chênh tới dòng. */
  @Get('dau-thau/co-hoi/:id/so-sanh-gia')
  async compare(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('a') a?: string, @Query('b') b?: string) {
    return (await this.compareData(me, id, a, b)).view;
  }

  /** Xuất Excel phần so sánh: tổng, theo loại chi phí, phần chênh tới dòng (kiểm thử M17 số 4, phần xuất). */
  @Get('dau-thau/co-hoi/:id/so-sanh-gia/xuat-excel')
  async compareExcel(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('a') a?: string, @Query('b') b?: string): Promise<StreamableFile> {
    const { view, code, theoLoaiMap } = await this.compareData(me, id, a, b);
    const name = (e: { phuongAn: string; phienBan: number }) => `PA ${e.phuongAn} v${e.phienBan}`;
    const wb = comparisonWorkbook({ coHoi: code, a: name(view.a), b: name(view.b), tong: view.tong, theoLoai: theoLoaiMap, dong: view.dongChenh });
    const content = Buffer.from(await wb.xlsx.writeBuffer());
    return new StreamableFile(content, { type: XLSX_MIME, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(`so-sanh-gia-${code}-${view.a.phuongAn}${view.a.phienBan}-${view.b.phuongAn}${view.b.phienBan}.xlsx`)}` });
  }

  /** Xuất Excel bảng giá một phương án: tổng hợp, dòng, phân tích đơn giá, bảng giá. */
  @Get('dau-thau/gia-du-thau/:id/xuat-excel')
  async exportExcel(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    if (!this.canSeePrices(me)) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền GIA_DU_THAU_XEM).');
    const e = await this.findEstimate(id);
    const o = await this.findOpportunity(e.opportunityId);
    const sheet = new Map(e.prices.map((p) => [priceKey(p.kind, p.objectKey), p.unitPrice]));
    const wb = estimateWorkbook({
      coHoi: o.code,
      phuongAn: e.option,
      phienBan: e.version,
      trangThai: e.status,
      rates: { overheadBp: e.overheadBp, contingencyBp: e.contingencyBp, profitBp: e.profitBp, vatEnabled: e.vatEnabled, vatRateBp: e.vatRateBp },
      lines: e.lines.map((l) => ({
        code: l.code,
        content: l.content,
        unit: l.unit,
        quantity: l.quantity.toFixed(4),
        wbsName: l.wbsName,
        costs: l.costs.map((c) => ({ kind: c.kind as CostKind, objectKey: c.objectKey, objectName: c.objectName, norm: c.norm.toFixed(NORM_DECIMALS), priceUsed: c.priceSource === 'BANG_GIA_PHUONG_AN' ? (sheet.get(priceKey(c.kind as CostKind, c.objectKey)) ?? null) : c.unitPrice, priceSource: c.priceSource as (typeof PRICE_SOURCES)[number], sourceRef: c.sourceRef })),
      })),
      prices: e.prices.map((p) => ({ kind: p.kind as CostKind, objectKey: p.objectKey, name: p.name, unit: p.unit, unitPrice: p.unitPrice })),
      totals: totalsOf(e),
    });
    const content = Buffer.from(await wb.xlsx.writeBuffer());
    return new StreamableFile(content, { type: XLSX_MIME, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(`gia-du-thau-${o.code}-${e.option}${e.version}.xlsx`)}` });
  }

  /**
   * Nhập BOQ mời thầu từ Excel vào bản nháp (thay danh sách dòng): bộ đọc chung tự nhận dòng tiêu đề, cột; chỉ đọc mã, nội dung, đơn vị,
   * khối lượng, hạng mục (dòng nhóm). Dòng cũ cùng mã giữ phân tích đơn giá. `docThu=true` chỉ đọc thử.
   */
  @Post('dau-thau/gia-du-thau/:id/nhap-excel')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  async importExcel(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedExcel | undefined, @Body() body: unknown) {
    this.requireEdit(me);
    const before = await this.editable(id);
    const fields = parseInput(ImportFields, body ?? {});
    const analysis = await this.analyseInvitation(file, fields);
    const plan = mergePlan(before.lines.map((l) => l.code), analysis.dong);
    const preview = { ...analysis, giuPhanTich: plan.giuPhanTich.length, dongMoi: plan.dongMoi.length, dongBo: plan.dongBo };
    if (fields.docThu === 'true') return preview;
    if (analysis.loi.length) throw new BadRequestException({ message: 'Tệp còn dòng lỗi, chưa nhận. Sửa tệp hoặc cách ghép cột rồi thử lại.', ...preview });
    if (!analysis.dong.length) throw new BadRequestException('Không tìm thấy dòng khối lượng nào trong tệp.');
    const oldByCode = new Map(before.lines.map((l) => [l.code, l]));
    await this.prisma.$transaction(async (tx) => {
      const locked = await tx.bidEstimate.updateMany({ where: { id, status: 'NHAP' }, data: { updatedAt: new Date() } });
      if (locked.count !== 1) throw new ConflictException('Giá dự thầu vừa được người khác đổi trạng thái. Hãy tải lại.');
      await tx.bidEstimateLine.deleteMany({ where: { estimateId: id } });
      for (const [i, l] of analysis.dong.entries()) {
        const old = oldByCode.get(l.ma);
        await tx.bidEstimateLine.create({
          data: {
            estimateId: id,
            code: l.ma,
            content: l.noiDung,
            unit: l.donVi,
            quantity: l.khoiLuong,
            wbsName: l.hangMuc,
            sortOrder: i,
            costs: old ? { create: old.costs.map((c) => ({ kind: c.kind, objectKey: c.objectKey, objectName: c.objectName, materialId: c.materialId, norm: c.norm, unitPrice: c.unitPrice, priceSource: c.priceSource, sourceRef: c.sourceRef, sortOrder: c.sortOrder })) } : undefined,
          },
        });
      }
      await writeAudit(tx, { entityType: 'BidEstimate', entityId: id, action: 'NHAP_BOQ_MOI_THAU', projectId: null, userId: me.userId, before: { soDong: before.lines.length }, after: { tep: file?.originalname ?? null, phanMem: analysis.phanMem.ma, soDong: analysis.dong.length, giuPhanTich: plan.giuPhanTich.length, dongBo: plan.dongBo } });
    });
    return { ...preview, daNhan: analysis.dong.length, giaDuThau: await this.detail(await this.findEstimate(id), true) };
  }

  /**
   * Ô tham khảo khi nhập hao phí một thành phần. Năng suất, đơn giá thực tế theo loại công việc (bộ số liệu DS-7 qua `referenceFor` của
   * M21-6): chưa có nên trả "chưa có số liệu thực tế". Giá mua gần nhất của vật tư: đơn mua đã duyệt (hoặc đã đóng sau duyệt), mới nhất trước,
   * chỉ cho người có DON_MUA_XEM và chỉ đơn ở dự án người đó có quyền này. Không tự điền: kèm gói "dùng số này" để người lập bấm.
   */
  @Get('dau-thau/gia-du-thau-tham-khao')
  async reference(@CurrentUser() me: UserContext, @Query() query: Record<string, string>) {
    if (!this.canSeePrices(me)) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền GIA_DU_THAU_XEM).');
    const q = parseInput(ReferenceQuery, query);
    const thucTe = { coSoLieu: false, thongBao: NO_ACTUAL_DATA, ghiNhac: ACTUAL_HINT, loaiCongViec: q.loaiCongViec ?? null, bo: [] as unknown[] };
    if (q.loai !== 'VAT_LIEU' || !q.vatTuId) return { thucTe, giaMuaGanNhat: null };
    const material = await this.prisma.material.findUnique({ where: { id: q.vatTuId } });
    if (!material) throw new NotFoundException('Không tìm thấy vật tư.');
    const scope = projectsWith(me, 'DON_MUA_XEM');
    if (scope !== 'ALL' && scope.size === 0) return { thucTe, giaMuaGanNhat: { duocXem: false, thongBao: 'Chỉ người có quyền xem đơn mua (DON_MUA_XEM) mới thấy giá mua gần nhất.', dong: null } };
    const rows = await this.prisma.purchaseOrderLine.findMany({
      where: { materialId: material.id, order: { status: { in: ['DA_DUYET', 'DA_DONG'] }, ...(scope === 'ALL' ? {} : { projectId: { in: [...scope] } }) } },
      include: { order: { select: { id: true, number: true, date: true, projectId: true, supplierId: true } } },
      orderBy: [{ order: { date: 'desc' } }, { order: { createdAt: 'desc' } }],
      take: PURCHASE_REF_LIMIT,
    });
    const suppliers = new Map((await this.prisma.partner.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.order.supplierId))] } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    const refs: PurchaseRef[] = rows.map((r) => ({ donMuaId: r.order.id, dongId: r.id, soDon: r.order.number, ngay: r.order.date, duAnId: r.order.projectId, nhaCungCapId: r.order.supplierId, nhaCungCap: suppliers.get(r.order.supplierId) ?? null, donGia: r.unitCost, donVi: material.unit }));
    return {
      thucTe,
      giaMuaGanNhat: {
        duocXem: true,
        vatTu: { id: material.id, ma: material.code, ten: material.name, donVi: material.unit },
        thongBao: refs.length ? null : 'Chưa có đơn mua đã duyệt cho vật tư này.',
        dong: refs.map((r) => ({ ...r, ngay: r.ngay.toISOString().slice(0, 10), dungSoNay: useThisNumber(r) })),
      },
    };
  }

  private async compareData(me: UserContext, id: string, a?: string, b?: string) {
    if (!this.canSeePrices(me)) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền GIA_DU_THAU_XEM).');
    const o = await this.findOpportunity(id);
    if (!a || !b) throw new BadRequestException('Chọn hai giá dự thầu để so sánh (a, b).');
    const [x, y] = [await this.findEstimate(a), await this.findEstimate(b)];
    if (x.opportunityId !== o.id || y.opportunityId !== o.id) throw new BadRequestException('Hai giá dự thầu phải cùng cơ hội.');
    const result = compareEstimates(totalsOf(x), totalsOf(y));
    const view = {
      ghiChuCachTinh: ESTIMATE_NOTE,
      a: { id: x.id, phuongAn: x.option, phienBan: x.version },
      b: { id: y.id, phuongAn: y.option, phienBan: y.version },
      ...result,
      theoLoai: COST_KINDS.map((k) => ({ loai: k, ten: COST_KIND_LABELS[k], ...result.theoLoai[k] })),
      dong: this.withContent(result.dong, x, y),
      dongChenh: this.withContent(result.dongChenh, x, y),
    };
    return { code: o.code, view, theoLoaiMap: result.theoLoai };
  }

  private async analyseInvitation(file: UploadedExcel | undefined, fields: z.infer<typeof ImportFields>) {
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
      mapping = detectHeader({ name: sheet.name, rows: sheet.rows.slice(headerRow, headerRow + 1) })?.mapping ?? mapping;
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
    if (headerRow === null || !mapping) throw new BadRequestException({ message: 'Không nhận dạng được dòng tiêu đề. Hãy chỉ rõ dòng tiêu đề (dongTieuDe) và cách ghép cột (banGhep: mã, nội dung, đơn vị, khối lượng).', trangTinh: sheets.map((s) => s.name) });
    const parsed = parseBoqRows(sheet, headerRow, mapping, plugin, undefined, { quantityOnly: true });
    const lines = invitationLines(parsed.lines);
    return {
      tep: file.originalname,
      phanMem: { ma: plugin.id, ten: plugin.name, trangThaiMau: plugin.sampleStatus },
      trangTinh: sheet.name,
      dongTieuDe: headerRow + 1,
      banGhep: { code: mapping.code, description: mapping.description, unit: mapping.unit, quantity: mapping.quantity },
      dong: lines.dong,
      loi: [...parsed.errors, ...lines.loi].sort((p, q) => p.sourceRow - q.sourceRow),
    };
  }

  // ---------------------------------------------------------------- Phần dùng chung

  private withContent<T extends { ma: string }>(rows: T[], x: EstimateFull, y: EstimateFull) {
    const info = new Map([...x.lines, ...y.lines].map((l) => [l.code, { noiDung: l.content, donVi: l.unit }]));
    return rows.map((r) => ({ ...r, ...info.get(r.ma) }));
  }

  private async copyInto(tx: Prisma.TransactionClient, me: UserContext, opportunityId: string, option: string, version: number, source: EstimateFull | null, assumptions: string | null) {
    const e = await tx.bidEstimate.create({
      data: {
        opportunityId,
        option,
        version,
        assumptions,
        overheadBp: source?.overheadBp ?? null,
        contingencyBp: source?.contingencyBp ?? null,
        profitBp: source?.profitBp ?? null,
        vatEnabled: source?.vatEnabled ?? false,
        vatRateBp: source?.vatRateBp ?? null,
        basedOnId: source?.id ?? null,
        createdById: me.userId,
      },
    });
    if (source) {
      for (const l of source.lines) {
        await tx.bidEstimateLine.create({
          data: {
            estimateId: e.id,
            code: l.code,
            content: l.content,
            unit: l.unit,
            quantity: l.quantity,
            wbsName: l.wbsName,
            sortOrder: l.sortOrder,
            costs: { create: l.costs.map((c) => ({ kind: c.kind, objectKey: c.objectKey, objectName: c.objectName, materialId: c.materialId, norm: c.norm, unitPrice: c.unitPrice, priceSource: c.priceSource, sourceRef: c.sourceRef, sortOrder: c.sortOrder })) },
          },
        });
      }
      if (source.prices.length) await tx.bidPriceItem.createMany({ data: source.prices.map((p) => ({ estimateId: e.id, kind: p.kind, objectKey: p.objectKey, name: p.name, unit: p.unit, unitPrice: p.unitPrice })) });
    }
    return e;
  }

  private async findOpportunity(id: string) {
    const o = zUuid.safeParse(id).success ? await this.prisma.bidOpportunity.findUnique({ where: { id } }) : null;
    if (!o) throw new NotFoundException('Không tìm thấy cơ hội dự thầu.');
    return o;
  }

  private async findEstimate(id: string): Promise<EstimateFull> {
    const e = zUuid.safeParse(id).success ? await this.prisma.bidEstimate.findUnique({ where: { id }, include: FULL }) : null;
    if (!e) throw new NotFoundException('Không tìm thấy giá dự thầu.');
    return e;
  }

  private async editable(id: string): Promise<EstimateFull> {
    const e = await this.findEstimate(id);
    if (e.status !== 'NHAP') throw new ConflictException(e.status === 'DA_DUYET' ? 'Phiên bản đã duyệt không sửa được; tạo phiên bản mới.' : 'Phiên bản đang chờ duyệt; rút lại hoặc chờ trả lại rồi sửa.');
    return e;
  }

  private header(e: EstimateFull | (Omit<EstimateFull, 'lines' | 'prices'> & { lines: unknown[]; prices: unknown[] }), see: boolean) {
    return {
      id: e.id,
      coHoiId: e.opportunityId,
      phuongAn: e.option,
      phienBan: e.version,
      trangThai: e.status,
      ghiChu: e.assumptions,
      tyLeChiPhiChung: see ? e.overheadBp : null,
      tyLeDuPhong: see ? e.contingencyBp : null,
      tyLeLoiNhuan: see ? e.profitBp : null,
      tinhThue: e.vatEnabled,
      thueSuat: see ? e.vatRateBp : null,
      chepTuId: e.basedOnId,
      trinhLuc: e.submittedAt,
      duyetLuc: e.approvedAt,
      capNhatLuc: e.updatedAt,
    };
  }

  private totalsView(t: EstimateTotals) {
    return {
      tongTrucTiep: t.tongTrucTiep,
      chiPhiChung: t.chiPhiChung,
      duPhong: t.duPhong,
      loiNhuan: t.loiNhuan,
      tongTruocThue: t.tongTruocThue,
      thueGtgt: t.thueGtgt,
      tongGia: t.tongGia,
      theoLoai: COST_KINDS.map((k) => ({ loai: k, ten: COST_KIND_LABELS[k], giaTri: t.theoLoai[k] })),
      thanhPhanThieuGia: t.thieuGia,
    };
  }

  private detail(e: EstimateFull, see: boolean) {
    const t = totalsOf(e);
    const byCode = new Map(t.dong.map((d) => [d.code, d]));
    const sheet = new Map(e.prices.map((p) => [priceKey(p.kind, p.objectKey), p.unitPrice]));
    return {
      ghiChuCachTinh: ESTIMATE_NOTE,
      ...this.header(e, see),
      tong: see ? this.totalsView(t) : null,
      dong: e.lines.map((l) => {
        const r = byCode.get(l.code)!;
        return {
          id: l.id,
          ma: l.code,
          noiDung: l.content,
          donVi: l.unit,
          khoiLuong: l.quantity.toFixed(4),
          hangMuc: l.wbsName,
          donGia: see ? r.donGia : null,
          thanhTien: see ? r.thanhTien : null,
          phanTich: see
            ? l.costs.map((c) => ({
                id: c.id,
                loai: c.kind as CostKind,
                ma: c.objectKey,
                ten: c.objectName,
                vatTuId: c.materialId,
                haoPhi: c.norm.toFixed(NORM_DECIMALS),
                donGia: c.unitPrice,
                donGiaDung: c.priceSource === 'BANG_GIA_PHUONG_AN' ? (sheet.get(priceKey(c.kind, c.objectKey)) ?? null) : c.unitPrice,
                nguon: c.priceSource,
                maNguon: c.sourceRef,
              }))
            : null,
        };
      }),
      bangGia: see ? e.prices.map((p) => ({ id: p.id, loai: p.kind, ma: p.objectKey, ten: p.name, donVi: p.unit, donGia: p.unitPrice })) : null,
    };
  }
}
