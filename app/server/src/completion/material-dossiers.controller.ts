// M6-2 (docs/46 mục M6; PL-06): hồ sơ vật liệu theo lô — nhà cung cấp, chứng từ xuất xứ, chất lượng, kết quả thí nghiệm,
// chứng nhận hợp quy (chỉ bắt buộc khi vật tư được đánh dấu thuộc diện); liên kết phiếu nhập kho M9 và biên bản nghiệm thu M3.
// - Chứng từ là tệp đính kèm theo từng loại (đối tượng MaterialDocOrigin, MaterialDocQuality, MaterialDocTest, MaterialDocConformity).
// - Chứng từ nào bắt buộc là cấu hình CHUA-DOI-CHIEU (cau-hinh/ho-so-vat-lieu). Thiếu chỉ CẢNH BÁO, không chặn nghiệp vụ nào.
// - Hồ sơ không có đơn giá, giá trị: ai xem được dự án thì xem được (thủ kho không thấy giá vẫn xem được hồ sơ lô).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { numberOf } from '../fieldwork/fieldwork-calc.js';
import { historyOf, projectOr404, ReasonInput, userNames, zOptionalText, zText } from '../fieldwork/fieldwork-queries.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { materialDocConfig, lotViews, type LotRow } from './records-queries.js';
import { MATERIAL_DOC_ATTACHMENT, MATERIAL_DOC_SETTING_KEY, MATERIAL_DOC_STATUS, type MaterialDocConfig } from './records-calc.js';

const zQuantity = z
  .union([z.string(), z.number()])
  .transform((v) => String(v))
  .refine((v) => /^\d+([.,]\d{1,4})?$/.test(v) && (parseQuantity(v) ?? 0n) > 0n, 'Số lượng phải là số dương, tối đa 4 chữ số lẻ.');

const LotInput = z.object({
  vatTuId: zUuid,
  soLo: zText(100, 'Phải ghi số lô.'),
  nhaCungCapId: zUuid.nullable().optional(),
  tenNhaCungCap: zOptionalText(300),
  nhaSanXuat: zOptionalText(300),
  soLuong: zQuantity.nullable().optional(),
  ngayNhap: zDate.nullable().optional(),
  phieuNhapId: zUuid.nullable().optional(),
  bienBanNghiemThuIds: z.array(zUuid).max(200).optional(),
  hangMucId: zUuid.nullable().optional(),
  ketQuaThiNghiem: z.enum(['DAT', 'KHONG_DAT']).nullable().optional(),
  ghiChuThiNghiem: zOptionalText(2000),
  ghiChu: zOptionalText(2000),
});
const ConfigInput = z.object({ batBuoc: z.array(z.enum(['XUAT_XU', 'CHAT_LUONG', 'THI_NGHIEM'])).max(3) });

async function lotOr404(scoped: ScopedPrisma, id: string): Promise<LotRow> {
  const row = zUuid.safeParse(id).success ? await scoped.materialDossier.findUnique({ where: { id } }) : null;
  if (!row) throw new NotFoundException('Không tìm thấy hồ sơ vật liệu.');
  return row;
}

@Controller()
export class MaterialDossiersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/ho-so-vat-lieu')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('vatTuId') materialId?: string, @Query('gomHuy') withCancelled?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const rows = await scoped.materialDossier.findMany({
      where: { projectId, ...(materialId && zUuid.safeParse(materialId).success ? { materialId } : {}), ...(withCancelled === '1' ? {} : { cancelledAt: null }) },
      orderBy: { seq: 'desc' }, take: 2000,
    });
    return lotViews(scoped, rows);
  }

  @Get('ho-so-vat-lieu/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    return this.view(scoped, await lotOr404(scoped, id));
  }

  @Post('du-an/:projectId/ho-so-vat-lieu')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'HO_SO_VAT_LIEU_SUA', projectId);
    const input = parseInput(LotInput, body);
    await this.assertLinks(scoped, projectId, input);
    const created = await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
      const seq = ((await tx.materialDossier.aggregate({ where: { projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const row = await tx.materialDossier.create({ data: { projectId, seq, number: numberOf('HSVL', seq), ...dataOf(input), createdById: me.userId } });
      await writeAudit(tx, { entityType: 'MaterialDossier', entityId: row.id, action: 'LAP', projectId, userId: me.userId, after: row });
      return row;
    });
    return this.view(scoped, await lotOr404(scoped, created.id));
  }

  @Put('ho-so-vat-lieu/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await lotOr404(scoped, id);
    requirePermission(me, 'HO_SO_VAT_LIEU_SUA', row.projectId);
    if (row.cancelledAt) throw new ConflictException('Hồ sơ đã hủy nên không sửa được.');
    const input = parseInput(LotInput, body);
    await this.assertLinks(scoped, row.projectId, input);
    await scoped.$transaction(async (tx) => {
      const saved = await tx.materialDossier.update({ where: { id }, data: dataOf(input) });
      await writeAudit(tx, { entityType: 'MaterialDossier', entityId: id, action: 'SUA', projectId: row.projectId, userId: me.userId, before: row, after: saved });
    });
    return this.view(scoped, await lotOr404(scoped, id));
  }

  /** Hủy hồ sơ lập nhầm, phải ghi lý do; bản ghi và tệp vẫn giữ. Hồ sơ đã hủy không còn tính vào hồ sơ hoàn thành. */
  @Post('ho-so-vat-lieu/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await lotOr404(scoped, id);
    requirePermission(me, 'HO_SO_VAT_LIEU_SUA', row.projectId);
    if (row.cancelledAt) throw new ConflictException('Hồ sơ đã hủy rồi.');
    const { lyDo } = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      await tx.materialDossier.update({ where: { id }, data: { cancelledAt: new Date(), cancelReason: lyDo } });
      await writeAudit(tx, { entityType: 'MaterialDossier', entityId: id, action: 'HUY', projectId: row.projectId, userId: me.userId, after: { ghiChu: lyDo } });
    });
    return this.view(scoped, await lotOr404(scoped, id));
  }

  // ---------------------------------------------------------------- Cấu hình (toàn công ty)

  @Get('cau-hinh/ho-so-vat-lieu')
  getConfig(@CurrentUser() me: UserContext) {
    return materialDocConfig(this.prisma.forUser(me));
  }

  @Put('cau-hinh/ho-so-vat-lieu')
  async setConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được danh sách chứng từ bắt buộc của hồ sơ vật liệu.');
    const input = parseInput(ConfigInput, body);
    const scoped = this.prisma.forUser(me);
    const before = await materialDocConfig(scoped);
    // Trạng thái đối chiếu không tự đổi được ở đây.
    const value: MaterialDocConfig = { trangThaiDoiChieu: MATERIAL_DOC_STATUS, batBuoc: (['XUAT_XU', 'CHAT_LUONG', 'THI_NGHIEM'] as const).filter((k) => input.batBuoc.includes(k)) };
    await this.prisma.appSetting.upsert({ where: { key: MATERIAL_DOC_SETTING_KEY }, create: { key: MATERIAL_DOC_SETTING_KEY, value: { ...value } }, update: { value: { ...value } } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: MATERIAL_DOC_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    return materialDocConfig(scoped);
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  /** Vật tư, nhà cung cấp phải có trong danh mục; phiếu nhập, biên bản nghiệm thu, hạng mục phải thuộc đúng dự án. */
  private async assertLinks(scoped: ScopedPrisma, projectId: string, input: z.infer<typeof LotInput>): Promise<void> {
    const problems: string[] = [];
    if (!(await this.prisma.material.findUnique({ where: { id: input.vatTuId }, select: { id: true } }))) problems.push('Không tìm thấy vật tư trong danh mục.');
    if (input.nhaCungCapId && !(await this.prisma.partner.findUnique({ where: { id: input.nhaCungCapId }, select: { id: true } }))) problems.push('Không tìm thấy nhà cung cấp.');
    if (input.hangMucId && !(await scoped.wbsNode.findFirst({ where: { id: input.hangMucId, projectId }, select: { id: true } }))) problems.push('Không tìm thấy hạng mục trong dự án.');
    if (input.phieuNhapId) {
      const voucher = await scoped.stockVoucher.findFirst({ where: { id: input.phieuNhapId, projectId, kind: 'PHIEU_NHAP' }, select: { lines: { select: { materialId: true } } } });
      if (!voucher) problems.push('Không tìm thấy phiếu nhập kho trong dự án.');
      else if (!voucher.lines.some((l) => l.materialId === input.vatTuId)) problems.push('Phiếu nhập kho không có vật tư này.');
    }
    const recordIds = [...new Set(input.bienBanNghiemThuIds ?? [])];
    if (recordIds.length && (await scoped.acceptanceRecord.count({ where: { id: { in: recordIds }, projectId } })) !== recordIds.length) problems.push('Có biên bản nghiệm thu không thuộc dự án.');
    if (problems.length) throw new BadRequestException({ message: 'Hồ sơ vật liệu chưa hợp lệ.', chiTiet: problems });
  }

  private async view(scoped: ScopedPrisma, row: LotRow) {
    const [view] = await lotViews(scoped, [row]);
    const names = await userNames(this.prisma, [row.createdById]);
    // Lịch sử gồm cả các lần đính kèm chứng từ (ghi theo từng loại đối tượng đính kèm, cùng mã hồ sơ lô).
    const history = (await Promise.all(['MaterialDossier', ...Object.values(MATERIAL_DOC_ATTACHMENT)].map((entityType) => historyOf(scoped, this.prisma, entityType, row.id)))).flat();
    history.sort((a, b) => a.luc.getTime() - b.luc.getTime());
    return { ...view, nguoiLap: row.createdById ? (names.get(row.createdById) ?? null) : null, lichSu: history };
  }
}

function dataOf(input: z.infer<typeof LotInput>) {
  return {
    materialId: input.vatTuId, lotNumber: input.soLo, supplierId: input.nhaCungCapId ?? null, supplierName: input.tenNhaCungCap || null, manufacturer: input.nhaSanXuat || null,
    quantity: input.soLuong ? formatQuantity(parseQuantity(input.soLuong)!) : null, receivedDate: input.ngayNhap ?? null, stockVoucherId: input.phieuNhapId ?? null,
    acceptanceRecordIds: [...new Set(input.bienBanNghiemThuIds ?? [])], wbsNodeId: input.hangMucId ?? null, testResult: input.ketQuaThiNghiem ?? null, testNote: input.ghiChuThiNghiem || null, note: input.ghiChu || null,
  };
}
