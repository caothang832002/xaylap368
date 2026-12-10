// M23-2 (docs/56 mục 3.2, 4.1, 4.9 PL-17; kiểm thử M23 số 1, 2): họp an toàn đầu ca — khóa đồng bộ, buổi đã ghi không sửa, đính chính
// tạo bản mới, người dự đúng một chủ thể, khách không có số giấy tờ, ảnh chữ ký gửi sau, điền sẵn từ thẻ chấm công / điều động, cảnh
// báo người có mặt chưa họp và người mới chưa phổ biến nội quy (không chặn duyệt thẻ). Dữ liệu giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Prisma } from '../../app/server/src/generated/prisma/client.js';
import { briefingCounts, subjectCount } from '../../app/server/src/safety/safety-briefing-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('M23-2: hàm thuần của họp đầu ca', () => {
  it('TC M23 số 1 (phần thuần) — người dự phải đúng một chủ thể', () => {
    expect(subjectCount({ workerId: 'a' })).toBe(1);
    expect(subjectCount({ guestName: 'Khách giả lập' })).toBe(1);
    expect(subjectCount({ guestName: '   ' })).toBe(0);
    expect(subjectCount({ workerId: 'a', userId: 'b' })).toBe(2);
    expect(subjectCount({})).toBe(0);
  });

  it('buổi được tính "đã họp": đã ghi, còn hiệu lực, đủ thời lượng tối thiểu (0 = không xét)', () => {
    const b = { status: 'DA_GHI', supersededAt: null, durationMinutes: 10 };
    expect(briefingCounts(b, 0)).toBe(true);
    expect(briefingCounts(b, 15)).toBe(false);
    expect(briefingCounts({ ...b, status: 'NHAP' }, 0)).toBe(false);
    expect(briefingCounts({ ...b, supersededAt: new Date() }, 0)).toBe(false);
  });

  it('PL-17 — bảng người dự không có cột số giấy tờ', () => {
    const fields = Object.keys(Prisma.SafetyBriefingAttendeeScalarFieldEnum);
    expect(fields).toEqual(expect.arrayContaining(['workerId', 'employeeId', 'userId', 'guestName', 'guestOrg', 'signatureAttachmentId']));
    for (const f of fields) expect(f).not.toMatch(/idNumber|identity|cccd|cmnd|passport|document(No|Number)/i);
  });
});

describe.skipIf(!hasDatabase)('M23-2: họp an toàn đầu ca qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let chief: TestUser;
  let engineer: TestUser;
  let foreman: TestUser;
  let accountant: TestUser;
  let outsider: TestUser;
  let wbsId: string;
  let topicId: string;

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = method === 'get' ? api(t.app, user).get(url) : api(t.app, user)[method](url, body);
    const res = await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const newWorker = async (fullName: string, crewId: string | null = null) =>
    (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName, trade: 'Thợ sắt', kind: 'BIEN_CHE', crewId } })).id;
  const newCrew = async () => (await t.prisma.crew.create({ data: { code: uniq('TO'), name: `Tổ ${uniq('gl')}`, kind: 'CUA_368', costMode: 'THEO_CONG' } })).id;
  const briefingBody = (ngay: string, nguoiDu: object[], extra: object = {}) => ({ khoaDongBo: uniq('khoa-hop-dau-ca'), ngay, ca: 'CA_NGAY', chuDeIds: [topicId], thoiLuongPhut: 15, nguoiDu, ...extra });
  const sheetBody = (crewId: string, ngay: string, workers: { id: string; coMat: string }[]) => ({
    khoaDongBo: uniq('khoa-cham-cong'), ngay, ca: 'CA_NGAY', toDoiId: crewId,
    congNhan: workers.map((w) => ({ congNhanId: w.id, coMat: w.coMat, phutThuong: w.coMat === 'CO_MAT' ? 480 : 0, phutLamThem: 0 })),
    phanBo: workers.filter((w) => w.coMat === 'CO_MAT').map((w) => ({ congNhanId: w.id, hangMucId: wbsId, moTa: 'Buộc cốt thép (giả lập)', phutThuong: 480, phutLamThem: 0 })),
  });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (họp đầu ca M23-2)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (họp đầu ca M23-2)');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    foreman = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('HM'), name: 'Trụ T1 giả lập', kind: 'TRU' } })).id;
    topicId = (await t.prisma.safetyTopic.create({ data: { code: uniq('CD'), title: 'Làm việc trên cao (giả lập)', content: 'Đeo dây an toàn, kiểm tra lan can tạm.' } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('TC M23 số 1 — gửi lại cùng khóa không tạo buổi trùng; buổi đã ghi không sửa được; đính chính tạo bản mới, ghi xong bản cũ hết hiệu lực', async () => {
    const crewId = await newCrew();
    const w1 = await newWorker('Công nhân Giả Một', crewId);
    const body = briefingBody('2026-11-20', [{ congNhanId: w1 }], { toDoiIds: [crewId], hangMucId: wbsId, gioBatDau: '06:45' });
    const first = await call('post', foreman, `/du-an/${projectId}/an-toan/hop-dau-ca`, body, 201);
    expect(first).toMatchObject({ trangThai: 'NHAP', daCo: false, nguoiChuTriId: foreman.id, thoiLuongPhut: 15, conHieuLuc: true });
    expect(first.so).toMatch(/^HAT-\d{4}$/);
    expect(first.chuDe[0]).toMatchObject({ id: topicId, tieuDe: 'Làm việc trên cao (giả lập)' });
    const again = await call('post', foreman, `/du-an/${projectId}/an-toan/hop-dau-ca`, body, 201);
    expect(again).toMatchObject({ id: first.id, daCo: true });
    expect(await t.prisma.safetyBriefing.count({ where: { syncKey: body.khoaDongBo } })).toBe(1);
    // Khóa của người khác: không trả nội dung.
    await call('post', engineer, `/du-an/${projectId}/an-toan/hop-dau-ca`, body, 409);

    // Nháp: người lập sửa được; người khác không.
    await call('put', engineer, `/an-toan/hop-dau-ca/${first.id}`, { nguoiDu: [{ congNhanId: w1 }] }, 403);
    const edited = await call('put', foreman, `/an-toan/hop-dau-ca/${first.id}`, { toDoiIds: [crewId], chuDeIds: [topicId], thoiLuongPhut: 20, nguoiDu: [{ congNhanId: w1, veSom: true }] }, 200);
    expect(edited).toMatchObject({ thoiLuongPhut: 20, nguoiDu: [{ congNhanId: w1, veSom: true, loai: 'CONG_NHAN', hoTen: 'Công nhân Giả Một' }] });

    const recorded = await call('post', foreman, `/an-toan/hop-dau-ca/${first.id}/ghi`, {}, 201);
    expect(recorded).toMatchObject({ trangThai: 'DA_GHI', tinhLaDaHop: true, suaDuoc: false });
    const locked = await call('put', foreman, `/an-toan/hop-dau-ca/${first.id}`, { nguoiDu: [{ congNhanId: w1 }] }, 409);
    expect(locked.message).toMatch(/đính chính/);

    // Đính chính: bản mới cùng ngày, ca, trỏ về bản cũ, phải có lý do.
    await call('post', foreman, `/an-toan/hop-dau-ca/${first.id}/dinh-chinh`, { khoaDongBo: uniq('khoa-dc'), lyDo: ' ', nguoiDu: [] }, 400);
    const w2 = await newWorker('Công nhân Giả Hai', crewId);
    const fix = await call('post', foreman, `/an-toan/hop-dau-ca/${first.id}/dinh-chinh`, { khoaDongBo: uniq('khoa-dc'), lyDo: 'Thiếu một người dự (giả lập)', thoiLuongPhut: 20, nguoiDu: [{ congNhanId: w1 }, { congNhanId: w2 }] }, 201);
    expect(fix).toMatchObject({ trangThai: 'NHAP', dinhChinhChoId: first.id, lyDoDinhChinh: 'Thiếu một người dự (giả lập)', ngay: '2026-11-20' });
    expect(fix.id).not.toBe(first.id);
    await call('post', foreman, `/an-toan/hop-dau-ca/${first.id}/dinh-chinh`, { khoaDongBo: uniq('khoa-dc'), lyDo: 'Lần hai', nguoiDu: [{ congNhanId: w1 }] }, 409);
    // Bản cũ vẫn hiệu lực cho đến khi bản đính chính được ghi.
    expect((await call('get', chief, `/an-toan/hop-dau-ca/${first.id}`, undefined, 200)).conHieuLuc).toBe(true);
    await call('post', foreman, `/an-toan/hop-dau-ca/${fix.id}/ghi`, {}, 201);
    const oldView = await call('get', chief, `/an-toan/hop-dau-ca/${first.id}`, undefined, 200);
    expect(oldView).toMatchObject({ conHieuLuc: false, tinhLaDaHop: false, trangThai: 'DA_GHI', nguoiDu: [{ congNhanId: w1, veSom: true }] });
    expect(oldView.dinhChinhBoi).toEqual([expect.objectContaining({ id: fix.id, trangThai: 'DA_GHI' })]);
    await call('post', foreman, `/an-toan/hop-dau-ca/${first.id}/dinh-chinh`, { khoaDongBo: uniq('khoa-dc'), lyDo: 'Bản đã bị thay', nguoiDu: [{ congNhanId: w1 }] }, 409);
  });

  it('TC M23 số 1 — người dự đúng một chủ thể (máy chủ và ràng buộc CSDL); khách chỉ họ tên + đơn vị, gửi số giấy tờ bị từ chối', async () => {
    const w = await newWorker('Công nhân Giả Ba');
    const both = await call('post', engineer, `/du-an/${projectId}/an-toan/hop-dau-ca`, briefingBody('2026-11-21', [{ congNhanId: w, nguoiDungId: engineer.id }]), 400);
    expect(JSON.stringify(both)).toMatch(/đúng một trong: công nhân, nhân viên, người dùng hoặc khách/);
    await call('post', engineer, `/du-an/${projectId}/an-toan/hop-dau-ca`, briefingBody('2026-11-21', [{ ghiChu: 'không có ai' }]), 400);
    await call('post', engineer, `/du-an/${projectId}/an-toan/hop-dau-ca`, briefingBody('2026-11-21', [{ khach: { hoTen: 'Khách giả lập', donVi: 'Tư vấn giả lập', soGiayTo: '000000000' } }]), 400);
    await call('post', engineer, `/du-an/${projectId}/an-toan/hop-dau-ca`, briefingBody('2026-11-21', [{ khach: { hoTen: 'Khách giả lập' }, soCanCuoc: '000000000' }]), 400);
    await call('post', engineer, `/du-an/${projectId}/an-toan/hop-dau-ca`, briefingBody('2026-11-21', [{ congNhanId: w }, { congNhanId: w }]), 400);

    const ok = await call(
      'post', engineer, `/du-an/${projectId}/an-toan/hop-dau-ca`,
      briefingBody('2026-11-21', [{ congNhanId: w }, { nguoiDungId: chief.id }, { khach: { hoTen: 'Khách giả lập', donVi: 'Tư vấn giám sát giả lập' }, cachXacNhan: 'KY_TREN_MAY' }], { ghiLuon: true }),
      201,
    );
    expect(ok.trangThai).toBe('DA_GHI');
    expect(ok.nguoiDu.map((a: { loai: string }) => a.loai)).toEqual(['CONG_NHAN', 'NGUOI_DUNG', 'KHACH']);
    expect(ok.nguoiDu[2]).toMatchObject({ hoTen: 'Khách giả lập', donVi: 'Tư vấn giám sát giả lập', cachXacNhan: 'KY_TREN_MAY', choChuKy: true });
    expect(ok.nguoiDu[2]).not.toHaveProperty('soGiayTo');

    // Ràng buộc CSDL: hai chủ thể hoặc không chủ thể đều bị từ chối, kể cả ghi thẳng.
    await expect(t.prisma.safetyBriefingAttendee.create({ data: { projectId, briefingId: ok.id, workerId: w, userId: engineer.id } })).rejects.toThrow();
    await expect(t.prisma.safetyBriefingAttendee.create({ data: { projectId, briefingId: ok.id } })).rejects.toThrow();
    await expect(t.prisma.safetyBriefingAttendee.create({ data: { projectId, briefingId: ok.id, workerId: w, guestOrg: 'Đơn vị không có khách' } })).rejects.toThrow();

    // Ảnh chữ ký gửi sau (hàng đợi khi mất mạng): tệp phải thuộc buổi họp; người không ký trên máy không gắn được; không thay chữ ký đã có.
    const guestRow = ok.nguoiDu[2];
    const fileOf = async (entityType: string, entityId: string) =>
      (await t.prisma.attachment.create({ data: { projectId, entityType, entityId, fileName: 'chu-ky.png', mimeType: 'image/png', size: 10, sha256: uniq('sha'), storageKey: uniq('key'), uploadedById: engineer.id } })).id;
    const foreign = await fileOf('SafetyDocument', wbsId);
    await call('post', engineer, `/an-toan/hop-dau-ca/${ok.id}/chu-ky`, { nguoiDuId: guestRow.id, tepId: foreign }, 400);
    const sig = await fileOf('SafetyBriefing', ok.id);
    await call('post', engineer, `/an-toan/hop-dau-ca/${ok.id}/chu-ky`, { nguoiDuId: ok.nguoiDu[0].id, tepId: sig }, 409);
    const signed = await call('post', engineer, `/an-toan/hop-dau-ca/${ok.id}/chu-ky`, { nguoiDuId: guestRow.id, tepId: sig }, 201);
    expect(signed.nguoiDu[2]).toMatchObject({ chuKyTepId: sig, choChuKy: false });
    await call('post', engineer, `/an-toan/hop-dau-ca/${ok.id}/chu-ky`, { nguoiDuId: guestRow.id, tepId: sig }, 201); // gửi lại: không đổi
    await call('post', engineer, `/an-toan/hop-dau-ca/${ok.id}/chu-ky`, { nguoiDuId: guestRow.id, tepId: await fileOf('SafetyBriefing', ok.id) }, 409);
  });

  it('quyền và phạm vi: kế toán xem được nhưng không lập; người dự án khác không thấy; ngày chưa đến bị từ chối; buổi rỗng không ghi được', async () => {
    const w = await newWorker('Công nhân Giả Bốn');
    await call('post', accountant, `/du-an/${projectId}/an-toan/hop-dau-ca`, briefingBody('2026-11-22', [{ congNhanId: w }]), 403);
    await call('post', engineer, `/du-an/${projectId}/an-toan/hop-dau-ca`, briefingBody('2099-01-01', [{ congNhanId: w }]), 400);
    const b = await call('post', engineer, `/du-an/${projectId}/an-toan/hop-dau-ca`, briefingBody('2026-11-22', [{ congNhanId: w }]), 201);
    expect((await call('get', accountant, `/du-an/${projectId}/an-toan/hop-dau-ca`, undefined, 200)).some((x: { id: string }) => x.id === b.id)).toBe(true);
    await call('get', outsider, `/an-toan/hop-dau-ca/${b.id}`, undefined, 404);
    await call('get', outsider, `/du-an/${projectId}/an-toan/hop-dau-ca`, undefined, 404);
    await call('post', engineer, `/an-toan/hop-dau-ca/${b.id}/ghi`, {}, 201);
    // Buổi rỗng không ghi được.
    const empty = await call('post', engineer, `/du-an/${projectId}/an-toan/hop-dau-ca`, briefingBody('2026-11-22', []), 201);
    expect((await call('post', engineer, `/an-toan/hop-dau-ca/${empty.id}/ghi`, {}, 400)).message).toMatch(/chưa có người dự/);

  });

  it('TC M23 số 2 — điền sẵn: công nhân CO_MAT của thẻ cùng ngày, ca; tổ chưa có thẻ thì người được điều động; cảnh báo chưa họp không chặn duyệt thẻ', async () => {
    const day = '2026-11-24';
    const crewA = await newCrew();
    const crewB = await newCrew();
    const crewC = await newCrew();
    const a1 = await newWorker('Thợ Giả A1', crewA);
    const a2 = await newWorker('Thợ Giả A2', crewA);
    const b1 = await newWorker('Thợ Giả B1', crewB);
    const b2 = await newWorker('Thợ Giả B2', crewB);
    const c1 = await newWorker('Thợ Giả C1', crewC);
    // Tổ A có thẻ chấm công: a1 có mặt, a2 vắng.
    const sheet = await call('post', engineer, `/du-an/${projectId}/cham-cong`, sheetBody(crewA, day, [{ id: a1, coMat: 'CO_MAT' }, { id: a2, coMat: 'VANG_CO_PHEP' }]), 201);
    // Tổ B chưa có thẻ, được điều động về dự án (đã xác nhận); tổ C không được điều động.
    await t.prisma.resourceAssignment.create({ data: { projectId, kind: 'TO_DOI', crewId: crewB, fromDate: new Date('2026-11-01T00:00:00Z'), toDate: null, status: 'XAC_NHAN' } });
    await t.prisma.resourceAssignment.create({ data: { projectId: otherProjectId, kind: 'TO_DOI', crewId: crewC, fromDate: new Date('2026-11-01T00:00:00Z'), status: 'XAC_NHAN' } });

    await call('get', accountant, `/du-an/${projectId}/an-toan/hop-dau-ca/dien-san?ngay=${day}&ca=CA_NGAY&toDoiIds=${crewA}`, undefined, 403);
    const pre = await call('get', foreman, `/du-an/${projectId}/an-toan/hop-dau-ca/dien-san?ngay=${day}&ca=CA_NGAY&toDoiIds=${crewA},${crewB},${crewC}`, undefined, 200);
    // Thứ tự tổ đội theo mã tổ (mã giả lập ngẫu nhiên) nên so theo từng tổ, không theo vị trí.
    const crewRow = (id: string) => pre.toDoi.find((c: { id: string }) => c.id === id);
    expect(pre.toDoi).toHaveLength(3);
    expect(crewRow(crewA)).toMatchObject({ nguon: 'CHAM_CONG', theChamCongId: sheet.id });
    expect([crewRow(crewB).nguon, crewRow(crewC).nguon]).toEqual(['DIEU_DONG', 'DIEU_DONG']);
    expect(pre.nguoiDu[0]).toMatchObject({ congNhanId: a1, nguon: 'CHAM_CONG', toDoiId: crewA });
    expect(pre.nguoiDu.slice(1).map((p: { congNhanId: string; nguon: string }) => `${p.congNhanId}:${p.nguon}`).sort()).toEqual([`${b1}:DIEU_DONG`, `${b2}:DIEU_DONG`].sort());
    expect(pre.nguoiDu).toHaveLength(3);
    expect(pre.nguoiDu.some((p: { congNhanId: string }) => p.congNhanId === c1 || p.congNhanId === a2)).toBe(false);
    expect(pre.nguoiDu[0].daPhoBienNoiQuy).toBe(false);

    // Dự án đã dùng họp đầu ca (có buổi đã ghi ở các bài trên). Thẻ đã gửi, a1 chưa dự họp → cảnh báo, vẫn duyệt được.
    await call('post', engineer, `/cham-cong/${sheet.id}/gui-duyet`, {}, 201);
    const approved = await call('post', chief, `/cham-cong/${sheet.id}/duyet`, {}, 201);
    expect(approved.trangThai).toBe('DA_DUYET');
    expect(approved.canhBao).toEqual(expect.arrayContaining([
      'Thợ Giả A1 có mặt nhưng chưa dự họp an toàn đầu ca ngày 24/11/2026 (chỉ cảnh báo).',
      'Thợ Giả A1 chưa được phổ biến nội quy công trường của dự án (người mới — chỉ cảnh báo).',
    ]));
    const missing = await call('get', chief, `/du-an/${projectId}/an-toan/hop-dau-ca/chua-hop?ngay=${day}`, undefined, 200);
    expect(missing).toMatchObject({ batCanhBao: true, congNhan: [{ congNhanId: a1, hoTen: 'Thợ Giả A1', toDoiId: crewA, theChamCongId: sheet.id }] });

    // Buổi họp đã ghi có a1, có phổ biến nội quy → hết cả hai cảnh báo; buổi nháp không tính.
    const draft = await call('post', foreman, `/du-an/${projectId}/an-toan/hop-dau-ca`, briefingBody(day, [{ congNhanId: a1 }], { toDoiIds: [crewA], coPhoBienNoiQuy: true }), 201);
    expect((await call('get', chief, `/du-an/${projectId}/an-toan/hop-dau-ca/chua-hop?ngay=${day}`, undefined, 200)).congNhan).toHaveLength(1);
    await call('post', foreman, `/an-toan/hop-dau-ca/${draft.id}/ghi`, {}, 201);
    expect((await call('get', chief, `/du-an/${projectId}/an-toan/hop-dau-ca/chua-hop?ngay=${day}`, undefined, 200)).congNhan).toEqual([]);
    const after = await call('get', chief, `/cham-cong/${sheet.id}`, undefined, 200);
    expect(after.canhBao.some((s: string) => s.includes('Thợ Giả A1'))).toBe(false);
    const pre2 = await call('get', foreman, `/du-an/${projectId}/an-toan/hop-dau-ca/dien-san?ngay=${day}&ca=CA_NGAY&toDoiIds=${crewA}`, undefined, 200);
    expect(pre2.nguoiDu[0]).toMatchObject({ congNhanId: a1, daPhoBienNoiQuy: true });

  });

  it('dự án chưa dùng họp đầu ca: thẻ chấm công không có cảnh báo họp (không báo tràn lan)', async () => {
    const crew = await newCrew();
    const w = await newWorker('Thợ Giả Dự Án Khác', crew);
    const otherEngineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProjectId }]);
    const otherWbs = (await t.prisma.wbsNode.create({ data: { projectId: otherProjectId, code: uniq('HM'), name: 'Mố M1 giả lập', kind: 'TRU' } })).id;
    const body = sheetBody(crew, '2026-11-25', [{ id: w, coMat: 'CO_MAT' }]);
    body.phanBo[0].hangMucId = otherWbs;
    const sheet = await call('post', otherEngineer, `/du-an/${otherProjectId}/cham-cong`, body, 201);
    expect(sheet.canhBao.some((s: string) => /họp an toàn|nội quy/.test(s))).toBe(false);
  });
});
