// M31-4 (docs/64 mục 3.5, 4.5; kiểm thử M31 số 7; PL-05, PL-06, PL-07): hồ sơ chất lượng theo hạng mục.
// KHÔNG lưu bảng gom: mỗi lần xem đọc lại từ phân hệ gốc qua lớp lọc phạm vi dự án (scoped), nên hủy một mẫu thí nghiệm hay một
// biên bản thì nó tự rời khỏi hồ sơ. Mỗi dòng có đường dẫn về bản ghi gốc và danh sách nơi để tệp (đối tượng đính kèm) để tải gói.
// Chỉ lấy bản ghi đã chính thức: phiếu kiểm tra đã gửi (bỏ nháp), mẫu thí nghiệm chưa hủy, NCR chưa hủy, biên bản nghiệm thu đã ký
// (bản hiện hành), hồ sơ vật liệu chưa hủy, bản vẽ hoàn công đã duyệt (bản hiện hành), nhật ký đã xác nhận có sự việc chất lượng.
// Hàm ở đây chỉ đọc; phép đếm "yêu cầu – đã làm – còn thiếu" của mục kế hoạch tính ở quality-dossier.controller.ts (dùng lại M31-1).
import { wbsSubtree } from '../completion/completion-calc.js';
import { currentRevisions, MATERIAL_DOC_ATTACHMENT } from '../completion/records-calc.js';
import type { ScopedPrisma } from '../prisma/prisma.service.js';

export const DOSSIER_GROUPS = ['KE_HOACH', 'DIEM_DUNG', 'PHIEU_KIEM_TRA', 'THI_NGHIEM', 'NCR', 'BIEN_BAN_NGHIEM_THU', 'HO_SO_VAT_LIEU', 'BAN_VE_HOAN_CONG', 'NHAT_KY'] as const;
export type DossierGroup = (typeof DOSSIER_GROUPS)[number];

export const DOSSIER_GROUP_LABELS: Record<DossierGroup, string> = {
  KE_HOACH: 'Mục kế hoạch kiểm tra – thử nghiệm',
  DIEM_DUNG: 'Chấp thuận điểm dừng',
  PHIEU_KIEM_TRA: 'Phiếu kiểm tra chất lượng',
  THI_NGHIEM: 'Thí nghiệm',
  NCR: 'Lỗi không phù hợp (NCR)',
  BIEN_BAN_NGHIEM_THU: 'Biên bản nghiệm thu',
  HO_SO_VAT_LIEU: 'Hồ sơ vật liệu',
  BAN_VE_HOAN_CONG: 'Bản vẽ hoàn công',
  NHAT_KY: 'Nhật ký có sự việc chất lượng',
};

/** Tên thư mục của từng nhóm trong gói nén (có số thứ tự để xếp đúng). */
export const DOSSIER_GROUP_FOLDERS: Record<DossierGroup, string> = {
  KE_HOACH: '01 Ke hoach kiem tra',
  DIEM_DUNG: '02 Chap thuan diem dung',
  PHIEU_KIEM_TRA: '03 Phieu kiem tra',
  THI_NGHIEM: '04 Thi nghiem',
  NCR: '05 NCR',
  BIEN_BAN_NGHIEM_THU: '06 Bien ban nghiem thu',
  HO_SO_VAT_LIEU: '07 Ho so vat lieu',
  BAN_VE_HOAN_CONG: '08 Ban ve hoan cong',
  NHAT_KY: '09 Nhat ky',
};

export interface FileSource {
  entityType: string;
  entityId: string;
}

export interface DossierRecord {
  nhom: DossierGroup;
  id: string;
  so: string | null;
  ten: string;
  ngay: Date | null;
  /** Trạng thái theo phân hệ gốc (mã). */
  trangThai: string;
  hangMucId: string | null;
  /** Đường dẫn bấm vào (không có dấu # đầu). */
  lienKet: string;
  /** Tệp của bản ghi nằm ở đâu. Mục kế hoạch, nhật ký là bản ghi trong phần mềm (không có tệp riêng). */
  tepTu: FileSource[];
  // Cờ dùng để tính số đếm, không hiện riêng.
  /** NCR chưa đóng (MO, DA_SUA). */
  mo?: boolean;
  /** Thí nghiệm còn dòng kết quả hiện hành chưa kết luận. */
  choKetQua?: boolean;
  /** Mục kế hoạch DIEM_DUNG chưa có vị trí nào được chấp thuận hiện hành, hoặc có vị trí đang KHONG_CHAP_THUAN. */
  diemDungChuaChapThuan?: boolean;
  /** Mục kế hoạch: mã mục để nối với phép đếm M31-1. */
  mucKeHoachId?: string;
}

export interface QualityRecords {
  wbs: { id: string; parentId: string | null; code: string; name: string }[];
  records: DossierRecord[];
}

const vnDate = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
const OUTCOME_LABELS: Record<string, string> = { DAT: 'đạt', DAT_CO_DIEU_KIEN: 'đạt có điều kiện', KHONG_DAT: 'không đạt' };

/** Kết quả hiện hành của mỗi vị trí/đợt (lần ghi mới nhất), dùng cho cờ điểm dừng. */
export function holdStateOf(rows: readonly { locationKey: string; result: string; decidedAt: Date; createdAt: Date }[]): 'CHUA_CO' | 'CHAP_THUAN' | 'CO_KHONG_CHAP_THUAN' {
  const latest = new Map<string, { result: string; decidedAt: Date; createdAt: Date }>();
  for (const r of rows) {
    const cur = latest.get(r.locationKey);
    if (!cur || r.decidedAt > cur.decidedAt || (r.decidedAt.getTime() === cur.decidedAt.getTime() && r.createdAt >= cur.createdAt)) latest.set(r.locationKey, r);
  }
  if (!latest.size) return 'CHUA_CO';
  return [...latest.values()].some((r) => r.result !== 'CHAP_THUAN') ? 'CO_KHONG_CHAP_THUAN' : 'CHAP_THUAN';
}

/** Trạng thái tổng của mẫu thí nghiệm từ các dòng kết quả hiện hành: còn dòng chưa kết luận → CHO_KET_QUA; có KHONG_DAT → KHONG_DAT. */
export function testStateOf(results: readonly { conclusion: string | null }[]): 'CHO_KET_QUA' | 'KHONG_DAT' | 'CHO_DANH_GIA_THEM' | 'DAT' {
  if (!results.length || results.some((r) => r.conclusion === null)) return 'CHO_KET_QUA';
  if (results.some((r) => r.conclusion === 'KHONG_DAT')) return 'KHONG_DAT';
  if (results.some((r) => r.conclusion === 'CHO_DANH_GIA_THEM')) return 'CHO_DANH_GIA_THEM';
  return 'DAT';
}

/** Đọc một lần mọi bản ghi chất lượng của dự án (qua lớp lọc phạm vi), mỗi bản ghi gắn hạng mục của nó. */
export async function loadQualityRecords(scoped: ScopedPrisma, projectId: string): Promise<QualityRecords> {
  const [wbs, planItems, inspections, tests, ncrs, signed, lots, drawings, incidents] = await Promise.all([
    scoped.wbsNode.findMany({ where: { projectId }, select: { id: true, parentId: true, code: true, name: true }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
    scoped.qualityPlanItem.findMany({
      where: { projectId },
      select: { id: true, planId: true, wbsNodeId: true, content: true, pointType: true, sortOrder: true, plan: { select: { name: true, status: true } }, holdReleases: { select: { locationKey: true, result: true, decidedAt: true, createdAt: true } } },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    }),
    scoped.fieldInspection.findMany({
      where: { projectId, domain: 'CHAT_LUONG', status: 'DA_GUI' },
      select: { id: true, number: true, inspectedAt: true, area: true, outcome: true, wbsNodeId: true, qualityPlanItemId: true },
      orderBy: [{ inspectedAt: 'asc' }, { number: 'asc' }],
    }),
    scoped.qualityTest.findMany({
      where: { projectId, status: { not: 'HUY' } },
      select: { id: true, number: true, sampleCode: true, sampledOn: true, sampleLocation: true, wbsNodeId: true, planItemId: true, results: { where: { supersededAt: null }, select: { conclusion: true } } },
      orderBy: { seq: 'asc' },
    }),
    scoped.nonConformance.findMany({
      where: { projectId, siteIssue: { status: { not: 'HUY' } } },
      select: { id: true, number: true, siteIssue: { select: { id: true, number: true, title: true, status: true, wbsNodeId: true, createdAt: true } } },
      orderBy: { seq: 'asc' },
    }),
    scoped.acceptanceRecord.findMany({ where: { projectId, status: 'DA_KY' }, select: { id: true, number: true, version: true, date: true, wbsNodeId: true, previousVersionId: true, conclusion: true }, orderBy: [{ date: 'asc' }, { number: 'asc' }] }),
    scoped.materialDossier.findMany({ where: { projectId, cancelledAt: null }, select: { id: true, number: true, lotNumber: true, materialId: true, receivedDate: true, wbsNodeId: true }, orderBy: { seq: 'asc' } }),
    scoped.drawing.findMany({ where: { projectId }, select: { id: true, number: true, title: true, wbsNodeId: true, revisions: { select: { id: true, seq: true, kind: true, status: true, label: true, approvedDate: true } } }, orderBy: { number: 'asc' } }),
    scoped.siteDiaryIncident.findMany({
      where: { projectId, type: 'CHAT_LUONG', diary: { status: 'DA_XAC_NHAN' } },
      select: { id: true, wbsNodeId: true, description: true, diary: { select: { id: true, date: true, shift: true } } },
      orderBy: { diary: { date: 'asc' } },
    }),
  ]);
  const itemWbs = new Map(planItems.map((i) => [i.id, i.wbsNodeId]));
  const records: DossierRecord[] = [];

  for (const i of planItems) {
    const hold = i.pointType === 'DIEM_DUNG' ? holdStateOf(i.holdReleases) : null;
    records.push({
      nhom: 'KE_HOACH', id: i.id, so: null, ten: `${i.content} (${i.plan.name})`, ngay: null, trangThai: i.plan.status, hangMucId: i.wbsNodeId,
      lienKet: `du-an/${projectId}/chat-luong/ke-hoach`, tepTu: [], mucKeHoachId: i.id, diemDungChuaChapThuan: hold !== null && hold !== 'CHAP_THUAN',
    });
  }
  // Chấp thuận điểm dừng: kết quả hiện hành theo từng vị trí/đợt; tệp bằng chứng đính vào mục kế hoạch (QualityPlanItem).
  const holdRows = await scoped.qualityHoldRelease.findMany({ where: { projectId }, orderBy: [{ decidedAt: 'asc' }, { createdAt: 'asc' }] });
  const latestHold = new Map<string, (typeof holdRows)[number]>();
  for (const h of holdRows) latestHold.set(`${h.planItemId}:${h.locationKey}`, h);
  const itemContent = new Map(planItems.map((i) => [i.id, i.content]));
  for (const h of latestHold.values()) {
    records.push({
      nhom: 'DIEM_DUNG', id: h.id, so: null, ten: `${itemContent.get(h.planItemId) ?? 'Điểm dừng'} — ${h.location}`, ngay: h.decidedAt, trangThai: h.result,
      hangMucId: itemWbs.get(h.planItemId) ?? null, lienKet: `du-an/${projectId}/chat-luong/ke-hoach`, tepTu: [{ entityType: 'QualityPlanItem', entityId: h.planItemId }],
    });
  }
  for (const f of inspections) {
    records.push({
      nhom: 'PHIEU_KIEM_TRA', id: f.id, so: f.number, ten: `Phiếu kiểm tra ${f.number}${f.area ? ` — ${f.area}` : ''}${f.outcome ? ` (${OUTCOME_LABELS[f.outcome] ?? f.outcome})` : ''}`,
      ngay: f.inspectedAt, trangThai: f.outcome ?? 'DA_GUI', hangMucId: f.wbsNodeId ?? (f.qualityPlanItemId ? (itemWbs.get(f.qualityPlanItemId) ?? null) : null),
      lienKet: `du-an/${projectId}/chat-luong/kiem-tra/${f.id}`, tepTu: [{ entityType: 'QualityInspection', entityId: f.id }],
    });
  }
  for (const q of tests) {
    const state = testStateOf(q.results);
    records.push({
      nhom: 'THI_NGHIEM', id: q.id, so: q.number, ten: `Thí nghiệm ${q.number}, mẫu ${q.sampleCode} — ${q.sampleLocation}`, ngay: q.sampledOn, trangThai: state,
      hangMucId: q.wbsNodeId ?? (q.planItemId ? (itemWbs.get(q.planItemId) ?? null) : null), lienKet: `du-an/${projectId}/chat-luong/thi-nghiem/${q.id}`,
      tepTu: [{ entityType: 'QualityTest', entityId: q.id }], choKetQua: state === 'CHO_KET_QUA',
    });
  }
  for (const n of ncrs) {
    const s = n.siteIssue;
    records.push({
      nhom: 'NCR', id: n.id, so: n.number, ten: `${n.number} (${s.number}): ${s.title}`, ngay: s.createdAt, trangThai: s.status, hangMucId: s.wbsNodeId,
      lienKet: `du-an/${projectId}/chat-luong/ncr/${n.id}`, mo: s.status === 'MO' || s.status === 'DA_SUA',
      tepTu: [{ entityType: 'SiteIssue', entityId: s.id }, { entityType: 'SiteIssueFix', entityId: s.id }, { entityType: 'NonConformance', entityId: n.id }],
    });
  }
  const replaced = new Set(signed.map((r) => r.previousVersionId).filter((v): v is string => Boolean(v)));
  for (const r of signed.filter((x) => !replaced.has(x.id))) {
    records.push({
      nhom: 'BIEN_BAN_NGHIEM_THU', id: r.id, so: r.number, ten: `Biên bản nghiệm thu số ${r.number}${r.version > 1 ? ` (phiên bản ${r.version})` : ''}`, ngay: r.date, trangThai: r.conclusion ?? 'DA_KY',
      hangMucId: r.wbsNodeId, lienKet: `nghiem-thu/${r.id}`, tepTu: [{ entityType: 'AcceptanceRecord', entityId: r.id }],
    });
  }
  const materialIds = [...new Set(lots.map((l) => l.materialId))];
  // Danh mục vật tư dùng chung toàn công ty: chỉ lấy tên.
  const materials = new Map((materialIds.length ? await scoped.material.findMany({ where: { id: { in: materialIds } }, select: { id: true, name: true } }) : []).map((m) => [m.id, m.name]));
  for (const l of lots) {
    records.push({
      nhom: 'HO_SO_VAT_LIEU', id: l.id, so: l.number, ten: `Hồ sơ vật liệu ${l.number}: ${materials.get(l.materialId) ?? 'vật tư'}, lô ${l.lotNumber}`, ngay: l.receivedDate, trangThai: 'CO_HIEU_LUC',
      hangMucId: l.wbsNodeId, lienKet: `du-an/${projectId}/ho-so/vat-lieu/${l.id}`, tepTu: Object.values(MATERIAL_DOC_ATTACHMENT).map((entityType) => ({ entityType, entityId: l.id })),
    });
  }
  for (const d of drawings) {
    const asBuilt = currentRevisions(d.revisions).hoanCong;
    if (!asBuilt) continue;
    records.push({
      nhom: 'BAN_VE_HOAN_CONG', id: d.id, so: d.number, ten: `Bản vẽ hoàn công ${d.number} (${asBuilt.label}): ${d.title}`, ngay: asBuilt.approvedDate, trangThai: 'DA_DUYET',
      hangMucId: d.wbsNodeId, lienKet: `du-an/${projectId}/ho-so/ban-ve/${d.id}`, tepTu: [{ entityType: 'DrawingRevision', entityId: asBuilt.id }],
    });
  }
  // Nhật ký: một dòng cho mỗi nhật ký × hạng mục có sự việc chất lượng (nhật ký là bản ghi trong phần mềm, in từ màn hình nhật ký).
  const seenDiary = new Set<string>();
  for (const x of incidents) {
    const key = `${x.diary.id}:${x.wbsNodeId ?? ''}`;
    if (seenDiary.has(key)) continue;
    seenDiary.add(key);
    records.push({
      nhom: 'NHAT_KY', id: x.diary.id, so: null, ten: `Nhật ký ngày ${vnDate(x.diary.date)}: ${x.description}`.slice(0, 300), ngay: x.diary.date, trangThai: 'DA_XAC_NHAN',
      hangMucId: x.wbsNodeId, lienKet: `nhat-ky/${x.diary.id}`, tepTu: [],
    });
  }
  return { wbs, records };
}

/** Bản ghi của một hạng mục (kể cả hạng mục con cháu). `wbsNodeId` null = cả dự án. */
export function recordsOfNode(data: QualityRecords, wbsNodeId: string | null): DossierRecord[] {
  if (!wbsNodeId) return data.records;
  const subtree = wbsSubtree(data.wbs, wbsNodeId);
  return data.records.filter((r) => r.hangMucId !== null && subtree.has(r.hangMucId));
}

export interface DossierFlags {
  /** Số lần còn thiếu theo kế hoạch (tổng các mục). */
  conThieuTheoKeHoach: number;
  diemDungChuaChapThuan: number;
  ncrMo: number;
  thiNghiemChoKetQua: number;
}

/** Số đếm theo nhóm và cờ của một tập bản ghi. `missingOf`: số lần còn thiếu của mục kế hoạch (phép đếm M31-1; null = không báo thiếu). */
export function countsOf(records: readonly DossierRecord[], missingOf: (planItemId: string) => number | null): { dem: Record<DossierGroup, number>; co: DossierFlags } {
  const dem = Object.fromEntries(DOSSIER_GROUPS.map((g) => [g, 0])) as Record<DossierGroup, number>;
  const co: DossierFlags = { conThieuTheoKeHoach: 0, diemDungChuaChapThuan: 0, ncrMo: 0, thiNghiemChoKetQua: 0 };
  for (const r of records) {
    dem[r.nhom] += 1;
    if (r.mucKeHoachId) co.conThieuTheoKeHoach += missingOf(r.mucKeHoachId) ?? 0;
    if (r.diemDungChuaChapThuan) co.diemDungChuaChapThuan += 1;
    if (r.mo) co.ncrMo += 1;
    if (r.choKetQua) co.thiNghiemChoKetQua += 1;
  }
  return { dem, co };
}

/** Nhóm mặc định tính "có tài liệu" cho mục hồ sơ hoàn thành nguồn HO_SO_CHAT_LUONG (cấu hình chatLuong.nhomHoSoHoanThanh). */
export const DEFAULT_COMPLETION_GROUPS: readonly DossierGroup[] = ['DIEM_DUNG', 'PHIEU_KIEM_TRA', 'THI_NGHIEM', 'NCR'];
