// M11-3 (docs/47 mục 3, 4.7; PL-27): truy vấn dùng chung của mốc hợp đồng (controller mốc, nhắc hạn, lập hợp đồng). Không phụ thuộc controller nào.
import type { ScopedPrisma } from '../prisma/prisma.service.js';
import { addDays, EXTENSION_EFFECTIVE_STATUSES, milestoneDateAt, milestoneDelayDays } from './changes-calc.js';

type Db = Pick<ScopedPrisma, 'contractMilestone' | 'contractChangeTimeLine'>;

/** Tạo sẵn mốc hoàn thành cho hợp đồng có thời hạn thực hiện mà chưa có mốc nào. Trả về true nếu vừa tạo. */
export async function ensureDefaultMilestone(db: Pick<ScopedPrisma, 'contractMilestone'>, contract: { id: string; projectId: string; durationDays: number | null; effectiveDate: Date | null; signedDate: Date }, userId: string | null): Promise<boolean> {
  if (contract.durationDays === null || (await db.contractMilestone.count({ where: { contractId: contract.id } })) > 0) return false;
  await db.contractMilestone.create({ data: { projectId: contract.projectId, contractId: contract.id, code: 'HT', name: 'Hoàn thành hợp đồng', kind: 'HOAN_THANH', baseDate: addDays(contract.effectiveDate ?? contract.signedDate, contract.durationDays), sortOrder: 100, createdById: userId } });
  return true;
}

/** Các mốc của hợp đồng kèm ngày hiện hành tại ngày `at`, số ngày đã gia hạn, số ngày chậm và từng lần gia hạn đã chấp thuận. */
export async function milestoneRows(db: Db, where: { contractId?: string; projectId?: { in: string[] } }, at: Date) {
  const milestones = await db.contractMilestone.findMany({ where, orderBy: [{ sortOrder: 'asc' }, { baseDate: 'asc' }] });
  const lines = milestones.length
    ? await db.contractChangeTimeLine.findMany({
        where: { milestoneId: { in: milestones.map((m) => m.id) }, approvedDays: { not: null }, change: { status: { in: [...EXTENSION_EFFECTIVE_STATUSES] }, decisionDate: { not: null } } },
        include: { change: { select: { id: true, number: true, decisionDate: true, status: true } } },
      })
    : [];
  return milestones.map((m) => {
    const extensions = lines.filter((l) => l.milestoneId === m.id).map((l) => ({ thayDoiId: l.change.id, so: l.change.number, decisionDate: l.change.decisionDate!, days: l.approvedDays! })).sort((a, b) => a.decisionDate.getTime() - b.decisionDate.getTime());
    const current = milestoneDateAt(m.baseDate, extensions, at);
    return {
      id: m.id, projectId: m.projectId, hopDongId: m.contractId, ma: m.code, ten: m.name, loai: m.kind, thuTu: m.sortOrder, ngayGoc: m.baseDate, ngayHienHanh: current.date, soNgayDaGiaHan: current.extendedDays,
      ngayThucTe: m.actualDate, daDat: m.actualDate !== null, soNgayCham: milestoneDelayDays(current.date, m.actualDate, at),
      giaHan: extensions.map((e) => ({ thayDoiId: e.thayDoiId, so: e.so, ngayQuyetDinh: e.decisionDate, soNgay: e.days, daTinh: e.decisionDate.getTime() <= at.getTime() })),
    };
  });
}

