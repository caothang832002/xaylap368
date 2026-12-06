// M31-3 (docs/64 mục 3.4, 4.4, 4.8, 5; kiểm thử M31 số 2, 5, 6; PL-77, PL-15 — chỉ CANH_BAO, CHUA-DOI-CHIEU): NCR — phần mở rộng của tồn tại
// chất lượng, điều kiện báo đã sửa – đóng, kiểm tra lại, chấp thuận nhượng bộ, không tự đóng, nâng tồn tại, thầu phụ và tư vấn giám sát,
// cảnh báo PL-77 khi lập nghiệm thu, liên kết M20 loại NCR. Dữ liệu giả lập.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXTERNAL_FEATURES, EXTERNAL_FEATURES_OFF, externalRowCondition } from '../../app/server/src/access/external-access.js';
import type { ExternalFeatureFlags } from '../../app/server/src/access/user-context.js';
import { issueToken } from '../../app/server/src/auth/token.js';
import { PARTY_OBJECT_TYPES, partiesFor, DEFAULT_PARTY_TRACKING } from '../../app/server/src/fieldwork/party-status.js';
import type { Role } from '../../app/server/src/generated/prisma/enums.js';
import { acceptanceWarnings, analysisMissing, closeBlockers, ncrNumberOf, ncrSelfCloseBlocked, unknownCauseGroups } from '../../app/server/src/quality/ncr-calc.js';
import { DEFAULT_QUALITY_CONFIG } from '../../app/server/src/quality/quality-config.js';
import { LINK_TYPES, linkPath, openLink } from '../../app/server/src/work/work-links.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createContractViaApi, createPartner } from './helpers/fixtures.js';

const on = (...names: (keyof ExternalFeatureFlags)[]): ExternalFeatureFlags => ({ ...EXTERNAL_FEATURES_OFF, ...Object.fromEntries(names.map((n) => [n, true])) });

describe('M31-3: phép tính NCR không cần cơ sở dữ liệu', () => {
  it('số NCR- theo dãy riêng của dự án', () => {
    expect(ncrNumberOf(1)).toBe('NCR-0001');
    expect(ncrNumberOf(27)).toBe('NCR-0027');
  });

  it('TC M31 số 5 — báo đã sửa cần đủ nhóm nguyên nhân, mô tả nguyên nhân, hướng xử lý, biện pháp khắc phục (liệt kê phần thiếu)', () => {
    expect(analysisMissing({ causeGroups: [], causeDescription: ' ', disposition: null, correctiveAction: null })).toEqual(['nhóm nguyên nhân', 'mô tả nguyên nhân', 'hướng xử lý', 'biện pháp khắc phục']);
    expect(analysisMissing({ causeGroups: ['Tay nghề'], causeDescription: 'Thiếu con kê', disposition: 'SUA_CHUA', correctiveAction: null })).toEqual(['biện pháp khắc phục']);
    expect(analysisMissing({ causeGroups: ['Tay nghề'], causeDescription: 'Thiếu con kê', disposition: 'SUA_CHUA', correctiveAction: 'Bổ sung con kê' })).toEqual([]);
  });

  it('TC M31 số 5 — điều kiện đóng theo hướng xử lý: nhượng bộ cần chấp thuận; loại bỏ cần ghi chú và ảnh; sửa chữa chỉ cần lần kiểm tra lại đạt', () => {
    expect(closeBlockers({ disposition: 'SUA_CHUA', hasConcession: false, disposalNote: null, photoCount: 0 })).toEqual([]);
    expect(closeBlockers({ disposition: 'CHAP_NHAN_NHUONG_BO', hasConcession: false, disposalNote: null, photoCount: 3 })[0]).toMatch(/chấp thuận của tư vấn giám sát/);
    expect(closeBlockers({ disposition: 'CHAP_NHAN_NHUONG_BO', hasConcession: true, disposalNote: null, photoCount: 0 })).toEqual([]);
    expect(closeBlockers({ disposition: 'LOAI_BO', hasConcession: false, disposalNote: null, photoCount: 0 })).toHaveLength(2);
    expect(closeBlockers({ disposition: 'LOAI_BO', hasConcession: false, disposalNote: 'Đập bỏ, chở ra bãi thải', photoCount: 1 })).toEqual([]);
    expect(closeBlockers({ disposition: null, hasConcession: false, disposalNote: null, photoCount: 0 })).toEqual(['Chưa có hướng xử lý.']);
  });

  it('TC M31 số 5 — người mở và người chịu trách nhiệm xử lý không tự đóng; nhóm nguyên nhân theo cấu hình', () => {
    expect(ncrSelfCloseBlocked('a', 'a', 'b')).toMatch(/Người mở/);
    expect(ncrSelfCloseBlocked('b', 'a', 'b')).toMatch(/chịu trách nhiệm xử lý/);
    expect(ncrSelfCloseBlocked('c', 'a', 'b')).toBeNull();
    expect(unknownCauseGroups(['tay nghề', 'Thời tiết'], DEFAULT_QUALITY_CONFIG.nhomNguyenNhan)).toEqual(['Thời tiết']);
  });

  it('TC M31 số 2 — cảnh báo PL-77 khi nghiệm thu luôn CANH_BAO; NCR nghiêm trọng tô đỏ; không có mức CHAN', () => {
    const w = acceptanceWarnings({
      openNcrs: [{ number: 'NCR-0001', issueNumber: 'TT-0003', severity: 'NGHIEM_TRONG', title: 'Rỗ mặt bê tông' }, { number: 'NCR-0002', issueNumber: 'TT-0004', severity: 'NHE', title: 'Sai cao độ' }],
      missingItems: [{ content: 'Kiểm tra cốt thép', missing: 2 }],
      pendingHolds: [{ content: 'Kiểm tra cốt thép' }],
    });
    expect(w.map((x) => x.loai)).toEqual(['NCR_CHUA_DONG', 'NCR_CHUA_DONG', 'MUC_KIEM_TRA_THIEU', 'DIEM_DUNG_CHUA_CHAP_THUAN']);
    expect(w.every((x) => x.ma === 'PL-77' && x.muc === 'CANH_BAO')).toBe(true);
    expect(w.map((x) => x.nghiemTrong)).toEqual([true, false, false, false]);
    expect(w.every((x) => x.duongDan === null)).toBe(true);
    expect(JSON.stringify(w)).not.toMatch(/CHAN/);
    const linked = acceptanceWarnings({
      projectId: 'p1',
      openNcrs: [{ id: 'n1', number: 'NCR-0001', issueNumber: 'TT-0003', severity: 'NGHIEM_TRONG', title: 'Rỗ mặt bê tông' }],
      missingItems: [{ content: 'Kiểm tra cốt thép', missing: 2, wbsNodeId: 'w1' }],
      pendingHolds: [{ content: 'Kiểm tra cốt thép' }],
    });
    expect(linked.map((x) => x.duongDan)).toEqual(['du-an/p1/chat-luong/ncr/n1', 'du-an/p1/chat-luong/ho-so/w1', 'du-an/p1/chat-luong/ke-hoach']);
    expect(JSON.stringify(linked)).not.toMatch(/CHAN/);
  });

  it('PartyStatus loại NCR theo bên của tồn tại; cờ tư vấn giám sát xem chất lượng mặc định tắt; lọc dòng NCR theo tồn tại; liên kết M20 NCR', () => {
    expect(PARTY_OBJECT_TYPES).toContain('NCR');
    expect(partiesFor(DEFAULT_PARTY_TRACKING, 'NCR')).toEqual(DEFAULT_PARTY_TRACKING.TON_TAI);
    expect(EXTERNAL_FEATURES_OFF.tuVanGiamSatXemChatLuong).toBe(false);
    expect(EXTERNAL_FEATURES.find((f) => f.ma === 'tuVanGiamSatXemChatLuong')).toMatchObject({ vaiTro: 'TU_VAN_GIAM_SAT', cot: 'supervisorQuality' });
    const sub = { userId: 'u', username: 'u', fullName: 'U', roles: [{ role: 'THAU_PHU' as const, projectId: 'p1' }], grants: [], external: true, partnerId: 'pa', externalScope: { features: { p1: on('thauPhuXemTonTai') }, ownContracts: [] } };
    expect(externalRowCondition(sub, 'NonConformance')).toEqual({ siteIssue: { OR: [{ projectId: 'p1', responsiblePartnerId: 'pa' }] } });
    expect(externalRowCondition(sub, 'NonConformanceVerification')).toEqual({ nonConformance: { siteIssue: { OR: [{ projectId: 'p1', responsiblePartnerId: 'pa' }] } } });
    expect(LINK_TYPES).toContain('NCR');
    expect(linkPath('NCR', { id: '6f1c1f9e-3a59-4c62-9b4a-2b7a8f3e7a11', projectId: 'p1' })).toBe('du-an/p1/chat-luong/ncr/6f1c1f9e-3a59-4c62-9b4a-2b7a8f3e7a11');
  });
});

type Ncr = {
  id: string; so: string; tonTaiId: string; soTonTai: string; trangThai: string; soLanTraLai: number; nguoiXuLyId: string; huongXuLy: string | null;
  phanTich: { conThieu: string[] }; baoDaSuaDuoc: boolean; kiemTraLai: { ketQua: string }[]; chapThuanNhuongBo: { daCo: boolean } | null;
};

describe.skipIf(!hasDatabase)('M31-3: NCR qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let admin: TestUser;
  let director: TestUser;
  let chief: TestUser;
  let officer: TestUser;
  let engineer: TestUser;
  let accountant: TestUser;
  let subA: TestUser;
  let subB: TestUser;
  let tvgs: TestUser;
  let owner: TestUser;
  let partnerA: string;
  let contractId: string;
  let boqKey: string;
  let pierId: string;

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body ?? {});
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const file = async (entityType: string, entityId: string, by: TestUser) =>
    (await t.prisma.attachment.create({ data: { projectId, entityType, entityId, fileName: 'tep.jpg', mimeType: 'image/jpeg', size: 10, sha256: uniq('sha'), storageKey: uniq('key'), uploadedById: by.id } })).id;
  const external = async (role: Role, project: string, partnerId: string | null): Promise<TestUser> => {
    const user = await t.prisma.user.create({
      data: { username: uniq('ngoai'), fullName: `Tài khoản ngoài giả lập ${role}`, passwordHash: 'khong-dang-nhap-bang-mat-khau', external: true, partnerId, roles: { create: [{ role, projectId: project }] } },
    });
    return { id: user.id, token: issueToken(user.id) };
  };
  const setFlags = (...names: (keyof ExternalFeatureFlags)[]) => call('put', admin, `/du-an/${projectId}/tai-khoan-ngoai/pham-vi`, on(...names), 200);
  const openNcr = (user: TestUser, over: object = {}, status = 201) =>
    call('post', user, `/du-an/${projectId}/chat-luong/ncr`, {
      tieuDe: 'Rỗ mặt bê tông bệ trụ (giả lập)', viTri: 'Bệ trụ T3', hangMucId: pierId, mucDo: 'TRUNG_BINH', hanSua: '2026-12-20', nguonPhatHien: 'KIEM_TRA_NOI_BO',
      nguoiXuLyId: engineer.id, dongBoqKey: boqKey, khoiLuongAnhHuong: '2.5', donViKhoiLuong: 'm3', ...over,
    }, status) as Promise<Ncr & { chiTiet: string[] }>;
  const analysis = { nhomNguyenNhan: ['Tay nghề', 'Biện pháp thi công'], moTaNguyenNhan: 'Đầm chưa kỹ ở góc ván khuôn (giả lập)', huongXuLy: 'SUA_CHUA', bienPhapKhacPhuc: 'Đục bỏ phần rỗ, trát vữa không co ngót' };
  const fixed = async (ncr: Ncr, by: TestUser, status = 201) => {
    await file('SiteIssueFix', ncr.tonTaiId, by);
    return call('post', by, `/ton-tai/${ncr.tonTaiId}/da-sua`, { ghiChu: 'Đã sửa (giả lập)' }, status);
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (NCR M31-3)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (M31-3)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    officer = await createUser(t.prisma, [{ role: 'CAN_BO_CHAT_LUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    partnerA = (await createPartner(t.prisma, 'Thầu phụ giả lập A (M31-3)', ['THAU_PHU'])).id;
    const partnerB = (await createPartner(t.prisma, 'Thầu phụ giả lập B (M31-3)', ['THAU_PHU'])).id;
    subA = await external('THAU_PHU', projectId, partnerA);
    subB = await external('THAU_PHU', projectId, partnerB);
    tvgs = await external('TU_VAN_GIAM_SAT', projectId, null);
    owner = await external('CHU_DAU_TU', projectId, null);
    pierId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'T3', name: 'Trụ T3 (giả lập)', kind: 'TRU' } })).id;
    const editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (M31-3)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Công ty giả lập (M31-3)', ['THANH_VIEN_LIEN_DANH'], true);
    const c = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so: uniq('HĐ-NCR'), ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000', phan: [{ ma: 'P1', ten: 'Phần giả lập', loaiGia: 'DON_GIA_CO_DINH' }] });
    contractId = c.id;
    boqKey = randomUUID();
    await t.prisma.boqLine.create({
      data: { projectId, contractId, versionId: c.versions[0]!.id, partId: c.parts[0]!.id, lineKey: boqKey, description: 'Bê tông bệ trụ (giả lập)', unit: 'm3', quantity: '80', unitPrice: 0n, amount: 0n, wbsNodeId: pierId, isSubcontract: false },
    });
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('TC M31 số 5 — mở NCR sinh SiteIssue + NonConformance trong một giao dịch, có cả số TT- và NCR-; đúng quyền; người xử lý phải ở dự án', async () => {
    await openNcr(accountant, {}, 403);
    const foreign = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProjectId }]);
    expect((await openNcr(officer, { nguoiXuLyId: foreign.id }, 400)).chiTiet[0]).toMatch(/Người chịu trách nhiệm xử lý/);
    expect(await t.prisma.nonConformance.count({ where: { projectId } })).toBe(0);
    const ncr = await openNcr(officer);
    expect(ncr.so).toMatch(/^NCR-\d{4}$/);
    expect(ncr.soTonTai).toMatch(/^TT-\d{4}$/);
    expect(ncr).toMatchObject({ trangThai: 'MO', nguoiXuLyId: engineer.id, baoDaSuaDuoc: false });
    const issue = await t.prisma.siteIssue.findUniqueOrThrow({ where: { id: ncr.tonTaiId } });
    expect(issue).toMatchObject({ kind: 'CHAT_LUONG', responsibleName: '368', createdById: officer.id });
    // Trạng thái theo bên: một dòng CHUA_XEM cho mỗi bên của cấu hình tồn tại, loại NCR.
    expect(await t.prisma.partyStatus.count({ where: { objectType: 'NCR', objectId: ncr.id } })).toBe(2);
    // Người có quyền xem (kế toán) đọc được; tồn tại hiện nhãn NCR.
    expect((await call('get', accountant, `/chat-luong/ncr/${ncr.id}`, undefined, 200)).so).toBe(ncr.so);
    expect((await call('get', officer, `/ton-tai/${ncr.tonTaiId}`, undefined, 200)).ncr).toEqual({ id: ncr.id, so: ncr.so });
  });

  it('TC M31 số 5 — báo đã sửa khi thiếu phân tích bị từ chối kèm danh sách thiếu; kiểm tra lại KHONG_DAT về MO và tăng số lần trả lại; không đóng khi chưa có lần DAT; người mở và người xử lý không tự đóng', async () => {
    const ncr = await openNcr(officer);
    const refused = await fixed(ncr, engineer, 400);
    expect(refused.thieu).toEqual(['nhóm nguyên nhân', 'mô tả nguyên nhân', 'hướng xử lý', 'biện pháp khắc phục']);
    expect(refused.message).toMatch(/chưa báo đã sửa/);
    // Nhóm nguyên nhân phải có trong cấu hình.
    await call('put', engineer, `/chat-luong/ncr/${ncr.id}/phan-tich`, { ...analysis, nhomNguyenNhan: ['Thời tiết'] }, 400);
    expect((await call('put', engineer, `/chat-luong/ncr/${ncr.id}/phan-tich`, analysis, 200)).baoDaSuaDuoc).toBe(true);
    // Đóng/trả lại bằng đường dẫn tồn tại thường: không được (NCR đi qua kiểm tra lại).
    await fixed(ncr, engineer);
    await call('post', director, `/ton-tai/${ncr.tonTaiId}/dong`, {}, 409);
    await call('post', director, `/ton-tai/${ncr.tonTaiId}/tra-lai`, { lyDo: 'x' }, 409);
    // Kiểm tra lại: kỹ thuật không có quyền; KHONG_DAT phải có lý do.
    await call('post', engineer, `/chat-luong/ncr/${ncr.id}/kiem-tra-lai`, { ketQua: 'DAT' }, 403);
    await call('post', director, `/chat-luong/ncr/${ncr.id}/kiem-tra-lai`, { ketQua: 'KHONG_DAT' }, 400);
    const back = (await call('post', director, `/chat-luong/ncr/${ncr.id}/kiem-tra-lai`, { ketQua: 'KHONG_DAT', ghiChu: 'Còn rỗ ở mép (giả lập)' }, 201)) as Ncr;
    expect(back).toMatchObject({ trangThai: 'MO', soLanTraLai: 1 });
    expect(back.kiemTraLai.map((v) => v.ketQua)).toEqual(['KHONG_DAT']);
    // Đang MO: chưa kiểm tra lại được (chưa có lần DAT thì không đóng).
    await call('post', director, `/chat-luong/ncr/${ncr.id}/kiem-tra-lai`, { ketQua: 'DAT' }, 409);
    expect((await t.prisma.siteIssue.findUniqueOrThrow({ where: { id: ncr.tonTaiId } })).status).toBe('MO');
    await fixed(ncr, engineer);
    // Người mở (cán bộ chất lượng có đủ quyền) không tự đóng; người xử lý cũng không.
    expect((await call('post', officer, `/chat-luong/ncr/${ncr.id}/kiem-tra-lai`, { ketQua: 'DAT' }, 403)).message).toMatch(/Người mở NCR/);
    const handlerNcr = await openNcr(chief, { nguoiXuLyId: officer.id });
    await call('put', officer, `/chat-luong/ncr/${handlerNcr.id}/phan-tich`, analysis, 200);
    await fixed(handlerNcr, officer);
    expect((await call('post', officer, `/chat-luong/ncr/${handlerNcr.id}/kiem-tra-lai`, { ketQua: 'DAT' }, 403)).message).toMatch(/chịu trách nhiệm xử lý/);
    // Người khác có quyền: đóng.
    const closed = (await call('post', director, `/chat-luong/ncr/${ncr.id}/kiem-tra-lai`, { ketQua: 'DAT', ghiChu: 'Đạt (giả lập)' }, 201)) as Ncr;
    expect(closed).toMatchObject({ trangThai: 'DONG', soLanTraLai: 1 });
    expect(closed.kiemTraLai.map((v) => v.ketQua)).toEqual(['KHONG_DAT', 'DAT']);
    expect(await t.prisma.nonConformanceVerification.count({ where: { nonConformanceId: ncr.id } })).toBe(2);
  });

  it('TC M31 số 5 — CHAP_NHAN_NHUONG_BO thiếu ghi nhận chấp thuận thì không đóng; có chấp thuận (tệp đính vào NCR) thì đóng được; LOAI_BO cần ghi chú', async () => {
    const ncr = await openNcr(officer);
    await call('put', engineer, `/chat-luong/ncr/${ncr.id}/phan-tich`, { ...analysis, huongXuLy: 'CHAP_NHAN_NHUONG_BO' }, 200);
    await fixed(ncr, engineer);
    const refused = await call('post', director, `/chat-luong/ncr/${ncr.id}/kiem-tra-lai`, { ketQua: 'DAT' }, 400);
    expect(refused.message).toMatch(/chấp thuận của tư vấn giám sát hoặc chủ đầu tư/);
    // Tệp phải đính vào chính NCR này.
    const stray = await file('SiteIssue', ncr.tonTaiId, director);
    await call('post', director, `/chat-luong/ncr/${ncr.id}/chap-thuan-nhuong-bo`, { ben: 'TU_VAN_GIAM_SAT', tenNguoi: 'Kỹ sư TVGS giả lập', thoiDiem: '2026-12-01T08:00:00+07:00', tepId: stray }, 400);
    const doc = await file('NonConformance', ncr.id, director);
    await call('post', engineer, `/chat-luong/ncr/${ncr.id}/chap-thuan-nhuong-bo`, { ben: 'TU_VAN_GIAM_SAT', tenNguoi: 'Kỹ sư TVGS giả lập', thoiDiem: '2026-12-01T08:00:00+07:00', tepId: doc }, 403);
    const withConsent = await call('post', director, `/chat-luong/ncr/${ncr.id}/chap-thuan-nhuong-bo`, { ben: 'TU_VAN_GIAM_SAT', tenNguoi: 'Kỹ sư TVGS giả lập', thoiDiem: '2026-12-01T08:00:00+07:00', tepId: doc }, 201);
    expect(withConsent.chapThuanNhuongBo).toMatchObject({ daCo: true, ben: 'TU_VAN_GIAM_SAT', tenNguoi: 'Kỹ sư TVGS giả lập' });
    expect((await call('post', chief, `/chat-luong/ncr/${ncr.id}/kiem-tra-lai`, { ketQua: 'DAT' }, 201)).trangThai).toBe('DONG');

    const scrap = await openNcr(officer);
    await call('put', engineer, `/chat-luong/ncr/${scrap.id}/phan-tich`, { ...analysis, huongXuLy: 'LOAI_BO' }, 200);
    await fixed(scrap, engineer);
    expect((await call('post', director, `/chat-luong/ncr/${scrap.id}/kiem-tra-lai`, { ketQua: 'DAT' }, 400)).message).toMatch(/ghi chú cách loại bỏ/);
  });

  it('TC M31 số 5 — nâng tồn tại chất lượng có sẵn thành NCR giữ nguyên số TT-; tồn tại an toàn không nâng được; nâng hai lần bị từ chối', async () => {
    const issue = await call('post', chief, `/du-an/${projectId}/ton-tai`, { loai: 'CHAT_LUONG', mucDo: 'NHE', tieuDe: 'Sai cao độ mặt bệ (giả lập)', viTri: 'Bệ trụ T3', nguoiChiuTrachNhiem: 'Tổ bê tông', hanSua: '2026-12-25' }, 201);
    const safety = await call('post', chief, `/du-an/${projectId}/ton-tai`, { loai: 'AN_TOAN', mucDo: 'NHE', tieuDe: 'Thiếu lan can (giả lập)', viTri: 'Sàn công tác', nguoiChiuTrachNhiem: 'Tổ giàn giáo', hanSua: '2026-12-25' }, 201);
    const body = { nguonPhatHien: 'TU_VAN_GIAM_SAT', nguoiXuLyId: engineer.id };
    await call('post', engineer, `/ton-tai/${safety.id}/nang-ncr`, body, 400);
    await call('post', accountant, `/ton-tai/${issue.id}/nang-ncr`, body, 403);
    const up = (await call('post', engineer, `/ton-tai/${issue.id}/nang-ncr`, body, 201)) as Ncr;
    expect(up.soTonTai).toBe(issue.so);
    expect(up.tonTaiId).toBe(issue.id);
    expect(up.so).toMatch(/^NCR-/);
    await call('post', engineer, `/ton-tai/${issue.id}/nang-ncr`, body, 409);
    // Hủy như tồn tại thường: không được khi đã là NCR.
    await call('post', chief, `/ton-tai/${issue.id}/huy`, { lyDo: 'Mở nhầm' }, 409);
  });

  it('mở từ nguồn: phiếu kiểm tra chất lượng / biên bản phải không đạt; mỗi nguồn một NCR; NCR nghiêm trọng báo ngay chỉ huy trưởng, giám đốc dự án; liên kết M20 NCR theo quyền xem', async () => {
    await openNcr(officer, { nguon: { loai: 'NGHIEM_THU', id: randomUUID() } }, 400);
    const record = await call('post', engineer, `/du-an/${projectId}/nghiem-thu/bien-ban`, { hopDongId: contractId, loai: 'NOI_BO', so: uniq('NT-KD'), ngay: '2026-12-01', ketLuan: 'KHONG_DAT' }, 201);
    const fromRecord = await openNcr(officer, { mucDo: 'NGHIEM_TRONG', nguonPhatHien: 'NGHIEM_THU', nguon: { loai: 'NGHIEM_THU', id: record.id } });
    await openNcr(officer, { nguon: { loai: 'NGHIEM_THU', id: record.id } }, 409);
    const issue = await t.prisma.siteIssue.findUniqueOrThrow({ where: { id: fromRecord.tonTaiId } });
    expect(issue).toMatchObject({ sourceType: 'NGHIEM_THU', sourceId: record.id });
    const notes = await t.prisma.reminderNotification.findMany({ where: { entityId: fromRecord.id, kind: 'CHAT_LUONG' } });
    expect(notes.map((n) => n.userId).sort()).toEqual([chief.id, director.id].sort());
    // M20: người có CHAT_LUONG_XEM mở được; mã lạ không mở được.
    const ctx = { userId: chief.id, username: 'chief', fullName: 'Chỉ huy trưởng giả lập', roles: [{ role: 'CHI_HUY_TRUONG' as const, projectId }], grants: [], external: false };
    expect(await openLink(t.prisma, ctx, 'NCR', fromRecord.id)).toBe(`du-an/${projectId}/chat-luong/ncr/${fromRecord.id}`);
    expect(await openLink(t.prisma, ctx, 'NCR', randomUUID())).toBeNull();
  });

  it('TC M31 số 2 — lập biên bản nghiệm thu cho dòng BOQ có mục kế hoạch thiếu, NCR chưa đóng, điểm dừng chưa chấp thuận → cảnh báo PL-77 liệt kê đúng, biên bản vẫn lưu', async () => {
    const plan = await t.prisma.qualityPlan.create({ data: { projectId, name: 'Kế hoạch giả lập (M31-3)', status: 'HIEU_LUC', createdById: officer.id } });
    await t.prisma.qualityPlanItem.create({
      data: { projectId, planId: plan.id, wbsNodeId: pierId, boqLineKey: boqKey, content: 'Kiểm tra cốt thép bệ trụ (giả lập)', kind: 'KIEM_TRA_HIEN_TRUONG', frequency: 'THEO_SO_LAN', fixedCount: 2, pointType: 'DIEM_DUNG', performer: 'NHA_THAU' },
    });
    const open = await openNcr(officer, { mucDo: 'NGHIEM_TRONG', tieuDe: 'Nứt bề mặt bệ (giả lập)' });
    const res = await call('post', engineer, `/du-an/${projectId}/nghiem-thu/bien-ban`, {
      hopDongId: contractId, loai: 'CONG_VIEC', so: uniq('NT-CV'), ngay: '2026-12-02', hangMucId: pierId, viTri: 'Bệ trụ T3', dong: [{ dongBoqKey: boqKey, khoiLuong: '10' }],
    }, 201);
    const warnings = res.canhBaoChatLuong as { ma: string; muc: string; loai: string; noiDung: string; nghiemTrong: boolean }[];
    expect(warnings.every((w) => w.ma === 'PL-77' && w.muc === 'CANH_BAO')).toBe(true);
    const ncrWarning = warnings.find((w) => w.noiDung.startsWith(open.so));
    expect(ncrWarning).toMatchObject({ loai: 'NCR_CHUA_DONG', nghiemTrong: true });
    expect(warnings.find((w) => w.loai === 'MUC_KIEM_TRA_THIEU')?.noiDung).toMatch(/Kiểm tra cốt thép bệ trụ.*thiếu 2 lần/);
    expect(warnings.some((w) => w.loai === 'DIEM_DUNG_CHUA_CHAP_THUAN')).toBe(true);
    // NCR đã đóng không còn trong cảnh báo (NCR của bài trước đã đóng).
    const closedNumbers = (await t.prisma.nonConformance.findMany({ where: { projectId, siteIssue: { status: 'DONG' } }, select: { number: true } })).map((n) => n.number);
    expect(closedNumbers.length).toBeGreaterThan(0);
    for (const n of closedNumbers) expect(warnings.some((w) => w.noiDung.startsWith(`${n} `))).toBe(false);
    // Biên bản vẫn lưu (nháp) và xem trước cảnh báo cho cùng dòng cho kết quả như vậy.
    expect(await t.prisma.acceptanceRecord.count({ where: { id: res.id } })).toBe(1);
    const preview = await call('get', engineer, `/du-an/${projectId}/chat-luong/canh-bao-nghiem-thu?dongBoqKeys=${boqKey}&hangMucId=${pierId}&viTri=${encodeURIComponent('Bệ trụ T3')}`, undefined, 200);
    expect(preview.canhBao).toHaveLength(warnings.length);
    // Không có cấu hình hay quy tắc nào chuyển cảnh báo này thành chặn.
    expect(JSON.stringify(preview)).not.toMatch(/"CHAN"/);
  });

  it('TC M31 số 6 — thầu phụ ghi phân tích và báo đã sửa NCR của đối tác mình; NCR đối tác khác bị từ chối; không đóng được', async () => {
    const forA = await openNcr(officer, { doiTacChiuTrachNhiemId: partnerA, tieuDe: 'Sai lớp bảo vệ cốt thép — thầu phụ A (giả lập)' });
    const internalOnly = await openNcr(officer);
    // Cờ thauPhuXemTonTai tắt: không vào.
    await call('get', subA, `/du-an/${projectId}/chat-luong/ncr`, undefined, 403);
    await setFlags('thauPhuXemTonTai');
    const seen = (await call('get', subA, `/du-an/${projectId}/chat-luong/ncr`, undefined, 200)) as Ncr[];
    expect(seen.map((r) => r.id)).toContain(forA.id);
    expect(seen.map((r) => r.id)).not.toContain(internalOnly.id);
    await call('get', subA, `/chat-luong/ncr/${internalOnly.id}`, undefined, 404);
    await call('get', subB, `/chat-luong/ncr/${forA.id}`, undefined, 404);
    await call('put', subB, `/thau-phu/ncr/${forA.id}/phan-tich`, analysis, 404);
    // Thầu phụ chưa ghi phân tích: báo đã sửa bị từ chối kèm danh sách thiếu.
    await file('SiteIssueFix', forA.tonTaiId, subA);
    expect((await call('post', subA, `/thau-phu/ton-tai/${forA.tonTaiId}/bao-da-sua`, {}, 400)).thieu).toContain('hướng xử lý');
    await call('put', subA, `/thau-phu/ncr/${forA.id}/phan-tich`, { ...analysis, huongXuLy: 'CHAP_NHAN_NHUONG_BO' }, 403);
    await call('put', subA, `/thau-phu/ncr/${forA.id}/phan-tich`, analysis, 200);
    expect((await call('post', subA, `/thau-phu/ton-tai/${forA.tonTaiId}/bao-da-sua`, {}, 201)).trangThai).toBe('DA_SUA');
    // Không đóng, không kiểm tra lại được.
    await call('post', subA, `/chat-luong/ncr/${forA.id}/kiem-tra-lai`, { ketQua: 'DAT' }, 403);
    await call('post', subA, `/ton-tai/${forA.tonTaiId}/dong`, {}, 403);
    await setFlags();
  });

  it('TC M31 số 6 — tư vấn giám sát chỉ thấy NCR khi cờ chất lượng bật, cập nhật trạng thái bên mình; chủ đầu tư không vào; chấp thuận điểm dừng bằng tài khoản tư vấn giám sát ghi đúng người', async () => {
    const ncr = await openNcr(officer, { tieuDe: 'Sai kích thước ván khuôn (giả lập)' });
    expect(await call('get', admin, `/du-an/${projectId}/tai-khoan-ngoai/pham-vi`, undefined, 200)).toMatchObject({ tuVanGiamSatXemChatLuong: false });
    await call('get', tvgs, `/du-an/${projectId}/chat-luong/ncr`, undefined, 403);
    await call('get', tvgs, `/chat-luong/ncr/${ncr.id}/trang-thai-ben`, undefined, 403);
    await setFlags('tuVanGiamSatXemChatLuong');
    const rows = (await call('get', tvgs, `/du-an/${projectId}/chat-luong/ncr`, undefined, 200)) as Ncr[];
    expect(rows.map((r) => r.id)).toContain(ncr.id);
    const detail = await call('get', tvgs, `/chat-luong/ncr/${ncr.id}`, undefined, 200);
    expect(detail.lichSu).toEqual([]);
    const status = await call('post', tvgs, `/chat-luong/ncr/${ncr.id}/trang-thai-ben`, { ben: 'TU_VAN_GIAM_SAT', trangThai: 'DANG_XEM' }, 201);
    expect(status.hienTai.find((r: { ben: string }) => r.ben === 'TU_VAN_GIAM_SAT')).toMatchObject({ trangThai: 'DANG_XEM', nguoiCapNhatId: tvgs.id });
    await call('post', tvgs, `/chat-luong/ncr/${ncr.id}/trang-thai-ben`, { ben: 'NHA_THAU', trangThai: 'DONG_Y' }, 403);
    // Tư vấn giám sát không mở, không phân tích, không kiểm tra lại NCR.
    await call('post', tvgs, `/du-an/${projectId}/chat-luong/ncr`, {}, 403);
    await call('post', tvgs, `/chat-luong/ncr/${ncr.id}/kiem-tra-lai`, { ketQua: 'DAT' }, 403);
    // Chủ đầu tư: không vào.
    await call('get', owner, `/du-an/${projectId}/chat-luong/ncr`, undefined, 403);
    await call('get', owner, `/chat-luong/ncr/${ncr.id}/trang-thai-ben`, undefined, 403);
    // Chấp thuận điểm dừng bằng tài khoản tư vấn giám sát (M31-1b): ghi đúng người, không phải ghi nhận hộ.
    const plan = await t.prisma.qualityPlan.create({ data: { projectId, name: 'Kế hoạch điểm dừng (M31-3)', status: 'HIEU_LUC', createdById: officer.id } });
    const hold = await t.prisma.qualityPlanItem.create({ data: { projectId, planId: plan.id, wbsNodeId: pierId, content: 'Nghiệm thu cốt thép trước khi đổ (giả lập)', kind: 'KIEM_TRA_HIEN_TRUONG', frequency: 'MOI_LAN', pointType: 'DIEM_DUNG', performer: 'NHA_THAU' } });
    const rel = await call('post', tvgs, `/chat-luong/ke-hoach-muc/${hold.id}/diem-dung`, { viTri: 'Bệ trụ T3', ketQua: 'CHAP_THUAN' }, 201);
    expect(rel).toMatchObject({ nguoiChapThuanId: tvgs.id, ghiNhanHo: false });
    await setFlags();
    await call('get', tvgs, `/chat-luong/ncr/${ncr.id}`, undefined, 403);
  });
});
