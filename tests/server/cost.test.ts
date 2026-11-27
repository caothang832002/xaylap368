// M12-5 (docs/48 mục 3.2, 4.7, 4.8, 5): chi phí dự án — khoản mục cấu hình, dự toán nội bộ có phiên bản và duyệt, khởi tạo từ
// BOQ, nhập Excel, sổ chi phí ghi tay và đảo, quyền CHI_PHI_*. Mục 7: phần quyền của bài bắt buộc số 12 (chỉ huy trưởng nhận
// `null` ở mọi số tiền chi phí; người ngoài dự án không thấy gì; sổ chi phí không sửa, không xóa được qua API).
// Không có quy tắc pháp lý nào ở việc này (khoản mục là cấu hình nội bộ; PL-51 mới là đề xuất, CHUA-DOI-CHIEU).
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  budgetAmountFromBoq, budgetAmountFromQuantity, cellMoney, codeDescendants, codeOutline, costConfigOf, DEFAULT_COST_CONFIG, effectiveBudgetAt, findBudgetTable, findEntryTable, sumBudgetLines,
} from '../../app/server/src/cost/cost-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

async function xlsx(rows: (string | number | null)[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Bảng');
  for (const row of rows) ws.addRow(row);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('M12-5: hàm thuần của chi phí', () => {
  it('cấu hình chi phí: thiếu hoặc hỏng thì dùng mặc định (kho xuất → VL, thầu phụ → TP, hóa đơn nhà cung cấp → VL; 90% sắp vượt, 100% vượt)', () => {
    expect(costConfigOf(null)).toEqual(DEFAULT_COST_CONFIG);
    expect(DEFAULT_COST_CONFIG).toMatchObject({ khoanMucTheoNguon: { KHO_XUAT: 'VL', THAU_PHU: 'TP', HOA_DON_NCC: 'VL' }, nguongSapVuotPhanVan: 9000, nguongVuotPhanVan: 10_000 });
    expect(costConfigOf({ nguongSapVuotPhanVan: 8000 })).toMatchObject({ nguongSapVuotPhanVan: 8000, nguongVuotPhanVan: 10_000 });
    expect(costConfigOf({ nguongSapVuotPhanVan: 11_000, nguongVuotPhanVan: 10_000 })).toEqual(DEFAULT_COST_CONFIG); // "vượt" thấp hơn "sắp vượt": hỏng
    expect(costConfigOf({ khoanMucTheoNguon: { KHO_XUAT: '' } })).toEqual(DEFAULT_COST_CONFIG);
  });

  it('cây khoản mục: cha trước con, anh em theo thứ tự; tìm khoản mục con; dữ liệu vòng lặp không làm treo', () => {
    const c = (id: string, parentId: string | null, sortOrder: number) => ({ id, parentId, sortOrder, code: id.toUpperCase() });
    const codes = [c('vl2', 'vl', 2), c('tp', null, 2), c('vl', null, 1), c('vl1', 'vl', 1), c('vl1a', 'vl1', 1), c('moCoi', 'khongCon', 9)];
    expect(codeOutline(codes).map((r) => `${r.node.id}:${r.level}`)).toEqual(['vl:1', 'vl1:2', 'vl1a:3', 'vl2:2', 'tp:1', 'moCoi:1']);
    expect([...codeDescendants(codes, 'vl')].sort()).toEqual(['vl1', 'vl1a', 'vl2']);
    expect(codeDescendants(codes, 'tp').size).toBe(0);
    expect(codeOutline([c('a', 'b', 1), c('b', 'a', 1)])).toEqual([]);
    expect([...codeDescendants([c('a', 'b', 1), c('b', 'a', 1)], 'a')]).toEqual(['b']);
  });

  it('M12 bài 11 (phần chọn dự toán): phiên bản áp dụng tại một ngày là bản ĐÃ DUYỆT có ngày hiệu lực không sau ngày đó, muộn nhất; cùng ngày thì số phiên bản lớn hơn', () => {
    const b = (version: number, status: string, date: string) => ({ id: `v${version}`, version, status, effectiveDate: day(date) });
    const budgets = [b(0, 'DA_DUYET', '2026-11-01'), b(1, 'HUY', '2026-11-10'), b(2, 'DA_DUYET', '2026-11-15'), b(3, 'DA_DUYET', '2026-11-15'), b(4, 'CHO_DUYET', '2026-11-20'), b(5, 'NHAP', '2026-11-01')];
    expect(effectiveBudgetAt(budgets, day('2026-10-31'))).toBeNull();
    expect(effectiveBudgetAt(budgets, day('2026-11-01'))?.id).toBe('v0');
    expect(effectiveBudgetAt(budgets, day('2026-11-14'))?.id).toBe('v0'); // bản hủy không tính
    expect(effectiveBudgetAt(budgets, day('2026-11-15'))?.id).toBe('v3');
    expect(effectiveBudgetAt(budgets, day('2027-01-01'))?.id).toBe('v3'); // bản chờ duyệt, nháp không tính
    expect(effectiveBudgetAt([], day('2026-11-15'))).toBeNull();
  });

  it('cộng dòng dự toán theo ô hạng mục × khoản mục, theo khoản mục, theo hạng mục (dòng không gắn hạng mục là "chung toàn dự án"); chỉ cộng số nguyên đồng', () => {
    const sums = sumBudgetLines([
      { wbsNodeId: 'm1', costCodeId: 'vl', amount: 100n }, { wbsNodeId: 'm1', costCodeId: 'vl', amount: 50n }, { wbsNodeId: 'm1', costCodeId: 'nc', amount: 30n }, { wbsNodeId: null, costCodeId: 'vl', amount: 7n },
    ]);
    expect(sums.total).toBe(187n);
    expect(sums.byCell.get('m1|vl')).toBe(150n);
    expect(sums.byCell.get('|vl')).toBe(7n);
    expect(sums.byCode.get('vl')).toBe(157n);
    expect(sums.byWbs.get('m1')).toBe(180n);
    expect(sums.byWbs.get(null)).toBe(7n);
  });

  it('làm tròn ghi rõ: khởi tạo từ BOQ = thành tiền × tỷ lệ phần vạn, nửa lên đến 1 đồng; khối lượng × đơn giá nội bộ cũng nửa lên đến 1 đồng', () => {
    expect(budgetAmountFromBoq(1_000_000_000n, 8500)).toBe(850_000_000n);
    expect(budgetAmountFromBoq(333n, 8550)).toBe(285n); // 284,715 → 285
    expect(budgetAmountFromBoq(1n, 5000)).toBe(1n); // 0,5 → 1
    expect(budgetAmountFromBoq(1n, 4999)).toBe(0n);
    expect(budgetAmountFromQuantity(1_255_000n, 1_850_000n)).toBe(232_175_000n); // 125,5 × 1.850.000
    expect(budgetAmountFromQuantity(3_333n, 1000n)).toBe(333n); // 0,3333 × 1000 = 333,3
  });

  it('đọc tệp Excel: số tiền trong ô phải là số nguyên đồng (1,5 đồng bị từ chối, không tự làm tròn); nhận ra bảng dự toán và bảng sổ chi phí theo tiêu đề cột, bỏ dòng trống', () => {
    expect(cellMoney(1_250_000)).toBe(1_250_000n);
    expect(cellMoney('1.250.000')).toBe(1_250_000n);
    expect(cellMoney('1 250 000 đ')).toBe(1_250_000n);
    expect(cellMoney(1.5)).toBeNull();
    expect(cellMoney(1e20)).toBeNull();
    expect(cellMoney('mười triệu')).toBeNull();
    expect(cellMoney(null)).toBeNull();
    const budget = findBudgetTable([{ name: 'Bìa', rows: [['Không phải bảng']] }, { name: 'Dự toán', rows: [['Tiêu đề'], [], ['Mã hạng mục', 'Mã khoản mục', 'Số tiền (đồng)', 'Ghi chú'], ['M1', 'VL', 500, 'Bê tông'], [null, null, null, null], [null, 'NC', '1.000', null]] }]);
    expect(budget).toMatchObject({ sheetName: 'Dự toán', rows: [{ rowNumber: 4, wbs: 'M1', code: 'VL', amount: 500n, note: 'Bê tông' }, { rowNumber: 6, wbs: '', code: 'NC', amount: 1000n }] });
    expect(findBudgetTable([{ name: 'Sai', rows: [['Mã hạng mục', 'Ghi chú']] }])).toBeNull();
    const entries = findEntryTable([{ name: 'Sổ', rows: [['Ngày', 'Mã khoản mục', 'Mã hạng mục', 'Số tiền', 'Chứng từ', 'Mô tả'], ['05/11/2026', 'NC', '', 2000, 'PC-01', 'Lương tổ thép']] }]);
    expect(entries).toMatchObject({ rows: [{ rowNumber: 2, date: '05/11/2026', code: 'NC', wbs: '', amount: 2000n, reference: 'PC-01', description: 'Lương tổ thép' }] });
    expect(findEntryTable([{ name: 'Thiếu chứng từ', rows: [['Ngày', 'Mã khoản mục', 'Số tiền']] }])).toBeNull();
  });
});

describe.skipIf(!hasDatabase)('M12-5: chi phí dự án — khoản mục, dự toán nội bộ, sổ chi phí ghi tay (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let admin: TestUser;
  let chief: TestUser;
  let director: TestUser;
  let board: TestUser;
  let accountant: TestUser;
  let editor: TestUser;
  let engineer: TestUser;
  let outsider: TestUser;
  let contractId: string;
  let subContractId: string;
  let lineA: string;
  let wbsM1: string;
  let wbsT1: string;
  let otherWbs: string;
  let code: Record<string, string>;
  let budget0: string;
  let budget1: string;

  type Line = { id: string; hangMucId: string | null; maHangMuc: string | null; maKhoanMuc: string; soTien: string | null; dongBoqKey: string | null; khoiLuong: string | null; donGiaNoiBo: string | null; ghiChu: string | null };
  type Budget = { id: string; phienBan: number; trangThai: string; tongSoTien: string | null; soDong: number; duocXemSoTien: boolean; dangHieuLuc: boolean; lyDoTraLai: string | null; dong: Line[]; theoKhoanMuc: { ma: string; soTien: string | null }[]; theoHangMuc: { ma: string | null; soTien: string | null }[] };
  type Ledger = { duocXemSoTien: boolean; soButToan: number; tongSoTien: string | null; dong: { id: string; soTien: string | null; nguon: string; maKhoanMuc: string; daoButToanId: string | null; biDaoBoiId: string | null; chungTu: string; moTa: string }[] };
  const call = async (user: TestUser, method: 'post' | 'put' | 'delete' | 'get' | 'patch', url: string, body: object | undefined, status: number) => {
    const res = method === 'get' || method === 'delete' ? await api(t.app, user)[method](url) : await api(t.app, user)[method](url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const post = (user: TestUser, url: string, body?: object, status = 201) => call(user, 'post', url, body, status);
  const put = (user: TestUser, url: string, body?: object, status = 200) => call(user, 'put', url, body, status);
  const get = (user: TestUser, url: string, status = 200) => call(user, 'get', url, undefined, status);
  const upload = async (user: TestUser, url: string, file: Buffer, status = 201) => {
    const res = await api(t.app, user).upload(url, file, 'bảng giả lập.xlsx');
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const ledger = async (user: TestUser, query = '') => (await get(user, `/du-an/${projectId}/chi-phi/so${query}`)) as Ledger;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (chi phí)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (chi phí)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: otherProjectId }, { role: 'KE_TOAN', projectId: otherProjectId }]);
    wbsM1 = (await t.prisma.wbsNode.create({ data: { projectId, code: 'M1', name: 'Mố M1 (giả lập)', kind: 'MO' } })).id;
    wbsT1 = (await t.prisma.wbsNode.create({ data: { projectId, code: 'T1', name: 'Trụ T1 (giả lập)', kind: 'TRU' } })).id;
    otherWbs = (await t.prisma.wbsNode.create({ data: { projectId: otherProjectId, code: 'M1', name: 'Mố M1 dự án khác (giả lập)', kind: 'MO' } })).id;
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (chi phí)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const sub = await createPartner(t.prisma, 'Thầu phụ giả lập (chi phí)', ['THAU_PHU']);
    const main = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-CP-01', ngayKy: '2026-10-20', ngayHieuLuc: '2026-11-01', thoiHanNgay: 120, benGiaoId: investor.id, benNhanId: self.id, giaTri: '2000000333',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH', thuTu: 1 }],
    });
    contractId = main.id;
    const boq = async (maHieu: string, noiDung: string, khoiLuong: string, donGia: string, hangMucId: string | null) =>
      (await api(t.app, editor).post(`/phien-ban/${main.versions[0].id}/boq`, { phanId: main.parts[0].id, maHieu, noiDung, donVi: 'm3', khoiLuong, donGia, hangMucId }).expect(201)).body.lineKey as string;
    lineA = await boq('BT-M1', 'Bê tông mố M1 C30', '400', '2500000', wbsM1); // 1.000.000.000
    await boq('BT-T1', 'Bê tông thân trụ T1 C30', '0.3333', '1000', wbsT1); // 333
    await boq('BT-K', 'Công tác chung', '1', '1000000000', null); // 1.000.000.000
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2026-11-01' });
    subContractId = (await createContractViaApi(t.app, editor, projectId, { chieu: 'GIAO_THAU', so: 'HĐTP-CP-01', ngayKy: '2026-11-02', benGiaoId: self.id, benNhanId: sub.id, giaTri: '100000000', hopDongChaId: main.id, phan: [{ ma: 'P1', ten: 'Phần giao', loaiGia: 'DON_GIA_CO_DINH', thuTu: 1 }] })).id;
    const codes = (await get(admin, '/khoan-muc-chi-phi')) as { id: string; ma: string }[];
    code = Object.fromEntries(codes.map((c) => [c.ma, c.id]));
  });

  afterAll(async () => {
    await t?.close();
  });

  it('khoản mục chi phí: có sẵn bộ mặc định VL, NC, MTC, TP, CPC, TC, K; chỉ quản trị thêm, sửa, xóa; mã không trùng; không chuyển vào khoản mục con của chính nó', async () => {
    expect(Object.keys(code)).toEqual(expect.arrayContaining(['VL', 'NC', 'MTC', 'TP', 'CPC', 'TC', 'K']));
    const list = (await get(chief, '/khoan-muc-chi-phi')) as { ma: string; ten: string; cap: number; dangDung: boolean }[];
    expect(list.find((c) => c.ma === 'CPC')).toMatchObject({ ten: 'Chi phí chung công trường', cap: 1, dangDung: true });
    const ma = uniq('km').toUpperCase();
    await post(director, '/khoan-muc-chi-phi', { ma, ten: 'Lán trại (giả lập)' }, 403);
    await post(accountant, '/khoan-muc-chi-phi', { ma, ten: 'Lán trại (giả lập)' }, 403);
    await post(admin, '/khoan-muc-chi-phi', { ma: 'có dấu', ten: 'Sai mã' }, 400);
    await post(admin, '/khoan-muc-chi-phi', { ma: 'vl', ten: 'Trùng mã (khác chữ hoa thường)' }, 409);
    const created = (await post(admin, '/khoan-muc-chi-phi', { ma: ma.toLowerCase(), ten: 'Lán trại (giả lập)', chaId: code.CPC })) as { id: string; ma: string; chaId: string; cap: number }[];
    const parent = created.find((c) => c.ma === ma)!;
    expect(parent).toMatchObject({ chaId: code.CPC, cap: 2 });
    const child = ((await post(admin, '/khoan-muc-chi-phi', { ma: `${ma}-1`, ten: 'Điện nước lán trại (giả lập)', chaId: parent.id })) as { id: string; ma: string; cap: number }[]).find((c) => c.ma === `${ma}-1`)!;
    expect(child.cap).toBe(3);
    await put(admin, `/khoan-muc-chi-phi/${parent.id}`, { chaId: child.id }, 400);
    await put(admin, `/khoan-muc-chi-phi/${parent.id}`, { chaId: parent.id }, 400);
    await put(chief, `/khoan-muc-chi-phi/${parent.id}`, { ten: 'Sửa lén' }, 403);
    const renamed = (await put(admin, `/khoan-muc-chi-phi/${parent.id}`, { ten: 'Lán trại, kho bãi (giả lập)', dangDung: false })) as { id: string; ten: string; dangDung: boolean }[];
    expect(renamed.find((c) => c.id === parent.id)).toMatchObject({ ten: 'Lán trại, kho bãi (giả lập)', dangDung: false });
    await call(admin, 'delete', `/khoan-muc-chi-phi/${parent.id}`, undefined, 409); // còn khoản mục con
    await call(director, 'delete', `/khoan-muc-chi-phi/${child.id}`, undefined, 403);
    await call(admin, 'delete', `/khoan-muc-chi-phi/${child.id}`, undefined, 200);
    await call(admin, 'delete', `/khoan-muc-chi-phi/${parent.id}`, undefined, 200);
    await call(admin, 'delete', `/khoan-muc-chi-phi/${parent.id}`, undefined, 404);
  });

  it('cấu hình chi phí: ai cũng đọc được; chỉ quản trị sửa; ánh xạ nguồn phải trỏ tới khoản mục đang dùng; khoản mục đang được ánh xạ không ngừng dùng, không xóa được', async () => {
    const config = await get(chief, '/cau-hinh-chi-phi');
    expect(config).toMatchObject({ khoanMucTheoNguon: { KHO_XUAT: 'VL', THAU_PHU: 'TP', HOA_DON_NCC: 'VL' }, nguongSapVuotPhanVan: 9000, nguongVuotPhanVan: 10_000, giaKhoXuat: 'GIA_XUAT_SO_KHO' });
    await put(director, '/cau-hinh-chi-phi', config, 403);
    await put(admin, '/cau-hinh-chi-phi', { ...config, khoanMucTheoNguon: { ...config.khoanMucTheoNguon, HOA_DON_NCC: 'KHONG-CO' } }, 400);
    await put(admin, '/cau-hinh-chi-phi', { ...config, nguongSapVuotPhanVan: 12_000 }, 400);
    await put(admin, `/khoan-muc-chi-phi/${code.TP}`, { dangDung: false }, 409);
    await call(admin, 'delete', `/khoan-muc-chi-phi/${code.TP}`, undefined, 409);
    // Ghi lại đúng giá trị mặc định (các tệp kiểm thử chạy song song dùng chung cấu hình).
    expect(await put(admin, '/cau-hinh-chi-phi', { ...config, khoanMucTheoNguon: { KHO_XUAT: 'vl', THAU_PHU: 'TP', HOA_DON_NCC: 'VL' } })).toEqual(config);
  });

  it('dự toán nội bộ: phòng hợp đồng lập phiên bản 0 và ghi dòng theo hạng mục × khoản mục; số tiền từ khối lượng × đơn giá nội bộ; lỗi báo theo dòng bằng tiếng Việt; mỗi dự án một bản đang soạn', async () => {
    await post(engineer, `/du-an/${projectId}/chi-phi/du-toan`, { ngayHieuLuc: '2026-11-01' }, 403);
    await post(accountant, `/du-an/${projectId}/chi-phi/du-toan`, { ngayHieuLuc: '2026-11-01' }, 403);
    await post(editor, `/du-an/${projectId}/chi-phi/du-toan`, { ngayHieuLuc: '01/11/2026' }, 400);
    await post(editor, `/du-an/${projectId}/chi-phi/du-toan`, { ngayHieuLuc: '2026-11-01', thayDoiCanCuId: '00000000-0000-4000-8000-000000000001' }, 400);
    const created = (await post(editor, `/du-an/${projectId}/chi-phi/du-toan`, { ngayHieuLuc: '2026-11-01', ghiChu: 'Dự toán ban đầu (giả lập)' })) as Budget;
    expect(created).toMatchObject({ phienBan: 0, trangThai: 'NHAP', soDong: 0, tongSoTien: '0', duocXemSoTien: true, dong: [] });
    budget0 = created.id;
    await post(editor, `/du-an/${projectId}/chi-phi/du-toan`, { ngayHieuLuc: '2026-11-05' }, 409);

    const bad = await put(editor, `/du-toan-chi-phi/${budget0}/dong`, {
      dong: [
        { hangMucId: otherWbs, khoanMucId: code.VL, soTien: '100' },
        { khoanMucId: '00000000-0000-4000-8000-000000000002', soTien: '100' },
        { khoanMucId: code.NC, soTien: '-5' },
        { khoanMucId: code.NC },
        { khoanMucId: code.VL, soTien: '999', khoiLuong: '125.5', donGiaNoiBo: '1850000' },
        { khoanMucId: code.VL, soTien: '100', dongBoqKey: '00000000-0000-4000-8000-000000000003' },
      ],
    }, 400);
    expect(bad.chiTiet).toEqual([
      'Dòng 1: không tìm thấy hạng mục trong dự án.', 'Dòng 2: không tìm thấy khoản mục chi phí.', 'Dòng 3: số tiền dự toán không được âm.', 'Dòng 4: phải ghi số tiền, hoặc ghi đủ khối lượng và đơn giá nội bộ.',
      'Dòng 5: số tiền 999 không bằng khối lượng × đơn giá nội bộ (232175000).', 'Dòng 6: dòng BOQ không thuộc hợp đồng nào của dự án.',
    ]);
    await put(editor, `/du-toan-chi-phi/${budget0}/dong`, { dong: [{ khoanMucId: code.VL, soTien: '1.5' }] }, 400);
    await put(chief, `/du-toan-chi-phi/${budget0}/dong`, { dong: [] }, 403);

    const saved = (await put(editor, `/du-toan-chi-phi/${budget0}/dong`, {
      dong: [
        { hangMucId: wbsM1, khoanMucId: code.VL, dongBoqKey: lineA, khoiLuong: '125.5', donGiaNoiBo: '1850000', ghiChu: 'Bê tông mố' },
        { hangMucId: wbsM1, khoanMucId: code.NC, soTien: '60000000' },
        { hangMucId: wbsT1, khoanMucId: code.VL, soTien: '300000000' },
        { khoanMucId: code.CPC, soTien: '45000000', ghiChu: 'Lán trại, điện nước' },
      ],
    })) as Budget;
    expect(saved.dong.map((d) => [d.maHangMuc, d.maKhoanMuc, d.soTien])).toEqual([['M1', 'VL', '232175000'], ['M1', 'NC', '60000000'], ['T1', 'VL', '300000000'], [null, 'CPC', '45000000']]);
    expect(saved.dong[0]).toMatchObject({ dongBoqKey: lineA, khoiLuong: '125.5000', donGiaNoiBo: '1850000', ghiChu: 'Bê tông mố' });
    expect(saved).toMatchObject({ soDong: 4, tongSoTien: '637175000' });
    expect(saved.theoKhoanMuc).toEqual([expect.objectContaining({ ma: 'CPC', soTien: '45000000' }), expect.objectContaining({ ma: 'NC', soTien: '60000000' }), expect.objectContaining({ ma: 'VL', soTien: '532175000' })]);
    expect(saved.theoHangMuc).toEqual([expect.objectContaining({ ma: null, ten: 'Chung toàn dự án', soTien: '45000000' }), expect.objectContaining({ ma: 'M1', soTien: '292175000' }), expect.objectContaining({ ma: 'T1', soTien: '300000000' })]);
  });

  it('M12 bài 12 (phần quyền, dự toán): chỉ huy trưởng và kỹ thuật thấy danh sách phiên bản nhưng mọi số tiền là null; kế toán, giám đốc dự án, ban giám đốc thấy số; người ngoài dự án không thấy gì', async () => {
    for (const user of [chief, engineer]) {
      const list = await get(user, `/du-an/${projectId}/chi-phi/du-toan`);
      expect(list).toMatchObject({ duocXemSoTien: false, phienBan: [{ id: budget0, phienBan: 0, soDong: 4, tongSoTien: null }] });
      const detail = (await get(user, `/du-toan-chi-phi/${budget0}`)) as Budget;
      expect(detail).toMatchObject({ duocXemSoTien: false, tongSoTien: null });
      expect(detail.dong.every((d) => d.soTien === null && d.donGiaNoiBo === null)).toBe(true);
      expect([...detail.theoKhoanMuc, ...detail.theoHangMuc].every((d) => d.soTien === null)).toBe(true);
      expect(JSON.stringify([list, detail])).not.toMatch(/232175000|637175000|1850000|45000000/);
    }
    for (const user of [accountant, director, board, admin]) {
      expect((await get(user, `/du-toan-chi-phi/${budget0}`)) as Budget).toMatchObject({ duocXemSoTien: true, tongSoTien: '637175000' });
    }
    await get(outsider, `/du-toan-chi-phi/${budget0}`, 404);
    await get(outsider, `/du-an/${projectId}/chi-phi/du-toan`, 404);
    await put(outsider, `/du-toan-chi-phi/${budget0}/dong`, { dong: [] }, 404);
    await post(outsider, `/du-toan-chi-phi/${budget0}/duyet`, {}, 404);
    await get(outsider, `/du-an/${projectId}/chi-phi/so`, 404);
  });

  it('khởi tạo từ BOQ hợp đồng nhận thầu: mỗi dòng BOQ thành một dòng dự toán theo hạng mục của dòng, số tiền = thành tiền × tỷ lệ chi phí mục tiêu (làm tròn nửa lên đến đồng); đã có dòng thì phải chọn thay hay thêm; không nhận hợp đồng giao thầu', async () => {
    const body = { hopDongId: contractId, tyLePhanVan: 8550, khoanMucId: code.VL };
    await post(chief, `/du-toan-chi-phi/${budget0}/khoi-tao-tu-boq`, body, 403);
    await post(editor, `/du-toan-chi-phi/${budget0}/khoi-tao-tu-boq`, body, 409); // đã có dòng, chưa chọn chế độ
    await post(editor, `/du-toan-chi-phi/${budget0}/khoi-tao-tu-boq`, { ...body, hopDongId: subContractId, cheDo: 'THAY' }, 409);
    await post(editor, `/du-toan-chi-phi/${budget0}/khoi-tao-tu-boq`, { ...body, tyLePhanVan: 0, cheDo: 'THAY' }, 400);
    const added = (await post(editor, `/du-toan-chi-phi/${budget0}/khoi-tao-tu-boq`, { ...body, cheDo: 'THEM' })) as Budget;
    expect(added.soDong).toBe(7);
    expect(added.dong.slice(4).map((d) => [d.maHangMuc, d.maKhoanMuc, d.soTien, d.khoiLuong, d.donGiaNoiBo])).toEqual([['M1', 'VL', '855000000', '400.0000', null], ['T1', 'VL', '285', '0.3333', null], [null, 'VL', '855000000', '1.0000', null]]);
    expect(added.dong[4].ghiChu).toBe('Khởi tạo từ BOQ hợp đồng HĐ-CP-01 × 85.5%');
    expect(added.tongSoTien).toBe(String(637_175_000 + 855_000_000 + 285 + 855_000_000));
    const replaced = (await post(editor, `/du-toan-chi-phi/${budget0}/khoi-tao-tu-boq`, { ...body, tyLePhanVan: 10_000, khoanMucId: code.K, cheDo: 'THAY' })) as Budget;
    expect(replaced).toMatchObject({ soDong: 3, tongSoTien: '2000000333' }); // 100%: đúng bằng tổng thành tiền BOQ
  });

  it('nhập dự toán từ Excel theo mẫu: đọc thử trước, lỗi theo dòng bằng tiếng Việt; có lỗi thì không ghi dòng nào; ghi thay toàn bộ hoặc thêm vào', async () => {
    const template = await api(t.app, editor).get('/tep-mau-du-toan-chi-phi').buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
    expect(template.status).toBe(200);
    expect((await upload(editor, `/du-toan-chi-phi/${budget0}/nhap-excel`, template.body as Buffer)).loi).toEqual(['Bảng dự toán không có dòng dữ liệu nào.']);
    await upload(editor, `/du-toan-chi-phi/${budget0}/nhap-excel`, Buffer.from('không phải excel'), 400);
    await upload(editor, `/du-toan-chi-phi/${budget0}/nhap-excel`, await xlsx([['Cột lạ', 'Khác']]), 400);
    await upload(chief, `/du-toan-chi-phi/${budget0}/nhap-excel`, await xlsx([['Mã khoản mục', 'Số tiền'], ['VL', 1]]), 403);

    const header = ['Mã hạng mục', 'Mã khoản mục', 'Số tiền', 'Ghi chú'];
    const bad = await xlsx([['DỰ TOÁN NỘI BỘ (giả lập)'], header, ['M1', 'VL', 500_000_000, 'Vật liệu mố'], ['M9', 'VL', 1000, null], ['T1', 'KHONG-CO', 1000, null], [null, 'NC', 1.5, null], [null, 'NC', -10, null]]);
    const preview = await upload(editor, `/du-toan-chi-phi/${budget0}/nhap-excel?ghi=1`, bad);
    expect(preview).toMatchObject({ soDongDoc: 5, soDongHopLe: 1, daGhi: false });
    expect(preview.loi).toEqual([
      'Dòng 4: không có hạng mục mã "M9" trong dự án.', 'Dòng 5: không có khoản mục đang dùng mang mã "KHONG-CO".', 'Dòng 6: số tiền "1.5" không hợp lệ (phải là số nguyên đồng).', 'Dòng 7: số tiền dự toán không được âm.',
    ]);
    expect(((await get(editor, `/du-toan-chi-phi/${budget0}`)) as Budget).tongSoTien).toBe('2000000333'); // chưa ghi gì

    const good = await xlsx([header, ['M1', 'vl', 500_000_000, 'Vật liệu mố'], ['m1', 'NC', '60.000.000', null], ['T1', 'TP', 250_000_000, 'Thầu phụ thân trụ'], [null, 'CPC', 45_000_000, null]]);
    expect(await upload(editor, `/du-toan-chi-phi/${budget0}/nhap-excel`, good)).toMatchObject({ soDongDoc: 4, soDongHopLe: 4, tongSoTien: '855000000', loi: [], daGhi: false });
    expect(((await get(editor, `/du-toan-chi-phi/${budget0}`)) as Budget).soDong).toBe(3); // đọc thử không ghi
    expect(await upload(editor, `/du-toan-chi-phi/${budget0}/nhap-excel?ghi=1`, good)).toMatchObject({ daGhi: true });
    const afterReplace = (await get(editor, `/du-toan-chi-phi/${budget0}`)) as Budget;
    expect(afterReplace.dong.map((d) => [d.maHangMuc, d.maKhoanMuc, d.soTien])).toEqual([['M1', 'VL', '500000000'], ['M1', 'NC', '60000000'], ['T1', 'TP', '250000000'], [null, 'CPC', '45000000']]);
    expect(await upload(editor, `/du-toan-chi-phi/${budget0}/nhap-excel?ghi=1&them=1`, await xlsx([header, [null, 'TC', 5_000_000, 'Phí bảo lãnh']]))).toMatchObject({ daGhi: true });
    expect((await get(editor, `/du-toan-chi-phi/${budget0}`)) as Budget).toMatchObject({ soDong: 5, tongSoTien: '860000000' });
  });

  it('duyệt dự toán: chưa có dòng thì không trình được; người lập không tự duyệt (IAM-02); trả lại có lý do; phiên bản đã duyệt không sửa, không hủy', async () => {
    await post(editor, `/du-toan-chi-phi/${budget0}/duyet`, {}, 403); // phòng hợp đồng không có quyền duyệt
    await post(director, `/du-toan-chi-phi/${budget0}/duyet`, {}, 409); // chưa trình
    await post(chief, `/du-toan-chi-phi/${budget0}/trinh-duyet`, {}, 403);
    expect((await post(editor, `/du-toan-chi-phi/${budget0}/trinh-duyet`)) as Budget).toMatchObject({ trangThai: 'CHO_DUYET' });
    await put(editor, `/du-toan-chi-phi/${budget0}/dong`, { dong: [] }, 409); // đang chờ duyệt
    await post(director, `/du-toan-chi-phi/${budget0}/tra-lai`, {}, 400); // thiếu lý do
    expect((await post(director, `/du-toan-chi-phi/${budget0}/tra-lai`, { lyDo: 'Bổ sung chi phí máy' })) as Budget).toMatchObject({ trangThai: 'NHAP', lyDoTraLai: 'Bổ sung chi phí máy' });
    const withMachine = ((await get(editor, `/du-toan-chi-phi/${budget0}`)) as Budget).dong.map((d) => ({ hangMucId: d.hangMucId, khoanMucId: code[d.maKhoanMuc], soTien: d.soTien!, ghiChu: d.ghiChu }));
    await put(editor, `/du-toan-chi-phi/${budget0}/dong`, { dong: [...withMachine, { hangMucId: wbsT1, khoanMucId: code.MTC, soTien: '40000000' }] });
    await post(editor, `/du-toan-chi-phi/${budget0}/trinh-duyet`);
    const approved = (await post(director, `/du-toan-chi-phi/${budget0}/duyet`)) as Budget & { nguoiDuyetId: string };
    expect(approved).toMatchObject({ trangThai: 'DA_DUYET', nguoiDuyetId: director.id, tongSoTien: '900000000', dangHieuLuc: true });
    await post(director, `/du-toan-chi-phi/${budget0}/duyet`, {}, 409);
    await put(editor, `/du-toan-chi-phi/${budget0}/dong`, { dong: [] }, 409);
    await put(editor, `/du-toan-chi-phi/${budget0}`, { ngayHieuLuc: '2026-12-01' }, 409);
    await post(editor, `/du-toan-chi-phi/${budget0}/khoi-tao-tu-boq`, { hopDongId: contractId, tyLePhanVan: 9000, khoanMucId: code.VL, cheDo: 'THAY' }, 409);
    await post(editor, `/du-toan-chi-phi/${budget0}/huy`, { lyDo: 'Hủy lén' }, 409);
    await post(editor, `/du-toan-chi-phi/${budget0}/tra-lai`, { lyDo: 'Trả lén' }, 403);
    await post(director, `/du-toan-chi-phi/${budget0}/tra-lai`, { lyDo: 'Đã duyệt rồi' }, 409);
    expect(((await get(editor, `/du-toan-chi-phi/${budget0}`)) as Budget).tongSoTien).toBe('900000000');
  });

  it('điều chỉnh dự toán = phiên bản mới có lý do, chép sẵn dòng của bản đã duyệt; giám đốc dự án lập thì người khác duyệt; ngày hiệu lực không lùi trước bản đã duyệt; dự toán áp dụng tại một ngày chọn đúng phiên bản', async () => {
    await post(director, `/du-an/${projectId}/chi-phi/du-toan`, { ngayHieuLuc: '2026-11-20' }, 400); // thiếu lý do điều chỉnh
    const cancelled = (await post(director, `/du-an/${projectId}/chi-phi/du-toan`, { ngayHieuLuc: '2026-11-20', lyDo: 'Lập nhầm' })) as Budget;
    expect(cancelled).toMatchObject({ phienBan: 1, trangThai: 'NHAP', soDong: 6, tongSoTien: '900000000' });
    await post(director, `/du-toan-chi-phi/${cancelled.id}/huy`, {}, 400);
    expect((await post(director, `/du-toan-chi-phi/${cancelled.id}/huy`, { lyDo: 'Lập nhầm ngày' })) as Budget).toMatchObject({ trangThai: 'HUY' });
    await post(director, `/du-toan-chi-phi/${cancelled.id}/trinh-duyet`, {}, 409);

    const v2 = (await post(director, `/du-an/${projectId}/chi-phi/du-toan`, { ngayHieuLuc: '2026-10-15', lyDo: 'Giá thép tăng', saoTuPhienBanDaDuyet: false })) as Budget;
    expect(v2).toMatchObject({ phienBan: 2, soDong: 0 });
    budget1 = v2.id;
    await put(director, `/du-toan-chi-phi/${budget1}/dong`, { dong: [{ hangMucId: wbsM1, khoanMucId: code.VL, soTien: '650000000' }, { khoanMucId: code.CPC, soTien: '50000000' }] });
    await post(director, `/du-toan-chi-phi/${budget1}/trinh-duyet`);
    await post(director, `/du-toan-chi-phi/${budget1}/duyet`, {}, 403); // người lập không tự duyệt
    const early = await post(board, `/du-toan-chi-phi/${budget1}/duyet`, {}, 409); // ngày hiệu lực 15/10 trước bản 0 (01/11)
    expect(early.message).toContain('2026-11-01');
    await post(board, `/du-toan-chi-phi/${budget1}/tra-lai`, { lyDo: 'Sửa ngày hiệu lực' });
    await put(director, `/du-toan-chi-phi/${budget1}`, { ngayHieuLuc: '2026-11-20' }, 400); // điều chỉnh phải có lý do
    await put(director, `/du-toan-chi-phi/${budget1}`, { ngayHieuLuc: '2026-11-20', lyDo: 'Giá thép tăng' });
    await post(director, `/du-toan-chi-phi/${budget1}/trinh-duyet`);
    expect((await post(board, `/du-toan-chi-phi/${budget1}/duyet`)) as Budget).toMatchObject({ trangThai: 'DA_DUYET', tongSoTien: '700000000' });

    const at = async (ngay: string) => (await get(accountant, `/du-an/${projectId}/chi-phi/du-toan?ngay=${ngay}`)) as { phienBanHieuLucId: string | null; phienBan: { id: string; phienBan: number; trangThai: string; dangHieuLuc: boolean }[] };
    expect((await at('2026-10-31')).phienBanHieuLucId).toBeNull();
    expect((await at('2026-11-19')).phienBanHieuLucId).toBe(budget0);
    const later = await at('2026-11-20');
    expect(later.phienBanHieuLucId).toBe(budget1);
    expect(later.phienBan.map((p) => [p.phienBan, p.trangThai, p.dangHieuLuc])).toEqual([[0, 'DA_DUYET', false], [1, 'HUY', false], [2, 'DA_DUYET', true]]);
  });

  it('sổ chi phí ghi tay: kế toán ghi kèm chứng từ tham chiếu; số tiền phải dương, ngày không sau hôm nay; lọc theo nguồn, khoản mục, hạng mục, ngày', async () => {
    const entry = { ngay: '2026-11-05', khoanMucId: code.NC, hangMucId: wbsM1, soTien: '25000000', chungTu: 'PC-0001', moTa: 'Lương tổ thép tuần 1 (giả lập)' };
    for (const user of [chief, engineer, editor, director, board]) await post(user, `/du-an/${projectId}/chi-phi/so`, entry, 403);
    const bad = await post(accountant, `/du-an/${projectId}/chi-phi/so`, { ...entry, soTien: '0', ngay: '2099-01-01', hangMucId: otherWbs }, 400);
    expect(bad.chiTiet).toEqual(['Không tìm thấy hạng mục trong dự án.', 'Số tiền phải lớn hơn 0. Muốn ghi giảm thì đảo bút toán đã ghi.', 'Ngày ghi không được sau hôm nay.']);
    await post(accountant, `/du-an/${projectId}/chi-phi/so`, { ...entry, chungTu: ' ' }, 400);
    await post(accountant, `/du-an/${projectId}/chi-phi/so`, { ...entry, soTien: '25000000.5' }, 400);
    expect(await post(accountant, `/du-an/${projectId}/chi-phi/so`, entry)).toMatchObject({ soTien: '25000000', nguon: 'NHAP_TAY', chungTu: 'PC-0001' });
    await post(accountant, `/du-an/${projectId}/chi-phi/so`, { ngay: '2026-11-10', khoanMucId: code.MTC, hangMucId: wbsT1, soTien: '12000000', chungTu: 'HĐ thuê máy 07', moTa: 'Thuê cẩu 25 tấn (giả lập)' });
    await post(accountant, `/du-an/${projectId}/chi-phi/so`, { ngay: '2026-11-12', khoanMucId: code.CPC, soTien: '3000000', chungTu: 'HĐ điện 11/2026', moTa: 'Điện nước lán trại (giả lập)' });

    const all = await ledger(accountant);
    expect(all).toMatchObject({ duocXemSoTien: true, soButToan: 3, tongSoTien: '40000000' });
    expect(all.dong.map((d) => [d.maKhoanMuc, d.soTien, d.nguon])).toEqual([['CPC', '3000000', 'NHAP_TAY'], ['MTC', '12000000', 'NHAP_TAY'], ['NC', '25000000', 'NHAP_TAY']]); // mới nhất trước
    expect(await ledger(accountant, `?khoanMucId=${code.NC}`)).toMatchObject({ soButToan: 1, tongSoTien: '25000000' });
    expect(await ledger(accountant, `?hangMucId=${wbsT1}`)).toMatchObject({ soButToan: 1, tongSoTien: '12000000' });
    expect(await ledger(accountant, '?chung=1')).toMatchObject({ soButToan: 1, tongSoTien: '3000000' });
    expect(await ledger(accountant, '?tuNgay=2026-11-06&denNgay=2026-11-11')).toMatchObject({ soButToan: 1, tongSoTien: '12000000' });
    expect(await ledger(accountant, '?nguon=KHO_XUAT')).toMatchObject({ soButToan: 0, tongSoTien: '0' });
    await get(accountant, `/du-an/${projectId}/chi-phi/so?nguon=LA`, 400);
  });

  it('M12 bài 12 (phần quyền, sổ chi phí): chỉ huy trưởng thấy sổ nhưng số tiền là null; phòng hợp đồng thấy dự toán mà không thấy số của sổ; sổ không sửa, không xóa được qua API và ở cơ sở dữ liệu', async () => {
    for (const user of [chief, engineer, editor]) {
      const seen = await ledger(user);
      expect(seen).toMatchObject({ duocXemSoTien: false, soButToan: 3, tongSoTien: null });
      expect(seen.dong.every((d) => d.soTien === null)).toBe(true);
      expect(JSON.stringify(seen)).not.toMatch(/25000000|12000000|40000000/);
    }
    expect(((await get(editor, `/du-toan-chi-phi/${budget0}`)) as Budget).duocXemSoTien).toBe(true);
    for (const user of [director, board, admin]) expect(await ledger(user)).toMatchObject({ duocXemSoTien: true, tongSoTien: '40000000' });

    const id = (await ledger(accountant)).dong[0].id;
    for (const url of [`/but-toan-chi-phi/${id}`, `/du-an/${projectId}/chi-phi/so/${id}`]) {
      await call(accountant, 'put', url, { soTien: '1' }, 404);
      await call(accountant, 'patch', url, { soTien: '1' }, 404);
      await call(accountant, 'delete', url, undefined, 404);
      await call(admin, 'delete', url, undefined, 404);
    }
    await expect(t.prisma.costEntry.update({ where: { id }, data: { amount: 1n } })).rejects.toThrow(/chỉ được thêm/);
    await expect(t.prisma.costEntry.delete({ where: { id } })).rejects.toThrow(/chỉ được thêm/);
    expect(await ledger(accountant)).toMatchObject({ soButToan: 3, tongSoTien: '40000000' });
  });

  it('đảo bút toán: ghi thêm bút toán âm đúng bằng bút toán gốc, phải có lý do; mỗi bút toán đảo một lần; bút toán đảo không đảo tiếp; bút toán tự gom không đảo tay', async () => {
    const original = (await ledger(accountant, `?khoanMucId=${code.MTC}`)).dong[0];
    await post(chief, `/but-toan-chi-phi/${original.id}/dao`, { lyDo: 'Đảo lén' }, 403);
    await post(outsider, `/but-toan-chi-phi/${original.id}/dao`, { lyDo: 'Đảo lén' }, 404);
    await post(accountant, `/but-toan-chi-phi/${original.id}/dao`, {}, 400);
    await post(accountant, `/but-toan-chi-phi/${original.id}/dao`, { lyDo: 'Ghi nhầm hạng mục', ngay: '2026-11-09' }, 400); // trước ngày bút toán gốc
    const reversal = await post(accountant, `/but-toan-chi-phi/${original.id}/dao`, { lyDo: 'Ghi nhầm hạng mục', ngay: '2026-11-11' });
    expect(reversal).toMatchObject({ soTien: '-12000000', daoButToanId: original.id, moTa: 'Đảo bút toán ngày 2026-11-10: Ghi nhầm hạng mục' });
    await post(accountant, `/but-toan-chi-phi/${original.id}/dao`, { lyDo: 'Đảo lần hai' }, 409);
    await post(accountant, `/but-toan-chi-phi/${reversal.id}/dao`, { lyDo: 'Đảo bút toán đảo' }, 409);
    const machine = await ledger(accountant, `?khoanMucId=${code.MTC}`);
    expect(machine).toMatchObject({ soButToan: 2, tongSoTien: '0' });
    expect(machine.dong.find((d) => d.id === original.id)).toMatchObject({ biDaoBoiId: reversal.id, soTien: '12000000' }); // bút toán gốc còn nguyên
    expect(machine.dong.find((d) => d.id === reversal.id)).toMatchObject({ daoButToanId: original.id, chungTu: 'HĐ thuê máy 07' });
    expect(await ledger(accountant)).toMatchObject({ soButToan: 4, tongSoTien: '28000000' });

    // Bút toán tự gom (việc M12-6 ghi) và dòng thầu phụ: đảo tay bị chặn; số tiền thầu phụ che với người không được xem đơn giá giao thầu.
    const auto = await t.prisma.costEntry.create({ data: { projectId, entryDate: day('2026-11-13'), costCodeId: code.TP, amount: 70_000_000n, source: 'THAU_PHU', sourceId: 'ky-gia-lap', description: 'Kỳ 1 thầu phụ (giả lập)' } });
    await post(accountant, `/but-toan-chi-phi/${auto.id}/dao`, { lyDo: 'Đảo tay' }, 409);
    expect(await ledger(accountant)).toMatchObject({ soButToan: 5, tongSoTien: '98000000' }); // kế toán có quyền xem đơn giá giao thầu
    // Mọi vai trò mặc định có CHI_PHI_XEM hiện đều có XEM_DON_GIA_GIAO_THAU, nên nhánh "xem chi phí nhưng không xem đơn giá giao thầu"
    // chưa có người dùng thật để thử qua API; ở đây chỉ soát người không được xem chi phí cũng không nhận tổng của dòng thầu phụ.
    const seen = await ledger(chief, '?nguon=THAU_PHU');
    expect(seen).toMatchObject({ soButToan: 1, tongSoTien: null, dong: [{ soTien: null, nguon: 'THAU_PHU' }] });
  });

  it('nhập sổ chi phí từ Excel theo mẫu: đọc thử trước; có lỗi ở bất kỳ dòng nào thì không ghi dòng nào; ghi được thì mỗi dòng một bút toán ghi tay', async () => {
    const header = ['Ngày', 'Mã khoản mục', 'Mã hạng mục', 'Số tiền', 'Chứng từ', 'Mô tả'];
    await upload(chief, `/du-an/${projectId}/chi-phi/so/nhap-excel`, await xlsx([header, ['05/11/2026', 'NC', 'M1', 1000, 'PC-1', 'x']]), 403);
    await upload(accountant, `/du-an/${projectId}/chi-phi/so/nhap-excel`, await xlsx([['Ngày', 'Số tiền']]), 400);
    const before = await ledger(accountant);
    const bad = await upload(accountant, `/du-an/${projectId}/chi-phi/so/nhap-excel?ghi=1`, await xlsx([
      header, ['14/11/2026', 'NC', 'M1', 8_000_000, 'PC-0002', 'Lương tổ cốp pha (giả lập)'], ['32/13/2026', 'NC', null, 1000, 'PC-3', null], [null, 'KHONG-CO', 'M9', 0, null, null], ['01/01/2099', 'NC', null, 2.5, 'PC-4', null],
    ]));
    expect(bad).toMatchObject({ soDongDoc: 4, soButToanHopLe: 1, daGhi: false });
    expect(bad.loi).toEqual([
      'Dòng 3: ngày không hợp lệ (ghi dạng ngày/tháng/năm).', 'Dòng 4: chưa ghi ngày.', 'Dòng 4: không có khoản mục đang dùng mang mã "KHONG-CO".', 'Dòng 4: không có hạng mục mã "M9" trong dự án.', 'Dòng 4: số tiền phải lớn hơn 0.',
      'Dòng 4: chưa ghi chứng từ tham chiếu.', 'Dòng 5: ngày ghi không được sau hôm nay.', 'Dòng 5: số tiền "2.5" không hợp lệ (phải là số nguyên đồng).',
    ]);
    expect((await ledger(accountant)).soButToan).toBe(before.soButToan);

    const good = await xlsx([header, ['14/11/2026', 'nc', 'm1', 8_000_000, 'PC-0002', 'Lương tổ cốp pha (giả lập)'], ['2026-11-15', 'TC', null, '1.500.000', 'UNC-77', null]]);
    expect(await upload(accountant, `/du-an/${projectId}/chi-phi/so/nhap-excel`, good)).toMatchObject({ soDongDoc: 2, soButToanHopLe: 2, tongSoTien: '9500000', loi: [], daGhi: false });
    expect((await ledger(accountant)).soButToan).toBe(before.soButToan);
    expect(await upload(accountant, `/du-an/${projectId}/chi-phi/so/nhap-excel?ghi=1`, good)).toMatchObject({ daGhi: true });
    const after = await ledger(accountant, '?tuNgay=2026-11-14&denNgay=2026-11-15');
    expect(after).toMatchObject({ soButToan: 2, tongSoTien: '9500000' });
    expect(after.dong.map((d) => [d.maKhoanMuc, d.soTien, d.chungTu, d.moTa])).toEqual([['TC', '1500000', 'UNC-77', 'Nhập từ tệp bảng giả lập.xlsx'], ['NC', '8000000', 'PC-0002', 'Lương tổ cốp pha (giả lập)']]);
    expect((await ledger(accountant)).soButToan).toBe(before.soButToan + 2);
  });

  it('nhật ký thay đổi: lập, ghi dòng, trình, duyệt dự toán và ghi, đảo bút toán đều có vết (ai, lúc nào)', async () => {
    const budgetActions = (await t.prisma.auditLog.findMany({ where: { entityType: 'CostBudget', entityId: budget0 }, orderBy: { at: 'asc' } })).map((a) => a.action);
    expect(budgetActions).toEqual(expect.arrayContaining(['LAP', 'GHI_DONG', 'TRINH_DUYET', 'TRA_LAI', 'DUYET']));
    const entryActions = new Set((await t.prisma.auditLog.findMany({ where: { entityType: 'CostEntry', projectId } })).map((a) => a.action));
    expect([...entryActions].sort()).toEqual(['DAO', 'GHI', 'NHAP_EXCEL']);
  });
});
