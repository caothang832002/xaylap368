// M23-6b (docs/56 mục 3.6, 3.7, 4.6, 10; kiểm thử M23 số 7, 11): phần còn lại của huấn luyện và thẻ. Dữ liệu giả lập.
// - Khóa "phổ biến nội quy công trường" tự tạo theo dự án; buổi họp đầu ca có cờ phổ biến nội quy sinh TrainingAttendance (gửi lại không trùng).
// - Nhắc AN_TOAN: thẻ, chứng chỉ an toàn sắp hết hạn (trước anToan.soNgayBaoTruocTheHetHan) của người đang được điều động; đến chu kỳ huấn
//   luyện lại; tham số trống thì không nhắc (số 7). Người đến chu kỳ vào gợi ý kế hoạch đào tạo năm M19.
// - Chứng chỉ vận hành máy của công nhân ở bảng chứng chỉ chung (PL-54, PL-67 đọc một nguồn; Worker không còn cột certificates).
// - Cảnh báo trên thẻ chấm công khi máy có phiếu kiểm tra trước ca không đạt (không chặn).
// - Bản quét thẻ (Attachment): chỉ đọc qua an-toan/chung-chi/:id/anh-the, đường dẫn /tep chung không trả (PL-17).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { Prisma } from '../../app/server/src/generated/prisma/client.js';
import { DEFAULT_SAFETY_CONFIG } from '../../app/server/src/safety/safety-config.js';
import { briefingStart, SITE_INDUCTION_KIND } from '../../app/server/src/safety/safety-induction.js';
import { safetyReminders } from '../../app/server/src/safety/safety-reminders.js';
import { expiringCertificates, retrainDueDate } from '../../app/server/src/safety/safety-training-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const vnToday = () => new Date(`${new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)}T00:00:00.000Z`);
const plusDays = (base: Date, n: number) => new Date(base.getTime() + n * 86_400_000);
const PDF = Buffer.from('%PDF-1.4\n% ban quet the an toan gia lap\n');

describe('M23-6b: hàm thuần', () => {
  it('TC M23 số 7 — chỉ nhắc loại an toàn; lấy chứng chỉ hạn xa nhất; có bản không hạn thì không nhắc', () => {
    const today = d('2026-12-04');
    const certs = [
      { certType: 'AN_TOAN', issueDate: d('2025-01-01'), expiryDate: d('2026-12-10') },
      { certType: 'AN_TOAN', issueDate: d('2024-01-01'), expiryDate: d('2025-12-31') },
      { certType: 'TREN_CAO', issueDate: d('2025-01-01'), expiryDate: d('2027-06-01') },
      { certType: 'TIN_HOC', issueDate: d('2025-01-01'), expiryDate: d('2026-12-05') },
      { certType: 'DIEN', issueDate: null, expiryDate: d('2026-11-01') },
      { certType: 'DIEN', issueDate: null, expiryDate: null },
    ];
    const types = new Set(['AN_TOAN', 'TREN_CAO', 'DIEN']);
    expect(expiringCertificates(certs, types, today, 30)).toEqual([{ loai: 'AN_TOAN', hetHan: d('2026-12-10'), conNgay: 6 }]);
    expect(expiringCertificates(certs, new Set(), today, 30)).toEqual([]); // tham số trống: không nhắc
    // Đã hết hạn: conNgay âm.
    expect(expiringCertificates([{ certType: 'AN_TOAN', issueDate: null, expiryDate: d('2026-11-30') }], types, today, 30)).toEqual([{ loai: 'AN_TOAN', hetHan: d('2026-11-30'), conNgay: -4 }]);
  });

  it('chu kỳ huấn luyện lại và giờ bắt đầu buổi đào tạo sinh từ buổi họp', () => {
    expect(retrainDueDate(d('2025-10-15'), 12)).toEqual(d('2026-10-15'));
    expect(retrainDueDate(d('2025-10-15'), null)).toBeNull();
    expect(retrainDueDate(null, 12)).toBeNull();
    expect(briefingStart(d('2026-12-01'), '06:30').toISOString()).toBe('2026-11-30T23:30:00.000Z');
    expect(briefingStart(d('2026-12-01'), null).toISOString()).toBe('2026-12-01T00:00:00.000Z'); // mặc định 07:00 giờ Việt Nam
  });

  it('docs/56 mục 10 — Worker không còn cột chứng chỉ riêng (một nguồn: EmployeeCertificate)', () => {
    expect(Object.keys(Prisma.WorkerScalarFieldEnum)).not.toContain('certificates');
    expect(Object.keys(Prisma.TrainingSessionScalarFieldEnum)).toContain('safetyBriefingId');
  });
});

describe.skipIf(!hasDatabase)('M23-6b: phổ biến nội quy, nhắc thẻ, chứng chỉ máy, bản quét thẻ (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let officer: TestUser; // cán bộ an toàn dự án: HUAN_LUYEN_AT_SUA
  let foreman: TestUser; // đội trưởng: lập họp đầu ca
  let engineer: TestUser; // kỹ thuật hiện trường: lập thẻ chấm công
  let accountant: TestUser; // xem an toàn, không sửa
  let outsider: TestUser; // dự án khác
  let trade: string;
  let topicId: string;

  const call = async (method: 'get' | 'post' | 'put' | 'patch', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url} ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const newWorker = async (fullName: string, extra: object = {}) => (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName, trade, kind: 'THAU_PHU', ...extra } })).id;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (M23-6b)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (M23-6b)');
    officer = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId }]);
    foreman = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId: otherProjectId }]);
    trade = uniq('NGHE-M236B');
    topicId = (await t.prisma.safetyTopic.create({ data: { code: uniq('CD'), title: 'Nội quy công trường (giả lập)', content: 'Lối đi, khu vực cấm, báo sự cố.' } })).id;
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('TC M23 số 11 — buổi họp có cờ phổ biến nội quy: khóa của dự án tự tạo, người dự có TrainingAttendance; gửi lại không sinh trùng; buổi không cờ thì không sinh', async () => {
    const newcomer = await newWorker('Người mới giả lập M23-6b');
    const empty = await call('get', officer, `/du-an/${projectId}/an-toan/khoa-pho-bien-noi-quy`, undefined, 200);
    expect(empty).toEqual({ khoa: null, soBuoi: 0, soNguoiDaPhoBien: 0 });

    // Buổi không cờ: không sinh buổi đào tạo.
    await call('post', foreman, `/du-an/${projectId}/an-toan/hop-dau-ca`, { khoaDongBo: uniq('khoa'), ngay: '2026-12-01', ca: 'CA_NGAY', chuDeIds: [topicId], thoiLuongPhut: 15, ghiLuon: true, nguoiDu: [{ congNhanId: newcomer }] }, 201);
    expect(await t.prisma.trainingCourse.count({ where: { projectId } })).toBe(0);

    const body = { khoaDongBo: uniq('khoa'), ngay: '2026-12-02', ca: 'CA_NGAY', chuDeIds: [topicId], gioBatDau: '06:45', thoiLuongPhut: 20, coPhoBienNoiQuy: true, ghiLuon: true, nguoiDu: [{ congNhanId: newcomer }, { khach: { hoTen: 'Khách giả lập', donVi: 'Tư vấn' } }] };
    const b = await call('post', foreman, `/du-an/${projectId}/an-toan/hop-dau-ca`, body, 201);
    await call('post', foreman, `/du-an/${projectId}/an-toan/hop-dau-ca`, body, 201); // gửi lại cùng khóa đồng bộ
    const course = await t.prisma.trainingCourse.findUniqueOrThrow({ where: { projectId } });
    expect(course.kind).toBe(SITE_INDUCTION_KIND);
    const sessions = await t.prisma.trainingSession.findMany({ where: { courseId: course.id }, include: { attendances: true } });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ projectId, safetyBriefingId: b.id, startAt: new Date('2026-12-01T23:45:00.000Z') });
    // Chỉ công nhân, nhân viên có dòng đào tạo; khách thì không.
    expect(sessions[0]!.attendances.map((a) => [a.workerId, a.present, a.result])).toEqual([[newcomer, true, 'DAT']]);

    const info = await call('get', accountant, `/du-an/${projectId}/an-toan/khoa-pho-bien-noi-quy`, undefined, 200);
    expect(info).toMatchObject({ khoa: { id: course.id, loai: SITE_INDUCTION_KIND }, soBuoi: 1, soNguoiDaPhoBien: 1 });
    // Tạo lại: trả khóa đã có. Người không có quyền: 403; người ngoài dự án: 404.
    expect(await call('post', officer, `/du-an/${projectId}/an-toan/khoa-pho-bien-noi-quy`, undefined, 201)).toMatchObject({ khoa: { id: course.id }, moiTao: false });
    await call('post', accountant, `/du-an/${projectId}/an-toan/khoa-pho-bien-noi-quy`, undefined, 403);
    await call('get', outsider, `/du-an/${projectId}/an-toan/khoa-pho-bien-noi-quy`, undefined, 404);
    // Dự án khác tạo khóa riêng (mỗi dự án một khóa).
    const other = await call('post', outsider, `/du-an/${otherProjectId}/an-toan/khoa-pho-bien-noi-quy`, undefined, 201);
    expect(other).toMatchObject({ moiTao: true });
    expect(other.khoa.id).not.toBe(course.id);

    // Ghi nháp rồi ghi: cũng sinh (đường ghi riêng).
    const second = await newWorker('Người mới thứ hai giả lập M23-6b');
    const draft = await call('post', foreman, `/du-an/${projectId}/an-toan/hop-dau-ca`, { ...body, khoaDongBo: uniq('khoa'), ghiLuon: false, nguoiDu: [{ congNhanId: second }] }, 201);
    expect(await t.prisma.trainingSession.count({ where: { safetyBriefingId: draft.id } })).toBe(0);
    await call('post', foreman, `/an-toan/hop-dau-ca/${draft.id}/ghi`, undefined, 201);
    expect(await t.prisma.trainingAttendance.count({ where: { workerId: second, session: { safetyBriefingId: draft.id } } })).toBe(1);
  });

  it('TC M23 số 7 và 11 — nhắc thẻ sắp hết hạn và huấn luyện lại cho người đang được điều động; tham số trống không nhắc; người không phụ trách không nhận', async () => {
    const today = vnToday();
    const deployed = await newWorker('Thợ được điều động giả lập M23-6b');
    const away = await newWorker('Thợ không điều động giả lập M23-6b');
    await t.prisma.resourceAssignment.create({ data: { projectId, kind: 'CONG_NHAN', workerId: deployed, fromDate: d('2026-01-01'), status: 'DANG_O' } });
    // Loại chứng chỉ chưa có yêu cầu nào dùng: không phải "loại an toàn" → không nhắc (tham số trống).
    const certType = 'NGOAI_NGU';
    for (const w of [deployed, away]) {
      await t.prisma.employeeCertificate.create({ data: { workerId: w, certType, issueDate: d('2025-06-01'), expiryDate: plusDays(today, 10) } });
    }
    const officerMe = (await loadUserContext(t.prisma, officer.id))!;
    const mine = async (who = officerMe) => (await safetyReminders(t.prisma, who, new Date(), DEFAULT_SAFETY_CONFIG)).filter((r) => r.duAnId === projectId && (r.khoaId.startsWith('the-an-toan:') || r.khoaId.startsWith('huan-luyen-lai:')));
    const used = await t.prisma.safetyTrainingRequirement.count({ where: { active: true, certType } });
    if (used === 0) expect((await mine()).filter((r) => r.moTa.includes('giả lập M23-6b'))).toEqual([]);

    // Nhập yêu cầu (nghề riêng của bài, chu kỳ 12 tháng) → nhắc đúng.
    const req = await t.prisma.safetyTrainingRequirement.create({ data: { name: 'Huấn luyện giả lập M23-6b', trade, certType, retrainMonths: 12 } });
    const items = (await mine()).filter((r) => r.moTa.includes('giả lập M23-6b'));
    const expiring = items.filter((r) => r.khoaId === `the-an-toan:${projectId}:cn:${deployed}:${certType}`);
    expect(expiring).toHaveLength(1);
    expect(expiring[0]).toMatchObject({ loai: 'AN_TOAN', muc: { kind: 'QUA_HAN', daysLeft: 10 } });
    expect(expiring[0]!.moTa).toContain('sắp hết hạn');
    expect(items.some((r) => r.khoaId === `huan-luyen-lai:${projectId}:cn:${deployed}:${req.id}`)).toBe(true); // cấp 2025-06-01 + 12 tháng ≤ hôm nay
    // Người không được điều động: không nhắc.
    expect(items.some((r) => r.khoaId.includes(away))).toBe(false);
    // Kế toán (không phụ trách huấn luyện), người dự án khác: không nhận.
    expect((await mine((await loadUserContext(t.prisma, accountant.id))!)).some((r) => r.khoaId.includes(deployed))).toBe(false);
    expect((await mine((await loadUserContext(t.prisma, outsider.id))!)).some((r) => r.khoaId.includes(deployed))).toBe(false);
    // Số ngày báo trước theo cấu hình: 5 ngày thì thẻ còn 10 ngày chưa nhắc.
    const short = (await safetyReminders(t.prisma, officerMe, new Date(), { ...DEFAULT_SAFETY_CONFIG, soNgayBaoTruocTheHetHan: 5 })).filter((r) => r.khoaId.startsWith(`the-an-toan:${projectId}:cn:${deployed}:`));
    expect(short).toEqual([]);

    // Gợi ý kế hoạch đào tạo năm M19: người đến chu kỳ trong năm nay (đã quá chu kỳ → quý 1), cả người không điều động.
    const year = Number(today.toISOString().slice(0, 4));
    const plan = await call('get', officer, `/dao-tao/ke-hoach/goi-y-huan-luyen-lai?nam=${year}`, undefined, 200);
    const line = plan.dong.find((l: { yeuCauId: string }) => l.yeuCauId === req.id);
    expect(line).toMatchObject({ loaiChungChi: certType, soNguoi: 2, quyDuKien: 2 });
    expect(line.nguoi.map((n: { congNhanId: string }) => n.congNhanId).sort()).toEqual([deployed, away].sort());
    expect(line.nguoi[0].hanHuanLuyenLai).toBe('2026-06-01');
    // Năm sau: chưa ai đến chu kỳ mới (đã đến hạn năm nay không lặp sang năm sau).
    const next = await call('get', officer, `/dao-tao/ke-hoach/goi-y-huan-luyen-lai?nam=${year + 1}`, undefined, 200);
    expect(next.dong.some((l: { yeuCauId: string }) => l.yeuCauId === req.id)).toBe(false);
    await call('get', accountant, `/dao-tao/ke-hoach/goi-y-huan-luyen-lai?nam=${year}`, undefined, 403);
    await call('get', officer, '/dao-tao/ke-hoach/goi-y-huan-luyen-lai?nam=abc', undefined, 400);
    await t.prisma.safetyTrainingRequirement.update({ where: { id: req.id }, data: { active: false } });
  });

  it('docs/56 mục 10, PL-54 — chứng chỉ vận hành máy nhập ở danh mục công nhân lưu vào bảng chứng chỉ chung; sửa thay đúng phần nhập tay', async () => {
    const admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const created = await call('post', admin, '/cong-nhan', { ma: uniq('CN'), hoTen: 'Lái máy giả lập M23-6b', nghe: 'Lái máy', loai: 'BIEN_CHE', chungChi: [{ loaiMay: 'Máy đào', so: 'GL-VHM-01', hetHan: '2030-01-01' }] }, 201);
    expect(created.chungChi).toEqual([{ loaiMay: 'Máy đào', so: 'GL-VHM-01', hetHan: '2030-01-01' }]);
    const rows = await t.prisma.employeeCertificate.findMany({ where: { workerId: created.id } });
    expect(rows).toMatchObject([{ certType: 'VAN_HANH_MAY', machineType: 'Máy đào', number: 'GL-VHM-01', expiryDate: d('2030-01-01'), source: 'NHAP_TAY', employeeId: null }]);
    // Thẻ an toàn đã cấp mã QR của cùng công nhân không bị đụng khi sửa danh sách chứng chỉ máy.
    const card = await t.prisma.employeeCertificate.create({ data: { workerId: created.id, certType: 'AN_TOAN', qrToken: uniq('qr-m236b-gia-lap') } });
    const updated = await call('patch', admin, `/cong-nhan/${created.id}`, { chungChi: [{ loaiMay: 'Máy lu' }] }, 200);
    expect(updated.chungChi).toEqual([{ loaiMay: 'Máy lu', so: null, hetHan: null }]);
    expect((await t.prisma.employeeCertificate.findMany({ where: { workerId: created.id }, orderBy: { createdAt: 'asc' } })).map((c) => c.machineType ?? c.certType)).toEqual(['AN_TOAN', 'Máy lu']);
    expect(await t.prisma.employeeCertificate.count({ where: { id: card.id } })).toBe(1);
    // Không gửi chungChi: giữ nguyên.
    expect((await call('patch', admin, `/cong-nhan/${created.id}`, { ghiChu: 'giả lập' }, 200)).chungChi).toEqual([{ loaiMay: 'Máy lu', so: null, hetHan: null }]);
  });

  it('docs/56 mục 10 — thẻ chấm công cảnh báo máy có phiếu kiểm tra trước ca không đạt cùng ngày (không chặn)', async () => {
    const crew = await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ máy giả lập M23-6b', kind: 'CUA_368', costMode: 'THEO_CONG' } });
    const op = await newWorker('Lái máy giả lập (trước ca M23-6b)', { crewId: crew.id });
    const wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('HM'), name: 'Nền đường giả lập', kind: 'TRU' } })).id;
    const machine = await t.prisma.machine.create({ data: { code: uniq('MAY'), name: 'Máy lu giả lập M23-6b', machineType: 'Máy lu', ownership: 'CUA_368' } });
    await t.prisma.employeeCertificate.create({ data: { workerId: op, certType: 'VAN_HANH_MAY', machineType: 'Máy lu' } });
    const inspector = (await t.prisma.user.findUniqueOrThrow({ where: { id: officer.id } })).id;
    const inspection = async (day: string, failed: boolean, project = projectId) => {
      const seq = Math.floor(Math.random() * 1e9);
      return t.prisma.safetyInspection.create({
        data: {
          projectId: project, seq, number: `KT-GL-${seq}`, templateId: crypto.randomUUID(), templateVersion: 1, group: 'TRUOC_KHI_LAM', inspectedAt: new Date(`${day}T06:30:00.000+07:00`),
          inspectorId: inspector, machineId: machine.id, status: 'DA_GUI', syncKey: uniq('khoa-kt'), createdById: inspector,
          results: { create: [{ projectId: project, itemId: crypto.randomUUID(), sortOrder: 1, result: failed ? 'KHONG_DAT' : 'DAT' }] },
        },
      });
    };
    const bad = await inspection('2026-11-20', true);
    await inspection('2026-11-21', true); // ngày khác
    await inspection('2026-11-20', true, otherProjectId); // dự án khác
    const sheetBody = (ngay: string) => ({
      khoaDongBo: uniq('khoa-cham-cong'), ngay, ca: 'CA_NGAY', toDoiId: crew.id,
      congNhan: [{ congNhanId: op, coMat: 'CO_MAT', phutThuong: 480 }], phanBo: [{ congNhanId: op, hangMucId: wbsId, phutThuong: 480 }],
      may: [{ mayId: machine.id, nguoiVanHanhId: op, hangMucId: wbsId, phutChay: 420 }],
    });
    const sheet = await call('post', engineer, `/du-an/${projectId}/cham-cong`, sheetBody('2026-11-20'), 201);
    expect(sheet.loi).toEqual([]);
    const warn = (sheet.canhBao as string[]).filter((s) => s.includes('kiểm tra trước ca'));
    expect(warn).toEqual([`Máy ${machine.code} – ${machine.name}: phiếu kiểm tra ${bad.number} cùng ngày có mục không đạt (kiểm tra trước ca — chỉ cảnh báo).`]);
    // Người vận hành có chứng chỉ ở bảng chung → không cảnh báo PL-54.
    expect((sheet.canhBao as string[]).some((s) => s.includes('PL-54'))).toBe(false);
    // Ngày có phiếu đạt hoặc không có phiếu: không cảnh báo.
    await inspection('2026-11-19', false);
    const ok = await call('post', engineer, `/du-an/${projectId}/cham-cong`, sheetBody('2026-11-19'), 201);
    expect((ok.canhBao as string[]).some((s) => s.includes('kiểm tra trước ca'))).toBe(false);
  });

  it('PL-17 — bản quét thẻ: chỉ người phụ trách tải lên; đọc qua đường dẫn riêng; /tep chung không trả; trang quét QR có đường dẫn ảnh thẻ', async () => {
    const worker = await newWorker('Thợ có thẻ quét giả lập M23-6b');
    await t.prisma.resourceAssignment.create({ data: { projectId, kind: 'CONG_NHAN', workerId: worker, fromDate: d('2026-01-01'), status: 'DANG_O' } });
    const card = await call('post', officer, `/an-toan/cong-nhan/${worker}/the`, { loaiChungChi: 'AN_TOAN', so: 'GL-THE-QUET', ngayCap: '2026-01-01', ngayHetHan: '2099-01-01' }, 201);
    expect((await api(t.app, accountant).upload(`/an-toan/chung-chi/${card.id}/anh-the`, PDF, 'the.pdf')).status).toBe(403);
    expect((await api(t.app, officer).upload(`/an-toan/chung-chi/${card.id}/anh-the`, Buffer.from('MZ gia lap'), 'the.exe')).status).toBe(400);
    expect((await api(t.app, officer).upload(`/an-toan/chung-chi/${card.id}/anh-the`, Buffer.from('ten bang chu'), 'the.txt')).status).toBe(400);
    const up = await api(t.app, officer).upload(`/an-toan/chung-chi/${card.id}/anh-the`, PDF, 'Thẻ an toàn.pdf');
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect(up.body).toMatchObject({ chungChiId: card.id, loai: 'application/pdf', duongDan: `an-toan/chung-chi/${card.id}/anh-the` });

    const got = await api(t.app, accountant).get(`/an-toan/chung-chi/${card.id}/anh-the`);
    expect(got.status).toBe(200);
    expect(got.headers['content-type']).toContain('application/pdf');
    const noSafety = await createUser(t.prisma, [{ role: 'THAU_PHU', projectId }]);
    expect((await api(t.app, noSafety).get(`/an-toan/chung-chi/${card.id}/anh-the`)).status).toBe(403);
    // Đường dẫn tệp chung không trả bản quét thẻ, kể cả quản trị.
    const admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    expect((await api(t.app, admin).get(`/tep/${up.body.tepId}`)).status).toBe(404);
    expect((await api(t.app, admin).get(`/tep?doiTuong=EmployeeCertificate&doiTuongId=${card.id}`)).status).toBe(404);

    const profile = await call('get', officer, `/an-toan/ho-so-nguoi-lao-dong?congNhanId=${worker}`, undefined, 200);
    expect(profile.chungChi.find((c: { id: string }) => c.id === card.id)).toMatchObject({ coAnhThe: true });
    const qr = await call('post', officer, `/an-toan/chung-chi/${card.id}/qr`, undefined, 201);
    const scan = await call('get', accountant, `/an-toan/qr/${qr.maQr}`, undefined, 200);
    expect(scan.anhThe).toBe(`an-toan/chung-chi/${card.id}/anh-the`);
  });
});
