// M28-2 (docs/61 mục 3.3, 4.2–4.4): vòng đời tài liệu kho hồ sơ — lưu tệp một lần theo mã băm, tìm trùng (chỉ báo chỗ người tải
// xem được), thời hạn lưu (PL-73, PL-16 — CHUA-DOI-CHIEU: nhóm chưa có số năm thì không bao giờ đến hạn) và tiến trình đến hạn
// hằng ngày (KHÔNG BAO GIỜ tự xóa). Đề nghị hủy qua M14, hủy tệp có biên bản là việc M28-2b.
import { randomUUID } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { can, type UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { writeAudit } from '../common/audit.js';
import type { UploadedBlob } from '../dossiers/store-file.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';
import { documentVisibility, type DocAccess } from './access.js';
import { generalConfig, retentionGroups, type RetentionGroupDef } from './config.js';
import { assertAllowedFile, type ContentKind } from './file-check.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface StoredBlob {
  hash: string;
  storageKey: string;
  fileName: string;
  mimeType: string;
  size: number;
  /** true = dùng lại tệp vật lý đã có cùng mã băm (không ghi thêm). */
  reused: boolean;
}

export function decodeFileName(file: UploadedBlob): string {
  return Buffer.from(file.originalname, 'latin1').toString('utf8');
}

/**
 * Lưu tệp một lần (docs/61 mục 3.3): đã có tệp vật lý của kho cùng mã băm, còn nguyên trên đĩa và đúng mã băm → trỏ cùng storageKey.
 * Mỗi lần tải vẫn là một dòng Attachment riêng (người tải, thời điểm riêng).
 */
export async function storeOnce(db: Db, file: UploadedBlob, hash: string): Promise<StoredBlob> {
  const fileName = decodeFileName(file);
  const mimeType = file.mimetype || 'application/octet-stream';
  const candidates: { storageKey: string }[] = await db.attachment.findMany({
    where: { sha256: hash, entityType: 'ProjectDocumentVersion' },
    select: { storageKey: true },
    distinct: ['storageKey'],
    take: 5,
  });
  for (const candidate of candidates) {
    const path = join(uploadDir(), candidate.storageKey);
    try {
      await access(path);
      if (sha256(await readFile(path)) === hash) return { hash, storageKey: candidate.storageKey, fileName, mimeType, size: file.size, reused: true };
    } catch {
      // tệp cũ mất hoặc hỏng — ghi bản mới
    }
  }
  const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
  await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
  await writeFile(join(uploadDir(), storageKey), file.buffer);
  return { hash, storageKey, fileName, mimeType, size: file.size, reused: false };
}

/**
 * Kiểm tệp tải vào kho theo cấu hình khoHoSo (đuôi, chữ ký đầu tệp, kích thước — docs/61 mục 4.2) và tính SHA-256.
 * Dùng chung cho kho công ty, đơn vị (M28-2) và nhánh dự án M27 (M28-2c).
 */
export async function checkStoreFile(db: Db, file: UploadedBlob | undefined): Promise<{ hash: string; kind: ContentKind }> {
  if (!file?.buffer?.length) throw new BadRequestException('Chưa gửi tệp (trường "tep").');
  const config = await generalConfig(db);
  const kind = assertAllowedFile(decodeFileName(file), file.buffer, config);
  return { hash: sha256(file.buffer), kind };
}

export interface DuplicatePlace {
  taiLieuId: string;
  ten: string;
  thuMucId: string;
  thuMuc: string | null;
  phamVi: string;
  phienBan: number;
}

/**
 * Tài liệu có tệp cùng mã băm mà NGƯỜI TẢI XEM ĐƯỢC (docs/61 mục 4.2). Tài liệu người tải không xem được bị bỏ qua hoàn toàn —
 * không để lộ tài liệu khác qua thông báo trùng.
 */
export async function visibleDuplicates(db: Db, me: UserContext, docAccess: DocAccess, hash: string): Promise<DuplicatePlace[]> {
  const files: { entityId: string }[] = await db.attachment.findMany({ where: { sha256: hash, entityType: 'ProjectDocumentVersion' }, select: { entityId: true }, take: 200 });
  if (!files.length) return [];
  const versions: { id: string; documentId: string; versionNumber: number }[] = await db.projectDocumentVersion.findMany({
    where: { id: { in: files.map((f) => f.entityId) } },
    select: { id: true, documentId: true, versionNumber: true },
  });
  const byDocument = new Map<string, number>();
  for (const version of versions) byDocument.set(version.documentId, Math.max(byDocument.get(version.documentId) ?? 0, version.versionNumber));
  const out: DuplicatePlace[] = [];
  for (const [documentId, versionNumber] of byDocument) {
    const seen = await documentVisibility(db, me, documentId, docAccess);
    if (!seen.visible) continue;
    const document = await db.projectDocument.findUnique({ where: { id: documentId }, select: { id: true, name: true, folderId: true, scope: true, status: true, folder: { select: { name: true } } } });
    if (!document || document.status === 'HUY') continue;
    out.push({ taiLieuId: document.id, ten: document.name, thuMucId: document.folderId, thuMuc: document.folder?.name ?? null, phamVi: document.scope, phienBan: versionNumber });
    if (out.length >= 20) break;
  }
  return out;
}

/** Trùng theo thông tin (docs/61 mục 4.2): cùng loại, số văn bản, ngày văn bản, nơi ban hành trong cùng phạm vi — chỉ cảnh báo. */
export async function sameInfoDocuments(
  db: Db,
  me: UserContext,
  docAccess: DocAccess,
  info: { scope: string; orgUnitId: string | null; projectId: string | null; docTypeCode: string | null; documentNumber: string | null; documentDate: Date | null; issuedBy: string | null },
  exceptId?: string,
): Promise<{ taiLieuId: string; ten: string }[]> {
  if (!info.docTypeCode || !info.documentNumber || !info.documentDate || !info.issuedBy) return [];
  const rows: { id: string; name: string }[] = await db.projectDocument.findMany({
    where: {
      scope: info.scope, orgUnitId: info.orgUnitId, projectId: info.projectId, docTypeCode: info.docTypeCode,
      documentNumber: { equals: info.documentNumber, mode: 'insensitive' }, documentDate: info.documentDate,
      issuedBy: { equals: info.issuedBy, mode: 'insensitive' }, status: { not: 'HUY' }, ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true, name: true },
    take: 20,
  });
  const out: { taiLieuId: string; ten: string }[] = [];
  for (const row of rows) if ((await documentVisibility(db, me, row.id, docAccess)).visible) out.push({ taiLieuId: row.id, ten: row.name });
  return out;
}

// ------------------------------------------------------------------ thời hạn lưu

/** Ngày (UTC, 00:00) cộng năm; 29/02 rơi năm không nhuận thành 28/02. */
function addYears(date: Date, years: number): Date {
  const y = date.getUTCFullYear() + years;
  const m = date.getUTCMonth();
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(date.getUTCDate(), lastDay)));
}

/**
 * Hạn lưu (docs/61 mục 4.4): mốc tính của nhóm + số năm. Nhóm không có, chưa có số năm, hoặc VINH_VIEN → trống (không bao giờ đến hạn).
 * Mốc NGAY_VAN_BAN: ngày văn bản (không có thì ngày ban hành). KET_THUC_NAM: 31/12 của năm văn bản (hoặc năm ban hành).
 * KET_THUC_DU_AN: ngày dự án kết thúc (`Project.endedAt`, M28-2c); chưa kết thúc → trống, tính lại khi dự án kết thúc (syncProjectEnd).
 * KET_THUC_HOP_DONG: ngày kết thúc/thanh lý của hợp đồng gắn với tài liệu (`Contract.endedAt`, M28-2d); tài liệu chưa gắn hợp đồng
 * hoặc hợp đồng chưa kết thúc → trống, tính lại khi ghi hoặc xóa ngày kết thúc (syncContractEnd).
 */
export function computeRetentionUntil(
  group: RetentionGroupDef | undefined,
  anchors: { documentDate: Date | null; issuedAt: Date | null; projectEndedAt?: Date | null; contractEndedAt?: Date | null },
): Date | null {
  if (!group || group.vinhVien || !group.soNam) return null;
  const base = anchors.documentDate ?? anchors.issuedAt;
  switch (group.mocTinh) {
    case 'NGAY_VAN_BAN':
      return base ? addYears(new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate())), group.soNam) : null;
    case 'KET_THUC_NAM':
      return base ? new Date(Date.UTC(base.getUTCFullYear() + group.soNam, 11, 31)) : null;
    case 'KET_THUC_DU_AN':
      return anchors.projectEndedAt ? addYears(anchors.projectEndedAt, group.soNam) : null;
    case 'KET_THUC_HOP_DONG':
      return anchors.contractEndedAt ? addYears(anchors.contractEndedAt, group.soNam) : null;
    default:
      return null;
  }
}

/**
 * Tiến trình hằng ngày (docs/61 mục 4.4): tài liệu qua hạn lưu, không giữ hồ sơ, chưa hủy → DEN_HAN để người có KHO_HO_SO_QUAN_LY
 * xem xét. KHÔNG xóa tệp, không xóa bản ghi. Trả mã các tài liệu vừa chuyển.
 */
export async function markDueDocuments(db: Db, now: Date): Promise<string[]> {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const rows: { id: string; projectId: string | null }[] = await db.projectDocument.findMany({
    where: { retentionUntil: { not: null, lt: today }, legalHold: false, disposalStatus: 'KHONG', status: { not: 'HUY' } },
    select: { id: true, projectId: true },
    take: 5000,
  });
  const done: string[] = [];
  for (const row of rows) {
    const r = await db.projectDocument.updateMany({ where: { id: row.id, disposalStatus: 'KHONG', legalHold: false }, data: { disposalStatus: 'DEN_HAN' } });
    if (!r.count) continue;
    await writeAudit(db, { entityType: 'ProjectDocument', entityId: row.id, action: 'DEN_HAN_LUU_TRU', projectId: row.projectId, userId: null, after: { trangThaiHuy: 'DEN_HAN' } });
    done.push(row.id);
  }
  return done;
}

/** Quyền quản lý kho theo phạm vi (docs/61 mục 5): dự án — KHO_HO_SO_QUAN_LY hoặc HO_SO_DU_AN_QUAN_LY ở dự án; công ty, đơn vị — toàn công ty. */
export function canManageScope(me: UserContext, target: { scope: string; projectId: string | null }): boolean {
  if (me.external) return false;
  if (target.scope === 'DU_AN') return can(me, 'KHO_HO_SO_QUAN_LY', target.projectId) || can(me, 'HO_SO_DU_AN_QUAN_LY', target.projectId);
  return can(me, 'KHO_HO_SO_QUAN_LY', null);
}

export interface DocStoreReminderItem {
  loai: 'KHO_HO_SO';
  id: string;
  khoaId: string;
  duAnId: string | null;
  moTa: string;
  hetHan: Date;
  muc: { kind: 'QUA_HAN'; daysLeft: number };
}

const SCOPE_TEXT: Record<string, string> = { CONG_TY: 'kho công ty', DON_VI: 'kho đơn vị', DU_AN: 'hồ sơ dự án' };

/**
 * Nhắc M7-2 "đến hạn lưu trữ" (docs/61 mục 4.11, M28-2b): một dòng cho mỗi phạm vi (công ty / một đơn vị / một dự án) có tài liệu DEN_HAN,
 * chỉ người quản lý kho của phạm vi đó. Không nêu tên tài liệu (tài liệu MAT không lộ tên qua nhắc). Khóa nhắc đổi khi số tài liệu đổi.
 */
export async function docStoreReminders(db: Db, me: UserContext, at: Date): Promise<DocStoreReminderItem[]> {
  if (me.external) return [];
  const groups: { scope: string; orgUnitId: string | null; projectId: string | null; _count: { _all: number }; _min: { retentionUntil: Date | null } }[] = await db.projectDocument.groupBy({
    by: ['scope', 'orgUnitId', 'projectId'],
    where: { disposalStatus: 'DEN_HAN', legalHold: false },
    _count: { _all: true },
    _min: { retentionUntil: true },
  });
  const out: DocStoreReminderItem[] = [];
  for (const g of groups) {
    if (!canManageScope(me, g)) continue;
    const key = g.projectId ?? g.orgUnitId ?? 'cong-ty';
    const due = g._min.retentionUntil ?? at;
    out.push({
      loai: 'KHO_HO_SO', id: key, khoaId: `den-han:${g.scope}:${key}:${g._count._all}`, duAnId: g.projectId,
      moTa: `${g._count._all} tài liệu ${SCOPE_TEXT[g.scope] ?? 'kho hồ sơ'} đến hạn lưu trữ, chờ xem xét (giữ lại, giữ hồ sơ hoặc đề nghị hủy)`,
      hetHan: due, muc: { kind: 'QUA_HAN', daysLeft: Math.min(0, daysBetween(at, due)) },
    });
  }
  return out;
}

// ------------------------------------------------------------------ M28-2c: mốc kết thúc dự án

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Ngày Việt Nam (UTC+7) của một thời điểm, dạng Date 00:00 UTC (cột @db.Date). */
export function vietnamDate(instant: Date): Date {
  return new Date(`${new Date(instant.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

export interface ProjectEndSync {
  /** Ngày kết thúc sau khi đồng bộ (null = dự án chưa kết thúc). */
  endedAt: Date | null;
  changed: boolean;
  /** Số tài liệu được tính lại hạn lưu. */
  recomputed: number;
}

/**
 * Đồng bộ mốc kết thúc dự án theo giai đoạn (docs/61 mục 4.4, M28-2c): giai đoạn thuộc `khoHoSo.giaiDoanKetThuc` (mặc định DA_DONG)
 * → ghi `endedAt` = ngày hôm nay (giờ Việt Nam) nếu chưa có; chuyển ra giai đoạn khác → xóa `endedAt` (dự án mở lại).
 * Sau đó tính lại hạn lưu của mọi tài liệu đã ban hành thuộc dự án có nhóm thời hạn mốc KET_THUC_DU_AN. Tài liệu đang DEN_HAN mà hạn
 * mới trống hoặc chưa tới thì về KHONG; tài liệu đã trong đề nghị hủy hoặc đã hủy tệp giữ nguyên trạng thái. Không xóa gì.
 */
export async function syncProjectEnd(db: Db, projectId: string, actorId: string | null, now = new Date()): Promise<ProjectEndSync> {
  const project: { id: string; phaseCode: string | null; endedAt: Date | null } | null = await db.project.findUnique({ where: { id: projectId }, select: { id: true, phaseCode: true, endedAt: true } });
  if (!project) return { endedAt: null, changed: false, recomputed: 0 };
  const config = await generalConfig(db);
  const ended = project.phaseCode != null && config.giaiDoanKetThuc.includes(project.phaseCode);
  const endedAt = ended ? (project.endedAt ?? vietnamDate(now)) : null;
  const changed = (endedAt?.getTime() ?? null) !== (project.endedAt?.getTime() ?? null);
  if (changed) {
    await db.project.update({ where: { id: project.id }, data: { endedAt } });
    await writeAudit(db, {
      entityType: 'Project', entityId: project.id, action: endedAt ? 'KET_THUC_DU_AN' : 'MO_LAI_DU_AN', projectId: project.id, userId: actorId,
      before: { ketThucLuc: project.endedAt }, after: { ketThucLuc: endedAt, giaiDoan: project.phaseCode },
    });
  }
  const recomputed = await recomputeProjectRetention(db, project.id, endedAt, now);
  return { endedAt, changed, recomputed };
}

/** Tính lại hạn lưu các tài liệu đã ban hành của dự án có nhóm mốc KET_THUC_DU_AN (xem syncProjectEnd). */
export async function recomputeProjectRetention(db: Db, projectId: string, endedAt: Date | null, now = new Date()): Promise<number> {
  return recomputeRetention(db, 'KET_THUC_DU_AN', { scope: 'DU_AN', projectId }, { projectEndedAt: endedAt }, { mocKetThucDuAn: endedAt }, now);
}

type RetentionRow = { id: string; projectId: string | null; retentionGroup: string | null; retentionUntil: Date | null; disposalStatus: string; documentDate: Date | null; issuedAt: Date | null };

/**
 * Phần chung của tính lại hạn lưu theo một mốc (M28-2c, M28-2d): chỉ tài liệu đã ban hành có nhóm mốc `moc`. Hạn mới trống hoặc chưa tới
 * mà tài liệu đang DEN_HAN thì về KHONG; đề nghị hủy, đã hủy tệp giữ nguyên trạng thái. Mỗi tài liệu đổi một dòng nhật ký TINH_LAI_HAN_LUU.
 */
async function recomputeRetention(
  db: Db, moc: 'KET_THUC_DU_AN' | 'KET_THUC_HOP_DONG', where: Record<string, unknown>,
  anchors: { projectEndedAt?: Date | null; contractEndedAt?: Date | null }, auditNote: Record<string, unknown>, now: Date,
): Promise<number> {
  const groups = (await retentionGroups(db)).filter((group) => group.mocTinh === moc);
  if (!groups.length) return 0;
  const byCode = new Map(groups.map((group) => [group.ma, group]));
  const rows: RetentionRow[] = await db.projectDocument.findMany({
    where: { ...where, issuedAt: { not: null }, retentionGroup: { in: [...byCode.keys()] } },
    select: { id: true, projectId: true, retentionGroup: true, retentionUntil: true, disposalStatus: true, documentDate: true, issuedAt: true },
  });
  const today = vietnamDate(now);
  let count = 0;
  for (const row of rows) {
    const until = computeRetentionUntil(byCode.get(row.retentionGroup ?? ''), { documentDate: row.documentDate, issuedAt: row.issuedAt, ...anchors });
    if (await applyRetention(db, row, until, today, auditNote)) count++;
  }
  return count;
}

async function applyRetention(db: Db, row: RetentionRow, until: Date | null, today: Date, auditNote: Record<string, unknown>): Promise<boolean> {
  const backToKeep = row.disposalStatus === 'DEN_HAN' && (!until || until >= today);
  if ((until?.getTime() ?? null) === (row.retentionUntil?.getTime() ?? null) && !backToKeep) return false;
  await db.projectDocument.update({ where: { id: row.id }, data: { retentionUntil: until, ...(backToKeep ? { disposalStatus: 'KHONG' } : {}) } });
  await writeAudit(db, {
    entityType: 'ProjectDocument', entityId: row.id, action: 'TINH_LAI_HAN_LUU', projectId: row.projectId, userId: null,
    before: { hanLuu: row.retentionUntil, trangThaiHuy: row.disposalStatus }, after: { hanLuu: until, ...(backToKeep ? { trangThaiHuy: 'KHONG' } : {}), ...auditNote },
  });
  return true;
}

// ------------------------------------------------------------------ M28-2d: mốc kết thúc hợp đồng

/** Mốc của một tài liệu (ngày kết thúc dự án, ngày kết thúc hợp đồng gắn với tài liệu) — dùng khi ban hành và khi đổi hợp đồng gắn. */
export async function retentionAnchors(db: Db, document: { projectId: string | null; contractId: string | null }): Promise<{ projectEndedAt: Date | null; contractEndedAt: Date | null }> {
  const project: { endedAt: Date | null } | null = document.projectId ? await db.project.findUnique({ where: { id: document.projectId }, select: { endedAt: true } }) : null;
  const contract: { endedAt: Date | null } | null = document.contractId ? await db.contract.findUnique({ where: { id: document.contractId }, select: { endedAt: true } }) : null;
  return { projectEndedAt: project?.endedAt ?? null, contractEndedAt: contract?.endedAt ?? null };
}

/** Tính lại hạn lưu của một tài liệu đã ban hành (M28-2d: sau khi đổi hợp đồng gắn). Chưa ban hành thì không làm gì. */
export async function recomputeDocumentRetention(db: Db, documentId: string, now = new Date()): Promise<boolean> {
  const row: (RetentionRow & { contractId: string | null }) | null = await db.projectDocument.findUnique({
    where: { id: documentId },
    select: { id: true, projectId: true, contractId: true, retentionGroup: true, retentionUntil: true, disposalStatus: true, documentDate: true, issuedAt: true },
  });
  if (!row?.issuedAt) return false;
  const group = (await retentionGroups(db)).find((item) => item.ma === row.retentionGroup);
  const until = computeRetentionUntil(group, { documentDate: row.documentDate, issuedAt: row.issuedAt, ...(await retentionAnchors(db, row)) });
  return applyRetention(db, row, until, vietnamDate(now), { hopDongId: row.contractId });
}

export interface ContractEndSync {
  endedAt: Date | null;
  changed: boolean;
  recomputed: number;
}

/**
 * Ghi hoặc xóa ngày kết thúc/thanh lý hợp đồng (docs/61 mục 4.4, M28-2d; PL-73 CHUA-DOI-CHIEU) rồi tính lại hạn lưu mọi tài liệu đã
 * ban hành gắn với hợp đồng có nhóm mốc KET_THUC_HOP_DONG — cùng cách syncProjectEnd. Xóa ngày (hợp đồng chưa kết thúc) → hạn trống.
 * Không xóa gì; người gọi đã kiểm quyền HOP_DONG_SUA.
 */
export async function syncContractEnd(db: Db, contractId: string, endedAt: Date | null, actorId: string | null, reason: string | null, now = new Date()): Promise<ContractEndSync> {
  const contract: { id: string; projectId: string; endedAt: Date | null } | null = await db.contract.findUnique({ where: { id: contractId }, select: { id: true, projectId: true, endedAt: true } });
  if (!contract) return { endedAt: null, changed: false, recomputed: 0 };
  const changed = (endedAt?.getTime() ?? null) !== (contract.endedAt?.getTime() ?? null);
  if (changed) {
    await db.contract.update({ where: { id: contract.id }, data: { endedAt } });
    await writeAudit(db, {
      entityType: 'Contract', entityId: contract.id, action: endedAt ? 'KET_THUC_HOP_DONG' : 'BO_KET_THUC_HOP_DONG', projectId: contract.projectId, userId: actorId,
      before: { ketThucLuc: contract.endedAt }, after: { ketThucLuc: endedAt, lyDo: reason },
    });
  }
  const recomputed = await recomputeRetention(db, 'KET_THUC_HOP_DONG', { contractId: contract.id }, { contractEndedAt: endedAt }, { mocKetThucHopDong: endedAt }, now);
  return { endedAt, changed, recomputed };
}

export const RETENTION_JOB_INTERVAL_MS = 24 * 60 * 60_000;

@Injectable()
export class DocRetentionJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DocRetentionJobsService.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    // Không chạy hẹn giờ khi kiểm thử; kiểm thử gọi hàm trực tiếp.
    if (process.env.VITEST || process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void markDueDocuments(this.prisma, new Date()).catch((e) => this.logger.error(`Kho hồ sơ — đến hạn lưu trữ lỗi: ${String(e)}`)), RETENTION_JOB_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
