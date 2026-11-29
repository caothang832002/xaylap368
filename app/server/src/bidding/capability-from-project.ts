// M17-1b (docs/51 mục M17.3 "dự án trong phần mềm", M17.4 gạch thứ hai; mục 9.15): công trình đã làm lấy số liệu từ hợp đồng nhận thầu (M1)
// và biên bản nghiệm thu hoàn thành (M3) — không gõ lại. Gợi ý "đưa vào kho" cho hợp đồng nhận thầu đã có biên bản nghiệm thu hoàn thành đã ký.
// - Giá trị hợp đồng = giá trị phiên bản hợp đồng đang hiệu lực (hôm nay), chưa có phiên bản hiệu lực thì giá ban đầu (như báo cáo giá trị 368).
// - Giá trị phần 368 = selfShare của liên danh (CON-02): có liên danh thì cộng phần các thành viên là pháp nhân 368; không thì cả hợp đồng nếu
//   bên nhận là pháp nhân 368.
// - Năm khởi công = năm của mốc KHOI_CONG (ngày thực tế, không có thì ngày theo hợp đồng); không có mốc thì ngày hiệu lực, rồi ngày ký hợp đồng.
// - Năm hoàn thành = năm của biên bản nghiệm thu HOAN_THANH đã ký, kết luận đạt / đạt có điều kiện, không bị phiên bản mới đã ký thay thế,
//   lấy ngày muộn nhất. Có biên bản như vậy thì tình trạng HOAN_THANH, không thì DANG_THI_CONG.
// - Vai trò của 368 (gợi ý, người lập sửa được): có liên danh → THANH_VIEN_LIEN_DANH; bên giao là chủ đầu tư của dự án (hoặc dự án chưa ghi chủ
//   đầu tư) → THAU_CHINH; còn lại → THAU_PHU.
// Kho năng lực là danh mục toàn công ty nên đọc thẳng (không qua lớp lọc phạm vi dự án), chỉ lấy các trường cần cho hồ sơ năng lực.
import { countsAsAccepted, type AcceptanceConclusion, type AcceptanceStatus, type AcceptanceType } from '../acceptance/acceptance-calc.js';
import { pickEffectiveVersion, today } from '../contracts/versioning.js';
import { selfShare, type JvMemberLike } from '../jv/joint-venture.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { CapabilityConfig } from './capability-calc.js';

export interface CompletionRecordLike {
  id: string;
  type: AcceptanceType;
  status: AcceptanceStatus;
  conclusion: AcceptanceConclusion | null;
  date: Date;
  previousVersionId: string | null;
  cancelledAt: Date | null;
}

export interface ContractFactsInput {
  /** Giá trị hợp đồng hiện hành (phiên bản hiệu lực hôm nay, hoặc giá ban đầu). */
  contractValue: bigint;
  members: readonly JvMemberLike[];
  partyBIsInternal: boolean;
  partyAId: string;
  projectInvestorId: string | null;
  signedDate: Date;
  effectiveDate: Date | null;
  /** Mốc KHOI_CONG của hợp đồng (M11-3), nếu có. */
  startMilestone: { baseDate: Date; actualDate: Date | null } | null;
  records: readonly CompletionRecordLike[];
}

export interface ReferenceFacts {
  giaTriHopDong: bigint;
  giaTriPhan368: bigint;
  namKhoiCong: number;
  namHoanThanh: number | null;
  tinhTrang: 'DANG_THI_CONG' | 'HOAN_THANH';
  vaiTro: 'THAU_CHINH' | 'THANH_VIEN_LIEN_DANH' | 'THAU_PHU';
  /** Ngày của biên bản nghiệm thu hoàn thành làm căn cứ (null nếu chưa có). */
  ngayNghiemThuHoanThanh: Date | null;
  bienBanHoanThanhId: string | null;
}

/** Biên bản nghiệm thu hoàn thành có hiệu lực: đã ký, đạt / đạt có điều kiện, chưa hủy, không bị phiên bản mới đã ký thay thế. */
export function effectiveCompletionRecords<T extends CompletionRecordLike>(records: readonly T[]): T[] {
  const superseded = new Set(records.filter((r) => r.status === 'DA_KY' && r.previousVersionId).map((r) => r.previousVersionId!));
  return records.filter((r) => r.type === 'HOAN_THANH' && !r.cancelledAt && !superseded.has(r.id) && countsAsAccepted(r));
}

/** Hàm thuần: số liệu công trình đã làm suy ra từ hợp đồng nhận thầu (M1) và nghiệm thu hoàn thành (M3). */
export function deriveReferenceFacts(input: ContractFactsInput): ReferenceFacts {
  const done = effectiveCompletionRecords(input.records).sort((a, b) => b.date.getTime() - a.date.getTime())[0] ?? null;
  const start = input.startMilestone ? (input.startMilestone.actualDate ?? input.startMilestone.baseDate) : (input.effectiveDate ?? input.signedDate);
  const vaiTro = input.members.length > 0 ? 'THANH_VIEN_LIEN_DANH' : input.projectInvestorId === null || input.partyAId === input.projectInvestorId ? 'THAU_CHINH' : 'THAU_PHU';
  return {
    giaTriHopDong: input.contractValue,
    giaTriPhan368: selfShare(input.contractValue, input.members, input.partyBIsInternal),
    namKhoiCong: start.getUTCFullYear(),
    namHoanThanh: done ? done.date.getUTCFullYear() : null,
    tinhTrang: done ? 'HOAN_THANH' : 'DANG_THI_CONG',
    vaiTro,
    ngayNghiemThuHoanThanh: done?.date ?? null,
    bienBanHoanThanhId: done?.id ?? null,
  };
}

/** Loại công trình của dự án (chữ tự do ở M1) khớp với cấu hình `nangLuc.loaiCongTrinh` theo mã hoặc tên (không phân biệt hoa thường). */
export function matchWorkType(projectWorkType: string | null, config: CapabilityConfig): string | null {
  const key = projectWorkType?.trim().toLocaleLowerCase('vi');
  if (!key) return null;
  return config.loaiCongTrinh.find((t) => t.ma.toLocaleLowerCase('vi') === key || t.ten.toLocaleLowerCase('vi') === key)?.ma ?? null;
}

export interface ContractContext {
  id: string;
  number: string;
  title: string | null;
  projectId: string;
  project: { id: string; code: string; name: string; location: string | null; workType: string | null; workGrade: string | null; investorId: string | null; investorName: string | null };
  facts: ReferenceFacts;
}

/** Đọc số liệu của các hợp đồng nhận thầu (theo id; bỏ hợp đồng không phải NHAN_THAU). */
export async function loadContractContexts(prisma: PrismaService, contractIds: readonly string[]): Promise<Map<string, ContractContext>> {
  const map = new Map<string, ContractContext>();
  if (!contractIds.length) return map;
  const contracts = await prisma.contract.findMany({
    where: { id: { in: [...contractIds] }, direction: 'NHAN_THAU' },
    select: {
      id: true,
      number: true,
      title: true,
      projectId: true,
      value: true,
      partyAId: true,
      signedDate: true,
      effectiveDate: true,
      partyB: { select: { isInternal: true } },
      project: { select: { id: true, code: true, name: true, location: true, workType: true, workGrade: true, investorId: true, investor: { select: { name: true } } } },
      versions: { select: { id: true, seq: true, status: true, effectiveDate: true, value: true } },
      jvMembers: { select: { id: true, role: true, value: true, partner: { select: { isInternal: true } } } },
    },
  });
  const ids = contracts.map((c) => c.id);
  const [milestones, records] = await Promise.all([
    prisma.contractMilestone.findMany({ where: { contractId: { in: ids }, kind: 'KHOI_CONG' }, select: { contractId: true, baseDate: true, actualDate: true, sortOrder: true }, orderBy: [{ sortOrder: 'asc' }, { baseDate: 'asc' }] }),
    prisma.acceptanceRecord.findMany({ where: { contractId: { in: ids }, type: 'HOAN_THANH' }, select: { id: true, contractId: true, type: true, status: true, conclusion: true, date: true, previousVersionId: true, cancelledAt: true } }),
  ]);
  const at = today();
  for (const c of contracts) {
    const ms = milestones.find((m) => m.contractId === c.id) ?? null;
    const facts = deriveReferenceFacts({
      contractValue: pickEffectiveVersion(c.versions, at)?.value ?? c.value,
      members: c.jvMembers.map((m) => ({ id: m.id, role: m.role, value: m.value, isInternal: m.partner.isInternal })),
      partyBIsInternal: c.partyB.isInternal,
      partyAId: c.partyAId,
      projectInvestorId: c.project.investorId,
      signedDate: c.signedDate,
      effectiveDate: c.effectiveDate,
      startMilestone: ms ? { baseDate: ms.baseDate, actualDate: ms.actualDate } : null,
      records: records.filter((r) => r.contractId === c.id),
    });
    const { investor, ...project } = c.project;
    map.set(c.id, { id: c.id, number: c.number, title: c.title, projectId: c.projectId, project: { ...project, investorName: investor?.name ?? null }, facts });
  }
  return map;
}
