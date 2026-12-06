// M6-1 (docs/46 mục M6; PL-05): truy vấn của danh mục hồ sơ hoàn thành — bộ mục cấu hình, tự gom tài liệu đã có trong hệ thống.
// Tự gom KHÔNG chép dữ liệu: mỗi lần xem đọc lại từ phân hệ gốc (hợp đồng M1, nhật ký M2, nghiệm thu M3) qua lớp lọc phạm vi,
// nên hủy một biên bản thì nó tự rời khỏi hồ sơ.
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { COMPLETION_SETTING_KEY, completionTemplateFrom, wbsSubtree, type CompletionSource, type CompletionTemplate } from './completion-calc.js';
import { currentRevisions, MATERIAL_DOC_ATTACHMENT } from './records-calc.js';
import { QUALITY_SETTING_KEY, qualityConfigFrom } from '../quality/quality-config.js';
import { DOSSIER_GROUP_LABELS, loadQualityRecords, recordsOfNode } from '../quality/quality-dossier.js';

export const COMPLETION_ATTACHMENT = 'CompletionItem';
export const DRAWING_ATTACHMENT = 'DrawingRevision';

export async function completionTemplate(prisma: PrismaService): Promise<CompletionTemplate> {
  const setting = await prisma.appSetting.findUnique({ where: { key: COMPLETION_SETTING_KEY } });
  return completionTemplateFrom(setting?.value);
}

export interface GatheredDoc {
  loai: CompletionSource;
  id: string;
  ten: string;
  ngay: Date | null;
  /** Tệp của tài liệu này nằm ở đâu (đối tượng đính kèm) — dùng khi xuất gói. Nhật ký là bản ghi trong phần mềm, không có tệp. */
  tepTu: { entityType: string; entityId: string }[];
}

const SHIFT_LABELS: Record<string, string> = { CA_NGAY: 'ca ngày', CA_DEM: 'ca đêm' };
const TYPE_LABELS: Record<string, string> = { CONG_VIEC: 'công việc', GIAI_DOAN: 'giai đoạn', HOAN_THANH: 'hoàn thành' };
const vnDate = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;

export interface Gatherer {
  wbs: { id: string; parentId: string | null; code: string; name: string }[];
  /** Tài liệu tự gom của một mục theo nguồn và hạng mục (kể cả hạng mục con cháu). */
  docsFor(source: CompletionSource | null, wbsNodeId: string | null): GatheredDoc[];
}

/**
 * Đọc một lần các tài liệu đã có của dự án:
 * - hợp đồng nhận thầu đã có phiên bản hiệu lực (hợp đồng với chủ đầu tư; hợp đồng giao thầu phụ không thuộc hồ sơ này);
 * - nhật ký thi công đã được xác nhận;
 * - biên bản nghiệm thu đã đủ chữ ký (không tính nghiệm thu nội bộ, không tính bản đã bị phiên bản sau thay);
 * - M6-2: hồ sơ lô vật liệu chưa hủy và đã có ít nhất một chứng từ; bản vẽ có bản hoàn công đã duyệt (bản hiện hành).
 * - M31-4 (docs/64 mục 4.5; PL-05): HO_SO_CHAT_LUONG — bản ghi hồ sơ chất lượng của hạng mục (kể cả con cháu) thuộc các nhóm cấu hình
 *   chatLuong.nhomHoSoHoanThanh; mục có ít nhất một bản ghi thì "có tài liệu" (trạng thái DU vẫn do người phụ trách ghi).
 */
export async function gatherer(scoped: ScopedPrisma, projectId: string): Promise<Gatherer> {
  const [wbs, contracts, diaries, records, lots, lotFiles, drawings, quality, qConfig] = await Promise.all([
    scoped.wbsNode.findMany({ where: { projectId }, select: { id: true, parentId: true, code: true, name: true }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
    scoped.contract.findMany({ where: { projectId, direction: 'NHAN_THAU', versions: { some: { status: 'HIEU_LUC' } } }, select: { id: true, number: true, signedDate: true, versions: { where: { status: 'HIEU_LUC' }, select: { id: true }, orderBy: { seq: 'asc' } } }, orderBy: { signedDate: 'asc' } }),
    scoped.siteDiary.findMany({ where: { projectId, status: 'DA_XAC_NHAN' }, select: { id: true, date: true, shift: true, workLines: { select: { wbsNodeId: true } } }, orderBy: [{ date: 'asc' }, { shift: 'asc' }] }),
    scoped.acceptanceRecord.findMany({ where: { projectId, status: 'DA_KY', type: { not: 'NOI_BO' } }, select: { id: true, number: true, version: true, type: true, date: true, wbsNodeId: true, previousVersionId: true }, orderBy: [{ date: 'asc' }, { number: 'asc' }] }),
    scoped.materialDossier.findMany({ where: { projectId, cancelledAt: null }, select: { id: true, number: true, lotNumber: true, materialId: true, receivedDate: true, wbsNodeId: true }, orderBy: { seq: 'asc' } }),
    scoped.attachment.groupBy({ by: ['entityId'], where: { projectId, entityType: { in: Object.values(MATERIAL_DOC_ATTACHMENT) } }, _count: { _all: true } }),
    scoped.drawing.findMany({ where: { projectId }, select: { id: true, number: true, title: true, wbsNodeId: true, revisions: { select: { id: true, seq: true, kind: true, status: true, label: true, approvedDate: true } } }, orderBy: { number: 'asc' } }),
    loadQualityRecords(scoped, projectId),
    scoped.appSetting.findUnique({ where: { key: QUALITY_SETTING_KEY } }),
  ]);
  const qualityGroups = new Set<string>(qualityConfigFrom(qConfig?.value).nhomHoSoHoanThanh);
  const superseded = new Set(records.map((r) => r.previousVersionId).filter((v): v is string => Boolean(v)));
  const current = records.filter((r) => !superseded.has(r.id));
  const lotsWithFiles = new Set(lotFiles.map((f) => f.entityId));
  const materialIds = [...new Set(lots.map((l) => l.materialId))];
  // Danh mục vật tư dùng chung toàn công ty (không thuộc dự án): chỉ lấy tên.
  const materials = new Map((materialIds.length ? await scoped.material.findMany({ where: { id: { in: materialIds } }, select: { id: true, name: true } }) : []).map((m) => [m.id, m.name]));
  return {
    wbs,
    docsFor(source, wbsNodeId) {
      if (!source) return [];
      const subtree = wbsNodeId ? wbsSubtree(wbs, wbsNodeId) : null;
      const inScope = (id: string | null) => !subtree || (id !== null && subtree.has(id));
      if (source === 'HOP_DONG') {
        return contracts.map((c) => ({ loai: source, id: c.id, ten: `Hợp đồng ${c.number}`, ngay: c.signedDate, tepTu: [{ entityType: 'Contract', entityId: c.id }, ...c.versions.map((v) => ({ entityType: 'ContractVersion', entityId: v.id }))] }));
      }
      if (source === 'NHAT_KY') {
        return diaries
          .filter((d) => !subtree || d.workLines.some((l) => l.wbsNodeId && subtree.has(l.wbsNodeId)))
          .map((d) => ({ loai: source, id: d.id, ten: `Nhật ký thi công ngày ${vnDate(d.date)} (${SHIFT_LABELS[d.shift] ?? d.shift})`, ngay: d.date, tepTu: [] }));
      }
      if (source === 'CHUNG_CHI_VAT_LIEU') {
        return lots
          .filter((l) => lotsWithFiles.has(l.id) && inScope(l.wbsNodeId))
          .map((l) => ({ loai: source, id: l.id, ten: `Hồ sơ vật liệu ${l.number}: ${materials.get(l.materialId) ?? 'vật tư'}, lô ${l.lotNumber}`, ngay: l.receivedDate, tepTu: Object.values(MATERIAL_DOC_ATTACHMENT).map((entityType) => ({ entityType, entityId: l.id })) }));
      }
      if (source === 'HO_SO_CHAT_LUONG') {
        return recordsOfNode(quality, wbsNodeId)
          .filter((r) => qualityGroups.has(r.nhom))
          .map((r) => ({ loai: source, id: r.id, ten: `${DOSSIER_GROUP_LABELS[r.nhom]}: ${r.ten}`, ngay: r.ngay, tepTu: r.tepTu }));
      }
      if (source === 'BAN_VE_HOAN_CONG') {
        return drawings.flatMap((d) => {
          const asBuilt = currentRevisions(d.revisions).hoanCong;
          return asBuilt && inScope(d.wbsNodeId) ? [{ loai: source, id: d.id, ten: `Bản vẽ hoàn công ${d.number} (${asBuilt.label}): ${d.title}`, ngay: asBuilt.approvedDate, tepTu: [{ entityType: DRAWING_ATTACHMENT, entityId: asBuilt.id }] }] : [];
        });
      }
      return current
        .filter((r) => inScope(r.wbsNodeId))
        .map((r) => ({ loai: source, id: r.id, ten: `Biên bản nghiệm thu ${TYPE_LABELS[r.type] ?? r.type} số ${r.number}${r.version > 1 ? ` (phiên bản ${r.version})` : ''}`, ngay: r.date, tepTu: [{ entityType: 'AcceptanceRecord', entityId: r.id }] }));
    },
  };
}

/** Số tệp đính kèm theo từng mục của dự án. */
export async function attachmentCounts(scoped: ScopedPrisma, projectId: string): Promise<Map<string, number>> {
  const rows = await scoped.attachment.groupBy({ by: ['entityId'], where: { projectId, entityType: COMPLETION_ATTACHMENT }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.entityId, r._count._all]));
}
