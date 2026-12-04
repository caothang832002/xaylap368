// M23-1 (docs/56 mục 3.1, 3.3, 3.7, 4.9, 5; kiểm thử M23 số 6 phần ràng buộc CHAN, số 7 tham số trống):
// vai trò CAN_BO_AN_TOAN và 12 quyền, cấu hình `anToan`, ma trận rủi ro cấu hình, người phụ trách an toàn có tài khoản và khoảng
// ngày (PL-08), tài liệu an toàn có phiên bản và chấp thuận bên ngoài, thư viện chủ đề – mối nguy – loại việc nguy hiểm (cờ PL-68
// chỉ pháp chế đặt), quy tắc PL-67/68/69 nạp sẵn chỉ CANH_BAO, loại nhắc AN_TOAN (khung). Dữ liệu giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS, ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { INITIAL_RULES } from '../../app/server/src/legal/initial-rules.js';
import { REMINDER_KINDS, ReminderCenterService } from '../../app/server/src/reminders/reminder-center.service.js';
import { DEFAULT_SAFETY_CONFIG, riskAtLeast, riskLevel, SafetyConfigInput } from '../../app/server/src/safety/safety-config.js';
import { activeAt } from '../../app/server/src/safety/safety-people.js';
import { missingMandatoryDocTypes } from '../../app/server/src/safety/safety-reminders.js';
import { NO_PARAMS_TEXT, paramsEntered, SAFETY_RULE_CODES } from '../../app/server/src/safety/safety.controller.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const M23_PERMS = [
  'AN_TOAN_XEM', 'AN_TOAN_TAI_LIEU_SUA', 'HOP_AN_TOAN_LAP', 'PHAN_TICH_RUI_RO_LAP', 'PHAN_TICH_RUI_RO_DUYET', 'GIAY_PHEP_CAP',
  'KIEM_TRA_AN_TOAN_LAP', 'SU_CO_BAO', 'SU_CO_XU_LY', 'SU_CO_NHAY_CAM_XEM', 'HUAN_LUYEN_AT_SUA', 'AN_TOAN_CAU_HINH',
] as const;
const has = (role: keyof typeof ROLE_PERMISSIONS, p: string) => (ROLE_PERMISSIONS[role] as readonly string[]).includes(p);
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('M23-1: quyền, cấu hình, ma trận rủi ro, quy tắc pháp lý (hàm thuần)', () => {
  it('M23-1 docs/56 mục 5: 12 quyền mới và vai trò CAN_BO_AN_TOAN chia đúng bảng mặc định', () => {
    for (const p of M23_PERMS) expect(PERMISSIONS).toContain(p);
    for (const p of M23_PERMS) expect(has('CAN_BO_AN_TOAN', p)).toBe(true);
    expect(has('CAN_BO_AN_TOAN', 'DU_AN_XEM')).toBe(true);
    // Cán bộ an toàn không xem tiền, không sửa hợp đồng.
    for (const p of ['XEM_DON_GIA_GIAO_THAU', 'DONG_TIEN_XEM', 'HOP_DONG_SUA', 'CHI_PHI_XEM'] as const) expect(has('CAN_BO_AN_TOAN', p)).toBe(false);
    // AN_TOAN_XEM: mọi vai trò nội bộ có DU_AN_XEM; tài khoản ngoài không có (bật qua ExternalAccessSetting ở việc sau).
    for (const role of Object.keys(ROLE_PERMISSIONS) as (keyof typeof ROLE_PERMISSIONS)[]) {
      const external = ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU'].includes(role);
      if (has(role, 'DU_AN_XEM') && !external) expect(has(role, 'AN_TOAN_XEM')).toBe(true);
      if (external) expect(has(role, 'AN_TOAN_XEM')).toBe(false);
    }
    for (const role of ['CHI_HUY_TRUONG'] as const) for (const p of ['AN_TOAN_TAI_LIEU_SUA', 'GIAY_PHEP_CAP', 'SU_CO_XU_LY', 'PHAN_TICH_RUI_RO_DUYET'] as const) expect(has(role, p)).toBe(true);
    for (const role of ['DOI_TRUONG', 'KY_THUAT_HIEN_TRUONG'] as const) {
      expect(has(role, 'HOP_AN_TOAN_LAP')).toBe(true);
      expect(has(role, 'PHAN_TICH_RUI_RO_LAP')).toBe(true);
      expect(has(role, 'PHAN_TICH_RUI_RO_DUYET')).toBe(false);
      expect(has(role, 'GIAY_PHEP_CAP')).toBe(false);
    }
    expect(has('GIAM_DOC_DU_AN', 'PHAN_TICH_RUI_RO_DUYET')).toBe(true);
    expect(has('THAU_PHU', 'SU_CO_BAO')).toBe(true);
    // PL-17: chi tiết nhạy cảm chỉ cán bộ an toàn, ban giám đốc, phòng nhân sự (và quản trị có mọi quyền).
    const sensitive = (Object.keys(ROLE_PERMISSIONS) as (keyof typeof ROLE_PERMISSIONS)[]).filter((r) => has(r, 'SU_CO_NHAY_CAM_XEM')).sort();
    expect(sensitive).toEqual(['BAN_GIAM_DOC', 'CAN_BO_AN_TOAN', 'PHONG_NHAN_SU', 'QUAN_TRI']);
    const config = (Object.keys(ROLE_PERMISSIONS) as (keyof typeof ROLE_PERMISSIONS)[]).filter((r) => has(r, 'AN_TOAN_CAU_HINH')).sort();
    expect(config).toEqual(['CAN_BO_AN_TOAN', 'QUAN_TRI']);
  });

  it('M23-1 docs/56 mục 3.1: cấu hình anToan mặc định đúng đặc tả, không loại tài liệu nào bắt buộc (CHUA-DOI-CHIEU)', () => {
    const c = DEFAULT_SAFETY_CONFIG;
    expect(c.hopDauCa).toEqual({ bat: true, canhBaoCoMatChuaDuHop: true, thoiLuongToiThieuPhut: 0, cachXacNhanMacDinh: 'DANH_DAU' });
    expect(c.maTranRuiRo.nhanKhaNang).toHaveLength(5);
    expect(c.maTranRuiRo.nguong).toEqual([{ muc: 'THAP', den: 4 }, { muc: 'TRUNG_BINH', den: 9 }, { muc: 'CAO', den: 16 }, { muc: 'RAT_CAO', den: 25 }]);
    expect(c.mucRuiRoConLaiCanDuyetCapCao).toBe('CAO');
    expect(c.giayPhep).toEqual({ thoiHanToiDaGio: 12, canPhanTichDaDuyet: true });
    expect(c.hanSuaTonTaiNgay).toEqual({ NHE: 7, TRUNG_BINH: 3, NGHIEM_TRONG: 1 });
    expect(c.heSoTanSuatGio).toBe(1_000_000);
    expect(c.baoTruocTheHetHanNgay).toBe(30);
    expect(c.ngheCanTheAnToan).toEqual([]);
    expect(c.loaiTaiLieu.length).toBeGreaterThan(0);
    expect(c.loaiTaiLieu.every((t) => t.batBuoc === false)).toBe(true);
    expect(SafetyConfigInput.safeParse(c).success).toBe(true);
  });

  it('M23-1 docs/56 mục 3.3, 4.2: mức rủi ro tính theo ma trận cấu hình; ngưỡng sai bị từ chối', () => {
    const c = DEFAULT_SAFETY_CONFIG;
    expect(riskLevel(c, 1, 4)).toEqual({ diem: 4, muc: 'THAP' });
    expect(riskLevel(c, 1, 5)).toEqual({ diem: 5, muc: 'TRUNG_BINH' });
    expect(riskLevel(c, 3, 3)).toEqual({ diem: 9, muc: 'TRUNG_BINH' });
    expect(riskLevel(c, 2, 5)).toEqual({ diem: 10, muc: 'CAO' });
    expect(riskLevel(c, 4, 4)).toEqual({ diem: 16, muc: 'CAO' });
    expect(riskLevel(c, 5, 4)).toEqual({ diem: 20, muc: 'RAT_CAO' });
    expect(() => riskLevel(c, 0, 3)).toThrow(/khả năng/);
    expect(() => riskLevel(c, 3, 6)).toThrow(/hậu quả/);
    // Ma trận 3 × 3 do 368 đặt: ngưỡng phải phủ tới 9.
    const small = { maTranRuiRo: { nhanKhaNang: ['A', 'B', 'C'], nhanHauQua: ['X', 'Y', 'Z'], nguong: [{ muc: 'THAP' as const, den: 2 }, { muc: 'CAO' as const, den: 9 }] } };
    expect(riskLevel(small, 3, 3).muc).toBe('CAO');
    expect(riskLevel(small, 1, 2).muc).toBe('THAP');
    expect(riskAtLeast('RAT_CAO', 'CAO')).toBe(true);
    expect(riskAtLeast('TRUNG_BINH', 'CAO')).toBe(false);
    const bad = (nguong: unknown, nhanHauQua = c.maTranRuiRo.nhanHauQua) => SafetyConfigInput.safeParse({ ...c, maTranRuiRo: { ...c.maTranRuiRo, nhanHauQua, nguong } }).success;
    expect(bad([{ muc: 'THAP', den: 4 }, { muc: 'CAO', den: 20 }])).toBe(false); // không phủ tới 25
    expect(bad([{ muc: 'CAO', den: 4 }, { muc: 'THAP', den: 25 }])).toBe(false); // sai thứ tự mức
    expect(bad([{ muc: 'THAP', den: 9 }, { muc: 'CAO', den: 9 }, { muc: 'RAT_CAO', den: 25 }])).toBe(false); // ngưỡng không tăng
    expect(bad(c.maTranRuiRo.nguong, ['a', 'b', 'c', 'd'])).toBe(false); // ma trận không vuông
    expect(bad([{ muc: 'THAP', den: 8 }, { muc: 'RAT_CAO', den: 25 }])).toBe(true); // bỏ bớt mức vẫn hợp lệ
  });

  it('M23-1 PL-08: người phụ trách an toàn còn hiệu lực theo khoảng ngày (trống = không giới hạn)', () => {
    expect(activeAt({ fromDate: null, toDate: null }, d('2026-12-04'))).toBe(true);
    expect(activeAt({ fromDate: d('2026-12-05'), toDate: null }, d('2026-12-04'))).toBe(false);
    expect(activeAt({ fromDate: d('2026-12-01'), toDate: d('2026-12-04') }, new Date('2026-12-04T15:30:00Z'))).toBe(true);
    expect(activeAt({ fromDate: null, toDate: d('2026-12-03') }, d('2026-12-04'))).toBe(false);
  });

  it('M23 số 7 (tham số trống): PL-67/68/69 nạp sẵn chỉ CANH_BAO, CHUA_DOI_CHIEU, mọi tham số trống → coi là chưa nhập', () => {
    for (const code of SAFETY_RULE_CODES) {
      const seed = INITIAL_RULES.find((r) => r.code === code)!;
      expect(seed).toBeDefined();
      expect(seed.legalStatus).toBe('CHUA_DOI_CHIEU');
      expect(Object.values(seed.params).every((v) => v === null)).toBe(true);
      expect(paramsEntered(seed.params)).toBe(false);
    }
    expect(paramsEntered({ a: null, b: [] })).toBe(false);
    expect(paramsEntered({ a: null, b: [{ ma: 'NHOM_1' }] })).toBe(true);
    expect(paramsEntered({ thoiHan: 24 })).toBe(true);
    // Không loại tài liệu nào bắt buộc → không thiếu gì; đánh dấu bắt buộc thì thiếu đúng loại chưa có bản duyệt.
    expect(missingMandatoryDocTypes(DEFAULT_SAFETY_CONFIG.loaiTaiLieu, new Set())).toEqual([]);
    const marked = DEFAULT_SAFETY_CONFIG.loaiTaiLieu.map((t) => ({ ...t, batBuoc: t.ma === 'NOI_QUY_CONG_TRUONG' || t.ma === 'PHONG_CHAY' }));
    expect(missingMandatoryDocTypes(marked, new Set(['PHONG_CHAY'])).map((t) => t.ma)).toEqual(['NOI_QUY_CONG_TRUONG']);
  });

  it('M23-1 docs/56 mục 3.7: trung tâm nhắc hạn có loại AN_TOAN (khung)', () => {
    expect(REMINDER_KINDS).toContain('AN_TOAN');
  });
});

describe.skipIf(!hasDatabase)('M23-1: API nền an toàn', () => {
  let t: TestApp;
  let admin: TestUser;
  let safetyCo: TestUser; // cán bộ an toàn toàn công ty
  let safetyA: TestUser; // cán bộ an toàn dự án A
  let chiefA: TestUser;
  let chiefB: TestUser;
  let foremanA: TestUser;
  let contractsA: TestUser;
  let legal: TestUser;
  let sub: TestUser;
  let projectA: string;
  let projectB: string;
  let documentId: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectA = await createProject(t.prisma, 'Dự án an toàn A');
    projectB = await createProject(t.prisma, 'Dự án an toàn B');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    safetyCo = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId: null }]);
    safetyA = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId: projectA }]);
    chiefA = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    chiefB = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectB }]);
    foremanA = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectA }]);
    contractsA = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: projectA }]);
    legal = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId: null }]);
    sub = await createUser(t.prisma, [{ role: 'THAU_PHU', projectId: projectA }]);
  });
  afterAll(async () => {
    await t?.close();
  });

  it('M23 số 6 (ràng buộc CHAN): PL-67/68/69 đã nạp ở CANH_BAO; không bật được CHAN khi chưa pháp chế xác nhận (API và CSDL)', async () => {
    const rows = await t.prisma.legalRule.findMany({ where: { code: { in: [...SAFETY_RULE_CODES] }, supersededAt: null } });
    expect(rows.map((r) => r.code).sort()).toEqual([...SAFETY_RULE_CODES].sort());
    expect(rows.every((r) => r.action === 'CANH_BAO' && r.legalStatus === 'CHUA_DOI_CHIEU')).toBe(true);
    const current = rows.find((r) => r.code === 'PL-67-HUAN-LUYEN-AN-TOAN')!;
    const body = { moTa: current.description, canCuVanBan: current.basisDocument, hieuLucTu: '2026-01-01', nguonVon: [], thamSo: current.params, cachXuLy: 'CHAN', trangThaiPhapLy: 'CHUA_DOI_CHIEU' };
    const res = await api(t.app, admin).post('/quy-tac-phap-ly/PL-67-HUAN-LUYEN-AN-TOAN/phien-ban-moi', body).expect(400);
    expect(res.body.message).toMatch(/PHAP_CHE_XAC_NHAN/);
    await expect(t.prisma.legalRule.update({ where: { id: current.id }, data: { action: 'CHAN' } })).rejects.toThrow();
    // Trạng thái tham số: trống → thông báo "chưa có quy định được nhập".
    const status = (await api(t.app, chiefA).get('/an-toan/phap-ly').expect(200)).body as { ma: string; cachXuLy: string; daNhapThamSo: boolean; thongBao: string | null }[];
    expect(status.map((s) => s.ma)).toEqual([...SAFETY_RULE_CODES]);
    for (const s of status) {
      expect(s.cachXuLy).toBe('CANH_BAO');
      expect(s.daNhapThamSo).toBe(false);
      expect(s.thongBao).toBe(NO_PARAMS_TEXT);
    }
  });

  it('cấu hình anToan: ai có AN_TOAN_XEM đọc được; chỉ AN_TOAN_CAU_HINH toàn công ty sửa; cán bộ an toàn dự án, chỉ huy trưởng bị từ chối', async () => {
    const got = (await api(t.app, chiefA).get('/an-toan/cau-hinh').expect(200)).body as { giayPhep: { thoiHanToiDaGio: number }; macDinh: unknown; trangThaiPhapLyLoaiTaiLieu: string };
    expect(got.giayPhep.thoiHanToiDaGio).toBeGreaterThan(0);
    expect(got.trangThaiPhapLyLoaiTaiLieu).toBe('CHUA-DOI-CHIEU');
    await api(t.app, sub).get('/an-toan/cau-hinh').expect(403);
    for (const u of [safetyA, chiefA]) await api(t.app, u).put('/an-toan/cau-hinh', DEFAULT_SAFETY_CONFIG).expect(403);
    await api(t.app, safetyCo).put('/an-toan/cau-hinh', { ...DEFAULT_SAFETY_CONFIG, giayPhep: { thoiHanToiDaGio: 0, canPhanTichDaDuyet: true } }).expect(400);
    await api(t.app, safetyCo).put('/an-toan/cau-hinh', DEFAULT_SAFETY_CONFIG).expect(200);
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'AppSetting', entityId: 'anToan', userId: safetyCo.id } });
    expect(audit).not.toBeNull();
  });

  it('thư viện mối nguy, chủ đề, loại việc nguy hiểm: cấu hình toàn công ty, mã không trùng, tham chiếu phải tồn tại', async () => {
    const hz = (await api(t.app, safetyCo).post('/an-toan/moi-nguy', { ma: uniq('NGA'), ten: 'Ngã từ trên cao', nhom: 'NGA_CAO', bienPhapGoiY: ['Đeo dây an toàn', 'Lan can tạm'] }).expect(201)).body as { id: string; ma: string; nhom: string };
    expect(hz.nhom).toBe('NGA_CAO');
    await api(t.app, safetyCo).post('/an-toan/moi-nguy', { ma: hz.ma, ten: 'Trùng', nhom: 'KHAC' }).expect(409);
    await api(t.app, safetyA).post('/an-toan/moi-nguy', { ma: uniq('X'), ten: 'Không được', nhom: 'KHAC' }).expect(403);
    const wt = (await api(t.app, safetyCo).post('/an-toan/loai-viec-nguy-hiem', { ma: uniq('CAO'), ten: 'Làm việc trên cao' }).expect(201)).body as { id: string; vaiTroCapGiayPhep: string[]; canGiayPhep: boolean; laCongViecNghiemNgat: boolean };
    expect(wt.vaiTroCapGiayPhep).toEqual(['CAN_BO_AN_TOAN', 'CHI_HUY_TRUONG']);
    expect(wt.canGiayPhep).toBe(true);
    expect(wt.laCongViecNghiemNgat).toBe(false);
    await api(t.app, safetyCo).post('/an-toan/loai-viec-nguy-hiem', { ma: uniq('X'), ten: 'Vai trò ngoài', vaiTroCapGiayPhep: ['THAU_PHU'] }).expect(400);
    await api(t.app, safetyCo).post('/an-toan/loai-viec-nguy-hiem', { ma: uniq('X'), ten: 'Chứng chỉ lạ', loaiChungChiCanCo: ['KHONG_CO_LOAI_NAY'] }).expect(400);
    const topic = (await api(t.app, safetyCo).post('/an-toan/chu-de', { ma: uniq('CD'), tieuDe: 'Làm việc trên cao', noiDung: 'Kiểm tra dây an toàn trước khi lên giàn.', moiNguyIds: [hz.id], loaiViecIds: [wt.id] }).expect(201)).body as { id: string; moiNguyIds: string[] };
    expect(topic.moiNguyIds).toEqual([hz.id]);
    await api(t.app, safetyCo).post('/an-toan/chu-de', { ma: uniq('CD'), tieuDe: 'Sai', noiDung: 'x', moiNguyIds: ['00000000-0000-4000-8000-000000000000'] }).expect(400);
    const off = (await api(t.app, safetyCo).patch(`/an-toan/chu-de/${topic.id}`, { dangDung: false }).expect(200)).body as { dangDung: boolean };
    expect(off.dangDung).toBe(false);
    const list = (await api(t.app, foremanA).get('/an-toan/loai-viec-nguy-hiem').expect(200)).body as { id: string }[];
    expect(list.some((x) => x.id === wt.id)).toBe(true);
  });

  it('PL-68: cờ "công việc có yêu cầu nghiêm ngặt" chỉ pháp chế đặt (QUY_TAC_PHAP_LY_SUA); cán bộ an toàn không tự đặt; có vết người đặt', async () => {
    const wt = (await api(t.app, safetyCo).post('/an-toan/loai-viec-nguy-hiem', { ma: uniq('KGH'), ten: 'Không gian hạn chế' }).expect(201)).body as { id: string };
    await api(t.app, safetyCo).patch(`/an-toan/loai-viec-nguy-hiem/${wt.id}`, { laCongViecNghiemNgat: true }).expect(400); // không có ô này ở sửa thường
    await api(t.app, safetyCo).post(`/an-toan/loai-viec-nguy-hiem/${wt.id}/co-nghiem-ngat`, { giaTri: true }).expect(403);
    const flagged = (await api(t.app, legal).post(`/an-toan/loai-viec-nguy-hiem/${wt.id}/co-nghiem-ngat`, { giaTri: true }).expect(201)).body as { laCongViecNghiemNgat: boolean; coNghiemNgatDatBoi: string; ghiChuPhapLy: string };
    expect(flagged.laCongViecNghiemNgat).toBe(true);
    expect(flagged.coNghiemNgatDatBoi).toBe(legal.id);
    expect(flagged.ghiChuPhapLy).toMatch(/CHUA-DOI-CHIEU/);
    // Cán bộ an toàn sửa trường khác không đụng cờ.
    const renamed = (await api(t.app, safetyCo).patch(`/an-toan/loai-viec-nguy-hiem/${wt.id}`, { ten: 'Không gian hạn chế (hầm, giếng)' }).expect(200)).body as { ten: string; laCongViecNghiemNgat: boolean };
    expect(renamed.laCongViecNghiemNgat).toBe(true);
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'HazardousWorkType', entityId: wt.id, action: 'DAT_CO_NGHIEM_NGAT' } });
    expect(audit?.userId).toBe(legal.id);
    // Pháp chế tự đặt trực tiếp được loại việc nguy hiểm khác? Không: tạo, sửa thư viện vẫn cần AN_TOAN_CAU_HINH.
    await api(t.app, legal).post('/an-toan/loai-viec-nguy-hiem', { ma: uniq('X'), ten: 'Pháp chế tạo' }).expect(403);
  });

  it('PL-08: người phụ trách an toàn có tài khoản và khoảng ngày; hồ sơ an toàn cảnh báo khi không còn ai hiệu lực (không chặn)', async () => {
    const empty = (await api(t.app, chiefA).get(`/du-an/${projectA}/an-toan/ho-so`).expect(200)).body as { canhBao: { ma: string }[]; nguoiPhuTrach: unknown[] };
    expect(empty.nguoiPhuTrach).toEqual([]);
    expect(empty.canhBao.map((c) => c.ma)).toContain('PL-08');
    // Khoảng ngày sai, tài khoản ngoài bị từ chối.
    await api(t.app, contractsA).post(`/du-an/${projectA}/nhan-su`, { hoTen: 'Lê Văn An (giả lập)', vaiTro: 'PHU_TRACH_AN_TOAN', tuNgay: '2026-12-10', denNgay: '2026-12-01' }).expect(400);
    await t.prisma.user.update({ where: { id: sub.id }, data: { external: true } });
    await api(t.app, contractsA).post(`/du-an/${projectA}/nhan-su`, { hoTen: 'Ngoài', vaiTro: 'PHU_TRACH_AN_TOAN', taiKhoanId: sub.id }).expect(400);
    // Người đã hết khoảng ngày không tính; người đang hiệu lực có tài khoản.
    await api(t.app, contractsA).post(`/du-an/${projectA}/nhan-su`, { hoTen: 'Trần Thị Cũ (giả lập)', vaiTro: 'PHU_TRACH_AN_TOAN', tuNgay: '2025-01-01', denNgay: '2025-12-31' }).expect(201);
    const created = (await api(t.app, contractsA).post(`/du-an/${projectA}/nhan-su`, { hoTen: 'Phạm Văn Bình (giả lập)', vaiTro: 'PHU_TRACH_AN_TOAN', taiKhoanId: safetyA.id, tuNgay: '2026-01-01' }).expect(201)).body as { id: string; userId: string; fromDate: string };
    expect(created.userId).toBe(safetyA.id);
    const now = (await api(t.app, chiefA).get(`/du-an/${projectA}/an-toan/ho-so`).expect(200)).body as { canhBao: { ma: string }[]; nguoiPhuTrach: { hoTen: string; taiKhoanId: string }[] };
    expect(now.nguoiPhuTrach).toEqual([expect.objectContaining({ hoTen: 'Phạm Văn Bình (giả lập)', taiKhoanId: safetyA.id })]);
    expect(now.canhBao.map((c) => c.ma)).not.toContain('PL-08');
    // Form cũ không gửi các ô mới: sửa không làm mất tài khoản, khoảng ngày.
    const updated = (await api(t.app, contractsA).patch(`/nhan-su/${created.id}`, { hoTen: 'Phạm Văn Bình (giả lập)', vaiTro: 'PHU_TRACH_AN_TOAN', soThangKinhNghiem: 60 }).expect(200)).body as { userId: string; fromDate: string };
    expect(updated.userId).toBe(safetyA.id);
    expect(updated.fromDate).toMatch(/^2026-01-01/);
    // Ràng buộc CSDL: từ ngày sau đến ngày bị từ chối.
    await expect(t.prisma.keyPersonnel.update({ where: { id: created.id }, data: { toDate: d('2025-06-01') } })).rejects.toThrow();
    // Người dự án khác không xem được hồ sơ an toàn dự án A.
    await api(t.app, chiefB).get(`/du-an/${projectA}/an-toan/ho-so`).expect(404);
  });

  it('tài liệu an toàn: lập (ATD-0001), sửa nháp, gửi, người lập không tự duyệt, duyệt; sửa bản đã duyệt = phiên bản mới, bản cũ giữ đến khi bản mới được duyệt', async () => {
    await api(t.app, safetyA).post(`/du-an/${projectA}/an-toan/tai-lieu`, { loai: 'KHONG_CO', ten: 'Sai loại' }).expect(400);
    await api(t.app, safetyA).post(`/du-an/${projectA}/an-toan/tai-lieu`, { loai: 'NOI_QUY_CONG_TRUONG', ten: 'Sai hạng mục', hangMucId: '00000000-0000-4000-8000-000000000000' }).expect(400);
    await api(t.app, foremanA).post(`/du-an/${projectA}/an-toan/tai-lieu`, { loai: 'NOI_QUY_CONG_TRUONG', ten: 'Không có quyền' }).expect(403);
    const doc = (await api(t.app, safetyA).post(`/du-an/${projectA}/an-toan/tai-lieu`, { loai: 'NOI_QUY_CONG_TRUONG', ten: 'Nội quy công trường', tomTat: 'Bản đầu' }).expect(201)).body as { id: string; so: string; tenLoai: string; banDangSoan: { id: string; phienBan: number; trangThai: string }; banHieuLuc: null };
    documentId = doc.id;
    expect(doc.so).toBe('ATD-0001');
    expect(doc.tenLoai).toBe('Nội quy công trường');
    expect(doc.banDangSoan).toMatchObject({ phienBan: 1, trangThai: 'NHAP' });
    expect(doc.banHieuLuc).toBeNull();
    const v1 = doc.banDangSoan.id;
    await api(t.app, safetyA).patch(`/an-toan/tai-lieu/${documentId}`, { ten: 'Nội quy công trường (bản 1)' }).expect(200);
    await api(t.app, safetyA).post(`/an-toan/tai-lieu/phien-ban/${v1}/duyet`).expect(409); // chưa gửi
    await api(t.app, safetyA).post(`/an-toan/tai-lieu/phien-ban/${v1}/gui-duyet`).expect(201);
    await api(t.app, safetyA).patch(`/an-toan/tai-lieu/${documentId}`, { ten: 'Sửa khi chờ duyệt' }).expect(409);
    await api(t.app, safetyA).post(`/an-toan/tai-lieu/phien-ban/${v1}/duyet`).expect(403); // người lập không tự duyệt
    await api(t.app, chiefB).post(`/an-toan/tai-lieu/phien-ban/${v1}/duyet`).expect(404); // dự án khác
    await api(t.app, chiefA).post(`/an-toan/tai-lieu/phien-ban/${v1}/tra-lai`, {}).expect(400); // thiếu lý do
    await api(t.app, chiefA).post(`/an-toan/tai-lieu/phien-ban/${v1}/tra-lai`, { lyDo: 'Bổ sung giờ làm việc' }).expect(201);
    await api(t.app, safetyA).post(`/an-toan/tai-lieu/phien-ban/${v1}/gui-duyet`).expect(201);
    const approved = (await api(t.app, chiefA).post(`/an-toan/tai-lieu/phien-ban/${v1}/duyet`).expect(201)).body as { banHieuLuc: { id: string; trangThai: string; nguoiDuyetId: string }; banDangSoan: null };
    expect(approved.banHieuLuc).toMatchObject({ id: v1, trangThai: 'DA_DUYET', nguoiDuyetId: chiefA.id });
    expect(approved.banDangSoan).toBeNull();
    // Bản đã duyệt không sửa đè.
    await api(t.app, safetyA).patch(`/an-toan/tai-lieu/${documentId}`, { ten: 'Sửa đè' }).expect(409);
    // Phiên bản mới: bản 1 vẫn hiệu lực cho đến khi bản 2 được duyệt.
    const withV2 = (await api(t.app, safetyA).post(`/an-toan/tai-lieu/${documentId}/phien-ban-moi`, { tomTat: 'Thêm quy định khu vực cẩu' }).expect(201)).body as { banHieuLuc: { id: string }; banDangSoan: { id: string; phienBan: number } };
    expect(withV2.banHieuLuc.id).toBe(v1);
    expect(withV2.banDangSoan.phienBan).toBe(2);
    await api(t.app, safetyA).post(`/an-toan/tai-lieu/${documentId}/phien-ban-moi`, {}).expect(409); // đã có bản đang soạn
    const v2 = withV2.banDangSoan.id;
    await api(t.app, safetyA).post(`/an-toan/tai-lieu/phien-ban/${v2}/gui-duyet`).expect(201);
    const after = (await api(t.app, chiefA).post(`/an-toan/tai-lieu/phien-ban/${v2}/duyet`).expect(201)).body as { banHieuLuc: { id: string }; phienBan: { id: string; trangThai: string; hetHieuLucLuc: string | null }[] };
    expect(after.banHieuLuc.id).toBe(v2);
    const old = after.phienBan.find((v) => v.id === v1)!;
    expect(old.trangThai).toBe('HET_HIEU_LUC');
    expect(old.hetHieuLucLuc).not.toBeNull();
    // CSDL chặn hai bản cùng hiệu lực.
    await expect(t.prisma.safetyDocumentVersion.update({ where: { id: v1 }, data: { status: 'DA_DUYET' } })).rejects.toThrow();
    // Đội trưởng xem được (AN_TOAN_XEM); dự án khác không thấy trong danh sách.
    const list = (await api(t.app, foremanA).get(`/du-an/${projectA}/an-toan/tai-lieu`).expect(200)).body as { id: string }[];
    expect(list.some((x) => x.id === documentId)).toBe(true);
    await api(t.app, chiefB).get(`/du-an/${projectA}/an-toan/tai-lieu`).expect(404);
    await api(t.app, chiefB).get(`/an-toan/tai-lieu/${documentId}`).expect(404);
  });

  it('chấp thuận bên ngoài: ghi nhận kèm tệp cho bản đã duyệt; bản nháp không ghi nhận được; tệp chỉ gắn vào phiên bản nháp', async () => {
    const doc = (await api(t.app, safetyA).get(`/an-toan/tai-lieu/${documentId}`).expect(200)).body as { banHieuLuc: { id: string } };
    const res = (await api(t.app, safetyA).post(`/an-toan/tai-lieu/phien-ban/${doc.banHieuLuc.id}/chap-thuan-ngoai`, { ben: 'TU_VAN_GIAM_SAT', tenBen: 'Tư vấn giám sát giả lập', ngay: '2026-11-30', soVanBan: 'CV-01/TVGS' }).expect(201)).body as { id: string; doiTuongDinhKem: string; taiLieu: { banHieuLuc: { chapThuanNgoai: { ben: string; ngay: string }[] } } };
    expect(res.doiTuongDinhKem).toBe('SafetyDocumentExternalApproval');
    expect(res.taiLieu.banHieuLuc.chapThuanNgoai).toEqual([expect.objectContaining({ ben: 'TU_VAN_GIAM_SAT', ngay: '2026-11-30' })]);
    await api(t.app, safetyA).post(`/an-toan/tai-lieu/phien-ban/${doc.banHieuLuc.id}/chap-thuan-ngoai`, { ben: 'CHU_DAU_TU', ngay: '2099-01-01' }).expect(400);
    // Đính kèm văn bản chấp thuận được; đính kèm vào phiên bản đã duyệt thì không.
    await api(t.app, safetyA).upload('/tep', Buffer.from('ban-quet-gia-lap'), 'chap-thuan.pdf', { doiTuong: 'SafetyDocumentExternalApproval', doiTuongId: res.id }).expect(201);
    await api(t.app, safetyA).upload('/tep', Buffer.from('ban-quet-gia-lap'), 'ban-moi.pdf', { doiTuong: 'SafetyDocumentVersion', doiTuongId: doc.banHieuLuc.id }).expect(404);
    // Bản nháp: ghi nhận chấp thuận bên ngoài bị từ chối.
    const draft = (await api(t.app, safetyA).post(`/du-an/${projectA}/an-toan/tai-lieu`, { loai: 'PHONG_CHAY', ten: 'Phương án phòng cháy' }).expect(201)).body as { banDangSoan: { id: string } };
    await api(t.app, safetyA).post(`/an-toan/tai-lieu/phien-ban/${draft.banDangSoan.id}/chap-thuan-ngoai`, { ben: 'CHU_DAU_TU', ngay: '2026-11-30' }).expect(409);
    await api(t.app, safetyA).upload('/tep', Buffer.from('ban-quet-gia-lap'), 'ban-nhap.pdf', { doiTuong: 'SafetyDocumentVersion', doiTuongId: draft.banDangSoan.id }).expect(201);
  });

  it('M23 số 7 + nhắc AN_TOAN: không loại nào bắt buộc thì không nhắc; 368 đánh dấu bắt buộc thì nhắc đúng dự án còn thiếu bản duyệt', async () => {
    const service = t.app.get(ReminderCenterService);
    const board = async (u: TestUser) => (await service.board((await loadUserContext(t.prisma, u.id))!, new Date('2026-12-04T00:00:00Z'), undefined, 'AN_TOAN')).muc;
    await api(t.app, safetyCo).put('/an-toan/cau-hinh', DEFAULT_SAFETY_CONFIG).expect(200);
    expect((await board(safetyA)).length).toBe(0);
    const marked = { ...DEFAULT_SAFETY_CONFIG, loaiTaiLieu: DEFAULT_SAFETY_CONFIG.loaiTaiLieu.map((x) => ({ ...x, batBuoc: x.ma === 'NOI_QUY_CONG_TRUONG' || x.ma === 'PHONG_CHAY' })) };
    try {
      await api(t.app, safetyCo).put('/an-toan/cau-hinh', marked).expect(200);
      const items = await board(safetyA);
      // Dự án A đã có nội quy được duyệt; phương án phòng cháy mới là nháp → chỉ nhắc phòng cháy.
      const mine = items.filter((i) => i.duAnId === projectA);
      expect(mine).toHaveLength(1);
      expect(mine[0]!.moTa).toMatch(/Phương án phòng cháy/);
      // Chỉ huy trưởng dự án B nhận nhắc của dự án B, không thấy dự án A; đội trưởng (không có quyền sửa tài liệu) không nhận.
      const b = await board(chiefB);
      expect(b.some((i) => i.duAnId === projectA)).toBe(false);
      expect(b.filter((i) => i.duAnId === projectB)).toHaveLength(2);
      expect((await board(foremanA)).length).toBe(0);
      const dossier = (await api(t.app, chiefA).get(`/du-an/${projectA}/an-toan/ho-so`).expect(200)).body as { taiLieuBatBuocThieu: { ma: string }[] };
      expect(dossier.taiLieuBatBuocThieu.map((x) => x.ma)).toEqual(['PHONG_CHAY']);
    } finally {
      await api(t.app, safetyCo).put('/an-toan/cau-hinh', DEFAULT_SAFETY_CONFIG).expect(200);
    }
  });
});
