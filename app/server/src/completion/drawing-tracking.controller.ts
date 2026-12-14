// M28-5 (docs/61 mục 3.6, 4.6; kiểm thử M28 số 12): bản vẽ số — danh mục theo hạng mục, người theo dõi, xác nhận đã xem phiên bản mới,
// xem trực tuyến PDF/ảnh và tải tệp có kiểm mã băm, cờ "đã bị thay thế". Dùng lại Drawing, DrawingRevision (M6-2) và quyền BAN_VE_*.
// Không thêm quyền mới: theo dõi và xác nhận dành cho mọi tài khoản nội bộ xem được dự án; xem người theo dõi, danh sách chưa xác nhận
// dành cho người có BAN_VE_DUYET (giám đốc dự án, chỉ huy trưởng). Tài khoản ngoài không dùng các đường dẫn này.
import { createHash } from 'node:crypto';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { projectOr404, userNames } from '../fieldwork/fieldwork-queries.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { DRAWING_ATTACHMENT } from './completion-queries.js';
import { drawingConfig, USE_STATUS_LABELS } from './drawing-tracking.js';
import { canViewOnline, CDE_SETTING_KEY, cdeConfigFrom, DRAWING_RECIPIENT_ROLE_CHOICES, DRAWING_SETTING_KEY, drawingConfigFrom, drawingUseStatus, isDwgLike, type DrawingUseStatus } from './records-calc.js';
import { readStoredFile } from '../attachments/file-store.js';
import { RELEASE_VIEW_MODES, RELEASE_VIEW_SETTING_KEY, releaseViewCheck, releaseViewConfigFrom } from './drawing-release-view.js';

const ConfigInput = z.object({
  nguoiNhanMacDinh: z.array(z.enum(DRAWING_RECIPIENT_ROLE_CHOICES)).max(DRAWING_RECIPIENT_ROLE_CHOICES.length),
  soNgayNhacChuaXacNhan: z.number().int().min(1, 'Số ngày nhắc phải từ 1 đến 60.').max(60, 'Số ngày nhắc phải từ 1 đến 60.'),
});
const CdeConfigInput = z.object({
  batBuocChiaSeTruocPhatHanh: z.boolean({ message: 'Phải chọn có hoặc không.' }).optional(),
  // VC-1d: loại hồ sơ kho M28 đi theo vòng đời thông tin. Gửi thiếu trường nào thì giữ giá trị cũ của trường đó.
  loaiHoSoThietKe: z.array(z.string().trim().regex(/^[A-Z0-9_]{1,40}$/, 'Mã loại hồ sơ chỉ gồm chữ in hoa, số, gạch dưới.')).max(50).optional(),
});
// BV-PDF-1: mức nhắc hay chặn khi phiên bản phát hành chưa có PDF (cấu hình của 368).
const ReleaseViewInput = z.object({ kemBanXemKhiPhatHanh: z.enum(RELEASE_VIEW_MODES, { message: 'Chọn một trong: không nhắc, chỉ nhắc, bắt buộc.' }) });
const FollowInput = z.object({ phamVi: z.enum(['BAN_VE', 'HANG_MUC', 'DU_AN']), banVeId: zUuid.optional(), hangMucId: zUuid.optional() });
const vnDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10).split('-').reverse().join('/') : '');

function internalOnly(me: UserContext): void {
  if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng được chức năng này.');
}

@Controller()
export class DrawingTrackingController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Cấu hình

  @Get('cau-hinh/ban-ve')
  async getConfig(@CurrentUser() me: UserContext) {
    internalOnly(me);
    return { ...(await drawingConfig(this.prisma)), vaiTroCoTheChon: DRAWING_RECIPIENT_ROLE_CHOICES };
  }

  @Put('cau-hinh/ban-ve')
  async setConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được cấu hình bản vẽ số.');
    const input = parseInput(ConfigInput, body);
    const before = await drawingConfig(this.prisma);
    const next = drawingConfigFrom({ nguoiNhanMacDinh: [...new Set(input.nguoiNhanMacDinh)], soNgayNhacChuaXacNhan: input.soNgayNhacChuaXacNhan });
    await this.prisma.appSetting.upsert({ where: { key: DRAWING_SETTING_KEY }, create: { key: DRAWING_SETTING_KEY, value: { ...next } }, update: { value: { ...next } } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: DRAWING_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: next });
    return { ...next, vaiTroCoTheChon: DRAWING_RECIPIENT_ROLE_CHOICES };
  }

  /** VC-1 (docs/74): cấu hình vòng đời thông tin — có bắt buộc qua Chia sẻ trước khi Phát hành (ghi nhận duyệt) không. */
  @Get('cau-hinh/vong-doi-thong-tin')
  async getCdeConfig(@CurrentUser() me: UserContext) {
    internalOnly(me);
    return cdeConfigFrom((await this.prisma.appSetting.findUnique({ where: { key: CDE_SETTING_KEY } }))?.value);
  }

  @Put('cau-hinh/vong-doi-thong-tin')
  async setCdeConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được cấu hình vòng đời thông tin.');
    const input = parseInput(CdeConfigInput, body);
    const before = cdeConfigFrom((await this.prisma.appSetting.findUnique({ where: { key: CDE_SETTING_KEY } }))?.value);
    const next = cdeConfigFrom({ ...before, ...Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)) });
    await this.prisma.appSetting.upsert({ where: { key: CDE_SETTING_KEY }, create: { key: CDE_SETTING_KEY, value: { ...next } }, update: { value: { ...next } } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: CDE_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: next });
    return next;
  }

  /** BV-PDF-1: phiên bản phát hành có phải kèm PDF (hoặc ảnh) xem được trên web không: TAT, NHAC (mặc định), BAT_BUOC. */
  @Get('cau-hinh/ban-ve-phat-hanh')
  async getReleaseViewConfig(@CurrentUser() me: UserContext) {
    internalOnly(me);
    return releaseViewConfigFrom((await this.prisma.appSetting.findUnique({ where: { key: RELEASE_VIEW_SETTING_KEY } }))?.value);
  }

  @Put('cau-hinh/ban-ve-phat-hanh')
  async setReleaseViewConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được cấu hình kèm PDF khi phát hành bản vẽ.');
    const input = parseInput(ReleaseViewInput, body);
    const before = releaseViewConfigFrom((await this.prisma.appSetting.findUnique({ where: { key: RELEASE_VIEW_SETTING_KEY } }))?.value);
    const next = releaseViewConfigFrom(input);
    await this.prisma.appSetting.upsert({ where: { key: RELEASE_VIEW_SETTING_KEY }, create: { key: RELEASE_VIEW_SETTING_KEY, value: { ...next } }, update: { value: { ...next } } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: RELEASE_VIEW_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: next });
    return next;
  }

  // ---------------------------------------------------------------- Danh mục theo hạng mục

  /** Danh mục bản vẽ của dự án: hạng mục → bộ môn → số hiệu; mỗi dòng có bản đang thi công, ngày duyệt, văn bản duyệt, số bản bị thay thế. */
  @Get('du-an/:projectId/ban-ve/danh-muc')
  async catalog(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    internalOnly(me);
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const [drawings, nodes] = await Promise.all([
      scoped.drawing.findMany({ where: { projectId }, include: { revisions: { orderBy: { seq: 'asc' } } }, orderBy: { number: 'asc' }, take: 5000 }),
      scoped.wbsNode.findMany({ where: { projectId }, select: { id: true, code: true, name: true } }),
    ]);
    const node = new Map(nodes.map((n) => [n.id, n]));
    const rows = drawings.map((d) => {
      const status = drawingUseStatus(d.revisions);
      const inUse = d.revisions.find((r) => status.get(r.id)?.trangThai === 'DANG_THI_CONG') ?? null;
      const asBuilt = d.revisions.find((r) => status.get(r.id)?.trangThai === 'HOAN_CONG') ?? null;
      const replaced = d.revisions.filter((r) => status.get(r.id)?.trangThai === 'BI_THAY_THE').length;
      const state: DrawingUseStatus = inUse ? 'DANG_THI_CONG' : asBuilt ? 'HOAN_CONG' : d.revisions.some((r) => r.status === 'NHAP') ? 'NHAP' : d.revisions.length && d.revisions.every((r) => r.status === 'HUY') ? 'HUY' : 'NHAP';
      return {
        hangMucId: d.wbsNodeId, boMon: d.discipline ?? '', id: d.id, soHieu: d.number, ten: d.title, trangThaiSuDung: state, nhanTrangThai: USE_STATUS_LABELS[state],
        banDangThiCong: inUse ? { id: inUse.id, kyHieu: inUse.label, loai: inUse.kind, ngayDuyet: inUse.approvedDate, vanBanDuyet: inUse.approvalRef } : null,
        banHoanCong: asBuilt ? { id: asBuilt.id, kyHieu: asBuilt.label, ngayDuyet: asBuilt.approvedDate, vanBanDuyet: asBuilt.approvalRef } : null,
        soBanBiThayThe: replaced, soBanChoDuyet: d.revisions.filter((r) => r.status === 'NHAP').length,
      };
    });
    const groups = new Map<string | null, typeof rows>();
    for (const r of rows) groups.set(node.has(r.hangMucId ?? '') ? r.hangMucId : null, [...(groups.get(node.has(r.hangMucId ?? '') ? r.hangMucId : null) ?? []), r]);
    const ordered = [...groups.entries()].sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : (node.get(a)!.code).localeCompare(node.get(b)!.code, 'vi', { numeric: true })));
    return {
      soBanVe: rows.length,
      hangMuc: ordered.map(([id, list]) => {
        const byDiscipline = new Map<string, typeof rows>();
        for (const r of list) byDiscipline.set(r.boMon, [...(byDiscipline.get(r.boMon) ?? []), r]);
        return {
          hangMucId: id, ma: id ? node.get(id)!.code : null, ten: id ? node.get(id)!.name : 'Chưa gắn hạng mục',
          boMon: [...byDiscipline.entries()].sort(([a], [b]) => a.localeCompare(b, 'vi')).map(([name, items]) => ({ ten: name || 'Chưa ghi bộ môn', banVe: items.map(({ hangMucId: _h, boMon: _b, ...rest }) => rest) })),
        };
      }),
    };
  }

  // ---------------------------------------------------------------- Người theo dõi

  /** Người theo dõi của dự án (kèm người nhận mặc định theo vai trò). Chỉ người có quyền ghi nhận duyệt hoặc lập bản vẽ xem được danh sách. */
  @Get('du-an/:projectId/ban-ve/theo-doi')
  async listWatchers(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    internalOnly(me);
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    if (!can(me, 'BAN_VE_DUYET', projectId) && !can(me, 'BAN_VE_SUA', projectId)) requirePermission(me, 'BAN_VE_DUYET', projectId);
    const config = await drawingConfig(this.prisma);
    const [rows, assigned] = await Promise.all([
      scoped.drawingWatcher.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' }, take: 5000 }),
      this.prisma.roleAssignment.findMany({ where: { role: { in: config.nguoiNhanMacDinh }, projectId, user: { active: true, external: false } }, select: { userId: true, role: true } }),
    ]);
    const names = await userNames(this.prisma, [...rows.map((r) => r.userId), ...assigned.map((a) => a.userId)]);
    return {
      nguoiTheoDoi: rows.map((r) => ({ id: r.id, nguoiDung: names.get(r.userId) ?? null, nguoiDungId: r.userId, phamVi: r.scopeKey === 'P' ? 'DU_AN' : r.drawingId ? 'BAN_VE' : 'HANG_MUC', banVeId: r.drawingId, hangMucId: r.wbsNodeId, nguon: r.source, luc: r.createdAt })),
      macDinhTheoVaiTro: assigned.map((a) => ({ nguoiDung: names.get(a.userId) ?? null, nguoiDungId: a.userId, vaiTro: a.role, nguon: 'MAC_DINH_VAI_TRO' as const })),
    };
  }

  /** Mình theo dõi một bản vẽ, một hạng mục hoặc cả dự án. Gọi lại không tạo trùng. */
  @Post('du-an/:projectId/ban-ve/theo-doi')
  async follow(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    internalOnly(me);
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const target = await this.resolveTarget(scoped, projectId, parseInput(FollowInput, body));
    const existing = await scoped.drawingWatcher.findFirst({ where: { userId: me.userId, scopeKey: target.scopeKey } });
    if (existing) {
      // Đã có dòng do tải bản cũ thì người dùng bấm theo dõi → chuyển thành tự theo dõi để không bị coi là dòng tự sinh.
      if (existing.source === 'DA_TAI_BAN_CU') await scoped.drawingWatcher.update({ where: { id: existing.id }, data: { source: 'TU_THEO_DOI' } });
      return { theoDoi: true, phamVi: target.phamVi };
    }
    await scoped.$transaction(async (tx) => {
      const created = await tx.drawingWatcher.createMany({ data: [{ projectId, userId: me.userId, scopeKey: target.scopeKey, drawingId: target.drawingId, wbsNodeId: target.wbsNodeId, source: 'TU_THEO_DOI' }], skipDuplicates: true });
      if (created.count === 1) await writeAudit(tx, { entityType: 'DrawingWatcher', entityId: target.scopeKey, action: 'THEO_DOI', projectId, userId: me.userId, after: { phamVi: target.phamVi, khoa: target.scopeKey } });
    });
    return { theoDoi: true, phamVi: target.phamVi };
  }

  /** Bỏ theo dõi của chính mình (dòng tự theo dõi hoặc dòng sinh vì đã tải bản cũ). Người nhận mặc định theo vai trò đổi ở cấu hình, không bỏ ở đây. */
  @Post('du-an/:projectId/ban-ve/bo-theo-doi')
  async unfollow(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    internalOnly(me);
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const target = await this.resolveTarget(scoped, projectId, parseInput(FollowInput, body));
    const removed = await scoped.drawingWatcher.deleteMany({ where: { userId: me.userId, scopeKey: target.scopeKey, projectId } });
    if (removed.count) await writeAudit(scoped, { entityType: 'DrawingWatcher', entityId: target.scopeKey, action: 'BO_THEO_DOI', projectId, userId: me.userId, after: { phamVi: target.phamVi, khoa: target.scopeKey } });
    return { theoDoi: false, phamVi: target.phamVi };
  }

  // ---------------------------------------------------------------- Xác nhận đã xem

  /** Danh sách xác nhận đang chờ của chính mình (để màn hình hiện "bản mới cần xem"). */
  @Get('ban-ve/can-xac-nhan')
  async mine(@CurrentUser() me: UserContext, @Query('duAnId') projectId?: string) {
    internalOnly(me);
    const scoped = this.prisma.forUser(me);
    const acks = await scoped.drawingRevisionAck.findMany({ where: { userId: me.userId, ackedAt: null, ...(projectId && zUuid.safeParse(projectId).success ? { projectId } : {}) }, orderBy: { notifiedAt: 'asc' }, take: 500 });
    const revisions = await scoped.drawingRevision.findMany({ where: { id: { in: acks.map((a) => a.revisionId) } }, select: { id: true, label: true, drawing: { select: { id: true, number: true, title: true } } } });
    const info = new Map(revisions.map((r) => [r.id, r]));
    return acks.flatMap((a) => {
      const r = info.get(a.revisionId);
      return r ? [{ phienBanId: a.revisionId, banVeId: r.drawing.id, soHieu: r.drawing.number, ten: r.drawing.title, kyHieu: r.label, duAnId: a.projectId, thongBaoLuc: a.notifiedAt }] : [];
    });
  }

  /** Bấm "Đã xem" một phiên bản đã duyệt. Người chưa có dòng chờ cũng xác nhận được (tự xem). Gọi lại không đổi thời điểm đã ghi. */
  @Post('ban-ve/phien-ban/:id/da-xem')
  async acknowledge(@CurrentUser() me: UserContext, @Param('id') id: string) {
    internalOnly(me);
    const scoped = this.prisma.forUser(me);
    const revision = zUuid.safeParse(id).success ? await scoped.drawingRevision.findUnique({ where: { id } }) : null;
    if (!revision) throw new NotFoundException('Không tìm thấy phiên bản bản vẽ.');
    if (revision.status !== 'DA_DUYET') throw new ConflictException('Chỉ xác nhận đã xem được phiên bản đã duyệt.');
    const now = new Date();
    await scoped.$transaction(async (tx) => {
      await tx.drawingRevisionAck.createMany({ data: [{ projectId: revision.projectId, drawingId: revision.drawingId, revisionId: id, userId: me.userId, notifiedAt: now }], skipDuplicates: true });
      const changed = await tx.drawingRevisionAck.updateMany({ where: { revisionId: id, userId: me.userId, ackedAt: null }, data: { ackedAt: now } });
      if (changed.count) await writeAudit(tx, { entityType: 'Drawing', entityId: revision.drawingId, action: 'DA_XEM_PHIEN_BAN', projectId: revision.projectId, userId: me.userId, after: { phienBanId: id, ghiChu: revision.label } });
    });
    // Thông báo trong ứng dụng của chính người này về phiên bản này được đánh dấu đã đọc.
    await this.prisma.reminderNotification.updateMany({ where: { userId: me.userId, entityId: id, kind: 'BAN_VE', readAt: null }, data: { readAt: now } });
    return { daXem: true, phienBanId: id };
  }

  /** Danh sách chưa xác nhận đã xem bản mới của dự án — cho giám đốc dự án (người có BAN_VE_DUYET). */
  @Get('du-an/:projectId/ban-ve/chua-xac-nhan')
  async unacknowledged(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    internalOnly(me);
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'BAN_VE_DUYET', projectId);
    const config = await drawingConfig(this.prisma);
    const acks = await scoped.drawingRevisionAck.findMany({ where: { projectId, ackedAt: null }, orderBy: { notifiedAt: 'asc' }, take: 5000 });
    const revisions = await scoped.drawingRevision.findMany({ where: { id: { in: [...new Set(acks.map((a) => a.revisionId))] } }, select: { id: true, label: true, approvedDate: true, drawing: { select: { id: true, number: true, title: true } } } });
    const info = new Map(revisions.map((r) => [r.id, r]));
    const names = await userNames(this.prisma, acks.map((a) => a.userId));
    const now = Date.now();
    const groups = new Map<string, typeof acks>();
    for (const a of acks) groups.set(a.revisionId, [...(groups.get(a.revisionId) ?? []), a]);
    return {
      soNgayNhac: config.soNgayNhacChuaXacNhan,
      phienBan: [...groups.entries()].flatMap(([revisionId, list]) => {
        const r = info.get(revisionId);
        if (!r) return [];
        const oldest = list[0].notifiedAt;
        return [{ phienBanId: revisionId, banVeId: r.drawing.id, soHieu: r.drawing.number, ten: r.drawing.title, kyHieu: r.label, ngayDuyet: r.approvedDate, thongBaoLuc: oldest, quaHan: now - oldest.getTime() >= config.soNgayNhacChuaXacNhan * 86_400_000, chuaXacNhan: list.map((a) => ({ nguoiDungId: a.userId, nguoiDung: names.get(a.userId) ?? null, thongBaoLuc: a.notifiedAt })) }];
      }),
    };
  }

  // ---------------------------------------------------------------- Tệp: danh sách, xem trực tuyến, tải

  /** Tệp của một phiên bản, kèm cờ "đã bị thay thế", cờ xem trực tuyến được và khuyến nghị tải kèm PDF khi chỉ có DWG. */
  @Get('ban-ve/phien-ban/:id/tep')
  async files(@CurrentUser() me: UserContext, @Param('id') id: string) {
    internalOnly(me);
    const scoped = this.prisma.forUser(me);
    const ctx = await this.revisionContext(scoped, id);
    const rows = await scoped.attachment.findMany({ where: { entityType: DRAWING_ATTACHMENT, entityId: id }, orderBy: { createdAt: 'asc' } });
    const warnings: string[] = [];
    if (rows.length && rows.every((f) => isDwgLike(f.fileName))) warnings.push('Phiên bản này chỉ có tệp DWG hoặc DXF (chỉ tải về, không xem trực tuyến được). Nên tải kèm tệp PDF cùng phiên bản.');
    // BV-PDF-1: trạng thái kèm PDF khi phát hành theo cấu hình, để màn hình báo trước khi ghi nhận duyệt.
    const release = releaseViewCheck(rows, releaseViewConfigFrom((await this.prisma.appSetting.findUnique({ where: { key: RELEASE_VIEW_SETTING_KEY } }))?.value));
    return {
      phatHanhThieuBanXem: release.canhBao ? { chan: release.chan, canhBao: release.canhBao } : null,
      ...ctx.flags,
      tep: rows.map((f) => ({ id: f.id, tenTep: f.fileName, loaiTep: f.mimeType, kichThuoc: f.size, maBam: f.sha256, xemTrucTuyen: canViewOnline(f.mimeType), lapLuc: f.createdAt })),
      canhBao: warnings,
    };
  }

  /** Xem trực tuyến (PDF, ảnh): trả tệp xem trong trình duyệt sau khi kiểm mã băm. DWG, DXF và loại khác chỉ tải về. */
  @Get('ban-ve/phien-ban/:id/tep/:tepId/xem')
  async view(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('tepId') fileId: string, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    internalOnly(me);
    const scoped = this.prisma.forUser(me);
    const ctx = await this.revisionContext(scoped, id);
    const file = await this.fileOr404(scoped, id, fileId);
    if (!canViewOnline(file.mimeType)) throw new BadRequestException('Loại tệp này chỉ tải về, không xem trực tuyến được (PDF và ảnh xem được).');
    const content = await this.readVerified(file);
    this.markFlags(res, ctx.flags);
    await this.rememberDownloader(scoped, me, ctx.drawing);
    return new StreamableFile(content, { type: file.mimeType, disposition: `inline; filename*=UTF-8''${encodeURIComponent(file.fileName)}` });
  }

  /** Tải tệp gốc (không đổi). Phiên bản đã bị thay thế thì phải gửi xacNhan=1 mới tải (bấm xác nhận thêm). */
  @Get('ban-ve/phien-ban/:id/tep/:tepId/tai')
  async download(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('tepId') fileId: string, @Res({ passthrough: true }) res: Response, @Query('xacNhan') confirm?: string): Promise<StreamableFile> {
    internalOnly(me);
    const scoped = this.prisma.forUser(me);
    const ctx = await this.revisionContext(scoped, id);
    const file = await this.fileOr404(scoped, id, fileId);
    if (ctx.flags.daBiThayThe && confirm !== '1') throw new ConflictException(`${ctx.flags.canhBaoThayThe} Gửi xacNhan=1 nếu vẫn muốn tải bản cũ.`);
    const content = await this.readVerified(file);
    this.markFlags(res, ctx.flags);
    await this.rememberDownloader(scoped, me, ctx.drawing);
    return new StreamableFile(content, { type: file.mimeType, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}` });
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async resolveTarget(scoped: ScopedPrisma, projectId: string, input: z.infer<typeof FollowInput>) {
    if (input.phamVi === 'DU_AN') return { phamVi: input.phamVi, scopeKey: 'P', drawingId: null as string | null, wbsNodeId: null as string | null };
    if (input.phamVi === 'BAN_VE') {
      if (!input.banVeId) throw new BadRequestException('Phải chọn bản vẽ để theo dõi.');
      if (!(await scoped.drawing.findFirst({ where: { id: input.banVeId, projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy bản vẽ trong dự án.');
      return { phamVi: input.phamVi, scopeKey: `D:${input.banVeId}`, drawingId: input.banVeId, wbsNodeId: null as string | null };
    }
    if (!input.hangMucId) throw new BadRequestException('Phải chọn hạng mục để theo dõi.');
    if (!(await scoped.wbsNode.findFirst({ where: { id: input.hangMucId, projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy hạng mục trong dự án.');
    return { phamVi: input.phamVi, scopeKey: `H:${input.hangMucId}`, drawingId: null as string | null, wbsNodeId: input.hangMucId };
  }

  /** Phiên bản, bản vẽ và cờ "đã bị thay thế" (suy ra từ các phiên bản cùng bản vẽ). */
  private async revisionContext(scoped: ScopedPrisma, id: string) {
    const revision = zUuid.safeParse(id).success ? await scoped.drawingRevision.findUnique({ where: { id } }) : null;
    if (!revision) throw new NotFoundException('Không tìm thấy phiên bản bản vẽ.');
    const all = await scoped.drawingRevision.findMany({ where: { drawingId: revision.drawingId }, select: { id: true, seq: true, kind: true, status: true, label: true, approvedDate: true } });
    const drawing = await scoped.drawing.findUniqueOrThrow({ where: { id: revision.drawingId }, select: { id: true, projectId: true, number: true } });
    const state = drawingUseStatus(all).get(id)!;
    const by = state.thayBoiId ? all.find((r) => r.id === state.thayBoiId) ?? null : null;
    const replaced = state.trangThai === 'BI_THAY_THE';
    const note = replaced && by ? `Bản vẽ ${drawing.number} phiên bản ${revision.label} đã bị thay thế bởi phiên bản ${by.label} ngày ${vnDate(by.approvedDate)}.` : '';
    return {
      drawing,
      flags: { phienBanId: id, kyHieu: revision.label, trangThaiSuDung: state.trangThai, nhanTrangThai: USE_STATUS_LABELS[state.trangThai], daBiThayThe: replaced, thayBoi: by ? { id: by.id, kyHieu: by.label, ngayDuyet: by.approvedDate } : null, canhBaoThayThe: note },
    };
  }

  private async fileOr404(scoped: ScopedPrisma, revisionId: string, fileId: string) {
    const file = zUuid.safeParse(fileId).success ? await scoped.attachment.findFirst({ where: { id: fileId, entityType: DRAWING_ATTACHMENT, entityId: revisionId } }) : null;
    if (!file) throw new NotFoundException('Không tìm thấy tệp của phiên bản này.');
    return file;
  }

  /** Đọc tệp và kiểm mã băm; không khớp thì không trả byte (toàn vẹn). */
  private async readVerified(file: { sha256: string; storageKey: string }): Promise<Buffer> {
    let content: Buffer;
    try {
      content = await readStoredFile(file.storageKey);
    } catch {
      throw new NotFoundException('Không tìm thấy nội dung tệp trong kho lưu trữ.');
    }
    if (createHash('sha256').update(content).digest('hex') !== file.sha256) throw new BadRequestException('Tệp đã bị thay đổi so với lúc tải lên (mã băm không khớp).');
    return content;
  }

  /** Cờ cho bản xem: màn hình đọc tiêu đề này để chồng chữ "ĐÃ BỊ THAY THẾ" lên bản xem (tệp gốc không đổi). */
  private markFlags(res: Response, flags: { daBiThayThe: boolean }): void {
    res.setHeader('X-Ban-Ve-Da-Bi-Thay-The', flags.daBiThayThe ? '1' : '0');
    res.setHeader('Access-Control-Expose-Headers', 'X-Ban-Ve-Da-Bi-Thay-The');
  }

  /** Người mở hoặc tải bản vẽ thành người theo dõi bản vẽ đó (nguồn DA_TAI_BAN_CU) để nhận thông báo khi có bản mới. Đã có dòng thì giữ nguyên. */
  private async rememberDownloader(scoped: ScopedPrisma, me: UserContext, drawing: { id: string; projectId: string }): Promise<void> {
    if (!can(me, 'DU_AN_XEM', drawing.projectId)) return;
    await scoped.drawingWatcher.createMany({ data: [{ projectId: drawing.projectId, userId: me.userId, scopeKey: `D:${drawing.id}`, drawingId: drawing.id, wbsNodeId: null, source: 'DA_TAI_BAN_CU' }], skipDuplicates: true });
  }
}
