// GL-8d (docs/59 mục 3, 4; docs/52, docs/53, docs/61, docs/63): dữ liệu giả lập phần văn phòng của bộ công ty giả lập — nhân sự (ngày
// lễ, phép năm, đơn nghỉ, hợp đồng lao động và phụ lục, tạm ứng lương, tệp hồ sơ, công trình đã làm), chỉ tiêu, biểu mẫu nội bộ, văn thư
// (sổ, văn bản đến, chuyển xử lý, văn bản đi), cuộc họp (họp định kỳ, biên bản, việc sinh từ kết luận), hỏi đáp kỹ thuật, giao việc (người
// phối hợp, nhãn, báo và chấm tiến độ, gia hạn, việc định kỳ), báo cáo tuần nhanh. Nạp QUA API bằng đúng vai trò từng bước. Chỉ dữ liệu GIẢ.
//
// Cách dựng (phiên tự động quyết cho dữ liệu giả, ghi ở docs/01 dòng GL-8d):
// - Phần `van-phong:cong-ty` (toàn công ty, một lần):
//   * Ngày lễ 2026 do phòng nhân sự nhập, tên ghi "(giả lập)" — danh sách ngày nghỉ lễ theo luật CHUA-DOI-CHIEU, 368 sửa.
//   * Phép năm 2026 mọi nhân viên: 12 ngày (số giả, căn cứ ghi CHUA-DOI-CHIEU), người có thâm niên giả lập được chuyển sang 2 ngày.
//   * Đơn nghỉ của 10 nhân viên văn phòng có tài khoản: phòng nhân sự lập thay, ban giám đốc duyệt — 6 đã duyệt, 2 chờ duyệt, 1 từ
//     chối, 1 nháp.
//   * Hợp đồng lao động cho nhân viên văn phòng chưa có hợp đồng (phòng nhân sự lập, cho hiệu lực); mức lương giả theo bậc chức danh;
//     8 người có phụ lục tăng lương từ 01/7/2026 đã hiệu lực, 1 phụ lục nháp. Không cấp thêm quyền xem lương cho ai.
//   * Tạm ứng lương: kế toán lập, trình; kế toán trưởng duyệt — 4 đã duyệt, 1 chờ duyệt, 1 bị trả lại. Số tiền giả, số nguyên đồng.
//   * Tệp hồ sơ nhân viên (sơ yếu lý lịch, bằng cấp) là tệp văn bản ghi "tài liệu giả lập".
//   * Công trình đã làm của cán bộ công trường: quản trị nhập, phòng nhân sự xác nhận (người nhập không tự xác nhận).
//   * Ba chỉ tiêu nhập tay; mẫu bộ chỉ tiêu cá nhân văn phòng; bộ chỉ tiêu quý III/2026 của 4 nhân viên văn phòng: theo dõi, nhập giá
//     trị, chốt kỳ, tự đánh giá, phòng nhân sự chỉ định người đánh giá thay quản lý (hồ sơ giả lập chưa ghi quản lý trực tiếp), người đó
//     đánh giá. Bảng thưởng KPI không nạp (là cấu hình tiền thưởng của 368).
//   * Hai biểu mẫu nội bộ (sổ theo dõi xe ra vào công trường; phiếu đề nghị cấp bảo hộ lao động — cần duyệt), ban giám đốc lập.
//   * Văn thư: sổ mặc định của công ty; hai văn bản đến (ngân hàng giả lập, tư vấn giả lập) — văn thư chuyển ban giám đốc cho ý kiến,
//     ban giám đốc giao xử lý (sinh việc); một công văn đi trả lời: phòng hợp đồng soạn, trình, ban giám đốc duyệt, văn thư phát hành.
//   * Họp giao ban công ty: một cuộc đã họp tuần trước có biên bản phát hành (kết luận sinh việc), một chuỗi họp hằng tuần 8 tuần tới.
// - Phần `van-phong:<mã>` cho mỗi dự án có phần tiền (đang thi công, có kỹ thuật hiện trường):
//   * Sổ văn bản của dự án; văn bản đến từ đúng chủ đầu tư của dự án (đôn đốc tiến độ), văn thư chuyển giám đốc dự án, giám đốc dự án
//     giao chỉ huy trưởng xử lý chính, kỹ thuật phối hợp (sinh việc); chỉ huy trưởng soạn văn bản đi trả lời, trình, giám đốc dự án
//     duyệt, văn thư phát hành — dự án thứ lẻ để ở chờ duyệt.
//   * Họp giao ban tuần trước (chủ trì chỉ huy trưởng, thư ký kỹ thuật, có tư vấn giám sát của dự án là người ngoài), đã họp, biên bản
//     ba dòng kết luận (giao kỹ thuật, giao thủ kho hoặc kỹ thuật thứ hai, giao tư vấn giám sát — người ngoài, không sinh việc) đã phát
//     hành; chuỗi giao ban hằng tuần 8 tuần tới.
//   * Hai phiếu hỏi đáp kỹ thuật kỹ thuật hiện trường lập: một đã trả lời và đóng, một đang chờ tư vấn trả lời.
//   * Ba việc chỉ huy trưởng giao kỹ thuật: có người phối hợp, theo dõi, danh mục kiểm, liên kết hợp đồng, nhãn của dự án; kỹ thuật
//     nhận, báo tiến độ, chỉ huy trưởng chấm; một việc xin gia hạn được duyệt; một việc còn chờ nhận. Một việc định kỳ hằng tuần.
//   * Báo cáo tuần nhanh tuần trước: kỹ thuật lập theo hạng mục, gửi, chỉ huy trưởng xác nhận.
//   * Bản ghi biểu mẫu nội bộ: sổ xe ra vào (3 dòng); phiếu cấp bảo hộ lao động đã trình, giám đốc dự án duyệt (dự án thứ chẵn).
// Số tiền, ngày, nội dung đều là giả. Không bật quy tắc pháp lý nào.
import type { ApiClient } from './fake-data-loader.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

/** Mã của ba chỉ tiêu nhập tay GL-8d (dấu hiệu phần toàn công ty đã nạp). */
export const OFFICE_KPI_CODES = ['GL_VP_HO_SO_DUNG_HAN', 'GL_VP_GOP_Y_CAI_TIEN', 'GL_VP_DAO_TAO_GIO'] as const;
/** Mã hai biểu mẫu nội bộ GL-8d. */
export const OFFICE_FORM_CODES = { xe: 'GL-SO-XE', bhld: 'GL-BHLD' } as const;

/** Mã chỉ tiêu kèm hậu tố (bài kiểm thử dùng hậu tố để không trùng giữa các lần chạy). */
export function officeKpiCode(base: string, sfx: string): string {
  return `${base}${sfx.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}`;
}

/** Mã biểu mẫu kèm hậu tố (chữ in hoa, số, gạch ngang; tối đa 20 ký tự). */
export function officeFormCode(base: string, sfx: string): string {
  return `${base}${sfx.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}`.slice(0, 20);
}

/** Lương tháng giả lập theo chức danh (đồng, số nguyên) — bậc do phần mềm chọn cho dữ liệu giả, không phải thang lương của 368. */
export function fakeSalary(title: string): bigint {
  const t = title.toLowerCase();
  if (t.includes('tổng giám đốc') && !t.includes('phó')) return 45_000_000n;
  if (t.includes('phó tổng')) return 38_000_000n;
  if (t.includes('kế toán trưởng') || t.startsWith('trưởng')) return 26_000_000n;
  if (t.startsWith('phó phòng')) return 21_000_000n;
  if (t.includes('kỹ sư')) return 16_500_000n;
  if (t.includes('văn thư') || t.includes('thủ quỹ')) return 10_500_000n;
  return 13_500_000n;
}

/** Phụ lục tăng lương: +8% làm tròn xuống đến 100.000 đồng (cách làm tròn của dữ liệu giả). */
export function raisedSalary(base: bigint): bigint {
  return ((base * 108n) / 100n / 100_000n) * 100_000n;
}

/** Ngày làm việc (thứ Hai – thứ Sáu) gần nhất không trước `iso` + n ngày; dùng cho đơn nghỉ giả lập. */
export function workingDay(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Thứ Hai của tuần chứa `iso` dịch `weeks` tuần. */
export function mondayOf(iso: string, weeks = 0): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  const shift = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - shift + weeks * 7);
  return d.toISOString().slice(0, 10);
}

/** Ngày lễ 2026 giả lập (CHUA-DOI-CHIEU: danh sách ngày nghỉ lễ, Tết theo luật và thông báo hằng năm chưa đối chiếu văn bản gốc). */
export const FAKE_HOLIDAYS_2026: { ngay: string; ten: string }[] = [
  { ngay: '2026-01-01', ten: 'Tết Dương lịch (giả lập)' },
  { ngay: '2026-02-16', ten: 'Nghỉ Tết Nguyên đán (giả lập)' },
  { ngay: '2026-02-17', ten: 'Tết Nguyên đán (giả lập)' },
  { ngay: '2026-02-18', ten: 'Tết Nguyên đán (giả lập)' },
  { ngay: '2026-02-19', ten: 'Tết Nguyên đán (giả lập)' },
  { ngay: '2026-02-20', ten: 'Nghỉ Tết Nguyên đán (giả lập)' },
  { ngay: '2026-04-27', ten: 'Giỗ Tổ Hùng Vương (giả lập)' },
  { ngay: '2026-04-30', ten: 'Ngày Giải phóng miền Nam (giả lập)' },
  { ngay: '2026-05-01', ten: 'Quốc tế Lao động (giả lập)' },
  { ngay: '2026-09-01', ten: 'Nghỉ Quốc khánh (giả lập)' },
  { ngay: '2026-09-02', ten: 'Quốc khánh (giả lập)' },
];

export interface OfficeUser {
  id: string;
  username: string;
  token: () => Promise<string>;
}

export interface OfficeContext {
  api: ApiClient;
  today: string;
  sfx: string;
  data: Json;
  /** Tài khoản theo tên đăng nhập trong tệp (chưa hậu tố). */
  user: (tenDangNhap: string) => Promise<OfficeUser>;
  /** Tài khoản giữ vai trò ở dự án (hoặc toàn công ty). */
  actor: (role: string, projectCode: string) => Promise<OfficeUser>;
  admin: string;
  addDays: (iso: string, n: number) => string;
}

const call = (api: ApiClient, token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? null, token);

/** Chọn thư mục ghi được: ưu tiên tên có "công văn"/"thư từ", rồi thư mục thường đầu tiên. */
function writableFolder(folders: { id: string; ten: string; chiDoc?: boolean; loai?: string }[]): string | null {
  const open = folders.filter((f) => !f.chiDoc && f.loai !== 'TU_GOM');
  return (open.find((f) => /công văn|thư từ|văn bản/i.test(f.ten)) ?? open[0])?.id ?? null;
}

/** Tải dự thảo văn bản đi (tệp văn bản ghi "tài liệu giả lập") vào kho hồ sơ; trả id tài liệu. */
async function uploadDraft(api: ApiClient, token: string, path: string, folderId: string, name: string, summary: string): Promise<string | null> {
  if (!api.upload) return null;
  const doc = await api.upload(path, { thuMucId: folderId, ten: name, trichYeu: summary, chieu: 'DI', loai: 'CONG_VAN_DI', nguoiKy: 'Giám đốc (giả lập)', soVanBan: 'Dự thảo', ngayVanBan: new Date().toISOString().slice(0, 10) }, { name: `${name}.txt`, type: 'text/plain', content: `DỰ THẢO — TÀI LIỆU GIẢ LẬP, không phải văn bản thật.\n${summary}\n${new Date().toISOString()}\n` }, token);
  return doc?.id ?? doc?.taiLieu?.id ?? null;
}
const at = (day: string, hhmm: string) => `${day}T${hhmm}:00+07:00`;

async function employeesByCode(c: OfficeContext, token: string): Promise<Map<string, string>> {
  const rows = (await call(c.api, token, 'GET', '/nhan-vien')) as { id: string; ma: string }[];
  return new Map(rows.map((r) => [r.ma, r.id]));
}

/** Văn phòng có tài khoản: nhân viên văn phòng (khối VAN_PHONG) nối tài khoản trong tệp. */
function officeStaff(data: Json): { nv: Json; tk: Json }[] {
  const byCode = new Map((data.nguoiDung as Json[]).filter((u) => u.maNhanVien && !u.taiKhoanNgoai).map((u) => [u.maNhanVien, u]));
  return (data.nhanVien as Json[]).filter((e) => e.khoi === 'VAN_PHONG' && byCode.has(e.ma)).map((nv) => ({ nv, tk: byCode.get(nv.ma) }));
}

// ================================================================ Phần toàn công ty

export async function loadCompanyOffice(c: OfficeContext): Promise<Record<string, number>> {
  const n: Record<string, number> = {};
  const add = (k: string, v = 1) => (n[k] = (n[k] ?? 0) + v);
  const hr = await c.user('nhansu.tp.gialap');
  const boss = await c.user('tgd.cty.gialap');
  const deputy = await c.user('pgd.thicong.gialap');
  const chief = await c.user('ktt.cty.gialap');
  const accountant = await c.user('ketoan.tonghop.gialap');
  const clerk = await c.user('vanthu.gialap');
  const contracts = await c.user('hopdong.tp.gialap');
  const hrT = await hr.token();
  const emp = await employeesByCode(c, hrT);
  const empId = (ma: string) => {
    const id = emp.get(`${ma}${c.sfx}`) ?? emp.get(ma);
    if (!id) throw new Error(`Không tìm thấy nhân viên giả lập ${ma}.`);
    return id;
  };
  const staff = officeStaff(c.data);
  const year = c.today.slice(0, 4);

  // 1. Ngày lễ (bỏ qua ngày đã có).
  const holidays = new Set((((await call(c.api, hrT, 'GET', `/ngay-le?nam=${year}`)).ngayLe ?? []) as { ngay: string }[]).map((h) => String(h.ngay).slice(0, 10)));
  for (const h of FAKE_HOLIDAYS_2026) {
    if (!h.ngay.startsWith(year) || holidays.has(h.ngay)) continue;
    await call(c.api, hrT, 'POST', '/ngay-le', { ngay: h.ngay, ten: h.ten, huongLuong: true });
    add('ngayLe');
  }

  // 2. Phép năm mọi nhân viên.
  for (const [i, e] of (c.data.nhanVien as Json[]).entries()) {
    await call(c.api, hrT, 'PUT', `/nhan-vien/${empId(e.ma)}/phep-nam/${year}`, {
      duocHuongPhanVan: 120_000, chuyenSangPhanVan: i % 4 === 0 ? 20_000 : 0, canCu: 'Mặc định giả lập 12 ngày/năm (CHUA-DOI-CHIEU với Bộ luật Lao động và nội quy 368)',
    });
    add('phepNam');
  }

  // 3. Đơn nghỉ: 10 người văn phòng có tài khoản.
  const leavePlan = ['DA_DUYET', 'DA_DUYET', 'CHO_DUYET', 'DA_DUYET', 'TU_CHOI', 'DA_DUYET', 'NHAP', 'DA_DUYET', 'CHO_DUYET', 'DA_DUYET'];
  const reasons = ['Việc gia đình (giả lập)', 'Khám sức khỏe định kỳ (giả lập)', 'Đưa con đi học xa (giả lập)', 'Về quê dự đám cưới người thân (giả lập)', 'Nghỉ phép năm (giả lập)'];
  for (const [i, s] of staff.filter((x) => !['nhansu.tp.gialap', 'tgd.cty.gialap'].includes(x.tk.tenDangNhap)).slice(0, leavePlan.length).entries()) {
    const state = leavePlan[i]!;
    const from = state === 'DA_DUYET' ? workingDay(c.today, -40 + i * 3) : workingDay(c.today, 7 + i);
    const kind = i === 3 ? 'NGHI_OM' : 'PHEP_NAM';
    const req = await call(c.api, hrT, 'POST', '/don-nghi', { nhanVienId: empId(s.nv.ma), kyHieu: kind, tuNgay: from, denNgay: i % 3 === 0 ? workingDay(from, 1) : from, nuaNgayCuoi: i === 5, lyDo: reasons[i % reasons.length] });
    add('donNghi');
    if (state === 'NHAP') continue;
    await call(c.api, hrT, 'POST', `/don-nghi/${req.id}/gui`, {});
    if (state === 'CHO_DUYET') continue;
    const bossT = await boss.token();
    if (state === 'TU_CHOI') await call(c.api, bossT, 'POST', `/don-nghi/${req.id}/tu-choi`, { yKien: 'Trùng đợt chốt hồ sơ thanh toán cuối tháng, đề nghị dời sang tuần sau (giả lập).' });
    else await call(c.api, bossT, 'POST', `/don-nghi/${req.id}/duyet`, { yKien: 'Đồng ý (giả lập).' });
  }

  // 4. Hợp đồng lao động văn phòng (người chưa có hợp đồng), phụ lục tăng lương.
  const existing = (await call(c.api, hrT, 'GET', '/hop-dong-lao-dong')) as { nhanVienId: string }[];
  const hasContract = new Set(existing.map((x) => x.nhanVienId));
  const office = (c.data.nhanVien as Json[]).filter((e) => e.khoi !== 'CONG_TRUONG');
  let raised = 0;
  for (const [i, e] of office.entries()) {
    const id = empId(e.ma);
    if (hasContract.has(id)) continue;
    const base = fakeSalary(e.chucDanh);
    const fixed = i % 3 === 2;
    const start = `${2019 + (i % 6)}-0${1 + (i % 9)}-01`;
    const contract = await call(c.api, hrT, 'POST', `/nhan-vien/${id}/hop-dong-lao-dong`, {
      so: `${String(i + 1).padStart(3, '0')}/${start.slice(0, 4)}/HĐLĐ-GL${c.sfx}`, loai: fixed ? 'XAC_DINH_THOI_HAN' : 'KHONG_XAC_DINH_THOI_HAN', ngayKy: start, hieuLucTu: start,
      hieuLucDen: fixed ? `${Number(year) + 1}-12-31` : null, noiLamViec: 'Trụ sở công ty (giả lập)', luong: base.toString(), donViLuong: 'THANG',
      phuCap: [{ thanhPhan: 'Phụ cấp ăn trưa (giả lập)', soTien: '730000' }, ...(e.chucDanh.startsWith('Trưởng') || e.chucDanh.startsWith('Phó') ? [{ thanhPhan: 'Phụ cấp trách nhiệm (giả lập)', soTien: '2000000' }] : [])],
      luongDongBaoHiem: base.toString(), ghiChu: 'Hợp đồng lao động giả lập',
    });
    await call(c.api, hrT, 'POST', `/hop-dong-lao-dong/${contract.id}/hieu-luc`, {});
    add('hopDongLaoDong');
    if (raised < 9 && i % 2 === 0) {
      const amend = await call(c.api, hrT, 'POST', `/hop-dong-lao-dong/${contract.id}/phu-luc`, {
        so: `PL01-${String(i + 1).padStart(3, '0')}${c.sfx}`, ngayKy: `${year}-06-25`, hieuLucTu: `${year}-07-01`,
        thayDoi: { luong: raisedSalary(base).toString() }, ghiChu: 'Điều chỉnh lương định kỳ giữa năm (giả lập)',
      });
      const amendNo = `PL01-${String(i + 1).padStart(3, '0')}${c.sfx}`;
      const amendId = ((amend.phuLuc ?? []) as { id: string; so: string }[]).find((x) => x.so === amendNo)?.id ?? amend.id;
      if (raised < 8) await call(c.api, hrT, 'POST', `/phu-luc-hop-dong-lao-dong/${amendId}/hieu-luc`, {});
      raised++;
      add('phuLucHopDong');
    }
  }

  // 5. Tạm ứng lương: kế toán lập, trình; kế toán trưởng duyệt.
  const accT = await accountant.token();
  const chiefT = await chief.token();
  const advancePlan = ['DA_DUYET', 'DA_DUYET', 'CHO_DUYET', 'DA_DUYET', 'TRA_LAI', 'DA_DUYET'];
  const advanceStaff = staff.filter((x) => !['ketoan.tonghop.gialap', 'ktt.cty.gialap'].includes(x.tk.tenDangNhap));
  for (const [i, state] of advancePlan.entries()) {
    const s = advanceStaff[(i * 3) % advanceStaff.length]!;
    const adv = await call(c.api, accT, 'POST', '/tam-ung-luong', {
      nhanVienId: empId(s.nv.ma), ngay: c.addDays(c.today, -20 + i * 2), soTien: String(2_000_000 + i * 1_000_000), lyDo: i % 2 ? 'Chi tiêu gia đình đột xuất (giả lập)' : 'Đóng học phí cho con (giả lập)',
    });
    await call(c.api, accT, 'POST', `/tam-ung-luong/${adv.id}/trinh`, {});
    add('tamUngLuong');
    if (state === 'CHO_DUYET') continue;
    const path = state === 'TRA_LAI' ? 'tu-choi' : 'duyet';
    let out = await call(c.api, chiefT, 'POST', `/tam-ung-luong/${adv.id}/${path}`, { yKien: state === 'TRA_LAI' ? 'Đã tạm ứng trong tháng, đề nghị chờ kỳ sau (giả lập).' : 'Đồng ý (giả lập).' });
    // Bảng hạn mức có thể cần thêm cấp duyệt: ban giám đốc duyệt tiếp.
    if (out.trangThai === 'CHO_DUYET') out = await call(c.api, await boss.token(), 'POST', `/tam-ung-luong/${adv.id}/${path}`, { yKien: 'Đồng ý (giả lập).' });
  }

  // 6. Tệp hồ sơ nhân viên.
  if (c.api.upload) {
    for (const e of (c.data.nhanVien as Json[]).slice(0, 30)) {
      await c.api.upload(`/nhan-vien/${empId(e.ma)}/tep`, { nhom: 'SO_YEU_LY_LICH' }, { name: `so-yeu-ly-lich-${e.ma}.txt`, type: 'text/plain', content: `SƠ YẾU LÝ LỊCH — TÀI LIỆU GIẢ LẬP, không phải hồ sơ thật.\nHọ tên: ${e.hoTen}\nChức danh: ${e.chucDanh}\n` }, hrT);
      add('tepHoSo');
      if (e.khoi !== 'CONG_TRUONG' || e.chucDanh.startsWith('Chỉ huy')) {
        await c.api.upload(`/nhan-vien/${empId(e.ma)}/tep`, { nhom: 'BANG_CAP' }, { name: `bang-cap-${e.ma}.txt`, type: 'text/plain', content: `BẰNG TỐT NGHIỆP — TÀI LIỆU GIẢ LẬP.\nHọ tên: ${e.hoTen}\n` }, hrT);
        add('tepHoSo');
      }
    }
  }

  // 7. Công trình đã làm của chỉ huy trưởng: dự án đã đóng của bộ giả lập; quản trị nhập, phòng nhân sự xác nhận.
  const projects = (await call(c.api, c.admin, 'GET', '/du-an')) as { id: string; code: string }[];
  const closed = (c.data.duAn as Json[]).filter((p) => ['HOAN_THANH_BAO_HANH', 'QUYET_TOAN'].includes(p.giaiDoan));
  const managers = (c.data.nhanVien as Json[]).filter((e) => e.chucDanh.startsWith('Chỉ huy trưởng'));
  for (const [i, e] of managers.entries()) {
    const p = closed[i % closed.length];
    const projectId = p ? projects.find((x) => x.code === `${p.ma}${c.sfx}`)?.id ?? null : null;
    const row = await call(c.api, c.admin, 'POST', `/nhan-vien/${empId(e.ma)}/cong-trinh`, {
      duAnId: projectId, tenCongTrinh: projectId ? null : `Cầu giả lập số ${i + 1}`, loaiCongTrinh: 'GIAO_THONG', vaiTro: 'Chỉ huy trưởng công trường',
      tuNgay: `${2021 + (i % 3)}-03-01`, denNgay: `${2022 + (i % 3)}-11-30`, chuDauTu: projectId ? null : 'Ban QLDA giả lập',
    });
    add('congTrinhDaLam');
    if (i % 3 !== 2) await call(c.api, hrT, 'POST', `/cong-trinh-da-lam/${row.id}/xac-nhan`, {});
    const older = await call(c.api, c.admin, 'POST', `/nhan-vien/${empId(e.ma)}/cong-trinh`, {
      tenCongTrinh: `Đường tỉnh giả lập ĐT-${500 + i}`, loaiCongTrinh: 'GIAO_THONG', vaiTro: 'Kỹ thuật thi công', tuNgay: `${2016 + (i % 3)}-05-01`, denNgay: `${2018 + (i % 3)}-08-31`, chuDauTu: 'Sở Giao thông giả lập',
    });
    add('congTrinhDaLam');
    if (i % 2 === 0) await call(c.api, hrT, 'POST', `/cong-trinh-da-lam/${older.id}/xac-nhan`, {});
  }

  // 8. Chỉ tiêu nhập tay, mẫu cá nhân, bộ quý III của 4 nhân viên văn phòng và các bước đánh giá.
  const bossT = await boss.token();
  const defs = [
    { ma: OFFICE_KPI_CODES[0], ten: 'Tỷ lệ hồ sơ nộp đúng hạn (giả lập)', donVi: 'PHAN_VAN', chieuTot: 'CAO_TOT', moTa: 'Phòng ban tự tổng hợp hằng quý (giả lập).' },
    { ma: OFFICE_KPI_CODES[1], ten: 'Số góp ý cải tiến được áp dụng (giả lập)', donVi: 'SO_LUONG', chieuTot: 'CAO_TOT', moTa: null },
    { ma: OFFICE_KPI_CODES[2], ten: 'Số giờ đào tạo trong kỳ (giả lập)', donVi: 'SO_LUONG', chieuTot: 'CAO_TOT', moTa: null },
  ];
  for (const d of defs) {
    await call(c.api, bossT, 'POST', '/chi-tieu/dinh-nghia', { ...d, ma: officeKpiCode(d.ma, c.sfx), apDung: ['CA_NHAN'] });
    add('chiTieu');
  }
  const kpiCode = (i: number) => officeKpiCode(OFFICE_KPI_CODES[i]!, c.sfx);
  const template = await call(c.api, hrT, 'POST', '/chi-tieu/mau', {
    ten: `Bộ chỉ tiêu cá nhân khối văn phòng (giả lập)${c.sfx}`, doiTuong: 'CA_NHAN', chucDanhId: null,
    dong: [
      { maChiTieu: kpiCode(0), mucTieu: 9000, trongSoPhanVan: 5000, bac: [{ nguong: '0', diem: '0' }, { nguong: '8000', diem: '7' }, { nguong: '9500', diem: '10' }] },
      { maChiTieu: kpiCode(1), mucTieu: 2, trongSoPhanVan: 3000, bac: [{ nguong: '0', diem: '0' }, { nguong: '1', diem: '7' }, { nguong: '3', diem: '10' }] },
      { maChiTieu: kpiCode(2), mucTieu: 8, trongSoPhanVan: 2000, bac: [{ nguong: '0', diem: '0' }, { nguong: '4', diem: '6' }, { nguong: '8', diem: '10' }] },
    ],
  });
  const reviewees = staff.filter((x) => !['nhansu.tp.gialap', 'tgd.cty.gialap', 'pgd.thicong.gialap'].includes(x.tk.tenDangNhap)).slice(0, 4);
  const qStart = `${year}-07-01`;
  const qEnd = `${year}-09-30`;
  for (const [i, s] of reviewees.entries()) {
    const card = await call(c.api, hrT, 'POST', '/chi-tieu/bo', { doiTuong: 'CA_NHAN', nhanVienId: empId(s.nv.ma), loaiKy: 'QUY', tuNgay: qStart, denNgay: qEnd, mauId: template.id, ghiChu: 'Bộ chỉ tiêu quý III giả lập' });
    add('boChiTieu');
    await call(c.api, hrT, 'POST', `/chi-tieu/bo/${card.id}/theo-doi`, {});
    const full = await call(c.api, hrT, 'GET', `/chi-tieu/bo/${card.id}`);
    const values = [9200 - i * 600, 2 - (i % 2), 8 - i];
    for (const [k, line] of (full.dong as { id: string; maChiTieu: string }[]).entries()) {
      await call(c.api, hrT, 'POST', `/chi-tieu/bo/${card.id}/dong/${line.id}/nhap-tay`, { giaTri: String(values[k] ?? 0), minhChung: 'Tổng hợp của phòng nhân sự quý III (giả lập).' });
    }
    await call(c.api, hrT, 'POST', `/chi-tieu/bo/${card.id}/chot`, {});
    if (i === 3) continue; // một bộ còn chờ đánh giá
    const self = await c.user(s.tk.tenDangNhap);
    await call(c.api, await self.token(), 'POST', `/chi-tieu/bo/${card.id}/tu-danh-gia`, { nhanXet: 'Hoàn thành phần lớn công việc được giao trong quý (giả lập).' });
    const reviewer = i % 2 === 0 ? deputy : boss;
    await call(c.api, hrT, 'POST', `/chi-tieu/bo/${card.id}/chi-dinh-quan-ly`, { nguoiId: reviewer.id, lyDo: 'Hồ sơ giả lập chưa ghi quản lý trực tiếp; chỉ định lãnh đạo phụ trách khối đánh giá thay.' });
    await call(c.api, await reviewer.token(), 'POST', `/chi-tieu/bo/${card.id}/quan-ly-danh-gia`, { nhanXet: i === 2 ? 'Cần cải thiện tiến độ nộp hồ sơ (giả lập).' : 'Đạt yêu cầu (giả lập).' });
    add('danhGiaCaNhan', 2);
  }

  await loadCompanyOfficeTail(c, add);
  return n;
}

/**
 * Phần toàn công ty từ mục 9 (biểu mẫu nội bộ, văn thư, nhãn việc, họp giao ban). GD-21b: tách riêng để lần nạp hỏng sau mục 8 (máy chạy
 * thử: 404 khi tự đánh giá chỉ tiêu vì tài khoản chưa nối nhân viên) nạp tiếp được phần này mà không làm lại mục 1–8.
 */
export async function loadCompanyOfficeTail(c: OfficeContext, add: (k: string, v?: number) => void = () => undefined): Promise<void> {
  const hr = await c.user('nhansu.tp.gialap');
  const boss = await c.user('tgd.cty.gialap');
  const chief = await c.user('ktt.cty.gialap');
  const clerk = await c.user('vanthu.gialap');
  const contracts = await c.user('hopdong.tp.gialap');
  const bossT = await boss.token();
  const year = c.today.slice(0, 4);
  // 9. Biểu mẫu nội bộ.
  const formCode = (code: string) => officeFormCode(code, c.sfx);
  await call(c.api, bossT, 'POST', '/bieu-mau-noi-bo', {
    ma: formCode(OFFICE_FORM_CODES.xe), ten: 'Sổ theo dõi xe ra vào công trường (giả lập)', loai: 'SO_THEO_DOI', moTa: 'Bảo vệ, kỹ thuật ghi mỗi lượt xe chở vật liệu ra vào.', canDuyet: false,
    truong: [
      { ma: 'bien_so', nhan: 'Biển số xe', loai: 'VAN_BAN', batBuoc: true },
      { ma: 'ngay', nhan: 'Ngày', loai: 'NGAY', batBuoc: true },
      { ma: 'hang', nhan: 'Hàng chở', loai: 'CHON', batBuoc: true, luaChon: ['Đá dăm', 'Cát', 'Xi măng', 'Thép', 'Bê tông thương phẩm', 'Khác'] },
      { ma: 'khoi_luong', nhan: 'Khối lượng', loai: 'SO', donVi: 'm3', batBuoc: false },
      { ma: 'co_phieu', nhan: 'Có phiếu giao hàng', loai: 'CO_KHONG', batBuoc: false },
    ],
    vaiTroNhap: ['KY_THUAT_HIEN_TRUONG', 'THU_KHO', 'CHI_HUY_TRUONG'],
  });
  await call(c.api, bossT, 'POST', '/bieu-mau-noi-bo', {
    ma: formCode(OFFICE_FORM_CODES.bhld), ten: 'Phiếu đề nghị cấp bảo hộ lao động (giả lập)', loai: 'BIEU_MAU', moTa: 'Chỉ huy trưởng đề nghị, giám đốc dự án duyệt.', canDuyet: true,
    truong: [
      { ma: 'noi_dung', nhan: 'Nội dung đề nghị', loai: 'VAN_BAN', batBuoc: true },
      { ma: 'so_bo', nhan: 'Số bộ', loai: 'SO', donVi: 'bộ', batBuoc: true },
      { ma: 'ngay_can', nhan: 'Ngày cần', loai: 'NGAY', batBuoc: true },
    ],
    vaiTroNhap: ['CHI_HUY_TRUONG', 'KY_THUAT_HIEN_TRUONG'],
  });
  add('bieuMau', 2);

  // 10. Văn thư công ty.
  const clerkT = await clerk.token();
  await call(c.api, clerkT, 'POST', '/van-thu/so/mac-dinh', { phamVi: 'CONG_TY', nam: Number(year) });
  const books = (await call(c.api, clerkT, 'GET', `/van-thu/so?phamVi=CONG_TY&nam=${year}`)) as { id: string; ma?: string; code?: string; chieu?: string; direction?: string }[];
  const bookOf = (dir: string) => books.find((b) => (b.chieu ?? b.direction) === dir && /(VBDEN|CVDI|QD)$/.test(String(b.ma ?? b.code)))
    ?? books.find((b) => (b.chieu ?? b.direction) === dir);
  const partners = (await call(c.api, c.admin, 'GET', '/doi-tac')) as { id: string; code: string }[];
  const partnerId = (khoa: string) => {
    const p = (c.data.doiTac as Json[]).find((x) => x.khoa === khoa);
    return p ? partners.find((r) => r.code === `${p.ma}${c.sfx}`)?.id ?? null : null;
  };
  const bank = (c.data.doiTac as Json[]).find((x) => [x.vaiTro].flat().includes('NGAN_HANG'));
  const incoming = [
    { from: bank?.khoa, trichYeu: 'V/v gia hạn bảo lãnh thực hiện hợp đồng sắp hết hiệu lực (giả lập)', to: contracts },
    { from: (c.data.doiTac as Json[]).find((x) => [x.vaiTro].flat().includes('TU_VAN'))?.khoa, trichYeu: 'V/v đề nghị bổ sung hồ sơ năng lực nhân sự chủ chốt (giả lập)', to: hr },
  ];
  const inBook = bookOf('DEN');
  const outBook = bookOf('DI');
  let firstIncoming: string | null = null;
  for (const [i, doc] of incoming.entries()) {
    if (!inBook) break;
    const entry = await call(c.api, clerkT, 'POST', `/van-thu/so/${inBook.id}/vao-so`, {
      trichYeu: doc.trichYeu, soKyHieuGoc: `${120 + i}/2026/CV-GL`, ngayVanBan: c.addDays(c.today, -6 + i), ngayDen: c.addDays(c.today, -5 + i), noiGuiDoiTacId: doc.from ? partnerId(doc.from) ?? undefined : undefined,
      noiGui: doc.from ? undefined : 'Đơn vị giả lập', doKhan: i === 0 ? 'KHAN' : 'THUONG', soTrang: 2, soBan: 1, hanXuLy: c.addDays(c.today, 5 + i),
    });
    firstIncoming ??= entry.id;
    await call(c.api, clerkT, 'POST', `/van-thu/muc/${entry.id}/chuyen-xu-ly`, { nguoiNhan: [{ nguoiId: boss.id, vaiTro: 'CHO_Y_KIEN' }] });
    await call(c.api, bossT, 'POST', `/van-thu/muc/${entry.id}/chuyen-xu-ly`, {
      yKienChiDao: 'Giao phòng chủ trì xử lý, báo cáo kết quả trước hạn (giả lập).', han: c.addDays(c.today, 5 + i),
      nguoiNhan: [{ nguoiId: doc.to.id, vaiTro: 'XU_LY_CHINH' }, { nguoiId: chief.id, vaiTro: 'DE_BIET' }],
    });
    add('vanBanDen');
  }
  if (outBook) {
    const contractsT = await contracts.token();
    await call(c.api, clerkT, 'POST', '/kho-ho-so/cong-ty/bo-sung-tu-mau', {});
    const folder = writableFolder((await call(c.api, contractsT, 'GET', '/kho-ho-so/thu-muc?phamVi=CONG_TY')) as never);
    const summaryOut = 'V/v gửi hồ sơ gia hạn bảo lãnh thực hiện hợp đồng (giả lập)';
    const docId = folder ? await uploadDraft(c.api, contractsT, '/kho-ho-so/tai-lieu', folder, `Du thao cong van gia han bao lanh${c.sfx}`, summaryOut) : null;
    const draft = await call(c.api, contractsT, 'POST', `/van-thu/so/${outBook.id}/du-thao`, {
      taiLieuId: docId ?? undefined,
      trichYeu: 'V/v gửi hồ sơ gia hạn bảo lãnh thực hiện hợp đồng (giả lập)', ngayVanBan: c.today, nguoiKy: 'Tổng giám đốc (giả lập)', doKhan: 'KHAN', soTrang: 1, soBan: 2,
      traLoiChoId: firstIncoming ?? undefined, noiNhan: bank && partnerId(bank.khoa) ? [{ loai: 'DOI_TAC', id: partnerId(bank.khoa), ten: bank.ten }] : [{ loai: 'KHAC', ten: 'Ngân hàng giả lập' }],
    });
    if (docId) {
      await call(c.api, contractsT, 'POST', `/van-thu/muc/${draft.id}/trinh`, {});
      await call(c.api, bossT, 'POST', `/van-thu/muc/${draft.id}/duyet`, { yKien: 'Đồng ý phát hành (giả lập).' });
      await call(c.api, clerkT, 'POST', `/van-thu/muc/${draft.id}/phat-hanh`, { ngayPhatHanh: c.today, cachGui: 'THU_DIEN_TU' });
    }
    add('vanBanDi');
  }

  // 11. Nhãn việc công ty; họp giao ban công ty: một cuộc đã họp tuần trước có biên bản, một chuỗi hằng tuần.
  // GD-21b: phần này có thể chạy lại (nạp tiếp sau lần hỏng): nhãn cùng tên đã có thì dùng lại.
  const labelName = `Ưu tiên quý IV (giả lập)${c.sfx}`;
  const existingLabel = (((await call(c.api, bossT, 'GET', '/cong-viec/nhan')).nhan ?? []) as { id: string; ten: string; phamVi?: string }[]).find((x) => x.ten === labelName);
  const label = existingLabel ?? (await call(c.api, bossT, 'POST', '/cong-viec/nhan', { ten: labelName, mau: 'dp-mau-3', phamVi: 'CONG_TY' }));
  add('nhanViec');
  const heads = ['hopdong.tp.gialap', 'ktt.cty.gialap', 'nhansu.tp.gialap', 'vattu.tp.gialap', 'pgd.thicong.gialap'];
  const people = [] as OfficeUser[];
  for (const u of heads) people.push(await c.user(u));
  const lastMonday = mondayOf(c.today, -1);
  const held = await call(c.api, bossT, 'POST', '/cuoc-hop', {
    tieuDe: 'Giao ban công ty tuần (giả lập)', loai: 'GIAO_BAN_TUAN', chuongTrinh: '1. Tình hình thi công các dự án\n2. Thu hồi công nợ\n3. Nhân sự, hồ sơ năng lực', chuTriId: boss.id, thuKyId: hr.id,
    batDau: at(lastMonday, '08:00'), ketThuc: at(lastMonday, '10:00'), diaDiem: 'Phòng họp tầng 3, trụ sở (giả lập)',
    nguoiDu: people.map((p) => ({ nguoiDungId: p.id, batBuoc: true })), lienKet: [{ loai: 'KHAC', ma: 'GIAO-BAN-CTY', nhan: 'Báo cáo tuần các dự án (giả lập)' }],
  });
  const heldFull = await call(c.api, bossT, 'GET', `/cuoc-hop/${held.id}`);
  await call(c.api, bossT, 'POST', `/cuoc-hop/${held.id}/da-hop`, {
    nguoiDu: (heldFull.nguoiDu as { id: string; nguoiDungId: string | null }[]).filter((a) => a.nguoiDungId).map((a, k) => ({ id: a.id, coMat: k === 3 ? 'VANG' : 'CO_MAT' })),
  });
  await call(c.api, await hr.token(), 'PUT', `/cuoc-hop/${held.id}/bien-ban`, {
    yKien: 'Các phòng báo cáo theo chương trình (giả lập).', ketLuan: 'Giao các phòng thực hiện các việc dưới đây (giả lập).',
    dong: [
      { noiDung: 'Rà soát công nợ phải thu quá hạn của các dự án, đề xuất biện pháp thu hồi', nguoiThucHienId: chief.id, han: c.addDays(c.today, 7), uuTien: 'CAO' },
      { noiDung: 'Cập nhật hồ sơ năng lực nhân sự chủ chốt cho hồ sơ dự thầu quý I', nguoiThucHienId: hr.id, han: c.addDays(c.today, 10) },
      { noiDung: 'Lập kế hoạch gia hạn bảo lãnh sắp hết hiệu lực', nguoiThucHienId: contracts.id, han: c.addDays(c.today, 5), uuTien: 'KHAN' },
    ],
  });
  await call(c.api, bossT, 'POST', `/cuoc-hop/${held.id}/bien-ban/phat-hanh`, { xacNhanQuaTai: true });
  add('cuocHop');
  const nextMonday = mondayOf(c.today, 1);
  await call(c.api, bossT, 'POST', '/cuoc-hop', {
    tieuDe: 'Giao ban công ty sáng thứ Hai (giả lập)', loai: 'GIAO_BAN_TUAN', chuongTrinh: 'Báo cáo tuần của các phòng và các dự án', chuTriId: boss.id, thuKyId: hr.id,
    batDau: at(nextMonday, '08:00'), ketThuc: at(nextMonday, '09:30'), diaDiem: 'Phòng họp tầng 3, trụ sở (giả lập)',
    nguoiDu: people.map((p) => ({ nguoiDungId: p.id, batBuoc: true })), lienKet: [{ loai: 'KHAC', ma: 'GIAO-BAN-CTY', nhan: 'Báo cáo tuần các dự án (giả lập)' }],
    lap: { quyLuat: 'HANG_TUAN', thu: 1, tuNgay: nextMonday, denNgay: c.addDays(nextMonday, 7 * 8) },
  });
  add('chuoiHop');
  // Gắn nhãn công ty cho các việc vừa sinh từ biên bản.
  const generated = (await call(c.api, bossT, 'GET', `/cuoc-hop/${held.id}/bien-ban`)) as Json;
  const taskIds = collectTaskIds(generated);
  for (const id of taskIds) await call(c.api, bossT, 'POST', `/cong-viec/${id}/gan-nhan`, { nhanId: label.id }).catch(() => undefined);
}

/** Lấy id việc đã sinh từ biên bản (dòng kết luận có `viecId`). */
function collectTaskIds(view: Json): string[] {
  const out: string[] = [];
  const walk = (x: Json) => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) return x.forEach(walk);
    if (typeof x.viecId === 'string') out.push(x.viecId);
    Object.values(x).forEach(walk);
  };
  walk(view);
  return [...new Set(out)];
}

// ================================================================ Phần từng dự án

export interface ProjectOfficeSpec {
  code: string;
  index: number;
  projectId: string;
  contractId: string | null;
  /** Tên tư vấn giám sát và id chủ đầu tư (đối tác) của dự án. */
  supervisorName: string;
  ownerPartnerId: string | null;
  ownerName: string;
}

interface WbsNode { id: string; name: string; code: string; children?: WbsNode[] }

function leaves(nodes: WbsNode[]): WbsNode[] {
  const out: WbsNode[] = [];
  const walk = (list: WbsNode[]) => list.forEach((x) => (x.children?.length ? walk(x.children) : out.push(x)));
  walk(nodes);
  return out;
}

export async function loadProjectOffice(c: OfficeContext, s: ProjectOfficeSpec): Promise<Record<string, number>> {
  const n: Record<string, number> = {};
  const add = (k: string, v = 1) => (n[k] = (n[k] ?? 0) + v);
  const manager = await c.actor('CHI_HUY_TRUONG', s.code);
  const engineer = await c.actor('KY_THUAT_HIEN_TRUONG', s.code);
  const director = await c.actor('GIAM_DOC_DU_AN', s.code);
  const clerk = await c.user('vanthu.gialap');
  const keeperSpec = (c.data.nguoiDung as Json[]).find((u) => u.vaiTro === 'THU_KHO' && u.duAn.includes(s.code));
  const keeper = keeperSpec ? await c.user(keeperSpec.tenDangNhap) : null;
  const mT = await manager.token();
  const eT = await engineer.token();
  const dT = await director.token();
  const clerkT = await clerk.token();
  const year = c.today.slice(0, 4);

  // 1. Văn thư dự án.
  await call(c.api, clerkT, 'POST', '/van-thu/so/mac-dinh', { phamVi: 'DU_AN', duAnId: s.projectId, nam: Number(year) });
  const books = (await call(c.api, clerkT, 'GET', `/van-thu/so?phamVi=DU_AN&duAnId=${s.projectId}&nam=${year}`)) as { id: string; chieu?: string; direction?: string }[];
  const inBook = books.find((b) => (b.chieu ?? b.direction) === 'DEN');
  const outBook = books.find((b) => (b.chieu ?? b.direction) === 'DI');
  let incomingId: string | null = null;
  if (inBook) {
    const entry = await call(c.api, clerkT, 'POST', `/van-thu/so/${inBook.id}/vao-so`, {
      trichYeu: `V/v đôn đốc tiến độ thi công và bổ sung biện pháp bảo đảm an toàn giao thông dự án ${s.code} (giả lập)`, soKyHieuGoc: `${200 + s.index}/BQLDA-KT`,
      ngayVanBan: c.addDays(c.today, -4), ngayDen: c.addDays(c.today, -3), noiGuiDoiTacId: s.ownerPartnerId ?? undefined, noiGui: s.ownerPartnerId ? undefined : s.ownerName,
      doKhan: 'KHAN', soTrang: 2, soBan: 1, hopDongId: s.contractId ?? undefined, hanXuLy: c.addDays(c.today, 4),
    });
    incomingId = entry.id;
    await call(c.api, clerkT, 'POST', `/van-thu/muc/${entry.id}/chuyen-xu-ly`, { nguoiNhan: [{ nguoiId: director.id, vaiTro: 'CHO_Y_KIEN' }] });
    await call(c.api, dT, 'POST', `/van-thu/muc/${entry.id}/chuyen-xu-ly`, {
      yKienChiDao: 'Chỉ huy trưởng lập kế hoạch tăng ca, bổ sung biển báo, trả lời chủ đầu tư trước hạn (giả lập).', han: c.addDays(c.today, 4),
      nguoiNhan: [{ nguoiId: manager.id, vaiTro: 'XU_LY_CHINH' }, { nguoiId: engineer.id, vaiTro: 'PHOI_HOP' }],
    });
    add('vanBanDen');
  }
  if (outBook) {
    // GD-21c: dự án nạp trước khi có mẫu thư mục hồ sơ (máy chạy thử, dự án tạo 28/11) chưa có thư mục nào → bổ sung từ mẫu trước.
    await call(c.api, c.admin, 'POST', `/du-an/${s.projectId}/ho-so/bo-sung-tu-mau`, {});
    const folder = writableFolder((await call(c.api, mT, 'GET', `/du-an/${s.projectId}/ho-so/thu-muc`)) as never);
    const summaryOut = `V/v báo cáo kế hoạch đẩy nhanh tiến độ thi công dự án ${s.code} (giả lập)`;
    const docId = folder ? await uploadDraft(c.api, mT, `/du-an/${s.projectId}/ho-so/tai-lieu`, folder, `Du thao bao cao tien do ${s.code}${c.sfx}`, summaryOut) : null;
    const draft = await call(c.api, mT, 'POST', `/van-thu/so/${outBook.id}/du-thao`, {
      taiLieuId: docId ?? undefined,
      trichYeu: `V/v báo cáo kế hoạch đẩy nhanh tiến độ thi công dự án ${s.code} (giả lập)`, ngayVanBan: c.today, nguoiKy: 'Giám đốc dự án (giả lập)', soTrang: 3, soBan: 2,
      traLoiChoId: incomingId ?? undefined, hopDongId: s.contractId ?? undefined,
      noiNhan: s.ownerPartnerId ? [{ loai: 'DOI_TAC', id: s.ownerPartnerId, ten: s.ownerName }] : [{ loai: 'KHAC', ten: s.ownerName }],
    });
    // Không tải được dự thảo (không có thư mục ghi được) thì để mục ở trạng thái dự thảo: không trình được khi chưa có tệp dự thảo.
    if (docId) await call(c.api, mT, 'POST', `/van-thu/muc/${draft.id}/trinh`, {});
    if (docId && s.index % 2 === 0) {
      // Bảng duyệt văn bản đi mặc định: cấp 1 là ban giám đốc (phó tổng phụ trách thi công duyệt).
      await call(c.api, await (await c.user('pgd.thicong.gialap')).token(), 'POST', `/van-thu/muc/${draft.id}/duyet`, { yKien: 'Đồng ý (giả lập).' });
      await call(c.api, clerkT, 'POST', `/van-thu/muc/${draft.id}/phat-hanh`, { ngayPhatHanh: c.today, cachGui: 'GIAY' });
    }
    add('vanBanDi');
  }

  // 2. Họp giao ban tuần trước (đã họp, biên bản phát hành) và chuỗi giao ban tuần tới.
  const attendees = [{ nguoiDungId: engineer.id, batBuoc: true }, { nguoiDungId: director.id, batBuoc: false }, ...(keeper ? [{ nguoiDungId: keeper.id, batBuoc: true }] : []), { hoTen: `Đại diện ${s.supervisorName}`, donVi: s.supervisorName }];
  const links = s.contractId ? [{ loai: 'HOP_DONG', ma: s.contractId, nhan: `Hợp đồng nhận thầu dự án ${s.code}` }] : [];
  const lastMonday = mondayOf(c.today, -1);
  const held = await call(c.api, mT, 'POST', '/cuoc-hop', {
    tieuDe: `Giao ban công trường ${s.code} (giả lập)`, loai: 'GIAO_BAN_TUAN', chuongTrinh: '1. Kết quả thi công tuần\n2. Vật tư, máy\n3. An toàn, vệ sinh môi trường\n4. Kế hoạch tuần tới',
    chuTriId: manager.id, thuKyId: engineer.id, batDau: at(lastMonday, '07:30'), ketThuc: at(lastMonday, '08:30'), diaDiem: `Lán trại ban chỉ huy ${s.code} (giả lập)`, duAnId: s.projectId,
    nguoiDu: attendees, lienKet: links,
  });
  const full = await call(c.api, mT, 'GET', `/cuoc-hop/${held.id}`);
  await call(c.api, mT, 'POST', `/cuoc-hop/${held.id}/da-hop`, {
    nguoiDu: (full.nguoiDu as { id: string; nguoiDungId: string | null }[]).map((a) => ({ id: a.id, coMat: a.nguoiDungId === director.id && s.index % 2 ? 'UY_QUYEN' : 'CO_MAT', ...(a.nguoiDungId === director.id && s.index % 2 ? { tenNguoiDuThay: 'Phó giám đốc dự án (giả lập)' } : {}) })),
  });
  await call(c.api, eT, 'PUT', `/cuoc-hop/${held.id}/bien-ban`, {
    yKien: 'Tư vấn giám sát nhắc bổ sung biển báo tại điểm giao cắt; thủ kho báo tồn xi măng còn 4 ngày (giả lập).',
    ketLuan: 'Thống nhất kế hoạch tuần tới; giao các việc dưới đây (giả lập).',
    dong: [
      { noiDung: 'Lập biện pháp tổ chức giao thông tại điểm giao cắt, trình tư vấn giám sát', nguoiThucHienId: engineer.id, han: c.addDays(c.today, 3), uuTien: 'CAO', duAnId: s.projectId },
      { noiDung: keeper ? 'Đề xuất bổ sung xi măng, cát cho tuần tới' : 'Tổng hợp nhu cầu vật tư tuần tới', nguoiThucHienId: (keeper ?? engineer).id, han: c.addDays(c.today, 2), duAnId: s.projectId },
      { noiDung: 'Kiểm tra, ký xác nhận khối lượng đắp nền đợt này', tenNguoiNgoai: `Đại diện ${s.supervisorName}`, han: c.addDays(c.today, 5) },
    ],
  });
  await call(c.api, mT, 'POST', `/cuoc-hop/${held.id}/bien-ban/phat-hanh`, { xacNhanQuaTai: true });
  add('cuocHop');
  const nextMonday = mondayOf(c.today, 1);
  await call(c.api, mT, 'POST', '/cuoc-hop', {
    tieuDe: `Giao ban công trường ${s.code} hằng tuần (giả lập)`, loai: 'GIAO_BAN_TUAN', chuongTrinh: 'Kết quả tuần, kế hoạch tuần tới, an toàn', chuTriId: manager.id, thuKyId: engineer.id,
    batDau: at(nextMonday, '07:30'), ketThuc: at(nextMonday, '08:30'), diaDiem: `Lán trại ban chỉ huy ${s.code} (giả lập)`, duAnId: s.projectId, nguoiDu: attendees, lienKet: links,
    lap: { quyLuat: 'HANG_TUAN', thu: 1, tuNgay: nextMonday, denNgay: c.addDays(nextMonday, 7 * 8) },
  });
  add('chuoiHop');

  // 3. Hỏi đáp kỹ thuật.
  const wbs = leaves((await call(c.api, mT, 'GET', `/du-an/${s.projectId}/hang-muc`)) as WbsNode[]);
  const rfi1 = await call(c.api, eT, 'POST', `/du-an/${s.projectId}/hoi-dap`, {
    tieuDe: `Cao độ đỉnh lớp móng tại ${wbs[0]?.name ?? 'đoạn đầu tuyến'} (giả lập)`, cauHoi: 'Bản vẽ thi công và bản vẽ thiết kế kỹ thuật ghi cao độ khác nhau 5 cm; đề nghị tư vấn cho biết cao độ áp dụng.',
    banVe: `TC-${s.code}-12 (giả lập)`, viTri: wbs[0]?.name ?? null, hangMucId: wbs[0]?.id ?? null, nguoiTraLoi: s.supervisorName, hanTraLoi: c.addDays(c.today, 2),
  });
  await call(c.api, mT, 'POST', `/hoi-dap/${rfi1.id}/tra-loi`, { noiDung: 'Áp dụng cao độ theo bản vẽ thi công đã duyệt (giả lập).', nguoiTraLoi: s.supervisorName, anhHuongChiPhi: false, anhHuongTienDo: false });
  await call(c.api, eT, 'POST', `/hoi-dap/${rfi1.id}/dong`, { anhHuongChiPhi: false, anhHuongTienDo: false });
  await call(c.api, eT, 'POST', `/du-an/${s.projectId}/hoi-dap`, {
    tieuDe: 'Vị trí cống thoát nước ngang tuyến (giả lập)', cauHoi: 'Hiện trường có mương thủy lợi chưa thể hiện trên bản vẽ; đề nghị tư vấn bổ sung vị trí cống.',
    banVe: `TC-${s.code}-20 (giả lập)`, viTri: wbs[1]?.name ?? null, hangMucId: wbs[1]?.id ?? null, nguoiTraLoi: s.supervisorName, hanTraLoi: c.addDays(c.today, 4),
  });
  add('hoiDap', 2);

  // 4. Nhãn dự án và việc giao.
  const labelA = await call(c.api, mT, 'POST', '/cong-viec/nhan', { ten: 'Hồ sơ thanh toán', mau: 'dp-mau-1', phamVi: 'DU_AN', duAnId: s.projectId });
  const labelB = await call(c.api, mT, 'POST', '/cong-viec/nhan', { ten: 'An toàn công trường', mau: 'dp-mau-5', phamVi: 'DU_AN', duAnId: s.projectId });
  add('nhanViec', 2);
  const followers = [director.id];
  const helpers = keeper ? [keeper.id] : [];
  const t1 = await call(c.api, mT, 'POST', '/cong-viec', {
    tieuDe: `Hoàn thiện hồ sơ nghiệm thu khối lượng đợt này ${s.code}`, moTa: 'Gom biên bản, bản vẽ hoàn công, phiếu thí nghiệm (giả lập).', nguoiThucHienId: engineer.id, duAnId: s.projectId,
    uuTien: 'CAO', ngayBatDau: c.addDays(c.today, -3), han: c.addDays(c.today, 6), canDuyetKetQua: true, phoiHop: helpers, theoDoi: followers, cheDoTienDo: 'TU_NHAP',
    danhMuc: [{ noiDung: 'Biên bản nghiệm thu công việc' }, { noiDung: 'Bản vẽ hoàn công' }, { noiDung: 'Phiếu kết quả thí nghiệm' }],
    lienKet: links, gioUocTinhPhut: 960, xacNhanQuaTai: true,
  });
  const t2 = await call(c.api, mT, 'POST', '/cong-viec', {
    tieuDe: `Kiểm tra hệ thống biển báo, rào chắn ${s.code}`, nguoiThucHienId: engineer.id, duAnId: s.projectId, uuTien: 'BINH_THUONG', ngayBatDau: c.addDays(c.today, -2), han: c.addDays(c.today, 2),
    theoDoi: followers, danhMuc: [{ noiDung: 'Biển báo đầu tuyến' }, { noiDung: 'Đèn cảnh báo ban đêm' }], xacNhanQuaTai: true,
  });
  const t3 = await call(c.api, mT, 'POST', '/cong-viec', {
    tieuDe: `Lập kế hoạch vật tư tháng tới ${s.code}`, nguoiThucHienId: engineer.id, duAnId: s.projectId, han: c.addDays(c.today, 9), phoiHop: helpers, xacNhanQuaTai: true,
  });
  add('congViec', 3);
  await call(c.api, mT, 'POST', `/cong-viec/${t1.id}/gan-nhan`, { nhanId: labelA.id });
  await call(c.api, mT, 'POST', `/cong-viec/${t2.id}/gan-nhan`, { nhanId: labelB.id });
  for (const t of [t1, t2]) {
    const now = await call(c.api, eT, 'GET', `/cong-viec/${t.id}`);
    if (now.trangThai === 'CHO_NHAN') await call(c.api, eT, 'POST', `/cong-viec/${t.id}/nhan`, {});
    await call(c.api, eT, 'POST', `/cong-viec/${t.id}/bat-dau`, {});
  }
  await call(c.api, eT, 'POST', `/cong-viec/${t1.id}/bao-tien-do`, { phanTramPhanVan: 4000 + s.index * 100, ngayDuKienXong: c.addDays(c.today, 6), ghiChu: 'Đã đủ biên bản, còn bản vẽ hoàn công (giả lập).' });
  await call(c.api, mT, 'POST', `/cong-viec/${t1.id}/cham-tien-do`, { phanTramPhanVan: 3500 + s.index * 100, ngayDuKienXong: c.addDays(c.today, 7), nhanXet: 'Bản vẽ hoàn công chưa ký, đánh giá thấp hơn báo cáo (giả lập).' });
  await call(c.api, eT, 'POST', `/cong-viec/${t2.id}/gia-han`, { hanMoi: c.addDays(c.today, 4), lyDo: 'Chờ nhà cung cấp giao đèn cảnh báo (giả lập).' });
  await call(c.api, mT, 'POST', `/cong-viec/${t2.id}/duyet-gia-han`, { dongY: true, lyDo: 'Đồng ý (giả lập).' });
  void t3; // việc thứ ba để chờ nhận
  add('baoTienDo');
  add('chamTienDo');
  add('giaHan');

  // 5. Việc định kỳ.
  await call(c.api, mT, 'POST', '/cong-viec/dinh-ky', {
    tieuDe: `Tổng hợp nhật ký, khối lượng tuần ${s.code}`, moTa: 'Gửi chỉ huy trưởng trước giao ban (giả lập).', nguoiThucHienId: engineer.id, duAnId: s.projectId,
    quyLuat: 'HANG_TUAN', thu: 5, hanSauNgay: 1, danhMuc: ['Nhật ký đã xác nhận', 'Khối lượng tuần'], tuNgay: c.today, dangBat: true,
  });
  add('viecDinhKy');

  // 6. Báo cáo tuần nhanh tuần trước: kỹ thuật lập, gửi; chỉ huy trưởng xác nhận.
  const week = mondayOf(c.today, -1);
  const lines = wbs.slice(0, 3).map((x, k) => ({ hangMucId: x.id, noiDung: x.name, donVi: 'm3', thucHienTuanNay: String(120 + k * 35 + s.index), tongKeHoachNhapTay: String(3000 + k * 500), ghiChu: k === 0 ? 'Tăng ca hai ngày cuối tuần (giả lập)' : null }));
  if (lines.length) {
    const saved = await call(c.api, eT, 'PUT', `/du-an/${s.projectId}/bao-cao-tuan-nhanh/tuan`, { tuan: week, ghiChu: 'Báo cáo tuần nhanh giả lập', dong: lines });
    const reportIdW = saved.baoCao?.id ?? saved.id;
    if (reportIdW) {
      await call(c.api, eT, 'POST', `/bao-cao-tuan-nhanh/${reportIdW}/gui`, {});
      await call(c.api, mT, 'POST', `/bao-cao-tuan-nhanh/${reportIdW}/xac-nhan`, {});
    }
    add('baoCaoTuanNhanh');
  }

  // 7. Bản ghi biểu mẫu nội bộ.
  const forms = (await call(c.api, eT, 'GET', '/bieu-mau-noi-bo')) as { id: string; ma: string }[];
  const formOf = (code: string) => forms.find((f) => f.ma === officeFormCode(code, c.sfx));
  const truckForm = formOf(OFFICE_FORM_CODES.xe);
  if (truckForm) {
    const cargo = ['Đá dăm', 'Cát', 'Bê tông thương phẩm'];
    for (let k = 0; k < 3; k++) {
      await call(c.api, eT, 'POST', `/du-an/${s.projectId}/bieu-mau-noi-bo/${truckForm.id}/ban-ghi`, {
        giaTri: { bien_so: `37C-${String(10_000 + s.index * 37 + k * 11).slice(0, 3)}.${String(20 + k * 7)} (giả lập)`, ngay: c.addDays(c.today, -k), hang: cargo[k], khoi_luong: String(12 + k * 3), co_phieu: k !== 2 },
      });
    }
    add('banGhiBieuMau', 3);
  }
  const ppeForm = formOf(OFFICE_FORM_CODES.bhld);
  if (ppeForm) {
    const entry = await call(c.api, mT, 'POST', `/du-an/${s.projectId}/bieu-mau-noi-bo/${ppeForm.id}/ban-ghi`, {
      giaTri: { noi_dung: 'Mũ bảo hộ, áo phản quang, giày bảo hộ cho tổ đội mới vào (giả lập)', so_bo: String(10 + s.index), ngay_can: c.addDays(c.today, 5) },
    });
    if (s.index % 2 === 0) {
      await call(c.api, mT, 'POST', `/ban-ghi-bieu-mau/${entry.id}/trinh-duyet`, {});
      await call(c.api, dT, 'POST', `/ban-ghi-bieu-mau/${entry.id}/duyet`, { yKien: 'Đồng ý cấp (giả lập).' });
    }
    add('banGhiBieuMau');
  }
  return n;
}
