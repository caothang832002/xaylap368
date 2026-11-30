// M19-1 (docs/52 mục 3.1, 4.1, 4.10, 5; kiểm thử M19 số 1, 2, 15 phần hồ sơ): hồ sơ nhân viên, dữ liệu riêng tư tách bảng.
// PL-17 (TC-PL-016): che dữ liệu riêng tư, nhật ký truy cập HO_SO_NHAN_SU, không gửi dữ liệu hồ sơ ra AI ngoài.
// Dữ liệu đều là giả lập, số giả rõ ràng (000000000001…).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { findSensitiveRoute } from '../../app/server/src/access/sensitive-routes.js';
import { registerAiProvider, resolveAiProvider, type AiProvider } from '../../app/server/src/ai/ai-provider.js';
import { nhanSuConfigFrom, DEFAULT_NHAN_SU_CONFIG } from '../../app/server/src/personnel/hr-config.js';
import { hrTokens } from '../../app/server/src/personnel/hr-ai-guard.js';
import { lastFour, PRIVATE_FIELDS, privateAccess, privateView } from '../../app/server/src/personnel/hr-privacy.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const PRIVATE_COLUMNS = Object.values(PRIVATE_FIELDS) as string[];
const schema = readFileSync(join(__dirname, '../../app/server/prisma/schema.prisma'), 'utf8').replace(/\r/g, '');

describe('M19-1: hàm thuần hồ sơ nhân viên', () => {
  it('PL-17: không trường riêng tư nào nằm ngoài bảng EmployeePrivate (soát lược đồ)', () => {
    // Partner.taxCode là mã số thuế của doanh nghiệp đối tác, không phải dữ liệu cá nhân.
    const allowed: Record<string, string[]> = { Partner: ['taxCode'] };
    const found: Record<string, string[]> = {};
    for (const m of schema.matchAll(/model (\w+) \{([\s\S]*?)\n\}/g)) {
      if (m[1] === 'EmployeePrivate') continue;
      const names = m[2].split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//') && !l.startsWith('@@')).map((l) => l.split(/\s+/)[0]);
      const hit = names.filter((n) => PRIVATE_COLUMNS.includes(n) && !(allowed[m[1]] ?? []).includes(n));
      if (hit.length) found[m[1]] = hit;
    }
    expect(found).toEqual({});
    // Hồ sơ nhân viên và công nhân không có cột nào gợi tên số định danh, tài khoản, điện thoại, địa chỉ.
    for (const model of ['Employee', 'Worker']) {
      const body = schema.match(new RegExp(`model ${model} \\{([\\s\\S]*?)\\n\\}`))![1];
      expect(body, model).not.toMatch(/^\s+(\w*(idNumber|cccd|cmnd|bank|account|phone|address|email|taxCode)\w*)\s/im);
    }
  });

  it('PL-17: che theo quyền — chính mình hoặc NHAN_SU_RIENG_TU_XEM thấy đủ; LUONG_LAP chỉ 4 số cuối; người khác null hết', () => {
    const row = {
      idNumber: '000000000001', idIssueDate: new Date('2020-01-02T00:00:00.000Z'), idIssuePlace: 'Nơi cấp giả lập', taxCode: '0000000001', socialInsuranceNo: '0000000001',
      bankName: 'Ngân hàng giả lập', bankAccountNo: '0000 0000 1234', phone: '0000000001', personalEmail: 'gia.lap@example.invalid', permanentAddress: 'Địa chỉ giả lập',
      currentAddress: 'Chỗ ở giả lập', emergencyName: 'Người thân giả lập', emergencyRelation: 'Anh', emergencyPhone: '0000000002', dependentsCount: 1, dependentsFrom: '2026-01',
    };
    expect(privateAccess({ self: true, canViewPrivate: false, canPayroll: false })).toBe('DAY_DU');
    expect(privateAccess({ self: false, canViewPrivate: true, canPayroll: false })).toBe('DAY_DU');
    expect(privateAccess({ self: false, canViewPrivate: false, canPayroll: true })).toBe('BON_SO_CUOI');
    expect(privateAccess({ self: false, canViewPrivate: false, canPayroll: false })).toBe('KHONG');
    const full = privateView(row, 'DAY_DU');
    expect(full).toMatchObject({ duocXem: 'DAY_DU', soDinhDanh: '000000000001', ngayCap: '2020-01-02', soTaiKhoan: '0000 0000 1234', soNguoiPhuThuoc: 1 });
    const four = privateView(row, 'BON_SO_CUOI');
    expect(four).toMatchObject({ duocXem: 'BON_SO_CUOI', soDinhDanh: '…0001', soTaiKhoan: '…1234' });
    expect(Object.entries(four).filter(([k, v]) => !['duocXem', 'soDinhDanh', 'soTaiKhoan'].includes(k) && v !== null)).toEqual([]);
    const none = privateView(row, 'KHONG');
    expect(Object.entries(none).filter(([k, v]) => k !== 'duocXem' && v !== null)).toEqual([]);
    expect(lastFour('12')).toBeNull();
    expect(lastFour(null)).toBeNull();
  });

  it('PL-17 (TC-PL-016): chỗ cắm AI luôn dùng bản nội bộ khi nội dung có dữ liệu hồ sơ nhân viên, kể cả dự án đã bật', () => {
    const external: AiProvider = { code: 'ngoai-m19', name: 'Ngoài giả lập', external: true, proposeDiary: async () => ({ congViec: [], suViec: [], khongTach: [] }) };
    const off = registerAiProvider(external);
    try {
      expect(resolveAiProvider(true).code).toBe('ngoai-m19');
      expect(resolveAiProvider(true, { coDuLieuNhanSu: true }).external).toBe(false);
      expect(resolveAiProvider(false).external).toBe(false);
    } finally {
      off();
    }
    expect(hrTokens('Gọi số 0000.000.001, tài khoản 0000 0000 1234, thư Gia.Lap@Example.invalid; đổ 12 m3')).toEqual({ soList: ['0000000001', '000000001234'], thuList: ['gia.lap@example.invalid'] });
  });

  it('cấu hình nhanSu: thiếu hoặc hỏng thì về mặc định từng trường; mã trùng, mã sai bỏ đi', () => {
    expect(nhanSuConfigFrom(null)).toEqual(DEFAULT_NHAN_SU_CONFIG);
    const cfg = nhanSuConfigFrom({ nhomTep: [{ ma: 'HO_SO', ten: ' Hồ sơ ' }, { ma: 'HO_SO', ten: 'Trùng' }, { ma: 'sai ma', ten: 'x' }], lyDoNghi: 'hỏng' });
    expect(cfg.nhomTep).toEqual([{ ma: 'HO_SO', ten: 'Hồ sơ' }]);
    expect(cfg.lyDoNghi).toEqual(DEFAULT_NHAN_SU_CONFIG.lyDoNghi);
  });

  it('vai trò PHONG_NHAN_SU và quyền mới theo bảng docs/52 mục 5; xem, tải dữ liệu riêng tư khai báo nhật ký truy cập', () => {
    expect(ROLE_PERMISSIONS.PHONG_NHAN_SU).toEqual(expect.arrayContaining(['NHAN_SU_HO_SO_XEM', 'NHAN_SU_HO_SO_SUA', 'NHAN_SU_RIENG_TU_XEM', 'NHAN_SU_CAU_HINH', 'GIAO_VIEC']));
    expect(ROLE_PERMISSIONS.PHONG_NHAN_SU).not.toContain('DU_AN_XEM');
    expect(ROLE_PERMISSIONS.PHONG_NHAN_SU).not.toContain('LUONG_LAP');
    expect(ROLE_PERMISSIONS.KE_TOAN).toEqual(expect.arrayContaining(['LUONG_LAP', 'LUONG_XEM']));
    expect(ROLE_PERMISSIONS.KE_TOAN).not.toContain('NHAN_SU_RIENG_TU_XEM');
    expect(ROLE_PERMISSIONS.KE_TOAN_TRUONG).toContain('LUONG_CHOT');
    for (const role of ['BAN_GIAM_DOC', 'GIAM_DOC_DU_AN', 'KE_TOAN_TRUONG', 'PHONG_KE_HOACH'] as const) expect(ROLE_PERMISSIONS[role]).toContain('NHAN_SU_HO_SO_XEM');
    for (const role of ['BAN_GIAM_DOC', 'GIAM_DOC_DU_AN', 'KE_TOAN', 'KE_TOAN_TRUONG', 'CHI_HUY_TRUONG'] as const) expect(ROLE_PERMISSIONS[role]).not.toContain('NHAN_SU_RIENG_TU_XEM');
    expect(findSensitiveRoute('GET', '/api/nhan-vien/:id/rieng-tu')).toMatchObject({ kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU' });
    expect(findSensitiveRoute('GET', '/api/nhan-vien/tep/:fileId')).toMatchObject({ kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU' });
  });
});

describe.skipIf(!hasDatabase)('M19-1: hồ sơ nhân viên (PostgreSQL)', () => {
  let t: TestApp;
  let projectId = '';
  let unitId = '';
  let hr: TestUser;
  let accountant: TestUser;
  let director: TestUser;
  let staff: TestUser;
  let other: TestUser;
  let admin: TestUser;
  let outsider: TestUser;
  let staffEmployeeId = '';
  let mark = '';

  beforeAll(async () => {
    t = await createTestApp();
    mark = uniq('M19');
    projectId = await createProject(t.prisma, 'Dự án hồ sơ nhân viên');
    unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Phòng giả lập M19', type: 'PHONG', validFrom: new Date('2026-01-01') } })).id;
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    staff = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    other = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    outsider = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    await t.prisma.user.update({ where: { id: outsider.id }, data: { external: true } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('lập hồ sơ: chỉ NHAN_SU_HO_SO_SUA toàn công ty; trùng họ tên + ngày sinh thì cảnh báo, không chặn; mã trùng thì chặn', async () => {
    const title = (await api(t.app, hr).post('/chuc-danh', { ma: uniq('KS').toUpperCase().replace(/[^A-Z0-9_]/g, '_'), ten: 'Kỹ sư giả lập', nhom: 'KY_THUAT' }).expect(201)).body;
    const body = { ma: `${mark}-1`, hoTen: `Nguyễn Giả Lập ${mark}`, ngaySinh: '1990-05-06', donViId: unitId, chucDanhId: title.id, loai: 'GIAN_TIEP_CONG_TRUONG', trinhDo: 'DAI_HOC', soThangKinhNghiemTruoc: 24, ngayVao: '2024-01-02' };
    for (const user of [staff, director, accountant, outsider]) await api(t.app, user).post('/nhan-vien', body).expect(403);
    const created = (await api(t.app, hr).post('/nhan-vien', body).expect(201)).body;
    staffEmployeeId = created.id;
    expect(created).toMatchObject({ ma: `${mark}-1`, chucDanh: { ten: 'Kỹ sư giả lập' }, loai: 'GIAN_TIEP_CONG_TRUONG', trinhDo: 'DAI_HOC', canhBaoTrung: [] });
    await api(t.app, hr).post('/nhan-vien', body).expect(409);
    const twin = (await api(t.app, hr).post('/nhan-vien', { ...body, ma: `${mark}-2`, hoTen: body.hoTen.toUpperCase() }).expect(201)).body;
    expect(twin.canhBaoTrung).toEqual([expect.objectContaining({ id: staffEmployeeId, ma: `${mark}-1` })]);
    await api(t.app, hr).post('/nhan-vien', { ...body, ma: `${mark}-3`, lyDoNghi: 'KHONG_CO' }).expect(400);
    // Không tự làm quản lý của chính mình, không tạo vòng.
    await api(t.app, hr).put(`/nhan-vien/${staffEmployeeId}`, { ...body, quanLyId: staffEmployeeId }).expect(400);
    await api(t.app, hr).put(`/nhan-vien/${twin.id}`, { ...body, ma: `${mark}-2`, quanLyId: staffEmployeeId }).expect(200);
    await api(t.app, hr).put(`/nhan-vien/${staffEmployeeId}`, { ...body, quanLyId: twin.id }).expect(400);
    await api(t.app, hr).put(`/nhan-vien/${twin.id}`, { ...body, ma: `${mark}-2`, quanLyId: null }).expect(200);
    // Nối tài khoản: một nhân viên một tài khoản, không nối tài khoản ngoài.
    await api(t.app, hr).put(`/nhan-vien/${staffEmployeeId}/tai-khoan`, { taiKhoanId: outsider.id }).expect(400);
    await api(t.app, hr).put(`/nhan-vien/${staffEmployeeId}/tai-khoan`, { taiKhoanId: staff.id }).expect(200);
    await api(t.app, hr).put(`/nhan-vien/${twin.id}/tai-khoan`, { taiKhoanId: staff.id }).expect(409);
  });

  it('PL-17 (kiểm thử M19 số 1): dữ liệu riêng tư — người khác null, LUONG_LAP 4 số cuối, chính mình và phòng nhân sự thấy đủ; mỗi lần xem, sửa ghi nhật ký HO_SO_NHAN_SU; vết sửa không chép số', async () => {
    const data = { soDinhDanh: '000000000001', maSoThue: '0000000001', soSoBaoHiem: '0000000001', nganHang: 'Ngân hàng giả lập', soTaiKhoan: '000000009876', dienThoai: '0000000003', thuCaNhan: 'nv.gia.lap@example.invalid', soNguoiPhuThuoc: 2, phuThuocTuThang: '2026-01' };
    for (const user of [staff, accountant, director, other]) await api(t.app, user).put(`/nhan-vien/${staffEmployeeId}/rieng-tu`, data).expect(403);
    const before = await t.prisma.accessLog.count({ where: { category: 'HO_SO_NHAN_SU', path: { contains: staffEmployeeId } } });
    const saved = (await api(t.app, hr).put(`/nhan-vien/${staffEmployeeId}/rieng-tu`, data).expect(200)).body;
    expect(saved).toMatchObject({ duocXem: 'DAY_DU', soTaiKhoan: '000000009876' });

    const mine = (await api(t.app, staff).get(`/nhan-vien/${staffEmployeeId}/rieng-tu`).expect(200)).body;
    expect(mine).toMatchObject({ duocXem: 'DAY_DU', soDinhDanh: '000000000001', thuCaNhan: 'nv.gia.lap@example.invalid' });
    const byHr = (await api(t.app, hr).get(`/nhan-vien/${staffEmployeeId}/rieng-tu`).expect(200)).body;
    expect(byHr.soSoBaoHiem).toBe('0000000001');
    const byPayroll = (await api(t.app, accountant).get(`/nhan-vien/${staffEmployeeId}/rieng-tu`).expect(200)).body;
    expect(byPayroll).toMatchObject({ duocXem: 'BON_SO_CUOI', soTaiKhoan: '…9876', soDinhDanh: '…0001', maSoThue: null, dienThoai: null, nganHang: null });
    for (const user of [director, other]) {
      const masked = (await api(t.app, user).get(`/nhan-vien/${staffEmployeeId}/rieng-tu`).expect(200)).body;
      expect(Object.entries(masked).filter(([k, v]) => k !== 'duocXem' && v !== null)).toEqual([]);
    }
    await api(t.app, outsider).get(`/nhan-vien/${staffEmployeeId}/rieng-tu`).expect(403);

    // 1 lần sửa + 5 lần xem (chính mình, phòng nhân sự, kế toán, ban giám đốc, chỉ huy trưởng) → 6 dòng nhật ký nhóm HO_SO_NHAN_SU.
    const logs = await t.prisma.accessLog.findMany({ where: { category: 'HO_SO_NHAN_SU', path: { contains: staffEmployeeId } }, orderBy: { at: 'asc' } });
    expect(logs.length - before).toBe(6);
    expect(new Set(logs.map((l) => l.userId))).toEqual(new Set([hr.id, staff.id, accountant.id, director.id, other.id]));
    // Vết sửa chỉ có tên trường đổi; không bảng vết, nhật ký nào chép số định danh, số tài khoản.
    const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { entityType: 'EmployeePrivate', entityId: staffEmployeeId } });
    expect((audit.after as { truongDoi: string[] }).truongDoi).toEqual(expect.arrayContaining(['soDinhDanh', 'soTaiKhoan']));
    const dumped = JSON.stringify([audit, ...logs.map((l) => l.detail)]);
    expect(dumped).not.toContain('000000009876');
    expect(dumped).not.toContain('000000000001');
    // Hồ sơ thường không có trường riêng tư.
    const profile = (await api(t.app, hr).get(`/nhan-vien/${staffEmployeeId}`).expect(200)).body;
    expect(JSON.stringify(profile)).not.toContain('000000009876');
  });

  it('kiểm thử M19 số 15 (phần hồ sơ): nhân viên xem đủ hồ sơ của mình, không xem được của người khác; người có NHAN_SU_HO_SO_XEM xem toàn công ty', async () => {
    const own = (await api(t.app, staff).get(`/nhan-vien/${staffEmployeeId}`).expect(200)).body;
    expect(own).toMatchObject({ id: staffEmployeeId, taiKhoan: { id: staff.id } });
    expect((await api(t.app, staff).get('/nhan-vien/cua-toi').expect(200)).body.id).toBe(staffEmployeeId);
    const ownList = (await api(t.app, staff).get('/nhan-vien').expect(200)).body as { id: string }[];
    expect(ownList.map((r) => r.id)).toEqual([staffEmployeeId]);
    const twin = await t.prisma.employee.findUniqueOrThrow({ where: { code: `${mark}-2` } });
    await api(t.app, staff).get(`/nhan-vien/${twin.id}`).expect(404);
    await api(t.app, other).get(`/nhan-vien/${staffEmployeeId}`).expect(404);
    await api(t.app, other).get('/nhan-vien/cua-toi').expect(404);
    expect(((await api(t.app, other).get('/nhan-vien').expect(200)).body as unknown[]).length).toBe(0);
    await api(t.app, outsider).get('/nhan-vien').expect(403);
    const all = (await api(t.app, director).get(`/nhan-vien?q=${encodeURIComponent(mark)}`).expect(200)).body as { ma: string }[];
    expect(all.map((r) => r.ma).sort()).toEqual([`${mark}-1`, `${mark}-2`]);
    // Nhân viên xem được, không sửa được hồ sơ của mình.
    await api(t.app, staff).put(`/nhan-vien/${staffEmployeeId}`, { ma: `${mark}-1`, hoTen: 'Tự sửa', donViId: unitId }).expect(403);
  });

  it('tệp hồ sơ: nhóm theo cấu hình; chính mình và người xem hồ sơ tải được, có nhật ký; người khác không', async () => {
    await api(t.app, hr).upload(`/nhan-vien/${staffEmployeeId}/tep`, Buffer.from('bang cap gia lap'), 'bang-cap.pdf', { nhom: 'KHONG_CO' }).expect(400);
    await api(t.app, staff).upload(`/nhan-vien/${staffEmployeeId}/tep`, Buffer.from('x'), 'x.pdf', { nhom: 'BANG_CAP' }).expect(403);
    const file = (await api(t.app, hr).upload(`/nhan-vien/${staffEmployeeId}/tep`, Buffer.from('bang cap gia lap'), 'bang-cap.pdf', { nhom: 'BANG_CAP' }).expect(201)).body;
    expect(file).toMatchObject({ nhom: 'BANG_CAP', tenTep: 'bang-cap.pdf' });
    expect(((await api(t.app, staff).get(`/nhan-vien/${staffEmployeeId}/tep`).expect(200)).body as unknown[]).length).toBe(1);
    const res = await api(t.app, staff).get(`/nhan-vien/tep/${file.id}`).expect(200);
    expect(Buffer.from(res.body as Buffer).toString()).toBe('bang cap gia lap');
    await api(t.app, director).get(`/nhan-vien/tep/${file.id}`).expect(200);
    await api(t.app, other).get(`/nhan-vien/tep/${file.id}`).expect(404);
    expect(await t.prisma.accessLog.count({ where: { category: 'HO_SO_NHAN_SU', path: `/api/nhan-vien/tep/${file.id}` } })).toBe(2);
    await api(t.app, hr).delete(`/nhan-vien/tep/${file.id}`).expect(200);
  });

  it('nối công nhân M13: chỉ nhân viên trực tiếp; một công nhân một nhân viên', async () => {
    const crewWorker = await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân giả lập', trade: 'NE', kind: 'BIEN_CHE' } });
    await api(t.app, hr).put(`/nhan-vien/${staffEmployeeId}/cong-nhan`, { congNhanId: crewWorker.id }).expect(400);
    const direct = (await api(t.app, hr).post('/nhan-vien', { ma: `${mark}-cn`, hoTen: 'Công nhân giả lập', donViId: unitId, loai: 'TRUC_TIEP', trinhDo: 'PHO_THONG' }).expect(201)).body;
    const direct2 = (await api(t.app, hr).post('/nhan-vien', { ma: `${mark}-cn2`, hoTen: 'Công nhân giả lập hai', donViId: unitId, loai: 'TRUC_TIEP' }).expect(201)).body;
    const linked = (await api(t.app, hr).put(`/nhan-vien/${direct.id}/cong-nhan`, { congNhanId: crewWorker.id }).expect(200)).body;
    expect(linked.congNhan).toMatchObject({ id: crewWorker.id });
    await api(t.app, hr).put(`/nhan-vien/${direct2.id}/cong-nhan`, { congNhanId: crewWorker.id }).expect(409);
    await api(t.app, hr).put(`/nhan-vien/${direct.id}/cong-nhan`, { congNhanId: null }).expect(200);
    expect((await t.prisma.worker.findUniqueOrThrow({ where: { id: crewWorker.id } })).employeeId).toBeNull();
  });

  it('nhân viên chuyển DA_NGHI còn tài khoản hoạt động: cảnh báo và nhắc NHAN_SU cho quản trị; tài khoản KHÔNG tự bị khóa', async () => {
    const quitter = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const emp = (await api(t.app, hr).post('/nhan-vien', { ma: `${mark}-nghi`, hoTen: `Người nghỉ ${mark}`, donViId: unitId }).expect(201)).body;
    await api(t.app, hr).put(`/nhan-vien/${emp.id}/tai-khoan`, { taiKhoanId: quitter.id }).expect(200);
    const left = (await api(t.app, hr).put(`/nhan-vien/${emp.id}`, { ma: `${mark}-nghi`, hoTen: `Người nghỉ ${mark}`, donViId: unitId, trangThai: 'DA_NGHI', ngayNghi: '2026-11-20', lyDoNghi: 'XIN_NGHI' }).expect(200)).body;
    expect(left.canhBao).toEqual([expect.stringMatching(/vẫn hoạt động/)]);
    expect((await t.prisma.user.findUniqueOrThrow({ where: { id: quitter.id } })).active).toBe(true);
    const board = (await api(t.app, admin).get('/nhac-han?loai=NHAN_SU').expect(200)).body;
    const items = (board.muc ?? board.dong ?? board) as { loai: string; id: string; duAnId: string | null; moTa: string }[];
    const item = items.find((i) => i.id === emp.id);
    expect(item).toMatchObject({ loai: 'NHAN_SU', duAnId: null });
    expect(item?.moTa).toMatch(/khóa tài khoản/);
    // Người không quản lý người dùng không nhận nhắc này.
    const hrBoard = (await api(t.app, hr).get('/nhac-han?loai=NHAN_SU').expect(200)).body;
    expect(((hrBoard.muc ?? hrBoard.dong ?? hrBoard) as { id: string }[]).some((i) => i.id === emp.id)).toBe(false);
    // Khóa tài khoản thì hết nhắc.
    await t.prisma.user.update({ where: { id: quitter.id }, data: { active: false } });
    const after = (await api(t.app, admin).get('/nhac-han?loai=NHAN_SU').expect(200)).body;
    expect(((after.muc ?? after.dong ?? after) as { id: string }[]).some((i) => i.id === emp.id)).toBe(false);
  }, 60_000); // trung tâm nhắc hạn của quản trị đọc mọi phân hệ — chậm khi chạy cùng cả bộ kiểm thử

  it('PL-17 (kiểm thử M19 số 2, TC-PL-016): nội dung gửi AI có trường hồ sơ nhân viên thì không đi ra dịch vụ ngoài dù dự án đã bật', async () => {
    const director2 = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    const calls: string[] = [];
    const off = registerAiProvider({ code: 'ngoai-m19-db', name: 'Ngoài giả lập M19', external: true, proposeDiary: async (text) => { calls.push(text); return { congViec: [], suViec: [], khongTach: [text] }; } });
    try {
      await api(t.app, director2).put(`/du-an/${projectId}/ai/cau-hinh`, { choPhepGuiRaNgoai: true }).expect(200);
      const writer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
      const blocked = (await api(t.app, writer).post(`/du-an/${projectId}/nhat-ky/ai/de-xuat`, { vanBan: 'Chuyển lương vào tài khoản 0000 0000 9876 giả lập' }).expect(201)).body;
      expect(blocked.nhaCungCap).toMatchObject({ goiRaNgoai: false });
      expect(blocked.ghiChu).toMatch(/hồ sơ nhân viên/);
      const blockedMail = (await api(t.app, writer).post(`/du-an/${projectId}/nhat-ky/ai/de-xuat`, { vanBan: 'Liên hệ NV.Gia.Lap@example.invalid để nhận vật tư' }).expect(201)).body;
      expect(blockedMail.nhaCungCap.goiRaNgoai).toBe(false);
      expect(calls).toEqual([]);
      const allowed = (await api(t.app, writer).post(`/du-an/${projectId}/nhat-ky/ai/de-xuat`, { vanBan: 'Đổ 12 m3 bê tông giả lập' }).expect(201)).body;
      expect(allowed.nhaCungCap).toMatchObject({ ma: 'ngoai-m19-db', goiRaNgoai: true });
      expect(calls).toEqual(['Đổ 12 m3 bê tông giả lập']);
    } finally {
      off();
      await api(t.app, director2).put(`/du-an/${projectId}/ai/cau-hinh`, { choPhepGuiRaNgoai: false }).expect(200);
    }
  });

  it('cấu hình nhanSu và chức danh: chỉ người có quyền toàn công ty đổi; có vết', async () => {
    await api(t.app, staff).put('/cau-hinh/nhan-su', { nhomTep: [{ ma: 'A', ten: 'A' }], lyDoNghi: [] }).expect(403);
    const saved = (await api(t.app, hr).put('/cau-hinh/nhan-su', { nhomTep: [...DEFAULT_NHAN_SU_CONFIG.nhomTep, { ma: 'CHUNG_CHI', ten: 'Chứng chỉ' }], lyDoNghi: DEFAULT_NHAN_SU_CONFIG.lyDoNghi }).expect(200)).body;
    expect(saved.nhomTep.map((g: { ma: string }) => g.ma)).toContain('CHUNG_CHI');
    expect((await api(t.app, staff).get('/cau-hinh/nhan-su').expect(200)).body.nhomTep).toHaveLength(DEFAULT_NHAN_SU_CONFIG.nhomTep.length + 1);
    await api(t.app, hr).put('/cau-hinh/nhan-su', DEFAULT_NHAN_SU_CONFIG).expect(200);
    await api(t.app, staff).post('/chuc-danh', { ma: 'KHONG_DUOC', ten: 'x', nhom: 'QUAN_LY' }).expect(403);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'AppSetting', entityId: 'nhanSu' } })).toBeGreaterThanOrEqual(2);
  });
});
