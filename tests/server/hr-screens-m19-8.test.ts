// M19-8 (docs/52 mục 6.1, 4.10; kiểm thử M19 số 15, 17 — phần hồ sơ): máy chủ cho màn hình nhân sự — cột của danh sách nhân viên (đang ở
// dự án nào, hợp đồng đến ngày, chứng chỉ sắp hết / hết hạn), lọc theo dự án đang ở, không lộ lương; đào tạo của một nhân viên (thẻ Đào
// tạo) chỉ cho người xem hồ sơ toàn công ty, chính nhân viên, quản lý trực tiếp. Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const vnToday = () => new Date(`${iso(new Date(Date.now() + 7 * 3_600_000))}T00:00:00.000Z`);
const plus = (n: number) => new Date(vnToday().getTime() + n * DAY);

describe.skipIf(!hasDatabase)('M19-8: danh sách nhân viên và đào tạo của nhân viên cho màn hình (PostgreSQL)', () => {
  let t: TestApp;
  let hr: TestUser;
  let selfUser: TestUser;
  let managerUser: TestUser;
  let stranger: TestUser;
  let projectId = '';
  let empA = '';
  let empB = '';
  let empManager = '';

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập M19-8');
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    selfUser = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    managerUser = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    stranger = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const unit = (await t.prisma.orgUnit.create({ data: { code: uniq('DV8'), name: 'Phòng giả lập M19-8', type: 'PHONG', validFrom: new Date('2020-01-01') } })).id;
    const emp = async (name: string, extra: object = {}) => (await t.prisma.employee.create({ data: { code: uniq('NV8'), fullName: name, orgUnitId: unit, joinDate: new Date('2020-01-01'), ...extra } })).id;
    empManager = await emp('Quản lý giả lập M19-8', { userId: managerUser.id });
    empA = await emp('Nhân viên A giả lập M19-8', { userId: selfUser.id, managerId: empManager });
    empB = await emp('Nhân viên B giả lập M19-8', { status: 'THU_VIEC' });
    // A: hợp đồng hiệu lực hết sau 20 ngày, một chứng chỉ sắp hết, một đã hết, đang ở dự án.
    await t.prisma.laborContract.create({ data: { employeeId: empA, number: 'HDLD-GIA-LAP-8A', contractType: 'XAC_DINH_THOI_HAN', effectiveFrom: plus(-300), effectiveTo: plus(20), salaryAmount: 12_345_678n, status: 'HIEU_LUC' } });
    // Hợp đồng nháp không tính là có hợp đồng hiệu lực.
    await t.prisma.laborContract.create({ data: { employeeId: empB, number: 'HDLD-GIA-LAP-8B', contractType: 'XAC_DINH_THOI_HAN', effectiveFrom: plus(-10), effectiveTo: plus(300), salaryAmount: 9_000_000n } });
    await t.prisma.employeeCertificate.create({ data: { employeeId: empA, certType: 'AN_TOAN', number: 'CC-GIA-LAP-8-1', expiryDate: plus(10) } });
    await t.prisma.employeeCertificate.create({ data: { employeeId: empA, certType: 'AN_TOAN', number: 'CC-GIA-LAP-8-2', expiryDate: plus(-5) } });
    await t.prisma.employeeCertificate.create({ data: { employeeId: empA, certType: 'AN_TOAN', number: 'CC-GIA-LAP-8-3', expiryDate: null } });
    await t.prisma.resourceAssignment.create({ data: { projectId, kind: 'NHAN_VIEN', employeeId: empA, fromDate: plus(-30), toDate: null, status: 'DANG_O' } });
    // Điều động còn kế hoạch không tính là đang ở.
    await t.prisma.resourceAssignment.create({ data: { projectId, kind: 'NHAN_VIEN', employeeId: empB, fromDate: plus(5), toDate: null, status: 'KE_HOACH' } });
    // Một buổi đào tạo A đã học.
    const course = await t.prisma.trainingCourse.create({ data: { code: uniq('KH8').toUpperCase().replace(/[^A-Z0-9_]/g, '_'), name: 'Khóa giả lập M19-8', kind: 'NOI_BO' } });
    const session = await t.prisma.trainingSession.create({ data: { courseId: course.id, startAt: new Date(Date.now() - 3 * DAY), endAt: new Date(Date.now() - 3 * DAY + 3_600_000), location: 'Phòng họp giả lập' } });
    await t.prisma.trainingAttendance.create({ data: { sessionId: session.id, employeeId: empA, present: true, result: 'DAT', score: 90 } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M19-8 (docs/52 mục 6.1): danh sách có dự án đang ở, hợp đồng hiệu lực đến ngày, số chứng chỉ sắp hết / đã hết; không có lương', async () => {
    const res = await api(t.app, hr).get('/nhan-vien');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const a = res.body.find((r: { id: string }) => r.id === empA);
    const b = res.body.find((r: { id: string }) => r.id === empB);
    expect(a).toMatchObject({ coHopDongHieuLuc: true, hopDongDen: iso(plus(20)), chungChiSapHet: 1, chungChiHetHan: 1 });
    expect(a.dangODuAn.map((p: { id: string }) => p.id)).toEqual([projectId]);
    expect(b).toMatchObject({ coHopDongHieuLuc: false, hopDongDen: null, chungChiSapHet: 0, chungChiHetHan: 0, dangODuAn: [], trangThai: 'THU_VIEC' });
    // Danh sách không mang lương (PL-17, mục 4.10).
    expect(JSON.stringify(res.body)).not.toContain('12345678');
    expect(JSON.stringify(a)).not.toMatch(/luong|salary/i);

    const filtered = await api(t.app, hr).get(`/nhan-vien?duAnId=${projectId}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.map((r: { id: string }) => r.id)).toEqual([empA]);
  });

  it('M19-8 (docs/52 mục 4.10; kiểm thử M19 số 15): người không xem hồ sơ toàn công ty chỉ nhận dòng của chính mình', async () => {
    const mine = await api(t.app, selfUser).get('/nhan-vien');
    expect(mine.status).toBe(200);
    expect(mine.body.map((r: { id: string }) => r.id)).toEqual([empA]);
    expect(mine.body[0]).toMatchObject({ coHopDongHieuLuc: true, chungChiSapHet: 1 });
    const none = await api(t.app, stranger).get('/nhan-vien');
    expect(none.status).toBe(200);
    expect(none.body).toEqual([]);
  });

  it('M19-8 (docs/52 mục 6.1 thẻ Đào tạo): đào tạo của nhân viên — phòng nhân sự, chính mình, quản lý trực tiếp xem được; người khác "không tìm thấy"', async () => {
    const byHr = await api(t.app, hr).get(`/nhan-vien/${empA}/dao-tao`);
    expect(byHr.status, JSON.stringify(byHr.body)).toBe(200);
    expect(byHr.body).toHaveLength(1);
    expect(byHr.body[0]).toMatchObject({ coMat: true, ketQua: 'DAT', diem: 90, buoi: { khoa: { ten: 'Khóa giả lập M19-8' }, diaDiem: 'Phòng họp giả lập' } });
    expect((await api(t.app, selfUser).get(`/nhan-vien/${empA}/dao-tao`)).status).toBe(200);
    expect((await api(t.app, managerUser).get(`/nhan-vien/${empA}/dao-tao`)).status).toBe(200);
    expect((await api(t.app, stranger).get(`/nhan-vien/${empA}/dao-tao`)).status).toBe(404);
    expect((await api(t.app, selfUser).get(`/nhan-vien/${empB}/dao-tao`)).status).toBe(404);
    expect((await api(t.app, hr).get('/nhan-vien/khong-phai-ma/dao-tao')).status).toBe(404);
    const empty = await api(t.app, hr).get(`/nhan-vien/${empB}/dao-tao`);
    expect(empty.body).toEqual([]);
  });
});
