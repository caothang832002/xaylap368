// M23-5b (docs/56 mục 4.5, 4.8; kiểm thử M23 số 13 — phần sự cố): sự cố an toàn cho tài khoản ngoài.
// - Thầu phụ báo nhanh sự cố, suýt xảy ra của dự án mình (SU_CO_BAO, @ExternalAllowed THAU_PHU); chỉ thấy sự cố mình báo hoặc gắn đối tác mình.
// - Tư vấn giám sát chỉ thấy sự cố khi ExternalAccessSetting bật cờ an toàn (mặc định tắt); không chi tiết nhạy cảm, tên người báo ẩn (PL-17).
// - Chủ đầu tư không vào. Bảng con của sự cố (người liên quan, chi tiết nhạy cảm, điều tra…) đóng hẳn với tài khoản ngoài.
// - Loại liên kết việc M20 GIAY_PHEP_LAM_VIEC. Dữ liệu giả lập.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXTERNAL_FEATURES, EXTERNAL_FEATURES_OFF, externalRowCondition } from '../../app/server/src/access/external-access.js';
import type { ExternalFeatureFlags, UserContext } from '../../app/server/src/access/user-context.js';
import { issueToken } from '../../app/server/src/auth/token.js';
import type { Role } from '../../app/server/src/generated/prisma/enums.js';
import { LINK_TYPES, linkPath, openLink } from '../../app/server/src/work/work-links.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const KHONG_KHOP = '00000000-0000-0000-0000-000000000000';
const on = (...names: (keyof ExternalFeatureFlags)[]): ExternalFeatureFlags => ({ ...EXTERNAL_FEATURES_OFF, ...Object.fromEntries(names.map((n) => [n, true])) });
const extCtx = (role: 'THAU_PHU' | 'TU_VAN_GIAM_SAT' | 'CHU_DAU_TU', partnerId: string | null, flags: Record<string, ExternalFeatureFlags> = {}): UserContext => ({
  userId: 'u1', username: 'u1', fullName: 'U', roles: [{ role, projectId: 'p1' }], grants: [], external: true, partnerId, externalScope: { features: flags, ownContracts: [] },
});

describe('M23-5b: quy tắc lọc dòng sự cố cho tài khoản ngoài (hàm thuần)', () => {
  it('TC M23 số 13 — thầu phụ: sự cố mình báo hoặc gắn đối tác mình; tư vấn giám sát: chỉ khi bật cờ; chủ đầu tư: không', () => {
    expect(externalRowCondition(extCtx('THAU_PHU', 'dt1'), 'SafetyEvent')).toEqual({ OR: [{ projectId: 'p1', OR: [{ reporterId: 'u1' }, { partnerId: 'dt1' }] }] });
    // Chưa gắn đối tác: chỉ sự cố chính mình báo.
    expect(externalRowCondition(extCtx('THAU_PHU', null), 'SafetyEvent')).toEqual({ OR: [{ projectId: 'p1', OR: [{ reporterId: 'u1' }] }] });
    expect(externalRowCondition(extCtx('TU_VAN_GIAM_SAT', null), 'SafetyEvent')).toEqual({ id: KHONG_KHOP });
    expect(externalRowCondition(extCtx('TU_VAN_GIAM_SAT', null, { p2: on('tuVanGiamSatXemAnToan') }), 'SafetyEvent')).toEqual({ id: KHONG_KHOP });
    expect(externalRowCondition(extCtx('TU_VAN_GIAM_SAT', null, { p1: on('tuVanGiamSatXemHopDong') }), 'SafetyEvent')).toEqual({ id: KHONG_KHOP });
    expect(externalRowCondition(extCtx('TU_VAN_GIAM_SAT', null, { p1: on('tuVanGiamSatXemAnToan') }), 'SafetyEvent')).toEqual({ OR: [{ projectId: 'p1' }] });
    expect(externalRowCondition(extCtx('CHU_DAU_TU', null, { p1: on('tuVanGiamSatXemAnToan') }), 'SafetyEvent')).toEqual({ id: KHONG_KHOP });
    // PL-17: bảng con đóng hẳn, kể cả khi bật cờ.
    for (const model of ['SafetyEventPerson', 'SafetyEventSensitive', 'SafetyInvestigation', 'SafetyEventObligation', 'SafetyEventAction', 'SafetyEventNote', 'SafetyObservation']) {
      expect(externalRowCondition(extCtx('TU_VAN_GIAM_SAT', null, { p1: on('tuVanGiamSatXemAnToan') }), model), model).toEqual({ id: KHONG_KHOP });
      expect(externalRowCondition(extCtx('THAU_PHU', 'dt1'), model), model).toEqual({ id: KHONG_KHOP });
    }
    // Người trong công ty: lớp này không thu hẹp.
    expect(externalRowCondition({ ...extCtx('THAU_PHU', 'dt1'), external: false }, 'SafetyEvent')).toBeNull();
    // Cờ mới mặc định tắt, có trong danh mục để quản trị bật theo dự án.
    expect(EXTERNAL_FEATURES_OFF.tuVanGiamSatXemAnToan).toBe(false);
    expect(EXTERNAL_FEATURES.find((f) => f.ma === 'tuVanGiamSatXemAnToan')).toMatchObject({ vaiTro: 'TU_VAN_GIAM_SAT', cot: 'supervisorSafety' });
  });

  it('M20: loại liên kết GIAY_PHEP_LAM_VIEC mở về trang giấy phép của dự án', () => {
    expect(LINK_TYPES).toContain('GIAY_PHEP_LAM_VIEC');
    const id = randomUUID();
    expect(linkPath('GIAY_PHEP_LAM_VIEC', { id, projectId: 'p-1' })).toBe(`du-an/p-1/an-toan/giay-phep/${id}`);
    expect(linkPath('GIAY_PHEP_LAM_VIEC', { id })).toBeNull();
    expect(linkPath('GIAY_PHEP_LAM_VIEC', { id: 'khong-phai-uuid', projectId: 'p-1' })).toBeNull();
  });
});

describe.skipIf(!hasDatabase)('M23-5b: sự cố cho tài khoản ngoài (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let admin: TestUser;
  let chief: TestUser;
  let officer: TestUser;
  let subA: TestUser;
  let subB: TestUser;
  let subOther: TestUser;
  let tvgs: TestUser;
  let owner: TestUser;
  let partnerA: string;

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url} ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const report = (user: TestUser, body: object, status = 201, project = projectId) => call('post', user, `/du-an/${project}/an-toan/su-co`, { khoaDongBo: uniq('sc-ngoai'), ...body }, status);
  const list = (user: TestUser, status = 200) => call('get', user, `/du-an/${projectId}/an-toan/su-co`, undefined, status);
  const setFlags = (...names: (keyof ExternalFeatureFlags)[]) => call('put', admin, `/du-an/${projectId}/tai-khoan-ngoai/pham-vi`, on(...names), 200);
  const external = async (role: Role, project: string, partnerId: string | null): Promise<TestUser> => {
    const user = await t.prisma.user.create({
      data: { username: uniq('ngoai'), fullName: `Tài khoản ngoài giả lập ${role}`, passwordHash: 'khong-dang-nhap-bang-mat-khau', external: true, partnerId, roles: { create: [{ role, projectId: project }] } },
    });
    return { id: user.id, token: issueToken(user.id) };
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (sự cố tài khoản ngoài M23-5b)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (M23-5b)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    officer = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId }]);
    partnerA = (await createPartner(t.prisma, 'Thầu phụ giả lập A (M23-5b)', ['THAU_PHU'])).id;
    const partnerB = (await createPartner(t.prisma, 'Thầu phụ giả lập B (M23-5b)', ['THAU_PHU'])).id;
    subA = await external('THAU_PHU', projectId, partnerA);
    subB = await external('THAU_PHU', projectId, partnerB);
    subOther = await external('THAU_PHU', otherProjectId, partnerA);
    tvgs = await external('TU_VAN_GIAM_SAT', projectId, null);
    owner = await external('CHU_DAU_TU', projectId, null);
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('TC M23 số 13 — thầu phụ báo nhanh sự cố của dự án mình: tự gắn đối tác, gửi lại không trùng, chỉ trường báo nhanh, số không trùng với người trong công ty', async () => {
    const khoa = uniq('sc-ngoai');
    const a = await report(subA, { khoaDongBo: khoa, loai: 'SUYT_XAY_RA', moTa: 'Ván khuôn rơi gần lối đi (giả lập)', viTri: 'Trụ T3' });
    expect(a).toMatchObject({ trangThai: 'MOI', loai: 'SUYT_XAY_RA', nguoiBaoId: subA.id, laNguoiBao: true, banRutGon: true, viTri: 'Trụ T3' });
    for (const key of ['nguoiLienQuan', 'dieuTra', 'nghiaVuBaoCao', 'ghiChu', 'hanhDongKhacPhuc', 'doiTacId']) expect(a, key).not.toHaveProperty(key);
    expect((await t.prisma.safetyEvent.findUniqueOrThrow({ where: { id: a.id } })).partnerId).toBe(partnerA);
    expect(await report(subA, { khoaDongBo: khoa, loai: 'SUYT_XAY_RA', moTa: 'Ván khuôn rơi gần lối đi (giả lập)' })).toMatchObject({ id: a.id, daCo: true, banRutGon: true });
    // Tham chiếu nội bộ (hạng mục, giấy phép, đối tác…) không nhận từ tài khoản ngoài.
    await report(subA, { loai: 'KHAC', moTa: 'Thử gắn hạng mục (giả lập)', hangMucId: randomUUID() }, 400);
    await report(subA, { loai: 'KHAC', moTa: 'Thử gắn đối tác khác (giả lập)', doiTacId: randomUUID() }, 400);
    // Dự án không được mời: không thấy dự án.
    await report(subA, { loai: 'KHAC', moTa: 'Dự án khác (giả lập)' }, 404, otherProjectId);
    // Số sự cố đếm trên mọi sự cố của dự án (lọc dòng của thầu phụ không làm trùng số).
    const internal = await report(chief, { loai: 'SU_CO_THIET_BI', moTa: 'Máy bơm rò dầu (giả lập)' });
    const second = await report(subB, { loai: 'SUYT_XAY_RA', moTa: 'Trượt chân ở bậc thang (giả lập)' });
    expect(new Set([a.so, internal.so, second.so]).size).toBe(3);
  });

  it('TC M23 số 13 — tai nạn lao động do thầu phụ báo vẫn gửi thông báo ngay cho người trong công ty', async () => {
    const r = await report(subA, { loai: 'TAI_NAN_LAO_DONG', moTa: 'Công nhân trượt ngã (giả lập)' });
    const notes = await t.prisma.reminderNotification.findMany({ where: { entityId: r.id, kind: 'AN_TOAN' } });
    // Ban giám đốc toàn công ty (tài khoản của bài khác cùng cơ sở dữ liệu) cũng nhận; tài khoản ngoài thì không.
    expect(notes.map((n) => n.userId)).toEqual(expect.arrayContaining([chief.id, officer.id]));
    expect(notes.map((n) => n.userId)).not.toContain(subA.id);
    expect(notes.every((n) => !n.message.includes('trượt ngã'))).toBe(true);
  });

  it('TC M23 số 13 — thầu phụ chỉ thấy sự cố mình báo hoặc gắn đối tác mình; không có quyền xử lý, không đọc chi tiết nhạy cảm', async () => {
    const mine = await report(subA, { loai: 'SO_CUU', moTa: 'Sơ cứu vết xước (giả lập)' });
    const forA = await report(chief, { loai: 'SU_CO_THIET_BI', moTa: 'Giàn giáo tổ thầu phụ A lệch (giả lập)', doiTacId: partnerA });
    const unrelated = await report(chief, { loai: 'SU_CO_MOI_TRUONG', moTa: 'Tràn dầu ở bãi máy (giả lập)' });
    const ofB = await report(subB, { loai: 'SUYT_XAY_RA', moTa: 'Dây điện hở (giả lập)' });
    // Người bị nạn và chi tiết thương tích ở sự cố gắn đối tác A.
    const withPerson = await call('post', chief, `/an-toan/su-co/${forA.id}/nguoi-lien-quan`, { hoTenNguoiNgoai: 'Công nhân giả lập A', donViNguoiNgoai: 'Thầu phụ A', vaiTro: 'NGUOI_BI_NAN', loiKhai: 'Lời khai giả lập' }, 201);
    await call('put', officer, `/an-toan/su-co/nguoi-lien-quan/${withPerson.nguoiLienQuan[0].id}/nhay-cam`, { thuongTich: 'Bong gân cổ chân (giả lập)', soNgayNghi: 3 }, 200);

    const seenA = (await list(subA)) as { id: string; nguoiBaoId: string | null }[];
    const idsA = seenA.map((r) => r.id);
    expect(idsA).toEqual(expect.arrayContaining([mine.id, forA.id]));
    expect(idsA).not.toContain(unrelated.id);
    expect(idsA).not.toContain(ofB.id);
    // Tên người báo của sự cố do người khác báo: ẩn.
    expect(seenA.find((r) => r.id === forA.id)?.nguoiBaoId).toBeNull();
    const detail = await call('get', subA, `/an-toan/su-co/${forA.id}`, undefined, 200);
    expect(detail).toMatchObject({ coNguoiBiThuong: true, thongTinHanChe: { xemDuoc: false }, nguoiBaoId: null, banRutGon: true });
    expect(JSON.stringify(detail)).not.toMatch(/Bong gân|Lời khai giả lập|Công nhân giả lập A/);
    await call('get', subA, `/an-toan/su-co/${unrelated.id}`, undefined, 404);
    await call('get', subA, `/an-toan/su-co/${ofB.id}`, undefined, 404);
    expect(((await list(subB)) as { id: string }[]).map((r) => r.id)).not.toContain(forA.id);
    // Đường dẫn khác của sự cố vẫn đóng với tài khoản ngoài.
    await call('get', subA, `/an-toan/su-co/${forA.id}/nhay-cam`, undefined, 403);
    await call('post', subA, `/an-toan/su-co/${mine.id}/tiep-nhan`, {}, 403);
    await call('put', subA, `/an-toan/su-co/${mine.id}`, { moTa: 'Sửa (giả lập)' }, 403);
    await call('get', subA, `/du-an/${projectId}/an-toan/quan-sat`, undefined, 403);
    // Thầu phụ dự án khác không thấy dự án này.
    await call('get', subOther, `/du-an/${projectId}/an-toan/su-co`, undefined, 404);
    await call('get', subOther, `/an-toan/su-co/${mine.id}`, undefined, 404);
  });

  it('TC M23 số 13 — tư vấn giám sát chỉ thấy khi dự án bật cờ an toàn; không chi tiết nhạy cảm, tên người báo ẩn; không báo được; chủ đầu tư không vào', async () => {
    const hidden = await report(chief, { loai: 'SUYT_XAY_RA', moTa: 'Vật rơi từ sàn công tác (giả lập)' });
    const injured = await report(chief, { loai: 'TAI_NAN_LAO_DONG', moTa: 'Ngã từ thang (giả lập)' });
    const person = await call('post', chief, `/an-toan/su-co/${injured.id}/nguoi-lien-quan`, { hoTenNguoiNgoai: 'Người bị nạn giả lập', vaiTro: 'NGUOI_BI_NAN' }, 201);
    await call('put', officer, `/an-toan/su-co/nguoi-lien-quan/${person.nguoiLienQuan[0].id}/nhay-cam`, { thuongTich: 'Gãy tay (giả lập)', noiDieuTri: 'Bệnh viện giả lập', soNgayNghi: 20 }, 200);

    // Mặc định tắt.
    expect(await call('get', admin, `/du-an/${projectId}/tai-khoan-ngoai/pham-vi`, undefined, 200)).toMatchObject({ tuVanGiamSatXemAnToan: false });
    await list(tvgs, 403);
    await call('get', tvgs, `/an-toan/su-co/${hidden.id}`, undefined, 404);

    const saved = await setFlags('tuVanGiamSatXemAnToan');
    expect(saved.danhMuc.find((f: { ma: string }) => f.ma === 'tuVanGiamSatXemAnToan')).toMatchObject({ dangBat: true, vaiTro: 'TU_VAN_GIAM_SAT' });
    const rows = (await list(tvgs)) as { id: string; nguoiBaoId: string | null; banRutGon: boolean }[];
    expect(rows.map((r) => r.id)).toEqual(expect.arrayContaining([hidden.id, injured.id]));
    expect(rows.every((r) => r.nguoiBaoId === null && r.banRutGon)).toBe(true);
    const detail = await call('get', tvgs, `/an-toan/su-co/${injured.id}`, undefined, 200);
    expect(detail).toMatchObject({ nguoiBaoId: null, coNguoiBiThuong: true, thongTinHanChe: { xemDuoc: false } });
    expect(JSON.stringify(detail)).not.toMatch(/Gãy tay|Bệnh viện giả lập|Người bị nạn giả lập/);
    await call('get', tvgs, `/an-toan/su-co/${injured.id}/nhay-cam`, undefined, 403);
    // Tư vấn giám sát không báo sự cố (đường dẫn chỉ mở cho thầu phụ).
    await report(tvgs, { loai: 'KHAC', moTa: 'Thử báo (giả lập)' }, 403);
    // Chủ đầu tư: không vào, kể cả khi bật cờ của tư vấn giám sát.
    await list(owner, 403);
    await call('get', owner, `/an-toan/su-co/${hidden.id}`, undefined, 403);

    // Tắt cờ: đóng lại ngay.
    await setFlags();
    await list(tvgs, 403);
  });

  it('M20: liên kết GIAY_PHEP_LAM_VIEC trỏ tới giấy phép không tồn tại thì không mở được', async () => {
    const ctx = { userId: chief.id, username: 'chief', fullName: 'Chỉ huy trưởng giả lập', roles: [{ role: 'CHI_HUY_TRUONG' as const, projectId }], grants: [], external: false };
    expect(await openLink(t.prisma, ctx, 'GIAY_PHEP_LAM_VIEC', randomUUID())).toBeNull();
  });
});
