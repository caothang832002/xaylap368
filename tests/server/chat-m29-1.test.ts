// M29-1 (docs/62 mục 7, bài 1, 3, 6, 7, 8): nhắn tin — không nhân đôi, quyền đọc, thu hồi, đã xem, nhắc tên.
// WebSocket và đường dẫn cập nhật toàn cục là việc M29-4. Bài 3 kiểm các đường dẫn HTTP đọc tin, tệp, cập nhật.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { issueToken } from '../../app/server/src/auth/token.js';
import { LIEN_LAC_SETTING_KEY, applyLienLacPatch, defaultGroupRoles, lienLacConfigFrom } from '../../app/server/src/chat/chat-config.js';
import { directKey, recallAllowed, shouldPush } from '../../app/server/src/chat/chat-rules.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const NOT_IN = 'Bạn không ở trong cuộc trò chuyện này.';
const RECALLED = 'Tin nhắn đã được thu hồi';

describe('M29-1: quy tắc thuần và cấu hình', () => {
  it('khóa 1–1 không phụ thuộc thứ tự hai người', () => {
    expect(directKey('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')).toBe(directKey('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'));
  });

  it('thu hồi đúng hạn thì được, quá một mili giây thì không; tin hệ thống và tin đã gắn căn cứ thì không', () => {
    const created = new Date('2026-06-01T00:00:00.000Z');
    const fact = { kind: 'VAN_BAN', senderId: 'a', createdAt: created, recalledAt: null, evidenceLocked: false };
    expect(recallAllowed(fact, 'a', new Date(created.getTime() + 24 * 60 * 60 * 1000), 24).ok).toBe(true);
    expect(recallAllowed(fact, 'a', new Date(created.getTime() + 24 * 60 * 60 * 1000 + 1), 24).ok).toBe(false);
    expect(recallAllowed({ ...fact, kind: 'HE_THONG' }, 'a', created, 24).ok).toBe(false);
    expect(recallAllowed({ ...fact, evidenceLocked: true }, 'a', created, 24).ok).toBe(false);
    expect(recallAllowed(fact, 'b', created, 24).ok).toBe(false);
    expect(recallAllowed({ ...fact, recalledAt: created }, 'a', created, 24).ok).toBe(false);
  });

  it('đẩy: người gửi và mức tắt thì không; nhắc tên thì có kể cả tắt tiếng và chỉ nhắc tên', () => {
    expect(shouldPush({ isSender: true, level: 'TAT_CA', mentioned: true, muted: false })).toBe(false);
    expect(shouldPush({ isSender: false, level: 'TAT', mentioned: true, muted: false })).toBe(false);
    expect(shouldPush({ isSender: false, level: 'CHI_NHAC_TEN', mentioned: true, muted: true })).toBe(true);
    expect(shouldPush({ isSender: false, level: 'TAT_CA', mentioned: false, muted: true })).toBe(false);
    expect(shouldPush({ isSender: false, level: 'TAT_CA', mentioned: false, muted: false })).toBe(true);
    expect(shouldPush({ isSender: false, level: 'CHI_NHAC_TEN', mentioned: false, muted: false })).toBe(false);
  });

  it('cấu hình hỏng về mặc định; nhà cung cấp ngoài thiếu văn bản thì đọc thành tắt; vai trò ngoài không được gom', () => {
    const fresh = lienLacConfigFrom(null);
    expect(fresh.batNhanTin).toBe(true);
    expect(fresh.batGoi).toBe(false);
    expect(fresh.nhaCungCapGoi).toBe('TAT');
    expect(fresh.thoiHanThuHoiGio).toBe(24);
    expect(fresh.thoiHanLuu).toEqual({ motMot: null, nhom: null, duAn: null, donVi: null, doiTuong: null });
    expect(fresh.thongBaoXuLy).toContain('CHUA-DOI-CHIEU');
    expect(fresh.xemTinTruocKhiRoi).toEqual({ nhom: true, tuGom: false });
    expect(defaultGroupRoles()).not.toContain('THU_KHO');
    expect(defaultGroupRoles()).not.toContain('TU_VAN_GIAM_SAT');
    expect(defaultGroupRoles()).toContain('KY_THUAT_HIEN_TRUONG');
    expect(lienLacConfigFrom({ nhaCungCapGoi: 'LIVEKIT_CLOUD', thoiHanThuHoiGio: 'sai', nhomTuGom: { vaiTroGom: ['THAU_PHU', 'THU_KHO'] } }).nhaCungCapGoi).toBe('TAT');
    expect(lienLacConfigFrom({ nhomTuGom: { vaiTroGom: ['THAU_PHU', 'THU_KHO'] } }).nhomTuGom.vaiTroGom).toEqual(['THU_KHO']);
    expect(applyLienLacPatch(fresh, { nhaCungCapGoi: 'LIVEKIT_CLOUD' })).toEqual({ error: expect.stringContaining('văn bản đồng ý') });
    expect('error' in applyLienLacPatch(fresh, { nhomTuGom: { vaiTroGom: ['CHU_DAU_TU'] } })).toBe(true);
    const accepted = applyLienLacPatch(fresh, { nhaCungCapGoi: 'LIVEKIT_CLOUD', vanBanDongY: { so: '12/QD', ngay: '2026-12-01', nguoiKy: 'Giám đốc' }, diaChiMayChu: 'https://goi.example' });
    expect('value' in accepted && accepted.value.nhaCungCapGoi).toBe('LIVEKIT_CLOUD');
  });
});

describe.skipIf(!hasDatabase)('M29-1: API nhắn tin', () => {
  let ctx: TestApp;
  let projectId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    projectId = await createProject(ctx.prisma, 'Dự án nhắn tin');
  }, 60_000);

  afterAll(async () => {
    await ctx.prisma.appSetting.deleteMany({ where: { key: LIEN_LAC_SETTING_KEY } });
    await ctx.close();
  });

  async function staff(role: 'KY_THUAT_HIEN_TRUONG' | 'QUAN_TRI' | 'BAN_GIAM_DOC' | 'GIAM_DOC_DU_AN' = 'KY_THUAT_HIEN_TRUONG'): Promise<TestUser> {
    const company = role === 'QUAN_TRI' || role === 'BAN_GIAM_DOC';
    return createUser(ctx.prisma, [{ role, projectId: company ? null : projectId }]);
  }

  async function restoreConfig(): Promise<void> {
    await ctx.prisma.appSetting.deleteMany({ where: { key: LIEN_LAC_SETTING_KEY } });
  }

  it('cấu hình: người thường đọc được, không sửa được; gọi ngoài cần văn bản; thông báo đã đọc giữ mốc đầu', async () => {
    const user = await staff();
    const admin = await staff('QUAN_TRI');
    const director = await staff('BAN_GIAM_DOC');
    try {
      const read = await api(ctx.app, user).get('/lien-lac/cau-hinh').expect(200);
      expect(read.body.batGoi).toBe(false);
      expect(read.body.nhaCungCapGoi).toBe('TAT');
      expect(read.body.thongBaoXuLy).toContain('CHUA-DOI-CHIEU');
      expect(read.body.nhomTuGom.vaiTroGom).not.toContain('THU_KHO');
      await api(ctx.app, user).put('/lien-lac/cau-hinh', { batNhanTin: false }).expect(403);
      await api(ctx.app, director).put('/lien-lac/cau-hinh', { batNhanTin: false }).expect(403);
      await api(ctx.app, admin).put('/lien-lac/cau-hinh', { nhaCungCapGoi: 'LIVEKIT_CLOUD' }).expect(400);
      await api(ctx.app, admin).put('/lien-lac/cau-hinh', { nhaCungCapGoi: 'LIVEKIT_CLOUD', khoaApi: 'bi-mat' }).expect(400);
      const saved = await api(ctx.app, admin).put('/lien-lac/cau-hinh', {
        nhaCungCapGoi: 'LIVEKIT_CLOUD',
        diaChiMayChu: 'https://goi.noi-bo',
        vanBanDongY: { so: '01/QD', ngay: '2026-12-01', nguoiKy: 'Giám đốc giả lập' },
      }).expect(200);
      expect(saved.body.nhaCungCapGoi).toBe('LIVEKIT_CLOUD');
      expect(saved.body.khoaApi).toBeUndefined();
      const log = await ctx.prisma.accessLog.findFirst({ where: { userId: admin.id, kind: 'DOI_QUYEN' }, orderBy: { at: 'desc' } });
      expect((log?.detail as { thaoTac?: string } | null)?.thaoTac).toBe('DOI_CAU_HINH_LIEN_LAC');
      const first = await api(ctx.app, user).get('/lien-lac/thong-bao-xu-ly').expect(200);
      expect(first.body.daDoc).toBe(false);
      expect(first.body.noiDung).toContain('CHUA-DOI-CHIEU');
      const acked = await api(ctx.app, user).post('/lien-lac/thong-bao-xu-ly/da-doc').expect(200);
      const again = await api(ctx.app, user).post('/lien-lac/thong-bao-xu-ly/da-doc').expect(200);
      expect(acked.body.daDoc).toBe(true);
      expect(again.body.docLuc).toBe(acked.body.docLuc);
    } finally {
      await restoreConfig();
    }
  });

  it('không có quyền thì bị chặn; tài khoản ngoài bị chặn; chỉ quyền dùng thì không tạo nhóm', async () => {
    const none = await createUser(ctx.prisma, []);
    const onlyUse = await createUser(ctx.prisma, [], [{ projectId, permission: 'LIEN_LAC_DUNG' }]);
    const peer = await staff();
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
    await api(ctx.app, none).get('/lien-lac/cuoc-tro-chuyen').expect(403);
    await api(ctx.app, external).get('/lien-lac/cuoc-tro-chuyen').expect(403);
    await api(ctx.app, onlyUse).post('/lien-lac/nhom', { ten: 'Nhóm không được' }).expect(403);
    const opened = await api(ctx.app, onlyUse).post('/lien-lac/mot-mot', { nguoiId: peer.id }).expect(200);
    expect(opened.body.loai).toBe('MOT_MOT');
    await api(ctx.app, onlyUse).post('/lien-lac/mot-mot', { nguoiId: external.id }).expect(400);
    await api(ctx.app, onlyUse).post('/lien-lac/mot-mot', { nguoiId: onlyUse.id }).expect(400);
  });

  it('bài 1: cùng mã tin ba lần và tám lần song song chỉ một tin; 30 tin đồng thời có seq liên tiếp', async () => {
    const a = await staff();
    const b = await staff();
    const opened = await api(ctx.app, a).post('/lien-lac/mot-mot', { nguoiId: b.id }).expect(200);
    const again = await api(ctx.app, b).post('/lien-lac/mot-mot', { nguoiId: a.id }).expect(200);
    expect(again.body.id).toBe(opened.body.id);
    const id = opened.body.id as string;
    const clientMessageId = randomUUID();
    const first = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId, noiDung: 'một lần' }).expect(201);
    const second = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId, noiDung: 'một lần' }).expect(201);
    const third = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId, noiDung: 'một lần' }).expect(201);
    expect(second.body.id).toBe(first.body.id);
    expect(third.body.seq).toBe(first.body.seq);
    expect(await ctx.prisma.chatMessage.count({ where: { senderId: a.id, clientMessageId } })).toBe(1);
    expect(await ctx.prisma.chatPushIntent.count({ where: { messageId: first.body.id } })).toBe(1);

    const racedId = randomUUID();
    const raced = await Promise.all(Array.from({ length: 8 }, () => api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: racedId, noiDung: 'song song' }).expect(201)));
    expect(new Set(raced.map((res) => res.body.id)).size).toBe(1);
    expect(await ctx.prisma.chatPushIntent.count({ where: { messageId: raced[0].body.id } })).toBe(1);

    const burst = await Promise.all(Array.from({ length: 30 }, (_, index) => api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: `tin ${index}` }).expect(201)));
    const seqs = burst.map((res) => res.body.seq as number).sort((x, y) => x - y);
    expect(new Set(seqs).size).toBe(30);
    expect(seqs.every((seq, index) => index === 0 || seq === seqs[index - 1] + 1)).toBe(true);
  }, 60_000);

  it('bài 3: người không ở trong cuộc, kể cả quản trị và ban giám đốc, không đọc được; người rời không thấy tin sau đó', async () => {
    const a = await staff();
    const b = await staff();
    const c = await staff();
    const admin = await staff('QUAN_TRI');
    const director = await staff('BAN_GIAM_DOC');
    const group = await api(ctx.app, a).post('/lien-lac/nhom', { ten: 'Nhóm đọc', thanhVienIds: [b.id, c.id] }).expect(201);
    const id = group.body.id as string;
    const sent = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'tin trước khi rời' }).expect(201);
    const paths = [
      `/lien-lac/cuoc-tro-chuyen/${id}`,
      `/lien-lac/cuoc-tro-chuyen/${id}/tin`,
      `/lien-lac/cuoc-tro-chuyen/${id}/tep`,
      `/lien-lac/cuoc-tro-chuyen/${id}/cap-nhat?sauSeq=0`,
      `/lien-lac/cuoc-tro-chuyen/${id}/tim?q=tin`,
      `/lien-lac/cuoc-tro-chuyen/${id}/tin/${sent.body.id}/da-xem`,
    ];
    for (const outsider of [admin, director]) {
      for (const path of paths) expect((await api(ctx.app, outsider).get(path)).status, path).toBe(403);
    }
    const missing = '00000000-0000-4000-8000-000000000099';
    const hidden = await api(ctx.app, admin).get(`/lien-lac/cuoc-tro-chuyen/${id}/tin`);
    const unknown = await api(ctx.app, admin).get(`/lien-lac/cuoc-tro-chuyen/${missing}/tin`);
    expect(hidden.body.message).toBe(NOT_IN);
    expect(unknown.body.message).toBe(hidden.body.message);
    await api(ctx.app, admin).get('/lien-lac/cuoc-tro-chuyen/khong-phai-ma/tin').expect(400);
    expect((await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/tep`)).body.tep).toEqual([]);

    await api(ctx.app, a).delete(`/lien-lac/cuoc-tro-chuyen/${id}/thanh-vien/${b.id}`).expect(200);
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'tin sau khi rời' }).expect(201);
    const left = await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/tin`).expect(200);
    const bodies = left.body.tin.map((row: { noiDung: string | null }) => row.noiDung);
    expect(bodies).toContain('tin trước khi rời');
    expect(bodies).not.toContain('tin sau khi rời');
    expect(bodies.some((text: string | null) => text?.includes('đã đưa'))).toBe(true);
    const updates = await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/cap-nhat?sauSeq=0`).expect(200);
    expect(updates.body.tin.map((row: { noiDung: string | null }) => row.noiDung)).not.toContain('tin sau khi rời');
    expect(updates.body.soThuTuCuoi).toBe(Math.max(...updates.body.tin.map((row: { seq: number }) => row.seq)));

    await ctx.prisma.chatMember.updateMany({ where: { conversationId: id, userId: c.id }, data: { source: 'TU_GOM' } });
    await api(ctx.app, c).delete(`/lien-lac/cuoc-tro-chuyen/${id}/thanh-vien/${c.id}`).expect(400);
  });

  it('người rời không xem lịch sử khi cấu hình tắt', async () => {
    const a = await staff();
    const b = await staff();
    const admin = await staff('QUAN_TRI');
    const group = await api(ctx.app, a).post('/lien-lac/nhom', { ten: 'Nhóm đóng lịch sử', thanhVienIds: [b.id] }).expect(201);
    try {
      await api(ctx.app, admin).put('/lien-lac/cau-hinh', { xemTinTruocKhiRoi: { nhom: false } }).expect(200);
      await api(ctx.app, a).delete(`/lien-lac/cuoc-tro-chuyen/${group.body.id}/thanh-vien/${b.id}`).expect(200);
      expect((await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${group.body.id}/tin`)).status).toBe(403);
    } finally {
      await restoreConfig();
    }
  });

  it('bài 6: thu hồi trong hạn thì mất khỏi API và tìm kiếm; quá hạn, căn cứ, tin hệ thống thì không; trích dẫn cũng ẩn', async () => {
    const a = await staff();
    const b = await staff();
    const admin = await staff('QUAN_TRI');
    const token = uniq('thu-hoi');
    const opened = await api(ctx.app, a).post('/lien-lac/mot-mot', { nguoiId: b.id }).expect(200);
    const id = opened.body.id as string;
    const original = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: `Nội dung ${token}` }).expect(201);
    const reply = await api(ctx.app, b).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'trả lời', traLoiId: original.body.id }).expect(201);
    expect((await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/tim?q=${encodeURIComponent(token)}`)).body.tin).toHaveLength(1);

    const recalled = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin/${original.body.id}/thu-hoi`).expect(200);
    expect(recalled.body.noiDung).toBeNull();
    expect(recalled.body.daThuHoi).toBe(true);
    expect(recalled.body.nhan).toBe(RECALLED);
    const seenByPeer = await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/tin`).expect(200);
    const hidden = seenByPeer.body.tin.find((row: { id: string }) => row.id === original.body.id);
    const quoted = seenByPeer.body.tin.find((row: { id: string }) => row.id === reply.body.id);
    expect(hidden.noiDung).toBeNull();
    expect(hidden.nhan).toBe(RECALLED);
    expect(quoted.traLoi.an).toBe(true);
    expect(quoted.traLoi.trichDan).toBeNull();
    expect((await api(ctx.app, a).get(`/lien-lac/cuoc-tro-chuyen/${id}/tim?q=${encodeURIComponent(token)}`)).body.tin).toEqual([]);
    expect((await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/tim?q=${encodeURIComponent(token.toUpperCase())}`)).body.tin).toEqual([]);
    await api(ctx.app, b).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin/${original.body.id}/thu-hoi`).expect(400);

    const system = await api(ctx.app, a).post('/lien-lac/nhom', { ten: 'Nhóm hệ thống', thanhVienIds: [b.id] }).expect(201);
    const systemMessage = await ctx.prisma.chatMessage.findFirst({ where: { conversationId: system.body.id, kind: 'HE_THONG' } });
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${system.body.id}/tin/${systemMessage!.id}/thu-hoi`).expect(400);

    const locked = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'đã gắn căn cứ' }).expect(201);
    await ctx.prisma.chatMessage.update({ where: { id: locked.body.id }, data: { evidenceLocked: true } });
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin/${locked.body.id}/thu-hoi`).expect(400);
    expect((await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/tin`)).body.tin.find((row: { id: string }) => row.id === locked.body.id).noiDung).toBe('đã gắn căn cứ');

    try {
      await api(ctx.app, admin).put('/lien-lac/cau-hinh', { thoiHanThuHoiGio: 1 }).expect(200);
      const old = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'tin quá hạn' }).expect(201);
      await ctx.prisma.chatMessage.update({ where: { id: old.body.id }, data: { createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) } });
      await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin/${old.body.id}/thu-hoi`).expect(400);
      expect((await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/tin`)).body.tin.find((row: { id: string }) => row.id === old.body.id).noiDung).toBe('tin quá hạn');
    } finally {
      await restoreConfig();
    }
  });

  it('bài 7: mốc đã xem chỉ tăng; danh sách đã xem đúng người', async () => {
    const a = await staff();
    const b = await staff();
    const opened = await api(ctx.app, a).post('/lien-lac/mot-mot', { nguoiId: b.id }).expect(200);
    const id = opened.body.id as string;
    const first = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'một' }).expect(201);
    const second = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'hai' }).expect(201);
    const onlySender = await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/tin/${first.body.id}/da-xem`).expect(200);
    expect(onlySender.body.soNguoi).toBe(1);
    expect(onlySender.body.danhSach.map((row: { id: string }) => row.id)).toEqual([a.id]);
    const marked = await api(ctx.app, b).post(`/lien-lac/cuoc-tro-chuyen/${id}/da-doc`, { seq: second.body.seq }).expect(200);
    expect(marked.body.docDen).toBe(second.body.seq);
    const lowered = await api(ctx.app, b).post(`/lien-lac/cuoc-tro-chuyen/${id}/da-doc`, { seq: first.body.seq }).expect(200);
    expect(lowered.body.docDen).toBe(second.body.seq);
    await api(ctx.app, b).post(`/lien-lac/cuoc-tro-chuyen/${id}/da-doc`, { seq: second.body.seq + 10 }).expect(400);
    const both = await api(ctx.app, a).get(`/lien-lac/cuoc-tro-chuyen/${id}/tin/${first.body.id}/da-xem`).expect(200);
    expect(both.body.soNguoi).toBe(2);
    expect(both.body.danhSach.map((row: { id: string }) => row.id).sort()).toEqual([a.id, b.id].sort());
  });

  it('bài 8: chỉ nhắc thành viên; người được nhắc vẫn được đẩy khi chỉ nhắc tên hoặc tắt tiếng; nhắc tất cả chỉ quản trị nhóm khi nhóm đủ lớn', async () => {
    const admin = await staff('QUAN_TRI');
    const owner = await staff();
    const muted = await staff();
    const quiet = await staff();
    const group = await api(ctx.app, owner).post('/lien-lac/nhom', { ten: 'Nhóm nhắc', thanhVienIds: [muted.id, quiet.id] }).expect(201);
    const id = group.body.id as string;
    const until = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await api(ctx.app, muted).post(`/lien-lac/cuoc-tro-chuyen/${id}/tat-tieng`, { den: until }).expect(200);
    await api(ctx.app, muted).put('/lien-lac/cai-dat-thong-bao', { muc: 'CHI_NHAC_TEN', cuocTroChuyenId: id }).expect(200);
    await api(ctx.app, quiet).put('/lien-lac/cai-dat-thong-bao', { muc: 'CHI_NHAC_TEN' }).expect(200);
    try {
      await api(ctx.app, admin).put('/lien-lac/cau-hinh', { nguongNhacTatCa: 2 }).expect(200);
      await api(ctx.app, muted).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'nhắc hết', nhacTatCa: true }).expect(403);
      const mentioned = await api(ctx.app, owner).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'cả nhóm', nhacTatCa: true }).expect(201);
      const pushes = await ctx.prisma.chatPushIntent.findMany({ where: { messageId: mentioned.body.id } });
      expect(pushes.map((row) => row.userId).sort()).toEqual([muted.id, quiet.id].sort());
      expect(pushes.every((row) => row.reason === 'NHAC_TEN')).toBe(true);

      const plain = await api(ctx.app, owner).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'không nhắc' }).expect(201);
      const plainPushes = await ctx.prisma.chatPushIntent.findMany({ where: { messageId: plain.body.id } });
      expect(plainPushes.find((row) => row.userId === muted.id)).toBeUndefined();
      expect(plainPushes.find((row) => row.userId === quiet.id)).toBeUndefined();

      const named = await api(ctx.app, owner).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'gọi tên', nhac: [quiet.id] }).expect(201);
      const namedPushes = await ctx.prisma.chatPushIntent.findMany({ where: { messageId: named.body.id } });
      expect(namedPushes.map((row) => row.userId)).toEqual([quiet.id]);
      expect(namedPushes[0].reason).toBe('NHAC_TEN');
      await api(ctx.app, owner).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'người lạ', nhac: [admin.id] }).expect(400);

      await api(ctx.app, quiet).put('/lien-lac/cai-dat-thong-bao', { muc: 'TAT', cuocTroChuyenId: id }).expect(200);
      const silenced = await api(ctx.app, owner).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: 'vẫn gọi', nhac: [quiet.id] }).expect(201);
      expect(await ctx.prisma.chatPushIntent.count({ where: { messageId: silenced.body.id, userId: quiet.id } })).toBe(0);
    } finally {
      await restoreConfig();
    }
  });

  it('ghim đưa cuộc lên đầu; lưu trữ thì không gửi; quản trị cuối không tự rời; tài khoản khóa thì còn cuộc nhưng không gửi', async () => {
    const a = await staff();
    const b = await staff();
    const c = await staff();
    const first = await api(ctx.app, a).post('/lien-lac/mot-mot', { nguoiId: b.id }).expect(200);
    const second = await api(ctx.app, a).post('/lien-lac/mot-mot', { nguoiId: c.id }).expect(200);
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${second.body.id}/tin`, { clientMessageId: randomUUID(), noiDung: 'mới hơn' }).expect(201);
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${first.body.id}/ghim`, { ghim: true }).expect(200);
    const list = await api(ctx.app, a).get('/lien-lac/cuoc-tro-chuyen').expect(200);
    expect(list.body.cuoc[0].id).toBe(first.body.id);
    expect(list.body.cuoc[0].daGhim).toBe(true);
    expect(list.body.cuoc[1].tatTiengDen).toBeNull();

    const group = await api(ctx.app, a).post('/lien-lac/nhom', { ten: 'Nhóm lưu', thanhVienIds: [b.id] }).expect(201);
    await api(ctx.app, a).delete(`/lien-lac/cuoc-tro-chuyen/${group.body.id}/thanh-vien/${a.id}`).expect(400);
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${group.body.id}/chuyen-quan-tri`, { nguoiId: b.id }).expect(200);
    await api(ctx.app, a).delete(`/lien-lac/cuoc-tro-chuyen/${group.body.id}/thanh-vien/${a.id}`).expect(200);
    await api(ctx.app, b).post(`/lien-lac/cuoc-tro-chuyen/${group.body.id}/luu-tru`).expect(200);
    await api(ctx.app, b).post(`/lien-lac/cuoc-tro-chuyen/${group.body.id}/tin`, { clientMessageId: randomUUID(), noiDung: 'sau lưu trữ' }).expect(400);
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${first.body.id}/luu-tru`).expect(400);

    await ctx.prisma.user.update({ where: { id: c.id }, data: { active: false } });
    const still = await api(ctx.app, a).get('/lien-lac/cuoc-tro-chuyen').expect(200);
    expect(still.body.cuoc.map((row: { id: string }) => row.id)).toContain(second.body.id);
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${second.body.id}/tin`, { clientMessageId: randomUUID(), noiDung: 'không gửi được' }).expect(400);
  });

  it('tắt phân hệ thì không tạo, không gửi, không xem danh bạ; cuộc đã có vẫn đọc được', async () => {
    const admin = await staff('QUAN_TRI');
    const a = await staff();
    const b = await staff();
    const opened = await api(ctx.app, a).post('/lien-lac/mot-mot', { nguoiId: b.id }).expect(200);
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${opened.body.id}/tin`, { clientMessageId: randomUUID(), noiDung: 'còn đọc' }).expect(201);
    const named = uniq('danh-ba');
    await ctx.prisma.user.update({ where: { id: b.id }, data: { fullName: named } });
    try {
      await api(ctx.app, admin).put('/lien-lac/cau-hinh', { batNhanTin: false }).expect(200);
      const stranger = await staff();
      await api(ctx.app, a).post('/lien-lac/mot-mot', { nguoiId: stranger.id }).expect(400);
      await api(ctx.app, a).post('/lien-lac/nhom', { ten: 'Nhóm khi tắt' }).expect(400);
      const reopened = await api(ctx.app, a).post('/lien-lac/mot-mot', { nguoiId: b.id }).expect(200);
      expect(reopened.body.id).toBe(opened.body.id);
      await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${opened.body.id}/tin`, { clientMessageId: randomUUID(), noiDung: 'chặn' }).expect(400);
      await api(ctx.app, a).get('/lien-lac/danh-ba').expect(400);
      const messages = await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${opened.body.id}/tin`).expect(200);
      expect(messages.body.tin.map((row: { noiDung: string | null }) => row.noiDung)).toContain('còn đọc');
      await api(ctx.app, a).get('/lien-lac/thong-bao-xu-ly').expect(200);
    } finally {
      await restoreConfig();
    }
    const book = await api(ctx.app, a).get(`/lien-lac/danh-ba?q=${encodeURIComponent(named)}`).expect(200);
    expect(book.body.nguoi).toEqual([{ id: b.id, hoTen: named, tenDangNhap: expect.any(String) }]);
    expect(JSON.stringify(book.body)).not.toContain('password');
  });
});
