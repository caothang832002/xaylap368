// M5-2 (docs/44): công nợ, tuổi nợ, nhắc hạn thanh toán, thu chi hộ liên danh (CON-04).
// Mục 6: bài 3 (thu một phần nhiều lần: công nợ và tuổi nợ đúng), bài 4 (thu hộ liên danh chia có số lẻ: tổng phân bổ bằng số thu),
// bài 5 (hóa đơn điều chỉnh giảm làm công nợ giảm đúng), bài 6 (báo cáo của 368 không cộng phần thành viên khác),
// bài 7 (chỉ huy trưởng gọi API công nợ bị từ chối).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  agingGroup,
  agingLabels,
  agingTable,
  cashflowConfigFrom,
  DEFAULT_CASHFLOW_CONFIG,
  distribute,
  mergeAging,
  ownShare,
  paymentDue,
  periodMemberWeights,
  type JvMemberWeight,
} from '../../app/server/src/cashflow/debt-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const TR = 1_000_000n; // một triệu đồng
const TY = 1_000_000_000n; // một tỷ đồng
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const EDGES = [30, 60, 90];
const lead: JvMemberWeight = { id: 'dau', role: 'DUNG_DAU', value: 60n * TY, isInternal: false };
const self: JvMemberWeight = { id: '368', role: 'THANH_VIEN', value: 40n * TY, isInternal: true };

describe('M5-2: hàm thuần', () => {
  it('hạn thanh toán: ghi tay thắng; không thì ngày gửi hồ sơ + số ngày của hợp đồng, hoặc số ngày mặc định của cấu hình; chưa gửi thì chưa có hạn', () => {
    const base = { manual: null, baseDate: day('2026-10-01'), contractTermDays: null, defaultTermDays: 30 };
    expect(paymentDue(base)).toEqual({ date: day('2026-10-31'), source: 'MAC_DINH' });
    expect(paymentDue({ ...base, contractTermDays: 45 })).toEqual({ date: day('2026-11-15'), source: 'HOP_DONG' });
    expect(paymentDue({ ...base, contractTermDays: 0 })).toEqual({ date: day('2026-10-01'), source: 'HOP_DONG' });
    expect(paymentDue({ ...base, manual: day('2026-12-20'), contractTermDays: 45 })).toEqual({ date: day('2026-12-20'), source: 'NHAP_TAY' });
    expect(paymentDue({ ...base, baseDate: null })).toBeNull();
  });

  it('M5 bài 3 (phần tính): tuổi nợ theo hạn thanh toán — chưa có hạn, chưa đến hạn, 0–30, 31–60, 61–90, trên 90 ngày; mốc là cấu hình', () => {
    expect(agingLabels(EDGES)).toEqual(['0-30', '31-60', '61-90', 'TREN_90']);
    const due = day('2026-10-31');
    const group = (today: string) => agingGroup(due, day(today), EDGES);
    expect(agingGroup(null, day('2026-12-01'), EDGES)).toEqual({ nhom: 'CHUA_CO_HAN', soNgayQuaHan: null });
    expect(group('2026-10-30')).toEqual({ nhom: 'CHUA_DEN_HAN', soNgayQuaHan: null });
    expect(group('2026-10-31')).toEqual({ nhom: '0-30', soNgayQuaHan: 0 });
    expect(group('2026-11-30')).toEqual({ nhom: '0-30', soNgayQuaHan: 30 });
    expect(group('2026-12-01')).toEqual({ nhom: '31-60', soNgayQuaHan: 31 });
    expect(group('2026-12-30')).toEqual({ nhom: '31-60', soNgayQuaHan: 60 });
    expect(group('2027-01-29')).toEqual({ nhom: '61-90', soNgayQuaHan: 90 });
    expect(group('2027-01-30')).toEqual({ nhom: 'TREN_90', soNgayQuaHan: 91 });
    expect(agingGroup(due, day('2026-11-20'), [15, 45])).toEqual({ nhom: '16-45', soNgayQuaHan: 20 });
    // Bảng tuổi nợ: đủ mọi nhóm theo thứ tự, chỉ cộng khoản còn nợ; cộng nhiều hợp đồng giữ đúng số khoản.
    const table = agingTable([{ nhomTuoi: '31-60', conLai: 70n * TR, conLai368: 28n * TR }, { nhomTuoi: '31-60', conLai: 5n * TR, conLai368: 5n * TR }, { nhomTuoi: 'CHUA_DEN_HAN', conLai: 9n, conLai368: 9n }, { nhomTuoi: 'DA_TRA_DU', conLai: 0n, conLai368: 0n }, { nhomTuoi: '0-30', conLai: -3n, conLai368: -3n }], EDGES);
    expect(table.map((r) => r.nhom)).toEqual(['CHUA_CO_HAN', 'CHUA_DEN_HAN', '0-30', '31-60', '61-90', 'TREN_90']);
    expect(table[3]).toEqual({ nhom: '31-60', soKhoan: 2, conLai: 75n * TR, conLai368: 33n * TR });
    expect(table[1]).toEqual({ nhom: 'CHUA_DEN_HAN', soKhoan: 1, conLai: 9n, conLai368: 9n });
    expect(table[2]).toEqual({ nhom: '0-30', soKhoan: 0, conLai: 0n, conLai368: 0n });
    expect(mergeAging([table, table], EDGES)[3]).toEqual({ nhom: '31-60', soKhoan: 4, conLai: 150n * TR, conLai368: 66n * TR });
  });

  it('M5 bài 4 (phần tính): thu hộ liên danh 100 tỷ lẻ 1 đồng chia 40/60 — tổng phân bổ bằng đúng số thu, phần lẻ dồn vào thành viên đứng đầu', () => {
    const amount = 100n * TY + 1n;
    const shares = distribute(amount, [lead, self], [lead.value, self.value]);
    expect(shares).toEqual([{ memberId: 'dau', amount: 60n * TY + 1n }, { memberId: '368', amount: 40n * TY }]);
    expect(shares.reduce((sum, s) => sum + s.amount, 0n)).toBe(amount);
    // Ba thành viên chia đều một số không chia hết; thứ tự thành viên không đổi kết quả tổng.
    const third: JvMemberWeight = { id: 'ba', role: 'THANH_VIEN', value: 1n, isInternal: false };
    const three = distribute(100n * TY, [self, third, lead], [1n, 1n, 1n]);
    expect(three.map((s) => s.amount)).toEqual([33_333_333_333n, 33_333_333_333n, 33_333_333_334n]);
    expect(three.reduce((sum, s) => sum + s.amount, 0n)).toBe(100n * TY);
    // Trọng số toàn 0 thì chia theo giá trị phần việc của thành viên; không có thành viên thì không chia.
    expect(distribute(10n, [lead, self], [0n, 0n]).map((s) => s.amount)).toEqual([6n, 4n]);
    expect(distribute(10n, [], [])).toEqual([]);
  });

  it('CON-04: trọng số "theo phần việc của kỳ" — dòng kỳ thuộc phạm vi của ai tính cho người đó (theo dòng BOQ, rồi theo hạng mục); phần chưa gắn chia theo giá trị thành viên', () => {
    const scope = [{ memberId: 'dau', boqLineKey: 'L1', wbsNodeId: null }, { memberId: '368', boqLineKey: null, wbsNodeId: 'HM-TRU' }];
    const lines = [{ lineKey: 'L1', wbsNodeId: null, amount: 200n * TR }, { lineKey: 'L2', wbsNodeId: 'HM-TRU', amount: 100n * TR }];
    expect(periodMemberWeights(lines, scope, [lead, self])).toEqual({ weights: [200n * TR, 100n * TR], basis: 'THEO_PHAN_VIEC_KY' });
    // Thêm dòng 50 triệu chưa gắn cho ai: chia 60/40 theo giá trị thành viên.
    expect(periodMemberWeights([...lines, { lineKey: 'L3', wbsNodeId: null, amount: 50n * TR }], scope, [lead, self]).weights).toEqual([230n * TR, 120n * TR]);
    // Kỳ không có dòng nào gắn phạm vi: dùng giá trị phần việc của thành viên.
    expect(periodMemberWeights([{ lineKey: 'L9', wbsNodeId: null, amount: 5n }], scope, [lead, self])).toEqual({ weights: [60n * TY, 40n * TY], basis: 'THEO_GIA_TRI_THANH_VIEN' });
    expect(periodMemberWeights([], [], [lead, self]).basis).toBe('THEO_GIA_TRI_THANH_VIEN');
  });

  it('M5 bài 6 (phần tính): phần của 368 — liên danh chỉ lấy phần thành viên là pháp nhân 368; không liên danh lấy cả khi 368 là bên nhận; giao thầu lấy cả', () => {
    const jv = { direction: 'NHAN_THAU' as const, partyBIsInternal: true, members: [lead, self] };
    expect(ownShare(100n * TY + 1n, jv, null)).toBe(40n * TY);
    expect(ownShare(199_999_999n, jv, [200n * TR, 100n * TR])).toBe(66_666_666n);
    expect(ownShare(100n, { direction: 'NHAN_THAU', partyBIsInternal: true, members: [] }, null)).toBe(100n);
    expect(ownShare(100n, { direction: 'NHAN_THAU', partyBIsInternal: false, members: [] }, null)).toBe(0n);
    expect(ownShare(100n, { direction: 'GIAO_THAU', partyBIsInternal: false, members: [] }, null)).toBe(100n);
    expect(ownShare(100n, { ...jv, members: [lead] }, null)).toBe(0n); // liên danh không có pháp nhân 368
  });

  it('cấu hình dòng tiền: phần thiếu hoặc sai dùng mặc định; mốc được sắp xếp, bỏ trùng', () => {
    expect(cashflowConfigFrom(null)).toEqual(DEFAULT_CASHFLOW_CONFIG);
    expect(cashflowConfigFrom({ hanThanhToanNgay: -1, nhacTruocNgay: [], tuoiNoMocNgay: 'x' })).toEqual(DEFAULT_CASHFLOW_CONFIG);
    expect(cashflowConfigFrom({ hanThanhToanNgay: 45, nhacTruocNgay: [3, 10, 3], tuoiNoMocNgay: [90, 30, 60, 30] })).toEqual({ hanThanhToanNgay: 45, nhacTruocNgay: [10, 3], tuoiNoMocNgay: [30, 60, 90] });
  });
});

describe.skipIf(!hasDatabase)('M5-2: công nợ, tuổi nợ, nhắc hạn, thu hộ liên danh (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let editor: TestUser;
  let director: TestUser;
  let accountant: TestUser;
  let chiefAccountant: TestUser;
  let legal: TestUser;
  let engineer: TestUser;
  let chief: TestUser;
  let outsider: TestUser;
  let admin: TestUser;
  let investorId: string;
  let selfId: string;
  let leadPartnerId: string;
  let counter = 0;

  interface Debt {
    loaiCongNo: string; laLienDanh: boolean; doiTac: string; soNgayThanhToan: number; nguonSoNgayThanhToan: string; canhBao: string[];
    khoan: { loai: string; id: string; nhan: string; giaTri: string; dieuChinhHoaDon: string; daThuChi: string; conLai: string; conLai368: string; hanThanhToan: string | null; nguonHan: string | null; nhomTuoi: string; soNgayQuaHan: number | null }[];
    tong: { giaTri: string; daThuChi: string; conLai: string; quaHan: string; thuTruocChuaPhanBo: string; congNoRong: string };
    phan368: { conLai: string; quaHan: string; thuTruocChuaPhanBo: string; congNoRong: string };
    tuoiNo: { nhom: string; soKhoan: number; conLai: string; conLai368: string }[];
  }

  const addLine = async (versionId: string, phanId: string, noiDung: string, khoiLuong: string) =>
    (await api(t.app, editor).post(`/phien-ban/${versionId}/boq`, { phanId, noiDung, donVi: 'm3', khoiLuong, donGia: '2000000' }).expect(201)).body.lineKey as string;
  const newContract = (so: string, extra: Record<string, unknown> = {}) =>
    createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so, ngayKy: '2026-08-01', benGiaoId: investorId, benNhanId: selfId, giaTri: '1000000000', thueGtgtPhanVan: 1000, phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }], ...extra });
  const confirmRegime = async (hopDongId: string) => {
    await api(t.app, director).put(`/hop-dong/${hopDongId}/quy-dinh-ap-dung`, { quyDinhChon: 'QUY_DINH_TU_MOC_CHUYEN_TIEP', canCu: 'Biên bản thống nhất giả lập về quy định áp dụng' }).expect(200);
    await api(t.app, legal).post(`/hop-dong/${hopDongId}/quy-dinh-ap-dung/xac-nhan`).expect(201);
  };
  const accept = async (hopDongId: string, ngay: string, dong: { dongBoqKey: string; khoiLuong: string }[]) => {
    const record = (await api(t.app, engineer).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, { hopDongId, loai: 'CONG_VIEC', so: `BB-CN-${++counter}`, ngay, viTri: 'Trụ T5', ketLuan: 'DAT', tonTai: null, dong }).expect(201)).body;
    await api(t.app, engineer).post(`/nghiem-thu/bien-ban/${record.id}/trinh-ky`).expect(201);
    expect((await api(t.app, chief).post(`/nghiem-thu/bien-ban/${record.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' }).expect(201)).body.status).toBe('DA_KY');
  };
  /** Lập kỳ, trình duyệt, giám đốc dự án duyệt, gửi hồ sơ vào ngày `ngayGui`. */
  const sendPeriod = async (hopDongId: string, tuNgay: string, denNgay: string, ngayGui: string) => {
    const id = (await api(t.app, editor).post(`/hop-dong/${hopDongId}/thanh-toan/ky`, { tuNgay, denNgay }).expect(201)).body.id as string;
    await api(t.app, editor).post(`/thanh-toan/ky/${id}/trinh-duyet`).expect(201);
    await api(t.app, director).post(`/thanh-toan/ky/${id}/duyet`, { dongY: true }).expect(201);
    expect((await api(t.app, editor).post(`/thanh-toan/ky/${id}/gui`, { ngayGui }).expect(201)).body.status).toBe('DA_GUI');
    return id;
  };
  const receive = async (hopDongId: string, ngay: string, soTien: string, phanBo: object[] = [], extra: Record<string, unknown> = {}) =>
    (await api(t.app, accountant).post(`/hop-dong/${hopDongId}/thu-chi`, { ngay, soTien, chungTu: `BC giả lập ${++counter}`, phanBo, ...extra }).expect(201)).body.id as string;
  const debtOf = async (hopDongId: string, ngay: string, user = accountant) => (await api(t.app, user).get(`/hop-dong/${hopDongId}/cong-no?ngay=${ngay}`).expect(200)).body as Debt;
  const postInvoice = (hopDongId: string, body: object) => api(t.app, accountant).post(`/hop-dong/${hopDongId}/hoa-don`, { kyHieu: '1C26TGL', ngay: '2026-10-02', thueSuatPhanVan: 1000, ...body });
  const row = (debt: Debt, nhom: string) => debt.tuoiNo.find((r) => r.nhom === nhom)!;

  let k1: string;
  let period1: string;
  let kJv: string;
  let jvPeriod: string;
  let jvLeadMember: string;
  let jvSelfMember: string;
  let jvReceipt: string;
  let subId: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (công nợ)');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (công nợ)');
    await t.prisma.project.update({ where: { id: projectId }, data: { fundingSource: 'DAU_TU_CONG' } });
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId }]);
    legal = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: otherProjectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    investorId = (await createPartner(t.prisma, 'Chủ đầu tư giả lập (công nợ)', ['CHU_DAU_TU'])).id;
    selfId = (await createPartner(t.prisma, 'Xây lắp 368 (giả lập, công nợ)', ['THANH_VIEN_LIEN_DANH'], true)).id;
    leadPartnerId = (await createPartner(t.prisma, 'Công ty đứng đầu liên danh giả lập', ['THANH_VIEN_LIEN_DANH'])).id;
    await api(t.app, chief).put(`/du-an/${projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } }).expect(200);

    // k1: hợp đồng 368 tự làm. Nghiệm thu 100 m3 = 200 triệu; kỳ 1 gửi hồ sơ ngày 01/10/2026.
    const c1 = await newContract('HĐ-CN-01');
    k1 = c1.id;
    const line = await addLine(c1.versions[0].id, c1.parts[0].id, 'Bê tông thân trụ (giả lập)', '500');
    await activateViaApi(t.app, editor, director, c1.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    await confirmRegime(k1);
    await accept(k1, '2026-09-20', [{ dongBoqKey: line, khoiLuong: '100' }]);
    period1 = await sendPeriod(k1, '2026-09-01', '2026-09-30', '2026-10-01');

    // kJv: liên danh, thành viên đứng đầu 600 triệu (dòng L1), 368 là thành viên 400 triệu (dòng L2). Phạm vi việc gắn trên phiên bản nháp.
    const cj = await newContract('HĐ-CN-LD');
    kJv = cj.id;
    const l1 = await addLine(cj.versions[0].id, cj.parts[0].id, 'Kết cấu nhịp (giả lập) — thành viên đứng đầu làm', '300');
    const l2 = await addLine(cj.versions[0].id, cj.parts[0].id, 'Mố trụ (giả lập) — 368 làm', '200');
    jvLeadMember = (await api(t.app, editor).post(`/hop-dong/${kJv}/lien-danh/thanh-vien`, { doiTacId: leadPartnerId, vaiTro: 'DUNG_DAU', giaTri: '600000000' }).expect(201)).body.id;
    jvSelfMember = (await api(t.app, editor).post(`/hop-dong/${kJv}/lien-danh/thanh-vien`, { doiTacId: selfId, vaiTro: 'THANH_VIEN', giaTri: '400000000', dauMoiNhanTien: 'Phòng tài chính 368 (giả lập)' }).expect(201)).body.id;
    await api(t.app, editor).put(`/phien-ban/${cj.versions[0].id}/lien-danh/pham-vi`, { thanhVienId: jvLeadMember, dongBoq: [l1] }).expect(200);
    await api(t.app, editor).put(`/phien-ban/${cj.versions[0].id}/lien-danh/pham-vi`, { thanhVienId: jvSelfMember, dongBoq: [l2] }).expect(200);
    await activateViaApi(t.app, editor, director, cj.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    await confirmRegime(kJv);
    // Kỳ 1 của liên danh: thành viên đứng đầu 100 m3 (200 triệu), 368 làm 50 m3 (100 triệu) → kỳ 300 triệu, tỷ lệ 2 : 1.
    await accept(kJv, '2026-09-25', [{ dongBoqKey: l1, khoiLuong: '100' }, { dongBoqKey: l2, khoiLuong: '50' }]);
    jvPeriod = await sendPeriod(kJv, '2026-09-01', '2026-09-30', '2026-10-05');

    // Hợp đồng giao thầu: một hóa đơn mua vào 108 triệu chưa trả.
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập (công nợ)', ['THAU_PHU']);
    const sub = await createContractViaApi(t.app, editor, projectId, { chieu: 'GIAO_THAU', so: 'HĐTP-CN-01', ngayKy: '2026-08-15', benGiaoId: selfId, benNhanId: subPartner.id, giaTri: '210000000', hopDongChaId: k1, phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }] });
    subId = sub.id;
    await postInvoice(subId, { so: '0000456', kyHieu: '1C26TTP', giaTriTruocThue: '100000000', thueSuatPhanVan: 800, ngay: '2026-10-10' }).expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M5 bài 3: thu một phần, nhiều lần — công nợ còn lại và tuổi nợ theo hạn thanh toán đúng từng thời điểm', async () => {
    // Chưa thu: phải thu 200 triệu, hạn = ngày gửi hồ sơ 01/10 + 30 ngày mặc định = 31/10/2026.
    const before = await debtOf(k1, '2026-10-15');
    expect(before).toMatchObject({ loaiCongNo: 'PHAI_THU', laLienDanh: false, doiTac: 'Chủ đầu tư giả lập (công nợ)', soNgayThanhToan: 30, nguonSoNgayThanhToan: 'MAC_DINH', canhBao: [] });
    expect(before.khoan).toMatchObject([{ loai: 'KY', id: period1, giaTri: '200000000', dieuChinhHoaDon: '0', daThuChi: '0', conLai: '200000000', conLai368: '200000000', hanThanhToan: '2026-10-31T00:00:00.000Z', nguonHan: 'MAC_DINH', nhomTuoi: 'CHUA_DEN_HAN', soNgayQuaHan: null }]);
    expect(before.khoan[0].nhan).toBe('Kỳ thanh toán 1 (gửi hồ sơ 01/10/2026)');
    expect(before.tong).toEqual({ giaTri: '200000000', daThuChi: '0', conLai: '200000000', quaHan: '0', thuTruocChuaPhanBo: '0', congNoRong: '200000000' });
    expect(row(before, 'CHUA_DEN_HAN')).toEqual({ nhom: 'CHUA_DEN_HAN', soKhoan: 1, conLai: '200000000', conLai368: '200000000' });

    // Lần 1: thu 80 triệu ngày 20/10. Đến 10/11 còn 120 triệu, quá hạn 10 ngày.
    await receive(k1, '2026-10-20', '80000000', [{ kyThanhToanId: period1, soTien: '80000000' }]);
    const afterFirst = await debtOf(k1, '2026-11-10');
    expect(afterFirst.khoan[0]).toMatchObject({ daThuChi: '80000000', conLai: '120000000', nhomTuoi: '0-30', soNgayQuaHan: 10 });
    expect(afterFirst.tong).toMatchObject({ conLai: '120000000', quaHan: '120000000' });
    expect((await debtOf(k1, '2026-10-31')).khoan[0]).toMatchObject({ nhomTuoi: '0-30', soNgayQuaHan: 0 }); // đúng ngày đến hạn: chưa tính là quá hạn
    expect((await debtOf(k1, '2026-10-31')).tong.quaHan).toBe('0');

    // Lần 2: thu thêm 50 triệu ngày 25/11. Còn 70 triệu; tuổi nợ chạy theo ngày xem.
    await receive(k1, '2026-11-25', '50000000', [{ kyThanhToanId: period1, soTien: '50000000' }]);
    const at45 = await debtOf(k1, '2026-12-15');
    expect(at45.khoan[0]).toMatchObject({ giaTri: '200000000', daThuChi: '130000000', conLai: '70000000', nhomTuoi: '31-60', soNgayQuaHan: 45 });
    expect(at45.tuoiNo).toEqual([
      { nhom: 'CHUA_CO_HAN', soKhoan: 0, conLai: '0', conLai368: '0' },
      { nhom: 'CHUA_DEN_HAN', soKhoan: 0, conLai: '0', conLai368: '0' },
      { nhom: '0-30', soKhoan: 0, conLai: '0', conLai368: '0' },
      { nhom: '31-60', soKhoan: 1, conLai: '70000000', conLai368: '70000000' },
      { nhom: '61-90', soKhoan: 0, conLai: '0', conLai368: '0' },
      { nhom: 'TREN_90', soKhoan: 0, conLai: '0', conLai368: '0' },
    ]);
    expect((await debtOf(k1, '2027-01-15')).khoan[0]).toMatchObject({ nhomTuoi: '61-90', soNgayQuaHan: 76 });
    expect((await debtOf(k1, '2027-02-15')).khoan[0]).toMatchObject({ nhomTuoi: 'TREN_90', soNgayQuaHan: 107 });

    // Tiền về chưa phân bổ không làm giảm khoản nào nhưng hiện riêng và trừ vào công nợ ròng.
    await receive(k1, '2026-12-01', '5000000');
    expect((await debtOf(k1, '2026-12-15')).tong).toEqual({ giaTri: '200000000', daThuChi: '130000000', conLai: '70000000', quaHan: '70000000', thuTruocChuaPhanBo: '5000000', congNoRong: '65000000' });
  });

  it('hạn thanh toán là cấu hình: số ngày riêng của hợp đồng, hạn ghi tay cho từng kỳ; chỉ kế toán sửa, có lưu vết', async () => {
    const term = (soNgay: number | null, user = accountant) => api(t.app, user).put(`/hop-dong/${k1}/dong-tien/so-ngay-thanh-toan`, { soNgay });
    const due = (body: object, user = accountant) => api(t.app, user).put(`/thanh-toan/ky/${period1}/han-thanh-toan`, body);
    await term(45, director).expect(403);
    await term(45, chief).expect(403);
    await term(-1).expect(400);
    expect((await term(45).expect(200)).body).toMatchObject({ soNgayThanhToan: 45, nguonSoNgayThanhToan: 'HOP_DONG' });
    expect((await debtOf(k1, '2026-12-15')).khoan[0]).toMatchObject({ hanThanhToan: '2026-11-15T00:00:00.000Z', nguonHan: 'HOP_DONG', nhomTuoi: '0-30', soNgayQuaHan: 30 });
    await due({ hanThanhToan: '2026-12-20' }, editor).expect(403);
    await due({ hanThanhToan: '20/12/2026' }).expect(400);
    await due({ hanThanhToan: '2026-12-20', ghiChu: 'Theo văn bản gia hạn giả lập của chủ đầu tư' }).expect(200);
    expect((await debtOf(k1, '2026-12-15')).khoan[0]).toMatchObject({ hanThanhToan: '2026-12-20T00:00:00.000Z', nguonHan: 'NHAP_TAY', nhomTuoi: 'CHUA_DEN_HAN', soNgayQuaHan: null });
    await due({ hanThanhToan: null }).expect(200);
    await term(null).expect(200);
    expect((await debtOf(k1, '2026-12-15')).khoan[0]).toMatchObject({ hanThanhToan: '2026-10-31T00:00:00.000Z', nguonHan: 'MAC_DINH', nhomTuoi: '31-60' });
    const audit = await t.prisma.auditLog.findMany({ where: { projectId, action: { in: ['SUA_SO_NGAY_THANH_TOAN', 'SUA_HAN_THANH_TOAN'] } } });
    expect(audit).toHaveLength(4);

    // Cấu hình chung: ai cũng đọc được, chỉ quản trị sửa; mốc tuổi nợ đổi thì nhóm đổi theo. Trả lại mặc định ngay sau khi thử.
    expect((await api(t.app, accountant).get('/cau-hinh/dong-tien').expect(200)).body).toEqual({ ...DEFAULT_CASHFLOW_CONFIG, nhomTuoiNo: ['0-30', '31-60', '61-90', 'TREN_90'] });
    await api(t.app, accountant).put('/cau-hinh/dong-tien', { hanThanhToanNgay: 10 }).expect(403);
    await api(t.app, admin).put('/cau-hinh/dong-tien', { tuoiNoMocNgay: [] }).expect(400);
    try {
      expect((await api(t.app, admin).put('/cau-hinh/dong-tien', { tuoiNoMocNgay: [45, 15] }).expect(200)).body).toMatchObject({ hanThanhToanNgay: 30, tuoiNoMocNgay: [15, 45], nhomTuoiNo: ['0-15', '16-45', 'TREN_45'] });
      expect((await debtOf(k1, '2026-12-15')).khoan[0]).toMatchObject({ nhomTuoi: '16-45', soNgayQuaHan: 45 });
    } finally {
      await api(t.app, admin).put('/cau-hinh/dong-tien', DEFAULT_CASHFLOW_CONFIG).expect(200);
    }
  });

  it('M5 bài 5: hóa đơn điều chỉnh giảm làm công nợ giảm đúng — cả hóa đơn gắn kỳ lẫn hóa đơn chưa gắn kỳ', async () => {
    // Hóa đơn 200 triệu gắn kỳ 1: công nợ của kỳ không đổi (vẫn còn 70 triệu). Điều chỉnh giảm 20 triệu: còn 50 triệu.
    const inv = (await postInvoice(k1, { so: '0000011', giaTriTruocThue: '181818182', kyThanhToanId: period1 }).expect(201)).body;
    expect((await debtOf(k1, '2026-12-15')).khoan).toMatchObject([{ loai: 'KY', dieuChinhHoaDon: '0', conLai: '70000000' }]);
    await postInvoice(k1, { so: '0000012', loai: 'DIEU_CHINH', hoaDonGocId: inv.id, giaTriTruocThue: '-18181818', ngay: '2026-12-05' }).expect(201);
    const reduced = await debtOf(k1, '2026-12-15');
    expect(reduced.khoan).toMatchObject([{ loai: 'KY', giaTri: '200000000', dieuChinhHoaDon: '-20000000', daThuChi: '130000000', conLai: '50000000', conLai368: '50000000', nhomTuoi: '31-60' }]);
    expect(reduced.tong).toEqual({ giaTri: '180000000', daThuChi: '130000000', conLai: '50000000', quaHan: '50000000', thuTruocChuaPhanBo: '5000000', congNoRong: '45000000' });
    expect(row(reduced, '31-60')).toMatchObject({ soKhoan: 1, conLai: '50000000' });

    // Hóa đơn chưa gắn kỳ là một khoản nợ riêng (có cảnh báo tính trùng); điều chỉnh giảm 1,1 triệu thì khoản đó giảm đúng 1,1 triệu.
    const loose = (await postInvoice(k1, { so: '0000013', giaTriTruocThue: '10000000', ngay: '2026-11-01' }).expect(201)).body;
    const withLoose = await debtOf(k1, '2026-12-15');
    expect(withLoose.khoan[1]).toMatchObject({ loai: 'HOA_DON', id: loose.id, giaTri: '11000000', daThuChi: '0', conLai: '11000000', hanThanhToan: '2026-12-01T00:00:00.000Z', nhomTuoi: '0-30', soNgayQuaHan: 14 });
    expect(withLoose.canhBao.join(' ')).toMatch(/hóa đơn chưa gắn kỳ/);
    await postInvoice(k1, { so: '0000014', loai: 'DIEU_CHINH', hoaDonGocId: loose.id, giaTriTruocThue: '-1000000', ngay: '2026-12-06' }).expect(201);
    const final = await debtOf(k1, '2026-12-15');
    expect(final.khoan[1]).toMatchObject({ giaTri: '9900000', dieuChinhHoaDon: '-1100000', conLai: '9900000' });
    expect(final.tong).toMatchObject({ conLai: '59900000', congNoRong: '54900000' });
    // Thu đủ phần còn lại của hóa đơn lẻ: khoản đó hết nợ, ra khỏi bảng tuổi nợ.
    await receive(k1, '2026-12-10', '9900000', [{ hoaDonId: loose.id, soTien: '9900000' }]);
    const paid = await debtOf(k1, '2026-12-15');
    expect(paid.khoan[1]).toMatchObject({ conLai: '0', nhomTuoi: 'DA_TRA_DU', soNgayQuaHan: null });
    expect(paid.tong.conLai).toBe('50000000');
    expect(paid.tuoiNo.reduce((sum, r) => sum + r.soKhoan, 0)).toBe(1);
  });

  it('M5 bài 4: thu hộ liên danh — phân bổ theo phần việc của kỳ, có số lẻ, tổng phân bổ bằng đúng số thu; kế toán trưởng duyệt, người lập không tự duyệt', async () => {
    const propose = (id: string, body: object = {}, user = accountant) => api(t.app, user).post(`/thu-chi/${id}/lien-danh/phan-bo`, body);
    const decide = (id: string, body: object, user = chiefAccountant) => api(t.app, user).post(`/phan-bo-lien-danh/${id}/quyet-dinh`, body);
    // Hợp đồng không liên danh: không phân bổ được.
    const plain = await receive(k1, '2026-12-11', '1000');
    await propose(plain).expect(400);

    // Tiền về đầu mối 100.000.001 đồng cho kỳ 1 của liên danh (kỳ 300 triệu, phần việc 2 : 1).
    jvReceipt = await receive(kJv, '2026-10-20', '100000001', [{ kyThanhToanId: jvPeriod, soTien: '100000001' }]);
    await propose(jvReceipt, {}, director).expect(403);
    await propose(jvReceipt, {}, chief).expect(403);
    const first = (await propose(jvReceipt, { ghiChu: 'Phân bổ đợt 1 (giả lập)' }).expect(201)).body;
    expect(first).toMatchObject({ status: 'CHO_DUYET', basis: 'THEO_PHAN_VIEC_KY', cachChia: 'theo phần việc của kỳ', paymentPeriodId: jvPeriod, amount: '100000001', tongPhanBo: '100000001' });
    expect(first.dong).toMatchObject([
      { thanhVienId: jvLeadMember, thanhVien: 'Công ty đứng đầu liên danh giả lập', la368: false, soTien: '66666668', daChuyenNgay: null },
      { thanhVienId: jvSelfMember, la368: true, soTien: '33333333' },
    ]);
    expect(BigInt(first.dong[0].soTien) + BigInt(first.dong[1].soTien)).toBe(100_000_001n);
    expect((await propose(jvReceipt).expect(409)).body.phanBoDaCoId).toBe(first.id);

    // Duyệt: kế toán không có quyền; từ chối phải có lý do; từ chối rồi thì lập lại được.
    await decide(first.id, { dongY: true }, accountant).expect(403);
    await decide(first.id, { dongY: true }, chief).expect(403);
    await decide(first.id, { dongY: false }).expect(400);
    await api(t.app, accountant).post(`/phan-bo-lien-danh/${first.id}/chuyen`, { thanhVienId: jvLeadMember, ngay: '2026-10-22', chungTu: 'UNC giả lập' }).expect(409); // chưa duyệt
    expect((await decide(first.id, { dongY: false, lyDo: 'Thử từ chối để lập lại (giả lập)' }).expect(201)).body).toMatchObject({ status: 'TU_CHOI', decisionNote: 'Thử từ chối để lập lại (giả lập)' });
    await decide(first.id, { dongY: true }).expect(409);

    // Nhập tay: tổng phải đúng bằng số thu, thành viên phải thuộc liên danh.
    await propose(jvReceipt, { dong: [{ thanhVienId: jvLeadMember, soTien: '60000000' }, { thanhVienId: jvSelfMember, soTien: '40000000' }] }).expect(400); // thiếu 1 đồng
    await propose(jvReceipt, { dong: [{ thanhVienId: jvLeadMember, soTien: '100000001' }, { thanhVienId: jvLeadMember, soTien: '0' }] }).expect(400);
    await propose(jvReceipt, { dong: [{ thanhVienId: period1, soTien: '100000001' }] }).expect(400);
    // Người lập là kế toán trưởng thì chính người đó không tự duyệt được (IAM-02).
    const own = (await propose(jvReceipt, {}, chiefAccountant).expect(201)).body;
    expect((await decide(own.id, { dongY: true }).expect(403)).body.message).toMatch(/không được tự duyệt/);
    await t.prisma.jvDistribution.update({ where: { id: own.id }, data: { createdById: accountant.id } }); // coi như kế toán lập
    const approved = (await decide(own.id, { dongY: true }).expect(201)).body;
    expect(approved).toMatchObject({ status: 'DA_DUYET', decidedById: chiefAccountant.id, tongPhanBo: '100000001' });

    // Ghi nhận đầu mối đã chuyển phần của thành viên khác; phần của 368 không cần chuyển.
    const transfer = (body: object, user = accountant) => api(t.app, user).post(`/phan-bo-lien-danh/${own.id}/chuyen`, body);
    await transfer({ thanhVienId: jvSelfMember, ngay: '2026-10-22', chungTu: 'UNC giả lập' }).expect(400);
    await transfer({ thanhVienId: jvLeadMember, ngay: '2026-10-22' }).expect(400);
    await transfer({ thanhVienId: jvLeadMember, ngay: '2026-10-22', chungTu: 'UNC giả lập' }, director).expect(403);
    expect((await transfer({ thanhVienId: jvLeadMember, ngay: '2026-10-22', chungTu: 'UNC giả lập 77' }).expect(201)).body.dong[0]).toMatchObject({ daChuyenNgay: '2026-10-22T00:00:00.000Z', chungTuChuyen: 'UNC giả lập 77' });
    await transfer({ thanhVienId: jvLeadMember, ngay: '2026-10-23', chungTu: 'UNC giả lập 78' }).expect(409);

    // Lần thu thứ hai không gắn kỳ: 100 tỷ lẻ 1 đồng chia theo giá trị phần việc 60/40 — tổng vẫn bằng đúng số thu.
    const big = await receive(kJv, '2026-11-02', '100000000001');
    const byValue = (await propose(big).expect(201)).body;
    expect(byValue).toMatchObject({ basis: 'THEO_GIA_TRI_THANH_VIEN', paymentPeriodId: null, tongPhanBo: '100000000001' });
    expect(byValue.dong.map((d: { soTien: string }) => d.soTien)).toEqual(['60000000001', '40000000000']);

    const overview = (await api(t.app, director).get(`/hop-dong/${kJv}/lien-danh/phan-bo`).expect(200)).body;
    expect(overview.phanBo.map((p: { status: string }) => p.status)).toEqual(['TU_CHOI', 'DA_DUYET', 'CHO_DUYET']);
    expect(overview.theoThanhVien).toMatchObject([
      { thanhVienId: jvLeadMember, vaiTro: 'DUNG_DAU', la368: false, duocChia: '66666668', daChuyen: '66666668', conPhaiChuyen: '0' },
      { thanhVienId: jvSelfMember, la368: true, duocChia: '33333333', daChuyen: '0', conPhaiChuyen: '0' },
    ]);
    expect(overview.tong).toEqual({ daDuyet: '100000001', phan368: '33333333', conPhaiChuyenThanhVienKhac: '0', choDuyet: '100000000001' });
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'JvDistribution', projectId }, orderBy: { at: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['LAP', 'TU_CHOI', 'LAP', 'DUYET', 'CHUYEN_TIEN', 'LAP']);
    // Hủy lần thu chưa duyệt phân bổ để các bài sau tính công nợ gọn; phân bổ đang chờ duyệt không duyệt được nữa.
    await api(t.app, accountant).post(`/thu-chi/${big}/huy`, { lyDo: 'Số tiền thử nghiệm (giả lập)' }).expect(201);
    await decide(byValue.id, { dongY: true }).expect(409);
    await decide(byValue.id, { dongY: false, lyDo: 'Lần thu đã hủy' }).expect(201);
  });

  it('M5 bài 6: báo cáo công nợ của 368 không cộng phần của thành viên liên danh khác', async () => {
    // Liên danh còn phải thu 300.000.000 − 100.000.001 = 199.999.999 đồng; phần 368 theo phần việc của kỳ (1/3) = 66.666.666 đồng.
    const jv = await debtOf(kJv, '2026-12-15');
    expect(jv).toMatchObject({ laLienDanh: true, tong: { conLai: '199999999', quaHan: '199999999' }, phan368: { conLai: '66666666', quaHan: '66666666', thuTruocChuaPhanBo: '0' } });
    expect(jv.khoan).toMatchObject([{ loai: 'KY', id: jvPeriod, giaTri: '300000000', daThuChi: '100000001', conLai: '199999999', conLai368: '66666666', hanThanhToan: '2026-11-04T00:00:00.000Z', nhomTuoi: '31-60' }]);
    expect(row(jv, '31-60')).toEqual({ nhom: '31-60', soKhoan: 1, conLai: '199999999', conLai368: '66666666' });

    const report = (await api(t.app, director).get(`/du-an/${projectId}/cong-no?ngay=2026-12-15`).expect(200)).body;
    const line = (id: string) => report.dong.find((d: { hopDongId: string }) => d.hopDongId === id);
    expect(line(kJv)).toMatchObject({ soHopDong: 'HĐ-CN-LD', loaiCongNo: 'PHAI_THU', laLienDanh: true, conLaiCaHopDong: '199999999', conLai368: '66666666', quaHan368: '66666666' });
    expect(line(k1)).toMatchObject({ laLienDanh: false, conLaiCaHopDong: '50000000', conLai368: '50000000' });
    expect(line(subId)).toMatchObject({ loaiCongNo: 'PHAI_TRA', doiTac: 'Thầu phụ giả lập (công nợ)', conLaiCaHopDong: '108000000', conLai368: '108000000' });
    // Tổng phải thu của 368 = 50.000.000 + 66.666.666, KHÔNG phải 50.000.000 + 199.999.999.
    expect(report.phaiThu).toMatchObject({ soHopDong: 2, conLaiCaHopDong: '249999999', conLai368: '116666666', quaHan368: '116666666' });
    expect(report.phaiThu.tuoiNo.find((r: { nhom: string }) => r.nhom === '31-60')).toEqual({ nhom: '31-60', soKhoan: 2, conLai: '249999999', conLai368: '116666666' });
    expect(report.phaiTra).toMatchObject({ soHopDong: 1, conLai368: '108000000' });
    expect(report.ghiChu).toMatch(/chỉ tính phần việc của 368/);

    // Báo cáo toàn công ty của người này cũng chỉ gồm dự án mình có quyền xem dòng tiền, cùng số.
    const company = (await api(t.app, director).get('/cong-no?ngay=2026-12-15').expect(200)).body;
    expect(company.phaiThu).toEqual(report.phaiThu);
    expect(company.dong.map((d: { duAnId: string }) => d.duAnId).every((id: string) => id === projectId)).toBe(true);
    const foreign = (await api(t.app, outsider).get('/cong-no?ngay=2026-12-15').expect(200)).body;
    expect(foreign.dong).toEqual([]);
    expect(foreign.phaiThu.conLai368).toBe('0');
  });

  it('M5 bài 7: chỉ huy trưởng gọi API công nợ bị từ chối; nhắc hạn thanh toán và hóa đơn chỉ hiện với người có quyền xem dòng tiền', async () => {
    for (const user of [chief, engineer, editor]) {
      await api(t.app, user).get(`/hop-dong/${k1}/cong-no`).expect(403);
      await api(t.app, user).get(`/du-an/${projectId}/cong-no`).expect(403);
      await api(t.app, user).get('/cong-no').expect(403);
      await api(t.app, user).get(`/hop-dong/${kJv}/lien-danh/phan-bo`).expect(403);
    }
    await api(t.app, outsider).get(`/hop-dong/${k1}/cong-no`).expect(404);
    await api(t.app, outsider).get(`/du-an/${projectId}/cong-no`).expect(404);
    await api(t.app).get('/cong-no').expect(401);
    for (const user of [accountant, chiefAccountant, director]) await api(t.app, user).get(`/hop-dong/${k1}/cong-no`).expect(200);

    // Bảng nhắc hạn ngày 26/10/2026 (5 ngày trước hạn 31/10 của kỳ 1): kế toán thấy mốc nhắc 7 ngày; ngày 10/11 thì quá hạn.
    type Item = { loai: string; id: string; duAnId: string; moTa: string; muc: { kind: string; moc?: number; daysLeft: number } };
    const board = async (user: TestUser, ngay: string) => ((await api(t.app, user).get(`/nhac-han?ngay=${ngay}`).expect(200)).body.muc as Item[]).filter((m) => m.duAnId === projectId);
    const early = await board(accountant, '2026-10-26');
    expect(early.find((m) => m.loai === 'THANH_TOAN' && m.id === period1)).toMatchObject({ moTa: 'Còn phải thu 50.000.000 đồng — hợp đồng HĐ-CN-01, Kỳ thanh toán 1 (gửi hồ sơ 01/10/2026)', muc: { kind: 'MOC', moc: 7, daysLeft: 5 } });
    expect(early.find((m) => m.loai === 'THANH_TOAN' && m.id === jvPeriod)).toBeUndefined(); // hạn 04/11: còn 9 ngày, chưa đến mốc nhắc
    const late = await board(accountant, '2026-11-10');
    expect(late.find((m) => m.loai === 'THANH_TOAN' && m.id === period1)?.muc).toEqual({ kind: 'QUA_HAN', daysLeft: -10 });
    expect(late.find((m) => m.loai === 'THANH_TOAN' && m.id === jvPeriod)?.muc).toEqual({ kind: 'QUA_HAN', daysLeft: -6 });
    expect(late.filter((m) => m.loai === 'THANH_TOAN').map((m) => m.moTa).join(' | ')).toMatch(/Còn phải trả 108\.000\.000 đồng — hợp đồng HĐTP-CN-01/);
    // Nghĩa vụ lập hóa đơn còn chờ lập (hai biên bản nghiệm thu chưa gắn hóa đơn): nhắc, chỉ cảnh báo.
    const invoiceItems = late.filter((m) => m.loai === 'HOA_DON');
    expect(invoiceItems).toHaveLength(2);
    expect(invoiceItems[0].moTa).toMatch(/Chưa lập hóa đơn cho giá trị nghiệm thu ngày .* \(chỉ cảnh báo\)/);
    expect(invoiceItems.every((m) => m.muc.kind === 'QUA_HAN')).toBe(true);
    // Chỉ huy trưởng, kỹ thuật: không thấy hai loại này.
    for (const user of [chief, engineer, editor]) expect((await board(user, '2026-11-10')).filter((m) => m.loai === 'THANH_TOAN' || m.loai === 'HOA_DON')).toEqual([]);
    expect((await board(director, '2026-11-10')).filter((m) => m.loai === 'THANH_TOAN').length).toBeGreaterThanOrEqual(3);
  });
});
