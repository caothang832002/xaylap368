// M23-5 (docs/56 mục 3.5, 3.7, 3.8, 4.5, 4.8; kiểm thử M23 số 7, 9, 10, 14): sự cố, tai nạn, suýt xảy ra.
// Số 9: báo nhanh ba trường; tai nạn lao động báo ngay đúng bốn nhóm người, nội dung không có chi tiết thương tích; không đóng được khi cần
//   điều tra chưa có kết luận duyệt hoặc còn hành động mở, trừ khi đóng có lý do bởi người có quyền; lệnh dừng từ sự cố có safetyEventId và
//   luật cho thi công lại như M2.
// Số 10 (PL-17): người không có SU_CO_NHAY_CAM_XEM không nhận bảng nhạy cảm qua mọi API; mỗi lần đọc có nhật ký truy cập; trợ lý M22 không có
//   công cụ đọc bảng này; tên người báo ẩn danh trả null cho người không có SU_CO_XU_LY.
// Số 7 (phần sự cố): tham số PL-69 trống → không có phân loại, không có nghĩa vụ, không tính hạn; nhập tham số thì sinh nghĩa vụ có hạn.
// Số 14: quan sát CHO_XAC_NHAN không sinh tồn tại; xác nhận mới sinh; BAO_SAI lưu lại để thống kê độ chính xác. Dữ liệu giả lập.
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { DEFAULT_SAFETY_CONFIG } from '../../app/server/src/safety/safety-config.js';
import {
  closeProblems, defaultInvestigationRequired, diarySeverityOf, needsUrgentNotice, numberOfEvent, obligationsFor, observationPrecision, regulatoryClasses, urgentNoticeText,
} from '../../app/server/src/safety/safety-event-calc.js';
import { safetyReminders } from '../../app/server/src/safety/safety-reminders.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('M23-5: hàm thuần của sự cố', () => {
  it('TC M23 số 9 — báo ngay: mọi tai nạn lao động và mức từ ngưỡng cấu hình; nội dung không có mô tả, chi tiết thương tích', () => {
    expect(numberOfEvent(7)).toBe('SC-0007');
    expect(needsUrgentNotice(DEFAULT_SAFETY_CONFIG, 'TAI_NAN_LAO_DONG', 'NHE')).toBe(true);
    expect(needsUrgentNotice(DEFAULT_SAFETY_CONFIG, 'SUYT_XAY_RA', 'TRUNG_BINH')).toBe(false);
    expect(needsUrgentNotice(DEFAULT_SAFETY_CONFIG, 'SU_CO_THIET_BI', 'NGHIEM_TRONG')).toBe(true);
    expect(needsUrgentNotice({ mucSuCoBaoNgay: 'RAT_NGHIEM_TRONG' }, 'SU_CO_THIET_BI', 'NGHIEM_TRONG')).toBe(false);
    const text = urgentNoticeText({ number: 'SC-0001', kind: 'TAI_NAN_LAO_DONG', severity: 'NGHIEM_TRONG', occurredAt: new Date('2026-12-04T01:30:00Z') }, 'DA-01');
    expect(text).toBe('Báo ngay: tai nạn lao động SC-0001 (mức nghiêm trọng) ở dự án DA-01 lúc 08:30 ngày 04/12/2026. Mở sự cố để xem và tiếp nhận.');
  });

  it('TC M23 số 9 — mặc định cần điều tra; điều kiện đóng báo đủ lý do tiếng Việt', () => {
    expect(defaultInvestigationRequired('TAI_NAN_LAO_DONG', 'NHE')).toBe(true);
    expect(defaultInvestigationRequired('CHAY_NO', 'NHE')).toBe(true);
    expect(defaultInvestigationRequired('SUYT_XAY_RA', 'NHE')).toBe(false);
    expect(defaultInvestigationRequired('SUYT_XAY_RA', 'NGHIEM_TRONG')).toBe(true);
    expect(closeProblems({ investigationRequired: false, investigationApproved: false, openObligations: 0, openActions: 0 })).toEqual([]);
    expect(closeProblems({ investigationRequired: true, investigationApproved: false, openObligations: 2, openActions: 1 })).toEqual([
      'Sự cố cần điều tra mà chưa có kết luận đã duyệt.', 'Còn 2 nghĩa vụ báo cáo chưa ghi đã làm.', 'Còn 1 hành động khắc phục chưa xong.',
    ]);
    expect(closeProblems({ investigationRequired: true, investigationApproved: true, openObligations: 0, openActions: 0 })).toEqual([]);
    expect(diarySeverityOf('RAT_NGHIEM_TRONG')).toBe('NANG');
  });

  it('TC M23 số 7 — tham số PL-69 trống: không phân loại, không nghĩa vụ; nhập tham số: nghĩa vụ theo phân loại, hạn = xảy ra + số giờ', () => {
    const at = new Date('2026-12-04T02:00:00Z');
    expect(regulatoryClasses({ phanLoaiSuCo: null })).toEqual([]);
    expect(obligationsFor({ phanLoaiSuCo: null, nghiaVuBaoCao: null, baoCaoDinhKy: null }, null, at)).toEqual([]);
    expect(obligationsFor(null, 'A', at)).toEqual([]);
    const params = {
      phanLoaiSuCo: [{ ma: 'GL_A', ten: 'Loại thử A (giả lập)' }, { ma: 'GL_B', ten: '' }],
      nghiaVuBaoCao: [
        { ten: 'Khai báo nhanh (giả lập)', coQuanNhan: 'Cơ quan thử', soGioKeTuKhiXayRa: 24, apChoPhanLoai: ['GL_A'] },
        { ten: 'Lưu hồ sơ (giả lập)', soGioKeTuKhiXayRa: null },
        { ten: '' },
      ],
    };
    expect(regulatoryClasses(params)).toEqual([{ ma: 'GL_A', ten: 'Loại thử A (giả lập)' }, { ma: 'GL_B', ten: 'GL_B' }]);
    expect(obligationsFor(params, 'GL_A', at)).toEqual([
      { name: 'Khai báo nhanh (giả lập)', authority: 'Cơ quan thử', dueAt: new Date('2026-12-05T02:00:00Z') },
      { name: 'Lưu hồ sơ (giả lập)', authority: null, dueAt: null },
    ]);
    expect(obligationsFor(params, 'GL_B', at).map((o) => o.name)).toEqual(['Lưu hồ sơ (giả lập)']);
  });

  it('TC M23 số 14 — độ chính xác nguồn quan sát (phần vạn), chưa có lượt nào thì không tính', () => {
    expect(observationPrecision(0, 0)).toBeNull();
    expect(observationPrecision(1, 1)).toBe(5000);
    expect(observationPrecision(2, 1)).toBe(6667);
  });

  it('TC M23 số 10 — PL-17: chỉ bộ điều khiển sự cố đọc bảng nhạy cảm; trợ lý M22, lớp AI, chỉ số không có công cụ đọc bảng này', () => {
    const root = new URL('../../app/server/src/', import.meta.url);
    const users: string[] = [];
    for (const entry of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      if (!entry.endsWith('.ts') || entry.startsWith('generated')) continue;
      if (/safetyEventSensitive|SafetyEventSensitive/.test(readFileSync(new URL(entry, root), 'utf8'))) users.push(entry.replaceAll('\\', '/'));
    }
    // project-scope: khai báo lọc phạm vi; personal-data: bảng kê dữ liệu cá nhân (chỉ tên cột, đếm số dòng theo người ghi — không đọc nội dung).
    // external-access (M23-5b): chỉ khai báo đóng bảng này với tài khoản ngoài.
    // M23-7 (docs/56 mục 4.7): hàm chỉ số đọc phía máy chủ CHỈ mã sự cố có số ngày nghỉ > 0 và chỉ trả số đếm (tests/server/safety-m23-7.test.ts).
    expect(users.sort()).toEqual(['access/external-access.ts', 'access/project-scope.ts', 'privacy/personal-data.ts', 'safety/safety-events.controller.ts', 'safety/safety-metrics.ts']);
  });
});

describe.skipIf(!hasDatabase)('M23-5: sự cố qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let officer: TestUser; // cán bộ an toàn của dự án (người phụ trách an toàn) — có quyền đọc chi tiết nhạy cảm
  let chief: TestUser; // chỉ huy trưởng: xử lý sự cố, lập lệnh dừng; không đọc chi tiết nhạy cảm
  let director: TestUser; // giám đốc dự án
  let board: TestUser; // ban giám đốc (toàn công ty)
  let engineer: TestUser; // kỹ thuật hiện trường: báo sự cố
  let foreman: TestUser; // đội trưởng: báo sự cố
  let accountant: TestUser; // xem an toàn, không xử lý
  let outsider: TestUser;

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = method === 'get' ? api(t.app, user).get(url) : api(t.app, user)[method](url, body);
    const res = await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const report = (user: TestUser, body: object, status = 201) => call('post', user, `/du-an/${projectId}/an-toan/su-co`, { khoaDongBo: uniq('sc-khoa'), ...body }, status);

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (sự cố M23-5)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (M23-5)');
    officer = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    foreman = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    // Người phụ trách an toàn (PL-08) có tài khoản: nhận thông báo ngay.
    await t.prisma.keyPersonnel.create({ data: { projectId, personName: 'Cán bộ an toàn giả lập', role: 'PHU_TRACH_AN_TOAN', userId: officer.id } });
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('TC M23 số 9 — báo nhanh ba trường (đội trưởng); gửi lại cùng khóa đồng bộ không tạo trùng; người dự án khác không thấy', async () => {
    const khoa = uniq('sc-khoa');
    const a = await call('post', foreman, `/du-an/${projectId}/an-toan/su-co`, { khoaDongBo: khoa, loai: 'SUYT_XAY_RA', moTa: 'Vật rơi gần lối đi (giả lập)' }, 201);
    expect(a).toMatchObject({ trangThai: 'MOI', loai: 'SUYT_XAY_RA', mucDo: 'NHE', nguoiBaoId: foreman.id, daBaoNgay: false });
    expect(a.so).toMatch(/^SC-\d{4}$/);
    const b = await call('post', foreman, `/du-an/${projectId}/an-toan/su-co`, { khoaDongBo: khoa, loai: 'SUYT_XAY_RA', moTa: 'Vật rơi gần lối đi (giả lập)' }, 201);
    expect(b).toMatchObject({ id: a.id, daCo: true });
    expect(await t.prisma.safetyEvent.count({ where: { syncKey: khoa } })).toBe(1);
    // Khóa của người khác → xung đột, không lộ sự cố.
    await call('post', engineer, `/du-an/${projectId}/an-toan/su-co`, { khoaDongBo: khoa, loai: 'KHAC', moTa: 'x' }, 409);
    await call('get', outsider, `/an-toan/su-co/${a.id}`, undefined, 404);
    await call('get', outsider, `/du-an/${projectId}/an-toan/su-co`, undefined, 404);
    await report(outsider, { loai: 'KHAC', moTa: 'x' }, 404);
    // Gợi ý vào nhật ký cùng ngày (không tự ghi).
    const today = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
    const goiY = await call('get', engineer, `/du-an/${projectId}/an-toan/su-co-goi-y-nhat-ky?ngay=${today}`, undefined, 200);
    expect(goiY.find((g: { suCoId: string }) => g.suCoId === a.id)).toMatchObject({ loai: 'AN_TOAN', mucDo: 'NHE' });
  });

  it('TC M23 số 9 — tai nạn lao động: báo ngay đúng bốn nhóm (phụ trách an toàn, chỉ huy trưởng, giám đốc dự án, ban giám đốc), không có chi tiết', async () => {
    const r = await report(engineer, { loai: 'TAI_NAN_LAO_DONG', moTa: 'Công nhân giả lập bị thương ở tay khi cắt thép' });
    expect(r.daBaoNgay).toBe(true);
    const rows = await t.prisma.reminderNotification.findMany({ where: { entityId: r.id } });
    const to = new Set(rows.map((n) => n.userId));
    for (const u of [officer, chief, director, board]) expect(to.has(u.id), u.id).toBe(true);
    for (const u of [engineer, accountant, foreman, outsider]) expect(to.has(u.id), u.id).toBe(false);
    for (const n of rows) {
      expect(n.kind).toBe('AN_TOAN');
      expect(n.message).not.toContain('tay');
      expect(n.message).not.toContain('thương');
    }
    // Suýt xảy ra mức nhẹ không báo ngay; nâng mức lên nghiêm trọng thì báo ngay một lần.
    const s = await report(engineer, { loai: 'SUYT_XAY_RA', moTa: 'Suýt va xe (giả lập)' });
    expect(await t.prisma.reminderNotification.count({ where: { entityId: s.id } })).toBe(0);
    await call('put', chief, `/an-toan/su-co/${s.id}`, { mucDo: 'NGHIEM_TRONG' }, 200);
    const n1 = await t.prisma.reminderNotification.count({ where: { entityId: s.id } });
    expect(n1).toBeGreaterThanOrEqual(4);
    await call('put', chief, `/an-toan/su-co/${s.id}`, { mucDo: 'RAT_NGHIEM_TRONG' }, 200);
    expect(await t.prisma.reminderNotification.count({ where: { entityId: s.id } })).toBe(n1);
  });

  it('TC M23 số 9, 7 — tiếp nhận (tham số trống: không phân loại, không nghĩa vụ); không đóng khi chưa có kết luận duyệt, còn hành động mở; đóng có lý do', async () => {
    const r = await report(engineer, { loai: 'TAI_NAN_LAO_DONG', moTa: 'Ngã từ giàn giáo thấp (giả lập)', mucDo: 'TRUNG_BINH' });
    await call('post', accountant, `/an-toan/su-co/${r.id}/tiep-nhan`, {}, 403);
    await call('post', chief, `/an-toan/su-co/${r.id}/dong`, {}, 409); // chưa tiếp nhận
    await call('post', chief, `/an-toan/su-co/${r.id}/tiep-nhan`, { phanLoai: 'GL_A' }, 400); // chưa có danh mục theo quy định
    const rec = await call('post', chief, `/an-toan/su-co/${r.id}/tiep-nhan`, { ghiChu: 'Đã nhận (giả lập)' }, 201);
    expect(rec).toMatchObject({ trangThai: 'DA_TIEP_NHAN', canDieuTra: true, phanLoaiTheoQuyDinh: null, nghiaVuBaoCao: [] });
    expect(rec.ghiChuPhapLy).toMatch(/Chưa có quy định được nhập/);
    await call('post', chief, `/an-toan/su-co/${r.id}/tiep-nhan`, {}, 409);
    // Chưa có kết luận đã duyệt → không đóng.
    const closeErr = await call('post', chief, `/an-toan/su-co/${r.id}/dong`, {}, 400);
    expect(closeErr.loi).toEqual(['Sự cố cần điều tra mà chưa có kết luận đã duyệt.']);

    // Hành động khắc phục = tồn tại nguồn SU_CO_AN_TOAN.
    const withAction = await call('post', officer, `/an-toan/su-co/${r.id}/hanh-dong`, { tieuDe: 'Gia cố lan can giàn giáo (giả lập)', mucDo: 'NGHIEM_TRONG', hanSua: '2026-12-10', nguoiChiuTrachNhiem: 'Tổ giàn giáo (giả lập)' }, 201);
    expect(withAction.hanhDongKhacPhuc).toHaveLength(1);
    const issue = await t.prisma.siteIssue.findUniqueOrThrow({ where: { id: withAction.hanhDongKhacPhuc[0].tonTaiId } });
    const action = await t.prisma.safetyEventAction.findUniqueOrThrow({ where: { siteIssueId: issue.id } });
    expect(issue).toMatchObject({ projectId, kind: 'AN_TOAN', sourceType: 'SU_CO_AN_TOAN', sourceId: action.id, status: 'MO' });

    // Điều tra: nguyên nhân gốc tối đa 5 tầng; gửi thiếu kết luận bị từ chối; người gửi không tự duyệt; trả lại rồi duyệt.
    await call('put', officer, `/an-toan/su-co/${r.id}/dieu-tra`, { nguyenNhanGoc: ['1', '2', '3', '4', '5', '6'] }, 400);
    const inv = await call('put', officer, `/an-toan/su-co/${r.id}/dieu-tra`, { dienBien: 'Diễn biến (giả lập)', nguyenNhanTrucTiep: 'Lan can thiếu (giả lập)', nguyenNhanGoc: ['Chưa kiểm tra giàn giáo trước ca'], yeuToGopPhan: ['BIEN_PHAP'] }, 200);
    expect(inv).toMatchObject({ trangThai: 'DANG_DIEU_TRA', dieuTra: { trangThai: 'NHAP' } });
    await call('post', officer, `/an-toan/su-co/${r.id}/dieu-tra/gui`, undefined, 400);
    await call('put', officer, `/an-toan/su-co/${r.id}/dieu-tra`, { ketLuan: 'Kết luận (giả lập)' }, 200);
    expect(await call('post', officer, `/an-toan/su-co/${r.id}/dieu-tra/gui`, undefined, 201)).toMatchObject({ trangThai: 'CHO_DUYET_KET_LUAN' });
    await call('post', officer, `/an-toan/su-co/${r.id}/dieu-tra/duyet`, undefined, 403);
    expect(await call('post', chief, `/an-toan/su-co/${r.id}/dieu-tra/tra-lai`, { lyDo: 'Bổ sung lời khai (giả lập)' }, 201)).toMatchObject({ trangThai: 'DANG_DIEU_TRA', dieuTra: { trangThai: 'TRA_LAI' } });
    await call('post', officer, `/an-toan/su-co/${r.id}/dieu-tra/gui`, undefined, 201);
    expect(await call('post', chief, `/an-toan/su-co/${r.id}/dieu-tra/duyet`, undefined, 201)).toMatchObject({ trangThai: 'DA_TIEP_NHAN', dieuTra: { trangThai: 'DA_DUYET' } });

    // Còn hành động mở → không đóng; người có quyền đóng kèm lý do thì được, ghi vết.
    const err2 = await call('post', chief, `/an-toan/su-co/${r.id}/dong`, {}, 400);
    expect(err2.loi).toEqual(['Còn 1 hành động khắc phục chưa xong.']);
    await call('post', accountant, `/an-toan/su-co/${r.id}/dong`, { lyDoDongKhiConViec: 'x' }, 403);
    const closed = await call('post', chief, `/an-toan/su-co/${r.id}/dong`, { lyDoDongKhiConViec: 'Tồn tại theo dõi riêng (giả lập)' }, 201);
    expect(closed).toMatchObject({ trangThai: 'DONG', lyDoDongKhiConViec: 'Tồn tại theo dõi riêng (giả lập)' });
    expect(await t.prisma.auditLog.count({ where: { entityType: 'SafetyEvent', entityId: r.id, action: 'DONG' } })).toBe(1);
    // Đã đóng: không sửa; bổ sung bằng ghi chú có thời điểm.
    await call('put', chief, `/an-toan/su-co/${r.id}`, { moTa: 'sửa' }, 409);
    const noted = await call('post', chief, `/an-toan/su-co/${r.id}/ghi-chu`, { noiDung: 'Người bị nạn đã đi làm lại (giả lập)' }, 201);
    expect(noted.ghiChu).toHaveLength(1);

    // Suýt xảy ra nhẹ: tiếp nhận không cần điều tra, đóng ngay.
    const s = await report(foreman, { loai: 'SUYT_XAY_RA', moTa: 'Trượt chân (giả lập)' });
    expect(await call('post', officer, `/an-toan/su-co/${s.id}/tiep-nhan`, {}, 201)).toMatchObject({ canDieuTra: false });
    expect(await call('post', officer, `/an-toan/su-co/${s.id}/dong`, { ghiChu: 'Đã nhắc tổ (giả lập)' }, 201)).toMatchObject({ trangThai: 'DONG', lyDoDongKhiConViec: null });
  });

  it('TC M23 số 9 — lệnh dừng từ sự cố có safetyEventId; cho thi công lại như M2 (cần điều kiện và chứng cứ); sự cố gắn giấy phép thì giấy phép tạm dừng', async () => {
    const r = await report(engineer, { loai: 'SU_CO_CONG_TRINH', moTa: 'Nứt ván khuôn (giả lập)', mucDo: 'NGHIEM_TRONG' });
    await call('post', accountant, `/an-toan/su-co/${r.id}/lenh-dung`, {}, 403);
    const out = await call('post', chief, `/an-toan/su-co/${r.id}/lenh-dung`, {}, 201);
    expect(out.lenhDung).toMatchObject({ safetyEventId: r.id, projectId, wbsNodeId: null, status: 'DANG_DUNG' });
    expect(out.lenhDung.reason).toContain(r.so);
    expect(out.suCo.lenhDung).toHaveLength(1);
    await call('post', chief, `/lenh-dung/${out.lenhDung.id}/cho-thi-cong-lai`, { chungCu: 'Ảnh (giả lập)' }, 409);
    const cond = await api(t.app, chief).patch(`/lenh-dung/${out.lenhDung.id}`, { dieuKienThiCongLai: 'Gia cố ván khuôn (giả lập)' });
    expect(cond.status).toBe(200);
    const resumed = await api(t.app, chief).post(`/lenh-dung/${out.lenhDung.id}/cho-thi-cong-lai`, { chungCu: 'Biên bản kiểm tra (giả lập)' });
    expect(resumed.status).toBe(201);
    expect(resumed.body).toMatchObject({ status: 'DA_CHO_THI_CONG_LAI', safetyEventId: r.id });

    const workTypeId = (await t.prisma.hazardousWorkType.create({ data: { code: uniq('LV'), name: 'Cẩu lắp (giả lập)', needsJha: false, needsInspectedEquipment: false } })).id;
    const now = Date.now();
    const permit = await t.prisma.workPermit.create({
      data: { projectId, seq: 9001, number: 'GP-9001', workTypeId, location: 'Trụ T2 (giả lập)', validFrom: new Date(now - 3600_000), validTo: new Date(now + 3600_000), createdById: chief.id, status: 'DA_CAP', issuedById: officer.id, issuedAt: new Date(now - 3600_000) },
    });
    await report(engineer, { loai: 'SU_CO_THIET_BI', moTa: 'Cáp cẩu xơ (giả lập)', giayPhepId: permit.id });
    expect(await t.prisma.workPermit.findUniqueOrThrow({ where: { id: permit.id } })).toMatchObject({ status: 'TAM_DUNG' });
    expect((await t.prisma.workPermit.findUniqueOrThrow({ where: { id: permit.id } })).pauseReason).toMatch(/Có sự cố SC-\d{4} gắn giấy phép/);
  });

  it('TC M23 số 10 — PL-17: chi tiết nhạy cảm chỉ qua /nhay-cam cho người có quyền, có nhật ký truy cập; tên người báo ẩn danh', async () => {
    const r = await report(engineer, { loai: 'SO_CUU', moTa: 'Sơ cứu vết cắt (giả lập)', anTen: true });
    const person = await call('post', officer, `/an-toan/su-co/${r.id}/nguoi-lien-quan`, { hoTenNguoiNgoai: 'Người ngoài giả lập', donViNguoiNgoai: 'Đơn vị giả lập', vaiTro: 'NGUOI_BI_NAN' }, 201);
    await call('post', officer, `/an-toan/su-co/${r.id}/nguoi-lien-quan`, { hoTenNguoiNgoai: 'A', congNhanId: '11111111-1111-4111-8111-111111111111', vaiTro: 'KHAC' }, 400);
    const personId = person.nguoiLienQuan[0].id;
    const secret = 'VET-THUONG-BI-MAT-GIA-LAP';
    await call('put', chief, `/an-toan/su-co/nguoi-lien-quan/${personId}/nhay-cam`, { thuongTich: secret }, 403);
    await call('put', officer, `/an-toan/su-co/nguoi-lien-quan/${personId}/nhay-cam`, { thuongTich: secret, noiDieuTri: 'Trạm y tế giả lập', soNgayNghi: 2 }, 200);

    // Người không có SU_CO_NHAY_CAM_XEM: không đọc được qua mọi API; chỉ thấy "thông tin hạn chế".
    for (const u of [chief, accountant, engineer]) {
      await call('get', u, `/an-toan/su-co/${r.id}/nhay-cam`, undefined, 403);
      const detail = await call('get', u, `/an-toan/su-co/${r.id}`, undefined, 200);
      expect(JSON.stringify(detail)).not.toContain(secret);
      expect(detail.thongTinHanChe).toMatchObject({ noiDung: 'Có người bị thương — thông tin hạn chế.', xemDuoc: false });
      expect(JSON.stringify(await call('get', u, `/du-an/${projectId}/an-toan/su-co`, undefined, 200))).not.toContain(secret);
    }
    expect(JSON.stringify(await call('get', officer, `/an-toan/su-co/${r.id}`, undefined, 200))).not.toContain(secret);
    expect(JSON.stringify(await t.prisma.auditLog.findMany({ where: { entityType: 'SafetyEventSensitive' } }))).not.toContain(secret);

    const before = await t.prisma.accessLog.count({ where: { category: 'SU_CO_AN_TOAN', userId: officer.id } });
    const rows = await call('get', officer, `/an-toan/su-co/${r.id}/nhay-cam`, undefined, 200);
    expect(rows).toEqual([expect.objectContaining({ nguoiLienQuanId: personId, thuongTich: secret, soNgayNghi: 2 })]);
    await call('get', officer, `/an-toan/su-co/${r.id}/nhay-cam`, undefined, 200);
    expect(await t.prisma.accessLog.count({ where: { category: 'SU_CO_AN_TOAN', userId: officer.id } })).toBe(before + 2);

    // Ẩn tên: người có SU_CO_XU_LY thấy; người xem thường nhận null; người báo vẫn thấy chính mình.
    expect((await call('get', chief, `/an-toan/su-co/${r.id}`, undefined, 200)).nguoiBaoId).toBe(engineer.id);
    expect((await call('get', accountant, `/an-toan/su-co/${r.id}`, undefined, 200)).nguoiBaoId).toBeNull();
    expect((await call('get', accountant, `/du-an/${projectId}/an-toan/su-co`, undefined, 200)).find((x: { id: string }) => x.id === r.id).nguoiBaoId).toBeNull();
    expect((await call('get', engineer, `/an-toan/su-co/${r.id}`, undefined, 200)).nguoiBaoId).toBe(engineer.id);
  });

  it('TC M23 số 14 — quan sát chờ xác nhận không sinh tồn tại; xác nhận mới sinh; báo sai lưu lại để thống kê', async () => {
    const key = uniq('cam');
    const o = await call('post', chief, `/du-an/${projectId}/an-toan/quan-sat`, { nguon: 'CAMERA', khoaNguon: key, loai: 'KHONG_DOI_MU', thoiDiem: new Date().toISOString(), camera: 'Cam 1 (giả lập)', doTinCayPhanVan: 8700 }, 201);
    expect(o).toMatchObject({ trangThai: 'CHO_XAC_NHAN', laDeXuatCuaMay: true, tonTaiId: null });
    expect((await call('post', chief, `/du-an/${projectId}/an-toan/quan-sat`, { nguon: 'CAMERA', khoaNguon: key, loai: 'KHONG_DOI_MU', thoiDiem: new Date().toISOString() }, 201)).id).toBe(o.id);
    expect(await t.prisma.siteIssue.count({ where: { sourceType: 'CAMERA', sourceId: o.id } })).toBe(0);
    expect(await call('get', chief, `/du-an/${projectId}/an-toan/quan-sat-thong-ke`, undefined, 200)).toMatchObject({ xacNhan: 0, baoSai: 0, doChinhXacPhanVan: null });
    await call('post', accountant, `/an-toan/quan-sat/${o.id}/xac-nhan`, { ketQua: 'CHI_GHI_NHAN' }, 403);
    await call('post', chief, `/an-toan/quan-sat/${o.id}/xac-nhan`, { ketQua: 'TAO_TON_TAI' }, 400);
    const ok = await call('post', chief, `/an-toan/quan-sat/${o.id}/xac-nhan`, { ketQua: 'TAO_TON_TAI', tonTai: { tieuDe: 'Nhắc đội mũ (giả lập)', mucDo: 'NHE', hanSua: '2026-12-08', nguoiChiuTrachNhiem: 'Tổ 1 (giả lập)' } }, 201);
    expect(ok).toMatchObject({ trangThai: 'XAC_NHAN', ketQua: 'TAO_TON_TAI' });
    expect(await t.prisma.siteIssue.findUniqueOrThrow({ where: { id: ok.tonTaiId } })).toMatchObject({ sourceType: 'CAMERA', sourceId: o.id, kind: 'AN_TOAN' });
    await call('post', chief, `/an-toan/quan-sat/${o.id}/bao-sai`, {}, 409);

    const f = await call('post', chief, `/du-an/${projectId}/an-toan/quan-sat`, { nguon: 'CAMERA', loai: 'VAO_VUNG_CAM', thoiDiem: new Date().toISOString() }, 201);
    expect(await call('post', chief, `/an-toan/quan-sat/${f.id}/bao-sai`, { ghiChu: 'Bóng người là cọc tiêu (giả lập)' }, 201)).toMatchObject({ trangThai: 'BAO_SAI', tonTaiId: null, suCoId: null });
    const nm = await call('post', chief, `/du-an/${projectId}/an-toan/quan-sat`, { nguon: 'KHAC', loai: 'NGUOI_NGOAI_GIO', thoiDiem: new Date().toISOString() }, 201);
    const nmOk = await call('post', chief, `/an-toan/quan-sat/${nm.id}/xac-nhan`, { ketQua: 'SU_CO_SUYT_XAY_RA' }, 201);
    expect(await t.prisma.safetyEvent.findUniqueOrThrow({ where: { id: nmOk.suCoId } })).toMatchObject({ kind: 'SUYT_XAY_RA', status: 'MOI', projectId });
    expect(await call('get', chief, `/du-an/${projectId}/an-toan/quan-sat-thong-ke`, undefined, 200)).toMatchObject({ choXacNhan: 0, xacNhan: 2, baoSai: 1, doChinhXacPhanVan: 6667 });
    await call('get', outsider, `/du-an/${projectId}/an-toan/quan-sat`, undefined, 404);
  });

  it('nhắc AN_TOAN: sự cố chưa tiếp nhận quá 24 giờ — người có SU_CO_XU_LY; nghĩa vụ sắp hạn khi có', async () => {
    const r = await report(foreman, { loai: 'KHAC', moTa: 'Chưa ai nhận (giả lập)' });
    await t.prisma.safetyEvent.update({ where: { id: r.id }, data: { reportedAt: new Date(Date.now() - 30 * 3600_000) } });
    const ob = await t.prisma.safetyEventObligation.create({ data: { projectId, eventId: r.id, name: 'Nghĩa vụ thử (giả lập)', dueAt: new Date(Date.now() + 3600_000) } });
    const mine = await safetyReminders(t.prisma, (await loadUserContext(t.prisma, chief.id))!, new Date());
    expect(mine.map((i) => i.khoaId)).toEqual(expect.arrayContaining([`su-co-chua-tiep-nhan:${r.id}`, `nghia-vu-bao-cao:${ob.id}`]));
    const acc = await safetyReminders(t.prisma, (await loadUserContext(t.prisma, accountant.id))!, new Date());
    expect(acc.map((i) => i.khoaId)).not.toContain(`su-co-chua-tiep-nhan:${r.id}`);
  });
});
