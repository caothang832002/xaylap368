// Issue #52 mục 03 (TQ-1 docs/46: `GET /tong-quan?ngay=` là xem TẠI một ngày): đã nghiệm thu và đã thu chỉ cộng chứng từ phát sinh đến hết
// ngày xem; có số đầu kỳ đã duyệt thì thêm điều kiện sau ngày chốt (M32-16e). Một hợp đồng nhận thầu 368 làm toàn bộ, thuế 0.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner } from './helpers/fixtures.js';

const M = 1_000_000n;
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe.skipIf(!hasDatabase)('Issue #52 mục 03: tổng quan xem tại một ngày', () => {
  let t: TestApp;
  let project: string;
  let director: TestUser;
  let contractId: string;
  let investorId: string;

  const row = async (ngay: string) => {
    const body = (await api(t.app, director).get(`/tong-quan?ngay=${ngay}`).expect(200)).body as { duAn: { duAnId: string; daNghiemThu368: string; daThu368: string }[] };
    const r = body.duAn.find((d) => d.duAnId === project)!;
    return [BigInt(r.daNghiemThu368), BigInt(r.daThu368)];
  };

  beforeAll(async () => {
    t = await createTestApp();
    project = await createProject(t.prisma, 'Dự án giả lập (ngày xem tổng quan)');
    const editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: project }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: project }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (ngày xem)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập (ngày xem)', ['THANH_VIEN_LIEN_DANH'], true);
    const c = await createContractViaApi(t.app, editor, project, {
      chieu: 'NHAN_THAU', so: 'HĐ-NX-01', ngayKy: '2026-11-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000', thueGtgtPhanVan: 0,
      phan: [{ ma: 'P1', ten: 'Phần đường', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    await activateVersion(t.prisma, c.versions[0].id, '2026-11-01');
    contractId = c.id;
    investorId = investor.id;
    // Mỗi ngày một lần nghiệm thu và một lần thu bằng nhau: 01/12 100 triệu, 13/12 50 triệu, 15/12 200 triệu.
    for (const [iso, amount] of [['2026-12-01', 100n * M], ['2026-12-13', 50n * M], ['2026-12-15', 200n * M]] as const) {
      await t.prisma.acceptanceEvent.create({ data: { projectId: project, contractId: c.id, recordId: randomUUID(), acceptedDate: day(iso), amount, lines: [] } });
      await t.prisma.cashEntry.create({ data: { projectId: project, contractId: c.id, direction: 'THU', date: day(iso), amount, partnerId: investor.id, documentRef: `PT-${iso}` } });
    }
  });

  afterAll(async () => {
    await t?.close();
  });

  it('03a: xem ngày 13/12 chỉ cộng chứng từ đến hết 13/12 (150 triệu), không cộng chứng từ 15/12', async () => {
    expect(await row('2026-12-13')).toEqual([150n * M, 150n * M]);
    expect(await row('2026-11-30')).toEqual([0n, 0n]);
    expect(await row('2026-12-15')).toEqual([350n * M, 350n * M]);
  });

  it('X09: hóa đơn lập sau ngày xem không cộng vào "đã xuất hóa đơn"; hủy hoặc thay thế sau ngày xem thì tại ngày xem vẫn còn hiệu lực', async () => {
    const inv = (number: string, iso: string, total: bigint, extra: Record<string, unknown> = {}) =>
      t.prisma.invoice.create({ data: { projectId: project, contractId, direction: 'BAN_RA', number, series: 'C26TGL', date: day(iso), partnerId: investorId, amountBeforeTax: total, vatAmount: 0n, totalAmount: total, ...extra } });
    await inv('0000001', '2026-12-01', 100n * M);
    await inv('0000002', '2026-12-14', 120n * M); // lập sau 13/12
    await inv('0000003', '2026-12-05', 30n * M, { cancelledAt: new Date('2026-12-14T03:00:00.000Z'), cancelReason: 'Hủy giả lập' }); // hủy ngày 14/12
    const replacing = await inv('0000005', '2026-12-14', 45n * M, { kind: 'THAY_THE' });
    await inv('0000004', '2026-12-02', 40n * M, { replacedById: replacing.id }); // bị thay thế bởi hóa đơn lập 14/12
    const invoiced = async (ngay: string) => {
      const body = (await api(t.app, director).get(`/tong-quan?ngay=${ngay}`).expect(200)).body as { duAn: { duAnId: string; daXuatHoaDon368: string }[] };
      return BigInt(body.duAn.find((d) => d.duAnId === project)!.daXuatHoaDon368);
    };
    expect(await invoiced('2026-11-30')).toBe(0n);
    // 13/12: hóa đơn 1 (100) + 3 (30, chưa hủy) + 4 (40, chưa bị thay thế) = 170 triệu; chưa có 2 và 5.
    expect(await invoiced('2026-12-13')).toBe(170n * M);
    // 15/12: hóa đơn 1 (100) + 2 (120) + 5 (45, thay cho 4); 3 đã hủy = 265 triệu.
    expect(await invoiced('2026-12-15')).toBe(265n * M);
  });

  it('03b, 03c: có số đầu kỳ chốt 01/12 (bằng 0): chỉ cộng biến động sau ngày chốt đến hết ngày xem', async () => {
    await t.prisma.projectOpeningBalance.create({
      data: {
        projectId: project, cutoffDate: day('2026-12-01'), status: 'DA_DUYET', outputBeforeYear: 0n, outputInYear: 0n,
        revenueBeforeYear: 0n, revenueInYear: 0n, unpaidOnInvoices: 0n, createdById: director.id, updatedById: director.id, approvedById: director.id, approvedAt: new Date(),
      },
    });
    expect(await row('2026-12-13')).toEqual([50n * M, 50n * M]);
    expect(await row('2026-12-15')).toEqual([250n * M, 250n * M]);
  });
});
