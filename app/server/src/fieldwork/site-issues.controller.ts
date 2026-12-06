// M10-1 (docs/46 mục M10): tồn tại hiện trường — vị trí, ảnh, mức độ, người chịu trách nhiệm, hạn sửa, ảnh sau sửa, người đóng.
// - Luồng: mở (kèm ảnh tồn tại) → báo đã sửa (kèm ảnh sau sửa) → đóng, hoặc trả lại vì sửa chưa đạt (về "mở", đếm số lần trả lại).
// - Người mở KHÔNG tự đóng tồn tại chất lượng (docs/46; IAM-02). Loại nào bị cấm tự đóng và có buộc ảnh sau sửa hay không là
//   cấu hình (cau-hinh/hien-truong), không viết cứng.
// - Ảnh: đính kèm qua API tệp, đối tượng "SiteIssue" (ảnh tồn tại) và "SiteIssueFix" (ảnh sau sửa), cùng mã tồn tại.
// - Tồn tại chưa sửa đến gần hoặc quá hạn vào bảng nhắc hạn.
import { ExternalAllowed, externalGateOpen, hasExternalRole, BEN_THI_CONG_NGOAI } from '../access/external-access.js';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { FIELDWORK_SETTING_KEY, ISSUE_KINDS, ISSUE_SEVERITIES, numberOf, selfCloseBlocked } from './fieldwork-calc.js';
import { seedPartyStatus } from './party-status.js';
import { dueView, fieldworkConfig, historyOf, linkProblems, projectOr404, ReasonInput, userNames, zOptionalText, zText } from './fieldwork-queries.js';
import { ncrFixProblems, ncrNumberOfIssue } from '../quality/ncr.controller.js';

const IssueInput = z.object({
  loai: z.enum(ISSUE_KINDS),
  mucDo: z.enum(ISSUE_SEVERITIES),
  tieuDe: zText(300, 'Phải ghi tiêu đề tồn tại.'),
  moTa: zOptionalText(5000),
  viTri: zText(300, 'Phải ghi vị trí.'),
  hangMucId: zUuid.nullable().optional(),
  nguoiChiuTrachNhiem: zText(200, 'Phải ghi người hoặc đơn vị chịu trách nhiệm sửa.'),
  doiTacChiuTrachNhiemId: zUuid.nullable().optional(),
  hanSua: zDate,
});
const NoteInput = z.object({ ghiChu: zOptionalText(2000) });
const ConfigInput = z.object({ nhacTruocNgay: z.number().int().min(0).max(60), loaiKhongTuDong: z.array(z.enum(ISSUE_KINDS)).max(ISSUE_KINDS.length), batBuocAnhSauSua: z.boolean() });

const STATUSES = ['MO', 'DA_SUA', 'DONG', 'HUY'] as const;
export const ISSUE_PHOTO = 'SiteIssue';
export const ISSUE_FIX_PHOTO = 'SiteIssueFix';

async function issueOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success ? await scoped.siteIssue.findUnique({ where: { id } }) : null;
  if (!row) throw new NotFoundException('Không tìm thấy tồn tại.');
  return row;
}
type IssueRow = Awaited<ReturnType<typeof issueOr404>>;

@Controller()
export class SiteIssuesController {
  constructor(private readonly prisma: PrismaService) {}

  // M8-6: thầu phụ xem tồn tại giao cho đối tác mình khi dự án bật cờ `thauPhuXemTonTai` (lọc dòng ở src/access/external-access.ts).
  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Get('du-an/:projectId/ton-tai')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('trangThai') status?: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    if (!externalGateOpen(me, projectId, { TU_VAN_GIAM_SAT: null, CHU_DAU_TU: null, THAU_PHU: 'thauPhuXemTonTai' })) throw new ForbiddenException('Dự án chưa mở phần tồn tại hiện trường cho tài khoản của bạn.');
    const at = ngay ? parseInput(zDate, ngay) : today();
    const rows = await scoped.siteIssue.findMany({ where: { projectId, ...(STATUSES.includes(status as (typeof STATUSES)[number]) ? { status: status as (typeof STATUSES)[number] } : {}) }, orderBy: { seq: 'desc' }, take: 1000 });
    // M31-7: nhãn NCR trên danh sách (cùng dạng { id, so } với chi tiết). Không đổi các trường cũ.
    const ncrByIssue = new Map<string, { id: string; so: string }>();
    if (rows.length) {
      const ncrs = await scoped.nonConformance.findMany({ where: { siteIssueId: { in: rows.map((r) => r.id) } }, select: { id: true, number: true, siteIssueId: true } });
      for (const ncr of ncrs) ncrByIssue.set(ncr.siteIssueId, { id: ncr.id, so: ncr.number });
    }
    return rows.map((r) => ({ ...headerView(r), ...dueView(r.dueDate, r.status === 'MO', at), ncr: ncrByIssue.get(r.id) ?? null }));
  }

  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Get('ton-tai/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    return this.view(scoped, me, await issueOr404(scoped, id), ngay ? parseInput(zDate, ngay) : today());
  }

  @Post('du-an/:projectId/ton-tai')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'TON_TAI_MO', projectId);
    const input = parseInput(IssueInput, body);
    await this.assertInput(scoped, projectId, input);
    const created = await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
      const seq = ((await tx.siteIssue.aggregate({ where: { projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const row = await tx.siteIssue.create({ data: { projectId, seq, number: numberOf('TT', seq), ...dataOf(input), createdById: me.userId } });
      await seedPartyStatus(tx, projectId, 'TON_TAI', row.id);
      await writeAudit(tx, { entityType: 'SiteIssue', entityId: row.id, action: 'MO', projectId, userId: me.userId, after: row });
      return row;
    });
    return this.view(scoped, me, await issueOr404(scoped, created.id), today());
  }

  /** Sửa nội dung tồn tại khi còn mở (người mở): mức độ, người chịu trách nhiệm, hạn sửa… Mọi lần sửa đều vào lịch sử. */
  @Put('ton-tai/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await issueOr404(scoped, id);
    requirePermission(me, 'TON_TAI_MO', row.projectId);
    if (row.createdById !== me.userId) throw new ForbiddenException('Chỉ người mở tồn tại mới sửa được nội dung.');
    if (row.status !== 'MO') throw new ConflictException('Chỉ sửa được tồn tại đang mở.');
    const input = parseInput(IssueInput, body);
    await this.assertInput(scoped, row.projectId, input);
    await scoped.$transaction(async (tx) => {
      const saved = await tx.siteIssue.update({ where: { id }, data: dataOf(input) });
      await writeAudit(tx, { entityType: 'SiteIssue', entityId: id, action: 'SUA', projectId: row.projectId, userId: me.userId, before: row, after: saved });
    });
    return this.view(scoped, me, await issueOr404(scoped, id), today());
  }

  /** Báo đã sửa xong, chờ người có quyền kiểm tra và đóng. Mặc định phải có ảnh sau sửa (cấu hình). */
  @Post('ton-tai/:id/da-sua')
  async fixed(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await issueOr404(scoped, id);
    // M31-3: người chịu trách nhiệm xử lý NCR báo đã sửa được dù không có TON_TAI_SUA.
    const ncr = await ncrNumberOfIssue(this.prisma, row.id);
    if (!(ncr && ncr.handlerUserId === me.userId)) requirePermission(me, 'TON_TAI_SUA', row.projectId);
    if (row.status !== 'MO') throw new ConflictException('Chỉ báo đã sửa được với tồn tại đang mở.');
    const { ghiChu } = parseInput(NoteInput, body ?? {});
    await this.assertNcrAnalysis(row.id);
    await this.assertFixPhotos(scoped, row);
    await this.transition(scoped, me, row, 'DA_SUA', { status: 'DA_SUA', fixNote: ghiChu || null, fixedById: me.userId, fixedAt: new Date() }, ghiChu);
    return this.view(scoped, me, await issueOr404(scoped, id), today());
  }

  /**
   * M8-10 (docs/58 mục F.4, G.2; kiểm thử G.4 số 5): thầu phụ tự báo "đã sửa" tồn tại giao cho ĐỐI TÁC MÌNH, khi dự án bật cờ
   * `thauPhuXemTonTai`. Lớp lọc dòng đã thu hẹp về tồn tại giao cho đối tác mình (tồn tại của đối tác khác: 404). Cùng luật ảnh sau sửa
   * như người trong công ty. Cột "nhà thầu" của trạng thái theo bên (nếu dự án theo dõi) chuyển `DANG_XEM` để người trong công ty xác
   * nhận. Thầu phụ không đóng, không trả lại được (các đường dẫn đó không mở cho tài khoản ngoài).
   */
  @ExternalAllowed('THAU_PHU')
  @Post('thau-phu/ton-tai/:id/bao-da-sua')
  async subcontractorFixed(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    if (!me.external) throw new ForbiddenException('Đường dẫn này dành cho tài khoản thầu phụ. Người trong công ty dùng nút "Đã sửa" ở màn hình tồn tại.');
    const scoped = this.prisma.forUser(me);
    const row = await issueOr404(scoped, id);
    if (!hasExternalRole(me, row.projectId, 'THAU_PHU') || !me.partnerId || row.responsiblePartnerId !== me.partnerId) throw new NotFoundException('Không tìm thấy tồn tại.');
    if (!externalGateOpen(me, row.projectId, { THAU_PHU: 'thauPhuXemTonTai' })) throw new ForbiddenException('Dự án chưa mở phần tồn tại hiện trường cho tài khoản thầu phụ.');
    if (row.status !== 'MO') throw new ConflictException('Chỉ báo đã sửa được với tồn tại đang mở.');
    const { ghiChu } = parseInput(NoteInput, body ?? {});
    await this.assertNcrAnalysis(row.id); // M31-3: NCR của đối tác mình — cùng điều kiện phân tích như người trong công ty.
    await this.assertFixPhotos(scoped, row);
    await scoped.$transaction(async (tx) => {
      const changed = await tx.siteIssue.updateMany({ where: { id: row.id, status: 'MO' }, data: { status: 'DA_SUA', fixNote: ghiChu || null, fixedById: me.userId, fixedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Tồn tại vừa được người khác thay đổi. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'SiteIssue', entityId: row.id, action: 'THAU_PHU_BAO_DA_SUA', projectId: row.projectId, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: 'DA_SUA', ghiChu: ghiChu || null } });
    });
    // Trạng thái theo bên chỉ thêm dòng (M27-3). Chỉ khi dự án đang theo dõi cột nhà thầu cho tồn tại này.
    const nhaThau = await this.prisma.partyStatus.findMany({ where: { objectType: 'TON_TAI', objectId: row.id, party: 'NHA_THAU' }, orderBy: { seq: 'desc' }, take: 1 });
    if (nhaThau[0]) {
      await this.prisma.partyStatus.create({ data: { projectId: row.projectId, objectType: 'TON_TAI', objectId: row.id, party: 'NHA_THAU', status: 'DANG_XEM', seq: nhaThau[0].seq + 1, note: 'Thầu phụ báo đã sửa, chờ người trong công ty xác nhận.', updatedById: me.userId } });
    }
    return this.view(scoped, me, await issueOr404(scoped, id), today());
  }

  /** Đóng tồn tại đã sửa đạt. Người mở không tự đóng các loại trong cấu hình (mặc định: tồn tại chất lượng). */
  @Post('ton-tai/:id/dong')
  async close(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await issueOr404(scoped, id);
    requirePermission(me, 'TON_TAI_DONG', row.projectId);
    if (row.status !== 'DA_SUA') throw new ConflictException('Chỉ đóng được tồn tại đã báo sửa xong.');
    await this.assertNotNcr(row.id);
    const config = await fieldworkConfig(this.prisma);
    if (selfCloseBlocked(row.kind, row.createdById, me.userId, config)) throw new ForbiddenException('Người mở không được tự đóng tồn tại loại này (IAM-02). Cần người khác có quyền đóng kiểm tra.');
    const { ghiChu } = parseInput(NoteInput, body ?? {});
    await this.transition(scoped, me, row, 'DONG', { status: 'DONG', closeNote: ghiChu || null, closedById: me.userId, closedAt: new Date() }, ghiChu);
    return this.view(scoped, me, await issueOr404(scoped, id), today());
  }

  /** Trả lại vì sửa chưa đạt: về "mở", phải ghi lý do; hạn sửa giữ nguyên nên quá hạn vẫn bị nhắc. */
  @Post('ton-tai/:id/tra-lai')
  async reject(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await issueOr404(scoped, id);
    requirePermission(me, 'TON_TAI_DONG', row.projectId);
    if (row.status !== 'DA_SUA') throw new ConflictException('Chỉ trả lại được tồn tại đã báo sửa xong.');
    await this.assertNotNcr(row.id);
    const { lyDo } = parseInput(ReasonInput, body);
    await this.transition(scoped, me, row, 'TRA_LAI', { status: 'MO', lastRejectNote: lyDo, reopenCount: row.reopenCount + 1 }, lyDo);
    return this.view(scoped, me, await issueOr404(scoped, id), today());
  }

  /** Hủy tồn tại mở nhầm (người mở), phải ghi lý do; bản ghi và ảnh vẫn giữ. */
  @Post('ton-tai/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await issueOr404(scoped, id);
    requirePermission(me, 'TON_TAI_MO', row.projectId);
    if (row.createdById !== me.userId) throw new ForbiddenException('Chỉ người mở tồn tại mới hủy được.');
    if (row.status !== 'MO') throw new ConflictException('Chỉ hủy được tồn tại đang mở.');
    await this.assertNotNcr(row.id);
    const { lyDo } = parseInput(ReasonInput, body);
    await this.transition(scoped, me, row, 'HUY', { status: 'HUY', cancelReason: lyDo }, lyDo);
    return this.view(scoped, me, await issueOr404(scoped, id), today());
  }

  // ---------------------------------------------------------------- Cấu hình (toàn công ty)

  @Get('cau-hinh/hien-truong')
  async getConfig() {
    return fieldworkConfig(this.prisma);
  }

  @Put('cau-hinh/hien-truong')
  async setConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được cấu hình đề trình, hỏi đáp, tồn tại.');
    const input = parseInput(ConfigInput, body);
    const value = { nhacTruocNgay: input.nhacTruocNgay, loaiKhongTuDong: ISSUE_KINDS.filter((k) => input.loaiKhongTuDong.includes(k)), batBuocAnhSauSua: input.batBuocAnhSauSua };
    const before = await fieldworkConfig(this.prisma);
    await this.prisma.appSetting.upsert({ where: { key: FIELDWORK_SETTING_KEY }, create: { key: FIELDWORK_SETTING_KEY, value }, update: { value } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: FIELDWORK_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    return fieldworkConfig(this.prisma);
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async assertInput(scoped: ScopedPrisma, projectId: string, input: z.infer<typeof IssueInput>): Promise<void> {
    const problems = await linkProblems(scoped, this.prisma, projectId, { wbsNodeId: input.hangMucId, partnerId: input.doiTacChiuTrachNhiemId });
    if (problems.length) throw new BadRequestException({ message: 'Tồn tại chưa hợp lệ.', chiTiet: problems });
  }

  /** M31-3 (docs/64 mục 4.4 bước 1): NCR chưa đủ nguyên nhân, hướng xử lý, biện pháp thì chưa báo đã sửa (kèm danh sách thiếu). */
  private async assertNcrAnalysis(issueId: string): Promise<void> {
    const problem = await ncrFixProblems(this.prisma, issueId);
    if (problem) throw new BadRequestException({ message: problem.message, thieu: problem.thieu });
  }

  /** M31-3 (docs/64 mục 4.4 bước 2): NCR đóng, trả lại chỉ qua "Ghi kiểm tra lại" của mục Chất lượng; không hủy được như tồn tại thường. */
  private async assertNotNcr(issueId: string): Promise<void> {
    const ncr = await ncrNumberOfIssue(this.prisma, issueId);
    if (ncr) throw new ConflictException(`Tồn tại này là ${ncr.number}: đóng hoặc trả lại bằng "Ghi kiểm tra lại" ở mục Chất lượng → NCR.`);
  }

  /** Mặc định phải có ảnh sau sửa của LẦN sửa này (cấu hình): tải lên sau lần bị trả lại gần nhất (nếu có). */
  private async assertFixPhotos(scoped: ScopedPrisma, row: IssueRow): Promise<void> {
    const config = await fieldworkConfig(this.prisma);
    if (!config.batBuocAnhSauSua) return;
    const since = row.reopenCount > 0 ? ((await scoped.auditLog.findFirst({ where: { entityType: 'SiteIssue', entityId: row.id, action: 'TRA_LAI' }, orderBy: { at: 'desc' }, select: { at: true } }))?.at ?? null) : null;
    const photos = await scoped.attachment.count({ where: { entityType: ISSUE_FIX_PHOTO, entityId: row.id, ...(since ? { createdAt: { gt: since } } : {}) } });
    if (photos === 0) throw new BadRequestException('Phải đính kèm ít nhất một ảnh sau sửa rồi mới báo đã sửa được.');
  }

  private async transition(scoped: ScopedPrisma, me: UserContext, row: IssueRow, action: string, data: Record<string, unknown>, note?: string | null): Promise<void> {
    await scoped.$transaction(async (tx) => {
      // Chỉ đổi khi trạng thái chưa bị người khác đổi trước (hai người bấm cùng lúc).
      const changed = await tx.siteIssue.updateMany({ where: { id: row.id, status: row.status }, data });
      if (changed.count !== 1) throw new ConflictException('Tồn tại vừa được người khác thay đổi. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'SiteIssue', entityId: row.id, action, projectId: row.projectId, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: data.status, ghiChu: note || null } });
    });
  }

  private async ncrLabel(issueId: string) {
    const ncr = await ncrNumberOfIssue(this.prisma, issueId);
    return ncr ? { id: ncr.id, so: ncr.number } : null;
  }

  private async view(scoped: ScopedPrisma, me: UserContext, row: IssueRow, at: Date) {
    const names = await userNames(this.prisma, [row.createdById, row.fixedById, row.closedById]);
    const name = (id: string | null) => (id ? (names.get(id) ?? null) : null);
    const config = await fieldworkConfig(this.prisma);
    const [before, after] = await Promise.all([ISSUE_PHOTO, ISSUE_FIX_PHOTO].map((entityType) => scoped.attachment.count({ where: { entityType, entityId: row.id } })));
    return {
      ...headerView(row),
      ...dueView(row.dueDate, row.status === 'MO', at),
      moTa: row.description,
      nguoiMo: name(row.createdById),
      ghiChuSua: row.fixNote, nguoiSua: name(row.fixedById), suaLuc: row.fixedAt,
      lyDoTraLai: row.lastRejectNote,
      ghiChuDong: row.closeNote, nguoiDong: name(row.closedById), dongLuc: row.closedAt,
      lyDoHuy: row.cancelReason,
      soAnh: before, soAnhSauSua: after,
      // Người đang xem có bị cấm tự đóng không — để màn hình báo trước, máy chủ vẫn kiểm tra lại khi đóng.
      nguoiMoKhongTuDong: selfCloseBlocked(row.kind, row.createdById, me.userId, config),
      // M31-3: tồn tại chất lượng đã là NCR → nhãn "NCR" và mở chi tiết ở mục Chất lượng.
      ncr: await this.ncrLabel(row.id),
      lichSu: await historyOf(scoped, this.prisma, 'SiteIssue', row.id),
    };
  }
}

function dataOf(input: z.infer<typeof IssueInput>) {
  return {
    kind: input.loai, severity: input.mucDo, title: input.tieuDe, description: input.moTa || null, location: input.viTri, wbsNodeId: input.hangMucId ?? null,
    responsibleName: input.nguoiChiuTrachNhiem, responsiblePartnerId: input.doiTacChiuTrachNhiemId ?? null, dueDate: input.hanSua,
  };
}

function headerView(r: IssueRow) {
  return {
    id: r.id, projectId: r.projectId, so: r.number, loai: r.kind, mucDo: r.severity, tieuDe: r.title, viTri: r.location, hangMucId: r.wbsNodeId, nguoiChiuTrachNhiem: r.responsibleName, doiTacChiuTrachNhiemId: r.responsiblePartnerId,
    hanSua: r.dueDate, trangThai: r.status, soLanTraLai: r.reopenCount, nguoiMoId: r.createdById, moLuc: r.createdAt,
  };
}
