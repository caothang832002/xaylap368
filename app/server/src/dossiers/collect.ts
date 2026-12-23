// M27-1 (docs/58 mục F.4): thư mục tự gom chỉ đọc. Không chép tệp — mỗi lần xem đọc lại từ phân hệ gốc
// qua lớp lọc phạm vi, rồi kiểm thêm quyền của phân hệ đó (CHI_PHI_XEM với dự toán).
// Báo cáo tuần đã gửi (M25) và an toàn (M23) chưa có bảng: hai cách gom đó trả danh sách rỗng cho đến khi có phân hệ.
import { hasExternalRole, ownerReportsEnabled } from '../access/external-access.js';
import type { UserContext } from '../access/user-context.js';
import { can } from '../access/user-context.js';
import { COMPLETION_ATTACHMENT } from '../completion/completion-queries.js';
import { MATERIAL_DOC_ATTACHMENT } from '../completion/records-calc.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { collectCorrespondence } from '../correspondence/collect.js';
import { COLLECT_LABELS, type CollectKind } from './folder-template.js';
import type { DossierFolderRow } from './visibility.js';

export interface CollectedFile {
  id: string;
  tenTep: string;
  sha256: string;
  kichThuoc: number;
  storageKey: string;
}

export interface CollectedItem {
  nguon: string;
  ten: string;
  lienKet: string | null;
  tep: CollectedFile[];
}

type FileRow = { id: string; entityId: string; fileName: string; sha256: string; size: number; storageKey: string };

async function filesOf(scoped: ScopedPrisma, entityType: string, entityIds: readonly string[]): Promise<Map<string, FileRow[]>> {
  const grouped = new Map<string, FileRow[]>();
  if (!entityIds.length) return grouped;
  const rows = await scoped.attachment.findMany({
    where: { entityType, entityId: { in: [...entityIds] } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, entityId: true, fileName: true, sha256: true, size: true, storageKey: true },
  });
  for (const row of rows) {
    const list = grouped.get(row.entityId) ?? [];
    list.push(row);
    grouped.set(row.entityId, list);
  }
  return grouped;
}

function withFiles(nguon: string, ten: string, lienKet: string | null, files: readonly FileRow[] | undefined): CollectedItem[] {
  if (!files?.length) return [];
  return [{
    nguon,
    ten,
    lienKet,
    tep: files.map((file) => ({ id: file.id, tenTep: file.fileName, sha256: file.sha256, kichThuoc: file.size, storageKey: file.storageKey })),
  }];
}

async function collectContracts(scoped: ScopedPrisma, projectId: string): Promise<CollectedItem[]> {
  const nguon = COLLECT_LABELS.HOP_DONG;
  const contracts = await scoped.contract.findMany({ where: { projectId }, select: { id: true, number: true }, orderBy: { number: 'asc' } });
  const versions = await scoped.contractVersion.findMany({ where: { projectId }, select: { id: true, contractId: true, number: true, seq: true, kind: true }, orderBy: { seq: 'asc' } });
  const contractFiles = await filesOf(scoped, 'Contract', contracts.map((row) => row.id));
  const versionFiles = await filesOf(scoped, 'ContractVersion', versions.map((row) => row.id));
  const items: CollectedItem[] = [];
  for (const contract of contracts) {
    items.push(...withFiles(nguon, contract.number, `hop-dong/${contract.id}`, contractFiles.get(contract.id)));
  }
  for (const version of versions) {
    const ten = version.number ?? (version.kind === 'PHU_LUC' ? `Phụ lục ${version.seq}` : `Phiên bản ${version.seq}`);
    items.push(...withFiles(nguon, ten, `hop-dong/${version.contractId}`, versionFiles.get(version.id)));
  }
  return items;
}

async function collectSchedule(scoped: ScopedPrisma, projectId: string): Promise<CollectedItem[]> {
  const rows = await scoped.scheduleImport.findMany({ where: { projectId }, select: { id: true, fileName: true }, orderBy: { createdAt: 'asc' } });
  const files = await filesOf(scoped, 'ScheduleImport', rows.map((row) => row.id));
  return rows.flatMap((row) => withFiles(COLLECT_LABELS.TIEN_DO, row.fileName, null, files.get(row.id)));
}

async function collectCost(scoped: ScopedPrisma, me: UserContext, projectId: string): Promise<CollectedItem[]> {
  if (!can(me, 'CHI_PHI_XEM', projectId)) return [];
  const budgets = await scoped.costBudget.findMany({ where: { projectId }, select: { id: true, version: true }, orderBy: { version: 'asc' } });
  const files = await filesOf(scoped, 'CostBudget', budgets.map((row) => row.id));
  return budgets.flatMap((row) => withFiles(COLLECT_LABELS.DU_TOAN, `Dự toán phiên bản ${row.version}`, `du-an/${projectId}/chi-phi/du-toan`, files.get(row.id)));
}

async function collectDrawings(scoped: ScopedPrisma, projectId: string): Promise<CollectedItem[]> {
  const revisions = await scoped.drawingRevision.findMany({ where: { projectId }, select: { id: true, drawingId: true, label: true }, orderBy: { createdAt: 'asc' } });
  const files = await filesOf(scoped, 'DrawingRevision', revisions.map((row) => row.id));
  return revisions.flatMap((row) => withFiles(COLLECT_LABELS.BAN_VE, row.label, `du-an/${projectId}/ho-so/ban-ve/${row.drawingId}`, files.get(row.id)));
}

async function collectRfis(scoped: ScopedPrisma, projectId: string): Promise<CollectedItem[]> {
  const rows = await scoped.rfi.findMany({ where: { projectId }, select: { id: true, number: true, subject: true }, orderBy: { createdAt: 'asc' } });
  const files = await filesOf(scoped, 'Rfi', rows.map((row) => row.id));
  return rows.flatMap((row) => withFiles(COLLECT_LABELS.HOI_DAP, `${row.number} ${row.subject}`.trim(), `du-an/${projectId}/hien-truong/hoi-dap/${row.id}`, files.get(row.id)));
}

async function collectSubmittals(scoped: ScopedPrisma, projectId: string): Promise<CollectedItem[]> {
  const rows = await scoped.submittal.findMany({ where: { projectId }, select: { id: true, number: true, title: true }, orderBy: { createdAt: 'asc' } });
  const rounds = await scoped.submittalRound.findMany({ where: { projectId, submittalId: { in: rows.map((row) => row.id) } }, select: { id: true, submittalId: true, round: true } });
  const subFiles = await filesOf(scoped, 'Submittal', rows.map((row) => row.id));
  const roundFiles = await filesOf(scoped, 'SubmittalRound', rounds.map((row) => row.id));
  const items = rows.flatMap((row) => withFiles(COLLECT_LABELS.DE_TRINH, `${row.number} ${row.title}`.trim(), `du-an/${projectId}/hien-truong/de-trinh/${row.id}`, subFiles.get(row.id)));
  for (const round of rounds) {
    const parent = rows.find((row) => row.id === round.submittalId);
    items.push(...withFiles(COLLECT_LABELS.DE_TRINH, `${parent?.number ?? 'Đề trình'} vòng ${round.round}`, parent ? `du-an/${projectId}/hien-truong/de-trinh/${parent.id}` : null, roundFiles.get(round.id)));
  }
  return items;
}

async function collectMaterials(scoped: ScopedPrisma, projectId: string): Promise<CollectedItem[]> {
  const [rows, inspections] = await Promise.all([
    scoped.materialDossier.findMany({
      where: { projectId, cancelledAt: null },
      select: { id: true, number: true, lotNumber: true },
      orderBy: { seq: 'asc' },
    }),
    // M9-10 (docs/58 mục F.3 thư mục 09): tự gom ảnh, phiếu giao đính kèm biên bản kiểm nhận.
    scoped.receiptInspection.findMany({
      where: { projectId },
      select: { id: true, number: true, voucherId: true },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  const ids = rows.map((row) => row.id);
  const [byType, inspectionFiles] = await Promise.all([
    Promise.all(Object.values(MATERIAL_DOC_ATTACHMENT).map(async (entityType) => [entityType, await filesOf(scoped, entityType, ids)] as const)),
    filesOf(scoped, 'ReceiptInspection', inspections.map((i) => i.id)),
  ]);
  const items: CollectedItem[] = [];
  for (const row of rows) {
    const files = byType.flatMap(([, grouped]) => grouped.get(row.id) ?? []);
    items.push(...withFiles(COLLECT_LABELS.VAT_LIEU, `${row.number} lô ${row.lotNumber}`, `du-an/${projectId}/ho-so/vat-lieu`, files));
  }
  for (const insp of inspections) {
    items.push(...withFiles(COLLECT_LABELS.VAT_LIEU, `Kiểm nhận ${insp.number}`, `phieu-kho/${insp.voucherId}`, inspectionFiles.get(insp.id)));
  }
  return items;
}

async function collectAcceptance(scoped: ScopedPrisma, projectId: string): Promise<CollectedItem[]> {
  const rows = await scoped.acceptanceRecord.findMany({ where: { projectId }, select: { id: true, number: true }, orderBy: { date: 'asc' } });
  const files = await filesOf(scoped, 'AcceptanceRecord', rows.map((row) => row.id));
  return rows.flatMap((row) => withFiles(COLLECT_LABELS.NGHIEM_THU, row.number, `nghiem-thu/${row.id}`, files.get(row.id)));
}

async function collectChanges(scoped: ScopedPrisma, projectId: string): Promise<CollectedItem[]> {
  const rows = await scoped.contractChange.findMany({ where: { projectId }, select: { id: true, number: true, title: true }, orderBy: { seq: 'asc' } });
  const files = await filesOf(scoped, 'ContractChange', rows.map((row) => row.id));
  return rows.flatMap((row) => withFiles(COLLECT_LABELS.THAY_DOI, `${row.number} ${row.title}`.trim(), `thay-doi/${row.id}`, files.get(row.id)));
}

/** Trỏ sang danh mục hồ sơ hoàn thành (M6). Không sao chép tệp vào gói. */
async function collectCompletion(scoped: ScopedPrisma, projectId: string): Promise<CollectedItem[]> {
  const rows = await scoped.completionItem.findMany({
    where: { projectId, isGroup: false },
    select: { id: true, code: true, name: true },
    orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
  });
  if (!rows.length) return [];
  // COMPLETION_ATTACHMENT giữ tên loại tệp của M6 để lần sau có thể nối, nhưng mục F.3 nói thư mục này chỉ trỏ, không chép tệp.
  void COMPLETION_ATTACHMENT;
  return rows.map((row) => ({
    nguon: COLLECT_LABELS.HO_SO_HOAN_THANH,
    ten: `${row.code} ${row.name}`.trim(),
    lienKet: `du-an/${projectId}/ho-so`,
    tep: [],
  }));
}

/** M25-4 (docs/58 mục F.3, B.5): tự gom tệp báo cáo tuần đã gửi của dự án. Tài khoản ngoài chỉ thấy khi là Chủ đầu tư và dự án bật cờ ownerReports. */
async function collectSentReports(scoped: ScopedPrisma, me: UserContext, projectId: string): Promise<CollectedItem[]> {
  if (me.external) {
    if (!hasExternalRole(me, projectId, 'CHU_DAU_TU')) return [];
    if (!(await ownerReportsEnabled(scoped, projectId))) return [];
  }
  const files = await scoped.attachment.findMany({
    where: { projectId, entityType: 'PeriodicReport' },
    orderBy: { createdAt: 'desc' },
    select: { id: true, entityId: true, fileName: true, sha256: true, size: true, storageKey: true },
  });
  return files.map((file) => ({
    nguon: COLLECT_LABELS.BAO_CAO,
    ten: file.fileName,
    lienKet: me.external ? `chu-dau-tu/bao-cao-tuan/${file.entityId}` : `bao-cao-dinh-ky/${file.entityId}`,
    tep: [{ id: file.id, tenTep: file.fileName, sha256: file.sha256, kichThuoc: file.size, storageKey: file.storageKey }],
  }));
}

/**
 * `raw`: client không lọc — cần cho mục sổ văn thư (M28-3), vì quyền xem mục sổ đi theo quyền tài liệu kho (src/correspondence/access.ts).
 * Không truyền thì thư mục văn thư trống.
 */
export async function collectFolder(scoped: ScopedPrisma, me: UserContext, projectId: string, folder: DossierFolderRow, raw?: PrismaService): Promise<CollectedItem[]> {
  if (folder.kind !== 'TU_GOM' || !folder.collectKind) return [];
  const kind = folder.collectKind as CollectKind;
  switch (kind) {
    case 'HOP_DONG':
      return collectContracts(scoped, projectId);
    case 'TIEN_DO':
      return collectSchedule(scoped, projectId);
    case 'DU_TOAN':
      return collectCost(scoped, me, projectId);
    case 'BAN_VE':
      return collectDrawings(scoped, projectId);
    case 'HOI_DAP':
      return collectRfis(scoped, projectId);
    case 'DE_TRINH':
      return collectSubmittals(scoped, projectId);
    case 'VAT_LIEU':
      return collectMaterials(scoped, projectId);
    case 'NGHIEM_THU':
      return collectAcceptance(scoped, projectId);
    case 'THAY_DOI':
      return collectChanges(scoped, projectId);
    case 'BAO_CAO':
      return collectSentReports(scoped, me, projectId);
    case 'AN_TOAN':
      // M23 chưa có bảng an toàn, môi trường. Khi có, gom tại đây theo quyền của phân hệ gốc.
      return [];
    case 'HO_SO_HOAN_THANH':
      return collectCompletion(scoped, projectId);
    case 'VAN_THU':
      // M28-3 (docs/61 mục 4.5): văn bản đến đã vào sổ, văn bản đi – nội bộ đã phát hành của dự án. Tài khoản ngoài không thấy sổ văn thư.
      return raw ? collectCorrespondence(raw, me, { projectId }) : [];
    default:
      return [];
  }
}
