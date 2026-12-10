// SX-13 (docs/73): xem dấu vết một hồ sơ — ai sửa, duyệt, ký gì lúc nào. Chỉ đọc AuditLog đã có.
// Không có đường tạo, sửa, xóa, đổi ngày. Không trả trước/sau thô và không trả mã người dùng.
import { Controller, ForbiddenException, Get, NotFoundException, Param } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.guard.js';
import type { UserContext } from '../access/user-context.js';
import { zUuid } from '../common/validation.js';
import { canViewDocument } from '../doc-store/access.js';
import { isConfidential, logConfidentialDocument } from '../doc-store/access-log.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { actionLabel, groupOf, isTrailKind, summarizeChange, TRAIL_CAP, TRAIL_KINDS, type TrailKind } from './dossier-trail.js';

const NOT_FOUND = 'Không tìm thấy hồ sơ.';

interface TrailTarget {
  entity: string;
  loaiNhan: string;
  tieuDe: string;
  duAnId: string | null;
  kyLoai: 'NGHIEM_THU' | 'THANH_TOAN' | null;
  confidential: { id: string; confidentiality: string; projectId: string | null } | null;
}

function vnDate(value: Date): string {
  const [year, month, day] = value.toISOString().slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}

function withTitle(number: string, title: string | null | undefined): string {
  const name = title?.trim();
  return name ? `${number} — ${name}` : number;
}

@Controller()
export class DossierTrailController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('dau-vet-ho-so/:loai/:id')
  async show(@CurrentUser() me: UserContext, @Param('loai') loai: string, @Param('id') id: string) {
    // 403 trước khi tra cứu để không lộ hồ sơ có hay không.
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
    if (!isTrailKind(loai) || !zUuid.safeParse(id).success) throw new NotFoundException(NOT_FOUND);
    const target = await this.loadTarget(me, loai, id);
    if (!target) throw new NotFoundException(NOT_FOUND);
    if (target.confidential) {
      await logConfidentialDocument(this.prisma, me, target.confidential, {
        kind: 'XEM_NHAY_CAM',
        path: `/api/dau-vet-ho-so/tai-lieu/${id}`,
        action: 'XEM_DAU_VET',
      });
    }
    const pairs = await this.relatedPairs(loai, id, target);
    const or: Prisma.AuditLogWhereInput[] = pairs.map((pair) => ({ entityType: pair.entityType, entityId: pair.entityId }));
    if (target.kyLoai && target.duAnId) {
      or.push({
        projectId: target.duAnId,
        AND: [
          { after: { path: ['doiTuongId'], equals: id } },
          { after: { path: ['loai'], equals: target.kyLoai } },
        ],
      });
    }
    const rows = await this.prisma.auditLog.findMany({
      where: { OR: or },
      orderBy: [{ at: 'asc' }, { id: 'asc' }],
      take: TRAIL_CAP + 1,
    });
    const shown = rows.slice(0, TRAIL_CAP);
    const userIds = [...new Set(shown.map((row) => row.userId).filter((userId): userId is string => Boolean(userId)))];
    const users = userIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } })
      : [];
    const nameOf = new Map(users.map((user) => [user.id, user.fullName.trim() || 'Không rõ người']));
    return {
      loai,
      id,
      loaiNhan: target.loaiNhan,
      tieuDe: target.tieuDe,
      duAnId: target.duAnId,
      chiXem: true,
      conNua: rows.length > TRAIL_CAP,
      dong: shown.map((row) => ({
        id: row.id,
        luc: row.at.toISOString(),
        nguoi: row.userId ? (nameOf.get(row.userId) ?? 'Không rõ người') : 'Hệ thống',
        nhom: groupOf(row.action),
        hanhDong: row.action,
        nhan: actionLabel(row.action),
        moTa: summarizeChange(row.before, row.after),
      })),
    };
  }

  private async loadTarget(me: UserContext, loai: TrailKind, id: string): Promise<TrailTarget | null> {
    const kind = TRAIL_KINDS[loai];
    if (loai === 'tai-lieu') {
      if (!(await canViewDocument(this.prisma, me, id))) return null;
      const doc = await this.prisma.projectDocument.findUnique({
        where: { id },
        select: { id: true, name: true, projectId: true, confidentiality: true },
      });
      if (!doc) return null;
      return {
        entity: kind.entity,
        loaiNhan: kind.loaiNhan,
        tieuDe: doc.name,
        duAnId: doc.projectId,
        kyLoai: null,
        confidential: isConfidential(doc.confidentiality) ? doc : null,
      };
    }
    const scoped = this.prisma.forUser(me);
    if (loai === 'nghiem-thu') {
      const row = await scoped.acceptanceRecord.findUnique({ where: { id }, select: { projectId: true, number: true } });
      return row && { entity: kind.entity, loaiNhan: kind.loaiNhan, tieuDe: `Biên bản nghiệm thu ${row.number}`, duAnId: row.projectId, kyLoai: 'NGHIEM_THU', confidential: null };
    }
    if (loai === 'nhat-ky') {
      const row = await scoped.siteDiary.findUnique({ where: { id }, select: { projectId: true, date: true } });
      return row && { entity: kind.entity, loaiNhan: kind.loaiNhan, tieuDe: `Nhật ký ngày ${vnDate(row.date)}`, duAnId: row.projectId, kyLoai: null, confidential: null };
    }
    if (loai === 'ky-thanh-toan') {
      const row = await scoped.paymentPeriod.findUnique({ where: { id }, select: { projectId: true, periodNo: true } });
      return row && { entity: kind.entity, loaiNhan: kind.loaiNhan, tieuDe: `Kỳ ${row.periodNo}`, duAnId: row.projectId, kyLoai: 'THANH_TOAN', confidential: null };
    }
    if (loai === 'hop-dong') {
      const row = await scoped.contract.findUnique({ where: { id }, select: { projectId: true, number: true, title: true } });
      return row && { entity: kind.entity, loaiNhan: kind.loaiNhan, tieuDe: withTitle(row.number, row.title), duAnId: row.projectId, kyLoai: null, confidential: null };
    }
    if (loai === 'thay-doi') {
      const row = await scoped.contractChange.findUnique({ where: { id }, select: { projectId: true, number: true, title: true } });
      return row && { entity: kind.entity, loaiNhan: kind.loaiNhan, tieuDe: withTitle(row.number, row.title), duAnId: row.projectId, kyLoai: null, confidential: null };
    }
    if (loai === 'ban-ve') {
      const row = await scoped.drawing.findUnique({ where: { id }, select: { projectId: true, number: true, title: true } });
      return row && { entity: kind.entity, loaiNhan: kind.loaiNhan, tieuDe: withTitle(row.number, row.title), duAnId: row.projectId, kyLoai: null, confidential: null };
    }
    if (loai === 'ho-so-vat-lieu') {
      const row = await scoped.materialDossier.findUnique({ where: { id }, select: { projectId: true, number: true } });
      return row && { entity: kind.entity, loaiNhan: kind.loaiNhan, tieuDe: row.number, duAnId: row.projectId, kyLoai: null, confidential: null };
    }
    if (loai === 'de-trinh') {
      const row = await scoped.submittal.findUnique({ where: { id }, select: { projectId: true, number: true, title: true } });
      return row && { entity: kind.entity, loaiNhan: kind.loaiNhan, tieuDe: withTitle(row.number, row.title), duAnId: row.projectId, kyLoai: null, confidential: null };
    }
    if (loai === 'ton-tai') {
      const row = await scoped.siteIssue.findUnique({ where: { id }, select: { projectId: true, number: true, title: true } });
      return row && { entity: kind.entity, loaiNhan: kind.loaiNhan, tieuDe: withTitle(row.number, row.title), duAnId: row.projectId, kyLoai: null, confidential: null };
    }
    const row = await scoped.wipHandover.findUnique({ where: { id }, select: { projectId: true, number: true } });
    return row && { entity: kind.entity, loaiNhan: kind.loaiNhan, tieuDe: row.number, duAnId: row.projectId, kyLoai: null, confidential: null };
  }

  /** Mã bản ghi liên quan (phiên bản, chỉ định, phiên duyệt, tệp ký) sau khi đã biết người xem được hồ sơ. */
  private async relatedPairs(loai: TrailKind, id: string, target: TrailTarget): Promise<{ entityType: string; entityId: string }[]> {
    const pairs: { entityType: string; entityId: string }[] = [{ entityType: target.entity, entityId: id }];
    const approvalDocIds = [id];
    const sameProject = target.duAnId ? { projectId: target.duAnId } : {};
    if (loai === 'tai-lieu') {
      const [grants, shares, items, transmittals] = await Promise.all([
        this.prisma.documentAccessGrant.findMany({ where: { documentId: id }, select: { id: true } }),
        this.prisma.documentShare.findMany({ where: { documentId: id }, select: { id: true } }),
        this.prisma.documentDisposalItem.findMany({ where: { documentId: id }, select: { requestId: true } }),
        // VC-3 (docs/74): phiếu chuyển giao có tài liệu này — lập, hủy, bên nhận xác nhận.
        this.prisma.documentTransmittalItem.findMany({ where: { documentId: id }, select: { transmittalId: true } }),
      ]);
      for (const item of transmittals) pairs.push({ entityType: 'DocumentTransmittal', entityId: item.transmittalId });
      for (const grant of grants) pairs.push({ entityType: 'DocumentAccessGrant', entityId: grant.id });
      for (const share of shares) pairs.push({ entityType: 'DocumentShare', entityId: share.id });
      for (const item of items) {
        pairs.push({ entityType: 'DocumentDisposalRequest', entityId: item.requestId });
        approvalDocIds.push(item.requestId);
      }
    } else if (loai === 'hop-dong') {
      const versions = await this.prisma.contractVersion.findMany({ where: { contractId: id, ...sameProject }, select: { id: true } });
      for (const version of versions) pairs.push({ entityType: 'ContractVersion', entityId: version.id });
    } else if (loai === 'ban-ve') {
      const revisions = await this.prisma.drawingRevision.findMany({ where: { drawingId: id, ...sameProject }, select: { id: true } });
      for (const revision of revisions) pairs.push({ entityType: 'DrawingRevision', entityId: revision.id });
    } else if (loai === 'de-trinh') {
      const rounds = await this.prisma.submittalRound.findMany({ where: { submittalId: id, ...sameProject }, select: { id: true } });
      for (const round of rounds) pairs.push({ entityType: 'SubmittalRound', entityId: round.id });
    }
    if (target.kyLoai && target.duAnId) {
      const pdfs = await this.prisma.signedPdf.findMany({
        where: { projectId: target.duAnId, kind: target.kyLoai, targetId: id },
        select: { id: true },
      });
      for (const pdf of pdfs) pairs.push({ entityType: 'SignedPdf', entityId: pdf.id });
      if (pdfs.length) {
        const checks = await this.prisma.signatureCheck.findMany({ where: { signedPdfId: { in: pdfs.map((pdf) => pdf.id) } }, select: { id: true } });
        for (const check of checks) pairs.push({ entityType: 'SignatureCheck', entityId: check.id });
      }
    }
    const requests = await this.prisma.approvalRequest.findMany({
      where: { docId: { in: approvalDocIds }, projectId: target.duAnId },
      select: { id: true },
    });
    for (const request of requests) pairs.push({ entityType: 'ApprovalRequest', entityId: request.id });
    return pairs;
  }
}
