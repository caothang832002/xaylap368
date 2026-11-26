// M5-3 (docs/44 mục 3, 5): dự báo dòng tiền theo hạn thanh toán; lớp kết nối kế toán với bản mặc định xuất, nhập Excel.
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UnsupportedFileError } from '../../app/server/src/boq/excel.js';
import { accountingConnector, CASH_HEADERS, ExcelAccountingConnector, INVOICE_HEADERS, SHEET_CASH, SHEET_DEBTS, SHEET_INVOICES, type AccountingExport } from '../../app/server/src/cashflow/accounting-connector.js';
import { forecast } from '../../app/server/src/cashflow/forecast.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const TR = 1_000_000n;
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const exportData = (change: Partial<AccountingExport> = {}): AccountingExport => ({
  soHopDong: 'HĐ-GL-99', ngayXuat: '2026-11-27',
  hoaDon: [
    { kyHieu: '1C26TGL', so: '0000001', ngay: '2026-10-02', loai: 'GOC', doiTac: 'Chủ đầu tư giả lập', giaTriTruocThue: 181_818_182n, thueSuatPhanVan: 1000, thue: 18_181_818n, tong: 200n * TR, trangThai: 'HIEU_LUC', soHoaDonGoc: null, ky: 1, ghiChu: 'Đợt 1 (giả lập)' },
    { kyHieu: '1C26TGL', so: '0000002', ngay: '2026-10-05', loai: 'DIEU_CHINH', doiTac: 'Chủ đầu tư giả lập', giaTriTruocThue: -18_181_818n, thueSuatPhanVan: 1000, thue: -1_818_182n, tong: -20n * TR, trangThai: 'HIEU_LUC', soHoaDonGoc: '0000001', ky: 1, ghiChu: null },
    { kyHieu: '1C26TGL', so: '0000003', ngay: '2026-10-06', loai: 'GOC', doiTac: null, giaTriTruocThue: 5n, thueSuatPhanVan: null, thue: 0n, tong: 5n, trangThai: 'DA_HUY', soHoaDonGoc: null, ky: null, ghiChu: null },
    { kyHieu: '1C26TGL', so: '0000004', ngay: '2026-10-07', loai: 'GOC', doiTac: null, giaTriTruocThue: 900_000_000_000_000_001n, thueSuatPhanVan: 750, thue: 67_500_000_000_000_000n, tong: 967_500_000_000_000_001n, trangThai: 'HIEU_LUC', soHoaDonGoc: null, ky: null, ghiChu: null },
  ],
  thuChi: [
    { ngay: '2026-10-20', chieu: 'THU', soTien: 80n * TR, chungTu: 'BC giả lập 01', doiTac: 'Chủ đầu tư giả lập', daPhanBo: 80n * TR, chuaPhanBo: 0n, trangThai: 'HIEU_LUC', ghiChu: null },
    { ngay: '2026-10-21', chieu: 'THU', soTien: 1n, chungTu: 'BC giả lập 02', doiTac: null, daPhanBo: 0n, chuaPhanBo: 0n, trangThai: 'DA_HUY', ghiChu: 'Ghi nhầm' },
  ],
  congNo: [{ khoan: 'Kỳ thanh toán 1', giaTri: 200n * TR, dieuChinhHoaDon: -20n * TR, daThuChi: 80n * TR, conLai: 100n * TR, conLai368: 40n * TR, hanThanhToan: '2026-10-31', nhomTuoi: '0-30', soNgayQuaHan: 27 }],
  ...change,
});

describe('M5-3: hàm thuần', () => {
  it('dự báo dòng tiền 90 ngày theo tuần từ hạn thanh toán: quá hạn, sau kỳ, chưa có hạn để riêng; cộng dồn thu trừ chi', () => {
    const result = forecast([
      { loai: 'THU', hanThanhToan: day('2026-11-01'), soTien: 50n * TR }, // ngày đầu → tuần 1
      { loai: 'THU', hanThanhToan: day('2026-11-07'), soTien: 10n * TR }, // ngày thứ 7 → vẫn tuần 1
      { loai: 'CHI', hanThanhToan: day('2026-11-08'), soTien: 30n * TR }, // tuần 2
      { loai: 'THU', hanThanhToan: day('2027-01-29'), soTien: 7n * TR }, // ngày thứ 90 → tuần 13 (tuần cuối chỉ 6 ngày)
      { loai: 'THU', hanThanhToan: day('2027-01-30'), soTien: 9n * TR }, // ngày thứ 91 → sau kỳ
      { loai: 'CHI', hanThanhToan: day('2026-10-31'), soTien: 4n * TR }, // quá hạn
      { loai: 'THU', hanThanhToan: null, soTien: 3n * TR }, // chưa gửi hồ sơ
      { loai: 'THU', hanThanhToan: day('2026-11-02'), soTien: 0n }, // đã thu đủ: bỏ qua
    ], day('2026-11-01'));
    expect(result.khoang).toHaveLength(13);
    expect(result.khoang[0]).toEqual({ tuNgay: day('2026-11-01'), denNgay: day('2026-11-07'), thu: 60n * TR, chi: 0n, rong: 60n * TR, luyKe: 60n * TR });
    expect(result.khoang[1]).toMatchObject({ tuNgay: day('2026-11-08'), denNgay: day('2026-11-14'), thu: 0n, chi: 30n * TR, rong: -30n * TR, luyKe: 30n * TR });
    expect(result.khoang[12]).toMatchObject({ tuNgay: day('2027-01-24'), denNgay: day('2027-01-29'), thu: 7n * TR, luyKe: 37n * TR });
    expect(result).toMatchObject({ soNgay: 90, quaHan: { thu: 0n, chi: 4n * TR }, sauKy: { thu: 9n * TR, chi: 0n }, chuaCoHan: { thu: 3n * TR, chi: 0n }, trongKy: { thu: 67n * TR, chi: 30n * TR, rong: 37n * TR } });
    expect(forecast([], day('2026-11-01'), 30).khoang).toHaveLength(5);
  });

  it('lớp kết nối kế toán: bản mặc định là Excel, không gọi ra ngoài; xuất ba trang, tiền là số nguyên đồng, số rất lớn ghi dạng chữ', async () => {
    const connector = accountingConnector();
    expect(connector).toBeInstanceOf(ExcelAccountingConnector);
    expect(connector).toMatchObject({ ma: 'EXCEL', goiRaNgoai: false });
    const file = await connector.export(exportData());
    expect(file).toMatchObject({ fileName: 'dong-tien-2026-11-27.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.content as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual([SHEET_INVOICES, SHEET_CASH, SHEET_DEBTS]);
    const invoices = wb.getWorksheet(SHEET_INVOICES)!;
    expect(String(invoices.getCell('A1').value)).toBe('Sổ hóa đơn — hợp đồng HĐ-GL-99 (xuất ngày 2026-11-27)');
    expect(String(invoices.getCell('A2').value)).toMatch(/không phải mẫu sổ nhà nước/);
    expect((invoices.getRow(3).values as unknown[]).slice(1)).toEqual(INVOICE_HEADERS);
    expect((invoices.getRow(4).values as unknown[]).slice(1, 10)).toEqual(['1C26TGL', '0000001', '2026-10-02', 'GOC', 'Chủ đầu tư giả lập', 181_818_182, '10', 18_181_818, 200_000_000]);
    expect(invoices.getCell('F5').value).toBe(-18_181_818);
    expect(invoices.getCell('F7').value).toBe('900000000000000001'); // vượt giới hạn số an toàn: ghi dạng chữ, không mất đồng nào
    expect(invoices.getCell('G7').value).toBe('7,5');
    expect((wb.getWorksheet(SHEET_CASH)!.getRow(3).values as unknown[]).slice(1)).toEqual(CASH_HEADERS);
    expect((wb.getWorksheet(SHEET_DEBTS)!.getRow(4).values as unknown[]).slice(1)).toEqual(['Kỳ thanh toán 1', 200_000_000, -20_000_000, 80_000_000, 100_000_000, 40_000_000, '2026-10-31', '0-30', 27]);
  });

  it('nhập Excel: đọc lại đúng tệp đã xuất — chỉ nhận hóa đơn gốc và lần thu chi còn hiệu lực; số rất lớn giữ nguyên từng đồng', async () => {
    const connector = new ExcelAccountingConnector();
    const parsed = await connector.import((await connector.export(exportData())).content);
    expect(parsed.loi).toEqual([]);
    expect(parsed.hoaDon).toEqual([
      { dong: 4, kyHieu: '1C26TGL', so: '0000001', ngay: '2026-10-02', giaTriTruocThue: 181_818_182n, thueSuatPhanVan: 1000, thue: 18_181_818n, ghiChu: 'Đợt 1 (giả lập)' },
      { dong: 7, kyHieu: '1C26TGL', so: '0000004', ngay: '2026-10-07', giaTriTruocThue: 900_000_000_000_000_001n, thueSuatPhanVan: 750, thue: 67_500_000_000_000_000n, ghiChu: null },
    ]);
    expect(parsed.thuChi).toEqual([{ dong: 4, ngay: '2026-10-20', soTien: 80n * TR, chungTu: 'BC giả lập 01', ghiChu: null }]);
  });

  it('nhập Excel: tệp sai dạng, sai tiêu đề, sai ngày, tiền có số lẻ, trùng số hóa đơn đều báo lỗi theo dòng, không tự sửa', async () => {
    const connector = new ExcelAccountingConnector();
    await expect(connector.import(Buffer.from('không phải excel'))).rejects.toBeInstanceOf(UnsupportedFileError);
    const build = async (fill: (wb: ExcelJS.Workbook) => void) => {
      const wb = new ExcelJS.Workbook();
      fill(wb);
      return Buffer.from(await wb.xlsx.writeBuffer());
    };
    expect((await connector.import(await build((wb) => void wb.addWorksheet('Trang khac').addRow(['x'])))).loi).toEqual(['Tệp không có trang "Hoa don" hay "Thu chi". Hãy dùng tệp xuất từ phần mềm làm mẫu.']);
    const wrongHeader = await connector.import(await build((wb) => {
      const ws = wb.addWorksheet(SHEET_CASH);
      ws.addRows([['Sổ thu chi'], [], ['Ngày', 'Số tiền'], ['2026-10-20', 1000]]);
    }));
    expect(wrongHeader.loi[0]).toMatch(/^Trang "Thu chi": dòng 3 phải là tiêu đề cột "Ngày", "Thu\/Chi", "Số tiền", "Chứng từ"/);
    expect(wrongHeader.thuChi).toEqual([]);
    const bad = await connector.import(await build((wb) => {
      wb.addWorksheet(SHEET_INVOICES).addRows([['Sổ hóa đơn'], [], INVOICE_HEADERS,
        ['1C26TGL', '0000010', '20/10/2026', 'GOC', '', '1.000.000', '8', '', '', ''], // hợp lệ: ngày kiểu Việt Nam, tiền có dấu chấm hàng nghìn
        ['1C26TGL', '', '31/02/2026', '', '', 1000.5, '120', 'abc'],
        ['1C26TGL', '0000010', '2026-10-21', 'GOC', '', 5],
        ['1C26TGL', '0000011', '2026-10-21', 'LA', '', 5],
        [],
      ]);
      wb.addWorksheet(SHEET_CASH).addRows([['Sổ thu chi'], [], CASH_HEADERS, ['2026/10/20', 'THU', -5, ''], ['21/10/2026', 'THU', '2.500.000', 'BC giả lập 09']]);
    }));
    expect(bad.loi).toEqual([
      'Trang "Hoa don" dòng 5: thiếu số hóa đơn; ngày phải có dạng dd/mm/yyyy; giá trị trước thuế phải là số nguyên đồng lớn hơn 0; thuế suất phải là số phần trăm từ 0 đến 100; tiền thuế phải là số nguyên đồng.',
      'Trang "Hoa don" dòng 7: loại "LA" không hợp lệ.',
      'Trang "Thu chi" dòng 4: ngày phải có dạng dd/mm/yyyy; số tiền phải là số nguyên đồng lớn hơn 0; thiếu số chứng từ.',
      'Trang "Hoa don" dòng 6: ký hiệu 1C26TGL số 0000010 bị lặp trong tệp.',
    ]);
    expect(bad.hoaDon[0]).toEqual({ dong: 4, kyHieu: '1C26TGL', so: '0000010', ngay: '2026-10-20', giaTriTruocThue: 1_000_000n, thueSuatPhanVan: 800, thue: null, ghiChu: null });
    expect(bad.thuChi).toEqual([{ dong: 5, ngay: '2026-10-21', soTien: 2_500_000n, chungTu: 'BC giả lập 09', ghiChu: null }]);
  });
});

describe.skipIf(!hasDatabase)('M5-3: xuất nhập Excel và dự báo dòng tiền (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let editor: TestUser;
  let director: TestUser;
  let accountant: TestUser;
  let chief: TestUser;
  let outsider: TestUser;
  let contractId: string;
  let subId: string;

  const download = async (url: string, user: TestUser) => {
    const file = await api(t.app, user).get(url).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.body as ArrayBuffer);
    return { wb, headers: file.headers };
  };
  const importFile = (file: Buffer, user: TestUser, commit = false) => api(t.app, user).upload(`/hop-dong/${contractId}/dong-tien/nhap-excel${commit ? '?ghi=1' : ''}`, file, 'so-ke-toan-gia-lap.xlsx');

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (xuất nhập dòng tiền)');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (xuất nhập dòng tiền)');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: otherProjectId }]);
    const legal = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId }]);
    const engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (xuất nhập)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập, xuất nhập)', ['THANH_VIEN_LIEN_DANH'], true);
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập (xuất nhập)', ['THAU_PHU']);
    await api(t.app, chief).put(`/du-an/${projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } }).expect(200);
    const c = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so: 'HĐ-XN-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000', thueGtgtPhanVan: 1000, phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }] });
    contractId = c.id;
    const line = (await api(t.app, editor).post(`/phien-ban/${c.versions[0].id}/boq`, { phanId: c.parts[0].id, noiDung: 'Bê tông thân trụ (giả lập)', donVi: 'm3', khoiLuong: '500', donGia: '2000000' }).expect(201)).body.lineKey;
    await activateViaApi(t.app, editor, director, c.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    await api(t.app, director).put(`/hop-dong/${contractId}/quy-dinh-ap-dung`, { quyDinhChon: 'QUY_DINH_TU_MOC_CHUYEN_TIEP', canCu: 'Biên bản thống nhất giả lập' }).expect(200);
    await api(t.app, legal).post(`/hop-dong/${contractId}/quy-dinh-ap-dung/xac-nhan`).expect(201);
    const record = (await api(t.app, engineer).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, { hopDongId: contractId, loai: 'CONG_VIEC', so: 'BB-XN-1', ngay: '2026-09-20', viTri: 'Trụ T6', ketLuan: 'DAT', tonTai: null, dong: [{ dongBoqKey: line, khoiLuong: '100' }] }).expect(201)).body;
    await api(t.app, engineer).post(`/nghiem-thu/bien-ban/${record.id}/trinh-ky`).expect(201);
    await api(t.app, chief).post(`/nghiem-thu/bien-ban/${record.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' }).expect(201);
    // Kỳ 1: 200 triệu, gửi hồ sơ 01/10/2026 → hạn 31/10/2026. Đã thu 80 triệu.
    const period = (await api(t.app, editor).post(`/hop-dong/${contractId}/thanh-toan/ky`, { tuNgay: '2026-09-01', denNgay: '2026-09-30' }).expect(201)).body.id;
    await api(t.app, editor).post(`/thanh-toan/ky/${period}/trinh-duyet`).expect(201);
    await api(t.app, director).post(`/thanh-toan/ky/${period}/duyet`, { dongY: true }).expect(201);
    await api(t.app, editor).post(`/thanh-toan/ky/${period}/gui`, { ngayGui: '2026-10-01' }).expect(201);
    await api(t.app, accountant).post(`/hop-dong/${contractId}/hoa-don`, { so: '0000001', kyHieu: '1C26TGL', ngay: '2026-10-02', giaTriTruocThue: '181818182', thueSuatPhanVan: 1000, kyThanhToanId: period }).expect(201);
    await api(t.app, accountant).post(`/hop-dong/${contractId}/thu-chi`, { ngay: '2026-10-20', soTien: '80000000', chungTu: 'BC giả lập 01', phanBo: [{ kyThanhToanId: period, soTien: '80000000' }] }).expect(201);
    // Thầu phụ: hóa đơn mua vào 54 triệu ngày 10/10/2026 → hạn trả 09/11/2026.
    const sub = await createContractViaApi(t.app, editor, projectId, { chieu: 'GIAO_THAU', so: 'HĐTP-XN-01', ngayKy: '2026-08-15', benGiaoId: self.id, benNhanId: subPartner.id, giaTri: '210000000', hopDongChaId: contractId, phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }] });
    subId = sub.id;
    await api(t.app, accountant).post(`/hop-dong/${subId}/hoa-don`, { so: '0000777', kyHieu: '1C26TTP', ngay: '2026-10-10', giaTriTruocThue: '50000000', thueSuatPhanVan: 800 }).expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('xuất Excel: sổ hóa đơn, sổ thu chi, công nợ của hợp đồng; số trong tệp bằng số trên hệ thống; chỉ người có quyền xem dòng tiền', async () => {
    expect((await api(t.app, director).get('/cau-hinh/ket-noi-ke-toan').expect(200)).body).toEqual({ ma: 'EXCEL', ten: 'Xuất, nhập tệp Excel (mặc định)', goiRaNgoai: false });
    const { wb, headers } = await download(`/hop-dong/${contractId}/dong-tien/xuat-excel`, director);
    expect(headers['content-type']).toMatch(/spreadsheetml/);
    expect(headers['content-disposition']).toMatch(/attachment; filename="dong-tien-\d{4}-\d{2}-\d{2}\.xlsx"/);
    expect((wb.getWorksheet(SHEET_INVOICES)!.getRow(4).values as unknown[]).slice(1, 13)).toEqual(['1C26TGL', '0000001', '2026-10-02', 'GOC', 'Chủ đầu tư giả lập (xuất nhập)', 181_818_182, '10', 18_181_818, 200_000_000, 'HIEU_LUC', '', 1]);
    expect((wb.getWorksheet(SHEET_CASH)!.getRow(4).values as unknown[]).slice(1, 9)).toEqual(['2026-10-20', 'THU', 80_000_000, 'BC giả lập 01', 'Chủ đầu tư giả lập (xuất nhập)', 80_000_000, 0, 'HIEU_LUC']);
    const debtRow = (wb.getWorksheet(SHEET_DEBTS)!.getRow(4).values as unknown[]).slice(1);
    const debt = (await api(t.app, accountant).get(`/hop-dong/${contractId}/cong-no`).expect(200)).body;
    expect(debtRow.slice(0, 7)).toEqual(['Kỳ thanh toán 1 (gửi hồ sơ 01/10/2026)', 200_000_000, 0, 80_000_000, 120_000_000, 120_000_000, '2026-10-31']);
    expect(String(debtRow[4])).toBe(debt.tong.conLai);
    await api(t.app, chief).get(`/hop-dong/${contractId}/dong-tien/xuat-excel`).expect(403);
    await api(t.app, editor).get(`/hop-dong/${contractId}/dong-tien/xuat-excel`).expect(403);
    await api(t.app, outsider).get(`/hop-dong/${contractId}/dong-tien/xuat-excel`).expect(404);
    expect(await t.prisma.auditLog.count({ where: { projectId, action: 'XUAT_DONG_TIEN' } })).toBe(1);
  });

  it('nhập Excel: đọc thử không ghi gì; có lỗi thì không ghi dòng nào; ghi thật đi qua luồng nhập tay; nhập lại không ghi trùng', async () => {
    const connector = new ExcelAccountingConnector();
    const fileOf = async (change: Partial<AccountingExport>) => (await connector.export(exportData(change))).content;
    const good = await fileOf({
      hoaDon: [
        exportData().hoaDon[0], // đã có trên sổ (trùng ký hiệu + số)
        { ...exportData().hoaDon[0], so: '0000021', ngay: '2026-11-03', giaTriTruocThue: 10n * TR, thue: 1n * TR, tong: 11n * TR, ky: null },
        { ...exportData().hoaDon[0], so: '0000022', ngay: '2026-11-04', giaTriTruocThue: 2n * TR, thueSuatPhanVan: null, thue: 0n, tong: 2n * TR, ky: null },
      ],
      thuChi: [exportData().thuChi[0], { ...exportData().thuChi[0], ngay: '2026-11-05', soTien: 30n * TR, chungTu: 'BC giả lập 02' }],
    });
    await importFile(good, director).expect(403);
    await importFile(good, chief).expect(403);
    await api(t.app, accountant).post(`/hop-dong/${contractId}/dong-tien/nhap-excel`).expect(400); // chưa chọn tệp
    expect((await importFile(Buffer.from('khong phai excel'), accountant).expect(400)).body.message).toMatch(/không phải bảng tính Excel/);

    const before = { invoices: await t.prisma.invoice.count({ where: { contractId } }), cash: await t.prisma.cashEntry.count({ where: { contractId } }) };
    const preview = (await importFile(good, accountant).expect(201)).body;
    expect(preview).toMatchObject({ tep: 'so-ke-toan-gia-lap.xlsx', daGhi: false, loi: [], tom: { hoaDonMoi: 2, hoaDonDaCo: 1, thuChiMoi: 1, thuChiDaCo: 1 } });
    expect(preview.hoaDon.map((h: { so: string; daCo: boolean; giaTriTruocThue: string }) => [h.so, h.daCo, h.giaTriTruocThue])).toEqual([['0000001', true, '181818182'], ['0000021', false, '10000000'], ['0000022', false, '2000000']]);
    expect(await t.prisma.invoice.count({ where: { contractId } })).toBe(before.invoices);

    // Tệp có một dòng sai: ghi thật bị từ chối, không ghi dòng nào (kể cả dòng đúng).
    const broken = await fileOf({ hoaDon: [{ ...exportData().hoaDon[0], so: '0000031', ngay: '2026-11-06', ky: null }, { ...exportData().hoaDon[0], so: '', ky: null }], thuChi: [] });
    const rejected = await importFile(broken, accountant, true).expect(400);
    expect(rejected.body).toMatchObject({ message: 'Tệp còn lỗi nên chưa ghi dòng nào.', chiTiet: ['Trang "Hoa don" dòng 5: thiếu số hóa đơn.'] });
    expect(await t.prisma.invoice.count({ where: { contractId } })).toBe(before.invoices);

    const written = (await importFile(good, accountant, true).expect(201)).body;
    expect(written).toMatchObject({ daGhi: true, daGhiHoaDon: 2, daGhiThuChi: 1 });
    expect(written.canhBao).toEqual([]); // tệp ghi rõ tiền thuế (kể cả 0) thì giữ đúng số trên tệp
    const invoices = (await api(t.app, accountant).get(`/hop-dong/${contractId}/hoa-don`).expect(200)).body as { number: string; kind: string; totalAmount: string; date: string; direction: string }[];
    expect(invoices.map((i) => [i.number, i.kind, i.direction, i.totalAmount, i.date.slice(0, 10)])).toEqual([['0000001', 'GOC', 'BAN_RA', '200000000', '2026-10-02'], ['0000021', 'GOC', 'BAN_RA', '11000000', '2026-11-03'], ['0000022', 'GOC', 'BAN_RA', '2000000', '2026-11-04']]);
    const entries = (await api(t.app, accountant).get(`/hop-dong/${contractId}/thu-chi`).expect(200)).body as { documentRef: string; amount: string; chuaPhanBo: string }[];
    expect(entries.map((e) => [e.documentRef, e.amount, e.chuaPhanBo])).toEqual([['BC giả lập 01', '80000000', '0'], ['BC giả lập 02', '30000000', '30000000']]); // nhập từ tệp: chưa phân bổ
    expect((await t.prisma.auditLog.findMany({ where: { projectId, action: 'NHAP_DONG_TIEN' } })).map((a) => a.after)).toMatchObject([{ tep: 'so-ke-toan-gia-lap.xlsx', hoaDon: 2, thuChi: 1 }]);

    // Nhập lại đúng tệp đó: mọi dòng đã có, không ghi thêm gì.
    expect((await importFile(good, accountant, true).expect(201)).body).toMatchObject({ daGhi: true, daGhiHoaDon: 0, daGhiThuChi: 0, tom: { hoaDonMoi: 0, hoaDonDaCo: 3, thuChiMoi: 0, thuChiDaCo: 2 } });
    expect(await t.prisma.invoice.count({ where: { contractId } })).toBe(before.invoices + 2);
    expect(await t.prisma.cashEntry.count({ where: { contractId } })).toBe(before.cash + 1);
  });

  it('dự báo dòng tiền của dự án: tiền phải thu, phải trả rơi vào tuần có hạn thanh toán; quá hạn để riêng; chỉ huy trưởng bị từ chối', async () => {
    const get = (query: string, user = director) => api(t.app, user).get(`/du-an/${projectId}/dong-tien/du-bao${query}`);
    // Xem ngày 15/10/2026: kỳ 1 còn 120 triệu, hạn 31/10 (ngày thứ 17 → tuần 3); thầu phụ 54 triệu hạn 09/11 (ngày thứ 26 → tuần 4);
    // hai hóa đơn nhập từ tệp (11 triệu hạn 03/12, 2 triệu hạn 04/12 → tuần 8).
    const early = (await get('?ngay=2026-10-15').expect(200)).body;
    expect(early.khoang).toHaveLength(13);
    expect(early.khoang[2]).toMatchObject({ tuNgay: '2026-10-29T00:00:00.000Z', denNgay: '2026-11-04T00:00:00.000Z', thu: '120000000', chi: '0', rong: '120000000', luyKe: '120000000' });
    expect(early.khoang[3]).toMatchObject({ thu: '0', chi: '54000000', rong: '-54000000', luyKe: '66000000' });
    expect(early.khoang[7]).toMatchObject({ thu: '13000000', chi: '0', luyKe: '79000000' });
    expect(early).toMatchObject({ soNgay: 90, quaHan: { thu: '0', chi: '0' }, trongKy: { thu: '133000000', chi: '54000000', rong: '79000000' }, sauKy: { thu: '0', chi: '0' }, chuaCoHan: { thu: '0', chi: '0' } });
    expect(early.khoanLon[0]).toMatchObject({ loai: 'THU', soTien: '120000000', hopDong: 'HĐ-XN-01' });
    expect(early.ghiChu).toMatch(/chỉ tính phần của 368/);
    // Xem ngày 10/11/2026: cả hai khoản lớn đã quá hạn.
    const late = (await get('?ngay=2026-11-10&soNgay=28').expect(200)).body;
    expect(late).toMatchObject({ soNgay: 28, quaHan: { thu: '120000000', chi: '54000000' }, trongKy: { thu: '13000000', chi: '0' } });
    expect(late.khoang).toHaveLength(4);
    await get('?soNgay=5').expect(400);
    await get('?ngay=10-11-2026').expect(400);
    await get('', chief).expect(403);
    await get('', editor).expect(403);
    await get('', outsider).expect(404);
    await api(t.app, chief).get('/dong-tien/du-bao').expect(403);
    const company = (await api(t.app, accountant).get('/dong-tien/du-bao?ngay=2026-10-15').expect(200)).body;
    expect(company.trongKy).toEqual(early.trongKy);
    expect((await api(t.app, outsider).get('/dong-tien/du-bao?ngay=2026-10-15').expect(200)).body.trongKy).toEqual({ thu: '0', chi: '0', rong: '0' });
  });
});
