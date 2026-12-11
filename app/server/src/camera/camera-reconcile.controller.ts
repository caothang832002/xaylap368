// M24-4 (docs/57 mục 4.4, 5, 4.8; kiểm thử M24 số 7, 8, 9, 12 phần đối chiếu): API đối chiếu camera.
//  - GET  /api/camera/doi-chieu                     danh sách dòng đối chiếu của một dự án (lọc ngày, loại, trạng thái);
//  - POST /api/camera/doi-chieu/chay                tính lại đối chiếu một ngày (quản trị camera) — dùng cho kiểm thử và khi cần tính lại ngay;
//  - POST /api/camera/doi-chieu/:id/giai-thich      người có CAMERA_DOI_CHIEU_XU_LY chọn lý do (danh mục cấu hình) + chữ;
//  - POST /api/camera/doi-chieu/:id/bo-qua          bỏ qua dòng đối chiếu.
// Chỉ cảnh báo: không có đường nào sửa phiếu kho, vé, thẻ chấm công hay ca máy. Mọi số camera ghi nhãn "số camera — tham khảo".
// Phạm vi theo dự án qua lớp lọc; tài khoản ngoài không xem.
// CAM-3: danh sách kèm camera đang cần kiểm tra và cờ canKiemTra trên dòng từ ngày camera bắt đầu cần kiểm tra.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import type { CameraReconciliation } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { cameraConfig } from './camera-config.js';
import { NEEDS_CHECK_NOTE, needsCheckView } from './camera-tamper.js';
import { RECON_AUTO_REASON, RECON_AUTO_REASON_TEXT, RECON_NOTES, reconcileProjectDay } from './camera-reconcile.js';

const ListQuery = z.object({
  duAnId: zUuid,
  tuNgay: zDate.optional(),
  denNgay: zDate.optional(),
  loai: z.enum(['XE_KHO', 'NGUOI_CHAM_CONG', 'MAY_CA_MAY']).optional(),
  trangThai: z.enum(['KHOP', 'CHO_XEM', 'DA_GIAI_THICH', 'BO_QUA']).optional(),
});
const RunInput = z.object({ duAnId: zUuid, ngay: zDate });
const ExplainInput = z.object({ lyDo: z.string().trim().min(1).max(200), ghiChu: z.string().trim().max(1000).optional() }).strict();

const iso = (d: Date) => d.toISOString().slice(0, 10);

function present(row: CameraReconciliation) {
  const reason = row.autoReason ? RECON_AUTO_REASON_TEXT[row.autoReason] ?? row.autoReason : null;
  return {
    id: row.id,
    duAnId: row.projectId,
    ngay: iso(row.day),
    loai: row.kind,
    doiTuong: row.subjectKey,
    tenDoiTuong: row.subjectLabel,
    soCamera: row.cameraValue,
    soHeThong: row.systemValue,
    chuaCoSoLieuHeThong: row.systemValue === null,
    lech: row.diffAbs,
    tyLeLechPhanVan: row.diffBp,
    vuotNguong: row.exceeded,
    trangThai: row.status,
    lyDoTuDong: reason,
    lyDoGiaiThich: row.explanation,
    nguoiXemId: row.explainedById,
    xemLuc: row.explainedAt?.toISOString() ?? null,
    soDaDoiSauGiaiThich: row.changedAfterExplain,
    nhan: `${RECON_NOTES.CHUNG} ${RECON_NOTES[row.kind]}`,
    chiTiet: row.details,
    tinhLuc: row.computedAt.toISOString(),
  };
}

@Controller()
export class CameraReconcileController {
  constructor(private readonly prisma: PrismaService) {}

  private assertView(me: UserContext, projectId: string): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không xem được đối chiếu camera.');
    if (!can(me, 'CAMERA_XEM', projectId)) throw new ForbiddenException('Bạn không có quyền xem đối chiếu camera của dự án này (cần quyền CAMERA_XEM).');
  }

  @Get('camera/doi-chieu')
  async list(@CurrentUser() me: UserContext, @Query() query: unknown) {
    const q = parseInput(ListQuery, query ?? {});
    this.assertView(me, q.duAnId);
    const rows = await this.prisma.forUser(me).cameraReconciliation.findMany({
      where: {
        projectId: q.duAnId,
        ...(q.loai ? { kind: q.loai } : {}),
        ...(q.trangThai ? { status: q.trangThai } : {}),
        ...(q.tuNgay || q.denNgay ? { day: { ...(q.tuNgay ? { gte: q.tuNgay } : {}), ...(q.denNgay ? { lte: q.denNgay } : {}) } } : {}),
      },
      orderBy: [{ day: 'desc' }, { kind: 'asc' }, { subjectKey: 'asc' }],
      take: 500,
    });
    // CAM-3 (docs/75): camera của dự án đang cần kiểm tra (bị che, lệch, mờ) — dòng đối chiếu từ ngày đó trở đi ghi chú cần kiểm tra.
    const today = new Date();
    const needs = await this.prisma.camera.findMany({
      where: { needsCheckKind: { not: null }, periods: { some: { projectId: q.duAnId, fromDate: { lte: today }, OR: [{ toDate: null }, { toDate: { gte: today } }] } } },
      select: { id: true, code: true, name: true, needsCheckKind: true, needsCheckSince: true },
      orderBy: { code: 'asc' },
    });
    const sinceDay = needs.reduce<string | null>((min, c) => {
      const d = c.needsCheckSince ? new Date(c.needsCheckSince.getTime() + 7 * 3_600_000).toISOString().slice(0, 10) : null;
      return d && (!min || d < min) ? d : min;
    }, null);
    return {
      duAnId: q.duAnId,
      nhan: RECON_NOTES.CHUNG,
      cameraCanKiemTra: needs.map((c) => ({ id: c.id, ma: c.code, ten: c.name, ...needsCheckView(c)! })),
      ghiChuCanKiemTra: needs.length ? NEEDS_CHECK_NOTE : null,
      doiChieu: rows.map((r) => ({ ...present(r), canKiemTra: sinceDay !== null && iso(r.day) >= sinceDay })),
      tongKet: {
        khop: rows.filter((r) => r.status === 'KHOP').length,
        choXem: rows.filter((r) => r.status === 'CHO_XEM').length,
        daGiaiThich: rows.filter((r) => r.status === 'DA_GIAI_THICH').length,
        boQua: rows.filter((r) => r.status === 'BO_QUA').length,
      },
    };
  }

  @Post('camera/doi-chieu/chay')
  async run(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(RunInput, body);
    if (!can(me, 'CAMERA_CAU_HINH', null)) throw new ForbiddenException('Chỉ người cấu hình camera chạy được đối chiếu.');
    const project = await this.prisma.project.findUnique({ where: { id: input.duAnId }, select: { id: true } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    return reconcileProjectDay(this.prisma, input.duAnId, input.ngay, await cameraConfig(this.prisma));
  }

  private async load(me: UserContext, id: string): Promise<CameraReconciliation> {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không xem được đối chiếu camera.');
    const row = await this.prisma.forUser(me).cameraReconciliation.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy dòng đối chiếu.');
    if (!can(me, 'CAMERA_DOI_CHIEU_XU_LY', row.projectId)) throw new ForbiddenException('Bạn không có quyền xử lý đối chiếu camera của dự án này (cần quyền CAMERA_DOI_CHIEU_XU_LY).');
    return row;
  }

  @Post('camera/doi-chieu/:id/giai-thich')
  async explain(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(ExplainInput, body);
    const row = await this.load(me, parseInput(zUuid, id));
    const config = await cameraConfig(this.prisma);
    if (!config.lyDoGiaiThichDoiChieu.includes(input.lyDo)) throw new BadRequestException('Lý do không nằm trong danh mục lý do giải thích của cấu hình camera.');
    if (input.lyDo === 'Khác' && !input.ghiChu) throw new BadRequestException('Chọn lý do "Khác" thì cần ghi chữ giải thích.');
    if (row.status !== 'CHO_XEM' && row.status !== 'DA_GIAI_THICH') throw new ConflictException('Chỉ giải thích được dòng đang chờ xem.');
    const explanation = input.ghiChu ? `${input.lyDo}: ${input.ghiChu}` : input.lyDo;
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.cameraReconciliation.update({ where: { id: row.id }, data: { status: 'DA_GIAI_THICH', explanation, explainedById: me.userId, explainedAt: new Date(), changedAfterExplain: false } });
      await writeAudit(tx, { entityType: 'CameraReconciliation', entityId: row.id, action: 'GIAI_THICH', projectId: row.projectId, userId: me.userId, before: { trangThai: row.status, lyDo: row.explanation }, after: { trangThai: 'DA_GIAI_THICH', lyDo: explanation } });
      return present(updated);
    });
  }

  @Post('camera/doi-chieu/:id/bo-qua')
  async skip(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const row = await this.load(me, parseInput(zUuid, id));
    if (row.status === 'BO_QUA') return present(row);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.cameraReconciliation.update({ where: { id: row.id }, data: { status: 'BO_QUA', autoReason: RECON_AUTO_REASON.NGUOI_BO_QUA, explanation: null, explainedById: me.userId, explainedAt: new Date() } });
      await writeAudit(tx, { entityType: 'CameraReconciliation', entityId: row.id, action: 'BO_QUA', projectId: row.projectId, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: 'BO_QUA' } });
      return present(updated);
    });
  }
}
