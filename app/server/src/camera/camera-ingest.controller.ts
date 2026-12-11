// M24-2 (docs/57 mục 4.1; kiểm thử số 1, 2, 3, 11): cổng NHẬN sự kiện từ máy phân tích — /api/camera-ingest/*.
// Không dùng mã đăng nhập người dùng (@Public) mà ký HMAC-SHA256 từng yêu cầu; chống phát lại; giới hạn tần suất; lô tối đa 500 sự kiện;
// lược đồ chặt; eventKey duy nhất; ảnh minh chứng kiểm định dạng thật. Phần mềm không nhận, không lưu video.
// Sau khi lưu, tổng hợp (vùng bỏ qua, độ tin cậy tối thiểu, gộp cảnh báo, đếm theo giờ, đoạn máy) do camera-aggregate.ts (việc M24-3).
import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, Controller, ForbiddenException, Get, HttpException, Logger, NotFoundException, Post, Req, UnauthorizedException } from '@nestjs/common';
import { Public } from '../auth/auth.guard.js';
import type { CameraAnalyzer } from '../generated/prisma/client.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { vnDate } from '../work/work-calendar.js';
import { aggregateEvents } from './camera-aggregate.js';
import { linkObservationPhoto, transferSafetyEvents } from './camera-safety.js';
import { applyTamperEvents } from './camera-tamper-apply.js';
import { cameraConfig, type CameraConfig } from './camera-config.js';
import { EventBatchInput, HeartbeatInput, parseEvent } from './camera-event-schema.js';
import { detectImage } from './camera-image.js';
import { buildCameraOpenApi } from './camera-openapi.js';
import type { RawBodyRequest } from './camera-raw-body.js';
import {
  HEADER_ANALYZER,
  HEADER_EVENT_KEY,
  HEADER_SIGNATURE,
  HEADER_TIMESTAMP,
  MAX_CLOCK_SKEW_MS,
  MAX_SNAPSHOT_BYTES,
  SIGNATURE_MEMORY_MS,
  signWithKeyHash,
  signaturesEqual,
} from './camera-signing.js';
import { storeFile } from '../attachments/file-store.js';

export const MAX_PHOTOS_PER_EVENT = 3;
const rateWindows = new Map<string, number[]>();

function header(req: RawBodyRequest, name: string): string | null {
  const value = req.headers[name];
  const first = Array.isArray(value) ? value[0] : value;
  return first && first.trim() ? first.trim() : null;
}

/** Ngày dương lịch theo giờ Việt Nam của một thời điểm, dạng Date (nửa đêm UTC) để so với cột @db.Date. */
function vnDay(at: Date): Date {
  return new Date(`${vnDate(at)}T00:00:00.000Z`);
}

@Controller('camera-ingest')
@Public()
export class CameraIngestController {
  private readonly logger = new Logger(CameraIngestController.name);

  constructor(private readonly prisma: PrismaService) {}

  private async reject(analyzerId: string | null, path: string, reason: string, error: HttpException): Promise<never> {
    // Nhật ký kỹ thuật: chỉ lý do và đường dẫn, không ghi thân yêu cầu, không ghi địa chỉ IP.
    await this.prisma.cameraIngestRejection.create({ data: { analyzerId, path, reason } }).catch(() => undefined);
    throw error;
  }

  /** Xác thực chữ ký, dấu thời gian, trạng thái máy, chống phát lại, giới hạn tần suất. */
  private async authenticate(req: RawBodyRequest): Promise<{ analyzer: CameraAnalyzer; config: CameraConfig; now: Date }> {
    const path = req.originalUrl.split('?')[0]!;
    const code = header(req, HEADER_ANALYZER);
    const timestamp = header(req, HEADER_TIMESTAMP);
    const signature = header(req, HEADER_SIGNATURE);
    if (!code || !timestamp || !signature) {
      return this.reject(null, path, 'THIEU_TIEU_DE', new UnauthorizedException('Thiếu tiêu đề xác thực của máy phân tích.'));
    }
    const analyzer = await this.prisma.cameraAnalyzer.findUnique({ where: { code } });
    if (!analyzer) return this.reject(null, path, 'MAY_KHONG_TON_TAI', new UnauthorizedException('Không xác thực được yêu cầu.'));
    const now = new Date();
    const ts = /^\d{10,16}$/.test(timestamp) ? Number(timestamp) : Number.NaN;
    if (!Number.isFinite(ts) || Math.abs(now.getTime() - ts) > MAX_CLOCK_SKEW_MS) {
      return this.reject(analyzer.id, path, 'LECH_THOI_GIAN', new UnauthorizedException('Dấu thời gian lệch quá 5 phút so với máy chủ.'));
    }
    const expected = signWithKeyHash(analyzer.keyHash, req.method, path, timestamp, req.rawBody ?? Buffer.alloc(0));
    if (!signaturesEqual(expected, signature.toLowerCase())) {
      return this.reject(analyzer.id, path, 'SAI_CHU_KY', new UnauthorizedException('Không xác thực được yêu cầu.'));
    }
    if (analyzer.status === 'TAM_TAT' || analyzer.status === 'THU_HOI') {
      return this.reject(analyzer.id, path, `MAY_${analyzer.status}`, new ForbiddenException('Máy phân tích đang bị tạm tắt hoặc đã thu hồi.'));
    }
    const config = await cameraConfig(this.prisma);
    // Giới hạn tần suất theo máy (chỉ tính yêu cầu đã ký đúng).
    const windowStart = now.getTime() - 1000;
    const hits = (rateWindows.get(analyzer.id) ?? []).filter((t) => t > windowStart);
    if (hits.length >= config.gioiHanYeuCauMoiGiay) {
      rateWindows.set(analyzer.id, hits);
      return this.reject(analyzer.id, path, 'QUA_TAN_SUAT', new HttpException('Quá nhiều yêu cầu, hãy gửi chậm lại.', 429));
    }
    hits.push(now.getTime());
    rateWindows.set(analyzer.id, hits);
    // Chống phát lại: cùng một chữ ký chỉ dùng được một lần trong 10 phút.
    await this.prisma.cameraIngestSignature.deleteMany({ where: { usedAt: { lt: new Date(now.getTime() - SIGNATURE_MEMORY_MS) } } });
    try {
      await this.prisma.cameraIngestSignature.create({ data: { signature: expected, analyzerId: analyzer.id, usedAt: now } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return this.reject(analyzer.id, path, 'PHAT_LAI', new UnauthorizedException('Chữ ký đã được dùng; hãy ký lại với dấu thời gian mới.'));
      }
      throw error;
    }
    // Máy đang gọi được nghĩa là đã kết nối.
    if (analyzer.status === 'MAT_KET_NOI') {
      await this.prisma.cameraAnalyzer.update({ where: { id: analyzer.id }, data: { status: 'HOAT_DONG' } });
      await this.prisma.cameraSignalLog.create({ data: { subjectType: 'MAY_PHAN_TICH', subjectId: analyzer.id, fromStatus: 'MAT_KET_NOI', toStatus: 'HOAT_DONG', note: 'Máy gọi lại được' } });
      analyzer.status = 'HOAT_DONG';
    }
    return { analyzer, config, now };
  }

  private json(req: RawBodyRequest): unknown {
    try {
      return JSON.parse((req.rawBody ?? Buffer.alloc(0)).toString('utf8'));
    } catch {
      throw new BadRequestException('Thân yêu cầu không phải JSON hợp lệ.');
    }
  }

  @Get('openapi.json')
  openapi() {
    return buildCameraOpenApi();
  }

  /** Cấu hình cho máy phân tích: chỉ camera của chính máy gọi; KHÔNG có mật khẩu, tài khoản, địa chỉ luồng hay IP. */
  @Get('config')
  async config(@Req() req: RawBodyRequest) {
    const { analyzer, config } = await this.authenticate(req);
    const cameras = await this.prisma.camera.findMany({
      where: { analyzerId: analyzer.id },
      orderBy: { code: 'asc' },
      include: { periods: { orderBy: { fromDate: 'asc' } }, schedule: true, zones: { where: { status: 'HIEN_HANH' }, orderBy: { name: 'asc' } } },
    });
    return {
      mayPhanTich: { ma: analyzer.code, trangThai: analyzer.status },
      cameras: cameras.map((c) => ({
        maCamera: c.code,
        ten: c.name,
        soKenh: c.channelNo,
        mucDich: c.purposes,
        phuToanBoKhuLamViec: c.coversWholeSite,
        trangThai: c.status,
        thoiKy: c.periods.map((p) => ({ tuNgay: p.fromDate.toISOString().slice(0, 10), denNgay: p.toDate ? p.toDate.toISOString().slice(0, 10) : null })),
        vung: c.zones.map((z) => ({
          zoneKey: z.zoneKey,
          phienBan: z.version,
          ten: z.name,
          loai: z.kind,
          hinhHoc: z.geometry,
          loaiXe: z.vehicleTypes,
          khungGio: z.activeWindows,
        })),
        lichChup: c.schedule ? { gio: c.schedule.times, ngayTrongTuan: c.schedule.weekdays, goiYVaoNhatKy: c.schedule.suggestToDiary } : null,
      })),
      nguong: {
        doTinCayToiThieuBp: config.doTinCayToiThieuBp,
        cuaSoGopPhut: config.cuaSoGopPhut,
        gioLamViec: config.gioLamViec,
        khungGioDemNguoi: config.khungGioDemNguoi,
        matNhipPhut: config.matNhipPhut,
        nhanTreGio: config.nhanTreGio,
        anhMinhChungCanhDaiToiDa: config.anhMinhChungCanhDaiToiDa,
        khoiLua: config.khoiLua,
      },
    };
  }

  /** Lô sự kiện. Sự kiện lỗi nằm trong `loi`, sự kiện đúng vẫn nhận; eventKey đã có thì tính vào `daCo`, không tạo trùng. */
  @Post('events')
  async events(@Req() req: RawBodyRequest) {
    const { analyzer, config, now } = await this.authenticate(req);
    const batch = EventBatchInput.safeParse(this.json(req));
    if (!batch.success) throw new BadRequestException(batch.error.issues.map((i) => `${i.path.join('.') || 'thân'}: ${i.message}`).join('; '));
    const sentAt = new Date(batch.data.guiLuc);
    const cameras = await this.prisma.camera.findMany({ where: { analyzerId: analyzer.id }, include: { periods: true } });
    const byCode = new Map(cameras.map((c) => [c.code, c]));
    const loi: { chiSo: number; eventKey: string | null; loi: string }[] = [];
    type Accepted = { index: number; parsed: Extract<ReturnType<typeof parseEvent>, { ok: true }>; camera: (typeof cameras)[number]; start: Date; end: Date };
    const accepted: Accepted[] = [];
    const seen = new Set<string>();
    const oldest = now.getTime() - config.nhanTreGio * 3_600_000;
    batch.data.suKien.forEach((raw, index) => {
      const key = typeof raw === 'object' && raw && 'eventKey' in raw && typeof (raw as { eventKey: unknown }).eventKey === 'string' ? (raw as { eventKey: string }).eventKey : null;
      const parsed = parseEvent(raw);
      if (!parsed.ok) return void loi.push({ chiSo: index, eventKey: key, loi: parsed.error });
      const camera = byCode.get(parsed.event.maCamera);
      if (!camera) return void loi.push({ chiSo: index, eventKey: key, loi: 'Camera không thuộc máy phân tích này.' });
      if (camera.status === 'TAM_TAT') return void loi.push({ chiSo: index, eventKey: key, loi: 'Camera đang tạm tắt.' });
      const start = new Date(parsed.event.batDau);
      const end = new Date(parsed.event.ketThuc ?? parsed.event.batDau);
      if (start.getTime() < oldest) return void loi.push({ chiSo: index, eventKey: key, loi: `Sự kiện quá cũ (nhận trễ tối đa ${config.nhanTreGio} giờ).` });
      if (end.getTime() > now.getTime() + MAX_CLOCK_SKEW_MS) return void loi.push({ chiSo: index, eventKey: key, loi: 'Thời điểm sự kiện nằm ở tương lai.' });
      if (seen.has(parsed.event.eventKey)) return; // trùng trong cùng lô: lấy bản đầu
      seen.add(parsed.event.eventKey);
      accepted.push({ index, parsed, camera, start, end });
    });
    // Vùng khai báo phải có thật (đúng camera, đúng phiên bản).
    const zoneRefs = accepted.filter((a) => a.parsed.event.vung);
    if (zoneRefs.length) {
      const zones = await this.prisma.cameraZone.findMany({ where: { OR: zoneRefs.map((a) => ({ cameraId: a.camera.id, zoneKey: a.parsed.event.vung!.zoneKey, version: a.parsed.event.vung!.phienBan })) }, select: { cameraId: true, zoneKey: true, version: true } });
      const ok = new Set(zones.map((z) => `${z.cameraId}|${z.zoneKey}|${z.version}`));
      for (let i = accepted.length - 1; i >= 0; i -= 1) {
        const a = accepted[i]!;
        const v = a.parsed.event.vung;
        if (v && !ok.has(`${a.camera.id}|${v.zoneKey}|${v.phienBan}`)) {
          loi.push({ chiSo: a.index, eventKey: a.parsed.event.eventKey, loi: 'Vùng hoặc phiên bản vùng không tồn tại ở camera này.' });
          accepted.splice(i, 1);
        }
      }
    }
    const existing = await this.prisma.cameraEvent.findMany({ where: { analyzerId: analyzer.id, eventKey: { in: accepted.map((a) => a.parsed.event.eventKey) } }, select: { eventKey: true } });
    const have = new Set(existing.map((e) => e.eventKey));
    const fresh = accepted.filter((a) => !have.has(a.parsed.event.eventKey));
    const rows: Prisma.CameraEventCreateManyInput[] = fresh.map((a) => {
      const day = vnDay(a.start);
      const period = a.camera.periods.find((p) => p.fromDate.getTime() <= day.getTime() && (!p.toDate || p.toDate.getTime() >= day.getTime()));
      const e = a.parsed.event;
      return {
        id: randomUUID(),
        eventKey: e.eventKey,
        analyzerId: analyzer.id,
        cameraId: a.camera.id,
        projectId: period?.projectId ?? null,
        kind: e.loai,
        startedAt: a.start,
        endedAt: a.end,
        sentAt,
        receivedAt: now,
        zoneKey: e.vung?.zoneKey ?? null,
        zoneVersion: e.vung?.phienBan ?? null,
        data: a.parsed.data as Prisma.InputJsonValue,
        confidenceBp: e.doTinCayBp ?? null,
        modelName: e.moHinh?.ten ?? null,
        modelVersion: e.moHinh?.phienBan ?? null,
        source: e.nguon,
        status: period ? 'MOI' : 'BO_QUA',
        skipReason: period ? null : 'NGOAI_THOI_KY',
      };
    });
    const created = rows.length ? await this.prisma.cameraEvent.createMany({ data: rows, skipDuplicates: true }) : { count: 0 };
    // Tổng hợp lỗi không làm mất sự kiện: sự kiện đã lưu còn MOI sẽ được tổng hợp ở lần chạy tiến trình sau (aggregatePending).
    await aggregateEvents(this.prisma, config, rows.filter((r) => r.status === 'MOI').map((r) => r.id as string)).catch((error: unknown) => this.logger.error(`Tổng hợp sự kiện camera lỗi: ${String(error)}`));
    // CAM-1 (docs/75): khi bật cảnh báo khói, lửa — chuyển ngay sang M23 và gửi thông báo ngay (không gộp, không đợi tiến trình phút).
    if (config.khoiLua.bat) {
      const fireCams = [...new Set(rows.filter((r) => r.status === 'MOI' && r.kind === 'KHOI_LUA').map((r) => r.cameraId))];
      if (fireCams.length) {
        await transferSafetyEvents(this.prisma, config, now, fireCams, ['KHOI_LUA']).catch((error: unknown) =>
          this.logger.error(`Chuyển cảnh báo khói lửa lỗi: ${String(error)}`),
        );
      }
    }
    // CAM-3: sự kiện che, lệch, mờ mới nhận → trạng thái phụ "cần kiểm tra" của camera (kể cả ngoài thời kỳ dự án).
    await applyTamperEvents(this.prisma, rows.map((r) => ({ id: r.id as string, cameraId: r.cameraId, kind: r.kind, startedAt: r.startedAt as Date }))).catch((error: unknown) =>
      this.logger.error(`Ghi trạng thái camera cần kiểm tra lỗi: ${String(error)}`),
    );
    // Tín hiệu camera: sự kiện cuối cùng của mỗi camera quyết định trạng thái.
    const latest = new Map<string, Accepted>();
    for (const a of accepted) {
      const cur = latest.get(a.camera.id);
      if (!cur || a.start.getTime() >= cur.start.getTime()) latest.set(a.camera.id, a);
    }
    for (const a of latest.values()) {
      const lost = a.parsed.event.loai === 'MAT_TIN_HIEU';
      const next = lost ? 'MAT_TIN_HIEU' : 'HOAT_DONG';
      const data: Prisma.CameraUpdateInput = lost ? {} : { lastSignalAt: now };
      if (a.camera.status !== next) data.status = next;
      if (Object.keys(data).length) await this.prisma.camera.update({ where: { id: a.camera.id }, data });
      if (a.camera.status !== next) {
        await this.prisma.cameraSignalLog.create({ data: { subjectType: 'CAMERA', subjectId: a.camera.id, fromStatus: a.camera.status, toStatus: next, reminder: lost, note: lost ? 'Máy phân tích báo mất tín hiệu' : 'Có tín hiệu trở lại' } });
      }
    }
    return { nhanMoi: created.count, daCo: accepted.length - fresh.length + (fresh.length - created.count), loi };
  }

  /** Ảnh minh chứng: thân yêu cầu là chính tệp JPEG/PNG (≤ 2 MB), eventKey ở tiêu đề. */
  @Post('snapshots')
  async snapshots(@Req() req: RawBodyRequest) {
    const { analyzer, now } = await this.authenticate(req);
    const eventKey = header(req, HEADER_EVENT_KEY);
    if (!eventKey) throw new BadRequestException(`Thiếu tiêu đề ${HEADER_EVENT_KEY}.`);
    const body = req.rawBody ?? Buffer.alloc(0);
    if (body.length === 0) throw new BadRequestException('Không có dữ liệu ảnh.');
    if (body.length > MAX_SNAPSHOT_BYTES) throw new HttpException('Ảnh vượt quá 2 MB.', 413);
    const image = detectImage(body);
    if (!image) throw new HttpException('Tệp không phải ảnh JPEG hoặc PNG hợp lệ.', 415);
    if (String(req.headers['content-type'] ?? '').split(';')[0]!.trim() !== image.mime) throw new HttpException('Content-Type không khớp với định dạng thật của ảnh.', 415);
    const event = await this.prisma.cameraEvent.findUnique({ where: { analyzerId_eventKey: { analyzerId: analyzer.id, eventKey } } });
    if (!event) throw new NotFoundException('Chưa có sự kiện với eventKey này; hãy gửi sự kiện trước khi gửi ảnh.');
    const sha256 = createHash('sha256').update(body).digest('hex');
    const photos = await this.prisma.attachment.findMany({ where: { entityType: 'CameraEvent', entityId: event.id }, select: { id: true, sha256: true } });
    const same = photos.find((p) => p.sha256 === sha256);
    if (same) return { id: same.id, sha256, daCo: true };
    if (photos.length >= MAX_PHOTOS_PER_EVENT) throw new HttpException(`Mỗi sự kiện chỉ giữ tối đa ${MAX_PHOTOS_PER_EVENT} ảnh.`, 422);
    const storageKey = `${sha256.slice(0, 2)}/${randomUUID()}`;
    await storeFile(storageKey, body, image.mime); // SX-12b
    const attachment = await this.prisma.attachment.create({
      data: {
        projectId: event.projectId,
        entityType: 'CameraEvent',
        entityId: event.id,
        fileName: `${eventKey.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80)}.${image.ext}`,
        mimeType: image.mime,
        size: body.length,
        sha256,
        storageKey,
        capturedAt: event.startedAt,
        captureSource: 'CAMERA',
      },
    });
    await this.prisma.camera.update({ where: { id: event.cameraId }, data: { lastSignalAt: now } });
    // M24-5: ảnh đến sau khi cảnh báo đã chuyển sang quan sát M23 → gắn vào quan sát nếu quan sát chưa có ảnh.
    await linkObservationPhoto(this.prisma, event, attachment.id);
    return { id: attachment.id, sha256, daCo: false };
  }

  /** Nhịp: cập nhật bản gần nhất, trạng thái máy và tín hiệu từng camera. */
  @Post('heartbeat')
  async heartbeat(@Req() req: RawBodyRequest) {
    const { analyzer, now } = await this.authenticate(req);
    const input = HeartbeatInput.safeParse(this.json(req));
    if (!input.success) throw new BadRequestException(input.error.issues.map((i) => `${i.path.join('.') || 'thân'}: ${i.message}`).join('; '));
    const cameras = await this.prisma.camera.findMany({ where: { analyzerId: analyzer.id } });
    const byCode = new Map(cameras.map((c) => [c.code, c]));
    const known = input.data.cameras.filter((c) => byCode.has(c.maCamera));
    const data = { at: now, cameras: known as unknown as Prisma.InputJsonValue, load: input.data.tai as unknown as Prisma.InputJsonValue, pendingEvents: input.data.suKienDangCho, packageVersion: input.data.phienBanGoi ?? null };
    await this.prisma.cameraHeartbeat.upsert({ where: { analyzerId: analyzer.id }, create: { analyzerId: analyzer.id, ...data }, update: data });
    await this.prisma.cameraAnalyzer.update({ where: { id: analyzer.id }, data: { lastHeartbeatAt: now, ...(input.data.phienBanGoi ? { packageVersion: input.data.phienBanGoi } : {}) } });
    for (const report of known) {
      const camera = byCode.get(report.maCamera)!;
      if (camera.status === 'TAM_TAT') continue;
      const next = report.coTinHieu ? 'HOAT_DONG' : 'MAT_TIN_HIEU';
      const update: Prisma.CameraUpdateInput = report.coTinHieu ? { lastSignalAt: now } : {};
      if (camera.status !== next) update.status = next;
      if (Object.keys(update).length) await this.prisma.camera.update({ where: { id: camera.id }, data: update });
      if (camera.status !== next) {
        await this.prisma.cameraSignalLog.create({ data: { subjectType: 'CAMERA', subjectId: camera.id, fromStatus: camera.status, toStatus: next, reminder: !report.coTinHieu, note: 'Theo nhịp của máy phân tích' } });
      }
    }
    return { nhan: true, thoiDiemMayChu: now.toISOString() };
  }
}
