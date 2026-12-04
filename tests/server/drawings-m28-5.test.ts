// M28-5 (docs/61 mục 3.6, 4.6; kiểm thử M28 số 12; PL-07 giữ nguyên): bản vẽ số — trạng thái sử dụng suy ra (không có cột lưu), danh mục theo
// hạng mục, người theo dõi (mặc định theo vai trò, tự theo dõi, đã tải bản cũ), thông báo và dòng chờ xác nhận khi duyệt phiên bản mới,
// nhắc "chưa xác nhận" cho giám đốc dự án, cờ "đã bị thay thế" khi mở/tải, xem trực tuyến PDF/ảnh có kiểm mã băm. Dữ liệu đều giả lập.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uploadDir } from '../../app/server/src/attachments/attachments.controller.js';
import {
  canViewOnline, DEFAULT_DRAWING_CONFIG, drawingConfigFrom, drawingUseStatus, isDwgLike, watchScopeKey, type RevisionState,
} from '../../app/server/src/completion/records-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

const rev = (seq: number, kind: RevisionState['kind'], status: RevisionState['status']): RevisionState => ({ id: `r${seq}`, seq, kind, status });

describe('M28-5: hàm thuần (kiểm thử M28 số 12)', () => {
  it('trạng thái sử dụng suy ra: bản duyệt mới nhất đang thi công, bản duyệt cũ bị thay thế (kèm bản thay), hoàn công riêng, nháp và hủy', () => {
    const list = [rev(1, 'THIET_KE', 'DA_DUYET'), rev(2, 'DIEU_CHINH', 'DA_DUYET'), rev(3, 'DIEU_CHINH', 'NHAP'), rev(4, 'DIEU_CHINH', 'HUY'), rev(5, 'HOAN_CONG', 'DA_DUYET'), rev(6, 'HOAN_CONG', 'DA_DUYET')];
    const s = drawingUseStatus(list);
    expect(s.get('r1')).toEqual({ trangThai: 'BI_THAY_THE', thayBoiId: 'r2' });
    expect(s.get('r2')).toEqual({ trangThai: 'DANG_THI_CONG', thayBoiId: null });
    expect(s.get('r3')).toEqual({ trangThai: 'NHAP', thayBoiId: null });
    expect(s.get('r4')).toEqual({ trangThai: 'HUY', thayBoiId: null });
    expect(s.get('r5')).toEqual({ trangThai: 'BI_THAY_THE', thayBoiId: 'r6' });
    expect(s.get('r6')).toEqual({ trangThai: 'HOAN_CONG', thayBoiId: null });
    // Bản điều chỉnh chưa duyệt không làm bản thiết kế bị thay (PL-07).
    expect(drawingUseStatus([rev(1, 'THIET_KE', 'DA_DUYET'), rev(2, 'DIEU_CHINH', 'NHAP')]).get('r1')?.trangThai).toBe('DANG_THI_CONG');
    // Hủy bản mới thì bản trước lại đang thi công.
    expect(drawingUseStatus([rev(1, 'THIET_KE', 'DA_DUYET'), rev(2, 'DIEU_CHINH', 'HUY')]).get('r1')?.trangThai).toBe('DANG_THI_CONG');
  });

  it('cấu hình banVe có mặc định, chỉ nhận vai trò hợp lệ và số ngày 1–60; khóa phạm vi theo dõi; loại tệp xem trực tuyến', () => {
    expect(drawingConfigFrom(undefined)).toEqual(DEFAULT_DRAWING_CONFIG);
    expect(DEFAULT_DRAWING_CONFIG).toEqual({ nguoiNhanMacDinh: ['CHI_HUY_TRUONG', 'KY_THUAT_HIEN_TRUONG', 'GIAM_DOC_DU_AN'], soNgayNhacChuaXacNhan: 2 });
    expect(drawingConfigFrom({ nguoiNhanMacDinh: ['THU_KHO', 'SAI'], soNgayNhacChuaXacNhan: 5 })).toEqual({ nguoiNhanMacDinh: ['THU_KHO'], soNgayNhacChuaXacNhan: 5 });
    expect(drawingConfigFrom({ soNgayNhacChuaXacNhan: 0 }).soNgayNhacChuaXacNhan).toBe(2);
    expect(drawingConfigFrom({ soNgayNhacChuaXacNhan: 1.5 }).soNgayNhacChuaXacNhan).toBe(2);
    expect([watchScopeKey('DU_AN'), watchScopeKey({ bangVe: 'a' }), watchScopeKey({ hangMuc: 'b' })]).toEqual(['P', 'D:a', 'H:b']);
    expect([canViewOnline('application/pdf'), canViewOnline('image/png'), canViewOnline('application/octet-stream'), canViewOnline('application/acad')]).toEqual([true, true, false, false]);
    expect([isDwgLike('mat-bang.DWG'), isDwgLike('a.dxf'), isDwgLike('a.pdf')]).toEqual([true, true, false]);
  });
});

describe.skipIf(!hasDatabase)('M28-5: bản vẽ số (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let engineer: TestUser; // kỹ thuật hiện trường (nhận mặc định theo vai trò)
  let chief: TestUser; // chỉ huy trưởng (nhận mặc định)
  let director: TestUser; // giám đốc dự án: ghi nhận duyệt bản điều chỉnh, xem danh sách chưa xác nhận
  let keeper: TestUser; // thủ kho: tải bản cũ nên thành người theo dõi; không có BAN_VE_DUYET
  let follower: TestUser; // theo dõi hạng mục
  let outsider: TestUser;
  let admin: TestUser;
  let bridgeId: string;
  let drawingId: string;
  let revA: string;
  let revB: string;
  let fileA: string;
  let fileB: string;

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  const contents = new Map<string, Buffer>();
  const upload = async (user: TestUser, revisionId: string, name: string) => {
    const content = Buffer.from(`%PDF-giả lập ${name} ${Math.random()}`);
    const res = await api(t.app, user).upload('/tep', content, name, { doiTuong: 'DrawingRevision', doiTuongId: revisionId });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    contents.set(name, content);
    return res.body.id as string;
  };
  const bytes = async (user: TestUser, url: string, status = 200) => {
    const res = await api(t.app, user).get(url).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status, url).toBe(status);
    return res;
  };
  const approval = (extra: object = {}) => ({ nguoiDuyet: 'Chủ đầu tư giả lập', vanBanDuyet: 'QĐ-01/2026 (giả lập)', ngayDuyet: '2026-08-15', ...extra });
  type Detail = { phienBan: { id: string; kyHieu: string; trangThaiSuDung: string; thayBoi: { kyHieu: string } | null }[] };

  beforeAll(async () => {
    t = await createTestApp();
    await t.prisma.appSetting.deleteMany({ where: { key: 'banVe' } });
    projectId = await createProject(t.prisma, 'Dự án bản vẽ số giả lập');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (bản vẽ số)');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    follower = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    bridgeId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'CAU', name: 'Cầu chính (giả lập)', kind: 'CAU' } })).id;
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'banVe' } });
    await t?.close();
  });

  it('không có cột lưu trạng thái sử dụng: bảng Drawing và DrawingRevision chỉ có trạng thái duyệt của M6-2', async () => {
    const cols = await t.prisma.$queryRaw<{ table_name: string; column_name: string }[]>`SELECT table_name, column_name FROM information_schema.columns WHERE table_name IN ('Drawing', 'DrawingRevision')`;
    expect(cols.filter((c) => /use|dang_thi_cong|replaced/i.test(c.column_name))).toEqual([]);
    expect(cols.filter((c) => c.table_name === 'Drawing' && c.column_name === 'status')).toEqual([]);
  });

  it('bản thiết kế A duyệt lần đầu: không có bản nào bị thay nên chưa có thông báo; người tải bản A thành người theo dõi bản vẽ (DA_TAI_BAN_CU)', async () => {
    const created = await post(engineer, `/du-an/${projectId}/ban-ve`, { soHieu: 'KC-T3-01', ten: 'Kết cấu trụ T3 (giả lập)', boMon: 'Kết cấu', hangMucId: bridgeId });
    drawingId = created.id;
    let d = await post(engineer, `/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'A', loai: 'THIET_KE' });
    revA = d.phienBan[0].id;
    fileA = await upload(engineer, revA, 'KC-T3-01-A.pdf');
    d = await post(chief, `/ban-ve/phien-ban/${revA}/duyet`, approval());
    expect(d.phienBan[0]).toMatchObject({ trangThaiSuDung: 'DANG_THI_CONG', nhanTrangThaiSuDung: 'Đang thi công', thayBoi: null });
    expect(await t.prisma.drawingRevisionAck.count({ where: { revisionId: revA } })).toBe(0);
    expect(await t.prisma.reminderNotification.count({ where: { kind: 'BAN_VE', projectId } })).toBe(0);
    // Thủ kho mở bản A trực tuyến → thành người theo dõi bản vẽ; bản chưa bị thay thì không có cờ.
    const res = await bytes(keeper, `/ban-ve/phien-ban/${revA}/tep/${fileA}/xem`);
    expect(res.headers['x-ban-ve-da-bi-thay-the']).toBe('0');
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.headers['content-disposition']).toContain('inline');
    expect(res.body as Buffer).toEqual(contents.get('KC-T3-01-A.pdf'));
    expect(await t.prisma.drawingWatcher.findMany({ where: { projectId, userId: keeper.id } })).toMatchObject([{ scopeKey: `D:${drawingId}`, source: 'DA_TAI_BAN_CU' }]);
    await bytes(keeper, `/ban-ve/phien-ban/${revA}/tep/${fileA}/xem`); // mở lần nữa không tạo trùng
    expect(await t.prisma.drawingWatcher.count({ where: { projectId, userId: keeper.id } })).toBe(1);
    await bytes(outsider, `/ban-ve/phien-ban/${revA}/tep/${fileA}/xem`, 404);
  });

  it('theo dõi: tự theo dõi hạng mục, gọi lại không trùng, hạng mục hoặc bản vẽ lạ bị từ chối, bỏ theo dõi; xem danh sách cần quyền; người ngoài dự án không thấy', async () => {
    await post(follower, `/du-an/${projectId}/ban-ve/theo-doi`, { phamVi: 'HANG_MUC' }, 400);
    await post(follower, `/du-an/${projectId}/ban-ve/theo-doi`, { phamVi: 'HANG_MUC', hangMucId: otherProjectId }, 404);
    await post(follower, `/du-an/${projectId}/ban-ve/theo-doi`, { phamVi: 'BAN_VE', banVeId: bridgeId }, 404);
    await post(follower, `/du-an/${projectId}/ban-ve/theo-doi`, { phamVi: 'HANG_MUC', hangMucId: bridgeId });
    await post(follower, `/du-an/${projectId}/ban-ve/theo-doi`, { phamVi: 'HANG_MUC', hangMucId: bridgeId });
    expect(await t.prisma.drawingWatcher.count({ where: { userId: follower.id } })).toBe(1);
    // Người đã tải bản cũ bấm theo dõi bản vẽ → đổi thành tự theo dõi.
    await post(keeper, `/du-an/${projectId}/ban-ve/theo-doi`, { phamVi: 'BAN_VE', banVeId: drawingId });
    expect(await t.prisma.drawingWatcher.findFirst({ where: { userId: keeper.id } })).toMatchObject({ source: 'TU_THEO_DOI' });
    await post(outsider, `/du-an/${projectId}/ban-ve/theo-doi`, { phamVi: 'DU_AN' }, 404);
    await get(keeper, `/du-an/${projectId}/ban-ve/theo-doi`, 403);
    const list = await get(director, `/du-an/${projectId}/ban-ve/theo-doi`);
    expect(list.nguoiTheoDoi.map((w: { nguoiDungId: string; nguon: string }) => [w.nguoiDungId, w.nguon]).sort()).toEqual([[follower.id, 'TU_THEO_DOI'], [keeper.id, 'TU_THEO_DOI']].sort());
    expect(list.macDinhTheoVaiTro.map((w: { nguoiDungId: string }) => w.nguoiDungId).sort()).toEqual([chief.id, director.id, engineer.id].sort());
    // Người theo dõi tạm bỏ rồi theo dõi lại.
    expect(await post(follower, `/du-an/${projectId}/ban-ve/bo-theo-doi`, { phamVi: 'HANG_MUC', hangMucId: bridgeId })).toEqual({ theoDoi: false, phamVi: 'HANG_MUC' });
    expect(await t.prisma.drawingWatcher.count({ where: { userId: follower.id } })).toBe(0);
    await post(follower, `/du-an/${projectId}/ban-ve/theo-doi`, { phamVi: 'HANG_MUC', hangMucId: bridgeId });
  });

  it('duyệt bản điều chỉnh B làm bản A bị thay thế: người theo dõi bản vẽ, hạng mục và người nhận mặc định nhận thông báo và có dòng chờ xác nhận; người duyệt và người ngoài thì không', async () => {
    let d = await post(engineer, `/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'B', loai: 'DIEU_CHINH', noiDungThayDoi: 'Tăng chiều dày bệ trụ (giả lập)' });
    revB = d.phienBan[1].id;
    fileB = await upload(engineer, revB, 'KC-T3-01-B.pdf');
    d = await post(director, `/ban-ve/phien-ban/${revB}/duyet`, approval({ vanBanDuyet: 'CV-22/2026 (giả lập)', ngayDuyet: '2026-09-10' }));
    const detail = (await get(keeper, `/ban-ve/${drawingId}`)) as Detail;
    expect(detail.phienBan.map((r) => [r.kyHieu, r.trangThaiSuDung])).toEqual([['A', 'BI_THAY_THE'], ['B', 'DANG_THI_CONG']]);
    expect(detail.phienBan[0].thayBoi).toMatchObject({ kyHieu: 'B' });
    const acks = await t.prisma.drawingRevisionAck.findMany({ where: { revisionId: revB } });
    expect(acks.map((a) => a.userId).sort()).toEqual([chief.id, engineer.id, follower.id, keeper.id].sort()); // không có người duyệt (director), không có người ngoài
    expect(acks.every((a) => a.ackedAt === null && a.projectId === projectId && a.drawingId === drawingId)).toBe(true);
    const notices = await t.prisma.reminderNotification.findMany({ where: { kind: 'BAN_VE', entityId: revB } });
    expect(notices.map((n) => n.userId).sort()).toEqual([chief.id, engineer.id, follower.id, keeper.id].sort());
    expect(notices[0].message).toContain('KC-T3-01');
    expect(notices[0].message).toContain('phiên bản B');
    expect(notices[0].channels).toEqual(['UNG_DUNG']);
    // Lịch sử có dòng duyệt; thông báo đi qua lớp nhắc hạn M7-2 nên chỉ có một dòng mỗi người.
    expect(await t.prisma.reminderNotification.count({ where: { userId: outsider.id } })).toBe(0);
  });

  it('danh mục theo hạng mục → bộ môn → số hiệu: bản đang thi công, ngày duyệt, văn bản duyệt, số bản bị thay thế; bản vẽ chưa gắn hạng mục xếp cuối', async () => {
    await post(engineer, `/du-an/${projectId}/ban-ve`, { soHieu: 'KT-00', ten: 'Bản vẽ chưa gắn hạng mục (giả lập)' });
    const cat = await get(keeper, `/du-an/${projectId}/ban-ve/danh-muc`);
    expect(cat.soBanVe).toBe(2);
    expect(cat.hangMuc.map((h: { ten: string }) => h.ten)).toEqual(['Cầu chính (giả lập)', 'Chưa gắn hạng mục']);
    expect(cat.hangMuc[0]).toMatchObject({ ma: 'CAU', boMon: [{ ten: 'Kết cấu', banVe: [{ soHieu: 'KC-T3-01', trangThaiSuDung: 'DANG_THI_CONG', soBanBiThayThe: 1, banDangThiCong: { kyHieu: 'B', loai: 'DIEU_CHINH', vanBanDuyet: 'CV-22/2026 (giả lập)' } }] }] });
    expect(cat.hangMuc[1].boMon[0]).toMatchObject({ ten: 'Chưa ghi bộ môn', banVe: [{ soHieu: 'KT-00', trangThaiSuDung: 'NHAP', nhanTrangThai: 'Nháp', banDangThiCong: null }] });
    await get(outsider, `/du-an/${projectId}/ban-ve/danh-muc`, 404);
  });

  it('mở hoặc tải bản đã bị thay thế: có cờ và câu cảnh báo; tải tệp gốc phải xác nhận thêm; tệp gốc không đổi', async () => {
    const files = await get(keeper, `/ban-ve/phien-ban/${revA}/tep`);
    expect(files).toMatchObject({ daBiThayThe: true, trangThaiSuDung: 'BI_THAY_THE', thayBoi: { kyHieu: 'B' }, canhBao: [] });
    expect(files.canhBaoThayThe).toBe('Bản vẽ KC-T3-01 phiên bản A đã bị thay thế bởi phiên bản B ngày 10/09/2026.');
    expect(files.tep[0]).toMatchObject({ id: fileA, tenTep: 'KC-T3-01-A.pdf', xemTrucTuyen: true });
    expect(await get(keeper, `/ban-ve/phien-ban/${revB}/tep`)).toMatchObject({ daBiThayThe: false, trangThaiSuDung: 'DANG_THI_CONG', thayBoi: null });
    const view = await bytes(keeper, `/ban-ve/phien-ban/${revA}/tep/${fileA}/xem`);
    expect(view.headers['x-ban-ve-da-bi-thay-the']).toBe('1');
    expect(view.body as Buffer).toEqual(contents.get('KC-T3-01-A.pdf'));
    const refused = await get(keeper, `/ban-ve/phien-ban/${revA}/tep/${fileA}/tai`, 409);
    expect(refused.message).toContain('đã bị thay thế bởi phiên bản B');
    const ok = await bytes(keeper, `/ban-ve/phien-ban/${revA}/tep/${fileA}/tai?xacNhan=1`);
    expect(ok.headers['content-disposition']).toContain('attachment');
    expect(ok.body as Buffer).toEqual(contents.get('KC-T3-01-A.pdf'));
    // Bản đang thi công tải thẳng, không cần xác nhận.
    expect((await bytes(chief, `/ban-ve/phien-ban/${revB}/tep/${fileB}/tai`)).body as Buffer).toEqual(contents.get('KC-T3-01-B.pdf'));
    await get(keeper, `/ban-ve/phien-ban/${revA}/tep/${fileB}/xem`, 404); // tệp của phiên bản khác
    await get(outsider, `/ban-ve/phien-ban/${revA}/tep`, 404);
  });

  it('tệp DWG chỉ tải về; phiên bản chỉ có DWG thì cảnh báo nên tải kèm PDF (không chặn); mã băm lệch thì không trả byte', async () => {
    const d = await post(engineer, `/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'C', loai: 'DIEU_CHINH' });
    const revC = d.phienBan[2].id;
    const dwg = await upload(engineer, revC, 'KC-T3-01-C.dwg');
    const list = await get(keeper, `/ban-ve/phien-ban/${revC}/tep`);
    expect(list.tep[0]).toMatchObject({ tenTep: 'KC-T3-01-C.dwg', xemTrucTuyen: false });
    expect(list.canhBao).toHaveLength(1);
    expect(list.canhBao[0]).toContain('tải kèm tệp PDF');
    expect((await get(keeper, `/ban-ve/phien-ban/${revC}/tep/${dwg}/xem`, 400)).message).toContain('chỉ tải về');
    expect((await bytes(keeper, `/ban-ve/phien-ban/${revC}/tep/${dwg}/tai`)).body as Buffer).toEqual(contents.get('KC-T3-01-C.dwg'));
    // Sửa tệp lưu trong kho: mã băm không khớp.
    const row = await t.prisma.attachment.findUniqueOrThrow({ where: { id: dwg } });
    await writeFile(join(uploadDir(), row.storageKey), Buffer.from('bi sua'));
    expect((await get(keeper, `/ban-ve/phien-ban/${revC}/tep/${dwg}/tai`, 400)).message).toContain('mã băm không khớp');
  });

  it('xác nhận đã xem: người nhận thấy việc chờ, bấm một lần là xong (gọi lại không đổi thời điểm), thông báo được đánh dấu đã đọc; chỉ xác nhận được bản đã duyệt', async () => {
    const mine = await get(chief, '/ban-ve/can-xac-nhan');
    expect(mine).toMatchObject([{ phienBanId: revB, banVeId: drawingId, soHieu: 'KC-T3-01', kyHieu: 'B', duAnId: projectId }]);
    expect(await get(outsider, '/ban-ve/can-xac-nhan')).toEqual([]);
    await post(chief, `/ban-ve/phien-ban/${revB}/da-xem`);
    const first = await t.prisma.drawingRevisionAck.findFirstOrThrow({ where: { revisionId: revB, userId: chief.id } });
    expect(first.ackedAt).not.toBeNull();
    await post(chief, `/ban-ve/phien-ban/${revB}/da-xem`);
    expect((await t.prisma.drawingRevisionAck.findFirstOrThrow({ where: { revisionId: revB, userId: chief.id } })).ackedAt).toEqual(first.ackedAt);
    expect(await get(chief, '/ban-ve/can-xac-nhan')).toEqual([]);
    expect((await t.prisma.reminderNotification.findFirstOrThrow({ where: { userId: chief.id, entityId: revB, kind: 'BAN_VE' } })).readAt).not.toBeNull();
    const draftId = ((await get(engineer, `/ban-ve/${drawingId}`)) as Detail).phienBan.find((r) => r.kyHieu === 'C')!.id;
    await post(chief, `/ban-ve/phien-ban/${draftId}/da-xem`, undefined, 409);
    await post(outsider, `/ban-ve/phien-ban/${revB}/da-xem`, undefined, 404);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'Drawing', entityId: drawingId, action: 'DA_XEM_PHIEN_BAN', userId: chief.id } })).toBe(1);
  });

  it('danh sách chưa xác nhận chỉ người có quyền ghi nhận duyệt xem; quá số ngày cấu hình thì giám đốc dự án nhận nhắc hạn loại BAN_VE (không có tên người)', async () => {
    await get(keeper, `/du-an/${projectId}/ban-ve/chua-xac-nhan`, 403);
    const list = await get(director, `/du-an/${projectId}/ban-ve/chua-xac-nhan`);
    expect(list.soNgayNhac).toBe(2);
    expect(list.phienBan).toHaveLength(1);
    expect(list.phienBan[0]).toMatchObject({ phienBanId: revB, soHieu: 'KC-T3-01', kyHieu: 'B', quaHan: false });
    expect(list.phienBan[0].chuaXacNhan.map((x: { nguoiDungId: string }) => x.nguoiDungId).sort()).toEqual([engineer.id, follower.id, keeper.id].sort());
    const todayIso = new Date().toISOString().slice(0, 10);
    const plus = (n: number) => new Date(Date.parse(`${todayIso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    // Chưa đến hạn: chưa nhắc.
    expect((await get(director, `/nhac-han?loai=BAN_VE&ngay=${todayIso}`)).muc).toEqual([]);
    expect((await get(director, `/nhac-han?loai=BAN_VE&ngay=${plus(1)}`)).muc).toEqual([]);
    // Quá 2 ngày: giám đốc dự án nhận một dòng cho phiên bản; người khác (kể cả chỉ huy trưởng, người ngoài) không nhận.
    const board = await get(director, `/nhac-han?loai=BAN_VE&ngay=${plus(3)}`);
    expect(board.muc).toHaveLength(1);
    expect(board.muc[0]).toMatchObject({ loai: 'BAN_VE', id: revB, duAnId: projectId, muc: { kind: 'QUA_HAN' } });
    expect(board.muc[0].moTa).toBe(`3 người chưa xác nhận đã xem bản vẽ KC-T3-01 phiên bản B (thông báo từ ${todayIso.split('-').reverse().join('/')})`);
    expect(board.cacLoai).toContain('BAN_VE');
    expect((await get(chief, `/nhac-han?loai=BAN_VE&ngay=${plus(3)}`)).muc).toEqual([]);
    expect((await get(outsider, `/nhac-han?loai=BAN_VE&ngay=${plus(3)}`)).muc).toEqual([]);
    // Người đã xác nhận hết thì hết nhắc.
    for (const u of [engineer, follower, keeper]) await post(u, `/ban-ve/phien-ban/${revB}/da-xem`);
    expect((await get(director, `/nhac-han?loai=BAN_VE&ngay=${plus(3)}`)).muc).toEqual([]);
    expect((await get(director, `/du-an/${projectId}/ban-ve/chua-xac-nhan`)).phienBan).toEqual([]);
  });

  it('cấu hình banVe: ai cũng đọc được mặc định, chỉ quản trị sửa, có lưu vết; đổi số ngày và vai trò nhận mặc định có hiệu lực ngay', async () => {
    expect(await get(engineer, '/cau-hinh/ban-ve')).toMatchObject({ nguoiNhanMacDinh: ['CHI_HUY_TRUONG', 'KY_THUAT_HIEN_TRUONG', 'GIAM_DOC_DU_AN'], soNgayNhacChuaXacNhan: 2 });
    await put(chief, '/cau-hinh/ban-ve', { nguoiNhanMacDinh: ['CHI_HUY_TRUONG'], soNgayNhacChuaXacNhan: 3 }, 403);
    await put(admin, '/cau-hinh/ban-ve', { nguoiNhanMacDinh: ['CHI_HUY_TRUONG'], soNgayNhacChuaXacNhan: 0 }, 400);
    await put(admin, '/cau-hinh/ban-ve', { nguoiNhanMacDinh: ['QUAN_TRI'], soNgayNhacChuaXacNhan: 3 }, 400);
    expect(await put(admin, '/cau-hinh/ban-ve', { nguoiNhanMacDinh: ['CHI_HUY_TRUONG'], soNgayNhacChuaXacNhan: 3 })).toMatchObject({ nguoiNhanMacDinh: ['CHI_HUY_TRUONG'], soNgayNhacChuaXacNhan: 3 });
    expect(await t.prisma.auditLog.count({ where: { entityType: 'AppSetting', entityId: 'banVe', userId: admin.id } })).toBe(1);
    // Chỉ còn chỉ huy trưởng là người nhận mặc định: duyệt bản D mới → kỹ thuật hiện trường không nhận (không theo dõi), chỉ huy trưởng nhận.
    const d2 = await post(engineer, `/du-an/${projectId}/ban-ve`, { soHieu: 'KC-T3-02', ten: 'Bản vẽ thứ hai (giả lập)', hangMucId: bridgeId });
    let d = await post(engineer, `/ban-ve/${d2.id}/phien-ban`, { kyHieu: 'A', loai: 'THIET_KE' });
    await upload(engineer, d.phienBan[0].id, 'KC-T3-02-A.pdf');
    await post(director, `/ban-ve/phien-ban/${d.phienBan[0].id}/duyet`, approval());
    d = await post(engineer, `/ban-ve/${d2.id}/phien-ban`, { kyHieu: 'B', loai: 'DIEU_CHINH' });
    const b2 = d.phienBan[1].id;
    await upload(engineer, b2, 'KC-T3-02-B.pdf');
    await post(director, `/ban-ve/phien-ban/${b2}/duyet`, approval());
    // follower theo dõi cả hạng mục nên vẫn nhận.
    const acks = await t.prisma.drawingRevisionAck.findMany({ where: { revisionId: b2 } });
    expect(acks.map((a) => a.userId).sort()).toEqual([chief.id, follower.id].sort());
    await put(admin, '/cau-hinh/ban-ve', { nguoiNhanMacDinh: ['CHI_HUY_TRUONG', 'KY_THUAT_HIEN_TRUONG', 'GIAM_DOC_DU_AN'], soNgayNhacChuaXacNhan: 2 });
  });

  it('PL-07 giữ nguyên: người lập bản điều chỉnh vẫn không tự ghi nhận duyệt; hủy bản đã duyệt không sinh thông báo thay thế', async () => {
    const d = await post(engineer, `/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'D', loai: 'DIEU_CHINH' });
    const revD = d.phienBan.find((r: { kyHieu: string }) => r.kyHieu === 'D').id;
    await upload(engineer, revD, 'KC-T3-01-D.pdf');
    await post(engineer, `/ban-ve/phien-ban/${revD}/duyet`, approval(), 403);
    const before = await t.prisma.drawingRevisionAck.count({ where: { drawingId } });
    await post(chief, `/ban-ve/phien-ban/${revD}/duyet`, approval()); // chỉ huy trưởng ghi nhận → B bị thay thế bởi D, có thông báo mới
    expect(await t.prisma.drawingRevisionAck.count({ where: { drawingId } })).toBeGreaterThan(before);
    const again = await post(director, `/ban-ve/phien-ban/${revD}/huy`, { lyDo: 'Ghi nhầm (giả lập)' });
    expect((again as Detail).phienBan.find((r) => r.kyHieu === 'B')!.trangThaiSuDung).toBe('DANG_THI_CONG'); // lùi về bản trước, suy ra lại
    expect(await t.prisma.drawingRevisionAck.count({ where: { drawingId } })).toBe(before + (await t.prisma.drawingRevisionAck.count({ where: { revisionId: revD } })));
  });
});
