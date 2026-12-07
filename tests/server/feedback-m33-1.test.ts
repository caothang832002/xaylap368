// M33-1 (docs/68): góp ý của người dùng — quy tắc thuần (mức ưu tiên, hạn theo giờ làm việc, kiểm tệp) và API gửi, trả lời, xác nhận.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  computePriority,
  FILE_ONLY_BODY,
  FILE_REJECTED,
  formatFeedbackCode,
  handlerMayMove,
  inspectFeedbackFile,
  messageBody,
} from '../../app/server/src/feedback/feedback-rules.js';
import { addWorkingMinutes, computeSla, nextWorkingInstant } from '../../app/server/src/feedback/feedback-sla.js';
import { encodeSolidPng } from '../../app/server/src/overview/field-photo-thumbnail.js';
import { api, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

describe('M33-1: quy tắc phiếu góp ý', () => {
  it('mã phiếu GY-0001', () => {
    expect(formatFeedbackCode(1)).toBe('GY-0001');
    expect(formatFeedbackCode(12345)).toBe('GY-12345');
  });

  it('mức ưu tiên tự tính như MIG', () => {
    expect(computePriority({ kind: 'HOI' })).toBe('P4');
    expect(computePriority({ kind: 'DE_XUAT', impact: 'NHIEU_BO_PHAN', hasWorkaround: false })).toBe('P4');
    expect(computePriority({ kind: 'LOI', impact: 'NHIEU_BO_PHAN', hasWorkaround: false })).toBe('P1');
    expect(computePriority({ kind: 'LOI', impact: 'NHIEU_BO_PHAN', hasWorkaround: true })).toBe('P2');
    expect(computePriority({ kind: 'LOI', impact: 'CA_BO_PHAN', hasWorkaround: false })).toBe('P2');
    expect(computePriority({ kind: 'LOI', impact: 'MINH_TOI', hasWorkaround: false })).toBe('P3');
    expect(computePriority({ kind: 'DU_LIEU' })).toBe('P3');
  });

  it('đội hỗ trợ không đặt về Mới; phiếu đóng chỉ mở lại', () => {
    expect(handlerMayMove('DANG_XU_LY', 'MOI')).toBe(false);
    expect(handlerMayMove('DA_DONG', 'DANG_XU_LY')).toBe(false);
    expect(handlerMayMove('DA_DONG', 'MO_LAI')).toBe(true);
    expect(handlerMayMove('MOI', 'CHO_XAC_NHAN')).toBe(true);
  });

  it('hạn tính theo giờ làm việc 8:00–17:30 thứ Hai–thứ Bảy, giờ Việt Nam', () => {
    // 17:00 thứ Bảy 05/12/2026 giờ VN = 10:00Z. Còn 30 phút trong ngày, bỏ Chủ nhật, 30 phút nữa là 8:30 thứ Hai 07/12.
    const saturday1700 = new Date('2026-12-05T10:00:00Z');
    expect(addWorkingMinutes(saturday1700, 60).toISOString()).toBe('2026-12-07T01:30:00.000Z');
    // Chủ nhật dồn sang 8:00 thứ Hai.
    expect(nextWorkingInstant(new Date('2026-12-06T05:00:00Z')).toISOString()).toBe('2026-12-07T01:00:00.000Z');
    const p1 = computeSla('P1', new Date('2026-12-07T02:00:00Z'));
    expect(p1.responseDueAt).toBe('2026-12-07T03:00:00.000Z');
    expect(computeSla('P4', new Date('2026-12-07T02:00:00Z')).fixDueAt).toBe('');
  });

  it('nhận ảnh, video, tài liệu đúng chữ ký; chặn tệp đổi đuôi và kịch bản', () => {
    expect(inspectFeedbackFile('man-hinh.png', encodeSolidPng(4, 4))).toMatchObject({ ok: true, mimeType: 'image/png', image: true });
    expect(inspectFeedbackFile('quay.webm', Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0]))).toMatchObject({ ok: true, mimeType: 'video/webm' });
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42')]);
    expect(inspectFeedbackFile('quay.mp4', mp4)).toMatchObject({ ok: true, mimeType: 'video/mp4' });
    expect(inspectFeedbackFile('ghi-chu.txt', Buffer.from('màn hình bị trắng'))).toMatchObject({ ok: true });
    expect(inspectFeedbackFile('anh.png', Buffer.from([0x4d, 0x5a, 0x90, 0]))).toEqual({ ok: false, message: FILE_REJECTED });
    expect(inspectFeedbackFile('chay.txt', Buffer.from('#!/bin/sh\necho'))).toEqual({ ok: false, message: FILE_REJECTED });
    expect(inspectFeedbackFile('chay.exe', Buffer.from([0x4d, 0x5a]))).toEqual({ ok: false, message: FILE_REJECTED });
    expect(inspectFeedbackFile('trong.png', Buffer.alloc(0)).ok).toBe(false);
  });

  it('chỉ có tệp thì dùng câu mặc định; không có gì thì không gửi', () => {
    expect(messageBody('  ', 0)).toBeNull();
    expect(messageBody('', 2)).toBe(FILE_ONLY_BODY);
    expect(messageBody(' Đã sửa ', 0)).toBe('Đã sửa');
  });
});

describe.skipIf(!hasDatabase)('M33-1: API góp ý', () => {
  let ctx: TestApp;
  let reporter: TestUser;
  let other: TestUser;
  let admin: TestUser;

  beforeAll(async () => {
    ctx = await createTestApp();
    reporter = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: null }]);
    other = await createUser(ctx.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
  }, 60_000);

  afterAll(async () => {
    await ctx.close();
  });

  async function send(user: TestUser, fields: Record<string, string>, files: { name: string; data: Buffer }[] = []) {
    const server = ctx.app.getHttpServer();
    const request = (await import('supertest')).default;
    let req = request(server).post('/api/gop-y').set('Authorization', `Bearer ${user.token}`);
    for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
    for (const f of files) req = req.attach('tep', f.data, f.name);
    return req;
  }

  it('gửi phiếu kèm ảnh, tự tính mức ưu tiên và hạn; người khác không thấy, đội hỗ trợ thấy', async () => {
    const res = await send(
      reporter,
      { loai: 'LOI', tieuDe: 'Không lưu được nhật ký', noiDung: 'Bấm Lưu thì báo lỗi đỏ.', anhHuong: 'NHIEU_BO_PHAN', coCachKhac: 'false', trang: 'lap-nhat-ky', manHinh: '1920x1080' },
      [{ name: 'chup-man-hinh.png', data: encodeSolidPng(8, 8) }],
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ loai: 'LOI', trangThai: 'MOI', mucUuTien: 'P1', soTep: 1 });
    expect(res.body.ma).toMatch(/^GY-\d{4,}$/);
    const id = res.body.id as string;

    expect((await api(ctx.app, reporter).get('/gop-y/cua-toi')).body.muc.map((m: { id: string }) => m.id)).toContain(id);
    expect((await api(ctx.app, other).get(`/gop-y/${id}`)).status).toBe(404);
    expect((await api(ctx.app, other).get('/gop-y')).status).toBe(403);

    const unread = await api(ctx.app, admin).get('/gop-y/chua-doc');
    expect(unread.body.xuLy).toBe(true);
    expect(unread.body.canXuLy).toBeGreaterThanOrEqual(1);

    const inbox = await api(ctx.app, admin).get('/gop-y');
    expect(inbox.status).toBe(200);
    const row = inbox.body.muc.find((m: { id: string }) => m.id === id);
    expect(row).toMatchObject({ nguoiGui: expect.any(String), chuaDoc: true });

    const detail = await api(ctx.app, admin).get(`/gop-y/${id}`);
    expect(detail.body).toMatchObject({ trang: 'lap-nhat-ky', manHinh: '1920x1080', xuLy: true });
    expect(detail.body.tep).toHaveLength(1);
    const fileId = detail.body.tep[0].id as string;
    const file = await api(ctx.app, reporter).get(`/gop-y/${id}/tep/${fileId}`);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toContain('image/png');
    expect((await api(ctx.app, other).get(`/gop-y/${id}/tep/${fileId}`)).status).toBe(404);
    // Tệp góp ý là tệp riêng: không tải được qua đường dẫn tệp chung.
    expect((await api(ctx.app, admin).get(`/tep/${fileId}`)).status).toBe(404);
  });

  it('đội hỗ trợ trả lời, ghi chú nội bộ, báo đã sửa; người gửi xác nhận chưa ổn rồi ổn', async () => {
    const created = await send(reporter, { loai: 'HOI', tieuDe: 'Duyệt đơn mua ở đâu?', noiDung: 'Em không thấy nút duyệt.' });
    const id = created.body.id as string;
    expect(created.body.mucUuTien).toBe('P4');

    const note = await api(ctx.app, admin).post(`/gop-y/${id}/tin-nhan`, { noiDung: 'Kiểm vai trò của người này', noiBo: true });
    expect(note.status).toBe(201);
    expect((await api(ctx.app, reporter).post(`/gop-y/${id}/tin-nhan`, { noiDung: 'x', noiBo: true })).status).toBe(400);

    const reply = await api(ctx.app, admin).post(`/gop-y/${id}/tin-nhan`, { noiDung: 'Anh vào Chờ tôi duyệt nhé.' });
    expect(reply.status).toBe(201);

    expect((await api(ctx.app, reporter).get('/gop-y/chua-doc')).body.cuaToi).toBeGreaterThanOrEqual(1);
    const seen = await api(ctx.app, reporter).get(`/gop-y/${id}`);
    expect(seen.body.trangThai).toBe('DA_TIEP_NHAN');
    expect(seen.body.tin).toHaveLength(1);
    expect(seen.body.tin[0]).toMatchObject({ noiDung: 'Anh vào Chờ tôi duyệt nhé.', tuDoiHoTro: true, nguoiViet: 'Đội hỗ trợ' });
    expect(seen.body.trang).toBeUndefined();

    expect((await api(ctx.app, reporter).patch(`/gop-y/${id}`, { trangThai: 'DA_DONG' })).status).toBe(403);
    expect((await api(ctx.app, admin).patch(`/gop-y/${id}`, { trangThai: 'MOI' })).status).toBe(409);
    expect((await api(ctx.app, reporter).post(`/gop-y/${id}/xac-nhan`, { daOn: true })).status).toBe(409);

    const waiting = await api(ctx.app, admin).patch(`/gop-y/${id}`, { trangThai: 'CHO_XAC_NHAN', phienBanSua: '2026.12.07' });
    expect(waiting.body).toMatchObject({ trangThai: 'CHO_XAC_NHAN', phienBanSua: '2026.12.07' });

    expect((await api(ctx.app, reporter).post(`/gop-y/${id}/xac-nhan`, { daOn: false })).status).toBe(400);
    const reopened = await api(ctx.app, reporter).post(`/gop-y/${id}/xac-nhan`, { daOn: false, lyDo: 'Vẫn không thấy nút' });
    expect(reopened.body).toMatchObject({ trangThai: 'MO_LAI', soLanMoLai: 1 });

    await api(ctx.app, admin).patch(`/gop-y/${id}`, { trangThai: 'CHO_XAC_NHAN' });
    const closed = await api(ctx.app, reporter).post(`/gop-y/${id}/xac-nhan`, { daOn: true, haiLong: 5 });
    expect(closed.body).toMatchObject({ trangThai: 'DA_DONG', haiLong: 5 });
    expect((await api(ctx.app, reporter).post(`/gop-y/${id}/tin-nhan`, { noiDung: 'Thêm một ý' })).status).toBe(409);
    expect((await api(ctx.app, admin).patch(`/gop-y/${id}`, { trangThai: 'DANG_XU_LY' })).status).toBe(409);
  });

  it('đổi mức ưu tiên thì tính lại hạn; từ chối tệp sai loại và thiếu nội dung', async () => {
    const created = await send(reporter, { loai: 'DE_XUAT', tieuDe: 'Thêm cột ghi chú', noiDung: 'Bảng vật tư cần cột ghi chú.' });
    const id = created.body.id as string;
    expect(created.body.hanSua).toBeNull();
    const up = await api(ctx.app, admin).patch(`/gop-y/${id}`, { mucUuTien: 'P2' });
    expect(up.body.mucUuTien).toBe('P2');
    expect(up.body.hanSua).not.toBeNull();

    const bad = await send(reporter, { loai: 'LOI', tieuDe: 'Tệp lạ', noiDung: 'Gửi thử tệp chạy được' }, [{ name: 'anh.png', data: Buffer.from([0x4d, 0x5a, 0x90, 0]) }]);
    expect(bad.status).toBe(400);
    expect((await send(reporter, { loai: 'LOI', tieuDe: 'ab', noiDung: 'ngắn' })).status).toBe(400);
    expect((await api(ctx.app, reporter).post(`/gop-y/${id}/tin-nhan`, { noiDung: '   ' })).status).toBe(400);
  });
});
