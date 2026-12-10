// SX-3 (docs/73): phần tính của biên bản bàn giao dở dang — không cần cơ sở dữ liệu.
// - Khối lượng là bigint × 10.000 (4 chữ số lẻ, money.ts), không dùng số thực.
// - Còn lại = khối lượng giao − đã làm (khi biết khối lượng giao). Đã làm vượt khối lượng giao thì CẢNH BÁO, không chặn
//   (có thể đã có phụ lục, phát sinh chưa vào hợp đồng) — người xác nhận phải thấy cảnh báo trước khi xác nhận.
// - Cấu hình `banGiaoDoDang` (AppSetting): tiêu đề mẫu, số ảnh tối thiểu khi trình, câu cuối biên bản. Mẫu biên bản CHUA-DOI-CHIEU
//   cho đến khi có mẫu của 368 (CLAUDE.md: biểu mẫu riêng của 368 là cấu hình, không viết cứng).
import { z } from 'zod';

export const WIP_HANDOVER_SETTING_KEY = 'banGiaoDoDang';

export const WipHandoverConfigInput = z
  .object({
    tieuDe: z.string().trim().min(1, 'Phải có tiêu đề biên bản.').max(200),
    soAnhToiThieuKhiTrinh: z.number().int().min(0).max(50),
    cauCuoi: z.string().trim().max(2000),
  })
  .strict();
export type WipHandoverConfig = z.infer<typeof WipHandoverConfigInput>;

export const DEFAULT_WIP_HANDOVER_CONFIG: WipHandoverConfig = {
  tieuDe: 'Biên bản bàn giao khối lượng dở dang',
  soAnhToiThieuKhiTrinh: 1,
  cauCuoi: 'Hai bên đã cùng kiểm tra hiện trường, thống nhất khối lượng và vật tư, thiết bị nêu trên.',
};

/** Trạng thái căn cứ của mẫu biên bản: chưa đối chiếu với mẫu của 368. */
export const WIP_HANDOVER_FORM_STATUS = 'CHUA-DOI-CHIEU';

export function wipHandoverConfigOf(value: unknown): WipHandoverConfig {
  const parsed = WipHandoverConfigInput.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_WIP_HANDOVER_CONFIG;
}

export const handoverNumberOf = (seq: number) => `BGDD-${String(seq).padStart(4, '0')}`;

export interface LineCalcInput {
  assigned: bigint | null;
  done: bigint;
}

export interface LineCalc {
  remaining: bigint | null;
  over: boolean;
}

/** Còn lại = giao − đã làm; không biết khối lượng giao thì không tính được (null). */
export function lineRemaining(input: LineCalcInput): LineCalc {
  if (input.assigned === null) return { remaining: null, over: false };
  const remaining = input.assigned - input.done;
  return { remaining, over: remaining < 0n };
}

export type PartyKind = 'TO_DOI' | 'HOP_DONG_GIAO_THAU';
export interface PartyRef {
  kind: PartyKind;
  crewId: string | null;
  contractId: string | null;
}

export const partyKey = (p: PartyRef) => `${p.kind}:${p.kind === 'TO_DOI' ? p.crewId : p.contractId}`;

/** Bên giao và bên nhận phải khác nhau. */
export function samePartyError(from: PartyRef, to: PartyRef): string | null {
  return partyKey(from) === partyKey(to) ? 'Bên giao và bên nhận phải khác nhau.' : null;
}

/**
 * Xác nhận hai bên: mỗi bên một người ghi nhận; hai bên phải do HAI người khác nhau ghi nhận (không ai tự xác nhận thay cả hai bên).
 * Trả về lỗi (chuỗi) hoặc null nếu được phép.
 */
export function confirmError(
  side: 'GIAO' | 'NHAN',
  state: { fromConfirmedById: string | null; toConfirmedById: string | null },
  userId: string,
): string | null {
  const mine = side === 'GIAO' ? state.fromConfirmedById : state.toConfirmedById;
  const other = side === 'GIAO' ? state.toConfirmedById : state.fromConfirmedById;
  if (mine) return side === 'GIAO' ? 'Bên giao đã xác nhận.' : 'Bên nhận đã xác nhận.';
  if (other && other === userId) return 'Một người không được ghi nhận xác nhận cho cả hai bên.';
  return null;
}
