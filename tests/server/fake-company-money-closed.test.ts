// GL-5b (docs/59 mục 3, 4): phần tiền của dự án KHÔNG có nhật ký trong bộ công ty giả lập — hoàn thành bảo hành, quyết toán, tạm
// dừng: nghiệm thu theo BOQ, kỳ thanh toán (hoàn thành/quyết toán chốt hết), hóa đơn, thu tiền, tiền giữ lại. Để bài chạy nhanh: ba
// dự án của tệp — NA-05 (hoàn thành bảo hành, trọn gói), HT-02 (quyết toán, đơn giá cố định, nợ quá hạn), QB-01 (tạm dừng, trọn gói).
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { closedOverduePaid, plannedCumulative, plannedTarget, toBp4 } from '../../app/server/src/seed/fake-company-money.js';
import { closedMoneyProjects, closedMoneyReference, closedPlan, companyUnits, loadCompanyStep, memoryProgressStore } from '../../app/server/src/seed/fake-company-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const CODES = ['GLC-NA-05', 'GLC-HT-02', 'GLC-QB-01'];
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => CODES.includes(p.ma)) };

describe('GL-5b: chọn dự án, khoảng ngày, khối lượng theo kế hoạch', () => {
  it('GL-5b: 5 dự án không có nhật ký có phần tiền, nối sau cùng; người lập hồ sơ lấy từ dự án đang thi công cùng cụm', () => {
    const codes = closedMoneyProjects(full).map((p: Json) => p.ma).sort();
    expect(codes).toEqual(['GLC-HT-02', 'GLC-NA-05', 'GLC-NB-01', 'GLC-QB-01', 'GLC-SL-01']);
    const units = companyUnits(full).filter((u) => u.startsWith('tien:'));
    expect(units.slice(-5)).toEqual(closedMoneyProjects(full).map((p: Json) => `tien:${p.ma}`));
    for (const code of codes) {
      const ref = closedMoneyReference(full, code);
      expect(full.duAn.find((p: Json) => p.ma === ref).giaiDoan).toBe('DANG_THI_CONG');
      const director = full.nguoiDung.find((u: Json) => u.vaiTro === 'GIAM_DOC_DU_AN' && u.duAn.includes(code));
      expect(director.duAn).toContain(ref);
    }
    // Cùng kết quả khi tệp chỉ còn vài dự án (người dùng luôn đủ).
    expect(closedMoneyReference(data, 'GLC-NA-05')).toBe(closedMoneyReference(full, 'GLC-NA-05'));
  });

  it('GL-5b: khoảng ngày — hoàn thành/quyết toán hết thời hạn hợp đồng; tạm dừng dừng ở % kế hoạch, khối lượng % thực tế; chốt hết các kỳ', () => {
    const na05 = full.duAn.find((p: Json) => p.ma === 'GLC-NA-05');
    expect(closedPlan(na05, '2026-11-29')).toEqual({ from: '2024-03-10', to: '2025-01-03', donePct: 100, allClosed: true });
    const qb01 = full.duAn.find((p: Json) => p.ma === 'GLC-QB-01');
    expect(closedPlan(qb01, '2026-11-29')).toEqual({ from: '2025-01-15', to: '2025-09-23', donePct: 22, allClosed: true });
    // Ngày cuối không quá hôm qua.
    expect(closedPlan(na05, '2024-06-01').to).toBe('2024-05-31');
    expect(plannedTarget(toBp4("10.0051"), 22)).toBe(22010n); // 2.201122 làm tròn xuống 3 chữ số
    expect(plannedTarget(toBp4("10.0051"), 100)).toBe(100_051n);
    expect(plannedTarget(0n, 50)).toBe(0n);
    expect([0, 1, 2].map((i) => plannedCumulative(100_000n, i, 3))).toEqual([33_330n, 66_660n, 100_000n]);
    expect(closedOverduePaid(1001n, 7, 7)).toBe(500n);
    expect(closedOverduePaid(1001n, 3, 7)).toBe(1001n);
  });
});

describe.skipIf(!hasDatabase)('GL-5b: nạp phần tiền dự án đã đóng qua API (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gl5b')}`;
  const store = memoryProgressStore();
  const contractOf = async (code: string) => {
    const project = await t.prisma.project.findUniqueOrThrow({ where: { code: `${code}${suffix}` } });
    return t.prisma.contract.findFirstOrThrow({ where: { projectId: project.id, direction: 'NHAN_THAU' } });
  };

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-tien-dong');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    const r = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 900_000 }, store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
  }, 900_000);

  afterAll(async () => {
    await t?.close();
  });

  it('GL-5b: số kỳ và trạng thái theo giai đoạn, hóa đơn cho mọi kỳ đã chốt; nghiệm thu đã ký, lũy kế đúng % khối lượng hợp đồng', async () => {
    const today = new Date().toISOString().slice(0, 10);
    for (const p of data.duAn) {
      const contract = await contractOf(p.ma);
      const periods = await t.prisma.paymentPeriod.findMany({ where: { contractId: contract.id }, orderBy: { periodNo: 'asc' } });
      const n = p.kichBan.soKyThanhToan;
      const plan = closedPlan(p, today);
      expect(periods.map((x) => x.status)).toEqual(plan.allClosed ? Array(n).fill('DA_CHOT') : [...Array(n - 2).fill('DA_CHOT'), 'DA_GUI', 'CHO_DUYET']);
      expect(periods[0].fromDate.toISOString().slice(0, 10)).toBe(plan.from);
      expect(periods.at(-1)!.toDate.toISOString().slice(0, 10)).toBe(plan.to);
      const invoices = await t.prisma.invoice.findMany({ where: { contractId: contract.id } });
      expect(invoices.map((i) => i.paymentPeriodId).sort()).toEqual(periods.filter((x) => x.status === 'DA_CHOT').map((x) => x.id).sort());
      const records = await t.prisma.acceptanceRecord.findMany({ where: { contractId: contract.id }, include: { lines: true } });
      expect(records).toHaveLength(n);
      expect(records.every((r) => r.status === 'DA_KY')).toBe(true);
      const accepted = new Map<string, bigint>();
      for (const r of records) for (const l of r.lines) accepted.set(l.boqLineKey, (accepted.get(l.boqLineKey) ?? 0n) + toBp4(l.quantity.toFixed(4)));
      const director = data.nguoiDung.find((u: Json) => u.vaiTro === 'GIAM_DOC_DU_AN' && u.duAn.includes(p.ma));
      const token = await client.login(`${director.tenDangNhap}${suffix}`, password);
      const rows = (await client.call('GET', `/hop-dong/${contract.id}/nhat-ky/luy-ke?denNgay=${plan.to}`, {}, token)).dong as Json[];
      for (const row of rows) expect(accepted.get(row.lineKey) ?? 0n).toBe(plannedTarget(toBp4(row.khoiLuongHopDong), plan.donePct));
      expect(contract.regimeStatus).toBe('DA_XAC_NHAN');
    }
  });

  it('GL-5b: người lập hồ sơ là chỉ huy trưởng, kỹ thuật hiện trường của dự án cùng cụm, được gán thêm vai trò ở dự án đã đóng', async () => {
    for (const p of data.duAn) {
      const project = await t.prisma.project.findUniqueOrThrow({ where: { code: `${p.ma}${suffix}` } });
      const ref = closedMoneyReference(data, p.ma);
      for (const role of ['KY_THUAT_HIEN_TRUONG', 'CHI_HUY_TRUONG']) {
        const u = data.nguoiDung.find((x: Json) => x.vaiTro === role && x.duAn.includes(ref));
        const user = await t.prisma.user.findUniqueOrThrow({ where: { username: `${u.tenDangNhap}${suffix}` }, include: { roles: true } });
        expect(user.roles.some((r) => r.role === role && r.projectId === project.id)).toBe(true);
      }
    }
  });

  it('GL-5b: thu tiền và tiền giữ lại — NA-05 thu đủ, đã xác nhận hoàn trả giữ lại; HT-02 chỉ kỳ chốt cuối còn nợ quá hạn; QB-01 (tạm dừng, chốt hết) thu đủ', async () => {
    const boss = data.nguoiDung.find((u: Json) => u.vaiTro === 'BAN_GIAM_DOC');
    const token = await client.login(`${boss.tenDangNhap}${suffix}`, password);
    const debtOf = async (code: string) => client.call('GET', `/hop-dong/${(await contractOf(code)).id}/cong-no`, {}, token);

    const na05 = await debtOf('GLC-NA-05');
    expect(BigInt(na05.tong.quaHan)).toBe(0n);
    expect(na05.khoan.filter((k: Json) => k.loai === 'KY').every((k: Json) => BigInt(k.conLai) === 0n)).toBe(true);
    const retention = await t.prisma.retention.findUniqueOrThrow({ where: { contractId: (await contractOf('GLC-NA-05')).id } });
    expect(retention.releaseConfirmedAt).not.toBeNull();

    const ht02 = await debtOf('GLC-HT-02');
    expect(BigInt(ht02.tong.quaHan) > 0n).toBe(true);
    const kinds = ht02.khoan.filter((k: Json) => k.loai === 'KY');
    expect(kinds.slice(0, -1).every((k: Json) => BigInt(k.conLai) === 0n)).toBe(true);
    expect(BigInt(kinds.at(-1).conLai) > 0n).toBe(true);
    const ht02Retention = await t.prisma.retention.findUniqueOrThrow({ where: { contractId: (await contractOf('GLC-HT-02')).id } });
    expect(ht02Retention.releaseConfirmedAt).toBeNull(); // quyết toán: tiền giữ lại chưa hoàn trả

    const qb01 = await debtOf('GLC-QB-01');
    expect(BigInt(qb01.tong.quaHan)).toBe(0n);
    expect(qb01.khoan.filter((k: Json) => k.loai === 'KY').every((k: Json) => BigInt(k.conLai) === 0n)).toBe(true);
  });

  it('GL-5b: chạy lại không nhân đôi kỳ, biên bản, hóa đơn, thu tiền, vai trò', async () => {
    const ids = (await t.prisma.project.findMany({ where: { code: { endsWith: suffix } }, select: { id: true } })).map((x) => x.id);
    const mine = { projectId: { in: ids } };
    const count = () => Promise.all([
      t.prisma.paymentPeriod.count({ where: mine }), t.prisma.acceptanceRecord.count({ where: mine }), t.prisma.invoice.count({ where: mine }),
      t.prisma.cashEntry.count({ where: mine }), t.prisma.roleAssignment.count({ where: mine }),
    ]);
    const before = await count();
    store.value!.daNap = store.value!.daNap.filter((u) => !u.startsWith('tien:'));
    const again = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 600_000 }, store);
    expect(again.dangDo).toEqual(closedMoneyProjects(data).map((p: Json) => `tien:${p.ma}`));
    expect(await count()).toEqual(before);
  }, 300_000);
});
