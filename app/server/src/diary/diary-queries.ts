// M2-2 (docs/41): truy vấn dùng chung của nhật ký — mẫu của dự án, lũy kế theo nhật ký đã xác nhận, cảnh báo.
// Mọi truy vấn nhận client đã gắn lớp lọc phạm vi dự án.
import { effectiveVersionAt } from '../contracts/versioning.js';
import { parseQuantity } from '../money/money.js';
import type { ScopedPrisma } from '../prisma/prisma.service.js';
import { holdWarningsForDiary } from '../quality/quality-config.js';
import { DEFAULT_REQUIRED_FIELDS } from './diary-template.js';
import { DEFAULT_CONFIRM_ROLES, overContractWarnings, stoppedNodes, type ConfirmRole, type LineQuantity } from './diary-progress.js';

export const DIARY_DETAIL = {
  workLines: { orderBy: { sortOrder: 'asc' } },
  resources: { orderBy: [{ kind: 'asc' }, { sortOrder: 'asc' }] as ({ kind: 'asc' } | { sortOrder: 'asc' })[] }, // nhân lực trước, thiết bị sau (hai nhóm cùng đánh số từ 0)
  materials: { orderBy: { sortOrder: 'asc' } },
  incidents: { orderBy: { sortOrder: 'asc' } },
  confirmations: { orderBy: { at: 'asc' } },
} as const;

const scaled = (quantity: { toFixed(digits: number): string }) => parseQuantity(quantity.toFixed(4)) ?? 0n;

export async function projectTemplate(scoped: ScopedPrisma, projectId: string): Promise<{ requiredFields: readonly string[]; confirmRoles: readonly ConfirmRole[] }> {
  const template = await scoped.siteDiaryTemplate.findUnique({ where: { projectId } });
  return {
    requiredFields: template?.requiredFields ?? DEFAULT_REQUIRED_FIELDS,
    confirmRoles: template?.requiredConfirmRoles.length ? template.requiredConfirmRoles : DEFAULT_CONFIRM_ROLES,
  };
}

/** Khối lượng hợp đồng theo dòng BOQ của phiên bản hiệu lực tại ngày `at` (không lấy đơn giá). */
export async function contractQuantities(scoped: ScopedPrisma, contractId: string, at: Date) {
  const version = await effectiveVersionAt(scoped, contractId, at);
  if (!version) return { version: null, lines: [] };
  const lines = await scoped.boqLine.findMany({
    where: { versionId: version.id },
    select: { lineKey: true, code: true, description: true, unit: true, quantity: true },
    orderBy: { sortOrder: 'asc' },
  });
  return { version, lines: lines.map((l) => ({ lineKey: l.lineKey, code: l.code, description: l.description, unit: l.unit, quantity: scaled(l.quantity) })) };
}

/**
 * Khối lượng theo dòng BOQ từ các nhật ký ĐÃ XÁC NHẬN của hợp đồng đến hết ngày `at`.
 * Nhật ký đã có bản đính chính được xác nhận thì không tính nữa (bản đính chính thay cho nó).
 */
export async function confirmedQuantities(scoped: ScopedPrisma, contractId: string, at: Date, excludeDiaryIds: readonly string[] = []): Promise<LineQuantity[]> {
  return (await confirmedWorkLines(scoped, contractId, at, excludeDiaryIds)).map((l) => ({ lineKey: l.lineKey, quantity: l.quantity }));
}

/**
 * Cùng quy tắc "nhật ký đã xác nhận" như trên, nhưng giữ từng dòng kèm hạng mục và ngày nhật ký — M12-3 (docs/48 mục 4.2) dùng
 * để tính % thực tế của tiến độ, không viết quy tắc tính khối lượng thứ hai.
 */
export async function confirmedWorkLines(scoped: ScopedPrisma, contractId: string, at: Date, excludeDiaryIds: readonly string[] = []): Promise<(LineQuantity & { wbsNodeId: string | null; date: Date })[]> {
  const superseded = await scoped.siteDiary.findMany({ where: { contractId, status: 'DA_XAC_NHAN', correctsDiaryId: { not: null } }, select: { correctsDiaryId: true } });
  const skip = [...excludeDiaryIds, ...superseded.map((d) => d.correctsDiaryId!)];
  const lines = await scoped.siteDiaryWorkLine.findMany({
    where: { boqLineKey: { not: null }, quantity: { not: null }, diary: { contractId, status: 'DA_XAC_NHAN', date: { lte: at }, id: { notIn: skip } } },
    select: { boqLineKey: true, quantity: true, wbsNodeId: true, diary: { select: { date: true } } },
  });
  return lines.map((l) => ({ lineKey: l.boqLineKey!, quantity: scaled(l.quantity!), wbsNodeId: l.wbsNodeId, date: l.diary.date }));
}

/**
 * GL-8g: như `confirmedWorkLines` cho nhiều hợp đồng một lần (nhật ký đính chính chỉ loại bản bị đính chính của CÙNG hợp đồng,
 * đúng như khi đọc từng hợp đồng).
 */
export async function confirmedWorkLinesMany(scoped: ScopedPrisma, contractIds: readonly string[], at: Date): Promise<Map<string, (LineQuantity & { wbsNodeId: string | null; date: Date })[]>> {
  const ids = [...new Set(contractIds)];
  const out = new Map<string, (LineQuantity & { wbsNodeId: string | null; date: Date })[]>(ids.map((id) => [id, []]));
  if (!ids.length) return out;
  const superseded = await scoped.siteDiary.findMany({ where: { contractId: { in: ids }, status: 'DA_XAC_NHAN', correctsDiaryId: { not: null } }, select: { contractId: true, correctsDiaryId: true } });
  const skip = new Set(superseded.map((d) => `${d.contractId}|${d.correctsDiaryId}`));
  const lines = await scoped.siteDiaryWorkLine.findMany({
    where: { boqLineKey: { not: null }, quantity: { not: null }, diary: { contractId: { in: ids }, status: 'DA_XAC_NHAN', date: { lte: at } } },
    select: { boqLineKey: true, quantity: true, wbsNodeId: true, diary: { select: { id: true, contractId: true, date: true } } },
  });
  for (const l of lines) {
    if (skip.has(`${l.diary.contractId}|${l.diary.id}`)) continue;
    out.get(l.diary.contractId!)!.push({ lineKey: l.boqLineKey!, quantity: scaled(l.quantity!), wbsNodeId: l.wbsNodeId, date: l.diary.date });
  }
  return out;
}

interface DiaryForWarnings {
  id: string;
  projectId: string;
  contractId: string | null;
  date: Date;
  correctsDiaryId: string | null;
  workLines: { boqLineKey: string | null; quantity: { toFixed(digits: number): string } | null; wbsNodeId: string | null; location?: string | null }[];
}

/**
 * Cảnh báo của một nhật ký (không chặn lưu, không chặn gửi):
 * - lũy kế vượt khối lượng hợp đồng của phiên bản hiệu lực tại ngày nhật ký (có thể là phát sinh);
 * - PL-08: có công việc ở hạng mục đang có lệnh dừng thi công;
 * - M31-3b, PL-77 (CANH_BAO): khối lượng của bước sau một điểm dừng chưa được tư vấn giám sát chấp thuận ở cùng vị trí.
 */
export async function diaryWarnings(scoped: ScopedPrisma, diary: DiaryForWarnings): Promise<string[]> {
  const warnings: string[] = [];
  const mine = diary.workLines.filter((l) => l.boqLineKey && l.quantity).map((l) => ({ lineKey: l.boqLineKey!, quantity: scaled(l.quantity!) }));
  if (diary.contractId && mine.length) {
    const contract = await contractQuantities(scoped, diary.contractId, diary.date);
    const exclude = [diary.id, ...(diary.correctsDiaryId ? [diary.correctsDiaryId] : [])];
    const before = await confirmedQuantities(scoped, diary.contractId, diary.date, exclude);
    warnings.push(...overContractWarnings(contract.lines, before, mine));
  }
  const wbsIds = [...new Set(diary.workLines.map((l) => l.wbsNodeId).filter((v): v is string => Boolean(v)))];
  if (wbsIds.length) {
    const stopped = await stoppedWbs(scoped, diary.projectId);
    const names = stopped.nodes.filter((n) => wbsIds.includes(n.id) && stopped.byNode.has(n.id)).map((n) => n.name);
    if (names.length) warnings.push(`Hạng mục đang có lệnh dừng thi công (PL-08): ${names.join(', ')}.`);
  }
  const boqKeys = [...new Set(diary.workLines.filter((l) => l.boqLineKey && l.quantity && l.location?.trim()).map((l) => l.boqLineKey!))];
  if (boqKeys.length) {
    const steps = await scoped.qualityPlanItem.findMany({
      where: { projectId: diary.projectId, boqLineKey: { in: boqKeys }, plan: { status: { not: 'NHAP' } } },
      select: { planId: true, wbsNodeId: true },
    });
    if (steps.length) {
      const items = await scoped.qualityPlanItem.findMany({
        where: { projectId: diary.projectId, planId: { in: [...new Set(steps.map((x) => x.planId))] } },
        select: { id: true, planId: true, wbsNodeId: true, boqLineKey: true, sortOrder: true, pointType: true, content: true },
      });
      const holdIds = items.filter((x) => x.pointType === 'DIEM_DUNG').map((x) => x.id);
      const holds = holdIds.length ? await scoped.qualityHoldRelease.findMany({ where: { planItemId: { in: holdIds } } }) : [];
      warnings.push(
        ...holdWarningsForDiary(
          diary.workLines.map((l) => ({ boqLineKey: l.boqLineKey, wbsNodeId: l.wbsNodeId, location: l.location ?? null, hasQuantity: Boolean(l.quantity && scaled(l.quantity) > 0n) })),
          items,
          holds,
        ),
      );
    }
  }
  return warnings;
}

/** PL-08: các hạng mục của dự án và lệnh dừng đang áp cho từng hạng mục. */
export async function stoppedWbs(scoped: ScopedPrisma, projectId: string) {
  const nodes = await scoped.wbsNode.findMany({ where: { projectId }, select: { id: true, parentId: true, code: true, name: true }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });
  const orders = await scoped.stopWorkOrder.findMany({ where: { projectId, status: 'DANG_DUNG' }, orderBy: { issuedAt: 'asc' } });
  return { nodes, orders, byNode: stoppedNodes(nodes, orders) };
}
