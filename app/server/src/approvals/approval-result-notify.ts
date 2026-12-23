// GY-0041 (phiếu góp ý, M14 luồng duyệt chung): duyệt xong cấp cuối hoặc bị trả lại thì người lập và người trình không biết, vì
// trước đây phần mềm chỉ đổi trạng thái trên danh sách. Nay ghi một thông báo trong ứng dụng (chuông) cho người lập và người trình
// của phiên duyệt, trừ chính người vừa quyết định.
// - Chỉ kênh trong ứng dụng (UNG_DUNG); không gọi dịch vụ ngoài. Kênh email, Zalo theo docs/70 vẫn chỉ dùng cho nhắc hạn.
// - Khóa `KET_QUA_DUYET:<phiên>:<kết quả>` duy nhất theo người nhận nên gọi lại không gửi trùng.
// - Không đổi luồng duyệt, hạn mức hay quyền: chỉ thêm dòng thông báo sau khi phiên đã kết thúc.
import { DOC_TYPE_DEFS, type DocType } from './approval-doc-types.js';

export const APPROVAL_RESULT_KIND = 'KET_QUA_DUYET';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface FinishedRequest {
  id: string;
  docType: string;
  projectId: string | null;
  title: string | null;
  creatorId: string | null;
  submittedById: string;
}

/** Người nhận thông báo kết quả: người lập, người trình (bỏ trùng), trừ người vừa quyết định. */
export function approvalResultRecipients(r: Pick<FinishedRequest, 'creatorId' | 'submittedById'>, deciderId: string): string[] {
  return [...new Set([r.creatorId, r.submittedById].filter((u): u is string => Boolean(u) && u !== deciderId))];
}

/** Câu thông báo: tên loại chứng từ, tiêu đề, kết quả (và lý do khi trả lại). */
export function approvalResultMessage(r: Pick<FinishedRequest, 'docType' | 'title'>, result: 'DA_DUYET' | 'TRA_LAI', comment?: string | null): string {
  const ten = DOC_TYPE_DEFS[r.docType as DocType]?.ten ?? r.docType;
  const head = `${ten}${r.title ? ` — ${r.title}` : ''}`;
  if (result === 'DA_DUYET') return `${head}: đã duyệt xong mọi cấp.`;
  const reason = comment?.trim();
  return `${head}: bị trả lại${reason ? `. Lý do: ${reason}` : ''}.`;
}

export async function notifyApprovalResult(db: Db, r: FinishedRequest, result: 'DA_DUYET' | 'TRA_LAI', deciderId: string, comment: string | null | undefined, at: Date): Promise<string[]> {
  const recipients = approvalResultRecipients(r, deciderId);
  if (recipients.length === 0) return [];
  const message = approvalResultMessage(r, result, comment);
  await db.reminderNotification.createMany({
    data: recipients.map((userId) => ({
      userId, projectId: r.projectId, key: `${APPROVAL_RESULT_KIND}:${r.id}:${result}`, kind: APPROVAL_RESULT_KIND, entityId: r.id,
      message, dueDate: at, level: 'MOC', milestone: null, channels: ['UNG_DUNG'],
    })),
    skipDuplicates: true,
  });
  return recipients;
}
