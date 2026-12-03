// M21-11 (docs/54 mục 6.2, 4.10; kiểm thử bắt buộc M21 số 15 phần danh sách): danh sách hiệu quả các dự án cho mục menu Hiệu quả.
// Mỗi dòng đi qua cùng hàm với màn hình một dự án (số lũy kế trùng khớp); chỉ dự án có HIEU_QUA_XEM; dòng tổng chỉ cho vai trò toàn công ty;
// người không có HIEU_QUA_XEM ở đâu (chỉ huy trưởng, kế toán) bị từ chối; xem danh sách được ghi nhật ký truy cập. Dữ liệu giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findSensitiveRoute } from '../../app/server/src/access/sensitive-routes.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

interface Row {
  duAnId: string;
  ma: string;
  doanhThu: string | null;
  chiPhi: string | null;
  laiGop: string | null;
  tySuatLaiGopPhanVan: number | null;
  duBaoLaiCuoi: { theoDuToanNoiBo: string | null; theoDuBaoM12: string | null } | null;
  chotGanNhat: { thang: string; trangThai: string } | null;
}
interface ListView {
  nam: number;
  nhan: string;
  duAn: Row[];
  tong: { doanhThu: string | null; chiPhi: string | null; laiGop: string | null } | null;
}

describe('M21-11: danh sách hiệu quả — nhật ký truy cập', () => {
  it('M21 số 15 (danh sách): xem danh sách hiệu quả các dự án được ghi nhật ký truy cập (DON_GIA)', () => {
    expect(findSensitiveRoute('get', '/api/hieu-qua')).toMatchObject({ kind: 'XEM_NHAY_CAM', category: 'DON_GIA', project: 'none' });
  });
});

describe.skipIf(!hasDatabase)('M21-11: danh sách hiệu quả các dự án qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectA: string;
  let projectB: string;
  let directorA: TestUser;
  let chiefA: TestUser;
  let accountantA: TestUser;
  let board: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    projectA = await createProject(t.prisma, 'Dự án A giả lập M21-11 (danh sách hiệu quả)');
    projectB = await createProject(t.prisma, 'Dự án B giả lập M21-11');
    directorA = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: projectA }]);
    chiefA = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    accountantA = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: projectA }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    const vlId = (await t.prisma.costCode.findUniqueOrThrow({ where: { code: 'VL' } })).id;
    await t.prisma.costEntry.create({ data: { projectId: projectA, entryDate: day('2018-05-10'), costCodeId: vlId, amount: 3_000_000n, source: 'NHAP_TAY', reference: uniq('CT'), description: 'Bút toán giả lập M21-11' } });
    await t.prisma.costEntry.create({ data: { projectId: projectB, entryDate: day('2018-06-10'), costCodeId: vlId, amount: 1_000_000n, source: 'NHAP_TAY', reference: uniq('CT'), description: 'Bút toán giả lập M21-11' } });
    await t.prisma.profitSnapshot.create({ data: { projectId: projectA, month: day('2018-04-01'), status: 'DA_CHOT', revenueBasis: 'NGHIEM_THU', revenueAmount: 0n, costAmount: 0n, outputDiaryAmount: 0n, vatNotSplit: false, lockedById: board.id, lockedAt: new Date() } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('giám đốc dự án A chỉ thấy dự án A; số lũy kế trùng màn hình một dự án; không có dòng tổng (không phải vai trò toàn công ty)', async () => {
    const view = (await api(t.app, directorA).get('/hieu-qua?nam=2018').expect(200)).body as ListView;
    expect(view.nhan).toBe('Số quản trị, không phải số kế toán');
    expect(view.duAn.map((r) => r.duAnId)).toEqual([projectA]);
    const row = view.duAn[0]!;
    const one = (await api(t.app, directorA).get(`/du-an/${projectA}/hieu-qua?nam=2018`).expect(200)).body as { luyKeTuDauDuAn: { doanhThu: string; chiPhi: string; laiGop: string | null } };
    expect(row.chiPhi).toBe('3000000');
    expect(row.chiPhi).toBe(one.luyKeTuDauDuAn.chiPhi);
    expect(row.doanhThu).toBe(one.luyKeTuDauDuAn.doanhThu);
    expect(row.laiGop).toBe(one.luyKeTuDauDuAn.laiGop);
    expect(row.chotGanNhat).toEqual({ thang: '2018-04', trangThai: 'DA_CHOT' });
    expect(row.duBaoLaiCuoi).not.toBeNull();
    expect(view.tong).toBeNull();
  });

  it('M21 số 15: chỉ huy trưởng và kế toán (không có HIEU_QUA_XEM) bị từ chối', async () => {
    await api(t.app, chiefA).get('/hieu-qua').expect(403);
    await api(t.app, accountantA).get('/hieu-qua').expect(403);
  });

  it('ban giám đốc (toàn công ty) thấy cả hai dự án và có dòng tổng', async () => {
    const view = (await api(t.app, board).get('/hieu-qua?nam=2018').expect(200)).body as ListView;
    const ids = view.duAn.map((r) => r.duAnId);
    expect(ids).toContain(projectA);
    expect(ids).toContain(projectB);
    expect(view.tong).not.toBeNull();
    const b = view.duAn.find((r) => r.duAnId === projectB)!;
    expect(b.chiPhi).toBe('1000000');
    expect(b.chotGanNhat).toBeNull();
  }, 180_000);

  it('năm không hợp lệ bị từ chối', async () => {
    await api(t.app, directorA).get('/hieu-qua?nam=abc').expect(400);
    await api(t.app, directorA).get('/hieu-qua?nam=1990').expect(400);
  });
});
