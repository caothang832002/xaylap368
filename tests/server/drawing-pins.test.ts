// docs/70: ghim tồn tại và hỏi đáp lên phiên bản bản vẽ. Dữ liệu giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const ahead = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

describe.skipIf(!hasDatabase)('ghim bản vẽ (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let engineer: TestUser;
  let outsider: TestUser;
  let revisionId: string;
  let issueId: string;
  let rfiId: string;

  const post = async (user: TestUser, url: string, body: object, status = 201) => {
    const res = await api(t.app, user).post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án ghim bản vẽ giả lập');
    const other = await createProject(t.prisma, 'Dự án khác');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: other }]);
    const drawing = await post(engineer, `/du-an/${projectId}/ban-ve`, { soHieu: uniq('BV'), ten: 'Mặt bằng trụ giả lập' });
    const revision = await post(engineer, `/ban-ve/${drawing.id}/phien-ban`, { kyHieu: 'A', loai: 'THIET_KE' });
    revisionId = revision.phienBan[0].id as string;
    const issue = await post(engineer, `/du-an/${projectId}/ton-tai`, {
      loai: 'CHAT_LUONG', mucDo: 'NHE', tieuDe: 'Rỗ bê tông giả lập', viTri: 'Trụ T1', nguoiChiuTrachNhiem: 'Tổ nề giả lập', hanSua: ahead(5),
    });
    issueId = issue.id;
    const rfi = await post(engineer, `/du-an/${projectId}/hoi-dap`, {
      tieuDe: 'Cao độ bệ trụ giả lập', cauHoi: 'Cao độ có đổi không?', nguoiTraLoi: 'Tư vấn giả lập', hanTraLoi: ahead(7),
    });
    rfiId = rfi.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('thả ghim gắn tồn tại hoặc hỏi đáp, lọc theo loại, người dự án khác không thấy', async () => {
    const pin = await post(engineer, `/ban-ve/phien-ban/${revisionId}/ghim`, { loai: 'TON_TAI', tonTaiId: issueId, xPhanVan: 2500, yPhanVan: 5000, trang: 1 });
    expect(pin).toMatchObject({ loai: 'TON_TAI', tonTaiId: issueId, xPhanVan: 2500, trangThai: 'MO', tieuDe: expect.stringContaining('Rỗ bê tông') });
    const rfiPin = await post(engineer, `/ban-ve/phien-ban/${revisionId}/ghim`, { loai: 'HOI_DAP', hoiDapId: rfiId, xPhanVan: 8000, yPhanVan: 1000 });
    expect(rfiPin.loai).toBe('HOI_DAP');
    await post(engineer, `/ban-ve/phien-ban/${revisionId}/ghim`, { loai: 'TON_TAI', xPhanVan: 1, yPhanVan: 1 }, 400);
    await post(engineer, `/ban-ve/phien-ban/${revisionId}/ghim`, { loai: 'TON_TAI', tonTaiId: issueId, xPhanVan: 10001, yPhanVan: 0 }, 400);
    const onlyIssue = (await api(t.app, engineer).get(`/ban-ve/phien-ban/${revisionId}/ghim?loai=TON_TAI`).expect(200)).body as { id: string }[];
    expect(onlyIssue.map((row) => row.id)).toEqual([pin.id]);
    const updated = (await api(t.app, engineer).put(`/ghim-ban-ve/${pin.id}`, { trangThai: 'DANG_XU_LY' }).expect(200)).body;
    expect(updated.trangThai).toBe('DANG_XU_LY');
    await api(t.app, outsider).get(`/ban-ve/phien-ban/${revisionId}/ghim`).expect(404);
  });

  it('GY-0040b: ghim bản vẽ giao cho tôi hiện ở Việc của tôi khi ghim còn mở (cả đang xử lý), người khác không thấy, ghim đóng thì hết', async () => {
    const assignee = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId: null }]);
    const colleague = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const issue = await post(engineer, `/du-an/${projectId}/ton-tai`, {
      loai: 'AN_TOAN', mucDo: 'NHE', tieuDe: 'Thiếu biển cảnh báo giả lập GY-0040b', viTri: 'Trụ T2', nguoiChiuTrachNhiem: 'Tổ an toàn giả lập', hanSua: ahead(4),
    });
    const rfi = await post(engineer, `/du-an/${projectId}/hoi-dap`, {
      tieuDe: 'Vị trí lan can giả lập GY-0040b', cauHoi: 'Lan can đặt ở mép nào?', nguoiTraLoi: 'Tư vấn giả lập', hanTraLoi: ahead(6),
    });
    const issuePin = await post(engineer, `/ban-ve/phien-ban/${revisionId}/ghim`, { loai: 'TON_TAI', tonTaiId: issue.id, xPhanVan: 3000, yPhanVan: 3000, nguoiXuLyId: assignee.id });
    const rfiPin = await post(engineer, `/ban-ve/phien-ban/${revisionId}/ghim`, { loai: 'HOI_DAP', hoiDapId: rfi.id, xPhanVan: 6000, yPhanVan: 3000, nguoiXuLyId: assignee.id });
    const mine = async (user: TestUser) => {
      const body = (await api(t.app, user).get('/viec-cua-toi').expect(200)).body as { muc: { doiTuongId: string; nhom: string; duongDan: string }[]; loiNguon: unknown[] };
      expect(body.loiNguon).toEqual([]);
      return body.muc.filter((m) => m.doiTuongId === issue.id || m.doiTuongId === rfi.id);
    };
    expect(await mine(assignee)).toEqual(expect.arrayContaining([
      expect.objectContaining({ doiTuongId: issue.id, nhom: 'TOI_LAM', duongDan: `du-an/${projectId}/hien-truong/ton-tai/${issue.id}` }),
      expect.objectContaining({ doiTuongId: rfi.id, nhom: 'TOI_LAM', duongDan: `du-an/${projectId}/hien-truong/hoi-dap/${rfi.id}` }),
    ]));
    expect((await mine(assignee)).filter((m) => m.nhom === 'TOI_LAM')).toHaveLength(2);
    // Người khác cùng dự án, người dự án khác: không thấy.
    expect((await mine(colleague)).filter((m) => m.nhom === 'TOI_LAM')).toEqual([]);
    expect(await mine(outsider)).toEqual([]);
    // Ghim chuyển "Đang xử lý": vẫn còn việc.
    await api(t.app, assignee).put(`/ghim-ban-ve/${issuePin.id}`, { trangThai: 'DANG_XU_LY' }).expect(200);
    expect((await mine(assignee)).map((m) => m.doiTuongId)).toContain(issue.id);
    // Ghim đóng (hoặc hủy): hết việc.
    await api(t.app, assignee).put(`/ghim-ban-ve/${issuePin.id}`, { trangThai: 'DONG' }).expect(200);
    await api(t.app, assignee).put(`/ghim-ban-ve/${rfiPin.id}`, { trangThai: 'HUY' }).expect(200);
    expect((await mine(assignee)).filter((m) => m.nhom === 'TOI_LAM')).toEqual([]);
  });
});
