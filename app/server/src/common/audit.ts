// docs/40 mục 4.10: mọi thay đổi hợp đồng, phụ lục, tạm ứng, bảo lãnh lưu người sửa, thời điểm,
// giá trị trước và sau. Gọi trong cùng giao dịch với thay đổi.
import { Prisma } from '../generated/prisma/client.js';

type AuditWriter = { auditLog: { create(args: { data: Prisma.AuditLogUncheckedCreateInput }): Promise<unknown> } };

/** Đổi bản ghi sang JSON lưu được (bigint, Decimal, Date → chuỗi). */
export function toAuditJson(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  return JSON.parse(
    JSON.stringify(value, (_key, v: unknown) => {
      if (typeof v === 'bigint') return v.toString();
      if (Prisma.Decimal.isDecimal(v)) return (v as Prisma.Decimal).toString();
      return v;
    }),
  ) as Prisma.InputJsonValue;
}

export interface AuditEntry {
  entityType: string;
  entityId: string;
  action: string;
  projectId: string | null;
  userId: string | null;
  before?: unknown;
  after?: unknown;
}

export async function writeAudit(db: AuditWriter, entry: AuditEntry): Promise<void> {
  await db.auditLog.create({
    data: {
      entityType: entry.entityType,
      entityId: entry.entityId,
      action: entry.action,
      projectId: entry.projectId,
      userId: entry.userId,
      before: toAuditJson(entry.before),
      after: toAuditJson(entry.after),
    },
  });
}
