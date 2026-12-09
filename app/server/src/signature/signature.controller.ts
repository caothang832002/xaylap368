// PL-16: xuất PDF biên bản nghiệm thu và kỳ thanh toán để mang đi ký, tải PDF đã ký, kiểm PAdES/CMS.
// Không kết luận giá trị pháp lý. VNPT SmartCA và Viettel MySign chưa được nối.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, NotImplementedException, Param, Post, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import { detectContent } from '../doc-store/file-check.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { formatDong, renderTextPdf } from './pdf-text.js';
import { LEGAL_NOTE, verifyPades, type PadesReport } from './pades.js';
import { adapterOf, PROVIDERS } from './remote-sign.js';

const MAX_BYTES = 20 * 1024 * 1024;
const scaled = (quantity: { toFixed(digits: number): string }) => parseQuantity(quantity.toFixed(4)) ?? 0n;

const TargetQuery = z.object({ loai: z.enum(['NGHIEM_THU', 'THANH_TOAN']), doiTuongId: zUuid });
const RemoteInput = TargetQuery.extend({ nhaCungCap: z.enum(PROVIDERS) });

type CheckRow = {
  id: string;
  documentUnchanged: boolean;
  signingTime: Date | null;
  chainStatus: string;
  signerSubject: string | null;
  detail: unknown;
  legalNote: string;
  checkedAt: Date;
  signedPdf: { id: string; role: string; fileName: string; byteSize: number; sha256: string };
};

function checkView(row: CheckRow) {
  const detail = row.detail as { chiTiet?: string[]; hopLeKyThuat?: boolean; giaTriPhapLy?: string };
  return {
    id: row.id,
    luc: row.checkedAt,
    taiLieuKhongDoi: row.documentUnchanged,
    thoiDiemKy: row.signingTime,
    chuoi: row.chainStatus,
    nguoiKy: row.signerSubject,
    hopLeKyThuat: detail.hopLeKyThuat === true,
    chiTiet: detail.chiTiet ?? [],
    giaTriPhapLy: 'CHUA_XAC_NHAN' as const,
    ghiChuPhapLy: row.legalNote,
    tep: { id: row.signedPdf.id, vaiTro: row.signedPdf.role, ten: row.signedPdf.fileName, kichThuoc: row.signedPdf.byteSize, maBam: row.signedPdf.sha256 },
  };
}

@Controller()
export class SignatureController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('chu-ky')
  async list(@CurrentUser() me: UserContext, @Query('loai') kind?: string, @Query('doiTuongId') targetId?: string) {
    const input = parseInput(TargetQuery, { loai: kind, doiTuongId: targetId });
    const scoped = this.prisma.forUser(me);
    const projectId = await this.projectOf(scoped, input.loai, input.doiTuongId);
    const rows = await scoped.signatureCheck.findMany({
      where: { projectId, signedPdf: { kind: input.loai, targetId: input.doiTuongId } },
      include: { signedPdf: { select: { id: true, role: true, fileName: true, byteSize: true, sha256: true } } },
      orderBy: { checkedAt: 'desc' },
      take: 20,
    });
    return { ghiChuPhapLy: LEGAL_NOTE, nhaCungCap: 'CHUA_CHON', ketQua: rows.map((row) => checkView(row)) };
  }

  @Get('nghiem-thu/bien-ban/:id/pdf-de-ky')
  async acceptancePdf(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const record = await this.acceptanceOr404(scoped, id);
    const lines = [
      `Số: ${record.number}`,
      `Ngày: ${record.date.toISOString().slice(0, 10)}`,
      `Loại: ${record.type}`,
      `Vị trí: ${record.location ?? '—'}`,
      `Kết luận: ${record.conclusion ?? '—'}`,
      `Tồn tại: ${record.defects ?? '—'}`,
      'Khối lượng (không có đơn giá):',
      ...record.lines.map((line, index) => `${index + 1}. ${line.boqLineKey} — ${formatQuantity(scaled(line.quantity))}`),
      'Mẫu in CHUA-DOI-CHIEU, không phải mẫu nhà nước.',
    ];
    return this.sendPdf(me, record.projectId, 'NGHIEM_THU', record.id, 'bien-ban-de-ky.pdf', 'Biên bản nghiệm thu để ký', lines);
  }

  @Post('nghiem-thu/bien-ban/:id/pdf-da-ky')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async acceptanceSigned(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file?: { buffer: Buffer; originalname: string }) {
    const scoped = this.prisma.forUser(me);
    const record = await this.acceptanceOr404(scoped, id);
    if (!can(me, 'NGHIEM_THU_LAP', record.projectId) && !can(me, 'NGHIEM_THU_KY', record.projectId) && !can(me, 'NGHIEM_THU_GHI_NHAN_KY_NGOAI', record.projectId)) {
      throw new ForbiddenException('Bạn không có quyền tải PDF đã ký của biên bản này.');
    }
    return this.storeSigned(me, record.projectId, 'NGHIEM_THU', record.id, file);
  }

  @Get('thanh-toan/ky/:id/pdf-de-ky')
  async paymentPdf(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const period = await this.periodOr404(scoped, id);
    requirePermission(me, 'THANH_TOAN_LAP', period.projectId);
    const contract = await scoped.contract.findUnique({ where: { id: period.contractId }, select: { id: true, projectId: true, direction: true } });
    const seesMoney = contract ? canSeeContractPriceTotals(outputContextFor(me), contract) : false;
    const lines = [
      `Kỳ: ${period.periodNo}`,
      `Từ ${period.fromDate.toISOString().slice(0, 10)} đến ${period.toDate.toISOString().slice(0, 10)}`,
      `Trạng thái: ${period.status}`,
      seesMoney ? `Giá trị đề nghị đã chụp: ${period.proposedAmount === null ? 'chưa có' : formatDong(period.proposedAmount)}` : 'Số tiền không đưa vào bản này.',
      seesMoney ? `Giá trị được chấp nhận: ${period.acceptedAmount === null ? 'chưa có' : formatDong(period.acceptedAmount)}` : '',
      `Ghi chú: ${period.note ?? '—'}`,
      'Không phải Mẫu 03.a/TT. Mẫu CHUA-DOI-CHIEU, chỉ để có tệp PDF mang đi ký.',
    ].filter(Boolean);
    return this.sendPdf(me, period.projectId, 'THANH_TOAN', period.id, 'ky-thanh-toan-de-ky.pdf', 'Hồ sơ kỳ thanh toán để ký', lines);
  }

  @Post('thanh-toan/ky/:id/pdf-da-ky')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async paymentSigned(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file?: { buffer: Buffer; originalname: string }) {
    const scoped = this.prisma.forUser(me);
    const period = await this.periodOr404(scoped, id);
    requirePermission(me, 'THANH_TOAN_LAP', period.projectId);
    return this.storeSigned(me, period.projectId, 'THANH_TOAN', period.id, file);
  }

  /** Chỗ cắm ký từ xa. Nhà cung cấp thật trả 501. Bộ ký giả chỉ khi biến môi trường kiểm thử bật. */
  @Post('chu-ky/ky-tu-xa')
  async remote(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(RemoteInput, body);
    const adapter = adapterOf(input.nhaCungCap);
    if (!adapter.sanSang) {
      throw new NotImplementedException({ message: adapter.lyDo, ma: 'CHUA_CHON_NHA_CUNG_CAP', giaTriPhapLy: 'CHUA_XAC_NHAN', nhaCungCap: adapter.ma });
    }
    const scoped = this.prisma.forUser(me);
    const projectId = await this.projectOf(scoped, input.loai, input.doiTuongId);
    if (input.loai === 'NGHIEM_THU') requirePermission(me, 'NGHIEM_THU_LAP', projectId);
    else requirePermission(me, 'THANH_TOAN_LAP', projectId);
    const source = await scoped.signedPdf.findFirst({ where: { projectId, kind: input.loai, targetId: input.doiTuongId, role: 'BAN_DE_KY' }, orderBy: { createdAt: 'desc' } });
    if (!source) throw new BadRequestException('Hãy xuất PDF để ký trước, rồi mới gọi ký từ xa.');
    const bytes = await readFile(join(uploadDir(), source.storageKey));
    const signed = await adapter.ky(bytes, me.fullName || 'Người ký giả lập');
    const saved = await this.persist(me, projectId, input.loai, input.doiTuongId, 'BAN_DA_KY', Buffer.from(signed), 'ban-da-ky-gia.pdf');
    const report = await verifyPades(Buffer.from(signed), process.env.CHU_KY_CA_PEM ?? null);
    const check = await this.saveCheck(me, projectId, saved.id, report);
    return { ...checkView(check), nhaCungCap: adapter.ma, canhBao: adapter.lyDo };
  }

  private async sendPdf(me: UserContext, projectId: string, kind: 'NGHIEM_THU' | 'THANH_TOAN', targetId: string, fileName: string, title: string, lines: string[]) {
    const bytes = Buffer.from(await renderTextPdf(title, lines));
    await this.persist(me, projectId, kind, targetId, 'BAN_DE_KY', bytes, fileName);
    return new StreamableFile(bytes, { type: 'application/pdf', disposition: `attachment; filename="${fileName}"` });
  }

  private async storeSigned(me: UserContext, projectId: string, kind: 'NGHIEM_THU' | 'THANH_TOAN', targetId: string, file: { buffer: Buffer; originalname: string } | undefined) {
    if (!file?.buffer?.length) throw new BadRequestException('Chưa gửi tệp PDF (trường "tep").');
    if (detectContent(file.buffer) !== 'PDF') throw new BadRequestException('Tệp đã ký phải là PDF.');
    const saved = await this.persist(me, projectId, kind, targetId, 'BAN_DA_KY', file.buffer, file.originalname || 'ban-da-ky.pdf');
    const report = await verifyPades(file.buffer, process.env.CHU_KY_CA_PEM ?? null);
    const check = await this.saveCheck(me, projectId, saved.id, report);
    return checkView(check);
  }

  private async persist(me: UserContext, projectId: string, kind: 'NGHIEM_THU' | 'THANH_TOAN', targetId: string, role: 'BAN_DE_KY' | 'BAN_DA_KY', bytes: Buffer, fileName: string) {
    const hash = sha256(bytes);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(uploadDir(), storageKey), bytes);
    const saved = await this.prisma.signedPdf.create({
      data: { projectId, kind, targetId, role, sha256: hash, storageKey, fileName: fileName.slice(0, 200), byteSize: bytes.length, createdById: me.userId },
    });
    await writeAudit(this.prisma, { entityType: 'SignedPdf', entityId: saved.id, action: role === 'BAN_DE_KY' ? 'XUAT_PDF' : 'TAI_PDF_DA_KY', projectId, userId: me.userId, after: { loai: kind, doiTuongId: targetId, maBam: hash } });
    return saved;
  }

  private async saveCheck(me: UserContext, projectId: string, signedPdfId: string, report: PadesReport) {
    const check = await this.prisma.signatureCheck.create({
      data: {
        projectId,
        signedPdfId,
        documentUnchanged: report.taiLieuKhongDoi,
        signingTime: report.thoiDiemKy ? new Date(report.thoiDiemKy) : null,
        chainStatus: report.chuoi,
        signerSubject: report.nguoiKy,
        detail: { chiTiet: report.chiTiet, hopLeKyThuat: report.hopLeKyThuat, giaTriPhapLy: report.giaTriPhapLy },
        legalNote: report.ghiChuPhapLy,
      },
      include: { signedPdf: { select: { id: true, role: true, fileName: true, byteSize: true, sha256: true } } },
    });
    await writeAudit(this.prisma, { entityType: 'SignatureCheck', entityId: check.id, action: 'KIEM_CHU_KY', projectId, userId: me.userId, after: { taiLieuKhongDoi: report.taiLieuKhongDoi, chuoi: report.chuoi, hopLeKyThuat: report.hopLeKyThuat } });
    return check;
  }

  private async projectOf(scoped: ScopedPrisma, kind: 'NGHIEM_THU' | 'THANH_TOAN', id: string): Promise<string> {
    if (kind === 'NGHIEM_THU') return (await this.acceptanceOr404(scoped, id)).projectId;
    return (await this.periodOr404(scoped, id)).projectId;
  }

  private async acceptanceOr404(scoped: ScopedPrisma, id: string) {
    const record = zUuid.safeParse(id).success ? await scoped.acceptanceRecord.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } } } }) : null;
    if (!record) throw new NotFoundException('Không tìm thấy biên bản nghiệm thu.');
    return record;
  }

  private async periodOr404(scoped: ScopedPrisma, id: string) {
    const period = zUuid.safeParse(id).success
      ? await scoped.paymentPeriod.findUnique({ where: { id }, select: { id: true, projectId: true, contractId: true, periodNo: true, fromDate: true, toDate: true, status: true, note: true, proposedAmount: true, acceptedAmount: true } })
      : null;
    if (!period) throw new NotFoundException('Không tìm thấy kỳ thanh toán.');
    return period;
  }
}
