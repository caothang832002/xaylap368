// BV-PDF-1 (anh Thắng chọn "phương án 1" ngày 14/12/2026): phiên bản bản vẽ khi phát hành nên kèm PDF (hoặc ảnh) xem được trên web.
// Mức TAT / NHAC / BAT_BUOC là cấu hình của 368, mặc định NHAC (chỉ nhắc, không chặn). Không phải quy định pháp lý. Dữ liệu đều giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_RELEASE_VIEW_CONFIG, RELEASE_VIEW_BLOCK, RELEASE_VIEW_REMIND, releaseViewCheck, releaseViewConfigFrom } from '../../app/server/src/completion/drawing-release-view.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

const DWG = { mimeType: 'application/acad' };
const PDF = { mimeType: 'application/pdf' };

describe('BV-PDF-1: hàm thuần', () => {
  it('cấu hình mặc định NHAC; giá trị lạ quay về mặc định', () => {
    expect(DEFAULT_RELEASE_VIEW_CONFIG).toEqual({ kemBanXemKhiPhatHanh: 'NHAC' });
    expect(releaseViewConfigFrom(undefined)).toEqual({ kemBanXemKhiPhatHanh: 'NHAC' });
    expect(releaseViewConfigFrom({ kemBanXemKhiPhatHanh: 'chan' })).toEqual({ kemBanXemKhiPhatHanh: 'NHAC' });
    expect(releaseViewConfigFrom({ kemBanXemKhiPhatHanh: 'BAT_BUOC' })).toEqual({ kemBanXemKhiPhatHanh: 'BAT_BUOC' });
  });

  it('chỉ DWG: NHAC thì nhắc, BAT_BUOC thì chặn, TAT thì im; có PDF hoặc chưa có tệp thì không báo', () => {
    expect(releaseViewCheck([DWG], { kemBanXemKhiPhatHanh: 'NHAC' })).toEqual({ chan: false, canhBao: RELEASE_VIEW_REMIND });
    expect(releaseViewCheck([DWG], { kemBanXemKhiPhatHanh: 'BAT_BUOC' })).toEqual({ chan: true, canhBao: RELEASE_VIEW_BLOCK });
    expect(releaseViewCheck([DWG], { kemBanXemKhiPhatHanh: 'TAT' })).toEqual({ chan: false, canhBao: null });
    expect(releaseViewCheck([DWG, PDF], { kemBanXemKhiPhatHanh: 'BAT_BUOC' })).toEqual({ chan: false, canhBao: null });
    expect(releaseViewCheck([{ mimeType: 'image/png' }], { kemBanXemKhiPhatHanh: 'BAT_BUOC' })).toEqual({ chan: false, canhBao: null });
    expect(releaseViewCheck([], { kemBanXemKhiPhatHanh: 'BAT_BUOC' })).toEqual({ chan: false, canhBao: null });
  });
});

describe.skipIf(!hasDatabase)('BV-PDF-1: kèm PDF khi phát hành (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let engineer: TestUser;
  let director: TestUser;
  let admin: TestUser;
  const approval = { nguoiDuyet: 'Chủ đầu tư giả lập', vanBanDuyet: 'QĐ-BVPDF/2026 (giả lập)', ngayDuyet: '2026-09-01' };

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  const upload = async (user: TestUser, revisionId: string, name: string) => {
    const res = await api(t.app, user).upload('/tep', Buffer.from(`%PDF-giả lập ${name} ${Math.random()}`), name, { doiTuong: 'DrawingRevision', doiTuongId: revisionId });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
  };
  const newRevision = async (number: string) => {
    const drawingId = (await post(engineer, `/du-an/${projectId}/ban-ve`, { soHieu: number, ten: `Bản vẽ ${number} (giả lập)` })).id;
    return (await post(engineer, `/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'A', loai: 'THIET_KE' })).phienBan[0].id as string;
  };

  beforeAll(async () => {
    t = await createTestApp();
    await t.prisma.appSetting.deleteMany({ where: { key: { in: ['banVePhatHanh', 'vongDoiThongTin'] } } });
    projectId = await createProject(t.prisma, 'Dự án kèm PDF giả lập');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'banVePhatHanh' } });
    await t?.close();
  });

  it('cấu hình: mặc định NHAC; chỉ quản trị đổi được; giá trị sai bị từ chối; có nhật ký', async () => {
    expect(await get(engineer, '/cau-hinh/ban-ve-phat-hanh')).toEqual({ kemBanXemKhiPhatHanh: 'NHAC' });
    await put(engineer, '/cau-hinh/ban-ve-phat-hanh', { kemBanXemKhiPhatHanh: 'BAT_BUOC' }, 403);
    await put(admin, '/cau-hinh/ban-ve-phat-hanh', { kemBanXemKhiPhatHanh: 'CHAN' }, 400);
    const before = await t.prisma.auditLog.count({ where: { entityType: 'AppSetting', entityId: 'banVePhatHanh' } });
    expect(await put(admin, '/cau-hinh/ban-ve-phat-hanh', { kemBanXemKhiPhatHanh: 'TAT' })).toEqual({ kemBanXemKhiPhatHanh: 'TAT' });
    expect(await t.prisma.auditLog.count({ where: { entityType: 'AppSetting', entityId: 'banVePhatHanh' } })).toBe(before + 1);
  });

  it('NHAC (mặc định): chỉ có DWG thì danh sách tệp nhắc, vẫn ghi nhận duyệt được', async () => {
    await put(admin, '/cau-hinh/ban-ve-phat-hanh', { kemBanXemKhiPhatHanh: 'NHAC' });
    const rev = await newRevision('BVPDF-01');
    await upload(engineer, rev, 'BVPDF-01-A.dwg');
    expect((await get(engineer, `/ban-ve/phien-ban/${rev}/tep`)).phatHanhThieuBanXem).toEqual({ chan: false, canhBao: RELEASE_VIEW_REMIND });
    await post(director, `/ban-ve/phien-ban/${rev}/duyet`, approval);
  });

  it('BAT_BUOC: chỉ có DWG thì không ghi nhận duyệt được; tải thêm PDF thì được', async () => {
    await put(admin, '/cau-hinh/ban-ve-phat-hanh', { kemBanXemKhiPhatHanh: 'BAT_BUOC' });
    const rev = await newRevision('BVPDF-02');
    await upload(engineer, rev, 'BVPDF-02-A.dwg');
    expect((await get(engineer, `/ban-ve/phien-ban/${rev}/tep`)).phatHanhThieuBanXem).toEqual({ chan: true, canhBao: RELEASE_VIEW_BLOCK });
    expect((await post(director, `/ban-ve/phien-ban/${rev}/duyet`, approval, 409)).message).toBe(RELEASE_VIEW_BLOCK);
    await upload(engineer, rev, 'BVPDF-02-A.pdf');
    expect((await get(engineer, `/ban-ve/phien-ban/${rev}/tep`)).phatHanhThieuBanXem).toBeNull();
    await post(director, `/ban-ve/phien-ban/${rev}/duyet`, approval);
  });

  it('TAT: chỉ có DWG thì không nhắc, ghi nhận duyệt được', async () => {
    await put(admin, '/cau-hinh/ban-ve-phat-hanh', { kemBanXemKhiPhatHanh: 'TAT' });
    const rev = await newRevision('BVPDF-03');
    await upload(engineer, rev, 'BVPDF-03-A.dwg');
    expect((await get(engineer, `/ban-ve/phien-ban/${rev}/tep`)).phatHanhThieuBanXem).toBeNull();
    await post(director, `/ban-ve/phien-ban/${rev}/duyet`, approval);
  });
});
