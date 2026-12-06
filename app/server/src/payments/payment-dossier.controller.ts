// M4-3 (docs/43 mục 2, 3, 5; PL-03, PL-04 chưa đối chiếu bản gốc): bộ hồ sơ của kỳ thanh toán theo danh mục cấu hình, bản in
// và xuất Excel theo định nghĩa cột cấu hình, đối chiếu kỳ thầu phụ với khối lượng chủ đầu tư nghiệm thu.
// Mọi đường ra đều qua lớp che trường (docs/40 mục 5): người không có quyền xem đơn giá giao thầu thì bản in, tệp Excel của
// kỳ thầu phụ không có đơn giá, thành tiền, số tổng (bài 9).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Put, StreamableFile } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { countsAsAccepted } from '../acceptance/acceptance-calc.js';
import { recordQuantities } from '../acceptance/acceptance-queries.js';
import { outputContextFor, toOutput } from '../access/redaction.js';
import { can, type UserContext } from '../access/user-context.js';
import { registerAttachable } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { sumByLine } from '../diary/diary-progress.js';
import type { Prisma } from '../generated/prisma/client.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { parseQuantity, roundingRuleOf, sumMoney, type Money } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  applicableItems, buildExportTable, COLUMN_SOURCES, DEFAULT_DOSSIER_CONFIG, DEFAULT_FORMS_CONFIG, DOSSIER_SETTING_KEY, dossierRows, FORM_STATUS, FORMS_SETTING_KEY, HIDDEN_TEXT, parseDossierState,
  REQUEST_SOURCES, subcontractCheck, type ColumnSource, type DossierConfig, type ExportCell, type ExportLine, type ExportTable, type FormsConfig, type RequestSource,
} from './payment-dossier.js';
import { changeAmountsOf, loadPeriodChangeAmounts } from './payment-changes.js';
import { periodOr404, periodView } from './payments.controller.js';

// Tệp của bộ hồ sơ đính vào kỳ thanh toán; người lập kỳ là người đính kèm.
registerAttachable('PaymentPeriod', 'THANH_TOAN_LAP', async (s, id) => (await s.paymentPeriod.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null);

const zCode = z.string().trim().regex(/^[A-Za-z0-9_]+$/, 'Mã chỉ gồm chữ không dấu, số và dấu gạch dưới.').max(60);
const PRICE_TYPES = ['TRON_GOI', 'DON_GIA_CO_DINH', 'DON_GIA_DIEU_CHINH', 'THEO_THOI_GIAN'] as const;
const FUNDING_SOURCES = ['DAU_TU_CONG', 'PPP', 'TU_NHAN', 'HON_HOP'] as const;
const DossierConfigInput = z.object({
  taiLieu: z
    .array(
      z.object({
        ma: zCode,
        ten: z.string().trim().min(1).max(300),
        batBuoc: z.boolean(),
        nguon: z.enum(['PHAN_MEM', 'TEP']),
        loaiGia: z.array(z.enum(PRICE_TYPES)).optional(),
        nguonVon: z.array(z.enum(FUNDING_SOURCES)).optional(),
        chieu: z.array(z.enum(['NHAN_THAU', 'GIAO_THAU'])).optional(),
        dieuKien: z.enum(['CO_PHAT_SINH', 'CO_DIEU_CHINH_GIA']).optional(),
      }),
    )
    .min(1)
    .max(100),
});
const FormsConfigInput = z.object({
  bangGiaTri: z.object({
    ten: z.string().trim().min(1).max(300),
    cot: z.array(z.object({ ma: zCode, tieuDe: z.string().trim().min(1).max(200), nguon: z.enum(Object.keys(COLUMN_SOURCES) as [ColumnSource, ...ColumnSource[]]), rong: z.number().int().min(4).max(80).optional() })).min(1).max(40),
  }),
  giayDeNghi: z.object({
    ten: z.string().trim().min(1).max(300),
    dong: z.array(z.object({ ma: zCode, nhan: z.string().trim().min(1).max(200), nguon: z.enum(Object.keys(REQUEST_SOURCES) as [RequestSource, ...RequestSource[]]) })).min(1).max(40),
  }),
});
const DossierEntryInput = z.object({ tepId: zUuid.nullable().optional(), khongApDung: z.boolean().optional(), ghiChu: z.string().trim().max(500).nullable().optional() });

const unique = (codes: string[]) => new Set(codes).size === codes.length;

/** Danh mục hồ sơ đang dùng: cấu hình chung (AppSetting); chưa cấu hình hoặc cấu hình hỏng thì dùng bộ mặc định CHUA-DOI-CHIEU. */
export async function dossierConfig(prisma: PrismaService): Promise<DossierConfig> {
  const value = (await prisma.appSetting.findUnique({ where: { key: DOSSIER_SETTING_KEY } }))?.value as Partial<DossierConfig> | undefined;
  const parsed = DossierConfigInput.safeParse(value);
  return parsed.success ? { phienBan: typeof value?.phienBan === 'number' ? value.phienBan : 1, trangThaiDoiChieu: FORM_STATUS, taiLieu: parsed.data.taiLieu } : DEFAULT_DOSSIER_CONFIG;
}

export async function formsConfig(prisma: PrismaService): Promise<FormsConfig> {
  const value = (await prisma.appSetting.findUnique({ where: { key: FORMS_SETTING_KEY } }))?.value as Partial<FormsConfig> | undefined;
  const parsed = FormsConfigInput.safeParse(value);
  return parsed.success ? { phienBan: typeof value?.phienBan === 'number' ? value.phienBan : 1, trangThaiDoiChieu: FORM_STATUS, ...parsed.data } : DEFAULT_FORMS_CONFIG;
}

const scaled = (quantity: { toFixed(digits: number): string }) => parseQuantity(quantity.toFixed(4)) ?? 0n;

function excelValue(cell: ExportCell): string | number {
  if (cell.loai === 'TRONG') return '';
  if (cell.loai === 'CHE') return HIDDEN_TEXT;
  if (cell.loai === 'CHU') return cell.giaTri;
  // Tiền là số nguyên đồng: ghi dạng số khi nằm trong khoảng số nguyên chính xác của Excel, lớn hơn thì ghi dạng chữ để không
  // mất đồng nào. Khối lượng có tối đa 4 chữ số lẻ.
  const n = Number(cell.giaTri);
  return Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER ? n : cell.giaTri;
}

/** Bộ hồ sơ của một kỳ thanh toán: tài liệu áp dụng, đủ/thiếu (M4-3). M32-2c: khung duyệt song song dùng lại (số liệu đọc sẵn HO_SO_THANH_TOAN). */
export async function loadPeriodDossier(prisma: PrismaService, scoped: ScopedPrisma, period: Awaited<ReturnType<typeof periodOr404>>) {
  const contract = await getContractOr404(scoped, period.contractId);
  const parts = await scoped.contractPart.findMany({ where: { contractId: contract.id }, select: { priceType: true } });
  const project = await scoped.project.findUnique({ where: { id: contract.projectId }, select: { fundingSource: true } });
  const config = await dossierConfig(prisma);
  // M11-4: kỳ có phát sinh, điều chỉnh giá theo thay đổi hợp đồng cũng đòi văn bản duyệt tương ứng trong bộ hồ sơ.
  const byChange = changeAmountsOf(await loadPeriodChangeAmounts(scoped, contract.id, [period], roundingRuleOf(contract)), period.id);
  const items = applicableItems(config, {
    priceTypes: [...new Set(parts.map((p) => p.priceType))],
    fundingSource: contract.regimeFundingSource ?? project?.fundingSource ?? null,
    direction: contract.direction,
    hasVariation: period.variationAmount !== 0n || byChange.phatSinh.length > 0,
    hasPriceAdjustment: period.priceAdjustmentAmount !== 0n || byChange.chenhDonGia.length + byChange.dieuChinhSoTien.length + byChange.dieuChinhKyTruoc.length > 0,
  });
  const files = await scoped.attachment.findMany({ where: { entityType: 'PaymentPeriod', entityId: period.id }, select: { id: true, fileName: true, sha256: true, createdAt: true }, orderBy: { createdAt: 'asc' } });
  const rows = dossierRows(items, parseDossierState(period.dossier), new Set(files.map((f) => f.id)));
  return {
    kyId: period.id,
    danhMuc: { phienBan: config.phienBan, trangThaiDoiChieu: config.trangThaiDoiChieu },
    taiLieu: rows.taiLieu.map((t) => ({ ...t, tep: files.find((f) => f.id === t.tepId) ?? null })),
    du: rows.du,
    thieu: rows.thieu,
    // Tệp đã tải lên cho kỳ nhưng chưa gắn vào tài liệu nào.
    tepChuaGan: files.filter((f) => !rows.taiLieu.some((t) => t.tepId === f.id)),
    ghiChuPhapLy: 'Danh mục hồ sơ là cấu hình, chưa đối chiếu với văn bản gốc (PL-03, CHUA-DOI-CHIEU). Thiếu tài liệu chỉ hiển thị, không chặn luồng duyệt.',
  };
}

@Controller()
export class PaymentDossierController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  // ---------------------------------------------------------------- Cấu hình (PL-03, PL-04): danh mục hồ sơ, định nghĩa biểu mẫu

  @Get('cau-hinh/thanh-toan/ho-so')
  getDossierConfig() {
    return dossierConfig(this.prisma);
  }

  @Put('cau-hinh/thanh-toan/ho-so')
  async setDossierConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được danh mục hồ sơ thanh toán.');
    const input = parseInput(DossierConfigInput, body);
    if (!unique(input.taiLieu.map((t) => t.ma))) throw new BadRequestException('Mã tài liệu bị trùng.');
    const before = await dossierConfig(this.prisma);
    // Mỗi lần sửa tăng số phiên bản; bản trước nằm trong lịch sử thay đổi. Trạng thái đối chiếu không tự đổi được ở đây.
    const next: DossierConfig = { phienBan: before.phienBan + 1, trangThaiDoiChieu: FORM_STATUS, taiLieu: input.taiLieu };
    await this.prisma.appSetting.upsert({ where: { key: DOSSIER_SETTING_KEY }, create: { key: DOSSIER_SETTING_KEY, value: next as unknown as Prisma.InputJsonValue }, update: { value: next as unknown as Prisma.InputJsonValue } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: DOSSIER_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: next });
    return next;
  }

  @Get('cau-hinh/thanh-toan/bieu-mau')
  async getFormsConfig() {
    return { ...(await formsConfig(this.prisma)), nguonCot: COLUMN_SOURCES, nguonDong: REQUEST_SOURCES };
  }

  @Put('cau-hinh/thanh-toan/bieu-mau')
  async setFormsConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được định nghĩa biểu mẫu thanh toán.');
    const input = parseInput(FormsConfigInput, body);
    if (!unique(input.bangGiaTri.cot.map((c) => c.ma)) || !unique(input.giayDeNghi.dong.map((d) => d.ma))) throw new BadRequestException('Mã cột hoặc mã dòng bị trùng.');
    const before = await formsConfig(this.prisma);
    const next: FormsConfig = { phienBan: before.phienBan + 1, trangThaiDoiChieu: FORM_STATUS, ...input };
    await this.prisma.appSetting.upsert({ where: { key: FORMS_SETTING_KEY }, create: { key: FORMS_SETTING_KEY, value: next as unknown as Prisma.InputJsonValue }, update: { value: next as unknown as Prisma.InputJsonValue } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: FORMS_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: next });
    return next;
  }

  // ---------------------------------------------------------------- Bộ hồ sơ của kỳ

  /** Bộ hồ sơ của kỳ theo danh mục áp cho hợp đồng (loại giá, nguồn vốn, chiều): từng tài liệu đủ hay thiếu. */
  @Get('thanh-toan/ky/:id/ho-so')
  async dossier(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    return this.dossierOf(scoped, await periodOr404(scoped, id));
  }

  /** Gắn tệp đã tải lên (đối tượng `PaymentPeriod`) vào một tài liệu của bộ hồ sơ, hoặc ghi "không áp dụng" kèm lý do. */
  @Put('thanh-toan/ky/:id/ho-so/:ma')
  async setDossierItem(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('ma') code: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const period = await periodOr404(scoped, id);
    requirePermission(me, 'THANH_TOAN_LAP', period.projectId);
    if (period.status === 'DA_CHOT' || period.status === 'HUY') throw new ConflictException('Kỳ thanh toán đã chốt hoặc đã hủy nên không sửa bộ hồ sơ được.');
    const input = parseInput(DossierEntryInput, body);
    const current = await this.dossierOf(scoped, period);
    const item = current.taiLieu.find((t) => t.ma === code);
    if (!item) throw new NotFoundException('Tài liệu không thuộc bộ hồ sơ của kỳ này.');
    if (item.nguon === 'PHAN_MEM') throw new BadRequestException('Tài liệu này do phần mềm xuất, không cần đính kèm.');
    const state = parseDossierState(period.dossier);
    const before = state[code] ?? null;
    const tepId = input.tepId === undefined ? (before?.tepId ?? null) : input.tepId;
    const khongApDung = input.khongApDung ?? before?.khongApDung ?? false;
    const ghiChu = input.ghiChu === undefined ? (before?.ghiChu ?? null) : input.ghiChu || null;
    if (tepId && !(await scoped.attachment.findFirst({ where: { id: tepId, entityType: 'PaymentPeriod', entityId: period.id }, select: { id: true } }))) {
      throw new BadRequestException('Tệp phải được tải lên cho chính kỳ thanh toán này trước khi gắn vào bộ hồ sơ.');
    }
    if (khongApDung && item.batBuoc && !ghiChu) throw new BadRequestException('Tài liệu bắt buộc mà ghi "không áp dụng" thì phải ghi lý do.');
    state[code] = { tepId, khongApDung, ghiChu, capNhatBoi: me.userId, capNhatLuc: new Date().toISOString() };
    await scoped.$transaction(async (tx) => {
      await tx.paymentPeriod.update({ where: { id: period.id }, data: { dossier: state as unknown as Prisma.InputJsonValue } });
      await writeAudit(tx, { entityType: 'PaymentPeriod', entityId: period.id, action: 'SUA_HO_SO', projectId: period.projectId, userId: me.userId, before: { ma: code, ...before }, after: { ma: code, ...state[code] } });
    });
    return this.dossierOf(scoped, await periodOr404(scoped, id));
  }

  // ---------------------------------------------------------------- Bản in, xuất Excel (PL-04)

  /** Dữ liệu bản in: bảng giá trị khối lượng theo định nghĩa cột cấu hình và giấy đề nghị thanh toán. */
  @Get('thanh-toan/ky/:id/ban-in')
  printModel(@CurrentUser() me: UserContext, @Param('id') id: string) {
    return this.exportModel(me, id);
  }

  @Get('thanh-toan/ky/:id/xuat-excel')
  async exportExcel(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    const model = await this.exportModel(me, id);
    const workbook = new ExcelJS.Workbook();
    const ws = workbook.addWorksheet('Bảng giá trị khối lượng');
    ws.addRow([model.bieuMau.bangGiaTri]).font = { bold: true, size: 13 };
    ws.addRow([`Hợp đồng ${model.hopDong.so} — kỳ ${model.ky.so} (từ ${model.ky.tuNgay} đến ${model.ky.denNgay})`]);
    ws.addRow([`Bên giao: ${model.hopDong.benGiao} — Bên nhận: ${model.hopDong.benNhan}`]);
    ws.addRow([model.ghiChuDoiChieu]).font = { italic: true };
    ws.addRow([]);
    ws.addRow(model.bang.cot.map((c) => c.tieuDe)).font = { bold: true };
    const write = (cells: ExportCell[], bold = false) => {
      const row = ws.addRow(cells.map(excelValue));
      if (bold) row.font = { bold: true };
      cells.forEach((cell, i) => {
        if (cell.loai === 'TIEN') row.getCell(i + 1).numFmt = '#,##0';
        if (cell.loai === 'KHOI_LUONG') row.getCell(i + 1).numFmt = '#,##0.####';
      });
    };
    model.bang.dong.forEach((cells) => write(cells));
    write(model.bang.tong, true);
    model.bang.cot.forEach((c, i) => {
      ws.getColumn(i + 1).width = c.rong;
    });

    const request = workbook.addWorksheet('Giấy đề nghị');
    request.addRow([model.bieuMau.giayDeNghi]).font = { bold: true, size: 13 };
    request.addRow([`Hợp đồng ${model.hopDong.so} — kỳ ${model.ky.so}`]);
    request.addRow([model.ghiChuDoiChieu]).font = { italic: true };
    request.addRow([]);
    if (model.giayDeNghi) {
      for (const line of model.giayDeNghi) {
        const row = request.addRow([line.nhan, excelValue({ loai: 'TIEN', giaTri: line.soTien })]);
        row.getCell(2).numFmt = '#,##0';
      }
    } else {
      request.addRow([model.daCheDonGia ? `Số tiền của kỳ: ${HIDDEN_TEXT}` : 'Kỳ đã hủy, không có tổng hợp.']);
    }
    request.getColumn(1).width = 48;
    request.getColumn(2).width = 24;

    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="thanh-toan-${encodeURIComponent(model.hopDong.so)}-ky-${model.ky.so}.xlsx"`,
    });
  }

  // ---------------------------------------------------------------- Kỳ thầu phụ

  /**
   * Kỳ của hợp đồng giao thầu: lũy kế khối lượng đã đưa vào kỳ thanh toán cho thầu phụ (mọi hợp đồng giao thầu của cùng hợp
   * đồng cha, đến ngày cuối kỳ này) so với khối lượng của 368 đã được chủ đầu tư nghiệm thu trên dòng cha. Vượt thì CẢNH BÁO,
   * không chặn. Chỉ có khối lượng, không có đơn giá.
   */
  @Get('thanh-toan/ky/:id/doi-chieu-thau-phu')
  async subcontractCheck(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const period = await periodOr404(scoped, id);
    const contract = await getContractOr404(scoped, period.contractId);
    if (contract.direction !== 'GIAO_THAU' || !contract.parentContractId) return { apDung: false, dong: [], canhBao: [] };
    const siblings = await scoped.contract.findMany({ where: { parentContractId: contract.parentContractId, direction: 'GIAO_THAU' }, select: { id: true } });
    const ids = siblings.map((c) => c.id);
    // Dòng giao thầu → dòng của hợp đồng cha (SUB-01). Dòng không trỏ về dòng cha thì không đối chiếu được.
    const links = await scoped.boqLine.findMany({ where: { contractId: { in: ids }, parentLineKey: { not: null } }, select: { contractId: true, lineKey: true, parentLineKey: true } });
    const parentOf = new Map(links.map((l) => [`${l.contractId}:${l.lineKey}`, l.parentLineKey as string]));
    const paidLines = await scoped.paymentLine.findMany({
      where: { contractId: { in: ids }, period: { status: { not: 'HUY' }, toDate: { lte: period.toDate } } },
      select: { contractId: true, boqLineKey: true, quantity: true },
    });
    const paid = sumByLine(paidLines.flatMap((l) => {
      const parentKey = parentOf.get(`${l.contractId}:${l.boqLineKey}`);
      return parentKey ? [{ lineKey: parentKey, quantity: scaled(l.quantity) }] : [];
    }));
    const accepted = sumByLine(await recordQuantities(scoped, contract.parentContractId, period.toDate, countsAsAccepted));
    const parentLines = await scoped.boqLine.findMany({ where: { contractId: contract.parentContractId, lineKey: { in: [...paid.keys()] } }, select: { lineKey: true, description: true }, orderBy: { createdAt: 'desc' } });
    const descriptions = new Map(parentLines.map((l) => [l.lineKey, l.description]));
    return { apDung: true, ...subcontractCheck(paid, accepted, (key) => descriptions.get(key) ?? 'Dòng của hợp đồng nhận thầu') };
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private dossierOf(scoped: ScopedPrisma, period: Awaited<ReturnType<typeof periodOr404>>) {
    return loadPeriodDossier(this.prisma, scoped, period);
  }

  /**
   * Bảng giá trị khối lượng và giấy đề nghị của một kỳ, đã che theo quyền. Số tổng lấy từ số tổng của hệ thống (không cộng lại
   * trong tệp), nên tổng trong tệp luôn bằng tổng trên hệ thống (bài 8).
   */
  private async exportModel(me: UserContext, id: string) {
    const scoped = this.prisma.forUser(me);
    const period = await periodOr404(scoped, id);
    const contract = await getContractOr404(scoped, period.contractId);
    const view = await periodView(scoped, this.rules, me, contract, period.id);
    const forms = await formsConfig(this.prisma);
    // Che trường theo quyền TRƯỚC khi dựng bảng: cùng hàm toOutput như API (docs/40 mục 5).
    const lines = toOutput(view.dong, outputContextFor(me)) as ExportLine[];
    const totals: Partial<Record<ColumnSource, Money>> | null = view.tong
      ? { GIA_TRI_HOP_DONG: sumMoney(view.dong.map((r) => r.lineValue)), TT_KY_TRUOC: view.tong.luyKeKyTruoc, TT_KY_NAY: view.tong.giaTriKyNay, TT_LUY_KE: view.tong.luyKeDenKyNay }
      : null;
    const bang: ExportTable = buildExportTable(forms.bangGiaTri.cot, lines, totals);
    const s = view.tongHop;
    const amounts: Record<RequestSource, Money> | null = s
      ? {
          GIA_TRI_THUC_HIEN: s.giaTriThucHien, PHAT_SINH: s.phatSinhDaDuyet, DIEU_CHINH_GIA: s.dieuChinhGia, GIA_TRI_KY: s.giaTriKy, THUE_GTGT: s.thueGtgt, GIA_TRI_SAU_THUE: s.giaTriSauThue,
          THU_HOI_TAM_UNG: s.tamUng.thuHoi, GIU_LAI: s.giuLai.giuLai, KHAU_TRU_KHAC: s.tongKhauTruKhac, GIA_TRI_DE_NGHI: s.giaTriDeNghi, LUY_KE_DE_NGHI: s.luyKe.deNghiDenKyNay,
        }
      : null;
    const parties = await scoped.contract.findUnique({ where: { id: contract.id }, select: { partyA: { select: { name: true } }, partyB: { select: { name: true } } } });
    const day = (d: Date) => d.toISOString().slice(0, 10);
    return {
      bieuMau: { phienBan: forms.phienBan, trangThaiDoiChieu: forms.trangThaiDoiChieu, bangGiaTri: forms.bangGiaTri.ten, giayDeNghi: forms.giayDeNghi.ten },
      ghiChuDoiChieu: `Bố cục theo cấu hình của phần mềm (phiên bản ${forms.phienBan}), chưa đối chiếu với mẫu nhà nước (${forms.trangThaiDoiChieu}).`,
      hopDong: { id: contract.id, so: contract.number, chieu: contract.direction, benGiao: parties?.partyA.name ?? '', benNhan: parties?.partyB.name ?? '' },
      ky: { id: period.id, so: period.periodNo, tuNgay: day(period.fromDate), denNgay: day(period.toDate), trangThai: period.status },
      bang,
      giayDeNghi: amounts ? forms.giayDeNghi.dong.map((d) => ({ ma: d.ma, nhan: d.nhan, soTien: amounts[d.nguon].toString() })) : null,
      ...(view.tong ? {} : { daCheDonGia: true }),
    };
  }
}
