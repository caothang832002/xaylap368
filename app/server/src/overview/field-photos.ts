// TQ-4 (docs/58 mục D.3, D.4, D.6 số 5): thư viện ảnh hiện trường.
// Ảnh camera theo M24: tiến độ xem cùng quyền xem dự án; ảnh có người (ANH_CAMERA) cần quyền CAMERA_ANH_XEM.
// M24-1 chưa thêm mã quyền đó vào ma trận — không thêm ở đây (D.4: không quyền mới). Khi mã đã có trong PERMISSIONS thì dùng can().
// Trước đó: chỉ quản trị (toàn công ty hoặc đúng dự án) hoặc quyền cấp riêng CAMERA_ANH_XEM. Tài khoản ngoài không xem ảnh camera.
import type { Permission } from '../access/permissions.js';
import { PERMISSIONS } from '../access/permissions.js';
import { can, type UserContext } from '../access/user-context.js';
import { zUuid } from '../common/validation.js';

export const FIELD_PHOTO_ZIP_MAX = 200;
export const FIELD_PHOTO_PAGE_DAYS_DEFAULT = 7;
export const FIELD_PHOTO_PAGE_DAYS_MAX = 31;

/** PL-17: ảnh có thể có hình người; lần tải nén phải có nhật ký truy cập. */
export const FIELD_PHOTO_NOTE =
  'Ảnh có thể có hình người. Mỗi lần tải nén được ghi vào nhật ký truy cập. Thư viện chỉ để xem, không sửa và không xóa ảnh.';

export const CAMERA_PHOTO_PERMISSION = 'CAMERA_ANH_XEM';

export const FIELD_PHOTO_SOURCES = {
  NHAT_KY: ['SiteDiary'],
  NGHIEM_THU: ['AcceptanceRecord'],
  TON_TAI: ['SiteIssue', 'SiteIssueFix'],
  PHIEU_KHO: ['StockVoucher'],
  HOP_AN_TOAN: ['SafetyBriefing'],
  CAMERA: ['CameraEvent', 'CameraProgress'],
} as const;

export type FieldPhotoSource = keyof typeof FIELD_PHOTO_SOURCES;

export const FIELD_PHOTO_SOURCE_KEYS = Object.keys(FIELD_PHOTO_SOURCES) as FieldPhotoSource[];

export const FIELD_PHOTO_SOURCE_LABELS: Record<FieldPhotoSource, string> = {
  NHAT_KY: 'Nhật ký',
  NGHIEM_THU: 'Nghiệm thu',
  TON_TAI: 'Tồn tại',
  PHIEU_KHO: 'Phiếu kho',
  HOP_AN_TOAN: 'Họp an toàn',
  CAMERA: 'Camera',
};

/** Tên thư mục trong gói nén, không dấu. */
export const FIELD_PHOTO_SOURCE_SLUG: Record<FieldPhotoSource, string> = {
  NHAT_KY: 'nhat-ky',
  NGHIEM_THU: 'nghiem-thu',
  TON_TAI: 'ton-tai',
  PHIEU_KHO: 'phieu-kho',
  HOP_AN_TOAN: 'hop-an-toan',
  CAMERA: 'camera',
};

/** Nguồn có hạng mục. Ảnh camera và họp an toàn không gắn hạng mục. */
export const HANG_MUC_ENTITY_TYPES = ['SiteDiary', 'AcceptanceRecord', 'SiteIssue', 'SiteIssueFix', 'StockVoucher'] as const;

export type CameraClass = 'TIEN_DO' | 'ANH_CAMERA';

export function entityTypesOf(source?: FieldPhotoSource): string[] {
  if (!source) return FIELD_PHOTO_SOURCE_KEYS.flatMap((key) => [...FIELD_PHOTO_SOURCES[key]]);
  return [...FIELD_PHOTO_SOURCES[source]];
}

export function sourceOfEntity(entityType: string): FieldPhotoSource | null {
  for (const source of FIELD_PHOTO_SOURCE_KEYS) {
    if ((FIELD_PHOTO_SOURCES[source] as readonly string[]).includes(entityType)) return source;
  }
  return null;
}

/**
 * CameraProgress hoặc CameraEvent loại ANH_TIEN_DO là ảnh tiến độ.
 * CameraEvent không rõ loại (bảng camera chưa có, hoặc loại khác) là ANH_CAMERA — đóng khi không chắc.
 */
export function cameraPhotoClass(entityType: string, eventKind: string | null | undefined): CameraClass | null {
  if (entityType === 'CameraProgress') return 'TIEN_DO';
  if (entityType === 'CameraEvent') return eventKind === 'ANH_TIEN_DO' ? 'TIEN_DO' : 'ANH_CAMERA';
  return null;
}

/** M24 chưa có bảng CameraEvent thì không có delegate: coi như không rõ loại. Có delegate mà truy vấn lỗi thì để lỗi nổi lên. */
export async function lookupCameraKinds(db: object, ids: string[]): Promise<Map<string, string>> {
  const delegate = (db as { cameraEvent?: { findMany(args: { where: { id: { in: string[] } }; select: { id: true; kind: true } }): Promise<{ id: string; kind: string }[]> } }).cameraEvent;
  if (!delegate || ids.length === 0) return new Map();
  const rows = await delegate.findMany({ where: { id: { in: ids } }, select: { id: true, kind: true } });
  return new Map(rows.map((row) => [row.id, row.kind]));
}

export function canReadFieldPhoto(ctx: UserContext, photo: { projectId: string | null }, cameraClass: CameraClass | null): boolean {
  if (cameraClass === null) return true;
  if (ctx.external || !photo.projectId) return false;
  if (cameraClass === 'TIEN_DO') return true;
  if ((PERMISSIONS as readonly string[]).includes(CAMERA_PHOTO_PERMISSION)) {
    return can(ctx, CAMERA_PHOTO_PERMISSION as Permission, photo.projectId);
  }
  if (ctx.grants.some((grant) => grant.projectId === photo.projectId && grant.permission === CAMERA_PHOTO_PERMISSION)) return true;
  return ctx.roles.some((scope) => scope.role === 'QUAN_TRI' && (scope.projectId === null || scope.projectId === photo.projectId));
}

/** Bản đóng dấu M22-6 (cột stampedStorageKey) chưa có. Khi cột được thêm, chỉ sửa hàm này — đừng chọn cột chưa tồn tại. */
export function photoStorageKey(row: { storageKey: string }): string {
  return row.storageKey;
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Ngày dương lịch Việt Nam (UTC+7, không giờ mùa) của một thời điểm. */
export function vietnamDay(instant: Date): string {
  return new Date(instant.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

export function vietnamDayStart(day: string): Date {
  return new Date(`${day}T00:00:00.000+07:00`);
}

export function nextVietnamDay(day: string): string {
  return vietnamDay(new Date(vietnamDayStart(day).getTime() + 24 * 60 * 60 * 1000));
}

export function shotAt(row: { capturedAt: Date | null; createdAt: Date }): Date {
  return row.capturedAt ?? row.createdAt;
}

export interface ShotBounds {
  gte?: Date;
  lt?: Date;
}

/** tuNgay, denNgay là ngày dương lịch, tính cả hai đầu. truoc là mốc phân trang: loại đúng ngày đó trở đi. */
export function shotBounds(input: { tuNgay?: string; denNgay?: string; truoc?: string }): ShotBounds {
  const bounds: ShotBounds = {};
  if (input.tuNgay) bounds.gte = vietnamDayStart(input.tuNgay);
  const uppers: Date[] = [];
  if (input.denNgay) uppers.push(vietnamDayStart(nextVietnamDay(input.denNgay)));
  if (input.truoc) uppers.push(vietnamDayStart(input.truoc));
  if (uppers.length) bounds.lt = uppers.reduce((min, value) => (value < min ? value : min));
  return bounds;
}

export function inShotRange(row: { capturedAt: Date | null; createdAt: Date }, bounds: ShotBounds): boolean {
  const at = shotAt(row).getTime();
  if (bounds.gte && at < bounds.gte.getTime()) return false;
  if (bounds.lt && at >= bounds.lt.getTime()) return false;
  return true;
}

export interface DayGroup<T> {
  ngay: string;
  anh: T[];
}

export function groupByVietnamDay<T extends { shotAt: Date }>(rows: readonly T[]): DayGroup<T>[] {
  const sorted = [...rows].sort((a, b) => b.shotAt.getTime() - a.shotAt.getTime());
  const map = new Map<string, T[]>();
  for (const row of sorted) {
    const day = vietnamDay(row.shotAt);
    const list = map.get(day);
    if (list) list.push(row);
    else map.set(day, [row]);
  }
  return [...map.entries()].map(([ngay, anh]) => ({ ngay, anh }));
}

export function pageDays<T>(groups: readonly DayGroup<T>[], soNgay: number): { groups: DayGroup<T>[]; trangSau: string | null } {
  const page = groups.slice(0, soNgay);
  const trangSau = groups.length > page.length && page.length > 0 ? page[page.length - 1].ngay : null;
  return { groups: page, trangSau };
}

/** Đường dẫn dấu # tới chứng từ. Họp an toàn và camera chưa có màn hình. */
export function sourceDocumentPath(entityType: string, entityId: string, projectId: string): string | null {
  switch (entityType) {
    case 'SiteDiary':
      return `nhat-ky/${entityId}`;
    case 'AcceptanceRecord':
      return `nghiem-thu/${entityId}`;
    case 'SiteIssue':
    case 'SiteIssueFix':
      return `du-an/${projectId}/hien-truong/ton-tai/${entityId}`;
    case 'StockVoucher':
      return `phieu-kho/${entityId}`;
    default:
      return null;
  }
}

export function formatCalendarDate(date: Date): string {
  const [year, month, day] = date.toISOString().slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}

export function sourceDocumentLabel(
  entityType: string,
  info: { number?: string | null; date?: Date | null; cameraClass: CameraClass | null },
): string {
  if (entityType === 'SiteDiary') return info.date ? `Nhật ký ${formatCalendarDate(info.date)}` : 'Nhật ký';
  if (entityType === 'AcceptanceRecord') return info.number ? `Biên bản ${info.number}` : 'Biên bản';
  if (entityType === 'SiteIssue' || entityType === 'SiteIssueFix') return info.number ? `Tồn tại ${info.number}` : 'Tồn tại';
  if (entityType === 'StockVoucher') return info.number ? `Phiếu kho ${info.number}` : 'Phiếu kho';
  if (entityType === 'SafetyBriefing') return 'Họp an toàn';
  if (entityType === 'CameraProgress' || info.cameraClass === 'TIEN_DO') return 'Ảnh tiến độ camera';
  if (entityType === 'CameraEvent') return 'Ảnh camera';
  return 'Ảnh hiện trường';
}

/** Kiểm số lượng trước zod để lời báo luôn là tiếng Việt. */
export function normalizeZipIds(body: unknown): { ids: string[] } | { error: string } {
  const ids = body && typeof body === 'object' && 'anhIds' in body ? (body as { anhIds: unknown }).anhIds : undefined;
  if (!Array.isArray(ids) || ids.length === 0) return { error: 'Chưa chọn ảnh.' };
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (typeof id !== 'string' || !zUuid.safeParse(id).success) return { error: 'Mã ảnh không hợp lệ.' };
    if (seen.has(id)) continue;
    seen.add(id);
    unique.push(id);
  }
  if (unique.length > FIELD_PHOTO_ZIP_MAX) return { error: 'Chỉ tải được tối đa 200 ảnh một lần.' };
  return { ids: unique };
}
