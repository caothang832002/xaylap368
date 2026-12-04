// M29-10 (docs/62 mục 6 số 4–6): cuộc gọi của tôi, tên trên màn hình, kiểm tra kết nối, số liệu, họp nhanh.
import { randomInt, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Prisma } from '../../app/server/src/generated/prisma/client.js';
import { LIEN_LAC_SETTING_KEY } from '../../app/server/src/chat/chat-config.js';
import { FakeCallProvider } from '../../app/server/src/chat/fake-call-provider.js';
import { LiveKitCallProvider } from '../../app/server/src/chat/livekit-call-provider.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const DOCS = 'Chưa cấu hình máy chủ gọi — xem docs/62 mục 8';

describe('M29-10: kiểm tra kết nối không mở mạng khi thiếu địa chỉ', () => {
  it('giả lập trả lời ngay; LiveKit thiếu địa chỉ hoặc khóa không gọi listRooms', async () => {
    expect(await new FakeCallProvider().ping()).toBe('on');
    expect(await new LiveKitCallProvider(null).ping()).toBe('thieu-dia-chi');
    expect(await new LiveKitCallProvider('   ').ping()).toBe('thieu-dia-chi');
    if (!process.env.LIVEKIT_API_KEY?.trim() || !process.env.LIVEKIT_API_SECRET?.trim()) {
      expect(await new LiveKitCallProvider('http://127.0.0.1:9').ping()).toBe('thieu-khoa');
    }
  });
});

describe.skipIf(!hasDatabase)('M29-10: màn gọi phía máy chủ', () => {
  let ctx: TestApp;
  let projectId: string;
  let otherProjectId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    projectId = await createProject(ctx.prisma, `CongTrinh${uniq('DA')}`);
    otherProjectId = await createProject(ctx.prisma, `CongTrinhKhac${uniq('DA')}`);
  }, 120_000);

  afterAll(async () => {
    await ctx.close();
  });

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

  it('cuộc gọi của tôi có tên, người ngoài không thấy, người từ chối không còn thấy', async () => {
    const admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const caller = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const callee = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const stranger = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProjectId }]);
    await ctx.prisma.user.update({ where: { id: caller.id }, data: { fullName: 'NguoiGoiManHinh' } });
    await ctx.prisma.user.update({ where: { id: callee.id }, data: { fullName: 'NguoiNgheManHinh' } });
    await withConfig(admin, { batNhanTin: true, batGoi: true, nhaCungCapGoi: 'GIA_LAP', diaChiMayChu: null }, async () => {
      const direct = await api(ctx.app, caller).post('/lien-lac/mot-mot', { nguoiId: callee.id }).expect(200);
      const started = await api(ctx.app, caller).post(`/lien-lac/cuoc-tro-chuyen/${direct.body.id}/goi`, { loai: 'THOAI' }).expect(200);
      expect(started.body.cheDoGiaLap).toBe(true);
      expect(started.body.tenNguoiGoi).toBe('NguoiGoiManHinh');
      expect(started.body.tenCuoc).toBe('NguoiNgheManHinh');
      expect(String(started.body.phong)).not.toContain('NguoiGoiManHinh');
      expect(String(started.body.phong)).not.toContain('NguoiNgheManHinh');
      const people = started.body.nguoi as { hoTen: string; danhTinhNhaCungCap: string }[];
      expect(people.map((row) => row.hoTen).sort()).toEqual(['NguoiGoiManHinh', 'NguoiNgheManHinh']);
      for (const person of people) expect(person.danhTinhNhaCungCap).not.toContain('Nguoi');

      const mine = await api(ctx.app, callee).get('/lien-lac/cuoc-goi-cua-toi').expect(200);
      expect((mine.body as { id: string }[]).some((row) => row.id === started.body.id)).toBe(true);
      const callerList = await api(ctx.app, caller).get('/lien-lac/cuoc-goi-cua-toi').expect(200);
      expect((callerList.body as { id: string }[]).some((row) => row.id === started.body.id)).toBe(true);
      const outside = await api(ctx.app, stranger).get('/lien-lac/cuoc-goi-cua-toi').expect(200);
      expect((outside.body as { id: string }[]).some((row) => row.id === started.body.id)).toBe(false);

      await api(ctx.app, callee).post(`/lien-lac/cuoc-goi/${started.body.id}/tu-choi`).expect(200);
      const after = await api(ctx.app, callee).get('/lien-lac/cuoc-goi-cua-toi').expect(200);
      expect((after.body as { id: string }[]).some((row) => row.id === started.body.id)).toBe(false);
    });
  }, 60_000);

  it('kiểm tra kết nối và số liệu: quản trị xem được, kỹ thuật thì không', async () => {
    const admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const staff = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    await ctx.prisma.attachment.create({
      data: {
        entityType: 'ChatMessage', entityId: randomUUID(), fileName: 'tep-gia-lap.txt', mimeType: 'text/plain', size: 123,
        sha256: randomUUID().replace(/-/g, '').padEnd(64, 'a'), storageKey: uniq('khoa'),
      },
    });
    expect((await api(ctx.app, staff).get('/lien-lac/so-lieu')).status).toBe(403);
    expect((await api(ctx.app, staff).post('/lien-lac/cau-hinh/kiem-tra-ket-noi')).status).toBe(403);

    const stats = await api(ctx.app, admin).get('/lien-lac/so-lieu').expect(200);
    expect(stats.body.soCuocTroChuyen).toEqual(expect.any(Number));
    expect(stats.body.soTin).toEqual(expect.any(Number));
    expect(stats.body.soCuocGoi).toEqual(expect.any(Number));
    expect(stats.body.dungLuongTep).toEqual(expect.any(Number));
    expect(stats.body.dungLuongTep).toBeGreaterThanOrEqual(123);
    expect(stats.body).not.toHaveProperty('noiDung');

    await withConfig(admin, { batGoi: false, nhaCungCapGoi: 'TAT' }, async () => {
      const off = await api(ctx.app, admin).post('/lien-lac/cau-hinh/kiem-tra-ket-noi').expect(200);
      expect(off.body).toEqual({ ketNoi: false, thongDiep: DOCS });
    });
    await withConfig(admin, { batGoi: true, nhaCungCapGoi: 'GIA_LAP', diaChiMayChu: null }, async () => {
      const simulated = await api(ctx.app, admin).post('/lien-lac/cau-hinh/kiem-tra-ket-noi').expect(200);
      expect(simulated.body).toEqual({ ketNoi: true, thongDiep: 'Chế độ giả lập — không nối ra ngoài.' });
    });
    await withConfig(admin, { batGoi: true, nhaCungCapGoi: 'LIVEKIT_TU_DAT', diaChiMayChu: null }, async () => {
      const missing = await api(ctx.app, admin).post('/lien-lac/cau-hinh/kiem-tra-ket-noi').expect(200);
      expect(missing.body).toEqual({ ketNoi: false, thongDiep: 'Chưa có địa chỉ máy chủ gọi.' });
    });
  }, 60_000);

  it('họp nhanh từ tồn tại mời người lập và từ chối người không xem được', async () => {
    const admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const caller = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const author = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const stranger = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProjectId }]);
    await ctx.prisma.user.update({ where: { id: author.id }, data: { fullName: 'NguoiLapTonTai' } });
    const issue = await ctx.prisma.siteIssue.create({
      data: {
        projectId, seq: randomInt(1_000_000_000, 2_000_000_000), number: uniq('TT'), kind: 'CHAT_LUONG', severity: 'NHE',
        title: 'TonTaiHopNhanh', location: 'Tru T1', responsibleName: 'To gia lap', dueDate: new Date('2026-12-20T00:00:00.000Z'),
        createdById: author.id,
      },
    });
    await withConfig(admin, { batNhanTin: true, batGoi: true, nhaCungCapGoi: 'GIA_LAP', diaChiMayChu: null }, async () => {
      const rejected = await api(ctx.app, caller).post('/lien-lac/hop-nhanh', { loai: 'TON_TAI', ma: issue.id, thanhVienIds: [stranger.id] });
      expect(rejected.status).toBe(400);
      const started = await api(ctx.app, caller).post('/lien-lac/hop-nhanh', { loai: 'TON_TAI', ma: issue.id, loaiGoi: 'THOAI' }).expect(200);
      const ids = (started.body.nguoi as { id: string; hoTen: string }[]).map((row) => row.id);
      expect(ids).toContain(author.id);
      expect(ids).not.toContain(stranger.id);
      expect((started.body.nguoi as { hoTen: string }[]).some((row) => row.hoTen === 'NguoiLapTonTai')).toBe(true);
      expect(String(started.body.phong)).not.toContain('TonTaiHopNhanh');
      await api(ctx.app, caller).post(`/lien-lac/cuoc-goi/${started.body.id}/ket-thuc`).expect(200);
    });
  }, 60_000);
});
