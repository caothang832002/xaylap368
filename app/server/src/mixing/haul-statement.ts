// M16-3 (docs/51 mục M16.4, kiểm thử M16 số 8; EQP-04): bảng kê xe thuê theo chuyến xe đã xác nhận — dùng cho hợp đồng thuê máy (M13-6)
// có đơn vị CHUYEN, M3, TAN, TAN_KM: màn hình đối chiếu hợp đồng thuê, bảng kê tháng, và kiểm tra khi duyệt trả hóa đơn thuê xe (M9-4).
// Chuyến tính vào bảng kê: xe của hợp đồng, trạng thái DA_XAC_NHAN, ngày chuyến trong kỳ cắt theo ngày nhận – ngày trả xe (mọi điểm đổ:
// xe thuê theo hợp đồng của dự án chở cho dự án đó — phiên tự động quyết, ghi rõ).
import type { PrismaService } from '../prisma/prisma.service.js';
import { haulStatement, HAUL_UNIT_LABELS, type HaulRentalUnit } from './haul-calc.js';

const DAY_MS = 86_400_000;
const scaledOf = (d: { toFixed(n: number): string } | null | undefined): bigint | null => (d ? BigInt(d.toFixed(4).replace('.', '')) : null);
const vn = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

export interface HaulRentalRow {
  machineId: string;
  unit: HaulRentalUnit;
  unitPrice: bigint | null;
  receivedDate: Date;
  actualReturnDate: Date | null;
}

/** Giá trị bảng kê trong kỳ [from, to], cùng dạng với giá trị theo chấm công của M13-6 (rentalValue). */
export async function haulRentalValue(db: Pick<PrismaService, 'haulTrip'>, rental: HaulRentalRow, from: Date, to: Date) {
  const start = new Date(Math.max(from.getTime(), rental.receivedDate.getTime()));
  const end = new Date(Math.min(to.getTime(), rental.actualReturnDate ? rental.actualReturnDate.getTime() : to.getTime()));
  if (start.getTime() > end.getTime()) {
    return { tuNgay: null, denNgay: null, soLuongThucTe: 0n, soLuongTinhTien: 0n, giaTri: rental.unitPrice === null ? null : 0n, dienGiai: ['Kỳ đối chiếu nằm ngoài thời gian thuê.'], soChuyen: 0 };
  }
  const trips = await db.haulTrip.findMany({
    where: { vehicleMachineId: rental.machineId, status: 'DA_XAC_NHAN', tripDate: { gte: start, lte: end } },
    select: { quantity: true, unit: true, distanceKm: true },
  });
  const s = haulStatement(rental.unit, rental.unitPrice, trips.map((t) => ({ quantity: scaledOf(t.quantity)!, unit: t.unit, distanceKm: scaledOf(t.distanceKm) })));
  return {
    tuNgay: start,
    denNgay: end,
    soLuongThucTe: s.soLuong,
    soLuongTinhTien: s.soLuong,
    giaTri: s.giaTri,
    dienGiai: [`Bảng kê theo ${s.soChuyen} chuyến xe đã xác nhận từ ${vn(start)} đến ${vn(end)}, tính theo ${HAUL_UNIT_LABELS[rental.unit]}.`, ...s.dienGiai],
    soChuyen: s.soChuyen,
  };
}

/** Tháng "YYYY-MM" → [ngày đầu, ngày cuối] (UTC, kiểu cột DATE). */
export function monthRange(month: string): { from: Date; to: Date } {
  const [y, m] = month.split('-').map(Number);
  const from = new Date(Date.UTC(y!, m! - 1, 1));
  const to = new Date(Date.UTC(y!, m!, 1) - DAY_MS);
  return { from, to };
}
