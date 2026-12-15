// GL-5c2 (docs/59 mục 3, 4; docs/43): kỳ thanh toán hợp đồng giao thầu (thầu phụ) của bộ công ty giả lập — nghiệm thu khối lượng
// thầu phụ theo nhật ký đã xác nhận của dòng hợp đồng cha, kỳ thanh toán qua đúng API (chiều giao thầu), kỳ chốt vào sổ chi phí thầu
// phụ và được chi trả, kỳ sau chờ duyệt. Để bài chạy nhanh: NA-04 và QN-01.
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { subcontractCumulative, subcontractStates, toBp4 } from '../../app/server/src/seed/fake-company-money.js';
import { companyUnits, loadCompanyStep, memoryProgressStore, moneyProjects } from '../../app/server/src/seed/fake-company-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const CODES = ['GLC-NA-04', 'GLC-QN-01'];
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => CODES.includes(p.ma)) };

describe('GL-5c2: chọn dự án, khối lượng thầu phụ theo tỷ lệ', () => {
  it('GL-5c2: 11 dự án đang thi công có nhật ký và hợp đồng giao thầu có phần thầu phụ, nối sau cùng; khối lượng, trạng thái kỳ', () => {
    const units = companyUnits(full).filter((u) => u.startsWith('tien-thau-phu:'));
    expect(units).toEqual(moneyProjects(full).map((p: Json) => `tien-thau-phu:${p.ma}`));
    // Liền nhau, sau mọi phần nhà cung cấp (GL-5c3 nối thêm phần chi phí sau đó).
    const all = companyUnits(full);
    const at = all.indexOf(units[0]);
    expect(all.slice(at, at + units.length)).toEqual(units);
    expect(at).toBeGreaterThan(Math.max(...all.map((u, i) => (u.startsWith('tien-ncc:') ? i : -1))));
    // Dòng cha 100 đã làm 40 → dòng giao thầu 30 làm 12; làm tròn xuống 3 chữ số lẻ; không vượt khối lượng giao thầu.
    expect(subcontractCumulative(toBp4('40'), toBp4('100'), toBp4('30'))).toBe(toBp4('12'));
    expect(subcontractCumulative(toBp4('1'), toBp4('3'), toBp4('1'))).toBe(toBp4('0.333'));
    expect(subcontractCumulative(toBp4('120'), toBp4('100'), toBp4('30'))).toBe(toBp4('30'));
    expect(subcontractCumulative(0n, toBp4('100'), toBp4('30'))).toBe(0n);
    expect(subcontractStates(1)).toEqual(['CHOT']);
    expect(subcontractStates(2)).toEqual(['CHOT', 'CHO_DUYET']);
  });
});

describe.skipIf(!hasDatabase)('GL-5c2: nạp kỳ thanh toán giao thầu qua API (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gl5c2')}`;
  const store = memoryProgressStore();
  const workerQueries: string[] = [];

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const { call } = client;
    client.call = (method, path, body, token) => {
      if (method === 'GET' && path.startsWith('/cong-nhan?')) workerQueries.push(path);
      return call(method, path, body, token);
    };
    const adminName = uniq('nap-tp');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    const r = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 900_000 }, store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
  }, 900_000);

  afterAll(async () => {
    await t?.close();
  });

  it('GL-5c2: mỗi hợp đồng giao thầu có kỳ chốt (đã chi đủ, vào sổ chi phí thầu phụ) và kỳ cuối chờ duyệt; nghiệm thu không vượt khối lượng giao thầu', async () => {
    let subsWithPeriods = 0;
    for (const code of CODES) {
      const project = await t.prisma.project.findUniqueOrThrow({ where: { code: `${code}${suffix}` } });
      const subs = await t.prisma.contract.findMany({ where: { projectId: project.id, direction: 'GIAO_THAU' } });
      expect(subs.length).toBe(data.duAn.find((p: Json) => p.ma === code).hopDongGiaoThau.length);
      for (const sub of subs) {
        const periods = await t.prisma.paymentPeriod.findMany({ where: { contractId: sub.id }, orderBy: { periodNo: 'asc' } });
        if (!periods.length) continue;
        subsWithPeriods += 1;
        expect(periods.map((p) => p.status)).toEqual(periods.length === 1 ? ['DA_CHOT'] : ['DA_CHOT', 'CHO_DUYET']);
        expect(sub.regimeStatus).toBe('DA_XAC_NHAN');
        const records = await t.prisma.acceptanceRecord.findMany({ where: { contractId: sub.id }, include: { lines: true } });
        expect(records).toHaveLength(periods.length);
        expect(records.every((r) => r.status === 'DA_KY')).toBe(true);
        const qty = new Map((await t.prisma.boqLine.findMany({ where: { contractId: sub.id } })).map((l) => [l.lineKey, toBp4(l.quantity.toFixed(4))]));
        const accepted = new Map<string, bigint>();
        for (const r of records) for (const l of r.lines) accepted.set(l.boqLineKey, (accepted.get(l.boqLineKey) ?? 0n) + toBp4(l.quantity.toFixed(4)));
        for (const [key, q] of accepted) expect(q <= (qty.get(key) ?? 0n)).toBe(true);
        // Kỳ chốt: chi trả đủ phần được chấp nhận; có bút toán sổ chi phí thầu phụ.
        const closed = periods[0];
        const paid = await t.prisma.cashAllocation.aggregate({ where: { paymentPeriodId: closed.id }, _sum: { amount: true } });
        expect((paid._sum.amount ?? 0n) > 0n).toBe(true);
        expect((paid._sum.amount ?? 0n) <= (closed.acceptedAmount ?? 0n)).toBe(true);
        expect(await t.prisma.costEntry.count({ where: { projectId: project.id, source: 'THAU_PHU', sourceId: { startsWith: `${closed.id}/` } } })).toBeGreaterThan(0);
      }
    }
    expect(subsWithPeriods).toBeGreaterThanOrEqual(3);
  });

  it('GD-22e: danh sách công nhân luôn hỏi theo hậu tố của bộ đang nạp hoặc theo tổ đội (API trả tối đa 5.000 dòng, cơ sở dữ liệu thử dùng chung có thể vượt)', () => {
    expect(workerQueries.length).toBeGreaterThan(0);
    for (const path of workerQueries) expect(path).toMatch(/[?&](tim|toDoiId)=[^&]+/);
  });

  it('GL-5c2: chạy lại không nhân đôi kỳ, biên bản, lần chi', async () => {
    const ids = (await t.prisma.project.findMany({ where: { code: { endsWith: suffix } }, select: { id: true } })).map((x) => x.id);
    const mine = { projectId: { in: ids } };
    const count = () => Promise.all([t.prisma.paymentPeriod.count({ where: mine }), t.prisma.acceptanceRecord.count({ where: mine }), t.prisma.cashEntry.count({ where: mine })]);
    const before = await count();
    store.value!.daNap = store.value!.daNap.filter((u) => !u.startsWith('tien-thau-phu:'));
    const again = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 600_000 }, store);
    expect(again.dangDo).toEqual(CODES.map((c) => `tien-thau-phu:${c}`));
    expect(await count()).toEqual(before);
  }, 300_000);
});
