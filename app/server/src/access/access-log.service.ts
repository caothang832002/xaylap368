// M8-2 (docs/46 mục M8): ghi nhật ký truy cập — đăng nhập, xem và xuất dữ liệu nhạy cảm, thay đổi quyền.
// Chỉ có hàm THÊM. Không có hàm sửa, xóa; cơ sở dữ liệu cũng chặn UPDATE, DELETE bằng trigger.
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { mergeMap, type Observable } from 'rxjs';
import type { AuthedRequest } from '../auth/auth.guard.js';
import { toAuditJson } from '../common/audit.js';
import { zUuid } from '../common/validation.js';
import type { AccessLogKind } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { findReport } from '../reports/catalog/index.js';
import { externalFeatureOn } from './external-access.js';
import { findSensitiveRoute, type ProjectSource, type SensitiveCategory } from './sensitive-routes.js';
import { can, type UserContext } from './user-context.js';

export interface AccessLogEntry {
  kind: AccessLogKind;
  userId: string | null;
  username: string;
  category?: SensitiveCategory | null;
  projectId?: string | null;
  method?: string | null;
  path?: string | null;
  detail?: unknown;
}

@Injectable()
export class AccessLogService {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AccessLogEntry): Promise<void> {
    await this.prisma.accessLog.create({
      data: {
        kind: entry.kind,
        userId: entry.userId,
        username: entry.username,
        category: entry.category ?? null,
        projectId: entry.projectId ?? null,
        method: entry.method ?? null,
        path: entry.path ?? null,
        detail: toAuditJson(entry.detail),
      },
    });
  }

  /** Thay đổi quyền: tạo, khóa, mở khóa tài khoản; gán, gỡ vai trò; cấp, thu quyền riêng; mời tài khoản ngoài. */
  async recordPermissionChange(actor: UserContext, action: string, target: { id: string; username: string }, detail: Record<string, unknown> = {}, projectId: string | null = null): Promise<void> {
    await this.record({ kind: 'DOI_QUYEN', userId: actor.userId, username: actor.username, projectId, detail: { thaoTac: action, doiTuong: { id: target.id, tenDangNhap: target.username }, ...detail } });
  }

  /** Mã dự án của bản ghi mà đường dẫn nhạy cảm trỏ tới (tra không qua lớp lọc: chỉ lấy mã dự án để ghi nhật ký). */
  async projectOf(source: ProjectSource, params: Record<string, string | undefined>, query: Record<string, unknown> = {}): Promise<string | null> {
    if (source === 'none') return null;
    if (source === 'reportQuery') {
      const qProject = typeof query.projectId === 'string' && zUuid.safeParse(query.projectId).success ? query.projectId : null;
      if (qProject) return qProject;
      const qKho = typeof query.khoId === 'string' && zUuid.safeParse(query.khoId).success ? query.khoId : null;
      if (qKho) return (await this.prisma.warehouse.findUnique({ where: { id: qKho }, select: { projectId: true } }))?.projectId ?? null;
      return null;
    }
    const id = source === 'projectId' ? params.projectId : params.id;
    if (!id || !zUuid.safeParse(id).success) return null;
    switch (source) {
      case 'projectId':
        return id;
      case 'contract':
        return (await this.prisma.contract.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null;
      case 'contractVersion':
        return (await this.prisma.contractVersion.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null;
      case 'paymentPeriod':
        return (await this.prisma.paymentPeriod.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null;
      case 'warehouse':
        return (await this.prisma.warehouse.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null;
      case 'purchaseOrder':
        return (await this.prisma.purchaseOrder.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null;
      case 'quotationRequest':
        return (await this.prisma.quotationRequest.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null;
      case 'quotation':
        return (await this.prisma.quotation.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null;
      case 'periodPlan':
        return (await this.prisma.periodPlan.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null;
      case 'savedReportRun':
        return (await this.prisma.savedReportRun.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null;
    }
  }
}

interface RoutedRequest extends AuthedRequest {
  method: string;
  originalUrl?: string;
  url?: string;
  route?: { path?: string };
  params?: Record<string, string | undefined>;
  query?: Record<string, unknown>;
}

/**
 * Mỗi lần gọi THÀNH CÔNG một đường dẫn trong SENSITIVE_ROUTES ghi một dòng nhật ký truy cập TRƯỚC khi trả dữ liệu:
 * không ghi được nhật ký thì không trả dữ liệu (đóng khi không chắc).
 */
@Injectable()
export class AccessLogInterceptor implements NestInterceptor {
  constructor(private readonly log: AccessLogService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<RoutedRequest>();
    const rule = findSensitiveRoute(request.method, request.route?.path);
    const user = request.user;
    if (!rule || !user) return next.handle();
    return next.handle().pipe(
      mergeMap(async (body: unknown) => {
        const params = request.params ?? {};
        const query = request.query ?? {};
        // M25-1: báo cáo dựng sẵn khai nhóm nhạy cảm riêng trên từng định nghĩa báo cáo (báo cáo không có dữ liệu nhạy cảm thì không ghi).
        let category: SensitiveCategory | null = rule.category;
        let reportCode: string | null = null;
        if (rule.project === 'reportQuery' && params.ma) {
          const report = findReport(params.ma);
          if (report) {
            reportCode = report.ma;
            category = report.nhomNhayCam;
            if (!category) return body;
          }
        }
        const projectId = await this.log.projectOf(rule.project, params, query);
        await this.log.record({
          kind: rule.kind,
          userId: user.userId,
          username: user.username,
          category,
          projectId,
          method: request.method,
          path: (request.originalUrl ?? request.url ?? '').split('?')[0],
          detail: {
            duongDan: rule.path,
            thamSo: params,
            ...(reportCode ? { maBaoCao: reportCode } : {}),
            // Đơn giá giao thầu bị che với người không có quyền (src/access/redaction.ts): ghi rõ lần này có thấy hay không.
            ...(category === 'DON_GIA' && projectId ? { duocXemDonGiaGiaoThau: can(user, 'XEM_DON_GIA_GIAO_THAU', projectId) } : {}),
            ...(reportCode === 'TON_KHO_KY' ? { duocXemGiaKho: can(user, 'KHO_XEM_GIA', projectId) } : {}),
            ...(user.external ? { taiKhoanNgoai: true } : {}),
            // M8-6: thầu phụ ở dự án đã bật cờ thì thấy đơn giá của chính hợp đồng mình — ghi rõ để tra được.
            ...(category === 'DON_GIA' && externalFeatureOn(user, projectId, 'thauPhuXemDonGia') ? { thauPhuXemDonGiaHopDongMinh: true } : {}),
          },
        });
        return body;
      }),
    );
  }
}
