// M5-3 (docs/44 mục 3, 5): xuất, nhập dữ liệu dòng tiền của một hợp đồng qua lớp kết nối kế toán (mặc định: tệp Excel), và dự
// báo dòng tiền theo hạn thanh toán.
// - Xuất: sổ hóa đơn, sổ thu chi, công nợ. Cần quyền xem dòng tiền; hợp đồng giao thầu cần thêm quyền xem đơn giá giao thầu.
// - Nhập: đọc thử trước (không ghi gì), có lỗi ở bất kỳ dòng nào thì không ghi dòng nào. Chỉ nhập hóa đơn gốc và lần thu chi
//   chưa phân bổ; dòng đã có trên sổ (trùng ký hiệu + số, hoặc trùng ngày + số tiền + chứng từ) được bỏ qua, không ghi trùng.
//   Mỗi dòng ghi qua đúng luồng nhập tay nên có đủ kiểm tra, cảnh báo PL-10 và lưu vết.
// - Dự báo: phần của 368 với khoản phải thu, cả khoản với khoản phải trả; chỉ dự án người gọi có quyền xem dòng tiền.
import { BadRequestException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import { can, inProjectSet, projectsWith, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { UnsupportedFileError } from '../boq/excel.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { accountingConnector, type AccountingImport } from './accounting-connector.js';
import { CashController } from './cash.controller.js';
import { cashflowContract, entryView, loadLedger } from './cashflow-queries.js';
import { cashflowConfig, contractDebt } from './debt-queries.js';
import { DEFAULT_FORECAST_DAYS, forecast, type ForecastInput } from './forecast.js';
import { InvoicesController } from './invoices.controller.js';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const zForecastDays = z.coerce.number().int().min(7).max(366);
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

interface UploadedFileLike {
  buffer: Buffer;
  originalname: string;
}

@Controller()
export class AccountingController {
  private readonly invoices: InvoicesController;
  private readonly cash: CashController;

  constructor(
    private readonly prisma: PrismaService,
    rules: LegalRulesService,
  ) {
    // Nhập từ tệp đi qua đúng luồng nhập tay (cùng kiểm tra, cùng lưu vết).
    this.invoices = new InvoicesController(prisma, rules);
    this.cash = new CashController(prisma);
  }

  /** Kết nối kế toán đang dùng (để màn hình ghi rõ dữ liệu có được gửi ra ngoài hay không). */
  @Get('cau-hinh/ket-noi-ke-toan')
  connector() {
    const c = accountingConnector();
    return { ma: c.ma, ten: c.ten, goiRaNgoai: c.goiRaNgoai };
  }

  @Get('hop-dong/:id/dong-tien/xuat-excel')
  async exportExcel(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    const scoped = this.prisma.forUser(me);
    const contract = await cashflowContract(scoped, me, id, 'DONG_TIEN_XEM');
    const ledger = await loadLedger(scoped, contract.id);
    const at = today();
    const debt = await contractDebt(scoped, this.prisma, contract, await cashflowConfig(this.prisma), at);
    const partnerIds = [...new Set([...ledger.invoices.map((i) => i.partnerId), ...ledger.entries.map((e) => e.partnerId)])];
    const partners = new Map((await this.prisma.partner.findMany({ where: { id: { in: partnerIds } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    const numberOf = new Map(ledger.invoices.map((i) => [i.id, i.number]));
    const periodNo = new Map(ledger.periodRows.map((p) => [p.id, p.periodNo]));
    const file = await accountingConnector().export({
      soHopDong: contract.number,
      ngayXuat: iso(at)!,
      hoaDon: ledger.invoices.map((i) => ({
        kyHieu: i.series, so: i.number, ngay: iso(i.date)!, loai: i.kind, doiTac: partners.get(i.partnerId) ?? null, giaTriTruocThue: i.amountBeforeTax, thueSuatPhanVan: i.vatRateBp, thue: i.vatAmount, tong: i.totalAmount,
        trangThai: i.cancelledAt ? 'DA_HUY' : i.replacedById ? 'BI_THAY_THE' : 'HIEU_LUC', soHoaDonGoc: i.originalInvoiceId ? (numberOf.get(i.originalInvoiceId) ?? null) : null, ky: i.paymentPeriodId ? (periodNo.get(i.paymentPeriodId) ?? null) : null, ghiChu: i.note,
      })),
      thuChi: ledger.entries.map(entryView).map((e) => ({ ngay: iso(e.date)!, chieu: e.direction, soTien: e.amount, chungTu: e.documentRef, doiTac: partners.get(e.partnerId) ?? null, daPhanBo: e.daPhanBo, chuaPhanBo: e.chuaPhanBo, trangThai: e.trangThai, ghiChu: e.note })),
      congNo: debt.khoan.map((k) => ({ khoan: k.nhan, giaTri: k.giaTri, dieuChinhHoaDon: k.dieuChinhHoaDon, daThuChi: k.daThuChi, conLai: k.conLai, conLai368: k.conLai368, hanThanhToan: iso(k.hanThanhToan), nhomTuoi: k.nhomTuoi, soNgayQuaHan: k.soNgayQuaHan })),
    });
    await writeAudit(scoped, { entityType: 'Contract', entityId: contract.id, action: 'XUAT_DONG_TIEN', projectId: contract.projectId, userId: me.userId, after: { ketNoi: accountingConnector().ma, soHoaDon: ledger.invoices.length, soThuChi: ledger.entries.length } });
    return new StreamableFile(file.content, { type: file.mimeType, disposition: `attachment; filename="${file.fileName}"` });
  }

  /** Nhập hóa đơn gốc và lần thu chi từ tệp. Mặc định chỉ ĐỌC THỬ; thêm `?ghi=1` để ghi. Có lỗi thì không ghi dòng nào. */
  @Post('hop-dong/:id/dong-tien/nhap-excel')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  async importExcel(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedFileLike | undefined, @Query('ghi') ghi?: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await cashflowContract(scoped, me, id, 'DONG_TIEN_SUA');
    if (!file?.buffer?.length) throw new BadRequestException('Chưa chọn tệp Excel (trường "tep").');
    let parsed: AccountingImport;
    try {
      parsed = await accountingConnector().import(file.buffer);
    } catch (error) {
      if (error instanceof UnsupportedFileError) throw new BadRequestException(error.message);
      throw error;
    }
    const ledger = await loadLedger(scoped, contract.id);
    const haveInvoice = new Set(ledger.invoices.map((i) => `${i.series}|${i.number}`));
    const haveCash = new Set(ledger.liveEntries.map((e) => `${iso(e.date)}|${e.amount}|${e.documentRef}`));
    const invoices = parsed.hoaDon.map((i) => ({ ...i, daCo: haveInvoice.has(`${i.kyHieu}|${i.so}`) }));
    const entries = parsed.thuChi.map((c) => ({ ...c, daCo: haveCash.has(`${c.ngay}|${c.soTien}|${c.chungTu}`) }));
    const preview = {
      tep: file.originalname,
      loi: parsed.loi,
      hoaDon: invoices,
      thuChi: entries,
      tom: { hoaDonMoi: invoices.filter((i) => !i.daCo).length, hoaDonDaCo: invoices.filter((i) => i.daCo).length, thuChiMoi: entries.filter((c) => !c.daCo).length, thuChiDaCo: entries.filter((c) => c.daCo).length },
    };
    if (ghi !== '1') return { ...preview, daGhi: false };
    if (parsed.loi.length) throw new BadRequestException({ message: 'Tệp còn lỗi nên chưa ghi dòng nào.', chiTiet: parsed.loi });
    const written = { hoaDon: 0, thuChi: 0 };
    const warnings: string[] = [];
    try {
      for (const i of invoices.filter((x) => !x.daCo)) {
        const created = await this.invoices.create(me, contract.id, { so: i.so, kyHieu: i.kyHieu, ngay: i.ngay, giaTriTruocThue: i.giaTriTruocThue.toString(), thueSuatPhanVan: i.thueSuatPhanVan, ...(i.thue === null ? {} : { thue: i.thue.toString() }), ghiChu: i.ghiChu });
        warnings.push(...created.canhBao.map((w) => `Hóa đơn ${i.kyHieu} số ${i.so}: ${w}`));
        written.hoaDon += 1;
      }
      for (const c of entries.filter((x) => !x.daCo)) {
        await this.cash.create(me, contract.id, { ngay: c.ngay, soTien: c.soTien.toString(), chungTu: c.chungTu, ghiChu: c.ghiChu });
        written.thuChi += 1;
      }
    } catch (error) {
      // Dòng lỗi giữa chừng (hiếm: trùng với dữ liệu vừa được người khác ghi): báo rõ đã ghi được bao nhiêu để nhập lại phần còn lại.
      const reason = error instanceof Error ? error.message : 'Lỗi không xác định.';
      throw new BadRequestException({ message: `Dừng giữa chừng: đã ghi ${written.hoaDon} hóa đơn, ${written.thuChi} lần thu chi. Nhập lại tệp để ghi phần còn lại (dòng đã ghi sẽ được bỏ qua).`, chiTiet: [reason] });
    }
    await writeAudit(scoped, { entityType: 'Contract', entityId: contract.id, action: 'NHAP_DONG_TIEN', projectId: contract.projectId, userId: me.userId, after: { tep: file.originalname, ...written } });
    return { ...preview, daGhi: true, daGhiHoaDon: written.hoaDon, daGhiThuChi: written.thuChi, canhBao: warnings };
  }

  // ---------------------------------------------------------------- Dự báo dòng tiền

  @Get('du-an/:projectId/dong-tien/du-bao')
  async forecastProject(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay?: string, @Query('soNgay') soNgay?: string) {
    const scoped = this.prisma.forUser(me);
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    if (!can(me, 'DONG_TIEN_XEM', projectId)) throw new ForbiddenException('Bạn không có quyền xem dòng tiền của dự án này (cần quyền DONG_TIEN_XEM).');
    return this.forecastFor(scoped, me, { projectId }, ngay, soNgay);
  }

  @Get('dong-tien/du-bao')
  async forecastCompany(@CurrentUser() me: UserContext, @Query('ngay') ngay?: string, @Query('soNgay') soNgay?: string) {
    const allowed = projectsWith(me, 'DONG_TIEN_XEM');
    if (allowed !== 'ALL' && allowed.size === 0) throw new ForbiddenException('Bạn không có quyền xem dòng tiền (cần quyền DONG_TIEN_XEM).');
    return this.forecastFor(this.prisma.forUser(me), me, allowed === 'ALL' ? {} : { projectId: { in: [...allowed] } }, ngay, soNgay);
  }

  private async forecastFor(scoped: ScopedPrisma, me: UserContext, where: { projectId?: string | { in: string[] } }, ngay?: string, soNgay?: string) {
    const at = ngay ? parseInput(zDate, ngay) : today();
    const days = soNgay ? parseInput(zForecastDays, soNgay) : DEFAULT_FORECAST_DAYS;
    const config = await cashflowConfig(this.prisma);
    const out = outputContextFor(me);
    const allowed = projectsWith(me, 'DONG_TIEN_XEM');
    const contracts = await scoped.contract.findMany({ where, orderBy: { signedDate: 'asc' } });
    const items: (ForecastInput & { hopDong: string; khoan: string })[] = [];
    for (const contract of contracts) {
      if (!inProjectSet(allowed, contract.projectId) || !canSeeContractPriceTotals(out, contract)) continue;
      const debt = await contractDebt(scoped, this.prisma, contract, config, at);
      for (const k of debt.khoan) {
        // Phải thu: chỉ phần của 368 trong liên danh. Phải trả thầu phụ: cả khoản.
        const amount = debt.loaiCongNo === 'PHAI_THU' ? k.conLai368 : k.conLai;
        if (amount > 0n) items.push({ loai: debt.loaiCongNo === 'PHAI_THU' ? 'THU' : 'CHI', hanThanhToan: k.hanThanhToan, soTien: amount, hopDong: contract.number, khoan: k.nhan });
      }
    }
    return {
      ...forecast(items, at, days),
      khoanLon: [...items].sort((a, b) => (a.soTien === b.soTien ? 0 : a.soTien > b.soTien ? -1 : 1)).slice(0, 10),
      ghiChu: 'Dự báo theo hạn thanh toán của các khoản còn phải thu, phải trả; khoản phải thu chỉ tính phần của 368. Không phải cam kết ngày tiền về.',
    };
  }
}
