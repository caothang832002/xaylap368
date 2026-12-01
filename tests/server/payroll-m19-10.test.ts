// M19-10 (docs/52 mục 6.5; kiểm thử M19 số 10, 14): phần máy chủ thêm cho màn hình bảng lương — xem trước thành phần lương trên nhân viên mẫu
// (không lưu, không đọc người thật; THEO_CONG làm tròn một lần nửa lên, không số thực), bảng tổng hợp kỳ lương ra Excel (chỉ LUONG_XEM, xuất nhạy
// cảm có nhật ký truy cập), danh sách chọn nhân viên khi lập tạm ứng (không lương, bỏ chính người lập). Dữ liệu giả lập, tháng 7/2034.
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SENSITIVE_ROUTES } from '../../app/server/src/access/sensitive-routes.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const JULY = d('2034-07-01');

describe('M19-10: đường dẫn xuất mới khai báo nhạy cảm (kiểm thử M19 số 14)', () => {
  it('bảng tổng hợp kỳ lương ra Excel là xuất nhạy cảm nhóm HO_SO_NHAN_SU', () => {
    expect(SENSITIVE_ROUTES.find((r) => r.method === 'GET' && r.path === 'bang-luong/:id/xuat-excel')).toMatchObject({ kind: 'XUAT_NHAY_CAM', category: 'HO_SO_NHAN_SU' });
  });
});

describe.skipIf(!hasDatabase)('M19-10: xem trước thành phần, bảng tổng hợp Excel, chọn nhân viên tạm ứng (PostgreSQL)', () => {
  let t: TestApp;
  let unitId = '';
  let ktt: TestUser; // kế toán trưởng: xem lương, chốt
  let maker: TestUser; // kế toán: lập lương
  let planner: TestUser; // không có quyền lương
  let periodId = '';
  const emp: Record<string, string> = {};

  const draft = (over: Record<string, unknown> = {}) => ({
    ma: uniq('XT').replace(/[^A-Z0-9_]/gi, '_').toUpperCase().slice(0, 30), ten: 'Phụ cấp xem trước giả lập', loai: 'THU_NHAP', cachTinh: 'THEO_CONG', soTien: '1000001', thuTu: 90_000, dangDung: true, ...over,
  });

  beforeAll(async () => {
    t = await createTestApp();
    unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Phòng giả lập M19-10', type: 'PHONG', validFrom: d('2030-01-01') } })).id;
    ktt = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    maker = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    planner = await createUser(t.prisma, [{ role: 'PHONG_KE_HOACH', projectId: null }]);
    const mk = async (name: string, userId: string | null, status: 'CHINH_THUC' | 'DA_NGHI' = 'CHINH_THUC') =>
      (await t.prisma.employee.create({ data: { code: uniq('NV1010'), fullName: `Nhân viên giả lập M19-10 ${name}`, orgUnitId: unitId, status, joinDate: d('2030-01-01'), userId } })).id;
    emp.A = await mk('A', null);
    emp.B = await mk('B', null);
    emp.Self = await mk('Kế toán', maker.id);
    emp.Gone = await mk('Đã nghỉ', null, 'DA_NGHI');
    periodId = (await t.prisma.payrollPeriod.create({ data: { month: JULY, scopeKey: `DV:${unitId}`, orgUnitId: unitId, status: 'NHAP', standardBp: 260_000, createdById: maker.id } })).id;
    const comp = await t.prisma.payComponent.create({ data: { code: uniq('LCB').replace(/[^A-Z0-9_]/gi, '_').toUpperCase().slice(0, 30), name: 'Lương chính giả lập M19-10', kind: 'THU_NHAP', method: 'NHAP_TAY', seq: 1, active: false } });
    for (const [e, gross, net] of [[emp.A, 10_000_000n, 9_000_000n], [emp.B, 7_000_001n, 7_000_001n]] as const) {
      const line = await t.prisma.payrollLine.create({ data: { periodId, employeeId: e, contracts: [], work: { tamUng: [] }, payBp: 215_000, standardBp: 260_000, grossIncome: gross, employerContribution: 0n, totalDeduction: gross - net, netPay: net } });
      await t.prisma.payrollLineItem.create({ data: { lineId: line.id, componentId: comp.id, amount: gross, source: 'NHAP_TAY' } });
    }
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('xem trước THEO_CONG: số tiền × công ÷ công chuẩn, làm tròn một lần nửa lên đến đồng; không lưu thành phần nào', async () => {
    const before = await t.prisma.payComponent.count();
    const body = { thanhPhan: draft(), mau: { luong: '10000000', congPhanVan: 130_000, congChuanPhanVan: 260_000 } };
    const res = await api(t.app, ktt).post('/thanh-phan-luong/xem-truoc', body);
    expect(res.status).toBe(201);
    const mine = res.body.khoan.find((k: { laBanNhap: boolean }) => k.laBanNhap);
    // 1.000.001 × 13 ÷ 26 = 500.000,5 → nửa lên 500.001.
    expect(mine).toMatchObject({ soTien: '500001', nguon: 'TINH', ten: 'Phụ cấp xem trước giả lập' });
    expect(BigInt(res.body.tongThuNhap)).toBeGreaterThanOrEqual(500_001n);
    expect(await t.prisma.payComponent.count()).toBe(before);
    // Người lập lương cũng xem trước được (chỉ là số mẫu).
    expect((await api(t.app, maker).post('/thanh-phan-luong/xem-truoc', body)).status).toBe(201);
  });

  it('xem trước từ chối biểu thức có lời gọi hàm lạ (kiểm thử M19 số 10) và người không có quyền lương', async () => {
    const bad = await api(t.app, ktt).post('/thanh-phan-luong/xem-truoc', { thanhPhan: draft({ cachTinh: 'CONG_THUC_NOI_BO', soTien: null, bieuThuc: 'EVAL(LUONG_HD)' }), mau: { luong: '1000', congPhanVan: 10_000, congChuanPhanVan: 260_000 } });
    expect(bad.status).toBe(400);
    const ok = await api(t.app, ktt).post('/thanh-phan-luong/xem-truoc', { thanhPhan: draft({ cachTinh: 'CONG_THUC_NOI_BO', soTien: null, bieuThuc: 'LUONG_HD * CONG / CONG_CHUAN' }), mau: { luong: '2600001', congPhanVan: 10_000, congChuanPhanVan: 260_000 } });
    expect(ok.status).toBe(201);
    // 2.600.001 × 1 ÷ 26 = 100.000,038… → 100.000.
    expect(ok.body.khoan.find((k: { laBanNhap: boolean }) => k.laBanNhap).soTien).toBe('100000');
    expect((await api(t.app, planner).post('/thanh-phan-luong/xem-truoc', { thanhPhan: draft(), mau: { luong: '1', congPhanVan: 1, congChuanPhanVan: 260_000 } })).status).toBe(403);
  });

  it('bảng tổng hợp Excel: chỉ người có LUONG_XEM; mỗi người một hàng, tiền là chuỗi số nguyên đồng, công dạng "21,5"; ghi nhật ký truy cập', async () => {
    expect((await api(t.app, planner).get(`/bang-luong/${periodId}/xuat-excel`)).status).toBe(403);
    const file = await api(t.app, ktt).get(`/bang-luong/${periodId}/xuat-excel`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(file.status).toBe(200);
    expect(file.headers['content-disposition']).toMatch(/bang-luong-2034-07\.xlsx/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.body as Buffer);
    const sheet = wb.worksheets[0]!;
    const values: string[] = [];
    sheet.eachRow((row) => values.push((row.values as unknown[]).map((v) => String(v ?? '')).join('|')));
    const text = values.join('\n');
    expect(text).toContain('Nhân viên giả lập M19-10 A');
    expect(text).toContain('Nhân viên giả lập M19-10 B');
    expect(text).toContain('21,5');
    expect(text).toContain('7000001');
    expect(text).toContain('Thực lĩnh (đồng)');
    const logs = await t.prisma.accessLog.findMany({ where: { userId: ktt.id, path: { contains: 'xuat-excel' } } });
    expect(logs[0]).toMatchObject({ category: 'HO_SO_NHAN_SU', kind: 'XUAT_NHAY_CAM' });
  });

  it('chọn nhân viên khi lập tạm ứng: chỉ người lập lương; không lương; bỏ chính người lập và người đã nghỉ; nhân viên chưa nối tài khoản vẫn có', async () => {
    expect((await api(t.app, planner).get('/tam-ung-luong/nhan-vien')).status).toBe(403);
    const res = await api(t.app, maker).get('/tam-ung-luong/nhan-vien?q=M19-10');
    expect(res.status).toBe(200);
    const ids = res.body.map((r: { id: string }) => r.id);
    expect(ids).toEqual(expect.arrayContaining([emp.A, emp.B]));
    expect(ids).not.toContain(emp.Self);
    expect(ids).not.toContain(emp.Gone);
    expect(Object.keys(res.body[0]).sort()).toEqual(['hoTen', 'id', 'ma']);
  });
});
