// M14-2 (docs/51 mục M14.4 "Nối các phân hệ"): lớp nối giữa phân hệ có chứng từ và bộ luồng duyệt chung.
// - Khi trình: phân hệ đổi trạng thái chứng từ sang chờ duyệt rồi gọi `startDocumentApproval` TRONG CÙNG giao dịch.
// - Khi duyệt / trả lại: phân hệ gọi `decideDocumentApproval` trong giao dịch, rồi CHỈ đổi trạng thái chứng từ của mình khi phiên duyệt
//   DA_DUYET (duyệt xong mọi cấp) hoặc TRA_LAI. Phiên còn DANG_DUYET (sang cấp kế) thì chứng từ giữ trạng thái chờ duyệt.
// - Khi hủy chứng từ: `cancelDocumentApproval` hủy phiên đang dở (nếu có).
// - Chứng từ đã trình TRƯỚC khi nối (chưa có phiên duyệt): lần quyết định đầu tiên tự dựng phiên theo bảng đang áp, người trình là người
//   lập gốc, thời điểm trình gốc — để chứng từ đang chờ không bị kẹt sau khi cập nhật phần mềm.
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { parseInput } from '../common/validation.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { DocInfo, DocType } from './approval-doc-types.js';
import { cancelApproval, decideApproval, submitApproval } from './approval-service.js';
import { BRANCH_CODE_RE, CHECK_RESULTS, type ChecklistResultItem } from './approval-calc.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export async function activeRequestFor(db: Db, docType: DocType, docId: string): Promise<{ id: string } | null> {
  return db.approvalRequest.findFirst({ where: { docType, docId, status: 'DANG_DUYET' }, select: { id: true } });
}

/** `submittedById` (M20-6e): người trình ghi trên phiên khi khác người thao tác — xem SubmitInput.submittedById. */
export async function startDocumentApproval(db: Db, prisma: PrismaService, me: UserContext, docType: DocType, docId: string, info: DocInfo, submittedById?: string | null) {
  return submitApproval(db, prisma, me, { docType, docId, info, submittedById });
}

/**
 * M32-1 (docs/67 mục 4.1 điểm 3, 4): trường thêm vào thân yêu cầu duyệt / trả lại của mọi phân hệ khi cấp đang chờ là song song —
 * `nhanh` (mã nhánh; bỏ trống thì tự chọn khi chỉ thuộc một nhánh) và `viecKiem` (kết quả từng mục việc kiểm).
 */
export const BRANCH_DECISION_FIELDS = {
  nhanh: z.string().trim().regex(BRANCH_CODE_RE, 'Mã nhánh không hợp lệ.').nullable().optional(),
  viecKiem: z
    .array(z.object({ ma: z.string().trim().min(1).max(20), ketQua: z.enum(CHECK_RESULTS), ghiChu: z.string().trim().max(1000).nullable().optional() }).strict())
    .max(20)
    .nullable()
    .optional(),
};

/** M32-1: đọc `nhanh`, `viecKiem` từ thân yêu cầu duyệt / trả lại của phân hệ (các trường khác để phân hệ tự đọc). */
export function parseBranchDecision(body: unknown): { branch: string | null; checklist: ChecklistResultItem[] | null } {
  return branchDecisionOf(parseInput(z.object(BRANCH_DECISION_FIELDS), body ?? {}));
}

/** M32-1: đổi trường nhánh, việc kiểm của thân yêu cầu sang dạng của bộ duyệt chung. */
export function branchDecisionOf(input: { nhanh?: string | null; viecKiem?: ChecklistResultItem[] | null }): { branch: string | null; checklist: ChecklistResultItem[] | null } {
  return { branch: input.nhanh ?? null, checklist: input.viecKiem ?? null };
}

export interface DocumentDecision {
  decision: 'DUYET' | 'TRA_LAI';
  comment?: string | null;
  onBehalfOfId?: string | null;
  /** M32-1: mã nhánh và kết quả việc kiểm khi cấp đang chờ là song song. */
  branch?: string | null;
  checklist?: ChecklistResultItem[] | null;
  /** Thông tin chứng từ và người trình gốc, dùng khi chứng từ chưa có phiên duyệt (trình trước khi nối bộ chung). */
  legacy: { info: DocInfo; submittedById: string | null; submittedAt: Date | null };
}

/** Ghi quyết định cho chứng từ; trả trạng thái phiên sau khi ghi: DA_DUYET / TRA_LAI / DANG_DUYET (còn cấp sau). */
export async function decideDocumentApproval(db: Db, prisma: PrismaService, me: UserContext, docType: DocType, docId: string, d: DocumentDecision): Promise<{ status: 'DA_DUYET' | 'TRA_LAI' | 'DANG_DUYET'; requestId: string; currentLevel: number | null }> {
  let active = await activeRequestFor(db, docType, docId);
  if (!active) {
    const submitter = d.legacy.submittedById ?? d.legacy.info.creatorId;
    const created = await submitApproval(db, prisma, me, { docType, docId, info: d.legacy.info, legacy: submitter ? { submittedById: submitter, submittedAt: d.legacy.submittedAt } : undefined });
    active = { id: created.phien.id };
  }
  const saved = await decideApproval(db, prisma, me, { requestId: active.id, decision: d.decision, comment: d.comment ?? null, onBehalfOfId: d.onBehalfOfId ?? null, branch: d.branch ?? null, checklist: d.checklist ?? null });
  return { status: saved.status as 'DA_DUYET' | 'TRA_LAI' | 'DANG_DUYET', requestId: saved.id, currentLevel: saved.currentLevel };
}

export async function cancelDocumentApproval(db: Db, me: UserContext, docType: DocType, docId: string, reason: string): Promise<void> {
  const active = await activeRequestFor(db, docType, docId);
  if (active) await cancelApproval(db, me, active.id, reason);
}
