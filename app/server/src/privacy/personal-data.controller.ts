// M8-3 (docs/46 mục M8; PL-17 — CHUA-DOI-CHIEU): bảng kê dữ liệu cá nhân, xuất và xóa theo yêu cầu của chủ thể dữ liệu.
// - Chỉ người có quyền DU_LIEU_CA_NHAN_QUAN_LY TOÀN CÔNG TY dùng được (mặc định: quản trị, pháp chế — chờ 368 chốt).
//   Tài khoản ngoài bị chặn từ cổng (không có @ExternalAllowed).
// - XÓA không xóa chứng từ: phần pháp luật, hồ sơ công trình buộc lưu được GIỮ và ĐÁNH DẤU (đếm theo từng bảng, kèm lý do);
//   phần còn lại bị xóa hoặc ẩn danh. Cách chia theo cấu hình ở personal-data.ts. Không khôi phục được.
// - Mỗi lần xuất, xóa ghi một dòng vào sổ PersonalDataRequest (chỉ thêm), vết thao tác và nhật ký truy cập.
import { randomBytes } from 'node:crypto';
import { Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Post } from '@nestjs/common';
import { z } from 'zod';
import { AccessLogService } from '../access/access-log.service.js';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { hashPassword } from '../auth/password.js';
import { toAuditJson, writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { Prisma } from '../generated/prisma/client.js';
import { syncRemovedUser } from '../chat/chat-groups.js';
import { removeStoredFile } from '../chat/chat-files.js';
import { eraseFacePhotosOf } from '../labor/face-photo.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ERASED_USER_NAME, ERASURE_HANDLING_LABELS, KEY_PERSONNEL_ERASED_FIELDS, mayAnonymizeUser, PERSONAL_DATA_INVENTORY, PERSONAL_DATA_LEGAL_STATUS, splitReference, SUBJECT_KIND_LABELS, subjectLabel,
  USER_DOCUMENT_REFERENCES, USER_REFERENCES_APPEND_ONLY, type ReferenceCount,
} from './personal-data.js';

const SubjectInput = z.object({
  loaiChuThe: z.enum(['NGUOI_DUNG', 'NHAN_SU_CHU_CHOT']),
  chuTheId: zUuid,
  canCu: z.string().trim().min(5, 'Cần ghi căn cứ: văn bản hoặc thư yêu cầu của chủ thể dữ liệu (số, ngày).').max(500),
});
type Subject = z.infer<typeof SubjectInput>;

/** M29-11 (docs/62 mục 4.9): nội dung thay vào tin đã gửi khi xóa theo yêu cầu. */
export const ERASED_MESSAGE_TEXT = 'Tin nhắn của người dùng đã xóa';
const EVIDENCE_KEEP_REASON = 'Tin đã gắn làm căn cứ cho hồ sơ (PL-17, PL-16): giữ nguyên nội dung, có lý do.';

const KEEP_REASON = 'Chứng từ, hồ sơ công trình hoặc vết kiểm soát phải lưu: giữ nguyên, chỉ đánh dấu (căn cứ cụ thể chờ pháp chế 368 xác nhận).';

type CountDelegate = { count(args: { where: Record<string, string> }): Promise<number> };

@Controller()
export class PersonalDataController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessLog: AccessLogService,
  ) {}

  /** Bảng kê dữ liệu cá nhân hệ thống giữ: nhóm, bảng và cột, mục đích, thời hạn lưu, cách xử lý khi có yêu cầu xóa. */
  @Get('du-lieu-ca-nhan/bang-ke')
  inventory(@CurrentUser() me: UserContext) {
    requirePermission(me, 'DU_LIEU_CA_NHAN_QUAN_LY', null);
    return {
      trangThaiDoiChieu: PERSONAL_DATA_LEGAL_STATUS,
      ghiChu: 'Bảng kê do phần mềm tự liệt kê theo cấu trúc dữ liệu; mục đích, thời hạn lưu và cách xử lý khi xóa là mặc định tạm, chờ pháp chế 368 đối chiếu văn bản gốc.',
      nhom: PERSONAL_DATA_INVENTORY.map((e) => ({ ...e, tenChuThe: SUBJECT_KIND_LABELS[e.chuThe], tenKhiXoa: ERASURE_HANDLING_LABELS[e.khiXoa] })),
    };
  }

  /**
   * M8-9: danh sách chủ thể để chọn khi xử lý yêu cầu (người dùng, nhân sự chủ chốt) — người có quyền dữ liệu cá nhân (ví dụ pháp chế)
   * không nhất thiết có quyền quản lý người dùng hay vào từng dự án. Chỉ trả phần đủ để nhận ra đúng người và biết đã xử lý xóa
   * chưa; không trả lý lịch, quyền. Lượt xem vào nhật ký truy cập (sensitive-routes.ts, nhóm hồ sơ nhân sự).
   */
  @Get('du-lieu-ca-nhan/chu-the')
  async subjects(@CurrentUser() me: UserContext) {
    requirePermission(me, 'DU_LIEU_CA_NHAN_QUAN_LY', null);
    const [users, people, projects] = await Promise.all([
      this.prisma.user.findMany({ select: { id: true, username: true, fullName: true, active: true, external: true, personalDataErasedAt: true }, orderBy: { username: 'asc' } }),
      this.prisma.keyPersonnel.findMany({ select: { id: true, personName: true, role: true, projectId: true, personalDataErasedAt: true }, orderBy: [{ personName: 'asc' }, { id: 'asc' }] }),
      this.prisma.project.findMany({ select: { id: true, code: true } }),
    ]);
    return {
      nguoiDung: users.map((u) => ({ id: u.id, tenDangNhap: u.username, hoTen: u.fullName, dangHoatDong: u.active, taiKhoanNgoai: u.external, daXuLyXoaLuc: u.personalDataErasedAt })),
      nhanSuChuChot: people.map((p) => ({ id: p.id, hoTen: p.personName, viTri: p.role, duAnId: p.projectId, maDuAn: projects.find((x) => x.id === p.projectId)?.code ?? null, daXuLyXoaLuc: p.personalDataErasedAt })),
    };
  }

  /** Sổ các lần đã xử lý yêu cầu xuất, xóa (mới nhất trước). */
  @Get('du-lieu-ca-nhan/yeu-cau')
  async requests(@CurrentUser() me: UserContext) {
    requirePermission(me, 'DU_LIEU_CA_NHAN_QUAN_LY', null);
    const rows = await this.prisma.personalDataRequest.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
    const handlers = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.handledById))] } }, select: { id: true, fullName: true } });
    return rows.map((r) => ({
      id: r.id, loai: r.kind, loaiChuThe: r.subjectType, chuTheId: r.subjectId, chuThe: subjectLabel(r.subjectType, r.subjectId), canCu: r.basis, ketQua: r.result,
      nguoiXuLy: handlers.find((h) => h.id === r.handledById)?.fullName ?? null, luc: r.createdAt,
    }));
  }

  /**
   * Xuất dữ liệu cá nhân hệ thống giữ về một chủ thể (để trả cho chính chủ thể theo yêu cầu). Lượt xuất vào nhật ký truy cập
   * (đường dẫn khai báo ở sensitive-routes.ts, nhóm hồ sơ nhân sự).
   */
  @Post('du-lieu-ca-nhan/xuat')
  async export(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'DU_LIEU_CA_NHAN_QUAN_LY', null);
    const input = parseInput(SubjectInput, body);
    const data = input.loaiChuThe === 'NGUOI_DUNG' ? await this.exportUser(input.chuTheId) : await this.exportPersonnel(input.chuTheId);
    const request = await this.prisma.$transaction(async (tx) => {
      const row = await tx.personalDataRequest.create({ data: { kind: 'XUAT', subjectType: input.loaiChuThe, subjectId: input.chuTheId, basis: input.canCu, handledById: me.userId, result: toAuditJson({ soNhom: data.duLieu.length }) ?? {} } });
      await writeAudit(tx, { entityType: 'PersonalDataRequest', entityId: row.id, action: 'XUAT_DU_LIEU_CA_NHAN', projectId: null, userId: me.userId, after: { loaiChuThe: input.loaiChuThe, chuTheId: input.chuTheId, canCu: input.canCu } });
      return row;
    });
    return { yeuCauId: request.id, loaiChuThe: input.loaiChuThe, chuTheId: input.chuTheId, xuatLuc: request.createdAt, trangThaiDoiChieu: PERSONAL_DATA_LEGAL_STATUS, ...data };
  }

  /**
   * Xóa dữ liệu cá nhân theo yêu cầu của chủ thể. KHÔNG xóa chứng từ: phần buộc lưu được giữ và đánh dấu trong kết quả.
   * Không tự xóa dữ liệu của chính mình; mỗi chủ thể chỉ xử lý xóa một lần.
   */
  @Post('du-lieu-ca-nhan/xoa')
  async erase(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'DU_LIEU_CA_NHAN_QUAN_LY', null);
    const input = parseInput(SubjectInput, body);
    const result = input.loaiChuThe === 'NGUOI_DUNG' ? await this.eraseUser(me, input) : await this.erasePersonnel(me, input);
    return { loaiChuThe: input.loaiChuThe, chuTheId: input.chuTheId, chuThe: subjectLabel(input.loaiChuThe, input.chuTheId), trangThaiDoiChieu: PERSONAL_DATA_LEGAL_STATUS, ...result };
  }

  // ------------------------------------------------------------ Người dùng

  private async userOr404(id: string) {
    const user = await this.prisma.user.findUnique({ where: { id }, include: { roles: true, grants: true, partner: { select: { name: true } } } });
    if (!user) throw new NotFoundException('Không tìm thấy người dùng.');
    return user;
  }

  /** Đếm số dòng trỏ tới người này ở từng cột trong danh sách (đọc không qua lớp lọc dự án: chỉ đếm, không trả nội dung). */
  private async countReferences(references: readonly string[], userId: string): Promise<ReferenceCount[]> {
    const out: ReferenceCount[] = [];
    for (const reference of references) {
      const { model, delegate, field } = splitReference(reference);
      const soDong = await (this.prisma as unknown as Record<string, CountDelegate>)[delegate].count({ where: { [field]: userId } });
      out.push({ bang: model, truong: field, soDong });
    }
    return out;
  }

  private async exportUser(id: string) {
    const user = await this.userOr404(id);
    const [documents, appendOnly, logins] = await Promise.all([
      this.countReferences(USER_DOCUMENT_REFERENCES, id),
      this.countReferences(USER_REFERENCES_APPEND_ONLY, id),
      this.prisma.accessLog.findMany({ where: { userId: id }, orderBy: { at: 'desc' }, take: 200, select: { at: true, kind: true, category: true, path: true } }),
    ]);
    return {
      duLieu: [
        { nhom: 'TAI_KHOAN', noiDung: { tenDangNhap: user.username, hoTen: user.fullName, dangHoatDong: user.active, taiKhoanNgoai: user.external, doiTac: user.partner?.name ?? null, taoLuc: user.createdAt, hetHanMoi: user.expiresAt, daXuLyXoaLuc: user.personalDataErasedAt } },
        { nhom: 'PHAN_QUYEN', noiDung: { vaiTro: user.roles.map((r) => ({ vaiTro: r.role, duAnId: r.projectId })), quyenCapRieng: user.grants.map((g) => ({ quyen: g.permission, duAnId: g.projectId })) } },
        { nhom: 'NHAT_KY_TRUY_CAP', noiDung: { soDong: appendOnly.find((r) => r.bang === 'AccessLog')?.soDong ?? 0, gan200DongMoiNhat: logins.map((l) => ({ luc: l.at, loai: l.kind, nhom: l.category, duongDan: l.path })) } },
        // Chứng từ người này lập, duyệt, ký: chỉ trả SỐ LƯỢNG theo bảng. Nội dung chứng từ là hồ sơ của công trình, không phải dữ liệu riêng của chủ thể.
        { nhom: 'VET_VA_CHUNG_TU', noiDung: { thamChieu: documents.filter((r) => r.soDong > 0) } },
        // M29-11 (docs/62 mục 4.9): tin người này GỬI và danh sách cuộc gọi. Không xuất tin của người khác.
        { nhom: 'LIEN_LAC', noiDung: await this.exportChat(id) },
      ],
    };
  }

  private async exportChat(userId: string) {
    const sent = await this.prisma.chatMessage.findMany({
      where: { senderId: userId, kind: { not: 'HE_THONG' } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, conversationId: true, kind: true, body: true, latitude: true, longitude: true, locationLabel: true, createdAt: true, recalledAt: true },
    });
    const files = sent.length
      ? await this.prisma.attachment.findMany({ where: { entityType: 'ChatMessage', entityId: { in: sent.map((m) => m.id) } }, select: { entityId: true, fileName: true } })
      : [];
    const visits = await this.prisma.callParticipant.findMany({
      where: { userId },
      select: { joinedAt: true, declinedAt: true, session: { select: { id: true, kind: true, status: true, startedAt: true, endedAt: true, startedById: true, conversationId: true } } },
      orderBy: { invitedAt: 'asc' },
    });
    const calls = new Map<string, { id: string; loai: string; trangThai: string; batDau: Date; ketThuc: Date | null; laNguoiGoi: boolean; daVao: boolean; daTuChoi: boolean; cuocTroChuyenId: string }>();
    for (const visit of visits) {
      const row = visit.session;
      const prev = calls.get(row.id);
      calls.set(row.id, {
        id: row.id, loai: row.kind, trangThai: row.status, batDau: row.startedAt, ketThuc: row.endedAt, laNguoiGoi: row.startedById === userId,
        daVao: (prev?.daVao ?? false) || visit.joinedAt !== null, daTuChoi: (prev?.daTuChoi ?? false) || visit.declinedAt !== null, cuocTroChuyenId: row.conversationId,
      });
    }
    return {
      tinDaGui: sent.map((m) => ({
        cuocTroChuyenId: m.conversationId, loai: m.kind, luc: m.createdAt, daThuHoi: m.recalledAt !== null, noiDung: m.body,
        viTri: m.latitude !== null && m.longitude !== null ? { viDo: m.latitude.toString(), kinhDo: m.longitude.toString(), nhan: m.locationLabel } : null,
        tep: files.filter((f) => f.entityId === m.id).map((f) => f.fileName),
      })),
      cuocGoi: [...calls.values()],
    };
  }

  private async eraseUser(me: UserContext, input: Subject) {
    const user = await this.userOr404(input.chuTheId);
    if (user.id === me.userId) throw new ForbiddenException('Không tự xử lý yêu cầu xóa dữ liệu của chính mình; hãy để người khác có quyền thực hiện.');
    if (user.personalDataErasedAt) throw new ConflictException('Dữ liệu cá nhân của người này đã được xử lý xóa trước đó.');
    const projectIds = [...new Set(user.roles.map((role) => role.projectId).filter((projectId): projectId is string => Boolean(projectId)))];
    const employee = await this.prisma.employee.findUnique({ where: { userId: user.id }, select: { orgUnitId: true } });
    const documents = await this.countReferences(USER_DOCUMENT_REFERENCES, user.id);
    const appendOnly = await this.countReferences(USER_REFERENCES_APPEND_ONLY, user.id);
    const anonymize = mayAnonymizeUser(documents);
    const retained = [...documents, ...appendOnly].filter((r) => r.soDong > 0).map((r) => ({ ...r, lyDo: KEEP_REASON }));
    // Mật khẩu: thay bằng băm của chuỗi ngẫu nhiên bỏ đi — không ai đăng nhập lại được bằng tài khoản này.
    const deadPassword = await hashPassword(randomBytes(32).toString('hex'));
    // M29-11 (docs/62 mục 4.9): tin đã gửi được thay nội dung, trừ tin đã gắn căn cứ (giữ có lý do).
    const sentWhere = { senderId: user.id, kind: { not: 'HE_THONG' as const }, recalledAt: null };
    const chatTargets = (await this.prisma.chatMessage.findMany({
      where: { ...sentWhere, evidenceLocked: false, evidenceLinks: { none: {} } }, select: { id: true },
    })).map((m) => m.id);
    const chatKept = await this.prisma.chatMessage.count({ where: { ...sentWhere, OR: [{ evidenceLocked: true }, { evidenceLinks: { some: {} } }] } });
    const chatFiles = chatTargets.length
      ? await this.prisma.attachment.findMany({ where: { entityType: 'ChatMessage', entityId: { in: chatTargets } }, select: { storageKey: true } })
      : [];

    // M33-1 (docs/68): phiếu góp ý người này gửi (cả tin trong phiếu) và tin người này viết trong phiếu khác xóa hết, kèm tệp.
    const ownFeedback = (await this.prisma.feedback.findMany({ where: { reporterId: user.id }, select: { id: true } })).map((f) => f.id);
    const feedbackMessages = (await this.prisma.feedbackMessage.findMany({
      where: { OR: [{ authorId: user.id }, { feedbackId: { in: ownFeedback } }] }, select: { id: true },
    })).map((m) => m.id);
    const feedbackFileWhere = { OR: [{ entityType: 'GopY', entityId: { in: ownFeedback } }, { entityType: 'GopYTinNhan', entityId: { in: feedbackMessages } }] };
    const feedbackFiles = ownFeedback.length || feedbackMessages.length
      ? await this.prisma.attachment.findMany({ where: feedbackFileWhere, select: { storageKey: true } })
      : [];

    const outcome = await this.prisma.$transaction(async (tx) => {
      const roles = await tx.roleAssignment.deleteMany({ where: { userId: user.id } });
      if (feedbackFiles.length) await tx.attachment.deleteMany({ where: feedbackFileWhere });
      await tx.feedbackMessage.deleteMany({ where: { authorId: user.id } });
      await tx.feedback.deleteMany({ where: { reporterId: user.id } });
      const grants = await tx.permissionGrant.deleteMany({ where: { userId: user.id } });
      // M29-5 (docs/62 mục 4.9): đăng ký đẩy và lần đã gửi xóa hết. Không thêm nhóm vào kết quả — câu kết quả hiện tại đã khóa bởi bài kiểm thử M8-3.
      await tx.chatPushDelivery.deleteMany({ where: { userId: user.id } });
      await tx.pushSubscription.deleteMany({ where: { userId: user.id } });
      // docs/70: địa chỉ email/Zalo và nhật ký gửi kênh ngoài. Không thêm vào câu kết quả (bài M8-3 khóa câu đó).
      await tx.notificationOptIn.deleteMany({ where: { userId: user.id } });
      // VC-4: email nhận mã, khóa TOTP, mã khôi phục là dữ liệu của người này.
      await tx.userTwoFactor.deleteMany({ where: { userId: user.id } });
      await tx.twoFactorChallenge.deleteMany({ where: { userId: user.id } });
      // VC-4c: máy đã ghi nhớ (tên máy, thời điểm dùng) là dữ liệu của người này.
      await tx.trustedDevice.deleteMany({ where: { userId: user.id } });
      await tx.notificationDelivery.deleteMany({ where: { userId: user.id } });
      // M30-11 (docs/63 mục 4.10): đường dẫn lịch riêng xóa hết.
      await tx.calendarFeedToken.deleteMany({ where: { userId: user.id } });
      if (chatTargets.length) {
        await tx.attachment.deleteMany({ where: { entityType: 'ChatMessage', entityId: { in: chatTargets } } });
        await tx.chatMessage.updateMany({
          where: { id: { in: chatTargets }, evidenceLocked: false, evidenceLinks: { none: {} } },
          data: { kind: 'VAN_BAN', body: ERASED_MESSAGE_TEXT, searchText: null, latitude: null, longitude: null, accuracyMeters: null, locationLabel: null, replySnapshot: null, mentionUserIds: [], mentionAll: false },
        });
        // Trích dẫn tin của người này trong tin người khác: bỏ bản chụp nội dung.
        await tx.chatMessage.updateMany({ where: { replyToId: { in: chatTargets } }, data: { replySnapshot: null } });
      }
      // M22-1: trạng thái người xem ở trung tâm điều hành.
      await tx.attentionItemState.deleteMany({ where: { userId: user.id } });
      await tx.dailyBrief.deleteMany({ where: { userId: user.id } });
      await tx.dailyBriefSubscription.deleteMany({ where: { userId: user.id } });
      // M22-4: phiên hỏi đáp của trợ lý (lượt xóa theo phiên).
      await tx.assistantConversation.deleteMany({ where: { userId: user.id } });
      const notices = await tx.reminderNotification.deleteMany({ where: { userId: user.id } });
      const preferences = await tx.userTablePreference.deleteMany({ where: { userId: user.id } });
      const followers = await tx.projectFollower.deleteMany({ where: { userId: user.id } });
      await tx.user.update({
        where: { id: user.id },
        data: {
          active: false, passwordHash: deadPassword, personalDataErasedAt: new Date(), expiresAt: null,
          ...(anonymize ? { fullName: ERASED_USER_NAME, username: `da-xoa-${user.id.slice(0, 8)}-${randomBytes(3).toString('hex')}`, partnerId: null } : {}),
        },
      });
      const result = {
        daXoa: [
          { nhom: 'TAI_KHOAN', noiDung: 'Mật khẩu (đã hủy); tài khoản khóa vĩnh viễn' },
          { nhom: 'PHAN_QUYEN', noiDung: `${roles.count} vai trò, ${grants.count} quyền cấp riêng, ${notices.count} thông báo nhắc hạn, ${preferences.count} tùy chỉnh theo người, ${followers.count} lượt theo dõi dự án` },
        ],
        daAnDanhHoTen: anonymize,
        giuLai: [
          ...(anonymize ? [] : [{ bang: 'User', truong: 'fullName, username', soDong: 1, lyDo: 'Người này đã lập, duyệt hoặc ký chứng từ đang được giữ: giữ họ tên, tên đăng nhập để chứng từ còn truy được người thực hiện.' }]),
          ...retained,
          ...(chatKept > 0 ? [{ bang: 'ChatMessage', truong: 'body, tệp của tin đã gắn căn cứ', soDong: chatKept, lyDo: EVIDENCE_KEEP_REASON }] : []),
        ],
        // M29-11: không gộp vào daXoa (câu kết quả của nhóm cũ đã khóa bởi bài kiểm thử M8-3).
        lienLac: { soTinDaThayNoiDung: chatTargets.length, soTinGiuLaiCanCu: chatKept, dangKyDayDaXoa: true },
      };
      const row = await tx.personalDataRequest.create({ data: { kind: 'XOA', subjectType: 'NGUOI_DUNG', subjectId: user.id, basis: input.canCu, handledById: me.userId, result: toAuditJson(result) ?? {} } });
      await writeAudit(tx, { entityType: 'PersonalDataRequest', entityId: row.id, action: 'XOA_DU_LIEU_CA_NHAN', projectId: null, userId: me.userId, after: { loaiChuThe: 'NGUOI_DUNG', chuTheId: user.id, canCu: input.canCu, daAnDanhHoTen: anonymize, soBangGiuLai: result.giuLai.length } });
      return { yeuCauId: row.id, xuLyLuc: row.createdAt, ...result };
    });
    // CC-QR-1 (docs/76 mục 2): ảnh khuôn mặt chấm công xóa hết tệp; lượt chấm (chứng từ) còn lại. Không thêm vào câu kết quả (bài M8-3 khóa câu đó).
    await eraseFacePhotosOf(this.prisma, user.id, new Date());
    // Nhật ký truy cập: ghi mã người dùng, không ghi lại họ tên vừa xử lý.
    await this.accessLog.recordPermissionChange(me, 'XOA_DU_LIEU_CA_NHAN', { id: user.id, username: anonymize ? subjectLabel('NGUOI_DUNG', user.id) : user.username }, { yeuCauId: outcome.yeuCauId, daAnDanhHoTen: anonymize });
    await syncRemovedUser(this.prisma, { userId: user.id, projectIds, orgUnitId: employee?.orgUnitId ?? null, actorId: me.userId });
    for (const key of new Set([...chatFiles, ...feedbackFiles].map((f) => f.storageKey))) {
      if (await this.prisma.attachment.count({ where: { storageKey: key } })) continue;
      await removeStoredFile(key);
    }
    return outcome;
  }

  // ------------------------------------------------------------ Nhân sự chủ chốt

  private async personnelOr404(id: string) {
    const person = await this.prisma.keyPersonnel.findUnique({ where: { id } });
    if (!person) throw new NotFoundException('Không tìm thấy nhân sự chủ chốt.');
    return person;
  }

  private async exportPersonnel(id: string) {
    const person = await this.personnelOr404(id);
    const files = await this.prisma.attachment.findMany({ where: { entityType: 'KeyPersonnel', entityId: id }, select: { fileName: true, createdAt: true } });
    return {
      duLieu: [
        { nhom: 'NHAN_SU_HO_SO', noiDung: { duAnId: person.projectId, hoTen: person.personName, hoTenTrongHoSoDuThau: person.bidPersonName, viTri: person.role, quyetDinhGiao: person.assignmentDecision, linhVucChungChi: person.certField, hangChungChi: person.certGrade, soChungChi: person.certNumber, hanChungChi: person.certExpiry, ketLuanDanhGia: person.assessment, canCuDanhGia: person.evidence, daXuLyXoaLuc: person.personalDataErasedAt } },
        { nhom: 'NHAN_SU_LY_LICH', noiDung: { trinhDo: person.education, chuyenNganh: person.major, soThangKinhNghiem: person.experienceMonths, congTrinhDaLam: person.pastProjects } },
        { nhom: 'TEP_DINH_KEM', noiDung: { tep: files.map((f) => ({ ten: f.fileName, taiLenLuc: f.createdAt })) } },
      ],
    };
  }

  private async erasePersonnel(me: UserContext, input: Subject) {
    const person = await this.personnelOr404(input.chuTheId);
    if (person.personalDataErasedAt) throw new ConflictException('Dữ liệu cá nhân của người này đã được xử lý xóa trước đó.');
    const fileCount = await this.prisma.attachment.count({ where: { entityType: 'KeyPersonnel', entityId: person.id } });
    // Vết thao tác cũ (lúc tạo, sửa hồ sơ) có bản chụp giá trị trước – sau: bảng vết không sửa, nên phần này được giữ và báo rõ.
    const auditCount = await this.prisma.auditLog.count({ where: { entityType: 'KeyPersonnel', entityId: person.id } });
    return this.prisma.$transaction(async (tx) => {
      const cleared = Object.fromEntries(KEY_PERSONNEL_ERASED_FIELDS.map((f) => [f, f === 'pastProjects' ? Prisma.DbNull : null]));
      await tx.keyPersonnel.update({ where: { id: person.id }, data: { ...cleared, personalDataErasedAt: new Date() } });
      const result = {
        daXoa: [{ nhom: 'NHAN_SU_LY_LICH', noiDung: 'Trình độ, chuyên ngành, số tháng kinh nghiệm, danh sách công trình đã làm' }],
        daAnDanhHoTen: false,
        giuLai: [
          { bang: 'KeyPersonnel', truong: 'personName, bidPersonName, role, assignmentDecision, certField, certGrade, certNumber, certExpiry, assessment, evidence', soDong: 1, lyDo: 'Hồ sơ năng lực nhân sự chủ chốt của dự án theo hợp đồng, hồ sơ dự thầu: giữ nguyên, chỉ đánh dấu (căn cứ cụ thể chờ pháp chế 368 xác nhận).' },
          ...(fileCount > 0 ? [{ bang: 'Attachment', truong: 'tệp đính kèm của hồ sơ nhân sự', soDong: fileCount, lyDo: KEEP_REASON }] : []),
          ...(auditCount > 0 ? [{ bang: 'AuditLog', truong: 'vết tạo, sửa hồ sơ (có bản chụp giá trị cũ, kể cả phần lý lịch)', soDong: auditCount, lyDo: 'Bảng vết thao tác không sửa, không xóa. Cần pháp chế 368 quyết có phải xóa bản chụp trong vết không.' }] : []),
        ],
      };
      const row = await tx.personalDataRequest.create({ data: { kind: 'XOA', subjectType: 'NHAN_SU_CHU_CHOT', subjectId: person.id, basis: input.canCu, handledById: me.userId, result: toAuditJson(result) ?? {} } });
      // Vết thao tác gắn dự án của nhân sự; không chép lại phần lý lịch vừa xóa vào vết.
      await writeAudit(tx, { entityType: 'KeyPersonnel', entityId: person.id, action: 'XOA_DU_LIEU_CA_NHAN', projectId: person.projectId, userId: me.userId, after: { yeuCauId: row.id, canCu: input.canCu, daXoa: KEY_PERSONNEL_ERASED_FIELDS } });
      return { yeuCauId: row.id, xuLyLuc: row.createdAt, ...result };
    });
  }
}
