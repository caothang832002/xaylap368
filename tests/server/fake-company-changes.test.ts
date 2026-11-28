// GL-5d (docs/59 mục 3, 4; docs/47): phát sinh và gia hạn của bộ công ty giả lập ở các trạng thái — HT-01 (tình huống
// PHAT_SINH_CHO_CHAP_THUAN) đã gửi chờ chủ đầu tư; dự án khác lần lượt chấp thuận / chờ duyệt / nháp / không chấp thuận. Người lập
// không tự duyệt; chỉ thay đổi đã chấp thuận mới được đưa vào kỳ thanh toán (TC-PL-018). Để bài chạy nhanh: HT-01 và NA-02.
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { changeStates, variationQuantity } from '../../app/server/src/seed/fake-company-changes.js';
import { toBp4 } from '../../app/server/src/seed/fake-company-money.js';
import { companyUnits, loadCompanyStep, memoryProgressStore, moneyProjects } from '../../app/server/src/seed/fake-company-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const CODES = ['GLC-HT-01', 'GLC-NA-02'];
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => CODES.includes(p.ma)) };

describe('GL-5d: chọn dự án, trạng thái phát sinh – gia hạn', () => {
  it('GL-5d: 11 dự án có phần tiền có phần thay đổi, nối sau cùng; chỉ dự án của kịch bản có thay đổi chờ chủ đầu tư chấp thuận', () => {
    const units = companyUnits(full).filter((u) => u.startsWith('thay-doi:'));
    expect(units).toEqual(moneyProjects(full).map((p: Json) => `thay-doi:${p.ma}`));
    expect(units).toHaveLength(11);
    const all = companyUnits(full);
    const at = all.indexOf(units[0]);
    expect(all.slice(at, at + units.length)).toEqual(units);
    expect(at).toBeGreaterThan(Math.max(...all.map((u, i) => (u.startsWith('chi-phi:') ? i : -1))));
    expect(changeStates(true, -1)).toEqual({ phatSinh: 'DA_GUI', giaHan: 'DA_GUI' });
    const cycle = Array.from({ length: 10 }, (_, i) => changeStates(false, i));
    expect(cycle.slice(0, 4).map((s) => s.phatSinh)).toEqual(['CHAP_THUAN', 'CHO_DUYET', 'NHAP', 'KHONG_CHAP_THUAN']);
    expect(cycle.slice(0, 3).map((s) => s.giaHan)).toEqual(['CHAP_THUAN', 'NHAP', null]);
    expect(cycle.some((s) => s.phatSinh === 'DA_GUI' || s.giaHan === 'DA_GUI')).toBe(false);
    // Thêm 10% khối lượng dòng, làm tròn xuống 3 chữ số lẻ; tối thiểu 0,001.
    expect(variationQuantity(toBp4('125.5'))).toBe(toBp4('12.55'));
    expect(variationQuantity(toBp4('1.2345'))).toBe(toBp4('0.123'));
    expect(variationQuantity(toBp4('0.001'))).toBe(toBp4('0.001'));
    const pending = full.duAn.filter((p: Json) => (p.tinhHuong ?? []).includes('PHAT_SINH_CHO_CHAP_THUAN')).map((p: Json) => p.ma);
    expect(pending).toEqual(['GLC-HT-01']);
  });
});

describe.skipIf(!hasDatabase)('GL-5d: nạp phát sinh, gia hạn qua API (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gl5d')}`;
  const store = memoryProgressStore();

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-td');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    const r = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 900_000 }, store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
  }, 900_000);

  afterAll(async () => {
    await t?.close();
  });

  const changesOf = async (code: string) => {
    const project = await t.prisma.project.findUniqueOrThrow({ where: { code: `${code}${suffix}` } });
    const main = await t.prisma.contract.findFirstOrThrow({ where: { projectId: project.id, direction: 'NHAN_THAU' } });
    const rows = await t.prisma.contractChange.findMany({ where: { projectId: project.id } });
    return { main, rows, byKind: (k: string) => rows.find((r) => r.kind === k)! };
  };

  it('GL-5d: HT-01 có phát sinh và gia hạn đã gửi chờ chủ đầu tư (đã thông báo, chưa được thanh toán); NA-02 được chấp thuận, có văn bản quyết định', async () => {
    const ht = await changesOf('GLC-HT-01');
    expect(ht.rows.map((r) => [r.kind, r.status]).sort()).toEqual([['GIA_HAN', 'DA_GUI'], ['PHAT_SINH', 'DA_GUI']]);
    const na = await changesOf('GLC-NA-02');
    // NA-02 là dự án đầu tiên (thứ tự 0) không có tình huống chờ chấp thuận trong bộ dữ liệu của bài.
    expect(na.rows.map((r) => [r.kind, r.status]).sort()).toEqual([['GIA_HAN', 'CHAP_THUAN'], ['PHAT_SINH', 'CHAP_THUAN']]);
    for (const set of [ht, na]) {
      const variation = set.byKind('PHAT_SINH');
      expect(variation.contractId).toBe(set.main.id);
      expect(variation.notifiedDate).not.toBeNull();
      expect(variation.proposedAmount > 0n).toBe(true);
      // Dưới 5% giá hợp đồng và 2 tỷ: chỉ một cấp duyệt (giám đốc dự án), người duyệt khác người lập.
      expect(variation.proposedAmount * 100n < set.main.value * 5n).toBe(true);
      const steps = await t.prisma.approvalStep.findMany({ where: { request: { docType: 'THAY_DOI_HOP_DONG', docId: variation.id } } });
      expect(steps.length).toBe(1);
      expect(steps.every((s) => s.decision === 'DUYET' && s.userId !== variation.createdById)).toBe(true);
      const ext = await t.prisma.contractChangeTimeLine.findMany({ where: { changeId: set.byKind('GIA_HAN').id } });
      expect(ext.map((l) => l.days)).toEqual([15]);
    }
    expect(ht.rows.every((r) => r.decisionDocument === null)).toBe(true);
    expect(na.rows.every((r) => r.decisionDocument !== null && r.decisionResult === 'CHAP_THUAN')).toBe(true);
    expect((await t.prisma.contractChangeTimeLine.findFirstOrThrow({ where: { changeId: na.byKind('GIA_HAN').id } })).approvedDays).toBe(15);
  });

  it('GL-5d: chạy lại không nhân đôi thay đổi', async () => {
    const ids = (await t.prisma.project.findMany({ where: { code: { endsWith: suffix } }, select: { id: true } })).map((x) => x.id);
    const count = () => t.prisma.contractChange.count({ where: { projectId: { in: ids } } });
    const before = await count();
    store.value!.daNap = store.value!.daNap.filter((u) => !u.startsWith('thay-doi:'));
    const again = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 600_000 }, store);
    expect(again.dangDo.sort()).toEqual(CODES.map((c) => `thay-doi:${c}`).sort());
    expect(await count()).toEqual(before);
  }, 300_000);
});
