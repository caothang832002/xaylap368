// M23-7 (docs/56 mục 4.7, 4.8): chỉ số an toàn và báo cáo — API.
//  - GET  du-an/:id/an-toan/chi-so: giờ công, số ngày không tai nạn mất ngày công, tỷ lệ tần suất nội bộ, tỷ lệ họp, kiểm tra đúng hạn,
//    tồn tại an toàn quá hạn, số suýt xảy ra được báo, sự cố theo loại theo tháng (cho biểu đồ). Quyền AN_TOAN_XEM.
//  - GET  du-an/:id/an-toan/chi-so/xuat-excel: bảng số liệu theo kỳ (tháng, 6 tháng, năm) bố cục riêng của phần mềm để cán bộ an toàn lập
//    báo cáo định kỳ. Bản in theo mẫu nhà nước là chỗ cắm (đề xuất PL-69, CHUA-DOI-CHIEU) — phần mềm không khẳng định đúng mẫu.
//  - Giờ công nhập tay theo tháng (SafetyManhourEntry): chỉ dùng cho tháng chưa có thẻ chấm công đã duyệt. Sửa: AN_TOAN_TAI_LIEU_SUA.
// Chỉ số không trả số ngày nghỉ của từng người (PL-17; kiểm thử M23 số 10, 12). Không quy tắc pháp lý nào ở CHAN.
import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Put, Query, StreamableFile } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeTableXlsx, type ExportColumn } from '../boq/excel.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { ratioBp } from '../kpi/kpi-calc.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { safetyConfig } from './safety-config.js';
import {
  briefingRateOf,
  daysWithoutAccidentOf,
  eventCountsOf,
  frequencyOf,
  inspectionOnTimeOf,
  manhoursOf,
  overdueSafetyIssuesOf,
  asOfDay,
} from './safety-metrics.js';
import { exportPeriod, firstDayOfMonth, hoursText, hundredthsText, isoDay, METRIC_FORMULAS, monthsOfPeriod, NOT_REGULATORY_NOTE, vnIsoDay } from './safety-metrics-calc.js';

const zMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Tháng phải có dạng YYYY-MM.');
const ManhourInput = z.object({
  soGio: z.number({ message: 'Số giờ công phải là số nguyên.' }).int('Số giờ công phải là số nguyên.').min(0, 'Số giờ công không được âm.').max(100_000_000, 'Số giờ công quá lớn.'),
  ghiChu: z.string().trim().max(2000).nullable().optional(),
});

const EVENT_KIND_LABELS: Record<string, string> = {
  SUYT_XAY_RA: 'Suýt xảy ra',
  SO_CUU: 'Sơ cứu',
  TAI_NAN_LAO_DONG: 'Tai nạn lao động',
  SU_CO_THIET_BI: 'Sự cố thiết bị',
  SU_CO_MOI_TRUONG: 'Sự cố môi trường',
  CHAY_NO: 'Cháy nổ',
  SU_CO_CONG_TRINH: 'Sự cố công trình',
  GIAO_THONG_KHU_VUC_THI_CONG: 'Giao thông khu vực thi công',
  KHAC: 'Khác',
};

const vnToday = () => new Date(`${vnIsoDay(new Date())}T00:00:00.000Z`);
const pct = (bp: bigint | null) => (bp === null ? null : `${bp / 100n}.${(bp % 100n).toString().padStart(2, '0')}`);

export interface SafetyMetricsSummary {
  tuNgay: string;
  denNgay: string;
  ngayTinh: string;
  gioCong: { gio: number; phut: number; phutTuThe: number; phutNhapTay: number; thangNhapTay: string[]; thangBoQuaNhapTay: string[] };
  ngayKhongTaiNan: { soNgay: number | null; tinhTu: string | null; coTaiNan: boolean };
  tanSuat: { giaTri: string | null; soTaiNanMatNgayCong: number; heSo: number; ghiChu: string | null };
  tyLeHop: { phanVan: string | null; phanTram: string | null; soNgayToCoHop: number; soNgayToCoThe: number; chuaHop: { ngay: string; nhan: string }[] };
  kiemTraDungHan: { phanVan: string | null; phanTram: string | null; dungHan: number; tong: number };
  tonTaiQuaHan: { tong: number; nghiemTrong: number };
  suytXayRa: number;
  suCo: { tong: number; theoLoai: Record<string, number>; theoThang: { thang: string; theoLoai: Record<string, number> }[] };
}

@Controller()
export class SafetyMetricsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/an-toan/chi-so')
  async metrics(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('tuNgay') tuNgay?: string, @Query('denNgay') denNgay?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    const today = vnToday();
    const to = denNgay ? parseInput(zDate, denNgay) : today;
    const from = tuNgay ? parseInput(zDate, tuNgay) : new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 1));
    if (from > to) throw new BadRequestException('Từ ngày phải trước hoặc bằng đến ngày.');
    if (to.getTime() - from.getTime() > 366 * 86_400_000 * 3) throw new BadRequestException('Kỳ xem chỉ số tối đa 3 năm.');
    const summary = await this.summary(scoped, projectId, from, to, today);
    return { duAnId: projectId, ...summary, congThuc: METRIC_FORMULAS, ghiChu: NOT_REGULATORY_NOTE, nhanLoaiSuCo: EVENT_KIND_LABELS };
  }

  /** Bảng số liệu theo kỳ: mỗi tháng một dòng và một dòng cả kỳ. `kieu` THANG (thang=YYYY-MM), SAU_THANG (nam, nua=1|2), NAM (nam). */
  @Get('du-an/:projectId/an-toan/chi-so/xuat-excel')
  async exportExcel(
    @CurrentUser() me: UserContext,
    @Param('projectId') projectId: string,
    @Query('kieu') kieu?: string,
    @Query('thang') thang?: string,
    @Query('nam') nam?: string,
    @Query('nua') nua?: string,
  ): Promise<StreamableFile> {
    const scoped = this.prisma.forUser(me);
    const project = await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    const period = exportPeriod(kieu, { thang, nam, nua });
    if (!period) throw new BadRequestException('Kỳ xuất không hợp lệ: THANG cần thang=YYYY-MM; SAU_THANG cần nam và nua (1 hoặc 2); NAM cần nam.');
    const today = vnToday();
    const config = await safetyConfig(this.prisma);
    const rows: Record<string, unknown>[] = [];
    for (const m of monthsOfPeriod(period.from, period.to)) {
      rows.push(this.excelRow(`${m.thang.slice(5)}/${m.thang.slice(0, 4)}`, await this.summary(scoped, projectId, m.from, m.to, today)));
    }
    if (rows.length > 1) rows.push(this.excelRow('Cả kỳ', await this.summary(scoped, projectId, period.from, period.to, today)));
    const columns: ExportColumn[] = [
      { header: 'Tháng', key: 'thang', width: 10 },
      { header: 'Giờ công', key: 'gioCong', width: 14 },
      { header: 'Trong đó nhập tay (giờ)', key: 'gioNhapTay', width: 14 },
      { header: 'Tai nạn mất ngày công', key: 'taiNan', width: 12 },
      { header: `Tỷ lệ tần suất nội bộ (× ${config.heSoTanSuatGio.toLocaleString('vi-VN')} giờ)`, key: 'tanSuat', width: 16 },
      { header: 'Số ngày không tai nạn mất ngày công (cuối tháng)', key: 'ngayKhongTaiNan', width: 16 },
      { header: 'Ngày – tổ có họp / có thẻ chấm công', key: 'hop', width: 16 },
      { header: 'Tỷ lệ họp (%)', key: 'tyLeHop', width: 12 },
      { header: 'Lượt kiểm tra đúng hạn / đến hạn', key: 'kiemTra', width: 16 },
      { header: 'Kiểm tra đúng hạn (%)', key: 'tyLeKiemTra', width: 12 },
      { header: 'Tồn tại an toàn quá hạn (cuối tháng)', key: 'tonTai', width: 14 },
      { header: 'Trong đó nghiêm trọng', key: 'tonTaiNghiemTrong', width: 12 },
      { header: 'Suýt xảy ra được báo', key: 'suytXayRa', width: 12 },
      { header: 'Tổng sự cố (không hủy)', key: 'suCo', width: 12 },
      ...Object.entries(EVENT_KIND_LABELS).filter(([k]) => k !== 'SUYT_XAY_RA').map(([k, v]) => ({ header: v, key: `loai_${k}`, width: 12 })),
    ];
    const title = `Số liệu an toàn lao động ${period.nhan} — dự án ${project.code} ${project.name}`;
    const meta = [NOT_REGULATORY_NOTE, METRIC_FORMULAS.gioCong, METRIC_FORMULAS.tanSuat, `Xuất ngày ${isoDay(today).split('-').reverse().join('/')}.`];
    const buffer = await writeTableXlsx('Chi so an toan', title, columns, rows, meta);
    await writeAudit(scoped, { entityType: 'Project', entityId: projectId, action: 'XUAT_EXCEL_CHI_SO_AN_TOAN', projectId, userId: me.userId, after: { kieu: period.kieu, tuNgay: isoDay(period.from), denNgay: isoDay(period.to) } });
    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="chi-so-an-toan-${project.code}-${isoDay(period.from).slice(0, 7)}-${isoDay(period.to).slice(0, 7)}.xlsx"`,
    });
  }

  // ---------------------------------------------------------------- Giờ công nhập tay theo tháng

  @Get('du-an/:projectId/an-toan/gio-cong-nhap-tay')
  async manualList(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    const rows = await scoped.safetyManhourEntry.findMany({ where: { projectId }, orderBy: { month: 'desc' } });
    const months = rows.map((r) => r.month);
    const covered = new Set<string>();
    for (const m of months) {
      const end = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 0));
      const any = await scoped.timesheet.findFirst({ where: { projectId, status: 'DA_DUYET', supersededAt: null, date: { gte: m, lte: end } }, select: { id: true } });
      if (any) covered.add(isoDay(m).slice(0, 7));
    }
    return rows.map((r) => {
      const thang = isoDay(r.month).slice(0, 7);
      return { id: r.id, thang, soGio: r.hours, ghiChu: r.note, capNhatLuc: r.updatedAt, boQuaVi: covered.has(thang) ? 'Tháng này đã có thẻ chấm công đã duyệt — chỉ số lấy giờ từ thẻ, bỏ qua số nhập tay.' : null };
    });
  }

  @Put('du-an/:projectId/an-toan/gio-cong-nhap-tay/:thang')
  async manualPut(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Param('thang') thang: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_TAI_LIEU_SUA', projectId);
    const month = parseInput(zMonth, thang);
    const input = parseInput(ManhourInput, body);
    const first = firstDayOfMonth(month);
    const before = await scoped.safetyManhourEntry.findUnique({ where: { projectId_month: { projectId, month: first } } });
    const row = await scoped.safetyManhourEntry.upsert({
      where: { projectId_month: { projectId, month: first } },
      create: { projectId, month: first, hours: input.soGio, note: input.ghiChu ?? null, createdById: me.userId, updatedById: me.userId },
      update: { hours: input.soGio, note: input.ghiChu ?? null, updatedById: me.userId },
    });
    await writeAudit(scoped, { entityType: 'SafetyManhourEntry', entityId: row.id, action: before ? 'SUA' : 'TAO', projectId, userId: me.userId, before: before ? { thang: month, soGio: before.hours } : undefined, after: { thang: month, soGio: row.hours } });
    return { id: row.id, thang: month, soGio: row.hours, ghiChu: row.note };
  }

  @Delete('du-an/:projectId/an-toan/gio-cong-nhap-tay/:thang')
  async manualDelete(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Param('thang') thang: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_TAI_LIEU_SUA', projectId);
    const month = parseInput(zMonth, thang);
    const row = await scoped.safetyManhourEntry.findUnique({ where: { projectId_month: { projectId, month: firstDayOfMonth(month) } } });
    if (!row) throw new NotFoundException('Tháng này chưa có giờ công nhập tay.');
    await scoped.safetyManhourEntry.delete({ where: { id: row.id } });
    await writeAudit(scoped, { entityType: 'SafetyManhourEntry', entityId: row.id, action: 'XOA', projectId, userId: me.userId, before: { thang: month, soGio: row.hours } });
    return { daXoa: true };
  }

  // ---------------------------------------------------------------- nội bộ

  private crewNames = async (ids: string[]) =>
    new Map((ids.length ? await this.prisma.crew.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((c) => [c.id, c.name]));

  private async summary(scoped: ScopedPrisma, projectId: string, from: Date, to: Date, today: Date): Promise<SafetyMetricsSummary> {
    const config = await safetyConfig(this.prisma);
    const asOf = asOfDay(to, today);
    const hours = await manhoursOf(scoped, projectId, from, to);
    const freq = await frequencyOf(scoped, projectId, from, to, config.heSoTanSuatGio, hours);
    const days = await daysWithoutAccidentOf(scoped, projectId, asOf);
    const briefing = await briefingRateOf(scoped, this.crewNames, projectId, from, to);
    const inspection = await inspectionOnTimeOf(scoped, projectId, from, to, today);
    const issues = await overdueSafetyIssuesOf(scoped, projectId, asOf);
    const events = await eventCountsOf(scoped, projectId, from, to);
    const briefingBp = ratioBp(briefing.hit, briefing.total);
    const inspectionBp = ratioBp(inspection.hit, inspection.total);
    return {
      tuNgay: isoDay(from),
      denNgay: isoDay(to),
      ngayTinh: isoDay(asOf),
      gioCong: { gio: hours.gio, phut: hours.phut, phutTuThe: hours.phutTuThe, phutNhapTay: hours.phutNhapTay, thangNhapTay: hours.thangNhapTay, thangBoQuaNhapTay: hours.thangBoQuaNhapTay },
      ngayKhongTaiNan: { soNgay: days.soNgay, tinhTu: days.tinhTu, coTaiNan: days.coTaiNan },
      tanSuat: {
        giaTri: hundredthsText(freq.value),
        soTaiNanMatNgayCong: freq.soTaiNan,
        heSo: config.heSoTanSuatGio,
        ghiChu: freq.value === null ? 'Chưa có giờ công trong kỳ (thẻ chấm công đã duyệt hoặc giờ nhập tay) nên chưa tính được.' : null,
      },
      tyLeHop: {
        phanVan: briefingBp === null ? null : briefingBp.toString(),
        phanTram: pct(briefingBp),
        soNgayToCoHop: briefing.hit,
        soNgayToCoThe: briefing.total,
        chuaHop: briefing.records.filter((r) => !r.dat).slice(0, 200).map((r) => ({ ngay: r.ngay as string, nhan: r.nhan })),
      },
      kiemTraDungHan: { phanVan: inspectionBp === null ? null : inspectionBp.toString(), phanTram: pct(inspectionBp), dungHan: inspection.hit, tong: inspection.total },
      tonTaiQuaHan: { tong: issues.tong, nghiemTrong: issues.nghiemTrong },
      suytXayRa: events.suytXayRa,
      suCo: { tong: events.tong, theoLoai: events.theoLoai, theoThang: monthsOfPeriod(from, to).map((m) => ({ thang: m.thang, theoLoai: events.theoThang[m.thang] ?? {} })) },
    };
  }

  private excelRow(label: string, s: SafetyMetricsSummary): Record<string, unknown> {
    // Số giờ, tỷ lệ ghi dạng chữ số (chuỗi) để Excel không đổi sang số thực.
    return {
      thang: label,
      gioCong: hoursText(s.gioCong.phut),
      gioNhapTay: s.gioCong.phutNhapTay ? hoursText(s.gioCong.phutNhapTay) : null,
      taiNan: s.tanSuat.soTaiNanMatNgayCong,
      tanSuat: s.tanSuat.giaTri,
      ngayKhongTaiNan: s.ngayKhongTaiNan.soNgay,
      hop: `${s.tyLeHop.soNgayToCoHop} / ${s.tyLeHop.soNgayToCoThe}`,
      tyLeHop: s.tyLeHop.phanTram,
      kiemTra: `${s.kiemTraDungHan.dungHan} / ${s.kiemTraDungHan.tong}`,
      tyLeKiemTra: s.kiemTraDungHan.phanTram,
      tonTai: s.tonTaiQuaHan.tong,
      tonTaiNghiemTrong: s.tonTaiQuaHan.nghiemTrong,
      suytXayRa: s.suytXayRa,
      suCo: s.suCo.tong,
      ...Object.fromEntries(Object.keys(EVENT_KIND_LABELS).map((k) => [`loai_${k}`, s.suCo.theoLoai[k] ?? 0])),
    };
  }

  private async ensureProject(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true, code: true, name: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    return project;
  }
}
