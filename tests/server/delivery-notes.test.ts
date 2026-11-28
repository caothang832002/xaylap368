// M12-6b (docs/48 mục 10, 17; docs/45 mục 3): biên bản giao nhận hàng giao thẳng công trình thay phiếu nhập trong đối chiếu ba chiều.
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { threeWayMatch } from '../../app/server/src/purchasing/supplier-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const Q = 10_000n;

describe('M12-6b: đối chiếu ba chiều của dòng hàng giao thẳng (hàm thuần)', () => {
  it('dòng giao thẳng so với số đã giao nhận (biên bản), câu báo lệch nói rõ', () => {
    const line = { lineId: 'd1', orderLineId: 'dm1', materialName: 'Cát giả lập', quantity: 30n * Q, unitPrice: 200_000n, ordered: 50n * Q, orderUnitCost: 200_000n, received: 20n * Q, invoicedOther: 0n, direct: true };
    expect(threeWayMatch([line], { quantityBp: 0, priceBp: 0 }).dong[0].lech).toEqual([{ ma: 'VUOT_SO_LUONG_NHAP', noiDung: 'Cát giả lập: lũy kế hóa đơn 30.0000 vượt số đã giao nhận tại công trình (biên bản giao nhận đã xác nhận) 20.0000.' }]);
    expect(threeWayMatch([{ ...line, received: 30n * Q }], { quantityBp: 0, priceBp: 0 }).khop).toBe(true);
  });
});

describe.skipIf(!hasDatabase)('M12-6b: biên bản giao nhận hàng giao thẳng (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let accountant: TestUser;
  let supply: TestUser;
  let keeper: TestUser;
  let director: TestUser;
  let chief: TestUser;
  let engineer: TestUser;
  let outsider: TestUser;
  let po: { id: string; so: string; dong: { id: string }[] };

  const call = async (method: 'post' | 'get' | 'delete', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'post' ? await api(t.app, user).post(url, body) : await api(t.app, user)[method](url);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const noteBody = (soLuong: string, extra: object = {}) => ({ donMuaId: po.id, ngay: '2026-10-10', soChungTu: 'PGH giả lập', noiNhan: 'Bãi tập kết trụ T1', dong: [{ dongDonMuaId: po.dong[1].id, soLuong }], ...extra });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (biên bản giao nhận)');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (biên bản giao nhận)');
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'THU_KHO', projectId: otherProjectId }]);
    const supplierId = (await createPartner(t.prisma, 'Nhà cung cấp giả lập (M12-6b)', ['NHA_CUNG_CAP'])).id;
    const cement = (await post(supply, '/vat-tu', { ma: uniq('XM'), ten: 'Xi măng giả lập', donVi: 'tấn' })).id;
    const sand = (await post(supply, '/vat-tu', { ma: uniq('CAT'), ten: 'Cát vàng giả lập', donVi: 'm3' })).id;
    const requisition = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-10-01', dong: [{ vatTuId: cement, soLuong: '10' }, { vatTuId: sand, soLuong: '50' }] });
    await post(chief, `/de-xuat-vat-tu/${requisition.id}/gui`);
    await post(director, `/de-xuat-vat-tu/${requisition.id}/duyet`, {});
    const [reqCement, reqSand] = requisition.dong.map((d: { id: string }) => d.id);
    const order = await post(supply, `/du-an/${projectId}/don-mua`, { ngay: '2026-10-02', nhaCungCapId: supplierId, thueSuatPhanVan: 1000, dong: [{ dongDeXuatId: reqCement, soLuong: '10', donGia: '1500000' }, { dongDeXuatId: reqSand, soLuong: '50', donGia: '200000', giaoThang: true }] });
    await post(supply, `/don-mua/${order.id}/trinh`);
    po = await post(director, `/don-mua/${order.id}/duyet`, {});
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M12-6b: hóa đơn hàng giao thẳng bị giữ khi chưa có biên bản đã xác nhận; xác nhận (người khác người lập) rồi mới khớp', async () => {
    // Lập: chỉ thủ kho (quyền nhập xuất kho), chỉ cho dòng giao thẳng của đơn đã duyệt, ngày hợp lệ.
    await post(chief, `/du-an/${projectId}/bien-ban-giao-nhan`, noteBody('30'), 403);
    await post(outsider, `/du-an/${projectId}/bien-ban-giao-nhan`, noteBody('30'), 404);
    expect((await post(keeper, `/du-an/${projectId}/bien-ban-giao-nhan`, { ...noteBody('5'), dong: [{ dongDonMuaId: po.dong[0].id, soLuong: '5' }] }, 400)).chiTiet[0]).toMatch(/hàng nhập kho — lập phiếu nhập kho/);
    expect((await post(keeper, `/du-an/${projectId}/bien-ban-giao-nhan`, noteBody('30', { ngay: '2099-01-01' }), 400)).chiTiet).toEqual(['Ngày giao nhận không được sau hôm nay.']);
    expect((await post(keeper, `/du-an/${projectId}/bien-ban-giao-nhan`, noteBody('30', { ngay: '2026-10-01' }), 400)).chiTiet).toEqual(['Ngày giao nhận không được trước ngày đơn mua.']);
    await post(keeper, `/du-an/${projectId}/bien-ban-giao-nhan`, noteBody('0'), 400);

    // Hóa đơn 30 m3 trước khi có biên bản: giữ lại, lý do nói rõ thiếu biên bản giao nhận.
    const invoice = await post(accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, { donMuaId: po.id, so: '0201', kyHieu: 'GL/26E', ngay: '2026-10-11', thueSuatPhanVan: 1000, dong: [{ dongDonMuaId: po.dong[1].id, soLuong: '30', donGia: '200000' }] });
    expect(invoice.trangThai).toBe('GIU_LAI');
    expect(invoice.doiChieu.dong[0].lech[0].noiDung).toBe('Cát vàng giả lập: lũy kế hóa đơn 30.0000 vượt số đã giao nhận tại công trình (biên bản giao nhận đã xác nhận) 0.0000.');

    // Biên bản nháp chưa tính; người lập không tự xác nhận; kỹ thuật hiện trường không có quyền; chỉ huy trưởng xác nhận.
    const note = await post(keeper, `/du-an/${projectId}/bien-ban-giao-nhan`, noteBody('30'));
    expect(note).toMatchObject({ so: 'BBGN-0001', trangThai: 'NHAP', soDonMua: po.so, noiNhan: 'Bãi tập kết trụ T1', dong: [{ dongDonMuaId: po.dong[1].id, tenVatTu: 'Cát vàng giả lập', soLuong: '30.0000', soLuongDat: '50.0000' }] });
    expect(note.dong[0]).not.toHaveProperty('donGia');
    expect((await post(accountant, `/hoa-don-nha-cung-cap/${invoice.id}/doi-chieu-lai`)).trangThai).toBe('GIU_LAI');
    await post(keeper, `/bien-ban-giao-nhan/${note.id}/xac-nhan`, undefined, 403);
    await post(engineer, `/bien-ban-giao-nhan/${note.id}/xac-nhan`, undefined, 403);
    expect(await post(chief, `/bien-ban-giao-nhan/${note.id}/xac-nhan`)).toMatchObject({ trangThai: 'DA_XAC_NHAN', nguoiXacNhanId: chief.id });
    await post(chief, `/bien-ban-giao-nhan/${note.id}/xac-nhan`, undefined, 409);
    expect((await post(accountant, `/hoa-don-nha-cung-cap/${invoice.id}/doi-chieu-lai`)).trangThai).toBe('CHO_DUYET');
    // Đơn mua hiện số đã giao và biên bản; phòng vật tư, kế toán xem được danh sách; người dự án khác không.
    const order = await get(supply, `/don-mua/${po.id}`);
    expect(order.dong[1]).toMatchObject({ giaoThang: true, daNhan: '30.0000', conNhan: '20.0000' });
    expect(order.bienBanGiaoNhan).toMatchObject([{ id: note.id, so: 'BBGN-0001', trangThai: 'DA_XAC_NHAN' }]);
    expect((await get(accountant, `/du-an/${projectId}/bien-ban-giao-nhan?donMuaId=${po.id}`)).map((n: { id: string }) => n.id)).toEqual([note.id]);
    await get(outsider, `/bien-ban-giao-nhan/${note.id}`, 404);

    // Giao vượt số đặt (đã giao 30, đặt 50, dung sai 0): không xác nhận được; biên bản nháp xóa được.
    const over = await post(keeper, `/du-an/${projectId}/bien-ban-giao-nhan`, noteBody('25'));
    expect((await post(chief, `/bien-ban-giao-nhan/${over.id}/xac-nhan`, undefined, 409)).chiTiet).toEqual([`Cát vàng giả lập: đơn ${po.so} đặt 50.0000, đã giao 30.0000, chỉ còn nhận được 20.0000.`]);
    expect(await call('delete', keeper, `/bien-ban-giao-nhan/${over.id}`, undefined, 200)).toEqual({ daXoa: true });
    await call('delete', keeper, `/bien-ban-giao-nhan/${note.id}`, undefined, 409);

    // Hủy biên bản đã xác nhận khi hóa đơn còn dựa vào: chặn; hủy hóa đơn trước rồi hủy biên bản (có lý do).
    await post(chief, `/bien-ban-giao-nhan/${note.id}/huy`, {}, 400);
    expect((await post(chief, `/bien-ban-giao-nhan/${note.id}/huy`, { lyDo: 'Giao nhầm (giả lập)' }, 409)).message).toMatch(/hãy hủy hóa đơn trước/);
    await post(accountant, `/hoa-don-nha-cung-cap/${invoice.id}/huy`, { lyDo: 'Nhà cung cấp xuất lại (giả lập)' });
    expect(await post(chief, `/bien-ban-giao-nhan/${note.id}/huy`, { lyDo: 'Giao nhầm (giả lập)' })).toMatchObject({ trangThai: 'HUY', lyDoHuy: 'Giao nhầm (giả lập)' });
    expect((await get(supply, `/don-mua/${po.id}`)).dong[1].daNhan).toBe('0.0000');
    expect((await t.prisma.auditLog.findMany({ where: { entityType: 'DeliveryNote', entityId: note.id }, orderBy: { at: 'asc' } })).map((a) => a.action)).toEqual(['LAP', 'XAC_NHAN', 'HUY']);
  });
});
