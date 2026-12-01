// M19-7c (docs/52 mục 3.7, 4.7, 4.9): kho hồ sơ năng lực dự thầu M17-1 đọc nhân sự chủ chốt đã nối hồ sơ từ M19 (employeeCapabilityFacts),
// tệp của buổi đào tạo (tài liệu, danh sách ký), sửa – hủy – xóa dòng kế hoạch đã có buổi, gợi ý người học từ đối tượng của dòng kế hoạch.
// Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { vnDay } from '../../app/server/src/personnel/training-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const PDF = Buffer.from('%PDF-1.4\n% tai lieu dao tao gia lap\n');
const binary = (res: NodeJS.ReadableStream, cb: (err: Error | null, body: unknown) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe.skipIf(!hasDatabase)('M19-7c: năng lực dự thầu đọc từ M19, tệp buổi, kế hoạch có buổi, gợi ý người học (PostgreSQL)', () => {
  let t: TestApp;
  let hr: TestUser;
  let planning: TestUser;
  let chief: TestUser;
  let otherChief: TestUser;
  let projectId = '';
  let unitId = '';
  let childUnitId = '';
  let titleId = '';
  let empA = '';
  let empB = '';
  let empC = '';
  let empGone = '';
  let courseId = '';
  let planId = '';
  let sessionId = '';
  const sessionStart = new Date(Date.now() - 2 * 86_400_000);
  const year = vnDay(sessionStart).getUTCFullYear();

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập M19-7c');
    const otherProject = await createProject(t.prisma, 'Dự án khác giả lập M19-7c');
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    planning = await createUser(t.prisma, [{ role: 'PHONG_KE_HOACH', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    otherChief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProject }]);
    unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV7C'), name: 'Phòng giả lập M19-7c', type: 'PHONG', validFrom: d('2030-01-01') } })).id;
    childUnitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV7C'), name: 'Tổ giả lập M19-7c', type: 'PHONG', parentId: unitId, validFrom: d('2030-01-01') } })).id;
    const otherUnit = (await t.prisma.orgUnit.create({ data: { code: uniq('DV7C'), name: 'Phòng khác giả lập M19-7c', type: 'PHONG', validFrom: d('2030-01-01') } })).id;
    titleId = (await t.prisma.jobTitle.create({ data: { code: uniq('CD7C'), name: 'Kỹ sư giả lập M19-7c', group: 'KY_THUAT' } })).id;
    const emp = async (name: string, orgUnitId: string, extra: object = {}) =>
      (await t.prisma.employee.create({ data: { code: uniq('NV7C'), fullName: name, orgUnitId, joinDate: d('2030-01-01'), ...extra } })).id;
    empA = await emp('Kỹ sư A giả lập', unitId, { jobTitleId: titleId, education: 'DAI_HOC', major: 'Cầu đường', priorExperienceMonths: 60 });
    empB = await emp('Kỹ sư B giả lập', childUnitId, { jobTitleId: titleId });
    empC = await emp('Nhân viên C giả lập', otherUnit, { jobTitleId: titleId }); // cùng chức danh, khác đơn vị
    empGone = await emp('Kỹ sư đã nghỉ giả lập', unitId, { jobTitleId: titleId, status: 'DA_NGHI' });
    courseId = (await api(t.app, hr).post('/dao-tao/khoa', { ma: uniq('KH7C').toUpperCase().replace(/[^A-Z0-9_]/g, '_'), ten: 'Khóa giả lập M19-7c', loai: 'NOI_BO' }).expect(201)).body.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M19-7c (docs/52 mục 4.7): kho năng lực đọc nhân sự chủ chốt đã nối hồ sơ từ M19 — chứng chỉ hành nghề ở hồ sơ, công trình đã xác nhận; dòng chưa nối giữ KeyPersonnel', async () => {
    // Dòng đã nối: cột chữ cũ ghi chứng chỉ hết hạn — phải bị bỏ qua, đọc chứng chỉ hành nghề ở hồ sơ.
    await t.prisma.keyPersonnel.create({ data: { projectId, personName: 'Tên cũ ghi tay giả lập', role: 'CHI_HUY_TRUONG', certField: 'Cũ', certGrade: 'III', certExpiry: d('2020-01-01'), employeeId: empA } });
    await t.prisma.employeeCertificate.create({ data: { employeeId: empA, certType: 'HANH_NGHE_XD', field: 'Giám sát cầu đường', grade: 'II', number: 'CC-GIA-LAP-7C', expiryDate: d('2099-12-31') } });
    await t.prisma.employeeProjectHistory.create({ data: { employeeId: empA, projectName: 'Cầu giả lập đã xác nhận', fromDate: d('2031-01-01'), source: 'NHAP_TAY', confirmedAt: new Date() } });
    await t.prisma.employeeProjectHistory.create({ data: { employeeId: empA, projectName: 'Công trình chưa xác nhận giả lập', fromDate: d('2032-01-01'), source: 'NHAP_TAY' } });
    const unlinkedName = uniq('Người chưa nối giả lập');
    await t.prisma.keyPersonnel.create({ data: { projectId, personName: unlinkedName, role: 'PHU_TRACH_KY_THUAT', certField: 'Giám sát', certGrade: 'III', certExpiry: d('2099-01-01') } });

    const res = await api(t.app, planning).get('/nang-luc/nhan-su');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const linked = res.body.find((p: { nhanVienId: string | null }) => p.nhanVienId === empA);
    expect(linked).toMatchObject({ ten: 'Kỹ sư A giả lập', vaiTro: ['CHI_HUY_TRUONG'], soDuAn: 1, linhVuc: 'Giám sát cầu đường', hang: 'II', hetHan: '2099-12-31', coChungChi: true, conHan: true });
    expect(linked.hoSo).toMatchObject({ chucDanh: { ten: 'Kỹ sư giả lập M19-7c' }, trinhDo: 'DAI_HOC', chuyenNganh: 'Cầu đường' });
    expect(linked.hoSo.kinhNghiemThang).toBeGreaterThanOrEqual(60);
    expect(linked.hoSo.congTrinhDaLam.map((c: { tenCongTrinh: string }) => c.tenCongTrinh)).toEqual(['Cầu giả lập đã xác nhận']);
    // Không đọc dữ liệu riêng tư, không đọc lương.
    expect(JSON.stringify(linked)).not.toMatch(/luong|salary|cccd|private/i);
    // Tên ghi tay cũ của dòng đã nối không còn xuất hiện.
    expect(res.body.some((p: { ten: string }) => p.ten === 'Tên cũ ghi tay giả lập')).toBe(false);
    const unlinked = res.body.find((p: { ten: string }) => p.ten === unlinkedName);
    expect(unlinked).toMatchObject({ nhanVienId: null, hoSo: null, linhVuc: 'Giám sát', hang: 'III', hetHan: '2099-01-01' });

    // Lọc theo ngày đóng thầu: chứng chỉ ở hồ sơ hết hạn trước ngày đóng thầu → "cần thay".
    await t.prisma.employeeCertificate.updateMany({ where: { employeeId: empA }, data: { expiryDate: d('2035-01-01') } });
    const filtered = await api(t.app, planning).get('/nang-luc/loc?ngayLoc=2034-06-01&ngayDongThau=2035-06-01');
    expect(filtered.status, JSON.stringify(filtered.body)).toBe(200);
    expect(filtered.body.nhanSu.canThay.find((p: { nhanVienId: string | null }) => p.nhanVienId === empA)).toMatchObject({ hetHan: '2035-01-01', conHan: false });
  });

  it('M19-7c (docs/52 mục 3.7): sửa, hủy, xóa dòng kế hoạch — đã có buổi thì không đổi khóa, năm, không xóa (chuyển Hủy); chưa có buổi thì xóa được', async () => {
    const body = { nam: year, khoaId: courseId, chucDanhId: titleId, donViId: unitId, nhanVienIds: [empC], soNguoiDuKien: 5, quyDuKien: 1 + Math.floor(vnDay(sessionStart).getUTCMonth() / 3), kinhPhiDuKien: '5000000', trangThai: 'DA_DUYET' };
    planId = (await api(t.app, hr).post('/dao-tao/ke-hoach', body).expect(201)).body.id;
    const spare = (await api(t.app, hr).post('/dao-tao/ke-hoach', { ...body, nhanVienIds: [] }).expect(201)).body.id;
    const session = await api(t.app, hr).post('/dao-tao/buoi', { khoaId: courseId, keHoachId: planId, tu: sessionStart.toISOString(), den: new Date(sessionStart.getTime() + 3_600_000).toISOString(), duAnId: projectId, chiPhiThucTe: '1000000' });
    expect(session.status, JSON.stringify(session.body)).toBe(201);
    sessionId = session.body.id;

    const otherCourse = (await api(t.app, hr).post('/dao-tao/khoa', { ma: uniq('KH7C').toUpperCase().replace(/[^A-Z0-9_]/g, '_'), ten: 'Khóa khác giả lập', loai: 'NOI_BO' }).expect(201)).body.id;
    expect((await api(t.app, hr).put(`/dao-tao/ke-hoach/${planId}`, { ...body, khoaId: otherCourse })).status).toBe(409);
    expect((await api(t.app, hr).put(`/dao-tao/ke-hoach/${planId}`, { ...body, nam: year + 1 })).status).toBe(409);
    const edited = await api(t.app, hr).put(`/dao-tao/ke-hoach/${planId}`, { ...body, soNguoiDuKien: 8, kinhPhiDuKien: '6000000' });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect(edited.body).toMatchObject({ soNguoiDuKien: 8, kinhPhiDuKien: '6000000' });
    // Xóa: đã có buổi thì từ chối; chỉ huy trưởng không có quyền toàn công ty.
    expect((await api(t.app, chief).delete(`/dao-tao/ke-hoach/${spare}`)).status).toBe(403);
    const refused = await api(t.app, hr).delete(`/dao-tao/ke-hoach/${planId}`);
    expect(refused.status).toBe(409);
    expect(refused.body.message).toContain('Hủy');
    expect((await api(t.app, hr).delete(`/dao-tao/ke-hoach/${spare}`)).status).toBe(200);
    expect(await t.prisma.trainingPlanLine.findUnique({ where: { id: spare } })).toBeNull();
    // Hủy dòng đã có buổi: được; buổi cũ vẫn tính thực hiện của dòng.
    const cancelled = await api(t.app, hr).put(`/dao-tao/ke-hoach/${planId}`, { ...body, soNguoiDuKien: 8, kinhPhiDuKien: '6000000', trangThai: 'HUY' });
    expect(cancelled.status).toBe(200);
    const report = await api(t.app, hr).get(`/dao-tao/ke-hoach/thuc-hien?nam=${year}`);
    expect(report.body.theoDong.find((l: { id: string }) => l.id === planId)).toMatchObject({ trangThai: 'HUY', soBuoi: 1, kinhPhiThucTe: '1000000' });
    // Dòng đã hủy không nhận buổi mới.
    expect((await api(t.app, hr).post('/dao-tao/buoi', { khoaId: courseId, keHoachId: planId, tu: sessionStart.toISOString(), den: sessionStart.toISOString() })).status).toBe(400);
  });

  it('M19-7c (docs/52 mục 3.7): gợi ý người học từ đối tượng của dòng kế hoạch — danh sách người cộng chức danh trong đơn vị (gồm đơn vị con), bỏ người đã nghỉ', async () => {
    expect((await api(t.app, otherChief).get(`/dao-tao/buoi/${sessionId}/goi-y-nguoi-hoc`)).status).toBe(404);
    await api(t.app, chief).post(`/dao-tao/buoi/${sessionId}/nguoi-hoc`, { nhanVienIds: [empA] }).expect(201);
    const res = await api(t.app, chief).get(`/dao-tao/buoi/${sessionId}/goi-y-nguoi-hoc`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const byId = new Map(res.body.nguoiHoc.map((p: { nhanVienId: string }) => [p.nhanVienId, p]));
    expect([...byId.keys()].sort()).toEqual([empA, empB, empC].sort());
    expect(byId.has(empGone)).toBe(false);
    expect(byId.get(empA)).toMatchObject({ daCoTrongBuoi: true, theo: ['CHUC_DANH', 'DON_VI'] });
    expect(byId.get(empB)).toMatchObject({ daCoTrongBuoi: false, theo: ['CHUC_DANH', 'DON_VI'] });
    expect(byId.get(empC)).toMatchObject({ daCoTrongBuoi: false, theo: ['DANH_SACH', 'CHUC_DANH'] });
    // Buổi không gắn kế hoạch: không có gợi ý.
    const loose = (await api(t.app, hr).post('/dao-tao/buoi', { khoaId: courseId, tu: sessionStart.toISOString(), den: sessionStart.toISOString() }).expect(201)).body.id;
    expect((await api(t.app, hr).get(`/dao-tao/buoi/${loose}/goi-y-nguoi-hoc`)).body).toMatchObject({ keHoachId: null, nguoiHoc: [] });
  });

  it('M19-7c (docs/52 mục 3.7): tệp của buổi — kiểm loại tệp, chỉ người xem được buổi tải được, đường /tep chung không có; danh sách ký đã có kết quả thì không gỡ', async () => {
    expect((await api(t.app, otherChief).upload(`/dao-tao/buoi/${sessionId}/tep`, PDF, 'tai-lieu.pdf', { nhom: 'TAI_LIEU' })).status).toBe(404);
    expect((await api(t.app, chief).upload(`/dao-tao/buoi/${sessionId}/tep`, Buffer.from('MZ gia lap'), 'chay.exe', { nhom: 'TAI_LIEU' })).status).toBe(400);
    expect((await api(t.app, chief).upload(`/dao-tao/buoi/${sessionId}/tep`, Buffer.from('khong phai pdf'), 'gia.pdf', { nhom: 'TAI_LIEU' })).status).toBe(400);
    expect((await api(t.app, chief).upload(`/dao-tao/buoi/${sessionId}/tep`, PDF, 'x.pdf', { nhom: 'KHAC' })).status).toBe(400);
    const doc = await api(t.app, chief).upload(`/dao-tao/buoi/${sessionId}/tep`, PDF, 'Tài liệu khóa.pdf', { nhom: 'TAI_LIEU' });
    expect(doc.status, JSON.stringify(doc.body)).toBe(201);
    expect(doc.body).toMatchObject({ nhom: 'TAI_LIEU', tenTep: 'Tài liệu khóa.pdf', loai: 'application/pdf', kichThuoc: PDF.length });
    const sign = (await api(t.app, hr).upload(`/dao-tao/buoi/${sessionId}/tep`, PDF, 'danh-sach-ky.pdf', { nhom: 'DANH_SACH_KY' }).expect(201)).body;

    const detail = await api(t.app, hr).get(`/dao-tao/buoi/${sessionId}`);
    expect(detail.body.tep.map((f: { nhom: string }) => f.nhom)).toEqual(['TAI_LIEU', 'DANH_SACH_KY']);
    const got = await api(t.app, chief).get(`/dao-tao/buoi/${sessionId}/tep/${doc.body.id}`).buffer(true).parse(binary as never);
    expect(got.status).toBe(200);
    expect(Buffer.from(got.body).equals(PDF)).toBe(true);
    expect((await api(t.app, otherChief).get(`/dao-tao/buoi/${sessionId}/tep/${doc.body.id}`)).status).toBe(404);
    expect((await api(t.app, chief).get(`/tep/${doc.body.id}`)).status).toBe(404);

    // Xác nhận kết quả rồi thì danh sách ký là căn cứ: không gỡ; tài liệu vẫn gỡ được.
    const learners = (await api(t.app, hr).get(`/dao-tao/buoi/${sessionId}`)).body.nguoiHoc;
    await api(t.app, chief).post(`/dao-tao/buoi/${sessionId}/ket-qua`, { ketQua: [{ nguoiHocId: learners[0].id, coMat: true, ketQua: 'DAT' }] }).expect(201);
    expect((await api(t.app, hr).delete(`/dao-tao/buoi/${sessionId}/tep/${sign.id}`)).status).toBe(409);
    expect((await api(t.app, chief).delete(`/dao-tao/buoi/${sessionId}/tep/${doc.body.id}`)).status).toBe(200);
    expect((await api(t.app, hr).get(`/dao-tao/buoi/${sessionId}`)).body.tep.map((f: { id: string }) => f.id)).toEqual([sign.id]);
  });
});
