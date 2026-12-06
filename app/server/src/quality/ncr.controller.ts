// M31-3 (docs/64 mục 3.4, 4.4, 4.8, 5; kiểm thử M31 số 2, 5, 6; PL-77, PL-15 — chỉ CANH_BAO, CHUA-DOI-CHIEU): lỗi không phù hợp (NCR).
// - Không tạo luồng thứ hai: NCR = SiteIssue loại CHAT_LUONG + bản ghi mở rộng NonConformance (1–1), sinh trong MỘT giao dịch, có cả số
//   TT- (tồn tại) và NCR- (theo dự án). Tồn tại chất lượng có sẵn "nâng thành NCR": giữ số TT-, cấp thêm số NCR-.
// - Báo đã sửa (đường dẫn tồn tại M10) bị từ chối khi chưa đủ nguyên nhân, hướng xử lý, biện pháp (kèm danh sách thiếu) — kiểm ở
//   site-issues.controller.ts bằng ncrFixProblems() dưới đây. Thầu phụ báo đã sửa NCR của đối tác mình theo cùng điều kiện.
// - Đóng / trả lại NCR chỉ qua "Ghi kiểm tra lại" (NonConformanceVerification, chỉ thêm): DAT → DONG; KHONG_DAT → về MO (tăng số lần trả lại).
//   Không đóng khi chưa có lần kiểm tra lại DAT; CHAP_NHAN_NHUONG_BO cần chấp thuận của tư vấn giám sát/chủ đầu tư; LOAI_BO cần ghi chú và ảnh.
//   Người mở và người chịu trách nhiệm xử lý không tự đóng.
// - Mức NGHIEM_TRONG: khi mở báo ngay chỉ huy trưởng, giám đốc dự án (ReminderNotification, kênh trong ứng dụng).
// - Tài khoản ngoài: thầu phụ xem NCR giao cho đối tác mình (cờ thauPhuXemTonTai, như tồn tại); tư vấn giám sát chỉ khi cờ
//   tuVanGiamSatXemChatLuong bật (mặc định tắt). Chủ đầu tư: không mở.
// - PL-77 khi lập nghiệm thu: acceptanceQualityWarnings() — chỉ cảnh báo, không có đường nào bật CHAN.
import { expandRoleScopes } from '../access/region-scope.js';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { ExternalAllowed, externalGateOpen, hasExternalRole } from '../access/external-access.js';
import { can, type UserContext } from '../access/user-context.js';
import { registerAttachable } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { ISSUE_SEVERITIES, numberOf as issueNumberOf } from '../fieldwork/fieldwork-calc.js';
import { dueView, historyOf, projectOr404, userNames } from '../fieldwork/fieldwork-queries.js';
import { seedPartyStatus } from '../fieldwork/party-status.js';
import type { NonConformance, NonConformanceVerification, SiteIssue } from '../generated/prisma/client.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { holdReleased, qualityConfig } from './quality-config.js';
import { QualityPlansController } from './quality-plans.controller.js';
import {
  acceptanceWarnings, analysisMissing, closeBlockers, NCR_CONCESSION_PARTIES, NCR_DETECTION_SOURCES, NCR_DISPOSITIONS, NCR_SYSTEM_SOURCES, ncrNumberOf, ncrSelfCloseBlocked,
  unknownCauseGroups, type AcceptanceWarning,
} from './ncr-calc.js';

/** Tệp của NCR: văn bản chấp thuận nhượng bộ, ảnh kiểm tra lại, ảnh loại bỏ. Ảnh tồn tại và ảnh sau sửa vẫn dùng SiteIssue / SiteIssueFix. */
export const NCR_FILE = 'NonConformance';
registerAttachable(NCR_FILE, ['CHAT_LUONG_LAP', 'CHAT_LUONG_KET_LUAN', 'CHAT_LUONG_KE_HOACH'], async (s, id) => (await s.nonConformance.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null);

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zRequired = (max: number, message: string) => z.string().trim().min(1, message).max(max);
const zQty = z.string().trim().regex(/^\d{1,15}(\.\d{1,4})?$/, 'Khối lượng phải có dạng 123 hoặc 123.4567 (tối đa 4 chữ số lẻ, dùng dấu chấm), không âm.');

const Extension = {
  nguonPhatHien: z.enum(NCR_DETECTION_SOURCES),
  nguoiXuLyId: zUuid,
  dongBoqKey: zUuid.nullable().optional(),
  khoiLuongAnhHuong: zQty.nullable().optional(),
  donViKhoiLuong: zText(30),
  lyTrinh: zText(200),
  toDoiId: zUuid.nullable().optional(),
  nhatKyId: zUuid.nullable().optional(),
  hopDongId: zUuid.nullable().optional(),
};
const OpenInput = z.object({
  tieuDe: zRequired(300, 'Phải ghi tiêu đề NCR.'),
  moTa: zText(5000),
  viTri: zRequired(300, 'Phải ghi vị trí.'),
  hangMucId: zUuid.nullable().optional(),
  mucDo: z.enum(ISSUE_SEVERITIES),
  hanSua: zDate,
  doiTacChiuTrachNhiemId: zUuid.nullable().optional(),
  /** Nguồn hệ thống (tùy chọn): phiếu kiểm tra chất lượng, mẫu thí nghiệm, biên bản nghiệm thu. Mỗi nguồn mở tối đa một NCR. */
  nguon: z.object({ loai: z.enum(NCR_SYSTEM_SOURCES), id: zUuid }).nullable().optional(),
  ...Extension,
}).strict();
const UpgradeInput = z.object(Extension).strict();
const AnalysisInput = z.object({
  nhomNguyenNhan: z.array(z.string().trim().min(1).max(100)).max(30),
  moTaNguyenNhan: zText(5000),
  huongXuLy: z.enum(NCR_DISPOSITIONS).nullable().optional(),
  bienPhapKhacPhuc: zText(5000),
  bienPhapPhongNgua: zText(5000),
  ghiChuLoaiBo: zText(2000),
}).strict();
const ConcessionInput = z.object({
  ben: z.enum(NCR_CONCESSION_PARTIES),
  tenNguoi: zRequired(200, 'Phải ghi tên người chấp thuận của tư vấn giám sát hoặc chủ đầu tư.'),
  thoiDiem: z.coerce.date({ message: 'Thời điểm chấp thuận không hợp lệ.' }),
  tepId: zUuid,
}).strict();
const VerifyInput = z.object({
  ketQua: z.enum(['DAT', 'KHONG_DAT']),
  ghiChu: zText(2000),
  phieuKiemTraId: zUuid.nullable().optional(),
  thiNghiemId: zUuid.nullable().optional(),
  bienBanNghiemThuId: zUuid.nullable().optional(),
  anhIds: z.array(zUuid).max(20).optional(),
}).strict();

type NcrRow = NonConformance & { siteIssue: SiteIssue; verifications: NonConformanceVerification[] };
const WITH_ALL = { siteIssue: true, verifications: { orderBy: { verifiedAt: 'asc' } } } as const;
const OPEN_STATUSES = ['MO', 'DA_SUA'] as const;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/** Gate tài khoản ngoài cho NCR của một dự án (tài khoản trong công ty: bỏ qua). */
function ncrGateOpen(me: UserContext, projectId: string): boolean {
  return externalGateOpen(me, projectId, { THAU_PHU: 'thauPhuXemTonTai', TU_VAN_GIAM_SAT: 'tuVanGiamSatXemChatLuong' });
}

/**
 * M31-3: điều kiện thêm khi báo đã sửa một tồn tại có bản ghi NCR (gọi từ site-issues.controller.ts, cả đường dẫn thầu phụ).
 * Trả `null` khi tồn tại không phải NCR hoặc đã đủ; ngược lại trả thông báo và danh sách thiếu.
 */
export async function ncrFixProblems(prisma: PrismaService, siteIssueId: string): Promise<{ message: string; thieu: string[] } | null> {
  const nc = await prisma.nonConformance.findUnique({ where: { siteIssueId } });
  if (!nc) return null;
  const thieu = analysisMissing(nc);
  return thieu.length ? { message: `NCR ${nc.number} chưa đủ phân tích và xử lý nên chưa báo đã sửa được. Còn thiếu: ${thieu.join(', ')}.`, thieu } : null;
}

/** M31-3: NCR đóng và trả lại chỉ qua "Ghi kiểm tra lại". Trả số NCR nếu tồn tại là NCR. */
export async function ncrNumberOfIssue(prisma: PrismaService, siteIssueId: string): Promise<{ id: string; number: string; handlerUserId: string } | null> {
  return prisma.nonConformance.findUnique({ where: { siteIssueId }, select: { id: true, number: true, handlerUserId: true } });
}

/**
 * PL-77 (CANH_BAO, CHUA-DOI-CHIEU) khi lập biên bản nghiệm thu M3 (docs/64 mục 4.4 "Liên kết với nghiệm thu"; kiểm thử số 2): NCR chưa đóng
 * của dòng BOQ / hạng mục, mục kế hoạch còn thiếu (kế hoạch hiệu lực, trừ chính mục nghiệm thu), điểm dừng chưa chấp thuận. Chỉ cảnh báo.
 */
export async function acceptanceQualityWarnings(
  prisma: PrismaService, scoped: ScopedPrisma, input: { projectId: string; wbsNodeId: string | null; boqLineKeys: string[]; location: string | null },
): Promise<AcceptanceWarning[]> {
  const keys = [...new Set(input.boqLineKeys)];
  if (!keys.length && !input.wbsNodeId) return [];
  const match = <T extends object>(byKey: T, byNode: T) => [...(keys.length ? [byKey] : []), ...(input.wbsNodeId ? [byNode] : [])];
  const ncrs = await scoped.nonConformance.findMany({
    where: { projectId: input.projectId, siteIssue: { status: { in: [...OPEN_STATUSES] } }, OR: match({ boqLineKey: { in: keys } }, { siteIssue: { wbsNodeId: input.wbsNodeId } }) },
    include: { siteIssue: { select: { number: true, severity: true, title: true } } },
    orderBy: { seq: 'asc' },
  });
  const items = await scoped.qualityPlanItem.findMany({
    where: { projectId: input.projectId, plan: { status: 'HIEU_LUC' }, OR: match({ boqLineKey: { in: keys } }, { wbsNodeId: input.wbsNodeId }) },
    orderBy: [{ planId: 'asc' }, { sortOrder: 'asc' }],
  });
  const missingItems: { content: string; missing: number; wbsNodeId: string | null }[] = [];
  const pendingHolds: { content: string; wbsNodeId: string | null }[] = [];
  if (items.length) {
    const plans = new QualityPlansController(prisma);
    const counts = await plans.projectCounts(scoped, input.projectId);
    for (const item of items) {
      if (item.kind === 'NGHIEM_THU_CONG_VIEC') continue;
      const c = plans.itemCounts(item, counts);
      if ((c.conThieu ?? 0) > 0) missingItems.push({ content: item.content, missing: c.conThieu ?? 0, wbsNodeId: item.wbsNodeId });
    }
    const holdItems = items.filter((i) => i.pointType === 'DIEM_DUNG');
    if (holdItems.length) {
      const releases = await scoped.qualityHoldRelease.findMany({ where: { planItemId: { in: holdItems.map((i) => i.id) } } });
      for (const h of holdItems) {
        const mine = releases.filter((r) => r.planItemId === h.id);
        const released = input.location ? holdReleased(mine, input.location) : mine.some((r) => r.result === 'CHAP_THUAN');
        if (!released) pendingHolds.push({ content: h.content, wbsNodeId: h.wbsNodeId });
      }
    }
  }
  return acceptanceWarnings({
    projectId: input.projectId,
    openNcrs: ncrs.map((n) => ({ id: n.id, number: n.number, issueNumber: n.siteIssue.number, severity: n.siteIssue.severity, title: n.siteIssue.title })),
    missingItems, pendingHolds,
  });
}

@Controller()
export class NonConformanceController {
  constructor(private readonly prisma: PrismaService) {}

  @ExternalAllowed('THAU_PHU', 'TU_VAN_GIAM_SAT')
  @Get('du-an/:projectId/chat-luong/ncr')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('trangThai') status?: string, @Query('mucDo') severity?: string, @Query('doiTacId') partnerId?: string, @Query('quaHan') overdue?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    this.requireRead(me, projectId);
    const at = today();
    const rows = await scoped.nonConformance.findMany({
      where: {
        projectId,
        siteIssue: {
          ...((['MO', 'DA_SUA', 'DONG', 'HUY'] as string[]).includes(status ?? '') ? { status: status as 'MO' } : {}),
          ...((ISSUE_SEVERITIES as readonly string[]).includes(severity ?? '') ? { severity: severity as 'NHE' } : {}),
          ...(partnerId && zUuid.safeParse(partnerId).success ? { responsiblePartnerId: partnerId } : {}),
          ...(overdue === 'true' ? { status: 'MO', dueDate: { lt: at } } : {}),
        },
      },
      include: WITH_ALL,
      orderBy: { seq: 'desc' },
      take: 1000,
    });
    return rows.map((r) => this.header(r, at));
  }

  @ExternalAllowed('THAU_PHU', 'TU_VAN_GIAM_SAT')
  @Get('chat-luong/ncr/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await this.ncrOr404(scoped, id);
    this.requireRead(me, row.projectId);
    return this.view(scoped, me, row);
  }

  /**
   * M31-3b (docs/64 mục 4.4): "Giao việc" từ NCR — biện pháp không ở hiện trường (đào tạo lại tổ đội, sửa biện pháp thi công).
   * Trả bản điền sẵn cho POST /cong-viec (liên kết `NCR`, dự án, người xử lý NCR, hạn sửa) và danh sách việc M20 đã giao từ NCR này.
   * Tạo việc vẫn qua đường dẫn công việc (quyền GIAO_VIEC, thông báo, lịch làm việc) — không tạo việc ở đây.
   */
  @Get('chat-luong/ncr/:id/giao-viec')
  async taskDraft(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await this.ncrOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_XEM', row.projectId);
    const issue = row.siteIssue;
    const label = `NCR ${row.number}: ${issue.title}`.slice(0, 300);
    const links = await this.prisma.workTaskLink.findMany({ where: { objectType: 'NCR', objectId: row.id }, select: { taskId: true } });
    const tasks = links.length
      ? await this.prisma.workTask.findMany({
          where: { id: { in: [...new Set(links.map((l) => l.taskId))] } },
          select: { id: true, number: true, title: true, status: true, assigneeId: true, effectiveDueAt: true, private: true, assignerId: true },
          orderBy: { seq: 'asc' },
        })
      : [];
    const action = [row.correctiveAction, row.preventiveAction].filter(Boolean).join(' — ');
    return {
      mau: {
        tieuDe: `Xử lý NCR ${row.number}: ${issue.title}`.slice(0, 300),
        moTa: [`Biện pháp ngoài hiện trường cho NCR ${row.number} (tồn tại ${issue.number}).`, action ? `Biện pháp đã ghi: ${action}` : null].filter(Boolean).join('\n'),
        duAnId: row.projectId,
        nguoiThucHienId: row.handlerUserId,
        han: iso(issue.dueDate),
        lienKet: [{ loai: 'NCR', ma: row.id, nhan: label }],
      },
      // Việc riêng tư của người khác chỉ hiện số việc, không hiện tiêu đề.
      viecDaGiao: tasks.map((t) => {
        const hidden = t.private && t.assignerId !== me.userId && t.assigneeId !== me.userId;
        return { id: t.id, so: t.number, tieuDe: hidden ? null : t.title, trangThai: t.status, nguoiThucHienId: hidden ? null : t.assigneeId, han: t.effectiveDueAt };
      }),
    };
  }

  /**
   * PL-77 (CANH_BAO): xem trước cảnh báo chất lượng khi đang lập biên bản nghiệm thu (màn hình M3 gọi trước khi lưu). Không chặn gì.
   * dongBoqKeys: các khóa dòng BOQ cách nhau dấu phẩy.
   */
  @Get('du-an/:projectId/chat-luong/canh-bao-nghiem-thu')
  async acceptancePreview(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('hangMucId') wbsNodeId?: string, @Query('dongBoqKeys') keys?: string, @Query('viTri') location?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    if (!can(me, 'CHAT_LUONG_XEM', projectId) && !can(me, 'NGHIEM_THU_LAP', projectId)) throw new ForbiddenException('Bạn không có quyền xem cảnh báo chất lượng của dự án.');
    const boqLineKeys = (keys ?? '').split(',').map((k) => k.trim()).filter((k) => zUuid.safeParse(k).success).slice(0, 1000);
    const node = wbsNodeId && zUuid.safeParse(wbsNodeId).success ? wbsNodeId : null;
    return { canhBao: await acceptanceQualityWarnings(this.prisma, scoped, { projectId, wbsNodeId: node, boqLineKeys, location: location?.trim() || null }), chiCanhBao: true };
  }

  /** Mở NCR (tay hoặc từ phiếu kiểm tra, thí nghiệm, biên bản nghiệm thu): SiteIssue CHAT_LUONG + NonConformance trong một giao dịch. */
  @Post('du-an/:projectId/chat-luong/ncr')
  async open(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'CHAT_LUONG_LAP', projectId);
    const input = parseInput(OpenInput, body);
    await this.assertExtension(scoped, projectId, input);
    if (input.hangMucId && !(await scoped.wbsNode.findFirst({ where: { id: input.hangMucId, projectId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy hạng mục trong dự án.');
    const source = input.nguon ? await this.assertSource(scoped, projectId, input.nguon.loai, input.nguon.id) : null;
    const responsibleName = await this.responsibleName(input.doiTacChiuTrachNhiemId ?? null, input.toDoiId ?? null);
    let created: { ncId: string };
    try {
      created = await scoped.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
        const seq = ((await tx.siteIssue.aggregate({ where: { projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
        const issue = await tx.siteIssue.create({
          data: {
            projectId, seq, number: issueNumberOf('TT', seq), kind: 'CHAT_LUONG', severity: input.mucDo, title: input.tieuDe, description: input.moTa || null, location: input.viTri,
            wbsNodeId: input.hangMucId ?? null, responsibleName, responsiblePartnerId: input.doiTacChiuTrachNhiemId ?? null, dueDate: input.hanSua, createdById: me.userId,
            sourceType: source?.loai ?? null, sourceId: source?.id ?? null,
          },
        });
        const nc = await this.createExtension(tx, me, issue, input, source);
        if (source?.loai === 'KIEM_TRA_CHAT_LUONG') await tx.fieldInspection.updateMany({ where: { id: source.id, ncrIssueId: null }, data: { ncrIssueId: issue.id } });
        await seedPartyStatus(tx, projectId, 'TON_TAI', issue.id);
        await writeAudit(tx, { entityType: 'SiteIssue', entityId: issue.id, action: 'MO', projectId, userId: me.userId, after: issue });
        return { ncId: nc.id };
      });
    } catch (error) {
      if (error instanceof Error && /Unique constraint/i.test(error.message) && source) throw new ConflictException('Nguồn này đã có NCR (mỗi phiếu, mẫu thí nghiệm, biên bản chỉ mở một NCR).');
      throw error;
    }
    return this.view(scoped, me, await this.ncrOr404(scoped, created.ncId));
  }

  /** Nâng tồn tại chất lượng có sẵn (đang mở hoặc đã báo sửa) thành NCR: giữ số TT-, cấp thêm số NCR-. */
  @Post('ton-tai/:id/nang-ncr')
  async upgrade(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const issue = zUuid.safeParse(id).success ? await scoped.siteIssue.findUnique({ where: { id }, include: { nonConformance: { select: { id: true } } } }) : null;
    if (!issue) throw new NotFoundException('Không tìm thấy tồn tại.');
    requirePermission(me, 'CHAT_LUONG_LAP', issue.projectId);
    if (issue.kind !== 'CHAT_LUONG') throw new BadRequestException('Chỉ tồn tại loại chất lượng mới nâng thành NCR được.');
    if (issue.nonConformance) throw new ConflictException('Tồn tại này đã là NCR.');
    if (!(OPEN_STATUSES as readonly string[]).includes(issue.status)) throw new ConflictException('Chỉ nâng được tồn tại đang mở hoặc đã báo sửa.');
    const input = parseInput(UpgradeInput, body);
    await this.assertExtension(scoped, issue.projectId, input);
    const source = issue.sourceType && issue.sourceId && (NCR_SYSTEM_SOURCES as readonly string[]).includes(issue.sourceType) ? { loai: issue.sourceType as (typeof NCR_SYSTEM_SOURCES)[number], id: issue.sourceId } : null;
    let ncId: string;
    try {
      ncId = await scoped.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${issue.projectId}::uuid FOR UPDATE`;
        const nc = await this.createExtension(tx, me, issue, input, source);
        await writeAudit(tx, { entityType: 'SiteIssue', entityId: issue.id, action: 'NANG_NCR', projectId: issue.projectId, userId: me.userId, after: { soNcr: nc.number, ghiChu: `Nâng thành ${nc.number}` } });
        return nc.id;
      });
    } catch (error) {
      if (error instanceof Error && /Unique constraint/i.test(error.message)) throw new ConflictException('Tồn tại này vừa được nâng thành NCR. Hãy tải lại.');
      throw error;
    }
    return this.view(scoped, me, await this.ncrOr404(scoped, ncId));
  }

  /** Phân tích và xử lý (người chịu trách nhiệm xử lý, người mở, hoặc người có CHAT_LUONG_LAP) khi NCR còn mở. */
  @Put('chat-luong/ncr/:id/phan-tich')
  async analysis(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await this.ncrOr404(scoped, id);
    const mine = row.handlerUserId === me.userId || row.siteIssue.createdById === me.userId;
    if (!mine && !can(me, 'CHAT_LUONG_LAP', row.projectId)) throw new ForbiddenException('Chỉ người chịu trách nhiệm xử lý, người mở NCR hoặc người có quyền CHAT_LUONG_LAP ghi phân tích được.');
    await this.saveAnalysis(scoped, me, row, parseInput(AnalysisInput, body), 'PHAN_TICH');
    return this.view(scoped, me, await this.ncrOr404(scoped, id));
  }

  /**
   * Thầu phụ ghi nguyên nhân, hướng xử lý, biện pháp cho NCR giao cho ĐỐI TÁC MÌNH (cờ thauPhuXemTonTai), để rồi tự báo đã sửa ở
   * đường dẫn thau-phu/ton-tai/:id/bao-da-sua. NCR của đối tác khác: 404 (lớp lọc dòng). Không đóng được.
   */
  @ExternalAllowed('THAU_PHU')
  @Put('thau-phu/ncr/:id/phan-tich')
  async subcontractorAnalysis(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    if (!me.external) throw new ForbiddenException('Đường dẫn này dành cho tài khoản thầu phụ.');
    const scoped = this.prisma.forUser(me);
    const row = await this.ncrOr404(scoped, id);
    if (!hasExternalRole(me, row.projectId, 'THAU_PHU') || !me.partnerId || row.siteIssue.responsiblePartnerId !== me.partnerId) throw new NotFoundException('Không tìm thấy NCR.');
    if (!externalGateOpen(me, row.projectId, { THAU_PHU: 'thauPhuXemTonTai' })) throw new ForbiddenException('Dự án chưa mở phần tồn tại hiện trường cho tài khoản thầu phụ.');
    const input = parseInput(AnalysisInput, body);
    if (input.huongXuLy === 'CHAP_NHAN_NHUONG_BO' || input.huongXuLy === 'LOAI_BO') throw new ForbiddenException('Thầu phụ chỉ chọn hướng sửa chữa hoặc làm lại; hướng khác do người trong công ty quyết định.');
    await this.saveAnalysis(scoped, me, row, input, 'THAU_PHU_PHAN_TICH');
    return this.view(scoped, me, await this.ncrOr404(scoped, id));
  }

  /** Ghi nhận chấp thuận của tư vấn giám sát / chủ đầu tư cho hướng CHAP_NHAN_NHUONG_BO: người, thời điểm, tệp văn bản (đã đính vào NCR). */
  @Post('chat-luong/ncr/:id/chap-thuan-nhuong-bo')
  async concession(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await this.ncrOr404(scoped, id);
    if (!can(me, 'CHAT_LUONG_KE_HOACH', row.projectId) && !can(me, 'CHAT_LUONG_KET_LUAN', row.projectId)) throw new ForbiddenException('Bạn không có quyền ghi nhận chấp thuận (cần CHAT_LUONG_KE_HOACH hoặc CHAT_LUONG_KET_LUAN).');
    if (row.disposition !== 'CHAP_NHAN_NHUONG_BO') throw new BadRequestException('NCR chưa chọn hướng xử lý chấp nhận nhượng bộ.');
    if (!(OPEN_STATUSES as readonly string[]).includes(row.siteIssue.status)) throw new ConflictException('NCR đã đóng hoặc đã hủy.');
    const input = parseInput(ConcessionInput, body);
    if (input.thoiDiem.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException('Thời điểm chấp thuận không được ở tương lai.');
    const file = await scoped.attachment.findUnique({ where: { id: input.tepId }, select: { entityType: true, entityId: true } });
    if (!file || file.entityType !== NCR_FILE || file.entityId !== row.id) throw new BadRequestException('Tệp văn bản chấp thuận phải đính vào chính NCR này trước.');
    await scoped.$transaction(async (tx) => {
      const saved = await tx.nonConformance.update({ where: { id: row.id }, data: { concessionParty: input.ben, concessionApproverName: input.tenNguoi, concessionAt: input.thoiDiem, concessionAttachmentId: input.tepId, concessionRecordedById: me.userId } });
      await writeAudit(tx, { entityType: 'NonConformance', entityId: row.id, action: 'CHAP_THUAN_NHUONG_BO', projectId: row.projectId, userId: me.userId, after: { ben: saved.concessionParty, tenNguoi: saved.concessionApproverName, thoiDiem: saved.concessionAt } });
    });
    return this.view(scoped, me, await this.ncrOr404(scoped, id));
  }

  /** Ghi kiểm tra lại (NCR đã báo sửa). DAT → đóng (đủ điều kiện, không tự đóng); KHONG_DAT → trả về MO, tăng số lần trả lại. */
  @Post('chat-luong/ncr/:id/kiem-tra-lai')
  async verify(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await this.ncrOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_KET_LUAN', row.projectId);
    requirePermission(me, 'TON_TAI_DONG', row.projectId);
    if (row.siteIssue.status !== 'DA_SUA') throw new ConflictException('Chỉ ghi kiểm tra lại được khi NCR đã báo sửa xong.');
    const input = parseInput(VerifyInput, body);
    if (input.ketQua === 'KHONG_DAT' && !input.ghiChu) throw new BadRequestException('Kiểm tra lại không đạt thì phải ghi lý do.');
    await this.assertVerificationLinks(scoped, row, input);
    if (input.ketQua === 'DAT') {
      const self = ncrSelfCloseBlocked(me.userId, row.siteIssue.createdById, row.handlerUserId);
      if (self) throw new ForbiddenException(self);
      const fixPhotos = await scoped.attachment.count({ where: { entityType: 'SiteIssueFix', entityId: row.siteIssueId } });
      const blockers = closeBlockers({ disposition: row.disposition, hasConcession: Boolean(row.concessionAt && row.concessionAttachmentId && row.concessionApproverName), disposalNote: row.disposalNote, photoCount: fixPhotos + (input.anhIds?.length ?? 0) });
      if (blockers.length) throw new BadRequestException({ message: `Chưa đóng được NCR ${row.number}. ${blockers.join(' ')}`, thieu: blockers });
    }
    await scoped.$transaction(async (tx) => {
      const data = input.ketQua === 'DAT'
        ? { status: 'DONG' as const, closeNote: input.ghiChu || null, closedById: me.userId, closedAt: new Date() }
        : { status: 'MO' as const, lastRejectNote: input.ghiChu!, reopenCount: row.siteIssue.reopenCount + 1 };
      const changed = await tx.siteIssue.updateMany({ where: { id: row.siteIssueId, status: 'DA_SUA' }, data });
      if (changed.count !== 1) throw new ConflictException('NCR vừa được người khác thay đổi. Hãy tải lại.');
      const v = await tx.nonConformanceVerification.create({
        data: {
          nonConformanceId: row.id, projectId: row.projectId, verifiedById: me.userId, result: input.ketQua, note: input.ghiChu || null,
          fieldInspectionId: input.phieuKiemTraId ?? null, qualityTestId: input.thiNghiemId ?? null, acceptanceRecordId: input.bienBanNghiemThuId ?? null, photoIds: input.anhIds ?? [],
        },
      });
      // Cùng tên thao tác với luồng M10 để lịch sử tồn tại và các chỗ đọc "lần trả lại gần nhất" (ảnh sau sửa của lần sửa mới) dùng chung.
      await writeAudit(tx, { entityType: 'SiteIssue', entityId: row.siteIssueId, action: input.ketQua === 'DAT' ? 'DONG' : 'TRA_LAI', projectId: row.projectId, userId: me.userId, before: { trangThai: 'DA_SUA' }, after: { trangThai: data.status, ghiChu: input.ghiChu || null, kiemTraLaiId: v.id } });
    });
    return this.view(scoped, me, await this.ncrOr404(scoped, id));
  }

  // ---------------------------------------------------------------- Phần trong

  private requireRead(me: UserContext, projectId: string): void {
    if (me.external) {
      if (!ncrGateOpen(me, projectId)) throw new ForbiddenException('Dự án chưa mở dữ liệu chất lượng cho tài khoản của bạn.');
      return;
    }
    requirePermission(me, 'CHAT_LUONG_XEM', projectId);
  }

  private async ncrOr404(scoped: ScopedPrisma, id: string): Promise<NcrRow> {
    const row = zUuid.safeParse(id).success ? await scoped.nonConformance.findUnique({ where: { id }, include: WITH_ALL }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy NCR.');
    return row;
  }

  private async assertExtension(scoped: ScopedPrisma, projectId: string, input: z.infer<typeof UpgradeInput>): Promise<void> {
    const problems: string[] = [];
    const handler = await this.prisma.user.findUnique({ where: { id: input.nguoiXuLyId }, select: { external: true, active: true, roles: { select: { role: true, projectId: true, orgUnitId: true } } } });
    // M32-3: gán theo khu vực/đội mở theo dự án, không coi là toàn công ty.
    const handlerScopes = handler ? await expandRoleScopes(this.prisma, handler.roles) : [];
    if (!handler || handler.external || !handler.active || !handlerScopes.some((r) => r.projectId === projectId || r.projectId === null)) {
      problems.push('Người chịu trách nhiệm xử lý phải là người dùng trong công ty, còn hoạt động, có vai trò ở dự án.');
    }
    if (input.dongBoqKey && !(await scoped.boqLine.findFirst({ where: { lineKey: input.dongBoqKey, contract: { projectId } }, select: { id: true } }))) problems.push('Không tìm thấy dòng BOQ trong dự án.');
    if (input.khoiLuongAnhHuong && !input.donViKhoiLuong) problems.push('Có khối lượng bị ảnh hưởng thì phải ghi đơn vị.');
    if (input.toDoiId && !(await this.prisma.crew.findUnique({ where: { id: input.toDoiId }, select: { id: true } }))) problems.push('Không tìm thấy tổ đội.');
    if (input.nhatKyId && !(await scoped.siteDiary.findFirst({ where: { id: input.nhatKyId, projectId }, select: { id: true } }))) problems.push('Nhật ký không thuộc dự án này.');
    if (input.hopDongId && !(await scoped.contract.findFirst({ where: { id: input.hopDongId, projectId, direction: 'GIAO_THAU' }, select: { id: true } }))) problems.push('Hợp đồng liên kết phải là hợp đồng giao thầu của dự án.');
    if ('doiTacChiuTrachNhiemId' in input) {
      const partnerId = (input as { doiTacChiuTrachNhiemId?: string | null }).doiTacChiuTrachNhiemId;
      if (partnerId && !(await this.prisma.partner.findUnique({ where: { id: partnerId }, select: { id: true } }))) problems.push('Không tìm thấy đối tác.');
    }
    if (problems.length) throw new BadRequestException({ message: 'NCR chưa hợp lệ.', chiTiet: problems });
  }

  /** Nguồn hệ thống phải thuộc dự án và có kết luận không đạt (nghiệm thu: không đạt hoặc đạt có điều kiện). */
  private async assertSource(scoped: ScopedPrisma, projectId: string, loai: (typeof NCR_SYSTEM_SOURCES)[number], id: string) {
    if (loai === 'KIEM_TRA_CHAT_LUONG') {
      const r = await scoped.fieldInspection.findFirst({ where: { id, projectId, domain: 'CHAT_LUONG' }, select: { status: true, outcome: true } });
      if (!r) throw new BadRequestException('Phiếu kiểm tra chất lượng không thuộc dự án này.');
      if (r.status !== 'DA_GUI' || (r.outcome !== 'KHONG_DAT' && r.outcome !== 'DAT_CO_DIEU_KIEN')) throw new BadRequestException('Chỉ mở NCR từ phiếu kiểm tra đã gửi có kết quả không đạt hoặc đạt có điều kiện.');
    } else if (loai === 'THI_NGHIEM') {
      const r = await scoped.qualityTest.findFirst({ where: { id, projectId }, select: { results: { where: { supersededAt: null }, select: { conclusion: true } } } });
      if (!r) throw new BadRequestException('Mẫu thí nghiệm không thuộc dự án này.');
      if (!r.results.some((x) => x.conclusion === 'KHONG_DAT')) throw new BadRequestException('Chỉ mở NCR từ mẫu thí nghiệm có kết luận không đạt.');
    } else {
      const r = await scoped.acceptanceRecord.findFirst({ where: { id, projectId }, select: { conclusion: true } });
      if (!r) throw new BadRequestException('Biên bản nghiệm thu không thuộc dự án này.');
      if (r.conclusion !== 'KHONG_DAT' && r.conclusion !== 'DAT_CO_DIEU_KIEN') throw new BadRequestException('Chỉ mở NCR từ biên bản nghiệm thu kết luận không đạt hoặc đạt có điều kiện.');
    }
    return { loai, id };
  }

  private async responsibleName(partnerId: string | null, crewId: string | null): Promise<string> {
    if (partnerId) return (await this.prisma.partner.findUnique({ where: { id: partnerId }, select: { name: true } }))?.name ?? 'Thầu phụ';
    if (crewId) return (await this.prisma.crew.findUnique({ where: { id: crewId }, select: { name: true } }))?.name ?? 'Tổ đội';
    return '368';
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async createExtension(tx: any, me: UserContext, issue: SiteIssue, input: z.infer<typeof UpgradeInput>, source: { loai: string; id: string } | null): Promise<NonConformance> {
    return createNcrExtension(tx, me.userId, issue, {
      detectedBy: input.nguonPhatHien, boqLineKey: input.dongBoqKey ?? null, affectedQty: input.khoiLuongAnhHuong ?? null, affectedQtyUnit: input.donViKhoiLuong || null,
      chainage: input.lyTrinh || null, crewId: input.toDoiId ?? null, handlerUserId: input.nguoiXuLyId, siteDiaryId: input.nhatKyId ?? null, contractId: input.hopDongId ?? null,
    }, source);
  }

  private async saveAnalysis(scoped: ScopedPrisma, me: UserContext, row: NcrRow, input: z.infer<typeof AnalysisInput>, action: string): Promise<void> {
    if (row.siteIssue.status !== 'MO') throw new ConflictException('Chỉ ghi phân tích khi NCR đang mở (đã báo sửa thì chờ kiểm tra lại).');
    const config = await qualityConfig(this.prisma);
    const unknown = unknownCauseGroups(input.nhomNguyenNhan, config.nhomNguyenNhan);
    if (unknown.length) throw new BadRequestException(`Nhóm nguyên nhân không có trong cấu hình: ${unknown.join(', ')}.`);
    await scoped.$transaction(async (tx) => {
      const saved = await tx.nonConformance.update({
        where: { id: row.id },
        data: {
          causeGroups: [...new Set(input.nhomNguyenNhan)], causeDescription: input.moTaNguyenNhan || null, disposition: input.huongXuLy ?? null, correctiveAction: input.bienPhapKhacPhuc || null,
          preventiveAction: input.bienPhapPhongNgua || null, disposalNote: input.ghiChuLoaiBo || null, analysisById: me.userId, analysisAt: new Date(),
          // Đổi hướng xử lý khỏi nhượng bộ thì bỏ chấp thuận cũ (chấp thuận gắn với hướng đó).
          ...(input.huongXuLy !== 'CHAP_NHAN_NHUONG_BO' ? { concessionParty: null, concessionApproverName: null, concessionAt: null, concessionAttachmentId: null, concessionRecordedById: null } : {}),
        },
      });
      await writeAudit(tx, { entityType: 'NonConformance', entityId: row.id, action, projectId: row.projectId, userId: me.userId, before: row, after: saved });
    });
  }

  private async assertVerificationLinks(scoped: ScopedPrisma, row: NcrRow, input: z.infer<typeof VerifyInput>): Promise<void> {
    if (input.phieuKiemTraId && !(await scoped.fieldInspection.findFirst({ where: { id: input.phieuKiemTraId, projectId: row.projectId, domain: 'CHAT_LUONG' }, select: { id: true } }))) throw new BadRequestException('Phiếu kiểm tra chất lượng không thuộc dự án này.');
    if (input.thiNghiemId && !(await scoped.qualityTest.findFirst({ where: { id: input.thiNghiemId, projectId: row.projectId }, select: { id: true } }))) throw new BadRequestException('Mẫu thí nghiệm không thuộc dự án này.');
    if (input.bienBanNghiemThuId && !(await scoped.acceptanceRecord.findFirst({ where: { id: input.bienBanNghiemThuId, projectId: row.projectId }, select: { id: true } }))) throw new BadRequestException('Biên bản nghiệm thu không thuộc dự án này.');
    const photos = [...new Set(input.anhIds ?? [])];
    if (photos.length) {
      const n = await scoped.attachment.count({ where: { id: { in: photos }, entityType: NCR_FILE, entityId: row.id } });
      if (n !== photos.length) throw new BadRequestException('Ảnh kiểm tra lại phải đính vào chính NCR này trước.');
    }
  }

  private header(r: NcrRow, at: Date) {
    const i = r.siteIssue;
    return {
      id: r.id, so: r.number, tonTaiId: i.id, soTonTai: i.number, duAnId: r.projectId, tieuDe: i.title, viTri: i.location, mucDo: i.severity, trangThai: i.status,
      hanSua: iso(i.dueDate), ...dueView(i.dueDate, i.status === 'MO', at), nguonPhatHien: r.detectedBy, nguonHeThong: i.sourceType, hangMucId: i.wbsNodeId, dongBoqKey: r.boqLineKey,
      doiTacChiuTrachNhiemId: i.responsiblePartnerId, toDoiId: r.crewId, donViChiuTrachNhiem: i.responsibleName, nguoiXuLyId: r.handlerUserId, huongXuLy: r.disposition,
      soLanTraLai: i.reopenCount, soLanKiemTraLai: r.verifications.length, moLuc: r.createdAt,
    };
  }

  private async view(scoped: ScopedPrisma, me: UserContext, r: NcrRow) {
    const i = r.siteIssue;
    const names = await userNames(this.prisma, [r.handlerUserId, r.createdById, r.analysisById, r.concessionRecordedById, i.createdById, i.fixedById, i.closedById, ...r.verifications.map((v) => v.verifiedById)]);
    const name = (id: string | null) => (id ? (names.get(id) ?? null) : null);
    const thieu = analysisMissing(r);
    const hasConcession = Boolean(r.concessionAt && r.concessionAttachmentId && r.concessionApproverName);
    const internal = !me.external;
    return {
      ...this.header(r, today()),
      moTa: i.description, khoiLuongAnhHuong: r.affectedQty?.toString() ?? null, donViKhoiLuong: r.affectedQtyUnit, lyTrinh: r.chainage,
      nguoiXuLy: name(r.handlerUserId), nguoiMo: name(i.createdById),
      phanTich: {
        nhomNguyenNhan: r.causeGroups, moTaNguyenNhan: r.causeDescription, huongXuLy: r.disposition, bienPhapKhacPhuc: r.correctiveAction, bienPhapPhongNgua: r.preventiveAction,
        ghiChuLoaiBo: r.disposalNote, nguoiGhi: name(r.analysisById), ghiLuc: r.analysisAt, conThieu: thieu,
      },
      chapThuanNhuongBo: r.disposition === 'CHAP_NHAN_NHUONG_BO'
        ? { daCo: hasConcession, ben: r.concessionParty, tenNguoi: r.concessionApproverName, thoiDiem: r.concessionAt, tepId: internal ? r.concessionAttachmentId : null, nguoiGhiNhan: name(r.concessionRecordedById) }
        : null,
      kiemTraLai: r.verifications.map((v) => ({
        id: v.id, ketQua: v.result, ghiChu: v.note, nguoiKiemTra: name(v.verifiedById), luc: v.verifiedAt, phieuKiemTraId: v.fieldInspectionId, thiNghiemId: v.qualityTestId,
        bienBanNghiemThuId: v.acceptanceRecordId, anhIds: internal ? v.photoIds : [],
      })),
      lienKet: {
        phieuKiemTraId: r.fieldInspectionId, thiNghiemId: r.qualityTestId, bienBanNghiemThuId: r.acceptanceRecordId, nhatKyId: r.siteDiaryId, hopDongId: r.contractId,
      },
      // Nút ở màn hình (máy chủ vẫn kiểm lại khi bấm).
      baoDaSuaDuoc: i.status === 'MO' && thieu.length === 0,
      nguoiXemKhongTuDong: Boolean(ncrSelfCloseBlocked(me.userId, i.createdById, r.handlerUserId)),
      ghiChuPhapLy: 'Xử lý sản phẩm không phù hợp theo PL-77 (chưa đối chiếu văn bản gốc) — phần mềm chỉ ghi nhận và cảnh báo.',
      lichSu: internal ? [...(await historyOf(scoped, this.prisma, 'SiteIssue', i.id)), ...(await historyOf(scoped, this.prisma, 'NonConformance', r.id))].sort((a, b) => a.luc.getTime() - b.luc.getTime()) : [],
    };
  }
}

export interface NcrExtensionData {
  detectedBy: (typeof NCR_DETECTION_SOURCES)[number];
  boqLineKey: string | null;
  affectedQty: string | null;
  affectedQtyUnit: string | null;
  chainage: string | null;
  crewId: string | null;
  handlerUserId: string;
  siteDiaryId: string | null;
  contractId: string | null;
}

/**
 * Sinh bản ghi mở rộng NCR cho một tồn tại chất lượng, trong giao dịch của người gọi (đã khóa dòng dự án): số NCR- theo dự án,
 * trạng thái theo bên loại NCR, nhật ký thay đổi, báo ngay khi mức nghiêm trọng. Dùng ở mở NCR, nâng tồn tại, và phiếu kiểm tra
 * chất lượng tự mở (M31-2, cấu hình chatLuong.tuMoNcrKhiKhongDat).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function createNcrExtension(tx: any, userId: string, issue: SiteIssue, data: NcrExtensionData, source: { loai: string; id: string } | null): Promise<NonConformance> {
  const seq = (((await tx.nonConformance.aggregate({ where: { projectId: issue.projectId }, _max: { seq: true } })) as { _max: { seq: number | null } })._max.seq ?? 0) + 1;
  const nc: NonConformance = await tx.nonConformance.create({
    data: {
      siteIssueId: issue.id, projectId: issue.projectId, seq, number: ncrNumberOf(seq), ...data,
      fieldInspectionId: source?.loai === 'KIEM_TRA_CHAT_LUONG' ? source.id : null, qualityTestId: source?.loai === 'THI_NGHIEM' ? source.id : null,
      acceptanceRecordId: source?.loai === 'NGHIEM_THU' ? source.id : null, createdById: userId,
    },
  });
  await seedPartyStatus(tx, issue.projectId, 'NCR', nc.id);
  await writeAudit(tx, { entityType: 'NonConformance', entityId: nc.id, action: 'MO', projectId: issue.projectId, userId, after: nc });
  if (issue.severity === 'NGHIEM_TRONG') await notifySevere(tx, issue, nc);
  return nc;
}

/** NCR mức nghiêm trọng: báo ngay chỉ huy trưởng, giám đốc dự án của dự án (một lần cho mỗi NCR, mỗi người; kênh trong ứng dụng). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function notifySevere(tx: any, issue: SiteIssue, nc: NonConformance): Promise<void> {
  const rows: { userId: string }[] = await tx.roleAssignment.findMany({
    where: { projectId: issue.projectId, role: { in: ['CHI_HUY_TRUONG', 'GIAM_DOC_DU_AN'] }, user: { active: true, external: false } },
    select: { userId: true },
  });
  const users = [...new Set(rows.map((r) => r.userId))];
  if (!users.length) return;
  const key = `CHAT_LUONG:NCR_NGHIEM_TRONG:${nc.id}`;
  await tx.reminderNotification.createMany({
    data: users.map((userId) => ({
      userId, projectId: issue.projectId, key, kind: 'CHAT_LUONG', entityId: nc.id, message: `NCR nghiêm trọng ${nc.number} (tồn tại ${issue.number}): ${issue.title}`.slice(0, 500),
      dueDate: issue.dueDate, level: 'QUA_HAN', milestone: null, channels: ['UNG_DUNG'],
    })),
    skipDuplicates: true,
  });
}
