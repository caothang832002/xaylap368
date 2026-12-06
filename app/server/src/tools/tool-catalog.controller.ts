// M31-10 (docs/64 mục 3.7, 4.7, 5): cấu hình congCu, danh mục loại công cụ (ToolType),
// nhập đầu kỳ (tay và từ Excel qua boq/excel.ts + boq/readers/text.ts),
// tra cứu "Đang ở đâu" (ToolItem, ToolLotBalance, đối chiếu biến động), sổ biến động, "Đồ tôi đang giữ", biên bản nháp.
// M31-11: giá trị tham khảo của loại, giá trị ghi nhận của cái — chỉ ghi nhận, che (null) với người không có CONG_CU_XEM_GIA.
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, canAnywhere, inProjectSet, projectsWith, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { readWorkbook, UnsupportedFileError } from '../boq/excel.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import type { ToolCondition, ToolLocationKind, ToolMovementKind } from '../generated/prisma/enums.js';
import { formatQuantity, parseQuantity, QUANTITY_SCALE } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  asWholePositiveInt,
  formatToolQuantity,
  locationColumns,
  locationKey,
  parseOpeningExcel,
  parsePositiveQuantity,
  recomputeLotBalances,
  type OpeningTargetRef,
  type ToolLocationRef,
} from './tool-calc.js';
import { DEFAULT_TOOL_CONFIG, TOOL_SETTING_KEY, ToolConfigInput, toolConfig } from './tool-config.js';
import {
  adjustLotBalance,
  assertCanViewPool,
  crewIdsLedBy,
  hasAnyToolView,
  hasFullToolView,
  isUniqueViolation,
  loadCalibrationInfo,
  nextToolItemCodes,
  recordToolMovement,
  resolvePoolLocation,
  toolIncidentView,
  toolIssueSlipView,
  toolItemView,
  toolLotBalanceView,
  toolMovementView,
  toolCalibrationView,
  toolTypeView,
} from './tool-queries.js';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const CONDITIONS = ['TOT', 'CAN_SUA', 'DANG_SUA', 'HONG', 'MAT', 'THANH_LY'] as const;
const OPENING_CONDITIONS = ['TOT', 'CAN_SUA', 'DANG_SUA', 'HONG'] as const;
const LOCATION_KINDS = ['KHO', 'DU_AN', 'NGUOI_DUNG', 'CONG_NHAN', 'TO_DOI', 'DANG_CHUYEN'] as const;
const MOVEMENT_KINDS = [
  'NHAP_DAU_KY',
  'NHAP_TU_KHO',
  'HOAN_KHO',
  'NHAP_KHAC',
  'CAP_PHAT',
  'THU_HOI',
  'DIEU_CHUYEN_DI',
  'DIEU_CHUYEN_DEN',
  'BAO_HONG',
  'SUA_XONG',
  'BAO_MAT',
  'TIM_THAY',
  'THANH_LY',
  'KIEM_KE_DIEU_CHINH',
] as const;

const ToolTypeCreateInput = z
  .object({
    ma: z.string().trim().min(1, 'Mã loại công cụ không được để trống.').max(50),
    ten: z.string().trim().min(1, 'Tên loại công cụ không được để trống.').max(300),
    nhom: z.string().trim().min(1, 'Nhóm công cụ không được để trống.').max(100),
    donVi: z.string().trim().min(1, 'Đơn vị không được để trống.').max(30),
    theoDoi: z.enum(['THEO_CAI', 'THEO_LO']),
    canHieuChuan: z.boolean().optional(),
    chuKyHieuChuanThang: z.number().int().min(1).max(120).nullable().optional(),
    vatTuId: zUuid.nullable().optional(),
    // M31-11: giá trị tham khảo một đơn vị (đồng) và số tháng phân bổ tham khảo — cần CONG_CU_XEM_GIA để ghi giá.
    giaTriThamKhao: zMoney.refine((v) => v >= 0n, 'Giá trị không được âm.').nullable().optional(),
    soThangPhanBo: z.number().int().min(1).max(240).nullable().optional(),
    ghiChu: z.string().trim().max(1000).nullable().optional(),
  })
  .refine(
    (v) => !v.canHieuChuan || v.chuKyHieuChuanThang === undefined || v.chuKyHieuChuanThang === null || v.chuKyHieuChuanThang > 0,
    'Chu kỳ hiệu chuẩn phải lớn hơn 0 tháng.',
  );

const ToolTypeUpdateInput = z.object({
  ten: z.string().trim().min(1).max(300).optional(),
  nhom: z.string().trim().min(1).max(100).optional(),
  donVi: z.string().trim().min(1).max(30).optional(),
  canHieuChuan: z.boolean().optional(),
  chuKyHieuChuanThang: z.number().int().min(1).max(120).nullable().optional(),
  vatTuId: zUuid.nullable().optional(),
  dangDung: z.boolean().optional(),
  giaTriThamKhao: zMoney.refine((v) => v >= 0n, 'Giá trị không được âm.').nullable().optional(),
  soThangPhanBo: z.number().int().min(1).max(240).nullable().optional(),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
});

const zPositiveQty = z
  .union([z.string(), z.number()])
  .transform((v) => parsePositiveQuantity(v))
  .refine((v): v is bigint => v !== null, 'Số lượng phải là số dương, tối đa 4 chữ số lẻ.');

const OpeningLineInput = z.object({
  loaiId: zUuid,
  soLuong: zPositiveQty.optional(),
  maCai: z.string().trim().min(1).max(60).nullable().optional(),
  soSeri: z.string().trim().max(100).nullable().optional(),
  hang: z.string().trim().max(100).nullable().optional(),
  ngayDuaVaoDung: zDate.nullable().optional(),
  tinhTrang: z.enum(OPENING_CONDITIONS).optional(),
  // M31-11: giá trị ghi nhận từng cái (đồng); trống thì lấy giá trị tham khảo của loại.
  giaTriGhiNhan: zMoney.refine((v) => v >= 0n, 'Giá trị không được âm.').nullable().optional(),
  ghiChu: z.string().trim().max(500).nullable().optional(),
});

const OpeningManualInput = z.object({
  khoId: zUuid.nullable().optional(),
  projectId: zUuid.nullable().optional(),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
  dong: z.array(OpeningLineInput).min(1, 'Cần ít nhất một dòng nhập đầu kỳ.').max(500),
});

interface UploadedExcel {
  buffer: Buffer;
  originalname: string;
}

@Controller()
export class ToolCatalogController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Cấu hình congCu

  @Get('cau-hinh-cong-cu')
  async getConfig() {
    return { ...(await toolConfig(this.prisma)), macDinh: DEFAULT_TOOL_CONFIG };
  }

  @Put('cau-hinh-cong-cu')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'CONG_CU_DANH_MUC', null);
    const before = await toolConfig(this.prisma);
    const value = parseInput(ToolConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({
        where: { key: TOOL_SETTING_KEY },
        create: { key: TOOL_SETTING_KEY, value },
        update: { value },
      });
      await writeAudit(tx, {
        entityType: 'AppSetting',
        entityId: TOOL_SETTING_KEY,
        action: 'SUA',
        projectId: null,
        userId: me.userId,
        before,
        after: value,
      });
    });
    return value;
  }

  // ---------------------------------------------------------------- Danh mục loại công cụ

  @Get('cong-cu/loai')
  async listTypes(
    @CurrentUser() me: UserContext,
    @Query('tim') search?: string,
    @Query('nhom') group?: string,
    @Query('theoDoi') mode?: string,
    @Query('tatCa') all?: string,
  ) {
    const q = search?.trim();
    const rows = await this.prisma.toolType.findMany({
      where: {
        ...(all === '1' ? {} : { active: true }),
        ...(group ? { group } : {}),
        ...(mode === 'THEO_CAI' || mode === 'THEO_LO' ? { trackingMode: mode } : {}),
        ...(q ? { OR: [{ code: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }] } : {}),
      },
      orderBy: { code: 'asc' },
      take: 2000,
    });
    const showPrice = canAnywhere(me, 'CONG_CU_XEM_GIA');
    return rows.map((r) => toolTypeView(r, showPrice));
  }

  @Post('cong-cu/loai')
  async createType(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!canAnywhere(me, 'CONG_CU_DANH_MUC')) {
      throw new ForbiddenException('Bạn không có quyền quản lý danh mục công cụ (cần quyền CONG_CU_DANH_MUC).');
    }
    const input = parseInput(ToolTypeCreateInput, body);
    const showPrice = canAnywhere(me, 'CONG_CU_XEM_GIA');
    if (input.giaTriThamKhao !== undefined && input.giaTriThamKhao !== null && !showPrice) {
      throw new ForbiddenException('Bạn không có quyền ghi giá trị công cụ (cần quyền CONG_CU_XEM_GIA).');
    }
    if (input.vatTuId) {
      const mat = await this.prisma.material.findUnique({ where: { id: input.vatTuId }, select: { id: true } });
      if (!mat) throw new NotFoundException('Không tìm thấy vật tư M9 tương ứng.');
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.toolType.create({
          data: {
            code: input.ma,
            name: input.ten,
            group: input.nhom,
            unit: input.donVi,
            trackingMode: input.theoDoi,
            requiresCalibration: input.canHieuChuan ?? false,
            calibrationCycleMonths: input.canHieuChuan ? (input.chuKyHieuChuanThang ?? null) : null,
            materialId: input.vatTuId ?? null,
            unitValue: input.giaTriThamKhao ?? null,
            amortizationMonths: input.soThangPhanBo ?? null,
            note: input.ghiChu ?? null,
            createdById: me.userId,
          },
        });
        await writeAudit(tx, {
          entityType: 'ToolType',
          entityId: created.id,
          action: 'TAO',
          projectId: null,
          userId: me.userId,
          after: created,
        });
        return toolTypeView(created, showPrice);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(`Mã loại công cụ "${input.ma}" đã tồn tại.`);
      throw error;
    }
  }

  @Patch('cong-cu/loai/:id')
  async updateType(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    if (!canAnywhere(me, 'CONG_CU_DANH_MUC')) {
      throw new ForbiddenException('Bạn không có quyền quản lý danh mục công cụ (cần quyền CONG_CU_DANH_MUC).');
    }
    const before = zUuid.safeParse(id).success ? await this.prisma.toolType.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy loại công cụ.');
    const input = parseInput(ToolTypeUpdateInput, body);
    const showPrice = canAnywhere(me, 'CONG_CU_XEM_GIA');
    if (input.giaTriThamKhao !== undefined && !showPrice) {
      throw new ForbiddenException('Bạn không có quyền ghi giá trị công cụ (cần quyền CONG_CU_XEM_GIA).');
    }
    if (input.donVi !== undefined && input.donVi !== before.unit) {
      const used = await this.prisma.toolMovement.count({ where: { toolTypeId: id } });
      if (used > 0) throw new ConflictException('Loại công cụ đã có biến động nên không đổi được đơn vị.');
    }
    if (input.vatTuId) {
      const mat = await this.prisma.material.findUnique({ where: { id: input.vatTuId }, select: { id: true } });
      if (!mat) throw new NotFoundException('Không tìm thấy vật tư M9 tương ứng.');
    }
    const requiresCal = input.canHieuChuan ?? before.requiresCalibration;
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.toolType.update({
        where: { id },
        data: {
          name: input.ten,
          group: input.nhom,
          unit: input.donVi,
          requiresCalibration: input.canHieuChuan,
          calibrationCycleMonths: requiresCal
            ? (input.chuKyHieuChuanThang === undefined ? before.calibrationCycleMonths : input.chuKyHieuChuanThang)
            : null,
          materialId: input.vatTuId === undefined ? undefined : input.vatTuId,
          active: input.dangDung,
          unitValue: input.giaTriThamKhao === undefined ? undefined : input.giaTriThamKhao,
          amortizationMonths: input.soThangPhanBo === undefined ? undefined : input.soThangPhanBo,
          note: input.ghiChu === undefined ? undefined : input.ghiChu,
        },
      });
      await writeAudit(tx, {
        entityType: 'ToolType',
        entityId: id,
        action: 'SUA',
        projectId: null,
        userId: me.userId,
        before,
        after,
      });
      return toolTypeView(after, showPrice);
    });
  }

  // ---------------------------------------------------------------- Nhập đầu kỳ (tay)

  @Post('cong-cu/nhap-dau-ky')
  async openingManual(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(OpeningManualInput, body);
    const pool = await resolvePoolLocation(this.prisma, me, { khoId: input.khoId, projectId: input.projectId }, 'CONG_CU_DANH_MUC');
    const typeIds = [...new Set(input.dong.map((d) => d.loaiId))];
    const types = await this.prisma.toolType.findMany({ where: { id: { in: typeIds } } });
    const typesById = new Map(types.map((t) => [t.id, t]));
    const cfg = await toolConfig(this.prisma);

    const problems: string[] = [];
    const seenCodes = new Set<string>();
    const preparedItems: {
      toolTypeId: string;
      code: string | null;
      serialNumber: string | null;
      brand: string | null;
      putInUseDate: Date | null;
      condition: ToolCondition;
      recordedValue: bigint | null;
      note: string | null;
    }[] = [];
    const preparedLots: { toolTypeId: string; quantity: bigint; condition: ToolCondition; note: string | null }[] = [];

    input.dong.forEach((line, idx) => {
      const at = `Dòng ${idx + 1}`;
      const type = typesById.get(line.loaiId);
      if (!type) {
        problems.push(`${at}: không tìm thấy loại công cụ.`);
        return;
      }
      if (!type.active) {
        problems.push(`${at}: loại công cụ "${type.code}" đã ngừng dùng.`);
        return;
      }
      const cond = line.tinhTrang ?? 'TOT';
      if (line.giaTriGhiNhan !== undefined && line.giaTriGhiNhan !== null && !can(me, 'CONG_CU_XEM_GIA', pool.scopeProjectId)) {
        problems.push(`${at}: bạn không có quyền ghi giá trị công cụ (cần quyền CONG_CU_XEM_GIA).`);
        return;
      }
      const recordedValue = line.giaTriGhiNhan ?? type.unitValue ?? null;
      if (type.trackingMode === 'THEO_CAI') {
        const qty = line.soLuong ?? QUANTITY_SCALE;
        const whole = asWholePositiveInt(qty);
        if (whole === null || whole > 500) {
          problems.push(`${at}: loại theo cái "${type.code}" cần số lượng là số nguyên dương (tối đa 500).`);
          return;
        }
        if (line.maCai) {
          if (whole !== 1) {
            problems.push(`${at}: đã ghi mã cái "${line.maCai}" thì số lượng phải bằng 1.`);
            return;
          }
          const k = line.maCai.toLowerCase();
          if (seenCodes.has(k)) {
            problems.push(`${at}: mã cái "${line.maCai}" bị lặp.`);
            return;
          }
          seenCodes.add(k);
          preparedItems.push({
            toolTypeId: type.id,
            code: line.maCai,
            serialNumber: line.soSeri ?? null,
            brand: line.hang ?? null,
            putInUseDate: line.ngayDuaVaoDung ?? null,
            condition: cond,
            recordedValue,
            note: line.ghiChu ?? input.ghiChu ?? null,
          });
        } else {
          for (let i = 0; i < whole; i++) {
            preparedItems.push({
              toolTypeId: type.id,
              code: null,
              serialNumber: whole === 1 ? (line.soSeri ?? null) : null,
              brand: line.hang ?? null,
              putInUseDate: line.ngayDuaVaoDung ?? null,
              condition: cond,
              recordedValue,
              note: line.ghiChu ?? input.ghiChu ?? null,
            });
          }
        }
      } else {
        if (line.maCai) {
          problems.push(`${at}: loại theo lô "${type.code}" không ghi mã cái.`);
          return;
        }
        if (!line.soLuong) {
          problems.push(`${at}: loại theo lô "${type.code}" bắt buộc có số lượng.`);
          return;
        }
        preparedLots.push({
          toolTypeId: type.id,
          quantity: line.soLuong,
          condition: cond,
          note: line.ghiChu ?? input.ghiChu ?? null,
        });
      }
    });
    if (problems.length) throw new BadRequestException({ message: 'Dữ liệu nhập đầu kỳ chưa hợp lệ.', chiTiet: problems });

    const created = await this.commitOpening(me, cfg.tienToMaCai, preparedItems.map((i) => ({ ...i, loc: pool.loc })), preparedLots.map((l) => ({ ...l, loc: pool.loc })), 'Nhập đầu kỳ');
    const showPrice = can(me, 'CONG_CU_XEM_GIA', pool.scopeProjectId);
    return {
      soCaiTao: created.items.length,
      soDongLo: created.lots.length,
      cai: created.items.map((it) => toolItemView(it, typesById.get(it.toolTypeId), { showPrice })),
      lo: created.lots.map((lb) => toolLotBalanceView(lb, typesById.get(lb.toolTypeId))),
    };
  }

  // ---------------------------------------------------------------- Nhập đầu kỳ từ Excel

  @Post('cong-cu/nhap-dau-ky/excel')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  async openingExcel(
    @CurrentUser() me: UserContext,
    @UploadedFile() file: UploadedExcel | undefined,
    @Body() body: { khoId?: string; projectId?: string } | undefined,
    @Query('ghi') commit?: string,
  ) {
    if (!canAnywhere(me, 'CONG_CU_DANH_MUC')) {
      throw new ForbiddenException('Bạn không có quyền nhập đầu kỳ công cụ (cần quyền CONG_CU_DANH_MUC).');
    }
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp Excel (trường "tep").');
    let sheets;
    try {
      sheets = await readWorkbook(file.buffer);
    } catch (error) {
      if (error instanceof UnsupportedFileError) throw new BadRequestException(error.message);
      throw error;
    }

    let defaultTarget: OpeningTargetRef | null = null;
    if (body?.khoId || body?.projectId) {
      const pool = await resolvePoolLocation(this.prisma, me, { khoId: body.khoId || null, projectId: body.projectId || null }, 'CONG_CU_DANH_MUC');
      defaultTarget = {
        kind: pool.loc.locationKind === 'KHO' ? 'KHO' : 'DU_AN',
        warehouseId: pool.warehouseId,
        projectId: pool.loc.locationKind === 'DU_AN' ? pool.scopeProjectId : null,
        scopeProjectId: pool.scopeProjectId,
      };
    }

    const scoped = this.prisma.forUser(me);
    const [allTypes, warehouses, projects, existingItems] = await Promise.all([
      this.prisma.toolType.findMany(),
      scoped.warehouse.findMany({ select: { id: true, code: true, projectId: true, active: true } }),
      scoped.project.findMany({ select: { id: true, code: true } }),
      this.prisma.toolItem.findMany({ select: { code: true } }),
    ]);

    const typesByCode = new Map(allTypes.map((t) => [t.code.trim().toLowerCase(), t]));
    const typesById = new Map(allTypes.map((t) => [t.id, t]));
    const warehousesByCode = new Map(warehouses.map((w) => [w.code.trim().toLowerCase(), w]));
    const projectsByCode = new Map(projects.map((p) => [p.code.trim().toLowerCase(), p]));
    const existingItemCodes = new Set(existingItems.map((i) => i.code.trim().toLowerCase()));

    const parsed = parseOpeningExcel(sheets, typesByCode, {
      defaultTarget,
      warehousesByCode,
      projectsByCode,
      existingItemCodes,
    });

    // Kiểm tra quyền CONG_CU_DANH_MUC trên từng đích có trong tệp
    const errors = [...parsed.errors];
    for (const row of parsed.rows) {
      if (!can(me, 'CONG_CU_DANH_MUC', row.target.scopeProjectId)) {
        errors.push(`Dòng ${row.rowNumber}: bạn không có quyền CONG_CU_DANH_MUC tại kho/dự án đích này.`);
      }
    }

    const shouldWrite = commit === '1' && errors.length === 0;
    let soCaiTao = 0;
    let soDongLo = 0;
    if (shouldWrite) {
      const cfg = await toolConfig(this.prisma);
      const itemsToCreate: {
        toolTypeId: string;
        code: string | null;
        serialNumber: string | null;
        brand: string | null;
        putInUseDate: Date | null;
        condition: ToolCondition;
        recordedValue: bigint | null;
        note: string | null;
        loc: ToolLocationRef;
      }[] = [];
      const lotsToCreate: { toolTypeId: string; quantity: bigint; condition: ToolCondition; note: string | null; loc: ToolLocationRef }[] = [];

      // M31-11: giá trị ghi nhận mặc định = giá trị tham khảo của loại (chỉ để xem).
      const unitValues = new Map(
        (await this.prisma.toolType.findMany({ where: { id: { in: [...new Set(parsed.rows.map((r) => r.toolTypeId))] } }, select: { id: true, unitValue: true } })).map((t) => [t.id, t.unitValue]),
      );
      for (const row of parsed.rows) {
        const loc: ToolLocationRef =
          row.target.kind === 'KHO'
            ? { locationKind: 'KHO', warehouseId: row.target.warehouseId, scopeProjectId: row.target.scopeProjectId }
            : { locationKind: 'DU_AN', locationProjectId: row.target.projectId, scopeProjectId: row.target.scopeProjectId };
        if (row.trackingMode === 'THEO_CAI') {
          const count = asWholePositiveInt(row.quantity) ?? 1;
          for (let i = 0; i < count; i++) {
            itemsToCreate.push({
              toolTypeId: row.toolTypeId,
              code: count === 1 ? row.itemCode : null,
              serialNumber: count === 1 ? row.serialNumber : null,
              brand: row.brand,
              putInUseDate: row.putInUseDate,
              condition: row.condition,
              recordedValue: unitValues.get(row.toolTypeId) ?? null,
              note: row.note,
              loc,
            });
          }
        } else {
          lotsToCreate.push({
            toolTypeId: row.toolTypeId,
            quantity: row.quantity,
            condition: row.condition,
            note: row.note,
            loc,
          });
        }
      }
      const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
      const created = await this.commitOpening(me, cfg.tienToMaCai, itemsToCreate, lotsToCreate, `Nhập đầu kỳ từ tệp ${fileName}`);
      soCaiTao = created.items.length;
      soDongLo = created.lots.length;
    }

    return {
      trangTinh: parsed.sheetName,
      soDongDoc: parsed.rowCount,
      soDongHopLe: parsed.rows.length,
      loi: errors,
      daGhi: shouldWrite,
      soCaiTao,
      soDongLo,
      xemTruoc: parsed.rows.slice(0, 100).map((r) => ({
        dong: r.rowNumber,
        maLoai: r.toolTypeCode,
        tenLoai: typesById.get(r.toolTypeId)?.name ?? '',
        theoDoi: r.trackingMode,
        soLuong: formatQuantity(r.quantity),
        maCai: r.itemCode,
        tinhTrang: r.condition,
        viTri: r.target.kind,
        khoId: r.target.warehouseId,
        projectId: r.target.scopeProjectId,
      })),
    };
  }

  private async commitOpening(
    me: UserContext,
    codePrefix: string,
    items: {
      toolTypeId: string;
      code: string | null;
      serialNumber: string | null;
      brand: string | null;
      putInUseDate: Date | null;
      condition: ToolCondition;
      recordedValue?: bigint | null;
      note: string | null;
      loc: ToolLocationRef;
    }[],
    lots: { toolTypeId: string; quantity: bigint; condition: ToolCondition; note: string | null; loc: ToolLocationRef }[],
    auditNote: string,
  ) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const autoCount = items.filter((i) => !i.code).length;
        const generated = autoCount > 0 ? await nextToolItemCodes(tx, codePrefix, autoCount) : [];
        let genIdx = 0;

        const createdItems = [];
        for (const item of items) {
          const code = item.code ?? generated[genIdx++];
          const cols = locationColumns(item.loc);
          const created = await tx.toolItem.create({
            data: {
              toolTypeId: item.toolTypeId,
              code,
              qrCode: code,
              serialNumber: item.serialNumber,
              brand: item.brand,
              putInUseDate: item.putInUseDate,
              condition: item.condition,
              ...cols,
              recordedValue: item.recordedValue ?? null,
              note: item.note,
              createdById: me.userId,
            },
          });
          await recordToolMovement(tx, {
            projectId: item.loc.scopeProjectId,
            kind: 'NHAP_DAU_KY',
            toolTypeId: item.toolTypeId,
            toolItemId: created.id,
            quantity: QUANTITY_SCALE,
            from: null,
            to: item.loc,
            sourceType: 'OPENING_BALANCE',
            sourceId: created.id,
            conditionAfter: item.condition,
            performedById: me.userId,
            note: item.note ?? auditNote,
          });
          createdItems.push(created);
        }

        const updatedLots = [];
        for (const lot of lots) {
          if (lot.condition === 'HONG') {
            const bal = await adjustLotBalance(tx, lot.toolTypeId, lot.loc, 0n, lot.quantity);
            await recordToolMovement(tx, {
              projectId: lot.loc.scopeProjectId,
              kind: 'BAO_HONG',
              toolTypeId: lot.toolTypeId,
              toolItemId: null,
              quantity: lot.quantity,
              from: null,
              to: lot.loc,
              sourceType: 'OPENING_BALANCE',
              sourceId: bal.id,
              conditionAfter: 'HONG',
              performedById: me.userId,
              note: lot.note ?? auditNote,
            });
            updatedLots.push(bal);
          } else {
            const bal = await adjustLotBalance(tx, lot.toolTypeId, lot.loc, lot.quantity, 0n);
            await recordToolMovement(tx, {
              projectId: lot.loc.scopeProjectId,
              kind: 'NHAP_DAU_KY',
              toolTypeId: lot.toolTypeId,
              toolItemId: null,
              quantity: lot.quantity,
              from: null,
              to: lot.loc,
              sourceType: 'OPENING_BALANCE',
              sourceId: bal.id,
              conditionAfter: lot.condition,
              performedById: me.userId,
              note: lot.note ?? auditNote,
            });
            updatedLots.push(bal);
          }
        }

        await writeAudit(tx, {
          entityType: 'ToolOpeningBalance',
          entityId: createdItems[0]?.id ?? updatedLots[0]?.id ?? me.userId,
          action: 'NHAP_DAU_KY',
          projectId: items[0]?.loc.scopeProjectId ?? lots[0]?.loc.scopeProjectId ?? null,
          userId: me.userId,
          after: { soCai: createdItems.length, soDongLo: updatedLots.length, ghiChu: auditNote },
        });

        return { items: createdItems, lots: updatedLots };
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('Có mã cái công cụ bị trùng với dữ liệu đã tồn tại.');
      throw error;
    }
  }

  // ---------------------------------------------------------------- "Đang ở đâu" — Từng cái (THEO_CAI)

  @Get('cong-cu/cai')
  async listItems(
    @CurrentUser() me: UserContext,
    @Query('projectId') projectId?: string,
    @Query('khoId') warehouseId?: string,
    @Query('loaiId') toolTypeId?: string,
    @Query('viTri') locationKind?: string,
    @Query('nguoiGiuId') holderUserId?: string,
    @Query('congNhanId') holderWorkerId?: string,
    @Query('toDoiId') holderCrewId?: string,
    @Query('tinhTrang') condition?: string,
    @Query('tim') search?: string,
  ) {
    if (!hasAnyToolView(me)) {
      throw new ForbiddenException('Bạn không có quyền xem công cụ dụng cụ (cần quyền CONG_CU_XEM).');
    }
    const scoped = this.prisma.forUser(me);
    let crewOnly = false;
    let ledCrewIds: string[] = [];

    if (projectId && zUuid.safeParse(projectId).success) {
      const access = await assertCanViewPool(this.prisma, me, projectId);
      crewOnly = access.crewOnly;
      ledCrewIds = access.ledCrewIds;
    } else if (warehouseId && zUuid.safeParse(warehouseId).success) {
      const wh = await scoped.warehouse.findUnique({ where: { id: warehouseId }, select: { projectId: true } });
      if (!wh) throw new NotFoundException('Không tìm thấy kho.');
      const access = await assertCanViewPool(this.prisma, me, wh.projectId);
      crewOnly = access.crewOnly;
      ledCrewIds = access.ledCrewIds;
    } else {
      ledCrewIds = await crewIdsLedBy(this.prisma, me.userId);
    }

    const q = search?.trim();
    const rows = await scoped.toolItem.findMany({
      where: {
        ...(projectId && zUuid.safeParse(projectId).success ? { projectId } : {}),
        ...(warehouseId && zUuid.safeParse(warehouseId).success ? { warehouseId } : {}),
        ...(toolTypeId && zUuid.safeParse(toolTypeId).success ? { toolTypeId } : {}),
        ...((LOCATION_KINDS as readonly string[]).includes(locationKind ?? '') ? { locationKind: locationKind as ToolLocationKind } : {}),
        ...(holderUserId && zUuid.safeParse(holderUserId).success ? { holderUserId } : {}),
        ...(holderWorkerId && zUuid.safeParse(holderWorkerId).success ? { holderWorkerId } : {}),
        ...(holderCrewId && zUuid.safeParse(holderCrewId).success ? { holderCrewId } : {}),
        ...((CONDITIONS as readonly string[]).includes(condition ?? '') ? { condition: condition as ToolCondition } : {}),
        ...(q
          ? {
              OR: [
                { code: { contains: q, mode: 'insensitive' } },
                { qrCode: { contains: q, mode: 'insensitive' } },
                { serialNumber: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { code: 'asc' },
      take: 2000,
    });

    const filtered = rows.filter((item) => {
      if (!can(me, 'CONG_CU_XEM', item.projectId)) return false;
      const itemCrewOnly = crewOnly || !hasFullToolView(me, item.projectId);
      if (itemCrewOnly) {
        return item.holderUserId === me.userId || (item.holderCrewId !== null && ledCrewIds.includes(item.holderCrewId));
      }
      return true;
    });

    const types = await this.prisma.toolType.findMany({
      where: { id: { in: [...new Set(filtered.map((r) => r.toolTypeId))] } },
    });
    const typesById = new Map(types.map((t) => [t.id, t]));
    const cfg = await toolConfig(this.prisma);
    const cal = await loadCalibrationInfo(this.prisma, filtered, typesById, cfg.soNgayNhacHieuChuan);
    return filtered.map((r) =>
      toolItemView(r, typesById.get(r.toolTypeId), { showPrice: can(me, 'CONG_CU_XEM_GIA', r.projectId), calibration: cal.get(r.id) }),
    );
  }

  @Get('cong-cu/cai/:id')
  async detailItem(@CurrentUser() me: UserContext, @Param('id') id: string) {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy công cụ.');
    const raw = await this.prisma.toolItem.findUnique({ where: { id } });
    if (!raw) throw new NotFoundException('Không tìm thấy công cụ.');

    // Người đang giữ luôn xem được đồ mình đang giữ (docs/64 mục 5).
    const isSelfHolder = raw.holderUserId === me.userId;
    if (!isSelfHolder) {
      const scoped = this.prisma.forUser(me);
      const visible = await scoped.toolItem.findUnique({ where: { id } });
      if (!visible || !can(me, 'CONG_CU_XEM', visible.projectId)) {
        throw new NotFoundException('Không tìm thấy công cụ.');
      }
      if (!hasFullToolView(me, visible.projectId)) {
        const led = await crewIdsLedBy(this.prisma, me.userId);
        if (!visible.holderCrewId || !led.includes(visible.holderCrewId)) {
          throw new NotFoundException('Không tìm thấy công cụ.');
        }
      }
    }

    const [type, movements] = await Promise.all([
      this.prisma.toolType.findUnique({ where: { id: raw.toolTypeId } }),
      this.prisma.toolMovement.findMany({ where: { toolItemId: raw.id }, orderBy: { occurredAt: 'asc' }, take: 500 }),
    ]);
    const cfg = await toolConfig(this.prisma);
    const cal = await loadCalibrationInfo(this.prisma, [raw], new Map(type ? [[type.id, type]] : []), cfg.soNgayNhacHieuChuan);
    const calibrations = await this.prisma.toolCalibration.findMany({ where: { toolItemId: raw.id }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 100 });
    return {
      ...toolItemView(raw, type, { showPrice: can(me, 'CONG_CU_XEM_GIA', raw.projectId), calibration: cal.get(raw.id) }),
      bienDong: movements.map((m) => toolMovementView(m, type, raw.code)),
      lanHieuChuan: calibrations.map(toolCalibrationView),
    };
  }

  // ---------------------------------------------------------------- "Đang ở đâu" — Tồn theo lô (THEO_LO)

  @Get('cong-cu/lo/doi-chieu')
  async reconcileLots(@CurrentUser() me: UserContext, @Query('projectId') projectId?: string, @Query('loaiId') toolTypeId?: string) {
    if (!hasAnyToolView(me)) {
      throw new ForbiddenException('Bạn không có quyền xem công cụ dụng cụ (cần quyền CONG_CU_XEM).');
    }
    if (projectId && zUuid.safeParse(projectId).success) {
      await assertCanViewPool(this.prisma, me, projectId);
    } else if (!can(me, 'CONG_CU_XEM', null)) {
      throw new ForbiddenException('Đối chiếu toàn công ty cần quyền CONG_CU_XEM toàn công ty, hoặc truyền projectId.');
    }

    const filterTypeId = toolTypeId && zUuid.safeParse(toolTypeId).success ? toolTypeId : undefined;
    const [balances, movements] = await Promise.all([
      this.prisma.toolLotBalance.findMany({
        where: {
          ...(filterTypeId ? { toolTypeId: filterTypeId } : {}),
          ...(projectId && zUuid.safeParse(projectId).success ? { projectId } : {}),
        },
      }),
      this.prisma.toolMovement.findMany({
        where: {
          toolItemId: null,
          ...(filterTypeId ? { toolTypeId: filterTypeId } : {}),
        },
        orderBy: { occurredAt: 'asc' },
      }),
    ]);

    const recomputed = recomputeLotBalances(
      movements.map((m) => ({
        toolTypeId: m.toolTypeId,
        kind: m.kind,
        quantity: parseQuantity(m.quantity.toFixed(4)) ?? 0n,
        fromLocationKey: m.fromLocationKey,
        toLocationKey: m.toLocationKey,
      })),
    );

    const storedByKey = new Map(balances.map((b) => [`${b.toolTypeId}|${b.locationKey}`, b]));
    const keysToCheck = new Set<string>(storedByKey.keys());
    if (!projectId) {
      for (const k of recomputed.keys()) keysToCheck.add(k);
    }

    const mismatches: {
      loaiId: string;
      khoaViTri: string;
      luuSoLuong: string;
      tinhLaiSoLuong: string;
      luuHong: string;
      tinhLaiHong: string;
    }[] = [];

    for (const k of keysToCheck) {
      const stored = storedByKey.get(k);
      const calc = recomputed.get(k);
      const storedQty = stored ? (parseQuantity(stored.quantity.toFixed(4)) ?? 0n) : 0n;
      const storedDmg = stored ? (parseQuantity(stored.damagedQuantity.toFixed(4)) ?? 0n) : 0n;
      const calcQty = calc?.quantity ?? 0n;
      const calcDmg = calc?.damagedQuantity ?? 0n;
      if (storedQty !== calcQty || storedDmg !== calcDmg) {
        const [loaiId, khoaViTri] = k.split('|');
        mismatches.push({
          loaiId,
          khoaViTri,
          luuSoLuong: formatQuantity(storedQty),
          tinhLaiSoLuong: formatQuantity(calcQty),
          luuHong: formatQuantity(storedDmg),
          tinhLaiHong: formatQuantity(calcDmg),
        });
      }
    }

    return {
      khopHoanToan: mismatches.length === 0,
      soDongKiemTra: keysToCheck.size,
      chenhLech: mismatches,
    };
  }

  @Get('cong-cu/lo')
  async listLots(
    @CurrentUser() me: UserContext,
    @Query('projectId') projectId?: string,
    @Query('khoId') warehouseId?: string,
    @Query('loaiId') toolTypeId?: string,
    @Query('viTri') locationKind?: string,
    @Query('nguoiGiuId') holderUserId?: string,
    @Query('congNhanId') holderWorkerId?: string,
    @Query('toDoiId') holderCrewId?: string,
    @Query('baoGomBangKhong') includeZero?: string,
  ) {
    if (!hasAnyToolView(me)) {
      throw new ForbiddenException('Bạn không có quyền xem công cụ dụng cụ (cần quyền CONG_CU_XEM).');
    }
    const scoped = this.prisma.forUser(me);
    let crewOnly = false;
    let ledCrewIds: string[] = [];

    if (projectId && zUuid.safeParse(projectId).success) {
      const access = await assertCanViewPool(this.prisma, me, projectId);
      crewOnly = access.crewOnly;
      ledCrewIds = access.ledCrewIds;
    } else if (warehouseId && zUuid.safeParse(warehouseId).success) {
      const wh = await scoped.warehouse.findUnique({ where: { id: warehouseId }, select: { projectId: true } });
      if (!wh) throw new NotFoundException('Không tìm thấy kho.');
      const access = await assertCanViewPool(this.prisma, me, wh.projectId);
      crewOnly = access.crewOnly;
      ledCrewIds = access.ledCrewIds;
    } else {
      ledCrewIds = await crewIdsLedBy(this.prisma, me.userId);
    }

    const rows = await scoped.toolLotBalance.findMany({
      where: {
        ...(projectId && zUuid.safeParse(projectId).success ? { projectId } : {}),
        ...(warehouseId && zUuid.safeParse(warehouseId).success ? { warehouseId } : {}),
        ...(toolTypeId && zUuid.safeParse(toolTypeId).success ? { toolTypeId } : {}),
        ...((LOCATION_KINDS as readonly string[]).includes(locationKind ?? '') ? { locationKind: locationKind as ToolLocationKind } : {}),
        ...(holderUserId && zUuid.safeParse(holderUserId).success ? { holderUserId } : {}),
        ...(holderWorkerId && zUuid.safeParse(holderWorkerId).success ? { holderWorkerId } : {}),
        ...(holderCrewId && zUuid.safeParse(holderCrewId).success ? { holderCrewId } : {}),
        ...(includeZero === '1' ? {} : { OR: [{ quantity: { gt: 0 } }, { damagedQuantity: { gt: 0 } }] }),
      },
      orderBy: { locationKey: 'asc' },
      take: 2000,
    });

    const filtered = rows.filter((lot) => {
      if (!can(me, 'CONG_CU_XEM', lot.projectId)) return false;
      const lotCrewOnly = crewOnly || !hasFullToolView(me, lot.projectId);
      if (lotCrewOnly) {
        return lot.holderUserId === me.userId || (lot.holderCrewId !== null && ledCrewIds.includes(lot.holderCrewId));
      }
      return true;
    });

    const types = await this.prisma.toolType.findMany({
      where: { id: { in: [...new Set(filtered.map((r) => r.toolTypeId))] } },
    });
    const typesById = new Map(types.map((t) => [t.id, t]));
    return filtered.map((r) => toolLotBalanceView(r, typesById.get(r.toolTypeId), { showPrice: can(me, 'CONG_CU_XEM_GIA', r.projectId) }));
  }

  // ---------------------------------------------------------------- Sổ biến động (chỉ đọc)

  @Get('cong-cu/bien-dong')
  async listMovements(
    @CurrentUser() me: UserContext,
    @Query('projectId') projectId?: string,
    @Query('loaiId') toolTypeId?: string,
    @Query('caiId') toolItemId?: string,
    @Query('loaiBienDong') kind?: string,
  ) {
    if (!hasAnyToolView(me)) {
      throw new ForbiddenException('Bạn không có quyền xem biến động công cụ (cần quyền CONG_CU_XEM).');
    }
    const scoped = this.prisma.forUser(me);
    const ledCrewIds = await crewIdsLedBy(this.prisma, me.userId);
    const rows = await scoped.toolMovement.findMany({
      where: {
        ...(projectId && zUuid.safeParse(projectId).success ? { projectId } : {}),
        ...(toolTypeId && zUuid.safeParse(toolTypeId).success ? { toolTypeId } : {}),
        ...(toolItemId && zUuid.safeParse(toolItemId).success ? { toolItemId } : {}),
        ...((MOVEMENT_KINDS as readonly string[]).includes(kind ?? '') ? { kind: kind as ToolMovementKind } : {}),
      },
      orderBy: { occurredAt: 'desc' },
      take: 1000,
    });
    const filtered = rows.filter((m) => {
      if (!can(me, 'CONG_CU_XEM', m.projectId)) return false;
      if (!hasFullToolView(me, m.projectId)) {
        return (
          m.fromHolderUserId === me.userId ||
          m.toHolderUserId === me.userId ||
          (m.fromHolderCrewId !== null && ledCrewIds.includes(m.fromHolderCrewId)) ||
          (m.toHolderCrewId !== null && ledCrewIds.includes(m.toHolderCrewId))
        );
      }
      return true;
    });
    const [types, items] = await Promise.all([
      this.prisma.toolType.findMany({ where: { id: { in: [...new Set(filtered.map((m) => m.toolTypeId))] } } }),
      this.prisma.toolItem.findMany({
        where: { id: { in: [...new Set(filtered.map((m) => m.toolItemId).filter((v): v is string => v !== null))] } },
        select: { id: true, code: true },
      }),
    ]);
    const typesById = new Map(types.map((t) => [t.id, t]));
    const itemCodeById = new Map(items.map((i) => [i.id, i.code]));
    return filtered.map((m) => toolMovementView(m, typesById.get(m.toolTypeId), m.toolItemId ? (itemCodeById.get(m.toolItemId) ?? null) : null));
  }

  // ---------------------------------------------------------------- "Đồ tôi đang giữ" & phiếu chờ tôi ký (mọi người dùng nội bộ)

  @Get('cong-cu/cua-toi')
  async myTools(@CurrentUser() me: UserContext) {
    const [items, lots, ledCrews] = await Promise.all([
      this.prisma.toolItem.findMany({ where: { holderUserId: me.userId }, orderBy: { code: 'asc' } }),
      this.prisma.toolLotBalance.findMany({
        where: { holderUserId: me.userId, OR: [{ quantity: { gt: 0 } }, { damagedQuantity: { gt: 0 } }] },
        orderBy: { locationKey: 'asc' },
      }),
      crewIdsLedBy(this.prisma, me.userId),
    ]);

    const pendingSlips = await this.prisma.toolIssueSlip.findMany({
      where: {
        status: 'CHO_KY_NHAN',
        OR: [
          { recipientUserId: me.userId },
          { crewRepresentativeUserId: me.userId },
          ...(ledCrews.length ? [{ recipientCrewId: { in: ledCrews } }] : []),
        ],
      },
      include: { lines: { orderBy: { sortOrder: 'asc' } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    const signedSlips = await this.prisma.toolIssueSlip.findMany({
      where: {
        status: 'HOAN_TAT',
        OR: [{ recipientUserId: me.userId }, { signedById: me.userId }],
      },
      include: { lines: { orderBy: { sortOrder: 'asc' } } },
      orderBy: { signedAt: 'desc' },
      take: 100,
    });

    const typeIds = new Set<string>();
    for (const i of items) typeIds.add(i.toolTypeId);
    for (const l of lots) typeIds.add(l.toolTypeId);
    for (const s of [...pendingSlips, ...signedSlips]) for (const l of s.lines) typeIds.add(l.toolTypeId);

    const itemIds = new Set<string>();
    for (const s of [...pendingSlips, ...signedSlips]) for (const l of s.lines) if (l.toolItemId) itemIds.add(l.toolItemId);

    const [types, slipItems] = await Promise.all([
      this.prisma.toolType.findMany({ where: { id: { in: [...typeIds] } } }),
      this.prisma.toolItem.findMany({ where: { id: { in: [...itemIds] } } }),
    ]);
    const typesById = new Map(types.map((t) => [t.id, t]));
    const itemsById = new Map(slipItems.map((i) => [i.id, i]));

    const cfg = await toolConfig(this.prisma);
    const cal = await loadCalibrationInfo(this.prisma, items, typesById, cfg.soNgayNhacHieuChuan);
    return {
      cai: items.map((i) => toolItemView(i, typesById.get(i.toolTypeId), { showPrice: can(me, 'CONG_CU_XEM_GIA', i.projectId), calibration: cal.get(i.id) })),
      lo: lots.map((l) => toolLotBalanceView(l, typesById.get(l.toolTypeId), { showPrice: can(me, 'CONG_CU_XEM_GIA', l.projectId) })),
      phieuChoKy: pendingSlips.map((s) => toolIssueSlipView(s, typesById, itemsById)),
      phieuDaKy: signedSlips.map((s) => toolIssueSlipView(s, typesById, itemsById)),
    };
  }

  // ---------------------------------------------------------------- Biên bản hỏng – mất (xem danh sách nháp đã sinh; lập/xác nhận ở M31-11)

  @Get('cong-cu/bien-ban')
  async listIncidents(
    @CurrentUser() me: UserContext,
    @Query('projectId') projectId?: string,
    @Query('loai') kind?: string,
    @Query('trangThai') status?: string,
    @Query('nguonId') sourceId?: string,
  ) {
    const viewSet = projectsWith(me, 'CONG_CU_XEM');
    if (viewSet !== 'ALL' && viewSet.size === 0) {
      throw new ForbiddenException('Bạn không có quyền xem biên bản công cụ (cần quyền CONG_CU_XEM).');
    }
    const scoped = this.prisma.forUser(me);
    const rows = await scoped.toolIncidentReport.findMany({
      where: {
        ...(projectId && zUuid.safeParse(projectId).success ? { projectId } : {}),
        ...(kind === 'HONG' || kind === 'MAT' ? { kind } : {}),
        ...(status === 'NHAP' || status === 'DA_XAC_NHAN' || status === 'HUY' ? { status } : {}),
        ...(sourceId && zUuid.safeParse(sourceId).success ? { sourceId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const visible = rows.filter((r) => inProjectSet(viewSet, r.projectId));
    const [types, items] = await Promise.all([
      this.prisma.toolType.findMany({ where: { id: { in: [...new Set(visible.map((r) => r.toolTypeId))] } } }),
      this.prisma.toolItem.findMany({
        where: { id: { in: [...new Set(visible.map((r) => r.toolItemId).filter((v): v is string => v !== null))] } },
      }),
    ]);
    const typesById = new Map(types.map((t) => [t.id, t]));
    const itemsById = new Map(items.map((i) => [i.id, i]));
    return visible.map((r) => toolIncidentView(r, typesById.get(r.toolTypeId), r.toolItemId ? itemsById.get(r.toolItemId) : null));
  }
}
