// M23-10b (docs/56 mục 3.6, 4.6, 6.1; kiểm thử M23 số 11, số 7): bảng người đang ở dự án × trạng thái huấn luyện, lọc "thiếu" / "sắp hết hạn",
// dữ liệu in thẻ an toàn có QR. Dữ liệu giả lập. Quy tắc PL-67 chỉ cảnh báo (CHUA-DOI-CHIEU).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rosterRow, matchesFilter } from '../../app/server/src/safety/safety-training-roster.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('M23-10b: hàm thuần của bảng huấn luyện – thẻ', () => {
  const person = { key: 'cn:1', workerId: '1', employeeId: null, fullName: 'Thợ giả lập', crewId: null, groupId: null, trade: 'NE', jobTitleId: null };
  const req = (id: string, certType: string, workTypeId: string | null = null) => ({ id, name: `Yêu cầu ${id}`, groupId: null, trade: 'NE', jobTitleId: null, workTypeId, certType, retrainMonths: null, active: true });
  const cert = (certType: string, expiry: string | null, qr: string | null = null) => ({ id: certType + expiry, number: null, workerId: '1', employeeId: null, certType, issueDate: d('2026-01-01'), expiryDate: expiry ? d(expiry) : null, qrToken: qr });
  const base = { person, workTypeIds: ['wt'], inducted: true, warnDays: 30, label: (c: string) => c };

  it('TC M23 số 11 — "đủ điều kiện" theo ngày; loại việc nguy hiểm không tính vào "thiếu"; chưa phổ biến nội quy là thiếu', () => {
    const requirements = [req('a', 'AN_TOAN'), req('b', 'KHAC', 'wt')];
    const certs = [cert('AN_TOAN', '2026-12-20', 'ma-qr-gia-lap-0000000001')];
    const types = new Set(['AN_TOAN', 'KHAC']);
    const row = rosterRow({ ...base, certs, requirements, safetyTypes: types, day: d('2026-12-04') });
    expect(row).toMatchObject({ duDieuKienChung: 'DU', loaiViec: { wt: 'THIEU' }, thieu: [], theConHanDen: '2026-12-20', theKhongThoiHan: false, daPhoBienNoiQuy: true });
    expect(row.sapHetHan).toEqual([{ loai: 'AN_TOAN', tenLoai: 'AN_TOAN', hetHan: '2026-12-20', conNgay: 16 }]);
    expect(matchesFilter(row, 'thieu')).toBe(false);
    expect(matchesFilter(row, 'sap-het-han')).toBe(true);
    // Ngày hết hạn vẫn còn hạn; hôm sau thì thiếu, có lý do tiếng Việt.
    expect(rosterRow({ ...base, certs, requirements, safetyTypes: types, day: d('2026-12-20') }).duDieuKienChung).toBe('DU');
    const late = rosterRow({ ...base, certs, requirements, safetyTypes: types, day: d('2026-12-21'), inducted: false });
    expect(late).toMatchObject({ duDieuKienChung: 'THIEU', theConHanDen: null });
    expect(late.thieu).toEqual(['Chưa được phổ biến nội quy dự án.', 'AN_TOAN đã hết hạn ngày 20/12/2026.']);
    expect(late.the).toEqual([{ id: 'AN_TOAN2026-12-20', loai: 'AN_TOAN', tenLoai: 'AN_TOAN', so: null, ngayHetHan: '2026-12-20', conHan: false, coMaQr: true }]);
  });

  it('TC M23 số 7 — chưa có yêu cầu nào: không ai thiếu chứng chỉ, không nhắc sắp hết hạn; thẻ không thời hạn ghi rõ', () => {
    const row = rosterRow({ ...base, certs: [cert('AN_TOAN', '2026-12-10')], requirements: [], safetyTypes: new Set(), day: d('2026-12-04') });
    expect(row).toMatchObject({ duDieuKienChung: 'CHUA_CO_YEU_CAU', loaiViec: { wt: 'CHUA_CO_YEU_CAU' }, thieu: [], sapHetHan: [], the: [] });
    const forever = rosterRow({ ...base, certs: [cert('AN_TOAN', null, 'ma-qr-gia-lap-0000000002')], requirements: [], safetyTypes: new Set(['AN_TOAN']), day: d('2026-12-04') });
    expect(forever).toMatchObject({ theKhongThoiHan: true, theConHanDen: null, sapHetHan: [] });
  });
});

describe.skipIf(!hasDatabase)('M23-10b: bảng huấn luyện – thẻ và in thẻ (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let officer: TestUser;
  let foreman: TestUser;
  let accountant: TestUser;
  let outsider: TestUser;
  let trade: string;
  let workTypeId: string;
  let crewA: string;
  let wA: string; // tổ A (đội trưởng là tổ trưởng), điều động theo tổ, có thẻ còn 16 ngày
  let wB: string; // điều lẻ, chưa có thẻ, chưa phổ biến nội quy
  let wAway: string; // không điều động
  let emp: string; // nhân viên được điều động, đã phổ biến nội quy
  let cardA: string;
  const DAY = '2026-12-04';

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url} ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const mine = (body: { nguoi: { congNhanId: string | null; nhanVienId: string | null }[] }) =>
    body.nguoi.filter((r) => [wA, wB, wAway].includes(r.congNhanId ?? '') || r.nhanVienId === emp);

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (M23-10b)');
    const otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (M23-10b)');
    officer = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId }]);
    foreman = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId: otherProjectId }]);
    trade = uniq('NGHE-M2310B');
    workTypeId = (await t.prisma.hazardousWorkType.create({ data: { code: uniq('LV-CAO'), name: 'Làm việc trên cao (giả lập)' } })).id;
    crewA = (await t.prisma.crew.create({ data: { code: uniq('TO-A'), name: 'Tổ A giả lập M23-10b', kind: 'CUA_368', costMode: 'THEO_CONG', leaderUserId: foreman.id } })).id;
    const crewB = (await t.prisma.crew.create({ data: { code: uniq('TO-B'), name: 'Tổ B giả lập M23-10b', kind: 'CUA_368', costMode: 'THEO_CONG' } })).id;
    wA = (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Thợ A giả lập M23-10b', trade, kind: 'THAU_PHU', crewId: crewA } })).id;
    wB = (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Thợ B giả lập M23-10b', trade, kind: 'THAU_PHU', crewId: crewB } })).id;
    wAway = (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Thợ vắng giả lập M23-10b', trade, kind: 'THAU_PHU' } })).id;
    const unit = await t.prisma.orgUnit.create({ data: { code: uniq('PB'), name: 'Phòng giả lập M23-10b', type: 'PHONG', validFrom: d('2026-01-01') } });
    emp = (await t.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Nhân viên giả lập M23-10b', orgUnitId: unit.id } })).id;
    await t.prisma.resourceAssignment.createMany({
      data: [
        { projectId, kind: 'TO_DOI', crewId: crewA, fromDate: d('2026-01-01'), status: 'DANG_O' },
        { projectId, kind: 'CONG_NHAN', workerId: wB, fromDate: d('2026-01-01'), status: 'XAC_NHAN' },
        { projectId, kind: 'NHAN_VIEN', employeeId: emp, fromDate: d('2026-01-01'), status: 'DANG_O' },
        { projectId: otherProjectId, kind: 'CONG_NHAN', workerId: wAway, fromDate: d('2026-01-01'), status: 'DANG_O' },
      ],
    });
    // Phổ biến nội quy dự án cho thợ A và nhân viên (buổi đào tạo của khóa phổ biến nội quy dự án).
    const course = await call('post', officer, `/du-an/${projectId}/an-toan/khoa-pho-bien-noi-quy`, undefined, 201);
    await t.prisma.trainingSession.create({
      data: {
        courseId: course.khoa.id, projectId, startAt: new Date('2026-11-30T00:00:00.000Z'), endAt: new Date('2026-11-30T00:30:00.000Z'),
        attendances: { create: [{ workerId: wA, present: true, result: 'DAT' }, { employeeId: emp, present: true, result: 'DAT' }] },
      },
    });
    // Yêu cầu chung theo nghề (thẻ AN_TOAN) và yêu cầu theo loại việc nguy hiểm (KHAC).
    await call('post', officer, '/an-toan/yeu-cau-huan-luyen', { ten: 'Thẻ an toàn nghề thử (giả lập)', nghe: trade, loaiChungChi: 'AN_TOAN' }, 201);
    await call('post', officer, '/an-toan/yeu-cau-huan-luyen', { ten: 'Làm việc trên cao (giả lập)', nghe: trade, loaiViecId: workTypeId, loaiChungChi: 'KHAC' }, 201);
    cardA = (await call('post', officer, `/an-toan/cong-nhan/${wA}/the`, { loaiChungChi: 'AN_TOAN', so: 'GL-THE-10B', ngayCap: '2026-01-10', ngayHetHan: '2026-12-20' }, 201)).id;
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('TC M23 số 11 — người đang ở dự án × trạng thái: điều động theo tổ, điều lẻ, nhân viên; người không điều động không có; đủ điều kiện theo ngày', async () => {
    const body = await call('get', accountant, `/du-an/${projectId}/an-toan/huan-luyen?ngay=${DAY}`, undefined, 200);
    expect(body).toMatchObject({ duAnId: projectId, ngay: DAY, loc: null, chiToMinh: false, soNgayBaoTruoc: 30, coYeuCau: true, maQuyTac: 'PL-67-HUAN-LUYEN-AN-TOAN', chiCanhBao: true, tong: 3 });
    expect(body.loaiViec).toEqual(expect.arrayContaining([{ id: workTypeId, ma: expect.any(String), ten: 'Làm việc trên cao (giả lập)' }]));
    const rows = mine(body);
    expect(rows.map((r) => r.congNhanId ?? r.nhanVienId).sort()).toEqual([wA, wB, emp].sort());
    const a = body.nguoi.find((r: { congNhanId: string }) => r.congNhanId === wA);
    expect(a).toMatchObject({
      loai: 'CONG_NHAN', toDoiId: crewA, daPhoBienNoiQuy: true, duDieuKienChung: 'DU', theConHanDen: '2026-12-20', thieu: [],
      sapHetHan: [{ loai: 'AN_TOAN', hetHan: '2026-12-20', conNgay: 16 }],
      the: [{ id: cardA, loai: 'AN_TOAN', tenLoai: 'Chứng chỉ an toàn', so: 'GL-THE-10B', conHan: true, coMaQr: false }],
    });
    expect(a.loaiViec[workTypeId]).toBe('THIEU'); // chưa có chứng chỉ KHAC: chưa đủ để giao việc trên cao, nhưng không tính "thiếu"
    const b = body.nguoi.find((r: { congNhanId: string }) => r.congNhanId === wB);
    expect(b).toMatchObject({ daPhoBienNoiQuy: false, duDieuKienChung: 'THIEU', theConHanDen: null, the: [], sapHetHan: [] });
    expect(b.thieu).toEqual(['Chưa được phổ biến nội quy dự án.', 'Chưa có Chứng chỉ an toàn.']);
    const e = body.nguoi.find((r: { nhanVienId: string }) => r.nhanVienId === emp);
    expect(e).toMatchObject({ loai: 'NHAN_VIEN', daPhoBienNoiQuy: true, duDieuKienChung: 'CHUA_CO_YEU_CAU', thieu: [] });
    expect(body.toDoi.map((c: { id: string }) => c.id)).toContain(crewA);

    // Sau ngày hết hạn: thợ A thiếu thẻ.
    const late = await call('get', officer, `/du-an/${projectId}/an-toan/huan-luyen?ngay=2026-12-21`, undefined, 200);
    expect(late.nguoi.find((r: { congNhanId: string }) => r.congNhanId === wA)).toMatchObject({ duDieuKienChung: 'THIEU', thieu: ['Chứng chỉ an toàn đã hết hạn ngày 20/12/2026.'] });
  });

  it('lọc "thiếu" và "sắp hết hạn"; bộ lọc lạ bị từ chối', async () => {
    const short = await call('get', officer, `/du-an/${projectId}/an-toan/huan-luyen?ngay=${DAY}&loc=thieu`, undefined, 200);
    expect(short).toMatchObject({ loc: 'thieu', tong: 3, soThieu: 1, soSapHetHan: 1 });
    expect(short.nguoi.map((r: { congNhanId: string }) => r.congNhanId)).toEqual([wB]);
    const soon = await call('get', officer, `/du-an/${projectId}/an-toan/huan-luyen?ngay=${DAY}&loc=sap-het-han`, undefined, 200);
    expect(soon.nguoi.map((r: { congNhanId: string }) => r.congNhanId)).toEqual([wA]);
    await call('get', officer, `/du-an/${projectId}/an-toan/huan-luyen?loc=khac`, undefined, 400);
    await call('get', officer, `/du-an/${projectId}/an-toan/huan-luyen?ngay=04-12-2026`, undefined, 400);
  });

  it('TC M23 số 13 — đội trưởng chỉ thấy tổ mình là tổ trưởng; người ngoài dự án không thấy', async () => {
    const body = await call('get', foreman, `/du-an/${projectId}/an-toan/huan-luyen?ngay=${DAY}`, undefined, 200);
    expect(body.chiToMinh).toBe(true);
    expect(body.nguoi.map((r: { congNhanId: string }) => r.congNhanId)).toEqual([wA]);
    await call('get', outsider, `/du-an/${projectId}/an-toan/huan-luyen`, undefined, 404);
  });

  it('TC M23 số 11 — in thẻ: cần mã QR trước; QR chỉ là mã ngẫu nhiên không chứa họ tên; chỉ người phụ trách huấn luyện; vết thao tác không chép mã', async () => {
    await call('get', officer, `/an-toan/chung-chi/${cardA}/in-the`, undefined, 409);
    const issued = await call('post', officer, `/an-toan/chung-chi/${cardA}/qr`, undefined, 201);
    const card = await call('get', officer, `/an-toan/chung-chi/${cardA}/in-the`, undefined, 200);
    expect(card).toMatchObject({ chungChiId: cardA, hoTen: 'Thợ A giả lập M23-10b', to: 'Tổ A giả lập M23-10b', tenLoai: 'Chứng chỉ an toàn', so: 'GL-THE-10B', ngayHetHan: '2026-12-20', maQr: issued.maQr, anhThe: null });
    expect(card.maQr).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    for (const part of ['Thợ', 'giả', 'lập', 'M23-10b']) expect(card.maQr).not.toContain(part);
    await call('get', accountant, `/an-toan/chung-chi/${cardA}/in-the`, undefined, 403);
    await call('get', officer, `/an-toan/chung-chi/${'0'.repeat(8)}-0000-4000-8000-${'0'.repeat(12)}/in-the`, undefined, 404);
    const audits = await t.prisma.auditLog.findMany({ where: { entityType: 'EmployeeCertificate', entityId: cardA, action: 'IN_THE' } });
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits)).not.toContain(issued.maQr);
    // Bảng hiện thẻ đã có mã.
    const body = await call('get', officer, `/du-an/${projectId}/an-toan/huan-luyen?ngay=${DAY}`, undefined, 200);
    expect(body.nguoi.find((r: { congNhanId: string }) => r.congNhanId === wA).the[0]).toMatchObject({ id: cardA, coMaQr: true });
    expect(JSON.stringify(body)).not.toContain(issued.maQr); // bảng không trả mã QR
  });
});
