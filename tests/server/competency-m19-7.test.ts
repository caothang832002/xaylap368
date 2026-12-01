// M19-7 (docs/52 mục 3.6, 4.7; kiểm thử M19 số 16 — phần năng lực, chứng chỉ, khoảng thiếu, đánh giá; phần đào tạo là M19-7b): khung
// năng lực, yêu cầu theo chức danh, chứng chỉ nhân viên và nhắc hạn, đánh giá có thực chứng, khoảng thiếu, hàm đọc cho kho năng lực
// M17-1. Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assessmentProblems, certificateStatus, competencyGaps, currentLevels, gradeMeets, workGradeMeets, type RequirementLike } from '../../app/server/src/personnel/competency-calc.js';
import { employeeCapabilityFacts } from '../../app/server/src/personnel/competency-read.js';
import { nhanSuConfigFrom } from '../../app/server/src/personnel/hr-config.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const isoIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const req = (over: Partial<RequirementLike>): RequirementLike => ({ id: 'r', kind: 'NANG_LUC', competencyId: null, minLevel: null, certType: null, minGrade: null, minMonths: null, workTypeCode: null, workGrade: null, minCount: null, ...over });

describe('M19-7: năng lực, chứng chỉ, khoảng thiếu (hàm thuần, kiểm thử M19 số 16)', () => {
  it('trạng thái chứng chỉ: không hạn là còn hạn; trong số ngày báo trước là sắp hết; qua ngày hết hạn là hết hạn', () => {
    const at = d('2034-03-01');
    expect(certificateStatus(null, at, 60)).toBe('CON_HAN');
    expect(certificateStatus(d('2034-03-01'), at, 60)).toBe('SAP_HET_HAN');
    expect(certificateStatus(d('2034-04-30'), at, 60)).toBe('SAP_HET_HAN');
    expect(certificateStatus(d('2034-05-01'), at, 60)).toBe('CON_HAN');
    expect(certificateStatus(d('2034-02-28'), at, 60)).toBe('HET_HAN');
    // Hạng I cao nhất; cấp công trình đặc biệt cao nhất.
    expect([gradeMeets('I', 'II'), gradeMeets('II', 'II'), gradeMeets('III', 'II'), gradeMeets(null, 'III'), gradeMeets(null, null)]).toEqual([true, true, false, false, true]);
    expect([workGradeMeets('DAC_BIET', 'I'), workGradeMeets('II', 'I'), workGradeMeets(null, 'IV')]).toEqual([true, false, false]);
    // Cấu hình mặc định: báo trước 60 ngày, cấp 3 cần thực chứng; giá trị lạ về mặc định.
    expect(nhanSuConfigFrom({})).toMatchObject({ baoTruocHetHanChungChiNgay: 60, capCanThucChung: 3 });
    expect(nhanSuConfigFrom({ capCanThucChung: 0, baoTruocHetHanChungChiNgay: -1 })).toMatchObject({ baoTruocHetHanChungChiNgay: 60, capCanThucChung: 3 });
    expect(nhanSuConfigFrom({}).loaiChungChi.find((t) => t.ma === 'HANH_NGHE_XD')).toMatchObject({ hanhNghe: true });
  });

  it('khoảng thiếu tính đúng theo yêu cầu chức danh: năng lực, chứng chỉ còn hạn đủ hạng, kinh nghiệm, công trình đã xác nhận', () => {
    const at = d('2034-03-01');
    const reqs = [
      req({ id: 'nl', kind: 'NANG_LUC', competencyId: 'c1', competencyName: 'Quản lý thi công', minLevel: 3 }),
      req({ id: 'nl2', kind: 'NANG_LUC', competencyId: 'c2', minLevel: 2 }),
      req({ id: 'cc', kind: 'CHUNG_CHI', certType: 'HANH_NGHE_XD', minGrade: 'II' }),
      req({ id: 'at', kind: 'CHUNG_CHI', certType: 'AN_TOAN' }),
      req({ id: 'kn', kind: 'KINH_NGHIEM', minMonths: 60 }),
      req({ id: 'ct', kind: 'CONG_TRINH', workTypeCode: 'GT', workGrade: 'II', minCount: 2 }),
    ];
    const gaps = competencyGaps(reqs, {
      levels: new Map([['c1', 2], ['c2', 2]]),
      certificates: [{ certType: 'HANH_NGHE_XD', grade: 'III', expiryDate: null }, { certType: 'HANH_NGHE_XD', grade: 'I', expiryDate: d('2034-02-01') }, { certType: 'AN_TOAN', grade: null, expiryDate: d('2034-03-01') }],
      experienceMonths: 59,
      history: [{ workTypeCode: 'GT', grade: 'I', confirmed: true }, { workTypeCode: 'GT', grade: 'II', confirmed: false }, { workTypeCode: 'DD', grade: 'I', confirmed: true }],
    }, at);
    expect(gaps.map((g) => g.yeuCauId)).toEqual(['nl', 'cc', 'kn', 'ct']);
    expect(gaps[0]!.moTa).toBe('Năng lực "Quản lý thi công": cần cấp 3, hiện cấp 2.');
    expect(gaps[1]!.hienCo).toBe('hạng III');
    expect(gaps[3]!.hienCo).toBe('1 công trình đã xác nhận');
    // Đủ hết thì không còn dòng thiếu.
    expect(competencyGaps(reqs, {
      levels: new Map([['c1', 4], ['c2', 2]]),
      certificates: [{ certType: 'HANH_NGHE_XD', grade: 'II', expiryDate: d('2035-01-01') }, { certType: 'AN_TOAN', grade: null, expiryDate: null }],
      experienceMonths: 60,
      history: [{ workTypeCode: 'GT', grade: 'I', confirmed: true }, { workTypeCode: 'GT', grade: 'II', confirmed: true }],
    }, at)).toEqual([]);
  });

  it('đánh giá: cấp trong khung; từ ngưỡng cấu hình trở lên phải có thực chứng; cấp hiện tại là đánh giá mới nhất', () => {
    const comp = { levels: 4, name: 'Dự toán' };
    expect(assessmentProblems({ level: 2, evidenceCount: 0 }, comp, 3)).toEqual([]);
    expect(assessmentProblems({ level: 3, evidenceCount: 0 }, comp, 3)).toEqual(['Cấp 3 trở lên (từ cấp 3) phải có ít nhất một thực chứng.']);
    expect(assessmentProblems({ level: 3, evidenceCount: 1 }, comp, 3)).toEqual([]);
    expect(assessmentProblems({ level: 5, evidenceCount: 1 }, comp, 3)).toEqual(['Cấp đạt phải từ 1 đến 4 (khung của năng lực "Dự toán").']);
    const cur = currentLevels([
      { competencyId: 'a', level: 3, assessedOn: d('2034-01-01'), createdAt: d('2034-01-01') },
      { competencyId: 'a', level: 2, assessedOn: d('2034-02-01'), createdAt: d('2034-02-01') },
      { competencyId: 'a', level: 4, assessedOn: d('2034-02-01'), createdAt: d('2034-02-02') },
    ]);
    expect(cur.get('a')!.level).toBe(4);
  });
});

describe.skipIf(!hasDatabase)('M19-7: khung năng lực, chứng chỉ, đánh giá, khoảng thiếu (PostgreSQL)', () => {
  let t: TestApp;
  let hr: TestUser; // phòng nhân sự: cấu hình, hồ sơ, đánh giá
  let mgrUser: TestUser; // quản lý trực tiếp của E (không có quyền đánh giá toàn công ty)
  let selfUser: TestUser; // chính nhân viên E
  let planner: TestUser; // không có quyền đánh giá, không phải quản lý
  let unitId = '';
  let titleId = '';
  let empE = '';
  let empOther = '';
  let compId = '';
  let compCode = '';
  let certPractice = '';
  let certSafety = '';
  let otherCert = '';

  beforeAll(async () => {
    t = await createTestApp();
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    mgrUser = await createUser(t.prisma, [{ role: 'PHONG_KE_HOACH', projectId: null }]);
    selfUser = await createUser(t.prisma, [{ role: 'PHONG_KE_HOACH', projectId: null }]);
    planner = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV7'), name: 'Phòng giả lập M19-7', type: 'PHONG', validFrom: d('2030-01-01') } })).id;
    titleId = (await t.prisma.jobTitle.create({ data: { code: uniq('CD7'), name: 'Kỹ sư giả lập M19-7', group: 'KY_THUAT' } })).id;
    const mgr = await t.prisma.employee.create({ data: { code: uniq('NV7'), fullName: 'Quản lý giả lập M19-7', orgUnitId: unitId, userId: mgrUser.id, joinDate: d('2020-01-01') } });
    empE = (await t.prisma.employee.create({ data: { code: uniq('NV7'), fullName: 'Nhân viên giả lập M19-7', orgUnitId: unitId, userId: selfUser.id, managerId: mgr.id, jobTitleId: titleId, priorExperienceMonths: 0, joinDate: d(isoIn(-365 * 2)) } })).id;
    empOther = (await t.prisma.employee.create({ data: { code: uniq('NV7'), fullName: 'Nhân viên khác giả lập M19-7', orgUnitId: unitId, joinDate: d('2030-01-01') } })).id;
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('khung năng lực và yêu cầu chức danh: chỉ người cấu hình nhân sự sửa; cấp tối thiểu trong khung; loại chứng chỉ theo cấu hình', async () => {
    compCode = uniq('NL7').toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    expect((await api(t.app, planner).post('/nang-luc', { ma: compCode, ten: 'Quản lý thi công', nhom: 'CHUYEN_MON' })).status).toBe(403);
    const created = await api(t.app, hr).post('/nang-luc', { ma: compCode, ten: 'Quản lý thi công (giả lập)', nhom: 'CHUYEN_MON', soCap: 4, moTaCap: ['Biết', 'Làm được', 'Làm tốt', 'Hướng dẫn được'] });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    compId = created.body.id;
    expect((await api(t.app, hr).post('/nang-luc', { ma: compCode, ten: 'Trùng', nhom: 'KHAC' })).status).toBe(409);
    const bad = await api(t.app, hr).put(`/chuc-danh/${titleId}/yeu-cau`, { yeuCau: [{ loai: 'NANG_LUC', nangLucId: compId, capToiThieu: 5 }, { loai: 'CHUNG_CHI', loaiChungChi: 'AN_TOAN', hangToiThieu: 'II' }, { loai: 'CHUNG_CHI', loaiChungChi: 'KHONG_CO' }] });
    expect(bad.status).toBe(400);
    expect(bad.body.chiTiet).toHaveLength(3);
    const ok = await api(t.app, hr).put(`/chuc-danh/${titleId}/yeu-cau`, { yeuCau: [
      { loai: 'NANG_LUC', nangLucId: compId, capToiThieu: 3 },
      { loai: 'CHUNG_CHI', loaiChungChi: 'HANH_NGHE_XD', hangToiThieu: 'II' },
      { loai: 'CHUNG_CHI', loaiChungChi: 'AN_TOAN' },
      { loai: 'KINH_NGHIEM', soThangToiThieu: 60 },
      { loai: 'CONG_TRINH', loaiCongTrinh: 'GT', soCongTrinhToiThieu: 1 },
    ] });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.yeuCau.map((r: { loai: string }) => r.loai)).toEqual(['NANG_LUC', 'CHUNG_CHI', 'CHUNG_CHI', 'KINH_NGHIEM', 'CONG_TRINH']);
    // Đã có yêu cầu cấp 3 thì không giảm số cấp xuống dưới 3.
    expect((await api(t.app, hr).put(`/nang-luc/${compId}`, { ten: 'Quản lý thi công (giả lập)', nhom: 'CHUYEN_MON', soCap: 2 })).status).toBe(409);
  });

  it('chứng chỉ: kiểm loại, hạng chỉ cho chứng chỉ hành nghề, ngày hết hạn sau ngày cấp; trạng thái còn hạn, sắp hết, hết hạn; xem theo quyền', async () => {
    expect((await api(t.app, planner).post(`/nhan-vien/${empE}/chung-chi`, { loai: 'AN_TOAN' })).status).toBe(403);
    const bad = await api(t.app, hr).post(`/nhan-vien/${empE}/chung-chi`, { loai: 'AN_TOAN', hang: 'I', ngayCap: '2034-01-02', ngayHetHan: '2034-01-01' });
    expect(bad.status).toBe(400);
    expect(bad.body.chiTiet).toEqual(['Chỉ chứng chỉ hành nghề hoạt động xây dựng mới có hạng.', 'Ngày hết hạn không được trước ngày cấp.']);
    const practice = await api(t.app, hr).post(`/nhan-vien/${empE}/chung-chi`, { loai: 'HANH_NGHE_XD', linhVuc: 'Giám sát công trình giao thông', hang: 'II', so: 'GIA-LAP-0001', ngayCap: isoIn(-400), ngayHetHan: isoIn(30) });
    expect(practice.status, JSON.stringify(practice.body)).toBe(201);
    expect(practice.body).toMatchObject({ trangThai: 'SAP_HET_HAN', nguon: 'NHAP_TAY' });
    certPractice = practice.body.id;
    const safety = await api(t.app, hr).post(`/nhan-vien/${empE}/chung-chi`, { loai: 'AN_TOAN', so: 'GIA-LAP-0002', ngayCap: isoIn(-800), ngayHetHan: isoIn(-1) });
    expect(safety.body.trangThai).toBe('HET_HAN');
    certSafety = safety.body.id;
    otherCert = (await api(t.app, hr).post(`/nhan-vien/${empOther}/chung-chi`, { loai: 'TIN_HOC' })).body.id;
    // Chính nhân viên, quản lý trực tiếp xem được; người khác không thấy (không lộ có hồ sơ hay không).
    expect((await api(t.app, selfUser).get(`/nhan-vien/${empE}/chung-chi`)).body).toHaveLength(2);
    expect((await api(t.app, mgrUser).get(`/nhan-vien/${empE}/chung-chi`)).status).toBe(200);
    expect((await api(t.app, planner).get(`/nhan-vien/${empE}/chung-chi`)).status).toBe(404);
    // Nhắc NHAN_SU: phòng nhân sự, chính nhân viên thấy; người khác không.
    const find = async (u: TestUser) => ((await api(t.app, u).get('/nhac-han?loai=NHAN_SU').expect(200)).body.muc as { id: string; moTa: string; muc: { kind: string } }[]).filter((i) => i.id === certPractice || i.id === certSafety);
    const forHr = await find(hr);
    expect(forHr.find((i) => i.id === certPractice)).toMatchObject({ muc: { kind: 'MOC' } });
    expect(forHr.find((i) => i.id === certSafety)?.moTa).toMatch(/đã hết hạn ngày/);
    expect(await find(selfUser)).toHaveLength(2);
    expect(await find(mgrUser)).toHaveLength(2);
    expect(await find(planner)).toHaveLength(0);
  });

  it('kiểm thử M19 số 16: người đánh giá không tự đánh giá; từ cấp 3 không có thực chứng thì không lưu được; thực chứng phải của đúng nhân viên; quản lý trực tiếp đánh giá được', async () => {
    const body = { nangLucId: compId, cap: 3, ngay: isoIn(-1), thucChung: [] as unknown[] };
    expect((await api(t.app, planner).post(`/nhan-vien/${empE}/danh-gia`, body)).status).toBe(403);
    const selfEmp = await t.prisma.employee.create({ data: { code: uniq('NV7'), fullName: 'Nhân viên phòng nhân sự giả lập', orgUnitId: unitId, userId: hr.id } });
    expect((await api(t.app, hr).post(`/nhan-vien/${selfEmp.id}/danh-gia`, { ...body, cap: 1 })).status).toBe(403);
    const noEvidence = await api(t.app, mgrUser).post(`/nhan-vien/${empE}/danh-gia`, body);
    expect(noEvidence.status).toBe(400);
    expect(noEvidence.body.chiTiet).toEqual(['Cấp 3 trở lên (từ cấp 3) phải có ít nhất một thực chứng.']);
    const wrongOwner = await api(t.app, mgrUser).post(`/nhan-vien/${empE}/danh-gia`, { ...body, thucChung: [{ loai: 'CHUNG_CHI', maThamChieu: otherCert }] });
    expect(wrongOwner.status).toBe(400);
    expect(wrongOwner.body.chiTiet).toEqual(['Thực chứng 1: bản ghi không thuộc hồ sơ của nhân viên này.']);
    const ok = await api(t.app, mgrUser).post(`/nhan-vien/${empE}/danh-gia`, { ...body, thucChung: [{ loai: 'CHUNG_CHI', maThamChieu: certPractice }, { loai: 'GHI_CHU', ghiChu: 'Chỉ huy thi công mố cầu giả lập' }] });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body).toMatchObject({ cap: 3, soThucChung: 2 });
    // Cấp thấp hơn ngưỡng không cần thực chứng.
    expect((await api(t.app, hr).post(`/nhan-vien/${empE}/danh-gia`, { ...body, cap: 2, ngay: isoIn(-10) })).status).toBe(201);
    const levels = (await api(t.app, selfUser).get(`/nhan-vien/${empE}/nang-luc`)).body;
    expect(levels.hienTai).toEqual([expect.objectContaining({ cap: 3, thucChung: expect.arrayContaining([expect.objectContaining({ loai: 'CHUNG_CHI', maThamChieu: certPractice })]) })]);
    expect(levels.lichSu).toHaveLength(2);
    // Chứng chỉ đang là thực chứng không xóa được.
    expect((await api(t.app, hr).delete(`/chung-chi/${certPractice}`)).status).toBe(409);
  });

  it('khoảng thiếu của nhân viên và bảng thiếu theo đơn vị; hàm đọc cho kho năng lực M17-1 chỉ có chứng chỉ còn hạn, công trình đã xác nhận', async () => {
    await t.prisma.employeeProjectHistory.create({ data: { employeeId: empE, projectName: 'Cầu giả lập (chưa xác nhận)', workTypeCode: 'GT', fromDate: d('2028-01-01'), toDate: d('2029-01-01'), source: 'NHAP_TAY' } });
    const gaps = (await api(t.app, selfUser).get(`/nhan-vien/${empE}/khoang-thieu`)).body;
    expect(gaps.soYeuCau).toBe(5);
    // Năng lực đã đạt cấp 3; chứng chỉ hành nghề hạng II còn hạn → đủ. Thiếu: an toàn đã hết hạn, kinh nghiệm < 60 tháng, công trình chưa xác nhận.
    expect(gaps.thieu.map((g: { loai: string }) => g.loai)).toEqual(['CHUNG_CHI', 'KINH_NGHIEM', 'CONG_TRINH']);
    expect(gaps.thieu[0].hienCo).toBe('đã hết hạn');
    expect((await api(t.app, planner).get(`/nang-luc/khoang-thieu?donViId=${unitId}`)).status).toBe(403);
    const table = (await api(t.app, hr).get(`/nang-luc/khoang-thieu?donViId=${unitId}`)).body;
    expect(table.soNguoi).toBe(1);
    expect(table.nguoi[0]).toMatchObject({ nhanVienId: empE });
    expect(table.theoYeuCau).toHaveLength(3);

    const [facts] = await employeeCapabilityFacts(t.prisma, [empE], new Date());
    expect(facts).toMatchObject({ nhanVienId: empE, hoTen: 'Nhân viên giả lập M19-7', chucDanh: { ten: 'Kỹ sư giả lập M19-7' }, congTrinhDaLam: [] });
    expect(facts!.chungChiConHan.map((c) => c.loai)).toEqual(['HANH_NGHE_XD']);
    expect(Object.keys(facts!)).not.toContain('luong');
  });
});
