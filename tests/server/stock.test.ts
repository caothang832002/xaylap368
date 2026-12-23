// M9-1 (docs/45): danh mục vật tư, kho, phiếu kho, sổ kho.
// Mục 6: bài 1 (nhập, xuất, hoàn, điều chuyển: tồn đúng, không âm), bài 2 (giá bình quân gia quyền sau hai lần nhập khác giá),
// bài 8 (thủ kho không thấy giá mua qua API và xuất Excel). Bài 3–7: việc M9-2, M9-3, M9-4.
// Dữ liệu trong tệp này đều là giả lập.
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { averageCost, buildPosting, issueValue, runningBalances, stockKey, type Balance, type PostingLine } from '../../app/server/src/stock/stock-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const Q = 10_000n; // một đơn vị số lượng
const line = (id: string, quantity: bigint, extra: Partial<PostingLine> = {}): PostingLine => ({ id, materialId: 'xm', materialName: 'Xi măng giả lập', quantity, unitCost: null, ...extra });
const bal = (quantity: bigint, value: bigint): Map<string, Balance> => new Map([[stockKey('k1', 'xm'), { quantity, value }]]);

describe('M9-1: hàm thuần sổ kho', () => {
  it('M9 bài 2 (phần tính): giá xuất bình quân gia quyền sau hai lần nhập khác giá, làm tròn một lần đến đồng', () => {
    // Nhập 100 × 1.500.000 rồi 50 × 1.800.000 → tồn 150, giá trị 240.000.000, bình quân 1.600.000.
    const b: Balance = { quantity: 150n * Q, value: 240_000_000n };
    expect(averageCost(b)).toBe(1_600_000n);
    expect(issueValue(b, 60n * Q)).toBe(96_000_000n);
    // Số lẻ: tồn 3 trị giá 100 đồng, xuất 1 → 33 đồng; xuất hết phần còn lại thì lấy hết giá trị còn lại, sổ không còn lẻ.
    expect(issueValue({ quantity: 3n * Q, value: 100n }, 1n * Q)).toBe(33n);
    expect(issueValue({ quantity: 2n * Q, value: 67n }, 2n * Q)).toBe(67n);
    expect(issueValue({ quantity: 3n * Q, value: 200n }, 1n * Q)).toBe(67n); // 66,67 → nửa lên
    expect(averageCost({ quantity: 0n, value: 0n })).toBeNull();
    // Số tiền vượt giới hạn số thực vẫn đúng từng đồng.
    expect(issueValue({ quantity: 3n * Q, value: 900_000_000_000_000_003n }, 1n * Q)).toBe(300_000_000_000_000_001n);
  });

  it('M9 bài 1 (phần tính): phiếu xuất quá tồn không ghi sổ được; hai dòng cùng vật tư dùng số dư đã trừ của dòng trước', () => {
    const over = buildPosting('PHIEU_XUAT', 'k1', null, [line('a', 6n * Q), line('b', 5n * Q)], bal(10n * Q, 1000n));
    expect(over.problems).toHaveLength(1);
    expect(over.problems[0]).toMatch(/tồn 4\.0000.*không đủ để xuất 5\.0000/);
    const ok = buildPosting('PHIEU_XUAT', 'k1', null, [line('a', 6n * Q), line('b', 4n * Q)], bal(10n * Q, 1000n));
    expect(ok.problems).toEqual([]);
    expect(ok.entries.map((e) => [e.quantity, e.value])).toEqual([[-6n * Q, -600n], [-4n * Q, -400n]]);
    expect(buildPosting('PHIEU_XUAT', 'k1', null, [line('a', 0n)], bal(10n * Q, 1000n)).problems[0]).toMatch(/lớn hơn 0/);
  });

  it('phiếu nhập thiếu đơn giá không ghi sổ được; điều chuyển ra khỏi kho đi và vào kho nhận cùng một giá trị', () => {
    expect(buildPosting('PHIEU_NHAP', 'k1', null, [line('a', 5n * Q)], new Map()).problems[0]).toMatch(/chưa có đơn giá/);
    const receipt = buildPosting('PHIEU_NHAP', 'k1', null, [line('a', 25_000n, { unitCost: 1_500_001n })], new Map());
    expect(receipt.entries[0]).toMatchObject({ quantity: 25_000n, value: 3_750_003n }); // 2,5 × 1.500.001 = 3.750.002,5 → nửa lên
    const transfer = buildPosting('DIEU_CHUYEN', 'k1', 'k2', [line('a', 1n * Q)], bal(3n * Q, 100n));
    expect(transfer.entries).toEqual([
      { warehouseId: 'k1', materialId: 'xm', lineId: 'a', quantity: -1n * Q, value: -33n },
      { warehouseId: 'k2', materialId: 'xm', lineId: 'a', quantity: 1n * Q, value: 33n },
    ]);
  });

  it('phiếu hoàn: theo đúng giá đã xuất, không hoàn quá số đã xuất (tính cả các lần hoàn trước và dòng khác cùng phiếu)', () => {
    const source = { lineId: 'px1', quantity: 3n * Q, value: 100n, returnedQuantity: 1n * Q, returnedValue: 33n };
    const r = buildPosting('PHIEU_HOAN', 'k1', null, [line('a', 1n * Q, { source }), line('b', 1n * Q, { source })], new Map());
    expect(r.problems).toEqual([]);
    expect(r.entries.map((e) => e.value)).toEqual([33n, 34n]); // phần hoàn cuối lấy nốt giá trị còn lại: 33 + 33 + 34 = 100
    const tooMuch = buildPosting('PHIEU_HOAN', 'k1', null, [line('a', 25_000n, { source })], new Map());
    expect(tooMuch.problems[0]).toMatch(/chỉ còn hoàn được 2\.0000/);
    expect(buildPosting('PHIEU_HOAN', 'k1', null, [line('a', 1n * Q)], new Map()).problems[0]).toMatch(/dòng phiếu xuất gốc/);
  });

  it('kiểm kê: thiếu thì xuất theo giá bình quân, thừa thì nhập theo giá bình quân (hết tồn thì phải có đơn giá), khớp thì không có bút toán', () => {
    const shortage = buildPosting('KIEM_KE', 'k1', null, [line('a', 8n * Q)], bal(10n * Q, 1000n));
    expect(shortage.entries).toEqual([{ warehouseId: 'k1', materialId: 'xm', lineId: 'a', quantity: -2n * Q, value: -200n }]);
    expect(shortage.lines.get('a')).toEqual({ value: 200n, bookQuantity: 10n * Q });
    const surplus = buildPosting('KIEM_KE', 'k1', null, [line('a', 11n * Q)], bal(10n * Q, 1000n));
    expect(surplus.entries[0]).toMatchObject({ quantity: 1n * Q, value: 100n });
    expect(buildPosting('KIEM_KE', 'k1', null, [line('a', 10n * Q)], bal(10n * Q, 1000n)).entries).toEqual([]);
    expect(buildPosting('KIEM_KE', 'k1', null, [line('a', 1n * Q)], new Map()).problems[0]).toMatch(/phải ghi đơn giá/);
    expect(buildPosting('KIEM_KE', 'k1', null, [line('a', 1n * Q, { unitCost: 70n })], new Map()).entries[0]).toMatchObject({ value: 70n });
    expect(buildPosting('DIEU_CHINH', 'k1', null, [line('a', -11n * Q)], bal(10n * Q, 1000n)).problems[0]).toMatch(/tồn kho không được âm/);
  });

  it('sổ kho: số dư sau từng bút toán', () => {
    const rows = runningBalances([{ quantity: 10n * Q, value: 1000n }, { quantity: -4n * Q, value: -400n }, { quantity: 5n * Q, value: 800n }]);
    expect(rows.map((r) => [r.balanceQuantity, r.balanceValue])).toEqual([[10n * Q, 1000n], [6n * Q, 600n], [11n * Q, 1400n]]);
  });
});

describe.skipIf(!hasDatabase)('M9-1: kho, phiếu kho, sổ kho (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let keeper: TestUser; // thủ kho của dự án
  let keeper2: TestUser; // thủ kho thứ hai của dự án
  let supply: TestUser; // phòng vật tư (toàn công ty)
  let director: TestUser; // giám đốc dự án
  let chief: TestUser; // chỉ huy trưởng
  let otherKeeper: TestUser; // thủ kho dự án khác
  let siteId: string;
  let site2Id: string;
  let companyId: string;
  let cement: string;
  let steel: string;

  const post = async (user: TestUser, url: string, body?: object, status = 201) => {
    const res = await api(t.app, user).post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const get = async (user: TestUser, url: string, status = 200) => {
    const res = await api(t.app, user).get(url);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const stockOf = async (user: TestUser, warehouseId: string, materialId: string) => {
    const rows = (await get(user, `/kho/${warehouseId}/ton`)).dong as { vatTuId: string; soLuong: string; giaTri: string | null; giaBinhQuan: string | null }[];
    return rows.find((r) => r.vatTuId === materialId) ?? null;
  };
  /** Lập phiếu rồi ghi sổ luôn (người lập tự ghi sổ: chỉ cho phiếu nhập, xuất, hoàn, điều chuyển). */
  const posted = async (user: TestUser, warehouseId: string, body: object) => {
    const voucher = await post(user, `/kho/${warehouseId}/phieu`, body);
    return post(user, `/phieu-kho/${voucher.id}/ghi-so`);
  };
  const receipt = (materialId: string, soLuong: string, donGia: string, ngay = '2026-11-02') => ({ loai: 'PHIEU_NHAP', ngay, soChungTu: 'BBGN giả lập', dong: [{ vatTuId: materialId, soLuong, donGia }] });
  const issue = (materialId: string, soLuong: string, ngay = '2026-11-05') => ({ loai: 'PHIEU_XUAT', ngay, doiTuongXuat: 'TO_DOI', toDoi: 'Tổ bê tông giả lập', dong: [{ vatTuId: materialId, soLuong }] });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án kho giả lập');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập');
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    keeper2 = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: null }, { role: 'THU_KHO', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    otherKeeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId: otherProjectId }]);

    cement = (await post(supply, '/vat-tu', { ma: uniq('XM'), ten: 'Xi măng PCB40 giả lập', donVi: 'tấn', nhom: 'Xi măng', donViQuyDoi: 'bao', heSoQuyDoi: '0.05' })).id;
    steel = (await post(supply, '/vat-tu', { ma: uniq('THEP'), ten: 'Thép D16 giả lập', donVi: 'kg', nhom: 'Thép' })).id;
    siteId = (await post(supply, '/kho', { ma: uniq('KCT'), ten: 'Kho công trình giả lập', loai: 'CONG_TRINH', projectId })).id;
    site2Id = (await post(supply, '/kho', { ma: uniq('KCT'), ten: 'Kho bãi thép giả lập', loai: 'CONG_TRINH', projectId })).id;
    companyId = (await post(supply, '/kho', { ma: uniq('KTY'), ten: 'Kho công ty giả lập', loai: 'CONG_TY' })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('danh mục và kho: mã không trùng; thủ kho không sửa danh mục, không lập kho; kho công trình phải gắn dự án', async () => {
    const list = (await get(keeper, `/vat-tu?tim=${encodeURIComponent('PCB40 giả')}`)) as { id: string; donViQuyDoi: string; heSoQuyDoi: string }[];
    expect(list.find((m) => m.id === cement)).toMatchObject({ donViQuyDoi: 'bao', heSoQuyDoi: '0.0500' });
    await post(keeper, '/vat-tu', { ma: uniq('X'), ten: 'Vật tư giả lập', donVi: 'cái' }, 403);
    await post(keeper, '/kho', { ma: uniq('K'), ten: 'Kho giả lập', loai: 'CONG_TRINH', projectId }, 403);
    await post(supply, '/kho', { ma: uniq('K'), ten: 'Kho giả lập', loai: 'CONG_TRINH' }, 400);
    await post(supply, '/vat-tu', { ma: uniq('X'), ten: 'Vật tư giả lập', donVi: 'cái', donViQuyDoi: 'hộp' }, 400);
    const code = uniq('TRUNG');
    await post(supply, '/vat-tu', { ma: code, ten: 'Vật tư giả lập', donVi: 'cái' });
    await post(supply, '/vat-tu', { ma: code, ten: 'Vật tư giả lập khác', donVi: 'cái' }, 409);
  });

  it('RS-2312: danh mục hơn 2.000 vật tư vẫn trả đủ, không cắt ngầm phần cuối', async () => {
    const prefix = uniq('NHIEU');
    await t.prisma.material.createMany({ data: Array.from({ length: 2050 }, (_, i) => ({ code: `${prefix}-${String(i).padStart(4, '0')}`, name: 'Vật tư giả lập', unit: 'cái' })) });
    try {
      const rows = (await get(supply, `/vat-tu?tim=${encodeURIComponent(prefix)}`)) as { ma: string }[];
      expect(rows).toHaveLength(2050);
    } finally {
      await t.prisma.material.deleteMany({ where: { code: { startsWith: `${prefix}-` } } });
    }
  });

  it('M9 bài 2: hai lần nhập khác giá — tồn, giá trị và giá bình quân gia quyền đúng; xuất theo giá bình quân', async () => {
    await posted(supply, siteId, receipt(cement, '100', '1500000'));
    await posted(supply, siteId, receipt(cement, '50', '1800000', '2026-11-03'));
    expect(await stockOf(supply, siteId, cement)).toMatchObject({ soLuong: '150.0000', giaTri: '240000000', giaBinhQuan: '1600000' });
    const out = await posted(keeper, siteId, issue(cement, '60'));
    expect(out.trangThai).toBe('DA_GHI_SO');
    expect(out.soPhieu).toMatch(/^PX-.*-0001$/);
    expect(await stockOf(supply, siteId, cement)).toMatchObject({ soLuong: '90.0000', giaTri: '144000000', giaBinhQuan: '1600000' });
    // Người có quyền xem giá thấy giá trị xuất trên phiếu.
    expect((await get(director, `/phieu-kho/${out.id}`)).dong[0]).toMatchObject({ soLuong: '60.0000', giaTri: '96000000' });
  });

  it('M9 bài 1: nhập, xuất, hoàn, điều chuyển — tồn đúng từng bước và không bao giờ âm', async () => {
    await posted(supply, siteId, { loai: 'PHIEU_NHAP', ngay: '2026-11-02', dong: [{ vatTuId: steel, soLuong: '1000.5', soLuongChungTu: '1002', donGia: '18000', soLo: 'LÔ-GL-01' }] });
    expect(await stockOf(keeper, siteId, steel)).toMatchObject({ soLuong: '1000.5000' });

    // Xuất quá tồn: bị chặn, sổ không đổi.
    const over = await post(keeper, `/kho/${siteId}/phieu`, issue(steel, '1000.5001'));
    const refused = await post(keeper, `/phieu-kho/${over.id}/ghi-so`, undefined, 409);
    expect(refused.chiTiet[0]).toMatch(/tồn kho không được âm/);
    expect((await get(keeper, `/phieu-kho/${over.id}`)).trangThai).toBe('NHAP');
    await api(t.app, keeper).delete(`/phieu-kho/${over.id}`).expect(200);

    const out = await posted(keeper, siteId, issue(steel, '400'));
    expect(await stockOf(keeper, siteId, steel)).toMatchObject({ soLuong: '600.5000' });

    // Hoàn: phải theo dòng phiếu xuất gốc, không quá số đã xuất.
    const sourceLine = out.dong[0].id as string;
    const tooMuch = await post(keeper, `/kho/${siteId}/phieu`, { loai: 'PHIEU_HOAN', ngay: '2026-11-06', phieuGocId: out.id, dong: [{ dongGocId: sourceLine, soLuong: '400.5' }] });
    await post(keeper, `/phieu-kho/${tooMuch.id}/ghi-so`, undefined, 409);
    await api(t.app, keeper).delete(`/phieu-kho/${tooMuch.id}`).expect(200);
    await post(keeper, `/kho/${siteId}/phieu`, { loai: 'PHIEU_HOAN', ngay: '2026-11-06', dong: [{ vatTuId: steel, soLuong: '1' }] }, 400);
    await posted(keeper, siteId, { loai: 'PHIEU_HOAN', ngay: '2026-11-06', phieuGocId: out.id, dong: [{ dongGocId: sourceLine, soLuong: '50' }] });
    expect(await stockOf(supply, siteId, steel)).toMatchObject({ soLuong: '650.5000', giaTri: '11709000' });

    // Điều chuyển sang kho thứ hai của dự án: kho đi giảm, kho nhận tăng, tổng không đổi.
    const transfer = await posted(keeper, siteId, { loai: 'DIEU_CHUYEN', ngay: '2026-11-07', khoNhanId: site2Id, dong: [{ vatTuId: steel, soLuong: '250.5' }] });
    expect(transfer.khoNhanId).toBe(site2Id);
    expect(await stockOf(supply, siteId, steel)).toMatchObject({ soLuong: '400.0000', giaTri: '7200000' });
    expect(await stockOf(supply, site2Id, steel)).toMatchObject({ soLuong: '250.5000', giaTri: '4509000' });
    await post(keeper, `/kho/${siteId}/phieu`, { loai: 'DIEU_CHUYEN', ngay: '2026-11-07', khoNhanId: siteId, dong: [{ vatTuId: steel, soLuong: '1' }] }, 400);
    // Điều chuyển quá tồn cũng bị chặn.
    const big = await post(keeper, `/kho/${siteId}/phieu`, { loai: 'DIEU_CHUYEN', ngay: '2026-11-07', khoNhanId: site2Id, dong: [{ vatTuId: steel, soLuong: '401' }] });
    await post(keeper, `/phieu-kho/${big.id}/ghi-so`, undefined, 409);
    await api(t.app, keeper).delete(`/phieu-kho/${big.id}`).expect(200);

    // Sổ kho: đủ các bút toán theo thứ tự, số dư sau từng bút toán, không bút toán nào làm tồn âm.
    const ledger = (await get(keeper, `/kho/${siteId}/so-kho?vatTuId=${steel}`)).dong as { soLuong: string; tonSau: string; loaiPhieu: string }[];
    expect(ledger.map((r) => [r.loaiPhieu, r.soLuong, r.tonSau])).toEqual([
      ['PHIEU_NHAP', '1000.5000', '1000.5000'],
      ['PHIEU_XUAT', '-400.0000', '600.5000'],
      ['PHIEU_HOAN', '50.0000', '650.5000'],
      ['DIEU_CHUYEN', '-250.5000', '400.0000'],
    ]);
    expect(ledger.every((r) => !r.tonSau.startsWith('-'))).toBe(true);
    const ledger2 = (await get(keeper, `/kho/${site2Id}/so-kho`)).dong as { soPhieu: string; phieuCuaKhoKhac: boolean; tonSau: string }[];
    expect(ledger2).toHaveLength(1);
    expect(ledger2[0]).toMatchObject({ soPhieu: transfer.soPhieu, phieuCuaKhoKhac: true, tonSau: '250.5000' });
  });

  it('M9 bài 1: hai người cùng xuất một lúc không làm tồn âm', async () => {
    const material = (await post(supply, '/vat-tu', { ma: uniq('CAT'), ten: 'Cát vàng giả lập', donVi: 'm3' })).id as string;
    await posted(supply, siteId, receipt(material, '10', '300000'));
    const a = await post(keeper, `/kho/${siteId}/phieu`, issue(material, '7'));
    const b = await post(keeper2, `/kho/${siteId}/phieu`, issue(material, '7'));
    const results = await Promise.all([api(t.app, keeper).post(`/phieu-kho/${a.id}/ghi-so`), api(t.app, keeper2).post(`/phieu-kho/${b.id}/ghi-so`)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await stockOf(keeper, siteId, material)).toMatchObject({ soLuong: '3.0000' });
  });

  it('phiếu đã ghi sổ không sửa, không xóa, không ghi sổ lần hai; phiếu nháp sửa được', async () => {
    const draft = await post(keeper, `/kho/${siteId}/phieu`, issue(cement, '1'));
    const edited = await api(t.app, keeper).put(`/phieu-kho/${draft.id}`, { ...issue(cement, '2'), loai: undefined });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect(edited.body.dong[0].soLuong).toBe('2.0000');
    await post(keeper, `/phieu-kho/${draft.id}/ghi-so`);
    await api(t.app, keeper).put(`/phieu-kho/${draft.id}`, issue(cement, '3')).expect(409);
    await api(t.app, keeper).delete(`/phieu-kho/${draft.id}`).expect(409);
    await post(keeper, `/phieu-kho/${draft.id}/ghi-so`, undefined, 409);
    expect(await t.prisma.stockEntry.count({ where: { voucherId: draft.id } })).toBe(1);
  });

  it('M9 bài 8: thủ kho không thấy giá mua qua API (tồn, sổ kho, phiếu) và qua tệp Excel; không ghi được đơn giá', async () => {
    const seen = JSON.stringify([
      await get(keeper, `/kho/${siteId}/ton`),
      await get(keeper, `/kho/${siteId}/so-kho`),
      await get(keeper, `/du-an/${projectId}/ton-kho`),
      await get(keeper, `/kho/${siteId}/phieu`),
    ]);
    // Các số tiền đã ghi ở các bài trên không được lọt ra dưới bất kỳ tên trường nào.
    for (const secret of ['1500000', '1800000', '1600000', '240000000', '96000000', '18009000']) expect(seen).not.toContain(secret);
    const stock = await get(keeper, `/kho/${siteId}/ton`);
    expect(stock).toMatchObject({ daCheGia: true, tongGiaTri: null });
    expect(stock.dong.every((r: { giaTri: unknown; giaBinhQuan: unknown }) => r.giaTri === null && r.giaBinhQuan === null)).toBe(true);
    const vouchers = (await get(keeper, `/kho/${siteId}/phieu?loai=PHIEU_NHAP`)) as { id: string }[];
    const detail = await get(keeper, `/phieu-kho/${vouchers[0].id}`);
    expect(detail).toMatchObject({ daCheGia: true, tongGiaTri: null });
    expect(detail.dong[0]).toMatchObject({ donGia: null, giaTri: null, coDonGia: true });
    // Chỉ huy trưởng xem được tồn công trình nhưng cũng không thấy giá.
    expect((await get(chief, `/du-an/${projectId}/ton-kho`)).daCheGia).toBe(true);
    // Giám đốc dự án thấy giá.
    expect((await get(director, `/kho/${siteId}/ton`)).daCheGia).toBe(false);

    const download = async (user: TestUser) => {
      const file = await api(t.app, user).get(`/kho/${siteId}/ton/xuat-excel`).buffer(true).parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      }).expect(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(file.body as ArrayBuffer);
      const cells: string[] = [];
      wb.worksheets[0].eachRow((row) => row.eachCell((cell) => cells.push(String(cell.value))));
      return cells;
    };
    const keeperCells = await download(keeper);
    expect(keeperCells).toContain('Tồn');
    expect(keeperCells.some((c) => /giá/i.test(c))).toBe(false);
    for (const secret of ['1600000', '144000000']) expect(keeperCells.join('|')).not.toContain(secret);
    const directorCells = await download(director);
    expect(directorCells).toContain('Giá bình quân (đồng)');
    expect(directorCells).toContain('1600000');

    // Thủ kho lập phiếu nhập không có giá; tự ghi giá thì bị từ chối; chưa có giá thì chưa ghi sổ được.
    await post(keeper, `/kho/${siteId}/phieu`, receipt(cement, '10', '1700000'), 403);
    const draft = await post(keeper, `/kho/${siteId}/phieu`, { loai: 'PHIEU_NHAP', ngay: '2026-11-10', dong: [{ vatTuId: cement, soLuong: '10' }] });
    expect((await post(keeper, `/phieu-kho/${draft.id}/ghi-so`, undefined, 409)).chiTiet[0]).toMatch(/chưa có đơn giá/);
    await api(t.app, keeper).put(`/phieu-kho/${draft.id}/gia`, { dong: [{ id: draft.dong[0].id, donGia: '1' }] }).expect(403);
    // Phòng vật tư ghi giá; thủ kho sửa số lượng (gửi kèm id dòng) không làm mất giá; rồi thủ kho ghi sổ.
    await api(t.app, supply).put(`/phieu-kho/${draft.id}/gia`, { dong: [{ id: draft.dong[0].id, donGia: '1700000' }] }).expect(200);
    const edited = await api(t.app, keeper).put(`/phieu-kho/${draft.id}`, { ngay: '2026-11-10', dong: [{ id: draft.dong[0].id, vatTuId: cement, soLuong: '12' }] });
    expect(edited.body.dong[0]).toMatchObject({ soLuong: '12.0000', donGia: null, coDonGia: true });
    await post(keeper, `/phieu-kho/${draft.id}/ghi-so`);
    expect((await get(supply, `/phieu-kho/${draft.id}`)).dong[0]).toMatchObject({ donGia: '1700000', giaTri: '20400000' });
    // Cấp riêng quyền xem giá cho thủ kho ở dự án này thì thấy.
    const granted = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }], [{ projectId, permission: 'KHO_XEM_GIA' }]);
    expect((await get(granted, `/kho/${siteId}/ton`)).daCheGia).toBe(false);
  });

  it('kiểm kê và điều chỉnh: người lập không tự ghi sổ, thủ kho không có quyền duyệt; người khác duyệt thì sổ về đúng số đếm', async () => {
    const before = await stockOf(supply, site2Id, steel);
    expect(before?.soLuong).toBe('250.5000');
    const count = await post(keeper, `/kho/${site2Id}/phieu`, { loai: 'KIEM_KE', ngay: '2026-11-15', ghiChu: 'Kiểm kê giữa tháng (giả lập)', dong: [{ vatTuId: steel, soLuong: '248' }] });
    await post(keeper, `/phieu-kho/${count.id}/ghi-so`, undefined, 403); // thủ kho không có quyền duyệt
    await post(keeper2, `/phieu-kho/${count.id}/ghi-so`, undefined, 403);
    const approved = await post(director, `/phieu-kho/${count.id}/ghi-so`);
    expect(approved.dong[0]).toMatchObject({ soLuong: '248.0000', tonSo: '250.5000', chenhLechKiemKe: '-2.5000', giaTri: '45000' });
    expect(await stockOf(supply, site2Id, steel)).toMatchObject({ soLuong: '248.0000', giaTri: '4464000' });

    // Phiếu điều chỉnh: phải có lý do; người lập có quyền duyệt cũng không tự duyệt (IAM-02).
    await post(supply, `/kho/${site2Id}/phieu`, { loai: 'DIEU_CHINH', ngay: '2026-11-16', dong: [{ vatTuId: steel, soLuong: '2' }] }, 400);
    const adjust = await post(supply, `/kho/${site2Id}/phieu`, { loai: 'DIEU_CHINH', ngay: '2026-11-16', lyDo: 'Tìm thấy hai cây thép để nhầm bãi (giả lập)', phieuGocId: count.id, dong: [{ vatTuId: steel, soLuong: '2' }] });
    await post(supply, `/phieu-kho/${adjust.id}/ghi-so`, undefined, 403);
    await post(director, `/phieu-kho/${adjust.id}/ghi-so`);
    expect(await stockOf(supply, site2Id, steel)).toMatchObject({ soLuong: '250.0000', giaTri: '4500000' });
  });

  it('phạm vi: thủ kho dự án khác không thấy kho, phiếu; kho công ty chỉ người có vai trò toàn công ty dùng; điều chuyển cần quyền ở cả hai kho', async () => {
    await get(otherKeeper, `/kho/${siteId}/ton`, 404);
    await post(otherKeeper, `/kho/${siteId}/phieu`, issue(cement, '1'), 404);
    const anyVoucher = ((await get(keeper, `/kho/${siteId}/phieu`)) as { id: string }[])[0];
    await get(otherKeeper, `/phieu-kho/${anyVoucher.id}`, 404);
    expect(((await get(otherKeeper, '/kho')) as unknown[]).length).toBe(0);
    // Kỹ thuật hiện trường không có quyền xem kho.
    const engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    await get(engineer, `/kho/${siteId}/ton`, 403);

    // Kho công ty: thủ kho dự án không thấy; không điều chuyển về kho công ty được.
    await get(keeper, `/kho/${companyId}/ton`, 404);
    expect(((await get(keeper, '/kho')) as { id: string }[]).map((w) => w.id).sort()).toEqual([siteId, site2Id].sort());
    await post(keeper, `/kho/${siteId}/phieu`, { loai: 'DIEU_CHUYEN', ngay: '2026-11-20', khoNhanId: companyId, dong: [{ vatTuId: cement, soLuong: '1' }] }, 404);
    // Người toàn công ty nhập kho công ty rồi điều chuyển về công trình.
    await posted(supply, companyId, receipt(cement, '20', '1400000'));
    const before = await stockOf(supply, siteId, cement);
    await posted(supply, companyId, { loai: 'DIEU_CHUYEN', ngay: '2026-11-21', khoNhanId: siteId, dong: [{ vatTuId: cement, soLuong: '5' }] });
    expect(await stockOf(supply, companyId, cement)).toMatchObject({ soLuong: '15.0000', giaTri: '21000000' });
    const after = await stockOf(supply, siteId, cement);
    expect(BigInt(after!.giaTri!) - BigInt(before!.giaTri!)).toBe(7_000_000n);
    // Kho công ty không xuất thẳng cho hạng mục công trình.
    await post(supply, `/kho/${companyId}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-11-21', doiTuongXuat: 'THAU_PHU', dong: [{ vatTuId: cement, soLuong: '1' }] }, 400);
  });

  it('phiếu xuất: phải ghi đối tượng nhận; xuất cho hạng mục phải là hạng mục của dự án; vật tư ngừng dùng không lập phiếu mới', async () => {
    await post(keeper, `/kho/${siteId}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-11-22', dong: [{ vatTuId: cement, soLuong: '1' }] }, 400);
    const node = await t.prisma.wbsNode.create({ data: { projectId, code: uniq('HM'), name: 'Mố M1 giả lập', kind: 'HANG_MUC' } });
    const foreign = await t.prisma.wbsNode.create({ data: { projectId: otherProjectId, code: uniq('HM'), name: 'Hạng mục dự án khác giả lập', kind: 'HANG_MUC' } });
    await post(keeper, `/kho/${siteId}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-11-22', doiTuongXuat: 'HANG_MUC', hangMucId: foreign.id, dong: [{ vatTuId: cement, soLuong: '1' }] }, 400);
    const ok = await post(keeper, `/kho/${siteId}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-11-22', doiTuongXuat: 'HANG_MUC', hangMucId: node.id, dong: [{ vatTuId: cement, soLuong: '1' }] });
    expect(ok).toMatchObject({ doiTuongXuat: 'HANG_MUC', hangMucId: node.id, trangThai: 'NHAP' });
    await post(keeper, `/kho/${siteId}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-11-22', doiTuongXuat: 'THAU_PHU', dong: [{ vatTuId: cement, soLuong: '1' }] }, 400);
    await post(keeper, `/kho/${siteId}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-11-22', doiTuongXuat: 'TO_DOI', toDoi: 'Tổ giả lập', dong: [{ vatTuId: cement, soLuong: '1.23456' }] }, 400);

    const retired = (await post(supply, '/vat-tu', { ma: uniq('CU'), ten: 'Vật tư cũ giả lập', donVi: 'cái' })).id as string;
    await api(t.app, supply).patch(`/vat-tu/${retired}`, { dangDung: false }).expect(200);
    await post(supply, `/kho/${siteId}/phieu`, receipt(retired, '1', '1000'), 400);
    // Vật tư đã có trên sổ thì không đổi được đơn vị chính.
    await api(t.app, supply).patch(`/vat-tu/${cement}`, { donVi: 'kg' }).expect(409);
  });
});
