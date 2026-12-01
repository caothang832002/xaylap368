// M19-9 (docs/52 mục 6.3, 6.4; kiểm thử M19 số 8): máy chủ cho màn hình chấm công văn phòng và đơn nghỉ — bảng công xem trước có ô từng
// ngày (ô từ đơn nghỉ chỉ đọc, loại ngày theo lịch và ngày lễ), danh sách đơn nghỉ kèm họ tên và số phép còn lại khi chờ duyệt.
// Dữ liệu đều là giả lập (tháng 5/2036 để không đụng bài khác).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe.skipIf(!hasDatabase)('M19-9: bảng công có ô từng ngày, đơn nghỉ có số phép còn lại (PostgreSQL)', () => {
  let t: TestApp;
  let hr: TestUser;
  let selfUser: TestUser;
  let managerUser: TestUser;
  let unitId = '';
  let empA = '';
  let pendingId = '';

  beforeAll(async () => {
    t = await createTestApp();
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    selfUser = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: null }]);
    managerUser = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: null }]);
    unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV9'), name: 'Phòng giả lập M19-9', type: 'PHONG', validFrom: new Date('2030-01-01') } })).id;
    const manager = (await t.prisma.employee.create({ data: { code: uniq('NV9'), fullName: 'Quản lý giả lập M19-9', orgUnitId: unitId, userId: managerUser.id, joinDate: new Date('2036-01-01') } })).id;
    empA = (await t.prisma.employee.create({ data: { code: uniq('NV9'), fullName: 'Nhân viên A giả lập M19-9', orgUnitId: unitId, userId: selfUser.id, managerId: manager, joinDate: new Date('2036-01-01') } })).id;
    await api(t.app, hr).post('/ngay-le', { ngay: '2036-05-01', ten: 'Ngày lễ giả lập M19-9', huongLuong: true }).expect(201);
    await api(t.app, hr).put(`/nhan-vien/${empA}/phep-nam/2036`, { duocHuongPhanVan: 120_000, canCu: 'Số phép giả lập M19-9' }).expect(200);
    await api(t.app, hr).put('/cham-cong-vp', { nhanVienId: empA, ngay: '2036-05-05', kyHieu: 'DI_LAM' }).expect(200);
    // Đơn nghỉ phép 6/5 — nhân viên tự lập, gửi; quản lý trực tiếp duyệt → ô DON_NGHI.
    const approved = (await api(t.app, selfUser).post('/don-nghi', { nhanVienId: empA, kyHieu: 'PHEP_NAM', tuNgay: '2036-05-06', denNgay: '2036-05-06' }).expect(201)).body.id;
    await api(t.app, selfUser).post(`/don-nghi/${approved}/gui`).expect(201);
    await api(t.app, managerUser).post(`/don-nghi/${approved}/duyet`, {}).expect(201);
    // Đơn 7–8/5 chờ duyệt.
    pendingId = (await api(t.app, selfUser).post('/don-nghi', { nhanVienId: empA, kyHieu: 'PHEP_NAM', tuNgay: '2036-05-07', denNgay: '2036-05-08', lyDo: 'Việc gia đình giả lập' }).expect(201)).body.id;
    await api(t.app, selfUser).post(`/don-nghi/${pendingId}/gui`).expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M19-9 (docs/52 mục 6.3): bảng công xem trước có ô từng ngày — văn phòng sửa được, đơn nghỉ chỉ đọc, ngày lễ và chủ nhật có loại ngày', async () => {
    const res = await api(t.app, hr).get(`/bang-cong/kiem-tra?thang=2036-05&donViId=${unitId}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const row = res.body.dong.find((r: { nhanVienId: string }) => r.nhanVienId === empA);
    expect(row.ngay).toHaveLength(31);
    const cell = (iso: string) => row.ngay.find((c: { ngay: string }) => c.ngay === iso);
    expect(cell('2036-05-05')).toMatchObject({ kyHieu: 'DI_LAM', cong: '1', nguon: 'NHAP_TAY', loaiNgay: 'THUONG', chiDoc: false });
    expect(cell('2036-05-06')).toMatchObject({ kyHieu: 'PHEP_NAM', cong: '1', nguon: 'DON_NGHI', chiDoc: true });
    expect(cell('2036-05-01')).toMatchObject({ loaiNgay: 'LE' });
    expect(cell('2036-05-04')).toMatchObject({ loaiNgay: 'NGHI_TUAN', nguon: 'TRONG', chiDoc: false });
    expect(res.body.thieu.donNghiChoDuyet.map((x: { id: string }) => x.id)).toContain(pendingId);
  });

  it('M19-9 (docs/52 mục 6.4; kiểm thử M19 số 8): danh sách đơn nghỉ kèm họ tên; đơn chờ duyệt kèm số phép còn lại (12 − 1 đã nghỉ = 11)', async () => {
    const byManager = await api(t.app, managerUser).get('/don-nghi');
    expect(byManager.status).toBe(200);
    const pending = byManager.body.find((r: { id: string }) => r.id === pendingId);
    expect(pending).toMatchObject({ trangThai: 'CHO_DUYET', soNgay: '2', phepConLai: '11', nhanVien: { hoTen: 'Nhân viên A giả lập M19-9' } });
    const done = byManager.body.find((r: { id: string; nhanVienId: string }) => r.id !== pendingId && r.nhanVienId === empA);
    expect(done).toMatchObject({ trangThai: 'DA_DUYET', phepConLai: null });
    // Chính nhân viên cũng thấy đơn của mình (để biết số phép còn lại khi chờ duyệt).
    const mine = await api(t.app, selfUser).get('/don-nghi');
    expect(mine.body.map((r: { id: string }) => r.id)).toContain(pendingId);
  });
});
