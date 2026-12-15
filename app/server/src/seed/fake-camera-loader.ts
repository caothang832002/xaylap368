// M24-8b (docs/57 mục 6.2, 7 số 15; data/gia-lap/m24-camera-tuan.json): nạp dữ liệu GIẢ của phân tích camera cho dự án giả lập, QUA API:
// - tài khoản quản trị (CAMERA_CAU_HINH): máy phân tích (bí mật hiện một lần, chỉ giữ trong bộ nhớ của lần nạp), bốn camera, thời kỳ thuộc
//   dự án phủ cả tuần, vùng (vùng cấm, vùng bỏ qua, vạch cổng, vùng làm việc, chỗ máy đứng), lịch chụp, hồ sơ pháp lý dự án dở dang
//   (PL-44, PL-70 — chỉ cảnh báo vàng, không chặn);
// - máy phân tích giả: nhịp, rồi KỊCH BẢN SỰ KIỆN MỘT TUẦN gửi qua cổng /api/camera-ingest/* có ký HMAC như máy thật (mỗi ngày một lô),
//   rồi ảnh minh chứng; sau đó chạy đối chiếu từng ngày và lấy ảnh tiến độ gần nhất làm ảnh mẫu để vẽ vùng.
// Cổng nhận chỉ nhận sự kiện trễ tối đa `camera.nhanTreGio` giờ (mặc định 72). Lệnh nạp thật TẠM nâng giá trị này đủ cho cả tuần rồi trả
// lại giá trị cũ (tamNangNhanTre); bài kiểm thử không đổi cấu hình dùng chung mà chỉ nạp những ngày còn trong cửa sổ.
// Không ghi thẳng cơ sở dữ liệu, không bật quy tắc pháp lý nào. Không có người thật, biển số, khuôn mặt, địa chỉ luồng hay mật khẩu đầu ghi.
import { signedRequest, type SignedRequest } from '../camera/camera-simulator.js';
import { cameraPhotoKind, fakeSitePhoto } from './fake-site-photos.js';
import { HEADER_EVENT_KEY, MAX_BATCH_EVENTS } from '../camera/camera-signing.js';
import type { ApiClient } from './fake-data-loader.js';
import { resolveDate } from './fake-data-loader.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface WeekEventSpec {
  khoa: string;
  camera: string;
  vung?: string;
  loai: string;
  gio: string;
  keoDaiPhut?: number;
  soLieu: Record<string, unknown>;
  doTinCayBp?: number;
  anh?: boolean;
}

export interface WeekSpec {
  soNgay: number;
  mauNgay: WeekEventSpec[];
  bienDong?: { ngay: number; bo?: string[]; them?: WeekEventSpec[] }[];
}

export interface ZoneRef {
  zoneKey: string;
  phienBan: number;
}

export interface WeekDay {
  /** Ngày giờ Việt Nam, YYYY-MM-DD. */
  ngay: string;
  /** Số ngày so với ngày nạp (0 = hôm nay, -6 = sáu ngày trước). */
  lech: number;
  suKien: Record<string, unknown>[];
  /** eventKey của các sự kiện có ảnh minh chứng. */
  anh: string[];
}

const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;

/** Ngày giờ Việt Nam của một thời điểm. */
export const vnDate = (at: Date): string => new Date(at.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** Giờ "HH:MM" của ngày `day` theo giờ Việt Nam → thời điểm UTC. */
export const vnInstant = (day: string, clock: string): Date => new Date(`${day}T${clock}:00+07:00`);

/**
 * Trải kịch bản một tuần thành các lô sự kiện theo ngày (cũ trước). Ngày `lech` gồm mẫu ngày, bỏ các khóa trong `bo`, thêm các sự kiện
 * trong `them`. eventKey = tiền tố + ngày + khóa nên nạp lại không tạo trùng. Sự kiện chưa kết thúc tại `now` (giờ sau của hôm nay)
 * không gửi. `tuLech` giới hạn ngày cũ nhất (bài kiểm thử dùng để chỉ gửi những ngày còn trong cửa sổ nhận trễ).
 */
export function expandCameraWeek(
  spec: { tienTo: string; tuan: WeekSpec },
  cameraCode: (khoa: string) => string,
  zoneOf: (khoa: string) => ZoneRef | null,
  now: Date,
  opts: { tuLech?: number } = {},
): WeekDay[] {
  const today = vnDate(now);
  const first = Math.max(-(spec.tuan.soNgay - 1), opts.tuLech ?? -Infinity);
  const out: WeekDay[] = [];
  for (let lech = first; lech <= 0; lech++) {
    const ngay = addDays(today, lech);
    const change = spec.tuan.bienDong?.find((b) => b.ngay === lech);
    const drop = new Set(change?.bo ?? []);
    const events = [...spec.tuan.mauNgay.filter((e) => !drop.has(e.khoa)), ...(change?.them ?? [])].sort((a, b) => a.gio.localeCompare(b.gio) || a.khoa.localeCompare(b.khoa));
    const suKien: Record<string, unknown>[] = [];
    const anh: string[] = [];
    for (const e of events) {
      const start = vnInstant(ngay, e.gio);
      const end = new Date(start.getTime() + (e.keoDaiPhut ?? 0) * 60_000);
      if (end.getTime() > now.getTime()) continue;
      const eventKey = `${spec.tienTo}-${ngay}-${e.khoa}`;
      const zone = e.vung ? zoneOf(e.vung) : null;
      if (e.vung && !zone) throw new Error(`Kịch bản camera dùng vùng "${e.vung}" chưa khai.`);
      suKien.push({
        eventKey,
        maCamera: cameraCode(e.camera),
        loai: e.loai,
        batDau: start.toISOString(),
        ketThuc: end.toISOString(),
        ...(zone ? { vung: zone } : {}),
        soLieu: e.soLieu,
        ...(e.doTinCayBp !== undefined ? { doTinCayBp: e.doTinCayBp } : {}),
        moHinh: { ten: 'gia-lap', phienBan: '0.1' },
        nguon: 'GIA_LAP',
      });
      if (e.anh) anh.push(eventKey);
    }
    out.push({ ngay, lech, suKien, anh });
  }
  return out;
}

/** Số giờ nhận trễ cần để cổng nhận đủ `soNgay` ngày (tính từ đầu ngày cũ nhất theo giờ Việt Nam, thêm 1 giờ dư). */
export function lateHoursNeeded(soNgay: number, now: Date): number {
  const oldest = vnInstant(addDays(vnDate(now), -(soNgay - 1)), '00:00');
  return Math.ceil((now.getTime() - oldest.getTime()) / 3_600_000) + 1;
}

export interface CameraSeedContext {
  /** Thời điểm nạp (ngày 0 của kịch bản là ngày giờ Việt Nam của thời điểm này). */
  now: Date;
  duAnId: string;
  adminToken: string;
  /** Hậu tố mã (bài kiểm thử dùng để không trùng giữa các lần chạy); lệnh nạp thật để trống. */
  suffix: string;
  /** Gửi một yêu cầu đã ký tới cổng nhận (đường dẫn trong yêu cầu đã gồm tiền tố /api). */
  send: (request: SignedRequest) => Promise<{ status: number; body: Json }>;
  /** Lệnh nạp thật: true — tạm nâng camera.nhanTreGio rồi trả lại. Bài kiểm thử: false. */
  tamNangNhanTre: boolean;
  /** Chỉ gửi từ ngày này (số âm so với hôm nay); mặc định cả tuần. */
  tuLech?: number;
  /** Nghỉ giữa các yêu cầu tới cổng nhận để không vượt giới hạn tần suất (mặc định 60 ms). */
  nghiMs?: number;
  /** Tiền tố đường dẫn cổng nhận (mặc định /api/camera-ingest). */
  base?: string;
}

export interface CameraSeedResult {
  boQua: boolean;
  lyDoBoQua?: string;
  mayPhanTichId: string | null;
  cameraIds: Record<string, string>;
  vung: Record<string, ZoneRef & { id: string }>;
  ngay: string[];
  suKienNhanMoi: number;
  suKienDaCo: number;
  loi: { ngay: string; eventKey: string | null; loi: string }[];
  anhNhan: number;
  doiChieu: number;
  anhMauIds: Record<string, string>;
  phapLyId: string | null;
  nhanTreGio: { truoc: number; trongLucNap: number } | null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function loadCameraWeek(api: ApiClient, ctx: CameraSeedContext, spec: Json): Promise<CameraSeedResult> {
  const call = (method: string, path: string, body?: unknown) => api.call(method, path, body ?? {}, ctx.adminToken);
  const sfx = ctx.suffix;
  const base = ctx.base ?? '/api/camera-ingest';
  const pause = ctx.nghiMs ?? 60;
  const empty: CameraSeedResult = {
    boQua: true, mayPhanTichId: null, cameraIds: {}, vung: {}, ngay: [], suKienNhanMoi: 0, suKienDaCo: 0, loi: [], anhNhan: 0, doiChieu: 0, anhMauIds: {}, phapLyId: null, nhanTreGio: null,
  };
  const analyzerCode = `${spec.mayPhanTich.ma}${sfx}`;
  const existing = (await call('GET', '/camera/may-phan-tich')) as { ma: string }[];
  if (existing.some((a) => a.ma === analyzerCode)) return { ...empty, lyDoBoQua: `Máy phân tích ${analyzerCode} đã có.` };

  // 1. Máy phân tích: bí mật chỉ có trong phản hồi tạo; giữ trong bộ nhớ để ký yêu cầu của lần nạp này, không in ra, không ghi tệp.
  const analyzer = await call('POST', '/camera/may-phan-tich', { ma: analyzerCode, ten: spec.mayPhanTich.ten, noiDat: spec.mayPhanTich.noiDat, ghiChu: spec.mayPhanTich.ghiChu, khaNang: spec.mayPhanTich.khaNang });
  const secret: string = analyzer.biMat;

  // 2. Camera, thời kỳ thuộc dự án (từ trước ngày cũ nhất của kịch bản, đang dùng), vùng, lịch chụp.
  const today = vnDate(ctx.now);
  const cameraIds: Record<string, string> = {};
  const codeOf: Record<string, string> = {};
  for (const c of spec.camera) {
    codeOf[c.khoa] = `${c.ma}${sfx}`;
    const created = await call('POST', '/camera/camera', {
      ma: codeOf[c.khoa], ten: c.ten, mayPhanTichId: analyzer.id, soKenh: c.soKenh, viTri: c.viTri, mucDich: c.mucDich, ...(c.phuToanBoKhuLamViec !== undefined ? { phuToanBoKhuLamViec: c.phuToanBoKhuLamViec } : {}),
    });
    cameraIds[c.khoa] = created.id;
    await call('POST', `/camera/camera/${created.id}/thoi-ky`, { duAnId: ctx.duAnId, tuNgay: addDays(today, -spec.tuan.soNgay) });
  }
  const pickCamera = (khoa: string) => {
    if (!cameraIds[khoa]) throw new Error(`Bộ dữ liệu camera giả lập chưa khai camera "${khoa}".`);
    return cameraIds[khoa];
  };
  const zones: Record<string, ZoneRef & { id: string }> = {};
  for (const z of spec.vung) {
    const created = await call('POST', `/camera/camera/${pickCamera(z.camera)}/vung`, {
      ten: z.ten, loai: z.loai, hinhHoc: { diem: z.diem.map(([x, y]: [number, number]) => ({ x, y })), ...(z.chieuVao ? { chieuVao: z.chieuVao } : {}) },
      ...(z.loaiXe ? { loaiXe: z.loaiXe } : {}), ...(z.loaiMay ? { loaiMay: z.loaiMay } : {}), ...(z.khungGio ? { khungGio: z.khungGio } : {}),
    });
    zones[z.khoa] = { id: created.id, zoneKey: created.vungKhoa, phienBan: created.phienBan };
  }
  for (const s of spec.lichChup) await call('PUT', `/camera/camera/${pickCamera(s.camera)}/lich-chup`, { gio: s.gio, ...(s.thu ? { thu: s.thu } : {}), goiYNhatKy: s.goiYNhatKy });

  // 3. Hồ sơ pháp lý dự án cố ý dở dang (PL-44, PL-70): chỉ cảnh báo vàng.
  let phapLyId: string | null = null;
  if (spec.phapLy) {
    const legal = await call('PUT', `/camera/phap-ly/${ctx.duAnId}`, {
      ...(spec.phapLy.ngayThongBao ? { ngayThongBao: resolveDate(spec.phapLy.ngayThongBao, ctx.now) } : {}),
      daCoBienBao: spec.phapLy.daCoBienBao ?? false,
      ...(spec.phapLy.ghiChu ? { ghiChu: spec.phapLy.ghiChu } : {}),
    });
    phapLyId = legal.hoSoId;
  }

  // 4. Cửa sổ nhận trễ: lệnh nạp thật tạm nâng đủ cho cả tuần, xong trả lại.
  let restore: Json | null = null;
  let window: CameraSeedResult['nhanTreGio'] = null;
  if (ctx.tamNangNhanTre && ctx.tuLech === undefined) {
    const { macDinh: _defaults, ...config } = await call('GET', '/camera/cau-hinh');
    const need = Math.min(720, lateHoursNeeded(spec.tuan.soNgay, ctx.now));
    if (config.nhanTreGio < need) {
      restore = config;
      await call('PUT', '/camera/cau-hinh', { ...config, nhanTreGio: need });
      window = { truoc: config.nhanTreGio, trongLucNap: need };
    }
  }

  const result: CameraSeedResult = { ...empty, boQua: false, mayPhanTichId: analyzer.id, cameraIds, vung: zones, phapLyId, nhanTreGio: window };
  try {
    const sendSigned = async (method: 'GET' | 'POST', path: string, body: Buffer | string, contentType: string | null, extra: Record<string, string> = {}) => {
      // Ký ngay lúc gửi: dấu thời gian phải trong 5 phút của giờ máy chủ. Gặp giới hạn tần suất (429) thì chờ rồi ký lại, gửi lại.
      for (let attempt = 0; ; attempt++) {
        if (pause) await sleep(pause);
        const res = await ctx.send(signedRequest(secret, analyzerCode, method, path, body, contentType, new Date(), extra));
        if (res.status !== 429 || attempt >= 5) return res;
        await sleep(1000);
      }
    };
    // Nhịp: báo mọi camera có tín hiệu.
    const hb = JSON.stringify({
      guiLuc: new Date().toISOString(),
      phienBanGoi: spec.nhip?.phienBanGoi,
      cameras: Object.values(codeOf).map((maCamera) => ({ maCamera, coTinHieu: true, fps: 5 })),
      tai: spec.nhip?.tai ?? { cpuPct: 0, diaPct: 0 },
      suKienDangCho: spec.nhip?.suKienDangCho ?? 0,
    });
    const beat = await sendSigned('POST', `${base}/heartbeat`, hb, 'application/json');
    if (beat.status >= 300) throw new Error(`Gửi nhịp máy phân tích giả lập lỗi ${beat.status}: ${JSON.stringify(beat.body)}`);

    const days = expandCameraWeek(spec, (k) => codeOf[k] ?? k, (k) => (zones[k] ? { zoneKey: zones[k].zoneKey, phienBan: zones[k].phienBan } : null), ctx.now, { tuLech: ctx.tuLech });
    for (const day of days) {
      result.ngay.push(day.ngay);
      for (let i = 0; i < day.suKien.length; i += MAX_BATCH_EVENTS) {
        const batch = day.suKien.slice(i, i + MAX_BATCH_EVENTS);
        const res = await sendSigned('POST', `${base}/events`, JSON.stringify({ guiLuc: new Date().toISOString(), suKien: batch }), 'application/json');
        if (res.status >= 300) throw new Error(`Gửi lô sự kiện ngày ${day.ngay} lỗi ${res.status}: ${JSON.stringify(res.body)}`);
        result.suKienNhanMoi += res.body.nhanMoi;
        result.suKienDaCo += res.body.daCo;
        for (const l of res.body.loi ?? []) result.loi.push({ ngay: day.ngay, eventKey: l.eventKey, loi: l.loi });
      }
      for (const key of day.anh) {
        // GD-21: ảnh minh chứng giống ảnh camera thật theo loại camera (toàn cảnh, cổng, bãi, máy), có nhãn ẢNH GIẢ LẬP – AI.
        // Chọn theo khóa sự kiện: bước thay ảnh cũ ở lệnh nạp chọn cùng ảnh, nên gửi lại thì cổng nhận coi là ảnh đã có.
        const shot = fakeSitePhoto(cameraPhotoKind(key), key, `Camera ${key}`);
        const res = await sendSigned('POST', `${base}/snapshots`, shot.content, shot.type, { [HEADER_EVENT_KEY]: key });
        if (res.status >= 300) result.loi.push({ ngay: day.ngay, eventKey: key, loi: `Ảnh: ${res.status} ${JSON.stringify(res.body)}` });
        else result.anhNhan++;
      }
    }

    // 5. Đối chiếu từng ngày đã gửi (tiến trình 21:00 cũng chạy, đây chỉ để thấy ngay sau khi nạp).
    for (const ngay of result.ngay) {
      result.doiChieu += ((await call('POST', '/camera/doi-chieu/chay', { duAnId: ctx.duAnId, ngay })) as { soDong: number }).soDong;
    }
    // 6. Ảnh mẫu để vẽ vùng: ảnh tiến độ gần nhất của từng camera.
    for (const [khoa, id] of Object.entries(cameraIds)) {
      try {
        result.anhMauIds[khoa] = (await call('POST', `/camera/camera/${id}/anh-mau-moi-nhat`)).anhMauId;
      } catch {
        // Camera chưa có ảnh tiến độ (ví dụ chỉ nạp vài giờ đầu ngày): bỏ qua, người cấu hình lấy sau.
      }
    }
  } finally {
    if (restore) await call('PUT', '/camera/cau-hinh', restore);
  }
  return result;
}

/** Gửi yêu cầu đã ký bằng fetch tới máy chủ đang chạy (lệnh nạp). */
export function fetchSender(origin: string): CameraSeedContext['send'] {
  return async (request) => {
    const response = await fetch(`${origin}${request.path}`, { method: request.method, headers: request.headers, body: request.method === 'GET' ? undefined : new Uint8Array(request.body) });
    const text = await response.text();
    let body: Json = text;
    try {
      body = JSON.parse(text);
    } catch {
      // giữ chữ
    }
    return { status: response.status, body };
  };
}
