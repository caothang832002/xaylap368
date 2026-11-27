// M8-2 (docs/46 mục M8): nhật ký truy cập — đăng nhập, xem và xuất dữ liệu nhạy cảm (đơn giá, công nợ, hồ sơ nhân sự),
// thay đổi quyền; không sửa, không xóa được; tra theo người, thời gian.
// Bài bắt buộc của đặc tả: "nhật ký truy cập ghi đủ khi xuất Excel có đơn giá".
// Dữ liệu trong tệp này đều là giả lập.
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findSensitiveRoute, NON_SENSITIVE_EXPORTS, normalizeRoutePath, SENSITIVE_ROUTES } from '../../app/server/src/access/sensitive-routes.js';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

/** Mọi đường dẫn khai báo trong các controller: [phương thức, đường dẫn]. */
function declaredRoutes(): { method: string; path: string }[] {
  const root = new URL('../../app/server/src/', import.meta.url);
  const routes: { method: string; path: string }[] = [];
  for (const entry of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!entry.endsWith('.controller.ts')) continue;
    const source = readFileSync(new URL(entry, root), 'utf8');
    const prefix = /@Controller\('([^']*)'\)/.exec(source)?.[1] ?? '';
    for (const m of source.matchAll(/@(Get|Post|Put|Patch|Delete)\((?:'([^']*)')?\)/g)) {
      routes.push({ method: m[1].toUpperCase(), path: [prefix, m[2] ?? ''].filter(Boolean).join('/') });
    }
  }
  return routes;
}

describe('M8-2: phân loại đường dẫn nhạy cảm (cấu hình)', () => {
  it('nhận ra đường dẫn theo khai báo của controller, có hay không có tiền tố /api', () => {
    expect(normalizeRoutePath('/api/hop-dong/:id/boq/xuat-excel')).toBe('hop-dong/:id/boq/xuat-excel');
    expect(findSensitiveRoute('GET', '/api/hop-dong/:id/boq/xuat-excel')).toMatchObject({ kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', project: 'contract' });
    expect(findSensitiveRoute('get', '/api/du-an/:projectId/nhan-su')).toMatchObject({ kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU' });
    expect(findSensitiveRoute('GET', '/api/cong-no')).toMatchObject({ category: 'CONG_NO', project: 'none' });
    expect(findSensitiveRoute('POST', '/api/hop-dong/:id/boq')).toBeNull();
    expect(findSensitiveRoute('GET', '/api/du-an')).toBeNull();
    expect(findSensitiveRoute('GET', undefined)).toBeNull();
  });

  it('mọi đường dẫn trong cấu hình đều có thật ở controller; mọi đường dẫn xuất tệp đều đã được phân loại', () => {
    const routes = declaredRoutes();
    expect(routes.length).toBeGreaterThan(300);
    const has = (method: string, path: string) => routes.some((r) => r.method === method && r.path === path);
    expect(SENSITIVE_ROUTES.filter((r) => !has(r.method, r.path)).map((r) => r.path)).toEqual([]);
    expect(Object.keys(NON_SENSITIVE_EXPORTS).filter((p) => !has('GET', p))).toEqual([]);
    const exports = routes.filter((r) => r.method === 'GET' && (/xuat-excel/.test(r.path) || /\/goi$/.test(r.path)));
    expect(exports.length).toBeGreaterThanOrEqual(6); // 5 tệp Excel và 1 gói tệp nén tại thời điểm làm việc M8-2
    const unclassified = exports.filter((r) => !findSensitiveRoute(r.method, r.path) && !(r.path in NON_SENSITIVE_EXPORTS)).map((r) => r.path);
    expect(unclassified).toEqual([]);
  });
});

describe.skipIf(!hasDatabase)('M8-2: nhật ký truy cập (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let admin: TestUser;
  let board: TestUser; // ban giám đốc: tra được nhật ký truy cập
  let editor: TestUser; // phòng hợp đồng: thấy đơn giá giao thầu
  let chief: TestUser; // chỉ huy trưởng: không thấy đơn giá giao thầu
  let outsider: TestUser; // người của dự án khác
  let subContract: ContractFixture;

  type Row = { loai: string; nhom: string | null; nguoiDungId: string | null; tenDangNhap: string; duAnId: string | null; phuongThuc: string | null; duongDan: string | null; luc: string; chiTiet: Record<string, unknown> | null; hoTen: string | null };
  const logsOf = async (query: string): Promise<{ tong: number; dong: Row[] }> => (await api(t.app, admin).get(`/nhat-ky-truy-cap?${query}`).expect(200)).body;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (nhật ký truy cập)');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (nhật ký truy cập)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: otherProjectId }]);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const sub = await createPartner(t.prisma, 'Thầu phụ giả lập (nhật ký truy cập)', ['THAU_PHU']);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (nhật ký truy cập)', ['CHU_DAU_TU']);
    const main = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-NKTC-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '9000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    subContract = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'GIAO_THAU', so: 'HĐTP-NKTC-01', ngayKy: '2026-08-10', benGiaoId: self.id, benNhanId: sub.id, giaTri: '900000000', hopDongChaId: main.id,
      phan: [{ ma: 'P1', ten: 'Thi công cọc', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    await api(t.app, editor).post(`/phien-ban/${subContract.versions[0].id}/boq`, { phanId: subContract.parts[0].id, noiDung: 'Cọc khoan nhồi D1000', donVi: 'm', khoiLuong: '120', donGia: '4500000' }).expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M8 bài bắt buộc: xuất Excel có đơn giá thì nhật ký truy cập ghi đủ ai, lúc nào, tệp nào, dự án nào, có thấy đơn giá giao thầu không', async () => {
    const before = new Date();
    const url = `/hop-dong/${subContract.id}/boq/xuat-excel?phienBanId=${subContract.versions[0].id}`;
    await api(t.app, editor).get(url).expect(200);
    await api(t.app, chief).get(url).expect(200);
    // Người ngoài dự án không lấy được tệp thì không có dòng "đã xuất".
    await api(t.app, outsider).get(url).expect(404);

    const byEditor = await logsOf(`nguoiDungId=${editor.id}&loai=XUAT_NHAY_CAM`);
    expect(byEditor.tong).toBe(1);
    expect(byEditor.dong[0]).toMatchObject({
      loai: 'XUAT_NHAY_CAM', nhom: 'DON_GIA', nguoiDungId: editor.id, duAnId: projectId, phuongThuc: 'GET', hoTen: 'Người dùng giả lập',
      duongDan: `/api/hop-dong/${subContract.id}/boq/xuat-excel`,
    });
    expect(byEditor.dong[0].chiTiet).toMatchObject({ duongDan: 'hop-dong/:id/boq/xuat-excel', thamSo: { id: subContract.id }, duocXemDonGiaGiaoThau: true });
    expect(new Date(byEditor.dong[0].luc).getTime()).toBeGreaterThanOrEqual(before.getTime() - 1000);

    // Chỉ huy trưởng cũng được ghi, kèm cờ cho biết tệp của họ đã che đơn giá giao thầu.
    const byChief = await logsOf(`nguoiDungId=${chief.id}&loai=XUAT_NHAY_CAM`);
    expect(byChief.tong).toBe(1);
    expect(byChief.dong[0].chiTiet).toMatchObject({ duocXemDonGiaGiaoThau: false });
    expect((await logsOf(`nguoiDungId=${outsider.id}`)).tong).toBe(0);

    // Xem BOQ trên màn hình (không xuất) ghi loại "xem".
    await api(t.app, editor).get(`/hop-dong/${subContract.id}/boq?phienBanId=${subContract.versions[0].id}`).expect(200);
    const viewed = await logsOf(`nguoiDungId=${editor.id}&loai=XEM_NHAY_CAM&nhom=DON_GIA`);
    expect(viewed.tong).toBe(1);
    expect(viewed.dong[0].duongDan).toBe(`/api/hop-dong/${subContract.id}/boq`);
  });

  it('xem hồ sơ nhân sự và công nợ cũng được ghi, đúng nhóm; đường dẫn không nhạy cảm thì không ghi', async () => {
    await api(t.app, editor).get(`/du-an/${projectId}/nhan-su`).expect(200);
    await api(t.app, board).get(`/du-an/${projectId}/cong-no`).expect(200);
    await api(t.app, board).get('/du-an').expect(200);
    expect((await logsOf(`nguoiDungId=${editor.id}&nhom=HO_SO_NHAN_SU`)).dong.map((r) => [r.loai, r.duAnId])).toEqual([['XEM_NHAY_CAM', projectId]]);
    const byBoard = await logsOf(`nguoiDungId=${board.id}`);
    expect(byBoard.dong.map((r) => [r.loai, r.nhom, r.duAnId])).toEqual([['XEM_NHAY_CAM', 'CONG_NO', projectId]]);
  });

  it('đăng nhập thành công và không thành công đều được ghi; không ghi mật khẩu', async () => {
    const username = uniq('dang-nhap');
    const user = await t.prisma.user.create({ data: { username, fullName: 'Người đăng nhập giả lập', passwordHash: await hashPassword('mat-khau-gia-lap-1') } });
    await api(t.app).post('/dang-nhap', { tenDangNhap: username, matKhau: 'sai-mat-khau' }).expect(401);
    await api(t.app).post('/dang-nhap', { tenDangNhap: username, matKhau: 'mat-khau-gia-lap-1' }).expect(200);
    const ghost = uniq('khong-co');
    await api(t.app).post('/dang-nhap', { tenDangNhap: ghost, matKhau: 'bat-ky-mat-khau' }).expect(401);

    const rows = (await logsOf(`tenDangNhap=${username}`)).dong;
    expect(rows.map((r) => r.loai)).toEqual(['DANG_NHAP', 'DANG_NHAP_THAT_BAI']); // mới nhất trước
    expect(rows.every((r) => r.nguoiDungId === user.id)).toBe(true);
    expect(rows[1].chiTiet).toEqual({ lyDo: 'SAI_MAT_KHAU' });
    const unknown = (await logsOf(`tenDangNhap=${ghost}`)).dong;
    expect(unknown).toHaveLength(1);
    expect(unknown[0]).toMatchObject({ loai: 'DANG_NHAP_THAT_BAI', nguoiDungId: null, chiTiet: { lyDo: 'KHONG_CO_TAI_KHOAN' } });
    expect(JSON.stringify([...rows, ...unknown])).not.toMatch(/mat-khau-gia-lap-1|sai-mat-khau|bat-ky-mat-khau/);
  });

  it('thay đổi quyền được ghi: tạo tài khoản, gán và gỡ vai trò, cấp và thu quyền riêng, khóa và mở khóa', async () => {
    const username = uniq('nhan-vien');
    const created = (await api(t.app, admin).post('/nguoi-dung', { tenDangNhap: username, hoTen: 'Nhân viên giả lập', matKhau: 'mat-khau-gia-lap-2' }).expect(201)).body;
    const target: TestUser = { id: created.id, token: (await api(t.app).post('/dang-nhap', { tenDangNhap: username, matKhau: 'mat-khau-gia-lap-2' }).expect(200)).body.token };
    const role = (await api(t.app, admin).post(`/nguoi-dung/${created.id}/vai-tro`, { vaiTro: 'CHI_HUY_TRUONG', duAnId: projectId }).expect(201)).body;
    const grant = (await api(t.app, admin).post(`/nguoi-dung/${created.id}/quyen-cap-rieng`, { duAnId: projectId, quyen: 'XEM_DON_GIA_GIAO_THAU' }).expect(201)).body;
    await api(t.app, admin).delete(`/nguoi-dung/${created.id}/quyen-cap-rieng/${grant.id}`).expect(200);
    await api(t.app, admin).delete(`/nguoi-dung/${created.id}/vai-tro/${role.id}`).expect(200);
    await api(t.app, target).get('/toi').expect(200);
    await api(t.app, admin).post(`/nguoi-dung/${created.id}/khoa`, {}).expect(400); // phải ghi lý do
    await api(t.app, admin).post(`/nguoi-dung/${admin.id}/khoa`, { lyDo: 'Thử tự khóa' }).expect(403);
    await api(t.app, admin).post(`/nguoi-dung/${created.id}/khoa`, { lyDo: 'Nghỉ việc (giả lập)' }).expect(201);
    // Khóa là mất quyền ngay, kể cả phiên đang mở; đăng nhập lại cũng không được.
    await api(t.app, target).get('/toi').expect(401);
    await api(t.app).post('/dang-nhap', { tenDangNhap: username, matKhau: 'mat-khau-gia-lap-2' }).expect(401);
    await api(t.app, admin).post(`/nguoi-dung/${created.id}/mo-khoa`).expect(201);
    await api(t.app, target).get('/toi').expect(200);
    // Người không có quyền quản lý người dùng không đổi được quyền và không để lại dòng "đổi quyền".
    await api(t.app, chief).post(`/nguoi-dung/${created.id}/khoa`, { lyDo: 'Không có quyền' }).expect(403);

    const rows = (await logsOf(`nguoiDungId=${admin.id}&loai=DOI_QUYEN&soDong=200`)).dong.filter((r) => (r.chiTiet?.doiTuong as { id?: string } | undefined)?.id === created.id).reverse();
    expect(rows.map((r) => r.chiTiet?.thaoTac)).toEqual(['TAO_TAI_KHOAN', 'GAN_VAI_TRO', 'CAP_QUYEN_RIENG', 'THU_QUYEN_RIENG', 'GO_VAI_TRO', 'KHOA_TAI_KHOAN', 'MO_KHOA_TAI_KHOAN']);
    expect(rows[1]).toMatchObject({ duAnId: projectId, chiTiet: { vaiTro: 'CHI_HUY_TRUONG', doiTuong: { tenDangNhap: username } } });
    expect(rows[2].chiTiet).toMatchObject({ quyen: 'XEM_DON_GIA_GIAO_THAU' });
    expect(rows[5].chiTiet).toMatchObject({ lyDo: 'Nghỉ việc (giả lập)' });
    expect((await logsOf(`nguoiDungId=${chief.id}&loai=DOI_QUYEN`)).tong).toBe(0);
    // Lần đăng nhập bị từ chối vì tài khoản khóa cũng có trong nhật ký.
    expect((await logsOf(`tenDangNhap=${username}&loai=DANG_NHAP_THAT_BAI`)).dong.map((r) => r.chiTiet?.lyDo)).toEqual(['TAI_KHOAN_BI_KHOA']);
  });

  it('không sửa, không xóa được: không có đường dẫn sửa xóa; cơ sở dữ liệu chặn UPDATE, DELETE, TRUNCATE', async () => {
    await t.prisma.accessLog.create({ data: { kind: 'DANG_NHAP', userId: admin.id, username: 'dong-thu-gia-lap' } });
    const row = await t.prisma.accessLog.findFirstOrThrow({ where: { username: 'dong-thu-gia-lap' } });
    await api(t.app, admin).delete(`/nhat-ky-truy-cap/${row.id}`).expect(404);
    await api(t.app, admin).put(`/nhat-ky-truy-cap/${row.id}`, { tenDangNhap: 'khac' }).expect(404);
    await api(t.app, admin).post('/nhat-ky-truy-cap', { loai: 'DANG_NHAP' }).expect(404);
    await expect(t.prisma.accessLog.update({ where: { id: row.id }, data: { username: 'da-sua' } })).rejects.toThrow();
    await expect(t.prisma.accessLog.delete({ where: { id: row.id } })).rejects.toThrow();
    await expect(t.prisma.accessLog.deleteMany({ where: { id: row.id } })).rejects.toThrow();
    await expect(t.prisma.$executeRawUnsafe('TRUNCATE "AccessLog"')).rejects.toThrow(/chỉ được thêm/);
    expect(await t.prisma.accessLog.findUnique({ where: { id: row.id } })).toMatchObject({ username: 'dong-thu-gia-lap' });
  });

  it('tra theo người và thời gian; chỉ quản trị và ban giám đốc tra được', async () => {
    await api(t.app, chief).get('/nhat-ky-truy-cap').expect(403);
    await api(t.app, editor).get('/nhat-ky-truy-cap').expect(403);
    await api(t.app, board).get('/nhat-ky-truy-cap?soDong=1').expect(200);
    await api(t.app, admin).get('/nhat-ky-truy-cap?tuNgay=khong-phai-ngay').expect(400);

    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const mine = await logsOf(`nguoiDungId=${editor.id}&tuNgay=${yesterday}&denNgay=${tomorrow}`);
    expect(mine.tong).toBeGreaterThanOrEqual(3);
    expect(mine.dong.every((r) => r.nguoiDungId === editor.id)).toBe(true);
    expect(mine.dong.map((r) => r.luc)).toEqual([...mine.dong.map((r) => r.luc)].sort().reverse());
    expect((await logsOf(`nguoiDungId=${editor.id}&tuNgay=${today}&denNgay=${today}`)).tong).toBeGreaterThanOrEqual(0);
    expect((await logsOf(`nguoiDungId=${editor.id}&tuNgay=${tomorrow}`)).tong).toBe(0);
    expect((await logsOf(`nguoiDungId=${editor.id}&denNgay=2026-01-01`)).tong).toBe(0);
    // Phân trang.
    const page1 = await logsOf(`nguoiDungId=${editor.id}&soDong=1&trang=1`);
    const page2 = await logsOf(`nguoiDungId=${editor.id}&soDong=1&trang=2`);
    expect(page1.dong).toHaveLength(1);
    expect(page2.dong[0].luc <= page1.dong[0].luc).toBe(true);
    expect(page1.tong).toBe(mine.tong);
  });
});
