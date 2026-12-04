// M13-7 (docs/49 mục 6.2): số liệu cho màn hình "Máy thi công" — dải KPI (tổng máy, đang làm, hỏng/đang sửa, máy thuê nằm không, bảo
// dưỡng đến hạn), dự án đang ở và việc bảo dưỡng kế tiếp của từng máy, giờ chạy/giờ chờ theo ngày (chỉ thẻ đã duyệt, qua lớp lọc phạm vi
// dự án). Không có số tiền nào trong hai API này. Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { machineKpi } from '../../app/server/src/machines/machine-board.controller.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

describe('M13-7: dải KPI máy thi công (hàm thuần)', () => {
  it('đếm máy đang dùng (bỏ ngừng dùng, đã trả), đang làm, hỏng/đang sửa; bảo dưỡng đến hạn đếm theo máy, không theo kế hoạch', () => {
    const machines = [
      { id: 'a', status: 'DANG_LAM' }, { id: 'b', status: 'HONG' }, { id: 'c', status: 'DANG_SUA' }, { id: 'd', status: 'SAN_SANG' }, { id: 'e', status: 'NGUNG_DUNG' }, { id: 'f', status: 'DA_TRA' },
    ];
    const states = [{ machineId: 'a', trangThai: 'DEN_HAN' }, { machineId: 'a', trangThai: 'DEN_HAN' }, { machineId: 'b', trangThai: 'SAP_DEN_HAN' }, { machineId: 'd', trangThai: 'DEN_HAN' }];
    expect(machineKpi(machines, states, 2)).toEqual({ tongMay: 4, dangLam: 1, hongDangSua: 2, mayThueNamKhong: 2, baoDuongDenHan: 2 });
    expect(machineKpi([], [], 0)).toEqual({ tongMay: 0, dangLam: 0, hongDangSua: 0, mayThueNamKhong: 0, baoDuongDenHan: 0 });
  });
});

describe.skipIf(!hasDatabase)('M13-7: số liệu màn hình máy thi công (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let equipmentDept: TestUser;
  let chief: TestUser;
  let engineer: TestUser;
  let outsider: TestUser;
  let keeperElsewhere: TestUser;
  let wbsId: string;

  const call = async (method: 'post' | 'patch' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const machine = async (extra: object = {}) => call('post', equipmentDept, '/may', { ma: uniq('MBANG'), ten: 'Máy lu giả lập (M13-7)', loaiMay: 'Máy lu', soHuu: 'CUA_368', cachDo: 'GIO_MAY', ...extra }, 201);
  const approvedSheet = async (machineId: string, date: string, runMinutes: number, idleMinutes: number) => {
    const crew = await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ máy giả lập (M13-7)', kind: 'CUA_368', costMode: 'THEO_CONG' } });
    const worker = await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Lái máy giả lập (M13-7)', trade: 'Lái máy', kind: 'BIEN_CHE', crewId: crew.id } });
    // M23-6b: chứng chỉ vận hành máy ở bảng chứng chỉ chung (chủ thể công nhân).
    await t.prisma.employeeCertificate.create({ data: { workerId: worker.id, certType: 'VAN_HANH_MAY', machineType: 'Máy lu' } });
    const sheet = await call('post', engineer, `/du-an/${projectId}/cham-cong`, {
      khoaDongBo: uniq('khoa'), ngay: date, ca: 'CA_NGAY', toDoiId: crew.id,
      congNhan: [{ congNhanId: worker.id, coMat: 'CO_MAT', phutThuong: 480 }], phanBo: [{ congNhanId: worker.id, hangMucId: wbsId, phutThuong: 480 }],
      may: [{ mayId: machineId, nguoiVanHanhId: worker.id, hangMucId: wbsId, phutChay: runMinutes, phutCho: idleMinutes, ...(idleMinutes ? { lyDoCho: 'Chờ vật tư' } : {}) }],
    }, 201);
    await call('post', engineer, `/cham-cong/${sheet.id}/gui-duyet`, {}, 201);
    await call('post', chief, `/cham-cong/${sheet.id}/duyet`, {}, 201);
    return sheet.id as string;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (màn hình máy)');
    equipmentDept = await createUser(t.prisma, [{ role: 'PHONG_THIET_BI', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const other = await createProject(t.prisma, 'Dự án khác giả lập (màn hình máy)');
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: other }]);
    keeperElsewhere = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: other }]);
    wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('HM'), name: 'Nền đường giả lập (M13-7)', kind: 'TRU' } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('tổng quan: KPI đếm đúng trạng thái, máy thuê nằm không, bảo dưỡng đến hạn; mỗi máy có dự án đang ở và việc bảo dưỡng kế tiếp; không có tiền', async () => {
    const before = (await call('get', equipmentDept, '/may-tong-quan', undefined, 200)).kpi;
    const working = await machine();
    await call('patch', equipmentDept, `/may/${working.id}`, { trangThai: 'DANG_LAM' }, 200);
    const broken = await machine();
    await call('post', chief, '/lenh-sua-chua', { mayId: broken.id, duAnId: projectId, moTa: 'Gãy xích giả lập', mucDo: 'DUNG_MAY' }, 201);
    const retired = await machine();
    await call('patch', equipmentDept, `/may/${retired.id}`, { trangThai: 'NGUNG_DUNG' }, 200);
    // Bảo dưỡng: chu kỳ 30 ngày, lần làm gần nhất 01/10 → đến hạn; kế hoạch thứ hai còn xa không thay chỗ việc đến hạn.
    await call('post', equipmentDept, '/bao-duong', { mayId: working.id, ten: 'Thay dầu thủy lực giả lập', chuKyNgay: 30, lanGanNhatNgay: '2026-10-01' }, 201);
    await call('post', equipmentDept, '/bao-duong', { mayId: working.id, ten: 'Đại tu giả lập', chuKyNgay: 3650, lanGanNhatNgay: '2026-10-01' }, 201);
    // Máy thuê nhận từ 02/11, không có giờ chạy → nằm không.
    const rented = await machine({ soHuu: 'THUE' });
    const supplierId = (await createPartner(t.prisma, 'Đơn vị cho thuê giả lập (M13-7)', ['NHA_CUNG_CAP'])).id;
    await call('post', equipmentDept, '/thue-may', { mayId: rented.id, duAnId: projectId, nhaCungCapId: supplierId, ngayNhan: '2026-11-02', ngayTraDuKien: '2027-01-31', donViTinh: 'NGAY' }, 201);
    await approvedSheet(working.id, '2026-11-20', 300, 60);

    // Các tệp kiểm thử khác chạy song song cũng tạo máy nên chỉ so "ít nhất"; cách đếm chính xác kiểm ở bài hàm thuần bên trên.
    const board = await call('get', equipmentDept, '/may-tong-quan', undefined, 200);
    expect(board.kpi.tongMay - before.tongMay).toBeGreaterThanOrEqual(3);
    expect(board.kpi.hongDangSua - before.hongDangSua).toBeGreaterThanOrEqual(1);
    expect(board.kpi.mayThueNamKhong - before.mayThueNamKhong).toBeGreaterThanOrEqual(1);
    expect(board.kpi.baoDuongDenHan - before.baoDuongDenHan).toBeGreaterThanOrEqual(1);
    expect(board.kpi.tongMay).toBeLessThanOrEqual(board.may.length);
    expect(board.kpi.nguongNamKhong).toBe(3);
    const row = (id: string) => board.may.find((m: { mayId: string }) => m.mayId === id);
    expect(row(working.id)).toMatchObject({ duAnDangO: { id: projectId }, baoDuongKeTiep: { ten: 'Thay dầu thủy lực giả lập', trangThai: 'DEN_HAN' } });
    expect(row(broken.id)).toMatchObject({ duAnDangO: null, baoDuongKeTiep: null });
    expect(row(rented.id).ngayNamKhong).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(board)).not.toMatch(/donGia|soTien|giaTri/);
  });

  it('giờ máy theo ngày: chỉ thẻ đã duyệt còn hiệu lực, đủ mọi ngày trong khoảng; người ngoài dự án không thấy giờ ở dự án khác; người không có quyền máy bị từ chối', async () => {
    const m = await machine();
    await approvedSheet(m.id, '2026-11-19', 420, 30);
    // Thẻ nháp (chưa duyệt) không tính.
    const crew = await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ nháp giả lập', kind: 'CUA_368', costMode: 'THEO_CONG' } });
    const w = await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân nháp giả lập', trade: 'Lái máy', kind: 'BIEN_CHE', crewId: crew.id } });
    await call('post', engineer, `/du-an/${projectId}/cham-cong`, { khoaDongBo: uniq('khoa'), ngay: '2026-11-21', ca: 'CA_NGAY', toDoiId: crew.id, congNhan: [{ congNhanId: w.id, coMat: 'CO_MAT', phutThuong: 480 }], phanBo: [{ congNhanId: w.id, hangMucId: wbsId, phutThuong: 480 }], may: [{ mayId: m.id, phutChay: 480 }] }, 201);

    const r = await call('get', chief, `/may/${m.id}/gio-may?tuNgay=2026-11-18&denNgay=2026-11-21`, undefined, 200);
    expect(r.ngay).toEqual([
      { ngay: '2026-11-18', phutChay: 0, phutCho: 0 },
      { ngay: '2026-11-19', phutChay: 420, phutCho: 30 },
      { ngay: '2026-11-20', phutChay: 0, phutCho: 0 },
      { ngay: '2026-11-21', phutChay: 0, phutCho: 0 },
    ]);
    expect([r.tongPhutChay, r.tongPhutCho]).toEqual([420, 30]);
    const hidden = await call('get', outsider, `/may/${m.id}/gio-may?tuNgay=2026-11-18&denNgay=2026-11-21`, undefined, 200);
    expect(hidden.tongPhutChay).toBe(0);
    await call('get', keeperElsewhere, `/may/${m.id}/gio-may`, undefined, 403);
    await call('get', keeperElsewhere, '/may-tong-quan', undefined, 403);
    await call('get', chief, `/may/${m.id}/gio-may?tuNgay=2026-11-21&denNgay=2026-11-18`, undefined, 400);
    await call('get', chief, `/may/${m.id}/gio-may?tuNgay=2025-01-01&denNgay=2026-11-18`, undefined, 400);
    // Mặc định 30 ngày đến hôm nay.
    expect((await call('get', chief, `/may/${m.id}/gio-may`, undefined, 200)).ngay).toHaveLength(30);
  });
});
