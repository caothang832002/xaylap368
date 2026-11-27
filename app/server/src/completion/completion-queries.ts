// M6-1 (docs/46 mục M6; PL-05): truy vấn của danh mục hồ sơ hoàn thành — bộ mục cấu hình, tự gom tài liệu đã có trong hệ thống.
// Tự gom KHÔNG chép dữ liệu: mỗi lần xem đọc lại từ phân hệ gốc (hợp đồng M1, nhật ký M2, nghiệm thu M3) qua lớp lọc phạm vi,
// nên hủy một biên bản thì nó tự rời khỏi hồ sơ.
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { AVAILABLE_SOURCES, COMPLETION_SETTING_KEY, completionTemplateFrom, wbsSubtree, type CompletionSource, type CompletionTemplate } from './completion-calc.js';

export const COMPLETION_ATTACHMENT = 'CompletionItem';

export async function completionTemplate(prisma: PrismaService): Promise<CompletionTemplate> {
  const setting = await prisma.appSetting.findUnique({ where: { key: COMPLETION_SETTING_KEY } });
  return completionTemplateFrom(setting?.value);
}

export interface GatheredDoc {
  loai: CompletionSource;
  id: string;
  ten: string;
  ngay: Date | null;
}

const SHIFT_LABELS: Record<string, string> = { CA_NGAY: 'ca ngày', CA_DEM: 'ca đêm' };
const TYPE_LABELS: Record<string, string> = { CONG_VIEC: 'công việc', GIAI_DOAN: 'giai đoạn', HOAN_THANH: 'hoàn thành' };
const vnDate = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;

export interface Gatherer {
  wbs: { id: string; parentId: string | null; code: string; name: string }[];
  /** Tài liệu tự gom của một mục theo nguồn và hạng mục (kể cả hạng mục con cháu). Nguồn chưa có dữ liệu thì trả rỗng. */
  docsFor(source: CompletionSource | null, wbsNodeId: string | null): GatheredDoc[];
}

/**
 * Đọc một lần các tài liệu đã có của dự án:
 * - hợp đồng nhận thầu đã có phiên bản hiệu lực (hợp đồng với chủ đầu tư; hợp đồng giao thầu phụ không thuộc hồ sơ này);
 * - nhật ký thi công đã được xác nhận;
 * - biên bản nghiệm thu đã đủ chữ ký (không tính nghiệm thu nội bộ, không tính bản đã bị phiên bản sau thay).
 */
export async function gatherer(scoped: ScopedPrisma, projectId: string): Promise<Gatherer> {
  const [wbs, contracts, diaries, records] = await Promise.all([
    scoped.wbsNode.findMany({ where: { projectId }, select: { id: true, parentId: true, code: true, name: true }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
    scoped.contract.findMany({ where: { projectId, direction: 'NHAN_THAU', versions: { some: { status: 'HIEU_LUC' } } }, select: { id: true, number: true, signedDate: true }, orderBy: { signedDate: 'asc' } }),
    scoped.siteDiary.findMany({ where: { projectId, status: 'DA_XAC_NHAN' }, select: { id: true, date: true, shift: true, workLines: { select: { wbsNodeId: true } } }, orderBy: [{ date: 'asc' }, { shift: 'asc' }] }),
    scoped.acceptanceRecord.findMany({ where: { projectId, status: 'DA_KY', type: { not: 'NOI_BO' } }, select: { id: true, number: true, version: true, type: true, date: true, wbsNodeId: true, previousVersionId: true }, orderBy: [{ date: 'asc' }, { number: 'asc' }] }),
  ]);
  const superseded = new Set(records.map((r) => r.previousVersionId).filter((v): v is string => Boolean(v)));
  const current = records.filter((r) => !superseded.has(r.id));
  return {
    wbs,
    docsFor(source, wbsNodeId) {
      if (!source || !AVAILABLE_SOURCES.includes(source)) return [];
      const subtree = wbsNodeId ? wbsSubtree(wbs, wbsNodeId) : null;
      if (source === 'HOP_DONG') return contracts.map((c) => ({ loai: source, id: c.id, ten: `Hợp đồng ${c.number}`, ngay: c.signedDate }));
      if (source === 'NHAT_KY') {
        return diaries
          .filter((d) => !subtree || d.workLines.some((l) => l.wbsNodeId && subtree.has(l.wbsNodeId)))
          .map((d) => ({ loai: source, id: d.id, ten: `Nhật ký thi công ngày ${vnDate(d.date)} (${SHIFT_LABELS[d.shift] ?? d.shift})`, ngay: d.date }));
      }
      return current
        .filter((r) => !subtree || (r.wbsNodeId && subtree.has(r.wbsNodeId)))
        .map((r) => ({ loai: source, id: r.id, ten: `Biên bản nghiệm thu ${TYPE_LABELS[r.type] ?? r.type} số ${r.number}${r.version > 1 ? ` (phiên bản ${r.version})` : ''}`, ngay: r.date }));
    },
  };
}

/** Số tệp đính kèm theo từng mục của dự án. */
export async function attachmentCounts(scoped: ScopedPrisma, projectId: string): Promise<Map<string, number>> {
  const rows = await scoped.attachment.groupBy({ by: ['entityId'], where: { projectId, entityType: COMPLETION_ATTACHMENT }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.entityId, r._count._all]));
}
