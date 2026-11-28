// M7-1 (docs/46 mục M7): bảo hiểm (PL-12), kiểm định thiết bị (PL-11), bảo hành (PL-19), trung tâm nhắc hạn.
// Bài bắt buộc của đặc tả: TC-PL-011 (thiết bị hết hạn kiểm định hiện "không đủ điều kiện sử dụng"); TC-PL-013 (hết hạn bảo hành
// chưa có xác nhận thì không cho hoàn trả tiền giữ lại hay giải phóng bảo lãnh bảo hành); một mục không nhắc trùng trong cùng mốc;
// người dùng chỉ nhận nhắc của dự án mình. Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_DEADLINES_CONFIG, deadlinesConfigFrom, effectivePolicyStatus, equipmentEligibility, insuranceCoverage, latestInspections, NOT_ELIGIBLE_LABEL, policyInForce, reminderKey,
  warrantyReleaseState, type InspectionLike,
} from '../../app/server/src/deadlines/deadlines-calc.js';
import { enforceWarrantyGate, PL19_RULE_CODE } from '../../app/server/src/deadlines/deadlines-queries.js';
import { INITIAL_RULES } from '../../app/server/src/legal/initial-rules.js';
import { checkResult, type LegalRuleRow } from '../../app/server/src/legal/rules.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const fromToday = (offset: number) => new Date(Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`) + offset * 86_400_000).toISOString().slice(0, 10);
const inspection = (extra: Partial<InspectionLike>): InspectionLike => ({ id: 'i1', inspectionType: 'An toàn cần trục', inspectedDate: day('2026-01-10'), expiryDate: day('2027-01-10'), result: 'DAT', createdAt: day('2026-01-10'), ...extra });

describe('M7-1: hàm thuần', () => {
  it('TC-PL-011 (PL-11): kiểm định hết hạn, không đạt hoặc chưa có thì "Không đủ điều kiện sử dụng"; đúng ngày hạn vẫn còn hạn', () => {
    const eq = { requiresInspection: true };
    expect(equipmentEligibility(eq, [inspection({})], day('2027-01-10'))).toMatchObject({ tinhTrang: 'DU_DIEU_KIEN', duDieuKienSuDung: true, lyDo: [] });
    const expired = equipmentEligibility(eq, [inspection({})], day('2027-01-11'));
    expect(expired).toMatchObject({ tinhTrang: 'KHONG_DU_DIEU_KIEN', duDieuKienSuDung: false, nhan: NOT_ELIGIBLE_LABEL });
    expect(NOT_ELIGIBLE_LABEL).toBe('Không đủ điều kiện sử dụng');
    expect(expired.lyDo[0]).toMatch(/hết hạn từ ngày 10\/01\/2027/);
    expect(equipmentEligibility(eq, [], day('2026-06-01')).lyDo).toEqual(['Chưa có kết quả kiểm định.']);
    expect(equipmentEligibility(eq, [inspection({ result: 'KHONG_DAT' })], day('2026-06-01')).duDieuKienSuDung).toBe(false);
    // Lần kiểm định mới hơn của cùng loại thay lần cũ; loại khác vẫn tính riêng.
    const renewed = [inspection({}), inspection({ id: 'i2', inspectedDate: day('2027-01-05'), expiryDate: day('2028-01-05'), createdAt: day('2027-01-05') })];
    expect(latestInspections(renewed).map((i) => i.id)).toEqual(['i2']);
    expect(equipmentEligibility(eq, renewed, day('2027-06-01')).duDieuKienSuDung).toBe(true);
    expect(equipmentEligibility(eq, [...renewed, inspection({ id: 'i3', inspectionType: 'Bình chịu áp lực', expiryDate: day('2027-03-01') })], day('2027-06-01')).duDieuKienSuDung).toBe(false);
    expect(equipmentEligibility({ requiresInspection: false }, [], day('2027-06-01'))).toMatchObject({ tinhTrang: 'KHONG_CAN_KIEM_DINH', duDieuKienSuDung: true });
  });

  it('PL-12: danh mục loại bảo hiểm là cấu hình (CHUA-DOI-CHIEU); loại bắt buộc không có hợp đồng còn hiệu lực thì báo thiếu', () => {
    expect(deadlinesConfigFrom(undefined)).toEqual(DEFAULT_DEADLINES_CONFIG);
    expect(deadlinesConfigFrom({ loaiBaoHiem: [{ ma: 'A', ten: 'Loại A', benCoNghiaVuMacDinh: 'SAI', batBuoc: true }, { ma: 'A', ten: 'Trùng' }, { ma: '', ten: 'x' }], nhacSuaChuaTruocNgay: 99 })).toEqual({
      loaiBaoHiem: [{ ma: 'A', ten: 'Loại A', benCoNghiaVuMacDinh: 'KHAC', batBuoc: true }], nhacSuaChuaTruocNgay: DEFAULT_DEADLINES_CONFIG.nhacSuaChuaTruocNgay,
    });
    expect(DEFAULT_DEADLINES_CONFIG.loaiBaoHiem.every((k) => k.benCoNghiaVuMacDinh)).toBe(true); // từng loại ghi rõ bên có nghĩa vụ mua
    const policy = { kindCode: 'CONG_TRINH', status: 'HIEU_LUC' as const, startDate: day('2026-01-01'), endDate: day('2026-12-31') };
    expect(policyInForce(policy, day('2026-12-31'))).toBe(true);
    expect(policyInForce(policy, day('2027-01-01'))).toBe(false);
    expect(effectivePolicyStatus(policy, day('2027-01-01'))).toBe('HET_HAN');
    expect(effectivePolicyStatus(policy, day('2025-12-31'))).toBe('CHUA_HIEU_LUC');
    expect(effectivePolicyStatus({ ...policy, status: 'HUY' }, day('2026-06-01'))).toBe('HUY');
    const coverage = insuranceCoverage(DEFAULT_DEADLINES_CONFIG.loaiBaoHiem, [policy], day('2026-06-01'));
    expect(coverage.find((k) => k.ma === 'CONG_TRINH')).toMatchObject({ soHopDongHieuLuc: 1, thieu: false });
    expect(coverage.filter((k) => k.thieu).map((k) => k.ma)).toEqual(['NGUOI_LAO_DONG', 'BEN_THU_BA']);
    expect(insuranceCoverage(DEFAULT_DEADLINES_CONFIG.loaiBaoHiem, [policy], day('2027-06-01')).find((k) => k.ma === 'CONG_TRINH')!.thieu).toBe(true);
  });

  it('TC-PL-013 (PL-19): hết hạn bảo hành không tự coi là hoàn thành; chỉ đủ điều kiện khi mọi đợt đã có xác nhận', () => {
    const w = (status: 'DANG_BAO_HANH' | 'DA_XAC_NHAN_HOAN_THANH' | 'HUY', end = '2026-06-30') => ({ status, endDate: day(end), scope: 'Cầu giả lập' });
    expect(warrantyReleaseState([], day('2026-07-01'))).toMatchObject({ coBaoHanh: false, daXacNhanHet: false });
    expect(warrantyReleaseState([w('DANG_BAO_HANH')], day('2026-06-30'))).toMatchObject({ coBaoHanh: true, daXacNhanHet: false, soHetHanChuaXacNhan: 0 });
    const expired = warrantyReleaseState([w('DANG_BAO_HANH')], day('2026-07-01'));
    expect(expired).toMatchObject({ daXacNhanHet: false, soChuaXacNhan: 1, soHetHanChuaXacNhan: 1 });
    expect(expired.thongDiep).toMatch(/Hết hạn không tự coi là hoàn thành bảo hành/);
    expect(warrantyReleaseState([w('DA_XAC_NHAN_HOAN_THANH'), w('DANG_BAO_HANH', '2027-01-01')], day('2026-07-01')).daXacNhanHet).toBe(false);
    expect(warrantyReleaseState([w('DA_XAC_NHAN_HOAN_THANH'), w('HUY')], day('2026-07-01')).daXacNhanHet).toBe(true);
  });

  it('PL-19: quy tắc ban đầu chỉ cảnh báo; cảnh báo thì phải ghi lý do mới làm tiếp; CHAN chỉ khi pháp chế đã xác nhận', () => {
    const seed = INITIAL_RULES.find((r) => r.code === PL19_RULE_CODE)!;
    expect(seed).toBeTruthy();
    const rule = (action: 'CANH_BAO' | 'CHAN', legalStatus: LegalRuleRow['legalStatus']): LegalRuleRow => ({
      id: 'r', code: PL19_RULE_CODE, version: 1, description: seed.description, basisDocument: seed.basisDocument, basisArticle: null, basisClause: null, effectiveFrom: day('2026-01-01'), effectiveTo: null,
      fundingSources: [], directions: [], workTypes: [], params: {}, action, legalStatus, supersededAt: null,
    });
    const warn = checkResult(PL19_RULE_CODE, rule('CANH_BAO', 'GPT_DE_XUAT'), true, 'Chưa có xác nhận.');
    expect(warn.outcome).toBe('CANH_BAO');
    expect(() => enforceWarrantyGate(warn, null, 'giải tỏa')).toThrow(/ghi rõ lý do/);
    expect(() => enforceWarrantyGate(warn, '   ', 'giải tỏa')).toThrow();
    expect(enforceWarrantyGate(warn, ' Chủ đầu tư có văn bản đồng ý (giả lập) ', 'giải tỏa')).toBe('Chủ đầu tư có văn bản đồng ý (giả lập)');
    // CHAN mà pháp chế chưa xác nhận thì vẫn chỉ là cảnh báo.
    expect(checkResult(PL19_RULE_CODE, rule('CHAN', 'DA_DOI_CHIEU'), true, 'x').outcome).toBe('CANH_BAO');
    const block = checkResult(PL19_RULE_CODE, rule('CHAN', 'PHAP_CHE_XAC_NHAN'), true, 'Chưa có xác nhận.');
    expect(() => enforceWarrantyGate(block, 'Có lý do', 'giải tỏa')).toThrow(/Không giải tỏa được/);
    expect(enforceWarrantyGate(checkResult(PL19_RULE_CODE, rule('CANH_BAO', 'GPT_DE_XUAT'), false, 'Đã xác nhận.'), null, 'giải tỏa')).toBeNull();
    expect(enforceWarrantyGate(null, null, 'giải tỏa')).toBeNull();
  });

  it('không nhắc trùng trong cùng mốc: cùng mục, cùng mốc thì cùng khóa; sang mốc khác hoặc quá hạn thì khóa khác', () => {
    expect(reminderKey('BAO_HIEM', 'x', { kind: 'MOC', moc: 30 })).toBe(reminderKey('BAO_HIEM', 'x', { kind: 'MOC', moc: 30 }));
    expect(new Set([reminderKey('BAO_HIEM', 'x', { kind: 'MOC', moc: 30 }), reminderKey('BAO_HIEM', 'x', { kind: 'MOC', moc: 15 }), reminderKey('BAO_HIEM', 'x', { kind: 'QUA_HAN' }), reminderKey('KIEM_DINH', 'x', { kind: 'MOC', moc: 30 })]).size).toBe(4);
  });
});

describe.skipIf(!hasDatabase)('M7-1: bảo hiểm, kiểm định, bảo hành, trung tâm nhắc hạn (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let editor: TestUser; // phòng hợp đồng: bảo hiểm, bảo hành
  let chief: TestUser; // chỉ huy trưởng: thiết bị, bảo hành
  let director: TestUser; // giám đốc dự án: xác nhận hoàn thành bảo hành, xác nhận hoàn trả giữ lại
  let accountant: TestUser; // kế toán: bảo lãnh, bảo hiểm
  let keeper: TestUser; // thủ kho: chỉ xem
  let outsider: TestUser; // chỉ huy trưởng của dự án khác
  let admin: TestUser;
  let contractId: string;
  let bankId: string;
  let investorId: string;

  type Item = { loai: string; id: string; duAnId: string; moTa: string; hetHan: string; khoa: string; muc: { kind: string; daysLeft: number; moc?: number } };
  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  const board = async (user: TestUser, query: string) => (await get(user, `/nhac-han?${query}`)) as { muc: Item[]; tongHop: { tong: number; quaHan: number; sapDenHan: number; theoLoai: Record<string, { quaHan: number; sapDenHan: number }> }; cacLoai: string[] };
  const policy = (extra: object = {}) => ({ loai: 'CONG_TRINH', benCoNghiaVu: 'CHU_DAU_TU', tenBenMua: 'Chủ đầu tư giả lập', doanhNghiepBaoHiem: 'Bảo hiểm Giả lập Omega', soHopDong: 'BH-GL-001', soTienBaoHiem: '100000000000', hieuLucTu: '2026-01-01', hieuLucDen: '2026-12-31', ...extra });
  const newContract = async (so: string) => {
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const c = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so, ngayKy: '2025-08-01', benGiaoId: investorId, benNhanId: self.id, giaTri: '100000000000', phan: [{ ma: 'P1', ten: 'Toàn bộ', loaiGia: 'TRON_GOI' }] });
    await activateViaApi(t.app, editor, director, c.versions[0].id, { ngayHieuLuc: '2025-08-01' });
    return c.id;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án nhắc hạn giả lập');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (nhắc hạn)');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    bankId = (await createPartner(t.prisma, 'Ngân hàng Giả lập Sigma', ['NGAN_HANG'])).id;
    investorId = (await createPartner(t.prisma, 'Chủ đầu tư giả lập', ['CHU_DAU_TU'])).id;
    contractId = await newContract('HĐ-NH-01');
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'nhac-han-tong-hop.cau-hinh' } });
    await t?.close();
  });

  it('PL-12 bảo hiểm: ghi rõ bên có nghĩa vụ mua, số hợp đồng, hiệu lực; tổng hợp theo loại cảnh báo loại bắt buộc còn thiếu; nhắc theo mốc', async () => {
    await post(keeper, `/du-an/${projectId}/bao-hiem`, policy(), 403);
    await post(editor, `/du-an/${projectId}/bao-hiem`, policy({ loai: 'KHONG_CO' }), 400);
    await post(editor, `/du-an/${projectId}/bao-hiem`, policy({ hieuLucDen: '2025-12-31' }), 400);
    await post(editor, `/du-an/${projectId}/bao-hiem`, policy({ tenBenMua: ' ' }), 400);
    const created = await post(editor, `/du-an/${projectId}/bao-hiem`, policy({ hopDongId: contractId }));
    expect(created).toMatchObject({ loai: 'CONG_TRINH', tenLoai: 'Bảo hiểm công trình trong thời gian xây dựng', benCoNghiaVu: 'CHU_DAU_TU', tenBenMua: 'Chủ đầu tư giả lập', soHopDong: 'BH-GL-001', soTienBaoHiem: '100000000000', trangThai: 'HIEU_LUC', hopDongId: contractId });
    expect(created.hieuLucDen.slice(0, 10)).toBe('2026-12-31');
    // Tổng hợp theo loại tại 01/06/2026: có công trình; thiếu hai loại bắt buộc khác — chỉ cảnh báo.
    const cover = await get(keeper, `/du-an/${projectId}/bao-hiem/tong-hop?ngay=2026-06-01`);
    expect(cover.trangThaiPhapLy).toBe('CHUA_DOI_CHIEU');
    expect(cover.theoLoai.find((k: { ma: string }) => k.ma === 'CONG_TRINH')).toMatchObject({ soHopDongHieuLuc: 1, thieu: false, benCoNghiaVuMacDinh: 'CHU_DAU_TU' });
    expect(cover.canhBao).toHaveLength(2);
    expect((await get(keeper, `/du-an/${projectId}/bao-hiem/tong-hop?ngay=2027-02-01`)).canhBao).toHaveLength(3);
    // Nhắc theo mốc 30/15/7: còn 45 ngày chưa nhắc; còn 10 ngày nhắc mốc 15; quá hạn vẫn nhắc.
    const at = async (ngay: string) => (await board(keeper, `ngay=${ngay}&duAnId=${projectId}&loai=BAO_HIEM`)).muc.filter((m) => m.id === created.id);
    expect(await at('2026-11-16')).toEqual([]);
    expect((await at('2026-12-21'))[0]).toMatchObject({ loai: 'BAO_HIEM', duAnId: projectId, muc: { kind: 'MOC', moc: 15, daysLeft: 10 }, moTa: expect.stringMatching(/BH-GL-001.*bên mua: Chủ đầu tư giả lập/) });
    expect((await at('2027-01-05'))[0].muc).toMatchObject({ kind: 'QUA_HAN', daysLeft: -5 });
    // Gia hạn (sửa ngày hết hiệu lực): thôi nhắc; lịch sử giữ lần sửa.
    await put(keeper, `/bao-hiem/${created.id}`, policy({ hieuLucDen: '2027-12-31' }), 403);
    expect((await put(accountant, `/bao-hiem/${created.id}`, policy({ hieuLucDen: '2027-12-31' }))).hieuLucDen.slice(0, 10)).toBe('2027-12-31');
    expect(await at('2027-01-05')).toEqual([]);
    expect((await get(keeper, `/bao-hiem/${created.id}`)).lichSu.map((h: { thaoTac: string }) => h.thaoTac)).toEqual(['LAP', 'SUA']);
    // Kết thúc theo dõi: thôi nhắc, không sửa được nữa.
    await post(editor, `/bao-hiem/${created.id}/ket-thuc`, {}, 400);
    expect((await post(editor, `/bao-hiem/${created.id}/ket-thuc`, { lyDo: 'Công trình đã bàn giao (giả lập)' })).trangThai).toBe('DA_KET_THUC');
    expect(await at('2028-01-05')).toEqual([]);
    await put(editor, `/bao-hiem/${created.id}`, policy(), 409);
    // Người của dự án khác không thấy.
    await get(outsider, `/du-an/${projectId}/bao-hiem`, 404);
    await get(outsider, `/bao-hiem/${created.id}`, 404);
  });

  it('PL-12: danh mục loại bảo hiểm là cấu hình, chỉ quản trị đổi; hợp đồng đã lập giữ tên loại lúc lập', async () => {
    const config = await get(keeper, '/cau-hinh/nhac-han-tong-hop');
    expect(config.trangThaiPhapLy).toBe('CHUA_DOI_CHIEU');
    await put(editor, '/cau-hinh/nhac-han-tong-hop', config, 403);
    await put(admin, '/cau-hinh/nhac-han-tong-hop', { loaiBaoHiem: [{ ma: 'A', ten: 'x', benCoNghiaVuMacDinh: 'NHA_THAU', batBuoc: true }, { ma: 'A', ten: 'y', benCoNghiaVuMacDinh: 'NHA_THAU', batBuoc: true }], nhacSuaChuaTruocNgay: 3 }, 400);
    const kinds = [...config.loaiBaoHiem, { ma: 'MAY_THI_CONG', ten: 'Bảo hiểm máy thi công (giả lập)', benCoNghiaVuMacDinh: 'NHA_THAU', batBuoc: false }];
    const saved = await put(admin, '/cau-hinh/nhac-han-tong-hop', { loaiBaoHiem: kinds, nhacSuaChuaTruocNgay: 3 });
    expect(saved.loaiBaoHiem).toHaveLength(config.loaiBaoHiem.length + 1);
    const created = await post(accountant, `/du-an/${projectId}/bao-hiem`, policy({ loai: 'MAY_THI_CONG', benCoNghiaVu: 'NHA_THAU', tenBenMua: 'Xây lắp 368 (giả lập)', soHopDong: 'BH-GL-002' }));
    expect(created.tenLoai).toBe('Bảo hiểm máy thi công (giả lập)');
    await put(admin, '/cau-hinh/nhac-han-tong-hop', { loaiBaoHiem: config.loaiBaoHiem, nhacSuaChuaTruocNgay: 3 });
    expect((await get(keeper, `/bao-hiem/${created.id}`)).tenLoai).toBe('Bảo hiểm máy thi công (giả lập)');
    await post(accountant, `/bao-hiem/${created.id}/huy`, { lyDo: 'Lập thử (giả lập)' });
  });

  it('TC-PL-011 (PL-11): thiết bị hết hạn kiểm định hiện "Không đủ điều kiện sử dụng" và vào trung tâm nhắc hạn; kiểm định lại thì đủ điều kiện', async () => {
    const eq = { ma: 'CT-01', ten: 'Cần trục bánh xích 50 tấn (giả lập)', loai: 'Thiết bị nâng', chuSoHuu: 'Xây lắp 368 (giả lập)', canKiemDinh: true };
    await post(keeper, `/du-an/${projectId}/thiet-bi`, eq, 403);
    const created = await post(chief, `/du-an/${projectId}/thiet-bi`, eq);
    expect(created).toMatchObject({ ma: 'CT-01', tinhTrang: 'KHONG_DU_DIEU_KIEN', duDieuKienSuDung: false, nhan: 'Không đủ điều kiện sử dụng', lyDo: ['Chưa có kết quả kiểm định.'] });
    await post(chief, `/du-an/${projectId}/thiet-bi`, eq, 409); // trùng mã
    const kd = (extra: object = {}) => ({ loaiKiemDinh: 'Kiểm định an toàn thiết bị nâng', soGiayChungNhan: 'KD-GL-0001', toChucKiemDinh: 'Trung tâm kiểm định giả lập', ngayKiemDinh: '2025-12-01', hanKiemDinh: '2026-11-30', ketQua: 'DAT', ...extra });
    await post(chief, `/thiet-bi/${created.id}/kiem-dinh`, kd({ hanKiemDinh: '2025-11-30' }), 400);
    await post(chief, `/thiet-bi/${created.id}/kiem-dinh`, kd({ ngayKiemDinh: fromToday(1), hanKiemDinh: fromToday(300) }), 400);
    await post(keeper, `/thiet-bi/${created.id}/kiem-dinh`, kd(), 403);
    const first = await post(chief, `/thiet-bi/${created.id}/kiem-dinh`, kd());
    const firstId = first.kiemDinh[0].id as string;
    // Còn hạn (đúng ngày hạn vẫn còn): đủ điều kiện.
    expect(await get(keeper, `/thiet-bi/${created.id}?ngay=2026-11-30`)).toMatchObject({ tinhTrang: 'DU_DIEU_KIEN', duDieuKienSuDung: true });
    // Hết hạn: hiện "Không đủ điều kiện sử dụng" ở chi tiết và danh sách (người chỉ xem cũng thấy).
    const expired = await get(keeper, `/thiet-bi/${created.id}?ngay=2026-12-01`);
    expect(expired).toMatchObject({ tinhTrang: 'KHONG_DU_DIEU_KIEN', duDieuKienSuDung: false, nhan: 'Không đủ điều kiện sử dụng' });
    expect(expired.lyDo[0]).toMatch(/hết hạn từ ngày 30\/11\/2026/);
    expect(expired.kiemDinh[0]).toMatchObject({ hetHan: true, dangTinh: true });
    const list = (await get(keeper, `/du-an/${projectId}/thiet-bi?ngay=2026-12-01`)) as { id: string; nhan: string }[];
    expect(list.find((e) => e.id === created.id)!.nhan).toBe('Không đủ điều kiện sử dụng');
    // Trung tâm nhắc hạn: trước hạn nhắc theo mốc, sau hạn báo quá hạn.
    const at = async (ngay: string) => (await board(keeper, `ngay=${ngay}&loai=KIEM_DINH`)).muc.filter((m) => m.id === firstId);
    expect(await at('2026-10-01')).toEqual([]);
    expect((await at('2026-11-25'))[0]).toMatchObject({ loai: 'KIEM_DINH', muc: { kind: 'MOC', moc: 7, daysLeft: 5 }, moTa: expect.stringMatching(/CT-01/) });
    expect((await at('2026-12-05'))[0]).toMatchObject({ muc: { kind: 'QUA_HAN', daysLeft: -5 }, moTa: expect.stringMatching(/không đủ điều kiện sử dụng/) });
    // Phần mềm chỉ hiển thị và nhắc: không có quy tắc pháp lý nào bị bật CHAN.
    expect(await t.prisma.legalRule.count({ where: { action: 'CHAN', legalStatus: { not: 'PHAP_CHE_XAC_NHAN' } } })).toBe(0);
    // Kiểm định lại (dòng mới, dòng cũ giữ nguyên): đủ điều kiện, mục nhắc cũ hết.
    const again = await post(chief, `/thiet-bi/${created.id}/kiem-dinh`, kd({ soGiayChungNhan: 'KD-GL-0002', ngayKiemDinh: '2026-11-20', hanKiemDinh: '2027-11-19' }));
    expect(again.kiemDinh).toHaveLength(2);
    expect(again.kiemDinh.filter((k: { dangTinh: boolean }) => k.dangTinh).map((k: { soGiayChungNhan: string }) => k.soGiayChungNhan)).toEqual(['KD-GL-0002']);
    expect(await get(keeper, `/thiet-bi/${created.id}?ngay=2026-12-05`)).toMatchObject({ tinhTrang: 'DU_DIEU_KIEN', duDieuKienSuDung: true });
    expect(await at('2026-12-05')).toEqual([]);
    // Ngừng dùng: thôi nhắc.
    const newId = again.kiemDinh.find((k: { dangTinh: boolean }) => k.dangTinh).id as string;
    expect((await board(keeper, 'ngay=2027-11-15&loai=KIEM_DINH')).muc.some((m) => m.id === newId)).toBe(true);
    expect((await post(chief, `/thiet-bi/${created.id}/ngung-dung`, { lyDo: 'Rời công trường (giả lập)' })).trangThai).toBe('NGUNG_DUNG');
    expect((await board(keeper, 'ngay=2027-11-15&loai=KIEM_DINH')).muc.some((m) => m.id === newId)).toBe(false);
    await get(outsider, `/thiet-bi/${created.id}`, 404);
  });

  it('PL-19 bảo hành: lập đợt, yêu cầu sửa chữa, nhắc hạn; còn yêu cầu mở thì chưa xác nhận hoàn thành; người lập không tự xác nhận', async () => {
    const cId = await newContract('HĐ-NH-02');
    const body = (extra: object = {}) => ({ hopDongId: cId, phamVi: 'Cầu giả lập Km12', batDau: fromToday(-400), ketThuc: fromToday(20), ...extra });
    await post(keeper, `/du-an/${projectId}/bao-hanh`, body(), 403);
    await post(editor, `/du-an/${projectId}/bao-hanh`, body({ ketThuc: fromToday(-401) }), 400);
    const w = await post(editor, `/du-an/${projectId}/bao-hanh`, body());
    expect(w).toMatchObject({ trangThai: 'DANG_BAO_HANH', soNgayConLai: 20, hetHanChuaXacNhan: false, yeuCauSuaChua: [] });
    // Sắp hết hạn: nhắc mốc 30; hết hạn chưa xác nhận: báo quá hạn kèm câu chưa đủ điều kiện hoàn trả.
    const mine = async (query: string, id: string) => (await board(keeper, query)).muc.filter((m) => m.id === id);
    expect((await mine(`ngay=${fromToday(0)}&loai=BAO_HANH`, w.id))[0]).toMatchObject({ loai: 'BAO_HANH', muc: { kind: 'MOC', moc: 30, daysLeft: 20 } });
    expect((await mine(`ngay=${fromToday(25)}&loai=BAO_HANH`, w.id))[0]).toMatchObject({ muc: { kind: 'QUA_HAN', daysLeft: -5 }, moTa: expect.stringMatching(/chưa có xác nhận hoàn thành bảo hành/) });
    // Yêu cầu sửa chữa: quá hạn sửa thì vào trung tâm nhắc hạn.
    await post(chief, `/bao-hanh/${w.id}/yeu-cau-sua-chua`, { noiDung: 'Nứt lớp phủ mặt cầu (giả lập)', ngayYeuCau: fromToday(-10), hanSua: fromToday(-11) }, 400);
    const withClaim = await post(chief, `/bao-hanh/${w.id}/yeu-cau-sua-chua`, { noiDung: 'Nứt lớp phủ mặt cầu (giả lập)', viTri: 'Nhịp 2', ngayYeuCau: fromToday(-10), hanSua: fromToday(-2) });
    expect(withClaim).toMatchObject({ soYeuCauDangMo: 1 });
    const claim = withClaim.yeuCauSuaChua[0];
    expect(claim).toMatchObject({ so: 1, trangThai: 'MO', quaHan: true });
    expect((await mine(`ngay=${fromToday(0)}&loai=SUA_CHUA_BAO_HANH`, claim.id))[0]).toMatchObject({ loai: 'SUA_CHUA_BAO_HANH', muc: { kind: 'QUA_HAN', daysLeft: -2 } });
    // Gia hạn bảo hành về quá khứ để thử xác nhận: đến hạn rồi nhưng còn yêu cầu mở thì chưa xác nhận được.
    await put(editor, `/bao-hanh/${w.id}`, body({ ketThuc: fromToday(-1) }));
    await post(director, `/bao-hanh/${w.id}/xac-nhan-hoan-thanh`, { vanBan: 'BB-BH-01 (giả lập)', ngay: fromToday(0) }, 409);
    await post(keeper, `/yeu-cau-sua-chua/${claim.id}/da-sua`, { ngaySuaXong: fromToday(0) }, 403);
    await post(chief, `/yeu-cau-sua-chua/${claim.id}/da-sua`, { ngaySuaXong: fromToday(-20) }, 400);
    const fixed = await post(chief, `/yeu-cau-sua-chua/${claim.id}/da-sua`, { ngaySuaXong: fromToday(0), ghiChu: 'Đã thảm lại (giả lập)' });
    expect(fixed.yeuCauSuaChua[0]).toMatchObject({ trangThai: 'DA_SUA', quaHan: false });
    expect(await mine(`ngay=${fromToday(0)}&loai=SUA_CHUA_BAO_HANH`, claim.id)).toEqual([]);
    await post(chief, `/yeu-cau-sua-chua/${claim.id}/da-sua`, { ngaySuaXong: fromToday(0) }, 409);
    // Xác nhận hoàn thành: cần quyền riêng; ngày xác nhận không trước ngày hết hạn; người lập không tự xác nhận (IAM-02).
    await post(chief, `/bao-hanh/${w.id}/xac-nhan-hoan-thanh`, { vanBan: 'BB-BH-01 (giả lập)', ngay: fromToday(0) }, 403);
    await post(director, `/bao-hanh/${w.id}/xac-nhan-hoan-thanh`, { vanBan: 'BB-BH-01 (giả lập)', ngay: fromToday(-5) }, 400);
    await post(director, `/bao-hanh/${w.id}/xac-nhan-hoan-thanh`, { ngay: fromToday(0) }, 400);
    const selfMade = await post(admin, `/du-an/${projectId}/bao-hanh`, body({ phamVi: 'Đường dẫn giả lập', ketThuc: fromToday(-1) }));
    await post(admin, `/bao-hanh/${selfMade.id}/xac-nhan-hoan-thanh`, { vanBan: 'Tự xác nhận', ngay: fromToday(0) }, 403);
    await post(admin, `/bao-hanh/${selfMade.id}/huy`, { lyDo: 'Lập thử (giả lập)' });
    const done = await post(director, `/bao-hanh/${w.id}/xac-nhan-hoan-thanh`, { vanBan: 'BB-BH-01 (giả lập)', ngay: fromToday(0) });
    expect(done).toMatchObject({ trangThai: 'DA_XAC_NHAN_HOAN_THANH', vanBanXacNhan: 'BB-BH-01 (giả lập)', hetHanChuaXacNhan: false });
    expect(await mine(`ngay=${fromToday(25)}&loai=BAO_HANH`, w.id)).toEqual([]);
    await put(editor, `/bao-hanh/${w.id}`, body(), 409);
    await post(chief, `/bao-hanh/${w.id}/yeu-cau-sua-chua`, { noiDung: 'x', ngayYeuCau: fromToday(0), hanSua: fromToday(3) }, 409);
    const detail = await get(keeper, `/bao-hanh/${w.id}`);
    expect(detail.lichSu.map((h: { thaoTac: string }) => h.thaoTac)).toEqual(['LAP', 'YEU_CAU_SUA_CHUA', 'SUA', 'DA_SUA', 'XAC_NHAN_HOAN_THANH']);
    await get(outsider, `/bao-hanh/${w.id}`, 404);
  });

  it('TC-PL-013 (PL-19): hết hạn bảo hành chưa có xác nhận thì không cho hoàn trả tiền giữ lại hay giải tỏa bảo lãnh bảo hành; có xác nhận rồi mới được', async () => {
    const cId = await newContract('HĐ-NH-03');
    await put(editor, `/hop-dong/${cId}/giu-lai`, { tyLePhanVan: 500, tranTyLePhanVan: 500, loaiHoanTra: 'KHI_HET_BAO_HANH', dieuKienHoanTra: 'Có biên bản xác nhận hoàn thành bảo hành' });
    const guarantee = await post(accountant, '/bao-lanh', { duAnId: projectId, hopDongId: cId, loai: 'BAO_HANH', nganHangId: bankId, soThu: 'BL-BH-GL-01', benNhanId: investorId, giaTri: '5000000000', ngayPhatHanh: fromToday(-400), ngayHetHan: fromToday(60) });
    // Đợt bảo hành đã HẾT HẠN từ 10 ngày trước, chưa có xác nhận hoàn thành.
    const w = await post(editor, `/du-an/${projectId}/bao-hanh`, { hopDongId: cId, phamVi: 'Cầu giả lập Km15', batDau: fromToday(-375), ketThuc: fromToday(-10) });
    expect(w.hetHanChuaXacNhan).toBe(true);
    const cond = await get(keeper, `/hop-dong/${cId}/bao-hanh/dieu-kien-hoan-tra`);
    expect(cond).toMatchObject({ coBaoHanh: true, duDieuKien: false, soHetHanChuaXacNhan: 1 });
    expect(cond.kiemTraPhapLy[0]).toMatchObject({ ruleCode: 'PL-19-XAC-NHAN-BAO-HANH', outcome: 'CANH_BAO' });
    expect(cond.kiemTraPhapLy[0].rule.legalStatus).not.toBe('PHAP_CHE_XAC_NHAN');
    // Hết hạn không tự hoàn trả: tiền giữ lại vẫn chưa được hoàn trả, bảo lãnh vẫn hiệu lực.
    expect((await get(editor, `/hop-dong/${cId}/giu-lai`)).duocHoanTra).toBe(false);
    // Không cho xác nhận hoàn trả, không cho giải tỏa bảo lãnh bảo hành.
    const refusedRelease = await post(director, `/hop-dong/${cId}/giu-lai/xac-nhan-hoan-tra`, { chungCu: 'Hết hạn bảo hành (giả lập)' }, 409);
    expect(refusedRelease.message).toMatch(/chưa có xác nhận hoàn thành bảo hành/);
    const refusedRevoke = await post(accountant, `/bao-lanh/${guarantee.id}/thu-hoi`, { ngay: fromToday(0), vanBan: 'CV giải tỏa (giả lập)' }, 409);
    expect(refusedRevoke.message).toMatch(/chưa có xác nhận hoàn thành bảo hành/);
    expect((await get(editor, `/hop-dong/${cId}/giu-lai`)).duocHoanTra).toBe(false);
    expect((await get(accountant, `/bao-lanh/${guarantee.id}`)).status).toBe('HIEU_LUC');
    // Bảo lãnh loại khác của cùng hợp đồng không bị ràng buộc này.
    const other = await post(accountant, '/bao-lanh', { duAnId: projectId, hopDongId: cId, loai: 'THUC_HIEN_HD', nganHangId: bankId, soThu: 'BL-TH-GL-01', benNhanId: investorId, giaTri: '3000000000', ngayPhatHanh: fromToday(-400), ngayHetHan: fromToday(60) });
    await post(accountant, `/bao-lanh/${other.id}/thu-hoi`, { ngay: fromToday(0), vanBan: 'CV giải tỏa (giả lập)' });
    // Có xác nhận hoàn thành bảo hành rồi thì làm được, kết quả kiểm tra được lưu lại.
    await post(director, `/bao-hanh/${w.id}/xac-nhan-hoan-thanh`, { vanBan: 'BB-BH-03 (giả lập)', ngay: fromToday(0) });
    expect(await get(keeper, `/hop-dong/${cId}/bao-hanh/dieu-kien-hoan-tra`)).toMatchObject({ duDieuKien: true, soChuaXacNhan: 0 });
    const released = await post(director, `/hop-dong/${cId}/giu-lai/xac-nhan-hoan-tra`, { chungCu: 'BB-BH-03 (giả lập)' });
    expect(released).toMatchObject({ duocHoanTra: true, canhBao: [] });
    expect(released.kiemTraPhapLy[0].outcome).toBe('DAT');
    expect((await post(accountant, `/bao-lanh/${guarantee.id}/thu-hoi`, { ngay: fromToday(0), vanBan: 'CV giải tỏa (giả lập)' })).status).toBe('DA_THU_HOI');
    expect(await t.prisma.legalCheckResult.count({ where: { ruleCode: 'PL-19-XAC-NHAN-BAO-HANH', entityId: guarantee.id, outcome: 'DAT' } })).toBe(1);
  });

  it('PL-19: quy tắc chưa được pháp chế xác nhận nên không chặn cứng — vẫn làm được khi ghi rõ lý do, lý do và cảnh báo được lưu', async () => {
    const cId = await newContract('HĐ-NH-04');
    await put(editor, `/hop-dong/${cId}/giu-lai`, { tyLePhanVan: 500, tranTyLePhanVan: 500, loaiHoanTra: 'KHI_HET_BAO_HANH', dieuKienHoanTra: 'Có biên bản xác nhận hoàn thành bảo hành' });
    await post(editor, `/du-an/${projectId}/bao-hanh`, { hopDongId: cId, phamVi: 'Cống hộp giả lập', batDau: fromToday(-375), ketThuc: fromToday(-10) });
    await post(director, `/hop-dong/${cId}/giu-lai/xac-nhan-hoan-tra`, { chungCu: 'CV chủ đầu tư (giả lập)', lyDoChuaXacNhanBaoHanh: '  ' }, 409);
    const ok = await post(director, `/hop-dong/${cId}/giu-lai/xac-nhan-hoan-tra`, { chungCu: 'CV chủ đầu tư (giả lập)', lyDoChuaXacNhanBaoHanh: 'Chủ đầu tư đồng ý hoàn trả trước bằng văn bản (giả lập)' });
    expect(ok.duocHoanTra).toBe(true);
    expect(ok.canhBao[0]).toMatch(/chưa có xác nhận hoàn thành bảo hành/);
    const saved = await t.prisma.legalCheckResult.findFirst({ where: { ruleCode: 'PL-19-XAC-NHAN-BAO-HANH', entityType: 'Retention', entityId: ok.id } });
    expect(saved).toMatchObject({ outcome: 'CANH_BAO' });
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'Retention', entityId: ok.id, action: 'XAC_NHAN_HOAN_TRA' } });
    expect(JSON.stringify(audit?.after)).toMatch(/Chủ đầu tư đồng ý hoàn trả trước/);
    // Bộ quy tắc: PL-19 đang là cảnh báo, chưa đối chiếu; không quy tắc nào bị tự bật CHAN.
    const rule = await t.prisma.legalRule.findFirst({ where: { code: 'PL-19-XAC-NHAN-BAO-HANH', supersededAt: null } });
    expect(rule).toMatchObject({ action: 'CANH_BAO', legalStatus: 'GPT_DE_XUAT' });
    // Hợp đồng chưa khai báo bảo hành: giữ cách làm cũ của M1 (cần chứng cứ, người có quyền xác nhận).
    const plain = await newContract('HĐ-NH-05');
    await put(editor, `/hop-dong/${plain}/giu-lai`, { tyLePhanVan: 500, tranTyLePhanVan: 500, loaiHoanTra: 'KHI_HET_BAO_HANH', dieuKienHoanTra: 'Có biên bản xác nhận hoàn thành bảo hành' });
    expect(await get(keeper, `/hop-dong/${plain}/bao-hanh/dieu-kien-hoan-tra`)).toMatchObject({ coBaoHanh: false, duDieuKien: false, kiemTraPhapLy: [] });
    expect((await post(director, `/hop-dong/${plain}/giu-lai/xac-nhan-hoan-tra`, { chungCu: 'BB (giả lập)' })).kiemTraPhapLy).toEqual([]);
  });

  it('tồn tại của biên bản nghiệm thu đạt có điều kiện vào trung tâm nhắc hạn cho đến khi ghi nhận sửa xong', async () => {
    const record = await t.prisma.acceptanceRecord.create({
      data: { projectId, contractId, type: 'CONG_VIEC', number: 'BBNT-GL-77', date: day(fromToday(-20)), authorId: chief.id, conclusion: 'DAT_CO_DIEU_KIEN', defects: 'Sửa bề mặt bê tông (giả lập)', defectsDueDate: day(fromToday(-3)), status: 'DA_KY', signedAt: new Date() },
    });
    const mine = async () => (await board(keeper, `loai=TON_TAI_NGHIEM_THU&duAnId=${projectId}`)).muc.filter((m) => m.id === record.id);
    expect((await mine())[0]).toMatchObject({ loai: 'TON_TAI_NGHIEM_THU', muc: { kind: 'QUA_HAN', daysLeft: -3 }, moTa: expect.stringMatching(/BBNT-GL-77.*Sửa bề mặt/) });
    await post(keeper, `/nghiem-thu/bien-ban/${record.id}/ton-tai-da-sua`, { ghiChu: 'Đã sửa' }, 403);
    await post(chief, `/nghiem-thu/bien-ban/${record.id}/ton-tai-da-sua`, {}, 400);
    expect((await post(chief, `/nghiem-thu/bien-ban/${record.id}/ton-tai-da-sua`, { ghiChu: 'Đã sửa, tư vấn giám sát kiểm tra lại (giả lập)' })).tonTaiDaSuaLuc).toBeTruthy();
    expect(await mine()).toEqual([]);
    await post(chief, `/nghiem-thu/bien-ban/${record.id}/ton-tai-da-sua`, { ghiChu: 'Lần nữa' }, 409);
  });

  it('M7-3: đính kèm bản quét vào hợp đồng bảo hiểm, thiết bị, đợt bảo hành — người có quyền mới đính kèm được, người của dự án xem được', async () => {
    const p = await post(editor, `/du-an/${projectId}/bao-hiem`, policy({ soHopDong: 'BH-GL-TEP', hieuLucTu: '2030-01-01', hieuLucDen: '2030-12-31' }));
    const e = await post(chief, `/du-an/${projectId}/thiet-bi`, { ma: 'MX-TEP', ten: 'Máy xúc giả lập', canKiemDinh: false });
    expect(e).toMatchObject({ tinhTrang: 'KHONG_CAN_KIEM_DINH', duDieuKienSuDung: true });
    const w = await post(editor, `/du-an/${projectId}/bao-hanh`, { hopDongId: contractId, phamVi: 'Hạng mục thử đính kèm (giả lập)', batDau: fromToday(-10), ketThuc: fromToday(355) });
    const upload = (user: TestUser, doiTuong: string, doiTuongId: string) => api(t.app, user).upload('/tep', Buffer.from(`bản quét giả lập ${doiTuong}`), 'ban-quet-gia-lap.pdf', { doiTuong, doiTuongId });
    await upload(keeper, 'InsurancePolicy', p.id).expect(403);
    await upload(editor, 'InsurancePolicy', p.id).expect(201);
    await upload(editor, 'Equipment', e.id).expect(403); // phòng hợp đồng không lập thiết bị
    await upload(chief, 'Equipment', e.id).expect(201);
    await upload(director, 'Warranty', w.id).expect(201); // người xác nhận hoàn thành đính kèm văn bản xác nhận
    await upload(outsider, 'Warranty', w.id).expect(404);
    expect((await get(keeper, `/tep?doiTuong=InsurancePolicy&doiTuongId=${p.id}`)) as unknown[]).toHaveLength(1);
    expect((await get(outsider, `/tep?doiTuong=InsurancePolicy&doiTuongId=${p.id}`)) as unknown[]).toHaveLength(0);
    await post(editor, `/bao-hiem/${p.id}/huy`, { lyDo: 'Dọn dữ liệu thử (giả lập)' });
    await post(editor, `/bao-hanh/${w.id}/huy`, { lyDo: 'Dọn dữ liệu thử (giả lập)' });
  });

  it('trung tâm nhắc hạn: một mục chỉ một dòng và một khóa trong cùng mốc; lọc theo loại, dự án; đếm theo loại; chỉ thấy nhắc của dự án mình', async () => {
    const p = await post(editor, `/du-an/${projectId}/bao-hiem`, policy({ loai: 'BEN_THU_BA', benCoNghiaVu: 'NHA_THAU', tenBenMua: 'Xây lắp 368 (giả lập)', soHopDong: 'BH-GL-TT', hieuLucTu: '2028-01-01', hieuLucDen: '2028-12-31' }));
    const otherAdmin = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: otherProjectId }]);
    const foreign = await post(otherAdmin, `/du-an/${otherProjectId}/bao-hiem`, policy({ soHopDong: 'BH-GL-KHAC', hieuLucTu: '2028-01-01', hieuLucDen: '2028-12-31' }));
    const rows = async (user: TestUser, ngay: string, extra = '') => (await board(user, `ngay=${ngay}${extra}`)).muc.filter((m) => m.id === p.id || m.id === foreign.id);
    // Cùng mốc 15 (còn 14 và còn 9 ngày): mỗi lần chỉ MỘT dòng cho mục này, khóa không đổi → không nhắc trùng trong cùng mốc.
    const d14 = await rows(keeper, '2028-12-17');
    const d9 = await rows(keeper, '2028-12-22');
    expect(d14).toHaveLength(1);
    expect(d9).toHaveLength(1);
    expect(d14[0].khoa).toBe(`BAO_HIEM:${p.id}:MOC-15`);
    expect(d9[0].khoa).toBe(d14[0].khoa);
    // Sang mốc 7 và khi quá hạn thì khóa đổi (được nhắc lại một lần cho mốc mới).
    expect((await rows(keeper, '2028-12-26'))[0].khoa).toBe(`BAO_HIEM:${p.id}:MOC-7`);
    expect((await rows(keeper, '2029-01-02'))[0].khoa).toBe(`BAO_HIEM:${p.id}:QUA_HAN`);
    // Người của dự án này không thấy mục của dự án khác và ngược lại; quản trị thấy cả hai.
    expect((await rows(keeper, '2028-12-22')).map((m) => m.id)).toEqual([p.id]);
    expect((await rows(outsider, '2028-12-22')).map((m) => m.id)).toEqual([foreign.id]);
    expect((await rows(admin, '2028-12-22')).map((m) => m.id).sort()).toEqual([p.id, foreign.id].sort());
    // Lọc theo dự án, theo loại; bảng đếm theo loại khớp danh sách.
    expect((await rows(admin, '2028-12-22', `&duAnId=${projectId}`)).map((m) => m.id)).toEqual([p.id]);
    expect(await rows(admin, '2028-12-22', '&loai=KIEM_DINH,BAO_HANH')).toEqual([]);
    const b = await board(keeper, `ngay=2028-12-22&duAnId=${projectId}&loai=BAO_HIEM`);
    expect(b.muc.every((m) => m.loai === 'BAO_HIEM' && m.duAnId === projectId)).toBe(true);
    expect(b.tongHop.tong).toBe(b.muc.length);
    expect(b.tongHop.theoLoai.BAO_HIEM.quaHan + b.tongHop.theoLoai.BAO_HIEM.sapDenHan).toBe(b.muc.length);
    expect(b.tongHop.quaHan + b.tongHop.sapDenHan).toBe(b.tongHop.tong);
    expect(new Set(b.muc.map((m) => m.khoa)).size).toBe(b.muc.length);
    expect(b.cacLoai).toEqual(expect.arrayContaining(['BAO_LANH', 'CHUNG_CHI', 'BAO_HIEM', 'KIEM_DINH', 'BAO_HANH', 'NHAT_KY', 'TON_TAI_NGHIEM_THU', 'DE_TRINH', 'THANH_TOAN']));
    await post(editor, `/bao-hiem/${p.id}/huy`, { lyDo: 'Dọn dữ liệu thử (giả lập)' });
    await post(otherAdmin, `/bao-hiem/${foreign.id}/huy`, { lyDo: 'Dọn dữ liệu thử (giả lập)' });
    // Bảng của quản trị quét mọi dự án trong cơ sở dữ liệu thử dùng chung (các bài nạp bộ công ty giả lập thêm nhiều dự án có dự toán,
    // mỗi dự án dựng báo cáo chi phí để nhắc) nên thời gian tăng theo lượng dữ liệu của các bài khác — cho 30 giây thay vì 5 giây mặc định.
  }, 30_000);
});
