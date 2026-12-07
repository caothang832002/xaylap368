// GD-13 (docs/60 mục 15.8): thanh các bước vòng đời ở đầu trang chi tiết dự án.
// Bước hiện tại lấy từ giai đoạn dự án (`phaseCode`, danh mục `khoiTaoDuAn.danhMuc`) qua bảng gắn trong cấu hình
// `vongDoiDuAn` — máy chủ tính, giao diện chỉ vẽ. Tên bước, thứ tự và bảng gắn là cấu hình; giá trị dưới đây là mặc định
// hợp lý cho đến khi 368 sửa (không phải quy định pháp lý).

import { z } from 'zod';
import type { Catalog } from './setup.js';

export const LIFECYCLE_SETTING_KEY = 'vongDoiDuAn';

/** Mã đặc biệt trong bảng gắn: giai đoạn này nghĩa là mọi bước đã xong (ví dụ dự án đã đóng). */
export const ALL_DONE = 'HOAN_TAT';

const Code = z.string().regex(/^[A-Z0-9_]{1,40}$/, 'Mã chỉ gồm chữ in, số và dấu gạch dưới, tối đa 40 ký tự.');

export const LifecycleConfigInput = z
  .object({
    buoc: z.array(z.object({ ma: Code, ten: z.string().trim().min(1, 'Phải có tên bước.').max(40) })).min(1, 'Phải có ít nhất một bước.').max(10),
    ganGiaiDoan: z.array(z.object({ giaiDoan: Code, buoc: Code })).max(50),
  })
  .superRefine((value, ctx) => {
    const steps = value.buoc.map((step) => step.ma);
    if (new Set(steps).size !== steps.length) ctx.addIssue({ code: 'custom', message: 'Mã bước bị lặp.' });
    if (steps.includes(ALL_DONE)) ctx.addIssue({ code: 'custom', message: `Mã ${ALL_DONE} dành cho "mọi bước đã xong", không đặt làm bước.` });
    const phases = value.ganGiaiDoan.map((item) => item.giaiDoan);
    if (new Set(phases).size !== phases.length) ctx.addIssue({ code: 'custom', message: 'Một giai đoạn chỉ gắn với một bước.' });
    for (const item of value.ganGiaiDoan) {
      if (item.buoc !== ALL_DONE && !steps.includes(item.buoc)) {
        ctx.addIssue({ code: 'custom', message: `Giai đoạn ${item.giaiDoan} gắn với bước "${item.buoc}" không có trong danh sách bước.` });
      }
    }
  });

export type LifecycleConfig = z.infer<typeof LifecycleConfigInput>;

export function defaultLifecycleConfig(): LifecycleConfig {
  return {
    buoc: [
      { ma: 'CHUAN_BI', ten: 'Chuẩn bị' },
      { ma: 'THI_CONG', ten: 'Thi công' },
      { ma: 'NGHIEM_THU', ten: 'Nghiệm thu' },
      { ma: 'BAN_GIAO', ten: 'Bàn giao' },
      { ma: 'QUYET_TOAN', ten: 'Quyết toán' },
    ],
    // Giai đoạn mặc định của danh mục khởi tạo dự án (M26-3): Chuẩn bị, Thi công, Bảo hành, Đã đóng.
    // Bảo hành = đã bàn giao, đang quyết toán; Đã đóng = xong hết. Mã trùng tên bước gắn thẳng vào bước đó.
    ganGiaiDoan: [
      { giaiDoan: 'CHUAN_BI', buoc: 'CHUAN_BI' },
      { giaiDoan: 'THI_CONG', buoc: 'THI_CONG' },
      { giaiDoan: 'NGHIEM_THU', buoc: 'NGHIEM_THU' },
      { giaiDoan: 'BAN_GIAO', buoc: 'BAN_GIAO' },
      { giaiDoan: 'QUYET_TOAN', buoc: 'QUYET_TOAN' },
      { giaiDoan: 'BAO_HANH', buoc: 'QUYET_TOAN' },
      { giaiDoan: 'DA_DONG', buoc: ALL_DONE },
    ],
  };
}

/** Cấu hình hỏng hoặc chưa có thì dùng mặc định. */
export function lifecycleConfigOf(value: unknown): LifecycleConfig {
  const parsed = LifecycleConfigInput.safeParse(value);
  return parsed.success ? parsed.data : defaultLifecycleConfig();
}

export type LifecycleStepState = 'XONG' | 'DANG' | 'CHUA';

export interface LifecycleView {
  buoc: { ma: string; ten: string; trangThai: LifecycleStepState }[];
  giaiDoan: { ma: string; ten: string } | null;
  /** Lý do không xác định được bước hiện tại (null khi đã xác định). */
  ghiChu: string | null;
}

/** Bước trước bước hiện tại là XONG, bước hiện tại DANG, sau là CHUA. Không xác định được thì mọi bước CHUA kèm ghi chú. */
export function lifecycleView(config: LifecycleConfig, catalog: Catalog, phaseCode: string | null | undefined): LifecycleView {
  const phaseName = phaseCode ? (catalog.giaiDoan.find((item) => item.ma === phaseCode)?.ten ?? phaseCode) : null;
  const giaiDoan = phaseCode ? { ma: phaseCode, ten: phaseName! } : null;
  const none = (ghiChu: string): LifecycleView => ({ buoc: config.buoc.map((step) => ({ ...step, trangThai: 'CHUA' })), giaiDoan, ghiChu });
  if (!phaseCode) return none('Dự án chưa chọn giai đoạn.');
  const target = config.ganGiaiDoan.find((item) => item.giaiDoan === phaseCode)?.buoc;
  if (target === ALL_DONE) return { buoc: config.buoc.map((step) => ({ ...step, trangThai: 'XONG' })), giaiDoan, ghiChu: null };
  const index = target ? config.buoc.findIndex((step) => step.ma === target) : -1;
  if (index < 0) return none(`Giai đoạn "${phaseName}" chưa gắn với bước nào trong cấu hình vòng đời dự án.`);
  return {
    buoc: config.buoc.map((step, i) => ({ ...step, trangThai: i < index ? 'XONG' : i === index ? 'DANG' : 'CHUA' })),
    giaiDoan,
    ghiChu: null,
  };
}
