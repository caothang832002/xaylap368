// M31-2 (docs/64 mục 3.3, 4.3; kiểm thử M31 số 4; PL-78, PL-06 — chỉ CANH_BAO, CHUA-DOI-CHIEU): thí nghiệm — API.
// - Mẫu thí nghiệm TN-0001 (theo dự án): lập khi lấy mẫu; hệ thống sinh một dòng kết quả cho mỗi tuổi của loại thí nghiệm, ngày dự kiến =
//   ngày lấy mẫu + tuổi (ngày lịch). Loại không có tuổi → một dòng "một lần".
// - Nhập giá trị và yêu cầu thiết kế (người nhập: >=, <=, TRONG_KHOANG) → máy gợi ý DAT/KHONG_DAT/KHONG_SO. Phần mềm KHÔNG áp công thức đánh
//   giá theo tiêu chuẩn (PL-78): ghi "công thức đánh giá theo tiêu chuẩn: chưa đối chiếu".
// - Kết luận (DAT, KHONG_DAT, CHO_DANH_GIA_THEM) chỉ người có CHAT_LUONG_KET_LUAN, bắt buộc tệp phiếu kết quả (Attachment "QualityTest" của mẫu).
// - Kết quả đã kết luận không sửa; sai thì đính chính = dòng mới thay thế có lý do, dòng cũ giữ và gạch (supersededAt).
// - KHONG_DAT: gợi ý mở NCR nguồn THI_NGHIEM (không tự mở); mẫu gắn hồ sơ vật liệu → MaterialDossier.testResult = KHONG_DAT (PL-06) và gợi ý
//   lập phiếu trả lại nhà cung cấp.
// - Nhắc THI_NGHIEM: src/quality/quality-reminders.ts.
// Mọi truy vấn dữ liệu dự án đi qua lớp lọc phạm vi (forUser).
import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { requireQualityRead, requireQualityReadSomewhere } from './quality-access.js';
import { ExternalAllowed } from '../access/external-access.js';
import { can, type UserContext } from '../access/user-context.js';
import { registerAttachable } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import type { QualityTest, QualityTestResult } from '../generated/prisma/client.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  machineSuggestion, numberOfQualityTest, REQUIREMENT_OPS, requirementProblem, resultSlots, STANDARD_FORMULA_NOTE, TEST_CONCLUSIONS, testStatusAfter,
} from './quality-inspection-calc.js';

export const QUALITY_TEST_FILE = 'QualityTest';

registerAttachable(QUALITY_TEST_FILE, ['CHAT_LUONG_LAP', 'CHAT_LUONG_KET_LUAN'], async (s, id) => (await s.qualityTest.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null);

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zNum = z.string().trim().regex(/^-?\d{1,15}(\.\d{1,4})?$/, 'Số phải có dạng 123 hoặc 123.4567 (tối đa 4 chữ số lẻ, dùng dấu chấm).');
const zQty = z.string().trim().regex(/^\d{1,15}(\.\d{1,4})?$/, 'Khối lượng phải có dạng 123 hoặc 123.4567 (tối đa 4 chữ số lẻ, dùng dấu chấm), không âm.');

const TestCreate = z.object({
  loaiThiNghiemId: zUuid,
  mucKeHoachId: zUuid.nullable().optional(),
  hangMucId: zUuid.nullable().optional(),
  soHieuMau: z.string().trim().min(1, 'Phải ghi số hiệu mẫu/tổ mẫu.').max(100),
  ngayLayMau: zDate,
  viTriLayMau: z.string().trim().min(1, 'Phải ghi vị trí lấy mẫu.').max(300),
  lyTrinh: zText(200),
  khoiLuongDaiDien: zQty.nullable().optional(),
  donViKhoiLuong: zText(30),
  hoSoVatLieuId: zUuid.nullable().optional(),
  meTron: zText(200),
  phongThiNghiemId: zUuid.nullable().optional(),
  phongThiNghiemHienTruong: z.boolean().optional(),
  nguoiLayMau: zText(200),
  nguoiLayMauId: zUuid.nullable().optional(),
  tvgsChungKien: z.boolean().optional(),
  tenTvgs: zText(200),
  ghiChu: zText(2000),
}).strict()
  .refine((v) => !(v.phongThiNghiemId && v.phongThiNghiemHienTruong), { message: 'Chọn phòng thí nghiệm thuê ngoài hoặc phòng thí nghiệm hiện trường của 368, không chọn cả hai.', path: ['phongThiNghiemId'] })
  .refine((v) => !v.tvgsChungKien || Boolean(v.tenTvgs), { message: 'Tư vấn giám sát chứng kiến thì ghi tên người chứng kiến.', path: ['tenTvgs'] });
const Requirement = {
  kieuSoSanh: z.enum(REQUIREMENT_OPS).nullable().optional(),
  yeuCauToiThieu: zNum.nullable().optional(),
  yeuCauToiDa: zNum.nullable().optional(),
};
const ResultEntry = z.object({
  giaTri: zNum.nullable().optional(),
  ngayCoKetQua: zDate.nullable().optional(),
  ...Requirement,
  soPhieuKetQua: zText(100),
}).strict();
const ConcludeInput = z.object({
  ketLuan: z.enum(TEST_CONCLUSIONS),
  tepId: zUuid.optional(),
  soPhieuKetQua: zText(100),
}).strict();
const CorrectInput = z.object({
  lyDo: z.string().trim().min(1, 'Đính chính phải ghi lý do.').max(2000),
  giaTri: zNum.nullable().optional(),
  ngayCoKetQua: zDate.nullable().optional(),
  ...Requirement,
  soPhieuKetQua: zText(100),
}).strict();
const CancelInput = z.object({ lyDo: z.string().trim().min(1, 'Hủy mẫu phải ghi lý do.').max(2000) }).strict();

type TestRow = QualityTest & { results: QualityTestResult[] };
const WITH_RESULTS = { results: { orderBy: [{ expectedDate: 'asc' as const }, { createdAt: 'asc' as const }] } };
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const dec = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? null : v.toString());
const TEST_KINDS = new Set(['THI_NGHIEM_VAT_LIEU', 'THI_NGHIEM_HIEN_TRUONG']);

@Controller()
export class QualityTestsController {
  constructor(private readonly prisma: PrismaService) {}

  // M31-3b: tư vấn giám sát xem khi dự án bật tuVanGiamSatXemChatLuong (lọc dòng ở external-access.ts).
  @ExternalAllowed('TU_VAN_GIAM_SAT')
  @Get('du-an/:projectId/chat-luong/thi-nghiem')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('trangThai') status?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requireQualityRead(me, projectId);
    const ok = ['DA_LAY_MAU', 'DA_GUI', 'CO_KET_QUA', 'HUY'] as const;
    const rows = await scoped.qualityTest.findMany({
      where: { projectId, ...(ok.includes(status as (typeof ok)[number]) ? { status: status as (typeof ok)[number] } : {}) },
      include: WITH_RESULTS, orderBy: { seq: 'desc' }, take: 1000,
    });
    return rows.map((r) => this.view(r, me));
  }

  // M31-3b: tư vấn giám sát xem khi dự án bật tuVanGiamSatXemChatLuong (lọc dòng ở external-access.ts).
  @ExternalAllowed('TU_VAN_GIAM_SAT')
  @Get('chat-luong/thi-nghiem/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requireQualityReadSomewhere(me);
    const scoped = this.prisma.forUser(me);
    const r = await this.testOr404(scoped, id);
    requireQualityRead(me, r.projectId);
    return this.view(r, me);
  }

  @Post('du-an/:projectId/chat-luong/thi-nghiem')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'CHAT_LUONG_LAP', projectId);
    const input = parseInput(TestCreate, body);
    const type = await this.prisma.qualityTestType.findUnique({ where: { id: input.loaiThiNghiemId } });
    if (!type || !type.active) throw new BadRequestException('Loại thí nghiệm không có hoặc đã ngừng dùng.');
    let wbsNodeId = input.hangMucId ?? null;
    if (input.mucKeHoachId) {
      const item = await scoped.qualityPlanItem.findUnique({ where: { id: input.mucKeHoachId } });
      if (!item || item.projectId !== projectId) throw new BadRequestException('Mục kế hoạch không thuộc dự án.');
      if (!TEST_KINDS.has(item.kind)) throw new BadRequestException('Mục kế hoạch không phải loại thí nghiệm.');
      if (item.testTypeId && item.testTypeId !== type.id) throw new BadRequestException('Loại thí nghiệm khác loại ghi ở mục kế hoạch.');
      wbsNodeId ??= item.wbsNodeId;
    }
    if (wbsNodeId) {
      const node = await scoped.wbsNode.findUnique({ where: { id: wbsNodeId }, select: { projectId: true } });
      if (!node || node.projectId !== projectId) throw new BadRequestException('Hạng mục không thuộc dự án.');
    }
    if (input.hoSoVatLieuId) {
      const d = await scoped.materialDossier.findUnique({ where: { id: input.hoSoVatLieuId }, select: { projectId: true } });
      if (!d || d.projectId !== projectId) throw new BadRequestException('Hồ sơ vật liệu không thuộc dự án.');
    }
    if (input.phongThiNghiemId) {
      const p = await this.prisma.partner.findUnique({ where: { id: input.phongThiNghiemId }, select: { roles: true } });
      if (!p) throw new BadRequestException('Phòng thí nghiệm không có trong danh mục đối tác.');
      if (!p.roles.includes('PHONG_THI_NGHIEM')) throw new BadRequestException('Đối tác chưa có vai trò phòng thí nghiệm (PHONG_THI_NGHIEM).');
    }
    if (input.nguoiLayMauId && !(await this.prisma.user.findUnique({ where: { id: input.nguoiLayMauId }, select: { id: true } }))) throw new BadRequestException('Người lấy mẫu không tồn tại.');
    const slots = resultSlots(input.ngayLayMau, type.agesDays);
    const row = await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
      const seq = ((await tx.qualityTest.aggregate({ where: { projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const r = await tx.qualityTest.create({
        data: {
          projectId, seq, number: numberOfQualityTest(seq), wbsNodeId, planItemId: input.mucKeHoachId ?? null, testTypeId: type.id, sampleCode: input.soHieuMau,
          sampledOn: input.ngayLayMau, sampleLocation: input.viTriLayMau, chainage: input.lyTrinh || null, representativeQty: input.khoiLuongDaiDien ?? null,
          representativeUnit: input.donViKhoiLuong || null, materialDossierId: input.hoSoVatLieuId ?? null, mixRef: input.meTron || null,
          labPartnerId: input.phongThiNghiemId ?? null, labInternal: input.phongThiNghiemHienTruong ?? false, samplerName: input.nguoiLayMau || null,
          samplerUserId: input.nguoiLayMauId ?? null, supervisorWitnessed: input.tvgsChungKien ?? false, supervisorWitnessName: input.tvgsChungKien ? (input.tenTvgs ?? null) : null,
          note: input.ghiChu || null, createdById: me.userId,
          results: { create: slots.map((s) => ({ projectId, ageDays: s.ageDays, expectedDate: s.expectedDate })) },
        },
        include: WITH_RESULTS,
      });
      await writeAudit(tx, { entityType: 'QualityTest', entityId: r.id, action: 'TAO', projectId, userId: me.userId, after: r });
      return r;
    });
    return this.view(row, me);
  }

  /** Đã gửi mẫu đến phòng thí nghiệm. */
  @Post('chat-luong/thi-nghiem/:id/gui')
  async send(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.testOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_LAP', before.projectId);
    if (before.status !== 'DA_LAY_MAU') throw new ConflictException('Chỉ mẫu vừa lấy mới chuyển sang đã gửi.');
    await scoped.$transaction(async (tx) => {
      await tx.qualityTest.update({ where: { id }, data: { status: 'DA_GUI' } });
      await writeAudit(tx, { entityType: 'QualityTest', entityId: id, action: 'GUI_MAU', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'DA_GUI' } });
    });
    return this.view(await this.testOr404(scoped, id), me);
  }

  @Post('chat-luong/thi-nghiem/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.testOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_LAP', before.projectId);
    const input = parseInput(CancelInput, body);
    if (before.status === 'HUY') throw new ConflictException('Mẫu đã hủy.');
    if (before.results.some((r) => r.conclusion)) throw new ConflictException('Mẫu đã có kết luận, không hủy được; sai thì đính chính kết quả.');
    await scoped.$transaction(async (tx) => {
      await tx.qualityTest.update({ where: { id }, data: { status: 'HUY', cancelReason: input.lyDo } });
      await writeAudit(tx, { entityType: 'QualityTest', entityId: id, action: 'HUY', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'HUY', lyDo: input.lyDo } });
    });
    return this.view(await this.testOr404(scoped, id), me);
  }

  /** Nhập giá trị, ngày có kết quả, yêu cầu thiết kế của một dòng chưa kết luận. */
  @Put('chat-luong/thi-nghiem-ket-qua/:id')
  async enter(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const { row, test } = await this.resultOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_LAP', test.projectId);
    if (test.status === 'HUY') throw new ConflictException('Mẫu đã hủy.');
    if (row.supersededAt) throw new ConflictException('Dòng kết quả này đã được đính chính bằng dòng mới.');
    if (row.conclusion) throw new ConflictException('Kết quả đã kết luận không sửa được; sai thì đính chính.');
    const input = parseInput(ResultEntry, body);
    const data = this.entryData(input, row);
    const problem = requirementProblem(data.requirementOp, data.requirementMin, data.requirementMax);
    if (problem) throw new BadRequestException(problem);
    if (data.resultDate && data.resultDate < test.sampledOn) throw new BadRequestException('Ngày có kết quả không được trước ngày lấy mẫu.');
    await scoped.$transaction(async (tx) => {
      const after = await tx.qualityTestResult.update({ where: { id }, data: { ...data, enteredById: me.userId } });
      await writeAudit(tx, { entityType: 'QualityTest', entityId: test.id, action: 'NHAP_KET_QUA', projectId: test.projectId, userId: me.userId, before: row, after });
    });
    return this.view(await this.testOr404(scoped, test.id), me);
  }

  /** Kết luận (người có CHAT_LUONG_KET_LUAN): bắt buộc có giá trị và tệp phiếu kết quả của mẫu. */
  @Post('chat-luong/thi-nghiem-ket-qua/:id/ket-luan')
  async conclude(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const { row, test } = await this.resultOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_KET_LUAN', test.projectId);
    if (test.status === 'HUY') throw new ConflictException('Mẫu đã hủy.');
    if (row.supersededAt) throw new ConflictException('Dòng kết quả này đã được đính chính bằng dòng mới.');
    if (row.conclusion) throw new ConflictException('Kết quả đã kết luận; sai thì đính chính.');
    const input = parseInput(ConcludeInput, body);
    if (row.value === null) throw new BadRequestException('Chưa nhập giá trị kết quả thí nghiệm.');
    if (!input.tepId) throw new BadRequestException('Kết luận phải có tệp phiếu kết quả của phòng thí nghiệm (đính vào mẫu thí nghiệm trước).');
    const file = await scoped.attachment.findUnique({ where: { id: input.tepId }, select: { entityType: true, entityId: true } });
    if (!file || file.entityType !== QUALITY_TEST_FILE || file.entityId !== test.id) throw new BadRequestException('Tệp phiếu kết quả không thuộc mẫu thí nghiệm này.');
    const suggestion = machineSuggestion(dec(row.value), row.requirementOp, dec(row.requirementMin), dec(row.requirementMax));
    const at = new Date();
    await scoped.$transaction(async (tx) => {
      const n = await tx.qualityTestResult.updateMany({
        where: { id, conclusion: null, supersededAt: null },
        data: {
          conclusion: input.ketLuan, suggestionAtConclusion: suggestion, attachmentId: input.tepId, concludedById: me.userId, concludedAt: at,
          ...(input.soPhieuKetQua !== undefined ? { labReportNo: input.soPhieuKetQua || null } : {}), resultDate: row.resultDate ?? new Date(`${iso(at)}T00:00:00.000Z`),
        },
      });
      if (n.count === 0) throw new ConflictException('Kết quả vừa được người khác kết luận, hãy tải lại.');
      const rows = await tx.qualityTestResult.findMany({ where: { testId: test.id }, select: { conclusion: true, supersededAt: true } });
      const status = testStatusAfter(test.status, rows);
      if (status !== test.status) await tx.qualityTest.update({ where: { id: test.id }, data: { status: status as QualityTest['status'] } });
      // PL-06: thí nghiệm vật liệu đầu vào không đạt → hồ sơ vật liệu nhận KHONG_DAT.
      if (input.ketLuan === 'KHONG_DAT' && test.materialDossierId) await tx.materialDossier.update({ where: { id: test.materialDossierId }, data: { testResult: 'KHONG_DAT' } });
      await writeAudit(tx, { entityType: 'QualityTest', entityId: test.id, action: 'KET_LUAN', projectId: test.projectId, userId: me.userId, before: { dongId: id, ketLuan: null }, after: { dongId: id, ketLuan: input.ketLuan, goiYCuaMay: suggestion, tepId: input.tepId } });
    });
    return this.view(await this.testOr404(scoped, test.id), me);
  }

  /** Đính chính kết quả đã kết luận: dòng mới thay thế (chưa kết luận) có lý do; dòng cũ giữ và gạch. */
  @Post('chat-luong/thi-nghiem-ket-qua/:id/dinh-chinh')
  async correct(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const { row, test } = await this.resultOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_KET_LUAN', test.projectId);
    if (test.status === 'HUY') throw new ConflictException('Mẫu đã hủy.');
    if (!row.conclusion) throw new ConflictException('Kết quả chưa kết luận thì sửa trực tiếp, không cần đính chính.');
    if (row.supersededAt) throw new ConflictException('Dòng kết quả này đã được đính chính.');
    const input = parseInput(CorrectInput, body);
    const data = this.entryData(input, row);
    const problem = requirementProblem(data.requirementOp, data.requirementMin, data.requirementMax);
    if (problem) throw new BadRequestException(problem);
    try {
      await scoped.$transaction(async (tx) => {
        const n = await tx.qualityTestResult.updateMany({ where: { id, supersededAt: null }, data: { supersededAt: new Date() } });
        if (n.count === 0) throw new ConflictException('Dòng kết quả này vừa được đính chính.');
        const fresh = await tx.qualityTestResult.create({
          data: {
            projectId: test.projectId, testId: test.id, ageDays: row.ageDays, expectedDate: row.expectedDate, ...data, labReportNo: input.soPhieuKetQua !== undefined ? (input.soPhieuKetQua || null) : row.labReportNo,
            supersedesId: row.id, correctionReason: input.lyDo, enteredById: me.userId,
          },
        });
        const rows = await tx.qualityTestResult.findMany({ where: { testId: test.id }, select: { conclusion: true, supersededAt: true } });
        const status = testStatusAfter(test.status, rows);
        if (status !== test.status) await tx.qualityTest.update({ where: { id: test.id }, data: { status: status as QualityTest['status'] } });
        await writeAudit(tx, { entityType: 'QualityTest', entityId: test.id, action: 'DINH_CHINH', projectId: test.projectId, userId: me.userId, before: row, after: fresh });
      });
    } catch (error) {
      if (error instanceof Error && /Unique constraint/i.test(error.message)) throw new ConflictException('Dòng kết quả này vừa được đính chính.');
      throw error;
    }
    return this.view(await this.testOr404(scoped, test.id), me);
  }

  // ---------------------------------------------------------------- Phần trong

  private entryData(input: z.infer<typeof ResultEntry>, row: QualityTestResult) {
    const op = input.kieuSoSanh !== undefined ? input.kieuSoSanh : row.requirementOp;
    const min = input.yeuCauToiThieu !== undefined ? input.yeuCauToiThieu : dec(row.requirementMin);
    const max = input.yeuCauToiDa !== undefined ? input.yeuCauToiDa : dec(row.requirementMax);
    return {
      value: input.giaTri !== undefined ? input.giaTri : dec(row.value),
      resultDate: input.ngayCoKetQua !== undefined ? input.ngayCoKetQua : row.resultDate,
      requirementOp: op ?? null,
      // Giữ đúng số theo kiểu so sánh: ">=" chỉ cận dưới, "<=" chỉ cận trên.
      requirementMin: op === '<=' ? null : (min ?? null),
      requirementMax: op === '>=' ? null : (max ?? null),
      ...(input.soPhieuKetQua !== undefined ? { labReportNo: input.soPhieuKetQua || null } : {}),
    };
  }

  private view(t: TestRow, me: UserContext) {
    const live = t.results.filter((r) => !r.supersededAt);
    const failed = live.some((r) => r.conclusion === 'KHONG_DAT');
    return {
      id: t.id, duAnId: t.projectId, so: t.number, hangMucId: t.wbsNodeId, mucKeHoachId: t.planItemId, loaiThiNghiemId: t.testTypeId, soHieuMau: t.sampleCode,
      ngayLayMau: iso(t.sampledOn), viTriLayMau: t.sampleLocation, lyTrinh: t.chainage, khoiLuongDaiDien: dec(t.representativeQty), donViKhoiLuong: t.representativeUnit,
      hoSoVatLieuId: t.materialDossierId, meTron: t.mixRef, phongThiNghiemId: t.labPartnerId, phongThiNghiemHienTruong: t.labInternal, nguoiLayMau: t.samplerName,
      nguoiLayMauId: t.samplerUserId, tvgsChungKien: t.supervisorWitnessed, tenTvgs: t.supervisorWitnessName, trangThai: t.status, ghiChu: t.note, lyDoHuy: t.cancelReason,
      nguoiLapId: t.createdById, lapLuc: t.createdAt,
      ghiChuCongThuc: STANDARD_FORMULA_NOTE,
      duocKetLuan: can(me, 'CHAT_LUONG_KET_LUAN', t.projectId),
      goiYMoNcr: failed,
      ncrDienSan: failed ? { nguon: 'THI_NGHIEM', nguonId: t.id, nguonSo: t.number, hangMucId: t.wbsNodeId, viTri: t.sampleLocation } : null,
      goiYTraHang: failed && Boolean(t.materialDossierId),
      ketQua: t.results.map((r) => ({
        id: r.id, tuoiNgay: r.ageDays, motLan: r.ageDays === null, ngayDuKien: iso(r.expectedDate), ngayCoKetQua: iso(r.resultDate), giaTri: dec(r.value),
        kieuSoSanh: r.requirementOp, yeuCauToiThieu: dec(r.requirementMin), yeuCauToiDa: dec(r.requirementMax),
        goiYCuaMay: r.suggestionAtConclusion ?? machineSuggestion(dec(r.value), r.requirementOp, dec(r.requirementMin), dec(r.requirementMax)),
        ketLuan: r.conclusion, soPhieuKetQua: r.labReportNo, tepId: r.attachmentId, nguoiKetLuanId: r.concludedById, ketLuanLuc: r.concludedAt,
        thayChoId: r.supersedesId, daBiDinhChinh: Boolean(r.supersededAt), dinhChinhLuc: r.supersededAt, lyDoDinhChinh: r.correctionReason,
        suaDuoc: !r.conclusion && !r.supersededAt && t.status !== 'HUY',
      })),
    };
  }

  private async resultOr404(scoped: ScopedPrisma, id: string): Promise<{ row: QualityTestResult; test: QualityTest }> {
    const row = zUuid.safeParse(id).success ? await scoped.qualityTestResult.findUnique({ where: { id }, include: { test: true } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy dòng kết quả thí nghiệm.');
    const { test, ...rest } = row;
    return { row: rest, test };
  }

  private async ensureProject(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async testOr404(scoped: ScopedPrisma, id: string): Promise<TestRow> {
    const r = zUuid.safeParse(id).success ? await scoped.qualityTest.findUnique({ where: { id }, include: WITH_RESULTS }) : null;
    if (!r) throw new NotFoundException('Không tìm thấy mẫu thí nghiệm.');
    return r;
  }
}
