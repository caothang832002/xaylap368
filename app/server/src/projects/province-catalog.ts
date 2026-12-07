// GD-14b (docs/60 mục 15.8): danh mục tỉnh, thành phố là DANH MỤC CẤU HÌNH (AppSetting khóa `danhMucTinh`) — dự án chọn tỉnh
// trong danh mục (Project.provinceCode); thẻ "Dự án theo tỉnh" và bản đồ ở Tổng quan đọc tỉnh từ đây.
//
// Mặc định: 34 đơn vị hành chính cấp tỉnh sau sắp xếp năm 2025 (Nghị quyết 202/2025/QH15) — phiên tự động soạn, CHUA-DOI-CHIEU
// (văn bản gốc chưa có trong docs/van-ban-goc/). 368 sửa được bằng cấu hình (GET/PUT /cau-hinh-danh-muc-tinh).
// - `maBanDo`: vùng tô màu trên bản đồ (app/web/src/overview/vn-map-data.ts, 34 mã cố định); null = không có trên bản đồ.
// - `tenKhac`: cách viết khác của CÙNG đơn vị, để khớp ô Địa điểm khi dự án chưa chọn tỉnh. Phiên tự động không đưa tên tỉnh cũ
//   đã sáp nhập vào đây (GD-14: không tự quy đổi tỉnh đã sáp nhập); 368 muốn quy đổi thì tự thêm.
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import type { PrismaService } from '../prisma/prisma.service.js';

export const PROVINCE_SETTING_KEY = 'danhMucTinh';
export const PROVINCE_NOTE = 'Danh mục tỉnh, thành phố (34 đơn vị sau sắp xếp năm 2025): CHUA-DOI-CHIEU với Nghị quyết 202/2025/QH15.';

/** Mã vùng của bản đồ (khớp app/web/src/overview/vn-map-data.ts). */
export const MAP_REGION_CODES = [
  'AN_GIANG', 'BAC_NINH', 'CAN_THO', 'CAO_BANG', 'CA_MAU', 'DAK_LAK', 'DA_NANG', 'DIEN_BIEN', 'DONG_NAI', 'DONG_THAP', 'GIA_LAI',
  'HAI_PHONG', 'HA_NOI', 'HA_TINH', 'HO_CHI_MINH', 'HUE', 'HUNG_YEN', 'KHANH_HOA', 'LAI_CHAU', 'LAM_DONG', 'LANG_SON', 'LAO_CAI',
  'NGHE_AN', 'NINH_BINH', 'PHU_THO', 'QUANG_NGAI', 'QUANG_NINH', 'QUANG_TRI', 'SON_LA', 'TAY_NINH', 'THAI_NGUYEN', 'THANH_HOA',
  'TUYEN_QUANG', 'VINH_LONG',
] as const;

const Item = z.object({
  ma: z.string().trim().regex(/^[A-Z0-9_]{1,30}$/, 'Mã tỉnh chỉ gồm chữ in hoa không dấu, số, dấu gạch dưới (tối đa 30 ký tự).'),
  ten: z.string().trim().min(1, 'Tên tỉnh không được để trống.').max(100),
  tenKhac: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  maBanDo: z.enum(MAP_REGION_CODES).nullable().default(null),
  dangDung: z.boolean().default(true),
});
export type ProvinceItem = z.infer<typeof Item>;

export const ProvinceConfigInput = z
  .object({ danhSach: z.array(Item).max(100) })
  .refine((v) => new Set(v.danhSach.map((x) => x.ma)).size === v.danhSach.length, 'Mã tỉnh bị trùng.')
  .refine((v) => {
    const names = v.danhSach.flatMap((x) => [x.ten, ...x.tenKhac]).map(nameKey);
    return new Set(names).size === names.length;
  }, 'Tên tỉnh (kể cả tên khác) bị trùng giữa các mục.');
export type ProvinceConfig = z.infer<typeof ProvinceConfigInput>;

const p = (ma: (typeof MAP_REGION_CODES)[number], ten: string, tenKhac: string[] = []): ProvinceItem => ({ ma, ten, tenKhac, maBanDo: ma, dangDung: true });

/** 34 đơn vị — CHUA-DOI-CHIEU. Thứ tự theo vị trí bắc → nam cho dễ tìm trong ô chọn. */
export const DEFAULT_PROVINCE_CONFIG: ProvinceConfig = {
  danhSach: [
    p('HA_NOI', 'Hà Nội'),
    p('CAO_BANG', 'Cao Bằng'),
    p('TUYEN_QUANG', 'Tuyên Quang'),
    p('LAO_CAI', 'Lào Cai'),
    p('DIEN_BIEN', 'Điện Biên'),
    p('LAI_CHAU', 'Lai Châu'),
    p('SON_LA', 'Sơn La'),
    p('THAI_NGUYEN', 'Thái Nguyên'),
    p('LANG_SON', 'Lạng Sơn'),
    p('QUANG_NINH', 'Quảng Ninh'),
    p('PHU_THO', 'Phú Thọ'),
    p('BAC_NINH', 'Bắc Ninh'),
    p('HAI_PHONG', 'Hải Phòng'),
    p('HUNG_YEN', 'Hưng Yên'),
    p('NINH_BINH', 'Ninh Bình'),
    p('THANH_HOA', 'Thanh Hóa', ['Thanh Hoá']),
    p('NGHE_AN', 'Nghệ An'),
    p('HA_TINH', 'Hà Tĩnh'),
    p('QUANG_TRI', 'Quảng Trị'),
    p('HUE', 'Huế', ['Thừa Thiên Huế', 'Thừa Thiên - Huế']),
    p('DA_NANG', 'Đà Nẵng'),
    p('QUANG_NGAI', 'Quảng Ngãi'),
    p('GIA_LAI', 'Gia Lai'),
    p('DAK_LAK', 'Đắk Lắk', ['Đăk Lăk', 'Dak Lak']),
    p('KHANH_HOA', 'Khánh Hòa', ['Khánh Hoà']),
    p('LAM_DONG', 'Lâm Đồng'),
    p('DONG_NAI', 'Đồng Nai'),
    p('TAY_NINH', 'Tây Ninh'),
    p('HO_CHI_MINH', 'TP. Hồ Chí Minh', ['TP.HCM', 'TPHCM', 'TP HCM']),
    p('DONG_THAP', 'Đồng Tháp'),
    p('VINH_LONG', 'Vĩnh Long'),
    p('AN_GIANG', 'An Giang'),
    p('CAN_THO', 'Cần Thơ'),
    p('CA_MAU', 'Cà Mau'),
  ],
};

export function provinceConfigOf(stored: unknown): ProvinceConfig {
  const parsed = ProvinceConfigInput.safeParse(stored);
  return parsed.success ? parsed.data : DEFAULT_PROVINCE_CONFIG;
}

/** Danh mục đang dùng (mặc định khi chưa cấu hình hoặc cấu hình hỏng). */
export async function loadProvinceConfig(prisma: PrismaService): Promise<ProvinceConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: PROVINCE_SETTING_KEY } });
  return provinceConfigOf(row?.value);
}

/** Khóa so khớp tên: chữ thường, dựng sẵn dấu (NFC), bỏ tiền tố "tỉnh/thành phố/TP", gộp khoảng trắng, bỏ dấu chấm cuối. */
export function nameKey(name: string): string {
  return name
    .normalize('NFC')
    .toLocaleLowerCase('vi')
    .replace(/^\s*(tỉnh|thành phố|tp\.?)\s+/u, '')
    .replace(/\s*-\s*/g, ' - ')
    .replace(/\s+/g, ' ')
    .replace(/[.\s]+$/u, '')
    .trim();
}

/** Mục danh mục khớp tên (tên chính hoặc tên khác); null khi không khớp mục nào. */
export function matchProvinceName(config: ProvinceConfig, name: string | null | undefined): ProvinceItem | null {
  if (!name) return null;
  const key = nameKey(name);
  if (!key) return null;
  return config.danhSach.find((x) => nameKey(x.ten) === key || x.tenKhac.some((alt) => nameKey(alt) === key)) ?? null;
}

/**
 * Kiểm mã tỉnh khi lập, sửa dự án. `undefined` = không đổi; `null` = xóa (khi đó Tổng quan đọc lại tỉnh từ ô Địa điểm).
 * Mục đã ngừng dùng chỉ giữ được cho dự án đang dùng nó.
 */
export function resolveProvince(config: ProvinceConfig, code: string | null | undefined, currentCode: string | null): { provinceCode?: string | null } {
  if (code === undefined) return {};
  if (code === null) return { provinceCode: null };
  const item = config.danhSach.find((x) => x.ma === code);
  if (!item) throw new BadRequestException(`Tỉnh "${code}" không có trong danh mục tỉnh, thành phố.`);
  if (!item.dangDung && item.ma !== currentCode) throw new BadRequestException(`Tỉnh "${item.ten}" đã ngừng dùng trong danh mục.`);
  return { provinceCode: item.ma };
}
