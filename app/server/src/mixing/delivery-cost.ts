// M16-2 (docs/51 mục M16.4): tiền của một vé giao đã nhận — dùng chung cho sổ chi phí dự án (nguồn TRAM_TRON, cost-posting.ts) và
// khoản cấp hộ khấu trừ ở kỳ thầu phụ (payments/supplied-deductions.ts), để hai nơi luôn ra cùng một số.
// Tiền = khối lượng nhận × đơn giá chuyển nội bộ hiệu lực tại NGÀY NHẬN (giờ Việt Nam), làm tròn một lần mỗi vé, nửa lên đến đồng.
// Chưa có đơn giá hiệu lực: amount = null (không ghi gì; màn hình báo "thiếu đơn giá" để kế toán trưởng đặt rồi đồng bộ lại).
import type { PrismaService } from '../prisma/prisma.service.js';
import { ticketAmount } from './delivery-calc.js';
import { transferPriceAt } from './mixing-calc.js';

const qtyOf = (d: { toFixed(n: number): string }) => BigInt(d.toFixed(4).replace('.', ''));

export interface TicketCostSource {
  plantId: string;
  designCode: string;
  status: string;
  receivedQuantity: { toFixed(n: number): string } | null;
  receivedDay: Date | null;
  subcontractId: string | null;
}

export interface TicketCost {
  day: Date;
  quantity: bigint;
  unitPrice: bigint | null;
  amount: bigint | null;
  subcontract: boolean;
}

/** Vé chưa nhận, đã hủy: null. Đọc bằng client hệ thống hoặc client đã lọc phạm vi (bảng đơn giá không thuộc dự án). */
export async function deliveryTicketCost(db: PrismaService, ticket: TicketCostSource): Promise<TicketCost | null> {
  if ((ticket.status !== 'DA_NHAN' && ticket.status !== 'NHAN_THIEU') || !ticket.receivedDay || ticket.receivedQuantity === null) return null;
  const quantity = qtyOf(ticket.receivedQuantity);
  const prices = await db.mixTransferPrice.findMany({ where: { plantId: ticket.plantId, designCode: ticket.designCode } });
  const unitPrice = transferPriceAt(prices, ticket.receivedDay)?.unitPrice ?? null;
  return { day: ticket.receivedDay, quantity, unitPrice, amount: unitPrice === null ? null : ticketAmount(quantity, unitPrice), subcontract: ticket.subcontractId !== null };
}
