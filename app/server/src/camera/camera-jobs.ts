// M24-2 (docs/57 mục 4.6, 4.7; kiểm thử số 13, 14): hai tiến trình định kỳ — mất nhịp / mất tín hiệu và thời hạn lưu ảnh.
// Chạy theo giờ trong tiến trình máy chủ (CameraJobsService) hoặc theo yêu cầu của quản trị camera (POST /camera/tien-trinh).
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Controller, ForbiddenException, Injectable, Logger, OnModuleDestroy, OnModuleInit, Post } from '@nestjs/common';
import { uploadDir } from '../attachments/attachments.controller.js';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { aggregatePending } from './camera-aggregate.js';
import { cameraConfig, type CameraConfig } from './camera-config.js';
import { clockMinutes, reconcileDay, reconcileRecent } from './camera-reconcile.js';
import { observationStatusByEvent, transferSafetyEvents } from './camera-safety.js';

const VN_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;
const SAFETY_KINDS = ['KHONG_MU', 'KHONG_AO_PHAN_QUANG', 'VAO_VUNG_CAM', 'NGUOI_NGOAI_GIO'] as const;

function minutesOfClock(clock: string): number {
  const [h, m] = clock.split(':').map(Number);
  return h! * 60 + m!;
}

/** Số phút làm việc (theo giờ Việt Nam, giờ làm việc cấu hình) nằm trong khoảng [from, to]. Tối đa xét 14 ngày. */
export function workingMinutesBetween(from: Date, to: Date, hours: { tu: string; den: string }): number {
  if (to.getTime() <= from.getTime()) return 0;
  const start = Math.max(from.getTime(), to.getTime() - 14 * DAY_MS);
  let total = 0;
  const firstDay = Math.floor((start + VN_OFFSET_MS) / DAY_MS);
  const lastDay = Math.floor((to.getTime() + VN_OFFSET_MS) / DAY_MS);
  for (let day = firstDay; day <= lastDay; day += 1) {
    const dayStart = day * DAY_MS - VN_OFFSET_MS;
    const winFrom = dayStart + minutesOfClock(hours.tu) * 60_000;
    const winTo = dayStart + minutesOfClock(hours.den) * 60_000;
    const overlap = Math.min(winTo, to.getTime()) - Math.max(winFrom, start);
    if (overlap > 0) total += overlap / 60_000;
  }
  return total;
}

export function inWorkingHours(at: Date, hours: { tu: string; den: string }): boolean {
  const minute = Math.floor(((at.getTime() + VN_OFFSET_MS) % DAY_MS) / 60_000);
  return minute >= minutesOfClock(hours.tu) && minute < minutesOfClock(hours.den);
}

export interface SignalCheckResult {
  mayMatKetNoi: number;
  cameraMatTinHieu: number;
}

/** Mục 4.6: không có nhịp quá ngưỡng → máy MAT_KET_NOI; camera không có sự kiện, ảnh, nhịp quá ngưỡng trong giờ làm việc → MAT_TIN_HIEU. */
export async function checkCameraSignals(prisma: PrismaService, now: Date, config?: CameraConfig): Promise<SignalCheckResult> {
  const cfg = config ?? (await cameraConfig(prisma));
  const result: SignalCheckResult = { mayMatKetNoi: 0, cameraMatTinHieu: 0 };
  const analyzers = await prisma.cameraAnalyzer.findMany({ where: { status: 'HOAT_DONG', lastHeartbeatAt: { not: null } } });
  for (const analyzer of analyzers) {
    if (now.getTime() - analyzer.lastHeartbeatAt!.getTime() > cfg.matNhipPhut * 60_000) {
      await prisma.cameraAnalyzer.update({ where: { id: analyzer.id }, data: { status: 'MAT_KET_NOI' } });
      await prisma.cameraSignalLog.create({
        data: { subjectType: 'MAY_PHAN_TICH', subjectId: analyzer.id, fromStatus: 'HOAT_DONG', toStatus: 'MAT_KET_NOI', reminder: true, note: `Không có nhịp quá ${cfg.matNhipPhut} phút`, at: now },
      });
      result.mayMatKetNoi += 1;
    }
  }
  const cameras = await prisma.camera.findMany({ where: { status: 'HOAT_DONG', lastSignalAt: { not: null }, analyzer: { status: 'HOAT_DONG' } } });
  for (const camera of cameras) {
    const missed = workingMinutesBetween(camera.lastSignalAt!, now, cfg.gioLamViec);
    if (inWorkingHours(now, cfg.gioLamViec) && missed > cfg.matTinHieuGio * 60) {
      await prisma.camera.update({ where: { id: camera.id }, data: { status: 'MAT_TIN_HIEU' } });
      await prisma.cameraSignalLog.create({
        data: { subjectType: 'CAMERA', subjectId: camera.id, fromStatus: 'HOAT_DONG', toStatus: 'MAT_TIN_HIEU', reminder: true, note: `Không có sự kiện, ảnh hay nhịp quá ${cfg.matTinHieuGio} giờ làm việc`, at: now },
      });
      result.cameraMatTinHieu += 1;
    }
  }
  return result;
}

export interface RetentionResult {
  anhDaXoa: number;
  tepDaXoa: number;
  suKienDaXoa: number;
}

/**
 * Mục 4.7: xóa ảnh minh chứng cảnh báo an toàn chưa xác nhận hoặc báo sai (sau `anhCanhBaoChuaXacNhanNgay` ngày), ảnh tiến độ
 * (sau `anhTienDoThang` tháng) và sự kiện thô đã tổng hợp quá `suKienThoNgay` ngày.
 * M24-5: ảnh của nhóm cảnh báo (sự kiện đầu và sự kiện đã gộp vào nó) mà quan sát M23 đã XÁC NHẬN thì giữ (thời hạn theo bản ghi được tạo,
 * M8); quan sát còn chờ hoặc báo sai thì hết hạn như cảnh báo chưa xác nhận. Nhóm đã chuyển trước khi có M24-5 (không có quan sát) thì giữ.
 * Ảnh đã khóa chứng cứ không bao giờ bị xóa ở đây.
 * Ảnh còn được bản ghi khác dùng chung tệp (nhật ký đã chọn ảnh) thì xóa bản ghi camera nhưng GIỮ tệp. Sự kiện còn lại với cờ photosExpired.
 */
export async function applyCameraRetention(prisma: PrismaService, now: Date, config?: CameraConfig): Promise<RetentionResult> {
  const cfg = config ?? (await cameraConfig(prisma));
  const result: RetentionResult = { anhDaXoa: 0, tepDaXoa: 0, suKienDaXoa: 0 };
  const safetyBefore = new Date(now.getTime() - cfg.thoiHanLuu.anhCanhBaoChuaXacNhanNgay * DAY_MS);
  const progressBefore = new Date(now.getTime());
  progressBefore.setUTCMonth(progressBefore.getUTCMonth() - cfg.thoiHanLuu.anhTienDoThang);
  const candidates = await prisma.cameraEvent.findMany({
    where: {
      photosExpired: false,
      OR: [
        { kind: { in: [...SAFETY_KINDS] }, startedAt: { lt: safetyBefore } },
        { kind: 'ANH_TIEN_DO', startedAt: { lt: progressBefore } },
      ],
    },
    select: { id: true, kind: true, status: true, mergedIntoId: true },
  });
  // Nhóm cảnh báo: sự kiện tự nó hoặc sự kiện đầu nó đã gộp vào đã chuyển M23 và quan sát chưa bị báo sai / chưa còn chờ thì giữ.
  const groupIds = [...new Set(candidates.filter((e) => e.kind !== 'ANH_TIEN_DO').flatMap((e) => (e.mergedIntoId ? [e.id, e.mergedIntoId] : [e.id])))];
  const groupRows = groupIds.length ? await prisma.cameraEvent.findMany({ where: { id: { in: groupIds } }, select: { id: true, status: true } }) : [];
  const statusOf = new Map(groupRows.map((p) => [p.id, p.status as string]));
  const observed = await observationStatusByEvent(prisma, groupIds);
  const kept = (id: string) => {
    if (statusOf.get(id) !== 'DA_CHUYEN_M23') return false;
    const o = observed.get(id);
    return o === undefined || o === 'XAC_NHAN';
  };
  const keep = (e: { id: string; mergedIntoId: string | null }) => kept(e.id) || (e.mergedIntoId !== null && kept(e.mergedIntoId));
  const expired = candidates.filter((e) => e.kind === 'ANH_TIEN_DO' || !keep(e));
  for (const event of expired) {
    const photos = await prisma.attachment.findMany({ where: { entityType: 'CameraEvent', entityId: event.id } });
    let locked = 0;
    for (const photo of photos) {
      if (photo.evidenceLocked) {
        locked += 1;
        continue;
      }
      const shared = await prisma.attachment.count({ where: { storageKey: photo.storageKey, id: { not: photo.id } } });
      await prisma.safetyObservation.updateMany({ where: { photoAttachmentId: photo.id }, data: { photoAttachmentId: null } });
      await prisma.attachment.delete({ where: { id: photo.id } });
      result.anhDaXoa += 1;
      if (shared === 0) {
        await rm(join(uploadDir(), photo.storageKey), { force: true });
        result.tepDaXoa += 1;
      }
    }
    if (locked === 0) await prisma.cameraEvent.update({ where: { id: event.id }, data: { photosExpired: true } });
  }
  const rawBefore = new Date(now.getTime() - cfg.thoiHanLuu.suKienThoNgay * DAY_MS);
  const gone = await prisma.cameraEvent.deleteMany({ where: { startedAt: { lt: rawBefore }, status: { in: ['DA_TONG_HOP', 'BO_QUA'] } } });
  result.suKienDaXoa = gone.count;
  await prisma.cameraIngestRejection.deleteMany({ where: { at: { lt: rawBefore } } });
  return result;
}

@Injectable()
export class CameraJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CameraJobsService.name);
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    // Không chạy hẹn giờ khi kiểm thử; kiểm thử gọi hàm trực tiếp.
    if (process.env.VITEST || process.env.NODE_ENV === 'test') return;
    this.timers.push(
      setInterval(() => void checkCameraSignals(this.prisma, new Date()).catch((e) => this.logger.error(`Kiểm tín hiệu camera lỗi: ${String(e)}`)), 60_000),
      // M24-5 (mục 4.5): mỗi phút chuyển cảnh báo an toàn đã tổng hợp sang M23 và gửi thông báo ngay (người ngoài giờ, vùng cấm).
      setInterval(() => void this.runTransfer().catch((e) => this.logger.error(`Chuyển cảnh báo an toàn camera lỗi: ${String(e)}`)), 60_000),
      setInterval(() => void applyCameraRetention(this.prisma, new Date()).catch((e) => this.logger.error(`Xóa ảnh hết hạn lưu lỗi: ${String(e)}`)), 6 * 3_600_000),
      // M24-4 (mục 4.4): đối chiếu chạy lúc `gioChayDoiChieu` (21:00) hằng ngày cho ngày đó; mỗi 6 giờ tính lại các ngày gần nhất
      // (sự kiện trễ, chứng từ nguồn đổi trong `doiChieuTinhLaiNgay` ngày).
      setInterval(() => void this.runDailyReconcile().catch((e) => this.logger.error(`Đối chiếu camera lỗi: ${String(e)}`)), 5 * 60_000),
      setInterval(() => void reconcileRecent(this.prisma, new Date()).catch((e) => this.logger.error(`Tính lại đối chiếu camera lỗi: ${String(e)}`)), 6 * 3_600_000),
    );
    for (const t of this.timers) t.unref();
  }

  private lastReconcileDay = '';

  private async runTransfer(): Promise<void> {
    await transferSafetyEvents(this.prisma, await cameraConfig(this.prisma), new Date());
  }

  /** Gọi mỗi 5 phút: tới giờ chạy đối chiếu mà hôm nay chưa chạy thì chạy cho ngày hôm nay (giờ Việt Nam). */
  private async runDailyReconcile(): Promise<void> {
    const now = new Date();
    const cfg = await cameraConfig(this.prisma);
    const local = new Date(now.getTime() + 7 * 3_600_000);
    const today = local.toISOString().slice(0, 10);
    const minute = local.getUTCHours() * 60 + local.getUTCMinutes();
    if (this.lastReconcileDay === today || minute < clockMinutes(cfg.gioChayDoiChieu)) return;
    this.lastReconcileDay = today;
    await reconcileDay(this.prisma, new Date(`${today}T00:00:00.000Z`), cfg, now);
  }

  onModuleDestroy(): void {
    for (const t of this.timers) clearInterval(t);
  }
}

@Controller('camera/tien-trinh')
export class CameraJobsController {
  constructor(private readonly prisma: PrismaService) {}

  /** Chạy ngay các tiến trình (người cấu hình camera): tín hiệu, thời hạn lưu, tổng hợp nốt sự kiện còn mới. */
  @Post()
  async run(@CurrentUser() me: UserContext) {
    if (!can(me, 'CAMERA_CAU_HINH', null)) throw new ForbiddenException('Chỉ người cấu hình camera chạy được tiến trình này.');
    const now = new Date();
    const tinHieu = await checkCameraSignals(this.prisma, now);
    const luuTru = await applyCameraRetention(this.prisma, now);
    const tongHop = await aggregatePending(this.prisma, await cameraConfig(this.prisma));
    const doiChieu = await reconcileRecent(this.prisma, now);
    // Chuyển cảnh báo an toàn sang M23 (M24-5) chạy riêng mỗi phút ở CameraJobsService, không chạy ở đây.
    return { tinHieu, luuTru, tongHop, doiChieu: { soDong: doiChieu.reduce((a, r) => a + r.soDong, 0) } };
  }
}
