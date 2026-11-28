// M9-4 (docs/45): hóa đơn nhà cung cấp, đối chiếu ba chiều, chi tiền và công nợ nhà cung cấp, vật tư cấp hộ thầu phụ.
// Mục 6: bài 3 (hóa đơn lệch số lượng quá dung sai bị giữ), bài 6 (cấp hộ thầu phụ sinh khoản khấu trừ cho kỳ thanh toán thầu phụ).
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_PURCHASING_CONFIG, purchasingConfigFrom } from '../../app/server/src/purchasing/purchasing-calc.js';
import { suppliedDeductionAmount, supplierAllocationProblems, supplierDebt, threeWayMatch, withTolerance, type MatchLineInput, type PayableInvoice } from '../../app/server/src/purchasing/supplier-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const Q = 10_000n;
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('M9-4: hàm thuần đối chiếu ba chiều, phân bổ, công nợ nhà cung cấp', () => {
  const line = (over: Partial<MatchLineInput> = {}): MatchLineInput => ({ lineId: 'd1', orderLineId: 'dm1', materialName: 'Xi măng giả lập', quantity: 30n * Q, unitPrice: 1_500_000n, ordered: 60n * Q, orderUnitCost: 1_500_000n, received: 30n * Q, invoicedOther: 0n, ...over });
  const strict = { quantityBp: 0, priceBp: 0 };

  it('M9 bài 3 (hàm thuần): hóa đơn không vượt số đã nhập và đúng giá thì khớp; vượt số đã nhập quá dung sai thì lệch', () => {
    expect(threeWayMatch([line()], strict)).toMatchObject({ khop: true, dong: [{ khop: true, lech: [], luyKeHoaDon: '30.0000', soLuongDaNhap: '30.0000', soLuongDat: '60.0000' }] });
    // Hóa đơn ít hơn hàng đã nhập (xuất hóa đơn từng phần) không phải là lệch.
    expect(threeWayMatch([line({ quantity: 10n * Q })], strict).khop).toBe(true);
    const over = threeWayMatch([line({ quantity: 40n * Q })], strict);
    expect(over.khop).toBe(false);
    expect(over.dong[0].lech).toEqual([{ ma: 'VUOT_SO_LUONG_NHAP', noiDung: 'Xi măng giả lập: lũy kế hóa đơn 40.0000 vượt số đã nhập kho 30.0000.' }]);
    // Chỉ lệch 0,0001 cũng bị giữ khi dung sai bằng 0.
    expect(threeWayMatch([line({ quantity: 30n * Q + 1n })], strict).khop).toBe(false);
    // Dung sai số lượng 2%: nhập 30 thì hóa đơn đến 30,6 vẫn khớp, 30,6001 thì lệch.
    expect(withTolerance(30n * Q, 200)).toBe(306_000n);
    expect(threeWayMatch([line({ quantity: 306_000n })], { quantityBp: 200, priceBp: 0 }).khop).toBe(true);
    expect(threeWayMatch([line({ quantity: 306_001n })], { quantityBp: 200, priceBp: 0 }).dong[0].lech[0].noiDung).toMatch(/vượt số đã nhập kho 30\.0000 \(cho phép đến 30\.6000\)/);
  });

  it('đối chiếu tính lũy kế: cộng hóa đơn khác đã khớp và các dòng trước của chính hóa đơn; vượt số đặt mua báo riêng', () => {
    // Hóa đơn khác đã lên 20, hóa đơn này 15, đã nhập 30 → lũy kế 35 vượt.
    expect(threeWayMatch([line({ quantity: 15n * Q, invoicedOther: 20n * Q })], strict).dong[0]).toMatchObject({ khop: false, luyKeHoaDon: '35.0000' });
    // Hai dòng của cùng một dòng đơn mua trong một hóa đơn: dòng sau cộng dòng trước.
    const twice = threeWayMatch([line({ lineId: 'a', quantity: 20n * Q }), line({ lineId: 'b', quantity: 20n * Q })], strict);
    expect(twice.dong.map((d) => [d.dongId, d.khop, d.luyKeHoaDon])).toEqual([['a', true, '20.0000'], ['b', false, '40.0000']]);
    // Đã nhập 63 (được nhận vượt), đặt 60: hóa đơn 61 không vượt số nhập nhưng vượt số đặt.
    expect(threeWayMatch([line({ quantity: 61n * Q, received: 63n * Q })], strict).dong[0].lech.map((x) => x.ma)).toEqual(['VUOT_SO_LUONG_DAT']);
    expect(threeWayMatch([line({ quantity: 70n * Q, received: 63n * Q })], strict).dong[0].lech.map((x) => x.ma)).toEqual(['VUOT_SO_LUONG_NHAP', 'VUOT_SO_LUONG_DAT']);
  });

  it('đối chiếu giá: lệch đơn giá đơn mua quá dung sai (cao hơn hay thấp hơn) đều bị giữ; dung sai là cấu hình, mặc định 0', () => {
    expect(threeWayMatch([line({ unitPrice: 1_500_001n })], strict).dong[0].lech).toEqual([{ ma: 'LECH_GIA', noiDung: 'Xi măng giả lập: đơn giá hóa đơn 1.500.001 đồng cao hơn đơn giá đơn mua 1.500.000 đồng.' }]);
    expect(threeWayMatch([line({ unitPrice: 1_400_000n })], strict).dong[0].lech[0].noiDung).toMatch(/thấp hơn đơn giá đơn mua/);
    // Dung sai giá 1%: 1.515.000 vừa đúng 1% thì khớp, 1.515.001 thì lệch.
    expect(threeWayMatch([line({ unitPrice: 1_515_000n })], { quantityBp: 0, priceBp: 100 }).khop).toBe(true);
    expect(threeWayMatch([line({ unitPrice: 1_515_001n })], { quantityBp: 0, priceBp: 100 }).khop).toBe(false);
    expect(threeWayMatch([line({ unitPrice: 1_485_000n })], { quantityBp: 0, priceBp: 100 }).khop).toBe(true);
    expect(DEFAULT_PURCHASING_CONFIG).toMatchObject({ dungSaiHoaDonSoLuongPhanVan: 0, dungSaiHoaDonGiaPhanVan: 0 });
    expect(purchasingConfigFrom({ dungSaiHoaDonSoLuongPhanVan: 150, dungSaiHoaDonGiaPhanVan: -1 })).toMatchObject({ dungSaiHoaDonSoLuongPhanVan: 150, dungSaiHoaDonGiaPhanVan: 0 });
  });

  it('phân bổ tiền chi: chỉ vào hóa đơn đã được duyệt trả của đúng nhà cung cấp, không vượt số tiền chi và giá trị hóa đơn', () => {
    const invoices = new Map<string, PayableInvoice>([
      ['ok', { id: 'ok', number: '0001', status: 'DA_DUYET', supplierId: 'ncc', totalAmount: 66_000_000n }],
      ['held', { id: 'held', number: '0002', status: 'GIU_LAI', supplierId: 'ncc', totalAmount: 10_000_000n }],
      ['wait', { id: 'wait', number: '0003', status: 'CHO_DUYET', supplierId: 'ncc', totalAmount: 10_000_000n }],
      ['other', { id: 'other', number: '0009', status: 'DA_DUYET', supplierId: 'ncc-khac', totalAmount: 10_000_000n }],
    ]);
    const check = (paymentAmount: bigint, proposed: { invoiceId: string; amount: bigint }[], allocatedOther = new Map<string, bigint>()) => supplierAllocationProblems({ paymentAmount, supplierId: 'ncc', proposed, invoices, allocatedOther });
    expect(check(50_000_000n, [{ invoiceId: 'ok', amount: 50_000_000n }])).toEqual([]);
    expect(check(50_000_000n, [])).toEqual([]); // chưa phân bổ: trả trước
    expect(check(50_000_000n, [{ invoiceId: 'held', amount: 1n }])[0]).toMatch(/hóa đơn số 0002 đang bị giữ lại vì lệch đối chiếu ba chiều nên chưa trả tiền được/);
    expect(check(50_000_000n, [{ invoiceId: 'wait', amount: 1n }])[0]).toMatch(/chưa được duyệt trả/);
    expect(check(50_000_000n, [{ invoiceId: 'other', amount: 1n }])[0]).toMatch(/không tìm thấy hóa đơn của nhà cung cấp này/);
    expect(check(50_000_000n, [{ invoiceId: 'ok', amount: 50_000_001n }])).toEqual(['Tổng phân bổ 50.000.001 đồng vượt số tiền chi 50.000.000 đồng.']);
    expect(check(50_000_000n, [{ invoiceId: 'ok', amount: 20_000_000n }], new Map([['ok', 46_000_001n]]))).toEqual(['Tổng đã trả cho hóa đơn số 0001 là 66.000.001 đồng, vượt giá trị hóa đơn 66.000.000 đồng.']);
  });

  it('công nợ nhà cung cấp: chỉ hóa đơn được duyệt trả tính là nợ phải trả; tuổi nợ theo hạn thanh toán; khấu trừ cấp hộ không âm', () => {
    const debt = supplierDebt({
      receivedValue: 100_000_000n,
      invoices: [
        { status: 'DA_DUYET', amountBeforeTax: 60_000_000n, totalAmount: 66_000_000n, dueDate: day('2026-10-01'), paid: 16_000_000n }, // quá hạn 40 ngày
        { status: 'DA_DUYET', amountBeforeTax: 10_000_000n, totalAmount: 11_000_000n, dueDate: null, paid: 0n },
        { status: 'DA_DUYET', amountBeforeTax: 5_000_000n, totalAmount: 5_500_000n, dueDate: day('2026-12-01'), paid: 5_500_000n }, // đã trả hết
        { status: 'CHO_DUYET', amountBeforeTax: 7_500_000n, totalAmount: 8_250_000n, dueDate: null, paid: 0n },
        { status: 'GIU_LAI', amountBeforeTax: 2_000_000n, totalAmount: 2_200_000n, dueDate: null, paid: 0n },
        { status: 'HUY', amountBeforeTax: 9_000_000n, totalAmount: 9_900_000n, dueDate: null, paid: 0n },
      ],
      paid: 30_000_000n, allocated: 21_500_000n, today: day('2026-11-10'), agingEdges: [30, 60, 90],
    });
    expect(debt).toEqual({
      hangDaNhap: 100_000_000n, hoaDonTruocThue: 84_500_000n, hoaDonTong: 92_950_000n, hoaDonGiuLai: 2_200_000n, hoaDonChoDuyet: 8_250_000n, hoaDonDuocDuyetTra: 82_500_000n,
      hangVeChuaHoaDon: 15_500_000n, daChi: 30_000_000n, daPhanBo: 21_500_000n, traTruoc: 8_500_000n, conPhaiTra: 61_000_000n, conPhaiTraSauTraTruoc: 52_500_000n,
      tuoiNo: { CHUA_CO_HAN: 11_000_000n, CHUA_DEN_HAN: 0n, '0-30': 0n, '31-60': 50_000_000n, '61-90': 0n, TREN_90: 0n },
    });
    expect(supplierDebt({ receivedValue: 1n, invoices: [{ status: 'DA_DUYET', amountBeforeTax: 5n, totalAmount: 5n, dueDate: null, paid: 0n }], paid: 0n, allocated: 0n, today: day('2026-11-10'), agingEdges: [30] }).hangVeChuaHoaDon).toBe(0n);
    expect(suppliedDeductionAmount(3_000_000n, 750_000n)).toBe(2_250_000n);
    expect(suppliedDeductionAmount(3_000_000n, 3_000_001n)).toBe(0n);
  });
});

describe.skipIf(!hasDatabase)('M9-4: hóa đơn nhà cung cấp, đối chiếu ba chiều, công nợ, cấp hộ (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let accountant: TestUser;
  let chiefAccountant: TestUser;
  let supply: TestUser;
  let keeper: TestUser;
  let director: TestUser;
  let chief: TestUser;
  let editor: TestUser;
  let engineer: TestUser;
  let outsider: TestUser;
  let supplierId: string;
  let cement: string;
  let steel: string;
  let warehouseId: string;
  let po: { id: string; so: string; dong: { id: string }[] };
  let poCement: string;
  let poSteel: string;
  let invoice1: string;
  let steelInvoice: string;

  const call = async (method: 'post' | 'put' | 'delete', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = await api(t.app, user)[method](url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  const get = async (user: TestUser, url: string, status = 200) => {
    const res = await api(t.app, user).get(url);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  /** Thủ kho nhập theo đơn mua và ghi sổ. */
  const receive = async (dongDonMuaId: string, soLuong: string) => {
    const voucher = await post(keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_NHAP', ngay: '2026-10-05', donMuaId: po.id, soChungTu: 'BBGN giả lập', dong: [{ dongDonMuaId, soLuong }] });
    await post(keeper, `/phieu-kho/${voucher.id}/ghi-so`);
  };
  const invoiceBody = (so: string, dong: object[], extra: object = {}) => ({ donMuaId: po.id, so, kyHieu: 'GL/26E', ngay: '2026-10-10', thueSuatPhanVan: 1000, dong, ...extra });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (hóa đơn nhà cung cấp)');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (hóa đơn nhà cung cấp)');
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: otherProjectId }]);
    supplierId = (await createPartner(t.prisma, 'Nhà cung cấp vật liệu giả lập (M9-4)', ['NHA_CUNG_CAP'])).id;
    cement = (await post(supply, '/vat-tu', { ma: uniq('XM'), ten: 'Xi măng PCB40 giả lập', donVi: 'tấn' })).id;
    steel = (await post(supply, '/vat-tu', { ma: uniq('THEP'), ten: 'Thép D16 giả lập', donVi: 'kg' })).id;
    warehouseId = (await post(supply, '/kho', { ma: uniq('KCT'), ten: 'Kho công trình giả lập (M9-4)', loai: 'CONG_TRINH', projectId })).id;
    // Đề xuất → duyệt → đơn mua (xi măng 60 tấn × 1.500.000; thép 1000 kg × 15.000; thuế 10%) → duyệt → nhập 30 tấn xi măng.
    const requisition = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-10-01', dong: [{ vatTuId: cement, soLuong: '100' }, { vatTuId: steel, soLuong: '5000' }] });
    await post(chief, `/de-xuat-vat-tu/${requisition.id}/gui`);
    await post(director, `/de-xuat-vat-tu/${requisition.id}/duyet`, {});
    const [reqCement, reqSteel] = requisition.dong.map((d: { id: string }) => d.id);
    const order = await post(supply, `/du-an/${projectId}/don-mua`, { ngay: '2026-10-02', nhaCungCapId: supplierId, thueSuatPhanVan: 1000, dong: [{ dongDeXuatId: reqCement, soLuong: '60', donGia: '1500000' }, { dongDeXuatId: reqSteel, soLuong: '1000', donGia: '15000' }] });
    await post(supply, `/don-mua/${order.id}/trinh`);
    po = await post(director, `/don-mua/${order.id}/duyet`, {});
    expect(po).toMatchObject({ trangThai: 'DA_DUYET', tong: '115500000' });
    [poCement, poSteel] = po.dong.map((d) => d.id);
    await receive(poCement, '30');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M9 bài 3: hóa đơn nhiều hơn số đã nhập kho bị giữ lại, không duyệt trả và không trả tiền được; hàng về đủ thì đối chiếu lại rồi mới duyệt', async () => {
    const body = invoiceBody('0001', [{ dongDonMuaId: poCement, soLuong: '40', donGia: '1500000' }], { hanThanhToan: '2099-12-31' });
    // Quyền: phòng vật tư chỉ xem; thủ kho, chỉ huy trưởng không xem được (có giá mua); người dự án khác không thấy.
    await post(supply, `/du-an/${projectId}/hoa-don-nha-cung-cap`, body, 403);
    await post(keeper, `/du-an/${projectId}/hoa-don-nha-cung-cap`, body, 403);
    await post(outsider, `/du-an/${projectId}/hoa-don-nha-cung-cap`, body, 404);
    await post(accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, { ...body, dong: [{ dongDonMuaId: poCement, soLuong: '0', donGia: '1500000' }] }, 400);
    await post(accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, { ...body, hanThanhToan: '2026-10-09' }, 400);
    await post(accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, { ...body, dong: [{ dongDonMuaId: projectId, soLuong: '1', donGia: '1' }] }, 400);

    // Đã nhập 30 tấn, hóa đơn ghi 40 tấn: lệch số lượng → GIỮ LẠI.
    const held = await post(accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, body);
    invoice1 = held.id;
    expect(held).toMatchObject({ trangThai: 'GIU_LAI', soDonMua: po.so, truocThue: '60000000', tienThue: '6000000', tong: '66000000', daTra: '0', nguoiLapId: accountant.id, canhBao: [] });
    expect(held.doiChieu).toMatchObject({ khop: false, dungSai: { soLuongPhanVan: 0, giaPhanVan: 0 } });
    expect(held.doiChieu.dong[0]).toMatchObject({ khop: false, soLuongHoaDon: '40.0000', soLuongDaNhap: '30.0000', soLuongDat: '60.0000', donGiaDonMua: '1500000' });
    expect(held.doiChieu.dong[0].lech).toEqual([{ ma: 'VUOT_SO_LUONG_NHAP', noiDung: 'Xi măng PCB40 giả lập: lũy kế hóa đơn 40.0000 vượt số đã nhập kho 30.0000.' }]);
    expect(held.dong[0]).toMatchObject({ vatTuId: cement, soLuong: '40.0000', donGia: '1500000', thanhTien: '60000000' });
    await get(keeper, `/hoa-don-nha-cung-cap/${invoice1}`, 403);
    await get(chief, `/du-an/${projectId}/hoa-don-nha-cung-cap`, 403);
    await get(outsider, `/hoa-don-nha-cung-cap/${invoice1}`, 404);
    expect((await get(supply, `/du-an/${projectId}/hoa-don-nha-cung-cap?trangThai=GIU_LAI`)).map((i: { id: string }) => i.id)).toEqual([invoice1]);

    // Bị giữ thì kế toán trưởng cũng không duyệt trả được, và không phân bổ tiền chi vào được.
    const refused = await post(chiefAccountant, `/hoa-don-nha-cung-cap/${invoice1}/duyet-tra`, undefined, 409);
    expect(refused.message).toMatch(/bị giữ lại, chưa duyệt trả được/);
    expect(refused.chiTiet).toEqual(['Xi măng PCB40 giả lập: lũy kế hóa đơn 40.0000 vượt số đã nhập kho 30.0000.']);
    expect((await get(accountant, `/hoa-don-nha-cung-cap/${invoice1}`)).trangThai).toBe('GIU_LAI');
    const pay = { nhaCungCapId: supplierId, ngay: '2026-10-12', soTien: '10000000', chungTu: 'UNC giả lập 01', phanBo: [{ hoaDonId: invoice1, soTien: '10000000' }] };
    expect((await post(accountant, `/du-an/${projectId}/chi-nha-cung-cap`, pay, 400)).chiTiet[0]).toMatch(/đang bị giữ lại vì lệch đối chiếu ba chiều nên chưa trả tiền được/);
    // Đối chiếu lại khi hàng chưa về thêm: vẫn giữ.
    expect(await post(accountant, `/hoa-don-nha-cung-cap/${invoice1}/doi-chieu-lai`)).toMatchObject({ trangThai: 'GIU_LAI' });

    // Hàng về thêm 10 tấn (đã nhập 40): đối chiếu lại thì khớp, chờ duyệt trả.
    await receive(poCement, '10');
    await post(supply, `/hoa-don-nha-cung-cap/${invoice1}/doi-chieu-lai`, undefined, 403);
    expect(await post(accountant, `/hoa-don-nha-cung-cap/${invoice1}/doi-chieu-lai`)).toMatchObject({ trangThai: 'CHO_DUYET', doiChieu: { khop: true } });
    // Chờ duyệt cũng chưa trả tiền được; kế toán (người nhập) không có quyền duyệt trả.
    expect((await post(accountant, `/du-an/${projectId}/chi-nha-cung-cap`, pay, 400)).chiTiet[0]).toMatch(/chưa được duyệt trả/);
    await post(accountant, `/hoa-don-nha-cung-cap/${invoice1}/duyet-tra`, undefined, 403);
    const approved = await post(chiefAccountant, `/hoa-don-nha-cung-cap/${invoice1}/duyet-tra`);
    expect(approved).toMatchObject({ trangThai: 'DA_DUYET', nguoiDuyetId: chiefAccountant.id, conPhaiTra: '66000000', doiChieu: { khop: true } });
    await post(chiefAccountant, `/hoa-don-nha-cung-cap/${invoice1}/duyet-tra`, undefined, 409); // không duyệt hai lần
    // M14-2b: duyệt trả đi qua bộ luồng duyệt chung — người nhập hóa đơn là người trình, bảng mặc định một cấp (quyền duyệt trả hiện có).
    const trail = (await api(t.app, chiefAccountant).get(`/luong-duyet?loai=HOA_DON_NCC_TRA&chungTuId=${invoice1}`).expect(200)).body.lanTrinh;
    expect(trail).toHaveLength(1);
    expect(trail[0]).toMatchObject({ trangThai: 'DA_DUYET', bangHanMuc: { macDinh: true }, nguoiTrinh: { id: accountant.id }, cap: [{ buoc: [{ quyetDinh: 'DUYET', nguoi: { id: chiefAccountant.id } }] }] });
    await post(accountant, `/hoa-don-nha-cung-cap/${invoice1}/doi-chieu-lai`, undefined, 409);

    // Trùng số hóa đơn của cùng nhà cung cấp: không nhận (tránh trả hai lần).
    expect((await post(accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, invoiceBody('0001', [{ dongDonMuaId: poCement, soLuong: '1', donGia: '1500000' }]), 409)).message).toMatch(/đã được nhập/);
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'SupplierInvoice', entityId: invoice1 }, orderBy: { at: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['NHAP', 'DOI_CHIEU', 'DOI_CHIEU', 'DOI_CHIEU', 'DUYET_TRA']);
  });

  it('đối chiếu giá và lũy kế: lệch đơn giá so với đơn mua bị giữ; hóa đơn sau cộng dồn hóa đơn trước; hủy phải có lý do; người nhập không tự duyệt', async () => {
    // Thép chưa nhập kho mà đã có hóa đơn: giữ.
    const early = await post(accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, invoiceBody('0002', [{ dongDonMuaId: poSteel, soLuong: '500', donGia: '15000' }]));
    expect(early).toMatchObject({ trangThai: 'GIU_LAI' });
    await receive(poSteel, '1000');
    // Hóa đơn ghi giá 15.500 trong khi đơn mua 15.000: lệch giá → giữ, dù số lượng đã đủ.
    const pricey = await post(accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, invoiceBody('0003', [{ dongDonMuaId: poSteel, soLuong: '500', donGia: '15500' }]));
    expect(pricey).toMatchObject({ trangThai: 'GIU_LAI', truocThue: '7750000', tienThue: '775000' });
    expect(pricey.doiChieu.dong[0].lech.map((x: { ma: string }) => x.ma)).toEqual(['LECH_GIA']);
    await post(chiefAccountant, `/hoa-don-nha-cung-cap/${pricey.id}/duyet-tra`, undefined, 409);
    // Hủy phải ghi lý do; hủy xong thì nhập lại được đúng số hóa đơn đó.
    await post(accountant, `/hoa-don-nha-cung-cap/${pricey.id}/huy`, {}, 400);
    expect(await post(accountant, `/hoa-don-nha-cung-cap/${pricey.id}/huy`, { lyDo: 'Nhà cung cấp xuất lại hóa đơn đúng giá (giả lập)' })).toMatchObject({ trangThai: 'HUY', conPhaiTra: '0' });
    await post(accountant, `/hoa-don-nha-cung-cap/${pricey.id}/huy`, { lyDo: 'Hủy lần hai' }, 409);
    await post(accountant, `/hoa-don-nha-cung-cap/${pricey.id}/doi-chieu-lai`, undefined, 409);
    const fixed = await post(accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, invoiceBody('0003', [{ dongDonMuaId: poSteel, soLuong: '500', donGia: '15000' }]));
    expect(fixed).toMatchObject({ trangThai: 'CHO_DUYET', tong: '8250000', hanThanhToan: null });
    steelInvoice = fixed.id;
    // Hóa đơn 0002 (500 kg, đang giữ) đối chiếu lại: 0003 đã chiếm 500, cộng 500 = 1000 không vượt số nhập 1000 → khớp.
    expect(await post(accountant, `/hoa-don-nha-cung-cap/${early.id}/doi-chieu-lai`)).toMatchObject({ trangThai: 'CHO_DUYET' });
    // Hóa đơn thứ ba thêm 1 kg nữa: lũy kế 1001 vượt số nhập và số đặt → giữ.
    const extra = await post(accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, invoiceBody('0004', [{ dongDonMuaId: poSteel, soLuong: '1', donGia: '15000' }]));
    expect(extra.doiChieu.dong[0]).toMatchObject({ luyKeHoaDon: '1001.0000' });
    expect(extra.doiChieu.dong[0].lech.map((x: { ma: string }) => x.ma)).toEqual(['VUOT_SO_LUONG_NHAP', 'VUOT_SO_LUONG_DAT']);
    await post(accountant, `/hoa-don-nha-cung-cap/${extra.id}/huy`, { lyDo: 'Nhập thừa (giả lập)' });
    await post(accountant, `/hoa-don-nha-cung-cap/${early.id}/huy`, { lyDo: 'Gộp vào hóa đơn 0003 (giả lập)' });

    // Tiền thuế ghi trên hóa đơn khác số tính theo thuế suất, thuế suất khác đơn mua: giữ số trên hóa đơn và cảnh báo.
    const odd = await post(accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, invoiceBody('0005', [{ dongDonMuaId: poCement, soLuong: '1', donGia: '1500000' }], { thueSuatPhanVan: 800, tienThue: '120001' }));
    expect(odd).toMatchObject({ trangThai: 'GIU_LAI', tienThue: '120001', tong: '1620001' }); // xi măng: 40 đã lên hóa đơn 0001, đã nhập 40
    expect(odd.canhBao).toHaveLength(2);
    await post(accountant, `/hoa-don-nha-cung-cap/${odd.id}/huy`, { lyDo: 'Hóa đơn thử (giả lập)' });

    // Người vừa nhập hóa đơn vừa có quyền duyệt trả cũng không tự duyệt (IAM-02).
    const both = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId }]);
    const own = await post(both, `/du-an/${projectId}/hoa-don-nha-cung-cap`, invoiceBody('0006', [{ dongDonMuaId: poSteel, soLuong: '100', donGia: '15000' }]));
    expect(own.trangThai).toBe('CHO_DUYET');
    await post(both, `/hoa-don-nha-cung-cap/${own.id}/duyet-tra`, undefined, 403);
    await post(both, `/hoa-don-nha-cung-cap/${own.id}/huy`, { lyDo: 'Hóa đơn thử (giả lập)' });
  });

  it('chi tiền và công nợ nhà cung cấp: trả trước phải theo đơn mua đã duyệt; phân bổ không vượt hóa đơn; công nợ chỉ tính hóa đơn được duyệt trả', async () => {
    const base = { nhaCungCapId: supplierId, ngay: '2026-10-15', chungTu: 'UNC giả lập 02' };
    // Trả trước (chưa có hóa đơn để phân bổ) mà không ghi đơn mua: không cho.
    expect((await post(accountant, `/du-an/${projectId}/chi-nha-cung-cap`, { ...base, soTien: '20000000' }, 400)).chiTiet[0]).toMatch(/tiền trả trước cho nhà cung cấp: phải ghi theo một đơn mua đã duyệt/);
    await post(supply, `/du-an/${projectId}/chi-nha-cung-cap`, { ...base, soTien: '20000000', donMuaId: po.id }, 403);
    await post(accountant, `/du-an/${projectId}/chi-nha-cung-cap`, { ...base, soTien: '0', donMuaId: po.id }, 400);
    const other = await createPartner(t.prisma, 'Nhà cung cấp khác giả lập (M9-4)', ['NHA_CUNG_CAP']);
    await post(accountant, `/du-an/${projectId}/chi-nha-cung-cap`, { ...base, nhaCungCapId: other.id, soTien: '1', donMuaId: po.id }, 400); // đơn mua của nhà cung cấp khác
    const advance = await post(accountant, `/du-an/${projectId}/chi-nha-cung-cap`, { ...base, soTien: '20000000', donMuaId: po.id, ghiChu: 'Tạm ứng theo đơn mua (giả lập)' });
    expect(advance).toMatchObject({ trangThai: 'HIEU_LUC', soTien: '20000000', daPhanBo: '0', traTruoc: '20000000', donMuaId: po.id, phanBo: [] });

    // Đưa tiền trả trước vào hóa đơn 0001 đã được duyệt trả.
    const allocated = await put(accountant, `/chi-nha-cung-cap/${advance.id}/phan-bo`, { phanBo: [{ hoaDonId: invoice1, soTien: '20000000' }] });
    expect(allocated).toMatchObject({ daPhanBo: '20000000', traTruoc: '0', phanBo: [{ hoaDonId: invoice1, soHoaDon: '0001', soTien: '20000000' }] });
    expect(await get(accountant, `/hoa-don-nha-cung-cap/${invoice1}`)).toMatchObject({ daTra: '20000000', conPhaiTra: '46000000' });
    // Lần chi thứ hai 50 triệu: phân bổ 47 triệu vào hóa đơn còn 46 triệu thì vượt; 46 triệu thì được, 4 triệu còn lại là trả trước.
    const second = { ...base, chungTu: 'UNC giả lập 03', soTien: '50000000', donMuaId: po.id };
    expect((await post(accountant, `/du-an/${projectId}/chi-nha-cung-cap`, { ...second, phanBo: [{ hoaDonId: invoice1, soTien: '47000000' }] }, 400)).chiTiet[0]).toMatch(/Tổng đã trả cho hóa đơn số 0001 là 67\.000\.000 đồng, vượt giá trị hóa đơn 66\.000\.000 đồng/);
    await post(accountant, `/du-an/${projectId}/chi-nha-cung-cap`, { ...second, phanBo: [{ hoaDonId: steelInvoice, soTien: '1' }] }, 400); // hóa đơn thép mới chờ duyệt
    const paid = await post(accountant, `/du-an/${projectId}/chi-nha-cung-cap`, { ...second, phanBo: [{ hoaDonId: invoice1, soTien: '46000000' }] });
    expect(paid).toMatchObject({ daPhanBo: '46000000', traTruoc: '4000000' });
    // Hóa đơn đã có tiền phân bổ thì không hủy được.
    expect((await post(accountant, `/hoa-don-nha-cung-cap/${invoice1}/huy`, { lyDo: 'Thử hủy (giả lập)' }, 409)).message).toMatch(/gỡ phân bổ/);
    await get(keeper, `/du-an/${projectId}/chi-nha-cung-cap`, 403);
    expect(await get(director, `/du-an/${projectId}/chi-nha-cung-cap`)).toHaveLength(2);

    // Công nợ của dự án: hàng đã nhập 40 × 1.500.000 + 1000 × 15.000 = 75 triệu (chưa thuế).
    await get(keeper, `/du-an/${projectId}/cong-no-nha-cung-cap`, 403);
    await get(outsider, `/du-an/${projectId}/cong-no-nha-cung-cap`, 404);
    const debt = await get(supply, `/du-an/${projectId}/cong-no-nha-cung-cap`);
    expect(debt.nhaCungCap).toHaveLength(1);
    const expected = {
      nhaCungCapId: supplierId, nhaCungCap: 'Nhà cung cấp vật liệu giả lập (M9-4)', soDuAn: 1, giaTriDonMua: '115500000', hangDaNhap: '75000000',
      hoaDonTruocThue: '67500000', hoaDonTong: '74250000', hoaDonGiuLai: '0', hoaDonChoDuyet: '8250000', hoaDonDuocDuyetTra: '66000000', hangVeChuaHoaDon: '7500000',
      daChi: '70000000', daPhanBo: '66000000', traTruoc: '4000000', conPhaiTra: '0', conPhaiTraSauTraTruoc: '-4000000',
    };
    expect(debt.nhaCungCap[0]).toMatchObject(expected);
    expect(debt.tong).toMatchObject({ giaTriDonMua: '115500000', conPhaiTra: '0', traTruoc: '4000000' });

    // Hủy lần chi thứ hai (nhập sai): phân bổ được gỡ, hóa đơn 0001 lại còn nợ 46 triệu — chưa đến hạn (hạn 31/12/2099).
    await post(accountant, `/chi-nha-cung-cap/${paid.id}/huy`, {}, 400);
    expect(await post(accountant, `/chi-nha-cung-cap/${paid.id}/huy`, { lyDo: 'Nhập nhầm số tiền (giả lập)' })).toMatchObject({ trangThai: 'DA_HUY', daPhanBo: '0', traTruoc: '0', phanBo: [] });
    await post(accountant, `/chi-nha-cung-cap/${paid.id}/huy`, { lyDo: 'Hủy lần hai' }, 409);
    await put(accountant, `/chi-nha-cung-cap/${paid.id}/phan-bo`, { phanBo: [] }, 409);
    // Kế toán trưởng duyệt trả hóa đơn thép: thành nợ phải trả, chưa có hạn.
    await post(chiefAccountant, `/hoa-don-nha-cung-cap/${steelInvoice}/duyet-tra`);
    const after = (await get(chiefAccountant, `/du-an/${projectId}/cong-no-nha-cung-cap`)).nhaCungCap[0];
    expect(after).toMatchObject({ daChi: '20000000', daPhanBo: '20000000', traTruoc: '0', hoaDonChoDuyet: '0', hoaDonDuocDuyetTra: '74250000', conPhaiTra: '54250000' });
    expect(after.tuoiNo).toMatchObject({ CHUA_DEN_HAN: '46000000', CHUA_CO_HAN: '8250000', '0-30': '0' });

    // Toàn công ty: kế toán trưởng thấy nhà cung cấp này; kế toán của dự án khác thì không.
    const company = await get(chiefAccountant, '/cong-no-nha-cung-cap');
    expect(company.nhaCungCap.find((s: { nhaCungCapId: string }) => s.nhaCungCapId === supplierId)).toMatchObject({ conPhaiTra: '54250000', soDuAn: 1 });
    expect((await get(outsider, '/cong-no-nha-cung-cap')).nhaCungCap.find((s: { nhaCungCapId: string }) => s.nhaCungCapId === supplierId)).toBeUndefined();
    expect((await get(keeper, '/cong-no-nha-cung-cap')).nhaCungCap).toEqual([]);
  });

  it('M9-6: danh sách nhà cung cấp để chọn khi lập đơn mua, ghi chi — chỉ mã và tên; người không làm mua hàng, công nợ thì không xem được', async () => {
    const list = await get(supply, '/nha-cung-cap');
    const mine = list.find((s: { id: string }) => s.id === supplierId);
    expect(mine).toEqual({ id: supplierId, ma: expect.any(String), ten: 'Nhà cung cấp vật liệu giả lập (M9-4)' });
    // Nhà cung cấp chưa từng giao dịch với dự án cũng chọn được (danh mục đối tác chung chỉ trả đối tác đã gắn với dự án).
    const fresh = await createPartner(t.prisma, 'Nhà cung cấp mới giả lập (M9-6)', ['NHA_CUNG_CAP']);
    const notSupplier = await createPartner(t.prisma, 'Tư vấn giám sát giả lập (M9-6)', ['TU_VAN']);
    const again = (await get(accountant, '/nha-cung-cap')).map((s: { id: string }) => s.id);
    expect(again).toContain(fresh.id);
    expect(again).not.toContain(notSupplier.id);
    await get(keeper, '/nha-cung-cap', 403);
    await get(engineer, '/nha-cung-cap', 403);
  });

  it('M9 bài 6: vật tư cấp hộ thầu phụ sinh khoản khấu trừ ở kỳ thanh toán của hợp đồng giao thầu; mỗi phiếu chỉ khấu trừ một lần', async () => {
    // Hợp đồng nhận thầu và hợp đồng giao thầu (giả lập); thầu phụ được nghiệm thu 60 m3 × 2.100.000 = 126 triệu.
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (M9-4)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập, M9-4)', ['THANH_VIEN_LIEN_DANH'], true);
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập (M9-4)', ['THAU_PHU']);
    const main = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so: uniq('HĐ-CH'), ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000', phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }] });
    const add = async (versionId: string, body: Record<string, unknown>) => (await post(editor, `/phien-ban/${versionId}/boq`, body)).lineKey as string;
    const lineA = await add(main.versions[0].id, { phanId: main.parts[0].id, noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000' });
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    const sub = await createContractViaApi(t.app, editor, projectId, { chieu: 'GIAO_THAU', so: uniq('HĐTP-CH'), ngayKy: '2026-08-15', benGiaoId: self.id, benNhanId: subPartner.id, giaTri: '420000000', hopDongChaId: main.id, phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }] });
    const subLine = await add(sub.versions[0].id, { phanId: sub.parts[0].id, noiDung: 'Bê tông thân trụ (giao thầu)', donVi: 'm3', khoiLuong: '200', donGia: '2100000', dongChaLineKey: lineA });
    await activateViaApi(t.app, editor, director, sub.versions[0].id, { ngayHieuLuc: '2026-08-15' });
    await put(chief, `/du-an/${projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } });
    const accept = async (hopDongId: string, dong: object[]) => {
      const record = await post(engineer, `/du-an/${projectId}/nghiem-thu/bien-ban`, { hopDongId, loai: 'CONG_VIEC', so: uniq('BB-CH'), ngay: '2026-10-08', viTri: 'Trụ T2', ketLuan: 'DAT', tonTai: null, dong });
      await post(engineer, `/nghiem-thu/bien-ban/${record.id}/trinh-ky`);
      await post(chief, `/nghiem-thu/bien-ban/${record.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' });
    };
    await accept(main.id, [{ dongBoqKey: lineA, khoiLuong: '100' }]);
    await accept(sub.id, [{ dongBoqKey: subLine, khoiLuong: '60' }]);
    /** Thủ kho xuất xi măng cấp hộ cho thầu phụ và ghi sổ (giá bình quân kho 1.500.000 đồng/tấn). */
    const supplyTo = async (ngay: string, soLuong: string) => {
      const voucher = await post(keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_XUAT', ngay, doiTuongXuat: 'THAU_PHU', hopDongThauPhuId: sub.id, dong: [{ vatTuId: cement, soLuong }] });
      return post(keeper, `/phieu-kho/${voucher.id}/ghi-so`);
    };
    const giveBack = async (voucher: { id: string; dong: { id: string }[] }, soLuong: string) => {
      const back = await post(keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_HOAN', ngay: '2026-10-20', phieuGocId: voucher.id, dong: [{ dongGocId: voucher.dong[0].id, soLuong }] });
      await post(keeper, `/phieu-kho/${back.id}/ghi-so`);
    };
    const summary = async (periodId: string) => (await get(editor, `/thanh-toan/ky/${periodId}`)).tongHop;
    const capHo = (s: { khauTruCapHo: { phieuKhoId: string; soTien: string }[] }) => s.khauTruCapHo.map((d) => [d.phieuKhoId, d.soTien]);

    // Cấp hộ 2 tấn TRƯỚC khi lập kỳ: lập kỳ tháng 10 của thầu phụ là có sẵn khoản khấu trừ 3 triệu.
    const first = await supplyTo('2026-10-12', '2');
    const period = await post(editor, `/hop-dong/${sub.id}/thanh-toan/ky`, { tuNgay: '2026-10-01', denNgay: '2026-10-31' });
    expect(period.tongHop).toMatchObject({ giaTriKy: '126000000', khauTruKhac: [], tongKhauTruKhac: '3000000', giaTriDeNghi: '123000000' });
    expect(period.tongHop.khauTruCapHo).toMatchObject([{ loai: 'VAT_TU_CAP_HO', soTien: '3000000', phieuKhoId: first.id, dienGiai: `Vật tư cấp hộ theo phiếu xuất ${first.soPhieu} ngày 2026-10-12` }]);
    // Cấp hộ thêm 1 tấn KHI kỳ đang nháp: ghi sổ phiếu xuất là khoản khấu trừ tự thêm. Phiếu ngày 05/11 (sau ngày cuối kỳ) để kỳ sau.
    const second = await supplyTo('2026-10-15', '1');
    const later = await supplyTo('2026-11-05', '1');
    expect(capHo(await summary(period.id))).toEqual([[first.id, '3000000'], [second.id, '1500000']]);
    // Xuất cho tổ đội của 368 (không phải cấp hộ) không sinh khấu trừ.
    const crew = await post(keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-10-16', doiTuongXuat: 'TO_DOI', toDoi: 'Tổ bê tông giả lập', dong: [{ vatTuId: cement, soLuong: '1' }] });
    await post(keeper, `/phieu-kho/${crew.id}/ghi-so`);
    expect((await summary(period.id)).tongKhauTruKhac).toBe('4500000');

    // Người lập kỳ thêm khoản phạt bằng tay: khoản cấp hộ do máy sinh không bị thay, không bị nhân đôi.
    const edited = await put(editor, `/thanh-toan/ky/${period.id}/tong-hop`, { khauTruKhac: [{ loai: 'PHAT', dienGiai: 'Phạt chậm tiến độ (giả lập)', soTien: '500000' }] });
    expect(edited.tongHop.khauTruKhac.map((d: { loai: string; soTien: string }) => [d.loai, d.soTien])).toEqual([['PHAT', '500000']]);
    expect(capHo(edited.tongHop)).toEqual([[first.id, '3000000'], [second.id, '1500000']]);
    expect(edited.tongHop).toMatchObject({ tongKhauTruKhac: '5000000', giaTriDeNghi: '121000000' });
    await put(editor, `/thanh-toan/ky/${period.id}/tong-hop`, { khauTruKhac: [] });

    // Thầu phụ hoàn lại 0,5 tấn của phiếu đầu khi kỳ còn nháp: khấu trừ giảm theo giá trị hoàn (750.000).
    await giveBack(first, '0.5');
    expect(capHo(await summary(period.id))).toEqual([[first.id, '2250000'], [second.id, '1500000']]);
    await post(keeper, `/thanh-toan/ky/${period.id}/cap-ho/lam-moi`, undefined, 403);
    expect(capHo((await post(editor, `/thanh-toan/ky/${period.id}/cap-ho/lam-moi`)).tongHop)).toEqual([[first.id, '2250000'], [second.id, '1500000']]);

    // Bảng vật tư cấp hộ của hợp đồng: cần quyền xem giá kho và đơn giá giao thầu (chỉ huy trưởng, thủ kho không xem được).
    await get(chief, `/hop-dong/${sub.id}/cap-ho`, 403);
    await get(keeper, `/hop-dong/${sub.id}/cap-ho`, 403);
    await get(accountant, `/hop-dong/${main.id}/cap-ho`, 400);
    const table = await get(accountant, `/hop-dong/${sub.id}/cap-ho`);
    expect(table.phieu.map((p: { phieuKhoId: string; giaTriXuat: string; giaTriHoan: string; giaTriCapHo: string; chuaKhauTru: string; kyKhauTru: { ky: number } | null }) => [p.phieuKhoId, p.giaTriXuat, p.giaTriHoan, p.giaTriCapHo, p.chuaKhauTru, p.kyKhauTru?.ky ?? null])).toEqual([
      [first.id, '3000000', '750000', '2250000', '0', 1],
      [second.id, '1500000', '0', '1500000', '0', 1],
      [later.id, '1500000', '0', '1500000', '1500000', null],
    ]);
    expect(table.tong).toMatchObject({ giaTriCapHo: '5250000', daKhauTru: '3750000', chuaKhauTru: '1500000', chenhLechCanDieuChinh: '0' });

    // Trình duyệt: số của kỳ được chụp lại (đề nghị 126.000.000 − 3.750.000). Hoàn vật tư sau đó không đổi kỳ đã trình,
    // bảng cấp hộ báo phần chênh cần điều chỉnh ở kỳ sau.
    const submitted = await post(editor, `/thanh-toan/ky/${period.id}/trinh-duyet`);
    expect(submitted).toMatchObject({ status: 'CHO_DUYET' });
    expect(submitted.tongHop).toMatchObject({ tongKhauTruKhac: '3750000', giaTriDeNghi: '122250000' });
    await post(editor, `/thanh-toan/ky/${period.id}/cap-ho/lam-moi`, undefined, 409);
    await giveBack(second, '1');
    expect(capHo(await summary(period.id))).toEqual([[first.id, '2250000'], [second.id, '1500000']]);
    expect((await get(accountant, `/hop-dong/${sub.id}/cap-ho`)).tong).toMatchObject({ daKhauTru: '3750000', chenhLechCanDieuChinh: '1500000' });

    // Kỳ 2: chỉ lấy phiếu chưa khấu trừ (phiếu ngày 05/11); phiếu đã vào kỳ 1 không khấu trừ lần hai.
    const period2 = await post(editor, `/hop-dong/${sub.id}/thanh-toan/ky`, { tuNgay: '2026-11-01', denNgay: '2026-11-20' });
    expect(capHo(period2.tongHop)).toEqual([[later.id, '1500000']]);
    // Xóa kỳ nháp: phiếu được trả lại, chờ khấu trừ ở kỳ khác.
    await call('delete', editor, `/thanh-toan/ky/${period2.id}`, undefined, 200);
    const freed = await get(accountant, `/hop-dong/${sub.id}/cap-ho`);
    expect(freed.phieu.find((p: { phieuKhoId: string }) => p.phieuKhoId === later.id)).toMatchObject({ kyKhauTru: null, chuaKhauTru: '1500000' });
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'PaymentPeriod', entityId: period.id, action: 'KHAU_TRU_CAP_HO' } });
    expect(audit.length).toBeGreaterThanOrEqual(3);
  });
});
