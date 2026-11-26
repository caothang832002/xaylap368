// Kiểm tra dữ liệu đầu vào bằng zod, thông báo lỗi tiếng Việt.
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { vi } from 'zod/v4/locales';

z.config(vi());

export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const details = result.error.issues.map((issue) => {
      const path = issue.path.length ? `${issue.path.join('.')}: ` : '';
      return `${path}${issue.message}`;
    });
    throw new BadRequestException({ message: 'Dữ liệu không hợp lệ.', chiTiet: details });
  }
  return result.data;
}

/** Số tiền: chuỗi hoặc số nguyên đồng → bigint. Không nhận số thập phân (docs/40 mục 4.2). */
export const zMoney = z
  .union([z.string().regex(/^-?\d+$/, 'Số tiền phải là số nguyên đồng.'), z.bigint(), z.number().int()])
  .transform((value, ctx) => {
    if (typeof value === 'number' && !Number.isSafeInteger(value)) {
      ctx.addIssue({ code: 'custom', message: 'Số tiền quá lớn, hãy gửi dạng chuỗi.' });
      return z.NEVER;
    }
    return BigInt(value);
  });

/** Tỷ lệ phần vạn: số nguyên 0..10000 (10% = 1000). */
export const zRateBp = z.number().int().min(0).max(10_000);

/** Ngày dạng YYYY-MM-DD → Date (00:00 UTC). */
export const zDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD.')
  .transform((value, ctx) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      ctx.addIssue({ code: 'custom', message: 'Ngày không tồn tại.' });
      return z.NEVER;
    }
    return date;
  });

export const zUuid = z.uuid('Mã không hợp lệ.');
