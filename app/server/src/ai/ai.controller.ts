// M2-4 (docs/41 mục 3, "AI"; PL-18, PL-17): AI đề xuất tách lời nói thành dòng công việc, khối lượng, sự việc.
// - AI CHỈ ĐỀ XUẤT: kết quả trả về cho người lập đưa vào NHÁP, mỗi dòng gắn nhãn "AI đề xuất" cho tới khi người lập
//   chấp nhận hoặc sửa. Dòng còn nhãn thì không gửi xác nhận được (kiểm ở diary.controller.ts).
// - Lưu vết: mỗi lần đề xuất ghi một bản AiProposal (đầu vào, bản AI đề xuất); khi gửi xác nhận nhật ký thì ghi thêm
//   bản người duyệt. Bản AI đề xuất không bị sửa.
// - PL-17: dự án chưa bật cấu hình cho phép thì không gửi dữ liệu ra dịch vụ ngoài; mặc định tắt.
// CHUA-DOI-CHIEU: PL-17, PL-18 chưa đối chiếu văn bản gốc (docs/10).
import { Body, Controller, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { contractQuantities } from '../diary/diary-queries.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { hrDataMentioned } from '../personnel/hr-ai-guard.js';
import { LOCAL_RULE_PROVIDER, registeredExternalProviders, resolveAiProvider, type AiProvider, type DiaryProposal } from './ai-provider.js';

export const AI_FEATURE_DIARY_SPLIT = 'NHAT_KY_TACH_LOI_NOI';
export const AI_LABEL = 'AI đề xuất';

const ProposeInput = z.object({
  vanBan: z.string().trim().min(1, 'Cần có lời nói hoặc ghi chú để AI tách.').max(5000, 'Đoạn văn quá dài (tối đa 5000 ký tự).'),
  hopDongId: zUuid.nullable().optional(),
  ngay: zDate.optional(),
});

const SettingInput = z.object({ choPhepGuiRaNgoai: z.boolean() });

@Controller()
export class AiController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('du-an/:projectId/nhat-ky/ai/de-xuat')
  async proposeDiary(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'NHAT_KY_LAP', projectId);
    const input = parseInput(ProposeInput, body);

    let boqLines: { lineKey: string; code: string | null; description: string; unit: string | null }[] = [];
    if (input.hopDongId) {
      const contract = await scoped.contract.findUnique({ where: { id: input.hopDongId }, select: { projectId: true } });
      // Chỉ lấy mã, nội dung, đơn vị của dòng BOQ; không lấy đơn giá.
      if (contract?.projectId === projectId) boqLines = (await contractQuantities(scoped, input.hopDongId, input.ngay ?? today())).lines.map((l) => ({ lineKey: l.lineKey, code: l.code, description: l.description, unit: l.unit }));
    }
    const wbsNodes = await scoped.wbsNode.findMany({ where: { projectId }, select: { id: true, name: true } });

    // PL-17: chỉ dùng nhà cung cấp ngoài khi dự án đã bật cho phép.
    // M19-1 (docs/52 mục 4.1; TC-PL-016): có dữ liệu hồ sơ nhân viên trong nội dung thì luôn dùng bản nội bộ.
    const setting = await scoped.projectAiSetting.findUnique({ where: { projectId } });
    const allowExternal = setting?.allowExternal ?? false;
    const coDuLieuNhanSu = allowExternal ? await hrDataMentioned(this.prisma, input.vanBan) : false;
    let provider: AiProvider = resolveAiProvider(allowExternal, { coDuLieuNhanSu });
    let proposal: DiaryProposal;
    let note: string | null = coDuLieuNhanSu ? 'Nội dung có dữ liệu hồ sơ nhân viên nên không gửi ra dịch vụ ngoài; đã dùng bản tách câu nội bộ.' : null;
    try {
      proposal = await provider.proposeDiary(input.vanBan, { boqLines, wbsNodes });
    } catch {
      // Dịch vụ ngoài lỗi: quay về bản nội bộ để người lập vẫn làm việc được.
      note = `Không gọi được "${provider.name}"; đã dùng bản tách câu nội bộ.`;
      provider = LOCAL_RULE_PROVIDER;
      proposal = await provider.proposeDiary(input.vanBan, { boqLines, wbsNodes });
    }

    const saved = await scoped.$transaction(async (tx) => {
      const row = await tx.aiProposal.create({
        data: { projectId, feature: AI_FEATURE_DIARY_SPLIT, providerCode: provider.code, external: provider.external, requestedById: me.userId, inputText: input.vanBan, output: JSON.parse(JSON.stringify(proposal)) },
      });
      await writeAudit(tx, { entityType: 'AiProposal', entityId: row.id, action: 'AI_DE_XUAT', projectId, userId: me.userId, after: { chucNang: AI_FEATURE_DIARY_SPLIT, nhaCungCap: provider.code, goiRaNgoai: provider.external, soCongViec: proposal.congViec.length, soSuViec: proposal.suViec.length } });
      return row;
    });

    return {
      deXuatId: saved.id,
      nhan: AI_LABEL,
      nhaCungCap: { ma: provider.code, ten: provider.name, goiRaNgoai: provider.external },
      ghiChu: note,
      ...proposal,
    };
  }

  /** Vết AI của một nhật ký: bản AI đề xuất và bản người lập đã duyệt (ghi khi gửi xác nhận). */
  @Get('nhat-ky/:id/ai')
  async diaryTrail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const diary = zUuid.safeParse(id).success ? await scoped.siteDiary.findUnique({ where: { id }, select: { id: true, status: true, authorId: true } }) : null;
    if (!diary || (diary.status === 'NHAP' && diary.authorId !== me.userId)) throw new NotFoundException('Không tìm thấy nhật ký.');
    const rows = await scoped.aiProposal.findMany({ where: { diaryId: id }, orderBy: { createdAt: 'asc' } });
    return rows.map((r) => ({
      deXuatId: r.id,
      chucNang: r.feature,
      nhaCungCap: r.providerCode,
      goiRaNgoai: r.external,
      luc: r.createdAt,
      vanBanDauVao: r.inputText,
      banAiDeXuat: r.output,
      banNguoiDuyet: r.reviewed,
      nguoiDuyetId: r.reviewedById,
      duyetLuc: r.reviewedAt,
    }));
  }

  @Get('du-an/:projectId/ai/cau-hinh')
  async getSetting(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    const setting = await scoped.projectAiSetting.findUnique({ where: { projectId } });
    return this.settingView(setting?.allowExternal ?? false);
  }

  /** PL-17: bật, tắt cho phép gửi dữ liệu của dự án ra dịch vụ AI ngoài. Mặc định tắt; mỗi lần đổi đều ghi vết. */
  @Put('du-an/:projectId/ai/cau-hinh')
  async putSetting(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AI_CAU_HINH_SUA', projectId);
    const input = parseInput(SettingInput, body);
    return scoped.$transaction(async (tx) => {
      const before = await tx.projectAiSetting.findUnique({ where: { projectId } });
      const data = { allowExternal: input.choPhepGuiRaNgoai, updatedById: me.userId };
      const after = before ? await tx.projectAiSetting.update({ where: { projectId }, data }) : await tx.projectAiSetting.create({ data: { ...data, projectId } });
      await writeAudit(tx, { entityType: 'ProjectAiSetting', entityId: after.id, action: before ? 'SUA' : 'TAO', projectId, userId: me.userId, before, after });
      return this.settingView(after.allowExternal);
    });
  }

  private settingView(allowExternal: boolean) {
    const provider = resolveAiProvider(allowExternal);
    return {
      choPhepGuiRaNgoai: allowExternal,
      nhaCungCapDangDung: { ma: provider.code, ten: provider.name, goiRaNgoai: provider.external },
      nhaCungCapNgoaiDaDangKy: registeredExternalProviders().map((p) => ({ ma: p.code, ten: p.name })),
    };
  }

  private async ensureProject(scoped: ScopedPrisma, projectId: string): Promise<void> {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }
}
