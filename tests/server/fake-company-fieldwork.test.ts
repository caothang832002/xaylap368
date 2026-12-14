// GL-5d2 (docs/59 mục 3, 4; docs/46 mục M10): đề trình và tồn tại hiện trường của bộ công ty giả lập ở các trạng thái — kỹ thuật hiện
// trường lập, trình, mở, báo sửa (kèm ảnh giả lập); chỉ huy trưởng ghi nhận hộ câu trả lời của tư vấn giám sát (có tên người trả lời)
// và đóng tồn tại (người mở không tự đóng tồn tại chất lượng). Để bài chạy nhanh: NA-02 (thứ chẵn) và NA-04 (thứ lẻ).
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { fieldworkPlan } from '../../app/server/src/seed/fake-company-fieldwork.js';
import { companyUnits, lateUnits, loadCompanyStep, memoryProgressStore, moneyProjects } from '../../app/server/src/seed/fake-company-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const CODES = ['GLC-NA-02', 'GLC-NA-04'];
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => CODES.includes(p.ma)) };
const day = (d: Date) => d.toISOString().slice(0, 10);

describe('GL-5d2: chọn dự án, kế hoạch đề trình – tồn tại', () => {
  it('GL-5d2: 11 dự án có phần tiền có phần hiện trường, nối sau cùng; dự án thứ chẵn có tồn tại quá hạn và đề trình không chấp thuận', () => {
    const units = companyUnits(full).filter((u) => u.startsWith('hien-truong:'));
    expect(units).toEqual(moneyProjects(full).map((p: Json) => `hien-truong:${p.ma}`));
    expect(units).toHaveLength(11);
    const all = companyUnits(full);
    const at = all.indexOf(units[0]);
    expect(all.slice(at, at + units.length)).toEqual(units);
    expect(at).toBeGreaterThan(Math.max(...all.map((u, i) => (u.startsWith('thay-doi:') ? i : -1))));
    const even = fieldworkPlan(0);
    const odd = fieldworkPlan(1);
    expect(even.deTrinh.map((s) => s.trangThai)).toEqual(['CHAP_THUAN', 'CHAP_THUAN_CO_Y_KIEN', 'CHO_TRA_LOI', 'KHONG_CHAP_THUAN']);
    expect(odd.deTrinh.map((s) => s.trangThai)).toEqual(['CHAP_THUAN', 'CHAP_THUAN_CO_Y_KIEN', 'CHO_TRA_LOI', 'NHAP']);
    expect(even.tonTai.filter((i) => i.trangThai === 'MO' && i.hanSuaNgay < 0)).toHaveLength(1);
    expect(odd.tonTai.some((i) => i.hanSuaNgay < 0)).toBe(false);
    expect(even.tonTai.map((i) => i.trangThai)).toEqual(['MO', 'MO', 'DA_SUA', 'DONG']);
    // Tồn tại đã đóng là loại chất lượng: phải có người khác người mở đóng (IAM-02).
    expect(even.tonTai.find((i) => i.trangThai === 'DONG')!.loai).toBe('CHAT_LUONG');
  });
});

describe.skipIf(!hasDatabase)('GL-5d2: nạp đề trình, tồn tại qua API (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gl5d2')}`;
  const store = memoryProgressStore();

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-ht');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    // Các phần GL-8 (nối sau cùng) thêm dữ liệu vào cùng dự án; bài này kiểm phần cũ nên đánh dấu các phần GL-8 đã nạp để lệnh nạp bỏ
    // qua. Mỗi đợt GL-8 có bài riêng.
    store.value = { daNap: lateUnits(companyUnits(data)), dangDo: [], dangLam: null };
    const r = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 900_000 }, store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
  }, 900_000);

  afterAll(async () => {
    await t?.close();
  });

  it('GL-5d2: đề trình đủ trạng thái, câu trả lời ghi nhận hộ có tên tư vấn giám sát; tồn tại mở, quá hạn, đã sửa có ảnh sau sửa, đã đóng bởi người khác người mở', async () => {
    const today = day(new Date());
    for (const [i, code] of CODES.entries()) {
      const p = data.duAn.find((x: Json) => x.ma === code);
      const consultant = data.doiTac.find((d: Json) => d.khoa === p.tuVanGiamSat);
      const project = await t.prisma.project.findUniqueOrThrow({ where: { code: `${code}${suffix}` } });
      const plan = fieldworkPlan(i);

      const submittals = await t.prisma.submittal.findMany({ where: { projectId: project.id }, include: { rounds: true }, orderBy: { seq: 'asc' } });
      expect(submittals.map((s) => s.status)).toEqual(plan.deTrinh.map((s) => s.trangThai));
      for (const s of submittals) {
        if (s.status === 'NHAP') expect(s.rounds).toHaveLength(0);
        else expect(s.rounds).toHaveLength(1);
        const r = s.rounds[0];
        if (!r) continue;
        expect(day(r.dueDate) >= today).toBe(true);
        if (s.status === 'CHO_TRA_LOI') expect(r.result).toBeNull();
        else {
          expect(r.responderName).toBe(consultant.ten);
          expect(r.respondedById).not.toBe(r.submittedById);
        }
      }

      const issues = await t.prisma.siteIssue.findMany({ where: { projectId: project.id }, orderBy: { seq: 'asc' } });
      expect(issues.map((x) => x.status)).toEqual(plan.tonTai.map((x) => x.trangThai));
      const overdue = issues.filter((x) => x.status === 'MO' && day(x.dueDate) < today);
      expect(overdue).toHaveLength(i % 2 === 0 ? 1 : 0);
      for (const x of issues) {
        expect(await t.prisma.attachment.count({ where: { entityType: 'SiteIssue', entityId: x.id } })).toBe(1);
        expect(await t.prisma.attachment.count({ where: { entityType: 'SiteIssueFix', entityId: x.id } })).toBe(x.status === 'MO' ? 0 : 1);
        if (x.status === 'DONG') expect(x.closedById !== null && x.closedById !== x.createdById).toBe(true);
      }
    }
  });

  it('GL-5d2: chạy lại không nhân đôi đề trình, tồn tại', async () => {
    const ids = (await t.prisma.project.findMany({ where: { code: { endsWith: suffix } }, select: { id: true } })).map((x) => x.id);
    const mine = { projectId: { in: ids } };
    const count = () => Promise.all([t.prisma.submittal.count({ where: mine }), t.prisma.siteIssue.count({ where: mine }), t.prisma.attachment.count({ where: mine })]);
    const before = await count();
    store.value!.daNap = store.value!.daNap.filter((u) => !u.startsWith('hien-truong:'));
    const again = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 600_000 }, store);
    expect(again.dangDo.sort()).toEqual(CODES.map((c) => `hien-truong:${c}`).sort());
    expect(await count()).toEqual(before);
  }, 300_000);
});
