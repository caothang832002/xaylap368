// AI-3 (docs/75 mục AI-3): gợi ý loại lỗi từ ảnh hiện trường. Mọi truy vấn qua PrismaService.forUser(me) (IAM-01).
//  GET  /api/du-an/:projectId/ai/goi-y-loai-loi              nút có hiện không (có nhà cung cấp dùng được cho dự án này)
//  POST /api/du-an/:projectId/ai/goi-y-loai-loi              { nguon: 'ANH_360', anhId, xPhanVan?, yPhanVan?, nhom? }
//                                                            | { nguon: 'TAI_LEN', anh (base64), nhom? } → tối đa 3 nhãn + độ tin cậy
//  POST /api/ai/goi-y-loai-loi/:id/chon                      { ma: string | null } người bấm gợi ý chọn một nhãn hoặc bỏ qua (một lần)
//  GET  /api/ai/goi-y-loai-loi/thong-ke?tu=&den=             tỷ lệ được chọn theo nhãn (người cấu hình AI)
//  GET|PUT /api/ai/goi-y-loai-loi/cau-hinh                   danh mục nhãn lỗi (sửa: AI_CAU_HINH_SUA toàn công ty)
// Không lưu ảnh. PL-17: ảnh chỉ rời máy chủ khi dự án bật cho phép gửi ra ngoài và nhà cung cấp là bản ngoài.
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { readStoredFile } from '../attachments/file-store.js';
import { detectContent } from '../doc-store/file-check.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  PHOTO_LABEL_GROUPS,
  PHOTO_LABEL_SETTING_KEY,
  DEFAULT_PHOTO_LABEL_CONFIG,
  PhotoLabelConfigInput,
  photoLabelConfig,
  pickSuggestions,
  resolvePhotoLabelProvider,
} from './photo-label.js';

/** Quyền được bấm gợi ý: người lập tồn tại, phiếu chất lượng, kiểm tra an toàn hoặc báo sự cố ở dự án. */
const SUGGEST_PERMISSIONS = ['TON_TAI_MO', 'CHAT_LUONG_LAP', 'KIEM_TRA_AN_TOAN_LAP', 'SU_CO_BAO'] as const;
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const zBp = z.number().int().min(0).max(10_000);

const SuggestInput = z.discriminatedUnion('nguon', [
  z.object({ nguon: z.literal('ANH_360'), anhId: zUuid, xPhanVan: zBp.optional(), yPhanVan: zBp.optional(), nhom: z.enum(PHOTO_LABEL_GROUPS).nullable().optional() }).strict(),
  z.object({ nguon: z.literal('TAI_LEN'), anh: z.string().min(16).max(Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 8), nhom: z.enum(PHOTO_LABEL_GROUPS).nullable().optional() }).strict(),
]);
const ChooseInput = z.object({ ma: z.string().trim().min(1).max(40).nullable() }).strict();
const StatsQuery = z.object({ tu: zDate.optional(), den: zDate.optional() });

type StoredLabel = { ma: string; nhom: string; doTinCayBp: number };

@Controller()
export class PhotoLabelController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/ai/goi-y-loai-loi')
  async status(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    const provider = resolvePhotoLabelProvider(await this.allowExternal(scoped, projectId), await photoLabelConfig(this.prisma));
    const allowed = SUGGEST_PERMISSIONS.some((p) => can(me, p, projectId));
    return {
      coSan: Boolean(provider) && allowed,
      nhaCungCap: provider ? { ma: provider.code, ten: provider.name, goiRaNgoai: provider.external } : null,
      ghiChu: 'Máy chỉ gợi ý; người dùng chọn hoặc bỏ qua, máy không tự điền.',
    };
  }

  @Post('du-an/:projectId/ai/goi-y-loai-loi')
  async suggest(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    if (!SUGGEST_PERMISSIONS.some((p) => can(me, p, projectId))) throw new ForbiddenException('Bạn không có quyền lập tồn tại, phiếu chất lượng hay kiểm tra an toàn ở dự án này.');
    const input = parseInput(SuggestInput, body);
    const config = await photoLabelConfig(this.prisma);
    const provider = resolvePhotoLabelProvider(await this.allowExternal(scoped, projectId), config);
    if (!provider) throw new ServiceUnavailableException('Chưa có bộ gợi ý loại lỗi từ ảnh cho dự án này.');

    let bytes: Buffer;
    let photoId: string | null = null;
    let diem: { xPhanVan: number; yPhanVan: number } | null = null;
    if (input.nguon === 'ANH_360') {
      const photo = await scoped.sitePhoto360.findUnique({ where: { id: input.anhId } });
      if (!photo || photo.projectId !== projectId) throw new NotFoundException('Không tìm thấy ảnh 360 của dự án.');
      bytes = await readStoredFile(photo.storageKey);
      photoId = photo.id;
      if (input.xPhanVan !== undefined && input.yPhanVan !== undefined) diem = { xPhanVan: input.xPhanVan, yPhanVan: input.yPhanVan };
    } else {
      const raw = input.anh.replace(/^data:image\/(?:jpeg|png);base64,/, '');
      bytes = Buffer.from(raw, 'base64');
      if (bytes.length === 0 || bytes.length > MAX_UPLOAD_BYTES) throw new BadRequestException('Ảnh gửi kèm phải là JPEG hoặc PNG, không quá 6 MB.');
    }
    const content = detectContent(bytes);
    if (content !== 'JPEG' && content !== 'PNG') throw new BadRequestException('Ảnh gửi kèm phải là JPEG hoặc PNG, không quá 6 MB.');

    const labels = input.nhom ? config.nhan.filter((l) => l.nhom === input.nhom) : config.nhan;
    let scores;
    try {
      scores = await provider.classifyPhoto({ anh: bytes, kieu: content === 'PNG' ? 'image/png' : 'image/jpeg', diem }, labels);
    } catch {
      throw new ServiceUnavailableException('Bộ gợi ý loại lỗi đang lỗi, thử lại sau hoặc chọn loại lỗi bằng tay.');
    }
    const picked = pickSuggestions(scores, config, input.nhom ?? null);
    const row = await scoped.photoLabelSuggestion.create({
      data: {
        projectId,
        source: input.nguon,
        photoId,
        providerCode: provider.code,
        labels: picked.map((l) => ({ ma: l.ma, nhom: l.nhom, doTinCayBp: l.doTinCayBp })),
        createdById: me.userId,
      },
    });
    return {
      goiYId: row.id,
      nhaCungCap: { ma: provider.code, ten: provider.name, goiRaNgoai: provider.external },
      nhan: picked.map((l) => ({ ma: l.ma, ten: l.ten, nhom: l.nhom, doTinCayBp: l.doTinCayBp })),
      ghiChu: picked.length ? 'Gợi ý của máy — hãy xem ảnh rồi chọn hoặc bỏ qua.' : 'Máy chưa nhận ra loại lỗi nào đủ tin cậy. Hãy chọn bằng tay.',
    };
  }

  @Post('ai/goi-y-loai-loi/:id/chon')
  async choose(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = zUuid.safeParse(id).success ? await scoped.photoLabelSuggestion.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy lần gợi ý.');
    if (row.createdById !== me.userId) throw new ForbiddenException('Chỉ người bấm gợi ý mới chọn được.');
    if (row.decidedAt) throw new BadRequestException('Lần gợi ý này đã chọn hoặc bỏ qua.');
    const input = parseInput(ChooseInput, body);
    const offered = (row.labels as StoredLabel[]).map((l) => l.ma);
    if (input.ma !== null && !offered.includes(input.ma)) throw new BadRequestException('Chỉ chọn được một trong các nhãn máy đã gợi ý.');
    const updated = await scoped.photoLabelSuggestion.update({ where: { id }, data: { chosenCode: input.ma, decidedAt: new Date() } });
    return { goiYId: updated.id, daChon: updated.chosenCode, luc: updated.decidedAt };
  }

  @Get('ai/goi-y-loai-loi/thong-ke')
  async stats(@CurrentUser() me: UserContext, @Query() query: unknown) {
    if (!canAnywhere(me, 'AI_CAU_HINH_SUA')) throw new ForbiddenException('Bạn không có quyền xem thống kê gợi ý (cần quyền AI_CAU_HINH_SUA).');
    const q = parseInput(StatsQuery, query ?? {});
    const scoped = this.prisma.forUser(me);
    const createdAt = { ...(q.tu ? { gte: new Date(`${q.tu}T00:00:00+07:00`) } : {}), ...(q.den ? { lt: new Date(new Date(`${q.den}T00:00:00+07:00`).getTime() + 86_400_000) } : {}) };
    const rows = await scoped.photoLabelSuggestion.findMany({ where: Object.keys(createdAt).length ? { createdAt } : {}, select: { labels: true, chosenCode: true, decidedAt: true }, take: 50_000 });
    return { ...photoLabelStats(rows, await photoLabelConfig(this.prisma)), tu: q.tu ?? null, den: q.den ?? null };
  }

  @Get('ai/goi-y-loai-loi/cau-hinh')
  async getConfig() {
    return { ...(await photoLabelConfig(this.prisma)), macDinh: DEFAULT_PHOTO_LABEL_CONFIG };
  }

  @Put('ai/goi-y-loai-loi/cau-hinh')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'AI_CAU_HINH_SUA', null);
    const before = await photoLabelConfig(this.prisma);
    const value = parseInput(PhotoLabelConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: PHOTO_LABEL_SETTING_KEY }, create: { key: PHOTO_LABEL_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: PHOTO_LABEL_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  private async allowExternal(scoped: ScopedPrisma, projectId: string): Promise<boolean> {
    const setting = await scoped.projectAiSetting.findUnique({ where: { projectId } });
    return setting?.allowExternal ?? false;
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }
}

/** Thống kê theo nhãn: số lần được gợi ý, số lần được chọn, tỷ lệ chọn (phần vạn, làm tròn xuống); cộng số lần bỏ qua, chưa quyết. */
export function photoLabelStats(rows: { labels: unknown; chosenCode: string | null; decidedAt: Date | null }[], config: { nhan: { ma: string; ten: string; nhom: string }[] }) {
  const byCode = new Map<string, { goiY: number; chon: number }>();
  let boQua = 0;
  let chuaQuyet = 0;
  for (const r of rows) {
    for (const l of (Array.isArray(r.labels) ? r.labels : []) as StoredLabel[]) {
      const cur = byCode.get(l.ma) ?? { goiY: 0, chon: 0 };
      cur.goiY += 1;
      byCode.set(l.ma, cur);
    }
    if (r.chosenCode) {
      const cur = byCode.get(r.chosenCode) ?? { goiY: 0, chon: 0 };
      cur.chon += 1;
      byCode.set(r.chosenCode, cur);
    } else if (r.decidedAt) boQua += 1;
    else chuaQuyet += 1;
  }
  const names = new Map(config.nhan.map((l) => [l.ma, l]));
  const nhan = [...byCode.entries()]
    .map(([ma, v]) => ({ ma, ten: names.get(ma)?.ten ?? `${ma} (đã xóa khỏi danh mục)`, nhom: names.get(ma)?.nhom ?? null, soLanGoiY: v.goiY, soLanDuocChon: v.chon, tyLeChonBp: v.goiY ? Math.floor((v.chon * 10_000) / v.goiY) : 0 }))
    .sort((a, b) => b.soLanGoiY - a.soLanGoiY || a.ma.localeCompare(b.ma));
  return { tongLanGoiY: rows.length, boQua, chuaQuyet, nhan };
}
