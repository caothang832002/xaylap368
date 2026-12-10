// SX-6 (docs/73): bảng mức sẵn sàng hồ sơ thanh toán — thiếu gì, ai đang giữ, quá hạn bao lâu, thời gian duyệt trung bình.
// Máy chủ tính; ngưỡng quá hạn là cấu hình `mucSanSangHoSo` (mặc định hợp lý, không phải quy định); danh mục hồ sơ của M4-3
// (PL-03, CHUA-DOI-CHIEU). Bảng chỉ để xem, không có số tiền, không đổi trạng thái kỳ.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptanceWaitTiming, averageDays, compareReadiness, defaultReadinessConfig, READINESS_SETTING_KEY, readinessTiming, stageStart, summarize, summarizeAcceptance, wholeDays, type PeriodTimes,
} from '../../app/server/src/payments/dossier-readiness.js';
import { DOSSIER_SETTING_KEY } from '../../app/server/src/payments/payment-dossier.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const D = (s: string) => new Date(s);
const base = (change: Partial<PeriodTimes>): PeriodTimes => ({
  status: 'NHAP', toDate: D('2026-11-30T00:00:00Z'), createdAt: D('2026-11-25T08:00:00Z'), submittedAt: null, approvedAt: null, sentDate: null, acceptedAt: null, paymentDueDate: null, ...change,
});

describe('SX-6: hàm thuần', () => {
  const cfg = defaultReadinessConfig();

  it('ngưỡng mặc định là cấu hình hợp lý cho từng khâu; số ngày trọn làm tròn xuống, không âm', () => {
    expect(cfg).toEqual({ soNgayToiDa: { NHAP: 10, CHO_DUYET: 3, DA_DUYET: 3, DA_GUI: 30, DUOC_CHAP_NHAN: 7 }, soNgayXetTrungBinh: 180, soNgayChoKyNghiemThu: 5 });
    expect(wholeDays(D('2026-12-01T00:00:00Z'), D('2026-12-03T23:59:00Z'))).toBe(2);
    expect(wholeDays(D('2026-12-05T00:00:00Z'), D('2026-12-03T00:00:00Z'))).toBe(0);
  });

  it('mốc bắt đầu giữ theo khâu: đang lập tính từ ngày cuối kỳ (hoặc ngày tạo nếu muộn hơn); chờ duyệt từ lúc cấp hiện tại bắt đầu chờ', () => {
    expect(stageStart(base({}), null)).toEqual(D('2026-11-30T00:00:00Z'));
    expect(stageStart(base({ createdAt: D('2026-12-02T09:00:00Z') }), null)).toEqual(D('2026-12-02T09:00:00Z'));
    const submitted = base({ status: 'CHO_DUYET', submittedAt: D('2026-12-03T00:00:00Z') });
    expect(stageStart(submitted, null)).toEqual(D('2026-12-03T00:00:00Z'));
    expect(stageStart(submitted, D('2026-12-05T00:00:00Z'))).toEqual(D('2026-12-05T00:00:00Z')); // đã qua cấp 1, đang chờ cấp 2
    expect(stageStart(base({ status: 'DA_DUYET', approvedAt: D('2026-12-06T00:00:00Z') }), null)).toEqual(D('2026-12-06T00:00:00Z'));
    expect(stageStart(base({ status: 'DA_GUI', sentDate: D('2026-12-07T00:00:00Z') }), null)).toEqual(D('2026-12-07T00:00:00Z'));
    expect(stageStart(base({ status: 'DUOC_CHAP_NHAN', acceptedAt: D('2026-12-08T00:00:00Z') }), null)).toEqual(D('2026-12-08T00:00:00Z'));
  });

  it('quá hạn so với ngưỡng cấu hình; đã gửi mà kế toán đã ghi hạn thanh toán (M5-2) thì dùng hạn đó; ngưỡng 0 là không xét', () => {
    const now = D('2026-12-14T12:00:00Z');
    const drafting = readinessTiming(base({}), null, cfg, now);
    expect(drafting).toMatchObject({ soNgayGiu: 14, nguonHan: 'CAU_HINH', quaHan: true, soNgayQuaHan: 4 });
    expect(drafting.han).toEqual(D('2026-12-10T00:00:00Z'));
    expect(readinessTiming(base({}), null, cfg, D('2026-12-09T23:00:00Z'))).toMatchObject({ quaHan: false, soNgayQuaHan: 0 });
    // Vừa quá hạn vài giờ vẫn tính 1 ngày quá hạn để không lẫn với "chưa quá hạn".
    expect(readinessTiming(base({}), null, cfg, D('2026-12-10T05:00:00Z'))).toMatchObject({ quaHan: true, soNgayQuaHan: 1 });

    const sent = base({ status: 'DA_GUI', sentDate: D('2026-11-01T00:00:00Z') });
    expect(readinessTiming(sent, null, cfg, now)).toMatchObject({ nguonHan: 'CAU_HINH', quaHan: true, soNgayQuaHan: 13 });
    const withDue = readinessTiming({ ...sent, paymentDueDate: D('2026-12-20T00:00:00Z') }, null, cfg, now);
    expect(withDue).toMatchObject({ nguonHan: 'HAN_THANH_TOAN', quaHan: false, soNgayGiu: 43 });
    expect(withDue.han).toEqual(D('2026-12-20T00:00:00Z'));

    const off = { ...cfg, soNgayToiDa: { ...cfg.soNgayToiDa, NHAP: 0 } };
    expect(readinessTiming(base({}), null, off, now)).toMatchObject({ han: null, nguonHan: null, quaHan: false, soNgayQuaHan: 0, soNgayGiu: 14 });
  });

  it('thời gian trung bình (ngày, một chữ số lẻ) chỉ tính các khoảng đủ mốc, kết thúc trong cửa sổ cấu hình; không có mẫu thì null', () => {
    const now = D('2026-12-10T00:00:00Z');
    const spans = [
      { from: D('2026-12-01T00:00:00Z'), to: D('2026-12-03T00:00:00Z') }, // 2 ngày
      { from: D('2026-11-01T00:00:00Z'), to: D('2026-11-04T12:00:00Z') }, // 3,5 ngày
      { from: D('2026-11-01T00:00:00Z'), to: null }, // chưa xong: bỏ
      { from: null, to: D('2026-11-05T00:00:00Z') }, // thiếu mốc: bỏ
      { from: D('2025-01-01T00:00:00Z'), to: D('2025-02-01T00:00:00Z') }, // ngoài cửa sổ 180 ngày: bỏ
    ];
    expect(averageDays(spans, now, 180)).toEqual({ soNgay: 2.8, soKy: 2 });
    expect(averageDays([], now, 180)).toEqual({ soNgay: null, soKy: 0 });
  });

  it('xếp quá hạn nhiều nhất lên đầu, rồi thiếu nhiều tài liệu, rồi giữ lâu; đếm tổng hợp', () => {
    const row = (soNgayQuaHan: number, thieu: number, soNgayGiu: number) => ({ thieu: Array.from({ length: thieu }, (_, i) => `TL${i}`), timing: { batDauGiu: D('2026-12-01T00:00:00Z'), soNgayGiu, han: null, nguonHan: null, soNgayQuaHan, quaHan: soNgayQuaHan > 0 } });
    const rows = [row(0, 0, 3), row(0, 2, 1), row(5, 0, 9), row(0, 2, 6)];
    expect([...rows].sort(compareReadiness).map((r) => [r.timing.soNgayQuaHan, r.thieu.length, r.timing.soNgayGiu])).toEqual([[5, 0, 9], [0, 2, 6], [0, 2, 1], [0, 0, 3]]);
    expect(summarize(rows)).toEqual({ tongKy: 4, kyDuHoSo: 2, kyThieuHoSo: 2, kyQuaHan: 1 });
  });

  it('SX-6c: biên bản nghiệm thu chờ ký tính từ lúc trình ký (không có thì lúc lập), quá hạn theo ngưỡng cấu hình; 0 là không xét', () => {
    const now = D('2026-12-10T12:00:00Z');
    const late = acceptanceWaitTiming(D('2026-12-01T00:00:00Z'), D('2026-11-28T00:00:00Z'), 5, now);
    expect(late).toMatchObject({ soNgayGiu: 9, nguonHan: 'CAU_HINH', quaHan: true, soNgayQuaHan: 4 });
    expect(late.han).toEqual(D('2026-12-06T00:00:00Z'));
    expect(acceptanceWaitTiming(null, D('2026-12-08T00:00:00Z'), 5, now)).toMatchObject({ soNgayGiu: 2, quaHan: false, soNgayQuaHan: 0 });
    expect(acceptanceWaitTiming(D('2026-12-01T00:00:00Z'), D('2026-12-01T00:00:00Z'), 0, now)).toMatchObject({ han: null, nguonHan: null, quaHan: false, soNgayGiu: 9 });
    expect(summarizeAcceptance([{ thieu: ['TU_VAN_GIAM_SAT'], timing: late }, { thieu: [], timing: { ...late, quaHan: false, soNgayQuaHan: 0 } }])).toEqual({ tongBienBan: 2, bienBanQuaHan: 1 });
  });
});

describe.skipIf(!hasDatabase)('SX-6: bảng mức sẵn sàng hồ sơ (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let editor: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let admin: TestUser;
  let outsider: TestUser;
  let contractId: string;
  let draft: string;
  let waiting: string;
  let sent: string;
  let lineA: string;

  const step = (user: TestUser, id: string, action: string, body: object = {}) => api(t.app, user).post(`/thanh-toan/ky/${id}/${action}`, body);

  beforeAll(async () => {
    t = await createTestApp();
    await t.prisma.appSetting.deleteMany({ where: { key: { in: [READINESS_SETTING_KEY, DOSSIER_SETTING_KEY] } } });
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (sẵn sàng hồ sơ)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (sẵn sàng hồ sơ)');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    outsider = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: otherProjectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (sẵn sàng hồ sơ)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập, sẵn sàng hồ sơ)', ['THANH_VIEN_LIEN_DANH'], true);
    const main = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-SS-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH', thuTu: 1 }],
    });
    contractId = main.id;
    lineA = (await api(t.app, editor).post(`/phien-ban/${main.versions[0].id}/boq`, { phanId: main.parts[0].id, maHieu: 'AF.SS-01', noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000' }).expect(201)).body.lineKey;
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    // Chủ đầu tư đã nghiệm thu 100 m3 (biên bản đã ký) để kỳ có khối lượng thanh toán được.
    const chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    await api(t.app, chief).put(`/du-an/${projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } }).expect(200);
    const record = await api(t.app, engineer).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, { hopDongId: contractId, loai: 'CONG_VIEC', so: 'BB-SS-1', ngay: '2026-08-20', viTri: 'Trụ T2', ketLuan: 'DAT', tonTai: null, dong: [{ dongBoqKey: lineA, khoiLuong: '100' }] }).expect(201);
    await api(t.app, engineer).post(`/nghiem-thu/bien-ban/${record.body.id}/trinh-ky`).expect(201);
    await api(t.app, chief).post(`/nghiem-thu/bien-ban/${record.body.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' }).expect(201);

    const create = async (tuNgay: string, denNgay: string) => (await api(t.app, editor).post(`/hop-dong/${contractId}/thanh-toan/ky`, { tuNgay, denNgay }).expect(201)).body.id as string;
    const fill = async (id: string) => { const r = await api(t.app, editor).put(`/thanh-toan/ky/${id}`, { dong: [{ dongBoqKey: lineA, khoiLuong: '10' }] }); if (r.status !== 200) throw new Error(JSON.stringify(r.body)); };
    // Kỳ 1: trình, duyệt thật qua luồng; rồi đặt mốc gửi (hợp đồng chưa xác nhận quy định áp dụng nên không gửi qua API được — PL-13).
    sent = await create('2026-08-01', '2026-08-31');
    await fill(sent);
    await step(editor, sent, 'trinh-duyet').expect(201);
    await step(director, sent, 'duyet', { dongY: true }).expect(201);
    const now = Date.now();
    await t.prisma.paymentPeriod.update({
      where: { id: sent },
      data: { status: 'DA_GUI', submittedAt: new Date(now - 50 * 86_400_000), approvedAt: new Date(now - 48 * 86_400_000), sentDate: new Date(now - 40 * 86_400_000) },
    });
    // Kỳ 2: đang chờ giám đốc dự án duyệt. Kỳ 3: đang lập.
    waiting = await create('2026-09-01', '2026-09-30');
    await fill(waiting);
    await step(editor, waiting, 'trinh-duyet').expect(201);
    draft = await create('2026-10-01', '2026-10-31');
    // Kỳ 3 tạo ngay sau ngày cuối kỳ (mốc tính giữ là ngày cuối kỳ hoặc ngày tạo, lấy ngày muộn hơn).
    await t.prisma.paymentPeriod.update({ where: { id: draft }, data: { createdAt: new Date('2026-11-01T02:00:00Z') } });
    await t.prisma.user.update({ where: { id: editor.id }, data: { fullName: 'Người lập giả lập (SX-6)' } });
    await t.prisma.user.update({ where: { id: director.id }, data: { fullName: 'Giám đốc dự án giả lập (SX-6)' } });
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: { in: [READINESS_SETTING_KEY, DOSSIER_SETTING_KEY] } } });
    await t?.close();
  });

  it('liệt kê kỳ đang mở của dự án: thiếu tài liệu gì, khâu, ai đang giữ, quá hạn; không có số tiền', async () => {
    const res = (await api(t.app, editor).get(`/muc-san-sang-ho-so?duAnId=${projectId}`).expect(200)).body;
    expect(res.ky.map((k: { kyId: string }) => k.kyId).sort()).toEqual([draft, waiting, sent].sort());
    const byId = (id: string) => res.ky.find((k: { kyId: string }) => k.kyId === id);

    // Kỳ 3 đang lập: ngày cuối kỳ 31/10 đã qua quá 10 ngày → quá hạn; người giữ là người lập.
    expect(byId(draft)).toMatchObject({ trangThai: 'NHAP', khau: 'Đang lập hồ sơ', duHoSo: false, thieu: ['Biên bản nghiệm thu khối lượng của kỳ (đã ký)'], quaHan: true, nguonHan: 'CAU_HINH', dangGiu: { vaiTro: 'Người lập kỳ', nguoi: ['Người lập giả lập (SX-6)'] }, hopDong: { so: 'HĐ-SS-01' }, duAn: { id: projectId } });
    expect(byId(draft).soNgayQuaHan).toBeGreaterThan(0);
    // Kỳ 2 chờ duyệt: người giữ là người duyệt cấp hiện tại (giám đốc dự án), tính từ lúc cấp bắt đầu chờ.
    // Quản trị toàn công ty cũng duyệt được nên đứng sau; tên hiện tối đa 5, còn lại ghi số người khác.
    expect(byId(waiting)).toMatchObject({ trangThai: 'CHO_DUYET', dangGiu: { vaiTro: 'Người duyệt cấp 1' }, soNgayGiu: 0, quaHan: false });
    expect(byId(waiting).dangGiu.nguoi[0]).toBe('Giám đốc dự án giả lập (SX-6)');
    expect(byId(waiting).dangGiu.nguoi.length).toBeLessThanOrEqual(5);
    expect(byId(draft).dangGiu.soNguoiKhac).toBe(0);
    // Kỳ 1 đã gửi 40 ngày, chưa có hạn thanh toán do kế toán ghi → ngưỡng 30 ngày, quá hạn 10 ngày; người giữ là bên giao thầu.
    expect(byId(sent)).toMatchObject({ trangThai: 'DA_GUI', soNgayGiu: 40, quaHan: true, soNgayQuaHan: 10, dangGiu: { vaiTro: 'Bên giao thầu', nguoi: ['Chủ đầu tư giả lập (sẵn sàng hồ sơ)'] } });
    // Quá hạn nhiều nhất lên đầu.
    expect(res.ky[0].soNgayQuaHan).toBeGreaterThanOrEqual(res.ky[1].soNgayQuaHan);
    expect(res.tongHop).toMatchObject({ tongKy: 3, kyQuaHan: 2 });
    // Thời gian trung bình: kỳ 1 trình → duyệt 2 ngày, gửi chưa được chấp nhận nên khâu đó chưa có mẫu.
    expect(res.trungBinh.trinhDenDuyet).toEqual({ soNgay: 2, soKy: 1 });
    expect(res.trungBinh.guiDenChapNhan).toEqual({ soNgay: null, soKy: 0 });
    expect(res.ghiChu).toContain('CHUA-DOI-CHIEU');
    expect(JSON.stringify(res)).not.toMatch(/2500000|25000000|giaTri|soTien/);
  });

  it('gắn đủ tài liệu thì kỳ hết thiếu; đã gửi mà kế toán ghi hạn thanh toán thì quá hạn tính theo hạn đó', async () => {
    await api(t.app, editor).put(`/thanh-toan/ky/${draft}/ho-so/BIEN_BAN_NGHIEM_THU`, { khongApDung: true, ghiChu: 'Kỳ chưa có khối lượng (giả lập)' }).expect(200);
    await t.prisma.paymentPeriod.update({ where: { id: sent }, data: { paymentDueDate: new Date(Date.now() + 5 * 86_400_000) } });
    const res = (await api(t.app, director).get(`/muc-san-sang-ho-so?duAnId=${projectId}`).expect(200)).body;
    const byId = (id: string) => res.ky.find((k: { kyId: string }) => k.kyId === id);
    expect(byId(draft)).toMatchObject({ duHoSo: true, thieu: [] });
    expect(byId(sent)).toMatchObject({ quaHan: false, soNgayQuaHan: 0, nguonHan: 'HAN_THANH_TOAN' });
    await t.prisma.paymentPeriod.update({ where: { id: sent }, data: { paymentDueDate: null } });
  });

  it('ngưỡng là cấu hình: sửa cần DU_AN_SUA toàn công ty, có vết; đặt 0 là không xét quá hạn khâu đó', async () => {
    const def = (await api(t.app, editor).get('/cau-hinh-muc-san-sang-ho-so').expect(200)).body;
    expect(def.macDinh).toEqual(defaultReadinessConfig());
    const next = { soNgayToiDa: { ...defaultReadinessConfig().soNgayToiDa, NHAP: 0, DA_GUI: 60 }, soNgayXetTrungBinh: 90 };
    await api(t.app, editor).put('/cau-hinh-muc-san-sang-ho-so', next).expect(403);
    await api(t.app, admin).put('/cau-hinh-muc-san-sang-ho-so', { ...next, soNgayXetTrungBinh: 0 }).expect(400);
    await api(t.app, admin).put('/cau-hinh-muc-san-sang-ho-so', next).expect(200);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'AppSetting', entityId: READINESS_SETTING_KEY } })).toBeGreaterThan(0);
    const res = (await api(t.app, editor).get(`/muc-san-sang-ho-so?duAnId=${projectId}`).expect(200)).body;
    const byId = (id: string) => res.ky.find((k: { kyId: string }) => k.kyId === id);
    expect(byId(draft)).toMatchObject({ quaHan: false, han: null });
    expect(byId(sent)).toMatchObject({ quaHan: false });
    expect(res.cauHinh).toEqual({ ...next, soNgayChoKyNghiemThu: 5 }); // SX-6c: cấu hình cũ thiếu khâu chờ ký thì dùng mặc định
    await t.prisma.appSetting.deleteMany({ where: { key: READINESS_SETTING_KEY } });
  });

  it('SX-6c: gói hồ sơ nghiệm thu — biên bản chờ ký: đã ký, còn thiếu vai trò nào, ai giữ, chờ bao lâu, quá hạn theo cấu hình', async () => {
    // Biên bản công việc cần chỉ huy trưởng và tư vấn giám sát ký (cấu hình dự án, PL-15 CHUA-DOI-CHIEU).
    const chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    const supervisor = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    await t.prisma.user.update({ where: { id: chief.id }, data: { fullName: 'Chỉ huy trưởng giả lập (SX-6c)' } });
    await t.prisma.user.update({ where: { id: supervisor.id }, data: { fullName: 'Tư vấn giám sát giả lập (SX-6c)' } });
    await api(t.app, chief).put(`/du-an/${projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'] } }).expect(200);
    const rec = await api(t.app, engineer).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, { hopDongId: contractId, loai: 'CONG_VIEC', so: 'BB-SS-6C', ngay: '2026-09-20', viTri: 'Trụ T3', ketLuan: 'DAT', tonTai: null, dong: [{ dongBoqKey: lineA, khoiLuong: '20' }] }).expect(201);
    await api(t.app, engineer).post(`/nghiem-thu/bien-ban/${rec.body.id}/trinh-ky`).expect(201);
    await api(t.app, chief).post(`/nghiem-thu/bien-ban/${rec.body.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' }).expect(201);
    // Đã trình ký 8 ngày: quá ngưỡng mặc định 5 ngày là 3 ngày.
    await t.prisma.acceptanceRecord.update({ where: { id: rec.body.id }, data: { submittedAt: new Date(Date.now() - 8 * 86_400_000) } });

    const res = (await api(t.app, editor).get(`/muc-san-sang-ho-so?duAnId=${projectId}`).expect(200)).body;
    expect(res.nghiemThu.tongHop).toEqual({ tongBienBan: 1, bienBanQuaHan: 1 });
    expect(res.nghiemThu.bienBan[0]).toMatchObject({
      bienBanId: rec.body.id, so: 'BB-SS-6C', loai: 'CONG_VIEC', hopDong: { so: 'HĐ-SS-01' }, duAn: { id: projectId }, lanTrinh: 1,
      daKy: ['Chỉ huy trưởng'], conThieu: ['Tư vấn giám sát'], soNgayGiu: 8, quaHan: true, soNgayQuaHan: 3,
      dangGiu: { vaiTro: 'Người ký còn thiếu', nguoi: ['Tư vấn giám sát giả lập (SX-6c) (tư vấn giám sát)'], soNguoiKhac: 0 },
    });
    expect(res.ghiChu).toContain('PL-15');
    // Biên bản đã ký đủ, nháp, của dự án khác không có trên gói chờ ký; người ngoài dự án không thấy.
    expect(res.nghiemThu.bienBan.some((b: { so: string }) => b.so === 'BB-SS-1')).toBe(false);
    expect((await api(t.app, outsider).get('/muc-san-sang-ho-so').expect(200)).body.nghiemThu.bienBan.some((b: { bienBanId: string }) => b.bienBanId === rec.body.id)).toBe(false);

    // Ngưỡng là cấu hình: tăng lên 10 ngày thì hết quá hạn; ký đủ thì biên bản rời gói chờ ký.
    await api(t.app, admin).put('/cau-hinh-muc-san-sang-ho-so', { ...defaultReadinessConfig(), soNgayChoKyNghiemThu: 10 }).expect(200);
    expect((await api(t.app, editor).get(`/muc-san-sang-ho-so?duAnId=${projectId}`).expect(200)).body.nghiemThu.bienBan[0]).toMatchObject({ quaHan: false, soNgayQuaHan: 0 });
    await t.prisma.appSetting.deleteMany({ where: { key: READINESS_SETTING_KEY } });
    // (Chữ ký của tư vấn giám sát cần tệp đã ký — ở đây chỉ đặt trạng thái đã ký để kiểm bảng.)
    await t.prisma.acceptanceRecord.update({ where: { id: rec.body.id }, data: { status: 'DA_KY', signedAt: new Date() } });
    expect((await api(t.app, editor).get(`/muc-san-sang-ho-so?duAnId=${projectId}`).expect(200)).body.nghiemThu.tongHop.tongBienBan).toBe(0);
  });

  it('chỉ thấy kỳ của dự án mình có quyền đọc bảng; người không có quyền thanh toán, dòng tiền, điều hành không thấy kỳ nào', async () => {
    expect((await api(t.app, outsider).get('/muc-san-sang-ho-so').expect(200)).body.ky.filter((k: { duAn: { id: string } }) => k.duAn.id === projectId)).toEqual([]);
    expect((await api(t.app, engineer).get('/muc-san-sang-ho-so').expect(200)).body.ky).toEqual([]);
    expect((await api(t.app, admin).get('/muc-san-sang-ho-so').expect(200)).body.ky.some((k: { kyId: string }) => k.kyId === draft)).toBe(true);
    await api(t.app, editor).get('/muc-san-sang-ho-so?duAnId=abc').expect(400);
    // Kỳ đã chốt hoặc đã hủy không còn trên bảng.
    await t.prisma.paymentPeriod.update({ where: { id: sent }, data: { status: 'DA_CHOT' } });
    expect((await api(t.app, editor).get(`/muc-san-sang-ho-so?duAnId=${projectId}`).expect(200)).body.ky.some((k: { kyId: string }) => k.kyId === sent)).toBe(false);
  });
});
