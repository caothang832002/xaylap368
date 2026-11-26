// M9-3 (docs/45): đề xuất vật tư, duyệt, đơn mua, nhập theo đơn mua.
// Mục 6: bài 7 (truy vết từ phiếu xuất ra đơn mua và đề xuất gốc). Kèm STK-04 (đề xuất vượt nhu cầu phải giải trình).
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { approvalTier, committedQuantity, DEFAULT_PURCHASING_CONFIG, groupOpenLines, maxReceivable, orderTotals, priceDeviationBp, purchasingConfigFrom } from '../../app/server/src/purchasing/purchasing-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const Q = 10_000n;
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('M9-3: hàm thuần mua hàng', () => {
  it('tiền đơn mua: thành tiền làm tròn theo dòng, thuế tính trên tổng và làm tròn một lần, bằng số nguyên đồng', () => {
    const t = orderTotals([{ quantity: 60n * Q, unitCost: 1_500_000n }, { quantity: 25_000n, unitCost: 1_333_333n }], 1000);
    expect(t.lineTotals).toEqual([90_000_000n, 3_333_333n]); // 2,5 × 1.333.333 = 3.333.332,5 → nửa lên
    expect(t).toMatchObject({ subtotal: 93_333_333n, vatAmount: 9_333_333n, total: 102_666_666n });
    expect(orderTotals([{ quantity: 1n * Q, unitCost: 5n }], null)).toMatchObject({ vatAmount: 0n, total: 5n });
    expect(orderTotals([{ quantity: 3n * Q, unitCost: 300_000_000_000_000_001n }], 800).total).toBe(972_000_000_000_000_003n);
  });

  it('bậc duyệt theo hạn mức: đúng bằng hạn mức thuộc bậc dưới, trên hạn mức lên bậc trên; cấu hình hỏng thì về mặc định', () => {
    const cfg = DEFAULT_PURCHASING_CONFIG;
    expect(approvalTier(500_000_000n, cfg).vaiTro).toEqual(['GIAM_DOC_DU_AN']);
    expect(approvalTier(500_000_001n, cfg).vaiTro).toEqual(['BAN_GIAM_DOC']);
    expect(purchasingConfigFrom(null)).toEqual(cfg);
    // Thiếu bậc cuối không giới hạn, hoặc bậc không có vai trò: không dùng (không tự nới hạn mức).
    expect(purchasingConfigFrom({ bacDuyet: [{ denGiaTri: '1000', vaiTro: ['GIAM_DOC_DU_AN'] }] }).bacDuyet).toEqual(cfg.bacDuyet);
    expect(purchasingConfigFrom({ bacDuyet: [{ denGiaTri: null, vaiTro: [] }] }).bacDuyet).toEqual(cfg.bacDuyet);
    const custom = purchasingConfigFrom({ bacDuyet: [{ denGiaTri: null, vaiTro: ['BAN_GIAM_DOC'] }, { denGiaTri: '100', vaiTro: ['CHI_HUY_TRUONG'] }], dungSaiNhanVuotPhanVan: 200, nguongLechGiaPhanVan: -5 });
    expect(custom.bacDuyet.map((t) => t.denGiaTri)).toEqual(['100', null]);
    expect(custom).toMatchObject({ dungSaiNhanVuotPhanVan: 200, nguongLechGiaPhanVan: 1000 });
  });

  it('số đơn mua chiếm của đề xuất, số nhận tối đa, gợi ý lệch giá, gợi ý gộp đề xuất', () => {
    expect(committedQuantity({ status: 'DA_DUYET' }, 60n * Q, 10n * Q)).toBe(60n * Q);
    expect(committedQuantity({ status: 'NHAP' }, 60n * Q, 0n)).toBe(60n * Q);
    expect(committedQuantity({ status: 'HUY' }, 60n * Q, 0n)).toBe(0n);
    expect(committedQuantity({ status: 'DA_DONG' }, 60n * Q, 10n * Q)).toBe(10n * Q);
    expect(committedQuantity({ status: 'DA_DONG' }, 60n * Q, 61n * Q)).toBe(60n * Q);
    expect(maxReceivable(60n * Q, 0)).toBe(60n * Q);
    expect(maxReceivable(60n * Q, 500)).toBe(63n * Q);
    expect(priceDeviationBp(1_700_000n, 1_500_000n, 1000)).toBe(1333);
    expect(priceDeviationBp(1_350_000n, 1_500_000n, 1000)).toBeNull(); // đúng 10%: chưa quá ngưỡng
    expect(priceDeviationBp(1_300_000n, 1_500_000n, 1000)).toBe(-1333);
    expect(priceDeviationBp(1n, 0n, 1000)).toBeNull();
    expect(groupOpenLines([
      { lineId: 'a', materialId: 'xm', remaining: 40n * Q, neededDate: day('2026-11-20') },
      { lineId: 'b', materialId: 'xm', remaining: 20n * Q, neededDate: day('2026-11-12') },
      { lineId: 'c', materialId: 'xm', remaining: 0n, neededDate: day('2026-11-01') },
      { lineId: 'd', materialId: 'thep', remaining: 5n * Q, neededDate: null },
    ])).toEqual([
      { materialId: 'xm', total: 60n * Q, earliestNeeded: day('2026-11-12'), lineIds: ['a', 'b'] },
      { materialId: 'thep', total: 5n * Q, earliestNeeded: null, lineIds: ['d'] },
    ]);
  });
});

describe.skipIf(!hasDatabase)('M9-3: đề xuất, duyệt, đơn mua, nhập theo đơn mua (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let chief: TestUser;
  let chief2: TestUser;
  let director: TestUser;
  let supply: TestUser;
  let keeper: TestUser;
  let board: TestUser;
  let admin: TestUser;
  let engineer: TestUser;
  let outsider: TestUser;
  let supplierId: string;
  let cement: string;
  let steel: string;
  let warehouseId: string;
  let warehouse2Id: string;
  let reqId: string;
  let reqNumber: string;
  let reqCement: string;
  let reqSteel: string;
  let po1: { id: string; so: string; dong: { id: string }[] };

  const call = async (method: 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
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
  const reqLine = async (lineId: string) => ((await get(chief, `/de-xuat-vat-tu/${reqId}`)).dong as Record<string, unknown>[]).find((d) => d.id === lineId)!;
  const order = (dong: object[], extra: object = {}) => ({ ngay: '2026-11-05', nhaCungCapId: supplierId, dieuKhoanThanhToan: 'Thanh toán trong 30 ngày (giả lập)', dong, ...extra });
  /** Lập đơn, trình và duyệt. */
  const approvedOrder = async (dong: object[], approver: TestUser, extra: object = {}) => {
    const created = await post(supply, `/du-an/${projectId}/don-mua`, order(dong, extra));
    await post(supply, `/don-mua/${created.id}/trinh`);
    return post(approver, `/don-mua/${created.id}/duyet`, {});
  };
  const receipt = (donMuaId: string, dongDonMuaId: string, soLuong: string, extra: object = {}) => ({ loai: 'PHIEU_NHAP', ngay: '2026-11-08', donMuaId, soChungTu: 'BBGN giả lập', dong: [{ dongDonMuaId, soLuong, ...extra }] });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án mua hàng giả lập');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (mua hàng)');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    chief2 = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: otherProjectId }, { role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    supplierId = (await createPartner(t.prisma, 'Nhà cung cấp xi măng giả lập', ['NHA_CUNG_CAP'])).id;
    cement = (await post(supply, '/vat-tu', { ma: uniq('XM'), ten: 'Xi măng PCB40 giả lập', donVi: 'tấn' })).id;
    steel = (await post(supply, '/vat-tu', { ma: uniq('THEP'), ten: 'Thép D16 giả lập', donVi: 'kg' })).id;
    warehouseId = (await post(supply, '/kho', { ma: uniq('KCT'), ten: 'Kho công trình giả lập', loai: 'CONG_TRINH', projectId })).id;
    warehouse2Id = (await post(supply, '/kho', { ma: uniq('KCT'), ten: 'Kho bãi đúc giả lập', loai: 'CONG_TRINH', projectId })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('đề xuất vật tư: chỉ huy trưởng lập và gửi, giám đốc dự án duyệt (có thể duyệt ít hơn), người lập không tự duyệt; từ chối thì sửa gửi lại được', async () => {
    const body = { ngay: '2026-11-01', ghiChu: 'Vật tư đổ trụ T2 (giả lập)', dong: [{ vatTuId: cement, soLuong: '100', ngayCan: '2026-11-10' }, { vatTuId: steel, soLuong: '5000', ngayCan: '2026-11-12' }] };
    await post(keeper, `/du-an/${projectId}/de-xuat-vat-tu`, body, 403);
    await post(outsider, `/du-an/${projectId}/de-xuat-vat-tu`, body, 404);
    await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ...body, dong: [{ vatTuId: cement, soLuong: '0' }] }, 400);
    await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ...body, dong: [{ vatTuId: cement, soLuong: '1', ngayCan: '2026-10-31' }] }, 400);
    const created = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, body);
    expect(created).toMatchObject({ trangThai: 'NHAP', nguoiLapId: chief.id });
    expect(created.so).toMatch(/^DX-\d{4}$/);
    reqId = created.id;
    reqNumber = created.so;
    [reqCement, reqSteel] = created.dong.map((d: { id: string }) => d.id);
    await post(chief2, `/de-xuat-vat-tu/${reqId}/gui`, undefined, 403); // không phải người lập
    await post(director, `/de-xuat-vat-tu/${reqId}/duyet`, {}, 409); // chưa gửi
    await post(chief, `/de-xuat-vat-tu/${reqId}/gui`);
    await put(chief, `/de-xuat-vat-tu/${reqId}`, body, 409); // đang chờ duyệt thì không sửa
    await post(chief2, `/de-xuat-vat-tu/${reqId}/duyet`, {}, 403); // chỉ huy trưởng không có quyền duyệt
    await post(director, `/de-xuat-vat-tu/${reqId}/duyet`, { dong: [{ id: reqSteel, soLuongDuyet: '5001' }] }, 400);
    const approved = await post(director, `/de-xuat-vat-tu/${reqId}/duyet`, { ghiChu: 'Thép duyệt 4 tấn trước (giả lập)', dong: [{ id: reqSteel, soLuongDuyet: '4000' }] });
    expect(approved).toMatchObject({ trangThai: 'DA_DUYET', nguoiQuyetDinhId: director.id });
    expect(approved.dong.map((d: { soLuongDuyet: string; conDuocMua: string }) => [d.soLuongDuyet, d.conDuocMua])).toEqual([['100.0000', '100.0000'], ['4000.0000', '4000.0000']]);
    await post(director, `/de-xuat-vat-tu/${reqId}/duyet`, {}, 409); // không duyệt hai lần

    // Người vừa là chỉ huy trưởng vừa có quyền duyệt cũng không tự duyệt đề xuất của mình (IAM-02).
    const both = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }, { role: 'GIAM_DOC_DU_AN', projectId }]);
    const own = await post(both, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-11-01', dong: [{ vatTuId: cement, soLuong: '20', ngayCan: '2026-11-08' }] });
    await post(both, `/de-xuat-vat-tu/${own.id}/gui`);
    await post(both, `/de-xuat-vat-tu/${own.id}/duyet`, {}, 403);
    await post(director, `/de-xuat-vat-tu/${own.id}/duyet`, {});

    // Từ chối phải có lý do; sửa lại thì về nháp; người lập hủy được khi chưa duyệt, đã duyệt thì không.
    const second = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-11-02', dong: [{ vatTuId: steel, soLuong: '100' }] });
    await post(chief, `/de-xuat-vat-tu/${second.id}/gui`);
    await post(director, `/de-xuat-vat-tu/${second.id}/tu-choi`, {}, 400);
    expect(await post(director, `/de-xuat-vat-tu/${second.id}/tu-choi`, { lyDo: 'Chưa rõ hạng mục dùng (giả lập)' })).toMatchObject({ trangThai: 'TU_CHOI', ghiChuQuyetDinh: 'Chưa rõ hạng mục dùng (giả lập)' });
    expect(await put(chief, `/de-xuat-vat-tu/${second.id}`, { ngay: '2026-11-02', dong: [{ vatTuId: steel, soLuong: '80' }] })).toMatchObject({ trangThai: 'NHAP' });
    expect(await post(chief, `/de-xuat-vat-tu/${second.id}/huy`, { lyDo: 'Gộp vào đề xuất khác (giả lập)' })).toMatchObject({ trangThai: 'HUY' });
    await post(chief, `/de-xuat-vat-tu/${reqId}/huy`, { lyDo: 'Thử hủy' }, 409);

    // Xem: người xem kho, người đề xuất xem được; kỹ thuật hiện trường và người ngoài dự án thì không.
    expect(((await get(keeper, `/du-an/${projectId}/de-xuat-vat-tu?trangThai=DA_DUYET`)) as unknown[]).length).toBe(2);
    await get(engineer, `/du-an/${projectId}/de-xuat-vat-tu`, 403);
    await get(outsider, `/de-xuat-vat-tu/${reqId}`, 404);

    // Gợi ý gộp: hai đề xuất đã duyệt cùng có xi măng → gộp 120 tấn, ngày cần sớm nhất.
    await get(chief, `/du-an/${projectId}/de-xuat-vat-tu/cho-mua`, 403);
    const open = await get(supply, `/du-an/${projectId}/de-xuat-vat-tu/cho-mua`);
    expect(open.dong).toHaveLength(3);
    const group = open.goiYGop.find((g: { vatTuId: string }) => g.vatTuId === cement);
    expect(group).toMatchObject({ tongConDuocMua: '120.0000', ngayCanSomNhat: '2026-11-08T00:00:00.000Z' });
    expect(group.dongDeXuatIds).toHaveLength(2);
  });

  it('đơn mua: phải theo dòng đề xuất đã duyệt, không mua quá số được duyệt; duyệt theo hạn mức; người lập không tự duyệt; thủ kho không xem được giá', async () => {
    const draftReq = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-11-03', dong: [{ vatTuId: cement, soLuong: '5' }] });
    await post(chief, `/du-an/${projectId}/don-mua`, order([{ dongDeXuatId: reqCement, soLuong: '60', donGia: '1500000' }]), 403);
    await post(supply, `/du-an/${projectId}/don-mua`, order([{ dongDeXuatId: draftReq.dong[0].id, soLuong: '1', donGia: '1500000' }]), 400); // đề xuất chưa duyệt
    const over = await post(supply, `/du-an/${projectId}/don-mua`, order([{ dongDeXuatId: reqCement, soLuong: '100.0001', donGia: '1500000' }]), 400);
    expect(over.chiTiet[0]).toMatch(/được duyệt 100\.0000, đã đặt mua 0\.0000, chỉ còn mua được 100\.0000/);
    const notSupplier = await createPartner(t.prisma, 'Chủ đầu tư giả lập (mua hàng)', ['CHU_DAU_TU']);
    await post(supply, `/du-an/${projectId}/don-mua`, order([{ dongDeXuatId: reqCement, soLuong: '1', donGia: '1' }], { nhaCungCapId: notSupplier.id }), 400);

    const created = await post(supply, `/du-an/${projectId}/don-mua`, order([{ dongDeXuatId: reqCement, soLuong: '60', donGia: '1500000' }], { thueSuatPhanVan: 1000 }));
    expect(created).toMatchObject({ trangThai: 'NHAP', tongTruocThue: '90000000', tienThue: '9000000', tong: '99000000', nhaCungCap: 'Nhà cung cấp xi măng giả lập', bacDuyet: { vaiTro: ['GIAM_DOC_DU_AN'] } });
    expect(created.dong[0]).toMatchObject({ soDeXuat: reqNumber, thanhTien: '90000000', daNhan: '0.0000', conNhan: '60.0000', goiYGia: null });
    // Sửa đơn nháp: tính lại tiền; số đã đặt của chính đơn này không tự chặn mình.
    expect(await put(supply, `/don-mua/${created.id}`, order([{ dongDeXuatId: reqCement, soLuong: '100', donGia: '1500000' }]))).toMatchObject({ tong: '150000000', tienThue: '0' });
    await put(supply, `/don-mua/${created.id}`, order([{ dongDeXuatId: reqCement, soLuong: '60', donGia: '1500000' }], { thueSuatPhanVan: 1000 }));
    // Thủ kho, chỉ huy trưởng không xem được đơn mua (có giá).
    await get(keeper, `/don-mua/${created.id}`, 403);
    await get(chief, `/du-an/${projectId}/don-mua`, 403);
    await get(outsider, `/don-mua/${created.id}`, 404);

    await post(director, `/don-mua/${created.id}/duyet`, {}, 409); // chưa trình
    await post(supply, `/don-mua/${created.id}/trinh`);
    await put(supply, `/don-mua/${created.id}`, order([{ dongDeXuatId: reqCement, soLuong: '1', donGia: '1' }]), 409);
    await post(supply, `/don-mua/${created.id}/duyet`, {}, 403); // phòng vật tư không thuộc bậc duyệt
    // Trả lại phải có lý do; đơn về nháp, trình lại.
    await post(director, `/don-mua/${created.id}/tra-lai`, {}, 400);
    expect(await post(director, `/don-mua/${created.id}/tra-lai`, { lyDo: 'Bổ sung điều khoản giao hàng (giả lập)' })).toMatchObject({ trangThai: 'NHAP' });
    await post(supply, `/don-mua/${created.id}/trinh`);
    po1 = await post(director, `/don-mua/${created.id}/duyet`, { ghiChu: 'Đồng ý (giả lập)' });
    expect(po1).toMatchObject({ trangThai: 'DA_DUYET', nguoiQuyetDinhId: director.id });
    expect(await reqLine(reqCement)).toMatchObject({ daDatMua: '60.0000', conDuocMua: '40.0000', donMua: [{ so: po1.so, trangThai: 'DA_DUYET' }] });

    // Đơn thứ hai: chỉ còn mua được 40; giá cao hơn 13,33% so với đơn trước → có gợi ý xem lại giá, không chặn.
    await post(supply, `/du-an/${projectId}/don-mua`, order([{ dongDeXuatId: reqCement, soLuong: '41', donGia: '1700000' }]), 400);
    const second = await post(supply, `/du-an/${projectId}/don-mua`, order([{ dongDeXuatId: reqCement, soLuong: '40', donGia: '1700000' }], { ngay: '2026-11-06' }));
    expect(second.dong[0].goiYGia).toMatchObject({ lechPhanVan: 1333, donGiaLanTruoc: '1500000', donMuaLanTruoc: po1.so });
    expect(second.dong[0].goiYGia.noiDung).toMatch(/cao hơn 13,33% so với lần mua gần nhất/);
    // Hủy đơn chưa nhập gì: phần đã đặt trả về đề xuất.
    await post(supply, `/don-mua/${second.id}/huy`, {}, 400);
    expect(await post(supply, `/don-mua/${second.id}/huy`, { lyDo: 'Nhà cung cấp báo giá lại (giả lập)' })).toMatchObject({ trangThai: 'HUY' });
    expect(await reqLine(reqCement)).toMatchObject({ daDatMua: '60.0000', conDuocMua: '40.0000' });

    // Đơn 600 triệu vượt hạn mức 500 triệu của giám đốc dự án: phải ban giám đốc duyệt.
    const big = await post(supply, `/du-an/${projectId}/don-mua`, order([{ dongDeXuatId: reqSteel, soLuong: '4000', donGia: '150000' }]));
    expect(big).toMatchObject({ tong: '600000000', bacDuyet: { denGiaTri: null, vaiTro: ['BAN_GIAM_DOC'] } });
    await post(supply, `/don-mua/${big.id}/trinh`);
    expect((await post(director, `/don-mua/${big.id}/duyet`, {}, 403)).message).toMatch(/thuộc bậc duyệt của: BAN_GIAM_DOC/);
    expect(await post(board, `/don-mua/${big.id}/duyet`, {})).toMatchObject({ trangThai: 'DA_DUYET' });

    // Người vừa lập đơn vừa thuộc bậc duyệt cũng không tự duyệt (IAM-02).
    const both = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }, { role: 'GIAM_DOC_DU_AN', projectId }]);
    const own = await post(both, `/du-an/${projectId}/don-mua`, order([{ dongDeXuatId: reqCement, soLuong: '1', donGia: '1500000' }]));
    await post(both, `/don-mua/${own.id}/trinh`);
    await post(both, `/don-mua/${own.id}/duyet`, {}, 403);
    await post(both, `/don-mua/${own.id}/huy`, { lyDo: 'Đơn thử (giả lập)' });
  });

  it('nhập theo đơn mua: thủ kho nhập không cần và không thấy giá; không nhận quá số đặt cộng dung sai cấu hình', async () => {
    const waiting = await get(keeper, `/kho/${warehouseId}/don-mua-cho-nhap`);
    const mine = waiting.find((o: { id: string }) => o.id === po1.id);
    expect(mine.dong[0]).toMatchObject({ dongDonMuaId: po1.dong[0].id, soLuongDat: '60.0000', daNhan: '0.0000', conNhan: '60.0000' });
    expect(JSON.stringify(waiting)).not.toMatch(/1500000|150000|99000000|donGia|tong/);

    await post(keeper, `/kho/${warehouseId}/phieu`, receipt(po1.id, po1.dong[0].id, '30', { donGia: '1' }), 403);
    await post(keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_NHAP', ngay: '2026-11-08', donMuaId: po1.id, dong: [{ vatTuId: cement, soLuong: '30' }] }, 400); // thiếu dòng đơn mua
    const first = await post(keeper, `/kho/${warehouseId}/phieu`, receipt(po1.id, po1.dong[0].id, '30', { soLo: 'LÔ-GL-01' }));
    expect(first).toMatchObject({ donMuaId: po1.id, nhaCungCapId: supplierId, daCheGia: true });
    expect(first.dong[0]).toMatchObject({ vatTuId: cement, dongDonMuaId: po1.dong[0].id, donGia: null, coDonGia: true });
    await api(t.app, supply).put(`/phieu-kho/${first.id}/gia`, { dong: [{ id: first.dong[0].id, donGia: '1' }] }).expect(400); // giá theo đơn mua, không ghi đè
    await post(keeper, `/phieu-kho/${first.id}/ghi-so`);
    expect((await get(supply, `/phieu-kho/${first.id}`)).dong[0]).toMatchObject({ donGia: '1500000', giaTri: '45000000' });
    expect((await get(supply, `/don-mua/${po1.id}`)).dong[0]).toMatchObject({ daNhan: '30.0000', conNhan: '30.0000' });

    // Nhận 31 nữa là quá số đặt 60: bị chặn lúc ghi sổ.
    const second = await post(keeper, `/kho/${warehouseId}/phieu`, receipt(po1.id, po1.dong[0].id, '31', { soLo: 'LÔ-GL-02' }));
    expect((await post(keeper, `/phieu-kho/${second.id}/ghi-so`, undefined, 409)).chiTiet[0]).toMatch(/đặt 60\.0000, đã nhận 30\.0000, chỉ còn nhận được 30\.0000/);
    // Dung sai nhận vượt là cấu hình: chỉ quản trị sửa. Cho vượt 5% (63 tấn) thì phiếu 31 ghi sổ được.
    await put(supply, '/cau-hinh/mua-hang', { dungSaiNhanVuotPhanVan: 500 }, 403);
    await put(admin, '/cau-hinh/mua-hang', { bacDuyet: [{ denGiaTri: '1', vaiTro: ['GIAM_DOC_DU_AN'] }] }, 400); // thiếu bậc cuối
    expect(await put(admin, '/cau-hinh/mua-hang', { dungSaiNhanVuotPhanVan: 500 })).toMatchObject({ dungSaiNhanVuotPhanVan: 500, bacDuyet: DEFAULT_PURCHASING_CONFIG.bacDuyet });
    try {
      await post(keeper, `/phieu-kho/${second.id}/ghi-so`);
    } finally {
      await put(admin, '/cau-hinh/mua-hang', { dungSaiNhanVuotPhanVan: 0 });
    }
    expect((await get(supply, `/kho/${warehouseId}/ton`)).dong[0]).toMatchObject({ soLuong: '61.0000', giaTri: '91500000' });
    expect(await reqLine(reqCement)).toMatchObject({ daDatMua: '60.0000', daNhan: '61.0000' });
    // Đơn đã nhận đủ không còn trong danh sách chờ nhập.
    expect(((await get(keeper, `/kho/${warehouseId}/don-mua-cho-nhap`)) as { id: string }[]).some((o) => o.id === po1.id)).toBe(false);
  });

  it('M9 bài 7: truy vết từ phiếu xuất ra phiếu nhập, đơn mua và đề xuất gốc — kể cả khi vật tư đi qua điều chuyển và phiếu hoàn', async () => {
    const issue = await post(keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-11-09', doiTuongXuat: 'TO_DOI', toDoi: 'Tổ bê tông giả lập', dong: [{ vatTuId: cement, soLuong: '10' }] });
    await post(keeper, `/phieu-kho/${issue.id}/ghi-so`);
    const trace = await get(chief, `/phieu-kho/${issue.id}/truy-vet`);
    expect(trace).toMatchObject({ soPhieu: issue.soPhieu, loai: 'PHIEU_XUAT', phieuXuatGoc: null });
    expect(trace.dong[0].nguon).toHaveLength(2); // hai phiếu nhập của đơn mua, mới nhất trước
    expect(trace.dong[0].nguon[0]).toMatchObject({
      loai: 'PHIEU_NHAP',
      phieuNhap: { soLuong: '31.0000', soLo: 'LÔ-GL-02', nhaCungCap: 'Nhà cung cấp xi măng giả lập' },
      donMua: { id: po1.id, so: po1.so, dongDonMuaId: po1.dong[0].id },
      deXuat: { id: reqId, so: reqNumber, dongDeXuatId: reqCement, nguoiLapId: chief.id, nguoiDuyetId: director.id },
    });
    expect(JSON.stringify(trace)).not.toMatch(/1500000|45000000/); // truy vết không lộ giá

    // Phiếu xuất ghi số lô thì chỉ truy về phiếu nhập cùng lô.
    const byLot = await post(keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-11-09', doiTuongXuat: 'TO_DOI', toDoi: 'Tổ bê tông giả lập', dong: [{ vatTuId: cement, soLuong: '1', soLo: 'LÔ-GL-01' }] });
    await post(keeper, `/phieu-kho/${byLot.id}/ghi-so`);
    const lotTrace = (await get(keeper, `/phieu-kho/${byLot.id}/truy-vet`)).dong[0].nguon;
    expect(lotTrace).toHaveLength(1);
    expect(lotTrace[0]).toMatchObject({ phieuNhap: { soLo: 'LÔ-GL-01', soLuong: '30.0000' }, deXuat: { so: reqNumber } });

    // Điều chuyển sang kho bãi đúc rồi xuất ở đó: truy qua phiếu điều chuyển về kho đi, tới đơn mua và đề xuất.
    const transfer = await post(keeper, `/kho/${warehouseId}/phieu`, { loai: 'DIEU_CHUYEN', ngay: '2026-11-10', khoNhanId: warehouse2Id, dong: [{ vatTuId: cement, soLuong: '5' }] });
    await post(keeper, `/phieu-kho/${transfer.id}/ghi-so`);
    const issue2 = await post(keeper, `/kho/${warehouse2Id}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-11-11', doiTuongXuat: 'TO_DOI', toDoi: 'Tổ đúc dầm giả lập', dong: [{ vatTuId: cement, soLuong: '2' }] });
    const issue2Posted = await post(keeper, `/phieu-kho/${issue2.id}/ghi-so`);
    const viaTransfer = (await get(keeper, `/phieu-kho/${issue2.id}/truy-vet`)).dong[0].nguon;
    expect(viaTransfer).toHaveLength(1);
    expect(viaTransfer[0]).toMatchObject({ loai: 'DIEU_CHUYEN', phieuDieuChuyen: { soPhieu: transfer.soPhieu, soLuong: '5.0000', tuKhoId: warehouseId } });
    expect(viaTransfer[0].nguon[0]).toMatchObject({ donMua: { so: po1.so }, deXuat: { so: reqNumber } });

    // Phiếu hoàn truy theo phiếu xuất gốc.
    const back = await post(keeper, `/kho/${warehouse2Id}/phieu`, { loai: 'PHIEU_HOAN', ngay: '2026-11-12', phieuGocId: issue2.id, dong: [{ dongGocId: issue2Posted.dong[0].id, soLuong: '1' }] });
    await post(keeper, `/phieu-kho/${back.id}/ghi-so`);
    const backTrace = await get(keeper, `/phieu-kho/${back.id}/truy-vet`);
    expect(backTrace).toMatchObject({ loai: 'PHIEU_HOAN', phieuXuatGoc: { soPhieu: issue2.soPhieu } });
    expect(backTrace.dong[0].nguon[0].nguon[0]).toMatchObject({ deXuat: { so: reqNumber } });
    // Phiếu nhập truy thẳng về đơn mua, đề xuất của chính nó. Người ngoài dự án không xem được.
    const receiptId = trace.dong[0].nguon[0].phieuNhap.id as string;
    expect((await get(keeper, `/phieu-kho/${receiptId}/truy-vet`)).dong[0].nguon[0]).toMatchObject({ donMua: { so: po1.so }, deXuat: { so: reqNumber } });
    await get(outsider, `/phieu-kho/${issue.id}/truy-vet`, 404);
    await get(engineer, `/phieu-kho/${issue.id}/truy-vet`, 403);
  });

  it('đóng đơn giao thiếu thì phần chưa nhận trả về đề xuất; đơn đã có hàng nhập không hủy được; đơn đã đóng không nhập tiếp', async () => {
    await post(supply, `/don-mua/${po1.id}/huy`, { lyDo: 'Thử hủy (giả lập)' }, 409);
    const po = await approvedOrder([{ dongDeXuatId: reqCement, soLuong: '40', donGia: '1500000' }], director);
    expect(await reqLine(reqCement)).toMatchObject({ daDatMua: '100.0000', conDuocMua: '0.0000' });
    const got = await post(keeper, `/kho/${warehouseId}/phieu`, receipt(po.id, po.dong[0].id, '10'));
    await post(keeper, `/phieu-kho/${got.id}/ghi-so`);
    const pending = await post(keeper, `/kho/${warehouseId}/phieu`, receipt(po.id, po.dong[0].id, '5'));
    await post(keeper, `/don-mua/${po.id}/dong`, { lyDo: 'Thử đóng' }, 403);
    await post(supply, `/don-mua/${po.id}/dong`, {}, 400);
    expect(await post(supply, `/don-mua/${po.id}/dong`, { lyDo: 'Nhà cung cấp hết hàng (giả lập)' })).toMatchObject({ trangThai: 'DA_DONG', lyDoDong: 'Nhà cung cấp hết hàng (giả lập)' });
    // Đơn đóng chỉ chiếm 10 tấn đã nhận: đề xuất còn mua được 30.
    expect(await reqLine(reqCement)).toMatchObject({ daDatMua: '70.0000', conDuocMua: '30.0000' });
    // Phiếu nhập nháp lập trước khi đóng không ghi sổ được nữa; không lập được phiếu nhập mới theo đơn đã đóng.
    expect((await post(keeper, `/phieu-kho/${pending.id}/ghi-so`, undefined, 409)).chiTiet[0]).toMatch(/không còn ở trạng thái đã duyệt/);
    await post(keeper, `/kho/${warehouseId}/phieu`, receipt(po.id, po.dong[0].id, '1'), 400);
    await post(supply, `/don-mua/${po.id}/dong`, { lyDo: 'Đóng lần hai' }, 409);
  });

  it('STK-04: đề xuất vượt nhu cầu theo định mức phải có giải trình mới gửi được; bảng đối chiếu có cột đã đề xuất và còn được đề xuất', async () => {
    const editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (đề xuất)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const contract = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HĐ-MH'), ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000', phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const v1 = contract.versions[0].id;
    const lineA = (await post(editor, `/phien-ban/${v1}/boq`, { phanId: contract.parts[0].id, noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000' })).lineKey as string;
    await activateViaApi(t.app, editor, director, v1, { ngayHieuLuc: '2026-08-01' });
    await put(editor, `/phien-ban/${v1}/dinh-muc`, { dong: [{ dongBoqKey: lineA, vatTuId: cement, dinhMuc: '0.35' }] }); // nhu cầu 280 tấn

    const within = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-11-15', dong: [{ vatTuId: cement, soLuong: '200', dongBoqKey: lineA }] });
    expect(within).toMatchObject({ vuotNhuCau: false });
    expect(within.dong[0].dinhMuc).toMatchObject({ nhuCau: '280.0000', daDeXuatKhac: '0.0000', luyKe: '200.0000', conDuocDeXuat: '80.0000', vuot: false });
    await post(chief, `/de-xuat-vat-tu/${within.id}/gui`);

    const over = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-11-16', dong: [{ vatTuId: cement, soLuong: '100', dongBoqKey: lineA }] });
    expect(over).toMatchObject({ vuotNhuCau: true });
    expect(over.dong[0].dinhMuc).toMatchObject({ daDeXuatKhac: '200.0000', luyKe: '300.0000', conDuocDeXuat: '-20.0000', vuot: true });
    const refused = await post(chief, `/de-xuat-vat-tu/${over.id}/gui`, undefined, 400);
    expect(refused.chiTiet[0]).toMatch(/lũy kế đề xuất 300\.0000 vượt nhu cầu theo định mức 280\.0000/);
    await put(chief, `/de-xuat-vat-tu/${over.id}`, { ngay: '2026-11-16', giaiTrinh: 'Bù hao hụt do mưa lớn (giả lập)', dong: [{ vatTuId: cement, soLuong: '100', dongBoqKey: lineA }] });
    await post(chief, `/de-xuat-vat-tu/${over.id}/gui`);
    // Người duyệt thấy rõ đề xuất vượt nhu cầu và giải trình.
    expect(await get(director, `/de-xuat-vat-tu/${over.id}`)).toMatchObject({ trangThai: 'CHO_DUYET', vuotNhuCau: true, giaiTrinh: 'Bù hao hụt do mưa lớn (giả lập)' });
    await post(director, `/de-xuat-vat-tu/${over.id}/duyet`, { dong: [{ id: (await get(director, `/de-xuat-vat-tu/${over.id}`)).dong[0].id, soLuongDuyet: '80' }] });
    const row = ((await get(chief, `/hop-dong/${contract.id}/dinh-muc/doi-chieu?ngay=2026-11-20`)).dong as Record<string, unknown>[]).find((r) => r.dongBoqKey === lineA && r.vatTuId === cement);
    expect(row).toMatchObject({ nhuCau: '280.0000', daDeXuat: '280.0000', conDuocDeXuat: '0.0000' });
    // Dòng BOQ của dự án khác không gắn được vào đề xuất.
    await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-11-16', dong: [{ vatTuId: cement, soLuong: '1', dongBoqKey: '11111111-1111-4111-8111-111111111111' }] }, 400);
  });
});
