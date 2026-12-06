// M32-5 (docs/67 mục 3.3, 4.3; mục 11 trả lời của 368 ngày 04/12/2026): lược đồ bộ cấu hình mẫu.
// Mọi thứ riêng của một công ty (cây tổ chức mẫu, bảng hạn mức, quy ước mã công trình, nhóm vật tư, bố cục báo cáo) nằm trong TỆP DỮ LIỆU
// `app/server/config-templates/<tệp>.json`, không viết trong mã. Nạp xong là bản nháp sửa được (bảng hạn mức luôn NHAP).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { PolicyInput } from '../approvals/approval-policies.controller.js';
import { OrgUnitType } from '../generated/prisma/enums.js';
import { LayoutInput } from '../reports/report-layout.js';
import { ProjectCodeConventionInput } from './project-code.js';

/** Thư mục chứa các tệp mẫu (cùng chỗ khi chạy từ `src` hay `dist`). */
export const TEMPLATE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../config-templates');

/** Các phần của một mẫu; người nạp chọn phần nào nạp. */
export const TEMPLATE_PARTS = ['TO_CHUC', 'HAN_MUC', 'MA_CONG_TRINH', 'VAT_TU', 'BAO_CAO'] as const;
export type TemplatePart = (typeof TEMPLATE_PARTS)[number];

export const PART_NAMES: Record<TemplatePart, string> = {
  TO_CHUC: 'Cây tổ chức mẫu',
  HAN_MUC: 'Bảng hạn mức duyệt (nạp thành bản nháp)',
  MA_CONG_TRINH: 'Quy ước mã công trình',
  VAT_TU: 'Nhóm vật tư kỹ thuật, thép theo đường kính',
  BAO_CAO: 'Bố cục báo cáo theo mẫu công ty',
};

const zTemplateCode = z.string().trim().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Mã đơn vị, vật tư chỉ gồm chữ, số, gạch.');

const OrgUnitSpec = z
  .object({
    ma: zTemplateCode,
    ten: z.string().trim().min(1).max(200),
    loai: z.enum(Object.values(OrgUnitType) as [OrgUnitType, ...OrgUnitType[]]),
    maCha: zTemplateCode.nullable().default(null),
  })
  .strict();

/** Bảng hạn mức trong mẫu = đầu vào lập bảng M14 trừ ngày hiệu lực (lấy ngày nạp) và số quyết định (368 tự ghi khi ban hành). */
const PolicySpecInput = PolicyInput.omit({ hieuLucTu: true, soQuyetDinh: true });

const SteelSpec = z
  .object({
    ma: zTemplateCode,
    ten: z.string().trim().min(1).max(200),
    donVi: z.string().trim().min(1).max(20),
    /** Đường kính (mm). Đơn trọng KHÔNG có trong mẫu: 368 nhập theo bảng công ty dùng (docs/67 mục 3.3, mục 11 điểm 12). */
    duongKinh: z.number().int().min(4).max(60),
  })
  .strict();

export const ConfigTemplate = z
  .object({
    ma: z.string().trim().regex(/^[A-Za-z0-9_-]{1,40}$/),
    ten: z.string().trim().min(1).max(200),
    phienBan: z.string().trim().min(1).max(40),
    nguon: z.string().trim().min(1).max(1000),
    ghiChu: z.array(z.string().trim().max(1000)).max(30).default([]),
    toChuc: z.array(OrgUnitSpec).max(200).optional(),
    hanMuc: z.array(PolicySpecInput).max(30).optional(),
    maCongTrinh: ProjectCodeConventionInput.optional(),
    vatTu: z
      .object({
        nhomVatTuKyThuat: z.array(z.string().trim().min(1).max(100)).max(100).default([]),
        nhomThep: z.string().trim().min(1).max(100).default('Thép'),
        thepTheoDuongKinh: z.array(SteelSpec).max(50).default([]),
      })
      .strict()
      .optional(),
    baoCao: z.object({ boCuc: z.record(z.string().trim().min(1).max(80), LayoutInput).default({}) }).strict().optional(),
  })
  .strict()
  .superRefine((t, ctx) => {
    const codes = new Set<string>();
    for (const [i, u] of (t.toChuc ?? []).entries()) {
      if (codes.has(u.ma)) ctx.addIssue({ code: 'custom', path: ['toChuc', i, 'ma'], message: `Mã đơn vị ${u.ma} bị trùng trong mẫu.` });
      codes.add(u.ma);
    }
    const types = new Set<string>();
    for (const [i, p] of (t.hanMuc ?? []).entries()) {
      if (types.has(p.loai)) ctx.addIssue({ code: 'custom', path: ['hanMuc', i, 'loai'], message: `Loại chứng từ ${p.loai} có hai bảng trong mẫu.` });
      types.add(p.loai);
    }
  });

export type ConfigTemplateData = z.infer<typeof ConfigTemplate>;

export function partsOf(t: ConfigTemplateData): TemplatePart[] {
  const has: Record<TemplatePart, boolean> = {
    TO_CHUC: Boolean(t.toChuc?.length),
    HAN_MUC: Boolean(t.hanMuc?.length),
    MA_CONG_TRINH: Boolean(t.maCongTrinh),
    VAT_TU: Boolean(t.vatTu),
    BAO_CAO: Boolean(t.baoCao && Object.keys(t.baoCao.boCuc).length),
  };
  return TEMPLATE_PARTS.filter((p) => has[p]);
}

/** Đọc mọi tệp mẫu trong thư mục; tệp hỏng thì báo lỗi rõ (không bỏ qua im lặng). */
export function loadTemplates(dir = TEMPLATE_DIR): ConfigTemplateData[] {
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  return files.map((f) => parseTemplate(JSON.parse(readFileSync(resolve(dir, f), 'utf8')), f));
}

export function parseTemplate(raw: unknown, name = 'mẫu'): ConfigTemplateData {
  const parsed = ConfigTemplate.safeParse(raw);
  if (!parsed.success) throw new Error(`Tệp cấu hình mẫu ${name} không hợp lệ: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  return parsed.data;
}
