// M29-4 (docs/62 mục 4.4, 4.8, kiểm thử 7 số 3): kênh thời gian thực.
// WebSocket xác thực bằng mã đăng nhập. Người không ở trong cuộc không nhận sự kiện.
// Mất kênh thì GET /lien-lac/cap-nhat theo con trỏ, rồi THEO_DOI — không bỏ sót tin.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import WebSocket, { type RawData } from 'ws';
import { EXTERNAL_CHAT_REALTIME_EVENTS, externalChatRealtimeAllowed } from '../../app/server/src/access/external-access.js';
import { ghiSuKienCuocGoi, HOI_LAI_GIAY, parseChatCursor, phatSuKienLienLac } from '../../app/server/src/chat/chat-realtime.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

const NOT_IN = 'Bạn không ở trong cuộc trò chuyện này.';

describe('M29-4: con trỏ và danh sách sự kiện ngoài', () => {
  it('con trỏ rỗng là 0; chữ và số quá dài thì không hợp lệ', () => {
    expect(parseChatCursor(undefined)).toBe(0n);
    expect(parseChatCursor(null)).toBe(0n);
    expect(parseChatCursor('')).toBe(0n);
    expect(parseChatCursor('0')).toBe(0n);
    expect(parseChatCursor('42')).toBe(42n);
    expect(() => parseChatCursor('01a')).toThrow(/Con trỏ/);
    expect(() => parseChatCursor('-1')).toThrow(/Con trỏ/);
    expect(() => parseChatCursor('1'.repeat(19))).toThrow(/Con trỏ/);
  });

  it('tài khoản ngoài nhận sự kiện cuộc trò chuyện và cuộc gọi khi dự án bật nhắn tin', () => {
    expect(EXTERNAL_CHAT_REALTIME_EVENTS).toEqual([
      'TIN_MOI', 'THU_HOI', 'DA_XEM', 'THANH_VIEN', 'CUOC_GOI_DEN', 'CUOC_GOI_KET_THUC', 'GHI_AM_BAT_DAU', 'GHI_AM_DUNG',
    ]);
    expect(externalChatRealtimeAllowed('TIN_MOI')).toBe(true);
    expect(externalChatRealtimeAllowed('CUOC_GOI_DEN')).toBe(true);
    expect(externalChatRealtimeAllowed('KHAC')).toBe(false);
    expect(HOI_LAI_GIAY).toBe(15);
  });
});

interface Kenh {
  ws: WebSocket;
  messages: Record<string, unknown>[];
  closed: { code: number; reason: string } | null;
}

describe.skipIf(!hasDatabase)('M29-4: kênh thời gian thực', () => {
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
    projectId = await createProject(ctx.prisma, 'Dự án kênh nhắn tin');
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

  async function staff(role: 'KY_THUAT_HIEN_TRUONG' | 'QUAN_TRI' | 'BAN_GIAM_DOC' = 'KY_THUAT_HIEN_TRUONG'): Promise<TestUser> {
    const company = role === 'QUAN_TRI' || role === 'BAN_GIAM_DOC';
    return createUser(ctx.prisma, [{ role, projectId: company ? null : projectId }]);
  }

  function connect(token?: string, query = false): Promise<Kenh> {
    const url = query
      ? `ws://127.0.0.1:${port}/api/lien-lac/kenh?ma=${encodeURIComponent(token ?? '')}`
      : `ws://127.0.0.1:${port}/api/lien-lac/kenh`;
    const ws = new WebSocket(url, token && !query ? { headers: { Authorization: `Bearer ${token}` } } : undefined);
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

  async function until(session: Kenh, pred: () => boolean, ms = 4_000): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < ms) {
      if (pred()) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`hết giờ; tin=${JSON.stringify(session.messages)}; đóng=${JSON.stringify(session.closed)}`);
  }

  async function ready(session: Kenh): Promise<void> {
    await until(session, () => session.messages.some((row) => row.loai === 'SAN_SANG'));
  }

  function ofConversation(session: Kenh, conversationId: string): Record<string, unknown>[] {
    return session.messages.filter((row) => row.cuocTroChuyenId === conversationId);
  }

  it('bài 7 số 3: người không ở trong cuộc, kể cả quản trị và ban giám đốc, không nhận sự kiện WebSocket và không thấy cập nhật; người rời không nhận tin sau leftAt', async () => {
    const a = await staff();
    const b = await staff();
    const admin = await staff('QUAN_TRI');
    const director = await staff('BAN_GIAM_DOC');
    const group = await api(ctx.app, a).post('/lien-lac/nhom', { ten: 'Nhóm kênh', thanhVienIds: [b.id] }).expect(201);
    const id = group.body.id as string;
    const outsiderSockets = await Promise.all([connect(admin.token), connect(director.token)]);
    for (const session of outsiderSockets) {
      await ready(session);
      expect(session.messages.find((row) => row.loai === 'SAN_SANG')?.hoiLaiGiay).toBe(15);
      session.ws.send(JSON.stringify({ loai: 'MO_CUOC', cuocTroChuyenId: id }));
      await until(session, () => session.messages.some((row) => row.loai === 'LOI'));
      const denied = session.messages.find((row) => row.loai === 'LOI');
      expect(denied).toMatchObject({ ma: 403, thongBao: NOT_IN });
      session.ws.send(JSON.stringify({ loai: 'THEO_DOI', sau: '0' }));
    }
    const member = await connect(b.token);
    await ready(member);
    member.ws.send(JSON.stringify({ loai: 'THEO_DOI', sau: '0' }));
    const paths = [
      `/lien-lac/cuoc-tro-chuyen/${id}`,
      `/lien-lac/cuoc-tro-chuyen/${id}/tin`,
      `/lien-lac/cuoc-tro-chuyen/${id}/tep`,
      `/lien-lac/cuoc-tro-chuyen/${id}/cap-nhat?sauSeq=0`,
    ];
    for (const outsider of [admin, director]) {
      for (const path of paths) expect((await api(ctx.app, outsider).get(path)).status, path).toBe(403);
    }

    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'tin nội bộ' }).expect(201);
    await until(member, () => ofConversation(member, id).some((row) => row.loai === 'TIN_MOI' && (row.tin as { noiDung?: string }).noiDung === 'tin nội bộ'));
    await new Promise((resolve) => setTimeout(resolve, 250));
    for (const session of outsiderSockets) {
      expect(ofConversation(session, id)).toEqual([]);
    }
    const adminFeed = await api(ctx.app, admin).get('/lien-lac/cap-nhat?sau=0').expect(200);
    expect(adminFeed.body.hoiLaiGiay).toBe(15);
    expect(adminFeed.body.thayDoi.some((row: { cuocTroChuyenId: string }) => row.cuocTroChuyenId === id)).toBe(false);
    const directorFeed = await api(ctx.app, director).get('/lien-lac/cap-nhat').expect(200);
    expect(directorFeed.body.thayDoi.some((row: { cuocTroChuyenId: string }) => row.cuocTroChuyenId === id)).toBe(false);

    const beforeLeave = member.messages.length;
    await api(ctx.app, a).delete(`/lien-lac/cuoc-tro-chuyen/${id}/thanh-vien/${b.id}`).expect(200);
    await until(member, () => member.messages.slice(beforeLeave).some((row) => row.loai === 'THANH_VIEN' && (row.thanhVien as { daRoi?: boolean }).daRoi === true));
    await until(member, () => member.messages.slice(beforeLeave).some((row) => row.loai === 'TIN_MOI'));
    const cursor = member.messages[member.messages.length - 1]?.conTro as string;
    await new Promise((resolve) => setTimeout(resolve, 30));
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'tin sau khi rời' }).expect(201);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const afterLeave = member.messages.slice(beforeLeave);
    expect(afterLeave.some((row) => (row.tin as { noiDung?: string } | undefined)?.noiDung === 'tin sau khi rời')).toBe(false);
    const leftFeed = await api(ctx.app, b).get(`/lien-lac/cap-nhat?sau=${cursor}`).expect(200);
    expect(leftFeed.body.thayDoi.some((row: { tin?: { noiDung?: string } }) => row.tin?.noiDung === 'tin sau khi rời')).toBe(false);
    const history = await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/tin`).expect(200);
    expect(history.body.tin.map((row: { noiDung: string | null }) => row.noiDung)).not.toContain('tin sau khi rời');
  }, 30_000);

  it('tài khoản ngoài bị đóng kênh 4403 và bị chặn đường cập nhật', async () => {
    const user = await staff();
    await ctx.prisma.user.update({ where: { id: user.id }, data: { external: true } });
    const session = await connect(user.token);
    await until(session, () => session.closed?.code === 4403);
    expect(session.closed?.reason).toContain('Tài khoản ngoài');
    expect(session.messages.some((row) => row.loai === 'SAN_SANG')).toBe(false);
    await api(ctx.app, user).get('/lien-lac/cap-nhat').expect(403);
  });

  it('không có mã thì 4401; mã hỏng thì 4401; mã trên query thì vào được; không có quyền thì 4403', async () => {
    const missing = await connect();
    await until(missing, () => missing.closed?.code === 4401);
    const bad = await connect('khong-phai-ma');
    await until(bad, () => bad.closed?.code === 4401);
    const none = await createUser(ctx.prisma, []);
    const blocked = await connect(none.token);
    await until(blocked, () => blocked.closed?.code === 4403);
    expect(blocked.closed?.reason).toContain('không có quyền');
    const user = await staff();
    const query = await connect(user.token, true);
    await ready(query);
    query.ws.send(JSON.stringify({ loai: 'MO_CUOC', cuocTroChuyenId: 'khong-phai-ma' }));
    await until(query, () => query.messages.some((row) => row.loai === 'LOI' && row.ma === 400));
    await api(ctx.app, user).get('/lien-lac/cap-nhat?sau=abc').expect(400);
    await api(ctx.app, user).get('/lien-lac/cap-nhat?sau=-1').expect(400);
    const empty = await api(ctx.app, user).get('/lien-lac/cap-nhat').expect(200);
    expect(empty.body.hoiLaiGiay).toBe(15);
    expect(empty.body.conTro).toBe('0');
  });

  it('mất kênh không bỏ sót: hỏi theo con trỏ trước, khoảng trống được phát lại, tin sau đó tới một lần', async () => {
    const a = await staff();
    const b = await staff();
    const opened = await api(ctx.app, a).post('/lien-lac/mot-mot', { nguoiId: b.id }).expect(200);
    const id = opened.body.id as string;
    const before = await api(ctx.app, b).get('/lien-lac/cap-nhat?sau=0').expect(200);
    const cursor = before.body.conTro as string;
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'khi mất kênh' }).expect(201);
    const page = await api(ctx.app, b).get(`/lien-lac/cap-nhat?sau=${cursor}`).expect(200);
    const fresh = page.body.thayDoi.filter((row: { loai: string }) => row.loai === 'TIN_MOI');
    expect(fresh).toHaveLength(1);
    expect(fresh[0].tin.noiDung).toBe('khi mất kênh');
    expect(fresh[0].cuocTroChuyenId).toBe(id);
    const cursor1 = page.body.conTro as string;
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'trong khoảng trống' }).expect(201);
    const session = await connect(b.token);
    await ready(session);
    session.ws.send(JSON.stringify({ loai: 'THEO_DOI', sau: cursor1 }));
    await until(session, () => session.messages.some((row) => (row.tin as { noiDung?: string } | undefined)?.noiDung === 'trong khoảng trống'));
    expect(session.messages.some((row) => (row.tin as { noiDung?: string } | undefined)?.noiDung === 'khi mất kênh')).toBe(false);
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'trực tiếp' }).expect(201);
    await until(session, () => session.messages.some((row) => (row.tin as { noiDung?: string } | undefined)?.noiDung === 'trực tiếp'));
    const bodies = session.messages.map((row) => (row.tin as { noiDung?: string } | undefined)?.noiDung).filter(Boolean);
    expect(bodies.filter((text) => text === 'trong khoảng trống')).toHaveLength(1);
    expect(bodies.filter((text) => text === 'trực tiếp')).toHaveLength(1);
    expect(bodies).not.toContain('khi mất kênh');
  }, 20_000);

  it('thu hồi, đã xem và thêm thành viên thành sự kiện; gửi lại cùng mã tin không thêm TIN_MOI', async () => {
    const a = await staff();
    const b = await staff();
    const c = await staff();
    const group = await api(ctx.app, a).post('/lien-lac/nhom', { ten: 'Nhóm sự kiện', thanhVienIds: [b.id] }).expect(201);
    const id = group.body.id as string;
    const mark = await api(ctx.app, b).get('/lien-lac/cap-nhat').expect(200);
    const session = await connect(b.token);
    await ready(session);
    session.ws.send(JSON.stringify({ loai: 'THEO_DOI', sau: mark.body.conTro }));
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/thanh-vien`, { nguoiIds: [c.id] }).expect(201);
    await until(session, () => session.messages.some((row) => row.loai === 'THANH_VIEN' && (row.thanhVien as { nguoiId?: string }).nguoiId === c.id && (row.thanhVien as { daRoi?: boolean }).daRoi === false));
    const clientMessageId = randomUUID();
    const sent = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId, noiDung: 'để thu hồi' }).expect(201);
    await until(session, () => session.messages.some((row) => row.loai === 'TIN_MOI' && (row.tin as { id?: string }).id === sent.body.id));
    const tinCount = () => ctx.prisma.chatRealtimeEvent.count({
      where: { kind: 'TIN_MOI', payload: { path: ['tinId'], equals: sent.body.id } },
    });
    expect(await tinCount()).toBe(1);
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId, noiDung: 'để thu hồi' }).expect(201);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await tinCount()).toBe(1);
    expect(session.messages.filter((row) => row.loai === 'TIN_MOI' && (row.tin as { id?: string }).id === sent.body.id)).toHaveLength(1);
    const watcher = await connect(a.token);
    await ready(watcher);
    const seenMark = await api(ctx.app, a).get('/lien-lac/cap-nhat').expect(200);
    watcher.ws.send(JSON.stringify({ loai: 'THEO_DOI', sau: seenMark.body.conTro }));
    await api(ctx.app, b).post(`/lien-lac/cuoc-tro-chuyen/${id}/da-doc`, { seq: sent.body.seq }).expect(200);
    await until(watcher, () => watcher.messages.some((row) => row.loai === 'DA_XEM' && (row.daXem as { nguoiId?: string }).nguoiId === b.id));
    const seen = watcher.messages.find((row) => row.loai === 'DA_XEM' && (row.daXem as { nguoiId?: string }).nguoiId === b.id);
    expect((seen?.daXem as { docDen: number }).docDen).toBe(sent.body.seq);
    expect(typeof (seen?.daXem as { hoTen: string }).hoTen).toBe('string');
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin/${sent.body.id}/thu-hoi`).expect(200);
    await until(session, () => session.messages.some((row) => row.loai === 'THU_HOI' && (row.tin as { id?: string }).id === sent.body.id && (row.tin as { daThuHoi?: boolean }).daThuHoi === true));
  }, 20_000);

  it('cuộc gọi và ghi âm: thành viên nhận, người ngoài không nhận', async () => {
    const a = await staff();
    const b = await staff();
    const admin = await staff('QUAN_TRI');
    const opened = await api(ctx.app, a).post('/lien-lac/mot-mot', { nguoiId: b.id }).expect(200);
    const id = opened.body.id as string;
    const member = await connect(b.token);
    const outsider = await connect(admin.token);
    await ready(member);
    await ready(outsider);
    member.ws.send(JSON.stringify({ loai: 'THEO_DOI', sau: '0' }));
    outsider.ws.send(JSON.stringify({ loai: 'THEO_DOI', sau: '0' }));
    await until(member, () => member.messages.some((row) => row.cuocTroChuyenId === id));
    const phienId = randomUUID();
    const at = new Date();
    await ctx.prisma.$transaction(async (tx) => {
      await ghiSuKienCuocGoi(tx, { kind: 'CUOC_GOI_DEN', conversationId: id, userId: a.id, phienId, trangThai: 'DOI', at });
      await ghiSuKienCuocGoi(tx, { kind: 'GHI_AM_BAT_DAU', conversationId: id, userId: a.id, phienId, bat: true, at });
    });
    phatSuKienLienLac(ctx.prisma);
    await until(member, () => ofConversation(member, id).some((row) => row.loai === 'CUOC_GOI_DEN' && (row.cuocGoi as { phienId?: string }).phienId === phienId));
    await until(member, () => ofConversation(member, id).some((row) => row.loai === 'GHI_AM_BAT_DAU' && (row.ghiAm as { bat?: boolean }).bat === true));
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(ofConversation(outsider, id)).toEqual([]);
    const hidden = await api(ctx.app, admin).get('/lien-lac/cap-nhat?sau=0').expect(200);
    expect(hidden.body.thayDoi.some((row: { cuocTroChuyenId: string }) => row.cuocTroChuyenId === id)).toBe(false);
  }, 20_000);
});
