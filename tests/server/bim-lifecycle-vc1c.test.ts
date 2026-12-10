// VC-1c (docs/74; PL-85 CHUA-DOI-CHIEU; PL-07): vòng đời thông tin bốn trạng thái cho mô hình IFC (TN-8, docs/71) —
// phiên bản theo chuỗi, ghi nhận duyệt theo văn bản như bản vẽ M6-2, dùng lại cdeState và cấu hình vongDoiThongTin của VC-1.
// Chỉ bản Phát hành hiện hành của chuỗi "được dùng thi công". Dữ liệu đều giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { modelLifecycle, modelSelfApprovalBlocked, modelUseStatus, modelVersionKind, olderThanCurrent } from '../../app/server/src/bim/model-lifecycle.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

const IFC = `ISO-10303-21;
HEADER;
ENDSEC;
DATA;
#10=IFCWALL('0a1b2c3d4e5f6g7h8i9j0k',#5,'Tuong T1',$,$,#20,#21,$);
ENDSEC;
END-ISO-10303-21;
`;

describe('VC-1c: hàm thuần vòng đời mô hình', () => {
  const v = (id: string, seq: number, status: 'NHAP' | 'DA_DUYET' | 'HUY', sharedAt: Date | null = null) => ({ id, seq, status, sharedAt });

  it('bản 1 là bản thiết kế gốc, bản sau là điều chỉnh; người tải bản điều chỉnh không tự ghi nhận duyệt (PL-07)', () => {
    expect(modelVersionKind(1)).toBe('THIET_KE');
    expect(modelVersionKind(2)).toBe('DIEU_CHINH');
    expect(modelSelfApprovalBlocked(1, 'u1', 'u1')).toBe(false);
    expect(modelSelfApprovalBlocked(2, 'u1', 'u1')).toBe(true);
    expect(modelSelfApprovalBlocked(2, 'u1', 'u2')).toBe(false);
  });

  it('bản đã duyệt mới nhất là Phát hành, được dùng thi công; bản duyệt cũ và bản hủy là Lưu trữ; nháp là Đang soạn hoặc Chia sẻ', () => {
    const versions = [v('a', 1, 'DA_DUYET'), v('b', 2, 'DA_DUYET'), v('c', 3, 'NHAP', new Date()), v('d', 4, 'HUY'), v('e', 5, 'NHAP')];
    const use = modelUseStatus(versions);
    const state = (id: string) => modelLifecycle(use.get(id)!, versions.find((x) => x.id === id)!.sharedAt);
    expect(state('a')).toEqual({ trangThaiVongDoi: 'LUU_TRU', nhanTrangThaiVongDoi: 'Lưu trữ', duocDungThiCong: false, laBanHienHanh: false });
    expect(state('b')).toEqual({ trangThaiVongDoi: 'PHAT_HANH', nhanTrangThaiVongDoi: 'Phát hành', duocDungThiCong: true, laBanHienHanh: true });
    expect(state('c').trangThaiVongDoi).toBe('CHIA_SE');
    expect(state('d').trangThaiVongDoi).toBe('LUU_TRU');
    expect(state('e').trangThaiVongDoi).toBe('DANG_SOAN');
    expect(olderThanCurrent(versions, 1)).toBe(true);
    expect(olderThanCurrent(versions, 3)).toBe(false);
  });
});

describe.skipIf(!hasDatabase)('VC-1c: vòng đời thông tin mô hình IFC (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let engineer: TestUser; // kỹ thuật hiện trường: tải, chia sẻ; không có BAN_VE_DUYET
  let director: TestUser; // chỉ huy trưởng: tải, ghi nhận duyệt (Phát hành), trả lại
  let outsider: TestUser;

  const call = async (user: TestUser, url: string, body: object | undefined, status: number, method: 'get' | 'post' = 'post') => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user).post(url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const post = (user: TestUser, url: string, body?: object, status = 201) => call(user, url, body ?? {}, status);
  const get = (user: TestUser, url: string, status = 200) => call(user, url, undefined, status, 'get');
  const upload = async (user: TestUser, fields: Record<string, string>, status = 201) => {
    const res = await api(t.app, user).upload(`/du-an/${projectId}/mo-hinh`, Buffer.from(IFC), 'mo-hinh.ifc', fields);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const approval = { nguoiDuyet: 'Chủ đầu tư giả lập', vanBanDuyet: 'QĐ-VC1c/2026 (giả lập)', ngayDuyet: '2026-09-01' };

  beforeAll(async () => {
    t = await createTestApp();
    await t.prisma.appSetting.deleteMany({ where: { key: 'vongDoiThongTin' } });
    projectId = await createProject(t.prisma, 'Dự án vòng đời mô hình giả lập');
    const other = await createProject(t.prisma, 'Dự án khác giả lập (VC-1c)');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: other }]);
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'vongDoiThongTin' } });
    await t?.close();
  });

  it('tải bản 1: Đang soạn, chưa được dùng thi công; chia sẻ chỉ người tải; trả lại phải có lý do; ghi nhận duyệt thì Phát hành', async () => {
    const created = await upload(engineer, { ten: 'Kết cấu trụ giả lập', kyHieu: 'R0' });
    expect(created).toMatchObject({ thuTu: 1, trangThaiVongDoi: 'DANG_SOAN', chuoiId: created.id });
    const detail = await get(engineer, `/mo-hinh/${created.id}`);
    expect(detail).toMatchObject({ trangThaiVongDoi: 'DANG_SOAN', nhanTrangThaiVongDoi: 'Đang soạn', duocDungThiCong: false, kyHieu: 'R0', phanTu: [expect.objectContaining({ expressId: 10 })] });

    await post(director, `/mo-hinh/${created.id}/chia-se`, {}, 403); // không phải người tải
    const shared = await post(engineer, `/mo-hinh/${created.id}/chia-se`, { ghiChu: 'Gửi tư vấn xem' });
    expect(shared).toMatchObject({ trangThaiVongDoi: 'CHIA_SE', ghiChuChiaSe: 'Gửi tư vấn xem' });
    expect(shared.nguoiChiaSe).toBeTruthy();
    await post(engineer, `/mo-hinh/${created.id}/chia-se`, {}, 409);

    await post(director, `/mo-hinh/${created.id}/tra-ve-dang-soan`, {}, 400);
    expect((await post(director, `/mo-hinh/${created.id}/tra-ve-dang-soan`, { lyDo: 'Thiếu cốt thép trụ' })).trangThaiVongDoi).toBe('DANG_SOAN');
    expect(await t.prisma.auditLog.count({ where: { entityType: 'BimModel', entityId: created.id, action: 'TRA_LAI_PHIEN_BAN' } })).toBe(1);

    await post(engineer, `/mo-hinh/${created.id}/ghi-nhan-duyet`, approval, 403); // kỹ thuật không có BAN_VE_DUYET
    await post(director, `/mo-hinh/${created.id}/ghi-nhan-duyet`, { nguoiDuyet: 'Chủ đầu tư giả lập' }, 400); // thiếu số văn bản
    const approved = await post(director, `/mo-hinh/${created.id}/ghi-nhan-duyet`, approval);
    expect(approved).toMatchObject({ trangThai: 'DA_DUYET', trangThaiVongDoi: 'PHAT_HANH', duocDungThiCong: true, laBanHienHanh: true, vanBanDuyet: approval.vanBanDuyet });
    await post(director, `/mo-hinh/${created.id}/ghi-nhan-duyet`, approval, 409);
    await get(outsider, `/mo-hinh/${created.id}`, 404);
    await post(outsider, `/mo-hinh/${created.id}/chia-se`, {}, 404);
  });

  it('bản 2 thay bản 1: người tải không tự duyệt; duyệt xong bản 1 thành Lưu trữ; danh sách tính theo chuỗi; bản cũ không duyệt lại được', async () => {
    const first = await upload(director, { ten: 'Hạ tầng giả lập' });
    await post(director, `/mo-hinh/${first.id}/ghi-nhan-duyet`, approval); // bản 1: người tải tự ghi nhận được (như bản thiết kế gốc)
    const second = await upload(director, { thayChoId: first.id, kyHieu: 'R1', noiDungThayDoi: 'Dời cống' });
    expect(second).toMatchObject({ chuoiId: first.id, thuTu: 2 });
    const third = await upload(engineer, { thayChoId: second.id, kyHieu: 'R2' });
    expect(third).toMatchObject({ chuoiId: first.id, thuTu: 3 });

    await post(director, `/mo-hinh/${second.id}/ghi-nhan-duyet`, approval, 403); // PL-07: người tải bản điều chỉnh không tự duyệt
    const director2 = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    await post(director2, `/mo-hinh/${third.id}/ghi-nhan-duyet`, approval);
    await post(director2, `/mo-hinh/${second.id}/ghi-nhan-duyet`, approval, 409); // cũ hơn bản hiện hành

    const view = await get(engineer, `/mo-hinh/${first.id}`);
    expect(view).toMatchObject({ trangThaiVongDoi: 'LUU_TRU', duocDungThiCong: false });
    expect(view.cacPhienBan.map((x: { thuTu: number; trangThaiVongDoi: string }) => [x.thuTu, x.trangThaiVongDoi])).toEqual([[1, 'LUU_TRU'], [2, 'DANG_SOAN'], [3, 'PHAT_HANH']]);

    const list = await get(engineer, `/du-an/${projectId}/mo-hinh`);
    const inSeries = list.filter((x: { chuoiId: string }) => x.chuoiId === first.id);
    expect(inSeries).toHaveLength(3);
    expect(inSeries.filter((x: { duocDungThiCong: boolean }) => x.duocDungThiCong).map((x: { id: string }) => x.id)).toEqual([third.id]);
    expect(inSeries.every((x: { soPhienBanTrongChuoi: number }) => x.soPhienBanTrongChuoi === 3)).toBe(true);

    // Hủy: bản nháp chỉ người tải hủy; bản đã duyệt chỉ người có BAN_VE_DUYET hủy; hủy bản hiện hành thì bản duyệt trước thành hiện hành lại.
    await post(engineer, `/mo-hinh/${second.id}/huy`, { lyDo: 'Không dùng' }, 403);
    expect((await post(director, `/mo-hinh/${second.id}/huy`, { lyDo: 'Không dùng' })).trangThaiVongDoi).toBe('LUU_TRU');
    await post(engineer, `/mo-hinh/${third.id}/huy`, { lyDo: 'Ghi nhầm' }, 403);
    await post(director, `/mo-hinh/${third.id}/huy`, { lyDo: 'Ghi nhầm' });
    expect(await get(engineer, `/mo-hinh/${first.id}`)).toMatchObject({ trangThaiVongDoi: 'PHAT_HANH', duocDungThiCong: true });
  });

  it('thayChoId của dự án khác bị từ chối; cấu hình bắt buộc chia sẻ trước phát hành áp cho mô hình', async () => {
    const otherProject = await createProject(t.prisma, 'Dự án khác (VC-1c thay)');
    const otherEngineer = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProject }]);
    const foreign = (await api(t.app, otherEngineer).upload(`/du-an/${otherProject}/mo-hinh`, Buffer.from(IFC), 'x.ifc', { ten: 'Khác' }).expect(201)).body;
    await upload(engineer, { thayChoId: foreign.id }, 400);

    await t.prisma.appSetting.upsert({ where: { key: 'vongDoiThongTin' }, create: { key: 'vongDoiThongTin', value: { batBuocChiaSeTruocPhatHanh: true } }, update: { value: { batBuocChiaSeTruocPhatHanh: true } } });
    const model = await upload(engineer, { ten: 'Cấu hình giả lập' });
    await post(director, `/mo-hinh/${model.id}/ghi-nhan-duyet`, approval, 409);
    await post(engineer, `/mo-hinh/${model.id}/chia-se`);
    expect((await post(director, `/mo-hinh/${model.id}/ghi-nhan-duyet`, approval)).trangThaiVongDoi).toBe('PHAT_HANH');
    await t.prisma.appSetting.deleteMany({ where: { key: 'vongDoiThongTin' } });
  });
});
