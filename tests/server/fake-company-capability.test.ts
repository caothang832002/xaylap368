// GD-22c: lấp mục demo còn trống — kho hồ sơ năng lực (công trình đã làm, cho phép dùng cho dự thầu, tệp minh chứng), trạm trộn thứ hai
// (Nghệ An) cấp bê tông, vé giao và chuyến xe chở đất cho dự án Nghệ An chưa có ô tô tự đổ điều động. Phần tính thuần chạy không cần cơ sở
// dữ liệu; phần nạp qua API chạy trên PostgreSQL với tệp thu gọn. Mọi số liệu là giả lập (data/gia-lap).
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { capabilityProjects, capabilityUnits, workTypeOfName } from '../../app/server/src/seed/fake-company-capability.js';
import { companyUnits, lateUnits, loadCompanyStep, memoryProgressStore } from '../../app/server/src/seed/fake-company-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));

describe('GD-22c: dữ liệu năng lực, trạm trộn Nghệ An trong tệp', () => {
  it('phần năng lực toàn công ty rồi bốn dự án Nghệ An, nối sau cùng (sau GL-8e)', () => {
    const units = companyUnits(full);
    const added = capabilityUnits(full);
    expect(added).toEqual(['nang-luc:cong-ty', 'nang-luc:GLC-NA-01', 'nang-luc:GLC-NA-02', 'nang-luc:GLC-NA-03', 'nang-luc:GLC-NA-04']);
    expect(units.slice(-added.length)).toEqual(added);
    expect(lateUnits(units)).toEqual(expect.arrayContaining(added));
  });

  it('công trình đã làm: mã không trùng, loại và cấp có trong cấu hình mặc định, giá trị phần 368 ≤ giá trị hợp đồng (số nguyên đồng), ghi giả lập', () => {
    const refs = full.nangLucVanChuyen.congTrinhDaLam as Json[];
    expect(refs.length).toBeGreaterThanOrEqual(6);
    expect(new Set(refs.map((r) => r.ma)).size).toBe(refs.length);
    for (const r of refs) {
      expect(['CAU', 'DUONG', 'NUT_GIAO', 'HA_TANG_KY_THUAT', 'KHAC']).toContain(r.loaiCongTrinh);
      expect(['DAC_BIET', 'I', 'II', 'III', 'IV']).toContain(r.capCongTrinh);
      expect(r.giaTriHopDong).toMatch(/^\d+$/);
      expect(BigInt(r.giaTriPhan368) <= BigInt(r.giaTriHopDong)).toBe(true);
      expect(r.namHoanThanh).toBeGreaterThanOrEqual(r.namKhoiCong);
      expect(`${r.ten} ${r.tenChuDauTu}`).toContain('giả lập');
    }
    expect(refs.some((r) => r.duocDung === false)).toBe(true); // một công trình chưa cho phép dùng
    expect(workTypeOfName('Cầu dân sinh bản Khe Giả (giả lập)')).toBe('CAU');
    expect(workTypeOfName('Kè và đường ven suối Giả Lập (giả lập)')).toBe('DUONG');
  });
});

/** Tệp thu gọn: một dự án Nghệ An đang thi công (chưa có ô tô tự đổ) và một dự án đã hoàn thành (gợi ý đưa vào kho). */
const data: Json = {
  ...full,
  duAn: full.duAn.filter((p: Json) => ['GLC-NA-01', 'GLC-NA-05'].includes(p.ma)),
};

describe.skipIf(!hasDatabase)('GD-22c: nạp năng lực, trạm trộn Nghệ An qua API (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gd22c')}`;
  const store = memoryProgressStore();
  const opts = () => ({ today: new Date(), suffix, password, budgetMs: 1_500_000 });
  const projectId = async () => (await t.prisma.project.findUniqueOrThrow({ where: { code: `GLC-NA-01${suffix}` } })).id;
  const plantOf = () => t.prisma.mixingPlant.findUniqueOrThrow({ where: { code: `GLC-TT-02${suffix}` } });
  const refsOf = () => t.prisma.referenceProject.findMany({ where: { code: { endsWith: suffix } } });

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-nl');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    // Các đợt GL-8 khác có bài riêng; chỉ cần danh mục công trường toàn công ty (dung tích thùng ô tô tự đổ) trước phần này.
    const units = companyUnits(data);
    store.value = { daNap: lateUnits(units).filter((u) => !u.startsWith('nang-luc:') && u !== 'cong-truong:cong-ty'), dangDo: [], dangLam: null };
    const r = await loadCompanyStep(client, adminToken, data, opts(), store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
    expect(store.value!.daNap).toEqual(expect.arrayContaining(['nang-luc:cong-ty', 'nang-luc:GLC-NA-01']));
  }, 1_500_000);

  afterAll(async () => {
    await t?.close();
  });

  it('kho hồ sơ năng lực: công trình đã làm theo tệp có tệp minh chứng, cho phép dùng trừ công trình ghi chưa đủ hồ sơ; API trả về đủ', async () => {
    const refs = await refsOf();
    const spec = full.nangLucVanChuyen.congTrinhDaLam as Json[];
    for (const s of spec) {
      const row = refs.find((r) => r.code === `${s.ma}${suffix}`)!;
      expect(row).toBeDefined();
      expect(row.usableForBid).toBe(s.duocDung !== false);
      expect(row.contractValue.toString()).toBe(s.giaTriHopDong);
      const files = await t.prisma.capabilityFile.count({ where: { ownerType: 'ReferenceProject', ownerId: row.id } });
      expect(files).toBe(s.duocDung === false ? 1 : 2);
    }
    const planner = await client.login(`kehoach.dauthau.gialap${suffix}`, password);
    const list = (await client.call('GET', '/nang-luc/cong-trinh', {}, planner)) as { ma: string }[];
    expect(list.filter((r) => r.ma.endsWith(suffix)).length).toBe(refs.length);
  });

  it('trạm trộn Nghệ An có hai cấp phối đã duyệt và đơn giá chuyển nội bộ; GLC-NA-01 có 3 vé giao (2 đã nhận, 1 đang đến) và 9 chuyến xe (6 đã xác nhận)', async () => {
    const plant = await plantOf();
    expect(await t.prisma.mixDesign.count({ where: { plantId: plant.id, status: 'DA_DUYET' } })).toBe(2);
    expect(await t.prisma.mixTransferPrice.count({ where: { plantId: plant.id } })).toBe(2);
    const pid = await projectId();
    const tickets = await t.prisma.deliveryTicket.findMany({ where: { plantId: plant.id, projectId: pid } });
    expect(tickets).toHaveLength(3);
    expect(tickets.filter((x) => x.status === 'DA_XUAT')).toHaveLength(1);
    expect(tickets.filter((x) => x.receivedQuantity !== null)).toHaveLength(2);
    const trips = await t.prisma.haulTrip.findMany({ where: { projectId: pid } });
    expect(trips).toHaveLength(9);
    expect(trips.filter((x) => x.status === 'DA_XAC_NHAN')).toHaveLength(6);
    expect(trips.every((x) => x.routeId !== null)).toBe(true);
  });

  it('chạy lại không nhân đôi (dấu hiệu đã làm → dở dang)', async () => {
    const pid = await projectId();
    const count = async () => [(await refsOf()).length, await t.prisma.mixingPlant.count({ where: { code: { endsWith: suffix } } }), await t.prisma.deliveryTicket.count({ where: { projectId: pid } }), await t.prisma.haulTrip.count({ where: { projectId: pid } })];
    const before = await count();
    store.value!.daNap = store.value!.daNap.filter((u) => !u.startsWith('nang-luc:'));
    const again = await loadCompanyStep(client, adminToken, data, opts(), store);
    expect(again.dangDo).toEqual(expect.arrayContaining(capabilityUnits(data)));
    expect(capabilityProjects(data)).toEqual(['GLC-NA-01']);
    expect(await count()).toEqual(before);
  }, 300_000);
});
