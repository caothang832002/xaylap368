// GY-0041b: cờ đỏ khi đơn mua có dấu hiệu bị chia nhỏ để né hạn mức duyệt — chỉ cảnh báo, không chặn, không đổi bậc duyệt.
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DocValues, TierSpec } from '../../app/server/src/approvals/approval-calc.js';
import { DEFAULT_PURCHASING_CONFIG, purchasingConfigFrom } from '../../app/server/src/purchasing/purchasing-calc.js';
import { splitFindings, tierBoundaries, type SplitOrder } from '../../app/server/src/purchasing/split-orders.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const M = 1_000_000n;
const values: DocValues = { amount: null, contractValue: null, days: null, fundingSource: null, unitId: null };
const cap: TierSpec['cap'] = [{ cap: 1, vaiTro: ['GIAM_DOC_DU_AN'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24 } as TierSpec['cap'][number]];
const LADDER: TierSpec[] = [
  { bac: 1, kieu: 'TU_QUYET', dieuKien: [{ loai: 'SO_TIEN', den: '10000000' }], cap: [] },
  { bac: 2, dieuKien: [{ loai: 'SO_TIEN', den: '20000000' }], cap },
  { bac: 3, dieuKien: [], cap },
];

describe('GY-0041b: các mức làm đơn đổi bậc duyệt', () => {
  it('đọc từ bảng hạn mức; bậc đội tự quyết chỉ là một mức khi người lập được tự quyết', () => {
    expect(tierBoundaries(LADDER, { ...values, tuQuyet: true })).toEqual([10n * M, 20n * M]);
    expect(tierBoundaries(LADDER, { ...values, tuQuyet: false })).toEqual([20n * M]);
  });

  it('điều kiện "từ" cũng là một mức; bảng một bậc không có mức nào', () => {
    expect(tierBoundaries([{ bac: 1, dieuKien: [{ loai: 'SO_TIEN', tu: '2000000001' }], cap }, { bac: 2, dieuKien: [], cap }], values)).toEqual([2_000_000_000n]);
    expect(tierBoundaries([{ bac: 1, dieuKien: [], cap }], values)).toEqual([]);
  });
});

describe('GY-0041b: dấu hiệu chia nhỏ', () => {
  const o = (id: string, value: bigint, over: Partial<SplitOrder> = {}): SplitOrder => ({ id, number: id, date: new Date('2026-12-20T00:00:00Z'), supplierId: 'n1', status: 'DA_DUYET', value, requisitionIds: ['dx1'], ...over });
  const limits = [10n * M, 20n * M];
  const kinds = (order: SplitOrder, all: SplitOrder[], days = 30) => splitFindings(order, all, limits, days).map((f) => f.lyDo);

  it('hai đơn 15 triệu cùng đề xuất, khác nhà cung cấp: cộng lại vượt mức 20 triệu', () => {
    const a = o('a', 15n * M);
    expect(splitFindings(a, [a, o('b', 15n * M, { supplierId: 'n2' })], limits, 30)).toMatchObject([{ lyDo: 'CUNG_DE_XUAT', tong: 30n * M, vuotMuc: 20n * M, donKhac: [{ id: 'b' }] }]);
  });

  it('khác đề xuất, cùng nhà cung cấp: tính cả ngày thứ 30, quá 30 ngày thì thôi', () => {
    const a = o('a', 15n * M);
    const b = (ngay: string) => o('b', 15n * M, { requisitionIds: ['dx2'], date: new Date(`${ngay}T00:00:00Z`) });
    expect(kinds(a, [a, b('2026-11-20')])).toEqual(['CUNG_NHA_CUNG_CAP']);
    expect(kinds(a, [a, b('2026-11-19')])).toEqual([]);
  });

  it('cộng lại đúng bằng mức thì chưa vượt; thêm 1 đồng thì có cờ', () => {
    const a = o('a', 11n * M);
    expect(kinds(a, [a, o('b', 9n * M)])).toEqual([]);
    expect(kinds(a, [a, o('b', 9n * M + 1n)])).toEqual(['CUNG_DE_XUAT', 'CUNG_NHA_CUNG_CAP']);
  });

  it('không cộng đơn nháp, đơn hủy; đơn đang xem đã hủy thì không xét; đơn đang xem còn nháp vẫn xét', () => {
    const a = o('a', 15n * M);
    expect(kinds(a, [a, o('b', 15n * M, { status: 'NHAP' }), o('c', 15n * M, { status: 'HUY' })])).toEqual([]);
    expect(kinds({ ...a, status: 'HUY' }, [a, o('b', 15n * M)])).toEqual([]);
    expect(kinds({ ...a, status: 'NHAP' }, [a, o('b', 15n * M)])).toHaveLength(2);
  });

  it('một đơn lớn đã duyệt đúng cấp cao không làm đơn nhỏ sau nó bị nghi; đơn tự nó đã ở bậc cao nhất cũng không', () => {
    const small = o('a', 5n * M);
    const big = o('b', 100n * M);
    expect(kinds(small, [small, big])).toEqual([]);
    expect(kinds(big, [small, big, o('c', 15n * M)])).toEqual([]);
    // Bỏ đơn lớn ra, các đơn nhỏ còn lại cộng vẫn vượt mức thấp hơn.
    expect(splitFindings(small, [small, big, o('c', 7n * M)], limits, 30)[0]).toMatchObject({ tong: 12n * M, vuotMuc: 10n * M, donKhac: [{ id: 'c' }] });
  });
});

describe('GY-0041b: cấu hình', () => {
  it('mặc định bật, 30 ngày, theo bảng hạn mức; giá trị hỏng về mặc định', () => {
    expect(DEFAULT_PURCHASING_CONFIG).toMatchObject({ canhBaoChiaNho: true, chiaNhoSoNgay: 30, chiaNhoMucTien: null });
    expect(purchasingConfigFrom({ canhBaoChiaNho: 'x', chiaNhoSoNgay: 0, chiaNhoMucTien: '-5' })).toMatchObject({ canhBaoChiaNho: true, chiaNhoSoNgay: 30, chiaNhoMucTien: null });
    expect(purchasingConfigFrom({ canhBaoChiaNho: false, chiaNhoSoNgay: 7, chiaNhoMucTien: '20000000' })).toMatchObject({ canhBaoChiaNho: false, chiaNhoSoNgay: 7, chiaNhoMucTien: '20000000' });
  });
});

describe.skipIf(!hasDatabase)('GY-0041b: cờ trên đơn mua (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let chief: TestUser;
  let director: TestUser;
  let supply: TestUser;
  let keeper: TestUser;
  let supplierId: string;
  let line: string;

  const send = async (user: TestUser, url: string, body: object = {}, status = 201) => {
    const res = await api(t.app, user).post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const get = async (user: TestUser, url: string, status = 200) => {
    const res = await api(t.app, user).get(url);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  // Hạn mức mặc định: đến 500 triệu giám đốc dự án duyệt, trên mức đó ban giám đốc.
  const draft = (soLuong: string) => send(supply, `/du-an/${projectId}/don-mua`, { ngay: '2026-12-20', nhaCungCapId: supplierId, dong: [{ dongDeXuatId: line, soLuong, donGia: '10000000' }] });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án chia nhỏ đơn mua giả lập');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    supplierId = (await createPartner(t.prisma, 'Nhà cung cấp chia nhỏ đơn giả lập', ['NHA_CUNG_CAP'])).id;
    const material = await t.prisma.material.create({ data: { code: uniq('CN'), name: 'Thép giả lập', unit: 'tấn' } });
    const r = await send(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-12-01', dong: [{ vatTuId: material.id, soLuong: '1000' }] });
    await send(chief, `/de-xuat-vat-tu/${r.id}/gui`);
    await send(director, `/de-xuat-vat-tu/${r.id}/duyet`);
    line = r.dong[0].id;
  });
  afterAll(async () => {
    await t?.close();
  });

  it('đơn thứ hai cộng với đơn đang chờ duyệt vượt mức: có cờ ở đơn và ở danh sách; vẫn trình, duyệt được và không đổi bậc duyệt', async () => {
    const a = await draft('30');
    expect(a.canhBaoChiaNho).toBeNull();
    await send(supply, `/don-mua/${a.id}/trinh`);
    const b = await draft('30');
    expect(b.canhBaoChiaNho.noiDung).toContain('không chặn');
    expect(b.canhBaoChiaNho.dauHieu).toMatchObject([
      { lyDo: 'CUNG_DE_XUAT', tong: '600000000', vuotMuc: '500000000', donMua: [{ id: a.id, so: a.so, trangThai: 'CHO_DUYET', giaTri: '300000000' }] },
      { lyDo: 'CUNG_NHA_CUNG_CAP', noiDung: 'Cộng với 1 đơn khác của cùng nhà cung cấp, cách nhau không quá 30 ngày là 600.000.000 đồng, vượt mức duyệt 500.000.000 đồng; riêng đơn này chưa vượt.' },
    ]);
    // Đơn đầu chưa bị cộng với đơn nháp; trình đơn thứ hai xong thì cả hai có cờ.
    expect((await get(director, `/don-mua/${a.id}`)).canhBaoChiaNho).toBeNull();
    await send(supply, `/don-mua/${b.id}/trinh`);
    const flags = async () => Object.fromEntries((await get(director, `/du-an/${projectId}/don-mua`)).map((o: { id: string; coChiaNho: boolean }) => [o.id, o.coChiaNho]));
    expect(await flags()).toEqual({ [a.id]: true, [b.id]: true });
    expect(await send(director, `/don-mua/${b.id}/duyet`)).toMatchObject({ trangThai: 'DA_DUYET', bacDuyet: { vaiTro: ['GIAM_DOC_DU_AN'] } });
    // Đóng đơn khi chưa nhận hàng: đơn đó không còn giá trị nên hết cờ.
    await send(supply, `/don-mua/${b.id}/dong`, { lyDo: 'Nhà cung cấp không giao (giả lập)' });
    expect((await flags())[a.id]).toBe(false);
    await get(keeper, `/don-mua/${a.id}`, 403);
    await send(supply, `/don-mua/${a.id}/huy`, { lyDo: 'Đơn thử (giả lập)' });
  });
});
