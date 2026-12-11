// M24-2 (docs/57 mục 3.2, 4.1; kiểm thử số 11): lược đồ CHẶT của sự kiện, nhịp và lô.
// Không có trường danh tính, mã người hay đặc trưng khuôn mặt: mọi đối tượng đều `.strict()`, trường lạ bị từ chối.
import { z } from 'zod';
import { CAMERA_VEHICLE_TYPES, FIRE_SEVERITIES } from './camera-config.js';
import { MAX_BATCH_EVENTS } from './camera-signing.js';

export const CAMERA_EVENT_KINDS = ['ANH_TIEN_DO', 'XE_QUA_VACH', 'DEM_NGUOI', 'MAY_HOAT_DONG', 'KHONG_MU', 'KHONG_AO_PHAN_QUANG', 'VAO_VUNG_CAM', 'NGUOI_NGOAI_GIO', 'MAT_TIN_HIEU', 'CO_TIN_HIEU_LAI', 'CAMERA_BI_CHE', 'CAMERA_LECH_GOC', 'CAMERA_MO_HINH', 'KHOI_LUA'] as const;
export type CameraEventKindName = (typeof CAMERA_EVENT_KINDS)[number];
export const CAMERA_EVENT_SOURCES = ['ISAPI', 'MAY_PHAN_TICH', 'GIA_LAP'] as const;

const zClock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const zInstant = z.iso.datetime({ offset: true });
const zCount = z.number().int().min(1).max(10_000);

/** Số liệu theo loại. Mỗi loại một lược đồ chặt. */
export const EVENT_DATA_SCHEMAS: Record<CameraEventKindName, z.ZodType<Record<string, unknown>>> = {
  ANH_TIEN_DO: z.object({ gioChup: zClock.optional() }).strict(),
  XE_QUA_VACH: z.object({ chieu: z.enum(['VAO', 'RA']), loaiXe: z.enum(CAMERA_VEHICLE_TYPES), soLuong: z.number().int().min(1).max(50).default(1) }).strict(),
  DEM_NGUOI: z.object({ soNguoi: z.number().int().min(0).max(10_000) }).strict(),
  MAY_HOAT_DONG: z.object({ trangThai: z.enum(['CHAY', 'DUNG_YEN', 'KHONG_THAY']), soGiay: z.number().int().min(0).max(86_400) }).strict(),
  KHONG_MU: z.object({ soNguoi: zCount }).strict(),
  KHONG_AO_PHAN_QUANG: z.object({ soNguoi: zCount }).strict(),
  VAO_VUNG_CAM: z.object({ soNguoi: zCount }).strict(),
  NGUOI_NGOAI_GIO: z.object({ soNguoi: zCount }).strict(),
  MAT_TIN_HIEU: z.object({}).strict(),
  CO_TIN_HIEU_LAI: z.object({}).strict(),
  // CAM-3 (docs/75): không kèm số liệu; ảnh minh chứng (nếu có) gửi qua /snapshots như sự kiện khác.
  CAMERA_BI_CHE: z.object({}).strict(),
  CAMERA_LECH_GOC: z.object({}).strict(),
  CAMERA_MO_HINH: z.object({}).strict(),
  // CAM-1 (docs/75): cảnh báo khói, lửa — mức độ và thời gian dấu hiệu duy trì (số nguyên giây ≥ 0); không suy đoán nguyên nhân.
  KHOI_LUA: z.object({ mucDo: z.enum(FIRE_SEVERITIES), soGiayDuyTri: z.number().int().min(0).max(86_400) }).strict(),
};

export const EventInput = z
  .object({
    eventKey: z.string().trim().min(1).max(120),
    maCamera: z.string().trim().min(1).max(40),
    loai: z.enum(CAMERA_EVENT_KINDS),
    batDau: zInstant,
    ketThuc: zInstant.optional(),
    vung: z.object({ zoneKey: z.uuid(), phienBan: z.number().int().min(1).max(100_000) }).strict().optional(),
    soLieu: z.record(z.string(), z.unknown()).default({}),
    doTinCayBp: z.number().int().min(0).max(10_000).optional(),
    moHinh: z.object({ ten: z.string().trim().min(1).max(100), phienBan: z.string().trim().min(1).max(50) }).strict().optional(),
    nguon: z.enum(CAMERA_EVENT_SOURCES).default('MAY_PHAN_TICH'),
  })
  .strict();
export type EventInputT = z.infer<typeof EventInput>;

/** Thân lô: chỉ kiểm khung, từng sự kiện được kiểm riêng để sự kiện đúng vẫn nhận. */
export const EventBatchInput = z
  .object({
    guiLuc: zInstant,
    suKien: z.array(z.unknown()).min(1, 'Lô cần ít nhất một sự kiện.').max(MAX_BATCH_EVENTS, `Một lô tối đa ${MAX_BATCH_EVENTS} sự kiện.`),
  })
  .strict();

export const HeartbeatInput = z
  .object({
    guiLuc: zInstant,
    phienBanGoi: z.string().trim().min(1).max(50).optional(),
    cameras: z
      .array(z.object({ maCamera: z.string().trim().min(1).max(40), coTinHieu: z.boolean(), fps: z.number().min(0).max(240).optional() }).strict())
      .max(500),
    tai: z.object({ cpuPct: z.number().min(0).max(100), gpuPct: z.number().min(0).max(100).optional(), diaPct: z.number().min(0).max(100) }).strict(),
    suKienDangCho: z.number().int().min(0).max(10_000_000).default(0),
  })
  .strict();

/** Kiểm một sự kiện: khung rồi số liệu theo loại. Trả về lỗi tiếng Việt hoặc sự kiện đã chuẩn hóa. */
export function parseEvent(raw: unknown): { ok: true; event: EventInputT; data: Record<string, unknown> } | { ok: false; error: string } {
  const frame = EventInput.safeParse(raw);
  if (!frame.success) return { ok: false, error: frame.error.issues.map((i) => `${i.path.join('.') || 'sự kiện'}: ${i.message}`).join('; ') };
  const data = EVENT_DATA_SCHEMAS[frame.data.loai].safeParse(frame.data.soLieu);
  if (!data.success) return { ok: false, error: data.error.issues.map((i) => `soLieu.${i.path.join('.')}: ${i.message}`).join('; ') };
  const end = frame.data.ketThuc ? Date.parse(frame.data.ketThuc) : Date.parse(frame.data.batDau);
  if (end < Date.parse(frame.data.batDau)) return { ok: false, error: 'ketThuc: không được trước batDau.' };
  return { ok: true, event: frame.data, data: data.data };
}
