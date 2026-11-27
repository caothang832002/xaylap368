// docs/40 mục 4.8, 6.5 — bảng nhắc hạn (bảo lãnh, chứng chỉ chỉ huy trưởng) và cấu hình mốc nhắc.
// docs/41 mục 3 — nhật ký thi công gửi quá số ngày cấu hình (mặc định 3) mà chưa xác nhận cũng vào bảng này.
// docs/44 mục 3 (M5-2) — hạn thanh toán của các khoản còn phải thu, phải trả (nhắc trước hạn theo mốc cấu hình, sau hạn luôn
// nhắc) và nghĩa vụ lập hóa đơn còn chờ lập (PL-10, chỉ cảnh báo). Hai loại này CHỈ hiện với người có quyền xem dòng tiền ở dự
// án đó (chỉ huy trưởng không thấy công nợ).
// docs/46 (M10-1) — đề trình, hỏi đáp kỹ thuật chờ trả lời và tồn tại hiện trường chưa sửa: nhắc trước hạn theo cấu hình
// "hien-truong.cau-hinh", quá hạn luôn nhắc.
// docs/46 mục M7 (M7-1) — TRUNG TÂM NHẮC HẠN: thêm bảo hiểm (PL-12), kiểm định thiết bị (PL-11), bảo hành và yêu cầu sửa chữa bảo hành
// (PL-19), tồn tại của biên bản nghiệm thu đạt có điều kiện; lọc theo dự án và loại; bảng đếm theo loại; mỗi mục có `khoa` theo mốc
// để lớp gửi nhắc (M7-2) không gửi trùng trong cùng một mốc.
// Đi qua lớp lọc phạm vi: mỗi người chỉ thấy hạn của dự án mình được xem.
import { Body, Controller, ForbiddenException, Get, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { DIARY_CONFIRM_SETTING_KEY } from '../diary/diary-progress.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { diaryConfirmDays, ReminderCenterService, reminderThresholds } from './reminder-center.service.js';
import { REMINDER_SETTING_KEY } from './reminders.js';

// Giữ chỗ nhập cũ cho các phân hệ đang dùng (tổng quan).
export { diaryConfirmDays, reminderThresholds, REMINDER_KINDS, type ReminderKind } from './reminder-center.service.js';

const ThresholdsInput = z.object({
  mocNgay: z.array(z.number().int().min(1).max(365)).min(1).max(10),
  /** Số ngày chờ xác nhận nhật ký trước khi nhắc (docs/41 mục 3); bỏ trống = giữ như đang có. */
  nhatKyChoXacNhanNgay: z.number().int().min(1).max(60).optional(),
});

@Controller()
export class RemindersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly center: ReminderCenterService,
  ) {}

  @Get('nhac-han')
  async board(@CurrentUser() me: UserContext, @Query('ngay') ngay?: string, @Query('duAnId') duAnId?: string, @Query('loai') loai?: string) {
    return this.center.board(me, ngay ? parseInput(zDate, ngay) : today(), duAnId, loai);
  }

  @Get('cau-hinh/nhac-han')
  async getThresholds() {
    return { mocNgay: await reminderThresholds(this.prisma), nhatKyChoXacNhanNgay: await diaryConfirmDays(this.prisma) };
  }

  @Put('cau-hinh/nhac-han')
  async setThresholds(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được cấu hình nhắc hạn.');
    const { mocNgay, nhatKyChoXacNhanNgay } = parseInput(ThresholdsInput, body);
    if (nhatKyChoXacNhanNgay !== undefined) {
      const days = await this.prisma.appSetting.upsert({ where: { key: DIARY_CONFIRM_SETTING_KEY }, create: { key: DIARY_CONFIRM_SETTING_KEY, value: nhatKyChoXacNhanNgay }, update: { value: nhatKyChoXacNhanNgay } });
      await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: DIARY_CONFIRM_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, after: days });
    }
    const value = [...new Set(mocNgay)].sort((a, b) => b - a);
    const saved = await this.prisma.appSetting.upsert({ where: { key: REMINDER_SETTING_KEY }, create: { key: REMINDER_SETTING_KEY, value }, update: { value } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: REMINDER_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, after: saved });
    return { mocNgay: value, nhatKyChoXacNhanNgay: await diaryConfirmDays(this.prisma) };
  }
}
