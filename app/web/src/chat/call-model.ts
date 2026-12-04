// M29-10 (docs/62 mục 6 số 4–6): kiểu và hàm thuần của màn hình gọi. Không mở máy, không xin micro.
export const CALL_EVENT = 'lien-lac-goi-moi';
export const EXTERNAL_WARNING = 'Cuộc gọi đang đi qua máy chủ của nhà cung cấp bên ngoài';
export const SIM_LABEL = 'Chế độ giả lập';
export const RECORDING_LABEL = 'Cuộc gọi đang được ghi';
export const RECORDING_CLOSED = 'Ghi âm, ghi hình chưa mở ở máy chủ.';
export const UNCONFIGURED_ADMIN = 'Chưa cấu hình máy chủ gọi — xem docs/62 mục 8';
export const RETENTION_EMPTY = 'CHUA-DOI-CHIEU';

export interface CallPerson {
  id: string;
  hoTen?: string;
  moiLuc?: string | null;
  vaoLuc?: string | null;
  roiLuc?: string | null;
  tuChoiLuc?: string | null;
}

export interface CallView {
  id: string;
  cuocTroChuyenId?: string;
  trangThai: string;
  loai: string;
  nhaCungCap?: string;
  cheDoGiaLap?: boolean;
  canhBao?: string | null;
  canhBaoNhaCungCapNgoai?: boolean;
  chiaSeManHinh?: boolean;
  nguoiGoiId?: string;
  tenNguoiGoi?: string;
  tenCuoc?: string;
  nguoi: CallPerson[];
  dangGhi?: boolean;
}

export const PROVIDER_LABELS: Record<string, string> = {
  TAT: 'Tắt',
  GIA_LAP: 'Giả lập',
  LIVEKIT_TU_DAT: 'Máy chủ gọi do công ty đặt',
  LIVEKIT_CLOUD: 'Nhà cung cấp bên ngoài',
};

export function callsConfigured(config: { batGoi?: boolean; nhaCungCapGoi?: string } | null | undefined): boolean {
  return Boolean(config && config.batGoi === true && config.nhaCungCapGoi && config.nhaCungCapGoi !== 'TAT');
}

export function retentionLabel(days: number | null | undefined): string {
  if (days == null) return RETENTION_EMPTY;
  return `${days} ngày`;
}

function mine(call: CallView, meId: string): CallPerson | undefined {
  return call.nguoi.find((row) => row.id === meId);
}

export function isInside(call: CallView, meId: string): boolean {
  const row = mine(call, meId);
  return Boolean(row?.vaoLuc && !row.roiLuc);
}

/** Chuông đến: đang đổ chuông, mình không phải người gọi, và mình chưa nghe, chưa từ chối, chưa rời. */
export function isIncomingRing(call: CallView, meId: string): boolean {
  if (call.trangThai !== 'DANG_GOI_CHUONG' || call.nguoiGoiId === meId) return false;
  const row = mine(call, meId);
  if (!row) return false;
  return !row.vaoLuc && !row.tuChoiLuc && !row.roiLuc;
}

/** Thanh trên cuộc trò chuyện khi cuộc gọi còn mở mà mình chưa ở trong và không đang thấy chuông. */
export function needsJoinBar(call: CallView, meId: string): boolean {
  if (call.trangThai !== 'DANG_DIEN_RA' && call.trangThai !== 'DANG_GOI_CHUONG') return false;
  if (isIncomingRing(call, meId) || isInside(call, meId)) return false;
  if (call.nguoiGoiId === meId && call.trangThai === 'DANG_GOI_CHUONG') return false;
  const row = mine(call, meId);
  if (row?.tuChoiLuc && !row.vaoLuc) return false;
  return true;
}

function alive(call: CallView): boolean {
  return call.trangThai === 'DANG_GOI_CHUONG' || call.trangThai === 'DANG_DIEN_RA';
}

/** Một lớp phủ: phòng mình đang ở, nếu không thì chuông đến. */
export function pickCall(calls: CallView[], meId: string, focused: string | null): { mode: 'ring' | 'room'; call: CallView } | null {
  const open = calls.filter(alive);
  if (focused) {
    const chosen = open.find((call) => call.id === focused);
    if (chosen && (isInside(chosen, meId) || (chosen.nguoiGoiId === meId && chosen.trangThai === 'DANG_GOI_CHUONG'))) {
      return { mode: 'room', call: chosen };
    }
  }
  const ring = open.find((call) => isIncomingRing(call, meId));
  if (ring) return { mode: 'ring', call: ring };
  const room = open.find((call) => isInside(call, meId));
  if (room) return { mode: 'room', call: room };
  return null;
}
