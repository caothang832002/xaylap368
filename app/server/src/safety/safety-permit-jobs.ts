// M23-3b (docs/56 mục 4.3): phần chạy nền của giấy phép làm việc.
// - DA_CAP quá giờ hiệu lực (kể cả giờ gia hạn) mà chưa đóng → HET_HAN; tiến trình chạy mỗi 15 phút, và chạy khi đọc danh sách.
// - Lệnh dừng thi công MỚI phủ hạng mục của giấy phép đang DA_CAP → TAM_DUNG kèm lý do (PL-08). Lệnh đang hiệu lực lúc cấp đã được
//   cảnh báo đỏ khi cấp và ghi vào `handledStopOrderIds`, nên không làm tạm dừng lại; mở lại sau tạm dừng cũng không bị tạm dừng lại
//   bởi chính lệnh đó. Gọi ngay khi lập lệnh dừng (src/diary/stop-orders.controller.ts, diary.controller.ts) và trong tiến trình nền.
// - Tạm dừng khi có sự cố gắn giấy phép: chỗ nối cho M23-5 (gọi `pausePermit` với lý do sự cố).
// Các hàm nhận PrismaService (không lọc phạm vi — chạy nền) hoặc giao dịch đang mở của nơi gọi (đã kiểm quyền dự án).
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { writeAudit } from '../common/audit.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { effectiveEnd, stopOrderCovers } from './safety-permit-calc.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export const PERMIT_JOB_INTERVAL_MS = 15 * 60_000;

/** Chuyển giấy phép DA_CAP quá giờ hiệu lực sang HET_HAN. `projectId` trống = mọi dự án (tiến trình nền). Trả các giấy phép vừa hết hạn. */
export async function expirePermits(db: Db, now: Date, projectId?: string): Promise<{ id: string; projectId: string; number: string }[]> {
  const candidates: { id: string; projectId: string; number: string; validTo: Date; extensions: { newTo: Date }[] }[] = await db.workPermit.findMany({
    where: { status: 'DA_CAP', ...(projectId ? { projectId } : {}), validTo: { lt: now } },
    select: { id: true, projectId: true, number: true, validTo: true, extensions: { select: { newTo: true } } },
  });
  const expired = candidates.filter((p) => effectiveEnd(p.validTo, p.extensions) < now);
  for (const p of expired) {
    const r = await db.workPermit.updateMany({ where: { id: p.id, status: 'DA_CAP' }, data: { status: 'HET_HAN', expiredAt: now } });
    if (r.count) await writeAudit(db, { entityType: 'WorkPermit', entityId: p.id, action: 'HET_HAN', projectId: p.projectId, userId: null, before: { trangThai: 'DA_CAP' }, after: { trangThai: 'HET_HAN' } });
  }
  return expired.map(({ id, projectId: pid, number }) => ({ id, projectId: pid, number }));
}

/** Tạm dừng một giấy phép DA_CAP (lệnh dừng, sự cố, người cấp tạm dừng tay). */
export async function pausePermit(db: Db, permit: { id: string; projectId: string }, reason: string, userId: string | null, extra: { handledStopOrderIds?: string[] } = {}): Promise<boolean> {
  const r = await db.workPermit.updateMany({
    where: { id: permit.id, status: 'DA_CAP' },
    data: { status: 'TAM_DUNG', pauseReason: reason, pausedAt: new Date(), pausedById: userId, ...(extra.handledStopOrderIds ? { handledStopOrderIds: extra.handledStopOrderIds } : {}) },
  });
  if (r.count) await writeAudit(db, { entityType: 'WorkPermit', entityId: permit.id, action: 'TAM_DUNG', projectId: permit.projectId, userId, before: { trangThai: 'DA_CAP' }, after: { trangThai: 'TAM_DUNG', lyDo: reason } });
  return r.count > 0;
}

/** Lệnh dừng mới phủ hạng mục → tạm dừng giấy phép DA_CAP của dự án (PL-08). Trả số giấy phép bị tạm dừng. */
export async function pausePermitsForStopOrders(db: Db, projectId: string, userId: string | null): Promise<number> {
  const permits: { id: string; projectId: string; number: string; wbsNodeId: string | null; handledStopOrderIds: string[] }[] = await db.workPermit.findMany({
    where: { projectId, status: 'DA_CAP' },
    select: { id: true, projectId: true, number: true, wbsNodeId: true, handledStopOrderIds: true },
  });
  if (!permits.length) return 0;
  const orders: { id: string; wbsNodeId: string | null; reason: string }[] = await db.stopWorkOrder.findMany({ where: { projectId, status: 'DANG_DUNG' }, select: { id: true, wbsNodeId: true, reason: true }, orderBy: { issuedAt: 'asc' } });
  if (!orders.length) return 0;
  const nodes: { id: string; parentId: string | null }[] = await db.wbsNode.findMany({ where: { projectId }, select: { id: true, parentId: true } });
  const parentOf = new Map(nodes.map((n) => [n.id, n.parentId]));
  let paused = 0;
  for (const p of permits) {
    const fresh = orders.filter((o) => !p.handledStopOrderIds.includes(o.id) && stopOrderCovers(o, p.wbsNodeId, parentOf));
    if (!fresh.length) continue;
    const reason = `Có lệnh dừng thi công phủ hạng mục của giấy phép (PL-08): ${fresh.map((o) => o.reason).join('; ')}`;
    if (await pausePermit(db, p, reason, userId, { handledStopOrderIds: [...p.handledStopOrderIds, ...fresh.map((o) => o.id)] })) paused += 1;
  }
  return paused;
}

/** Chạy cả hai việc cho mọi dự án có giấy phép đang cấp (tiến trình nền). */
export async function runPermitJobs(prisma: PrismaService, now: Date): Promise<{ hetHan: number; tamDung: number }> {
  const expired = await expirePermits(prisma, now);
  const projects: { projectId: string }[] = await prisma.workPermit.findMany({ where: { status: 'DA_CAP' }, select: { projectId: true }, distinct: ['projectId'] });
  let tamDung = 0;
  for (const p of projects) tamDung += await pausePermitsForStopOrders(prisma, p.projectId, null);
  return { hetHan: expired.length, tamDung };
}

@Injectable()
export class SafetyPermitJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SafetyPermitJobsService.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    // Không chạy hẹn giờ khi kiểm thử; kiểm thử gọi hàm trực tiếp.
    if (process.env.VITEST || process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void runPermitJobs(this.prisma, new Date()).catch((e) => this.logger.error(`Giấy phép làm việc (hết hạn, tạm dừng) lỗi: ${String(e)}`)), PERMIT_JOB_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
