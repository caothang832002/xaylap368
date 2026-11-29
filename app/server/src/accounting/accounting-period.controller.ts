// M15-3 (docs/51 mục M15.3, M15.4, M15.5; FIN-03): kỳ quản trị theo tháng (khóa, mở lại có lý do) và đối chiếu công nợ với tệp số dư
// xuất từ phần mềm kế toán.
// - Khóa kỳ: quyền KY_QUAN_TRI_KHOA, mở lại: KY_QUAN_TRI_MO và bắt buộc lý do; mỗi lần đều ghi nhật ký. Kiểm tra chặn nằm ở
//   management-period.ts, các phân hệ tiền gọi trong giao dịch của mình.
// - Đối chiếu: quyền DOI_CHIEU_KE_TOAN toàn công ty. Tệp có lỗi thì không ghi dòng nào. Phần mềm KHÔNG tự điều chỉnh số nào.
// Phiên tự động tự quyết (cần 368 xác nhận cùng docs/51 mục 7.2):
// 1. Chỉ khóa được tháng đã kết thúc; khóa lại tháng đã mở lại được. Xem lịch kỳ quản trị: mọi người đăng nhập (không có số tiền).
// 2. Số dư phần mềm tính theo chứng từ đến hết ngày số dư, cùng cách kế toán ghi sổ công nợ — không theo giá trị kỳ thanh toán:
//    phải thu = hóa đơn bán ra còn hiệu lực − tiền đã thu (M5, hợp đồng nhận thầu, phần 368 theo hàm liên danh có sẵn);
//    phải trả = hóa đơn mua vào còn hiệu lực − tiền đã chi (M5, hợp đồng giao thầu) + hóa đơn nhà cung cấp đã duyệt trả − tiền đã chi
//    cho nhà cung cấp, kể cả trả trước (M9-4). Hóa đơn, thu chi đã hủy thì không tính (theo trạng thái hiện tại).
// 3. Đối tác lấy theo chứng từ (người mua, người nhận tiền ghi trên hóa đơn, lần thu chi), ánh xạ mã đối tượng hiệu lực tại ngày số dư.
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { readWorkbook } from '../boq/excel.js';
import { ownShare } from '../cashflow/debt-calc.js';
import { jvMembersOf } from '../cashflow/debt-queries.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { BALANCE_HEADERS, BALANCE_SHEET, parseBalanceSheets, reconcileBalances, type SoftwareBalance } from './balance-reconcile-calc.js';
import { monthEnded, monthKey, monthText, parseMonth } from './management-period.js';

const MAX_BYTES = 20 * 1024 * 1024;
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const ReopenInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do mở lại kỳ.').max(1000) }).strict();
const BalanceInput = z.object({ ngay: zDate, loai: z.enum(['CONG_NO_PHAI_THU', 'CONG_NO_PHAI_TRA']) });
/** Loại chứng từ xuất tạo nên công nợ của từng loại số dư (để chỉ ra chứng từ gây chênh). */
const SOURCES_OF = {
  CONG_NO_PHAI_THU: ['HOA_DON_RA', 'THU'],
  CONG_NO_PHAI_TRA: ['HOA_DON_VAO', 'CHI', 'CHI_NCC', 'KY_THAU_PHU'],
} as const;

interface UploadedBlob {
  buffer: Buffer;
  originalname: string;
}

type PeriodRow = { month: Date; status: 'MO' | 'KHOA'; lockedById: string | null; lockedAt: Date | null; reopenedById: string | null; reopenedAt: Date | null; reopenReason: string | null };

function periodView(month: Date, row: PeriodRow | undefined) {
  return {
    thang: monthKey(month),
    trangThai: row?.status ?? 'MO',
    nguoiKhoaId: row?.lockedById ?? null,
    khoaLuc: row?.lockedAt ?? null,
    nguoiMoLaiId: row?.reopenedById ?? null,
    moLaiLuc: row?.reopenedAt ?? null,
    lyDoMoLai: row?.reopenReason ?? null,
  };
}

function amountOf(content: unknown): string | null {
  const c = (content ?? {}) as Record<string, unknown>;
  const v = c.tong ?? c.soTien ?? c.tongGiaTri ?? c.deNghi ?? null;
  return typeof v === 'string' ? v : null;
}

@Controller()
export class AccountingPeriodController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Kỳ quản trị

  /** Lịch 12 tháng của một năm (mặc định năm hiện tại). Tháng chưa có dòng là đang mở. */
  @Get('ke-toan/ky-quan-tri')
  async periods(@Query('nam') nam?: string) {
    const year = nam === undefined ? today().getUTCFullYear() : Number(nam);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new BadRequestException('Năm không hợp lệ.');
    const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(year, i, 1)));
    const rows = await this.prisma.managementPeriod.findMany({ where: { month: { gte: months[0], lte: months[11] } } });
    const byKey = new Map(rows.map((r) => [monthKey(r.month), r]));
    return { nam: year, thang: months.map((m) => periodView(m, byKey.get(monthKey(m)))) };
  }

  @Post('ke-toan/ky-quan-tri/:thang/khoa')
  async lock(@CurrentUser() me: UserContext, @Param('thang') thang: string) {
    requirePermission(me, 'KY_QUAN_TRI_KHOA', null);
    const month = this.monthOr400(thang);
    if (!monthEnded(month, today())) throw new BadRequestException(`Tháng ${monthText(month)} chưa kết thúc: chỉ khóa được tháng đã qua.`);
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ky-quan-tri'))`;
      const before = await tx.managementPeriod.findUnique({ where: { month } });
      if (before?.status === 'KHOA') throw new ConflictException(`Tháng ${monthText(month)} đã khóa.`);
      const now = new Date();
      const after = before
        ? await tx.managementPeriod.update({ where: { month }, data: { status: 'KHOA', lockedById: me.userId, lockedAt: now } })
        : await tx.managementPeriod.create({ data: { month, status: 'KHOA', lockedById: me.userId, lockedAt: now } });
      await writeAudit(tx, { entityType: 'ManagementPeriod', entityId: after.id, action: 'KHOA', projectId: null, userId: me.userId, before: { thang: monthKey(month), trangThai: before?.status ?? 'MO' }, after: { thang: monthKey(month), trangThai: 'KHOA' } });
      return after;
    });
    return periodView(month, row);
  }

  @Post('ke-toan/ky-quan-tri/:thang/mo-lai')
  async reopen(@CurrentUser() me: UserContext, @Param('thang') thang: string, @Body() body: unknown) {
    requirePermission(me, 'KY_QUAN_TRI_MO', null);
    const month = this.monthOr400(thang);
    const { lyDo } = parseInput(ReopenInput, body ?? {});
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ky-quan-tri'))`;
      const before = await tx.managementPeriod.findUnique({ where: { month } });
      if (before?.status !== 'KHOA') throw new ConflictException(`Tháng ${monthText(month)} đang mở, không cần mở lại.`);
      const after = await tx.managementPeriod.update({ where: { month }, data: { status: 'MO', reopenedById: me.userId, reopenedAt: new Date(), reopenReason: lyDo } });
      await writeAudit(tx, { entityType: 'ManagementPeriod', entityId: after.id, action: 'MO_LAI', projectId: null, userId: me.userId, before: { thang: monthKey(month), trangThai: 'KHOA' }, after: { thang: monthKey(month), trangThai: 'MO', lyDo } });
      return after;
    });
    return periodView(month, row);
  }

  /** Nhật ký khóa, mở lại của một tháng (mới nhất trước). */
  @Get('ke-toan/ky-quan-tri/:thang/nhat-ky')
  async periodLog(@Param('thang') thang: string) {
    const month = this.monthOr400(thang);
    const row = await this.prisma.managementPeriod.findUnique({ where: { month } });
    if (!row) return [];
    const logs = await this.prisma.auditLog.findMany({ where: { entityType: 'ManagementPeriod', entityId: row.id }, orderBy: { at: 'desc' } });
    return logs.map((l) => ({ hanhDong: l.action, nguoiId: l.userId, luc: l.at, sau: l.after }));
  }

  // ---------------------------------------------------------------- Đối chiếu công nợ

  /** Tệp mẫu số dư (bố cục riêng của phần mềm). */
  @Get('ke-toan/so-du/mau')
  async template(@CurrentUser() me: UserContext): Promise<StreamableFile> {
    requirePermission(me, 'DOI_CHIEU_KE_TOAN', null);
    const workbook = new ExcelJS.Workbook();
    const ws = workbook.addWorksheet(BALANCE_SHEET);
    ws.addRow([BALANCE_HEADERS.partner, BALANCE_HEADERS.project, BALANCE_HEADERS.balance]).font = { bold: true };
    ws.columns.forEach((c) => { c.width = 24; });
    const content = Buffer.from(await workbook.xlsx.writeBuffer());
    return new StreamableFile(content, { type: XLSX_MIME, disposition: 'attachment; filename="mau-so-du-cong-no.xlsx"' });
  }

  /** Nhập tệp số dư công nợ (trường "tep"; "ngay" là ngày số dư; "loai" là phải thu hoặc phải trả). */
  @Post('ke-toan/so-du')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async importBalances(@CurrentUser() me: UserContext, @UploadedFile() file: UploadedBlob | undefined, @Body() body: unknown) {
    requirePermission(me, 'DOI_CHIEU_KE_TOAN', null);
    const input = parseInput(BalanceInput, body ?? {});
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp (trường "tep").');
    let sheets;
    try {
      sheets = await readWorkbook(file.buffer);
    } catch (e) {
      throw new BadRequestException((e as Error).message || 'Không đọc được tệp Excel.');
    }
    const parsed = parseBalanceSheets(sheets);
    if (parsed.loi.length) throw new BadRequestException({ message: 'Tệp số dư có lỗi, chưa ghi dòng nào.', chiTiet: parsed.loi });
    const hash = sha256(file.buffer);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(uploadDir(), storageKey), file.buffer);
    const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.accountingBalanceImport.create({
        data: { balanceDate: input.ngay, kind: input.loai, fileName, sha256: hash, storageKey, createdById: me.userId, lines: { create: parsed.dong.map((l) => ({ rowNo: l.rowNo, partnerCode: l.partnerCode, projectCode: l.projectCode, balance: l.balance })) } },
      });
      await writeAudit(tx, { entityType: 'AccountingBalanceImport', entityId: row.id, action: 'NHAP', projectId: null, userId: me.userId, after: { ngay: input.ngay, loai: input.loai, tenTep: fileName, soDong: parsed.dong.length } });
      return row;
    });
    return { id: created.id, ngay: created.balanceDate, loai: created.kind, tenTep: created.fileName, soDong: parsed.dong.length };
  }

  @Get('ke-toan/so-du')
  async balanceImports(@CurrentUser() me: UserContext) {
    requirePermission(me, 'DOI_CHIEU_KE_TOAN', null);
    const rows = await this.prisma.accountingBalanceImport.findMany({ orderBy: [{ balanceDate: 'desc' }, { createdAt: 'desc' }], take: 200, include: { _count: { select: { lines: true } } } });
    return rows.map((r) => ({ id: r.id, ngay: r.balanceDate, loai: r.kind, tenTep: r.fileName, soDong: r._count.lines, nguoiId: r.createdById, luc: r.createdAt }));
  }

  /** Bảng chênh theo đối tượng: số dư kế toán, số dư phần mềm cùng ngày, chênh, và chứng từ có thể gây chênh. */
  @Get('ke-toan/so-du/:id/doi-chieu')
  async reconcile(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requirePermission(me, 'DOI_CHIEU_KE_TOAN', null);
    const imp = await this.prisma.accountingBalanceImport.findUnique({ where: { id: parseInput(zUuid, id) }, include: { lines: { orderBy: { rowNo: 'asc' } } } });
    if (!imp) throw new NotFoundException('Không tìm thấy lần nhập số dư.');
    const at = imp.balanceDate;
    const [partnerMaps, projectMaps, software] = await Promise.all([this.mappingAt('DOI_TUONG', at), this.mappingAt('CONG_TRINH', at), this.softwareBalances(imp.kind, at)]);
    const rows = reconcileBalances(imp.lines, software, partnerMaps.idsByCode, projectMaps.firstByCode, partnerMaps.codeOf);
    const partnerIds = [...new Set(rows.flatMap((r) => r.doiTacIds))];
    const names = new Map((await this.prisma.partner.findMany({ where: { id: { in: partnerIds } }, select: { id: true, code: true, name: true } })).map((p) => [p.id, p]));
    const differing = rows.filter((r) => r.chenh !== 0n || r.ghiChu !== null);
    const detailed = [];
    for (const r of differing) detailed.push({ ...this.rowView(r, names), chungTu: await this.causes(imp.kind, at, r.doiTacIds, r.duAnId) });
    return {
      id: imp.id,
      ngay: imp.balanceDate,
      loai: imp.kind,
      tenTep: imp.fileName,
      tong: { soDuKeToan: rows.reduce((s, r) => s + r.soDuKeToan, 0n), soDuPhanMem: rows.reduce((s, r) => s + r.soDuPhanMem, 0n), soDong: rows.length, soDongChenh: differing.length },
      chenh: detailed,
      khop: rows.filter((r) => r.chenh === 0n && r.ghiChu === null).map((r) => this.rowView(r, names)),
      ghiChu: 'Số dư phần mềm tính theo chứng từ đến hết ngày số dư (hóa đơn còn hiệu lực trừ tiền đã thu, đã chi). Phần mềm không tự điều chỉnh số nào.',
    };
  }

  // ---------------------------------------------------------------- Phần riêng

  private monthOr400(value: string): Date {
    const month = parseMonth(value);
    if (!month) throw new BadRequestException('Tháng phải có dạng YYYY-MM.');
    return month;
  }

  private rowView(r: ReturnType<typeof reconcileBalances>[number], names: Map<string, { id: string; code: string; name: string }>) {
    return {
      maDoiTuong: r.maDoiTuong,
      maCongTrinh: r.maCongTrinh,
      doiTac: r.doiTacIds.map((pid) => ({ id: pid, ma: names.get(pid)?.code ?? null, ten: names.get(pid)?.name ?? null })),
      duAnId: r.duAnId,
      soDuKeToan: r.soDuKeToan,
      soDuPhanMem: r.soDuPhanMem,
      chenh: r.chenh,
      ghiChu: r.ghiChu,
    };
  }

  /** Ánh xạ hiệu lực tại ngày: với mỗi mã nội bộ lấy dòng có ngày hiệu lực muộn nhất ≤ ngày. */
  private async mappingAt(kind: 'DOI_TUONG' | 'CONG_TRINH', at: Date) {
    const rows = await this.prisma.accountingMapping.findMany({ where: { kind, effectiveFrom: { lte: at } }, orderBy: { effectiveFrom: 'asc' } });
    const codeOf = new Map<string, string>();
    for (const r of rows) codeOf.set(r.internalId, r.externalCode);
    const multi = new Map<string, string[]>();
    for (const [internalId, code] of codeOf) multi.set(code, [...(multi.get(code) ?? []), internalId]);
    const firstByCode = new Map<string, string>();
    for (const [code, ids] of multi) firstByCode.set(code, ids[0]!);
    return { codeOf, idsByCode: multi, firstByCode };
  }

  /** Số dư phần mềm theo đối tác và dự án đến hết ngày `at` (xem quyết định 2 ở đầu tệp). */
  private async softwareBalances(kind: 'CONG_NO_PHAI_THU' | 'CONG_NO_PHAI_TRA', at: Date): Promise<SoftwareBalance[]> {
    const out = new Map<string, SoftwareBalance>();
    const add = (partnerId: string, projectId: string, amount: bigint) => {
      if (amount === 0n) return;
      const key = `${partnerId}|${projectId}`;
      const cur = out.get(key) ?? { partnerId, projectId, balance: 0n };
      cur.balance += amount;
      out.set(key, cur);
    };
    const receivable = kind === 'CONG_NO_PHAI_THU';
    const contracts = await this.prisma.contract.findMany({ where: { direction: receivable ? 'NHAN_THAU' : 'GIAO_THAU' }, select: { id: true, projectId: true, direction: true, partyBId: true } });
    for (const c of contracts) {
      const invoices = await this.prisma.invoice.findMany({ where: { contractId: c.id, direction: receivable ? 'BAN_RA' : 'MUA_VAO', date: { lte: at }, cancelledAt: null }, select: { kind: true, replacedById: true, partnerId: true, totalAmount: true } });
      const cash = await this.prisma.cashEntry.findMany({ where: { contractId: c.id, direction: receivable ? 'THU' : 'CHI', date: { lte: at }, cancelledAt: null }, select: { partnerId: true, amount: true } });
      if (!invoices.length && !cash.length) continue;
      let share = (v: bigint) => v;
      if (receivable) {
        const members = await jvMembersOf(this.prisma as unknown as ScopedPrisma, c.id);
        const partyB = await this.prisma.partner.findUnique({ where: { id: c.partyBId }, select: { isInternal: true } });
        const ctx = { direction: c.direction, partyBIsInternal: partyB?.isInternal ?? false, members };
        share = (v: bigint) => ownShare(v, ctx, null);
      }
      for (const inv of invoices) if (inv.kind === 'DIEU_CHINH' || !inv.replacedById) add(inv.partnerId, c.projectId, share(inv.totalAmount));
      for (const e of cash) add(e.partnerId, c.projectId, -share(e.amount));
    }
    if (!receivable) {
      const [invoices, payments] = await Promise.all([
        this.prisma.supplierInvoice.groupBy({ by: ['supplierId', 'projectId'], where: { status: 'DA_DUYET', date: { lte: at } }, _sum: { totalAmount: true } }),
        this.prisma.supplierPayment.groupBy({ by: ['supplierId', 'projectId'], where: { cancelledAt: null, date: { lte: at } }, _sum: { amount: true } }),
      ]);
      for (const r of invoices) add(r.supplierId, r.projectId, r._sum.totalAmount ?? 0n);
      for (const r of payments) add(r.supplierId, r.projectId, -(r._sum.amount ?? 0n));
    }
    return [...out.values()];
  }

  /** Chứng từ có thể gây chênh: chưa xuất (chờ xuất, lỗi), đã xuất chưa hạch toán, và chênh mã còn mở — của đối tác, đến ngày số dư. */
  private async causes(kind: 'CONG_NO_PHAI_THU' | 'CONG_NO_PHAI_TRA', at: Date, partnerIds: string[], projectId: string | null) {
    if (!partnerIds.length) return { chuaXuat: [], daXuatChuaHachToan: [], chenhMa: [] };
    const records = await this.prisma.accountingOutbox.findMany({
      where: {
        sourceType: { in: [...SOURCES_OF[kind]] },
        voucherDate: { lte: at },
        status: { in: ['CHO_XUAT', 'LOI', 'DA_XUAT', 'DA_HACH_TOAN'] },
        ...(projectId ? { projectId } : {}),
        OR: partnerIds.map((pid) => ({ content: { path: ['doiTuong', 'id'], equals: pid } })),
      },
      orderBy: [{ voucherDate: 'asc' }, { businessKey: 'asc' }],
    });
    const mismatches = records.length ? await this.prisma.accountingRefMismatch.findMany({ where: { outboxId: { in: records.map((r) => r.id) }, resolvedAt: null } }) : [];
    const view = (r: (typeof records)[number]) => ({ id: r.id, khoa: r.businessKey, loai: r.sourceType, ngay: r.voucherDate, so: r.voucherNo, soTien: amountOf(r.content), trangThai: r.status, maHachToan: r.accountingRef });
    const byId = new Map(records.map((r) => [r.id, r]));
    return {
      chuaXuat: records.filter((r) => r.status === 'CHO_XUAT' || r.status === 'LOI').map(view),
      daXuatChuaHachToan: records.filter((r) => r.status === 'DA_XUAT').map(view),
      chenhMa: mismatches.map((m) => ({ ...view(byId.get(m.outboxId)!), maHienTai: m.currentRef, maNhapVe: m.importedRef })),
    };
  }
}
