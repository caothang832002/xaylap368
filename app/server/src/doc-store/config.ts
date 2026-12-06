// M28-1 (docs/61 mục 3.1, 3.2, 3.10): cấu hình kho hồ sơ — cây mẫu công ty, đơn vị; loại hồ sơ; nhóm thời hạn lưu; cấu hình chung.
// Mọi giá trị ở đây là MẶC ĐỊNH do phần mềm đặt, chờ 368 xác nhận (docs/61 mục 9). Thời hạn lưu là nội dung pháp lý
// (PL-73, PL-16 — CHUA-DOI-CHIEU): bộ mặc định chỉ có tên nhóm, số năm để trống = tài liệu không bao giờ đến hạn.
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { PERMISSIONS } from '../access/permissions.js';
import { parseInput } from '../common/validation.js';
import { Role } from '../generated/prisma/enums.js';
import { Prisma } from '../generated/prisma/client.js';
import { acceptedTrichChu, TEXT_EXTRACT_KEY } from './text-extract/config.js';
import { acceptedSearchDictionary, SEARCH_DICTIONARY_KEY } from './search/dictionary.js';
import { acceptedTimTheoNghia, SEMANTIC_KEY } from './semantic/config.js';

export const COMPANY_TEMPLATE_KEY = 'khoHoSo.cayMauCongTy';
export const UNIT_TEMPLATE_KEY = 'khoHoSo.cayMauDonVi';
export const DOC_TYPES_KEY = 'khoHoSo.loaiHoSo';
export const RETENTION_KEY = 'khoHoSo.thoiHanLuu';
export const GENERAL_KEY = 'khoHoSo';

/** Loại tự gom của cây công ty (docs/61 mục 4.1). Nội dung tự gom là việc M28-3 trở đi; M28-1 chỉ dựng thư mục chỉ đọc. */
export const STORE_COLLECT_KINDS = ['VAN_BAN_DEN', 'VAN_BAN_DI', 'NOI_BO', 'NHAN_SU', 'DAU_THAU', 'MAY', 'AN_TOAN', 'LUU_TRU_DU_AN'] as const;
export type StoreCollectKind = (typeof STORE_COLLECT_KINDS)[number];

export const CONFIDENTIALITY = ['BINH_THUONG', 'HAN_CHE', 'MAT'] as const;
export type Confidentiality = (typeof CONFIDENTIALITY)[number];

/** Trường mô tả có thể bắt buộc theo loại (kiểm khi ban hành — việc M28-2). */
export const DESCRIPTION_FIELDS = ['soVanBan', 'ngayVanBan', 'noiBanHanh', 'trichYeu', 'nguoiKy'] as const;
export const RETENTION_ANCHORS = ['NGAY_VAN_BAN', 'KET_THUC_NAM', 'KET_THUC_DU_AN', 'KET_THUC_HOP_DONG'] as const;

const codeRule = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Mã chỉ gồm chữ, số, gạch, tối đa 40 ký tự.');
const confidentialityEnum = z.enum(CONFIDENTIALITY);

// ------------------------------------------------------------------ cây mẫu công ty, đơn vị

export interface StoreTemplateNode {
  ma: string;
  ten: string;
  maCha: string | null;
  thuTu: number;
  tuGom: StoreCollectKind | null;
  loaiMacDinh: string | null;
  doMatMacDinh: Confidentiality | null;
  quyenXem: string | null;
}

const StoreNodeInput = z.object({
  ma: codeRule,
  ten: z.string().trim().min(1, 'Thiếu tên thư mục.').max(200),
  maCha: z.string().trim().min(1).max(40).nullable().default(null),
  thuTu: z.number().int().min(0).max(100_000),
  tuGom: z.enum(STORE_COLLECT_KINDS).nullable().default(null),
  loaiMacDinh: codeRule.nullable().default(null),
  doMatMacDinh: confidentialityEnum.nullable().default(null),
  quyenXem: z.string().trim().min(1).max(80).nullable().default(null),
});

export const StoreTemplateBody = z.object({ nut: z.array(StoreNodeInput).max(2000) });

function node(ma: string, ten: string, extra: Partial<StoreTemplateNode> = {}): StoreTemplateNode {
  return { ma, ten, maCha: null, thuTu: Number(ma), tuGom: null, loaiMacDinh: null, doMatMacDinh: null, quyenXem: null, ...extra };
}

/** Cây công ty mặc định (docs/61 mục 3.1). Mã ổn định để "bổ sung từ mẫu" không tạo trùng. */
export function defaultCompanyNodes(): StoreTemplateNode[] {
  return [
    node('01', 'Pháp lý doanh nghiệp'),
    node('02', 'Nghị quyết, quyết định của công ty', { loaiMacDinh: 'QUYET_DINH' }),
    node('03', 'Văn bản đến', { tuGom: 'VAN_BAN_DEN' }),
    node('04', 'Văn bản đi', { tuGom: 'VAN_BAN_DI' }),
    node('05', 'Quy chế, quy trình nội bộ', { loaiMacDinh: 'QUY_CHE' }),
    node('06', 'Tổ chức – nhân sự', { tuGom: 'NHAN_SU', quyenXem: 'NHAN_SU_HO_SO_XEM' }),
    node('07', 'Tài chính – kế toán', { doMatMacDinh: 'HAN_CHE' }),
    node('08', 'Hồ sơ năng lực, đấu thầu', { tuGom: 'DAU_THAU' }),
    node('09', 'Thiết bị, xe máy', { tuGom: 'MAY' }),
    node('10', 'An toàn, môi trường chung', { tuGom: 'AN_TOAN' }),
    node('11', 'Hợp đồng chung của công ty', { loaiMacDinh: 'HOP_DONG' }),
    node('12', 'Lưu trữ dự án đã kết thúc', { tuGom: 'LUU_TRU_DU_AN' }),
  ];
}

/** Cây sinh cho mỗi đơn vị (PHONG, CHI_NHANH) khi bật kho đơn vị (docs/61 mục 3.1). */
export function defaultUnitNodes(): StoreTemplateNode[] {
  return [
    node('01', 'Văn bản của đơn vị'),
    node('02', 'Biên bản họp', { loaiMacDinh: 'BIEN_BAN_HOP' }),
    node('03', 'Báo cáo', { loaiMacDinh: 'BAO_CAO' }),
    node('04', 'Tài liệu làm việc', { loaiMacDinh: 'KHAC' }),
  ];
}

export function assertStoreTemplate(nodes: readonly StoreTemplateNode[]): void {
  const byMa = new Map<string, StoreTemplateNode>();
  for (const item of nodes) {
    if (byMa.has(item.ma)) throw new BadRequestException(`Mã thư mục "${item.ma}" bị lặp.`);
    byMa.set(item.ma, item);
  }
  const permissions = new Set<string>(PERMISSIONS);
  for (const item of nodes) {
    if (item.quyenXem && !permissions.has(item.quyenXem)) throw new BadRequestException(`Quyền xem "${item.quyenXem}" không có trong hệ thống.`);
    if (item.maCha && !byMa.has(item.maCha)) throw new BadRequestException(`Thư mục cha "${item.maCha}" không có trong cây mẫu.`);
    const walk = new Set<string>();
    let parent = item.maCha;
    while (parent) {
      if (parent === item.ma || walk.has(parent)) throw new BadRequestException(`Cây mẫu bị vòng tại "${item.ma}".`);
      walk.add(parent);
      parent = byMa.get(parent)?.maCha ?? null;
    }
  }
}

/** Cha đứng trước con (để tạo cây một lượt). */
export function parentsFirst(nodes: readonly StoreTemplateNode[]): StoreTemplateNode[] {
  const out: StoreTemplateNode[] = [];
  const done = new Set<string>();
  const byMa = new Map(nodes.map((item) => [item.ma, item]));
  const visit = (item: StoreTemplateNode) => {
    if (done.has(item.ma)) return;
    if (item.maCha && byMa.has(item.maCha)) visit(byMa.get(item.maCha)!);
    done.add(item.ma);
    out.push(item);
  };
  for (const item of [...nodes].sort((a, b) => a.thuTu - b.thuTu)) visit(item);
  return out;
}

// ------------------------------------------------------------------ loại hồ sơ

export interface DocTypeDef {
  ma: string;
  ten: string;
  nhomThoiHan: string | null;
  doMatMacDinh: Confidentiality;
  truongBatBuoc: (typeof DESCRIPTION_FIELDS)[number][];
  khoaKhiBanHanh: boolean;
  canOcr: boolean;
  tuKhoa: string[];
}

const DocTypeInput = z.object({
  ma: codeRule,
  ten: z.string().trim().min(1).max(200),
  nhomThoiHan: codeRule.nullable().default(null),
  doMatMacDinh: confidentialityEnum.default('BINH_THUONG'),
  truongBatBuoc: z.array(z.enum(DESCRIPTION_FIELDS)).max(DESCRIPTION_FIELDS.length).default([]),
  khoaKhiBanHanh: z.boolean().default(true),
  canOcr: z.boolean().default(false),
  tuKhoa: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
});
export const DocTypesBody = z.object({ loai: z.array(DocTypeInput).min(1).max(500) });

export function defaultDocTypes(): DocTypeDef[] {
  const t = (
    ma: string, ten: string, nhomThoiHan: string | null, truongBatBuoc: DocTypeDef['truongBatBuoc'], tuKhoa: string[],
    extra: Partial<DocTypeDef> = {},
  ): DocTypeDef => ({ ma, ten, nhomThoiHan, doMatMacDinh: 'BINH_THUONG', truongBatBuoc, khoaKhiBanHanh: true, canOcr: true, tuKhoa, ...extra });
  const vb = ['soVanBan', 'ngayVanBan', 'noiBanHanh', 'trichYeu'] as DocTypeDef['truongBatBuoc'];
  return [
    t('CONG_VAN_DEN', 'Công văn đến', 'HANH_CHINH', vb, ['công văn đến', 'cv đến']),
    t('CONG_VAN_DI', 'Công văn đi', 'HANH_CHINH', [...vb, 'nguoiKy'], ['công văn đi', 'cv đi']),
    t('QUYET_DINH', 'Quyết định', 'HANH_CHINH', [...vb, 'nguoiKy'], ['quyết định', 'qđ']),
    t('NGHI_QUYET', 'Nghị quyết', 'HANH_CHINH', [...vb, 'nguoiKy'], ['nghị quyết', 'nq']),
    t('TO_TRINH', 'Tờ trình', 'HANH_CHINH', ['ngayVanBan', 'trichYeu'], ['tờ trình']),
    t('BAO_CAO', 'Báo cáo', 'HANH_CHINH', ['ngayVanBan', 'trichYeu'], ['báo cáo']),
    t('BIEN_BAN_HOP', 'Biên bản họp', 'HANH_CHINH', ['ngayVanBan', 'trichYeu'], ['biên bản họp']),
    t('BIEN_BAN_NGHIEM_THU', 'Biên bản nghiệm thu', 'XAY_DUNG', ['ngayVanBan', 'trichYeu'], ['biên bản nghiệm thu', 'bbnt']),
    t('HOP_DONG', 'Hợp đồng', 'XAY_DUNG', ['soVanBan', 'ngayVanBan', 'trichYeu'], ['hợp đồng', 'hđ']),
    t('PHU_LUC', 'Phụ lục', 'XAY_DUNG', ['soVanBan', 'ngayVanBan'], ['phụ lục', 'pl']),
    t('BAN_VE', 'Bản vẽ', 'XAY_DUNG', [], ['bản vẽ'], { khoaKhiBanHanh: false, canOcr: false }),
    t('CHUNG_CHI', 'Chứng chỉ – chứng nhận', 'HANH_CHINH', ['soVanBan', 'ngayVanBan', 'noiBanHanh'], ['chứng chỉ', 'chứng nhận']),
    t('HO_SO_NANG_LUC', 'Hồ sơ năng lực', 'LAM_VIEC', [], ['hồ sơ năng lực'], { khoaKhiBanHanh: false }),
    t('QUY_CHE', 'Quy chế – quy trình', 'HANH_CHINH', ['soVanBan', 'ngayVanBan', 'nguoiKy'], ['quy chế', 'quy trình']),
    t('SO_SACH', 'Sổ sách', 'HANH_CHINH', [], ['sổ']),
    t('KHAC', 'Tài liệu khác', 'LAM_VIEC', [], [], { khoaKhiBanHanh: false, canOcr: false }),
  ];
}

// ------------------------------------------------------------------ nhóm thời hạn lưu

export interface RetentionGroupDef {
  ma: string;
  ten: string;
  /** Trống = chưa có số năm (CHUA-DOI-CHIEU) → không bao giờ đến hạn. */
  soNam: number | null;
  vinhVien: boolean;
  mocTinh: (typeof RETENTION_ANCHORS)[number];
  /** Văn bản, điều làm căn cứ. Trống = chưa đối chiếu. */
  canCu: string | null;
}

const RetentionInput = z.object({
  ma: codeRule,
  ten: z.string().trim().min(1).max(200),
  soNam: z.number().int().min(1).max(200).nullable().default(null),
  vinhVien: z.boolean().default(false),
  mocTinh: z.enum(RETENTION_ANCHORS).default('KET_THUC_NAM'),
  canCu: z.string().trim().min(1).max(500).nullable().default(null),
});
export const RetentionBody = z.object({ nhom: z.array(RetentionInput).min(1).max(200) });

/** PL-73 CHUA-DOI-CHIEU: chỉ tên nhóm, KHÔNG tự đặt số năm theo trí nhớ. */
export function defaultRetentionGroups(): RetentionGroupDef[] {
  const g = (ma: string, ten: string, mocTinh: RetentionGroupDef['mocTinh']): RetentionGroupDef => ({ ma, ten, soNam: null, vinhVien: false, mocTinh, canCu: null });
  return [
    g('KE_TOAN', 'Hồ sơ kế toán', 'KET_THUC_NAM'),
    g('XAY_DUNG', 'Hồ sơ xây dựng công trình', 'KET_THUC_DU_AN'),
    g('LAO_DONG', 'Hồ sơ lao động', 'KET_THUC_NAM'),
    g('HANH_CHINH', 'Văn bản hành chính', 'KET_THUC_NAM'),
    g('LAM_VIEC', 'Tài liệu làm việc', 'NGAY_VAN_BAN'),
  ];
}

// ------------------------------------------------------------------ cấu hình chung

export interface StoreGeneralConfig {
  kichThuocToiDaMb: number;
  duoiTep: string[];
  /** Vai trò được xem tài liệu MAT theo mặc định. Không bao giờ có QUAN_TRI (docs/61 mục 4.9). */
  matMacDinhXem: Role[];
  /** Đơn vị đã bật kho riêng (mã OrgUnit). Bật qua POST /kho-ho-so/don-vi/:id/bat. */
  donViBat: string[];
  chiaSeToiDaNgay: number;
  /** M28-2c (docs/61 mục 4.4): mã giai đoạn dự án (danh mục khoiTaoDuAn) coi là "đã kết thúc" — mốc KET_THUC_DU_AN. */
  giaiDoanKetThuc: string[];
}

const ROLE_VALUES = Object.values(Role) as [Role, ...Role[]];

const GeneralInput = z.object({
  kichThuocToiDaMb: z.number().int().min(1).max(2048).default(200),
  duoiTep: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9]{1,10}$/)).min(1).max(100),
  matMacDinhXem: z.array(z.enum(ROLE_VALUES)).max(20).default(['BAN_GIAM_DOC']),
  donViBat: z.array(z.string().uuid()).max(500).default([]),
  chiaSeToiDaNgay: z.number().int().min(1).max(365).default(30),
  giaiDoanKetThuc: z.array(z.string().regex(/^[A-Z0-9_]{1,40}$/, 'Mã giai đoạn không hợp lệ.')).max(20).default(['DA_DONG']),
});

export function defaultGeneralConfig(): StoreGeneralConfig {
  return {
    kichThuocToiDaMb: 200,
    duoiTep: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'jpg', 'jpeg', 'png', 'tif', 'tiff', 'heic', 'dwg', 'dxf', 'zip', 'rar', '7z', 'txt', 'csv'],
    matMacDinhXem: ['BAN_GIAM_DOC'],
    donViBat: [],
    chiaSeToiDaNgay: 30,
    giaiDoanKetThuc: ['DA_DONG'],
  };
}

function assertGeneral(value: StoreGeneralConfig): void {
  if (value.matMacDinhXem.includes('QUAN_TRI')) {
    throw new BadRequestException('Quản trị hệ thống không được xem tài liệu mật theo mặc định (docs/61 mục 4.9).');
  }
  const external = new Set<string>(['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU', 'NHA_CUNG_CAP']);
  if (value.matMacDinhXem.some((role) => external.has(role))) throw new BadRequestException('Vai trò tài khoản ngoài không xem được tài liệu mật.');
}

// ------------------------------------------------------------------ đọc, ghi

type SettingReader = { appSetting: { findUnique(args: { where: { key: string } }): Promise<{ value: unknown } | null> } };

async function readSetting<T>(db: SettingReader, key: string, parse: (value: unknown) => T | null, fallback: () => T): Promise<T> {
  const row = await db.appSetting.findUnique({ where: { key } });
  if (!row) return fallback();
  try {
    return parse(row.value) ?? fallback();
  } catch {
    return fallback();
  }
}

function parseNodes(value: unknown): StoreTemplateNode[] | null {
  const parsed = StoreTemplateBody.safeParse(value);
  if (!parsed.success) return null;
  assertStoreTemplate(parsed.data.nut);
  return parsed.data.nut;
}

export const companyTemplate = (db: SettingReader) => readSetting(db, COMPANY_TEMPLATE_KEY, parseNodes, defaultCompanyNodes);
export const unitTemplate = (db: SettingReader) => readSetting(db, UNIT_TEMPLATE_KEY, parseNodes, defaultUnitNodes);
export const docTypes = (db: SettingReader) => readSetting(db, DOC_TYPES_KEY, (v) => {
  const parsed = DocTypesBody.safeParse(v);
  return parsed.success ? parsed.data.loai : null;
}, defaultDocTypes);
export const retentionGroups = (db: SettingReader) => readSetting(db, RETENTION_KEY, (v) => {
  const parsed = RetentionBody.safeParse(v);
  return parsed.success ? parsed.data.nhom : null;
}, defaultRetentionGroups);
export const generalConfig = (db: SettingReader) => readSetting(db, GENERAL_KEY, (v) => {
  const parsed = GeneralInput.safeParse(v);
  if (!parsed.success) return null;
  assertGeneral(parsed.data);
  return parsed.data;
}, defaultGeneralConfig);

/** Phần cấu hình sửa qua PUT /cau-hinh/kho-ho-so/:phan. Kiểm và chuẩn hóa giá trị gửi lên. */
export const CONFIG_PARTS = {
  'cay-mau-cong-ty': COMPANY_TEMPLATE_KEY,
  'cay-mau-don-vi': UNIT_TEMPLATE_KEY,
  'loai-ho-so': DOC_TYPES_KEY,
  'thoi-han-luu': RETENTION_KEY,
  chung: GENERAL_KEY,
  // M28-6 (docs/61 mục 3.7): trích chữ và nhận dạng chữ.
  'trich-chu': TEXT_EXTRACT_KEY,
  // M28-7 (docs/61 mục 3.8): từ điển tìm.
  'tu-dien-tim': SEARCH_DICTIONARY_KEY,
  // M28-13 (docs/61 mục 4.8): tìm theo nghĩa.
  'tim-theo-nghia': SEMANTIC_KEY,
} as const;
export type ConfigPart = keyof typeof CONFIG_PARTS;

export async function acceptedConfig(part: ConfigPart, value: unknown, db: SettingReader): Promise<Prisma.InputJsonValue> {
  switch (part) {
    case 'cay-mau-cong-ty':
    case 'cay-mau-don-vi': {
      const body = parseInput(StoreTemplateBody, value);
      assertStoreTemplate(body.nut);
      return body as unknown as Prisma.InputJsonValue;
    }
    case 'loai-ho-so': {
      const body = parseInput(DocTypesBody, value);
      const codes = new Set<string>();
      const groups = new Set((await retentionGroups(db)).map((group) => group.ma));
      for (const item of body.loai) {
        if (codes.has(item.ma)) throw new BadRequestException(`Mã loại hồ sơ "${item.ma}" bị lặp.`);
        codes.add(item.ma);
        if (item.nhomThoiHan && !groups.has(item.nhomThoiHan)) throw new BadRequestException(`Nhóm thời hạn lưu "${item.nhomThoiHan}" chưa có.`);
      }
      return body as unknown as Prisma.InputJsonValue;
    }
    case 'thoi-han-luu': {
      const body = parseInput(RetentionBody, value);
      const codes = new Set<string>();
      for (const item of body.nhom) {
        if (codes.has(item.ma)) throw new BadRequestException(`Mã nhóm thời hạn "${item.ma}" bị lặp.`);
        codes.add(item.ma);
        if (item.vinhVien && item.soNam !== null) throw new BadRequestException(`Nhóm "${item.ma}": vĩnh viễn thì không ghi số năm.`);
      }
      return body as unknown as Prisma.InputJsonValue;
    }
    case 'chung': {
      const body = parseInput(GeneralInput, value);
      assertGeneral(body);
      return body as unknown as Prisma.InputJsonValue;
    }
    case 'trich-chu':
      return acceptedTrichChu(value);
    case 'tu-dien-tim':
      return acceptedSearchDictionary(value);
    case 'tim-theo-nghia':
      return acceptedTimTheoNghia(value);
  }
}
