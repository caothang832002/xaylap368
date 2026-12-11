// M16-1 (docs/51 mục M16.3, M16.4, M16.5; MIX-01): trạm trộn, cấp phối có phiên bản và căn cứ duyệt, đơn giá chuyển nội bộ, mẻ trộn nhập
// tay, sai số cân và mẻ cần xử lý, gom tiêu hao nguyên liệu thành phiếu xuất kho NHÁP (M9).
// - Trạm là danh mục toàn công ty (không theo dự án). Xem: TRAM_TRON_XEM, TRAM_TRON_GHI hoặc CAP_PHOI_SUA ở ít nhất một dự án hoặc toàn
//   công ty. Ở đây không có số tiền nào ngoài đơn giá chuyển nội bộ, mà đơn giá chỉ người có DON_GIA_NOI_BO_XEM thấy (người khác nhận null).
// - Lập, sửa trạm và cấu hình tramTron: TRAM_TRON_GHI / CAP_PHOI_SUA ở vai trò toàn công ty.
// - Kho nguyên liệu phải là kho công ty (projectId null) để nguyên liệu xuất cho trạm không ghi vào chi phí dự án (docs/51 M16.4).
// - Phiên bản cấp phối đã duyệt không sửa; mẻ luôn lấy phiên bản đã duyệt hiệu lực tại ngày trộn, người ghi không chọn phiên bản khác.
// - M16-1b: nhập tệp xuất từ máy tính điều khiển trạm (mixing-import.ts) — xem trước rồi mới ghi; mẻ trùng số cùng trạm cùng ngày bỏ qua
//   và báo; có dòng lỗi thì không ghi dòng nào. Nhắc TRAM_TRON ở trung tâm nhắc hạn: mixing-reminders.ts.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpException, NotFoundException, Param, Patch, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import { canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { readWorkbook, UnsupportedFileError } from '../boq/excel.js';
import type { BoqSheet } from '../boq/readers/types.js';
import { batchKey, detectStationHeader, findDuplicates, parseStationRows, StationMappingInput, type StationColumnMapping } from './mixing-import.js';
import { NUMBER_PREFIX } from '../stock/stock-vouchers.controller.js';
import {
  aggregateConsumption,
  DEFAULT_MIXING_CONFIG,
  designVersionAt,
  evaluateTolerance,
  exactTarget,
  MIXING_SETTING_KEY,
  MixingConfigInput,
  mixingConfigOf,
  roundToQuantity,
  transferPriceAt,
  vietnamDayOf,
  type MixingConfig,
} from './mixing-calc.js';

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
/** Khối lượng: chuỗi hoặc số thập phân (dấu chấm hoặc phẩy), tối đa 4 chữ số lẻ → bigint × 10.000. */
const zQty = (label: string, allowZero = true) =>
  z.union([z.string(), z.number()]).transform((value, ctx) => {
    const scaled = parseQuantity(String(value));
    if (scaled === null || scaled < 0n || (!allowZero && scaled === 0n)) {
      ctx.addIssue({ code: 'custom', message: `${label} phải là số ${allowZero ? 'không âm' : 'lớn hơn 0'}.` });
      return z.NEVER;
    }
    return scaled;
  });

const PlantInput = z
  .object({
    ma: z.string().trim().min(1, 'Phải ghi mã trạm.').max(50),
    ten: z.string().trim().min(1, 'Phải ghi tên trạm.').max(300),
    loaiSanPham: z.string().trim().min(1, 'Phải chọn loại sản phẩm.').max(40),
    diaDiem: zText(500),
    khoId: zUuid,
    canMayId: zUuid.nullable().optional(),
    truongTramId: zUuid.nullable().optional(),
  })
  .strict();
const PlantUpdate = PlantInput.omit({ ma: true }).partial().extend({ dangDung: z.boolean().optional() }).strict();

const ComponentInput = z
  .object({
    vatTuId: zUuid,
    khoiLuong: zQty('Khối lượng cho một đơn vị sản phẩm'),
    saiSoChoPhep: z.number().int().min(0).max(10_000).nullable().optional(),
  })
  .strict();
const DesignBody = z
  .object({
    tenSanPham: z.string().trim().min(1, 'Phải ghi tên sản phẩm (ví dụ mác bê tông).').max(300),
    donVi: z.enum(['M3', 'TAN']),
    hieuLucTu: zDate,
    hieuLucDen: zDate.nullable().optional(),
    ghiChu: zText(2000),
    thanhPhan: z.array(ComponentInput).min(1, 'Cấp phối phải có ít nhất một thành phần.').max(50),
  })
  .strict();
const DesignInput = DesignBody.extend({ ma: z.string().trim().min(1, 'Phải ghi mã cấp phối.').max(50) }).strict();
const ApproveInput = z
  .object({
    soVanBan: z.string().trim().min(1, 'Phải ghi số văn bản duyệt cấp phối.').max(100),
    ngayVanBan: zDate,
    benDuyet: z.string().trim().min(1, 'Phải ghi bên duyệt (tư vấn giám sát, chủ đầu tư, phòng thí nghiệm…).').max(300),
  })
  .strict();
const NewVersionInput = z.object({ hieuLucTu: zDate, hieuLucDen: zDate.nullable().optional() }).strict();
const PriceInput = z.object({ maCapPhoi: z.string().trim().min(1).max(50), tuNgay: zDate, donGia: zMoney, ghiChu: zText(1000) }).strict();

const BatchComponentInput = z
  .object({
    vatTuId: zUuid,
    thucCan: zQty('Khối lượng thực cân'),
    /** Khối lượng đặt do máy trạm ghi sẵn; trống thì tính = thành phần cấp phối × khối lượng mẻ. */
    dat: zQty('Khối lượng đặt').nullable().optional(),
    soLo: zText(100),
  })
  .strict();
const BatchInput = z
  .object({
    so: z.string().trim().min(1, 'Phải ghi số mẻ.').max(50),
    thoiDiemTron: z.string().datetime({ offset: true, message: 'Thời điểm trộn phải có dạng ngày giờ ISO có múi giờ.' }),
    maCapPhoi: z.string().trim().min(1, 'Phải chọn cấp phối.').max(50),
    khoiLuong: zQty('Khối lượng sản phẩm của mẻ', false),
    doAm: z.union([z.string(), z.number()]).nullable().optional(),
    thanhPhan: z.array(BatchComponentInput).min(1, 'Phải ghi khối lượng thực cân.').max(50),
  })
  .strict();
const ResolveInput = z.object({ cachXuLy: z.string().trim().min(1, 'Phải ghi cách xử lý.').max(2000) }).strict();
const ConsumeInput = z.object({ ngay: zDate }).strict();
/** Trường đi kèm tệp trạm (multipart: mọi trường là chuỗi). */
const StationFileFields = z
  .object({
    trangTinh: z.string().trim().max(100).optional(),
    dongTieuDe: z.coerce.number().int().min(1).max(1000).optional(),
    banGhep: z.string().max(20_000).optional(),
    luuBanGhep: z.enum(['true', 'false']).optional(),
  })
  .passthrough();
const SavedStationMapping = z.object({ trangTinh: z.string().nullable(), dongTieuDe: z.number().int().min(1), banGhep: StationMappingInput });
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
interface UploadedExcel {
  originalname: string;
  buffer: Buffer;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const vnDate = (d: Date) => iso(d)!.split('-').reverse().join('/');
const qtyOf = (d: { toFixed(n: number): string }) => BigInt(d.toFixed(4).replace('.', ''));

export async function mixingConfig(prisma: PrismaService): Promise<MixingConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: MIXING_SETTING_KEY } });
  return mixingConfigOf(row?.value);
}

type DesignRow = Awaited<ReturnType<PrismaService['mixDesign']['findUniqueOrThrow']>> & {
  components: Awaited<ReturnType<PrismaService['mixDesignComponent']['findUniqueOrThrow']>>[];
};

@Controller()
export class MixingController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Quyền

  private requireView(me: UserContext): void {
    if (!(['TRAM_TRON_XEM', 'TRAM_TRON_GHI', 'CAP_PHOI_SUA'] as const).some((p) => canAnywhere(me, p))) {
      throw new ForbiddenException('Bạn không có quyền xem trạm trộn (cần quyền TRAM_TRON_XEM).');
    }
  }

  private requireDesignEdit(me: UserContext): void {
    if (!canAnywhere(me, 'CAP_PHOI_SUA')) throw new ForbiddenException('Bạn không có quyền sửa cấp phối (cần quyền CAP_PHOI_SUA).');
  }

  private requireRecord(me: UserContext): void {
    if (!canAnywhere(me, 'TRAM_TRON_GHI')) throw new ForbiddenException('Bạn không có quyền ghi mẻ trộn (cần quyền TRAM_TRON_GHI).');
  }

  private seesPrice(me: UserContext): boolean {
    return canAnywhere(me, 'DON_GIA_NOI_BO_XEM');
  }

  // ---------------------------------------------------------------- Cấu hình tramTron

  @Get('cau-hinh-tram-tron')
  async getConfig(@CurrentUser() me: UserContext) {
    this.requireView(me);
    return { ...(await mixingConfig(this.prisma)), macDinh: DEFAULT_MIXING_CONFIG };
  }

  @Put('cau-hinh-tram-tron')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'CAP_PHOI_SUA', null);
    const before = await mixingConfig(this.prisma);
    const value = parseInput(MixingConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: MIXING_SETTING_KEY }, create: { key: MIXING_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: MIXING_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  // ---------------------------------------------------------------- Trạm

  @Get('tram-tron')
  async listPlants(@CurrentUser() me: UserContext) {
    this.requireView(me);
    const rows = await this.prisma.mixingPlant.findMany({ orderBy: { code: 'asc' } });
    const open = await this.prisma.mixBatch.groupBy({ by: ['plantId'], where: { status: 'CAN_XU_LY' }, _count: { _all: true } });
    const openOf = new Map(open.map((r) => [r.plantId, r._count._all]));
    return rows.map((p) => ({ ...this.plantView(p), soMeCanXuLy: openOf.get(p.id) ?? 0 }));
  }

  /**
   * TT-UI-1 (docs/51 mục M16.6): danh mục để chọn khi lập, sửa trạm — loại sản phẩm (cấu hình tramTron), kho công ty đang dùng, máy (cân),
   * tài khoản nội bộ đang hoạt động (trưởng trạm, chỉ mã và họ tên). Chỉ người lập được trạm (TRAM_TRON_GHI toàn công ty) mới gọi được,
   * để trưởng trạm không cần thêm quyền KHO_XEM hay NGUOI_DUNG_QUAN_LY. Khai báo trước `tram-tron/:id` để không bị bắt nhầm làm mã trạm.
   */
  @Get('tram-tron/lua-chon')
  async plantOptions(@CurrentUser() me: UserContext) {
    requirePermission(me, 'TRAM_TRON_GHI', null);
    const [config, warehouses, machines, users] = await Promise.all([
      mixingConfig(this.prisma),
      this.prisma.warehouse.findMany({ where: { projectId: null, active: true }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }),
      this.prisma.machine.findMany({ select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }),
      this.prisma.user.findMany({ where: { active: true, external: false }, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' } }),
    ]);
    return {
      loaiSanPham: config.loaiSanPham,
      kho: warehouses.map((w) => ({ id: w.id, ma: w.code, ten: w.name })),
      may: machines.map((m) => ({ id: m.id, ma: m.code, ten: m.name })),
      nguoi: users.map((u) => ({ id: u.id, hoTen: u.fullName })),
    };
  }

  @Get('tram-tron/:id')
  async plantDetail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireView(me);
    const plant = await this.plantOr404(id);
    return this.plantView(plant);
  }

  @Post('tram-tron')
  async createPlant(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'TRAM_TRON_GHI', null);
    const input = parseInput(PlantInput, body);
    await this.validatePlant(input);
    if (await this.prisma.mixingPlant.findUnique({ where: { code: input.ma }, select: { id: true } })) throw new ConflictException('Mã trạm đã có.');
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.mixingPlant.create({
        data: { code: input.ma, name: input.ten, productKind: input.loaiSanPham, locationText: input.diaDiem ?? null, warehouseId: input.khoId, scaleMachineId: input.canMayId ?? null, managerId: input.truongTramId ?? null, createdById: me.userId },
      });
      await writeAudit(tx, { entityType: 'MixingPlant', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: created });
      return created;
    });
    return this.plantView(row);
  }

  @Patch('tram-tron/:id')
  async updatePlant(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'TRAM_TRON_GHI', null);
    const before = await this.plantOr404(id);
    const input = parseInput(PlantUpdate, body);
    await this.validatePlant(input);
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.mixingPlant.update({
        where: { id },
        data: {
          ...(input.ten !== undefined ? { name: input.ten } : {}),
          ...(input.loaiSanPham !== undefined ? { productKind: input.loaiSanPham } : {}),
          ...(input.diaDiem !== undefined ? { locationText: input.diaDiem } : {}),
          ...(input.khoId !== undefined ? { warehouseId: input.khoId } : {}),
          ...(input.canMayId !== undefined ? { scaleMachineId: input.canMayId } : {}),
          ...(input.truongTramId !== undefined ? { managerId: input.truongTramId } : {}),
          ...(input.dangDung !== undefined ? { active: input.dangDung } : {}),
        },
      });
      await writeAudit(tx, { entityType: 'MixingPlant', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: updated });
      return updated;
    });
    return this.plantView(row);
  }

  // ---------------------------------------------------------------- Cấp phối

  @Get('tram-tron/:id/cap-phoi')
  async listDesigns(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireView(me);
    await this.plantOr404(id);
    const rows = await this.prisma.mixDesign.findMany({ where: { plantId: id }, include: { components: { orderBy: { sortOrder: 'asc' } } }, orderBy: [{ code: 'asc' }, { version: 'desc' }] });
    return rows.map((d) => this.designView(d));
  }

  @Get('cap-phoi/:id')
  async designDetail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireView(me);
    return this.designView(await this.designOr404(id));
  }

  /** Lập cấp phối mới (phiên bản 1, nháp). Mã đã có ở trạm thì lập phiên bản mới từ phiên bản cũ. */
  @Post('tram-tron/:id/cap-phoi')
  async createDesign(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireDesignEdit(me);
    const plant = await this.plantOr404(id);
    const input = parseInput(DesignInput, body);
    await this.validateDesign(input);
    if (await this.prisma.mixDesign.findFirst({ where: { plantId: plant.id, code: input.ma }, select: { id: true } })) {
      throw new ConflictException('Mã cấp phối đã có ở trạm này; hãy lập phiên bản mới từ phiên bản đang có.');
    }
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.mixDesign.create({
        data: {
          plantId: plant.id, code: input.ma, version: 1, ...this.designData(input), createdById: me.userId,
          components: { create: this.componentData(input.thanhPhan) },
        },
        include: { components: true },
      });
      await writeAudit(tx, { entityType: 'MixDesign', entityId: row.id, action: 'TAO', projectId: null, userId: me.userId, after: row });
      return row;
    });
    return this.designView(created);
  }

  /** Sửa phiên bản NHÁP (thay cả thành phần). Phiên bản đã duyệt hoặc hết hiệu lực không sửa được (MIX-01). */
  @Put('cap-phoi/:id')
  async updateDesign(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireDesignEdit(me);
    const before = await this.designOr404(id);
    if (before.status !== 'NHAP') throw new ConflictException('Phiên bản cấp phối đã duyệt không sửa được; hãy lập phiên bản mới.');
    const input = parseInput(DesignBody, body);
    await this.validateDesign(input);
    const after = await this.prisma.$transaction(async (tx) => {
      await tx.mixDesignComponent.deleteMany({ where: { mixDesignId: id } });
      const row = await tx.mixDesign.update({ where: { id }, data: { ...this.designData(input), components: { create: this.componentData(input.thanhPhan) } }, include: { components: true } });
      await writeAudit(tx, { entityType: 'MixDesign', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: row });
      return row;
    });
    return this.designView(after);
  }

  /** Ghi căn cứ duyệt (số văn bản, ngày, bên duyệt) và chuyển phiên bản sang DA_DUYET. Sau đó không sửa được. */
  @Post('cap-phoi/:id/duyet')
  async approveDesign(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireDesignEdit(me);
    const before = await this.designOr404(id);
    if (before.status !== 'NHAP') throw new ConflictException('Chỉ phiên bản nháp mới ghi duyệt được.');
    const input = parseInput(ApproveInput, body);
    const after = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.mixDesign.updateMany({
        where: { id, status: 'NHAP' },
        data: { status: 'DA_DUYET', approvalRef: input.soVanBan, approvalDate: input.ngayVanBan, approvalParty: input.benDuyet, approvedById: me.userId, approvedAt: new Date() },
      });
      if (changed.count !== 1) throw new ConflictException('Phiên bản vừa được người khác duyệt.');
      const row = await tx.mixDesign.findUniqueOrThrow({ where: { id }, include: { components: { orderBy: { sortOrder: 'asc' } } } });
      await writeAudit(tx, { entityType: 'MixDesign', entityId: id, action: 'DUYET', projectId: null, userId: me.userId, before: { trangThai: before.status }, after: row });
      return row;
    });
    return this.designView(after);
  }

  /** Lập phiên bản mới (nháp) chép thành phần của phiên bản này, số phiên bản = lớn nhất của mã + 1. */
  @Post('cap-phoi/:id/phien-ban-moi')
  async newVersion(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireDesignEdit(me);
    const source = await this.designOr404(id);
    const input = parseInput(NewVersionInput, body);
    if (input.hieuLucDen && input.hieuLucDen < input.hieuLucTu) throw new BadRequestException('Ngày hết hiệu lực trước ngày hiệu lực.');
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "MixingPlant" WHERE id = ${source.plantId}::uuid FOR UPDATE`;
      const last = await tx.mixDesign.aggregate({ where: { plantId: source.plantId, code: source.code }, _max: { version: true } });
      const row = await tx.mixDesign.create({
        data: {
          plantId: source.plantId, code: source.code, version: (last._max.version ?? 0) + 1, productName: source.productName, unit: source.unit,
          effectiveFrom: input.hieuLucTu, effectiveTo: input.hieuLucDen ?? null, note: source.note, createdById: me.userId,
          components: { create: source.components.map((c, i) => ({ materialId: c.materialId, quantityPerUnit: c.quantityPerUnit, toleranceBp: c.toleranceBp, sortOrder: i })) },
        },
        include: { components: { orderBy: { sortOrder: 'asc' } } },
      });
      await writeAudit(tx, { entityType: 'MixDesign', entityId: row.id, action: 'TAO', projectId: null, userId: me.userId, after: { ...row, tuPhienBan: source.version } });
      return row;
    });
    return this.designView(created);
  }

  /** Ngừng dùng một phiên bản đã duyệt (chỉ đổi trạng thái; thành phần, căn cứ duyệt giữ nguyên). */
  @Post('cap-phoi/:id/het-hieu-luc')
  async retireDesign(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireDesignEdit(me);
    const before = await this.designOr404(id);
    if (before.status !== 'DA_DUYET') throw new ConflictException('Chỉ phiên bản đã duyệt mới chuyển hết hiệu lực được.');
    const after = await this.prisma.$transaction(async (tx) => {
      const row = await tx.mixDesign.update({ where: { id }, data: { status: 'HET_HIEU_LUC' }, include: { components: { orderBy: { sortOrder: 'asc' } } } });
      await writeAudit(tx, { entityType: 'MixDesign', entityId: id, action: 'DOI_TRANG_THAI', projectId: null, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: row.status } });
      return row;
    });
    return this.designView(after);
  }

  // ---------------------------------------------------------------- Đơn giá chuyển nội bộ

  @Get('tram-tron/:id/don-gia-chuyen-noi-bo')
  async listPrices(@CurrentUser() me: UserContext, @Param('id') id: string) {
    if (!this.seesPrice(me)) throw new ForbiddenException('Bạn không có quyền xem đơn giá chuyển nội bộ (cần quyền DON_GIA_NOI_BO_XEM).');
    await this.plantOr404(id);
    const rows = await this.prisma.mixTransferPrice.findMany({ where: { plantId: id }, orderBy: [{ designCode: 'asc' }, { effectiveFrom: 'desc' }, { createdAt: 'desc' }] });
    return rows.map((r) => this.priceView(r));
  }

  @Post('tram-tron/:id/don-gia-chuyen-noi-bo')
  async addPrice(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireDesignEdit(me);
    if (!this.seesPrice(me)) throw new ForbiddenException('Đặt đơn giá chuyển nội bộ cần thêm quyền DON_GIA_NOI_BO_XEM.');
    const plant = await this.plantOr404(id);
    const input = parseInput(PriceInput, body);
    if (input.donGia <= 0n) throw new BadRequestException('Đơn giá chuyển nội bộ phải lớn hơn 0.');
    if (!(await this.prisma.mixDesign.findFirst({ where: { plantId: plant.id, code: input.maCapPhoi }, select: { id: true } }))) {
      throw new BadRequestException(`Trạm chưa có cấp phối mã "${input.maCapPhoi}".`);
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.mixTransferPrice.create({ data: { plantId: plant.id, designCode: input.maCapPhoi, effectiveFrom: input.tuNgay, unitPrice: input.donGia, note: input.ghiChu ?? null, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'MixTransferPrice', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: created });
      return created;
    });
    return this.priceView(row);
  }

  // ---------------------------------------------------------------- Mẻ trộn

  @Get('tram-tron/:id/me-tron')
  async listBatches(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('ngay') day?: string, @Query('trangThai') status?: string) {
    this.requireView(me);
    await this.plantOr404(id);
    const parsedDay = day ? parseInput(zDate, day) : undefined;
    const rows = await this.prisma.mixBatch.findMany({
      where: {
        plantId: id,
        ...(parsedDay ? { mixDay: parsedDay } : {}),
        ...(status === 'BINH_THUONG' || status === 'CAN_XU_LY' || status === 'DA_XU_LY' ? { status } : {}),
      },
      include: { design: { select: { code: true, version: true, productName: true, unit: true } }, components: { orderBy: { sortOrder: 'asc' } } },
      orderBy: [{ mixedAt: 'desc' }, { createdAt: 'desc' }],
      take: 2000,
    });
    return rows.map((b) => this.batchView(b));
  }

  @Get('me-tron/:id')
  async batchDetail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireView(me);
    return this.batchView(await this.batchOr404(id));
  }

  /** Ghi một mẻ nhập tay. Phiên bản cấp phối tự lấy theo thời điểm trộn (MIX-01); vượt sai số thì mẻ CAN_XU_LY. */
  @Post('tram-tron/:id/me-tron')
  async createBatch(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireRecord(me);
    const plant = await this.plantOr404(id);
    if (!plant.active) throw new ConflictException('Trạm đã ngừng dùng, không ghi mẻ mới được.');
    const input = parseInput(BatchInput, body);
    const created = await recordBatch(this.prisma, me, plant.id, input, 'NHAP_TAY');
    return this.batchView(await this.batchOr404(created));
  }

  /** Ghi cách xử lý mẻ vượt sai số: CAN_XU_LY → DA_XU_LY (có người, thời điểm). */
  @Post('me-tron/:id/xu-ly')
  async resolveBatch(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireRecord(me);
    const before = await this.batchOr404(id);
    if (before.status !== 'CAN_XU_LY') throw new ConflictException('Chỉ mẻ cần xử lý mới ghi cách xử lý được.');
    const input = parseInput(ResolveInput, body);
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.mixBatch.updateMany({ where: { id, status: 'CAN_XU_LY' }, data: { status: 'DA_XU_LY', resolution: input.cachXuLy, resolvedById: me.userId, resolvedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Mẻ vừa được người khác xử lý.');
      await writeAudit(tx, { entityType: 'MixBatch', entityId: id, action: 'XU_LY', projectId: null, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'DA_XU_LY', cachXuLy: input.cachXuLy } });
    });
    return this.batchView(await this.batchOr404(id));
  }

  /**
   * Gom thành phần thực cân của các mẻ trong ngày (chưa gom) theo vật tư → MỘT phiếu xuất kho NHÁP ở kho nguyên liệu của trạm, xuất cho
   * bộ phận = trạm (đối tượng TO_DOI của M9). Không ghi sổ: thủ kho kiểm rồi ghi sổ ở màn hình kho (docs/51 M16.4).
   */
  @Post('tram-tron/:id/gom-tieu-hao')
  async gatherConsumption(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireRecord(me);
    const plant = await this.plantOr404(id);
    const input = parseInput(ConsumeInput, body);
    return this.prisma.$transaction(async (tx) => {
      // Khóa trạm rồi kho: hai lần bấm cùng lúc không gom một mẻ hai lần, không trùng số phiếu.
      await tx.$queryRaw`SELECT id FROM "MixingPlant" WHERE id = ${plant.id}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Warehouse" WHERE id = ${plant.warehouseId}::uuid FOR UPDATE`;
      const warehouse = await tx.warehouse.findUnique({ where: { id: plant.warehouseId } });
      if (!warehouse || warehouse.projectId !== null) throw new ConflictException('Kho nguyên liệu của trạm phải là kho công ty.');
      if (!warehouse.active) throw new ConflictException('Kho nguyên liệu của trạm đã ngừng dùng.');
      const batches = await tx.mixBatch.findMany({ where: { plantId: plant.id, mixDay: input.ngay, consumptionVoucherId: null }, include: { components: { orderBy: { sortOrder: 'asc' } } }, orderBy: [{ mixedAt: 'asc' }, { createdAt: 'asc' }] });
      if (batches.length === 0) throw new ConflictException(`Ngày ${vnDate(input.ngay)} không có mẻ nào chưa gom tiêu hao.`);
      const lines = aggregateConsumption(batches.flatMap((b) => b.components.map((c) => ({ materialId: c.materialId, actualQuantity: qtyOf(c.actualQuantity) }))));
      if (lines.length === 0) throw new ConflictException('Các mẻ trong ngày không có khối lượng thực cân nào.');
      const last = await tx.stockVoucher.aggregate({ where: { warehouseId: warehouse.id, kind: 'PHIEU_XUAT' }, _max: { seq: true } });
      const seq = (last._max.seq ?? 0) + 1;
      const voucher = await tx.stockVoucher.create({
        data: {
          projectId: null, warehouseId: warehouse.id, kind: 'PHIEU_XUAT', seq, number: `${NUMBER_PREFIX.PHIEU_XUAT}-${warehouse.code}-${String(seq).padStart(4, '0')}`,
          date: input.ngay, issueTarget: 'TO_DOI', crewName: `Trạm trộn ${plant.code} – ${plant.name}`.slice(0, 300),
          reason: `Tiêu hao nguyên liệu trạm trộn ${plant.code} ngày ${vnDate(input.ngay)} (${batches.length} mẻ)`,
          note: 'Phần mềm gom từ thành phần thực cân của mẻ trộn (M16). Thủ kho kiểm rồi ghi sổ.', createdById: me.userId,
          lines: { create: lines.map((l, i) => ({ projectId: null, materialId: l.materialId, quantity: formatQuantity(l.quantity), sortOrder: i })) },
        },
      });
      await tx.mixBatch.updateMany({ where: { id: { in: batches.map((b) => b.id) }, consumptionVoucherId: null }, data: { consumptionVoucherId: voucher.id } });
      await writeAudit(tx, { entityType: 'StockVoucher', entityId: voucher.id, action: 'LAP', projectId: null, userId: me.userId, after: { ...voucher, nguon: 'TRAM_TRON', tramId: plant.id, meIds: batches.map((b) => b.id), soDong: lines.length } });
      return {
        phieuKhoId: voucher.id,
        soPhieu: voucher.number,
        trangThai: voucher.status,
        ngay: iso(voucher.date),
        soMe: batches.length,
        dong: lines.map((l) => ({ vatTuId: l.materialId, soLuong: formatQuantity(l.quantity) })),
      };
    });
  }

  // ---------------------------------------------------------------- M16-1b: nhập tệp trạm

  /** Xem trước tệp xuất của máy trạm: dòng tiêu đề, cách ghép cột, từng mẻ (phiên bản cấp phối, sai số dự kiến), mẻ trùng, dòng lỗi. Không ghi gì. */
  @Post('tram-tron/:id/me-tron/doc-thu')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  async previewStationFile(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedExcel | undefined, @Body() body: unknown) {
    this.requireRecord(me);
    const plant = await this.plantOr404(id);
    const { view } = await this.analyseStationFile(plant, file, parseInput(StationFileFields, body ?? {}));
    return view;
  }

  /**
   * Nhập tệp trạm: có dòng lỗi thì không ghi dòng nào (sửa tệp hoặc cách ghép cột rồi nhập lại); mẻ trùng số cùng trạm cùng ngày bỏ qua và
   * báo; các mẻ mới ghi trong MỘT giao dịch, nguồn TEP_TRAM (cùng hàm tính với nhập tay). `luuBanGhep=true`: lưu cách ghép cột cho lần sau.
   */
  @Post('tram-tron/:id/me-tron/nhap-tep')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  async importStationFile(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedExcel | undefined, @Body() body: unknown) {
    this.requireRecord(me);
    const plant = await this.plantOr404(id);
    if (!plant.active) throw new ConflictException('Trạm đã ngừng dùng, không ghi mẻ mới được.');
    const fields = parseInput(StationFileFields, body ?? {});
    const { view, prepared, mappingToSave } = await this.analyseStationFile(plant, file, fields);
    if (view.loi.length > 0) throw new BadRequestException({ message: 'Tệp còn dòng lỗi, chưa nhập mẻ nào. Sửa tệp hoặc cách ghép cột rồi thử lại.', ...view });
    try {
      const ids = await this.prisma.$transaction(
        async (tx) => {
          const out: string[] = [];
          for (const p of prepared) out.push(await insertBatch(tx, me, plant.id, p, 'TEP_TRAM'));
          if (fields.luuBanGhep === 'true') await tx.mixingPlant.update({ where: { id: plant.id }, data: { fileMapping: mappingToSave as unknown as Prisma.InputJsonValue } });
          await writeAudit(tx, {
            entityType: 'MixingPlant', entityId: plant.id, action: 'NHAP_TEP_TRAM', projectId: null, userId: me.userId,
            after: { tep: file?.originalname ?? null, trangTinh: view.trangTinh, dongTieuDe: view.dongTieuDe, soMeMoi: out.length, soMeTrung: view.tongHop.soMeTrung, luuBanGhep: fields.luuBanGhep === 'true' },
          });
          return out;
        },
        { timeout: 120_000, maxWait: 10_000 },
      );
      return { daNhap: ids.length, meIds: ids, boQuaTrung: view.dong.filter((d) => d.trung).map((d) => ({ dongTep: d.dongTep, so: d.so, ngay: d.ngay, lyDo: d.trung })), soMeCanXuLy: view.tongHop.soMeCanXuLy, daLuuBanGhep: fields.luuBanGhep === 'true' };
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException('Có mẻ vừa được ghi trùng số trong lúc nhập; hãy xem trước lại tệp.');
      throw error;
    }
  }

  private async analyseStationFile(plant: Awaited<ReturnType<MixingController['plantOr404']>>, file: UploadedExcel | undefined, fields: z.infer<typeof StationFileFields>) {
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp Excel (trường "tep").');
    let sheets: BoqSheet[];
    try {
      sheets = await readWorkbook(file.buffer, { keepTime: true });
    } catch (error) {
      if (error instanceof UnsupportedFileError) throw new BadRequestException(error.message);
      throw error;
    }
    if (sheets.length === 0) throw new BadRequestException('Tệp không có trang nào.');
    // Mã vật tư trong các cấp phối của trạm: để tự dò cột thực cân theo tiêu đề.
    const designMaterialIds = (await this.prisma.mixDesignComponent.findMany({ where: { design: { plantId: plant.id } }, select: { materialId: true }, distinct: ['materialId'] })).map((c) => c.materialId);
    const knownCodes = (await this.prisma.material.findMany({ where: { id: { in: designMaterialIds } }, select: { code: true } })).map((m) => m.code);
    const savedParsed = SavedStationMapping.safeParse(plant.fileMapping);
    const saved = savedParsed.success ? savedParsed.data : null;

    let mapping: StationColumnMapping | null = null;
    let headerRow: number | null = fields.dongTieuDe ? fields.dongTieuDe - 1 : null;
    let source: 'GUI_KEM' | 'DA_LUU' | 'TU_NHAN';
    const sheetName = fields.trangTinh ?? (fields.banGhep === undefined ? saved?.trangTinh ?? undefined : undefined);
    let sheet = sheetName ? sheets.find((s) => s.name === sheetName) : undefined;
    if (sheetName && !sheet) throw new BadRequestException({ message: `Tệp không có trang "${sheetName}".`, cacTrangTinh: sheets.map((s) => s.name) });
    if (fields.banGhep !== undefined) {
      let raw: unknown;
      try {
        raw = JSON.parse(fields.banGhep);
      } catch {
        throw new BadRequestException('Cách ghép cột (banGhep) không phải JSON hợp lệ.');
      }
      mapping = parseInput(StationMappingInput, raw);
      sheet ??= sheets[0];
      source = 'GUI_KEM';
    } else if (saved) {
      mapping = saved.banGhep;
      sheet ??= sheets[0];
      headerRow ??= saved.dongTieuDe - 1;
      source = 'DA_LUU';
    } else {
      source = 'TU_NHAN';
      const candidates = sheet ? [sheet] : sheets;
      for (const s of candidates) {
        const found = headerRow !== null ? detectStationHeader({ name: s.name, rows: [s.rows[headerRow] ?? []] }, knownCodes) : detectStationHeader(s, knownCodes);
        if (found) {
          sheet = s;
          mapping = found.mapping;
          headerRow ??= found.headerRow;
          break;
        }
      }
    }
    if (!sheet || !mapping || headerRow === null) {
      throw new BadRequestException({
        message: 'Không nhận dạng được dòng tiêu đề của tệp trạm. Hãy chỉ rõ dòng tiêu đề (dongTieuDe) và cách ghép cột (banGhep): cột số mẻ, thời điểm trộn (hoặc ngày và giờ), mã cấp phối, khối lượng, và cột thực cân của từng mã vật tư.',
        cacTrangTinh: sheets.map((s) => s.name),
      });
    }
    const parsed = parseStationRows(sheet, headerRow, mapping);
    const loi = [...parsed.loi];
    const codes = [...new Set(mapping.thanhPhan.map((c) => c.maVatTu))];
    const materials = await this.prisma.material.findMany({ where: { code: { in: codes } }, select: { id: true, code: true } });
    const idOfCode = new Map(materials.map((m) => [m.code, m.id]));
    const codeOfId = new Map(materials.map((m) => [m.id, m.code]));
    const unknown = codes.filter((c) => !idOfCode.has(c));
    if (unknown.length) loi.unshift(`Mã vật tư ${unknown.map((c) => `"${c}"`).join(', ')} trong cách ghép cột không có trong danh mục vật tư.`);
    const existing = await this.prisma.mixBatch.findMany({ where: { plantId: plant.id, number: { in: [...new Set(parsed.dong.map((r) => r.so))] } }, select: { number: true, mixDay: true } });
    const duplicates = findDuplicates(parsed.dong, new Set(existing.map((b) => batchKey(iso(b.mixDay)!, b.number))));
    const cache = newBatchCache();
    const prepared: PreparedBatch[] = [];
    const dong: {
      dongTep: number; so: string; thoiDiemTron: string; ngay: string; maCapPhoi: string; phienBanCapPhoi: number | null; khoiLuong: string; doAm: string | null;
      trangThaiDuKien: 'BINH_THUONG' | 'CAN_XU_LY' | null; trung: 'DA_CO' | 'TRUNG_TRONG_TEP' | null; loi: string[];
      thanhPhan: { maVatTu: string; vatTuId: string | null; dat: string | null; thucCan: string; soLo: string | null; saiSoChoPhep: number | null; lech: number | null; vuot: boolean }[];
    }[] = [];
    for (const [i, r] of parsed.dong.entries()) {
      const base = {
        dongTep: r.dongTep, so: r.so, thoiDiemTron: r.thoiDiemTron, ngay: r.thoiDiemTron.slice(0, 10), maCapPhoi: r.maCapPhoi, khoiLuong: formatQuantity(r.khoiLuong), doAm: r.doAm,
        trung: duplicates.get(i) ?? null,
      };
      const rawComponents = r.thanhPhan.map((c) => ({ maVatTu: c.maVatTu, vatTuId: idOfCode.get(c.maVatTu) ?? null, dat: c.dat === null ? null : formatQuantity(c.dat), thucCan: formatQuantity(c.thucCan), soLo: c.soLo, saiSoChoPhep: null, lech: null, vuot: false }));
      if (base.trung || unknown.length) {
        dong.push({ ...base, phienBanCapPhoi: null, trangThaiDuKien: null, loi: [], thanhPhan: rawComponents });
        continue;
      }
      const input: BatchInputValue = {
        so: r.so, thoiDiemTron: r.thoiDiemTron, maCapPhoi: r.maCapPhoi, khoiLuong: r.khoiLuong, doAm: r.doAm,
        thanhPhan: r.thanhPhan.map((c) => ({ vatTuId: idOfCode.get(c.maVatTu)!, thucCan: c.thucCan, dat: c.dat, soLo: c.soLo })),
      };
      try {
        const p = await prepareBatch(this.prisma, plant.id, input, cache);
        prepared.push(p);
        dong.push({
          ...base, phienBanCapPhoi: p.design.version, trangThaiDuKien: p.status, loi: [],
          thanhPhan: p.rows.map((x) => ({ maVatTu: codeOfId.get(x.materialId) ?? x.materialId, vatTuId: x.materialId, dat: x.targetQuantity, thucCan: x.actualQuantity, soLo: x.lotNumber, saiSoChoPhep: x.toleranceBp, lech: x.deviationBp, vuot: x.exceeded })),
        });
      } catch (error) {
        if (!(error instanceof HttpException) || error.getStatus() !== 400) throw error;
        const res = error.getResponse() as string | { message?: string; chiTiet?: string[] };
        const messages = typeof res === 'string' ? [res] : res.chiTiet?.length ? res.chiTiet : [String(res.message ?? error.message)];
        loi.push(`Dòng ${r.dongTep}: ${messages.join('; ')}`);
        dong.push({ ...base, phienBanCapPhoi: null, trangThaiDuKien: null, loi: messages, thanhPhan: rawComponents });
      }
    }
    const view = {
      tep: file.originalname,
      trangTinh: sheet.name,
      cacTrangTinh: sheets.map((s) => s.name),
      dongTieuDe: headerRow + 1,
      nguonBanGhep: source,
      banGhep: mapping,
      tieuDeCot: (sheet.rows[headerRow] ?? []).map((c) => (c === null ? null : String(c))),
      dong,
      loi,
      tongHop: {
        soDong: dong.length,
        soMeMoi: prepared.length,
        soMeTrung: dong.filter((d) => d.trung).length,
        soMeCanXuLy: prepared.filter((p) => p.status === 'CAN_XU_LY').length,
        soDongLoi: loi.length,
      },
    };
    return { view, prepared, mappingToSave: { trangTinh: sheet.name, dongTieuDe: headerRow + 1, banGhep: mapping } };
  }

  // ---------------------------------------------------------------- Phụ trợ

  private async plantOr404(id: string) {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy trạm trộn.');
    const row = await this.prisma.mixingPlant.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy trạm trộn.');
    return row;
  }

  private async designOr404(id: string): Promise<DesignRow> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy cấp phối.');
    const row = await this.prisma.mixDesign.findUnique({ where: { id }, include: { components: { orderBy: { sortOrder: 'asc' } } } });
    if (!row) throw new NotFoundException('Không tìm thấy cấp phối.');
    return row;
  }

  private async batchOr404(id: string) {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy mẻ trộn.');
    const row = await this.prisma.mixBatch.findUnique({ where: { id }, include: { design: { select: { code: true, version: true, productName: true, unit: true } }, components: { orderBy: { sortOrder: 'asc' } } } });
    if (!row) throw new NotFoundException('Không tìm thấy mẻ trộn.');
    return row;
  }

  private async validatePlant(input: { loaiSanPham?: string; khoId?: string; canMayId?: string | null; truongTramId?: string | null }): Promise<void> {
    const problems: string[] = [];
    if (input.loaiSanPham !== undefined) {
      const config = await mixingConfig(this.prisma);
      if (!config.loaiSanPham.some((k) => k.ma === input.loaiSanPham)) problems.push(`Loại sản phẩm "${input.loaiSanPham}" chưa có trong cấu hình trạm trộn.`);
    }
    if (input.khoId) {
      const w = await this.prisma.warehouse.findUnique({ where: { id: input.khoId }, select: { projectId: true, active: true } });
      if (!w) problems.push('Không tìm thấy kho nguyên liệu.');
      else if (w.projectId !== null) problems.push('Kho nguyên liệu của trạm phải là kho công ty (không thuộc dự án), để nguyên liệu không ghi vào chi phí dự án.');
      else if (!w.active) problems.push('Kho nguyên liệu đã ngừng dùng.');
    }
    if (input.canMayId && !(await this.prisma.machine.findUnique({ where: { id: input.canMayId }, select: { id: true } }))) problems.push('Không tìm thấy cân (máy) trong danh mục máy.');
    if (input.truongTramId && !(await this.prisma.user.findUnique({ where: { id: input.truongTramId }, select: { id: true } }))) problems.push('Không tìm thấy người dùng làm trưởng trạm.');
    if (problems.length) throw new BadRequestException({ message: 'Dữ liệu không hợp lệ.', chiTiet: problems });
  }

  private async validateDesign(input: z.infer<typeof DesignBody>): Promise<void> {
    const problems: string[] = [];
    if (input.hieuLucDen && input.hieuLucDen < input.hieuLucTu) problems.push('Ngày hết hiệu lực trước ngày hiệu lực.');
    const ids = input.thanhPhan.map((c) => c.vatTuId);
    if (new Set(ids).size !== ids.length) problems.push('Một vật tư chỉ ghi một dòng thành phần.');
    const found = await this.prisma.material.findMany({ where: { id: { in: ids } }, select: { id: true, active: true, code: true } });
    for (const id of new Set(ids)) {
      const m = found.find((x) => x.id === id);
      if (!m) problems.push('Có vật tư thành phần không có trong danh mục.');
      else if (!m.active) problems.push(`Vật tư ${m.code} đã ngừng dùng.`);
    }
    if (problems.length) throw new BadRequestException({ message: 'Dữ liệu không hợp lệ.', chiTiet: problems });
  }

  private designData(input: z.infer<typeof DesignBody>) {
    return { productName: input.tenSanPham, unit: input.donVi, effectiveFrom: input.hieuLucTu, effectiveTo: input.hieuLucDen ?? null, note: input.ghiChu ?? null };
  }

  private componentData(rows: z.infer<typeof ComponentInput>[]) {
    return rows.map((c, i) => ({ materialId: c.vatTuId, quantityPerUnit: formatQuantity(c.khoiLuong), toleranceBp: c.saiSoChoPhep ?? null, sortOrder: i }));
  }

  private plantView(p: Awaited<ReturnType<MixingController['plantOr404']>>) {
    const saved = SavedStationMapping.safeParse(p.fileMapping);
    return { id: p.id, ma: p.code, ten: p.name, loaiSanPham: p.productKind, diaDiem: p.locationText, khoId: p.warehouseId, canMayId: p.scaleMachineId, truongTramId: p.managerId, dangDung: p.active, mauTepTram: saved.success ? saved.data : null };
  }

  private designView(d: DesignRow) {
    return {
      id: d.id, tramId: d.plantId, ma: d.code, tenSanPham: d.productName, phienBan: d.version, donVi: d.unit, trangThai: d.status,
      hieuLucTu: iso(d.effectiveFrom), hieuLucDen: iso(d.effectiveTo), ghiChu: d.note,
      canCuDuyet: d.approvalRef ? { soVanBan: d.approvalRef, ngayVanBan: iso(d.approvalDate), benDuyet: d.approvalParty, nguoiGhiId: d.approvedById, luc: d.approvedAt } : null,
      thanhPhan: d.components.map((c) => ({ vatTuId: c.materialId, khoiLuong: c.quantityPerUnit.toFixed(4), saiSoChoPhep: c.toleranceBp })),
    };
  }

  private priceView(r: { id: string; designCode: string; effectiveFrom: Date; unitPrice: bigint; note: string | null; createdAt: Date }) {
    return { id: r.id, maCapPhoi: r.designCode, tuNgay: iso(r.effectiveFrom), donGia: r.unitPrice.toString(), ghiChu: r.note };
  }

  private batchView(b: Awaited<ReturnType<MixingController['batchOr404']>>) {
    return {
      id: b.id, tramId: b.plantId, so: b.number, thoiDiemTron: b.mixedAt.toISOString(), ngay: iso(b.mixDay),
      capPhoi: { id: b.mixDesignId, ma: b.design.code, phienBan: b.design.version, tenSanPham: b.design.productName, donVi: b.design.unit },
      khoiLuong: b.quantity.toFixed(4), doAm: b.moisture ? b.moisture.toFixed(4) : null, nguon: b.source, trangThai: b.status,
      xuLy: b.resolvedAt ? { cachXuLy: b.resolution, nguoiXuLyId: b.resolvedById, luc: b.resolvedAt } : null,
      phieuXuatTieuHaoId: b.consumptionVoucherId,
      thanhPhan: b.components.map((c) => ({ vatTuId: c.materialId, dat: c.targetQuantity.toFixed(4), thucCan: c.actualQuantity.toFixed(4), soLo: c.lotNumber, saiSoChoPhep: c.toleranceBp, lech: c.deviationBp, vuot: c.exceeded })),
    };
  }
}

export type BatchInputValue = z.infer<typeof BatchInput>;

type Tx = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];
type DesignWithComponents = Awaited<ReturnType<PrismaService['mixDesign']['findMany']>>[number] & { components: { materialId: string; quantityPerUnit: { toFixed(n: number): string }; toleranceBp: number | null }[] };

/** Bộ nhớ đệm khi chuẩn bị nhiều mẻ một lượt (nhập tệp trạm — M16-1b): không đọc lại cấp phối, mã vật tư cho từng dòng. */
export interface BatchCache {
  designs: Map<string, DesignWithComponents[]>;
  materialCodes: Map<string, string | null>;
}
export const newBatchCache = (): BatchCache => ({ designs: new Map(), materialCodes: new Map() });

async function materialCodesOf(prisma: PrismaService, ids: readonly string[], cache: BatchCache): Promise<Map<string, string | null>> {
  const missing = [...new Set(ids)].filter((id) => !cache.materialCodes.has(id));
  if (missing.length) {
    const found = await prisma.material.findMany({ where: { id: { in: missing } }, select: { id: true, code: true } });
    for (const id of missing) cache.materialCodes.set(id, found.find((m) => m.id === id)?.code ?? null);
  }
  return cache.materialCodes;
}

/** Mẻ đã kiểm và tính xong (chưa ghi). */
export interface PreparedBatch {
  input: BatchInputValue;
  mixedAt: Date;
  mixDay: Date;
  design: { id: string; version: number };
  moisture: bigint | null;
  rows: { materialId: string; targetQuantity: string; actualQuantity: string; lotNumber: string | null; toleranceBp: number | null; deviationBp: number | null; exceeded: boolean; sortOrder: number }[];
  status: 'BINH_THUONG' | 'CAN_XU_LY';
}

/**
 * Kiểm và tính một mẻ (dùng chung cho nhập tay, xem trước và nhập tệp trạm). Không ghi gì. Sai thì BadRequestException.
 * - Phiên bản cấp phối: phiên bản đã duyệt hiệu lực tại NGÀY trộn (giờ Việt Nam), không cho chọn khác (MIX-01).
 * - Mỗi thành phần của cấp phối phải có khối lượng thực cân; vật tư ngoài cấp phối ghi được nhưng không đánh giá sai số.
 * - Khối lượng đặt: lấy số máy trạm ghi (nếu có), không thì = thành phần × khối lượng mẻ (chính xác, chỉ làm tròn khi lưu).
 */
export async function prepareBatch(prisma: PrismaService, plantId: string, input: BatchInputValue, cache: BatchCache = newBatchCache()): Promise<PreparedBatch> {
  const mixedAt = new Date(input.thoiDiemTron);
  const mixDay = vietnamDayOf(mixedAt);
  let versions = cache.designs.get(input.maCapPhoi);
  if (!versions) {
    versions = (await prisma.mixDesign.findMany({ where: { plantId, code: input.maCapPhoi }, include: { components: { orderBy: { sortOrder: 'asc' } } } })) as DesignWithComponents[];
    cache.designs.set(input.maCapPhoi, versions);
  }
  if (versions.length === 0) throw new BadRequestException(`Trạm chưa có cấp phối mã "${input.maCapPhoi}".`);
  const design = designVersionAt(versions, mixDay);
  if (!design) throw new BadRequestException(`Cấp phối "${input.maCapPhoi}" chưa có phiên bản đã duyệt hiệu lực ngày ${vnDate(mixDay)}; mẻ không dùng được phiên bản nháp hay hết hiệu lực.`);
  const moisture = input.doAm === null || input.doAm === undefined || input.doAm === '' ? null : parseQuantity(String(input.doAm));
  if (input.doAm !== null && input.doAm !== undefined && input.doAm !== '' && (moisture === null || moisture < 0n)) throw new BadRequestException('Độ ẩm cốt liệu phải là số không âm.');
  const problems: string[] = [];
  const ids = input.thanhPhan.map((c) => c.vatTuId);
  if (new Set(ids).size !== ids.length) problems.push('Một vật tư chỉ ghi một dòng thực cân.');
  const codeOf = await materialCodesOf(prisma, [...ids, ...design.components.map((c) => c.materialId)], cache);
  if (ids.some((id) => !codeOf.get(id))) problems.push('Có vật tư thực cân không có trong danh mục.');
  for (const c of design.components) {
    if (!input.thanhPhan.some((x) => x.vatTuId === c.materialId)) problems.push(`Thiếu khối lượng thực cân của vật tư ${codeOf.get(c.materialId) ?? c.materialId} (thành phần của cấp phối).`);
  }
  if (problems.length) throw new BadRequestException({ message: 'Dữ liệu không hợp lệ.', chiTiet: problems });
  const componentOf = new Map(design.components.map((c) => [c.materialId, c]));
  const order = [...design.components.map((c) => c.materialId), ...ids.filter((id) => !componentOf.has(id))];
  const rows = order.map((materialId, i) => {
    const line = input.thanhPhan.find((x) => x.vatTuId === materialId)!;
    const comp = componentOf.get(materialId);
    const target8 = line.dat !== null && line.dat !== undefined ? line.dat * 10_000n : comp ? exactTarget(qtyOf(comp.quantityPerUnit), input.khoiLuong) : 0n;
    const tolerance = comp?.toleranceBp ?? null;
    const result = evaluateTolerance(target8, line.thucCan, tolerance);
    return {
      materialId, targetQuantity: formatQuantity(roundToQuantity(target8)), actualQuantity: formatQuantity(line.thucCan), lotNumber: line.soLo ?? null,
      toleranceBp: tolerance, deviationBp: result.deviationBp, exceeded: result.exceeded, sortOrder: i,
    };
  });
  return { input, mixedAt, mixDay, design: { id: design.id, version: design.version }, moisture, rows, status: rows.some((r) => r.exceeded) ? 'CAN_XU_LY' : 'BINH_THUONG' };
}

/** Ghi một mẻ đã chuẩn bị trong giao dịch `tx` (kèm nhật ký). Trả mã mẻ. Trùng số cùng trạm cùng ngày: lỗi P2002 của cơ sở dữ liệu. */
export async function insertBatch(tx: Tx, me: UserContext, plantId: string, p: PreparedBatch, source: 'NHAP_TAY' | 'TEP_TRAM'): Promise<string> {
  const batch = await tx.mixBatch.create({
    data: {
      plantId, number: p.input.so, mixedAt: p.mixedAt, mixDay: p.mixDay, mixDesignId: p.design.id, quantity: formatQuantity(p.input.khoiLuong), moisture: p.moisture === null ? null : formatQuantity(p.moisture),
      source, status: p.status, createdById: me.userId, components: { create: p.rows },
    },
  });
  await writeAudit(tx, { entityType: 'MixBatch', entityId: batch.id, action: 'TAO', projectId: null, userId: me.userId, after: { ...batch, phienBanCapPhoi: p.design.version, vuot: p.rows.filter((r) => r.exceeded).map((r) => r.materialId) } });
  return batch.id;
}

/** Ghi một mẻ (nhập tay). Trả mã mẻ. */
export async function recordBatch(prisma: PrismaService, me: UserContext, plantId: string, input: BatchInputValue, source: 'NHAP_TAY' | 'TEP_TRAM'): Promise<string> {
  const prepared = await prepareBatch(prisma, plantId, input);
  try {
    return await prisma.$transaction((tx) => insertBatch(tx, me, plantId, prepared, source));
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002') throw new ConflictException(`Mẻ số "${input.so}" ngày ${vnDate(prepared.mixDay)} đã có ở trạm này.`);
    throw error;
  }
}

/** Đơn giá chuyển nội bộ hiệu lực của một sản phẩm tại ngày (dùng ở M16-2 khi ghi sổ chi phí vé đã nhận). */
export async function transferPriceOf(prisma: PrismaService, plantId: string, designCode: string, day: Date): Promise<bigint | null> {
  const rows = await prisma.mixTransferPrice.findMany({ where: { plantId, designCode } });
  return transferPriceAt(rows, day)?.unitPrice ?? null;
}

