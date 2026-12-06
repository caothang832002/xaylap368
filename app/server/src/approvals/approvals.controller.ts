// M14 (docs/51 mục M14.4–M14.6; IAM-02, IAM-03): API chung của luồng duyệt — hộp "Chờ tôi duyệt", truy vết phiên duyệt của một chứng
// từ, và trình / quyết định / rút lại tờ trình loại KHAC. Các loại chứng từ có trang riêng (đơn mua, kỳ thanh toán, thay đổi hợp đồng…)
// trình và duyệt ở trang chứng từ gốc (phân hệ gọi bộ chung — việc M14-2), không qua API chung, để trạng thái chứng từ luôn khớp.
import { unitFilterProjects } from '../access/region-scope.js';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zMoney, zUuid } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DOC_TYPE_DEFS, DOC_TYPES, isDocType, type DocType } from './approval-doc-types.js';
import { cancelApproval, canSeeAmount, decideApproval, pendingFor, requestView, submitApproval, type ApprovalRequestRow } from './approval-service.js';
import { CHECKLIST_LINKS, type ChecklistLink } from './approval-calc.js';
import { checklistData } from './checklist-data.js';
import { BRANCH_DECISION_FIELDS, branchDecisionOf } from './module-link.js';

/** Loại chứng từ trình, duyệt được qua API chung (không có trang chứng từ riêng). */
export const GENERIC_DOC_TYPES: readonly DocType[] = ['KHAC'];

const SubmitInput = z
  .object({
    loai: z.literal('KHAC'),
    /** Số, mã tờ trình do người trình đặt (duy nhất trong loại KHAC). */
    chungTuId: z.string().trim().min(1).max(100),
    tieuDe: z.string().trim().min(1, 'Phải ghi tiêu đề tờ trình.').max(500),
    duAnId: zUuid,
    hopDongId: zUuid.nullable().optional(),
    soTien: zMoney.nullable().optional(),
    soNgay: z.number().int().min(0).nullable().optional(),
  })
  .strict();
const DecideInput = z
  .object({
    quyetDinh: z.enum(['DUYET', 'TRA_LAI']),
    yKien: z.string().trim().max(2000).nullable().optional(),
    thayCho: zUuid.nullable().optional(),
    ...BRANCH_DECISION_FIELDS,
  })
  .strict();
const CancelInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(2000) }).strict();

@Controller()
export class ApprovalsController {
  constructor(private readonly prisma: PrismaService) {}

  /** Phiên duyệt người dùng được xem: thuộc dự án mình xem được, hoặc đang chờ chính mình (kể cả duyệt thay theo ủy quyền). */
  private async visible(me: UserContext, id: string): Promise<ApprovalRequestRow> {
    const scoped = this.prisma.forUser(me);
    const row = await scoped.approvalRequest.findUnique({ where: { id }, include: { steps: { orderBy: { decidedAt: 'asc' } } } });
    if (row) return row as ApprovalRequestRow;
    const mine = (await pendingFor(this.prisma, me)).find((p) => p.request.id === id);
    if (!mine) throw new NotFoundException('Không tìm thấy phiên duyệt.');
    return (await this.prisma.approvalRequest.findUniqueOrThrow({ where: { id }, include: { steps: { orderBy: { decidedAt: 'asc' } } } })) as ApprovalRequestRow;
  }

  private requireGeneric(r: { docType: string }) {
    if (!GENERIC_DOC_TYPES.includes(r.docType as DocType)) throw new ConflictException(`"${DOC_TYPE_DEFS[r.docType as DocType]?.ten ?? r.docType}" được trình, duyệt ở trang chứng từ gốc.`);
  }

  /** Hộp "Chờ tôi duyệt": mọi chứng từ đang chờ đúng tôi hoặc người tôi được ủy quyền thay. Số tiền che theo quyền của phân hệ gốc. */
  @Get('cho-toi-duyet')
  async inbox(@CurrentUser() me: UserContext, @Query('loai') loai?: string, @Query('duAnId') duAnId?: string, @Query('khuVucId') khuVucId?: string, @Query('doiId') doiId?: string) {
    // M32-3 (docs/67 mục 4.2 điểm 6): lọc theo khu vực, đội của dự án chứng từ (chỉ thu hẹp).
    const unitFilter = await unitFilterProjects(this.prisma, khuVucId, doiId);
    if (unitFilter.invalid) throw new BadRequestException('Mã khu vực, đội không hợp lệ.');
    const rows = (await pendingFor(this.prisma, me)).filter((p) => (!loai || p.request.docType === loai) && (!duAnId || p.request.projectId === duAnId) && (!unitFilter.ids || (p.request.projectId !== null && unitFilter.ids.has(p.request.projectId))));
    const ids = [...new Set(rows.flatMap((p) => [p.request.submittedById, ...p.thayCho]))];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    // M14-3: mã, tên dự án cho màn hình Chờ tôi duyệt (chỉ dự án của các phiên đang chờ chính người xem).
    const projectIds = [...new Set(rows.map((p) => p.request.projectId).filter((x): x is string => Boolean(x)))];
    const projects = new Map((await this.prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, code: true, name: true } })).map((p) => [p.id, p]));
    const now = Date.now();
    return {
      tong: rows.length,
      cacLoai: DOC_TYPES.map((t) => ({ loai: t, ten: DOC_TYPE_DEFS[t].ten })),
      muc: rows.map(({ request: r, level, direct, thayCho, branches, openBranches }) => ({
        id: r.id,
        loai: r.docType,
        tenLoai: DOC_TYPE_DEFS[r.docType as DocType]?.ten ?? r.docType,
        chungTuId: r.docId,
        tieuDe: r.title,
        duAnId: r.projectId,
        maDuAn: r.projectId ? (projects.get(r.projectId)?.code ?? null) : null,
        tenDuAn: r.projectId ? (projects.get(r.projectId)?.name ?? null) : null,
        soTien: canSeeAmount(me, r.docType, r.projectId) && r.amount !== null ? r.amount.toString() : null,
        nguoiTrinh: { id: r.submittedById, hoTen: names.get(r.submittedById) ?? null },
        trinhLuc: r.submittedAt,
        choTu: r.levelStartedAt,
        soGioCho: Math.floor((now - r.levelStartedAt.getTime()) / 3_600_000),
        cap: level.cap,
        tongCap: (r.levels as unknown[]).length,
        cuaToi: direct,
        thayCho: thayCho.map((id) => ({ id, hoTen: names.get(id) ?? null })),
        // M32-1 (docs/67 mục 4.1 điểm 7): cấp song song — nhánh đang chờ tôi, số nhánh còn chờ / tổng số nhánh.
        songSong: Boolean(level.nhanh?.length),
        nhanh: branches.map((b) => ({ ma: b.branch.ma, ten: b.branch.ten, cuaToi: b.direct, viecKiem: b.branch.viecKiem })),
        conNhanh: level.nhanh?.length ? openBranches : null,
        tongNhanh: level.nhanh?.length ?? null,
        moTaCap: level.nhanh?.length
          ? `Cấp ${level.cap}/${(r.levels as unknown[]).length} — nhánh ${branches.map((b) => b.branch.ten).join(', ')} (song song, còn ${openBranches}/${level.nhanh.length} nhánh)`
          : `Cấp ${level.cap}/${(r.levels as unknown[]).length}`,
      })),
    };
  }

  /** Truy vết các lần trình duyệt của một chứng từ: bảng hạn mức, bậc, ủy quyền đã áp tại ngày trình (IAM-03). */
  @Get('luong-duyet')
  async byDocument(@CurrentUser() me: UserContext, @Query('loai') loai: string, @Query('chungTuId') chungTuId: string) {
    if (!loai || !isDocType(loai) || !chungTuId) throw new NotFoundException('Thiếu loại chứng từ hoặc mã chứng từ.');
    const rows = (await this.prisma.forUser(me).approvalRequest.findMany({ where: { docType: loai, docId: chungTuId }, include: { steps: { orderBy: { decidedAt: 'asc' } } }, orderBy: { round: 'desc' } })) as ApprovalRequestRow[];
    const out = [];
    for (const r of rows) out.push(await requestView(this.prisma, me, r));
    return { loai, chungTuId, lanTrinh: out };
  }

  @Get('luong-duyet/phien/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    return requestView(this.prisma, me, await this.visible(me, parseInput(zUuid, id)));
  }

  /**
   * M32-2c (docs/67 mục 6.2; docs/51 ghi chú 9.25 điểm 6): số liệu đọc sẵn của một mục việc kiểm có `lienKet` (công nợ nhà cung cấp, dư tạm
   * ứng, hóa đơn gắn chứng từ, bộ hồ sơ kỳ). Chỉ người thuộc nhánh đang chờ (kể cả duyệt thay theo ủy quyền) gọi được; tiền che theo quyền
   * (checklist-data.ts). Chỉ đọc, không ghi gì.
   */
  @Get('luong-duyet/phien/:id/so-lieu')
  async checklistData(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('nhanh') nhanh?: string, @Query('viecKiem') viecKiem?: string) {
    const requestId = parseInput(zUuid, id);
    if (!nhanh || !viecKiem) throw new BadRequestException('Thiếu mã nhánh hoặc mã việc kiểm.');
    const pending = (await pendingFor(this.prisma, me)).find((p) => p.request.id === requestId);
    const branch = pending?.branches.find((b) => b.branch.ma === nhanh);
    if (!pending || !branch) throw new ForbiddenException('Chỉ người thuộc nhánh đang chờ duyệt mới xem được số liệu đọc sẵn.');
    const item = branch.branch.viecKiem.find((v) => v.ma === viecKiem);
    if (!item) throw new NotFoundException('Không tìm thấy việc kiểm này trong nhánh.');
    if (!item.lienKet || !(CHECKLIST_LINKS as readonly string[]).includes(item.lienKet)) throw new BadRequestException('Việc kiểm này không có số liệu đọc sẵn.');
    const r = pending.request;
    return { phienId: r.id, nhanh: branch.branch.ma, viecKiem: item.ma, ...(await checklistData(this.prisma, me, { docType: r.docType, docId: r.docId, projectId: r.projectId, contractId: r.contractId }, item.lienKet as ChecklistLink)) };
  }

  /** Trình tờ trình loại KHAC (số tiền, hợp đồng, số ngày do người trình nhập; người trình là người lập). */
  @Post('luong-duyet/trinh')
  async submit(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(SubmitInput, body);
    const result = await this.prisma.$transaction(async (tx) => {
      if (input.hopDongId) {
        const contract = await this.prisma.forUser(me).contract.findUnique({ where: { id: input.hopDongId }, select: { projectId: true } });
        if (!contract || contract.projectId !== input.duAnId) throw new NotFoundException('Không tìm thấy hợp đồng trong dự án này.');
      }
      return submitApproval(tx, this.prisma, me, { docType: input.loai, docId: input.chungTuId, info: { projectId: input.duAnId, contractId: input.hopDongId ?? null, amount: input.soTien ?? null, days: input.soNgay ?? null, creatorId: me.userId, title: input.tieuDe } });
    });
    const full = (await this.prisma.approvalRequest.findUniqueOrThrow({ where: { id: result.phien.id }, include: { steps: true } })) as ApprovalRequestRow;
    return { ...(await requestView(this.prisma, me, full)), canhBao: result.canhBao };
  }

  /** Duyệt hoặc trả lại cấp đang chờ của tờ trình loại KHAC. */
  @Post('luong-duyet/phien/:id/quyet-dinh')
  async decide(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(DecideInput, body);
    const r = await this.visible(me, parseInput(zUuid, id));
    this.requireGeneric(r);
    const saved = await this.prisma.$transaction((tx) => decideApproval(tx, this.prisma, me, { requestId: r.id, decision: input.quyetDinh, comment: input.yKien ?? null, onBehalfOfId: input.thayCho ?? null, ...branchDecisionOf(input) }));
    return requestView(this.prisma, me, saved);
  }

  /** Người trình rút lại tờ trình KHAC đang duyệt. */
  @Post('luong-duyet/phien/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const { lyDo } = parseInput(CancelInput, body);
    const r = await this.visible(me, parseInput(zUuid, id));
    this.requireGeneric(r);
    if (r.submittedById !== me.userId) throw new ForbiddenException('Chỉ người trình rút lại được tờ trình.');
    await this.prisma.$transaction((tx) => cancelApproval(tx, me, r.id, lyDo));
    const full = (await this.prisma.approvalRequest.findUniqueOrThrow({ where: { id: r.id }, include: { steps: true } })) as ApprovalRequestRow;
    return requestView(this.prisma, me, full);
  }
}
