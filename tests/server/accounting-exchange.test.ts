// M15-2 (docs/51 mục M15.4; kiểm thử bắt buộc M15 số 2, 4, 7; INT-01, INT-03): xuất tệp chứng từ sang kế toán, nhập lại kết quả hạch
// toán, chống trùng theo khóa nghiệp vụ, danh sách chênh mã, nhật ký giao tiếp không chứa bí mật, phát lại không sinh trùng.
// Dữ liệu đều là giả lập. Chứng từ xuất được tạo thẳng trong bảng (cách sinh từ chứng từ gốc đã kiểm ở accounting-outbox.test.ts) và
// mọi lệnh xuất đều lọc theo dự án riêng của bài này, để không đụng chứng từ của bài khác chạy song song trên cùng cơ sở dữ liệu.
import http from 'node:http';
import https from 'node:https';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { exchangeOutcome, planResultRow, voucherExportLines, voucherExportRow, type OutboxForExport } from '../../app/server/src/accounting/accounting-calc.js';
import { accountingConnector, ExcelAccountingConnector, RESULT_REF_HEADER, SHEET_CANCELS, SHEET_VOUCHER_LINES, SHEET_VOUCHERS, SoftwareAccountingConnectorFrame, VOUCHER_HEADERS, type VoucherExport } from '../../app/server/src/cashflow/accounting-connector.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const BIG = '9007199254740993'; // vượt giới hạn số nguyên an toàn của số thực

function record(extra: Partial<OutboxForExport> = {}): OutboxForExport {
  return {
    businessKey: 'HOA_DON_RA:a1:1',
    sourceType: 'HOA_DON_RA',
    revision: 1,
    voucherDate: d('2026-10-10'),
    voucherNo: '1C26TGL-0000001',
    content: { loai: 'HOA_DON_RA', dienGiai: 'Hóa đơn giả lập', doiTuong: { id: 'p1', ten: 'Chủ đầu tư giả lập' }, congTrinh: { id: 'pr1' }, truocThue: '1000000', thue: '100000', tong: '1100000', canAnhXa: [] },
    mapped: { ma: { 'DOI_TUONG:p1': { ma: 'KH001', ten: null }, 'CONG_TRINH:pr1': { ma: 'CT01', ten: null }, 'LOAI_CHUNG_TU:HOA_DON_RA': { ma: 'HDBR', ten: null } }, taiKhoan: { no: '131', co: '5111', thue: '33311' } },
    accountingRef: null,
    ...extra,
  };
}

describe('M15-2: hàm thuần xuất, nhập kết quả', () => {
  it('M15-2 dòng xuất: mã đã ánh xạ, tài khoản mặc định, số tiền theo loại chứng từ; dòng vật tư kèm mã vật tư bên kế toán', () => {
    expect(voucherExportRow(record(), 'DA-01')).toEqual({
      khoaNghiepVu: 'HOA_DON_RA:a1:1', loai: 'HOA_DON_RA', tenLoai: 'Hóa đơn bán ra', lanThayDoi: 1, ngay: '2026-10-10', so: '1C26TGL-0000001', dienGiai: 'Hóa đơn giả lập', duAn: 'DA-01',
      maLoaiChungTu: 'HDBR', maDoiTuong: 'KH001', tenDoiTuong: 'Chủ đầu tư giả lập', maCongTrinh: 'CT01', maKhac: null, truocThue: 1_000_000n, thue: 100_000n, soTien: 1_100_000n,
      taiKhoanNo: '131', taiKhoanCo: '5111', taiKhoanThue: '33311', maHachToan: null,
    });
    // Phiếu kho: số tiền là tổng giá trị; mã kho, vật tư vào cột "Mã khác"; chưa có tài khoản mặc định thì để trống.
    const stock = record({
      businessKey: 'NHAP_KHO:s1:1', sourceType: 'NHAP_KHO',
      content: { loai: 'NHAP_KHO', dienGiai: 'Phiếu nhập giả lập', congTrinh: { id: 'pr1' }, doiTuong: null, tongGiaTri: BIG, dong: [{ vatTuId: 'm1', tenVatTu: 'Thép giả lập', donVi: 'kg', soLuong: '1250.5', giaTri: BIG }, { vatTuId: 'm2', tenVatTu: 'Cát giả lập', donVi: 'm3', soLuong: '10', giaTri: null }] },
      mapped: { ma: { 'CONG_TRINH:pr1': { ma: 'CT01', ten: null }, 'KHO:k1': { ma: 'K01', ten: null }, 'VAT_TU:m1': { ma: 'VT-THEP', ten: null } }, taiKhoan: null },
    });
    expect(voucherExportRow(stock, null)).toMatchObject({ maDoiTuong: null, maCongTrinh: 'CT01', maKhac: 'Kho: K01; Vật tư: VT-THEP', soTien: BigInt(BIG), truocThue: null, thue: null, taiKhoanNo: null });
    expect(voucherExportLines(stock)).toEqual([
      { khoaNghiepVu: 'NHAP_KHO:s1:1', stt: 1, maVatTu: 'VT-THEP', tenVatTu: 'Thép giả lập', donVi: 'kg', soLuong: '1250.5', giaTri: BigInt(BIG) },
      { khoaNghiepVu: 'NHAP_KHO:s1:1', stt: 2, maVatTu: null, tenVatTu: 'Cát giả lập', donVi: 'm3', soLuong: '10', giaTri: null },
    ]);
    expect(voucherExportLines(record())).toEqual([]);
  });

  it('M15-2 bài 2 (hàm thuần): ghi mã khi chưa có; cùng mã là trùng; mã khác là chênh mã, không ghi đè; chưa xuất hoặc không có khóa là lỗi', () => {
    expect(planResultRow({ id: 'x', status: 'DA_XUAT', accountingRef: null }, 'K', 'CT-1')).toEqual({ kind: 'GHI', id: 'x', ref: 'CT-1', toPosted: true });
    expect(planResultRow({ id: 'x', status: 'CAN_HUY', accountingRef: null }, 'K', 'CT-1')).toEqual({ kind: 'GHI', id: 'x', ref: 'CT-1', toPosted: false });
    expect(planResultRow({ id: 'x', status: 'DA_HACH_TOAN', accountingRef: 'CT-1' }, 'K', 'CT-1')).toEqual({ kind: 'TRUNG', id: 'x' });
    expect(planResultRow({ id: 'x', status: 'DA_HACH_TOAN', accountingRef: 'CT-1' }, 'K', 'CT-9')).toEqual({ kind: 'CHENH_MA', id: 'x', current: 'CT-1', imported: 'CT-9' });
    expect(planResultRow({ id: 'x', status: 'CHO_XUAT', accountingRef: null }, 'K', 'CT-1')).toEqual({ kind: 'LOI', message: 'Chứng từ K chưa được xuất nên chưa nhận kết quả hạch toán.' });
    expect(planResultRow(null, 'K', 'CT-1').kind).toBe('LOI');
    expect([exchangeOutcome(0, 0), exchangeOutcome(0, 2), exchangeOutcome(1, 0)]).toEqual(['THANH_CONG', 'CO_LOI', 'LOI']);
  });
});

describe('M15-2 bài 4: bộ kết nối Excel', () => {
  const data = (): VoucherExport => {
    const big = record({ businessKey: 'THU:b1:1', sourceType: 'THU', content: { loai: 'THU', dienGiai: 'Thu giả lập', doiTuong: { id: 'p1', ten: 'Chủ đầu tư giả lập' }, congTrinh: { id: 'pr1' }, soTien: BIG }, mapped: { ma: {}, taiKhoan: null } });
    return { ngayXuat: '2026-11-29', chungTu: [voucherExportRow(record(), 'DA-01'), voucherExportRow(big, 'DA-01')], dong: [], canHuy: [voucherExportRow(record({ businessKey: 'HOA_DON_RA:a0:1', accountingRef: 'CT-CU' }), 'DA-01')] };
  };

  it('M15-2 bài 4: tiền là số nguyên đồng, số lớn ghi dạng chữ không mất đồng; có trang chứng từ cần hủy; không có lời gọi mạng nào', async () => {
    const net = [vi.spyOn(globalThis, 'fetch'), vi.spyOn(http, 'request'), vi.spyOn(https, 'request')];
    const connector = accountingConnector();
    expect(connector).toBeInstanceOf(ExcelAccountingConnector);
    expect(connector).toMatchObject({ ma: 'EXCEL', goiRaNgoai: false });
    const file = await connector.exportVouchers(data());
    expect(file.fileName).toBe('chung-tu-ke-toan-2026-11-29.xlsx');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.content as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual([SHEET_VOUCHERS, SHEET_VOUCHER_LINES, SHEET_CANCELS]);
    const sheet = wb.getWorksheet(SHEET_VOUCHERS)!;
    expect(String(sheet.getCell('A2').value)).toMatch(/không phải mẫu sổ nhà nước/);
    expect((sheet.getRow(3).values as unknown[]).slice(1)).toEqual(VOUCHER_HEADERS);
    expect((sheet.getRow(4).values as unknown[]).slice(1, 16)).toEqual(['HOA_DON_RA:a1:1', 'Hóa đơn bán ra', 'HDBR', 1, '2026-10-10', '1C26TGL-0000001', 'Hóa đơn giả lập', 'DA-01', 'KH001', 'Chủ đầu tư giả lập', 'CT01', '', 1_000_000, 100_000, 1_100_000]);
    expect(sheet.getCell('O5').value).toBe(BIG); // số tiền vượt giới hạn số an toàn: ghi dạng chữ
    expect(wb.getWorksheet(SHEET_CANCELS)!.getCell('A4').value).toBe('HOA_DON_RA:a0:1');
    expect(wb.getWorksheet(SHEET_CANCELS)!.getCell('S4').value).toBe('CT-CU');
    // Xuất hai lần cùng dữ liệu: cùng khóa nghiệp vụ ở cùng chỗ.
    const again = new ExcelJS.Workbook();
    await again.xlsx.load((await connector.exportVouchers(data())).content as unknown as ArrayBuffer);
    expect(again.getWorksheet(SHEET_VOUCHERS)!.getColumn(1).values).toEqual(sheet.getColumn(1).values);
    for (const spy of net) expect(spy).not.toHaveBeenCalled();
    net.forEach((s) => s.mockRestore());
  });

  it('M15-2 nhập kết quả: đọc cột mã chứng từ do kế toán điền; dòng trống bỏ qua; lặp khóa, thiếu khóa, sai tệp báo lỗi', async () => {
    const connector = new ExcelAccountingConnector();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await connector.exportVouchers(data())).content as unknown as ArrayBuffer);
    const sheet = wb.getWorksheet(SHEET_VOUCHERS)!;
    const refCol = VOUCHER_HEADERS.indexOf(RESULT_REF_HEADER) + 1;
    sheet.getRow(4).getCell(refCol).value = 'KT-0001';
    expect((await connector.importResults(Buffer.from(await wb.xlsx.writeBuffer()))).ketQua).toEqual([{ dong: 4, khoaNghiepVu: 'HOA_DON_RA:a1:1', maHachToan: 'KT-0001' }]);
    sheet.getRow(5).getCell(refCol).value = 'KT-0002';
    sheet.getRow(5).getCell(1).value = 'HOA_DON_RA:a1:1';
    sheet.addRow(['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', 'KT-0003']);
    expect((await connector.importResults(Buffer.from(await wb.xlsx.writeBuffer()))).loi).toEqual([
      'Trang "Chung tu" dòng 5: khóa HOA_DON_RA:a1:1 lặp lại (đã có ở dòng 4).',
      'Trang "Chung tu" dòng 6: có mã chứng từ nhưng thiếu khóa nghiệp vụ.',
    ]);
    expect((await connector.importResults(Buffer.from('không phải excel'))).loi).toEqual(['Không đọc được tệp. Hãy dùng tệp Excel (.xlsx) xuất từ phần mềm.']);
  });

  it('M15-2 khung bộ kết nối phần mềm cụ thể: chọn theo cấu hình; chưa viết thì báo rõ, không gọi ra ngoài; mã lạ thì báo lỗi', async () => {
    const frame = new SoftwareAccountingConnectorFrame('PM_GIA_LAP', 'Phần mềm kế toán giả lập');
    await expect(frame.exportVouchers()).rejects.toThrow(/cần tài liệu kết nối chính thức/);
    expect(() => accountingConnector('KHONG_CO')).toThrow('Chưa có bộ kết nối kế toán "KHONG_CO" (biến KE_TOAN_BO_KET_NOI). Các bộ đang có: EXCEL.');
  });
});

describe.skipIf(!hasDatabase)('M15-2: xuất, nhập kết quả, phát lại qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let chiefAccountant: TestUser;
  let projectAccountant: TestUser;
  let engineer: TestUser;
  const SECRET = 'khoa-bi-mat-gia-lap-M15-2-khong-duoc-ghi';

  const post = async (user: TestUser, url: string, body: object | undefined, status = 201) => {
    const res = await api(t.app, user).post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const get = async (user: TestUser, url: string, status = 200) => {
    const res = await api(t.app, user).get(url);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const upload = async (user: TestUser, content: Buffer, status = 201) => {
    const res = await request(t.app.getHttpServer()).post('/api/ke-toan/nhap-ket-qua').set('Authorization', `Bearer ${user.token}`).attach('tep', content, 'ket-qua-gia-lap.xlsx');
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const download = async (id: string) => {
    const res = await api(t.app, chiefAccountant).get(`/ke-toan/giao-tiep/${id}/tep`).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    return res.body as Buffer;
  };
  /** Điền mã chứng từ bên kế toán theo khóa vào tệp đã xuất. */
  const fill = async (file: Buffer, refs: Record<string, string>) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file as unknown as ArrayBuffer);
    const sheet = wb.getWorksheet(SHEET_VOUCHERS)!;
    const refCol = VOUCHER_HEADERS.indexOf(RESULT_REF_HEADER) + 1;
    sheet.eachRow((row, n) => {
      const key = String(row.getCell(1).value ?? '');
      if (n > 3 && refs[key]) row.getCell(refCol).value = refs[key];
    });
    return Buffer.from(await wb.xlsx.writeBuffer());
  };
  const voucher = (status: 'CHO_XUAT' | 'LOI' | 'DA_XUAT' = 'CHO_XUAT', amount = '500000000') => {
    const sourceId = crypto.randomUUID();
    return t.prisma.accountingOutbox.create({
      data: {
        projectId, sourceType: 'THU', sourceId, revision: 1, businessKey: `THU:${sourceId}:1`, voucherDate: d('2026-10-15'), voucherNo: uniq('GBC'), status,
        content: { loai: 'THU', ngay: '2026-10-15', so: 'GBC giả lập', dienGiai: 'Thu giả lập', doiTuong: { id: 'p1', ten: 'Chủ đầu tư giả lập' }, congTrinh: { id: projectId }, soTien: amount, canAnhXa: [] },
        mapped: { ma: { 'DOI_TUONG:p1': { ma: 'KH001', ten: null }, 'LOAI_CHUNG_TU:THU': { ma: 'PT', ten: null } }, taiKhoan: null },
        errors: [],
      },
    });
  };

  beforeAll(async () => {
    process.env.KE_TOAN_KET_NOI_KHOA_GIA_LAP = SECRET; // giả lập khóa của bộ kết nối ở biến môi trường
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (M15-2 giao tiếp kế toán)');
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    projectAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
  });

  afterAll(async () => {
    delete process.env.KE_TOAN_KET_NOI_KHOA_GIA_LAP;
    await t?.close();
  });

  it('M15-2 bài 2: xuất hai lần cùng chứng từ ra cùng khóa; nhập kết quả hai lần chỉ một mã; mã khác vào chênh mã, không ghi đè', async () => {
    const a = await voucher();
    const b = await voucher('CHO_XUAT', '9007199254740993');
    const notMine = await voucher('LOI');
    // Quyền: kế toán dự án, kỹ thuật không xuất được (nhật ký giao tiếp là của toàn công ty).
    await post(projectAccountant, '/ke-toan/xuat', { duAnId: projectId }, 403);
    await post(engineer, '/ke-toan/xuat', { duAnId: projectId }, 403);

    const first = await post(chiefAccountant, '/ke-toan/xuat', { duAnId: projectId });
    expect(first).toMatchObject({ chieu: 'XUAT', boKetNoi: 'EXCEL', soChungTu: 2, soLoi: 0, ketQua: 'THANH_CONG' });
    expect(first.tomTat.chungTu.map((x: { khoa: string }) => x.khoa).sort()).toEqual([a.businessKey, b.businessKey].sort());
    const afterFirst = await t.prisma.accountingOutbox.findMany({ where: { id: { in: [a.id, b.id, notMine.id] } }, orderBy: { createdAt: 'asc' } });
    expect(afterFirst.map((r) => [r.status, r.exportCount])).toEqual([['DA_XUAT', 1], ['DA_XUAT', 1], ['LOI', 0]]);
    // Không còn gì chờ xuất trong dự án thì báo rõ.
    await post(chiefAccountant, '/ke-toan/xuat', { duAnId: projectId }, 400);
    // Xuất lại đúng hai chứng từ: tệp thứ hai mang cùng khóa nghiệp vụ, không sinh bản ghi chứng từ mới.
    const second = await post(chiefAccountant, '/ke-toan/xuat', { ids: [a.id, b.id] });
    const keysOf = async (id: string) => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load((await download(id)) as unknown as ArrayBuffer);
      return (wb.getWorksheet(SHEET_VOUCHERS)!.getColumn(1).values as unknown[]).slice(4).map(String).sort();
    };
    expect(await keysOf(second.id)).toEqual(await keysOf(first.id));
    expect(await t.prisma.accountingOutbox.count({ where: { projectId } })).toBe(3);
    expect((await t.prisma.accountingOutbox.findUniqueOrThrow({ where: { id: a.id } })).exportCount).toBe(2);

    // Nhập kết quả hai lần: một mã hạch toán, chứng từ sang DA_HACH_TOAN.
    const result = await fill(await download(first.id), { [a.businessKey]: 'KT-0001', [b.businessKey]: 'KT-0002' });
    const in1 = await upload(chiefAccountant, result);
    expect(in1).toMatchObject({ chieu: 'NHAP', ketQua: 'THANH_CONG', soChungTu: 2, soLoi: 0 });
    expect(in1.tomTat.ghiMa.sort()).toEqual([a.businessKey, b.businessKey].sort());
    const in2 = await upload(chiefAccountant, result);
    expect(in2.tomTat).toMatchObject({ ghiMa: [], chenhMa: [], loi: [] });
    expect(in2.tomTat.trung).toHaveLength(2);
    expect(await t.prisma.accountingOutbox.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ status: 'DA_HACH_TOAN', accountingRef: 'KT-0001' });

    // Mã khác cho cùng khóa: không ghi đè, vào danh sách chênh mã (một dòng dù nhập lại).
    const other = await fill(await download(first.id), { [a.businessKey]: 'KT-9999' });
    const in3 = await upload(chiefAccountant, other);
    expect(in3.tomTat.chenhMa).toEqual([a.businessKey]);
    await upload(chiefAccountant, other);
    expect((await t.prisma.accountingOutbox.findUniqueOrThrow({ where: { id: a.id } })).accountingRef).toBe('KT-0001');
    const list = await get(chiefAccountant, '/ke-toan/chenh-ma');
    const mine = list.muc.filter((m: { khoaNghiepVu: string }) => m.khoaNghiepVu === a.businessKey);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ maHienTai: 'KT-0001', maNhapVe: 'KT-9999', xuLyLuc: null });
    // Kế toán dự án thấy chênh mã của dự án mình qua lớp lọc phạm vi nhưng không xử lý được (cần quyền toàn công ty).
    await post(projectAccountant, `/ke-toan/chenh-ma/${mine[0].id}/xu-ly`, { dungMa: 'NHAP_VE', ghiChu: 'x' }, 403);
    // Xử lý: lấy mã nhập về (có nhật ký); xử lý rồi thì không còn trong danh sách mở.
    await post(chiefAccountant, `/ke-toan/chenh-ma/${mine[0].id}/xu-ly`, { dungMa: 'NHAP_VE', ghiChu: 'Bên kế toán đã sửa số chứng từ (giả lập)' });
    expect((await t.prisma.accountingOutbox.findUniqueOrThrow({ where: { id: a.id } })).accountingRef).toBe('KT-9999');
    expect((await get(chiefAccountant, '/ke-toan/chenh-ma')).muc.some((m: { id: string }) => m.id === mine[0].id)).toBe(false);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'AccountingOutbox', entityId: a.id, action: 'XU_LY_CHENH_MA' } })).toBe(1);
  });

  it('M15-2 chứng từ cần hủy: vào trang cần hủy của tệp xuất; đánh dấu đã hủy bên kế toán thì DA_HUY', async () => {
    const v = await voucher('DA_XUAT');
    await t.prisma.accountingOutbox.update({ where: { id: v.id }, data: { status: 'CAN_HUY', cancelRequestedAt: new Date() } });
    const x = await post(chiefAccountant, '/ke-toan/xuat', { duAnId: projectId });
    expect(x.tomTat).toMatchObject({ chungTu: [], canHuy: [{ id: v.id, khoa: v.businessKey }] });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await download(x.id)) as unknown as ArrayBuffer);
    expect(wb.getWorksheet(SHEET_CANCELS)!.getCell('A4').value).toBe(v.businessKey);
    expect((await t.prisma.accountingOutbox.findUniqueOrThrow({ where: { id: v.id } })).status).toBe('CAN_HUY');
    await post(chiefAccountant, `/ke-toan/hop-thu-di/${v.id}/da-huy`, undefined);
    expect((await t.prisma.accountingOutbox.findUniqueOrThrow({ where: { id: v.id } })).status).toBe('DA_HUY');
    await post(chiefAccountant, `/ke-toan/hop-thu-di/${v.id}/da-huy`, undefined, 400);
  });

  it('M15-2 bài 7: nhật ký giao tiếp không chứa khóa, mật khẩu; phát lại lần nhập lỗi dùng đúng tệp cũ, không sinh bản ghi trùng', async () => {
    const early = await voucher();
    const late = await voucher();
    // Kế toán điền mã cho cả hai, nhưng chứng từ "late" chưa được xuất (giả lập: tệp kết quả đến trước khi xuất) → lần nhập có lỗi.
    const exported = await post(chiefAccountant, '/ke-toan/xuat', { ids: [early.id] });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await download(exported.id)) as unknown as ArrayBuffer);
    const sheet = wb.getWorksheet(SHEET_VOUCHERS)!;
    const refCol = VOUCHER_HEADERS.indexOf(RESULT_REF_HEADER) + 1;
    sheet.getRow(4).getCell(refCol).value = 'KT-1001';
    const extra = sheet.addRow([late.businessKey]);
    extra.getCell(refCol).value = 'KT-1002';
    const failed = await upload(chiefAccountant, Buffer.from(await wb.xlsx.writeBuffer()));
    expect(failed).toMatchObject({ ketQua: 'CO_LOI', soLoi: 1 });
    expect(failed.tomTat.loi).toEqual([`Dòng 5: Chứng từ ${late.businessKey} chưa được xuất nên chưa nhận kết quả hạch toán.`]);
    expect(failed.tomTat.ghiMa).toEqual([early.businessKey]);
    // Lần thành công không phát lại được; người không có quyền không phát lại được.
    await post(chiefAccountant, `/ke-toan/giao-tiep/${exported.id}/phat-lai`, undefined, 400);
    await post(projectAccountant, `/ke-toan/giao-tiep/${failed.id}/phat-lai`, undefined, 403);
    // Xuất chứng từ còn lại rồi phát lại lần nhập lỗi: đúng tệp cũ, dòng đã ghi thành "trùng", dòng lỗi nay ghi được.
    await post(chiefAccountant, '/ke-toan/xuat', { ids: [late.id] });
    const countBefore = await t.prisma.accountingOutbox.count({ where: { projectId } });
    const replay = await post(chiefAccountant, `/ke-toan/giao-tiep/${failed.id}/phat-lai`, undefined);
    expect(replay).toMatchObject({ chieu: 'NHAP', ketQua: 'THANH_CONG', phatLaiCua: failed.id, maBam: failed.maBam });
    expect(replay.tomTat).toMatchObject({ ghiMa: [late.businessKey], trung: [early.businessKey], loi: [] });
    const again = await post(chiefAccountant, `/ke-toan/giao-tiep/${failed.id}/phat-lai`, undefined);
    expect(again.tomTat).toMatchObject({ ghiMa: [], trung: [early.businessKey, late.businessKey] });
    expect(await t.prisma.accountingOutbox.count({ where: { projectId } })).toBe(countBefore);
    expect((await t.prisma.accountingOutbox.findMany({ where: { id: { in: [early.id, late.id] } }, orderBy: { createdAt: 'asc' } })).map((r) => [r.status, r.accountingRef])).toEqual([['DA_HACH_TOAN', 'KT-1001'], ['DA_HACH_TOAN', 'KT-1002']]);

    // Tệp không đọc được: kết quả "lỗi", không ghi gì; vẫn có trong nhật ký.
    const bad = await upload(chiefAccountant, Buffer.from('không phải excel'));
    expect(bad).toMatchObject({ ketQua: 'LOI', soChungTu: 0 });

    // Nhật ký giao tiếp: không có khóa, mật khẩu, biến môi trường nào.
    const log = await get(chiefAccountant, '/ke-toan/giao-tiep');
    expect(log.muc.map((m: { id: string }) => m.id)).toEqual(expect.arrayContaining([exported.id, failed.id, replay.id, bad.id]));
    const text = JSON.stringify(log) + JSON.stringify(await t.prisma.accountingExchange.findMany({ where: { id: { in: [exported.id, failed.id, replay.id, bad.id] } } }));
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain(process.env.AUTH_SECRET ?? 'chi-dung-cho-kiem-thu');
    expect(text).not.toMatch(/matKhau|password|apiKey|khoaApi/i);
    await get(projectAccountant, '/ke-toan/giao-tiep', 403);
    expect((await get(chiefAccountant, '/ke-toan/giao-tiep?chieu=NHAP')).muc.every((m: { chieu: string }) => m.chieu === 'NHAP')).toBe(true);
  });
});
