// GL-4e (docs/59 mục 2, 3): máy chạy thử đã nạp bộ công ty giả lập từ TRƯỚC khi tệp có thêm tài khoản kỹ thuật hiện trường của
// GLC-HP-01, GLC-QN-01, GLC-LC-01. Lệnh nạp phải bổ sung tài khoản, vai trò theo dự án, nhật ký theo ca và thẻ chấm công – ca máy cho
// dự án còn thiếu — không nạp lại, không nhân đôi phần đã có.
// Để bài chạy nhanh: chỉ dùng một dự án (GLC-HP-01) của tệp; "tệp cũ" là tệp bỏ tài khoản kỹ thuật hiện trường của dự án đó.
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { companyUnits, loadCompanyStep, memoryProgressStore, TIMESHEET_DAYS } from '../../app/server/src/seed/fake-company-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const CODE = 'GLC-HP-01';
const engineer = full.nguoiDung.find((u: Json) => u.vaiTro === 'KY_THUAT_HIEN_TRUONG' && u.duAn.includes(CODE));
/** Tệp mới thu gọn về một dự án. */
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => p.ma === CODE) };
/** Tệp cũ: như trên nhưng chưa có tài khoản kỹ thuật hiện trường của dự án. */
const oldData: Json = { ...data, nguoiDung: data.nguoiDung.filter((u: Json) => u !== engineer) };

describe.skipIf(!hasDatabase)('GL-4e: bổ sung tài khoản, nhật ký, chấm công cho máy đã nạp từ trước (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gl4e')}`;
  const store = memoryProgressStore();
  const opts = () => ({ today: new Date(), suffix, password, budgetMs: 600_000 });

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-bo-sung');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    // Lần nạp với tệp cũ, rồi bỏ dấu các phần bổ sung (máy đã nạp xong TRƯỚC khi lệnh nạp có các phần này).
    const first = await loadCompanyStep(client, adminToken, oldData, opts(), store);
    expect(first.xong).toBe(true);
    store.value!.daNap = store.value!.daNap.filter((u) => !u.startsWith('bo-sung:'));
    // GL-8d (phần văn phòng) có bài riêng; đánh dấu đã nạp để bài này chỉ kiểm phần bổ sung.
    store.value!.daNap.push(...companyUnits(data).filter((u) => u.startsWith('van-phong:')));
  }, 600_000);

  afterAll(async () => {
    await t?.close();
  });

  const counts = async (projectId: string) => ({
    diaries: await t.prisma.siteDiary.count({ where: { projectId } }),
    sheets: await t.prisma.timesheet.count({ where: { projectId } }),
    roles: await t.prisma.roleAssignment.count({ where: { user: { username: { endsWith: suffix } } } }),
    users: await t.prisma.user.count({ where: { username: { endsWith: suffix } } }),
  });

  it('GL-4e: tệp cũ thì dự án chưa có nhật ký, thẻ; tệp mới nạp tiếp thì có tài khoản đúng vai trò ở đúng dự án, nhật ký theo ca và thẻ chấm công đã duyệt', async () => {
    const project = await t.prisma.project.findUniqueOrThrow({ where: { code: `${CODE}${suffix}` } });
    const before = await counts(project.id);
    expect(before.diaries).toBe(0);
    expect(before.sheets).toBe(0);

    const step = await loadCompanyStep(client, adminToken, data, opts(), store);
    // GL-5: tệp mới có kỹ thuật hiện trường nên dự án có thêm phần tiền (nối sau cùng), nạp sau khi đã có nhật ký. GL-5c: thêm phần
    // nhà cung cấp — kho của máy đã nạp không nạp lại (chưa có đơn mua) nên phần này không có gì để làm.
    // GL-5c2: rồi kỳ thanh toán giao thầu theo nhật ký vừa nạp.
    // GL-5d, GL-5d2, GL-5d3: rồi phát sinh, gia hạn; đề trình, tồn tại; hồ sơ vật liệu (dự án có phần tiền). GL-8a: rồi chuỗi mua hàng.
    expect(step.daNapLanNay).toEqual(['bo-sung:tai-khoan', `bo-sung:${CODE}`, `tien:${CODE}`, `tien-ncc:${CODE}`, `tien-thau-phu:${CODE}`, `thay-doi:${CODE}`, `hien-truong:${CODE}`, `vat-lieu:${CODE}`, `mua-hang:${CODE}`]);
    // Hóa đơn của phần GL-5c (đơn mua GL-4d) không có; chuỗi mua hàng GL-8a có đơn mua, hóa đơn riêng (đơn lập từ quyết định chọn báo giá).
    const gl4dOrders = (await t.prisma.purchaseOrder.findMany({ where: { projectId: project.id, quotationAwardId: null }, select: { id: true } })).map((o) => o.id);
    expect(await t.prisma.supplierInvoice.count({ where: { projectId: project.id, purchaseOrderId: { in: gl4dOrders } } })).toBe(0);
    const user = await t.prisma.user.findUniqueOrThrow({ where: { username: `${engineer.tenDangNhap}${suffix}` }, include: { roles: true } });
    expect(user.roles.map((r) => [r.role, r.projectId])).toEqual([['KY_THUAT_HIEN_TRUONG', project.id]]);

    const p = data.duAn[0];
    const diaries = await t.prisma.siteDiary.findMany({ where: { projectId: project.id } });
    expect(diaries).toHaveLength(p.kichBan.soNgayNhatKy + (p.caLamViec.length - 1) * Math.min(p.kichBan.soNgayNhatKy, 30));
    expect(diaries.every((d) => d.authorId === user.id)).toBe(true);
    expect(diaries.some((d) => d.status === 'DA_XAC_NHAN')).toBe(true);
    const sheets = await t.prisma.timesheet.findMany({ where: { projectId: project.id } });
    expect(new Set(sheets.map((s) => s.date.toISOString().slice(0, 10))).size).toBe(TIMESHEET_DAYS);
    expect(sheets.every((s) => s.status === 'DA_DUYET' && s.authorId === user.id && s.approvedById !== user.id)).toBe(true);
  }, 300_000);

  it('GL-4e: chạy lại các phần bổ sung không nhân đôi tài khoản, vai trò, nhật ký, thẻ', async () => {
    const project = await t.prisma.project.findUniqueOrThrow({ where: { code: `${CODE}${suffix}` } });
    const before = await counts(project.id);
    store.value!.daNap = store.value!.daNap.filter((u) => !u.startsWith('bo-sung:'));
    // GL-8d (phần văn phòng) có bài riêng; đánh dấu đã nạp để bài này chỉ kiểm phần bổ sung.
    store.value!.daNap.push(...companyUnits(data).filter((u) => u.startsWith('van-phong:')));
    const again = await loadCompanyStep(client, adminToken, data, opts(), store);
    expect(again.daNapLanNay).toEqual(['bo-sung:tai-khoan', `bo-sung:${CODE}`]);
    expect(await counts(project.id)).toEqual(before);
  }, 300_000);
});
