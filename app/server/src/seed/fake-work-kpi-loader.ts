// M20-7c (docs/53 mục 6, 7; data/gia-lap/README.md): nạp bộ dữ liệu giả lập GIAO VIỆC – BÁO CÁO ĐỊNH KỲ – KPI CÁ NHÂN
// (data/gia-lap/m20-giao-viec-kpi.json) QUA API, bằng đúng vai trò từng bước, cho 5 nhân viên giả lập GL-NS-xxx của bộ M19:
// - quản trị nạp dữ liệu tạo tài khoản giả lập phòng nhân sự M20 và tài khoản cho từng nhân viên GL-NS-xxx (vai trò trên dự án giả lập,
//   hoặc toàn công ty); phòng nhân sự nối tài khoản vào hồ sơ nhân viên;
// - phòng nhân sự: cấu hình `kpiCaNhan` mẫu (CHỈ khi cấu hình đang trống — không đè cấu hình người chạy thử đã đặt; bảng xếp loại, phân bổ,
//   thưởng ghi rõ là ví dụ, quy chế để trống theo PL-63), mẫu bộ chỉ tiêu cá nhân, bộ chỉ tiêu cá nhân quý hiện tại cho từng nhân viên,
//   mẫu báo cáo tháng cá nhân và chạy tiến trình tạo kỳ cho mẫu đó;
// - người giao, người thực hiện: giao việc, nhận việc, báo xong, duyệt kết quả có điểm chất lượng (đủ các trạng thái CHO_NHAN, DA_NHAN,
//   CHO_DUYET_KET_QUA, HOAN_THANH); một nhân viên lập và nộp báo cáo tháng.
// Không ghi thẳng cơ sở dữ liệu, không bật quy tắc pháp lý nào. Dấu hiệu đã nạp: hồ sơ nhân viên đầu tiên của bộ đã nối tài khoản → bỏ qua
// cả bộ. Chưa có nhân viên GL-NS-xxx (bộ M19 tắt) → bỏ qua, ghi lý do.
import type { ApiClient } from './fake-data-loader.js';
import { resolveDay, vnDate } from './fake-hr-training-loader.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface WorkKpiSeedContext {
  /** Ngày nạp: mốc cho hạn HOM_NAY±n, quý của bộ chỉ tiêu, tháng của báo cáo. */
  today: Date;
  /** Dự án giả lập để gán vai trò theo dự án cho tài khoản nhân viên (quyền giao việc là quyền theo vai trò). */
  duAnId: string;
  /** Hậu tố mã nhân viên của bộ M19 (bài kiểm thử) và hậu tố tên đăng nhập, mã mẫu báo cáo. Lệnh nạp thật để trống. */
  suffix: string;
  password: string;
  adminToken: string;
  /** Có ghi cấu hình `kpiCaNhan` mẫu không (khi cấu hình đang trống). Bài kiểm thử tắt vì cấu hình là chung toàn công ty. */
  ghiCauHinh: boolean;
  /** Tra hồ sơ nhân viên theo mã (đọc). */
  employeeByCode: (code: string) => Promise<{ id: string; userId: string | null } | null>;
}

export interface WorkKpiSeedResult {
  boQua: boolean;
  lyDoBoQua: string | null;
  taiKhoan: Record<string, string>;
  nguoiDungIds: Record<string, string>;
  cauHinh: 'DA_GHI' | 'GIU_NGUYEN' | 'KHONG_GHI';
  mauKpiId: string | null;
  boKpiIds: Record<string, string>;
  ky: { loaiKy: 'QUY'; tuNgay: string; denNgay: string };
  viecIds: Record<string, string>;
  mauBaoCaoId: string | null;
  baoCaoSinhMoi: number;
  baoCaoDaNopId: string | null;
}

/** Quý chứa ngày nạp (theo giờ Việt Nam): ngày đầu và ngày cuối, dạng YYYY-MM-DD. */
export function quarterOf(today: Date): { tuNgay: string; denNgay: string } {
  const [y, m] = vnDate(today).split('-').map(Number);
  const startMonth = Math.floor((m - 1) / 3) * 3 + 1;
  const end = new Date(Date.UTC(y, startMonth + 2, 0)).toISOString().slice(0, 10);
  return { tuNgay: `${y}-${String(startMonth).padStart(2, '0')}-01`, denNgay: end };
}

/** Cấu hình kpiCaNhan còn trống (chưa có bảng xếp loại, chưa có bảng thưởng) thì mới được ghi bộ mẫu. */
export function kpiConfigIsBlank(config: { xepLoai?: unknown[]; thuong?: unknown[] } | null | undefined): boolean {
  return !config || ((config.xepLoai?.length ?? 0) === 0 && (config.thuong?.length ?? 0) === 0);
}

export async function loadWorkKpi(api: ApiClient, ctx: WorkKpiSeedContext, spec: Json): Promise<WorkKpiSeedResult> {
  const sfx = ctx.suffix;
  const result: WorkKpiSeedResult = {
    boQua: false, lyDoBoQua: null, taiKhoan: {}, nguoiDungIds: {}, cauHinh: 'KHONG_GHI', mauKpiId: null, boKpiIds: {},
    ky: { loaiKy: 'QUY', ...quarterOf(ctx.today) }, viecIds: {}, mauBaoCaoId: null, baoCaoSinhMoi: 0, baoCaoDaNopId: null,
  };
  const call = (token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? {}, token);
  const pick = (map: Record<string, string>, key: string, what: string) => {
    if (!map[key]) throw new Error(`Bộ dữ liệu giả lập chưa khai ${what} "${key}".`);
    return map[key];
  };

  // 0. Dấu hiệu đã nạp / chưa đủ điều kiện.
  const employees: Record<string, string> = {};
  for (const a of spec.taiKhoanNhanVien) {
    const found = await ctx.employeeByCode(`${a.nhanVien}${sfx}`);
    if (!found) return { ...result, boQua: true, lyDoBoQua: `Chưa có nhân viên ${a.nhanVien}${sfx} (bộ nhân sự M19 chưa nạp).` };
    if (found.userId && a === spec.taiKhoanNhanVien[0]) return { ...result, boQua: true, lyDoBoQua: `Nhân viên ${a.nhanVien}${sfx} đã nối tài khoản — bộ M20 đã nạp.` };
    employees[a.khoa] = found.id;
  }

  // 1. Tài khoản phòng nhân sự M20 (toàn công ty). Có sẵn (lần nạp trước bị ngắt) thì dùng lại.
  const ensureUser = async (username: string, fullName: string, role: string, projectId: string | null): Promise<{ id: string; token: string }> => {
    try {
      const token = await api.login(username, ctx.password);
      const me = await call(token, 'GET', '/toi');
      return { id: me.id, token };
    } catch {
      const created = await call(ctx.adminToken, 'POST', '/nguoi-dung', { tenDangNhap: username, hoTen: fullName, matKhau: ctx.password });
      await call(ctx.adminToken, 'POST', `/nguoi-dung/${created.id}/vai-tro`, { vaiTro: role, duAnId: projectId });
      return { id: created.id, token: await api.login(username, ctx.password) };
    }
  };
  const tokens: Record<string, string> = {};
  for (const u of spec.nguoiDung) {
    const username = `${u.tenDangNhap}${sfx.toLowerCase()}`;
    const user = await ensureUser(username, u.hoTen, u.vaiTro, null);
    tokens[u.vaiTro] = user.token;
    result.taiKhoan[u.vaiTro] = username;
  }
  const hr = pick(tokens, 'PHONG_NHAN_SU', 'tài khoản');

  // 2. Tài khoản cho từng nhân viên GL-NS-xxx, nối vào hồ sơ (phòng nhân sự).
  for (const a of spec.taiKhoanNhanVien) {
    const username = `${a.tenDangNhap}${sfx.toLowerCase()}`;
    const employeeId = pick(employees, a.khoa, 'nhân viên');
    const detail = await call(hr, 'GET', `/nhan-vien/${employeeId}`);
    const user = await ensureUser(username, detail.hoTen, a.vaiTro, a.theoDuAn ? ctx.duAnId : null);
    await call(hr, 'PUT', `/nhan-vien/${employeeId}/tai-khoan`, { taiKhoanId: user.id });
    tokens[a.khoa] = user.token;
    result.nguoiDungIds[a.khoa] = user.id;
    result.taiKhoan[a.khoa] = username;
  }

  // 3. Cấu hình kpiCaNhan mẫu — chỉ khi đang trống.
  if (ctx.ghiCauHinh) {
    const current = await call(hr, 'GET', '/chi-tieu/ca-nhan/cau-hinh');
    if (kpiConfigIsBlank(current)) {
      await call(hr, 'PUT', '/chi-tieu/ca-nhan/cau-hinh', spec.cauHinhKpiCaNhan);
      result.cauHinh = 'DA_GHI';
    } else {
      result.cauHinh = 'GIU_NGUYEN';
    }
  }

  // 4. Mẫu bộ chỉ tiêu cá nhân (không gắn chức danh, để không đổi mẫu theo chức danh mà "tạo bộ cho cả đơn vị" chọn) và bộ quý này.
  const template = await call(hr, 'POST', '/chi-tieu/mau', { ten: `${spec.mauKpi.ten}${sfx ? ` ${sfx}` : ''}`, doiTuong: 'CA_NHAN', dong: spec.mauKpi.dong, chucDanhId: null });
  result.mauKpiId = template.id;
  for (const key of spec.boKpi) {
    const card = await call(hr, 'POST', '/chi-tieu/bo', {
      doiTuong: 'CA_NHAN', nhanVienId: pick(employees, key, 'nhân viên'), loaiKy: 'QUY', tuNgay: result.ky.tuNgay, denNgay: result.ky.denNgay,
      mauId: template.id, ghiChu: 'Bộ giả lập M20 (ví dụ).',
    });
    result.boKpiIds[key] = card.id;
  }

  // 5. Việc giao: đủ các trạng thái, bằng đúng người giao và người thực hiện.
  for (const v of spec.viec) {
    const assigner = pick(tokens, v.nguoiGiao, 'người giao');
    const assignee = pick(tokens, v.nguoiThucHien, 'người thực hiện');
    const created = await call(assigner, 'POST', '/cong-viec', {
      tieuDe: v.tieuDe, nguoiThucHienId: pick(result.nguoiDungIds, v.nguoiThucHien, 'người thực hiện'), han: resolveDay(v.han, ctx.today),
      uuTien: v.uuTien, canDuyetKetQua: true, danhMuc: (v.danhMuc ?? []).map((noiDung: string) => ({ noiDung })),
    });
    result.viecIds[v.khoa] = created.id;
    if (v.buoc === 'CHO_NHAN') continue;
    if (created.trangThai === 'CHO_NHAN') await call(assignee, 'POST', `/cong-viec/${created.id}/nhan`);
    if (v.buoc === 'NHAN') continue;
    const checks: { id: string }[] = created.danhMuc ?? [];
    await call(assignee, 'POST', `/cong-viec/${created.id}/bao-xong`, {
      ketQua: v.ketQua, boQua: checks.map((c) => ({ mucId: c.id, lyDo: 'Giả lập: bỏ qua mục kiểm.' })),
    });
    if (v.buoc === 'CHO_DUYET_KET_QUA') continue;
    await call(assigner, 'POST', `/cong-viec/${created.id}/duyet-ket-qua`, { chatLuong: v.chatLuong, nhanXet: v.nhanXet ?? '' });
  }

  // 6. Báo cáo tháng cá nhân: mẫu, tạo kỳ tháng này, một người lập và nộp.
  const b = spec.baoCao;
  const reportTemplate = await call(hr, 'POST', '/bao-cao-dinh-ky/mau', {
    ma: `${b.ma}${sfx}`, ten: b.ten, doiTuong: 'CA_NHAN', chuKy: b.chuKy, hanNgayTrongKy: b.hanNgayTrongKy, hanGio: b.hanGio,
    apCho: { nguoiDungIds: b.nguoiLap.map((k: string) => pick(result.nguoiDungIds, k, 'người lập')) },
    nguoiNhan: { vaiTroToanCongTy: ['PHONG_NHAN_SU'] },
    dangBat: true,
    phan: b.phan.map((p: Json, i: number) => ({ thuTu: i, loai: p.loai, tieuDe: p.tieuDe, goiY: p.goiY ?? null, batBuoc: p.batBuoc })),
  });
  result.mauBaoCaoId = reportTemplate.id;
  const gen = await call(hr, 'POST', '/bao-cao-dinh-ky/tien-trinh', { mauId: reportTemplate.id, luc: ctx.today.toISOString() });
  result.baoCaoSinhMoi = Number(gen.sinhMoi ?? 0);
  const author = pick(tokens, b.nop.nguoiLap, 'người lập báo cáo');
  const mine = await call(author, 'GET', `/bao-cao-dinh-ky/cua-toi?mauId=${reportTemplate.id}`);
  const report = (mine.baoCao as { id: string }[])[0];
  if (report) {
    const section = (reportTemplate.phan as { id: string; loai: string }[]).find((p) => p.loai === 'VIET_TAY');
    if (!section) throw new Error('Mẫu báo cáo giả lập thiếu phần viết tay.');
    await call(author, 'POST', `/bao-cao-dinh-ky/${report.id}/nop`, { noiDungVietTay: [{ phanId: section.id, noiDung: b.nop.vietTay }] });
    result.baoCaoDaNopId = report.id;
  }
  return result;
}
