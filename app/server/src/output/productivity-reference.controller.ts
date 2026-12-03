// M21-6 (docs/54 mục 3.5, 4.6, 4.7, 4.11; kiểm thử M21 số 11, 12): năng suất thực tế theo loại công việc, tổ đội, máy; kết thúc hạng mục đề
// xuất bộ số liệu tham khảo; loại ngày bất thường có lý do; trình – duyệt (người lập không tự duyệt); ngừng dùng; hàm tra cứu `referenceFor`
// cho M17-3.
// - Không có API nào trả năng suất từng người (PL-17): chỉ đến tổ đội; bộ số liệu không gắn tên người.
// - Năng suất (khối lượng, giờ) xem bằng DU_AN_XEM; tiền trong bộ số liệu (đơn giá trực tiếp) chỉ cho người có CHI_PHI_XEM của dự án nguồn.
// - Thư viện bộ số liệu là danh mục dùng chung toàn công ty: bộ đã duyệt / ngừng dùng hiện cho người có NANG_SUAT_SUA, NANG_SUAT_DUYET,
//   GIA_DU_THAU_XEM hoặc GIA_DU_THAU_SUA ở bất kỳ dự án nào; bộ nháp, chờ duyệt chỉ hiện cho người xem được dự án nguồn.
// - Kết thúc hạng mục: người có NANG_SUAT_SUA bấm (tự động khi tiến độ M12 đạt 100% chưa làm ở bản này). Mỗi loại công việc có trong
//   hạng mục (kể cả hạng mục con) một bộ nháp; đã có bộ nháp thì tính lại số (giữ ngày đã loại), bộ đang chờ duyệt thì bỏ qua.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { projectOr404 } from '../fieldwork/fieldwork-queries.js';
import { formatQuantity } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { formatNormRate } from '../stock/norm-calc.js';
import { scaledRate } from '../stock/norm-queries.js';
import { todayVn } from './daily-unit-cost.js';
import {
  isFullDay, priceMonthOf, productivityByCrew, productivityByMachine, productivityByWorkType, referenceDays, referenceValues, unitsPerHour, unitsPerWorkday, idleRatioBp,
  workTypeView, type LineDayFact, type ReferenceValueRow,
} from './productivity-actual-calc.js';
import { dailyCostsOf, loadLineDayFacts, wbsSubtree } from './productivity-actual.js';
import { effectiveProductivityNormAt } from './productivity-calc.js';
import { hoursPerUnit } from './daily-unit-cost-calc.js';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (text: string) => new Date(`${text}T00:00:00.000Z`);
const rate6 = (v: bigint | null) => (v === null ? null : formatNormRate(v));
const fmt4 = (v: bigint | null) => (v === null ? null : formatQuantity(v));
const REFERENCE_KINDS = ['GIO_CONG_TREN_DV', 'GIO_MAY_TREN_DV', 'VAT_TU_TREN_DV', 'DON_GIA_TRUC_TIEP'] as const;
const LIBRARY_PERMISSIONS = ['NANG_SUAT_SUA', 'NANG_SUAT_DUYET', 'GIA_DU_THAU_XEM', 'GIA_DU_THAU_SUA'] as const;

const zReason = z.string().trim().min(1, 'Phải ghi lý do.').max(500);
const UpdateInput = z.object({
  dieuKien: z.string().trim().max(2000).nullable().optional(),
  loaiNgay: z.array(z.object({ ngay: zDate, lyDo: z.string().trim().min(1, 'Loại ngày bất thường phải ghi lý do.').max(500) }).strict()).max(500).optional(),
}).strict();
const ReasonInput = z.object({ lyDo: zReason }).strict();

type SetRow = NonNullable<Awaited<ReturnType<PrismaService['productivityReferenceSet']['findUnique']>>> & {
  values: { kind: string; machineType: string | null; materialId: string | null; rate: { toFixed(n: number): string } | null; amount: bigint | null; basisQuantity: { toFixed(n: number): string }; daysWithData: number; daysExcluded: number; sortOrder: number }[];
  excludedDays: { date: Date; reason: string }[];
};

/** Bộ số liệu đã duyệt dùng cho đấu thầu (M17-3): mới nhất trước; tiền chỉ cho người có CHI_PHI_XEM của dự án nguồn; chưa có thì rỗng. */
export async function referenceFor(
  prisma: PrismaService, me: UserContext, workTypeId: string, kind: (typeof REFERENCE_KINDS)[number], opts: { materialId?: string | null; machineType?: string | null } = {},
) {
  const sets = await prisma.productivityReferenceSet.findMany({
    where: { workTypeId, status: 'DA_DUYET' },
    include: { values: { where: { kind, ...(opts.materialId ? { materialId: opts.materialId } : {}), ...(opts.machineType ? { machineType: opts.machineType } : {}) } } },
    orderBy: [{ approvedAt: 'desc' }, { code: 'desc' }],
  });
  const projects = new Map((await prisma.project.findMany({ where: { id: { in: [...new Set(sets.map((s) => s.sourceProjectId))] } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
  return sets.flatMap((s) => s.values.map((v) => ({
    maBo: s.code, boId: s.id, congTrinh: projects.get(s.sourceProjectId) ?? null, tuNgay: iso(s.fromDate), denNgay: iso(s.toDate), thangGia: iso(s.priceMonth).slice(0, 7),
    loai: v.kind, loaiMay: v.machineType, vatTuId: v.materialId,
    haoPhi: v.rate ? formatNormRate(scaledRate(v.rate)) : null,
    donGia: v.amount === null ? null : can(me, 'CHI_PHI_XEM', s.sourceProjectId) ? v.amount : null,
    khoiLuongCanCu: v.basisQuantity.toFixed(4), soNgayCoSoLieu: v.daysWithData, soNgayBiLoai: v.daysExcluded, dieuKien: s.conditions, coToThauPhu: s.hasSubcontractCrew,
  })));
}

@Controller()
export class ProductivityReferenceController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Năng suất thực tế (mục 4.6)

  @Get('du-an/:projectId/nang-suat')
  async productivity(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('tuNgay') tuNgay?: string, @Query('denNgay') denNgay?: string, @Query('loaiCongViecId') loaiCongViecId?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const to = denNgay ? iso(parseInput(zDate, denNgay)) : todayVn();
    const from = tuNgay ? iso(parseInput(zDate, tuNgay)) : iso(new Date(day(to).getTime() - 89 * 86_400_000));
    if (from > to) throw new BadRequestException('Từ ngày phải trước hoặc bằng đến ngày.');
    const wt = loaiCongViecId ? parseInput(zUuid, loaiCongViecId) : null;
    const facts = (await loadLineDayFacts(this.prisma, projectId, from, to)).filter((f) => !wt || f.workTypeId === wt);
    const byType = productivityByWorkType(facts);
    const typeIds = [...new Set(facts.map((f) => f.workTypeId).filter((x): x is string => Boolean(x)))];
    const [types, norms, refs] = await Promise.all([
      this.prisma.workType.findMany({ where: { id: { in: typeIds } }, select: { id: true, code: true, name: true, standardUnit: true } }),
      this.prisma.productivityNorm.findMany({ where: { scope: 'LOAI_CONG_VIEC', workTypeId: { in: typeIds }, status: 'DA_DUYET' }, include: { machines: true } }),
      this.prisma.productivityReferenceSet.findMany({ where: { workTypeId: { in: typeIds }, status: 'DA_DUYET' }, include: { values: true }, orderBy: { approvedAt: 'desc' } }),
    ]);
    const typeOf = new Map(types.map((x) => [x.id, x]));
    const crew = productivityByCrew(facts);
    const machines = productivityByMachine(facts);
    const crewInfo = new Map(crew.rows.length ? (await this.prisma.crew.findMany({ where: { id: { in: [...new Set(crew.rows.map((r) => r.crewId))] } }, select: { id: true, code: true, name: true, kind: true } })).map((c) => [c.id, c]) : []);
    const machineInfo = new Map(machines.length ? (await this.prisma.machine.findMany({ where: { id: { in: [...new Set(machines.map((m) => m.machineId))] } }, select: { id: true, code: true, name: true, machineType: true } })).map((m) => [m.id, m]) : []);
    const typeView = (id: string) => (typeOf.get(id) ? { id, ma: typeOf.get(id)!.code, ten: typeOf.get(id)!.name, donViChuan: typeOf.get(id)!.standardUnit } : { id, ma: null, ten: null, donViChuan: null });
    return {
      tuNgay: from, denNgay: to,
      ghiChu: 'Chỉ dùng ngày có khối lượng nhật ký đã xác nhận và giờ công trên thẻ đã duyệt. Không có năng suất từng người.',
      theoLoaiCongViec: [...byType.values()].map((w) => {
        const norm = effectiveProductivityNormAt(norms.filter((n) => n.workTypeId === w.workTypeId), day(to));
        const view = workTypeView(w);
        return {
          loaiCongViec: typeView(w.workTypeId), ...view,
          dinhMuc: norm ? { phienBan: norm.version, gioCongTrenDv: formatNormRate(scaledRate(norm.laborHoursPerUnit)), may: norm.machines.map((m) => ({ loaiMay: m.machineType, donVi: m.unit, haoPhi: formatNormRate(scaledRate(m.ratePerUnit)) })) } : null,
          boThamKhao: refs.filter((r) => r.workTypeId === w.workTypeId).map((r) => ({ ma: r.code, gioCongTrenDv: (() => { const v = r.values.find((x) => x.kind === 'GIO_CONG_TREN_DV'); return v?.rate ? formatNormRate(scaledRate(v.rate)) : null; })(), soNgay: r.values[0]?.daysWithData ?? 0 })),
        };
      }),
      theoTo: crew.rows.map((r) => ({
        to: crewInfo.get(r.crewId) ? { id: r.crewId, ma: crewInfo.get(r.crewId)!.code, ten: crewInfo.get(r.crewId)!.name, loai: crewInfo.get(r.crewId)!.kind } : { id: r.crewId, ma: null, ten: null, loai: null },
        loaiCongViec: typeView(r.workTypeId), soNgay: r.days, khoiLuongChuan: fmt4(r.standardQuantity), cong: fmt4(r.workdays),
        donViTrenCong: fmt4(unitsPerWorkday(r.standardQuantity, r.workdays)), gioCongTrenDv: rate6(hoursPerUnit(r.laborMinutes, r.standardQuantity)),
      })),
      khongTachDuocTheoTo: crew.unsplit,
      theoMay: machines.map((m) => ({
        may: machineInfo.get(m.machineId) ? { id: m.machineId, ma: machineInfo.get(m.machineId)!.code, ten: machineInfo.get(m.machineId)!.name, loaiMay: m.machineType } : { id: m.machineId, ma: null, ten: null, loaiMay: m.machineType },
        loaiCongViec: typeView(m.workTypeId), soNgay: m.days, khoiLuongChuan: fmt4(m.standardQuantity), gioChay: fmt4(BigInt(Math.round((m.runMinutes * 10_000) / 60))),
        donViTrenGioMay: fmt4(unitsPerHour(m.standardQuantity, m.runMinutes)), tyLeGioChoPhanVan: idleRatioBp(m.runMinutes, m.idleMinutes),
      })),
    };
  }

  // ---------------------------------------------------------------- Bộ số liệu tham khảo (mục 3.5, 4.7)

  /** Ngày của bộ (mọi ngày có số liệu đầy đủ của loại công việc trong hạng mục) và số liệu tính lại theo ngày bị loại. */
  private async compute(projectId: string, wbsNodeId: string | null, workTypeId: string, excluded: ReadonlySet<string>) {
    const subtree = wbsNodeId ? await wbsSubtree(this.prisma, projectId, wbsNodeId) : null;
    const facts = (await loadLineDayFacts(this.prisma, projectId, null, todayVn())).filter((f) => f.workTypeId === workTypeId && (!subtree || (f.wbsNodeId !== null && subtree.has(f.wbsNodeId))));
    const costs = await dailyCostsOf(this.prisma, projectId, [...new Set(facts.map((f) => f.boqLineKey))]);
    const days = referenceDays(facts, costs);
    return { facts, days, values: referenceValues(days, excluded), subcontract: facts.some((f) => isFullDay(f) && [...f.crews.values()].some((c) => c.kind === 'THAU_PHU' && c.laborMinutes > 0)) };
  }

  private async nextCode(year: string): Promise<string> {
    const n = await this.prisma.productivityReferenceSet.count({ where: { code: { startsWith: `TK-${year}-` } } });
    return `TK-${year}-${String(n + 1).padStart(4, '0')}`;
  }

  private valueData(rows: readonly ReferenceValueRow[]) {
    return rows.map((r, i) => ({ kind: r.kind, machineType: r.machineType, materialId: r.materialId, rate: r.rate === null ? null : formatNormRate(r.rate), amount: r.amount, basisQuantity: formatQuantity(r.basisQuantity), daysWithData: r.daysWithData, daysExcluded: r.daysExcluded, sortOrder: i }));
  }

  private async setOr404(id: string): Promise<SetRow> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy bộ số liệu tham khảo.');
    const set = await this.prisma.productivityReferenceSet.findUnique({ where: { id }, include: { values: { orderBy: { sortOrder: 'asc' } }, excludedDays: { orderBy: { date: 'asc' } } } });
    if (!set) throw new NotFoundException('Không tìm thấy bộ số liệu tham khảo.');
    return set as unknown as SetRow;
  }

  /** Ai thấy bộ: bộ đã duyệt/ngừng dùng — người có quyền thư viện ở bất kỳ dự án nào; bộ nháp/chờ duyệt — người xem được dự án nguồn. */
  private visible(me: UserContext, set: { status: string; sourceProjectId: string }): boolean {
    if (can(me, 'DU_AN_XEM', set.sourceProjectId)) return true;
    return (set.status === 'DA_DUYET' || set.status === 'NGUNG_DUNG') && LIBRARY_PERMISSIONS.some((p) => canAnywhere(me, p));
  }

  private view(me: UserContext, set: SetRow) {
    const money = can(me, 'CHI_PHI_XEM', set.sourceProjectId);
    return {
      id: set.id, ma: set.code, loaiCongViecId: set.workTypeId, duAnNguonId: set.sourceProjectId, hangMucId: set.wbsNodeId,
      tuNgay: iso(set.fromDate), denNgay: iso(set.toDate), thangGia: iso(set.priceMonth).slice(0, 7), trangThai: set.status, dieuKien: set.conditions,
      coToThauPhu: set.hasSubcontractCrew, nhanToThauPhu: set.hasSubcontractCrew ? 'Có tổ thầu phụ chấm công trong số liệu.' : null,
      nguoiLapId: set.createdById, nguoiTrinhId: set.submittedById, nguoiDuyetId: set.approvedById, duyetLuc: set.approvedAt, lyDoTraLai: set.returnReason, lyDoNgung: set.stopReason,
      giaTri: set.values.map((v) => ({
        loai: v.kind, loaiMay: v.machineType, vatTuId: v.materialId, haoPhi: v.rate ? formatNormRate(scaledRate(v.rate)) : null,
        donGia: v.amount === null ? null : money ? v.amount : null, khoiLuongCanCu: v.basisQuantity.toFixed(4), soNgayCoSoLieu: v.daysWithData, soNgayBiLoai: v.daysExcluded,
      })),
      ngayBiLoai: set.excludedDays.map((d) => ({ ngay: iso(d.date), lyDo: d.reason })),
    };
  }

  /** Kết thúc hạng mục: đề xuất bộ nháp cho mỗi loại công việc có ngày số liệu đầy đủ trong hạng mục (kể cả hạng mục con). */
  @Post('du-an/:projectId/hang-muc/:wbsNodeId/ket-thuc')
  async finishWbs(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Param('wbsNodeId') wbsNodeId: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'NANG_SUAT_SUA', projectId);
    const node = zUuid.safeParse(wbsNodeId).success ? await scoped.wbsNode.findFirst({ where: { id: wbsNodeId, projectId }, select: { id: true } }) : null;
    if (!node) throw new NotFoundException('Không tìm thấy hạng mục trong dự án.');
    const subtree = await wbsSubtree(this.prisma, projectId, wbsNodeId);
    const facts = (await loadLineDayFacts(this.prisma, projectId, null, todayVn())).filter((f) => f.wbsNodeId !== null && subtree.has(f.wbsNodeId) && f.workTypeId && isFullDay(f));
    const typeIds = [...new Set(facts.map((f) => f.workTypeId!))].sort();
    const created: SetRow[] = [];
    const skipped: { loaiCongViecId: string; lyDo: string }[] = [];
    for (const workTypeId of typeIds) {
      const open = await this.prisma.productivityReferenceSet.findFirst({ where: { sourceProjectId: projectId, wbsNodeId, workTypeId, status: { in: ['NHAP', 'CHO_DUYET'] } }, include: { excludedDays: true } });
      if (open?.status === 'CHO_DUYET') {
        skipped.push({ loaiCongViecId: workTypeId, lyDo: `Bộ ${open.code} đang chờ duyệt.` });
        continue;
      }
      const excluded = new Set((open?.excludedDays ?? []).map((d) => iso(d.date)));
      const r = await this.compute(projectId, wbsNodeId, workTypeId, excluded);
      if (!r.days.length) continue;
      const fromIso = r.days[0]!.date;
      const toIso = r.days.at(-1)!.date;
      const data = { fromDate: day(fromIso), toDate: day(toIso), priceMonth: day(priceMonthOf(fromIso, toIso)), hasSubcontractCrew: r.subcontract };
      const id = await this.prisma.$transaction(async (tx) => {
        if (open) {
          await tx.productivityReferenceValue.deleteMany({ where: { setId: open.id } });
          await tx.productivityReferenceSet.update({ where: { id: open.id }, data: { ...data, values: { create: this.valueData(r.values) } } });
          await writeAudit(tx, { entityType: 'ProductivityReferenceSet', entityId: open.id, action: 'TINH_LAI', projectId, userId: me.userId, after: { ma: open.code } });
          return open.id;
        }
        const code = await this.nextCode(toIso.slice(0, 4));
        const row = await tx.productivityReferenceSet.create({ data: { code, workTypeId, sourceProjectId: projectId, wbsNodeId, createdById: me.userId, ...data, values: { create: this.valueData(r.values) } } });
        await writeAudit(tx, { entityType: 'ProductivityReferenceSet', entityId: row.id, action: 'DE_XUAT', projectId, userId: me.userId, after: { ma: code, loaiCongViecId: workTypeId, hangMucId: wbsNodeId } });
        return row.id;
      });
      created.push(await this.setOr404(id));
    }
    return { boDeXuat: created.map((s) => this.view(me, s)), boQua: skipped };
  }

  /** Thư viện bộ số liệu (lọc loại công việc, trạng thái, dự án nguồn). */
  @Get('bo-tham-khao')
  async list(@CurrentUser() me: UserContext, @Query('loaiCongViecId') loaiCongViecId?: string, @Query('trangThai') trangThai?: string, @Query('duAnId') duAnId?: string) {
    if (!LIBRARY_PERMISSIONS.some((p) => canAnywhere(me, p)) && !(duAnId && can(me, 'DU_AN_XEM', duAnId))) throw new ForbiddenException('Bạn không có quyền xem thư viện bộ số liệu tham khảo.');
    const status = trangThai ? parseInput(z.enum(['NHAP', 'CHO_DUYET', 'DA_DUYET', 'NGUNG_DUNG']), trangThai) : undefined;
    const sets = await this.prisma.productivityReferenceSet.findMany({
      where: { ...(loaiCongViecId ? { workTypeId: parseInput(zUuid, loaiCongViecId) } : {}), ...(status ? { status } : {}), ...(duAnId ? { sourceProjectId: parseInput(zUuid, duAnId) } : {}) },
      include: { values: { orderBy: { sortOrder: 'asc' } }, excludedDays: { orderBy: { date: 'asc' } } },
      orderBy: [{ createdAt: 'desc' }, { code: 'desc' }],
    });
    return (sets as unknown as SetRow[]).filter((s) => this.visible(me, s)).map((s) => this.view(me, s));
  }

  /** Hàm tra cứu cho M17-3: bộ đã duyệt cùng loại công việc, mới nhất trước; chưa có thì rỗng. */
  @Get('bo-tham-khao/tra-cuu')
  async lookup(@CurrentUser() me: UserContext, @Query('loaiCongViecId') loaiCongViecId: string, @Query('loai') loai?: string, @Query('vatTuId') vatTuId?: string, @Query('loaiMay') loaiMay?: string) {
    if (!LIBRARY_PERMISSIONS.some((p) => canAnywhere(me, p))) throw new ForbiddenException('Bạn không có quyền tra cứu bộ số liệu tham khảo.');
    const kind = parseInput(z.enum(REFERENCE_KINDS), loai ?? 'GIO_CONG_TREN_DV');
    return referenceFor(this.prisma, me, parseInput(zUuid, loaiCongViecId), kind, { materialId: vatTuId ? parseInput(zUuid, vatTuId) : null, machineType: loaiMay ?? null });
  }

  /** Chi tiết bộ: số liệu, ngày có số liệu (đánh dấu ngày bị loại và lý do), điều kiện thi công. */
  @Get('bo-tham-khao/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const set = await this.setOr404(id);
    if (!this.visible(me, set)) throw new NotFoundException('Không tìm thấy bộ số liệu tham khảo.');
    const excluded = new Map(set.excludedDays.map((d) => [iso(d.date), d.reason]));
    const r = await this.compute(set.sourceProjectId, set.wbsNodeId, set.workTypeId, new Set(excluded.keys()));
    return {
      ...this.view(me, set),
      ngay: r.days.map((d) => ({ ngay: d.date, khoiLuongChuan: formatQuantity(d.standardQuantity), gioCong: formatQuantity(BigInt(Math.round((d.laborMinutes * 10_000) / 60))), gioCongTrenDv: rate6(hoursPerUnit(d.laborMinutes, d.standardQuantity)), biLoai: excluded.has(d.date), lyDo: excluded.get(d.date) ?? null })),
    };
  }

  /** Sửa bộ nháp: điều kiện thi công, ngày bị loại (bắt buộc lý do) — số liệu tính lại ngay. */
  @Put('bo-tham-khao/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const set = await this.setOr404(id);
    if (!can(me, 'DU_AN_XEM', set.sourceProjectId)) throw new NotFoundException('Không tìm thấy bộ số liệu tham khảo.');
    requirePermission(me, 'NANG_SUAT_SUA', set.sourceProjectId);
    if (set.status !== 'NHAP') throw new ConflictException('Chỉ sửa được bộ nháp. Bộ đã duyệt không sửa; sai thì ngừng dùng và lập bộ mới.');
    const input = parseInput(UpdateInput, body);
    const excludedList = input.loaiNgay ?? set.excludedDays.map((d) => ({ ngay: d.date, lyDo: d.reason }));
    const excluded = new Set(excludedList.map((d) => iso(d.ngay)));
    if (excluded.size !== excludedList.length) throw new BadRequestException('Ngày bị loại bị ghi lặp.');
    const r = await this.compute(set.sourceProjectId, set.wbsNodeId, set.workTypeId, excluded);
    const known = new Set(r.days.map((d) => d.date));
    const unknown = [...excluded].filter((d) => !known.has(d));
    if (unknown.length) throw new BadRequestException(`Ngày không có trong số liệu của bộ: ${unknown.join(', ')}.`);
    if (!r.values.length) throw new BadRequestException('Loại hết các ngày thì bộ không còn số liệu.');
    await this.prisma.$transaction(async (tx) => {
      await tx.productivityReferenceExcludedDay.deleteMany({ where: { setId: id } });
      await tx.productivityReferenceValue.deleteMany({ where: { setId: id } });
      await tx.productivityReferenceSet.update({
        where: { id },
        data: {
          ...(input.dieuKien !== undefined ? { conditions: input.dieuKien || null } : {}),
          excludedDays: { create: excludedList.map((d) => ({ date: d.ngay, reason: d.lyDo })) },
          values: { create: this.valueData(r.values) },
        },
      });
      await writeAudit(tx, { entityType: 'ProductivityReferenceSet', entityId: id, action: 'SUA', projectId: set.sourceProjectId, userId: me.userId, after: { ngayBiLoai: excludedList.map((d) => ({ ngay: iso(d.ngay), lyDo: d.lyDo })), dieuKien: input.dieuKien } });
    });
    return this.view(me, await this.setOr404(id));
  }

  @Post('bo-tham-khao/:id/trinh')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const set = await this.setOr404(id);
    if (!can(me, 'DU_AN_XEM', set.sourceProjectId)) throw new NotFoundException('Không tìm thấy bộ số liệu tham khảo.');
    requirePermission(me, 'NANG_SUAT_SUA', set.sourceProjectId);
    if (set.status !== 'NHAP') throw new ConflictException('Chỉ trình được bộ nháp.');
    if (!set.values.length) throw new BadRequestException('Bộ chưa có số liệu.');
    return this.transition(me, set, 'CHO_DUYET', { submittedById: me.userId, submittedAt: new Date(), returnReason: null }, 'TRINH');
  }

  @Post('bo-tham-khao/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const set = await this.setOr404(id);
    if (!this.visible(me, set)) throw new NotFoundException('Không tìm thấy bộ số liệu tham khảo.');
    requirePermission(me, 'NANG_SUAT_DUYET', set.sourceProjectId);
    // IAM-02: người lập, người trình không tự duyệt.
    requireDifferentApprover(set.createdById, me.userId);
    requireDifferentApprover(set.submittedById, me.userId);
    if (set.status !== 'CHO_DUYET') throw new ConflictException('Bộ không ở trạng thái chờ duyệt.');
    return this.transition(me, set, 'DA_DUYET', { approvedById: me.userId, approvedAt: new Date() }, 'DUYET');
  }

  @Post('bo-tham-khao/:id/tra-lai')
  async returnSet(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const set = await this.setOr404(id);
    if (!this.visible(me, set)) throw new NotFoundException('Không tìm thấy bộ số liệu tham khảo.');
    requirePermission(me, 'NANG_SUAT_DUYET', set.sourceProjectId);
    const { lyDo } = parseInput(ReasonInput, body);
    if (set.status !== 'CHO_DUYET') throw new ConflictException('Bộ không ở trạng thái chờ duyệt.');
    return this.transition(me, set, 'NHAP', { returnReason: lyDo }, 'TRA_LAI');
  }

  @Post('bo-tham-khao/:id/ngung-dung')
  async stop(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const set = await this.setOr404(id);
    if (!this.visible(me, set)) throw new NotFoundException('Không tìm thấy bộ số liệu tham khảo.');
    requirePermission(me, 'NANG_SUAT_DUYET', set.sourceProjectId);
    const { lyDo } = parseInput(ReasonInput, body);
    if (set.status !== 'DA_DUYET') throw new ConflictException('Chỉ ngừng dùng được bộ đã duyệt.');
    return this.transition(me, set, 'NGUNG_DUNG', { stoppedById: me.userId, stoppedAt: new Date(), stopReason: lyDo }, 'NGUNG_DUNG');
  }

  private async transition(me: UserContext, set: SetRow, status: 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'NGUNG_DUNG', data: Record<string, unknown>, action: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.productivityReferenceSet.update({ where: { id: set.id }, data: { status, ...data } });
      await writeAudit(tx, { entityType: 'ProductivityReferenceSet', entityId: set.id, action, projectId: set.sourceProjectId, userId: me.userId, before: { trangThai: set.status }, after: { trangThai: status, ...(data.returnReason ? { lyDo: data.returnReason } : {}), ...(data.stopReason ? { lyDo: data.stopReason } : {}) } });
    });
    return this.view(me, await this.setOr404(set.id));
  }
}
