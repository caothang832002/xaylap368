// M23-1 (docs/56 mục 3.1, 3.3, 3.7, 4.9, 5; kiểm thử M23 số 6 phần ràng buộc CHAN, số 7): nền an toàn — vai trò CAN_BO_AN_TOAN,
// 12 quyền, cấu hình anToan, KeyPersonnel có tài khoản và khoảng ngày (PL-08), tài liệu an toàn có phiên bản và ghi nhận chấp thuận
// bên ngoài, thư viện chủ đề – mối nguy – loại việc nguy hiểm (cờ PL-68 chỉ pháp chế đặt), quy tắc PL-67/PL-68/PL-69 nạp sẵn
// (CANH_BAO, CHUA_DOI_CHIEU, tham số trống), loại nhắc AN_TOAN (khung). Dữ liệu giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS, ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { INITIAL_RULES } from '../../app/server/src/legal/initial-rules.js';
import { REMINDER_KINDS } from '../../app/server/src/reminders/reminder-center.service.js';
import {
  DEFAULT_SAFETY_CONFIG,
  keyPersonActiveOn,
  NO_REGULATION_TEXT,
  PL67_CODE,
  PL68_CODE,
  PL69_CODE,
  riskAtLeast,
  riskScore,
  ruleParamsEntered,
  safetyConfigOf,
} from '../../app/server/src/safety/safety-config.js';
import { safetyReminders } from '../../app/server/src/safety/safety-reminders.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const NEW_PERMISSIONS = [
  'AN_TOAN_XEM', 'AN_TOAN_TAI_LIEU_SUA', 'HOP_AN_TOAN_LAP', 'PHAN_TICH_RUI_RO_LAP', 'PHAN_TICH_RUI_RO_DUYET', 'GIAY_PHEP_CAP',
  'KIEM_TRA_AN_TOAN_LAP', 'SU_CO_BAO', 'SU_CO_XU_LY', 'SU_CO_NHAY_CAM_XEM', 'HUAN_LUYEN_AT_SUA', 'AN_TOAN_CAU_HINH',
] as const;
const has = (role: keyof typeof ROLE_PERMISSIONS, p: string) => (ROLE_PERMISSIONS[role] as readonly string[]).includes(p);
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('M23-1: vai trò, quyền, cấu hình mặc định, quy tắc pháp lý, loại nhắc (hàm thuần)', () => {
  it('vai trò CAN_BO_AN_TOAN có đủ 12 quyền mới; quyền chia đúng bảng docs/56 mục 5', () => {
    for (const p of NEW_PERMISSIONS) {
      expect(PERMISSIONS).toContain(p);
      expect(has('CAN_BO_AN_TOAN', p)).toBe(true);
    }
    expect(has('CAN_BO_AN_TOAN', 'DU_AN_XEM')).toBe(true);
    for (const role of ['CHI_HUY_TRUONG', 'KY_THUAT_HIEN_TRUONG', 'DOI_TRUONG', 'GIAM_DOC_DU_AN', 'KE_TOAN', 'PHONG_VAT_TU', 'THU_KHO', 'PHONG_THIET_BI'] as const) {
      expect(has(role, 'AN_TOAN_XEM')).toBe(true);
      expect(has(role, 'SU_CO_BAO')).toBe(true);
    }
    expect(has('CHI_HUY_TRUONG', 'AN_TOAN_TAI_LIEU_SUA')).toBe(true);
    expect(has('CHI_HUY_TRUONG', 'GIAY_PHEP_CAP')).toBe(true);
    expect(has('DOI_TRUONG', 'HOP_AN_TOAN_LAP')).toBe(true);
    expect(has('DOI_TRUONG', 'GIAY_PHEP_CAP')).toBe(false);
    expect(has('GIAM_DOC_DU_AN', 'PHAN_TICH_RUI_RO_DUYET')).toBe(true);
    expect(has('KY_THUAT_HIEN_TRUONG', 'PHAN_TICH_RUI_RO_DUYET')).toBe(false);
    // Chi tiết nhạy cảm chỉ cán bộ an toàn, ban giám đốc, phòng nhân sự (và quản trị).
    for (const role of Object.keys(ROLE_PERMISSIONS) as (keyof typeof ROLE_PERMISSIONS)[]) {
      expect(has(role, 'SU_CO_NHAY_CAM_XEM')).toBe(['QUAN_TRI', 'CAN_BO_AN_TOAN', 'BAN_GIAM_DOC', 'PHONG_NHAN_SU'].includes(role));
      expect(has(role, 'AN_TOAN_CAU_HINH')).toBe(['QUAN_TRI', 'CAN_BO_AN_TOAN'].includes(role));
    }
    // Tài khoản ngoài: thầu phụ chỉ được báo sự cố; tư vấn giám sát, chủ đầu tư chưa có quyền an toàn (mở bằng ExternalAccessSetting ở việc sau).
    expect(has('THAU_PHU', 'SU_CO_BAO')).toBe(true);
    for (const role of ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU'] as const) {
      for (const p of NEW_PERMISSIONS.filter((x) => x !== 'SU_CO_BAO')) expect(has(role, p)).toBe(false);
    }
  });

  it('cấu hình mặc định theo docs/56 mục 3.1; giá trị hỏng thì quay về mặc định', () => {
    const c = DEFAULT_SAFETY_CONFIG;
    expect(c.batHopDauCa).toBe(true);
    expect(c.thoiLuongHopToiThieuPhut).toBe(0);
    expect(c.cachXacNhanMacDinh).toBe('DANH_DAU');
    expect(c.maTranRuiRo.nhanKhaNang).toHaveLength(5);
    expect(c.maTranRuiRo.nhanHauQua).toHaveLength(5);
    expect(c.maTranRuiRo.nguong).toEqual({ THAP: 4, TRUNG_BINH: 9, CAO: 16 });
    expect(c.mucCanDuyetCapCao).toBe('CAO');
    expect(c.thoiHanGiayPhepGio).toBe(12);
    expect(c.hanSuaTonTaiNgay).toEqual({ NHE: 7, TRUNG_BINH: 3, NGHIEM_TRONG: 1 });
    expect(c.heSoTanSuatGio).toBe(1_000_000);
    expect(c.soNgayBaoTruocTheHetHan).toBe(30);
    expect(c.ngheCanTheAnToan).toEqual([]);
    // CHUA-DOI-CHIEU: chưa loại tài liệu nào bắt buộc cho đến khi 368 đánh dấu.
    expect(c.loaiTaiLieu.some((t) => t.batBuoc)).toBe(false);
    expect(safetyConfigOf({ thoiHanGiayPhepGio: -1 })).toEqual(DEFAULT_SAFETY_CONFIG);
    expect(safetyConfigOf({ thoiHanGiayPhepGio: 8 }).thoiHanGiayPhepGio).toBe(8);
  });

  it('ma trận rủi ro 5×5 (công cụ nội bộ): điểm = khả năng × hậu quả, nhãn theo ngưỡng 1–4, 5–9, 10–16, 17–25', () => {
    const c = DEFAULT_SAFETY_CONFIG;
    expect(riskScore(c, 1, 4)).toEqual({ diem: 4, muc: 'THAP' });
    expect(riskScore(c, 1, 5)).toEqual({ diem: 5, muc: 'TRUNG_BINH' });
    expect(riskScore(c, 3, 3)).toEqual({ diem: 9, muc: 'TRUNG_BINH' });
    expect(riskScore(c, 2, 5)).toEqual({ diem: 10, muc: 'CAO' });
    expect(riskScore(c, 4, 4)).toEqual({ diem: 16, muc: 'CAO' });
    expect(riskScore(c, 5, 4)).toEqual({ diem: 20, muc: 'RAT_CAO' });
    expect(() => riskScore(c, 6, 1)).toThrow(/Khả năng phải từ 1 đến 5/);
    expect(riskAtLeast('RAT_CAO', 'CAO')).toBe(true);
    expect(riskAtLeast('TRUNG_BINH', 'CAO')).toBe(false);
  });

  it('PL-08: người phụ trách an toàn còn hiệu lực theo khoảng ngày (trống = không giới hạn)', () => {
    expect(keyPersonActiveOn({ fromDate: null, toDate: null }, d('2026-12-04'))).toBe(true);
    expect(keyPersonActiveOn({ fromDate: d('2026-12-04'), toDate: d('2026-12-31') }, d('2026-12-04'))).toBe(true);
    expect(keyPersonActiveOn({ fromDate: d('2026-12-05'), toDate: null }, d('2026-12-04'))).toBe(false);
    expect(keyPersonActiveOn({ fromDate: null, toDate: d('2026-12-03') }, d('2026-12-04'))).toBe(false);
  });

  it('TC M23 số 7 — PL-67, PL-68, PL-69 nạp sẵn CANH_BAO (không trường CHAN), CHUA_DOI_CHIEU, tham số trống → "chưa có quy định được nhập"', () => {
    for (const code of [PL67_CODE, PL68_CODE, PL69_CODE]) {
      const r = INITIAL_RULES.find((x) => x.code === code)!;
      expect(r, code).toBeDefined();
      expect(r.legalStatus).toBe('CHUA_DOI_CHIEU');
      expect(ruleParamsEntered(r.params)).toBe(false);
      expect(r.basisDocument).toMatch(/chưa xác định/);
    }
    expect(ruleParamsEntered({ nhomDoiTuong: [], x: '  ', y: {} })).toBe(false);
    expect(ruleParamsEntered({ nhomDoiTuong: [{ ma: 'NHOM_THU_A' }] })).toBe(true);
    expect(NO_REGULATION_TEXT).toMatch(/Chưa có quy định được nhập/);
  });

  it('trung tâm nhắc hạn có loại AN_TOAN (khung)', () => {
    expect(REMINDER_KINDS).toContain('AN_TOAN');
  });
});

describe.skipIf(!hasDatabase)('M23-1: nền an toàn qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let admin: TestUser;
  let officerCompany: TestUser; // cán bộ an toàn toàn công ty (phòng an toàn)
  let officerSite: TestUser; // cán bộ an toàn theo dự án
  let chief: TestUser;
  let engineer: TestUser;
  let legal: TestUser;
  let outsider: TestUser; // người của dự án khác

  const call = async (method: 'get' | 'post' | 'patch' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = method === 'get' ? api(t.app, user).get(url) : api(t.app, user)[method](url, body);
    const res = await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (an toàn M23-1)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (an toàn M23-1)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    officerCompany = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId: null }]);
    officerSite = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    legal = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId: null }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('TC M23 số 6 (phần ràng buộc CHAN) — ba quy tắc đã nạp ở CANH_BAO; cố bật CHAN khi chưa PHAP_CHE_XAC_NHAN bị cơ sở dữ liệu từ chối', async () => {
    for (const code of [PL67_CODE, PL68_CODE, PL69_CODE]) {
      const rule = await t.prisma.legalRule.findFirst({ where: { code, supersededAt: null } });
      expect(rule, code).not.toBeNull();
      expect(rule).toMatchObject({ action: 'CANH_BAO', legalStatus: 'CHUA_DOI_CHIEU' });
      await expect(t.prisma.legalRule.update({ where: { id: rule!.id }, data: { action: 'CHAN' } })).rejects.toThrow();
      expect((await t.prisma.legalRule.findUnique({ where: { id: rule!.id } }))!.action).toBe('CANH_BAO');
    }
  });

  it('TC M23 số 7 — cấu hình an toàn trả trạng thái quy tắc: tham số trống thì ghi "chưa có quy định được nhập"', async () => {
    const cfg = await call('get', engineer, '/an-toan/cau-hinh', undefined, 200);
    expect(cfg.thoiHanGiayPhepGio).toBe(DEFAULT_SAFETY_CONFIG.thoiHanGiayPhepGio);
    expect(cfg.quyTacPhapLy.map((r: { ma: string }) => r.ma)).toEqual([PL67_CODE, PL68_CODE, PL69_CODE]);
    for (const r of cfg.quyTacPhapLy) expect(r).toMatchObject({ cachXuLy: 'CANH_BAO', trangThaiPhapLy: 'CHUA_DOI_CHIEU', daNhapThamSo: false, ghiChu: NO_REGULATION_TEXT });
  });

  it('cấu hình anToan: chỉ cán bộ an toàn toàn công ty (hoặc quản trị) sửa; ngưỡng sai, nghề lạ bị từ chối', async () => {
    const body = { ...DEFAULT_SAFETY_CONFIG, thoiHanGiayPhepGio: 10 };
    await call('put', officerSite, '/an-toan/cau-hinh', body, 403);
    await call('put', chief, '/an-toan/cau-hinh', body, 403);
    const bad = await call('put', officerCompany, '/an-toan/cau-hinh', { ...body, maTranRuiRo: { ...body.maTranRuiRo, nguong: { THAP: 9, TRUNG_BINH: 4, CAO: 16 } } }, 400);
    expect(JSON.stringify(bad)).toMatch(/Ngưỡng phải tăng dần/);
    const unknownTrade = await call('put', officerCompany, '/an-toan/cau-hinh', { ...body, ngheCanTheAnToan: ['Nghề không có thật'] }, 400);
    expect(unknownTrade.message).toMatch(/Nghề không có trong danh mục/);
    await call('put', officerCompany, '/an-toan/cau-hinh', body, 200);
    expect((await call('get', chief, '/an-toan/cau-hinh', undefined, 200)).thoiHanGiayPhepGio).toBe(10);
    await call('put', admin, '/an-toan/cau-hinh', DEFAULT_SAFETY_CONFIG, 200);
  });

  it('thư viện mối nguy, chủ đề họp, loại việc nguy hiểm: cấu hình toàn công ty; tham chiếu phải có thật; cờ PL-68 chỉ pháp chế đặt', async () => {
    const hz = await call('post', officerCompany, '/an-toan/moi-nguy', { ma: uniq('MN'), ten: 'Ngã từ trên cao (giả lập)', nhom: 'NGA_CAO', bienPhapGoiY: ['Đeo dây an toàn', 'Lan can tạm'] }, 201);
    expect(hz).toMatchObject({ nhom: 'NGA_CAO', bienPhapGoiY: ['Đeo dây an toàn', 'Lan can tạm'], dangDung: true });
    await call('post', officerSite, '/an-toan/moi-nguy', { ma: uniq('MN'), ten: 'x', nhom: 'KHAC' }, 403);
    await call('post', officerCompany, '/an-toan/moi-nguy', { ma: hz.ma, ten: 'Trùng mã', nhom: 'KHAC' }, 409);

    const wt = await call('post', officerCompany, '/an-toan/loai-viec-nguy-hiem', { ma: uniq('LV'), ten: 'Làm việc trên cao (giả lập)' }, 201);
    expect(wt).toMatchObject({ canPhanTichRuiRo: true, canGiayPhep: true, vaiTroCapGiayPhep: ['CAN_BO_AN_TOAN', 'CHI_HUY_TRUONG'], canThietBiConKiemDinh: true, yeuCauNghiemNgat: false, thoiHanToiDaGio: null });
    // Cán bộ an toàn không tự đặt cờ "yêu cầu nghiêm ngặt" (phần mềm và người dùng thường không tự suy PL-68).
    const denied = await call('post', officerCompany, '/an-toan/loai-viec-nguy-hiem', { ma: uniq('LV'), ten: 'Cẩu lắp (giả lập)', yeuCauNghiemNgat: true }, 403);
    expect(denied.message).toMatch(/PL-68/);
    await call('patch', officerCompany, `/an-toan/loai-viec-nguy-hiem/${wt.id}`, { yeuCauNghiemNgat: true }, 403);
    // Pháp chế đặt được cờ (chỉ cờ đó), nhưng không sửa trường khác.
    expect((await call('patch', legal, `/an-toan/loai-viec-nguy-hiem/${wt.id}`, { yeuCauNghiemNgat: true }, 200)).yeuCauNghiemNgat).toBe(true);
    await call('patch', legal, `/an-toan/loai-viec-nguy-hiem/${wt.id}`, { ten: 'Đổi tên' }, 403);
    // Loại chứng chỉ yêu cầu phải có trong cấu hình nhân sự.
    const badCert = await call('patch', officerCompany, `/an-toan/loai-viec-nguy-hiem/${wt.id}`, { loaiChungChiYeuCau: ['KHONG_CO_LOAI_NAY'] }, 400);
    expect(badCert.message).toMatch(/Loại chứng chỉ không có/);
    expect((await call('patch', officerCompany, `/an-toan/loai-viec-nguy-hiem/${wt.id}`, { thoiHanToiDaGio: 8 }, 200))).toMatchObject({ thoiHanToiDaGio: 8, yeuCauNghiemNgat: true });

    const topicBody = { ma: uniq('CD'), tieuDe: 'Làm việc trên cao an toàn (giả lập)', noiDung: 'Kiểm tra dây an toàn trước khi lên giàn.', moiNguyIds: [hz.id], loaiViecIds: [wt.id] };
    const topic = await call('post', officerCompany, '/an-toan/chu-de', topicBody, 201);
    expect(topic).toMatchObject({ moiNguyIds: [hz.id], loaiViecIds: [wt.id] });
    await call('post', officerCompany, '/an-toan/chu-de', { ...topicBody, ma: uniq('CD'), moiNguyIds: ['00000000-0000-4000-8000-000000000000'] }, 400);
    await call('patch', officerCompany, `/an-toan/chu-de/${topic.id}`, { dangDung: false }, 200);
    // Ai xem an toàn ở dự án nào đó cũng đọc được thư viện; chủ đề ngừng dùng chỉ hiện khi xin tất cả.
    expect((await call('get', engineer, '/an-toan/chu-de', undefined, 200)).some((x: { id: string }) => x.id === topic.id)).toBe(false);
    expect((await call('get', engineer, '/an-toan/chu-de?tatCa=1', undefined, 200)).some((x: { id: string }) => x.id === topic.id)).toBe(true);
    expect((await call('get', engineer, '/an-toan/moi-nguy', undefined, 200)).some((x: { id: string }) => x.id === hz.id)).toBe(true);
    expect((await call('get', engineer, '/an-toan/loai-viec-nguy-hiem', undefined, 200)).some((x: { id: string }) => x.id === wt.id)).toBe(true);
  });

  it('PL-08: người phụ trách an toàn từ nhân sự chủ chốt (có tài khoản, khoảng ngày); thiếu người còn hiệu lực thì cảnh báo', async () => {
    const profile0 = await call('get', officerSite, `/du-an/${projectId}/an-toan/ho-so?ngay=2026-12-04`, undefined, 200);
    expect(profile0.canhBao.map((c: { ma: string }) => c.ma)).toContain('PL-08');
    // Dòng cũ (đã hết khoảng ngày) không tính.
    await call('post', admin, `/du-an/${projectId}/nhan-su`, { hoTen: 'Người phụ trách cũ (giả lập)', vaiTro: 'PHU_TRACH_AN_TOAN', tuNgay: '2026-01-01', denNgay: '2026-11-30' }, 201);
    await call('post', admin, `/du-an/${projectId}/nhan-su`, { hoTen: 'Sai khoảng ngày', vaiTro: 'PHU_TRACH_AN_TOAN', tuNgay: '2026-12-10', denNgay: '2026-12-01' }, 400);
    await call('post', admin, `/du-an/${projectId}/nhan-su`, { hoTen: 'Tài khoản lạ', vaiTro: 'PHU_TRACH_AN_TOAN', taiKhoanId: '00000000-0000-4000-8000-000000000000' }, 400);
    expect((await call('get', officerSite, `/du-an/${projectId}/an-toan/ho-so?ngay=2026-12-04`, undefined, 200)).canhBao.map((c: { ma: string }) => c.ma)).toContain('PL-08');
    const person = await call('post', admin, `/du-an/${projectId}/nhan-su`, { hoTen: 'Cán bộ an toàn (giả lập)', vaiTro: 'PHU_TRACH_AN_TOAN', taiKhoanId: officerSite.id, tuNgay: '2026-12-01' }, 201);
    expect(person).toMatchObject({ userId: officerSite.id });
    const profile = await call('get', officerSite, `/du-an/${projectId}/an-toan/ho-so?ngay=2026-12-04`, undefined, 200);
    expect(profile.canhBao.map((c: { ma: string }) => c.ma)).not.toContain('PL-08');
    expect(profile.nguoiPhuTrach).toEqual(expect.arrayContaining([expect.objectContaining({ hoTen: 'Cán bộ an toàn (giả lập)', taiKhoanId: officerSite.id, tuNgay: '2026-12-01', denNgay: null, conHieuLuc: true })]));
    // Sửa bằng màn hình cũ (không gửi ba trường mới) không xóa tài khoản và khoảng ngày.
    const kept = await call('patch', admin, `/nhan-su/${person.id}`, { hoTen: 'Cán bộ an toàn (giả lập)', vaiTro: 'PHU_TRACH_AN_TOAN' }, 200);
    expect(kept).toMatchObject({ userId: officerSite.id });
    expect(kept.fromDate.slice(0, 10)).toBe('2026-12-01');
    await call('patch', admin, `/nhan-su/${person.id}`, { hoTen: 'Cán bộ an toàn (giả lập)', vaiTro: 'PHU_TRACH_AN_TOAN', denNgay: '2026-11-01' }, 400);
    // Người dự án khác không xem được hồ sơ an toàn dự án này.
    await call('get', outsider, `/du-an/${projectId}/an-toan/ho-so`, undefined, 404);
  });

  it('tài liệu an toàn: nháp → chờ duyệt → duyệt (người lập không tự duyệt); sửa bản đã duyệt = phiên bản mới, bản cũ giữ lại', async () => {
    const doc = await call('post', officerSite, `/du-an/${projectId}/an-toan/tai-lieu`, { loai: 'NOI_QUY', ten: 'Nội quy công trường (giả lập)' }, 201);
    expect(doc).toMatchObject({ so: expect.stringMatching(/^ATD-\d{4}$/), phienBan: 1, trangThai: 'NHAP', tenLoai: 'Nội quy công trường' });
    await call('post', officerSite, `/du-an/${projectId}/an-toan/tai-lieu`, { loai: 'LOAI_LA', ten: 'x' }, 400);
    await call('post', engineer, `/du-an/${projectId}/an-toan/tai-lieu`, { loai: 'NOI_QUY', ten: 'x' }, 403);
    await call('post', outsider, `/du-an/${projectId}/an-toan/tai-lieu`, { loai: 'NOI_QUY', ten: 'x' }, 404);
    await call('patch', officerSite, `/an-toan/tai-lieu/${doc.id}`, { ghiChu: 'Bản phổ biến cho người mới' }, 200);
    await call('post', officerSite, `/an-toan/tai-lieu/${doc.id}/duyet`, {}, 409);
    await call('post', officerSite, `/an-toan/tai-lieu/${doc.id}/gui-duyet`, {}, 201);
    await call('patch', officerSite, `/an-toan/tai-lieu/${doc.id}`, { ten: 'Không sửa được khi chờ duyệt' }, 409);
    const self = await call('post', officerSite, `/an-toan/tai-lieu/${doc.id}/duyet`, {}, 403);
    expect(self.message).toMatch(/không được tự duyệt/);
    // Trả lại phải có lý do; trả lại thì về nháp.
    await call('post', chief, `/an-toan/tai-lieu/${doc.id}/tra-lai`, {}, 400);
    expect((await call('post', chief, `/an-toan/tai-lieu/${doc.id}/tra-lai`, { lyDo: 'Bổ sung sơ đồ lối thoát' }, 201)).trangThai).toBe('NHAP');
    await call('post', officerSite, `/an-toan/tai-lieu/${doc.id}/gui-duyet`, {}, 201);
    const v1 = await call('post', chief, `/an-toan/tai-lieu/${doc.id}/duyet`, {}, 201);
    expect(v1).toMatchObject({ trangThai: 'DA_DUYET', nguoiDuyetId: chief.id });
    await call('patch', officerSite, `/an-toan/tai-lieu/${doc.id}`, { ten: 'Sửa đè' }, 409);

    const v2 = await call('post', officerSite, `/an-toan/tai-lieu/${doc.id}/phien-ban-moi`, {}, 201);
    expect(v2).toMatchObject({ so: doc.so, phienBan: 2, trangThai: 'NHAP', phienBanTruocId: doc.id, ghiChu: 'Bản phổ biến cho người mới' });
    await call('post', officerSite, `/an-toan/tai-lieu/${doc.id}/phien-ban-moi`, {}, 409); // đã có bản 2 chưa duyệt
    // Trong lúc bản 2 chưa duyệt, bản hiện hành vẫn là bản 1 đã duyệt.
    const current = await call('get', engineer, `/du-an/${projectId}/an-toan/tai-lieu`, undefined, 200);
    expect(current.find((x: { so: string }) => x.so === doc.so)).toMatchObject({ phienBan: 1, trangThai: 'DA_DUYET' });
    await call('patch', officerSite, `/an-toan/tai-lieu/${v2.id}`, { ten: 'Nội quy công trường (giả lập) — sửa đổi' }, 200);
    await call('post', officerSite, `/an-toan/tai-lieu/${v2.id}/gui-duyet`, {}, 201);
    await call('post', chief, `/an-toan/tai-lieu/${v2.id}/duyet`, {}, 201);
    const detail = await call('get', engineer, `/an-toan/tai-lieu/${doc.id}`, undefined, 200);
    expect(detail.phienBan.map((v: { phienBan: number; trangThai: string }) => [v.phienBan, v.trangThai])).toEqual([[2, 'DA_DUYET'], [1, 'HET_HIEU_LUC']]);
    expect((await call('get', engineer, `/du-an/${projectId}/an-toan/tai-lieu?tatCaPhienBan=1`, undefined, 200)).filter((x: { so: string }) => x.so === doc.so)).toHaveLength(2);
    // Phạm vi: người dự án khác không thấy.
    await call('get', outsider, `/an-toan/tai-lieu/${doc.id}`, undefined, 404);
    await call('get', outsider, `/du-an/${projectId}/an-toan/tai-lieu`, undefined, 404);
  });

  it('ghi nhận chấp thuận bên ngoài: chỉ cho bản đã duyệt, tệp phải đính vào chính tài liệu đó', async () => {
    const doc = await call('post', officerSite, `/du-an/${projectId}/an-toan/tai-lieu`, { loai: 'KE_HOACH_AN_TOAN', ten: 'Kế hoạch an toàn tổng thể (giả lập)' }, 201);
    const accept = { ben: 'TU_VAN_GIAM_SAT', tenBen: 'Tư vấn giám sát giả lập', ngay: '2026-12-03', soVanBan: 'CV-GL-01' };
    await call('post', officerSite, `/an-toan/tai-lieu/${doc.id}/chap-thuan`, accept, 409);
    await call('post', officerSite, `/an-toan/tai-lieu/${doc.id}/gui-duyet`, {}, 201);
    await call('post', chief, `/an-toan/tai-lieu/${doc.id}/duyet`, {}, 201);
    const up = await api(t.app, officerSite).upload('/tep', Buffer.from('van ban chap thuan gia lap'), 'chap-thuan-gia-lap.pdf', { doiTuong: 'SafetyDocument', doiTuongId: doc.id });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const other = await call('post', officerSite, `/du-an/${projectId}/an-toan/tai-lieu`, { loai: 'PHONG_CHAY', ten: 'Phương án phòng cháy (giả lập)' }, 201);
    const upOther = await api(t.app, officerSite).upload('/tep', Buffer.from('tep khac'), 'tep-khac.pdf', { doiTuong: 'SafetyDocument', doiTuongId: other.id });
    expect(upOther.status).toBe(201);
    await call('post', officerSite, `/an-toan/tai-lieu/${doc.id}/chap-thuan`, { ...accept, tepId: upOther.body.id }, 400);
    await call('post', engineer, `/an-toan/tai-lieu/${doc.id}/chap-thuan`, { ...accept, tepId: up.body.id }, 403);
    const rec = await call('post', officerSite, `/an-toan/tai-lieu/${doc.id}/chap-thuan`, { ...accept, tepId: up.body.id }, 201);
    expect(rec).toMatchObject({ ben: 'TU_VAN_GIAM_SAT', ngay: '2026-12-03', tepId: up.body.id });
    const detail = await call('get', chief, `/an-toan/tai-lieu/${doc.id}`, undefined, 200);
    expect(detail.chapThuanBenNgoai).toHaveLength(1);
    // Hết hiệu lực phải có lý do.
    await call('post', officerSite, `/an-toan/tai-lieu/${doc.id}/het-hieu-luc`, {}, 400);
    expect((await call('post', officerSite, `/an-toan/tai-lieu/${doc.id}/het-hieu-luc`, { lyDo: 'Thay bằng kế hoạch mới (giả lập)' }, 201)).trangThai).toBe('HET_HIEU_LUC');
  });

  it('nhắc AN_TOAN (khung): loại tài liệu được đánh dấu bắt buộc mà dự án chưa có bản duyệt thì nhắc người lập được tài liệu; có bản duyệt thì hết', async () => {
    // Truyền cấu hình trực tiếp, không đổi cấu hình dùng chung (các tệp kiểm thử khác chạy song song đọc trung tâm nhắc hạn).
    const cfg = { ...DEFAULT_SAFETY_CONFIG, loaiTaiLieu: DEFAULT_SAFETY_CONFIG.loaiTaiLieu.map((x) => ({ ...x, batBuoc: x.ma === 'UNG_CUU_KHAN_CAP' })) };
    const at = new Date('2026-12-04T00:00:00.000Z');
    const me = (await loadUserContext(t.prisma, officerSite.id))!;
    const before = (await safetyReminders(t.prisma, me, at, cfg)).filter((i) => i.duAnId === projectId);
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({ loai: 'AN_TOAN', khoaId: `tai-lieu:${projectId}:UNG_CUU_KHAN_CAP`, moTa: expect.stringMatching(/Phương án ứng cứu khẩn cấp/) });
    // Mặc định (chưa loại nào bắt buộc) thì không nhắc gì; người không lập được tài liệu không nhận.
    expect((await safetyReminders(t.prisma, me, at, DEFAULT_SAFETY_CONFIG)).filter((i) => i.duAnId === projectId)).toHaveLength(0);
    const eng = (await loadUserContext(t.prisma, engineer.id))!;
    expect(await safetyReminders(t.prisma, eng, at, cfg)).toHaveLength(0);
    const doc = await call('post', officerSite, `/du-an/${projectId}/an-toan/tai-lieu`, { loai: 'UNG_CUU_KHAN_CAP', ten: 'Phương án ứng cứu (giả lập)' }, 201);
    await call('post', officerSite, `/an-toan/tai-lieu/${doc.id}/gui-duyet`, {}, 201);
    await call('post', chief, `/an-toan/tai-lieu/${doc.id}/duyet`, {}, 201);
    expect((await safetyReminders(t.prisma, me, at, cfg)).filter((i) => i.duAnId === projectId)).toHaveLength(0);
  });
});
