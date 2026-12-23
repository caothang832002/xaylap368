// TQ-1 (docs/46, mục "Tổng quan lãnh đạo"): một API cho màn hình tổng quan — theo từng dự án và toàn công ty: giá trị hợp đồng phần
// 368, đã nghiệm thu, đã xuất hóa đơn, đã thu, công nợ quá hạn, tạm ứng chưa thu hồi, bảo lãnh sắp hết hạn, cảnh báo vượt định
// mức, nhật ký chưa xác nhận.
// - KHÔNG có công thức mới: mỗi số lấy đúng từ nơi đã tính nó ở các phân hệ (liên danh M1, ba mốc và công nợ M5, tạm ứng M1, nhắc
//   hạn M1, định mức M9-2, nhật ký M2), để bấm vào số nào ở màn hình cũng ra đúng danh sách gốc có cùng số.
// - Chỉ đọc. Đi qua lớp lọc phạm vi: mỗi người chỉ thấy dự án mình được xem. Trong một dự án, số nào cần quyền riêng mà người xem
//   không có thì trả `null` (không trả 0): đã nghiệm thu, hóa đơn, đã thu, công nợ cần DONG_TIEN_XEM (docs/44 mục 4: chỉ huy
//   trưởng không thấy công nợ); số của hợp đồng giao thầu cần quyền xem đơn giá giao thầu; vượt định mức cần KHO_XEM.
// - M12-7d (docs/48 mục 10): thêm % tiến độ (thực tế, kế hoạch, chênh lệch — lấy đúng từ M12-3, bản tiến độ đang dùng) và % thực hiện
//   chi phí (lấy đúng từ báo cáo M12-6; chỉ trả cho người có CHI_PHI_XEM, phần thầu phụ theo quyền đơn giá giao thầu). Các % này
//   không cộng thành số toàn công ty (không cộng được tỷ lệ của các dự án khác nhau).
// - Số của 368 chỉ tính phần việc của 368 trong liên danh (CON-02, docs/44 mục 3). Công nợ: theo phần việc từng kỳ như báo cáo
//   công nợ M5-2. Đã nghiệm thu, đã xuất hóa đơn, đã thu, tạm ứng nhận của hợp đồng liên danh: chia theo tỷ trọng giá trị thành
//   viên (hệ thống chưa ghi các số này theo từng thành viên) — có cờ `coLienDanh` để màn hình ghi chú.
import { unitFilterProjects } from '../access/region-scope.js';
import { BadRequestException, Body, Controller, Get, Put, Query } from '@nestjs/common';
import { requirePermission } from '../common/guards.js';
import { writeAudit } from '../common/audit.js';
import { countHealth, HEALTH_SETTING_KEY, HealthConfigInput, defaultHealthConfig, loadHealthConfig, projectHealth, qualitySafetyInput, qualitySafetyInputs, worstColor, type HealthConfig, type ProjectHealth } from './project-health.js';
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { loadLedgers, type Ledger } from '../cashflow/cashflow-queries.js';
import { ownShare } from '../cashflow/debt-calc.js';
import { cashflowConfig, contractDebts } from '../cashflow/debt-queries.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { pickEffectiveVersion, today } from '../contracts/versioning.js';
import { confirmationDueDate } from '../diary/diary-progress.js';
import { selfShare } from '../jv/joint-venture.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { diaryConfirmDays, reminderThresholds } from '../reminders/reminders.controller.js';
import { reminderLevel } from '../reminders/reminders.js';
import { normComparisons } from '../stock/norm-queries.js';
import { AWAITING_DECISION_STATUSES } from '../changes/changes-calc.js';
import { milestoneRows } from '../changes/milestone-queries.js';
import { changeOverview, debtAfterCutoff, openingOverview, outstandingAdvance, overviewTotals, type OverviewRow } from './overview-calc.js';
import { afterCutoff, openingBeforeVat, type OpeningBalance } from '../projects/opening-balance-calc.js';
import type { Money } from '../money/money.js';
import { loadApprovedOpenings, openingAllocated } from '../projects/opening-balances.controller.js';
import { loadCostReports } from '../cost/cost-report-queries.js';
import { activeScheduleProgresses } from '../cost/progress-cost.js';
import { buildOverviewMaterials } from './overview-materials.js';
import { buildOverviewSupplement } from './overview-supplement.js';
import { phaseCodeWhere } from '../projects/setup-queries.js';
import { mapLimited } from './overview-concurrency.js';
import { buildOverviewOutput } from './overview-output.js';
import { invoicedTotalAsOf } from './invoices-as-of.js';
import { projectProvince, rankProvinces } from './province-ranking.js';
import { loadProvinceConfig } from '../projects/province-catalog.js';

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** M32-16e: phần số đầu kỳ đã cộng vào dòng dự án của tổng quan (null = không được xem số tiền hoặc chưa áp dụng). */
export interface OverviewOpening {
  ngayChot: string;
  /** Ngày xem ≥ ngày chốt: số đầu kỳ đã được cộng. */
  apDung: boolean;
  /** Phần cộng vào "đã nghiệm thu" (trước thuế); null khi không cộng được. */
  daNghiemThu: Money | null;
  daThu: Money | null;
  /** Nợ phiếu giá đầu kỳ CÒN LẠI (đã trừ tiền thu sau ngày chốt phân bổ vào nợ đầu kỳ — M32-16f). */
  noPhieuGia: Money | null;
  /** Các hợp đồng nhận thầu khác thuế suất: doanh thu đầu kỳ (sau thuế) không quy được về trước thuế nên chưa cộng vào "đã nghiệm thu". */
  khongQuyDuocTruocThue: boolean;
}
// GL-6b: hàm chạy song song có giới hạn (chuyển sang overview-concurrency.ts ở M21-11b để phần sản lượng dùng chung).
export { mapLimited };

interface Settings {
  at: Date;
  cashflow: Awaited<ReturnType<typeof cashflowConfig>>;
  thresholds: number[];
  confirmDays: number;
}

/** Một dòng dự án của tổng quan (đã che theo quyền). */
export type ProjectRow = OverviewRow & {
  coLienDanh: boolean;
  soHopDongGiaoThauBiChe: number;
  soDauKy: OverviewOpening | null;
  tienDoThucTePhanVan: number | null;
  tienDoKeHoachPhanVan: number | null;
  tienDoChenhLechPhanVan: number | null;
  tienDoSoViecCham: number | null;
  chiPhiThucHienPhanVan: number | null;
  chiPhiMuc: 'VANG' | 'DO' | null;
};
type ProjectNumbers = { row: ProjectRow; den: ProjectHealth };

/** Gom theo khóa, giữ thứ tự đọc. */
function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = out.get(k);
    if (list) list.push(r);
    else out.set(k, [r]);
  }
  return out;
}

@Controller()
export class OverviewController {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Rà soát 23/12: mở Tổng quan, Điều hành là trình duyệt gọi cùng lúc GET /tong-quan và GET /tong-quan/den-suc-khoe, hai đường cùng tính lại số của từng
   * dự án. Phần ĐANG TÍNH của cùng người (cùng quyền), cùng danh sách dự án, cùng ngày và cấu hình thì dùng chung; tính xong là bỏ nên không bao giờ
   * trả số cũ. RS-2312c: tính cả danh sách một lần (`projectRows`), không còn tính từng dự án.
   */
  private readonly computing = new Map<string, Promise<Map<string, ProjectNumbers>>>();

  private projectNumbers(scoped: ScopedPrisma, me: UserContext, projectIds: readonly string[], settings: Settings, healthConfig: HealthConfig): Promise<Map<string, ProjectNumbers>> {
    const key = JSON.stringify([[...projectIds].sort(), me, settings, healthConfig], (_k, v: unknown) => (typeof v === 'bigint' ? `${v}n` : v instanceof Set || v instanceof Map ? [...v] : v));
    const running = this.computing.get(key);
    if (running) return running;
    const work = (async () => {
      const rows = await this.projectRows(scoped, me, projectIds, settings);
      const qs = await qualitySafetyInputs(scoped, me, projectIds, settings.at, healthConfig);
      return new Map([...rows].map(([id, row]) => [id, { row, den: this.health(row, qs.get(id)!, healthConfig) }] as const));
    })();
    this.computing.set(key, work);
    const done = () => void this.computing.delete(key);
    work.then(done, done);
    return work;
  }

  @Get('tong-quan')
  async overview(@CurrentUser() me: UserContext, @Query('ngay') ngay?: string, @Query('giaiDoan') giaiDoan?: string, @Query('khuVucId') khuVucId?: string, @Query('doiId') doiId?: string) {
    const settings: Settings = { at: ngay ? parseInput(zDate, ngay) : today(), cashflow: await cashflowConfig(this.prisma), thresholds: await reminderThresholds(this.prisma), confirmDays: await diaryConfirmDays(this.prisma) };
    const scoped = this.prisma.forUser(me);
    // M26-3: `giaiDoan` lọc theo giai đoạn. Không gửi thì giữ mọi dự án, kể cả dự án chưa phân loại.
    // M32-3 (docs/67 mục 4.2 điểm 6): bộ lọc khu vực, đội (chỉ thu hẹp trong phạm vi người xem).
    const unitFilter = await unitFilterProjects(this.prisma, khuVucId, doiId);
    if (unitFilter.invalid) throw new BadRequestException('Mã khu vực, đội không hợp lệ.');
    const phaseWhere = await phaseCodeWhere(this.prisma, giaiDoan);
    const projects = await scoped.project.findMany({ where: unitFilter.ids ? { AND: [phaseWhere, { id: { in: [...unitFilter.ids] } }] } : phaseWhere, select: { id: true, code: true, name: true, location: true, provinceCode: true }, orderBy: { code: 'asc' } });
    // GL-6b đã tính song song từng dự án; RS-2312c gom mọi dự án vào một lần tính (mỗi bảng đọc một lần), giữ nguyên thứ tự dự án.
    const provinces = await loadProvinceConfig(this.prisma);
    const healthConfig = await loadHealthConfig(this.prisma);
    const numbers = await this.projectNumbers(scoped, me, projects.map((p) => p.id), settings, healthConfig);
    const rows = projects.map((project) => {
      const { row, den } = numbers.get(project.id)!;
      return { duAnId: project.id, ma: project.code, ten: project.name, ...projectProvince(provinces, project.provinceCode, project.location), ...row, den };
    });
    // GD-15: số dự án theo đèn tổng cho dải đèn đầu trang; từng tỉnh có số đèn và màu xấu nhất của các dự án trong tỉnh.
    const lightOf = new Map(rows.map((r) => [r.duAnId, r.den.tong.mau] as const));
    const ranking = rankProvinces(rows);
    return {
      ngay: settings.at,
      mocNhacBaoLanhNgay: settings.thresholds,
      nhatKyChoXacNhanNgay: settings.confirmDays,
      duAn: rows,
      tong: overviewTotals(rows),
      // GD-14: xếp hạng tỉnh theo giá trị hợp đồng phần 368 (cùng số với cột giá trị của từng dự án ở trên).
      theoTinh: { ...ranking, dong: ranking.dong.map((d) => { const colors = d.duAnIds.map((id) => lightOf.get(id) ?? 'CHUA_RO'); return { ...d, demDen: countHealth(colors), denXauNhat: worstColor(colors) }; }) },
      demDen: countHealth(rows.map((r) => r.den.tong.mau)),
      ghiChu: [
        'Số của 368 chỉ tính phần việc của 368 trong liên danh, không cộng phần của thành viên khác.',
        'Số để trống là số bạn không được xem ở dự án đó; tổng toàn công ty chỉ cộng các dự án bạn xem được số ấy.',
        'Dự án có số đầu kỳ đã duyệt (nhập khi chuyển sang dùng phần mềm): đã nghiệm thu, đã thu, còn phải thu gồm số đầu kỳ cộng với chứng từ sau ngày chốt; chứng từ đến ngày chốt đã nằm trong số đầu kỳ nên không cộng lại. Nợ trên phiếu giá đầu kỳ không có hạn nên không tính vào quá hạn; đã xuất hóa đơn chỉ gồm hóa đơn trong phần mềm.',
        'Phát sinh, gia hạn chờ chấp thuận là số ĐỀ NGHỊ của các thay đổi đã trình mà chưa có quyết định, tính cả hợp đồng nhận thầu (chưa tách phần 368 trong liên danh); chưa được chấp thuận thì chưa đưa vào thanh toán.',
      ],
    };
  }

  /**
   * GD-15 (docs/60 mục 15.9): đèn sức khỏe của các dự án người xem được thấy (cho danh sách dự án, ô chọn dự án, trang chi tiết) —
   * cùng số và cùng cách tính với cột `den` của GET /tong-quan. `duAnId` để lấy một dự án (không thuộc phạm vi thì danh sách rỗng).
   */
  @Get('tong-quan/den-suc-khoe')
  async healthLights(@CurrentUser() me: UserContext, @Query('ngay') ngay?: string, @Query('duAnId') duAnId?: string) {
    if (duAnId !== undefined && !zUuid.safeParse(duAnId).success) throw new BadRequestException('Mã dự án không hợp lệ.');
    const settings: Settings = { at: ngay ? parseInput(zDate, ngay) : today(), cashflow: await cashflowConfig(this.prisma), thresholds: await reminderThresholds(this.prisma), confirmDays: await diaryConfirmDays(this.prisma) };
    const scoped = this.prisma.forUser(me);
    const projects = await scoped.project.findMany({ where: duAnId ? { id: duAnId } : {}, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } });
    const healthConfig = await loadHealthConfig(this.prisma);
    const numbers = await this.projectNumbers(scoped, me, projects.map((p) => p.id), settings, healthConfig);
    const rows = projects.map((project) => ({ duAnId: project.id, ma: project.code, ten: project.name, den: numbers.get(project.id)!.den }));
    return { ngay: settings.at, duAn: rows, demDen: countHealth(rows.map((r) => r.den.tong.mau)) };
  }

  @Get('cau-hinh-den-suc-khoe')
  async getHealthConfig() {
    return { ...(await loadHealthConfig(this.prisma)), macDinh: defaultHealthConfig() };
  }

  /** Cần quyền DU_AN_SUA toàn công ty, có vết. Chỉ đổi ngưỡng chuyển màu đèn, không đổi số liệu. */
  @Put('cau-hinh-den-suc-khoe')
  async putHealthConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'DU_AN_SUA', null);
    const before = await loadHealthConfig(this.prisma);
    const value = parseInput(HealthConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: HEALTH_SETTING_KEY }, create: { key: HEALTH_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: HEALTH_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  /** GD-15: đèn của một dự án từ dòng tổng quan (đã che theo quyền) cộng số NCR, sự cố. */
  private health(row: ProjectRow, qs: Awaited<ReturnType<typeof qualitySafetyInput>>, cfg: HealthConfig): ProjectHealth {
    return projectHealth(
      {
        tienDo: { coTienDo: row.tienDoChenhLechPhanVan !== null, chenhLechPhanVan: row.tienDoChenhLechPhanVan, tyLeThucTePhanVan: row.tienDoThucTePhanVan, tyLeKeHoachPhanVan: row.tienDoKeHoachPhanVan, mocQuaHan: row.mocQuaHan },
        // Không được xem dòng tiền thì đã nghiệm thu, phải thu quá hạn là null: đèn tiền null.
        tien: row.daNghiemThu368 === null || row.phaiThuQuaHan368 === null ? null : { chiPhiMuc: row.chiPhiMuc, chiPhiThucHienPhanVan: row.chiPhiThucHienPhanVan, daNghiemThu368: row.daNghiemThu368, phaiThuQuaHan368: row.phaiThuQuaHan368 },
        ...qs,
      },
      cfg,
    );
  }

  /** TQ-3 (docs/58 mục D.2): lưới nhật ký, điểm chú ý, xếp hạng, tỷ lệ đề nghị/sản lượng, dòng tiền, chuỗi giá trị, đủ dữ liệu chi phí. */
  @Get('tong-quan/bo-sung')
  supplement(@CurrentUser() me: UserContext, @Query('ngay') ngay?: string, @Query('soNgay') soNgay?: string, @Query('duAnId') duAnId?: string, @Query('giaiDoan') giaiDoan?: string, @Query('khuVucId') khuVucId?: string, @Query('doiId') doiId?: string) {
    return buildOverviewSupplement(this.prisma, me, { ngay, soNgay, duAnId, giaiDoan, khuVucId, doiId });
  }

  /** TQ-5 (docs/58 mục D.5): ngân sách vật tư VL, đã mua, còn lại, 10 vật tư lớn nhất, giá trị mua theo nhà cung cấp. */
  @Get('tong-quan/vat-tu')
  materials(@CurrentUser() me: UserContext, @Query('ngay') ngay?: string, @Query('giaiDoan') giaiDoan?: string) {
    return buildOverviewMaterials(this.prisma, me, { ngay, giaiDoan });
  }

  /** M21-11b (docs/54 mục 6.4): sản lượng tháng / kế hoạch tháng, lãi gộp lũy kế của từng dự án; khối sản lượng công ty năm. */
  @Get('tong-quan/san-luong')
  output(@CurrentUser() me: UserContext, @Query('ngay') ngay?: string, @Query('giaiDoan') giaiDoan?: string) {
    return buildOverviewOutput(this.prisma, me, { ngay, giaiDoan });
  }

  /**
   * M32-16e: cộng số đầu kỳ đã duyệt vào ô đã nghiệm thu (quy về trước thuế như sự kiện nghiệm thu; khác thuế suất thì không cộng), đã thu,
   * còn phải thu (không vào quá hạn). Trả phần đầu kỳ đã cộng để màn hình ghi rõ nguồn "số đầu kỳ"; số tiền chỉ trả cho người có
   * DONG_TIEN_XEM (như các ô đó).
   */
  private async addOpening(scoped: ScopedPrisma, row: OverviewRow, opening: OpeningBalance, contracts: readonly { direction: string; vatRateBp: number | null }[], seesCash: boolean, at: Date): Promise<OverviewOpening> {
    const add = openingOverview(opening, isoDay(at));
    const base: OverviewOpening = { ngayChot: opening.cutoffIso, apDung: add !== null, daNghiemThu: null, daThu: null, noPhieuGia: null, khongQuyDuocTruocThue: false };
    if (!add || !seesCash) return base;
    const accepted = openingBeforeVat(add.doanhThu, contracts.filter((c) => c.direction === 'NHAN_THAU').map((c) => c.vatRateBp));
    if (accepted !== null) row.daNghiemThu368! += accepted;
    // M32-16f: tiền thu sau ngày chốt đã phân bổ vào nợ đầu kỳ (đã nằm trong "đã thu" qua sổ thu chi) — trừ khỏi nợ đầu kỳ còn phải thu.
    const paid = (await openingAllocated(scoped, opening.id, { toIso: isoDay(at) })).amount;
    const unpaid = add.noPhieuGia > paid ? add.noPhieuGia - paid : 0n;
    row.daThu368! += add.daThu;
    row.conPhaiThu368! += unpaid;
    return { ...base, daNghiemThu: accepted, daThu: add.daThu, noPhieuGia: unpaid, khongQuyDuocTruocThue: accepted === null };
  }

  /**
   * RS-2312c: số của NHIỀU dự án một lần. Trước đây mỗi dự án, mỗi hợp đồng đọc riêng từng bảng (khoảng 120 truy vấn một dự án, 1.800–2.600
   * truy vấn cho bộ 20 dự án mỗi lần mở Tổng quan, Điều hành). Nay mỗi bảng đọc một lần cho cả danh sách rồi chia về từng dự án, từng
   * hợp đồng; phần tính giữ nguyên từng dòng như trước (cùng hàm công nợ `contractDebts`, sổ `loadLedgers`, báo cáo chi phí `loadCostReports`,
   * tiến độ `activeScheduleProgresses` — các hàm một hợp đồng, một dự án cũng đi qua đúng các hàm này) nên số không đổi.
   */
  private async projectRows(scoped: ScopedPrisma, me: UserContext, projectIds: readonly string[], s: Settings): Promise<Map<string, ProjectRow>> {
    const result = new Map<string, ProjectRow>();
    if (!projectIds.length) return result;
    const ids = [...new Set(projectIds)];
    const out = outputContextFor(me);
    const viewDay = isoDay(s.at);
    const contractsAll = await scoped.contract.findMany({ where: { projectId: { in: ids } }, orderBy: { signedDate: 'asc' } });
    const contractsOf = groupBy(contractsAll, (c) => c.projectId);
    // M32-16e (docs/66 mục 7; docs/67 mục 4.5): số đầu kỳ ĐÃ DUYỆT — chứng từ phần mềm của hợp đồng nhận thầu có ngày ≤ ngày chốt đã nằm
    // trong số đầu kỳ nên không cộng nữa (cùng quy tắc với báo cáo TONG_HOP_SXKD_NAM); số đầu kỳ cộng vào khi ngày xem ≥ ngày chốt.
    const openings = await loadApprovedOpenings(scoped, ids);
    const useOpeningOf = (projectId: string) => { const cutoff = openings.get(projectId)?.cutoffIso ?? null; return cutoff !== null && viewDay >= cutoff; };
    const seesCashOf = new Map(ids.map((id) => [id, can(me, 'DONG_TIEN_XEM', id)] as const));

    // Chọn hợp đồng cần đọc từng nhóm số — đúng các nhánh của vòng tính bên dưới.
    const visibleSub = contractsAll.filter((c) => c.direction === 'GIAO_THAU' && canSeeContractPriceTotals(out, c));
    const main = contractsAll.filter((c) => c.direction !== 'GIAO_THAU');
    const mainCash = main.filter((c) => seesCashOf.get(c.projectId));
    const debtContracts = [...visibleSub.filter((c) => seesCashOf.get(c.projectId)), ...mainCash];
    const allIds = contractsAll.map((c) => c.id);
    const mainIdsAll = main.map((c) => c.id);
    const advancesOf = groupBy(allIds.length ? await scoped.advance.findMany({ where: { contractId: { in: allIds } }, include: { disbursements: { select: { amount: true, status: true } }, recoveries: { select: { amount: true } } } }) : [], (a) => a.contractId);
    const membersOf = groupBy(mainIdsAll.length ? await scoped.jvMember.findMany({ where: { contractId: { in: mainIdsAll } }, include: { partner: { select: { id: true, name: true, isInternal: true } } }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }) : [], (m) => m.contractId);
    const partyBIds = [...new Set(main.map((c) => c.partyBId))];
    const partyBOf = new Map((partyBIds.length ? await this.prisma.partner.findMany({ where: { id: { in: partyBIds } }, select: { id: true, isInternal: true } }) : []).map((p) => [p.id, p]));
    const versionsOf = groupBy(mainIdsAll.length ? await scoped.contractVersion.findMany({ where: { contractId: { in: mainIdsAll } } }) : [], (v) => v.contractId);
    const mainCashIds = mainCash.map((c) => c.id);
    const ledgers = mainCashIds.length ? await loadLedgers(scoped, mainCashIds) : new Map<string, Ledger>();
    const eventsOf = groupBy(mainCashIds.length ? await scoped.acceptanceEvent.findMany({ where: { contractId: { in: mainCashIds }, supersededAt: null }, select: { contractId: true, amount: true, acceptedDate: true } }) : [], (e) => e.contractId);
    const debts = await contractDebts(scoped, this.prisma, debtContracts, s.cashflow, s.at);
    const openingCashIds = mainCash.filter((c) => useOpeningOf(c.projectId)).map((c) => c.id);
    const periodDatesOf = groupBy(openingCashIds.length ? await scoped.paymentPeriod.findMany({ where: { contractId: { in: openingCashIds } }, select: { id: true, contractId: true, toDate: true } }) : [], (p) => p.contractId);
    const guaranteesOf = groupBy(await scoped.guarantee.findMany({ where: { projectId: { in: ids }, status: 'HIEU_LUC' }, select: { projectId: true, expiryDate: true } }), (g) => g.projectId ?? '');
    const waitingDiariesOf = groupBy(await scoped.siteDiary.findMany({ where: { projectId: { in: ids }, status: 'CHO_XAC_NHAN' }, select: { projectId: true, submittedAt: true } }), (d) => d.projectId);
    const changesOf = groupBy(mainIdsAll.length ? await scoped.contractChange.findMany({ where: { projectId: { in: ids }, contractId: { in: mainIdsAll }, kind: { in: ['PHAT_SINH', 'GIA_HAN'] }, status: { in: [...AWAITING_DECISION_STATUSES] } }, select: { projectId: true, kind: true, proposedAmount: true, proposedDays: true } }) : [], (c) => c.projectId);
    const milestonesOf = groupBy(await milestoneRows(scoped, { projectId: { in: ids } }, s.at), (m) => m.projectId);
    const progressOf = await activeScheduleProgresses(this.prisma, scoped, ids, s.at);
    const norms = await normComparisons(scoped, contractsAll.filter((c) => can(me, 'KHO_XEM', c.projectId)), s.at);
    const costIds = ids.filter((id) => can(me, 'CHI_PHI_XEM', id));
    const costs = costIds.length ? await loadCostReports(this.prisma, scoped, costIds, s.at, (id) => can(me, 'XEM_DON_GIA_GIAO_THAU', id)) : new Map<string, never>();

    for (const projectId of ids) {
      const seesCash = seesCashOf.get(projectId)!;
      const seesStock = can(me, 'KHO_XEM', projectId);
      const contracts = contractsOf.get(projectId) ?? [];
      const row: OverviewRow = {
        giaTriHopDong368: 0n,
        daNghiemThu368: seesCash ? 0n : null, daXuatHoaDon368: seesCash ? 0n : null, daThu368: seesCash ? 0n : null, conPhaiThu368: seesCash ? 0n : null, phaiThuQuaHan368: seesCash ? 0n : null,
        conPhaiTra: seesCash ? 0n : null, phaiTraQuaHan: seesCash ? 0n : null,
        tamUngNhanChuaThuHoi368: 0n, tamUngGiaoChuaThuHoi: 0n, phatSinhChoChapThuan: 0n,
        soPhatSinhChoChapThuan: 0, giaHanChoChapThuan: 0, soNgayGiaHanChoChapThuan: 0, mocQuaHan: 0,
        baoLanhSapHetHan: 0, baoLanhQuaHan: 0, nhatKyChoXacNhan: 0, nhatKyQuaHanXacNhan: 0,
        vuotDinhMucCanhBao: seesStock ? 0 : null, vuotDinhMucCanDuyet: seesStock ? 0 : null,
      };
      let hasJv = false;
      let hiddenSubcontracts = 0;
      const opening = openings.get(projectId) ?? null;
      const cutoff = opening?.cutoffIso ?? null;
      // Issue #52 mục 03 (TQ-1 docs/46: `?ngay=` là xem TẠI một ngày): chỉ cộng nghiệm thu và tiền thu phát sinh đến hết ngày xem,
      // và (khi có số đầu kỳ) sau ngày chốt. Trước đây chứng từ ghi sau ngày xem vẫn được cộng khi xem lại một ngày cũ.
      // Ngày xem trước ngày chốt thì số đầu kỳ chưa cộng (openingOverview trả null) — khi đó chứng từ trước ngày chốt được cộng như
      // dự án chưa có số đầu kỳ, để không mất phần đã phát sinh đến ngày xem.
      const useOpening = cutoff !== null && viewDay >= cutoff;
      const keep = (d: Date) => isoDay(d) <= viewDay && (!useOpening || afterCutoff(isoDay(d), cutoff));

      for (const contract of contracts) {
        const advanceBalance = (advancesOf.get(contract.id) ?? []).reduce((sum, a) => sum + outstandingAdvance(a), 0n);
        if (contract.direction === 'GIAO_THAU') {
          // Hợp đồng giao thầu: mọi số đều để lộ giá giao thầu, nên cần quyền xem đơn giá giao thầu (như báo cáo công nợ M5-2).
          if (!canSeeContractPriceTotals(out, contract)) {
            hiddenSubcontracts += 1;
            continue;
          }
          row.tamUngGiaoChuaThuHoi! += advanceBalance;
          if (seesCash) {
            const debt = debts.get(contract.id)!;
            row.conPhaiTra! += debt.phan368.conLai;
            row.phaiTraQuaHan! += debt.phan368.quaHan;
          }
          continue;
        }
        const members = (membersOf.get(contract.id) ?? []).map((m) => ({ id: m.id, role: m.role, value: m.value, isInternal: m.partner.isInternal, partnerId: m.partner.id, name: m.partner.name }));
        const share = { direction: 'NHAN_THAU' as const, partyBIsInternal: partyBOf.get(contract.partyBId)?.isInternal ?? false, members };
        const own = (amount: bigint) => ownShare(amount, share, null);
        if (members.length > 0) hasJv = true;
        // Giá trị hợp đồng: trần hôm nay (phiên bản hiệu lực tại ngày xét), chưa có phiên bản hiệu lực thì giá trị ban đầu — như báo cáo giá trị của M1.
        row.giaTriHopDong368 += selfShare(pickEffectiveVersion(versionsOf.get(contract.id) ?? [], s.at)?.value ?? contract.value, members, share.partyBIsInternal);
        row.tamUngNhanChuaThuHoi368 += own(advanceBalance);
        if (!seesCash) continue;
        // Ba mốc của M5 (docs/44): đã nghiệm thu – đã xuất hóa đơn – đã thu, cùng cách lấy số với API tổng hợp dòng tiền của hợp đồng.
        const ledger = ledgers.get(contract.id)!;
        const events = eventsOf.get(contract.id) ?? [];
        row.daNghiemThu368! += own(events.filter((e) => keep(e.acceptedDate)).reduce((sum, e) => sum + e.amount, 0n));
        // Issue #52 X09: chỉ hóa đơn đã lập đến hết ngày xem, trạng thái như tại ngày đó (invoices-as-of.ts).
        row.daXuatHoaDon368! += own(invoicedTotalAsOf(ledger.invoices, viewDay));
        row.daThu368! += own(ledger.liveEntries.filter((e) => keep(e.date)).reduce((sum, e) => sum + e.amount, 0n));
        const debt = debts.get(contract.id)!;
        if (!useOpening) {
          row.conPhaiThu368! += debt.phan368.conLai;
          row.phaiThuQuaHan368! += debt.phan368.quaHan;
        } else if (cutoff !== null) {
          // Kỳ thanh toán xếp theo ngày cuối kỳ (như doanh thu của TONG_HOP_SXKD_NAM), hóa đơn chưa gắn kỳ theo ngày hóa đơn.
          const periodDates = periodDatesOf.get(contract.id) ?? [];
          const dateOf = new Map<string, string>([...periodDates.map((p) => [p.id, isoDay(p.toDate)] as const), ...ledger.invoices.map((i) => [i.id, isoDay(i.date)] as const)]);
          const after = debtAfterCutoff(debt.khoan, dateOf, cutoff);
          row.conPhaiThu368! += after.conLai368;
          row.phaiThuQuaHan368! += after.quaHan368;
        }
      }
      const soDauKy = opening ? await this.addOpening(scoped, row, opening, contracts, seesCash, s.at) : null;
      // Còn hợp đồng giao thầu bị che: không trả số thiếu (dễ bị hiểu là số đủ) — trả null cho các số của giao thầu.
      if (hiddenSubcontracts > 0) {
        row.tamUngGiaoChuaThuHoi = null;
        row.conPhaiTra = null;
        row.phaiTraQuaHan = null;
      }

      // Bảo lãnh còn hiệu lực trên sổ: đến mốc nhắc (sắp hết hạn) hoặc đã quá ngày hết hạn — cùng mốc với bảng nhắc hạn.
      for (const g of guaranteesOf.get(projectId) ?? []) {
        const level = reminderLevel(g.expiryDate, s.at, s.thresholds);
        if (level?.kind === 'QUA_HAN') row.baoLanhQuaHan += 1;
        else if (level) row.baoLanhSapHetHan += 1;
      }
      const waiting = waitingDiariesOf.get(projectId) ?? [];
      row.nhatKyChoXacNhan = waiting.length;
      row.nhatKyQuaHanXacNhan = waiting.filter((d) => d.submittedAt && confirmationDueDate(d.submittedAt, s.at, s.confirmDays)).length;
      if (seesStock) {
        for (const contract of contracts) {
          const { rows } = norms.get(contract.id)!;
          row.vuotDinhMucCanhBao! += rows.filter((r) => r.level === 1).length;
          row.vuotDinhMucCanDuyet! += rows.filter((r) => r.level === 2).length;
        }
      }
      // M11-7 (docs/47 mục 10): phát sinh, gia hạn đã trình chưa có quyết định của các hợp đồng NHẬN THẦU (368 đề nghị bên giao thầu) —
      // cùng định nghĩa với ô số liệu của sổ thay đổi, nên bấm từ tổng quan ra sổ thay đổi thấy đúng số đó. Giá trị của hợp đồng nhận
      // thầu không bị che. Mốc quá hạn: mọi mốc của dự án chưa đạt mà đã qua ngày hiện hành (như dòng nhắc MOC_HOP_DONG).
      Object.assign(row, changeOverview(changesOf.get(projectId) ?? [], milestonesOf.get(projectId) ?? []));
      // M12-7d: % tiến độ của bản đang dùng (null khi chưa có) và % thực hiện chi phí (null khi không được xem hoặc chưa có dự toán đã duyệt).
      const progress = progressOf.get(projectId) ?? null;
      const costReport = costs.get(projectId);
      const cost = costReport?.budget ? { tyLe: costReport.report.tongHop.tyLeThucHienPhanVan, muc: costReport.report.tongHop.muc } : null;
      result.set(projectId, {
        ...row, coLienDanh: hasJv, soHopDongGiaoThauBiChe: hiddenSubcontracts, soDauKy,
        tienDoThucTePhanVan: progress ? progress.tongHop.tyLeThucTePhanVan : null,
        tienDoKeHoachPhanVan: progress ? progress.tongHop.tyLeKeHoachPhanVan : null,
        tienDoChenhLechPhanVan: progress ? progress.tongHop.chenhLechPhanVan : null,
        tienDoSoViecCham: progress ? progress.tongHop.soViecCham : null,
        chiPhiThucHienPhanVan: cost ? cost.tyLe : null,
        chiPhiMuc: cost ? cost.muc : null,
      });
    }
    return result;
  }
}
