// BV-PDF-1 (anh Thắng chọn "phương án 1" ngày 14/12/2026): 368 vẽ bằng AutoCAD, Civil 3D, Revit và gửi cả PDF lẫn DWG.
// DWG không xem trực tuyến được (định dạng đóng; thư viện LibreDWG là GPL, docs/32), nên mỗi phiên bản bản vẽ khi Phát hành
// nên có kèm bản xem được trên web (PDF hoặc ảnh). Mức nhắc hay chặn là cấu hình của 368 (CLAUDE.md: luồng duyệt là cấu hình),
// mặc định NHAC (chỉ nhắc, không chặn, giữ cách làm cũ). Không có quy định pháp lý nào ở đây: đây là quy ước nội bộ.
import { canViewOnline } from './records-calc.js';

export const RELEASE_VIEW_SETTING_KEY = 'banVePhatHanh';
export const RELEASE_VIEW_MODES = ['TAT', 'NHAC', 'BAT_BUOC'] as const;
export type ReleaseViewMode = (typeof RELEASE_VIEW_MODES)[number];

export interface ReleaseViewConfig {
  /** TAT: không nhắc. NHAC: nhắc khi phiên bản chưa có PDF hoặc ảnh, vẫn ghi nhận duyệt được. BAT_BUOC: chưa có thì không ghi nhận duyệt. */
  kemBanXemKhiPhatHanh: ReleaseViewMode;
}

export const DEFAULT_RELEASE_VIEW_CONFIG: ReleaseViewConfig = { kemBanXemKhiPhatHanh: 'NHAC' };

export function releaseViewConfigFrom(value: unknown): ReleaseViewConfig {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const mode = (RELEASE_VIEW_MODES as readonly unknown[]).includes(v.kemBanXemKhiPhatHanh) ? (v.kemBanXemKhiPhatHanh as ReleaseViewMode) : DEFAULT_RELEASE_VIEW_CONFIG.kemBanXemKhiPhatHanh;
  return { kemBanXemKhiPhatHanh: mode };
}

export const RELEASE_VIEW_REMIND = 'Phiên bản này chưa có tệp PDF (hoặc ảnh) để xem trực tuyến. Người không cài AutoCAD sẽ không xem được. Nên xuất PDF từ AutoCAD, Civil 3D hoặc Revit và tải kèm trước khi phát hành.';
export const RELEASE_VIEW_BLOCK = 'Theo cấu hình của công ty, phiên bản phải có tệp PDF (hoặc ảnh) xem được trên web trước khi ghi nhận duyệt (Phát hành). Hãy xuất PDF từ AutoCAD, Civil 3D hoặc Revit rồi tải lên phiên bản này.';

/** Phiên bản có ít nhất một tệp xem được trên web (PDF, ảnh) không. */
export const hasViewableFile = (files: readonly { mimeType: string }[]): boolean => files.some((f) => canViewOnline(f.mimeType));

/** Kết quả kiểm khi ghi nhận duyệt: chặn hay chỉ nhắc. Không có tệp nào thì để kiểm "phải có tệp" sẵn có xử lý. */
export function releaseViewCheck(files: readonly { mimeType: string }[], config: ReleaseViewConfig): { chan: boolean; canhBao: string | null } {
  if (files.length === 0 || config.kemBanXemKhiPhatHanh === 'TAT' || hasViewableFile(files)) return { chan: false, canhBao: null };
  return config.kemBanXemKhiPhatHanh === 'BAT_BUOC' ? { chan: true, canhBao: RELEASE_VIEW_BLOCK } : { chan: false, canhBao: RELEASE_VIEW_REMIND };
}
