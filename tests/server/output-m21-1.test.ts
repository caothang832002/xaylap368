// M21-1 (docs/54 mục 3.1, 3.8, 4.5, 5): danh mục loại công việc (cây, nạp sẵn 7 nhóm ví dụ), gắn dòng BOQ với loại công việc
// kèm hệ số quy đổi và gợi ý từ dự án khác, định mức hao phí nội bộ (giờ công, giờ máy theo loại máy) có hiệu lực, phiên bản,
// duyệt (IAM-02) và nhập Excel; quyền mới SAN_LUONG_*, HIEU_QUA_*, NANG_SUAT_*; cấu hình sanLuong.
// Toàn bộ dữ liệu trong tệp kiểm thử này là dữ liệu giả lập.
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS, ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { DEFAULT_OUTPUT_CONFIG, DEFAULT_WORK_TYPE_GROUPS, OutputConfigInput, outputConfigOf } from '../../app/server/src/output/output-config.js';
import {
  convertQuantity,
  effectiveProductivityNormAt,
  findProductivityNormTable,
  formatNormRate,
  parseConversionFactor,
  parseExcelNormCell,
  parseMachineUnitCell,
  resolveEffectiveNorm,
  suggestWorkTypeForBoqLine,
  workTypeDescendants,
  workTypeOutline,
} from '../../app/server/src/output/productivity-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

async function buildXlsx(rows: (string | number | null)[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('DinhMuc');
  for (const r of rows) sheet.addRow(r);
  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}

describe('M21-1: quyền, cấu hình sanLuong và hàm thuần định mức hao phí', () => {
  it('ma trận quyền M21 khớp docs/54 mục 5 (kế toán và chỉ huy trưởng không có HIEU_QUA_XEM; phòng kế hoạch không có DU_AN_XEM)', () => {
    const added = [
      'SAN_LUONG_XEM',
      'SAN_LUONG_KE_HOACH_SUA',
      'SAN_LUONG_KE_HOACH_DUYET',
      'HIEU_QUA_XEM',
      'HIEU_QUA_CHOT',
      'NANG_SUAT_SUA',
      'NANG_SUAT_DUYET',
      'SAN_LUONG_CAU_HINH',
    ] as const;
    for (const p of added) {
      expect(PERMISSIONS).toContain(p);
      expect(ROLE_PERMISSIONS.QUAN_TRI).toContain(p);
    }
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).toEqual(expect.arrayContaining(['SAN_LUONG_XEM', 'SAN_LUONG_KE_HOACH_SUA', 'NANG_SUAT_SUA']));
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).not.toContain('HIEU_QUA_XEM');
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).not.toContain('NANG_SUAT_DUYET');
    expect(ROLE_PERMISSIONS.KE_TOAN).toContain('SAN_LUONG_XEM');
    expect(ROLE_PERMISSIONS.KE_TOAN).not.toContain('HIEU_QUA_XEM');
    expect(ROLE_PERMISSIONS.KE_TOAN_TRUONG).toEqual(expect.arrayContaining(['SAN_LUONG_XEM', 'HIEU_QUA_XEM', 'HIEU_QUA_CHOT']));
    expect(ROLE_PERMISSIONS.GIAM_DOC_DU_AN).toEqual(
      expect.arrayContaining(['SAN_LUONG_XEM', 'SAN_LUONG_KE_HOACH_SUA', 'SAN_LUONG_KE_HOACH_DUYET', 'HIEU_QUA_XEM', 'NANG_SUAT_DUYET']),
    );
    expect(ROLE_PERMISSIONS.BAN_GIAM_DOC).toEqual(expect.arrayContaining(['SAN_LUONG_XEM', 'SAN_LUONG_KE_HOACH_DUYET', 'HIEU_QUA_XEM', 'NANG_SUAT_DUYET']));
    expect(ROLE_PERMISSIONS.PHONG_KE_HOACH).toEqual(expect.arrayContaining(['SAN_LUONG_XEM', 'SAN_LUONG_KE_HOACH_SUA', 'NANG_SUAT_SUA']));
    expect(ROLE_PERMISSIONS.PHONG_KE_HOACH).not.toContain('DU_AN_XEM');
    expect(ROLE_PERMISSIONS.PHONG_HOP_DONG).toEqual(expect.arrayContaining(['SAN_LUONG_XEM', 'NANG_SUAT_SUA']));
    expect(ROLE_PERMISSIONS.PHONG_HOP_DONG).not.toContain('NANG_SUAT_DUYET');
    for (const role of ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU', 'THU_KHO', 'KY_THUAT_HIEN_TRUONG'] as const) {
      for (const p of added) expect(ROLE_PERMISSIONS[role]).not.toContain(p);
    }
  });

  it('cấu hình sanLuong có mặc định đúng đặc tả và kiểm tra ràng buộc ngưỡng', () => {
    expect(DEFAULT_OUTPUT_CONFIG).toMatchObject({
      coSoDoanhThu: 'NGHIEM_THU',
      thuocDoHoanThanhKeHoach: 'NHAT_KY',
      gioTinhGiaThanhNgay: '20:00',
      tinhLaiKhiCoSuKien: true,
      nguongLechVangPhanVan: 1000,
      nguongLechDoPhanVan: 2000,
      soNgayLechLienTiepBao: 1,
      khoiLuongToiThieuPhanVan: 500,
      ngayNhacSanLuongThang: 20,
      nguongSanLuongThangPhanVan: 5000,
      tySuatLaiGopToiThieuPhanVan: null,
      tamNhinHuyDongThang: 3,
      soTuanChiaTuanHuyDong: 4,
      gioChayMayBinhQuanNgay: 8,
    });
    expect(outputConfigOf(null)).toEqual(DEFAULT_OUTPUT_CONFIG);
    expect(outputConfigOf({ coSoDoanhThu: 'THANH_TOAN_CHOT', tySuatLaiGopToiThieuPhanVan: 1200 }).coSoDoanhThu).toBe('THANH_TOAN_CHOT');
    expect(outputConfigOf({ nguongLechVangPhanVan: 3000, nguongLechDoPhanVan: 1000 })).toEqual(DEFAULT_OUTPUT_CONFIG);
    expect(OutputConfigInput.safeParse({ ...DEFAULT_OUTPUT_CONFIG, nguongLechVangPhanVan: 2500, nguongLechDoPhanVan: 2000 }).success).toBe(false);
    expect(OutputConfigInput.safeParse({ ...DEFAULT_OUTPUT_CONFIG, gioTinhGiaThanhNgay: '25:00' }).success).toBe(false);
  });

  it('cây loại công việc xếp đúng cấp, nhóm gốc và phát hiện nút con để chống vòng lặp', () => {
    const nodes = [
      { id: 'g1', code: 'CAU_MO_TRU', name: 'Cầu — mố trụ', parentId: null, sortOrder: 1 },
      { id: 'c1', code: 'BT_M300', name: 'Bê tông M300', parentId: 'g1', sortOrder: 2 },
      { id: 'c2', code: 'CT_THEP', name: 'Cốt thép', parentId: 'g1', sortOrder: 1 },
      { id: 'c1a', code: 'BT_M300_BOM', name: 'Bê tông M300 bơm', parentId: 'c1', sortOrder: 1 },
    ];
    const outline = workTypeOutline(nodes);
    expect(outline.map((o) => [o.node.code, o.level, o.groupCode])).toEqual([
      ['CAU_MO_TRU', 1, 'CAU_MO_TRU'],
      ['CT_THEP', 2, 'CAU_MO_TRU'],
      ['BT_M300', 2, 'CAU_MO_TRU'],
      ['BT_M300_BOM', 3, 'CAU_MO_TRU'],
    ]);
    expect([...workTypeDescendants(nodes, 'g1')].sort()).toEqual(['c1', 'c1a', 'c2']);
    expect([...workTypeDescendants(nodes, 'c1')]).toEqual(['c1a']);
  });

  it('hệ số quy đổi và chọn định mức hiệu lực ưu tiên dòng BOQ hơn loại công việc', () => {
    expect(parseConversionFactor('1')).toBe(1_000_000n);
    expect(parseConversionFactor('0,001')).toBe(1_000n);
    expect(parseConversionFactor('0')).toBeNull();
    expect(parseConversionFactor('-1')).toBeNull();
    // 1.500 kg × 0,001 = 1,5000 tấn (4 chữ số lẻ)
    expect(convertQuantity(15_000_000n, 1_000n)).toBe(15_000n);
    expect(formatNormRate(1_400_000n)).toBe('1.400000');

    const wtNorms = [
      { id: 'wt1', version: 1, status: 'DA_DUYET', effectiveFrom: day('2026-01-01') },
      { id: 'wt2', version: 2, status: 'DA_DUYET', effectiveFrom: day('2026-06-01') },
      { id: 'wt3', version: 3, status: 'CHO_DUYET', effectiveFrom: day('2026-05-01') },
    ];
    const boqNorms = [{ id: 'b1', version: 1, status: 'DA_DUYET', effectiveFrom: day('2026-07-01') }];
    expect(effectiveProductivityNormAt(wtNorms, day('2026-05-15'))?.id).toBe('wt1');
    expect(effectiveProductivityNormAt(wtNorms, day('2026-06-01'))?.id).toBe('wt2');
    expect(resolveEffectiveNorm(boqNorms, wtNorms, day('2026-06-15'))).toMatchObject({ source: 'LOAI_CONG_VIEC', norm: { id: 'wt2' } });
    expect(resolveEffectiveNorm(boqNorms, wtNorms, day('2026-07-01'))).toMatchObject({ source: 'DONG_BOQ', norm: { id: 'b1' } });
    expect(resolveEffectiveNorm([], [], day('2026-07-01'))).toEqual({ source: null, norm: null });
  });

  it('gợi ý gắn dòng BOQ ưu tiên trùng mã và tên > trùng mã > trùng tên, kèm cảnh báo khác đơn vị chuẩn', () => {
    const candidates = [
      {
        boqCode: 'AF.11213',
        boqDescription: 'Bê tông thân mố M300',
        boqUnit: 'm3',
        workTypeId: 'wt-bt',
        workTypeCode: 'BT_MO',
        workTypeName: 'Bê tông mố',
        standardUnit: 'm3',
        conversionFactor: '1.000000',
        updatedAt: day('2026-10-01'),
      },
      {
        boqCode: 'AB.11111',
        boqDescription: 'Đào đất nền đường cấp 3',
        boqUnit: '100m3',
        workTypeId: 'wt-dao',
        workTypeCode: 'DAO_DAT',
        workTypeName: 'Đào đất nền',
        standardUnit: 'm3',
        conversionFactor: '100.000000',
        updatedAt: day('2026-10-05'),
      },
    ];
    const exact = suggestWorkTypeForBoqLine({ code: 'af.11213', description: 'Bê tông thân mố M300', unit: 'm3' }, candidates);
    expect(exact).toMatchObject({ workTypeId: 'wt-bt', reason: 'TRUNG_MA_VA_TEN', conversionFactor: '1.000000', unitDiffers: false });

    const byNameDifferentUnit = suggestWorkTypeForBoqLine({ code: 'KHAC.99', description: 'Đào đất nền đường cấp 3', unit: '100m3' }, candidates);
    expect(byNameDifferentUnit).toMatchObject({ workTypeId: 'wt-dao', reason: 'TRUNG_TEN', conversionFactor: '100.000000', unitDiffers: true });

    expect(suggestWorkTypeForBoqLine({ code: 'KHONG_CO', description: 'Hạng mục lạ', unit: 'cái' }, candidates)).toBeNull();
  });

  it('đọc bảng Excel định mức hao phí nhận đủ cột và đơn vị máy', () => {
    const table = findProductivityNormTable(
      [
        {
          name: 'DinhMuc',
          rows: [
            ['ĐỊNH MỨC HAO PHÍ NỘI BỘ 368'],
            ['Mã loại công việc', 'Giờ công/đv', 'Loại máy', 'Giờ máy/đv', 'Đơn vị máy'],
            ['BT_MO', 1.4, 'Máy đào', 0.25, 'Giờ máy'],
            ['BT_MO', '', 'Máy lu', 0.1, 'Ca'],
          ],
        },
      ],
      'LOAI_CONG_VIEC',
    );
    expect(table?.rows).toHaveLength(2);
    expect(table?.rows[0]).toMatchObject({ rowNumber: 3, targetCode: 'BT_MO', laborHoursText: '1.4', machineType: 'Máy đào', machineRateText: '0.25' });
    expect(parseExcelNormCell(1.4)).toBe(1_400_000n);
    expect(parseMachineUnitCell('Giờ máy')).toBe('GIO_MAY');
    expect(parseMachineUnitCell('Ca')).toBe('CA');
    expect(parseMachineUnitCell('lít')).toBeNull();
    expect(findProductivityNormTable([{ name: 'A', rows: [['Mã hiệu', 'Nội dung']] }], 'DONG_BOQ')).toBeNull();
  });
});

describe.skipIf(!hasDatabase)('M21-1: API danh mục loại công việc, gắn BOQ, định mức hao phí nội bộ, cấu hình sanLuong (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let planning: TestUser; // PHONG_KE_HOACH toàn công ty (không có DU_AN_XEM)
  let exec: TestUser; // BAN_GIAM_DOC toàn công ty
  let chiefA: TestUser; // CHI_HUY_TRUONG dự án A
  let directorA: TestUser; // GIAM_DOC_DU_AN dự án A
  let chiefB: TestUser; // CHI_HUY_TRUONG dự án B
  let directorB: TestUser; // GIAM_DOC_DU_AN dự án B
  let projectA: string;
  let projectB: string;
  let contractA: string;
  let contractB: string;
  let lineA1: string;
  let lineA2: string;
  let lineB1: string;
  let lineB2: string;
  let codeA1: string;
  let codeA2: string;

  const get = async (user: TestUser, url: string, status = 200) => {
    const res = await api(t.app, user).get(url);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const post = async (user: TestUser, url: string, body?: object, status = 201) => {
    const res = await api(t.app, user).post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const put = async (user: TestUser, url: string, body: object, status = 200) => {
    const res = await api(t.app, user).put(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const del = async (user: TestUser, url: string, status = 200) => {
    const res = await api(t.app, user).delete(url);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectA = await createProject(t.prisma, 'Dự án sản lượng A giả lập');
    projectB = await createProject(t.prisma, 'Dự án sản lượng B giả lập');

    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    planning = await createUser(t.prisma, [{ role: 'PHONG_KE_HOACH', projectId: null }]);
    exec = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    chiefA = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    directorA = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: projectA }]);
    chiefB = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectB }]);
    directorB = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: projectB }]);

    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập M21-1', ['CHU_DAU_TU']);
    const company368 = await createPartner(t.prisma, 'Xây lắp 368 (giả lập M21-1)', ['THANH_VIEN_LIEN_DANH'], true);

    const cA = await createContractViaApi(t.app, admin, projectA, {
      chieu: 'NHAN_THAU',
      so: uniq('HĐ-M21A'),
      ngayKy: '2026-01-01',
      benGiaoId: investor.id,
      benNhanId: company368.id,
      giaTri: '1000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    contractA = cA.id;
    const cB = await createContractViaApi(t.app, admin, projectB, {
      chieu: 'NHAN_THAU',
      so: uniq('HĐ-M21B'),
      ngayKy: '2026-01-01',
      benGiaoId: investor.id,
      benNhanId: company368.id,
      giaTri: '1000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    contractB = cB.id;

    codeA1 = `AF.${uniq('10')}`;
    codeA2 = `AB.${uniq('20')}`;
    lineA1 = (
      await post(admin, `/phien-ban/${cA.versions[0].id}/boq`, {
        phanId: cA.parts[0].id,
        maHieu: codeA1,
        noiDung: 'Bê tông thân mố M300 giả lập',
        donVi: 'm3',
        khoiLuong: '200',
        donGia: '2500000',
      })
    ).lineKey;
    lineA2 = (
      await post(admin, `/phien-ban/${cA.versions[0].id}/boq`, {
        phanId: cA.parts[0].id,
        maHieu: codeA2,
        noiDung: 'Đào đất nền đường cấp 3 giả lập',
        donVi: '100m3',
        khoiLuong: '50',
        donGia: '4000000',
      })
    ).lineKey;
    await activateViaApi(t.app, admin, directorA, cA.versions[0].id, { ngayHieuLuc: '2026-01-01' });

    lineB1 = (
      await post(admin, `/phien-ban/${cB.versions[0].id}/boq`, {
        phanId: cB.parts[0].id,
        maHieu: codeA1,
        noiDung: 'Bê tông thân mố M300 giả lập',
        donVi: 'm3',
        khoiLuong: '120',
        donGia: '2600000',
      })
    ).lineKey;
    lineB2 = (
      await post(admin, `/phien-ban/${cB.versions[0].id}/boq`, {
        phanId: cB.parts[0].id,
        maHieu: `KHAC.${uniq('9')}`,
        noiDung: 'Đào đất nền đường cấp 3 giả lập',
        donVi: '100m3',
        khoiLuong: '30',
        donGia: '4100000',
      })
    ).lineKey;
    await activateViaApi(t.app, admin, directorB, cB.versions[0].id, { ngayHieuLuc: '2026-01-01' });
  });

  afterAll(async () => {
    await t.close();
  });

  it('nạp sẵn đúng 7 nhóm loại công việc làm ví dụ; phòng kế hoạch lập, sửa, ngừng dùng, xóa loại công việc và chống vòng lặp', async () => {
    const initial = await get(planning, '/loai-cong-viec');
    for (const grp of DEFAULT_WORK_TYPE_GROUPS) {
      const found = initial.find((x: { ma: string }) => x.ma === grp.code);
      expect(found, `thiếu nhóm ${grp.code}`).toMatchObject({ ma: grp.code, ten: grp.name, laNhom: true, trangThai: 'DANG_DUNG' });
    }
    const bridgeGroup = initial.find((x: { ma: string }) => x.ma === 'CAU_MO_TRU');

    // Chỉ huy trưởng gán theo dự án không sửa được danh mục toàn công ty
    await post(chiefA, '/loai-cong-viec', { ma: uniq('CV'), ten: 'Không được phép', donViChuan: 'm3' }, 403);

    // Loại công việc cụ thể bắt buộc có đơn vị chuẩn
    await post(planning, '/loai-cong-viec', { ma: uniq('CV'), ten: 'Thiếu đơn vị', chaId: bridgeGroup.id }, 400);

    const code1 = `WT_${uniq('BT')}`.toUpperCase();
    const created = await post(planning, '/loai-cong-viec', { ma: code1, ten: 'Bê tông mố trụ M300', chaId: bridgeGroup.id, donViChuan: 'm3' });
    expect(created.mucMoi).toMatchObject({ ma: code1, laNhom: false, nhomMa: 'CAU_MO_TRU', cap: 2, donViChuan: 'm3' });

    // Trùng mã → 409
    await post(planning, '/loai-cong-viec', { ma: code1, ten: 'Trùng mã', donViChuan: 'm3' }, 409);

    const codeChild = `WT_${uniq('CON')}`.toUpperCase();
    const child = await post(planning, '/loai-cong-viec', { ma: codeChild, ten: 'Bê tông bơm', chaId: created.mucMoi.id, donViChuan: 'm3' });
    // Chặn chuyển cha vào con (vòng lặp)
    await put(planning, `/loai-cong-viec/${created.mucMoi.id}`, { chaId: child.mucMoi.id }, 400);
    // Chặn xóa khi còn con
    await del(planning, `/loai-cong-viec/${created.mucMoi.id}`, 409);

    // Xóa con rồi sửa & ngừng dùng cha
    await del(planning, `/loai-cong-viec/${child.mucMoi.id}`, 200);
    const updated = await put(planning, `/loai-cong-viec/${created.mucMoi.id}`, { ten: 'Bê tông mố trụ M300 (đã sửa)', trangThai: 'NGUNG_DUNG' });
    expect(updated.muc).toMatchObject({ ten: 'Bê tông mố trụ M300 (đã sửa)', trangThai: 'NGUNG_DUNG' });
    await del(planning, `/loai-cong-viec/${created.mucMoi.id}`, 200);
  });

  it('gắn dòng BOQ với loại công việc có hệ số quy đổi, chặn gắn nhóm và gợi ý từ dự án khác không lộ dữ liệu dự án', async () => {
    const catalog = await get(planning, '/loai-cong-viec');
    const bridgeGroup = catalog.find((x: { ma: string }) => x.ma === 'CAU_MO_TRU');
    const roadGroup = catalog.find((x: { ma: string }) => x.ma === 'NEN_DUONG');

    const wtBt = (await post(planning, '/loai-cong-viec', { ma: `BT_${uniq('A')}`.toUpperCase(), ten: 'Bê tông thân mố', chaId: bridgeGroup.id, donViChuan: 'm3' })).mucMoi;
    const wtDao = (await post(planning, '/loai-cong-viec', { ma: `DAO_${uniq('A')}`.toUpperCase(), ten: 'Đào đất nền', chaId: roadGroup.id, donViChuan: 'm3' })).mucMoi;

    // Không cho gắn nhóm phân loại
    await put(chiefA, `/hop-dong/${contractA}/boq-loai-cong-viec`, { dong: [{ dongBoqKey: lineA1, loaiCongViecId: bridgeGroup.id }] }, 400);
    // Không cho gắn hệ số quy đổi <= 0
    await put(chiefA, `/hop-dong/${contractA}/boq-loai-cong-viec`, { dong: [{ dongBoqKey: lineA1, loaiCongViecId: wtBt.id, heSoQuyDoi: '0' }] }, 400);
    // Người dự án B không xem và không sửa hợp đồng dự án A
    await get(chiefB, `/hop-dong/${contractA}/boq-loai-cong-viec`, 404);
    await put(chiefB, `/hop-dong/${contractA}/boq-loai-cong-viec`, { dong: [{ dongBoqKey: lineA1, loaiCongViecId: wtBt.id }] }, 404);

    // Chỉ huy trưởng dự án A gắn cả hai dòng BOQ (dòng 2 có hệ số quy đổi 100 vì 100m3 -> m3)
    const assigned = await put(chiefA, `/hop-dong/${contractA}/boq-loai-cong-viec`, {
      dong: [
        { dongBoqKey: lineA1, loaiCongViecId: wtBt.id },
        { dongBoqKey: lineA2, loaiCongViecId: wtDao.id, heSoQuyDoi: '100' },
      ],
    });
    expect(assigned.dong.find((d: { dongBoqKey: string }) => d.dongBoqKey === lineA1).daGan).toMatchObject({ loaiCongViecId: wtBt.id, heSoQuyDoi: '1.000000' });
    expect(assigned.dong.find((d: { dongBoqKey: string }) => d.dongBoqKey === lineA2).daGan).toMatchObject({ loaiCongViecId: wtDao.id, heSoQuyDoi: '100.000000' });

    // Không xóa được loại công việc đã gắn dòng BOQ
    await del(planning, `/loai-cong-viec/${wtBt.id}`, 409);

    // Dự án B mở gợi ý: nhận gợi ý từ mã và tên trùng với dự án A, nhưng CHƯA tự lưu và không lộ mã dự án/hợp đồng A
    const suggestions = await get(chiefB, `/hop-dong/${contractB}/boq-loai-cong-viec/goi-y`);
    const s1 = suggestions.goiY.find((x: { dongBoqKey: string }) => x.dongBoqKey === lineB1);
    const s2 = suggestions.goiY.find((x: { dongBoqKey: string }) => x.dongBoqKey === lineB2);
    expect(s1).toMatchObject({ loaiCongViecId: wtBt.id, lyDo: 'TRUNG_MA_VA_TEN', heSoQuyDoiGoiY: '1.000000', khacDonViChuan: false });
    expect(s2).toMatchObject({ loaiCongViecId: wtDao.id, lyDo: 'TRUNG_TEN', heSoQuyDoiGoiY: '100.000000', khacDonViChuan: true });
    expect(JSON.stringify(suggestions)).not.toContain(projectA);
    expect(JSON.stringify(suggestions)).not.toContain(contractA);

    // Bỏ gắn dòng lineA2 bằng null
    const afterUnlink = await put(chiefA, `/hop-dong/${contractA}/boq-loai-cong-viec`, { dong: [{ dongBoqKey: lineA2, loaiCongViecId: null }] });
    expect(afterUnlink.dong.find((d: { dongBoqKey: string }) => d.dongBoqKey === lineA2).daGan).toBeNull();
  });

  it('định mức hao phí nội bộ: phiên bản, hiệu lực, trả lại, IAM-02 không tự duyệt, ghi đè dòng BOQ ưu tiên hơn loại công việc', async () => {
    const catalog = await get(planning, '/loai-cong-viec');
    const roadGroup = catalog.find((x: { ma: string }) => x.ma === 'NEN_DUONG');
    const wt = (await post(planning, '/loai-cong-viec', { ma: `DM_${uniq('N')}`.toUpperCase(), ten: 'Đắp đất K95', chaId: roadGroup.id, donViChuan: 'm3' })).mucMoi;

    // Gắn lineA2 với wt để kiểm tra ưu tiên DONG_BOQ > LOAI_CONG_VIEC
    await put(chiefA, `/hop-dong/${contractA}/boq-loai-cong-viec`, { dong: [{ dongBoqKey: lineA2, loaiCongViecId: wt.id, heSoQuyDoi: '100' }] });

    // Từ chối loại máy không nằm trong danh mục máy thi công
    await post(
      planning,
      '/dinh-muc-hao-phi',
      { loaiCongViecId: wt.id, tuNgay: '2026-02-01', haoPhiNhanCong: '0.8', may: [{ loaiMay: 'Máy không tồn tại', donVi: 'GIO_MAY', haoPhi: '0.2' }] },
      400,
    );

    // Lập bản 1 toàn công ty (phòng kế hoạch)
    const v1 = await post(planning, '/dinh-muc-hao-phi', {
      loaiCongViecId: wt.id,
      tuNgay: '2026-02-01',
      haoPhiNhanCong: '0.85',
      may: [
        { loaiMay: 'Máy đào', donVi: 'GIO_MAY', haoPhi: '0.15' },
        { loaiMay: 'Máy lu', donVi: 'CA', haoPhi: '0.02' },
      ],
    });
    expect(v1).toMatchObject({ phamVi: 'LOAI_CONG_VIEC', phienBan: 1, trangThai: 'NHAP', haoPhiNhanCong: '0.850000' });
    expect(v1.may).toHaveLength(2);

    // Không cho lập bản 2 khi bản 1 còn NHAP
    await post(planning, '/dinh-muc-hao-phi', { loaiCongViecId: wt.id, tuNgay: '2026-03-01', haoPhiNhanCong: '0.8' }, 409);

    // Trình duyệt
    await post(planning, `/dinh-muc-hao-phi/${v1.id}/trinh-duyet`, undefined, 201);
    // Đang chờ duyệt không sửa được
    await put(planning, `/dinh-muc-hao-phi/${v1.id}`, { tuNgay: '2026-02-01', haoPhiNhanCong: '0.9' }, 409);
    // Giám đốc dự án gán theo dự án không duyệt được định mức toàn công ty
    await post(directorA, `/dinh-muc-hao-phi/${v1.id}/duyet`, undefined, 403);
    // Ban giám đốc trả lại có lý do → về NHAP
    const returned = await post(exec, `/dinh-muc-hao-phi/${v1.id}/tra-lai`, { lyDo: 'Cập nhật lại hao phí máy lu' });
    expect(returned).toMatchObject({ trangThai: 'NHAP', lyDoTraLai: 'Cập nhật lại hao phí máy lu' });
    // Sửa nháp và trình lại
    await put(planning, `/dinh-muc-hao-phi/${v1.id}`, {
      tuNgay: '2026-02-01',
      haoPhiNhanCong: '0.8',
      may: [{ loaiMay: 'Máy đào', donVi: 'GIO_MAY', haoPhi: '0.18' }],
    });
    await post(planning, `/dinh-muc-hao-phi/${v1.id}/trinh-duyet`);
    // Ban giám đốc duyệt
    const approvedV1 = await post(exec, `/dinh-muc-hao-phi/${v1.id}/duyet`);
    expect(approvedV1).toMatchObject({ trangThai: 'DA_DUYET', nguoiDuyetId: exec.id });

    // Bản đã duyệt không sửa, không hủy được
    await put(planning, `/dinh-muc-hao-phi/${v1.id}`, { tuNgay: '2026-02-01', haoPhiNhanCong: '0.5' }, 409);
    await post(planning, `/dinh-muc-hao-phi/${v1.id}/huy`, { lyDo: 'Thử hủy' }, 409);

    // IAM-02: quản trị (có cả NANG_SUAT_SUA và NANG_SUAT_DUYET) lập và trình bản 2 (nguồn BO_THAM_KHAO) KHÔNG được tự duyệt
    await post(admin, '/dinh-muc-hao-phi', { loaiCongViecId: wt.id, tuNgay: '2026-05-01', haoPhiNhanCong: '0.75' }, 400); // thiếu lý do điều chỉnh
    // M21-6: mã bộ số liệu tham khảo phải là bộ đã duyệt.
    const refBody = { loaiCongViecId: wt.id, tuNgay: '2026-05-01', haoPhiNhanCong: '0.75', nguon: 'BO_THAM_KHAO', maBoThamKhao: 'BTK-2026-01', lyDo: 'Cập nhật theo bộ số liệu tham khảo dự án trước' };
    await post(admin, '/dinh-muc-hao-phi', refBody, 400); // chưa có bộ
    await t.prisma.productivityReferenceSet.upsert({
      where: { code: 'BTK-2026-01' }, update: { status: 'DA_DUYET' },
      create: { code: 'BTK-2026-01', workTypeId: wt.id, sourceProjectId: randomUUID(), fromDate: new Date('2025-03-01'), toDate: new Date('2025-06-30'), priceMonth: new Date('2025-04-01'), status: 'DA_DUYET' },
    });
    const v2 = await post(admin, '/dinh-muc-hao-phi', {
      loaiCongViecId: wt.id,
      tuNgay: '2026-05-01',
      haoPhiNhanCong: '0.75',
      nguon: 'BO_THAM_KHAO',
      maBoThamKhao: 'BTK-2026-01',
      lyDo: 'Cập nhật theo bộ số liệu tham khảo dự án trước',
    });
    expect(v2).toMatchObject({ phienBan: 2, nguon: 'BO_THAM_KHAO', maBoThamKhao: 'BTK-2026-01' });
    await post(admin, `/dinh-muc-hao-phi/${v2.id}/trinh-duyet`);
    await post(admin, `/dinh-muc-hao-phi/${v2.id}/duyet`, undefined, 403); // IAM-02
    await post(exec, `/dinh-muc-hao-phi/${v2.id}/duyet`);

    // Kiểm tra bản hiệu lực theo ngày
    const atApr = await get(planning, `/dinh-muc-hao-phi?loaiCongViecId=${wt.id}&ngay=2026-04-15`);
    expect(atApr.phienBan.find((x: { id: string }) => x.id === v1.id).dangHieuLuc).toBe(true);
    expect(atApr.phienBan.find((x: { id: string }) => x.id === v2.id).dangHieuLuc).toBe(false);
    const atMay = await get(planning, `/dinh-muc-hao-phi?loaiCongViecId=${wt.id}&ngay=2026-05-15`);
    expect(atMay.phienBan.find((x: { id: string }) => x.id === v2.id).dangHieuLuc).toBe(true);

    // Lập định mức ghi đè riêng dòng BOQ của hợp đồng A (chỉ huy trưởng lập, giám đốc dự án A duyệt)
    const boqNorm = await post(chiefA, `/hop-dong/${contractA}/dinh-muc-hao-phi`, {
      dongBoqKey: lineA2,
      tuNgay: '2026-06-01',
      haoPhiNhanCong: '0.6',
      may: [{ loaiMay: 'Máy lu', donVi: 'GIO_MAY', haoPhi: '0.25' }],
    });
    expect(boqNorm).toMatchObject({ phamVi: 'DONG_BOQ', duAnId: projectA, hopDongId: contractA, dongBoqKey: lineA2 });
    await post(chiefA, `/dinh-muc-hao-phi/${boqNorm.id}/trinh-duyet`);
    // Giám đốc dự án B không thấy và không duyệt được định mức dự án A
    await get(directorB, `/dinh-muc-hao-phi/${boqNorm.id}`, 404);
    await post(directorB, `/dinh-muc-hao-phi/${boqNorm.id}/duyet`, undefined, 404);
    await post(directorA, `/dinh-muc-hao-phi/${boqNorm.id}/duyet`);

    // Tra định mức hiệu lực cho dòng BOQ: tháng 5 lấy theo loại công việc (v2), tháng 6 lấy ghi đè dòng BOQ
    const resolvedMay = await get(chiefA, `/hop-dong/${contractA}/dinh-muc-hao-phi/hieu-luc?ngay=2026-05-15`);
    expect(resolvedMay.dong.find((d: { dongBoqKey: string }) => d.dongBoqKey === lineA2)).toMatchObject({
      nguonApDung: 'LOAI_CONG_VIEC',
      dinhMuc: { id: v2.id, haoPhiNhanCong: '0.750000' },
    });
    const resolvedJun = await get(chiefA, `/hop-dong/${contractA}/dinh-muc-hao-phi/hieu-luc?ngay=2026-06-15`);
    expect(resolvedJun.dong.find((d: { dongBoqKey: string }) => d.dongBoqKey === lineA2)).toMatchObject({
      nguonApDung: 'DONG_BOQ',
      dinhMuc: { id: boqNorm.id, haoPhiNhanCong: '0.600000' },
    });
  });

  it('tải mẫu và nhập Excel định mức hao phí (đọc thử trước, có lỗi không ghi, ghi tạo bản nháp cho cả hai phạm vi)', async () => {
    const tpl = await api(t.app, planning).get('/tep-mau-dinh-muc-hao-phi');
    expect(tpl.status).toBe(200);

    const catalog = await get(planning, '/loai-cong-viec');
    const culvertGroup = catalog.find((x: { ma: string }) => x.ma === 'CONG');
    const wtCode = `EX_${uniq('C')}`.toUpperCase();
    const wt = (await post(planning, '/loai-cong-viec', { ma: wtCode, ten: 'Lắp đặt cống D1000', chaId: culvertGroup.id, donViChuan: 'm' })).mucMoi;

    // Tệp có lỗi (loại máy không có) → không ghi kể cả khi truyền ghi=1
    const badFile = await buildXlsx([
      ['Mã loại công việc', 'Giờ công/đv', 'Loại máy', 'Giờ máy/đv', 'Đơn vị máy'],
      [wtCode, 2.5, 'Máy bay phản lực', 0.5, 'GIO_MAY'],
    ]);
    const badRes = await api(t.app, planning).upload('/dinh-muc-hao-phi/nhap-excel?ghi=1&ngayHieuLuc=2026-03-01', badFile, 'loi.xlsx');
    expect(badRes.status).toBe(201);
    expect(badRes.body.daGhi).toBe(false);
    expect(badRes.body.loi.length).toBeGreaterThan(0);

    // Tệp hợp lệ có 2 dòng máy cho cùng 1 loại công việc
    const goodFile = await buildXlsx([
      ['BẢNG ĐỊNH MỨC GIẢ LẬP'],
      ['Mã loại công việc', 'Giờ công/đv', 'Loại máy', 'Giờ máy/đv', 'Đơn vị máy', 'Ngày hiệu lực'],
      [wtCode, 2.5, 'Máy đào', 0.4, 'Giờ máy', '2026-03-01'],
      [wtCode, '', 'Cần cẩu', 0.15, 'Ca', '2026-03-01'],
    ]);
    // Đọc thử (không ghi)
    const dryRes = await api(t.app, planning).upload('/dinh-muc-hao-phi/nhap-excel', goodFile, 'dinh-muc.xlsx');
    expect(dryRes.status).toBe(201);
    expect(dryRes.body).toMatchObject({ daGhi: false, soDongDoc: 2, soDinhMuc: 1, loi: [] });

    // Ghi thật
    const commitRes = await api(t.app, planning).upload('/dinh-muc-hao-phi/nhap-excel?ghi=1', goodFile, 'dinh-muc.xlsx');
    expect(commitRes.status).toBe(201);
    expect(commitRes.body).toMatchObject({ daGhi: true, soDinhMuc: 1, loi: [] });
    expect(commitRes.body.daTaoIds).toHaveLength(1);
    const createdNorm = await get(planning, `/dinh-muc-hao-phi/${commitRes.body.daTaoIds[0]}`);
    expect(createdNorm).toMatchObject({ loaiCongViecId: wt.id, trangThai: 'NHAP', tuNgay: '2026-03-01', haoPhiNhanCong: '2.500000' });
    expect(createdNorm.may).toHaveLength(2);

    // Nhập Excel định mức ghi đè theo mã dòng BOQ của hợp đồng A
    const boqFile = await buildXlsx([
      ['Mã dòng BOQ', 'Giờ công/đv', 'Loại máy', 'Giờ máy/đv'],
      [codeA1, 1.35, 'Cần cẩu', 0.2],
    ]);
    const boqImport = await api(t.app, chiefA).upload(`/hop-dong/${contractA}/dinh-muc-hao-phi/nhap-excel?ghi=1&ngayHieuLuc=2026-04-01`, boqFile, 'boq-dm.xlsx');
    expect(boqImport.status).toBe(201);
    expect(boqImport.body).toMatchObject({ daGhi: true, soDinhMuc: 1, loi: [] });
    const boqNorm = await get(chiefA, `/dinh-muc-hao-phi/${boqImport.body.daTaoIds[0]}`);
    expect(boqNorm).toMatchObject({ phamVi: 'DONG_BOQ', dongBoqKey: lineA1, trangThai: 'NHAP', haoPhiNhanCong: '1.350000' });
  });

  it('cấu hình sanLuong: mọi người nội bộ đọc được, chỉ quản trị (SAN_LUONG_CAU_HINH) sửa được', async () => {
    const initial = await get(chiefA, '/cau-hinh-san-luong');
    expect(initial.macDinh).toEqual(DEFAULT_OUTPUT_CONFIG);

    // Ban giám đốc và phòng kế hoạch không có SAN_LUONG_CAU_HINH → 403
    await put(exec, '/cau-hinh-san-luong', DEFAULT_OUTPUT_CONFIG, 403);
    await put(planning, '/cau-hinh-san-luong', DEFAULT_OUTPUT_CONFIG, 403);

    // Ngưỡng đỏ < ngưỡng vàng → 400
    await put(admin, '/cau-hinh-san-luong', { ...DEFAULT_OUTPUT_CONFIG, nguongLechVangPhanVan: 2500, nguongLechDoPhanVan: 2000 }, 400);

    // Quản trị cập nhật hợp lệ
    const updated = {
      ...DEFAULT_OUTPUT_CONFIG,
      coSoDoanhThu: 'THANH_TOAN_CHOT' as const,
      gioTinhGiaThanhNgay: '21:30',
      tySuatLaiGopToiThieuPhanVan: 1200,
      tamNhinHuyDongThang: 6,
    };
    const saved = await put(admin, '/cau-hinh-san-luong', updated);
    expect(saved).toEqual(updated);
    const reloaded = await get(planning, '/cau-hinh-san-luong');
    expect(reloaded).toMatchObject(updated);

    // Khôi phục mặc định để không ảnh hưởng kiểm thử khác
    await put(admin, '/cau-hinh-san-luong', DEFAULT_OUTPUT_CONFIG);
  });

  it('hủy bản định mức nháp/chờ duyệt có lý do cho phép lập lại; tài khoản ngoài bị chặn mọi đường dẫn M21-1', async () => {
    const catalog = await get(planning, '/loai-cong-viec');
    const otherGroup = catalog.find((x: { ma: string }) => x.ma === 'KHAC');
    const wt = (await post(planning, '/loai-cong-viec', { ma: `HUY_${uniq('X')}`.toUpperCase(), ten: 'Công tác thử hủy', chaId: otherGroup.id, donViChuan: 'cái' })).mucMoi;

    const draft = await post(planning, '/dinh-muc-hao-phi', { loaiCongViecId: wt.id, tuNgay: '2026-07-01', haoPhiNhanCong: '1.2' });
    await post(planning, `/dinh-muc-hao-phi/${draft.id}/huy`, { lyDo: '' }, 400);
    const cancelled = await post(planning, `/dinh-muc-hao-phi/${draft.id}/huy`, { lyDo: 'Nhập nhầm đơn vị' });
    expect(cancelled).toMatchObject({ trangThai: 'HUY', lyDoHuy: 'Nhập nhầm đơn vị' });

    // Sau khi hủy bản 1, lập được bản 2 không cần lý do điều chỉnh vì chưa có bản nào DA_DUYET
    const v2 = await post(planning, '/dinh-muc-hao-phi', { loaiCongViecId: wt.id, tuNgay: '2026-07-01', haoPhiNhanCong: '1.5' });
    expect(v2).toMatchObject({ phienBan: 2, trangThai: 'NHAP' });

    // Tài khoản ngoài bị chặn từ cổng
    const extPartner = await createPartner(t.prisma, 'Thầu phụ giả lập M21-1', ['THAU_PHU']);
    const extUser = await t.prisma.user.create({
      data: {
        username: uniq('ngoai-m21'),
        fullName: 'Tài khoản ngoài giả lập',
        passwordHash: 'khong-dang-nhap',
        external: true,
        partnerId: extPartner.id,
        roles: { create: [{ role: 'THAU_PHU', projectId: projectA }] },
      },
    });
    const { issueToken } = await import('../../app/server/src/auth/token.js');
    const ext: TestUser = { id: extUser.id, token: issueToken(extUser.id) };
    await get(ext, '/loai-cong-viec', 403);
    await get(ext, '/cau-hinh-san-luong', 403);
    await get(ext, '/dinh-muc-hao-phi', 403);
    await get(ext, `/hop-dong/${contractA}/boq-loai-cong-viec`, 403);
  });
});
