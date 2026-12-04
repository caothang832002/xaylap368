// M23-4 (docs/56 mục 3.4, 3.7, 4.4; kiểm thử M23 số 8): kiểm tra an toàn và vệ sinh môi trường — tỷ lệ đạt tính đúng khi có mục không
// áp dụng; mục không đạt sinh đúng một tồn tại (loại theo nhóm, hạn theo mức độ, sourceType), gửi lại không sinh trùng; mục không đạt
// thiếu ảnh bị từ chối khi mục yêu cầu; lượt kiểm tra quá hạn có nhắc AN_TOAN. Thêm: mẫu có phiên bản (phiếu cũ giữ phiên bản),
// khóa đồng bộ, phạm vi dự án, quan trắc vượt ngưỡng nhập tay chỉ cảnh báo. Dữ liệu giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { DEFAULT_SAFETY_CONFIG } from '../../app/server/src/safety/safety-config.js';
import {
  compareDecimal, exceedsThreshold, issueDueDate, issueKindOfGroup, numberOfInspection, overdueRounds, passRateBasisPoints, roundContaining, roundsBetween, submitProblems,
  type ResultCode,
} from '../../app/server/src/safety/safety-inspection-calc.js';
import { safetyReminders } from '../../app/server/src/safety/safety-reminders.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const days = (rs: { ngay: Date }[]) => rs.map((r) => r.ngay.toISOString().slice(0, 10));

describe('M23-4: hàm thuần của kiểm tra an toàn', () => {
  it('TC M23 số 8 — tỷ lệ đạt = Đạt ÷ (tổng − Không áp dụng), phần vạn, làm tròn nửa lên; toàn Không áp dụng → null', () => {
    expect(passRateBasisPoints(['DAT', 'DAT', 'KHONG_DAT', 'KHONG_AP_DUNG'])).toBe(6667); // 2/3
    expect(passRateBasisPoints(['DAT', 'KHONG_DAT', 'KHONG_DAT', 'KHONG_AP_DUNG', 'KHONG_AP_DUNG'])).toBe(3333); // 1/3, không áp dụng không vào mẫu số
    expect(passRateBasisPoints(['DAT', 'DAT'])).toBe(10000);
    expect(passRateBasisPoints(['KHONG_AP_DUNG', 'KHONG_AP_DUNG'])).toBeNull();
    const half: ResultCode[] = ['DAT', ...Array<ResultCode>(31).fill('KHONG_DAT')]; // 1/32 = 312,5 phần vạn → 313
    expect(passRateBasisPoints(half)).toBe(313);
    expect(numberOfInspection(12)).toBe('KT-0012');
  });

  it('TC M23 số 8 — loại tồn tại theo nhóm mẫu; hạn sửa theo mức độ cấu hình, tính từ ngày kiểm tra giờ Việt Nam', () => {
    expect(issueKindOfGroup('VE_SINH_MOI_TRUONG')).toBe('MOI_TRUONG');
    expect(issueKindOfGroup('GIAN_GIAO')).toBe('AN_TOAN');
    expect(issueKindOfGroup('AN_TOAN')).toBe('AN_TOAN');
    // 20:00 UTC ngày 04/12 là 03:00 ngày 05/12 giờ Việt Nam.
    expect(issueDueDate(DEFAULT_SAFETY_CONFIG, 'NGHIEM_TRONG', new Date('2026-12-04T20:00:00Z'))).toEqual(d('2026-12-06'));
    expect(issueDueDate(DEFAULT_SAFETY_CONFIG, 'NHE', new Date('2026-12-04T02:00:00Z'))).toEqual(d('2026-12-11'));
    expect(issueDueDate({ ...DEFAULT_SAFETY_CONFIG, hanSuaTonTaiNgay: { NHE: 10, TRUNG_BINH: 5, NGHIEM_TRONG: 0 } }, 'TRUNG_BINH', new Date('2026-12-04T02:00:00Z'))).toEqual(d('2026-12-09'));
  });

  it('lượt đến hạn theo tần suất; hạn lượt = ngày trước lượt kế tiếp; tháng ngắn lấy ngày cuối tháng; đột xuất không có lượt', () => {
    const weekly = { frequency: 'HANG_TUAN' as const, startDate: d('2026-11-02'), endDate: null };
    const rs = roundsBetween(weekly, d('2026-11-01'), d('2026-11-30'));
    expect(days(rs)).toEqual(['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
    expect(rs[0]!.han).toEqual(d('2026-11-08'));
    expect(days(roundsBetween({ frequency: 'HANG_THANG', startDate: d('2026-01-31'), endDate: null }, d('2026-02-01'), d('2026-04-30')))).toEqual(['2026-02-28', '2026-03-31', '2026-04-30']);
    expect(days(roundsBetween({ ...weekly, endDate: d('2026-11-15') }, d('2026-11-01'), d('2026-11-30')))).toEqual(['2026-11-02', '2026-11-09']);
    expect(roundsBetween({ frequency: 'DOT_XUAT', startDate: d('2026-11-02'), endDate: null }, d('2026-11-01'), d('2026-11-30'))).toEqual([]);
    expect(roundContaining(weekly, d('2026-11-12'))?.ngay).toEqual(d('2026-11-09'));
    expect(roundContaining(weekly, d('2026-10-30'))).toBeNull();
  });

  it('TC M23 số 8 — lượt quá hạn: hạn đã qua và chưa có phiếu đã gửi; lượt hôm nay chưa quá hạn', () => {
    const daily = { frequency: 'HANG_NGAY' as const, startDate: d('2026-12-01'), endDate: null };
    expect(days(overdueRounds(daily, new Set(['2026-12-02']), d('2026-12-04')))).toEqual(['2026-12-01', '2026-12-03']);
    const weekly = { frequency: 'HANG_TUAN' as const, startDate: d('2026-11-23'), endDate: null };
    expect(days(overdueRounds(weekly, new Set(), d('2026-12-04')))).toEqual(['2026-11-23']); // lượt 30/11 hạn 06/12 chưa qua
  });

  it('TC M23 số 8 — gửi phiếu: báo lỗi theo dòng (chưa chấm, không đạt thiếu ảnh khi mục yêu cầu, thiếu người chịu trách nhiệm)', () => {
    const row = (over: object) => ({ sortOrder: 0, content: 'Lan can tạm', photoRequired: true, result: 'DAT' as ResultCode | null, photoCount: 0, responsibleName: null, ...over });
    expect(submitProblems([row({})])).toEqual([]);
    expect(submitProblems([row({ result: null })])).toEqual(['Mục 1 "Lan can tạm": chưa chọn kết quả.']);
    expect(submitProblems([row({ sortOrder: 1, result: 'KHONG_DAT', responsibleName: 'Tổ 1' })])).toEqual(['Mục 2 "Lan can tạm": không đạt phải có ảnh.']);
    expect(submitProblems([row({ result: 'KHONG_DAT', photoRequired: false, responsibleName: ' ' })])).toEqual(['Mục 1 "Lan can tạm": không đạt phải ghi người hoặc đơn vị chịu trách nhiệm sửa.']);
    expect(submitProblems([row({ result: 'KHONG_DAT', photoCount: 1, responsibleName: 'Tổ 1' })])).toEqual([]);
  });

  it('quan trắc: so ngưỡng nhập tay bằng số thập phân dạng chuỗi (không số thực); ngưỡng trống không so', () => {
    expect(exceedsThreshold('12.50', '12.5')).toBe(false);
    expect(exceedsThreshold('12.51', '12.5')).toBe(true);
    expect(exceedsThreshold('9', '10')).toBe(false);
    expect(exceedsThreshold('100', '99.9999')).toBe(true);
    expect(exceedsThreshold('500', null)).toBe(false);
    expect(compareDecimal('-1', '0')).toBe(-1);
    expect(compareDecimal('-2', '-1.5')).toBe(-1);
    expect(compareDecimal('0.0', '-0')).toBe(0);
  });
});

describe.skipIf(!hasDatabase)('M23-4: kiểm tra an toàn qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let admin: TestUser; // cán bộ an toàn cấp công ty: cấu hình mẫu
  let chief: TestUser; // chỉ huy trưởng: lập phiếu
  let officer: TestUser; // cán bộ an toàn của dự án: được giao kế hoạch
  let accountant: TestUser; // không có quyền lập phiếu
  let outsider: TestUser;
  let code: string;
  let tplId: string;
  let items: { id: string; mucDo: string }[];

  const call = async (method: 'get' | 'post' | 'put' | 'patch', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = method === 'get' ? api(t.app, user).get(url) : api(t.app, user)[method](url, body);
    const res = await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const photo = async (inspectionId: string, by: TestUser) =>
    (await t.prisma.attachment.create({ data: { projectId, entityType: 'SafetyInspection', entityId: inspectionId, fileName: 'anh.jpg', mimeType: 'image/jpeg', size: 10, sha256: uniq('sha'), storageKey: uniq('key'), uploadedById: by.id } })).id;
  const vnToday = () => new Date(`${new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);
  const isoDay = (x: Date) => x.toISOString().slice(0, 10);

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (kiểm tra an toàn M23-4)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (M23-4)');
    admin = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    officer = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    code = uniq('VSMT');
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('mẫu danh mục: chỉ AN_TOAN_CAU_HINH lập; phải có mục mới cho hiệu lực; người không quyền bị từ chối', async () => {
    const body = {
      ma: code, ten: 'Vệ sinh môi trường hằng tuần (giả lập)', nhom: 'VE_SINH_MOI_TRUONG', tanSuat: 'HANG_TUAN',
      cacMuc: [
        { noiDung: 'Che chắn bãi vật liệu rời', mucDo: 'NHE' },
        { noiDung: 'Không xả dầu thải xuống mương', mucDo: 'NGHIEM_TRONG', batBuocAnh: false },
        { noiDung: 'Rửa xe trước khi ra công trường', mucDo: 'TRUNG_BINH' },
        { noiDung: 'Phun nước giảm bụi', mucDo: 'TRUNG_BINH' },
      ],
    };
    await call('post', chief, '/an-toan/mau-kiem-tra', body, 403);
    const empty = await call('post', admin, '/an-toan/mau-kiem-tra', { ...body, ma: uniq('RONG'), cacMuc: [] }, 201);
    await call('post', admin, `/an-toan/mau-kiem-tra/${empty.id}/hieu-luc`, {}, 400);
    const tpl = await call('post', admin, '/an-toan/mau-kiem-tra', body, 201);
    expect(tpl).toMatchObject({ phienBan: 1, trangThai: 'NHAP', nhom: 'VE_SINH_MOI_TRUONG' });
    await call('post', admin, '/an-toan/mau-kiem-tra', body, 409); // trùng mã
    const active = await call('post', admin, `/an-toan/mau-kiem-tra/${tpl.id}/hieu-luc`, {}, 201);
    expect(active.trangThai).toBe('HIEU_LUC');
    await call('put', admin, `/an-toan/mau-kiem-tra/${tpl.id}`, { ...body, ma: undefined }, 409); // đang hiệu lực không sửa đè
    tplId = tpl.id;
    items = tpl.cacMuc;
  });

  it('TC M23 số 8 — thiếu ảnh bị từ chối theo dòng; tỷ lệ đạt đúng khi có mục không áp dụng; mỗi mục không đạt sinh đúng một tồn tại', async () => {
    const key = uniq('khoa-kt');
    await call('post', accountant, `/du-an/${projectId}/an-toan/kiem-tra`, { khoaDongBo: key, mauId: tplId }, 403);
    const ins = await call('post', chief, `/du-an/${projectId}/an-toan/kiem-tra`, {
      khoaDongBo: key, mauId: tplId, khuVuc: 'Bãi tập kết vật liệu (giả lập)',
      ketQua: [
        { mucId: items[0]!.id, ketQua: 'KHONG_DAT', nguoiChiuTrachNhiem: 'Tổ vật tư (giả lập)' },
        { mucId: items[1]!.id, ketQua: 'KHONG_DAT', nguoiChiuTrachNhiem: 'Tổ máy (giả lập)', ghiChu: 'Có vệt dầu gần mương' },
        { mucId: items[2]!.id, ketQua: 'DAT' },
        { mucId: items[3]!.id, ketQua: 'KHONG_AP_DUNG' },
      ],
    }, 201);
    expect(ins.so).toMatch(/^KT-\d{4}$/);
    expect(ins.trangThai).toBe('NHAP');
    expect(ins.ketQua).toHaveLength(4);

    // Gửi lại cùng khóa đồng bộ: trả phiếu đã có, không tạo trùng.
    const again = await call('post', chief, `/du-an/${projectId}/an-toan/kiem-tra`, { khoaDongBo: key, mauId: tplId }, 201);
    expect(again).toMatchObject({ id: ins.id, daCo: true });
    await call('post', officer, `/du-an/${projectId}/an-toan/kiem-tra`, { khoaDongBo: key, mauId: tplId }, 409); // khóa của người khác

    // Mục 1 không đạt, yêu cầu ảnh mà chưa có ảnh → từ chối, lỗi theo dòng tiếng Việt.
    const bad = await call('post', chief, `/an-toan/kiem-tra/${ins.id}/gui`, {}, 400);
    expect(bad.loi).toEqual(['Mục 1 "Che chắn bãi vật liệu rời": không đạt phải có ảnh.']);

    // Ảnh của đối tượng khác không nhận.
    const foreign = (await t.prisma.attachment.create({ data: { projectId, entityType: 'SiteIssue', entityId: ins.id, fileName: 'x.jpg', mimeType: 'image/jpeg', size: 1, sha256: uniq('sha'), storageKey: uniq('key'), uploadedById: chief.id } })).id;
    await call('put', chief, `/an-toan/kiem-tra/${ins.id}`, { ketQua: [{ mucId: items[0]!.id, anhIds: [foreign] }] }, 400);
    await call('put', officer, `/an-toan/kiem-tra/${ins.id}`, { ghiChu: 'x' }, 403); // không phải người lập
    const pic = await photo(ins.id, chief);
    await call('put', chief, `/an-toan/kiem-tra/${ins.id}`, { ketQua: [{ mucId: items[0]!.id, anhIds: [pic] }] }, 200);

    const sent = await call('post', chief, `/an-toan/kiem-tra/${ins.id}/gui`, {}, 201);
    expect(sent.trangThai).toBe('DA_GUI');
    expect(sent.tyLeDatPhanVan).toBe(3333); // 1 đạt / (4 − 1 không áp dụng)
    expect(sent.goiYLenhDung).toBe(true);
    expect(sent.canhBao[0]).toContain('nghiêm trọng');

    const issues = await t.prisma.siteIssue.findMany({ where: { projectId, sourceType: 'KIEM_TRA_AN_TOAN' }, orderBy: { seq: 'asc' } });
    expect(issues).toHaveLength(2);
    const config = DEFAULT_SAFETY_CONFIG;
    const inspected = await t.prisma.safetyInspection.findUniqueOrThrow({ where: { id: ins.id } });
    expect(issues.map((i) => [i.kind, i.severity])).toEqual([['MOI_TRUONG', 'NHE'], ['MOI_TRUONG', 'NGHIEM_TRONG']]);
    expect(issues[0]!.dueDate).toEqual(issueDueDate(config, 'NHE', inspected.inspectedAt));
    expect(issues[1]!.dueDate).toEqual(issueDueDate(config, 'NGHIEM_TRONG', inspected.inspectedAt));
    expect(issues[0]!.responsibleName).toBe('Tổ vật tư (giả lập)');
    expect(issues[0]!.location).toBe('Bãi tập kết vật liệu (giả lập)');
    const resultIds = sent.ketQua.filter((r: { ketQua: string }) => r.ketQua === 'KHONG_DAT').map((r: { id: string }) => r.id);
    expect(issues.map((i) => i.sourceId).sort()).toEqual([...resultIds].sort());
    expect(sent.ketQua[0].tonTai.so).toBe(issues[0]!.number);

    // Gửi lại (mạng chập chờn): không sinh thêm tồn tại.
    const resend = await call('post', chief, `/an-toan/kiem-tra/${ins.id}/gui`, {}, 201);
    expect(resend.daGui).toBe(true);
    expect(await t.prisma.siteIssue.count({ where: { projectId, sourceType: 'KIEM_TRA_AN_TOAN' } })).toBe(2);
    // Ràng buộc cơ sở dữ liệu: cùng nguồn không có tồn tại thứ hai.
    await expect(t.prisma.siteIssue.create({ data: { ...issues[0]!, id: undefined, seq: 9999, number: 'TT-9999' } })).rejects.toThrow();

    // Phiếu đã gửi không sửa; ảnh đã khóa chứng cứ.
    await call('put', chief, `/an-toan/kiem-tra/${ins.id}`, { ghiChu: 'sửa sau' }, 409);
    expect((await t.prisma.attachment.findUniqueOrThrow({ where: { id: pic } })).evidenceLocked).toBe(true);

    // Nhắc "báo ngay" cho chỉ huy trưởng khi còn tồn tại nghiêm trọng mở.
    const chiefMe = (await loadUserContext(t.prisma, chief.id))!;
    const rem = await safetyReminders(t.prisma, chiefMe, new Date());
    expect(rem.some((r) => r.khoaId === `kiem-tra-nghiem-trong:${issues[1]!.id}` && r.moTa.includes('lệnh dừng'))).toBe(true);
    const accMe = (await loadUserContext(t.prisma, accountant.id))!;
    expect((await safetyReminders(t.prisma, accMe, new Date())).some((r) => r.khoaId.startsWith('kiem-tra-nghiem-trong:'))).toBe(false);
  });

  it('mẫu có phiên bản: sửa mẫu đang hiệu lực = phiên bản mới; bản cũ NGUNG; phiếu cũ giữ phiên bản đã dùng', async () => {
    const v2 = await call('post', admin, `/an-toan/mau-kiem-tra/${tplId}/phien-ban-moi`, {}, 201);
    expect(v2).toMatchObject({ phienBan: 2, trangThai: 'NHAP', ma: code });
    await call('post', admin, `/an-toan/mau-kiem-tra/${tplId}/phien-ban-moi`, {}, 409); // đã có bản nháp
    await call('put', admin, `/an-toan/mau-kiem-tra/${v2.id}`, { ten: 'Vệ sinh môi trường hằng tuần v2 (giả lập)', nhom: 'VE_SINH_MOI_TRUONG', tanSuat: 'HANG_TUAN', cacMuc: [{ noiDung: 'Che chắn bãi vật liệu rời', mucDo: 'TRUNG_BINH' }] }, 200);
    await call('post', admin, `/an-toan/mau-kiem-tra/${v2.id}/hieu-luc`, {}, 201);
    const old = await call('get', admin, `/an-toan/mau-kiem-tra/${tplId}`, undefined, 200);
    expect(old.trangThai).toBe('NGUNG');
    expect(old.phienBan).toBe(1);
    const list = await call('get', chief, `/du-an/${projectId}/an-toan/kiem-tra`, undefined, 200);
    expect(list[0]).toMatchObject({ phienBanMau: 1, mauId: tplId });
    const detail = await call('get', chief, `/an-toan/kiem-tra/${list[0].id}`, undefined, 200);
    expect(detail.ketQua).toHaveLength(4); // vẫn đủ mục của phiên bản 1
    await call('post', chief, `/du-an/${projectId}/an-toan/kiem-tra`, { khoaDongBo: uniq('khoa'), mauId: tplId }, 400); // phiên bản đã ngừng
  });

  it('TC M23 số 8 — lượt kiểm tra quá hạn có nhắc AN_TOAN cho người được giao; có phiếu cho lượt thì hết nhắc', async () => {
    const today = vnToday();
    const start = new Date(today.getTime() - 3 * 86_400_000);
    await call('post', accountant, `/du-an/${projectId}/an-toan/ke-hoach-kiem-tra`, { maMau: code, tuNgay: isoDay(start) }, 403);
    const s = await call('post', chief, `/du-an/${projectId}/an-toan/ke-hoach-kiem-tra`, { maMau: code, tanSuat: 'HANG_NGAY', tuNgay: isoDay(start), nguoiDuocGiaoId: officer.id }, 201);
    expect(s.tanSuat).toBe('HANG_NGAY');
    const officerMe = (await loadUserContext(t.prisma, officer.id))!;
    const keys = async () => (await safetyReminders(t.prisma, officerMe, new Date())).filter((r) => r.khoaId.startsWith(`luot-kiem-tra:${s.id}:`)).map((r) => r.khoaId.split(':')[2]);
    const expected = [0, 1, 2].map((k) => isoDay(new Date(start.getTime() + k * 86_400_000)));
    expect(await keys()).toEqual(expected);
    // Người không được giao không nhận.
    const chiefMe = (await loadUserContext(t.prisma, chief.id))!;
    expect((await safetyReminders(t.prisma, chiefMe, new Date())).some((r) => r.khoaId.startsWith(`luot-kiem-tra:${s.id}:`))).toBe(false);

    // Lập phiếu theo kế hoạch cho lượt hôm kia (ngày giờ 09:00 giờ Việt Nam).
    const at = new Date(new Date(`${expected[1]}T09:00:00+07:00`).getTime());
    const ins = await call('post', officer, `/du-an/${projectId}/an-toan/kiem-tra`, { khoaDongBo: uniq('khoa'), keHoachId: s.id, ngayGio: at.toISOString() }, 201);
    expect(ins).toMatchObject({ keHoachId: s.id, ngayLuot: expected[1], phienBanMau: 2 });
    const item = ins.ketQua[0];
    await call('put', officer, `/an-toan/kiem-tra/${ins.id}`, { ketQua: [{ mucId: item.mucId, ketQua: 'DAT' }] }, 200);
    // Phiếu nháp chưa tính là đã kiểm.
    expect(await keys()).toEqual(expected);
    const sent = await call('post', officer, `/an-toan/kiem-tra/${ins.id}/gui`, {}, 201);
    expect(sent.tyLeDatPhanVan).toBe(10000);
    expect(await keys()).toEqual([expected[0], expected[2]]);

    const rounds = await call('get', chief, `/du-an/${projectId}/an-toan/luot-kiem-tra?tuNgay=${expected[0]}&denNgay=${isoDay(today)}`, undefined, 200);
    const mine = rounds.filter((r: { keHoachId: string }) => r.keHoachId === s.id);
    expect(mine.map((r: { trangThai: string }) => r.trangThai)).toEqual(['QUA_HAN', 'DA_KIEM', 'QUA_HAN', 'CHUA_KIEM']);

    // Tạm dừng kế hoạch thì hết nhắc.
    await call('patch', chief, `/an-toan/ke-hoach-kiem-tra/${s.id}`, { trangThai: 'TAM_DUNG' }, 200);
    expect(await keys()).toEqual([]);
  });

  it('phạm vi: người dự án khác không thấy phiếu, kế hoạch; chất thải chỉ nhận loại trong danh mục; quan trắc vượt ngưỡng chỉ cảnh báo', async () => {
    const list = await call('get', chief, `/du-an/${projectId}/an-toan/kiem-tra`, undefined, 200);
    await call('get', outsider, `/an-toan/kiem-tra/${list[0].id}`, undefined, 404);
    await call('get', outsider, `/du-an/${projectId}/an-toan/kiem-tra`, undefined, 404);
    await call('get', outsider, `/du-an/${projectId}/an-toan/ke-hoach-kiem-tra`, undefined, 404);

    await call('post', chief, `/du-an/${projectId}/an-toan/chat-thai`, { ngay: '2026-12-04', loai: 'KHONG_CO', khoiLuong: '1' }, 400);
    await call('post', chief, `/du-an/${projectId}/an-toan/chat-thai`, { ngay: '2026-12-04', loai: 'DAT_DA_THAI', khoiLuong: '-1' }, 400);
    const w = await call('post', chief, `/du-an/${projectId}/an-toan/chat-thai`, { ngay: '2026-12-04', loai: 'DAT_DA_THAI', khoiLuong: '12.5', noiDo: 'Bãi đổ thải (giả lập)' }, 201);
    expect(w).toMatchObject({ khoiLuong: '12.5', donVi: 'm3' });
    await call('post', accountant, `/du-an/${projectId}/an-toan/chat-thai`, { ngay: '2026-12-04', loai: 'DAT_DA_THAI', khoiLuong: '1' }, 403);

    const over = await call('post', chief, `/du-an/${projectId}/an-toan/quan-trac`, { ngay: '2026-12-04', viTri: 'Cổng công trường', thongSo: 'BUI', giaTri: '0.35', nguong: '0.3' }, 201);
    expect(over).toMatchObject({ vuotNguong: true, goiYMoSuCo: true, donVi: 'mg/m3' });
    const noLimit = await call('post', chief, `/du-an/${projectId}/an-toan/quan-trac`, { ngay: '2026-12-04', viTri: 'Cổng công trường', thongSo: 'TIENG_ON', giaTri: '95' }, 201);
    expect(noLimit).toMatchObject({ vuotNguong: false, canhBao: [] });
    const all = await call('get', chief, `/du-an/${projectId}/an-toan/quan-trac`, undefined, 200);
    expect(all).toHaveLength(2);
  });
});
