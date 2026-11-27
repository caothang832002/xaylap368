// M3 (docs/42): truy vấn dùng chung của nghiệm thu — biên bản kèm cảnh báo, lũy kế theo biên bản, cấu hình của dự án.
// Mọi truy vấn nhận client đã gắn lớp lọc phạm vi dự án. Biên bản KHÔNG chứa đơn giá.
import { NotFoundException } from '@nestjs/common';
import { zUuid } from '../common/validation.js';
import { confirmedQuantities, contractQuantities } from '../diary/diary-queries.js';
import type { LineQuantity } from '../diary/diary-progress.js';
import type { AcceptanceConclusion, AcceptanceStatus, AcceptanceType } from '../generated/prisma/enums.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import type { ScopedPrisma } from '../prisma/prisma.service.js';
import { materialWarningsForRecord } from '../completion/records-queries.js';
import { checkAcceptanceLines, countsAsAccepted } from './acceptance-calc.js';
import {
  DEFAULT_SIGN_ROLES_LEGAL_STATUS,
  missingRoles,
  requiredRolesFrom,
  SIGNATURE_LEGAL_NOTE,
  signedSnapshotOf,
  snapshotHash,
  type RequiredSignRoles,
} from './acceptance-signing.js';

export const RECORD_DETAIL = { lines: { orderBy: { sortOrder: 'asc' } }, signatures: { orderBy: { at: 'asc' } } } as const;
export const scaled = (quantity: { toFixed(digits: number): string }) => parseQuantity(quantity.toFixed(4)) ?? 0n;

export type RecordPick = (record: { status: AcceptanceStatus; conclusion: AcceptanceConclusion | null; type: AcceptanceType; previousVersionId: string | null }) => boolean;

/**
 * Khối lượng theo dòng BOQ của các biên bản của hợp đồng thỏa điều kiện `pick`, đến hết ngày `at`.
 * M3-2: biên bản đã có PHIÊN BẢN MỚI ĐƯỢC KÝ thì không tính nữa (bản mới thay cho nó); khi phiên bản mới còn làm dở thì
 * bản đã ký trước vẫn là bản có hiệu lực.
 */
export async function recordQuantities(scoped: ScopedPrisma, contractId: string, at: Date | null, pick: RecordPick, excludeRecordIds: readonly string[] = []): Promise<LineQuantity[]> {
  const records = await scoped.acceptanceRecord.findMany({
    where: { contractId },
    select: { id: true, status: true, conclusion: true, type: true, date: true, previousVersionId: true, lines: { select: { boqLineKey: true, quantity: true } } },
  });
  const skip = new Set<string>(excludeRecordIds);
  for (const r of records) if (r.status === 'DA_KY' && r.previousVersionId) skip.add(r.previousVersionId);
  return records
    .filter((r) => !skip.has(r.id) && (!at || r.date <= at) && pick(r))
    .flatMap((r) => r.lines.map((l) => ({ lineKey: l.boqLineKey, quantity: scaled(l.quantity) })));
}

export async function recordOr404(scoped: ScopedPrisma, id: string) {
  const record = zUuid.safeParse(id).success ? await scoped.acceptanceRecord.findUnique({ where: { id }, include: RECORD_DETAIL }) : null;
  if (!record) throw new NotFoundException('Không tìm thấy biên bản nghiệm thu.');
  return record;
}
export type RecordWithDetail = Awaited<ReturnType<typeof recordOr404>>;

/** Cấu hình nghiệm thu của dự án; chưa cấu hình thì dùng mặc định (PL-15, CHUA-DOI-CHIEU; "nội bộ đạt trước" tắt). */
export async function projectAcceptanceSetting(scoped: ScopedPrisma, projectId: string): Promise<{ requiredSignRoles: RequiredSignRoles; internalFirst: boolean; basis: string | null; isDefault: boolean }> {
  const saved = await scoped.acceptanceSetting.findUnique({ where: { projectId } });
  return { requiredSignRoles: requiredRolesFrom(saved?.requiredSignRoles), internalFirst: saved?.internalFirst ?? false, basis: saved?.basis ?? null, isDefault: !saved };
}

/** Cảnh báo lũy kế của một biên bản (không chặn). Bản sửa của biên bản đã ký không cộng trùng với bản trước của nó. */
export async function recordChecks(scoped: ScopedPrisma, record: { id: string; contractId: string; date: Date; previousVersionId: string | null; lines: readonly { boqLineKey: string; quantity: { toFixed(digits: number): string } }[] }) {
  const quantities = await contractQuantities(scoped, record.contractId, record.date);
  const exclude = [record.id, ...(record.previousVersionId ? [record.previousVersionId] : [])];
  const checks = checkAcceptanceLines(
    quantities.lines,
    await confirmedQuantities(scoped, record.contractId, record.date),
    await recordQuantities(scoped, record.contractId, record.date, countsAsAccepted, exclude),
    record.lines.map((l) => ({ lineKey: l.boqLineKey, quantity: scaled(l.quantity) })),
  );
  return { quantities, checks };
}

/**
 * Biên bản kèm thông tin dòng BOQ (mã, nội dung, đơn vị — không có đơn giá), cảnh báo lũy kế (không chặn), tình trạng ký
 * (vai trò bắt buộc, còn thiếu ai), liên kết phiên bản và nghiệm thu lại, kiểm tra toàn vẹn bản đã ký.
 */
export async function recordView(scoped: ScopedPrisma, record: RecordWithDetail) {
  const { quantities, checks } = await recordChecks(scoped, record);
  const checkOf = new Map(checks.map((c) => [c.lineKey, c]));
  const info = new Map(quantities.lines.map((l) => [l.lineKey, l]));
  const setting = await projectAcceptanceSetting(scoped, record.projectId);
  const required = setting.requiredSignRoles[record.type];
  const currentSignatures = record.signatures.filter((s) => s.round === record.round);
  const related = await scoped.acceptanceRecord.findMany({
    where: { OR: [{ previousVersionId: record.id }, { reacceptsId: record.id }], status: { not: 'HUY' } },
    select: { id: true, number: true, version: true, status: true, conclusion: true, previousVersionId: true, reacceptsId: true },
    orderBy: { createdAt: 'asc' },
  });
  const newerVersions = related.filter((r) => r.previousVersionId === record.id);
  const supersededBy = newerVersions.find((r) => r.status === 'DA_KY') ?? null;
  // Họ tên người lập (bảng người dùng không thuộc dự án; chỉ lấy họ tên).
  const author = await scoped.user.findUnique({ where: { id: record.authorId }, select: { fullName: true } });
  return {
    ...record,
    nguoiLap: author?.fullName ?? null,
    lines: record.lines.map((l) => ({
      ...l,
      maHieu: info.get(l.boqLineKey)?.code ?? null,
      noiDung: info.get(l.boqLineKey)?.description ?? null,
      donVi: info.get(l.boqLineKey)?.unit ?? null,
      khoiLuongHopDong: info.has(l.boqLineKey) ? formatQuantity(info.get(l.boqLineKey)!.quantity) : null,
      luyKeNghiemThu: formatQuantity(checkOf.get(l.boqLineKey)?.cumulative ?? 0n),
      vuotNhatKy: checkOf.get(l.boqLineKey)?.overDiary ?? false,
      choPhatSinh: checkOf.get(l.boqLineKey)?.pendingVariation ?? false,
    })),
    // Biên bản được tính vào lũy kế nghiệm thu khi đã ký, đạt, và chưa bị phiên bản mới đã ký thay thế.
    tinhVaoLuyKe: countsAsAccepted(record) && !supersededBy,
    // M6-2, PL-06: thêm cảnh báo về hồ sơ lô vật liệu gắn với biên bản (thiếu chứng nhận hợp quy…). Chỉ cảnh báo, không chặn ký.
    canhBao: [...checks.flatMap((c) => c.warnings), ...(await materialWarningsForRecord(scoped, record))],
    // PL-15: thành phần ký bắt buộc theo loại nghiệm thu là cấu hình của dự án.
    vaiTroKyBatBuoc: required,
    vaiTroKyMacDinh: setting.isDefault ? DEFAULT_SIGN_ROLES_LEGAL_STATUS : null,
    conThieuChuKy: record.status === 'CHO_KY' ? missingRoles(required, currentSignatures) : [],
    phienBanMoi: newerVersions.map((r) => ({ id: r.id, version: r.version, status: r.status })),
    biThayTheBoiId: supersededBy?.id ?? null,
    nghiemThuLai: related.filter((r) => r.reacceptsId === record.id).map((r) => ({ id: r.id, number: r.number, status: r.status, conclusion: r.conclusion })),
    // PL-16 (TC-PL-014): bản đã ký còn nguyên khi mã băm tính lại từ dữ liệu hiện tại khớp mã băm lúc ký.
    banDaKyNguyenVen: record.status === 'DA_KY' && record.signedHash ? snapshotHash(signedSnapshotOf(record)) === record.signedHash : null,
    ghiChuPhapLy: SIGNATURE_LEGAL_NOTE,
  };
}
