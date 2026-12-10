// VC-3 (docs/74): phiếu chuyển giao tài liệu kho hồ sơ cho bên ngoài (chủ đầu tư, tư vấn giám sát, thầu phụ).
//
// Một phiếu = số phiếu PCG-<năm>-<số> + mục đích (để thi công, để duyệt, để biết) + danh mục tài liệu, mỗi dòng ghi lại ĐÚNG phiên bản
// đang hiện hành lúc gửi (tên, số văn bản, số phiên bản, tên tệp, mã băm) — bằng chứng đã giao bản nào cho ai, ngày nào.
// Dùng lại chia sẻ có hạn M28-8: mỗi dòng tạo một DocumentShare cho tài khoản ngoài nhận phiếu, nên bên nhận xem, tải qua đường
// `kho-ho-so/duoc-chia-se*` sẵn có (nhật ký mở, số lần mở, độ mật kiểm lại mỗi lần mở).
//
// Người lập (nội bộ) — cùng điều kiện như chia sẻ M28-8, áp cho TỪNG tài liệu:
//   - xem được tài liệu; tài liệu MAT không chuyển giao; HAN_CHE cần quyền quản lý kho; còn lại KHO_HO_SO_CHIA_SE (hoặc quản lý kho);
//   - cho tải chỉ khi chính mình được tải mọi tài liệu; tài liệu đã hủy, đã hủy tệp, chưa có phiên bản thì không đưa vào phiếu;
//   - mọi tài liệu cùng một kho (cùng dự án, hoặc cùng kho công ty / đơn vị); người nhận là tài khoản ngoài của đúng dự án đó;
//   - hạn bắt buộc, không quá khoHoSo.chiaSeToiDaNgay ngày.
//   - Mục đích "để thi công": không gửi tài liệu đã bị thay thế; tài liệu loại hồ sơ thiết kế phải ở trạng thái Phát hành, được dùng
//     thi công (vòng đời VC-1d, PL-85 CHUA-DOI-CHIEU).
// Hủy phiếu: người lập hoặc người quản lý kho, chỉ khi bên nhận chưa xác nhận; bắt buộc lý do; thu hồi mọi chia sẻ của phiếu.
// Bên nhận (tài khoản ngoài): chỉ thấy phiếu gửi cho chính mình (không thấy phiếu đã hủy); bấm xác nhận đã nhận (ghi chú tùy chọn).
// Mọi thao tác ghi writeAudit; bên nhận mở phiếu ghi AccessLog nhóm HO_SO_CHIA_SE_NGOAI.
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { BEN_THI_CONG_NGOAI, ExternalAllowed } from '../access/external-access.js';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zUuid } from '../common/validation.js';
import { CDE_SETTING_KEY, cdeConfigFrom } from '../completion/records-calc.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { DocStoreScope } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { loadDocAccess, documentVisibility } from './access.js';
import { generalConfig } from './config.js';
import { documentLifecycle } from './doc-store.controller.js';
import { canManageShares, canShareOut, externalRecipient, shareActive, shareExpiryProblem } from './share.controller.js';

const MISSING = 'Không tìm thấy phiếu chuyển giao.';
const DENIED = 'Phiếu chuyển giao không dành cho bạn hoặc đã hủy.';
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
/** Số tài liệu tối đa trong một phiếu (giới hạn kỹ thuật để một giao dịch không quá lớn). */
export const MAX_TRANSMITTAL_ITEMS = 200;

export const TRANSMITTAL_PURPOSE_LABELS = {
  DE_THI_CONG: 'Để thi công',
  DE_DUYET: 'Để duyệt',
  DE_BIET: 'Để biết',
} as const;
export type TransmittalPurposeCode = keyof typeof TRANSMITTAL_PURPOSE_LABELS;

export const TRANSMITTAL_STATUS_LABELS = {
  DA_GUI: 'Đã gửi, chờ xác nhận',
  DA_NHAN: 'Bên nhận đã xác nhận',
  HUY: 'Đã hủy',
} as const;

const CreateInput = z.object({
  nguoiNhanId: zUuid,
  mucDich: z.enum(['DE_THI_CONG', 'DE_DUYET', 'DE_BIET'], { message: 'Mục đích phải là để thi công, để duyệt hoặc để biết.' }),
  taiLieuIds: z.array(zUuid).min(1, 'Phiếu phải có ít nhất một tài liệu.').max(MAX_TRANSMITTAL_ITEMS, `Một phiếu tối đa ${MAX_TRANSMITTAL_ITEMS} tài liệu.`),
  choTai: z.boolean().default(false),
  hetHan: z.coerce.date({ message: 'Phải ghi hạn xem tài liệu.' }),
  ghiChu: z.string().trim().max(2000).optional(),
});
const CancelInput = z.object({ lyDo: z.string({ message: 'Phải ghi lý do hủy phiếu.' }).trim().min(1, 'Phải ghi lý do hủy phiếu.').max(1000) });
const ConfirmInput = z.object({ ghiChu: z.string().trim().max(1000).optional() });

/** Số phiếu PCG-<năm>-<4 chữ số> theo năm giờ Việt Nam (thuần). */
export function transmittalNumber(at: Date, lastNumber: string | null): string {
  const prefix = `PCG-${new Date(at.getTime() + VN_OFFSET_MS).getUTCFullYear()}-`;
  const seq = lastNumber?.startsWith(prefix) ? Number(lastNumber.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

/** Tài liệu ứng viên của phiếu — chỉ những trường cần cho các kiểm tra thuần. */
export interface TransmittalCandidate {
  name: string;
  scope: DocStoreScope;
  projectId: string | null;
  orgUnitId: string | null;
  confidentiality: string;
  status: string;
  disposalStatus: string;
  versionCount: number;
  /** null = không áp vòng đời (không phải hồ sơ thiết kế); true/false = được dùng thi công hay không (VC-1d). */
  usableForConstruction: boolean | null;
}

/**
 * Lỗi nội dung phiếu (thuần, không xét quyền người lập): cùng một kho, không MAT, không hủy, có phiên bản; để thi công thì không gửi bản
 * bị thay thế và hồ sơ thiết kế phải được dùng thi công. Trả câu báo lỗi hoặc null.
 */
export function transmittalProblem(purpose: TransmittalPurposeCode, documents: readonly TransmittalCandidate[]): string | null {
  if (!documents.length) return 'Phiếu phải có ít nhất một tài liệu.';
  const first = documents[0]!;
  if (documents.some((d) => d.scope !== first.scope || d.projectId !== first.projectId || d.orgUnitId !== first.orgUnitId)) {
    return 'Một phiếu chỉ gồm tài liệu của cùng một dự án (hoặc cùng kho công ty, cùng kho đơn vị).';
  }
  const names = (pick: (d: TransmittalCandidate) => boolean) => documents.filter(pick).map((d) => d.name).join(', ');
  const secret = names((d) => d.confidentiality === 'MAT');
  if (secret) return `Tài liệu mật không chuyển giao ra ngoài được: ${secret}.`;
  const cancelled = names((d) => d.status === 'HUY' || d.disposalStatus === 'DA_HUY_TEP');
  if (cancelled) return `Tài liệu đã hủy hoặc đã hủy tệp: ${cancelled}.`;
  const empty = names((d) => d.versionCount === 0);
  if (empty) return `Tài liệu chưa có tệp: ${empty}.`;
  if (purpose === 'DE_THI_CONG') {
    const replaced = names((d) => d.status === 'THAY_THE');
    if (replaced) return `Tài liệu đã bị thay thế không gửi để thi công được: ${replaced}.`;
    const notReleased = names((d) => d.usableForConstruction === false);
    if (notReleased) return `Hồ sơ thiết kế chưa Phát hành nên chưa được dùng thi công: ${notReleased}. Hãy chọn mục đích để duyệt hoặc để biết.`;
  }
  return null;
}

type TransmittalRow = {
  id: string; number: string; scope: DocStoreScope; projectId: string | null; purpose: TransmittalPurposeCode; recipientId: string; note: string | null;
  canDownload: boolean; expiresAt: Date; status: 'DA_GUI' | 'DA_NHAN' | 'HUY'; createdById: string; createdAt: Date; receivedAt: Date | null;
  receivedNote: string | null; cancelledAt: Date | null; cancelledById: string | null; cancelReason: string | null;
  items: { id: string; position: number; documentId: string; versionId: string; versionNumber: number; documentName: string; documentNumber: string | null; fileName: string | null; sha256: string | null; shareId: string }[];
};

function viewHeader(row: TransmittalRow, names: Map<string, string>) {
  return {
    id: row.id, so: row.number, phamVi: row.scope, duAnId: row.projectId, mucDich: row.purpose, mucDichNhan: TRANSMITTAL_PURPOSE_LABELS[row.purpose],
    nguoiNhanId: row.recipientId, nguoiNhan: names.get(row.recipientId) ?? null, ghiChu: row.note, choTai: row.canDownload, hetHan: row.expiresAt,
    trangThai: row.status, trangThaiNhan: TRANSMITTAL_STATUS_LABELS[row.status], nguoiLapId: row.createdById, nguoiLap: names.get(row.createdById) ?? null,
    luc: row.createdAt, daNhanLuc: row.receivedAt, ghiChuNhan: row.receivedNote, huyLuc: row.cancelledAt, lyDoHuy: row.cancelReason, soTaiLieu: row.items.length,
  };
}

@Controller()
export class DocTransmittalController {
  constructor(private readonly prisma: PrismaService) {}

  private async names(ids: (string | null)[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (!unique.length) return new Map();
    const users = await this.prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true } });
    return new Map(users.map((user) => [user.id, user.fullName]));
  }

  private async load(id: string): Promise<TransmittalRow | null> {
    if (!zUuid.safeParse(id).success) return null;
    return this.prisma.documentTransmittal.findUnique({ where: { id }, include: { items: { orderBy: { position: 'asc' } } } }) as Promise<TransmittalRow | null>;
  }

  /** Người nội bộ xem được phiếu: người lập, hoặc người có quyền chia sẻ ra ngoài ở kho của phiếu. */
  private canSee(me: UserContext, row: { createdById: string; scope: DocStoreScope; projectId: string | null }): boolean {
    return !me.external && (row.createdById === me.userId || canShareOut(me, row));
  }

  // ---------------------------------------------------------------- phía nội bộ: lập, xem, hủy

  @Post('kho-ho-so/phieu-chuyen-giao')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không lập phiếu chuyển giao được.');
    const input = parseInput(CreateInput, body);
    const ids = [...new Set(input.taiLieuIds)];
    if (ids.length !== input.taiLieuIds.length) throw new BadRequestException('Danh mục có tài liệu bị trùng.');

    // Từng tài liệu: xem được (không thì 404 như không có), quyền chia sẻ theo độ mật, quyền tải khi cho tải.
    const access = await loadDocAccess(this.prisma, me);
    const documents: Prisma.ProjectDocumentGetPayload<{ include: { versions: true } }>[] = [];
    for (const id of ids) {
      const seen = await documentVisibility(this.prisma, me, id, access);
      const document = seen.visible
        ? await this.prisma.projectDocument.findUnique({ where: { id }, include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } } })
        : null;
      if (!document) throw new NotFoundException('Không tìm thấy tài liệu.');
      if (document.confidentiality === 'HAN_CHE') {
        if (!canManageShares(me, document)) throw new ForbiddenException(`Chuyển giao tài liệu hạn chế cần quyền KHO_HO_SO_QUAN_LY: ${document.name}.`);
      } else if (document.confidentiality !== 'MAT' && !canShareOut(me, document)) {
        throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền KHO_HO_SO_CHIA_SE).');
      }
      if (input.choTai && !seen.download) throw new ForbiddenException(`Bạn chỉ được xem tài liệu này nên không chuyển giao cho tải được: ${document.name}.`);
      documents.push(document);
    }

    const cde = cdeConfigFrom((await this.prisma.appSetting.findUnique({ where: { key: CDE_SETTING_KEY } }))?.value);
    const problem = transmittalProblem(input.mucDich, documents.map((d) => ({
      name: d.name, scope: d.scope, projectId: d.projectId, orgUnitId: d.orgUnitId, confidentiality: d.confidentiality, status: d.status,
      disposalStatus: d.disposalStatus, versionCount: d.versions.length, usableForConstruction: documentLifecycle(d, cde)?.duocDungThiCong ?? null,
    })));
    if (problem) throw new BadRequestException(problem);
    const first = documents[0]!;
    const config = await generalConfig(this.prisma);
    const expiry = shareExpiryProblem(input.hetHan, config.chiaSeToiDaNgay);
    if (expiry) throw new BadRequestException(expiry.replace('Hạn chia sẻ', 'Hạn xem tài liệu'));
    const recipient = await externalRecipient(this.prisma, input.nguoiNhanId, first);

    const versionIds = documents.map((d) => d.versions[0]!.id);
    const files = await this.prisma.attachment.findMany({
      where: { entityType: 'ProjectDocumentVersion', entityId: { in: versionIds } },
      select: { entityId: true, fileName: true, sha256: true },
    });
    const fileOf = new Map(files.map((file) => [file.entityId, file]));

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('phieu-chuyen-giao-vc3'))`;
      const now = new Date();
      const last = await tx.documentTransmittal.findFirst({ where: { number: { startsWith: transmittalNumber(now, null).slice(0, 9) } }, orderBy: { number: 'desc' }, select: { number: true } });
      const number = transmittalNumber(now, last?.number ?? null);
      const reason = `Phiếu chuyển giao ${number} — ${TRANSMITTAL_PURPOSE_LABELS[input.mucDich].toLowerCase()}`;
      const items = [];
      for (const [index, document] of documents.entries()) {
        const share = await tx.documentShare.create({
          data: { documentId: document.id, userId: recipient.id, canDownload: input.choTai, reason, expiresAt: input.hetHan, sharedById: me.userId },
        });
        await writeAudit(tx, {
          entityType: 'DocumentShare', entityId: share.id, action: 'CHIA_SE_NGOAI', projectId: document.projectId, userId: me.userId,
          after: { taiLieuId: document.id, nguoiDungId: recipient.id, choTai: input.choTai, hetHan: input.hetHan, lyDo: reason, phieuChuyenGiao: number },
        });
        const version = document.versions[0]!;
        const file = fileOf.get(version.id);
        items.push({
          position: index + 1, documentId: document.id, versionId: version.id, versionNumber: version.versionNumber, documentName: document.name,
          documentNumber: document.documentNumber, fileName: file?.fileName ?? null, sha256: file?.sha256 ?? null, shareId: share.id,
        });
      }
      const row = await tx.documentTransmittal.create({
        data: {
          number, scope: first.scope, projectId: first.projectId, purpose: input.mucDich, recipientId: recipient.id, note: input.ghiChu || null,
          canDownload: input.choTai, expiresAt: input.hetHan, createdById: me.userId, items: { create: items },
        },
        include: { items: { orderBy: { position: 'asc' } } },
      });
      await writeAudit(tx, {
        entityType: 'DocumentTransmittal', entityId: row.id, action: 'LAP_PHIEU_CHUYEN_GIAO', projectId: row.projectId, userId: me.userId,
        after: {
          so: number, mucDich: input.mucDich, nguoiNhanId: recipient.id, choTai: input.choTai, hetHan: input.hetHan,
          danhMuc: items.map((item) => ({ taiLieuId: item.documentId, phienBan: item.versionNumber, sha256: item.sha256 })),
        },
      });
      return row;
    });
    return this.detailView(created as TransmittalRow);
  }

  private async detailView(row: TransmittalRow, forRecipient = false) {
    const shares = await this.prisma.documentShare.findMany({ where: { id: { in: row.items.map((item) => item.shareId) } } });
    const shareOf = new Map(shares.map((share) => [share.id, share]));
    const names = await this.names([row.recipientId, row.createdById, row.cancelledById]);
    return {
      ...viewHeader(row, names),
      ...(forRecipient ? {} : { nguoiHuyId: row.cancelledById, nguoiHuy: row.cancelledById ? names.get(row.cancelledById) ?? null : null }),
      danhMuc: row.items.map((item) => {
        const share = shareOf.get(item.shareId);
        const base = {
          stt: item.position, taiLieuId: item.documentId, ten: item.documentName, soVanBan: item.documentNumber, phienBanId: item.versionId,
          phienBan: item.versionNumber, tenTep: item.fileName, sha256: item.sha256, chiaSeId: item.shareId, conHieuLuc: share ? shareActive(share) : false,
        };
        return forRecipient ? base : { ...base, soLanMo: share?.openCount ?? 0, moLanCuoi: share?.lastOpenedAt ?? null, thuHoiLuc: share?.revokedAt ?? null };
      }),
    };
  }

  /** Danh sách phiếu người gọi xem được; lọc theo dự án, trạng thái, tài liệu (để xem tài liệu đã giao cho ai). */
  @Get('kho-ho-so/phieu-chuyen-giao')
  async list(@CurrentUser() me: UserContext, @Query('duAnId') duAnId?: string, @Query('trangThai') trangThai?: string, @Query('taiLieuId') taiLieuId?: string) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài xem phiếu gửi cho mình ở mục Phiếu chuyển giao đến.');
    if (duAnId && !zUuid.safeParse(duAnId).success) throw new BadRequestException('Mã dự án không hợp lệ.');
    if (taiLieuId && !zUuid.safeParse(taiLieuId).success) throw new BadRequestException('Mã tài liệu không hợp lệ.');
    if (trangThai && !(trangThai in TRANSMITTAL_STATUS_LABELS)) throw new BadRequestException('Trạng thái không hợp lệ.');
    const rows = (await this.prisma.documentTransmittal.findMany({
      where: {
        ...(duAnId ? { projectId: duAnId } : {}),
        ...(trangThai ? { status: trangThai as TransmittalRow['status'] } : {}),
        ...(taiLieuId ? { items: { some: { documentId: taiLieuId } } } : {}),
      },
      include: { items: { orderBy: { position: 'asc' } } },
      orderBy: { createdAt: 'desc' },
      take: 500,
    })) as TransmittalRow[];
    const visible = rows.filter((row) => this.canSee(me, row));
    const names = await this.names(visible.flatMap((row) => [row.recipientId, row.createdById]));
    return visible.map((row) => viewHeader(row, names));
  }

  @Get('kho-ho-so/phieu-chuyen-giao/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const row = await this.load(id);
    if (!row || !this.canSee(me, row)) throw new NotFoundException(MISSING);
    return this.detailView(row);
  }

  @Post('kho-ho-so/phieu-chuyen-giao/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const row = await this.load(id);
    if (!row || !this.canSee(me, row)) throw new NotFoundException(MISSING);
    const input = parseInput(CancelInput, body ?? {});
    if (row.createdById !== me.userId && !canManageShares(me, row)) throw new ForbiddenException('Chỉ người lập phiếu hoặc người quản lý kho hủy được phiếu.');
    if (row.status === 'HUY') throw new BadRequestException('Phiếu đã hủy.');
    if (row.status === 'DA_NHAN') throw new BadRequestException('Bên nhận đã xác nhận nên không hủy được phiếu. Muốn dừng cho xem thì thu hồi chia sẻ của từng tài liệu.');
    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      // Khóa theo trạng thái: chỉ cập nhật khi vẫn DA_GUI (bên nhận vừa xác nhận thì thôi).
      const changed = await tx.documentTransmittal.updateMany({
        where: { id: row.id, status: 'DA_GUI' },
        data: { status: 'HUY', cancelledAt: now, cancelledById: me.userId, cancelReason: input.lyDo },
      });
      if (changed.count !== 1) throw new BadRequestException('Phiếu vừa đổi trạng thái, hãy tải lại.');
      const shareIds = row.items.map((item) => item.shareId);
      await tx.documentShare.updateMany({ where: { id: { in: shareIds }, revokedAt: null }, data: { revokedAt: now, revokedById: me.userId } });
      await writeAudit(tx, {
        entityType: 'DocumentTransmittal', entityId: row.id, action: 'HUY_PHIEU_CHUYEN_GIAO', projectId: row.projectId, userId: me.userId,
        before: { trangThai: row.status }, after: { trangThai: 'HUY', lyDo: input.lyDo, thuHoiChiaSe: shareIds.length },
      });
      return tx.documentTransmittal.findUniqueOrThrow({ where: { id: row.id }, include: { items: { orderBy: { position: 'asc' } } } });
    });
    return this.detailView(updated as TransmittalRow);
  }

  // ---------------------------------------------------------------- phía tài khoản ngoài: phiếu gửi cho mình, xác nhận đã nhận

  /** Phiếu gửi cho CHÍNH người gọi, chưa hủy. Không thì 403 (không phân biệt không có, đã hủy, của người khác). */
  private async mineOr403(me: UserContext, id: string): Promise<TransmittalRow> {
    const row = await this.load(id);
    if (!row || row.recipientId !== me.userId || row.status === 'HUY') throw new ForbiddenException(DENIED);
    return row;
  }

  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Get('kho-ho-so/phieu-chuyen-giao-den')
  async incoming(@CurrentUser() me: UserContext) {
    const rows = (await this.prisma.documentTransmittal.findMany({
      where: { recipientId: me.userId, status: { not: 'HUY' } },
      include: { items: { orderBy: { position: 'asc' } } },
      orderBy: { createdAt: 'desc' },
      take: 500,
    })) as TransmittalRow[];
    const names = await this.names(rows.flatMap((row) => [row.recipientId, row.createdById]));
    return rows.map((row) => viewHeader(row, names));
  }

  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Get('kho-ho-so/phieu-chuyen-giao-den/:id')
  async incomingDetail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const row = await this.mineOr403(me, id);
    await this.prisma.accessLog.create({
      data: {
        kind: 'XEM_NHAY_CAM', userId: me.userId, username: me.username, category: 'HO_SO_CHIA_SE_NGOAI', projectId: row.projectId, method: 'GET',
        path: `/api/kho-ho-so/phieu-chuyen-giao-den/${row.id}`, detail: { phieuChuyenGiaoId: row.id, so: row.number },
      },
    });
    return this.detailView(row, true);
  }

  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Post('kho-ho-so/phieu-chuyen-giao-den/:id/xac-nhan')
  async confirm(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const row = await this.mineOr403(me, id);
    const input = parseInput(ConfirmInput, body ?? {});
    if (row.status === 'DA_NHAN') throw new BadRequestException('Phiếu đã được xác nhận trước đó.');
    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.documentTransmittal.updateMany({ where: { id: row.id, status: 'DA_GUI' }, data: { status: 'DA_NHAN', receivedAt: now, receivedNote: input.ghiChu || null } });
      if (changed.count !== 1) throw new BadRequestException('Phiếu vừa đổi trạng thái, hãy tải lại.');
      await writeAudit(tx, {
        entityType: 'DocumentTransmittal', entityId: row.id, action: 'XAC_NHAN_DA_NHAN', projectId: row.projectId, userId: me.userId,
        before: { trangThai: 'DA_GUI' }, after: { trangThai: 'DA_NHAN', ghiChu: input.ghiChu ?? null },
      });
      return tx.documentTransmittal.findUniqueOrThrow({ where: { id: row.id }, include: { items: { orderBy: { position: 'asc' } } } });
    });
    return this.detailView(updated as TransmittalRow, true);
  }
}
