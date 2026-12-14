// GL-5c (docs/59 mục 3, 4; docs/45 M9-4): hóa đơn nhà cung cấp theo đơn mua đã nhập kho (GL-4d) và chi trả trong bộ công ty giả
// lập. Hóa đơn đúng số lượng, đơn giá, thuế của đơn (khớp ba chiều), kế toán trưởng duyệt trả; dự án có tình huống
// `NHA_CUNG_CAP_CHO_TRA` (NA-01) còn hóa đơn đến hạn chưa trả, dự án khác trả đủ. Để bài chạy nhanh: NA-01 và NA-04.
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { companyUnits, loadCompanyStep, memoryProgressStore, operatingProjects, supplierInvoicePlan, supplierProjects } from '../../app/server/src/seed/fake-company-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const CODES = ['GLC-NA-01', 'GLC-NA-04'];
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => CODES.includes(p.ma)) };

describe('GL-5c: chọn dự án và ngày hóa đơn', () => {
  it('GL-5c: dự án có kho công trình và nhật ký có phần nhà cung cấp, nối sau cùng; ngày hóa đơn, hạn, ngày chi', () => {
    const codes = supplierProjects(full).map((p: Json) => p.ma);
    expect(codes).toHaveLength(11);
    expect(codes).not.toContain('GLC-QB-01'); // tạm dừng, không có nhật ký nên không có đơn mua
    expect(operatingProjects(full).map((p: Json) => p.ma)).toContain('GLC-QB-01');
    expect(companyUnits(full).filter((u) => u.startsWith('tien-ncc:'))).toEqual(codes.map((c: string) => `tien-ncc:${c}`));
    expect(companyUnits(full).indexOf('tien-ncc:GLC-NA-01')).toBeGreaterThan(companyUnits(full).lastIndexOf('tien:GLC-SL-01'));
    expect(supplierInvoicePlan('2026-11-14', '2026-11-29', false)).toEqual({ ngay: '2026-11-17', han: '2026-12-17', ngayChi: '2026-11-24' });
    expect(supplierInvoicePlan('2026-11-14', '2026-11-29', true)).toEqual({ ngay: '2026-11-17', han: '2026-11-22', ngayChi: null });
    // Đơn quá gần hôm nay: hóa đơn không sau hôm nay; hạn của tình huống chờ trả không trước ngày hóa đơn.
    expect(supplierInvoicePlan('2026-11-28', '2026-11-29', true)).toEqual({ ngay: '2026-11-29', han: '2026-11-29', ngayChi: null });
    expect(supplierInvoicePlan('2026-11-28', '2026-11-29', false).ngayChi).toBe('2026-11-29');
  });
});

describe.skipIf(!hasDatabase)('GL-5c: nạp hóa đơn, chi trả nhà cung cấp qua API (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gl5c')}`;
  const store = memoryProgressStore();
  const projectOf = (code: string) => t.prisma.project.findUniqueOrThrow({ where: { code: `${code}${suffix}` } });

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-ncc');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    // GL-8a (chuỗi mua hàng có báo giá, nối sau cùng) có đơn mua, hóa đơn riêng của nó; bài này kiểm phần GL-5c nên đánh dấu GL-8a đã
    // nạp để lệnh nạp bỏ qua. GL-8a có bài riêng (fake-company-procurement.test.ts).
    // GL-8e (kế toán, dự thầu, bảo hiểm…) cũng nối sau cùng và có bài riêng (fake-company-finance.test.ts) nên cũng đánh dấu đã nạp.
    store.value = { daNap: companyUnits(data).filter((u) => u.startsWith('mua-hang:') || u.startsWith('tai-chinh:')), dangDo: [], dangLam: null };
    const r = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 900_000 }, store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
  }, 900_000);

  afterAll(async () => {
    await t?.close();
  });

  it('GL-5c: mỗi đơn mua đã duyệt có đúng một hóa đơn đã duyệt trả, giá trị bằng đơn (nhập đủ), không còn hàng về chưa có hóa đơn', async () => {
    for (const code of CODES) {
      const project = await projectOf(code);
      const orders = await t.prisma.purchaseOrder.findMany({ where: { projectId: project.id, status: { in: ['DA_DUYET', 'DA_DONG'] } } });
      expect(orders.length).toBeGreaterThan(0);
      const invoices = await t.prisma.supplierInvoice.findMany({ where: { projectId: project.id } });
      expect(invoices.map((i) => i.purchaseOrderId).sort()).toEqual(orders.map((o) => o.id).sort());
      for (const o of orders) {
        const inv = invoices.find((i) => i.purchaseOrderId === o.id)!;
        expect(inv.status).toBe('DA_DUYET');
        expect(inv.totalAmount).toBe(o.total);
        expect(inv.supplierId).toBe(o.supplierId);
      }
    }
  });

  it('GL-5c: công nợ nhà cung cấp — NA-04 đã trả đủ; NA-01 còn hóa đơn đến hạn chưa trả (nhà cung cấp chờ trả)', async () => {
    const boss = data.nguoiDung.find((u: Json) => u.vaiTro === 'BAN_GIAM_DOC');
    const token = await client.login(`${boss.tenDangNhap}${suffix}`, password);
    const debt = async (code: string) => (await client.call('GET', `/du-an/${(await projectOf(code)).id}/cong-no-nha-cung-cap`, {}, token)).tong;

    const na04 = await debt('GLC-NA-04');
    expect(BigInt(na04.hoaDonDuocDuyetTra) > 0n).toBe(true);
    expect(BigInt(na04.conPhaiTra)).toBe(0n);
    expect(BigInt(na04.daChi)).toBe(BigInt(na04.hoaDonDuocDuyetTra));
    expect(BigInt(na04.traTruoc)).toBe(0n);

    const na01 = await debt('GLC-NA-01');
    expect(BigInt(na01.conPhaiTra)).toBe(BigInt(na01.hoaDonDuocDuyetTra));
    expect(BigInt(na01.conPhaiTra) > 0n).toBe(true);
    expect(BigInt(na01.tuoiNo.CHUA_DEN_HAN)).toBe(0n);
    expect(BigInt(na01.tuoiNo.CHUA_CO_HAN)).toBe(0n);
    for (const code of CODES) expect(BigInt((await debt(code)).hangVeChuaHoaDon)).toBe(0n);
  });

  it('GL-5c: chạy lại không nhân đôi hóa đơn, lần chi', async () => {
    const ids = (await t.prisma.project.findMany({ where: { code: { endsWith: suffix } }, select: { id: true } })).map((x) => x.id);
    const mine = { projectId: { in: ids } };
    const count = () => Promise.all([t.prisma.supplierInvoice.count({ where: mine }), t.prisma.supplierPayment.count({ where: mine })]);
    const before = await count();
    store.value!.daNap = store.value!.daNap.filter((u) => !u.startsWith('tien-ncc:'));
    const again = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 600_000 }, store);
    expect(again.dangDo).toEqual(supplierProjects(data).map((p: Json) => `tien-ncc:${p.ma}`));
    expect(await count()).toEqual(before);
  }, 300_000);
});
