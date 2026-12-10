// VC-1 (docs/74; PL-85 CHUA-DOI-CHIEU; PL-07 giữ nguyên): vòng đời thông tin bốn trạng thái của phiên bản bản vẽ —
// Đang soạn → Chia sẻ → Phát hành → Lưu trữ, nối với trạng thái duyệt M6-2 (NHAP, DA_DUYET, HUY) và trạng thái sử dụng M28-5.
// Chỉ bản Phát hành đang thi công mới "được dùng thi công". Bắt buộc Chia sẻ trước Phát hành là cấu hình của 368. Dữ liệu đều giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CDE_STATE_LABELS, cdeConfigFrom, cdeState, DEFAULT_CDE_CONFIG, usableForConstruction } from '../../app/server/src/completion/records-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

describe('VC-1: hàm thuần', () => {
  it('bốn trạng thái suy ra từ trạng thái sử dụng M28-5 và mốc chia sẻ; chỉ bản đang thi công được dùng thi công', () => {
    expect(cdeState('NHAP', null)).toBe('DANG_SOAN');
    expect(cdeState('NHAP', new Date())).toBe('CHIA_SE');
    expect(cdeState('DANG_THI_CONG', null)).toBe('PHAT_HANH');
    expect(cdeState('HOAN_CONG', null)).toBe('PHAT_HANH');
    expect(cdeState('BI_THAY_THE', null)).toBe('LUU_TRU');
    expect(cdeState('HUY', new Date())).toBe('LUU_TRU');
    expect(CDE_STATE_LABELS).toEqual({ DANG_SOAN: 'Đang soạn', CHIA_SE: 'Chia sẻ', PHAT_HANH: 'Phát hành', LUU_TRU: 'Lưu trữ' });
    expect((['NHAP', 'DANG_THI_CONG', 'BI_THAY_THE', 'HOAN_CONG', 'HUY'] as const).map(usableForConstruction)).toEqual([false, true, false, false, false]);
  });

  it('cấu hình vongDoiThongTin mặc định tắt, chỉ nhận đúng true', () => {
    expect(cdeConfigFrom(undefined)).toEqual(DEFAULT_CDE_CONFIG);
    expect(DEFAULT_CDE_CONFIG).toEqual({ batBuocChiaSeTruocPhatHanh: false, loaiHoSoThietKe: ['BAN_VE'] }); // VC-1d thêm loại hồ sơ thiết kế
    expect(cdeConfigFrom({ batBuocChiaSeTruocPhatHanh: 'true' })).toEqual({ batBuocChiaSeTruocPhatHanh: false, loaiHoSoThietKe: ['BAN_VE'] });
    expect(cdeConfigFrom({ batBuocChiaSeTruocPhatHanh: true })).toEqual({ batBuocChiaSeTruocPhatHanh: true, loaiHoSoThietKe: ['BAN_VE'] });
  });
});

describe.skipIf(!hasDatabase)('VC-1: vòng đời thông tin bản vẽ (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let engineer: TestUser; // kỹ thuật hiện trường: lập, chia sẻ; không có BAN_VE_DUYET
  let engineer2: TestUser;
  let director: TestUser; // giám đốc dự án: ghi nhận duyệt (Phát hành), trả lại
  let outsider: TestUser;
  let admin: TestUser;
  let drawingId: string;
  let revA: string;
  let revB: string;

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  const upload = async (user: TestUser, revisionId: string, name: string, status = 201) => {
    const res = await api(t.app, user).upload('/tep', Buffer.from(`%PDF-giả lập ${name}`), name, { doiTuong: 'DrawingRevision', doiTuongId: revisionId });
    expect(res.status, JSON.stringify(res.body)).toBe(status);
  };
  const approval = { nguoiDuyet: 'Chủ đầu tư giả lập', vanBanDuyet: 'QĐ-VC1/2026 (giả lập)', ngayDuyet: '2026-09-01' };
  type Rev = { id: string; trangThaiVongDoi: string; nhanTrangThaiVongDoi: string; duocDungThiCong: boolean; chiaSeLuc: string | null; nguoiChiaSe: string | null; ghiChuChiaSe: string | null };
  const revOf = (d: { phienBan: Rev[] }, id: string) => d.phienBan.find((r) => r.id === id)!;

  beforeAll(async () => {
    t = await createTestApp();
    await t.prisma.appSetting.deleteMany({ where: { key: 'vongDoiThongTin' } });
    projectId = await createProject(t.prisma, 'Dự án vòng đời thông tin giả lập');
    const other = await createProject(t.prisma, 'Dự án khác giả lập (VC-1)');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    engineer2 = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: other }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'vongDoiThongTin' } });
    await t?.close();
  });

  it('cấu hình: mặc định tắt; chỉ quản trị đổi được; giá trị sai bị từ chối; có nhật ký', async () => {
    expect(await get(engineer, '/cau-hinh/vong-doi-thong-tin')).toEqual({ batBuocChiaSeTruocPhatHanh: false, loaiHoSoThietKe: ['BAN_VE'] });
    await put(engineer, '/cau-hinh/vong-doi-thong-tin', { batBuocChiaSeTruocPhatHanh: true }, 403);
    await put(admin, '/cau-hinh/vong-doi-thong-tin', { batBuocChiaSeTruocPhatHanh: 'co' }, 400);
    const audits = () => t.prisma.auditLog.count({ where: { entityType: 'AppSetting', entityId: 'vongDoiThongTin' } });
    const before = await audits();
    expect(await put(admin, '/cau-hinh/vong-doi-thong-tin', { batBuocChiaSeTruocPhatHanh: true })).toEqual({ batBuocChiaSeTruocPhatHanh: true, loaiHoSoThietKe: ['BAN_VE'] });
    expect(await audits()).toBe(before + 1);
  });

  it('Đang soạn: phiên bản mới là Đang soạn, chưa được dùng thi công; bật cấu hình thì chưa chia sẻ không phát hành được', async () => {
    drawingId = (await post(engineer, `/du-an/${projectId}/ban-ve`, { soHieu: 'VC1-KC-01', ten: 'Mố M1 (giả lập)' })).id;
    const d = await post(engineer, `/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'A', loai: 'THIET_KE' });
    revA = d.phienBan[0].id;
    expect(revOf(d, revA)).toMatchObject({ trangThaiVongDoi: 'DANG_SOAN', nhanTrangThaiVongDoi: 'Đang soạn', duocDungThiCong: false, chiaSeLuc: null });
    expect(d.soPhienBanTheoVongDoi).toEqual({ DANG_SOAN: 1, CHIA_SE: 0, PHAT_HANH: 0, LUU_TRU: 0 });
    // Chưa có tệp thì không chia sẻ được.
    await post(engineer, `/ban-ve/phien-ban/${revA}/chia-se`, {}, 400);
    await upload(engineer, revA, 'VC1-KC-01-A.pdf');
    await post(director, `/ban-ve/phien-ban/${revA}/duyet`, approval, 409);
  });

  it('Chia sẻ: chỉ người lập chia sẻ; khóa sửa và khóa tệp; người ngoài dự án không thấy; có nhật ký', async () => {
    await post(engineer2, `/ban-ve/phien-ban/${revA}/chia-se`, {}, 403);
    await post(director, `/ban-ve/phien-ban/${revA}/chia-se`, {}, 403); // giám đốc dự án không có BAN_VE_SUA
    await post(outsider, `/ban-ve/phien-ban/${revA}/chia-se`, {}, 404);
    const d = await post(engineer, `/ban-ve/phien-ban/${revA}/chia-se`, { ghiChu: 'Gửi tư vấn xem xét (giả lập)' });
    expect(revOf(d, revA)).toMatchObject({ trangThaiVongDoi: 'CHIA_SE', nhanTrangThaiVongDoi: 'Chia sẻ', duocDungThiCong: false, ghiChuChiaSe: 'Gửi tư vấn xem xét (giả lập)' });
    expect(revOf(d, revA).chiaSeLuc).not.toBeNull();
    expect(revOf(d, revA).nguoiChiaSe).toBeTruthy();
    await post(engineer, `/ban-ve/phien-ban/${revA}/chia-se`, {}, 409);
    await put(engineer, `/ban-ve/phien-ban/${revA}`, { kyHieu: 'A1' }, 409);
    await upload(engineer, revA, 'them-tep.pdf', 404);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'Drawing', entityId: drawingId, action: 'CHIA_SE_PHIEN_BAN' } })).toBe(1);
  });

  it('trả về Đang soạn: phải có lý do; người lập rút về hoặc người có quyền duyệt trả lại; người khác không được; mở khóa sửa', async () => {
    await post(engineer2, `/ban-ve/phien-ban/${revA}/tra-ve-dang-soan`, { lyDo: 'Không phải bản của tôi' }, 403);
    await post(director, `/ban-ve/phien-ban/${revA}/tra-ve-dang-soan`, {}, 400);
    let d = await post(director, `/ban-ve/phien-ban/${revA}/tra-ve-dang-soan`, { lyDo: 'Thiếu mặt cắt 2-2 (giả lập)' });
    expect(revOf(d, revA)).toMatchObject({ trangThaiVongDoi: 'DANG_SOAN', chiaSeLuc: null, nguoiChiaSe: null });
    await post(director, `/ban-ve/phien-ban/${revA}/tra-ve-dang-soan`, { lyDo: 'Lần nữa' }, 409);
    await put(engineer, `/ban-ve/phien-ban/${revA}`, { kyHieu: 'A', noiDungThayDoi: 'Bổ sung mặt cắt 2-2' });
    await upload(engineer, revA, 'mat-cat-2-2.pdf');
    await post(engineer, `/ban-ve/phien-ban/${revA}/chia-se`, {});
    d = await post(engineer, `/ban-ve/phien-ban/${revA}/tra-ve-dang-soan`, { lyDo: 'Tự rút để sửa chữ (giả lập)' });
    expect(revOf(d, revA).trangThaiVongDoi).toBe('DANG_SOAN');
    const actions = (await t.prisma.auditLog.findMany({ where: { entityType: 'Drawing', entityId: drawingId }, select: { action: true } })).map((a) => a.action);
    expect(actions).toContain('TRA_LAI_PHIEN_BAN');
    expect(actions).toContain('RUT_CHIA_SE_PHIEN_BAN');
  });

  it('Phát hành: qua Chia sẻ rồi ghi nhận duyệt (BAN_VE_DUYET) thành Phát hành, được dùng thi công', async () => {
    await post(engineer, `/ban-ve/phien-ban/${revA}/chia-se`, {});
    await post(engineer, `/ban-ve/phien-ban/${revA}/duyet`, approval, 403); // kỹ thuật hiện trường không có quyền ghi nhận duyệt
    const d = await post(director, `/ban-ve/phien-ban/${revA}/duyet`, approval);
    expect(revOf(d, revA)).toMatchObject({ trangThaiVongDoi: 'PHAT_HANH', nhanTrangThaiVongDoi: 'Phát hành', duocDungThiCong: true, trangThaiSuDung: 'DANG_THI_CONG' });
    expect(d.banHienHanh).toMatchObject({ id: revA, trangThaiVongDoi: 'PHAT_HANH', duocDungThiCong: true });
    await post(director, `/ban-ve/phien-ban/${revA}/tra-ve-dang-soan`, { lyDo: 'Không được' }, 409);
    await post(engineer, `/ban-ve/phien-ban/${revA}/chia-se`, {}, 409);
  });

  it('Lưu trữ: bản điều chỉnh B phát hành thì A thành Lưu trữ (bị thay thế), không còn được dùng thi công; tắt cấu hình thì phát hành thẳng từ Đang soạn như cũ', async () => {
    await put(admin, '/cau-hinh/vong-doi-thong-tin', { batBuocChiaSeTruocPhatHanh: false });
    let d = await post(engineer, `/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'B', loai: 'DIEU_CHINH' });
    revB = d.phienBan.find((r: { kyHieu: string }) => r.kyHieu === 'B').id;
    await upload(engineer, revB, 'VC1-KC-01-B.pdf');
    d = await post(director, `/ban-ve/phien-ban/${revB}/duyet`, approval);
    expect(revOf(d, revB)).toMatchObject({ trangThaiVongDoi: 'PHAT_HANH', duocDungThiCong: true });
    expect(revOf(d, revA)).toMatchObject({ trangThaiVongDoi: 'LUU_TRU', nhanTrangThaiVongDoi: 'Lưu trữ', duocDungThiCong: false, trangThaiSuDung: 'BI_THAY_THE' });
    expect(d.soPhienBanTheoVongDoi).toEqual({ DANG_SOAN: 0, CHIA_SE: 0, PHAT_HANH: 1, LUU_TRU: 1 });
    const list = await get(engineer, `/du-an/${projectId}/ban-ve`);
    expect(list.find((x: { id: string }) => x.id === drawingId)).toMatchObject({ banHienHanh: { id: revB, duocDungThiCong: true }, soPhienBanTheoVongDoi: { PHAT_HANH: 1, LUU_TRU: 1 } });
  });

  it('hủy bản đang chia sẻ thì thành Lưu trữ', async () => {
    let d = await post(engineer, `/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'C', loai: 'DIEU_CHINH' });
    const revC = d.phienBan.find((r: { kyHieu: string }) => r.kyHieu === 'C').id;
    await upload(engineer, revC, 'VC1-KC-01-C.pdf');
    await post(engineer, `/ban-ve/phien-ban/${revC}/chia-se`, {});
    d = await post(engineer, `/ban-ve/phien-ban/${revC}/huy`, { lyDo: 'Lập nhầm (giả lập)' });
    expect(revOf(d, revC)).toMatchObject({ trangThaiVongDoi: 'LUU_TRU', duocDungThiCong: false });
    expect(revOf(d, revB).trangThaiVongDoi).toBe('PHAT_HANH');
  });
});
