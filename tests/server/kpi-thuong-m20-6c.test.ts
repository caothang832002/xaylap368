// M20-6c (docs/53 mục 3.3, 4.6; kiểm thử M20 số 12 phần thưởng): gợi ý thưởng KPI cá nhân sang lương M19 — bảng thưởng `kpiCaNhan.thuong`
// duyệt qua M14 loại BANG_THUONG_KPI; "lấy gợi ý thưởng từ KPI" ở kỳ lương ghi vào thành phần cách tính KPI với nguồn GOI_Y_CHUA_XAC_NHAN
// (bảng chưa duyệt) hoặc TINH (đã duyệt); người lập sửa có lý do; bảng thưởng trống thì không có nút. Quy chế nội bộ 368, không phải quy tắc
// pháp lý. Dữ liệu đều là giả lập (năm 2035 để không đụng bài khác).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_TIERS, DOC_TYPES } from '../../app/server/src/approvals/approval-doc-types.js';
import { componentProblem, computeLine, type ComponentDef } from '../../app/server/src/payroll/payroll-calc.js';
import { kpiBonusAmount } from '../../app/server/src/payroll/payroll-kpi.js';
import { api, createUser, createTestApp, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const HALF_UP = { mode: 'HALF_UP' as const, unit: 1n };
const TABLE = [
  { xepLoai: 'Tốt', heSoPhanVan: null, soTien: '3000000' },
  { xepLoai: 'Đạt', heSoPhanVan: 1500, soTien: null },
];

describe('M20-6c: hàm thuần — tiền thưởng theo bảng, thành phần KPI', () => {
  it('kiểm thử M20 số 12: số tiền cố định, hoặc hệ số × lương hợp đồng tháng (làm tròn một lần theo thành phần)', () => {
    expect(kpiBonusAmount(TABLE, 'Tốt', { luong: 10_000_000n, donViLuong: 'THANG' }, HALF_UP)).toEqual({ amount: 3_000_000n });
    expect(kpiBonusAmount(TABLE, 'Đạt', { luong: 10_000_003n, donViLuong: 'THANG' }, HALF_UP)).toEqual({ amount: 1_500_000n }); // 1.500.000,45 → 1.500.000
    expect(kpiBonusAmount(TABLE, 'Đạt', { luong: 10_000_007n, donViLuong: 'THANG' }, { mode: 'UP', unit: 1000n })).toEqual({ amount: 1_501_000n });
    expect(kpiBonusAmount(TABLE, null, { luong: 1n, donViLuong: 'THANG' }, HALF_UP)).toMatchObject({ problem: expect.stringContaining('chưa có xếp loại') });
    expect(kpiBonusAmount(TABLE, 'Kém', { luong: 1n, donViLuong: 'THANG' }, HALF_UP)).toMatchObject({ problem: expect.stringContaining('Kém') });
    expect(kpiBonusAmount(TABLE, 'Đạt', { luong: 300_000n, donViLuong: 'NGAY' }, HALF_UP)).toMatchObject({ problem: expect.stringContaining('không tính theo tháng') });
    expect(kpiBonusAmount(TABLE, 'Đạt', null, HALF_UP)).toMatchObject({ problem: expect.stringContaining('Không có hợp đồng') });
  });

  it('thành phần cách tính KPI phải là thu nhập; tính lại giữ nguyên số, nguồn, gợi ý đã lấy', () => {
    const base: Omit<ComponentDef, 'id'> = { code: 'THUONG_KPI', name: 'Thưởng KPI', kind: 'THU_NHAP', method: 'KPI', contractItem: null, amount: null, hourKind: null, expression: null, legalRuleCode: null, legalPart: null, taxable: true, insurable: false, seq: 10, rounding: HALF_UP };
    expect(componentProblem(base, [])).toBeNull();
    expect(componentProblem({ ...base, kind: 'KHAU_TRU' }, [])).toContain('thu nhập');
    const def: ComponentDef = { ...base, id: 'k' };
    const work = { payBp: 0, standardBp: 260_000, overtime: { THUONG: 0, NGAY_NGHI: 0, NGAY_LE: 0 }, dependents: 0 };
    const cfg = { soGioMotCong: 8 } as never;
    const empty = computeLine([def], [], work, new Map(), new Map(), cfg);
    expect(empty[0]).toMatchObject({ amount: null, source: 'NHAP_TAY', suggestedAmount: null, note: expect.stringContaining('Chưa lấy') });
    const kept = computeLine([def], [], work, new Map([['k', { amount: 3_000_000n, source: 'TINH' as const, edited: false, suggestedAmount: 3_000_000n }]]), new Map(), cfg);
    expect(kept[0]).toMatchObject({ amount: 3_000_000n, source: 'TINH', suggestedAmount: 3_000_000n });
  });

  it('M14 có loại BANG_THUONG_KPI, bảng mặc định ban giám đốc (toàn công ty)', () => {
    expect(DOC_TYPES).toContain('BANG_THUONG_KPI');
    expect(DEFAULT_TIERS.BANG_THUONG_KPI).toEqual([{ bac: 1, dieuKien: [], cap: [expect.objectContaining({ cap: 1, vaiTro: ['BAN_GIAM_DOC'], phamVi: 'TOAN_CONG_TY' })] }]);
  });
});

describe.skipIf(!hasDatabase)('M20-6c: thưởng KPI sang kỳ lương (PostgreSQL)', () => {
  let t: TestApp;
  const MARK = uniq('k').replace(/-/g, '_').toUpperCase();
  let maker: TestUser; // kế toán: lập lương, cũng là nhân viên E4
  let ktt: TestUser;
  let hr: TestUser;
  let board: TestUser;
  let unitId = '';
  let compId = '';
  const emp: Record<string, string> = {};
  const card: Record<string, string> = {};
  const baseConfig = { ky: 'QUY', coTuDanhGia: true, hanBuoc: { tuDanhGia: 5, quanLy: 10, duyet: 15 }, tinhViecTuGiao: false, phanBo: [{ xepLoai: 'Tốt', toiDaPhanVan: 0 }], quyChe: { danhGia: null, thuong: null } };
  const grades = [{ hieuLucTu: '2026-01-01', muc: [{ ten: 'Tốt', tu: '7', den: '10' }, { ten: 'Đạt', tu: '0', den: '6.9999' }] }];

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body: object = {}, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  type Detail = { dong: { id: string; nhanVienId: string; tongThuNhap: string | null; khoan: { thanhPhanId: string; soTien: string | null; nguon: string; goiY: string | null; daSuaTay: boolean; boKpiId: string | null }[] }[]; coGoiYThuongKpi: boolean };
  const itemOf = (detail: Detail, e: string) => detail.dong.find((l) => l.nhanVienId === emp[e])!.khoan.find((k) => k.thanhPhanId === compId)!;
  const lineOf = (detail: Detail, e: string) => detail.dong.find((l) => l.nhanVienId === emp[e])!;

  async function attendance(month: string) {
    const att = await t.prisma.attendancePeriod.create({ data: { month: d(month), scopeKey: `DV:${unitId}`, orgUnitId: unitId, status: 'DA_CHOT', round: 1, closedAt: new Date() } });
    for (const e of Object.values(emp)) await t.prisma.attendanceSummary.create({ data: { periodId: att.id, round: 1, employeeId: e, actualBp: 0, paidLeave: {}, unpaidBp: 0, overtimeRegularMin: 0, overtimeRestDayMin: 0, overtimeHolidayMin: 0, standardBp: 260_000, days: [] } });
  }

  async function approvedCard(e: string, from: string, to: string, score: string) {
    return (await t.prisma.kpiScorecard.create({ data: { objectKind: 'CA_NHAN', employeeId: emp[e], orgUnitId: unitId, periodKind: 'QUY', fromDate: d(from), toDate: d(to), status: 'DA_DUYET', totalScore: score, approvedAt: new Date(), closedAt: new Date() } })).id;
  }

  beforeAll(async () => {
    t = await createTestApp();
    maker = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    ktt = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Phòng giả lập M20-6c', type: 'PHONG', validFrom: d('2030-01-01') } })).id;
    const employee = async (name: string, salary: bigint, userId: string | null = null) => {
      const id = (await t.prisma.employee.create({ data: { code: uniq(`NV${MARK}`), fullName: `Nhân viên giả lập ${name}`, orgUnitId: unitId, status: 'CHINH_THUC', joinDate: d('2030-01-01'), userId } })).id;
      await t.prisma.laborContract.create({ data: { employeeId: id, number: uniq('HD'), contractType: 'KHONG_XAC_DINH_THOI_HAN', effectiveFrom: d('2034-01-01'), salaryAmount: salary, allowances: [], status: 'HIEU_LUC' } });
      return id;
    };
    emp.E1 = await employee('E1', 10_000_000n);
    emp.E2 = await employee('E2', 12_000_000n);
    emp.E3 = await employee('E3', 9_000_000n);
    emp.E4 = await employee('E4', 8_000_000n, maker.id);
    await attendance('2035-04-01');
    await attendance('2035-05-01');
    card.E1old = await approvedCard('E1', '2034-10-01', '2034-12-31', '5'); // Đạt
    card.E1 = await approvedCard('E1', '2035-01-01', '2035-03-31', '8.5'); // Tốt
    card.E2 = await approvedCard('E2', '2035-01-01', '2035-03-31', '5'); // Đạt
    card.E2later = await approvedCard('E2', '2035-04-01', '2035-06-30', '9'); // kết thúc sau tháng lương — chưa dùng
    card.E4 = await approvedCard('E4', '2035-01-01', '2035-03-31', '9');
    // Bộ chưa duyệt không được dùng.
    await t.prisma.kpiScorecard.create({ data: { objectKind: 'CA_NHAN', employeeId: emp.E3, orgUnitId: unitId, periodKind: 'QUY', fromDate: d('2035-01-01'), toDate: d('2035-03-31'), status: 'CHO_DUYET', totalScore: '9' } });
    const res = await api(t.app, ktt).post('/thanh-phan-luong', { ma: `THUONG_KPI_${MARK}`, ten: 'Thưởng KPI cá nhân', loai: 'THU_NHAP', cachTinh: 'KPI', chiuThue: true, thuTu: 900 });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    compId = res.body.id;
    expect((await api(t.app, ktt).post('/thanh-phan-luong', { ma: `KPI_KT_${MARK}`, ten: 'Sai', loai: 'KHAU_TRU', cachTinh: 'KPI', thuTu: 901 })).status).toBe(400);
  });

  afterAll(async () => {
    await t?.prisma.payComponent.updateMany({ where: { code: { endsWith: MARK } }, data: { active: false } });
    await t?.prisma.appSetting.deleteMany({ where: { key: 'kpiCaNhan' } });
    await t?.app.close();
  });

  it('kiểm thử M20 số 12 (phần thưởng): bảng thưởng trống thì không có nút và API từ chối; có bảng (chưa duyệt) thì ghi gợi ý chưa xác nhận', async () => {
    await put(hr, '/chi-tieu/ca-nhan/cau-hinh', { ...baseConfig, xepLoai: grades, thuong: [] });
    const created = (await post(maker, '/bang-luong', { thang: '2035-04', donViId: unitId })) as Detail & { id: string };
    card.periodApr = created.id;
    expect(created.coGoiYThuongKpi).toBe(false);
    expect(itemOf(created, 'E1')).toMatchObject({ soTien: null, nguon: 'NHAP_TAY' });
    await post(maker, `/bang-luong/${created.id}/lay-thuong-kpi`, {}, 409);

    const cfg = await put(hr, '/chi-tieu/ca-nhan/cau-hinh', { ...baseConfig, xepLoai: grades, thuong: TABLE });
    expect(cfg.thuongDaDuyet).toBe(false);
    expect(((await get(maker, `/bang-luong/${created.id}`)) as Detail).coGoiYThuongKpi).toBe(true);
    // Người không lập lương không lấy được.
    await post(ktt, `/bang-luong/${created.id}/lay-thuong-kpi`, {}, 403);

    const pulled = await post(maker, `/bang-luong/${created.id}/lay-thuong-kpi`);
    expect(pulled.layThuongKpi.nguon).toBe('GOI_Y_CHUA_XAC_NHAN');
    expect(pulled.layThuongKpi.daLay).toEqual(expect.arrayContaining([expect.objectContaining({ nhanVienId: emp.E1, xepLoai: 'Tốt', boKpiId: card.E1 }), expect.objectContaining({ nhanVienId: emp.E2, xepLoai: 'Đạt', boKpiId: card.E2 })]));
    expect(pulled.layThuongKpi.boQua).toEqual(expect.arrayContaining([
      expect.objectContaining({ nhanVienId: emp.E3, lyDo: expect.stringContaining('Chưa có bộ KPI') }),
      expect.objectContaining({ nhanVienId: emp.E4, lyDo: expect.stringContaining('chính bạn') }),
    ]));
    expect(itemOf(pulled, 'E1')).toMatchObject({ soTien: '3000000', goiY: '3000000', nguon: 'GOI_Y_CHUA_XAC_NHAN', daSuaTay: false, boKpiId: card.E1 });
    expect(itemOf(pulled, 'E2')).toMatchObject({ soTien: '1800000', nguon: 'GOI_Y_CHUA_XAC_NHAN', boKpiId: card.E2 }); // 15% × 12.000.000
    expect(itemOf(pulled, 'E3')).toMatchObject({ soTien: null });
    expect(BigInt(lineOf(pulled, 'E1').tongThuNhap!)).toBeGreaterThanOrEqual(3_000_000n);
  });

  it('người lập sửa khoản thưởng KPI phải có lý do; lấy lại không ghi đè khoản đã sửa; bỏ sửa trả về gợi ý; tính lại giữ nguyên', async () => {
    const id = card.periodApr;
    const detail = (await get(maker, `/bang-luong/${id}`)) as Detail;
    const line = lineOf(detail, 'E1');
    await put(maker, `/bang-luong/${id}/dong/${line.id}/khoan/${compId}`, { soTien: '2500000' }, 400);
    const edited = (await put(maker, `/bang-luong/${id}/dong/${line.id}/khoan/${compId}`, { soTien: '2500000', lyDo: 'Giảm theo quyết định của trưởng phòng (giả lập)' })) as Detail;
    expect(itemOf(edited, 'E1')).toMatchObject({ soTien: '2500000', nguon: 'NHAP_TAY', daSuaTay: true });
    const again = await post(maker, `/bang-luong/${id}/lay-thuong-kpi`);
    expect(again.layThuongKpi.boQua).toEqual(expect.arrayContaining([expect.objectContaining({ nhanVienId: emp.E1, lyDo: expect.stringContaining('đã sửa tay') })]));
    expect(itemOf(again, 'E1')).toMatchObject({ soTien: '2500000', daSuaTay: true });
    const reset = (await put(maker, `/bang-luong/${id}/dong/${line.id}/khoan/${compId}`, { boSua: true })) as Detail;
    expect(itemOf(reset, 'E1')).toMatchObject({ soTien: '3000000', nguon: 'GOI_Y_CHUA_XAC_NHAN', daSuaTay: false });
    const recalc = (await post(maker, `/bang-luong/${id}/tinh-lai`)) as Detail;
    expect(itemOf(recalc, 'E1')).toMatchObject({ soTien: '3000000', nguon: 'GOI_Y_CHUA_XAC_NHAN', boKpiId: card.E1 });
    expect(itemOf(recalc, 'E2')).toMatchObject({ soTien: '1800000' });
  });

  it('bảng thưởng duyệt qua M14 (ban giám đốc); đã duyệt thì lấy gợi ý ghi nguồn TINH', async () => {
    await post(maker, '/chi-tieu/ca-nhan/bang-thuong/trinh', {}, 403);
    const submitted = await post(hr, '/chi-tieu/ca-nhan/bang-thuong/trinh', { ghiChu: 'Trình bảng thưởng giả lập' });
    expect(submitted).toMatchObject({ trangThai: 'CHO_DUYET', laBangHienTai: true });
    await post(hr, '/chi-tieu/ca-nhan/bang-thuong/trinh', {}, 409); // đang chờ duyệt
    const session = await t.prisma.approvalRequest.findFirstOrThrow({ where: { docType: 'BANG_THUONG_KPI', docId: submitted.id, status: 'DANG_DUYET' } });
    expect(session).toMatchObject({ creatorId: hr.id, projectId: null });
    expect((await get(board, '/cho-toi-duyet?loai=BANG_THUONG_KPI')).muc).toEqual(expect.arrayContaining([expect.objectContaining({ chungTuId: submitted.id })]));
    // Người trình không tự duyệt.
    await post(hr, `/chi-tieu/ca-nhan/bang-thuong/${submitted.id}/duyet`, {}, 403);
    const approved = await post(board, `/chi-tieu/ca-nhan/bang-thuong/${submitted.id}/duyet`, { yKien: 'Đồng ý (giả lập)' });
    expect(approved).toMatchObject({ daDuyet: true, lanTrinh: expect.arrayContaining([expect.objectContaining({ id: submitted.id, trangThai: 'DA_DUYET' })]) });
    expect((await get(hr, '/chi-tieu/ca-nhan/cau-hinh')).thuongDaDuyet).toBe(true);
    await post(hr, '/chi-tieu/ca-nhan/bang-thuong/trinh', {}, 409); // đã duyệt

    const pulled = await post(maker, `/bang-luong/${card.periodApr}/lay-thuong-kpi`);
    expect(pulled.layThuongKpi.nguon).toBe('TINH');
    expect(itemOf(pulled, 'E1')).toMatchObject({ soTien: '3000000', nguon: 'TINH' });
    expect(itemOf(pulled, 'E2')).toMatchObject({ soTien: '1800000', nguon: 'TINH' });
  });

  it('một kỳ KPI chỉ vào một kỳ lương: kỳ lương sau lấy bộ đã duyệt kế trước chưa dùng; bộ kết thúc sau tháng lương không dùng', async () => {
    const may = (await post(maker, '/bang-luong', { thang: '2035-05', donViId: unitId })) as Detail & { id: string };
    const pulled = await post(maker, `/bang-luong/${may.id}/lay-thuong-kpi`);
    // E1: bộ quý 1 đã vào kỳ tháng 4 → lấy bộ quý 4/2034 (Đạt, 15% × 10.000.000).
    expect(itemOf(pulled, 'E1')).toMatchObject({ soTien: '1500000', boKpiId: card.E1old, nguon: 'TINH' });
    // E2: bộ quý 1 đã dùng, bộ quý 2 kết thúc 30/6 (sau tháng 5) → không có.
    expect(pulled.layThuongKpi.boQua).toEqual(expect.arrayContaining([expect.objectContaining({ nhanVienId: emp.E2 })]));
    expect(itemOf(pulled, 'E2')).toMatchObject({ soTien: null });
  });

  it('sửa bảng thưởng khi đang chờ duyệt: bản chờ duyệt thành THAY_THE, phiên duyệt bị hủy, bảng về chưa duyệt; trả lại có lý do', async () => {
    const table2 = [{ xepLoai: 'Tốt', heSoPhanVan: null, soTien: '4000000' }];
    await put(hr, '/chi-tieu/ca-nhan/cau-hinh', { ...baseConfig, xepLoai: grades, thuong: table2 });
    const pending = await post(hr, '/chi-tieu/ca-nhan/bang-thuong/trinh');
    await put(hr, '/chi-tieu/ca-nhan/cau-hinh', { ...baseConfig, xepLoai: grades, thuong: [{ xepLoai: 'Tốt', heSoPhanVan: 2000, soTien: null }] });
    expect(await t.prisma.kpiBonusTable.findUniqueOrThrow({ where: { id: pending.id } })).toMatchObject({ status: 'THAY_THE' });
    expect(await t.prisma.approvalRequest.findFirstOrThrow({ where: { docType: 'BANG_THUONG_KPI', docId: pending.id } })).toMatchObject({ status: 'HUY' });
    await post(board, `/chi-tieu/ca-nhan/bang-thuong/${pending.id}/duyet`, {}, 409);
    const cfg = await get(hr, '/chi-tieu/ca-nhan/cau-hinh');
    expect(cfg.thuongDaDuyet).toBe(false);

    const next = await post(hr, '/chi-tieu/ca-nhan/bang-thuong/trinh');
    await post(board, `/chi-tieu/ca-nhan/bang-thuong/${next.id}/tra-lai`, {}, 400);
    const returned = await post(board, `/chi-tieu/ca-nhan/bang-thuong/${next.id}/tra-lai`, { lyDo: 'Hệ số chưa hợp lý (giả lập)' });
    expect(returned).toMatchObject({ daDuyet: false, lanTrinh: expect.arrayContaining([expect.objectContaining({ id: next.id, trangThai: 'TRA_LAI', lyDoTraLai: 'Hệ số chưa hợp lý (giả lập)' })]) });
    await get(maker, '/chi-tieu/ca-nhan/bang-thuong', 403);
  });
});
