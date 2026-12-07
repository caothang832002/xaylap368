// GD-14b (docs/60 mục 15.8): danh mục tỉnh, thành phố là cấu hình (mặc định 34 đơn vị sau sắp xếp 2025, CHUA-DOI-CHIEU); dự án có
// trường tỉnh riêng, ô Địa điểm chỉ dùng khi trường tỉnh trống; bản đồ 34 vùng có quần đảo Hoàng Sa (Đà Nẵng), Trường Sa (Khánh Hòa).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { projectProvince, rankProvinces } from '../../app/server/src/overview/province-ranking.js';
import {
  DEFAULT_PROVINCE_CONFIG,
  MAP_REGION_CODES,
  matchProvinceName,
  nameKey,
  PROVINCE_SETTING_KEY,
  ProvinceConfigInput,
  provinceConfigOf,
  resolveProvince,
} from '../../app/server/src/projects/province-catalog.js';
import { VN_MAP_HEIGHT, VN_MAP_ISLANDS, VN_MAP_REGIONS, VN_MAP_SOURCE, VN_MAP_WIDTH } from '../../app/web/src/overview/vn-map-data.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const cfg = DEFAULT_PROVINCE_CONFIG;

describe('GD-14b: danh mục tỉnh, thành phố (hàm thuần)', () => {
  it('GD-14b: mặc định 34 đơn vị, mã không trùng, mỗi đơn vị gắn đúng một vùng bản đồ; cấu hình hỏng thì dùng mặc định', () => {
    expect(cfg.danhSach).toHaveLength(34);
    expect(new Set(cfg.danhSach.map((x) => x.ma)).size).toBe(34);
    expect(new Set(cfg.danhSach.map((x) => x.maBanDo))).toEqual(new Set(MAP_REGION_CODES));
    expect(ProvinceConfigInput.safeParse(cfg).success).toBe(true);
    expect(ProvinceConfigInput.safeParse({ danhSach: [...cfg.danhSach, { ...cfg.danhSach[0]!, ma: 'HA_NOI_2' }] }).success).toBe(false); // trùng tên
    expect(ProvinceConfigInput.safeParse({ danhSach: [{ ma: 'X', ten: 'Tỉnh giả lập', maBanDo: 'KHONG_CO' }] }).success).toBe(false);
    expect(provinceConfigOf({ danhSach: 'hỏng' })).toEqual(cfg);
    expect(provinceConfigOf(undefined)).toEqual(cfg);
  });

  it('GD-14b: khớp tên đọc từ địa điểm với danh mục (bỏ tiền tố tỉnh/thành phố/TP, khác hoa thường, tên khác); tỉnh cũ đã sáp nhập không tự quy đổi', () => {
    expect(nameKey('  Tỉnh  Nghệ   An. ')).toBe('nghệ an');
    expect(matchProvinceName(cfg, 'nghệ an')?.ma).toBe('NGHE_AN');
    expect(matchProvinceName(cfg, 'Hồ Chí Minh')?.ma).toBe('HO_CHI_MINH');
    expect(matchProvinceName(cfg, 'TP.HCM')?.ma).toBe('HO_CHI_MINH');
    expect(matchProvinceName(cfg, 'Thừa Thiên Huế')?.ma).toBe('HUE');
    expect(matchProvinceName(cfg, 'Thanh Hoá')?.ma).toBe('THANH_HOA');
    expect(matchProvinceName(cfg, 'Quảng Nam')).toBeNull();
    expect(matchProvinceName(cfg, '')).toBeNull();
    expect(matchProvinceName(cfg, null)).toBeNull();
  });

  it('GD-14b: tỉnh của dự án — trường tỉnh trước, ô Địa điểm sau; tên không khớp giữ nguyên chữ, không có vùng bản đồ', () => {
    expect(projectProvince(cfg, 'HA_TINH', 'Xã Giả, tỉnh Nghệ An')).toEqual({ tinh: 'Hà Tĩnh', maTinh: 'HA_TINH', maBanDo: 'HA_TINH', nguonTinh: 'TRUONG_TINH' });
    expect(projectProvince(cfg, null, 'Xã Giả, tỉnh Nghệ An')).toEqual({ tinh: 'Nghệ An', maTinh: 'NGHE_AN', maBanDo: 'NGHE_AN', nguonTinh: 'DIA_DIEM' });
    expect(projectProvince(cfg, null, 'Xã Giả, tỉnh Quảng Nam')).toEqual({ tinh: 'Quảng Nam', maTinh: null, maBanDo: null, nguonTinh: 'DIA_DIEM' });
    expect(projectProvince(cfg, null, 'Bản Khe Giả')).toEqual({ tinh: null, maTinh: null, maBanDo: null, nguonTinh: null });
    expect(projectProvince(cfg, 'MA_DA_BO', null)).toEqual({ tinh: 'MA_DA_BO', maTinh: 'MA_DA_BO', maBanDo: null, nguonTinh: 'TRUONG_TINH' });
  });

  it('GD-14b: kiểm mã tỉnh khi lập, sửa dự án; mục ngừng dùng chỉ giữ được cho dự án đang dùng', () => {
    expect(resolveProvince(cfg, undefined, 'HA_NOI')).toEqual({});
    expect(resolveProvince(cfg, null, 'HA_NOI')).toEqual({ provinceCode: null });
    expect(resolveProvince(cfg, 'DA_NANG', null)).toEqual({ provinceCode: 'DA_NANG' });
    expect(() => resolveProvince(cfg, 'KHONG_CO', null)).toThrow(/không có trong danh mục/);
    const stopped = { danhSach: cfg.danhSach.map((x) => (x.ma === 'CA_MAU' ? { ...x, dangDung: false } : x)) };
    expect(() => resolveProvince(stopped, 'CA_MAU', null)).toThrow(/đã ngừng dùng/);
    expect(resolveProvince(stopped, 'CA_MAU', 'CA_MAU')).toEqual({ provinceCode: 'CA_MAU' });
  });

  it('GD-14b: xếp hạng gộp theo mã tỉnh (trường tỉnh và địa điểm khớp danh mục vào cùng một dòng), đếm số dự án đọc từ Địa điểm', () => {
    const rows = [
      { duAnId: 'a', ...projectProvince(cfg, 'THANH_HOA', null), giaTriHopDong368: 300n },
      { duAnId: 'b', ...projectProvince(cfg, null, 'Huyện Giả, tỉnh Thanh Hoá'), giaTriHopDong368: 200n },
      { duAnId: 'c', ...projectProvince(cfg, null, 'tỉnh Quảng Nam'), giaTriHopDong368: 50n },
      { duAnId: 'd', ...projectProvince(cfg, null, null), giaTriHopDong368: 10n },
    ];
    const result = rankProvinces(rows);
    expect(result.dong.map((r) => [r.tinh, r.maTinh, r.maBanDo, r.soDuAn, r.giaTriHopDong368, r.duAnIds])).toEqual([
      ['Thanh Hóa', 'THANH_HOA', 'THANH_HOA', 2, 500n, ['a', 'b']],
      ['Quảng Nam', null, null, 1, 50n, ['c']],
      [null, null, null, 1, 10n, ['d']],
    ]);
    expect(result.soDuAnDocTuDiaDiem).toBe(2);
    expect(result.soDuAnChuaRoTinh).toBe(1);
  });
});

describe('GD-14b: dữ liệu bản đồ (Natural Earth, phạm vi công cộng)', () => {
  it('GD-14b: đúng 34 vùng khớp mã bản đồ của danh mục, đường SVG nằm trong khung; ghi nguồn và CHUA-DOI-CHIEU', () => {
    expect(VN_MAP_REGIONS.map((r) => r.ma).sort()).toEqual([...MAP_REGION_CODES].sort());
    for (const region of VN_MAP_REGIONS) {
      expect(region.d).toMatch(/^M[\d. LMZ-]+Z$/);
      const nums = region.d.match(/-?\d+(\.\d+)?/g)!.map(Number);
      for (let i = 0; i < nums.length; i += 2) {
        expect(nums[i]).toBeGreaterThanOrEqual(0);
        expect(nums[i]).toBeLessThanOrEqual(VN_MAP_WIDTH);
        expect(nums[i + 1]).toBeGreaterThanOrEqual(0);
        expect(nums[i + 1]).toBeLessThanOrEqual(VN_MAP_HEIGHT);
      }
    }
    expect(VN_MAP_SOURCE).toMatch(/Natural Earth/);
    expect(VN_MAP_SOURCE).toMatch(/CHUA-DOI-CHIEU/);
  });

  it('GD-14b: bắt buộc có quần đảo Hoàng Sa thuộc Đà Nẵng và quần đảo Trường Sa thuộc Khánh Hòa, nằm ngoài khơi phía đông', () => {
    const byCode = new Map(VN_MAP_ISLANDS.map((g) => [g.ma, g]));
    expect(byCode.get('HOANG_SA')).toMatchObject({ ten: 'Quần đảo Hoàng Sa', maVung: 'DA_NANG' });
    expect(byCode.get('TRUONG_SA')).toMatchObject({ ten: 'Quần đảo Trường Sa', maVung: 'KHANH_HOA' });
    const mainlandMaxX = Math.max(...VN_MAP_REGIONS.flatMap((r) => r.d.match(/[ML](-?[\d.]+) /g)!.map((m) => Number(m.slice(1)))));
    for (const group of VN_MAP_ISLANDS) {
      expect(group.diem.length).toBeGreaterThan(0);
      for (const [x, y] of group.diem) {
        expect(x).toBeGreaterThan(mainlandMaxX);
        expect(x).toBeLessThanOrEqual(VN_MAP_WIDTH);
        expect(y).toBeLessThanOrEqual(VN_MAP_HEIGHT);
      }
    }
    // Hoàng Sa ở phía bắc Trường Sa.
    const meanY = (code: string) => byCode.get(code as 'HOANG_SA')!.diem.reduce((s, p) => s + p[1], 0) / byCode.get(code as 'HOANG_SA')!.diem.length;
    expect(meanY('HOANG_SA')).toBeLessThan(meanY('TRUONG_SA'));
  });
});

describe.skipIf(!hasDatabase)('GD-14b: trường tỉnh của dự án và danh mục tỉnh qua API (PostgreSQL)', () => {
  let t: TestApp;
  let contracts: TestUser;
  let engineer: TestUser;
  let projectId: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    contracts = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('GD-14b: đọc danh mục (34 mục, ghi chú CHUA-DOI-CHIEU); lập, sửa, xóa tỉnh của dự án; mã lạ bị từ chối; không bỏ được mục đã có dự án dùng', async () => {
    const got = (await api(t.app, engineer).get('/cau-hinh-danh-muc-tinh').expect(200)).body;
    expect(got.danhSach).toHaveLength(34);
    expect(got.ghiChuPhapLy).toMatch(/CHUA-DOI-CHIEU/);

    const created = (await api(t.app, contracts).post('/du-an', { ma: uniq('GD14B'), ten: 'Dự án theo tỉnh giả lập', diaDiem: 'Xã Giả, tỉnh Nghệ An', tinh: 'HA_TINH' }).expect(201)).body;
    expect(created.provinceCode).toBe('HA_TINH');
    await api(t.app, contracts).post('/du-an', { ma: uniq('GD14B'), ten: 'Mã tỉnh lạ', tinh: 'KHONG_CO' }).expect(400);
    await api(t.app, contracts).patch(`/du-an/${created.id}`, { tinh: 'KHONG_CO' }).expect(400);
    expect((await api(t.app, contracts).patch(`/du-an/${created.id}`, { tinh: 'DA_NANG' }).expect(200)).body.provinceCode).toBe('DA_NANG');

    // Trang khởi tạo dự án trả danh mục tỉnh và tỉnh đang chọn để sửa.
    const setup = (await api(t.app, contracts).get(`/du-an/${created.id}/khoi-tao`).expect(200)).body;
    expect(setup.thongTin.tinh).toBe('DA_NANG');
    expect(setup.danhMucTinh).toHaveLength(34);

    // Không bỏ được mục đã có dự án dùng; người không có quyền sửa dự án toàn công ty không sửa được danh mục.
    const withoutDaNang = { danhSach: DEFAULT_PROVINCE_CONFIG.danhSach.filter((x) => x.ma !== 'DA_NANG') };
    expect((await api(t.app, contracts).put('/cau-hinh-danh-muc-tinh', withoutDaNang).expect(400)).body.message).toMatch(/đã có dự án dùng/);
    await api(t.app, engineer).put('/cau-hinh-danh-muc-tinh', DEFAULT_PROVINCE_CONFIG).expect(403);

    // Xóa tỉnh: Tổng quan đọc lại từ ô Địa điểm.
    expect((await api(t.app, contracts).patch(`/du-an/${created.id}`, { tinh: null }).expect(200)).body.provinceCode).toBeNull();
    await t.prisma.project.delete({ where: { id: created.id } }).catch(() => undefined);
  });

  it('GD-14b: sửa danh mục có lưu vết; tên khác do 368 thêm được dùng để khớp ô Địa điểm', async () => {
    const before = await t.prisma.appSetting.findUnique({ where: { key: PROVINCE_SETTING_KEY } });
    const withAlias = { danhSach: DEFAULT_PROVINCE_CONFIG.danhSach.map((x) => (x.ma === 'DA_NANG' ? { ...x, tenKhac: ['Quảng Nam'] } : x)) };
    try {
      await api(t.app, contracts).put('/cau-hinh-danh-muc-tinh', withAlias).expect(200);
      const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'AppSetting', entityId: PROVINCE_SETTING_KEY, userId: contracts.id }, orderBy: { at: 'desc' } });
      expect(audit).not.toBeNull();
      const got = (await api(t.app, contracts).get('/cau-hinh-danh-muc-tinh').expect(200)).body;
      expect(matchProvinceName(got, 'Quảng Nam')?.ma).toBe('DA_NANG');
    } finally {
      if (before) await t.prisma.appSetting.update({ where: { key: PROVINCE_SETTING_KEY }, data: { value: before.value as object } });
      else await t.prisma.appSetting.deleteMany({ where: { key: PROVINCE_SETTING_KEY } });
    }
  });
});
