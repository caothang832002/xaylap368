// M32-5 (docs/67 mục 3.3.1, 4.3 điểm 5): quy ước mã công trình — AppSetting khóa `maCongTrinh`.
// Mặc định trống = không kiểm (như trước). `batBuoc=false`: mã không theo quy ước vẫn lưu, kèm cảnh báo vàng; `batBuoc=true`: lỗi 400.
// Quy ước cụ thể (ví dụ của 368) nằm trong cấu hình hoặc tệp mẫu, không viết trong mã.
import { z } from 'zod';

export const PROJECT_CODE_SETTING_KEY = 'maCongTrinh';
/** Giới hạn độ dài biểu thức để tránh biểu thức quá nặng (docs/67 mục 4.3 điểm 5). */
export const MAX_PATTERN_LENGTH = 200;

export interface ProjectCodeConvention {
  batBuoc: boolean;
  mauRegex: string | null;
  moTa: string;
  viDu: string;
}

export const DEFAULT_PROJECT_CODE_CONVENTION: ProjectCodeConvention = { batBuoc: false, mauRegex: null, moTa: '', viDu: '' };

/** Biểu thức so trọn cả mã (tự thêm ^…$). Trả null nếu biểu thức sai. */
export function compilePattern(pattern: string): RegExp | null {
  try {
    return new RegExp(`^(?:${pattern})$`, 'u');
  } catch {
    return null;
  }
}

export const ProjectCodeConventionInput = z
  .object({
    batBuoc: z.boolean().default(false),
    mauRegex: z.string().trim().max(MAX_PATTERN_LENGTH, `Biểu thức tối đa ${MAX_PATTERN_LENGTH} ký tự.`).nullable().default(null),
    moTa: z.string().trim().max(500).default(''),
    viDu: z.string().trim().max(50).default(''),
  })
  .strict()
  .transform((v) => ({ ...v, mauRegex: v.mauRegex ? v.mauRegex : null }))
  .superRefine((v, ctx) => {
    if (v.mauRegex === null) {
      if (v.batBuoc) ctx.addIssue({ code: 'custom', path: ['batBuoc'], message: 'Chưa có mẫu mã thì không đặt bắt buộc được.' });
      return;
    }
    const re = compilePattern(v.mauRegex);
    if (!re) {
      ctx.addIssue({ code: 'custom', path: ['mauRegex'], message: 'Biểu thức mẫu mã không hợp lệ.' });
      return;
    }
    if (v.viDu && !re.test(v.viDu)) ctx.addIssue({ code: 'custom', path: ['viDu'], message: 'Mã ví dụ không khớp với mẫu.' });
  });

/** Đọc cấu hình đã lưu; bản hỏng hoặc biểu thức sai coi như không kiểm (không chặn việc lập dự án vì cấu hình hỏng). */
export function projectCodeConventionOf(raw: unknown): ProjectCodeConvention {
  const parsed = ProjectCodeConventionInput.safeParse(raw ?? {});
  return parsed.success ? parsed.data : { ...DEFAULT_PROJECT_CODE_CONVENTION };
}

/** Câu cảnh báo khi mã không theo quy ước; null = theo quy ước hoặc không có quy ước. */
export function projectCodeWarning(conv: ProjectCodeConvention, code: string): string | null {
  if (!conv.mauRegex) return null;
  const re = compilePattern(conv.mauRegex);
  if (!re || re.test(code)) return null;
  const desc = conv.moTa || conv.mauRegex;
  return `Mã không theo quy ước: ${desc}${conv.viDu ? `, ví dụ ${conv.viDu}` : ''}.`;
}

export function sameConvention(a: ProjectCodeConvention, b: ProjectCodeConvention): boolean {
  return a.batBuoc === b.batBuoc && a.mauRegex === b.mauRegex && a.moTa === b.moTa && a.viDu === b.viDu;
}
