// M21-11b (docs/54 mục 6.4, 10 — điểm sửa docs/46 TQ-1; kiểm thử M21 số 15): phần sản lượng và hiệu quả của tổng quan lãnh đạo.
// - Mỗi dự án: sản lượng tháng này, kế hoạch tháng và % hoàn thành — lấy đúng dòng tháng của báo cáo kế hoạch – thực hiện M21-3
//   (`buildOutputReport`, thước đo % theo cấu hình `sanLuong`); lãi gộp lũy kế từ đầu dự án — lấy đúng ô lũy kế của báo cáo Hiệu quả
//   M21-4 (`buildProfitReport`, tháng đã chốt đọc bản chốt). Không công thức mới.
// - Che: số sản lượng cần SAN_LUONG_XEM (không có thì null, % vẫn hiện như màn hình Sản lượng); lãi gộp cần HIEU_QUA_XEM (và quyền đơn
//   giá giao thầu khi dự án có chi phí thầu phụ, như màn hình Hiệu quả). Null không phải 0.
// - Khối "Sản lượng công ty năm" (mục tiêu, kế hoạch, thực hiện) chỉ cho vai trò toàn công ty có SAN_LUONG_XEM (báo cáo công ty — mục
//   4.10); người khác nhận null. Kế hoạch, thực hiện = tổng các dự án (phần 368); mục tiêu = mục tiêu năm đã duyệt, chưa có thì tổng mục
//   tiêu các tháng đã duyệt, chưa có gì thì null.
// - API riêng (không gộp vào /tong-quan) để màn hình tổng quan không chậm thêm khi không cần phần này.
import { can, type UserContext } from '../access/user-context.js';
import { parseInput, zDate } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import type { Money } from '../money/money.js';
import { buildOutputReport } from '../output/output-actual.controller.js';
import { completionBp } from '../output/output-actual-calc.js';
import { buildProfitReport, profitVisibility } from '../output/profit.controller.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { phaseCodeWhere } from '../projects/setup-queries.js';
import { mapLimited } from './overview-concurrency.js';

export interface OverviewOutputRow {
  duAnId: string;
  ma: string;
  ten: string;
  /** Sản lượng tháng này theo thước đo cấu hình, phần 368; null = không được xem. */
  sanLuongThang: Money | null;
  keHoachThang: Money | null;
  /** % hoàn thành kế hoạch tháng (phần vạn); null khi chưa có kế hoạch tháng. */
  hoanThanhThangPhanVan: number | null;
  /** Lãi gộp lũy kế từ đầu dự án; null = không được xem. */
  laiGopLuyKe: Money | null;
  tySuatLaiGopLuyKePhanVan: number | null;
}

export async function buildOverviewOutput(prisma: PrismaService, me: UserContext, q: { ngay?: string; giaiDoan?: string }) {
  const at = q.ngay ? parseInput(zDate, q.ngay) : today();
  const atIso = at.toISOString().slice(0, 10);
  const year = Number(atIso.slice(0, 4));
  const month = Number(atIso.slice(5, 7));
  const scoped = prisma.forUser(me);
  const projects = await scoped.project.findMany({ where: await phaseCodeWhere(prisma, q.giaiDoan), select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } });
  let measureLabel = '';
  const full = await mapLimited(projects, 4, async (p) => {
    const report = await buildOutputReport(prisma, scoped, p.id, { year });
    measureLabel = report.nhanThuocDo;
    const pick = (r: { nhatKy: Money; nghiemThu: Money; thanhToan: Money }) => (report.thuocDoTinhPhanTram === 'NHAT_KY' ? r.nhatKy : report.thuocDoTinhPhanTram === 'NGHIEM_THU' ? r.nghiemThu : r.thanhToan);
    const row = report.thang.find((t) => t.thang === month)!;
    const output = can(me, 'SAN_LUONG_XEM', p.id);
    let profit: { laiGop: Money | null; tySuat: number | null } = { laiGop: null, tySuat: null };
    const vis = await profitVisibility(scoped, me, p.id);
    if (vis.cost) {
      const pr = await buildProfitReport(prisma, scoped, p.id, year, null, vis, { onlyTotals: true });
      profit = { laiGop: pr.luyKeTuDauDuAn.laiGop, tySuat: pr.luyKeTuDauDuAn.tySuatLaiGopPhanVan };
    }
    const view: OverviewOutputRow = {
      duAnId: p.id, ma: p.code, ten: p.name,
      sanLuongThang: output ? pick(row) : null,
      keHoachThang: output ? row.keHoach : null,
      hoanThanhThangPhanVan: row.tyLeHoanThanhPhanVan,
      laiGopLuyKe: profit.laiGop,
      tySuatLaiGopLuyKePhanVan: profit.tySuat,
    };
    return { view, yearPlan: report.tongNam.keHoach, yearActual: pick(report.luyKeTuDauNam), output };
  });

  let company: { mucTieu: Money | null; keHoach: Money; thucHien: Money; hoanThanhPhanVan: number | null; soDuAn: number } | null = null;
  if (can(me, 'SAN_LUONG_XEM', null)) {
    const counted = full.filter((r) => r.output);
    const keHoach = counted.reduce((s, r) => s + r.yearPlan, 0n);
    const thucHien = counted.reduce((s, r) => s + r.yearActual, 0n);
    const targets = await prisma.companyOutputTarget.findMany({ where: { year, status: 'DA_DUYET' } });
    const yearTarget = targets.find((t) => t.month === null);
    const monthTargets = targets.filter((t) => t.month !== null);
    const mucTieu = yearTarget ? yearTarget.amount : monthTargets.length ? monthTargets.reduce((s, t) => s + t.amount, 0n) : null;
    company = { mucTieu, keHoach, thucHien, hoanThanhPhanVan: completionBp(thucHien, keHoach), soDuAn: counted.length };
  }

  return {
    ngay: atIso,
    nam: year,
    thang: month,
    nhanThuocDo: measureLabel,
    duAn: full.map((r) => r.view),
    congTyNam: company,
    ghiChu: [
      `Sản lượng tháng ${measureLabel || 'theo thước đo cấu hình'}, phần của 368, so với kế hoạch đã duyệt hiệu lực của tháng (như màn hình Sản lượng).`,
      'Lãi gộp lũy kế từ đầu dự án là số quản trị, không phải số kế toán (như màn hình Hiệu quả); ô trống là số bạn không được xem.',
      'Sản lượng công ty năm: thực hiện lũy kế từ đầu năm đến nay, kế hoạch cả năm, mục tiêu do ban giám đốc duyệt; chỉ hiện với vai trò toàn công ty.',
    ],
  };
}
