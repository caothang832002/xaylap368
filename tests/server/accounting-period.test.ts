// M15-3 (docs/51 mục M15.4; kiểm thử bắt buộc M15 số 5, 6; FIN-03): khóa kỳ quản trị theo tháng ở các phân hệ tiền, mở lại có quyền và
// lý do; nhập tệp số dư công nợ từ kế toán và đối chiếu theo đối tượng.
// Dữ liệu đều là giả lập. Kỳ quản trị là dữ liệu toàn công ty và các bài chạy song song trên cùng cơ sở dữ liệu, nên bài này chỉ dùng
// ngày ở năm 2001–2002 (không bài nào khác dùng), để khóa tháng không chặn nhầm bài khác và số dư công nợ không lẫn chứng từ của bài khác.
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { syncAccountingDocument } from '../../app/server/src/accounting/accounting-outbox.js';
import { parseBalanceCell, parseBalanceSheets, reconcileBalances } from '../../app/server/src/accounting/balance-reconcile-calc.js';
import { lockedPeriodMessage, monthEnded, parseMonth } from '../../app/server/src/accounting/management-period.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('M15-3: hàm thuần kỳ quản trị và đối chiếu', () => {
  it('M15-3 bài 5 (hàm thuần): ngày trong tháng khóa thì có câu báo tiếng Việt; tháng mở thì không; chỉ khóa được tháng đã qua', () => {
    const locked = new Set(['2002-05']);
    expect(lockedPeriodMessage(locked, [d('2002-06-01')], 'ghi')).toBeNull();
    expect(lockedPeriodMessage(locked, [d('2002-06-01'), d('2002-05-31')], 'chốt')).toBe(
      'Kỳ quản trị tháng 05/2002 đã khóa: không chốt chứng từ có ngày trong tháng đã khóa. Hãy lập chứng từ điều chỉnh có ngày trong kỳ đang mở, hoặc đề nghị kế toán trưởng mở lại kỳ.',
    );
    expect(parseMonth('2002-05')?.toISOString()).toBe('2002-05-01T00:00:00.000Z');
    expect([parseMonth('2002-13'), parseMonth('2002-5'), parseMonth('abc')]).toEqual([null, null, null]);
    expect(monthEnded(d('2026-10-01'), d('2026-11-01'))).toBe(true);
    expect(monthEnded(d('2026-11-01'), d('2026-11-29'))).toBe(false);
  });

  it('M15-3 bài 6 (hàm thuần): đọc tệp số dư — số nguyên đồng có dấu; lỗi ở một dòng thì không nhận dòng nào', () => {
    expect([parseBalanceCell(1_000_000), parseBalanceCell('-2.500.000'), parseBalanceCell('9007199254740993'), parseBalanceCell(1.5), parseBalanceCell('12a')]).toEqual([1_000_000n, -2_500_000n, 9_007_199_254_740_993n, null, null]);
    const sheet = { name: 'So du', rows: [['Số dư công nợ (giả lập)'], ['Mã đối tượng', 'Mã công trình', 'Số dư'], ['KH01', null, 600000], ['KH02', 'CT01', '-1000'], [null, null, null]] };
    expect(parseBalanceSheets([sheet])).toEqual({ dong: [{ rowNo: 3, partnerCode: 'KH01', projectCode: null, balance: 600_000n }, { rowNo: 4, partnerCode: 'KH02', projectCode: 'CT01', balance: -1000n }], loi: [] });
    const bad = { name: 'So du', rows: [['Mã đối tượng', 'Số dư'], ['KH01', 1], ['KH01', 2], ['', 3], ['KH03', 'x']] };
    expect(parseBalanceSheets([bad])).toEqual({ dong: [], loi: ['Dòng 3: đối tượng KH01 lặp lại (đã có ở dòng 2).', 'Dòng 4: thiếu mã đối tượng.', 'Dòng 5: số dư phải là số nguyên đồng (có thể âm).'] });
    expect(parseBalanceSheets([{ name: 'X', rows: [['A', 'B']] }]).loi[0]).toMatch(/không thấy dòng tiêu đề/);
  });

  it('M15-3 bài 6 (hàm thuần): ghép theo mã đã ánh xạ; dòng có mã công trình lấy phần của dự án đó; mã chưa ánh xạ và đối tác vắng trong tệp được báo', () => {
    const software = [
      { partnerId: 'pA', projectId: 'd1', balance: 600n },
      { partnerId: 'pB', projectId: 'd1', balance: 700n },
      { partnerId: 'pB', projectId: 'd2', balance: 300n },
      { partnerId: 'pC', projectId: 'd1', balance: 50n },
    ];
    const rows = reconcileBalances(
      [{ rowNo: 2, partnerCode: 'KA', projectCode: null, balance: 600n }, { rowNo: 3, partnerCode: 'KB', projectCode: null, balance: 300n }, { rowNo: 4, partnerCode: 'KB', projectCode: 'C1', balance: 700n }, { rowNo: 5, partnerCode: 'KX', projectCode: null, balance: 9n }],
      software,
      new Map([['KA', ['pA']], ['KB', ['pB']]]),
      new Map([['C1', 'd1']]),
      new Map([['pA', 'KA'], ['pB', 'KB']]),
    );
    expect(rows.map((r) => [r.maDoiTuong, r.maCongTrinh, r.soDuKeToan, r.soDuPhanMem, r.chenh])).toEqual([
      ['KB', 'C1', 700n, 700n, 0n],
      ['KA', null, 600n, 600n, 0n],
      ['KB', null, 300n, 300n, 0n],
      ['KX', null, 9n, 0n, -9n],
      [null, null, 0n, 50n, 50n],
    ]);
    expect(rows[3]!.ghiChu).toBe('Mã đối tượng KX chưa ánh xạ với đối tác nào.');
    expect(rows[4]!.ghiChu).toBe('Đối tác chưa ánh xạ mã đối tượng bên kế toán.');
  });
});

describe.skipIf(!hasDatabase)('M15-3: kỳ quản trị và đối chiếu công nợ qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let chiefAccountant: TestUser;
  let accountant: TestUser;
  let director: TestUser;
  let keeper: TestUser;
  let board: TestUser;
  let mainId: string;
  let selfId: string;

  const call = async (method: 'post' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user).post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (kỳ quản trị)');
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    const editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (M15-3)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập, M15-3)', ['THANH_VIEN_LIEN_DANH'], true);
    selfId = self.id;
    const main = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so: uniq('HĐ-KQT'), ngayKy: '2001-01-05', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000', phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }] });
    mainId = main.id;
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2001-01-05' });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M15-3 bài 5: khóa tháng thì ghi thu chi, ghi sổ phiếu kho, chốt kỳ thanh toán, ghi tay sổ chi phí đều bị từ chối bằng tiếng Việt; mở lại cần quyền và lý do', async () => {
    // Chỉ kế toán trưởng khóa; tháng chưa kết thúc không khóa được.
    await post(accountant, '/ke-toan/ky-quan-tri/2002-05/khoa', undefined, 403);
    await post(chiefAccountant, '/ke-toan/ky-quan-tri/2999-01/khoa', undefined, 400);
    expect(await post(chiefAccountant, '/ke-toan/ky-quan-tri/2002-05/khoa')).toMatchObject({ thang: '2002-05', trangThai: 'KHOA', nguoiKhoaId: chiefAccountant.id });
    await post(chiefAccountant, '/ke-toan/ky-quan-tri/2002-05/khoa', undefined, 409);
    const calendar = await get(accountant, '/ke-toan/ky-quan-tri?nam=2002');
    expect(calendar.thang).toHaveLength(12);
    expect(calendar.thang.filter((m: { trangThai: string }) => m.trangThai === 'KHOA').map((m: { thang: string }) => m.thang)).toEqual(['2002-05']);

    const lockedText = /^Kỳ quản trị tháng 05\/2002 đã khóa: không .* chứng từ có ngày trong tháng đã khóa\./;
    // M5: thu chi.
    const cash = await post(accountant, `/hop-dong/${mainId}/thu-chi`, { ngay: '2002-05-10', soTien: '1000000', chungTu: uniq('PT') }, 409);
    expect(cash.message).toMatch(lockedText);
    expect(cash.kyQuanTriKhoa).toEqual(['2002-05']);
    // Ngày trong tháng mở vẫn ghi được.
    const okCash = await post(accountant, `/hop-dong/${mainId}/thu-chi`, { ngay: '2002-06-03', soTien: '1000000', chungTu: uniq('PT') });
    // M12: ghi tay sổ chi phí.
    const code = await t.prisma.costCode.findFirstOrThrow({ where: { active: true }, orderBy: { sortOrder: 'asc' } });
    const cost = await post(accountant, `/du-an/${projectId}/chi-phi/so`, { ngay: '2002-05-20', khoanMucId: code.id, soTien: '500000', chungTu: uniq('CT'), moTa: 'Chi phí giả lập trong tháng khóa' }, 409);
    expect(cost.message).toMatch(lockedText);
    // M9: ghi sổ phiếu kho.
    const warehouse = await t.prisma.warehouse.create({ data: { projectId, code: uniq('KHO'), name: 'Kho công trình giả lập (M15-3)', kind: 'CONG_TRINH' } });
    const material = await t.prisma.material.create({ data: { code: uniq('VT'), name: 'Cát vàng giả lập', unit: 'm3' } });
    const voucher = await t.prisma.stockVoucher.create({ data: { projectId, warehouseId: warehouse.id, kind: 'PHIEU_NHAP', seq: 1, number: uniq('PN'), date: d('2002-05-15'), lines: { create: [{ materialId: material.id, quantity: '10', unitCost: 300000n, sortOrder: 0 }] } } });
    const stock = await post(keeper, `/phieu-kho/${voucher.id}/ghi-so`, undefined, 409);
    expect(stock.message).toMatch(lockedText);
    expect((await t.prisma.stockVoucher.findUniqueOrThrow({ where: { id: voucher.id } })).status).toBe('NHAP');
    // M4: chốt kỳ thanh toán có ngày cuối kỳ trong tháng khóa.
    const period = await t.prisma.paymentPeriod.create({ data: { projectId, contractId: mainId, periodNo: 1, fromDate: d('2002-05-01'), toDate: d('2002-05-31'), status: 'DUOC_CHAP_NHAN' } });
    const close = await post(accountant, `/thanh-toan/ky/${period.id}/chot`, undefined, 409);
    expect(close.message).toMatch(lockedText);
    expect((await t.prisma.paymentPeriod.findUniqueOrThrow({ where: { id: period.id } })).status).toBe('DUOC_CHAP_NHAN');
    // Hủy lần thu chi của tháng mở vẫn được (không dính tháng khóa).
    await post(accountant, `/thu-chi/${okCash.id}/huy`, { lyDo: 'Nhập nhầm (giả lập)' });

    // Mở lại: kế toán không có quyền; thiếu lý do bị từ chối; ban giám đốc mở được khi có lý do.
    await post(accountant, '/ke-toan/ky-quan-tri/2002-05/mo-lai', { lyDo: 'Thử' }, 403);
    await post(board, '/ke-toan/ky-quan-tri/2002-05/mo-lai', {}, 400);
    await post(board, '/ke-toan/ky-quan-tri/2002-05/mo-lai', { lyDo: '   ' }, 400);
    expect(await post(board, '/ke-toan/ky-quan-tri/2002-05/mo-lai', { lyDo: 'Bổ sung chứng từ thu chi bị sót (giả lập)' })).toMatchObject({ trangThai: 'MO', nguoiMoLaiId: board.id, lyDoMoLai: 'Bổ sung chứng từ thu chi bị sót (giả lập)' });
    await post(board, '/ke-toan/ky-quan-tri/2002-05/mo-lai', { lyDo: 'Lần nữa' }, 409);
    // Nhật ký: khóa rồi mở lại, kèm lý do.
    const log = await get(accountant, '/ke-toan/ky-quan-tri/2002-05/nhat-ky');
    expect(log.map((l: { hanhDong: string }) => l.hanhDong)).toEqual(['MO_LAI', 'KHOA']);
    expect(log[0].sau).toMatchObject({ trangThai: 'MO', lyDo: 'Bổ sung chứng từ thu chi bị sót (giả lập)' });
    // Sau khi mở lại thì ghi được.
    await post(accountant, `/hop-dong/${mainId}/thu-chi`, { ngay: '2002-05-10', soTien: '1000000', chungTu: uniq('PT') });
    await post(accountant, `/du-an/${projectId}/chi-phi/so`, { ngay: '2002-05-20', khoanMucId: code.id, soTien: '500000', chungTu: uniq('CT'), moTa: 'Chi phí giả lập sau khi mở lại kỳ' });
  });

  it('M15-3 bài 6: tệp số dư giả lập có hai đối tượng lệch thì hiện đúng hai dòng chênh và đúng chứng từ gây chênh; không tự điều chỉnh', async () => {
    const date = '2001-03-31';
    const partners = await Promise.all(['A', 'B', 'C'].map((x) => createPartner(t.prisma, `Khách hàng giả lập ${x} (M15-3)`, ['CHU_DAU_TU'])));
    const [pA, pB, pC] = partners.map((p) => p.id) as [string, string, string];
    const codes = { A: uniq('KHA'), B: uniq('KHB'), C: uniq('KHC') };
    for (const [id, code] of [[pA, codes.A], [pB, codes.B], [pC, codes.C]] as const) {
      await post(chiefAccountant, '/ke-toan/anh-xa', { loai: 'DOI_TUONG', maNoiBo: id, maKeToan: code, tenKeToan: `${code} (giả lập)`, hieuLucTu: '2001-01-01' });
    }
    // Chứng từ gốc ghi thẳng (đã kiểm luồng lập ở bài M5, M15-1); chứng từ xuất sinh bằng đúng hàm đồng bộ của phần mềm.
    const invoice = async (partnerId: string, total: bigint, day: string) => {
      const row = await t.prisma.invoice.create({ data: { projectId, contractId: mainId, direction: 'BAN_RA', kind: 'GOC', number: uniq('HD'), series: '1C01TGL', date: d(day), partnerId, amountBeforeTax: total, vatAmount: 0n, totalAmount: total } });
      await syncAccountingDocument(t.prisma, 'HOA_DON', row.id, null);
      return t.prisma.accountingOutbox.findFirstOrThrow({ where: { sourceId: row.id } });
    };
    const cash = async (partnerId: string, amount: bigint, day: string) => {
      const row = await t.prisma.cashEntry.create({ data: { projectId, contractId: mainId, direction: 'THU', date: d(day), amount, partnerId, documentRef: uniq('PT') } });
      await syncAccountingDocument(t.prisma, 'THU_CHI', row.id, null);
      return t.prisma.accountingOutbox.findFirstOrThrow({ where: { sourceId: row.id } });
    };
    // A: hóa đơn 1.100.000, đã thu 500.000 → 600.000, kế toán cũng 600.000 (khớp; chứng từ đã hạch toán).
    for (const r of [await invoice(pA, 1_100_000n, '2001-03-05'), await cash(pA, 500_000n, '2001-03-20')]) await t.prisma.accountingOutbox.update({ where: { id: r.id }, data: { status: 'DA_HACH_TOAN', accountingRef: uniq('KT') } });
    // B: hai hóa đơn 1.000.000; một đã hạch toán, một chưa xuất → phần mềm 2.000.000, kế toán 1.000.000.
    const bPosted = await invoice(pB, 1_000_000n, '2001-03-06');
    await t.prisma.accountingOutbox.update({ where: { id: bPosted.id }, data: { status: 'DA_HACH_TOAN', accountingRef: uniq('KT') } });
    const bPending = await invoice(pB, 1_000_000n, '2001-03-25');
    // C: hóa đơn 300.000 đã xuất chưa hạch toán; kế toán ghi 500.000 (lệch −200.000); hóa đơn sau ngày số dư không tính.
    const cSent = await invoice(pC, 300_000n, '2001-03-28');
    await t.prisma.accountingOutbox.update({ where: { id: cSent.id }, data: { status: 'DA_XUAT', exportCount: 1 } });
    await invoice(pC, 9_000_000n, '2001-04-02');

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('So du');
    ws.addRow(['Số dư công nợ phải thu (giả lập)']);
    ws.addRow(['Mã đối tượng', 'Mã công trình', 'Số dư']);
    ws.addRow([codes.A, null, 600000]);
    ws.addRow([codes.B, null, 1000000]);
    ws.addRow([codes.C, null, '500.000']);
    const file = Buffer.from(await wb.xlsx.writeBuffer());
    const upload = (user: TestUser, content: Buffer, fields: Record<string, string>) => {
      let req = request(t.app.getHttpServer()).post('/api/ke-toan/so-du').set('Authorization', `Bearer ${user.token}`);
      for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
      return req.attach('tep', content, 'so-du-gia-lap.xlsx');
    };
    // Chỉ người có quyền đối chiếu (toàn công ty) nhập được.
    expect((await upload(director, file, { ngay: date, loai: 'CONG_NO_PHAI_THU' })).status).toBe(403);
    const before = await t.prisma.invoice.count({ where: { contractId: mainId } });
    const res = await upload(chiefAccountant, file, { ngay: date, loai: 'CONG_NO_PHAI_THU' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ soDong: 3, loai: 'CONG_NO_PHAI_THU' });
    expect((await get(chiefAccountant, '/ke-toan/so-du')).some((x: { id: string }) => x.id === res.body.id)).toBe(true);

    const result = await get(chiefAccountant, `/ke-toan/so-du/${res.body.id}/doi-chieu`);
    type Doc = { id: string; loai: string; soTien: string | null };
    type Row = { maDoiTuong: string; soDuKeToan: string; soDuPhanMem: string; chenh: string; doiTac: { id: string }[]; chungTu: { chuaXuat: Doc[]; daXuatChuaHachToan: Doc[]; chenhMa: Doc[] } };
    const mine = (rows: Row[]) => rows.filter((r) => r.doiTac.some((p) => [pA, pB, pC].includes(p.id)));
    const diff = mine(result.chenh);
    expect(diff.map((r) => [r.maDoiTuong, r.soDuKeToan, r.soDuPhanMem, r.chenh])).toEqual([
      [codes.B, '1000000', '2000000', '1000000'],
      [codes.C, '500000', '300000', '-200000'],
    ]);
    expect(mine(result.khop).map((r) => [r.maDoiTuong, r.soDuPhanMem])).toEqual([[codes.A, '600000']]);
    // Chứng từ gây chênh: B có hóa đơn chưa xuất; C có hóa đơn đã xuất chưa hạch toán. Hóa đơn đã hạch toán không bị nêu.
    const [rowB, rowC] = diff as [Row, Row];
    expect(rowB.chungTu.chuaXuat.map((c) => c.id)).toEqual([bPending.id]);
    expect(rowB.chungTu.daXuatChuaHachToan).toEqual([]);
    expect(rowB.chungTu.chuaXuat[0]).toMatchObject({ loai: 'HOA_DON_RA', soTien: '1000000' });
    expect(rowC.chungTu.chuaXuat).toEqual([]);
    expect(rowC.chungTu.daXuatChuaHachToan.map((c) => c.id)).toEqual([cSent.id]);
    // Không tự điều chỉnh: không thêm hóa đơn hay thu chi nào.
    expect(await t.prisma.invoice.count({ where: { contractId: mainId } })).toBe(before);

    // Tệp lỗi thì không ghi gì.
    const badWb = new ExcelJS.Workbook();
    const bad = badWb.addWorksheet('So du');
    bad.addRow(['Mã đối tượng', 'Số dư']);
    bad.addRow([codes.A, '1,5x']);
    const badRes = await upload(chiefAccountant, Buffer.from(await badWb.xlsx.writeBuffer()), { ngay: date, loai: 'CONG_NO_PHAI_THU' });
    expect(badRes.status).toBe(400);
    expect(badRes.body.chiTiet).toEqual(['Dòng 2: số dư phải là số nguyên đồng (có thể âm).']);
    void selfId;
  });
});
