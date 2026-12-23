// M9-1 (docs/45 mục 2, 4, 5): danh mục vật tư, kho, tồn kho, sổ kho, xuất Excel tồn kho.
// - Danh mục vật tư dùng chung toàn công ty, không chứa giá: ai đăng nhập cũng tra được; sửa cần quyền KHO_DANH_MUC_SUA.
// - Kho công trình thuộc một dự án; kho công ty (projectId = null) chỉ người có vai trò toàn công ty thấy.
// - Tồn và sổ kho tính từ bút toán (StockEntry), không lưu số tồn riêng.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { readWorkbook, UnsupportedFileError, writeTableXlsx } from '../boq/excel.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { averageCost, runningBalances } from './stock-calc.js';
import { MAX_DIAMETER_MM, MIN_DIAMETER_MM, steelProblem } from './steel-calc.js';
import { parseSteelExcel } from './steel-excel.js';
import { canSeeStockPrice, materialView, materialsById, scaled, stockRows, stockWarehouse, warehouseView } from './stock-queries.js';

const zFactor = z
  .union([z.string(), z.number()])
  .transform((v) => String(v))
  .refine((v) => /^\d+([.,]\d{1,4})?$/.test(v) && (parseQuantity(v) ?? 0n) > 0n, 'Hệ số quy đổi phải là số dương, tối đa 4 chữ số lẻ.');

const MaterialInput = z.object({
  ma: z.string().trim().min(1).max(50),
  ten: z.string().trim().min(1).max(300),
  donVi: z.string().trim().min(1).max(30),
  nhom: z.string().trim().max(100).nullable().optional(),
  donViQuyDoi: z.string().trim().max(30).nullable().optional(),
  heSoQuyDoi: zFactor.nullable().optional(),
  // M6-2, PL-06: vật tư thuộc diện phải có chứng nhận hợp quy (người có quyền danh mục đánh dấu).
  thuocDienHopQuy: z.boolean().optional(),
  // M32-12 (docs/67 mục 3.6, 4.7 điểm 4): đường kính (mm) và đơn trọng (kg/m, tối đa 4 chữ số lẻ). Không có giá trị mặc định.
  duongKinhMm: z.number().int().min(MIN_DIAMETER_MM, 'Đường kính từ 1 đến 100 mm.').max(MAX_DIAMETER_MM, 'Đường kính từ 1 đến 100 mm.').nullable().optional(),
  donTrongKgM: z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .refine((v) => /^\d+([.,]\d{1,4})?$/.test(v), 'Đơn trọng phải là số dương, tối đa 4 chữ số lẻ.')
    .transform((v) => parseQuantity(v)!)
    .nullable()
    .optional(),
});
const MaterialUpdate = MaterialInput.omit({ ma: true }).partial().extend({ dangDung: z.boolean().optional() });

const WarehouseInput = z.object({
  ma: z.string().trim().min(1).max(50),
  ten: z.string().trim().min(1).max(300),
  loai: z.enum(['CONG_TY', 'CONG_TRINH']),
  projectId: zUuid.nullable().optional(),
  diaDiem: z.string().trim().max(300).nullable().optional(),
});
const WarehouseUpdate = z.object({ ten: z.string().trim().min(1).max(300).optional(), diaDiem: z.string().trim().max(300).nullable().optional(), dangDung: z.boolean().optional() });

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002' || (error instanceof Error && /Unique constraint/i.test(error.message));
}

function checkAlt(unit: string | null | undefined, factor: string | null | undefined): void {
  if (Boolean(unit) !== Boolean(factor)) throw new BadRequestException('Đơn vị quy đổi và hệ số quy đổi phải ghi cùng nhau.');
}

/** Trần của danh sách vật tư. Các ô chọn vật tư tải cả danh mục một lần, nên vật tư nằm ngoài trần sẽ không chọn được mà không có báo lỗi:
 * mức 2.000 trước đây thấp hơn danh mục thật của một công ty xây lắp (RS-2312). */
const MATERIAL_LIST_LIMIT = 20_000;

@Controller()
export class WarehousesController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Danh mục vật tư

  @Get('vat-tu')
  async materials(@Query('tim') search?: string, @Query('nhom') group?: string, @Query('tatCa') all?: string) {
    const q = search?.trim();
    const rows = await this.prisma.material.findMany({
      where: {
        ...(all === '1' ? {} : { active: true }),
        ...(group ? { group } : {}),
        ...(q ? { OR: [{ code: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }] } : {}),
      },
      orderBy: { code: 'asc' },
      take: MATERIAL_LIST_LIMIT,
    });
    return rows.map(materialView);
  }

  @Post('vat-tu')
  async createMaterial(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!canAnywhere(me, 'KHO_DANH_MUC_SUA')) throw new ForbiddenException('Bạn không có quyền sửa danh mục vật tư (cần quyền KHO_DANH_MUC_SUA).');
    const input = parseInput(MaterialInput, body);
    checkAlt(input.donViQuyDoi, input.heSoQuyDoi);
    const steel = steelProblem(input.donVi, input.donTrongKgM ?? null, input.duongKinhMm ?? null);
    if (steel) throw new BadRequestException(steel);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.material.create({
          data: { code: input.ma, name: input.ten, unit: input.donVi, group: input.nhom || null, altUnit: input.donViQuyDoi || null, altFactor: input.heSoQuyDoi ? formatQuantity(parseQuantity(input.heSoQuyDoi)!) : null, conformityRequired: input.thuocDienHopQuy ?? false, diameterMm: input.duongKinhMm ?? null, unitWeightKgPerM: input.donTrongKgM != null ? formatQuantity(input.donTrongKgM) : null, createdById: me.userId },
        });
        await writeAudit(tx, { entityType: 'Material', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: created });
        return materialView(created);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(`Mã vật tư "${input.ma}" đã có.`);
      throw error;
    }
  }

  /** Sửa tên, nhóm, quy đổi, ngừng dùng. Mã và đơn vị chính không đổi được khi vật tư đã có bút toán (số trên sổ sẽ sai nghĩa). */
  @Patch('vat-tu/:id')
  async updateMaterial(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    if (!canAnywhere(me, 'KHO_DANH_MUC_SUA')) throw new ForbiddenException('Bạn không có quyền sửa danh mục vật tư (cần quyền KHO_DANH_MUC_SUA).');
    const before = zUuid.safeParse(id).success ? await this.prisma.material.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy vật tư.');
    const input = parseInput(MaterialUpdate, body);
    // M32-12 (docs/67 mục 4.7 điểm 3): vật tư đã có phiếu (kể cả phiếu nháp) hoặc bút toán thì không đổi đơn vị chính.
    if (input.donVi !== undefined && input.donVi !== before.unit && ((await this.prisma.stockEntry.count({ where: { materialId: id } })) > 0 || (await this.prisma.stockVoucherLine.count({ where: { materialId: id } })) > 0)) {
      throw new ConflictException('Vật tư đã có phiếu kho nên không đổi được đơn vị chính. Hãy lập mã vật tư mới.');
    }
    // Đổi đơn trọng không đổi phiếu cũ (dòng phiếu đã chụp đơn trọng); AuditLog ghi giá trị cũ – mới.
    const unitWeight = input.donTrongKgM !== undefined ? input.donTrongKgM : before.unitWeightKgPerM ? scaled(before.unitWeightKgPerM) : null;
    const diameter = input.duongKinhMm !== undefined ? input.duongKinhMm : before.diameterMm;
    const steel = steelProblem(input.donVi ?? before.unit, unitWeight, diameter);
    if (steel) throw new BadRequestException(steel);
    const altUnit = input.donViQuyDoi !== undefined ? input.donViQuyDoi || null : before.altUnit;
    const altFactor = input.heSoQuyDoi !== undefined ? (input.heSoQuyDoi ? formatQuantity(parseQuantity(input.heSoQuyDoi)!) : null) : before.altFactor ? before.altFactor.toFixed(4) : null;
    checkAlt(altUnit, altFactor);
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.material.update({
        where: { id },
        data: { name: input.ten, unit: input.donVi, group: input.nhom === undefined ? undefined : input.nhom || null, altUnit, altFactor, active: input.dangDung, conformityRequired: input.thuocDienHopQuy, diameterMm: diameter, unitWeightKgPerM: unitWeight !== null ? formatQuantity(unitWeight) : null },
      });
      await writeAudit(tx, { entityType: 'Material', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after });
      return materialView(after);
    });
  }

  /**
   * M32-13 (docs/67 mục 6.12): nhập đường kính, đơn trọng của danh mục từ Excel. Gửi tệp (trường "tep"): mặc định chỉ XEM TRƯỚC;
   * thêm ?ghi=1 mới ghi, và chỉ khi tệp không còn lỗi nào (còn lỗi thì không ghi dòng nào). Mỗi vật tư đổi ghi một dòng AuditLog cũ – mới.
   */
  @Post('vat-tu/nhap-don-trong/excel')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async steelExcel(@CurrentUser() me: UserContext, @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined, @Query('ghi') commit?: string) {
    if (!canAnywhere(me, 'KHO_DANH_MUC_SUA')) throw new ForbiddenException('Bạn không có quyền sửa danh mục vật tư (cần quyền KHO_DANH_MUC_SUA).');
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp Excel (trường "tep").');
    let sheets;
    try {
      sheets = await readWorkbook(file.buffer);
    } catch (error) {
      if (error instanceof UnsupportedFileError) throw new BadRequestException(error.message);
      throw error;
    }
    const materials = await this.prisma.material.findMany();
    const byCode = new Map(materials.map((m) => [m.code.trim().toLowerCase(), { id: m.id, code: m.code, unit: m.unit }]));
    const byId = new Map(materials.map((m) => [m.id, m]));
    const parsed = parseSteelExcel(sheets, byCode);
    const write = commit === '1' && parsed.errors.length === 0 && parsed.rows.length > 0;
    if (write) {
      await this.prisma.$transaction(async (tx) => {
        for (const row of parsed.rows) {
          const before = byId.get(row.materialId)!;
          const after = await tx.material.update({
            where: { id: row.materialId },
            data: {
              diameterMm: row.diameterMm ?? before.diameterMm,
              unitWeightKgPerM: row.unitWeight !== null ? formatQuantity(row.unitWeight) : before.unitWeightKgPerM ? before.unitWeightKgPerM.toFixed(4) : null,
            },
          });
          await writeAudit(tx, { entityType: 'Material', entityId: row.materialId, action: 'SUA', projectId: null, userId: me.userId, before, after });
        }
      });
    }
    return {
      trangTinh: parsed.sheetName,
      soDongDoc: parsed.rowCount,
      soDongHopLe: parsed.rows.length,
      loi: parsed.errors,
      daGhi: write,
      soCapNhat: write ? parsed.rows.length : 0,
      xemTruoc: parsed.rows.map((r) => {
        const old = byId.get(r.materialId)!;
        return { dong: r.rowNumber, ma: r.code, ten: old.name, donVi: r.unit, duongKinhMm: r.diameterMm, donTrongKgM: r.unitWeight !== null ? formatQuantity(r.unitWeight) : null, donTrongCu: old.unitWeightKgPerM ? formatQuantity(scaled(old.unitWeightKgPerM)) : null };
      }),
    };
  }

  // ---------------------------------------------------------------- Kho

  /** Các kho người gọi được xem: kho của dự án có quyền KHO_XEM; kho công ty nếu có quyền đó ở mức toàn công ty. */
  @Get('kho')
  async warehouses(@CurrentUser() me: UserContext, @Query('projectId') projectId?: string) {
    const rows = await this.prisma.forUser(me).warehouse.findMany({ where: projectId && zUuid.safeParse(projectId).success ? { projectId } : {}, orderBy: { code: 'asc' } });
    return rows.filter((w) => can(me, 'KHO_XEM', w.projectId)).map(warehouseView);
  }

  @Post('kho')
  async createWarehouse(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(WarehouseInput, body);
    const projectId = input.projectId ?? null;
    if ((input.loai === 'CONG_TRINH') !== (projectId !== null)) throw new BadRequestException('Kho công trình phải gắn một dự án; kho công ty thì không gắn dự án.');
    const scoped = this.prisma.forUser(me);
    if (projectId && !(await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
    requirePermission(me, 'KHO_DANH_MUC_SUA', projectId);
    try {
      return await scoped.$transaction(async (tx) => {
        const created = await tx.warehouse.create({ data: { projectId, code: input.ma, name: input.ten, kind: input.loai, location: input.diaDiem || null, createdById: me.userId } });
        await writeAudit(tx, { entityType: 'Warehouse', entityId: created.id, action: 'TAO', projectId, userId: me.userId, after: created });
        return warehouseView(created);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(`Mã kho "${input.ma}" đã có.`);
      throw error;
    }
  }

  @Patch('kho/:id')
  async updateWarehouse(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await stockWarehouse(scoped, me, id, 'KHO_DANH_MUC_SUA');
    const input = parseInput(WarehouseUpdate, body);
    return scoped.$transaction(async (tx) => {
      const after = await tx.warehouse.update({ where: { id }, data: { name: input.ten, location: input.diaDiem === undefined ? undefined : input.diaDiem || null, active: input.dangDung } });
      await writeAudit(tx, { entityType: 'Warehouse', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after });
      return warehouseView(after);
    });
  }

  // ---------------------------------------------------------------- Tồn kho, sổ kho

  @Get('kho/:id/ton')
  async stock(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const warehouse = await stockWarehouse(scoped, me, id, 'KHO_XEM');
    const showPrice = canSeeStockPrice(me, warehouse.projectId);
    const rows = await stockRows(scoped, warehouse, showPrice);
    return { kho: warehouseView(warehouse), daCheGia: !showPrice, tongGiaTri: showPrice ? rows.reduce((a, r) => a + (r.giaTri ?? 0n), 0n) : null, dong: rows };
  }

  /** Tồn kho theo công trình: mọi kho của dự án (docs/45 mục 5). */
  @Get('du-an/:projectId/ton-kho')
  async projectStock(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    if (!zUuid.safeParse(projectId).success || !(await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
    requirePermission(me, 'KHO_XEM', projectId);
    const showPrice = canSeeStockPrice(me, projectId);
    const warehouses = await scoped.warehouse.findMany({ where: { projectId }, orderBy: { code: 'asc' } });
    const result = [];
    for (const w of warehouses) result.push({ kho: warehouseView(w), dong: await stockRows(scoped, w, showPrice) });
    return { projectId, daCheGia: !showPrice, kho: result };
  }

  /**
   * Sổ kho: các bút toán theo thứ tự ghi sổ kèm số dư sau từng bút toán của vật tư đó. Lọc theo vật tư và khoảng ngày chứng từ;
   * số dư luôn tính từ đầu sổ.
   */
  @Get('kho/:id/so-kho')
  async ledger(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('vatTuId') materialId?: string, @Query('tu') from?: string, @Query('den') to?: string) {
    const scoped = this.prisma.forUser(me);
    const warehouse = await stockWarehouse(scoped, me, id, 'KHO_XEM');
    const showPrice = canSeeStockPrice(me, warehouse.projectId);
    if (materialId && !zUuid.safeParse(materialId).success) throw new BadRequestException('Mã vật tư không hợp lệ.');
    const isDate = (v?: string) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v);
    if (!isDate(from) || !isDate(to)) throw new BadRequestException('Ngày phải có dạng YYYY-MM-DD.');
    const entries = await scoped.stockEntry.findMany({ where: { warehouseId: id, ...(materialId ? { materialId } : {}) }, orderBy: { seq: 'asc' } });
    const materials = await materialsById(scoped, entries.map((e) => e.materialId));
    // Phiếu điều chuyển từ kho của dự án khác nằm ngoài phạm vi xem của người gọi: chỉ lấy số phiếu, loại phiếu để ghi trên sổ.
    const vouchers = new Map((await this.prisma.stockVoucher.findMany({ where: { id: { in: [...new Set(entries.map((e) => e.voucherId))] } }, select: { id: true, number: true, kind: true, warehouseId: true } })).map((v) => [v.id, v]));
    const byMaterial = new Map<string, typeof entries>();
    for (const e of entries) byMaterial.set(e.materialId, [...(byMaterial.get(e.materialId) ?? []), e]);
    const rows = [...byMaterial.values()].flatMap((list) =>
      runningBalances(list.map((e) => ({ e, quantity: scaled(e.quantity), value: e.value }))).map((r) => {
        const { e } = r.entry;
        const m = materials.get(e.materialId);
        const v = vouchers.get(e.voucherId);
        return {
          thuTu: e.seq,
          ngay: e.date,
          ghiSoLuc: e.createdAt,
          phieuId: e.voucherId,
          soPhieu: v?.number ?? '',
          loaiPhieu: v?.kind ?? null,
          phieuCuaKhoKhac: v ? v.warehouseId !== id : false,
          vatTuId: e.materialId,
          maVatTu: m?.code ?? '',
          tenVatTu: m?.name ?? '',
          donVi: m?.unit ?? '',
          soLuong: formatQuantity(r.entry.quantity),
          giaTri: showPrice ? e.value : null,
          tonSau: formatQuantity(r.balanceQuantity),
          giaTriTonSau: showPrice ? r.balanceValue : null,
          giaBinhQuanSau: showPrice ? averageCost({ quantity: r.balanceQuantity, value: r.balanceValue }) : null,
        };
      }),
    );
    const day = (d: Date) => d.toISOString().slice(0, 10);
    return {
      kho: warehouseView(warehouse),
      daCheGia: !showPrice,
      dong: rows.filter((r) => (!from || day(r.ngay) >= from) && (!to || day(r.ngay) <= to)).sort((a, b) => a.thuTu - b.thuTu),
    };
  }

  /** Xuất Excel bảng tồn. Người không có quyền xem giá: tệp không có cột giá (bài kiểm thử 8). Bố cục riêng của phần mềm. */
  @Get('kho/:id/ton/xuat-excel')
  async exportStock(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    const scoped = this.prisma.forUser(me);
    const warehouse = await stockWarehouse(scoped, me, id, 'KHO_XEM');
    const showPrice = canSeeStockPrice(me, warehouse.projectId);
    const rows = await stockRows(scoped, warehouse, showPrice);
    const columns = [
      { header: 'Mã vật tư', key: 'ma', width: 16 },
      { header: 'Tên vật tư', key: 'ten', width: 40 },
      { header: 'Đơn vị', key: 'donVi', width: 10 },
      { header: 'Nhóm', key: 'nhom', width: 18 },
      { header: 'Tồn', key: 'soLuong', width: 16 },
      ...(showPrice ? [{ header: 'Giá bình quân (đồng)', key: 'giaBinhQuan', width: 22 }, { header: 'Giá trị tồn (đồng)', key: 'giaTri', width: 22 }] : []),
    ];
    // Tiền ghi dạng chữ số (chuỗi) để số lớn không mất đồng nào khi Excel đổi sang số thực.
    const data = rows.map((r) => ({ ...r, giaTri: r.giaTri === null ? null : r.giaTri.toString(), giaBinhQuan: r.giaBinhQuan === null ? null : r.giaBinhQuan.toString() }));
    const buffer = await writeTableXlsx('Ton kho', `Tồn kho ${warehouse.code} – ${warehouse.name}`, columns, data);
    await writeAudit(scoped, { entityType: 'Warehouse', entityId: id, action: 'XUAT_EXCEL_TON', projectId: warehouse.projectId, userId: me.userId, after: { coGia: showPrice, soDong: rows.length } });
    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="ton-kho-${encodeURIComponent(warehouse.code)}.xlsx"`,
    });
  }
}
