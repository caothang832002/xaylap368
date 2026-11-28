// GL-5 (docs/59 mục 3, 4): phần tiền của bộ công ty giả lập — nghiệm thu từ nhật ký đã xác nhận, kỳ thanh toán nhiều trạng thái,
// hóa đơn cho kỳ đã chốt, thu tiền; nợ quá hạn đúng ở dự án của kịch bản. Để bài chạy nhanh: ba dự án của tệp — NA-02 (độc lập,
// đơn giá điều chỉnh, nợ quá hạn), TH-01 (368 đứng đầu liên danh, có phần trọn gói), HT-01 (368 là thành viên liên danh).
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { periodEnds, periodStates, fromBp4, toBp4 } from '../../app/server/src/seed/fake-company-money.js';
import { companyUnits, loadCompanyStep, memoryProgressStore, moneyProjects } from '../../app/server/src/seed/fake-company-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const CODES = ['GLC-NA-02', 'GLC-HT-01', 'GLC-TH-01'];
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => CODES.includes(p.ma)) };

describe('GL-5: các hàm chia đợt và số lượng', () => {
  it('GL-5: phần tiền cho 11 dự án đang thi công, nối sau cùng; chia đợt liền nhau, kết thúc đúng ngày cuối; trạng thái kỳ theo số kỳ', () => {
    expect(moneyProjects(full)).toHaveLength(11);
    const units = companyUnits(full);
    const at = units.indexOf('tien:GLC-NA-01');
    expect(units.slice(at, at + 11)).toEqual(moneyProjects(full).map((p: Json) => `tien:${p.ma}`)); // GL-5b, GL-5c nối sau
    expect(units.slice(0, at).some((u) => u.startsWith('tien:'))).toBe(false);
    expect(periodEnds('2026-11-01', '2026-11-10', 3)).toEqual(['2026-11-04', '2026-11-07', '2026-11-10']);
    expect(periodEnds('2026-11-01', '2026-11-01', 1)).toEqual(['2026-11-01']);
    expect(periodStates(1)).toEqual(['CHOT']);
    expect(periodStates(2)).toEqual(['CHOT', 'CHO_DUYET']);
    expect(periodStates(4)).toEqual(['CHOT', 'CHOT', 'GUI', 'CHO_DUYET']);
    expect(toBp4('12.5')).toBe(125000n);
    expect(fromBp4(toBp4('3.1416') - toBp4('1.0416'))).toBe('2.1');
    expect(fromBp4(toBp4('7'))).toBe('7');
  });
});

describe.skipIf(!hasDatabase)('GL-5: nạp phần tiền qua API (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gl5')}`;
  const store = memoryProgressStore();

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-tien');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    const r = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 900_000 }, store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
  }, 900_000);

  afterAll(async () => {
    await t?.close();
  });

  it('GL-5: mỗi dự án đủ số kỳ của kịch bản — các kỳ đầu đã chốt có hóa đơn, kỳ áp chót đã gửi, kỳ cuối chờ duyệt; nghiệm thu khớp nhật ký đã xác nhận', async () => {
    const db = t.prisma;
    for (const p of data.duAn) {
      const project = await db.project.findUniqueOrThrow({ where: { code: `${p.ma}${suffix}` } });
      const contract = await db.contract.findFirstOrThrow({ where: { projectId: project.id, direction: 'NHAN_THAU' } });
      const periods = await db.paymentPeriod.findMany({ where: { contractId: contract.id }, orderBy: { periodNo: 'asc' } });
      const n = p.kichBan.soKyThanhToan;
      expect(periods.map((x) => x.status)).toEqual([...Array(n - 2).fill('DA_CHOT'), 'DA_GUI', 'CHO_DUYET']);
      expect(contract.regimeStatus).toBe('DA_XAC_NHAN');
      // Kỳ đã chốt có thu hồi tạm ứng / giữ lại vào sổ (M1) và đúng một hóa đơn gốc.
      const invoices = await db.invoice.findMany({ where: { contractId: contract.id } });
      expect(invoices.map((i) => i.paymentPeriodId).sort()).toEqual(periods.filter((x) => x.status === 'DA_CHOT').map((x) => x.id).sort());
      // Nghiệm thu: biên bản đã ký, tổng khối lượng từng dòng = lũy kế nhật ký đã xác nhận đến ngày cuối kỳ cuối.
      const records = await db.acceptanceRecord.findMany({ where: { contractId: contract.id }, include: { lines: true } });
      expect(records.length).toBeGreaterThanOrEqual(n - 1);
      expect(records.every((r) => r.status === 'DA_KY')).toBe(true);
      const accepted = new Map<string, bigint>();
      for (const r of records) for (const l of r.lines) accepted.set(l.boqLineKey, (accepted.get(l.boqLineKey) ?? 0n) + toBp4(l.quantity.toFixed(4)));
      const director = data.nguoiDung.find((u: Json) => u.vaiTro === 'GIAM_DOC_DU_AN' && u.duAn.includes(p.ma));
      const token = await client.login(`${director.tenDangNhap}${suffix}`, password);
      const cumulative = await client.call('GET', `/hop-dong/${contract.id}/nhat-ky/luy-ke?denNgay=${periods.at(-1)!.toDate.toISOString().slice(0, 10)}`, {}, token);
      for (const row of cumulative.dong) expect(accepted.get(row.lineKey) ?? 0n).toBe(toBp4(row.luyKe));
      // Các kỳ chia liền nhau.
      for (let i = 1; i < periods.length; i++) expect(periods[i].fromDate.getTime() - periods[i - 1].toDate.getTime()).toBe(86_400_000);
    }
  });

  it('GL-5: thu tiền — dự án không nợ quá hạn thu đủ kỳ đã chốt, còn phải thu chưa đến hạn; dự án của kịch bản nợ quá hạn có nợ quá hạn', async () => {
    const boss = data.nguoiDung.find((u: Json) => u.vaiTro === 'BAN_GIAM_DOC');
    const token = await client.login(`${boss.tenDangNhap}${suffix}`, password);
    for (const p of data.duAn) {
      const project = await t.prisma.project.findUniqueOrThrow({ where: { code: `${p.ma}${suffix}` } });
      const contract = await t.prisma.contract.findFirstOrThrow({ where: { projectId: project.id, direction: 'NHAN_THAU' } });
      const debt = await client.call('GET', `/hop-dong/${contract.id}/cong-no`, {}, token);
      const overdue = BigInt(debt.tong.quaHan);
      if (p.kichBan.noQuaHan) expect(overdue > 0n).toBe(true);
      else expect(overdue).toBe(0n);
      expect(BigInt(debt.tong.conLai) > 0n).toBe(true); // kỳ đã gửi chưa thu
      const closed = debt.khoan.filter((k: Json) => k.loai === 'KY').slice(0, p.kichBan.soKyThanhToan - 2);
      if (!p.kichBan.noQuaHan) expect(closed.every((k: Json) => BigInt(k.conLai) === 0n)).toBe(true);
    }
  });

  it('GL-5: chạy lại không nhân đôi kỳ, biên bản, hóa đơn, thu tiền', async () => {
    const ids = (await t.prisma.project.findMany({ where: { code: { endsWith: suffix } }, select: { id: true } })).map((x) => x.id);
    const mine = { projectId: { in: ids } };
    const count = () => Promise.all([t.prisma.paymentPeriod.count({ where: mine }), t.prisma.acceptanceRecord.count({ where: mine }), t.prisma.invoice.count({ where: mine }), t.prisma.cashEntry.count({ where: mine })]);
    const before = await count();
    store.value!.daNap = store.value!.daNap.filter((u) => !u.startsWith('tien:'));
    const again = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 600_000 }, store);
    expect(again.dangDo).toEqual(data.duAn.map((p: Json) => `tien:${p.ma}`));
    expect(await count()).toEqual(before);
  }, 300_000);
});
