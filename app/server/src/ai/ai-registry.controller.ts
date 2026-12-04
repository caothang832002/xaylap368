// M8-3 (docs/46 mục M8; PL-18 — CHUA-DOI-CHIEU): sổ đăng ký chức năng AI và nhật ký các lần AI đề xuất.
// - Sổ đăng ký: ai trong công ty cũng xem được (minh bạch phần mềm dùng AI ở đâu); sửa phần tự khai cần quyền AI_SO_DANG_KY_SUA
//   toàn công ty (mặc định: quản trị, pháp chế — chờ 368 chốt). Thiếu người giám sát, chưa đánh giá rủi ro thì CHỈ NHẮC, không chặn.
// - Nhật ký AI của dự án: mỗi lần AI đề xuất và người duyệt (đọc từ bảng AiProposal, qua lớp lọc phạm vi dự án).
// Tài khoản ngoài bị chặn từ cổng (không có @ExternalAllowed).
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can } from '../access/user-context.js';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { cameraConfig } from '../camera/camera-config.js';
import { cameraAiMeasurements } from '../camera/camera-safety.js';
import { registeredExternalProviders } from './ai-provider.js';
import { AI_FUNCTIONS, AI_REGISTRY_LEGAL_STATUS, AI_RISK_LABELS, AI_RISK_LEVELS, findAiFunction, registrationGaps, type AiRiskLevel } from './ai-registry.js';

const RegistrationInput = z.object({
  mucRuiRo: z.enum(AI_RISK_LEVELS),
  ghiChuRuiRo: z.string().trim().max(1000).nullable().optional(),
  nguoiGiamSatId: zUuid.nullable(),
});

const PAGE_SIZE = 50;

@Controller()
export class AiRegistryController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('ai/so-dang-ky')
  async list(@CurrentUser() me: UserContext) {
    const rows = await this.prisma.aiFunctionRegistration.findMany();
    const people = await this.prisma.user.findMany({ where: { id: { in: rows.flatMap((r) => (r.supervisorId ? [r.supervisorId] : [])) } }, select: { id: true, fullName: true, active: true } });
    // M8-9: người có quyền sửa sổ cần danh sách để chọn người giám sát (người trong công ty, đang dùng) mà không cần quyền
    // quản lý người dùng. Chỉ mã và họ tên; người không được sửa thì nhận danh sách rỗng.
    const editable = can(me, 'AI_SO_DANG_KY_SUA', null);
    const candidates = editable ? await this.prisma.user.findMany({ where: { active: true, external: false }, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' } }) : [];
    // M24-5 (docs/57 mục 4.9; PL-18): chức năng camera kèm mô hình – phiên bản – giấy phép khai báo và tỷ lệ báo sai đo được.
    const camera = await cameraAiMeasurements(this.prisma, await cameraConfig(this.prisma), new Date());
    return {
      trangThaiDoiChieu: AI_REGISTRY_LEGAL_STATUS,
      ghiChu: 'Mức rủi ro là tự đánh giá nội bộ của 368, không phải kết luận phân loại theo quy định pháp luật về AI.',
      mucRuiRo: AI_RISK_LEVELS.map((ma) => ({ ma, ten: AI_RISK_LABELS[ma] })),
      duocSua: editable,
      ungVienGiamSat: candidates.map((u) => ({ id: u.id, hoTen: u.fullName })),
      nhaCungCapNgoaiDaDangKy: registeredExternalProviders().map((p) => ({ ma: p.code, ten: p.name })),
      chucNang: AI_FUNCTIONS.map((f) => {
        const r = rows.find((x) => x.code === f.ma) ?? null;
        const supervisor = people.find((p) => p.id === r?.supervisorId) ?? null;
        const level = (r?.riskLevel ?? 'CHUA_PHAN_LOAI') as AiRiskLevel;
        return {
          ...f,
          mucRuiRo: level,
          tenMucRuiRo: AI_RISK_LABELS[level] ?? level,
          ghiChuRuiRo: r?.riskNote ?? null,
          dangBat: r?.enabled ?? true,
          nguoiGiamSat: supervisor ? { id: supervisor.id, hoTen: supervisor.fullName, dangHoatDong: supervisor.active } : null,
          capNhatLuc: r?.updatedAt ?? null,
          ...(camera.has(f.ma) ? { soLieuDo: camera.get(f.ma) } : {}),
          canhBao: [...registrationGaps(r), ...(supervisor && !supervisor.active ? ['Người giám sát đã bị khóa tài khoản: cần ghi người khác.'] : [])],
        };
      }),
    };
  }

  /** Ghi phần 368 tự khai của một chức năng AI: mức rủi ro tự đánh giá, người giám sát. Mỗi lần đổi đều ghi vết. */
  @Put('ai/so-dang-ky/:ma')
  async put(@CurrentUser() me: UserContext, @Param('ma') code: string, @Body() body: unknown) {
    requirePermission(me, 'AI_SO_DANG_KY_SUA', null);
    if (!findAiFunction(code)) throw new NotFoundException('Không có chức năng AI này trong phần mềm.');
    const input = parseInput(RegistrationInput, body);
    if (input.nguoiGiamSatId) {
      const supervisor = await this.prisma.user.findUnique({ where: { id: input.nguoiGiamSatId }, select: { active: true, external: true } });
      if (!supervisor) throw new BadRequestException('Không tìm thấy người giám sát.');
      if (supervisor.external) throw new BadRequestException('Người giám sát chức năng AI phải là người trong công ty.');
      if (!supervisor.active) throw new BadRequestException('Người giám sát đang bị khóa tài khoản.');
    }
    const data = { riskLevel: input.mucRuiRo, riskNote: input.ghiChuRuiRo || null, supervisorId: input.nguoiGiamSatId, updatedById: me.userId };
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.aiFunctionRegistration.findUnique({ where: { code } });
      const after = before ? await tx.aiFunctionRegistration.update({ where: { code }, data }) : await tx.aiFunctionRegistration.create({ data: { ...data, code } });
      await writeAudit(tx, { entityType: 'AiFunctionRegistration', entityId: after.id, action: before ? 'SUA' : 'TAO', projectId: null, userId: me.userId, before, after });
    });
    return (await this.list(me)).chucNang.find((f) => f.ma === code);
  }

  /**
   * M22-7 (docs/55 mục 4.7): người giám sát (hoặc người có quyền sửa sổ) bật, tắt từng chức năng AI. Tắt thì nút tương ứng ẩn và API từ chối.
   * Mỗi lần đổi đều ghi vết.
   */
  @Put('ai/so-dang-ky/:ma/dang-bat')
  async setEnabled(@CurrentUser() me: UserContext, @Param('ma') code: string, @Body() body: unknown) {
    if (!findAiFunction(code)) throw new NotFoundException('Không có chức năng AI này trong phần mềm.');
    const input = parseInput(z.object({ dangBat: z.boolean() }).strict(), body);
    const before = await this.prisma.aiFunctionRegistration.findUnique({ where: { code } });
    if (!can(me, 'AI_SO_DANG_KY_SUA', null) && !(before?.supervisorId && before.supervisorId === me.userId)) {
      throw new ForbiddenException('Chỉ người giám sát chức năng hoặc người có quyền sửa sổ đăng ký AI mới bật, tắt được.');
    }
    await this.prisma.$transaction(async (tx) => {
      const after = before ? await tx.aiFunctionRegistration.update({ where: { code }, data: { enabled: input.dangBat, updatedById: me.userId } }) : await tx.aiFunctionRegistration.create({ data: { code, enabled: input.dangBat, updatedById: me.userId } });
      await writeAudit(tx, { entityType: 'AiFunctionRegistration', entityId: after.id, action: input.dangBat ? 'BAT' : 'TAT', projectId: null, userId: me.userId, before, after });
    });
    return (await this.list(me)).chucNang.find((f) => f.ma === code);
  }

  /**
   * Nhật ký AI của dự án: mỗi lần AI đề xuất, ai yêu cầu, có gửi ra dịch vụ ngoài không, ai đã duyệt. Văn bản đầu vào có thể chứa
   * tên người nên chỉ người có quyền cấu hình AI của dự án hoặc quyền sổ đăng ký AI toàn công ty xem được.
   */
  @Get('du-an/:projectId/ai/nhat-ky')
  async log(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('chucNang') feature?: string, @Query('trang') pageText?: string) {
    const scoped = this.prisma.forUser(me);
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    if (!can(me, 'AI_SO_DANG_KY_SUA', null)) requirePermission(me, 'AI_CAU_HINH_SUA', projectId);
    const page = Math.max(1, Number.parseInt(pageText ?? '1', 10) || 1);
    const where = { projectId, ...(feature ? { feature } : {}) };
    const [total, rows] = await Promise.all([
      scoped.aiProposal.count({ where }),
      scoped.aiProposal.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    ]);
    const people = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => [r.requestedById, ...(r.reviewedById ? [r.reviewedById] : [])]))] } }, select: { id: true, fullName: true } });
    const name = (id: string | null) => people.find((p) => p.id === id)?.fullName ?? null;
    return {
      tong: total,
      trang: page,
      soDongMoiTrang: PAGE_SIZE,
      dong: rows.map((r) => ({
        deXuatId: r.id,
        chucNang: r.feature,
        tenChucNang: findAiFunction(r.feature)?.ten ?? r.feature,
        nhaCungCap: r.providerCode,
        goiRaNgoai: r.external,
        luc: r.createdAt,
        nguoiYeuCau: name(r.requestedById),
        vanBanDauVao: r.inputText,
        banAiDeXuat: r.output,
        nhatKyId: r.diaryId,
        daDuyet: r.reviewedAt !== null,
        nguoiDuyet: name(r.reviewedById),
        duyetLuc: r.reviewedAt,
        banNguoiDuyet: r.reviewed,
      })),
    };
  }
}
