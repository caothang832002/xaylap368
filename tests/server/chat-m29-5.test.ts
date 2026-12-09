// M29-5 (docs/62 mục 3.5, 4.5, kiểm thử 7 số 9): thông báo đẩy.
// Mặc định không có nội dung tin (PL-45). Giờ yên lặng dùng thời điểm tính sẵn, không phụ thuộc đồng hồ tường.
// Máy chủ day-gia-lap.test không gọi mạng. Giao diện đăng ký là việc M29-7.
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import WebSocket, { type RawData } from 'ws';
import { issueToken } from '../../app/server/src/auth/token.js';
import {
  blockedByQuietHours, classifyEndpoint, deviceLabelFromUserAgent, displayBody, dueIntentIds, inQuietHours, instantInQuietHours, instantOutsideQuietHours, pushText, resolveQuiet,
} from '../../app/server/src/chat/chat-push.js';
import { deliverDuePushes } from '../../app/server/src/chat/chat-push-send.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0';
const P256 = 'A'.repeat(32);
const AUTH = 'B'.repeat(16);
const SECRET = 'BI_MAT_PL45_khong_duoc_lo';
const PLACE = 'BI_MAT_VI_TRI_KHONG_LO';
const LAT = '21.028511';
const LNG = '105.854167';

describe('M29-5: quy tắc thuần', () => {
  it('giờ yên lặng theo giờ Việt Nam: đầu khoảng tính vào, cuối khoảng không tính, khoảng qua đêm', () => {
    const at = (iso: string) => new Date(iso);
    expect(inQuietHours(at('2026-06-15T15:00:00.000Z'), '22:00', '06:00')).toBe(true);
    expect(inQuietHours(at('2026-06-15T14:59:00.000Z'), '22:00', '06:00')).toBe(false);
    expect(inQuietHours(at('2026-06-15T23:00:00.000Z'), '22:00', '06:00')).toBe(false);
    expect(inQuietHours(at('2026-06-15T22:59:00.000Z'), '22:00', '06:00')).toBe(true);
    expect(inQuietHours(at('2026-06-15T17:30:00.000Z'), '22:00', '06:00')).toBe(true);
    expect(inQuietHours(at('2026-06-15T05:00:00.000Z'), '12:00', '13:00')).toBe(true);
    expect(inQuietHours(at('2026-06-15T05:59:00.000Z'), '12:00', '13:00')).toBe(true);
    expect(inQuietHours(at('2026-06-15T06:00:00.000Z'), '12:00', '13:00')).toBe(false);
    expect(inQuietHours(at('2026-06-15T15:00:00.000Z'), '00:00', '00:00')).toBe(false);
    expect(inQuietHours(at('2026-06-15T17:30:00.000Z'), '00:00', '00:00')).toBe(false);
  });

  it('cặp giờ của cuộc được ưu tiên; không có thì dùng mặc định của người; không có thì 22:00–06:00', () => {
    expect(resolveQuiet([], 'cuoc')).toEqual({ from: '22:00', to: '06:00' });
    expect(resolveQuiet([{ scopeKey: 'MAC_DINH', quietFrom: '00:00', quietTo: '00:00' }], 'cuoc')).toEqual({ from: '00:00', to: '00:00' });
    expect(resolveQuiet([
      { scopeKey: 'cuoc', quietFrom: null, quietTo: null },
      { scopeKey: 'MAC_DINH', quietFrom: '12:00', quietTo: '13:00' },
    ], 'cuoc')).toEqual({ from: '12:00', to: '13:00' });
    expect(resolveQuiet([
      { scopeKey: 'cuoc', quietFrom: '08:00', quietTo: '09:00' },
      { scopeKey: 'MAC_DINH', quietFrom: '12:00', quietTo: '13:00' },
    ], 'cuoc')).toEqual({ from: '08:00', to: '09:00' });
    expect(resolveQuiet([{ scopeKey: 'cuoc', quietFrom: '08:00', quietTo: null }], 'cuoc')).toEqual({ from: '22:00', to: '06:00' });
  });

  it('nhắc tên và cuộc gọi đến không bị giờ yên lặng chặn', () => {
    const quiet = new Date('2026-06-15T15:00:00.000Z');
    expect(blockedByQuietHours(quiet, '22:00', '06:00', false)).toBe(true);
    expect(blockedByQuietHours(quiet, '22:00', '06:00', true)).toBe(false);
  });

  it('tìm được thời điểm trong và ngoài giờ yên lặng sau mốc đã cho', () => {
    const after = new Date('2026-06-15T10:00:00.000Z');
    const inside = instantInQuietHours(after);
    expect(inside.getTime()).toBeGreaterThanOrEqual(after.getTime() + 31_000);
    expect(inQuietHours(inside, '22:00', '06:00')).toBe(true);
    const outside = instantOutsideQuietHours(new Date('2026-06-15T15:00:00.000Z'), '12:00', '13:00');
    expect(inQuietHours(outside, '12:00', '13:00')).toBe(false);
    expect(() => instantInQuietHours(after, '00:00', '00:00')).toThrow(/giờ yên lặng/);
  });

  it('gộp tin trong 30 giây; mốc đúng 30 giây không tính; chưa đủ tuổi thì chưa gửi', () => {
    const t0 = new Date('2026-06-15T00:00:00.000Z');
    const rows = [
      { id: 'a', userId: 'u', conversationId: 'c', createdAt: t0 },
      { id: 'b', userId: 'u', conversationId: 'c', createdAt: new Date(t0.getTime() + 10_000) },
      { id: 'c', userId: 'u', conversationId: 'c', createdAt: new Date(t0.getTime() + 20_000) },
      { id: 'd', userId: 'u', conversationId: 'c', createdAt: new Date(t0.getTime() + 30_000) },
    ];
    expect(dueIntentIds(rows, new Date(t0.getTime() + 10_000))).toEqual([]);
    expect(dueIntentIds(rows, new Date(t0.getTime() + 31_000))).toEqual(['a', 'b', 'c']);
  });

  it('PL-45: thông báo ẩn không chứa nội dung, nhãn vị trí, tọa độ; hiện nội dung thì lấy câu mới nhất, không lấy tọa độ', () => {
    const hidden = pushText({
      hideBody: true,
      senderNames: ['Người dùng giả lập'],
      bodies: [SECRET],
      secrets: [SECRET, PLACE, LAT, LNG, 'anh-mat.pdf'],
      conversationId: 'cuoc-1',
    });
    const hiddenJson = JSON.stringify(hidden);
    expect(hidden.noiDung).toBe('Có tin nhắn mới từ Người dùng giả lập');
    expect(hidden.anNoiDung).toBe(true);
    expect(hidden.tieuDe).toBe('Tin nhắn');
    for (const secret of [SECRET, PLACE, LAT, LNG, 'anh-mat.pdf']) expect(hiddenJson).not.toContain(secret);
    expect(pushText({ hideBody: true, senderNames: ['An', 'Bình'], bodies: [], secrets: [], conversationId: 'c' }).noiDung).toBe('Có tin nhắn mới');
    const named = 'BI_MAT_TEN_NGUOI_GUI';
    const dropped = pushText({ hideBody: true, senderNames: [named], bodies: [], secrets: [named], conversationId: 'c' });
    expect(dropped.noiDung).toBe('Có tin nhắn mới');
    expect(JSON.stringify(dropped)).not.toContain(named);
    const shown = pushText({
      hideBody: false,
      senderNames: ['An'],
      bodies: ['cũ', 'nội dung mới nhất'],
      secrets: [LAT, LNG],
      conversationId: 'c',
    });
    expect(shown.noiDung).toBe('nội dung mới nhất');
    expect(shown.anNoiDung).toBe(false);
    expect(JSON.stringify(shown)).not.toContain(LAT);
    expect(displayBody(null, PLACE, [LAT, LNG])).toBe(PLACE);
    expect(displayBody(null, `${PLACE} ${LAT}`, [LAT])).toBe('');
    expect(displayBody('xin chào', PLACE, [LAT])).toBe('xin chào');
  });

  it('nhãn thiết bị: Edge được nhận trước Chrome; địa chỉ giả lập hết hiệu lực theo đường dẫn', () => {
    expect(deviceLabelFromUserAgent(CHROME)).toBe('Chrome trên Windows');
    expect(deviceLabelFromUserAgent(EDGE)).toBe('Edge trên Windows');
    expect(deviceLabelFromUserAgent(undefined)).toBe('Trình duyệt');
    expect(classifyEndpoint('https://day-gia-lap.test/thiet-bi/a')).toBe('gia-lap');
    expect(classifyEndpoint('https://day-gia-lap.test/het-hieu-luc/a')).toBe('gia-lap-het-hieu-luc');
    expect(classifyEndpoint('https://example.com/push')).toBe('that');
  });

  it('service worker hiện chữ máy chủ gửi, không tải nội dung tin, vẫn bỏ qua /api', () => {
    const sw = readFileSync(new URL('../../app/web/public/sw.js', import.meta.url), 'utf8');
    expect(sw).toContain("addEventListener('push'");
    expect(sw).toContain('showNotification');
    expect(sw).toContain('tieuDe');
    expect(sw).toContain('noiDung');
    expect(sw).toContain('xaylap368-vo-ung-dung-v4');
    expect(sw).not.toContain('xaylap368-vo-ung-dung-v3');
    expect(sw).not.toContain('xaylap368-vo-ung-dung-v2');
    expect(sw).not.toContain('xaylap368-vo-ung-dung-v1');
    expect(sw).toContain('hang-doi-hien-truong');
    expect(sw).toContain("startsWith('/api/')");
    expect(sw).not.toContain('lien-lac/cuoc-tro-chuyen');
    expect(sw).toContain("openWindow('/')");
    expect(sw).toContain('Màn hình chính');
  });
});

interface Kenh {
  ws: WebSocket;
  messages: Record<string, unknown>[];
  closed: { code: number; reason: string } | null;
}

describe.skipIf(!hasDatabase)('M29-5: đăng ký và gửi đẩy', () => {
  let ctx: TestApp;
  let projectId: string;
  let port: number;
  const sockets: WebSocket[] = [];

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.listen(0, '127.0.0.1');
    const address = ctx.app.getHttpServer().address();
    if (!address || typeof address === 'string') throw new Error('Không lấy được cổng HTTP.');
    port = address.port;
    projectId = await createProject(ctx.prisma, 'Dự án thông báo đẩy');
  }, 90_000);

  afterEach(() => {
    for (const ws of sockets) {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.close();
    }
    sockets.length = 0;
  });

  afterAll(async () => {
    await ctx.close();
  });

  async function staff(role: 'KY_THUAT_HIEN_TRUONG' | 'QUAN_TRI' = 'KY_THUAT_HIEN_TRUONG'): Promise<TestUser> {
    const company = role === 'QUAN_TRI';
    return createUser(ctx.prisma, [{ role, projectId: company ? null : projectId }]);
  }

  function connect(token: string): Promise<Kenh> {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/lien-lac/kenh`, { headers: { Authorization: `Bearer ${token}` } });
    sockets.push(ws);
    const session: Kenh = { ws, messages: [], closed: null };
    ws.on('message', (data: RawData) => {
      session.messages.push(JSON.parse(data.toString()) as Record<string, unknown>);
    });
    ws.on('close', (code, reason) => {
      session.closed = { code, reason: reason.toString() };
    });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('hết giờ kết nối kênh')), 8_000);
      ws.once('open', () => {
        clearTimeout(timer);
        resolve(session);
      });
      ws.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
  }

  async function until(session: Kenh, pred: () => boolean): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < 4_000) {
      if (pred()) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`hết giờ; tin=${JSON.stringify(session.messages)}`);
  }

  async function quietOff(user: TestUser): Promise<void> {
    await api(ctx.app, user).put('/lien-lac/cai-dat-thong-bao', { muc: 'TAT_CA', tu: '00:00', den: '00:00' }).expect(200);
  }

  async function register(user: TestUser, path: string, label?: string, userAgent = CHROME) {
    const diaChi = `https://day-gia-lap.test${path}/${randomUUID()}`;
    const saved = await api(ctx.app, user).post('/lien-lac/dang-ky-day', {
      diaChi,
      khoaP256dh: P256,
      khoaXacThuc: AUTH,
      ...(label ? { nhan: label } : {}),
    }).set('User-Agent', userAgent).expect(200);
    return { id: saved.body.id as string, diaChi, body: saved.body as { id: string; nhan: string; thuHoiLuc: string | null } };
  }

  async function direct(a: TestUser, b: TestUser): Promise<string> {
    const opened = await api(ctx.app, a).post('/lien-lac/mot-mot', { nguoiId: b.id }).expect(200);
    return opened.body.id as string;
  }

  async function send(sender: TestUser, conversationId: string, noiDung: string, extra: Record<string, unknown> = {}) {
    const saved = await api(ctx.app, sender).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/tin`, {
      clientMessageId: randomUUID(),
      noiDung,
      ...extra,
    }).expect(201);
    return saved.body.id as string;
  }

  it('đăng ký, chuyển máy sang người khác, thu hồi, chặn người không có quyền và tài khoản ngoài', async () => {
    const a = await staff();
    const b = await staff();
    const none = await createUser(ctx.prisma, []);
    const externalRow = await ctx.prisma.user.create({
      data: {
        username: uniq('ngoai'),
        fullName: 'Tư vấn giả lập',
        passwordHash: 'khong-dang-nhap-bang-mat-khau',
        external: true,
        roles: { create: [{ role: 'TU_VAN_GIAM_SAT', projectId }] },
      },
    });
    const external = { id: externalRow.id, token: issueToken(externalRow.id) };
    await api(ctx.app, none).get('/lien-lac/dang-ky-day').expect(403);
    await api(ctx.app, external).post('/lien-lac/dang-ky-day', { diaChi: 'https://day-gia-lap.test/a', khoaP256dh: P256, khoaXacThuc: AUTH }).expect(403);
    await api(ctx.app, a).post('/lien-lac/dang-ky-day', { diaChi: 'http://day-gia-lap.test/a', khoaP256dh: P256, khoaXacThuc: AUTH }).expect(400);
    await api(ctx.app, a).post('/lien-lac/dang-ky-day', { diaChi: 'https://day-gia-lap.test/a', khoaP256dh: 'ngan', khoaXacThuc: AUTH }).expect(400);

    const first = await register(a, '/thiet-bi');
    expect(first.body.nhan).toBe('Chrome trên Windows');
    expect(first.body.thuHoiLuc).toBeNull();
    const listed = await api(ctx.app, a).get('/lien-lac/dang-ky-day').expect(200);
    const packed = JSON.stringify(listed.body);
    expect(packed).not.toContain(first.diaChi);
    expect(packed).not.toContain(P256);
    expect(packed).not.toContain(AUTH);
    expect(listed.body).toEqual([expect.objectContaining({ id: first.id, nhan: 'Chrome trên Windows' })]);

    const moved = await api(ctx.app, b).post('/lien-lac/dang-ky-day', {
      diaChi: first.diaChi,
      khoaP256dh: 'C'.repeat(32),
      khoaXacThuc: 'D'.repeat(16),
      nhan: 'Máy của B',
    }).expect(200);
    expect(moved.body.id).toBe(first.id);
    expect(await api(ctx.app, a).get('/lien-lac/dang-ky-day').expect(200)).toMatchObject({ body: [] });
    await api(ctx.app, a).delete(`/lien-lac/dang-ky-day/${first.id}`).expect(404);
    const revoked = await api(ctx.app, b).delete(`/lien-lac/dang-ky-day/${first.id}`).expect(200);
    const again = await api(ctx.app, b).delete(`/lien-lac/dang-ky-day/${first.id}`).expect(200);
    expect(again.body.thuHoiLuc).toBe(revoked.body.thuHoiLuc);
    expect(revoked.body.thuHoiLuc).toEqual(expect.any(String));
    expect(await api(ctx.app, b).get('/lien-lac/dang-ky-day').expect(200)).toMatchObject({ body: [] });
    await api(ctx.app, b).delete(`/lien-lac/dang-ky-day/${randomUUID()}`).expect(404);
  }, 30_000);

  it('khóa công khai chỉ trả khi có đủ cặp khóa; khóa riêng không có trong kết quả', async () => {
    const user = await staff();
    const previous = {
      publicKey: process.env.VAPID_PUBLIC_KEY,
      privateKey: process.env.VAPID_PRIVATE_KEY,
      subject: process.env.VAPID_SUBJECT,
    };
    try {
      delete process.env.VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PRIVATE_KEY;
      expect((await api(ctx.app, user).get('/lien-lac/khoa-day').expect(200)).body).toEqual({ bat: false, khoaCongKhai: null });
      process.env.VAPID_PUBLIC_KEY = 'khoa-cong-khai-m29-5';
      process.env.VAPID_PRIVATE_KEY = 'khoa-rieng-m29-5-KHONG-TRA';
      const on = await api(ctx.app, user).get('/lien-lac/khoa-day').expect(200);
      expect(on.body).toEqual({ bat: true, khoaCongKhai: 'khoa-cong-khai-m29-5' });
      expect(JSON.stringify(on.body)).not.toContain('khoa-rieng-m29-5-KHONG-TRA');
    } finally {
      if (previous.publicKey === undefined) delete process.env.VAPID_PUBLIC_KEY;
      else process.env.VAPID_PUBLIC_KEY = previous.publicKey;
      if (previous.privateKey === undefined) delete process.env.VAPID_PRIVATE_KEY;
      else process.env.VAPID_PRIVATE_KEY = previous.privateKey;
      if (previous.subject === undefined) delete process.env.VAPID_SUBJECT;
      else process.env.VAPID_SUBJECT = previous.subject;
    }
  }, 30_000);

  it('bài 7 số 9 và PL-45: chữ tin, vị trí và tọa độ không vào thông báo; chưa đủ 30 giây thì chưa gửi', async () => {
    const a = await staff();
    const b = await staff();
    await quietOff(b);
    const device = await register(b, '/thiet-bi');
    const id = await direct(a, b);
    const messageId = await send(a, id, SECRET);
    const intent = await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { userId_messageId: { userId: b.id, messageId } } });
    await deliverDuePushes(ctx.prisma, new Date(intent.createdAt.getTime() + 10_000), { userIds: [] });
    await deliverDuePushes(ctx.prisma, new Date(intent.createdAt.getTime() + 10_000), { userIds: [b.id] });
    expect(await ctx.prisma.chatPushDelivery.count({ where: { userId: b.id } })).toBe(0);
    expect((await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { id: intent.id } })).sentAt).toBeNull();

    const when = new Date(intent.createdAt.getTime() + 31_000);
    await deliverDuePushes(ctx.prisma, when, { userIds: [b.id] });
    const rows = await ctx.prisma.chatPushDelivery.findMany({ where: { userId: b.id, conversationId: id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].subscriptionId).toBe(device.id);
    expect(rows[0].title).toBe('Tin nhắn');
    expect(rows[0].body).toBe('Có tin nhắn mới từ Người dùng giả lập');
    expect(rows[0].messageCount).toBe(1);
    expect(`${rows[0].title}\n${rows[0].body}`).not.toContain(SECRET);

    const placeId = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, {
      clientMessageId: randomUUID(),
      loai: 'VI_TRI',
      viDo: LAT,
      kinhDo: LNG,
      nhan: PLACE,
    }).expect(201);
    const placeIntent = await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { userId_messageId: { userId: b.id, messageId: placeId.body.id as string } } });
    await deliverDuePushes(ctx.prisma, new Date(placeIntent.createdAt.getTime() + 31_000), { userIds: [b.id] });
    const placeRows = await ctx.prisma.chatPushDelivery.findMany({ where: { userId: b.id, conversationId: id }, orderBy: { createdAt: 'asc' } });
    expect(placeRows).toHaveLength(2);
    const placeText = `${placeRows[1].title}\n${placeRows[1].body}`;
    expect(placeText).not.toContain(PLACE);
    expect(placeText).not.toContain(LAT);
    expect(placeText).not.toContain(LNG);
  }, 30_000);

  it('ba tin trong 30 giây thành một thông báo, không lộ nội dung', async () => {
    const a = await staff();
    const b = await staff();
    await quietOff(b);
    await register(b, '/thiet-bi');
    const id = await direct(a, b);
    const secrets = ['BI_MAT_GOP_MOT_aaaa', 'BI_MAT_GOP_HAI_bbbb', 'BI_MAT_GOP_BA_cccc'];
    const ids = [];
    for (const secret of secrets) ids.push(await send(a, id, secret));
    const first = await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { userId_messageId: { userId: b.id, messageId: ids[0] } } });
    await deliverDuePushes(ctx.prisma, new Date(first.createdAt.getTime() + 10_000), { userIds: [b.id] });
    expect(await ctx.prisma.chatPushDelivery.count({ where: { userId: b.id, conversationId: id } })).toBe(0);
    await deliverDuePushes(ctx.prisma, new Date(first.createdAt.getTime() + 31_000), { userIds: [b.id] });
    const rows = await ctx.prisma.chatPushDelivery.findMany({ where: { userId: b.id, conversationId: id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].messageCount).toBe(3);
    const text = `${rows[0].title}\n${rows[0].body}`;
    for (const secret of secrets) expect(text).not.toContain(secret);
    expect(rows[0].body).toBe('Có tin nhắn mới từ Người dùng giả lập');
  }, 30_000);

  it('hai người gửi thì câu chung, không kèm tên và không kèm nội dung', async () => {
    const a = await staff();
    const c = await staff();
    const b = await staff();
    await ctx.prisma.user.update({ where: { id: a.id }, data: { fullName: 'An giả lập' } });
    await ctx.prisma.user.update({ where: { id: c.id }, data: { fullName: 'Bình giả lập' } });
    await quietOff(b);
    await register(b, '/thiet-bi');
    const group = await api(ctx.app, a).post('/lien-lac/nhom', { ten: 'Nhóm gộp đẩy', thanhVienIds: [b.id, c.id] }).expect(201);
    const id = group.body.id as string;
    const secrets = ['BI_MAT_NHOM_AN_1111', 'BI_MAT_NHOM_BINH_2222'];
    await send(a, id, secrets[0]);
    await send(c, id, secrets[1]);
    const intent = await ctx.prisma.chatPushIntent.findFirstOrThrow({ where: { userId: b.id, conversationId: id }, orderBy: { createdAt: 'asc' } });
    await deliverDuePushes(ctx.prisma, new Date(intent.createdAt.getTime() + 31_000), { userIds: [b.id] });
    const rows = await ctx.prisma.chatPushDelivery.findMany({ where: { userId: b.id, conversationId: id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].messageCount).toBe(2);
    expect(rows[0].body).toBe('Có tin nhắn mới');
    const text = `${rows[0].title}\n${rows[0].body}`;
    expect(text).not.toContain('An giả lập');
    expect(text).not.toContain('Bình giả lập');
    for (const secret of secrets) expect(text).not.toContain(secret);
  }, 30_000);

  it('tắt tiếng thì không tạo ý định và không gửi', async () => {
    const a = await staff();
    const b = await staff();
    await quietOff(b);
    await register(b, '/thiet-bi');
    const id = await direct(a, b);
    await api(ctx.app, b).post(`/lien-lac/cuoc-tro-chuyen/${id}/tat-tieng`, { den: new Date(Date.now() + 60 * 60 * 1000).toISOString() }).expect(200);
    const messageId = await send(a, id, SECRET);
    expect(await ctx.prisma.chatPushIntent.count({ where: { messageId, userId: b.id } })).toBe(0);
    await deliverDuePushes(ctx.prisma, new Date(Date.now() + 31_000), { userIds: [b.id] });
    expect(await ctx.prisma.chatPushDelivery.count({ where: { userId: b.id } })).toBe(0);
  }, 30_000);

  it('giờ yên lặng mặc định bỏ tin thường và vẫn gửi nhắc tên, không kèm nội dung', async () => {
    const a = await staff();
    const b = await staff();
    await register(b, '/thiet-bi');
    const id = await direct(a, b);
    const plainId = await send(a, id, SECRET);
    const plain = await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { userId_messageId: { userId: b.id, messageId: plainId } } });
    const inside = instantInQuietHours(plain.createdAt);
    await deliverDuePushes(ctx.prisma, inside, { userIds: [b.id] });
    expect(await ctx.prisma.chatPushDelivery.count({ where: { userId: b.id } })).toBe(0);
    expect((await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { id: plain.id } })).sentAt).not.toBeNull();

    const namedId = await send(a, id, SECRET, { nhac: [b.id] });
    const named = await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { userId_messageId: { userId: b.id, messageId: namedId } } });
    expect(named.reason).toBe('NHAC_TEN');
    await deliverDuePushes(ctx.prisma, instantInQuietHours(named.createdAt), { userIds: [b.id] });
    const rows = await ctx.prisma.chatPushDelivery.findMany({ where: { userId: b.id, conversationId: id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].body).toBe('Có tin nhắn mới từ Người dùng giả lập');
    expect(rows[0].body).not.toContain(SECRET);
  }, 30_000);

  it('cửa sổ 12:00–13:00 chặn đúng khoảng đó và thả tin ngoài khoảng', async () => {
    const a = await staff();
    const b = await staff();
    await register(b, '/thiet-bi');
    const id = await direct(a, b);
    await api(ctx.app, b).put('/lien-lac/cai-dat-thong-bao', { muc: 'TAT_CA', tu: '12:00', den: '13:00', cuocTroChuyenId: id }).expect(200);
    const blockedId = await send(a, id, SECRET);
    const blocked = await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { userId_messageId: { userId: b.id, messageId: blockedId } } });
    await deliverDuePushes(ctx.prisma, instantInQuietHours(blocked.createdAt, '12:00', '13:00'), { userIds: [b.id] });
    expect(await ctx.prisma.chatPushDelivery.count({ where: { userId: b.id } })).toBe(0);
    expect((await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { id: blocked.id } })).sentAt).not.toBeNull();

    const openId = await send(a, id, 'tin ngoai gio');
    const open = await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { userId_messageId: { userId: b.id, messageId: openId } } });
    await deliverDuePushes(ctx.prisma, instantOutsideQuietHours(open.createdAt, '12:00', '13:00'), { userIds: [b.id] });
    const rows = await ctx.prisma.chatPushDelivery.findMany({ where: { userId: b.id, conversationId: id } });
    expect(rows).toHaveLength(1);
    expect(`${rows[0].title}\n${rows[0].body}`).not.toContain('tin ngoai gio');
  }, 30_000);

  it('đổi mức tắt sau khi có ý định thì lần gửi bỏ tin đó', async () => {
    const a = await staff();
    const b = await staff();
    await quietOff(b);
    await register(b, '/thiet-bi');
    const id = await direct(a, b);
    const messageId = await send(a, id, SECRET);
    await api(ctx.app, b).put('/lien-lac/cai-dat-thong-bao', { muc: 'TAT', tu: '00:00', den: '00:00' }).expect(200);
    const intent = await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { userId_messageId: { userId: b.id, messageId } } });
    await deliverDuePushes(ctx.prisma, new Date(intent.createdAt.getTime() + 31_000), { userIds: [b.id] });
    expect(await ctx.prisma.chatPushDelivery.count({ where: { userId: b.id } })).toBe(0);
    expect((await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { id: intent.id } })).sentAt).not.toBeNull();
  }, 30_000);

  it('đang mở cuộc thì không đẩy, kể cả nhắc tên; đóng cuộc hoặc ngắt kênh thì tin sau được gửi', async () => {
    const a = await staff();
    const b = await staff();
    await quietOff(b);
    await register(b, '/thiet-bi');
    const id = await direct(a, b);
    const session = await connect(b.token);
    await until(session, () => session.messages.some((row) => row.loai === 'SAN_SANG'));
    session.ws.send(JSON.stringify({ loai: 'MO_CUOC', cuocTroChuyenId: id }));
    await until(session, () => session.messages.some((row) => row.loai === 'MO_CUOC'));
    expect(session.messages.find((row) => row.loai === 'MO_CUOC')).toEqual({ loai: 'MO_CUOC', cuocTroChuyenId: id });

    const plainId = await send(a, id, SECRET);
    const plain = await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { userId_messageId: { userId: b.id, messageId: plainId } } });
    await deliverDuePushes(ctx.prisma, new Date(plain.createdAt.getTime() + 31_000), { userIds: [b.id] });
    expect(await ctx.prisma.chatPushDelivery.count({ where: { userId: b.id } })).toBe(0);
    expect((await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { id: plain.id } })).sentAt).not.toBeNull();

    const namedId = await send(a, id, SECRET, { nhac: [b.id] });
    const named = await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { userId_messageId: { userId: b.id, messageId: namedId } } });
    await deliverDuePushes(ctx.prisma, new Date(named.createdAt.getTime() + 31_000), { userIds: [b.id] });
    expect(await ctx.prisma.chatPushDelivery.count({ where: { userId: b.id } })).toBe(0);

    session.ws.send(JSON.stringify({ loai: 'DONG_CUOC' }));
    await until(session, () => session.messages.some((row) => row.loai === 'DONG_CUOC'));
    const afterClose = await send(a, id, SECRET);
    const after = await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { userId_messageId: { userId: b.id, messageId: afterClose } } });
    await deliverDuePushes(ctx.prisma, new Date(after.createdAt.getTime() + 31_000), { userIds: [b.id] });
    expect(await ctx.prisma.chatPushDelivery.count({ where: { userId: b.id, conversationId: id } })).toBe(1);

    session.ws.send(JSON.stringify({ loai: 'MO_CUOC', cuocTroChuyenId: id }));
    await until(session, () => session.messages.filter((row) => row.loai === 'MO_CUOC').length === 2);
    const whileOpen = await send(a, id, SECRET);
    const openIntent = await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { userId_messageId: { userId: b.id, messageId: whileOpen } } });
    await deliverDuePushes(ctx.prisma, new Date(openIntent.createdAt.getTime() + 31_000), { userIds: [b.id] });
    expect(await ctx.prisma.chatPushDelivery.count({ where: { userId: b.id } })).toBe(1);

    session.ws.close();
    await until(session, () => session.closed != null);
    const afterDisconnect = await send(a, id, SECRET);
    const disconnected = await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { userId_messageId: { userId: b.id, messageId: afterDisconnect } } });
    await deliverDuePushes(ctx.prisma, new Date(disconnected.createdAt.getTime() + 31_000), { userIds: [b.id] });
    const rows = await ctx.prisma.chatPushDelivery.findMany({ where: { userId: b.id, conversationId: id } });
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => !`${row.title}\n${row.body}`.includes(SECRET))).toBe(true);
  }, 30_000);

  it('địa chỉ hết hiệu lực bị thu hồi; địa chỉ còn sống vẫn nhận một thông báo', async () => {
    const a = await staff();
    const b = await staff();
    await quietOff(b);
    const dead = await register(b, '/het-hieu-luc');
    const live = await register(b, '/thiet-bi');
    const id = await direct(a, b);
    const messageId = await send(a, id, SECRET);
    const intent = await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { userId_messageId: { userId: b.id, messageId } } });
    await deliverDuePushes(ctx.prisma, new Date(intent.createdAt.getTime() + 31_000), { userIds: [b.id] });
    const rows = await ctx.prisma.chatPushDelivery.findMany({ where: { userId: b.id, conversationId: id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].subscriptionId).toBe(live.id);
    expect(rows[0].body).not.toContain(SECRET);
    const deadRow = await ctx.prisma.pushSubscription.findUniqueOrThrow({ where: { id: dead.id } });
    expect(deadRow.revokedAt).not.toBeNull();
    const liveRow = await ctx.prisma.pushSubscription.findUniqueOrThrow({ where: { id: live.id } });
    expect(liveRow.revokedAt).toBeNull();
    expect(liveRow.lastUsedAt).not.toBeNull();

    const secondId = await send(a, id, SECRET);
    const second = await ctx.prisma.chatPushIntent.findUniqueOrThrow({ where: { userId_messageId: { userId: b.id, messageId: secondId } } });
    await deliverDuePushes(ctx.prisma, new Date(second.createdAt.getTime() + 31_000), { userIds: [b.id] });
    expect(await ctx.prisma.chatPushDelivery.count({ where: { subscriptionId: dead.id } })).toBe(0);
    expect(await ctx.prisma.chatPushDelivery.count({ where: { subscriptionId: live.id } })).toBe(2);
  }, 30_000);
});
