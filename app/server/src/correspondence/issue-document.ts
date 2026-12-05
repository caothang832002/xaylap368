// M28-4 (docs/61 mục 4.3, 4.5; PL-16, PL-72 CHUA-DOI-CHIEU): phát hành văn bản đi, nội bộ thì tài liệu kho gắn với mục (bản đã ký) được
// BAN HÀNH tự động (không cần thêm quyền KHO_HO_SO_BAN_HANH): điền trường mô tả còn trống từ mục sổ (số ký hiệu vừa cấp, ngày văn bản hoặc
// ngày phát hành, trích yếu, người ký, nơi ban hành theo cấu hình `vanThu.noiBanHanh`), kiểm trường bắt buộc của loại hồ sơ, ghi `issuedAt`,
// tính hạn lưu — cùng cách với nút "Ban hành" của kho (src/doc-store/doc-store.controller.ts). Loại có khóa: sau đó không sửa, không thêm
// phiên bản. Tài liệu đã ban hành trước đó thì giữ nguyên. Thiếu trường bắt buộc → 400, không phát hành (cả giao dịch hủy).
import { BadRequestException, ConflictException } from '@nestjs/common';
import { writeAudit } from '../common/audit.js';
import { docTypes, retentionGroups } from '../doc-store/config.js';
import { computeRetentionUntil, retentionAnchors } from '../doc-store/lifecycle.js';
import type { Prisma } from '../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;

export interface IssueSource {
  reference: string;
  issuedDay: string;
  documentDate: Date | null;
  summary: string;
  signerName: string | null;
  docTypeCode: string | null;
  issuer: string;
}

export async function issueLinkedDocument(tx: Tx, documentId: string, source: IssueSource, userId: string, now: Date): Promise<{ banHanh: boolean; khoa: boolean }> {
  const document = await tx.projectDocument.findUnique({ where: { id: documentId } });
  if (!document) throw new BadRequestException('Không tìm thấy tài liệu của mục sổ.');
  if (document.issuedAt) return { banHanh: false, khoa: false };
  if (document.status !== 'HIEN_HANH') throw new BadRequestException('Tài liệu của mục sổ không còn hiện hành — gắn bản đã ký khác rồi phát hành.');
  const fill = {
    docTypeCode: document.docTypeCode ?? source.docTypeCode,
    documentNumber: document.documentNumber ?? source.reference,
    documentDate: document.documentDate ?? source.documentDate ?? new Date(`${source.issuedDay}T00:00:00.000Z`),
    issuedBy: document.issuedBy ?? source.issuer,
    summary: document.summary ?? source.summary,
    signerName: document.signerName ?? source.signerName,
  };
  const types = await docTypes(tx);
  const type = fill.docTypeCode ? types.find((item) => item.ma === fill.docTypeCode) : undefined;
  if (!type) throw new BadRequestException('Tài liệu của mục sổ chưa có loại hồ sơ — chọn loại văn bản trước khi phát hành.');
  const values: Record<(typeof type.truongBatBuoc)[number], unknown> = {
    soVanBan: fill.documentNumber, ngayVanBan: fill.documentDate, noiBanHanh: fill.issuedBy, trichYeu: fill.summary, nguoiKy: fill.signerName,
  };
  const missing = type.truongBatBuoc.filter((field) => values[field] === null || values[field] === undefined || values[field] === '');
  if (missing.length) throw new BadRequestException({ statusCode: 400, message: `Thiếu thông tin bắt buộc của loại "${type.ten}" để ban hành tài liệu: ${missing.join(', ')}.`, thieu: missing });
  const group = (await retentionGroups(tx)).find((item) => item.ma === (document.retentionGroup ?? type.nhomThoiHan));
  const retentionUntil = computeRetentionUntil(group, { documentDate: fill.documentDate, issuedAt: now, ...(await retentionAnchors(tx, document)) });
  const r = await tx.projectDocument.updateMany({
    where: { id: document.id, issuedAt: null, status: 'HIEN_HANH' },
    data: { ...fill, issuedAt: now, issuedById: userId, retentionGroup: group?.ma ?? document.retentionGroup, retentionUntil },
  });
  if (!r.count) throw new ConflictException('Tài liệu vừa được ban hành hoặc đổi trạng thái — tải lại.');
  await writeAudit(tx, {
    entityType: 'ProjectDocument', entityId: document.id, action: 'BAN_HANH', projectId: document.projectId, userId,
    after: { banHanhLuc: now, khoa: type.khoaKhiBanHanh, nhomThoiHan: group?.ma ?? null, hanLuu: retentionUntil, theoPhatHanh: source.reference },
  });
  return { banHanh: true, khoa: type.khoaKhiBanHanh };
}
