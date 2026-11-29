// TQ-5 (docs/58 mục D.5): thẻ Vật tư của tổng quan.
// Ngân sách là dự toán khoản mục VL và khoản mục con của phiên bản đã duyệt đang áp dụng.
// Đã mua là tổng sau thuế của đơn đã duyệt hoặc đã đóng. Mười vật tư cộng thành tiền trước thuế.
// Còn lại chỉ cộng dự án xem được cả hai số — không lấy hiệu của hai tổng lệch phạm vi.
// Không có quyền thì null, không trả 0.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assembleMaterialOverview, materialRemainder, type MaterialProjectSlice } from '../../app/server/src/overview/overview-materials-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const AT = '2026-11-29';

function slice(partial: Partial<MaterialProjectSlice> & Pick<MaterialProjectSlice, 'duAnId'>): MaterialProjectSlice {
  return { ma: partial.duAnId, ten: 'Dự án giả lập', seesBudget: true, seesPurchase: true, duToanVL: 0n, daMua: 0n, vatTu: [], nhaCungCap: [], ...partial };
}

describe('TQ-5: hàm thuần vật tư', () => {
  it('còn lại = ngân sách − đã mua, kể cả khi mua vượt dự toán', () => {
    expect(materialRemainder(85_000_000n, 50_000_000n)).toBe(35_000_000n);
    expect(materialRemainder(10n, 40n)).toBe(-30n);
  });

  it('còn lại toàn công ty không lấy hiệu của hai tổng lệch phạm vi; mười vật tư bỏ dòng thứ 11; không ai xem giá mua thì danh sách là null', () => {
    const materials = Array.from({ length: 11 }, (_, index) => {
      const amount = BigInt(11 - index) * 1_000_000n;
      return { vatTuId: `vt-${index}`, ma: `M${String(11 - index).padStart(2, '0')}`, ten: 'Vật tư', donVi: 'kg', soTien: amount };
    });
    const both = slice({
      duAnId: 'a', ma: 'A', seesBudget: true, seesPurchase: true, duToanVL: 100n, daMua: 40n,
      vatTu: materials,
      nhaCungCap: [{ doiTacId: 'ncc', ten: 'Nhà cung cấp', soTien: 40n, duAnIds: ['a'] }],
    });
    const budgetOnly = slice({ duAnId: 'b', ma: 'B', seesBudget: true, seesPurchase: false, duToanVL: 1_000n, daMua: 9_000n, vatTu: [{ vatTuId: 'an', ma: 'AN', ten: 'Bị che', donVi: 'kg', soTien: 9_000n }], nhaCungCap: [] });
    const purchaseOnly = slice({
      duAnId: 'c', ma: 'C', seesBudget: false, seesPurchase: true, duToanVL: 8_000n, daMua: 5n,
      vatTu: [{ vatTuId: 'vt-0', ma: 'M11', ten: 'Cùng vật tư', donVi: 'kg', soTien: 3n }],
      nhaCungCap: [{ doiTacId: 'ncc', ten: 'Nhà cung cấp', soTien: 5n, duAnIds: ['c'] }],
    });
    const view = assembleMaterialOverview([both, budgetOnly, purchaseOnly]);
    expect(view.nganSach.duToan).toBe(1_100n);
    expect(view.nganSach.daMua).toBe(45n);
    // 1.100 − 45 = 1.055, nhưng dự án B không xem được giá mua và dự án C không xem được dự toán.
    expect(view.nganSach.conLai).toBe(60n);
    expect(view.nganSach).toMatchObject({ soDuAnKhongXemDuToan: 1, soDuAnKhongXemMua: 1, soDuAnKhongTinhConLai: 2 });
    expect(view.duAn.map((row) => row.conLai)).toEqual([60n, null, null]);
    expect(view.vatTuLonNhat).toHaveLength(10);
    expect(view.vatTuLonNhat?.[0]).toMatchObject({ ma: 'M11', soTien: 11_000_003n });
    expect(view.vatTuLonNhat?.map((row) => row.ma)).not.toContain('M01');
    expect(view.vatTuLonNhat?.some((row) => row.ma === 'AN')).toBe(false);
    expect(view.nhaCungCap).toEqual([{ doiTacId: 'ncc', ten: 'Nhà cung cấp', soTien: 45n, duAnIds: ['a', 'c'] }]);

    const hidden = assembleMaterialOverview([slice({ duAnId: 'z', seesBudget: true, seesPurchase: false, duToanVL: 10n, daMua: 4n })]);
    expect(hidden.nganSach).toMatchObject({ duToan: 10n, daMua: null, conLai: null });
    expect(hidden.vatTuLonNhat).toBeNull();
    expect(hidden.nhaCungCap).toBeNull();
  });

  it('hòa tiền thì xếp mã vật tư và tên nhà cung cấp theo thứ tự chữ', () => {
    const view = assembleMaterialOverview([slice({
      duAnId: 'a',
      vatTu: [
        { vatTuId: '2', ma: 'B', ten: 'Hai', donVi: 'kg', soTien: 5n },
        { vatTuId: '1', ma: 'A', ten: 'Một', donVi: 'kg', soTien: 5n },
      ],
      nhaCungCap: [
        { doiTacId: '2', ten: 'Bê tông', soTien: 5n, duAnIds: ['a'] },
        { doiTacId: '1', ten: 'Cát', soTien: 5n, duAnIds: ['a'] },
      ],
    })]);
    expect(view.vatTuLonNhat?.map((row) => row.ma)).toEqual(['A', 'B']);
    expect(view.nhaCungCap?.map((row) => row.ten)).toEqual(['Bê tông', 'Cát']);
  });
});

describe.skipIf(!hasDatabase)('TQ-5: API vật tư tổng quan (PostgreSQL)', () => {
  let t: TestApp;
  let pA: string;
  let pB: string;
  let codeA: string;
  let director: TestUser;
  let chief: TestUser;
  let keeper: TestUser;
  let mixed: TestUser;
  let supplierAName = '';
  let supplierBName = '';
  const materialCode = new Map<number, string>();
  let tinyCode = '';

  const load = (user: TestUser, ngay = AT) => api(t.app, user).get(`/tong-quan/vat-tu?ngay=${ngay}`);

  beforeAll(async () => {
    t = await createTestApp();
    pA = await createProject(t.prisma, 'Dự án cầu giả lập (vật tư tổng quan)');
    pB = await createProject(t.prisma, 'Dự án khác giả lập (vật tư tổng quan)');
    codeA = (await t.prisma.project.findUniqueOrThrow({ where: { id: pA }, select: { code: true } })).code;
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: pA }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: pA }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId: pA }], [{ projectId: pA, permission: 'KHO_XEM_GIA' }]);
    mixed = await createUser(
      t.prisma,
      [{ role: 'GIAM_DOC_DU_AN', projectId: pA }, { role: 'THU_KHO', projectId: pB }],
      [{ projectId: pB, permission: 'KHO_XEM_GIA' }],
    );
    const vl = await t.prisma.costCode.findUnique({ where: { code: 'VL' } });
    const nc = await t.prisma.costCode.findUnique({ where: { code: 'NC' } });
    if (!vl || !nc) throw new Error('Thiếu khoản mục VL hoặc NC trong danh mục chi phí.');
    const child = await t.prisma.costCode.create({ data: { code: uniq('VL'), name: 'Vật liệu con giả lập', parentId: vl.id, sortOrder: 90 } });
    const budget = async (projectId: string, version: number, status: 'DA_DUYET' | 'NHAP', effectiveDate: string, lines: { costCodeId: string; amount: bigint }[]) => {
      const row = await t.prisma.costBudget.create({ data: { projectId, version, status, effectiveDate: day(effectiveDate), createdById: director.id } });
      if (lines.length) await t.prisma.costBudgetLine.createMany({ data: lines.map((line) => ({ projectId, budgetId: row.id, costCodeId: line.costCodeId, amount: line.amount })) });
    };
    await budget(pA, 0, 'DA_DUYET', '2026-01-01', [{ costCodeId: vl.id, amount: 10_000_000n }]);
    await budget(pA, 1, 'DA_DUYET', '2026-11-01', [
      { costCodeId: vl.id, amount: 80_000_000n },
      { costCodeId: child.id, amount: 5_000_000n },
      { costCodeId: nc.id, amount: 50_000_000n },
    ]);
    await budget(pA, 2, 'DA_DUYET', '2026-12-15', [{ costCodeId: vl.id, amount: 9_000_000_000_000n }]);
    await budget(pA, 3, 'NHAP', '2026-11-01', [{ costCodeId: vl.id, amount: 8_000_000_000_000n }]);
    await budget(pB, 0, 'DA_DUYET', '2026-01-01', [{ costCodeId: vl.id, amount: 1_000_000_000n }]);

    const supplierA = await createPartner(t.prisma, 'Nhà cung cấp A giả lập (vật tư tổng quan)', ['NHA_CUNG_CAP']);
    const supplierB = await createPartner(t.prisma, 'Nhà cung cấp B giả lập (vật tư tổng quan)', ['NHA_CUNG_CAP']);
    supplierAName = supplierA.name;
    supplierBName = supplierB.name;
    const materials = [];
    for (let amount = 11; amount >= 1; amount -= 1) {
      const code = uniq(`VT${String(amount).padStart(2, '0')}`);
      materialCode.set(amount, code);
      materials.push(await t.prisma.material.create({ data: { code, name: `Vật tư ${amount} giả lập`, unit: 'kg' } }));
    }
    tinyCode = uniq('VT00');
    const tiny = await t.prisma.material.create({ data: { code: tinyCode, name: 'Vật tư nhỏ giả lập', unit: 'kg' } });
    const order = async (projectId: string, seq: number, status: 'DA_DUYET' | 'DA_DONG' | 'NHAP' | 'HUY', date: string, supplierId: string, total: bigint, lines: { materialId: string; lineTotal: bigint }[]) => {
      await t.prisma.purchaseOrder.create({
        data: {
          projectId, seq, number: uniq('DM'), status, date: day(date), supplierId, subtotal: total, vatAmount: 0n, total, createdById: director.id,
          lines: { create: lines.map((line, index) => ({ projectId, materialId: line.materialId, quantity: '1', unitCost: line.lineTotal, lineTotal: line.lineTotal, requisitionLineId: randomUUID(), sortOrder: index })) },
        },
      });
    };
    await order(pA, 1, 'DA_DUYET', '2026-11-15', supplierA.id, 42_000_000n, materials.map((item, index) => ({ materialId: item.id, lineTotal: BigInt(11 - index) * 1_000_000n })));
    await order(pA, 2, 'DA_DONG', '2026-11-20', supplierB.id, 8_000_000n, [{ materialId: tiny.id, lineTotal: 100n }]);
    await order(pA, 3, 'NHAP', '2026-11-10', supplierA.id, 7_000_000_000n, [{ materialId: tiny.id, lineTotal: 7_000_000_000n }]);
    await order(pA, 4, 'HUY', '2026-11-10', supplierA.id, 6_000_000_000n, [{ materialId: tiny.id, lineTotal: 6_000_000_000n }]);
    await order(pA, 5, 'DA_DUYET', '2026-12-01', supplierA.id, 9_000_000_000n, [{ materialId: tiny.id, lineTotal: 9_000_000_000n }]);
    await order(pB, 1, 'DA_DUYET', '2026-11-01', supplierB.id, 1_000n, [{ materialId: tiny.id, lineTotal: 1_000n }]);
  }, 180_000);

  afterAll(async () => {
    await t?.close();
  });

  it('giám đốc dự án: dự toán VL gồm khoản mục con, đã mua gồm thuế của đơn đã duyệt và đã đóng, còn lại do máy chủ tính', async () => {
    const body = (await load(director).expect(200)).body;
    expect(body.khoanMuc).toBe('VL');
    expect(body.coKhoanMuc).toBe(true);
    expect(String(body.ngay).slice(0, 10)).toBe(AT);
    expect(body.nganSach).toMatchObject({ duToan: '85000000', daMua: '50000000', conLai: '35000000', soDuAnKhongXemDuToan: 0, soDuAnKhongXemMua: 0, soDuAnKhongTinhConLai: 0 });
    expect(body.duAn).toEqual([expect.objectContaining({ duAnId: pA, ma: codeA, duToan: '85000000', daMua: '50000000', conLai: '35000000' })]);
    expect(body.vatTuLonNhat).toHaveLength(10);
    expect(body.vatTuLonNhat[0]).toMatchObject({ ma: materialCode.get(11), ten: 'Vật tư 11 giả lập', donVi: 'kg', soTien: '11000000' });
    expect(body.vatTuLonNhat[9].ma).toBe(materialCode.get(2));
    expect(body.vatTuLonNhat.map((row: { ma: string }) => row.ma)).not.toContain(materialCode.get(1));
    expect(body.vatTuLonNhat.map((row: { ma: string }) => row.ma)).not.toContain(tinyCode);
    expect(body.nhaCungCap).toEqual([
      expect.objectContaining({ ten: supplierAName, soTien: '42000000', duAnIds: [pA] }),
      expect.objectContaining({ ten: supplierBName, soTien: '8000000', duAnIds: [pA] }),
    ]);
    expect(body.ghiChu.join(' ')).toContain('khoản mục con');
  });

  it('ngày trước phiên bản mới và trước đơn tháng 11 thì dùng dự toán cũ và chưa mua', async () => {
    const body = (await load(director, '2026-10-01').expect(200)).body;
    expect(body.nganSach).toMatchObject({ duToan: '10000000', daMua: '0', conLai: '10000000' });
    expect(body.vatTuLonNhat).toEqual([]);
    expect(body.nhaCungCap).toEqual([]);
  });

  it('chỉ huy trưởng không xem được dự toán lẫn giá mua; thủ kho được cấp xem giá thì thấy đã mua nhưng không thấy ngân sách', async () => {
    const hidden = (await load(chief).expect(200)).body;
    expect(hidden.nganSach).toMatchObject({ duToan: null, daMua: null, conLai: null, soDuAnKhongXemDuToan: 1, soDuAnKhongXemMua: 1, soDuAnKhongTinhConLai: 1 });
    expect(hidden.duAn[0]).toMatchObject({ duAnId: pA, duToan: null, daMua: null, conLai: null });
    expect(hidden.vatTuLonNhat).toBeNull();
    expect(hidden.nhaCungCap).toBeNull();

    const stock = (await load(keeper).expect(200)).body;
    expect(stock.nganSach).toMatchObject({ duToan: null, daMua: '50000000', conLai: null, soDuAnKhongXemDuToan: 1, soDuAnKhongXemMua: 0, soDuAnKhongTinhConLai: 1 });
    expect(stock.duAn[0]).toMatchObject({ duToan: null, daMua: '50000000', conLai: null });
    expect(stock.vatTuLonNhat).toHaveLength(10);
    expect(stock.nhaCungCap).toHaveLength(2);
  });

  it('còn lại không trừ số đã mua của dự án mà người xem không thấy dự toán, và không cộng dự án không được giao', async () => {
    const body = (await load(mixed).expect(200)).body;
    const rowA = body.duAn.find((row: { duAnId: string }) => row.duAnId === pA);
    const rowB = body.duAn.find((row: { duAnId: string }) => row.duAnId === pB);
    expect(body.duAn).toHaveLength(2);
    expect(body.nganSach.duToan).toBe('85000000');
    expect(body.nganSach.daMua).toBe('50001000');
    expect(body.nganSach.conLai).toBe('35000000');
    expect(body.nganSach.soDuAnKhongTinhConLai).toBe(1);
    expect(rowA).toMatchObject({ duToan: '85000000', daMua: '50000000', conLai: '35000000' });
    expect(rowB).toMatchObject({ duToan: null, daMua: '1000', conLai: null });
    const supplierB = body.nhaCungCap.find((row: { ten: string }) => row.ten === supplierBName);
    expect(supplierB.soTien).toBe('8001000');
    expect(supplierB.duAnIds).toEqual([pA, pB].sort());
  });

  it('ngày sai thì từ chối; chưa đăng nhập thì không xem', async () => {
    await load(director, 'khong-phai-ngay').expect(400);
    await api(t.app).get('/tong-quan/vat-tu').expect(401);
  });
});
