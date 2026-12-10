// SX-12 (docs/73 mục SX-12): quản trị xem kho tệp đang dùng (thư mục hay kho S3 tại máy chủ của khách) và thử kết nối.
// Cấu hình nằm ở biến môi trường của máy chủ (khóa truy cập không vào kho mã, không vào CSDL); API này chỉ đọc, không trả khóa.
// SX-12b: thêm tiến độ lệnh chép tệp cũ lên S3 (đọc tệp tiến độ, không chạy lệnh qua API).
// Quyền LUU_TEP_CAU_HINH, vai trò toàn công ty (mặc định chỉ Quản trị).
import { randomUUID } from 'node:crypto';
import { Controller, Get, Post } from '@nestjs/common';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { fileStoreStatus, probeFileStore } from './file-store.js';
import { readCopyProgress } from './file-store-cli.js';

@Controller('quan-tri/luu-tep')
export class FileStoreController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async status(@CurrentUser() me: UserContext) {
    requirePermission(me, 'LUU_TEP_CAU_HINH', null);
    return { ...fileStoreStatus(), chepLenS3: await readCopyProgress() }; // SX-12b: tiến độ lần chép tệp cũ gần nhất (nếu đã chạy)
  }

  /** Ghi, đọc lại, xóa một tệp thử trong thư mục `_kiem-tra/` của kho S3. Ghi nhật ký hệ thống (ai thử, kết quả). */
  @Post('kiem-tra')
  async probe(@CurrentUser() me: UserContext) {
    requirePermission(me, 'LUU_TEP_CAU_HINH', null);
    const result = await probeFileStore(`_kiem-tra/${randomUUID()}`);
    await writeAudit(this.prisma, { entityType: 'KhoTep', entityId: 'luu-tep', action: 'KIEM_TRA_KET_NOI', projectId: null, userId: me.userId, after: { dat: result.dat, loi: result.loi } });
    return result;
  }
}
