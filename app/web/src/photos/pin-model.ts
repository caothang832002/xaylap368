// SX-1 (docs/73): kiểu dữ liệu, nhãn tiếng Việt và hàm thuần cho ghim lỗi an toàn, vệ sinh, chất lượng trên ảnh 360.
import type { Tone } from '../components/ui';

export const PIN_360_KINDS = ['AN_TOAN', 'VE_SINH', 'CHAT_LUONG'] as const;
export type Pin360Kind = (typeof PIN_360_KINDS)[number];

export const PIN_360_KIND_LABELS: Record<Pin360Kind, string> = {
  AN_TOAN: 'An toàn',
  VE_SINH: 'Vệ sinh',
  CHAT_LUONG: 'Chất lượng',
};

export const PIN_360_SHORT_LABELS: Record<Pin360Kind, string> = {
  AN_TOAN: 'AT',
  VE_SINH: 'VS',
  CHAT_LUONG: 'CL',
};

export const PIN_360_KIND_TONE: Record<Pin360Kind, Tone> = {
  AN_TOAN: 'loi',
  VE_SINH: 'cho',
  CHAT_LUONG: 'tin',
};

export interface Photo360Shot {
  id: string;
  duAnId: string;
  banVeId: string;
  phienBanId: string;
  xPhanVan: number;
  yPhanVan: number;
  diem: string;
  ngay: string;
  tep: string;
  canhBaoTyLe: string | null;
  ghiChu: string | null;
  soGhim?: number;
  soGhimMo?: number;
}

export interface Photo360Board {
  anh: Photo360Shot[];
  diem: { ten: string; anh: Photo360Shot[] }[];
}

export interface Photo360Ticket {
  id: string;
  so: string;
  loai: string;
  mucDo: string;
  tieuDe: string;
  moTa: string | null;
  viTri: string;
  hangMucId: string | null;
  nguoiChiuTrachNhiem: string;
  doiTacChiuTrachNhiemId: string | null;
  hanSua: string;
  trangThai: string;
  quaHan: boolean;
  soNgayQuaHan: number;
  soAnh: number;
  soAnhSauSua: number;
  ghiChuSua: string | null;
  nguoiSua: string | null;
  suaLuc: string | null;
  lyDoTraLai: string | null;
  soLanTraLai: number;
  ghiChuDong: string | null;
  nguoiDong: string | null;
  dongLuc: string | null;
  lyDoHuy: string | null;
  nguoiMoId: string | null;
  nguoiMo: string | null;
  nguoiMoKhongTuDong: boolean;
}

export interface Photo360Pin {
  id: string;
  duAnId: string;
  anh360Id: string;
  diem: string;
  ngayAnh: string;
  xPhanVan: number;
  yPhanVan: number;
  gocNgangDo: number;
  gocDocDo: number;
  loai: Pin360Kind;
  ghiChu: string | null;
  nguoiXuLyId: string | null;
  nguoiXuLy: string | null;
  nguoiTaoId: string | null;
  nguoiTao: string | null;
  taoLuc: string;
  phieu: Photo360Ticket;
}

export interface Photo360PinBoard {
  tong: number;
  dangMo: number;
  daSua: number;
  daDong: number;
  quaHan: number;
  ghim: Photo360Pin[];
}

export interface Photo360Assignee {
  id: string;
  hoTen: string;
}

export interface CreatePin360Form {
  loai: Pin360Kind | '';
  mucDo: string;
  tieuDe: string;
  moTa: string;
  viTri: string;
  hangMucId: string;
  nguoiXuLyId: string;
  nguoiChiuTrachNhiem: string;
  hanSua: string;
  ghiChu: string;
}

export const EMPTY_PIN_360_FORM: CreatePin360Form = {
  loai: 'AN_TOAN',
  mucDo: 'TRUNG_BINH',
  tieuDe: '',
  moTa: '',
  viTri: '',
  hangMucId: '',
  nguoiXuLyId: '',
  nguoiChiuTrachNhiem: '',
  hanSua: '',
  ghiChu: '',
};

const round1 = (value: number) => Math.round(value * 10) / 10;

export function clampBp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(10_000, Math.round(value)));
}

/** Đổi phần vạn trên ảnh equirectangular sang góc nhìn ngang (-180..180°) và dọc (-90..90°). */
export function bpToSphericalDeg(xPhanVan: number, yPhanVan: number): { gocNgangDo: number; gocDocDo: number } {
  const x = clampBp(xPhanVan);
  const y = clampBp(yPhanVan);
  return {
    gocNgangDo: round1((x / 10_000 - 0.5) * 360),
    gocDocDo: round1((0.5 - y / 10_000) * 180),
  };
}

/** Chuyển vị trí phần vạn sang điểm trên mặt cầu bán kính R (khớp SphereGeometry đã lật scale(-1, 1, 1)). */
export function bpToSpherePoint(xPhanVan: number, yPhanVan: number, radius = 500): { x: number; y: number; z: number } {
  const u = clampBp(xPhanVan) / 10_000;
  const v = clampBp(yPhanVan) / 10_000;
  const phi = u * Math.PI * 2;
  const theta = v * Math.PI;
  return {
    x: radius * Math.cos(phi) * Math.sin(theta),
    y: radius * Math.cos(theta),
    z: radius * Math.sin(phi) * Math.sin(theta),
  };
}

/** Kiểm tra dữ liệu trước khi gửi tạo ghim lỗi và phiếu khắc phục. Máy chủ vẫn kiểm tra lại toàn bộ. */
export function toPin360Payload(form: CreatePin360Form, coords: { xPhanVan: number; yPhanVan: number }) {
  if (!form.loai) throw new Error('Cần chọn loại lỗi (an toàn, vệ sinh hoặc chất lượng).');
  if (!form.mucDo) throw new Error('Cần chọn mức độ lỗi.');
  if (!form.tieuDe.trim()) throw new Error('Cần ghi tiêu đề lỗi cần khắc phục.');
  if (!form.nguoiXuLyId && !form.nguoiChiuTrachNhiem.trim()) {
    throw new Error('Cần chọn người xử lý hoặc ghi người/đơn vị chịu trách nhiệm khắc phục.');
  }
  if (!form.hanSua) throw new Error('Cần chọn hạn khắc phục.');
  return {
    xPhanVan: clampBp(coords.xPhanVan),
    yPhanVan: clampBp(coords.yPhanVan),
    loai: form.loai,
    mucDo: form.mucDo,
    tieuDe: form.tieuDe.trim(),
    moTa: form.moTa.trim() || null,
    viTri: form.viTri.trim() || undefined,
    hangMucId: form.hangMucId || null,
    nguoiXuLyId: form.nguoiXuLyId || null,
    nguoiChiuTrachNhiem: form.nguoiChiuTrachNhiem.trim() || undefined,
    hanSua: form.hanSua,
    ghiChu: form.ghiChu.trim() || null,
  };
}

export function pinMarkerClass(pin: Pick<Photo360Pin, 'loai' | 'phieu'>, selected: boolean): string {
  const status = pin.phieu.trangThai;
  const base =
    status === 'DONG' || status === 'HUY'
      ? 'p360-ghim-dong'
      : pin.loai === 'AN_TOAN'
        ? 'p360-ghim-an-toan'
        : pin.loai === 'VE_SINH'
          ? 'p360-ghim-ve-sinh'
          : 'p360-ghim-chat-luong';
  return `p360-ghim ${base}${selected ? ' p360-ghim-chon' : ''}`;
}

/** GY-0047 (GY-0028): hướng nhìn ra độ (ngang -180..180, dọc -90..90), làm tròn độ. Cùng một hướng thì cùng chữ ở cả hai bộ xem. */
export function directionText(view: { yaw: number; pitch: number }): string {
  const deg = (rad: number) => Math.round((rad * 180) / Math.PI);
  let yaw = deg(view.yaw) % 360;
  if (yaw > 180) yaw -= 360;
  if (yaw <= -180) yaw += 360;
  const pitch = deg(view.pitch);
  return `Hướng nhìn: ngang ${yaw === 0 ? 0 : yaw}°, dọc ${pitch === 0 ? 0 : pitch}°`;
}
