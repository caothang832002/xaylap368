// M13-8 (docs/49 mục 3.4, 4.10; kiểm thử bắt buộc 11): điều động máy, tổ đội, công nhân — trùng lịch một máy hai dự án thì cảnh báo,
// không chuyển được XAC_NHAN; khối "sắp về – sắp đi" của dự án chỉ hiện điều động liên quan dự án đó trong 14 ngày; nơi máy đang ở tính
// đúng theo ngày. Kèm: thông báo chỉ huy trưởng hai dự án khi xác nhận, quyền, che chi phí vận chuyển, cảnh báo "không được điều động"
// trên thẻ chấm công (phần còn lại của kiểm thử 6). Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assignmentTransitionProblem, conflictsOf, locationAt, rangesOverlap, upcomingMovements, type AssignmentLike } from '../../app/server/src/machines/dispatch-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const a = (id: string, projectId: string, from: string, to: string | null, status: AssignmentLike['status'] = 'XAC_NHAN', targetId = 'm1'): AssignmentLike => ({ id, projectId, kind: 'MAY', targetId, fromDate: d(from), toDate: to ? d(to) : null, status });

describe('M13-8: hàm thuần điều động', () => {
  it('chồng ngày tính cả hai đầu, đến ngày trống là mở; trùng lịch chỉ cùng đối tượng, bỏ hủy và kết thúc', () => {
    expect(rangesOverlap(a('x', 'p', '2026-12-01', '2026-12-10'), a('y', 'p', '2026-12-10', '2026-12-20'))).toBe(true);
    expect(rangesOverlap(a('x', 'p', '2026-12-01', '2026-12-09'), a('y', 'p', '2026-12-10', null))).toBe(false);
    expect(rangesOverlap(a('x', 'p', '2026-12-01', null), a('y', 'p', '2027-06-01', '2027-06-02'))).toBe(true);
    const others = [a('b', 'p2', '2026-12-05', '2026-12-20'), a('c', 'p2', '2026-12-05', null, 'HUY'), a('e', 'p3', '2026-12-01', '2026-12-31', 'KET_THUC'), a('f', 'p2', '2026-12-05', null, 'XAC_NHAN', 'm2'), a('a', 'p1', '2026-12-01', '2026-12-10')];
    expect(conflictsOf(a('a', 'p1', '2026-12-01', '2026-12-10'), others).map((x) => x.id)).toEqual(['b']);
  });

  it('nơi đang ở theo ngày chỉ tính điều động đã xác nhận hoặc đang ở; luồng trạng thái', () => {
    const list = [a('a', 'p1', '2026-12-01', '2026-12-04'), a('b', 'p2', '2026-12-05', null, 'DANG_O'), a('c', 'p3', '2026-12-01', '2026-12-31', 'KE_HOACH')];
    expect([locationAt(list, d('2026-11-30')), locationAt(list, d('2026-12-04')), locationAt(list, d('2026-12-05')), locationAt(list, d('2027-03-01'))]).toEqual([null, 'p1', 'p2', 'p2']);
    expect(assignmentTransitionProblem('KE_HOACH', 'XAC_NHAN')).toBeNull();
    expect(assignmentTransitionProblem('DANG_O', 'KE_HOACH')).toBe('Không chuyển được điều động từ "Đang ở" sang "Kế hoạch".');
    expect(assignmentTransitionProblem('HUY', 'XAC_NHAN')).not.toBeNull();
  });

  it('bài 11: sắp về – sắp đi trong 14 ngày chỉ điều động liên quan dự án; hết hạn rồi sang dự án khác ngày kế tiếp chỉ một dòng', () => {
    const list = [
      a('a', 'p1', '2026-11-01', '2026-12-04'), // máy m1 ở p1 đến 04/12
      a('b', 'p2', '2026-12-05', null), // rồi sang p2 từ 05/12
      a('c', 'p1', '2026-12-08', '2026-12-31', 'KE_HOACH', 'm3'), // m3 sắp về p1
      a('d', 'p1', '2026-12-20', null, 'XAC_NHAN', 'm4'), // ngoài 14 ngày
      a('e', 'p3', '2026-12-02', null, 'XAC_NHAN', 'm5'), // không liên quan p1
      a('f', 'p1', '2026-12-03', null, 'HUY', 'm6'), // đã hủy
    ];
    const p1 = upcomingMovements(list, 'p1', d('2026-11-28'), 14).map((m) => [m.huong, m.assignment.id, m.ngay.toISOString().slice(0, 10)]);
    expect(p1).toEqual([['DI', 'b', '2026-12-05'], ['DEN', 'c', '2026-12-08']]);
    expect(upcomingMovements(list, 'p2', d('2026-11-28'), 14).map((m) => [m.huong, m.assignment.id])).toEqual([['DEN', 'b']]);
    expect(upcomingMovements(list, 'p1', d('2026-12-10'), 14).map((m) => m.assignment.id)).toEqual(['d']);
  });
});

describe.skipIf(!hasDatabase)('M13-8: điều động qua API (PostgreSQL)', () => {
  let t: TestApp;
  let p1: string;
  let p2: string;
  let equipmentDept: TestUser;
  let board: TestUser;
  let chief1: TestUser;
  let chief2: TestUser;
  let engineer1: TestUser;
  let outsider: TestUser;

  const call = async (method: 'post' | 'patch' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const machine = async () => call('post', equipmentDept, '/may', { ma: uniq('MDD'), ten: 'Máy đào điều động giả lập', loaiMay: 'Máy đào', soHuu: 'CUA_368' }, 201);
  const notices = async (user: TestUser) => t.prisma.reminderNotification.findMany({ where: { userId: user.id, key: { startsWith: 'DIEU_DONG:' } } });

  beforeAll(async () => {
    t = await createTestApp();
    p1 = await createProject(t.prisma, 'Dự án giả lập đi (điều động)');
    p2 = await createProject(t.prisma, 'Dự án giả lập đến (điều động)');
    equipmentDept = await createUser(t.prisma, [{ role: 'PHONG_THIET_BI', projectId: null }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    chief1 = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: p1 }]);
    chief2 = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: p2 }]);
    engineer1 = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: p1 }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: await createProject(t.prisma, 'Dự án khác giả lập (điều động)') }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('bài 11: trùng lịch một máy hai dự án thì cảnh báo, không xác nhận được; hết trùng thì xác nhận, chỉ huy trưởng hai dự án nhận thông báo; nơi máy ở theo ngày', async () => {
    const m = await machine();
    const first = await call('post', equipmentDept, '/dieu-dong', { loai: 'MAY', mayId: m.id, duAnId: p1, tuNgay: '2026-12-01', denNgay: '2026-12-10', trangThai: 'XAC_NHAN', ghiChu: 'Về làm mố M1' }, 201);
    expect(first).toMatchObject({ trangThai: 'XAC_NHAN', trungLich: [], tenDoiTuong: `${m.ma} – Máy đào điều động giả lập` });
    // Lập điều động thứ hai chồng ngày: chỉ lưu được ở kế hoạch, kèm cảnh báo trùng.
    await call('post', equipmentDept, '/dieu-dong', { loai: 'MAY', mayId: m.id, duAnId: p2, tuNgay: '2026-12-05', trangThai: 'XAC_NHAN' }, 409);
    const second = await call('post', equipmentDept, '/dieu-dong', { loai: 'MAY', mayId: m.id, duAnId: p2, tuNgay: '2026-12-05', denNgay: '2026-12-20' }, 201);
    expect(second.trungLich).toEqual([expect.objectContaining({ dieuDongId: first.id, tuNgay: '2026-12-01', denNgay: '2026-12-10', trangThai: 'XAC_NHAN' })]);
    // Chỉ huy trưởng dự án đến thấy điều động của mình, phần trùng ở dự án kia chỉ ghi "dự án khác".
    expect((await call('get', chief2, `/dieu-dong/${second.id}`, undefined, 200)).trungLich).toEqual([expect.objectContaining({ dieuDongId: null, duAn: 'dự án khác' })]);
    const refused = await call('post', equipmentDept, `/dieu-dong/${second.id}/chuyen`, { trangThai: 'XAC_NHAN' }, 409);
    expect(refused.message).toBe('Còn trùng lịch với điều động khác của cùng đối tượng nên chưa xác nhận được.');
    // Điều động đã xác nhận không sửa ngày thành trùng; kết thúc sớm điều động đầu (04/12) rồi xác nhận được điều động sau.
    await call('patch', equipmentDept, `/dieu-dong/${first.id}`, { denNgay: '2026-12-31' }, 409);
    expect(await call('post', equipmentDept, `/dieu-dong/${first.id}/chuyen`, { trangThai: 'KET_THUC', ngay: '2026-12-04' }, 201)).toMatchObject({ trangThai: 'KET_THUC', denNgay: '2026-12-04' });
    expect(await call('post', equipmentDept, `/dieu-dong/${second.id}/chuyen`, { trangThai: 'XAC_NHAN' }, 201)).toMatchObject({ trangThai: 'XAC_NHAN', trungLich: [] });
    // Nơi đang ở chỉ tính điều động XAC_NHAN/DANG_O (docs/49 mục 3.4): điều động đã kết thúc không còn giữ chỗ.
    const at = async (ngay: string, user: TestUser = board) => (await call('get', user, `/noi-o?ngay=${ngay}&loai=MAY`, undefined, 200)).noiO.find((x: { doiTuongId: string }) => x.doiTuongId === m.id)?.duAnId ?? null;
    expect([await at('2026-12-03'), await at('2026-12-05'), await at('2026-12-20'), await at('2026-12-21')]).toEqual([null, p2, p2, null]);
    expect(await at('2026-12-06', chief1)).toBeNull(); // chỉ huy trưởng dự án đi không thấy máy đang ở dự án khác
    // Thông báo: xác nhận lần đầu (không có dự án đi) báo dự án đến; lần sau báo cả hai (máy đã kết thúc ở p1 ngày 04/12).
    const code = async (id: string) => (await t.prisma.project.findUniqueOrThrow({ where: { id } })).code;
    const moved = `Máy ${m.ma} – Máy đào điều động giả lập được điều động từ dự án ${await code(p1)} về dự án ${await code(p2)} từ ngày 05/12/2026 đến 20/12/2026.`;
    expect((await notices(chief1)).filter((n) => [first.id, second.id].includes(n.entityId)).map((n) => n.message).sort()).toEqual(
      [`Máy ${m.ma} – Máy đào điều động giả lập được điều động về dự án ${await code(p1)} từ ngày 01/12/2026 đến 10/12/2026.`, moved].sort(),
    );
    const toChief2 = (await notices(chief2)).filter((n) => n.entityId === second.id);
    expect(toChief2.map((n) => n.message)).toEqual([moved]);
    expect((await notices(outsider)).length).toBe(0);
    expect(toChief2[0]).toMatchObject({ projectId: p2, kind: 'MAY_THI_CONG', channels: ['UNG_DUNG'] });
  });

  it('bài 11: khối sắp về – sắp đi của dự án trong 14 ngày; người không xem được dự án bị từ chối; máy đang ở theo điều động hôm nay hiện ở tổng quan máy', async () => {
    const m = await machine();
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    await call('post', equipmentDept, '/dieu-dong', { loai: 'MAY', mayId: m.id, duAnId: p1, tuNgay: today, denNgay: plus(3), trangThai: 'XAC_NHAN' }, 201);
    await call('post', equipmentDept, '/dieu-dong', { loai: 'MAY', mayId: m.id, duAnId: p2, tuNgay: plus(4), trangThai: 'XAC_NHAN', ghiChu: 'Ghi chú nội bộ dự án đến' }, 201);
    const far = await machine();
    await call('post', equipmentDept, '/dieu-dong', { loai: 'MAY', mayId: far.id, duAnId: p1, tuNgay: plus(20) }, 201);

    const mine1 = (await call('get', chief1, `/du-an/${p1}/sap-ve-sap-di`, undefined, 200)).muc.filter((x: { doiTuongId: string }) => x.doiTuongId === m.id || x.doiTuongId === far.id);
    expect(mine1).toEqual([
      expect.objectContaining({ huong: 'DEN', ngay: today, doiTuongId: m.id, duAnDen: null }),
      expect.objectContaining({ huong: 'DI', ngay: plus(4), doiTuongId: m.id, duAnDen: { id: null, ma: 'Dự án khác', ten: null }, ghiChu: null }),
    ]);
    const mine2 = (await call('get', chief2, `/du-an/${p2}/sap-ve-sap-di`, undefined, 200)).muc.filter((x: { doiTuongId: string }) => x.doiTuongId === m.id);
    expect(mine2).toEqual([expect.objectContaining({ huong: 'DEN', ngay: plus(4), ghiChu: 'Ghi chú nội bộ dự án đến' })]);
    await call('get', outsider, `/du-an/${p1}/sap-ve-sap-di`, undefined, 403);
    const overview = await call('get', equipmentDept, '/may-tong-quan', undefined, 200);
    expect(overview.may.find((x: { mayId: string }) => x.mayId === m.id).duAnDangO).toMatchObject({ id: p1 });
  });

  it('quyền và che: chỉ huy trưởng không điều động máy nhưng điều động được tổ của dự án mình; người ngoài không thấy; chi phí vận chuyển chỉ người xem được đơn giá', async () => {
    const m = await machine();
    await call('post', chief1, '/dieu-dong', { loai: 'MAY', mayId: m.id, duAnId: p1, tuNgay: '2026-12-01' }, 403);
    await call('post', equipmentDept, '/dieu-dong', { loai: 'MAY', mayId: m.id, duAnId: p1, tuNgay: '2026-12-01', chiPhiVanChuyen: '5000000' }, 400);
    await call('post', equipmentDept, '/dieu-dong', { loai: 'MAY', toDoiId: m.id, duAnId: p1, tuNgay: '2026-12-01' }, 400);
    const paid = await call('post', board, '/dieu-dong', { loai: 'MAY', mayId: m.id, duAnId: p1, tuNgay: '2026-12-01', chiPhiVanChuyen: '5000000' }, 201);
    expect(paid).toMatchObject({ chiPhiVanChuyen: '5000000', duocXemTien: true });
    const seen = await call('get', chief1, `/dieu-dong/${paid.id}`, undefined, 200);
    expect(seen).toMatchObject({ chiPhiVanChuyen: null, duocXemTien: false });
    expect(JSON.stringify(seen)).not.toContain('5000000');
    await call('get', outsider, `/dieu-dong/${paid.id}`, undefined, 404);
    expect((await call('get', outsider, '/dieu-dong?tuNgay=2026-11-01&denNgay=2027-01-31', undefined, 200)).dieuDong.some((x: { id: string }) => x.id === paid.id)).toBe(false);
    const crew = await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ điều động giả lập', kind: 'CUA_368', costMode: 'THEO_CONG' } });
    await call('post', chief1, '/dieu-dong', { loai: 'TO_DOI', toDoiId: crew.id, duAnId: p2, tuNgay: '2026-12-01' }, 403); // không phải dự án của mình
    const crewMove = await call('post', chief1, '/dieu-dong', { loai: 'TO_DOI', toDoiId: crew.id, duAnId: p1, tuNgay: '2026-12-01', denNgay: '2026-11-30' }, 400);
    expect(crewMove.chiTiet).toContain('Đến ngày không được trước từ ngày.');
    const listed = (await call('get', board, `/dieu-dong?tuNgay=2026-12-01&denNgay=2026-12-31&loai=MAY&doiTuongId=${m.id}`, undefined, 200)).dieuDong;
    expect(listed.map((x: { id: string }) => x.id)).toEqual([paid.id]);
  });

  it('kiểm thử 6 (phần điều động): thẻ chấm công cảnh báo công nhân, máy đã dùng điều động mà không có điều động xác nhận về dự án ngày thẻ; đối tượng chưa từng điều động không bị báo', async () => {
    const wbsId = (await t.prisma.wbsNode.create({ data: { projectId: p1, code: uniq('HM'), name: 'Hạng mục giả lập (điều động)', kind: 'TRU' } })).id;
    const crew = await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ chấm công giả lập (điều động)', kind: 'CUA_368', costMode: 'THEO_CONG' } });
    const away = await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân điều đi giả lập', trade: 'Thợ sắt', kind: 'BIEN_CHE', crewId: crew.id } });
    const plain = await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân chưa điều động giả lập', trade: 'Thợ sắt', kind: 'BIEN_CHE', crewId: crew.id } });
    const managed = await machine();
    const free = await machine();
    await call('post', chief2, '/dieu-dong', { loai: 'CONG_NHAN', congNhanId: away.id, duAnId: p2, tuNgay: '2026-11-01', trangThai: 'XAC_NHAN' }, 201);
    await call('post', equipmentDept, '/dieu-dong', { loai: 'MAY', mayId: managed.id, duAnId: p2, tuNgay: '2026-11-01', trangThai: 'XAC_NHAN' }, 201);
    const sheet = await call('post', engineer1, `/du-an/${p1}/cham-cong`, {
      khoaDongBo: uniq('khoa'), ngay: '2026-11-20', ca: 'CA_NGAY', toDoiId: crew.id,
      congNhan: [{ congNhanId: away.id, coMat: 'CO_MAT', phutThuong: 480 }, { congNhanId: plain.id, coMat: 'CO_MAT', phutThuong: 480 }],
      phanBo: [{ congNhanId: away.id, hangMucId: wbsId, phutThuong: 480 }, { congNhanId: plain.id, hangMucId: wbsId, phutThuong: 480 }],
      may: [{ mayId: managed.id, hangMucId: wbsId, phutChay: 60 }, { mayId: free.id, hangMucId: wbsId, phutChay: 60 }],
    }, 201);
    const warnings = (await call('get', engineer1, `/cham-cong/${sheet.id}`, undefined, 200)).canhBao as string[];
    expect(warnings).toContain('Công nhân điều đi giả lập không có điều động đã xác nhận về dự án này ngày 20/11/2026.');
    expect(warnings).toContain(`Máy ${managed.ma} không có điều động đã xác nhận về dự án này ngày 20/11/2026.`);
    expect(warnings.join(' ')).not.toContain('Công nhân chưa điều động giả lập');
    expect(warnings.join(' ')).not.toContain(free.ma);
    // Cả tổ được điều động về p1 thì người trong tổ không bị báo nữa.
    await call('post', chief1, '/dieu-dong', { loai: 'TO_DOI', toDoiId: crew.id, duAnId: p1, tuNgay: '2026-11-15', trangThai: 'XAC_NHAN' }, 201);
    const after = (await call('get', engineer1, `/cham-cong/${sheet.id}`, undefined, 200)).canhBao as string[];
    expect(after.join(' ')).not.toContain('Công nhân điều đi giả lập');
  });
});
