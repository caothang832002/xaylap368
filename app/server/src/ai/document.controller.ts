// M22-7 (docs/55 mục 3.4, 4.6, 4.7, 4.8; PL-10, PL-16, PL-17, PL-18, PL-41 — CHUA-DOI-CHIEU): ĐỌC PHIẾU giao hàng, phiếu cân, hóa đơn bằng ảnh.
// - AI CHỈ ĐỀ XUẤT: lần đọc ở trạng thái CHO_KIEM; người kiểm sửa từng trường, chọn vật tư, đơn mua rồi mới tạo PHIẾU NHẬP NHÁP (M9-1)
//   hoặc HÓA ĐƠN NHÀ CUNG CẤP (M9-4). Không ghi sổ, không duyệt trả: việc đó vẫn do người làm theo luồng M9. Hóa đơn tạo qua đúng
//   đường nhập của M9-4 (M9-4 không có trạng thái "nháp": hóa đơn ở GIU_LAI hoặc CHO_DUYET, người nhập không tự duyệt).
// - Tiến trình OCR tách rời (document-reader.ts); dịch vụ OCR ngoài hệ thống của 368 chỉ dùng khi dự án bật cho phép (TC-PL-016).
// - Số lượng thực nhận do thủ kho xác nhận: mặc định điền số trên phiếu, tạo phiếu nhập phải kèm xác nhận của thủ kho.
// - Quyền DOC_PHIEU (thủ kho, phòng vật tư, kế toán); tạo nháp còn cần quyền của M9 (KHO_NHAP_XUAT, CONG_NO_NCC_SUA). Giá chỉ hiện với
//   người có KHO_XEM_GIA. Tài khoản ngoài bị chặn từ cổng. Vết: AiProposal (đầu ra AI gốc, bản người kiểm đã sửa trong `reviewed`).
// - Phần nhập TỆP DỮ LIỆU hóa đơn điện tử chờ văn bản gốc (PL-66, Issue #37): chưa làm, không tự đặt cấu trúc theo trí nhớ.
//   Trên màn hình phải ghi "chưa tra cứu hóa đơn với cơ quan thuế".
// - M22-9 (docs/58 mục H): loại DE_NGHI_VAT_TU — phiếu đề nghị mua/cấp vật tư bằng giấy → ĐỀ XUẤT VẬT TƯ NHÁP (M9-3), tạo qua đúng hàm
//   của M9-3 (quyền VAT_TU_DE_XUAT, người lập là người kiểm). Không trình, không duyệt. Ô đọc kém (đỏ) phải được người kiểm chọn lại.
//   Cảnh báo không chặn: thiếu định mức, vượt được phép dùng (cùng cách M9-3 STK-04), trùng ảnh. Đọc phiếu đề nghị cần DOC_PHIEU hoặc
//   VAT_TU_DE_XUAT (chỉ huy trưởng lập đề xuất). Chức năng AI riêng DOC_DE_NGHI_VAT_TU trong sổ đăng ký AI.
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { MAX_BYTES, sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { formatQuantity, parseQuantity, QUANTITY_SCALE, roundMoney } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { receivedByOrderLine, requestedByNormKey } from '../purchasing/purchasing-queries.js';
import { RequisitionsController } from '../purchasing/requisitions.controller.js';
import { normDemand } from '../stock/norm-queries.js';
import { SupplierInvoicesController } from '../purchasing/supplier-invoices.controller.js';
import { StockVouchersController } from '../stock/stock-vouchers.controller.js';
import { Prisma } from '../generated/prisma/client.js';
import { findAiFunction } from './ai-registry.js';
import { accuracyBy, type AccuracyInput } from './document-accuracy.js';
import { DEFAULT_DOC_PHIEU_CONFIG, DOC_PHIEU_SETTING_KEY, DocPhieuConfigInput, extractDocument, extractRequisition, mergeDocPhieuConfig, normalizeName, parseVnDate, parseVnMoney, parseVnQuantity, type DocPhieuConfig, type DocumentKind, type ExtractionResult } from './document-extract.js';
import {
  buildWarnings, conversionFor, matchMaterial, matchSupplier, matchWbs, mulQuantity, pickOrder, pickOrderLine, requisitionWarnings, toScaled,
  type AliasLite, type DocWarning, type MaterialLite, type OrderLite, type PartnerLite, type RequisitionWarningLine, type WarningLine,
} from './document-match.js';
import { resolveDocumentReader, type DocumentReader, type OcrBlock } from './document-reader.js';

/** Chức năng AI theo loại chứng từ (sổ đăng ký AI, docs/55 mục 4.7). Chưa rõ loại thì ghi theo phiếu giao. */
export const DOC_FEATURE_OF: Record<DocumentKind, 'DOC_PHIEU_GIAO' | 'DOC_PHIEU_CAN' | 'DOC_HOA_DON' | 'DOC_DE_NGHI_VAT_TU'> = {
  PHIEU_GIAO: 'DOC_PHIEU_GIAO',
  PHIEU_CAN: 'DOC_PHIEU_CAN',
  HOA_DON: 'DOC_HOA_DON',
  CHUA_RO: 'DOC_PHIEU_GIAO',
  DE_NGHI_VAT_TU: 'DOC_DE_NGHI_VAT_TU',
};
/** M22-9: chức năng AI đọc phiếu đề nghị vật tư. */
export const REQUISITION_FEATURE = 'DOC_DE_NGHI_VAT_TU';
const REQ_KIND = 'DE_NGHI_VAT_TU' as const;
const DOC_FEATURES = ['DOC_PHIEU_GIAO', 'DOC_PHIEU_CAN', 'DOC_HOA_DON'] as const;
const KINDS = ['PHIEU_GIAO', 'PHIEU_CAN', 'HOA_DON', 'CHUA_RO', 'DE_NGHI_VAT_TU'] as const;
const STATUSES = ['DANG_DOC', 'CHO_KIEM', 'DA_TAO_NHAP', 'BO_QUA', 'LOI'] as const;
const MIME_OK = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const NOT_CHECKED_TAX = 'Chưa tra cứu hóa đơn với cơ quan thuế (chức năng này chưa làm ở bản này).';

const FIELD_KEYS = ['nhaCungCap', 'maSoThue', 'soChungTu', 'kyHieu', 'ngay', 'bienSo', 'nguoiGiao', 'tienHang', 'thue', 'tongTien', 'canCaBiKg', 'canBiKg', 'canHangKg'] as const;
type FieldKey = (typeof FIELD_KEYS)[number];
const PRICE_FIELDS: readonly FieldKey[] = ['tienHang', 'thue', 'tongTien'];

const zOptText = z.string().trim().max(300).nullable().optional();
const ReviewInput = z
  .object({
    loai: z.enum(KINDS).optional(),
    nhaCungCapId: zUuid.nullable().optional(),
    donMuaId: zUuid.nullable().optional(),
    khoId: zUuid.nullable().optional(),
    truong: z.partialRecord(z.enum(FIELD_KEYS), z.string().trim().max(300).nullable()).optional(),
    dong: z
      .array(
        z
          .object({
            id: zUuid,
            vatTuId: zUuid.nullable().optional(),
            dongDonMuaId: zUuid.nullable().optional(),
            tenHang: zOptText,
            donVi: zOptText,
            soLuong: z.string().trim().max(40).nullable().optional(),
            donGia: z.string().trim().max(40).nullable().optional(),
            thanhTien: z.string().trim().max(40).nullable().optional(),
            heSoQuyDoi: z.string().trim().max(40).nullable().optional(),
            soLuongThucNhan: z.string().trim().max(40).nullable().optional(),
            // M22-9 (phiếu đề nghị vật tư): ngày cần, hạng mục, dòng BOQ, ghi chú của dòng.
            ngayCan: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày cần phải có dạng YYYY-MM-DD.').nullable().optional(),
            hangMucId: zUuid.nullable().optional(),
            dongBoqKey: zUuid.nullable().optional(),
            ghiChu: z.string().trim().max(500).nullable().optional(),
          })
          .strict(),
      )
      .max(500)
      .optional(),
  })
  .strict();
const CreateVoucherInput = z
  .object({
    khoId: zUuid.optional(),
    ngay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD.').optional(),
    /** Thủ kho xác nhận số lượng thực nhận của từng dòng (mặc định điền số trên phiếu). */
    thuKhoXacNhan: z.literal(true, { error: 'Thủ kho phải xác nhận số lượng thực nhận của từng dòng (thuKhoXacNhan: true).' }),
  })
  .strict();
const CreateInvoiceInput = z
  .object({
    so: z.string().trim().max(50).optional(),
    kyHieu: z.string().trim().max(50).optional(),
    ngay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD.').optional(),
  })
  .strict();
const CreateRequisitionInput = z
  .object({
    ngay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD.').optional(),
    ghiChu: z.string().trim().max(1000).nullable().optional(),
    giaiTrinh: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();
const SkipInput = z.object({ lyDo: z.string().trim().max(500).nullable().optional() }).strict();

interface StoredField {
  giaTri: string;
  doTinCay: number;
  khoi: number | null;
  daSua?: boolean;
}
type StoredFields = Partial<Record<FieldKey, StoredField>> & { cacMaSoThue?: string[] };
interface UploadedBlob {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

type ExtractionRow = NonNullable<Awaited<ReturnType<ScopedPrisma['documentExtraction']['findUnique']>>>;
type LineRow = NonNullable<Awaited<ReturnType<ScopedPrisma['documentExtractionLine']['findFirst']>>>;
type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];

/** Cấu hình `docPhieu` (bản lưu hỏng hoặc thiếu trường thì dùng mặc định). */
export async function docPhieuConfig(prisma: PrismaService): Promise<DocPhieuConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: DOC_PHIEU_SETTING_KEY } });
  return mergeDocPhieuConfig(row?.value);
}

/** Chức năng AI đang bật trong sổ đăng ký (mặc định bật; người giám sát tắt được — docs/55 mục 4.7). */
export async function aiFunctionEnabled(prisma: PrismaService, code: string): Promise<boolean> {
  if (!findAiFunction(code)) return false;
  const row = await prisma.aiFunctionRegistration.findUnique({ where: { code }, select: { enabled: true } });
  return row?.enabled ?? true;
}

const colorOf = (confidence: number, config: DocPhieuConfig): 'XANH' | 'VANG' | 'DO' => (confidence < config.nguongDo ? 'DO' : confidence < config.nguongVang ? 'VANG' : 'XANH');
const asScaled = (d: { toFixed(n: number): string } | null | undefined): bigint | null => (d ? parseQuantity(d.toFixed(4)) : null);
const day = (d: Date) => d.toISOString().slice(0, 10);

@Controller()
export class DocumentExtractionController {
  /** Tạo phiếu nhập nháp và hóa đơn đi qua ĐÚNG hàm của M9 (kiểm quyền, kho, đơn mua, trùng số): dùng lại, không viết lại. */
  private readonly stockVouchers: StockVouchersController;
  private readonly invoices: SupplierInvoicesController;
  private readonly requisitions: RequisitionsController;

  constructor(private readonly prisma: PrismaService) {
    this.stockVouchers = new StockVouchersController(prisma);
    this.invoices = new SupplierInvoicesController(prisma);
    this.requisitions = new RequisitionsController(prisma);
  }

  // ---------------------------------------------------------------- Cấu hình

  /** Cấu hình `docPhieu`: người nội bộ xem được; sửa cần AI_QUAN_TRI toàn công ty (mặc định quản trị). */
  @Get('cau-hinh/doc-phieu')
  async getConfig() {
    return { ...(await docPhieuConfig(this.prisma)), macDinh: DEFAULT_DOC_PHIEU_CONFIG };
  }

  @Put('cau-hinh/doc-phieu')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'AI_QUAN_TRI', null);
    const before = await docPhieuConfig(this.prisma);
    const value = parseInput(DocPhieuConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: DOC_PHIEU_SETTING_KEY }, create: { key: DOC_PHIEU_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: DOC_PHIEU_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  /** Nút "Đọc phiếu" hiện hay ẩn: cần dịch vụ OCR đã cấu hình và ít nhất một chức năng đọc phiếu đang bật trong sổ AI. */
  @Get('du-an/:projectId/doc-phieu/kha-dung')
  async available(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('loai') loai?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    // M22-9: `?loai=DE_NGHI_VAT_TU` — nút "Chụp phiếu đề nghị" chỉ xét chức năng DOC_DE_NGHI_VAT_TU.
    const requisition = loai === REQ_KIND;
    requireReadPermission(me, projectId, requisition ? REQ_KIND : null);
    const config = await docPhieuConfig(this.prisma);
    const enabled = await Promise.all((requisition ? [REQUISITION_FEATURE] : DOC_FEATURES).map((f) => aiFunctionEnabled(this.prisma, f)));
    const reasons: string[] = [];
    if (!config.dichVuOcr) reasons.push('Chưa cấu hình dịch vụ đọc chữ (OCR) nên chưa đọc phiếu được; chỉ đính kèm ảnh như hiện nay.');
    if (!enabled.some(Boolean)) reasons.push(requisition ? 'Chức năng đọc phiếu đề nghị vật tư đã bị người giám sát tắt trong sổ đăng ký AI.' : 'Chức năng đọc phiếu đã bị người giám sát tắt trong sổ đăng ký AI.');
    return { khaDung: reasons.length === 0, lyDo: reasons, soTrangToiDa: config.soTrangToiDa, kichThuocToiDaMB: config.kichThuocToiDaMB, ghiChu: [NOT_CHECKED_TAX] };
  }

  // ---------------------------------------------------------------- Gửi ảnh để đọc

  @Post('du-an/:projectId/doc-phieu')
  @UseInterceptors(FilesInterceptor('tep', 50, { limits: { fileSize: MAX_BYTES } }))
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @UploadedFiles() files: UploadedBlob[] | undefined, @Body() body: Record<string, string> | undefined) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    const hint = KINDS.includes(body?.loai as DocumentKind) ? (body!.loai as DocumentKind) : null;
    requireReadPermission(me, projectId, hint);
    const config = await docPhieuConfig(this.prisma);
    const reader = resolveDocumentReader(config);
    if (!reader) throw new ConflictException('Chưa cấu hình dịch vụ đọc chữ (OCR) nên chưa đọc phiếu được. Hãy đính kèm ảnh vào chứng từ như hiện nay, hoặc nhờ quản trị cấu hình `docPhieu`.');
    if (hint === REQ_KIND) {
      if (!(await aiFunctionEnabled(this.prisma, REQUISITION_FEATURE))) throw new ConflictException('Chức năng đọc phiếu đề nghị vật tư đã bị người giám sát tắt trong sổ đăng ký AI.');
    } else if (!(await Promise.all(DOC_FEATURES.map((f) => aiFunctionEnabled(this.prisma, f)))).some(Boolean)) {
      throw new ConflictException('Chức năng đọc phiếu đã bị người giám sát tắt trong sổ đăng ký AI.');
    }
    // TC-PL-016: dịch vụ đọc nằm ngoài hệ thống của 368 → dự án phải bật cho phép gửi dữ liệu ra ngoài. Chặn TRƯỚC khi gọi.
    const setting = await scoped.projectAiSetting.findUnique({ where: { projectId } });
    if (reader.external && !(setting?.allowExternal ?? false)) {
      throw new ForbiddenException('Dịch vụ đọc chữ nằm ngoài hệ thống của công ty, mà dự án này chưa bật cho phép gửi dữ liệu ra ngoài. Không gửi ảnh đi.');
    }
    const pages = files ?? [];
    if (!pages.length || pages.some((f) => !f?.buffer)) throw new BadRequestException('Chưa gửi ảnh hoặc PDF phiếu (trường "tep").');
    if (pages.length > config.soTrangToiDa) throw new BadRequestException(`Tối đa ${config.soTrangToiDa} trang cho một lần đọc.`);
    for (const f of pages) {
      if (f.size > config.kichThuocToiDaMB * 1024 * 1024) throw new BadRequestException(`Tệp "${Buffer.from(f.originalname, 'latin1').toString('utf8')}" lớn hơn ${config.kichThuocToiDaMB} MB.`);
      const ok = MIME_OK.includes(f.mimetype) || (reader.acceptsText === true && f.mimetype.startsWith('text/'));
      if (!ok) throw new BadRequestException('Chỉ nhận ảnh (JPEG, PNG, WebP) hoặc PDF.');
    }

    const created = await scoped.$transaction(async (tx) => {
      const row = await tx.documentExtraction.create({ data: { projectId, createdById: me.userId, providerCode: reader.code, external: reader.external, pageCount: pages.length, ...(hint ? { kind: hint } : {}) } });
      for (const f of pages) await this.storeFile(tx, projectId, 'DocumentExtraction', row.id, f, me.userId);
      await writeAudit(tx, { entityType: 'DocumentExtraction', entityId: row.id, action: 'GUI_DOC', projectId, userId: me.userId, after: { soTrang: pages.length, nhaCungCapDoc: reader.code, goiRaNgoai: reader.external } });
      return row;
    });

    try {
      const blocks: OcrBlock[] = [];
      let rawText = '';
      for (const [i, f] of pages.entries()) {
        const result = await reader.readImage({ fileName: Buffer.from(f.originalname, 'latin1').toString('utf8'), mimeType: f.mimetype, content: f.buffer, page: i + 1 });
        blocks.push(...result.blocks.map((b) => ({ ...b, page: i + 1 })));
        rawText += `${rawText ? '\n' : ''}${result.text}`;
      }
      await this.analyze(scoped, me, created.id, projectId, config, reader, hint, blocks, rawText);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'lỗi không rõ';
      await this.prisma.documentExtraction.update({ where: { id: created.id }, data: { status: 'LOI', errorMessage: `Không đọc được phiếu: ${message}` } });
    }
    return this.detailView(scoped, me, created.id);
  }

  @Get('du-an/:projectId/doc-phieu')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('trangThai') status?: string, @Query('loai') loai?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    const kind = KINDS.includes(loai as DocumentKind) ? (loai as DocumentKind) : null;
    requireReadPermission(me, projectId, kind);
    const rows = await scoped.documentExtraction.findMany({
      where: { projectId, ...(kind ? { kind } : {}), ...(STATUSES.includes(status as (typeof STATUSES)[number]) ? { status: status as (typeof STATUSES)[number] } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 500,
      include: { _count: { select: { lines: true } } },
    });
    const names = await this.partnerNames(rows.map((r) => r.supplierId));
    return rows.map((r) => ({
      id: r.id, loai: r.kind, trangThai: r.status, soTrang: r.pageCount, soDong: r._count.lines, nhaCungCapId: r.supplierId, nhaCungCap: r.supplierId ? names.get(r.supplierId) ?? null : null,
      soChungTu: ((r.fields as StoredFields | null)?.soChungTu?.giaTri) ?? null, soCanhBao: Array.isArray(r.warnings) ? r.warnings.length : 0, loi: r.errorMessage, taoLuc: r.createdAt, nguoiTaoId: r.createdById,
    }));
  }

  /**
   * M22-5b (docs/55 mục 4.6 "Vết", 6.5): tỷ lệ đọc đúng theo nhà cung cấp đọc (dịch vụ OCR) và theo nhà cung cấp hàng, cho thẻ
   * Quản trị → Trợ lý AI. Chỉ AI_QUAN_TRI toàn công ty. Cách đo ở document-accuracy.ts. Lọc theo ngày đọc (giờ Việt Nam), tùy chọn.
   */
  @Get('doc-phieu/quan-tri/ty-le-doc-dung')
  async accuracy(@CurrentUser() me: UserContext, @Query('tuNgay') tuNgay?: string, @Query('denNgay') denNgay?: string) {
    requirePermission(me, 'AI_QUAN_TRI', null);
    const zDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD.');
    const from = tuNgay ? parseInput(zDay, tuNgay) : null;
    const to = denNgay ? parseInput(zDay, denNgay) : null;
    if (from && to && from > to) throw new BadRequestException('Từ ngày phải trước hoặc bằng đến ngày.');
    const createdAt = {
      ...(from ? { gte: new Date(`${from}T00:00:00+07:00`) } : {}),
      ...(to ? { lt: new Date(new Date(`${to}T00:00:00+07:00`).getTime() + 86_400_000) } : {}),
    };
    const proposals = await this.prisma.aiProposal.findMany({
      where: { feature: { in: [...DOC_FEATURES] }, ...(from || to ? { createdAt } : {}) },
      select: { id: true, providerCode: true, external: true, output: true, reviewed: true },
    });
    const extractions = proposals.length
      ? await this.prisma.documentExtraction.findMany({ where: { proposalId: { in: proposals.map((p) => p.id) } }, select: { proposalId: true, supplierId: true, status: true } })
      : [];
    const byProposal = new Map(extractions.map((e) => [e.proposalId, e]));
    const rows: AccuracyInput[] = proposals.map((p) => {
      const e = byProposal.get(p.id);
      return { providerCode: p.providerCode, external: p.external, supplierId: e?.supplierId ?? null, status: e?.status ?? null, output: p.output, reviewed: p.reviewed };
    });
    const names = await this.partnerNames(rows.map((r) => r.supplierId));
    const theoNhaCungCapDoc = accuracyBy(rows, (r) => `${r.providerCode}|${r.external ? 1 : 0}`).map((g) => {
      const [ma, ext] = String(g.ma).split('|');
      return { ...g, ma: ma ?? '', goiRaNgoai: ext === '1' };
    });
    const theoNhaCungCapHang = accuracyBy(rows, (r) => r.supplierId).map((g) => ({ ...g, ten: g.ma ? names.get(g.ma) ?? null : null }));
    return {
      tuNgay: from,
      denNgay: to,
      theoNhaCungCapDoc,
      theoNhaCungCapHang,
      cachTinh:
        'Chỉ tính lần đọc đã được người kiểm tạo phiếu nhập nháp hoặc hóa đơn. Ô kiểm là mỗi trường đầu phiếu, ghép nhà cung cấp, ghép đơn mua và mỗi ô của dòng hàng mà AI đọc ra hoặc người kiểm điền; ô người kiểm phải sửa tính là sai. Tỷ lệ đúng = ô không phải sửa / ô kiểm.',
    };
  }

  @Get('doc-phieu/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await this.extractionOr404(scoped, id);
    requireReadPermission(me, row.projectId, row.kind);
    return this.detailView(scoped, me, id);
  }

  // ---------------------------------------------------------------- Người kiểm sửa

  @Put('doc-phieu/:id')
  async review(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await this.extractionOr404(scoped, id);
    requireReadPermission(me, row.projectId, row.kind);
    if (row.status !== 'CHO_KIEM') throw new ConflictException('Chỉ sửa được lần đọc đang chờ kiểm.');
    const input = parseInput(ReviewInput, body);
    const canPrice = can(me, 'KHO_XEM_GIA', row.projectId);
    const priceEdited = Object.keys(input.truong ?? {}).some((k) => PRICE_FIELDS.includes(k as FieldKey)) || (input.dong ?? []).some((d) => d.donGia !== undefined || d.thanhTien !== undefined);
    if (priceEdited && !canPrice) throw new ForbiddenException('Bạn không có quyền xem và sửa giá (cần quyền KHO_XEM_GIA).');
    const config = await docPhieuConfig(this.prisma);
    const ctx = await this.loadContext(scoped, row.projectId, config);
    const problems: string[] = [];

    const fields: StoredFields = { ...((row.fields as StoredFields | null) ?? {}) };
    for (const [key, value] of Object.entries(input.truong ?? {}) as [FieldKey, string | null][]) {
      if (value === null || value === '') {
        delete fields[key];
        continue;
      }
      const normalized = this.normalizeField(key, value);
      if (normalized === null) {
        problems.push(`Trường ${key}: giá trị "${value}" không hợp lệ.`);
        continue;
      }
      fields[key] = { giaTri: normalized, doTinCay: 10_000, khoi: fields[key]?.khoi ?? null, daSua: true };
    }

    let supplierId = input.nhaCungCapId === undefined ? row.supplierId : input.nhaCungCapId;
    if (supplierId && !ctx.suppliers.some((s) => s.id === supplierId)) problems.push('Không tìm thấy nhà cung cấp.');
    let orderId = input.donMuaId === undefined ? row.purchaseOrderId : input.donMuaId;
    const orderChanged = orderId !== row.purchaseOrderId;
    if (orderId && !ctx.orders.some((o) => o.id === orderId)) {
      const order = await scoped.purchaseOrder.findFirst({ where: { id: orderId, projectId: row.projectId }, select: { status: true } });
      problems.push(order ? 'Đơn mua phải là đơn đã duyệt, chưa đóng.' : 'Không tìm thấy đơn mua trong dự án.');
    }
    const order = orderId ? ctx.orders.find((o) => o.id === orderId) ?? null : null;
    if (!order) orderId = null;
    if (input.khoId) {
      const wh = await scoped.warehouse.findFirst({ where: { id: input.khoId, projectId: row.projectId, active: true }, select: { id: true } });
      if (!wh) problems.push('Không tìm thấy kho đang dùng của dự án.');
    }

    const currentLines = await scoped.documentExtractionLine.findMany({ where: { extractionId: id }, orderBy: { sortOrder: 'asc' } });
    const updates = new Map<string, Prisma.DocumentExtractionLineUncheckedUpdateInput>();
    const newAliases: { materialId: string; alias: string; normalized: string; partnerId: string | null }[] = [];
    const edits = new Map((input.dong ?? []).map((d) => [d.id, d]));
    for (const e of edits.values()) if (!currentLines.some((l) => l.id === e.id)) problems.push(`Không tìm thấy dòng ${e.id} của lần đọc.`);
    const isRequisition = (input.loai ?? row.kind) === REQ_KIND;
    const reqDate = fields.ngay ? new Date(`${fields.ngay.giaTri}T00:00:00.000Z`) : today();
    const wbsIds = [...new Set([...edits.values()].map((e) => e.hangMucId).filter((v): v is string => Boolean(v)))];
    const wbsOk = new Set(wbsIds.length ? (await scoped.wbsNode.findMany({ where: { projectId: row.projectId, id: { in: wbsIds } }, select: { id: true } })).map((n) => n.id) : []);
    const boqKeys = [...new Set([...edits.values()].map((e) => e.dongBoqKey).filter((v): v is string => Boolean(v)))];
    const boqOk = new Set(boqKeys.length ? (await scoped.boqLine.findMany({ where: { projectId: row.projectId, lineKey: { in: boqKeys } }, select: { lineKey: true }, distinct: ['lineKey'] })).map((b) => b.lineKey) : []);
    const taken = new Set<string>();
    for (const l of currentLines) {
      const e = edits.get(l.id);
      const data: Prisma.DocumentExtractionLineUncheckedUpdateInput = {};
      const conf = { ...(l.confidence as Record<string, number | null>) };
      const at = `Dòng ${l.sortOrder + 1}`;
      if (e?.tenHang) data.name = e.tenHang;
      if (e?.donVi !== undefined) data.unit = e.donVi || null;
      if (e?.soLuong !== undefined) {
        const q = e.soLuong ? parseVnQuantity(e.soLuong) : null;
        if (e.soLuong && !q) problems.push(`${at}: số lượng "${e.soLuong}" không hợp lệ.`);
        data.quantity = q ? q.value : null;
        conf.soLuong = 10_000;
      }
      if (e?.donGia !== undefined) {
        const v = e.donGia ? parseVnMoney(e.donGia) : null;
        if (e.donGia && v === null) problems.push(`${at}: đơn giá "${e.donGia}" không hợp lệ.`);
        data.unitPrice = v === null ? null : BigInt(v);
        conf.donGia = 10_000;
      }
      if (e?.thanhTien !== undefined) {
        const v = e.thanhTien ? parseVnMoney(e.thanhTien) : null;
        if (e.thanhTien && v === null) problems.push(`${at}: thành tiền "${e.thanhTien}" không hợp lệ.`);
        data.amount = v === null ? null : BigInt(v);
        conf.thanhTien = 10_000;
      }
      if (e?.soLuongThucNhan !== undefined) {
        const q = e.soLuongThucNhan ? parseVnQuantity(e.soLuongThucNhan) : null;
        if (e.soLuongThucNhan && !q) problems.push(`${at}: số lượng thực nhận "${e.soLuongThucNhan}" không hợp lệ.`);
        data.receivedQuantity = q ? q.value : null;
      }
      // M22-9: ngày cần, hạng mục, dòng BOQ, ghi chú (phiếu đề nghị vật tư); người kiểm điền/chọn lại thì ô không còn đỏ.
      if (e?.ngayCan !== undefined) {
        if (e.ngayCan && !parseVnDate(e.ngayCan.split('-').reverse().join('/'))) problems.push(`${at}: ngày cần "${e.ngayCan}" không hợp lệ.`);
        data.neededDate = e.ngayCan ? new Date(`${e.ngayCan}T00:00:00.000Z`) : null;
        conf.ngayCan = 10_000;
      }
      if (e?.hangMucId !== undefined) {
        if (e.hangMucId && !wbsOk.has(e.hangMucId)) problems.push(`${at}: không tìm thấy hạng mục trong dự án.`);
        data.wbsNodeId = e.hangMucId;
        conf.hangMuc = 10_000;
      }
      if (e?.dongBoqKey !== undefined) {
        if (e.dongBoqKey && !boqOk.has(e.dongBoqKey)) problems.push(`${at}: không tìm thấy dòng BOQ trong dự án.`);
        data.boqLineKey = e.dongBoqKey;
      }
      if (e?.ghiChu !== undefined) {
        data.note = e.ghiChu || null;
        conf.ghiChu = 10_000;
      }
      if (isRequisition && e?.vatTuId) conf.ten = 10_000;
      if (isRequisition && e?.tenHang) conf.ten = 10_000;
      if (isRequisition && e?.donVi !== undefined) conf.donVi = 10_000;
      let materialId = l.materialId;
      if (e && e.vatTuId !== undefined) {
        if (e.vatTuId === null) {
          materialId = null;
          data.materialId = null;
          data.matchMethod = null;
          data.conversionFactor = null;
        } else {
          const material = ctx.materials.find((m) => m.id === e.vatTuId);
          if (!material) problems.push(`${at}: không tìm thấy vật tư đang dùng.`);
          else if (material.id !== l.materialId) {
            // Người kiểm chọn vật tư khác với đề xuất → nhớ bí danh để lần sau ghép đúng (chỉ khi người kiểm sửa).
            materialId = material.id;
            data.materialId = material.id;
            data.matchMethod = 'NGUOI_CHON';
            const alias = (e.tenHang ?? l.name).trim();
            const normalized = normalizeName(alias);
            if (normalized && !newAliases.some((a) => a.materialId === material.id && a.normalized === normalized)) newAliases.push({ materialId: material.id, alias, normalized, partnerId: supplierId });
            const conversion = conversionFor((e.donVi !== undefined ? e.donVi : l.unit) ?? null, material, config);
            data.conversionFactor = conversion.factor;
          }
        }
      }
      if (e?.heSoQuyDoi !== undefined) {
        const f = e.heSoQuyDoi ? parseVnQuantity(e.heSoQuyDoi) : null;
        if (e.heSoQuyDoi && (!f || parseQuantity(f.value) === 0n)) problems.push(`${at}: hệ số quy đổi "${e.heSoQuyDoi}" không hợp lệ.`);
        data.conversionFactor = f ? f.value : null;
      }
      // Dòng đơn mua: người chọn thì theo người chọn; đổi đơn mua hoặc đổi vật tư thì tự chọn lại.
      if (e?.dongDonMuaId !== undefined) {
        const ol = e.dongDonMuaId ? order?.lines.find((x) => x.id === e.dongDonMuaId) : null;
        if (e.dongDonMuaId && !ol) problems.push(`${at}: dòng đơn mua phải thuộc đơn mua đang chọn.`);
        else if (ol && materialId && ol.materialId !== materialId) problems.push(`${at}: dòng đơn mua khác vật tư đã chọn.`);
        data.purchaseOrderLineId = ol?.id ?? null;
        if (ol) taken.add(ol.id);
      } else if (orderChanged || (e && e.vatTuId !== undefined)) {
        const ol = order && materialId ? pickOrderLine(order, materialId, taken) : null;
        data.purchaseOrderLineId = ol?.id ?? null;
        if (ol) taken.add(ol.id);
      } else if (l.purchaseOrderLineId) taken.add(l.purchaseOrderLineId);
      // M22-9: đổi vật tư hoặc hạng mục mà người kiểm không tự chọn dòng BOQ → gợi ý lại dòng BOQ duy nhất có định mức.
      if (isRequisition && e && e.dongBoqKey === undefined && (e.vatTuId !== undefined || e.hangMucId !== undefined)) {
        const wbsId = e.hangMucId !== undefined ? e.hangMucId : l.wbsNodeId;
        data.boqLineKey = materialId && wbsId ? await this.singleNormLine(scoped, row.projectId, wbsId, materialId, reqDate) : null;
      }
      if (Object.keys(data).length) updates.set(l.id, { ...data, confidence: conf as Prisma.InputJsonValue });
    }
    if (problems.length) throw new BadRequestException({ message: 'Dữ liệu kiểm chưa hợp lệ.', chiTiet: problems });

    await scoped.$transaction(async (tx) => {
      for (const [lineId, data] of updates) await tx.documentExtractionLine.update({ where: { id: lineId }, data });
      for (const a of newAliases) {
        const exists = await tx.materialAlias.findFirst({ where: { materialId: a.materialId, normalized: a.normalized, partnerId: a.partnerId }, select: { id: true } });
        if (!exists) await tx.materialAlias.create({ data: { ...a, createdById: me.userId } });
      }
      await tx.documentExtraction.update({
        where: { id },
        data: { fields: fields as Prisma.InputJsonValue, supplierId, purchaseOrderId: orderId, ...(input.khoId !== undefined ? { warehouseId: input.khoId } : {}), ...(input.loai ? { kind: input.loai } : {}) },
      });
      await writeAudit(tx, { entityType: 'DocumentExtraction', entityId: id, action: 'KIEM_SUA', projectId: row.projectId, userId: me.userId, after: { truongDaSua: Object.keys(input.truong ?? {}), soDongSua: updates.size, nhaCungCapId: supplierId, donMuaId: orderId } });
    });
    await this.refreshWarnings(scoped, id, config);
    return this.detailView(scoped, me, id);
  }

  // ---------------------------------------------------------------- Tạo phiếu nhập nháp / hóa đơn

  @Post('doc-phieu/:id/tao-phieu-nhap')
  async createVoucher(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await this.extractionOr404(scoped, id);
    requirePermission(me, 'DOC_PHIEU', row.projectId);
    const input = parseInput(CreateVoucherInput, body);
    if (row.status !== 'CHO_KIEM') throw new ConflictException('Chỉ tạo phiếu từ lần đọc đang chờ kiểm.');
    const config = await docPhieuConfig(this.prisma);
    const ctx = await this.loadContext(scoped, row.projectId, config);
    const lines = await scoped.documentExtractionLine.findMany({ where: { extractionId: id }, orderBy: { sortOrder: 'asc' } });
    const fields = (row.fields as StoredFields | null) ?? {};
    const problems: string[] = [];
    if (!row.supplierId) problems.push('Chưa chọn nhà cung cấp.');
    if (!lines.length) problems.push('Lần đọc chưa có dòng hàng nào.');
    const converted = lines.map((l, i) => {
      const at = `Dòng ${i + 1}`;
      const material = ctx.materials.find((m) => m.id === l.materialId);
      const qty = asScaled(l.quantity);
      const received = asScaled(l.receivedQuantity) ?? qty;
      const factor = asScaled(l.conversionFactor);
      if (!material) problems.push(`${at}: chưa chọn vật tư.`);
      if (!qty || !received || received <= 0n) problems.push(`${at}: chưa có số lượng.`);
      if (material && factor === null) problems.push(`${at}: đơn vị trên phiếu (${l.unit ?? '?'}) khác đơn vị chính của vật tư (${material.unit}) — hãy chọn hệ số quy đổi.`);
      if (row.purchaseOrderId && !l.purchaseOrderLineId) problems.push(`${at}: chưa chọn dòng đơn mua (phiếu nhập theo đơn mua).`);
      return { line: l, material, qty, received, factor };
    });
    const warehouseId = input.khoId ?? row.warehouseId ?? (await this.onlyWarehouse(scoped, row.projectId, problems));
    if (problems.length) throw new BadRequestException({ message: 'Chưa đủ thông tin để tạo phiếu nhập.', chiTiet: problems });

    const date = input.ngay ?? fields.ngay?.giaTri ?? day(today());
    const payload = {
      loai: 'PHIEU_NHAP',
      ngay: date,
      nhaCungCapId: row.supplierId,
      ...(row.purchaseOrderId ? { donMuaId: row.purchaseOrderId } : {}),
      soChungTu: fields.soChungTu?.giaTri ?? null,
      ghiChu: `Tạo từ lần đọc phiếu ${row.id} (AI đề xuất, người kiểm đã xác nhận).`,
      dong: converted.map((c) => ({
        vatTuId: c.material!.id,
        soLuong: formatQuantity(mulQuantity(c.received!, c.factor!)),
        soLuongChungTu: formatQuantity(mulQuantity(c.qty!, c.factor!)),
        ...(c.line.purchaseOrderLineId ? { dongDonMuaId: c.line.purchaseOrderLineId } : {}),
        ghiChu: c.line.name.slice(0, 300),
      })),
    };
    // Tạo đúng theo luồng M9-1 (kiểm quyền KHO_NHAP_XUAT, kho, đơn mua, vật tư): phiếu ở trạng thái NHÁP, không ghi sổ.
    const voucher = (await this.stockVouchers.create(me, warehouseId!, payload)) as { id: string };
    await this.finishDraft(scoped, me, row, { voucherId: voucher.id, warehouseId: warehouseId!, entityType: 'StockVoucher', entityId: voucher.id, loaiNhap: 'PHIEU_NHAP', lines });
    return { lanDoc: await this.detailView(scoped, me, id), phieuNhapId: voucher.id };
  }

  @Post('doc-phieu/:id/tao-hoa-don')
  async createInvoice(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await this.extractionOr404(scoped, id);
    requirePermission(me, 'DOC_PHIEU', row.projectId);
    const input = parseInput(CreateInvoiceInput, body);
    if (row.status !== 'CHO_KIEM') throw new ConflictException('Chỉ tạo hóa đơn từ lần đọc đang chờ kiểm.');
    const config = await docPhieuConfig(this.prisma);
    const ctx = await this.loadContext(scoped, row.projectId, config);
    const lines = await scoped.documentExtractionLine.findMany({ where: { extractionId: id }, orderBy: { sortOrder: 'asc' } });
    const fields = (row.fields as StoredFields | null) ?? {};
    const problems: string[] = [];
    const number = input.so ?? fields.soChungTu?.giaTri;
    const series = input.kyHieu ?? fields.kyHieu?.giaTri;
    const date = input.ngay ?? fields.ngay?.giaTri;
    if (!row.purchaseOrderId) problems.push('Chưa chọn đơn mua (hóa đơn nhập theo một đơn mua đã duyệt).');
    if (!number) problems.push('Chưa có số hóa đơn.');
    if (!series) problems.push('Chưa có ký hiệu hóa đơn.');
    if (!date) problems.push('Chưa có ngày hóa đơn.');
    if (!lines.length) problems.push('Lần đọc chưa có dòng hàng nào.');
    const dong = lines.map((l, i) => {
      const at = `Dòng ${i + 1}`;
      const material = ctx.materials.find((m) => m.id === l.materialId);
      const qty = asScaled(l.quantity);
      const factor = asScaled(l.conversionFactor);
      if (!material) problems.push(`${at}: chưa chọn vật tư.`);
      if (!l.purchaseOrderLineId) problems.push(`${at}: chưa chọn dòng đơn mua.`);
      if (!qty || qty <= 0n) problems.push(`${at}: chưa có số lượng.`);
      if (material && factor === null) problems.push(`${at}: đơn vị trên phiếu khác đơn vị chính của vật tư — hãy chọn hệ số quy đổi.`);
      if (l.unitPrice === null) problems.push(`${at}: chưa có đơn giá.`);
      if (!material || !qty || factor === null || l.unitPrice === null || !l.purchaseOrderLineId) return null;
      const mainQty = mulQuantity(qty, factor);
      // Đơn giá trên một đơn vị chính = đơn giá trên phiếu ÷ hệ số quy đổi, làm tròn nửa lên đến đồng.
      const unitPrice = factor === QUANTITY_SCALE ? l.unitPrice : roundMoney(l.unitPrice * QUANTITY_SCALE, factor);
      return { dongDonMuaId: l.purchaseOrderLineId, soLuong: formatQuantity(mainQty), donGia: unitPrice.toString() };
    });
    if (problems.length) throw new BadRequestException({ message: 'Chưa đủ thông tin để tạo hóa đơn.', chiTiet: problems });
    const tienHang = fields.tienHang ? BigInt(fields.tienHang.giaTri) : null;
    const thue = fields.thue ? BigInt(fields.thue.giaTri) : null;
    let rateBp: number | null = null;
    if (tienHang && tienHang > 0n && thue !== null) {
      const rate = Number(roundMoney(thue * 10_000n, tienHang));
      const nearest = Math.round(rate / 100) * 100;
      if (Math.abs(rate - nearest) <= 50) rateBp = nearest;
    }
    const payload = { donMuaId: row.purchaseOrderId, so: number, kyHieu: series, ngay: date, ...(rateBp !== null ? { thueSuatPhanVan: rateBp } : {}), ...(thue !== null ? { tienThue: thue.toString() } : {}), ghiChu: `Tạo từ lần đọc phiếu ${row.id} (AI đề xuất, người kiểm đã xác nhận).`, dong };
    const invoice = (await this.invoices.create(me, row.projectId, payload)) as { id: string };
    await this.finishDraft(scoped, me, row, { invoiceId: invoice.id, entityType: 'SupplierInvoice', entityId: invoice.id, loaiNhap: 'HOA_DON', lines });
    return { lanDoc: await this.detailView(scoped, me, id), hoaDonId: invoice.id };
  }

  /**
   * M22-9 (docs/58 mục H): tạo ĐỀ XUẤT VẬT TƯ NHÁP từ lần đọc phiếu đề nghị — qua đúng hàm lập đề xuất của M9-3 (quyền VAT_TU_DE_XUAT,
   * kiểm vật tư, hạng mục, dòng BOQ, ngày cần). Người lập là người kiểm. KHÔNG gửi, KHÔNG duyệt. Ô đọc kém (đỏ) chưa được chọn lại thì
   * không tạo. Số lượng quy về đơn vị chính của vật tư (hệ số quy đổi).
   */
  @Post('doc-phieu/:id/tao-de-xuat')
  async createRequisition(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await this.extractionOr404(scoped, id);
    requireReadPermission(me, row.projectId, row.kind);
    const input = parseInput(CreateRequisitionInput, body ?? {});
    if (row.kind !== REQ_KIND) throw new ConflictException('Chỉ tạo đề xuất vật tư từ lần đọc phiếu đề nghị vật tư.');
    if (row.status !== 'CHO_KIEM') throw new ConflictException('Chỉ tạo đề xuất từ lần đọc đang chờ kiểm.');
    const config = await docPhieuConfig(this.prisma);
    const ctx = await this.loadContext(scoped, row.projectId, config);
    const lines = await scoped.documentExtractionLine.findMany({ where: { extractionId: id }, orderBy: { sortOrder: 'asc' } });
    const fields = (row.fields as StoredFields | null) ?? {};
    const problems: string[] = [];
    if (!lines.length) problems.push('Lần đọc chưa có dòng vật tư nào.');
    const red = (conf: Record<string, number | null>, key: string) => typeof conf[key] === 'number' && conf[key]! > 0 && conf[key]! < config.nguongDo;
    const dong = lines.map((l, i) => {
      const at = `Dòng ${i + 1}`;
      const conf = l.confidence as Record<string, number | null>;
      const material = ctx.materials.find((m) => m.id === l.materialId);
      const qty = asScaled(l.quantity);
      const factor = asScaled(l.conversionFactor);
      if (!material) problems.push(`${at}: chưa chọn vật tư.`);
      else if (red(conf, 'ten')) problems.push(`${at}: tên vật tư đọc kém (ô đỏ) — hãy chọn lại vật tư.`);
      if (!qty || qty <= 0n) problems.push(`${at}: chưa có số lượng.`);
      else if (red(conf, 'soLuong')) problems.push(`${at}: số lượng đọc kém (ô đỏ) — hãy kiểm và nhập lại số lượng.`);
      if (red(conf, 'ngayCan')) problems.push(`${at}: ngày cần đọc kém (ô đỏ) — hãy nhập lại.`);
      if (red(conf, 'hangMuc')) problems.push(`${at}: hạng mục đọc kém (ô đỏ) — hãy chọn lại hạng mục.`);
      if (material && factor === null) problems.push(`${at}: đơn vị trên phiếu (${l.unit ?? '?'}) khác đơn vị chính của vật tư (${material.unit}) — hãy chọn hệ số quy đổi.`);
      if (!material || !qty || qty <= 0n || factor === null) return null;
      return {
        vatTuId: material.id,
        soLuong: formatQuantity(mulQuantity(qty, factor)),
        ngayCan: l.neededDate ? day(l.neededDate) : null,
        hangMucId: l.wbsNodeId,
        dongBoqKey: l.boqLineKey,
        ghiChu: [l.locationText, l.note].filter(Boolean).join(' — ').slice(0, 500) || null,
      };
    });
    if (problems.length) throw new BadRequestException({ message: 'Chưa đủ thông tin để tạo đề xuất vật tư.', chiTiet: problems });
    const payload = {
      ngay: input.ngay ?? fields.ngay?.giaTri ?? day(today()),
      ghiChu: [input.ghiChu, `Tạo từ lần đọc phiếu đề nghị ${row.id}${fields.soChungTu ? ` (số ${fields.soChungTu.giaTri})` : ''} — AI đề xuất, người kiểm đã xác nhận.`].filter(Boolean).join(' ').slice(0, 1000),
      ...(input.giaiTrinh ? { giaiTrinh: input.giaiTrinh } : {}),
      dong,
    };
    // Lập theo đúng luồng M9-3: đề xuất ở trạng thái NHAP, chưa gửi, chưa duyệt.
    const requisition = (await this.requisitions.create(me, row.projectId, payload)) as { id: string };
    await this.finishDraft(scoped, me, row, { requisitionId: requisition.id, entityType: 'MaterialRequisition', entityId: requisition.id, loaiNhap: 'DE_NGHI_VAT_TU', lines });
    return { lanDoc: await this.detailView(scoped, me, id), deXuatId: requisition.id };
  }

  @Post('doc-phieu/:id/bo-qua')
  async skip(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await this.extractionOr404(scoped, id);
    requireReadPermission(me, row.projectId, row.kind);
    const input = parseInput(SkipInput, body ?? {});
    if (row.status !== 'CHO_KIEM' && row.status !== 'LOI') throw new ConflictException('Chỉ bỏ qua được lần đọc đang chờ kiểm hoặc bị lỗi.');
    await scoped.$transaction(async (tx) => {
      await tx.documentExtraction.update({ where: { id }, data: { status: 'BO_QUA' } });
      await writeAudit(tx, { entityType: 'DocumentExtraction', entityId: id, action: 'BO_QUA', projectId: row.projectId, userId: me.userId, after: { lyDo: input.lyDo ?? null } });
    });
    return this.detailView(scoped, me, id);
  }

  // ---------------------------------------------------------------- Bên trong

  private async ensureProject(scoped: ScopedPrisma, projectId: string): Promise<void> {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async extractionOr404(scoped: ScopedPrisma, id: string): Promise<ExtractionRow> {
    const row = zUuid.safeParse(id).success ? await scoped.documentExtraction.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy lần đọc phiếu.');
    return row;
  }

  private async partnerNames(ids: readonly (string | null)[]): Promise<Map<string, string>> {
    const list = [...new Set(ids.filter((v): v is string => Boolean(v)))];
    const rows = list.length ? await this.prisma.partner.findMany({ where: { id: { in: list } }, select: { id: true, name: true } }) : [];
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  private async onlyWarehouse(scoped: ScopedPrisma, projectId: string, problems: string[]): Promise<string | null> {
    const list = await scoped.warehouse.findMany({ where: { projectId, active: true }, select: { id: true } });
    if (list.length === 1) return list[0]!.id;
    problems.push(list.length ? 'Dự án có nhiều kho: hãy chọn kho nhận hàng (khoId).' : 'Dự án chưa có kho đang dùng: hãy lập kho trước.');
    return null;
  }

  /** Lưu tệp vào kho tệp và ghi bản ghi Attachment (cùng cách của đường tải tệp chung: mã băm SHA-256, không sửa, không thay). */
  private async storeFile(tx: Tx, projectId: string, entityType: string, entityId: string, file: UploadedBlob, userId: string) {
    const hash = sha256(file.buffer);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(uploadDir(), storageKey), file.buffer);
    return tx.attachment.create({
      data: { projectId, entityType, entityId, fileName: Buffer.from(file.originalname, 'latin1').toString('utf8'), mimeType: file.mimetype, size: file.size, sha256: hash, storageKey, uploadedById: userId },
    });
  }

  private normalizeField(key: FieldKey, value: string): string | null {
    switch (key) {
      case 'ngay':
        return /^\d{4}-\d{2}-\d{2}$/.test(value) ? (parseVnDate(value.split('-').reverse().join('/')) ? value : null) : parseVnDate(value);
      case 'tienHang':
      case 'thue':
      case 'tongTien':
        return parseVnMoney(value);
      case 'canCaBiKg':
      case 'canBiKg':
      case 'canHangKg':
        return parseVnQuantity(value)?.value ?? null;
      case 'maSoThue': {
        const digits = value.replace(/\D/g, '');
        return digits.length >= 8 && digits.length <= 15 ? digits : null;
      }
      default:
        return value;
    }
  }

  /** Danh mục dùng để ghép: nhà cung cấp, vật tư đang dùng, bí danh, đơn mua đã duyệt của dự án kèm số còn nhận được. */
  private async loadContext(scoped: ScopedPrisma, projectId: string, _config: DocPhieuConfig) {
    const suppliers: PartnerLite[] = (await this.prisma.partner.findMany({ where: { roles: { has: 'NHA_CUNG_CAP' }, mergedIntoId: null }, select: { id: true, name: true, taxCode: true } }));
    const materials: MaterialLite[] = (await this.prisma.material.findMany({ where: { active: true } })).map((m) => ({ id: m.id, code: m.code, name: m.name, unit: m.unit, altUnit: m.altUnit, altFactor: m.altFactor ? m.altFactor.toFixed(4) : null }));
    const aliases: AliasLite[] = await this.prisma.materialAlias.findMany({ select: { materialId: true, normalized: true, partnerId: true } });
    const poRows = await scoped.purchaseOrder.findMany({ where: { projectId, status: 'DA_DUYET' }, include: { lines: { orderBy: { sortOrder: 'asc' } } }, orderBy: { date: 'desc' }, take: 300 });
    const received = await receivedByOrderLine(scoped, poRows.flatMap((o) => o.lines.map((l) => l.id)));
    const orders: OrderLite[] = poRows.map((o) => ({
      id: o.id,
      number: o.number,
      supplierId: o.supplierId,
      lines: o.lines.map((l) => {
        const quantity = asScaled(l.quantity) ?? 0n;
        const got = received.get(l.id) ?? 0n;
        return { id: l.id, materialId: l.materialId, sortOrder: l.sortOrder, quantity, received: got, remaining: quantity > got ? quantity - got : 0n, unitCost: l.unitCost, directDelivery: l.directDelivery };
      }),
    }));
    return { suppliers, materials, aliases, orders };
  }

  /** Phân tích văn bản đọc được: trích trường, ghép, dựng cảnh báo, lưu dòng, ghi vết AiProposal; chuyển sang CHO_KIEM. */
  private async analyze(scoped: ScopedPrisma, me: UserContext, id: string, projectId: string, config: DocPhieuConfig, reader: DocumentReader, hint: DocumentKind | null, blocks: OcrBlock[], rawText: string) {
    const extracted: ExtractionResult = extractDocument(blocks, config);
    const kind = hint && hint !== 'CHUA_RO' ? hint : extracted.loai;
    if (kind === REQ_KIND) return this.analyzeRequisition(scoped, me, id, projectId, config, reader, blocks, rawText);
    const feature = DOC_FEATURE_OF[kind];
    if (!(await aiFunctionEnabled(this.prisma, feature))) {
      throw new Error(`Chức năng "${findAiFunction(feature)?.ten ?? feature}" đã bị người giám sát tắt trong sổ đăng ký AI.`);
    }
    const ctx = await this.loadContext(scoped, projectId, config);
    const supplier = matchSupplier(extracted.truong.cacMaSoThue, extracted.truong.nhaCungCap?.giaTri ?? null, ctx.suppliers, config);
    const { order } = pickOrder(ctx.orders, supplier?.id ?? null, rawText);
    const taken = new Set<string>();
    const lineData = extracted.dong.map((l, i) => {
      const material = matchMaterial(l.tenHang, ctx.materials, ctx.aliases, supplier?.id ?? null, config);
      const materialRow = material ? ctx.materials.find((m) => m.id === material.materialId)! : null;
      const conversion = materialRow ? conversionFor(l.donVi, materialRow, config) : { factor: null, canNguoiChon: false };
      const orderLine = order && material ? pickOrderLine(order, material.materialId, taken) : null;
      if (orderLine) taken.add(orderLine.id);
      return {
        projectId, extractionId: id, sortOrder: i, name: l.tenHang, unit: l.donVi, quantity: l.soLuong, unitPrice: l.donGia === null ? null : BigInt(l.donGia), amount: l.thanhTien === null ? null : BigInt(l.thanhTien),
        confidence: { ten: l.doTinCay.ten, donVi: l.doTinCay.donVi, soLuong: l.doTinCay.soLuong, donGia: l.doTinCay.donGia, thanhTien: l.doTinCay.thanhTien, khoi: l.khoi } as Prisma.InputJsonValue,
        materialId: material?.materialId ?? null, matchMethod: material?.cach ?? null, purchaseOrderLineId: orderLine?.id ?? null, conversionFactor: conversion.factor, receivedQuantity: l.soLuong,
      };
    });

    const fields: StoredFields = { cacMaSoThue: extracted.truong.cacMaSoThue };
    for (const key of FIELD_KEYS) {
      const f = extracted.truong[key];
      if (f) fields[key] = { giaTri: f.giaTri, doTinCay: f.doTinCay, khoi: f.khoi };
    }
    const proposal = await scoped.aiProposal.create({
      data: {
        projectId, feature, providerCode: reader.code, external: reader.external, requestedById: me.userId, inputText: rawText.slice(0, 20_000),
        output: { loai: kind, truong: fields, dong: lineData.map((d, i) => ({ thuTu: i + 1, tenHang: d.name, donVi: d.unit, soLuong: d.quantity, donGia: d.unitPrice?.toString() ?? null, thanhTien: d.amount?.toString() ?? null, vatTuId: d.materialId, cachGhep: d.matchMethod, dongDonMuaId: d.purchaseOrderLineId, heSoQuyDoi: d.conversionFactor })), ghep: { nhaCungCapId: supplier?.id ?? null, cachGhepNhaCungCap: supplier?.cach ?? null, donMuaId: order?.id ?? null }, dongKhongDoc: extracted.dongKhongDoc } as unknown as Prisma.InputJsonValue,
      },
    });
    await scoped.$transaction(async (tx) => {
      await tx.documentExtractionLine.createMany({ data: lineData });
      await tx.documentExtraction.update({
        where: { id },
        data: { kind, status: 'CHO_KIEM', rawText, fields: fields as Prisma.InputJsonValue, blocks: blocks as unknown as Prisma.InputJsonValue, supplierId: supplier?.id ?? null, purchaseOrderId: order?.id ?? null, proposalId: proposal.id },
      });
      await writeAudit(tx, { entityType: 'DocumentExtraction', entityId: id, action: 'AI_DOC', projectId, userId: me.userId, after: { chucNang: feature, nhaCungCapDoc: reader.code, goiRaNgoai: reader.external, loai: kind, soDong: lineData.length } });
    });
    await this.refreshWarnings(scoped, id, config);
  }

  /** Tính lại cảnh báo từ dữ liệu hiện tại (sau khi đọc và sau mỗi lần người kiểm sửa). */
  private async refreshWarnings(scoped: ScopedPrisma, id: string, config: DocPhieuConfig): Promise<void> {
    const row = (await scoped.documentExtraction.findUnique({ where: { id } }))!;
    if (row.kind === REQ_KIND) return this.refreshRequisitionWarnings(scoped, row, config);
    const ctx = await this.loadContext(scoped, row.projectId, config);
    const lines = await scoped.documentExtractionLine.findMany({ where: { extractionId: id }, orderBy: { sortOrder: 'asc' } });
    const fields = (row.fields as StoredFields | null) ?? {};
    const order = row.purchaseOrderId ? ctx.orders.find((o) => o.id === row.purchaseOrderId) ?? null : null;
    const money = (f: StoredField | undefined) => (f ? BigInt(f.giaTri) : null);
    const weight = (f: StoredField | undefined) => (f ? toScaled(f.giaTri) : null);
    const warningLines: WarningLine[] = lines.map((l) => {
      const material = ctx.materials.find((m) => m.id === l.materialId) ?? null;
      const factor = asScaled(l.conversionFactor);
      return {
        tenHang: l.name, donVi: l.unit, soLuong: asScaled(l.quantity), donGia: l.unitPrice, thanhTien: l.amount, materialId: l.materialId, materialUnit: material?.unit ?? null,
        orderLine: order?.lines.find((x) => x.id === l.purchaseOrderLineId) ?? null, conversion: factor, needsConversion: Boolean(material) && factor === null,
      };
    });
    const soChungTu = fields.soChungTu?.giaTri ?? null;
    const trungSo: string[] = [];
    if (soChungTu && row.supplierId) {
      const others = await scoped.documentExtraction.findMany({ where: { id: { not: id }, supplierId: row.supplierId, status: { not: 'BO_QUA' }, fields: { path: ['soChungTu', 'giaTri'], equals: soChungTu } }, select: { id: true, createdAt: true }, take: 5 });
      trungSo.push(...others.map((o) => `lần đọc ${o.id.slice(0, 8)} ngày ${day(o.createdAt)}`));
      const vouchers = await scoped.stockVoucher.findMany({ where: { partnerId: row.supplierId, documentRef: soChungTu, kind: 'PHIEU_NHAP' }, select: { number: true }, take: 5 });
      trungSo.push(...vouchers.map((v) => `phiếu nhập ${v.number}`));
      const invoices = await scoped.supplierInvoice.findMany({ where: { supplierId: row.supplierId, number: soChungTu, status: { not: 'HUY' } }, select: { number: true, series: true }, take: 5 });
      trungSo.push(...invoices.map((v) => `hóa đơn ${v.series}/${v.number}`));
    }
    const files = await scoped.attachment.findMany({ where: { entityType: 'DocumentExtraction', entityId: id }, select: { sha256: true } });
    const sameHash = files.length ? await scoped.attachment.findMany({ where: { entityType: 'DocumentExtraction', entityId: { not: id }, sha256: { in: files.map((f) => f.sha256) } }, select: { entityId: true } }) : [];
    // Lần đọc trước đã bị bỏ qua thì không tính là trùng.
    const sameIds = [...new Set(sameHash.map((s) => s.entityId))];
    const live = sameIds.length ? await scoped.documentExtraction.findMany({ where: { id: { in: sameIds }, status: { not: 'BO_QUA' } }, select: { id: true } }) : [];
    const trungAnh = live.map((x) => `lần đọc ${x.id.slice(0, 8)}`);
    const names = await this.partnerNames([row.supplierId, order?.supplierId ?? null]);
    const warnings: DocWarning[] = buildWarnings(
      {
        loai: row.kind, soChungTu, supplierId: row.supplierId, supplierName: row.supplierId ? names.get(row.supplierId) ?? null : null, order, lines: warningLines,
        tongTien: money(fields.tongTien), tienHang: money(fields.tienHang), thue: money(fields.thue), canCaBi: weight(fields.canCaBiKg), canBi: weight(fields.canBiKg), canHang: weight(fields.canHangKg),
        trungSo, trungAnh, orderSupplierName: order ? names.get(order.supplierId) ?? null : null,
      },
      config,
    );
    if (!row.supplierId) warnings.push({ ma: 'CHUA_GHEP', muc: 'CANH_BAO', noiDung: 'Chưa ghép được nhà cung cấp: hãy chọn nhà cung cấp.' });
    lines.forEach((l, i) => {
      if (!l.materialId) warnings.push({ ma: 'CHUA_GHEP', muc: 'CANH_BAO', noiDung: `Dòng ${i + 1} (${l.name}): chưa ghép được vật tư — hãy chọn vật tư.`, dong: i + 1 });
    });
    await scoped.documentExtraction.update({ where: { id }, data: { warnings: warnings as unknown as Prisma.InputJsonValue } });
  }

  /** Sau khi tạo phiếu nháp hoặc hóa đơn: ảnh gốc làm chứng cứ đính kèm, ghi người kiểm đã sửa gì vào AiProposal.reviewed, đổi trạng thái. */
  private async finishDraft(scoped: ScopedPrisma, me: UserContext, row: ExtractionRow, target: { voucherId?: string; invoiceId?: string; requisitionId?: string; warehouseId?: string; entityType: 'StockVoucher' | 'SupplierInvoice' | 'MaterialRequisition'; entityId: string; loaiNhap: 'PHIEU_NHAP' | 'HOA_DON' | 'DE_NGHI_VAT_TU'; lines: LineRow[] }) {
    const proposal = row.proposalId ? await scoped.aiProposal.findUnique({ where: { id: row.proposalId } }) : null;
    const current = (await scoped.documentExtraction.findUnique({ where: { id: row.id } }))!;
    const currentLines = await scoped.documentExtractionLine.findMany({ where: { extractionId: row.id }, orderBy: { sortOrder: 'asc' } });
    const edits = proposal ? this.diffAgainstAi(proposal.output as Record<string, unknown>, current, currentLines) : [];
    const attachments = await scoped.attachment.findMany({ where: { entityType: 'DocumentExtraction', entityId: row.id } });
    await scoped.$transaction(async (tx) => {
      // Ảnh phiếu gốc đính kèm vào phiếu nháp / hóa đơn: cùng tệp, cùng mã băm (không sao chép byte, không sửa được).
      for (const a of attachments) {
        await tx.attachment.create({ data: { projectId: a.projectId, entityType: target.entityType, entityId: target.entityId, fileName: a.fileName, mimeType: a.mimeType, size: a.size, sha256: a.sha256, storageKey: a.storageKey, uploadedById: me.userId } });
      }
      await tx.documentExtraction.update({ where: { id: row.id }, data: { status: 'DA_TAO_NHAP', voucherId: target.voucherId ?? null, invoiceId: target.invoiceId ?? null, requisitionId: target.requisitionId ?? null, ...(target.warehouseId ? { warehouseId: target.warehouseId } : {}) } });
      if (proposal) await tx.aiProposal.update({ where: { id: proposal.id }, data: { reviewed: { loaiNhap: target.loaiNhap, tao: { loai: target.entityType, id: target.entityId }, cacTruongDaSua: edits } as unknown as Prisma.InputJsonValue, reviewedById: me.userId, reviewedAt: new Date() } });
      await writeAudit(tx, { entityType: 'DocumentExtraction', entityId: row.id, action: target.loaiNhap === 'PHIEU_NHAP' ? 'TAO_PHIEU_NHAP_NHAP' : target.loaiNhap === 'HOA_DON' ? 'TAO_HOA_DON' : 'TAO_DE_XUAT_NHAP', projectId: row.projectId, userId: me.userId, after: { [target.entityType]: target.entityId, soTruongDaSua: edits.length } });
    });
  }

  /**
   * M22-9: phân tích phiếu đề nghị vật tư — trích bảng vật tư, ghép vật tư (mã, bí danh chung, tên gần đúng), gợi ý hạng mục và dòng BOQ
   * (dòng BOQ duy nhất của hạng mục có định mức cho vật tư), quy đổi đơn vị; ghi vết AiProposal; chuyển sang CHO_KIEM.
   */
  private async analyzeRequisition(scoped: ScopedPrisma, me: UserContext, id: string, projectId: string, config: DocPhieuConfig, reader: DocumentReader, blocks: OcrBlock[], rawText: string) {
    if (!(await aiFunctionEnabled(this.prisma, REQUISITION_FEATURE))) throw new Error(`Chức năng "${findAiFunction(REQUISITION_FEATURE)?.ten ?? REQUISITION_FEATURE}" đã bị người giám sát tắt trong sổ đăng ký AI.`);
    const extracted = extractRequisition(blocks, config);
    const ctx = await this.loadContext(scoped, projectId, config);
    const wbs = await scoped.wbsNode.findMany({ where: { projectId }, select: { id: true, code: true, name: true } });
    const date = extracted.truong.ngay ? new Date(`${extracted.truong.ngay.giaTri}T00:00:00.000Z`) : today();
    const lineData: Prisma.DocumentExtractionLineCreateManyInput[] = [];
    for (const [i, l] of extracted.dong.entries()) {
      const material = matchMaterial(l.tenHang, ctx.materials, ctx.aliases, null, config);
      const materialRow = material ? ctx.materials.find((m) => m.id === material.materialId)! : null;
      const conversion = materialRow ? conversionFor(l.donVi, materialRow, config) : { factor: null, canNguoiChon: false };
      const node = matchWbs(l.hangMuc, wbs, config);
      const boqLineKey = node && material ? await this.singleNormLine(scoped, projectId, node.wbsNodeId, material.materialId, date) : null;
      lineData.push({
        projectId, extractionId: id, sortOrder: i, name: l.tenHang, unit: l.donVi, quantity: l.soLuong,
        confidence: { ...l.doTinCay, khoi: l.khoi } as Prisma.InputJsonValue,
        materialId: material?.materialId ?? null, matchMethod: material?.cach ?? null, conversionFactor: conversion.factor,
        neededDate: l.ngayCan ? new Date(`${l.ngayCan}T00:00:00.000Z`) : null, wbsNodeId: node?.wbsNodeId ?? null, boqLineKey, locationText: l.hangMuc, note: l.ghiChu,
      });
    }
    const fields: StoredFields = { cacMaSoThue: [] };
    if (extracted.truong.soChungTu) fields.soChungTu = { ...extracted.truong.soChungTu };
    if (extracted.truong.ngay) fields.ngay = { ...extracted.truong.ngay };
    const proposal = await scoped.aiProposal.create({
      data: {
        projectId, feature: REQUISITION_FEATURE, providerCode: reader.code, external: reader.external, requestedById: me.userId, inputText: rawText.slice(0, 20_000),
        output: {
          loai: REQ_KIND, truong: fields,
          dong: lineData.map((d, i) => ({ thuTu: i + 1, tenHang: d.name, donVi: d.unit, soLuong: d.quantity, vatTuId: d.materialId, cachGhep: d.matchMethod, heSoQuyDoi: d.conversionFactor, ngayCan: d.neededDate ? day(new Date(d.neededDate)) : null, hangMucId: d.wbsNodeId, dongBoqKey: d.boqLineKey, ghiChu: d.note })),
          ghep: { nhaCungCapId: null, donMuaId: null }, dongKhongDoc: extracted.dongKhongDoc,
        } as unknown as Prisma.InputJsonValue,
      },
    });
    await scoped.$transaction(async (tx) => {
      await tx.documentExtractionLine.createMany({ data: lineData });
      await tx.documentExtraction.update({ where: { id }, data: { kind: REQ_KIND, status: 'CHO_KIEM', rawText, fields: fields as Prisma.InputJsonValue, blocks: blocks as unknown as Prisma.InputJsonValue, proposalId: proposal.id } });
      await writeAudit(tx, { entityType: 'DocumentExtraction', entityId: id, action: 'AI_DOC', projectId, userId: me.userId, after: { chucNang: REQUISITION_FEATURE, nhaCungCapDoc: reader.code, goiRaNgoai: reader.external, loai: REQ_KIND, soDong: lineData.length } });
    });
    await this.refreshWarnings(scoped, id, config);
  }

  /** Dòng BOQ DUY NHẤT của hạng mục có định mức cho vật tư tại ngày (để gợi ý gắn dòng BOQ); không có hoặc nhiều dòng thì null. */
  private async singleNormLine(scoped: ScopedPrisma, projectId: string, wbsNodeId: string, materialId: string, at: Date): Promise<string | null> {
    const keys = (await scoped.boqLine.findMany({ where: { projectId, wbsNodeId }, select: { lineKey: true }, distinct: ['lineKey'] })).map((b) => b.lineKey);
    const demand = await normDemand(scoped, projectId, at, keys);
    const hits = keys.filter((k) => demand.has(`${k}:${materialId}`));
    return hits.length === 1 ? hits[0]! : null;
  }

  /** M22-9: cảnh báo của phiếu đề nghị — chưa ghép, khác đơn vị, thiếu định mức, vượt được phép dùng, trùng ảnh. Không chặn. */
  private async refreshRequisitionWarnings(scoped: ScopedPrisma, row: ExtractionRow, config: DocPhieuConfig): Promise<void> {
    const ctx = await this.loadContext(scoped, row.projectId, config);
    const lines = await scoped.documentExtractionLine.findMany({ where: { extractionId: row.id }, orderBy: { sortOrder: 'asc' } });
    const fields = (row.fields as StoredFields | null) ?? {};
    const at = fields.ngay ? new Date(`${fields.ngay.giaTri}T00:00:00.000Z`) : today();
    const wbsIds = [...new Set(lines.map((l) => l.wbsNodeId).filter((v): v is string => Boolean(v)))];
    const wbs = new Map((wbsIds.length ? await scoped.wbsNode.findMany({ where: { id: { in: wbsIds } }, select: { id: true, code: true, name: true } }) : []).map((n) => [n.id, n]));
    const wbsLines = wbsIds.length ? await scoped.boqLine.findMany({ where: { projectId: row.projectId, wbsNodeId: { in: wbsIds } }, select: { lineKey: true, wbsNodeId: true }, distinct: ['lineKey'] }) : [];
    const keys = [...new Set([...lines.map((l) => l.boqLineKey).filter((v): v is string => Boolean(v)), ...wbsLines.map((b) => b.lineKey)])];
    const demand = await normDemand(scoped, row.projectId, at, keys);
    const requested = await requestedByNormKey(scoped, row.projectId, keys);
    const warningLines: RequisitionWarningLine[] = lines.map((l) => {
      const material = ctx.materials.find((m) => m.id === l.materialId) ?? null;
      const qty = asScaled(l.quantity);
      const factor = asScaled(l.conversionFactor);
      const node = l.wbsNodeId ? wbs.get(l.wbsNodeId) : undefined;
      return {
        tenHang: l.name, materialId: l.materialId, materialName: material?.name ?? null, wbsNodeId: l.wbsNodeId, wbsName: node ? [node.code, node.name].filter(Boolean).join(' ') : null, boqLineKey: l.boqLineKey,
        mainQuantity: qty !== null && factor !== null ? mulQuantity(qty, factor) : null,
        normCandidates: l.materialId ? wbsLines.filter((b) => b.wbsNodeId === l.wbsNodeId && demand.has(`${b.lineKey}:${l.materialId}`)).length : 0,
      };
    });
    const warnings: DocWarning[] = [];
    lines.forEach((l, i) => {
      const material = ctx.materials.find((m) => m.id === l.materialId);
      if (!l.materialId) warnings.push({ ma: 'CHUA_GHEP', muc: 'CANH_BAO', noiDung: `Dòng ${i + 1} (${l.name}): chưa ghép được vật tư — hãy chọn vật tư.`, dong: i + 1 });
      else if (material && asScaled(l.conversionFactor) === null) warnings.push({ ma: 'KHAC_DON_VI', muc: 'CANH_BAO', noiDung: `Dòng ${i + 1} (${l.name}): đơn vị trên phiếu (${l.unit ?? '?'}) khác đơn vị chính của vật tư (${material.unit}) — hãy chọn hệ số quy đổi.`, dong: i + 1 });
    });
    warnings.push(...requisitionWarnings(warningLines, demand, requested));
    const files = await scoped.attachment.findMany({ where: { entityType: 'DocumentExtraction', entityId: row.id }, select: { sha256: true } });
    const sameHash = files.length ? await scoped.attachment.findMany({ where: { entityType: 'DocumentExtraction', entityId: { not: row.id }, sha256: { in: files.map((f) => f.sha256) } }, select: { entityId: true } }) : [];
    const sameIds = [...new Set(sameHash.map((x) => x.entityId))];
    const live = sameIds.length ? await scoped.documentExtraction.findMany({ where: { id: { in: sameIds }, status: { not: 'BO_QUA' } }, select: { id: true } }) : [];
    if (live.length) warnings.push({ ma: 'TRUNG_MA_BAM_ANH', muc: 'CANH_BAO', noiDung: `Ảnh phiếu này đã được gửi đọc trước đó (${live.map((x) => `lần đọc ${x.id.slice(0, 8)}`).join(', ')}).` });
    await scoped.documentExtraction.update({ where: { id: row.id }, data: { warnings: warnings as unknown as Prisma.InputJsonValue } });
  }

  /** Các trường người kiểm đã sửa so với bản AI đề xuất gốc: trường nào, giá trị AI, giá trị người. */
  private diffAgainstAi(ai: Record<string, unknown>, row: ExtractionRow, lines: LineRow[]) {
    const out: { truong: string; giaTriAi: unknown; giaTriNguoi: unknown }[] = [];
    const aiFields = (ai.truong ?? {}) as StoredFields;
    const nowFields = (row.fields ?? {}) as StoredFields;
    for (const key of FIELD_KEYS) {
      const a = aiFields[key]?.giaTri ?? null;
      const n = nowFields[key]?.giaTri ?? null;
      if (a !== n) out.push({ truong: key, giaTriAi: a, giaTriNguoi: n });
    }
    const ghep = (ai.ghep ?? {}) as { nhaCungCapId?: string | null; donMuaId?: string | null };
    if ((ghep.nhaCungCapId ?? null) !== row.supplierId) out.push({ truong: 'nhaCungCapId', giaTriAi: ghep.nhaCungCapId ?? null, giaTriNguoi: row.supplierId });
    if ((ghep.donMuaId ?? null) !== row.purchaseOrderId) out.push({ truong: 'donMuaId', giaTriAi: ghep.donMuaId ?? null, giaTriNguoi: row.purchaseOrderId });
    const aiLines = (ai.dong ?? []) as { thuTu: number; tenHang: string; donVi: string | null; soLuong: string | null; donGia: string | null; thanhTien: string | null; vatTuId: string | null; dongDonMuaId: string | null; heSoQuyDoi: string | null }[];
    for (const l of lines) {
      const a = aiLines.find((x) => x.thuTu === l.sortOrder + 1);
      if (!a) continue;
      const now: Record<string, unknown> =
        row.kind === REQ_KIND
          ? { tenHang: l.name, donVi: l.unit, soLuong: l.quantity?.toFixed(4) ?? null, vatTuId: l.materialId, heSoQuyDoi: l.conversionFactor?.toFixed(4) ?? null, ngayCan: l.neededDate ? day(l.neededDate) : null, hangMucId: l.wbsNodeId, dongBoqKey: l.boqLineKey, ghiChu: l.note }
          : { tenHang: l.name, donVi: l.unit, soLuong: l.quantity?.toFixed(4) ?? null, donGia: l.unitPrice?.toString() ?? null, thanhTien: l.amount?.toString() ?? null, vatTuId: l.materialId, dongDonMuaId: l.purchaseOrderLineId, heSoQuyDoi: l.conversionFactor?.toFixed(4) ?? null };
      for (const [key, value] of Object.entries(now)) {
        const before = (a as unknown as Record<string, unknown>)[key] ?? null;
        const same = key === 'soLuong' || key === 'heSoQuyDoi' ? (before === null ? value === null : value !== null && parseQuantity(String(before)) === parseQuantity(String(value))) : before === value;
        if (!same) out.push({ truong: `dong[${l.sortOrder + 1}].${key}`, giaTriAi: before, giaTriNguoi: value });
      }
    }
    return out;
  }

  /** Khung nhìn một lần đọc. Giá che với người không có KHO_XEM_GIA (thủ kho không thấy giá — docs/45 mục 4). */
  private async detailView(scoped: ScopedPrisma, me: UserContext, id: string) {
    const row = await this.extractionOr404(scoped, id);
    const config = await docPhieuConfig(this.prisma);
    const lines = await scoped.documentExtractionLine.findMany({ where: { extractionId: id }, orderBy: { sortOrder: 'asc' } });
    const files = await scoped.attachment.findMany({ where: { entityType: 'DocumentExtraction', entityId: id }, orderBy: { createdAt: 'asc' }, select: { id: true, fileName: true, mimeType: true, size: true, sha256: true } });
    const canPrice = can(me, 'KHO_XEM_GIA', row.projectId);
    const names = await this.partnerNames([row.supplierId]);
    const orders = (await this.loadContext(scoped, row.projectId, config)).orders;
    const order = row.purchaseOrderId ? orders.find((o) => o.id === row.purchaseOrderId) ?? null : null;
    const fields = (row.fields as StoredFields | null) ?? {};
    const truong: Record<string, unknown> = {};
    for (const key of FIELD_KEYS) {
      const f = fields[key];
      if (!f || (!canPrice && PRICE_FIELDS.includes(key))) continue;
      truong[key] = { giaTri: f.giaTri, doTinCay: f.doTinCay, mau: colorOf(f.doTinCay, config), khoi: f.khoi, daSua: f.daSua ?? false };
    }
    const blocks = (row.blocks ?? []) as unknown as OcrBlock[];
    const cell = (conf: Record<string, number | null>, key: string) => (typeof conf[key] === 'number' ? { doTinCay: conf[key]!, mau: colorOf(conf[key]!, config) } : null);
    const warnings = ((row.warnings ?? []) as unknown as DocWarning[]).map((w) => (canPrice || (w.ma !== 'LECH_DON_GIA' && w.ma !== 'LECH_TONG_TIEN') ? w : { ...w, noiDung: w.ma === 'LECH_DON_GIA' ? `Dòng ${w.dong ?? ''}: đơn giá trên phiếu khác đơn giá đơn mua (chi tiết giá chỉ người có quyền xem giá thấy).` : 'Tổng tiền đọc được khác tổng các dòng (chi tiết giá chỉ người có quyền xem giá thấy).' }));
    return {
      id: row.id,
      duAnId: row.projectId,
      loai: row.kind,
      trangThai: row.status,
      nhaCungCapDoc: { ma: row.providerCode, goiRaNgoai: row.external },
      soTrang: row.pageCount,
      tep: files.map((f, i) => ({ id: f.id, tenTep: f.fileName, loaiTep: f.mimeType, kichThuoc: f.size, maBam: f.sha256, trang: i + 1 })),
      truong,
      cacMaSoThue: fields.cacMaSoThue ?? [],
      dong: lines.map((l) => {
        const conf = l.confidence as Record<string, number | null>;
        return {
          id: l.id, thuTu: l.sortOrder + 1, tenHang: l.name, donVi: l.unit, soLuong: l.quantity?.toFixed(4) ?? null,
          donGia: canPrice ? l.unitPrice?.toString() ?? null : null, thanhTien: canPrice ? l.amount?.toString() ?? null : null,
          doTinCay: { ten: cell(conf, 'ten'), donVi: cell(conf, 'donVi'), soLuong: cell(conf, 'soLuong'), donGia: canPrice ? cell(conf, 'donGia') : null, thanhTien: canPrice ? cell(conf, 'thanhTien') : null },
          khoi: typeof conf.khoi === 'number' ? conf.khoi : null,
          vatTuId: l.materialId, cachGhep: l.matchMethod, dongDonMuaId: l.purchaseOrderLineId, heSoQuyDoi: l.conversionFactor?.toFixed(4) ?? null, soLuongThucNhan: l.receivedQuantity?.toFixed(4) ?? null,
          // M22-9 (phiếu đề nghị vật tư).
          ...(row.kind === REQ_KIND
            ? { ngayCan: l.neededDate ? day(l.neededDate) : null, hangMucId: l.wbsNodeId, dongBoqKey: l.boqLineKey, hangMucTrenPhieu: l.locationText, ghiChu: l.note, doTinCayThem: { ngayCan: cell(conf, 'ngayCan'), hangMuc: cell(conf, 'hangMuc'), ghiChu: cell(conf, 'ghiChu') } }
            : {}),
        };
      }),
      nhaCungCapId: row.supplierId,
      nhaCungCap: row.supplierId ? names.get(row.supplierId) ?? null : null,
      donMuaId: row.purchaseOrderId,
      donMua: order ? { id: order.id, so: order.number } : null,
      khoId: row.warehouseId,
      canhBao: warnings,
      luuY: row.kind === 'HOA_DON' ? [NOT_CHECKED_TAX] : [],
      nguong: { vang: config.nguongVang, do: config.nguongDo },
      khoiChu: blocks.map((b, i) => ({ khoi: i, trang: b.page, chu: b.text, doTinCay: b.confidence, mau: colorOf(b.confidence, config), khung: b.box })),
      vanBanTho: row.rawText,
      loi: row.errorMessage,
      phieuNhapId: row.voucherId,
      hoaDonId: row.invoiceId,
      deXuatId: row.requisitionId,
      vetAiId: row.proposalId,
      taoLuc: row.createdAt,
      nguoiTaoId: row.createdById,
    };
  }
}

/**
 * Quyền đọc phiếu: DOC_PHIEU (thủ kho, phòng vật tư, kế toán). M22-9: phiếu đề nghị vật tư còn cho người lập đề xuất (VAT_TU_DE_XUAT —
 * mặc định chỉ huy trưởng) vì "người lập là người kiểm" (docs/58 mục H).
 */
function requireReadPermission(me: UserContext, projectId: string, kind: DocumentKind | null): void {
  if (kind === REQ_KIND && can(me, 'VAT_TU_DE_XUAT', projectId)) return;
  requirePermission(me, 'DOC_PHIEU', projectId);
}
