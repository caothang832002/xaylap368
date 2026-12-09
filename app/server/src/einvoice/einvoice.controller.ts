// PL-66 (CHUA-DOI-CHIEU, Issue #37): xem trước XML hóa đơn điện tử đầu vào, chỉ lưu khi tệp hợp lệ và người dùng xác nhận.
// Không ghi vào sổ hóa đơn nhà cung cấp (đối chiếu ba chiều) — bản ghi đứng riêng cho đến khi pháp chế chốt định dạng.
import { Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { EINVOICE_LEGAL_STATUS, EINVOICE_PARSER_CODE, parseEInvoiceXml } from './tt78-parser.js';

const PreviewInput = z.object({
  noiDungXml: z.string().min(1, 'Chưa có nội dung XML.').max(2_000_000),
});

const SaveInput = PreviewInput.extend({
  xacNhan: z.boolean().refine((value) => value === true, 'Phải xác nhận đã xem trước thì mới lưu.'),
});

function isUnique(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

@Controller()
export class EInvoiceController {
  constructor(private readonly prisma: PrismaService) {}

  /** Đọc và kiểm tra, không ghi. */
  @Post('hoa-don-dien-tu/xem-truoc')
  preview(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!me.roles.some((role) => can(me, 'CONG_NO_NCC_SUA', role.projectId) || can(me, 'CONG_NO_NCC_XEM', role.projectId))) {
      throw new ForbiddenException('Bạn không có quyền đọc thử hóa đơn điện tử.');
    }
    const { noiDungXml } = parseInput(PreviewInput, body);
    return parseEInvoiceXml(noiDungXml);
  }

  @Get('du-an/:projectId/hoa-don-dien-tu')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    if (!can(me, 'CONG_NO_NCC_XEM', projectId) && !can(me, 'CONG_NO_NCC_SUA', projectId)) {
      throw new ForbiddenException('Bạn không có quyền xem hóa đơn điện tử đầu vào của dự án này.');
    }
    const rows = await scoped.inboundEInvoice.findMany({
      where: { projectId },
      orderBy: { issuedOn: 'desc' },
      take: 200,
      include: { lines: { orderBy: { sortOrder: 'asc' } } },
    });
    return rows.map(view);
  }

  /** Lưu bản đã xem trước. Gửi lại cùng tệp XML; máy chủ đọc lại, không tin số liệu phía trình duyệt. */
  @Post('du-an/:projectId/hoa-don-dien-tu')
  async save(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    if (!can(me, 'CONG_NO_NCC_SUA', projectId)) throw new ForbiddenException('Bạn không có quyền nhập hóa đơn điện tử của dự án này.');
    const input = parseInput(SaveInput, body);
    const parsed = parseEInvoiceXml(input.noiDungXml);
    if (!parsed.hopLe || !parsed.hoaDon) {
      throw new ConflictException({ message: 'Hóa đơn chưa hợp lệ nên không lưu. Hãy xem trước và sửa tệp.', chiTiet: parsed.loi, canhBao: parsed.canhBao });
    }
    const invoice = parsed.hoaDon;
    try {
      const created = await scoped.inboundEInvoice.create({
        data: {
          projectId,
          parserCode: EINVOICE_PARSER_CODE,
          legalStatus: EINVOICE_LEGAL_STATUS,
          sellerName: invoice.nguoiBan.ten,
          sellerTaxCode: invoice.nguoiBan.mst,
          sellerAddress: invoice.nguoiBan.diaChi,
          buyerName: invoice.nguoiMua.ten,
          buyerTaxCode: invoice.nguoiMua.mst,
          series: invoice.kyHieu,
          number: invoice.so,
          issuedOn: new Date(`${invoice.ngay}T00:00:00.000Z`),
          currency: invoice.tienTe,
          amountBeforeTax: BigInt(invoice.tienHang),
          vatAmount: BigInt(invoice.tienThue),
          totalAmount: BigInt(invoice.tongTien),
          amountInWords: invoice.soTienBangChu,
          taxAuthorityCode: invoice.maCoQuanThue,
          warnings: parsed.canhBao,
          sourceXml: input.noiDungXml,
          createdById: me.userId,
          lines: {
            create: invoice.dong.map((line, index) => ({
              projectId,
              lineNo: line.stt,
              name: line.ten,
              unit: line.donVi,
              quantity: line.soLuong,
              unitPrice: BigInt(line.donGia),
              lineTotal: BigInt(line.thanhTien),
              vatRateLabel: line.thueSuat,
              sortOrder: index,
            })),
          },
        },
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      });
      await writeAudit(this.prisma, { entityType: 'InboundEInvoice', entityId: created.id, action: 'NHAP_XML', projectId, userId: me.userId, after: { kyHieu: created.series, so: created.number, tongTien: created.totalAmount.toString(), trangThaiPhapLy: EINVOICE_LEGAL_STATUS } });
      return view(created);
    } catch (error) {
      if (isUnique(error)) throw new ConflictException('Hóa đơn này (cùng mã số thuế người bán, ký hiệu và số) đã được nhập.');
      throw error;
    }
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string): Promise<void> {
    const found = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!found) throw new NotFoundException('Không tìm thấy dự án.');
  }
}

function view(row: {
  id: string;
  projectId: string;
  parserCode: string;
  legalStatus: string;
  sellerName: string;
  sellerTaxCode: string;
  sellerAddress: string | null;
  buyerName: string | null;
  buyerTaxCode: string | null;
  series: string;
  number: string;
  issuedOn: Date;
  currency: string;
  amountBeforeTax: bigint;
  vatAmount: bigint;
  totalAmount: bigint;
  amountInWords: string | null;
  taxAuthorityCode: string | null;
  warnings: unknown;
  createdAt: Date;
  lines: { lineNo: number; name: string; unit: string | null; quantity: { toFixed(n: number): string }; unitPrice: bigint; lineTotal: bigint; vatRateLabel: string | null }[];
}) {
  return {
    id: row.id,
    duAnId: row.projectId,
    maBoDoc: row.parserCode,
    trangThaiPhapLy: row.legalStatus,
    nguoiBan: row.sellerName,
    mstNguoiBan: row.sellerTaxCode,
    diaChiNguoiBan: row.sellerAddress,
    nguoiMua: row.buyerName,
    mstNguoiMua: row.buyerTaxCode,
    kyHieu: row.series,
    so: row.number,
    ngay: row.issuedOn.toISOString().slice(0, 10),
    tienTe: row.currency,
    tienHang: row.amountBeforeTax.toString(),
    tienThue: row.vatAmount.toString(),
    tongTien: row.totalAmount.toString(),
    soTienBangChu: row.amountInWords,
    maCoQuanThue: row.taxAuthorityCode,
    canhBao: row.warnings,
    lapLuc: row.createdAt,
    dong: row.lines.map((line) => ({
      stt: line.lineNo,
      ten: line.name,
      donVi: line.unit,
      soLuong: line.quantity.toFixed(4),
      donGia: line.unitPrice.toString(),
      thanhTien: line.lineTotal.toString(),
      thueSuat: line.vatRateLabel,
    })),
  };
}
