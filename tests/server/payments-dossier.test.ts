// M4-3 (docs/43): bộ hồ sơ theo cấu hình, xuất Excel và bản in, kỳ thầu phụ.
// Mục 6: bài 8 (PL-04: xuất Excel đúng định nghĩa cột cấu hình; tổng trong tệp bằng tổng trên hệ thống), bài 9 (chỉ huy
// trưởng xuất kỳ thầu phụ không thấy đơn giá giao thầu). Kèm: bộ hồ sơ theo loại giá (PL-03, TC-PL-009: phần trọn gói không
// đòi khối lượng chi tiết), cảnh báo thanh toán thầu phụ vượt khối lượng chủ đầu tư nghiệm thu.
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applicableItems, buildExportTable, DEFAULT_DOSSIER_CONFIG, DEFAULT_FORMS_CONFIG, dossierRows, DOSSIER_SETTING_KEY, FORMS_SETTING_KEY, HIDDEN_TEXT, percentText, subcontractCheck, sumColumn,
  type DossierContext, type ExportLine,
} from '../../app/server/src/payments/payment-dossier.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const Q = 10_000n;

describe('M4-3: hàm thuần', () => {
  const ctx = (change: Partial<DossierContext> = {}): DossierContext => ({ priceTypes: ['DON_GIA_CO_DINH'], fundingSource: null, direction: 'NHAN_THAU', hasVariation: false, hasPriceAdjustment: false, ...change });
  const codes = (c: DossierContext, config = DEFAULT_DOSSIER_CONFIG) => applicableItems(config, c).map((t) => t.ma);

  it('PL-03 (TC-PL-009): danh mục hồ sơ theo loại giá — hợp đồng trọn gói không đòi biên bản nghiệm thu khối lượng chi tiết; theo nguồn vốn, chiều, nội dung kỳ', () => {
    expect(DEFAULT_DOSSIER_CONFIG.trangThaiDoiChieu).toBe('CHUA-DOI-CHIEU');
    expect(codes(ctx())).toEqual(['BANG_GIA_TRI_KHOI_LUONG', 'GIAY_DE_NGHI', 'BIEN_BAN_NGHIEM_THU', 'TAI_LIEU_KHAC']);
    expect(codes(ctx({ priceTypes: ['TRON_GOI'] }))).toEqual(['BANG_GIA_TRI_KHOI_LUONG', 'GIAY_DE_NGHI', 'XAC_NHAN_TY_LE', 'TAI_LIEU_KHAC']);
    expect(codes(ctx({ priceTypes: ['TRON_GOI', 'THEO_THOI_GIAN'] }))).toEqual(['BANG_GIA_TRI_KHOI_LUONG', 'GIAY_DE_NGHI', 'BIEN_BAN_NGHIEM_THU', 'XAC_NHAN_TY_LE', 'TAI_LIEU_KHAC']);
    expect(codes(ctx({ hasVariation: true, hasPriceAdjustment: true }))).toEqual(['BANG_GIA_TRI_KHOI_LUONG', 'GIAY_DE_NGHI', 'BIEN_BAN_NGHIEM_THU', 'VAN_BAN_PHAT_SINH', 'CAN_CU_DIEU_CHINH_GIA', 'TAI_LIEU_KHAC']);
    // Tài liệu chỉ áp cho vốn đầu tư công, chỉ cho hợp đồng nhận thầu: là cấu hình, không viết cứng.
    const custom = { ...DEFAULT_DOSSIER_CONFIG, taiLieu: [{ ma: 'RIENG_VON_CONG', ten: 'Tài liệu riêng của vốn đầu tư công (giả lập)', batBuoc: true, nguon: 'TEP' as const, nguonVon: ['DAU_TU_CONG' as const], chieu: ['NHAN_THAU' as const] }] };
    expect(codes(ctx({ fundingSource: 'DAU_TU_CONG' }), custom)).toEqual(['RIENG_VON_CONG']);
    expect(codes(ctx({ fundingSource: 'TU_NHAN' }), custom)).toEqual([]);
    expect(codes(ctx(), custom)).toEqual([]); // chưa xác định nguồn vốn
    expect(codes(ctx({ fundingSource: 'DAU_TU_CONG', direction: 'GIAO_THAU' }), custom)).toEqual([]);
  });

  it('bộ hồ sơ của kỳ: tài liệu phần mềm tự xuất luôn có; tài liệu cần tệp thì thiếu cho tới khi gắn tệp còn tồn tại hoặc ghi không áp dụng', () => {
    const items = applicableItems(DEFAULT_DOSSIER_CONFIG, ctx({ priceTypes: ['TRON_GOI', 'DON_GIA_CO_DINH'] }));
    const empty = dossierRows(items, {}, new Set());
    expect(empty.taiLieu.map((t) => [t.ma, t.trangThai])).toEqual([['BANG_GIA_TRI_KHOI_LUONG', 'DU'], ['GIAY_DE_NGHI', 'DU'], ['BIEN_BAN_NGHIEM_THU', 'THIEU'], ['XAC_NHAN_TY_LE', 'THIEU'], ['TAI_LIEU_KHAC', 'THIEU']]);
    expect(empty).toMatchObject({ du: false, thieu: ['Biên bản nghiệm thu khối lượng của kỳ (đã ký)', 'Biên bản xác nhận tỷ lệ hoặc mốc hoàn thành của phần trọn gói'] }); // tài liệu không bắt buộc không tính là thiếu
    const entry = (change: object) => ({ tepId: null, khongApDung: false, ghiChu: null, capNhatBoi: null, capNhatLuc: null, ...change });
    const state = { BIEN_BAN_NGHIEM_THU: entry({ tepId: 'f1' }), XAC_NHAN_TY_LE: entry({ khongApDung: true, ghiChu: 'Kỳ này chưa tính phần trọn gói' }) };
    expect(dossierRows(items, state, new Set(['f1']))).toMatchObject({ du: true, thieu: [] });
    // Tệp đã bị xóa khỏi kỳ thì tài liệu trở lại thiếu.
    expect(dossierRows(items, state, new Set()).thieu).toEqual(['Biên bản nghiệm thu khối lượng của kỳ (đã ký)']);
  });

  const line = (change: Partial<ExportLine>): ExportLine => ({
    maHieu: 'AF.1', noiDung: 'Bê tông thân trụ', donVi: 'm3', cachTinh: 'KHOI_LUONG', khoiLuongHopDong: '800.0000', khoiLuongKyTruoc: '80.0000', khoiLuongKyNay: '70.0000', khoiLuongLuyKe: '150.0000', tyLeLuyKe: null,
    unitPrice: '2500000', lineValue: '2000000000', previousAmount: '200000000', amount: '175000000', cumulativeAmount: '375000000', ...change,
  });

  it('PL-04, M4 bài 8 (phần dựng bảng): cột theo đúng định nghĩa cấu hình; phần trọn gói không có khối lượng chi tiết; tổng lấy từ hệ thống và bằng tổng các dòng', () => {
    const lump = line({ maHieu: null, noiDung: 'Lán trại', donVi: 'trọn gói', cachTinh: 'TY_LE', khoiLuongHopDong: '1.0000', khoiLuongKyTruoc: null, khoiLuongKyNay: null, khoiLuongLuyKe: null, tyLeLuyKe: 3_333, unitPrice: '1000000001', lineValue: '1000000001', previousAmount: '0', amount: '333300000', cumulativeAmount: '333300000' });
    const totals = { GIA_TRI_HOP_DONG: 3_000_000_001n, TT_KY_TRUOC: 200_000_000n, TT_KY_NAY: 508_300_000n, TT_LUY_KE: 708_300_000n };
    const table = buildExportTable(DEFAULT_FORMS_CONFIG.bangGiaTri.cot, [line({}), lump], totals);
    expect(table.cot.map((c) => c.tieuDe)).toEqual(DEFAULT_FORMS_CONFIG.bangGiaTri.cot.map((c) => c.tieuDe));
    const cell = (row: number, source: string) => table.dong[row][table.cot.findIndex((c) => c.nguon === source)];
    expect(cell(0, 'STT')).toEqual({ loai: 'CHU', giaTri: '1' });
    expect(cell(0, 'KL_KY_NAY')).toEqual({ loai: 'KHOI_LUONG', giaTri: '70.0000' });
    expect(cell(0, 'TT_KY_NAY')).toEqual({ loai: 'TIEN', giaTri: '175000000' });
    // TC-PL-009: dòng trọn gói — mọi cột khối lượng và đơn giá để trống, có tỷ lệ hoàn thành lũy kế và thành tiền.
    expect(['KL_HOP_DONG', 'KL_KY_TRUOC', 'KL_KY_NAY', 'KL_LUY_KE', 'DON_GIA'].map((s) => cell(1, s).loai)).toEqual(['TRONG', 'TRONG', 'TRONG', 'TRONG', 'TRONG']);
    expect(cell(1, 'TY_LE_LUY_KE')).toEqual({ loai: 'CHU', giaTri: '33,33%' });
    expect(cell(1, 'TT_KY_NAY')).toEqual({ loai: 'TIEN', giaTri: '333300000' });
    expect(table.tong[0]).toEqual({ loai: 'CHU', giaTri: 'Tổng cộng' });
    for (const source of ['GIA_TRI_HOP_DONG', 'TT_KY_TRUOC', 'TT_KY_NAY', 'TT_LUY_KE'] as const) {
      expect(table.tong[table.cot.findIndex((c) => c.nguon === source)]).toEqual({ loai: 'TIEN', giaTri: totals[source].toString() });
      expect(sumColumn(table, source)).toBe(totals[source]);
    }
    // Cấu hình khác: chỉ bốn cột, đổi thứ tự và tiêu đề — bảng theo đúng cấu hình.
    const custom = buildExportTable([{ ma: 'a', tieuDe: 'Công việc', nguon: 'NOI_DUNG' }, { ma: 'b', tieuDe: 'Giá trị kỳ này', nguon: 'TT_KY_NAY', rong: 30 }], [line({})], totals);
    expect(custom.cot).toEqual([{ ma: 'a', tieuDe: 'Công việc', nguon: 'NOI_DUNG', rong: 16, so: false }, { ma: 'b', tieuDe: 'Giá trị kỳ này', nguon: 'TT_KY_NAY', rong: 30, so: true }]);
    expect(custom.dong).toEqual([[{ loai: 'CHU', giaTri: 'Bê tông thân trụ' }, { loai: 'TIEN', giaTri: '175000000' }]]);
    expect(percentText(1_250)).toBe('12,5%');
    expect(percentText(10_000)).toBe('100%');
  });

  it('M4 bài 9, bài 10 (phần dựng bảng): dòng bị che thì ô tiền ghi "không có quyền xem", không cộng được tổng; số rất lớn giữ chính xác đến từng đồng', () => {
    const hidden = line({ unitPrice: null, lineValue: null, previousAmount: null, amount: null, cumulativeAmount: null, daCheDonGia: true });
    const table = buildExportTable(DEFAULT_FORMS_CONFIG.bangGiaTri.cot, [hidden], null);
    const at = (source: string) => table.cot.findIndex((c) => c.nguon === source);
    expect(['DON_GIA', 'GIA_TRI_HOP_DONG', 'TT_KY_TRUOC', 'TT_KY_NAY', 'TT_LUY_KE'].map((s) => table.dong[0][at(s)].loai)).toEqual(['CHE', 'CHE', 'CHE', 'CHE', 'CHE']);
    expect(table.dong[0][at('KL_KY_NAY')]).toEqual({ loai: 'KHOI_LUONG', giaTri: '70.0000' }); // khối lượng vẫn thấy
    expect(table.tong[at('TT_KY_NAY')]).toEqual({ loai: 'CHE' });
    expect(sumColumn(table, 'TT_KY_NAY')).toBeNull();
    expect(JSON.stringify(table)).not.toMatch(/2500000|175000000/);
    // 121.932.631.211.401 × 200 dòng ≈ 2,4 × 10^16 đồng: vượt khoảng số nguyên chính xác của số thực.
    const big = Array.from({ length: 200 }, (_, i) => line({ amount: (121_932_631_211_401n + BigInt(i)).toString() }));
    const total = big.reduce((sum, l) => sum + BigInt(l.amount!), 0n);
    const bigTable = buildExportTable(DEFAULT_FORMS_CONFIG.bangGiaTri.cot, big, { TT_KY_NAY: total });
    expect(sumColumn(bigTable, 'TT_KY_NAY')).toBe(total);
    expect(total > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(bigTable.tong[at('TT_KY_NAY')]).toEqual({ loai: 'TIEN', giaTri: '24386526242300100' });
  });

  it('kỳ thầu phụ: lũy kế thanh toán thầu phụ vượt khối lượng chủ đầu tư đã nghiệm thu trên dòng cha thì cảnh báo, không chặn', () => {
    const result = subcontractCheck(new Map([['a', 120n * Q], ['b', 10n * Q]]), new Map([['a', 100n * Q], ['b', 10n * Q]]), (key) => (key === 'a' ? 'Bê tông thân trụ' : 'Cốt thép'));
    expect(result.dong).toEqual([
      { dongChaLineKey: 'a', noiDung: 'Bê tông thân trụ', thanhToanThauPhu: '120.0000', chuDauTuNghiemThu: '100.0000', vuot: true },
      { dongChaLineKey: 'b', noiDung: 'Cốt thép', thanhToanThauPhu: '10.0000', chuDauTuNghiemThu: '10.0000', vuot: false },
    ]);
    expect(result.canhBao).toEqual(['Dòng "Bê tông thân trụ": lũy kế thanh toán cho thầu phụ 120.0000 vượt khối lượng chủ đầu tư đã nghiệm thu 100.0000.']);
    expect(subcontractCheck(new Map([['c', Q]]), new Map(), () => 'Dòng chưa nghiệm thu').canhBao).toHaveLength(1);
  });
});

describe.skipIf(!hasDatabase)('M4-3: bộ hồ sơ, xuất Excel, kỳ thầu phụ (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let editor: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let chief: TestUser;
  let admin: TestUser;
  let outsider: TestUser;
  let contractId: string;
  let subContractId: string;
  let lineA: string;
  let lineLump: string;
  let subLine: string;
  let period: string;
  let subPeriod: string;
  let counter = 0;

  const accept = async (hopDongId: string, ngay: string, dong: { dongBoqKey: string; khoiLuong: string }[]) => {
    const record = await api(t.app, engineer).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, { hopDongId, loai: 'CONG_VIEC', so: `BB-HS-${++counter}`, ngay, viTri: 'Trụ T2', ketLuan: 'DAT', tonTai: null, dong }).expect(201);
    await api(t.app, engineer).post(`/nghiem-thu/bien-ban/${record.body.id}/trinh-ky`).expect(201);
    expect((await api(t.app, chief).post(`/nghiem-thu/bien-ban/${record.body.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' }).expect(201)).body.status).toBe('DA_KY');
  };
  /** Tải tệp Excel của kỳ rồi đọc lại bằng ExcelJS. */
  const excel = async (user: TestUser, periodId: string) => {
    const file = await api(t.app, user)
      .get(`/thanh-toan/ky/${periodId}/xuat-excel`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.body as ArrayBuffer);
    const rows = (sheet: number) => (wb.worksheets[sheet].getSheetValues() as unknown[][]).filter(Boolean).map((r) => (r as unknown[]).slice(1));
    return { wb, table: rows(0), request: rows(1), text: wb.worksheets.flatMap((ws) => (ws.getSheetValues() as unknown[][]).flat().map(String)).join(' | ') };
  };

  beforeAll(async () => {
    t = await createTestApp();
    await t.prisma.appSetting.deleteMany({ where: { key: { in: [DOSSIER_SETTING_KEY, FORMS_SETTING_KEY] } } });
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (bộ hồ sơ)');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (bộ hồ sơ)');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    outsider = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: otherProjectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (bộ hồ sơ)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập, bộ hồ sơ)', ['THANH_VIEN_LIEN_DANH'], true);
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập (bộ hồ sơ)', ['THAU_PHU']);
    const main = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-HS-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH', thuTu: 1 }, { ma: 'P2', ten: 'Hạng mục chung', loaiGia: 'TRON_GOI', thuTu: 2 }],
    });
    contractId = main.id;
    const add = async (versionId: string, body: Record<string, unknown>) => (await api(t.app, editor).post(`/phien-ban/${versionId}/boq`, body).expect(201)).body.lineKey as string;
    const [p1, p2] = [main.parts.find((p) => p.code === 'P1')!, main.parts.find((p) => p.code === 'P2')!];
    lineA = await add(main.versions[0].id, { phanId: p1.id, maHieu: 'AF.GL-01', noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000' });
    await add(main.versions[0].id, { phanId: p1.id, noiDung: 'Cốt thép thân trụ', donVi: 'tấn', khoiLuong: '300', donGia: '1234567' });
    lineLump = await add(main.versions[0].id, { phanId: p2.id, noiDung: 'Lán trại, đường công vụ', donVi: 'trọn gói', khoiLuong: '1', donGia: '1000000001' });
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    const sub = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'GIAO_THAU', so: 'HĐTP-HS-01', ngayKy: '2026-08-15', benGiaoId: self.id, benNhanId: subPartner.id, giaTri: '420000000', hopDongChaId: main.id,
      phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    subContractId = sub.id;
    subLine = await add(sub.versions[0].id, { phanId: sub.parts[0].id, noiDung: 'Bê tông thân trụ (giao thầu)', donVi: 'm3', khoiLuong: '200', donGia: '2100000', dongChaLineKey: lineA });
    await activateViaApi(t.app, editor, director, sub.versions[0].id, { ngayHieuLuc: '2026-08-15' });
    await api(t.app, chief).put(`/du-an/${projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } }).expect(200);
    // Chủ đầu tư nghiệm thu 100 m3 trên dòng A; thầu phụ được nghiệm thu 60 m3 trên dòng giao thầu của dòng A.
    await accept(contractId, '2026-09-20', [{ dongBoqKey: lineA, khoiLuong: '100.5' }]);
    await accept(subContractId, '2026-09-20', [{ dongBoqKey: subLine, khoiLuong: '60' }]);
    period = (await api(t.app, editor).post(`/hop-dong/${contractId}/thanh-toan/ky`, { tuNgay: '2026-09-01', denNgay: '2026-09-30' }).expect(201)).body.id;
    await api(t.app, editor).put(`/thanh-toan/ky/${period}`, { dong: [{ dongBoqKey: lineA, khoiLuong: '100.5' }, { dongBoqKey: lineLump, tyLeLuyKe: 3_333 }] }).expect(200);
    subPeriod = (await api(t.app, editor).post(`/hop-dong/${subContractId}/thanh-toan/ky`, { tuNgay: '2026-09-01', denNgay: '2026-09-30' }).expect(201)).body.id;
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: { in: [DOSSIER_SETTING_KEY, FORMS_SETTING_KEY] } } });
    await t?.close();
  });

  it('PL-04, M4 bài 8: xuất Excel đúng định nghĩa cột cấu hình; tổng trong tệp bằng tổng trên hệ thống; ghi rõ chưa đối chiếu mẫu nhà nước', async () => {
    const view = (await api(t.app, editor).get(`/thanh-toan/ky/${period}`).expect(200)).body;
    expect(view.tong.giaTriKyNay).toBe('584550000'); // 100,5 × 2.500.000 + 33,33% × 1.000.000.001
    expect(view.dossier).toBeUndefined(); // trạng thái bộ hồ sơ chỉ trả qua /ho-so

    const file = await excel(editor, period);
    expect(file.wb.worksheets.map((ws) => ws.name)).toEqual(['Bảng giá trị khối lượng', 'Giấy đề nghị']);
    expect(file.table[0][0]).toBe('Bảng xác định giá trị khối lượng hoàn thành');
    expect(file.table[1][0]).toBe('Hợp đồng HĐ-HS-01 — kỳ 1 (từ 2026-09-01 đến 2026-09-30)');
    expect(file.text).toContain('chưa đối chiếu với mẫu nhà nước (CHUA-DOI-CHIEU)');
    const header = file.table.findIndex((r) => r[0] === 'STT');
    expect(file.table[header]).toEqual(DEFAULT_FORMS_CONFIG.bangGiaTri.cot.map((c) => c.tieuDe));
    const col = (source: string) => DEFAULT_FORMS_CONFIG.bangGiaTri.cot.findIndex((c) => c.nguon === source);
    const body = file.table.slice(header + 1);
    const total = body.at(-1)!;
    const lines = body.slice(0, -1);
    expect(lines).toHaveLength(3);
    expect(lines.map((r) => r[col('NOI_DUNG')])).toEqual(['Bê tông thân trụ C30', 'Cốt thép thân trụ', 'Lán trại, đường công vụ']);
    expect(lines[0].slice(col('KL_HOP_DONG'), col('KL_LUY_KE') + 1)).toEqual([800, 0, 100.5, 100.5]);
    expect(lines[0][col('DON_GIA')]).toBe(2_500_000);
    // TC-PL-009: dòng trọn gói không có khối lượng chi tiết, có tỷ lệ hoàn thành lũy kế.
    expect(lines[2][col('KL_KY_NAY')] ?? '').toBe('');
    expect(lines[2][col('TY_LE_LUY_KE')]).toBe('33,33%');
    // Tổng trong tệp = tổng của hệ thống = cộng lại các ô của tệp, đến từng đồng.
    expect(total[0]).toBe('Tổng cộng');
    for (const [source, system] of [['TT_KY_NAY', view.tong.giaTriKyNay], ['TT_KY_TRUOC', view.tong.luyKeKyTruoc], ['TT_LUY_KE', view.tong.luyKeDenKyNay]] as const) {
      expect(String(total[col(source)])).toBe(system);
      expect(lines.reduce((sum, r) => sum + BigInt(r[col(source)] as number), 0n).toString()).toBe(system);
    }
    expect(total[col('GIA_TRI_HOP_DONG')]).toBe(2_000_000_000 + 370_370_100 + 1_000_000_001);
    // Giấy đề nghị: các dòng theo cấu hình, số lấy từ tổng hợp kỳ của hệ thống.
    const requestRows = file.request.filter((r) => typeof r[1] === 'number');
    expect(requestRows.map((r) => r[0])).toEqual(DEFAULT_FORMS_CONFIG.giayDeNghi.dong.map((d) => d.nhan));
    expect(String(requestRows.find((r) => r[0] === 'Giá trị đề nghị thanh toán kỳ này')![1])).toBe(view.tongHop.giaTriDeNghi);
    expect(requestRows.find((r) => r[0] === 'Giá trị thực hiện kỳ này')![1]).toBe(584_550_000);

    // Bản in dùng cùng bảng với tệp Excel.
    const print = (await api(t.app, editor).get(`/thanh-toan/ky/${period}/ban-in`).expect(200)).body;
    expect(print).toMatchObject({ bieuMau: { phienBan: 0, trangThaiDoiChieu: 'CHUA-DOI-CHIEU' }, hopDong: { so: 'HĐ-HS-01', benGiao: 'Chủ đầu tư giả lập (bộ hồ sơ)' }, ky: { so: 1, tuNgay: '2026-09-01', trangThai: 'NHAP' } });
    expect(print.bang.tong[col('TT_KY_NAY')]).toEqual({ loai: 'TIEN', giaTri: '584550000' });
    expect(print.giayDeNghi.find((d: { ma: string }) => d.ma === 'deNghi').soTien).toBe(view.tongHop.giaTriDeNghi);
    await api(t.app, outsider).get(`/thanh-toan/ky/${period}/xuat-excel`).expect(404);
    await api(t.app, outsider).get(`/thanh-toan/ky/${period}/ban-in`).expect(404);
  });

  it('PL-04: định nghĩa cột là cấu hình có phiên bản — quản trị đổi cột thì tệp xuất theo cột mới; người khác không đổi được; không tự đổi được trạng thái đối chiếu', async () => {
    const before = (await api(t.app, editor).get('/cau-hinh/thanh-toan/bieu-mau').expect(200)).body;
    expect(before).toMatchObject({ phienBan: 0, trangThaiDoiChieu: 'CHUA-DOI-CHIEU' });
    expect(before.nguonCot.TT_KY_NAY).toBe('Thành tiền kỳ này');
    const config = {
      bangGiaTri: { ten: 'Bảng giá trị khối lượng theo mẫu riêng (giả lập)', cot: [{ ma: 'viec', tieuDe: 'Công việc', nguon: 'NOI_DUNG', rong: 40 }, { ma: 'kl', tieuDe: 'Khối lượng kỳ này', nguon: 'KL_KY_NAY' }, { ma: 'tt', tieuDe: 'Giá trị kỳ này (đồng)', nguon: 'TT_KY_NAY' }] },
      giayDeNghi: { ten: 'Đề nghị thanh toán (giả lập)', dong: [{ ma: 'deNghi', nhan: 'Số tiền đề nghị', nguon: 'GIA_TRI_DE_NGHI' }] },
    };
    await api(t.app, editor).put('/cau-hinh/thanh-toan/bieu-mau', config).expect(403);
    await api(t.app, admin).put('/cau-hinh/thanh-toan/bieu-mau', { ...config, bangGiaTri: { ...config.bangGiaTri, cot: [{ ma: 'x', tieuDe: 'Cột lạ', nguon: 'KHONG_CO' }] } }).expect(400);
    await api(t.app, admin).put('/cau-hinh/thanh-toan/bieu-mau', { ...config, bangGiaTri: { ...config.bangGiaTri, cot: [config.bangGiaTri.cot[0], config.bangGiaTri.cot[0]] } }).expect(400); // trùng mã cột
    // Gửi kèm trạng thái "đã đối chiếu" cũng không có tác dụng: trạng thái pháp lý không tự đổi qua đường này.
    const saved = (await api(t.app, admin).put('/cau-hinh/thanh-toan/bieu-mau', { ...config, trangThaiDoiChieu: 'DA-DOI-CHIEU' }).expect(200)).body;
    expect(saved).toMatchObject({ phienBan: 1, trangThaiDoiChieu: 'CHUA-DOI-CHIEU' });

    const file = await excel(editor, period);
    expect(file.table[0][0]).toBe('Bảng giá trị khối lượng theo mẫu riêng (giả lập)');
    expect(file.text).toContain('phiên bản 1');
    const header = file.table.findIndex((r) => r[0] === 'Công việc');
    expect(file.table[header]).toEqual(['Công việc', 'Khối lượng kỳ này', 'Giá trị kỳ này (đồng)']);
    expect(file.table.at(-1)).toEqual(['Tổng cộng', '', 584_550_000]);
    expect(file.request.filter((r) => typeof r[1] === 'number').map((r) => r[0])).toEqual(['Số tiền đề nghị']);
    expect((await api(t.app, admin).put('/cau-hinh/thanh-toan/bieu-mau', config).expect(200)).body.phienBan).toBe(2);
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'AppSetting', entityId: FORMS_SETTING_KEY } });
    expect(audit).toHaveLength(2);
    await t.prisma.appSetting.deleteMany({ where: { key: FORMS_SETTING_KEY } });
  });

  it('M4 bài 9: chỉ huy trưởng xuất kỳ thầu phụ không thấy đơn giá giao thầu, thành tiền, số tổng — cả tệp Excel và bản in; người có quyền thì thấy', async () => {
    const forDirector = await excel(director, subPeriod);
    expect(forDirector.text).toContain('2100000');
    expect(forDirector.text).toContain('126000000'); // 60 × 2.100.000

    const forChief = await excel(chief, subPeriod);
    expect(forChief.text).toContain('Bê tông thân trụ (giao thầu)');
    expect(forChief.text).toContain(HIDDEN_TEXT);
    expect(forChief.text).not.toMatch(/2100000|126000000|420000000/);
    const header = forChief.table.findIndex((r) => r[0] === 'STT');
    const col = (source: string) => DEFAULT_FORMS_CONFIG.bangGiaTri.cot.findIndex((c) => c.nguon === source);
    const [row, total] = forChief.table.slice(header + 1);
    expect(row[col('KL_KY_NAY')]).toBe(60); // khối lượng vẫn thấy
    expect(['DON_GIA', 'GIA_TRI_HOP_DONG', 'TT_KY_NAY', 'TT_LUY_KE'].map((s) => row[col(s)])).toEqual([HIDDEN_TEXT, HIDDEN_TEXT, HIDDEN_TEXT, HIDDEN_TEXT]);
    expect(total[col('TT_KY_NAY')]).toBe(HIDDEN_TEXT);
    expect(forChief.request.flat().join(' ')).toContain(`Số tiền của kỳ: ${HIDDEN_TEXT}`);

    const print = (await api(t.app, chief).get(`/thanh-toan/ky/${subPeriod}/ban-in`).expect(200)).body;
    expect(print).toMatchObject({ giayDeNghi: null, daCheDonGia: true });
    expect(print.bang.dong[0][col('DON_GIA')]).toEqual({ loai: 'CHE' });
    expect(JSON.stringify(print)).not.toMatch(/2100000|126000000|420000000/);
    // Được cấp quyền riêng xem đơn giá giao thầu thì thấy.
    await t.prisma.permissionGrant.create({ data: { userId: chief.id, projectId, permission: 'XEM_DON_GIA_GIAO_THAU' } });
    expect((await excel(chief, subPeriod)).text).toContain('126000000');
    await t.prisma.permissionGrant.deleteMany({ where: { userId: chief.id, permission: 'XEM_DON_GIA_GIAO_THAU' } });
    // Kỳ của hợp đồng nhận thầu: chỉ huy trưởng xuất được như xem BOQ của hợp đồng chính.
    expect((await excel(chief, period)).text).toContain('584550000');
  });

  it('PL-03: bộ hồ sơ của kỳ theo danh mục cấu hình — tài liệu theo loại giá, gắn tệp của chính kỳ đó, ghi không áp dụng phải có lý do; thiếu chỉ hiển thị', async () => {
    const first = (await api(t.app, chief).get(`/thanh-toan/ky/${period}/ho-so`).expect(200)).body;
    expect(first.danhMuc).toEqual({ phienBan: 0, trangThaiDoiChieu: 'CHUA-DOI-CHIEU' });
    // Hợp đồng có cả phần theo đơn giá và phần trọn gói: cần cả biên bản nghiệm thu khối lượng và xác nhận tỷ lệ.
    expect(first.taiLieu.map((x: { ma: string; trangThai: string }) => [x.ma, x.trangThai])).toEqual([['BANG_GIA_TRI_KHOI_LUONG', 'DU'], ['GIAY_DE_NGHI', 'DU'], ['BIEN_BAN_NGHIEM_THU', 'THIEU'], ['XAC_NHAN_TY_LE', 'THIEU'], ['TAI_LIEU_KHAC', 'THIEU']]);
    expect(first).toMatchObject({ du: false, thieu: ['Biên bản nghiệm thu khối lượng của kỳ (đã ký)', 'Biên bản xác nhận tỷ lệ hoặc mốc hoàn thành của phần trọn gói'] });
    // Kỳ thầu phụ chỉ có phần theo đơn giá: không đòi xác nhận tỷ lệ của phần trọn gói.
    expect((await api(t.app, editor).get(`/thanh-toan/ky/${subPeriod}/ho-so`).expect(200)).body.taiLieu.map((x: { ma: string }) => x.ma)).toEqual(['BANG_GIA_TRI_KHOI_LUONG', 'GIAY_DE_NGHI', 'BIEN_BAN_NGHIEM_THU', 'TAI_LIEU_KHAC']);
    await api(t.app, outsider).get(`/thanh-toan/ky/${period}/ho-so`).expect(404);

    // Tải tệp cho kỳ: chỉ người lập kỳ; tệp của kỳ khác không gắn được.
    const upload = (user: TestUser, id: string) => api(t.app, user).upload('/tep', Buffer.from(`bien-ban-gia-lap-${id}`), 'bien-ban-nghiem-thu.pdf', { doiTuong: 'PaymentPeriod', doiTuongId: id });
    await upload(chief, period).expect(403);
    const fileId = (await upload(editor, period).expect(201)).body.id as string;
    const otherFile = (await upload(editor, subPeriod).expect(201)).body.id as string;
    await api(t.app, chief).put(`/thanh-toan/ky/${period}/ho-so/BIEN_BAN_NGHIEM_THU`, { tepId: fileId }).expect(403);
    await api(t.app, editor).put(`/thanh-toan/ky/${period}/ho-so/BIEN_BAN_NGHIEM_THU`, { tepId: otherFile }).expect(400);
    await api(t.app, editor).put(`/thanh-toan/ky/${period}/ho-so/KHONG_CO`, { tepId: fileId }).expect(404);
    await api(t.app, editor).put(`/thanh-toan/ky/${period}/ho-so/BANG_GIA_TRI_KHOI_LUONG`, { tepId: fileId }).expect(400); // phần mềm tự xuất
    expect((await api(t.app, editor).get(`/thanh-toan/ky/${period}/ho-so`).expect(200)).body.tepChuaGan.map((f: { id: string }) => f.id)).toEqual([fileId]);
    const attached = (await api(t.app, editor).put(`/thanh-toan/ky/${period}/ho-so/BIEN_BAN_NGHIEM_THU`, { tepId: fileId, ghiChu: 'Biên bản BB-HS-1' }).expect(200)).body;
    expect(attached.taiLieu.find((x: { ma: string }) => x.ma === 'BIEN_BAN_NGHIEM_THU')).toMatchObject({ trangThai: 'DU', ghiChu: 'Biên bản BB-HS-1', tep: { id: fileId, fileName: 'bien-ban-nghiem-thu.pdf' } });
    expect(attached).toMatchObject({ du: false, thieu: ['Biên bản xác nhận tỷ lệ hoặc mốc hoàn thành của phần trọn gói'], tepChuaGan: [] });
    // Tài liệu bắt buộc ghi "không áp dụng" phải có lý do.
    await api(t.app, editor).put(`/thanh-toan/ky/${period}/ho-so/XAC_NHAN_TY_LE`, { khongApDung: true }).expect(400);
    const complete = (await api(t.app, editor).put(`/thanh-toan/ky/${period}/ho-so/XAC_NHAN_TY_LE`, { khongApDung: true, ghiChu: 'Chủ đầu tư xác nhận tỷ lệ ngay trên bảng giá trị (giả lập)' }).expect(200)).body;
    expect(complete).toMatchObject({ du: true, thieu: [] });
    expect(complete.taiLieu.find((x: { ma: string }) => x.ma === 'XAC_NHAN_TY_LE').trangThai).toBe('KHONG_AP_DUNG');
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'PaymentPeriod', entityId: period, action: 'SUA_HO_SO' } });
    expect(audit).toHaveLength(2);

    // Kỳ có phát sinh đã duyệt thì bộ hồ sơ đòi thêm văn bản duyệt phát sinh (TC-PL-018).
    // M11-4: phát sinh không còn nhập tay qua API; ở đây dựng số của dữ liệu cũ (kỳ lập trước khi có sổ thay đổi hợp đồng).
    await t.prisma.paymentPeriod.update({ where: { id: period }, data: { variationAmount: 10_000_000n, variationBasis: 'Quyết định duyệt phát sinh giả lập số 01' } });
    const withVariation = (await api(t.app, editor).get(`/thanh-toan/ky/${period}/ho-so`).expect(200)).body;
    expect(withVariation.taiLieu.find((x: { ma: string }) => x.ma === 'VAN_BAN_PHAT_SINH')).toMatchObject({ batBuoc: true, trangThai: 'THIEU' });
    expect(withVariation).toMatchObject({ du: false, thieu: ['Văn bản duyệt phát sinh'] });
    // Thiếu hồ sơ không chặn luồng: kỳ vẫn trình duyệt được (chỉ hiển thị).
    expect((await api(t.app, editor).post(`/thanh-toan/ky/${period}/trinh-duyet`).expect(201)).body.status).toBe('CHO_DUYET');
  });

  it('PL-03: danh mục hồ sơ là cấu hình có phiên bản — quản trị sửa thì bộ hồ sơ của kỳ theo danh mục mới', async () => {
    const taiLieu = [
      { ma: 'BANG_GIA_TRI_KHOI_LUONG', ten: 'Bảng xác định giá trị khối lượng hoàn thành', batBuoc: true, nguon: 'PHAN_MEM' },
      { ma: 'HOA_DON', ten: 'Hóa đơn của kỳ (giả lập)', batBuoc: true, nguon: 'TEP', chieu: ['GIAO_THAU'] },
    ];
    await api(t.app, director).put('/cau-hinh/thanh-toan/ho-so', { taiLieu }).expect(403);
    await api(t.app, admin).put('/cau-hinh/thanh-toan/ho-so', { taiLieu: [taiLieu[0], taiLieu[0]] }).expect(400);
    expect((await api(t.app, admin).put('/cau-hinh/thanh-toan/ho-so', { taiLieu }).expect(200)).body).toMatchObject({ phienBan: 1, trangThaiDoiChieu: 'CHUA-DOI-CHIEU' });
    const main = (await api(t.app, editor).get(`/thanh-toan/ky/${period}/ho-so`).expect(200)).body;
    expect(main).toMatchObject({ danhMuc: { phienBan: 1 }, du: true });
    expect(main.taiLieu.map((x: { ma: string }) => x.ma)).toEqual(['BANG_GIA_TRI_KHOI_LUONG']);
    expect((await api(t.app, editor).get(`/thanh-toan/ky/${subPeriod}/ho-so`).expect(200)).body).toMatchObject({ du: false, thieu: ['Hóa đơn của kỳ (giả lập)'] });
    await t.prisma.appSetting.deleteMany({ where: { key: DOSSIER_SETTING_KEY } });
    expect((await api(t.app, editor).get('/cau-hinh/thanh-toan/ho-so').expect(200)).body.phienBan).toBe(0);
  });

  it('kỳ thầu phụ: lũy kế thanh toán cho thầu phụ vượt khối lượng chủ đầu tư đã nghiệm thu trên dòng cha thì cảnh báo, không chặn; chỉ có khối lượng', async () => {
    expect((await api(t.app, editor).get(`/thanh-toan/ky/${period}/doi-chieu-thau-phu`).expect(200)).body).toEqual({ apDung: false, dong: [], canhBao: [] });
    // Kỳ 1 của thầu phụ: 60 m3, chủ đầu tư đã nghiệm thu 100,5 m3 trên dòng cha → chưa vượt.
    const ok = (await api(t.app, chief).get(`/thanh-toan/ky/${subPeriod}/doi-chieu-thau-phu`).expect(200)).body;
    expect(ok).toEqual({ apDung: true, dong: [{ dongChaLineKey: lineA, noiDung: 'Bê tông thân trụ C30', thanhToanThauPhu: '60.0000', chuDauTuNghiemThu: '100.5000', vuot: false }], canhBao: [] });
    // Tháng 10 thầu phụ được nghiệm thu thêm 50 m3 (lũy kế 110) trong khi chủ đầu tư chưa nghiệm thu thêm.
    await accept(subContractId, '2026-10-20', [{ dongBoqKey: subLine, khoiLuong: '50' }]);
    const second = (await api(t.app, editor).post(`/hop-dong/${subContractId}/thanh-toan/ky`, { tuNgay: '2026-10-01', denNgay: '2026-10-31' }).expect(201)).body; // không chặn
    const over = (await api(t.app, chief).get(`/thanh-toan/ky/${second.id}/doi-chieu-thau-phu`).expect(200)).body;
    expect(over.dong).toEqual([{ dongChaLineKey: lineA, noiDung: 'Bê tông thân trụ C30', thanhToanThauPhu: '110.0000', chuDauTuNghiemThu: '100.5000', vuot: true }]);
    expect(over.canhBao).toEqual(['Dòng "Bê tông thân trụ C30": lũy kế thanh toán cho thầu phụ 110.0000 vượt khối lượng chủ đầu tư đã nghiệm thu 100.5000.']);
    expect(JSON.stringify(over)).not.toMatch(/2100000|105000000/);
    // Kỳ 1 chỉ tính đến ngày cuối kỳ 1: vẫn chưa vượt.
    expect((await api(t.app, chief).get(`/thanh-toan/ky/${subPeriod}/doi-chieu-thau-phu`).expect(200)).body.canhBao).toEqual([]);
    await api(t.app, outsider).get(`/thanh-toan/ky/${second.id}/doi-chieu-thau-phu`).expect(404);
  });
});
