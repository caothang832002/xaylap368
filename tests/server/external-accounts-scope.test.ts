// M8-6 (docs/46 mục M8, ghi chú M8-2 và M8-4): phần việc mở thêm cho tài khoản ngoài, bật theo từng dự án, mặc định tắt —
// thầu phụ xem kỳ thanh toán, vật tư cấp hộ, tồn tại được giao của hợp đồng mình; thầu phụ thấy đơn giá của chính hợp đồng mình
// (che theo từng hợp đồng); tư vấn giám sát xem hợp đồng nhận thầu và BOQ. Mỗi đường dẫn mở thêm đều có phần kiểm
// "không thấy phần của bên khác". Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXTERNAL_FEATURES, EXTERNAL_FEATURES_OFF, externalAttachmentAllowed, externalGateOpen, externalRowCondition, featureFlagsOf, ownContractIdsWith } from '../../app/server/src/access/external-access.js';
import { canSeeContractPriceTotals, outputContextFor, toOutput } from '../../app/server/src/access/redaction.js';
import type { ExternalFeatureFlags, UserContext } from '../../app/server/src/access/user-context.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const KHONG_KHOP = '00000000-0000-0000-0000-000000000000';
const on = (...names: (keyof ExternalFeatureFlags)[]): ExternalFeatureFlags => ({ ...EXTERNAL_FEATURES_OFF, ...Object.fromEntries(names.map((n) => [n, true])) });
const subCtx = (flags: Record<string, ExternalFeatureFlags> | undefined, partnerId: string | null = 'dt1'): UserContext => ({
  userId: 'u', username: 'u', fullName: 'U', roles: [{ role: 'THAU_PHU', projectId: 'p1' }], grants: [], external: true, partnerId,
  ...(flags ? { externalScope: { features: flags, ownContracts: [{ id: 'hd-minh', projectId: 'p1' }] } } : {}),
});
const tvgsCtx = (flags: Record<string, ExternalFeatureFlags> = {}): UserContext => ({ userId: 'u', username: 'u', fullName: 'U', roles: [{ role: 'TU_VAN_GIAM_SAT', projectId: 'p1' }], grants: [], external: true, partnerId: null, externalScope: { features: flags, ownContracts: [] } });

describe('M8-6: cờ mở thêm theo dự án cho tài khoản ngoài (hàm thuần)', () => {
  it('mặc định tắt hết: chưa có dòng cấu hình, hoặc ngữ cảnh thiếu thông tin, đều coi là tắt', () => {
    expect(featureFlagsOf(null)).toEqual(EXTERNAL_FEATURES_OFF);
    expect(Object.values(EXTERNAL_FEATURES_OFF).every((v) => v === false)).toBe(true);
    expect(EXTERNAL_FEATURES.map((f) => f.ma).sort()).toEqual(Object.keys(EXTERNAL_FEATURES_OFF).sort());
    expect(featureFlagsOf({ subPayments: true, subOwnPrices: true })).toEqual(on('thauPhuXemKyThanhToan', 'thauPhuXemDonGia'));
    expect(ownContractIdsWith(subCtx(undefined), 'thauPhuXemKyThanhToan')).toEqual([]);
    expect(ownContractIdsWith(subCtx({}), 'thauPhuXemKyThanhToan')).toEqual([]);
    // Cờ bật ở dự án khác không mở dự án này.
    expect(ownContractIdsWith(subCtx({ p2: on('thauPhuXemKyThanhToan') }), 'thauPhuXemKyThanhToan')).toEqual([]);
    expect(ownContractIdsWith(subCtx({ p1: on('thauPhuXemKyThanhToan') }), 'thauPhuXemKyThanhToan')).toEqual(['hd-minh']);
    expect(ownContractIdsWith(subCtx({ p1: on('thauPhuXemKyThanhToan') }), 'thauPhuXemDonGia')).toEqual([]);
  });

  it('cửa theo dự án: vai trò mở sẵn thì qua; vai trò cần cờ chỉ qua khi cờ bật ở đúng dự án đó; vai trò ở dự án khác không tính', () => {
    const gates = { THAU_PHU: null, CHU_DAU_TU: null, TU_VAN_GIAM_SAT: 'tuVanGiamSatXemHopDong' } as const;
    expect(externalGateOpen(tvgsCtx(), 'p1', gates)).toBe(false);
    expect(externalGateOpen(tvgsCtx({ p2: on('tuVanGiamSatXemHopDong') }), 'p1', gates)).toBe(false);
    expect(externalGateOpen(tvgsCtx({ p1: on('tuVanGiamSatXemHopDong') }), 'p1', gates)).toBe(true);
    expect(externalGateOpen(tvgsCtx({ p1: on('tuVanGiamSatXemHopDong') }), 'p2', gates)).toBe(false);
    expect(externalGateOpen(subCtx({}), 'p1', gates)).toBe(true);
    expect(externalGateOpen(subCtx({}), 'p1', { TU_VAN_GIAM_SAT: null })).toBe(false);
    // Tài khoản trong công ty không qua cửa này (quyền của họ kiểm ở tầng nghiệp vụ).
    expect(externalGateOpen({ ...tvgsCtx(), external: false }, 'p1', gates)).toBe(true);
  });

  it('lọc dòng: kỳ thanh toán chỉ của hợp đồng mình ở dự án đã bật cờ và chỉ kỳ đã duyệt trở đi; sổ kho đóng hẳn; tồn tại chỉ phần giao cho đối tác mình', () => {
    const statuses = ['DA_DUYET', 'DA_GUI', 'DUOC_CHAP_NHAN', 'DA_CHOT'];
    expect(externalRowCondition(subCtx({}), 'PaymentPeriod')).toEqual({ contractId: { in: [] }, status: { in: statuses } });
    expect(externalRowCondition(subCtx({ p1: on('thauPhuXemKyThanhToan') }), 'PaymentPeriod')).toEqual({ contractId: { in: ['hd-minh'] }, status: { in: statuses } });
    expect(externalRowCondition(subCtx({ p1: on('thauPhuXemKyThanhToan') }), 'PaymentLine')).toEqual({ contractId: { in: ['hd-minh'] }, period: { status: { in: statuses } } });
    expect(externalRowCondition(subCtx({ p1: on('thauPhuXemKyThanhToan') }), 'PaymentDeduction')).toEqual({ period: { contractId: { in: ['hd-minh'] }, status: { in: statuses } } });
    // Bên giám sát không có hợp đồng "của mình": không thấy kỳ thanh toán nào dù dự án bật cờ cho thầu phụ.
    expect(externalRowCondition(tvgsCtx({ p1: on('thauPhuXemKyThanhToan') }), 'PaymentPeriod')).toEqual({ contractId: { in: [] }, status: { in: statuses } });
    for (const model of ['StockVoucher', 'StockVoucherLine', 'StockEntry', 'Warehouse']) {
      expect(externalRowCondition(subCtx({ p1: on('thauPhuXemVatTuCapHo', 'thauPhuXemDonGia') }), model), model).toEqual({ id: KHONG_KHOP });
    }
    expect(externalRowCondition(subCtx({}), 'SiteIssue')).toEqual({ id: KHONG_KHOP });
    expect(externalRowCondition(subCtx({ p1: on('thauPhuXemTonTai') }), 'SiteIssue')).toEqual({ OR: [{ projectId: 'p1', responsiblePartnerId: 'dt1' }] });
    // Thầu phụ chưa gắn đối tác: không thấy tồn tại nào dù bật cờ.
    expect(externalRowCondition(subCtx({ p1: on('thauPhuXemTonTai') }, null), 'SiteIssue')).toEqual({ id: KHONG_KHOP });
    expect(externalRowCondition(tvgsCtx(), 'SiteIssue')).toEqual({ OR: [{ projectId: 'p1' }] });
    // Tài khoản trong công ty: không thu hẹp.
    expect(externalRowCondition({ ...subCtx({}), external: false }, 'PaymentPeriod')).toBeNull();
    // Ảnh tồn tại: thầu phụ được lấy (kèm điều kiện chính tồn tại đó thấy được). M8-10: chỉ đính kèm được ảnh sau sửa (SiteIssueFix).
    expect(externalAttachmentAllowed(subCtx({}), 'SiteIssue', 'read')).toBe(true);
    expect(externalAttachmentAllowed(subCtx({}), 'SiteIssue', 'write')).toBe(false);
    expect(externalAttachmentAllowed(subCtx({}), 'SiteIssueFix', 'write')).toBe(true);
    expect(externalAttachmentAllowed(subCtx({}), 'PaymentPeriod', 'read')).toBe(false);
  });

  it('che đơn giá theo TỪNG HỢP ĐỒNG: chỉ dòng mang đúng mã hợp đồng của mình được mở; hợp đồng khác cùng dự án và dòng thiếu mã hợp đồng vẫn che', () => {
    const line = (contractId?: string) => ({ projectId: 'p1', isSubcontract: true, unitPrice: 2_000_000n, amount: 200_000_000n, ...(contractId ? { contractId } : {}) });
    const off = outputContextFor(subCtx({ p1: on('thauPhuXemKyThanhToan') }));
    expect(toOutput(line('hd-minh'), off)).toMatchObject({ unitPrice: null, amount: null, daCheDonGia: true });
    expect(canSeeContractPriceTotals(off, { id: 'hd-minh', direction: 'GIAO_THAU', projectId: 'p1' })).toBe(false);
    const open = outputContextFor(subCtx({ p1: on('thauPhuXemDonGia') }));
    expect(toOutput(line('hd-minh'), open)).toMatchObject({ unitPrice: '2000000', amount: '200000000' });
    expect(toOutput(line('hd-minh'), open)).not.toHaveProperty('daCheDonGia');
    expect(toOutput(line('hd-ben-khac'), open)).toMatchObject({ unitPrice: null, amount: null, daCheDonGia: true });
    expect(toOutput(line(), open)).toMatchObject({ unitPrice: null, amount: null, daCheDonGia: true });
    expect(canSeeContractPriceTotals(open, { id: 'hd-minh', direction: 'GIAO_THAU', projectId: 'p1' })).toBe(true);
    expect(canSeeContractPriceTotals(open, { id: 'hd-ben-khac', direction: 'GIAO_THAU', projectId: 'p1' })).toBe(false);
    expect(canSeeContractPriceTotals(open, { direction: 'GIAO_THAU', projectId: 'p1' })).toBe(false);
    // Tài khoản trong công ty không được mở theo đường này.
    expect(toOutput(line('hd-minh'), outputContextFor({ ...subCtx({ p1: on('thauPhuXemDonGia') }), external: false }))).toMatchObject({ unitPrice: null, daCheDonGia: true });
  });
});

describe.skipIf(!hasDatabase)('M8-6: phần việc mở thêm theo dự án cho tài khoản ngoài (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let admin: TestUser;
  let editor: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let chief: TestUser;
  let supply: TestUser;
  let tvgs: TestUser;
  let owner: TestUser;
  let subA: TestUser;
  let subB: TestUser;
  let mainContract: ContractFixture;
  let contractA: ContractFixture;
  let contractB: ContractFixture;
  let periodA: string;
  let periodB: string;
  let voucherA: { id: string; soPhieu: string };
  let voucherB: { id: string; soPhieu: string };
  let issueA: string;
  let issueB: string;
  let issueNone: string;
  const PASSWORD = 'mat-khau-gia-lap-ngoai';

  const send = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url} ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => send('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => send('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => send('put', user, url, body, status);
  /** Quản trị đặt bộ cờ của dự án: chỉ các cờ nêu tên là bật. */
  const setFlags = (...names: (keyof ExternalFeatureFlags)[]) => put(admin, `/du-an/${projectId}/tai-khoan-ngoai/pham-vi`, on(...names));
  const invite = async (body: Record<string, unknown>): Promise<TestUser> => {
    const username = uniq('ngoai');
    const created = await post(admin, '/tai-khoan-ngoai', { tenDangNhap: username, hoTen: `Người ngoài giả lập ${body.vaiTro as string}`, matKhau: PASSWORD, duAnId: projectId, ...body });
    const token = (await api(t.app).post('/dang-nhap', { tenDangNhap: username, matKhau: PASSWORD }).expect(200)).body.token as string;
    return { id: created.id as string, token };
  };
  const photo = (user: TestUser, doiTuong: string, doiTuongId: string) => api(t.app, user).upload('/tep', Buffer.from(`ảnh giả lập ${Math.random()}`), 'anh-gia-lap.jpg', { doiTuong, doiTuongId });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (phạm vi tài khoản ngoài)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: null }, { role: 'THU_KHO', projectId: null }]);

    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (phạm vi ngoài)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập, phạm vi ngoài)', ['THANH_VIEN_LIEN_DANH'], true);
    const partnerA = await createPartner(t.prisma, 'Thầu phụ giả lập A (phạm vi ngoài)', ['THAU_PHU']);
    const partnerB = await createPartner(t.prisma, 'Thầu phụ giả lập B (phạm vi ngoài)', ['THAU_PHU']);

    // Hợp đồng nhận thầu 800 m3 × 2.500.000; hai hợp đồng giao thầu: A 100 m3 × 2.000.000, B 100 m3 × 1.900.000.
    mainContract = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so: uniq('HĐ-PV'), ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '2000000000', phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }] });
    const mainLine = (await post(editor, `/phien-ban/${mainContract.versions[0].id}/boq`, { phanId: mainContract.parts[0].id, noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000' })).lineKey as string;
    await activateViaApi(t.app, editor, director, mainContract.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    const makeSub = async (partnerId: string, donGia: string) => {
      const c = await createContractViaApi(t.app, editor, projectId, { chieu: 'GIAO_THAU', so: uniq('HĐTP-PV'), ngayKy: '2026-08-15', benGiaoId: self.id, benNhanId: partnerId, giaTri: '200000000', hopDongChaId: mainContract.id, phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }] });
      const lineKey = (await post(editor, `/phien-ban/${c.versions[0].id}/boq`, { phanId: c.parts[0].id, noiDung: `Bê tông thân trụ (giao thầu, đơn giá ${donGia})`, donVi: 'm3', khoiLuong: '100', donGia, dongChaLineKey: mainLine })).lineKey as string;
      await activateViaApi(t.app, editor, director, c.versions[0].id, { ngayHieuLuc: '2026-08-15' });
      return { contract: c, lineKey };
    };
    const a = await makeSub(partnerA.id, '2000000');
    const b = await makeSub(partnerB.id, '1900000');
    contractA = a.contract;
    contractB = b.contract;

    // Nghiệm thu (chỉ huy trưởng duyệt nội bộ): hợp đồng chính 100 m3; thầu phụ A 60 m3, B 40 m3.
    await put(chief, `/du-an/${projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } });
    const accept = async (hopDongId: string, dong: object[]) => {
      const record = await post(engineer, `/du-an/${projectId}/nghiem-thu/bien-ban`, { hopDongId, loai: 'CONG_VIEC', so: uniq('BB-PV'), ngay: '2026-10-08', viTri: 'Trụ T2', ketLuan: 'DAT', tonTai: null, dong });
      await post(engineer, `/nghiem-thu/bien-ban/${record.id}/trinh-ky`);
      await post(chief, `/nghiem-thu/bien-ban/${record.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' });
    };
    await accept(mainContract.id, [{ dongBoqKey: mainLine, khoiLuong: '100' }]);
    await accept(contractA.id, [{ dongBoqKey: a.lineKey, khoiLuong: '60' }]);
    await accept(contractB.id, [{ dongBoqKey: b.lineKey, khoiLuong: '40' }]);

    // Kho: nhập 10 tấn xi măng × 1.500.000; cấp hộ 2 tấn cho A (3.000.000), 1 tấn cho B (1.500.000).
    const cement = (await post(supply, '/vat-tu', { ma: uniq('XM'), ten: 'Xi măng PCB40 giả lập (phạm vi ngoài)', donVi: 'tấn' })).id as string;
    const warehouseId = (await post(supply, '/kho', { ma: uniq('KCT'), ten: 'Kho công trình giả lập (phạm vi ngoài)', loai: 'CONG_TRINH', projectId })).id as string;
    const posted = async (body: object) => post(supply, `/phieu-kho/${(await post(supply, `/kho/${warehouseId}/phieu`, body)).id}/ghi-so`);
    await posted({ loai: 'PHIEU_NHAP', ngay: '2026-10-02', soChungTu: 'BBGN giả lập', dong: [{ vatTuId: cement, soLuong: '10', donGia: '1500000' }] });
    voucherA = await posted({ loai: 'PHIEU_XUAT', ngay: '2026-10-12', doiTuongXuat: 'THAU_PHU', hopDongThauPhuId: contractA.id, dong: [{ vatTuId: cement, soLuong: '2' }] });
    voucherB = await posted({ loai: 'PHIEU_XUAT', ngay: '2026-10-13', doiTuongXuat: 'THAU_PHU', hopDongThauPhuId: contractB.id, dong: [{ vatTuId: cement, soLuong: '1' }] });

    // Kỳ thanh toán tháng 10 của hai thầu phụ, còn NHÁP (duyệt ở từng bài). A: 60 × 2.000.000 = 120 triệu, trừ cấp hộ 3 triệu.
    const newPeriod = async (hopDongId: string) => post(editor, `/hop-dong/${hopDongId}/thanh-toan/ky`, { tuNgay: '2026-10-01', denNgay: '2026-10-31' });
    const pa = await newPeriod(contractA.id);
    expect(pa.tongHop).toMatchObject({ giaTriKy: '120000000', tongKhauTruKhac: '3000000', giaTriDeNghi: '117000000' });
    periodA = pa.id;
    periodB = (await newPeriod(contractB.id)).id;

    // Tồn tại hiện trường: một giao cho thầu phụ A, một giao cho B, một giao cho tổ đội của 368.
    const issue = (tieuDe: string, extra: object = {}) => ({ loai: 'CHAT_LUONG', mucDo: 'TRUNG_BINH', tieuDe, viTri: 'Trụ T2', nguoiChiuTrachNhiem: 'Đơn vị giả lập', hanSua: new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10), ...extra });
    issueA = (await post(chief, `/du-an/${projectId}/ton-tai`, issue('Rỗ bề mặt thân trụ do thầu phụ A (giả lập)', { doiTacChiuTrachNhiemId: partnerA.id }))).id;
    issueB = (await post(chief, `/du-an/${projectId}/ton-tai`, issue('Lệch ván khuôn do thầu phụ B (giả lập)', { doiTacChiuTrachNhiemId: partnerB.id }))).id;
    issueNone = (await post(chief, `/du-an/${projectId}/ton-tai`, issue('Vệ sinh mặt bằng của tổ đội 368 (giả lập)'))).id;

    tvgs = await invite({ vaiTro: 'TU_VAN_GIAM_SAT' });
    owner = await invite({ vaiTro: 'CHU_DAU_TU', doiTacId: investor.id });
    subA = await invite({ vaiTro: 'THAU_PHU', doiTacId: partnerA.id });
    subB = await invite({ vaiTro: 'THAU_PHU', doiTacId: partnerB.id });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('mặc định tắt hết: thầu phụ chưa xem được kỳ thanh toán, cấp hộ, tồn tại, đơn giá; tư vấn giám sát chưa xem được hợp đồng, BOQ', async () => {
    const setting = await get(admin, `/du-an/${projectId}/tai-khoan-ngoai/pham-vi`);
    expect(setting).toMatchObject(EXTERNAL_FEATURES_OFF);
    expect(setting.danhMuc).toHaveLength(12); // M23-5b: cờ xem sự cố an toàn; M12-12: hai cờ xem tiến độ; M8-10: báo cáo tuần, hồ sơ dự án, công nợ nhà cung cấp; M31-3: tư vấn giám sát xem chất lượng.
    expect(setting.danhMuc.every((d: { dangBat: boolean }) => d.dangBat === false)).toBe(true);

    await get(subA, `/hop-dong/${contractA.id}/thau-phu/thanh-toan`, 403);
    await get(subA, `/thau-phu/thanh-toan/${periodA}`, 404);
    await get(subA, `/hop-dong/${contractA.id}/thau-phu/cap-ho`, 403);
    await get(subA, `/du-an/${projectId}/ton-tai`, 403);
    await get(subA, `/ton-tai/${issueA}`, 404);
    const boq = await get(subA, `/hop-dong/${contractA.id}/boq`);
    expect(boq.dong[0]).toMatchObject({ unitPrice: null, amount: null, daCheDonGia: true });
    expect(boq.tong).toBeNull();

    await get(tvgs, `/du-an/${projectId}/hop-dong`, 403);
    await get(tvgs, `/hop-dong/${mainContract.id}`, 403);
    await get(tvgs, `/hop-dong/${mainContract.id}/boq`, 403);
    // Phần đã mở từ M8-2, M8-4 không đổi: bên giám sát vẫn xem tồn tại của dự án, chủ đầu tư vẫn xem hợp đồng nhận thầu.
    expect((await get(tvgs, `/du-an/${projectId}/ton-tai`)).map((r: { id: string }) => r.id).sort()).toEqual([issueA, issueB, issueNone].sort());
    expect((await get(owner, `/hop-dong/${mainContract.id}/boq`)).dong[0]).toMatchObject({ unitPrice: '2500000' });
    // Đường dẫn kỳ thanh toán, cấp hộ, kho của người trong công ty vẫn đóng với tài khoản ngoài.
    for (const user of [subA, tvgs, owner]) {
      await get(user, `/hop-dong/${contractA.id}/thanh-toan/ky`, 403);
      await get(user, `/thanh-toan/ky/${periodA}`, 403);
      await get(user, `/hop-dong/${contractA.id}/cap-ho`, 403);
      await get(user, `/phieu-kho/${voucherA.id}`, 403);
    }
  });

  it('cấu hình: chỉ người quản lý người dùng đặt được; tài khoản ngoài không tự mở; mỗi lần đổi ghi vết và vào nhật ký truy cập', async () => {
    const body = on('thauPhuXemTonTai');
    await put(director, `/du-an/${projectId}/tai-khoan-ngoai/pham-vi`, body, 403);
    await get(director, `/du-an/${projectId}/tai-khoan-ngoai/pham-vi`, 403);
    for (const user of [subA, tvgs, owner]) {
      await put(user, `/du-an/${projectId}/tai-khoan-ngoai/pham-vi`, body, 403);
      await get(user, `/du-an/${projectId}/tai-khoan-ngoai/pham-vi`, 403);
    }
    await put(admin, `/du-an/${projectId}/tai-khoan-ngoai/pham-vi`, { thauPhuXemTonTai: true }, 400); // phải gửi đủ năm cờ
    await put(admin, `/du-an/00000000-0000-4000-8000-000000000000/tai-khoan-ngoai/pham-vi`, body, 404);
    const saved = await setFlags('thauPhuXemTonTai');
    expect(saved).toMatchObject(body);
    expect(await get(admin, `/du-an/${projectId}/tai-khoan-ngoai/pham-vi`)).toMatchObject(body);
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'ExternalAccessSetting', projectId }, orderBy: { at: 'desc' } });
    expect(audit).toMatchObject({ action: 'TAO', userId: admin.id });
    const log = await t.prisma.accessLog.findFirst({ where: { kind: 'DOI_QUYEN', projectId, userId: admin.id }, orderBy: { at: 'desc' } });
    expect(log?.detail).toMatchObject({ thaoTac: 'SUA_PHAM_VI_TAI_KHOAN_NGOAI', truoc: EXTERNAL_FEATURES_OFF, sau: body });
    await setFlags();
    expect(await get(admin, `/du-an/${projectId}/tai-khoan-ngoai/pham-vi`)).toMatchObject(EXTERNAL_FEATURES_OFF);
  });

  it('kỳ thanh toán: thầu phụ chỉ thấy kỳ ĐÃ DUYỆT của hợp đồng mình; không thấy kỳ của thầu phụ khác; chưa bật cờ đơn giá thì không thấy tiền', async () => {
    await setFlags('thauPhuXemKyThanhToan');
    // Kỳ còn nháp, rồi chờ duyệt: thầu phụ chưa thấy.
    expect(await get(subA, `/hop-dong/${contractA.id}/thau-phu/thanh-toan`)).toEqual([]);
    await get(subA, `/thau-phu/thanh-toan/${periodA}`, 404);
    await post(editor, `/thanh-toan/ky/${periodA}/trinh-duyet`);
    await post(editor, `/thanh-toan/ky/${periodB}/trinh-duyet`);
    expect(await get(subA, `/hop-dong/${contractA.id}/thau-phu/thanh-toan`)).toEqual([]);
    await post(director, `/thanh-toan/ky/${periodA}/duyet`, { dongY: true });
    await post(director, `/thanh-toan/ky/${periodB}/duyet`, { dongY: true });

    const list = await get(subA, `/hop-dong/${contractA.id}/thau-phu/thanh-toan`);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: periodA, ky: 1, trangThai: 'DA_DUYET', soDong: 1, giaTriKyNay: null, giaTriDeNghi: null, daCheDonGia: true });
    const detail = await get(subA, `/thau-phu/thanh-toan/${periodA}`);
    expect(detail).toMatchObject({ id: periodA, ky: 1, trangThai: 'DA_DUYET', tongHop: null, daCheDonGia: true });
    expect(detail.dong).toHaveLength(1);
    expect(detail.dong[0]).toMatchObject({ noiDung: 'Bê tông thân trụ (giao thầu, đơn giá 2000000)', donVi: 'm3', khoiLuongKyNay: '60', unitPrice: null, amount: null, daCheDonGia: true });
    expect(detail.khauTru).toMatchObject([{ loai: 'VAT_TU_CAP_HO', tuPhieuKho: true, soTien: null }]);
    // Không có số tiền nào, không có thông tin nội bộ của kỳ.
    const text = JSON.stringify([list, { ...detail, dong: detail.dong.map((d: { noiDung: string }) => ({ ...d, noiDung: '' })) }]);
    expect(text).not.toMatch(/120000000|117000000|3000000|2000000/);
    for (const hidden of ['createdById', 'approvedById', 'note', 'returnReason', 'dossier', 'summarySnapshot']) expect(detail, hidden).not.toHaveProperty(hidden);

    // Không thấy phần của bên khác: kỳ và hợp đồng của thầu phụ B, hợp đồng nhận thầu.
    await get(subA, `/hop-dong/${contractB.id}/thau-phu/thanh-toan`, 404);
    await get(subA, `/thau-phu/thanh-toan/${periodB}`, 404);
    await get(subA, `/hop-dong/${mainContract.id}/thau-phu/thanh-toan`, 404);
    expect((await get(subB, `/hop-dong/${contractB.id}/thau-phu/thanh-toan`)).map((p: { id: string }) => p.id)).toEqual([periodB]);
    await get(subB, `/thau-phu/thanh-toan/${periodA}`, 404);
    // Cổng này chỉ của thầu phụ: bên giám sát bị chặn ở cổng, người trong công ty dùng màn hình của mình.
    for (const user of [tvgs, owner, editor]) {
      await get(user, `/hop-dong/${contractA.id}/thau-phu/thanh-toan`, 403);
      await get(user, `/thau-phu/thanh-toan/${periodA}`, 403);
    }
    // Bật cờ này không mở thêm phần khác.
    await get(subA, `/hop-dong/${contractA.id}/thau-phu/cap-ho`, 403);
    await get(subA, `/du-an/${projectId}/ton-tai`, 403);
    // Tắt cờ: đóng lại ngay ở lần gọi kế tiếp.
    await setFlags();
    await get(subA, `/hop-dong/${contractA.id}/thau-phu/thanh-toan`, 403);
    await get(subA, `/thau-phu/thanh-toan/${periodA}`, 404);
  });

  it('đơn giá của chính hợp đồng mình: bật cờ thì thầu phụ thấy đơn giá, thành tiền hợp đồng mình — không thấy của thầu phụ khác; người trong công ty không đổi', async () => {
    await setFlags('thauPhuXemKyThanhToan', 'thauPhuXemDonGia');
    const boq = await get(subA, `/hop-dong/${contractA.id}/boq`);
    expect(boq.dong[0]).toMatchObject({ unitPrice: '2000000', amount: '200000000' });
    expect(boq.dong[0]).not.toHaveProperty('daCheDonGia');
    expect(boq.tong).toBe('200000000');
    const detail = await get(subA, `/thau-phu/thanh-toan/${periodA}`);
    expect(detail.dong[0]).toMatchObject({ khoiLuongKyNay: '60', unitPrice: '2000000', amount: '120000000' });
    expect(detail.khauTru).toMatchObject([{ loai: 'VAT_TU_CAP_HO', soTien: '3000000' }]);
    expect(detail.tongHop).toMatchObject({ giaTriKy: '120000000', khauTruKhac: '3000000', deNghi: '117000000', thuHoiTamUng: '0' });
    expect(detail).not.toHaveProperty('daCheDonGia');
    expect((await get(subA, `/hop-dong/${contractA.id}/thau-phu/thanh-toan`))[0]).toMatchObject({ giaTriKyNay: '120000000', giaTriDeNghi: '117000000' });

    // Che theo từng hợp đồng: A không lấy được gì của B (đơn giá 1.900.000), B không lấy được gì của A.
    await get(subA, `/hop-dong/${contractB.id}/boq`, 404);
    await get(subA, `/thau-phu/thanh-toan/${periodB}`, 404);
    await get(subB, `/hop-dong/${contractA.id}/boq`, 404);
    expect((await get(subB, `/hop-dong/${contractB.id}/boq`)).dong[0]).toMatchObject({ unitPrice: '1900000' });
    // Người trong công ty không có quyền xem đơn giá giao thầu (chỉ huy trưởng) vẫn bị che như trước.
    expect((await get(chief, `/hop-dong/${contractA.id}/boq`)).dong[0]).toMatchObject({ unitPrice: null, daCheDonGia: true });
    // Tư vấn giám sát chưa bật cờ: vẫn không vào được BOQ.
    await get(tvgs, `/hop-dong/${mainContract.id}/boq`, 403);
    // Lượt xem vào nhật ký truy cập, ghi rõ là thầu phụ thấy đơn giá hợp đồng mình.
    const logs = await t.prisma.accessLog.findMany({ where: { userId: subA.id, kind: 'XEM_NHAY_CAM', projectId }, orderBy: { at: 'desc' }, take: 3 });
    expect(logs.map((l) => (l.detail as { duongDan: string }).duongDan)).toEqual(['hop-dong/:id/thau-phu/thanh-toan', 'thau-phu/thanh-toan/:id', 'hop-dong/:id/boq']);
    for (const l of logs) expect(l.detail).toMatchObject({ taiKhoanNgoai: true, thauPhuXemDonGiaHopDongMinh: true, duocXemDonGiaGiaoThau: false });

    // Tắt cờ đơn giá: che lại ngay.
    await setFlags('thauPhuXemKyThanhToan');
    expect((await get(subA, `/hop-dong/${contractA.id}/boq`)).dong[0]).toMatchObject({ unitPrice: null, amount: null, daCheDonGia: true });
    expect((await get(subA, `/thau-phu/thanh-toan/${periodA}`)).tongHop).toBeNull();
    await setFlags();
  });

  it('vật tư cấp hộ: thầu phụ thấy phiếu, vật tư, số lượng cấp cho hợp đồng mình; giá trị chỉ hiện khi bật cờ đơn giá; không thấy phiếu của thầu phụ khác, không thấy giá kho', async () => {
    await setFlags('thauPhuXemVatTuCapHo');
    const view = await get(subA, `/hop-dong/${contractA.id}/thau-phu/cap-ho`);
    expect(view).toMatchObject({ contractId: contractA.id, tong: null, daCheDonGia: true });
    expect(view.phieu).toHaveLength(1);
    expect(view.phieu[0]).toMatchObject({ soPhieu: voucherA.soPhieu, coHoanLai: false, giaTriCapHo: null, kyKhauTru: null });
    expect(view.phieu[0].vatTu).toMatchObject([{ ten: 'Xi măng PCB40 giả lập (phạm vi ngoài)', donVi: 'tấn', soLuong: '2' }]);
    const text = JSON.stringify(view);
    expect(text).not.toContain(voucherB.soPhieu);
    expect(text).not.toMatch(/3000000|1500000|unitCost|warehouse|khoId/);
    await get(subA, `/hop-dong/${contractB.id}/thau-phu/cap-ho`, 404);
    await get(subA, `/hop-dong/${mainContract.id}/thau-phu/cap-ho`, 404);
    expect((await get(subB, `/hop-dong/${contractB.id}/thau-phu/cap-ho`)).phieu.map((p: { soPhieu: string }) => p.soPhieu)).toEqual([voucherB.soPhieu]);
    for (const user of [tvgs, owner, editor]) await get(user, `/hop-dong/${contractA.id}/thau-phu/cap-ho`, 403);
    // Bật riêng cờ cấp hộ không mở kỳ thanh toán, không mở sổ kho.
    await get(subA, `/hop-dong/${contractA.id}/thau-phu/thanh-toan`, 403);
    await get(subA, `/phieu-kho/${voucherA.id}`, 403);

    // Bật thêm cờ đơn giá và kỳ thanh toán: thấy số bị khấu trừ và kỳ đã khấu trừ.
    await setFlags('thauPhuXemVatTuCapHo', 'thauPhuXemDonGia', 'thauPhuXemKyThanhToan');
    const full = await get(subA, `/hop-dong/${contractA.id}/thau-phu/cap-ho`);
    expect(full.phieu[0]).toMatchObject({ giaTriCapHo: '3000000', kyKhauTru: { id: periodA, ky: 1, trangThai: 'DA_DUYET', soTien: '3000000' } });
    expect(full.tong).toEqual({ giaTriCapHo: '3000000', daKhauTru: '3000000' });
    expect(JSON.stringify(full)).not.toMatch(/1500000|unitCost/);
    await setFlags();
    await get(subA, `/hop-dong/${contractA.id}/thau-phu/cap-ho`, 403);
  });

  it('tồn tại hiện trường: thầu phụ chỉ thấy tồn tại giao cho đối tác mình, kèm ảnh của đúng tồn tại đó; chỉ xem, không báo sửa, không đóng', async () => {
    const photoA = (await photo(chief, 'SiteIssue', issueA).expect(201)).body.id as string;
    const photoB = (await photo(chief, 'SiteIssue', issueB).expect(201)).body.id as string;
    // Chưa bật cờ: ảnh cũng không lấy được.
    await get(subA, `/tep/${photoA}`, 404);
    await setFlags('thauPhuXemTonTai');
    const list = await get(subA, `/du-an/${projectId}/ton-tai`);
    expect(list.map((r: { id: string }) => r.id)).toEqual([issueA]);
    expect(await get(subA, `/ton-tai/${issueA}`)).toMatchObject({ id: issueA, tieuDe: 'Rỗ bề mặt thân trụ do thầu phụ A (giả lập)', soAnh: 1 });
    await get(subA, `/ton-tai/${issueB}`, 404);
    await get(subA, `/ton-tai/${issueNone}`, 404);
    expect((await get(subB, `/du-an/${projectId}/ton-tai`)).map((r: { id: string }) => r.id)).toEqual([issueB]);
    await get(subA, `/tep/${photoA}`);
    expect((await get(subA, `/tep?doiTuong=SiteIssue&doiTuongId=${issueA}`)).map((f: { id: string }) => f.id)).toEqual([photoA]);
    await get(subA, `/tep/${photoB}`, 404);
    await get(subA, `/tep?doiTuong=SiteIssue&doiTuongId=${issueB}`, 404);
    // Không đính kèm ảnh tồn tại, không dùng nút "đã sửa" nội bộ, không đóng, không mở tồn tại mới. M8-10: ảnh sau sửa của tồn tại giao cho
    // mình thì đính kèm được (để tự báo đã sửa ở đường dẫn thau-phu/ton-tai/:id/bao-da-sua); của đối tác khác thì không.
    await photo(subA, 'SiteIssue', issueA).expect(403);
    await photo(subA, 'SiteIssueFix', issueA).expect(201);
    await photo(subA, 'SiteIssueFix', issueB).expect(404);
    await post(subA, `/ton-tai/${issueA}/da-sua`, { ghiChu: 'x' }, 403);
    await post(subA, `/ton-tai/${issueA}/dong`, { ghiChu: 'x' }, 403);
    await post(subA, `/du-an/${projectId}/ton-tai`, {}, 403);
    // Bên giám sát vẫn thấy cả ba như trước.
    expect(await get(owner, `/du-an/${projectId}/ton-tai`)).toHaveLength(3);
    await setFlags();
    await get(subA, `/du-an/${projectId}/ton-tai`, 403);
    await get(subA, `/ton-tai/${issueA}`, 404);
    await get(subA, `/tep/${photoA}`, 404);
  });

  it('tư vấn giám sát: bật cờ thì xem hợp đồng nhận thầu và BOQ; không thấy hợp đồng giao thầu, không lấy tệp hợp đồng; cờ này không mở gì cho thầu phụ', async () => {
    await setFlags('tuVanGiamSatXemHopDong');
    const list = await get(tvgs, `/du-an/${projectId}/hop-dong`);
    expect(list.map((c: { id: string }) => c.id)).toEqual([mainContract.id]);
    const detail = await get(tvgs, `/hop-dong/${mainContract.id}`);
    expect(detail).toMatchObject({ id: mainContract.id, direction: 'NHAN_THAU', subcontracts: [], bidPackage: null });
    const boq = await get(tvgs, `/hop-dong/${mainContract.id}/boq`);
    expect(boq.dong[0]).toMatchObject({ description: 'Bê tông thân trụ C30', quantity: '800', unitPrice: '2500000' });
    // Không thấy phần của bên khác: hợp đồng giao thầu, BOQ giao thầu, kỳ thanh toán, cấp hộ.
    await get(tvgs, `/hop-dong/${contractA.id}`, 404);
    await get(tvgs, `/hop-dong/${contractA.id}/boq`, 404);
    await get(tvgs, `/hop-dong/${contractA.id}/thau-phu/thanh-toan`, 403);
    await get(tvgs, `/hop-dong/${mainContract.id}/boq/xuat-excel`, 403);
    await get(tvgs, `/tep?doiTuong=Contract&doiTuongId=${mainContract.id}`, 403);
    // Cờ của tư vấn giám sát không mở gì thêm cho thầu phụ.
    await get(subA, `/hop-dong/${contractA.id}/thau-phu/thanh-toan`, 403);
    expect((await get(subA, `/hop-dong/${contractA.id}/boq`)).dong[0]).toMatchObject({ unitPrice: null, daCheDonGia: true });
    await get(subA, `/hop-dong/${mainContract.id}`, 404);
    await setFlags();
    await get(tvgs, `/hop-dong/${mainContract.id}`, 403);
    await get(tvgs, `/hop-dong/${mainContract.id}/boq`, 403);
  });
});
