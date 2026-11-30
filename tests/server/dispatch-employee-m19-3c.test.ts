// M19-3c (docs/52 mục 3.3, 4.3; kiểm thử M19 số 6 — phần điều động về đơn vị, kinh nghiệm): phần cuối của điều động nhân viên —
// điều động về đơn vị (dự án trống), tệp quyết định điều động và minh chứng công trình đã làm (bảng tệp hồ sơ nhân viên, kiểm quyền theo
// hồ sơ, có nhật ký truy cập khi tải), lịch sử trạng thái nhân viên chỉ thêm và trừ thời gian TAM_NGHI khỏi tổng kinh nghiệm.
// Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pauseRangesFromHistory, pausedDaysWithin, totalExperienceMonths, wholeMonthsBetween } from '../../app/server/src/personnel/employee-dispatch.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const DAY = 86_400_000;

describe('M19-3c: tổng kinh nghiệm trừ thời gian tạm nghỉ (hàm thuần)', () => {
  it('khoảng tạm nghỉ dựng từ lịch sử: đến ngày của dòng kế tiếp; dòng ghi sau cùng trong ngày thắng; tạm nghỉ liền nhau gộp; còn tạm nghỉ thì mở', () => {
    const rows = [
      { status: 'CHINH_THUC', effectiveDate: d('2024-01-01'), createdAt: new Date(1) },
      { status: 'TAM_NGHI', effectiveDate: d('2025-01-01'), createdAt: new Date(2) },
      { status: 'TAM_NGHI', effectiveDate: d('2025-02-01'), createdAt: new Date(3) },
      { status: 'CHINH_THUC', effectiveDate: d('2025-04-01'), createdAt: new Date(4) },
      // Cùng ngày: ghi TAM_NGHI rồi sửa lại CHINH_THUC — ngày đó là CHINH_THUC.
      { status: 'TAM_NGHI', effectiveDate: d('2025-06-01'), createdAt: new Date(5) },
      { status: 'CHINH_THUC', effectiveDate: d('2025-06-01'), createdAt: new Date(6) },
      { status: 'TAM_NGHI', effectiveDate: d('2026-10-01'), createdAt: new Date(7) },
    ];
    expect(pauseRangesFromHistory(rows)).toEqual([
      { fromDate: d('2025-01-01'), toDate: d('2025-04-01') },
      { fromDate: d('2026-10-01'), toDate: null },
    ]);
    expect(pauseRangesFromHistory([])).toEqual([]);
  });

  it('số ngày tạm nghỉ chỉ tính trong khoảng ở 368, khoảng chồng nhau tính một lần', () => {
    const pauses = [{ fromDate: d('2025-01-01'), toDate: d('2025-04-01') }, { fromDate: d('2025-03-01'), toDate: d('2025-05-01') }];
    expect(pausedDaysWithin(pauses, d('2024-01-01'), d('2026-12-01'))).toBe(120); // 01/01 → 01/05/2025
    expect(pausedDaysWithin(pauses, d('2025-02-01'), d('2025-03-01'))).toBe(28);
    expect(pausedDaysWithin([{ fromDate: d('2026-11-21'), toDate: null }], d('2024-01-01'), d('2026-12-01'))).toBe(10);
  });

  it('tổng kinh nghiệm = trước khi vào + tháng tròn từ ngày vào đến (hôm nay lùi đúng số ngày tạm nghỉ); không có lịch sử thì không trừ', () => {
    const e = { priorExperienceMonths: 24, joinDate: d('2024-01-01'), leaveDate: null };
    expect(totalExperienceMonths(e, d('2026-12-01'))).toBe(24 + 35);
    // Tạm nghỉ 90 ngày (01/01 – 31/03/2025): ngày cuối lùi về 02/09/2026 → 32 tháng tròn.
    const history = [
      { status: 'CHINH_THUC', effectiveDate: d('2024-01-01') },
      { status: 'TAM_NGHI', effectiveDate: d('2025-01-01') },
      { status: 'CHINH_THUC', effectiveDate: d('2025-04-01') },
    ];
    expect(totalExperienceMonths({ ...e, statusHistory: history }, d('2026-12-01'))).toBe(24 + 32);
    expect(wholeMonthsBetween(d('2024-01-01'), new Date(d('2026-12-01').getTime() - 90 * DAY))).toBe(32);
    // Truyền khoảng tạm nghỉ trực tiếp cho kết quả như đọc từ lịch sử.
    expect(totalExperienceMonths(e, d('2026-12-01'), [{ fromDate: d('2025-01-01'), toDate: d('2025-04-01') }])).toBe(24 + 32);
    // Đã nghỉ việc: chỉ tính đến ngày nghỉ, tạm nghỉ sau ngày nghỉ không trừ thêm.
    expect(totalExperienceMonths({ ...e, leaveDate: d('2025-01-01'), statusHistory: history }, d('2026-12-01'))).toBe(24 + 12);
    // Tạm nghỉ suốt từ ngày vào: không có tháng nào ở 368.
    expect(totalExperienceMonths({ ...e, statusHistory: [{ status: 'TAM_NGHI', effectiveDate: d('2024-01-01') }] }, d('2026-12-01'))).toBe(24);
  });
});

describe.skipIf(!hasDatabase)('M19-3c: điều động về đơn vị, tệp quyết định, minh chứng, lịch sử trạng thái (PostgreSQL)', () => {
  let t: TestApp;
  let p1: string;
  let p2: string;
  let hr: TestUser;
  let director: TestUser;
  let pm1: TestUser;
  let engineer2: TestUser;
  let self: TestUser;
  let unitId: string;
  let hqId: string;
  let employeeId: string;
  const ids: Record<string, string> = {};

  const call = async (method: 'post' | 'patch' | 'get' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    p1 = await createProject(t.prisma, 'Dự án giả lập 1 (M19-3c)');
    p2 = await createProject(t.prisma, 'Dự án giả lập 2 (M19-3c)');
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    pm1 = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: p1 }]);
    engineer2 = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: p2 }]);
    self = await createUser(t.prisma, []);
    unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Phòng giả lập M19-3c', type: 'PHONG', validFrom: d('2024-01-01') } })).id;
    hqId = (await t.prisma.orgUnit.create({ data: { code: uniq('TS'), name: 'Trụ sở giả lập M19-3c', type: 'PHONG', validFrom: d('2024-01-01') } })).id;
    const emp = await t.prisma.employee.create({
      data: { code: uniq('NV193c'), fullName: `Nhân viên giả lập ${uniq('M193c')}`, orgUnitId: unitId, education: 'DAI_HOC', priorExperienceMonths: 12, joinDate: d('2021-01-01'), userId: self.id },
    });
    employeeId = emp.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('điều động nhân viên về đơn vị: đúng một nơi đến, chỉ nhân viên, chỉ người điều động toàn công ty; không vai trò chủ chốt; kiêm nhiệm tính chung với dự án', async () => {
    const base = { loai: 'NHAN_VIEN', nhanVienId: employeeId, tuNgay: '2026-01-01', denNgay: '2026-03-31' };
    await call('post', hr, '/dieu-dong', { ...base }, 400);
    await call('post', hr, '/dieu-dong', { ...base, duAnId: p1, donViId: hqId }, 400);
    await call('post', hr, '/dieu-dong', { ...base, donViId: hqId, vaiTroChuChot: 'CHI_HUY_TRUONG' }, 400);
    await call('post', hr, '/dieu-dong', { loai: 'MAY', mayId: employeeId, donViId: hqId, tuNgay: '2026-01-01' }, 400);
    // Giám đốc dự án chỉ điều động về dự án mình, không điều về đơn vị.
    await call('post', pm1, '/dieu-dong', { ...base, donViId: hqId }, 403);
    await call('post', hr, '/dieu-dong', { ...base, donViId: '00000000-0000-4000-8000-000000000000' }, 404);

    const unitRow = await call('post', hr, '/dieu-dong', { ...base, donViId: hqId, tyLeThoiGian: 6000, soQuyetDinh: 'QĐ-GL-01/2026', trangThai: 'XAC_NHAN' }, 201);
    ids.unit = unitRow.id;
    expect(unitRow).toMatchObject({ duAnId: null, donViId: hqId, tenDonVi: 'Trụ sở giả lập M19-3c', tyLeThoiGian: 6000, deXuatVaiTro: null });

    // Kiêm nhiệm: 6.000 ở đơn vị + 5.000 ở dự án cùng ngày > 10.000 → không xác nhận được; 4.000 thì được.
    const conflict = await call('post', hr, '/dieu-dong', { ...base, duAnId: p1, tuNgay: '2026-02-01', denNgay: '2026-02-28', tyLeThoiGian: 5000, trangThai: 'XAC_NHAN' }, 409);
    expect(conflict.trungLich[0].duAn).toContain('Trụ sở giả lập M19-3c');
    const project = await call('post', hr, '/dieu-dong', { ...base, duAnId: p1, tuNgay: '2026-02-01', denNgay: '2026-02-28', tyLeThoiGian: 4000, trangThai: 'XAC_NHAN' }, 201);
    ids.project = project.id;

    // Xem: phòng nhân sự thấy cả hai; giám đốc dự án 1 không thấy điều động về đơn vị; ban giám đốc (toàn công ty) thấy qua lớp lọc.
    const hrList = await call('get', hr, `/dieu-dong?loai=NHAN_VIEN&doiTuongId=${employeeId}&tuNgay=2026-01-01&denNgay=2026-12-31`, undefined, 200);
    expect(hrList.dieuDong.map((a: { id: string }) => a.id).sort()).toEqual([ids.unit, ids.project].sort());
    const byUnit = await call('get', hr, `/dieu-dong?loai=NHAN_VIEN&donViId=${hqId}&tuNgay=2026-01-01&denNgay=2026-12-31`, undefined, 200);
    expect(byUnit.dieuDong.map((a: { id: string }) => a.id)).toEqual([ids.unit]);
    const pmList = await call('get', pm1, `/dieu-dong?loai=NHAN_VIEN&doiTuongId=${employeeId}&tuNgay=2026-01-01&denNgay=2026-12-31`, undefined, 200);
    expect(pmList.dieuDong.map((a: { id: string }) => a.id)).toEqual([ids.project]);
    await call('get', pm1, `/dieu-dong/${ids.unit}`, undefined, 404);
    const where = await call('get', director, '/noi-o?ngay=2026-01-15&loai=NHAN_VIEN', undefined, 200);
    expect(where.noiO.find((x: { doiTuongId: string }) => x.doiTuongId === employeeId)).toEqual({ loai: 'NHAN_VIEN', doiTuongId: employeeId, duAnId: null, donViId: hqId });

    // Kết thúc điều động về đơn vị: không sinh công trình đã làm, không nhắc gỡ vai trò.
    await call('post', hr, `/dieu-dong/${ids.unit}/chuyen`, { trangThai: 'KET_THUC', ngay: '2026-01-31' }, 201);
    expect(await t.prisma.employeeProjectHistory.count({ where: { employeeId, projectId: null } })).toBe(0);
    expect(await t.prisma.reminderNotification.count({ where: { entityId: ids.unit } })).toBe(0);

    // Cơ sở dữ liệu chặn: máy có đơn vị; nhân viên có cả dự án và đơn vị; không có nơi đến.
    const raw = (sql: string) => t.prisma.$executeRawUnsafe(sql);
    await expect(raw(`INSERT INTO "ResourceAssignment" ("id","projectId","orgUnitId","kind","employeeId","fromDate","updatedAt") VALUES (gen_random_uuid(), '${p1}', '${hqId}', 'NHAN_VIEN', '${employeeId}', '2026-05-01', now())`)).rejects.toThrow(/destination_check/);
    await expect(raw(`INSERT INTO "ResourceAssignment" ("id","projectId","orgUnitId","kind","employeeId","fromDate","updatedAt") VALUES (gen_random_uuid(), NULL, NULL, 'NHAN_VIEN', '${employeeId}', '2026-05-01', now())`)).rejects.toThrow(/destination_check/);
  });

  it('tệp quyết định điều động: người sửa được điều động đính và tải được (có nhật ký truy cập), chính nhân viên và phòng nhân sự tải được, người khác không', async () => {
    await api(t.app, engineer2).upload(`/dieu-dong/${ids.project}/tep-quyet-dinh`, Buffer.from('x'), 'x.pdf').expect(404);
    const file = (await api(t.app, pm1).upload(`/dieu-dong/${ids.project}/tep-quyet-dinh`, Buffer.from('quyet dinh dieu dong gia lap'), 'qd-dieu-dong.pdf').expect(201)).body;
    expect(file).toMatchObject({ nhom: 'QUYET_DINH', tenTep: 'qd-dieu-dong.pdf', dieuDongId: ids.project, nhanVienId: employeeId });
    // Tệp nằm ở hồ sơ nhân viên (không thuộc dự án).
    expect(await t.prisma.employeeFile.count({ where: { employeeId, assignmentId: ids.project } })).toBe(1);
    expect((await call('get', pm1, `/dieu-dong/${ids.project}/tep-quyet-dinh`, undefined, 200)).map((f: { id: string }) => f.id)).toEqual([file.id]);
    const got = await api(t.app, pm1).get(`/nhan-vien/tep/${file.id}`).expect(200);
    expect(Buffer.from(got.body as Buffer).toString()).toBe('quyet dinh dieu dong gia lap');
    await api(t.app, self).get(`/nhan-vien/tep/${file.id}`).expect(200);
    await api(t.app, hr).get(`/nhan-vien/tep/${file.id}`).expect(200);
    await api(t.app, engineer2).get(`/nhan-vien/tep/${file.id}`).expect(404);
    expect(await t.prisma.accessLog.count({ where: { category: 'HO_SO_NHAN_SU', path: `/api/nhan-vien/tep/${file.id}` } })).toBe(3);
    // Hồ sơ nhân viên liệt kê tệp kèm liên kết điều động.
    const files = await call('get', hr, `/nhan-vien/${employeeId}/tep`, undefined, 200);
    expect(files.find((f: { id: string }) => f.id === file.id)).toMatchObject({ dieuDongId: ids.project, congTrinhId: null });

    // Điều động về đơn vị: chỉ người điều động toàn công ty đính; giám đốc dự án không thấy.
    await api(t.app, pm1).upload(`/dieu-dong/${ids.unit}/tep-quyet-dinh`, Buffer.from('x'), 'x.pdf').expect(404);
    const unitFile = (await api(t.app, hr).upload(`/dieu-dong/${ids.unit}/tep-quyet-dinh`, Buffer.from('qd ve tru so'), 'qd-tru-so.pdf').expect(201)).body;
    await api(t.app, pm1).get(`/nhan-vien/tep/${unitFile.id}`).expect(404);
    await api(t.app, director).get(`/nhan-vien/tep/${unitFile.id}`).expect(200);
  });

  it('minh chứng công trình đã làm: phòng nhân sự đính vào dòng (kể cả dòng từ điều động); danh sách công trình hiện minh chứng; người không có quyền không đính được', async () => {
    await call('post', hr, `/dieu-dong/${ids.project}/chuyen`, { trangThai: 'KET_THUC', ngay: '2026-02-28' }, 201);
    const list = await call('get', hr, `/nhan-vien/${employeeId}/cong-trinh`, undefined, 200);
    const row = list.congTrinh.find((r: { duAnId: string | null; nguon: string }) => r.duAnId === p1 && r.nguon === 'DIEU_DONG');
    expect(row).toBeTruthy();
    await api(t.app, pm1).upload(`/cong-trinh-da-lam/${row.id}/tep`, Buffer.from('x'), 'x.pdf').expect(403);
    await api(t.app, hr).upload(`/cong-trinh-da-lam/00000000-0000-4000-8000-000000000000/tep`, Buffer.from('x'), 'x.pdf').expect(404);
    const ev = (await api(t.app, hr).upload(`/cong-trinh-da-lam/${row.id}/tep`, Buffer.from('bien ban nghiem thu gia lap'), 'minh-chung.pdf').expect(201)).body;
    expect(ev).toMatchObject({ nhom: 'MINH_CHUNG_CONG_TRINH', congTrinhId: row.id });
    const after = await call('get', self, `/nhan-vien/${employeeId}/cong-trinh`, undefined, 200);
    expect(after.congTrinh.find((r: { id: string }) => r.id === row.id).minhChung.map((f: { id: string }) => f.id)).toEqual([ev.id]);
    expect(after.cachTinhKinhNghiem).toContain('trừ thời gian tạm nghỉ');
    await api(t.app, self).get(`/nhan-vien/tep/${ev.id}`).expect(200);
  });

  it('lịch sử trạng thái chỉ thêm: lập hồ sơ ghi dòng đầu, đổi trạng thái ghi thêm, không lùi ngày, cơ sở dữ liệu chặn sửa xóa; tổng kinh nghiệm trừ thời gian tạm nghỉ', async () => {
    const code = uniq('NV193cS');
    const body = { ma: code, hoTen: `Nhân viên giả lập ${code}`, donViId: unitId, soThangKinhNghiemTruoc: 6, ngayVao: '2024-01-01' };
    const created = await call('post', hr, '/nhan-vien', body, 201);
    expect(created.lichSuTrangThai).toEqual([expect.objectContaining({ trangThai: 'CHINH_THUC', tuNgay: '2024-01-01' })]);
    const todayIso = new Date().toISOString().slice(0, 10);
    const before = created.tongKinhNghiemThang as number;
    expect(before).toBe(totalExperienceMonths({ priorExperienceMonths: 6, joinDate: d('2024-01-01'), leaveDate: null }, d(todayIso)));

    await call('put', hr, `/nhan-vien/${created.id}`, { ...body, trangThai: 'TAM_NGHI', ngayHieuLucTrangThai: '2025-01-01' }, 200);
    // Không lùi ngày trước dòng gần nhất.
    await call('put', hr, `/nhan-vien/${created.id}`, { ...body, trangThai: 'CHINH_THUC', ngayHieuLucTrangThai: '2024-12-31' }, 400);
    const back = await call('put', hr, `/nhan-vien/${created.id}`, { ...body, trangThai: 'CHINH_THUC', ngayHieuLucTrangThai: '2025-04-01' }, 200);
    expect(back.lichSuTrangThai.map((h: { trangThai: string; tuNgay: string }) => `${h.trangThai}@${h.tuNgay}`)).toEqual(['CHINH_THUC@2024-01-01', 'TAM_NGHI@2025-01-01', 'CHINH_THUC@2025-04-01']);
    // Sửa hồ sơ không đổi trạng thái thì không ghi thêm dòng.
    await call('put', hr, `/nhan-vien/${created.id}`, { ...body, trangThai: 'CHINH_THUC', ghiChu: 'Sửa ghi chú' }, 200);
    expect(await t.prisma.employeeStatusHistory.count({ where: { employeeId: created.id } })).toBe(3);
    const expected = 6 + wholeMonthsBetween(d('2024-01-01'), new Date(d(todayIso).getTime() - 90 * DAY));
    expect(back.tongKinhNghiemThang).toBe(expected);
    expect(back.tongKinhNghiemThang).toBeLessThan(before);
    expect((await call('get', hr, `/nhan-vien/${created.id}/cong-trinh`, undefined, 200)).tongKinhNghiemThang).toBe(expected);

    const id = (await t.prisma.employeeStatusHistory.findFirstOrThrow({ where: { employeeId: created.id } })).id;
    await expect(t.prisma.employeeStatusHistory.update({ where: { id }, data: { note: 'sửa' } })).rejects.toThrow(/chỉ được thêm/);
    await expect(t.prisma.employeeStatusHistory.delete({ where: { id } })).rejects.toThrow(/chỉ được thêm/);
    await expect(t.prisma.$executeRawUnsafe('TRUNCATE "EmployeeStatusHistory"')).rejects.toThrow(/chỉ được thêm/);
  });
});
