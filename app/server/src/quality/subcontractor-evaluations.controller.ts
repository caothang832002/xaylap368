// M31-8 (docs/64 mục 3.6, 4.6, 5; kiểm thử M31 số 8, 9, 10 — phần máy chủ): đánh giá nhà thầu phụ. QUY CHẾ NỘI BỘ CỦA 368, không phải
// quy định pháp luật: không có quy tắc pháp lý nào ở đây; kết quả không tự ảnh hưởng thanh toán, giữ lại, bảo lãnh hay PL-28.
// - Cấu hình `danhGiaThauPhu` có hiệu lực từ ngày (subcontractor-evaluation-calc.ts), quyền THAU_PHU_DANH_GIA_CAU_HINH.
// - Bản đánh giá theo hợp đồng giao thầu: DINH_KY (theo kỳ) hoặc KET_THUC_HOP_DONG; một hợp đồng, một kỳ, đúng một bản (khóa duy nhất
//   contractId + periodKey). Tiến trình đầu kỳ (POST thau-phu/danh-gia/sinh-nhap — gọi theo lịch hoặc bấm tay, chạy lại không sinh trùng)
//   tạo nháp cho mọi hợp đồng giao thầu còn hiệu lực trong kỳ vừa qua và nhắc người đánh giá (thông báo trong ứng dụng); hợp đồng đã kết thúc
//   (ghi ngày kết thúc, hoặc mốc hoàn thành đã đạt) chưa có bản KET_THUC_HOP_DONG thì nhắc lập.
// - Bản nháp: chỉ số tính trực tiếp mỗi lần xem; TRÌNH thì chụp số đếm + danh sách bản ghi nguồn vào dòng (sửa số gốc sau đó không đổi bản
//   đã trình), chia lại trọng số khi thiếu số liệu, điểm tổng, xếp loại theo cấu hình hiệu lực tại ngày cuối kỳ. Trả lại → TRA_LAI (sửa như
//   nháp), trình lần sau chụp lại.
// - Duyệt qua M14 loại DANH_GIA_THAU_PHU (mặc định giám đốc dự án); người lập, người trình không tự duyệt (IAM-02).
// - Điều chỉnh điểm tự động: bắt buộc lý do, giữ điểm máy tính bên cạnh; người duyệt thấy dòng nào bị điều chỉnh.
// - Điểm đối tác = trung bình điểm tổng của N bản DA_DUYET gần nhất (mọi dự án); API gợi ý cho form hợp đồng giao thầu chỉ hiện huy hiệu và
//   cảnh báo — KHÔNG chặn lưu hợp đồng.
// - Tài khoản ngoài (kể cả thầu phụ) không gọi được API nào ở đây (cổng đóng theo mặc định, không gắn @ExternalAllowed).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { cancelDocumentApproval, decideDocumentApproval, startDocumentApproval } from '../approvals/module-link.js';
import { rolesWithPermission, type DocInfo } from '../approvals/approval-doc-types.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { Prisma, type SubcontractorEvaluation, type SubcontractorEvaluationLine } from '../generated/prisma/client.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  EVAL_PERIODS, EVAL_SETTING_KEY, EvalConfigInput, RECOMMENDATIONS, evalConfigAt, evalConfigByVersion, evalConfigVersions, gradeOf, indicatorScore, lineScore,
  lowestGrade, parseScore, partnerAverage, periodFromLabel, previousPeriod, redistributeWeights, totalScore, type EvalConfig, type EvalConfigVersion, type EvalPeriod,
  type IndicatorCode,
} from './subcontractor-evaluation-calc.js';
import { computeIndicator, type IndicatorResult } from './subcontractor-indicators.js';

const DOC = 'DANH_GIA_THAU_PHU' as const;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const vnToday = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
/** Phần trăm điểm → chuỗi "4.25" (dấu chấm). */
const dec = (h: number | null | undefined) => (h === null || h === undefined ? null : `${Math.floor(h / 100)}.${String(h % 100).padStart(2, '0')}`);
const zScore = z.union([z.string(), z.number()]);

const ConfigInput = z.object({ hieuLucTu: zDate }).passthrough();
const CreateInput = z.object({
  loai: z.enum(['DINH_KY', 'KET_THUC_HOP_DONG']),
  /** Nhãn kỳ: "2026-Q4", "2026-11" hoặc "2026" (bắt buộc với DINH_KY). */
  ky: z.string().trim().max(10).nullable().optional(),
}).strict();
const LineEdit = z.object({
  dongId: zUuid,
  diemNhapTay: zScore.nullable().optional(),
  diemDieuChinh: zScore.nullable().optional(),
  lyDoDieuChinh: z.string().trim().max(1000).nullable().optional(),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
}).strict();
const EditInput = z.object({
  nhanXet: z.string().trim().max(5000).nullable().optional(),
  deXuat: z.enum(RECOMMENDATIONS).nullable().optional(),
  dong: z.array(LineEdit).max(30).optional(),
}).strict();
const GenerateInput = z.object({ ngay: zDate.optional(), duAnId: zUuid.optional() }).strict();
const DecideInput = z.object({ thayCho: zUuid.nullable().optional() }).strict();
const ReturnInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do trả lại.').max(2000), thayCho: zUuid.nullable().optional() }).strict();
const WithdrawInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do rút trình.').max(2000) }).strict();

type EvalWithLines = SubcontractorEvaluation & { lines: SubcontractorEvaluationLine[] };

interface LineView {
  line: SubcontractorEvaluationLine;
  indicator: IndicatorResult | null;
  computed: number | null;
  noData: boolean;
  used: number;
}

@Controller()
export class SubcontractorEvaluationsController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- cấu hình

  private async settingValue(): Promise<unknown> {
    return (await this.prisma.appSetting.findUnique({ where: { key: EVAL_SETTING_KEY } }))?.value;
  }

  @Get('cau-hinh/danh-gia-thau-phu')
  async config(@CurrentUser() me: UserContext) {
    if (!(['THAU_PHU_DANH_GIA', 'THAU_PHU_DANH_GIA_XEM', 'THAU_PHU_DANH_GIA_CAU_HINH'] as const).some((p) => canAnywhere(me, p))) throw new ForbiddenException('Bạn không có quyền xem cấu hình đánh giá thầu phụ.');
    const value = await this.settingValue();
    return { hienHanh: evalConfigAt(value, vnToday()), phienBan: evalConfigVersions(value), macDinh: evalConfigAt(undefined, vnToday()), ghiChu: 'Quy chế nội bộ của 368, không phải quy định pháp luật. Bộ mặc định do phần mềm đặt để chạy thử.' };
  }

  /** Thêm một phiên bản cấu hình có hiệu lực từ ngày `hieuLucTu` (không sửa phiên bản cũ — bản đánh giá đã lập giữ đúng phiên bản đã dùng). */
  @Put('cau-hinh/danh-gia-thau-phu')
  async saveConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'THAU_PHU_DANH_GIA_CAU_HINH', null);
    const { hieuLucTu, ...rest } = parseInput(ConfigInput, body);
    const config = parseInput(EvalConfigInput, rest) as EvalConfig;
    const before = await this.settingValue();
    const versions = evalConfigVersions(before);
    const next: EvalConfigVersion = { ...config, phienBan: versions.reduce((m, v) => Math.max(m, v.phienBan), 0) + 1, hieuLucTu: iso(hieuLucTu)! };
    const value = { phienBan: [...versions, next] } as unknown as Prisma.InputJsonValue;
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: EVAL_SETTING_KEY }, create: { key: EVAL_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: EVAL_SETTING_KEY, action: 'THEM_PHIEN_BAN', projectId: null, userId: me.userId, after: next });
    });
    return next;
  }

  // ---------------------------------------------------------------- sinh nháp đầu kỳ

  /**
   * Tiến trình đầu kỳ: sinh bản nháp DINH_KY của kỳ vừa qua (theo `ky` của cấu hình hiệu lực hôm nay) cho mọi hợp đồng giao thầu còn hiệu lực
   * trong kỳ đó; nhắc người đánh giá. Hợp đồng đã kết thúc chưa có bản KET_THUC_HOP_DONG thì nhắc lập. Chạy lại không sinh trùng.
   * Không ghi `duAnId`: chạy cho cả công ty (cần THAU_PHU_DANH_GIA_CAU_HINH); có `duAnId`: chỉ dự án đó (cần THAU_PHU_DANH_GIA ở dự án).
   */
  @Post('thau-phu/danh-gia/sinh-nhap')
  async generate(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(GenerateInput, body ?? {});
    if (input.duAnId) requirePermission(me, 'THAU_PHU_DANH_GIA', input.duAnId);
    else requirePermission(me, 'THAU_PHU_DANH_GIA_CAU_HINH', null);
    return generateDrafts(this.prisma, { today: input.ngay ? iso(input.ngay)! : vnToday(), projectId: input.duAnId ?? null });
  }

  // ---------------------------------------------------------------- bản đánh giá

  @Get('hop-dong/:id/danh-gia-thau-phu')
  async listForContract(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await this.contractOr404(scoped, id);
    this.requireRead(me, contract.projectId);
    const rows = await scoped.subcontractorEvaluation.findMany({ where: { contractId: id }, orderBy: [{ toDate: 'desc' }, { createdAt: 'desc' }] });
    return rows.map((r) => this.summary(r, contract.number));
  }

  @Get('du-an/:id/danh-gia-thau-phu')
  async listForProject(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('trangThai') status?: string) {
    this.requireRead(me, id);
    const scoped = this.prisma.forUser(me);
    const rows = await scoped.subcontractorEvaluation.findMany({
      where: { projectId: id, ...(status && ['NHAP', 'CHO_DUYET', 'DA_DUYET', 'TRA_LAI'].includes(status) ? { status: status as SubcontractorEvaluation['status'] } : {}) },
      orderBy: [{ toDate: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    const numbers = new Map((await scoped.contract.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.contractId))] } }, select: { id: true, number: true } })).map((c) => [c.id, c.number]));
    return rows.map((r) => this.summary(r, numbers.get(r.contractId) ?? null));
  }

  @Post('hop-dong/:id/danh-gia-thau-phu')
  async create(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await this.contractOr404(scoped, id);
    requirePermission(me, 'THAU_PHU_DANH_GIA', contract.projectId);
    const input = parseInput(CreateInput, body);
    let range: { label: string | null; key: string; from: Date; to: Date };
    if (input.loai === 'DINH_KY') {
      const label = input.ky?.trim() ?? '';
      const found = EVAL_PERIODS.map((k) => periodFromLabel(k, label)).find(Boolean);
      if (!found) throw new BadRequestException('Kỳ đánh giá phải có dạng 2026-Q4 (quý), 2026-11 (tháng) hoặc 2026 (năm).');
      range = { label: found.label, key: found.label, from: found.from, to: found.to };
    } else {
      const end = (await contractEndDate(this.prisma, contract)) ?? day(vnToday());
      range = { label: null, key: 'KET_THUC', from: contract.effectiveDate ?? contract.signedDate, to: end };
    }
    if (range.to.getTime() < range.from.getTime()) throw new BadRequestException('Ngày cuối kỳ đánh giá trước ngày hợp đồng có hiệu lực.');
    if (await scoped.subcontractorEvaluation.findUnique({ where: { contractId_periodKey: { contractId: id, periodKey: range.key } }, select: { id: true } })) {
      throw new ConflictException(input.loai === 'DINH_KY' ? `Hợp đồng đã có bản đánh giá kỳ ${range.label}.` : 'Hợp đồng đã có bản đánh giá khi kết thúc hợp đồng.');
    }
    const config = evalConfigAt(await this.settingValue(), iso(range.to)!);
    const row = await scoped.$transaction(async (tx) => {
      const r = await tx.subcontractorEvaluation.create({ data: evaluationData(contract, input.loai, range, config, me.userId, false) });
      await writeAudit(tx, { entityType: 'SubcontractorEvaluation', entityId: r.id, action: 'TAO', projectId: contract.projectId, userId: me.userId, after: r });
      return r;
    });
    return this.detail(scoped, await this.evalOr404(scoped, row.id));
  }

  @Get('danh-gia-thau-phu/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await this.evalOr404(scoped, id);
    this.requireRead(me, row.projectId);
    return this.detail(scoped, row);
  }

  /** Danh sách bản ghi nguồn của một dòng tự động: bản đã trình lấy từ ảnh chụp, bản nháp tính trực tiếp. */
  @Get('danh-gia-thau-phu/:id/dong/:dongId/ban-ghi')
  async records(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('dongId') lineId: string) {
    const scoped = this.prisma.forUser(me);
    const row = await this.evalOr404(scoped, id);
    this.requireRead(me, row.projectId);
    const line = row.lines.find((l) => l.id === lineId);
    if (!line) throw new NotFoundException('Không tìm thấy dòng tiêu chí.');
    if (line.kind !== 'TU_DONG' || !line.indicatorCode) return { chiSo: null, laSoChup: false, banGhi: [] };
    if (isEditable(row.status)) {
      const r = await computeIndicator(this.prisma, line.indicatorCode as IndicatorCode, scopeOf(row));
      return { chiSo: line.indicatorCode, laSoChup: false, soDem: r.soDem, banGhi: r.banGhi };
    }
    const snap = (line.indicatorSnapshot ?? {}) as Partial<IndicatorResult>;
    return { chiSo: line.indicatorCode, laSoChup: true, soDem: snap.soDem ?? {}, banGhi: snap.banGhi ?? [] };
  }

  @Put('danh-gia-thau-phu/:id')
  async edit(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.evalOr404(scoped, id);
    requirePermission(me, 'THAU_PHU_DANH_GIA', before.projectId);
    if (!isEditable(before.status)) throw new ConflictException(before.status === 'CHO_DUYET' ? 'Bản đánh giá đang chờ duyệt, không sửa được.' : 'Bản đánh giá đã duyệt, không sửa được.');
    const input = parseInput(EditInput, body);
    const updates: { id: string; data: Prisma.SubcontractorEvaluationLineUpdateInput }[] = [];
    for (const e of input.dong ?? []) {
      const line = before.lines.find((l) => l.id === e.dongId);
      if (!line) throw new BadRequestException('Dòng tiêu chí không thuộc bản đánh giá này.');
      const data: Prisma.SubcontractorEvaluationLineUpdateInput = {};
      if (e.diemNhapTay !== undefined) {
        if (line.kind !== 'NHAP_TAY') throw new BadRequestException(`Tiêu chí "${line.criterionName}" là tiêu chí tự động, không nhập tay điểm (dùng điểm điều chỉnh có lý do).`);
        if (e.diemNhapTay === null) data.manualScoreHundredths = null;
        else {
          const v = parseScore(e.diemNhapTay);
          if (v === null || v % 100 !== 0) throw new BadRequestException(`Điểm nhập tay của "${line.criterionName}" phải là số nguyên từ 1 đến 5.`);
          data.manualScoreHundredths = v;
        }
      }
      if (e.diemDieuChinh !== undefined) {
        if (line.kind !== 'TU_DONG') throw new BadRequestException(`Tiêu chí "${line.criterionName}" nhập tay — sửa điểm nhập tay, không dùng điểm điều chỉnh.`);
        if (e.diemDieuChinh === null) { data.adjustedScoreHundredths = null; data.adjustReason = null; }
        else {
          const v = parseScore(e.diemDieuChinh);
          if (v === null) throw new BadRequestException(`Điểm điều chỉnh của "${line.criterionName}" phải từ 1 đến 5, tối đa 2 chữ số lẻ.`);
          if (!e.lyDoDieuChinh?.trim()) throw new BadRequestException(`Điều chỉnh điểm "${line.criterionName}" phải ghi lý do.`);
          data.adjustedScoreHundredths = v;
          data.adjustReason = e.lyDoDieuChinh.trim();
        }
      } else if (e.lyDoDieuChinh !== undefined && line.adjustedScoreHundredths !== null) {
        if (!e.lyDoDieuChinh?.trim()) throw new BadRequestException(`Điều chỉnh điểm "${line.criterionName}" phải ghi lý do.`);
        data.adjustReason = e.lyDoDieuChinh.trim();
      }
      if (e.ghiChu !== undefined) data.note = e.ghiChu ?? null;
      updates.push({ id: line.id, data });
    }
    await scoped.$transaction(async (tx) => {
      const changed = await tx.subcontractorEvaluation.updateMany({
        where: { id, status: { in: ['NHAP', 'TRA_LAI'] } },
        data: { ...(input.nhanXet !== undefined ? { comment: input.nhanXet ?? null } : {}), ...(input.deXuat !== undefined ? { recommendation: input.deXuat ?? null } : {}) },
      });
      if (changed.count !== 1) throw new ConflictException('Bản đánh giá vừa được người khác xử lý. Hãy tải lại.');
      for (const u of updates) await tx.subcontractorEvaluationLine.update({ where: { id: u.id }, data: u.data });
      await writeAudit(tx, { entityType: 'SubcontractorEvaluation', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: input });
    });
    return this.detail(scoped, await this.evalOr404(scoped, id));
  }

  /** Trình: chụp chỉ số và danh sách bản ghi nguồn vào dòng, chia lại trọng số, điểm tổng, xếp loại; mở phiên duyệt M14. */
  @Post('danh-gia-thau-phu/:id/trinh-duyet')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.evalOr404(scoped, id);
    requirePermission(me, 'THAU_PHU_DANH_GIA', before.projectId);
    if (!isEditable(before.status)) throw new ConflictException(before.status === 'CHO_DUYET' ? 'Bản đánh giá đang chờ duyệt rồi.' : 'Bản đánh giá đã duyệt.');
    const config = evalConfigByVersion(await this.settingValue(), before.configVersion);
    const views = await this.compute(before, config);
    const missing = views.filter((v) => v.line.kind === 'NHAP_TAY' && v.line.manualScoreHundredths === null).map((v) => v.line.criterionName);
    if (missing.length) throw new BadRequestException(`Chưa chấm điểm nhập tay cho: ${missing.join(', ')}.`);
    if (!views.some((v) => v.used > 0)) throw new BadRequestException('Mọi tiêu chí đều chưa có số liệu nên chưa tính được điểm tổng.');
    const total = totalOf(views);
    const grade = gradeOf(config.xepLoai, total);
    const contract = await scoped.contract.findUniqueOrThrow({ where: { id: before.contractId }, select: { number: true, value: true } });
    await scoped.$transaction(async (tx) => {
      const changed = await tx.subcontractorEvaluation.updateMany({
        where: { id, status: { in: ['NHAP', 'TRA_LAI'] } },
        data: { status: 'CHO_DUYET', totalScoreHundredths: total, grade, submittedById: me.userId, submittedAt: new Date(), returnReason: null },
      });
      if (changed.count !== 1) throw new ConflictException('Bản đánh giá vừa được người khác xử lý. Hãy tải lại.');
      for (const v of views) {
        await tx.subcontractorEvaluationLine.update({
          where: { id: v.line.id },
          data: { usedWeightBp: v.used, noData: v.noData, computedScoreHundredths: v.computed, indicatorSnapshot: v.indicator ? (v.indicator as unknown as Prisma.InputJsonValue) : undefined },
        });
      }
      await startDocumentApproval(tx, this.prisma, me, DOC, id, docInfo(before, contract));
      await writeAudit(tx, { entityType: 'SubcontractorEvaluation', entityId: id, action: 'TRINH_DUYET', projectId: before.projectId, userId: me.userId, after: { diemTong: dec(total), xepLoai: grade } });
    });
    return this.detail(scoped, await this.evalOr404(scoped, id));
  }

  @Post('danh-gia-thau-phu/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.evalOr404(scoped, id);
    this.requireRead(me, before.projectId);
    if (before.status !== 'CHO_DUYET') throw new ConflictException(before.status === 'DA_DUYET' ? 'Bản đánh giá này đã được duyệt.' : 'Bản đánh giá chưa được trình duyệt.');
    requireDifferentApprover(before.createdById, me.userId);
    requireDifferentApprover(before.submittedById, me.userId);
    const { thayCho } = parseInput(DecideInput, body ?? {});
    const contract = await scoped.contract.findUniqueOrThrow({ where: { id: before.contractId }, select: { number: true, value: true } });
    await scoped.$transaction(async (tx) => {
      const result = await decideDocumentApproval(tx, this.prisma, me, DOC, id, { decision: 'DUYET', onBehalfOfId: thayCho ?? null, legacy: legacy(before, contract) });
      if (result.status !== 'DA_DUYET') {
        await writeAudit(tx, { entityType: 'SubcontractorEvaluation', entityId: id, action: 'DUYET_CAP', projectId: before.projectId, userId: me.userId, after: { phienDuyet: result.requestId, capDangCho: result.currentLevel } });
        return;
      }
      const changed = await tx.subcontractorEvaluation.updateMany({ where: { id, status: 'CHO_DUYET' }, data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Bản đánh giá vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'SubcontractorEvaluation', entityId: id, action: 'DUYET', projectId: before.projectId, userId: me.userId, after: { trangThai: 'DA_DUYET', phienDuyet: result.requestId } });
    });
    return this.detail(scoped, await this.evalOr404(scoped, id));
  }

  @Post('danh-gia-thau-phu/:id/tra-lai')
  async returnEval(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.evalOr404(scoped, id);
    this.requireRead(me, before.projectId);
    if (before.status !== 'CHO_DUYET') throw new ConflictException('Chỉ trả lại được bản đánh giá đang chờ duyệt.');
    const { lyDo, thayCho } = parseInput(ReturnInput, body);
    const contract = await scoped.contract.findUniqueOrThrow({ where: { id: before.contractId }, select: { number: true, value: true } });
    await scoped.$transaction(async (tx) => {
      await decideDocumentApproval(tx, this.prisma, me, DOC, id, { decision: 'TRA_LAI', comment: lyDo, onBehalfOfId: thayCho ?? null, legacy: legacy(before, contract) });
      await this.reopen(tx, before, 'TRA_LAI', lyDo, me, 'TRA_LAI');
    });
    return this.detail(scoped, await this.evalOr404(scoped, id));
  }

  @Post('danh-gia-thau-phu/:id/rut-trinh')
  async withdraw(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.evalOr404(scoped, id);
    requirePermission(me, 'THAU_PHU_DANH_GIA', before.projectId);
    if (before.status !== 'CHO_DUYET') throw new ConflictException('Chỉ rút được bản đánh giá đang chờ duyệt.');
    const { lyDo } = parseInput(WithdrawInput, body);
    await scoped.$transaction(async (tx) => {
      await cancelDocumentApproval(tx, me, DOC, id, lyDo);
      await this.reopen(tx, before, 'NHAP', null, me, 'RUT_TRINH');
    });
    return this.detail(scoped, await this.evalOr404(scoped, id));
  }

  /** Về nháp / trả lại: bỏ điểm tổng và ảnh chụp (trình lần sau chụp lại). Điểm nhập tay, điều chỉnh có lý do được giữ. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async reopen(tx: any, before: EvalWithLines, status: 'NHAP' | 'TRA_LAI', reason: string | null, me: UserContext, action: string) {
    const changed = await tx.subcontractorEvaluation.updateMany({ where: { id: before.id, status: 'CHO_DUYET' }, data: { status, returnReason: reason, totalScoreHundredths: null, grade: null } });
    if (changed.count !== 1) throw new ConflictException('Bản đánh giá vừa được người khác xử lý. Hãy tải lại.');
    await tx.subcontractorEvaluationLine.updateMany({ where: { evaluationId: before.id }, data: { usedWeightBp: null, noData: false, computedScoreHundredths: null, indicatorSnapshot: Prisma.DbNull } });
    await writeAudit(tx, { entityType: 'SubcontractorEvaluation', entityId: before.id, action, projectId: before.projectId, userId: me.userId, after: { trangThai: status, lyDo: reason } });
  }

  // ---------------------------------------------------------------- điểm đối tác, gợi ý khi chọn thầu phụ

  @Get('doi-tac/:id/danh-gia-thau-phu')
  async partnerScore(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireScoreRead(me);
    const partner = await this.prisma.partner.findUnique({ where: { id }, select: { id: true, name: true } });
    if (!partner) throw new NotFoundException('Không tìm thấy đối tác.');
    const [badge] = await partnerBadges(this.prisma, [id], await this.settingValue());
    // Các bản (mọi trạng thái) trong phạm vi dự án người xem thấy được — để xem lại và vẽ xu hướng.
    const scoped = this.prisma.forUser(me);
    const rows = await scoped.subcontractorEvaluation.findMany({ where: { partnerId: id }, orderBy: [{ toDate: 'desc' }, { createdAt: 'desc' }], take: 200 });
    const visible = rows.filter((r) => this.canRead(me, r.projectId));
    const numbers = new Map((await scoped.contract.findMany({ where: { id: { in: [...new Set(visible.map((r) => r.contractId))] } }, select: { id: true, number: true } })).map((c) => [c.id, c.number]));
    return { ...badge, doiTacId: partner.id, tenDoiTac: partner.name, ban: visible.map((r) => this.summary(r, numbers.get(r.contractId) ?? null)) };
  }

  /** Gợi ý cho form hợp đồng giao thầu và danh sách đối tác: huy hiệu xếp loại, điểm, cảnh báo. Không chặn gì. */
  @Get('thau-phu/goi-y')
  async suggestions(@CurrentUser() me: UserContext, @Query('doiTacIds') ids?: string) {
    this.requireScoreRead(me);
    const list = [...new Set((ids ?? '').split(',').map((s) => s.trim()).filter(Boolean))];
    if (list.length > 200) throw new BadRequestException('Tối đa 200 đối tác mỗi lần.');
    if (list.some((s) => !zUuid.safeParse(s).success)) throw new BadRequestException('Mã đối tác không hợp lệ.');
    return partnerBadges(this.prisma, list, await this.settingValue());
  }

  // ---------------------------------------------------------------- tiện ích

  private canRead(me: UserContext, projectId: string): boolean {
    return can(me, 'THAU_PHU_DANH_GIA', projectId) || can(me, 'THAU_PHU_DANH_GIA_XEM', projectId);
  }

  private requireRead(me: UserContext, projectId: string) {
    if (!this.canRead(me, projectId)) throw new ForbiddenException('Bạn không có quyền xem đánh giá thầu phụ của dự án này (cần quyền THAU_PHU_DANH_GIA hoặc THAU_PHU_DANH_GIA_XEM).');
  }

  private requireScoreRead(me: UserContext) {
    if (!canAnywhere(me, 'THAU_PHU_DANH_GIA_XEM') && !canAnywhere(me, 'THAU_PHU_DANH_GIA')) throw new ForbiddenException('Bạn không có quyền xem điểm đánh giá thầu phụ.');
  }

  private async contractOr404(scoped: ScopedPrisma, id: string) {
    const c = await scoped.contract.findUnique({ where: { id }, select: { id: true, projectId: true, number: true, direction: true, partyBId: true, signedDate: true, effectiveDate: true, endedAt: true, value: true } });
    if (!c) throw new NotFoundException('Không tìm thấy hợp đồng.');
    if (c.direction !== 'GIAO_THAU') throw new BadRequestException('Chỉ đánh giá thầu phụ trên hợp đồng giao thầu.');
    return c;
  }

  private async evalOr404(scoped: ScopedPrisma, id: string): Promise<EvalWithLines> {
    const r = await scoped.subcontractorEvaluation.findUnique({ where: { id }, include: { lines: { orderBy: { criterionCode: 'asc' } } } });
    if (!r) throw new NotFoundException('Không tìm thấy bản đánh giá.');
    return r;
  }

  /** Tính dòng: bản nháp tính chỉ số trực tiếp; bản đã trình dùng ảnh chụp. */
  private async compute(row: EvalWithLines, config: EvalConfigVersion): Promise<LineView[]> {
    const lines = orderLines(row.lines, config);
    if (!isEditable(row.status)) {
      return lines.map((l) => ({ line: l, indicator: (l.indicatorSnapshot as IndicatorResult | null) ?? null, computed: l.computedScoreHundredths, noData: l.noData, used: l.usedWeightBp ?? 0 }));
    }
    const scope = scopeOf(row);
    const out: Omit<LineView, 'used'>[] = [];
    for (const l of lines) {
      if (l.kind !== 'TU_DONG' || !l.indicatorCode) { out.push({ line: l, indicator: null, computed: null, noData: false }); continue; }
      const r = await computeIndicator(this.prisma, l.indicatorCode as IndicatorCode, scope);
      const heSo = config.tieuChi.find((t) => t.ma === l.criterionCode)?.quyDoi?.heSo ?? {};
      out.push({ line: l, indicator: r, computed: r.coSoLieu ? indicatorScore(r.soDem, heSo) : null, noData: !r.coSoLieu });
    }
    const used = redistributeWeights(out.map((v) => ({ weight: v.line.baseWeightBp, excluded: v.noData })));
    return out.map((v, i) => ({ ...v, used: used[i]! }));
  }

  private async detail(_scoped: ScopedPrisma, row: EvalWithLines) {
    const config = evalConfigByVersion(await this.settingValue(), row.configVersion);
    const views = await this.compute(row, config);
    const scoresReady = views.every((v) => v.used === 0 || lineScore({ kind: v.line.kind, computed: v.computed, adjusted: v.line.adjustedScoreHundredths, manual: v.line.manualScoreHundredths }) !== null);
    const liveTotal = isEditable(row.status) && scoresReady && views.some((v) => v.used > 0) ? totalOf(views) : null;
    const total = isEditable(row.status) ? liveTotal : row.totalScoreHundredths;
    const [contract, partner] = await Promise.all([
      this.prisma.contract.findUnique({ where: { id: row.contractId }, select: { number: true } }),
      this.prisma.partner.findUnique({ where: { id: row.partnerId }, select: { name: true } }),
    ]);
    return {
      ...this.summary(row, contract?.number ?? null),
      tenDoiTac: partner?.name ?? null,
      laSoChup: !isEditable(row.status),
      diemTong: dec(total),
      xepLoai: isEditable(row.status) ? (total === null ? null : gradeOf(config.xepLoai, total)) : row.grade,
      bangXepLoai: config.xepLoai.map((x) => ({ ten: x.ten, tuDiem: dec(x.tuDiem) })),
      tieuChiBiBo: views.filter((v) => v.noData).map((v) => ({ ma: v.line.criterionCode, ten: v.line.criterionName, lyDo: v.indicator?.lyDoKhongCoSoLieu ?? null })),
      coDieuChinh: views.some((v) => v.line.adjustedScoreHundredths !== null),
      dong: views.map((v) => ({
        id: v.line.id, ma: v.line.criterionCode, ten: v.line.criterionName, nhom: v.line.criterionGroup, kieu: v.line.kind, chiSo: v.line.indicatorCode,
        trongSoGoc: v.line.baseWeightBp, trongSoDung: v.used, coSoLieu: !v.noData, lyDoKhongCoSoLieu: v.indicator?.lyDoKhongCoSoLieu ?? null, soDem: v.indicator?.soDem ?? null,
        soBanGhi: v.indicator?.banGhi.length ?? 0,
        diemMayTinh: dec(v.computed), diemDieuChinh: dec(v.line.adjustedScoreHundredths), lyDoDieuChinh: v.line.adjustReason, biDieuChinh: v.line.adjustedScoreHundredths !== null,
        diemNhapTay: dec(v.line.manualScoreHundredths), diemDung: dec(v.noData ? null : lineScore({ kind: v.line.kind, computed: v.computed, adjusted: v.line.adjustedScoreHundredths, manual: v.line.manualScoreHundredths })),
        ghiChu: v.line.note,
      })),
    };
  }

  private summary(r: SubcontractorEvaluation, contractNumber: string | null) {
    return {
      id: r.id, duAnId: r.projectId, hopDongId: r.contractId, soHopDong: contractNumber, doiTacId: r.partnerId, loai: r.type, ky: r.periodLabel, tuNgay: iso(r.fromDate), denNgay: iso(r.toDate),
      phienBanCauHinh: r.configVersion, trangThai: r.status, diemTong: dec(r.totalScoreHundredths), xepLoai: r.grade, nhanXet: r.comment, deXuat: r.recommendation, tuDong: r.autoGenerated,
      lyDoTraLai: r.returnReason, nguoiLapId: r.createdById, nguoiTrinhId: r.submittedById, trinhLuc: r.submittedAt, nguoiDuyetId: r.approvedById, duyetLuc: r.approvedAt,
    };
  }
}

// ---------------------------------------------------------------- hàm dùng chung (không phụ thuộc controller)

const isEditable = (s: SubcontractorEvaluation['status']) => s === 'NHAP' || s === 'TRA_LAI';

const scopeOf = (r: SubcontractorEvaluation) => ({ projectId: r.projectId, contractId: r.contractId, partnerId: r.partnerId, from: r.fromDate, to: r.toDate });

function totalOf(views: readonly LineView[]): number {
  return totalScore(views.filter((v) => v.used > 0).map((v) => ({ score: lineScore({ kind: v.line.kind, computed: v.computed, adjusted: v.line.adjustedScoreHundredths, manual: v.line.manualScoreHundredths }) ?? 0, weight: v.used })));
}

/** Giữ thứ tự tiêu chí như cấu hình (không theo mã chữ cái). */
function orderLines(lines: readonly SubcontractorEvaluationLine[], config: EvalConfig): SubcontractorEvaluationLine[] {
  const pos = new Map(config.tieuChi.map((t, i) => [t.ma, i]));
  return [...lines].sort((a, b) => (pos.get(a.criterionCode) ?? 99) - (pos.get(b.criterionCode) ?? 99) || a.criterionCode.localeCompare(b.criterionCode));
}

function docInfo(r: SubcontractorEvaluation, c: { number: string; value: bigint }): DocInfo {
  return { projectId: r.projectId, contractId: r.contractId, amount: c.value, days: null, creatorId: r.createdById ?? r.submittedById, title: `Đánh giá thầu phụ — hợp đồng ${c.number} (${r.periodLabel ?? 'kết thúc hợp đồng'})`.slice(0, 300) };
}

function legacy(r: SubcontractorEvaluation, c: { number: string; value: bigint }) {
  return { info: docInfo(r, c), submittedById: r.submittedById, submittedAt: r.submittedAt };
}

function evaluationData(
  contract: { id: string; projectId: string; partyBId: string },
  type: 'DINH_KY' | 'KET_THUC_HOP_DONG',
  range: { label: string | null; key: string; from: Date; to: Date },
  config: EvalConfigVersion,
  userId: string | null,
  auto: boolean,
): Prisma.SubcontractorEvaluationUncheckedCreateInput {
  return {
    projectId: contract.projectId, contractId: contract.id, partnerId: contract.partyBId, type, periodLabel: range.label, periodKey: range.key, fromDate: range.from, toDate: range.to,
    configVersion: config.phienBan, createdById: userId, autoGenerated: auto,
    lines: {
      create: config.tieuChi.map((t) => ({ projectId: contract.projectId, criterionCode: t.ma, criterionName: t.ten, criterionGroup: t.nhom, kind: t.kieu, indicatorCode: t.kieu === 'TU_DONG' ? (t.chiSo ?? null) : null, baseWeightBp: t.trongSoPhanVan })),
    },
  };
}

/** Ngày kết thúc của hợp đồng giao thầu: ngày kết thúc/thanh lý đã ghi, không có thì ngày đạt muộn nhất của mốc hoàn thành; chưa có → null. */
async function contractEndDate(db: PrismaService, c: { id: string; endedAt: Date | null }): Promise<Date | null> {
  if (c.endedAt) return c.endedAt;
  const m = await db.contractMilestone.findFirst({ where: { contractId: c.id, kind: 'HOAN_THANH', actualDate: { not: null } }, orderBy: { actualDate: 'desc' }, select: { actualDate: true } });
  return m?.actualDate ?? null;
}

/** Người đánh giá của dự án (vai trò mặc định có THAU_PHU_DANH_GIA gán ở dự án) — nhận thông báo trong ứng dụng. */
async function notifyEvaluators(db: PrismaService, projectId: string, key: string, entityId: string, message: string, due: Date): Promise<void> {
  const roles = rolesWithPermission('THAU_PHU_DANH_GIA').filter((r) => r !== 'QUAN_TRI');
  const people = await db.roleAssignment.findMany({ where: { projectId, role: { in: roles } }, select: { userId: true } });
  for (const userId of new Set(people.map((p) => p.userId))) {
    await db.reminderNotification.upsert({
      where: { userId_key: { userId, key } },
      create: { userId, projectId, key, kind: 'DANH_GIA_THAU_PHU', entityId, message, dueDate: due, level: 'MOC', milestone: null, channels: ['UNG_DUNG'] },
      update: {},
    });
  }
}

/**
 * Tiến trình đầu kỳ (docs/64 mục 4.6): sinh nháp DINH_KY của kỳ vừa qua cho mọi hợp đồng giao thầu còn hiệu lực trong kỳ, mỗi hợp đồng mỗi
 * kỳ đúng một bản (khóa duy nhất — chạy hai lần, hoặc hai tiến trình cùng lúc, không sinh trùng); nhắc người đánh giá. Hợp đồng đã kết
 * thúc chưa có bản KET_THUC_HOP_DONG (khi cấu hình bật) thì nhắc lập.
 */
export async function generateDrafts(db: PrismaService, opts: { today: string; projectId: string | null }) {
  const value = (await db.appSetting.findUnique({ where: { key: EVAL_SETTING_KEY } }))?.value;
  const now = evalConfigAt(value, opts.today);
  const period = previousPeriod(now.ky as EvalPeriod, opts.today);
  const config = evalConfigAt(value, iso(period.to)!);
  const contracts = await db.contract.findMany({
    where: { direction: 'GIAO_THAU', ...(opts.projectId ? { projectId: opts.projectId } : {}), signedDate: { lte: period.to }, OR: [{ endedAt: null }, { endedAt: { gte: period.from } }] },
    select: { id: true, projectId: true, number: true, partyBId: true, signedDate: true, effectiveDate: true, endedAt: true },
    orderBy: { signedDate: 'asc' },
  });
  const due = day(opts.today);
  const created: string[] = [];
  for (const c of contracts) {
    if ((c.effectiveDate ?? c.signedDate).getTime() > period.to.getTime()) continue;
    if (await db.subcontractorEvaluation.findUnique({ where: { contractId_periodKey: { contractId: c.id, periodKey: period.label } }, select: { id: true } })) continue;
    try {
      const r = await db.subcontractorEvaluation.create({ data: evaluationData(c, 'DINH_KY', { label: period.label, key: period.label, from: period.from, to: period.to }, config, null, true) });
      created.push(r.id);
      await notifyEvaluators(db, c.projectId, `DANH_GIA_THAU_PHU:${r.id}`, r.id, `Cần lập đánh giá thầu phụ kỳ ${period.label} cho hợp đồng giao thầu ${c.number} (bản nháp đã sinh).`, due);
    } catch (e) {
      if ((e as { code?: string }).code !== 'P2002') throw e; // tiến trình khác vừa sinh bản này
    }
  }
  const endReminders: string[] = [];
  if (now.danhGiaKhiKetThuc) {
    const all = await db.contract.findMany({ where: { direction: 'GIAO_THAU', ...(opts.projectId ? { projectId: opts.projectId } : {}) }, select: { id: true, projectId: true, number: true, endedAt: true } });
    for (const c of all) {
      const end = await contractEndDate(db, c);
      if (!end) continue;
      if (await db.subcontractorEvaluation.findUnique({ where: { contractId_periodKey: { contractId: c.id, periodKey: 'KET_THUC' } }, select: { id: true } })) continue;
      endReminders.push(c.id);
      await notifyEvaluators(db, c.projectId, `DANH_GIA_THAU_PHU_KET_THUC:${c.id}`, c.id, `Hợp đồng giao thầu ${c.number} đã kết thúc (${iso(end)}) — cần lập bản đánh giá thầu phụ khi kết thúc hợp đồng.`, due);
    }
  }
  return { ky: period.label, tuNgay: iso(period.from), denNgay: iso(period.to), phienBanCauHinh: config.phienBan, soHopDong: contracts.length, daSinh: created.length, banMoi: created, canLapKetThuc: endReminders };
}

export interface PartnerBadge {
  doiTacId: string;
  chuaDanhGia: boolean;
  diem: string | null;
  xepLoai: string | null;
  soBan: number;
  ngayGanNhat: string | null;
  deXuatGanNhat: string | null;
  laLoaiThap: boolean;
  canhBao: string | null;
  batBuocLyDoKhiChonLoaiThap: boolean;
}

/** Điểm đối tác = trung bình điểm tổng của N bản DA_DUYET gần nhất (mọi dự án), xếp loại theo bảng hiện hành. */
export async function partnerBadges(db: PrismaService, partnerIds: readonly string[], settingValue: unknown): Promise<PartnerBadge[]> {
  const config = evalConfigAt(settingValue, vnToday());
  const lowest = lowestGrade(config.xepLoai);
  const out: PartnerBadge[] = [];
  for (const id of partnerIds) {
    const rows = await db.subcontractorEvaluation.findMany({
      where: { partnerId: id, status: 'DA_DUYET', totalScoreHundredths: { not: null } },
      orderBy: [{ toDate: 'desc' }, { approvedAt: 'desc' }],
      take: config.soBanGanNhat,
      select: { totalScoreHundredths: true, toDate: true, recommendation: true, grade: true },
    });
    const avg = partnerAverage(rows.map((r) => r.totalScoreHundredths!));
    const grade = avg === null ? null : gradeOf(config.xepLoai, avg);
    const latest = rows[0];
    const low = grade !== null && grade === lowest;
    const refuse = latest?.recommendation === 'KHONG_HOP_TAC';
    out.push({
      doiTacId: id, chuaDanhGia: avg === null, diem: dec(avg), xepLoai: grade, soBan: rows.length, ngayGanNhat: iso(latest?.toDate), deXuatGanNhat: latest?.recommendation ?? null, laLoaiThap: low,
      canhBao: low || refuse ? `Lần đánh giá gần nhất (${iso(latest!.toDate)}): xếp loại ${latest!.grade ?? '—'}${refuse ? ', đề xuất không hợp tác' : ''}. Điểm trung bình ${rows.length} bản gần nhất: ${dec(avg)} (${grade}).` : null,
      batBuocLyDoKhiChonLoaiThap: config.batBuocLyDoKhiChonLoaiThap,
    });
  }
  return out;
}
