// M3-1 (docs/42 mục 2, 3; PL-15 chưa đối chiếu bản gốc): nghiệm thu — yêu cầu nghiệm thu, biên bản (lập và sửa khi còn
// nháp), dòng khối lượng theo dòng BOQ, kéo khối lượng từ nhật ký đã xác nhận chưa nghiệm thu, cảnh báo lũy kế.
// Luồng ký, vai trò ký bắt buộc, nghiệm thu lại, phiên bản biên bản đã ký: việc M3-2. Màn hình: việc M3-3.
// Mọi truy vấn đi qua lớp lọc phạm vi dự án dùng chung. Biên bản và gợi ý KHÔNG chứa đơn giá.
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { today } from '../contracts/versioning.js';
import { confirmedQuantities, contractQuantities } from '../diary/diary-queries.js';
import type { LineQuantity } from '../diary/diary-progress.js';
import { AcceptanceConclusion, AcceptanceStatus, AcceptanceType } from '../generated/prisma/enums.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { checkAcceptanceLines, countsAsAccepted, isInProgress, suggestionRows } from './acceptance-calc.js';

const zText = z.string().trim().min(1);
const zOptionalText = z.string().trim().nullable().optional();
const zType = z.enum(Object.values(AcceptanceType) as [AcceptanceType, ...AcceptanceType[]]);

/** Khối lượng nghiệm thu: chuỗi thập phân (không nhận số thực), lớn hơn 0, 4 chữ số lẻ như BOQ. */
const zPositiveQuantity = z.string().transform((value, ctx) => {
  const scaled = parseQuantity(value);
  if (scaled === null || scaled <= 0n) {
    ctx.addIssue({ code: 'custom', message: 'Khối lượng nghiệm thu phải là số lớn hơn 0, gửi dạng chuỗi (ví dụ "12.5").' });
    return z.NEVER;
  }
  return formatQuantity(scaled);
});

const RequestInput = z.object({
  hopDongId: zUuid,
  loai: zType,
  hangMucId: zUuid.nullable().optional(),
  viTri: zOptionalText,
  ngayDeNghi: zDate,
  ngayHen: zDate.nullable().optional(),
  ghiChu: zOptionalText,
});
const CancelInput = z.object({ lyDo: z.string().trim().min(1, 'Cần ghi lý do hủy yêu cầu.') });

const recordFields = {
  yeuCauId: zUuid.nullable().optional(),
  loai: zType,
  so: zText,
  ngay: zDate,
  hangMucId: zUuid.nullable().optional(),
  viTri: zOptionalText,
  canCu: z
    .object({ banVe: zOptionalText, tieuChuan: zOptionalText, thiNghiem: zOptionalText, chungChiVatLieu: zOptionalText, nhatKyIds: z.array(zUuid).max(200).default([]) })
    .default({ nhatKyIds: [] }),
  ketLuan: z.enum(Object.values(AcceptanceConclusion) as [AcceptanceConclusion, ...AcceptanceConclusion[]]).nullable().optional(),
  tonTai: zOptionalText,
  hanSuaTonTai: zDate.nullable().optional(),
  dong: z.array(z.object({ dongBoqKey: zUuid, khoiLuong: zPositiveQuantity, ghiChu: zOptionalText })).max(1000).default([]),
};
const CreateRecordInput = z.object({ hopDongId: zUuid, ...recordFields });
const UpdateRecordInput = z.object(recordFields);
type RecordContent = z.infer<typeof UpdateRecordInput>;

const RECORD_DETAIL = { lines: { orderBy: { sortOrder: 'asc' } } } as const;
const scaled = (quantity: { toFixed(digits: number): string }) => parseQuantity(quantity.toFixed(4)) ?? 0n;

/** Hôm nay theo giờ Việt Nam (UTC+7), dạng ngày 00:00 UTC để so với cột DATE. */
function todayVietnam(): Date {
  return new Date(`${new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

/** Khối lượng theo dòng BOQ của các biên bản của hợp đồng thỏa điều kiện `pick`, đến hết ngày `at`. */
async function recordQuantities(
  scoped: ScopedPrisma,
  contractId: string,
  at: Date | null,
  pick: (record: { status: AcceptanceStatus; conclusion: AcceptanceConclusion | null; type: AcceptanceType }) => boolean,
  excludeRecordId?: string,
): Promise<LineQuantity[]> {
  const records = await scoped.acceptanceRecord.findMany({
    where: { contractId, ...(at ? { date: { lte: at } } : {}), ...(excludeRecordId ? { id: { not: excludeRecordId } } : {}) },
    select: { status: true, conclusion: true, type: true, lines: { select: { boqLineKey: true, quantity: true } } },
  });
  return records.filter(pick).flatMap((r) => r.lines.map((l) => ({ lineKey: l.boqLineKey, quantity: scaled(l.quantity) })));
}

@Controller()
export class AcceptanceController {
  constructor(private readonly prisma: PrismaService) {}

  // ------------------------------------------------------------ Yêu cầu nghiệm thu

  @Get('du-an/:projectId/nghiem-thu/yeu-cau')
  async listRequests(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    const rows = await scoped.acceptanceRequest.findMany({ where: { projectId }, include: { records: { select: { id: true, number: true, status: true, conclusion: true } } }, orderBy: [{ requestedDate: 'desc' }, { createdAt: 'desc' }] });
    return rows.map((r) => ({ ...r, trangThai: r.cancelledAt ? 'HUY' : r.records.length ? 'DA_LAP_BIEN_BAN' : 'CHO_NGHIEM_THU' }));
  }

  @Post('du-an/:projectId/nghiem-thu/yeu-cau')
  async createRequest(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'NGHIEM_THU_LAP', projectId);
    const input = parseInput(RequestInput, body);
    await this.assertContract(scoped, projectId, input.hopDongId);
    await this.assertWbs(scoped, projectId, input.hangMucId);
    if (!input.hangMucId && !input.viTri) throw new BadRequestException('Cần chỉ rõ đối tượng nghiệm thu: hạng mục hoặc vị trí.');
    if (input.ngayHen && input.ngayHen < input.ngayDeNghi) throw new BadRequestException('Ngày hẹn nghiệm thu không được trước ngày đề nghị.');
    return scoped.$transaction(async (tx) => {
      const request = await tx.acceptanceRequest.create({
        data: {
          projectId, contractId: input.hopDongId, type: input.loai, wbsNodeId: input.hangMucId ?? null, location: input.viTri || null,
          requestedDate: input.ngayDeNghi, appointmentDate: input.ngayHen ?? null, requestedById: me.userId, note: input.ghiChu || null,
        },
      });
      await writeAudit(tx, { entityType: 'AcceptanceRequest', entityId: request.id, action: 'TAO', projectId, userId: me.userId, after: request });
      return request;
    });
  }

  /** Hủy yêu cầu chưa lập biên bản (chỉ người đề nghị). Không xóa, để còn vết. */
  @Post('nghiem-thu/yeu-cau/:id/huy')
  async cancelRequest(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const request = zUuid.safeParse(id).success ? await scoped.acceptanceRequest.findUnique({ where: { id }, include: { records: { select: { id: true } } } }) : null;
    if (!request) throw new NotFoundException('Không tìm thấy yêu cầu nghiệm thu.');
    requirePermission(me, 'NGHIEM_THU_LAP', request.projectId);
    if (request.requestedById !== me.userId) throw new ForbiddenException('Chỉ người đề nghị được hủy yêu cầu nghiệm thu của mình.');
    if (request.cancelledAt) throw new ConflictException('Yêu cầu này đã hủy.');
    if (request.records.length) throw new ConflictException('Yêu cầu đã có biên bản nghiệm thu nên không hủy được.');
    const input = parseInput(CancelInput, body);
    return scoped.$transaction(async (tx) => {
      const after = await tx.acceptanceRequest.update({ where: { id }, data: { cancelledAt: new Date(), cancelReason: input.lyDo } });
      await writeAudit(tx, { entityType: 'AcceptanceRequest', entityId: id, action: 'HUY', projectId: request.projectId, userId: me.userId, after: { lyDo: input.lyDo } });
      return after;
    });
  }

  // ------------------------------------------------------------ Kéo khối lượng từ nhật ký

  /**
   * Gợi ý khối lượng nghiệm thu theo dòng BOQ: lũy kế nhật ký ĐÃ XÁC NHẬN trừ phần đã nghiệm thu (biên bản đã ký, đạt)
   * và phần đang nằm trong biên bản nháp, chờ ký. Không có đơn giá.
   */
  @Get('hop-dong/:id/nghiem-thu/goi-y')
  async suggestions(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('denNgay') until?: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    const at = until ? parseInput(zDate, until) : today();
    const quantities = await contractQuantities(scoped, contract.id, at);
    const rows = suggestionRows(
      quantities.lines,
      await confirmedQuantities(scoped, contract.id, at),
      await recordQuantities(scoped, contract.id, at, countsAsAccepted),
      await recordQuantities(scoped, contract.id, null, isInProgress),
    );
    const info = new Map(quantities.lines.map((l) => [l.lineKey, l]));
    return {
      denNgay: at,
      phienBan: quantities.version ? { id: quantities.version.id, seq: quantities.version.seq, number: quantities.version.number } : null,
      dong: rows.map((r) => ({
        lineKey: r.lineKey,
        maHieu: info.get(r.lineKey)?.code ?? null,
        noiDung: info.get(r.lineKey)?.description ?? '',
        donVi: info.get(r.lineKey)?.unit ?? null,
        khoiLuongHopDong: formatQuantity(r.contractQuantity),
        luyKeNhatKy: formatQuantity(r.diaryCumulative),
        luyKeNghiemThu: formatQuantity(r.accepted),
        dangNghiemThu: formatQuantity(r.inProgress),
        goiY: formatQuantity(r.suggested),
      })),
    };
  }

  // ------------------------------------------------------------ Biên bản nghiệm thu

  @Get('du-an/:projectId/nghiem-thu/bien-ban')
  async listRecords(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('hopDongId') contractId?: string, @Query('trangThai') status?: string, @Query('loai') type?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    const statusFilter = status && (Object.values(AcceptanceStatus) as string[]).includes(status) ? (status as AcceptanceStatus) : null;
    const typeFilter = type && (Object.values(AcceptanceType) as string[]).includes(type) ? (type as AcceptanceType) : null;
    const rows = await scoped.acceptanceRecord.findMany({
      where: { projectId, ...(contractId && zUuid.safeParse(contractId).success ? { contractId } : {}), ...(statusFilter ? { status: statusFilter } : {}), ...(typeFilter ? { type: typeFilter } : {}) },
      include: { _count: { select: { lines: true } } },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(({ _count, ...r }) => ({ ...r, soDong: _count.lines }));
  }

  @Post('du-an/:projectId/nghiem-thu/bien-ban')
  async createRecord(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'NGHIEM_THU_LAP', projectId);
    const input = parseInput(CreateRecordInput, body);
    await this.assertContract(scoped, projectId, input.hopDongId);
    await this.assertContent(scoped, projectId, input.hopDongId, input, null);
    const record = await scoped.$transaction(async (tx) => {
      const created = await tx.acceptanceRecord.create({
        data: { projectId, contractId: input.hopDongId, authorId: me.userId, ...this.headerData(input), lines: this.linesData(projectId, input) },
        include: RECORD_DETAIL,
      });
      await writeAudit(tx, { entityType: 'AcceptanceRecord', entityId: created.id, action: 'TAO', projectId, userId: me.userId, after: created });
      return created;
    });
    return this.recordView(scoped, record);
  }

  @Get('nghiem-thu/bien-ban/:id')
  async getRecord(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    return this.recordView(scoped, await this.recordOr404(scoped, id));
  }

  /** Sửa biên bản khi còn NHAP (chỉ người lập). Thay toàn bộ nội dung. Biên bản đã trình ký, đã ký không sửa đè (M3-2). */
  @Put('nghiem-thu/bien-ban/:id')
  async updateRecord(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.ownDraft(scoped, me, id);
    const input = parseInput(UpdateRecordInput, body);
    await this.assertContent(scoped, before.projectId, before.contractId, input, id);
    const record = await scoped.$transaction(async (tx) => {
      await tx.acceptanceLine.deleteMany({ where: { recordId: id } });
      const after = await tx.acceptanceRecord.update({ where: { id }, data: { ...this.headerData(input), lines: this.linesData(before.projectId, input) }, include: RECORD_DETAIL });
      await writeAudit(tx, { entityType: 'AcceptanceRecord', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after });
      return after;
    });
    return this.recordView(scoped, record);
  }

  @Delete('nghiem-thu/bien-ban/:id')
  async removeRecord(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.ownDraft(scoped, me, id);
    return scoped.$transaction(async (tx) => {
      await tx.acceptanceRecord.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'AcceptanceRecord', entityId: id, action: 'XOA_NHAP', projectId: before.projectId, userId: me.userId, before });
      return { daXoa: true };
    });
  }

  // ------------------------------------------------------------ Hàm dùng chung

  private async ensureProject(scoped: ScopedPrisma, projectId: string): Promise<void> {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async assertContract(scoped: ScopedPrisma, projectId: string, contractId: string): Promise<void> {
    const contract = await scoped.contract.findUnique({ where: { id: contractId }, select: { projectId: true } });
    if (!contract || contract.projectId !== projectId) throw new BadRequestException('Hợp đồng không thuộc dự án này.');
  }

  private async assertWbs(scoped: ScopedPrisma, projectId: string, wbsNodeId: string | null | undefined): Promise<void> {
    if (!wbsNodeId) return;
    const node = await scoped.wbsNode.findUnique({ where: { id: wbsNodeId }, select: { projectId: true } });
    if (!node || node.projectId !== projectId) throw new BadRequestException('Hạng mục không thuộc dự án này.');
  }

  private async recordOr404(scoped: ScopedPrisma, id: string) {
    const record = zUuid.safeParse(id).success ? await scoped.acceptanceRecord.findUnique({ where: { id }, include: RECORD_DETAIL }) : null;
    if (!record) throw new NotFoundException('Không tìm thấy biên bản nghiệm thu.');
    return record;
  }

  private async ownDraft(scoped: ScopedPrisma, me: UserContext, id: string) {
    const record = await this.recordOr404(scoped, id);
    requirePermission(me, 'NGHIEM_THU_LAP', record.projectId);
    if (record.authorId !== me.userId) throw new ForbiddenException('Chỉ người lập được sửa biên bản nghiệm thu của mình.');
    if (record.status !== 'NHAP') throw new ConflictException('Biên bản không còn ở trạng thái nháp nên không sửa đè được.');
    return record;
  }

  /** Kiểm tra các tham chiếu và ràng buộc nội dung của biên bản. */
  private async assertContent(scoped: ScopedPrisma, projectId: string, contractId: string, input: RecordContent, recordId: string | null): Promise<void> {
    if (input.ngay > todayVietnam()) throw new BadRequestException('Không lập biên bản nghiệm thu cho ngày chưa đến.');
    await this.assertWbs(scoped, projectId, input.hangMucId);
    const sameNumber = await scoped.acceptanceRecord.findFirst({ where: { contractId, number: input.so, ...(recordId ? { id: { not: recordId } } : {}) }, select: { id: true } });
    if (sameNumber) throw new ConflictException({ message: `Hợp đồng này đã có biên bản nghiệm thu số "${input.so}".`, bienBanDaCoId: sameNumber.id });
    if (input.yeuCauId) {
      const request = await scoped.acceptanceRequest.findUnique({ where: { id: input.yeuCauId }, select: { projectId: true, contractId: true, cancelledAt: true } });
      if (!request || request.projectId !== projectId || request.contractId !== contractId) throw new BadRequestException('Yêu cầu nghiệm thu không thuộc hợp đồng của biên bản.');
      if (request.cancelledAt) throw new BadRequestException('Yêu cầu nghiệm thu đã hủy.');
    }
    const lineKeys = input.dong.map((l) => l.dongBoqKey);
    if (new Set(lineKeys).size !== lineKeys.length) throw new BadRequestException('Mỗi dòng BOQ chỉ ghi một lần trong một biên bản.');
    if (lineKeys.length) {
      const found = await scoped.boqLine.findMany({ where: { contractId, lineKey: { in: lineKeys } }, select: { lineKey: true }, distinct: ['lineKey'] });
      if (found.length !== lineKeys.length) throw new BadRequestException('Có dòng BOQ không thuộc hợp đồng của biên bản.');
    }
    const diaryIds = [...new Set(input.canCu.nhatKyIds)];
    if (diaryIds.length) {
      const found = await scoped.siteDiary.count({ where: { id: { in: diaryIds }, projectId, contractId, status: 'DA_XAC_NHAN' } });
      if (found !== diaryIds.length) throw new BadRequestException('Nhật ký làm căn cứ phải là nhật ký đã xác nhận của hợp đồng này.');
    }
    if (input.hanSuaTonTai && !input.tonTai) throw new BadRequestException('Có hạn sửa tồn tại thì cần ghi tồn tại cần sửa.');
  }

  private headerData(input: RecordContent) {
    return {
      requestId: input.yeuCauId ?? null,
      type: input.loai,
      number: input.so,
      date: input.ngay,
      wbsNodeId: input.hangMucId ?? null,
      location: input.viTri || null,
      basisDrawings: input.canCu.banVe || null,
      basisStandards: input.canCu.tieuChuan || null,
      basisTests: input.canCu.thiNghiem || null,
      basisMaterialCerts: input.canCu.chungChiVatLieu || null,
      diaryIds: [...new Set(input.canCu.nhatKyIds)],
      conclusion: input.ketLuan ?? null,
      defects: input.tonTai || null,
      defectsDueDate: input.hanSuaTonTai ?? null,
    };
  }

  private linesData(projectId: string, input: RecordContent) {
    return { create: input.dong.map((l, i) => ({ projectId, boqLineKey: l.dongBoqKey, quantity: l.khoiLuong, note: l.ghiChu || null, sortOrder: i })) };
  }

  /**
   * Biên bản kèm thông tin dòng BOQ (mã, nội dung, đơn vị — không có đơn giá) và cảnh báo lũy kế (không chặn):
   * vượt lũy kế nhật ký đã xác nhận; vượt khối lượng hợp đồng thì đánh dấu "chờ phát sinh".
   */
  private async recordView(scoped: ScopedPrisma, record: Awaited<ReturnType<AcceptanceController['recordOr404']>>) {
    const quantities = await contractQuantities(scoped, record.contractId, record.date);
    const mine = record.lines.map((l) => ({ lineKey: l.boqLineKey, quantity: scaled(l.quantity) }));
    const checks = checkAcceptanceLines(
      quantities.lines,
      await confirmedQuantities(scoped, record.contractId, record.date),
      await recordQuantities(scoped, record.contractId, record.date, countsAsAccepted, record.id),
      mine,
    );
    const checkOf = new Map(checks.map((c) => [c.lineKey, c]));
    const info = new Map(quantities.lines.map((l) => [l.lineKey, l]));
    return {
      ...record,
      lines: record.lines.map((l) => ({
        ...l,
        maHieu: info.get(l.boqLineKey)?.code ?? null,
        noiDung: info.get(l.boqLineKey)?.description ?? null,
        donVi: info.get(l.boqLineKey)?.unit ?? null,
        khoiLuongHopDong: info.has(l.boqLineKey) ? formatQuantity(info.get(l.boqLineKey)!.quantity) : null,
        luyKeNghiemThu: formatQuantity(checkOf.get(l.boqLineKey)?.cumulative ?? 0n),
        vuotNhatKy: checkOf.get(l.boqLineKey)?.overDiary ?? false,
        choPhatSinh: checkOf.get(l.boqLineKey)?.pendingVariation ?? false,
      })),
      // Biên bản được tính vào lũy kế nghiệm thu khi đã ký và đạt (khối lượng không đạt không tính).
      tinhVaoLuyKe: countsAsAccepted(record),
      canhBao: checks.flatMap((c) => c.warnings),
    };
  }
}
