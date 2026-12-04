// M29-9 (docs/62 mục 3.4, 4.7, 4.8, 8; kiểm thử 7 số 11, 12, 13): cuộc gọi phía máy chủ và cờ tài khoản ngoài.
import { randomInt, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import WebSocket, { type RawData } from 'ws';
import { Prisma } from '../../app/server/src/generated/prisma/client.js';
import { LIEN_LAC_SETTING_KEY } from '../../app/server/src/chat/chat-config.js';
import { FakeCallProvider } from '../../app/server/src/chat/fake-call-provider.js';
import { missedRing, readJoinToken, sanitizeProviderName, signFakeWebhook, signJoinToken } from '../../app/server/src/chat/call-rules.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const NGOAI = 'Tài khoản ngoài không được dùng chức năng này.';
const WARNING = 'Cuộc gọi đang đi qua máy chủ của nhà cung cấp bên ngoài';

function leaks(value: string, labels: string[]): boolean {
  const hay = value.toLowerCase();
  return labels.some((label) => label.trim().length >= 3 && hay.includes(label.trim().toLowerCase()));
}

describe('M29-9: quy tắc cuộc gọi', () => {
  it('mã vào phòng hết hạn thì không đọc được; tên phòng có tên cấm thì bị đổi', () => {
    const issued = signJoinToken({ phienId: 'phien', danhTinh: 'nd-1', phong: 'phong-1' }, 60, 1_000_000);
    expect(readJoinToken(issued.token, 1_000_000)).toMatchObject({ phienId: 'phien', danhTinh: 'nd-1', phong: 'phong-1' });
    expect(readJoinToken(issued.token, issued.hetHanLuc.getTime() - 1)?.phienId).toBe('phien');
    expect(readJoinToken(issued.token, issued.hetHanLuc.getTime())).toBeNull();
    expect(readJoinToken(`${issued.token}x`, 1_000_000)).toBeNull();
    expect(sanitizeProviderName('phong-on', ['CongTrinhAlpha'])).toBe('phong-on');
    expect(leaks(sanitizeProviderName('phong-CongTrinhAlpha', ['CongTrinhAlpha']), ['CongTrinhAlpha'])).toBe(false);
    expect(sanitizeProviderName('ab', ['ab'])).toBe('ab');
  });

  it('chuông 45 giây chưa ai nghe là cuộc nhỡ; chữ ký giả lập và mã ghi âm không cần mạng', async () => {
    const started = new Date(0);
    expect(missedRing({ status: 'DANG_GOI_CHUONG', startedAt: started, now: new Date(45_000), someoneElseJoined: false })).toBe(true);
    expect(missedRing({ status: 'DANG_GOI_CHUONG', startedAt: started, now: new Date(44_999), someoneElseJoined: false })).toBe(false);
    expect(missedRing({ status: 'DANG_DIEN_RA', startedAt: started, now: new Date(90_000), someoneElseJoined: false })).toBe(false);
    expect(missedRing({ status: 'DANG_GOI_CHUONG', startedAt: started, now: new Date(90_000), someoneElseJoined: true })).toBe(false);
    const provider = new FakeCallProvider();
    const recording = await provider.startRecording('phong-1');
    expect(recording.ma.startsWith('ghi-')).toBe(true);
    const raw = Buffer.from('{"suKien":"ket_thuc_phong","phong":"phong-1"}');
    expect(await provider.verifyWebhook(raw, signFakeWebhook(raw))).toBe(true);
    expect(await provider.verifyWebhook(raw, 'sai')).toBe(false);
  });
});

describe.skipIf(!hasDatabase)('M29-9: gọi và tài khoản ngoài', () => {
  let ctx: TestApp;
  let projectId: string;
  let projectName: string;
  let otherProjectId: string;
  let port: number;
  const sockets: WebSocket[] = [];

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.listen(0, '127.0.0.1');
    const address = ctx.app.getHttpServer().address();
    if (!address || typeof address === 'string') throw new Error('Không lấy được cổng HTTP.');
    port = address.port;
    projectName = `CongTrinh${uniq('DA')}`;
    projectId = await createProject(ctx.prisma, projectName);
    otherProjectId = await createProject(ctx.prisma, `CongTrinhKhac${uniq('DA')}`);
  }, 120_000);

  afterEach(() => {
    for (const ws of sockets) {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.close();
    }
    sockets.length = 0;
  });

  afterAll(async () => {
    await ctx.close();
  });

  function connect(token: string): Promise<{ ws: WebSocket; closed: { code: number; reason: string } | null; messages: Record<string, unknown>[] }> {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/lien-lac/kenh`, { headers: { Authorization: `Bearer ${token}` } });
    sockets.push(ws);
    const session = { ws, closed: null as { code: number; reason: string } | null, messages: [] as Record<string, unknown>[] };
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

  async function until(pred: () => boolean): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < 4_000) {
      if (pred()) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('hết giờ chờ kênh');
  }

  async function withConfig(admin: TestUser, patch: Record<string, unknown>, run: () => Promise<void>): Promise<void> {
    const previous = await ctx.prisma.appSetting.findUnique({ where: { key: LIEN_LAC_SETTING_KEY } });
    try {
      const saved = await api(ctx.app, admin).put('/lien-lac/cau-hinh', patch);
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      await run();
    } finally {
      if (!previous) await ctx.prisma.appSetting.deleteMany({ where: { key: LIEN_LAC_SETTING_KEY } });
      else await ctx.prisma.appSetting.update({ where: { key: LIEN_LAC_SETTING_KEY }, data: { value: previous.value as Prisma.InputJsonValue } });
    }
  }

  async function staff(): Promise<TestUser> {
    const user = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    await ctx.prisma.user.update({ where: { id: user.id }, data: { fullName: 'KyThuatNoiBo' } });
    return user;
  }

  async function outsider(): Promise<TestUser> {
    const user = await createUser(ctx.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    await ctx.prisma.user.update({ where: { id: user.id }, data: { external: true, fullName: 'GiamSatNgoai' } });
    return user;
  }

  it('bài 7 số 11: cờ tắt thì chặn hết; bật thì chỉ cuộc được mời của đúng dự án', async () => {
    const admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const internal = await staff();
    const guest = await outsider();
    const blocked = [
      api(ctx.app, guest).get('/lien-lac/cuoc-tro-chuyen'),
      api(ctx.app, guest).get('/lien-lac/cap-nhat'),
      api(ctx.app, guest).get('/lien-lac/danh-ba'),
      api(ctx.app, guest).get('/lien-lac/cau-hinh'),
      api(ctx.app, guest).post('/lien-lac/mot-mot', { nguoiId: internal.id }),
      api(ctx.app, guest).get(`/lien-lac/cuoc-tro-chuyen/${randomUUID()}/tin`),
    ];
    for (const pending of blocked) expect((await pending).status).toBe(403);
    const channel = await connect(guest.token);
    await until(() => channel.closed?.code === 4403);
    expect(channel.closed?.reason).toContain('Tài khoản ngoài');
    expect(channel.messages.some((row) => row.loai === 'SAN_SANG')).toBe(false);

    const draft = await api(ctx.app, internal).post('/lien-lac/nhom', { ten: 'NhomChoNguoiNgoai', duAnId: projectId }).expect(201);
    const groupId = draft.body.id as string;
    await api(ctx.app, internal).post(`/lien-lac/cuoc-tro-chuyen/${groupId}/thanh-vien`, { nguoiIds: [guest.id] }).expect(400);

    await api(ctx.app, internal).put(`/du-an/${projectId}/tai-khoan-ngoai/lien-lac`, { nhanTin: true, nhanTinRieng: false, goi: false }).expect(403);
    const flags = await api(ctx.app, admin).put(`/du-an/${projectId}/tai-khoan-ngoai/lien-lac`, { nhanTin: true, nhanTinRieng: false, goi: false }).expect(200);
    expect(flags.body).toEqual({ nhanTin: true, nhanTinRieng: false, goi: false });
    const log = await ctx.prisma.accessLog.findFirst({ where: { userId: admin.id, kind: 'DOI_QUYEN' }, orderBy: { at: 'desc' } });
    expect((log?.detail as { thaoTac?: string } | null)?.thaoTac).toBe('SUA_LIEN_LAC_TAI_KHOAN_NGOAI');

    const added = await api(ctx.app, internal).post(`/lien-lac/cuoc-tro-chuyen/${groupId}/thanh-vien`, { nguoiIds: [guest.id] }).expect(201);
    expect(added.body.coNguoiNgoai).toBe(true);
    const hidden = await ctx.prisma.chatConversation.create({
      data: {
        kind: 'DU_AN', name: 'NhomTuGom', projectId, allowExternal: true, createdById: internal.id,
        members: { create: [
          { userId: internal.id, role: 'QUAN_TRI_NHOM', source: 'TU_GOM' },
          { userId: guest.id, role: 'THANH_VIEN', source: 'TU_GOM' },
        ] },
      },
    });
    const other = await ctx.prisma.chatConversation.create({
      data: {
        kind: 'NHOM', name: 'NhomDuAnKhac', projectId: otherProjectId, allowExternal: true, createdById: internal.id,
        members: { create: [
          { userId: internal.id, role: 'QUAN_TRI_NHOM', source: 'TU_THEM' },
          { userId: guest.id, role: 'THANH_VIEN', source: 'TU_THEM' },
        ] },
      },
    });
    const list = await api(ctx.app, guest).get('/lien-lac/cuoc-tro-chuyen').expect(200);
    const ids = (list.body.cuoc as { id: string }[]).map((row) => row.id);
    expect(ids).toContain(groupId);
    expect(ids).not.toContain(hidden.id);
    expect(ids).not.toContain(other.id);
    expect(list.body.cuoc.find((row: { id: string }) => row.id === groupId).coNguoiNgoai).toBe(true);
    await api(ctx.app, guest).get(`/lien-lac/cuoc-tro-chuyen/${groupId}/tin`).expect(200);
    await api(ctx.app, guest).post(`/lien-lac/cuoc-tro-chuyen/${groupId}/tin`, { clientMessageId: randomUUID(), noiDung: 'tin tu ngoai' }).expect(201);
    await api(ctx.app, guest).get(`/lien-lac/cuoc-tro-chuyen/${hidden.id}`).expect(403);
    await api(ctx.app, guest).get(`/lien-lac/cuoc-tro-chuyen/${other.id}`).expect(403);
    const directory = await api(ctx.app, guest).get('/lien-lac/danh-ba').expect(403);
    expect(JSON.stringify(directory.body)).toMatch(/danh bạ/);
    await api(ctx.app, guest).get('/lien-lac/cau-hinh').expect(403);
    await api(ctx.app, guest).get('/lien-lac/dang-ky-day').expect(403);
    await api(ctx.app, guest).get(`/lien-lac/cuoc-tro-chuyen/${groupId}/can-cu/doi-tuong`).expect(403);
    await api(ctx.app, guest).post('/lien-lac/nhom', { ten: 'NhomNgoaiTuTao' }).expect(403);
    await api(ctx.app, guest).post('/lien-lac/mot-mot', { nguoiId: internal.id }).expect(403);
    await api(ctx.app, internal).post('/lien-lac/mot-mot', { nguoiId: guest.id }).expect(400);
    const otherGroup = await api(ctx.app, internal).post('/lien-lac/nhom', { ten: 'NhomKhongCungDuAn', duAnId: otherProjectId }).expect(201);
    await api(ctx.app, internal).post(`/lien-lac/cuoc-tro-chuyen/${otherGroup.body.id}/thanh-vien`, { nguoiIds: [guest.id] }).expect(400);

    const opened = await connect(guest.token);
    await until(() => opened.messages.some((row) => row.loai === 'SAN_SANG'));
    expect(opened.closed).toBeNull();

    await api(ctx.app, admin).put(`/du-an/${projectId}/tai-khoan-ngoai/lien-lac`, { nhanTin: true, nhanTinRieng: true, goi: false }).expect(200);
    const direct = await api(ctx.app, guest).post('/lien-lac/mot-mot', { nguoiId: internal.id }).expect(200);
    expect(direct.body.loai).toBe('MOT_MOT');
    await api(ctx.app, guest).post('/lien-lac/hop-nhanh', { loai: 'CONG_VIEC', ma: randomUUID() }).expect(403);

    await withConfig(admin, { batGoi: true, nhaCungCapGoi: 'GIA_LAP', diaChiMayChu: null, thoiHanMaVaoPhongPhut: 2 }, async () => {
      const denied = await api(ctx.app, guest).post(`/lien-lac/cuoc-tro-chuyen/${groupId}/goi`, { loai: 'THOAI' });
      expect(denied.status).toBe(403);
      expect(JSON.stringify(denied.body)).not.toMatch(/chưa cấu hình máy chủ gọi/i);
      await api(ctx.app, admin).put(`/du-an/${projectId}/tai-khoan-ngoai/lien-lac`, { nhanTin: true, nhanTinRieng: true, goi: true }).expect(200);
      const started = await api(ctx.app, guest).post(`/lien-lac/cuoc-tro-chuyen/${groupId}/goi`, { loai: 'THOAI' }).expect(200);
      expect(started.body.trangThai).toBe('DANG_GOI_CHUONG');
      expect(started.body.cheDoGiaLap).toBe(true);
      expect(leaks(started.body.phong as string, [projectName, 'GiamSatNgoai', 'KyThuatNoiBo'])).toBe(false);
      await api(ctx.app, guest).post(`/lien-lac/cuoc-goi/${started.body.id}/ket-thuc`).expect(200);
    });
  }, 60_000);

  it('bài 7 số 12: giả lập — tắt gọi, cuộc nhỡ, vào ra, mã vào phòng, webhook, từ chối', async () => {
    const admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const a = await staff();
    const b = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    await ctx.prisma.user.update({ where: { id: b.id }, data: { fullName: 'KyThuatThuHai' } });
    const direct = await api(ctx.app, a).post('/lien-lac/mot-mot', { nguoiId: b.id }).expect(200);
    const directId = direct.body.id as string;
    const group = await api(ctx.app, a).post('/lien-lac/nhom', { ten: 'NhomGoiGiaLap', duAnId: projectId, thanhVienIds: [b.id] }).expect(201);
    const groupId = group.body.id as string;

    await withConfig(admin, { batGoi: false, nhaCungCapGoi: 'TAT', diaChiMayChu: null }, async () => {
      const off = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${directId}/goi`, { loai: 'THOAI' });
      expect(off.status).toBe(400);
      expect(JSON.stringify(off.body)).toMatch(/chưa cấu hình máy chủ gọi/i);
    });

    await withConfig(admin, { batGoi: true, nhaCungCapGoi: 'GIA_LAP', diaChiMayChu: null, thoiHanMaVaoPhongPhut: 2 }, async () => {
      const ringing = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${directId}/goi`, { loai: 'THOAI' }).expect(200);
      expect(ringing.body.trangThai).toBe('DANG_GOI_CHUONG');
      await ctx.prisma.callSession.update({ where: { id: ringing.body.id }, data: { startedAt: new Date(Date.now() - 50_000) } });
      const missed = await api(ctx.app, a).get(`/lien-lac/cuoc-goi/${ringing.body.id}`).expect(200);
      expect(missed.body.trangThai).toBe('NHO');
      const again = await api(ctx.app, a).get(`/lien-lac/cuoc-goi/${ringing.body.id}`).expect(200);
      expect(again.body.trangThai).toBe('NHO');
      const tin = await api(ctx.app, a).get(`/lien-lac/cuoc-tro-chuyen/${directId}/tin`).expect(200);
      const missedRows = (tin.body.tin as { noiDung: string | null; loai: string }[]).filter((row) => row.noiDung === 'Cuộc gọi nhỡ');
      expect(missedRows).toHaveLength(1);
      expect(missedRows[0]?.loai).toBe('HE_THONG');

      const declined = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${directId}/goi`, { loai: 'VIDEO' }).expect(200);
      const refused = await api(ctx.app, b).post(`/lien-lac/cuoc-goi/${declined.body.id}/tu-choi`).expect(200);
      expect(refused.body.trangThai).toBe('TU_CHOI');
      const afterDecline = await api(ctx.app, a).get(`/lien-lac/cuoc-tro-chuyen/${directId}/tin`).expect(200);
      expect((afterDecline.body.tin as { noiDung: string | null }[]).filter((row) => row.noiDung === 'Cuộc gọi nhỡ')).toHaveLength(1);

      const call = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${groupId}/goi`, { loai: 'THOAI' }).expect(200);
      const sessionId = call.body.id as string;
      const joined = await api(ctx.app, b).post(`/lien-lac/cuoc-goi/${sessionId}/vao`).expect(200);
      expect(joined.body.trangThai).toBe('DANG_DIEN_RA');
      const left = await api(ctx.app, b).post(`/lien-lac/cuoc-goi/${sessionId}/roi`).expect(200);
      expect(left.body.trangThai).toBe('DANG_DIEN_RA');
      await api(ctx.app, b).post(`/lien-lac/cuoc-goi/${sessionId}/vao`).expect(200);
      const visits = await ctx.prisma.callParticipant.findMany({ where: { sessionId, userId: b.id } });
      expect(visits.length).toBe(2);
      expect(visits.filter((row) => row.leftAt).length).toBe(1);

      const token = await api(ctx.app, b).post(`/lien-lac/cuoc-goi/${sessionId}/ma-vao-phong`).expect(200);
      const exp = new Date(token.body.hetHanLuc as string).getTime();
      expect(Math.abs(exp - Date.now() - 2 * 60_000)).toBeLessThan(5_000);
      expect(readJoinToken(token.body.maVaoPhong as string, Date.now())?.phienId).toBe(sessionId);
      expect(leaks(token.body.danhTinhNhaCungCap as string, ['KyThuatNoiBo', 'KyThuatThuHai', projectName, 'NhomGoiGiaLap'])).toBe(false);

      const raw = JSON.stringify({ suKien: 'ket_thuc_phong', phong: call.body.phong });
      const bad = await request(ctx.app.getHttpServer())
        .post('/api/lien-lac/goi/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Goi-Chu-Ky', 'sai-chu-ky')
        .send(raw);
      expect(bad.status).toBe(401);
      expect(JSON.stringify(bad.body)).toMatch(/Chữ ký cuộc gọi không hợp lệ/);
      expect(await ctx.prisma.callProviderEvent.count({ where: { sessionId } })).toBe(0);
      const unchanged = await api(ctx.app, a).get(`/lien-lac/cuoc-goi/${sessionId}`).expect(200);
      expect(unchanged.body.trangThai).toBe('DANG_DIEN_RA');

      const ghost = `phong-khong-${randomUUID()}`;
      const ghostBody = JSON.stringify({ suKien: 'ket_thuc_phong', phong: ghost });
      const ignored = await request(ctx.app.getHttpServer())
        .post('/api/lien-lac/goi/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Goi-Chu-Ky', signFakeWebhook(ghostBody))
        .send(ghostBody);
      expect(ignored.status).toBe(200);
      expect(ignored.body).toEqual({ nhan: true });
      expect(await ctx.prisma.callProviderEvent.count({ where: { sessionId } })).toBe(0);

      const ok = await request(ctx.app.getHttpServer())
        .post('/api/lien-lac/goi/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Goi-Chu-Ky', signFakeWebhook(raw))
        .send(raw);
      expect(ok.status).toBe(200);
      expect(ok.body).toEqual({ nhan: true });
      const ended = await api(ctx.app, a).get(`/lien-lac/cuoc-goi/${sessionId}`).expect(200);
      expect(ended.body.trangThai).toBe('DA_KET_THUC');
      const events = await ctx.prisma.callProviderEvent.findMany({ where: { sessionId } });
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ kind: 'ket_thuc_phong', signatureValid: true });
    });
  }, 60_000);

  it('bài 7 số 13: máy chủ gọi bên ngoài cần văn bản và không gửi tên', async () => {
    const admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const a = await staff();
    const b = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    await ctx.prisma.user.update({ where: { id: b.id }, data: { fullName: 'KyThuatThuHai' } });
    const direct = await api(ctx.app, a).post('/lien-lac/mot-mot', { nguoiId: b.id }).expect(200);
    const labels = [projectName, 'KyThuatNoiBo', 'KyThuatThuHai'];

    await withConfig(admin, { batGoi: false, nhaCungCapGoi: 'TAT', diaChiMayChu: null }, async () => {
      const denied = await api(ctx.app, admin).put('/lien-lac/cau-hinh', { nhaCungCapGoi: 'LIVEKIT_CLOUD' });
      expect(denied.status).toBe(400);
      expect(JSON.stringify(denied.body)).toMatch(/văn bản đồng ý/);
      const still = await api(ctx.app, admin).get('/lien-lac/cau-hinh').expect(200);
      expect(still.body.nhaCungCapGoi).toBe('TAT');
    });

    await withConfig(admin, {
      batGoi: true,
      nhaCungCapGoi: 'LIVEKIT_CLOUD',
      diaChiMayChu: null,
      vanBanDongY: { so: '02/QD-GL', ngay: '2026-12-02', nguoiKy: 'Giam doc gia lap' },
    }, async () => {
      const started = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${direct.body.id}/goi`, { loai: 'THOAI' }).expect(200);
      expect(started.body.nhaCungCap).toBe('LIVEKIT_CLOUD');
      expect(started.body.canhBaoNhaCungCapNgoai).toBe(true);
      expect(started.body.canhBao).toBe(WARNING);
      expect(leaks(started.body.phong as string, labels)).toBe(false);
      for (const person of started.body.nguoi as { danhTinhNhaCungCap: string }[]) {
        expect(leaks(person.danhTinhNhaCungCap, labels)).toBe(false);
      }
      const token = await api(ctx.app, a).post(`/lien-lac/cuoc-goi/${started.body.id}/ma-vao-phong`);
      if (!process.env.LIVEKIT_API_KEY || !process.env.LIVEKIT_API_SECRET) {
        expect(token.status).toBe(400);
        expect(JSON.stringify(token.body)).toMatch(/khóa máy chủ gọi/);
      } else {
        expect(token.status).toBe(200);
        expect(leaks(String(token.body.maVaoPhong), labels)).toBe(false);
        expect(leaks(String(token.body.danhTinhNhaCungCap), labels)).toBe(false);
      }
      await api(ctx.app, a).post(`/lien-lac/cuoc-goi/${started.body.id}/ket-thuc`).expect(200);
    });
  }, 60_000);

  it('họp nhanh từ việc ghi một dòng thời gian và không ghi tên vào phòng', async () => {
    const admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const caller = await staff();
    const mate = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    await ctx.prisma.user.update({ where: { id: mate.id }, data: { fullName: 'NguoiThucHien' } });
    const task = await ctx.prisma.workTask.create({
      data: {
        seq: randomInt(1_000_000_000, 2_000_000_000),
        number: uniq('CV'),
        title: 'ViecHopNhanhGiaLap',
        assignerId: caller.id,
        assigneeId: mate.id,
        projectId,
        originalDueAt: new Date('2026-12-20T00:00:00.000Z'),
        effectiveDueAt: new Date('2026-12-20T00:00:00.000Z'),
        needsResultApproval: false,
        status: 'DANG_LAM',
      },
    });
    await withConfig(admin, { batGoi: true, nhaCungCapGoi: 'GIA_LAP', diaChiMayChu: null }, async () => {
      const started = await api(ctx.app, caller).post('/lien-lac/hop-nhanh', { loai: 'CONG_VIEC', ma: task.id, loaiGoi: 'THOAI' }).expect(200);
      expect(started.body.trangThai).toBe('DANG_GOI_CHUONG');
      expect(leaks(started.body.phong as string, [projectName, 'ViecHopNhanhGiaLap', 'KyThuatNoiBo', 'NguoiThucHien'])).toBe(false);
      const ended = await api(ctx.app, caller).post(`/lien-lac/cuoc-goi/${started.body.id}/ket-thuc`).expect(200);
      expect(ended.body.trangThai).toBe('DA_KET_THUC');
      const events = await ctx.prisma.workTaskEvent.findMany({ where: { taskId: task.id } });
      expect(events.some((row) => row.kind === 'BINH_LUAN' && row.content?.startsWith('Họp nhanh'))).toBe(true);
    });
  }, 60_000);
});
