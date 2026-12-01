// M20-6e (docs/53 mục 4.6; kiểm thử M20 số 11 phần duyệt): bộ luồng duyệt M14 có loại người duyệt "trưởng đơn vị của nhân viên"; bộ cá nhân
// của nhân viên thường mở phiên M14 (ủy quyền, nhiều cấp, Chờ tôi duyệt) thay cho nhánh kiểm riêng ở phân hệ KPI. Dữ liệu giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conditionMatches, holdsLevel, levelHolders, policyProblems, remainingApprovers, selectTier, type DocValues, type LevelSpec } from '../../app/server/src/approvals/approval-calc.js';
import { defaultPolicy } from '../../app/server/src/approvals/approval-doc-types.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const values = (extra: Partial<DocValues> = {}): DocValues => ({ amount: null, contractValue: null, days: null, fundingSource: null, unitId: null, ...extra });

describe('M20-6e: hàm thuần — cấp "trưởng đơn vị của nhân viên"', () => {
  const head: LevelSpec = { cap: 1, vaiTro: [], phamVi: 'TOAN_CONG_TY', cach: 'MOT_NGUOI', soGioNhac: 24, nguoiDuyet: 'TRUONG_DON_VI_NHAN_VIEN', nguoiCuThe: ['truong'] };
  const board: LevelSpec = { cap: 2, vaiTro: ['BAN_GIAM_DOC'], phamVi: 'TOAN_CONG_TY', cach: 'MOT_NGUOI', soGioNhac: 24 };
  const roles = [{ userId: 'giam-doc', role: 'BAN_GIAM_DOC' as const, projectId: null }, { userId: 'truong', role: 'PHAP_CHE' as const, projectId: null }];

  it('điều kiện NHAN_VIEN_THUONG chỉ đúng khi chứng từ nói về nhân viên thường có trưởng đơn vị (thiếu giá trị thì sai)', () => {
    expect(conditionMatches({ loai: 'NHAN_VIEN_THUONG' }, values({ nhanVienThuong: true }))).toBe(true);
    expect(conditionMatches({ loai: 'NHAN_VIEN_THUONG' }, values({ nhanVienThuong: false }))).toBe(false);
    expect(conditionMatches({ loai: 'NHAN_VIEN_THUONG' }, values())).toBe(false);
  });

  it('bảng mặc định loại KPI: nhân viên thường → trưởng đơn vị; còn lại (bộ dự án, đơn vị, trưởng đơn vị, chỉ huy trưởng) giữ ban giám đốc', () => {
    const policy = defaultPolicy('KPI');
    expect(policyProblems(policy.bac)).toEqual([]);
    expect(selectTier(policy.bac, values({ nhanVienThuong: true }))!.cap).toEqual([expect.objectContaining({ cap: 1, nguoiDuyet: 'TRUONG_DON_VI_NHAN_VIEN', vaiTro: [] })]);
    expect(selectTier(policy.bac, values({ nhanVienThuong: false }))!.cap).toEqual([expect.objectContaining({ cap: 1, vaiTro: ['BAN_GIAM_DOC'], phamVi: 'TOAN_CONG_TY' })]);
    expect(selectTier(policy.bac, values())!.cap[0]!.vaiTro).toEqual(['BAN_GIAM_DOC']);
  });

  it('người giữ cấp là đúng người đã chụp lúc trình, không xét vai trò; hai cấp (trưởng đơn vị rồi ban giám đốc) chạy như cấp thường', () => {
    expect(holdsLevel(head, 'truong', null, roles)).toBe(true);
    expect(holdsLevel(head, 'giam-doc', null, roles)).toBe(false);
    expect(levelHolders(head, null, roles)).toEqual(['truong']);
    expect(levelHolders({ ...head, nguoiCuThe: [] }, null, roles)).toEqual([]);
    expect(levelHolders(board, null, roles)).toEqual(['giam-doc']);
    // Trưởng đơn vị duyệt cấp 1 → cấp 1 xong; cấp 2 còn ban giám đốc; trưởng đơn vị không duyệt tiếp cấp 2 (một người không duyệt hai cấp).
    const steps = [{ level: 1, decision: 'DUYET' as const, userId: 'truong', onBehalfOfId: null }];
    expect(remainingApprovers(head, null, roles, steps, new Set())).toEqual([]);
    expect(remainingApprovers(board, null, roles, steps, new Set())).toEqual(['giam-doc']);
    // Trưởng đơn vị bị loại (người lập, người trình) thì cấp không còn ai.
    expect(remainingApprovers(head, null, roles, [], new Set(['truong']))).toEqual([]);
  });

  it('cấp theo vai trò vẫn phải có vai trò; cấp trưởng đơn vị của nhân viên thì không cần', () => {
    expect(policyProblems([{ bac: 1, dieuKien: [], cap: [{ ...board, vaiTro: [] }] }])).toEqual([expect.stringContaining('ít nhất một vai trò')]);
    expect(policyProblems([{ bac: 1, dieuKien: [], cap: [head, board] }])).toEqual([]);
  });
});

describe.skipIf(!hasDatabase)('M20-6e: bộ cá nhân duyệt qua phiên M14 (PostgreSQL)', () => {
  let t: TestApp;
  let staff: TestUser;
  let staff2: TestUser;
  let mid: TestUser;
  let head: TestUser;
  let parentHead: TestUser;
  let retired: TestUser;
  let deleg: TestUser;
  let hr: TestUser;
  let board: TestUser;
  let admin: TestUser;
  const ids: Record<string, string> = {};
  const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
  const PERIOD = { loaiKy: 'THANG', tuNgay: '2026-09-01', denNgay: '2026-09-30' };

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);

  /** Lập bộ cá nhân một dòng tự động rồi chốt kỳ (phòng nhân sự làm). */
  const closedCard = async (employeeId: string) => {
    const created = await post(hr, '/chi-tieu/bo', { doiTuong: 'CA_NHAN', nhanVienId: employeeId, ...PERIOD });
    await put(hr, `/chi-tieu/bo/${created.id}/dong`, { dong: [{ maChiTieu: 'VIEC_HOAN_THANH_KY', trongSoPhanVan: 10000, bac: [{ nguong: '0', diem: '10' }] }] });
    await post(hr, `/chi-tieu/bo/${created.id}/theo-doi`);
    return post(hr, `/chi-tieu/bo/${created.id}/chot`);
  };

  beforeAll(async () => {
    t = await createTestApp();
    [staff, staff2, mid, deleg] = await Promise.all([createUser(t.prisma, []), createUser(t.prisma, []), createUser(t.prisma, []), createUser(t.prisma, [])]);
    [head, parentHead, retired] = await Promise.all([1, 2, 3].map(() => createUser(t.prisma, [{ role: 'PHAP_CHE', projectId: null }])));
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const unit = (name: string, parentId: string | null = null) => t.prisma.orgUnit.create({ data: { code: uniq('DV'), name, type: 'PHONG', parentId, validFrom: day('2026-01-01') } });
    const emp = (userId: string, orgUnitId: string, extra: object = {}) => t.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Nhân viên giả lập 6e', orgUnitId, userId, ...extra } });
    const parent = await unit('Khối giả lập 6e');
    const child = await unit('Phòng giả lập 6e', parent.id);
    const child2 = await unit('Tổ giả lập 6e', parent.id);
    ids.parentHeadEmp = (await emp(parentHead.id, parent.id)).id;
    ids.midEmp = (await emp(mid.id, parent.id)).id;
    ids.headEmp = (await emp(head.id, child.id, { managerId: ids.parentHeadEmp })).id;
    ids.retiredEmp = (await emp(retired.id, child2.id, { status: 'DA_NGHI' })).id;
    await t.prisma.orgUnit.update({ where: { id: parent.id }, data: { headEmployeeId: ids.parentHeadEmp } });
    await t.prisma.orgUnit.update({ where: { id: child.id }, data: { headEmployeeId: ids.headEmp } });
    await t.prisma.orgUnit.update({ where: { id: child2.id }, data: { headEmployeeId: ids.retiredEmp } });
    ids.staffEmp = (await emp(staff.id, child.id, { managerId: ids.midEmp })).id;
    ids.staff2Emp = (await emp(staff2.id, child2.id, { managerId: ids.midEmp })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('kiểm thử M20 số 11 (phần duyệt): phiên M14 cấp trưởng đơn vị, Chờ tôi duyệt, ủy quyền, ban giám đốc không duyệt thay được', async () => {
    const closed = await closedCard(ids.staffEmp);
    ids.card = closed.id;
    expect(closed).toMatchObject({ trangThai: 'CHO_DUYET', cachDuyet: 'TRUONG_DON_VI', nguoiDuyetTheoQuyTac: { id: head.id } });
    const session = await t.prisma.approvalRequest.findFirstOrThrow({ where: { docType: 'KPI', docId: ids.card, status: 'DANG_DUYET' } });
    // Người trình ghi trên phiên là nhân viên được đánh giá (người chốt là phòng nhân sự, không bị loại).
    expect(session).toMatchObject({ tierSeq: 1, submittedById: staff.id, creatorId: staff.id, projectId: null });
    expect(session.levels).toEqual([expect.objectContaining({ nguoiDuyet: 'TRUONG_DON_VI_NHAN_VIEN', nguoiCuThe: [head.id] })]);
    expect(session.values).toMatchObject({ nhanVienId: ids.staffEmp, nhanVienThuong: true });

    // Hộp Chờ tôi duyệt: trưởng đơn vị thấy; ban giám đốc không.
    expect((await get(head, '/cho-toi-duyet?loai=KPI')).muc).toEqual(expect.arrayContaining([expect.objectContaining({ chungTuId: ids.card, cuaToi: true, cap: 1, tongCap: 1 })]));
    expect((await get(board, '/cho-toi-duyet?loai=KPI')).muc.filter((m: { chungTuId: string }) => m.chungTuId === ids.card)).toEqual([]);

    // Trưởng đơn vị (không có vai trò duyệt, không có UY_QUYEN_LAP) ủy quyền phần duyệt KPI cho người khác.
    const start = new Date(Date.now() - 60_000).toISOString();
    const end = new Date(Date.now() + 7 * 86_400_000).toISOString();
    await post(staff, '/uy-quyen', { nguoiDuocUyQuyenId: deleg.id, loaiChungTu: ['KPI'], tuLuc: start, denLuc: end, lyDo: 'Không phải trưởng đơn vị' }, 403);
    await post(head, '/uy-quyen', { nguoiDuocUyQuyenId: deleg.id, loaiChungTu: ['KPI'], tuLuc: start, denLuc: end, lyDo: 'Đi công tác (giả lập)' });
    expect((await get(deleg, '/cho-toi-duyet?loai=KPI')).muc).toEqual(expect.arrayContaining([expect.objectContaining({ chungTuId: ids.card, cuaToi: false, thayCho: [expect.objectContaining({ id: head.id })] })]));

    // Hai bước đánh giá; người duyệt chưa duyệt được khi chưa có bước quản lý.
    await get(deleg, `/chi-tieu/bo/${ids.card}`); // người được ủy quyền đang được chờ duyệt thì xem được bộ
    await post(deleg, `/chi-tieu/bo/${ids.card}/duyet`, { thayCho: head.id }, 409);
    await post(staff, `/chi-tieu/bo/${ids.card}/tu-danh-gia`, { nhanXet: 'Tự đánh giá giả lập' });
    await post(mid, `/chi-tieu/bo/${ids.card}/quan-ly-danh-gia`, { nhanXet: 'Quản lý đánh giá giả lập' });

    await post(staff, `/chi-tieu/bo/${ids.card}/duyet`, {}, 403); // người được đánh giá không tự duyệt
    await post(board, `/chi-tieu/bo/${ids.card}/duyet`, {}, 403); // không thuộc cấp trưởng đơn vị
    await post(board, `/chi-tieu/bo/${ids.card}/tra-lai`, { lyDo: 'Thử trả lại' }, 403);
    const approved = await post(deleg, `/chi-tieu/bo/${ids.card}/duyet`, { thayCho: head.id, nhanXet: 'Duyệt thay trưởng đơn vị' });
    expect(approved).toMatchObject({ trangThai: 'DA_DUYET', buocDangCho: null });
    expect(approved.danhGia.at(-1)).toMatchObject({ buoc: 'DUYET', nguoi: expect.objectContaining({ id: deleg.id }) });
    const done = await t.prisma.approvalRequest.findUniqueOrThrow({ where: { id: session.id }, include: { steps: true } });
    expect(done.status).toBe('DA_DUYET');
    expect(done.steps).toEqual([expect.objectContaining({ level: 1, decision: 'DUYET', userId: deleg.id, onBehalfOfId: head.id })]);
    // Hết chờ duyệt: người được ủy quyền không còn xem được bộ.
    await get(deleg, `/chi-tieu/bo/${ids.card}`, 404);
  });

  it('trưởng đơn vị đã nghỉ việc thì lên trưởng đơn vị cha; bộ của trưởng đơn vị vẫn duyệt qua ban giám đốc; trả lại qua phiên M14', async () => {
    const closed = await closedCard(ids.staff2Emp);
    expect(closed).toMatchObject({ cachDuyet: 'TRUONG_DON_VI', nguoiDuyetTheoQuyTac: { id: parentHead.id } });
    const session = await t.prisma.approvalRequest.findFirstOrThrow({ where: { docType: 'KPI', docId: closed.id, status: 'DANG_DUYET' } });
    expect(session.levels).toEqual([expect.objectContaining({ nguoiCuThe: [parentHead.id] })]);
    const back = await post(parentHead, `/chi-tieu/bo/${closed.id}/tra-lai`, { lyDo: 'Cần bổ sung minh chứng' });
    expect(back.trangThai).toBe('DANG_THEO_DOI');
    expect((await t.prisma.approvalRequest.findUniqueOrThrow({ where: { id: session.id } })).status).toBe('TRA_LAI');

    const own = await closedCard(ids.headEmp);
    expect(own).toMatchObject({ cachDuyet: 'M14', nguoiDuyetTheoQuyTac: null });
    const ownSession = await t.prisma.approvalRequest.findFirstOrThrow({ where: { docType: 'KPI', docId: own.id, status: 'DANG_DUYET' } });
    expect(ownSession.tierSeq).toBe(2);
    expect(ownSession.levels).toEqual([expect.objectContaining({ vaiTro: ['BAN_GIAM_DOC'], phamVi: 'TOAN_CONG_TY' })]);
    expect(ownSession.values).toMatchObject({ nhanVienId: ids.headEmp, nhanVienThuong: false });
  });

  it('bảng hạn mức nhận cấp "trưởng đơn vị của nhân viên" (không cần vai trò) và điều kiện NHAN_VIEN_THUONG; xem trước theo nhân viên', async () => {
    const level = { nguoiDuyet: 'TRUONG_DON_VI_NHAN_VIEN', phamVi: 'TOAN_CONG_TY' };
    const bac = [
      { dieuKien: [{ loai: 'NHAN_VIEN_THUONG' }], cap: [level, { vaiTro: ['BAN_GIAM_DOC'], phamVi: 'TOAN_CONG_TY' }] },
      { dieuKien: [], cap: [{ vaiTro: ['BAN_GIAM_DOC'], phamVi: 'TOAN_CONG_TY' }] },
    ];
    await post(admin, '/han-muc', { loai: 'KPI', hieuLucTu: '2027-01-01', bac: [{ dieuKien: [], cap: [{ phamVi: 'TOAN_CONG_TY' }] }] }, 400); // cấp theo vai trò thiếu vai trò
    const draft = await post(admin, '/han-muc', { loai: 'KPI', hieuLucTu: '2027-01-01', soQuyetDinh: 'QĐ giả lập 6e', bac });
    expect(draft.trangThai).toBe('NHAP');
    expect(draft.bac[0].cap).toEqual([expect.objectContaining({ cap: 1, nguoiDuyet: 'TRUONG_DON_VI_NHAN_VIEN', vaiTro: [] }), expect.objectContaining({ cap: 2, vaiTro: ['BAN_GIAM_DOC'] })]);
    const preview = await post(admin, '/han-muc/xem-truoc', { loai: 'KPI', bangHanMucId: draft.id, nhanVienId: ids.staffEmp, ngay: '2027-01-02' });
    expect(preview.bac).toBe(1);
    expect(preview.cap[0]).toMatchObject({ nguoiDuyet: 'TRUONG_DON_VI_NHAN_VIEN', nguoiDuyetDuoc: [expect.objectContaining({ id: head.id })] });
    const forHead = await post(admin, '/han-muc/xem-truoc', { loai: 'KPI', bangHanMucId: draft.id, nhanVienId: ids.headEmp, ngay: '2027-01-02' });
    expect(forHead.bac).toBe(2);
  });
});
