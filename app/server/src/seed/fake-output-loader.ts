// M21-11c (docs/54 mục 6.5, 10; data/gia-lap/README.md): nạp bộ dữ liệu giả lập SẢN LƯỢNG – HIỆU QUẢ (data/gia-lap/m21-san-luong-hieu-qua.json)
// QUA API, bằng đúng vai trò từng bước, cho dự án giả lập và hợp đồng nhận thầu của nó:
// - quản trị nạp dữ liệu tạo tài khoản giả lập M21 (phòng kế hoạch, hai người ban giám đốc, chỉ huy trưởng, giám đốc dự án, kế toán trưởng);
// - phòng kế hoạch lập loại công việc (dưới các nhóm khung có sẵn) và định mức hao phí nội bộ; ban giám đốc duyệt (người lập không tự duyệt);
// - chỉ huy trưởng gắn dòng BOQ với loại công việc (chỉ dòng chưa gắn), lập kế hoạch sản lượng theo dòng BOQ và trình; giám đốc dự án duyệt;
// - ban giám đốc (1) lập mục tiêu sản lượng công ty năm, ban giám đốc (2) duyệt;
// - quản trị ghi hao hụt cho phép theo nhóm vật tư; kế toán trưởng nhập cấu hình thuế của hợp đồng.
// Mọi con số là VÍ DỤ (ghi rõ trong tệp dữ liệu). Không ghi thẳng cơ sở dữ liệu, không bật quy tắc pháp lý nào.
// Chạy lại không trùng: loại công việc đầu tiên của bộ đã có → bỏ qua cả bộ. Từng phần dùng chung (kế hoạch năm, mục tiêu năm, hao hụt của nhóm,
// thuế của hợp đồng) đã có do người chạy thử tự lập thì giữ nguyên, không lập chồng.
import type { ApiClient } from './fake-data-loader.js';
import { vnDate } from './fake-hr-training-loader.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface OutputSeedContext {
  /** Ngày nạp: năm của kế hoạch sản lượng và mục tiêu công ty (giờ Việt Nam) khi không ghi `nam`. */
  today: Date;
  /** Ghi đè năm (bài kiểm thử dùng năm riêng để không đụng số liệu của bài khác). */
  nam?: number;
  duAnId: string;
  hopDongId: string;
  /** Tra khóa dòng BOQ của hợp đồng theo khóa trong bộ giả lập (DAP_D1, CPDD_D1, BT_MO_M1). */
  lineKeyOf: (key: string) => string;
  /** Hậu tố mã loại công việc, tên đăng nhập, nhóm vật tư (bài kiểm thử). Lệnh nạp thật để trống. */
  suffix: string;
  password: string;
  adminToken: string;
}

export type PartStatus = 'DA_NAP' | 'DA_CO_GIU_NGUYEN';

export interface OutputSeedResult {
  boQua: boolean;
  lyDoBoQua: string | null;
  nam: number;
  taiKhoan: Record<string, string>;
  loaiCongViecIds: Record<string, string>;
  dongBoqDaGan: number;
  dinhMucIds: string[];
  keHoach: { trangThai: PartStatus; id: string | null; trangThaiDuyet: string | null; soDong: number };
  mucTieu: { trangThai: PartStatus; id: string | null };
  haoHut: { daGhi: number; daCo: number };
  thue: PartStatus;
}

/** Năm nạp: ghi đè hoặc năm của ngày nạp theo giờ Việt Nam. */
export function seedYear(today: Date, override?: number): number {
  return override ?? Number(vnDate(today).slice(0, 4));
}

/** Mục tiêu năm (không theo tháng) còn hiệu lực của năm đó đã có thì không lập chồng. */
export function hasYearTarget(rows: { thang: number | null; trangThai: string }[]): boolean {
  return rows.some((r) => r.thang === null && r.trangThai !== 'HUY');
}

export async function loadOutputData(api: ApiClient, ctx: OutputSeedContext, spec: Json): Promise<OutputSeedResult> {
  const sfx = ctx.suffix;
  const year = seedYear(ctx.today, ctx.nam);
  const result: OutputSeedResult = {
    boQua: false, lyDoBoQua: null, nam: year, taiKhoan: {}, loaiCongViecIds: {}, dongBoqDaGan: 0, dinhMucIds: [],
    keHoach: { trangThai: 'DA_CO_GIU_NGUYEN', id: null, trangThaiDuyet: null, soDong: 0 },
    mucTieu: { trangThai: 'DA_CO_GIU_NGUYEN', id: null },
    haoHut: { daGhi: 0, daCo: 0 },
    thue: 'DA_CO_GIU_NGUYEN',
  };
  const call = (token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? {}, token);
  const pick = (map: Record<string, string>, key: string, what: string) => {
    if (!map[key]) throw new Error(`Bộ dữ liệu giả lập M21 chưa khai ${what} "${key}".`);
    return map[key];
  };
  const codeOf = (ma: string) => `${ma}${sfx}`.toUpperCase();

  // 0. Dấu hiệu đã nạp: loại công việc đầu tiên của bộ đã có.
  const catalog = (await call(ctx.adminToken, 'GET', '/loai-cong-viec')) as { id: string; ma: string }[];
  const firstCode = codeOf(spec.loaiCongViec[0].ma);
  if (catalog.some((w) => w.ma === firstCode)) return { ...result, boQua: true, lyDoBoQua: `Loại công việc ${firstCode} đã có — bộ M21 đã nạp.` };

  // 1. Tài khoản giả lập M21. Có sẵn (lần nạp trước bị ngắt) thì dùng lại.
  const tokens: Record<string, string> = {};
  for (const u of spec.nguoiDung) {
    const username = `${u.tenDangNhap}${sfx.toLowerCase()}`;
    let token: string;
    try {
      token = await api.login(username, ctx.password);
    } catch {
      const created = await call(ctx.adminToken, 'POST', '/nguoi-dung', { tenDangNhap: username, hoTen: u.hoTen, matKhau: ctx.password });
      await call(ctx.adminToken, 'POST', `/nguoi-dung/${created.id}/vai-tro`, { vaiTro: u.vaiTro, duAnId: u.theoDuAn ? ctx.duAnId : null });
      token = await api.login(username, ctx.password);
    }
    tokens[u.khoa] = token;
    result.taiKhoan[u.khoa] = username;
  }
  const planning = pick(tokens, 'keHoach', 'tài khoản');
  const chief = pick(tokens, 'chiHuy', 'tài khoản');

  // 2. Loại công việc dưới nhóm khung có sẵn (thiếu nhóm thì để ở gốc).
  const groupId = (code: string) => catalog.find((w) => w.ma === code)?.id ?? null;
  for (const w of spec.loaiCongViec) {
    const created = await call(planning, 'POST', '/loai-cong-viec', { ma: codeOf(w.ma), ten: w.ten, chaId: groupId(w.nhom), donViChuan: w.donViChuan, ghiChu: 'Giả lập M21 (ví dụ).' });
    result.loaiCongViecIds[w.khoa] = created.mucMoi.id;
  }

  // 3. Gắn dòng BOQ — chỉ dòng chưa gắn, không đè việc gắn người chạy thử đã làm.
  const links = (await call(chief, 'GET', `/hop-dong/${ctx.hopDongId}/boq-loai-cong-viec`)) as { dong: { dongBoqKey: string; daGan: unknown }[] };
  const assign = spec.ganBoq
    .map((g: Json) => ({ dongBoqKey: ctx.lineKeyOf(g.dong), loaiCongViecId: pick(result.loaiCongViecIds, g.loai, 'loại công việc') }))
    .filter((g: { dongBoqKey: string }) => !links.dong.find((d) => d.dongBoqKey === g.dongBoqKey)?.daGan);
  if (assign.length) await call(chief, 'PUT', `/hop-dong/${ctx.hopDongId}/boq-loai-cong-viec`, { dong: assign });
  result.dongBoqDaGan = assign.length;

  // 4. Định mức hao phí nội bộ theo loại công việc: phòng kế hoạch lập và trình, ban giám đốc duyệt.
  const approver = pick(tokens, 'bgd1', 'tài khoản');
  for (const n of spec.dinhMuc) {
    const norm = await call(planning, 'POST', '/dinh-muc-hao-phi', {
      loaiCongViecId: pick(result.loaiCongViecIds, n.loai, 'loại công việc'), tuNgay: n.tuNgay, haoPhiNhanCong: n.haoPhiNhanCong, may: n.may, ghiChu: n.ghiChu,
    });
    await call(planning, 'POST', `/dinh-muc-hao-phi/${norm.id}/trinh-duyet`);
    await call(approver, 'POST', `/dinh-muc-hao-phi/${norm.id}/duyet`);
    result.dinhMucIds.push(norm.id);
  }

  // 5. Kế hoạch sản lượng năm: chỉ khi dự án chưa có phiên bản nào của năm đó.
  const plans = (await call(chief, 'GET', `/du-an/${ctx.duAnId}/san-luong/ke-hoach?nam=${year}&hopDongId=${ctx.hopDongId}`)) as { phienBan: unknown[] };
  if (plans.phienBan.length === 0) {
    const k = spec.keHoachSanLuong;
    const plan = await call(chief, 'POST', `/du-an/${ctx.duAnId}/san-luong/ke-hoach`, { hopDongId: ctx.hopDongId, nam: year, ngayHieuLuc: `${year}-01-01`, ghiChu: k.ghiChu });
    await call(chief, 'PUT', `/ke-hoach-san-luong/${plan.id}/dong`, {
      dong: k.dong.map((l: Json) => ({ thang: l.thang, dongBoqKey: ctx.lineKeyOf(l.dong), khoiLuong: l.khoiLuong, ghiChu: 'Giả lập (ví dụ).' })),
    });
    await call(chief, 'POST', `/ke-hoach-san-luong/${plan.id}/trinh-duyet`);
    const decided = await call(pick(tokens, 'giamDocDuAn', 'tài khoản'), 'POST', `/ke-hoach-san-luong/${plan.id}/duyet`, {});
    result.keHoach = { trangThai: 'DA_NAP', id: plan.id, trangThaiDuyet: decided.trangThai ?? null, soDong: k.dong.length };
  }

  // 6. Mục tiêu sản lượng công ty năm: ban giám đốc (1) lập, (2) duyệt; năm đó đã có mục tiêu năm thì giữ nguyên.
  const targets = (await call(approver, 'GET', `/san-luong/muc-tieu-cong-ty?nam=${year}`)) as { thang: number | null; trangThai: string }[];
  if (!hasYearTarget(targets)) {
    const m = spec.mucTieuCongTy;
    const target = await call(approver, 'POST', '/san-luong/muc-tieu-cong-ty', { nam: year, giaTri: m.giaTri, ghiChu: m.ghiChu });
    await call(pick(tokens, 'bgd2', 'tài khoản'), 'POST', `/san-luong/muc-tieu-cong-ty/${target.id}/duyet`);
    result.mucTieu = { trangThai: 'DA_NAP', id: target.id };
  }

  // 7. Hao hụt cho phép theo nhóm vật tư (cấu hình toàn công ty, quản trị): nhóm đã có dòng thì giữ nguyên.
  const allowances = (await call(ctx.adminToken, 'GET', '/hao-hut-cho-phep')) as { nhomVatTu: string | null }[];
  for (const h of spec.haoHutChoPhep) {
    const group = `${h.nhomVatTu}${sfx}`;
    if (allowances.some((a) => a.nhomVatTu === group)) {
      result.haoHut.daCo += 1;
      continue;
    }
    await call(ctx.adminToken, 'POST', '/hao-hut-cho-phep', { nhomVatTu: group, tyLeChoPhepPhanVan: h.tyLeChoPhepPhanVan, dinhMucDaGomHaoHut: h.dinhMucDaGomHaoHut, hieuLucTu: h.hieuLucTu, ghiChu: h.ghiChu });
    result.haoHut.daGhi += 1;
  }

  // 8. Cấu hình thuế của hợp đồng (kế toán trưởng): đã nhập thuế suất thì giữ nguyên.
  const accountant = pick(tokens, 'keToanTruong', 'tài khoản');
  const vat = await call(accountant, 'GET', `/hop-dong/${ctx.hopDongId}/cau-hinh-thue-doanh-thu`);
  if (vat.thueSuatPhanVan === null) {
    await call(accountant, 'PUT', `/hop-dong/${ctx.hopDongId}/cau-hinh-thue-doanh-thu`, { donGiaGomThue: spec.cauHinhThue.donGiaGomThue, thueSuatPhanVan: spec.cauHinhThue.thueSuatPhanVan });
    result.thue = 'DA_NAP';
  }
  return result;
}
