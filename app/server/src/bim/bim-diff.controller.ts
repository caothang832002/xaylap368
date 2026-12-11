// VC-8 (docs/74): so sánh hai phiên bản mô hình IFC của cùng dự án — cấu kiện thêm, bớt, đổi (loại, tên, kích thước, vị trí, khối lượng,
// thuộc tính). Chỉ đọc, không lưu kết quả. Mọi truy vấn qua PrismaService.forUser(me) (IAM-01); tài khoản ngoài bị chặn mặc định.
//  GET /api/mo-hinh/:id/so-sanh?voi=:idBanTruoc   (không ghi `voi` thì lấy bản liền trước trong cùng chuỗi phiên bản)
import { BadRequestException, Controller, Get, NotFoundException, Param, PayloadTooLargeException, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { readStoredFile } from '../attachments/file-store.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { diffIfcModels, DIFF_DISCLAIMER, DIFF_TOLERANCE_MM } from './ifc-diff.js';

/** Tệp lớn hơn mức này không so sánh trên máy chủ (tốn bộ nhớ, chậm). */
export const DIFF_MAX_BYTES = 80 * 1024 * 1024;
const DiffQuery = z.object({ voi: zUuid.optional(), dungSaiMm: z.coerce.number().int().min(0).max(1000).optional() });

@Controller()
export class BimDiffController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('mo-hinh/:id/so-sanh')
  async compare(@CurrentUser() me: UserContext, @Param('id') id: string, @Query() query: unknown) {
    const q = parseInput(DiffQuery, query ?? {});
    const scoped = this.prisma.forUser(me);
    const after = zUuid.safeParse(id).success ? await scoped.bimModel.findUnique({ where: { id } }) : null;
    if (!after) throw new NotFoundException('Không tìm thấy mô hình.');
    let before;
    if (q.voi) {
      before = await scoped.bimModel.findUnique({ where: { id: q.voi } });
      if (!before || before.projectId !== after.projectId) throw new NotFoundException('Không tìm thấy mô hình để so sánh trong cùng dự án.');
    } else {
      const series = after.seriesId ?? after.id;
      before = await scoped.bimModel.findFirst({ where: { projectId: after.projectId, OR: [{ seriesId: series }, { id: series }], seq: { lt: after.seq } }, orderBy: { seq: 'desc' } });
      if (!before) throw new BadRequestException('Mô hình này chưa có bản trước để so sánh. Chọn một mô hình khác ở ô "So với".');
    }
    if (before.id === after.id) throw new BadRequestException('Chọn hai mô hình khác nhau để so sánh.');
    if (before.byteSize > DIFF_MAX_BYTES || after.byteSize > DIFF_MAX_BYTES) throw new PayloadTooLargeException('Tệp mô hình lớn quá (trên 80 MB) để so sánh trên máy chủ.');
    let a: Buffer;
    let b: Buffer;
    try {
      [a, b] = await Promise.all([readStoredFile(before.storageKey), readStoredFile(after.storageKey)]);
    } catch {
      throw new BadRequestException('Không đọc được tệp IFC của mô hình đã chọn.');
    }
    const result = diffIfcModels(a.toString('utf8'), b.toString('utf8'), { toleranceMm: q.dungSaiMm ?? DIFF_TOLERANCE_MM });
    const label = (m: { id: string; name: string; seq: number; label: string | null }) => ({ id: m.id, ten: m.name, thuTu: m.seq, nhan: m.label });
    return { banTruoc: label(before), banSau: label(after), dungSaiMm: q.dungSaiMm ?? DIFF_TOLERANCE_MM, ghiChu: DIFF_DISCLAIMER, ...result };
  }
}
