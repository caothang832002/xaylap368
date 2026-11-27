// docs/40 mục 5 (bắt buộc): che trường ở máy chủ, áp cho mọi đường ra (API, xuất Excel, báo cáo).
// Mọi dữ liệu trả ra đều đi qua toOutput() (ResponseInterceptor cho API, và các hàm xuất tệp),
// nên không dựa vào giao diện ẩn đi.
//
// Nguyên tắc "đóng khi không chắc": đối tượng có trường đơn giá mà thiếu cờ isSubcontract hoặc projectId
// thì coi như đơn giá giao thầu và che, trừ khi người dùng được xem đơn giá giao thầu ở mọi dự án.

import { Prisma } from '../generated/prisma/client.js';
import { ownContractIdsWith } from './external-access.js';
import { inProjectSet, projectsWith, type ProjectSet, type UserContext } from './user-context.js';

/** Đối tượng có trường `marker` là dòng có đơn giá; các trường `fields` bị che với dòng giao thầu. */
// M4: dòng kỳ thanh toán có thêm các số tiền suy ra từ đơn giá (giá trị dòng, lũy kế) — che cùng với đơn giá.
// M11-1: dòng phát sinh có thêm đơn giá, thành tiền ĐƯỢC CHẤP THUẬN — che cùng.
const PRICE_RULES = [{ marker: 'unitPrice', fields: ['unitPrice', 'amount', 'lineValue', 'previousAmount', 'cumulativeAmount', 'approvedUnitPrice', 'approvedAmount'] }] as const;

export const HIDDEN_FLAG = 'daCheDonGia';

export interface OutputContext {
  /** Dự án người dùng được xem đơn giá giao thầu. */
  subcontractPriceProjects: ProjectSet;
  /**
   * M8-6 (docs/46 mục M8): hợp đồng giao thầu của CHÍNH tài khoản thầu phụ, ở dự án đã bật cờ "thầu phụ thấy đơn giá của hợp
   * đồng mình". Che theo TỪNG HỢP ĐỒNG: dòng phải mang đúng contractId của hợp đồng đó mới được mở; dòng không có contractId
   * hoặc của hợp đồng khác trong cùng dự án vẫn bị che.
   */
  ownPriceContracts?: ReadonlySet<string>;
}

export function outputContextFor(ctx: UserContext | undefined): OutputContext {
  return {
    subcontractPriceProjects: ctx ? projectsWith(ctx, 'XEM_DON_GIA_GIAO_THAU') : new Set<string>(),
    ownPriceContracts: new Set(ctx?.external ? ownContractIdsWith(ctx, 'thauPhuXemDonGia') : []),
  };
}

function shouldHidePrice(row: Record<string, unknown>, out: OutputContext): boolean {
  const isSubcontract = row.isSubcontract;
  if (isSubcontract === false) return false;
  if (typeof row.contractId === 'string' && out.ownPriceContracts?.has(row.contractId)) return false;
  const projectId = typeof row.projectId === 'string' ? row.projectId : null;
  return !inProjectSet(out.subcontractPriceProjects, projectId);
}

function convertScalar(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (Prisma.Decimal.isDecimal(value)) return (value as Prisma.Decimal).toString();
  return value;
}

/**
 * Chuyển dữ liệu sang dạng trả ra ngoài: bigint và Decimal thành chuỗi (giữ chính xác, không qua số thực),
 * và che đơn giá giao thầu theo quyền.
 */
export function toOutput(value: unknown, out: OutputContext): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return convertScalar(value);
  if (value instanceof Date) return value;
  if (Prisma.Decimal.isDecimal(value)) return convertScalar(value);
  if (Buffer.isBuffer(value)) return value;
  if (Array.isArray(value)) return value.map((item) => toOutput(item, out));

  const row = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(row)) result[key] = toOutput(child, out);

  for (const rule of PRICE_RULES) {
    if (rule.marker in row && shouldHidePrice(row, out)) {
      for (const field of rule.fields) if (field in result) result[field] = null;
      result[HIDDEN_FLAG] = true;
    }
  }
  return result;
}

/**
 * Người dùng có được xem số tiền tổng hợp từ đơn giá của hợp đồng này không (tổng thành tiền BOQ, số liệu
 * trong lịch sử nhập BOQ…). Hợp đồng giao thầu: chỉ khi có quyền xem đơn giá giao thầu ở dự án đó.
 * Dùng cho các số tổng không gắn với từng dòng, mà toOutput() không tự nhận ra.
 */
export function canSeeContractPriceTotals(out: OutputContext, contract: { direction: string; projectId: string; id?: string }): boolean {
  if (contract.id && out.ownPriceContracts?.has(contract.id)) return true;
  return contract.direction !== 'GIAO_THAU' || inProjectSet(out.subcontractPriceProjects, contract.projectId);
}
