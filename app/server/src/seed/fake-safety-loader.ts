// M23-10b (docs/56 mục 3.6, 6.1; data/gia-lap/m23-an-toan.json): nạp dữ liệu GIẢ LẬP phần huấn luyện và thẻ an toàn cho dự án giả lập, QUA API
// bằng đúng vai trò từng bước:
// - tài khoản quản trị: tạo tài khoản cán bộ an toàn giả lập (vai trò CAN_BO_AN_TOAN toàn công ty);
// - cán bộ an toàn: nhóm đối tượng "Nhóm thử A/B (giả lập)", loại việc nguy hiểm, chủ đề nội quy, yêu cầu huấn luyện (ví dụ, CHUA-DOI-CHIEU —
//   không phải danh mục theo quy định), xếp nhóm cho công nhân, thẻ an toàn (một thẻ sắp hết hạn), cấp mã QR, một buổi họp đầu ca có phổ biến
//   nội quy (sinh TrainingAttendance của khóa phổ biến nội quy dự án).
// Cần công nhân giả lập GL-CN-xx của bộ toàn chuỗi (phần nhân công – máy) đã được điều động về dự án. Tài khoản cán bộ an toàn giả lập đã có
// thì bỏ qua cả bộ. Không ghi thẳng cơ sở dữ liệu, không bật quy tắc pháp lý nào (PL-67 vẫn CANH_BAO, CHUA-DOI-CHIEU).
import type { ApiClient } from './fake-data-loader.js';
import { resolveDate } from './fake-data-loader.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface SafetySeedContext {
  today: Date;
  duAnId: string;
  /** Hậu tố mã và tên đăng nhập (bài kiểm thử dùng để không trùng giữa các lần chạy); lệnh nạp thật để trống. */
  suffix: string;
  password: string;
  adminToken: string;
  /** Tìm công nhân theo mã (đã gồm hậu tố). */
  workerByCode: (code: string) => Promise<{ id: string } | null>;
}

export interface SafetySeedResult {
  boQua: boolean;
  lyDoBoQua: string | null;
  taiKhoan: Record<string, string>;
  nhom: Record<string, string>;
  loaiViec: Record<string, string>;
  yeuCauIds: string[];
  theIds: Record<string, string>;
  soMaQr: number;
  hopDauCaId: string | null;
  congNhanThieu: string[];
}

export async function loadSafetyTraining(api: ApiClient, ctx: SafetySeedContext, spec: Json): Promise<SafetySeedResult> {
  const sfx = ctx.suffix;
  const call = (token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? {}, token);
  const day = (v: string) => resolveDate(v, ctx.today);
  const result: SafetySeedResult = { boQua: false, lyDoBoQua: null, taiKhoan: {}, nhom: {}, loaiViec: {}, yeuCauIds: [], theIds: {}, soMaQr: 0, hopDauCaId: null, congNhanThieu: [] };

  // 0. Đã nạp (tài khoản cán bộ an toàn giả lập đã có) thì bỏ qua cả bộ.
  const username = `${spec.nguoiDung.tenDangNhap}${sfx}`;
  const users = (await call(ctx.adminToken, 'GET', '/nguoi-dung')) as { username: string }[];
  if (users.some((u) => u.username.toLowerCase() === username.toLowerCase())) return { ...result, boQua: true, lyDoBoQua: `Tài khoản ${username} đã có.` };

  // 0b. Công nhân giả lập phải có sẵn (bộ toàn chuỗi, phần nhân công – máy).
  const codes = [...new Set<string>([...spec.hoSo.map((h: Json) => h.congNhan), ...spec.the.map((t: Json) => t.congNhan), ...spec.hopDauCa.nguoiDu])];
  const workers: Record<string, string> = {};
  for (const code of codes) {
    const w = await ctx.workerByCode(`${code}${sfx}`);
    if (!w) return { ...result, boQua: true, lyDoBoQua: `Chưa có công nhân giả lập ${code}${sfx} (cần bộ toàn chuỗi, phần nhân công – máy).` };
    workers[code] = w.id;
  }

  // 1. Tài khoản cán bộ an toàn giả lập (toàn công ty).
  const created = await call(ctx.adminToken, 'POST', '/nguoi-dung', { tenDangNhap: username, hoTen: spec.nguoiDung.hoTen, matKhau: ctx.password });
  await call(ctx.adminToken, 'POST', `/nguoi-dung/${created.id}/vai-tro`, { vaiTro: spec.nguoiDung.vaiTro, duAnId: null });
  const officer = await api.login(username, ctx.password);
  result.taiKhoan[spec.nguoiDung.vaiTro] = username;

  // 2. Danh mục ví dụ: nhóm đối tượng, loại việc nguy hiểm, chủ đề (mã đã có thì dùng lại).
  const existingGroups = (await call(officer, 'GET', '/an-toan/nhom-huan-luyen')) as { danhSach: { id: string; ma: string }[] };
  for (const g of spec.nhomDoiTuong) {
    const ma = `${g.ma}${sfx}`;
    result.nhom[g.khoa] = existingGroups.danhSach.find((x) => x.ma === ma)?.id ?? (await call(officer, 'POST', '/an-toan/nhom-huan-luyen', { ma, ten: g.ten, ghiChu: g.ghiChu ?? null })).id;
  }
  const existingTypes = (await call(officer, 'GET', '/an-toan/loai-viec-nguy-hiem')) as { id: string; ma: string }[];
  for (const w of spec.loaiViecNguyHiem) {
    const ma = `${w.ma}${sfx}`;
    result.loaiViec[w.khoa] = existingTypes.find((x) => x.ma === ma)?.id
      ?? (await call(officer, 'POST', '/an-toan/loai-viec-nguy-hiem', { ma, ten: w.ten, loaiChungChiYeuCau: w.loaiChungChiYeuCau ?? [] })).id;
  }
  const existingTopics = (await call(officer, 'GET', '/an-toan/chu-de')) as { id: string; ma: string }[];
  const topics: Record<string, string> = {};
  for (const t of spec.chuDe) {
    const ma = `${t.ma}${sfx}`;
    topics[t.khoa] = existingTopics.find((x) => x.ma === ma)?.id ?? (await call(officer, 'POST', '/an-toan/chu-de', { ma, tieuDe: t.tieuDe, noiDung: t.noiDung })).id;
  }

  // 3. Yêu cầu huấn luyện ví dụ.
  for (const r of spec.yeuCauHuanLuyen) {
    const body = {
      ten: `${r.ten}${sfx ? ` ${sfx}` : ''}`, loaiChungChi: r.loaiChungChi, chuKyThang: r.chuKyThang ?? null, ghiChu: r.ghiChu ?? null,
      nhomId: r.nhom ? result.nhom[r.nhom] : null, loaiViecId: r.loaiViec ? result.loaiViec[r.loaiViec] : null,
    };
    result.yeuCauIds.push((await call(officer, 'POST', '/an-toan/yeu-cau-huan-luyen', body)).id);
  }

  // 4. Hồ sơ an toàn (chỉ nhóm đối tượng — không có trường sức khỏe), thẻ, mã QR.
  for (const h of spec.hoSo) await call(officer, 'PUT', '/an-toan/ho-so-nguoi-lao-dong', { congNhanId: workers[h.congNhan], nhomId: result.nhom[h.nhom] });
  for (const c of spec.the) {
    const card = await call(officer, 'POST', `/an-toan/cong-nhan/${workers[c.congNhan]}/the`, {
      loaiChungChi: c.loaiChungChi, so: `${c.so}${sfx}`, noiCap: c.noiCap ?? null, ngayCap: day(c.ngayCap), ngayHetHan: day(c.ngayHetHan), ghiChu: c.ghiChu ?? null,
    });
    result.theIds[`${c.congNhan}:${c.loaiChungChi}`] = card.id;
    if (c.maQr) {
      await call(officer, 'POST', `/an-toan/chung-chi/${card.id}/qr`);
      result.soMaQr += 1;
    }
  }

  // 5. Buổi họp đầu ca có phổ biến nội quy (ghi luôn) — sinh buổi đào tạo của khóa phổ biến nội quy dự án.
  const b = spec.hopDauCa;
  const briefing = await call(officer, 'POST', `/du-an/${ctx.duAnId}/an-toan/hop-dau-ca`, {
    khoaDongBo: `${b.khoaDongBo}${sfx}`, ngay: day(b.ngay), ca: b.ca, gioBatDau: b.gioBatDau, thoiLuongPhut: b.thoiLuongPhut,
    chuDeIds: b.chuDe.map((k: string) => topics[k]), coPhoBienNoiQuy: Boolean(b.coPhoBienNoiQuy), ghiLuon: true,
    nguoiDu: b.nguoiDu.map((code: string) => ({ congNhanId: workers[code] })),
  });
  result.hopDauCaId = briefing.id;

  // 6. Người đang ở dự án còn thiếu (để in ra cho người chạy thử biết chỗ xem).
  const roster = await call(officer, 'GET', `/du-an/${ctx.duAnId}/an-toan/huan-luyen?loc=thieu`);
  result.congNhanThieu = (roster.nguoi as { hoTen: string }[]).map((r) => r.hoTen);
  return result;
}
