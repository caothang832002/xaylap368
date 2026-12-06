// M31-3b (docs/64 mục 4.1, 4.2, 4.4, 5; kiểm thử M31 số 2 phần nhật ký, số 6; PL-77 — chỉ CANH_BAO, CHUA-DOI-CHIEU):
// cảnh báo điểm dừng chưa chấp thuận khi lập nhật ký bước sau; tư vấn giám sát xem kế hoạch, phiếu kiểm tra, thí nghiệm theo cờ
// `tuVanGiamSatXemChatLuong` (lọc dòng + đường dẫn ngoài); "Giao việc" từ NCR tạo việc M20 có liên kết NCR. Dữ liệu giả lập.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXTERNAL_FEATURES_OFF, externalRowCondition } from '../../app/server/src/access/external-access.js';
import type { ExternalFeatureFlags } from '../../app/server/src/access/user-context.js';
import { issueToken } from '../../app/server/src/auth/token.js';
import type { Role } from '../../app/server/src/generated/prisma/enums.js';
import { holdWarningsForDiary } from '../../app/server/src/quality/quality-config.js';
import { openLink } from '../../app/server/src/work/work-links.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createContractViaApi, createPartner } from './helpers/fixtures.js';

const on = (...names: (keyof ExternalFeatureFlags)[]): ExternalFeatureFlags => ({ ...EXTERNAL_FEATURES_OFF, ...Object.fromEntries(names.map((n) => [n, true])) });
const K = '00000000-0000-0000-0000-000000000000';

describe('M31-3b: phép tính không cần cơ sở dữ liệu', () => {
  const items = [
    { id: 'h1', planId: 'p', wbsNodeId: 'w', boqLineKey: null, sortOrder: 1, pointType: 'DIEM_DUNG', content: 'Nghiệm thu cốt thép' },
    { id: 's2', planId: 'p', wbsNodeId: 'w', boqLineKey: 'b-betong', sortOrder: 2, pointType: 'NOI_BO', content: 'Đổ bê tông' },
    { id: 's0', planId: 'p', wbsNodeId: 'w', boqLineKey: 'b-ván', sortOrder: 0, pointType: 'NOI_BO', content: 'Lắp ván khuôn' },
  ];
  const release = (location: string, result: string, at: string) => ({ planItemId: 'h1', locationKey: location.toLowerCase(), result, decidedAt: new Date(at), createdAt: new Date(at) });

  it('TC M31 số 2 — nhật ký có khối lượng bước sau điểm dừng chưa chấp thuận ở cùng vị trí → cảnh báo PL-77; bước trước, khác vị trí đã chấp thuận, không khối lượng thì không', () => {
    const line = { boqLineKey: 'b-betong', wbsNodeId: 'w', location: 'Bệ trụ T3', hasQuantity: true };
    const w = holdWarningsForDiary([line], items, []);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatch(/^PL-77 \(cảnh báo, chưa đối chiếu\)/);
    expect(w[0]).toContain('Nghiệm thu cốt thép');
    expect(holdWarningsForDiary([line], items, [release('Bệ trụ T3', 'CHAP_THUAN', '2026-12-01T00:00:00Z')])).toEqual([]);
    // Lần ghi mới nhất là không chấp thuận → vẫn cảnh báo.
    expect(holdWarningsForDiary([line], items, [release('Bệ trụ T3', 'CHAP_THUAN', '2026-12-01T00:00:00Z'), release('Bệ trụ T3', 'KHONG_CHAP_THUAN', '2026-12-02T00:00:00Z')])).toHaveLength(1);
    expect(holdWarningsForDiary([{ ...line, location: 'Bệ trụ T4' }], items, [release('Bệ trụ T3', 'CHAP_THUAN', '2026-12-01T00:00:00Z')])).toHaveLength(1);
    expect(holdWarningsForDiary([{ ...line, boqLineKey: 'b-ván' }], items, [])).toEqual([]);
    expect(holdWarningsForDiary([{ ...line, hasQuantity: false }], items, [])).toEqual([]);
    expect(holdWarningsForDiary([{ ...line, location: '  ' }], items, [])).toEqual([]);
    expect(JSON.stringify(w)).not.toMatch(/CHAN/);
  });

  it('TC M31 số 6 — lọc dòng chất lượng cho tài khoản ngoài: tư vấn giám sát theo cờ, kế hoạch đã trình, phiếu đã gửi; thầu phụ không thấy', () => {
    const ctx = (role: Role, flags: ExternalFeatureFlags) => ({ userId: 'u', username: 'u', fullName: 'U', roles: [{ role, projectId: 'p1' }], grants: [], external: true, partnerId: null, externalScope: { features: { p1: flags }, ownContracts: [] } });
    const tvgsOn = ctx('TU_VAN_GIAM_SAT', on('tuVanGiamSatXemChatLuong'));
    const tvgsOff = ctx('TU_VAN_GIAM_SAT', EXTERNAL_FEATURES_OFF);
    const sub = ctx('THAU_PHU', on('thauPhuXemTonTai', 'tuVanGiamSatXemChatLuong'));
    expect(externalRowCondition(tvgsOn, 'QualityPlan')).toEqual({ projectId: { in: ['p1'] }, status: { not: 'NHAP' } });
    expect(externalRowCondition(tvgsOff, 'QualityPlan')).toEqual({ projectId: { in: [] }, status: { not: 'NHAP' } });
    expect(externalRowCondition(sub, 'QualityTest')).toEqual({ projectId: { in: [] } });
    expect(externalRowCondition(tvgsOn, 'QualityTestResult')).toEqual({ projectId: { in: ['p1'] } });
    expect(externalRowCondition(tvgsOn, 'FieldInspection')).toEqual({ OR: [{ domain: { not: 'CHAT_LUONG' } }, { domain: 'CHAT_LUONG', status: 'DA_GUI', projectId: { in: ['p1'] } }] });
    // Chấp thuận điểm dừng: tư vấn giám sát của dự án luôn thấy mục và lần ghi (M31-1b); thầu phụ không.
    expect(externalRowCondition(tvgsOff, 'QualityPlanItem')).toEqual({ projectId: { in: ['p1'] } });
    expect(externalRowCondition(sub, 'QualityHoldRelease')).toEqual({ projectId: { in: [] } });
    expect(K).toHaveLength(36);
  });
});

describe.skipIf(!hasDatabase)('M31-3b: qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let admin: TestUser;
  let chief: TestUser;
  let officer: TestUser;
  let engineer: TestUser;
  let tvgs: TestUser;
  let owner: TestUser;
  let contractId: string;
  let boqKey: string;
  let pierId: string;
  let planId: string;
  let draftPlanId: string;
  let holdId: string;

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body ?? {});
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const external = async (role: Role): Promise<TestUser> => {
    const user = await t.prisma.user.create({
      data: { username: uniq('ngoai'), fullName: `Tài khoản ngoài giả lập ${role}`, passwordHash: 'khong-dang-nhap-bang-mat-khau', external: true, roles: { create: [{ role, projectId }] } },
    });
    return { id: user.id, token: issueToken(user.id) };
  };
  const setFlags = (...names: (keyof ExternalFeatureFlags)[]) => call('put', admin, `/du-an/${projectId}/tai-khoan-ngoai/pham-vi`, on(...names), 200);
  const diary = async (ngay: string, viTri: string) => {
    const created = await call('post', engineer, `/du-an/${projectId}/nhat-ky`, {
      khoaDongBo: randomUUID(), ngay, ca: 'CA_NGAY', hopDongId: contractId, thoiTiet: { sang: 'Nắng' },
      congViec: [{ dongBoqKey: boqKey, viTri, moTa: 'Đổ bê tông bệ trụ (giả lập)', khoiLuong: '12', donVi: 'm3' }],
      nhanLuc: [{ ten: 'Công nhân', soLuong: '6' }], thietBi: [{ ten: 'Bơm bê tông', soLuong: '1' }],
    }, 201);
    // Cảnh báo hiện khi mở và khi gửi xác nhận nhật ký (không chặn lưu).
    return (await call('get', engineer, `/nhat-ky/${created.id}`, undefined, 200)) as { id: string; canhBao: string[] };
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (M31-3b)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    officer = await createUser(t.prisma, [{ role: 'CAN_BO_CHAT_LUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    tvgs = await external('TU_VAN_GIAM_SAT');
    owner = await external('CHU_DAU_TU');
    pierId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'T3', name: 'Trụ T3 (giả lập)', kind: 'TRU' } })).id;
    const editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (M31-3b)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Công ty giả lập (M31-3b)', ['THANH_VIEN_LIEN_DANH'], true);
    const c = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so: uniq('HĐ-3B'), ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000', phan: [{ ma: 'P1', ten: 'Phần giả lập', loaiGia: 'DON_GIA_CO_DINH' }] });
    contractId = c.id;
    boqKey = randomUUID();
    await t.prisma.boqLine.create({
      data: { projectId, contractId, versionId: c.versions[0]!.id, partId: c.parts[0]!.id, lineKey: boqKey, description: 'Bê tông bệ trụ (giả lập)', unit: 'm3', quantity: '80', unitPrice: 0n, amount: 0n, wbsNodeId: pierId, isSubcontract: false },
    });
    const plan = await t.prisma.qualityPlan.create({ data: { projectId, name: 'Kế hoạch chất lượng trụ T3 (giả lập)', status: 'HIEU_LUC', createdById: officer.id } });
    planId = plan.id;
    holdId = (await t.prisma.qualityPlanItem.create({ data: { projectId, planId, wbsNodeId: pierId, sortOrder: 1, content: 'Nghiệm thu cốt thép trước khi đổ (giả lập)', kind: 'KIEM_TRA_HIEN_TRUONG', frequency: 'MOI_LAN', pointType: 'DIEM_DUNG', performer: 'NHA_THAU' } })).id;
    await t.prisma.qualityPlanItem.create({ data: { projectId, planId, wbsNodeId: pierId, boqLineKey: boqKey, sortOrder: 2, content: 'Đổ bê tông bệ trụ (giả lập)', kind: 'KIEM_TRA_HIEN_TRUONG', frequency: 'MOI_LAN', pointType: 'NOI_BO', performer: 'NHA_THAU' } });
    draftPlanId = (await t.prisma.qualityPlan.create({ data: { projectId, name: 'Kế hoạch nháp (giả lập)', status: 'NHAP', createdById: officer.id } })).id;
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('TC M31 số 2 — lập nhật ký bước sau khi điểm dừng chưa chấp thuận: lưu được, có cảnh báo PL-77; chấp thuận của tư vấn giám sát ở đúng vị trí thì hết', async () => {
    const first = await diary('2026-11-20', 'Bệ trụ T3');
    expect(first.canhBao.some((w) => w.startsWith('PL-77') && w.includes('Nghiệm thu cốt thép'))).toBe(true);
    // Tư vấn giám sát của dự án ghi chấp thuận bằng tài khoản của mình (không cần cờ — M31-1b).
    await call('post', tvgs, `/chat-luong/ke-hoach-muc/${holdId}/diem-dung`, { viTri: 'bệ trụ  T3', ketQua: 'CHAP_THUAN', thoiDiem: '2026-11-21T08:00:00+07:00' }, 201);
    const after = await diary('2026-11-22', 'Bệ trụ T3');
    expect(after.canhBao.filter((w) => w.startsWith('PL-77'))).toEqual([]);
    const otherPlace = await diary('2026-11-23', 'Bệ trụ T4');
    expect(otherPlace.canhBao.filter((w) => w.startsWith('PL-77'))).toHaveLength(1);
    // Không có đường nào bật CHAN: nhật ký vẫn gửi xác nhận được.
    await call('post', engineer, `/nhat-ky/${otherPlace.id}/gui-xac-nhan`, {}, 201);
  });

  it('TC M31 số 6 — tư vấn giám sát chỉ xem kế hoạch, phiếu, thí nghiệm khi cờ chất lượng bật; kế hoạch nháp không hiện; chủ đầu tư không vào; không ghi được', async () => {
    await setFlags();
    await call('get', tvgs, `/du-an/${projectId}/chat-luong/ke-hoach`, undefined, 403);
    await call('get', tvgs, `/chat-luong/ke-hoach/${planId}`, undefined, 403);
    await call('get', tvgs, `/du-an/${projectId}/chat-luong/kiem-tra`, undefined, 403);
    await call('get', tvgs, `/du-an/${projectId}/chat-luong/thi-nghiem`, undefined, 403);
    await setFlags('tuVanGiamSatXemChatLuong');
    const plans = (await call('get', tvgs, `/du-an/${projectId}/chat-luong/ke-hoach`, undefined, 200)) as { id: string }[];
    expect(plans.map((p) => p.id)).toContain(planId);
    expect(plans.map((p) => p.id)).not.toContain(draftPlanId);
    await call('get', tvgs, `/chat-luong/ke-hoach/${planId}`, undefined, 200);
    const draftRes = await api(t.app, tvgs).get(`/chat-luong/ke-hoach/${draftPlanId}`);
    expect([403, 404]).toContain(draftRes.status);
    expect(Array.isArray(await call('get', tvgs, `/du-an/${projectId}/chat-luong/kiem-tra`, undefined, 200))).toBe(true);
    expect(Array.isArray(await call('get', tvgs, `/du-an/${projectId}/chat-luong/thi-nghiem`, undefined, 200))).toBe(true);
    // Chỉ đọc: không lập phiếu, không lập kế hoạch.
    const write = await api(t.app, tvgs).post(`/du-an/${projectId}/chat-luong/kiem-tra`, {});
    expect([403, 404]).toContain(write.status);
    // Chủ đầu tư không vào dù cờ bật.
    await call('get', owner, `/du-an/${projectId}/chat-luong/ke-hoach`, undefined, 403);
    await call('get', owner, `/du-an/${projectId}/chat-luong/kiem-tra`, undefined, 403);
    await setFlags();
  });

  it('"Giao việc" từ NCR: bản điền sẵn có liên kết NCR, tạo việc M20 qua đường dẫn công việc, NCR liệt kê việc đã giao', async () => {
    const ncr = await call('post', officer, `/du-an/${projectId}/chat-luong/ncr`, {
      tieuDe: 'Rỗ mặt bê tông bệ trụ (giả lập)', viTri: 'Bệ trụ T3', hangMucId: pierId, mucDo: 'TRUNG_BINH', hanSua: '2027-06-30', nguonPhatHien: 'KIEM_TRA_NOI_BO', nguoiXuLyId: engineer.id,
    }, 201);
    const draft = await call('get', chief, `/chat-luong/ncr/${ncr.id}/giao-viec`, undefined, 200);
    expect(draft.mau).toMatchObject({ duAnId: projectId, nguoiThucHienId: engineer.id, han: '2027-06-30', lienKet: [{ loai: 'NCR', ma: ncr.id }] });
    expect(draft.viecDaGiao).toEqual([]);
    const task = await call('post', chief, '/cong-viec', { tieuDe: draft.mau.tieuDe, moTa: draft.mau.moTa, nguoiThucHienId: draft.mau.nguoiThucHienId, duAnId: draft.mau.duAnId, han: draft.mau.han, lienKet: draft.mau.lienKet }, 201);
    const again = await call('get', officer, `/chat-luong/ncr/${ncr.id}/giao-viec`, undefined, 200);
    expect(again.viecDaGiao).toHaveLength(1);
    expect(again.viecDaGiao[0]).toMatchObject({ id: task.id, nguoiThucHienId: engineer.id });
    // Liên kết mở về đúng NCR với người xem được chất lượng.
    const ctxChief = { userId: chief.id, username: 'c', fullName: 'C', roles: [{ role: 'CHI_HUY_TRUONG' as const, projectId }], grants: [], external: false };
    expect(await openLink(t.prisma, ctxChief, 'NCR', ncr.id)).toBe(`du-an/${projectId}/chat-luong/ncr/${ncr.id}`);
    // Tài khoản ngoài không gọi được.
    await call('get', tvgs, `/chat-luong/ncr/${ncr.id}/giao-viec`, undefined, 403);
  });
});
