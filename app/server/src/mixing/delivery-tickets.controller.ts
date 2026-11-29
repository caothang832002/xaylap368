// M16-2 (docs/51 mục M16.3, M16.4, M16.5, M16.7; MIX-02, EQP-04): phiếu cân, vé giao duy nhất, nhận và loại ở công trường, đối chiếu
// trạm – công trường, ghi sổ chi phí nguồn TRAM_TRON, vé giao thầu phụ thành khoản cấp hộ, "Lấy từ vé giao" cho nhật ký.
// - Vé giao là chứng từ của trạm (danh mục toàn công ty) gửi tới một dự án. Bảng DeliveryTicket không qua lớp lọc phạm vi chung
//   (SCOPE_EXEMPT_MODELS, có lý do); ở đây tự lọc: người xem chỉ thấy vé của dự án mình có TRAM_TRON_XEM hoặc TRAM_TRON_NHAN (trưởng
//   trạm, ban giám đốc có quyền toàn công ty thấy mọi vé).
// - Vé giao duy nhất (MIX-02): số vé duy nhất theo trạm; gửi lại cùng số vé (hoặc cùng `maYeuCau` khi số tự tăng — điện thoại gửi lại
//   khi mạng chập chờn) trả lại vé đã có (`daCo: true`), không sinh vé thứ hai. Cùng số mà khác dự án / khối lượng → 409.
// - Một phiếu cân chỉ gắn MỘT vé giao hoặc MỘT chuyến xe (EQP-04): đặt usedByKind/usedById bằng cập nhật có điều kiện trong giao dịch.
// - Nhận ở công trường: TRAM_TRON_NHAN ở dự án của vé; nhận + loại ≤ xuất; nhận < xuất − loại → NHAN_THIEU.
// - Chi phí (M12): vé đã nhận, không giao thầu phụ → bút toán TRAM_TRON của dự án nhận (cost-posting.ts, cùng giao dịch). Vé giao thầu
//   phụ → khoản cấp hộ khấu trừ ở kỳ thầu phụ còn nháp (supplied-deductions.ts, cùng hàm với phiếu xuất cấp hộ M9-4).
// - Che: đơn giá chuyển nội bộ và tiền của vé chỉ người có DON_GIA_NOI_BO_XEM thấy; người khác nhận null (docs/51 mục M16.5).
// - Phiếu cân: cân hết hạn kiểm định (hoặc chưa có kiểm định) chỉ CẢNH BÁO trên phiếu (đề xuất PL-55, CHUA-DOI-CHIEU), không chặn.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, projectsWith, type ProjectSet, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { syncCostDocument } from '../cost/cost-posting.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { syncDraftPeriodsOfSubcontract } from '../payments/supplied-deductions.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { batchRemaining, diaryMaterialsFromTickets, netWeight, receiveOutcome, reconcile, ticketAmount } from './delivery-calc.js';
import { transferPriceAt, vietnamDayOf } from './mixing-calc.js';
import { mixingConfig } from './mixing.controller.js';

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zQty = (label: string, allowZero = true) =>
  z.union([z.string(), z.number()]).transform((value, ctx) => {
    const scaled = parseQuantity(String(value));
    if (scaled === null || scaled < 0n || (!allowZero && scaled === 0n)) {
      ctx.addIssue({ code: 'custom', message: `${label} phải là số ${allowZero ? 'không âm' : 'lớn hơn 0'}.` });
      return z.NEVER;
    }
    return scaled;
  });
const zInstant = (label: string) => z.string().datetime({ offset: true, message: `${label} phải có dạng ngày giờ ISO có múi giờ.` });

const WeighInput = z
  .object({
    so: z.string().trim().min(1, 'Phải ghi số phiếu cân.').max(50),
    canMayId: zUuid,
    xeMayId: zUuid.nullable().optional(),
    bienSoXe: zText(30),
    donViVanTaiId: zUuid.nullable().optional(),
    vatTuId: zUuid.nullable().optional(),
    canVao: zQty('Khối lượng cân vào (tổng)'),
    canRa: zQty('Khối lượng cân ra (bì)'),
    gioVao: zInstant('Giờ vào').nullable().optional(),
    gioRa: zInstant('Giờ ra').nullable().optional(),
    nguon: z.enum(['NHAP_TAY', 'TEP_CAN']).optional(),
  })
  .strict();

const TicketInput = z
  .object({
    /** Số vé in sẵn (bắt buộc khi cấu hình soVe = IN_SAN); trống thì phần mềm cấp số tự tăng. */
    so: z.string().trim().min(1).max(50).nullable().optional(),
    /** Mã yêu cầu do máy gửi tạo — gửi lại cùng mã không sinh vé thứ hai. */
    maYeuCau: z.string().trim().min(8).max(100).nullable().optional(),
    me: z.array(z.object({ meId: zUuid, khoiLuong: zQty('Khối lượng lấy từ mẻ', false) }).strict()).min(1, 'Vé giao phải lấy từ ít nhất một mẻ trộn.').max(20),
    xeMayId: zUuid.nullable().optional(),
    bienSoXe: zText(30),
    taiXeCongNhanId: zUuid.nullable().optional(),
    tenTaiXe: zText(200),
    phieuCanId: zUuid.nullable().optional(),
    gioDi: zInstant('Giờ đi'),
    duAnId: zUuid,
    hangMucId: zUuid.nullable().optional(),
    viTri: zText(500),
    dongBoq: zText(100),
    maMauThiNghiem: zText(100),
    hopDongThauPhuId: zUuid.nullable().optional(),
    ghiChu: zText(2000),
  })
  .strict();

const ReceiveInput = z
  .object({
    khoiLuongNhan: zQty('Khối lượng nhận'),
    khoiLuongLoai: zQty('Khối lượng loại').nullable().optional(),
    lyDoLoai: z.enum(['TRA_VE', 'HONG', 'QUA_GIO', 'KHAC']).nullable().optional(),
    ghiChuLoai: zText(1000),
    gioDen: zInstant('Giờ đến').nullable().optional(),
  })
  .strict();
const CancelInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do hủy vé.').max(1000) }).strict();
const ReconQuery = z.object({ tuNgay: zDate, denNgay: zDate, tramId: zUuid.optional(), duAnId: zUuid.optional() }).strict();

const REJECT_LABELS = { TRA_VE: 'trả về', HONG: 'hỏng', QUA_GIO: 'quá giờ', KHAC: 'khác' } as const;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const vnDate = (d: Date) => iso(d)!.split('-').reverse().join('/');
const qtyOf = (d: { toFixed(n: number): string }) => BigInt(d.toFixed(4).replace('.', ''));
const qtyText = (d: { toFixed(n: number): string } | null | undefined) => (d ? d.toFixed(4) : null);

type TicketRow = NonNullable<Awaited<ReturnType<DeliveryTicketsController['ticketRow']>>>;

/**
 * Tập dự án người xem thấy vé: TRAM_TRON_XEM hoặc TRAM_TRON_NHAN (hợp hai tập). Người ghi vé, sửa cấp phối – đơn giá, xem đơn giá
 * chuyển nội bộ ở vai trò toàn công ty (trưởng trạm, kế toán trưởng) thấy mọi vé.
 */
export function ticketProjects(me: UserContext): ProjectSet {
  if ((['TRAM_TRON_GHI', 'CAP_PHOI_SUA', 'DON_GIA_NOI_BO_XEM'] as const).some((p) => can(me, p, null))) return 'ALL';
  const a = projectsWith(me, 'TRAM_TRON_XEM');
  const b = projectsWith(me, 'TRAM_TRON_NHAN');
  if (a === 'ALL' || b === 'ALL') return 'ALL';
  return new Set([...a, ...b]);
}
const inSet = (set: ProjectSet, id: string) => set === 'ALL' || set.has(id);
const projectFilter = (set: ProjectSet) => (set === 'ALL' ? {} : { projectId: { in: [...set] } });

@Controller()
export class DeliveryTicketsController {
  constructor(private readonly prisma: PrismaService) {}

  private seesPrice(me: UserContext): boolean {
    return canAnywhere(me, 'DON_GIA_NOI_BO_XEM');
  }

  private requireRecord(me: UserContext): void {
    if (!canAnywhere(me, 'TRAM_TRON_GHI')) throw new ForbiddenException('Bạn không có quyền lập vé giao, phiếu cân (cần quyền TRAM_TRON_GHI).');
  }

  // ---------------------------------------------------------------- Phiếu cân

  /** Lập phiếu cân (số phiếu duy nhất theo cân). Khối lượng hàng = tổng − bì. Cân hết hạn kiểm định chỉ cảnh báo (PL-55). */
  @Post('phieu-can')
  async createWeighTicket(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!canAnywhere(me, 'TRAM_TRON_GHI') && !canAnywhere(me, 'CHUYEN_XE_GHI')) throw new ForbiddenException('Bạn không có quyền lập phiếu cân (cần quyền TRAM_TRON_GHI hoặc CHUYEN_XE_GHI).');
    const input = parseInput(WeighInput, body);
    const net = netWeight(input.canVao, input.canRa);
    const problems: string[] = [];
    if (net === null) problems.push('Khối lượng cân ra (bì) lớn hơn cân vào (tổng).');
    if (!input.xeMayId && !input.bienSoXe) problems.push('Phải chọn xe (máy) hoặc ghi biển số xe ngoài.');
    const [scale, vehicle, carrier, material] = await Promise.all([
      this.prisma.machine.findUnique({ where: { id: input.canMayId }, select: { id: true, code: true } }),
      input.xeMayId ? this.prisma.machine.findUnique({ where: { id: input.xeMayId }, select: { id: true } }) : null,
      input.donViVanTaiId ? this.prisma.partner.findUnique({ where: { id: input.donViVanTaiId }, select: { id: true } }) : null,
      input.vatTuId ? this.prisma.material.findUnique({ where: { id: input.vatTuId }, select: { id: true } }) : null,
    ]);
    if (!scale) problems.push('Cân không có trong danh mục máy.');
    if (input.xeMayId && !vehicle) problems.push('Xe không có trong danh mục máy.');
    if (input.donViVanTaiId && !carrier) problems.push('Đơn vị vận tải không có trong danh mục đối tác.');
    if (input.vatTuId && !material) problems.push('Vật tư không có trong danh mục.');
    if (problems.length) throw new BadRequestException({ message: 'Dữ liệu không hợp lệ.', chiTiet: problems });
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const created = await tx.weighTicket.create({
          data: {
            number: input.so, scaleMachineId: input.canMayId, vehicleMachineId: input.xeMayId ?? null, vehiclePlate: input.bienSoXe ?? null, carrierId: input.donViVanTaiId ?? null,
            materialId: input.vatTuId ?? null, grossQuantity: formatQuantity(input.canVao), tareQuantity: formatQuantity(input.canRa), netQuantity: formatQuantity(net!),
            inAt: input.gioVao ? new Date(input.gioVao) : null, outAt: input.gioRa ? new Date(input.gioRa) : null, source: input.nguon ?? 'NHAP_TAY', createdById: me.userId,
          },
        });
        await writeAudit(tx, { entityType: 'WeighTicket', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: created });
        return created;
      });
      return { ...this.weighView(row), canhBao: await this.scaleWarnings(row.scaleMachineId, vietnamDayOf(row.outAt ?? row.inAt ?? row.createdAt)) };
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException(`Số phiếu "${input.so}" đã có ở cân ${scale!.code}.`);
      throw error;
    }
  }

  @Get('phieu-can/:id')
  async weighDetail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    if (!canAnywhere(me, 'TRAM_TRON_XEM') && !canAnywhere(me, 'TRAM_TRON_GHI') && !canAnywhere(me, 'CHUYEN_XE_GHI')) throw new ForbiddenException('Bạn không có quyền xem phiếu cân.');
    const row = await this.prisma.weighTicket.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy phiếu cân.');
    return { ...this.weighView(row), canhBao: await this.scaleWarnings(row.scaleMachineId, vietnamDayOf(row.outAt ?? row.inAt ?? row.createdAt)) };
  }

  /** PL-55 (đề xuất, CHUA-DOI-CHIEU): cân chưa có kiểm định hoặc kiểm định hết hạn tại ngày cân → cảnh báo, không chặn. */
  private async scaleWarnings(scaleId: string, day: Date): Promise<{ ma: string; mucDo: 'CANH_BAO'; noiDung: string }[]> {
    const last = await this.prisma.equipmentInspection.findFirst({ where: { machineId: scaleId, result: 'DAT', inspectedDate: { lte: day } }, orderBy: { expiryDate: 'desc' }, select: { expiryDate: true } });
    if (last && last.expiryDate.getTime() >= day.getTime()) return [];
    const noiDung = last
      ? `Cân hết hạn kiểm định từ ngày ${vnDate(last.expiryDate)}: phương tiện đo dùng trong giao nhận phải được kiểm định, hiệu chuẩn (đề xuất PL-55, chưa đối chiếu văn bản).`
      : 'Cân chưa có kết quả kiểm định đạt: phương tiện đo dùng trong giao nhận phải được kiểm định, hiệu chuẩn (đề xuất PL-55, chưa đối chiếu văn bản).';
    return [{ ma: 'PL-55', mucDo: 'CANH_BAO', noiDung }];
  }

  // ---------------------------------------------------------------- Vé giao

  /**
   * Lập vé giao (MIX-02). Gửi lại cùng số vé / cùng mã yêu cầu trả lại vé đã có. Khối lượng xuất = tổng khối lượng lấy từ các mẻ;
   * các mẻ cùng trạm, cùng mã cấp phối, còn đủ khối lượng chưa lên vé.
   */
  @Post('tram-tron/:id/ve-giao')
  async createTicket(@CurrentUser() me: UserContext, @Param('id') plantId: string, @Body() body: unknown) {
    this.requireRecord(me);
    const plant = await this.prisma.mixingPlant.findUnique({ where: { id: plantId } });
    if (!plant) throw new NotFoundException('Không tìm thấy trạm trộn.');
    const input = parseInput(TicketInput, body);
    const config = await mixingConfig(this.prisma);
    // Gửi lại: trả vé đã có trước mọi kiểm tra khác (mẻ đã lên vé lần trước sẽ "không còn đủ").
    const again = await this.existingTicket(plantId, input.so ?? null, input.maYeuCau ?? null);
    if (again) return this.resend(me, again, input);
    if (config.soVe === 'IN_SAN' && !input.so) throw new BadRequestException('Cấu hình trạm trộn dùng số vé in sẵn: phải ghi số vé.');
    const prepared = await this.validateTicket(plantId, input);
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        // Khóa trạm: cấp số tự tăng và kiểm khối lượng còn lại của mẻ không chạy chéo với vé khác của cùng trạm.
        await tx.$queryRaw`SELECT id FROM "MixingPlant" WHERE id = ${plantId}::uuid FOR UPDATE`;
        const taken = await tx.deliveryTicketBatch.groupBy({ by: ['batchId'], where: { batchId: { in: prepared.batches.map((b) => b.id) }, ticket: { status: { not: 'HUY' } } }, _sum: { quantity: true } });
        const takenOf = new Map(taken.map((t) => [t.batchId, t._sum.quantity ? qtyOf(t._sum.quantity) : 0n]));
        const short = prepared.batches.filter((b) => batchRemaining(b.quantity, [takenOf.get(b.id) ?? 0n]) < b.take);
        if (short.length) throw new BadRequestException({ message: 'Dữ liệu không hợp lệ.', chiTiet: short.map((b) => `Mẻ số ${b.number} chỉ còn ${formatQuantity(batchRemaining(b.quantity, [takenOf.get(b.id) ?? 0n]))} chưa lên vé.`) });
        const number = input.so ?? (await this.nextNumber(tx as unknown as PrismaService, plantId));
        const created = await tx.deliveryTicket.create({
          data: {
            plantId, number, clientKey: input.maYeuCau ?? null, designCode: prepared.designCode, unit: prepared.unit,
            vehicleMachineId: input.xeMayId ?? null, vehiclePlate: input.bienSoXe ?? null, driverWorkerId: input.taiXeCongNhanId ?? null, driverName: input.tenTaiXe ?? null,
            departedAt: prepared.departedAt, issueDay: vietnamDayOf(prepared.departedAt), projectId: input.duAnId, wbsNodeId: input.hangMucId ?? null, location: input.viTri ?? null,
            boqLineKey: input.dongBoq ?? null, quantity: formatQuantity(prepared.total), sampleCode: input.maMauThiNghiem ?? null, subcontractId: input.hopDongThauPhuId ?? null,
            note: input.ghiChu ?? null, createdById: me.userId,
            batches: { create: prepared.batches.map((b) => ({ batchId: b.id, quantity: formatQuantity(b.take) })) },
          },
        });
        if (input.phieuCanId) {
          // EQP-04: một phiếu cân chỉ gắn một vé giao hoặc một chuyến xe.
          const linked = await tx.weighTicket.updateMany({ where: { id: input.phieuCanId, usedById: null }, data: { usedByKind: 'VE_GIAO', usedById: created.id } });
          if (linked.count !== 1) throw new ConflictException('Phiếu cân này đã gắn với một vé giao hoặc chuyến xe khác.');
          await tx.deliveryTicket.update({ where: { id: created.id }, data: { weighTicketId: input.phieuCanId } });
        }
        await writeAudit(tx, { entityType: 'DeliveryTicket', entityId: created.id, action: 'TAO', projectId: input.duAnId, userId: me.userId, after: { ...created, me: prepared.batches.map((b) => ({ meId: b.id, khoiLuong: formatQuantity(b.take) })) } });
        return created.id;
      });
      return { ...(await this.ticketView(me, (await this.ticketRow(id))!)), daCo: false };
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        // Hai lần gửi cùng lúc: lần sau gặp ràng buộc duy nhất → trả vé lần trước đã ghi.
        const winner = await this.existingTicket(plantId, input.so ?? null, input.maYeuCau ?? null);
        if (winner) return this.resend(me, winner, input);
        throw new ConflictException('Phiếu cân này đã gắn với một vé giao khác.');
      }
      throw error;
    }
  }

  private async existingTicket(plantId: string, number: string | null, clientKey: string | null) {
    const or = [...(number ? [{ number }] : []), ...(clientKey ? [{ clientKey }] : [])];
    if (!or.length) return null;
    const found = await this.prisma.deliveryTicket.findFirst({ where: { plantId, OR: or }, select: { id: true } });
    return found ? this.ticketRow(found.id) : null;
  }

  /** Vé đã có: cùng dự án và cùng khối lượng thì là gửi lại → trả vé cũ; khác thì số vé đã dùng cho vé khác. */
  private async resend(me: UserContext, row: TicketRow, input: z.infer<typeof TicketInput>) {
    const total = input.me.reduce((s, b) => s + b.khoiLuong, 0n);
    if (row.projectId !== input.duAnId || qtyOf(row.quantity) !== total) {
      throw new ConflictException(`Số vé "${row.number}" (hoặc mã yêu cầu) đã dùng cho một vé khác của trạm này.`);
    }
    return { ...(await this.ticketView(me, row)), daCo: true };
  }

  private async nextNumber(db: PrismaService, plantId: string): Promise<string> {
    const rows = await db.$queryRaw<{ max: bigint | null }[]>`SELECT MAX(CAST("number" AS BIGINT)) AS max FROM "DeliveryTicket" WHERE "plantId" = ${plantId}::uuid AND "number" ~ '^[0-9]{1,15}$'`;
    return String((rows[0]?.max ?? 0n) + 1n).padStart(6, '0');
  }

  private async validateTicket(plantId: string, input: z.infer<typeof TicketInput>) {
    const problems: string[] = [];
    const ids = input.me.map((b) => b.meId);
    if (new Set(ids).size !== ids.length) problems.push('Một mẻ chỉ ghi một lần trên vé.');
    const [batches, project, wbs, contract, vehicle, driver, weigh] = await Promise.all([
      this.prisma.mixBatch.findMany({ where: { id: { in: ids } }, include: { design: { select: { code: true, unit: true } } } }),
      this.prisma.project.findUnique({ where: { id: input.duAnId }, select: { id: true } }),
      input.hangMucId ? this.prisma.wbsNode.findUnique({ where: { id: input.hangMucId }, select: { projectId: true } }) : null,
      input.hopDongThauPhuId ? this.prisma.contract.findUnique({ where: { id: input.hopDongThauPhuId }, select: { projectId: true, direction: true } }) : null,
      input.xeMayId ? this.prisma.machine.findUnique({ where: { id: input.xeMayId }, select: { id: true } }) : null,
      input.taiXeCongNhanId ? this.prisma.worker.findUnique({ where: { id: input.taiXeCongNhanId }, select: { id: true } }) : null,
      input.phieuCanId ? this.prisma.weighTicket.findUnique({ where: { id: input.phieuCanId }, select: { usedById: true } }) : null,
    ]);
    if (batches.length !== ids.length || batches.some((b) => b.plantId !== plantId)) problems.push('Có mẻ trộn không thuộc trạm này.');
    const codes = new Set(batches.map((b) => b.design.code));
    if (codes.size > 1) problems.push('Các mẻ trên một vé phải cùng một cấp phối (sản phẩm).');
    if (!project) problems.push('Dự án nhận không tồn tại.');
    if (input.hangMucId && wbs?.projectId !== input.duAnId) problems.push('Hạng mục không thuộc dự án nhận.');
    if (input.hopDongThauPhuId && (contract?.projectId !== input.duAnId || contract?.direction !== 'GIAO_THAU')) problems.push('Hợp đồng cấp hộ phải là hợp đồng giao thầu của dự án nhận.');
    if (input.xeMayId && !vehicle) problems.push('Xe không có trong danh mục máy.');
    if (input.taiXeCongNhanId && !driver) problems.push('Tài xế không có trong danh mục công nhân.');
    if (!input.xeMayId && !input.bienSoXe) problems.push('Phải chọn xe (máy) hoặc ghi biển số xe ngoài.');
    if (input.phieuCanId && !weigh) problems.push('Phiếu cân không tồn tại.');
    if (input.phieuCanId && weigh?.usedById) problems.push('Phiếu cân này đã gắn với một vé giao hoặc chuyến xe khác.');
    if (problems.length) throw new BadRequestException({ message: 'Dữ liệu không hợp lệ.', chiTiet: problems });
    const byId = new Map(batches.map((b) => [b.id, b]));
    return {
      designCode: batches[0]!.design.code,
      unit: batches[0]!.design.unit,
      departedAt: new Date(input.gioDi),
      total: input.me.reduce((s, b) => s + b.khoiLuong, 0n),
      batches: input.me.map((b) => ({ id: b.meId, number: byId.get(b.meId)!.number, quantity: qtyOf(byId.get(b.meId)!.quantity), take: b.khoiLuong })),
    };
  }

  /** Vé của một trạm (mọi dự án người xem được thấy), lọc theo ngày xuất. */
  @Get('tram-tron/:id/ve-giao')
  async listByPlant(@CurrentUser() me: UserContext, @Param('id') plantId: string, @Query('ngay') day?: string) {
    const set = this.requireTicketView(me);
    const on = day ? parseInput(zDate, day) : null;
    const rows = await this.prisma.deliveryTicket.findMany({ where: { plantId, ...projectFilter(set), ...(on ? { issueDay: on } : {}) }, include: this.ticketInclude(), orderBy: [{ departedAt: 'desc' }] });
    return this.ticketViews(me, rows);
  }

  /** Vé tới một dự án (điện thoại công trường: "vé đang đến dự án mình" — trạng thái DA_XUAT). */
  @Get('du-an/:id/ve-giao')
  async listByProject(@CurrentUser() me: UserContext, @Param('id') projectId: string, @Query('trangThai') status?: string) {
    if (!can(me, 'TRAM_TRON_XEM', projectId) && !can(me, 'TRAM_TRON_NHAN', projectId)) throw new ForbiddenException('Bạn không có quyền xem vé giao của dự án này.');
    const st = status ? parseInput(z.enum(['DA_XUAT', 'DA_NHAN', 'NHAN_THIEU', 'HUY']), status) : undefined;
    const rows = await this.prisma.deliveryTicket.findMany({ where: { projectId, ...(st ? { status: st } : {}) }, include: this.ticketInclude(), orderBy: [{ departedAt: 'desc' }] });
    return this.ticketViews(me, rows);
  }

  @Get('ve-giao/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const set = this.requireTicketView(me);
    const row = await this.ticketRow(id);
    if (!row || !inSet(set, row.projectId)) throw new NotFoundException('Không tìm thấy vé giao.');
    return this.ticketView(me, row);
  }

  /** Công trường xác nhận khối lượng nhận và loại. Trong cùng giao dịch: ghi sổ chi phí TRAM_TRON hoặc khoản cấp hộ thầu phụ. */
  @Post('ve-giao/:id/nhan')
  async receive(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const before = await this.ticketRow(id);
    if (!before || !inSet(ticketProjects(me), before.projectId)) throw new NotFoundException('Không tìm thấy vé giao.');
    if (!can(me, 'TRAM_TRON_NHAN', before.projectId)) throw new ForbiddenException('Bạn không có quyền xác nhận nhận vé giao ở dự án này (cần quyền TRAM_TRON_NHAN).');
    if (before.status !== 'DA_XUAT') throw new ConflictException('Vé đã được xác nhận nhận hoặc đã hủy.');
    const input = parseInput(ReceiveInput, body);
    const rejected = input.khoiLuongLoai ?? 0n;
    if (rejected > 0n && !input.lyDoLoai) throw new BadRequestException('Có khối lượng loại thì phải chọn lý do (trả về, hỏng, quá giờ, khác).');
    const outcome = receiveOutcome(qtyOf(before.quantity), input.khoiLuongNhan, rejected);
    if ('error' in outcome) throw new BadRequestException(outcome.error);
    const now = new Date();
    const receivedDay = vietnamDayOf(now);
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.deliveryTicket.updateMany({
        where: { id, status: 'DA_XUAT' },
        data: {
          status: outcome.status, receivedQuantity: formatQuantity(input.khoiLuongNhan), rejectedQuantity: formatQuantity(rejected), rejectReason: rejected > 0n ? input.lyDoLoai! : null,
          rejectNote: input.ghiChuLoai ?? null, receivedById: me.userId, receivedAt: now, receivedDay, arrivedAt: input.gioDen ? new Date(input.gioDen) : now,
        },
      });
      if (changed.count !== 1) throw new ConflictException('Vé vừa được người khác xác nhận hoặc hủy.');
      if (before.subcontractId) await syncDraftPeriodsOfSubcontract(tx as unknown as ScopedPrisma, before.subcontractId, me.userId);
      else await syncCostDocument(tx as unknown as PrismaService, 'VE_GIAO', id, me.userId);
      await writeAudit(tx, {
        entityType: 'DeliveryTicket', entityId: id, action: 'NHAN', projectId: before.projectId, userId: me.userId,
        before: { trangThai: before.status }, after: { trangThai: outcome.status, nhan: formatQuantity(input.khoiLuongNhan), loai: formatQuantity(rejected), lyDoLoai: input.lyDoLoai ?? null, thieu: formatQuantity(outcome.shortfall) },
      });
    });
    return this.ticketView(me, (await this.ticketRow(id))!);
  }

  /** Hủy vé chưa nhận (trạm lập nhầm). Phiếu cân đã gắn được trả lại để gắn vé khác; khối lượng mẻ được trả lại. */
  @Post('ve-giao/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireRecord(me);
    const before = await this.ticketRow(id);
    if (!before) throw new NotFoundException('Không tìm thấy vé giao.');
    if (before.status !== 'DA_XUAT') throw new ConflictException('Chỉ hủy được vé chưa xác nhận nhận.');
    const input = parseInput(CancelInput, body);
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.deliveryTicket.updateMany({ where: { id, status: 'DA_XUAT' }, data: { status: 'HUY', cancelReason: input.lyDo, weighTicketId: null } });
      if (changed.count !== 1) throw new ConflictException('Vé vừa được người khác xác nhận hoặc hủy.');
      if (before.weighTicketId) await tx.weighTicket.updateMany({ where: { id: before.weighTicketId, usedById: id }, data: { usedByKind: null, usedById: null } });
      await writeAudit(tx, { entityType: 'DeliveryTicket', entityId: id, action: 'HUY', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'HUY', lyDo: input.lyDo } });
    });
    return this.ticketView(me, (await this.ticketRow(id))!);
  }

  // ---------------------------------------------------------------- Đối chiếu trạm – công trường

  /** Theo ngày, trạm, sản phẩm: sản xuất (mẻ), xuất (vé); theo dự án: nhận, loại, chưa xác nhận, chênh (nhận thiếu). */
  @Get('doi-chieu-tram-tron')
  async reconciliation(@CurrentUser() me: UserContext, @Query() query: Record<string, string>) {
    const set = this.requireTicketView(me);
    const q = parseInput(ReconQuery, query);
    if (q.denNgay < q.tuNgay) throw new BadRequestException('Ngày cuối trước ngày đầu.');
    if (q.duAnId && !inSet(set, q.duAnId)) throw new ForbiddenException('Bạn không có quyền xem vé giao của dự án này.');
    const range = { gte: q.tuNgay, lte: q.denNgay };
    const [batches, tickets, plants] = await Promise.all([
      this.prisma.mixBatch.findMany({ where: { mixDay: range, ...(q.tramId ? { plantId: q.tramId } : {}) }, select: { mixDay: true, plantId: true, quantity: true, design: { select: { code: true } } } }),
      this.prisma.deliveryTicket.findMany({ where: { issueDay: range, ...(q.tramId ? { plantId: q.tramId } : {}) }, select: { issueDay: true, plantId: true, designCode: true, projectId: true, status: true, quantity: true, receivedQuantity: true, rejectedQuantity: true, number: true, id: true } }),
      this.prisma.mixingPlant.findMany({ select: { id: true, code: true, name: true } }),
    ]);
    const visible = (projectId: string) => inSet(set, projectId) && (!q.duAnId || projectId === q.duAnId);
    const rows = reconcile(
      batches.map((b) => ({ day: iso(b.mixDay)!, plantId: b.plantId, designCode: b.design.code, quantity: qtyOf(b.quantity) })),
      tickets.map((t) => ({ day: iso(t.issueDay)!, plantId: t.plantId, designCode: t.designCode, projectId: t.projectId, status: t.status, quantity: qtyOf(t.quantity), received: t.receivedQuantity ? qtyOf(t.receivedQuantity) : null, rejected: t.rejectedQuantity ? qtyOf(t.rejectedQuantity) : null })),
      visible,
    ).filter((r) => !q.duAnId || r.duAn.length > 0);
    const plantOf = new Map(plants.map((p) => [p.id, p]));
    const projectIds = [...new Set(rows.flatMap((r) => r.duAn.map((p) => p.projectId)))];
    const projects = projectIds.length ? await this.prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, code: true, name: true } }) : [];
    const projectOf = new Map(projects.map((p) => [p.id, p]));
    const f = formatQuantity;
    return {
      tuNgay: iso(q.tuNgay), denNgay: iso(q.denNgay),
      dong: rows.map((r) => ({
        ngay: r.day, tramId: r.plantId, maTram: plantOf.get(r.plantId)?.code ?? null, maCapPhoi: r.designCode, sanXuat: f(r.sanXuat), xuat: f(r.xuat), chuaLenVe: f(r.chuaLenVe),
        duAn: r.duAn.map((p) => ({ duAnId: p.projectId, maDuAn: projectOf.get(p.projectId)?.code ?? null, tenDuAn: projectOf.get(p.projectId)?.name ?? null, soVe: p.soVe, xuat: f(p.xuat), nhan: f(p.nhan), loai: f(p.loai), chuaXacNhan: f(p.chuaXacNhan), soVeChuaXacNhan: p.soVeChuaXacNhan, chenh: f(p.chenh), soVeNhanThieu: p.soVeNhanThieu })),
      })),
      veNhanThieu: tickets
        .filter((t) => t.status === 'NHAN_THIEU' && visible(t.projectId))
        .map((t) => ({ id: t.id, so: t.number, ngay: iso(t.issueDay), duAnId: t.projectId, xuat: f(qtyOf(t.quantity)), nhan: f(qtyOf(t.receivedQuantity!)), loai: f(qtyOf(t.rejectedQuantity!)), thieu: f(qtyOf(t.quantity) - qtyOf(t.rejectedQuantity!) - qtyOf(t.receivedQuantity!)) })),
      ghiChu: 'Chênh = xuất − loại − nhận của vé đã xác nhận (lớn hơn 0 là nhận thiếu). Vé chưa xác nhận tính riêng ở cột "chưa xác nhận". Vé đã hủy không tính.',
    };
  }

  // ---------------------------------------------------------------- Nhật ký: "Lấy từ vé giao"

  /** Gợi ý dòng vật tư đưa vào sử dụng của nhật ký từ vé đã nhận cùng ngày ở dự án (sửa được trước khi lưu nhật ký). */
  @Get('du-an/:id/nhat-ky/lay-tu-ve-giao')
  async diarySuggestion(@CurrentUser() me: UserContext, @Param('id') projectId: string, @Query('ngay') day?: string) {
    if (!can(me, 'NHAT_KY_LAP', projectId) && !can(me, 'TRAM_TRON_NHAN', projectId)) throw new ForbiddenException('Bạn không có quyền lập nhật ký của dự án này.');
    const on = parseInput(zDate, day ?? '');
    const tickets = await this.prisma.deliveryTicket.findMany({ where: { projectId, receivedDay: on, status: { in: ['DA_NHAN', 'NHAN_THIEU'] } }, orderBy: [{ receivedAt: 'asc' }] });
    const names = tickets.length ? await this.prisma.mixDesign.findMany({ where: { OR: tickets.map((t) => ({ plantId: t.plantId, code: t.designCode })) }, select: { plantId: true, code: true, productName: true, version: true }, orderBy: { version: 'desc' } }) : [];
    const nameOf = (plantId: string, code: string) => names.find((n) => n.plantId === plantId && n.code === code)?.productName ?? code;
    const rows = diaryMaterialsFromTickets(tickets.map((t) => ({ number: t.number, designCode: t.designCode, productName: nameOf(t.plantId, t.designCode), unit: t.unit, received: qtyOf(t.receivedQuantity!) })));
    return { ngay: iso(on), soVe: tickets.length, vatTu: rows.map((r) => ({ ten: r.ten, khoiLuong: formatQuantity(r.khoiLuong), donVi: r.donVi, soLo: r.soLo })) };
  }

  // ---------------------------------------------------------------- Đọc và trình bày

  private requireTicketView(me: UserContext): ProjectSet {
    const set = ticketProjects(me);
    if (set !== 'ALL' && set.size === 0 && !canAnywhere(me, 'TRAM_TRON_GHI')) throw new ForbiddenException('Bạn không có quyền xem vé giao (cần quyền TRAM_TRON_XEM).');
    return set;
  }

  private ticketInclude() {
    return { batches: { include: { batch: { select: { number: true } } } }, plant: { select: { code: true, name: true } } } as const;
  }

  async ticketRow(id: string) {
    return this.prisma.deliveryTicket.findUnique({ where: { id }, include: this.ticketInclude() });
  }

  private async ticketViews(me: UserContext, rows: TicketRow[]) {
    const out = [];
    for (const r of rows) out.push(await this.ticketView(me, r));
    return out;
  }

  private async ticketView(me: UserContext, t: TicketRow) {
    const seesPrice = this.seesPrice(me);
    let donGia: bigint | null = null;
    let thanhTien: bigint | null = null;
    if (seesPrice && t.receivedDay && t.receivedQuantity && t.status !== 'HUY') {
      const price = transferPriceAt(await this.prisma.mixTransferPrice.findMany({ where: { plantId: t.plantId, designCode: t.designCode } }), t.receivedDay);
      donGia = price?.unitPrice ?? null;
      thanhTien = ticketAmount(qtyOf(t.receivedQuantity), donGia);
    }
    const config = await mixingConfig(this.prisma);
    const canhBao: string[] = [];
    const arrived = t.arrivedAt;
    if (config.gioToiDaDenCongTruong !== null && arrived && arrived.getTime() - t.departedAt.getTime() > config.gioToiDaDenCongTruong * 3_600_000) {
      canhBao.push(`Thời gian từ trạm đến công trường vượt ${config.gioToiDaDenCongTruong} giờ theo cấu hình trạm trộn.`);
    }
    return {
      id: t.id, tramId: t.plantId, maTram: t.plant.code, so: t.number, maCapPhoi: t.designCode, donVi: t.unit,
      me: t.batches.map((b) => ({ meId: b.batchId, soMe: b.batch.number, khoiLuong: qtyText(b.quantity) })),
      xeMayId: t.vehicleMachineId, bienSoXe: t.vehiclePlate, taiXeCongNhanId: t.driverWorkerId, tenTaiXe: t.driverName, phieuCanId: t.weighTicketId,
      gioDi: t.departedAt, ngay: iso(t.issueDay), gioDen: t.arrivedAt, duAnId: t.projectId, hangMucId: t.wbsNodeId, viTri: t.location, dongBoq: t.boqLineKey,
      khoiLuongXuat: qtyText(t.quantity), khoiLuongNhan: qtyText(t.receivedQuantity), khoiLuongLoai: qtyText(t.rejectedQuantity),
      lyDoLoai: t.rejectReason, tenLyDoLoai: t.rejectReason ? REJECT_LABELS[t.rejectReason] : null, ghiChuLoai: t.rejectNote,
      nguoiNhanId: t.receivedById, thoiDiemNhan: t.receivedAt, ngayNhan: iso(t.receivedDay), maMauThiNghiem: t.sampleCode, hopDongThauPhuId: t.subcontractId,
      trangThai: t.status, lyDoHuy: t.cancelReason, ghiChu: t.note,
      // Che (docs/51 mục M16.5): chỉ người có DON_GIA_NOI_BO_XEM thấy đơn giá chuyển nội bộ và tiền.
      donGia, thanhTien,
      canhBao,
    };
  }

  private weighView(w: { id: string; number: string; scaleMachineId: string; vehicleMachineId: string | null; vehiclePlate: string | null; carrierId: string | null; materialId: string | null; grossQuantity: { toFixed(n: number): string }; tareQuantity: { toFixed(n: number): string }; netQuantity: { toFixed(n: number): string }; inAt: Date | null; outAt: Date | null; source: string; usedByKind: string | null; usedById: string | null }) {
    return {
      id: w.id, so: w.number, canMayId: w.scaleMachineId, xeMayId: w.vehicleMachineId, bienSoXe: w.vehiclePlate, donViVanTaiId: w.carrierId, vatTuId: w.materialId,
      canVao: w.grossQuantity.toFixed(4), canRa: w.tareQuantity.toFixed(4), khoiLuongHang: w.netQuantity.toFixed(4), gioVao: w.inAt, gioRa: w.outAt, nguon: w.source,
      daGanVoi: w.usedById ? { loai: w.usedByKind, id: w.usedById } : null,
    };
  }
}
