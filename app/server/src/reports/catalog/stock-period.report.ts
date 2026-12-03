// M25-1 (docs/58 mục B.4 số 5, B.5, B.6; kiểm thử B.9 số 1–4):
// Báo cáo dựng sẵn "Tồn kho trong kỳ" (`TON_KHO_KY`).
// - Theo kho, vật tư: tồn đầu, nhập, xuất, hoàn, điều chuyển đến – đi, điều chỉnh kiểm kê, tồn cuối.
// - Số lượng luôn hiển thị với người có `KHO_XEM`; cột giá trị theo giá sổ kho CHỈ hiện khi có `KHO_XEM_GIA`.
// - Dùng hàm và truy vấn sổ kho M9-1 (`stock-calc.ts`, `stock-queries.ts`), đi qua lớp lọc phạm vi dự án.
// - Mỗi ô số có liên kết nguồn trả danh sách phiếu kho đã cộng nên ô đó; phiếu thuộc dự án khác mà người xem
//   không có quyền chỉ hiện số hiệu, không mở được (duocMo = false).

import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Permission } from '../../access/permissions.js';
import { can, canAnywhere, type UserContext } from '../../access/user-context.js';
import { requirePermission } from '../../common/guards.js';
import { parseInput, zDate, zUuid } from '../../common/validation.js';
import { formatQuantity } from '../../money/money.js';
import type { VoucherKind } from '../../stock/stock-calc.js';
import { canSeeStockPrice, materialsById, scaled, stockWarehouse, type WarehouseRow } from '../../stock/stock-queries.js';
import { formatVnDate } from '../report-excel.js';
import {
  buildSourceApiPath,
  REPORT_GROUP_LABELS,
  type ReportColumnDef,
  type ReportDefinition,
  type ReportOutputRow,
  type ReportParamDef,
  type ReportRunContext,
  type ReportRunOutput,
  type ReportSourceRecord,
  type ReportSourceResult,
} from '../report-types.js';
import { aggregateStockPeriod, filterEntriesForStockColumn, type StockPeriodEntryInput } from './stock-period-calc.js';

export const STOCK_PERIOD_REPORT_CODE = 'TON_KHO_KY';

const VOUCHER_KIND_LABELS: Record<VoucherKind, string> = {
  PHIEU_NHAP: 'Phiếu nhập kho',
  PHIEU_XUAT: 'Phiếu xuất kho',
  PHIEU_HOAN: 'Phiếu hoàn kho',
  DIEU_CHUYEN: 'Phiếu điều chuyển',
  KIEM_KE: 'Phiếu kiểm kê',
  DIEU_CHINH: 'Phiếu điều chỉnh',
  TRA_NCC: 'Phiếu trả lại nhà cung cấp',
};

const PARAMS: readonly ReportParamDef[] = [
  { ma: 'projectId', ten: 'Dự án', loai: 'duAn', batBuoc: false, moTa: 'Để trống để xem mọi kho trong phạm vi quyền.' },
  { ma: 'khoId', ten: 'Kho', loai: 'kho', batBuoc: false, moTa: 'Lọc theo một kho cụ thể.' },
  { ma: 'vatTuId', ten: 'Vật tư', loai: 'vatTu', batBuoc: false, moTa: 'Lọc theo một vật tư cụ thể.' },
  { ma: 'tuNgay', ten: 'Từ ngày', loai: 'ngay', batBuoc: true, moTa: 'Ngày đầu kỳ (YYYY-MM-DD), mặc định đầu tháng hiện tại.' },
  { ma: 'denNgay', ten: 'Đến ngày', loai: 'ngay', batBuoc: true, moTa: 'Ngày cuối kỳ (YYYY-MM-DD), mặc định hôm nay.' },
];

const ALL_COLUMNS: readonly ReportColumnDef[] = [
  { ma: 'maKho', ten: 'Mã kho', kieu: 'chu', doRong: 14 },
  { ma: 'tenKho', ten: 'Tên kho', kieu: 'chu', doRong: 24 },
  { ma: 'maVatTu', ten: 'Mã vật tư', kieu: 'chu', doRong: 14 },
  { ma: 'tenVatTu', ten: 'Tên vật tư', kieu: 'chu', doRong: 34 },
  { ma: 'donVi', ten: 'Đơn vị', kieu: 'chu', doRong: 10 },
  { ma: 'tonDauSoLuong', ten: 'Tồn đầu (SL)', kieu: 'khoiLuong', coNguon: true, doRong: 15 },
  { ma: 'tonDauGiaTri', ten: 'Tồn đầu (đồng)', kieu: 'tien', quyenXem: 'KHO_XEM_GIA', coTong: true, coNguon: true, doRong: 18 },
  { ma: 'nhapSoLuong', ten: 'Nhập (SL)', kieu: 'khoiLuong', coNguon: true, doRong: 14 },
  { ma: 'nhapGiaTri', ten: 'Nhập (đồng)', kieu: 'tien', quyenXem: 'KHO_XEM_GIA', coTong: true, coNguon: true, doRong: 18 },
  { ma: 'xuatSoLuong', ten: 'Xuất (SL)', kieu: 'khoiLuong', coNguon: true, doRong: 14 },
  { ma: 'xuatGiaTri', ten: 'Xuất (đồng)', kieu: 'tien', quyenXem: 'KHO_XEM_GIA', coTong: true, coNguon: true, doRong: 18 },
  { ma: 'hoanSoLuong', ten: 'Hoàn (SL)', kieu: 'khoiLuong', coNguon: true, doRong: 14 },
  { ma: 'hoanGiaTri', ten: 'Hoàn (đồng)', kieu: 'tien', quyenXem: 'KHO_XEM_GIA', coTong: true, coNguon: true, doRong: 18 },
  { ma: 'dieuChuyenDenSoLuong', ten: 'ĐC đến (SL)', kieu: 'khoiLuong', coNguon: true, doRong: 14 },
  { ma: 'dieuChuyenDenGiaTri', ten: 'ĐC đến (đồng)', kieu: 'tien', quyenXem: 'KHO_XEM_GIA', coTong: true, coNguon: true, doRong: 18 },
  { ma: 'dieuChuyenDiSoLuong', ten: 'ĐC đi (SL)', kieu: 'khoiLuong', coNguon: true, doRong: 14 },
  { ma: 'dieuChuyenDiGiaTri', ten: 'ĐC đi (đồng)', kieu: 'tien', quyenXem: 'KHO_XEM_GIA', coTong: true, coNguon: true, doRong: 18 },
  { ma: 'dieuChinhKiemKeSoLuong', ten: 'ĐC kiểm kê (SL)', kieu: 'khoiLuong', coNguon: true, doRong: 16 },
  { ma: 'dieuChinhKiemKeGiaTri', ten: 'ĐC kiểm kê (đồng)', kieu: 'tien', quyenXem: 'KHO_XEM_GIA', coTong: true, coNguon: true, doRong: 18 },
  { ma: 'tonCuoiSoLuong', ten: 'Tồn cuối (SL)', kieu: 'khoiLuong', coNguon: true, doRong: 15 },
  { ma: 'tonCuoiGiaTri', ten: 'Tồn cuối (đồng)', kieu: 'tien', quyenXem: 'KHO_XEM_GIA', coTong: true, coNguon: true, doRong: 18 },
];

interface ParsedStockPeriodParams {
  projectId: string | null;
  khoId: string | null;
  vatTuId: string | null;
  tuNgay: string;
  denNgay: string;
  toDateObj: Date;
}

function vnTodayIso(): string {
  const vn = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return vn.toISOString().slice(0, 10);
}

function firstDayOfMonth(isoDay: string): string {
  return `${isoDay.slice(0, 7)}-01`;
}

function strParam(raw: Record<string, unknown>, key: string): string | null {
  const v = raw[key];
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

function parseParams(raw: Record<string, unknown>): ParsedStockPeriodParams {
  const projectId = strParam(raw, 'projectId');
  const khoId = strParam(raw, 'khoId');
  const vatTuId = strParam(raw, 'vatTuId');

  if (projectId && !zUuid.safeParse(projectId).success) throw new BadRequestException('Mã dự án không hợp lệ.');
  if (khoId && !zUuid.safeParse(khoId).success) throw new BadRequestException('Mã kho không hợp lệ.');
  if (vatTuId && !zUuid.safeParse(vatTuId).success) throw new BadRequestException('Mã vật tư không hợp lệ.');

  const todayIso = vnTodayIso();
  const rawFrom = strParam(raw, 'tuNgay');
  const rawTo = strParam(raw, 'denNgay');
  const denNgayDate = rawTo ? parseInput(zDate, rawTo) : parseInput(zDate, todayIso);
  const denNgay = denNgayDate.toISOString().slice(0, 10);
  const tuNgayDate = rawFrom ? parseInput(zDate, rawFrom) : parseInput(zDate, firstDayOfMonth(denNgay));
  const tuNgay = tuNgayDate.toISOString().slice(0, 10);

  if (denNgay < tuNgay) {
    throw new BadRequestException('Đến ngày phải lớn hơn hoặc bằng từ ngày.');
  }

  return { projectId, khoId, vatTuId, tuNgay, denNgay, toDateObj: denNgayDate };
}

/** Xác định danh sách kho và phạm vi dự án mà người dùng được chạy báo cáo tồn kho trong kỳ. */
async function resolveWarehouses(
  ctx: ReportRunContext,
  params: ParsedStockPeriodParams,
): Promise<{ warehouses: WarehouseRow[]; scopeProjectId: string | null }> {
  const { scoped, me } = ctx;
  if (params.projectId) {
    const project = await scoped.project.findUnique({ where: { id: params.projectId }, select: { id: true } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    requirePermission(me, 'KHO_XEM', params.projectId);
  }
  if (params.khoId) {
    const warehouse = await stockWarehouse(scoped, me, params.khoId, 'KHO_XEM');
    if (params.projectId && warehouse.projectId !== params.projectId) {
      throw new BadRequestException('Kho được chọn không thuộc dự án đang lọc.');
    }
    return { warehouses: [warehouse], scopeProjectId: warehouse.projectId };
  }
  if (!params.projectId && !canAnywhere(me, 'KHO_XEM')) {
    throw new ForbiddenException('Bạn không có quyền xem kho (cần quyền KHO_XEM).');
  }
  const all = await scoped.warehouse.findMany({
    where: params.projectId ? { projectId: params.projectId } : {},
    orderBy: { code: 'asc' },
  });
  const allowed = all.filter((w) => can(me, 'KHO_XEM', w.projectId));
  return { warehouses: allowed, scopeProjectId: params.projectId };
}

/**
 * Nạp bút toán sổ kho đến hết `toDate` cho danh sách kho (qua `scoped` — lớp lọc phạm vi dự án).
 * Thông tin loại phiếu (`kind`) tra bằng `prisma.stockVoucher` chỉ lấy `{ id, kind }` để giữ được cả phiếu
 * điều chuyển từ kho của dự án khác sang kho hiện tại (giống `warehouses.controller.ts` dòng 195).
 */
async function loadStockPeriodEntries(
  ctx: ReportRunContext,
  warehouseIds: readonly string[],
  toDate: Date,
  materialId?: string | null,
): Promise<{
  entries: StockPeriodEntryInput[];
  voucherMeta: Map<string, { id: string; number: string; kind: VoucherKind; date: Date; warehouseId: string; projectId: string | null }>;
}> {
  if (!warehouseIds.length) return { entries: [], voucherMeta: new Map() };
  const rows = await ctx.scoped.stockEntry.findMany({
    where: {
      warehouseId: { in: [...warehouseIds] },
      ...(materialId ? { materialId } : {}),
      date: { lte: toDate },
    },
    orderBy: [{ warehouseId: 'asc' }, { seq: 'asc' }],
  });
  const voucherIds = [...new Set(rows.map((r) => r.voucherId))];
  const vouchers = voucherIds.length
    ? await ctx.prisma.stockVoucher.findMany({
        where: { id: { in: voucherIds } },
        select: { id: true, number: true, kind: true, date: true, warehouseId: true, projectId: true },
      })
    : [];
  const voucherMeta = new Map(vouchers.map((v) => [v.id, v]));
  const entries: StockPeriodEntryInput[] = rows.map((r) => ({
    warehouseId: r.warehouseId,
    materialId: r.materialId,
    voucherId: r.voucherId,
    voucherKind: (voucherMeta.get(r.voucherId)?.kind ?? 'PHIEU_NHAP') as VoucherKind,
    date: r.date.toISOString().slice(0, 10),
    quantity: scaled(r.quantity),
    value: r.value,
    seq: r.seq,
  }));
  return { entries, voucherMeta };
}

export const stockPeriodReport: ReportDefinition = {
  ma: STOCK_PERIOD_REPORT_CODE,
  ten: 'Tồn kho trong kỳ',
  nhom: 'VAT_TU',
  moTa: 'Tổng hợp tồn đầu, nhập, xuất, hoàn, điều chuyển đến – đi, điều chỉnh kiểm kê và tồn cuối theo kho và vật tư trong kỳ.',
  cachTinh:
    'Tính trực tiếp từ bút toán sổ kho đã ghi sổ (M9-1). Tồn đầu = tổng bút toán trước từ ngày; phát sinh phân theo loại phiếu trong khoảng [từ ngày, đến ngày]; tồn cuối = tồn đầu + nhập − xuất + hoàn + điều chuyển đến − điều chuyển đi + điều chỉnh kiểm kê (bằng tồn sổ kho tại đến ngày). Giá trị theo giá bình quân gia quyền trên sổ kho, chỉ hiện với người có quyền KHO_XEM_GIA.',
  thamSo: PARAMS,
  quyenCan: ['KHO_XEM'],
  cot: ALL_COLUMNS,
  nhomNhayCam: 'DON_GIA',

  coTheChay(me: UserContext): boolean {
    return canAnywhere(me, 'KHO_XEM');
  },

  async chay(ctx: ReportRunContext, rawParams: Record<string, unknown>): Promise<ReportRunOutput> {
    const params = parseParams(rawParams);
    const { warehouses, scopeProjectId } = await resolveWarehouses(ctx, params);

    // Xác định quyền xem giá trị trên từng kho.
    const priceByWarehouse = new Map<string, boolean>(
      warehouses.map((w) => [w.id, canSeeStockPrice(ctx.me, w.projectId)]),
    );
    const anyShowPrice =
      warehouses.length > 0
        ? warehouses.some((w) => priceByWarehouse.get(w.id) === true)
        : scopeProjectId !== null
          ? canSeeStockPrice(ctx.me, scopeProjectId)
          : canAnywhere(ctx.me, 'KHO_XEM_GIA');
    const allShowPrice =
      warehouses.length > 0
        ? warehouses.every((w) => priceByWarehouse.get(w.id) === true)
        : anyShowPrice;

    const visibleColumns = ALL_COLUMNS.filter((c) => !c.quyenXem || anyShowPrice);
    const daCheCot = !allShowPrice;
    const quyenCotDaMo: Permission[] = anyShowPrice ? ['KHO_XEM_GIA'] : [];

    const { entries } = await loadStockPeriodEntries(
      ctx,
      warehouses.map((w) => w.id),
      params.toDateObj,
      params.vatTuId,
    );
    const aggregated = aggregateStockPeriod(entries, params.tuNgay, params.denNgay);
    const warehouseMap = new Map(warehouses.map((w) => [w.id, w]));
    const materials = await materialsById(ctx.scoped, aggregated.map((r) => r.materialId));

    const sorted = aggregated.sort((a, b) => {
      const wa = warehouseMap.get(a.warehouseId)?.code ?? '';
      const wb = warehouseMap.get(b.warehouseId)?.code ?? '';
      const byWh = wa.localeCompare(wb);
      if (byWh !== 0) return byWh;
      const ma = materials.get(a.materialId)?.code ?? '';
      const mb = materials.get(b.materialId)?.code ?? '';
      return ma.localeCompare(mb);
    });

    const normalizedParams: Record<string, unknown> = {
      ...(params.projectId ? { projectId: params.projectId } : {}),
      ...(params.khoId ? { khoId: params.khoId } : {}),
      ...(params.vatTuId ? { vatTuId: params.vatTuId } : {}),
      tuNgay: params.tuNgay,
      denNgay: params.denNgay,
    };

    const totals: Record<string, bigint> = {
      tonDauGiaTri: 0n,
      nhapGiaTri: 0n,
      xuatGiaTri: 0n,
      hoanGiaTri: 0n,
      dieuChuyenDenGiaTri: 0n,
      dieuChuyenDiGiaTri: 0n,
      dieuChinhKiemKeGiaTri: 0n,
      tonCuoiGiaTri: 0n,
    };
    let hiddenWarehousesCount = 0;
    const hiddenWarehouses = new Set<string>();

    const dong: ReportOutputRow[] = sorted.map((r) => {
      const w = warehouseMap.get(r.warehouseId);
      const m = materials.get(r.materialId);
      const rowShowPrice = priceByWarehouse.get(r.warehouseId) === true;
      if (!rowShowPrice && anyShowPrice) hiddenWarehouses.add(r.warehouseId);

      const values: Record<string, string | number | bigint | null> = {
        maKho: w?.code ?? '',
        tenKho: w?.name ?? '',
        maVatTu: m?.code ?? '',
        tenVatTu: m?.name ?? '',
        donVi: m?.unit ?? '',
        tonDauSoLuong: formatQuantity(r.tonDau.quantity),
        nhapSoLuong: formatQuantity(r.nhap.quantity),
        xuatSoLuong: formatQuantity(r.xuat.quantity),
        hoanSoLuong: formatQuantity(r.hoan.quantity),
        dieuChuyenDenSoLuong: formatQuantity(r.dieuChuyenDen.quantity),
        dieuChuyenDiSoLuong: formatQuantity(r.dieuChuyenDi.quantity),
        dieuChinhKiemKeSoLuong: formatQuantity(r.dieuChinhKiemKe.quantity),
        tonCuoiSoLuong: formatQuantity(r.tonCuoi.quantity),
      };

      if (anyShowPrice) {
        if (rowShowPrice) {
          values.tonDauGiaTri = r.tonDau.value;
          values.nhapGiaTri = r.nhap.value;
          values.xuatGiaTri = r.xuat.value;
          values.hoanGiaTri = r.hoan.value;
          values.dieuChuyenDenGiaTri = r.dieuChuyenDen.value;
          values.dieuChuyenDiGiaTri = r.dieuChuyenDi.value;
          values.dieuChinhKiemKeGiaTri = r.dieuChinhKiemKe.value;
          values.tonCuoiGiaTri = r.tonCuoi.value;
          totals.tonDauGiaTri += r.tonDau.value;
          totals.nhapGiaTri += r.nhap.value;
          totals.xuatGiaTri += r.xuat.value;
          totals.hoanGiaTri += r.hoan.value;
          totals.dieuChuyenDenGiaTri += r.dieuChuyenDen.value;
          totals.dieuChuyenDiGiaTri += r.dieuChuyenDi.value;
          totals.dieuChinhKiemKeGiaTri += r.dieuChinhKiemKe.value;
          totals.tonCuoiGiaTri += r.tonCuoi.value;
        } else {
          values.tonDauGiaTri = null;
          values.nhapGiaTri = null;
          values.xuatGiaTri = null;
          values.hoanGiaTri = null;
          values.dieuChuyenDenGiaTri = null;
          values.dieuChuyenDiGiaTri = null;
          values.dieuChinhKiemKeGiaTri = null;
          values.tonCuoiGiaTri = null;
        }
      }

      const nguon: ReportOutputRow['nguon'] = {};
      for (const col of visibleColumns) {
        if (!col.coNguon) continue;
        // Không gắn liên kết ô giá trị nếu dòng này bị che giá trị.
        if (col.quyenXem === 'KHO_XEM_GIA' && !rowShowPrice) continue;
        nguon[col.ma] = {
          dongKey: r.key,
          cot: col.ma,
          duongDanApi: buildSourceApiPath(STOCK_PERIOD_REPORT_CODE, normalizedParams, r.key, col.ma),
        };
      }

      return {
        key: r.key,
        nhom: w ? `${w.code} – ${w.name}` : null,
        o: values,
        nguon,
      };
    });

    hiddenWarehousesCount = hiddenWarehouses.size;

    const tong: Record<string, string | number | bigint | null> = {};
    if (anyShowPrice) {
      for (const col of visibleColumns) {
        if (col.coTong) tong[col.ma] = totals[col.ma] ?? 0n;
      }
    }

    const labelParts: string[] = [`Kỳ ${formatVnDate(params.tuNgay)} – ${formatVnDate(params.denNgay)}`];
    if (params.khoId && warehouses[0]) {
      labelParts.push(`Kho ${warehouses[0].code} – ${warehouses[0].name}`);
    } else if (params.projectId) {
      const p = await ctx.scoped.project.findUnique({ where: { id: params.projectId }, select: { code: true, name: true } });
      if (p) labelParts.push(`Dự án ${p.code} – ${p.name}`);
    } else {
      labelParts.push('Tất cả kho trong phạm vi quyền');
    }
    if (params.vatTuId) {
      const m = (await materialsById(ctx.scoped, [params.vatTuId])).get(params.vatTuId);
      if (m) labelParts.push(`Vật tư ${m.code} – ${m.name}`);
    }

    const ghiChu: string[] = [];
    if (!anyShowPrice) {
      ghiChu.push('Các cột giá trị đã được ẩn vì tài khoản không có quyền xem giá kho (KHO_XEM_GIA).');
    } else if (hiddenWarehousesCount > 0) {
      ghiChu.push(`Tổng giá trị chưa gồm ${hiddenWarehousesCount} kho mà bạn không có quyền xem giá (KHO_XEM_GIA).`);
    }

    return {
      maBaoCao: STOCK_PERIOD_REPORT_CODE,
      tenBaoCao: this.ten,
      nhom: this.nhom,
      tenNhom: REPORT_GROUP_LABELS[this.nhom],
      cachTinh: this.cachTinh,
      thamSo: normalizedParams,
      nhanThamSo: labelParts.join('; '),
      projectId: scopeProjectId,
      chayLuc: new Date(),
      nguoiChay: { id: ctx.me.userId, tenDangNhap: ctx.me.username, hoTen: ctx.me.fullName },
      cot: visibleColumns,
      daCheCot,
      quyenCotDaMo,
      dong,
      tong,
      ghiChu,
    };
  },

  async nguonO(
    ctx: ReportRunContext,
    rawParams: Record<string, unknown>,
    dongKey: string,
    cot: string,
  ): Promise<ReportSourceResult> {
    const params = parseParams(rawParams);
    const colDef = ALL_COLUMNS.find((c) => c.ma === cot && c.coNguon);
    if (!colDef) {
      throw new BadRequestException(`Cột "${cot}" không tồn tại hoặc không có liên kết nguồn.`);
    }

    const [warehouseId, materialId] = dongKey.split(':');
    if (!warehouseId || !materialId || !zUuid.safeParse(warehouseId).success || !zUuid.safeParse(materialId).success) {
      throw new BadRequestException('Khóa dòng (dongKey) phải có dạng "<khoId>:<vatTuId>".');
    }

    // Kiểm tra quyền truy cập kho (qua lớp lọc phạm vi dự án + quyền KHO_XEM).
    const warehouse = await stockWarehouse(ctx.scoped, ctx.me, warehouseId, 'KHO_XEM');
    if (params.projectId && warehouse.projectId !== params.projectId) {
      throw new BadRequestException('Kho của dòng không thuộc dự án đang lọc.');
    }
    if (params.khoId && warehouse.id !== params.khoId) {
      throw new BadRequestException('Kho của dòng không khớp tham số kho đang lọc.');
    }

    const showPrice = canSeeStockPrice(ctx.me, warehouse.projectId);
    if (colDef.quyenXem === 'KHO_XEM_GIA' && !showPrice) {
      throw new ForbiddenException('Bạn không có quyền xem nguồn của cột giá trị (cần quyền KHO_XEM_GIA).');
    }

    const { entries, voucherMeta } = await loadStockPeriodEntries(ctx, [warehouse.id], params.toDateObj, materialId);
    const matched = filterEntriesForStockColumn(entries, params.tuNgay, params.denNgay, cot);
    if (!matched) {
      throw new BadRequestException(`Cột "${cot}" không có liên kết nguồn.`);
    }

    // Gom theo phiếu kho để mỗi chứng từ hiện một dòng nguồn rõ ràng (tổng vẫn khớp tuyệt đối với ô).
    const grouped = new Map<string, { voucherId: string; quantity: bigint; value: bigint; firstSeq: number }>();
    for (const m of matched) {
      const prev = grouped.get(m.entry.voucherId);
      if (prev) {
        prev.quantity += m.displayQuantity;
        prev.value += m.displayValue;
      } else {
        grouped.set(m.entry.voucherId, {
          voucherId: m.entry.voucherId,
          quantity: m.displayQuantity,
          value: m.displayValue,
          firstSeq: m.entry.seq,
        });
      }
    }

    const voucherIds = [...grouped.keys()];
    // Kiểm tra quyền xem từng phiếu kho gốc qua `scoped` (lớp lọc phạm vi dự án) + quyền KHO_XEM tại dự án của phiếu.
    // Ví dụ: phiếu điều chuyển từ kho của dự án khác mà người xem không được phân quyền -> chỉ hiện số hiệu, không mở được.
    const visibleVouchers = voucherIds.length
      ? await ctx.scoped.stockVoucher.findMany({
          where: { id: { in: voucherIds } },
          select: { id: true, projectId: true },
        })
      : [];
    const openableIds = new Set(
      visibleVouchers.filter((v) => can(ctx.me, 'KHO_XEM', v.projectId)).map((v) => v.id),
    );

    let totalQty = 0n;
    let totalVal = 0n;
    const banGhi: ReportSourceRecord[] = [...grouped.values()]
      .sort((a, b) => a.firstSeq - b.firstSeq)
      .map((g) => {
        totalQty += g.quantity;
        totalVal += g.value;
        const meta = voucherMeta.get(g.voucherId);
        const canOpen = openableIds.has(g.voucherId);
        const kind = (meta?.kind ?? 'PHIEU_NHAP') as VoucherKind;
        return {
          id: canOpen ? g.voucherId : null,
          loai: 'PHIEU_KHO',
          loaiChiTiet: kind,
          soHieu: meta?.number ?? '',
          ngay: meta ? meta.date.toISOString().slice(0, 10) : '',
          dienGiai: VOUCHER_KIND_LABELS[kind] ?? kind,
          soLuong: formatQuantity(g.quantity),
          giaTri: showPrice ? g.value : null,
          duocMo: canOpen,
          duongDan: canOpen ? `phieu-kho/${g.voucherId}` : null,
          ghiChu: canOpen ? null : 'Chứng từ thuộc kho/dự án bạn không có quyền xem, chỉ hiện số hiệu để đối chiếu.',
        };
      });

    return {
      maBaoCao: STOCK_PERIOD_REPORT_CODE,
      dongKey,
      cot,
      tenCot: colDef.ten,
      tongSoBanGhi: banGhi.length,
      tongSoLuong: formatQuantity(totalQty),
      tongGiaTri: showPrice ? totalVal : null,
      banGhi,
    };
  },
};
