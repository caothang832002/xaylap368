// M22-4 (docs/55 mục 3.2, 4.3, 4.8): công cụ đọc số liệu lấy ĐÚNG số của màn hình Tổng quan lãnh đạo (TQ-1, M12-7d, M21-11b).
// Không có công thức mới: gọi chính hàm của phân hệ gốc với quyền của người hỏi — số người hỏi không được xem đã là `null` ở đó
// (công nợ cần DONG_TIEN_XEM, chi phí cần CHI_PHI_XEM, kho cần KHO_XEM, sản lượng cần SAN_LUONG_XEM, lãi gộp theo quyền hiệu quả).
// Trợ lý không cộng, không suy ra số bị che từ số khác.
import type { Permission } from '../../access/permissions.js';
import { OverviewController } from '../../overview/overview.controller.js';
import { buildOverviewOutput } from '../../overview/overview-output.js';
import type { ToolColumn, ToolContext, ToolDefinition, ToolParams, ToolResult, ToolCell } from '../types.js';
import { asOfIso, inScope, memo, money, num } from './common.js';

type OverviewData = Awaited<ReturnType<OverviewController['overview']>>;
/** Hàng của TQ-1 có thêm % tiến độ, % chi phí của M12-7d (bộ điều khiển trải vào hàng lúc chạy, kiểu khai báo chưa ghi). */
type OverviewProjectRow = OverviewData['duAn'][number] & {
  tienDoThucTePhanVan?: number | null;
  tienDoKeHoachPhanVan?: number | null;
  tienDoChenhLechPhanVan?: number | null;
  tienDoSoViecCham?: number | null;
  chiPhiThucHienPhanVan?: number | null;
  chiPhiMuc?: 'VANG' | 'DO' | null;
};

function overviewOf(ctx: ToolContext, p: ToolParams): Promise<OverviewData> {
  const day = asOfIso(p);
  return memo(ctx, `tong-quan:${day}`, () => new OverviewController(ctx.prisma).overview(ctx.me, day));
}

function outputOf(ctx: ToolContext, p: ToolParams) {
  const day = asOfIso(p);
  return memo(ctx, `san-luong:${day}`, () => buildOverviewOutput(ctx.prisma, ctx.me, { ngay: day }));
}

const PROJECT_COLUMNS: ToolColumn[] = [
  { khoa: 'ma', nhan: 'Mã dự án', kieu: 'CHU' },
  { khoa: 'ten', nhan: 'Dự án', kieu: 'CHU' },
];

function overviewTool(def: {
  ma: string;
  moTa: string;
  phanHe: string;
  tieuDe: string;
  coTien: boolean;
  quyen?: readonly Permission[];
  cot: ToolColumn[];
  tab: string | null;
  pick: (row: OverviewProjectRow) => Record<string, ToolCell>;
  /** Bỏ dòng không có gì đáng nói (ví dụ không có bảo lãnh nào sắp hết hạn) khi hỏi chung toàn công ty. */
  keep?: (row: Record<string, ToolCell>) => boolean;
  ghiChu?: string[];
}): ToolDefinition {
  return {
    ma: def.ma,
    moTa: def.moTa,
    phanHe: def.phanHe,
    quyen: def.quyen ?? [],
    coTien: def.coTien,
    async chay(ctx, p): Promise<ToolResult> {
      const data = await overviewOf(ctx, p);
      const rows = (data.duAn as OverviewProjectRow[]).filter((r) => inScope(ctx, p, r.duAnId));
      const dong = rows.map((r) => ({ ma: r.ma, ten: r.ten, ...def.pick(r) })).filter((r) => p.duAnId || !def.keep || def.keep(r));
      const shown = new Set(dong.map((d) => d.ma));
      return {
        congCu: def.ma,
        tieuDe: def.tieuDe,
        cot: [...PROJECT_COLUMNS, ...def.cot],
        dong,
        nguon: rows.filter((r) => shown.has(r.ma)).map((r) => ({ loai: 'DU_AN', ma: r.duAnId, nhan: `${def.tieuDe} — ${r.ten}`, duongDan: def.tab ? `#/du-an/${r.duAnId}/${def.tab}` : `#/du-an/${r.duAnId}` })),
        ghiChu: [...(def.ghiChu ?? []), ...data.ghiChu.slice(0, 2)],
        tongHop: { soDuAn: dong.length },
      };
    },
  };
}

const anyPositive = (keys: string[]) => (row: Record<string, ToolCell>) => keys.some((k) => row[k] !== null && row[k] !== '0' && row[k] !== 0);

export const OVERVIEW_TOOLS: ToolDefinition[] = [
  overviewTool({
    ma: 'TIEN_DO_DU_AN',
    moTa: 'Tiến độ dự án (M12): % thực tế, % kế hoạch, chênh lệch và số công việc chậm của bản tiến độ đang dùng.',
    phanHe: 'M12 — Tiến độ',
    tieuDe: 'Tiến độ dự án',
    coTien: false,
    tab: 'tien-do',
    cot: [
      { khoa: 'tienDoThucTe', nhan: 'Thực tế', kieu: 'PHAN_VAN' },
      { khoa: 'tienDoKeHoach', nhan: 'Kế hoạch', kieu: 'PHAN_VAN' },
      { khoa: 'chenhLech', nhan: 'Chênh lệch', kieu: 'PHAN_VAN' },
      { khoa: 'soViecCham', nhan: 'Số việc chậm', kieu: 'SO' },
    ],
    pick: (r) => ({ tienDoThucTe: num(r.tienDoThucTePhanVan), tienDoKeHoach: num(r.tienDoKeHoachPhanVan), chenhLech: num(r.tienDoChenhLechPhanVan), soViecCham: num(r.tienDoSoViecCham) }),
    keep: (row) => row.tienDoThucTe !== null,
  }),
  overviewTool({
    ma: 'CONG_NO_PHAI_THU',
    moTa: 'Đã thu, còn phải thu và phải thu quá hạn của chủ đầu tư (M5, phần việc của 368).',
    phanHe: 'M5 — Dòng tiền, công nợ',
    tieuDe: 'Công nợ phải thu',
    coTien: true,
    tab: 'dong-tien',
    cot: [
      { khoa: 'daThu', nhan: 'Đã thu', kieu: 'TIEN' },
      { khoa: 'conPhaiThu', nhan: 'Còn phải thu', kieu: 'TIEN' },
      { khoa: 'quaHan', nhan: 'Phải thu quá hạn', kieu: 'TIEN' },
    ],
    pick: (r) => ({ daThu: money(r.daThu368), conPhaiThu: money(r.conPhaiThu368), quaHan: money(r.phaiThuQuaHan368) }),
  }),
  overviewTool({
    ma: 'NGHIEM_THU_THANH_TOAN',
    moTa: 'Giá trị hợp đồng, đã nghiệm thu, đã xuất hóa đơn, đã thu (M3, M4, M5; phần việc của 368).',
    phanHe: 'M3, M4 — Nghiệm thu, thanh toán',
    tieuDe: 'Nghiệm thu và thanh toán',
    coTien: true,
    tab: null,
    cot: [
      { khoa: 'giaTriHopDong', nhan: 'Giá trị hợp đồng', kieu: 'TIEN' },
      { khoa: 'daNghiemThu', nhan: 'Đã nghiệm thu', kieu: 'TIEN' },
      { khoa: 'daXuatHoaDon', nhan: 'Đã xuất hóa đơn', kieu: 'TIEN' },
      { khoa: 'daThu', nhan: 'Đã thu', kieu: 'TIEN' },
    ],
    pick: (r) => ({ giaTriHopDong: money(r.giaTriHopDong368), daNghiemThu: money(r.daNghiemThu368), daXuatHoaDon: money(r.daXuatHoaDon368), daThu: money(r.daThu368) }),
  }),
  overviewTool({
    ma: 'CHI_PHI_DU_AN',
    moTa: 'Mức thực hiện chi phí so dự toán đã duyệt (M12-6) và mức cảnh báo vượt.',
    phanHe: 'M12 — Chi phí',
    tieuDe: 'Chi phí so dự toán',
    coTien: false,
    quyen: ['CHI_PHI_XEM'],
    tab: 'chi-phi',
    cot: [
      { khoa: 'thucHien', nhan: 'Thực hiện / dự toán', kieu: 'PHAN_VAN' },
      { khoa: 'muc', nhan: 'Mức', kieu: 'CHU' },
    ],
    pick: (r) => ({ thucHien: num(r.chiPhiThucHienPhanVan), muc: r.chiPhiMuc === 'DO' ? 'Đỏ (vượt)' : r.chiPhiMuc === 'VANG' ? 'Vàng (sắp vượt)' : r.chiPhiThucHienPhanVan == null ? null : 'Trong dự toán' }),
    keep: (row) => row.thucHien !== null,
  }),
  overviewTool({
    ma: 'VAT_TU_VUOT_DINH_MUC',
    moTa: 'Số vật tư xuất vượt định mức: mức cảnh báo và mức cần duyệt (M9-2).',
    phanHe: 'M9 — Vật tư kho',
    tieuDe: 'Vật tư vượt định mức',
    coTien: false,
    tab: 'kho',
    cot: [
      { khoa: 'canhBao', nhan: 'Vượt mức cảnh báo', kieu: 'SO' },
      { khoa: 'canDuyet', nhan: 'Vượt mức cần duyệt', kieu: 'SO' },
    ],
    pick: (r) => ({ canhBao: num(r.vuotDinhMucCanhBao), canDuyet: num(r.vuotDinhMucCanDuyet) }),
    keep: anyPositive(['canhBao', 'canDuyet']),
  }),
  overviewTool({
    ma: 'THAY_DOI_CHO_CHAP_THUAN',
    moTa: 'Phát sinh và gia hạn đã trình chưa có quyết định của chủ đầu tư (M11): số lượng, giá trị đề nghị, số ngày gia hạn đề nghị.',
    phanHe: 'M11 — Thay đổi hợp đồng',
    tieuDe: 'Thay đổi chờ chấp thuận',
    coTien: true,
    tab: 'thay-doi',
    cot: [
      { khoa: 'soPhatSinh', nhan: 'Số phát sinh chờ', kieu: 'SO' },
      { khoa: 'giaTriPhatSinh', nhan: 'Giá trị đề nghị', kieu: 'TIEN' },
      { khoa: 'soGiaHan', nhan: 'Số gia hạn chờ', kieu: 'SO' },
      { khoa: 'soNgayGiaHan', nhan: 'Số ngày gia hạn đề nghị', kieu: 'SO' },
    ],
    pick: (r) => ({ soPhatSinh: num(r.soPhatSinhChoChapThuan), giaTriPhatSinh: money(r.phatSinhChoChapThuan), soGiaHan: num(r.giaHanChoChapThuan), soNgayGiaHan: num(r.soNgayGiaHanChoChapThuan) }),
    keep: anyPositive(['soPhatSinh', 'soGiaHan']),
    ghiChu: ['Giá trị đề nghị là số ĐỀ NGHỊ, chưa được chấp thuận thì chưa đưa vào thanh toán.'],
  }),
];

function outputTool(def: { ma: string; moTa: string; tieuDe: string; tab: string; cot: ToolColumn[]; pick: (r: Awaited<ReturnType<typeof buildOverviewOutput>>['duAn'][number]) => Record<string, ToolCell> }): ToolDefinition {
  return {
    ma: def.ma,
    moTa: def.moTa,
    phanHe: 'M21 — Sản lượng, hiệu quả',
    quyen: [],
    coTien: true,
    async chay(ctx, p) {
      const data = await outputOf(ctx, p);
      const rows = data.duAn.filter((r) => inScope(ctx, p, r.duAnId));
      return {
        congCu: def.ma,
        tieuDe: def.tieuDe,
        cot: [...PROJECT_COLUMNS, ...def.cot],
        dong: rows.map((r) => ({ ma: r.ma, ten: r.ten, ...def.pick(r) })),
        nguon: rows.map((r) => ({ loai: 'DU_AN', ma: r.duAnId, nhan: `${def.tieuDe} — ${r.ten}`, duongDan: `#/du-an/${r.duAnId}/${def.tab}` })),
        ghiChu: [],
        tongHop: { soDuAn: rows.length },
      };
    },
  };
}

export const OUTPUT_TOOLS: ToolDefinition[] = [
  outputTool({
    ma: 'SAN_LUONG_THANG',
    moTa: 'Sản lượng tháng (theo thước đo cấu hình, phần 368) so kế hoạch tháng đã duyệt (M21).',
    tieuDe: 'Sản lượng tháng',
    tab: 'san-luong',
    cot: [
      { khoa: 'sanLuong', nhan: 'Sản lượng tháng', kieu: 'TIEN' },
      { khoa: 'keHoach', nhan: 'Kế hoạch tháng', kieu: 'TIEN' },
      { khoa: 'hoanThanh', nhan: 'Hoàn thành kế hoạch', kieu: 'PHAN_VAN' },
    ],
    pick: (r) => ({ sanLuong: money(r.sanLuongThang), keHoach: money(r.keHoachThang), hoanThanh: r.sanLuongThang === null ? null : num(r.hoanThanhThangPhanVan) }),
  }),
  outputTool({
    ma: 'LAI_GOP_DU_AN',
    moTa: 'Lãi gộp lũy kế từ đầu dự án và tỷ suất lãi gộp (M21).',
    tieuDe: 'Lãi gộp dự án',
    tab: 'hieu-qua',
    cot: [
      { khoa: 'laiGop', nhan: 'Lãi gộp lũy kế', kieu: 'TIEN' },
      { khoa: 'tySuat', nhan: 'Tỷ suất lãi gộp', kieu: 'PHAN_VAN' },
    ],
    pick: (r) => ({ laiGop: money(r.laiGopLuyKe), tySuat: r.laiGopLuyKe === null ? null : num(r.tySuatLaiGopLuyKePhanVan) }),
  }),
];
