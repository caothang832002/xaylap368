// M8-2 (docs/46 mục M8): tra nhật ký truy cập theo người, thời gian, loại. Chỉ đọc — không có đường dẫn sửa, xóa.
import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { AccessLogKind } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SENSITIVE_CATEGORY_LABELS, type SensitiveCategory } from './sensitive-routes.js';
import type { UserContext } from './user-context.js';

const KIND_LABELS: Record<AccessLogKind, string> = {
  DANG_NHAP: 'Đăng nhập',
  DANG_NHAP_THAT_BAI: 'Đăng nhập không thành công',
  XEM_NHAY_CAM: 'Xem dữ liệu nhạy cảm',
  XUAT_NHAY_CAM: 'Xuất dữ liệu nhạy cảm',
  DOI_QUYEN: 'Thay đổi quyền',
  DOI_MAT_KHAU: 'Tự đổi mật khẩu',
  // VC-4 (docs/74): xác thực hai lớp.
  HAI_LOP_BAT: 'Bật xác thực hai lớp',
  HAI_LOP_TAT: 'Tắt xác thực hai lớp',
  HAI_LOP_THAT_BAI: 'Nhập sai mã xác thực hai lớp',
  HAI_LOP_MA_KHOI_PHUC: 'Dùng hoặc tạo lại mã khôi phục',
  HAI_LOP_DAT_LAI: 'Quản trị đặt lại xác thực hai lớp',
  HAI_LOP_XOA_MAY: 'Xóa máy đã ghi nhớ',
};

const QueryInput = z.object({
  nguoiDungId: zUuid.optional(),
  tenDangNhap: z.string().trim().min(1).optional(),
  loai: z.enum(Object.values(AccessLogKind) as [AccessLogKind, ...AccessLogKind[]]).optional(),
  nhom: z.enum(Object.keys(SENSITIVE_CATEGORY_LABELS) as [SensitiveCategory, ...SensitiveCategory[]]).optional(),
  duAnId: zUuid.optional(),
  tuNgay: zDate.optional(),
  denNgay: zDate.optional(),
  trang: z.coerce.number().int().min(1).default(1),
  soDong: z.coerce.number().int().min(1).max(200).default(50),
});

@Controller()
export class AccessLogController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('nhat-ky-truy-cap')
  async list(@CurrentUser() me: UserContext, @Query() query: Record<string, string>) {
    requirePermission(me, 'NHAT_KY_TRUY_CAP_XEM', null);
    const clean = Object.fromEntries(Object.entries(query ?? {}).filter(([, v]) => v !== ''));
    const input = parseInput(QueryInput, clean);
    // denNgay tính hết ngày đó.
    const until = input.denNgay ? new Date(input.denNgay.getTime() + 24 * 60 * 60 * 1000) : undefined;
    const where = {
      ...(input.nguoiDungId ? { userId: input.nguoiDungId } : {}),
      ...(input.tenDangNhap ? { username: input.tenDangNhap } : {}),
      ...(input.loai ? { kind: input.loai } : {}),
      ...(input.nhom ? { category: input.nhom } : {}),
      ...(input.duAnId ? { projectId: input.duAnId } : {}),
      ...(input.tuNgay || until ? { at: { ...(input.tuNgay ? { gte: input.tuNgay } : {}), ...(until ? { lt: until } : {}) } } : {}),
    };
    const [tong, rows] = await Promise.all([
      this.prisma.accessLog.count({ where }),
      this.prisma.accessLog.findMany({ where, orderBy: [{ at: 'desc' }, { id: 'desc' }], skip: (input.trang - 1) * input.soDong, take: input.soDong }),
    ]);
    const userIds = [...new Set(rows.map((r) => r.userId).filter((id): id is string => Boolean(id)))];
    const users = userIds.length ? await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true, external: true } }) : [];
    const userOf = new Map(users.map((u) => [u.id, u]));
    return {
      tong,
      trang: input.trang,
      soDong: input.soDong,
      loai: KIND_LABELS,
      nhom: SENSITIVE_CATEGORY_LABELS,
      dong: rows.map((r) => ({
        id: r.id,
        luc: r.at,
        loai: r.kind,
        tenLoai: KIND_LABELS[r.kind],
        nguoiDungId: r.userId,
        tenDangNhap: r.username,
        hoTen: r.userId ? (userOf.get(r.userId)?.fullName ?? null) : null,
        taiKhoanNgoai: r.userId ? (userOf.get(r.userId)?.external ?? false) : false,
        nhom: r.category,
        tenNhom: r.category ? (SENSITIVE_CATEGORY_LABELS[r.category as SensitiveCategory] ?? r.category) : null,
        duAnId: r.projectId,
        phuongThuc: r.method,
        duongDan: r.path,
        chiTiet: r.detail,
      })),
    };
  }
}
