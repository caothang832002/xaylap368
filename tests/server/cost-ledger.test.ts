// M12-6 (docs/48 mục 4.5, 4.6, 4.8): sổ chi phí tự gom từ kho xuất, kỳ thầu phụ chốt, hóa đơn nhà cung cấp hàng giao thẳng;
// dựng lại sổ; báo cáo dự toán – cam kết – thực tế – đã trả, cảnh báo, nhắc loại CHI_PHI.
// Kiểm thử bắt buộc docs/48 mục 7: bài 9 (sổ tự gom), bài 10 (dựng lại sổ), bài 11 (báo cáo), phần quyền của bài 12.
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildCostReport, costLevel, paidPortion, percentDoneBp, type CellAmount, type ReportInput } from '../../app/server/src/cost/cost-report-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

describe('M12-6: hàm thuần báo cáo dự toán – thực tế', () => {
  const wbs = [
    { id: 'cau', parentId: null, code: 'C', name: 'Cầu', sortOrder: 1 },
    { id: 'm1', parentId: 'cau', code: 'M1', name: 'Mố M1', sortOrder: 1 },
    { id: 't1', parentId: 'cau', code: 'T1', name: 'Trụ T1', sortOrder: 2 },
  ];
  const codes = [
    { id: 'vl', parentId: null, code: 'VL', name: 'Vật liệu', sortOrder: 1 },
    { id: 'vl-xm', parentId: 'vl', code: 'VL-XM', name: 'Xi măng', sortOrder: 1 },
    { id: 'tp', parentId: null, code: 'TP', name: 'Thầu phụ', sortOrder: 2 },
    { id: 'k', parentId: null, code: 'K', name: 'Khác', sortOrder: 3 },
  ];
  const cell = (wbsNodeId: string | null, costCodeId: string, amount: bigint, subcontract = false): CellAmount => ({ wbsNodeId, costCodeId, amount, subcontract });
  const base = (over: Partial<ReportInput> = {}): ReportInput => ({ budget: [], commitment: [], actual: [], paid: [], wbs, codes, nearBp: 9000, overBp: 10_000, showSubcontract: true, ...over });

  it('M12 bài 11 (hàm thuần): ô theo hạng mục × khoản mục, cộng dần lên cây; tổng các ô bằng tổng sổ; ngoài dự toán; mức 90% và 100%', () => {
    const report = buildCostReport(base({
      budget: [cell('m1', 'vl-xm', 100_000_000n), cell('t1', 'vl', 50_000_000n), cell('t1', 'tp', 200_000_000n), cell(null, 'k', 10_000_000n)],
      actual: [cell('m1', 'vl-xm', 60_000_000n), cell('m1', 'vl-xm', 30_000_000n), cell('t1', 'vl', 10_000_000n), cell('t1', 'tp', 50_000_000n, true), cell(null, 'k', 10_000_000n), cell('m1', 'k', 1_000_000n)],
      commitment: [cell('t1', 'tp', 160_000_000n, true), cell('t1', 'vl', 5_000_000n)],
      paid: [cell(null, 'k', 10_000_000n), cell('t1', 'tp', 25_000_000n, true)],
    }));
    const o = (w: string | null, c: string) => report.o.find((x) => x.hangMucId === w && x.khoanMucId === c)!;
    // 90.000.000 / 100.000.000 = 90% → VANG; cam kết 0.
    expect(o('m1', 'vl-xm')).toMatchObject({ duToan: 100_000_000n, thucTe: 90_000_000n, camKet: 0n, conLai: 10_000_000n, duBaoCuoi: 90_000_000n, tyLeThucHienPhanVan: 9000, muc: 'VANG', ngoaiDuToan: false });
    // Thực hiện 25% nhưng dự báo cuối 210 triệu > dự toán 200 triệu → DO.
    expect(o('t1', 'tp')).toMatchObject({ tyLeThucHienPhanVan: 2500, duBaoCuoi: 210_000_000n, daTra: 25_000_000n, muc: 'DO' });
    expect(o('t1', 'vl')).toMatchObject({ tyLeThucHienPhanVan: 2000, muc: null });
    // Đúng 100% → DO; ô có thực tế mà không có dự toán → ngoài dự toán, không tính %.
    expect(o(null, 'k')).toMatchObject({ tyLeThucHienPhanVan: 10_000, muc: 'DO', daTra: 10_000_000n });
    expect(o('m1', 'k')).toMatchObject({ duToan: 0n, thucTe: 1_000_000n, ngoaiDuToan: true, tyLeThucHienPhanVan: null, muc: null });
    // Tổng các ô = tổng sổ; dòng cha cộng dồn cây con.
    const ledger = 60_000_000n + 30_000_000n + 10_000_000n + 50_000_000n + 10_000_000n + 1_000_000n;
    expect(report.o.reduce((s, x) => s + x.thucTe!, 0n)).toBe(ledger);
    expect(report.tongHop).toMatchObject({ duToan: 360_000_000n, thucTe: ledger, camKet: 165_000_000n, daTra: 35_000_000n });
    expect(report.hangMuc.map((h) => [h.ma, h.cap, h.thucTe])).toEqual([['C', 1, 151_000_000n], ['M1', 2, 91_000_000n], ['T1', 2, 60_000_000n], [null, 1, 10_000_000n]]);
    expect(report.hangMuc.at(-1)!.ten).toBe('Chung toàn dự án');
    expect(report.khoanMuc.map((k) => [k.ma, k.cap, k.thucTe])).toEqual([['VL', 1, 100_000_000n], ['VL-XM', 2, 90_000_000n], ['TP', 1, 50_000_000n], ['K', 1, 11_000_000n]]);
  });

  it('ngưỡng là cấu hình; % thực hiện làm tròn một lần; che phần thầu phụ với người không được xem đơn giá giao thầu', () => {
    expect(percentDoneBp(2n, 3n)).toBe(6667); // 66,666…% → 66,67%
    expect(percentDoneBp(5n, 0n)).toBeNull();
    expect(costLevel(100n, 85n, 85n, 8500, 9500)).toBe('VANG');
    expect(costLevel(100n, 85n, 85n, 9000, 10_000)).toBeNull();
    expect(costLevel(100n, 95n, 95n, 8500, 9500)).toBe('DO');
    const masked = buildCostReport(base({ showSubcontract: false, budget: [cell('t1', 'tp', 200n), cell('t1', 'vl', 100n)], actual: [cell('t1', 'tp', 150n, true), cell('t1', 'vl', 95n)] }));
    expect(masked.o.find((x) => x.khoanMucId === 'tp')).toMatchObject({ duToan: 200n, thucTe: null, conLai: null, tyLeThucHienPhanVan: null, muc: null });
    expect(masked.o.find((x) => x.khoanMucId === 'vl')).toMatchObject({ thucTe: 95n, muc: 'VANG' });
    // Tổng có lẫn phần thầu phụ thì không trả, tránh suy ngược.
    expect(masked.tongHop.thucTe).toBeNull();
    expect(masked.hangMuc.find((h) => h.ma === 'T1')!.thucTe).toBeNull();
  });

  it('đã trả: phần chi phí theo tỷ lệ tiền đã chi, làm tròn xuống, không vượt chi phí', () => {
    expect(paidPortion(6_000_000n, 5_500_000n, 6_600_000n)).toBe(5_000_000n);
    expect(paidPortion(10n, 1n, 3n)).toBe(3n); // 3,33… → 3
    expect(paidPortion(6_000_000n, 9_000_000n, 6_600_000n)).toBe(6_000_000n);
    expect(paidPortion(6_000_000n, 0n, 6_600_000n)).toBe(0n);
    expect(paidPortion(0n, 1n, 1n)).toBe(0n);
  });
});

describe.skipIf(!hasDatabase)('M12-6: sổ chi phí tự gom, dựng lại sổ, báo cáo (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let admin: TestUser;
  let accountant: TestUser;
  let chiefAccountant: TestUser;
  let supply: TestUser;
  let keeper: TestUser;
  let director: TestUser;
  let chief: TestUser;
  let editor: TestUser;
  let engineer: TestUser;
  let legal: TestUser;
  let outsider: TestUser;
  let wbsM1: string;
  let wbsT1: string;
  let cement: string;
  let steel: string;
  let sand: string;
  let warehouseId: string;
  let po: { id: string; dong: { id: string; giaoThang: boolean }[] };
  let subId: string;
  let periodId: string;
  let issue: { id: string; soPhieu: string; dong: { id: string }[] };
  let code: Record<string, string>;
  let supplierId: string;

  const call = async (method: 'post' | 'put' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const ledger = async () => (await t.prisma.costEntry.findMany({ where: { projectId }, orderBy: [{ createdAt: 'asc' }] })).map((e) => ({ nguon: e.source, soTien: e.amount, hangMuc: e.wbsNodeId, khoanMuc: e.costCodeId, ngay: e.entryDate.toISOString().slice(0, 10), maNguon: e.sourceId, chungTu: e.reference }));
  const voucher = async (body: object) => {
    const v = await post(keeper, `/kho/${warehouseId}/phieu`, body);
    await post(keeper, `/phieu-kho/${v.id}/ghi-so`);
    return v as { id: string; soPhieu: string; dong: { id: string }[] };
  };
  const todayIso = () => new Date().toISOString().slice(0, 10);

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (sổ chi phí tự gom)');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (sổ chi phí tự gom)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    legal = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: otherProjectId }]);
    wbsM1 = (await t.prisma.wbsNode.create({ data: { projectId, code: 'M1', name: 'Mố M1 (giả lập)', kind: 'MO' } })).id;
    wbsT1 = (await t.prisma.wbsNode.create({ data: { projectId, code: 'T1', name: 'Trụ T1 (giả lập)', kind: 'TRU' } })).id;

    // Khoản mục con "VL-XM" và ánh xạ nhóm vật tư XI_MANG → VL-XM (cấu hình M12-6).
    const vl = ((await get(admin, '/khoan-muc-chi-phi')) as { id: string; ma: string }[]).find((c) => c.ma === 'VL')!;
    await post(admin, '/khoan-muc-chi-phi', { ma: 'VL-XM', ten: 'Xi măng (giả lập)', chaId: vl.id });
    code = Object.fromEntries(((await get(admin, '/khoan-muc-chi-phi')) as { id: string; ma: string }[]).map((c) => [c.ma, c.id]));
    const config = await get(admin, '/cau-hinh-chi-phi');
    await put(admin, '/cau-hinh-chi-phi', { ...config, khoanMucTheoNhomVatTu: { XI_MANG: 'KHONG-CO' } }, 400);
    expect(await put(admin, '/cau-hinh-chi-phi', { ...config, khoanMucTheoNhomVatTu: { XI_MANG: 'vl-xm' } })).toMatchObject({ khoanMucTheoNhomVatTu: { XI_MANG: 'VL-XM' } });

    supplierId = (await createPartner(t.prisma, 'Nhà cung cấp giả lập (M12-6)', ['NHA_CUNG_CAP'])).id;
    cement = (await post(supply, '/vat-tu', { ma: uniq('XM'), ten: 'Xi măng PCB40 giả lập', donVi: 'tấn', nhom: 'XI_MANG' })).id;
    steel = (await post(supply, '/vat-tu', { ma: uniq('THEP'), ten: 'Thép D16 giả lập', donVi: 'kg' })).id;
    sand = (await post(supply, '/vat-tu', { ma: uniq('CAT'), ten: 'Cát vàng giao thẳng giả lập', donVi: 'm3' })).id;
    warehouseId = (await post(supply, '/kho', { ma: uniq('KCT'), ten: 'Kho công trình giả lập (M12-6)', loai: 'CONG_TRINH', projectId })).id;
    const requisition = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, {
      ngay: '2026-10-01', dong: [{ vatTuId: cement, soLuong: '100', hangMucId: wbsM1 }, { vatTuId: steel, soLuong: '5000', hangMucId: wbsT1 }, { vatTuId: sand, soLuong: '50', hangMucId: wbsT1 }],
    });
    await post(chief, `/de-xuat-vat-tu/${requisition.id}/gui`);
    await post(director, `/de-xuat-vat-tu/${requisition.id}/duyet`, {});
    const [reqCement, reqSteel, reqSand] = requisition.dong.map((d: { id: string }) => d.id);
    const order = await post(supply, `/du-an/${projectId}/don-mua`, {
      ngay: '2026-10-02', nhaCungCapId: supplierId, thueSuatPhanVan: 1000,
      dong: [{ dongDeXuatId: reqCement, soLuong: '60', donGia: '1500000' }, { dongDeXuatId: reqSteel, soLuong: '1000', donGia: '15000' }, { dongDeXuatId: reqSand, soLuong: '50', donGia: '200000', giaoThang: true }],
    });
    await post(supply, `/don-mua/${order.id}/trinh`);
    po = await post(director, `/don-mua/${order.id}/duyet`, {});

    // Hợp đồng nhận thầu và hợp đồng giao thầu (giả lập): thầu phụ làm bê tông trụ T1, 200 m3 × 500.000 = 100 triệu.
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (M12-6)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập, M12-6)', ['THANH_VIEN_LIEN_DANH'], true);
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập (M12-6)', ['THAU_PHU']);
    const main = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so: uniq('HĐ-CP'), ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000', phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }] });
    const lineA = (await post(editor, `/phien-ban/${main.versions[0].id}/boq`, { phanId: main.parts[0].id, noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000', hangMucId: wbsT1 })).lineKey as string;
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    const sub = await createContractViaApi(t.app, editor, projectId, { chieu: 'GIAO_THAU', so: uniq('HĐTP-CP'), ngayKy: '2026-08-15', benGiaoId: self.id, benNhanId: subPartner.id, giaTri: '100000000', hopDongChaId: main.id, phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }] });
    subId = sub.id;
    const subLine = (await post(editor, `/phien-ban/${sub.versions[0].id}/boq`, { phanId: sub.parts[0].id, noiDung: 'Bê tông thân trụ (giao thầu)', donVi: 'm3', khoiLuong: '200', donGia: '500000', dongChaLineKey: lineA, hangMucId: wbsT1 })).lineKey as string;
    await activateViaApi(t.app, editor, director, sub.versions[0].id, { ngayHieuLuc: '2026-08-15' });
    await put(chief, `/du-an/${projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } });
    const accept = async (hopDongId: string, dong: object[]) => {
      const record = await post(engineer, `/du-an/${projectId}/nghiem-thu/bien-ban`, { hopDongId, loai: 'CONG_VIEC', so: uniq('BB-CP'), ngay: '2026-10-08', viTri: 'Trụ T1', ketLuan: 'DAT', tonTai: null, dong });
      await post(engineer, `/nghiem-thu/bien-ban/${record.id}/trinh-ky`);
      await post(chief, `/nghiem-thu/bien-ban/${record.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' });
    };
    await accept(main.id, [{ dongBoqKey: lineA, khoiLuong: '100' }]);
    await accept(sub.id, [{ dongBoqKey: subLine, khoiLuong: '40' }]);
    await put(director, `/hop-dong/${sub.id}/quy-dinh-ap-dung`, { quyDinhChon: 'QUY_DINH_TU_MOC_CHUYEN_TIEP', canCu: 'Biên bản thống nhất giả lập về quy định áp dụng' });
    await post(legal, `/hop-dong/${sub.id}/quy-dinh-ap-dung/xac-nhan`);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M12 bài 9 (kho): phiếu xuất ghi đúng giá trị sổ kho và hạng mục; phiếu hoàn ghi âm; xuất cấp hộ thầu phụ không ghi; nhập kho không ghi', async () => {
    expect(po.dong.map((d) => d.giaoThang)).toEqual([false, false, true]);
    // Nhập 30 tấn xi măng theo đơn mua: chưa phải chi phí.
    await voucher({ loai: 'PHIEU_NHAP', ngay: '2026-10-05', donMuaId: po.id, soChungTu: 'BBGN giả lập', dong: [{ dongDonMuaId: po.dong[0].id, soLuong: '30' }] });
    expect(await ledger()).toEqual([]);
    // Dòng giao thẳng không nhập kho được.
    const direct = await post(keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_NHAP', ngay: '2026-10-05', donMuaId: po.id, soChungTu: 'BBGN giả lập', dong: [{ dongDonMuaId: po.dong[2].id, soLuong: '10' }] });
    expect((await post(keeper, `/phieu-kho/${direct.id}/ghi-so`, undefined, 409)).chiTiet[0]).toMatch(/hàng giao thẳng công trình, không nhập kho/);
    expect((await api(t.app, keeper).delete(`/phieu-kho/${direct.id}`)).status).toBe(200);

    // Xuất 10 tấn cho mố M1 (giá bình quân 1.500.000) → 15 triệu, khoản mục theo nhóm vật tư XI_MANG → VL-XM. Thủ kho ghi sổ được.
    issue = await voucher({ loai: 'PHIEU_XUAT', ngay: '2026-10-06', doiTuongXuat: 'HANG_MUC', hangMucId: wbsM1, dong: [{ vatTuId: cement, soLuong: '10' }] });
    expect(await ledger()).toEqual([{ nguon: 'KHO_XUAT', soTien: 15_000_000n, hangMuc: wbsM1, khoanMuc: code['VL-XM'], ngay: '2026-10-06', maNguon: `${issue.id}/${issue.dong[0].id}`, chungTu: issue.soPhieu }]);
    // Hoàn 2 tấn → −3 triệu, cùng hạng mục của phiếu xuất gốc.
    const back = await voucher({ loai: 'PHIEU_HOAN', ngay: '2026-10-07', phieuGocId: issue.id, dong: [{ dongGocId: issue.dong[0].id, soLuong: '2' }] });
    expect((await ledger())[1]).toMatchObject({ nguon: 'KHO_XUAT', soTien: -3_000_000n, hangMuc: wbsM1, khoanMuc: code['VL-XM'], ngay: '2026-10-07', maNguon: `${back.id}/${back.dong[0].id}` });
    // Cấp hộ 2 tấn cho thầu phụ: không ghi (đã nằm trong giá trị thầu phụ), phiếu hoàn của nó cũng không.
    const supplied = await voucher({ loai: 'PHIEU_XUAT', ngay: '2026-10-09', doiTuongXuat: 'THAU_PHU', hopDongThauPhuId: subId, dong: [{ vatTuId: cement, soLuong: '3' }] });
    await voucher({ loai: 'PHIEU_HOAN', ngay: '2026-10-10', phieuGocId: supplied.id, dong: [{ dongGocId: supplied.dong[0].id, soLuong: '1' }] });
    expect(await ledger()).toHaveLength(2);
    // Bút toán tự gom không đảo tay được; sổ không sửa, không xóa được.
    const auto = await t.prisma.costEntry.findFirstOrThrow({ where: { projectId, source: 'KHO_XUAT' } });
    expect((await post(accountant, `/but-toan-chi-phi/${auto.id}/dao`, { lyDo: 'Thử đảo tay' }, 409)).message).toMatch(/không đảo tay được/);
    await expect(t.prisma.costEntry.update({ where: { id: auto.id }, data: { amount: 1n } })).rejects.toThrow();
  });

  it('M12 bài 9 (hóa đơn): hàng giao thẳng ghi khi duyệt trả, hủy hóa đơn thì đảo; hàng có nhập kho không ghi', async () => {
    const body = (so: string, dong: object[]) => ({ donMuaId: po.id, so, kyHieu: 'GL/26E', ngay: '2026-10-11', thueSuatPhanVan: 1000, dong });
    // Hóa đơn xi măng (đã nhập kho 30 tấn): duyệt trả nhưng không ghi sổ chi phí (đã tính khi xuất).
    const cementInvoice = await post(accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, body('0101', [{ dongDonMuaId: po.dong[0].id, soLuong: '30', donGia: '1500000' }]));
    await post(chiefAccountant, `/hoa-don-nha-cung-cap/${cementInvoice.id}/duyet-tra`);
    expect(await t.prisma.costEntry.count({ where: { projectId, source: 'HOA_DON_NCC' } })).toBe(0);
    // Cát giao thẳng: thủ kho lập biên bản giao nhận 50 m3, chỉ huy trưởng xác nhận (M12-6b) — thay phiếu nhập trong đối chiếu ba chiều.
    const note = await post(keeper, `/du-an/${projectId}/bien-ban-giao-nhan`, { donMuaId: po.id, ngay: '2026-10-10', soChungTu: 'PGH giả lập', dong: [{ dongDonMuaId: po.dong[2].id, soLuong: '50' }] });
    await post(chief, `/bien-ban-giao-nhan/${note.id}/xac-nhan`);
    // Hóa đơn cát giao thẳng 30 m3: khớp biên bản giao nhận, duyệt trả thì ghi 6 triệu vào trụ T1.
    const sandInvoice = await post(accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, body('0102', [{ dongDonMuaId: po.dong[2].id, soLuong: '30', donGia: '200000' }]));
    expect(sandInvoice.trangThai).toBe('CHO_DUYET');
    expect(await t.prisma.costEntry.count({ where: { projectId, source: 'HOA_DON_NCC' } })).toBe(0); // chưa duyệt trả: chưa ghi
    await post(chiefAccountant, `/hoa-don-nha-cung-cap/${sandInvoice.id}/duyet-tra`);
    const sandRows = (await ledger()).filter((e) => e.nguon === 'HOA_DON_NCC');
    expect(sandRows).toEqual([{ nguon: 'HOA_DON_NCC', soTien: 6_000_000n, hangMuc: wbsT1, khoanMuc: code.VL, ngay: '2026-10-11', maNguon: expect.stringMatching(new RegExp(`^${sandInvoice.id}/`)), chungTu: 'HĐ GL/26E 0102' }]);
    // Hóa đơn cát thứ hai 20 m3 duyệt rồi hủy: ghi +4 triệu rồi đảo −4 triệu (ngày hôm nay).
    const second = await post(accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, body('0103', [{ dongDonMuaId: po.dong[2].id, soLuong: '20', donGia: '200000' }]));
    await post(chiefAccountant, `/hoa-don-nha-cung-cap/${second.id}/duyet-tra`);
    await post(accountant, `/hoa-don-nha-cung-cap/${second.id}/huy`, { lyDo: 'Nhà cung cấp xuất lại hóa đơn (giả lập)' });
    const secondRows = (await ledger()).filter((e) => e.maNguon?.startsWith(second.id));
    expect(secondRows.map((e) => [e.soTien, e.ngay])).toEqual([[4_000_000n, '2026-10-11'], [-4_000_000n, todayIso()]]);
    // Trả 5,5 triệu cho hóa đơn cát 0102 (tổng 6,6 triệu) — dùng ở bài báo cáo.
    await post(accountant, `/du-an/${projectId}/chi-nha-cung-cap`, { nhaCungCapId: supplierId, ngay: '2026-10-20', soTien: '5500000', chungTu: 'UNC giả lập M12-6', phanBo: [{ hoaDonId: sandInvoice.id, soTien: '5500000' }] });
  });

  it('M12 bài 9 (thầu phụ): kỳ giao thầu chốt ghi theo dòng kỳ; hủy chốt ghi đảo; chốt lại ghi lại', async () => {
    const step = (user: TestUser, buoc: string, b?: object) => post(user, `/thanh-toan/ky/${periodId}/${buoc}`, b);
    periodId = (await post(editor, `/hop-dong/${subId}/thanh-toan/ky`, { tuNgay: '2026-10-01', denNgay: '2026-10-31' })).id;
    await step(editor, 'trinh-duyet');
    await step(director, 'duyet', { dongY: true });
    await step(editor, 'gui', { ngayGui: '2026-11-02' });
    await step(accountant, 'chap-nhan', { giaTriDuocChapNhan: '17000000' });
    expect(await t.prisma.costEntry.count({ where: { projectId, source: 'THAU_PHU' } })).toBe(0);
    await step(accountant, 'chot');
    // 40 m3 × 500.000 = 20 triệu, trước khấu trừ cấp hộ; hạng mục theo dòng BOQ (trụ T1), khoản mục TP; ngày cuối kỳ.
    let rows = (await ledger()).filter((e) => e.nguon === 'THAU_PHU');
    expect(rows.map((e) => [e.soTien, e.hangMuc, e.khoanMuc, e.ngay])).toEqual([[20_000_000n, wbsT1, code.TP, '2026-10-31']]);
    expect(rows[0].chungTu).toMatch(/^Kỳ 1 HĐ HĐTP-CP/);
    await step(chiefAccountant, 'huy-chot', { lyDo: 'Tính lại (giả lập)' });
    rows = (await ledger()).filter((e) => e.nguon === 'THAU_PHU');
    expect(rows.map((e) => [e.soTien, e.ngay])).toEqual([[20_000_000n, '2026-10-31'], [-20_000_000n, todayIso()]]);
    await step(accountant, 'chot');
    rows = (await ledger()).filter((e) => e.nguon === 'THAU_PHU');
    expect(rows.map((e) => e.soTien)).toEqual([20_000_000n, -20_000_000n, 20_000_000n]);
    // Thầu phụ được trả 8,5 triệu của 17 triệu được chấp nhận (dựng thẳng sổ thu chi M5) — dùng ở bài báo cáo.
    const period = await t.prisma.paymentPeriod.findUniqueOrThrow({ where: { id: periodId }, include: { contract: true } });
    const cash = await t.prisma.cashEntry.create({ data: { projectId, contractId: subId, direction: 'CHI', date: new Date('2026-11-05'), amount: 8_500_000n, partnerId: period.contract.partyBId, paymentPeriodId: periodId, documentRef: 'UNC thầu phụ giả lập' } });
    await t.prisma.cashAllocation.create({ data: { projectId, contractId: subId, cashEntryId: cash.id, paymentPeriodId: periodId, amount: 8_500_000n } });
  });

  it('M12 bài 10: dựng lại sổ từ nguồn ra đúng bằng sổ đang có đến từng đồng; lệch thì báo và ghi bù được', async () => {
    await post(chief, `/du-an/${projectId}/chi-phi/so/dung-lai`, undefined, 403);
    await post(outsider, `/du-an/${projectId}/chi-phi/so/dung-lai`, undefined, 404);
    const ok = await post(accountant, `/du-an/${projectId}/chi-phi/so/dung-lai`);
    expect(ok).toMatchObject({ khop: true, chenhLech: [], soButToanGhiBu: 0, tongSoTuGom: '38000000', tongDungLai: '38000000' });
    // Đổi cấu hình khoản mục sau khi đã ghi: sổ cũ giữ khoản mục lúc ghi, dựng lại vẫn khớp.
    const config = await get(admin, '/cau-hinh-chi-phi');
    await put(admin, '/cau-hinh-chi-phi', { ...config, khoanMucTheoNhomVatTu: {} });
    expect((await post(accountant, `/du-an/${projectId}/chi-phi/so/dung-lai`)).khop).toBe(true);
    await put(admin, '/cau-hinh-chi-phi', config);
    // Một bút toán lạc (giả lập lỗi): dựng lại chỉ ra đúng dòng lệch 1 đồng; ghi bù cần quyền ghi sổ, sau đó khớp lại.
    await t.prisma.costEntry.create({ data: { projectId, entryDate: new Date('2026-10-06'), wbsNodeId: wbsM1, costCodeId: code['VL-XM'], amount: 1n, source: 'KHO_XUAT', sourceId: `${issue.id}/${issue.dong[0].id}`, description: 'Bút toán lạc giả lập' } });
    const bad = await post(accountant, `/du-an/${projectId}/chi-phi/so/dung-lai`);
    expect(bad.khop).toBe(false);
    expect(bad.chenhLech).toEqual([{ nguon: 'KHO_XUAT', maNguon: `${issue.id}/${issue.dong[0].id}`, hangMucId: wbsM1, khoanMucId: code['VL-XM'], trenSo: '15000001', dungLai: '15000000' }]);
    await post(director, `/du-an/${projectId}/chi-phi/so/dung-lai?ghi=1`, undefined, 403);
    expect(await post(accountant, `/du-an/${projectId}/chi-phi/so/dung-lai?ghi=1`)).toMatchObject({ soButToanGhiBu: 1 });
    expect(await post(accountant, `/du-an/${projectId}/chi-phi/so/dung-lai`)).toMatchObject({ khop: true, tongSoTuGom: '38000000' });
    expect(await t.prisma.auditLog.count({ where: { entityType: 'CostEntry', entityId: projectId, action: 'DUNG_LAI_SO' } })).toBe(1);
  });

  it('M12 bài 11: dự toán theo phiên bản hiệu lực; cam kết đúng; tổng các ô bằng tổng sổ; ngoài dự toán; vượt 90%, 100%; nhắc CHI_PHI; quyền (bài 12)', async () => {
    // Ghi tay chi phí chung, tài chính, khác.
    const manual = (khoanMucId: string, soTien: string) => post(accountant, `/du-an/${projectId}/chi-phi/so`, { ngay: '2026-11-10', khoanMucId, soTien, chungTu: 'PC giả lập', moTa: 'Chi phí giả lập' });
    await manual(code.CPC, '9000000');
    await manual(code.TC, '1000000');
    await manual(code.K, '500000');
    // Dự toán đã duyệt: bản 0 hiệu lực 01/10/2026, bản 1 hiệu lực 01/12/2099 (dựng thẳng vào cơ sở dữ liệu).
    const budget = async (version: number, effectiveDate: string, lines: [string | null, string, bigint][]) => {
      const b = await t.prisma.costBudget.create({ data: { projectId, version, status: 'DA_DUYET', effectiveDate: new Date(effectiveDate), createdById: director.id, approvedById: accountant.id, approvedAt: new Date() } });
      await t.prisma.costBudgetLine.createMany({ data: lines.map(([wbsNodeId, c, amount], i) => ({ projectId, budgetId: b.id, wbsNodeId, costCodeId: code[c], amount, sortOrder: i })) });
    };
    await budget(0, '2026-10-01', [[wbsM1, 'VL-XM', 60_000_000n], [wbsT1, 'VL', 30_000_000n], [wbsT1, 'TP', 25_000_000n], [null, 'CPC', 10_000_000n], [null, 'TC', 1_000_000n]]);
    await budget(1, '2099-12-01', [[null, 'CPC', 20_000_000n]]);

    const view = await get(director, `/du-an/${projectId}/chi-phi/bao-cao?ngay=${todayIso()}`);
    expect(view).toMatchObject({ duocXemSoTien: true, duToan: { phienBan: 0 }, nguong: { sapVuotPhanVan: 9000, vuotPhanVan: 10_000 } });
    const o = (w: string | null, c: string) => view.o.find((x: { hangMucId: string | null; khoanMucId: string }) => x.hangMucId === w && x.khoanMucId === code[c]);
    // Xi măng mố M1: thực tế 15 − 3 = 12 triệu; cam kết 30 tấn chưa nhận × 1,5 triệu = 45 triệu.
    expect(o(wbsM1, 'VL-XM')).toMatchObject({ duToan: '60000000', thucTe: '12000000', camKet: '45000000', daTra: '0', duBaoCuoi: '57000000', tyLeThucHienPhanVan: 2000, muc: null });
    // Vật liệu trụ T1: cát 6 triệu (hóa đơn hủy đã đảo); cam kết thép 1000 kg × 15.000 + cát còn 20 m3 chưa có hóa đơn 4 triệu; đã trả 5 triệu.
    expect(o(wbsT1, 'VL')).toMatchObject({ duToan: '30000000', thucTe: '6000000', camKet: '19000000', daTra: '5000000', muc: null });
    // Thầu phụ trụ T1: 20 triệu; cam kết 100 − 20 = 80 triệu → dự báo cuối vượt dự toán 25 triệu → đỏ; đã trả 20 × 8,5/17 = 10 triệu.
    expect(o(wbsT1, 'TP')).toMatchObject({ thucTe: '20000000', camKet: '80000000', duBaoCuoi: '100000000', daTra: '10000000', tyLeThucHienPhanVan: 8000, muc: 'DO' });
    // Chi phí chung 9/10 = 90% → vàng; tài chính 100% → đỏ; khác không có dự toán → ngoài dự toán.
    expect(o(null, 'CPC')).toMatchObject({ tyLeThucHienPhanVan: 9000, muc: 'VANG', daTra: '9000000' });
    expect(o(null, 'TC')).toMatchObject({ tyLeThucHienPhanVan: 10_000, muc: 'DO' });
    expect(o(null, 'K')).toMatchObject({ duToan: '0', thucTe: '500000', ngoaiDuToan: true, muc: null });
    // Tổng các ô = tổng sổ đến ngày xem.
    const sum = (await t.prisma.costEntry.aggregate({ where: { projectId, entryDate: { lte: new Date(todayIso()) } }, _sum: { amount: true } }))._sum.amount!;
    expect(sum).toBe(48_500_000n);
    expect(view.o.reduce((s: bigint, x: { thucTe: string }) => s + BigInt(x.thucTe), 0n)).toBe(sum);
    expect(view.tongHop).toMatchObject({ duToan: '126000000', thucTe: '48500000', camKet: '144000000', daTra: '25500000' });
    expect(view.hangMuc.map((h: { ma: string | null }) => h.ma)).toEqual(['M1', 'T1', null]);

    // Ngày xem trước hiệu lực của bản 0: chưa có dự toán, mọi ô có thực tế là ngoài dự toán; ngày sau 01/12/2099 dùng bản 1.
    const early = await get(director, `/du-an/${projectId}/chi-phi/bao-cao?ngay=2026-09-30`);
    expect(early.duToan).toBeNull();
    expect(early.tongHop.thucTe).toBe('0');
    const later = await get(director, `/du-an/${projectId}/chi-phi/bao-cao?ngay=2099-12-05`);
    expect(later.duToan.phienBan).toBe(1);
    expect(later.o.find((x: { khoanMucId: string; hangMucId: string | null }) => x.khoanMucId === code.CPC && x.hangMucId === null)).toMatchObject({ duToan: '20000000', tyLeThucHienPhanVan: 4500, muc: null });

    // Nhắc CHI_PHI: các ô vàng, đỏ của dự án; mức là một phần của khóa.
    const board = await get(director, `/nhac-han?ngay=${todayIso()}&loai=CHI_PHI&duAnId=${projectId}`);
    expect(board.muc.map((m: { moTa: string; muc: { kind: string } }) => [m.muc.kind, m.moTa]).sort()).toEqual([
      ['MOC', 'Chi phí Chung toàn dự án — CPC Chi phí chung công trường sắp vượt dự toán (thực hiện 90%)'],
      ['QUA_HAN', 'Chi phí Chung toàn dự án — TC Tài chính đã vượt dự toán (thực hiện 100%)'],
      ['QUA_HAN', 'Chi phí T1 Trụ T1 (giả lập) — TP Thầu phụ dự báo cuối vượt dự toán (thực hiện 80%)'],
    ]);
    expect((await get(chief, `/nhac-han?ngay=${todayIso()}&loai=CHI_PHI`)).muc).toEqual([]);

    // Quyền (bài 12): chỉ huy trưởng, phòng hợp đồng xem được báo cáo nhưng mọi số tiền là null; không xuất Excel được; người ngoài không thấy.
    for (const user of [chief, editor]) {
      const masked = await get(user, `/du-an/${projectId}/chi-phi/bao-cao?ngay=${todayIso()}`);
      expect(masked.duocXemSoTien).toBe(false);
      expect(masked.tongHop).toMatchObject({ duToan: null, thucTe: null, camKet: null, daTra: null, muc: null });
      expect(masked.o.every((x: { thucTe: unknown; duToan: unknown }) => x.thucTe === null && x.duToan === null)).toBe(true);
      await get(user, `/du-an/${projectId}/chi-phi/bao-cao/xuat-excel`, 403);
    }
    await get(outsider, `/du-an/${projectId}/chi-phi/bao-cao`, 404);
    const file = await api(t.app, director).get(`/du-an/${projectId}/chi-phi/bao-cao/xuat-excel?ngay=${todayIso()}`);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toMatch(/spreadsheetml/);
    // Xem báo cáo và xuất tệp ghi nhật ký truy cập (M8-2).
    expect(await t.prisma.accessLog.count({ where: { userId: director.id, projectId, path: { contains: 'chi-phi/bao-cao' } } })).toBeGreaterThanOrEqual(2);
  });
});
