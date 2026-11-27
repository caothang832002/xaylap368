// Tệp đính kèm (hợp đồng ký, phụ lục, thư bảo lãnh…), có mã băm SHA-256 để kiểm toàn vẹn (docs/40 mục 3).
// Tệp lưu ở thư mục UPLOAD_DIR (mặc định ./uploads); bản ghi đi qua lớp lọc phạm vi dự án.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import type { Permission } from '../access/permissions.js';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';

const MAX_BYTES = 50 * 1024 * 1024;

export function uploadDir(): string {
  return resolve(process.env.UPLOAD_DIR ?? 'uploads');
}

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
  // M6-2 (PL-07): tệp của một phiên bản bản vẽ. Chỉ đính kèm được khi phiên bản còn nháp — bản đã duyệt giữ nguyên.
  DrawingRevision: {
    permission: 'BAN_VE_SUA',
    projectOf: async (s, id) => (await s.drawingRevision.findFirst({ where: { id, status: 'NHAP' }, select: { projectId: true } }))?.projectId ?? null,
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
  // M2: ảnh, tệp của nhật ký thi công.
  SiteDiary: {
    permission: 'NHAT_KY_LAP',
    projectOf: async (s, id) => (await s.siteDiary.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
  },
};

export function registerAttachable(
  entityType: string,
  permission: Permission,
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
});

interface UploadedBlob {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

@Controller('tep')
export class AttachmentsController {
  constructor(private readonly prisma: PrismaService) {}

  @Post()
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async upload(@CurrentUser() me: UserContext, @UploadedFile() file: UploadedBlob | undefined, @Body() body: unknown) {
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp (trường "tep").');
    const fields = parseInput(UploadFields, body ?? {});
    const target = ATTACHABLE[fields.doiTuong];
    if (!target) throw new BadRequestException(`Không đính kèm tệp được vào "${fields.doiTuong}".`);
    const scoped = this.prisma.forUser(me);
    const projectId = await target.projectOf(scoped, fields.doiTuongId);
    if (!projectId) throw new NotFoundException('Không tìm thấy đối tượng cần đính kèm.');
    // Nhiều quyền: có một trong các quyền là đủ; không có quyền nào thì báo thiếu quyền đầu tiên.
    const allowed = Array.isArray(target.permission) ? (target.permission as readonly Permission[]) : [target.permission as Permission];
    if (!allowed.some((p) => can(me, p, projectId))) requirePermission(me, allowed[0], projectId);

    const hash = sha256(file.buffer);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    const dir = join(uploadDir(), hash.slice(0, 2));
    await mkdir(dir, { recursive: true });
    await writeFile(join(uploadDir(), storageKey), file.buffer);

    const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    return scoped.$transaction(async (tx) => {
      const attachment = await tx.attachment.create({
        data: {
          projectId,
          entityType: fields.doiTuong,
          entityId: fields.doiTuongId,
          fileName,
          mimeType: file.mimetype || 'application/octet-stream',
          size: file.size,
          sha256: hash,
          storageKey,
          uploadedById: me.userId,
          capturedAt: fields.thoiDiemChup ? new Date(fields.thoiDiemChup) : null,
          latitude: fields.viDo ?? null,
          longitude: fields.kinhDo ?? null,
        },
      });
      await writeAudit(tx, {
        entityType: fields.doiTuong,
        entityId: fields.doiTuongId,
        action: 'DINH_KEM_TEP',
        projectId,
        userId: me.userId,
        after: { tep: fileName, sha256: hash, kichThuoc: file.size },
      });
      return attachment;
    });
  }

  @Get()
  list(@CurrentUser() me: UserContext, @Query('doiTuong') entityType?: string, @Query('doiTuongId') entityId?: string) {
    if (!entityType || !entityId || !zUuid.safeParse(entityId).success) {
      throw new BadRequestException('Cần chỉ rõ doiTuong và doiTuongId.');
    }
    return this.prisma.forUser(me).attachment.findMany({ where: { entityType, entityId }, orderBy: { createdAt: 'desc' } });
  }

  @Get(':id')
  async download(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    const { attachment, content } = await this.load(me, id);
    if (sha256(content) !== attachment.sha256) {
      throw new BadRequestException('Tệp đã bị thay đổi so với lúc tải lên (mã băm không khớp).');
    }
    return new StreamableFile(content, {
      type: attachment.mimeType,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`,
    });
  }

  /** Kiểm toàn vẹn: tính lại mã băm và so với mã lưu lúc tải lên. */
  @Get(':id/kiem-tra')
  async verify(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const { attachment, content } = await this.load(me, id);
    const actual = sha256(content);
    return { toanVen: actual === attachment.sha256, maBamLuu: attachment.sha256, maBamHienTai: actual };
  }

  private async load(me: UserContext, id: string) {
    const attachment = zUuid.safeParse(id).success
      ? await this.prisma.forUser(me).attachment.findUnique({ where: { id } })
      : null;
    if (!attachment) throw new NotFoundException('Không tìm thấy tệp.');
    let content: Buffer;
    try {
      content = await readFile(join(uploadDir(), attachment.storageKey));
    } catch {
      throw new NotFoundException('Không tìm thấy nội dung tệp trong kho lưu trữ.');
    }
    return { attachment, content };
  }
}
