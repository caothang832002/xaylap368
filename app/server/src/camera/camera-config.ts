// M24-1 (docs/57 mục 3.1): cấu hình AppSetting khóa `camera`. Mọi ngưỡng, thời hạn là cấu hình, không viết cứng ở nơi dùng.
// Tỷ lệ và độ tin cậy lưu phần vạn (6000 = 60%). Giá trị mặc định theo đặc tả, chờ 368 chốt.
import { z } from 'zod';
import type { PrismaService } from '../prisma/prisma.service.js';

export const CAMERA_SETTING_KEY = 'camera';
export const CAMERA_PURPOSES = ['ANH_TIEN_DO', 'CONG_RA_VAO', 'DEM_NGUOI', 'MAY_THI_CONG', 'AN_TOAN', 'KHOI_LUA'] as const;
export const CAMERA_VEHICLE_TYPES = ['XE_TAI_BEN', 'XE_BON_BE_TONG', 'XE_CON', 'XE_MAY', 'KHAC'] as const;
export const CAMERA_SAFETY_EVENT_TYPES = ['KHONG_MU', 'KHONG_AO_PHAN_QUANG', 'VAO_VUNG_CAM', 'NGUOI_NGOAI_GIO'] as const;
/** CAM-1 (docs/75): mức độ cảnh báo khói, lửa (tăng dần). */
export const FIRE_SEVERITIES = ['THAP', 'TRUNG_BINH', 'CAO'] as const;
export type FireSeverity = (typeof FIRE_SEVERITIES)[number];
/** Toàn bộ các loại sự kiện cảnh báo an toàn (gồm cả KHOI_LUA của CAM-1). */
export const CAMERA_ALL_SAFETY_EVENT_TYPES = [...CAMERA_SAFETY_EVENT_TYPES, 'KHOI_LUA'] as const;
export type CameraSafetyEventKind = (typeof CAMERA_ALL_SAFETY_EVENT_TYPES)[number];
export const DEFAULT_SNAPSHOT_TIMES = ['07:00', '11:00', '16:00'] as const;

const zClock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Giờ phải có dạng HH:MM (00:00–23:59).');
const zBp = z.number().int().min(0).max(10_000);
const zVehicle = z.enum(CAMERA_VEHICLE_TYPES);

export interface CameraConfig {
  doTinCayToiThieuBp: Record<(typeof CAMERA_SAFETY_EVENT_TYPES)[number], number>;
  cuaSoGopPhut: number;
  gioLamViec: { tu: string; den: string };
  khungGioDemNguoi: string[];
  nguongLechXe: { luot: number; tyLeBp: number };
  nguongLechNguoi: { nguoi: number; tyLeBp: number };
  nguongLechGioMay: { phut: number; tyLeBp: number };
  matNhipPhut: number;
  /** M24-3: khe hở tối đa (phút) giữa hai sự kiện cùng trạng thái để ghép thành một đoạn hoạt động máy (mục 3.3). */
  khePhutGhepDoan: number;
  /** M24-3: ảnh chụp lệch giờ lịch không quá số phút này thì gắn nhãn "ảnh tiến độ" (mục 4.3). */
  lechLichChupPhut: number;
  matTinHieuGio: number;
  nhanTreGio: number;
  gioiHanYeuCauMoiGiay: number;
  thoiHanLuu: { suKienThoNgay: number; anhCanhBaoChuaXacNhanNgay: number; anhTienDoThang: number };
  guiNgayNguoiNgoaiGio: boolean;
  anhMinhChungCanhDaiToiDa: number;
  loaiXeDuaVaoDoiChieu: (typeof CAMERA_VEHICLE_TYPES)[number][];
  lyDoGiaiThichDoiChieu: string[];
  /** M24-4: số phút quanh mốc khung giờ để lấy số người lớn nhất (mục 3.1: 15 phút quanh mốc). */
  cuaSoDemNguoiPhut: number;
  /** M24-4: camera mất tín hiệu quá tỷ lệ này (phần vạn) của giờ làm việc thì đối chiếu ngày đó chuyển BO_QUA (mục 4.6: 25%). */
  matTinHieuBoQuaBp: number;
  /** M24-4: chứng từ nguồn đổi trong số ngày này thì tính lại đối chiếu (mục 3.3: 7 ngày). */
  doiChieuTinhLaiNgay: number;
  /** M24-4: giờ chạy đối chiếu hằng ngày, giờ Việt Nam (mục 4.4: 21:00). */
  gioChayDoiChieu: string;
  /** M24-5 (mục 4.5): gửi thông báo ngay khi có người vào vùng cấm (cùng người nhận với người ngoài giờ). */
  guiNgayVaoVungCam: boolean;
  /**
   * M24-5 (mục 3.1, 4.5): người nhận thông báo ngay — mã vai trò gán theo dự án; `PHU_TRACH_AN_TOAN` nghĩa là người phụ trách an toàn
   * (nhân sự chủ chốt PHU_TRACH_AN_TOAN còn hiệu lực và cán bộ an toàn của dự án). Mặc định: chỉ huy trưởng và người phụ trách an toàn.
   */
  nguoiNhanThongBaoNgay: string[];
  /** M24-5 (mục 4.5): tỷ lệ báo sai > tyLeBp với ≥ toiThieuLuot lượt đã xử lý trong soNgay ngày → nhắc quản trị (không tự tắt). */
  baoSaiCao: { tyLeBp: number; toiThieuLuot: number; soNgay: number };
  /**
   * CAM-2 (docs/75): báo vượt cấp cho thông báo ngay của camera. Sau `phut` phút (khói lửa mức CAO: `KHOI_LUA_CAO`, loại khác: `MAC_DINH`)
   * kể từ lần gửi trước mà chưa ai trong nhóm đã nhận bấm "Đã nhận" thì gửi bậc kế tiếp. `bac` là chuỗi bậc (tối đa 2), mỗi bậc là danh
   * sách mã vai trò (gán theo dự án hoặc toàn công ty) hoặc `PHU_TRACH_AN_TOAN`. Là cấu hình của 368, không viết cứng ở nơi dùng.
   */
  vuotCap: { bat: boolean; phut: { KHOI_LUA_CAO: number; MAC_DINH: number }; bac: string[][] };
  /**
   * CAM-1 (docs/75): cảnh báo khói, lửa — mặc định tắt (`bat: false`), mức thấp nhất gửi thông báo ngay mặc định `TRUNG_BINH`.
   * Vùng bỏ qua (VUNG_BO_QUA) vẫn áp dụng cho khu hàn cắt, bếp lán trại. Không thay hệ thống báo cháy và phương án PCCC bắt buộc.
   */
  khoiLua: { bat: boolean; mucThongBaoNgay: FireSeverity };
}

export const DEFAULT_CAMERA_CONFIG: CameraConfig = {
  doTinCayToiThieuBp: { KHONG_MU: 6000, KHONG_AO_PHAN_QUANG: 6000, VAO_VUNG_CAM: 6000, NGUOI_NGOAI_GIO: 6000 },
  cuaSoGopPhut: 10,
  gioLamViec: { tu: '06:00', den: '18:00' },
  khungGioDemNguoi: ['08:30', '10:00', '14:30', '16:00'],
  nguongLechXe: { luot: 2, tyLeBp: 2000 },
  nguongLechNguoi: { nguoi: 5, tyLeBp: 2500 },
  nguongLechGioMay: { phut: 60, tyLeBp: 2500 },
  matNhipPhut: 10,
  khePhutGhepDoan: 5,
  lechLichChupPhut: 15,
  matTinHieuGio: 2,
  nhanTreGio: 72,
  gioiHanYeuCauMoiGiay: 20,
  thoiHanLuu: { suKienThoNgay: 90, anhCanhBaoChuaXacNhanNgay: 30, anhTienDoThang: 12 },
  guiNgayNguoiNgoaiGio: true,
  anhMinhChungCanhDaiToiDa: 1280,
  loaiXeDuaVaoDoiChieu: ['XE_TAI_BEN', 'XE_BON_BE_TONG'],
  lyDoGiaiThichDoiChieu: [
    'Xe không chở vật tư',
    'Xe giao chưa lập phiếu',
    'Camera bị che',
    'Ngoài vùng camera',
    'Người của thầu phụ chưa chấm công',
    'Máy làm ngoài vùng',
    'Khác',
  ],
  cuaSoDemNguoiPhut: 15,
  matTinHieuBoQuaBp: 2500,
  doiChieuTinhLaiNgay: 7,
  gioChayDoiChieu: '21:00',
  guiNgayVaoVungCam: true,
  nguoiNhanThongBaoNgay: ['CHI_HUY_TRUONG', 'PHU_TRACH_AN_TOAN'],
  baoSaiCao: { tyLeBp: 5000, toiThieuLuot: 20, soNgay: 30 },
  vuotCap: { bat: true, phut: { KHOI_LUA_CAO: 5, MAC_DINH: 15 }, bac: [['GIAM_DOC_DU_AN'], ['BAN_GIAM_DOC']] },
  khoiLua: { bat: false, mucThongBaoNgay: 'TRUNG_BINH' },
};

export const CameraConfigInput = z.object({
  doTinCayToiThieuBp: z.object({
    KHONG_MU: zBp,
    KHONG_AO_PHAN_QUANG: zBp,
    VAO_VUNG_CAM: zBp,
    NGUOI_NGOAI_GIO: zBp,
  }),
  cuaSoGopPhut: z.number().int().min(1).max(240),
  gioLamViec: z.object({ tu: zClock, den: zClock }).refine((v) => v.tu < v.den, 'Giờ bắt đầu làm việc phải trước giờ kết thúc.'),
  khungGioDemNguoi: z.array(zClock).min(1).max(24).refine((a) => new Set(a).size === a.length, 'Các khung giờ không được trùng nhau.'),
  nguongLechXe: z.object({ luot: z.number().int().min(0).max(1000), tyLeBp: zBp }),
  nguongLechNguoi: z.object({ nguoi: z.number().int().min(0).max(10_000), tyLeBp: zBp }),
  nguongLechGioMay: z.object({ phut: z.number().int().min(0).max(1440), tyLeBp: zBp }),
  matNhipPhut: z.number().int().min(1).max(1440),
  khePhutGhepDoan: z.number().int().min(0).max(120),
  lechLichChupPhut: z.number().int().min(0).max(120),
  matTinHieuGio: z.number().int().min(1).max(72),
  nhanTreGio: z.number().int().min(1).max(720),
  gioiHanYeuCauMoiGiay: z.number().int().min(1).max(1000),
  thoiHanLuu: z.object({
    suKienThoNgay: z.number().int().min(1).max(3650),
    anhCanhBaoChuaXacNhanNgay: z.number().int().min(1).max(3650),
    anhTienDoThang: z.number().int().min(1).max(120),
  }),
  guiNgayNguoiNgoaiGio: z.boolean(),
  anhMinhChungCanhDaiToiDa: z.number().int().min(320).max(4096),
  loaiXeDuaVaoDoiChieu: z.array(zVehicle).min(1).refine((a) => new Set(a).size === a.length, 'Loại xe không được trùng nhau.'),
  lyDoGiaiThichDoiChieu: z
    .array(z.string().trim().min(1).max(200))
    .min(1)
    .max(30)
    .refine((a) => new Set(a.map((x) => x.toLowerCase())).size === a.length, 'Các lý do không được trùng nhau.'),
  cuaSoDemNguoiPhut: z.number().int().min(1).max(120).default(DEFAULT_CAMERA_CONFIG.cuaSoDemNguoiPhut),
  matTinHieuBoQuaBp: zBp.default(DEFAULT_CAMERA_CONFIG.matTinHieuBoQuaBp),
  doiChieuTinhLaiNgay: z.number().int().min(1).max(60).default(DEFAULT_CAMERA_CONFIG.doiChieuTinhLaiNgay),
  gioChayDoiChieu: zClock.default(DEFAULT_CAMERA_CONFIG.gioChayDoiChieu),
  guiNgayVaoVungCam: z.boolean().default(DEFAULT_CAMERA_CONFIG.guiNgayVaoVungCam),
  nguoiNhanThongBaoNgay: z
    .array(z.string().trim().regex(/^[A-Z_]{2,40}$/, 'Mã người nhận không hợp lệ.'))
    .max(10)
    .refine((a) => new Set(a).size === a.length, 'Người nhận không được trùng nhau.')
    .default(DEFAULT_CAMERA_CONFIG.nguoiNhanThongBaoNgay),
  baoSaiCao: z
    .object({ tyLeBp: zBp, toiThieuLuot: z.number().int().min(1).max(10_000), soNgay: z.number().int().min(1).max(365) })
    .default(DEFAULT_CAMERA_CONFIG.baoSaiCao),
  vuotCap: z
    .object({
      bat: z.boolean(),
      phut: z.object({ KHOI_LUA_CAO: z.number().int().min(1).max(1440), MAC_DINH: z.number().int().min(1).max(1440) }),
      bac: z
        .array(
          z
            .array(z.string().trim().regex(/^[A-Z_]{2,40}$/, 'Mã người nhận không hợp lệ.'))
            .min(1, 'Mỗi bậc phải có ít nhất một người nhận.')
            .max(10)
            .refine((a) => new Set(a).size === a.length, 'Người nhận trong một bậc không được trùng nhau.'),
        )
        .max(2, 'Báo vượt cấp tối đa 2 bậc.'),
    })
    .default(DEFAULT_CAMERA_CONFIG.vuotCap),
  khoiLua: z
    .object({
      bat: z.boolean(),
      mucThongBaoNgay: z.enum(FIRE_SEVERITIES),
    })
    .default(DEFAULT_CAMERA_CONFIG.khoiLua),
});

export async function cameraConfig(prisma: Pick<PrismaService, 'appSetting'>): Promise<CameraConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: CAMERA_SETTING_KEY } });
  const base = structuredClone(DEFAULT_CAMERA_CONFIG);
  if (!row || typeof row.value !== 'object' || row.value === null) return base;
  const parsed = CameraConfigInput.safeParse({ ...base, ...(row.value as Record<string, unknown>) });
  return parsed.success ? parsed.data : base;
}
