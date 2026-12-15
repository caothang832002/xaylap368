// GD-10 (docs/60 mục 15.6): dữ liệu giả lập cho biểu đồ Tổng quan khi trình diễn.
// - Hai dự án quyết toán của bộ công ty (GLC-HT-02, GLC-SL-01) ký cuối 2025 nên nghiệm thu – thanh toán – thu tiền rải đều tháng 1–11/2026:
//   nạp trên cơ sở dữ liệu sạch, GET /tong-quan/bo-sung (mốc 30/11/2026) có ≥ 8 tháng tiền thu khác 0 chỉ tính hai dự án này.
// - 10 cơ hội dự thầu giả lập ở đủ các bước theo dõi → nộp → trúng → ký: GET /dau-thau/co-hoi có ≥ 8 mục của bộ.
// - Từ tệp: công nợ phải thu chia cho ≥ 5 chủ đầu tư; tỷ lệ nghiệm thu so giá trị hợp đồng phần 368 toàn công ty trong 20–70%.
// GD-10b: dự án đã đóng có hợp đồng giao thầu có thêm phần `chi-thau-phu:<mã>` — kỳ thanh toán thầu phụ chia theo kế hoạch, chốt và chi
//   trả từng kỳ: GET /tong-quan/bo-sung (mốc 30/11/2026) có ≥ 8 tháng tiền CHI khác 0 chỉ tính hai dự án quyết toán.
// Mọi số liệu là giả lập (data/gia-lap), không có thông tin thật.
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { bidDay, bidDeadline, bidSteps, loadBidOpportunities, type BidLoadResult } from '../../app/server/src/seed/fake-bids-loader.js';
import { closedMoneyProjects, closedPlan, closedSubcontractProjects, companyUnits, lateUnits, loadCompanyStep, memoryProgressStore, moneyProjects } from '../../app/server/src/seed/fake-company-loader.js';
import { closedSubcontractPayDay, closedSubcontractRange, periodEnds } from '../../app/server/src/seed/fake-company-money.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const bidsFile: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/co-hoi-du-thau.json', import.meta.url), 'utf8'));
const CODES = ['GLC-HT-02', 'GLC-SL-01'];
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => CODES.includes(p.ma)) };
const AT = '2026-11-30';
const monthOf = (day: string) => day.slice(0, 7);

describe('GD-10: dữ liệu giả lập trong tệp', () => {
  it('GD-10: hai dự án quyết toán ký cuối 2025, các đợt nghiệm thu rải ra ít nhất 8 tháng khác nhau của 12 tháng gần mốc', () => {
    const months = new Set<string>();
    for (const code of CODES) {
      const p = full.duAn.find((x: Json) => x.ma === code);
      expect(p.giaiDoan).toBe('QUYET_TOAN');
      expect(p.hopDongNhanThau.ngayKy < '2026-01-01').toBe(true); // vẫn trước mốc 01/01/2026
      const plan = closedPlan(p, '2026-12-07');
      for (const end of periodEnds(plan.from, plan.to, p.kichBan.soKyThanhToan)) if (end >= '2025-12-01' && end <= AT) months.add(monthOf(end));
    }
    expect(months.size).toBeGreaterThanOrEqual(8);
  });

  it('GD-10: công nợ phải thu của bộ công ty chia cho ít nhất 5 chủ đầu tư', () => {
    // Dự án đang thi công có phần tiền luôn có kỳ áp chót đã gửi và kỳ cuối chờ duyệt (còn phải thu); dự án đã đóng có nợ quá hạn cũng vậy.
    const owing = [...moneyProjects(full), ...closedMoneyProjects(full).filter((p: Json) => p.kichBan.noQuaHan)];
    expect(new Set(owing.map((p: Json) => p.chuDauTu)).size).toBeGreaterThanOrEqual(5);
  });

  it('GD-10: tỷ lệ nghiệm thu so giá trị hợp đồng phần 368 toàn công ty trong khoảng 20–70%', () => {
    let value = 0n;
    let accepted = 0n;
    for (const p of full.duAn) {
      if (!p.hopDongNhanThau) continue; // đang dự thầu: chưa có hợp đồng
      const v = BigInt(p.hopDongNhanThau.giaTri368);
      value += v;
      if ((p.kichBan?.soKyThanhToan ?? 0) > 0) accepted += (v * BigInt(p.kichBan.tienDoThucTePhanTram)) / 100n;
    }
    const pct = Number((accepted * 10_000n) / value) / 100;
    expect(pct).toBeGreaterThanOrEqual(20);
    expect(pct).toBeLessThanOrEqual(70);
  });

  it('GD-10b: phần chi trả thầu phụ của dự án đã đóng nối sau cùng; ngày chi kế hoạch của hai dự án quyết toán rải ≥ 8 tháng của 12 tháng gần mốc', () => {
    const units = companyUnits(full);
    const added = closedSubcontractProjects(full).map((p: Json) => `chi-thau-phu:${p.ma}`);
    expect(added.length).toBeGreaterThanOrEqual(2);
    // nối sau: máy đã nạp dở vẫn nạp tiếp; chỉ phần đơn vị – nhân viên GY-0002b, tài khoản kiêm nhiệm KT-VT-6 và các đợt GL-8 đứng sau
    // (các phần mới luôn nối vào cuối).
    const late = lateUnits(units);
    const tail = 2 + late.length;
    expect(units.slice(-added.length - tail, -tail)).toEqual(added);
    expect(units.slice(-tail, -late.length || undefined)).toEqual(['to-chuc:don-vi', 'kiem-nhiem:tai-khoan']);
    for (const code of CODES) expect(added).toContain(`chi-thau-phu:${code}`);

    expect(closedSubcontractRange({ from: '2025-06-25', to: '2026-10-17', donePct: 100, allClosed: true }, '2025-07-15')).toEqual({ from: '2025-07-15', to: '2026-10-17' });
    expect(closedSubcontractRange({ from: '2025-06-25', to: '2026-10-17', donePct: 100, allClosed: true }, '2025-01-01')).toEqual({ from: '2025-06-25', to: '2026-10-17' });
    expect(closedSubcontractRange({ from: '2025-06-25', to: '2026-10-17', donePct: 100, allClosed: true }, '2026-11-01')).toBeNull();
    expect(closedSubcontractPayDay('2026-03-10', '2026-12-07')).toEqual({ sent: '2026-03-12', paid: '2026-03-22' });
    expect(closedSubcontractPayDay('2026-12-04', '2026-12-07')).toEqual({ sent: '2026-12-06', paid: '2026-12-07' });

    const months = new Set<string>();
    for (const code of CODES) {
      const p = full.duAn.find((x: Json) => x.ma === code);
      const plan = closedPlan(p, '2026-12-07');
      for (const s of p.hopDongGiaoThau as Json[]) {
        const range = closedSubcontractRange(plan, s.ngayKy)!;
        expect(range).not.toBeNull();
        for (const end of periodEnds(range.from, range.to, p.kichBan.soKyThanhToan)) {
          const paid = closedSubcontractPayDay(end, '2026-12-07').paid;
          if (paid >= '2025-12-01' && paid <= AT) months.add(monthOf(paid));
        }
      }
    }
    expect(months.size).toBeGreaterThanOrEqual(8);
  });

  it('GD-10: 10 cơ hội dự thầu ở đủ các bước của phễu, mã và bên mời thầu là giả lập', () => {
    const list = bidsFile.coHoi as Json[];
    expect(list.length).toBeGreaterThanOrEqual(8);
    expect(list.length).toBeLessThanOrEqual(12);
    const states = new Set(list.map((c) => c.ketThuc));
    for (const s of ['THEO_DOI', 'DA_NOP', 'TRUNG', 'TRUOT']) expect(states.has(s)).toBe(true);
    expect(list.filter((c) => c.chuyenDuAn).length).toBeGreaterThanOrEqual(1);
    const investors = new Set(full.doiTac.filter((x: Json) => x.ma.startsWith('GLC-CDT-')).map((x: Json) => x.ma));
    for (const c of list) {
      expect(investors.has(c.benMoiThau)).toBe(true);
      expect(c.tenGoiThau.toLowerCase()).toContain('giả lập');
    }
    expect(bidSteps('THEO_DOI')).toEqual([]);
    expect(bidSteps('DA_NOP')).toEqual(['TRINH', 'DUYET', 'NOP']);
    expect(bidSteps('TRUOT')).toEqual(['TRINH', 'DUYET', 'NOP', 'KET_QUA']);
    const today = new Date('2026-12-07T10:00:00.000Z');
    expect(bidDay('HOM_NAY-6', today)).toBe('2026-12-01');
    expect(bidDay('2026-05-01', today)).toBe('2026-05-01');
    expect(bidDeadline('HOM_NAY+10', today)).toBe('2026-12-17T02:00:00.000Z');
  });
});

describe.skipIf(!hasDatabase)('GD-10: nạp trên cơ sở dữ liệu sạch (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  let bossToken: string;
  let bids: BidLoadResult;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gd10')}`;
  const store = memoryProgressStore();

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-gd10');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    // GL-8e (nối sau cùng) tự nạp bộ cơ hội dự thầu khi chưa có; bài này kiểm chính bộ cơ hội nạp sau bộ công ty nên đánh dấu GL-8e đã
    // nạp. GL-8e có bài riêng (fake-company-finance.test.ts).
    store.value = { daNap: companyUnits(data).filter((u) => u.startsWith('tai-chinh:')), dangDo: [], dangLam: null };
    const r = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 900_000 }, store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
    bids = await loadBidOpportunities(client, { today: new Date(), suffix, password, adminToken }, bidsFile);
    const boss = data.nguoiDung.find((u: Json) => u.vaiTro === 'BAN_GIAM_DOC');
    bossToken = await client.login(`${boss.tenDangNhap}${suffix}`, password);
  }, 900_000);

  afterAll(async () => {
    await t?.close();
  });

  it('GD-10: GET /tong-quan/bo-sung có ít nhất 8 tháng tiền thu khác 0 (chỉ tính hai dự án quyết toán của bộ)', async () => {
    const months = new Set<string>();
    for (const code of CODES) {
      const project = await t.prisma.project.findUniqueOrThrow({ where: { code: `${code}${suffix}` } });
      const body = await client.call('GET', `/tong-quan/bo-sung?ngay=${AT}&duAnId=${project.id}`, {}, bossToken);
      expect(body.dongTien).not.toBeNull();
      expect(body.dongTien.thucTe).toHaveLength(12);
      for (const m of body.dongTien.thucTe as Json[]) if (BigInt(m.thu) > 0n) months.add(m.thang);
    }
    expect(months.size).toBeGreaterThanOrEqual(8);
    // Toàn công ty cũng vậy (cơ sở dữ liệu thử dùng chung nên chỉ kiểm cận dưới).
    const all = await client.call('GET', `/tong-quan/bo-sung?ngay=${AT}`, {}, bossToken);
    expect((all.dongTien.thucTe as Json[]).filter((m) => BigInt(m.thu) > 0n).length).toBeGreaterThanOrEqual(8);
  }, 120_000);

  it('GD-10b: GET /tong-quan/bo-sung có ít nhất 8 tháng tiền CHI khác 0 (chỉ tính hai dự án quyết toán); mọi kỳ thầu phụ đã chốt và chi đủ', async () => {
    const months = new Set<string>();
    for (const code of CODES) {
      const project = await t.prisma.project.findUniqueOrThrow({ where: { code: `${code}${suffix}` } });
      const body = await client.call('GET', `/tong-quan/bo-sung?ngay=${AT}&duAnId=${project.id}`, {}, bossToken);
      expect(body.dongTien.thucTe).toHaveLength(12);
      for (const m of body.dongTien.thucTe as Json[]) if (BigInt(m.chi) > 0n) months.add(m.thang);
      const subs = await t.prisma.contract.findMany({ where: { projectId: project.id, direction: 'GIAO_THAU' }, select: { id: true } });
      expect(subs.length).toBe(2);
      for (const sub of subs) {
        const periods = await t.prisma.paymentPeriod.findMany({ where: { contractId: sub.id } });
        expect(periods.length).toBeGreaterThanOrEqual(2);
        for (const period of periods) expect(period.status).toBe('DA_CHOT');
        const out = await t.prisma.cashEntry.count({ where: { contractId: sub.id, direction: 'CHI', cancelledAt: null } });
        expect(out).toBe(periods.length);
      }
    }
    expect(months.size).toBeGreaterThanOrEqual(8);
    const all = await client.call('GET', `/tong-quan/bo-sung?ngay=${AT}`, {}, bossToken);
    expect((all.dongTien.thucTe as Json[]).filter((m) => BigInt(m.chi) > 0n).length).toBeGreaterThanOrEqual(8);
  }, 120_000);

  it('GD-21b: số hợp đồng giao thầu trong tệp khác số đã nạp (máy nạp từ bản tệp cũ) → phần chi trả thầu phụ ghi dở dang, không làm hỏng lượt nạp (lượt nạp chạy hết, các phần sau không bị chặn)', async () => {
    // Như máy chạy thử: dự án GLC-HT-02 nạp ngày 28/11 với số 07.1/2024/HĐTP-GLC, GD-10 (07/12) đổi tệp sang 07.1/2025/HĐTP-GLC.
    const old: Json = JSON.parse(JSON.stringify(data));
    const p = old.duAn.find((x: Json) => x.ma === 'GLC-HT-02');
    const renamed = p.hopDongGiaoThau[0].so.replace('2025', '2024-tep-cu');
    p.hopDongGiaoThau[0].so = renamed;
    const units = companyUnits(old);
    const unit = 'chi-thau-phu:GLC-HT-02';
    // Lần nạp trước bị ngắt giữa phần này (như máy chạy thử): mọi phần khác đã nạp.
    const again = memoryProgressStore();
    again.value = { daNap: units.filter((u) => u !== unit), dangDo: [], dangLam: unit };
    const logs: string[] = [];
    const before = await t.prisma.paymentPeriod.count({ where: { contract: { project: { code: `GLC-HT-02${suffix}` } } } });
    const r = await loadCompanyStep(client, adminToken, old, { today: new Date(), suffix, password, budgetMs: 600_000, log: (m) => logs.push(m) }, again);
    expect(r.dangDo).toEqual([unit]);
    expect(r.daNapLanNay).toEqual([]);
    expect(r.xong).toBe(true);
    expect(logs.some((m) => m.includes(renamed) && m.includes('bỏ qua phần kỳ thanh toán thầu phụ'))).toBe(true);
    // Không đoán hợp đồng, không ghi thêm kỳ nào.
    expect(await t.prisma.paymentPeriod.count({ where: { contract: { project: { code: `GLC-HT-02${suffix}` } } } })).toBe(before);
  }, 600_000);

  it('GD-10: GET /dau-thau/co-hoi có ≥ 8 cơ hội của bộ ở đúng trạng thái; một gói trúng đã chuyển thành dự án', async () => {
    expect(bids.boQua).toBe(false);
    const list = (await client.call('GET', '/dau-thau/co-hoi', {}, bossToken)) as Json[];
    const mine = list.filter((o) => String(o.ma).endsWith(suffix));
    expect(mine.length).toBeGreaterThanOrEqual(8);
    for (const c of bidsFile.coHoi as Json[]) {
      const row = mine.find((o) => o.ma === `${c.ma}${suffix}`);
      expect(row?.trangThai, c.ma).toBe(c.ketThuc);
      expect(Boolean(row?.duAnId), c.ma).toBe(Boolean(c.chuyenDuAn));
    }
    expect(bids.duAnDaChuyen).toHaveLength(1);
    // Chạy lại không nhân đôi.
    const again = await loadBidOpportunities(client, { today: new Date(), suffix, password, adminToken }, bidsFile);
    expect(again.boQua).toBe(true);
  }, 120_000);
});
