// M31-10 (docs/64 mục 3.7, 4.7, 5; kiểm thử số 11): phiếu cấp phát và thu hồi công cụ dụng cụ (CP-0001 / TH-0001).
// - Cấp phát: từ kho hoặc dự án của người lập → người dùng, công nhân M13 hoặc tổ đội.
//   Chỉ cấp đồ tình trạng TOT (hoặc CAN_SUA có xác nhận "vẫn dùng được"). Không cấp đồ DANG_CHUYEN, dự án khác, HONG/MAT/DANG_SUA/THANH_LY.
// - Ba cách ký nhận: XAC_NHAN_TREN_UNG_DUNG, ANH_CHU_KY, DOI_TRUONG_XAC_NHAN_HO (bắt buộc ảnh chữ ký cho 2 cách sau).
// - Biến động ToolMovement CHỈ sinh khi phiếu chuyển sang HOAN_TAT.
// - Thu hồi: từ người/tổ về kho/dự án; ghi tình trạng nhận lại — nếu HONG sinh biến động BAO_HONG kèm biên bản hỏng nháp.
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { MAX_BYTES, registerAttachable, sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import type { ToolCondition, ToolIssueSlipKind, ToolIssueSlipStatus, ToolLocationKind } from '../generated/prisma/enums.js';
import { formatQuantity, parseQuantity, QUANTITY_SCALE } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { locationColumns, locationKey, parsePositiveQuantity, type ToolLocationRef } from './tool-calc.js';
import { toolConfig } from './tool-config.js';
import {
  adjustLotBalance,
  crewIdsLedBy,
  hasAnyToolView,
  hasFullToolView,
  itemLocationRef,
  lockToolItems,
  nextIncidentSeq,
  nextIssueSlipSeq,
  recordToolMovement,
  resolvePoolLocation,
  toolIncidentView,
  toolIssueSlipView,
} from './tool-queries.js';

const RETURN_CONDITIONS = ['TOT', 'CAN_SUA', 'HONG'] as const;
const SIGN_METHODS = ['XAC_NHAN_TREN_UNG_DUNG', 'ANH_CHU_KY', 'DOI_TRUONG_XAC_NHAN_HO'] as const;

const zPositiveQty = z
  .union([z.string(), z.number()])
  .transform((v) => parsePositiveQuantity(v))
  .refine((v): v is bigint => v !== null, 'Số lượng phải là số dương, tối đa 4 chữ số lẻ.');

const SlipLineInput = z.object({
  loaiId: zUuid.optional(),
  caiId: zUuid.nullable().optional(),
  soLuong: zPositiveQty.optional(),
  tinhTrang: z.enum(RETURN_CONDITIONS).optional(),
  xacNhanVanDungDuoc: z.boolean().optional(),
  ghiChu: z.string().trim().max(500).nullable().optional(),
});

const SlipCreateInput = z.object({
  loai: z.enum(['CAP_PHAT', 'THU_HOI']),
  khoId: zUuid.nullable().optional(),
  projectId: zUuid.nullable().optional(),
  nguoiNhanId: zUuid.nullable().optional(),
  congNhanId: zUuid.nullable().optional(),
  toDoiId: zUuid.nullable().optional(),
  daiDienToDoiId: zUuid.nullable().optional(),
  ngay: zDate,
  ghiChu: z.string().trim().max(1000).nullable().optional(),
  dong: z.array(SlipLineInput).min(1, 'Phiếu phải có ít nhất một dòng.').max(200),
});

const SlipUpdateInput = SlipCreateInput.omit({ loai: true, khoId: true, projectId: true });

const SignSlipInput = z.object({
  phuongThucKy: z.enum(SIGN_METHODS).optional(),
  anhChuKyTepId: zUuid.nullable().optional(),
  ghiChu: z.string().trim().max(500).nullable().optional(),
});

const CancelSlipInput = z.object({
  lyDo: z.string().trim().min(1, 'Phải ghi lý do hủy phiếu.').max(500),
});

interface UploadedBlob {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

// Cho phép đính ảnh chữ ký / ảnh phiếu giấy vào phiếu cấp phát thuộc dự án qua POST /tep.
registerAttachable(
  'ToolIssueSlip',
  ['CONG_CU_CAP_PHAT', 'CONG_CU_XEM'],
  async (s, id) => (await s.toolIssueSlip.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
);

@Controller()
export class ToolIssuesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('cong-cu/phieu')
  async list(
    @CurrentUser() me: UserContext,
    @Query('projectId') projectId?: string,
    @Query('khoId') warehouseId?: string,
    @Query('loai') kind?: string,
    @Query('trangThai') status?: string,
  ) {
    if (!hasAnyToolView(me)) {
      throw new ForbiddenException('Bạn không có quyền xem phiếu công cụ (cần quyền CONG_CU_XEM).');
    }
    const scoped = this.prisma.forUser(me);
    const ledCrews = await crewIdsLedBy(this.prisma, me.userId);
    const rows = await scoped.toolIssueSlip.findMany({
      where: {
        ...(projectId && zUuid.safeParse(projectId).success ? { projectId } : {}),
        ...(warehouseId && zUuid.safeParse(warehouseId).success ? { warehouseId } : {}),
        ...(kind === 'CAP_PHAT' || kind === 'THU_HOI' ? { kind: kind as ToolIssueSlipKind } : {}),
        ...(status === 'NHAP' || status === 'CHO_KY_NHAN' || status === 'HOAN_TAT' || status === 'HUY'
          ? { status: status as ToolIssueSlipStatus }
          : {}),
      },
      include: { lines: { orderBy: { sortOrder: 'asc' } } },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    const visible = rows.filter((s) => {
      if (!can(me, 'CONG_CU_XEM', s.projectId)) return false;
      if (!hasFullToolView(me, s.projectId)) {
        return (
          s.recipientUserId === me.userId ||
          s.crewRepresentativeUserId === me.userId ||
          (s.recipientCrewId !== null && ledCrews.includes(s.recipientCrewId))
        );
      }
      return true;
    });
    return this.formatSlips(visible);
  }

  @Get('cong-cu/phieu/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy phiếu.');
    const slip = await this.prisma.toolIssueSlip.findUnique({
      where: { id },
      include: { lines: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!slip) throw new NotFoundException('Không tìm thấy phiếu.');
    await this.assertCanReadSlip(me, slip);
    const [formatted] = await this.formatSlips([slip]);
    return formatted;
  }

  @Post('cong-cu/phieu')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(SlipCreateInput, body);
    const pool = await resolvePoolLocation(this.prisma, me, { khoId: input.khoId, projectId: input.projectId }, 'CONG_CU_CAP_PHAT');
    const cfg = await toolConfig(this.prisma);
    const recipient = await this.resolveRecipient(input, input.loai, pool.scopeProjectId, cfg.choPhepCapChoCongNhanKhongTaiKhoan);
    const lines = await this.prepareLines(input.loai, pool.loc, recipient.loc, input.dong);
    const prefix = input.loai === 'CAP_PHAT' ? cfg.tienToCapPhat : cfg.tienToThuHoi;

    const created = await this.prisma.$transaction(async (tx) => {
      const { seq, number } = await nextIssueSlipSeq(tx, pool.scopeKey, input.loai, prefix);
      const slip = await tx.toolIssueSlip.create({
        data: {
          kind: input.loai,
          scopeKey: pool.scopeKey,
          seq,
          number,
          projectId: pool.scopeProjectId,
          warehouseId: pool.warehouseId,
          issuerUserId: me.userId,
          recipientKind: recipient.kind,
          recipientUserId: recipient.userId,
          recipientWorkerId: recipient.workerId,
          recipientCrewId: recipient.crewId,
          crewRepresentativeUserId: recipient.crewRepUserId,
          date: input.ngay,
          status: 'NHAP',
          note: input.ghiChu ?? null,
          createdById: me.userId,
          lines: {
            create: lines.map((l, idx) => ({
              projectId: pool.scopeProjectId,
              toolTypeId: l.toolTypeId,
              toolItemId: l.toolItemId,
              quantity: formatQuantity(l.quantity),
              condition: l.condition,
              canSuaConfirmed: l.canSuaConfirmed,
              note: l.note,
              sortOrder: idx,
            })),
          },
        },
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      });
      await writeAudit(tx, {
        entityType: 'ToolIssueSlip',
        entityId: slip.id,
        action: 'LAP',
        projectId: pool.scopeProjectId,
        userId: me.userId,
        after: { id: slip.id, so: slip.number, loai: slip.kind, soDong: slip.lines.length },
      });
      return slip;
    });
    const [formatted] = await this.formatSlips([created]);
    return formatted;
  }

  @Put('cong-cu/phieu/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const slip = await this.loadSlipOr404(id);
    requirePermission(me, 'CONG_CU_CAP_PHAT', slip.projectId);
    if (slip.status !== 'NHAP') throw new ConflictException('Chỉ sửa được phiếu ở trạng thái nháp.');
    const input = parseInput(SlipUpdateInput, body);
    const cfg = await toolConfig(this.prisma);
    const poolLoc = this.slipPoolLoc(slip);
    const recipient = await this.resolveRecipient(input, slip.kind, slip.projectId, cfg.choPhepCapChoCongNhanKhongTaiKhoan);
    const lines = await this.prepareLines(slip.kind, poolLoc, recipient.loc, input.dong);

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.toolIssueSlipLine.deleteMany({ where: { slipId: slip.id } });
      const next = await tx.toolIssueSlip.update({
        where: { id: slip.id },
        data: {
          recipientKind: recipient.kind,
          recipientUserId: recipient.userId,
          recipientWorkerId: recipient.workerId,
          recipientCrewId: recipient.crewId,
          crewRepresentativeUserId: recipient.crewRepUserId,
          date: input.ngay,
          note: input.ghiChu ?? null,
          lines: {
            create: lines.map((l, idx) => ({
              projectId: slip.projectId,
              toolTypeId: l.toolTypeId,
              toolItemId: l.toolItemId,
              quantity: formatQuantity(l.quantity),
              condition: l.condition,
              canSuaConfirmed: l.canSuaConfirmed,
              note: l.note,
              sortOrder: idx,
            })),
          },
        },
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      });
      await writeAudit(tx, {
        entityType: 'ToolIssueSlip',
        entityId: slip.id,
        action: 'SUA',
        projectId: slip.projectId,
        userId: me.userId,
        before: { soDong: slip.lines.length },
        after: { soDong: next.lines.length },
      });
      return next;
    });
    const [formatted] = await this.formatSlips([updated]);
    return formatted;
  }

  /** Chuyển phiếu từ NHAP sang CHO_KY_NHAN. Vẫn CHƯA sinh biến động ToolMovement. */
  @Post('cong-cu/phieu/:id/gui-ky')
  async submitForSign(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const slip = await this.loadSlipOr404(id);
    requirePermission(me, 'CONG_CU_CAP_PHAT', slip.projectId);
    if (slip.status !== 'NHAP') throw new ConflictException('Chỉ gửi ký được phiếu ở trạng thái nháp.');
    const poolLoc = this.slipPoolLoc(slip);
    const recipientLoc = this.slipRecipientLoc(slip);
    await this.verifyLinesAvailable(this.prisma, slip.kind, poolLoc, recipientLoc, slip.lines);

    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.toolIssueSlip.update({
        where: { id: slip.id },
        data: { status: 'CHO_KY_NHAN', submittedAt: new Date() },
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      });
      await writeAudit(tx, {
        entityType: 'ToolIssueSlip',
        entityId: slip.id,
        action: 'GUI_KY',
        projectId: slip.projectId,
        userId: me.userId,
        before: { status: slip.status },
        after: { status: next.status },
      });
      return next;
    });
    const [formatted] = await this.formatSlips([updated]);
    return formatted;
  }

  /** Tải ảnh chữ ký / ảnh phiếu giấy có chữ ký (dùng được cho cả phiếu dự án lẫn kho công ty). */
  @Post('cong-cu/phieu/:id/anh-chu-ky')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async uploadSignature(
    @CurrentUser() me: UserContext,
    @Param('id') id: string,
    @UploadedFile() file: UploadedBlob | undefined,
  ) {
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp ảnh chữ ký (trường "tep").');
    const slip = await this.loadSlipOr404(id);
    if (slip.status !== 'NHAP' && slip.status !== 'CHO_KY_NHAN') {
      throw new ConflictException('Chỉ tải ảnh chữ ký cho phiếu đang nháp hoặc chờ ký nhận.');
    }
    const allowed = await this.canUploadSignatureForSlip(me, slip);
    if (!allowed) throw new ForbiddenException('Bạn không có quyền tải ảnh chữ ký cho phiếu này.');

    const hash = sha256(file.buffer);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    const dir = join(uploadDir(), hash.slice(0, 2));
    await mkdir(dir, { recursive: true });
    await writeFile(join(uploadDir(), storageKey), file.buffer);
    const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');

    const result = await this.prisma.$transaction(async (tx) => {
      let attachmentId: string | null = null;
      if (slip.projectId) {
        const att = await tx.attachment.create({
          data: {
            projectId: slip.projectId,
            entityType: 'ToolIssueSlip',
            entityId: slip.id,
            fileName,
            mimeType: file.mimetype || 'image/png',
            size: file.size,
            sha256: hash,
            storageKey,
            uploadedById: me.userId,
          },
        });
        attachmentId = att.id;
      }
      const next = await tx.toolIssueSlip.update({
        where: { id: slip.id },
        data: {
          signatureAttachmentId: attachmentId ?? slip.signatureAttachmentId,
          signatureFileName: fileName,
          signatureMimeType: file.mimetype || 'image/png',
          signatureStorageKey: storageKey,
          signatureSha256: hash,
        },
      });
      await writeAudit(tx, {
        entityType: 'ToolIssueSlip',
        entityId: slip.id,
        action: 'TAI_ANH_CHU_KY',
        projectId: slip.projectId,
        userId: me.userId,
        after: { fileName, attachmentId },
      });
      return next;
    });

    return {
      phieuId: result.id,
      anhChuKyTepId: result.signatureAttachmentId,
      tenTep: result.signatureFileName,
      coAnhChuKy: true,
    };
  }

  /**
   * Ký nhận và hoàn tất phiếu (HOAN_TAT) — sinh biến động ToolMovement và cập nhật vị trí / tồn lô trong cùng giao dịch.
   * Ba cách ký nhận cho CAP_PHAT: XAC_NHAN_TREN_UNG_DUNG, ANH_CHU_KY, DOI_TRUONG_XAC_NHAN_HO.
   */
  @Post('cong-cu/phieu/:id/ky-nhan')
  async signAndComplete(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const slip = await this.loadSlipOr404(id);
    const input = parseInput(SignSlipInput, body ?? {});

    if (slip.kind === 'CAP_PHAT') {
      if (slip.status !== 'CHO_KY_NHAN') {
        throw new ConflictException('Phiếu cấp phát phải ở trạng thái Chờ ký nhận mới ký nhận được.');
      }
      if (!input.phuongThucKy) {
        throw new BadRequestException('Phải chọn phương thức ký nhận (XAC_NHAN_TREN_UNG_DUNG, ANH_CHU_KY hoặc DOI_TRUONG_XAC_NHAN_HO).');
      }
    } else {
      if (slip.status !== 'NHAP' && slip.status !== 'CHO_KY_NHAN') {
        throw new ConflictException('Phiếu thu hồi phải ở trạng thái Nháp hoặc Chờ ký nhận mới xác nhận được.');
      }
    }

    const signMethod = input.phuongThucKy ?? 'XAC_NHAN_TREN_UNG_DUNG';
    let signatureAttachmentId = slip.signatureAttachmentId;
    if (input.anhChuKyTepId) {
      const att = await this.prisma.attachment.findUnique({ where: { id: input.anhChuKyTepId } });
      if (!att || att.entityType !== 'ToolIssueSlip' || att.entityId !== slip.id) {
        throw new BadRequestException('Tệp ảnh chữ ký không thuộc phiếu này.');
      }
      signatureAttachmentId = att.id;
    }
    const hasSignatureImage = Boolean(signatureAttachmentId || slip.signatureStorageKey);

    if (slip.kind === 'CAP_PHAT') {
      await this.assertCanSignIssueSlip(me, slip, signMethod, hasSignatureImage);
    } else {
      // Thu hồi: người nhận lại (thủ kho, chỉ huy trưởng, phòng thiết bị có CONG_CU_CAP_PHAT) xác nhận.
      requirePermission(me, 'CONG_CU_CAP_PHAT', slip.projectId);
      if (signMethod === 'ANH_CHU_KY' && !hasSignatureImage) {
        throw new BadRequestException('Ký bằng ảnh chữ ký bắt buộc có ảnh chữ ký hoặc ảnh phiếu giấy.');
      }
    }

    const poolLoc = this.slipPoolLoc(slip);
    const recipientLoc = this.slipRecipientLoc(slip);
    const cfg = await toolConfig(this.prisma);

    const { completed, draftIncidents } = await this.prisma.$transaction(async (tx) => {
      // Khóa phiếu và các ToolItem liên quan để chống cấp phát / thu hồi trùng đồng thời
      await tx.$queryRaw`SELECT id FROM "ToolIssueSlip" WHERE id = ${slip.id}::uuid FOR UPDATE`;
      const fresh = await tx.toolIssueSlip.findUnique({
        where: { id: slip.id },
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      });
      if (!fresh) throw new NotFoundException('Không tìm thấy phiếu.');
      if (fresh.status === 'HOAN_TAT' || fresh.status === 'HUY') {
        throw new ConflictException('Phiếu đã được xử lý trước đó.');
      }

      const itemIds = fresh.lines.map((l) => l.toolItemId).filter((v): v is string => v !== null);
      await lockToolItems(tx, itemIds);
      await this.verifyLinesAvailable(tx, fresh.kind, poolLoc, recipientLoc, fresh.lines);

      const incidents = [];
      const today = new Date();
      const todayDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));

      for (const line of fresh.lines) {
        const qty = parseQuantity(line.quantity.toFixed(4)) ?? QUANTITY_SCALE;
        if (fresh.kind === 'CAP_PHAT') {
          if (line.toolItemId) {
            const cols = locationColumns(recipientLoc);
            await tx.toolItem.update({
              where: { id: line.toolItemId },
              data: { ...cols, activeTransferId: null },
            });
            await recordToolMovement(tx, {
              projectId: fresh.projectId,
              kind: 'CAP_PHAT',
              toolTypeId: line.toolTypeId,
              toolItemId: line.toolItemId,
              quantity: QUANTITY_SCALE,
              from: poolLoc,
              to: recipientLoc,
              sourceType: 'ISSUE_SLIP',
              sourceId: fresh.id,
              conditionAfter: line.condition,
              performedById: me.userId,
              note: line.note ?? input.ghiChu ?? null,
            });
          } else {
            await adjustLotBalance(tx, line.toolTypeId, poolLoc, -qty, 0n);
            await adjustLotBalance(tx, line.toolTypeId, recipientLoc, qty, 0n);
            await recordToolMovement(tx, {
              projectId: fresh.projectId,
              kind: 'CAP_PHAT',
              toolTypeId: line.toolTypeId,
              toolItemId: null,
              quantity: qty,
              from: poolLoc,
              to: recipientLoc,
              sourceType: 'ISSUE_SLIP',
              sourceId: fresh.id,
              performedById: me.userId,
              note: line.note ?? input.ghiChu ?? null,
            });
          }
        } else {
          // THU_HOI: từ người/tổ về kho/dự án; ghi tình trạng nhận lại; nếu HONG → BAO_HONG + biên bản nháp.
          if (line.toolItemId) {
            const cols = locationColumns(poolLoc);
            await tx.toolItem.update({
              where: { id: line.toolItemId },
              data: { ...cols, condition: line.condition, activeTransferId: null },
            });
            await recordToolMovement(tx, {
              projectId: fresh.projectId,
              kind: 'THU_HOI',
              toolTypeId: line.toolTypeId,
              toolItemId: line.toolItemId,
              quantity: QUANTITY_SCALE,
              from: recipientLoc,
              to: poolLoc,
              sourceType: 'ISSUE_SLIP',
              sourceId: fresh.id,
              conditionAfter: line.condition,
              performedById: me.userId,
              note: line.note ?? input.ghiChu ?? null,
            });
            if (line.condition === 'HONG') {
              await recordToolMovement(tx, {
                projectId: fresh.projectId,
                kind: 'BAO_HONG',
                toolTypeId: line.toolTypeId,
                toolItemId: line.toolItemId,
                quantity: QUANTITY_SCALE,
                from: poolLoc,
                to: poolLoc,
                sourceType: 'ISSUE_SLIP',
                sourceId: fresh.id,
                conditionAfter: 'HONG',
                performedById: me.userId,
                note: `Thu hồi tình trạng hỏng theo phiếu ${fresh.number}`,
              });
              const { seq, number } = await nextIncidentSeq(tx, fresh.scopeKey, cfg.tienToBienBan);
              const inc = await tx.toolIncidentReport.create({
                data: {
                  projectId: fresh.projectId,
                  scopeKey: fresh.scopeKey,
                  seq,
                  number,
                  kind: 'HONG',
                  status: 'NHAP',
                  toolTypeId: line.toolTypeId,
                  toolItemId: line.toolItemId,
                  quantity: formatQuantity(QUANTITY_SCALE),
                  warehouseId: fresh.warehouseId,
                  holderUserId: fresh.recipientUserId,
                  holderWorkerId: fresh.recipientWorkerId,
                  holderCrewId: fresh.recipientCrewId,
                  discoveredDate: todayDate,
                  description: `Công cụ thu hồi bị hỏng theo phiếu ${fresh.number}.`,
                  sourceType: 'RETURN_DAMAGED',
                  sourceId: fresh.id,
                  createdById: me.userId,
                },
              });
              incidents.push(inc);
            }
          } else {
            await adjustLotBalance(tx, line.toolTypeId, recipientLoc, -qty, 0n);
            await recordToolMovement(tx, {
              projectId: fresh.projectId,
              kind: 'THU_HOI',
              toolTypeId: line.toolTypeId,
              toolItemId: null,
              quantity: qty,
              from: recipientLoc,
              to: poolLoc,
              sourceType: 'ISSUE_SLIP',
              sourceId: fresh.id,
              conditionAfter: line.condition,
              performedById: me.userId,
              note: line.note ?? input.ghiChu ?? null,
            });
            if (line.condition === 'HONG') {
              await adjustLotBalance(tx, line.toolTypeId, poolLoc, 0n, qty);
              await recordToolMovement(tx, {
                projectId: fresh.projectId,
                kind: 'BAO_HONG',
                toolTypeId: line.toolTypeId,
                toolItemId: null,
                quantity: qty,
                from: poolLoc,
                to: poolLoc,
                sourceType: 'ISSUE_SLIP',
                sourceId: fresh.id,
                conditionAfter: 'HONG',
                performedById: me.userId,
                note: `Thu hồi tình trạng hỏng theo phiếu ${fresh.number}`,
              });
              const { seq, number } = await nextIncidentSeq(tx, fresh.scopeKey, cfg.tienToBienBan);
              const inc = await tx.toolIncidentReport.create({
                data: {
                  projectId: fresh.projectId,
                  scopeKey: fresh.scopeKey,
                  seq,
                  number,
                  kind: 'HONG',
                  status: 'NHAP',
                  toolTypeId: line.toolTypeId,
                  toolItemId: null,
                  quantity: formatQuantity(qty),
                  warehouseId: fresh.warehouseId,
                  holderUserId: fresh.recipientUserId,
                  holderWorkerId: fresh.recipientWorkerId,
                  holderCrewId: fresh.recipientCrewId,
                  discoveredDate: todayDate,
                  description: `Công cụ theo lô thu hồi bị hỏng theo phiếu ${fresh.number}.`,
                  sourceType: 'RETURN_DAMAGED',
                  sourceId: fresh.id,
                  createdById: me.userId,
                },
              });
              incidents.push(inc);
            } else {
              await adjustLotBalance(tx, line.toolTypeId, poolLoc, qty, 0n);
            }
          }
        }
      }

      const done = await tx.toolIssueSlip.update({
        where: { id: fresh.id },
        data: {
          status: 'HOAN_TAT',
          signMethod,
          signedById: me.userId,
          signedAt: new Date(),
          signatureAttachmentId,
        },
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      });
      await writeAudit(tx, {
        entityType: 'ToolIssueSlip',
        entityId: fresh.id,
        action: 'HOAN_TAT',
        projectId: fresh.projectId,
        userId: me.userId,
        before: { status: fresh.status },
        after: { status: done.status, phuongThucKy: signMethod, soBienBanHongNhap: incidents.length },
      });
      return { completed: done, draftIncidents: incidents };
    });

    const [formatted] = await this.formatSlips([completed]);
    return {
      ...formatted,
      bienBanHongNhap: draftIncidents.map((inc) => toolIncidentView(inc)),
    };
  }

  @Post('cong-cu/phieu/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const slip = await this.loadSlipOr404(id);
    requirePermission(me, 'CONG_CU_CAP_PHAT', slip.projectId);
    if (slip.status !== 'NHAP' && slip.status !== 'CHO_KY_NHAN') {
      throw new ConflictException('Không hủy được phiếu đã hoàn tất hoặc đã hủy.');
    }
    const input = parseInput(CancelSlipInput, body);
    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.toolIssueSlip.update({
        where: { id: slip.id },
        data: { status: 'HUY', cancelReason: input.lyDo },
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      });
      await writeAudit(tx, {
        entityType: 'ToolIssueSlip',
        entityId: slip.id,
        action: 'HUY',
        projectId: slip.projectId,
        userId: me.userId,
        before: { status: slip.status },
        after: { status: 'HUY', lyDo: input.lyDo },
      });
      return next;
    });
    const [formatted] = await this.formatSlips([updated]);
    return formatted;
  }

  // ---------------------------------------------------------------- Helpers

  private async loadSlipOr404(id: string) {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy phiếu.');
    const slip = await this.prisma.toolIssueSlip.findUnique({
      where: { id },
      include: { lines: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!slip) throw new NotFoundException('Không tìm thấy phiếu.');
    return slip;
  }

  private slipPoolLoc(slip: { warehouseId: string | null; projectId: string | null }): ToolLocationRef {
    if (slip.warehouseId) {
      return { locationKind: 'KHO', warehouseId: slip.warehouseId, scopeProjectId: slip.projectId };
    }
    return { locationKind: 'DU_AN', locationProjectId: slip.projectId, scopeProjectId: slip.projectId };
  }

  private slipRecipientLoc(slip: {
    recipientKind: ToolLocationKind;
    recipientUserId: string | null;
    recipientWorkerId: string | null;
    recipientCrewId: string | null;
    projectId: string | null;
  }): ToolLocationRef {
    return {
      locationKind: slip.recipientKind,
      holderUserId: slip.recipientUserId,
      holderWorkerId: slip.recipientWorkerId,
      holderCrewId: slip.recipientCrewId,
      scopeProjectId: slip.projectId,
    };
  }

  private async assertCanReadSlip(
    me: UserContext,
    slip: {
      projectId: string | null;
      recipientUserId: string | null;
      recipientCrewId: string | null;
      crewRepresentativeUserId: string | null;
    },
  ) {
    if (slip.recipientUserId === me.userId || slip.crewRepresentativeUserId === me.userId) return;
    if (can(me, 'CONG_CU_XEM', slip.projectId)) {
      if (hasFullToolView(me, slip.projectId)) return;
      const led = await crewIdsLedBy(this.prisma, me.userId);
      if (slip.recipientCrewId && led.includes(slip.recipientCrewId)) return;
    }
    throw new NotFoundException('Không tìm thấy phiếu.');
  }

  private async canUploadSignatureForSlip(
    me: UserContext,
    slip: {
      projectId: string | null;
      recipientUserId: string | null;
      recipientWorkerId: string | null;
      recipientCrewId: string | null;
      crewRepresentativeUserId: string | null;
    },
  ): Promise<boolean> {
    if (can(me, 'CONG_CU_CAP_PHAT', slip.projectId)) return true;
    if (slip.recipientUserId === me.userId || slip.crewRepresentativeUserId === me.userId) return true;
    return this.isCrewLeaderForSlip(me, slip);
  }

  private async isCrewLeaderForSlip(
    me: UserContext,
    slip: {
      projectId: string | null;
      recipientWorkerId: string | null;
      recipientCrewId: string | null;
      crewRepresentativeUserId: string | null;
    },
  ): Promise<boolean> {
    if (slip.crewRepresentativeUserId === me.userId) return true;
    if (slip.recipientCrewId) {
      const crew = await this.prisma.crew.findUnique({ where: { id: slip.recipientCrewId }, select: { leaderUserId: true } });
      if (crew?.leaderUserId === me.userId) return true;
    }
    if (slip.recipientWorkerId) {
      const worker = await this.prisma.worker.findUnique({ where: { id: slip.recipientWorkerId }, select: { crewId: true } });
      if (worker?.crewId) {
        const crew = await this.prisma.crew.findUnique({ where: { id: worker.crewId }, select: { leaderUserId: true } });
        if (crew?.leaderUserId === me.userId) return true;
      }
    }
    // Vai trò DOI_TRUONG trên đúng dự án của phiếu
    return me.roles.some((r) => r.role === 'DOI_TRUONG' && (r.projectId === null || r.projectId === slip.projectId));
  }

  private async assertCanSignIssueSlip(
    me: UserContext,
    slip: {
      projectId: string | null;
      recipientKind: ToolLocationKind;
      recipientUserId: string | null;
      recipientWorkerId: string | null;
      recipientCrewId: string | null;
      crewRepresentativeUserId: string | null;
    },
    signMethod: 'XAC_NHAN_TREN_UNG_DUNG' | 'ANH_CHU_KY' | 'DOI_TRUONG_XAC_NHAN_HO',
    hasSignatureImage: boolean,
  ): Promise<void> {
    if (signMethod === 'XAC_NHAN_TREN_UNG_DUNG') {
      if (slip.recipientKind === 'CONG_NHAN') {
        throw new BadRequestException('Công nhân không có tài khoản không thể xác nhận trên ứng dụng; dùng ANH_CHU_KY hoặc DOI_TRUONG_XAC_NHAN_HO.');
      }
      const expectedSigner = slip.recipientKind === 'NGUOI_DUNG' ? slip.recipientUserId : slip.crewRepresentativeUserId;
      if (!expectedSigner || expectedSigner !== me.userId) {
        throw new ForbiddenException('Chỉ đúng người nhận (hoặc tổ trưởng đại diện) mới bấm xác nhận trên ứng dụng được.');
      }
      return;
    }
    if (signMethod === 'ANH_CHU_KY') {
      if (!hasSignatureImage) {
        throw new BadRequestException('Ký nhận bằng ảnh chữ ký bắt buộc có ảnh chữ ký hoặc ảnh phiếu giấy.');
      }
      const ok =
        can(me, 'CONG_CU_CAP_PHAT', slip.projectId) ||
        slip.recipientUserId === me.userId ||
        slip.crewRepresentativeUserId === me.userId;
      if (!ok) throw new ForbiddenException('Bạn không có quyền hoàn tất ký nhận phiếu này.');
      return;
    }
    // DOI_TRUONG_XAC_NHAN_HO
    if (slip.recipientKind !== 'CONG_NHAN' && slip.recipientKind !== 'TO_DOI') {
      throw new BadRequestException('Đội trưởng xác nhận hộ chỉ áp dụng khi cấp cho công nhân hoặc tổ đội.');
    }
    if (!hasSignatureImage) {
      throw new BadRequestException('Đội trưởng xác nhận hộ bắt buộc đính kèm ảnh ký nhận.');
    }
    if (!(await this.isCrewLeaderForSlip(me, slip))) {
      throw new ForbiddenException('Chỉ đội trưởng (tổ trưởng của tổ hoặc vai trò Đội trưởng tại dự án) mới xác nhận hộ được.');
    }
  }

  private async resolveRecipient(
    input: {
      nguoiNhanId?: string | null;
      congNhanId?: string | null;
      toDoiId?: string | null;
      daiDienToDoiId?: string | null;
    },
    kind: ToolIssueSlipKind,
    scopeProjectId: string | null,
    allowWorkers: boolean,
  ): Promise<{
    kind: 'NGUOI_DUNG' | 'CONG_NHAN' | 'TO_DOI';
    userId: string | null;
    workerId: string | null;
    crewId: string | null;
    crewRepUserId: string | null;
    loc: ToolLocationRef;
  }> {
    const count = (input.nguoiNhanId ? 1 : 0) + (input.congNhanId ? 1 : 0) + (input.toDoiId ? 1 : 0);
    if (count !== 1) {
      throw new BadRequestException('Phải chọn đúng một đối tượng: người dùng (nguoiNhanId), công nhân (congNhanId) hoặc tổ đội (toDoiId).');
    }
    if (input.nguoiNhanId) {
      const user = await this.prisma.user.findUnique({ where: { id: input.nguoiNhanId }, select: { id: true, active: true, external: true } });
      if (!user || user.external) throw new NotFoundException('Không tìm thấy người dùng nội bộ.');
      if (kind === 'CAP_PHAT' && !user.active) throw new ConflictException('Tài khoản người nhận đã ngừng hoạt động.');
      return {
        kind: 'NGUOI_DUNG',
        userId: user.id,
        workerId: null,
        crewId: null,
        crewRepUserId: null,
        loc: { locationKind: 'NGUOI_DUNG', holderUserId: user.id, scopeProjectId },
      };
    }
    if (input.congNhanId) {
      if (kind === 'CAP_PHAT' && !allowWorkers) {
        throw new ConflictException('Cấu hình hiện không cho phép cấp phát cho công nhân không có tài khoản.');
      }
      const worker = await this.prisma.worker.findUnique({ where: { id: input.congNhanId }, select: { id: true, active: true, crewId: true } });
      if (!worker) throw new NotFoundException('Không tìm thấy công nhân.');
      if (kind === 'CAP_PHAT' && !worker.active) throw new ConflictException('Công nhân đã ngừng hoạt động.');
      let crewRepUserId = input.daiDienToDoiId ?? null;
      if (!crewRepUserId && worker.crewId) {
        const crew = await this.prisma.crew.findUnique({ where: { id: worker.crewId }, select: { leaderUserId: true } });
        crewRepUserId = crew?.leaderUserId ?? null;
      }
      return {
        kind: 'CONG_NHAN',
        userId: null,
        workerId: worker.id,
        crewId: null,
        crewRepUserId,
        loc: { locationKind: 'CONG_NHAN', holderWorkerId: worker.id, scopeProjectId },
      };
    }
    const crew = await this.prisma.crew.findUnique({ where: { id: input.toDoiId! }, select: { id: true, active: true, leaderUserId: true } });
    if (!crew) throw new NotFoundException('Không tìm thấy tổ đội.');
    if (kind === 'CAP_PHAT' && !crew.active) throw new ConflictException('Tổ đội đã ngừng hoạt động.');
    const crewRepUserId = input.daiDienToDoiId ?? crew.leaderUserId ?? null;
    if (crewRepUserId) {
      const rep = await this.prisma.user.findUnique({ where: { id: crewRepUserId }, select: { id: true, external: true } });
      if (!rep || rep.external) throw new NotFoundException('Không tìm thấy người đại diện tổ đội.');
    }
    return {
      kind: 'TO_DOI',
      userId: null,
      workerId: null,
      crewId: crew.id,
      crewRepUserId,
      loc: { locationKind: 'TO_DOI', holderCrewId: crew.id, scopeProjectId },
    };
  }

  private async prepareLines(
    kind: ToolIssueSlipKind,
    poolLoc: ToolLocationRef,
    recipientLoc: ToolLocationRef,
    rawLines: z.infer<typeof SlipLineInput>[],
  ): Promise<{ toolTypeId: string; toolItemId: string | null; quantity: bigint; condition: ToolCondition; canSuaConfirmed: boolean; note: string | null }[]> {
    const itemIds = rawLines.map((l) => l.caiId).filter((v): v is string => Boolean(v));
    const items = itemIds.length ? await this.prisma.toolItem.findMany({ where: { id: { in: itemIds } } }) : [];
    const itemsById = new Map(items.map((i) => [i.id, i]));

    const typeIds = new Set<string>();
    for (const l of rawLines) if (l.loaiId) typeIds.add(l.loaiId);
    for (const i of items) typeIds.add(i.toolTypeId);
    const types = await this.prisma.toolType.findMany({ where: { id: { in: [...typeIds] } } });
    const typesById = new Map(types.map((t) => [t.id, t]));

    const problems: string[] = [];
    const seenItems = new Set<string>();
    const seenLotTypes = new Set<string>();
    const prepared: { toolTypeId: string; toolItemId: string | null; quantity: bigint; condition: ToolCondition; canSuaConfirmed: boolean; note: string | null }[] = [];

    rawLines.forEach((line, idx) => {
      const at = `Dòng ${idx + 1}`;
      if (line.caiId) {
        const item = itemsById.get(line.caiId);
        if (!item) {
          problems.push(`${at}: không tìm thấy công cụ theo cái.`);
          return;
        }
        if (line.loaiId && line.loaiId !== item.toolTypeId) {
          problems.push(`${at}: công cụ không khớp với loại công cụ đã chọn.`);
          return;
        }
        if (seenItems.has(item.id)) {
          problems.push(`${at}: công cụ "${item.code}" bị ghi trùng trong phiếu.`);
          return;
        }
        seenItems.add(item.id);
        prepared.push({
          toolTypeId: item.toolTypeId,
          toolItemId: item.id,
          quantity: QUANTITY_SCALE,
          condition: kind === 'CAP_PHAT' ? item.condition : (line.tinhTrang ?? 'TOT'),
          canSuaConfirmed: Boolean(line.xacNhanVanDungDuoc),
          note: line.ghiChu ?? null,
        });
      } else {
        if (!line.loaiId) {
          problems.push(`${at}: cần chọn cái (caiId) hoặc loại công cụ theo lô (loaiId).`);
          return;
        }
        const type = typesById.get(line.loaiId);
        if (!type) {
          problems.push(`${at}: không tìm thấy loại công cụ.`);
          return;
        }
        if (type.trackingMode !== 'THEO_LO') {
          problems.push(`${at}: loại "${type.code}" theo dõi từng cái, bắt buộc chọn mã cái (caiId).`);
          return;
        }
        if (!line.soLuong) {
          problems.push(`${at}: dòng theo lô "${type.code}" bắt buộc có số lượng.`);
          return;
        }
        const lotKey = `${type.id}:${kind === 'THU_HOI' ? (line.tinhTrang ?? 'TOT') : 'CAP'}`;
        if (seenLotTypes.has(lotKey)) {
          problems.push(`${at}: loại theo lô "${type.code}" bị ghi trùng trong phiếu.`);
          return;
        }
        seenLotTypes.add(lotKey);
        prepared.push({
          toolTypeId: type.id,
          toolItemId: null,
          quantity: line.soLuong,
          condition: line.tinhTrang ?? 'TOT',
          canSuaConfirmed: false,
          note: line.ghiChu ?? null,
        });
      }
    });

    if (problems.length) throw new BadRequestException({ message: 'Các dòng phiếu chưa hợp lệ.', chiTiet: problems });

    await this.verifyLinesAvailable(
      this.prisma,
      kind,
      poolLoc,
      recipientLoc,
      prepared.map((p) => ({
        toolTypeId: p.toolTypeId,
        toolItemId: p.toolItemId,
        quantity: { toFixed: () => formatQuantity(p.quantity) },
        condition: p.condition,
        canSuaConfirmed: p.canSuaConfirmed,
      })),
    );

    return prepared;
  }

  /**
   * Kiểm tra từng dòng phiếu đủ điều kiện vị trí, tình trạng và tồn lô (gọi cả lúc lập, gửi ký và dưới khóa khi hoàn tất).
   */
  private async verifyLinesAvailable(
    db: Pick<PrismaService, 'toolItem' | 'toolLotBalance'>,
    kind: ToolIssueSlipKind,
    poolLoc: ToolLocationRef,
    recipientLoc: ToolLocationRef,
    lines: readonly {
      toolTypeId: string;
      toolItemId: string | null;
      quantity: { toFixed(d: number): string };
      condition: ToolCondition;
      canSuaConfirmed: boolean;
    }[],
  ): Promise<void> {
    const expectedFromLoc = kind === 'CAP_PHAT' ? poolLoc : recipientLoc;
    const expectedFromKey = locationKey(expectedFromLoc);

    const itemIds = lines.map((l) => l.toolItemId).filter((v): v is string => v !== null);
    const items = itemIds.length ? await db.toolItem.findMany({ where: { id: { in: itemIds } } }) : [];
    const itemsById = new Map(items.map((i) => [i.id, i]));

    const lotDemand = new Map<string, bigint>();
    for (const line of lines) {
      if (line.toolItemId) {
        const item = itemsById.get(line.toolItemId);
        if (!item) throw new NotFoundException('Không tìm thấy công cụ trong danh sách.');
        if (item.locationKind === 'DANG_CHUYEN') {
          throw new ConflictException(`Công cụ "${item.code}" đang điều chuyển, không thể ${kind === 'CAP_PHAT' ? 'cấp phát' : 'thu hồi'}.`);
        }
        const curKey = locationKey(itemLocationRef(item));
        if (curKey !== expectedFromKey) {
          throw new ConflictException(
            kind === 'CAP_PHAT'
              ? `Công cụ "${item.code}" không nằm ở kho/dự án lập phiếu (có thể đang ở dự án khác hoặc người khác đang giữ).`
              : `Công cụ "${item.code}" hiện không do đối tượng trên phiếu nắm giữ tại dự án/kho này.`,
          );
        }
        if (kind === 'CAP_PHAT') {
          if (item.condition === 'HONG' || item.condition === 'MAT' || item.condition === 'DANG_SUA' || item.condition === 'THANH_LY') {
            throw new ConflictException(`Công cụ "${item.code}" đang ở tình trạng ${item.condition}, không thể cấp phát.`);
          }
          if (item.condition === 'CAN_SUA' && !line.canSuaConfirmed) {
            throw new BadRequestException(`Công cụ "${item.code}" đang ở tình trạng Cần sửa: phải xác nhận "vẫn dùng được" mới cấp phát được.`);
          }
        }
      } else {
        const qty = parseQuantity(line.quantity.toFixed(4)) ?? 0n;
        lotDemand.set(line.toolTypeId, (lotDemand.get(line.toolTypeId) ?? 0n) + qty);
      }
    }

    for (const [toolTypeId, needed] of lotDemand) {
      const bal = await db.toolLotBalance.findUnique({
        where: { toolTypeId_locationKey: { toolTypeId, locationKey: expectedFromKey } },
      });
      const avail = bal ? (parseQuantity(bal.quantity.toFixed(4)) ?? 0n) : 0n;
      if (avail < needed) {
        throw new ConflictException(
          kind === 'CAP_PHAT'
            ? `Số lượng công cụ theo lô tại kho/dự án không đủ để cấp phát (còn ${formatQuantity(avail)}, cần ${formatQuantity(needed)}).`
            : `Đối tượng không giữ đủ số lượng công cụ theo lô để thu hồi (đang giữ ${formatQuantity(avail)}, thu hồi ${formatQuantity(needed)}).`,
        );
      }
    }
  }

  private async formatSlips(slips: (Parameters<typeof toolIssueSlipView>[0])[]) {
    const typeIds = new Set<string>();
    const itemIds = new Set<string>();
    for (const s of slips) {
      for (const l of s.lines ?? []) {
        typeIds.add(l.toolTypeId);
        if (l.toolItemId) itemIds.add(l.toolItemId);
      }
    }
    const [types, items] = await Promise.all([
      typeIds.size ? this.prisma.toolType.findMany({ where: { id: { in: [...typeIds] } } }) : [],
      itemIds.size ? this.prisma.toolItem.findMany({ where: { id: { in: [...itemIds] } } }) : [],
    ]);
    const typesById = new Map(types.map((t) => [t.id, t]));
    const itemsById = new Map(items.map((i) => [i.id, i]));
    return slips.map((s) => toolIssueSlipView(s, typesById, itemsById));
  }
}
