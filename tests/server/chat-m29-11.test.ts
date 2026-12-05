// M29-11 (docs/62 mục 3.4, 4.9; kiểm thử 7 số 14, 15, 16): ghi âm – ghi hình cuộc gọi (PL-75), thời hạn lưu tin nhắn (PL-76, PL-16),
// dữ liệu cá nhân của phân hệ liên lạc (PL-17). Mọi yêu cầu pháp lý ở đây CHUA-DOI-CHIEU. Dữ liệu đều là giả lập.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Prisma } from '../../app/server/src/generated/prisma/client.js';
import { DEFAULT_LIEN_LAC, LIEN_LAC_SETTING_KEY, type RetentionByKind } from '../../app/server/src/chat/chat-config.js';
import { FakeCallProvider } from '../../app/server/src/chat/fake-call-provider.js';
import {
  presentDuring, RECORDING_FOLDER_CODE, RECORDING_GRANT_REASON, recordingStartText, recordingStopText,
} from '../../app/server/src/chat/call-recording-store.js';
import { NO_RECORDING_RIGHT, RECORDING_DISABLED } from '../../app/server/src/chat/call-recording.js';
import { purgeExpiredMessages, retentionCutoff } from '../../app/server/src/chat/chat-retention.js';
import { ERASED_MESSAGE_TEXT } from '../../app/server/src/privacy/personal-data.controller.js';
import { PERSONAL_DATA_INVENTORY, USER_DOCUMENT_REFERENCES } from '../../app/server/src/privacy/personal-data.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const DAY = 24 * 60 * 60 * 1000;
const NO_RETENTION: RetentionByKind = { motMot: null, nhom: null, duAn: null, donVi: null, doiTuong: null };

describe('M29-11: quy tắc ghi âm, thời hạn lưu (không cần cơ sở dữ liệu)', () => {
  it('người có mặt lúc ghi: vào trước khi dừng và chưa rời trước khi bắt đầu; mỗi người một lần', () => {
    const t = (s: number) => new Date(s * 1000);
    const visits = [
      { userId: 'a', joinedAt: t(0), leftAt: null },
      { userId: 'b', joinedAt: t(5), leftAt: t(8) }, // rời trước khi ghi
      { userId: 'c', joinedAt: t(30), leftAt: null }, // vào sau khi bắt đầu ghi
      { userId: 'd', joinedAt: t(60), leftAt: null }, // vào sau khi dừng
      { userId: 'a', joinedAt: t(12), leftAt: null },
      { userId: 'e', joinedAt: null, leftAt: null }, // được mời, chưa vào
    ];
    expect(presentDuring(visits, t(10), t(40))).toEqual(['a', 'c']);
  });

  it('câu báo ghi: tên người bật, ghi âm hay ghi hình', () => {
    expect(recordingStartText('An', 'AM_THANH')).toBe('An đã bắt đầu ghi âm cuộc gọi');
    expect(recordingStartText('An', 'HINH_VA_TIENG')).toBe('An đã bắt đầu ghi hình cuộc gọi');
    expect(recordingStopText('An', 'AM_THANH')).toBe('An đã dừng ghi âm cuộc gọi');
  });

  it('thời hạn lưu mặc định để trống (giữ); để trống thì không có mốc xóa', () => {
    expect(DEFAULT_LIEN_LAC.choPhepGhi).toBe(false);
    expect(DEFAULT_LIEN_LAC.thoiHanLuu).toEqual(NO_RETENTION);
    const now = new Date('2026-12-05T00:00:00.000Z');
    expect(retentionCutoff(null, now)).toBeNull();
    expect(retentionCutoff(30, now)?.toISOString()).toBe('2026-11-05T00:00:00.000Z');
  });

  it('bảng kê dữ liệu cá nhân M8-3 có tin nhắn, tệp, vị trí, đã xem, đăng ký đẩy, lịch sử cuộc gọi, bản ghi âm', () => {
    const fields = new Set(PERSONAL_DATA_INVENTORY.flatMap((entry) => entry.truong));
    for (const field of [
      'ChatMessage.body', 'Attachment.fileName', 'ChatMessage.latitude', 'ChatMember.lastReadSeq', 'PushSubscription.endpoint',
      'CallParticipant.userId', 'CallRecording.presentUserIds', 'CallRecording.startedById',
    ]) expect(fields.has(field), field).toBe(true);
    expect(USER_DOCUMENT_REFERENCES).toEqual(expect.arrayContaining(['CallRecording.startedById', 'CallRecording.stoppedById']));
  });
});

describe.skipIf(!hasDatabase)('M29-11: ghi âm, thời hạn lưu, dữ liệu cá nhân', () => {
  let ctx: TestApp;
  let projectId: string;
  let previousConfig: Prisma.JsonValue | null = null;
  let hadConfig = false;

  beforeAll(async () => {
    ctx = await createTestApp();
    projectId = await createProject(ctx.prisma, `CongTrinhGhiAm${uniq('DA')}`);
    const row = await ctx.prisma.appSetting.findUnique({ where: { key: LIEN_LAC_SETTING_KEY } });
    hadConfig = Boolean(row);
    previousConfig = row?.value ?? null;
  }, 120_000);

  /** Trả cấu hình liên lạc về đúng như trước (không có thì xóa) — bài M29-1 chạy song song đọc giá trị mặc định. */
  async function restoreConfig(): Promise<void> {
    if (!hadConfig) await ctx.prisma.appSetting.deleteMany({ where: { key: LIEN_LAC_SETTING_KEY } });
    else await ctx.prisma.appSetting.update({ where: { key: LIEN_LAC_SETTING_KEY }, data: { value: previousConfig as Prisma.InputJsonValue } });
  }

  afterEach(async () => {
    FakeCallProvider.onStartRecording = null;
    await restoreConfig();
  });

  afterAll(async () => {
    await ctx.close();
  });

  /**
   * Bật gọi giả lập và ghi âm ngay trước yêu cầu cần (các tệp kiểm thử liên lạc khác chạy song song cũng sửa cấu hình này).
   */
  async function setConfig(patch: Record<string, unknown>): Promise<void> {
    const row = await ctx.prisma.appSetting.findUnique({ where: { key: LIEN_LAC_SETTING_KEY } });
    const value = { ...((row?.value as Record<string, unknown> | null) ?? {}), batGoi: true, nhaCungCapGoi: 'GIA_LAP', diaChiMayChu: null, ...patch };
    await ctx.prisma.appSetting.upsert({
      where: { key: LIEN_LAC_SETTING_KEY },
      create: { key: LIEN_LAC_SETTING_KEY, value: value as Prisma.InputJsonValue },
      update: { value: value as Prisma.InputJsonValue },
    });
  }

  async function person(role: 'GIAM_DOC_DU_AN' | 'KY_THUAT_HIEN_TRUONG' | 'KE_TOAN_TRUONG', name: string, onProject = true): Promise<TestUser> {
    const user = await createUser(ctx.prisma, [{ role, projectId: onProject ? projectId : null }]);
    await ctx.prisma.user.update({ where: { id: user.id }, data: { fullName: name } });
    return user;
  }

  async function startCall(caller: TestUser, conversationId: string): Promise<string> {
    await setConfig({});
    const call = await api(ctx.app, caller).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/goi`, { loai: 'VIDEO' });
    expect(call.status, JSON.stringify(call.body)).toBe(200);
    return call.body.id as string;
  }

  async function record(user: TestUser, sessionId: string, body: object = { loai: 'AM_THANH' }) {
    await setConfig({ choPhepGhi: true });
    return api(ctx.app, user).post(`/lien-lac/cuoc-goi/${sessionId}/ghi`, body);
  }

  it('bài 7 số 14 (PL-75): tắt hoặc thiếu quyền thì từ chối; báo mọi người TRƯỚC lệnh ghi; người vào sau thấy cờ; bản ghi vào kho HAN_CHE, người có mặt được chỉ định', async () => {
    const director = await person('GIAM_DOC_DU_AN', 'GiamDocGhiAm');
    const engineer = await person('KY_THUAT_HIEN_TRUONG', 'KyThuatCoMat');
    const late = await person('KY_THUAT_HIEN_TRUONG', 'KyThuatVaoSau');
    const gone = await person('KY_THUAT_HIEN_TRUONG', 'KyThuatDaRoi');
    const viewer = await person('KY_THUAT_HIEN_TRUONG', 'KyThuatKhongTrongNhom');
    const chief = await person('KE_TOAN_TRUONG', 'KeToanTruongXemHanChe', false);

    const group = await api(ctx.app, director).post('/lien-lac/nhom', { ten: 'NhomHopGhiAm', duAnId: projectId }).expect(201);
    const groupId = group.body.id as string;
    await api(ctx.app, director).post(`/lien-lac/cuoc-tro-chuyen/${groupId}/thanh-vien`, { nguoiIds: [engineer.id, late.id, gone.id] }).expect(201);

    const sessionId = await startCall(director, groupId);
    await api(ctx.app, engineer).post(`/lien-lac/cuoc-goi/${sessionId}/vao`).expect(200);
    await api(ctx.app, gone).post(`/lien-lac/cuoc-goi/${sessionId}/vao`).expect(200);
    await api(ctx.app, gone).post(`/lien-lac/cuoc-goi/${sessionId}/roi`).expect(200);
    await new Promise((resolve) => setTimeout(resolve, 15));

    // Cấu hình công ty tắt → từ chối (kể cả người có quyền).
    await setConfig({ choPhepGhi: false });
    const off = await api(ctx.app, director).post(`/lien-lac/cuoc-goi/${sessionId}/ghi`, { loai: 'AM_THANH' });
    expect(off.status).toBe(403);
    expect(JSON.stringify(off.body)).toContain(RECORDING_DISABLED);
    // Bật nhưng người bấm thiếu LIEN_LAC_GHI_AM → từ chối.
    const noRight = await record(engineer, sessionId);
    expect(noRight.status).toBe(403);
    expect(JSON.stringify(noRight.body)).toContain(NO_RECORDING_RIGHT);
    expect(await ctx.prisma.callRecording.count({ where: { sessionId } })).toBe(0);

    // Thứ tự: lúc bộ giả lập nhận lệnh ghi thì tin hệ thống và sự kiện "bắt đầu ghi" đã có.
    const seenAtProvider: { tin: number; suKien: number }[] = [];
    FakeCallProvider.onStartRecording = async () => {
      seenAtProvider.push({
        tin: await ctx.prisma.chatMessage.count({ where: { conversationId: groupId, kind: 'HE_THONG', body: recordingStartText('GiamDocGhiAm', 'AM_THANH') } }),
        suKien: await ctx.prisma.chatRealtimeEvent.count({ where: { conversationId: groupId, kind: 'GHI_AM_BAT_DAU' } }),
      });
    };
    let started;
    try {
      started = await record(director, sessionId);
    } finally {
      FakeCallProvider.onStartRecording = null;
    }
    expect(started.status, JSON.stringify(started.body)).toBe(200);
    expect(seenAtProvider).toEqual([{ tin: 1, suKien: 1 }]);
    expect(started.body.dangGhi).toBe(true);
    const active = await ctx.prisma.callRecording.findFirstOrThrow({ where: { sessionId } });
    expect(active.status).toBe('DANG_GHI');
    expect(active.providerRecordingId?.startsWith('ghi-')).toBe(true);
    expect((await record(director, sessionId)).status).toBe(400); // đang ghi rồi

    // Người vào sau nhận cờ "đang ghi" ngay trong phản hồi vào phòng và khi xin mã vào phòng.
    const joined = await api(ctx.app, late).post(`/lien-lac/cuoc-goi/${sessionId}/vao`).expect(200);
    expect(joined.body.dangGhi).toBe(true);
    expect(joined.body.ghiAm).toMatchObject({ loai: 'AM_THANH', thongBao: 'Cuộc gọi đang được ghi' });
    const token = await api(ctx.app, late).post(`/lien-lac/cuoc-goi/${sessionId}/ma-vao-phong`).expect(200);
    expect(token.body.dangGhi).toBe(true);

    // Dừng ghi → tin hệ thống, lưu thành tài liệu kho.
    const stopped = await api(ctx.app, director).post(`/lien-lac/cuoc-goi/${sessionId}/dung-ghi`).expect(200);
    expect(stopped.body.dangGhi).toBe(false);
    expect(await ctx.prisma.chatMessage.count({ where: { conversationId: groupId, body: recordingStopText('GiamDocGhiAm', 'AM_THANH') } })).toBe(1);
    expect(await ctx.prisma.chatRealtimeEvent.count({ where: { conversationId: groupId, kind: 'GHI_AM_DUNG' } })).toBe(1);
    const saved = await ctx.prisma.callRecording.findUniqueOrThrow({ where: { id: active.id } });
    expect(saved.status).toBe('DA_LUU');
    expect(new Set(saved.presentUserIds)).toEqual(new Set([director.id, engineer.id, late.id]));
    const document = await ctx.prisma.projectDocument.findUniqueOrThrow({ where: { id: saved.documentId! }, include: { folder: true, versions: true } });
    expect(document).toMatchObject({ scope: 'DU_AN', projectId, confidentiality: 'HAN_CHE', retentionGroup: null });
    expect(document.folder.templateCode).toBe(RECORDING_FOLDER_CODE);
    const file = await ctx.prisma.attachment.findFirstOrThrow({ where: { entityType: 'ProjectDocumentVersion', entityId: document.versions[0]!.id } });
    expect(file.sha256).toBe(saved.sha256);
    const grants = await ctx.prisma.documentAccessGrant.findMany({ where: { documentId: document.id } });
    expect(new Set(grants.map((g) => g.userId))).toEqual(new Set([director.id, engineer.id, late.id]));
    expect(grants.every((g) => g.reason === RECORDING_GRANT_REASON && g.level === 'XEM_TAI')).toBe(true);

    // Người có mặt xem được; người đã rời trước khi ghi, người cùng dự án không có quyền kho HAN_CHE thì không.
    await api(ctx.app, engineer).get(`/kho-ho-so/tai-lieu/${document.id}`).expect(200);
    await api(ctx.app, late).get(`/kho-ho-so/tai-lieu/${document.id}`).expect(200);
    await api(ctx.app, gone).get(`/kho-ho-so/tai-lieu/${document.id}`).expect(404);
    await api(ctx.app, viewer).get(`/kho-ho-so/tai-lieu/${document.id}`).expect(404);
    // Người có quyền kho HAN_CHE toàn công ty xem theo quyền kho.
    await api(ctx.app, chief).get(`/kho-ho-so/tai-lieu/${document.id}`).expect(200);

    // Danh sách bản ghi của cuộc gọi: theo quyền kho; mỗi lượt xem ghi nhật ký truy cập.
    const before = await ctx.prisma.accessLog.count({ where: { userId: gone.id, category: 'GHI_AM_CUOC_GOI' } });
    const goneList = await api(ctx.app, gone).get(`/lien-lac/cuoc-goi/${sessionId}/ban-ghi`).expect(200);
    expect(goneList.body[0]).toMatchObject({ trangThai: 'DA_LUU', xemDuoc: false, taiLieuId: null });
    expect(await ctx.prisma.accessLog.count({ where: { userId: gone.id, category: 'GHI_AM_CUOC_GOI' } })).toBe(before + 1);
    const lateList = await api(ctx.app, late).get(`/lien-lac/cuoc-goi/${sessionId}/ban-ghi`).expect(200);
    expect(lateList.body[0]).toMatchObject({ xemDuoc: true, taiDuoc: true, taiLieuId: document.id, soNguoiCoMat: 3 });
    await api(ctx.app, viewer).get(`/lien-lac/cuoc-goi/${sessionId}/ban-ghi`).expect(403);

    // Kết thúc cuộc gọi khi đang ghi → tự dừng ghi và lưu.
    const second = await record(director, sessionId, { loai: 'HINH_VA_TIENG' });
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    await api(ctx.app, director).post(`/lien-lac/cuoc-goi/${sessionId}/ket-thuc`).expect(200);
    const auto = await ctx.prisma.callRecording.findFirstOrThrow({ where: { sessionId, kind: 'HINH_VA_TIENG' } });
    expect(auto.status).toBe('DA_LUU');
    expect(auto.stoppedById).toBe(director.id);
    expect(await ctx.prisma.chatMessage.count({ where: { conversationId: groupId, body: recordingStopText('GiamDocGhiAm', 'HINH_VA_TIENG') } })).toBe(1);
    const folders = await ctx.prisma.projectFolder.count({ where: { projectId, templateCode: RECORDING_FOLDER_CODE } });
    expect(folders).toBe(1);
  });

  it('bài 7 số 14: cuộc gọi 1–1 không thuộc dự án lưu vào kho công ty; không còn trong cuộc thì không bật được', async () => {
    const director = await person('GIAM_DOC_DU_AN', 'GiamDocGoiRieng');
    const engineer = await person('KY_THUAT_HIEN_TRUONG', 'KyThuatGoiRieng');
    const direct = await api(ctx.app, director).post('/lien-lac/mot-mot', { nguoiId: engineer.id });
    expect([200, 201]).toContain(direct.status);
    const sessionId = await startCall(director, direct.body.id as string);
    // Còn đổ chuông: chưa ghi được.
    expect((await record(director, sessionId)).status).toBe(400);
    await api(ctx.app, engineer).post(`/lien-lac/cuoc-goi/${sessionId}/nghe`).expect(200);
    expect((await record(director, sessionId)).status).toBe(200);
    await api(ctx.app, director).post(`/lien-lac/cuoc-goi/${sessionId}/dung-ghi`).expect(200);
    const saved = await ctx.prisma.callRecording.findFirstOrThrow({ where: { sessionId } });
    const document = await ctx.prisma.projectDocument.findUniqueOrThrow({ where: { id: saved.documentId! }, include: { folder: true } });
    expect(document).toMatchObject({ scope: 'CONG_TY', projectId: null, confidentiality: 'HAN_CHE' });
    expect(document.folder).toMatchObject({ scope: 'CONG_TY', templateCode: RECORDING_FOLDER_CODE });
    await api(ctx.app, director).post(`/lien-lac/cuoc-goi/${sessionId}/roi`).expect(200);
    expect((await record(director, sessionId)).status).toBe(403);
  });

  async function conversationWith(kind: 'NHOM' | 'MOT_MOT', members: TestUser[]) {
    return ctx.prisma.chatConversation.create({
      data: {
        kind, name: kind === 'NHOM' ? uniq('NhomLuuTru') : null, createdById: members[0]!.id,
        directKey: kind === 'MOT_MOT' ? uniq('cap') : null,
        members: { create: members.map((m, i) => ({ userId: m.id, role: i === 0 ? 'QUAN_TRI_NHOM' as const : 'THANH_VIEN' as const, source: 'TU_THEM' as const })) },
      },
    });
  }

  async function message(conversationId: string, seq: number, sender: TestUser, body: string, ageDays: number, extra: Partial<Prisma.ChatMessageUncheckedCreateInput> = {}) {
    return ctx.prisma.chatMessage.create({
      data: {
        conversationId, seq, senderId: sender.id, clientMessageId: randomUUID(), kind: 'VAN_BAN', body, searchText: body.toLowerCase(),
        createdAt: new Date(Date.now() - ageDays * DAY), ...extra,
      },
    });
  }

  async function lockAsEvidence(messageId: string, by: TestUser) {
    await ctx.prisma.chatMessage.update({ where: { id: messageId }, data: { evidenceLocked: true } });
    return ctx.prisma.chatEvidenceLink.create({
      data: { messageId, targetType: 'TON_TAI', targetId: randomUUID(), snapshot: { noiDung: 'ban chup gia lap' }, snapshotHash: 'ma-bam-gia-lap', linkedById: by.id },
    });
  }

  it('bài 7 số 15 (PL-76, PL-16): để trống không xóa gì; 30 ngày thì xóa tin quá hạn trừ tin đã gắn căn cứ; bản chụp ở đối tượng đích còn nguyên', async () => {
    const a = await person('KY_THUAT_HIEN_TRUONG', 'NguoiLuuTruA');
    const b = await person('KY_THUAT_HIEN_TRUONG', 'NguoiLuuTruB');
    const group = await conversationWith('NHOM', [a, b]);
    const direct = await conversationWith('MOT_MOT', [a, b]);
    const oldPlain = await message(group.id, 1, a, 'Tin cũ thường', 45);
    const oldFile = await message(group.id, 2, b, 'Tin cũ có tệp', 40, { kind: 'TEP' });
    await ctx.prisma.attachment.create({
      data: { entityType: 'ChatMessage', entityId: oldFile.id, fileName: 'gia-lap.txt', mimeType: 'text/plain', size: 3, sha256: 'gia-lap', storageKey: `zz/${randomUUID()}` },
    });
    const oldEvidence = await message(group.id, 3, a, 'Tin cũ làm căn cứ', 50);
    const link = await lockAsEvidence(oldEvidence.id, b);
    const reply = await message(group.id, 4, b, 'Trả lời tin cũ', 5, { replyToId: oldPlain.id, replySnapshot: 'Tin cũ thường' });
    const fresh = await message(group.id, 5, a, 'Tin mới', 2);
    const directOld = await message(direct.id, 1, a, 'Tin riêng cũ', 90);
    const scope = [group.id, direct.id];

    const none = await purgeExpiredMessages(ctx.prisma, new Date(), { thoiHanLuu: NO_RETENTION, conversationIds: scope });
    expect(none.soTinDaXoa).toBe(0);
    expect(await ctx.prisma.chatMessage.count({ where: { conversationId: { in: scope } } })).toBe(6);

    const done = await purgeExpiredMessages(ctx.prisma, new Date(), { thoiHanLuu: { ...NO_RETENTION, nhom: 30 }, conversationIds: scope });
    expect(done).toMatchObject({ soTinDaXoa: 2, theoLoai: { NHOM: 2 }, soTinGiuLaiCanCu: 1 });
    const left = await ctx.prisma.chatMessage.findMany({ where: { conversationId: { in: scope } }, select: { id: true } });
    expect(new Set(left.map((m) => m.id))).toEqual(new Set([oldEvidence.id, reply.id, fresh.id, directOld.id]));
    expect(await ctx.prisma.attachment.count({ where: { entityType: 'ChatMessage', entityId: oldFile.id } })).toBe(0);
    expect((await ctx.prisma.chatMessage.findUniqueOrThrow({ where: { id: reply.id } })).replySnapshot).toBeNull();
    const kept = await ctx.prisma.chatEvidenceLink.findUniqueOrThrow({ where: { id: link.id } });
    expect(kept.snapshotHash).toBe('ma-bam-gia-lap');
    expect(kept.snapshot).toEqual({ noiDung: 'ban chup gia lap' });
    expect((await ctx.prisma.chatMessage.findUniqueOrThrow({ where: { id: oldEvidence.id } })).body).toBe('Tin cũ làm căn cứ');
    // Số lượng đã xóa vào vết thao tác (không có nội dung tin).
    const audit = await ctx.prisma.auditLog.findFirstOrThrow({ where: { entityType: 'ChatRetention', action: 'XOA_TIN_QUA_HAN' }, orderBy: { at: 'desc' } });
    expect(JSON.stringify(audit.after)).not.toContain('Tin cũ');
  });

  it('bài 7 số 16 (PL-17): xuất chỉ gồm tin người đó gửi và danh sách cuộc gọi; xóa thay nội dung, giữ tin đã gắn căn cứ, xóa đăng ký đẩy', async () => {
    const legal = await createUser(ctx.prisma, [{ role: 'PHAP_CHE', projectId: null }]);
    const subject = await person('KY_THUAT_HIEN_TRUONG', 'ChuTheDuLieu');
    const other = await person('KY_THUAT_HIEN_TRUONG', 'NguoiKhacTrongNhom');
    const group = await conversationWith('NHOM', [subject, other]);
    const mine = await message(group.id, 1, subject, 'Tin của chủ thể', 1, { latitude: new Prisma.Decimal('21.000001'), longitude: new Prisma.Decimal('105.000001'), locationLabel: 'Công trường giả lập' });
    const kept = await message(group.id, 2, subject, 'Tin chủ thể đã làm căn cứ', 1);
    await lockAsEvidence(kept.id, other);
    const theirs = await message(group.id, 3, other, 'Tin của người khác', 1, { replyToId: mine.id, replySnapshot: 'Tin của chủ thể' });
    await ctx.prisma.attachment.create({
      data: { entityType: 'ChatMessage', entityId: mine.id, fileName: 'anh-cua-chu-the.png', mimeType: 'image/png', size: 3, sha256: 'gia-lap', storageKey: `zz/${randomUUID()}` },
    });
    await ctx.prisma.pushSubscription.create({ data: { userId: subject.id, endpoint: `https://day.gia-lap.invalid/${uniq('dk')}`, p256dh: 'khoa', auth: 'xac-thuc', label: 'Máy giả lập' } });
    const session = await ctx.prisma.callSession.create({
      data: {
        conversationId: group.id, kind: 'THOAI', providerCode: 'GIA_LAP', providerRoom: uniq('phong'), startedById: other.id, status: 'DA_KET_THUC', endedAt: new Date(),
        participants: { create: [
          { userId: other.id, joinedAt: new Date(), providerIdentity: uniq('nd') },
          { userId: subject.id, joinedAt: new Date(), providerIdentity: uniq('nd') },
        ] },
      },
    });
    const basis = { loaiChuThe: 'NGUOI_DUNG', chuTheId: subject.id, canCu: 'Thư yêu cầu giả lập số 01' };

    const exported = await api(ctx.app, legal).post('/du-lieu-ca-nhan/xuat', basis).expect(201);
    const chat = exported.body.duLieu.find((g: { nhom: string }) => g.nhom === 'LIEN_LAC').noiDung;
    expect(chat.tinDaGui.map((m: { noiDung: string }) => m.noiDung).sort()).toEqual(['Tin chủ thể đã làm căn cứ', 'Tin của chủ thể']);
    expect(JSON.stringify(chat)).not.toContain('Tin của người khác');
    expect(chat.tinDaGui.find((m: { noiDung: string }) => m.noiDung === 'Tin của chủ thể')).toMatchObject({ tep: ['anh-cua-chu-the.png'], viTri: { nhan: 'Công trường giả lập' } });
    expect(chat.cuocGoi).toEqual([expect.objectContaining({ id: session.id, laNguoiGoi: false, daVao: true })]);

    const erased = await api(ctx.app, legal).post('/du-lieu-ca-nhan/xoa', basis).expect(201);
    expect(erased.body.lienLac).toEqual({ soTinDaThayNoiDung: 1, soTinGiuLaiCanCu: 1, dangKyDayDaXoa: true });
    expect(erased.body.giuLai).toEqual(expect.arrayContaining([expect.objectContaining({ bang: 'ChatMessage', soDong: 1 })]));
    const after = await ctx.prisma.chatMessage.findUniqueOrThrow({ where: { id: mine.id } });
    expect(after).toMatchObject({ body: ERASED_MESSAGE_TEXT, latitude: null, longitude: null, locationLabel: null, searchText: null });
    expect(await ctx.prisma.attachment.count({ where: { entityType: 'ChatMessage', entityId: mine.id } })).toBe(0);
    expect((await ctx.prisma.chatMessage.findUniqueOrThrow({ where: { id: kept.id } })).body).toBe('Tin chủ thể đã làm căn cứ');
    const theirsAfter = await ctx.prisma.chatMessage.findUniqueOrThrow({ where: { id: theirs.id } });
    expect(theirsAfter.body).toBe('Tin của người khác');
    expect(theirsAfter.replySnapshot).toBeNull();
    expect(await ctx.prisma.pushSubscription.count({ where: { userId: subject.id } })).toBe(0);

    const inventory = await api(ctx.app, legal).get('/du-lieu-ca-nhan/bang-ke').expect(200);
    const codes = inventory.body.nhom.map((g: { ma: string }) => g.ma);
    expect(codes).toEqual(expect.arrayContaining(['LIEN_LAC_TIN_NHAN', 'DANG_KY_DAY', 'CUOC_GOI_THANH_VIEN', 'GHI_AM_CUOC_GOI']));
  });
});
