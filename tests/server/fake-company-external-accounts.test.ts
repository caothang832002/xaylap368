// GY-0005 (phiếu góp ý 18/12/2026; docs/59; docs/58 mục G.2): máy demo đã nạp dự án GLC-NA-01 từ TRƯỚC khi tệp có tài khoản nhà cung cấp
// (thêm ở M8-10) nên không đăng nhập được. Lần nạp tới phải mời tài khoản ngoài còn thiếu, không nhân đôi, không đụng tài khoản đã có.
// Để bài chạy nhanh: chỉ nạp đối tác, người dùng, khung dự án GLC-NA-01; các phần khác đánh dấu đã nạp.
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { companyUnits, externalAccountsOf, loadCompanyStep, memoryProgressStore } from '../../app/server/src/seed/fake-company-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const CODE = 'GLC-NA-01';
const SUPPLIER = 'nhacungcap.na01.gialap';
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => p.ma === CODE) };
/** Tệp như máy demo đã nạp: chưa có tài khoản nhà cung cấp. */
const oldData: Json = { ...data, nguoiDung: data.nguoiDung.filter((u: Json) => u.tenDangNhap !== SUPPLIER) };

describe('GY-0005: phần nạp tài khoản ngoài', () => {
  it('mỗi tài khoản ngoài một phần, nối sau cùng; tài khoản của dự án không có trong bộ thì không có phần', () => {
    const names = externalAccountsOf(full).map((u: Json) => `tai-khoan-ngoai:${u.tenDangNhap}`);
    expect(names).toContain(`tai-khoan-ngoai:${SUPPLIER}`);
    expect(companyUnits(full).slice(-names.length)).toEqual(names);
    expect(externalAccountsOf({ ...full, duAn: full.duAn.filter((p: Json) => p.ma !== CODE) })).toEqual([]);
  });
});

describe.skipIf(!hasDatabase)('GY-0005: mời bù tài khoản ngoài cho máy đã nạp từ trước (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gy5')}`;
  const store = memoryProgressStore();
  const opts = () => ({ today: new Date(), suffix, password, budgetMs: 600_000 });
  const usersOf = () =>
    t.prisma.user.findMany({ where: { username: { endsWith: suffix } }, orderBy: { username: 'asc' }, include: { roles: { orderBy: { id: 'asc' } } } });

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-ngoai');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    const needed = ['khung:doi-tac', 'khung:nguoi-dung', `du-an:${CODE}`];
    store.value = { daNap: companyUnits(oldData).filter((u) => !needed.includes(u)), dangDo: [], dangLam: null };
    const first = await loadCompanyStep(client, adminToken, oldData, opts(), store);
    expect(first.daNapLanNay).toEqual(needed);
    expect(first.xong).toBe(true);
  }, 600_000);

  afterAll(async () => {
    await t?.close();
  });

  it('GY-0005: trước khi nạp tiếp không đăng nhập được; sau lần nạp tới đăng nhập được, đúng vai trò, dự án, đối tác; tài khoản khác giữ nguyên', async () => {
    await expect(client.login(`${SUPPLIER}${suffix}`, password)).rejects.toThrow();
    const before = await usersOf();

    const step = await loadCompanyStep(client, adminToken, data, opts(), store);
    expect(step.daNapLanNay).toEqual([`tai-khoan-ngoai:${SUPPLIER}`]);
    expect(step.dangDo).toEqual([]);
    expect(await client.login(`${SUPPLIER}${suffix}`, password)).toBeTruthy();

    const after = await usersOf();
    const added = after.filter((u) => !before.some((b) => b.id === u.id));
    expect(added.map((u) => u.username)).toEqual([`${SUPPLIER}${suffix}`]);
    const project = await t.prisma.project.findUniqueOrThrow({ where: { code: `${CODE}${suffix}` } });
    const partner = await t.prisma.partner.findFirstOrThrow({ where: { code: `GLC-NCC-01${suffix}` } });
    expect(added[0]).toMatchObject({ external: true, partnerId: partner.id });
    expect(added[0]!.roles.map((r) => [r.role, r.projectId])).toEqual([['NHA_CUNG_CAP', project.id]]);
    expect(after.filter((u) => u.id !== added[0]!.id)).toEqual(before);
  }, 300_000);

  it('GY-0005: chạy lại cả bốn phần tài khoản ngoài không nhân đôi, không đổi tài khoản, vai trò, mật khẩu', async () => {
    const before = await usersOf();
    store.value!.daNap = store.value!.daNap.filter((u) => !u.startsWith('tai-khoan-ngoai:'));
    const again = await loadCompanyStep(client, adminToken, data, opts(), store);
    expect(again.daNapLanNay).toHaveLength(externalAccountsOf(data).length);
    expect(await usersOf()).toEqual(before);
  }, 300_000);
});
