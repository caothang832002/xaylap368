// GL-5e (docs/59 mục 5): các con số tổng ở tổng quan lãnh đạo khớp với tổng tính từ tệp công ty giả lập và từ dữ liệu đã nạp.
// Để bài chạy nhanh: ba dự án của tệp — GLC-NA-02 (độc lập, nợ quá hạn), GLC-HT-01 (368 là thành viên liên danh, phát sinh và gia hạn
// chờ chủ đầu tư chấp thuận), GLC-NA-05 (hoàn thành bảo hành, nghiệm thu đủ giá hợp đồng, thu đủ).
// - Giá trị hợp đồng phần 368: lấy từ TỆP (`hopDongNhanThau.giaTri368`).
// - Đã nghiệm thu, đã xuất hóa đơn, đã thu: cộng thẳng bản ghi trong cơ sở dữ liệu (biên bản còn hiệu lực, hóa đơn bán ra chưa hủy chưa
//   bị thay, phiếu thu chưa hủy) — không qua hàm của màn hình tổng quan; hợp đồng liên danh chia theo tỷ trọng phần việc trong tệp.
// - Còn phải thu, quá hạn: khớp màn hình công nợ của từng hợp đồng (số phải khớp giữa các màn hình — docs/59 mục 4).
// - Phát sinh chờ chấp thuận: khớp tổng số đề nghị của các thay đổi đã gửi chưa có quyết định.
// - Tổng toàn công ty (`tong`) đúng bằng tổng các dòng dự án (cơ sở dữ liệu thử dùng chung nên `tong` có cả dự án của bài khác; tổng
//   quan quét mọi dự án nên bài đặt thời gian chờ dài).
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { MONEY_KEYS, COUNT_KEYS } from '../../app/server/src/overview/overview-calc.js';
import { companyUnits, lateUnits, loadCompanyStep, memoryProgressStore } from '../../app/server/src/seed/fake-company-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const CODES = ['GLC-NA-02', 'GLC-HT-01', 'GLC-NA-05'];
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => CODES.includes(p.ma)) };
const abs = (v: bigint) => (v < 0n ? -v : v);

describe('GL-5e: số tổng tính từ tệp', () => {
  it('GL-5e: giá trị hợp đồng phần 368 trong tệp — dự án độc lập bằng giá hợp đồng, liên danh bằng tổng phần việc của 368', () => {
    for (const p of data.duAn) {
      const h = p.hopDongNhanThau;
      const members = h.lienDanh ?? [];
      if (!members.length) expect(h.giaTri368).toBe(h.giaTri);
      else {
        const own = new Set(members.filter((m: Json) => m.doiTac === 'xl368').map((m: Json) => m.phamVi));
        const sum = h.phan.filter((x: Json) => own.has(x.ma)).reduce((s: bigint, x: Json) => s + BigInt(x.giaTri), 0n);
        expect(BigInt(h.giaTri368)).toBe(sum);
        expect(BigInt(h.giaTri368) < BigInt(h.giaTri)).toBe(true);
      }
    }
  });
});

describe.skipIf(!hasDatabase)('GL-5e: tổng quan lãnh đạo khớp dữ liệu đã nạp (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  let bossToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gl5e')}`;
  const store = memoryProgressStore();

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-tq');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    // Các phần GL-8 (nối sau cùng) thêm dữ liệu vào cùng dự án; bài này kiểm phần cũ nên đánh dấu các phần GL-8 đã nạp để lệnh nạp bỏ
    // qua. Mỗi đợt GL-8 có bài riêng.
    store.value = { daNap: lateUnits(companyUnits(data)), dangDo: [], dangLam: null };
    const r = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 900_000 }, store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
    const boss = data.nguoiDung.find((u: Json) => u.vaiTro === 'BAN_GIAM_DOC');
    bossToken = await client.login(`${boss.tenDangNhap}${suffix}`, password);
  }, 900_000);

  afterAll(async () => {
    await t?.close();
  });

  it('GL-5e: từng dự án — giá trị hợp đồng khớp tệp; đã nghiệm thu, đã xuất hóa đơn, đã thu khớp bản ghi đã nạp; còn phải thu, quá hạn khớp màn hình công nợ; phát sinh chờ chấp thuận khớp sổ thay đổi', async () => {
    const overview = await client.call('GET', '/tong-quan', {}, bossToken);
    const db = t.prisma;
    for (const p of data.duAn) {
      const h = p.hopDongNhanThau;
      const project = await db.project.findUniqueOrThrow({ where: { code: `${p.ma}${suffix}` } });
      const row = overview.duAn.find((x: Json) => x.duAnId === project.id);
      expect(row, p.ma).toBeTruthy();
      const contract = await db.contract.findFirstOrThrow({ where: { projectId: project.id, direction: 'NHAN_THAU' } });
      expect(row.coLienDanh).toBe((h.lienDanh ?? []).length > 0);

      // Giá trị hợp đồng phần 368: từ tệp.
      expect(BigInt(row.giaTriHopDong368)).toBe(BigInt(h.giaTri368));

      // Ba mốc tiền: cộng thẳng bản ghi; liên danh chia theo tỷ trọng phần việc của 368 trong tệp (sai lệch làm tròn tối đa 1 đồng).
      const events = await db.acceptanceEvent.findMany({ where: { contractId: contract.id, supersededAt: null } });
      const invoices = await db.invoice.findMany({ where: { contractId: contract.id, direction: 'BAN_RA', cancelledAt: null, replacedById: null } });
      const cash = await db.cashEntry.findMany({ where: { contractId: contract.id, direction: 'THU', cancelledAt: null } });
      const sums = {
        daNghiemThu368: events.reduce((s, e) => s + e.amount, 0n),
        daXuatHoaDon368: invoices.reduce((s, i) => s + i.totalAmount, 0n),
        daThu368: cash.reduce((s, c) => s + c.amount, 0n),
      };
      expect(sums.daNghiemThu368 > 0n && sums.daXuatHoaDon368 > 0n && sums.daThu368 > 0n).toBe(true);
      for (const [key, total] of Object.entries(sums)) {
        const got = BigInt(row[key]);
        if (!row.coLienDanh) expect(got, `${p.ma} ${key}`).toBe(total);
        else expect(abs(got * BigInt(h.giaTri) - total * BigInt(h.giaTri368)) <= BigInt(h.giaTri), `${p.ma} ${key}`).toBe(true);
      }

      // Còn phải thu, quá hạn: đúng số phần 368 của màn hình công nợ hợp đồng.
      const debt = await client.call('GET', `/hop-dong/${contract.id}/cong-no`, {}, bossToken);
      expect(BigInt(row.conPhaiThu368)).toBe(BigInt(debt.phan368.conLai));
      expect(BigInt(row.phaiThuQuaHan368)).toBe(BigInt(debt.phan368.quaHan));
      if (p.kichBan.noQuaHan) expect(BigInt(row.phaiThuQuaHan368) > 0n).toBe(true);
      else expect(BigInt(row.phaiThuQuaHan368)).toBe(0n);

      // Phát sinh, gia hạn chờ chấp thuận: thay đổi đã gửi chủ đầu tư chưa có quyết định.
      const waiting = await db.contractChange.findMany({ where: { contractId: contract.id, status: 'DA_GUI' } });
      const variations = waiting.filter((c) => c.kind === 'PHAT_SINH');
      expect(BigInt(row.phatSinhChoChapThuan)).toBe(variations.reduce((s, c) => s + c.proposedAmount, 0n));
      expect(row.soPhatSinhChoChapThuan).toBe(variations.length);
      expect(row.giaHanChoChapThuan).toBe(waiting.filter((c) => c.kind === 'GIA_HAN').length);
      if ((p.tinhHuong ?? []).includes('PHAT_SINH_CHO_CHAP_THUAN')) {
        expect(row.soPhatSinhChoChapThuan).toBe(1);
        expect(BigInt(row.phatSinhChoChapThuan) > 0n).toBe(true);
        expect(row.giaHanChoChapThuan).toBe(1);
        expect(row.soNgayGiaHanChoChapThuan).toBe(15);
      } else expect(row.soPhatSinhChoChapThuan).toBe(0);

      // Dự án đã hoàn thành: nghiệm thu đủ giá hợp đồng, thu đủ (đã hoàn trả tiền giữ lại) nên không còn phải thu.
      if (p.giaiDoan === 'HOAN_THANH_BAO_HANH') {
        expect(BigInt(row.daNghiemThu368)).toBe(BigInt(h.giaTri368));
        expect(BigInt(row.conPhaiThu368)).toBe(0n);
      }
    }
    }, 300_000);

  it('GL-5e: tổng toàn công ty bằng tổng các dòng dự án; tổng của ba dự án khớp tổng tính từ tệp', async () => {
    const overview = await client.call('GET', '/tong-quan', {}, bossToken);
    for (const key of MONEY_KEYS) {
      const rows = overview.duAn.filter((r: Json) => r[key] !== null);
      expect(BigInt(overview.tong[key]), key).toBe(rows.reduce((s: bigint, r: Json) => s + BigInt(r[key]), 0n));
    }
    for (const key of COUNT_KEYS) {
      const rows = overview.duAn.filter((r: Json) => r[key] !== null);
      expect(overview.tong[key], key).toBe(rows.reduce((s: number, r: Json) => s + r[key], 0));
    }
    // Ba dự án của bài: tổng giá trị hợp đồng phần 368 trên màn hình = tổng trong tệp.
    const ids = new Set((await t.prisma.project.findMany({ where: { code: { endsWith: suffix } }, select: { id: true } })).map((x) => x.id));
    const mine = overview.duAn.filter((r: Json) => ids.has(r.duAnId));
    expect(mine).toHaveLength(CODES.length);
    expect(mine.reduce((s: bigint, r: Json) => s + BigInt(r.giaTriHopDong368), 0n)).toBe(data.duAn.reduce((s: bigint, p: Json) => s + BigInt(p.hopDongNhanThau.giaTri368), 0n));
    // Chủ đầu tư còn nợ quá hạn đúng ở dự án của kịch bản.
    const overdue = mine.filter((r: Json) => BigInt(r.phaiThuQuaHan368) > 0n).map((r: Json) => r.ma.slice(0, -suffix.length)).sort();
    expect(overdue).toEqual(data.duAn.filter((p: Json) => p.kichBan.noQuaHan).map((p: Json) => p.ma).sort());
    }, 300_000);
});
