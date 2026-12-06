// M27-3 (docs/58 mục F.3, F.4, kiểm thử F.8 số 5): trạng thái theo từng bên của tồn tại, hỏi đáp, đề trình.
// Sinh CHUA_XEM theo cấu hình dự án; tài khoản ngoài chỉ đổi bên mình; ghi nhận hộ bắt buộc tên và tệp;
// lịch sử chỉ thêm. Không đổi luồng trạng thái chính của M10 (mở – đã sửa – đóng; trình – trả lời).
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  decidePartyUpdate,
  DEFAULT_PARTY_TRACKING,
  latestByParty,
  normalizeParties,
  partiesFor,
  trackingFromRow,
} from '../../app/server/src/fieldwork/party-status.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const fromToday = (offset: number) => new Date(Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`) + offset * 86_400_000).toISOString().slice(0, 10);

const DEFAULTS = {
  TON_TAI: ['NHA_THAU', 'TU_VAN_GIAM_SAT'],
  HOI_DAP: ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU'],
  DE_TRINH: ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU'],
};
const ALL = ['NHA_THAU', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU'] as const;

type PartyRow = {
  id: string;
  ben: string;
  trangThai: string;
  ghiChu: string | null;
  tenNguoi: string | null;
  ghiNhanHo: boolean;
  tepId: string | null;
  nguoiCapNhatId: string | null;
  thuTu: number;
};
type PartyView = { loai: string; doiTuongId: string; duAnId: string; hienTai: PartyRow[]; lichSu: PartyRow[] };

describe('M27-3: quy tắc trạng thái theo bên (hàm thuần)', () => {
  it('chuẩn hóa bên theo thứ tự cố định, bỏ trùng và giá trị lạ; mặc định không bị sửa khi nhân bản', () => {
    expect(normalizeParties(['CHU_DAU_TU', 'NHA_THAU', 'NHA_THAU', 'KHAC', 'TU_VAN_GIAM_SAT'])).toEqual(ALL);
    expect(normalizeParties([])).toEqual([]);
    const fresh = trackingFromRow(null);
    expect(fresh).toEqual({ macDinh: true, tracking: DEFAULTS });
    fresh.tracking.TON_TAI.push('CHU_DAU_TU');
    expect(DEFAULT_PARTY_TRACKING.TON_TAI).toEqual(['NHA_THAU', 'TU_VAN_GIAM_SAT']);
    expect(trackingFromRow({ tonTai: ['CHU_DAU_TU'], hoiDap: [], deTrinh: ['TU_VAN_GIAM_SAT', 'NHA_THAU'] })).toEqual({
      macDinh: false,
      tracking: { TON_TAI: ['CHU_DAU_TU'], HOI_DAP: [], DE_TRINH: ['NHA_THAU', 'TU_VAN_GIAM_SAT'] },
    });
    expect(partiesFor(DEFAULT_PARTY_TRACKING, 'TON_TAI')).toEqual(DEFAULTS.TON_TAI);
  });

  it('dòng hiện tại là seq lớn nhất của mỗi bên, theo thứ tự bên chuẩn', () => {
    const rows = [
      { party: 'CHU_DAU_TU', seq: 1, status: 'CHUA_XEM' },
      { party: 'NHA_THAU', seq: 2, status: 'DONG_Y' },
      { party: 'NHA_THAU', seq: 1, status: 'CHUA_XEM' },
      { party: 'TU_VAN_GIAM_SAT', seq: 4, status: 'DANG_XEM' },
      { party: 'TU_VAN_GIAM_SAT', seq: 3, status: 'CHUA_XEM' },
    ];
    expect(latestByParty(rows).map((row) => `${row.party}:${row.seq}`)).toEqual(['NHA_THAU:2', 'TU_VAN_GIAM_SAT:4', 'CHU_DAU_TU:1']);
  });

  it('tài khoản ngoài chỉ bên mình; ghi nhận hộ khi chưa có tài khoản thì bắt buộc tên và tệp; cột nhà thầu cập nhật trực tiếp', () => {
    const base = { external: false, ownParties: [] as const, party: 'TU_VAN_GIAM_SAT' as const, tracked: ALL, permissions: ['TON_TAI_SUA'], objectType: 'TON_TAI' as const, partyHasAccount: false, hasName: true, hasFile: true };
    expect(decidePartyUpdate({ ...base, party: 'CHU_DAU_TU', tracked: ['NHA_THAU'] })).toMatchObject({ ok: false, httpStatus: 400, message: 'Bên này không được theo dõi trên đối tượng này.' });
    expect(decidePartyUpdate({ ...base, external: true, ownParties: ['TU_VAN_GIAM_SAT'], party: 'CHU_DAU_TU', hasName: false, hasFile: false })).toMatchObject({ ok: false, httpStatus: 403, message: 'Tài khoản ngoài chỉ đổi được trạng thái của bên mình.' });
    expect(decidePartyUpdate({ ...base, external: true, ownParties: ['TU_VAN_GIAM_SAT'], party: 'NHA_THAU', hasName: false, hasFile: false })).toMatchObject({ ok: false, httpStatus: 403 });
    expect(decidePartyUpdate({ ...base, external: true, ownParties: ['TU_VAN_GIAM_SAT'], hasName: true, hasFile: false })).toMatchObject({ ok: false, httpStatus: 400, message: 'Tài khoản của bên này tự cập nhật, không ghi nhận hộ.' });
    expect(decidePartyUpdate({ ...base, external: true, ownParties: ['TU_VAN_GIAM_SAT'], permissions: [], hasName: false, hasFile: false })).toEqual({ ok: true, mode: 'tu-cap-nhat' });
    expect(decidePartyUpdate({ ...base, permissions: ['TON_TAI_DONG'], hasName: false, hasFile: false })).toMatchObject({ ok: false, httpStatus: 403 });
    expect(decidePartyUpdate({ ...base, party: 'NHA_THAU' })).toMatchObject({ ok: false, httpStatus: 400, message: 'Cột nhà thầu do người trong công ty cập nhật trực tiếp, không ghi nhận hộ.' });
    expect(decidePartyUpdate({ ...base, party: 'NHA_THAU', hasName: false, hasFile: false })).toEqual({ ok: true, mode: 'nha-thau' });
    expect(decidePartyUpdate({ ...base, partyHasAccount: true, hasName: false, hasFile: false })).toMatchObject({ ok: false, httpStatus: 403, message: 'Bên này đã có tài khoản trên dự án. Chỉ tài khoản của bên đó đổi được cột này.' });
    expect(decidePartyUpdate({ ...base, hasName: false })).toMatchObject({ ok: false, httpStatus: 400, message: 'Ghi nhận hộ phải ghi tên người của bên đó.' });
    expect(decidePartyUpdate({ ...base, hasFile: false })).toMatchObject({ ok: false, httpStatus: 400, message: 'Ghi nhận hộ phải đính kèm văn bản hoặc tệp.' });
    expect(decidePartyUpdate(base)).toEqual({ ok: true, mode: 'ghi-nhan-ho' });
    expect(decidePartyUpdate({ ...base, objectType: 'HOI_DAP', permissions: ['DE_TRINH_TRA_LOI'] })).toEqual({ ok: true, mode: 'ghi-nhan-ho' });
    expect(decidePartyUpdate({ ...base, objectType: 'DE_TRINH', permissions: ['DE_TRINH_LAP'], partyHasAccount: false })).toEqual({ ok: true, mode: 'ghi-nhan-ho' });
  });
});

describe.skipIf(!hasDatabase)('M27-3: trạng thái theo từng bên (PostgreSQL) — F.8 số 5', () => {
  let t: TestApp;
  let projectAccounts: string;
  let projectOpen: string;
  let projectExpire: string;
  let otherProjectId: string;
  let engineer: TestUser;
  let chief: TestUser;
  let director: TestUser;
  let keeper: TestUser;
  let outsider: TestUser;
  let admin: TestUser;
  let tvgs: TestUser;
  let owner: TestUser;
  let sub: TestUser;
  const PASSWORD = 'mat-khau-gia-lap-ngoai';

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  const issue = (extra: object = {}) => ({ loai: 'CHAT_LUONG', mucDo: 'TRUNG_BINH', tieuDe: 'Rỗ bề mặt bê tông (giả lập)', viTri: 'Trụ T2', nguoiChiuTrachNhiem: 'Tổ bê tông giả lập', hanSua: fromToday(5), ...extra });
  const rfi = (extra: object = {}) => ({ tieuDe: 'Chiều dài neo thép chờ (giả lập)', cauHoi: 'Bản vẽ không ghi chiều dài neo.', nguoiTraLoi: 'Tư vấn thiết kế giả lập', hanTraLoi: fromToday(4), ...extra });
  const draft = (extra: object = {}) => ({ loai: 'BIEN_PHAP_THI_CONG', tieuDe: 'Biện pháp thi công (giả lập)', nguoiNhan: 'Tư vấn giám sát giả lập', ...extra });
  const evidence = async (user: TestUser, objectId: string, name = 'van-ban-ghi-nhan.pdf') => {
    const res = await api(t.app, user).upload('/tep', Buffer.from(`văn bản giả lập ${name} ${Math.random()}`), name, { doiTuong: 'PartyStatusEvidence', doiTuongId: objectId });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.id as string;
  };
  const stamp = (ben: string, trangThai: string, extra: object = {}) => ({ ben, trangThai, ...extra });
  const brief = (rows: PartyRow[]) => rows.map((row) => ({ id: row.id, ben: row.ben, trangThai: row.trangThai, thuTu: row.thuTu, ghiNhanHo: row.ghiNhanHo, tenNguoi: row.tenNguoi }));

  const invite = async (projectId: string, vaiTro: 'TU_VAN_GIAM_SAT' | 'CHU_DAU_TU' | 'THAU_PHU', extra: object = {}) => {
    const username = uniq('ngoai');
    const created = await post(admin, '/tai-khoan-ngoai', { tenDangNhap: username, hoTen: `Người ngoài giả lập ${vaiTro}`, matKhau: PASSWORD, duAnId: projectId, vaiTro, ...extra });
    const token = (await api(t.app).post('/dang-nhap', { tenDangNhap: username, matKhau: PASSWORD }).expect(200)).body.token as string;
    return { id: created.id as string, token };
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectAccounts = await createProject(t.prisma, 'Dự án có tài khoản ngoài giả lập');
    projectOpen = await createProject(t.prisma, 'Dự án chưa có tài khoản ngoài giả lập');
    projectExpire = await createProject(t.prisma, 'Dự án tài khoản ngoài hết hạn giả lập');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (trạng thái bên)');
    const on = (role: 'KY_THUAT_HIEN_TRUONG' | 'CHI_HUY_TRUONG' | 'GIAM_DOC_DU_AN') =>
      [projectAccounts, projectOpen, projectExpire].map((projectId) => ({ role, projectId }));
    engineer = await createUser(t.prisma, on('KY_THUAT_HIEN_TRUONG'));
    chief = await createUser(t.prisma, on('CHI_HUY_TRUONG'));
    director = await createUser(t.prisma, on('GIAM_DOC_DU_AN'));
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId: projectAccounts }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const partner = await createPartner(t.prisma, 'Thầu phụ giả lập (trạng thái bên)', ['THAU_PHU']);
    await put(director, `/du-an/${projectAccounts}/trang-thai-ben/cau-hinh`, { ...DEFAULTS, TON_TAI: ALL });
    tvgs = await invite(projectAccounts, 'TU_VAN_GIAM_SAT');
    owner = await invite(projectAccounts, 'CHU_DAU_TU');
    sub = await invite(projectAccounts, 'THAU_PHU', { doiTacId: partner.id });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('bài bắt buộc — F.8 số 5: sinh CHUA_XEM; tư vấn không đổi cột chủ đầu tư và nhà thầu; ghi nhận hộ cần tên và tệp; lịch sử chỉ thêm; đồng ý hết vẫn không tự đóng tồn tại chất lượng', async () => {
    const opened = await post(chief, `/du-an/${projectAccounts}/ton-tai`, issue({ moTa: 'Rỗ tổ ong khoảng 0,4 m2 (giả lập)' }));
    expect(opened.trangThai).toBe('MO');
    const seeded = (await get(engineer, `/ton-tai/${opened.id}/trang-thai-ben`)) as PartyView;
    expect(seeded.loai).toBe('TON_TAI');
    expect(seeded.duAnId).toBe(projectAccounts);
    expect(brief(seeded.hienTai)).toEqual([
      { id: seeded.hienTai[0].id, ben: 'NHA_THAU', trangThai: 'CHUA_XEM', thuTu: 1, ghiNhanHo: false, tenNguoi: null },
      { id: seeded.hienTai[1].id, ben: 'TU_VAN_GIAM_SAT', trangThai: 'CHUA_XEM', thuTu: 1, ghiNhanHo: false, tenNguoi: null },
      { id: seeded.hienTai[2].id, ben: 'CHU_DAU_TU', trangThai: 'CHUA_XEM', thuTu: 1, ghiNhanHo: false, tenNguoi: null },
    ]);
    expect(seeded.hienTai.every((row) => row.nguoiCapNhatId === null && row.tepId === null)).toBe(true);
    expect(seeded.lichSu).toHaveLength(3);

    // Tài khoản ngoài chỉ đổi bên mình. Không gửi tên, không gửi tệp.
    await post(tvgs, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('CHU_DAU_TU', 'DONG_Y'), 403);
    await post(tvgs, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('NHA_THAU', 'DANG_XEM'), 403);
    await post(owner, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('TU_VAN_GIAM_SAT', 'DONG_Y'), 403);
    await post(tvgs, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('TU_VAN_GIAM_SAT', 'DANG_XEM', { tenNguoi: 'Ông A giả lập' }), 400);
    const tvgsFile = await evidence(engineer, opened.id, 'khong-dung-cho-tu-cap-nhat.pdf');
    await post(tvgs, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('TU_VAN_GIAM_SAT', 'DANG_XEM', { tepDinhKemId: tvgsFile }), 400);
    const seen = (await post(tvgs, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('TU_VAN_GIAM_SAT', 'DANG_XEM', { ghiChu: 'Đang xem tại hiện trường' }))) as PartyView;
    expect(seen.hienTai.find((row) => row.ben === 'TU_VAN_GIAM_SAT')).toMatchObject({ trangThai: 'DANG_XEM', thuTu: 2, ghiNhanHo: false, tenNguoi: null, tepId: null, ghiChu: 'Đang xem tại hiện trường', nguoiCapNhatId: tvgs.id });
    expect(await post(owner, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('CHU_DAU_TU', 'DONG_Y'))).toMatchObject({ hienTai: expect.any(Array) });

    // Đã có tài khoản thì người trong công ty không ghi nhận hộ. Cột nhà thầu cập nhật trực tiếp, không kèm tên hay tệp.
    await post(engineer, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('TU_VAN_GIAM_SAT', 'DONG_Y', { tenNguoi: 'Kỹ sư tư vấn giả lập', tepDinhKemId: tvgsFile }), 403);
    await post(engineer, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('NHA_THAU', 'DANG_XEM', { tenNguoi: 'Đội trưởng giả lập' }), 400);
    await post(director, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('NHA_THAU', 'DONG_Y'), 403); // giám đốc dự án không có TON_TAI_SUA
    const agreed = (await post(engineer, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('NHA_THAU', 'DONG_Y'))) as PartyView;
    expect(agreed.hienTai.map((row) => `${row.ben}:${row.trangThai}`)).toEqual(['NHA_THAU:DONG_Y', 'TU_VAN_GIAM_SAT:DANG_XEM', 'CHU_DAU_TU:DONG_Y']);
    await post(tvgs, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('TU_VAN_GIAM_SAT', 'DONG_Y'));

    // Cả ba bên đồng ý không đổi trạng thái chính, không tự đóng. Người mở vẫn không tự đóng tồn tại chất lượng.
    expect(await get(chief, `/ton-tai/${opened.id}`)).toMatchObject({ trangThai: 'MO' });
    expect((await photoFix(engineer, opened.id)).status).toBe(201);
    expect(await post(engineer, `/ton-tai/${opened.id}/da-sua`, { ghiChu: 'Đã trám' })).toMatchObject({ trangThai: 'DA_SUA' });
    const refused = await post(chief, `/ton-tai/${opened.id}/dong`, { ghiChu: 'Tự đóng' }, 403);
    expect(refused.message).toMatch(/Người mở không được tự đóng/);
    const closed = await post(director, `/ton-tai/${opened.id}/dong`, { ghiChu: 'Đạt' });
    expect(closed).toMatchObject({ trangThai: 'DONG' });
    expect((closed.lichSu as { thaoTac: string }[]).map((item) => item.thaoTac).filter((action) => action !== 'DINH_KEM_TEP')).toEqual(['MO', 'DA_SUA', 'DONG']);
    const afterClose = (await get(keeper, `/ton-tai/${opened.id}/trang-thai-ben`)) as PartyView;
    expect(afterClose.hienTai.map((row) => `${row.ben}:${row.trangThai}`)).toEqual(['NHA_THAU:DONG_Y', 'TU_VAN_GIAM_SAT:DONG_Y', 'CHU_DAU_TU:DONG_Y']);
    expect(afterClose.lichSu.map((row) => row.thuTu)).toEqual([1, 1, 1, 2, 2, 2, 3]);

    // Thủ kho xem được, không đổi. Thầu phụ không mở đường dẫn này. Người dự án khác không thấy.
    await post(keeper, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('NHA_THAU', 'KHONG_AP_DUNG'), 403);
    await get(sub, `/ton-tai/${opened.id}/trang-thai-ben`, 403);
    await post(sub, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('NHA_THAU', 'DONG_Y'), 403);
    await get(outsider, `/ton-tai/${opened.id}/trang-thai-ben`, 404);
    await post(outsider, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('NHA_THAU', 'DONG_Y'), 404);
    await get(engineer, '/ton-tai/khong-phai-uuid/trang-thai-ben', 404);

    const first = afterClose.lichSu[0];
    await expect(t.prisma.partyStatus.update({ where: { id: first.id }, data: { note: 'sửa trái phép' } })).rejects.toThrow(/chỉ được thêm/);
    await expect(t.prisma.partyStatus.delete({ where: { id: first.id } })).rejects.toThrow(/chỉ được thêm/);
    const still = (await get(engineer, `/ton-tai/${opened.id}/trang-thai-ben`)) as PartyView;
    expect(still.lichSu[0]).toMatchObject({ id: first.id, trangThai: 'CHUA_XEM', thuTu: 1, ghiChu: null });
  });

  it('chưa có tài khoản thì ghi nhận hộ bắt buộc tên và tệp đúng đối tượng; tệp dùng lại hoặc tệp loại khác thì từ chối; dòng cũ giữ nguyên', async () => {
    const opened = await post(engineer, `/du-an/${projectOpen}/ton-tai`, issue());
    const other = await post(engineer, `/du-an/${projectOpen}/ton-tai`, issue({ tieuDe: 'Tồn tại khác để thử tệp (giả lập)' }));
    const before = (await get(chief, `/ton-tai/${opened.id}/trang-thai-ben`)) as PartyView;
    expect(before.hienTai.map((row) => row.ben)).toEqual(['NHA_THAU', 'TU_VAN_GIAM_SAT']);
    await post(engineer, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('CHU_DAU_TU', 'DONG_Y'), 400);
    await post(engineer, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('TU_VAN_GIAM_SAT', 'DONG_Y', { tepDinhKemId: await evidence(engineer, opened.id) }), 400);
    await post(engineer, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('TU_VAN_GIAM_SAT', 'DONG_Y', { tenNguoi: '   ' }), 400);
    const wrongKind = await api(t.app, engineer).upload('/tep', Buffer.from('ảnh giả lập'), 'anh-gia-lap.jpg', { doiTuong: 'SiteIssue', doiTuongId: opened.id });
    expect(wrongKind.status).toBe(201);
    await post(engineer, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('TU_VAN_GIAM_SAT', 'DONG_Y', { tenNguoi: 'Kỹ sư tư vấn giả lập', tepDinhKemId: wrongKind.body.id }), 400);
    const foreign = await evidence(engineer, other.id, 'van-ban-ton-tai-khac.pdf');
    await post(engineer, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('TU_VAN_GIAM_SAT', 'DANG_XEM', { tenNguoi: 'Kỹ sư tư vấn giả lập', tepDinhKemId: foreign }), 400);

    const fileId = await evidence(engineer, opened.id, 'bien-ban-xem-xet.pdf');
    const recorded = (await post(engineer, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('TU_VAN_GIAM_SAT', 'DANG_XEM', { tenNguoi: 'Kỹ sư tư vấn giả lập', tepDinhKemId: fileId, ghiChu: 'Đã xem tại trụ T2' }))) as PartyView;
    const current = recorded.hienTai.find((row) => row.ben === 'TU_VAN_GIAM_SAT');
    expect(current).toMatchObject({ trangThai: 'DANG_XEM', thuTu: 2, ghiNhanHo: true, tenNguoi: 'Kỹ sư tư vấn giả lập', tepId: fileId, nguoiCapNhatId: engineer.id });
    expect(recorded.lichSu.find((row) => row.thuTu === 1 && row.ben === 'TU_VAN_GIAM_SAT')).toMatchObject({ trangThai: 'CHUA_XEM', ghiNhanHo: false, tenNguoi: null, tepId: null });
    await post(engineer, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('TU_VAN_GIAM_SAT', 'DONG_Y', { tenNguoi: 'Kỹ sư tư vấn giả lập', tepDinhKemId: fileId }), 400);
    const again = await evidence(engineer, opened.id, 'bien-ban-dong-y.pdf');
    const agreed = (await post(engineer, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('TU_VAN_GIAM_SAT', 'DONG_Y', { tenNguoi: 'Kỹ sư tư vấn giả lập', tepDinhKemId: again }))) as PartyView;
    expect(agreed.hienTai.find((row) => row.ben === 'TU_VAN_GIAM_SAT')).toMatchObject({ trangThai: 'DONG_Y', thuTu: 3 });
    expect(agreed.lichSu.filter((row) => row.ben === 'TU_VAN_GIAM_SAT').map((row) => row.trangThai)).toEqual(['CHUA_XEM', 'DANG_XEM', 'DONG_Y']);
    // Ghi cùng trạng thái lần nữa vẫn thêm dòng, không ghi đè.
    const same = (await post(engineer, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('NHA_THAU', 'CHUA_XEM'))) as PartyView;
    expect(same.lichSu.filter((row) => row.ben === 'NHA_THAU').map((row) => row.thuTu)).toEqual([1, 2]);
    expect((await get(engineer, `/ton-tai/${opened.id}`)).lichSu.map((item: { thaoTac: string }) => item.thaoTac).filter((action: string) => action !== 'DINH_KEM_TEP')).toEqual(['MO']);
  });

  it('hết hạn tài khoản thì ghi nhận hộ được; đang còn hạn thì không', async () => {
    const visitor = await invite(projectExpire, 'TU_VAN_GIAM_SAT');
    const opened = await post(engineer, `/du-an/${projectExpire}/ton-tai`, issue());
    const fileId = await evidence(engineer, opened.id);
    await post(engineer, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('TU_VAN_GIAM_SAT', 'DANG_XEM', { tenNguoi: 'Kỹ sư tư vấn giả lập', tepDinhKemId: fileId }), 403);
    await t.prisma.user.update({ where: { id: visitor.id }, data: { expiresAt: new Date(Date.now() - 86_400_000) } });
    const recorded = (await post(engineer, `/ton-tai/${opened.id}/trang-thai-ben`, stamp('TU_VAN_GIAM_SAT', 'DANG_XEM', { tenNguoi: 'Kỹ sư tư vấn giả lập', tepDinhKemId: fileId }))) as PartyView;
    expect(recorded.hienTai.find((row) => row.ben === 'TU_VAN_GIAM_SAT')).toMatchObject({ trangThai: 'DANG_XEM', ghiNhanHo: true, tenNguoi: 'Kỹ sư tư vấn giả lập' });
  });

  it('hỏi đáp và đề trình: sinh theo cấu hình; trả lời đề trình không đổi dòng trạng thái bên; giám đốc ghi nhận hộ hỏi đáp nhưng không đổi tồn tại', async () => {
    const q = await post(engineer, `/du-an/${projectOpen}/hoi-dap`, rfi());
    const qView = (await get(director, `/hoi-dap/${q.id}/trang-thai-ben`)) as PartyView;
    expect(qView.hienTai.map((row) => row.ben)).toEqual(['TU_VAN_GIAM_SAT', 'CHU_DAU_TU']);
    expect(qView.hienTai.every((row) => row.trangThai === 'CHUA_XEM' && row.thuTu === 1)).toBe(true);
    const qFile = await evidence(director, q.id, 'cong-van-chu-dau-tu.pdf');
    const qUpdated = (await post(director, `/hoi-dap/${q.id}/trang-thai-ben`, stamp('CHU_DAU_TU', 'CAN_BO_SUNG', { tenNguoi: 'Ban quản lý dự án giả lập', tepDinhKemId: qFile }))) as PartyView;
    expect(qUpdated.hienTai.find((row) => row.ben === 'CHU_DAU_TU')).toMatchObject({ trangThai: 'CAN_BO_SUNG', ghiNhanHo: true, thuTu: 2 });
    expect((await get(engineer, `/hoi-dap/${q.id}`)).trangThai).toBe('CHO_TRA_LOI');

    const hidden = await post(engineer, `/du-an/${projectAccounts}/de-trinh`, draft({ tieuDe: 'Nháp tư vấn chưa thấy (giả lập)' }));
    await get(tvgs, `/de-trinh/${hidden.id}/trang-thai-ben`, 404);
    await post(engineer, `/de-trinh/${hidden.id}/gui`, { noiDung: 'Trình biện pháp', hanTraLoi: fromToday(6) });
    const before = (await get(tvgs, `/de-trinh/${hidden.id}/trang-thai-ben`)) as PartyView;
    expect(brief(before.hienTai)).toEqual([
      { id: before.hienTai[0].id, ben: 'TU_VAN_GIAM_SAT', trangThai: 'CHUA_XEM', thuTu: 1, ghiNhanHo: false, tenNguoi: null },
      { id: before.hienTai[1].id, ben: 'CHU_DAU_TU', trangThai: 'CHUA_XEM', thuTu: 1, ghiNhanHo: false, tenNguoi: null },
    ]);
    const answered = await post(director, `/de-trinh/${hidden.id}/tra-loi`, { ketQua: 'CHAP_THUAN' });
    expect(answered.trangThai).toBe('CHAP_THUAN');
    expect(answered.lichSu.map((item: { thaoTac: string }) => item.thaoTac)).toEqual(['LAP', 'TRINH', 'TRA_LOI']);
    const after = (await get(owner, `/de-trinh/${hidden.id}/trang-thai-ben`)) as PartyView;
    expect(brief(after.lichSu)).toEqual(brief(before.lichSu));
    expect(brief(after.hienTai)).toEqual(brief(before.hienTai));
  });

  it('cấu hình theo dự án: kỹ thuật không sửa; đổi cấu hình chỉ áp cho đối tượng tạo sau; mảng rỗng thì không theo dõi bên nào', async () => {
    expect(await get(engineer, `/du-an/${projectOpen}/trang-thai-ben/cau-hinh`)).toEqual({ macDinh: true, ...DEFAULTS });
    expect(await get(director, `/du-an/${projectAccounts}/trang-thai-ben/cau-hinh`)).toMatchObject({ macDinh: false, TON_TAI: ALL });
    await put(engineer, `/du-an/${projectOpen}/trang-thai-ben/cau-hinh`, DEFAULTS, 403);
    await get(tvgs, `/du-an/${projectAccounts}/trang-thai-ben/cau-hinh`, 403);
    await get(outsider, `/du-an/${projectOpen}/trang-thai-ben/cau-hinh`, 404);

    const configured = await createProject(t.prisma, 'Dự án đổi cấu hình trạng thái bên (giả lập)');
    await t.prisma.roleAssignment.create({ data: { userId: director.id, role: 'GIAM_DOC_DU_AN', projectId: configured } });
    await t.prisma.roleAssignment.create({ data: { userId: engineer.id, role: 'KY_THUAT_HIEN_TRUONG', projectId: configured } });
    await put(director, `/du-an/${configured}/trang-thai-ben/cau-hinh`, { ...DEFAULTS, TON_TAI: ['NHA_THAU', 'NHA_THAU'] }, 400);
    const old = await post(engineer, `/du-an/${configured}/ton-tai`, issue({ tieuDe: 'Tồn tại trước khi đổi cấu hình (giả lập)' }));
    expect(((await get(engineer, `/ton-tai/${old.id}/trang-thai-ben`)) as PartyView).hienTai.map((row) => row.ben)).toEqual(['NHA_THAU', 'TU_VAN_GIAM_SAT']);

    expect(await put(director, `/du-an/${configured}/trang-thai-ben/cau-hinh`, { TON_TAI: ['CHU_DAU_TU'], HOI_DAP: [], DE_TRINH: DEFAULTS.DE_TRINH })).toEqual({
      macDinh: false, TON_TAI: ['CHU_DAU_TU'], HOI_DAP: [], DE_TRINH: DEFAULTS.DE_TRINH,
    });
    expect(((await get(engineer, `/ton-tai/${old.id}/trang-thai-ben`)) as PartyView).hienTai.map((row) => row.ben)).toEqual(['NHA_THAU', 'TU_VAN_GIAM_SAT']);
    const created = await post(engineer, `/du-an/${configured}/ton-tai`, issue({ tieuDe: 'Tồn tại sau khi đổi cấu hình (giả lập)' }));
    const next = (await get(engineer, `/ton-tai/${created.id}/trang-thai-ben`)) as PartyView;
    expect(next.hienTai.map((row) => `${row.ben}:${row.trangThai}`)).toEqual(['CHU_DAU_TU:CHUA_XEM']);
    const fileId = await evidence(engineer, created.id);
    const recorded = (await post(engineer, `/ton-tai/${created.id}/trang-thai-ben`, stamp('CHU_DAU_TU', 'KHONG_DONG_Y', { tenNguoi: 'Chủ đầu tư giả lập', tepDinhKemId: fileId }))) as PartyView;
    expect(recorded.hienTai).toMatchObject([{ ben: 'CHU_DAU_TU', trangThai: 'KHONG_DONG_Y', ghiNhanHo: true }]);
    await post(engineer, `/ton-tai/${created.id}/trang-thai-ben`, stamp('NHA_THAU', 'DONG_Y'), 400);

    const quiet = await createProject(t.prisma, 'Dự án không theo dõi bên nào (giả lập)');
    await t.prisma.roleAssignment.create({ data: { userId: director.id, role: 'GIAM_DOC_DU_AN', projectId: quiet } });
    await t.prisma.roleAssignment.create({ data: { userId: engineer.id, role: 'KY_THUAT_HIEN_TRUONG', projectId: quiet } });
    expect(await put(director, `/du-an/${quiet}/trang-thai-ben/cau-hinh`, { TON_TAI: [], HOI_DAP: [], DE_TRINH: [] })).toMatchObject({ macDinh: false, TON_TAI: [], HOI_DAP: [], DE_TRINH: [] });
    // Gửi lại đúng giá trị đang lưu vẫn là cấu hình đã ghi, không trở về cờ mặc định.
    expect(await put(director, `/du-an/${projectAccounts}/trang-thai-ben/cau-hinh`, { ...DEFAULTS, TON_TAI: ALL })).toMatchObject({ macDinh: false, TON_TAI: ALL });
    const none = await post(engineer, `/du-an/${quiet}/ton-tai`, issue({ tieuDe: 'Không theo dõi bên (giả lập)' }));
    expect(await get(engineer, `/ton-tai/${none.id}/trang-thai-ben`)).toMatchObject({ hienTai: [], lichSu: [] });
    await post(engineer, `/ton-tai/${none.id}/trang-thai-ben`, stamp('NHA_THAU', 'DONG_Y'), 400);
    const noQuestion = await post(engineer, `/du-an/${quiet}/hoi-dap`, rfi({ tieuDe: 'Hỏi đáp không theo dõi bên (giả lập)' }));
    expect(await get(director, `/hoi-dap/${noQuestion.id}/trang-thai-ben`)).toMatchObject({ hienTai: [], lichSu: [] });
  });

  it('M27-4: danh sách chỉ gồm đối tượng đang xem được; nháp đề trình không lọt; tài khoản ngoài không thấy cờ tài khoản', async () => {
    const openIssue = await post(engineer, `/du-an/${projectOpen}/ton-tai`, issue({ tieuDe: 'Tồn tại dự án chưa có tài khoản (giả lập)' }));
    const accountIssue = await post(chief, `/du-an/${projectAccounts}/ton-tai`, issue({ tieuDe: 'Tồn tại dự án đã có tài khoản (giả lập)' }));
    await post(engineer, `/ton-tai/${accountIssue.id}/trang-thai-ben`, stamp('NHA_THAU', 'DANG_XEM'));
    await post(engineer, `/ton-tai/${accountIssue.id}/trang-thai-ben`, stamp('NHA_THAU', 'DONG_Y'));

    const list = (await get(engineer, `/du-an/${projectAccounts}/trang-thai-ben?loai=TON_TAI`)) as { loai: string; muc: { doiTuongId: string; hienTai: { ben: string; trangThai: string }[] }[] };
    expect(list.loai).toBe('TON_TAI');
    expect(list.muc.map((item) => item.doiTuongId)).toContain(accountIssue.id);
    expect(list.muc.map((item) => item.doiTuongId)).not.toContain(openIssue.id);
    const current = list.muc.find((item) => item.doiTuongId === accountIssue.id);
    expect(current?.hienTai).toEqual([
      { ben: 'NHA_THAU', trangThai: 'DONG_Y' },
      { ben: 'TU_VAN_GIAM_SAT', trangThai: 'CHUA_XEM' },
      { ben: 'CHU_DAU_TU', trangThai: 'CHUA_XEM' },
    ]);
    expect(current).not.toHaveProperty('lichSu');

    expect(await get(engineer, `/ton-tai/${openIssue.id}/trang-thai-ben`)).toMatchObject({ coTaiKhoan: { TU_VAN_GIAM_SAT: false, CHU_DAU_TU: false } });
    expect(await get(engineer, `/ton-tai/${accountIssue.id}/trang-thai-ben`)).toMatchObject({ coTaiKhoan: { TU_VAN_GIAM_SAT: true, CHU_DAU_TU: true } });
    expect(await get(tvgs, `/ton-tai/${accountIssue.id}/trang-thai-ben`)).toMatchObject({ coTaiKhoan: null });

    const hidden = await post(engineer, `/du-an/${projectAccounts}/de-trinh`, draft({ tieuDe: 'Nháp không lọt sang tư vấn (giả lập)' }));
    expect(((await get(engineer, `/du-an/${projectAccounts}/trang-thai-ben?loai=DE_TRINH`)) as { muc: { doiTuongId: string }[] }).muc.map((item) => item.doiTuongId)).toContain(hidden.id);
    expect(((await get(tvgs, `/du-an/${projectAccounts}/trang-thai-ben?loai=DE_TRINH`)) as { muc: { doiTuongId: string }[] }).muc.map((item) => item.doiTuongId)).not.toContain(hidden.id);
    await post(engineer, `/de-trinh/${hidden.id}/gui`, { noiDung: 'Trình biện pháp (giả lập)', hanTraLoi: fromToday(6) });
    const sent = (await get(tvgs, `/du-an/${projectAccounts}/trang-thai-ben?loai=DE_TRINH`)) as { muc: { doiTuongId: string; hienTai: { ben: string; trangThai: string }[] }[] };
    expect(sent.muc.find((item) => item.doiTuongId === hidden.id)?.hienTai).toEqual([
      { ben: 'TU_VAN_GIAM_SAT', trangThai: 'CHUA_XEM' },
      { ben: 'CHU_DAU_TU', trangThai: 'CHUA_XEM' },
    ]);

    await get(sub, `/du-an/${projectAccounts}/trang-thai-ben?loai=TON_TAI`, 403);
    await get(outsider, `/du-an/${projectAccounts}/trang-thai-ben?loai=TON_TAI`, 404);
    await get(engineer, `/du-an/${projectOpen}/trang-thai-ben`, 400);
    await get(engineer, `/du-an/${projectOpen}/trang-thai-ben?loai=KHAC`, 400); // M31-3: NCR nay là loại hợp lệ
  });

  async function photoFix(user: TestUser, issueId: string) {
    return api(t.app, user).upload('/tep', Buffer.from(`ảnh sau sửa giả lập ${Math.random()}`), 'sau-sua.jpg', { doiTuong: 'SiteIssueFix', doiTuongId: issueId });
  }
});
