// M32-16c (docs/66 mục 7; docs/67 mục 4.5): nhập số liệu đầu kỳ nhiều dự án từ tệp Excel theo mẫu báo cáo 368 "Danh sách dự án".
// - Vị trí cột là cấu hình `soDauKyExcel` (mặc định theo cấu trúc docs/66 mục 7, CHUA-DOI-CHIEU).
// - Chỉ nhận dòng có mã công trình khớp mã dự án mình xem được; bỏ dòng tổng nhóm; đọc thử từng dòng (số, lỗi) rồi mới ghi; mỗi dòng
//   thành bản NHAP chờ kế toán trưởng duyệt; dự án đã duyệt thì bỏ qua; còn dòng lỗi thì không ghi dòng nào.
// Mọi số liệu, mã công trình trong tệp này là giả lập.
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  columnIndex, DEFAULT_OPENING_IMPORT_CONFIG, importMoney, openingImportConfigOf, pickSheet, readOpeningRows, validateImportConfig,
} from '../../app/server/src/projects/opening-balance-import.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const M = 1_000_000n;
type Cell = string | number | null;

/** Một dòng theo bố cục mặc định (A..U) của mẫu "Danh sách dự án". */
function row(code: string | null, v: { slTruoc?: Cell; slNam?: Cell; dtTruoc?: Cell; dtNam?: Cell; duUng?: Cell; hoanUng?: Cell; conLai?: Cell; no?: Cell; ghiChu?: string } = {}): Cell[] {
  return [
    1, `Công trình giả lập ${code ?? ''}`, code, 'Ban QLDA giả lập', '01/01/2025', '31/12/2026', 1000 * 1_000_000,
    v.slTruoc ?? null, v.slNam ?? null, null, v.dtTruoc ?? null, v.dtNam ?? null, null,
    v.duUng ?? null, v.hoanUng ?? null, v.conLai ?? null, null, null, v.no ?? null, null, v.ghiChu ?? null, 0.05,
  ];
}

const HEADER: Cell[][] = [
  ['BẢNG TỔNG HỢP KẾT QUẢ SẢN XUẤT KINH DOANH NĂM 2026 (giả lập)'],
  ['TT', 'Tên công trình', 'Mã công trình', 'Chủ đầu tư', 'Ngày bắt đầu', 'Ngày kết thúc', 'Giá trị hợp đồng', 'Sản lượng', null, null, 'Doanh thu', null, null, 'Tạm ứng'],
  [null, null, null, null, null, null, null, 'Đến hết năm trước', 'Lũy kế năm nay', 'Tích lũy', 'Lũy kế hết năm trước', 'Tích lũy năm nay', 'Tích lũy', 'Dư ứng đầu kỳ', 'Hoàn ứng trong kỳ', 'Còn lại'],
];

describe('M32-16c: hàm thuần nhập số đầu kỳ từ Excel', () => {
  it('M32-16c: cấu hình cột mặc định theo docs/66 mục 7, CHUA-DOI-CHIEU; chữ cột → chỉ số; kiểm cấu hình', () => {
    expect(DEFAULT_OPENING_IMPORT_CONFIG.doiChieu).toBe('CHUA-DOI-CHIEU');
    expect(DEFAULT_OPENING_IMPORT_CONFIG.cot.maCongTrinh).toBe('C');
    expect(validateImportConfig(DEFAULT_OPENING_IMPORT_CONFIG)).toEqual([]);
    expect([columnIndex('A'), columnIndex('c'), columnIndex('Z'), columnIndex('AA'), columnIndex('A1'), columnIndex('')]).toEqual([0, 2, 25, 26, -1, -1]);
    const bad = openingImportConfigOf({ cot: { slLuyKeNam: 'H', noPhieuGia: '9' } });
    expect(bad.cot.maCongTrinh).toBe('C'); // thiếu thì lấy mặc định
    expect(validateImportConfig(bad).join(' ')).toContain('cùng cột H');
    expect(validateImportConfig(bad).join(' ')).toContain('"9"');
    expect(validateImportConfig({ ...DEFAULT_OPENING_IMPORT_CONFIG, cot: { ...DEFAULT_OPENING_IMPORT_CONFIG.cot, maCongTrinh: null } })).toContain('Phải có cột mã công trình.');
    expect(openingImportConfigOf({ dongBatDau: 0, doiChieu: 'X' })).toMatchObject({ dongBatDau: 1, doiChieu: 'CHUA-DOI-CHIEU', trangTinh: null });
  });

  it('M32-16c: ô tiền — số nguyên đồng; số lẻ từ công thức làm tròn nửa lên một lần tại ô; chữ kiểu Việt Nam; trống là 0', () => {
    expect(importMoney(null)).toBe(0n);
    expect(importMoney('')).toBe(0n);
    expect(importMoney('-')).toBe(0n);
    expect(importMoney(1234567)).toBe(1234567n);
    expect(importMoney(1234567.5)).toBe(1234568n);
    expect(importMoney(1234567.49)).toBe(1234567n);
    expect(importMoney(-2.5)).toBe(-3n);
    expect(importMoney('1.234.567')).toBe(1234567n);
    expect(importMoney('mười triệu')).toBeNull();
  });

  it('M32-16c: chỉ đọc dòng có mã khớp; bỏ dòng tổng nhóm, tiêu đề; quy đổi cột tạm ứng; báo mã không khớp và tạm ứng không khớp nhau', () => {
    const rows: Cell[][] = [
      ...HEADER,
      [null, 'Các công trình đang thi công', null, null, null, null, 5000 * 1_000_000, 900, 100],
      row('GA01', { slTruoc: 300, slNam: 50, dtTruoc: 280, dtNam: 40.4, duUng: 70, hoanUng: 5, conLai: 125, no: 70, ghiChu: 'đối chiếu CĐT' }),
      row('gb02', { duUng: 10, hoanUng: 5, conLai: 1 }),
      row('GX99', { slTruoc: 1 }),
      row('GC03'),
    ];
    const known = new Set(['GA01', 'GB02', 'GC03']);
    const { dong, khongKhop } = readOpeningRows(rows, DEFAULT_OPENING_IMPORT_CONFIG, known);
    expect(dong.map((r) => [r.dong, r.ma])).toEqual([[5, 'GA01'], [6, 'gb02'], [8, 'GC03']]);
    expect(khongKhop).toEqual([{ dong: 7, ma: 'GX99' }]);
    expect(dong[0]).toMatchObject({
      soLieu: { slDenHetNamTruoc: 300n, slLuyKeNam: 50n, dtDenHetNamTruoc: 280n, dtLuyKeNam: 40n, tuNhanTruocNam: 70n, tuHoanTruocNam: 0n, huTrongNam: 5n, tuNhanTrongNam: 60n, noPhieuGia: 70n },
      ghiChu: 'đối chiếu CĐT', loi: [],
    });
    expect(dong[1]!.loi.join(' ')).toContain('Tạm ứng còn lại nhỏ hơn');
    expect(dong[2]).toMatchObject({ soLieu: { slDenHetNamTruoc: 0n, tuNhanTrongNam: 0n }, loi: [] });
    const bad = readOpeningRows([row('GA01', { slNam: 'năm mươi' })], DEFAULT_OPENING_IMPORT_CONFIG, known);
    expect(bad.dong[0]!.loi[0]).toContain('Ô I1');

    const sheets = [{ name: 'Bìa', rows: [['Báo cáo giả lập']] as Cell[][] }, { name: 'Danh sách dự án', rows }];
    expect(pickSheet(sheets, DEFAULT_OPENING_IMPORT_CONFIG, known)?.name).toBe('Danh sách dự án');
    expect(pickSheet(sheets, { ...DEFAULT_OPENING_IMPORT_CONFIG, trangTinh: 'bìa' }, known)?.name).toBe('Bìa');
    expect(pickSheet(sheets, DEFAULT_OPENING_IMPORT_CONFIG, new Set(['GZ00']))).toBeNull();
  });
});

describe.skipIf(!hasDatabase)('M32-16c: nhập số đầu kỳ từ Excel qua API (PostgreSQL)', () => {
  let t: TestApp;
  let accountant: TestUser;
  let chiefAcc: TestUser;
  let siteChief: TestUser;
  const ids: Record<'a' | 'b' | 'c', string> = { a: '', b: '', c: '' };
  const codes: Record<'a' | 'b' | 'c', string> = { a: '', b: '', c: '' };

  async function workbook(lines: Cell[][]): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Ghi chú').addRow(['Tệp giả lập cho kiểm thử']);
    const ws = wb.addWorksheet('Danh sách dự án');
    for (const l of [...HEADER, [null, 'Các công trình đang thi công', null, null, null, null, 3000 * 1_000_000], ...lines]) ws.addRow(l);
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
  const upload = (user: TestUser, file: Buffer, ghi = false, ngayChot = '2026-03-31') => api(t.app, user).upload(`/so-dau-ky/nhap-excel${ghi ? '?ghi=1' : ''}`, file, 'danh-sach-du-an-gia-lap.xlsx', { ngayChot });
  const mil = (n: number) => n * 1_000_000;

  beforeAll(async () => {
    t = await createTestApp();
    for (const k of ['a', 'b', 'c'] as const) {
      ids[k] = await createProject(t.prisma, `Công trình giả lập M32-16c ${k}`);
      codes[k] = (await t.prisma.project.findUniqueOrThrow({ where: { id: ids[k] } })).code;
    }
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: ids.a }, { role: 'KE_TOAN', projectId: ids.b }]);
    chiefAcc = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    siteChief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: ids.a }]);
    // Dự án B đã có số đầu kỳ đã duyệt (đã khóa).
    await t.prisma.projectOpeningBalance.create({ data: { projectId: ids.b, cutoffDate: new Date('2026-03-31T00:00:00.000Z'), outputBeforeYear: 9n * M, status: 'DA_DUYET', createdById: chiefAcc.id, updatedById: chiefAcc.id, approvedById: chiefAcc.id, approvedAt: new Date() } });
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('M32-16c: đọc thử — dòng khớp thì GHI, dự án đã duyệt BỎ QUA, dự án ngoài phạm vi coi như mã không khớp; chưa ghi gì; chỉ huy trưởng không nhập được', async () => {
    const file = await workbook([
      row(codes.a, { slTruoc: mil(300), slNam: mil(50), dtTruoc: mil(280), dtNam: mil(40), duUng: mil(70), hoanUng: mil(5), conLai: mil(125), no: mil(70), ghiChu: 'Số giả lập' }),
      row(codes.b, { slTruoc: mil(1) }),
      row(codes.c, { slTruoc: mil(2) }),
    ]);
    await upload(siteChief, file).expect(403);
    await api(t.app, accountant).upload('/so-dau-ky/nhap-excel', file, 'x.xlsx', {}).expect(400); // thiếu ngày chốt
    const body = (await upload(accountant, file).expect(201)).body as { trangTinh: string; doiChieuMau: string; dong: { ma: string; trangThai: string; tenDuAn: string; soLieu: Record<string, string>; lyDo: string[] }[]; khongKhop: { ma: string }[]; loi: string[]; daGhi: boolean; soDongGhi: number };
    expect(body).toMatchObject({ trangTinh: 'Danh sách dự án', doiChieuMau: 'CHUA-DOI-CHIEU', daGhi: false, soDongGhi: 1, loi: [] });
    expect(body.dong.map((r) => [r.ma, r.trangThai])).toEqual([[codes.a, 'GHI'], [codes.b, 'BO_QUA']]);
    expect(body.dong[0]!.soLieu).toMatchObject({ slDenHetNamTruoc: (300n * M).toString(), tuNhanTruocNam: (70n * M).toString(), tuNhanTrongNam: (60n * M).toString(), noPhieuGia: (70n * M).toString() });
    expect(body.dong[1]!.lyDo.join(' ')).toContain('đã duyệt');
    expect(body.khongKhop.map((r) => r.ma)).toEqual([codes.c]); // không lộ tên dự án ngoài phạm vi
    expect(JSON.stringify(body)).not.toContain('M32-16c c');
    expect(await t.prisma.projectOpeningBalance.count({ where: { projectId: ids.a } })).toBe(0);
  });

  it('M32-16c: còn dòng lỗi thì `?ghi=1` không ghi dòng nào', async () => {
    const file = await workbook([row(codes.a, { slTruoc: 'ba trăm', no: mil(1) }), row(codes.b)]);
    const body = (await upload(accountant, file, true).expect(201)).body as { dong: { trangThai: string; lyDo: string[] }[]; loi: string[]; daGhi: boolean };
    expect(body.daGhi).toBe(false);
    expect(body.dong[0]).toMatchObject({ trangThai: 'LOI' });
    expect(body.dong[0]!.lyDo.join(' ')).toContain('không phải số tiền');
    expect(body.loi.join(' ')).toContain('chưa ghi dòng nào');
    // Nợ phiếu giá lớn hơn doanh thu tích lũy: lỗi kiểm số như màn hình.
    const over = (await upload(accountant, await workbook([row(codes.a, { dtTruoc: mil(10), no: mil(11) })]), true).expect(201)).body as { dong: { trangThai: string; lyDo: string[] }[]; daGhi: boolean };
    expect(over.daGhi).toBe(false);
    expect(over.dong[0]!.lyDo.join(' ')).toContain('Nợ trên phiếu giá');
    expect(await t.prisma.projectOpeningBalance.count({ where: { projectId: ids.a } })).toBe(0);
  });

  it('M32-16c: ghi — bản NHAP chờ kế toán trưởng duyệt, giữ số không có trong mẫu của bản nháp đang có, nhật ký NHAP_EXCEL; người nhập không tự duyệt', async () => {
    // Bản nháp có sẵn số không có trong mẫu (tổng tạm ứng theo hợp đồng, thanh toán lũy kế).
    await api(t.app, accountant).put(`/du-an/${ids.a}/so-dau-ky`, { ngayChot: '2026-01-31', tuTongHopDong: (7n * M).toString(), ttDenHetNamTruoc: (250n * M).toString() }).expect(200);
    const file = await workbook([row(codes.a, { slTruoc: mil(300), slNam: mil(50), dtTruoc: mil(280), dtNam: mil(40), duUng: mil(70), hoanUng: mil(5), conLai: mil(125), no: mil(70), ghiChu: 'Số giả lập' }), row(codes.b, { slTruoc: mil(1) })]);
    const body = (await upload(accountant, file, true).expect(201)).body as { daGhi: boolean; dong: { trangThai: string; lyDo: string[] }[] };
    expect(body.daGhi).toBe(true);
    expect(body.dong[0]!.lyDo.join(' ')).toContain('bản nháp đang có');
    const saved = (await api(t.app, chiefAcc).get(`/du-an/${ids.a}/so-dau-ky`).expect(200)).body as { ngayChot: string; trangThai: string; soLieu: Record<string, string>; duUngDauNam: string; ghiChu: string; nhatKy: { hanhDong: string }[] };
    expect(saved).toMatchObject({ ngayChot: '2026-03-31', trangThai: 'NHAP', duUngDauNam: (70n * M).toString(), ghiChu: 'Số giả lập' });
    expect(saved.soLieu).toMatchObject({ slDenHetNamTruoc: (300n * M).toString(), dtLuyKeNam: (40n * M).toString(), huTrongNam: (5n * M).toString(), tuNhanTrongNam: (60n * M).toString(), tuTongHopDong: (7n * M).toString(), ttDenHetNamTruoc: (250n * M).toString() });
    expect(saved.nhatKy.map((h) => h.hanhDong)).toEqual(['LAP', 'NHAP_EXCEL']);
    // Dự án B đã duyệt: không đổi.
    expect((await t.prisma.projectOpeningBalance.findUniqueOrThrow({ where: { projectId: ids.b } })).outputBeforeYear).toBe(9n * M);
    // Kế toán trưởng nhập lại cùng tệp thì không tự duyệt được; kế toán trưởng khác (người lập/sửa khác) mới duyệt.
    await upload(chiefAcc, file, true).expect(201);
    await api(t.app, chiefAcc).post(`/du-an/${ids.a}/so-dau-ky/duyet`).expect(403);
    const chief2 = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    await api(t.app, chief2).post(`/du-an/${ids.a}/so-dau-ky/duyet`).expect(201);
    // Đã duyệt rồi: nhập lại thì bỏ qua, không có dòng nào để ghi.
    const again = (await upload(accountant, file, true).expect(201)).body as { daGhi: boolean; loi: string[] };
    expect(again.daGhi).toBe(false);
    expect(again.loi).toContain('Không có dòng nào để ghi.');
  });

  it('M32-16c: cấu hình vị trí cột — kế toán xem, chỉ kế toán trưởng toàn công ty sửa; cột trùng bị từ chối; đổi cột thì đọc theo cột mới', async () => {
    const got = (await api(t.app, accountant).get('/cau-hinh/so-dau-ky-excel').expect(200)).body as { cot: Record<string, string>; macDinh: { doiChieu: string } };
    expect(got.macDinh.doiChieu).toBe('CHUA-DOI-CHIEU');
    await api(t.app, siteChief).get('/cau-hinh/so-dau-ky-excel').expect(403);
    await api(t.app, accountant).put('/cau-hinh/so-dau-ky-excel', { cot: { slDenHetNamTruoc: 'J' } }).expect(403);
    await api(t.app, chiefAcc).put('/cau-hinh/so-dau-ky-excel', { cot: { slDenHetNamTruoc: 'I' } }).expect(400);
    try {
      // Mẫu đặt sản lượng đến hết năm trước ở cột J (tích lũy) — đọc theo cột mới.
      const next = (await api(t.app, chiefAcc).put('/cau-hinh/so-dau-ky-excel', { cot: { slDenHetNamTruoc: 'J', slLuyKeNam: null } }).expect(200)).body as { cot: Record<string, string | null> };
      expect(next.cot).toMatchObject({ slDenHetNamTruoc: 'J', slLuyKeNam: null, maCongTrinh: 'C' });
      const line = row(codes.c, { slTruoc: mil(1), slNam: mil(2) });
      line[9] = mil(3);
      const body = (await upload(chiefAcc, await workbook([line])).expect(201)).body as { dong: { ma: string; soLieu: Record<string, string> }[] };
      expect(body.dong[0]!.soLieu.slDenHetNamTruoc).toBe((3n * M).toString());
      expect(body.dong[0]!.soLieu.slLuyKeNam).toBeUndefined();
    } finally {
      await api(t.app, chiefAcc).put('/cau-hinh/so-dau-ky-excel', DEFAULT_OPENING_IMPORT_CONFIG as unknown as object).expect(200);
    }
  });
});
