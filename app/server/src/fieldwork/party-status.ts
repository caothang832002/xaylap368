// M27-3 (docs/58 mục F.3, F.4): trạng thái theo từng bên của tồn tại, hỏi đáp, đề trình.
// Lớp xem thêm. Không đổi luồng trạng thái chính của M10 (mở – đã sửa – đóng; trình – trả lời).
// Cấu hình theo dự án (bên nào được theo dõi trên loại nào). Chưa lưu cấu hình thì dùng mặc định dưới đây.

export const PARTY_SIDES = ['NHA_THAU', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU'] as const;
/** Ba loại có cấu hình riêng theo dự án (ProjectPartySetting). */
export const PARTY_CONFIG_TYPES = ['TON_TAI', 'HOI_DAP', 'DE_TRINH'] as const;
/** M31-3 (docs/64 mục 4.2, 10): thêm NCR — bên theo dõi lấy theo cấu hình của TON_TAI (NCR là tồn tại chất lượng mở rộng). */
export const PARTY_OBJECT_TYPES = [...PARTY_CONFIG_TYPES, 'NCR'] as const;
export const PARTY_STATES = ['CHUA_XEM', 'DANG_XEM', 'DONG_Y', 'KHONG_DONG_Y', 'CAN_BO_SUNG', 'KHONG_AP_DUNG'] as const;

export type PartySide = (typeof PARTY_SIDES)[number];
export type PartyObjectType = (typeof PARTY_OBJECT_TYPES)[number];
export type PartyState = (typeof PARTY_STATES)[number];

export interface PartyTracking {
  TON_TAI: PartySide[];
  HOI_DAP: PartySide[];
  DE_TRINH: PartySide[];
}

/** Mặc định chờ 368 chốt (docs/58 mục F.3 và mục 9 điểm 10): tồn tại theo nhà thầu và tư vấn giám sát; hỏi đáp, đề trình theo tư vấn giám sát và chủ đầu tư. */
export const DEFAULT_PARTY_TRACKING: PartyTracking = {
  TON_TAI: ['NHA_THAU', 'TU_VAN_GIAM_SAT'],
  HOI_DAP: ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU'],
  DE_TRINH: ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU'],
};

/** Quyền xử lý đối tượng ở M10 dùng cho cột nhà thầu và ghi nhận hộ (docs/58 mục F.5). Không thêm quyền mới. */
export const PARTY_PROCESS_PERMISSIONS: Record<PartyObjectType, readonly string[]> = {
  TON_TAI: ['TON_TAI_SUA'],
  HOI_DAP: ['DE_TRINH_LAP', 'DE_TRINH_TRA_LOI'],
  DE_TRINH: ['DE_TRINH_LAP', 'DE_TRINH_TRA_LOI'],
  NCR: ['CHAT_LUONG_LAP'],
};

/** Giữ đúng thứ tự NHA_THAU, TU_VAN_GIAM_SAT, CHU_DAU_TU; bỏ giá trị lạ và bản trùng. */
export function normalizeParties(values: readonly string[]): PartySide[] {
  return PARTY_SIDES.filter((party) => values.includes(party));
}

export function trackingFromRow(row: { tonTai: readonly string[]; hoiDap: readonly string[]; deTrinh: readonly string[] } | null): { macDinh: boolean; tracking: PartyTracking } {
  if (!row) return { macDinh: true, tracking: { TON_TAI: [...DEFAULT_PARTY_TRACKING.TON_TAI], HOI_DAP: [...DEFAULT_PARTY_TRACKING.HOI_DAP], DE_TRINH: [...DEFAULT_PARTY_TRACKING.DE_TRINH] } };
  return {
    macDinh: false,
    tracking: { TON_TAI: normalizeParties(row.tonTai), HOI_DAP: normalizeParties(row.hoiDap), DE_TRINH: normalizeParties(row.deTrinh) },
  };
}

export function partiesFor(tracking: PartyTracking, objectType: PartyObjectType): PartySide[] {
  return [...tracking[objectType === 'NCR' ? 'TON_TAI' : objectType]];
}

/** Dòng hiện tại của mỗi bên: seq lớn nhất. Trả về theo thứ tự bên chuẩn, bỏ bên không có dòng. */
export function latestByParty<T extends { party: string; seq: number }>(rows: readonly T[]): T[] {
  const chosen = new Map<string, T>();
  for (const row of rows) {
    const prev = chosen.get(row.party);
    if (!prev || row.seq > prev.seq) chosen.set(row.party, row);
  }
  return PARTY_SIDES.flatMap((party) => {
    const row = chosen.get(party);
    return row ? [row] : [];
  });
}

export type PartyUpdateMode = 'tu-cap-nhat' | 'nha-thau' | 'ghi-nhan-ho';

export type PartyUpdateDecision =
  | { ok: true; mode: PartyUpdateMode }
  | { ok: false; httpStatus: 400 | 403; message: string };

/**
 * Ai được đổi cột nào.
 * - Tài khoản ngoài chỉ đổi bên trùng vai trò của mình trên dự án (tư vấn giám sát không đổi chủ đầu tư hay nhà thầu).
 * - Người trong công ty đổi cột nhà thầu khi có quyền xử lý đối tượng.
 * - Ghi nhận hộ cột bên ngoài chỉ khi bên đó chưa có tài khoản, và bắt buộc tên người cùng tệp.
 */
export function decidePartyUpdate(input: {
  external: boolean;
  ownParties: readonly PartySide[];
  party: PartySide;
  tracked: readonly PartySide[];
  permissions: readonly string[];
  objectType: PartyObjectType;
  partyHasAccount: boolean;
  hasName: boolean;
  hasFile: boolean;
}): PartyUpdateDecision {
  if (!input.tracked.includes(input.party)) return { ok: false, httpStatus: 400, message: 'Bên này không được theo dõi trên đối tượng này.' };
  if (input.external) {
    if (!input.ownParties.includes(input.party)) return { ok: false, httpStatus: 403, message: 'Tài khoản ngoài chỉ đổi được trạng thái của bên mình.' };
    if (input.hasName || input.hasFile) return { ok: false, httpStatus: 400, message: 'Tài khoản của bên này tự cập nhật, không ghi nhận hộ.' };
    return { ok: true, mode: 'tu-cap-nhat' };
  }
  const needed = PARTY_PROCESS_PERMISSIONS[input.objectType];
  if (!needed.some((permission) => input.permissions.includes(permission))) {
    return { ok: false, httpStatus: 403, message: `Bạn không có quyền cập nhật trạng thái theo bên (cần quyền ${needed.join(' hoặc ')}).` };
  }
  if (input.party === 'NHA_THAU') {
    if (input.hasName || input.hasFile) return { ok: false, httpStatus: 400, message: 'Cột nhà thầu do người trong công ty cập nhật trực tiếp, không ghi nhận hộ.' };
    return { ok: true, mode: 'nha-thau' };
  }
  if (input.partyHasAccount) return { ok: false, httpStatus: 403, message: 'Bên này đã có tài khoản trên dự án. Chỉ tài khoản của bên đó đổi được cột này.' };
  if (!input.hasName) return { ok: false, httpStatus: 400, message: 'Ghi nhận hộ phải ghi tên người của bên đó.' };
  if (!input.hasFile) return { ok: false, httpStatus: 400, message: 'Ghi nhận hộ phải đính kèm văn bản hoặc tệp.' };
  return { ok: true, mode: 'ghi-nhan-ho' };
}

interface SettingRow {
  tonTai: PartySide[];
  hoiDap: PartySide[];
  deTrinh: PartySide[];
}

/** Client giao dịch đủ để sinh dòng CHUA_XEM. Khớp delegate của Prisma (các trường thừa vẫn gán được). */
export interface PartyStatusSeedDb {
  projectPartySetting: {
    findUnique(args: { where: { projectId: string } }): Promise<SettingRow | null>;
  };
  partyStatus: {
    createMany(args: { data: Array<{ projectId: string; objectType: PartyObjectType; objectId: string; party: PartySide; status: 'CHUA_XEM'; seq: number }> }): Promise<unknown>;
  };
}

/** Khi đối tượng được tạo: một dòng CHUA_XEM cho mỗi bên trong cấu hình dự án lúc đó. Sửa cấu hình sau không đổi các dòng đã sinh. */
export async function seedPartyStatus(tx: PartyStatusSeedDb, projectId: string, objectType: PartyObjectType, objectId: string): Promise<PartySide[]> {
  const row = await tx.projectPartySetting.findUnique({ where: { projectId } });
  const parties = partiesFor(trackingFromRow(row).tracking, objectType);
  if (parties.length === 0) return [];
  await tx.partyStatus.createMany({
    data: parties.map((party) => ({ projectId, objectType, objectId, party, status: 'CHUA_XEM' as const, seq: 1 })),
  });
  return parties;
}
