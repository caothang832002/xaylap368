// VC-2 (docs/74): quy ước đặt tên tệp — cấu hình của 368, mặc định tắt. Mọi tài khoản đã đăng nhập (kể cả tài khoản ngoài)
// được xem và thử tên, để gợi ý khi họ tải tệp. Chỉ quản trị được ghi. Không thêm quyền mới.
import { BadRequestException, Body, Controller, ForbiddenException, Get, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput } from '../common/validation.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  checkFileName,
  FILE_NAME_PARTS,
  FILE_NAME_SETTING_KEY,
  fileNameConventionFrom,
  type FileNameConvention,
} from './file-naming.js';

const CodeInput = z.object({
  ma: z.string().trim().regex(/^[A-Z0-9]{1,12}$/, 'Mã chỉ gồm chữ in hoa và số, tối đa 12 ký tự.'),
  ten: z.string().trim().min(1, 'Cần tên.').max(80, 'Tên tối đa 80 ký tự.'),
});

const PutInput = z.object({
  dauNgan: z.enum(['-', '_', '.']).optional(),
  thuTu: z.array(z.enum(FILE_NAME_PARTS)).max(FILE_NAME_PARTS.length, 'Chỉ có sáu phần.').optional(),
  loai: z.array(CodeInput).max(40, 'Tối đa 40 mã loại.').optional(),
  boMon: z.array(CodeInput).max(40, 'Tối đa 40 mã bộ môn.').optional(),
});

const CheckInput = z.object({
  tenTep: z.string().trim().min(1, 'Cần tên tệp.').max(240, 'Tên tệp quá dài.'),
  duAn: z.string().trim().max(80).optional(),
  donViLap: z.string().trim().max(40).optional(),
  khuVucLyTrinh: z.string().trim().max(40).optional(),
  loai: z.string().trim().max(40).optional(),
  boMon: z.string().trim().max(40).optional(),
  so: z.string().trim().max(12).optional(),
});

function uniqueCodes(codes: { ma: string; ten: string }[], label: string): void {
  const seen = new Set<string>();
  for (const item of codes) {
    if (seen.has(item.ma)) throw new BadRequestException(`Mã ${label} "${item.ma}" bị lặp.`);
    seen.add(item.ma);
  }
}

@Controller()
export class FileNamingController {
  constructor(private readonly prisma: PrismaService) {}

  private async current(): Promise<FileNameConvention> {
    return fileNameConventionFrom((await this.prisma.appSetting.findUnique({ where: { key: FILE_NAME_SETTING_KEY } }))?.value);
  }

  @Get('cau-hinh/quy-uoc-dat-ten-tep')
  async getConfig(@CurrentUser() _me: UserContext) {
    return this.current();
  }

  @Put('cau-hinh/quy-uoc-dat-ten-tep')
  async setConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được quy ước đặt tên tệp.');
    const input = parseInput(PutInput, body);
    if (input.thuTu && new Set(input.thuTu).size !== input.thuTu.length) throw new BadRequestException('Mỗi phần chỉ xuất hiện một lần.');
    if (input.loai) uniqueCodes(input.loai, 'loại');
    if (input.boMon) uniqueCodes(input.boMon, 'bộ môn');
    const before = await this.current();
    const next = fileNameConventionFrom({
      ...before,
      ...Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)),
    });
    await this.prisma.appSetting.upsert({
      where: { key: FILE_NAME_SETTING_KEY },
      create: { key: FILE_NAME_SETTING_KEY, value: { ...next } as unknown as Prisma.InputJsonValue },
      update: { value: { ...next } as unknown as Prisma.InputJsonValue },
    });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: FILE_NAME_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: next });
    return next;
  }

  /** Thử một tên. Không ghi gì. Tên lệch vẫn trả 200 kèm gợi ý — không từ chối. */
  @Post('cau-hinh/quy-uoc-dat-ten-tep/kiem-tra')
  async check(@CurrentUser() _me: UserContext, @Body() body: unknown) {
    const input = parseInput(CheckInput, body);
    const convention = await this.current();
    return checkFileName(convention, input.tenTep, {
      duAn: input.duAn,
      donViLap: input.donViLap,
      khuVucLyTrinh: input.khuVucLyTrinh,
      loai: input.loai,
      boMon: input.boMon,
      so: input.so,
    });
  }
}
