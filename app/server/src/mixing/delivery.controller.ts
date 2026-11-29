// M16-2 (docs/51 mục M16.3, M16.4, M16.5; MIX-02, EQP-04): phiếu cân, vé giao duy nhất, xác nhận nhận và loại ở công trường, đối chiếu
// trạm – công trường, ghi sổ chi phí dự án nguồn TRAM_TRON, vé giao thầu phụ thành khoản cấp hộ, gợi ý "Lấy từ vé giao" cho nhật ký.
// - Vé giao thuộc dự án nhận. Người xem: TRAM_TRON_XEM / TRAM_TRON_GHI / TRAM_TRON_NHAN ở dự án của vé (trưởng trạm toàn công ty thấy mọi
//   vé). Đơn giá chuyển nội bộ và tiền: chỉ người có DON_GIA_NOI_BO_XEM ở dự án của vé thấy, người khác nhận null (M16 số 9).
// - Vé duy nhất (MIX-02): một số vé của một trạm chỉ một bản ghi; gửi lại cùng số vé (điện thoại mạng chập chờn) trả vé đã có, không
//   sinh vé thứ hai. Một phiếu cân chỉ gắn MỘT vé giao hoặc MỘT chuyến xe (EQP-04): cột WeighTicket.usedById chiếm chỗ có điều kiện.
// - Nhận: nhận < xuất − loại → NHAN_THIEU. Ghi sổ chi phí (cost-posting.ts, nguồn TRAM_TRON) và đồng bộ khoản cấp hộ của kỳ thầu phụ
//   còn nháp trong CÙNG giao dịch. Tiền làm tròn một lần mỗi vé (delivery-cost.ts).
// - Phiếu cân dùng cân chưa có kiểm định còn hạn: chỉ CẢNH BÁO (đề xuất PL-55, CHUA-DOI-CHIEU), không chặn.
// - Ghi bằng client hệ thống sau khi tự kiểm quyền theo dự án của vé (trưởng trạm không có quyền xem dự án — DU_AN_XEM — nên không đi
//   qua lớp lọc phạm vi được); mọi truy vấn đọc vé đều lọc theo tập dự án người xem được thấy ở trên.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, inProjectSet, projectsWith, type ProjectSet, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { syncCostDocument } from '../cost/cost-posting.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { syncDraftPeriodsOfSubcontract } from '../payments/supplied-deductions.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { autoTicketNumber, batchRemaining, receiptStatus, reconcile, REJECT_REASON_LABELS, REJECT_REASONS, weighNet } from './delivery-calc.js';
import { deliveryTicketCost } from './delivery-cost.js';
import { vietnamDayOf } from './mixing-calc.js';
import { mixingConfig } from './mixing.controller.js';

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zInstant = (label: string) => z.string().datetime({ offset: true, message: `${label} phải có dạng ngày giờ ISO có múi giờ.` });
const zQty = (label: string, allowZero = true) =>
  z.union([z.string(), z.number()]).transform((value, ctx) => {
    const scaled = parseQuantity(String(value));
    if (scaled === null || scaled < 0n || (!allowZero && scaled === 0n)) {
      ctx.addIssue({ code: 'custom', message: `${label} phải là số ${allowZero ? 'không âm' : 'lớn hơn 0'}.` });
      return z.NEVER;
    }
    return scaled;
  });

const WeighInput = z
  .object({
    so: z.string().trim().min(1, 'Phải ghi số phiếu cân.').max(50),
    canMayId: zUuid,
    tramId: zUuid.nullable().optional(),
    xeMayId: zUuid.nullable().optional(),
    bienSoXe: zText(30),
    donViVanTaiId: zUuid.nullable().optional(),
    vatTuId: zUuid.nullable().optional(),
    tongVao: zQty('Khối lượng cân vào (tổng)', false),
    biRa: zQty('Khối lượng cân ra (bì)'),
    gioVao: zInstant('Giờ cân vào'),
    gioRa: zInstant('Giờ cân ra').nullable().optional(),
  })
  .strict();

const TicketInput = z
  .object({
    /** Số vé: bắt buộc khi trạm dùng số in sẵn; số tự tăng thì để trống (phần mềm cấp). Gửi lại cùng số = cùng vé. */
    so: z.string().trim().min(1).max(50).nullable().optional(),
    duAnId: zUuid,
    hangMucId: zUuid.nullable().optional(),
    viTri: zText(300),
    dongBoqKey: zUuid.nullable().optional(),
    me: z.array(z.object({ meId: zUuid, khoiLuong: zQty('Khối lượng lấy từ mẻ', false) }).strict()).min(1, 'Vé phải lấy từ ít nhất một mẻ trộn.').max(20),
    xeMayId: zUuid.nullable().optional(),
    bienSoXe: zText(30),
    taiXeId: zUuid.nullable().optional(),
    tenTaiXe: zText(200),
    phieuCanId: zUuid.nullable().optional(),
    gioDi: zInstant('Giờ đi'),
    maMau: zText(100),
    hopDongGiaoThauId: zUuid.nullable().optional(),
  })
  .strict();

const ReceiveInput = z
  .object({
    khoiLuongNhan: zQty('Khối lượng nhận'),
    khoiLuongLoai: zQty('Khối lượng loại').optional(),
    lyDoLoai: z.enum(REJECT_REASONS).nullable().optional(),
    ghiChuLoai: zText(1000),
    gioDen: zInstant('Giờ đến').nullable().optional(),
  })
  .strict();

const CancelInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do hủy vé.').max(1000) }).strict();

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const qtyOf = (d: { toFixed(n: number): string }) => BigInt(d.toFixed(4).replace('.', ''));
const qtyText = (d: { toFixed(n: number): string } | null) => (d === null ? null : d.toFixed(4));

type TicketRow = Awaited<ReturnType<PrismaService['deliveryTicket']['findUniqueOrThrow']>> & { batches: { batchId: string; quantity: { toFixed(n: number): string }; sortOrder: number }[] };

/** Tập dự án có vé người này được xem: hợp của ba quyền trạm trộn. */
function ticketProjects(me: UserContext): ProjectSet {
  const sets = (['TRAM_TRON_XEM', 'TRAM_TRON_GHI', 'TRAM_TRON_NHAN'] as const).map((p) => projectsWith(me, p));
  if (sets.some((s) => s === 'ALL')) return 'ALL';
  return new Set(sets.flatMap((s) => [...(s as ReadonlySet<string>)]));
}
const projectWhere = (set: ProjectSet) => (set === 'ALL' ? {} : { projectId: { in: [...set] } });

@Controller()
export class DeliveryController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Phiếu cân

  @Post('phieu-can')
  async createWeigh(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!canAnywhere(me, 'TRAM_TRON_GHI') && !canAnywhere(me, 'CHUYEN_XE_GHI')) throw new ForbiddenException('Bạn không có quyền ghi phiếu cân (cần TRAM_TRON_GHI hoặc CHUYEN_XE_GHI).');
    const input = parseInput(WeighInput, body);
    const net = weighNet(input.tongVao, input.biRa);
    const problems: string[] = [];
    if (net === null) problems.push('Khối lượng cân vào phải lớn hơn khối lượng cân ra (bì).');
    if (!input.xeMayId && !input.bienSoXe) problems.push('Phải chọn xe của công ty hoặc ghi biển số xe ngoài.');
    if (input.gioRa && new Date(input.gioRa) < new Date(input.gioVao)) problems.push('Giờ cân ra trước giờ cân vào.');
    if (!(await this.prisma.machine.findUnique({ where: { id: input.canMayId }, select: { id: true } }))) problems.push('Không tìm thấy cân trong danh mục máy.');
    if (input.xeMayId && !(await this.prisma.machine.findUnique({ where: { id: input.xeMayId }, select: { id: true } }))) problems.push('Không tìm thấy xe trong danh mục máy.');
    if (input.tramId && !(await this.prisma.mixingPlant.findUnique({ where: { id: input.tramId }, select: { id: true } }))) problems.push('Không tìm thấy trạm trộn.');
    if (input.donViVanTaiId && !(await this.prisma.partner.findUnique({ where: { id: input.donViVanTaiId }, select: { id: true } }))) problems.push('Không tìm thấy đơn vị vận tải.');
    if (input.vatTuId && !(await this.prisma.material.findUnique({ where: { id: input.vatTuId }, select: { id: true } }))) problems.push('Không tìm thấy vật tư.');
    if (problems.length) throw new BadRequestException({ message: 'Dữ liệu không hợp lệ.', chiTiet: problems });
    const existing = await this.prisma.weighTicket.findUnique({ where: { scaleMachineId_number: { scaleMachineId: input.canMayId, number: input.so } } });
    if (existing) {
      // Gửi lại cùng số phiếu của cùng cân (mạng chập chờn): cùng số liệu thì trả phiếu đã có; khác thì báo trùng.
      if (qtyOf(existing.grossQuantity) === input.tongVao && qtyOf(existing.tareQuantity) === input.biRa) return { ...(await this.weighView(existing)), daCo: true };
      throw new ConflictException(`Phiếu cân số "${input.so}" của cân này đã có với số liệu khác.`);
    }
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const created = await tx.weighTicket.create({
          data: {
            number: input.so, scaleMachineId: input.canMayId, plantId: input.tramId ?? null, machineId: input.xeMayId ?? null, plateNumber: input.bienSoXe ?? null, carrierPartnerId: input.donViVanTaiId ?? null,
            materialId: input.vatTuId ?? null, grossQuantity: formatQuantity(input.tongVao), tareQuantity: formatQuantity(input.biRa), netQuantity: formatQuantity(net!), weighedInAt: new Date(input.gioVao),
            weighedOutAt: input.gioRa ? new Date(input.gioRa) : null, source: 'NHAP_TAY', createdById: me.userId,
          },
        });
        await writeAudit(tx, { entityType: 'WeighTicket', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: created });
        return created;
      });
      return this.weighView(row);
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException(`Phiếu cân số "${input.so}" của cân này đã có.`);
      throw error;
    }
  }

  @Get('phieu-can')
  async listWeigh(@CurrentUser() me: UserContext, @Query('canMayId') scaleId?: string, @Query('ngay') day?: string, @Query('chuaGan') free?: string) {
    if (!(['TRAM_TRON_XEM', 'TRAM_TRON_GHI', 'CHUYEN_XE_GHI', 'CHUYEN_XE_XAC_NHAN'] as const).some((p) => canAnywhere(me, p))) throw new ForbiddenException('Bạn không có quyền xem phiếu cân.');
    const parsedDay = day ? parseInput(zDate, day) : undefined;
    const rows = await this.prisma.weighTicket.findMany({
      where: {
        ...(scaleId ? { scaleMachineId: parseInput(zUuid, scaleId) } : {}),
        ...(parsedDay ? { weighedInAt: { gte: new Date(parsedDay.getTime() - 7 * 3_600_000), lt: new Date(parsedDay.getTime() + 17 * 3_600_000) } } : {}),
        ...(free === 'true' ? { usedById: null } : {}),
      },
      orderBy: { weighedInAt: 'desc' },
      take: 1000,
    });
    const out = [];
    for (const r of rows) out.push(await this.weighView(r));
    return out;
  }

  // ---------------------------------------------------------------- Vé giao

  /** Lập vé giao (trên điện thoại ở trạm). Số vé đã có ở trạm thì trả vé đã có (MIX-02), không sinh vé thứ hai. */
  @Post('tram-tron/:id/ve-giao')
  async createTicket(@CurrentUser() me: UserContext, @Param('id') plantId: string, @Body() body: unknown) {
    if (!canAnywhere(me, 'TRAM_TRON_GHI')) throw new ForbiddenException('Bạn không có quyền lập vé giao (cần quyền TRAM_TRON_GHI).');
    const plant = await this.plantOr404(plantId);
    if (!plant.active) throw new ConflictException('Trạm đã ngừng dùng, không lập vé mới được.');
    const input = parseInput(TicketInput, body);
    const config = await mixingConfig(this.prisma);
    if (config.soVe === 'IN_SAN' && !input.so) throw new BadRequestException('Trạm dùng số vé in sẵn: phải ghi số vé.');
    if (input.so) {
      const resent = await this.prisma.deliveryTicket.findUnique({ where: { plantId_number: { plantId: plant.id, number: input.so } } });
      if (resent) return this.resentOrConflict(me, resent, input);
    }
    await this.validateTicket(input);
    const departedAt = new Date(input.gioDi);
    let ticketId: string;
    try {
      ticketId = await this.prisma.$transaction(async (tx) => {
        // Khóa trạm (cấp số tự tăng) rồi các mẻ (không lấy quá khối lượng mẻ khi hai vé lập cùng lúc).
        await tx.$queryRaw`SELECT id FROM "MixingPlant" WHERE id = ${plant.id}::uuid FOR UPDATE`;
        const batchIds = input.me.map((m) => m.meId);
        if (new Set(batchIds).size !== batchIds.length) throw new BadRequestException('Một mẻ chỉ ghi một dòng trên vé.');
        for (const id of [...batchIds].sort()) await tx.$queryRaw`SELECT id FROM "MixBatch" WHERE id = ${id}::uuid FOR UPDATE`;
        const batches = await tx.mixBatch.findMany({ where: { id: { in: batchIds } }, include: { design: { select: { id: true, code: true } } } });
        const problems: string[] = [];
        for (const id of batchIds) {
          const b = batches.find((x) => x.id === id);
          if (!b || b.plantId !== plant.id) problems.push('Có mẻ trộn không thuộc trạm này.');
        }
        if (problems.length) throw new BadRequestException({ message: 'Dữ liệu không hợp lệ.', chiTiet: [...new Set(problems)] });
        const codes = new Set(batches.map((b) => b.design.code));
        if (codes.size !== 1) throw new BadRequestException('Các mẻ trên một vé phải cùng một sản phẩm (mã cấp phối).');
        const taken = await tx.deliveryTicketBatch.groupBy({ by: ['batchId'], where: { batchId: { in: batchIds }, ticket: { status: { not: 'HUY' } } }, _sum: { quantity: true } });
        const takenOf = new Map(taken.map((r) => [r.batchId, r._sum.quantity ? qtyOf(r._sum.quantity) : 0n]));
        for (const m of input.me) {
          const b = batches.find((x) => x.id === m.meId)!;
          const left = batchRemaining(qtyOf(b.quantity), takenOf.get(b.id) ?? 0n, m.khoiLuong);
          if (left < 0n) problems.push(`Mẻ số ${b.number} chỉ còn ${formatQuantity(qtyOf(b.quantity) - (takenOf.get(b.id) ?? 0n))} chưa lên vé.`);
        }
        if (problems.length) throw new BadRequestException({ message: 'Khối lượng lấy từ mẻ vượt khối lượng mẻ.', chiTiet: problems });
        let number = input.so ?? null;
        let seq: number | null = null;
        if (!number) {
          const last = await tx.deliveryTicket.aggregate({ where: { plantId: plant.id }, _max: { seq: true } });
          seq = (last._max.seq ?? 0) + 1;
          number = autoTicketNumber(seq);
        }
        const issued = input.me.reduce((s, m) => s + m.khoiLuong, 0n);
        const created = await tx.deliveryTicket.create({
          data: {
            plantId: plant.id, number, seq, mixDesignId: batches.find((b) => b.id === batchIds[0])!.mixDesignId, designCode: [...codes][0], projectId: input.duAnId, wbsNodeId: input.hangMucId ?? null,
            location: input.viTri ?? null, boqLineKey: input.dongBoqKey ?? null, machineId: input.xeMayId ?? null, plateNumber: input.bienSoXe ?? null, driverWorkerId: input.taiXeId ?? null,
            driverName: input.tenTaiXe ?? null, weighTicketId: input.phieuCanId ?? null, departedAt, departDay: vietnamDayOf(departedAt), issuedQuantity: formatQuantity(issued),
            sampleCode: input.maMau ?? null, subcontractId: input.hopDongGiaoThauId ?? null, createdById: me.userId,
            batches: { create: input.me.map((m, i) => ({ projectId: input.duAnId, batchId: m.meId, quantity: formatQuantity(m.khoiLuong), sortOrder: i })) },
          },
        });
        if (input.phieuCanId) {
          // EQP-04: chiếm phiếu cân có điều kiện — phiếu đã gắn vé giao hoặc chuyến xe khác thì không gắn được.
          const claimed = await tx.weighTicket.updateMany({ where: { id: input.phieuCanId, usedById: null }, data: { usedByKind: 'VE_GIAO', usedById: created.id } });
          if (claimed.count !== 1) throw new ConflictException('Phiếu cân này đã gắn với một vé giao hoặc chuyến xe khác; một phiếu cân chỉ gắn một vé hoặc một chuyến.');
        }
        await writeAudit(tx, { entityType: 'DeliveryTicket', entityId: created.id, action: 'TAO', projectId: created.projectId, userId: me.userId, after: { ...created, me: input.me.map((m) => ({ meId: m.meId, khoiLuong: formatQuantity(m.khoiLuong) })) } });
        return created.id;
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        // Hai lần gửi cùng số vé đến cùng lúc: lần sau trả vé lần trước đã ghi.
        const resent = input.so ? await this.prisma.deliveryTicket.findUnique({ where: { plantId_number: { plantId: plant.id, number: input.so } } }) : null;
        if (resent) return this.resentOrConflict(me, resent, input);
        throw new ConflictException('Phiếu cân này đã gắn với một vé giao khác.');
      }
      throw error;
    }
    return this.ticketView(me, await this.ticketOr404(ticketId));
  }

  @Get('ve-giao')
  async listTickets(@CurrentUser() me: UserContext, @Query('tramId') plantId?: string, @Query('duAnId') projectId?: string, @Query('ngay') day?: string, @Query('trangThai') status?: string) {
    const set = this.requireTicketView(me);
    const parsedDay = day ? parseInput(zDate, day) : undefined;
    const rows = await this.prisma.deliveryTicket.findMany({
      where: {
        ...projectWhere(set),
        ...(plantId ? { plantId: parseInput(zUuid, plantId) } : {}),
        ...(projectId ? { AND: [{ projectId: parseInput(zUuid, projectId) }] } : {}),
        ...(parsedDay ? { departDay: parsedDay } : {}),
        ...(status === 'DA_XUAT' || status === 'DA_NHAN' || status === 'NHAN_THIEU' || status === 'HUY' ? { status } : {}),
      },
      include: { batches: { orderBy: { sortOrder: 'asc' } } },
      orderBy: [{ departedAt: 'desc' }, { createdAt: 'desc' }],
      take: 2000,
    });
    const out = [];
    for (const r of rows) out.push(await this.ticketView(me, r));
    return out;
  }

  @Get('ve-giao/:id')
  async ticketDetail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const set = this.requireTicketView(me);
    const row = await this.ticketOr404(id);
    if (!inProjectSet(set, row.projectId)) throw new NotFoundException('Không tìm thấy vé giao.');
    return this.ticketView(me, row);
  }

  /**
   * Công trường xác nhận khối lượng nhận và loại (điện thoại). Nhận < xuất − loại → NHAN_THIEU. Trong cùng giao dịch: ghi sổ chi phí dự án
   * (nguồn TRAM_TRON) hoặc — vé giao thầu phụ — đồng bộ khoản cấp hộ ở các kỳ còn nháp của hợp đồng giao thầu.
   * Gửi lại cùng số liệu sau khi đã nhận (mạng chập chờn): trả vé như đã ghi, không ghi lại.
   */
  @Post('ve-giao/:id/nhan')
  async receive(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const before = await this.ticketOr404(id);
    requirePermission(me, 'TRAM_TRON_NHAN', before.projectId);
    const input = parseInput(ReceiveInput, body);
    const rejected = input.khoiLuongLoai ?? 0n;
    if (before.status !== 'DA_XUAT') {
      if (before.status !== 'HUY' && before.receivedQuantity && qtyOf(before.receivedQuantity) === input.khoiLuongNhan && (before.rejectedQuantity ? qtyOf(before.rejectedQuantity) : 0n) === rejected) {
        return this.ticketView(me, before);
      }
      throw new ConflictException(before.status === 'HUY' ? 'Vé đã hủy, không xác nhận nhận được.' : 'Vé đã được xác nhận nhận rồi.');
    }
    if (rejected > 0n && !input.lyDoLoai) throw new BadRequestException('Có khối lượng loại thì phải chọn lý do (trả về, hỏng, quá giờ).');
    const result = receiptStatus(qtyOf(before.issuedQuantity), input.khoiLuongNhan, rejected);
    if ('error' in result) throw new BadRequestException(result.error);
    const now = new Date();
    const arrivedAt = input.gioDen ? new Date(input.gioDen) : now;
    if (arrivedAt < before.departedAt) throw new BadRequestException('Giờ đến trước giờ đi của vé.');
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.deliveryTicket.updateMany({
        where: { id, status: 'DA_XUAT' },
        data: {
          status: result.status, arrivedAt, receivedQuantity: formatQuantity(input.khoiLuongNhan), rejectedQuantity: formatQuantity(rejected), rejectReason: rejected > 0n ? input.lyDoLoai! : null,
          rejectNote: input.ghiChuLoai ?? null, receivedById: me.userId, receivedAt: now, receivedDay: vietnamDayOf(arrivedAt),
        },
      });
      if (changed.count !== 1) throw new ConflictException('Vé vừa được người khác xác nhận hoặc hủy.');
      if (before.subcontractId) await syncDraftPeriodsOfSubcontract(tx as unknown as ScopedPrisma, before.subcontractId, me.userId);
      else await syncCostDocument(tx as unknown as ScopedPrisma, 'VE_GIAO', id, me.userId);
      await writeAudit(tx, {
        entityType: 'DeliveryTicket', entityId: id, action: 'NHAN', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status },
        after: { trangThai: result.status, khoiLuongNhan: formatQuantity(input.khoiLuongNhan), khoiLuongLoai: formatQuantity(rejected), lyDoLoai: input.lyDoLoai ?? null, thieu: formatQuantity(result.shortage) },
      });
    });
    return this.ticketView(me, await this.ticketOr404(id));
  }

  /** Hủy vé chưa nhận (trạm): trả phiếu cân để gắn vé khác; khối lượng mẻ được lấy lại cho vé khác. */
  @Post('ve-giao/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    if (!canAnywhere(me, 'TRAM_TRON_GHI')) throw new ForbiddenException('Bạn không có quyền hủy vé giao (cần quyền TRAM_TRON_GHI).');
    const before = await this.ticketOr404(id);
    const input = parseInput(CancelInput, body);
    if (before.status !== 'DA_XUAT') throw new ConflictException('Chỉ hủy được vé chưa được công trường xác nhận nhận.');
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.deliveryTicket.updateMany({ where: { id, status: 'DA_XUAT' }, data: { status: 'HUY', cancelReason: input.lyDo, cancelledById: me.userId, cancelledAt: new Date(), weighTicketId: null } });
      if (changed.count !== 1) throw new ConflictException('Vé vừa được xác nhận nhận hoặc hủy.');
      await tx.weighTicket.updateMany({ where: { usedById: id, usedByKind: 'VE_GIAO' }, data: { usedById: null, usedByKind: null } });
      await writeAudit(tx, { entityType: 'DeliveryTicket', entityId: id, action: 'HUY', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'HUY', lyDo: input.lyDo } });
    });
    return this.ticketView(me, await this.ticketOr404(id));
  }

  // ---------------------------------------------------------------- Đối chiếu trạm – công trường

  /** Theo ngày (ngày xuất, giờ Việt Nam), trạm, sản phẩm: sản xuất (mẻ), xuất (vé), nhận, loại, chênh; theo dự án người xem được thấy. */
  @Get('tram-tron-doi-chieu')
  async reconciliation(@CurrentUser() me: UserContext, @Query('tuNgay') from?: string, @Query('denNgay') to?: string, @Query('tramId') plantId?: string) {
    const set = this.requireTicketView(me);
    const input = parseInput(z.object({ tuNgay: zDate, denNgay: zDate }), { tuNgay: from, denNgay: to });
    if (input.denNgay < input.tuNgay) throw new BadRequestException('Đến ngày trước từ ngày.');
    if (input.denNgay.getTime() - input.tuNgay.getTime() > 92 * 86_400_000) throw new BadRequestException('Đối chiếu tối đa 93 ngày một lần.');
    const plantWhere = plantId ? { plantId: parseInput(zUuid, plantId) } : {};
    const batches = await this.prisma.mixBatch.findMany({ where: { ...plantWhere, mixDay: { gte: input.tuNgay, lte: input.denNgay } }, select: { plantId: true, mixDay: true, quantity: true, design: { select: { code: true } } } });
    const tickets = await this.prisma.deliveryTicket.findMany({ where: { ...plantWhere, departDay: { gte: input.tuNgay, lte: input.denNgay } }, select: { plantId: true, departDay: true, designCode: true, projectId: true, status: true, issuedQuantity: true, receivedQuantity: true, rejectedQuantity: true } });
    const groups = reconcile(
      batches.map((b) => ({ day: iso(b.mixDay)!, plantId: b.plantId, designCode: b.design.code, quantity: qtyOf(b.quantity) })),
      tickets.map((t) => ({ day: iso(t.departDay)!, plantId: t.plantId, designCode: t.designCode, projectId: t.projectId, status: t.status, issued: qtyOf(t.issuedQuantity), received: t.receivedQuantity ? qtyOf(t.receivedQuantity) : null, rejected: t.rejectedQuantity ? qtyOf(t.rejectedQuantity) : null })),
      (projectId) => inProjectSet(set, projectId),
    );
    return groups.map((g) => ({
      ngay: g.day, tramId: g.plantId, maCapPhoi: g.designCode, sanXuat: formatQuantity(g.sanXuat), xuat: formatQuantity(g.xuat), chenhTram: formatQuantity(g.chenhTram),
      duAn: g.duAn.map((r) => ({ duAnId: r.projectId, soVe: r.soVe, xuat: formatQuantity(r.xuat), nhan: formatQuantity(r.nhan), loai: formatQuantity(r.loai), chenh: formatQuantity(r.chenh), veChuaNhan: r.veChuaNhan, xuatChuaNhan: formatQuantity(r.xuatChuaNhan), veNhanThieu: r.veNhanThieu })),
    }));
  }

  // ---------------------------------------------------------------- Nhật ký: "Lấy từ vé giao"

  /**
   * docs/51 M16.4, docs/41 M2: gợi ý phần "Vật tư đưa vào sử dụng" của nhật ký từ các vé đã nhận ở dự án trong ngày (theo ngày nhận),
   * gom theo sản phẩm. Chỉ gợi ý — người lập sửa được. Không có số tiền.
   */
  @Get('du-an/:projectId/nhat-ky/tu-ve-giao')
  async fromTickets(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') day?: string) {
    if (!zUuid.safeParse(projectId).success) throw new NotFoundException('Không tìm thấy dự án.');
    requirePermission(me, 'NHAT_KY_LAP', projectId);
    const ngay = parseInput(zDate, day);
    const rows = await this.prisma.deliveryTicket.findMany({ where: { projectId, status: { in: ['DA_NHAN', 'NHAN_THIEU'] }, receivedDay: ngay }, orderBy: [{ arrivedAt: 'asc' }, { number: 'asc' }] });
    const designs = rows.length ? await this.prisma.mixDesign.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.mixDesignId))] } }, select: { id: true, productName: true, unit: true } }) : [];
    const designOf = new Map(designs.map((d) => [d.id, d]));
    const groups = new Map<string, { ten: string; tong: bigint; donVi: string; ve: string[] }>();
    for (const r of rows) {
      const d = designOf.get(r.mixDesignId);
      const key = `${r.plantId}|${r.designCode}`;
      const g = groups.get(key) ?? { ten: `${d?.productName ?? 'Sản phẩm trạm trộn'} (${r.designCode})`, tong: 0n, donVi: d?.unit === 'TAN' ? 'tấn' : 'm3', ve: [] };
      g.tong += qtyOf(r.receivedQuantity!);
      g.ve.push(r.number);
      groups.set(key, g);
    }
    return { soVe: rows.length, vatTu: [...groups.values()].map((g) => ({ ten: g.ten, soLuong: formatQuantity(g.tong), donVi: g.donVi, lo: `Vé ${g.ve.join(', ')}`.slice(0, 200) })) };
  }

  // ---------------------------------------------------------------- Phụ trợ

  private requireTicketView(me: UserContext): ProjectSet {
    const set = ticketProjects(me);
    if (set !== 'ALL' && set.size === 0) throw new ForbiddenException('Bạn không có quyền xem vé giao (cần quyền TRAM_TRON_XEM).');
    return set;
  }

  private async plantOr404(id: string) {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy trạm trộn.');
    const row = await this.prisma.mixingPlant.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy trạm trộn.');
    return row;
  }

  private async ticketOr404(id: string): Promise<TicketRow> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy vé giao.');
    const row = await this.prisma.deliveryTicket.findUnique({ where: { id }, include: { batches: { orderBy: { sortOrder: 'asc' } } } });
    if (!row) throw new NotFoundException('Không tìm thấy vé giao.');
    return row;
  }

  /** Cùng số vé gửi lại: cùng dự án và cùng các mẻ, khối lượng thì là lần gửi lại → trả vé đã có; khác thì báo trùng số. */
  private async resentOrConflict(me: UserContext, existing: { id: string; projectId: string }, input: z.infer<typeof TicketInput>) {
    const row = await this.ticketOr404(existing.id);
    const same = row.projectId === input.duAnId && row.batches.length === input.me.length && input.me.every((m) => row.batches.some((b) => b.batchId === m.meId && qtyOf(b.quantity) === m.khoiLuong));
    if (!same) throw new ConflictException(`Số vé "${row.number}" đã có ở trạm này với nội dung khác; một số vé chỉ có một vé.`);
    return { ...(await this.ticketView(me, row)), daCo: true };
  }

  private async validateTicket(input: z.infer<typeof TicketInput>): Promise<void> {
    const problems: string[] = [];
    const project = await this.prisma.project.findUnique({ where: { id: input.duAnId }, select: { id: true } });
    if (!project) problems.push('Không tìm thấy dự án nhận.');
    if (input.hangMucId) {
      const node = await this.prisma.wbsNode.findUnique({ where: { id: input.hangMucId }, select: { projectId: true } });
      if (!node || node.projectId !== input.duAnId) problems.push('Hạng mục không thuộc dự án nhận.');
    }
    if (input.xeMayId && !(await this.prisma.machine.findUnique({ where: { id: input.xeMayId }, select: { id: true } }))) problems.push('Không tìm thấy xe trong danh mục máy.');
    if (!input.xeMayId && !input.bienSoXe) problems.push('Phải chọn xe của công ty hoặc ghi biển số xe ngoài.');
    if (input.taiXeId && !(await this.prisma.worker.findUnique({ where: { id: input.taiXeId }, select: { id: true } }))) problems.push('Không tìm thấy tài xế trong danh mục công nhân.');
    if (input.phieuCanId) {
      const w = await this.prisma.weighTicket.findUnique({ where: { id: input.phieuCanId }, select: { usedById: true } });
      if (!w) problems.push('Không tìm thấy phiếu cân.');
      else if (w.usedById) problems.push('Phiếu cân này đã gắn với một vé giao hoặc chuyến xe khác; một phiếu cân chỉ gắn một vé hoặc một chuyến.');
    }
    if (input.hopDongGiaoThauId) {
      const c = await this.prisma.contract.findUnique({ where: { id: input.hopDongGiaoThauId }, select: { projectId: true, direction: true } });
      if (!c || c.projectId !== input.duAnId || c.direction !== 'GIAO_THAU') problems.push('Hợp đồng cấp hộ phải là hợp đồng giao thầu của dự án nhận.');
    }
    if (problems.length) throw new BadRequestException({ message: 'Dữ liệu không hợp lệ.', chiTiet: problems });
  }

  private async weighView(w: Awaited<ReturnType<PrismaService['weighTicket']['findUniqueOrThrow']>>) {
    return {
      id: w.id, so: w.number, canMayId: w.scaleMachineId, tramId: w.plantId, xeMayId: w.machineId, bienSoXe: w.plateNumber, donViVanTaiId: w.carrierPartnerId, vatTuId: w.materialId,
      tongVao: qtyText(w.grossQuantity), biRa: qtyText(w.tareQuantity), khoiLuongHang: qtyText(w.netQuantity), gioVao: w.weighedInAt.toISOString(), gioRa: w.weighedOutAt?.toISOString() ?? null,
      nguon: w.source, ganVoi: w.usedById ? { loai: w.usedByKind, id: w.usedById } : null, canhBao: await this.scaleWarnings(w.scaleMachineId, w.weighedInAt),
    };
  }

  /** PL-55 (đề xuất, CHUA-DOI-CHIEU): cân cần kiểm định mà không có kết quả đạt còn hạn tại ngày cân → chỉ cảnh báo, không chặn. */
  private async scaleWarnings(scaleId: string, at: Date): Promise<string[]> {
    const scale = await this.prisma.machine.findUnique({ where: { id: scaleId }, select: { requiresInspection: true, code: true } });
    if (!scale?.requiresInspection) return [];
    const day = vietnamDayOf(at);
    const valid = await this.prisma.equipmentInspection.findFirst({ where: { machineId: scaleId, result: 'DAT', inspectedDate: { lte: day }, expiryDate: { gte: day } }, select: { id: true } });
    return valid ? [] : [`PL-55 (chỉ cảnh báo): cân ${scale.code} không có kiểm định đạt còn hạn tại ngày cân.`];
  }

  private async ticketView(me: UserContext, t: TicketRow) {
    const seesPrice = can(me, 'DON_GIA_NOI_BO_XEM', t.projectId);
    const cost = await deliveryTicketCost(this.prisma, t);
    const batchNumbers = t.batches.length ? await this.prisma.mixBatch.findMany({ where: { id: { in: t.batches.map((b) => b.batchId) } }, select: { id: true, number: true } }) : [];
    const numberOf = new Map(batchNumbers.map((b) => [b.id, b.number]));
    const issued = qtyOf(t.issuedQuantity);
    // Chênh = xuất − loại − nhận (dương = nhận thiếu); chỉ có khi đã xác nhận nhận.
    const shortage = t.receivedQuantity !== null ? issued - (t.rejectedQuantity ? qtyOf(t.rejectedQuantity) : 0n) - qtyOf(t.receivedQuantity) : null;
    return {
      id: t.id, tramId: t.plantId, so: t.number, capPhoi: { id: t.mixDesignId, ma: t.designCode }, duAnId: t.projectId, hangMucId: t.wbsNodeId, viTri: t.location, dongBoqKey: t.boqLineKey,
      xeMayId: t.machineId, bienSoXe: t.plateNumber, taiXeId: t.driverWorkerId, tenTaiXe: t.driverName, phieuCanId: t.weighTicketId, gioDi: t.departedAt.toISOString(), ngayXuat: iso(t.departDay),
      gioDen: t.arrivedAt?.toISOString() ?? null, khoiLuongXuat: qtyText(t.issuedQuantity), khoiLuongNhan: qtyText(t.receivedQuantity), khoiLuongLoai: qtyText(t.rejectedQuantity),
      lyDoLoai: t.rejectReason, lyDoLoaiTen: t.rejectReason ? (REJECT_REASON_LABELS[t.rejectReason as keyof typeof REJECT_REASON_LABELS] ?? t.rejectReason) : null, ghiChuLoai: t.rejectNote,
      chenh: shortage === null ? null : formatQuantity(shortage), nguoiNhanId: t.receivedById, lucNhan: t.receivedAt?.toISOString() ?? null, ngayNhan: iso(t.receivedDay), maMau: t.sampleCode,
      hopDongGiaoThauId: t.subcontractId, trangThai: t.status, lyDoHuy: t.cancelReason,
      me: t.batches.map((b) => ({ meId: b.batchId, so: numberOf.get(b.batchId) ?? null, khoiLuong: b.quantity.toFixed(4) })),
      // M16 số 9: đơn giá chuyển nội bộ và tiền chỉ người có DON_GIA_NOI_BO_XEM ở dự án của vé thấy.
      donGiaChuyenNoiBo: seesPrice && cost?.unitPrice != null ? cost.unitPrice.toString() : null,
      thanhTien: seesPrice && cost?.amount != null ? cost.amount.toString() : null,
      thieuDonGia: seesPrice && cost ? cost.unitPrice === null : null,
    };
  }
}
