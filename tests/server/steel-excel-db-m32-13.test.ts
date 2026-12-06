// M32-13 (docs/67 mục 6.12): API nhập đường kính, đơn trọng từ Excel — xem trước không ghi; còn lỗi không ghi dòng nào; ghi thì có AuditLog cũ – mới;
// quyền danh mục (KHO_DANH_MUC_SUA) do máy chủ kiểm. Đơn trọng trong bài là số giả lập, không dùng làm tham chiếu (CHUA-DOI-CHIEU).
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

async function workbook(rows: (string | number)[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Đơn trọng');
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe.skipIf(!hasDatabase)('M32-13: nhập đơn trọng từ Excel (PostgreSQL)', () => {
  let t: TestApp;
  let supply: TestUser;
  let keeper: TestUser;
  let d10: { id: string; ma: string };
  let d12: { id: string; ma: string };

  beforeAll(async () => {
    t = await createTestApp();
    const projectId = await createProject(t.prisma, 'Dự án đơn trọng giả lập');
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: null }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    const make = async (ten: string) => {
      const res = await api(t.app, supply).post('/vat-tu', { ma: uniq('TG'), ten, donVi: 'kg' });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return { id: res.body.id as string, ma: res.body.ma as string };
    };
    d10 = await make('Thép D10 giả lập');
    d12 = await make('Thép D12 giả lập');
  });
  afterAll(async () => {
    await t?.close();
  });

  const send = async (user: TestUser, rows: (string | number)[][], commit = false) =>
    api(t.app, user).upload(`/vat-tu/nhap-don-trong/excel${commit ? '?ghi=1' : ''}`, await workbook(rows), 'don-trong-gia-lap.xlsx');
  const read = async (id: string) => (await t.prisma.material.findUniqueOrThrow({ where: { id } }));

  it('xem trước không ghi; còn một dòng lỗi thì ghi cũng không ghi dòng nào', async () => {
    const preview = await send(supply, [['Mã vật tư', 'Đường kính', 'Đơn trọng'], [d10.ma, 10, '0,617'], [d12.ma, 12, '0,888']]);
    expect(preview.status, JSON.stringify(preview.body)).toBe(201);
    expect(preview.body).toMatchObject({ soDongDoc: 2, soDongHopLe: 2, loi: [], daGhi: false });
    expect((await read(d10.id)).unitWeightKgPerM).toBeNull();
    const bad = await send(supply, [['Mã vật tư', 'Đường kính', 'Đơn trọng'], [d10.ma, 10, '0,617'], ['KHONG-CO', 12, '0,888']], true);
    expect(bad.body).toMatchObject({ daGhi: false, soCapNhat: 0 });
    expect(bad.body.loi[0]).toMatch(/không có vật tư mã "KHONG-CO"/);
    expect((await read(d10.id)).unitWeightKgPerM).toBeNull();
  });

  it('ghi: cập nhật đường kính, đơn trọng; mỗi vật tư một dòng AuditLog; đơn trọng cũ hiện ở lần xem trước sau', async () => {
    const done = await send(supply, [['Mã vật tư', 'Đường kính', 'Đơn trọng'], [d10.ma, 10, '0,617'], [d12.ma, 12, '0,888']], true);
    expect(done.body).toMatchObject({ daGhi: true, soCapNhat: 2 });
    const after = await read(d10.id);
    expect(after.diameterMm).toBe(10);
    expect(after.unitWeightKgPerM?.toFixed(4)).toBe('0.6170');
    expect(await t.prisma.auditLog.count({ where: { entityType: 'Material', entityId: { in: [d10.id, d12.id] }, action: 'SUA' } })).toBe(2);
    const again = await send(supply, [['Mã vật tư', 'Đơn trọng'], [d10.ma, '0,62']]);
    expect(again.body.xemTruoc[0]).toMatchObject({ donTrongCu: '0.6170', donTrongKgM: '0.6200', duongKinhMm: null });
  });

  it('thủ kho không có quyền sửa danh mục thì bị từ chối; thiếu tệp thì 400', async () => {
    expect((await send(keeper, [['Mã vật tư', 'Đơn trọng'], [d10.ma, '0,5']], true)).status).toBe(403);
    expect((await api(t.app, supply).post('/vat-tu/nhap-don-trong/excel', {})).status).toBe(400);
    expect((await read(d10.id)).unitWeightKgPerM?.toFixed(4)).toBe('0.6170');
  });
});
