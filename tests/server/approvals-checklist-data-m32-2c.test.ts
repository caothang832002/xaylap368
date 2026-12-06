// M32-2c (docs/67 mục 3.1, 6.2; docs/51 ghi chú 9.25 điểm 6; IAM-02): số liệu đọc sẵn của mục việc kiểm có `lienKet` trong hộp duyệt theo
// nhánh — công nợ nhà cung cấp (M9-4), dư tạm ứng của hợp đồng, hóa đơn gắn chứng từ, bộ hồ sơ kỳ thanh toán (M4-3); che tiền theo quyền;
// chỉ người thuộc nhánh đang chờ gọi được API.
// Bảng hạn mức thật chỉ đặt cho loại "Hợp đồng thuê máy" (chưa phân hệ nào dùng) để không ảnh hưởng các tệp kiểm thử chạy song song.
// Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { UserContext } from '../../app/server/src/access/user-context.js';
import { decideApproval, submitApproval } from '../../app/server/src/approvals/approval-service.js';
import { checklistData, moneyLine, type ChecklistData } from '../../app/server/src/approvals/checklist-data.js';
import { loadPeriodDossier } from '../../app/server/src/payments/payment-dossier.controller.js';
import { periodOr404 } from '../../app/server/src/payments/payments.controller.js';
import type { ScopedPrisma } from '../../app/server/src/prisma/prisma.service.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const line = (data: ChecklistData, nhan: string) => data.dong.find((d) => d.nhan === nhan);

describe('M32-2c: hàm thuần dòng số liệu', () => {
  it('dòng tiền: có quyền thì số đồng dạng chuỗi (giữ đúng từng đồng), không quyền thì null', () => {
    expect(moneyLine('Dư tạm ứng', 900_000_000_000_001n, true)).toEqual({ nhan: 'Dư tạm ứng', tien: '900000000000001' });
    expect(moneyLine('Dư tạm ứng', 5n, false)).toEqual({ nhan: 'Dư tạm ứng', tien: null });
    expect(moneyLine('Quá hạn', 5n, true, true).canhBao).toBe(true);
  });
});

describe.skipIf(!hasDatabase)('M32-2c: số liệu đọc sẵn theo lienKet (PostgreSQL)', () => {
  const DOC = 'HOP_DONG_THUE_MAY' as const;
  let t: TestApp;
  let projectId: string;
  let otherProject: string;
  let admin: TestUser;
  let board: TestUser;
  let creator: TestUser;
  let dirA: TestUser; // nhánh A (giám đốc dự án): xem được tiền
  let chiefB: TestUser; // nhánh B (chỉ huy trưởng): không có quyền xem dòng tiền
  let outsider: TestUser; // giám đốc dự án của dự án khác
  let policyId: string | null = null;
  let contractId: string;
  let orderId: string;
  let invoiceApproved: string;
  let periodId: string;

  const ctx = (role: UserContext['roles'][number]['role'], userId = 'gia-lap'): UserContext => ({ userId, username: 'gia-lap', fullName: 'Người dùng giả lập', roles: [{ role, projectId }], grants: [] });
  const req = (docType: string, docId: string, extra: { contractId?: string | null } = {}) => ({ docType, docId, projectId, contractId: extra.contractId ?? null });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (số liệu đọc sẵn M32-2c)');
    otherProject = await createProject(t.prisma, 'Dự án giả lập khác (M32-2c)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    creator = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    dirA = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chiefB = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: otherProject }]);

    const supplier = await createPartner(t.prisma, 'Nhà cung cấp giả lập (M32-2c)', ['NHA_CUNG_CAP']);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (M32-2c)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập (M32-2c)', ['THANH_VIEN_LIEN_DANH'], true);
    // Đơn mua đã duyệt 22 triệu: hóa đơn 11 triệu đã duyệt trả, 5,5 triệu chờ duyệt, 3,3 triệu đã hủy.
    const order = await t.prisma.purchaseOrder.create({ data: { projectId, seq: 1, number: uniq('ĐM'), status: 'DA_DUYET', date: day('2026-11-01'), supplierId: supplier.id, subtotal: 20_000_000n, vatAmount: 2_000_000n, total: 22_000_000n } });
    orderId = order.id;
    const inv = (number: string, total: bigint, status: 'DA_DUYET' | 'CHO_DUYET' | 'HUY', date: string) =>
      t.prisma.supplierInvoice.create({ data: { projectId, purchaseOrderId: order.id, supplierId: supplier.id, number, series: 'K26', date: day(date), amountBeforeTax: (total * 10n) / 11n, vatAmount: total - (total * 10n) / 11n, totalAmount: total, status } });
    invoiceApproved = (await inv('0000101', 11_000_000n, 'DA_DUYET', '2026-11-05')).id;
    await inv('0000102', 5_500_000n, 'CHO_DUYET', '2026-11-10');
    await inv('0000103', 3_300_000n, 'HUY', '2026-11-11');
    // Hợp đồng nhận thầu: tạm ứng 150 triệu; đã cấp 100 triệu (duyệt) + 20 triệu chờ duyệt; đã thu hồi 30 triệu → dư 70 triệu.
    const contract = await t.prisma.contract.create({ data: { projectId, direction: 'NHAN_THAU', number: uniq('HĐ'), signedDate: day('2026-08-01'), partyAId: investor.id, partyBId: self.id, value: 1_000_000_000n } });
    contractId = contract.id;
    const adv = await t.prisma.advance.create({ data: { projectId, contractId, agreedAmount: 150_000_000n, recoveryMethod: 'NHAP_TAY' } });
    await t.prisma.advanceDisbursement.create({ data: { projectId, advanceId: adv.id, date: day('2026-08-10'), amount: 100_000_000n, document: 'UNC giả lập', status: 'DA_DUYET', createdById: admin.id } });
    await t.prisma.advanceDisbursement.create({ data: { projectId, advanceId: adv.id, date: day('2026-09-10'), amount: 20_000_000n, document: 'UNC giả lập 2', status: 'CHO_DUYET', createdById: admin.id } });
    await t.prisma.advanceRecovery.create({ data: { projectId, advanceId: adv.id, date: day('2026-10-01'), amount: 30_000_000n } });
    // Kỳ thanh toán 1 có hai hóa đơn bán ra (một đã hủy).
    periodId = (await t.prisma.paymentPeriod.create({ data: { projectId, contractId, periodNo: 1, fromDate: day('2026-09-01'), toDate: day('2026-09-30') } })).id;
    const outInv = (number: string, total: bigint, cancelled: boolean) =>
      t.prisma.invoice.create({ data: { projectId, contractId, direction: 'BAN_RA', number, series: '1C26TAA', date: day('2026-10-05'), partnerId: investor.id, amountBeforeTax: total, vatAmount: 0n, totalAmount: total, paymentPeriodId: periodId, ...(cancelled ? { cancelledAt: new Date(), cancelReason: 'Nhập sai (giả lập)' } : {}) } });
    await outInv('0000201', 200_000_000n, false);
    await outInv('0000202', 9_000_000n, true);
  });

  afterAll(async () => {
    if (policyId) await api(t.app, board).post(`/han-muc/${policyId}/het-hieu-luc`).send({ lyDo: 'Kết thúc bài kiểm thử' });
    await t?.close();
  });

  it('CONG_NO_NCC của đơn mua và hóa đơn nhà cung cấp: lấy đúng hàm công nợ M9-4; người không có quyền thì tiền bị che', async () => {
    const full = await checklistData(t.prisma, ctx('KE_TOAN_TRUONG'), req('DON_MUA', orderId), 'CONG_NO_NCC');
    expect(full.apDung).toBe(true);
    expect(line(full, 'Nhà cung cấp')?.chu).toBe('Nhà cung cấp giả lập (M32-2c)');
    expect(line(full, 'Hóa đơn được duyệt trả')?.tien).toBe('11000000');
    expect(line(full, 'Hóa đơn chờ duyệt trả')?.tien).toBe('5500000');
    expect(line(full, 'Còn phải trả')?.tien).toBe('11000000');
    expect(full.biChe).toBe(false);
    // So với API công nợ nhà cung cấp của dự án (cùng hàm gốc).
    const report = (await api(t.app, dirA).get(`/du-an/${projectId}/cong-no-nha-cung-cap`).expect(200)).body;
    expect(String(report.tong.conPhaiTra)).toBe(line(full, 'Còn phải trả')?.tien);
    // Hóa đơn nhà cung cấp chờ duyệt trả: cùng nhà cung cấp, cùng số.
    const viaInvoice = await checklistData(t.prisma, ctx('KE_TOAN_TRUONG'), req('HOA_DON_NCC_TRA', invoiceApproved), 'CONG_NO_NCC');
    expect(viaInvoice.dong).toEqual(full.dong);
    // Kỹ thuật hiện trường: không xem được tiền của đơn mua, không xem công nợ → mọi dòng tiền null, chữ vẫn hiện.
    const masked = await checklistData(t.prisma, ctx('KY_THUAT_HIEN_TRUONG'), req('DON_MUA', orderId), 'CONG_NO_NCC');
    expect(masked.biChe).toBe(true);
    expect(masked.dong.filter((d) => d.tien !== undefined).every((d) => d.tien === null)).toBe(true);
    expect(line(masked, 'Nhà cung cấp')?.chu).toBe('Nhà cung cấp giả lập (M32-2c)');
    // Kỳ thanh toán không gắn nhà cung cấp → không áp dụng.
    const na = await checklistData(t.prisma, ctx('KE_TOAN_TRUONG'), req('KY_THANH_TOAN', periodId), 'CONG_NO_NCC');
    expect(na.apDung).toBe(false);
    expect(na.ghiChu).toContain('không gắn nhà cung cấp');
  });

  it('HOA_DON: hóa đơn nhà cung cấp của đơn mua (đánh dấu hóa đơn đang duyệt, hủy không cộng); hóa đơn gắn kỳ thanh toán', async () => {
    const po = await checklistData(t.prisma, ctx('KE_TOAN_TRUONG'), req('HOA_DON_NCC_TRA', invoiceApproved), 'HOA_DON');
    const rows = po.dong.filter((d) => d.nhan.startsWith('Hóa đơn K26'));
    expect(rows.map((d) => d.nhan)).toEqual([
      'Hóa đơn K26-0000101 ngày 05/11/2026 (đã duyệt trả) — hóa đơn đang duyệt',
      'Hóa đơn K26-0000102 ngày 10/11/2026 (chờ duyệt trả)',
      'Hóa đơn K26-0000103 ngày 11/11/2026 (đã hủy)',
    ]);
    expect(line(po, 'Giá trị đơn mua (sau thuế)')?.tien).toBe('22000000');
    expect(line(po, 'Tổng hóa đơn còn hiệu lực')?.tien).toBe('16500000');
    const period = await checklistData(t.prisma, ctx('KE_TOAN_TRUONG'), req('KY_THANH_TOAN', periodId), 'HOA_DON');
    expect(period.dong.filter((d) => d.nhan.startsWith('Hóa đơn bán ra')).map((d) => d.nhan)).toEqual(['Hóa đơn bán ra 1C26TAA-0000201 ngày 05/10/2026']);
    expect(line(period, 'Tổng hóa đơn gắn kỳ')?.tien).toBe('200000000');
    // Chỉ huy trưởng không có quyền xem dòng tiền (DONG_TIEN_XEM) → tiền hóa đơn kỳ bị che.
    const masked = await checklistData(t.prisma, ctx('CHI_HUY_TRUONG'), req('KY_THANH_TOAN', periodId), 'HOA_DON');
    expect(line(masked, 'Tổng hóa đơn gắn kỳ')?.tien).toBeNull();
    expect((await checklistData(t.prisma, ctx('KE_TOAN_TRUONG'), req('HOP_DONG_THUE_MAY', 'X', { contractId }), 'HOA_DON')).apDung).toBe(false);
  });

  it('TAM_UNG_HOP_DONG: dư = đã cấp (đã duyệt) − đã thu hồi, lấy hợp đồng từ kỳ thanh toán hoặc từ phiên duyệt; không gắn hợp đồng thì không áp dụng', async () => {
    const data = await checklistData(t.prisma, ctx('KE_TOAN_TRUONG'), req('KY_THANH_TOAN', periodId), 'TAM_UNG_HOP_DONG');
    expect(line(data, 'Giá trị tạm ứng theo hợp đồng')?.tien).toBe('150000000');
    expect(line(data, 'Đã cấp (đã duyệt)')?.tien).toBe('100000000');
    expect(line(data, 'Đang chờ duyệt cấp')?.tien).toBe('20000000');
    expect(line(data, 'Đã thu hồi')?.tien).toBe('30000000');
    expect(line(data, 'Dư tạm ứng chưa thu hồi')).toEqual({ nhan: 'Dư tạm ứng chưa thu hồi', tien: '70000000', canhBao: true });
    // Cùng số với API tạm ứng của hợp đồng.
    const list = (await api(t.app, dirA).get(`/hop-dong/${contractId}/tam-ung`).expect(200)).body as { soDu: string }[];
    expect(String(list[0]!.soDu)).toBe('70000000');
    const viaRequest = await checklistData(t.prisma, ctx('KE_TOAN_TRUONG'), req('HOP_DONG_THUE_MAY', 'X', { contractId }), 'TAM_UNG_HOP_DONG');
    expect(viaRequest.dong).toEqual(data.dong);
    const none = await checklistData(t.prisma, ctx('KE_TOAN_TRUONG'), req('DON_MUA', orderId), 'TAM_UNG_HOP_DONG');
    expect(none.apDung).toBe(false);
    expect(none.dong).toEqual([]);
  });

  it('HO_SO_THANH_TOAN: đủ/thiếu đúng như trang bộ hồ sơ kỳ (M4-3), ghi CHUA-DOI-CHIEU; loại khác không áp dụng', async () => {
    const data = await checklistData(t.prisma, ctx('KE_TOAN_TRUONG'), req('KY_THANH_TOAN', periodId), 'HO_SO_THANH_TOAN');
    const db = t.prisma as unknown as ScopedPrisma;
    const dossier = await loadPeriodDossier(t.prisma, db, await periodOr404(db, periodId));
    expect(data.dong.filter((d) => d.nhan === 'Còn thiếu').map((d) => d.chu)).toEqual(dossier.thieu);
    expect(line(data, 'Tình trạng')?.chu).toContain(dossier.du ? 'Đủ' : `Thiếu ${dossier.thieu.length}/`);
    expect(data.ghiChu).toContain('CHUA-DOI-CHIEU');
    expect((await checklistData(t.prisma, ctx('KE_TOAN_TRUONG'), req('DON_MUA', orderId), 'HO_SO_THANH_TOAN')).apDung).toBe(false);
  });

  it('API: chỉ người thuộc nhánh đang chờ gọi được; tiền che theo quyền; mục lạ 404, mục không liên kết 400; nhánh đã duyệt thì không gọi được nữa', async () => {
    const hieuLucTu = new Date().toISOString().slice(0, 10);
    const nhanh = [
      { ma: 'A', ten: 'Giám đốc dự án', vaiTro: ['GIAM_DOC_DU_AN'], viecKiem: [{ ma: 'TU', noiDung: 'Dư tạm ứng', batBuoc: true, lienKet: 'TAM_UNG_HOP_DONG' }, { ma: 'KHAC', noiDung: 'Ghi chú khác', batBuoc: false }] },
      { ma: 'B', ten: 'Chỉ huy trưởng', vaiTro: ['CHI_HUY_TRUONG'], viecKiem: [{ ma: 'TU', noiDung: 'Dư tạm ứng', batBuoc: true, lienKet: 'TAM_UNG_HOP_DONG' }] },
    ];
    const draft = (await api(t.app, admin).post('/han-muc').send({ loai: DOC, hieuLucTu, soQuyetDinh: 'QĐ giả lập M32-2c', bac: [{ dieuKien: [], cap: [{ nhanh }] }] }).expect(201)).body;
    await api(t.app, admin).post(`/han-muc/${draft.id}/trinh`).send({}).expect(201);
    policyId = (await api(t.app, board).post(`/han-muc/${draft.id}/duyet`).send({}).expect(201)).body.id;
    const creatorCtx: UserContext = { userId: creator.id, username: 'gia-lap', fullName: 'Người dùng giả lập', roles: [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }], grants: [] };
    const r = (await submitApproval(t.prisma, t.prisma, creatorCtx, { docType: DOC, docId: uniq('HĐTM'), info: { projectId, contractId, amount: 12_000_000n, days: null, creatorId: creator.id, title: 'Hợp đồng thuê máy giả lập' } })).phien;
    expect(r.policyId).toBe(policyId);
    const url = (nhanhMa: string, viecKiem: string) => `/luong-duyet/phien/${r.id}/so-lieu?nhanh=${nhanhMa}&viecKiem=${viecKiem}`;

    const a = (await api(t.app, dirA).get(url('A', 'TU')).expect(200)).body;
    expect(a).toMatchObject({ phienId: r.id, nhanh: 'A', viecKiem: 'TU', lienKet: 'TAM_UNG_HOP_DONG', apDung: true, biChe: false });
    expect(a.dong.find((d: { nhan: string }) => d.nhan === 'Dư tạm ứng chưa thu hồi').tien).toBe('70000000');
    // Chỉ huy trưởng thuộc nhánh B nhưng không có quyền xem tiền của loại chứng từ và dòng tiền → bị che.
    const b = (await api(t.app, chiefB).get(url('B', 'TU')).expect(200)).body;
    expect(b.biChe).toBe(true);
    expect(b.dong.find((d: { nhan: string }) => d.nhan === 'Dư tạm ứng chưa thu hồi').tien).toBeNull();
    // Không thuộc nhánh đó / không thuộc nhánh nào / người trình → 403.
    await api(t.app, dirA).get(url('B', 'TU')).expect(403);
    await api(t.app, outsider).get(url('A', 'TU')).expect(403);
    await api(t.app, creator).get(url('A', 'TU')).expect(403);
    await api(t.app, dirA).get(url('A', 'LA')).expect(404);
    await api(t.app, dirA).get(url('A', 'KHAC')).expect(400);
    await api(t.app, dirA).get(`/luong-duyet/phien/${r.id}/so-lieu?nhanh=A`).expect(400);
    // Nhánh A duyệt xong → nhánh A không còn chờ, không gọi được nữa; nhánh B vẫn gọi được.
    const dirCtx: UserContext = { userId: dirA.id, username: 'gia-lap', fullName: 'Người dùng giả lập', roles: [{ role: 'GIAM_DOC_DU_AN', projectId }], grants: [] };
    await decideApproval(t.prisma, t.prisma, dirCtx, { requestId: r.id, decision: 'DUYET', comment: null, branch: 'A', checklist: [{ ma: 'TU', ketQua: 'DAT' }] });
    await api(t.app, dirA).get(url('A', 'TU')).expect(403);
    await api(t.app, chiefB).get(url('B', 'TU')).expect(200);
  });
});
