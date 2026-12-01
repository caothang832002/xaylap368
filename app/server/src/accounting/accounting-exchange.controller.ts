// M15-2 (docs/51 mục M15.4, M15.5; INT-01, INT-03): giao tiếp với phần mềm kế toán qua bộ kết nối — xuất tệp chứng từ, nhập lại kết quả
// hạch toán, nhật ký giao tiếp (tải lại tệp), phát lại lần giao tiếp lỗi, danh sách chênh mã, đánh dấu đã hủy bên kế toán.
// - Bộ kết nối mặc định là tệp Excel, KHÔNG gọi ra ngoài; chọn bộ khác bằng biến môi trường KE_TOAN_BO_KET_NOI (chỉ là mã).
// - Nhật ký giao tiếp KHÔNG chứa bí mật: chỉ mã bộ kết nối, tên tệp, mã băm, số chứng từ, lỗi; khóa, mật khẩu (nếu có) chỉ ở biến môi trường.
// - Chống trùng theo khóa nghiệp vụ: xuất lại cùng chứng từ thì cùng khóa; nhập kết quả hai lần chỉ ghi một mã; mã khác KHÔNG ghi đè
//   mà vào danh sách chênh mã; phát lại dùng đúng tệp và khóa cũ nên không sinh bản ghi trùng.
// - Phiên tự động tự quyết (cần 368 xác nhận cùng docs/51 mục 7.2): xuất, nhập, phát lại, nhật ký giao tiếp cần quyền KE_TOAN_KET_NOI
//   TOÀN CÔNG TY (nhật ký giao tiếp là của cả công ty); chọn chứng từ vẫn qua lớp lọc phạm vi. Dòng kết quả lỗi không chặn các dòng khác
//   (kết quả "có lỗi", phát lại được); tệp không đọc được thì không ghi gì (kết quả "lỗi").
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { accountingConnector, type AccountingConnector } from '../cashflow/accounting-connector.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { exchangeOutcome, planResultRow, voucherExportLines, voucherExportRow } from './accounting-calc.js';

const MAX_BYTES = 20 * 1024 * 1024;
const EXPORTABLE = ['CHO_XUAT', 'DA_XUAT', 'DA_HACH_TOAN', 'CAN_HUY'] as const;
const ExportInput = z.object({ ids: z.array(zUuid).min(1).max(5000).optional(), duAnId: zUuid.optional() }).strict();
const ResolveInput = z.object({ dungMa: z.enum(['HIEN_TAI', 'NHAP_VE']), ghiChu: z.string().trim().min(1, 'Phải ghi cách đã xử lý.').max(1000) }).strict();

interface UploadedBlob {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

type ExchangeRow = Awaited<ReturnType<PrismaService['accountingExchange']['findUniqueOrThrow']>>;

function exchangeView(x: ExchangeRow) {
  return {
    id: x.id,
    chieu: x.direction,
    boKetNoi: x.connector,
    tenTep: x.fileName,
    kichThuoc: x.size,
    maBam: x.sha256,
    soChungTu: x.voucherCount,
    soLoi: x.errorCount,
    ketQua: x.result,
    tomTat: x.summary,
    phatLaiCua: x.replayOfId,
    nguoiId: x.createdById,
    luc: x.createdAt,
  };
}

async function storeFile(content: Buffer) {
  const hash = sha256(content);
  const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
  await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
  await writeFile(join(uploadDir(), storageKey), content);
  return { hash, storageKey };
}

@Controller()
export class AccountingExchangeController {
  constructor(private readonly prisma: PrismaService) {}

  private connector(): AccountingConnector {
    try {
      return accountingConnector();
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }

  /** Dựng tệp từ các chứng từ đã chọn, lưu tệp, ghi nhật ký, chuyển CHO_XUAT → DA_XUAT — trong một giao dịch. */
  private async exportRecords(me: UserContext, where: object, replayOfId: string | null) {
    const scoped = this.prisma.forUser(me);
    const connector = this.connector();
    const exchange = await scoped.$transaction(async (tx) => {
      const rows = await tx.accountingOutbox.findMany({ where, orderBy: [{ voucherDate: 'asc' }, { businessKey: 'asc' }] });
      if (rows.length === 0) throw new BadRequestException('Không có chứng từ nào để xuất (chỉ xuất chứng từ chờ xuất, đã xuất hoặc cần hủy).');
      const projects = new Map((await tx.project.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.projectId).filter((x): x is string => Boolean(x)))] } }, select: { id: true, code: true } })).map((p) => [p.id, p.code]));
      const vouchers = rows.filter((r) => r.status !== 'CAN_HUY');
      const cancels = rows.filter((r) => r.status === 'CAN_HUY');
      const day = today().toISOString().slice(0, 10);
      const file = await connector.exportVouchers({
        ngayXuat: day,
        chungTu: vouchers.map((r) => voucherExportRow(r, (r.projectId ? projects.get(r.projectId) : null) ?? null)),
        dong: vouchers.flatMap((r) => voucherExportLines(r)),
        canHuy: cancels.map((r) => voucherExportRow(r, (r.projectId ? projects.get(r.projectId) : null) ?? null)),
      });
      const stored = await storeFile(file.content);
      const now = new Date();
      // Chỉ chứng từ còn đúng trạng thái đã đọc mới đổi (chứng từ vừa bị đồng bộ lại giữa chừng giữ nguyên, lần sau xuất).
      for (const r of vouchers) {
        await tx.accountingOutbox.updateMany({ where: { id: r.id, status: r.status, updatedAt: r.updatedAt }, data: { status: r.status === 'CHO_XUAT' ? 'DA_XUAT' : r.status, exportCount: { increment: 1 }, lastExportedAt: now, lastExportedById: me.userId } });
      }
      return tx.accountingExchange.create({
        data: {
          direction: 'XUAT',
          connector: connector.ma,
          fileName: file.fileName,
          mimeType: file.mimeType,
          size: file.content.length,
          sha256: stored.hash,
          storageKey: stored.storageKey,
          voucherCount: rows.length,
          errorCount: 0,
          result: 'THANH_CONG',
          summary: { chungTu: vouchers.map((r) => ({ id: r.id, khoa: r.businessKey })), canHuy: cancels.map((r) => ({ id: r.id, khoa: r.businessKey })) },
          replayOfId,
          createdById: me.userId,
        },
      });
    });
    return exchangeView(exchange);
  }

  /** Đọc kết quả hạch toán và áp từng dòng theo khóa nghiệp vụ; ghi nhật ký (tệp đã lưu ở `stored`). */
  private async applyResults(me: UserContext, content: Buffer, fileName: string, mimeType: string, stored: { hash: string; storageKey: string }, replayOfId: string | null) {
    const scoped = this.prisma.forUser(me);
    const connector = this.connector();
    const parsed = await connector.importResults(content);
    const base = { direction: 'NHAP' as const, connector: connector.ma, fileName, mimeType, size: content.length, sha256: stored.hash, storageKey: stored.storageKey, replayOfId, createdById: me.userId };
    if (parsed.loi.length > 0) {
      const x = await this.prisma.accountingExchange.create({ data: { ...base, voucherCount: 0, errorCount: parsed.loi.length, result: exchangeOutcome(parsed.loi.length, 0), summary: { loi: parsed.loi } } });
      return exchangeView(x);
    }
    const exchange = await scoped.$transaction(async (tx) => {
      const x = await tx.accountingExchange.create({ data: { ...base, voucherCount: parsed.ketQua.length, errorCount: 0, result: 'THANH_CONG', summary: {} } });
      const records = new Map((await tx.accountingOutbox.findMany({ where: { businessKey: { in: parsed.ketQua.map((r) => r.khoaNghiepVu) } }, select: { id: true, projectId: true, businessKey: true, status: true, accountingRef: true } })).map((r) => [r.businessKey, r]));
      const summary = { ghiMa: [] as string[], trung: [] as string[], chenhMa: [] as string[], loi: [] as string[] };
      const now = new Date();
      for (const row of parsed.ketQua) {
        const record = records.get(row.khoaNghiepVu) ?? null;
        const action = planResultRow(record, row.khoaNghiepVu, row.maHachToan);
        if (action.kind === 'LOI') summary.loi.push(`Dòng ${row.dong}: ${action.message}`);
        else if (action.kind === 'TRUNG') summary.trung.push(row.khoaNghiepVu);
        else if (action.kind === 'GHI') {
          // Chỉ ghi khi chứng từ vẫn chưa có mã (không bao giờ ghi đè mã đã có).
          await tx.accountingOutbox.updateMany({ where: { id: action.id, accountingRef: null }, data: { accountingRef: action.ref, postedAt: now, ...(action.toPosted ? { status: 'DA_HACH_TOAN' } : {}) } });
          summary.ghiMa.push(row.khoaNghiepVu);
        } else {
          const open = await tx.accountingRefMismatch.findFirst({ where: { outboxId: action.id, importedRef: action.imported, resolvedAt: null } });
          if (!open) await tx.accountingRefMismatch.create({ data: { outboxId: action.id, projectId: record!.projectId, businessKey: row.khoaNghiepVu, currentRef: action.current, importedRef: action.imported, exchangeId: x.id } });
          summary.chenhMa.push(row.khoaNghiepVu);
        }
      }
      return tx.accountingExchange.update({ where: { id: x.id }, data: { errorCount: summary.loi.length, result: exchangeOutcome(0, summary.loi.length), summary } });
    });
    return exchangeView(exchange);
  }

  /** Xuất tệp chứng từ: mặc định mọi chứng từ chờ xuất và cần hủy trong phạm vi (lọc theo dự án); hoặc đúng danh sách `ids` (xuất lại được). */
  @Post('ke-toan/xuat')
  async export(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'KE_TOAN_KET_NOI', null);
    const input = parseInput(ExportInput, body ?? {});
    const where = input.ids
      ? { id: { in: input.ids }, status: { in: [...EXPORTABLE] } }
      : { status: { in: ['CHO_XUAT', 'CAN_HUY'] as ('CHO_XUAT' | 'CAN_HUY')[] }, ...(input.duAnId ? { projectId: input.duAnId } : {}) };
    return this.exportRecords(me, where, null);
  }

  /** Nhập kết quả hạch toán: tệp đã xuất có cột "Mã chứng từ bên kế toán" do kế toán điền. */
  @Post('ke-toan/nhap-ket-qua')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async importResults(@CurrentUser() me: UserContext, @UploadedFile() file: UploadedBlob | undefined) {
    requirePermission(me, 'KE_TOAN_KET_NOI', null);
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp (trường "tep").');
    const stored = await storeFile(file.buffer);
    const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    return this.applyResults(me, file.buffer, fileName, file.mimetype || 'application/octet-stream', stored, null);
  }

  /** Nhật ký giao tiếp (mới nhất trước). */
  @Get('ke-toan/giao-tiep')
  async exchanges(@CurrentUser() me: UserContext, @Query('chieu') chieu?: string) {
    requirePermission(me, 'KE_TOAN_KET_NOI', null);
    if (chieu && chieu !== 'XUAT' && chieu !== 'NHAP') throw new BadRequestException('Chiều giao tiếp phải là XUAT hoặc NHAP.');
    const rows = await this.prisma.accountingExchange.findMany({ where: chieu ? { direction: chieu as 'XUAT' | 'NHAP' } : {}, orderBy: { createdAt: 'desc' }, take: 200 });
    return { boKetNoi: this.connector().ma, muc: rows.map(exchangeView) };
  }

  @Get('ke-toan/giao-tiep/:id')
  async exchange(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requirePermission(me, 'KE_TOAN_KET_NOI', null);
    const x = await this.prisma.accountingExchange.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!x) throw new NotFoundException('Không tìm thấy lần giao tiếp.');
    return exchangeView(x);
  }

  /** Tải lại đúng tệp của một lần giao tiếp. */
  @Get('ke-toan/giao-tiep/:id/tep')
  async exchangeFile(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    requirePermission(me, 'KE_TOAN_KET_NOI', null);
    const x = await this.prisma.accountingExchange.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!x) throw new NotFoundException('Không tìm thấy lần giao tiếp.');
    let content: Buffer;
    try {
      content = await readFile(join(uploadDir(), x.storageKey));
    } catch {
      throw new NotFoundException('Không còn tệp của lần giao tiếp này trên máy chủ.');
    }
    return new StreamableFile(content, { type: x.mimeType, disposition: `attachment; filename="${encodeURIComponent(x.fileName)}"` });
  }

  /**
   * Phát lại một lần giao tiếp có lỗi (INT-03): nhập — đọc lại ĐÚNG tệp đã lưu và áp lại (dòng đã ghi mã thì thành "trùng"); xuất — xuất
   * lại đúng các chứng từ của lần đó (cùng khóa nghiệp vụ). Không sinh bản ghi chứng từ nào.
   */
  @Post('ke-toan/giao-tiep/:id/phat-lai')
  async replay(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requirePermission(me, 'KE_TOAN_KET_NOI', null);
    const x = await this.prisma.accountingExchange.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!x) throw new NotFoundException('Không tìm thấy lần giao tiếp.');
    if (x.result === 'THANH_CONG') throw new BadRequestException('Lần giao tiếp này đã thành công; chỉ phát lại lần giao tiếp có lỗi.');
    let result;
    if (x.direction === 'NHAP') {
      let content: Buffer;
      try {
        content = await readFile(join(uploadDir(), x.storageKey));
      } catch {
        throw new BadRequestException('Không còn tệp của lần giao tiếp này trên máy chủ để phát lại.');
      }
      result = await this.applyResults(me, content, x.fileName, x.mimeType, { hash: x.sha256, storageKey: x.storageKey }, x.id);
    } else {
      const s = (x.summary ?? {}) as { chungTu?: { id: string }[]; canHuy?: { id: string }[] };
      const ids = [...(s.chungTu ?? []), ...(s.canHuy ?? [])].map((r) => r.id);
      result = await this.exportRecords(me, { id: { in: ids }, status: { in: [...EXPORTABLE] } }, x.id);
    }
    await writeAudit(this.prisma, { entityType: 'AccountingExchange', entityId: x.id, action: 'PHAT_LAI', projectId: null, userId: me.userId, after: { lanMoi: result.id, ketQua: result.ketQua } });
    return result;
  }

  /** Danh sách chênh mã chưa xử lý (theo phạm vi dự án của người xem). */
  @Get('ke-toan/chenh-ma')
  async mismatches(@CurrentUser() me: UserContext, @Query('tatCa') all?: string) {
    requirePermission(me, 'KE_TOAN_KET_NOI', null);
    const rows = await this.prisma.forUser(me).accountingRefMismatch.findMany({ where: all === '1' ? {} : { resolvedAt: null }, orderBy: { createdAt: 'desc' }, take: 500 });
    return {
      ghiChu: 'Kết quả nhập về có mã chứng từ khác mã đã ghi: phần mềm không ghi đè. Kế toán đối chiếu bên phần mềm kế toán rồi chọn mã đúng.',
      muc: rows.map((r) => ({ id: r.id, chungTuXuatId: r.outboxId, duAnId: r.projectId, khoaNghiepVu: r.businessKey, maHienTai: r.currentRef, maNhapVe: r.importedRef, lanGiaoTiepId: r.exchangeId, luc: r.createdAt, xuLyLuc: r.resolvedAt, ghiChuXuLy: r.resolveNote })),
    };
  }

  /** Xử lý chênh mã: giữ mã hiện tại hoặc lấy mã nhập về (ghi nhật ký). */
  @Post('ke-toan/chenh-ma/:id/xu-ly')
  async resolveMismatch(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'KE_TOAN_KET_NOI', null);
    const input = parseInput(ResolveInput, body);
    const scoped = this.prisma.forUser(me);
    return scoped.$transaction(async (tx) => {
      const m = await tx.accountingRefMismatch.findUnique({ where: { id: parseInput(zUuid, id) } });
      if (!m) throw new NotFoundException('Không tìm thấy dòng chênh mã.');
      if (m.resolvedAt) throw new BadRequestException('Dòng chênh mã này đã xử lý.');
      const before = await tx.accountingOutbox.findUnique({ where: { id: m.outboxId }, select: { accountingRef: true } });
      if (input.dungMa === 'NHAP_VE') await tx.accountingOutbox.update({ where: { id: m.outboxId }, data: { accountingRef: m.importedRef } });
      const saved = await tx.accountingRefMismatch.update({ where: { id: m.id }, data: { resolvedAt: new Date(), resolvedById: me.userId, resolveNote: input.ghiChu } });
      await writeAudit(tx as ScopedPrisma, { entityType: 'AccountingOutbox', entityId: m.outboxId, action: 'XU_LY_CHENH_MA', projectId: m.projectId, userId: me.userId, before: { maHachToan: before?.accountingRef ?? null }, after: { maHachToan: input.dungMa === 'NHAP_VE' ? m.importedRef : (before?.accountingRef ?? null), ghiChu: input.ghiChu } });
      return { id: saved.id, xuLyLuc: saved.resolvedAt, maHachToan: input.dungMa === 'NHAP_VE' ? m.importedRef : (before?.accountingRef ?? null) };
    });
  }

  /** Đánh dấu chứng từ cần hủy đã được hủy bên kế toán (CAN_HUY → DA_HUY). */
  @Post('ke-toan/hop-thu-di/:id/da-huy')
  async markCancelled(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requirePermission(me, 'KE_TOAN_KET_NOI', null);
    const scoped = this.prisma.forUser(me);
    return scoped.$transaction(async (tx) => {
      const r = await tx.accountingOutbox.findUnique({ where: { id: parseInput(zUuid, id) } });
      if (!r) throw new NotFoundException('Không tìm thấy chứng từ xuất.');
      if (r.status !== 'CAN_HUY') throw new BadRequestException('Chỉ đánh dấu đã hủy cho chứng từ đang ở trạng thái cần hủy.');
      const saved = await tx.accountingOutbox.update({ where: { id: r.id }, data: { status: 'DA_HUY', cancelledAt: new Date(), cancelledById: me.userId } });
      await writeAudit(tx as ScopedPrisma, { entityType: 'AccountingOutbox', entityId: r.id, action: 'DA_HUY_BEN_KE_TOAN', projectId: r.projectId, userId: me.userId, before: { trangThai: r.status }, after: { trangThai: saved.status } });
      return { id: saved.id, trangThai: saved.status, huyLuc: saved.cancelledAt };
    });
  }
}
