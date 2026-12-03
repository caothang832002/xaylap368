// M29-8 (docs/62 mục 7 số 10): gắn tin làm căn cứ — mã băm, tệp cùng mã băm, dòng thời gian,
// từ chối khi không có quyền ghi, nhật ký đã xác nhận, thu hồi bị khóa, lập mới không tạo hồ sơ.
import { randomInt, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256, uploadDir } from '../../app/server/src/attachments/attachments.controller.js';
import { evidenceTimelineNote, hashEvidenceSnapshot } from '../../app/server/src/chat/chat-evidence-snapshot.js';
import { encodeSolidPng } from '../../app/server/src/overview/field-photo-thumbnail.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

describe('M29-8: mã băm bản chụp', () => {
  it('cùng nội dung thì cùng mã băm, đổi một khóa thì khác', () => {
    const snapshot = {
      cuocTroChuyenId: 'c',
      nguoiGuiId: 'u',
      nguoiGui: 'An',
      gioMayChu: '2026-12-04T03:00:00.000Z',
      noiDung: 'Rỗ bê tông',
      viTri: null,
      tep: [{ tenTep: 'a.png', maBam: 'abc', kichThuoc: 3 }],
      tinTrich: null,
      giaTriChungCu: 'CHUA-DOI-CHIEU',
      ghiGio: 'Giờ do máy chủ phần mềm ghi',
    };
    const reordered = {
      ghiGio: snapshot.ghiGio,
      giaTriChungCu: snapshot.giaTriChungCu,
      tinTrich: snapshot.tinTrich,
      tep: snapshot.tep,
      viTri: snapshot.viTri,
      noiDung: snapshot.noiDung,
      gioMayChu: snapshot.gioMayChu,
      nguoiGui: snapshot.nguoiGui,
      nguoiGuiId: snapshot.nguoiGuiId,
      cuocTroChuyenId: snapshot.cuocTroChuyenId,
    };
    expect(hashEvidenceSnapshot(snapshot)).toBe(hashEvidenceSnapshot(reordered));
    expect(hashEvidenceSnapshot({ ...snapshot, noiDung: 'khác' })).not.toBe(hashEvidenceSnapshot(snapshot));
    expect(evidenceTimelineNote('An', new Date('2026-12-04T03:00:00.000Z'))).toBe('Căn cứ từ tin nhắn của An lúc 04/12/2026 10:00');
  });
});

describe.skipIf(!hasDatabase)('M29-8: gắn tin nhắn làm căn cứ', () => {
  let ctx: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let engineer: TestUser;
  let keeper: TestUser;
  let officer: TestUser;
  let outsider: TestUser;
  let conversationId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    projectId = await createProject(ctx.prisma, 'Dự án căn cứ giả lập');
    otherProjectId = await createProject(ctx.prisma, 'Dự án khác căn cứ giả lập');
    engineer = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    keeper = await createUser(ctx.prisma, [{ role: 'THU_KHO', projectId }]);
    officer = await createUser(ctx.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    outsider = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProjectId }]);
    await ctx.prisma.user.update({ where: { id: engineer.id }, data: { fullName: 'Kỹ sư căn cứ giả lập' } });
    await ctx.prisma.user.update({ where: { id: keeper.id }, data: { fullName: 'Thủ kho căn cứ giả lập' } });
    await ctx.prisma.user.update({ where: { id: officer.id }, data: { fullName: 'Hợp đồng căn cứ giả lập' } });
    const opened = await api(ctx.app, engineer).post('/lien-lac/nhom', {
      ten: 'Nhóm căn cứ giả lập',
      thanhVienIds: [keeper.id, officer.id],
    }).expect(201);
    conversationId = opened.body.id as string;
    await ctx.prisma.chatConversation.update({ where: { id: conversationId }, data: { projectId } });
  }, 60_000);

  afterAll(async () => {
    await ctx?.close();
  });

  async function send(user: TestUser, text: string): Promise<string> {
    const res = await api(ctx.app, user).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/tin`, {
      clientMessageId: randomUUID(),
      noiDung: text,
    }).expect(201);
    return res.body.id as string;
  }

  it('bài 10: băm khớp, tệp cùng mã băm, dòng thời gian, khóa thu hồi, từ chối quyền và nhật ký đã xác nhận, lập mới không tạo hồ sơ', async () => {
    const issue = await ctx.prisma.siteIssue.create({
      data: {
        projectId, seq: 1, number: uniq('TT'), kind: 'CHAT_LUONG', severity: 'NHE', title: 'Rỗ bê tông giả lập',
        location: 'Trụ T1', responsibleName: 'Tổ giả lập', dueDate: new Date('2026-12-20T00:00:00.000Z'), createdById: engineer.id,
      },
    });
    const otherIssue = await ctx.prisma.siteIssue.create({
      data: {
        projectId: otherProjectId, seq: 1, number: uniq('TT'), kind: 'CHAT_LUONG', severity: 'NHE', title: 'Tồn tại dự án khác',
        location: 'Xa', responsibleName: 'Tổ khác', dueDate: new Date('2026-12-20T00:00:00.000Z'), createdById: outsider.id,
      },
    });
    const draft = await ctx.prisma.siteDiary.create({
      data: {
        projectId, date: new Date('2026-12-04T00:00:00.000Z'), shift: 'CA_NGAY', authorId: engineer.id, status: 'NHAP',
        generalNote: 'Nháp nhật ký giả lập', syncKey: randomUUID(),
      },
    });
    const confirmed = await ctx.prisma.siteDiary.create({
      data: {
        projectId, date: new Date('2026-12-03T00:00:00.000Z'), shift: 'CA_NGAY', authorId: engineer.id, status: 'DA_XAC_NHAN',
        generalNote: 'Nhật ký đã xác nhận giả lập', syncKey: randomUUID(),
      },
    });
    const rfi = await ctx.prisma.rfi.create({
      data: {
        projectId, seq: 1, number: uniq('RFI'), subject: 'Câu hỏi giả lập', assigneeName: 'Tư vấn giả lập',
        dueDate: new Date('2026-12-20T00:00:00.000Z'), createdById: engineer.id,
      },
    });
    const submittal = await ctx.prisma.submittal.create({
      data: {
        projectId, seq: 1, number: uniq('DT'), kind: 'VAT_LIEU', title: 'Đề trình giả lập', recipientName: 'Giám sát giả lập',
        createdById: engineer.id,
      },
    });
    const investor = await createPartner(ctx.prisma, 'Chủ đầu tư căn cứ giả lập', ['CHU_DAU_TU']);
    const self = await createPartner(ctx.prisma, 'Nhà thầu căn cứ giả lập', ['THANH_VIEN_LIEN_DANH'], true);
    const contract = await ctx.prisma.contract.create({
      data: {
        projectId, direction: 'NHAN_THAU', number: uniq('HD'), signedDate: new Date('2026-01-10T00:00:00.000Z'),
        partyAId: investor.id, partyBId: self.id, value: 1_000_000n,
      },
    });
    const change = await ctx.prisma.contractChange.create({
      data: {
        projectId, contractId: contract.id, seq: 1, number: uniq('PS'), kind: 'PHAT_SINH', title: 'Phát sinh giả lập',
        origin: 'DIEU_KIEN_HIEN_TRUONG', eventDate: new Date('2026-12-01T00:00:00.000Z'), status: 'NHAP', isSubcontract: false,
        createdById: officer.id,
      },
    });
    const submitted = await ctx.prisma.contractChange.create({
      data: {
        projectId, contractId: contract.id, seq: 2, number: uniq('PS'), kind: 'PHAT_SINH', title: 'Phát sinh đã trình',
        origin: 'DIEU_KIEN_HIEN_TRUONG', eventDate: new Date('2026-12-02T00:00:00.000Z'), status: 'CHO_DUYET', isSubcontract: false,
        createdById: officer.id,
      },
    });
    const task = await ctx.prisma.workTask.create({
      data: {
        seq: randomInt(1_000_000_000, 2_000_000_000), number: uniq('CV'), title: 'Việc căn cứ giả lập',
        assignerId: officer.id, assigneeId: engineer.id, projectId, originalDueAt: new Date('2026-12-20T00:00:00.000Z'),
        effectiveDueAt: new Date('2026-12-20T00:00:00.000Z'), needsResultApproval: false, status: 'DANG_LAM',
      },
    });
    const folder = await ctx.prisma.projectFolder.create({ data: { projectId, name: 'Thư mục căn cứ giả lập' } });
    const document = await ctx.prisma.projectDocument.create({
      data: { projectId, folderId: folder.id, name: 'Biên bản căn cứ giả lập', documentNumber: uniq('VB'), createdById: engineer.id },
    });
    const version = await ctx.prisma.projectDocumentVersion.create({
      data: { projectId, documentId: document.id, versionNumber: 1, uploadedById: engineer.id },
    });

    const counts = async () => ({
      tonTai: await ctx.prisma.siteIssue.count({ where: { projectId } }),
      nhatKy: await ctx.prisma.siteDiary.count({ where: { projectId } }),
      hoiDap: await ctx.prisma.rfi.count({ where: { projectId } }),
      deTrinh: await ctx.prisma.submittal.count({ where: { projectId } }),
      thayDoi: await ctx.prisma.contractChange.count({ where: { projectId } }),
      viec: await ctx.prisma.workTask.count({ where: { projectId } }),
      taiLieu: await ctx.prisma.projectDocument.count({ where: { projectId } }),
    });
    const before = await counts();

    const photo = await api(ctx.app, engineer).upload(
      `/lien-lac/cuoc-tro-chuyen/${conversationId}/tep`,
      encodeSolidPng(8, 8),
      'ro-be-tong.png',
      { clientMessageId: randomUUID(), noiDung: 'Ảnh rỗ bê tông giả lập' },
    ).expect(201);
    const photoId = photo.body.id as string;
    const first = await send(engineer, 'Tin liền một');
    const second = await send(engineer, 'Tin liền hai');
    const third = await send(engineer, 'Tin liền ba');

    const listed = await api(ctx.app, engineer).get(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu/doi-tuong?loai=TON_TAI&tim=ro be tong`).expect(200);
    expect(listed.body.doiTuong.some((row: { id: string }) => row.id === issue.id)).toBe(true);
    const keeperList = await api(ctx.app, keeper).get(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu/doi-tuong?loai=TON_TAI`).expect(200);
    expect(keeperList.body.doiTuong).toEqual([]);
    const preview = await api(ctx.app, engineer).get(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu/xem-truoc?tinIds=${photoId}`).expect(200);
    expect(preview.body.giaTriChungCu).toBe('CHUA-DOI-CHIEU');
    expect(preview.body.ghiGio).toBe('Giờ do máy chủ phần mềm ghi');
    const lapMoi = await api(ctx.app, engineer).get(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu/lap-moi?loai=NHAT_KY&tinIds=${first}`).expect(200);
    expect(lapMoi.body.duongDan).toBe(`du-an/${projectId}/nhat-ky/lap`);
    expect(lapMoi.body.giaTriChungCu).toBe('CHUA-DOI-CHIEU');
    expect(lapMoi.body.tieuDe).toBe('Tin liền một');
    expect(await counts()).toEqual(before);
    expect(await ctx.prisma.chatEvidenceLink.count({ where: { messageId: photoId } })).toBe(0);

    const systemsBefore = await ctx.prisma.chatMessage.count({ where: { conversationId, kind: 'HE_THONG' } });
    const linked = await api(ctx.app, engineer).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu`, {
      tinIds: [photoId], loai: 'TON_TAI', doiTuongId: issue.id, ghiChu: 'Ghi chú giả lập',
    }).expect(201);
    expect(linked.body.canCu).toHaveLength(1);
    expect(linked.body.tin.loai).toBe('HE_THONG');
    expect(await ctx.prisma.chatMessage.count({ where: { conversationId, kind: 'HE_THONG' } })).toBe(systemsBefore + 1);

    const row = await ctx.prisma.chatEvidenceLink.findFirstOrThrow({ where: { messageId: photoId, targetId: issue.id } });
    expect(row.snapshotHash).toBe(hashEvidenceSnapshot(row.snapshot));
    expect(row.snapshotHash).toBe(preview.body.tin[0].maBam);
    expect(row.note).toBe('Ghi chú giả lập');
    const chatFile = await ctx.prisma.attachment.findFirstOrThrow({ where: { entityType: 'ChatMessage', entityId: photoId } });
    const copy = await ctx.prisma.attachment.findFirstOrThrow({ where: { entityType: 'SiteIssue', entityId: issue.id } });
    expect(copy.sha256).toBe(chatFile.sha256);
    expect(copy.storageKey).toBe(chatFile.storageKey);
    expect(sha256(await readFile(join(uploadDir(), copy.storageKey)))).toBe(copy.sha256);

    const photoRow = await ctx.prisma.chatMessage.findUniqueOrThrow({ where: { id: photoId } });
    const sender = await ctx.prisma.user.findUniqueOrThrow({ where: { id: engineer.id }, select: { fullName: true } });
    const sentence = evidenceTimelineNote(sender.fullName, photoRow.createdAt);
    const detail = await api(ctx.app, engineer).get(`/ton-tai/${issue.id}`).expect(200);
    expect(detail.body.lichSu.some((line: { ghiChu: string | null }) => line.ghiChu === sentence)).toBe(true);
    expect(photoRow.evidenceLocked).toBe(true);
    expect(photoRow.body).toBe('Ảnh rỗ bê tông giả lập');

    const recalled = await api(ctx.app, engineer).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/tin/${photoId}/thu-hoi`).expect(400);
    expect(recalled.body.message).toBe('Tin đã gắn căn cứ nên không thu hồi được.');
    const still = await ctx.prisma.chatMessage.findUniqueOrThrow({ where: { id: photoId } });
    expect(still.recalledAt).toBeNull();
    expect(still.body).toBe('Ảnh rỗ bê tông giả lập');

    const again = await api(ctx.app, engineer).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu`, {
      tinIds: [photoId], loai: 'TON_TAI', doiTuongId: issue.id,
    }).expect(409);
    expect(again.body.message).toBe('Tin này đã gắn vào đối tượng này.');

    const denied = await api(ctx.app, keeper).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu`, {
      tinIds: [second], loai: 'TON_TAI', doiTuongId: issue.id,
    }).expect(403);
    expect(denied.body.message).toContain('TON_TAI_MO');
    const missing = await api(ctx.app, outsider).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu`, {
      tinIds: [second], loai: 'TON_TAI', doiTuongId: issue.id,
    }).expect(403);
    expect(missing.body.message).toBe('Bạn không ở trong cuộc trò chuyện này.');
    const wrongProject = await api(ctx.app, engineer).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu`, {
      tinIds: [second], loai: 'TON_TAI', doiTuongId: otherIssue.id,
    }).expect(404);
    expect(wrongProject.body.message).toBe('Không tìm thấy đối tượng.');

    const lockedDiary = await api(ctx.app, engineer).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu`, {
      tinIds: [second], loai: 'NHAT_KY', doiTuongId: confirmed.id,
    }).expect(409);
    expect(lockedDiary.body.message).toBe('Nhật ký đã xác nhận không sửa đè được. Hãy lập bản đính chính.');
    const diaryLink = await api(ctx.app, engineer).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu`, {
      tinIds: [second], loai: 'NHAT_KY', doiTuongId: draft.id,
    }).expect(201);
    expect(diaryLink.body.canCu).toHaveLength(1);
    const diaryAudit = await ctx.prisma.auditLog.findFirstOrThrow({ where: { entityType: 'SiteDiary', entityId: draft.id, action: 'GAN_CAN_CU' } });
    const diaryNote = (diaryAudit.after as { ghiChu?: string }).ghiChu;
    const secondRow = await ctx.prisma.chatMessage.findUniqueOrThrow({ where: { id: second } });
    expect(diaryNote).toBe(evidenceTimelineNote(sender.fullName, secondRow.createdAt));

    const gap = await api(ctx.app, engineer).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu`, {
      tinIds: [first, third], loai: 'HOI_DAP', doiTuongId: rfi.id,
    }).expect(400);
    expect(gap.body.message).toBe('Chỉ gắn được các tin liên tiếp.');
    // Tin hai đã gắn nhật ký, vẫn gắn được sang hỏi đáp. Hai tin này đứng liền nhau.
    const consecutive = await api(ctx.app, engineer).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu`, {
      tinIds: [first, second], loai: 'HOI_DAP', doiTuongId: rfi.id,
    }).expect(201);
    expect(consecutive.body.canCu).toHaveLength(2);
    expect(consecutive.body.tin.noiDung).toContain('Đã gắn 2 tin làm căn cứ');

    await api(ctx.app, engineer).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu`, {
      tinIds: [third], loai: 'DE_TRINH', doiTuongId: submittal.id,
    }).expect(201);
    const subAudit = await ctx.prisma.auditLog.findFirst({ where: { entityType: 'Submittal', entityId: submittal.id, action: 'GAN_CAN_CU' } });
    expect(subAudit).toBeTruthy();

    const taskDenied = await api(ctx.app, keeper).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu`, {
      tinIds: [third], loai: 'CONG_VIEC', doiTuongId: task.id,
    }).expect(403);
    expect(taskDenied.body.message).toBe('Chỉ người liên quan được gắn căn cứ vào việc này.');
    const taskText = await send(engineer, 'Tin việc');
    await api(ctx.app, engineer).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu`, {
      tinIds: [taskText], loai: 'CONG_VIEC', doiTuongId: task.id,
    }).expect(201);
    const event = await ctx.prisma.workTaskEvent.findFirstOrThrow({ where: { taskId: task.id, kind: 'BINH_LUAN' } });
    const taskMessage = await ctx.prisma.chatMessage.findUniqueOrThrow({ where: { id: taskText } });
    expect(event.content).toBe(evidenceTimelineNote(sender.fullName, taskMessage.createdAt));

    const docText = await send(engineer, 'Tin tài liệu');
    await api(ctx.app, engineer).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu`, {
      tinIds: [docText], loai: 'TAI_LIEU_KHO', doiTuongId: document.id,
    }).expect(201);
    const docCopy = await ctx.prisma.attachment.findFirst({ where: { entityType: 'ProjectDocumentVersion', entityId: version.id } });
    expect(docCopy).toBeNull();
    const docAudit = await ctx.prisma.auditLog.findFirst({ where: { entityType: 'ProjectDocument', entityId: document.id, action: 'GAN_CAN_CU' } });
    expect(docAudit).toBeTruthy();

    const changeText = await send(officer, 'Tin thay đổi');
    await api(ctx.app, officer).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu`, {
      tinIds: [changeText], loai: 'THAY_DOI_HOP_DONG', doiTuongId: change.id,
    }).expect(201);
    const blockedChange = await api(ctx.app, officer).post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu`, {
      tinIds: [await send(officer, 'Tin thay đổi đã trình')], loai: 'THAY_DOI_HOP_DONG', doiTuongId: submitted.id,
    }).expect(409);
    expect(blockedChange.body.message).toBe('Chỉ gắn căn cứ vào thay đổi đang nháp.');

    expect(await counts()).toEqual(before);
  }, 120_000);
});
