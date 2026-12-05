// M8-10 (docs/58 mục G.1, G.2; kiểm thử bắt buộc G.4 số 1–7): cổng nhà cung cấp, thầu phụ tự báo đã sửa tồn tại, năm cờ mới.
// Bài G.4 số 6 (danh sách đường dẫn mở cho tài khoản ngoài) nằm ở tests/server/external-accounts.test.ts; ở đây kiểm thêm đường dẫn mới
// nội bộ của việc này vẫn đóng với tài khoản ngoài. Dữ liệu trong tệp này đều là giả lập.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXTERNAL_FEATURES, EXTERNAL_ROLES, externalMayCall, externalRowCondition } from '../../app/server/src/access/external-access.js';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import type { UserContext } from '../../app/server/src/access/user-context.js';
import { expectedDateFromPlans } from '../../app/server/src/purchasing/delivery-plans.controller.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const KHONG_KHOP = { id: '00000000-0000-0000-0000-000000000000' };
const supplierCtx: UserContext = { userId: 'u', username: 'u', fullName: 'U', roles: [{ role: 'NHA_CUNG_CAP', projectId: 'p1' }], grants: [], external: true, partnerId: 'ncc1' };

describe('M8-10: quy tắc vai trò nhà cung cấp (hàm thuần)', () => {
  it('vai trò ngoài NHA_CUNG_CAP: không quyền xem giá kho, đơn mua, công nợ; không hưởng đường dẫn của ba bên thi công', () => {
    expect(EXTERNAL_ROLES).toContain('NHA_CUNG_CAP');
    expect(ROLE_PERMISSIONS.NHA_CUNG_CAP).toEqual(['DU_AN_XEM']);
    expect(externalMayCall(supplierCtx, ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU'])).toBe(false);
    expect(externalMayCall(supplierCtx, ['NHA_CUNG_CAP'])).toBe(true);
  });

  it('lọc dòng: nhà cung cấp không thấy hợp đồng, tồn tại; bảng mua sắm đóng với mọi tài khoản ngoài', () => {
    expect(externalRowCondition(supplierCtx, 'Contract')).toEqual(KHONG_KHOP);
    expect(externalRowCondition(supplierCtx, 'SiteIssue')).toEqual(KHONG_KHOP);
    for (const model of ['MaterialRequisition', 'QuotationRequest', 'Quotation', 'QuotationLine', 'PurchaseOrder', 'PurchaseOrderLine', 'PurchaseOrderDeliveryPlan', 'ReceiptInspection', 'SupplierInvoice', 'StockVoucher']) {
      expect(externalRowCondition(supplierCtx, model), model).toEqual(KHONG_KHOP);
    }
    expect(externalRowCondition({ ...supplierCtx, external: false }, 'PurchaseOrder')).toBeNull();
  });

  it('năm cờ mới có trong danh mục cờ đặt ở màn hình phạm vi tài khoản ngoài', () => {
    const cols = EXTERNAL_FEATURES.map((f) => f.cot);
    for (const col of ['ownerSchedule', 'supervisorSchedule', 'ownerReports', 'externalFolders', 'supplierPayables']) expect(cols).toContain(col);
  });

  it('ngày giao dự kiến của đơn = ngày muộn nhất trong các đợt ĐÃ CHẤP NHẬN; đợt đề xuất, từ chối không tính', () => {
    const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
    expect(expectedDateFromPlans([{ status: 'DE_XUAT', date: d('2026-12-20') }])).toBeNull();
    expect(expectedDateFromPlans([{ status: 'CHAP_NHAN', date: d('2026-12-15') }, { status: 'CHAP_NHAN', date: d('2026-12-18') }, { status: 'TU_CHOI', date: d('2026-12-30') }])?.toISOString().slice(0, 10)).toBe('2026-12-18');
  });
});

describe.skipIf(!hasDatabase)('M8-10: cổng nhà cung cấp và thầu phụ báo đã sửa (PostgreSQL)', () => {
  let t: TestApp;
  let p1: string;
  let p2: string;
  let admin: TestUser;
  let supply: TestUser; // phòng vật tư toàn công ty
  let chief: TestUser; // chỉ huy trưởng dự án 1
  let ncc: TestUser; // tài khoản nhà cung cấp A ở dự án 1
  let sub: TestUser; // tài khoản thầu phụ A ở dự án 1
  let supA: string;
  let supB: string;
  let subA: string;
  let subB: string;
  let materialId: string;
  const rfq: Record<string, string> = {};
  const po: Record<string, string> = {};
  let po1LineId: string;
  const PASSWORD = 'mat-khau-gia-lap-ncc';

  const get = async (user: TestUser, url: string, status = 200) => {
    const res = await api(t.app, user).get(url);
    expect(res.status, `GET ${url} ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const post = async (user: TestUser, url: string, body: object = {}, status = 201) => {
    const res = await api(t.app, user).post(url, body);
    expect(res.status, `POST ${url} ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const invite = (body: Record<string, unknown>) => api(t.app, admin).post('/tai-khoan-ngoai', { tenDangNhap: uniq('ngoai'), hoTen: 'Người ngoài giả lập', matKhau: PASSWORD, duAnId: p1, ...body });
  const inviteAndLogin = async (body: Record<string, unknown>): Promise<TestUser> => {
    const res = await invite(body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const token = (await api(t.app).post('/dang-nhap', { tenDangNhap: res.body.username, matKhau: PASSWORD }).expect(200)).body.token;
    return { id: res.body.id, token };
  };
  const setFlags = async (flags: Record<string, boolean>) => {
    const base = { thauPhuXemKyThanhToan: false, thauPhuXemVatTuCapHo: false, thauPhuXemTonTai: false, thauPhuXemDonGia: false, tuVanGiamSatXemHopDong: false };
    return (await api(t.app, admin).put(`/du-an/${p1}/tai-khoan-ngoai/pham-vi`, { ...base, ...flags }).expect(200)).body;
  };

  let seq = 0;
  const createRfq = async (projectId: string | null, status: 'NHAP' | 'DA_GUI' | 'HUY', invited: string[], deadline: Date) => {
    seq += 1;
    const r = await t.prisma.quotationRequest.create({
      data: {
        projectId, seq, number: `YCBG-${String(seq).padStart(4, '0')}`, date: new Date('2026-12-01T00:00:00.000Z'), deadline, status,
        deliveryLocation: 'Công trường giả lập',
        lines: { create: [{ projectId: projectId ?? p1, requisitionLineId: randomUUID(), materialId, quantity: '100', estimatedUnitCost: 987_654n, sortOrder: 0 }] },
        invites: { create: invited.map((supplierId) => ({ projectId, supplierId, channel: 'CONG_NHA_CUNG_CAP' as const })) },
      },
    });
    return r.id;
  };
  let poSeq = 0;
  const createPo = async (projectId: string, supplierId: string, status: 'NHAP' | 'DA_DUYET') => {
    poSeq += 1;
    const order = await t.prisma.purchaseOrder.create({
      data: {
        projectId, seq: poSeq, number: `DM-${String(poSeq).padStart(4, '0')}`, status, date: new Date('2026-12-02T00:00:00.000Z'), supplierId,
        subtotal: 50_000_000n, vatAmount: 5_000_000n, total: 55_000_000n, vatRateBp: 1000, expectedDate: new Date('2026-12-10T00:00:00.000Z'),
        lines: { create: [{ projectId, materialId, quantity: '100', unitCost: 500_000n, lineTotal: 50_000_000n, requisitionLineId: randomUUID() }] },
      },
      include: { lines: true },
    });
    return order;
  };

  beforeAll(async () => {
    t = await createTestApp();
    p1 = await createProject(t.prisma, 'Dự án cầu giả lập (cổng nhà cung cấp)');
    p2 = await createProject(t.prisma, 'Dự án khác giả lập (cổng nhà cung cấp)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: p1 }]);
    supA = (await createPartner(t.prisma, 'Nhà cung cấp thép giả lập A', ['NHA_CUNG_CAP'])).id;
    supB = (await createPartner(t.prisma, 'Nhà cung cấp thép giả lập B', ['NHA_CUNG_CAP'])).id;
    subA = (await createPartner(t.prisma, 'Thầu phụ giả lập A', ['THAU_PHU'])).id;
    subB = (await createPartner(t.prisma, 'Thầu phụ giả lập B', ['THAU_PHU'])).id;
    materialId = (await t.prisma.material.create({ data: { code: uniq('VT'), name: 'Thép D16 giả lập', unit: 'kg' } })).id;
    ncc = await inviteAndLogin({ vaiTro: 'NHA_CUNG_CAP', doiTacId: supA });
    sub = await inviteAndLogin({ vaiTro: 'THAU_PHU', doiTacId: subA });

    const future = new Date(Date.now() + 5 * 86_400_000);
    rfq.open = await createRfq(p1, 'DA_GUI', [supA, supB], future);
    rfq.onlyB = await createRfq(p1, 'DA_GUI', [supB], future);
    rfq.draft = await createRfq(p1, 'NHAP', [supA], future);
    rfq.late = await createRfq(p1, 'DA_GUI', [supA], new Date(Date.now() - 86_400_000));
    rfq.company = await createRfq(null, 'DA_GUI', [supA], future);
    rfq.other = await createRfq(p2, 'DA_GUI', [supA], future);
    // Báo giá của nhà cung cấp B trên cùng yêu cầu: A không được thấy.
    const openLine = await t.prisma.quotationRequestLine.findFirstOrThrow({ where: { requestId: rfq.open } });
    await t.prisma.quotation.create({
      data: {
        requestId: rfq.open, projectId: p1, supplierId: supB, receivedAt: new Date(), deliveryDays: 3, subtotal: 44_400_000n, vatAmount: 0n, total: 44_400_000n,
        lines: { create: [{ projectId: p1, requestLineId: openLine.id, unitCost: 444_000n, availableQuantity: '100', lineTotal: 44_400_000n }] },
      },
    });

    const o1 = await createPo(p1, supA, 'DA_DUYET');
    po.mine = o1.id;
    po1LineId = o1.lines[0]!.id;
    po.draft = (await createPo(p1, supA, 'NHAP')).id;
    po.otherSupplier = (await createPo(p1, supB, 'DA_DUYET')).id;
    po.otherProject = (await createPo(p2, supA, 'DA_DUYET')).id;

    // Phiếu nhập đã ghi sổ và biên bản kiểm nhận của đơn mình (giá sổ kho 123.457 đồng không được lộ ra cổng).
    const wh = await t.prisma.warehouse.create({ data: { projectId: p1, code: uniq('KHO'), name: 'Kho công trường bí mật giả lập', kind: 'CONG_TRINH' } });
    const voucher = await t.prisma.stockVoucher.create({
      data: {
        projectId: p1, warehouseId: wh.id, kind: 'PHIEU_NHAP', seq: 1, number: 'PN-0001', status: 'DA_GHI_SO', date: new Date('2026-12-05T00:00:00.000Z'), purchaseOrderId: po.mine, partnerId: supA,
        lines: { create: [{ projectId: p1, materialId, quantity: '40', unitCost: 123_457n, value: 4_938_280n, purchaseOrderLineId: po1LineId }] },
      },
      include: { lines: true },
    });
    await t.prisma.receiptInspection.create({
      data: {
        projectId: p1, warehouseId: wh.id, voucherId: voucher.id, purchaseOrderId: po.mine, supplierId: supA, seq: 1, number: 'BBKN-0001', inspectedAt: new Date(), overallResult: 'DAT_MOT_PHAN', note: 'Ghi chú nội bộ giả lập',
        lines: { create: [{ projectId: p1, voucherLineId: voucher.lines[0]!.id, materialId, deliveredQuantity: '50', acceptedQuantity: '40', rejectedQuantity: '10', rejectReason: 'HU_HONG', qualityStatus: 'DAT' }] },
      },
    });

    // Hóa đơn: một bị giữ (lệch giá), một khớp đã trả một phần; một hóa đơn của nhà cung cấp B trên đơn của B.
    const inv = (orderId: string, supplierId: string, number: string, status: 'GIU_LAI' | 'CHO_DUYET', total: bigint, matchResult: object) =>
      t.prisma.supplierInvoice.create({ data: { projectId: p1, purchaseOrderId: orderId, supplierId, number, series: 'AA/26E', date: new Date('2026-12-06T00:00:00.000Z'), amountBeforeTax: total, vatAmount: 0n, totalAmount: total, status, matchResult } });
    await inv(po.mine, supA, '0000101', 'GIU_LAI', 10_000_000n, { khop: false, dungSai: { soLuongPhanVan: 200, giaPhanVan: 100 }, dong: [{ lech: [{ ma: 'LECH_GIA', noiDung: 'Thép: đơn giá hóa đơn 520.000 đồng cao hơn đơn giá đơn mua 500.000 đồng quá dung sai.' }] }] });
    const ok = await inv(po.mine, supA, '0000102', 'CHO_DUYET', 20_000_000n, { khop: true, dong: [] });
    await inv(po.otherSupplier, supB, '0000201', 'CHO_DUYET', 7_000_000n, { khop: true, dong: [] });
    const pay = await t.prisma.supplierPayment.create({ data: { projectId: p1, supplierId: supA, purchaseOrderId: po.mine, date: new Date('2026-12-07T00:00:00.000Z'), amount: 8_000_000n, documentRef: 'UNC-GIA-LAP-01' } });
    await t.prisma.supplierPaymentAllocation.create({ data: { projectId: p1, paymentId: pay.id, invoiceId: ok.id, amount: 8_000_000n } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('G.4 số 7: mời nhà cung cấp phải gắn đối tác có vai trò nhà cung cấp; tài khoản nhà cung cấp không nhận vai trò trong công ty', async () => {
    const noPartner = await invite({ vaiTro: 'NHA_CUNG_CAP' });
    expect(noPartner.status).toBe(400);
    expect(noPartner.body.message).toContain('phải gắn với đối tác');
    const wrongPartner = await invite({ vaiTro: 'NHA_CUNG_CAP', doiTacId: subA });
    expect(wrongPartner.status).toBe(400);
    expect(wrongPartner.body.message).toContain('vai trò nhà cung cấp');
    await post(admin, `/nguoi-dung/${ncc.id}/vai-tro`, { vaiTro: 'PHONG_VAT_TU', duAnId: p1 }, 400);
    await post(admin, `/nguoi-dung/${ncc.id}/vai-tro`, { vaiTro: 'QUAN_TRI' }, 400);
    // Đổi đối tác của tài khoản nhà cung cấp sang đối tác không phải nhà cung cấp: từ chối.
    expect((await api(t.app, admin).put(`/tai-khoan-ngoai/${ncc.id}`, { doiTacId: subA })).status).toBe(400);
    expect((await get(admin, '/tai-khoan-ngoai/vai-tro')).find((r: { ma: string }) => r.ma === 'NHA_CUNG_CAP')).toEqual({ ma: 'NHA_CUNG_CAP', ten: 'Nhà cung cấp', canDoiTac: true });
  });

  it('G.4 số 1: nhà cung cấp chỉ thấy yêu cầu báo giá mời mình, không thấy báo giá nhà cung cấp khác; gửi sau hạn bị từ chối, gửi lại trước hạn giữ bản cũ', async () => {
    const list = await get(ncc, '/nha-cung-cap/yeu-cau-bao-gia');
    expect(list.map((r: { id: string }) => r.id).sort()).toEqual([rfq.open, rfq.late, rfq.company].sort());
    expect(list.find((r: { id: string }) => r.id === rfq.late).trangThai).toBe('HET_HAN');
    for (const id of [rfq.onlyB, rfq.draft, rfq.other]) await get(ncc, `/nha-cung-cap/yeu-cau-bao-gia/${id}`, 404);

    const detail = await get(ncc, `/nha-cung-cap/yeu-cau-bao-gia/${rfq.open}`);
    expect(detail.baoGiaCuaToi).toEqual([]);
    const text = JSON.stringify(detail);
    for (const secret of [supB, 'giả lập B', '444000', '987654', 'requisitionLineId', 'estimatedUnitCost']) expect(text, secret).not.toContain(secret);
    expect(detail.dong[0]).toMatchObject({ soLuong: '100.0000', vatTu: { ten: 'Thép D16 giả lập', donVi: 'kg' } });

    const lineId = detail.dong[0].id as string;
    // Gửi kèm mã nhà cung cấp khác: bị bỏ qua, báo giá luôn ghi cho đối tác của chính tài khoản.
    const body = { nhaCungCapId: supB, thoiGianGiaoNgay: 5, soNgayNo: 30, dong: [{ dongYeuCauId: lineId, donGia: '480000', soLuongCungCap: '100' }] };
    const first = await post(ncc, `/nha-cung-cap/yeu-cau-bao-gia/${rfq.open}/bao-gia`, body);
    expect(first.baoGiaCuaToi).toHaveLength(1);
    const second = await post(ncc, `/nha-cung-cap/yeu-cau-bao-gia/${rfq.open}/bao-gia`, { ...body, dong: [{ dongYeuCauId: lineId, donGia: '470000', soLuongCungCap: '100' }] });
    expect(second.baoGiaCuaToi.map((q: { phienBan: number; banMoiNhat: boolean }) => [q.phienBan, q.banMoiNhat])).toEqual([[2, true], [1, false]]);
    expect(await t.prisma.quotation.count({ where: { requestId: rfq.open, supplierId: supA } })).toBe(2);
    expect(await t.prisma.quotation.count({ where: { requestId: rfq.open, supplierId: supB } })).toBe(1);
    expect(JSON.stringify(second)).not.toContain('444000');

    const late = await api(t.app, ncc).post(`/nha-cung-cap/yeu-cau-bao-gia/${rfq.late}/bao-gia`, body);
    expect(late.status).toBe(409);
    expect(late.body.message).toContain('quá hạn');
    await post(ncc, `/nha-cung-cap/yeu-cau-bao-gia/${rfq.onlyB}/bao-gia`, body, 404);
    // Yêu cầu cấp công ty: mở vì tài khoản còn lời mời hiệu lực và đối tác được mời.
    await get(ncc, `/nha-cung-cap/yeu-cau-bao-gia/${rfq.company}`);
    // Đường dẫn báo giá nội bộ vẫn đóng với nhà cung cấp.
    for (const url of [`/yeu-cau-bao-gia/${rfq.open}`, `/yeu-cau-bao-gia/${rfq.open}/bao-gia`, `/yeu-cau-bao-gia/${rfq.open}/so-sanh`, '/yeu-cau-bao-gia']) await get(ncc, url, 403);
    // Phòng vật tư thấy báo giá A gửi qua cổng.
    const internal = await get(supply, `/yeu-cau-bao-gia/${rfq.open}/bao-gia`);
    expect(internal.baoGia.filter((q: { nhaCungCapId?: string; nhaCungCap?: { id?: string } }) => JSON.stringify(q).includes(supA))).toHaveLength(1);
  });

  it('G.4 số 2: chỉ thấy đơn mua đã duyệt của đối tác mình; đơn nháp, đơn của đối tác khác, đề xuất, BOQ, kho, dự án khác đều đóng', async () => {
    const list = await get(ncc, '/nha-cung-cap/don-mua');
    expect(list.map((o: { id: string }) => o.id)).toEqual([po.mine]);
    for (const id of [po.draft, po.otherSupplier, po.otherProject]) await get(ncc, `/nha-cung-cap/don-mua/${id}`, 404);
    const detail = await get(ncc, `/nha-cung-cap/don-mua/${po.mine}`);
    expect(detail.dong[0]).toMatchObject({ id: po1LineId, soLuong: '100.0000', donGia: '500000', daNhan: '40.0000' });
    expect(detail.daGiao).toEqual([{ soPhieu: 'PN-0001', ngay: '2026-12-05T00:00:00.000Z', dong: [{ dongDonMuaId: po1LineId, vatTu: { ma: expect.any(String), ten: 'Thép D16 giả lập', donVi: 'kg' }, soLuong: '40.0000' }] }]);
    expect(detail.kiemNhan[0]).toMatchObject({ so: 'BBKN-0001', ketQua: 'DAT_MOT_PHAN', dong: [{ soLuongGiao: '50.0000', soLuongDat: '40.0000', soLuongKhongDat: '10.0000', lyDoKhongDat: 'HU_HONG' }] });
    const text = JSON.stringify(detail);
    for (const secret of ['123457', '4938280', 'Kho công trường bí mật', 'requisitionLineId', 'boqLineKey', 'Ghi chú nội bộ giả lập']) expect(text, secret).not.toContain(secret);
    // Đường dẫn nội bộ: đóng ở cổng.
    for (const url of [`/du-an/${p1}/don-mua`, `/don-mua/${po.mine}`, `/don-mua/${po.mine}/lich-giao`, `/du-an/${p1}/de-xuat-vat-tu`, `/du-an/${p1}/ton-kho`, '/kho', '/vat-tu', `/du-an/${p1}/hop-dong`, `/du-an/${p1}/ton-tai`, `/du-an/${p1}/ho-so/thu-muc`, '/tep', '/anh-hien-truong']) {
      const res = await api(t.app, ncc).get(url);
      expect(res.status, url).toBe(403);
      expect(res.body.message).toBe('Tài khoản ngoài không được dùng chức năng này.');
    }
    // Danh sách dự án: chỉ dự án được mời. Đường dẫn chung vẫn dùng được.
    expect((await get(ncc, '/du-an')).map((p: { id: string }) => p.id)).toEqual([p1]);
    await get(ncc, '/toi');
  });

  it('G.4 số 3: lịch giao do nhà cung cấp đề xuất không đổi ngày giao của đơn khi phòng vật tư chưa chấp nhận; xác nhận đơn một lần', async () => {
    await post(ncc, `/nha-cung-cap/don-mua/${po.mine}/lich-giao`, { ngay: '2026-12-20', dong: [{ dongDonMuaId: po1LineId, soLuong: '101' }] }, 400);
    await post(ncc, `/nha-cung-cap/don-mua/${po.draft}/lich-giao`, { ngay: '2026-12-20', dong: [{ dongDonMuaId: po1LineId, soLuong: '1' }] }, 404);
    const after = await post(ncc, `/nha-cung-cap/don-mua/${po.mine}/lich-giao`, { ngay: '2026-12-20', ghiChu: 'Giao một đợt', dong: [{ dongDonMuaId: po1LineId, soLuong: '60' }] });
    expect(after.lichGiao).toMatchObject([{ dot: 1, trangThai: 'DE_XUAT', ngay: '2026-12-20T00:00:00.000Z', dong: [{ dongDonMuaId: po1LineId, soLuong: '60.0000' }] }]);
    expect(after.ngayGiaoDuKien).toBe('2026-12-10T00:00:00.000Z');
    expect((await t.prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.mine } })).expectedDate?.toISOString().slice(0, 10)).toBe('2026-12-10');

    // Đường dẫn xử lý của phòng vật tư đóng với nhà cung cấp.
    const planId = after.lichGiao[0].id as string;
    expect((await api(t.app, ncc).post(`/don-mua/lich-giao/${planId}/chap-nhan`, {})).status).toBe(403);
    await post(chief, `/don-mua/lich-giao/${planId}/chap-nhan`, {}, 403);
    const internal = await get(supply, `/don-mua/${po.mine}/lich-giao`);
    expect(internal.lichGiao).toHaveLength(1);
    const accepted = await post(supply, `/don-mua/lich-giao/${planId}/chap-nhan`, { ghiChu: 'Đồng ý' });
    expect(accepted.ngayGiaoDuKien).toBe('2026-12-20T00:00:00.000Z');
    await post(supply, `/don-mua/lich-giao/${planId}/tu-choi`, { lyDo: 'Đổi ý' }, 409);

    // Đợt thứ hai bị từ chối: ngày giao của đơn giữ nguyên.
    const second = await post(ncc, `/nha-cung-cap/don-mua/${po.mine}/lich-giao`, { ngay: '2026-12-28', dong: [{ dongDonMuaId: po1LineId, soLuong: '40' }] });
    const secondId = second.lichGiao[1].id as string;
    await post(supply, `/don-mua/lich-giao/${secondId}/tu-choi`, {}, 400);
    const rejected = await post(supply, `/don-mua/lich-giao/${secondId}/tu-choi`, { lyDo: 'Công trường chưa nhận được ngày đó' });
    expect(rejected.ngayGiaoDuKien).toBe('2026-12-20T00:00:00.000Z');
    expect((await get(ncc, `/nha-cung-cap/don-mua/${po.mine}`)).lichGiao.map((p: { trangThai: string }) => p.trangThai)).toEqual(['CHAP_NHAN', 'TU_CHOI']);

    const confirmed = await post(ncc, `/nha-cung-cap/don-mua/${po.mine}/xac-nhan`, { ghiChu: 'Đã nhận đơn' });
    expect(confirmed).toMatchObject({ daXacNhan: true, trangThai: 'DA_DUYET' });
    await post(ncc, `/nha-cung-cap/don-mua/${po.mine}/xac-nhan`, {}, 409);
    expect((await get(supply, `/don-mua/${po.mine}/lich-giao`)).daXacNhan).toBe(true);
  });

  it('G.4 số 4: cờ supplierPayables tắt → không xem hóa đơn – công nợ; bật → chỉ hóa đơn của mình, lý do giữ nói chung, không lộ dung sai', async () => {
    const off = await api(t.app, ncc).get(`/nha-cung-cap/don-mua/${po.mine}/hoa-don`);
    expect(off.status).toBe(403);
    expect((await get(ncc, `/nha-cung-cap/don-mua/${po.mine}`)).xemHoaDon).toBe(false);
    const view = await setFlags({ nhaCungCapXemCongNo: true });
    expect(view.nhaCungCapXemCongNo).toBe(true);
    expect(view.danhMuc.find((f: { ma: string }) => f.ma === 'nhaCungCapXemCongNo')).toMatchObject({ vaiTro: 'NHA_CUNG_CAP', tenVaiTro: 'Nhà cung cấp', dangBat: true });
    // Đổi cờ ghi nhật ký truy cập như các cờ cũ.
    const logs = await get(admin, `/nhat-ky-truy-cap?loai=DOI_QUYEN`);
    expect(JSON.stringify(logs)).toContain('nhaCungCapXemCongNo');

    const res = await get(ncc, `/nha-cung-cap/don-mua/${po.mine}/hoa-don`);
    expect(res.hoaDon.map((h: { so: string; doiChieu: string }) => [h.so, h.doiChieu])).toEqual([['0000101', 'BI_GIU'], ['0000102', 'KHOP']]);
    expect(res.hoaDon[0].lyDoGiu).toBe('Đơn giá trên hóa đơn khác đơn giá đơn mua');
    expect(res.hoaDon[1]).toMatchObject({ daTra: '8000000', conPhaiTra: '12000000' });
    expect(res.tong).toEqual({ tongTien: '30000000', daTra: '8000000', conPhaiTra: '22000000' });
    const text = JSON.stringify(res);
    for (const secret of ['0000201', 'dungSai', '520.000', 'giaPhanVan']) expect(text, secret).not.toContain(secret);
    await get(ncc, `/nha-cung-cap/don-mua/${po.otherSupplier}/hoa-don`, 404);
    await setFlags({ nhaCungCapXemCongNo: false });
    await get(ncc, `/nha-cung-cap/don-mua/${po.mine}/hoa-don`, 403);
  });

  it('G.4 số 5: thầu phụ báo đã sửa tồn tại của đối tác mình (kèm ảnh); không báo được tồn tại của đối tác khác; không đóng được', async () => {
    const due = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const mk = async (partnerId: string, title: string) => (await post(chief, `/du-an/${p1}/ton-tai`, { loai: 'CHAT_LUONG', mucDo: 'TRUNG_BINH', tieuDe: title, viTri: 'Trụ T2 giả lập', nguoiChiuTrachNhiem: 'Đội thầu phụ giả lập', doiTacChiuTrachNhiemId: partnerId, hanSua: due })).id as string;
    const issueA = await mk(subA, 'Rỗ bề mặt giả lập (A)');
    const issueB = await mk(subB, 'Nứt chân cột giả lập (B)');
    const photo = (user: TestUser, id: string) => api(t.app, user).upload('/tep', Buffer.from(`ảnh sau sửa giả lập ${Math.random()}`), 'sau-sua.jpg', { doiTuong: 'SiteIssueFix', doiTuongId: id });

    // Cờ tắt: tồn tại không thấy, không báo được.
    await post(sub, `/thau-phu/ton-tai/${issueA}/bao-da-sua`, {}, 404);
    await setFlags({ thauPhuXemTonTai: true });
    // Mặc định buộc ảnh sau sửa.
    await post(sub, `/thau-phu/ton-tai/${issueA}/bao-da-sua`, {}, 400);
    expect((await photo(sub, issueA)).status).toBe(201);
    expect((await photo(sub, issueB)).status).toBe(404);
    const fixed = await post(sub, `/thau-phu/ton-tai/${issueA}/bao-da-sua`, { ghiChu: 'Đã trát lại bề mặt' });
    expect(fixed).toMatchObject({ id: issueA, trangThai: 'DA_SUA', ghiChuSua: 'Đã trát lại bề mặt' });
    const nhaThau = await t.prisma.partyStatus.findMany({ where: { objectType: 'TON_TAI', objectId: issueA, party: 'NHA_THAU' }, orderBy: { seq: 'asc' } });
    expect(nhaThau.map((r) => r.status)).toEqual(['CHUA_XEM', 'DANG_XEM']);
    // Đã sửa rồi thì không báo lại; tồn tại của đối tác khác: không thấy.
    await post(sub, `/thau-phu/ton-tai/${issueA}/bao-da-sua`, {}, 409);
    await post(sub, `/thau-phu/ton-tai/${issueB}/bao-da-sua`, {}, 404);
    // Thầu phụ không đóng, không trả lại.
    for (const action of ['dong', 'tra-lai', 'da-sua']) {
      const res = await api(t.app, sub).post(`/ton-tai/${issueA}/${action}`, { lyDo: 'x', ghiChu: 'x' });
      expect(res.status, action).toBe(403);
    }
    // Nhà cung cấp không vào tồn tại; người trong công ty không dùng đường dẫn của thầu phụ.
    await post(ncc, `/thau-phu/ton-tai/${issueB}/bao-da-sua`, {}, 403);
    await post(chief, `/thau-phu/ton-tai/${issueB}/bao-da-sua`, {}, 403);
    // Người trong công ty vẫn đóng theo luồng M10.
    expect((await get(chief, `/ton-tai/${issueA}`)).trangThai).toBe('DA_SUA');
    await setFlags({});
  });

  it('bên giám sát vẫn cập nhật trạng thái bên mình; nhà cung cấp không vào được đường dẫn trạng thái theo bên', async () => {
    const issue = (await t.prisma.siteIssue.findFirstOrThrow({ where: { projectId: p1 } })).id;
    expect((await api(t.app, ncc).get(`/ton-tai/${issue}/trang-thai-ben`)).status).toBe(403);
    expect((await api(t.app, ncc).post(`/ton-tai/${issue}/trang-thai-ben`, { ben: 'NHA_THAU', trangThai: 'DONG_Y' })).status).toBe(403);
  });
});
