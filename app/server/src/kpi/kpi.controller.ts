// M18-1 (docs/51 mục M18.3–M18.5; kiểm thử M18 số 1–6): bộ chỉ tiêu KPI của dự án và đơn vị theo kỳ.
// - Thư viện chỉ tiêu: chỉ tiêu tự động khai trong mã (kpi-library.ts), chỉ tiêu nhập tay lưu ở KpiDefinition. Không có ngôn ngữ công thức.
// - Luồng: NHAP (lập, sửa dòng) → DANG_THEO_DOI (tổng trọng số đúng 10.000; giá trị tính khi xem, không lưu, có "tính lúc …")
//   → chốt kỳ: CHO_DUYET (chụp giá trị mọi dòng, chấm điểm, mở phiên duyệt M14 loại KPI) → DA_DUYET. Trả lại: về DANG_THEO_DOI, bỏ bản chụp.
// - Người được đánh giá không tự sửa kết quả: chỉ huy trưởng, giám đốc dự án của dự án (người thuộc đơn vị với bộ đơn vị) không điều chỉnh,
//   không duyệt. Điều chỉnh bắt buộc lý do, giữ nguyên số máy tính bên cạnh. Chỉ tiêu nhập tay: người nhập khác người duyệt, bắt buộc minh chứng.
// - Phạm vi: bộ dự án — dự án người xem thấy (cùng tập với lớp lọc) và có KPI_XEM / KPI_LAP ở dự án; bộ đơn vị — người thuộc đơn vị đó
//   (Employee.orgUnitId), trưởng đơn vị, hoặc vai trò toàn công ty có KPI_XEM / KPI_LAP. KpiScorecard miễn lớp lọc (project-scope.ts).
// - Che: chỉ tiêu tiền (THU_TIEN_KY, NO_QUA_HAN, GIA_TRI_NGHIEM_THU_KY, GIA_TRI_THANH_TOAN_CHOT_KY, CHI_PHI_THUC_HIEN; giá trị vượt của VUOT_DINH_MUC theo KHO_XEM_GIA) — người không có quyền xem tiền của phân hệ gốc thấy
//   điểm nhưng giá trị là null.
// - Không có quy tắc pháp lý nào ở đây (docs/51 mục M18.4). KPI cá nhân là M20-6.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, inProjectSet, visibleProjects, type UserContext } from '../access/user-context.js';
import type { DocInfo } from '../approvals/approval-doc-types.js';
import { decideDocumentApproval, startDocumentApproval } from '../approvals/module-link.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { userNames } from '../fieldwork/fieldwork-queries.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { bandPoint, bandProblems, effectiveValue, formatPoint, periodProblem, totalPoint, weightProblems, type KpiBand, type KpiDirection } from './kpi-calc.js';
import { AUTO_KPI_BY_CODE, AUTO_KPIS, type KpiRecord, type KpiResult } from './kpi-library.js';

const zInt = z.union([z.string().regex(/^-?\d{1,18}$/, 'Phải là số nguyên.'), z.number().int()]).transform((v) => BigInt(v));
const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zReason = z.string().trim().min(1, 'Phải ghi lý do.').max(1000);
const BandInput = z.object({ nguong: zInt, diem: z.union([z.string(), z.number()]).transform((v) => String(v)) });
const LineInput = z.object({ maChiTieu: z.string().trim().min(1).max(60), mucTieu: zInt.nullable().optional(), trongSoPhanVan: z.number().int(), bac: z.array(BandInput).max(20) });
const LinesInput = z.object({ dong: z.array(LineInput).max(40) });
const DefinitionInput = z.object({
  ma: z.string().trim().regex(/^[A-Z0-9_]{2,60}$/, 'Mã chỉ tiêu viết hoa không dấu, dùng chữ số và gạch dưới.'),
  ten: z.string().trim().min(1).max(200),
  donVi: z.enum(['PHAN_VAN', 'DONG', 'SO_LUONG', 'NGAY']),
  chieuTot: z.enum(['CAO_TOT', 'THAP_TOT']),
  apDung: z.array(z.enum(['DU_AN', 'DON_VI'])).min(1),
  moTa: zText(2000),
});
const TemplateInput = z.object({ ten: z.string().trim().min(1).max(200), doiTuong: z.enum(['DU_AN', 'DON_VI']), dong: z.array(LineInput).max(40), dangDung: z.boolean().optional() });
const CreateInput = z.object({
  doiTuong: z.enum(['DU_AN', 'DON_VI']),
  duAnId: zUuid.nullable().optional(),
  donViId: zUuid.nullable().optional(),
  loaiKy: z.enum(['THANG', 'QUY', 'NAM']),
  tuNgay: z.string(),
  denNgay: z.string(),
  mauId: zUuid.nullable().optional(),
  ghiChu: zText(1000),
});
const ManualInput = z.object({ giaTri: zInt, minhChung: z.string().trim().min(1, 'Chỉ tiêu nhập tay bắt buộc có minh chứng (ghi chú hoặc tệp).').max(2000), tepId: zUuid.nullable().optional() });
const AdjustInput = z.object({ giaTri: zInt, lyDo: zReason });
const DecideInput = z.object({ thayCho: zUuid.nullable().optional() });
const ReturnInput = z.object({ lyDo: zReason, thayCho: zUuid.nullable().optional() });

type LineSpec = z.infer<typeof LineInput>;
type Scorecard = Prisma.KpiScorecardGetPayload<{ include: { lines: true } }>;
type Line = Scorecard['lines'][number];
type Tx = Prisma.TransactionClient;

interface KpiMeta {
  code: string;
  name: string;
  unit: string;
  direction: KpiDirection;
  appliesTo: readonly string[];
  manual: boolean;
  moneyPermission: 'DONG_TIEN_XEM' | 'CHI_PHI_XEM' | null;
  coHam: boolean;
  description: string | null;
  /** M18-1b: quyền xem số tiền từng bản ghi và ghi chú (giá trị chỉ tiêu vẫn hiện), ví dụ giá trị vượt định mức cần KHO_XEM_GIA. */
  recordValuePermission?: 'KHO_XEM_GIA';
  maskedNote?: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const STATUS_TEXT: Record<string, string> = { NHAP: 'nháp', DANG_THEO_DOI: 'đang theo dõi', CHO_DUYET: 'chờ duyệt', DA_DUYET: 'đã duyệt' };

/** Ngữ cảnh đọc toàn quyền dùng khi CHỐT KỲ: bản chụp không phụ thuộc quyền xem tiền của người bấm chốt. */
function snapshotContext(me: UserContext): UserContext {
  return { userId: me.userId, username: me.username, fullName: me.fullName, roles: [{ role: 'QUAN_TRI', projectId: null }], grants: [] };
}

const bandsOf = (json: Prisma.JsonValue): KpiBand[] => (Array.isArray(json) ? json : []).map((b) => {
  const o = b as { nguong?: string; diem?: string };
  return { nguong: BigInt(o.nguong ?? '0'), diem: String(o.diem ?? '0') };
});
const bandsJson = (bands: readonly KpiBand[]) => bands.map((b) => ({ nguong: b.nguong.toString(), diem: b.diem }));

@Controller()
export class KpiController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Thư viện chỉ tiêu

  @Get('chi-tieu/thu-vien')
  async library(@CurrentUser() me: UserContext) {
    this.requireAnyKpi(me);
    const manual = await this.prisma.kpiDefinition.findMany({ orderBy: { code: 'asc' } });
    return {
      chiTieu: [
        ...AUTO_KPIS.map((k) => ({ ma: k.code, ten: k.name, donVi: k.unit, chieuTot: k.direction, apDung: k.appliesTo, nguon: 'TU_DONG', coHam: k.coHam, moTa: k.description, quyenXemTien: k.moneyPermission, dangDung: k.coHam })),
        ...manual.map((d) => ({ ma: d.code, ten: d.name, donVi: d.unit, chieuTot: d.direction, apDung: d.appliesTo, nguon: 'NHAP_TAY', coHam: false, moTa: d.description, quyenXemTien: null, dangDung: d.active })),
      ],
      ghiChu: 'Chỉ tiêu tự động tính từ số liệu của phân hệ gốc, không có công thức người dùng tự viết. Chỉ tiêu nhập tay bắt buộc có minh chứng.',
    };
  }

  @Post('chi-tieu/dinh-nghia')
  async createDefinition(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'KPI_LAP', null);
    const input = parseInput(DefinitionInput, body);
    if (AUTO_KPI_BY_CODE.has(input.ma) || (await this.prisma.kpiDefinition.findUnique({ where: { code: input.ma } }))) throw new ConflictException(`Mã chỉ tiêu ${input.ma} đã có.`);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.kpiDefinition.create({ data: { code: input.ma, name: input.ten, unit: input.donVi, direction: input.chieuTot, appliesTo: input.apDung, description: input.moTa || null, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'KpiDefinition', entityId: created.id, action: 'LAP', projectId: null, userId: me.userId, after: created });
      return created;
    });
    return { id: row.id, ma: row.code };
  }

  // ---------------------------------------------------------------- Mẫu bộ chỉ tiêu

  @Get('chi-tieu/mau')
  async templates(@CurrentUser() me: UserContext) {
    this.requireAnyKpi(me);
    const rows = await this.prisma.kpiTemplate.findMany({ orderBy: { createdAt: 'asc' } });
    return rows.map((r) => ({ id: r.id, ten: r.name, doiTuong: r.objectKind, dangDung: r.active, dong: r.lines }));
  }

  @Post('chi-tieu/mau')
  async createTemplate(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'KPI_LAP', null);
    const input = parseInput(TemplateInput, body);
    await this.assertLines(input.dong, input.doiTuong, false);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.kpiTemplate.create({ data: { name: input.ten, objectKind: input.doiTuong, lines: this.linesJson(input.dong), active: input.dangDung ?? true, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'KpiTemplate', entityId: created.id, action: 'LAP', projectId: null, userId: me.userId, after: created });
      return created;
    });
    return { id: row.id, ten: row.name, doiTuong: row.objectKind, dangDung: row.active, dong: row.lines };
  }

  @Put('chi-tieu/mau/:id')
  async updateTemplate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'KPI_LAP', null);
    const before = await this.prisma.kpiTemplate.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!before) throw new NotFoundException('Không tìm thấy mẫu bộ chỉ tiêu.');
    const input = parseInput(TemplateInput, body);
    await this.assertLines(input.dong, input.doiTuong, false);
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.kpiTemplate.update({ where: { id: before.id }, data: { name: input.ten, objectKind: input.doiTuong, lines: this.linesJson(input.dong), active: input.dangDung ?? before.active } });
      await writeAudit(tx, { entityType: 'KpiTemplate', entityId: before.id, action: 'SUA', projectId: null, userId: me.userId, before, after: updated });
      return updated;
    });
    return { id: row.id, ten: row.name, doiTuong: row.objectKind, dangDung: row.active, dong: row.lines };
  }

  // ---------------------------------------------------------------- Bộ chỉ tiêu

  @Get('chi-tieu/bo')
  async list(@CurrentUser() me: UserContext, @Query('duAnId') duAnId?: string, @Query('donViId') donViId?: string, @Query('tuNgay') tuNgay?: string) {
    this.requireAnyKpi(me, true);
    const where: Prisma.KpiScorecardWhereInput = {};
    if (duAnId) where.projectId = parseInput(zUuid, duAnId);
    if (donViId) where.orgUnitId = parseInput(zUuid, donViId);
    if (tuNgay) where.toDate = { gte: parseInput(zDate, tuNgay) };
    const rows = await this.prisma.kpiScorecard.findMany({ where, orderBy: [{ fromDate: 'desc' }, { createdAt: 'asc' }] });
    const units = await this.myUnits(me);
    const visible = rows.filter((r) => this.canView(me, r, units));
    const names = await this.subjectNames(visible);
    return visible.map((r) => ({ ...this.header(r, names), tongDiem: r.totalScore === null ? null : r.totalScore.toFixed(4) }));
  }

  @Post('chi-tieu/bo')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(CreateInput, body);
    const problem = periodProblem(input.loaiKy, input.tuNgay, input.denNgay);
    if (problem) throw new BadRequestException(problem);
    const from = parseInput(zDate, input.tuNgay);
    const to = parseInput(zDate, input.denNgay);
    let projectId: string | null = null;
    let orgUnitId: string | null = null;
    if (input.doiTuong === 'DU_AN') {
      if (!input.duAnId || input.donViId) throw new BadRequestException('Bộ chỉ tiêu dự án phải chọn đúng một dự án (không chọn đơn vị).');
      projectId = input.duAnId;
      if (!(await this.prisma.forUser(me).project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
      requirePermission(me, 'KPI_LAP', projectId);
    } else {
      if (!input.donViId || input.duAnId) throw new BadRequestException('Bộ chỉ tiêu đơn vị phải chọn đúng một đơn vị (không chọn dự án).');
      orgUnitId = input.donViId;
      if (!(await this.prisma.orgUnit.findUnique({ where: { id: orgUnitId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy đơn vị.');
      requirePermission(me, 'KPI_LAP', null);
    }
    const dup = await this.prisma.kpiScorecard.findFirst({ where: { objectKind: input.doiTuong, projectId, orgUnitId, fromDate: from, toDate: to }, select: { id: true } });
    if (dup) throw new ConflictException('Đối tượng này đã có bộ chỉ tiêu cho kỳ này.');
    let lines: LineSpec[] = [];
    if (input.mauId) {
      const template = await this.prisma.kpiTemplate.findUnique({ where: { id: input.mauId } });
      if (!template || !template.active) throw new BadRequestException('Không tìm thấy mẫu bộ chỉ tiêu đang dùng.');
      if (template.objectKind !== input.doiTuong) throw new BadRequestException('Mẫu này dành cho đối tượng khác.');
      lines = this.linesFromJson(template.lines);
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.kpiScorecard.create({ data: { objectKind: input.doiTuong, projectId, orgUnitId, periodKind: input.loaiKy, fromDate: from, toDate: to, templateId: input.mauId ?? null, note: input.ghiChu || null, createdById: me.userId } });
      if (lines.length) await tx.kpiScorecardLine.createMany({ data: lines.map((l, i) => this.lineData(created.id, l, i)) });
      await writeAudit(tx, { entityType: 'KpiScorecard', entityId: created.id, action: 'LAP', projectId, userId: me.userId, after: { ...created, soDong: lines.length } });
      return created;
    });
    return this.detailView(me, row.id);
  }

  /**
   * M18-2b (docs/51 mục M18.6, docs/46 M7): ô "Chỉ tiêu kỳ này" theo dự án ở tổng quan lãnh đạo. Mỗi dự án người xem được xem bộ chỉ tiêu:
   * bộ có kỳ chứa ngày xem (mặc định hôm nay theo giờ Việt Nam), ưu tiên kỳ tháng, rồi quý, rồi năm. Tổng điểm lấy đúng như chi tiết bộ
   * (đang theo dõi: tạm tính lúc mở; đã chốt: điểm đã chụp). Người không có quyền chỉ tiêu nhận danh sách rỗng (tổng quan không báo lỗi).
   */
  @Get('chi-tieu/ky-nay')
  async currentPeriod(@CurrentUser() me: UserContext, @Query('ngay') ngay?: string) {
    const date = ngay ? parseInput(zDate, ngay) : new Date(`${new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10)}T00:00:00.000Z`);
    if (me.external || (!canAnywhere(me, 'KPI_XEM') && !canAnywhere(me, 'KPI_LAP'))) return { ngay: iso(date), duAn: [] };
    const rows = await this.prisma.kpiScorecard.findMany({ where: { objectKind: 'DU_AN', fromDate: { lte: date }, toDate: { gte: date } }, orderBy: { createdAt: 'asc' } });
    const units = new Set<string>();
    const rank: Record<string, number> = { THANG: 0, QUY: 1, NAM: 2 };
    const chosen = new Map<string, (typeof rows)[number]>();
    for (const r of rows) {
      if (!r.projectId || !this.canView(me, r, units)) continue;
      const prev = chosen.get(r.projectId);
      if (!prev || rank[r.periodKind]! < rank[prev.periodKind]!) chosen.set(r.projectId, r);
    }
    const duAn = [];
    for (const r of chosen.values()) {
      const d = await this.detailView(me, r.id);
      duAn.push({ duAnId: r.projectId, tenDuAn: d.tenDoiTuong, boId: r.id, loaiKy: r.periodKind, tuNgay: iso(r.fromDate), denNgay: iso(r.toDate), trangThai: r.status, tongDiem: d.tongDiem, soChiTieu: d.dong.length });
    }
    duAn.sort((a, b) => (a.tenDuAn ?? '').localeCompare(b.tenDuAn ?? ''));
    return { ngay: iso(date), duAn };
  }

  @Get('chi-tieu/bo/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    await this.viewable(me, id);
    return this.detailView(me, id);
  }

  /** Ghi lại toàn bộ dòng (bộ nháp hoặc đang theo dõi; đang theo dõi thì tổng trọng số vẫn phải đủ 10.000). */
  @Put('chi-tieu/bo/:id/dong')
  async putLines(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const card = await this.viewable(me, id);
    requirePermission(me, 'KPI_LAP', card.projectId);
    if (card.status !== 'NHAP' && card.status !== 'DANG_THEO_DOI') throw new ConflictException(`Bộ chỉ tiêu ${STATUS_TEXT[card.status]} nên không sửa dòng được.`);
    const { dong } = parseInput(LinesInput, body);
    await this.assertLines(dong, card.objectKind, card.status === 'DANG_THEO_DOI');
    await this.prisma.$transaction(async (tx) => {
      await tx.kpiScorecardLine.deleteMany({ where: { scorecardId: card.id } });
      if (dong.length) await tx.kpiScorecardLine.createMany({ data: dong.map((l, i) => this.lineData(card.id, l, i)) });
      await writeAudit(tx, { entityType: 'KpiScorecard', entityId: card.id, action: 'GHI_DONG', projectId: card.projectId, userId: me.userId, before: { soDong: card.lines.length }, after: { dong: this.linesJson(dong) } });
    });
    return this.detailView(me, card.id);
  }

  /** Chuyển sang theo dõi: tổng trọng số đúng 10.000 phần vạn, mỗi dòng có bảng bậc hợp lệ. */
  @Post('chi-tieu/bo/:id/theo-doi')
  async track(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const card = await this.viewable(me, id);
    requirePermission(me, 'KPI_LAP', card.projectId);
    if (card.status !== 'NHAP') throw new ConflictException('Chỉ bộ chỉ tiêu nháp mới chuyển sang theo dõi được.');
    const problems = weightProblems(card.lines);
    if (problems.length) throw new BadRequestException({ message: 'Bộ chỉ tiêu chưa đủ điều kiện theo dõi.', chiTiet: problems });
    await this.transition(me, card, 'THEO_DOI', { status: 'DANG_THEO_DOI' });
    return this.detailView(me, card.id);
  }

  /** Nhập giá trị cho dòng chỉ tiêu nhập tay, bắt buộc minh chứng. Người nhập không duyệt bộ này. */
  @Post('chi-tieu/bo/:id/dong/:lineId/nhap-tay')
  async enterManual(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('lineId') lineId: string, @Body() body: unknown) {
    const card = await this.viewable(me, id);
    requirePermission(me, 'KPI_LAP', card.projectId);
    if (card.status !== 'NHAP' && card.status !== 'DANG_THEO_DOI') throw new ConflictException('Chỉ nhập giá trị tay trước khi chốt kỳ.');
    const line = this.lineOr404(card, lineId);
    const meta = await this.meta(line.kpiCode);
    if (!meta?.manual) throw new ConflictException('Dòng này là chỉ tiêu tự động: giá trị do phần mềm tính, không nhập tay.');
    const input = parseInput(ManualInput, body);
    if (input.tepId && !(await this.prisma.attachment.findUnique({ where: { id: input.tepId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy tệp minh chứng.');
    await this.prisma.$transaction(async (tx) => {
      await tx.kpiScorecardLine.update({ where: { id: line.id }, data: { manualValue: input.giaTri, evidenceNote: input.minhChung, evidenceAttachmentId: input.tepId ?? null, manualEnteredById: me.userId, manualEnteredAt: new Date() } });
      await writeAudit(tx, { entityType: 'KpiScorecardLine', entityId: line.id, action: 'NHAP_TAY', projectId: card.projectId, userId: me.userId, before: { giaTri: line.manualValue }, after: { giaTri: input.giaTri, minhChung: input.minhChung } });
    });
    return this.detailView(me, card.id);
  }

  /**
   * Chốt kỳ: chụp giá trị mọi dòng (tính bằng quyền đọc đầy đủ, không phụ thuộc quyền xem tiền của người chốt), chấm điểm theo bậc, tổng điểm;
   * mở phiên duyệt M14 loại KPI. Số liệu gốc đổi sau khi chốt không đổi kết quả.
   */
  @Post('chi-tieu/bo/:id/chot')
  async close(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const card = await this.viewable(me, id);
    requirePermission(me, 'KPI_LAP', card.projectId);
    if (card.status !== 'DANG_THEO_DOI') throw new ConflictException('Chỉ chốt được bộ chỉ tiêu đang theo dõi.');
    const problems = weightProblems(card.lines);
    const metas = new Map<string, KpiMeta>();
    for (const l of card.lines) {
      const m = await this.meta(l.kpiCode);
      if (!m) problems.push(`Dòng ${l.sortOrder + 1}: chỉ tiêu ${l.kpiCode} không còn trong thư viện.`);
      else {
        metas.set(l.kpiCode, m);
        if (m.manual && l.manualValue === null) problems.push(`Dòng ${l.sortOrder + 1}: chỉ tiêu nhập tay ${m.name} chưa có giá trị.`);
      }
    }
    if (problems.length) throw new BadRequestException({ message: 'Chưa chốt kỳ được.', chiTiet: problems });
    const now = new Date();
    const sys = snapshotContext(me);
    const computed = new Map<string, KpiResult | null>();
    for (const l of card.lines) computed.set(l.id, metas.get(l.kpiCode)!.manual ? null : await this.compute(sys, card, l.kpiCode));
    const excluded = await this.excludedApprovers(card);
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.kpiScorecard.updateMany({ where: { id: card.id, status: 'DANG_THEO_DOI' }, data: { status: 'CHO_DUYET', closedById: me.userId, closedAt: now, returnReason: null } });
      if (changed.count !== 1) throw new ConflictException('Bộ chỉ tiêu vừa được người khác xử lý. Hãy tải lại.');
      const scored: { point: bigint | null; weightBp: number }[] = [];
      for (const l of card.lines) {
        const meta = metas.get(l.kpiCode)!;
        const result = computed.get(l.id) ?? null;
        const computedValue = result ? result.value : null;
        const value = effectiveValue({ adjustedValue: null, manualValue: l.manualValue, computedValue }, meta.manual);
        const point = bandPoint(bandsOf(l.bands), meta.direction, value);
        scored.push({ point, weightBp: l.weightBp });
        await tx.kpiScorecardLine.update({
          where: { id: l.id },
          data: { computedValue, computedAt: meta.manual ? null : now, computedDetail: result ? ({ banGhi: result.records, ghiChu: result.note ?? null } as unknown as Prisma.InputJsonValue) : Prisma.DbNull, adjustedValue: null, adjustReason: null, adjustedById: null, adjustedAt: null, score: point === null ? null : formatPoint(point) },
        });
      }
      await tx.kpiScorecard.update({ where: { id: card.id }, data: { totalScore: formatPoint(totalPoint(scored)) } });
      await startDocumentApproval(tx, this.prisma, me, 'KPI', card.id, this.docInfo(card, me.userId, excluded));
      await writeAudit(tx, { entityType: 'KpiScorecard', entityId: card.id, action: 'CHOT_KY', projectId: card.projectId, userId: me.userId, before: { trangThai: card.status }, after: { trangThai: 'CHO_DUYET', tongDiem: formatPoint(totalPoint(scored)) } });
    });
    return this.detailView(me, card.id);
  }

  /** Điều chỉnh giá trị đã chụp của một dòng (sau khi chốt, trước khi duyệt): bắt buộc lý do, giữ số máy tính, người thuộc đối tượng không làm được. */
  @Post('chi-tieu/bo/:id/dong/:lineId/dieu-chinh')
  async adjust(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('lineId') lineId: string, @Body() body: unknown) {
    const card = await this.viewable(me, id);
    requirePermission(me, 'KPI_DIEU_CHINH', card.projectId);
    if (card.status !== 'CHO_DUYET') throw new ConflictException('Chỉ điều chỉnh sau khi chốt kỳ và trước khi duyệt.');
    if ((await this.subjectMembers(card)).has(me.userId)) throw new ForbiddenException('Người thuộc đối tượng được đánh giá không tự điều chỉnh kết quả của mình.');
    const line = this.lineOr404(card, lineId);
    const meta = await this.meta(line.kpiCode);
    if (!meta) throw new ConflictException('Chỉ tiêu không còn trong thư viện.');
    const input = parseInput(AdjustInput, body);
    await this.prisma.$transaction(async (tx) => {
      const point = bandPoint(bandsOf(line.bands), meta.direction, input.giaTri);
      await tx.kpiScorecardLine.update({ where: { id: line.id }, data: { adjustedValue: input.giaTri, adjustReason: input.lyDo, adjustedById: me.userId, adjustedAt: new Date(), score: point === null ? null : formatPoint(point) } });
      const all = await tx.kpiScorecardLine.findMany({ where: { scorecardId: card.id } });
      const total = totalPoint(all.map((l) => ({ point: l.score === null ? null : BigInt(l.score.mul(10_000).toFixed(0)), weightBp: l.weightBp })));
      await tx.kpiScorecard.update({ where: { id: card.id }, data: { totalScore: formatPoint(total) } });
      await writeAudit(tx, { entityType: 'KpiScorecardLine', entityId: line.id, action: 'DIEU_CHINH', projectId: card.projectId, userId: me.userId, before: { giaTriMayTinh: line.computedValue, giaTriNhapTay: line.manualValue, giaTriDieuChinh: line.adjustedValue }, after: { giaTriDieuChinh: input.giaTri, lyDo: input.lyDo } });
    });
    return this.detailView(me, card.id);
  }

  /** Duyệt kết quả: quyết định của cấp đang chờ ở bộ luồng duyệt chung (loại KPI). Người thuộc đối tượng, người chốt, người nhập tay bị loại. */
  @Post('chi-tieu/bo/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const card = await this.viewable(me, id);
    if (card.status !== 'CHO_DUYET') throw new ConflictException(card.status === 'DA_DUYET' ? 'Bộ chỉ tiêu đã được duyệt.' : 'Bộ chỉ tiêu chưa chốt kỳ.');
    if ((await this.subjectMembers(card)).has(me.userId)) throw new ForbiddenException('Người thuộc đối tượng được đánh giá không duyệt kết quả của mình.');
    const { thayCho } = parseInput(DecideInput, body ?? {});
    const excluded = await this.excludedApprovers(card);
    await this.prisma.$transaction(async (tx) => {
      const result = await decideDocumentApproval(tx, this.prisma, me, 'KPI', card.id, { decision: 'DUYET', onBehalfOfId: thayCho ?? null, legacy: { info: this.docInfo(card, card.closedById, excluded), submittedById: card.closedById, submittedAt: card.closedAt } });
      if (result.status !== 'DA_DUYET') {
        await writeAudit(tx, { entityType: 'KpiScorecard', entityId: card.id, action: 'DUYET_CAP', projectId: card.projectId, userId: me.userId, after: { phienDuyet: result.requestId, capDangCho: result.currentLevel } });
        return;
      }
      const changed = await tx.kpiScorecard.updateMany({ where: { id: card.id, status: 'CHO_DUYET' }, data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Bộ chỉ tiêu vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'KpiScorecard', entityId: card.id, action: 'DUYET', projectId: card.projectId, userId: me.userId, before: { trangThai: card.status }, after: { trangThai: 'DA_DUYET', phienDuyet: result.requestId } });
    });
    return this.detailView(me, card.id);
  }

  /** Trả lại: về đang theo dõi, bỏ bản chụp và điều chỉnh (chốt lại sẽ chụp lại). */
  @Post('chi-tieu/bo/:id/tra-lai')
  async returnBack(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const card = await this.viewable(me, id);
    if (card.status !== 'CHO_DUYET') throw new ConflictException('Chỉ trả lại được bộ chỉ tiêu đang chờ duyệt.');
    if ((await this.subjectMembers(card)).has(me.userId)) throw new ForbiddenException('Người thuộc đối tượng được đánh giá không duyệt kết quả của mình.');
    const { lyDo, thayCho } = parseInput(ReturnInput, body);
    const excluded = await this.excludedApprovers(card);
    await this.prisma.$transaction(async (tx) => {
      await decideDocumentApproval(tx, this.prisma, me, 'KPI', card.id, { decision: 'TRA_LAI', comment: lyDo, onBehalfOfId: thayCho ?? null, legacy: { info: this.docInfo(card, card.closedById, excluded), submittedById: card.closedById, submittedAt: card.closedAt } });
      const changed = await tx.kpiScorecard.updateMany({ where: { id: card.id, status: 'CHO_DUYET' }, data: { status: 'DANG_THEO_DOI', returnReason: lyDo, totalScore: null, closedAt: null, closedById: null } });
      if (changed.count !== 1) throw new ConflictException('Bộ chỉ tiêu vừa được người khác xử lý. Hãy tải lại.');
      await tx.kpiScorecardLine.updateMany({ where: { scorecardId: card.id }, data: { computedValue: null, computedDetail: Prisma.DbNull, computedAt: null, adjustedValue: null, adjustReason: null, adjustedById: null, adjustedAt: null, score: null } });
      await writeAudit(tx, { entityType: 'KpiScorecard', entityId: card.id, action: 'TRA_LAI', projectId: card.projectId, userId: me.userId, before: { trangThai: card.status }, after: { trangThai: 'DANG_THEO_DOI', lyDo } });
    });
    return this.detailView(me, card.id);
  }

  /** Bản ghi gốc của một dòng: bản chụp lúc chốt (nếu đã chốt) hoặc tính lúc xem; che số tiền theo quyền người xem. */
  @Get('chi-tieu/bo/:id/dong/:lineId/ban-ghi')
  async records(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('lineId') lineId: string) {
    const card = await this.viewable(me, id);
    const line = this.lineOr404(card, lineId);
    const meta = await this.meta(line.kpiCode);
    if (!meta || meta.manual) return { maChiTieu: line.kpiCode, banGhi: [], ghiChu: meta?.manual ? 'Chỉ tiêu nhập tay: xem minh chứng ở dòng.' : null };
    const sees = this.seesRecordValues(me, card, meta);
    if (line.computedAt) {
      const detail = (line.computedDetail ?? {}) as { banGhi?: KpiRecord[]; ghiChu?: string | null };
      return { maChiTieu: line.kpiCode, tinhLuc: line.computedAt, banChup: true, banGhi: (detail.banGhi ?? []).map((r) => (sees ? r : { ...r, giaTri: null })), ghiChu: this.shownNote(me, card, meta, detail.ghiChu ?? null) };
    }
    const result = await this.compute(me, card, line.kpiCode);
    return { maChiTieu: line.kpiCode, tinhLuc: new Date(), banChup: false, banGhi: (result?.records ?? []).map((r) => (sees ? r : { ...r, giaTri: null })), ghiChu: this.shownNote(me, card, meta, result?.note ?? null) };
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private requireAnyKpi(me: UserContext, viewOnly = false): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng bộ chỉ tiêu.');
    if (viewOnly) return; // danh sách tự lọc theo phạm vi (gồm người thuộc đơn vị không có quyền KPI)
    if (!canAnywhere(me, 'KPI_XEM') && !canAnywhere(me, 'KPI_LAP')) throw new ForbiddenException('Bạn không có quyền xem bộ chỉ tiêu (cần quyền KPI_XEM).');
  }

  private async myUnits(me: UserContext): Promise<Set<string>> {
    const units = new Set<string>();
    const employee = await this.prisma.employee.findUnique({ where: { userId: me.userId }, select: { id: true, orgUnitId: true } });
    if (!employee) return units;
    units.add(employee.orgUnitId);
    for (const u of await this.prisma.orgUnit.findMany({ where: { headEmployeeId: employee.id }, select: { id: true } })) units.add(u.id);
    return units;
  }

  private canView(me: UserContext, card: { objectKind: string; projectId: string | null; orgUnitId: string | null }, units: Set<string>): boolean {
    if (me.external) return false;
    if (card.objectKind === 'DU_AN') {
      if (!card.projectId || !inProjectSet(visibleProjects(me), card.projectId)) return false;
      return can(me, 'KPI_XEM', card.projectId) || can(me, 'KPI_LAP', card.projectId);
    }
    if (can(me, 'KPI_XEM', null) || can(me, 'KPI_LAP', null)) return true;
    return card.orgUnitId !== null && units.has(card.orgUnitId);
  }

  /** Bộ chỉ tiêu người này xem được; không xem được thì 404 (không lộ là có). */
  private async viewable(me: UserContext, id: string): Promise<Scorecard> {
    const card = await this.prisma.kpiScorecard.findUnique({ where: { id: parseInput(zUuid, id) }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
    if (!card) throw new NotFoundException('Không tìm thấy bộ chỉ tiêu.');
    if (!this.canView(me, card, await this.myUnits(me))) throw new NotFoundException('Không tìm thấy bộ chỉ tiêu.');
    return card;
  }

  private lineOr404(card: Scorecard, lineId: string): Line {
    const line = card.lines.find((l) => l.id === lineId);
    if (!line) throw new NotFoundException('Không tìm thấy dòng chỉ tiêu.');
    return line;
  }

  private async meta(code: string): Promise<KpiMeta | null> {
    const auto = AUTO_KPI_BY_CODE.get(code);
    if (auto) return { code, name: auto.name, unit: auto.unit, direction: auto.direction, appliesTo: auto.appliesTo, manual: false, moneyPermission: auto.moneyPermission, coHam: auto.coHam, description: auto.description, recordValuePermission: auto.recordValuePermission, maskedNote: auto.maskedNote };
    const d = await this.prisma.kpiDefinition.findUnique({ where: { code } });
    return d ? { code, name: d.name, unit: d.unit, direction: d.direction as KpiDirection, appliesTo: d.appliesTo, manual: true, moneyPermission: null, coHam: false, description: d.description } : null;
  }

  private seesMoney(me: UserContext, card: { projectId: string | null }, meta: KpiMeta): boolean {
    return meta.moneyPermission === null || can(me, meta.moneyPermission, card.projectId);
  }

  /** Thấy số tiền từng bản ghi và ghi chú: quyền xem tiền của chỉ tiêu và (nếu khai) quyền riêng của bản ghi (M18-1b). */
  private seesRecordValues(me: UserContext, card: { projectId: string | null }, meta: KpiMeta): boolean {
    return this.seesMoney(me, card, meta) && (!meta.recordValuePermission || can(me, meta.recordValuePermission, card.projectId));
  }

  private shownNote(me: UserContext, card: { projectId: string | null }, meta: KpiMeta, note: string | null): string | null {
    if (note === null || this.seesRecordValues(me, card, meta) || !meta.recordValuePermission) return note;
    return meta.maskedNote ?? null;
  }

  private async compute(me: UserContext, card: { projectId: string | null; fromDate: Date; toDate: Date }, code: string): Promise<KpiResult | null> {
    const auto = AUTO_KPI_BY_CODE.get(code);
    if (!auto?.compute || !card.projectId) return null;
    return auto.compute({ prisma: this.prisma, scoped: this.prisma.forUser(me), me, projectId: card.projectId, from: card.fromDate, to: card.toDate });
  }

  private async assertLines(lines: LineSpec[], objectKind: string, requireWeights: boolean): Promise<void> {
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const [i, l] of lines.entries()) {
      const at = `Dòng ${i + 1}`;
      const meta = await this.meta(l.maChiTieu);
      if (!meta) problems.push(`${at}: không có chỉ tiêu mã ${l.maChiTieu} trong thư viện.`);
      else {
        if (!meta.appliesTo.includes(objectKind)) problems.push(`${at}: chỉ tiêu ${meta.name} không áp cho đối tượng ${objectKind === 'DU_AN' ? 'dự án' : 'đơn vị'}.`);
        if (!meta.manual && !meta.coHam) problems.push(`${at}: chỉ tiêu ${meta.name} chưa có hàm tính nên chưa chọn được.`);
      }
      if (seen.has(l.maChiTieu)) problems.push(`${at}: chỉ tiêu ${l.maChiTieu} bị lặp.`);
      seen.add(l.maChiTieu);
      for (const p of bandProblems(l.bac)) problems.push(`${at}: ${p}.`);
    }
    problems.push(...(requireWeights ? weightProblems(lines.map((l) => ({ weightBp: l.trongSoPhanVan }))) : lines.some((l) => l.trongSoPhanVan <= 0 || l.trongSoPhanVan > 10_000) ? ['Trọng số mỗi dòng phải từ 1 đến 10.000 phần vạn.'] : []));
    if (problems.length) throw new BadRequestException({ message: 'Dòng chỉ tiêu chưa hợp lệ.', chiTiet: problems });
  }

  private linesJson(lines: LineSpec[]) {
    return lines.map((l) => ({ maChiTieu: l.maChiTieu, mucTieu: l.mucTieu === null || l.mucTieu === undefined ? null : l.mucTieu.toString(), trongSoPhanVan: l.trongSoPhanVan, bac: bandsJson(l.bac) }));
  }

  private linesFromJson(json: Prisma.JsonValue): LineSpec[] {
    return (Array.isArray(json) ? json : []).map((raw) => {
      const o = raw as { maChiTieu: string; mucTieu: string | null; trongSoPhanVan: number; bac: unknown };
      return { maChiTieu: o.maChiTieu, mucTieu: o.mucTieu === null ? null : BigInt(o.mucTieu), trongSoPhanVan: o.trongSoPhanVan, bac: bandsOf(o.bac as Prisma.JsonValue) };
    });
  }

  private lineData(scorecardId: string, l: LineSpec, i: number) {
    return { scorecardId, sortOrder: i, kpiCode: l.maChiTieu, target: l.mucTieu ?? null, weightBp: l.trongSoPhanVan, bands: bandsJson(l.bac) };
  }

  /** Người thuộc đối tượng được đánh giá: chỉ huy trưởng, giám đốc dự án của dự án; người thuộc đơn vị (gồm trưởng đơn vị). */
  private async subjectMembers(card: { projectId: string | null; orgUnitId: string | null }): Promise<Set<string>> {
    const ids = new Set<string>();
    if (card.projectId) {
      for (const r of await this.prisma.roleAssignment.findMany({ where: { projectId: card.projectId, role: { in: ['CHI_HUY_TRUONG', 'GIAM_DOC_DU_AN'] } }, select: { userId: true } })) ids.add(r.userId);
    }
    if (card.orgUnitId) {
      for (const e of await this.prisma.employee.findMany({ where: { orgUnitId: card.orgUnitId, userId: { not: null } }, select: { userId: true } })) ids.add(e.userId!);
      const unit = await this.prisma.orgUnit.findUnique({ where: { id: card.orgUnitId }, select: { headEmployee: { select: { userId: true } } } });
      if (unit?.headEmployee?.userId) ids.add(unit.headEmployee.userId);
    }
    return ids;
  }

  /** Loại khỏi duyệt: người thuộc đối tượng và người nhập giá trị tay của bộ này. */
  private async excludedApprovers(card: Scorecard): Promise<string[]> {
    const ids = await this.subjectMembers(card);
    for (const l of card.lines) if (l.manualEnteredById) ids.add(l.manualEnteredById);
    return [...ids];
  }

  private docInfo(card: Scorecard, creatorId: string | null, excluded: string[]): DocInfo {
    return { projectId: card.projectId, contractId: null, amount: null, days: null, creatorId, title: `Bộ chỉ tiêu ${iso(card.fromDate)} – ${iso(card.toDate)}`, excludedApproverIds: excluded };
  }

  private async transition(me: UserContext, card: Scorecard, action: string, data: Prisma.KpiScorecardUpdateManyMutationInput, also?: (tx: Tx) => Promise<unknown>) {
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.kpiScorecard.updateMany({ where: { id: card.id, status: card.status }, data });
      if (changed.count !== 1) throw new ConflictException('Bộ chỉ tiêu vừa được người khác xử lý. Hãy tải lại.');
      if (also) await also(tx);
      await writeAudit(tx, { entityType: 'KpiScorecard', entityId: card.id, action, projectId: card.projectId, userId: me.userId, before: { trangThai: card.status }, after: data });
    });
  }

  private async subjectNames(cards: { projectId: string | null; orgUnitId: string | null }[]) {
    const projectIds = [...new Set(cards.map((c) => c.projectId).filter((v): v is string => v !== null))];
    const unitIds = [...new Set(cards.map((c) => c.orgUnitId).filter((v): v is string => v !== null))];
    const projects = projectIds.length ? await this.prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, code: true, name: true } }) : [];
    const units = unitIds.length ? await this.prisma.orgUnit.findMany({ where: { id: { in: unitIds } }, select: { id: true, code: true, name: true } }) : [];
    return new Map<string, string>([...projects.map((p) => [p.id, `${p.code} — ${p.name}`] as const), ...units.map((u) => [u.id, `${u.code} — ${u.name}`] as const)]);
  }

  private header(r: { id: string; objectKind: string; projectId: string | null; orgUnitId: string | null; periodKind: string; fromDate: Date; toDate: Date; status: string; note: string | null; closedAt: Date | null; approvedAt: Date | null; returnReason: string | null }, names: Map<string, string>) {
    return {
      id: r.id, doiTuong: r.objectKind, duAnId: r.projectId, donViId: r.orgUnitId, tenDoiTuong: names.get(r.projectId ?? r.orgUnitId ?? '') ?? null,
      loaiKy: r.periodKind, tuNgay: iso(r.fromDate), denNgay: iso(r.toDate), trangThai: r.status, ghiChu: r.note, chotLuc: r.closedAt, duyetLuc: r.approvedAt, lyDoTraLai: r.returnReason,
    };
  }

  private async detailView(me: UserContext, id: string) {
    const card = await this.prisma.kpiScorecard.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
    const names = await this.subjectNames([card]);
    const people = await userNames(this.prisma, [card.createdById, card.closedById, card.approvedById, ...card.lines.flatMap((l) => [l.manualEnteredById, l.adjustedById])]);
    const live = card.status === 'NHAP' || card.status === 'DANG_THEO_DOI';
    const now = new Date();
    const lines = [];
    const scored: { point: bigint | null; weightBp: number }[] = [];
    for (const l of card.lines) {
      const meta = await this.meta(l.kpiCode);
      const sees = meta ? this.seesMoney(me, card, meta) : true;
      let computedValue = l.computedValue;
      let changedAfterClose: string | null = null;
      let note: string | null = null;
      if (meta && !meta.manual) {
        if (live) {
          // Tính bằng quyền đọc đầy đủ để chấm điểm (người không xem được tiền vẫn thấy điểm); giá trị tiền che ở bước hiển thị.
          const result = await this.compute(snapshotContext(me), card, l.kpiCode);
          computedValue = result ? result.value : null;
          note = result?.note ?? null;
        } else if (l.computedAt && sees) {
          // Số liệu gốc đổi sau khi chốt: hiện chú thích, không đổi kết quả đã chốt.
          const current = await this.compute(snapshotContext(me), card, l.kpiCode);
          if (current && current.value !== l.computedValue) changedAfterClose = `Số liệu gốc đã đổi sau khi chốt: hiện tính được ${current.value === null ? 'không có giá trị' : current.value.toString()}.`;
        }
      }
      const value = meta ? effectiveValue({ adjustedValue: l.adjustedValue, manualValue: l.manualValue, computedValue }, meta.manual) : null;
      const point = live && meta ? bandPoint(bandsOf(l.bands), meta.direction, value) : l.score === null ? null : BigInt(l.score.mul(10_000).toFixed(0));
      scored.push({ point, weightBp: l.weightBp });
      const show = (v: bigint | null) => (sees && v !== null ? v.toString() : null);
      lines.push({
        id: l.id, thuTu: l.sortOrder + 1, maChiTieu: l.kpiCode, tenChiTieu: meta?.name ?? null, donVi: meta?.unit ?? null, chieuTot: meta?.direction ?? null, nguon: meta?.manual ? 'NHAP_TAY' : 'TU_DONG',
        mucTieu: show(l.target), trongSoPhanVan: l.weightBp, bac: bandsOf(l.bands).map((b) => ({ nguong: sees ? b.nguong.toString() : null, diem: b.diem })),
        giaTri: show(value), giaTriMayTinh: show(computedValue), giaTriNhapTay: show(l.manualValue), minhChung: l.evidenceNote, tepMinhChungId: l.evidenceAttachmentId,
        nguoiNhapTay: l.manualEnteredById ? (people.get(l.manualEnteredById) ?? null) : null,
        giaTriDieuChinh: show(l.adjustedValue), lyDoDieuChinh: l.adjustReason, nguoiDieuChinh: l.adjustedById ? (people.get(l.adjustedById) ?? null) : null, dieuChinhLuc: l.adjustedAt,
        biChe: !sees, diem: point === null ? null : formatPoint(point), tinhLuc: live ? now : l.computedAt, ghiChu: meta ? this.shownNote(me, card, meta, note) : note, chuThichSauChot: changedAfterClose,
      });
    }
    const total = live ? totalPoint(scored) : card.totalScore === null ? null : BigInt(card.totalScore.mul(10_000).toFixed(0));
    return {
      ...this.header(card, names),
      nguoiLap: card.createdById ? (people.get(card.createdById) ?? null) : null, nguoiChot: card.closedById ? (people.get(card.closedById) ?? null) : null, nguoiDuyet: card.approvedById ? (people.get(card.approvedById) ?? null) : null,
      tongTrongSoPhanVan: card.lines.reduce((s, l) => s + l.weightBp, 0),
      tongDiem: total === null ? null : formatPoint(total),
      dong: lines,
      cachTinh: 'Điểm dòng = điểm của bậc chứa giá trị (so theo chiều tốt); tổng điểm = Σ điểm × trọng số ÷ 10.000. Cách tổng hợp do phần mềm chọn; 368 có quy chế riêng thì sửa bảng bậc.',
    };
  }
}
