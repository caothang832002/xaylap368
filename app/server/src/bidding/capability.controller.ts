// M17-1 (docs/51 mục M17.3, M17.4, M17.5; BID-04): kho hồ sơ năng lực — công trình đã làm có tệp minh chứng và cờ "được phép dùng cho hồ sơ
// dự thầu", chứng chỉ năng lực doanh nghiệp (nhắc DAU_THAU ở trung tâm nhắc hạn: capability-reminders.ts), báo cáo tài chính năm, đọc nhân sự
// chủ chốt (KeyPersonnel của M1; dòng đã nối hồ sơ nhân viên đọc từ M19 — M19-7c) và máy thi công của 368 (M13), lọc theo tiêu chí, xuất Excel, tải
// tệp gộp (zip). PL-42 (đề xuất, CHUA-DOI-CHIEU): chỉ lọc và tách "hết hạn, cần thay", không chặn gì.
// - Kho là danh mục TOÀN CÔNG TY (không lọc phạm vi dự án — SCOPE_EXEMPT_MODELS). Xem: NANG_LUC_XEM ở bất kỳ phạm vi nào; báo cáo tài chính
//   năm: NANG_LUC_XEM ở vai trò toàn công ty (docs/51 mục M17.5). Lập, sửa, cho phép dùng, tải tệp lên: NANG_LUC_SUA ở vai trò toàn công ty.
// - Nhân sự, thiết bị đọc thẳng (không qua lớp lọc dự án) vì kho năng lực là của công ty; chỉ trả trường cần cho hồ sơ năng lực, bỏ người đã
//   xử lý yêu cầu xóa dữ liệu cá nhân (PL-17). Xem, xuất có tên người: ghi nhật ký truy cập (sensitive-routes.ts, nhóm HO_SO_NHAN_SU).
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { XLSX_MIME } from '../cost/cost-queries.js';
import { vietnamDayOf } from '../mixing/mixing-calc.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { employeeCapabilityFacts } from '../personnel/competency-read.js';
import { nhanSuConfig } from '../personnel/hr-config.js';
import {
  CAPABILITY_SETTING_KEY,
  CapabilityConfigInput,
  capabilityConfigOf,
  DEFAULT_CAPABILITY_CONFIG,
  earliestCompletionYear,
  filterReferenceProjects,
  groupPersonnel,
  inspectionExpiry,
  REFERENCE_FILE_GROUP_LABELS,
  REFERENCE_FILE_GROUPS,
  safeZipName,
  SIMPLE_FILE_GROUP,
  splitByExpiry,
  type CapabilityConfig,
  type CapabilityCriteria,
  type PersonSummary,
} from './capability-calc.js';
import { loadContractContexts, matchWorkType, type ContractContext } from './capability-from-project.js';

const MAX_BYTES = 50 * 1024 * 1024;
const OWNER_TYPES = ['ReferenceProject', 'CompanyCertificate', 'FinancialYear'] as const;
type OwnerType = (typeof OWNER_TYPES)[number];

interface UploadedBlob {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zYear = z.number().int().min(1950).max(2100);
const zMoneyNonNeg = zMoney.refine((v) => v >= 0n, 'Số tiền không được âm.');
const GRADES = ['DAC_BIET', 'I', 'II', 'III', 'IV'] as const;

const ReferenceInput = z
  .object({
    ma: z.string().trim().min(1, 'Phải ghi mã công trình.').max(50),
    ten: z.string().trim().min(1, 'Phải ghi tên công trình.').max(500),
    chuDauTuId: zUuid.nullable().optional(),
    tenChuDauTu: zText(300),
    loaiCongTrinh: z.string().trim().min(1, 'Phải chọn loại công trình.').max(40),
    capCongTrinh: z.enum(GRADES).nullable().optional(),
    diaDiem: zText(500),
    vaiTro: z.enum(['THAU_CHINH', 'THANH_VIEN_LIEN_DANH', 'THAU_PHU']),
    // Năm trường dưới đây bắt buộc khi nhập tay; công trình gắn hợp đồng nhận thầu trong phần mềm thì lấy từ M1, M3 và KHÔNG được gửi (M17-1b).
    giaTriHopDong: zMoneyNonNeg.optional(),
    giaTriPhan368: zMoneyNonNeg.optional(),
    namKhoiCong: zYear.nullable().optional(),
    namHoanThanh: zYear.nullable().optional(),
    tinhTrang: z.enum(['DANG_THI_CONG', 'HOAN_THANH']).optional(),
    duAnId: zUuid.nullable().optional(),
    /** M17-1b: hợp đồng nhận thầu của dự án. Không ghi mà dự án có đúng một hợp đồng nhận thầu thì tự gắn hợp đồng đó. */
    hopDongId: zUuid.nullable().optional(),
    ghiChu: zText(2000),
  })
  .strict();
const ReferenceUpdate = ReferenceInput.omit({ ma: true }).partial().strict();
type ReferenceFields = Partial<z.infer<typeof ReferenceInput>>;
/** Trường lấy từ M1, M3 khi công trình gắn hợp đồng (docs/51 mục M17.3: "số liệu lấy từ M1, M3, không gõ lại"). */
const LINKED_FIELDS = ['giaTriHopDong', 'giaTriPhan368', 'namKhoiCong', 'namHoanThanh', 'tinhTrang'] as const;
/** M17-1b: xác nhận đưa hợp đồng đã nghiệm thu hoàn thành vào kho. Số liệu điền sẵn; chỉ sửa được phần mô tả. */
const SuggestionConfirm = z
  .object({
    ma: z.string().trim().min(1, 'Phải ghi mã công trình.').max(50),
    ten: z.string().trim().min(1).max(500).optional(),
    loaiCongTrinh: z.string().trim().min(1).max(40).optional(),
    capCongTrinh: z.enum(GRADES).nullable().optional(),
    diaDiem: zText(500),
    vaiTro: z.enum(['THAU_CHINH', 'THANH_VIEN_LIEN_DANH', 'THAU_PHU']).optional(),
    tenChuDauTu: zText(300),
    ghiChu: zText(2000),
  })
  .strict();
const UsableInput = z.object({ duocDung: z.boolean(), ghiChu: zText(1000) }).strict();

const CertificateInput = z
  .object({
    loai: z.string().trim().min(1, 'Phải chọn loại chứng chỉ.').max(40),
    linhVuc: zText(300),
    hang: zText(50),
    so: z.string().trim().min(1, 'Phải ghi số chứng chỉ.').max(100),
    coQuanCap: zText(300),
    ngayCap: zDate.nullable().optional(),
    ngayHetHan: zDate.nullable().optional(),
    ghiChu: zText(2000),
  })
  .strict();
const CertificateUpdate = CertificateInput.partial().extend({ dangDung: z.boolean().optional() }).strict();

const zMoneyOpt = zMoney.nullable().optional();
const FinancialInput = z
  .object({
    daKiemToan: z.boolean().optional(),
    doanhThu: zMoneyOpt,
    loiNhuanSauThue: zMoneyOpt,
    tongTaiSan: zMoneyOpt,
    noPhaiTra: zMoneyOpt,
    vonChuSoHuu: zMoneyOpt,
    taiSanNganHan: zMoneyOpt,
    noNganHan: zMoneyOpt,
    ghiChu: zText(2000),
  })
  .strict();

const UploadFields = z.object({ doiTuong: z.enum(OWNER_TYPES), doiTuongId: zUuid, nhom: z.string().trim().max(60).optional() }).strict();

/** Tham số lọc (chuỗi truy vấn). Danh sách cách nhau dấu phẩy. */
const FilterQuery = z
  .object({
    loaiCongTrinh: z.string().optional(),
    capCongTrinh: z.string().optional(),
    soNam: z.coerce.number().int().min(1).max(50).optional(),
    giaTriToiThieu: z.string().regex(/^\d+$/, 'Giá trị tối thiểu phải là số nguyên đồng.').optional(),
    theoGiaTri: z.enum(['PHAN_368', 'HOP_DONG']).optional(),
    ngayLoc: zDate.optional(),
    ngayDongThau: zDate.optional(),
  })
  .strict();

const list = (s: string | undefined) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const vnDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10).split('-').reverse().join('/') : '');

type ReferenceRowDb = Awaited<ReturnType<PrismaService['referenceProject']['findUniqueOrThrow']>>;
type CertificateRowDb = Awaited<ReturnType<PrismaService['companyCertificate']['findUniqueOrThrow']>>;
type FileRowDb = Awaited<ReturnType<PrismaService['capabilityFile']['findUniqueOrThrow']>>;

export async function capabilityConfig(prisma: PrismaService): Promise<CapabilityConfig> {
  return capabilityConfigOf((await prisma.appSetting.findUnique({ where: { key: CAPABILITY_SETTING_KEY } }))?.value);
}

@Controller()
export class CapabilityController {
  constructor(private readonly prisma: PrismaService) {}

  private requireView(me: UserContext) {
    if (!canAnywhere(me, 'NANG_LUC_XEM') && !canAnywhere(me, 'NANG_LUC_SUA')) {
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền NANG_LUC_XEM).');
    }
  }

  private requireEdit(me: UserContext) {
    requirePermission(me, 'NANG_LUC_SUA', null);
  }

  /** Báo cáo tài chính năm: NANG_LUC_XEM (hoặc NANG_LUC_SUA) ở vai trò toàn công ty. */
  private canSeeFinance(me: UserContext) {
    return can(me, 'NANG_LUC_XEM', null) || can(me, 'NANG_LUC_SUA', null);
  }

  // ---------------------------------------------------------------- Cấu hình nangLuc

  @Get('cau-hinh-nang-luc')
  async getConfig(@CurrentUser() me: UserContext) {
    this.requireView(me);
    return { ...(await capabilityConfig(this.prisma)), macDinh: DEFAULT_CAPABILITY_CONFIG, nhomTep: REFERENCE_FILE_GROUPS.map((ma) => ({ ma, ten: REFERENCE_FILE_GROUP_LABELS[ma] })) };
  }

  @Put('cau-hinh-nang-luc')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireEdit(me);
    const before = await capabilityConfig(this.prisma);
    const value = parseInput(CapabilityConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: CAPABILITY_SETTING_KEY }, create: { key: CAPABILITY_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: CAPABILITY_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  // ---------------------------------------------------------------- Công trình đã làm

  @Get('nang-luc/cong-trinh')
  async listReferences(@CurrentUser() me: UserContext) {
    this.requireView(me);
    const rows = await this.withLinkedFacts(await this.prisma.referenceProject.findMany({ orderBy: [{ completionYear: 'desc' }, { code: 'asc' }] }));
    const files = await this.filesOf('ReferenceProject', rows.map((r) => r.id));
    return rows.map((r) => this.referenceView(r, files.get(r.id) ?? []));
  }

  @Get('nang-luc/cong-trinh/:id')
  async referenceDetail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireView(me);
    const [row] = await this.withLinkedFacts([await this.findReference(id)]);
    return this.referenceView(row, (await this.filesOf('ReferenceProject', [row.id])).get(row.id) ?? []);
  }

  @Post('nang-luc/cong-trinh')
  async createReference(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireEdit(me);
    const input = parseInput(ReferenceInput, body);
    const link = await this.resolveLink(input.duAnId ?? null, input.hopDongId, null);
    const merged = this.mergeLinked(input, link);
    await this.validateReference(merged, true);
    const row = await this.insertReference(me, { ...merged, ma: input.ma }, link, 'TAO');
    return this.referenceView(row, []);
  }

  @Patch('nang-luc/cong-trinh/:id')
  async updateReference(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const before = await this.findReference(id);
    const input = parseInput(ReferenceUpdate, body);
    // M17-1b: xác định hợp đồng gắn sau lần sửa này (đổi dự án / hợp đồng, bỏ gắn, hoặc giữ như cũ).
    let link: ContractContext | null;
    if (input.duAnId === undefined && input.hopDongId === undefined) {
      link = before.contractId ? ((await loadContractContexts(this.prisma, [before.contractId])).get(before.contractId) ?? null) : null;
    } else {
      const projectId = input.duAnId !== undefined ? input.duAnId : before.projectId;
      const projectChanged = input.duAnId !== undefined && input.duAnId !== before.projectId;
      const contractId = input.hopDongId !== undefined ? input.hopDongId : projectChanged ? undefined : before.contractId;
      link = projectId === null && !contractId ? null : await this.resolveLink(projectId, contractId, id);
    }
    const merged = this.mergeLinked(input, link);
    await this.validateReference({ ...merged, tinhTrang: merged.tinhTrang ?? before.status, namHoanThanh: merged.namHoanThanh === undefined ? before.completionYear : merged.namHoanThanh, giaTriHopDong: merged.giaTriHopDong ?? before.contractValue, giaTriPhan368: merged.giaTriPhan368 ?? before.shareValue }, true);
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.referenceProject.update({ where: { id }, data: { ...this.referenceData(merged), contractId: link?.id ?? null } });
      await writeAudit(tx, { entityType: 'ReferenceProject', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: input });
      return updated;
    });
    return this.referenceView((await this.withLinkedFacts([row]))[0], (await this.filesOf('ReferenceProject', [id])).get(id) ?? []);
  }

  /** Cho phép (hoặc thôi cho phép) dùng công trình này trong hồ sơ dự thầu; ghi người cho phép, thời điểm, ghi chú hạn chế. */
  @Post('nang-luc/cong-trinh/:id/cho-phep-dung')
  async setUsable(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const before = await this.findReference(id);
    const input = parseInput(UsableInput, body);
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.referenceProject.update({
        where: { id },
        data: { usableForBid: input.duocDung, usableById: me.userId, usableAt: new Date(), usableNote: input.ghiChu ?? null },
      });
      await writeAudit(tx, { entityType: 'ReferenceProject', entityId: id, action: input.duocDung ? 'CHO_PHEP_DUNG' : 'THOI_CHO_PHEP_DUNG', projectId: null, userId: me.userId, before: { duocDung: before.usableForBid, ghiChu: before.usableNote }, after: input });
      return updated;
    });
    return this.referenceView((await this.withLinkedFacts([row]))[0], (await this.filesOf('ReferenceProject', [id])).get(id) ?? []);
  }

  // ---------------------------------------------------------------- Gợi ý đưa vào kho từ dự án (M17-1b)

  /**
   * docs/51 mục M17.4 (gạch thứ hai): hợp đồng nhận thầu đã có biên bản nghiệm thu hoàn thành đã ký (M3) mà chưa có trong kho → gợi ý
   * "đưa vào kho" với số liệu điền sẵn từ M1, M3. Người có NANG_LUC_SUA xác nhận ở lệnh dưới.
   */
  @Get('nang-luc/goi-y')
  async suggestions(@CurrentUser() me: UserContext) {
    this.requireView(me);
    const config = await capabilityConfig(this.prisma);
    const signed = await this.prisma.acceptanceRecord.findMany({ where: { type: 'HOAN_THANH', status: 'DA_KY' }, select: { contractId: true }, distinct: ['contractId'] });
    const taken = new Set((await this.prisma.referenceProject.findMany({ where: { contractId: { not: null } }, select: { contractId: true } })).map((r) => r.contractId));
    const contexts = await loadContractContexts(this.prisma, signed.map((r) => r.contractId).filter((id) => !taken.has(id)));
    return [...contexts.values()]
      .filter((c) => c.facts.tinhTrang === 'HOAN_THANH')
      .sort((a, b) => b.facts.ngayNghiemThuHoanThanh!.getTime() - a.facts.ngayNghiemThuHoanThanh!.getTime() || a.number.localeCompare(b.number))
      .map((c) => this.suggestionView(c, config));
  }

  /** Xác nhận đưa hợp đồng vào kho: tạo công trình đã làm gắn dự án và hợp đồng; giá trị, năm, tình trạng lấy từ M1, M3 (không gõ lại). */
  @Post('nang-luc/goi-y/:hopDongId/dua-vao-kho')
  async confirmSuggestion(@CurrentUser() me: UserContext, @Param('hopDongId') hopDongId: string, @Body() body: unknown) {
    this.requireEdit(me);
    const input = parseInput(SuggestionConfirm, body);
    const link = await this.resolveLink(null, hopDongId, null);
    if (!link) throw new NotFoundException('Không tìm thấy hợp đồng nhận thầu.');
    if (link.facts.tinhTrang !== 'HOAN_THANH') throw new BadRequestException(`Hợp đồng ${link.number} chưa có biên bản nghiệm thu hoàn thành đã ký (đạt) nên chưa đưa vào kho được.`);
    const config = await capabilityConfig(this.prisma);
    const prefill = this.suggestionView(link, config).dienSan;
    const loaiCongTrinh = input.loaiCongTrinh ?? prefill.loaiCongTrinh;
    if (!loaiCongTrinh) throw new BadRequestException('Loại công trình của dự án không khớp cấu hình nangLuc.loaiCongTrinh; phải chọn loại công trình.');
    const merged = this.mergeLinked(
      {
        ten: input.ten ?? prefill.ten,
        chuDauTuId: prefill.chuDauTuId,
        tenChuDauTu: input.tenChuDauTu === undefined ? prefill.tenChuDauTu : input.tenChuDauTu,
        loaiCongTrinh,
        capCongTrinh: input.capCongTrinh === undefined ? (prefill.capCongTrinh as (typeof GRADES)[number] | null) : input.capCongTrinh,
        diaDiem: input.diaDiem === undefined ? prefill.diaDiem : input.diaDiem,
        vaiTro: input.vaiTro ?? prefill.vaiTro,
        ghiChu: input.ghiChu,
      },
      link,
    );
    await this.validateReference(merged, true);
    const row = await this.insertReference(me, { ...merged, ma: input.ma }, link, 'DUA_VAO_KHO_TU_HOP_DONG');
    return this.referenceView(row, []);
  }

  // ---------------------------------------------------------------- Chứng chỉ năng lực doanh nghiệp

  @Get('nang-luc/chung-chi')
  async listCertificates(@CurrentUser() me: UserContext, @Query('ngay') ngay?: string) {
    this.requireView(me);
    const at = ngay ? parseInput(zDate, ngay) : vietnamDayOf(new Date());
    const rows = await this.prisma.companyCertificate.findMany({ orderBy: [{ active: 'desc' }, { expiryDate: 'asc' }, { number: 'asc' }] });
    const files = await this.filesOf('CompanyCertificate', rows.map((r) => r.id));
    return rows.map((r) => ({ ...this.certificateView(r, files.get(r.id) ?? []), conHan: r.expiryDate === null || r.expiryDate.getTime() >= at.getTime() }));
  }

  @Post('nang-luc/chung-chi')
  async createCertificate(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireEdit(me);
    const input = parseInput(CertificateInput, body);
    await this.validateCertificate(input);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.companyCertificate.create({ data: { ...this.certificateData(input), createdById: me.userId } as Prisma.CompanyCertificateUncheckedCreateInput });
      await writeAudit(tx, { entityType: 'CompanyCertificate', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: input });
      return created;
    });
    return this.certificateView(row, []);
  }

  @Patch('nang-luc/chung-chi/:id')
  async updateCertificate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy chứng chỉ.');
    const before = await this.prisma.companyCertificate.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Không tìm thấy chứng chỉ.');
    const input = parseInput(CertificateUpdate, body);
    await this.validateCertificate({ ...input, ngayCap: input.ngayCap === undefined ? before.issuedDate : input.ngayCap, ngayHetHan: input.ngayHetHan === undefined ? before.expiryDate : input.ngayHetHan });
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.companyCertificate.update({ where: { id }, data: { ...this.certificateData(input), ...(input.dangDung === undefined ? {} : { active: input.dangDung }) } });
      await writeAudit(tx, { entityType: 'CompanyCertificate', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: input });
      return updated;
    });
    return this.certificateView(row, (await this.filesOf('CompanyCertificate', [id])).get(id) ?? []);
  }

  // ---------------------------------------------------------------- Báo cáo tài chính năm

  @Get('nang-luc/tai-chinh')
  async listFinancials(@CurrentUser() me: UserContext) {
    this.requireView(me);
    if (!this.canSeeFinance(me)) throw new ForbiddenException('Báo cáo tài chính năm chỉ người có quyền NANG_LUC_XEM ở vai trò toàn công ty xem được.');
    const rows = await this.prisma.financialYear.findMany({ orderBy: { year: 'desc' } });
    const files = await this.filesOf('FinancialYear', rows.map((r) => r.id));
    return rows.map((r) => this.financialView(r, files.get(r.id) ?? []));
  }

  /** Lập hoặc sửa báo cáo tài chính của một năm (mỗi năm một dòng). Chỉ số gốc nhập tay theo báo cáo; không tính chỉ số phái sinh. */
  @Put('nang-luc/tai-chinh/:nam')
  async putFinancial(@CurrentUser() me: UserContext, @Param('nam') nam: string, @Body() body: unknown) {
    this.requireEdit(me);
    const year = parseInput(z.coerce.number().pipe(zYear), nam);
    const input = parseInput(FinancialInput, body);
    const data = {
      ...(input.daKiemToan === undefined ? {} : { audited: input.daKiemToan }),
      ...(input.doanhThu === undefined ? {} : { revenue: input.doanhThu }),
      ...(input.loiNhuanSauThue === undefined ? {} : { profitAfterTax: input.loiNhuanSauThue }),
      ...(input.tongTaiSan === undefined ? {} : { totalAssets: input.tongTaiSan }),
      ...(input.noPhaiTra === undefined ? {} : { liabilities: input.noPhaiTra }),
      ...(input.vonChuSoHuu === undefined ? {} : { equity: input.vonChuSoHuu }),
      ...(input.taiSanNganHan === undefined ? {} : { currentAssets: input.taiSanNganHan }),
      ...(input.noNganHan === undefined ? {} : { currentLiabilities: input.noNganHan }),
      ...(input.ghiChu === undefined ? {} : { note: input.ghiChu }),
    };
    const row = await this.prisma.$transaction(async (tx) => {
      const before = await tx.financialYear.findUnique({ where: { year } });
      const saved = await tx.financialYear.upsert({ where: { year }, create: { year, ...data, createdById: me.userId }, update: data });
      await writeAudit(tx, { entityType: 'FinancialYear', entityId: saved.id, action: before ? 'SUA' : 'TAO', projectId: null, userId: me.userId, before, after: { nam: year, ...input } });
      return saved;
    });
    return this.financialView(row, (await this.filesOf('FinancialYear', [row.id])).get(row.id) ?? []);
  }

  // ---------------------------------------------------------------- Tệp minh chứng

  /** Tải tệp lên (trường "tep"; doiTuong, doiTuongId, nhom). Công trình đã làm: nhóm HOP_DONG, BIEN_BAN_NGHIEM_THU_HOAN_THANH, XAC_NHAN_GIA_TRI, KHAC. */
  @Post('nang-luc/tep')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async upload(@CurrentUser() me: UserContext, @UploadedFile() file: UploadedBlob | undefined, @Body() body: unknown) {
    this.requireEdit(me);
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp (trường "tep").');
    const fields = parseInput(UploadFields, body ?? {});
    let group: string = SIMPLE_FILE_GROUP;
    if (fields.doiTuong === 'ReferenceProject') {
      if (!fields.nhom || !(REFERENCE_FILE_GROUPS as readonly string[]).includes(fields.nhom)) {
        throw new BadRequestException(`Phải chọn nhóm tệp: ${REFERENCE_FILE_GROUPS.map((g) => REFERENCE_FILE_GROUP_LABELS[g]).join(', ')}.`);
      }
      group = fields.nhom;
    }
    if (!(await this.ownerExists(fields.doiTuong, fields.doiTuongId))) throw new NotFoundException('Không tìm thấy đối tượng cần đính kèm.');
    const hash = sha256(file.buffer);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(uploadDir(), storageKey), file.buffer);
    const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.capabilityFile.create({
        data: { ownerType: fields.doiTuong, ownerId: fields.doiTuongId, fileGroup: group, fileName, mimeType: file.mimetype || 'application/octet-stream', size: file.size, sha256: hash, storageKey, uploadedById: me.userId },
      });
      await writeAudit(tx, { entityType: fields.doiTuong, entityId: fields.doiTuongId, action: 'DINH_KEM_TEP', projectId: null, userId: me.userId, after: { tep: fileName, nhom: group, sha256: hash, kichThuoc: file.size } });
      return created;
    });
    return this.fileView(row);
  }

  @Get('nang-luc/tep/:id')
  async download(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    this.requireView(me);
    const row = await this.findFile(id);
    if (row.ownerType === 'FinancialYear' && !this.canSeeFinance(me)) throw new NotFoundException('Không tìm thấy tệp.');
    const content = await this.readChecked(row);
    return new StreamableFile(content, { type: row.mimeType, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(row.fileName)}` });
  }

  /** Gỡ tệp tải nhầm (có nhật ký). Tệp trên đĩa giữ nguyên để tra lại theo mã băm. */
  @Delete('nang-luc/tep/:id')
  async removeFile(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireEdit(me);
    const row = await this.findFile(id);
    await this.prisma.$transaction(async (tx) => {
      await tx.capabilityFile.delete({ where: { id } });
      await writeAudit(tx, { entityType: row.ownerType, entityId: row.ownerId, action: 'GO_TEP', projectId: null, userId: me.userId, before: this.fileView(row) });
    });
    return { id, daGo: true };
  }

  // ---------------------------------------------------------------- Nhân sự, thiết bị (chỉ đọc)

  @Get('nang-luc/nhan-su')
  async personnel(@CurrentUser() me: UserContext, @Query('ngay') ngay?: string) {
    this.requireView(me);
    const at = ngay ? parseInput(zDate, ngay) : vietnamDayOf(new Date());
    return (await this.loadPersonnel()).map((p) => this.personView(p, at));
  }

  @Get('nang-luc/thiet-bi')
  async machines(@CurrentUser() me: UserContext, @Query('ngay') ngay?: string) {
    this.requireView(me);
    const at = ngay ? parseInput(zDate, ngay) : vietnamDayOf(new Date());
    return (await this.loadMachines()).map((m) => ({ ...m, conHan: m.hetHanKiemDinh === null ? !m.chuaKiemDinh : m.hetHanKiemDinh >= day(at)! }));
  }

  // ---------------------------------------------------------------- Lọc, xuất, tải tệp gộp

  /** BID-04 (docs/51 mục M17.4; kiểm thử M17 số 1): lọc kho theo tiêu chí của hồ sơ mời thầu. */
  @Get('nang-luc/loc')
  async filter(@CurrentUser() me: UserContext, @Query() query: Record<string, string>) {
    this.requireView(me);
    return this.runFilter(me, query);
  }

  @Get('nang-luc/loc/xuat-excel')
  async exportExcel(@CurrentUser() me: UserContext, @Query() query: Record<string, string>): Promise<StreamableFile> {
    this.requireView(me);
    const r = await this.runFilter(me, query);
    const workbook = new ExcelJS.Workbook();
    const sheet = (name: string, title: string, headers: string[], rows: (string | number)[][]) => {
      const ws = workbook.addWorksheet(name);
      ws.addRow([title]).font = { bold: true, size: 13 };
      ws.addRow([r.moTaTieuChi]);
      ws.addRow([]);
      ws.addRow(headers).font = { bold: true };
      headers.forEach((_, i) => {
        ws.getColumn(i + 1).width = i === 1 ? 40 : 18;
      });
      for (const row of rows) ws.addRow(row);
    };
    const typeName = new Map(r.cauHinh.loaiCongTrinh.map((t) => [t.ma, t.ten]));
    sheet(
      'Cong trinh',
      'Công trình đã làm đáp ứng tiêu chí',
      ['Mã', 'Tên công trình', 'Chủ đầu tư', 'Loại', 'Cấp', 'Vai trò của 368', 'Giá trị hợp đồng (đồng)', 'Giá trị phần 368 (đồng)', 'Năm khởi công', 'Năm hoàn thành', 'Tệp minh chứng', 'Ghi chú hạn chế'],
      r.congTrinh.map((c) => [c.ma, c.ten, c.chuDauTu ?? '', typeName.get(c.loaiCongTrinh) ?? c.loaiCongTrinh, c.capCongTrinh ?? '', ROLE_LABELS[c.vaiTro], c.giaTriHopDong.toString(), c.giaTriPhan368.toString(), c.namKhoiCong ?? '', c.namHoanThanh ?? '', c.tep.map((t) => t.tenTep).join('; '), c.ghiChuHanChe ?? '']),
    );
    const certTypeName = new Map(r.cauHinh.loaiChungChi.map((t) => [t.ma, t.ten]));
    const certRow = (c: ReturnType<CapabilityController['certificateView']>, state: string) => [certTypeName.get(c.loai) ?? c.loai, c.so, c.linhVuc ?? '', c.hang ?? '', c.coQuanCap ?? '', vnDate(c.ngayCap ? new Date(c.ngayCap) : null), vnDate(c.ngayHetHan ? new Date(c.ngayHetHan) : null), state];
    sheet('Chung chi', 'Chứng chỉ năng lực doanh nghiệp', ['Loại', 'Số', 'Lĩnh vực', 'Hạng', 'Cơ quan cấp', 'Ngày cấp', 'Ngày hết hạn', 'Tình trạng tại ngày đóng thầu'], [
      ...r.chungChi.conHan.map((c) => certRow(c, 'Còn hạn')),
      ...r.chungChi.canThay.map((c) => certRow(c, 'Hết hạn, cần thay')),
    ]);
    const personRow = (p: ReturnType<CapabilityController['personView']>, state: string) => [p.ten, p.vaiTro.join(', '), p.soDuAn, p.linhVuc ?? '', p.hang ?? '', vnDate(p.hetHan ? new Date(p.hetHan) : null), state];
    sheet('Nhan su', 'Nhân sự chủ chốt (đọc từ nhân sự dự án)', ['Họ tên', 'Vai trò đã đảm nhận', 'Số dự án', 'Lĩnh vực chứng chỉ', 'Hạng', 'Hạn chứng chỉ', 'Tình trạng tại ngày đóng thầu'], [
      ...r.nhanSu.conHan.map((p) => personRow(p, 'Còn hạn')),
      ...r.nhanSu.canThay.map((p) => personRow(p, 'Hết hạn, cần thay')),
    ]);
    const machineRow = (m: Awaited<ReturnType<CapabilityController['loadMachines']>>[number], state: string) => [m.ma, m.ten, m.loaiMay, m.hangSanXuat ?? '', m.namSanXuat ?? '', m.canKiemDinh ? vnDate(m.hetHanKiemDinh ? new Date(m.hetHanKiemDinh) : null) || 'Chưa kiểm định' : 'Không cần', state];
    sheet('Thiet bi', 'Máy thi công của 368', ['Mã', 'Tên máy', 'Loại máy', 'Hãng', 'Năm sản xuất', 'Hạn kiểm định', 'Tình trạng tại ngày đóng thầu'], [
      ...r.thietBi.conHan.map((m) => machineRow(m, 'Còn hạn')),
      ...r.thietBi.canThay.map((m) => machineRow(m, 'Hết hạn kiểm định, cần thay')),
    ]);
    const content = Buffer.from(await workbook.xlsx.writeBuffer());
    return new StreamableFile(content, { type: XLSX_MIME, disposition: 'attachment; filename="ho-so-nang-luc.xlsx"' });
  }

  /** Tệp gộp (zip) các tệp minh chứng của công trình đạt tiêu chí và chứng chỉ doanh nghiệp còn hạn tại ngày đóng thầu. */
  @Get('nang-luc/loc/goi')
  async bundle(@CurrentUser() me: UserContext, @Query() query: Record<string, string>): Promise<StreamableFile> {
    this.requireView(me);
    const r = await this.runFilter(me, query);
    const zip = new JSZip();
    const used = new Set<string>();
    const add = async (folder: string, f: { id: string }) => {
      const row = await this.findFile(f.id);
      const content = await this.readChecked(row);
      let path = `${folder}/${safeZipName(row.fileName)}`;
      for (let i = 2; used.has(path); i += 1) path = `${folder}/${i}-${safeZipName(row.fileName)}`;
      used.add(path);
      zip.file(path, content);
    };
    for (const c of r.congTrinh) for (const f of c.tep) await add(`cong-trinh/${safeZipName(`${c.ma} - ${c.ten}`)}/${safeZipName(REFERENCE_FILE_GROUP_LABELS[f.nhom as keyof typeof REFERENCE_FILE_GROUP_LABELS] ?? f.nhom)}`, f);
    for (const c of r.chungChi.conHan) for (const f of c.tep) await add(`chung-chi/${safeZipName(c.so)}`, f);
    if (used.size === 0) throw new BadRequestException('Không có tệp minh chứng nào trong danh sách đã lọc.');
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    return new StreamableFile(buffer, { type: 'application/zip', disposition: 'attachment; filename="tep-minh-chung-nang-luc.zip"' });
  }

  // ---------------------------------------------------------------- Nội bộ

  /** M17-2: khung "đối chiếu năng lực" của cơ hội dự thầu dùng lại đúng bộ lọc này (yêu cầu đã khai, hạn tại ngày đóng thầu). */
  filterFor(me: UserContext, query: Record<string, string>) {
    return this.runFilter(me, query);
  }

  private async runFilter(me: UserContext, query: Record<string, string>) {
    const q = parseInput(FilterQuery, query ?? {});
    const config = await capabilityConfig(this.prisma);
    const ngayLoc = q.ngayLoc ?? vietnamDayOf(new Date());
    // Hết hạn tính tại ngày đóng thầu của cơ hội (M17-2 truyền vào); không ghi thì tính tại ngày lọc.
    const ngayDongThau = q.ngayDongThau ?? ngayLoc;
    const criteria: CapabilityCriteria = {
      loaiCongTrinh: list(q.loaiCongTrinh),
      capCongTrinh: list(q.capCongTrinh),
      soNam: q.soNam,
      giaTriToiThieu: q.giaTriToiThieu === undefined ? undefined : BigInt(q.giaTriToiThieu),
      theoGiaTri: q.theoGiaTri ?? 'PHAN_368',
      ngayLoc,
    };
    // Công trình gắn hợp đồng: tình trạng, năm, giá trị lấy từ M1, M3 tại lúc lọc (M17-1b), nên lọc tình trạng sau khi đã lấy số liệu.
    const rows = await this.withLinkedFacts(await this.prisma.referenceProject.findMany({ orderBy: [{ completionYear: 'desc' }, { code: 'asc' }] }));
    const files = await this.filesOf('ReferenceProject', rows.map((r) => r.id));
    const groups = new Map([...files.entries()].map(([id, fs]) => [id, new Set(fs.map((f) => f.fileGroup))]));
    const { dat, khongDat } = filterReferenceProjects(rows, criteria, (id) => groups.get(id) ?? new Set(), config.nhomTepBatBuoc);
    const certificates = await this.prisma.companyCertificate.findMany({ where: { active: true }, orderBy: [{ expiryDate: 'asc' }, { number: 'asc' }] });
    const certFiles = await this.filesOf('CompanyCertificate', certificates.map((c) => c.id));
    const certs = splitByExpiry(certificates, (c) => c.expiryDate, ngayDongThau);
    const people = splitByExpiry(await this.loadPersonnel(), (p) => p.hetHan, ngayDongThau);
    const machines = await this.loadMachines();
    const closing = day(ngayDongThau)!;
    const machineOk = (m: (typeof machines)[number]) => !m.chuaKiemDinh && (m.hetHanKiemDinh === null || m.hetHanKiemDinh >= closing);
    const parts: string[] = [];
    if (criteria.loaiCongTrinh?.length) parts.push(`loại ${criteria.loaiCongTrinh.join(', ')}`);
    if (criteria.capCongTrinh?.length) parts.push(`cấp ${criteria.capCongTrinh.join(', ')}`);
    if (criteria.soNam !== undefined) parts.push(`hoàn thành từ năm ${earliestCompletionYear(ngayLoc, criteria.soNam)}`);
    if (criteria.giaTriToiThieu !== undefined) parts.push(`${criteria.theoGiaTri === 'HOP_DONG' ? 'giá trị hợp đồng' : 'giá trị phần 368'} từ ${criteria.giaTriToiThieu.toString()} đồng`);
    return {
      tieuChi: { ...criteria, ngayLoc: day(ngayLoc), ngayDongThau: closing, namHoanThanhTu: criteria.soNam === undefined ? null : earliestCompletionYear(ngayLoc, criteria.soNam), nhomTepBatBuoc: config.nhomTepBatBuoc },
      moTaTieuChi: `Tiêu chí: ${parts.length ? parts.join('; ') : 'không lọc'}; tình trạng hoàn thành; được phép dùng và đủ tệp bắt buộc; hạn tính tại ngày ${vnDate(ngayDongThau)}.`,
      cauHinh: config,
      congTrinh: dat.map((r) => this.referenceView(r, files.get(r.id) ?? [])),
      congTrinhKhongDat: khongDat.map((v) => ({ id: v.row.id, ma: v.row.code, ten: v.row.name, lyDo: v.lyDo })),
      chungChi: {
        conHan: certs.conHan.map((c) => this.certificateView(c, certFiles.get(c.id) ?? [])),
        canThay: certs.canThay.map((c) => this.certificateView(c, certFiles.get(c.id) ?? [])),
      },
      nhanSu: { conHan: people.conHan.map((p) => this.personView(p, ngayDongThau)), canThay: people.canThay.map((p) => this.personView(p, ngayDongThau)) },
      thietBi: { conHan: machines.filter(machineOk), canThay: machines.filter((m) => !machineOk(m)) },
      // Báo cáo tài chính năm chỉ trả cho vai trò toàn công ty (docs/51 mục M17.5); người khác nhận null.
      taiChinh: this.canSeeFinance(me) ? (await this.prisma.financialYear.findMany({ orderBy: { year: 'desc' } })).map((f) => this.financialView(f, [])) : null,
    };
  }

  /**
   * Nhân sự chủ chốt cho kho năng lực. M19-7c (docs/52 mục 4.7): dòng đã nối hồ sơ nhân viên (`employeeId`) đọc từ M19 qua
   * `employeeCapabilityFacts` — gộp theo nhân viên, chứng chỉ hành nghề lấy ở hồ sơ (loại có cờ hanhNghe trong nhanSu.loaiChungChi, bản hạn
   * xa nhất; trống hạn = không hạn), kèm chức danh, trình độ, tổng kinh nghiệm, công trình đã làm đã xác nhận. Không đọc dữ liệu riêng tư,
   * không đọc lương. Dòng chưa nối giữ cách cũ (gộp theo tên, cột chứng chỉ của KeyPersonnel).
   */
  private async loadPersonnel(): Promise<PersonSummary[]> {
    const rows = await this.prisma.keyPersonnel.findMany({
      where: { personalDataErasedAt: null },
      select: { id: true, projectId: true, personName: true, role: true, certField: true, certGrade: true, certExpiry: true, employeeId: true },
    });
    const unlinked = groupPersonnel(rows.filter((r) => !r.employeeId));
    const linkedRows = rows.filter((r): r is typeof r & { employeeId: string } => Boolean(r.employeeId));
    if (!linkedRows.length) return unlinked;
    const employeeIds = [...new Set(linkedRows.map((r) => r.employeeId))];
    const cfg = await nhanSuConfig(this.prisma);
    const practiceTypes = cfg.loaiChungChi.filter((t) => t.hanhNghe).map((t) => t.ma);
    const [facts, practiceCerts] = await Promise.all([
      employeeCapabilityFacts(this.prisma, employeeIds, new Date()),
      this.prisma.employeeCertificate.findMany({ where: { employeeId: { in: employeeIds }, certType: { in: practiceTypes } }, select: { employeeId: true, field: true, grade: true, expiryDate: true } }),
    ]);
    const linked: PersonSummary[] = facts.map((f) => {
      const mine = linkedRows.filter((r) => r.employeeId === f.nhanVienId);
      const best = practiceCerts
        .filter((c) => c.employeeId === f.nhanVienId)
        .sort((a, b) => (b.expiryDate?.getTime() ?? Number.MAX_SAFE_INTEGER) - (a.expiryDate?.getTime() ?? Number.MAX_SAFE_INTEGER))[0];
      return {
        ten: f.hoTen,
        soDuAn: new Set(mine.map((r) => r.projectId)).size,
        vaiTro: [...new Set(mine.map((r) => r.role))].sort(),
        linhVuc: best?.field ?? null,
        hang: best?.grade ?? null,
        hetHan: best?.expiryDate ?? null,
        coChungChi: Boolean(best),
        nhanVienId: f.nhanVienId,
        hoSo: { ma: f.ma, chucDanh: f.chucDanh, trinhDo: f.trinhDo, chuyenNganh: f.chuyenNganh, kinhNghiemThang: f.kinhNghiemThang, chungChiConHan: f.chungChiConHan, congTrinhDaLam: f.congTrinhDaLam },
      };
    });
    return [...unlinked, ...linked].sort((a, b) => a.ten.localeCompare(b.ten, 'vi'));
  }

  private async loadMachines() {
    const rows = await this.prisma.machine.findMany({
      where: { ownership: 'CUA_368', status: { notIn: ['NGUNG_DUNG', 'DA_TRA'] } },
      select: { id: true, code: true, name: true, machineType: true, brand: true, modelYear: true, status: true, requiresInspection: true, inspections: { select: { expiryDate: true, result: true } } },
      orderBy: { code: 'asc' },
    });
    return rows.map((m) => {
      const insp = inspectionExpiry(m.requiresInspection, m.inspections);
      return { id: m.id, ma: m.code, ten: m.name, loaiMay: m.machineType, hangSanXuat: m.brand, namSanXuat: m.modelYear, trangThai: m.status, canKiemDinh: insp.canKiemDinh, chuaKiemDinh: insp.chuaKiemDinh, hetHanKiemDinh: day(insp.hetHan) };
    });
  }

  /**
   * M17-1b: hợp đồng nhận thầu mà công trình gắn vào. Có `contractId` → hợp đồng đó (phải thuộc dự án nếu có ghi dự án). Không có (undefined)
   * mà có dự án → tự gắn khi dự án có đúng một hợp đồng nhận thầu; nhiều hợp đồng thì phải chọn; không có hợp đồng nào thì nhập tay như cũ.
   * `contractId` = null → không gắn hợp đồng. Mỗi hợp đồng vào kho một lần (trừ chính công trình `selfId`).
   */
  private async resolveLink(projectId: string | null, contractId: string | null | undefined, selfId: string | null): Promise<ContractContext | null> {
    let id = contractId ?? null;
    if (contractId === undefined && projectId) {
      const contracts = await this.prisma.contract.findMany({ where: { projectId, direction: 'NHAN_THAU' }, select: { id: true } });
      if (contracts.length > 1) throw new BadRequestException('Dự án có nhiều hợp đồng nhận thầu; phải chọn hợp đồng (hopDongId).');
      id = contracts[0]?.id ?? null;
    }
    if (!id) return null;
    const ctx = zUuid.safeParse(id).success ? (await loadContractContexts(this.prisma, [id])).get(id) : undefined;
    if (!ctx) throw new BadRequestException('Không tìm thấy hợp đồng nhận thầu.');
    if (projectId && ctx.projectId !== projectId) throw new BadRequestException('Hợp đồng không thuộc dự án đã chọn.');
    const existing = await this.prisma.referenceProject.findUnique({ where: { contractId: id }, select: { id: true, code: true } });
    if (existing && existing.id !== selfId) throw new ConflictException(`Hợp đồng ${ctx.number} đã có trong kho (công trình ${existing.code}).`);
    return ctx;
  }

  /** Gắn hợp đồng thì năm trường số liệu lấy từ M1, M3; gửi kèm các trường đó là lỗi (không gõ lại). */
  private mergeLinked<T extends ReferenceFields>(input: T, link: ContractContext | null): T {
    if (!link) return input;
    const sent = LINKED_FIELDS.filter((f) => input[f] !== undefined);
    if (sent.length) throw new BadRequestException(`Công trình gắn hợp đồng ${link.number} trong phần mềm: giá trị hợp đồng, phần 368, năm khởi công, năm hoàn thành, tình trạng lấy từ hợp đồng và nghiệm thu, không nhập tay (${sent.join(', ')}).`);
    const f = link.facts;
    return { ...input, duAnId: link.projectId, giaTriHopDong: f.giaTriHopDong, giaTriPhan368: f.giaTriPhan368, namKhoiCong: f.namKhoiCong, namHoanThanh: f.namHoanThanh, tinhTrang: f.tinhTrang };
  }

  private async insertReference(me: UserContext, input: ReferenceFields & { ma: string }, link: ContractContext | null, action: string): Promise<ReferenceRowDb> {
    const { hopDongId: _ignored, ...audit } = input;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.referenceProject.create({ data: { ...this.referenceData(input), code: input.ma, contractId: link?.id ?? null, createdById: me.userId } as Prisma.ReferenceProjectUncheckedCreateInput });
        await writeAudit(tx, { entityType: 'ReferenceProject', entityId: created.id, action, projectId: null, userId: me.userId, after: { ...audit, hopDongId: link?.id ?? null, bienBanHoanThanhId: link?.facts.bienBanHoanThanhId ?? null } });
        return created;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        if (String(e.meta?.target ?? '').includes('contractId')) throw new ConflictException('Hợp đồng này đã có trong kho.');
        throw new BadRequestException(`Mã công trình ${input.ma} đã có.`);
      }
      throw e;
    }
  }

  /** Công trình gắn hợp đồng: thay giá trị, năm, tình trạng đã lưu bằng số liệu hiện tại của M1, M3 (phụ lục, nghiệm thu sau này tự cập nhật). */
  private async withLinkedFacts<T extends ReferenceRowDb>(rows: T[]): Promise<T[]> {
    const contexts = await loadContractContexts(this.prisma, rows.flatMap((r) => (r.contractId ? [r.contractId] : [])));
    return rows.map((r) => {
      const c = r.contractId ? contexts.get(r.contractId) : undefined;
      if (!c) return r;
      return { ...r, contractValue: c.facts.giaTriHopDong, shareValue: c.facts.giaTriPhan368, startYear: c.facts.namKhoiCong, completionYear: c.facts.namHoanThanh, status: c.facts.tinhTrang };
    });
  }

  private suggestionView(c: ContractContext, config: CapabilityConfig) {
    return {
      hopDongId: c.id,
      soHopDong: c.number,
      tenHopDong: c.title,
      duAnId: c.projectId,
      maDuAn: c.project.code,
      ngayNghiemThuHoanThanh: day(c.facts.ngayNghiemThuHoanThanh),
      bienBanHoanThanhId: c.facts.bienBanHoanThanhId,
      dienSan: {
        ten: c.project.name,
        chuDauTuId: c.project.investorId,
        tenChuDauTu: c.project.investorName,
        loaiCongTrinh: matchWorkType(c.project.workType, config),
        loaiCongTrinhDuAn: c.project.workType,
        capCongTrinh: c.project.workGrade,
        diaDiem: c.project.location,
        vaiTro: c.facts.vaiTro,
        giaTriHopDong: c.facts.giaTriHopDong,
        giaTriPhan368: c.facts.giaTriPhan368,
        namKhoiCong: c.facts.namKhoiCong,
        namHoanThanh: c.facts.namHoanThanh,
        tinhTrang: c.facts.tinhTrang,
      },
    };
  }

  private async validateReference(input: Partial<z.infer<typeof ReferenceInput>>, whole: boolean) {
    const config = await capabilityConfig(this.prisma);
    if (whole && (input.giaTriHopDong === undefined || input.giaTriPhan368 === undefined || input.tinhTrang === undefined)) {
      throw new BadRequestException('Phải ghi giá trị hợp đồng, giá trị phần 368 và tình trạng (hoặc chọn dự án có hợp đồng nhận thầu để lấy số liệu).');
    }
    if (input.loaiCongTrinh !== undefined && !config.loaiCongTrinh.some((t) => t.ma === input.loaiCongTrinh)) {
      throw new BadRequestException(`Loại công trình "${input.loaiCongTrinh}" không có trong cấu hình nangLuc.loaiCongTrinh.`);
    }
    if (input.chuDauTuId && !(await this.prisma.partner.findUnique({ where: { id: input.chuDauTuId }, select: { id: true } }))) {
      throw new BadRequestException('Không tìm thấy chủ đầu tư trong danh mục đối tác.');
    }
    if (input.duAnId && !(await this.prisma.project.findUnique({ where: { id: input.duAnId }, select: { id: true } }))) {
      throw new BadRequestException('Không tìm thấy dự án.');
    }
    if (input.namKhoiCong && input.namHoanThanh && input.namHoanThanh < input.namKhoiCong) throw new BadRequestException('Năm hoàn thành không được trước năm khởi công.');
    if (whole && input.tinhTrang === 'HOAN_THANH' && input.namHoanThanh == null) throw new BadRequestException('Công trình đã hoàn thành phải ghi năm hoàn thành.');
    if (input.giaTriHopDong !== undefined && input.giaTriPhan368 !== undefined && input.giaTriPhan368 > input.giaTriHopDong) {
      throw new BadRequestException('Giá trị phần 368 không được lớn hơn giá trị hợp đồng.');
    }
  }

  private referenceData(input: Partial<z.infer<typeof ReferenceInput>>) {
    const map: [keyof z.infer<typeof ReferenceInput>, string][] = [
      ['ten', 'name'], ['chuDauTuId', 'investorId'], ['tenChuDauTu', 'investorName'], ['loaiCongTrinh', 'workType'], ['capCongTrinh', 'workGrade'], ['diaDiem', 'location'],
      ['vaiTro', 'role'], ['giaTriHopDong', 'contractValue'], ['giaTriPhan368', 'shareValue'], ['namKhoiCong', 'startYear'], ['namHoanThanh', 'completionYear'],
      ['tinhTrang', 'status'], ['duAnId', 'projectId'], ['ghiChu', 'note'],
    ];
    const data: Record<string, unknown> = {};
    for (const [from, to] of map) if (input[from] !== undefined) data[to] = input[from];
    return data as Prisma.ReferenceProjectUncheckedUpdateInput;
  }

  private async validateCertificate(input: { loai?: string; ngayCap?: Date | null; ngayHetHan?: Date | null }) {
    const config = await capabilityConfig(this.prisma);
    if (input.loai !== undefined && !config.loaiChungChi.some((t) => t.ma === input.loai)) {
      throw new BadRequestException(`Loại chứng chỉ "${input.loai}" không có trong cấu hình nangLuc.loaiChungChi.`);
    }
    if (input.ngayCap && input.ngayHetHan && input.ngayHetHan < input.ngayCap) throw new BadRequestException('Ngày hết hạn không được trước ngày cấp.');
  }

  private certificateData(input: Partial<z.infer<typeof CertificateInput>>) {
    const map: [keyof z.infer<typeof CertificateInput>, string][] = [
      ['loai', 'certType'], ['linhVuc', 'field'], ['hang', 'grade'], ['so', 'number'], ['coQuanCap', 'issuer'], ['ngayCap', 'issuedDate'], ['ngayHetHan', 'expiryDate'], ['ghiChu', 'note'],
    ];
    const data: Record<string, unknown> = {};
    for (const [from, to] of map) if (input[from] !== undefined) data[to] = input[from];
    return data as Prisma.CompanyCertificateUncheckedUpdateInput;
  }

  private async findReference(id: string): Promise<ReferenceRowDb> {
    const row = zUuid.safeParse(id).success ? await this.prisma.referenceProject.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy công trình đã làm.');
    return row;
  }

  private async findFile(id: string): Promise<FileRowDb> {
    const row = zUuid.safeParse(id).success ? await this.prisma.capabilityFile.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy tệp.');
    return row;
  }

  private async ownerExists(type: OwnerType, id: string): Promise<boolean> {
    if (type === 'ReferenceProject') return Boolean(await this.prisma.referenceProject.findUnique({ where: { id }, select: { id: true } }));
    if (type === 'CompanyCertificate') return Boolean(await this.prisma.companyCertificate.findUnique({ where: { id }, select: { id: true } }));
    return Boolean(await this.prisma.financialYear.findUnique({ where: { id }, select: { id: true } }));
  }

  private async readChecked(row: FileRowDb): Promise<Buffer> {
    if (row.storageKey.includes('..') || row.storageKey.startsWith('/')) throw new BadRequestException('Đường dẫn tệp không hợp lệ.');
    let content: Buffer;
    try {
      content = await readFile(join(uploadDir(), row.storageKey));
    } catch {
      throw new NotFoundException(`Không đọc được tệp ${row.fileName} trên máy chủ.`);
    }
    if (sha256(content) !== row.sha256) throw new BadRequestException(`Tệp ${row.fileName} đã bị thay đổi so với lúc tải lên (mã băm không khớp).`);
    return content;
  }

  private async filesOf(ownerType: OwnerType, ids: string[]): Promise<Map<string, FileRowDb[]>> {
    const map = new Map<string, FileRowDb[]>();
    if (!ids.length) return map;
    const rows = await this.prisma.capabilityFile.findMany({ where: { ownerType, ownerId: { in: ids } }, orderBy: { createdAt: 'asc' } });
    for (const r of rows) map.set(r.ownerId, [...(map.get(r.ownerId) ?? []), r]);
    return map;
  }

  private fileView(f: FileRowDb) {
    return { id: f.id, doiTuong: f.ownerType, doiTuongId: f.ownerId, nhom: f.fileGroup, tenTep: f.fileName, loaiTep: f.mimeType, kichThuoc: f.size, sha256: f.sha256, taiLenLuc: f.createdAt };
  }

  private referenceView(r: ReferenceRowDb, files: FileRowDb[]) {
    return {
      id: r.id,
      ma: r.code,
      ten: r.name,
      chuDauTuId: r.investorId,
      chuDauTu: r.investorName,
      loaiCongTrinh: r.workType,
      capCongTrinh: r.workGrade,
      diaDiem: r.location,
      vaiTro: r.role,
      giaTriHopDong: r.contractValue,
      giaTriPhan368: r.shareValue,
      namKhoiCong: r.startYear,
      namHoanThanh: r.completionYear,
      tinhTrang: r.status,
      duAnId: r.projectId,
      hopDongId: r.contractId,
      /** HOP_DONG: giá trị, năm, tình trạng lấy từ M1, M3 (M17-1b); NHAP_TAY: người lập nhập. */
      nguonSoLieu: r.contractId ? 'HOP_DONG' : 'NHAP_TAY',
      duocDung: r.usableForBid,
      nguoiChoPhepId: r.usableById,
      choPhepLuc: r.usableAt,
      ghiChuHanChe: r.usableNote,
      ghiChu: r.note,
      tep: files.map((f) => this.fileView(f)),
    };
  }

  private certificateView(c: CertificateRowDb, files: FileRowDb[]) {
    return { id: c.id, loai: c.certType, linhVuc: c.field, hang: c.grade, so: c.number, coQuanCap: c.issuer, ngayCap: day(c.issuedDate), ngayHetHan: day(c.expiryDate), ghiChu: c.note, dangDung: c.active, tep: files.map((f) => this.fileView(f)) };
  }

  private financialView(f: Awaited<ReturnType<PrismaService['financialYear']['findUniqueOrThrow']>>, files: FileRowDb[]) {
    return {
      id: f.id,
      nam: f.year,
      daKiemToan: f.audited,
      doanhThu: f.revenue,
      loiNhuanSauThue: f.profitAfterTax,
      tongTaiSan: f.totalAssets,
      noPhaiTra: f.liabilities,
      vonChuSoHuu: f.equity,
      taiSanNganHan: f.currentAssets,
      noNganHan: f.currentLiabilities,
      ghiChu: f.note,
      tep: files.map((x) => this.fileView(x)),
    };
  }

  private personView(p: PersonSummary, at: Date) {
    return { ten: p.ten, vaiTro: p.vaiTro, soDuAn: p.soDuAn, linhVuc: p.linhVuc, hang: p.hang, hetHan: day(p.hetHan), coChungChi: p.coChungChi, conHan: p.hetHan === null || p.hetHan.getTime() >= at.getTime(), nhanVienId: p.nhanVienId ?? null, hoSo: p.hoSo ?? null };
  }
}

const ROLE_LABELS: Record<string, string> = { THAU_CHINH: 'Thầu chính', THANH_VIEN_LIEN_DANH: 'Thành viên liên danh', THAU_PHU: 'Thầu phụ' };
