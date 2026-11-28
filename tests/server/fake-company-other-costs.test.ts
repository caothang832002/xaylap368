// GL-5c3 (docs/59 mục 3, 4; docs/48 mục 4.5): chi phí chung công trường của bộ công ty giả lập — kế toán ghi tay vào sổ chi phí theo
// dòng khoản mục CPC của dự toán nội bộ đã duyệt, dưới dự toán; dự án vượt chi phí (NA-03, vật liệu) vẫn vượt đúng khoản mục đó.
// Để bài chạy nhanh: NA-03 và NA-02.
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { otherCostPlan } from '../../app/server/src/seed/fake-company-money.js';
import { companyUnits, loadCompanyStep, memoryProgressStore } from '../../app/server/src/seed/fake-company-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const CODES = ['GLC-NA-03', 'GLC-NA-02'];
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => CODES.includes(p.ma)) };

describe('GL-5c3: chọn dự án, kế hoạch bút toán chi phí chung', () => {
  it('GL-5c3: mọi dự án đang thi công có phần chi phí, nối sau cùng; chia 3 khoản, làm tròn xuống, dưới dự toán (vượt khi kịch bản CHUNG)', () => {
    const units = companyUnits(full).filter((u) => u.startsWith('chi-phi:'));
    expect(units).toEqual(full.duAn.filter((p: Json) => p.giaiDoan === 'DANG_THI_CONG').map((p: Json) => `chi-phi:${p.ma}`));
    expect(units).toHaveLength(11);
    const all = companyUnits(full);
    const at = all.indexOf(units[0]);
    expect(all.slice(at, at + units.length)).toEqual(units);
    expect(at).toBeGreaterThan(Math.max(...all.map((u, i) => (u.startsWith('tien-thau-phu:') ? i : -1))));

    // 1.000.000 × 30% × 90% = 270.000 → 40% / 35% / phần dư; ngày đầu, giữa, cuối.
    const plan = otherCostPlan([{ hangMucId: 'a', soTien: 1_000_000n }, { hangMucId: 'b', soTien: 0n }, { hangMucId: null, soTien: 333n }], 30, false, '2026-10-01', '2026-10-31');
    expect(plan.filter((e) => e.hangMucId === 'a').map((e) => [e.ngay, e.soTien])).toEqual([['2026-10-01', 108_000n], ['2026-10-16', 94_500n], ['2026-10-31', 67_500n]]);
    expect(plan.some((e) => e.hangMucId === 'b')).toBe(false);
    // 333 × 30 × 90 ÷ 10.000 = 89 (làm tròn xuống): 35, 31, 23 — cộng đúng bằng 89.
    expect(plan.filter((e) => e.hangMucId === null).map((e) => e.soTien)).toEqual([35n, 31n, 23n]);
    // Kịch bản vượt chi phí chung: dòng đầu 108% dự toán, dòng sau vẫn dưới.
    const over = otherCostPlan([{ hangMucId: 'a', soTien: 1_000_000n }, { hangMucId: 'c', soTien: 1_000_000n }], 30, true, '2026-10-01', '2026-10-01');
    expect(over.filter((e) => e.hangMucId === 'a').reduce((s, e) => s + e.soTien, 0n)).toBe(1_080_000n);
    expect(over.filter((e) => e.hangMucId === 'c').reduce((s, e) => s + e.soTien, 0n)).toBe(270_000n);
    expect(new Set(over.map((e) => e.ngay))).toEqual(new Set(['2026-10-01']));
  });
});

describe.skipIf(!hasDatabase)('GL-5c3: nạp chi phí chung qua API (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gl5c3')}`;
  const store = memoryProgressStore();

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-cp');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    const r = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 900_000 }, store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
  }, 900_000);

  afterAll(async () => {
    await t?.close();
  });

  /** Tổng theo (hạng mục, khoản mục) của dự toán đã duyệt và của sổ chi phí. */
  const sums = async (projectId: string, code: string) => {
    const costCode = await t.prisma.costCode.findFirstOrThrow({ where: { code } });
    const budget = await t.prisma.costBudget.findFirstOrThrow({ where: { projectId, status: 'DA_DUYET' }, orderBy: { version: 'desc' } });
    const lines = await t.prisma.costBudgetLine.findMany({ where: { budgetId: budget.id, costCodeId: costCode.id } });
    const entries = await t.prisma.costEntry.findMany({ where: { projectId, costCodeId: costCode.id } });
    const cells = new Map<string, { budget: bigint; actual: bigint }>();
    const cell = (w: string | null) => cells.get(w ?? '') ?? (cells.set(w ?? '', { budget: 0n, actual: 0n }), cells.get(w ?? '')!);
    for (const l of lines) cell(l.wbsNodeId).budget += l.amount;
    for (const e of entries) cell(e.wbsNodeId).actual += e.amount;
    return { lines, entries, cells };
  };

  it('GL-5c3: mỗi dòng dự toán chi phí chung có 3 bút toán ghi tay của kế toán, có chứng từ, dưới dự toán; NA-03 vẫn vượt ở vật liệu', async () => {
    for (const code of CODES) {
      const p = data.duAn.find((x: Json) => x.ma === code);
      const project = await t.prisma.project.findUniqueOrThrow({ where: { code: `${code}${suffix}` } });
      const { lines, entries, cells } = await sums(project.id, 'CPC');
      expect(lines.length).toBeGreaterThan(0);
      const mine = entries.filter((e) => (e.reference ?? '').startsWith(`GLC-CPK-${code}${suffix}-`));
      expect(mine).toHaveLength(3 * lines.filter((l) => l.amount > 0n).length);
      expect(mine.every((e) => e.source === 'NHAP_TAY' && e.amount > 0n && e.createdById !== null)).toBe(true);
      const accountant = await t.prisma.user.findUniqueOrThrow({ where: { id: mine[0].createdById! }, include: { roles: true } });
      expect(accountant.roles.some((r) => r.role === 'KE_TOAN')).toBe(true);
      expect(mine.every((e) => e.entryDate.toISOString().slice(0, 10) < new Date().toISOString().slice(0, 10))).toBe(true);
      // Tổng đúng bằng kế hoạch (dự toán × tỷ lệ thực tế × 90%, làm tròn xuống) và mọi ô chi phí chung dưới dự toán.
      const expected = lines.reduce((s, l) => s + (l.amount * BigInt(p.kichBan.tienDoThucTePhanTram) * 90n) / 10_000n, 0n);
      expect(mine.reduce((s, e) => s + e.amount, 0n)).toBe(expected);
      for (const c of cells.values()) expect(c.actual < c.budget).toBe(true);
    }
    // NA-03 (kịch bản vượt chi phí khoản mục vật liệu): có ô vật liệu vượt dự toán; NA-02 không có kịch bản nên ô vật liệu không vượt vì bút toán ghi tay.
    const na03 = await t.prisma.project.findUniqueOrThrow({ where: { code: `GLC-NA-03${suffix}` } });
    expect([...(await sums(na03.id, 'VL')).cells.values()].some((c) => c.budget > 0n && c.actual > c.budget)).toBe(true);
    const na02 = await t.prisma.project.findUniqueOrThrow({ where: { code: `GLC-NA-02${suffix}` } });
    expect((await sums(na02.id, 'VL')).entries.some((e) => e.source === 'NHAP_TAY')).toBe(false);
  });

  it('GL-5c3: chạy lại không nhân đôi bút toán', async () => {
    const ids = (await t.prisma.project.findMany({ where: { code: { endsWith: suffix } }, select: { id: true } })).map((x) => x.id);
    const count = () => t.prisma.costEntry.count({ where: { projectId: { in: ids } } });
    const before = await count();
    store.value!.daNap = store.value!.daNap.filter((u) => !u.startsWith('chi-phi:'));
    const again = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 600_000 }, store);
    expect(again.dangDo).toEqual(CODES.map((c) => `chi-phi:${c}`).sort((a, b) => companyUnits(data).indexOf(a) - companyUnits(data).indexOf(b)));
    expect(await count()).toEqual(before);
  }, 300_000);
});
