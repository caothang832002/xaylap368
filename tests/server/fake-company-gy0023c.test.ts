// GY-0023c (phiếu góp ý GY-0023 mở lại 22/12): Tem vị trí, gắn hồ sơ, gõ "ban giao mat bang" ở GLC-NA-01 báo không có hồ sơ khớp. Dự án
// trên bản demo tạo ngày 28/11, trước khi dự án có thư mục hồ sơ (M27-1, 30/11), nên phần `anh:` bỏ qua hồ sơ mẫu. Bài này dựng lại đúng
// tình huống (dự án không có thư mục), rồi nạp bù: có thư mục, có hồ sơ, tìm ra; chạy lại không tạo trùng. Mọi số liệu là giả lập.
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { companyUnits, GY0023_UNIT, lateUnits, loadCompanyStep, memoryProgressStore } from '../../app/server/src/seed/fake-company-loader.js';
import { SAMPLE_DOC_NAME } from '../../app/server/src/seed/fake-company-media.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const CODE = 'GLC-NA-01';
const UNIT = GY0023_UNIT;
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => p.ma === CODE) };
const NEEDED = ['khung:doi-tac', 'khung:nguoi-dung', 'khung:vat-tu', `du-an:${CODE}`];

it('GY-0023c: có đúng một phần nạp bù hồ sơ, thuộc nhóm nạp sau nên máy đã nạp xong vẫn nạp', () => {
  expect(lateUnits(companyUnits(full)).filter((u) => u === GY0023_UNIT)).toHaveLength(1);
});

describe.skipIf(!hasDatabase)('GY-0023c: nạp bù hồ sơ mẫu (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  let projectId = '';
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gy23c')}`;
  const store = memoryProgressStore();
  const run = () => loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 600_000 }, store);
  const docs = () => t.prisma.projectDocument.findMany({ where: { projectId }, include: { versions: true } });
  const search = async (q: string) => {
    const token = await client.login(`kt.na01.gialap${suffix}`, password);
    return (await client.call('GET', `/kho-ho-so/tim?duAnId=${projectId}&q=${encodeURIComponent(q)}`, {}, token)) as { ketQua: { ten: string }[] };
  };

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-gy23c');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    store.value = { daNap: companyUnits(data).filter((u) => !NEEDED.includes(u)), dangDo: [], dangLam: null };
    expect((await run()).xong).toBe(true);
    projectId = (await t.prisma.project.findUniqueOrThrow({ where: { code: `${CODE}${suffix}` } })).id;
    // Như dự án tạo trước M27-1: không có thư mục nào.
    await t.prisma.projectFolder.deleteMany({ where: { projectId, parentId: { not: null } } });
    await t.prisma.projectFolder.deleteMany({ where: { projectId } });
  }, 900_000);

  afterAll(async () => {
    await t?.close();
  });

  it('trước khi bù tìm ra 0; bù xong có thư mục, 6 hồ sơ (một hồ sơ hai phiên bản), "ban giao mat bang" tìm ra biên bản', async () => {
    expect((await search('ban giao mat bang')).ketQua).toEqual([]);
    store.value!.daNap = store.value!.daNap.filter((u) => u !== UNIT);
    const r = await run();
    expect(r.daNapLanNay).toEqual([UNIT]);
    expect(await t.prisma.projectFolder.count({ where: { projectId } })).toBeGreaterThanOrEqual(15);
    const rows = await docs();
    expect(rows).toHaveLength(6);
    expect(rows.filter((d) => d.versions.length === 2).map((d) => d.name)).toEqual(['Biện pháp thi công tổng thể']);
    expect((await search('ban giao mat bang')).ketQua.map((h) => h.ten)).toEqual([SAMPLE_DOC_NAME]);
  }, 600_000);

  it('chạy lại không tạo trùng', async () => {
    const before = await docs();
    store.value!.daNap = store.value!.daNap.filter((u) => u !== UNIT);
    await run();
    expect((await docs()).map((d) => d.id).sort()).toEqual(before.map((d) => d.id).sort());
    expect((await docs()).flatMap((d) => d.versions)).toHaveLength(7);
  }, 600_000);
});
