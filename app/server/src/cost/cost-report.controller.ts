// M12-6 (docs/48 mục 4.5, 4.6, 4.8; kiểm thử 10, 11, 12): báo cáo dự toán – cam kết – thực tế – đã trả, xuất Excel, dựng lại sổ
// chi phí tự gom từ chứng từ gốc.
// - Ai xem được dự án thì gọi được báo cáo, nhưng số tiền chỉ trả cho người có CHI_PHI_XEM (người khác nhận null — như TQ-1);
//   phần thầu phụ còn cần XEM_DON_GIA_GIAO_THAU (cost-report-calc.ts).
// - Dựng lại sổ: xem kết quả cần CHI_PHI_XEM; ghi bù phần chênh (`?ghi=1`) cần CHI_PHI_GHI. Sổ vẫn chỉ thêm.
import { BadRequestException, Controller, Get, Param, Post, Query, StreamableFile } from '@nestjs/common';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeTableXlsx } from '../boq/excel.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { projectOr404 } from '../fieldwork/fieldwork-queries.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { missingTimesheetRates, rebuildProjectLedger, syncTimesheetCost } from './cost-posting.js';
import { XLSX_MIME } from './cost-queries.js';
import { outline as treeOutline, type Figures } from './cost-report-calc.js';
import { loadCostReport } from './cost-report-queries.js';
import { activeScheduleProgress, progressByWbs } from './progress-cost.js';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const HIDDEN: Figures = { duToan: null, camKet: null, thucTe: null, daTra: null, conLai: null, duBaoCuoi: null, tyLeThucHienPhanVan: null, ngoaiDuToan: false, muc: null };

@Controller()
export class CostReportController {
  constructor(private readonly prisma: PrismaService) {}

  /** Báo cáo dự toán – cam kết – thực tế – đã trả tại ngày `ngay` (mặc định hôm nay). */
  @Get('du-an/:projectId/chi-phi/bao-cao')
  async report(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay?: string) {
    return this.build(me, projectId, ngay);
  }

  /**
   * M12-7d (docs/48 mục 4.6 dòng cuối): so tiến độ – chi phí theo hạng mục tại ngày `ngay` — % tiến độ thực tế, kế hoạch (bản tiến độ
   * đang dùng, M12-3) cạnh % thực hiện chi phí (báo cáo M12-6). Chỉ hiện, không kết luận. % tiến độ không có tiền: ai xem được dự án
   * thì thấy; % chi phí theo đúng luật che của báo cáo (null với người không có CHI_PHI_XEM).
   */
  @Get('du-an/:projectId/chi-phi/so-tien-do')
  async progressVsCost(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay?: string) {
    const view = await this.build(me, projectId, ngay);
    const scoped = this.prisma.forUser(me);
    const progress = await activeScheduleProgress(this.prisma, scoped, projectId, view.ngay);
    const wbs = await scoped.wbsNode.findMany({ where: { projectId }, select: { id: true, parentId: true, code: true, name: true, sortOrder: true } });
    const byWbs = new Map(progressByWbs(progress?.congViec ?? [], wbs).map((r) => [r.hangMucId, r]));
    const costOf = new Map(view.hangMuc.filter((h) => h.id !== null).map((h) => [h.id!, h]));
    return {
      ngay: view.ngay, duocXemSoTien: view.duocXemSoTien, duToan: view.duToan,
      banTienDo: progress ? { id: progress.id, ten: progress.ten, soVoi: progress.soVoi.loai } : null,
      toanDuAn: {
        tienDoThucTePhanVan: progress?.tongHop.tyLeThucTePhanVan ?? null, tienDoKeHoachPhanVan: progress?.tongHop.tyLeKeHoachPhanVan ?? null,
        chiPhiThucHienPhanVan: view.tongHop.tyLeThucHienPhanVan, muc: view.tongHop.muc,
      },
      // Hạng mục có chi phí (dự toán, cam kết, thực tế) hoặc có công việc tiến độ; xếp theo cây hạng mục.
      hangMuc: treeOutline(wbs).filter(({ node }) => costOf.has(node.id) || (byWbs.get(node.id)?.soCongViec ?? 0) > 0).map(({ node, level }) => {
        const p = byWbs.get(node.id);
        const c = costOf.get(node.id);
        return {
          hangMucId: node.id, ma: node.code, ten: node.name, cap: level, soCongViec: p?.soCongViec ?? 0, tienDoThucTePhanVan: p?.tyLeThucTePhanVan ?? null, tienDoKeHoachPhanVan: p?.tyLeKeHoachPhanVan ?? null,
          chiPhiThucHienPhanVan: c?.tyLeThucHienPhanVan ?? null, ngoaiDuToan: c?.ngoaiDuToan ?? false, muc: c?.muc ?? null,
        };
      }),
      ghiChu: 'Chỉ để so cạnh nhau, phần mềm không kết luận. % tiến độ theo bản tiến độ đang dùng (bình quân theo thời lượng các công việc gắn hạng mục); % chi phí = thực tế ÷ dự toán của hạng mục.',
    };
  }

  /** Xuất Excel báo cáo (bố cục riêng của phần mềm). Người không được xem số tiền thì không xuất được. */
  @Get('du-an/:projectId/chi-phi/bao-cao/xuat-excel')
  async exportExcel(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay?: string): Promise<StreamableFile> {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'CHI_PHI_XEM', projectId);
    const view = await this.build(me, projectId, ngay);
    const codeOf = new Map(view.khoanMuc.map((k) => [k.id, k]));
    const wbsOf = new Map(view.hangMuc.map((h) => [h.id, h]));
    const money = (v: bigint | null) => (v === null ? 'không được xem' : Number(v));
    const pct = (v: number | null) => (v === null ? '' : `${(v / 100).toFixed(2).replace('.', ',')}%`);
    const rows = view.o.map((c) => ({
      wbs: c.hangMucId ? `${wbsOf.get(c.hangMucId)?.ma ?? ''} ${wbsOf.get(c.hangMucId)?.ten ?? ''}`.trim() : 'Chung toàn dự án', code: codeOf.get(c.khoanMucId)?.ma ?? '',
      budget: money(c.duToan), commitment: money(c.camKet), actual: money(c.thucTe), paid: money(c.daTra), remaining: money(c.conLai), forecast: money(c.duBaoCuoi), percent: pct(c.tyLeThucHienPhanVan),
      note: c.ngoaiDuToan ? 'Ngoài dự toán' : c.muc === 'DO' ? 'Vượt' : c.muc === 'VANG' ? 'Sắp vượt' : '',
    }));
    rows.push({ wbs: 'TỔNG', code: '', budget: money(view.tongHop.duToan), commitment: money(view.tongHop.camKet), actual: money(view.tongHop.thucTe), paid: money(view.tongHop.daTra), remaining: money(view.tongHop.conLai), forecast: money(view.tongHop.duBaoCuoi), percent: pct(view.tongHop.tyLeThucHienPhanVan), note: '' });
    const buffer = await writeTableXlsx('Dự toán – thực tế', `Báo cáo dự toán – cam kết – thực tế – đã trả tại ngày ${iso(view.ngay).split('-').reverse().join('/')}${view.duToan ? ` (dự toán phiên bản ${view.duToan.phienBan})` : ' (chưa có dự toán đã duyệt)'} — số quản trị nội bộ, đơn vị đồng`, [
      { header: 'Hạng mục', key: 'wbs', width: 32 }, { header: 'Khoản mục', key: 'code', width: 12 }, { header: 'Dự toán', key: 'budget', width: 18 }, { header: 'Cam kết', key: 'commitment', width: 18 },
      { header: 'Thực tế', key: 'actual', width: 18 }, { header: 'Đã trả', key: 'paid', width: 18 }, { header: 'Còn lại', key: 'remaining', width: 18 }, { header: 'Dự báo cuối', key: 'forecast', width: 18 },
      { header: '% thực hiện', key: 'percent', width: 12 }, { header: 'Ghi chú', key: 'note', width: 16 },
    ], rows);
    return new StreamableFile(buffer, { type: XLSX_MIME, disposition: `attachment; filename="bao-cao-chi-phi-${iso(view.ngay)}.xlsx"` });
  }

  /**
   * Dựng lại sổ tự gom từ chứng từ gốc và so với sổ đang có (kiểm thử 10). Mặc định chỉ so; `?ghi=1` ghi bù phần chênh (ví dụ chứng
   * từ đã ghi sổ trước khi có việc M12-6).
   */
  @Post('du-an/:projectId/chi-phi/so/dung-lai')
  async rebuild(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ghi') commit?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, commit === '1' ? 'CHI_PHI_GHI' : 'CHI_PHI_XEM', projectId);
    const result = commit === '1'
      ? await scoped.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
          const r = await rebuildProjectLedger(tx as never, projectId, true, me.userId);
          await writeAudit(tx, { entityType: 'CostEntry', entityId: projectId, action: 'DUNG_LAI_SO', projectId, userId: me.userId, after: { soChungTu: r.documents, soButToanGhiBu: r.written, chenhLech: r.diffs.reduce((s, d) => s + d.expected - d.onLedger, 0n) } });
          return r;
        })
      : await rebuildProjectLedger(scoped, projectId, false, me.userId);
    const showSub = can(me, 'XEM_DON_GIA_GIAO_THAU', projectId);
    return {
      // M21-5: thêm kiểm cột dòng BOQ của bút toán KHO_XUAT, CHAM_CONG, CA_MAY so với dòng chứng từ gốc.
      khop: result.diffs.length === 0 && result.missingCodes.length === 0 && result.boqLineKeyMismatch === 0, soChungTu: result.documents, soButToanTuGom: result.ledgerCount,
      soButToanLechDongBoq: result.boqLineKeyMismatch,
      tongSoTuGom: showSub ? result.ledgerTotal : null, tongDungLai: showSub ? result.rebuiltTotal : null, soButToanGhiBu: result.written,
      khoanMucThieu: result.missingCodes,
      chenhLech: result.diffs.map((d) => ({ nguon: d.source, maNguon: d.sourceId, hangMucId: d.wbsNodeId, khoanMucId: d.costCodeId, trenSo: d.source === 'THAU_PHU' && !showSub ? null : d.onLedger, dungLai: d.source === 'THAU_PHU' && !showSub ? null : d.expected })),
    };
  }

  /**
   * M13-9 (docs/49 mục 4.9): công nhân, máy của 368 có giờ trên thẻ chấm công đã duyệt mà chưa có đơn giá nội bộ hiệu lực tại ngày
   * thẻ — chưa ghi sổ. Không có số tiền; xem cần CHI_PHI_XEM hoặc DON_GIA_NOI_BO_XEM ở dự án.
   */
  @Get('du-an/:projectId/chi-phi/thieu-don-gia')
  async missingRates(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    if (!can(me, 'CHI_PHI_XEM', projectId) && !can(me, 'DON_GIA_NOI_BO_XEM', projectId)) requirePermission(me, 'CHI_PHI_XEM', projectId);
    const rows = await missingTimesheetRates(scoped, projectId);
    return rows.map((r) => ({ loai: r.loai, theChamCongId: r.timesheetId, ngay: r.ngay, doiTuongId: r.doiTuongId, ma: r.ma, ten: r.ten, nhom: r.nhom, gio: Math.round((r.phut / 60) * 100) / 100 }));
  }

  /**
   * M13-9: ghi bù sau khi bổ sung đơn giá — đồng bộ lại sổ với mọi thẻ chấm công đã duyệt còn hiệu lực của dự án (chỉ thêm phần chênh,
   * gồm cả thẻ mà đơn giá đổi lùi ngày). Cần CHI_PHI_GHI.
   */
  @Post('du-an/:projectId/chi-phi/thieu-don-gia/ghi-bu')
  async backfillRates(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'CHI_PHI_GHI', projectId);
    return scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
      const sheets = await tx.timesheet.findMany({ where: { projectId, status: 'DA_DUYET', supersededAt: null }, select: { id: true } });
      let written = 0;
      for (const sh of sheets) written += await syncTimesheetCost(tx as unknown as ScopedPrisma, sh.id, me.userId);
      const conThieu = (await missingTimesheetRates(tx as unknown as ScopedPrisma, projectId)).length;
      await writeAudit(tx, { entityType: 'CostEntry', entityId: projectId, action: 'GHI_BU_CHAM_CONG', projectId, userId: me.userId, after: { soThe: sheets.length, soButToanGhiBu: written, conThieu } });
      return { soThe: sheets.length, soButToanGhiBu: written, conThieuDonGia: conThieu };
    });
  }

  private async build(me: UserContext, projectId: string, ngay?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const at = ngay ? parseInput(zDate, ngay) : today();
    if (!(at instanceof Date)) throw new BadRequestException('Ngày xem không hợp lệ.');
    const visible = can(me, 'CHI_PHI_XEM', projectId);
    const { budget, report, config } = await loadCostReport(this.prisma, scoped, projectId, at, can(me, 'XEM_DON_GIA_GIAO_THAU', projectId));
    const hide = <T extends object>(row: T): T => (visible ? row : { ...row, ...HIDDEN });
    return {
      ngay: at, duocXemSoTien: visible, duToan: budget ? { id: budget.id, phienBan: budget.version, ngayHieuLuc: budget.effectiveDate } : null,
      nguong: { sapVuotPhanVan: config.nguongSapVuotPhanVan, vuotPhanVan: config.nguongVuotPhanVan },
      tongHop: hide(report.tongHop), hangMuc: report.hangMuc.map(hide), khoanMuc: report.khoanMuc.map(hide), o: report.o.map(hide),
      ghiChu: 'Cam kết = phần đơn mua đã duyệt chưa nhận (chưa có hóa đơn với hàng giao thẳng) + phần hợp đồng giao thầu chưa chốt. Đã trả tính phần chi phí theo tỷ lệ tiền đã chi; kho xuất không tính đã trả.',
    };
  }
}
