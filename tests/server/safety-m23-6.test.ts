// M23-6 (docs/56 mục 3.6, 4.6, 4.9; kiểm thử M23 số 7, 11): huấn luyện an toàn và thẻ (phần lõi).
// Số 11: "đủ điều kiện" tính đúng theo ngày; chứng chỉ chủ thể là công nhân thầu phụ (không có hồ sơ nhân viên) lưu được; QR không chứa
//   họ tên; quét khi chưa đăng nhập không lộ thông tin; người ngoài dự án quét không thấy; thu hồi QR làm mã cũ hết dùng.
// Số 7 (phần huấn luyện): chưa có yêu cầu huấn luyện, nhóm đối tượng → không cảnh báo, ghi "chưa có quy định được nhập"; nhập thì xét đúng.
// PL-17: hồ sơ an toàn người lao động không nhận trường sức khỏe. Dữ liệu giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NO_REGULATION_TEXT } from '../../app/server/src/safety/safety-config.js';
import { applicableRequirements, certificateValidOn, dueForRetraining, eligibility, newQrToken, type TrainingRequirementLite } from '../../app/server/src/safety/safety-training-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const req = (over: Partial<TrainingRequirementLite>): TrainingRequirementLite => ({ id: 'r1', name: 'Thẻ an toàn (giả lập)', groupId: null, trade: null, jobTitleId: null, workTypeId: null, certType: 'AN_TOAN', retrainMonths: null, active: true, ...over });

describe('M23-6: hàm thuần huấn luyện và thẻ', () => {
  it('TC M23 số 7 — chưa có yêu cầu áp được: "chưa có yêu cầu", không cảnh báo', () => {
    const person = { groupId: null, trade: 'NE', jobTitleId: null };
    expect(eligibility([], person, [], d('2026-12-04'), null)).toEqual({ trangThai: 'CHUA_CO_YEU_CAU', yeuCau: [] });
    // Yêu cầu của nhóm khác, nghề khác, yêu cầu ngừng dùng: không áp.
    expect(eligibility([req({ groupId: 'nhom-b' }), req({ trade: 'HAN' }), req({ active: false })], person, [], d('2026-12-04'), null).trangThai).toBe('CHUA_CO_YEU_CAU');
  });

  it('TC M23 số 11 — đủ điều kiện tính đúng theo ngày (ngày hết hạn vẫn còn hạn; hôm sau thì hết); yêu cầu theo loại việc chỉ áp khi hỏi loại việc đó', () => {
    const person = { groupId: 'nhom-a', trade: 'NE', jobTitleId: null };
    const reqs = [req({ id: 'chung', groupId: 'nhom-a' }), req({ id: 'cao', workTypeId: 'lv-cao', certType: 'LAM_VIEC_TREN_CAO' })];
    const certs = [{ certType: 'AN_TOAN', issueDate: d('2026-01-10'), expiryDate: d('2026-12-31') }];
    expect(applicableRequirements(reqs, person, null).map((r) => r.id)).toEqual(['chung']);
    expect(applicableRequirements(reqs, person, 'lv-cao').map((r) => r.id)).toEqual(['chung', 'cao']);
    expect(eligibility(reqs, person, certs, d('2026-12-31'), null).trangThai).toBe('DU');
    expect(eligibility(reqs, person, certs, d('2026-01-09'), null)).toMatchObject({ trangThai: 'THIEU', yeuCau: [{ dat: false, lyDo: 'Chưa có AN_TOAN.' }] });
    const late = eligibility(reqs, person, certs, d('2027-01-01'), null, (c) => (c === 'AN_TOAN' ? 'Thẻ an toàn' : c));
    expect(late).toMatchObject({ trangThai: 'THIEU', yeuCau: [{ yeuCauId: 'chung', dat: false, lyDo: 'Thẻ an toàn đã hết hạn ngày 31/12/2026.' }] });
    expect(eligibility(reqs, person, certs, d('2026-12-04'), 'lv-cao')).toMatchObject({ trangThai: 'THIEU', yeuCau: [{ yeuCauId: 'chung', dat: true }, { yeuCauId: 'cao', dat: false }] });
    expect(certificateValidOn({ certType: 'X', issueDate: null, expiryDate: null }, d('2030-01-01'))).toBe(true);
  });

  it('chu kỳ huấn luyện lại: đến hạn khi ngày cấp + số tháng ≤ ngày xét; trống thì không nhắc', () => {
    expect(dueForRetraining(d('2025-12-04'), 12, d('2026-12-03'))).toBe(false);
    expect(dueForRetraining(d('2025-12-04'), 12, d('2026-12-04'))).toBe(true);
    expect(dueForRetraining(d('2025-12-04'), null, d('2030-01-01'))).toBe(false);
    const r = eligibility([req({ retrainMonths: 12 })], { groupId: null, trade: null, jobTitleId: null }, [{ certType: 'AN_TOAN', issueDate: d('2025-11-01'), expiryDate: null }], d('2026-12-04'), null);
    expect(r).toMatchObject({ trangThai: 'DU', yeuCau: [{ dat: true, denHanHuanLuyenLai: true }] });
  });

  it('TC M23 số 11 — mã QR ngẫu nhiên, an toàn cho đường dẫn, không trùng', () => {
    const a = newQrToken();
    const b = newQrToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(a).not.toBe(b);
  });
});

describe.skipIf(!hasDatabase)('M23-6: huấn luyện an toàn và thẻ qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let officer: TestUser; // cán bộ an toàn của dự án: HUAN_LUYEN_AT_SUA
  let companyOfficer: TestUser; // cán bộ an toàn cấp công ty: AN_TOAN_CAU_HINH (danh mục nhóm đối tượng)
  let accountant: TestUser; // xem an toàn, không sửa
  let outsider: TestUser; // chỉ huy trưởng dự án khác
  let workerId: string; // công nhân thầu phụ, không có hồ sơ nhân viên
  let trade: string;
  const WORKER_NAME = 'Nguyễn Văn Giả Lập M23-6';

  const call = async (method: 'get' | 'post' | 'put', user: TestUser | undefined, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url} ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (huấn luyện M23-6)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (M23-6)');
    officer = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId }]);
    companyOfficer = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId: null }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    trade = uniq('NGHE');
    workerId = (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: WORKER_NAME, trade, kind: 'THAU_PHU' } })).id;
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('TC M23 số 7 — chưa có yêu cầu áp cho người: "chưa có quy định được nhập", không cảnh báo; danh mục nhóm đối tượng ghi CHUA-DOI-CHIEU', async () => {
    const r = await call('get', accountant, `/an-toan/du-dieu-kien?congNhanId=${workerId}&ngay=2026-12-04`, undefined, 200);
    expect(r).toMatchObject({ trangThai: 'CHUA_CO_YEU_CAU', yeuCau: [], chiCanhBao: true });
    expect(r.ghiChu).toContain(NO_REGULATION_TEXT);
    expect(await call('get', accountant, '/an-toan/nhom-huan-luyen', undefined, 200)).toMatchObject({ trangThaiPhapLy: 'CHUA-DOI-CHIEU' });
    // Kế toán xem được, không sửa được.
    await call('post', accountant, '/an-toan/yeu-cau-huan-luyen', { ten: 'Thử', loaiChungChi: 'AN_TOAN' }, 403);
    await call('post', accountant, '/an-toan/nhom-huan-luyen', { ma: uniq('NHOM'), ten: 'Thử' }, 403);
    // Người dự án khác không có quyền an toàn ở đâu thì không xem.
    const noSafety = await createUser(t.prisma, [{ role: 'THAU_PHU' as const, projectId }]);
    await call('get', noSafety, `/an-toan/du-dieu-kien?congNhanId=${workerId}`, undefined, 403);
  });

  it('TC M23 số 11 — thẻ của công nhân thầu phụ (không hồ sơ nhân viên) lưu được; đủ điều kiện theo ngày; nhóm đối tượng do người phụ trách chọn', async () => {
    const card = await call('post', officer, `/an-toan/cong-nhan/${workerId}/the`, { loaiChungChi: 'AN_TOAN', so: 'GL-THE-001', noiCap: 'Đơn vị huấn luyện giả lập', ngayCap: '2026-01-10', ngayHetHan: '2026-12-31' }, 201);
    expect(card).toMatchObject({ congNhanId: workerId, loai: 'AN_TOAN', ngayHetHan: '2026-12-31', nguon: 'NHAP_TAY' });
    expect(await t.prisma.employeeCertificate.findUniqueOrThrow({ where: { id: card.id }, select: { employeeId: true, workerId: true } })).toEqual({ employeeId: null, workerId });
    // Cơ sở dữ liệu giữ đúng một chủ thể.
    await expect(t.prisma.employeeCertificate.create({ data: { certType: 'AN_TOAN' } })).rejects.toThrow();
    await call('post', officer, `/an-toan/cong-nhan/${workerId}/the`, { loaiChungChi: 'KHONG_CO_LOAI' }, 400);

    // Danh mục nhóm đối tượng là cấu hình toàn công ty: cán bộ an toàn của một dự án không sửa được.
    await call('post', officer, '/an-toan/nhom-huan-luyen', { ma: uniq('NHOM'), ten: 'Thử' }, 403);
    const group = await call('post', companyOfficer, '/an-toan/nhom-huan-luyen', { ma: uniq('NHOM-THU-A'), ten: 'Nhóm thử A (giả lập)' }, 201);
    await call('post', officer, '/an-toan/yeu-cau-huan-luyen', { ten: 'Thẻ an toàn nhóm thử A (giả lập)', nhomId: group.id, nghe: trade, loaiChungChi: 'AN_TOAN', chuKyThang: 12 }, 201);
    // Chưa xếp nhóm: yêu cầu của nhóm chưa áp.
    expect((await call('get', officer, `/an-toan/du-dieu-kien?congNhanId=${workerId}&ngay=2026-12-04`, undefined, 200)).trangThai).toBe('CHUA_CO_YEU_CAU');
    // PL-17: hồ sơ an toàn không nhận trường sức khỏe.
    await call('put', officer, '/an-toan/ho-so-nguoi-lao-dong', { congNhanId: workerId, nhomId: group.id, sucKhoe: 'Loại 1' }, 400);
    await call('put', officer, '/an-toan/ho-so-nguoi-lao-dong', { congNhanId: workerId, nhomId: group.id }, 200);
    expect(await call('get', officer, `/an-toan/du-dieu-kien?congNhanId=${workerId}&ngay=2026-12-31`, undefined, 200)).toMatchObject({ trangThai: 'DU', yeuCau: [{ dat: true }] });
    const late = await call('get', officer, `/an-toan/du-dieu-kien?congNhanId=${workerId}&ngay=2027-01-01`, undefined, 200);
    expect(late).toMatchObject({ trangThai: 'THIEU', yeuCau: [{ dat: false, lyDo: 'Chứng chỉ an toàn đã hết hạn ngày 31/12/2026.' }] });
    const profile = await call('get', accountant, `/an-toan/ho-so-nguoi-lao-dong?congNhanId=${workerId}&ngay=2026-12-04`, undefined, 200);
    expect(profile).toMatchObject({ hoTen: WORKER_NAME, nhomId: group.id, chungChi: [{ id: card.id, chuThe: 'CONG_NHAN', conHan: true, coMaQr: false }], duDieuKien: { trangThai: 'DU' } });
  });

  it('TC M23 số 11 — QR không chứa họ tên; chưa đăng nhập không lộ gì; người ngoài dự án không thấy; thu hồi làm mã cũ hết dùng', async () => {
    const card = await call('post', officer, `/an-toan/cong-nhan/${workerId}/the`, { loaiChungChi: 'AN_TOAN', so: 'GL-THE-002', ngayCap: '2026-06-01', ngayHetHan: '2099-06-01' }, 201);
    const issued = await call('post', officer, `/an-toan/chung-chi/${card.id}/qr`, undefined, 201);
    expect(issued).toMatchObject({ chungChiId: card.id, daThuHoiMaCu: false });
    const token = issued.maQr as string;
    for (const part of WORKER_NAME.split(' ')) expect(token).not.toContain(part);
    expect(issued.duongDan).toBe(`an-toan/qr/${token}`);
    // Vết thao tác không chép mã.
    const audits = await t.prisma.auditLog.findMany({ where: { entityType: 'EmployeeCertificate', entityId: card.id } });
    expect(JSON.stringify(audits)).not.toContain(token);

    // Chưa đăng nhập: chỉ "cần đăng nhập".
    const anon = await api(t.app).get(`/an-toan/qr/${token}`);
    expect(anon.status).toBe(401);
    expect(JSON.stringify(anon.body)).not.toContain(WORKER_NAME);
    // Công nhân chưa được điều động về dự án nào: người của dự án cũng không thấy.
    await call('get', officer, `/an-toan/qr/${token}`, undefined, 404);
    await t.prisma.resourceAssignment.create({ data: { projectId, kind: 'CONG_NHAN', workerId, fromDate: d('2026-01-01'), toDate: null, status: 'DANG_O' } });
    const seen = await call('get', accountant, `/an-toan/qr/${token}`, undefined, 200);
    expect(seen).toMatchObject({ hoTen: WORKER_NAME, the: { loai: 'AN_TOAN', conHan: true }, duAn: [{ duAnId: projectId, daPhoBienNoiQuy: false }] });
    // Người ngoài dự án: cùng câu "không tìm thấy" như mã không tồn tại.
    const denied = await call('get', outsider, `/an-toan/qr/${token}`, undefined, 404);
    const missing = await call('get', outsider, `/an-toan/qr/${'x'.repeat(24)}`, undefined, 404);
    expect(denied.message).toBe(missing.message);

    // Thu hồi = đổi mã: mã cũ hết dùng, mã mới dùng được.
    const again = await call('post', officer, `/an-toan/chung-chi/${card.id}/qr`, undefined, 201);
    expect(again.daThuHoiMaCu).toBe(true);
    await call('get', accountant, `/an-toan/qr/${token}`, undefined, 404);
    await call('get', accountant, `/an-toan/qr/${again.maQr}`, undefined, 200);
    // Người không có HUAN_LUYEN_AT_SUA không cấp, không thu hồi được.
    await call('post', accountant, `/an-toan/chung-chi/${card.id}/qr`, undefined, 403);
  });
});
