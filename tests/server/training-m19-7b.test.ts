// M19-7b (docs/52 mục 3.7, 4.7, 4.9; kiểm thử M19 số 16 — phần đào tạo, PL-54): khóa, kế hoạch năm, buổi, người học (nhân viên hoặc
// công nhân thầu phụ), xác nhận kết quả sinh chứng chỉ đúng hạn và cập nhật năng lực, thực chứng DAO_TAO, PL-54 đọc chứng chỉ vận hành
// từ hồ sơ, nhắc chứng chỉ của nhân sự chủ chốt đã nối hồ sơ. Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nhanSuConfigFrom } from '../../app/server/src/personnel/hr-config.js';
import { addMonths, planVersusActual, quarterOf, trainingCertificateExpiry, vnDay } from '../../app/server/src/personnel/training-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const iso = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : null);
const isoIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

describe('M19-7b: đào tạo (hàm thuần)', () => {
  it('kiểm thử M19 số 16: hạn chứng chỉ = ngày buổi (giờ Việt Nam) + số tháng hiệu lực; cuối tháng thì lấy ngày cuối tháng; không ghi số tháng là không hạn', () => {
    // 20:00 UTC ngày 14/03 là 03:00 ngày 15/03 giờ Việt Nam.
    expect(iso(vnDay(new Date('2034-03-14T20:00:00Z')))).toBe('2034-03-15');
    expect(iso(trainingCertificateExpiry(new Date('2034-03-14T20:00:00Z'), 24))).toBe('2036-03-15');
    expect(iso(addMonths(d('2034-01-31'), 1))).toBe('2034-02-28');
    expect(iso(addMonths(d('2036-01-31'), 1))).toBe('2036-02-29');
    expect(iso(addMonths(d('2034-11-30'), 3))).toBe('2035-02-28');
    expect(trainingCertificateExpiry(new Date('2034-03-14T02:00:00Z'), null)).toBeNull();
    expect(quarterOf(new Date('2034-03-31T18:00:00Z'))).toBe(2); // 01:00 ngày 01/04 giờ Việt Nam
    expect(nhanSuConfigFrom({}).loaiKhoaDaoTao.map((x) => x.ma)).toEqual(['NOI_BO', 'BEN_NGOAI', 'AN_TOAN_LAO_DONG', 'CHUYEN_MON', 'PHAN_MEM']);
  });

  it('kế hoạch năm – thực hiện theo quý: dòng hủy không tính dự kiến; thực hiện theo quý của ngày buổi; buổi ngoài kế hoạch đếm riêng; tiền số nguyên đồng', () => {
    const r = planVersusActual(
      [
        { id: 'a', plannedQuarter: 1, plannedCount: 10, plannedBudget: 20_000_000n, status: 'DA_DUYET' },
        { id: 'b', plannedQuarter: 2, plannedCount: 5, plannedBudget: 7_000_000n, status: 'DU_KIEN' },
        { id: 'c', plannedQuarter: 2, plannedCount: 99, plannedBudget: 99n, status: 'HUY' },
      ],
      [
        { planLineId: 'a', startAt: new Date('2034-02-10T01:00:00Z'), actualCost: 9_000_000n, presentCount: 6 },
        { planLineId: 'a', startAt: new Date('2034-04-02T01:00:00Z'), actualCost: 3_000_000n, presentCount: 3 },
        { planLineId: null, startAt: new Date('2034-05-02T01:00:00Z'), actualCost: 1_000_000n, presentCount: 2 },
      ],
    );
    expect(r.theoQuy[0]).toEqual({ quy: 1, soNguoiDuKien: 10, soNguoiDaHoc: 6, kinhPhiDuKien: '20000000', kinhPhiThucTe: '9000000' });
    expect(r.theoQuy[1]).toEqual({ quy: 2, soNguoiDuKien: 5, soNguoiDaHoc: 3, kinhPhiDuKien: '7000000', kinhPhiThucTe: '3000000' });
    expect(r.ngoaiKeHoach).toEqual({ soBuoi: 1, soNguoiDaHoc: 2, kinhPhiThucTe: '1000000' });
  });
});

describe.skipIf(!hasDatabase)('M19-7b: khóa, kế hoạch, buổi, người học, kết quả (PostgreSQL)', () => {
  let t: TestApp;
  let hr: TestUser; // phòng nhân sự: DAO_TAO_SUA, NANG_LUC_DANH_GIA toàn công ty
  let learnerUser: TestUser; // tài khoản của chính người học A (cũng là phòng nhân sự)
  let chief: TestUser; // chỉ huy trưởng của dự án P
  let otherChief: TestUser; // chỉ huy trưởng dự án khác
  let planner: TestUser;
  let equipmentDept: TestUser;
  let engineer: TestUser;
  let projectId = '';
  let otherProjectId = '';
  let compId = '';
  let courseId = '';
  let courseCode = '';
  let empA = '';
  let empB = '';
  let linkedWorker = '';
  let subWorker = '';
  let sessionId = '';
  let planId = '';
  const sessionStart = new Date(Date.now() - 3 * 86_400_000);
  const sessionEnd = new Date(sessionStart.getTime() + 4 * 3_600_000);

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập M19-7b');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập M19-7b');
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    learnerUser = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    otherChief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    planner = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]); // không có quyền nhân sự, đào tạo
    equipmentDept = await createUser(t.prisma, [{ role: 'PHONG_THIET_BI', projectId: null }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV7B'), name: 'Phòng giả lập M19-7b', type: 'PHONG', validFrom: d('2030-01-01') } })).id;
    empA = (await t.prisma.employee.create({ data: { code: uniq('NV7B'), fullName: 'Lái máy A giả lập', orgUnitId: unitId, userId: learnerUser.id, joinDate: d('2030-01-01') } })).id;
    empB = (await t.prisma.employee.create({ data: { code: uniq('NV7B'), fullName: 'Lái máy B giả lập', orgUnitId: unitId, joinDate: d('2030-01-01') } })).id;
    linkedWorker = (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Lái máy B giả lập', trade: 'Lái máy', kind: 'BIEN_CHE', employeeId: empB } })).id;
    subWorker = (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân thầu phụ giả lập', trade: 'Phụ', kind: 'THAU_PHU' } })).id;
    const code = uniq('NL7B').toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    compId = (await api(t.app, hr).post('/nang-luc', { ma: code, ten: 'Vận hành máy lu (giả lập)', nhom: 'CHUYEN_MON', soCap: 4 }).expect(201)).body.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('khóa đào tạo: chỉ DAO_TAO_SUA toàn công ty lập; loại khóa, loại chứng chỉ theo cấu hình; chứng chỉ vận hành phải ghi loại máy; không sinh chứng chỉ hành nghề', async () => {
    courseCode = uniq('KH7B').toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const body = { ma: courseCode, ten: 'Vận hành máy lu an toàn (giả lập)', loai: 'CHUYEN_MON', nangLuc: [{ nangLucId: compId, cap: 3 }], loaiChungChi: 'VAN_HANH_MAY', loaiMay: 'Máy lu', soThangHieuLuc: 24, thoiLuongGio: 16 };
    expect((await api(t.app, chief).post('/dao-tao/khoa', body)).status).toBe(403);
    const bad = await api(t.app, hr).post('/dao-tao/khoa', { ...body, loai: 'KHONG_CO', loaiMay: null, nangLuc: [{ nangLucId: compId, cap: 9 }] });
    expect(bad.status).toBe(400);
    expect(bad.body.chiTiet).toEqual(['Loại khóa "KHONG_CO" không có trong cấu hình.', 'Chứng chỉ vận hành máy phải ghi loại máy.', 'Năng lực 1: cấp đạt phải từ 1 đến 4.']);
    expect((await api(t.app, hr).post('/dao-tao/khoa', { ...body, loaiChungChi: 'HANH_NGHE_XD', loaiMay: null })).status).toBe(400);
    const created = await api(t.app, hr).post('/dao-tao/khoa', body);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({ ma: courseCode, loaiChungChi: 'VAN_HANH_MAY', loaiMay: 'Máy lu', soThangHieuLuc: 24, nangLuc: [{ nangLucId: compId, cap: 3 }] });
    courseId = created.body.id;
    expect((await api(t.app, hr).post('/dao-tao/khoa', body)).status).toBe(409);
    // Khóa đã dùng cấp 3 thì không giảm số cấp năng lực xuống dưới 3.
    expect((await api(t.app, hr).put(`/nang-luc/${compId}`, { ten: 'Vận hành máy lu (giả lập)', nhom: 'CHUYEN_MON', soCap: 2 })).status).toBe(409);
  });

  it('kế hoạch năm: lập theo khóa, quý, kinh phí số nguyên đồng; chỉ huy trưởng không xem, không lập', async () => {
    const year = vnDay(sessionStart).getUTCFullYear();
    const body = { nam: year, khoaId: courseId, nhanVienIds: [empA, empB], soNguoiDuKien: 4, quyDuKien: quarterOf(sessionStart), kinhPhiDuKien: '12000000', trangThai: 'DA_DUYET' };
    expect((await api(t.app, chief).post('/dao-tao/ke-hoach', body)).status).toBe(403);
    expect((await api(t.app, chief).get(`/dao-tao/ke-hoach?nam=${year}`)).status).toBe(403);
    const created = await api(t.app, hr).post('/dao-tao/ke-hoach', body);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({ nam: year, soNguoiDuKien: 4, kinhPhiDuKien: '12000000', trangThai: 'DA_DUYET', nhanVienIds: [empA, empB] });
    planId = created.body.id;
    expect((await api(t.app, hr).post('/dao-tao/ke-hoach', { ...body, kinhPhiDuKien: 1.5 })).status).toBe(400);
  });

  it('buổi tại dự án: chỉ huy trưởng dự án đó lập được, dự án khác không thấy; người học là nhân viên hoặc công nhân thầu phụ (không hồ sơ); công nhân đã nối hồ sơ ghi theo nhân viên', async () => {
    const body = { khoaId: courseId, keHoachId: planId, tu: sessionStart.toISOString(), den: sessionEnd.toISOString(), diaDiem: 'Lán trại công trường giả lập', duAnId: projectId, giangVien: 'Giảng viên giả lập', chiPhiThucTe: '5000000' };
    expect((await api(t.app, otherChief).post('/dao-tao/buoi', body)).status).toBe(403);
    expect((await api(t.app, chief).post('/dao-tao/buoi', { ...body, duAnId: null })).status).toBe(403);
    const created = await api(t.app, chief).post('/dao-tao/buoi', body);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    sessionId = created.body.id;
    expect(created.body).toMatchObject({ duAnId: projectId, chiPhiThucTe: '5000000', khoa: { ma: courseCode } });
    expect((await api(t.app, otherChief).get(`/dao-tao/buoi/${sessionId}`)).status).toBe(404);
    expect((await api(t.app, otherChief).get('/dao-tao/buoi')).body.some((s: { id: string }) => s.id === sessionId)).toBe(false);
    expect((await api(t.app, chief).get('/dao-tao/buoi')).body.some((s: { id: string }) => s.id === sessionId)).toBe(true);

    const added = await api(t.app, chief).post(`/dao-tao/buoi/${sessionId}/nguoi-hoc`, { nhanVienIds: [empA, empB], congNhanIds: [linkedWorker, subWorker] });
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    expect(added.body).toEqual({ daThem: 3, daCo: 0 }); // B qua công nhân đã nối = cùng một người
    const detail = (await api(t.app, chief).get(`/dao-tao/buoi/${sessionId}`).expect(200)).body;
    expect(detail.nguoiHoc).toHaveLength(3);
    expect(detail.nguoiHoc.find((x: { congNhanId: string | null }) => x.congNhanId === subWorker)).toMatchObject({ nhanVienId: null, hoTen: 'Công nhân thầu phụ giả lập', ketQua: 'CHUA_CO' });
    // Cơ sở dữ liệu giữ đúng một trong hai.
    await expect(t.prisma.trainingAttendance.create({ data: { sessionId, employeeId: empA, workerId: subWorker } })).rejects.toThrow();
    await expect(t.prisma.trainingAttendance.create({ data: { sessionId } })).rejects.toThrow();
  });

  it('kiểm thử M19 số 16: người xác nhận khác người học; vắng mặt không đạt; người đạt có hồ sơ sinh chứng chỉ đúng hạn và đánh giá năng lực có thực chứng DAO_TAO; công nhân thầu phụ (không hồ sơ nhân viên) nhận chứng chỉ theo công nhân từ M23-6, không có đánh giá năng lực', async () => {
    const detail = (await api(t.app, hr).get(`/dao-tao/buoi/${sessionId}`).expect(200)).body;
    const rowOf = (pred: (x: { nhanVienId: string | null; congNhanId: string | null }) => boolean) => detail.nguoiHoc.find(pred).id as string;
    const aRow = rowOf((x) => x.nhanVienId === empA);
    const bRow = rowOf((x) => x.nhanVienId === empB);
    const subRow = rowOf((x) => x.congNhanId === subWorker);
    // Người học A (cũng có quyền đào tạo) không tự xác nhận kết quả của mình.
    expect((await api(t.app, learnerUser).post(`/dao-tao/buoi/${sessionId}/ket-qua`, { ketQua: [{ nguoiHocId: aRow, coMat: true, ketQua: 'DAT' }] })).status).toBe(403);
    const absent = await api(t.app, chief).post(`/dao-tao/buoi/${sessionId}/ket-qua`, { ketQua: [{ nguoiHocId: aRow, coMat: false, ketQua: 'DAT' }] });
    expect(absent.status).toBe(400);
    expect(absent.body.chiTiet).toEqual(['Dòng 1: người vắng mặt không ghi đạt được.']);

    const ok = await api(t.app, chief).post(`/dao-tao/buoi/${sessionId}/ket-qua`, { ketQua: [
      { nguoiHocId: aRow, coMat: true, ketQua: 'DAT', diem: 85 },
      { nguoiHocId: bRow, coMat: true, ketQua: 'KHONG_DAT', diem: 40 },
      { nguoiHocId: subRow, coMat: true, ketQua: 'DAT' },
    ] });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const expectedExpiry = iso(addMonths(vnDay(sessionStart), 24));
    // M23-6 (docs/56 mục 3.6, 10): công nhân thầu phụ đạt cũng nhận chứng chỉ (chủ thể là công nhân), không có đánh giá năng lực.
    expect(ok.body).toMatchObject({ soChungChiSinhRa: 2, soDanhGiaSinhRa: 1, ngayBuoi: iso(vnDay(sessionStart)), hanChungChi: expectedExpiry });
    expect(ok.body.ghiChu).toEqual(['Công nhân không có hồ sơ nhân viên: chứng chỉ ghi theo công nhân, không có đánh giá năng lực.']);
    expect(await t.prisma.employeeCertificate.findFirst({ where: { workerId: subWorker }, select: { employeeId: true, source: true } })).toEqual({ employeeId: null, source: 'DAO_TAO' });

    const certs = (await api(t.app, hr).get(`/nhan-vien/${empA}/chung-chi`).expect(200)).body;
    expect(certs).toEqual([expect.objectContaining({ loai: 'VAN_HANH_MAY', loaiMay: 'Máy lu', nguon: 'DAO_TAO', ngayCap: iso(vnDay(sessionStart)), ngayHetHan: expectedExpiry, trangThai: 'CON_HAN' })]);
    expect((await api(t.app, hr).delete(`/chung-chi/${certs[0].id}`)).status).toBe(409); // sinh từ khóa thì không xóa tay
    expect((await api(t.app, hr).get(`/nhan-vien/${empB}/chung-chi`).expect(200)).body).toEqual([]);
    const levels = (await api(t.app, hr).get(`/nhan-vien/${empA}/nang-luc`).expect(200)).body;
    expect(levels.hienTai).toEqual([expect.objectContaining({ cap: 3, thucChung: [expect.objectContaining({ loai: 'DAO_TAO', maThamChieu: aRow })] })]);
    // Đã xác nhận đạt thì không sửa; người không đạt sửa lại được.
    expect((await api(t.app, chief).post(`/dao-tao/buoi/${sessionId}/ket-qua`, { ketQua: [{ nguoiHocId: aRow, coMat: true, ketQua: 'KHONG_DAT' }] })).status).toBe(400);
    expect((await api(t.app, hr).delete(`/dao-tao/nguoi-hoc/${aRow}`)).status).toBe(409);

    // Thực chứng DAO_TAO ở đánh giá tay: phải là người học đạt của đúng nhân viên.
    const body = { nangLucId: compId, cap: 4, ngay: isoIn(0) };
    expect((await api(t.app, hr).post(`/nhan-vien/${empA}/danh-gia`, { ...body, thucChung: [{ loai: 'DAO_TAO', maThamChieu: bRow }] })).body.chiTiet).toEqual(['Thực chứng 1: bản ghi không thuộc hồ sơ của nhân viên này.']);
    expect((await api(t.app, hr).post(`/nhan-vien/${empA}/danh-gia`, { ...body, thucChung: [{ loai: 'DAO_TAO', maThamChieu: aRow }] })).status).toBe(201);

    // Kế hoạch – thực hiện: 3 người có mặt, chi phí thực tế 5.000.000 đồng ở quý của buổi.
    const report = (await api(t.app, hr).get(`/dao-tao/ke-hoach/thuc-hien?nam=${vnDay(sessionStart).getUTCFullYear()}`).expect(200)).body;
    const line = report.theoDong.find((x: { id: string }) => x.id === planId);
    expect(line).toMatchObject({ soBuoi: 1, soNguoiDaHoc: 3, kinhPhiThucTe: '5000000', soNguoiDuKien: 4, kinhPhiDuKien: '12000000' });
    const q = report.theoQuy[quarterOf(sessionStart) - 1];
    expect(q.soNguoiDaHoc).toBeGreaterThanOrEqual(3);
  });

  it('khoảng thiếu kèm khóa đào tạo bồi dưỡng năng lực đó', async () => {
    const titleId = (await t.prisma.jobTitle.create({ data: { code: uniq('CD7B'), name: 'Lái máy giả lập M19-7b', group: 'KY_THUAT' } })).id;
    await t.prisma.employee.update({ where: { id: empB }, data: { jobTitleId: titleId } });
    await api(t.app, hr).put(`/chuc-danh/${titleId}/yeu-cau`, { yeuCau: [{ loai: 'NANG_LUC', nangLucId: compId, capToiThieu: 3 }] }).expect(200);
    const gaps = (await api(t.app, hr).get(`/nhan-vien/${empB}/khoang-thieu`).expect(200)).body;
    expect(gaps.thieu).toEqual([expect.objectContaining({ loai: 'NANG_LUC', khoaDaoTao: [{ id: courseId, ma: courseCode, ten: 'Vận hành máy lu an toàn (giả lập)', capDat: 3 }] })]);
  });

  it('PL-54: thẻ chấm công đọc chứng chỉ vận hành máy ở hồ sơ nhân viên của công nhân đã nối (chỉ cảnh báo, không CHAN)', async () => {
    const crew = await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ máy giả lập M19-7b', kind: 'CUA_368', costMode: 'THEO_CONG' } });
    const wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('HM'), name: 'Nền đường giả lập M19-7b', kind: 'TRU' } })).id;
    // A có chứng chỉ vận hành máy lu ở hồ sơ (sinh từ khóa); công nhân của A không ghi chứng chỉ ở Worker.
    const workerA = (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Lái máy A giả lập', trade: 'Lái máy', kind: 'BIEN_CHE', crewId: crew.id, employeeId: empA } })).id;
    // B chỉ có chứng chỉ vận hành máy lu ở hồ sơ đã hết hạn.
    await api(t.app, hr).post(`/nhan-vien/${empB}/chung-chi`, { loai: 'VAN_HANH_MAY', loaiMay: 'Máy lu', so: 'GIA-LAP-7B', ngayCap: isoIn(-800), ngayHetHan: isoIn(-30) }).expect(201);
    await t.prisma.worker.update({ where: { id: linkedWorker }, data: { crewId: crew.id } });
    const roller = (await api(t.app, equipmentDept).post('/may', { ma: uniq('MAY'), ten: 'Máy lu giả lập M19-7b', loaiMay: 'Máy lu', soHuu: 'CUA_368', cachDo: 'GIO_MAY', canKiemDinh: false }).expect(201)).body;
    const roller2 = (await api(t.app, equipmentDept).post('/may', { ma: uniq('MAY'), ten: 'Máy lu 2 giả lập M19-7b', loaiMay: 'Máy lu', soHuu: 'CUA_368', cachDo: 'GIO_MAY', canKiemDinh: false }).expect(201)).body;
    const ids = [workerA, linkedWorker];
    const sheet = await api(t.app, engineer).post(`/du-an/${projectId}/cham-cong`, {
      khoaDongBo: uniq('khoa-7b'), ngay: isoIn(-1), ca: 'CA_NGAY', toDoiId: crew.id,
      congNhan: ids.map((id) => ({ congNhanId: id, coMat: 'CO_MAT', phutThuong: 480 })),
      phanBo: ids.map((id) => ({ congNhanId: id, hangMucId: wbsId, phutThuong: 480 })),
      may: [{ mayId: roller.id, nguoiVanHanhId: workerA, hangMucId: wbsId, phutChay: 300 }, { mayId: roller2.id, nguoiVanHanhId: linkedWorker, hangMucId: wbsId, phutChay: 300 }],
    });
    expect(sheet.status, JSON.stringify(sheet.body)).toBe(201);
    const warnings = sheet.body.canhBao as string[];
    expect(warnings.some((w) => w.startsWith('Lái máy A giả lập'))).toBe(false);
    expect(warnings).toEqual(expect.arrayContaining([expect.stringMatching(/^Lái máy B giả lập vận hành máy .*: chứng chỉ vận hành loại máy "Máy lu" đã hết hạn từ ngày .* \(PL-54, chỉ cảnh báo\)\.$/)]));
    const sent = (await api(t.app, engineer).post(`/cham-cong/${sheet.body.id}/gui-duyet`).expect(201)).body;
    const pl54 = (sent.kiemTraPhapLy as { maQuyTac: string; ketQua: string }[]).filter((k) => k.maQuyTac === 'PL-54-CHUNG-CHI-VAN-HANH').map((k) => k.ketQua).sort();
    expect(pl54).toEqual(['CANH_BAO', 'DAT']);
  });

  it('nhắc chứng chỉ của nhân sự chủ chốt đã nối hồ sơ: theo chứng chỉ hành nghề ở hồ sơ, gửi chỉ huy trưởng của dự án; không nhắc theo cột cũ của dòng đã nối', async () => {
    const kp = await t.prisma.keyPersonnel.create({ data: { projectId, personName: 'Lái máy A giả lập', role: 'PHU_TRACH_KY_THUAT', employeeId: empA, certExpiry: d(isoIn(5)) } });
    const old = await t.prisma.keyPersonnel.create({ data: { projectId, personName: 'Người chưa nối hồ sơ giả lập', role: 'KHAC', certExpiry: d(isoIn(5)) } });
    await api(t.app, hr).post(`/nhan-vien/${empA}/chung-chi`, { loai: 'HANH_NGHE_XD', hang: 'II', so: 'GIA-LAP-HN-7B', ngayCap: isoIn(-300), ngayHetHan: isoIn(10) }).expect(201);
    const items = async (u: TestUser) => ((await api(t.app, u).get(`/nhac-han?loai=CHUNG_CHI&duAnId=${projectId}`).expect(200)).body.muc as { id: string; moTa: string; hetHan: string }[]);
    const forChief = await items(chief);
    const mine = forChief.filter((i) => i.id === kp.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.moTa).toMatch(/hạng II số GIA-LAP-HN-7B của Lái máy A giả lập \(nhân sự chủ chốt, theo hồ sơ nhân viên\)/);
    expect(String(mine[0]!.hetHan).slice(0, 10)).toBe(isoIn(10));
    expect(forChief.some((i) => i.id === old.id)).toBe(true); // dòng chưa nối vẫn nhắc như cũ
    // Kỹ thuật hiện trường của dự án không nhận nhắc theo hồ sơ; chỉ huy trưởng dự án khác cũng không.
    expect((await items(engineer)).some((i) => i.id === kp.id)).toBe(false);
    expect((await api(t.app, otherChief).get('/nhac-han?loai=CHUNG_CHI').expect(200)).body.muc.some((i: { id: string }) => i.id === kp.id)).toBe(false);
  });

  it('người không có quyền: tài khoản không liên quan không lập buổi, không xem kế hoạch', async () => {
    expect((await api(t.app, planner).get('/dao-tao/ke-hoach')).status).toBe(403);
    expect((await api(t.app, planner).get(`/dao-tao/buoi/${sessionId}`)).status).toBe(404);
    expect((await api(t.app, planner).get('/dao-tao/buoi')).body).toEqual([]);
    expect((await api(t.app, planner).get('/dao-tao/khoa')).status).toBe(200);
  });
});
