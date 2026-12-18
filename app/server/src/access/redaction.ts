// docs/40 mục 5 (bắt buộc): che trường ở máy chủ, áp cho mọi đường ra (API, xuất Excel, báo cáo).
// Mọi dữ liệu trả ra đều đi qua toOutput() (ResponseInterceptor cho API, và các hàm xuất tệp),
// nên không dựa vào giao diện ẩn đi.
//
// Nguyên tắc "đóng khi không chắc": đối tượng có trường đơn giá mà thiếu cờ isSubcontract hoặc projectId
// thì coi như đơn giá giao thầu và che, trừ khi người dùng được xem đơn giá giao thầu ở mọi dự án.

import { Prisma } from '../generated/prisma/client.js';
import { ownContractIdsWith } from './external-access.js';
import type { Permission } from './permissions.js';
import { inProjectSet, projectsWith, type ProjectSet, type UserContext } from './user-context.js';

/**
 * GD-25a (góp ý GY-0006): quyền cho thấy đơn giá, thành tiền của hợp đồng NHẬN THẦU. Không thêm quyền mới, không đổi quyền của vai
 * nào — chỉ gom các quyền đã có mà bản thân nó đã lộ đơn giá nhận thầu:
 * - SAN_LUONG_XEM: giá trị sản lượng = khối lượng × đơn giá nhận thầu (docs/54 mục 5: chỉ huy trưởng, giám đốc dự án, phòng kế hoạch,
 *   phòng hợp đồng, kế toán, kế toán trưởng, ban giám đốc);
 * - XEM_DON_GIA_GIAO_THAU: rộng hơn (thấy cả đơn giá giao thầu), cấp riêng được theo dự án;
 * - HOP_DONG_SUA: người lập, sửa BOQ.
 * Thủ kho, kỹ thuật hiện trường, đội trưởng, phòng vật tư, phòng thiết bị, an toàn, chất lượng, văn thư, pháp chế không có các quyền
 * này nên nhận null (docs/45 mục 4: thủ kho không nhận được số tiền nào).
 */
export const CONTRACT_PRICE_PERMISSIONS: readonly Permission[] = ['SAN_LUONG_XEM', 'XEM_DON_GIA_GIAO_THAU', 'HOP_DONG_SUA'];

function unionProjects(sets: ProjectSet[]): ProjectSet {
  if (sets.includes('ALL')) return 'ALL';
  return new Set(sets.flatMap((s) => [...(s as ReadonlySet<string>)]));
}

/** Đối tượng có trường `marker` là dòng có đơn giá; các trường `fields` bị che với dòng giao thầu. */
// M4: dòng kỳ thanh toán có thêm các số tiền suy ra từ đơn giá (giá trị dòng, lũy kế) — che cùng với đơn giá.
// M11-1: dòng phát sinh có thêm đơn giá, thành tiền ĐƯỢC CHẤP THUẬN — che cùng.
const PRICE_RULES = [{ marker: 'unitPrice', fields: ['unitPrice', 'amount', 'lineValue', 'previousAmount', 'cumulativeAmount', 'approvedUnitPrice', 'approvedAmount'] }] as const;

export const HIDDEN_FLAG = 'daCheDonGia';

export interface OutputContext {
  /** Dự án người dùng được xem đơn giá giao thầu. */
  subcontractPriceProjects: ProjectSet;
  /**
   * GD-25a: dự án người dùng được xem đơn giá, thành tiền hợp đồng NHẬN THẦU (CONTRACT_PRICE_PERMISSIONS). Tài khoản ngoài giữ nguyên
   * cách cũ ('ALL'): phần họ thấy đã do cờ theo dự án và lớp lọc tài khoản ngoài quyết (docs/46 mục M8 — câu hỏi còn mở cho 368).
   */
  contractPriceProjects: ProjectSet;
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
    contractPriceProjects: !ctx ? new Set<string>() : ctx.external ? 'ALL' : unionProjects(CONTRACT_PRICE_PERMISSIONS.map((p) => projectsWith(ctx, p))),
    ownPriceContracts: new Set(ctx?.external ? ownContractIdsWith(ctx, 'thauPhuXemDonGia') : []),
  };
}

function shouldHidePrice(row: Record<string, unknown>, out: OutputContext): boolean {
  const isSubcontract = row.isSubcontract;
  const projectId = typeof row.projectId === 'string' ? row.projectId : null;
  // GD-25a: dòng nhận thầu che theo quyền xem đơn giá nhận thầu ở dự án của dòng (thiếu projectId thì che).
  if (isSubcontract === false) return !inProjectSet(out.contractPriceProjects, projectId);
  if (typeof row.contractId === 'string' && out.ownPriceContracts?.has(row.contractId)) return false;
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
 * trong lịch sử nhập BOQ…). Hợp đồng giao thầu: chỉ khi có quyền xem đơn giá giao thầu ở dự án đó; hợp đồng nhận thầu (GD-25a):
 * khi có một trong CONTRACT_PRICE_PERMISSIONS ở dự án đó.
 * Dùng cho các số tổng không gắn với từng dòng, mà toOutput() không tự nhận ra.
 */
export function canSeeContractPriceTotals(out: OutputContext, contract: { direction: string; projectId: string; id?: string }): boolean {
  if (contract.id && out.ownPriceContracts?.has(contract.id)) return true;
  // GD-25a: hợp đồng nhận thầu — số tổng suy ra từ đơn giá nhận thầu, che cùng quy tắc với đơn giá từng dòng.
  if (contract.direction !== 'GIAO_THAU') return inProjectSet(out.contractPriceProjects, contract.projectId);
  return inProjectSet(out.subcontractPriceProjects, contract.projectId);
}
