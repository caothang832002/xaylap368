// M13-3 (docs/49 mục 6.1 "Bảng công tháng"): bảng công tháng của dự án — theo người (hàng là công nhân nhóm theo tổ, cột là ngày,
// ô là công) và theo dòng công việc (giờ công theo hạng mục / dòng BOQ / công việc tiến độ); xuất Excel theo bố cục riêng của phần mềm.
// - Chỉ tính thẻ ĐÃ DUYỆT còn hiệu lực (thẻ bị đính chính đã hết hiệu lực thì lấy bản đính chính).
// - Công lấy đúng số đã chốt khi duyệt (4 chữ số lẻ); cộng bằng số nguyên đã nhân 10.000, không dùng số thực. Công của dòng
//   phân bổ = phút ÷ số phút một công thẻ đã chốt, làm tròn nửa lên một lần mỗi dòng (cùng hàm `workdays` của M13-2).
// - PL-52 (CHUA-DOI-CHIEU, chỉ CANH_BAO): chỉ đánh giá khi pháp chế đã nhập ngưỡng; giờ làm thêm cộng mọi dự án như lúc gửi duyệt.
// - Không có tiền trong bảng này (đơn giá nội bộ là việc M13-9), nên bảng và tệp Excel không có cột nào phải che.
// - Giờ máy theo dòng công việc chờ M13-4 (thẻ chưa có giờ máy).
import { BadRequestException, Controller, ForbiddenException, Get, NotFoundException, Param, Query, StreamableFile } from '@nestjs/common';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeTableXlsx, type ExportColumn } from '../boq/excel.js';
import { writeAudit } from '../common/audit.js';
import { zUuid } from '../common/validation.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { hasAnyLimit, hoursText, overtimeBreaches, overtimeLimitsOf, PL52_NO_THRESHOLD, PL52_RULE_CODE, workdays } from './timesheet-calc.js';

export interface MonthWorkerRow {
  congNhanId: string;
  ma: string | null;
  hoTen: string | null;
  toDoiId: string;
  tenToDoi: string | null;
  /** Công thường theo ngày (khóa YYYY-MM-DD), dạng chuỗi 4 chữ số lẻ. Ngày không có công thì không có khóa. */
  theoNgay: Record<string, string>;
  tongCong: string;
  tongCongLamThem: string;
  tongPhutThuong: number;
  tongPhutLamThem: number;
  /** PL-52: các mức vượt (rỗng khi chưa có ngưỡng hoặc không vượt). */
  vuotPL52: string[];
}

export interface MonthLineRow {
  hangMucId: string | null;
  hangMuc: string | null;
  dongBoqKey: string | null;
  dongBoq: string | null;
  congViecTienDoId: string | null;
  congViecTienDo: string | null;
  moTa: string | null;
  phutThuong: number;
  phutLamThem: number;
  cong: string;
}

const scaled = (text: string | null | undefined) => (text ? (parseQuantity(text) ?? 0n) : 0n);

/** `thang` dạng YYYY-MM → [ngày đầu tháng, ngày đầu tháng sau) theo UTC (cột DATE). */
export function monthRange(month: string | undefined): { from: Date; to: Date; days: string[] } {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month ?? '');
  if (!m) throw new BadRequestException('Tháng phải có dạng YYYY-MM.');
  const year = Number(m[1]);
  const index = Number(m[2]) - 1;
  const from = new Date(Date.UTC(year, index, 1));
  const to = new Date(Date.UTC(year, index + 1, 1));
  const days: string[] = [];
  for (let d = new Date(from); d < to; d = new Date(d.getTime() + 86_400_000)) days.push(d.toISOString().slice(0, 10));
  return { from, to, days };
}

@Controller()
export class TimesheetReportController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  @Get('du-an/:projectId/cham-cong/bang-cong')
  async month(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('thang') month?: string) {
    return this.build(this.prisma.forUser(me), me, projectId, month);
  }

  /** Xuất Excel: `kieu=nguoi` (mặc định) hoặc `kieu=cong-viec`. */
  @Get('du-an/:projectId/cham-cong/bang-cong/xuat-excel')
  async exportMonth(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('thang') month?: string, @Query('kieu') kind?: string): Promise<StreamableFile> {
    const scoped = this.prisma.forUser(me);
    const report = await this.build(scoped, me, projectId, month);
    const byLine = kind === 'cong-viec';
    const dayLabel = (d: string) => d.slice(8, 10);
    const columns: ExportColumn[] = byLine
      ? [
          { header: 'Hạng mục', key: 'hangMuc', width: 28 },
          { header: 'Dòng BOQ', key: 'dongBoq', width: 36 },
          { header: 'Công việc tiến độ', key: 'congViecTienDo', width: 30 },
          { header: 'Mô tả', key: 'moTa', width: 30 },
          { header: 'Giờ thường', key: 'gioThuong', width: 12 },
          { header: 'Giờ làm thêm', key: 'gioLamThem', width: 12 },
          { header: 'Công', key: 'cong', width: 12 },
        ]
      : [
          { header: 'Tổ đội', key: 'tenToDoi', width: 22 },
          { header: 'Mã công nhân', key: 'ma', width: 14 },
          { header: 'Họ tên', key: 'hoTen', width: 26 },
          ...report.ngay.map((d) => ({ header: dayLabel(d), key: `d${d}`, width: 7 })),
          { header: 'Tổng công', key: 'tongCong', width: 12 },
          { header: 'Giờ làm thêm', key: 'gioLamThem', width: 12 },
          { header: 'Công làm thêm', key: 'tongCongLamThem', width: 14 },
          { header: 'PL-52 (chỉ cảnh báo)', key: 'pl52', width: 40 },
        ];
    // Công, giờ ghi dạng chữ số (chuỗi) để không đổi số khi Excel đổi sang số thực.
    const rows = byLine
      ? report.theoDongCongViec.map((l) => ({ ...l, gioThuong: hoursText(l.phutThuong), gioLamThem: hoursText(l.phutLamThem) }))
      : report.congNhan.map((w) => ({
          ...w,
          ...Object.fromEntries(Object.entries(w.theoNgay).map(([d, v]) => [`d${d}`, v])),
          gioLamThem: hoursText(w.tongPhutLamThem),
          pl52: w.vuotPL52.join('; ') || null,
        }));
    const title = `Bảng công tháng ${report.thang} ${byLine ? 'theo dòng công việc' : 'theo người'} — ${report.duAn}`;
    const buffer = await writeTableXlsx(byLine ? 'Theo cong viec' : 'Theo nguoi', title, columns, rows);
    await writeAudit(scoped, { entityType: 'Project', entityId: projectId, action: 'XUAT_EXCEL_BANG_CONG', projectId, userId: me.userId, after: { thang: report.thang, kieu: byLine ? 'cong-viec' : 'nguoi', soDong: rows.length } });
    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="bang-cong-${report.thang}${byLine ? '-theo-cong-viec' : ''}.xlsx"`,
    });
  }

  private async build(scoped: ScopedPrisma, me: UserContext, projectId: string, month: string | undefined) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true, code: true, name: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    // docs/49 mục 5: bảng công tháng cho người có quyền xem hoặc duyệt chấm công của dự án (người chỉ có quyền lập thì không).
    if (!can(me, 'CHAM_CONG_XEM', projectId) && !can(me, 'CHAM_CONG_DUYET', projectId)) throw new ForbiddenException('Bạn không có quyền xem bảng công tháng của dự án này.');
    const { from, to, days } = monthRange(month);
    const sheets = await scoped.timesheet.findMany({
      where: { projectId, status: 'DA_DUYET', supersededAt: null, date: { gte: from, lt: to } },
      include: { workers: true, laborLines: true },
      orderBy: [{ date: 'asc' }, { shift: 'asc' }],
    });

    const workerIds = [...new Set(sheets.flatMap((s) => s.workers.map((w) => w.workerId)))];
    const crewIds = [...new Set(sheets.map((s) => s.crewId))];
    const [workers, crews] = await Promise.all([
      workerIds.length ? this.prisma.worker.findMany({ where: { id: { in: workerIds } }, select: { id: true, code: true, fullName: true } }) : [],
      crewIds.length ? this.prisma.crew.findMany({ where: { id: { in: crewIds } }, select: { id: true, code: true, name: true } }) : [],
    ]);
    const workerOf = new Map(workers.map((w) => [w.id, w]));
    const crewOf = new Map(crews.map((c) => [c.id, c]));

    // ---- Theo người: một hàng mỗi (tổ của thẻ, công nhân).
    type Acc = { row: MonthWorkerRow; days: Map<string, bigint>; reg: bigint; ot: bigint };
    const acc = new Map<string, Acc>();
    for (const s of sheets) {
      const day = s.date.toISOString().slice(0, 10);
      for (const w of s.workers) {
        const key = `${s.crewId}:${w.workerId}`;
        let a = acc.get(key);
        if (!a) {
          const info = workerOf.get(w.workerId);
          a = {
            row: { congNhanId: w.workerId, ma: info?.code ?? null, hoTen: info?.fullName ?? null, toDoiId: s.crewId, tenToDoi: crewOf.get(s.crewId)?.name ?? null, theoNgay: {}, tongCong: '0', tongCongLamThem: '0', tongPhutThuong: 0, tongPhutLamThem: 0, vuotPL52: [] },
            days: new Map(),
            reg: 0n,
            ot: 0n,
          };
          acc.set(key, a);
        }
        const reg = scaled(w.workdaysRegular?.toFixed(4));
        a.days.set(day, (a.days.get(day) ?? 0n) + reg);
        a.reg += reg;
        a.ot += scaled(w.workdaysOvertime?.toFixed(4));
        a.row.tongPhutThuong += w.regularMinutes;
        a.row.tongPhutLamThem += w.overtimeMinutes;
      }
    }
    const congNhan = [...acc.values()].map((a) => ({
      ...a.row,
      theoNgay: Object.fromEntries([...a.days].filter(([, v]) => v > 0n).map(([d, v]) => [d, formatQuantity(v)])),
      tongCong: formatQuantity(a.reg),
      tongCongLamThem: formatQuantity(a.ot),
    }));
    congNhan.sort((x, y) => (crewOf.get(x.toDoiId)?.code ?? '').localeCompare(crewOf.get(y.toDoiId)?.code ?? '') || (x.ma ?? '').localeCompare(y.ma ?? ''));

    // ---- PL-52: chỉ khi đã có ngưỡng. Cộng giờ làm thêm mọi dự án (thẻ đã duyệt còn hiệu lực) như lúc gửi duyệt.
    const rule = await this.rules.findRule(PL52_RULE_CODE, { date: from, fundingSource: null });
    const limits = overtimeLimitsOf(rule?.params);
    const coNguong = Boolean(rule) && hasAnyLimit(limits);
    if (coNguong) {
      const otWorkers = congNhan.filter((w) => w.tongPhutLamThem > 0).map((w) => w.congNhanId);
      const year = from.getUTCFullYear();
      const all = otWorkers.length
        ? await this.prisma.timesheetWorker.findMany({
            where: { workerId: { in: otWorkers }, overtimeMinutes: { gt: 0 }, timesheet: { status: 'DA_DUYET', supersededAt: null, date: { gte: new Date(Date.UTC(year, 0, 1)), lt: to } } },
            select: { workerId: true, overtimeMinutes: true, timesheet: { select: { date: true } } },
          })
        : [];
      for (const w of congNhan) {
        const mine = all.filter((o) => o.workerId === w.congNhanId);
        const inMonth = mine.filter((o) => o.timesheet.date >= from);
        const perDay = new Map<number, number>();
        for (const o of inMonth) perDay.set(o.timesheet.date.getTime(), (perDay.get(o.timesheet.date.getTime()) ?? 0) + o.overtimeMinutes);
        w.vuotPL52 = overtimeBreaches(
          { day: Math.max(0, ...perDay.values()), month: inMonth.reduce((s, o) => s + o.overtimeMinutes, 0), year: mine.reduce((s, o) => s + o.overtimeMinutes, 0) },
          limits,
        );
      }
    }

    // ---- Theo dòng công việc.
    type LineAcc = MonthLineRow & { congScaled: bigint };
    const lines = new Map<string, LineAcc>();
    for (const s of sheets) {
      const perDay = s.minutesPerWorkday;
      for (const l of s.laborLines) {
        const key = [l.wbsNodeId ?? '', l.boqLineKey ?? '', l.scheduleTaskId ?? '', l.description ?? ''].join('|');
        let a = lines.get(key);
        if (!a) {
          a = { hangMucId: l.wbsNodeId, hangMuc: null, dongBoqKey: l.boqLineKey, dongBoq: null, congViecTienDoId: l.scheduleTaskId, congViecTienDo: null, moTa: l.description, phutThuong: 0, phutLamThem: 0, cong: '0', congScaled: 0n };
          lines.set(key, a);
        }
        a.phutThuong += l.regularMinutes;
        a.phutLamThem += l.overtimeMinutes;
        if (perDay) a.congScaled += scaled(workdays(l.regularMinutes + l.overtimeMinutes, perDay));
      }
    }
    const wbsIds = [...new Set([...lines.values()].map((l) => l.hangMucId).filter((v): v is string => Boolean(v)))];
    const boqKeys = [...new Set([...lines.values()].map((l) => l.dongBoqKey).filter((v): v is string => Boolean(v)))];
    const taskIds = [...new Set([...lines.values()].map((l) => l.congViecTienDoId).filter((v): v is string => Boolean(v)))];
    const [nodes, boq, tasks] = await Promise.all([
      wbsIds.length ? scoped.wbsNode.findMany({ where: { id: { in: wbsIds } }, select: { id: true, code: true, name: true } }) : [],
      // Dòng BOQ theo khóa ổn định qua các phiên bản: lấy tên ở phiên bản mới nhất. Chỉ lấy mã, mô tả, đơn vị (không có đơn giá).
      boqKeys.length ? scoped.boqLine.findMany({ where: { projectId, lineKey: { in: boqKeys } }, select: { lineKey: true, code: true, description: true }, orderBy: { createdAt: 'desc' } }) : [],
      taskIds.length ? scoped.scheduleTask.findMany({ where: { id: { in: taskIds } }, select: { id: true, wbsCode: true, name: true } }) : [],
    ]);
    const nodeOf = new Map(nodes.map((n) => [n.id, `${n.code} – ${n.name}`]));
    const boqOf = new Map<string, string>();
    for (const b of boq) if (!boqOf.has(b.lineKey)) boqOf.set(b.lineKey, b.code ? `${b.code} – ${b.description}` : b.description);
    const taskOf = new Map(tasks.map((t) => [t.id, t.wbsCode ? `${t.wbsCode} – ${t.name}` : t.name]));
    const theoDongCongViec: MonthLineRow[] = [...lines.values()]
      .map(({ congScaled, ...l }) => ({
        ...l,
        hangMuc: l.hangMucId ? (nodeOf.get(l.hangMucId) ?? null) : null,
        dongBoq: l.dongBoqKey ? (boqOf.get(l.dongBoqKey) ?? null) : null,
        congViecTienDo: l.congViecTienDoId ? (taskOf.get(l.congViecTienDoId) ?? null) : null,
        cong: formatQuantity(congScaled),
      }))
      .sort((x, y) => (x.hangMuc ?? '~').localeCompare(y.hangMuc ?? '~') || (x.dongBoq ?? '~').localeCompare(y.dongBoq ?? '~'));

    const sum = (values: string[]) => formatQuantity(values.reduce((s, v) => s + scaled(v), 0n));
    return {
      duAnId: project.id,
      duAn: `${project.code} – ${project.name}`,
      thang: month!,
      ngay: days,
      soThe: sheets.length,
      congNhan,
      theoDongCongViec,
      tong: {
        cong: sum(congNhan.map((w) => w.tongCong)),
        congLamThem: sum(congNhan.map((w) => w.tongCongLamThem)),
        phutLamThem: congNhan.reduce((s, w) => s + w.tongPhutLamThem, 0),
        congTheoDong: sum(theoDongCongViec.map((l) => l.cong)),
      },
      gioLamThem: { coNguong, thongBao: coNguong ? null : PL52_NO_THRESHOLD, soNguoiVuot: congNhan.filter((w) => w.vuotPL52.length > 0).length },
      gioMay: 'Giờ máy theo dòng công việc có khi thẻ chấm công có giờ máy (việc M13-4).',
    };
  }
}
