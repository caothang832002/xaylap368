// M31-2 (docs/64 mục 3.2, 4.2; kiểm thử M31 số 3; PL-77, PL-55 — chỉ CANH_BAO, CHUA-DOI-CHIEU): phiếu kiểm tra chất lượng hiện trường — API.
// - Dùng chung bảng phiếu với M23 (FieldInspection, domain = CHAT_LUONG), dãy số riêng KTCL-0001 theo dự án. Mẫu phiếu: ChecklistTemplate
//   nhóm CHAT_LUONG (chọn thẳng, hoặc theo mẫu phiếu ghi ở dòng mẫu kế hoạch của mục kế hoạch).
// - Cột riêng chất lượng: mục kế hoạch, dòng BOQ, khối lượng được kiểm, vị trí/đợt (area), lý trình, thiết bị đo đã dùng, có mời tư vấn giám
//   sát, kết quả chung do người kiểm tra chọn (máy gợi ý KHONG_DAT khi có mục không đạt).
// - Khóa đồng bộ do máy khách sinh (lập khi mất mạng, gửi lại cùng khóa không tạo trùng); ảnh là Attachment "QualityInspection"; phiếu đã gửi
//   không sửa (ghi bổ sung bằng phiếu mới); mục không đạt mà mục yêu cầu ảnh thì phải có ảnh mới gửi được.
// - KHONG_DAT: gợi ý mở NCR (goiYMoNcr, điền sẵn), KHÔNG tự mở khi cấu hình chatLuong.tuMoNcrKhiKhongDat tắt (mặc định). Bật thì tự mở đúng
//   MỘT tồn tại chất lượng (sourceType KIEM_TRA_CHAT_LUONG, sourceId = phiếu; ràng buộc duy nhất) — M31-3 mở rộng thành bản ghi NCR.
// - Cảnh báo ghi vào phiếu (không chặn): điểm dừng phía trước chưa có chấp thuận của tư vấn giám sát ở cùng vị trí/đợt (PL-77); điểm chứng
//   kiến chưa mời tư vấn giám sát; thiết bị đo chưa đủ điều kiện đo — quá hạn hoặc lần hiệu chuẩn gần nhất không đạt (PL-55, M31-11b).
// Mọi truy vấn dữ liệu dự án đi qua lớp lọc phạm vi (forUser).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { requireQualityRead, requireQualityReadSomewhere } from './quality-access.js';
import { ExternalAllowed } from '../access/external-access.js';
import type { UserContext } from '../access/user-context.js';
import { registerAttachable } from '../attachments/attachments.controller.js';
import { lockEvidence } from '../attachments/field-evidence.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { numberOf as issueNumberOf } from '../fieldwork/fieldwork-calc.js';
import { seedPartyStatus } from '../fieldwork/party-status.js';
import type { ChecklistItem, ChecklistTemplate, FieldInspection, FieldInspectionResult, QualityPlanItem } from '../generated/prisma/client.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { passRateBasisPoints, PASS_RATE_FORMULA, RESULT_VALUES, templateAppliesTo } from '../safety/safety-inspection-calc.js';
import { holdLocationKey, holdReleased, qualityConfig } from './quality-config.js';
import { createNcrExtension } from './ncr.controller.js';
import { numberOfQualityInspection, QUALITY_OUTCOMES, qualitySubmitProblems, suggestOutcome } from './quality-inspection-calc.js';
import { toolConfig } from '../tools/tool-config.js';
import { loadCalibrationInfo } from '../tools/tool-queries.js';
import { CALIBRATION_STATE_LABELS, notFitForMeasurement } from '../tools/tool-value-calc.js';

export const QUALITY_INSPECTION_PHOTO = 'QualityInspection';

registerAttachable(QUALITY_INSPECTION_PHOTO, 'CHAT_LUONG_LAP', async (s, id) => {
  const r = await s.fieldInspection.findUnique({ where: { id }, select: { projectId: true, domain: true } });
  return r && r.domain === 'CHAT_LUONG' ? r.projectId : null;
});

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zQty = z.string().trim().regex(/^\d{1,15}(\.\d{1,4})?$/, 'Khối lượng phải có dạng 123 hoặc 123.4567 (tối đa 4 chữ số lẻ, dùng dấu chấm), không âm.');

const ResultInput = z.object({
  mucId: zUuid,
  ketQua: z.enum(RESULT_VALUES).nullable().optional(),
  ghiChu: zText(2000),
  anhIds: z.array(zUuid).max(20).optional(),
  nguoiChiuTrachNhiem: zText(200),
  doiTacChiuTrachNhiemId: zUuid.nullable().optional(),
}).strict();
const Header = {
  ngayGio: z.coerce.date({ message: 'Ngày giờ kiểm tra không hợp lệ.' }).optional(),
  nguoiCungKiemTraIds: z.array(zUuid).max(20).optional(),
  nguoiCungKiemTraTen: zText(500),
  /** Vị trí/đợt (chữ, ví dụ "trụ T3 — đợt 2") — so với chấp thuận điểm dừng. */
  viTri: zText(300),
  hangMucId: zUuid.nullable().optional(),
  dongBoqKey: zUuid.nullable().optional(),
  khoiLuongKiemTra: zQty.nullable().optional(),
  donViKhoiLuong: zText(30),
  lyTrinh: zText(200),
  thietBiDoIds: z.array(zUuid).max(30).optional(),
  moiTvgs: z.boolean().nullable().optional(),
  ghiChu: zText(2000),
  ketQua: z.array(ResultInput).max(300).optional(),
};
const InspectionCreate = z.object({
  khoaDongBo: z.string().min(8).max(100),
  mauId: zUuid.optional(),
  mucKeHoachId: zUuid.optional(),
  ...Header,
}).strict().refine((v) => Boolean(v.mauId) || Boolean(v.mucKeHoachId), { message: 'Chọn mẫu phiếu kiểm tra chất lượng hoặc mục kế hoạch kiểm tra.', path: ['mauId'] });
const InspectionUpdate = z.object(Header).strict();
const SubmitInput = z.object({
  ketQuaChung: z.enum(QUALITY_OUTCOMES).optional(),
  /** Người/đơn vị chịu trách nhiệm sửa khi phiếu tự mở tồn tại chất lượng (cấu hình bật). */
  nguoiChiuTrachNhiem: zText(200),
  doiTacChiuTrachNhiemId: zUuid.nullable().optional(),
}).strict();

type TemplateRow = ChecklistTemplate & { items: ChecklistItem[] };
type InspectionRow = FieldInspection & { results: FieldInspectionResult[] };
const WITH_ITEMS = { items: { orderBy: { sortOrder: 'asc' } } } as const;
const WITH_RESULTS = { results: { orderBy: { sortOrder: 'asc' } } } as const;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const TEST_KINDS = new Set(['THI_NGHIEM_VAT_LIEU', 'THI_NGHIEM_HIEN_TRUONG']);
const SEVERITY_RANK = { NHE: 1, TRUNG_BINH: 2, NGHIEM_TRONG: 3 } as const;
export const WITNESS_NOTE = 'Mục này là điểm chứng kiến: báo tư vấn giám sát đến chứng kiến (không phải chờ).';

function uniqueViolation(error: unknown): boolean {
  return error instanceof Error && /Unique constraint/i.test(error.message);
}

class AlreadySubmitted extends Error {}

@Controller()
export class QualityInspectionsController {
  constructor(private readonly prisma: PrismaService) {}

  // M31-3b: tư vấn giám sát xem khi dự án bật tuVanGiamSatXemChatLuong (lọc dòng ở external-access.ts).
  @ExternalAllowed('TU_VAN_GIAM_SAT')
  @Get('du-an/:projectId/chat-luong/kiem-tra')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('trangThai') status?: string, @Query('mucKeHoachId') itemId?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requireQualityRead(me, projectId);
    const rows = await scoped.fieldInspection.findMany({
      where: {
        projectId, domain: 'CHAT_LUONG',
        ...(status === 'NHAP' || status === 'DA_GUI' ? { status } : {}),
        ...(itemId && zUuid.safeParse(itemId).success ? { qualityPlanItemId: itemId } : {}),
      },
      include: WITH_RESULTS,
      orderBy: { seq: 'desc' },
      take: 1000,
    });
    return rows.map((r) => this.headerOut(r));
  }

  // M31-3b: tư vấn giám sát xem khi dự án bật tuVanGiamSatXemChatLuong (lọc dòng ở external-access.ts).
  @ExternalAllowed('TU_VAN_GIAM_SAT')
  @Get('chat-luong/kiem-tra/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requireQualityReadSomewhere(me);
    const scoped = this.prisma.forUser(me);
    const r = await this.inspectionOr404(scoped, id);
    requireQualityRead(me, r.projectId);
    return this.view(r, me);
  }

  @Post('du-an/:projectId/chat-luong/kiem-tra')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'CHAT_LUONG_LAP', projectId);
    const input = parseInput(InspectionCreate, body);
    const resent = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
    if (resent) return resent;
    let item: QualityPlanItem | null = null;
    if (input.mucKeHoachId) {
      item = await scoped.qualityPlanItem.findUnique({ where: { id: input.mucKeHoachId } });
      if (!item || item.projectId !== projectId) throw new BadRequestException('Mục kế hoạch không thuộc dự án.');
      if (TEST_KINDS.has(item.kind)) throw new BadRequestException('Mục kế hoạch loại thí nghiệm: lập mẫu thí nghiệm, không lập phiếu kiểm tra.');
    }
    const tpl = input.mauId ? await this.templateOr404(input.mauId) : await this.templateOfItem(item as QualityPlanItem);
    if (tpl.group !== 'CHAT_LUONG') throw new BadRequestException('Phiếu kiểm tra chất lượng phải dùng mẫu nhóm chất lượng (CHAT_LUONG).');
    if (tpl.status !== 'HIEU_LUC') throw new BadRequestException('Mẫu phiếu kiểm tra chưa hiệu lực hoặc đã ngừng.');
    if (!templateAppliesTo(tpl, projectId)) throw new BadRequestException('Mẫu phiếu kiểm tra không áp cho dự án này.');
    const inspectedAt = input.ngayGio ?? new Date();
    const header = await this.headerData(scoped, projectId, input);
    const defaults = item ? { wbsNodeId: item.wbsNodeId, boqLineKey: item.boqLineKey } : {};
    try {
      const row = await scoped.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
        const seq = ((await tx.fieldInspection.aggregate({ where: { projectId, domain: 'CHAT_LUONG' }, _max: { seq: true } }))._max.seq ?? 0) + 1;
        const r = await tx.fieldInspection.create({
          data: {
            projectId, seq, number: numberOfQualityInspection(seq), domain: 'CHAT_LUONG', templateId: tpl.id, templateVersion: tpl.version, group: tpl.group, inspectedAt,
            inspectorId: me.userId, syncKey: input.khoaDongBo, createdById: me.userId, qualityPlanItemId: item?.id ?? null, ...defaults, ...header,
            results: { create: tpl.items.map((i) => ({ projectId, itemId: i.id, sortOrder: i.sortOrder })) },
          },
          include: WITH_RESULTS,
        });
        await writeAudit(tx, { entityType: 'FieldInspection', entityId: r.id, action: 'TAO', projectId, userId: me.userId, after: r });
        return r;
      });
      if (input.ketQua?.length) await this.saveResults(scoped, row, input.ketQua);
      await this.refreshWarnings(scoped, row.id);
      return this.view(await this.inspectionOr404(scoped, row.id), me);
    } catch (error) {
      if (uniqueViolation(error)) {
        const again = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
        if (again) return again;
        throw new ConflictException('Số phiếu vừa được cấp cho người khác, hãy gửi lại.');
      }
      throw error;
    }
  }

  /** Sửa phiếu nháp (người lập): thông tin chung và kết quả từng mục (chỉ các mục gửi lên). */
  @Put('chat-luong/kiem-tra/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.inspectionOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_LAP', before.projectId);
    if (before.status !== 'NHAP') throw new ConflictException('Phiếu đã gửi không sửa được; ghi bổ sung bằng phiếu mới.');
    if (before.createdById !== me.userId) throw new ForbiddenException('Chỉ người lập sửa được phiếu kiểm tra.');
    const input = parseInput(InspectionUpdate, body);
    const header = await this.headerData(scoped, before.projectId, input);
    await scoped.$transaction(async (tx) => {
      const r = await tx.fieldInspection.update({ where: { id }, data: { ...header, ...(input.ngayGio ? { inspectedAt: input.ngayGio } : {}) } });
      await writeAudit(tx, { entityType: 'FieldInspection', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: r });
    });
    if (input.ketQua?.length) await this.saveResults(scoped, before, input.ketQua);
    await this.refreshWarnings(scoped, id);
    return this.view(await this.inspectionOr404(scoped, id), me);
  }

  /**
   * Gửi phiếu (docs/64 mục 4.2): kiểm theo dòng, chốt kết quả chung (người kiểm tra chọn), tỷ lệ đạt, cảnh báo; khóa ảnh. KHONG_DAT tự mở tồn
   * tại chất lượng chỉ khi cấu hình bật. Gửi lại phiếu đã gửi trả phiếu đã có, không mở thêm.
   */
  @Post('chat-luong/kiem-tra/:id/gui')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.inspectionOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_LAP', before.projectId);
    if (before.createdById !== me.userId) throw new ForbiddenException('Chỉ người lập gửi được phiếu kiểm tra.');
    if (before.status === 'DA_GUI') return { ...(await this.view(before, me)), daGui: true };
    const input = parseInput(SubmitInput, body ?? {});
    const tpl = await this.templateOr404(before.templateId);
    const items = new Map(tpl.items.map((i) => [i.id, i]));
    const problems = qualitySubmitProblems(before.results.map((r) => {
      const it = items.get(r.itemId);
      return { sortOrder: r.sortOrder, content: it?.content ?? '', photoRequired: it?.photoRequired ?? true, result: r.result, photoCount: r.photoIds.length };
    }), input.ketQuaChung);
    if (problems.length) throw new BadRequestException({ message: problems.join(' '), loi: problems });
    if (input.doiTacChiuTrachNhiemId && !(await this.prisma.partner.findUnique({ where: { id: input.doiTacChiuTrachNhiemId }, select: { id: true } }))) throw new BadRequestException('Đối tác chịu trách nhiệm không tồn tại.');
    const outcome = input.ketQuaChung!;
    const config = await qualityConfig(this.prisma);
    const warnings = await this.computeWarnings(scoped, before);
    const rate = passRateBasisPoints(before.results.map((r) => r.result));
    try {
      await scoped.$transaction(async (tx) => {
        const n = await tx.fieldInspection.updateMany({ where: { id, status: 'NHAP' }, data: { status: 'DA_GUI', submittedAt: new Date(), passRate: rate, outcome, warnings } });
        if (n.count === 0) throw new AlreadySubmitted();
        let issueNumber: string | null = null;
        if (outcome === 'KHONG_DAT' && config.tuMoNcrKhiKhongDat) {
          await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${before.projectId}::uuid FOR UPDATE`;
          const seq = ((await tx.siteIssue.aggregate({ where: { projectId: before.projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
          const failed = before.results.filter((r) => r.result === 'KHONG_DAT');
          const severity = failed.map((r) => items.get(r.itemId)?.severity ?? 'TRUNG_BINH').reduce<'NHE' | 'TRUNG_BINH' | 'NGHIEM_TRONG'>((a, b) => (SEVERITY_RANK[b] > SEVERITY_RANK[a] ? b : a), failed.length ? 'NHE' : 'TRUNG_BINH');
          const responsible = input.nguoiChiuTrachNhiem || failed.find((r) => r.responsibleName?.trim())?.responsibleName?.trim() || 'Chưa phân công (tự mở từ phiếu kiểm tra chất lượng)';
          const issue = await tx.siteIssue.create({
            data: {
              projectId: before.projectId, seq, number: issueNumberOf('TT', seq), kind: 'CHAT_LUONG', severity,
              title: `Không đạt kiểm tra chất lượng — phiếu ${before.number}`.slice(0, 300),
              description: [`Tự mở từ phiếu kiểm tra chất lượng ${before.number} (kết quả chung không đạt).`, ...failed.map((r) => `Mục ${r.sortOrder + 1}: ${items.get(r.itemId)?.content ?? ''}${r.note ? ` — ${r.note}` : ''}`)].join(' '),
              location: before.area ?? `Theo phiếu kiểm tra ${before.number}`, wbsNodeId: before.wbsNodeId, responsibleName: responsible,
              responsiblePartnerId: input.doiTacChiuTrachNhiemId ?? failed.find((r) => r.responsiblePartnerId)?.responsiblePartnerId ?? null,
              dueDate: dueDateFrom(before.inspectedAt, config.hanSuaNgayMacDinh), createdById: me.userId, sourceType: 'KIEM_TRA_CHAT_LUONG', sourceId: before.id,
            },
          });
          await seedPartyStatus(tx, before.projectId, 'TON_TAI', issue.id);
          // M31-3: tự mở là mở NCR (SiteIssue + NonConformance cùng giao dịch); người chịu trách nhiệm xử lý mặc định là người lập phiếu.
          await createNcrExtension(tx, me.userId, issue, {
            detectedBy: 'KIEM_TRA_NOI_BO', boqLineKey: before.boqLineKey, affectedQty: before.checkedQty?.toString() ?? null, affectedQtyUnit: before.checkedQtyUnit,
            chainage: before.chainage, crewId: null, handlerUserId: me.userId, siteDiaryId: null, contractId: null,
          }, { loai: 'KIEM_TRA_CHAT_LUONG', id: before.id });
          await tx.fieldInspection.update({ where: { id }, data: { ncrIssueId: issue.id } });
          await writeAudit(tx, { entityType: 'SiteIssue', entityId: issue.id, action: 'MO', projectId: before.projectId, userId: me.userId, after: issue });
          issueNumber = issue.number;
        }
        await lockEvidence(tx, QUALITY_INSPECTION_PHOTO, id);
        await writeAudit(tx, { entityType: 'FieldInspection', entityId: id, action: 'GUI', projectId: before.projectId, userId: me.userId, before: { trangThai: 'NHAP' }, after: { trangThai: 'DA_GUI', ketQuaChung: outcome, tyLeDatPhanVan: rate, canhBao: warnings, tonTaiTuMo: issueNumber } });
      });
    } catch (error) {
      if (!(error instanceof AlreadySubmitted) && !uniqueViolation(error)) throw error;
      const now = await this.inspectionOr404(scoped, id);
      if (now.status !== 'DA_GUI') throw new ConflictException('Phiếu đang được gửi từ nơi khác, hãy tải lại rồi gửi lại.');
      return { ...(await this.view(now, me)), daGui: true };
    }
    return this.view(await this.inspectionOr404(scoped, id), me);
  }

  // ---------------------------------------------------------------- Phần trong

  private async templateOr404(id: string): Promise<TemplateRow> {
    const t = zUuid.safeParse(id).success ? await this.prisma.checklistTemplate.findUnique({ where: { id }, include: WITH_ITEMS }) : null;
    if (!t) throw new NotFoundException('Không tìm thấy mẫu phiếu kiểm tra.');
    return t;
  }

  /** Mẫu phiếu theo dòng mẫu kế hoạch của mục: phiên bản đang hiệu lực của mã mẫu ghi ở dòng. */
  private async templateOfItem(item: QualityPlanItem): Promise<TemplateRow> {
    const line = item.templateLineId ? await this.prisma.qualityPlanTemplateLine.findUnique({ where: { id: item.templateLineId }, select: { checklistTemplateCode: true } }) : null;
    const code = line?.checklistTemplateCode;
    if (!code) throw new BadRequestException('Mục kế hoạch chưa gắn mẫu phiếu kiểm tra; chọn mẫu phiếu nhóm chất lượng.');
    const t = await this.prisma.checklistTemplate.findFirst({ where: { code, status: 'HIEU_LUC' }, include: WITH_ITEMS, orderBy: { version: 'desc' } });
    if (!t) throw new BadRequestException(`Mẫu phiếu kiểm tra ${code} chưa có phiên bản hiệu lực.`);
    return t;
  }

  private async headerData(scoped: ScopedPrisma, projectId: string, input: z.infer<typeof InspectionUpdate>) {
    if (input.hangMucId) {
      const node = await scoped.wbsNode.findUnique({ where: { id: input.hangMucId }, select: { projectId: true } });
      if (!node || node.projectId !== projectId) throw new BadRequestException('Hạng mục không thuộc dự án.');
    }
    if (input.dongBoqKey && !(await scoped.boqLine.findFirst({ where: { projectId, lineKey: input.dongBoqKey }, select: { id: true } }))) throw new BadRequestException('Dòng BOQ không thuộc dự án.');
    const tools = [...new Set(input.thietBiDoIds ?? [])];
    if (tools.length && (await this.prisma.toolItem.count({ where: { id: { in: tools } } })) !== tools.length) throw new BadRequestException('Có thiết bị đo không có trong danh mục công cụ dụng cụ.');
    const co = [...new Set(input.nguoiCungKiemTraIds ?? [])];
    if (co.length && (await this.prisma.user.count({ where: { id: { in: co } } })) !== co.length) throw new BadRequestException('Có người cùng kiểm tra không tồn tại.');
    return {
      ...(input.nguoiCungKiemTraIds !== undefined ? { coInspectorUserIds: co } : {}),
      ...(input.nguoiCungKiemTraTen !== undefined ? { coInspectorNames: input.nguoiCungKiemTraTen || null } : {}),
      ...(input.viTri !== undefined ? { area: input.viTri || null } : {}),
      ...(input.hangMucId !== undefined ? { wbsNodeId: input.hangMucId } : {}),
      ...(input.dongBoqKey !== undefined ? { boqLineKey: input.dongBoqKey } : {}),
      ...(input.khoiLuongKiemTra !== undefined ? { checkedQty: input.khoiLuongKiemTra } : {}),
      ...(input.donViKhoiLuong !== undefined ? { checkedQtyUnit: input.donViKhoiLuong || null } : {}),
      ...(input.lyTrinh !== undefined ? { chainage: input.lyTrinh || null } : {}),
      ...(input.thietBiDoIds !== undefined ? { toolItemIds: tools } : {}),
      ...(input.moiTvgs !== undefined ? { supervisorInvited: input.moiTvgs } : {}),
      ...(input.ghiChu !== undefined ? { note: input.ghiChu || null } : {}),
    };
  }

  /** Ghi kết quả các mục gửi lên; ảnh phải là tệp đã tải lên chính phiếu này. */
  private async saveResults(scoped: ScopedPrisma, ins: InspectionRow, results: z.infer<typeof ResultInput>[]) {
    const byItem = new Map(ins.results.map((r) => [r.itemId, r]));
    const seen = new Set<string>();
    for (const r of results) {
      if (!byItem.has(r.mucId)) throw new BadRequestException('Có mục không thuộc mẫu của phiếu này.');
      if (seen.has(r.mucId)) throw new BadRequestException('Một mục bị ghi kết quả hai lần.');
      seen.add(r.mucId);
    }
    const photoIds = [...new Set(results.flatMap((r) => r.anhIds ?? []))];
    if (photoIds.length) {
      const files = await scoped.attachment.findMany({ where: { id: { in: photoIds } }, select: { id: true, entityType: true, entityId: true } });
      const ok = new Set(files.filter((f) => f.entityType === QUALITY_INSPECTION_PHOTO && f.entityId === ins.id).map((f) => f.id));
      if (photoIds.some((p) => !ok.has(p))) throw new BadRequestException('Ảnh không thuộc phiếu kiểm tra này (tải ảnh lên phiếu trước).');
    }
    const partnerIds = [...new Set(results.map((r) => r.doiTacChiuTrachNhiemId).filter((v): v is string => Boolean(v)))];
    if (partnerIds.length && (await this.prisma.partner.count({ where: { id: { in: partnerIds } } })) !== partnerIds.length) throw new BadRequestException('Đối tác chịu trách nhiệm không tồn tại.');
    await scoped.$transaction(async (tx) => {
      for (const r of results) {
        const row = byItem.get(r.mucId) as FieldInspectionResult;
        await tx.fieldInspectionResult.update({
          where: { id: row.id },
          data: {
            ...(r.ketQua !== undefined ? { result: r.ketQua } : {}),
            ...(r.ghiChu !== undefined ? { note: r.ghiChu || null } : {}),
            ...(r.anhIds !== undefined ? { photoIds: [...new Set(r.anhIds)] } : {}),
            ...(r.nguoiChiuTrachNhiem !== undefined ? { responsibleName: r.nguoiChiuTrachNhiem || null } : {}),
            ...(r.doiTacChiuTrachNhiemId !== undefined ? { responsiblePartnerId: r.doiTacChiuTrachNhiemId } : {}),
          },
        });
      }
    });
  }

  /**
   * Cảnh báo của phiếu (không chặn — docs/64 mục 4.1, 4.2):
   * - PL-77: mục kế hoạch đứng trước (cùng kế hoạch, cùng hạng mục, thứ tự nhỏ hơn) là điểm dừng mà vị trí/đợt của phiếu chưa có chấp thuận
   *   (lần ghi mới nhất CHAP_THUAN) của tư vấn giám sát.
   * - Điểm chứng kiến chưa ghi mời tư vấn giám sát.
   * - PL-55 (M31-11b): thiết bị đo đã chọn quá hạn hiệu chuẩn hoặc lần hiệu chuẩn gần nhất KHONG_DAT → "chưa đủ điều kiện đo" (không chặn).
   */
  private async computeWarnings(scoped: ScopedPrisma, ins: FieldInspection): Promise<string[]> {
    const out: string[] = await this.toolWarnings(ins.toolItemIds);
    if (!ins.qualityPlanItemId) return out;
    const item = await scoped.qualityPlanItem.findUnique({ where: { id: ins.qualityPlanItemId } });
    if (!item) return out;
    if (item.pointType === 'CHUNG_KIEN' && !ins.supervisorInvited) out.push(WITNESS_NOTE);
    if (ins.area) {
      const before = await scoped.qualityPlanItem.findMany({
        where: { planId: item.planId, pointType: 'DIEM_DUNG', wbsNodeId: item.wbsNodeId, sortOrder: { lt: item.sortOrder }, id: { not: item.id } },
        orderBy: { sortOrder: 'asc' },
      });
      if (before.length) {
        const holds = await scoped.qualityHoldRelease.findMany({ where: { planItemId: { in: before.map((b) => b.id) }, locationKey: holdLocationKey(ins.area) } });
        for (const b of before) {
          if (holdReleased(holds.filter((h) => h.planItemId === b.id), ins.area)) continue;
          out.push(`PL-77 (cảnh báo, chưa đối chiếu): chưa có chấp thuận điểm dừng của tư vấn giám sát cho "${b.content}" tại "${ins.area}".`);
        }
      }
    }
    return out;
  }

  /** PL-55 (docs/64 mục 4.2, 4.7; CANH_BAO, CHUA-DOI-CHIEU): thiết bị đo chưa đủ điều kiện đo. Số liệu hiệu chuẩn đọc như màn hình công cụ (M31-11). */
  private async toolWarnings(toolItemIds: readonly string[]): Promise<string[]> {
    if (!toolItemIds.length) return [];
    const items = await this.prisma.toolItem.findMany({ where: { id: { in: [...toolItemIds] } }, select: { id: true, code: true, toolTypeId: true }, orderBy: { code: 'asc' } });
    const types = await this.prisma.toolType.findMany({ where: { id: { in: [...new Set(items.map((i) => i.toolTypeId))] } }, select: { id: true, name: true, requiresCalibration: true } });
    const typesById = new Map(types.map((t) => [t.id, t]));
    const cal = await loadCalibrationInfo(this.prisma, items, typesById, (await toolConfig(this.prisma)).soNgayNhacHieuChuan);
    return items.flatMap((i) => {
      const state = cal.get(i.id)?.state;
      if (!state || !notFitForMeasurement(state)) return [];
      return [`PL-55 (cảnh báo, chưa đối chiếu): thiết bị đo ${i.code} — ${typesById.get(i.toolTypeId)?.name ?? 'công cụ'} — ${CALIBRATION_STATE_LABELS[state].toLowerCase()}.`];
    });
  }

  private async refreshWarnings(scoped: ScopedPrisma, id: string) {
    const ins = await scoped.fieldInspection.findUnique({ where: { id } });
    if (!ins || ins.status !== 'NHAP') return;
    await scoped.fieldInspection.update({ where: { id }, data: { warnings: await this.computeWarnings(scoped, ins) } });
  }

  private headerOut(r: InspectionRow) {
    const counts = { DAT: 0, KHONG_DAT: 0, KHONG_AP_DUNG: 0, CHUA_CHAM: 0 };
    for (const x of r.results) counts[x.result ?? 'CHUA_CHAM'] += 1;
    return {
      id: r.id, duAnId: r.projectId, so: r.number, mien: r.domain, mauId: r.templateId, phienBanMau: r.templateVersion, mucKeHoachId: r.qualityPlanItemId,
      ngayGio: r.inspectedAt, nguoiKiemTraId: r.inspectorId, nguoiCungKiemTraIds: r.coInspectorUserIds, nguoiCungKiemTraTen: r.coInspectorNames, viTri: r.area,
      hangMucId: r.wbsNodeId, dongBoqKey: r.boqLineKey, khoiLuongKiemTra: r.checkedQty?.toString() ?? null, donViKhoiLuong: r.checkedQtyUnit, lyTrinh: r.chainage,
      thietBiDoIds: r.toolItemIds, moiTvgs: r.supervisorInvited, ghiChu: r.note, trangThai: r.status, guiLuc: r.submittedAt, khoaDongBo: r.syncKey,
      ketQuaChung: r.outcome, ketQuaChungGoiY: suggestOutcome(r.results.map((x) => x.result)),
      tyLeDatPhanVan: r.status === 'DA_GUI' ? r.passRate : passRateBasisPoints(r.results.map((x) => x.result)), congThucTyLeDat: PASS_RATE_FORMULA, soMuc: counts,
      canhBao: r.warnings, tonTaiTuMoId: r.ncrIssueId,
    };
  }

  private async view(r: InspectionRow, me: UserContext) {
    const tpl = await this.templateOr404(r.templateId);
    const items = new Map(tpl.items.map((i) => [i.id, i]));
    const issue = r.ncrIssueId ? await this.prisma.siteIssue.findUnique({ where: { id: r.ncrIssueId }, select: { id: true, number: true, status: true, dueDate: true } }) : null;
    const failed = r.results.filter((x) => x.result === 'KHONG_DAT');
    const notOk = r.status === 'DA_GUI' ? r.outcome === 'KHONG_DAT' : failed.length > 0;
    return {
      ...this.headerOut(r),
      tenMau: tpl.name, maMau: tpl.code,
      suaDuoc: r.status === 'NHAP' && r.createdById === me.userId,
      tonTaiTuMo: issue ? { id: issue.id, so: issue.number, trangThai: issue.status, hanSua: iso(issue.dueDate) } : null,
      // KHONG_DAT gợi ý mở NCR (không tự mở khi cấu hình tắt): điền sẵn hạng mục, dòng BOQ, vị trí, ảnh, nguồn.
      goiYMoNcr: notOk && !issue,
      ncrDienSan: notOk && !issue
        ? {
            nguon: 'KIEM_TRA_CHAT_LUONG', nguonId: r.id, nguonSo: r.number, hangMucId: r.wbsNodeId, dongBoqKey: r.boqLineKey, viTri: r.area,
            anhIds: failed.flatMap((x) => x.photoIds), moTa: failed.map((x) => `Mục ${x.sortOrder + 1}: ${items.get(x.itemId)?.content ?? ''}`).join('; '),
          }
        : null,
      ketQua: r.results.map((x) => {
        const item = items.get(x.itemId);
        return {
          id: x.id, mucId: x.itemId, thuTu: x.sortOrder, nhomCon: item?.subgroup ?? null, noiDung: item?.content ?? '', mucDo: item?.severity ?? null, batBuocAnh: item?.photoRequired ?? true,
          maPhapLy: item?.legalCode ?? null, ketQua: x.result, ghiChu: x.note, anhIds: x.photoIds, nguoiChiuTrachNhiem: x.responsibleName, doiTacChiuTrachNhiemId: x.responsiblePartnerId,
        };
      }),
    };
  }

  private async findBySyncKey(scoped: ScopedPrisma, me: UserContext, projectId: string, syncKey: string) {
    // Tra không qua lớp lọc để phát hiện khóa trùng của người khác, nhưng chỉ trả nội dung khi đúng người lập, đúng dự án, đúng miền.
    const existing = await this.prisma.fieldInspection.findUnique({ where: { syncKey }, select: { id: true, createdById: true, projectId: true, domain: true } });
    if (!existing) return null;
    if (existing.createdById !== me.userId || existing.projectId !== projectId || existing.domain !== 'CHAT_LUONG') throw new ConflictException('Khóa đồng bộ đã được dùng cho một phiếu kiểm tra khác.');
    return { ...(await this.view(await this.inspectionOr404(scoped, existing.id), me)), daCo: true };
  }

  private async ensureProject(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async inspectionOr404(scoped: ScopedPrisma, id: string): Promise<InspectionRow> {
    const r = zUuid.safeParse(id).success ? await scoped.fieldInspection.findUnique({ where: { id }, include: WITH_RESULTS }) : null;
    if (!r || r.domain !== 'CHAT_LUONG') throw new NotFoundException('Không tìm thấy phiếu kiểm tra chất lượng.');
    return r;
  }
}

/** Hạn sửa = ngày kiểm tra (giờ Việt Nam) + số ngày cấu hình (ngày lịch). */
export function dueDateFrom(inspectedAt: Date, days: number): Date {
  const vn = new Date(inspectedAt.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  return new Date(new Date(`${vn}T00:00:00.000Z`).getTime() + days * 86_400_000);
}
