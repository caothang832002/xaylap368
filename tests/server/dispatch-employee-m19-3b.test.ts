// M19-3b (docs/52 mục 4.3, 4.10; PL-09): phần tiếp của điều động nhân viên — công trình đã làm tự sinh khi điều động đã qua ngày kết thúc mà
// chưa bấm kết thúc (lượt chạy hằng ngày, không sinh trùng, giữ xác nhận), đồng bộ lại nhân sự chủ chốt khi sửa vai trò của điều động đã
// xác nhận (dòng vai trò cũ giữ nguyên), sửa điều động thì sinh lại công trình đã làm, thẻ gọn nhân viên cho người theo dự án (không lộ
// dữ liệu riêng tư, lương). Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sameSegments, syncElapsedDispatchHistory } from '../../app/server/src/personnel/employee-dispatch.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const day = (x: Date | null | undefined) => (x ? x.toISOString().slice(0, 10) : null);

describe('M19-3b: hàm thuần', () => {
  it('so bộ dòng công trình đã làm: cùng vai trò và ngày (không kể thứ tự) là giống; khác một ngày hoặc vai trò là khác', () => {
    const a = [{ role: 'Chỉ huy trưởng', fromDate: d('2025-01-01'), toDate: d('2025-03-31') }, { role: null, fromDate: d('2025-05-01'), toDate: d('2025-05-31') }];
    expect(sameSegments(a, [{ role: null, fromDate: d('2025-05-01'), toDate: d('2025-05-31') }, { role: 'Chỉ huy trưởng', fromDate: d('2025-01-01'), toDate: d('2025-03-31') }])).toBe(true);
    expect(sameSegments(a, [{ role: 'Chỉ huy trưởng', fromDate: d('2025-01-01'), toDate: d('2025-03-30') }, { role: null, fromDate: d('2025-05-01'), toDate: d('2025-05-31') }])).toBe(false);
    expect(sameSegments(a, [{ role: 'Kỹ sư', fromDate: d('2025-01-01'), toDate: d('2025-03-31') }, { role: null, fromDate: d('2025-05-01'), toDate: d('2025-05-31') }])).toBe(false);
    expect(sameSegments([], [])).toBe(true);
    expect(sameSegments(a, a.slice(0, 1) as never)).toBe(false);
  });
});

describe.skipIf(!hasDatabase)('M19-3b: điều động nhân viên — phần tiếp (PostgreSQL)', () => {
  let t: TestApp;
  let p1: string;
  let p2: string;
  let hr: TestUser;
  let pm1: TestUser;
  let engineer2: TestUser;
  let employeeId: string;
  let employeeName: string;
  const ids: Record<string, string> = {};

  const call = async (method: 'post' | 'patch' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const history = () => t.prisma.employeeProjectHistory.findMany({ where: { employeeId, projectId: p1, source: 'DIEU_DONG' }, orderBy: { fromDate: 'asc' } });

  beforeAll(async () => {
    t = await createTestApp();
    p1 = await createProject(t.prisma, 'Dự án giả lập 1 (M19-3b)');
    p2 = await createProject(t.prisma, 'Dự án giả lập 2 (M19-3b)');
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    pm1 = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: p1 }]);
    engineer2 = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: p2 }]);
    const unit = await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Phòng giả lập M19-3b', type: 'PHONG', validFrom: d('2024-01-01') } });
    const title = await t.prisma.jobTitle.upsert({ where: { code: 'CHI_HUY_TRUONG' }, create: { code: 'CHI_HUY_TRUONG', name: 'Chỉ huy trưởng', group: 'QUAN_LY' }, update: {} });
    employeeName = `Nhân viên giả lập ${uniq('M193b')}`;
    const emp = await t.prisma.employee.create({
      data: { code: uniq('NV193b'), fullName: employeeName, orgUnitId: unit.id, jobTitleId: title.id, education: 'DAI_HOC', priorExperienceMonths: 12, joinDate: d('2021-01-01') },
    });
    employeeId = emp.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('điều động đã qua ngày kết thúc mà chưa bấm kết thúc: lượt hằng ngày sinh công trình đã làm, không đổi trạng thái, chạy lại không sinh trùng và giữ xác nhận', async () => {
    const past = await call('post', hr, '/dieu-dong', { loai: 'NHAN_VIEN', nhanVienId: employeeId, duAnId: p1, tuNgay: '2025-01-01', denNgay: '2025-03-31', tyLeThoiGian: 5000, vaiTroChuChot: 'CHI_HUY_TRUONG', trangThai: 'XAC_NHAN' }, 201);
    ids.past = past.id;
    // Điều động kế hoạch (chưa xác nhận) đã qua ngày: không tính.
    await call('post', hr, '/dieu-dong', { loai: 'NHAN_VIEN', nhanVienId: employeeId, duAnId: p1, tuNgay: '2025-06-01', denNgay: '2025-06-30', tyLeThoiGian: 5000 }, 201);
    expect(await history()).toHaveLength(0);

    // Trước ngày kết thúc: chưa sinh.
    await syncElapsedDispatchHistory(t.prisma, d('2025-03-31'));
    expect(await history()).toHaveLength(0);

    await syncElapsedDispatchHistory(t.prisma, d('2026-12-01'));
    let rows = await history();
    expect(rows.map((r) => [r.role, day(r.fromDate), day(r.toDate), r.createdById])).toEqual([['Chỉ huy trưởng', '2025-01-01', '2025-03-31', null]]);
    expect((await t.prisma.resourceAssignment.findUniqueOrThrow({ where: { id: ids.past } })).status).toBe('XAC_NHAN');

    // Xác nhận dòng rồi chạy lại: không ghi lại (giữ mã dòng và xác nhận).
    await t.prisma.employeeProjectHistory.update({ where: { id: rows[0]!.id }, data: { confirmedById: hr.id, confirmedAt: new Date() } });
    await syncElapsedDispatchHistory(t.prisma, d('2026-12-02'));
    const again = await history();
    expect(again).toHaveLength(1);
    expect(again[0]).toMatchObject({ id: rows[0]!.id, confirmedById: hr.id });

    // Sửa ngày của điều động đó (vẫn đang giữ chỗ) thì sinh lại theo ngày mới.
    await call('patch', hr, `/dieu-dong/${ids.past}`, { denNgay: '2025-02-28' }, 200);
    rows = await history();
    expect(rows.map((r) => [day(r.fromDate), day(r.toDate)])).toEqual([['2025-01-01', '2025-02-28']]);
  });

  it('sửa vai trò chủ chốt của điều động đã xác nhận: đồng bộ lại nhân sự chủ chốt theo hồ sơ; dòng vai trò cũ giữ nguyên; điều động kế hoạch không tạo dòng', async () => {
    const a = await call('post', hr, '/dieu-dong', { loai: 'NHAN_VIEN', nhanVienId: employeeId, duAnId: p1, tuNgay: '2027-01-01', denNgay: '2027-02-28', tyLeThoiGian: 5000, vaiTroChuChot: 'CHI_HUY_TRUONG', soQuyetDinh: 'QĐ-GL/01', trangThai: 'XAC_NHAN' }, 201);
    ids.future = a.id;
    const kp = () => t.prisma.keyPersonnel.findMany({ where: { projectId: p1, employeeId }, orderBy: { createdAt: 'asc' } });
    expect((await kp()).map((k) => k.role)).toEqual(['CHI_HUY_TRUONG']);

    // Người đánh giá đã ghi kết luận cho dòng chỉ huy trưởng.
    const chief = (await kp())[0]!;
    await t.prisma.keyPersonnel.update({ where: { id: chief.id }, data: { assessment: 'DAT', assessorId: pm1.id, assessedAt: new Date() } });

    await call('patch', hr, `/dieu-dong/${ids.future}`, { vaiTroChuChot: 'PHU_TRACH_KY_THUAT', soQuyetDinh: 'QĐ-GL/02' }, 200);
    let rows = await kp();
    expect(rows.map((k) => k.role).sort()).toEqual(['CHI_HUY_TRUONG', 'PHU_TRACH_KY_THUAT']);
    const tech = rows.find((k) => k.role === 'PHU_TRACH_KY_THUAT')!;
    expect(tech).toMatchObject({ personName: employeeName, education: 'DAI_HOC', assignmentDecision: 'QĐ-GL/02', assessment: 'CHO_DANH_GIA' });
    // Dòng vai trò cũ giữ nguyên kết luận (phần mềm không tự xóa hay gỡ nối).
    expect(rows.find((k) => k.id === chief.id)).toMatchObject({ employeeId, assessment: 'DAT' });

    // Chỉ đổi số quyết định: cập nhật đúng dòng vai trò hiện tại, không thêm dòng.
    await call('patch', hr, `/dieu-dong/${ids.future}`, { soQuyetDinh: 'QĐ-GL/03' }, 200);
    rows = await kp();
    expect(rows).toHaveLength(2);
    expect(rows.find((k) => k.role === 'PHU_TRACH_KY_THUAT')).toMatchObject({ id: tech.id, assignmentDecision: 'QĐ-GL/03' });
    // Sửa ghi chú không đụng nhân sự chủ chốt.
    await call('patch', hr, `/dieu-dong/${ids.future}`, { ghiChu: 'Ghi chú giả lập' }, 200);
    expect(await kp()).toHaveLength(2);

    // Điều động kế hoạch (chưa xác nhận) sửa vai trò: không tạo dòng nhân sự chủ chốt.
    const plan = await call('post', hr, '/dieu-dong', { loai: 'NHAN_VIEN', nhanVienId: employeeId, duAnId: p2, tuNgay: '2027-01-01', denNgay: '2027-01-31', tyLeThoiGian: 3000 }, 201);
    await call('patch', hr, `/dieu-dong/${plan.id}`, { vaiTroChuChot: 'PHU_TRACH_AN_TOAN' }, 200);
    expect(await t.prisma.keyPersonnel.count({ where: { projectId: p2, employeeId } })).toBe(0);
  });

  it('thẻ gọn nhân viên: người theo dự án thấy người đang hoặc sắp điều động về dự án mình, không có dữ liệu riêng tư, lương; dự án khác bị chặn', async () => {
    const cards = await call('get', pm1, `/du-an/${p1}/nhan-vien-the-gon?ngay=2026-12-01`, undefined, 200);
    expect(cards.nhanVien).toHaveLength(1);
    const card = cards.nhanVien[0];
    expect(card).toMatchObject({ nhanVienId: employeeId, hoTen: employeeName, chucDanh: 'Chỉ huy trưởng', dangO: false, chungChiConHan: null });
    // Điều động 2025 đã qua ngày và điều động kế hoạch không hiện; chỉ điều động 2027 đã xác nhận.
    expect(card.dieuDong.map((x: { dieuDongId: string }) => x.dieuDongId)).toEqual([ids.future]);
    expect(card.dieuDong[0]).toMatchObject({ tuNgay: '2027-01-01', denNgay: '2027-02-28', vaiTro: 'Phụ trách kỹ thuật', tyLeThoiGian: 5000 });
    expect(Object.keys(card).sort()).toEqual(['chucDanh', 'chungChiConHan', 'dangO', 'dieuDong', 'hoTen', 'ma', 'nhanVienId']);
    expect(JSON.stringify(cards)).not.toMatch(/luong|salary|idNumber|bankAccount|phone/i);
    // Đang ở: ngày nằm trong khoảng điều động.
    expect((await call('get', pm1, `/du-an/${p1}/nhan-vien-the-gon?ngay=2027-01-15`, undefined, 200)).nhanVien[0].dangO).toBe(true);
    // Người theo dự án khác không xem được; dự án 2 chỉ có điều động kế hoạch nên trống.
    await call('get', engineer2, `/du-an/${p1}/nhan-vien-the-gon`, undefined, 403);
    expect((await call('get', engineer2, `/du-an/${p2}/nhan-vien-the-gon?ngay=2026-12-01`, undefined, 200)).nhanVien).toEqual([]);
  });
});
