// M12-12 (docs/58 mục A.3, A.4.4, A.6 số 4; kiểm thử A.7 số 6): chia sẻ tiến độ CHỈ ĐỌC cho chủ đầu tư, tư vấn giám sát.
// - Cờ theo dự án `ownerSchedule` (chủ đầu tư) và `supervisorSchedule` (tư vấn giám sát) trong ExternalAccessSetting, mặc định tắt,
//   bật bằng quyền quản lý người dùng như năm cờ M8-6 (màn hình phạm vi tài khoản ngoài).
// - Hai lớp chặn như M8-2: đường dẫn mở cho chủ đầu tư, tư vấn giám sát (ExternalAllowed) và cửa kiểm cờ của đúng dự án
//   (externalGateOpen). Thầu phụ không vào. Vai trò ở dự án khác không tính.
// - Chỉ bản tiến độ ĐANG DÙNG của hợp đồng NHẬN THẦU. Không trả: cột tiền, dòng khối lượng gắn BOQ (chỉ %), khối lượng, lịch sử
//   chỉnh và lý do, cảnh báo nội bộ, mốc hợp đồng M11 (bảng nội bộ), người chụp – duyệt baseline. Không có xuất Excel.
// - Số % lấy đúng hàm tình hình thực hiện của M12-3 (scheduleProgress) qua lớp lọc phạm vi của chính người xem, rồi chỉ chép ra
//   các trường trong danh sách cho phép dưới đây (thêm trường mới ở hàm gốc không tự lộ ra ngoài).
// - Người trong công ty (DU_AN_XEM) gọi được để xem trước đúng phần bên ngoài thấy.
import { Controller, ForbiddenException, Get, Param, Query } from '@nestjs/common';
import { ExternalAllowed, externalGateOpen } from '../access/external-access.js';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zDate } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { projectOr404 } from '../fieldwork/fieldwork-queries.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { scheduleProgress } from './schedule-progress-queries.js';

type ProgressResult = Awaited<ReturnType<typeof scheduleProgress>>;
type ProgressRow = ProgressResult['congViec'][number];

/** Các trường của một công việc được đưa ra ngoài (danh sách cho phép). */
export const SHARED_TASK_FIELDS = [
  'id', 'ma', 'ten', 'chaId', 'cap', 'loai', 'batDau', 'ketThuc', 'thoiLuongNgay', 'baselineBatDau', 'baselineKetThuc', 'lechBatDauNgay', 'lechKetThucNgay',
  'tyLeThucTePhanVan', 'tyLeKeHoachPhanVan', 'chenhLechPhanVan', 'mucCham', 'quaHan', 'batDauThucTe', 'ketThucThucTe',
] as const satisfies readonly (keyof ProgressRow)[];

export function sharedTask(row: ProgressRow) {
  return Object.fromEntries(SHARED_TASK_FIELDS.map((k) => [k, row[k]])) as Pick<ProgressRow, (typeof SHARED_TASK_FIELDS)[number]>;
}

/** Bản rút gọn của một bản tiến độ cho bên ngoài: không tiền, không BOQ, không lịch sử chỉnh, không tên người. */
export function sharedSchedule(p: ProgressResult, soHopDong: string | null) {
  const tasks = p.congViec.map(sharedTask);
  return {
    id: p.id, ten: p.ten, hopDongId: p.hopDongId, soHopDong, ngay: p.ngay, kieuSo: p.kieuSo, moTaKieuSo: p.moTaKieuSo,
    baseline: p.soVoi.baseline ? { so: p.soVoi.baseline.so, ten: p.soVoi.baseline.ten, ngayChup: p.soVoi.baseline.ngayChup } : null,
    tongHop: { tyLeThucTePhanVan: p.tongHop.tyLeThucTePhanVan, tyLeKeHoachPhanVan: p.tongHop.tyLeKeHoachPhanVan, chenhLechPhanVan: p.tongHop.chenhLechPhanVan, soViecCham: p.tongHop.soViecCham },
    congViec: tasks,
    moc: tasks.filter((t) => t.loai === 'MOC').map((t) => ({ id: t.id, ten: t.ten, ngay: t.ketThuc, daDat: t.tyLeThucTePhanVan >= 10_000 })),
    ghiChu: p.ghiChu,
  };
}

@Controller()
export class ScheduleShareController {
  constructor(private readonly prisma: PrismaService) {}

  /** Tiến độ chỉ đọc của dự án cho chủ đầu tư, tư vấn giám sát (khi dự án bật cờ). `ngay`: xem tại ngày (mặc định hôm nay). */
  @ExternalAllowed('CHU_DAU_TU', 'TU_VAN_GIAM_SAT')
  @Get('du-an/:projectId/tien-do/chia-se')
  async shared(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay?: string) {
    if (!externalGateOpen(me, projectId, { CHU_DAU_TU: 'chuDauTuXemTienDo', TU_VAN_GIAM_SAT: 'tuVanGiamSatXemTienDo' })) {
      throw new ForbiddenException('Dự án chưa mở tiến độ cho tài khoản của bạn.');
    }
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const at = ngay ? parseInput(zDate, ngay) : today();
    const contracts = await scoped.contract.findMany({ where: { projectId, direction: 'NHAN_THAU' }, select: { id: true, number: true }, orderBy: { signedDate: 'asc' } });
    const numbers = new Map(contracts.map((c) => [c.id, c.number]));
    const schedules = contracts.length
      ? await scoped.schedule.findMany({ where: { projectId, status: 'DANG_DUNG', contractId: { in: contracts.map((c) => c.id) } }, orderBy: { createdAt: 'asc' } })
      : [];
    const banTienDo = [];
    // Không truyền người xem: cột tiền luôn null ở hàm gốc, và dù sao cũng không được chép ra.
    for (const s of schedules) banTienDo.push(sharedSchedule(await scheduleProgress(this.prisma, scoped, s, at), s.contractId ? (numbers.get(s.contractId) ?? null) : null));
    return { duAnId: projectId, ngay: at, banTienDo, chiDoc: true };
  }
}
