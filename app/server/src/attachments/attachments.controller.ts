// Tệp đính kèm (hợp đồng ký, phụ lục, thư bảo lãnh…), có mã băm SHA-256 để kiểm toàn vẹn (docs/40 mục 3).
// Tệp lưu ở thư mục UPLOAD_DIR (mặc định ./uploads); bản ghi đi qua lớp lọc phạm vi dự án.
import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Body,
  ConflictException,
  ForbiddenException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { AccessLogService } from '../access/access-log.service.js';
import { fileStore } from './file-store.js';
import { ExternalAllowed, externalAttachmentAllowed, externalFeatureOn, BEN_GIAM_SAT, BEN_THI_CONG_NGOAI } from '../access/external-access.js';
import type { Permission } from '../access/permissions.js';
import { can, type UserContext } from '../access/user-context.js';
import { documentFileVisible } from '../doc-store/access.js';
import { logConfidentialVersion } from '../doc-store/access-log.js';
import { cameraPhotoClass, canReadFieldPhoto, lookupCameraKinds } from '../overview/field-photos.js';
import { namingWarning } from '../completion/file-naming-check.js';
import { withNamingWarning } from '../completion/file-naming.js';
import { REPORT_SETTING_KEY, reportConfigOf } from '../reports/report-config.js';
import { canAccessSavedReportRun } from '../reports/reports.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  ANH_HIEN_TRUONG_SETTING_KEY,
  AnhHienTruongConfigInput,
  anhHienTruongConfig,
  CLIENT_CAPTURE_SOURCES,
  clockSkewSeconds,
  DEFAULT_ANH_HIEN_TRUONG_CONFIG,
  EVIDENCE_OWNERS,
  ownerState,
  photoTrustWarnings,
  siteDistanceM,
  stampImage,
  stampLines,
  syncEvidenceLock,
  TIMESTAMP_NOTE,
} from './field-evidence.js';

export const MAX_BYTES = 50 * 1024 * 1024;

/**
 * Tệp chỉ đọc qua bộ điều khiển riêng, không qua /tep chung: tin nhắn (M29-3, kiểm thành viên) và bản quét thẻ an toàn của người lao động
 * (M23-6b, EmployeeCertificate — dữ liệu cá nhân PL-17, đọc qua an-toan/chung-chi/:id/anh-the).
 */
// M28-2b: biên bản hủy tài liệu kho hồ sơ chỉ tải qua src/doc-store (người quản lý kho).
// M33-1: tệp góp ý (ảnh chụp màn hình có thể chứa dữ liệu cá nhân) chỉ tải qua src/feedback — người gửi hoặc đội hỗ trợ.
const PRIVATE_FILE_OWNERS = new Set(['ChatMessage', 'EmployeeCertificate', 'DocumentDisposalRequest', 'GopY', 'GopYTinNhan']);

// SX-12: thư mục tệp và kho S3 tùy chọn ở file-store.ts; giữ tên uploadDir ở đây vì nhiều phân hệ đang nhập từ tệp này.
export { uploadDir } from './file-store.js';

export function sha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

/**
 * Đối tượng được đính kèm tệp: cách tìm dự án của đối tượng (qua lớp lọc) và quyền cần để đính kèm.
 * Bảng mới cần đính kèm tệp thì bổ sung ở đây.
 */
const ATTACHABLE: Record<string, { permission: Permission | readonly Permission[]; projectOf(scoped: ScopedPrisma, id: string): Promise<string | null> }> = {
  Contract: {
    permission: 'HOP_DONG_SUA',
    projectOf: async (s, id) => (await s.contract.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  Guarantee: {
    permission: 'BAO_LANH_SUA',
    projectOf: async (s, id) => (await s.guarantee.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  // M24-8 (docs/57 mục 4.9; PL-44, PL-70 — CHUA-DOI-CHIEU): hồ sơ đánh giá tác động xử lý dữ liệu cá nhân và quy chế giám sát bằng camera
  // của một dự án (đối tượng = dòng CameraProjectLegal). Chỉ người cấu hình camera đính kèm.
  ...Object.fromEntries(
    ['CameraLegalDpia', 'CameraLegalRegulation'].map((entityType) => [
      entityType,
      {
        permission: 'CAMERA_CAU_HINH' as Permission,
        projectOf: async (s: ScopedPrisma, id: string) => (await s.cameraProjectLegal.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
      },
    ]),
  ),
  // M23-1 (docs/56 mục 3.1): tệp của tài liệu an toàn (và văn bản chấp thuận của bên ngoài).
  SafetyDocument: {
    permission: 'AN_TOAN_TAI_LIEU_SUA',
    projectOf: async (s, id) => (await s.safetyDocument.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  // M23-2 (docs/56 mục 3.2): ảnh buổi họp đầu ca, ảnh danh sách ký giấy, ảnh chữ ký người dự (chỉ dùng cho buổi họp — PL-17).
  SafetyBriefing: {
    permission: 'HOP_AN_TOAN_LAP',
    projectOf: async (s, id) => (await s.safetyBriefing.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  // M23-4 (docs/56 mục 3.4): ảnh có dấu của phiếu kiểm tra an toàn (ảnh từng mục không đạt).
  SafetyInspection: {
    permission: 'KIEM_TRA_AN_TOAN_LAP',
    // M31-2: bảng chung — phiếu chất lượng đính ảnh qua loại QualityInspection (quyền CHAT_LUONG_LAP).
    projectOf: async (s, id) => { const r = await s.fieldInspection.findUnique({ where: { id }, select: { projectId: true, domain: true } }); return r && r.domain !== 'CHAT_LUONG' ? r.projectId : null; },
  },
  // M23-5 (docs/56 mục 3.5): ảnh có dấu của sự cố (người báo, người xử lý).
  SafetyEvent: {
    permission: ['SU_CO_BAO', 'SU_CO_XU_LY'],
    projectOf: async (s, id) => (await s.safetyEvent.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  KeyPersonnel: {
    permission: 'NHAN_SU_SUA',
    projectOf: async (s, id) => (await s.keyPersonnel.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  Advance: {
    permission: 'TAM_UNG_SUA',
    projectOf: async (s, id) => (await s.advance.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  ContractVersion: {
    permission: 'HOP_DONG_SUA',
    projectOf: async (s, id) => (await s.contractVersion.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  // M3: tệp của biên bản nghiệm thu (bản quét, kết quả thí nghiệm, chứng chỉ vật liệu).
  // M3-3: người ký, người ghi nhận chữ ký của bên ngoài cũng đính kèm được bản quét, bản ký điện tử (PL-16).
  AcceptanceRecord: {
    permission: ['NGHIEM_THU_LAP', 'NGHIEM_THU_KY', 'NGHIEM_THU_GHI_NHAN_KY_NGOAI'],
    projectOf: async (s, id) => (await s.acceptanceRecord.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  // M10-1 (docs/46): tệp của đề trình và của từng vòng trình (hồ sơ trình, văn bản trả lời); tệp của phiếu hỏi đáp (bản vẽ,
  // ảnh, văn bản trả lời); ảnh tồn tại hiện trường ("SiteIssue") và ảnh sau sửa ("SiteIssueFix", cùng mã tồn tại).
  Submittal: {
    permission: ['DE_TRINH_LAP', 'DE_TRINH_TRA_LOI'],
    projectOf: async (s, id) => (await s.submittal.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  SubmittalRound: {
    permission: ['DE_TRINH_LAP', 'DE_TRINH_TRA_LOI'],
    projectOf: async (s, id) => (await s.submittalRound.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  Rfi: {
    permission: ['DE_TRINH_LAP', 'DE_TRINH_TRA_LOI'],
    projectOf: async (s, id) => (await s.rfi.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  SiteIssue: {
    permission: ['TON_TAI_MO', 'TON_TAI_SUA', 'TON_TAI_DONG'],
    projectOf: async (s, id) => (await s.siteIssue.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  SiteIssueFix: {
    permission: ['TON_TAI_SUA', 'TON_TAI_DONG'],
    projectOf: async (s, id) => (await s.siteIssue.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  // M27-3 (docs/58 mục F.4): văn bản ghi nhận hộ trạng thái của bên ngoài, gắn vào mã tồn tại, hỏi đáp hoặc đề trình.
  // Quyền ghi trạng thái vẫn kiểm lại theo loại đối tượng ở party-status.controller.ts.
  PartyStatusEvidence: {
    permission: ['TON_TAI_SUA', 'DE_TRINH_LAP', 'DE_TRINH_TRA_LOI'],
    projectOf: async (s, id) => (await s.siteIssue.findUnique({ where: { id }, select: { projectId: true } }))?.projectId
      ?? (await s.rfi.findUnique({ where: { id }, select: { projectId: true } }))?.projectId
      ?? (await s.submittal.findUnique({ where: { id }, select: { projectId: true } }))?.projectId
      ?? null,
  },
  // M6-1 (docs/46; PL-05): tệp của một mục hồ sơ hoàn thành (tài liệu chưa có nguồn tự gom, bản quét).
  CompletionItem: {
    permission: 'HO_SO_HOAN_THANH_SUA',
    projectOf: async (s, id) => (await s.completionItem.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  // M6-2 (docs/46; PL-06): chứng từ của một lô vật liệu, mỗi loại một đối tượng đính kèm (cùng mã hồ sơ lô).
  ...Object.fromEntries(
    ['MaterialDocOrigin', 'MaterialDocQuality', 'MaterialDocTest', 'MaterialDocConformity'].map((entityType) => [
      entityType,
      {
        permission: 'HO_SO_VAT_LIEU_SUA' as Permission,
        projectOf: async (s: ScopedPrisma, id: string) => (await s.materialDossier.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
      },
    ]),
  ),
  // docs/70: ảnh gắn với một ghim trên bản vẽ (tồn tại hoặc hỏi đáp).
  DrawingPin: {
    permission: ['BAN_VE_SUA', 'TON_TAI_MO', 'DE_TRINH_LAP'],
    projectOf: async (s, id) => (await s.drawingPin.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  // M6-2 (PL-07): tệp của một phiên bản bản vẽ. Chỉ đính kèm được khi phiên bản còn nháp — bản đã duyệt giữ nguyên.
  // VC-1: phiên bản đang ở trạng thái Chia sẻ (đã gửi xem xét) cũng khóa tệp; trả về Đang soạn mới thêm bớt được.
  DrawingRevision: {
    permission: 'BAN_VE_SUA',
    projectOf: async (s, id) => (await s.drawingRevision.findFirst({ where: { id, status: 'NHAP', sharedAt: null }, select: { projectId: true } }))?.projectId ?? null,
  },
  // M7-3 (docs/46 mục M7): bản quét hợp đồng bảo hiểm (PL-12), giấy chứng nhận kiểm định của thiết bị (PL-11), văn bản xác nhận
  // hoàn thành bảo hành và biên bản sửa chữa (PL-19).
  InsurancePolicy: {
    permission: 'BAO_HIEM_SUA',
    projectOf: async (s, id) => (await s.insurancePolicy.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  Equipment: {
    permission: 'THIET_BI_SUA',
    projectOf: async (s, id) => (await s.equipment.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  Warranty: {
    permission: ['BAO_HANH_SUA', 'BAO_HANH_XAC_NHAN'],
    projectOf: async (s, id) => (await s.warranty.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  // M11-1 (docs/47 mục 3, 4.1): tệp của thay đổi hợp đồng (ảnh hiện trường, văn bản thông báo, quyết định của bên giao thầu).
  ContractChange: {
    permission: ['THAY_DOI_LAP', 'THAY_DOI_LAP_NHAP', 'THAY_DOI_GHI_KET_QUA'],
    projectOf: async (s, id) => (await s.contractChange.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  // M2: ảnh, tệp của nhật ký thi công.
  SiteDiary: {
    permission: 'NHAT_KY_LAP',
    projectOf: async (s, id) => (await s.siteDiary.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
  // M20-1: tệp của một sự kiện việc. Việc không gắn dự án thì không đính kèm được (Attachment.projectId bắt buộc).
  WorkTaskEvent: {
    permission: 'GIAO_VIEC',
    projectOf: async (s, id) => (await s.workTaskEvent.findUnique({ where: { id }, select: { task: { select: { projectId: true } } } }))?.task.projectId ?? null,
  },
  // M9-9 (docs/58 mục E.2): tệp báo giá của nhà cung cấp (chỉ người có KHO_XEM_GIA / DON_MUA_XEM tải được).
  Quotation: {
    permission: 'BAO_GIA_LAP',
    projectOf: async (s, id) => {
      const q = await s.quotation.findUnique({ where: { id }, select: { projectId: true, lines: { select: { projectId: true }, take: 1 } } });
      return q ? (q.projectId ?? q.lines[0]?.projectId ?? null) : null;
    },
  },
};

export function registerAttachable(
  entityType: string,
  permission: Permission | readonly Permission[],
  projectOf: (scoped: ScopedPrisma, id: string) => Promise<string | null>,
): void {
  ATTACHABLE[entityType] = { permission, projectOf };
}

const UploadFields = z.object({
  doiTuong: z.string().min(1),
  doiTuongId: zUuid,
  // M2 (docs/41 mục 2): ảnh hiện trường kèm thời điểm chụp và tọa độ nếu thiết bị cho phép. Tọa độ gửi dạng chuỗi
  // thập phân (tối đa 6 chữ số lẻ), lưu Decimal.
  thoiDiemChup: z.iso.datetime({ offset: true, error: 'Thời điểm chụp phải có dạng ISO 8601.' }).optional(),
  viDo: z.string().regex(/^-?\d{1,2}(\.\d{1,6})?$/, 'Vĩ độ không hợp lệ.').optional(),
  kinhDo: z.string().regex(/^-?\d{1,3}(\.\d{1,6})?$/, 'Kinh độ không hợp lệ.').optional(),
  // M22-6 (docs/55 mục 3.3, 4.5): ảnh hiện trường có dấu. Trường gửi dạng chuỗi (biểu mẫu nhiều phần).
  nguonAnh: z.enum(CLIENT_CAPTURE_SOURCES, { error: 'Nguồn ảnh không hợp lệ.' }).optional(),
  /** Mã băm SHA-256 điện thoại tính trước khi lưu vào hàng đợi. Bắt buộc với ảnh chụp trong ứng dụng. */
  maBamThietBi: z.string().regex(/^[0-9a-f]{64}$/i, 'Mã băm của thiết bị không hợp lệ.').optional(),
  /** Giờ điện thoại lúc gửi — để đo lệch giờ so với máy chủ. */
  gioThietBiGui: z.iso.datetime({ offset: true, error: 'Giờ thiết bị phải có dạng ISO 8601.' }).optional(),
  guiSauMatMang: z.enum(['true', 'false']).optional(),
  doChinhXacViTri: z.string().regex(/^\d{1,6}(\.\d+)?$/, 'Độ chính xác vị trí không hợp lệ.').optional(),
  maThietBi: z.string().regex(/^[A-Za-z0-9-]{8,64}$/, 'Mã thiết bị không hợp lệ.').optional(),
});

const UnusedInput = z.object({ lyDo: z.string().trim().min(3, 'Cần ghi lý do (ít nhất 3 ký tự).').max(500) });

interface UploadedBlob {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

@Controller()
export class AttachmentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessLog: AccessLogService,
  ) {}

  /**
   * M8-4 (docs/46 mục M8): tài khoản ngoài chỉ chạm tới tệp của loại đối tượng mở cho vai trò của họ
   * (src/access/external-access.ts), và chỉ khi chính đối tượng đó họ thấy được qua lớp lọc (dự án + lọc dòng).
   */
  private async assertExternalMay(me: UserContext, scoped: ScopedPrisma, entityType: string, entityId: string, mode: 'read' | 'write'): Promise<void> {
    if (!me.external) return;
    if (!externalAttachmentAllowed(me, entityType, mode)) {
      throw new ForbiddenException(mode === 'read' ? 'Tài khoản ngoài không xem được tệp của mục này.' : 'Tài khoản ngoài không đính kèm tệp được vào mục này.');
    }
    // M27-1: không đăng ký ProjectDocumentVersion vào ATTACHABLE (POST /tep không được thay byte phiên bản).
    // Tải tệp vẫn phải tôn trọng quyền thư mục.
    if (entityType === 'ProjectDocumentVersion') {
      const ok = zUuid.safeParse(entityId).success && await documentFileVisible(this.prisma, me, entityId);
      if (!ok) throw new NotFoundException(mode === 'read' ? 'Không tìm thấy tệp.' : 'Không tìm thấy đối tượng cần đính kèm.');
      return;
    }
    const visible = zUuid.safeParse(entityId).success ? await ATTACHABLE[entityType]?.projectOf(scoped, entityId) : null;
    if (!visible) throw new NotFoundException(mode === 'read' ? 'Không tìm thấy tệp.' : 'Không tìm thấy đối tượng cần đính kèm.');
  }

  /** M27-1: tệp hồ sơ và tệp dự toán không lộ qua đường dẫn tệp chung khi thư mục hoặc quyền phân hệ gốc không cho xem. */
  private async hideRestricted(me: UserContext, entityType: string, entityId: string, projectId: string | null): Promise<void> {
    if (entityType === 'ProjectDocumentVersion') {
      const ok = zUuid.safeParse(entityId).success && await documentFileVisible(this.prisma, me, entityId);
      if (!ok) throw new NotFoundException('Không tìm thấy tệp.');
    }
    if (entityType === 'CostBudget') {
      const project = projectId ?? (zUuid.safeParse(entityId).success
        ? (await this.prisma.forUser(me).costBudget.findUnique({ where: { id: entityId }, select: { projectId: true } }))?.projectId ?? null
        : null);
      if (!project || !can(me, 'CHI_PHI_XEM', project)) throw new NotFoundException('Không tìm thấy tệp.');
    }
    if (entityType === 'Quotation') {
      const q = zUuid.safeParse(entityId).success
        ? await this.prisma.forUser(me).quotation.findUnique({ where: { id: entityId }, select: { projectId: true } })
        : null;
      const scopeProject = q ? q.projectId : projectId;
      if (!q || (!can(me, 'KHO_XEM_GIA', scopeProject) && !can(me, 'DON_MUA_XEM', scopeProject))) {
        throw new NotFoundException('Không tìm thấy tệp.');
      }
    }
  }

  // M8-10: thầu phụ chỉ đính kèm được ảnh sau sửa của tồn tại giao cho mình (EXTERNAL_ATTACHMENT_WRITE.THAU_PHU).
  @ExternalAllowed(...BEN_GIAM_SAT, 'THAU_PHU')
  @Post('tep')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async upload(@CurrentUser() me: UserContext, @UploadedFile() file: UploadedBlob | undefined, @Body() body: unknown) {
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp (trường "tep").');
    const fields = parseInput(UploadFields, body ?? {});
    const target = ATTACHABLE[fields.doiTuong];
    if (!target) throw new BadRequestException(`Không đính kèm tệp được vào "${fields.doiTuong}".`);
    const scoped = this.prisma.forUser(me);
    await this.assertExternalMay(me, scoped, fields.doiTuong, fields.doiTuongId, 'write');
    const projectId = await target.projectOf(scoped, fields.doiTuongId);
    if (!projectId) throw new NotFoundException('Không tìm thấy đối tượng cần đính kèm.');
    // Nhiều quyền: có một trong các quyền là đủ; không có quyền nào thì báo thiếu quyền đầu tiên.
    const allowed = Array.isArray(target.permission) ? (target.permission as readonly Permission[]) : [target.permission as Permission];
    if (me.external && fields.doiTuong === 'SiteIssueFix' && me.roles.some((r) => r.role === 'THAU_PHU' && r.projectId === projectId)) {
      // M8-10 (docs/58 mục G.2): thầu phụ không có quyền TON_TAI_SUA. Lớp lọc dòng đã chỉ cho thấy tồn tại giao cho đối tác mình ở dự án
      // bật cờ; ở đây còn buộc tồn tại đang mở và cờ đang bật đúng dự án đó.
      const issue = await scoped.siteIssue.findUnique({ where: { id: fields.doiTuongId }, select: { status: true, responsiblePartnerId: true } });
      if (!issue || !me.partnerId || issue.responsiblePartnerId !== me.partnerId || !externalFeatureOn(me, projectId, 'thauPhuXemTonTai')) throw new NotFoundException('Không tìm thấy đối tượng cần đính kèm.');
      if (issue.status !== 'MO') throw new ConflictException('Chỉ đính kèm ảnh sau sửa khi tồn tại đang mở.');
    } else if (!allowed.some((p) => can(me, p, projectId))) requirePermission(me, allowed[0], projectId);

    const hash = sha256(file.buffer);
    // M22-6 (docs/55 mục 4.5): máy chủ tính lại mã băm; khác mã băm điện thoại gửi thì từ chối (tệp đã bị đổi trên đường truyền).
    const source = fields.nguonAnh ?? 'TAI_LEN';
    if (source === 'UNG_DUNG' && !fields.maBamThietBi) {
      throw new BadRequestException('Ảnh chụp trong ứng dụng phải kèm mã băm do điện thoại tính (maBamThietBi).');
    }
    if (fields.maBamThietBi && fields.maBamThietBi.toLowerCase() !== hash) {
      throw new BadRequestException('Mã băm điện thoại gửi khác mã băm máy chủ tính — tệp đã bị thay đổi, không nhận.');
    }
    const receivedAt = new Date();
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    // SX-12: ghi qua kho tệp (thư mục, kèm kho S3 khi FILE_STORE=s3).
    await fileStore().put(storageKey, file.buffer, file.mimetype || 'application/octet-stream');

    const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const mimeType = file.mimetype || 'application/octet-stream';
    const capturedAt = fields.thoiDiemChup ? new Date(fields.thoiDiemChup) : null;
    // Bản in dấu (chỉ với ảnh): nội dung theo mẫu cấu hình; bản sao in chữ lên góc ảnh, tệp gốc giữ nguyên.
    let stampText: string | null = null;
    let stampedStorageKey: string | null = null;
    if (mimeType.startsWith('image/')) {
      const cfg = await anhHienTruongConfig(this.prisma);
      const project = await this.prisma.project.findUnique({ where: { id: projectId }, select: { name: true } });
      stampText = stampLines(
        { projectName: project?.name ?? null, capturedAt, receivedAt, latitude: fields.viDo ?? null, longitude: fields.kinhDo ?? null, capturedByName: me.fullName, sha256: hash },
        cfg.mauDau,
      ).join('\n');
      if (cfg.inDauBanXem) stampedStorageKey = await this.writeStamped(file.buffer, stampText);
    }
    // VC-2: quy ước tắt hoặc tên đã khớp thì trả đúng bản ghi cũ, không thêm trường.
    const saved = await scoped.$transaction(async (tx) => {
      const attachment = await tx.attachment.create({
        data: {
          projectId,
          entityType: fields.doiTuong,
          entityId: fields.doiTuongId,
          fileName,
          mimeType,
          size: file.size,
          sha256: hash,
          storageKey,
          uploadedById: me.userId,
          capturedAt,
          latitude: fields.viDo ?? null,
          longitude: fields.kinhDo ?? null,
          captureSource: source,
          receivedAt,
          clockSkewSeconds: clockSkewSeconds(fields.gioThietBiGui ? new Date(fields.gioThietBiGui) : null, receivedAt),
          queuedOffline: fields.guiSauMatMang === 'true',
          locationAccuracyM: fields.doChinhXacViTri ? Math.round(Number(fields.doChinhXacViTri)) : null,
          capturedById: me.userId,
          deviceId: fields.maThietBi ?? null,
          stampText,
          stampedStorageKey,
        },
      });
      await writeAudit(tx, {
        entityType: fields.doiTuong,
        entityId: fields.doiTuongId,
        action: 'DINH_KEM_TEP',
        projectId,
        userId: me.userId,
        after: { tep: fileName, sha256: hash, kichThuoc: file.size, nguonAnh: source },
      });
      return attachment;
    });
    return withNamingWarning(saved, await namingWarning(this.prisma, fileName, {
      projectId,
      drawingRevisionId: fields.doiTuong === 'DrawingRevision' ? fields.doiTuongId : null,
    }));
  }

  private async writeStamped(original: Buffer, text: string): Promise<string | null> {
    const stamped = stampImage(original, text);
    if (!stamped) return null;
    const key = `dau/${randomUUID()}.jpg`;
    await fileStore().put(key, stamped, 'image/jpeg');
    return key;
  }

  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Get('tep')
  async list(@CurrentUser() me: UserContext, @Query('doiTuong') entityType?: string, @Query('doiTuongId') entityId?: string) {
    if (!entityType || !entityId || !zUuid.safeParse(entityId).success) {
      throw new BadRequestException('Cần chỉ rõ doiTuong và doiTuongId.');
    }
    // M29-3 (docs/62 mục 4.8): tệp tin nhắn không đi qua đường dẫn này. Người có quyền dự án vẫn không đọc cuộc trò chuyện mình không tham gia.
    if (PRIVATE_FILE_OWNERS.has(entityType)) throw new NotFoundException('Không tìm thấy tệp.');
    const scoped = this.prisma.forUser(me);
    await this.assertExternalMay(me, scoped, entityType, entityId, 'read');
    await this.hideRestricted(me, entityType, entityId, null);
    // M22-6: chứng từ đã xác nhận, ký, ghi sổ thì khóa chứng cứ trước khi trả danh sách.
    if (EVIDENCE_OWNERS[entityType]) await syncEvidenceLock(this.prisma, entityType, entityId);
    const rows = await scoped.attachment.findMany({ where: { entityType, entityId }, orderBy: { createdAt: 'desc' } });
    const visible = await this.withoutHiddenCamera(me, rows);
    // Độ tin cậy ảnh (chỉ cảnh báo, không chặn) và ghi chú dấu thời gian (PL-16).
    const cfg = await anhHienTruongConfig(this.prisma);
    const projectIds = [...new Set(visible.map((row) => row.projectId).filter((id): id is string => Boolean(id)))];
    const sites = new Map(
      (await this.prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, siteLatitude: true, siteLongitude: true, siteRadiusM: true } }))
        .map((p) => [p.id, p]),
    );
    // M22-6b (docs/55 mục 6.4): "Thông tin ảnh" cần tên người chụp và khoảng cách tới tâm công trường; nút Xóa chỉ hiện
    // khi chứng từ chủ còn nháp và ảnh chưa khóa (máy chủ vẫn kiểm lại ở DELETE /tep/:id).
    const authorIds = [...new Set(visible.map((row) => row.capturedById ?? row.uploadedById).filter((id): id is string => Boolean(id)))];
    const authors = new Map(
      (authorIds.length ? await this.prisma.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, fullName: true } }) : [])
        .map((u) => [u.id, u.fullName]),
    );
    const state = EVIDENCE_OWNERS[entityType] ? await ownerState(this.prisma, entityType, entityId) : null;
    return visible.map((row) => ({
      ...row,
      nguoiChup: authors.get(row.capturedById ?? row.uploadedById ?? '') ?? null,
      khoangCachCongTruongM: siteDistanceM(row, row.projectId ? (sites.get(row.projectId) ?? null) : null),
      coTheXoa: state === 'NHAP' && !row.evidenceLocked,
      coBanInDau: Boolean(row.stampedStorageKey),
      canhBao: photoTrustWarnings(row, row.projectId ? (sites.get(row.projectId) ?? null) : null, cfg),
      ...(row.mimeType.startsWith('image/') ? { ghiChuDauThoiGian: TIMESTAMP_NOTE } : {}),
    }));
  }

  /**
   * M22-6: bản xem có in dấu. Ảnh cũ chưa có bản in dấu thì tạo lúc xem lần đầu (nội dung theo mẫu cấu hình hiện hành).
   * Không đọc được ảnh (định dạng khác JPEG/PNG) thì trả tệp gốc.
   */
  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Get('tep/:id/ban-xem')
  async stampedView(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    const { attachment, content, cameraClass } = await this.load(me, id);
    await this.assertIntact(me, attachment, content, `/api/tep/${attachment.id}/ban-xem`);
    await this.logCameraView(me, attachment, cameraClass, `/api/tep/${attachment.id}/ban-xem`);
    if (attachment.entityType === 'ProjectDocumentVersion') {
      await logConfidentialVersion(this.prisma, me, attachment.entityId, { kind: 'XEM_NHAY_CAM', path: `/api/tep/${attachment.id}/ban-xem`, action: 'XEM_TRUC_TUYEN' });
    }
    let key = attachment.stampedStorageKey;
    const cfg = await anhHienTruongConfig(this.prisma);
    if (!key && attachment.mimeType.startsWith('image/') && cfg.inDauBanXem) {
      const [project, author] = await Promise.all([
        attachment.projectId ? this.prisma.project.findUnique({ where: { id: attachment.projectId }, select: { name: true } }) : null,
        attachment.capturedById ?? attachment.uploadedById
          ? this.prisma.user.findUnique({ where: { id: (attachment.capturedById ?? attachment.uploadedById)! }, select: { fullName: true } })
          : null,
      ]);
      const text = attachment.stampText ?? stampLines(
        { projectName: project?.name ?? null, capturedAt: attachment.capturedAt, receivedAt: attachment.receivedAt, latitude: attachment.latitude, longitude: attachment.longitude, capturedByName: author?.fullName ?? null, sha256: attachment.sha256 },
        cfg.mauDau,
      ).join('\n');
      key = await this.writeStamped(content, text);
      if (key) await this.prisma.attachment.update({ where: { id: attachment.id }, data: { stampedStorageKey: key, stampText: text } });
    }
    if (key) {
      const stamped = await fileStore().get(key).catch(() => null);
      if (stamped) {
        return new StreamableFile(stamped, { type: 'image/jpeg', disposition: `inline; filename*=UTF-8''${encodeURIComponent(`dau-${attachment.fileName}`)}.jpg` });
      }
      // Bản in dấu mất thì trả tệp gốc (đã kiểm toàn vẹn ở trên).
    }
    return new StreamableFile(content, { type: attachment.mimeType, disposition: `inline; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}` });
  }

  /**
   * M22-6 (docs/55 mục 4.5): xóa ảnh CHỈ khi chứng từ chủ còn nháp và ảnh chưa khóa chứng cứ. Không có API sửa hay thay tệp.
   * Chỉ áp cho chứng từ có ảnh hiện trường (EVIDENCE_OWNERS); tệp loại khác không xóa qua đường dẫn này.
   */
  @Delete('tep/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const attachment = await this.evidenceTarget(me, id);
    const state = await ownerState(this.prisma, attachment.entityType, attachment.entityId);
    if (attachment.evidenceLocked || state === 'KHOA') {
      if (!attachment.evidenceLocked) await syncEvidenceLock(this.prisma, attachment.entityType, attachment.entityId);
      throw new ConflictException('Ảnh là chứng cứ của chứng từ đã xác nhận, ký hoặc ghi sổ — không xóa được. Chỉ đánh dấu "không dùng" kèm lý do.');
    }
    if (state !== 'NHAP') throw new ConflictException('Chỉ xóa được ảnh khi chứng từ còn nháp.');
    await this.prisma.$transaction(async (tx) => {
      await tx.attachment.delete({ where: { id: attachment.id } });
      await writeAudit(tx, {
        entityType: attachment.entityType,
        entityId: attachment.entityId,
        action: 'XOA_TEP',
        projectId: attachment.projectId,
        userId: me.userId,
        before: { tep: attachment.fileName, sha256: attachment.sha256 },
      });
    });
    // Tệp gốc có thể dùng chung mã băm với bản ghi khác nên chỉ xóa khi không còn bản ghi nào trỏ tới.
    if (!(await this.prisma.attachment.count({ where: { storageKey: attachment.storageKey } }))) {
      await fileStore().remove(attachment.storageKey);
    }
    if (attachment.stampedStorageKey) await fileStore().remove(attachment.stampedStorageKey);
    return { daXoa: true };
  }

  /** M22-6: đánh dấu ảnh "không dùng" kèm lý do — vẫn giữ tệp và mã băm (dùng khi chứng cứ đã khóa). */
  @Post('tep/:id/khong-dung')
  async markUnused(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(UnusedInput, body);
    const attachment = await this.evidenceTarget(me, id);
    if (attachment.unusedAt) throw new ConflictException('Ảnh đã được đánh dấu không dùng.');
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.attachment.update({ where: { id: attachment.id }, data: { unusedAt: new Date(), unusedReason: input.lyDo, unusedById: me.userId } });
      await writeAudit(tx, {
        entityType: attachment.entityType,
        entityId: attachment.entityId,
        action: 'TEP_KHONG_DUNG',
        projectId: attachment.projectId,
        userId: me.userId,
        after: { tep: attachment.fileName, lyDo: input.lyDo },
      });
      return updated;
    });
  }

  /** Cấu hình `anhHienTruong` (docs/55 mục 3.3): người nội bộ xem được; sửa cần AI_QUAN_TRI toàn công ty. */
  @Get('cau-hinh/anh-hien-truong')
  async getEvidenceConfig() {
    return { ...(await anhHienTruongConfig(this.prisma)), macDinh: DEFAULT_ANH_HIEN_TRUONG_CONFIG, ghiChuDauThoiGian: TIMESTAMP_NOTE };
  }

  @Put('cau-hinh/anh-hien-truong')
  async putEvidenceConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'AI_QUAN_TRI', null);
    const before = await anhHienTruongConfig(this.prisma);
    const value = parseInput(AnhHienTruongConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: ANH_HIEN_TRUONG_SETTING_KEY }, create: { key: ANH_HIEN_TRUONG_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: ANH_HIEN_TRUONG_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  /** Ảnh của chứng từ có ảnh hiện trường, người xem được và có quyền đính kèm vào chứng từ đó. */
  private async evidenceTarget(me: UserContext, id: string) {
    const attachment = zUuid.safeParse(id).success ? await this.prisma.forUser(me).attachment.findUnique({ where: { id } }) : null;
    if (!attachment || PRIVATE_FILE_OWNERS.has(attachment.entityType)) throw new NotFoundException('Không tìm thấy tệp.');
    if (!EVIDENCE_OWNERS[attachment.entityType] || !ATTACHABLE[attachment.entityType]) {
      throw new BadRequestException('Tệp của mục này không xóa hay đánh dấu được qua đường dẫn này.');
    }
    const target = ATTACHABLE[attachment.entityType];
    const allowed = Array.isArray(target.permission) ? (target.permission as readonly Permission[]) : [target.permission as Permission];
    if (!allowed.some((p) => can(me, p, attachment.projectId))) requirePermission(me, allowed[0], attachment.projectId);
    return attachment;
  }

  /** Kiểm toàn vẹn khi tải: lệch mã băm thì ghi nhật ký truy cập rồi báo lỗi (docs/55 mục 4.5). */
  private async assertIntact(me: UserContext, attachment: { id: string; projectId: string | null; sha256: string }, content: Buffer, path: string): Promise<void> {
    const actual = sha256(content);
    if (actual === attachment.sha256) return;
    await this.accessLog.record({
      kind: 'XEM_NHAY_CAM',
      userId: me.userId,
      username: me.username,
      category: 'ANH_HIEN_TRUONG',
      projectId: attachment.projectId,
      method: 'GET',
      path,
      detail: { loai: 'LOI_TOAN_VEN', anhId: attachment.id, maBamLuu: attachment.sha256, maBamHienTai: actual, pl: 'PL-16' },
    });
    throw new BadRequestException('Tệp đã bị thay đổi so với lúc tải lên (mã băm không khớp).');
  }

  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Get('tep/:id')
  async download(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    const { attachment, content, cameraClass } = await this.load(me, id);
    await this.assertIntact(me, attachment, content, `/api/tep/${attachment.id}`);
    // TQ-4 / M24 (PL-17): mở ảnh camera có người thì ghi nhật ký trước khi trả byte.
    await this.logCameraView(me, attachment, cameraClass, `/api/tep/${attachment.id}`);
    // M28-8 (docs/61 mục 4.10): tệp phiên bản tài liệu HAN_CHE/MAT tải qua đường dẫn chung cũng ghi nhật ký.
    if (attachment.entityType === 'ProjectDocumentVersion') {
      await logConfidentialVersion(this.prisma, me, attachment.entityId, { kind: 'XUAT_NHAY_CAM', path: `/api/tep/${attachment.id}`, action: 'TAI_TEP' });
    }
    return new StreamableFile(content, {
      type: attachment.mimeType,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`,
    });
  }

  /** Kiểm toàn vẹn: tính lại mã băm và so với mã lưu lúc tải lên. */
  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Get('tep/:id/kiem-tra')
  async verify(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const { attachment, content, cameraClass } = await this.load(me, id);
    await this.logCameraView(me, attachment, cameraClass, `/api/tep/${attachment.id}/kiem-tra`);
    const actual = sha256(content);
    return { toanVen: actual === attachment.sha256, maBamLuu: attachment.sha256, maBamHienTai: actual };
  }

  private async load(me: UserContext, id: string) {
    const attachment = zUuid.safeParse(id).success
      ? await this.prisma.forUser(me).attachment.findUnique({ where: { id } })
      : null;
    if (!attachment) throw new NotFoundException('Không tìm thấy tệp.');
    // M29-3: tải tệp tin nhắn chỉ qua /lien-lac, sau khi kiểm thành viên.
    if (PRIVATE_FILE_OWNERS.has(attachment.entityType)) throw new NotFoundException('Không tìm thấy tệp.');
    await this.assertExternalMay(me, this.prisma.forUser(me), attachment.entityType, attachment.entityId, 'read');
    await this.hideRestricted(me, attachment.entityType, attachment.entityId, attachment.projectId);
    // M25-1: tệp Excel của bản báo cáo đã lưu kiểm đúng quyền cột nhạy cảm để người bị che giá không tải qua /tep/:id.
    if (attachment.entityType === 'SavedReportRun') {
      const run = await this.prisma.forUser(me).savedReportRun.findUnique({ where: { id: attachment.entityId } });
      const setting = await this.prisma.appSetting.findUnique({ where: { key: REPORT_SETTING_KEY } });
      if (!run || !canAccessSavedReportRun(me, run, reportConfigOf(setting?.value))) {
        throw new ForbiddenException('Bạn không có đủ quyền để tải tệp báo cáo đã lưu này.');
      }
    }
    const cameraClass = await this.classify(attachment);
    // Ảnh camera người không đủ quyền: 404 như không có tệp. Tài khoản ngoài đã bị chặn ở assertExternalMay (403).
    if (!canReadFieldPhoto(me, attachment, cameraClass)) throw new NotFoundException('Không tìm thấy tệp.');
    // SX-12: thư mục trước, mất thì lấy từ kho S3 (khi bật).
    const content = await fileStore().get(attachment.storageKey).catch(() => null);
    if (!content) throw new NotFoundException('Không tìm thấy nội dung tệp trong kho lưu trữ.');
    return { attachment, content, cameraClass };
  }

  private async classify(row: { entityType: string; entityId: string }) {
    if (row.entityType !== 'CameraEvent') return cameraPhotoClass(row.entityType, null);
    const kinds = await lookupCameraKinds(this.prisma, [row.entityId]);
    return cameraPhotoClass(row.entityType, kinds.get(row.entityId) ?? null);
  }

  private async withoutHiddenCamera<T extends { projectId: string | null; entityType: string; entityId: string }>(me: UserContext, rows: T[]): Promise<T[]> {
    const eventIds = [...new Set(rows.filter((row) => row.entityType === 'CameraEvent').map((row) => row.entityId))];
    const kinds = await lookupCameraKinds(this.prisma, eventIds);
    return rows.filter((row) => canReadFieldPhoto(me, row, cameraPhotoClass(row.entityType, row.entityType === 'CameraEvent' ? (kinds.get(row.entityId) ?? null) : null)));
  }

  private async logCameraView(me: UserContext, attachment: { id: string; projectId: string | null }, cameraClass: ReturnType<typeof cameraPhotoClass>, path: string): Promise<void> {
    if (cameraClass !== 'ANH_CAMERA') return;
    await this.accessLog.record({
      kind: 'XEM_NHAY_CAM',
      userId: me.userId,
      username: me.username,
      category: 'ANH_CAMERA',
      projectId: attachment.projectId,
      method: 'GET',
      path,
      detail: { anhId: attachment.id, nhom: 'ANH_CAMERA', pl: 'PL-17' },
    });
  }
}
