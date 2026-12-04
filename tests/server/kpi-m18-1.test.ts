// M18-1 (docs/51 mục M18.3–M18.5; kiểm thử M18 số 1–6): bộ chỉ tiêu KPI dự án và đơn vị.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { DOC_TYPES, DEFAULT_TIERS } from '../../app/server/src/approvals/approval-doc-types.js';
import { bandPoint, bandProblems, effectiveValue, formatPoint, parsePoint, periodProblem, ratioBp, totalPoint, weightProblems } from '../../app/server/src/kpi/kpi-calc.js';
import { AUTO_KPIS } from '../../app/server/src/kpi/kpi-library.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

describe('M18-1: hàm thuần bộ chỉ tiêu', () => {
  it('kiểm thử M18 số 5 (phần bậc): điểm theo bậc đúng chiều tốt; không bậc nào chứa thì 0; không có giá trị thì null', () => {
    const bands = [{ nguong: 9000n, diem: '10' }, { nguong: 7000n, diem: '7.5' }, { nguong: 5000n, diem: '5' }];
    expect(bandPoint(bands, 'CAO_TOT', 9500n)).toBe(parsePoint('10'));
    expect(bandPoint(bands, 'CAO_TOT', 7000n)).toBe(parsePoint('7.5'));
    expect(bandPoint(bands, 'CAO_TOT', 6999n)).toBe(parsePoint('5'));
    expect(bandPoint(bands, 'CAO_TOT', 4000n)).toBe(0n);
    const low = [{ nguong: 0n, diem: '10' }, { nguong: 2n, diem: '6' }, { nguong: 5n, diem: '2' }];
    expect(bandPoint(low, 'THAP_TOT', 0n)).toBe(parsePoint('10'));
    expect(bandPoint(low, 'THAP_TOT', 1n)).toBe(parsePoint('6'));
    expect(bandPoint(low, 'THAP_TOT', 5n)).toBe(parsePoint('2'));
    expect(bandPoint(low, 'THAP_TOT', 6n)).toBe(0n);
    expect(bandPoint(low, 'THAP_TOT', null)).toBeNull();
    expect(bandProblems([])).toHaveLength(1);
    expect(bandProblems([{ nguong: 1n, diem: '1' }, { nguong: 1n, diem: 'x' }])).toHaveLength(2);
  });

  it('kiểm thử M18 số 5 (phần trọng số): tổng phải đúng 10.000; tổng điểm = Σ điểm × trọng số ÷ 10.000', () => {
    expect(weightProblems([{ weightBp: 6000 }, { weightBp: 3000 }])).toEqual([expect.stringContaining('9000')]);
    expect(weightProblems([{ weightBp: 6000 }, { weightBp: 4000 }])).toEqual([]);
    expect(weightProblems([])).not.toEqual([]);
    expect(formatPoint(totalPoint([{ point: parsePoint('10'), weightBp: 6000 }, { point: parsePoint('7.5'), weightBp: 4000 }]))).toBe('9.0000');
    expect(formatPoint(totalPoint([{ point: null, weightBp: 5000 }, { point: parsePoint('3.3333'), weightBp: 5000 }]))).toBe('1.6667');
  });

  it('kỳ đúng trọn tháng/quý/năm; tỷ lệ phần vạn; giá trị dùng chấm điểm ưu tiên điều chỉnh', () => {
    expect(periodProblem('THANG', '2026-10-01', '2026-10-31')).toBeNull();
    expect(periodProblem('THANG', '2026-02-01', '2026-02-28')).toBeNull();
    expect(periodProblem('THANG', '2026-10-01', '2026-10-30')).not.toBeNull();
    expect(periodProblem('QUY', '2026-10-01', '2026-12-31')).toBeNull();
    expect(periodProblem('QUY', '2026-11-01', '2027-01-31')).not.toBeNull();
    expect(periodProblem('NAM', '2026-01-01', '2026-12-31')).toBeNull();
    expect(ratioBp(1, 2)).toBe(5000n);
    expect(ratioBp(2, 3)).toBe(6667n);
    expect(ratioBp(0, 0)).toBeNull();
    expect(effectiveValue({ adjustedValue: 5n, manualValue: 3n, computedValue: 1n }, false)).toBe(5n);
    expect(effectiveValue({ adjustedValue: null, manualValue: 3n, computedValue: 1n }, true)).toBe(3n);
    expect(effectiveValue({ adjustedValue: null, manualValue: 3n, computedValue: 1n }, false)).toBe(1n);
  });

  it('thư viện đủ 11 chỉ tiêu của đặc tả M18 và 4 chỉ tiêu của M21 (M21-11b), đều có hàm (M18-1b); quyền và loại duyệt KPI mặc định ban giám đốc', () => {
    expect(AUTO_KPIS.map((k) => k.code)).toEqual(['THU_TIEN_KY', 'GIA_TRI_NGHIEM_THU_KY', 'GIA_TRI_THANH_TOAN_CHOT_KY', 'TIEN_DO_CHENH', 'CHI_PHI_THUC_HIEN', 'VUOT_DINH_MUC', 'NHAT_KY_DUNG_HAN', 'TON_TAI_DONG_DUNG_HAN', 'DE_TRINH_DUNG_HAN', 'SU_CO_AN_TOAN', 'NO_QUA_HAN', 'SAN_LUONG_KY', 'HOAN_THANH_KE_HOACH_SAN_LUONG', 'TY_SUAT_LAI_GOP', 'HAO_HUT_VUOT', 'AT_GIO_CONG', 'AT_NGAY_KHONG_TAI_NAN', 'AT_TAN_SUAT', 'AT_TY_LE_HOP', 'AT_KIEM_TRA_DUNG_HAN', 'AT_TON_TAI_QUA_HAN']);
    expect(AUTO_KPIS.filter((k) => !k.coHam).map((k) => k.code)).toEqual([]);
    expect(AUTO_KPIS.filter((k) => k.moneyPermission).map((k) => k.code)).toEqual(['THU_TIEN_KY', 'GIA_TRI_NGHIEM_THU_KY', 'GIA_TRI_THANH_TOAN_CHOT_KY', 'CHI_PHI_THUC_HIEN', 'NO_QUA_HAN', 'SAN_LUONG_KY', 'TY_SUAT_LAI_GOP']);
    expect(ROLE_PERMISSIONS.BAN_GIAM_DOC).toEqual(expect.arrayContaining(['KPI_XEM', 'KPI_LAP', 'KPI_DIEU_CHINH']));
    expect(ROLE_PERMISSIONS.GIAM_DOC_DU_AN).toContain('KPI_XEM');
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).toContain('KPI_XEM');
    for (const role of ['GIAM_DOC_DU_AN', 'CHI_HUY_TRUONG'] as const) {
      expect(ROLE_PERMISSIONS[role]).not.toContain('KPI_LAP');
      expect(ROLE_PERMISSIONS[role]).not.toContain('KPI_DIEU_CHINH');
    }
    expect(DOC_TYPES).toContain('KPI');
    // M20-6e: bậc cuối (mọi trường hợp còn lại — bộ dự án, đơn vị) giữ ban giám đốc; bậc đầu dành cho bộ cá nhân của nhân viên thường.
    expect(DEFAULT_TIERS.KPI.at(-1)!.cap[0]).toMatchObject({ vaiTro: ['BAN_GIAM_DOC'], phamVi: 'TOAN_CONG_TY' });
  });
});

describe.skipIf(!hasDatabase)('M18-1: API bộ chỉ tiêu (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let contractId: string;
  let investorId: string;
  let board: TestUser;
  let board2: TestUser;
  let boardChief: TestUser;
  let chief: TestUser;
  let director: TestUser;
  let admin: TestUser;
  let outsider: TestUser;
  let unitMember: TestUser;
  let unitId: string;
  const ids: Record<string, string> = {};
  const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
  const PERIOD = { loaiKy: 'THANG', tuNgay: '2026-10-01', denNgay: '2026-10-31' };

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  type LineView = { id: string; maChiTieu: string; giaTri: string | null; giaTriMayTinh: string | null; diem: string | null; biChe: boolean; chuThichSauChot: string | null; giaTriDieuChinh: string | null; lyDoDieuChinh: string | null };
  const lineOf = (card: { dong: LineView[] }, code: string) => card.dong.find((l) => l.maChiTieu === code)!;
  const band = (nguong: number | string, diem: string) => ({ nguong: String(nguong), diem });

  /** Mỗi chỉ tiêu tự động có thể tính trong bộ số giả lập: trọng số chia đều, bậc đơn giản. */
  const AUTO_LINES = [
    { maChiTieu: 'THU_TIEN_KY', trongSoPhanVan: 2000, bac: [band(50_000_000, '10'), band(0, '2')] },
    { maChiTieu: 'GIA_TRI_NGHIEM_THU_KY', trongSoPhanVan: 1000, bac: [band(100_000_000, '10'), band(0, '1')] },
    { maChiTieu: 'NHAT_KY_DUNG_HAN', trongSoPhanVan: 1000, bac: [band(9000, '10'), band(5000, '6'), band(0, '0')] },
    { maChiTieu: 'TON_TAI_DONG_DUNG_HAN', trongSoPhanVan: 1000, bac: [band(9000, '10'), band(5000, '6')] },
    { maChiTieu: 'DE_TRINH_DUNG_HAN', trongSoPhanVan: 1000, bac: [band(9000, '10'), band(5000, '6')] },
    { maChiTieu: 'SU_CO_AN_TOAN', trongSoPhanVan: 1000, bac: [band(0, '10'), band(2, '5'), band(10, '1')] },
    { maChiTieu: 'NO_QUA_HAN', trongSoPhanVan: 1000, bac: [band(0, '10'), band(1_000_000_000, '3')] },
    { maChiTieu: 'TIEN_DO_CHENH', trongSoPhanVan: 1000, bac: [band(0, '10'), band(-1000, '5')] },
    { maChiTieu: 'CHI_PHI_THUC_HIEN', trongSoPhanVan: 1000, bac: [band(10000, '10')] },
  ];

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án chỉ tiêu giả lập');
    otherProjectId = await createProject(t.prisma, 'Dự án khác chỉ tiêu giả lập');
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    board2 = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    boardChief = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }, { role: 'CHI_HUY_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    unitMember = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId: null }]);
    unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Phòng chỉ tiêu giả lập', type: 'PHONG', validFrom: day('2026-01-01') } })).id;
    await t.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Nhân viên giả lập', orgUnitId: unitId, userId: unitMember.id } });

    // Hợp đồng nhận thầu liên danh: 368 (nội bộ) 60%, thành viên khác 40% — phần 368 của mọi khoản = 60%.
    const self = await createPartner(t.prisma, 'Công ty 368 giả lập', ['THANH_VIEN_LIEN_DANH'], true);
    const partner = await createPartner(t.prisma, 'Thành viên liên danh giả lập', ['THANH_VIEN_LIEN_DANH']);
    investorId = (await createPartner(t.prisma, 'Chủ đầu tư giả lập', ['CHU_DAU_TU'])).id;
    contractId = (await t.prisma.contract.create({ data: { projectId, direction: 'NHAN_THAU', number: uniq('HD-KPI'), signedDate: day('2026-01-10'), effectiveDate: day('2026-01-10'), partyAId: investorId, partyBId: self.id, value: 10_000_000_000n } })).id;
    await t.prisma.jvMember.create({ data: { projectId, contractId, partnerId: self.id, role: 'DUNG_DAU', value: 6_000_000_000n } });
    await t.prisma.jvMember.create({ data: { projectId, contractId, partnerId: partner.id, role: 'THANH_VIEN', value: 4_000_000_000n } });
    const cash = (date: string, amount: bigint, extra: object = {}) => t.prisma.cashEntry.create({ data: { projectId, contractId, partnerId: investorId, direction: 'THU', date: day(date), amount, documentRef: uniq('PT'), ...extra } });
    ids.cashIn = (await cash('2026-10-15', 100_000_000n)).id; // phần 368: 60.000.000
    await cash('2026-09-30', 500_000_000n); // ngoài kỳ
    await cash('2026-10-20', 700_000_000n, { cancelledAt: new Date() }); // đã hủy
    await t.prisma.cashEntry.create({ data: { projectId, contractId, partnerId: investorId, direction: 'CHI', date: day('2026-10-16'), amount: 9_000_000n, documentRef: uniq('PC') } }); // chi, không tính

    // Nghiệm thu: một biên bản trong kỳ 200.000.000 (phần 368 120.000.000), một ngoài kỳ, một đã bị thay.
    const record = async (number: string) => (await t.prisma.acceptanceRecord.create({ data: { projectId, contractId, type: 'CONG_VIEC', number, date: day('2026-10-05'), status: 'DA_KY', conclusion: 'DAT', authorId: director.id, signedAt: new Date() } })).id;
    ids.recordIn = await record(uniq('BB-KPI'));
    await t.prisma.acceptanceEvent.create({ data: { projectId, contractId, recordId: ids.recordIn, acceptedDate: day('2026-10-05'), amount: 200_000_000n, lines: [] } });
    await t.prisma.acceptanceEvent.create({ data: { projectId, contractId, recordId: await record(uniq('BB-KPI')), acceptedDate: day('2026-11-02'), amount: 300_000_000n, lines: [] } });
    await t.prisma.acceptanceEvent.create({ data: { projectId, contractId, recordId: await record(uniq('BB-KPI')), acceptedDate: day('2026-10-07'), amount: 900_000_000n, lines: [], supersededAt: new Date() } });

    // Nhật ký: gửi 03/10 xác nhận 04/10 (đúng hạn 3 ngày); gửi 06/10 còn chờ (không đúng hạn); nháp không tính; ngoài kỳ không tính.
    const diary = (date: string, status: 'NHAP' | 'CHO_XAC_NHAN' | 'DA_XAC_NHAN', submittedAt: string | null, confirmedAt: string | null) =>
      t.prisma.siteDiary.create({ data: { projectId, date: day(date), shift: 'CA_NGAY', authorId: chief.id, status, syncKey: uniq('nk-kpi'), submittedAt: submittedAt ? new Date(submittedAt) : null, confirmedAt: confirmedAt ? new Date(confirmedAt) : null } });
    ids.diaryOk = (await diary('2026-10-03', 'DA_XAC_NHAN', '2026-10-03T10:00:00Z', '2026-10-04T02:00:00Z')).id;
    ids.diaryLate = (await diary('2026-10-06', 'CHO_XAC_NHAN', '2026-10-06T10:00:00Z', null)).id;
    await diary('2026-10-08', 'NHAP', null, null);
    await diary('2026-11-03', 'DA_XAC_NHAN', '2026-11-03T10:00:00Z', '2026-11-03T12:00:00Z');
    // Sự việc an toàn: hai sự việc an toàn trong kỳ (nhẹ, nặng), một chất lượng, một trong nhật ký nháp.
    await t.prisma.siteDiaryIncident.create({ data: { projectId, diaryId: ids.diaryOk, type: 'AN_TOAN', severity: 'NHE', description: 'Trượt chân giả lập' } });
    await t.prisma.siteDiaryIncident.create({ data: { projectId, diaryId: ids.diaryLate, type: 'AN_TOAN', severity: 'NANG', description: 'Rơi vật giả lập' } });
    await t.prisma.siteDiaryIncident.create({ data: { projectId, diaryId: ids.diaryLate, type: 'CHAT_LUONG', severity: 'NHE', description: 'Nứt giả lập' } });

    // Tồn tại: hạn 10/10 đóng 10/10 (đúng hạn); hạn 12/10 đóng 15/10 (trễ); đã hủy không tính.
    const issue = (seq: number, due: string, status: 'MO' | 'DONG' | 'HUY', closedAt: string | null) =>
      t.prisma.siteIssue.create({ data: { projectId, seq, number: `TT-${seq}`, kind: 'CHAT_LUONG', severity: 'NHE', title: `Tồn tại giả lập ${seq}`, location: 'Km 1', responsibleName: 'Tổ giả lập', dueDate: day(due), status, closedAt: closedAt ? new Date(closedAt) : null } });
    ids.issueOk = (await issue(1, '2026-10-10', 'DONG', '2026-10-10T09:00:00Z')).id;
    await issue(2, '2026-10-12', 'DONG', '2026-10-15T09:00:00Z');
    await issue(3, '2026-10-14', 'HUY', null);

    // Đề trình: lượt hạn 09/10 trả lời 11/10 (trễ). Hỏi đáp: hạn 20/10 trả lời 19/10 (đúng hạn).
    const sub = await t.prisma.submittal.create({ data: { projectId, seq: 1, number: 'DT-1', kind: 'VAT_LIEU', title: 'Đề trình giả lập', recipientName: 'Tư vấn giả lập', status: 'CHAP_THUAN' } });
    await t.prisma.submittalRound.create({ data: { projectId, submittalId: sub.id, round: 1, content: 'Nội dung giả lập', dueDate: day('2026-10-09'), result: 'CHAP_THUAN', respondedAt: new Date('2026-10-11T03:00:00Z') } });
    const rfi = await t.prisma.rfi.create({ data: { projectId, seq: 1, number: 'HD-1', subject: 'Hỏi đáp giả lập', assigneeName: 'Tư vấn giả lập', dueDate: day('2026-10-20'), status: 'DA_TRA_LOI' } });
    ids.rfi = rfi.id;
    await t.prisma.rfiEntry.create({ data: { projectId, rfiId: rfi.id, kind: 'TRA_LOI', content: 'Trả lời giả lập', createdAt: new Date('2026-10-19T03:00:00Z') } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('kiểm thử M18 số 1, 2: THU_TIEN_KY lấy bút toán thu trong kỳ, chỉ phần 368; mỗi chỉ tiêu khớp số tính tay và bấm ra đúng bản ghi gốc', async () => {
    const lib = await get(board, '/chi-tieu/thu-vien');
    expect(lib.chiTieu.filter((k: { nguon: string; apDung: string[] }) => k.nguon === 'TU_DONG' && k.apDung.includes('DU_AN'))).toHaveLength(21); // M20-6 thêm chỉ tiêu cá nhân; M21-11b thêm 4 chỉ tiêu của M21; M23-7 thêm 6 chỉ tiêu an toàn AT_*
    // Chỉ tiêu nào cũng có hàm từ M18-1b (bài riêng tests/server/kpi-m18-1b.test.ts); không có bảng bậc mặc định.
    const card0 = await post(board, '/chi-tieu/bo', { doiTuong: 'DU_AN', duAnId: projectId, ...PERIOD, loaiKy: 'THANG' });
    await put(board, `/chi-tieu/bo/${card0.id}/dong`, { dong: [{ maChiTieu: 'THU_TIEN_KY', trongSoPhanVan: 10000, bac: [] }] }, 400); // không có bảng bậc mặc định

    const card = await put(board, `/chi-tieu/bo/${card0.id}/dong`, { dong: AUTO_LINES });
    ids.card = card.id;
    expect(lineOf(card, 'THU_TIEN_KY').giaTri).toBe('60000000'); // 100.000.000 × 60%; không lấy ngoài kỳ, đã hủy, phiếu chi
    expect(lineOf(card, 'GIA_TRI_NGHIEM_THU_KY').giaTri).toBe('120000000'); // 200.000.000 × 60%
    expect(lineOf(card, 'NHAT_KY_DUNG_HAN').giaTri).toBe('5000'); // 1 / 2 nhật ký đã gửi
    expect(lineOf(card, 'TON_TAI_DONG_DUNG_HAN').giaTri).toBe('5000'); // 1 / 2 (không tính đã hủy)
    expect(lineOf(card, 'DE_TRINH_DUNG_HAN').giaTri).toBe('5000'); // hỏi đáp đúng hạn, đề trình trễ
    expect(lineOf(card, 'SU_CO_AN_TOAN').giaTri).toBe('2');
    expect(lineOf(card, 'NO_QUA_HAN').giaTri).toBe('0'); // chưa có kỳ thanh toán nào đến hạn
    expect(lineOf(card, 'TIEN_DO_CHENH').giaTri).toBeNull(); // chưa có bản tiến độ đang dùng
    expect(lineOf(card, 'CHI_PHI_THUC_HIEN').giaTri).toBeNull(); // chưa có dự toán đã duyệt
    expect(lineOf(card, 'THU_TIEN_KY').diem).toBe('10.0000');

    const recs = async (code: string) => get(board, `/chi-tieu/bo/${card.id}/dong/${lineOf(card, code).id}/ban-ghi`);
    const thu = await recs('THU_TIEN_KY');
    expect(thu.banGhi).toHaveLength(1);
    expect(thu.banGhi[0]).toMatchObject({ loai: 'BUT_TOAN_THU', id: ids.cashIn, giaTri: '60000000', ngay: '2026-10-15' });
    expect((await recs('GIA_TRI_NGHIEM_THU_KY')).banGhi.map((r: { id: string }) => r.id)).toEqual([ids.recordIn]);
    const diaries = (await recs('NHAT_KY_DUNG_HAN')).banGhi;
    expect(diaries.map((r: { id: string; dat: boolean }) => [r.id, r.dat])).toEqual([[ids.diaryOk, true], [ids.diaryLate, false]]);
    expect((await recs('TON_TAI_DONG_DUNG_HAN')).banGhi.filter((r: { dat: boolean }) => r.dat).map((r: { id: string }) => r.id)).toEqual([ids.issueOk]);
    expect((await recs('DE_TRINH_DUNG_HAN')).banGhi.filter((r: { dat: boolean }) => r.dat).map((r: { id: string }) => r.id)).toEqual([ids.rfi]);
    const safety = await recs('SU_CO_AN_TOAN');
    expect(safety.banGhi).toHaveLength(2);
    expect(safety.ghiChu).toContain('nặng 1');
  });

  it('kiểm thử M18 số 6: chỉ huy trưởng (không có DONG_TIEN_XEM) thấy điểm nhưng giá trị chỉ tiêu tiền là null; người dự án khác không thấy bộ', async () => {
    const card = await get(chief, `/chi-tieu/bo/${ids.card}`);
    const money = lineOf(card, 'THU_TIEN_KY');
    expect(money.biChe).toBe(true);
    expect(money.giaTri).toBeNull();
    expect(money.diem).toBe('10.0000');
    expect(lineOf(card, 'NHAT_KY_DUNG_HAN').giaTri).toBe('5000'); // chỉ tiêu không phải tiền vẫn hiện
    const recs = await get(chief, `/chi-tieu/bo/${ids.card}/dong/${money.id}/ban-ghi`);
    expect(recs.banGhi.every((r: { giaTri: string | null }) => r.giaTri === null)).toBe(true);
    await get(outsider, `/chi-tieu/bo/${ids.card}`, 404);
    expect((await get(outsider, '/chi-tieu/bo')).map((c: { id: string }) => c.id)).not.toContain(ids.card);
    await post(chief, '/chi-tieu/bo', { doiTuong: 'DU_AN', duAnId: projectId, loaiKy: 'THANG', tuNgay: '2026-11-01', denNgay: '2026-11-30' }, 403); // chỉ huy trưởng không lập bộ
  });

  it('kiểm thử M18 số 5: trọng số chưa đủ 10.000 thì không chuyển theo dõi được; kỳ phải trọn tháng; một đối tượng một bộ mỗi kỳ', async () => {
    const card = await post(board, '/chi-tieu/bo', { doiTuong: 'DU_AN', duAnId: projectId, loaiKy: 'QUY', tuNgay: '2026-10-01', denNgay: '2026-12-31' });
    await put(board, `/chi-tieu/bo/${card.id}/dong`, { dong: [{ maChiTieu: 'SU_CO_AN_TOAN', trongSoPhanVan: 6000, bac: [band(0, '10')] }] });
    const res = await post(board, `/chi-tieu/bo/${card.id}/theo-doi`, {}, 400);
    expect(JSON.stringify(res)).toContain('10.000');
    await post(board, '/chi-tieu/bo', { doiTuong: 'DU_AN', duAnId: projectId, loaiKy: 'THANG', tuNgay: '2026-10-01', denNgay: '2026-10-30' }, 400);
    await post(board, '/chi-tieu/bo', { doiTuong: 'DU_AN', duAnId: projectId, ...PERIOD }, 409);
  });

  it('kiểm thử M18 số 3, 4: chốt kỳ chụp giá trị, sửa số gốc sau chốt không đổi kết quả; người thuộc dự án không điều chỉnh, không duyệt; điều chỉnh bắt buộc lý do và giữ số máy tính', async () => {
    await post(board, `/chi-tieu/bo/${ids.card}/theo-doi`);
    const closed = await post(board, `/chi-tieu/bo/${ids.card}/chot`);
    expect(closed.trangThai).toBe('CHO_DUYET');
    expect(lineOf(closed, 'THU_TIEN_KY').giaTri).toBe('60000000');
    const totalAtClose = closed.tongDiem;
    expect(totalAtClose).not.toBeNull();

    // Số liệu gốc đổi sau khi chốt: thêm bút toán thu trong kỳ.
    await t.prisma.cashEntry.create({ data: { projectId, contractId, partnerId: investorId, direction: 'THU', date: day('2026-10-25'), amount: 50_000_000n, documentRef: uniq('PT') } });
    const after = await get(board, `/chi-tieu/bo/${ids.card}`);
    expect(lineOf(after, 'THU_TIEN_KY').giaTri).toBe('60000000');
    expect(lineOf(after, 'THU_TIEN_KY').chuThichSauChot).toContain('90000000');
    expect(after.tongDiem).toBe(totalAtClose);
    await put(board, `/chi-tieu/bo/${ids.card}/dong`, { dong: AUTO_LINES }, 409); // đã chốt không sửa dòng

    const line = lineOf(after, 'NHAT_KY_DUNG_HAN');
    await post(chief, `/chi-tieu/bo/${ids.card}/dong/${line.id}/dieu-chinh`, { giaTri: '9500', lyDo: 'Tự sửa' }, 403);
    await post(boardChief, `/chi-tieu/bo/${ids.card}/dong/${line.id}/dieu-chinh`, { giaTri: '9500', lyDo: 'Tự sửa' }, 403);
    await post(board2, `/chi-tieu/bo/${ids.card}/dong/${line.id}/dieu-chinh`, { giaTri: '9500' }, 400);
    const adjusted = await post(board2, `/chi-tieu/bo/${ids.card}/dong/${line.id}/dieu-chinh`, { giaTri: '9500', lyDo: 'Nhật ký 06/10 tư vấn đã ký giấy, chưa ghi trên phần mềm (giả lập)' });
    const a = lineOf(adjusted, 'NHAT_KY_DUNG_HAN');
    expect(a).toMatchObject({ giaTri: '9500', giaTriMayTinh: '5000', giaTriDieuChinh: '9500', diem: '10.0000' });
    expect(a.lyDoDieuChinh).toContain('giả lập');
    expect(Number(adjusted.tongDiem)).toBeCloseTo(Number(totalAtClose) + 0.4, 4); // (10 − 6) × 10% trọng số

    await post(boardChief, `/chi-tieu/bo/${ids.card}/duyet`, {}, 403);
    await post(director, `/chi-tieu/bo/${ids.card}/duyet`, {}, 403);
    await post(board, `/chi-tieu/bo/${ids.card}/duyet`, {}, 403); // người chốt (trình) không tự duyệt
    const approved = await post(board2, `/chi-tieu/bo/${ids.card}/duyet`);
    expect(approved.trangThai).toBe('DA_DUYET');
    expect(lineOf(approved, 'THU_TIEN_KY').giaTri).toBe('60000000');
  });

  it('chỉ tiêu nhập tay: bắt buộc minh chứng, người nhập không duyệt; bộ đơn vị chỉ người thuộc đơn vị và vai trò toàn công ty thấy; trả lại bỏ bản chụp', async () => {
    const code = uniq('CT_TAY').toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    await post(chief, '/chi-tieu/dinh-nghia', { ma: code, ten: 'Hồ sơ nộp đúng hạn (giả lập)', donVi: 'PHAN_VAN', chieuTot: 'CAO_TOT', apDung: ['DON_VI'] }, 403);
    await post(board, '/chi-tieu/dinh-nghia', { ma: 'THU_TIEN_KY', ten: 'Trùng', donVi: 'DONG', chieuTot: 'CAO_TOT', apDung: ['DON_VI'] }, 409);
    await post(board, '/chi-tieu/dinh-nghia', { ma: code, ten: 'Hồ sơ nộp đúng hạn (giả lập)', donVi: 'PHAN_VAN', chieuTot: 'CAO_TOT', apDung: ['DON_VI'] });
    const template = await post(board, '/chi-tieu/mau', { ten: 'Mẫu phòng ban giả lập', doiTuong: 'DON_VI', dong: [{ maChiTieu: code, trongSoPhanVan: 10000, bac: [band(9000, '10'), band(0, '4')] }] });
    await post(board, '/chi-tieu/mau', { ten: 'Sai', doiTuong: 'DON_VI', dong: [{ maChiTieu: 'THU_TIEN_KY', trongSoPhanVan: 10000, bac: [band(0, '1')] }] }, 400); // chỉ tiêu dự án không áp cho đơn vị

    const card = await post(board, '/chi-tieu/bo', { doiTuong: 'DON_VI', donViId: unitId, ...PERIOD, mauId: template.id });
    expect(card.dong).toHaveLength(1);
    expect((await get(unitMember, '/chi-tieu/bo')).map((c: { id: string }) => c.id)).toContain(card.id);
    await get(unitMember, `/chi-tieu/bo/${card.id}`);
    await get(chief, `/chi-tieu/bo/${card.id}`, 404);
    expect((await get(chief, '/chi-tieu/bo')).map((c: { id: string }) => c.id)).not.toContain(card.id);

    await post(board, `/chi-tieu/bo/${card.id}/theo-doi`);
    const lineId = card.dong[0].id;
    await post(board, `/chi-tieu/bo/${card.id}/chot`, {}, 400); // chưa nhập giá trị tay
    await post(admin, `/chi-tieu/bo/${card.id}/dong/${lineId}/nhap-tay`, { giaTri: '9200', minhChung: '' }, 400);
    const entered = await post(admin, `/chi-tieu/bo/${card.id}/dong/${lineId}/nhap-tay`, { giaTri: '9200', minhChung: 'Sổ theo dõi hồ sơ tháng 10 (giả lập)' });
    expect(entered.dong[0]).toMatchObject({ giaTri: '9200', nguon: 'NHAP_TAY', diem: '10.0000' });
    const closed = await post(board, `/chi-tieu/bo/${card.id}/chot`);
    expect(closed.tongDiem).toBe('10.0000');
    // Người thuộc đơn vị không duyệt; người chốt không tự duyệt. Trả lại về đang theo dõi, bỏ điểm đã chụp.
    const returned = await post(board2, `/chi-tieu/bo/${card.id}/tra-lai`, { lyDo: 'Kiểm lại sổ (giả lập)' });
    expect(returned.trangThai).toBe('DANG_THEO_DOI');
    expect(returned.lyDoTraLai).toContain('giả lập');
    await post(board, `/chi-tieu/bo/${card.id}/chot`);
    await post(board, `/chi-tieu/bo/${card.id}/duyet`, {}, 403);
    expect((await post(board2, `/chi-tieu/bo/${card.id}/duyet`)).trangThai).toBe('DA_DUYET');
  });
});
