// M13-7 (docs/49 mục 6.2): số liệu cho màn hình "Máy thi công" mà các API của M13-4, M13-5, M13-6 chưa trả gọn.
// - `GET may-tong-quan`: dải KPI (tổng máy, đang làm, hỏng/đang sửa, máy thuê nằm không, bảo dưỡng đến hạn) và cho từng máy: dự án đang ở,
//   việc bảo dưỡng kế tiếp. Chỉ đọc lại hàm đã có (machineLastProjects, planMachineStates, máy thuê nằm không của M13-6), không công thức mới.
// - `GET may/:id/gio-may`: giờ chạy, giờ chờ theo ngày của một máy (thẻ chấm công đã duyệt còn hiệu lực), qua lớp lọc phạm vi dự án —
//   người theo dự án chỉ thấy giờ máy ở dự án mình.
// Không có số tiền nào trong hai API này.
import { BadRequestException, Controller, ForbiddenException, Get, NotFoundException, Param, Query } from '@nestjs/common';
import type { Permission } from '../access/permissions.js';
import { canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { formatQuantity } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { loadMachineConfig, machineLastProjects, planMachineStates } from './machine-service.js';
import { idleWorkingDays, dayNumber, dateOfDay } from './rental-calc.js';
import { machineUsageByDay } from './machine-rentals.controller.js';

const VIEW_PERMISSIONS: readonly Permission[] = ['CHAM_CONG_LAP', 'CHAM_CONG_DUYET', 'CHAM_CONG_XEM', 'NHAN_CONG_DANH_MUC_SUA', 'DON_GIA_NOI_BO_XEM', 'MAY_SUA', 'MAY_BAO_HONG', 'MAY_SUA_CHUA_XU_LY', 'DIEU_PHOI_SUA'];
const DAY_MS = 86_400_000;
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const STATE_ORDER = { DEN_HAN: 0, SAP_DEN_HAN: 1, CHUA_DEN_HAN: 2 } as const;
/** Khoảng tối đa của biểu đồ giờ máy (ngày) — chỉ để giới hạn tải. */
const MAX_RANGE_DAYS = 366;

@Controller()
export class MachineBoardController {
  constructor(private readonly prisma: PrismaService) {}

  private requireView(me: UserContext): void {
    if (!VIEW_PERMISSIONS.some((p) => canAnywhere(me, p))) throw new ForbiddenException('Bạn không có quyền xem máy thi công.');
  }

  @Get('may-tong-quan')
  async overview(@CurrentUser() me: UserContext) {
    this.requireView(me);
    const at = today();
    const machines = await this.prisma.machine.findMany({ select: { id: true, status: true }, take: 5000 });
    const ids = machines.map((m) => m.id);
    const [lastProjects, states, rentals, config] = await Promise.all([
      machineLastProjects(this.prisma, ids),
      planMachineStates(this.prisma, at, { machineIds: ids }),
      // Máy thuê nằm không: chỉ hợp đồng thuê của dự án người xem thấy (lớp lọc phạm vi), như trung tâm nhắc hạn của M13-6.
      this.prisma.forUser(me).machineRental.findMany({ where: { actualReturnDate: null, receivedDate: { lte: at } }, select: { id: true, machineId: true, receivedDate: true } }),
      loadMachineConfig(this.prisma),
    ]);
    const projectIds = [...new Set(lastProjects.values())];
    const projects = projectIds.length ? await this.prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, code: true, name: true } }) : [];
    const projectOf = new Map(projects.map((p) => [p.id, p]));

    let idleRented = 0;
    const idleOf = new Map<string, number>();
    for (const r of rentals) {
      const from = new Date(Math.max(r.receivedDate.getTime(), at.getTime() - 400 * DAY_MS));
      const usage = await machineUsageByDay(this.prisma, r.machineId, null, from, at);
      const idle = idleWorkingDays(r.receivedDate, at, new Set(usage.keys()));
      idleOf.set(r.machineId, idle.soNgay);
      if (idle.soNgay >= config.soNgayMayThueNamKhong) idleRented += 1;
    }

    // Việc bảo dưỡng kế tiếp của mỗi máy: cặp kế hoạch × máy gần hạn nhất (đến hạn trước, rồi sắp đến hạn, rồi còn ít ngày/giờ nhất).
    const nextOf = new Map<string, (typeof states)[number]>();
    for (const s of states) {
      const cur = nextOf.get(s.machine.id);
      if (!cur || compareStates(s.state, cur.state) < 0) nextOf.set(s.machine.id, s);
    }
    return {
      kpi: { ...machineKpi(machines, states.map((s) => ({ machineId: s.machine.id, trangThai: s.state.trangThai })), idleRented), nguongNamKhong: config.soNgayMayThueNamKhong },
      may: machines.map((m) => {
        const projectId = lastProjects.get(m.id) ?? null;
        const p = projectId ? projectOf.get(projectId) : null;
        const next = nextOf.get(m.id);
        return {
          mayId: m.id,
          duAnDangO: p ? { id: p.id, ma: p.code, ten: p.name } : null,
          ngayNamKhong: idleOf.get(m.id) ?? null,
          baoDuongKeTiep: next
            ? { keHoachId: next.plan.id, ten: next.plan.name, trangThai: next.state.trangThai, conGio: next.state.conGio !== null ? formatQuantity(next.state.conGio) : null, conNgay: next.state.conNgay, lyDo: next.state.lyDo }
            : null,
        };
      }),
      ghiChu: 'Dự án đang ở: theo điều động đã xác nhận phủ hôm nay; máy chưa có điều động thì theo lần dùng gần nhất (thẻ chấm công đã duyệt có giờ máy, lần đổ nhiên liệu).',
    };
  }

  @Get('may/:id/gio-may')
  async hours(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('tuNgay') fromText?: string, @Query('denNgay') toText?: string) {
    this.requireView(me);
    const machine = zUuid.safeParse(id).success ? await this.prisma.machine.findUnique({ where: { id }, select: { id: true, measure: true } }) : null;
    if (!machine) throw new NotFoundException('Không tìm thấy máy.');
    const to = toText ? zDate.parse(toText) : today();
    const from = fromText ? zDate.parse(fromText) : new Date(to.getTime() - 29 * DAY_MS);
    if (from > to) throw new BadRequestException('Từ ngày phải trước đến ngày.');
    if (dayNumber(to) - dayNumber(from) + 1 > MAX_RANGE_DAYS) throw new BadRequestException(`Chỉ xem được tối đa ${MAX_RANGE_DAYS} ngày một lần.`);
    const lines = await this.prisma.forUser(me).timesheetMachineLine.findMany({
      where: { machineId: id, timesheet: { status: 'DA_DUYET', supersededAt: null, date: { gte: from, lte: to } } },
      select: { runMinutes: true, idleMinutes: true, projectId: true, timesheet: { select: { date: true } } },
    });
    const byDay = new Map<number, { phutChay: number; phutCho: number }>();
    for (const l of lines) {
      const n = dayNumber(l.timesheet.date);
      const cur = byDay.get(n) ?? { phutChay: 0, phutCho: 0 };
      cur.phutChay += l.runMinutes;
      cur.phutCho += l.idleMinutes;
      byDay.set(n, cur);
    }
    const days = [];
    for (let n = dayNumber(from); n <= dayNumber(to); n += 1) days.push({ ngay: iso(dateOfDay(n)), ...(byDay.get(n) ?? { phutChay: 0, phutCho: 0 }) });
    return {
      mayId: id,
      tuNgay: iso(from),
      denNgay: iso(to),
      ngay: days,
      tongPhutChay: days.reduce((s, d) => s + d.phutChay, 0),
      tongPhutCho: days.reduce((s, d) => s + d.phutCho, 0),
      ghiChu: 'Chỉ thẻ chấm công đã duyệt, chưa bị đính chính, ở các dự án bạn được xem.',
    };
  }
}

/**
 * Dải KPI (docs/49 mục 6.2): tổng máy đang dùng (không tính ngừng dùng, đã trả), đang làm, hỏng hoặc đang sửa, số máy thuê nằm không
 * (đếm sẵn theo ngưỡng cấu hình), số máy có ít nhất một kế hoạch bảo dưỡng đến hạn.
 */
export function machineKpi(machines: readonly { id: string; status: string }[], planStates: readonly { machineId: string; trangThai: string }[], idleRented: number) {
  return {
    tongMay: machines.filter((m) => m.status !== 'NGUNG_DUNG' && m.status !== 'DA_TRA').length,
    dangLam: machines.filter((m) => m.status === 'DANG_LAM').length,
    hongDangSua: machines.filter((m) => m.status === 'HONG' || m.status === 'DANG_SUA').length,
    mayThueNamKhong: idleRented,
    baoDuongDenHan: new Set(planStates.filter((s) => s.trangThai === 'DEN_HAN').map((s) => s.machineId)).size,
  };
}

function compareStates(a: { trangThai: keyof typeof STATE_ORDER; conNgay: number | null; conGio: bigint | null }, b: typeof a): number {
  if (STATE_ORDER[a.trangThai] !== STATE_ORDER[b.trangThai]) return STATE_ORDER[a.trangThai] - STATE_ORDER[b.trangThai];
  const da = a.conNgay ?? Number.MAX_SAFE_INTEGER;
  const db = b.conNgay ?? Number.MAX_SAFE_INTEGER;
  if (da !== db) return da - db;
  const ha = a.conGio ?? BigInt(Number.MAX_SAFE_INTEGER);
  const hb = b.conGio ?? BigInt(Number.MAX_SAFE_INTEGER);
  return ha < hb ? -1 : ha > hb ? 1 : 0;
}
