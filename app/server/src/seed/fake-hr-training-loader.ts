// M19-11b (docs/52 mục 8 — M19-11; data/gia-lap/README.md): nạp bộ dữ liệu giả lập NHÂN SỰ – NĂNG LỰC – ĐÀO TẠO
// (data/gia-lap/m19-nang-luc-dao-tao.json) QUA API, bằng đúng vai trò từng bước:
// - tài khoản giả lập phòng nhân sự, kế toán, kế toán trưởng (quản trị nạp dữ liệu tạo, gán vai trò toàn công ty);
// - phòng nhân sự: năng lực, chức danh và yêu cầu chức danh, khóa đào tạo, kế hoạch năm, nhân viên GL-NS-xxx (đơn vị có sẵn đầu tiên),
//   chứng chỉ, hai buổi đào tạo (buổi đã qua: người học, kết quả do phòng nhân sự xác nhận — người xác nhận không phải người học),
//   hợp đồng lao động (lập rồi cho hiệu lực), chấm công văn phòng một tháng (điền cả tháng, sửa vài ngày) và chốt bảng công của đơn vị;
// - kế toán trưởng: thành phần lương giả lập (mã có sẵn thì bỏ qua); kế toán: một kỳ lương NHÁP của đơn vị và tính (không trình, không chốt).
// Không ghi thẳng cơ sở dữ liệu, không bật quy tắc pháp lý nào. Số tiền, số chứng chỉ, tên người đều giả (PL-17: không số căn cước,
// điện thoại, tài khoản). Đã có nhân viên mã đầu tiên của bộ (GL-NS-001) thì bỏ qua cả bộ.
// Tiền là chuỗi số nguyên đồng, để API kiểm (CLAUDE.md: không dùng số thực).
import type { ApiClient } from './fake-data-loader.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface HrTrainingSeedContext {
  /** Ngày nạp (giờ Việt Nam lấy theo ngày lịch của giá trị này): mốc cho ngày dạng HOM_NAY±n, năm kế hoạch. */
  today: Date;
  /** Tháng chấm công và kỳ lương ('YYYY-MM'); để trống thì lấy tháng trước của `today` (THANG_TRUOC). */
  thang?: string;
  /** Đơn vị của nhân viên giả lập: lệnh nạp lấy đơn vị có sẵn đầu tiên. */
  donViId: string;
  /** Hậu tố mã (bài kiểm thử dùng để mã không trùng giữa các lần chạy); lệnh nạp thật để trống. Chỉ gồm A–Z, 0–9, gạch dưới. */
  suffix: string;
  password: string;
  adminToken: string;
  /** Mã nhân viên đã có chưa (dấu hiệu bộ đã nạp). */
  employeeExists: (code: string) => Promise<boolean>;
}

export interface HrTrainingSeedResult {
  boQua: boolean;
  taiKhoan: Record<string, string>;
  nangLuc: Record<string, string>;
  chucDanh: Record<string, string>;
  khoa: Record<string, string>;
  keHoach: string[];
  nhanVien: Record<string, string>;
  chungChiIds: string[];
  buoiIds: string[];
  hopDongIds: string[];
  thang: string;
  soNgayCong: number;
  bangCongDaChot: boolean;
  thanhPhanLuong: { tao: string[]; daCo: string[] };
  kyLuongId: string | null;
  ghiChu: string[];
}

const DAY_MS = 86_400_000;

/** Ngày lịch Việt Nam (UTC+7) của một thời điểm, dạng YYYY-MM-DD. */
export function vnDate(d: Date): string {
  return new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
}

/** Ngày trong bộ dữ liệu: 'YYYY-MM-DD' giữ nguyên; 'HOM_NAY±n' tính từ ngày nạp. */
export function resolveDay(value: string, today: Date): string {
  const m = /^HOM_NAY([+-]\d+)$/.exec(value);
  if (!m) return value;
  return vnDate(new Date(today.getTime() + Number(m[1]) * DAY_MS));
}

/** Tháng trước của ngày nạp (giờ Việt Nam), dạng YYYY-MM. */
export function previousMonth(today: Date): string {
  const [y, mo] = vnDate(today).split('-').map(Number);
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
}

function isConflict(error: unknown): boolean {
  return error instanceof Error && / → 409:/.test(error.message);
}

export async function loadHrTraining(api: ApiClient, ctx: HrTrainingSeedContext, spec: Json): Promise<HrTrainingSeedResult> {
  const sfx = ctx.suffix;
  const thang = ctx.thang ?? previousMonth(ctx.today);
  const result: HrTrainingSeedResult = {
    boQua: false, taiKhoan: {}, nangLuc: {}, chucDanh: {}, khoa: {}, keHoach: [], nhanVien: {}, chungChiIds: [], buoiIds: [], hopDongIds: [],
    thang, soNgayCong: 0, bangCongDaChot: false, thanhPhanLuong: { tao: [], daCo: [] }, kyLuongId: null, ghiChu: [],
  };
  if (await ctx.employeeExists(`${spec.nhanVien[0].ma}${sfx}`)) return { ...result, boQua: true };

  const call = (token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? {}, token);
  const pick = (map: Record<string, string>, key: string, what: string) => {
    if (!map[key]) throw new Error(`Bộ dữ liệu giả lập chưa khai ${what} "${key}".`);
    return map[key];
  };
  const day = (v: string | null | undefined) => (v ? resolveDay(v, ctx.today) : null);

  // 1. Tài khoản giả lập theo vai trò (toàn công ty). Tên đăng nhập có sẵn (lần nạp trước bị ngắt) thì dùng lại.
  const tokens: Record<string, string> = {};
  for (const u of spec.nguoiDung) {
    const username = `${u.tenDangNhap}${sfx.toLowerCase()}`;
    let token: string | null = null;
    try {
      token = await api.login(username, ctx.password);
    } catch {
      const created = await call(ctx.adminToken, 'POST', '/nguoi-dung', { tenDangNhap: username, hoTen: u.hoTen, matKhau: ctx.password });
      await call(ctx.adminToken, 'POST', `/nguoi-dung/${created.id}/vai-tro`, { vaiTro: u.vaiTro, duAnId: null });
      token = await api.login(username, ctx.password);
    }
    tokens[u.vaiTro] = token;
    result.taiKhoan[u.vaiTro] = username;
  }
  const hr = pick(tokens, 'PHONG_NHAN_SU', 'tài khoản');

  // 2. Khung năng lực, chức danh và yêu cầu chức danh.
  for (const c of spec.nangLuc) {
    result.nangLuc[c.khoa] = (await call(hr, 'POST', '/nang-luc', { ma: `${c.ma}${sfx}`, ten: c.ten, nhom: c.nhom, soCap: c.soCap, moTaCap: c.moTaCap })).id;
  }
  for (const t of spec.chucDanh) {
    result.chucDanh[t.khoa] = (await call(hr, 'POST', '/chuc-danh', { ma: `${t.ma}${sfx}`, ten: t.ten, nhom: t.nhom })).id;
  }
  for (const block of spec.yeuCauChucDanh) {
    const yeuCau = block.yeuCau.map((r: Json) => {
      if (r.loai === 'NANG_LUC') return { loai: r.loai, nangLucId: pick(result.nangLuc, r.nangLuc, 'năng lực'), capToiThieu: r.capToiThieu };
      if (r.loai === 'CHUNG_CHI') return { loai: r.loai, loaiChungChi: r.loaiChungChi, hangToiThieu: r.hangToiThieu ?? null };
      if (r.loai === 'KINH_NGHIEM') return { loai: r.loai, soThangToiThieu: r.soThangToiThieu };
      return { loai: r.loai, capCongTrinh: r.capCongTrinh ?? null, loaiCongTrinh: r.loaiCongTrinh ?? null, soCongTrinhToiThieu: r.soCongTrinhToiThieu, ghiChu: r.ghiChu ?? null };
    });
    await call(hr, 'PUT', `/chuc-danh/${pick(result.chucDanh, block.chucDanh, 'chức danh')}/yeu-cau`, { yeuCau });
  }

  // 3. Khóa đào tạo và kế hoạch năm (năm của ngày nạp; trạng thái ghi thẳng như bộ dữ liệu).
  for (const k of spec.khoaDaoTao) {
    result.khoa[k.khoa] = (await call(hr, 'POST', '/dao-tao/khoa', {
      ma: `${k.ma}${sfx}`, ten: k.ten, loai: k.loai, thoiLuongGio: k.thoiLuongGio ?? null, loaiChungChi: k.loaiChungChi ?? null, soThangHieuLuc: k.soThangHieuLuc ?? null,
      nangLuc: k.nangLuc.map((x: Json) => ({ nangLucId: pick(result.nangLuc, x.nangLuc, 'năng lực'), cap: x.cap })),
    })).id;
  }
  const year = Number(vnDate(ctx.today).slice(0, 4));
  for (const l of spec.keHoachNam) {
    result.keHoach.push((await call(hr, 'POST', '/dao-tao/ke-hoach', {
      nam: year, khoaId: pick(result.khoa, l.khoa, 'khóa'), chucDanhId: l.doiTuong?.chucDanh ? pick(result.chucDanh, l.doiTuong.chucDanh, 'chức danh') : null,
      soNguoiDuKien: l.soNguoiDuKien, quyDuKien: l.quyDuKien, kinhPhiDuKien: l.kinhPhiDuKien, trangThai: l.trangThai,
    })).id);
  }

  // 4. Nhân viên giả lập (đơn vị có sẵn đầu tiên) và chứng chỉ.
  for (const e of spec.nhanVien) {
    result.nhanVien[e.khoa] = (await call(hr, 'POST', '/nhan-vien', {
      ma: `${e.ma}${sfx}`, hoTen: e.hoTen, donViId: ctx.donViId, chucDanhId: pick(result.chucDanh, e.chucDanh, 'chức danh'), ngayVao: e.ngayVao, soThangKinhNghiemTruoc: e.soThangKinhNghiemTruoc,
    })).id;
  }
  for (const c of spec.chungChi) {
    result.chungChiIds.push((await call(hr, 'POST', `/nhan-vien/${pick(result.nhanVien, c.nhanVien, 'nhân viên')}/chung-chi`, {
      loai: c.loai, linhVuc: c.linhVuc ?? null, hang: c.hang ?? null, so: c.so ?? null, noiCap: c.noiCap ?? null, ngayCap: day(c.ngayCap), ngayHetHan: day(c.ngayHetHan), ghiChu: c.ghiChu ?? null,
    })).id);
  }

  // 5. Buổi đào tạo. Gắn dòng kế hoạch chỉ khi buổi rơi vào năm kế hoạch (đầu tháng 1 buổi "20 ngày trước" thuộc năm cũ thì không gắn).
  for (const b of spec.buoi) {
    const ngay = resolveDay(b.ngay, ctx.today);
    const planId = b.keHoach !== null && b.keHoach !== undefined && Number(ngay.slice(0, 4)) === year ? result.keHoach[b.keHoach] ?? null : null;
    const session = await call(hr, 'POST', '/dao-tao/buoi', {
      khoaId: pick(result.khoa, b.khoa, 'khóa'), keHoachId: planId, tu: `${ngay}T${b.tuGio}:00+07:00`, den: `${ngay}T${b.denGio}:00+07:00`,
      diaDiem: b.diaDiem ?? null, giangVien: b.giangVien ?? null, chiPhiThucTe: b.chiPhiThucTe ?? '0', ghiChu: b.ghiChu ?? null,
    });
    result.buoiIds.push(session.id);
    await call(hr, 'POST', `/dao-tao/buoi/${session.id}/nguoi-hoc`, { nhanVienIds: b.nguoiHoc.map((p: Json) => pick(result.nhanVien, p.nhanVien, 'nhân viên')) });
    const withResult = b.nguoiHoc.filter((p: Json) => p.ketQua);
    if (!withResult.length) continue;
    // Kết quả do phòng nhân sự xác nhận: tài khoản này không nối với nhân viên nào là người học (API chặn người học tự xác nhận).
    const rows = (await call(hr, 'GET', `/dao-tao/buoi/${session.id}`)).nguoiHoc as { id: string; nhanVienId: string | null }[];
    await call(hr, 'POST', `/dao-tao/buoi/${session.id}/ket-qua`, {
      ketQua: withResult.map((p: Json) => {
        const employeeId = pick(result.nhanVien, p.nhanVien, 'nhân viên');
        const row = rows.find((r) => r.nhanVienId === employeeId);
        if (!row) throw new Error(`Buổi đào tạo giả lập thiếu người học "${p.nhanVien}".`);
        return { nguoiHocId: row.id, coMat: Boolean(p.coMat), ketQua: p.ketQua, diem: p.diem ?? null };
      }),
    });
  }

  // 6. Hợp đồng lao động: lập nháp rồi cho hiệu lực (bảng lương chỉ đọc hợp đồng đã hiệu lực).
  for (const c of spec.hopDongLaoDong ?? []) {
    const contract = await call(hr, 'POST', `/nhan-vien/${pick(result.nhanVien, c.nhanVien, 'nhân viên')}/hop-dong-lao-dong`, {
      so: c.so, loai: c.loai, ngayKy: day(c.hieuLucTu), hieuLucTu: day(c.hieuLucTu), hieuLucDen: day(c.hieuLucDen), luong: c.luong, phuCap: c.phuCap ?? [],
    });
    await call(hr, 'POST', `/hop-dong-lao-dong/${contract.id}/hieu-luc`);
    result.hopDongIds.push(contract.id);
  }

  // 7. Chấm công văn phòng một tháng: điền cả tháng (ngày làm việc theo lịch), sửa vài ngày, chốt bảng công của đơn vị có lý do.
  const att = spec.chamCongVanPhong;
  if (att) {
    const filled: Record<string, string[]> = {};
    for (const [key, id] of Object.entries(result.nhanVien)) {
      const res = await call(hr, 'POST', '/cham-cong-vp/dien-ca-thang', { nhanVienId: id, thang });
      filled[key] = res.ngay ?? [];
      result.soNgayCong += res.soNgayDaDien ?? 0;
    }
    for (const x of att.ngoaiLe ?? []) {
      const days = [...(filled[x.nhanVien] ?? [])].sort();
      const ngay = days[x.ngayLamViecThu - 1];
      if (!ngay) continue; // tháng có ít ngày làm việc hơn thì bỏ qua ngoại lệ đó
      await call(hr, 'PUT', '/cham-cong-vp', { nhanVienId: pick(result.nhanVien, x.nhanVien, 'nhân viên'), ngay, kyHieu: x.kyHieu, phutLamThem: x.phutLamThem ?? 0, ghiChu: 'Ngày sửa tay của bộ giả lập' });
    }
    try {
      await call(hr, 'POST', '/bang-cong/chot', { thang, donViId: ctx.donViId, lyDo: att.lyDoChot });
      result.bangCongDaChot = true;
    } catch (error) {
      if (!isConflict(error)) throw error;
      result.bangCongDaChot = true;
      result.ghiChu.push(`Bảng công tháng ${thang} của đơn vị đã chốt từ trước; giữ nguyên.`);
    }
  }

  // 8. Thành phần lương giả lập (dùng chung toàn công ty; mã có sẵn thì bỏ qua) và một kỳ lương nháp của đơn vị.
  if (spec.thanhPhanLuong?.length) {
    const ktt = pick(tokens, 'KE_TOAN_TRUONG', 'tài khoản');
    const existing = new Set(((await call(ktt, 'GET', '/thanh-phan-luong')) as { ma: string }[]).map((c) => c.ma));
    for (const c of spec.thanhPhanLuong) {
      const ma = `${c.ma}${sfx}`.toUpperCase();
      if (existing.has(ma)) {
        result.thanhPhanLuong.daCo.push(ma);
        continue;
      }
      await call(ktt, 'POST', '/thanh-phan-luong', { ...c, ma });
      result.thanhPhanLuong.tao.push(ma);
    }
  }
  if (spec.kyLuong && result.bangCongDaChot) {
    const accountant = pick(tokens, 'KE_TOAN', 'tài khoản');
    try {
      const period = await call(accountant, 'POST', '/bang-luong', { thang, donViId: ctx.donViId, ghiChu: spec.kyLuong.ghiChu ?? null });
      await call(accountant, 'POST', `/bang-luong/${period.id}/tinh-lai`);
      result.kyLuongId = period.id;
    } catch (error) {
      // Tháng đó đơn vị (hoặc toàn công ty) đã có kỳ lương: không lập thêm, không đụng kỳ đang có.
      if (!isConflict(error)) throw error;
      result.ghiChu.push(`Tháng ${thang} đã có kỳ lương cho phạm vi này; không lập kỳ nháp giả lập.`);
    }
  }
  return result;
}
