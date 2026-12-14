// GL-5d3 (docs/59 mục 3, 4; docs/46 mục M6; PL-06): hồ sơ vật liệu theo lô của bộ công ty giả lập — kỹ thuật hiện trường lập một lô
// cho mỗi vật tư trên phiếu nhập kho công trình đã ghi sổ (liên kết phiếu nhập, nhà cung cấp) và mỗi vật tư điều chuyển từ kho tổng về;
// lô đầu đủ chứng từ và thí nghiệm đạt, lô cuối thiếu chứng chỉ chất lượng và gắn biên bản nghiệm thu nên cảnh báo PL-06 hiện ở cả hồ sơ
// lô và biên bản (chỉ cảnh báo). Để bài chạy nhanh: NA-02 và NA-04.
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { materialLotPlan } from '../../app/server/src/seed/fake-company-materials.js';
import { companyUnits, loadCompanyStep, memoryProgressStore, moneyProjects } from '../../app/server/src/seed/fake-company-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const CODES = ['GLC-NA-02', 'GLC-NA-04'];
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => CODES.includes(p.ma)) };

describe('GL-5d3: chọn dự án, chứng từ theo lô', () => {
  it('GL-5d3 PL-06: 11 dự án có phần tiền có phần hồ sơ vật liệu, nối sau (chỉ phần chi trả thầu phụ GD-10b đứng sau); lô đầu đủ chứng từ, lô cuối thiếu chứng chỉ chất lượng và gắn nghiệm thu', () => {
    const units = companyUnits(full).filter((u) => u.startsWith('vat-lieu:'));
    expect(units).toEqual(moneyProjects(full).map((p: Json) => `vat-lieu:${p.ma}`));
    expect(units).toHaveLength(11);
    const after = companyUnits(full).filter((u) => u.startsWith('chi-thau-phu:') || u === 'to-chuc:don-vi' || u === 'kiem-nhiem:tai-khoan' || u.startsWith('mua-hang:') || u.startsWith('tai-chinh:')).length; // GD-10b, GY-0002b, KT-VT-6, GL-8a, GL-8e nối sau GL-5d3
    expect(companyUnits(full).slice(-units.length - after, after ? -after : undefined)).toEqual(units);
    expect(materialLotPlan(0, 1)).toEqual({ chungTu: ['XUAT_XU', 'CHAT_LUONG', 'THI_NGHIEM'], ketQuaThiNghiem: 'DAT', ganNghiemThu: false });
    expect(materialLotPlan(0, 3).chungTu).toContain('CHAT_LUONG');
    expect(materialLotPlan(1, 3)).toEqual({ chungTu: ['XUAT_XU', 'CHAT_LUONG'], ketQuaThiNghiem: null, ganNghiemThu: false });
    // Lô cuối thiếu chứng chỉ chất lượng — chứng từ bắt buộc theo cấu hình mặc định (CHUA-DOI-CHIEU) — để thấy cảnh báo.
    expect(materialLotPlan(2, 3)).toEqual({ chungTu: ['XUAT_XU'], ketQuaThiNghiem: null, ganNghiemThu: true });
  });
});

describe.skipIf(!hasDatabase)('GL-5d3: nạp hồ sơ vật liệu qua API (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gl5d3')}`;
  const store = memoryProgressStore();

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-vl');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    // GL-8a (chuỗi mua hàng có báo giá, nối sau cùng) thêm phiếu nhập sau khi hồ sơ lô đã lập; bài này kiểm phần GL-5d3 nên đánh dấu
    // GL-8a đã nạp để lệnh nạp bỏ qua. GL-8a có bài riêng (fake-company-procurement.test.ts).
    // GL-8e (kế toán, dự thầu, bảo hiểm…) cũng nối sau cùng và có bài riêng (fake-company-finance.test.ts) nên cũng đánh dấu đã nạp.
    store.value = { daNap: companyUnits(data).filter((u) => u.startsWith('mua-hang:') || u.startsWith('tai-chinh:')), dangDo: [], dangLam: null };
    const r = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 900_000 }, store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
  }, 900_000);

  afterAll(async () => {
    await t?.close();
  });

  it('GL-5d3 PL-06: mỗi vật tư trên phiếu nhập, điều chuyển về kho công trình một lô; lô theo phiếu nhập có nhà cung cấp; lô cuối thiếu chứng chỉ chất lượng nên cảnh báo ở hồ sơ lô và ở biên bản nghiệm thu, biên bản không bị chặn', async () => {
    for (const code of CODES) {
      const project = await t.prisma.project.findUniqueOrThrow({ where: { code: `${code}${suffix}` } });
      const engineer = await t.prisma.user.findFirstOrThrow({ where: { roles: { some: { role: 'KY_THUAT_HIEN_TRUONG', projectId: project.id } } } });
      const site = await t.prisma.warehouse.findFirstOrThrow({ where: { projectId: project.id } });
      const vouchers = await t.prisma.stockVoucher.findMany({
        where: { status: 'DA_GHI_SO', OR: [{ kind: 'PHIEU_NHAP', projectId: project.id }, { kind: 'DIEU_CHUYEN', toWarehouseId: site.id }] },
        include: { lines: { select: { materialId: true } } },
      });
      const expected = vouchers.reduce((n, v) => n + new Set(v.lines.map((l) => l.materialId)).size, 0);
      const receipts = vouchers.filter((v) => v.kind === 'PHIEU_NHAP');
      expect(receipts.length).toBeGreaterThan(0);
      expect(expected).toBeGreaterThanOrEqual(2);

      const lots: Json[] = (await client.call('GET', `/du-an/${project.id}/ho-so-vat-lieu`, {}, adminToken)).sort((a: Json, b: Json) => a.so.localeCompare(b.so));
      expect(lots).toHaveLength(expected);
      const rows = await t.prisma.materialDossier.findMany({ where: { projectId: project.id } });
      expect(rows.every((r) => r.createdById === engineer.id)).toBe(true);

      // Lô đầu theo phiếu nhập (đường mua): có nhà cung cấp, đủ chứng từ, thí nghiệm đạt, không cảnh báo.
      const first = lots[0];
      expect(receipts.map((v) => v.id)).toContain(first.phieuNhap.id);
      expect(first.nhaCungCapId).toBe(receipts.find((v) => v.id === first.phieuNhap.id)!.partnerId);
      expect(first).toMatchObject({ du: true, thieu: [], ketQuaThiNghiem: 'DAT', canhBao: [], trangThaiDoiChieu: 'CHUA-DOI-CHIEU' });
      expect(first.taiLieu.filter((d: Json) => d.soTep > 0).map((d: Json) => d.loai)).toEqual(['XUAT_XU', 'CHAT_LUONG', 'THI_NGHIEM']);
      // Lô điều chuyển từ kho tổng: không có phiếu nhập của dự án, không có nhà cung cấp.
      for (const l of lots.filter((x) => !x.phieuNhap)) expect(l.nhaCungCapId).toBeNull();

      // Lô cuối: thiếu chứng chỉ chất lượng, gắn biên bản nghiệm thu mới nhất của hợp đồng nhận thầu.
      const last = lots[lots.length - 1];
      expect(last).toMatchObject({ du: false, thieu: ['CHAT_LUONG'] });
      expect(last.canhBao).toHaveLength(1);
      expect(last.canhBao[0]).toContain('chứng chỉ chất lượng');
      expect(last.canhBao[0]).toContain('PL-06');
      expect(last.bienBanNghiemThu).toHaveLength(1);
      const record = await client.call('GET', `/nghiem-thu/bien-ban/${last.bienBanNghiemThu[0].id}`, {}, adminToken);
      expect(record.canhBao.some((w: string) => w.includes(last.so) && w.includes('chứng chỉ chất lượng'))).toBe(true);
      const main = await t.prisma.contract.findFirstOrThrow({ where: { projectId: project.id, direction: 'NHAN_THAU' } });
      expect(record.contractId).toBe(main.id);
      // Các lô giữa đủ chứng từ bắt buộc.
      for (const l of lots.slice(1, -1)) expect(l).toMatchObject({ du: true, canhBao: [] });
      // Chứng từ là tệp ghi rõ "giả lập".
      const file = await t.prisma.attachment.findFirstOrThrow({ where: { entityType: 'MaterialDocOrigin', entityId: last.id } });
      expect(file.fileName).toContain('gia-lap');
    }
  });

  it('GL-5d3: chạy lại không nhân đôi hồ sơ vật liệu, chứng từ', async () => {
    const ids = (await t.prisma.project.findMany({ where: { code: { endsWith: suffix } }, select: { id: true } })).map((x) => x.id);
    const mine = { projectId: { in: ids } };
    const count = () => Promise.all([t.prisma.materialDossier.count({ where: mine }), t.prisma.attachment.count({ where: mine })]);
    const before = await count();
    store.value!.daNap = store.value!.daNap.filter((u) => !u.startsWith('vat-lieu:'));
    const again = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 600_000 }, store);
    expect(again.dangDo.sort()).toEqual(CODES.map((c) => `vat-lieu:${c}`).sort());
    expect(await count()).toEqual(before);
  }, 300_000);
});
