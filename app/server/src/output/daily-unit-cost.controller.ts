// M21-5 (docs/54 mục 4.4, 4.10; kiểm thử M21 số 8, 9, 10): API giá thành theo ngày, lệnh dựng lại, tiến trình tính theo giờ cấu hình.
// - Xem (DU_AN_XEM qua lớp lọc phạm vi dự án): khối lượng, giờ công, giờ máy, vật tư, hao phí trên đơn vị và so định mức của ngày và lũy kế
//   đến ngày. Tiền (nhân công, máy, vật tư, đơn giá trực tiếp, dự toán, tiền lệch, mức lệch đơn giá) chỉ cho người có CHI_PHI_XEM; người
//   khác nhận `null` (chỉ huy trưởng thấy hao phí, không thấy tiền).
// - Màn hình ghi rõ đây là "giá thành trực tiếp tự làm": thầu phụ, máy thuê, chi phí chung không vào.
// - Dựng lại: so được với quyền xem dự án; ghi đè bảng cần NANG_SUAT_SUA.
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Logger, OnModuleDestroy, OnModuleInit, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { projectOr404 } from '../fieldwork/fieldwork-queries.js';
import { formatQuantity, type Money } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { dailyFlags, evaluateDaily, maskEvaluation } from './daily-unit-cost-calc.js';
import { fromStored, lineInfos, normResolver, rebuildDailyUnitCost, runDailyUnitCostForDay, todayVn, type DailyRow, type LineInfo } from './daily-unit-cost.js';
import { outputConfig } from './output-config.js';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (text: string) => new Date(`${text}T00:00:00.000Z`);
const LABEL = 'Giá thành trực tiếp tự làm (nhân công, máy của 368, vật tư xuất kho) — không gồm thầu phụ, máy thuê, chi phí chung. Số quản trị, không phải số kế toán.';
const hoursText = (minutes: number) => formatQuantity(BigInt(Math.round((minutes * 10_000) / 60)));

const RebuildInput = z.object({ tuNgay: zDate, denNgay: zDate, ghi: z.boolean().default(false) }).strict()
  .refine((v) => v.denNgay.getTime() >= v.tuNgay.getTime(), 'Đến ngày phải sau hoặc bằng từ ngày.')
  .refine((v) => v.denNgay.getTime() - v.tuNgay.getTime() <= 366 * 86_400_000, 'Mỗi lần dựng lại tối đa 366 ngày.');

/** Cộng các dòng ngày của một dòng BOQ thành lũy kế (cùng phép tính trên tổng). */
function sumRows(rows: readonly DailyRow[]) {
  const machines = new Map<string, number>();
  const materials = new Map<string, bigint>();
  let quantity = 0n, standardQuantity = 0n, laborMinutes = 0, workdays = 0n, laborAmount: Money = 0n, machineAmount: Money = 0n, materialAmount: Money = 0n;
  for (const r of rows) {
    quantity += r.quantity;
    standardQuantity += r.standardQuantity;
    laborMinutes += r.laborMinutes;
    workdays += r.workdays;
    laborAmount += r.laborAmount;
    machineAmount += r.machineAmount;
    materialAmount += r.materialAmount;
    for (const m of r.machineMinutes) machines.set(m.loaiMay, (machines.get(m.loaiMay) ?? 0) + m.phut);
    for (const m of r.materials) materials.set(m.vatTuId, (materials.get(m.vatTuId) ?? 0n) + BigInt(m.soLuong.replace('.', '')));
  }
  for (const [id, q] of materials) if (q === 0n) materials.delete(id);
  return { quantity, standardQuantity, laborMinutes, workdays, machines, materials, laborAmount, machineAmount, materialAmount };
}

@Controller()
export class DailyUnitCostController {
  constructor(private readonly prisma: PrismaService) {}

  private view(r: DailyRow, money: boolean, info: LineInfo | undefined, materialNames: Map<string, string>) {
    return {
      ngay: r.date,
      dongBoq: { lineKey: r.boqLineKey, ma: info?.code ?? null, noiDung: info?.description ?? null, donVi: info?.unit ?? null },
      hopDongId: r.contractId, hangMucId: r.wbsNodeId, loaiCongViecId: r.workTypeId, donViChuan: info?.standardUnit ?? info?.unit ?? null,
      khoiLuong: formatQuantity(r.quantity), khoiLuongChuan: formatQuantity(r.standardQuantity),
      gioCong: hoursText(r.laborMinutes), cong: formatQuantity(r.workdays),
      gioMay: r.machineMinutes.map((m) => ({ loaiMay: m.loaiMay, gio: hoursText(m.phut) })),
      vatTu: r.materials.map((m) => ({ vatTuId: m.vatTuId, ten: materialNames.get(m.vatTuId) ?? null, soLuong: m.soLuong })),
      tienNhanCong: money ? r.laborAmount : null, tienMay: money ? r.machineAmount : null, tienVatTu: money ? r.materialAmount : null,
      tongTien: money ? r.laborAmount + r.machineAmount + r.materialAmount : null,
      co: r.flags,
      danhGia: maskEvaluation(r.evaluation, money),
      mucHaoPhi: r.consumptionLevel,
      mucDonGia: money ? r.costLevel : null,
    };
  }

  private async materialNames(scoped: ScopedPrisma, rows: readonly DailyRow[]) {
    const ids = [...new Set(rows.flatMap((r) => r.materials.map((m) => m.vatTuId)))];
    return new Map(ids.length ? (await scoped.material.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((m) => [m.id, m.name]) : []);
  }

  /** Giá thành của một ngày (mặc định hôm nay): mỗi dòng công việc có hoạt động một dòng, kèm lũy kế đến ngày đó. */
  @Get('du-an/:projectId/gia-thanh-ngay')
  async dayReport(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const dateIso = ngay ? iso(parseInput(zDate, ngay)) : todayVn();
    const money = can(me, 'CHI_PHI_XEM', projectId);
    const rows = (await scoped.dailyUnitCost.findMany({ where: { projectId, date: day(dateIso) }, orderBy: { boqLineKey: 'asc' } })).map(fromStored);
    const keys = rows.map((r) => r.boqLineKey);
    const history = keys.length ? (await scoped.dailyUnitCost.findMany({ where: { projectId, boqLineKey: { in: keys }, date: { lte: day(dateIso) } } })).map(fromStored) : [];
    // Định mức loại công việc là danh mục toàn công ty (không thuộc dự án) nên đọc bằng client hệ thống; dự án đã kiểm phạm vi ở trên.
    const infos = await lineInfos(this.prisma, projectId, keys);
    const normsFor = await normResolver(this.prisma, projectId, infos);
    const cfg = await outputConfig(this.prisma);
    const names = await this.materialNames(scoped, rows);
    const out = [];
    for (const r of rows) {
      const past = history.filter((h) => h.boqLineKey === r.boqLineKey);
      const s = sumRows(past);
      // Lũy kế: không áp ngưỡng khối lượng tối thiểu (đó là ngưỡng của một ngày lẻ); vẫn áp cờ thiếu khối lượng, thiếu giờ.
      const flags = dailyFlags({ quantity: s.quantity, laborMinutes: s.laborMinutes, machineMinutes: [...s.machines.values()].reduce((a, b) => a + b, 0), materialQuantity: [...s.materials.values()].reduce((a, q) => a + (q < 0n ? -q : q), 0n), averageQuantity: null, minimumBp: 0 });
      const cum = evaluateDaily({ ...s, machineMinutes: s.machines }, await normsFor(r.boqLineKey, dateIso), cfg, flags.length === 0);
      out.push({
        ...this.view(r, money, infos.get(r.boqLineKey), names),
        luyKe: {
          tuNgay: past.map((h) => h.date).sort()[0] ?? dateIso, soNgay: past.length,
          khoiLuong: formatQuantity(s.quantity), khoiLuongChuan: formatQuantity(s.standardQuantity), gioCong: hoursText(s.laborMinutes), cong: formatQuantity(s.workdays),
          tongTien: money ? s.laborAmount + s.machineAmount + s.materialAmount : null,
          co: flags, danhGia: maskEvaluation(cum.evaluation, money), mucHaoPhi: cum.consumptionLevel, mucDonGia: money ? cum.costLevel : null,
        },
      });
    }
    const latest = await scoped.dailyUnitCost.findFirst({ where: { projectId, date: day(dateIso) }, orderBy: { computedAt: 'desc' }, select: { computedAt: true } });
    return { ngay: dateIso, nhan: LABEL, duocXemTien: money, tinhLuc: latest?.computedAt ?? null, nguong: { vangPhanVan: cfg.nguongLechVangPhanVan, doPhanVan: cfg.nguongLechDoPhanVan }, dong: out };
  }

  /** Diễn biến theo ngày của một dòng công việc (cho biểu đồ đường hao phí) trong [tuNgay, denNgay] (mặc định 30 ngày đến hôm nay). */
  @Get('du-an/:projectId/gia-thanh-ngay/dong/:boqLineKey')
  async lineSeries(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Param('boqLineKey') boqLineKey: string, @Query('tuNgay') tuNgay?: string, @Query('denNgay') denNgay?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    parseInput(zUuid, boqLineKey);
    const to = denNgay ? iso(parseInput(zDate, denNgay)) : todayVn();
    const from = tuNgay ? iso(parseInput(zDate, tuNgay)) : iso(new Date(day(to).getTime() - 29 * 86_400_000));
    if (from > to) throw new BadRequestException('Từ ngày phải trước hoặc bằng đến ngày.');
    const money = can(me, 'CHI_PHI_XEM', projectId);
    const rows = (await scoped.dailyUnitCost.findMany({ where: { projectId, boqLineKey, date: { gte: day(from), lte: day(to) } }, orderBy: { date: 'asc' } })).map(fromStored);
    const infos = await lineInfos(scoped, projectId, [boqLineKey]);
    const names = await this.materialNames(scoped, rows);
    return { tuNgay: from, denNgay: to, nhan: LABEL, duocXemTien: money, ngay: rows.map((r) => this.view(r, money, infos.get(boqLineKey), names)) };
  }

  /** Chứng từ gốc của một ô ngày × dòng: nhật ký đã xác nhận, thẻ chấm công đã duyệt, phiếu xuất/hoàn đã ghi sổ. */
  @Get('du-an/:projectId/gia-thanh-ngay/goc')
  async sources(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay: string, @Query('dongBoq') dongBoq: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const date = parseInput(zDate, ngay);
    const key = parseInput(zUuid, dongBoq);
    const [diaries, sheets, vouchers] = await Promise.all([
      scoped.siteDiary.findMany({ where: { projectId, date, status: 'DA_XAC_NHAN', workLines: { some: { boqLineKey: key } } }, select: { id: true, date: true, shift: true, correctsDiaryId: true } }),
      scoped.timesheet.findMany({ where: { projectId, date, status: 'DA_DUYET', supersededAt: null, OR: [{ laborLines: { some: { boqLineKey: key } } }, { machineLines: { some: { boqLineKey: key } } }] }, select: { id: true, date: true, shift: true, crewId: true } }),
      scoped.stockVoucher.findMany({ where: { projectId, date, status: 'DA_GHI_SO', kind: { in: ['PHIEU_XUAT', 'PHIEU_HOAN'] }, lines: { some: { boqLineKey: key } } }, select: { id: true, number: true, kind: true, issueTarget: true } }),
    ]);
    return {
      nhatKy: diaries.map((d) => ({ id: d.id, ngay: iso(d.date), ca: d.shift, dinhChinh: Boolean(d.correctsDiaryId) })),
      theChamCong: sheets.map((s) => ({ id: s.id, ngay: iso(s.date), ca: s.shift, toId: s.crewId })),
      phieuKho: vouchers.filter((v) => v.issueTarget !== 'THAU_PHU').map((v) => ({ id: v.id, so: v.number, loai: v.kind })),
    };
  }

  /** Lệnh dựng lại (kiểm thử 9): tính từ nguồn, so với bảng; `ghi` = true thì ghi đè bảng (NANG_SUAT_SUA). */
  @Post('du-an/:projectId/gia-thanh-ngay/dung-lai')
  async rebuild(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const input = parseInput(RebuildInput, body);
    if (input.ghi && !can(me, 'NANG_SUAT_SUA', projectId)) throw new ForbiddenException('Cần quyền NANG_SUAT_SUA để ghi lại bảng giá thành ngày.');
    // Tính bằng client hệ thống (định mức loại công việc là danh mục toàn công ty); dự án đã kiểm phạm vi ở trên.
    return rebuildDailyUnitCost(this.prisma, projectId, iso(input.tuNgay), iso(input.denNgay), input.ghi);
  }
}

/** Tiến trình trong máy chủ: tới giờ cấu hình `sanLuong.gioTinhGiaThanhNgay` (mặc định 20:00) mà hôm nay chưa tính thì tính cho hôm nay. */
@Injectable()
export class DailyUnitCostJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DailyUnitCostJobsService.name);
  private timer: NodeJS.Timeout | null = null;
  private lastDay = '';

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    // Không chạy hẹn giờ khi kiểm thử; kiểm thử gọi hàm trực tiếp.
    if (process.env.VITEST || process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick().catch((e) => this.logger.error(`Tính giá thành ngày lỗi: ${String(e)}`)), 5 * 60_000);
    this.timer.unref();
  }

  private async tick(): Promise<void> {
    const now = new Date();
    const cfg = await outputConfig(this.prisma);
    const local = new Date(now.getTime() + 7 * 3_600_000);
    const today = local.toISOString().slice(0, 10);
    const [h, m] = cfg.gioTinhGiaThanhNgay.split(':').map(Number);
    if (this.lastDay === today || local.getUTCHours() * 60 + local.getUTCMinutes() < h! * 60 + m!) return;
    this.lastDay = today;
    await runDailyUnitCostForDay(this.prisma, today);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
