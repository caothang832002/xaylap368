// M25-1 (docs/58 mục B.3, B.4 số 5, B.5, B.6; kiểm thử B.9 số 1–4, 7):
// Bộ điều khiển danh mục báo cáo dựng sẵn:
// - Danh mục báo cáo theo nhóm (6 nhóm), lọc theo quyền và cấu hình `AppSetting` khóa `baoCao`.
// - Chạy báo cáo qua lớp lọc phạm vi dự án và che cột ở máy chủ (mặc định không lưu).
// - Liên kết nguồn cho từng ô: trả danh sách chứng từ gốc tạo nên số của ô; chứng từ ngoài quyền chỉ hiện số hiệu.
// - Xuất Excel dùng bộ ghi có sẵn (`writeTableXlsx`), ghi nhật ký truy cập nhạy cảm trước khi trả tệp (`AccessLogInterceptor`).
// - Lưu bản báo cáo tùy chọn (`SavedReportRun`, kèm `Attachment` khi có dự án) khi người dùng bấm "Lưu bản này".
// - Không gắn `@ExternalAllowed` trên bất kỳ đường dẫn nào: tài khoản ngoài bị chặn từ cổng AuthGuard (403 — B.9 số 7).

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { z } from 'zod';
import { AccessLogService } from '../access/access-log.service.js';
import { isPermission, type Permission } from '../access/permissions.js';
import { can, type UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { allReports, buildCatalogView, findReport } from './catalog/index.js';
import {
  allowedByRoleConfig,
  REPORT_SETTING_KEY,
  ReportConfigInput,
  reportConfigOf,
  type ReportConfig,
} from './report-config.js';
import { buildReportExcel, REPORT_XLSX_MIME } from './report-excel.js';
import { writeLayoutXlsx } from './report-layout-excel.js';
import { attachScreenLayout, sanitizeLayout } from './report-layout.js';
import { REPORT_GROUPS, type ReportDefinition, type ReportGroupCode } from './report-types.js';

const GROUP_CODES = new Set<string>(REPORT_GROUPS.map((g) => g.ma));

const SaveReportBody = z.object({
  thamSo: z.record(z.string(), z.unknown()).optional(),
  ghiChu: z.string().trim().max(500).nullable().optional(),
});

function parseOpenedPermissions(raw: unknown): Permission[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is Permission => typeof v === 'string' && isPermission(v));
}

function savedRunView(
  run: {
    id: string;
    reportCode: string;
    reportName: string;
    projectId: string | null;
    params: unknown;
    rowCount: number;
    redacted: boolean;
    openedPermissions: unknown;
    attachmentId: string | null;
    fileName: string;
    mimeType: string;
    size: number;
    sha256: string;
    note: string | null;
    createdById: string;
    createdAt: Date;
  },
  creator?: { username: string; fullName: string } | null,
) {
  return {
    id: run.id,
    maBaoCao: run.reportCode,
    tenBaoCao: run.reportName,
    projectId: run.projectId,
    thamSo: run.params,
    soDong: run.rowCount,
    daCheCot: run.redacted,
    quyenCotDaMo: parseOpenedPermissions(run.openedPermissions),
    tepId: run.attachmentId,
    tenTep: run.fileName,
    loaiTep: run.mimeType,
    kichThuoc: run.size,
    sha256: run.sha256,
    ghiChu: run.note,
    nguoiLuuId: run.createdById,
    nguoiLuu: creator ? { tenDangNhap: creator.username, hoTen: creator.fullName } : null,
    luuLuc: run.createdAt,
    duongDanTai: `/bao-cao/da-luu/${run.id}/tai`,
  };
}

/** Kiểm tra `me` có đủ quyền mở bản báo cáo đã lưu (gồm cả các quyền cột nhạy cảm đã mở trong tệp lưu). */
export function canAccessSavedReportRun(
  me: UserContext,
  run: { reportCode: string; projectId: string | null; openedPermissions: unknown },
  config: ReportConfig,
): boolean {
  const report = findReport(run.reportCode);
  if (report) {
    if (!allowedByRoleConfig(me, report.ma, config, run.projectId)) return false;
    if (!report.quyenCan.every((p) => can(me, p, run.projectId))) return false;
  }
  const opened = parseOpenedPermissions(run.openedPermissions);
  return opened.every((p) => can(me, p, run.projectId));
}

@Controller('bao-cao')
export class ReportsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessLog: AccessLogService,
  ) {}

  // ---------------------------------------------------------------- Cấu hình `baoCao`

  @Get('cau-hinh')
  async getConfig(@CurrentUser() me: UserContext) {
    const config = await this.loadConfig();
    const canEdit = can(me, 'NGUOI_DUNG_QUAN_LY', null) || can(me, 'BAO_CAO_MAU_SUA', null);
    return {
      ...config,
      duocSua: canEdit,
      // M32-8b (docs/67 mục 6.10): kèm khai báo cột để màn hình Quản trị → Bố cục báo cáo soạn thứ tự, ẩn cột, nhãn, nhóm tiêu đề.
      baoCaoDangKy: allReports().map((r) => ({
        ma: r.ma,
        ten: r.ten,
        nhom: r.nhom,
        quyenCan: r.quyenCan,
        cot: r.cot.map((c) => ({ ma: c.ma, ten: c.ten, kieu: c.kieu, donVi: c.donVi ?? null, quyenXem: c.quyenXem ?? null, coTong: c.coTong ?? false })),
      })),
    };
  }

  @Put('cau-hinh')
  async updateConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null) && !can(me, 'BAO_CAO_MAU_SUA', null)) {
      throw new ForbiddenException('Chỉ quản trị hoặc người có quyền cấu hình báo cáo toàn công ty mới sửa được cấu hình này.');
    }
    const input = parseInput(ReportConfigInput, body ?? {});
    const before = await this.loadConfig();
    const knownCodes = new Set(allReports().map((r) => r.ma));
    if (input.hienTheoVaiTro) {
      for (const code of Object.keys(input.hienTheoVaiTro)) {
        if (!knownCodes.has(code)) {
          throw new BadRequestException(`Mã báo cáo "${code}" chưa được đăng ký trong hệ thống.`);
        }
      }
    }
    // M32-8 (docs/67 mục 3.5): bố cục chỉ cho báo cáo đã đăng ký; mã cột lạ bị loại khi lưu, không làm hỏng tệp.
    let boCuc = before.boCuc;
    if (input.boCuc !== undefined) {
      boCuc = {};
      for (const [code, layout] of Object.entries(input.boCuc)) {
        const report = findReport(code);
        if (!report) throw new BadRequestException(`Mã báo cáo "${code}" chưa được đăng ký trong hệ thống.`);
        boCuc[code] = sanitizeLayout(layout, report.cot.map((column) => column.ma));
      }
    }
    const next: ReportConfig = {
      hienTheoVaiTro: input.hienTheoVaiTro !== undefined ? input.hienTheoVaiTro : before.hienTheoVaiTro,
      soDongToiDaXuatExcel: input.soDongToiDaXuatExcel ?? before.soDongToiDaXuatExcel,
      boCuc,
      keHoachSxkd: input.keHoachSxkd ? { trangThaiCoHoiDuKien: [...new Set(input.keHoachSxkd.trangThaiCoHoiDuKien)] } : before.keHoachSxkd,
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({
        where: { key: REPORT_SETTING_KEY },
        create: { key: REPORT_SETTING_KEY, value: next as unknown as object },
        update: { value: next as unknown as object },
      });
      await writeAudit(tx, {
        entityType: 'AppSetting',
        entityId: REPORT_SETTING_KEY,
        action: 'SUA',
        projectId: null,
        userId: me.userId,
        before,
        after: next,
      });
    });
    return next;
  }

  // ---------------------------------------------------------------- Danh mục báo cáo

  @Get()
  async catalogRoot(@CurrentUser() me: UserContext, @Query('nhom') nhom?: string, @Query('tim') tim?: string) {
    return this.catalog(me, nhom, tim);
  }

  @Get('danh-muc')
  async catalog(@CurrentUser() me: UserContext, @Query('nhom') nhom?: string, @Query('tim') tim?: string) {
    if (nhom && !GROUP_CODES.has(nhom)) {
      throw new BadRequestException('Nhóm báo cáo không hợp lệ.');
    }
    const config = await this.loadConfig();
    return buildCatalogView(me, config, { nhom: nhom as ReportGroupCode | undefined, tim });
  }

  // ---------------------------------------------------------------- Bản báo cáo đã lưu (SavedReportRun)

  @Get('da-luu')
  async listSaved(
    @CurrentUser() me: UserContext,
    @Query('maBaoCao') reportCode?: string,
    @Query('projectId') projectId?: string,
  ) {
    if (projectId && !zUuid.safeParse(projectId).success) {
      throw new BadRequestException('Mã dự án không hợp lệ.');
    }
    const config = await this.loadConfig();
    const scoped = this.prisma.forUser(me);
    const rows = await scoped.savedReportRun.findMany({
      where: {
        ...(reportCode?.trim() ? { reportCode: reportCode.trim().toUpperCase() } : {}),
        ...(projectId ? { projectId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const visible = rows.filter((r) => canAccessSavedReportRun(me, r, config));
    const userIds = [...new Set(visible.map((r) => r.createdById))];
    const users = userIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, username: true, fullName: true } })
      : [];
    const userMap = new Map(users.map((u) => [u.id, u]));
    return visible.map((r) => savedRunView(r, userMap.get(r.createdById)));
  }

  @Get('da-luu/:id')
  async savedDetail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const { run } = await this.loadSavedRunForUser(me, id);
    const creator = await this.prisma.user.findUnique({ where: { id: run.createdById }, select: { username: true, fullName: true } });
    return savedRunView(run, creator);
  }

  /** Tải tệp Excel của một bản báo cáo đã lưu (kiểm toàn vẹn SHA-256, kiểm quyền cột nhạy cảm, ghi AccessLog qua AccessLogInterceptor). */
  @Get('da-luu/:id/tai')
  async downloadSaved(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    const { run } = await this.loadSavedRunForUser(me, id);
    let content: Buffer;
    try {
      content = await readFile(join(uploadDir(), run.storageKey));
    } catch {
      throw new NotFoundException('Không tìm thấy tệp Excel đã lưu trong kho lưu trữ.');
    }
    if (sha256(content) !== run.sha256) {
      throw new BadRequestException('Tệp báo cáo đã bị thay đổi so với lúc lưu (mã băm không khớp).');
    }
    return new StreamableFile(content, {
      type: run.mimeType,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(run.fileName)}`,
    });
  }

  // ---------------------------------------------------------------- Chạy báo cáo, liên kết nguồn, xuất Excel, lưu bản chạy

  @Get(':ma')
  async run(@CurrentUser() me: UserContext, @Param('ma') code: string, @Query() query: Record<string, unknown>) {
    const { report, config } = await this.requireReport(me, code, query);
    const result = await report.chay({ prisma: this.prisma, scoped: this.prisma.forUser(me), me, config }, query);
    // M32-8b (docs/67 mục 6.10): nhóm MAU_CONG_TY hoặc báo cáo có bố cục lưu — kèm bố cục rút gọn cho bảng tiêu đề nhiều tầng.
    return attachScreenLayout(result, report.nhom, config.boCuc[report.ma] ?? null);
  }

  @Get(':ma/nguon')
  async cellSource(
    @CurrentUser() me: UserContext,
    @Param('ma') code: string,
    @Query() query: Record<string, unknown>,
  ) {
    const dongKey = typeof query.dongKey === 'string' ? query.dongKey.trim() : '';
    const cot = typeof query.cot === 'string' ? query.cot.trim() : '';
    if (!dongKey || !cot) {
      throw new BadRequestException('Cần chỉ rõ dongKey và cot để xem bản ghi nguồn.');
    }
    const { report, config } = await this.requireReport(me, code, query);
    return report.nguonO({ prisma: this.prisma, scoped: this.prisma.forUser(me), me, config }, query, dongKey, cot);
  }

  /**
   * Xuất Excel báo cáo dựng sẵn.
   * Đường dẫn này nằm trong `SENSITIVE_ROUTES` (`bao-cao/:ma/xuat-excel`), nên `AccessLogInterceptor`
   * tự động ghi nhật ký truy cập (`XUAT_NHAY_CAM`) TRƯỚC khi trả tệp cho người gọi (docs/58 mục B.5, B.9 số 4).
   */
  @Get(':ma/xuat-excel')
  async exportExcel(
    @CurrentUser() me: UserContext,
    @Param('ma') code: string,
    @Query() query: Record<string, unknown>,
  ): Promise<StreamableFile> {
    const { report, config } = await this.requireReport(me, code, query);
    const scoped = this.prisma.forUser(me);
    const result = await report.chay({ prisma: this.prisma, scoped, me, config }, query);
    const buffer = await buildReportExcel(result, config.soDongToiDaXuatExcel);
    // M32-9: báo cáo nhiều dự án (projectId trống) — nhật ký thao tác là bản ghi cấp công ty, ghi bằng client không lọc phạm vi
    // (người dùng theo dự án vẫn được ghi nhật ký xuất của chính mình; quyền chạy báo cáo đã kiểm ở trên).
    await writeAudit(result.projectId ? scoped : this.prisma, {
      entityType: 'Report',
      entityId: report.ma,
      action: 'XUAT_EXCEL_BAO_CAO',
      projectId: result.projectId,
      userId: me.userId,
      after: { maBaoCao: report.ma, soDong: result.dong.length, daCheCot: result.daCheCot },
    });
    const stamp = result.chayLuc.toISOString().slice(0, 10);
    const fileName = `bao-cao-${report.ma.toLowerCase()}-${stamp}.xlsx`;
    return new StreamableFile(buffer, {
      type: REPORT_XLSX_MIME,
      disposition: `attachment; filename="${encodeURIComponent(fileName)}"`,
    });
  }

  /**
   * M32-8 (docs/67 mục 4.6): xuất Excel theo bố cục cấu hình `baoCao.boCuc[ma]` (không có thì bố cục mặc định): tiền dạng số,
   * tiêu đề nhiều tầng, nhóm dòng, dòng tổng SUM có giá trị sẵn, khối ký; đọc lại kiểm không ô lỗi trước khi trả.
   * Cột che theo quyền đã bị loại ở tầng truy vấn nên không có trong tệp. Đường dẫn nằm trong `SENSITIVE_ROUTES`
   * (`bao-cao/:ma/xuat-excel-bo-cuc`) nên nhật ký truy cập được ghi trước khi trả tệp.
   */
  @Get(':ma/xuat-excel-bo-cuc')
  async exportLayoutExcel(
    @CurrentUser() me: UserContext,
    @Param('ma') code: string,
    @Query() query: Record<string, unknown>,
  ): Promise<StreamableFile> {
    const { report, config } = await this.requireReport(me, code, query);
    const scoped = this.prisma.forUser(me);
    const result = await report.chay({ prisma: this.prisma, scoped, me, config }, query);
    if (result.dong.length > config.soDongToiDaXuatExcel) {
      throw new BadRequestException(`Báo cáo có ${result.dong.length} dòng, vượt giới hạn xuất Excel tối đa ${config.soDongToiDaXuatExcel} dòng. Hãy thu hẹp tham số lọc.`);
    }
    const buffer = await writeLayoutXlsx(result, config.boCuc[report.ma] ?? null);
    // M32-9: báo cáo nhiều dự án (projectId trống) — nhật ký thao tác là bản ghi cấp công ty, ghi bằng client không lọc phạm vi
    // (người dùng theo dự án vẫn được ghi nhật ký xuất của chính mình; quyền chạy báo cáo đã kiểm ở trên).
    await writeAudit(result.projectId ? scoped : this.prisma, {
      entityType: 'Report',
      entityId: report.ma,
      action: 'XUAT_EXCEL_BAO_CAO',
      projectId: result.projectId,
      userId: me.userId,
      after: { maBaoCao: report.ma, soDong: result.dong.length, daCheCot: result.daCheCot, theoBoCuc: true },
    });
    const stamp = result.chayLuc.toISOString().slice(0, 10);
    const fileName = `bao-cao-${report.ma.toLowerCase()}-theo-mau-${stamp}.xlsx`;
    return new StreamableFile(buffer, {
      type: REPORT_XLSX_MIME,
      disposition: `attachment; filename="${encodeURIComponent(fileName)}"`,
    });
  }

  /** Lưu một bản chạy báo cáo (tùy chọn — chỉ khi người dùng bấm "Lưu bản này", tạo SavedReportRun và Attachment khi có dự án). */
  @Post(':ma/luu')
  async saveRun(
    @CurrentUser() me: UserContext,
    @Param('ma') code: string,
    @Query() query: Record<string, unknown>,
    @Body() body: unknown,
  ) {
    const parsed = parseInput(SaveReportBody, body ?? {});
    const rawParams: Record<string, unknown> = { ...query, ...(parsed.thamSo ?? {}) };
    const { report, config } = await this.requireReport(me, code, rawParams);
    const scoped = this.prisma.forUser(me);
    const result = await report.chay({ prisma: this.prisma, scoped, me, config }, rawParams);
    const buffer = await buildReportExcel(result, config.soDongToiDaXuatExcel);

    const hash = sha256(buffer);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(uploadDir(), storageKey), buffer);

    const stamp = result.chayLuc.toISOString().slice(0, 10);
    const fileName = `bao-cao-${report.ma.toLowerCase()}-${stamp}.xlsx`;
    const runId = randomUUID();

    const saved = await scoped.$transaction(async (tx) => {
      let attachmentId: string | null = null;
      if (result.projectId !== null) {
        const attachment = await tx.attachment.create({
          data: {
            projectId: result.projectId,
            entityType: 'SavedReportRun',
            entityId: runId,
            fileName,
            mimeType: REPORT_XLSX_MIME,
            size: buffer.length,
            sha256: hash,
            storageKey,
            uploadedById: me.userId,
          },
        });
        attachmentId = attachment.id;
      }
      const created = await tx.savedReportRun.create({
        data: {
          id: runId,
          reportCode: result.maBaoCao,
          reportName: result.tenBaoCao,
          projectId: result.projectId,
          params: result.thamSo as object,
          rowCount: result.dong.length,
          redacted: result.daCheCot,
          openedPermissions: result.quyenCotDaMo,
          attachmentId,
          fileName,
          mimeType: REPORT_XLSX_MIME,
          size: buffer.length,
          sha256: hash,
          storageKey,
          note: parsed.ghiChu || null,
          createdById: me.userId,
        },
      });
      await writeAudit(tx, {
        entityType: 'SavedReportRun',
        entityId: created.id,
        action: 'LUU_BAO_CAO',
        projectId: result.projectId,
        userId: me.userId,
        after: { maBaoCao: result.maBaoCao, soDong: result.dong.length, daCheCot: result.daCheCot, sha256: hash, tepId: attachmentId },
      });
      return created;
    });

    if (report.nhomNhayCam) {
      await this.accessLog.record({
        kind: 'XUAT_NHAY_CAM',
        userId: me.userId,
        username: me.username,
        category: report.nhomNhayCam,
        projectId: result.projectId,
        method: 'POST',
        path: `/api/bao-cao/${report.ma}/luu`,
        detail: {
          maBaoCao: report.ma,
          banLuuId: saved.id,
          daCheCot: result.daCheCot,
          quyenCotDaMo: result.quyenCotDaMo,
        },
      });
    }

    return savedRunView(saved, { username: me.username, fullName: me.fullName });
  }

  // ---------------------------------------------------------------- Nội bộ

  private async loadConfig(): Promise<ReportConfig> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: REPORT_SETTING_KEY } });
    return reportConfigOf(row?.value);
  }

  private async requireReport(
    me: UserContext,
    code: string,
    params: Record<string, unknown>,
  ): Promise<{ report: ReportDefinition; config: ReportConfig }> {
    const report = findReport(code);
    if (!report) throw new NotFoundException(`Không tìm thấy báo cáo "${code}".`);
    const config = await this.loadConfig();
    const rawProjectId = typeof params.projectId === 'string' && zUuid.safeParse(params.projectId).success ? params.projectId : null;
    if (!allowedByRoleConfig(me, report.ma, config, rawProjectId)) {
      throw new ForbiddenException('Vai trò của bạn chưa được cấu hình để xem báo cáo này.');
    }
    return { report, config };
  }

  private async loadSavedRunForUser(me: UserContext, id: string) {
    const scoped = this.prisma.forUser(me);
    const run = zUuid.safeParse(id).success ? await scoped.savedReportRun.findUnique({ where: { id } }) : null;
    if (!run) throw new NotFoundException('Không tìm thấy bản báo cáo đã lưu.');
    const config = await this.loadConfig();
    if (!canAccessSavedReportRun(me, run, config)) {
      throw new ForbiddenException('Bạn không có đủ quyền để xem hoặc tải bản báo cáo đã lưu này.');
    }
    return { run, config };
  }
}
