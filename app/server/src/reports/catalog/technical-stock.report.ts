// M32-14 (docs/67 mục 4.5 điểm 4, mục 4.7 điểm 5, mục 11 điểm 12; kiểm thử mục 7 số 13, 14, 15, 17): báo cáo theo mẫu công ty
// "Tồn kho vật tư kỹ thuật theo công trình" (`TON_KHO_VAT_TU_CONG_TRINH`), nhóm MAU_CONG_TY.
// - Tham số: `denNgay` (mặc định hôm nay theo giờ Việt Nam), dự án (một hoặc mọi dự án được xem), bộ lọc khu vực/đội (mã đơn vị, M32-3).
// - Chỉ dự án người chạy có quyền `KHO_XEM`; kho công trình của dự án (kho công ty không thuộc công trình nào nên không đưa vào).
// - Số lấy từ sổ kho M9 (`StockEntry`) đến hết `denNgay` — đúng số dư như thẻ kho tại ngày đó.
// - Cột giá (đơn giá bình quân, thành tiền) che theo `KHO_XEM_GIA` ở máy chủ: chỉ hiện khi người chạy được xem giá ở MỌI dự án trong
//   kết quả; thiếu ở một dự án thì loại cột khỏi kết quả (không có trong API lẫn Excel, nhóm tiêu đề co lại theo M32-8).
// - Nhóm vật tư kỹ thuật lấy từ cấu hình `nhomVatTuKyThuat` (bộ cấu hình mẫu M32-5), trống = mọi vật tư; danh sách 368 còn chờ xác nhận.
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Permission } from '../../access/permissions.js';
import { can, canAnywhere, type UserContext } from '../../access/user-context.js';
import { formatQuantity } from '../../money/money.js';
import type { VoucherKind } from '../../stock/stock-calc.js';
import { canSeeStockPrice, scaled } from '../../stock/stock-queries.js';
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
import { parseUnitFilter, projectIdsForFilter, unitFilterLabels, unitFilterParamsOut, type UnitFilterParams } from './company-template-filters.js';
import { buildTechnicalStockRows, technicalStockTotals, type TsMaterial } from './technical-stock-calc.js';

export const TECHNICAL_STOCK_REPORT_CODE = 'TON_KHO_VAT_TU_CONG_TRINH';

const PARAMS: readonly ReportParamDef[] = [
  { ma: 'denNgay', ten: 'Đến ngày', loai: 'ngay', batBuoc: false, moTa: 'Để trống là hôm nay. Tồn kho tính đến hết ngày này.' },
  { ma: 'projectId', ten: 'Dự án', loai: 'duAn', batBuoc: false, moTa: 'Để trống để lấy mọi dự án trong phạm vi quyền.' },
  { ma: 'khuVuc', ten: 'Mã khu vực', loai: 'chuoi', batBuoc: false, moTa: 'Mã đơn vị khu vực (Quản trị → Tổ chức); để trống = mọi khu vực.' },
  { ma: 'doi', ten: 'Mã đội thi công', loai: 'chuoi', batBuoc: false, moTa: 'Mã đội thi công (Quản trị → Tổ chức); để trống = mọi đội.' },
];

const PRICE: Permission = 'KHO_XEM_GIA';
/** Khóa cấu hình nhóm vật tư kỹ thuật — trùng `TECH_MATERIAL_SETTING_KEY` của bộ cấu hình mẫu (M32-5); không nhập từ controller đó để
 *  tránh vòng nhập (controller cấu hình mẫu nhập danh mục báo cáo). Bài kiểm thử M32-14 so hai giá trị. */
export const TECH_MATERIAL_KEY = 'nhomVatTuKyThuat';

export const TECHNICAL_STOCK_COLUMNS: readonly ReportColumnDef[] = [
  { ma: 'maVatTu', ten: 'Mã vật tư', kieu: 'chu', doRong: 16 },
  { ma: 'tenVatTu', ten: 'Tên vật tư', kieu: 'chu', doRong: 34 },
  { ma: 'nhomVatTu', ten: 'Nhóm vật tư', kieu: 'chu', doRong: 16 },
  { ma: 'donVi', ten: 'Đơn vị', kieu: 'chu', doRong: 8 },
  { ma: 'khoiLuongTon', ten: 'Khối lượng tồn', kieu: 'khoiLuong', coNguon: true, doRong: 16 },
  { ma: 'donGiaBinhQuan', ten: 'Đơn giá bình quân', kieu: 'tien', quyenXem: PRICE, doRong: 16 },
  { ma: 'thanhTien', ten: 'Thành tiền', kieu: 'tien', quyenXem: PRICE, coTong: true, coNguon: true, doRong: 18 },
  { ma: 'metDaiQuyDoi', ten: 'Mét dài quy đổi', kieu: 'khoiLuong', donVi: 'm', doRong: 16 },
  { ma: 'donTrong', ten: 'Đơn trọng', kieu: 'khoiLuong', donVi: 'kg/m', doRong: 14 },
  { ma: 'khoiLuongTan', ten: 'Khối lượng thép', kieu: 'khoiLuong', donVi: 'tấn', coTong: true, doRong: 16 },
];

const VOUCHER_KIND_LABELS: Record<VoucherKind, string> = {
  PHIEU_NHAP: 'Phiếu nhập', PHIEU_XUAT: 'Phiếu xuất', PHIEU_HOAN: 'Phiếu hoàn', DIEU_CHUYEN: 'Điều chuyển', KIEM_KE: 'Kiểm kê', DIEU_CHINH: 'Điều chỉnh', TRA_NCC: 'Trả nhà cung cấp',
};

interface ParsedParams { toIso: string; filter: UnitFilterParams }

function vnTodayIso(): string {
  return new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function parseTechnicalStockParams(raw: Record<string, unknown>, today: string = vnTodayIso()): ParsedParams {
  const given = raw.denNgay === undefined || raw.denNgay === null ? '' : String(raw.denNgay).trim();
  let toIso = today;
  if (given) {
    const d = new Date(`${given}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(given) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== given) {
      throw new BadRequestException('Ngày xem (denNgay) không hợp lệ, dạng YYYY-MM-DD.');
    }
    toIso = given;
  }
  return { toIso, filter: parseUnitFilter(raw) };
}

/** Nhóm vật tư kỹ thuật theo cấu hình (trống = mọi vật tư). */
async function technicalGroups(ctx: ReportRunContext): Promise<string[]> {
  const row = await ctx.prisma.appSetting.findUnique({ where: { key: TECH_MATERIAL_KEY } });
  const list = (row?.value as { nhom?: unknown } | null | undefined)?.nhom;
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string' && item.trim() !== '') : [];
}

async function load(ctx: ReportRunContext, p: ParsedParams) {
  if (!canAnywhere(ctx.me, 'KHO_XEM')) throw new ForbiddenException('Cần quyền xem kho (KHO_XEM) để chạy báo cáo tồn kho vật tư kỹ thuật.');
  const ids = await projectIdsForFilter(ctx.prisma, p.filter);
  const visible = await ctx.scoped.project.findMany({ ...(ids ? { where: { id: { in: ids } } } : {}), orderBy: { code: 'asc' }, select: { id: true, code: true, name: true } });
  const allowed = visible.filter((project) => can(ctx.me, 'KHO_XEM', project.id));
  if (p.filter.projectId && !allowed.length) throw new NotFoundException('Không tìm thấy dự án.');
  const projectIds = allowed.map((project) => project.id);
  const warehouses = projectIds.length
    ? (await ctx.scoped.warehouse.findMany({ where: { projectId: { in: projectIds }, kind: 'CONG_TRINH' }, select: { id: true, projectId: true } })).map((w) => ({ id: w.id, projectId: w.projectId! }))
    : [];
  const toDate = new Date(`${p.toIso}T00:00:00.000Z`);
  const groups = warehouses.length
    ? await ctx.scoped.stockEntry.groupBy({ by: ['warehouseId', 'materialId'], where: { warehouseId: { in: warehouses.map((w) => w.id) }, date: { lte: toDate } }, _sum: { quantity: true, value: true } })
    : [];
  const balances = groups.map((g) => ({ warehouseId: g.warehouseId, materialId: g.materialId, quantity: scaled(g._sum.quantity), value: g._sum.value ?? 0n }));
  const materialIds = [...new Set(balances.map((b) => b.materialId))];
  const materialRows = materialIds.length ? await ctx.scoped.material.findMany({ where: { id: { in: materialIds } } }) : [];
  const materials = new Map<string, TsMaterial>(materialRows.map((m) => [m.id, { id: m.id, code: m.code, name: m.name, unit: m.unit, group: m.group, unitWeight: m.unitWeightKgPerM ? scaled(m.unitWeightKgPerM) : null }]));
  const techGroups = await technicalGroups(ctx);
  // Cột giá chỉ hiện khi được xem giá ở mọi dự án của kết quả (không có dự án nào: theo quyền ở bất kỳ đâu).
  const showPrice = allowed.length ? allowed.every((project) => canSeeStockPrice(ctx.me, project.id)) : canAnywhere(ctx.me, PRICE);
  const rows = buildTechnicalStockRows({ projects: allowed, warehouses, balances, materials, groups: techGroups, showPrice });
  return { allowed, warehouses, rows, showPrice, techGroups, toDate };
}

function paramsOf(p: ParsedParams): Record<string, unknown> {
  return { denNgay: p.toIso, ...unitFilterParamsOut(p.filter) };
}

export const technicalStockReport: ReportDefinition = {
  ma: TECHNICAL_STOCK_REPORT_CODE,
  ten: 'Tồn kho vật tư kỹ thuật theo công trình',
  nhom: 'MAU_CONG_TY',
  moTa: 'Mỗi công trình một nhóm, mỗi vật tư kỹ thuật một dòng: khối lượng tồn, đơn giá bình quân, thành tiền tại ngày xem; thép có mét dài quy đổi, đơn trọng và khối lượng tấn.',
  cachTinh:
    'Khối lượng tồn và thành tiền = tổng bút toán sổ kho của các kho công trình của dự án đến hết ngày xem (bình quân gia quyền như thẻ kho). Đơn giá bình quân = thành tiền ÷ khối lượng tồn. Vật tư có đơn trọng: mét dài quy đổi = khối lượng ÷ đơn trọng (chỉ để xem, làm tròn 2 chữ số), khối lượng tấn = khối lượng kg ÷ 1.000. Tổng mỗi công trình và tổng chung chỉ cộng thành tiền; khối lượng chỉ cộng trong cùng đơn vị (cột khối lượng thép tính bằng tấn). Nhóm vật tư kỹ thuật theo cấu hình, để trống thì lấy mọi vật tư.',
  thamSo: PARAMS,
  quyenCan: ['KHO_XEM'],
  cot: TECHNICAL_STOCK_COLUMNS,
  nhomNhayCam: 'DON_GIA',

  coTheChay(me: UserContext): boolean {
    return canAnywhere(me, 'KHO_XEM');
  },

  async chay(ctx: ReportRunContext, rawParams: Record<string, unknown>): Promise<ReportRunOutput> {
    const p = parseTechnicalStockParams(rawParams);
    const { rows, showPrice, techGroups } = await load(ctx, p);
    const params = paramsOf(p);
    const cot = TECHNICAL_STOCK_COLUMNS.filter((c) => !c.quyenXem || showPrice);
    const dong: ReportOutputRow[] = rows.map((row) => {
      const nguon: ReportOutputRow['nguon'] = {};
      for (const c of cot) if (c.coNguon && row.o[c.ma] !== undefined && row.o[c.ma] !== null) nguon[c.ma] = { dongKey: row.key, cot: c.ma, duongDanApi: buildSourceApiPath(TECHNICAL_STOCK_REPORT_CODE, params, row.key, c.ma) };
      return { key: row.key, nhom: row.nhom, o: row.o, nguon };
    });
    const ghiChu = [
      techGroups.length ? `Nhóm vật tư kỹ thuật theo cấu hình: ${techGroups.join(', ')}.` : 'Chưa cấu hình nhóm vật tư kỹ thuật — báo cáo lấy mọi vật tư.',
      'Tổng chỉ cộng thành tiền; khối lượng các vật tư khác đơn vị không cộng với nhau. Dòng tổng cột "Khối lượng thép (tấn)" là tổng thép của công trình.',
      'Mét dài quy đổi chỉ để xem (khối lượng ÷ đơn trọng, làm tròn 2 chữ số).',
      ...(rows.length ? [] : ['Không có vật tư kỹ thuật còn tồn trong kho công trình của các dự án bạn được xem.']),
    ];
    return {
      maBaoCao: TECHNICAL_STOCK_REPORT_CODE,
      tenBaoCao: this.ten,
      nhom: this.nhom,
      tenNhom: REPORT_GROUP_LABELS[this.nhom],
      cachTinh: this.cachTinh,
      thamSo: params,
      nhanThamSo: [`Đến ngày ${formatVnDate(p.toIso)}`, ...unitFilterLabels(p.filter)].join('; '),
      projectId: p.filter.projectId,
      chayLuc: new Date(),
      nguoiChay: { id: ctx.me.userId, tenDangNhap: ctx.me.username, hoTen: ctx.me.fullName },
      cot,
      daCheCot: !showPrice,
      quyenCotDaMo: showPrice ? [PRICE] : [],
      dong,
      tong: technicalStockTotals(rows, showPrice),
      ghiChu,
    };
  },

  async nguonO(ctx: ReportRunContext, rawParams: Record<string, unknown>, dongKey: string, cot: string): Promise<ReportSourceResult> {
    const p = parseTechnicalStockParams(rawParams);
    const colDef = TECHNICAL_STOCK_COLUMNS.find((c) => c.ma === cot && c.coNguon);
    if (!colDef) throw new BadRequestException(`Cột "${cot}" không tồn tại hoặc không có liên kết nguồn.`);
    const data = await load(ctx, p);
    if (colDef.quyenXem && !data.showPrice) throw new ForbiddenException('Bạn không có quyền xem nguồn của cột giá trị (cần quyền KHO_XEM_GIA).');
    const row = data.rows.find((r) => r.key === dongKey);
    if (!row) throw new BadRequestException('Không tìm thấy dòng báo cáo (dongKey) với tham số này.');
    const warehouseIds = data.warehouses.filter((w) => w.projectId === row.projectId).map((w) => w.id);
    const entries = await ctx.scoped.stockEntry.findMany({
      where: { warehouseId: { in: warehouseIds }, materialId: row.materialId, date: { lte: data.toDate } },
      orderBy: [{ date: 'asc' }, { seq: 'asc' }],
      select: { voucherId: true, quantity: true, value: true },
    });
    const grouped = new Map<string, { quantity: bigint; value: bigint }>();
    for (const e of entries) {
      const g = grouped.get(e.voucherId) ?? { quantity: 0n, value: 0n };
      g.quantity += scaled(e.quantity);
      g.value += e.value;
      grouped.set(e.voucherId, g);
    }
    const vouchers = grouped.size ? await ctx.scoped.stockVoucher.findMany({ where: { id: { in: [...grouped.keys()] } }, select: { id: true, projectId: true, number: true, date: true, kind: true } }) : [];
    const meta = new Map(vouchers.map((v) => [v.id, v]));
    let totalQty = 0n;
    let totalVal = 0n;
    const banGhi: ReportSourceRecord[] = [...grouped.entries()].map(([voucherId, g]) => {
      totalQty += g.quantity;
      totalVal += g.value;
      const v = meta.get(voucherId);
      const canOpen = Boolean(v) && can(ctx.me, 'KHO_XEM', v!.projectId);
      const kind = (v?.kind ?? 'PHIEU_NHAP') as VoucherKind;
      return {
        id: canOpen ? voucherId : null,
        loai: 'PHIEU_KHO',
        loaiChiTiet: kind,
        soHieu: v?.number ?? '',
        ngay: v ? v.date.toISOString().slice(0, 10) : '',
        dienGiai: VOUCHER_KIND_LABELS[kind] ?? kind,
        soLuong: formatQuantity(g.quantity),
        giaTri: data.showPrice ? g.value : null,
        duocMo: canOpen,
        duongDan: canOpen ? `phieu-kho/${voucherId}` : null,
        ghiChu: canOpen ? null : 'Chứng từ thuộc kho/dự án bạn không có quyền xem, chỉ hiện số hiệu để đối chiếu.',
      };
    });
    return {
      maBaoCao: TECHNICAL_STOCK_REPORT_CODE,
      dongKey,
      cot,
      tenCot: colDef.ten,
      tongSoBanGhi: banGhi.length,
      tongSoLuong: formatQuantity(totalQty),
      tongGiaTri: data.showPrice ? totalVal : null,
      banGhi,
    };
  },
};
