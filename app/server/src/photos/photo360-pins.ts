// SX-1 (docs/73): hàm thuần cho ghim lỗi an toàn, vệ sinh, chất lượng trên ảnh 360 và ánh xạ sang phiếu khắc phục (SiteIssue).
import type { IssueKind } from '../fieldwork/fieldwork-calc.js';

export const PIN_360_KINDS = ['AN_TOAN', 'VE_SINH', 'CHAT_LUONG'] as const;
export type Pin360Kind = (typeof PIN_360_KINDS)[number];

export const PIN_360_KIND_LABELS: Record<Pin360Kind, string> = {
  AN_TOAN: 'An toàn',
  VE_SINH: 'Vệ sinh',
  CHAT_LUONG: 'Chất lượng',
};

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Đổi tọa độ phần vạn trên ảnh equirectangular (0–10000) sang góc nhìn ngang (-180..180°) và góc nhìn dọc (-90..90°). */
export function bpToSphericalDeg(xBp: number, yBp: number): { gocNgangDo: number; gocDocDo: number } {
  const x = Math.max(0, Math.min(10_000, xBp));
  const y = Math.max(0, Math.min(10_000, yBp));
  return {
    gocNgangDo: round1((x / 10_000 - 0.5) * 360),
    gocDocDo: round1((0.5 - y / 10_000) * 180),
  };
}

/** Đổi góc nhìn ngang (-180..180°) và dọc (-90..90°) về tọa độ phần vạn (0–10000). */
export function sphericalDegToBp(yawDeg: number, pitchDeg: number): { xPhanVan: number; yPhanVan: number } {
  const yaw = Math.max(-180, Math.min(180, yawDeg));
  const pitch = Math.max(-90, Math.min(90, pitchDeg));
  return {
    xPhanVan: Math.round(((yaw + 180) / 360) * 10_000),
    yPhanVan: Math.round(((90 - pitch) / 180) * 10_000),
  };
}

/** Ánh xạ loại ghim 360 sang loại tồn tại (SiteIssueKind) để dùng lại quy trình khắc phục, nhắc hạn và IAM-02 hiện có. */
export function pinKindToIssueKind(kind: Pin360Kind): IssueKind {
  if (kind === 'AN_TOAN') return 'AN_TOAN';
  if (kind === 'VE_SINH') return 'MOI_TRUONG';
  return 'CHAT_LUONG';
}

/** Vị trí mặc định của phiếu khắc phục khi người dùng không nhập riêng vị trí. */
export function defaultPinLocation(spotKey: string, xBp: number, yBp: number): string {
  const { gocNgangDo, gocDocDo } = bpToSphericalDeg(xBp, yBp);
  return `${spotKey} (ảnh 360, ngang ${gocNgangDo}°, dọc ${gocDocDo}°)`.slice(0, 300);
}

/** Tổng hợp nhanh số liệu ghim lỗi 360 của dự án (máy chủ tính, giao diện chỉ hiện). */
export function summarize360Pins(rows: readonly { trangThai: string; quaHan: boolean }[]) {
  let dangMo = 0;
  let daSua = 0;
  let daDong = 0;
  let quaHan = 0;
  for (const row of rows) {
    if (row.trangThai === 'MO') dangMo += 1;
    else if (row.trangThai === 'DA_SUA') daSua += 1;
    else if (row.trangThai === 'DONG') daDong += 1;
    if (row.quaHan) quaHan += 1;
  }
  return { tong: rows.length, dangMo, daSua, daDong, quaHan };
}

/** Chuẩn hóa chữ để so tên: bỏ khoảng trắng thừa, không phân biệt hoa thường, cùng dạng Unicode. */
function normalizeName(text: string): string {
  return text.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
}

/**
 * GY-0047 (phiếu GY-0047; GY-0029): người lập chỉ gõ tên hoặc tên đăng nhập của người xử lý vào ô "Người / đơn vị chịu trách nhiệm"
 * mà không chọn ở ô "Giao người xử lý" thì phiếu không giao cho tài khoản nào, người đó không thấy việc ở Việc của tôi.
 * Chữ gõ trùng đúng tên đăng nhập hoặc họ tên của MỘT người trong danh sách được giao (người có quyền báo đã sửa ở dự án) thì nhận
 * người đó. Trùng nhiều người hoặc không trùng ai (tổ đội, thầu phụ) thì không giao ai. Không mở rộng danh sách người được giao.
 */
export function matchAssigneeByText<T extends { id: string; fullName: string; username: string }>(text: string | null | undefined, candidates: readonly T[]): T | null {
  const key = normalizeName(text ?? '');
  if (!key) return null;
  const byUsername = candidates.filter((c) => normalizeName(c.username) === key);
  if (byUsername.length === 1) return byUsername[0]!;
  const byName = candidates.filter((c) => normalizeName(c.fullName) === key);
  return byName.length === 1 ? byName[0]! : null;
}
