// M31-2 (docs/64 mục 3.2, 3.3, 4.2, 4.3; kiểm thử M31 số 3, 4; PL-77, PL-78, PL-06 — chỉ CANH_BAO, CHUA-DOI-CHIEU): phiếu kiểm tra chất lượng
// trên bảng phiếu dùng chung với M23 (domain CHAT_LUONG, số KTCL-), thí nghiệm theo tuổi, nhắc THI_NGHIEM, gợi ý so yêu cầu người nhập, kết luận có
// tệp và quyền, đính chính, hồ sơ vật liệu. Dữ liệu giả lập.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_QUALITY_CONFIG } from '../../app/server/src/quality/quality-config.js';
import {
  machineSuggestion, numberOfQualityInspection, numberOfQualityTest, qualitySubmitProblems, requirementProblem, resultSlots, suggestOutcome, testReminderLevel, testStatusAfter,
} from '../../app/server/src/quality/quality-inspection-calc.js';
import { qualityTestReminders } from '../../app/server/src/quality/quality-reminders.js';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('M31-2: phép tính không cần cơ sở dữ liệu', () => {
  it('số phiếu KTCL-, số mẫu TN- theo dãy riêng', () => {
    expect(numberOfQualityInspection(1)).toBe('KTCL-0001');
    expect(numberOfQualityTest(12)).toBe('TN-0012');
  });

  it('TC M31 số 3 — gợi ý kết quả chung: có mục không đạt → KHONG_DAT; điều kiện gửi: chấm hết, ảnh mục không đạt, kết quả chung', () => {
    expect(suggestOutcome(['DAT', 'KHONG_AP_DUNG'])).toBe('DAT');
    expect(suggestOutcome(['DAT', 'KHONG_DAT'])).toBe('KHONG_DAT');
    const rows = [
      { sortOrder: 0, content: 'Cốt thép đúng thiết kế', photoRequired: true, result: 'KHONG_DAT', photoCount: 0 },
      { sortOrder: 1, content: 'Ván khuôn kín khít', photoRequired: true, result: null, photoCount: 0 },
      { sortOrder: 2, content: 'Vệ sinh hố móng', photoRequired: false, result: 'KHONG_DAT', photoCount: 0 },
    ];
    const p = qualitySubmitProblems(rows, null);
    expect(p).toHaveLength(3);
    expect(p[0]).toMatch(/Mục 1 .*phải có ảnh/);
    expect(p[1]).toMatch(/Mục 2 .*chưa chọn kết quả/);
    expect(p[2]).toMatch(/kết quả chung/);
  });

  it('TC M31 số 4 — dòng kết quả theo tuổi, ngày dự kiến theo ngày lịch (qua tháng, không trừ ngày nghỉ); không tuổi → một lần', () => {
    expect(resultSlots(d('2026-11-30'), [28, 7, 7])).toEqual([{ ageDays: 7, expectedDate: d('2026-12-07') }, { ageDays: 28, expectedDate: d('2026-12-28') }]);
    expect(resultSlots(d('2026-12-20'), [])).toEqual([{ ageDays: null, expectedDate: d('2026-12-20') }]);
  });

  it('TC M31 số 4 — gợi ý của máy chỉ so với yêu cầu người nhập: >=, <=, TRONG_KHOANG; trống → KHONG_SO (PL-78)', () => {
    expect(machineSuggestion('30.5', '>=', '30', null)).toBe('DAT');
    expect(machineSuggestion('29.99', '>=', '30', null)).toBe('KHONG_DAT');
    expect(machineSuggestion('30', '>=', '30', null)).toBe('DAT');
    expect(machineSuggestion('5', '<=', null, '5')).toBe('DAT');
    expect(machineSuggestion('5.0001', '<=', null, '5')).toBe('KHONG_DAT');
    expect(machineSuggestion('5.5', 'TRONG_KHOANG', '5', '6')).toBe('DAT');
    expect(machineSuggestion('6.1', 'TRONG_KHOANG', '5', '6')).toBe('KHONG_DAT');
    expect(machineSuggestion('4.9', 'TRONG_KHOANG', '5', '6')).toBe('KHONG_DAT');
    expect(machineSuggestion('7', null, null, null)).toBe('KHONG_SO');
    expect(machineSuggestion(null, '>=', '30', null)).toBe('KHONG_SO');
    expect(requirementProblem('TRONG_KHOANG', '6', '5')).toMatch(/Cận dưới/);
    expect(requirementProblem(null, '30', null)).toMatch(/kiểu so sánh/);
    expect(requirementProblem('>=', '30', null)).toBeNull();
  });

  it('TC M31 số 4 — mốc nhắc: còn 1 ngày hoặc đúng ngày → mốc 1; quá ngày → QUA_HAN; còn hơn 1 ngày → chưa nhắc', () => {
    expect(testReminderLevel(d('2026-12-05'), d('2026-12-07'))).toBeNull();
    expect(testReminderLevel(d('2026-12-06'), d('2026-12-07'))).toEqual({ kind: 'MOC', moc: 1, daysLeft: 1 });
    expect(testReminderLevel(d('2026-12-07'), d('2026-12-07'))).toEqual({ kind: 'MOC', moc: 1, daysLeft: 0 });
    expect(testReminderLevel(d('2026-12-09'), d('2026-12-07'))).toEqual({ kind: 'QUA_HAN', daysLeft: -2 });
  });

  it('trạng thái mẫu: mọi dòng hiện hành đã kết luận → CO_KET_QUA; đính chính tạo dòng chưa kết luận → về DA_GUI', () => {
    expect(testStatusAfter('DA_GUI', [{ conclusion: 'DAT', supersededAt: null }, { conclusion: null, supersededAt: null }])).toBe('DA_GUI');
    expect(testStatusAfter('DA_GUI', [{ conclusion: 'DAT', supersededAt: null }])).toBe('CO_KET_QUA');
    expect(testStatusAfter('CO_KET_QUA', [{ conclusion: 'DAT', supersededAt: new Date() }, { conclusion: null, supersededAt: null }])).toBe('DA_GUI');
  });
});

type Result = { id: string; mucId: string; ketQua: string | null };
type Inspection = { id: string; so: string; mien: string; trangThai: string; ketQuaChung: string | null; ketQuaChungGoiY: string; canhBao: string[]; goiYMoNcr: boolean; tonTaiTuMo: { id: string } | null; ketQua: Result[]; daCo?: boolean; daGui?: boolean };
type TestOut = {
  id: string; so: string; trangThai: string; ghiChuCongThuc: string; goiYMoNcr: boolean; goiYTraHang: boolean;
  ketQua: { id: string; tuoiNgay: number | null; ngayDuKien: string; giaTri: string | null; goiYCuaMay: string; ketLuan: string | null; daBiDinhChinh: boolean; thayChoId: string | null; lyDoDinhChinh: string | null }[];
};

describe.skipIf(!hasDatabase)('M31-2: phiếu kiểm tra chất lượng và thí nghiệm qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let director: TestUser;
  let chief: TestUser;
  let officer: TestUser;
  let engineer: TestUser; // kỹ thuật hiện trường: lập được, không kết luận
  let pierId: string;
  let checklistCode: string;
  let checklistId: string;
  let items: { id: string }[];
  let planId: string;
  let holdItemId: string;
  let checkItemId: string;
  let witnessItemId: string;
  let testItemId: string;

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body ?? {});
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const photo = async (entityType: string, entityId: string, by: TestUser, mime = 'image/jpeg') =>
    (await t.prisma.attachment.create({ data: { projectId, entityType, entityId, fileName: 'tep.jpg', mimeType: mime, size: 10, sha256: uniq('sha'), storageKey: uniq('key'), uploadedById: by.id } })).id;
  const setConfig = (tuMoNcrKhiKhongDat: boolean) => call('put', director, '/chat-luong/cau-hinh', { ...DEFAULT_QUALITY_CONFIG, tuMoNcrKhiKhongDat }, 200);
  const newInspection = (user: TestUser, body: object) => call('post', user, `/du-an/${projectId}/chat-luong/kiem-tra`, { khoaDongBo: uniq('khoa-ktcl'), ...body }, 201) as Promise<Inspection>;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (chất lượng M31-2)');
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    officer = await createUser(t.prisma, [{ role: 'CAN_BO_CHAT_LUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    pierId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'T3', name: 'Trụ T3 (giả lập)', kind: 'TRU' } })).id;
    // Mẫu phiếu nhóm CHAT_LUONG: chỉ người có CHAT_LUONG_MAU lập (chỉ huy trưởng không có).
    checklistCode = uniq('PKCL');
    const body = {
      ma: checklistCode, ten: 'Phiếu kiểm tra cốt thép bệ trụ (giả lập)', nhom: 'CHAT_LUONG', tanSuat: 'DOT_XUAT',
      cacMuc: [
        { noiDung: 'Cốt thép đúng chủng loại, đường kính theo bản vẽ', mucDo: 'TRUNG_BINH', batBuocAnh: true },
        { noiDung: 'Lớp bê tông bảo vệ đủ con kê', mucDo: 'NGHIEM_TRONG', batBuocAnh: false },
      ],
    };
    await call('post', chief, '/an-toan/mau-kiem-tra', body, 403);
    const tpl = await call('post', director, '/an-toan/mau-kiem-tra', body, 201);
    await call('post', director, `/an-toan/mau-kiem-tra/${tpl.id}/hieu-luc`, {}, 201);
    checklistId = tpl.id;
    items = tpl.cacMuc;
    // Kế hoạch: dòng mẫu kế hoạch ghi mã mẫu phiếu; mục 0 điểm dừng, mục 1 kiểm tra (bước sau), mục 2 chứng kiến, mục 3 thí nghiệm.
    const qpt = await t.prisma.qualityPlanTemplate.create({
      data: {
        code: uniq('QPT'), version: 1, name: 'Mẫu kế hoạch giả lập M31-2', status: 'HIEU_LUC', createdById: director.id,
        lines: { create: [{ sortOrder: 0, content: 'Kiểm tra cốt thép', kind: 'KIEM_TRA_HIEN_TRUONG', frequency: 'MOI_LAN', pointType: 'NOI_BO', performer: 'NHA_THAU', checklistTemplateCode: checklistCode }] },
      },
      include: { lines: true },
    });
    const plan = await t.prisma.qualityPlan.create({ data: { projectId, name: 'Kế hoạch giả lập M31-2', status: 'HIEU_LUC', createdById: officer.id } });
    planId = plan.id;
    const mk = (sortOrder: number, content: string, kind: 'KIEM_TRA_HIEN_TRUONG' | 'THI_NGHIEM_VAT_LIEU', pointType: 'DIEM_DUNG' | 'NOI_BO' | 'CHUNG_KIEN', extra: object = {}) =>
      t.prisma.qualityPlanItem.create({
        data: { projectId, planId, wbsNodeId: pierId, sortOrder, content, kind, frequency: 'THEO_SO_LAN', fixedCount: 2, pointType, performer: 'NHA_THAU', templateLineId: qpt.lines[0]!.id, templateCode: qpt.code, templateVersion: 1, ...extra },
      });
    holdItemId = (await mk(0, 'Nghiệm thu cốt thép trước khi đổ bê tông (điểm dừng)', 'KIEM_TRA_HIEN_TRUONG', 'DIEM_DUNG')).id;
    checkItemId = (await mk(1, 'Kiểm tra trước khi đổ bê tông', 'KIEM_TRA_HIEN_TRUONG', 'NOI_BO')).id;
    witnessItemId = (await mk(2, 'Kiểm tra bảo dưỡng bê tông (chứng kiến)', 'KIEM_TRA_HIEN_TRUONG', 'CHUNG_KIEN')).id;
    testItemId = (await mk(3, 'Nén mẫu bê tông', 'THI_NGHIEM_VAT_LIEU', 'NOI_BO')).id;
  });

  afterAll(async () => {
    if (t) await setConfig(false).catch(() => undefined);
    await t?.app.close();
  });

  it('TC M31 số 3 — dùng chung bảng phiếu với M23 (domain CHAT_LUONG), dãy số KTCL- riêng; khóa đồng bộ không nhân đôi; mẫu chất lượng không dùng cho phiếu an toàn', async () => {
    // Phiếu an toàn có sẵn của dự án (KT-0001) không làm lệch dãy KTCL-.
    await t.prisma.fieldInspection.create({ data: { projectId, seq: 1, number: 'KT-0001', templateId: randomUUID(), templateVersion: 1, group: 'AN_TOAN', inspectedAt: new Date(), inspectorId: chief.id, syncKey: uniq('kt'), createdById: chief.id } });
    await call('post', chief, `/du-an/${projectId}/an-toan/kiem-tra`, { khoaDongBo: uniq('khoa-kt'), mauId: checklistId }, 400);
    const key = uniq('khoa-ktcl');
    const a = (await call('post', engineer, `/du-an/${projectId}/chat-luong/kiem-tra`, { khoaDongBo: key, mucKeHoachId: checkItemId, viTri: 'Trụ T3 — đợt 1' }, 201)) as Inspection;
    expect(a).toMatchObject({ so: 'KTCL-0001', mien: 'CHAT_LUONG', trangThai: 'NHAP' });
    expect(a.ketQua.map((r) => r.mucId)).toEqual(items.map((i) => i.id));
    const again = (await call('post', engineer, `/du-an/${projectId}/chat-luong/kiem-tra`, { khoaDongBo: key, mucKeHoachId: checkItemId }, 201)) as Inspection;
    expect(again).toMatchObject({ id: a.id, daCo: true });
    expect(await t.prisma.fieldInspection.count({ where: { syncKey: key } })).toBe(1);
    // Người khác dùng lại khóa → xung đột, không lộ phiếu.
    await call('post', officer, `/du-an/${projectId}/chat-luong/kiem-tra`, { khoaDongBo: key, mucKeHoachId: checkItemId }, 409);
    // Danh sách an toàn không thấy phiếu chất lượng; danh sách chất lượng không thấy phiếu an toàn; đường dẫn an toàn không mở phiếu chất lượng.
    const safety = (await call('get', chief, `/du-an/${projectId}/an-toan/kiem-tra`, undefined, 200)) as { so: string }[];
    expect(safety.map((x) => x.so)).toEqual(['KT-0001']);
    const quality = (await call('get', officer, `/du-an/${projectId}/chat-luong/kiem-tra`, undefined, 200)) as { so: string }[];
    expect(quality.map((x) => x.so)).toEqual(['KTCL-0001']);
    await call('get', chief, `/an-toan/kiem-tra/${a.id}`, undefined, 404);
    // Mục thí nghiệm không lập phiếu kiểm tra.
    await call('post', engineer, `/du-an/${projectId}/chat-luong/kiem-tra`, { khoaDongBo: uniq('k'), mucKeHoachId: testItemId }, 400);
  });

  it('TC M31 số 3 — mục bắt buộc ảnh không có ảnh thì không gửi được; phải chọn kết quả chung; đã gửi không sửa; KHONG_DAT không tự mở NCR khi cấu hình tắt', async () => {
    await setConfig(false);
    const ins = await newInspection(engineer, { mucKeHoachId: checkItemId, viTri: 'Trụ T3 — đợt 2', ketQua: [{ mucId: items[0]!.id, ketQua: 'KHONG_DAT', ghiChu: 'Sai đường kính' }, { mucId: items[1]!.id, ketQua: 'DAT' }] });
    expect(ins.ketQuaChungGoiY).toBe('KHONG_DAT');
    const noPhoto = await call('post', engineer, `/chat-luong/kiem-tra/${ins.id}/gui`, { ketQuaChung: 'KHONG_DAT' }, 400);
    expect(noPhoto.loi).toEqual([expect.stringMatching(/Mục 1 .*phải có ảnh/)]);
    const pic = await photo('QualityInspection', ins.id, engineer);
    // Ảnh của phiếu khác không nhận.
    const other = await newInspection(engineer, { mucKeHoachId: checkItemId });
    const foreign = await photo('QualityInspection', other.id, engineer);
    await call('put', engineer, `/chat-luong/kiem-tra/${ins.id}`, { ketQua: [{ mucId: items[0]!.id, anhIds: [foreign] }] }, 400);
    await call('put', engineer, `/chat-luong/kiem-tra/${ins.id}`, { ketQua: [{ mucId: items[0]!.id, anhIds: [pic] }] }, 200);
    await call('put', officer, `/chat-luong/kiem-tra/${ins.id}`, { ghiChu: 'người khác sửa' }, 403);
    const missingOutcome = await call('post', engineer, `/chat-luong/kiem-tra/${ins.id}/gui`, {}, 400);
    expect(missingOutcome.loi).toEqual([expect.stringMatching(/kết quả chung/)]);
    const sent = (await call('post', engineer, `/chat-luong/kiem-tra/${ins.id}/gui`, { ketQuaChung: 'KHONG_DAT' }, 201)) as Inspection;
    expect(sent).toMatchObject({ trangThai: 'DA_GUI', ketQuaChung: 'KHONG_DAT', goiYMoNcr: true, tonTaiTuMo: null });
    await call('put', engineer, `/chat-luong/kiem-tra/${ins.id}`, { ghiChu: 'sửa sau gửi' }, 409);
    const resend = (await call('post', engineer, `/chat-luong/kiem-tra/${ins.id}/gui`, { ketQuaChung: 'DAT' }, 201)) as Inspection;
    expect(resend).toMatchObject({ daGui: true, ketQuaChung: 'KHONG_DAT' });
    expect(await t.prisma.siteIssue.count({ where: { sourceType: 'KIEM_TRA_CHAT_LUONG', sourceId: ins.id } })).toBe(0);
    expect((await t.prisma.attachment.findUniqueOrThrow({ where: { id: pic } })).evidenceLocked).toBe(true);
  });

  it('TC M31 số 3 — cấu hình chatLuong.tuMoNcrKhiKhongDat bật: KHONG_DAT tự mở đúng MỘT tồn tại chất lượng, gửi lại không mở thêm', async () => {
    await setConfig(true);
    try {
      const ins = await newInspection(engineer, { mucKeHoachId: checkItemId, viTri: 'Trụ T3 — đợt 3', ketQua: [{ mucId: items[0]!.id, ketQua: 'DAT' }, { mucId: items[1]!.id, ketQua: 'KHONG_DAT', nguoiChiuTrachNhiem: 'Tổ cốt thép số 2 (giả lập)' }] });
      const sent = (await call('post', engineer, `/chat-luong/kiem-tra/${ins.id}/gui`, { ketQuaChung: 'KHONG_DAT' }, 201)) as Inspection;
      expect(sent.tonTaiTuMo).not.toBeNull();
      expect(sent.goiYMoNcr).toBe(false);
      await call('post', engineer, `/chat-luong/kiem-tra/${ins.id}/gui`, { ketQuaChung: 'KHONG_DAT' }, 201);
      const issues = await t.prisma.siteIssue.findMany({ where: { sourceType: 'KIEM_TRA_CHAT_LUONG', sourceId: ins.id } });
      expect(issues).toHaveLength(1);
      expect(issues[0]).toMatchObject({ kind: 'CHAT_LUONG', severity: 'NGHIEM_TRONG', responsibleName: 'Tổ cốt thép số 2 (giả lập)', wbsNodeId: pierId, location: 'Trụ T3 — đợt 3' });
      expect(issues[0]!.number).toMatch(/^TT-\d{4}$/);
      // M31-3: tự mở là mở NCR — có bản ghi mở rộng NonConformance (số NCR-, nguồn phiếu, người xử lý mặc định là người lập phiếu).
      const nc = await t.prisma.nonConformance.findUniqueOrThrow({ where: { siteIssueId: issues[0]!.id } });
      expect(nc).toMatchObject({ fieldInspectionId: ins.id, handlerUserId: engineer.id, detectedBy: 'KIEM_TRA_NOI_BO' });
      expect(nc.number).toMatch(/^NCR-\d{4}$/);
      // Phiếu DAT không mở.
      const ok = await newInspection(engineer, { mucKeHoachId: checkItemId, viTri: 'Trụ T3 — đợt 4', ketQua: [{ mucId: items[0]!.id, ketQua: 'DAT' }, { mucId: items[1]!.id, ketQua: 'DAT' }] });
      await call('post', engineer, `/chat-luong/kiem-tra/${ok.id}/gui`, { ketQuaChung: 'DAT' }, 201);
      expect(await t.prisma.siteIssue.count({ where: { sourceType: 'KIEM_TRA_CHAT_LUONG', sourceId: ok.id } })).toBe(0);
    } finally {
      await setConfig(false);
    }
  });

  it('PL-77 (CANH_BAO) — điểm dừng phía trước chưa chấp thuận ở cùng vị trí/đợt → cảnh báo trên phiếu (không chặn); có chấp thuận thì hết; điểm chứng kiến nhắc mời TVGS', async () => {
    const warned = await newInspection(engineer, { mucKeHoachId: checkItemId, viTri: 'Trụ T5 — đợt 1' });
    expect(warned.canhBao).toEqual([expect.stringMatching(/PL-77.*chưa có chấp thuận điểm dừng.*Nghiệm thu cốt thép.*Trụ T5 — đợt 1/)]);
    await t.prisma.qualityHoldRelease.create({
      data: { projectId, planItemId: holdItemId, location: 'trụ t5 —  đợt 1', locationKey: 'trụ t5 — đợt 1', result: 'CHAP_THUAN', decidedAt: new Date(), onBehalf: true, approverName: 'TVGS giả lập', recordedById: officer.id },
    });
    const clear = await newInspection(engineer, { mucKeHoachId: checkItemId, viTri: 'Trụ T5 — Đợt 1' });
    expect(clear.canhBao.filter((w) => w.includes('PL-77'))).toEqual([]);
    // Phiếu nháp cũ cập nhật cảnh báo khi sửa.
    const refreshed = (await call('put', engineer, `/chat-luong/kiem-tra/${warned.id}`, { ghiChu: 'đã có chấp thuận' }, 200)) as Inspection;
    expect(refreshed.canhBao).toEqual([]);
    const witness = await newInspection(engineer, { mucKeHoachId: witnessItemId, viTri: 'Trụ T5 — đợt 1' });
    expect(witness.canhBao).toEqual([expect.stringMatching(/điểm chứng kiến/)]);
    const invited = await newInspection(engineer, { mucKeHoachId: witnessItemId, viTri: 'Trụ T5 — đợt 1', moiTvgs: true });
    expect(invited.canhBao).toEqual([]);
    // Thiết bị đo phải có trong danh mục công cụ dụng cụ.
    await call('post', engineer, `/du-an/${projectId}/chat-luong/kiem-tra`, { khoaDongBo: uniq('k'), mucKeHoachId: checkItemId, thietBiDoIds: [randomUUID()] }, 400);
  });

  it('TC M31 số 1 (nối M31-2) — kế hoạch đếm "đã làm" theo phiếu đạt và mẫu thí nghiệm có kết luận', async () => {
    const plan = (await call('get', officer, `/chat-luong/ke-hoach/${planId}`, undefined, 200)) as { cacMuc: { id: string; daLam: number }[] };
    const check = plan.cacMuc.find((i) => i.id === checkItemId)!;
    // Một phiếu DAT đã gửi ở bài trên (đợt 4); phiếu KHONG_DAT không tính.
    expect(check.daLam).toBe(1);
  });

  it('TC M31 số 4 — thí nghiệm: sinh dòng theo tuổi; nhắc THI_NGHIEM trước 1 ngày và quá hạn không trùng; kết luận cần quyền và tệp; đã kết luận không sửa, đính chính tạo dòng mới', async () => {
    const type = await t.prisma.qualityTestType.create({ data: { code: uniq('NEN'), name: 'Nén mẫu bê tông (giả lập)', resultUnit: 'MPa', agesDays: [28, 7], createdById: director.id } });
    const base = { loaiThiNghiemId: type.id, mucKeHoachId: testItemId, soHieuMau: 'T3-Đ1-01', ngayLayMau: '2026-11-30', viTriLayMau: 'Bệ trụ T3', phongThiNghiemHienTruong: true };
    await call('post', engineer, `/du-an/${projectId}/chat-luong/thi-nghiem`, { ...base, tvgsChungKien: true }, 400); // chứng kiến phải có tên
    const created = (await call('post', engineer, `/du-an/${projectId}/chat-luong/thi-nghiem`, base, 201)) as TestOut;
    expect(created.so).toBe('TN-0001');
    expect(created.ghiChuCongThuc).toMatch(/chưa đối chiếu/);
    expect(created.ketQua.map((r) => [r.tuoiNgay, r.ngayDuKien])).toEqual([[7, '2026-12-07'], [28, '2026-12-28']]);
    const [r7, r28] = created.ketQua;

    // Nhắc: 06/12 (giờ VN) → mốc 1 cho tuổi 7; 05/12 → chưa; 09/12 → quá hạn; hai lần xem cùng ngày cùng khóa.
    const ctx = (await loadUserContext(t.prisma, officer.id))!;
    const mine = async (at: string) => (await qualityTestReminders(t.prisma, ctx, new Date(at))).filter((x) => x.id === r7!.id);
    expect(await mine('2026-12-04T20:00:00.000Z')).toEqual([]); // 05/12 03:00 giờ VN
    const day6 = await mine('2026-12-06T03:00:00.000Z');
    expect(day6).toHaveLength(1);
    expect(day6[0]).toMatchObject({ loai: 'THI_NGHIEM', muc: { kind: 'MOC', moc: 1 }, khoaId: `${created.id}:7` });
    expect(await mine('2026-12-06T09:00:00.000Z')).toEqual(day6);
    const late = await mine('2026-12-09T03:00:00.000Z');
    expect(late).toMatchObject([{ muc: { kind: 'QUA_HAN' } }]);
    // Người không có quyền chất lượng ở dự án không nhận.
    const outsider = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    expect((await qualityTestReminders(t.prisma, (await loadUserContext(t.prisma, outsider.id))!, new Date('2026-12-09T03:00:00.000Z'))).filter((x) => x.id === r7!.id)).toEqual([]);

    await call('post', engineer, `/chat-luong/thi-nghiem/${created.id}/gui`, undefined, 201);
    await call('put', engineer, `/chat-luong/thi-nghiem-ket-qua/${r7!.id}`, { giaTri: '31.2', kieuSoSanh: 'TRONG_KHOANG', yeuCauToiThieu: '35', yeuCauToiDa: '30' }, 400);
    const entered = (await call('put', engineer, `/chat-luong/thi-nghiem-ket-qua/${r7!.id}`, { giaTri: '31.2', ngayCoKetQua: '2026-12-07', kieuSoSanh: '>=', yeuCauToiThieu: '30' }, 200)) as TestOut;
    expect(entered.ketQua[0]).toMatchObject({ giaTri: '31.2', goiYCuaMay: 'DAT', ketLuan: null });
    // Có giá trị thì hết nhắc.
    expect(await mine('2026-12-09T03:00:00.000Z')).toEqual([]);

    const file = await photo('QualityTest', created.id, engineer, 'application/pdf');
    await call('post', engineer, `/chat-luong/thi-nghiem-ket-qua/${r7!.id}/ket-luan`, { ketLuan: 'DAT', tepId: file }, 403);
    await call('post', officer, `/chat-luong/thi-nghiem-ket-qua/${r7!.id}/ket-luan`, { ketLuan: 'DAT' }, 400);
    await call('post', officer, `/chat-luong/thi-nghiem-ket-qua/${r28!.id}/ket-luan`, { ketLuan: 'DAT', tepId: file }, 400); // chưa có giá trị
    const done = (await call('post', officer, `/chat-luong/thi-nghiem-ket-qua/${r7!.id}/ket-luan`, { ketLuan: 'DAT', tepId: file, soPhieuKetQua: 'PKQ-01 (giả lập)' }, 201)) as TestOut;
    expect(done.ketQua[0]).toMatchObject({ ketLuan: 'DAT', goiYCuaMay: 'DAT' });
    expect(done.trangThai).toBe('DA_GUI'); // còn tuổi 28
    await call('put', engineer, `/chat-luong/thi-nghiem-ket-qua/${r7!.id}`, { giaTri: '29' }, 409);
    await call('post', officer, `/chat-luong/thi-nghiem-ket-qua/${r7!.id}/ket-luan`, { ketLuan: 'KHONG_DAT', tepId: file }, 409);

    // Đính chính: dòng mới thay thế, dòng cũ giữ và gạch.
    await call('post', officer, `/chat-luong/thi-nghiem-ket-qua/${r7!.id}/dinh-chinh`, { giaTri: '28.5' }, 400); // thiếu lý do
    const corrected = (await call('post', officer, `/chat-luong/thi-nghiem-ket-qua/${r7!.id}/dinh-chinh`, { lyDo: 'Nhập nhầm giá trị (giả lập)', giaTri: '28.5' }, 201)) as TestOut;
    const old = corrected.ketQua.find((r) => r.id === r7!.id)!;
    const fresh = corrected.ketQua.find((r) => r.thayChoId === r7!.id)!;
    expect(old).toMatchObject({ daBiDinhChinh: true, ketLuan: 'DAT', giaTri: '31.2' });
    expect(fresh).toMatchObject({ tuoiNgay: 7, ngayDuKien: '2026-12-07', giaTri: '28.5', ketLuan: null, goiYCuaMay: 'KHONG_DAT', lyDoDinhChinh: 'Nhập nhầm giá trị (giả lập)' });
    await call('post', officer, `/chat-luong/thi-nghiem-ket-qua/${r7!.id}/dinh-chinh`, { lyDo: 'lần hai' }, 409);

    // Kết luận đủ các dòng hiện hành → CO_KET_QUA; kế hoạch đếm mẫu có kết luận.
    await call('put', engineer, `/chat-luong/thi-nghiem-ket-qua/${r28!.id}`, { giaTri: '36', kieuSoSanh: '>=', yeuCauToiThieu: '30' }, 200);
    await call('post', officer, `/chat-luong/thi-nghiem-ket-qua/${fresh.id}/ket-luan`, { ketLuan: 'CHO_DANH_GIA_THEM', tepId: file }, 201);
    const final = (await call('post', chief, `/chat-luong/thi-nghiem-ket-qua/${r28!.id}/ket-luan`, { ketLuan: 'DAT', tepId: file }, 201)) as TestOut;
    expect(final.trangThai).toBe('CO_KET_QUA');
    await call('post', engineer, `/chat-luong/thi-nghiem/${created.id}/huy`, { lyDo: 'thử hủy' }, 409);
    const plan = (await call('get', officer, `/chat-luong/ke-hoach/${planId}`, undefined, 200)) as { cacMuc: { id: string; daLam: number }[] };
    expect(plan.cacMuc.find((i) => i.id === testItemId)!.daLam).toBe(1);
  });

  it('TC M31 số 4 — thí nghiệm vật liệu đầu vào KHONG_DAT cập nhật hồ sơ vật liệu (PL-06), gợi ý mở NCR và trả hàng; phòng thí nghiệm phải có vai trò PHONG_THI_NGHIEM', async () => {
    const material = await t.prisma.material.create({ data: { code: uniq('THEP'), name: 'Thép D20 giả lập', unit: 'tấn' } });
    const dossier = await t.prisma.materialDossier.create({ data: { projectId, seq: 1, number: 'HSVL-0001', materialId: material.id, lotNumber: 'LO-01 (giả lập)', acceptanceRecordIds: [], createdById: chief.id } });
    const type = await t.prisma.qualityTestType.create({ data: { code: uniq('KEO'), name: 'Kéo thép (giả lập)', resultUnit: 'MPa', agesDays: [], createdById: director.id } });
    const notLab = await t.prisma.partner.create({ data: { code: uniq('DT'), name: 'Nhà cung cấp giả lập', roles: ['NHA_CUNG_CAP'] } });
    const lab = await t.prisma.partner.create({ data: { code: uniq('PTN'), name: 'Phòng thí nghiệm giả lập', roles: ['PHONG_THI_NGHIEM'] } });
    const base = { loaiThiNghiemId: type.id, soHieuMau: 'THEP-01', ngayLayMau: '2026-12-01', viTriLayMau: 'Bãi tập kết thép', hoSoVatLieuId: dossier.id };
    await call('post', engineer, `/du-an/${projectId}/chat-luong/thi-nghiem`, { ...base, phongThiNghiemId: notLab.id }, 400);
    const created = (await call('post', engineer, `/du-an/${projectId}/chat-luong/thi-nghiem`, { ...base, phongThiNghiemId: lab.id }, 201)) as TestOut;
    expect(created.ketQua).toHaveLength(1);
    expect(created.ketQua[0]).toMatchObject({ tuoiNgay: null, ngayDuKien: '2026-12-01', goiYCuaMay: 'KHONG_SO' });
    const row = created.ketQua[0]!;
    await call('put', engineer, `/chat-luong/thi-nghiem-ket-qua/${row.id}`, { giaTri: '380' }, 200);
    const file = await photo('QualityTest', created.id, engineer, 'application/pdf');
    const out = (await call('post', officer, `/chat-luong/thi-nghiem-ket-qua/${row.id}/ket-luan`, { ketLuan: 'KHONG_DAT', tepId: file }, 201)) as TestOut;
    expect(out).toMatchObject({ trangThai: 'CO_KET_QUA', goiYMoNcr: true, goiYTraHang: true });
    expect(out.ketQua[0]!.goiYCuaMay).toBe('KHONG_SO');
    expect((await t.prisma.materialDossier.findUniqueOrThrow({ where: { id: dossier.id } })).testResult).toBe('KHONG_DAT');
    // Không tự mở NCR từ thí nghiệm.
    // Đếm trong dự án của bài (cơ sở dữ liệu kiểm thử dùng chung; bộ giả lập GL-8c có NCR mở từ thí nghiệm ở dự án khác).
    expect(await t.prisma.siteIssue.count({ where: { projectId, sourceType: 'THI_NGHIEM' } })).toBe(0);
  });
});
