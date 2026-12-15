// GD-22d (docs/57 mục 6.2; data/gia-lap/gd22d-camera-du-an.json): camera GIẢ LẬP cho các dự án GLC đang thi công của bộ công ty, để mục
// Camera của dự án không còn "Dự án chưa có camera" khi trình diễn. Dùng lại bộ nạp camera M24-8b (`loadCameraWeek`): mỗi dự án một máy
// phân tích, ba camera (toàn cảnh, cổng, máy), vùng, lịch chụp, sự kiện một tuần gửi qua cổng /api/camera-ingest có ký HMAC như máy
// thật, ảnh minh chứng JPEG giả lập (fake-site-photos.ts), đối chiếu từng ngày.
// Hồ sơ pháp lý camera của dự án (PL-44, PL-70 — CHUA-DOI-CHIEU với mẫu của pháp chế 368) điền ĐỦ: ngày đánh giá tác động kèm tệp hồ sơ
// giả lập, ngày thông báo người lao động, quy chế, xác nhận biển báo — khác dự án GL-CAU-01 của M24-8b cố ý dở dang để thấy cảnh báo vàng.
// Không ghi thẳng cơ sở dữ liệu; không camera thật, khuôn mặt, danh tính, biển số, địa chỉ luồng hay mật khẩu đầu ghi; bí mật máy phân
// tích chỉ nằm trong bộ nhớ của lần nạp, không in ra.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchSender, loadCameraWeek, type CameraSeedResult } from './fake-camera-loader.js';
import { resolveDate, type ApiClient } from './fake-data-loader.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const here = dirname(fileURLToPath(import.meta.url));

/** Tệp bộ camera dự án. SEED_CAMERA_DU_AN_FILE để trỏ nơi khác. */
export function projectCameraFile(): string {
  return process.env.SEED_CAMERA_DU_AN_FILE ?? resolve(here, '../../../../data/gia-lap/gd22d-camera-du-an.json');
}

let cached: { file: string; data: Json } | null = null;
export function projectCameraData(): Json {
  const file = projectCameraFile();
  if (!cached || cached.file !== file) cached = { file, data: JSON.parse(readFileSync(file, 'utf8')) };
  return cached.data;
}

/** Dự án của bộ công ty có camera giả lập (theo thứ tự trong tệp camera, chỉ dự án có trong bộ đang nạp). */
export function cameraProjects(data: Json): Json[] {
  const codes: string[] = projectCameraData().duAn ?? [];
  const inSet = new Map((data.duAn as Json[]).map((p) => [p.ma, p]));
  return codes.filter((c) => inSet.has(c)).map((c) => inSet.get(c));
}

/** Hậu tố mã camera hợp lệ (mã camera chỉ gồm chữ không dấu, số, gạch). Lệnh nạp thật để trống. */
export function cameraSuffix(sfx: string): string {
  return sfx.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase();
}

/**
 * Bộ camera của một dự án theo mẫu trong tệp: mã máy phân tích, camera ghép mã dự án; tên có "(giả lập)"; số người, số xe tải tăng nhẹ
 * theo thứ tự dự án (`index`) để các dự án không giống hệt nhau. eventKey = `GL-CAM-<mã dự án><hậu tố>-<ngày>-<khóa>`.
 */
export function projectCameraSpec(code: string, index: number, sfx: string): Json {
  const t = projectCameraData();
  const s = cameraSuffix(sfx);
  const bump = (e: Json): Json => {
    const soLieu = { ...e.soLieu };
    if (e.loai === 'DEM_NGUOI' && typeof soLieu.soNguoi === 'number' && soLieu.soNguoi > 1) soLieu.soNguoi += 2 * index;
    if (e.loai === 'XE_QUA_VACH' && soLieu.loaiXe === 'XE_TAI_BEN') soLieu.soLuong += index % 2;
    return { ...e, soLieu };
  };
  return {
    tienTo: `GL-CAM-${code}${s}`,
    mayPhanTich: { ...t.mayPhanTich, ma: `MAY-${code}${s}`, ten: `${t.mayPhanTich.ten} ${code} (giả lập)` },
    camera: (t.camera as Json[]).map((c) => ({ ...c, ma: `CAM-${code}-${c.duoi}${s}`, ten: `${c.ten} ${code} (giả lập)` })),
    vung: (t.vung as Json[]).map((z) => ({ ...z, ten: `${z.ten} (giả lập)` })),
    lichChup: t.lichChup,
    nhip: t.nhip,
    tuan: {
      soNgay: t.tuan.soNgay,
      mauNgay: (t.tuan.mauNgay as Json[]).map(bump),
      bienDong: (t.tuan.bienDong as Json[]).map((b) => ({ ...b, them: (b.them ?? []).map(bump) })),
    },
  };
}

export interface ProjectCameraResult {
  camera: CameraSeedResult;
  phapLyId: string | null;
}

/**
 * Nạp camera giả lập cho một dự án. Máy phân tích của dự án đã có thì `camera.boQua` (lệnh nạp coi là dở dang, không làm lại).
 * `tamNangNhanTre`: lệnh nạp thật tạm nâng "nhận trễ" của cổng nhận đủ cả tuần rồi trả lại như cũ (như M24-8b); bài kiểm thử không đổi
 * cấu hình dùng chung mà chỉ gửi những ngày còn trong cửa sổ (`tuLech`).
 */
export async function loadProjectCamera(
  api: ApiClient,
  ctx: { now: Date; adminToken: string; code: string; index: number; projectId: string; sfx: string; origin: string; tamNangNhanTre: boolean; tuLech?: number; nghiMs?: number },
): Promise<ProjectCameraResult> {
  const spec = projectCameraSpec(ctx.code, ctx.index, ctx.sfx);
  const camera = await loadCameraWeek(api, {
    now: ctx.now, duAnId: ctx.projectId, adminToken: ctx.adminToken, suffix: '', send: fetchSender(ctx.origin), tamNangNhanTre: ctx.tamNangNhanTre,
    ...(ctx.tuLech !== undefined ? { tuLech: ctx.tuLech } : {}), ...(ctx.nghiMs !== undefined ? { nghiMs: ctx.nghiMs } : {}),
  }, spec);
  if (camera.boQua) return { camera, phapLyId: null };

  // PL-44, PL-70 (CHUA-DOI-CHIEU): hồ sơ pháp lý camera của dự án đủ để không còn cảnh báo — ngày đánh giá tác động kèm tệp hồ sơ giả
  // lập, ngày thông báo người lao động, quy chế, xác nhận đã đặt biển báo.
  const legal = projectCameraData().phapLy;
  const saved = await api.call('PUT', `/camera/phap-ly/${ctx.projectId}`, {
    ngayDanhGiaTacDong: resolveDate(legal.ngayDanhGiaTacDong, ctx.now),
    ngayThongBao: resolveDate(legal.ngayThongBao, ctx.now),
    quyChe: legal.quyChe,
    daCoBienBao: legal.daCoBienBao,
    ghiChu: legal.ghiChu,
  }, ctx.adminToken);
  if (api.upload) {
    await api.upload('/tep', { doiTuong: 'CameraLegalDpia', doiTuongId: saved.hoSoId }, {
      name: `danh-gia-tac-dong-camera-${ctx.code}.txt`,
      type: 'text/plain',
      content: `${legal.tepDanhGia}\nTÀI LIỆU GIẢ LẬP — không phải hồ sơ thật của 368. Dự án ${ctx.code}.\n`,
    }, ctx.adminToken);
  }
  return { camera, phapLyId: saved.hoSoId };
}
