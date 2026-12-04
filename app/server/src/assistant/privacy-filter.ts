// M22-4 (docs/55 mục 4.3, 4.10) — PL-17, PL-45, TC-PL-016: lọc dữ liệu cá nhân TRƯỚC khi gửi cho nhà cung cấp mô hình ngôn ngữ NGOÀI.
// Dữ liệu gửi đi chỉ gồm câu hỏi, danh mục công cụ (mô tả, không dữ liệu) và kết quả công cụ đã che. Trước khi gửi:
// - bỏ cột đánh dấu `caNhan` (mô tả của nhắc hạn, tiêu đề việc… có thể có tên người);
// - bỏ mọi khóa trùng tên cột có trong bảng kê dữ liệu cá nhân M8-3 (họ tên, tên người ký, người phụ trách, tọa độ…);
// - thay số điện thoại, số căn cước/CMND, thư điện tử trong chữ còn lại bằng "[đã ẩn]".
import { PERSONAL_DATA_INVENTORY } from '../privacy/personal-data.js';
import type { ToolResult } from './types.js';

const GENERIC_PERSONAL_KEYS = ['hoTen', 'tenNguoi', 'nguoiPhuTrach', 'soDienThoai', 'dienThoai', 'email', 'cccd', 'cmnd', 'canCuoc', 'diaChi', 'username', 'tenDangNhap'];

/** Tên cột coi là dữ liệu cá nhân: phần sau dấu chấm của mọi trường trong bảng kê M8-3 + nhóm tên thường gặp. Không phân biệt hoa thường. */
export const PERSONAL_FIELD_KEYS: ReadonlySet<string> = new Set(
  [...PERSONAL_DATA_INVENTORY.flatMap((e) => e.truong.map((t) => t.split('.')[1] ?? t)), ...GENERIC_PERSONAL_KEYS].map((k) => k.toLowerCase()),
);

const PHONE = /(?:\+84|\b0)(?:[\s.-]?\d){9,10}\b/g;
const ID_NUMBER = /\b\d{9}(?:\d{3})?\b/g;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
export const REDACTED = '[đã ẩn]';

export function scrubText(text: string): string {
  return text.replace(EMAIL, REDACTED).replace(PHONE, REDACTED).replace(ID_NUMBER, REDACTED);
}

const isPersonalKey = (key: string) => PERSONAL_FIELD_KEYS.has(key.toLowerCase());

function scrubValue(value: unknown): unknown {
  if (typeof value === 'string') return scrubText(value);
  if (Array.isArray(value)) return value.map(scrubValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([k]) => !isPersonalKey(k)).map(([k, v]) => [k, scrubValue(v)]));
  }
  return value;
}

/** Bản kết quả công cụ được phép gửi ra ngoài. */
export function filterForExternal(results: readonly ToolResult[]): ToolResult[] {
  return results.map((r) => {
    const dropped = new Set(r.cot.filter((c) => c.caNhan || isPersonalKey(c.khoa)).map((c) => c.khoa));
    const textKeys = new Set(r.cot.filter((c) => c.kieu === 'CHU').map((c) => c.khoa));
    const known = new Set(r.cot.map((c) => c.khoa));
    return {
      ...r,
      tieuDe: scrubText(r.tieuDe),
      cot: r.cot.filter((c) => !dropped.has(c.khoa)),
      // Chỉ thay chữ ở cột chữ: tiền, số không bị đụng (số tiền 9 chữ số không phải số căn cước).
      dong: r.dong.map((row) =>
        Object.fromEntries(
          Object.entries(row)
            .filter(([k]) => !dropped.has(k) && !isPersonalKey(k))
            .map(([k, v]) => [k, textKeys.has(k) || !known.has(k) ? (scrubValue(v) as ToolResult['dong'][number][string]) : v]),
        ),
      ),
      nguon: r.nguon.map((n) => ({ ...n, nhan: scrubText(n.nhan) })),
      ghiChu: r.ghiChu.map(scrubText),
    };
  });
}
