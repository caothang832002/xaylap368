// M20-6b (docs/53 mục 3.3, 4.6; kiểm thử M20 số 11 và phần phân bổ của số 12): ba bước đánh giá KPI cá nhân.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_KPI_CA_NHAN_CONFIG, kpiCaNhanConfigFrom } from '../../app/server/src/kpi/kpi-personal.js';
import { allocationWarnings, managerStepBlocked, pendingStep, stepDeadlines } from '../../app/server/src/kpi/kpi-review.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('M20-6b: hàm thuần các bước đánh giá cá nhân', () => {
  it('hạn bước tính từ ngày cuối kỳ theo giờ Việt Nam; quản lý chờ nhân viên tự đánh giá đến hết hạn bước đó', () => {
    const d = stepDeadlines(DEFAULT_KPI_CA_NHAN_CONFIG, '2026-10-31');
    expect(d.TU_DANH_GIA.toISOString()).toBe('2026-11-05T16:59:59.999Z');
    expect(d.QUAN_LY_DANH_GIA.toISOString()).toBe('2026-11-10T16:59:59.999Z');
    expect(d.DUYET.toISOString()).toBe('2026-11-15T16:59:59.999Z');
    expect(managerStepBlocked(DEFAULT_KPI_CA_NHAN_CONFIG, '2026-10-31', false, new Date('2026-11-05T16:00:00Z'))).toContain('chưa tự đánh giá');
    expect(managerStepBlocked(DEFAULT_KPI_CA_NHAN_CONFIG, '2026-10-31', false, new Date('2026-11-05T17:00:00Z'))).toBeNull();
    expect(managerStepBlocked(DEFAULT_KPI_CA_NHAN_CONFIG, '2026-10-31', true, new Date('2026-11-01T00:00:00Z'))).toBeNull();
    expect(managerStepBlocked(kpiCaNhanConfigFrom({ coTuDanhGia: false }), '2026-10-31', false, new Date('2026-11-01T00:00:00Z'))).toBeNull();
  });

  it('bước đang chờ theo cấu hình; không tự chuyển bước', () => {
    expect(pendingStep(DEFAULT_KPI_CA_NHAN_CONFIG, new Set())).toBe('TU_DANH_GIA');
    expect(pendingStep(kpiCaNhanConfigFrom({ coTuDanhGia: false }), new Set())).toBe('QUAN_LY_DANH_GIA');
    expect(pendingStep(DEFAULT_KPI_CA_NHAN_CONFIG, new Set(['TU_DANH_GIA']))).toBe('QUAN_LY_DANH_GIA');
    expect(pendingStep(DEFAULT_KPI_CA_NHAN_CONFIG, new Set(['QUAN_LY_DANH_GIA']))).toBe('DUYET');
    expect(pendingStep(DEFAULT_KPI_CA_NHAN_CONFIG, new Set(['TU_DANH_GIA', 'QUAN_LY_DANH_GIA', 'DUYET']))).toBeNull();
  });

  it('kiểm thử M20 số 12 (phần phân bổ): vượt tỷ lệ khuyến nghị chỉ cảnh báo; cấu hình trống thì không kiểm; người chưa xếp loại không tính', () => {
    const phanBo = [{ xepLoai: 'Tốt', toiDaPhanVan: 2000 }];
    expect(allocationWarnings(phanBo, ['Tốt', 'Tốt', 'Khá', 'Khá', null])).toEqual([expect.stringContaining('2/4 người')]);
    expect(allocationWarnings(phanBo, ['Tốt', 'Khá', 'Khá', 'Khá', 'Khá'])).toEqual([]); // 20% đúng bằng khuyến nghị
    expect(allocationWarnings([], ['Tốt', 'Tốt'])).toEqual([]);
    expect(allocationWarnings(phanBo, [null, null])).toEqual([]);
  });
});

describe.skipIf(!hasDatabase)('M20-6b: API ba bước đánh giá cá nhân (PostgreSQL)', () => {
  let t: TestApp;
  let staff: TestUser;
  let mid: TestUser;
  let boss: TestUser;
  let head: TestUser;
  let peer: TestUser;
  let deleg: TestUser;
  let hr: TestUser;
  let board: TestUser;
  const ids: Record<string, string> = {};
  const manualCode = uniq('KPI_TAY').toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
  const band = (nguong: number | string, diem: string) => ({ nguong: String(nguong), diem });
  const baseConfig = { ky: 'QUY', coTuDanhGia: true, hanBuoc: { tuDanhGia: 5, quanLy: 10, duyet: 15 }, tinhViecTuGiao: false, xepLoai: [], phanBo: [], thuong: [], quyChe: { danhGia: null, thuong: null } };

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  type LineView = { id: string; maChiTieu: string };
  const lineOf = (card: { dong: LineView[] }, code: string) => card.dong.find((l) => l.maChiTieu === code)!;

  beforeAll(async () => {
    t = await createTestApp();
    await t.prisma.appSetting.deleteMany({ where: { key: 'kpiCaNhan' } });
    [staff, mid, boss, peer, deleg] = await Promise.all([createUser(t.prisma, []), createUser(t.prisma, []), createUser(t.prisma, []), createUser(t.prisma, []), createUser(t.prisma, [])]);
    head = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId: null }]);
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    const parent = await t.prisma.orgUnit.create({ data: { code: uniq('KHOI'), name: 'Khối giả lập 6b', type: 'PHONG', validFrom: day('2026-01-01') } });
    const unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('PHG'), name: 'Phòng đánh giá giả lập', type: 'PHONG', parentId: parent.id, validFrom: day('2026-01-01') } })).id;
    const emp = (userId: string, orgUnitId: string, extra: object = {}) => t.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Nhân viên giả lập', orgUnitId, userId, ...extra } });
    ids.bossEmp = (await emp(boss.id, parent.id)).id;
    ids.midEmp = (await emp(mid.id, parent.id, { managerId: ids.bossEmp })).id;
    ids.headEmp = (await emp(head.id, unitId)).id;
    await t.prisma.orgUnit.update({ where: { id: unitId }, data: { headEmployeeId: ids.headEmp } });
    ids.staffEmp = (await emp(staff.id, unitId, { managerId: ids.midEmp })).id;
    ids.peerEmp = (await emp(peer.id, unitId)).id;
    await t.prisma.kpiDefinition.create({ data: { code: manualCode, name: 'Thái độ, phối hợp (giả lập)', unit: 'SO_LUONG', direction: 'CAO_TOT', appliesTo: ['CA_NHAN'] } });
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'kpiCaNhan' } });
    await t?.close();
  });

  it('kiểm thử M20 số 11: tự đánh giá, quản lý (hoặc người được chỉ định thay), duyệt lưu riêng, không ghi đè; người được đánh giá không duyệt; trưởng đơn vị duyệt', async () => {
    const created = await post(hr, '/chi-tieu/bo', { doiTuong: 'CA_NHAN', nhanVienId: ids.staffEmp, loaiKy: 'THANG', tuNgay: '2026-10-01', denNgay: '2026-10-31' });
    ids.card = created.id;
    const card = await put(head, `/chi-tieu/bo/${ids.card}/dong`, { dong: [
      { maChiTieu: 'VIEC_HOAN_THANH_KY', trongSoPhanVan: 5000, bac: [band(0, '10')] },
      { maChiTieu: manualCode, trongSoPhanVan: 5000, bac: [band(0, '0'), band(5, '5'), band(8, '10')] },
    ] });
    const auto = lineOf(card, 'VIEC_HOAN_THANH_KY').id;
    const manual = lineOf(card, manualCode).id;
    await post(staff, `/chi-tieu/bo/${ids.card}/tu-danh-gia`, {}, 409); // chưa chốt
    await post(head, `/chi-tieu/bo/${ids.card}/theo-doi`);
    const closed = await post(head, `/chi-tieu/bo/${ids.card}/chot`); // dòng nhập tay chưa có giá trị vẫn chốt được ở bộ cá nhân
    expect(closed).toMatchObject({ trangThai: 'CHO_DUYET', vongDanhGia: 1, buocDangCho: 'TU_DANH_GIA', cachDuyet: 'TRUONG_DON_VI', nguoiDuyetTheoQuyTac: { id: head.id }, quanLyTrucTiep: { id: mid.id }, danhGia: [] });
    // M20-6e: bộ cá nhân của nhân viên thường cũng mở phiên M14 — cấp "trưởng đơn vị của nhân viên" chụp đúng trưởng đơn vị.
    const session = await t.prisma.approvalRequest.findFirstOrThrow({ where: { docType: 'KPI', docId: ids.card } });
    expect(session).toMatchObject({ status: 'DANG_DUYET', tierSeq: 1, submittedById: staff.id });
    expect(session.levels).toEqual([expect.objectContaining({ cap: 1, nguoiDuyet: 'TRUONG_DON_VI_NHAN_VIEN', nguoiCuThe: [head.id] })]);

    await post(head, `/chi-tieu/bo/${ids.card}/duyet`, {}, 409); // chưa có bước quản lý
    await post(peer, `/chi-tieu/bo/${ids.card}/tu-danh-gia`, {}, 404);
    await post(mid, `/chi-tieu/bo/${ids.card}/tu-danh-gia`, {}, 403);
    await post(staff, `/chi-tieu/bo/${ids.card}/tu-danh-gia`, { dong: [{ dongId: auto, giaTri: 9 }] }, 400); // chỉ tiêu tự động không chấm tay
    const self = await post(staff, `/chi-tieu/bo/${ids.card}/tu-danh-gia`, { dong: [{ dongId: manual, giaTri: 9, nhanXet: 'Phối hợp tốt với các tổ' }], nhanXet: 'Tự đánh giá giả lập' });
    expect(self.danhGia).toEqual([expect.objectContaining({ buoc: 'TU_DANH_GIA', vong: 1, nguoi: expect.objectContaining({ id: staff.id }), diemTong: '10.0000' })]);
    expect(self.buocDangCho).toBe('QUAN_LY_DANH_GIA');
    await post(staff, `/chi-tieu/bo/${ids.card}/tu-danh-gia`, { dong: [{ dongId: manual, giaTri: 10 }] }, 409); // không ghi đè

    // Quản lý cấp trên hai bậc, trưởng đơn vị không phải quản lý trực tiếp: không ghi bước quản lý.
    await post(boss, `/chi-tieu/bo/${ids.card}/quan-ly-danh-gia`, { dong: [{ dongId: manual, giaTri: 6 }] }, 403);
    await post(head, `/chi-tieu/bo/${ids.card}/quan-ly-danh-gia`, { dong: [{ dongId: manual, giaTri: 6 }] }, 403);
    // Phòng nhân sự chỉ định người thay (bắt buộc lý do); người thường không chỉ định được.
    await get(deleg, `/chi-tieu/bo/${ids.card}`, 404);
    await post(head, `/chi-tieu/bo/${ids.card}/chi-dinh-quan-ly`, { nguoiId: deleg.id, lyDo: 'Quản lý đi công tác' }, 403);
    await post(hr, `/chi-tieu/bo/${ids.card}/chi-dinh-quan-ly`, { nguoiId: deleg.id }, 400);
    await post(hr, `/chi-tieu/bo/${ids.card}/chi-dinh-quan-ly`, { nguoiId: staff.id, lyDo: 'Thử' }, 403);
    await post(hr, `/chi-tieu/bo/${ids.card}/chi-dinh-quan-ly`, { nguoiId: deleg.id, lyDo: 'Quản lý trực tiếp nghỉ phép dài ngày' });
    await get(deleg, `/chi-tieu/bo/${ids.card}`);
    const managed = await post(deleg, `/chi-tieu/bo/${ids.card}/quan-ly-danh-gia`, { dong: [{ dongId: manual, giaTri: 6, nhanXet: 'Còn chậm phản hồi' }] });
    expect(managed.tongDiem).toBe('7.5000'); // 10 × 50% + 5 × 50%
    expect(managed.danhGia.map((r: { buoc: string; diemTong: string; thayChoLyDo: string | null }) => [r.buoc, r.diemTong, r.thayChoLyDo])).toEqual([
      ['TU_DANH_GIA', '10.0000', null],
      ['QUAN_LY_DANH_GIA', '7.5000', 'Quản lý trực tiếp nghỉ phép dài ngày'],
    ]);
    await post(mid, `/chi-tieu/bo/${ids.card}/quan-ly-danh-gia`, { dong: [{ dongId: manual, giaTri: 9 }] }, 409); // bước đã ghi
    // M20-7 (docs/53 mục 6.3): bảng thẻ Cá nhân có điểm từng bước của vòng hiện tại và bước đang chờ.
    expect((await get(staff, '/chi-tieu/ca-nhan')).bo).toEqual([expect.objectContaining({ id: ids.card, laCuaToi: true, diemTuDanhGia: '10.0000', diemQuanLy: '7.5000', diemDuyet: null, buocDangCho: 'DUYET' })]);

    // Tỷ lệ phân bổ vượt khuyến nghị: người duyệt thấy cảnh báo, vẫn duyệt được.
    await put(hr, '/chi-tieu/ca-nhan/cau-hinh', { ...baseConfig, xepLoai: [{ hieuLucTu: '2026-01-01', muc: [{ ten: 'Tốt', tu: '7', den: '10' }, { ten: 'Đạt', tu: '0', den: '6.9999' }] }], phanBo: [{ xepLoai: 'Tốt', toiDaPhanVan: 0 }] });
    const forHead = await get(head, `/chi-tieu/bo/${ids.card}`);
    expect(forHead).toMatchObject({ xepLoai: 'Tốt', canhBaoPhanBo: [expect.stringContaining('Tốt')] });

    await post(staff, `/chi-tieu/bo/${ids.card}/duyet`, {}, 403);
    await post(board, `/chi-tieu/bo/${ids.card}/duyet`, {}, 403); // nhân viên thường: trưởng đơn vị duyệt, không phải ban giám đốc
    const approved = await post(head, `/chi-tieu/bo/${ids.card}/duyet`, { nhanXet: 'Đồng ý kết quả của quản lý' });
    expect(approved).toMatchObject({ trangThai: 'DA_DUYET', buocDangCho: null, canhBaoPhanBo: [] });
    expect(approved.danhGia.map((r: { buoc: string; diemTong: string }) => [r.buoc, r.diemTong])).toEqual([['TU_DANH_GIA', '10.0000'], ['QUAN_LY_DANH_GIA', '7.5000'], ['DUYET', '7.5000']]);

    // Bước đã ghi không sửa được, kể cả trực tiếp ở cơ sở dữ liệu.
    const first = await t.prisma.kpiPersonalReview.findFirstOrThrow({ where: { scorecardId: ids.card, step: 'TU_DANH_GIA' } });
    await expect(t.prisma.kpiPersonalReview.update({ where: { id: first.id }, data: { comment: 'sửa' } })).rejects.toThrow();
    await put(hr, '/chi-tieu/ca-nhan/cau-hinh', baseConfig);
  });

  it('trưởng đơn vị được đánh giá thì duyệt qua bộ luồng duyệt chung (ban giám đốc)', async () => {
    const created = await post(hr, '/chi-tieu/bo', { doiTuong: 'CA_NHAN', nhanVienId: ids.headEmp, loaiKy: 'THANG', tuNgay: '2026-10-01', denNgay: '2026-10-31' });
    expect(created).toMatchObject({ cachDuyet: 'M14', nguoiDuyetTheoQuyTac: null });
  });
});
