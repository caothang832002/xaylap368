// M19-1 (docs/52 mục 3.1, 4.1, 6.8): cấu hình nhân sự — khóa AppSetting `nhanSu`. Phần riêng của 368 (nhóm tệp, lý do nghỉ)
// là cấu hình, không viết cứng (CLAUDE.md). Giá trị hỏng hoặc thiếu thì về mặc định của từng trường.
import type { PrismaService } from '../prisma/prisma.service.js';

export const NHAN_SU_SETTING_KEY = 'nhanSu';

export interface CodeName {
  ma: string;
  ten: string;
}

export interface NhanSuConfig {
  /** Nhóm tệp hồ sơ: bằng cấp, sơ yếu lý lịch, giấy khám sức khỏe, quyết định, khác. */
  nhomTep: CodeName[];
  /** Lý do nghỉ việc. */
  lyDoNghi: CodeName[];
}

export const DEFAULT_NHAN_SU_CONFIG: NhanSuConfig = {
  nhomTep: [
    { ma: 'BANG_CAP', ten: 'Bằng cấp' },
    { ma: 'SO_YEU_LY_LICH', ten: 'Sơ yếu lý lịch' },
    { ma: 'GIAY_KHAM_SUC_KHOE', ten: 'Giấy khám sức khỏe' },
    { ma: 'QUYET_DINH', ten: 'Quyết định' },
    { ma: 'KHAC', ten: 'Khác' },
  ],
  lyDoNghi: [
    { ma: 'XIN_NGHI', ten: 'Xin nghỉ' },
    { ma: 'HET_HOP_DONG', ten: 'Hết hợp đồng' },
    { ma: 'NGHI_HUU', ten: 'Nghỉ hưu' },
    { ma: 'KHAC', ten: 'Khác' },
  ],
};

const CODE = /^[A-Z0-9_]{1,40}$/;

function codeNames(value: unknown, fallback: readonly CodeName[]): CodeName[] {
  if (!Array.isArray(value)) return fallback.map((x) => ({ ...x }));
  const seen = new Set<string>();
  const out: CodeName[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const { ma, ten } = item as Record<string, unknown>;
    if (typeof ma !== 'string' || !CODE.test(ma) || typeof ten !== 'string' || !ten.trim() || seen.has(ma)) continue;
    seen.add(ma);
    out.push({ ma, ten: ten.trim().slice(0, 100) });
  }
  return out.length > 0 ? out : fallback.map((x) => ({ ...x }));
}

export function nhanSuConfigFrom(value: unknown): NhanSuConfig {
  const stored = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  return {
    nhomTep: codeNames(stored.nhomTep, DEFAULT_NHAN_SU_CONFIG.nhomTep),
    lyDoNghi: codeNames(stored.lyDoNghi, DEFAULT_NHAN_SU_CONFIG.lyDoNghi),
  };
}

export async function nhanSuConfig(db: Pick<PrismaService, 'appSetting'>): Promise<NhanSuConfig> {
  const row = await db.appSetting.findUnique({ where: { key: NHAN_SU_SETTING_KEY } });
  return nhanSuConfigFrom(row?.value);
}
