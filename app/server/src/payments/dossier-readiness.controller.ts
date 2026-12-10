// SX-6 (docs/73): bảng mức sẵn sàng hồ sơ thanh toán — máy chủ tính, giao diện chỉ hiện.
// - Thiếu gì: bộ hồ sơ của kỳ theo danh mục cấu hình M4-3 (PL-03, CHUA-DOI-CHIEU), đúng hàm của trang kỳ thanh toán.
// - Ai đang giữ: người lập (đang lập, đã duyệt chờ gửi), người duyệt cấp hiện tại và người được ủy quyền (chờ duyệt, M14),
//   bên giao thầu của hợp đồng (đã gửi), kế toán chốt (được chấp nhận).
// - Quá hạn: so với ngưỡng cấu hình `mucSanSangHoSo` (mặc định hợp lý, không phải quy định) hoặc hạn thanh toán do kế toán ghi (M5-2).
// - Thời gian duyệt trung bình: trình → duyệt, gửi → được chấp nhận, ngày cuối kỳ → gửi, của các kỳ người xem được thấy.
// Không có số tiền nào trên bảng. Người xem chỉ thấy kỳ của dự án mình có một trong các quyền đọc dưới đây.
import { BadRequestException, Body, Controller, Get, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import type { Permission } from '../access/permissions.js';
import { activeRoleAssignments, waitingUsers, type ApprovalRequestRow } from '../approvals/approval-service.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  averageDays, compareReadiness, defaultReadinessConfig, OPEN_STAGES, READINESS_SETTING_KEY, readinessTiming, STAGE_TEXT, summarize, type ReadinessConfig, type ReadinessStage,
} from './dossier-readiness.js';
import { loadPeriodDossier } from './payment-dossier.controller.js';

/** Quyền đọc bảng: người lập, duyệt, chốt kỳ thanh toán; người xem dòng tiền; người điều hành. */
export const READINESS_READ_PERMISSIONS: readonly Permission[] = ['THANH_TOAN_LAP', 'THANH_TOAN_DUYET', 'THANH_TOAN_CHOT', 'DONG_TIEN_XEM', 'DIEU_HANH_XEM'];

const zDays = z.number().int().min(0).max(3650);
const ReadinessConfigInput = z.object({
  soNgayToiDa: z.object({ NHAP: zDays, CHO_DUYET: zDays, DA_DUYET: zDays, DA_GUI: zDays, DUOC_CHAP_NHAN: zDays }),
  soNgayXetTrungBinh: z.number().int().min(1).max(3650),
});

export async function loadReadinessConfig(prisma: PrismaService): Promise<ReadinessConfig> {
  const value = (await prisma.appSetting.findUnique({ where: { key: READINESS_SETTING_KEY } }))?.value;
  const parsed = ReadinessConfigInput.safeParse(value);
  return parsed.success ? parsed.data : defaultReadinessConfig();
}

/** Số tên người giữ hiện trên một dòng; còn lại ghi số người khác (quản trị toàn công ty cũng duyệt được nên danh sách có thể dài). */
const MAX_NAMES = 5;

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

@Controller()
export class DossierReadinessController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('cau-hinh-muc-san-sang-ho-so')
  async getConfig() {
    return { ...(await loadReadinessConfig(this.prisma)), macDinh: defaultReadinessConfig() };
  }

  /** Cần DU_AN_SUA toàn công ty, có vết. Chỉ đổi ngưỡng tính quá hạn trên bảng, không đổi số liệu hay luồng duyệt. */
  @Put('cau-hinh-muc-san-sang-ho-so')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'DU_AN_SUA', null);
    const before = await loadReadinessConfig(this.prisma);
    const value = parseInput(ReadinessConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: READINESS_SETTING_KEY }, create: { key: READINESS_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: READINESS_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  @Get('muc-san-sang-ho-so')
  async board(@CurrentUser() me: UserContext, @Query('duAnId') projectFilter?: string) {
    if (projectFilter !== undefined && !zUuid.safeParse(projectFilter).success) throw new BadRequestException('Mã dự án không hợp lệ.');
    const scoped = this.prisma.forUser(me);
    const now = new Date();
    const cfg = await loadReadinessConfig(this.prisma);
    const readable = (projectId: string) => READINESS_READ_PERMISSIONS.some((p) => can(me, p, projectId));

    const periods = (
      await scoped.paymentPeriod.findMany({
        where: { status: { in: [...OPEN_STAGES] }, ...(projectFilter ? { projectId: projectFilter } : {}) },
        include: { lines: { orderBy: { sortOrder: 'asc' } }, contract: { select: { id: true, number: true, direction: true, projectId: true, partyAId: true } } },
        orderBy: [{ toDate: 'asc' }, { periodNo: 'asc' }],
      })
    ).filter((p) => readable(p.projectId));

    const projectIds = [...new Set(periods.map((p) => p.projectId))];
    const projects = new Map((await scoped.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, code: true, name: true } })).map((p) => [p.id, p]));
    const partners = new Map((await this.prisma.partner.findMany({ where: { id: { in: [...new Set(periods.map((p) => p.contract.partyAId))] } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));

    // Phiên duyệt đang chạy của các kỳ chờ duyệt: cấp hiện tại, người đang được chờ (kể cả người được ủy quyền hợp lệ).
    const waiting = periods.filter((p) => p.status === 'CHO_DUYET').map((p) => p.id);
    const requests = waiting.length
      ? ((await this.prisma.approvalRequest.findMany({ where: { docType: 'KY_THANH_TOAN', docId: { in: waiting }, status: 'DANG_DUYET' }, include: { steps: true } })) as ApprovalRequestRow[])
      : [];
    const roles = requests.length ? await activeRoleAssignments(this.prisma) : [];
    const holders = new Map<string, { cap: number | null; direct: string[]; delegates: { userId: string; thayCho: string }[]; levelStartedAt: Date }>();
    for (const r of requests) {
      const w = await waitingUsers(this.prisma, r, roles, now);
      // Người có vai trò ở chính dự án đứng trước người có vai trò toàn công ty.
      const local = (u: string) => (roles.some((x) => x.userId === u && x.projectId === r.projectId) ? 0 : 1);
      const direct = [...w.direct].sort((a, b) => local(a) - local(b));
      holders.set(r.docId, { cap: w.level?.cap ?? null, direct, delegates: w.delegates, levelStartedAt: r.levelStartedAt });
    }
    const userIds = new Set<string>();
    for (const p of periods) if (p.createdById) userIds.add(p.createdById);
    for (const h of holders.values()) {
      h.direct.forEach((u) => userIds.add(u));
      h.delegates.forEach((d) => (userIds.add(d.userId), userIds.add(d.thayCho)));
    }
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const nameOf = (id: string | null) => (id ? (names.get(id) ?? null) : null);

    const rows = [];
    for (const p of periods) {
      const stage = p.status as ReadinessStage;
      const dossier = await loadPeriodDossier(this.prisma, scoped, p);
      const h = holders.get(p.id) ?? null;
      const timing = readinessTiming(p, h?.levelStartedAt ?? null, cfg, now);
      const creator = nameOf(p.createdById);
      const held: { vaiTro: string; nguoi: string[] } =
        stage === 'NHAP'
          ? { vaiTro: 'Người lập kỳ', nguoi: creator ? [creator] : [] }
          : stage === 'CHO_DUYET'
            ? {
                vaiTro: h?.cap ? `Người duyệt cấp ${h.cap}` : 'Người duyệt',
                nguoi: [...(h?.direct ?? []).map((u) => nameOf(u)).filter((n): n is string => !!n), ...(h?.delegates ?? []).map((d) => `${nameOf(d.userId) ?? '?'} (thay ${nameOf(d.thayCho) ?? '?'})`)],
              }
            : stage === 'DA_DUYET'
              ? { vaiTro: 'Người lập kỳ (gửi hồ sơ cho bên giao thầu)', nguoi: creator ? [creator] : [] }
              : stage === 'DA_GUI'
                ? { vaiTro: 'Bên giao thầu', nguoi: partners.has(p.contract.partyAId) ? [partners.get(p.contract.partyAId)!] : [] }
                : { vaiTro: 'Kế toán (chốt kỳ)', nguoi: [] };
      const dangGiu = { vaiTro: held.vaiTro, nguoi: held.nguoi.slice(0, MAX_NAMES), soNguoiKhac: Math.max(0, held.nguoi.length - MAX_NAMES) };
      const project = projects.get(p.projectId);
      rows.push({
        kyId: p.id,
        duAn: { id: p.projectId, ma: project?.code ?? null, ten: project?.name ?? null },
        hopDong: { id: p.contract.id, so: p.contract.number, chieu: p.contract.direction },
        soKy: p.periodNo,
        tuNgay: isoDate(p.fromDate),
        denNgay: isoDate(p.toDate),
        trangThai: stage,
        khau: STAGE_TEXT[stage],
        duHoSo: dossier.du,
        thieu: dossier.thieu,
        soTaiLieuBatBuoc: dossier.taiLieu.filter((t) => t.batBuoc && t.trangThai !== 'KHONG_AP_DUNG').length,
        dangGiu,
        batDauGiu: iso(timing.batDauGiu),
        soNgayGiu: timing.soNgayGiu,
        han: isoDate(timing.han),
        nguonHan: timing.nguonHan,
        quaHan: timing.quaHan,
        soNgayQuaHan: timing.soNgayQuaHan,
        timing,
      });
    }
    rows.sort(compareReadiness);

    // Thời gian trung bình: các kỳ (kể cả đã chốt) người xem được thấy, kết thúc khâu trong cửa sổ cấu hình.
    const windowStart = new Date(now.getTime() - cfg.soNgayXetTrungBinh * 86_400_000);
    const history = (
      await scoped.paymentPeriod.findMany({
        where: { status: { not: 'HUY' }, OR: [{ approvedAt: { gte: windowStart } }, { acceptedAt: { gte: windowStart } }, { sentDate: { gte: windowStart } }], ...(projectFilter ? { projectId: projectFilter } : {}) },
        select: { projectId: true, toDate: true, submittedAt: true, approvedAt: true, sentDate: true, acceptedAt: true },
      })
    ).filter((p) => readable(p.projectId));
    const trungBinh = {
      trinhDenDuyet: averageDays(history.map((p) => ({ from: p.submittedAt, to: p.approvedAt })), now, cfg.soNgayXetTrungBinh),
      guiDenChapNhan: averageDays(history.map((p) => ({ from: p.sentDate, to: p.acceptedAt })), now, cfg.soNgayXetTrungBinh),
      cuoiKyDenGui: averageDays(history.map((p) => ({ from: p.toDate, to: p.sentDate })), now, cfg.soNgayXetTrungBinh),
    };

    return {
      ngayTinh: now.toISOString(),
      cauHinh: cfg,
      tongHop: summarize(rows),
      trungBinh,
      ky: rows.map(({ timing: _timing, ...row }) => row),
      ghiChu:
        'Quá hạn tính theo ngưỡng cấu hình của bảng (mặc định hợp lý, không phải quy định) hoặc hạn thanh toán kế toán đã ghi. Danh mục hồ sơ chưa đối chiếu văn bản gốc (PL-03, CHUA-DOI-CHIEU). Thời gian trung bình chỉ để tham khảo.',
    };
  }
}
