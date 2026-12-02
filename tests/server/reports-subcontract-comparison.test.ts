// M25-3 (docs/58 mục B.4 số 3, B.5, B.6; kiểm thử B.9 số 1–5, 7):
// Bảng ghép nhận – giao (SubcontractLineMapping, hệ số quy đổi, gợi ý theo dòng cha/mã/tên, quyền GHEP_GIAO_NHAN_SUA)
// và báo cáo dựng sẵn "So sánh khối lượng giao – nhận" (`SO_SANH_GIAO_NHAN`).
// Dữ liệu trong tệp này đều là giả lập.

import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS, ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { findSensitiveRoute } from '../../app/server/src/access/sensitive-routes.js';
import { findReport } from '../../app/server/src/reports/catalog/index.js';
import {
  buildSubcontractComparison,
  lineCompositeKey,
  type ComparisonBoqLineInput,
  type ComparisonMappingInput,
  type LineExecutionMetrics,
} from '../../app/server/src/reports/catalog/subcontract-comparison-calc.js';
import { SUBCONTRACT_COMPARISON_REPORT_CODE } from '../../app/server/src/reports/catalog/subcontract-comparison.report.js';
import { MANAGEMENT_DISCLAIMER } from '../../app/server/src/reports/report-excel.js';
import {
  convertSubcontractQuantity,
  effectiveSubcontractUnitPrice,
  formatConversionFactor,
  parseConversionFactor,
  suggestSubcontractMappings,
} from '../../app/server/src/reports/subcontract-mapping-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const Q = 10_000n;

async function readXlsxRows(buffer: Buffer): Promise<(string | number | null)[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  const rows: (string | number | null)[][] = [];
  ws.eachRow((row) => {
    const vals = (row.values as unknown[]).slice(1).map((v) => (v === undefined || v === null ? null : (v as string | number)));
    rows.push(vals);
  });
  return rows;
}

// ---------------------------------------------------------------------------
// 1. Kiểm thử hàm thuần và phân quyền (không cần CSDL)
// ---------------------------------------------------------------------------

describe('M25-3: hàm thuần bảng ghép nhận – giao và báo cáo SO_SANH_GIAO_NHAN', () => {
  it('quyền GHEP_GIAO_NHAN_SUA mặc định cấp cho quản trị, phòng hợp đồng, giám đốc dự án; không cấp cho vai trò ngoài', () => {
    expect(PERMISSIONS).toContain('GHEP_GIAO_NHAN_SUA');
    expect(ROLE_PERMISSIONS.QUAN_TRI).toContain('GHEP_GIAO_NHAN_SUA');
    expect(ROLE_PERMISSIONS.PHONG_HOP_DONG).toContain('GHEP_GIAO_NHAN_SUA');
    expect(ROLE_PERMISSIONS.GIAM_DOC_DU_AN).toContain('GHEP_GIAO_NHAN_SUA');

    for (const role of [
      'CHI_HUY_TRUONG',
      'KY_THUAT_HIEN_TRUONG',
      'THU_KHO',
      'KE_TOAN',
      'TU_VAN_GIAM_SAT',
      'CHU_DAU_TU',
      'THAU_PHU',
    ] as const) {
      expect(ROLE_PERMISSIONS[role], role).not.toContain('GHEP_GIAO_NHAN_SUA');
    }

    const report = findReport(SUBCONTRACT_COMPARISON_REPORT_CODE);
    expect(report).not.toBeNull();
    expect(report?.nhom).toBe('KHOI_LUONG_SAN_LUONG');
    expect(report?.quyenCan).toEqual(['DU_AN_XEM']);
    expect(report?.nhomNhayCam).toBe('DON_GIA');
    expect(findSensitiveRoute('GET', '/api/bao-cao/:ma/xuat-excel')).toMatchObject({
      kind: 'XUAT_NHAY_CAM',
      category: 'DON_GIA',
    });
  });

  it('phân tích, định dạng hệ số quy đổi và tính quy đổi khối lượng – đơn giá bằng số nguyên bigint', () => {
    expect(parseConversionFactor(undefined)).toBe(10_000n);
    expect(parseConversionFactor('')).toBe(10_000n);
    expect(parseConversionFactor('1')).toBe(10_000n);
    expect(parseConversionFactor('0,5')).toBe(5_000n);
    expect(parseConversionFactor('1.25')).toBe(12_500n);
    expect(parseConversionFactor('0')).toBeNull();
    expect(parseConversionFactor('-1')).toBeNull();
    expect(parseConversionFactor('abc')).toBeNull();
    expect(parseConversionFactor('1.12345')).toBeNull();

    expect(formatConversionFactor(10_000n)).toBe('1');
    expect(formatConversionFactor(5_000n)).toBe('0.5');
    expect(formatConversionFactor(12_500n)).toBe('1.25');
    expect(formatConversionFactor(12_345n)).toBe('1.2345');

    // 160 đơn vị giao thầu × hệ số 0.5 = 80 đơn vị nhận thầu; đơn giá 800.000 / 0.5 = 1.600.000 đồng.
    expect(convertSubcontractQuantity(160n * Q, 5_000n)).toBe(80n * Q);
    expect(effectiveSubcontractUnitPrice(800_000n, 5_000n)).toBe(1_600_000n);
    expect(convertSubcontractQuantity(40n * Q, 12_500n)).toBe(50n * Q);
    expect(effectiveSubcontractUnitPrice(1_250_000n, 12_500n)).toBe(1_000_000n);
  });

  it('gợi ý ghép nhận – giao ưu tiên dòng cha, trùng mã hiệu, trùng tên, tên gần đúng và bỏ qua dòng đã ghép', () => {
    const mainLines = [
      { lineKey: 'mk1', code: 'AF.11213', description: 'Đổ bê tông bệ trụ M300', unit: 'm3' },
      { lineKey: 'mk2', code: 'AF.22110', description: 'Gia công lắp dựng cốt thép thân trụ', unit: 'tấn' },
      { lineKey: 'mk3', code: 'AG.10000', description: 'Ván khuôn bệ trụ', unit: 'm2' },
    ];
    const subLines = [
      { lineKey: 'sk-parent', code: 'KHAC', description: 'Công việc khác tên', unit: 'm2', parentLineKey: 'mk3' },
      { lineKey: 'sk-code', code: 'af.11213', description: 'Bê tông bệ trụ', unit: 'm3', parentLineKey: null },
      { lineKey: 'sk-name', code: null, description: 'Gia công lắp dựng cốt thép thân trụ cầu', unit: 'tấn', parentLineKey: null },
      { lineKey: 'sk-mapped', code: 'AF.11213', description: 'Đã ghép từ trước', unit: 'm3', parentLineKey: null },
      { lineKey: 'sk-unmatched', code: 'ZZ.99', description: 'Vận chuyển rác thải ngoài hạng mục', unit: 'chuyến', parentLineKey: null },
    ];

    const suggestions = suggestSubcontractMappings(subLines, mainLines, new Set(['sk-mapped']));
    expect(suggestions).toHaveLength(3);
    expect(suggestions[0]).toMatchObject({ subcontractLineKey: 'sk-parent', mainLineKey: 'mk3', doTuongDong: 100 });
    expect(suggestions[1]).toMatchObject({ subcontractLineKey: 'sk-code', mainLineKey: 'mk1', doTuongDong: 100 });
    expect(suggestions[2]).toMatchObject({ subcontractLineKey: 'sk-name', mainLineKey: 'mk2' });
    expect(suggestions[2].doTuongDong).toBeGreaterThanOrEqual(40);
  });

  it('M25 B.9 số 1, 5: tổng hợp 3 nhóm (đã ghép, chỉ nhận thầu, chỉ giao thầu), áp hệ số quy đổi và bảo toàn tổng hai bên khi nhiều dòng giao ghép vào một dòng nhận', () => {
    const mainLines: ComparisonBoqLineInput[] = [
      { contractId: 'm1', contractNumber: 'HD-NT-01', lineKey: 'mk1', code: 'BT-01', description: 'Bê tông M300', unit: 'm3', quantity: 100n * Q, unitPrice: 2_000_000n, amount: 200_000_000n, sortOrder: 1 },
      { contractId: 'm1', contractNumber: 'HD-NT-01', lineKey: 'mk2', code: 'VK-01', description: 'Ván khuôn tự làm', unit: 'm2', quantity: 50n * Q, unitPrice: 300_000n, amount: 15_000_000n, sortOrder: 2 },
    ];
    const subLines: ComparisonBoqLineInput[] = [
      { contractId: 's1', contractNumber: 'HD-GT-01', lineKey: 'sk1', code: 'BT-01A', description: 'Bê tông gói A (0.5m3)', unit: '0.5m3', quantity: 80n * Q, unitPrice: 800_000n, amount: 64_000_000n, sortOrder: 1 },
      { contractId: 's2', contractNumber: 'HD-GT-02', lineKey: 'sk2', code: 'BT-01B', description: 'Bê tông gói B', unit: 'm3', quantity: 30n * Q, unitPrice: 1_700_000n, amount: 51_000_000n, sortOrder: 1 },
      { contractId: 's1', contractNumber: 'HD-GT-01', lineKey: 'sk3', code: 'VC-01', description: 'Vận chuyển riêng', unit: 'chuyến', quantity: 10n * Q, unitPrice: 500_000n, amount: 5_000_000n, sortOrder: 2 },
    ];
    const mappings: ComparisonMappingInput[] = [
      { id: 'map1', subcontractId: 's1', subcontractLineKey: 'sk1', mainContractId: 'm1', mainLineKey: 'mk1', conversionFactor: 5_000n }, // 0.5
      { id: 'map2', subcontractId: 's2', subcontractLineKey: 'sk2', mainContractId: 'm1', mainLineKey: 'mk1', conversionFactor: 10_000n }, // 1.0
    ];
    const mainMetrics = new Map<string, LineExecutionMetrics>([
      [lineCompositeKey('m1', 'mk1'), { diaryQty: 80n * Q, acceptanceQty: 75n * Q, paidQty: 70n * Q, paidAmount: 140_000_000n }],
      [lineCompositeKey('m1', 'mk2'), { diaryQty: 20n * Q, acceptanceQty: 20n * Q, paidQty: 10n * Q, paidAmount: 3_000_000n }],
    ]);
    const subMetrics = new Map<string, LineExecutionMetrics>([
      // sk1: paidQty 60 × 0.5 = 30 m3; paidAmount 48.000.000
      [lineCompositeKey('s1', 'sk1'), { diaryQty: 70n * Q, acceptanceQty: 64n * Q, paidQty: 60n * Q, paidAmount: 48_000_000n }],
      // sk2: paidQty 20 × 1.0 = 20 m3; paidAmount 34.000.000
      [lineCompositeKey('s2', 'sk2'), { diaryQty: 25n * Q, acceptanceQty: 22n * Q, paidQty: 20n * Q, paidAmount: 34_000_000n }],
      // sk3 (chưa ghép): paidQty 5; paidAmount 2.500.000
      [lineCompositeKey('s1', 'sk3'), { diaryQty: 6n * Q, acceptanceQty: 5n * Q, paidQty: 5n * Q, paidAmount: 2_500_000n }],
    ]);

    const res = buildSubcontractComparison({ mainLines, subLines, mappings, mainMetrics, subMetrics });
    expect(res.counts).toEqual({ daGhep: 1, chiNhanThau: 1, chiGiaoThau: 1 });
    expect(res.rows.map((r) => r.group)).toEqual(['DA_GHEP', 'CHI_NHAN_THAU', 'CHI_GIAO_THAU']);

    const paired = res.rows[0];
    // KL HĐ giao quy đổi = 80*0.5 + 30*1 = 70 m3; KL TT giao quy đổi = 60*0.5 + 20*1 = 50 m3.
    expect(paired.klHopDongGiaoThau).toBe(70n * Q);
    expect(paired.klThanhToanNhanThau).toBe(70n * Q);
    expect(paired.klThanhToanGiaoThau).toBe(50n * Q);
    expect(paired.chenhLechKlThanhToan).toBe(20n * Q);
    expect(paired.thanhTienThanhToanNhanThau).toBe(140_000_000n);
    expect(paired.thanhTienThanhToanGiaoThau).toBe(82_000_000n);
    expect(paired.chenhLechThanhTienThanhToan).toBe(58_000_000n);

    // Tổng báo cáo KHÔNG đếm trùng dòng mk1, bằng đúng tổng kỳ thanh toán chốt của hai bên.
    expect(res.totals.thanhTienThanhToanNhanThau).toBe(143_000_000n);
    expect(res.totals.thanhTienThanhToanGiaoThau).toBe(84_500_000n);
    expect(res.totals.chenhLechThanhTienThanhToan).toBe(58_500_000n);
  });
});

// ---------------------------------------------------------------------------
// 2. Kiểm thử toàn luồng với PostgreSQL (B.9 số 1, 2, 3, 4, 5, 7)
// ---------------------------------------------------------------------------

describe.skipIf(!hasDatabase)('M25-3: bảng ghép nhận – giao và báo cáo SO_SANH_GIAO_NHAN (PostgreSQL)', () => {
  let t: TestApp;
  let projectA: string;
  let projectB: string;

  let contractOfficer: TestUser; // PHONG_HOP_DONG toàn công ty: có GHEP_GIAO_NHAN_SUA và XEM_DON_GIA_GIAO_THAU
  let pmA: TestUser; // GIAM_DOC_DU_AN dự án A: có GHEP_GIAO_NHAN_SUA, THANH_TOAN_DUYET, XEM_DON_GIA_GIAO_THAU
  let siteManagerA: TestUser; // CHI_HUY_TRUONG dự án A: có DU_AN_XEM, KHÔNG có GHEP_GIAO_NHAN_SUA, KHÔNG có XEM_DON_GIA_GIAO_THAU
  let siteEngA: TestUser; // KY_THUAT_HIEN_TRUONG dự án A: lập nhật ký, lập nghiệm thu
  let accountant: TestUser; // KE_TOAN toàn công ty: chốt kỳ thanh toán
  let pmB: TestUser; // GIAM_DOC_DU_AN dự án B: không thấy dự án A
  let subExt: TestUser; // Tài khoản ngoài (thầu phụ)

  let mainContractId: string;
  let subContractId: string;
  let mainLineM1Key: string; // BT-M300 -> ghép S1 (hệ số 0.5)
  let mainLineM2Key: string; // CT-D16 -> ghép S2 (hệ số 1)
  let mainLineM3Key: string; // VK-01 -> chỉ có ở nhận thầu
  let subLineS1Key: string; // BT-M300 (lô 0.5m3) -> ghép M1
  let subLineS2Key: string; // cốt thép (gợi ý theo tên) -> ghép M2
  let subLineS3Key: string; // VC-99 -> chỉ có ở giao thầu

  let mainDiaryId: string;
  let subDiaryId: string;
  let mainAcceptId: string;
  let subAcceptId: string;
  let mainClosedPeriodId: string;
  let subClosedPeriodId: string;

  async function createSignedContract(params: {
    projectId: string;
    direction: 'NHAN_THAU' | 'GIAO_THAU';
    partyAId: string;
    partyBId: string;
    parentContractId?: string;
    value: string;
    lines: { code: string | null; description: string; unit: string; quantity: string; unitPrice: string }[];
  }): Promise<{ contractId: string; lineKeys: string[] }> {
    const c = await createContractViaApi(t.app, contractOfficer, params.projectId, {
      so: uniq(params.direction === 'NHAN_THAU' ? 'HD-NT' : 'HD-GT'),
      tieuDe: params.direction === 'NHAN_THAU' ? 'HĐ nhận thầu giả lập M25-3' : 'HĐ giao thầu giả lập M25-3',
      chieu: params.direction,
      benGiaoId: params.partyAId,
      benNhanId: params.partyBId,
      hopDongChaId: params.parentContractId ?? null,
      ngayKy: '2026-08-01',
      giaTri: params.value,
      phan: [{ ma: 'P1', ten: 'Phần đơn giá cố định', loaiGia: 'DON_GIA_CO_DINH', thuTu: 1 }],
    });

    const part = c.parts[0];
    const v0 = c.versions[0].id;
    const lineKeys: string[] = [];
    for (let i = 0; i < params.lines.length; i++) {
      const l = params.lines[i];
      const created = (
        await api(t.app, contractOfficer)
          .post(`/phien-ban/${v0}/boq`, {
            phanId: part.id,
            maHieu: l.code,
            noiDung: l.description,
            donVi: l.unit,
            khoiLuong: l.quantity,
            donGia: l.unitPrice,
            thuTu: i + 1,
          })
          .expect(201)
      ).body;
      lineKeys.push(created.lineKey);
    }

    await activateViaApi(t.app, contractOfficer, pmA, v0, { ngayHieuLuc: '2026-08-01' });
    // PL-13: xác nhận quy định áp dụng của hợp đồng giả lập để cho phép gửi và chốt kỳ thanh toán trong kiểm thử.
    await t.prisma.contract.update({
      where: { id: c.id },
      data: { regimeStatus: 'DA_XAC_NHAN', regimeFundingSource: 'TU_NHAN', regimeBasis: 'Giả lập M25-3' },
    });
    return { contractId: c.id, lineKeys };
  }

  async function recordDiaryAndAcceptAndPay(params: {
    projectId: string;
    contractId: string;
    date: string;
    workLines: { boqLineKey: string; description: string; quantity: string; unit: string }[];
    acceptedLines: { boqLineKey: string; quantity: string }[];
    paidLines: { lineKey: string; quantity: string }[];
    createExtraDraftPeriod?: boolean;
  }) {
    // 1. Nhật ký (M2): kỹ thuật lập -> gửi -> chỉ huy trưởng xác nhận
    const diary = (
      await api(t.app, siteEngA)
        .post(`/du-an/${params.projectId}/nhat-ky`, {
          hopDongId: params.contractId,
          ngay: params.date,
          ca: 'CA_NGAY',
          khoaDongBo: randomUUID(),
          thoiTiet: { sang: 'Nắng ráo' },
          nhanLuc: [{ ten: 'Tổ bê tông giả lập', soLuong: '10', donVi: 'người' }],
          thietBi: [{ ten: 'Máy bơm bê tông giả lập', soLuong: '1', donVi: 'máy' }],
          congViec: params.workLines.map((w) => ({
            dongBoqKey: w.boqLineKey,
            viTri: 'Trụ T1 giả lập',
            moTa: w.description,
            khoiLuong: w.quantity,
            donVi: w.unit,
          })),
        })
        .expect(201)
    ).body;
    await api(t.app, siteEngA).post(`/nhat-ky/${diary.id}/gui-xac-nhan`, {}).expect(201);
    await api(t.app, siteManagerA).post(`/nhat-ky/${diary.id}/xac-nhan`, {}).expect(201);

    // 2. Nghiệm thu (M3): kỹ thuật lập -> trình ký -> chỉ huy trưởng ký đạt
    const accept = (
      await api(t.app, siteEngA)
        .post(`/du-an/${params.projectId}/nghiem-thu/bien-ban`, {
          hopDongId: params.contractId,
          loai: 'CONG_VIEC',
          so: uniq('BBNT'),
          ngay: params.date,
          viTri: 'Trụ T1 giả lập',
          ketLuan: 'DAT',
          nhatKyIds: [diary.id],
          dong: params.acceptedLines.map((a) => ({ dongBoqKey: a.boqLineKey, khoiLuong: a.quantity })),
        })
        .expect(201)
    ).body;
    await api(t.app, siteEngA).post(`/nghiem-thu/bien-ban/${accept.id}/trinh-ky`, {}).expect(201);
    await api(t.app, siteManagerA)
      .post(`/nghiem-thu/bien-ban/${accept.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' })
      .expect(201);

    // 3. Kỳ thanh toán 1 (M4): lập -> cập nhật dòng -> trình -> duyệt -> gửi -> chấp nhận -> chốt (DA_CHOT)
    const period = (
      await api(t.app, contractOfficer)
        .post(`/hop-dong/${params.contractId}/thanh-toan/ky`, {
          tuNgay: '2026-09-01',
          denNgay: '2026-09-30',
        })
        .expect(201)
    ).body;
    await api(t.app, contractOfficer)
      .put(`/thanh-toan/ky/${period.id}`, {
        dong: params.paidLines.map((l) => ({ dongBoqKey: l.lineKey, khoiLuong: l.quantity })),
      })
      .expect(200);
    await api(t.app, contractOfficer).post(`/thanh-toan/ky/${period.id}/trinh-duyet`, {}).expect(201);
    await api(t.app, pmA).post(`/thanh-toan/ky/${period.id}/duyet`, { dongY: true }).expect(201);
    const sent = (
      await api(t.app, contractOfficer)
        .post(`/thanh-toan/ky/${period.id}/gui`, { ngayGui: '2026-10-01' })
        .expect(201)
    ).body;
    const proposedAmount = sent.tongHop.giaTriDeNghi;
    await api(t.app, accountant)
      .post(`/thanh-toan/ky/${period.id}/chap-nhan`, { giaTriDuocChapNhan: proposedAmount })
      .expect(201);
    await api(t.app, accountant).post(`/thanh-toan/ky/${period.id}/chot`, {}).expect(201);

    // Kỳ thanh toán 2 ở trạng thái NHAP (không được cộng vào báo cáo thanh toán chốt!)
    if (params.createExtraDraftPeriod) {
      await api(t.app, contractOfficer)
        .post(`/hop-dong/${params.contractId}/thanh-toan/ky`, {
          tuNgay: '2026-10-01',
          denNgay: '2026-10-15',
        })
        .expect(201);
    }

    return { diaryId: diary.id as string, acceptId: accept.id as string, periodId: period.id as string };
  }

  beforeAll(async () => {
    t = await createTestApp();
    projectA = await createProject(t.prisma, 'Dự án A giả lập (M25-3)');
    projectB = await createProject(t.prisma, 'Dự án B giả lập (M25-3)');

    contractOfficer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    pmA = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: projectA }]);
    siteManagerA = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    siteEngA = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    pmB = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: projectB }]);
    subExt = await createUser(t.prisma, [{ role: 'THAU_PHU', projectId: projectA }]);
    await t.prisma.user.update({ where: { id: subExt.id }, data: { external: true } });

    // Tạo đối tác giả lập
    const owner = await createPartner(t.prisma, 'Chủ đầu tư giả lập M25-3', ['CHU_DAU_TU']);
    const company368 = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập M25-3', ['THAU_PHU']);

    // Cấu hình thành phần ký nghiệm thu chỉ cần chỉ huy trưởng để dựng dữ liệu nhanh.
    await api(t.app, siteManagerA)
      .put(`/du-an/${projectA}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } })
      .expect(200);

    // Hợp đồng nhận thầu: M1 (BT-M300), M2 (CT-D16), M3 (VK-01 tự làm)
    const main = await createSignedContract({
      projectId: projectA,
      direction: 'NHAN_THAU',
      partyAId: owner.id,
      partyBId: company368.id,
      value: '715000000',
      lines: [
        { code: 'BT-M300', description: 'Đổ bê tông bệ trụ M300', unit: 'm3', quantity: '100', unitPrice: '2000000' },
        { code: 'CT-D16', description: 'Gia công lắp dựng cốt thép thân trụ', unit: 'tấn', quantity: '20', unitPrice: '25000000' },
        { code: 'VK-01', description: 'Ván khuôn bệ trụ tự làm', unit: 'm2', quantity: '50', unitPrice: '300000' },
      ],
    });
    mainContractId = main.contractId;
    [mainLineM1Key, mainLineM2Key, mainLineM3Key] = main.lineKeys;

    // Hợp đồng giao thầu: S1 (BT-M300, đơn vị 0.5m3), S2 (cốt thép — không mã hiệu để thử gợi ý theo tên), S3 (VC-99 chưa ghép)
    const sub = await createSignedContract({
      projectId: projectA,
      direction: 'GIAO_THAU',
      partyAId: company368.id,
      partyBId: subPartner.id,
      parentContractId: mainContractId,
      value: '341000000',
      lines: [
        { code: 'BT-M300', description: 'Đổ bê tông bệ trụ M300 (lô 0.5m3)', unit: '0.5m3', quantity: '160', unitPrice: '800000' },
        { code: null, description: 'Gia công lắp dựng cốt thép thân trụ cầu', unit: 'tấn', quantity: '10', unitPrice: '21000000' },
        { code: 'VC-99', description: 'Vận chuyển đất thừa ngoài BOQ chính', unit: 'm3', quantity: '30', unitPrice: '100000' },
      ],
    });
    subContractId = sub.contractId;
    [subLineS1Key, subLineS2Key, subLineS3Key] = sub.lineKeys;

    // Cấu hình thành phần ký nghiệm thu mặc định (chỉ huy trưởng) — không cần sửa vì mặc định đã là CHI_HUY_TRUONG.
    // Nạp nhật ký -> nghiệm thu -> kỳ thanh toán chốt cho cả 2 hợp đồng (cộng 1 kỳ nháp cho hợp đồng nhận thầu để kiểm không cộng nháp).
    const mainFlow = await recordDiaryAndAcceptAndPay({
      projectId: projectA,
      contractId: mainContractId,
      date: '2026-09-15',
      workLines: [
        { boqLineKey: mainLineM1Key, description: 'Bê tông M300 đợt 1', quantity: '60', unit: 'm3' },
        { boqLineKey: mainLineM2Key, description: 'Cốt thép trụ đợt 1', quantity: '12', unit: 'tấn' },
        { boqLineKey: mainLineM3Key, description: 'Ván khuôn đợt 1', quantity: '30', unit: 'm2' },
      ],
      acceptedLines: [
        { boqLineKey: mainLineM1Key, quantity: '55' },
        { boqLineKey: mainLineM2Key, quantity: '10' },
        { boqLineKey: mainLineM3Key, quantity: '25' },
      ],
      paidLines: [
        // 50 * 2.000.000 = 100.000.000; 8 * 25.000.000 = 200.000.000; 20 * 300.000 = 6.000.000 -> tổng nhận = 306.000.000
        { lineKey: mainLineM1Key, quantity: '50' },
        { lineKey: mainLineM2Key, quantity: '8' },
        { lineKey: mainLineM3Key, quantity: '20' },
      ],
      createExtraDraftPeriod: true,
    });
    mainDiaryId = mainFlow.diaryId;
    mainAcceptId = mainFlow.acceptId;
    mainClosedPeriodId = mainFlow.periodId;

    const subFlow = await recordDiaryAndAcceptAndPay({
      projectId: projectA,
      contractId: subContractId,
      date: '2026-09-16',
      workLines: [
        { boqLineKey: subLineS1Key, description: 'TP đổ bê tông lô 0.5m3', quantity: '100', unit: '0.5m3' }, // × 0.5 = 50 m3
        { boqLineKey: subLineS2Key, description: 'TP cốt thép trụ', quantity: '9', unit: 'tấn' }, // × 1 = 9 tấn
        { boqLineKey: subLineS3Key, description: 'TP vận chuyển đất thừa', quantity: '15', unit: 'm3' },
      ],
      acceptedLines: [
        { boqLineKey: subLineS1Key, quantity: '90' }, // × 0.5 = 45 m3
        { boqLineKey: subLineS2Key, quantity: '8' },
        { boqLineKey: subLineS3Key, quantity: '12' },
      ],
      paidLines: [
        // 80 * 800.000 = 64.000.000 (QĐ 40 m3); 6 * 21.000.000 = 126.000.000; 10 * 100.000 = 1.000.000 -> tổng giao = 191.000.000
        { lineKey: subLineS1Key, quantity: '80' },
        { lineKey: subLineS2Key, quantity: '6' },
        { lineKey: subLineS3Key, quantity: '10' },
      ],
    });
    subDiaryId = subFlow.diaryId;
    subAcceptId = subFlow.acceptId;
    subClosedPeriodId = subFlow.periodId;
  }, 60_000);

  afterAll(async () => {
    await t.close();
  });

  it('M25 B.9 số 5 & 7: gợi ý ghép KHÔNG tự ghi xuống CSDL, phân quyền GHEP_GIAO_NHAN_SUA, lọc phạm vi dự án và chặn tài khoản ngoài', async () => {
    // 1. Tài khoản ngoài bị chặn ở cả API bảng ghép lẫn danh mục / chạy báo cáo (B.9 số 7).
    await api(t.app, subExt).get(`/du-an/${projectA}/ghep-giao-nhan`).expect(403);
    await api(t.app, subExt).post(`/du-an/${projectA}/ghep-giao-nhan/goi-y`, { hopDongGiaoThauId: subContractId }).expect(403);
    await api(t.app, subExt).get('/bao-cao/danh-muc').expect(403);
    await api(t.app, subExt).get(`/bao-cao/${SUBCONTRACT_COMPARISON_REPORT_CODE}?projectId=${projectA}`).expect(403);

    // 2. Người ở dự án B không xem hay sửa được bảng ghép dự án A.
    await api(t.app, pmB).get(`/du-an/${projectA}/ghep-giao-nhan`).expect(404);
    await api(t.app, pmB).get(`/bao-cao/${SUBCONTRACT_COMPARISON_REPORT_CODE}?projectId=${projectA}`).expect(404);

    // 3. Gọi gợi ý ghép: trả về S1 -> M1 (trùng mã) và S2 -> M2 (gần giống tên), KHÔNG tự ghi vào CSDL!
    const suggestRes = await api(t.app, siteManagerA)
      .post(`/du-an/${projectA}/ghep-giao-nhan/goi-y`, {
        hopDongGiaoThauId: subContractId,
        hopDongNhanThauId: mainContractId,
      })
      .expect(201);
    expect(suggestRes.body.daLuu).toBe(false);
    expect(suggestRes.body.goiY).toHaveLength(2);
    expect(suggestRes.body.goiY.find((g: { subcontractLineKey: string }) => g.subcontractLineKey === subLineS1Key)).toMatchObject({
      mainLineKey: mainLineM1Key,
      heSoQuyDoi: '1',
    });
    expect(suggestRes.body.goiY.find((g: { subcontractLineKey: string }) => g.subcontractLineKey === subLineS2Key)).toMatchObject({
      mainLineKey: mainLineM2Key,
      heSoQuyDoi: '1',
    });

    // Kiểm tra CSDL vẫn trống sau khi gợi ý (B.9 số 5).
    const beforeConfirm = await api(t.app, contractOfficer)
      .get(`/du-an/${projectA}/ghep-giao-nhan?hopDongGiaoThauId=${subContractId}`)
      .expect(200);
    expect(beforeConfirm.body).toEqual([]);

    // 4. Chỉ huy trưởng không có quyền GHEP_GIAO_NHAN_SUA -> bị 403 khi PUT.
    await api(t.app, siteManagerA)
      .put(`/du-an/${projectA}/ghep-giao-nhan`, {
        hopDongGiaoThauId: subContractId,
        dongGiaoThauKey: subLineS1Key,
        hopDongNhanThauId: mainContractId,
        dongNhanThauKey: mainLineM1Key,
        heSoQuyDoi: '0.5',
      })
      .expect(403);

    // 5. Hệ số quy đổi không hợp lệ (<= 0) bị chặn 400.
    await api(t.app, contractOfficer)
      .put(`/du-an/${projectA}/ghep-giao-nhan`, {
        hopDongGiaoThauId: subContractId,
        dongGiaoThauKey: subLineS1Key,
        hopDongNhanThauId: mainContractId,
        dongNhanThauKey: mainLineM1Key,
        heSoQuyDoi: '0',
      })
      .expect(400);

    // 6. Phòng hợp đồng xác nhận ghép S1 -> M1 (hệ số 0.5) và Giám đốc dự án xác nhận S2 -> M2 (hệ số mặc định 1).
    const savedS1 = (
      await api(t.app, contractOfficer)
        .put(`/du-an/${projectA}/ghep-giao-nhan`, {
          hopDongGiaoThauId: subContractId,
          dongGiaoThauKey: subLineS1Key,
          hopDongNhanThauId: mainContractId,
          dongNhanThauKey: mainLineM1Key,
          heSoQuyDoi: '0.5',
          ghiChu: '1 lô 0.5m3 = 0.5 m3',
        })
        .expect(200)
    ).body;
    expect(savedS1).toMatchObject({
      subcontractId: subContractId,
      subcontractLineKey: subLineS1Key,
      mainContractId: mainContractId,
      mainLineKey: mainLineM1Key,
      heSoQuyDoi: '0.5',
    });

    const savedS2 = (
      await api(t.app, pmA)
        .put(`/du-an/${projectA}/ghep-giao-nhan`, {
          hopDongGiaoThauId: subContractId,
          dongGiaoThauKey: subLineS2Key,
          hopDongNhanThauId: mainContractId,
          dongNhanThauKey: mainLineM2Key,
        })
        .expect(200)
    ).body;
    expect(savedS2.heSoQuyDoi).toBe('1');

    // Chỉ huy trưởng không có quyền xóa bản ghép -> 403.
    await api(t.app, siteManagerA).delete(`/ghep-giao-nhan/${savedS2.id}`).expect(403);

    // Xóa rồi xác nhận lại S2 để kiểm luồng DELETE.
    await api(t.app, pmA).delete(`/ghep-giao-nhan/${savedS2.id}`).expect(200);
    await api(t.app, pmA)
      .put(`/du-an/${projectA}/ghep-giao-nhan`, {
        hopDongGiaoThauId: subContractId,
        dongGiaoThauKey: subLineS2Key,
        hopDongNhanThauId: mainContractId,
        dongNhanThauKey: mainLineM2Key,
        heSoQuyDoi: '1',
      })
      .expect(200);

    // Sau khi đã xác nhận S1 và S2, gọi lại gợi ý không còn gợi ý lại hai dòng đã ghép.
    const afterConfirmSuggest = await api(t.app, contractOfficer)
      .post(`/du-an/${projectA}/ghep-giao-nhan/goi-y`, { hopDongGiaoThauId: subContractId })
      .expect(201);
    expect(afterConfirmSuggest.body.goiY).toEqual([]);
  });

  it('M25 B.9 số 1, 2, 5: báo cáo SO_SANH_GIAO_NHAN đúng số liệu hai bên, áp hệ số quy đổi, tách đủ 3 nhóm, tổng bằng kỳ thanh toán chốt gốc M4 và bấm ô ra đúng chứng từ nguồn', async () => {
    // Danh mục báo cáo có SO_SANH_GIAO_NHAN trong nhóm Khối lượng – sản lượng.
    const catalog = (await api(t.app, contractOfficer).get('/bao-cao/danh-muc?nhom=KHOI_LUONG_SAN_LUONG').expect(200)).body;
    expect(catalog.baoCao.map((b: { ma: string }) => b.ma)).toContain(SUBCONTRACT_COMPARISON_REPORT_CODE);

    // Chạy báo cáo với quyền XEM_DON_GIA_GIAO_THAU.
    const res = await api(t.app, contractOfficer)
      .get(`/bao-cao/${SUBCONTRACT_COMPARISON_REPORT_CODE}?projectId=${projectA}`)
      .expect(200);
    const out = res.body;

    expect(out.maBaoCao).toBe(SUBCONTRACT_COMPARISON_REPORT_CODE);
    expect(out.daCheCot).toBe(false);
    expect(out.quyenCotDaMo).toEqual(['XEM_DON_GIA_GIAO_THAU']);
    expect(out.dong).toHaveLength(4); // 2 cặp đã ghép + 1 chỉ nhận thầu (M3) + 1 chỉ giao thầu (S3)

    const groups = out.dong.map((d: { nhom: string }) => d.nhom);
    expect(groups).toEqual(['Đã ghép', 'Đã ghép', 'Chỉ có ở nhận thầu', 'Chỉ có ở giao thầu']);

    // Kiểm cặp M1 ↔ S1 (hệ số 0.5):
    const rowM1 = out.dong.find((d: { key: string }) => d.key === `GHEP:${mainContractId}:${mainLineM1Key}`);
    expect(rowM1).toBeDefined();
    expect(rowM1.o).toMatchObject({
      nhomGhep: 'Đã ghép',
      maHieuNhanThau: 'BT-M300',
      maHieuGiaoThau: 'BT-M300',
      heSoQuyDoi: '0.5',
      klHopDongNhanThau: '100.0000',
      klHopDongGiaoThau: '80.0000', // 160 × 0.5
      donGiaNhanThau: '2000000',
      donGiaGiaoThau: '1600000', // 800.000 / 0.5
      chenhLechDonGia: '400000', // 2.000.000 - 1.600.000
      klThucHienNhanThau: '60.0000',
      klThucHienGiaoThau: '50.0000', // 100 × 0.5
      klNghiemThuNhanThau: '55.0000',
      klNghiemThuGiaoThau: '45.0000', // 90 × 0.5
      klThanhToanNhanThau: '50.0000',
      klThanhToanGiaoThau: '40.0000', // 80 × 0.5
      chenhLechKlThanhToan: '10.0000', // 50 - 40
      thanhTienThanhToanNhanThau: '100000000',
      thanhTienThanhToanGiaoThau: '64000000',
      chenhLechThanhTienThanhToan: '36000000',
    });

    // Kiểm nhóm "Chỉ có ở nhận thầu" (M3) và "Chỉ có ở giao thầu" (S3):
    const rowM3 = out.dong.find((d: { key: string }) => d.key === `NHAN:${mainContractId}:${mainLineM3Key}`);
    expect(rowM3.o).toMatchObject({
      nhomGhep: 'Chỉ có ở nhận thầu',
      maHieuNhanThau: 'VK-01',
      maHieuGiaoThau: null,
      klThanhToanNhanThau: '20.0000',
      klThanhToanGiaoThau: '0.0000',
      chenhLechKlThanhToan: '20.0000',
      thanhTienThanhToanNhanThau: '6000000',
      thanhTienThanhToanGiaoThau: '0',
    });

    const rowS3 = out.dong.find((d: { key: string }) => d.key === `GIAO:${subContractId}:${subLineS3Key}`);
    expect(rowS3.o).toMatchObject({
      nhomGhep: 'Chỉ có ở giao thầu',
      maHieuNhanThau: null,
      maHieuGiaoThau: 'VC-99',
      donGiaGiaoThau: '100000',
      klThanhToanNhanThau: '0.0000',
      klThanhToanGiaoThau: '10.0000',
      chenhLechKlThanhToan: '-10.0000',
      thanhTienThanhToanNhanThau: '0',
      thanhTienThanhToanGiaoThau: '1000000',
    });

    // B.9 số 1: đối chiếu tổng báo cáo với API gốc M4 (kỳ thanh toán chốt hai bên, KHÔNG cộng kỳ nháp).
    const mainPeriods = (await api(t.app, contractOfficer).get(`/hop-dong/${mainContractId}/thanh-toan/ky`).expect(200)).body;
    const subPeriods = (await api(t.app, contractOfficer).get(`/hop-dong/${subContractId}/thanh-toan/ky`).expect(200)).body;
    const mainClosedApiTotal = mainPeriods
      .filter((p: { status: string }) => p.status === 'DA_CHOT')
      .reduce((acc: bigint, p: { giaTriKyNay: string }) => acc + BigInt(p.giaTriKyNay), 0n);
    const subClosedApiTotal = subPeriods
      .filter((p: { status: string }) => p.status === 'DA_CHOT')
      .reduce((acc: bigint, p: { giaTriKyNay: string }) => acc + BigInt(p.giaTriKyNay), 0n);

    expect(BigInt(out.tong.thanhTienThanhToanNhanThau)).toBe(mainClosedApiTotal);
    expect(BigInt(out.tong.thanhTienThanhToanGiaoThau)).toBe(subClosedApiTotal);
    expect(BigInt(out.tong.chenhLechThanhTienThanhToan)).toBe(mainClosedApiTotal - subClosedApiTotal);
    expect(mainClosedApiTotal).toBe(306_000_000n);
    expect(subClosedApiTotal).toBe(191_000_000n);

    // B.9 số 2: liên kết nguồn cho từng ô trả đúng chứng từ gốc (nhật ký, biên bản nghiệm thu, kỳ thanh toán chốt).
    const diarySrc = (await api(t.app, contractOfficer).get(rowM1.nguon.klThucHienNhanThau.duongDanApi).expect(200)).body;
    expect(diarySrc.tongSoBanGhi).toBe(1);
    expect(diarySrc.tongSoLuong).toBe('60.0000');
    expect(diarySrc.banGhi[0]).toMatchObject({ id: mainDiaryId, loai: 'NHAT_KY', duocMo: true, duongDan: `nhat-ky/${mainDiaryId}` });

    const subDiarySrc = (await api(t.app, contractOfficer).get(rowM1.nguon.klThucHienGiaoThau.duongDanApi).expect(200)).body;
    expect(subDiarySrc.tongSoLuong).toBe('50.0000'); // 100 × 0.5
    expect(subDiarySrc.banGhi[0]).toMatchObject({ id: subDiaryId, loai: 'NHAT_KY', duocMo: true });
    expect(subDiarySrc.banGhi[0].ghiChu).toContain('0.5');

    const acceptSrc = (await api(t.app, contractOfficer).get(rowM1.nguon.klNghiemThuNhanThau.duongDanApi).expect(200)).body;
    expect(acceptSrc.tongSoLuong).toBe('55.0000');
    expect(acceptSrc.banGhi[0]).toMatchObject({ id: mainAcceptId, loai: 'BIEN_BAN_NGHIEM_THU', duongDan: `nghiem-thu/${mainAcceptId}` });

    const subAcceptSrc = (await api(t.app, contractOfficer).get(rowM1.nguon.klNghiemThuGiaoThau.duongDanApi).expect(200)).body;
    expect(subAcceptSrc.tongSoLuong).toBe('45.0000');
    expect(subAcceptSrc.banGhi[0]).toMatchObject({ id: subAcceptId, loai: 'BIEN_BAN_NGHIEM_THU' });

    const mainPaySrc = (await api(t.app, contractOfficer).get(rowM1.nguon.thanhTienThanhToanNhanThau.duongDanApi).expect(200)).body;
    expect(mainPaySrc.tongSoLuong).toBe('50.0000');
    expect(mainPaySrc.tongGiaTri).toBe('100000000');
    expect(mainPaySrc.banGhi[0]).toMatchObject({ id: mainClosedPeriodId, loai: 'KY_THANH_TOAN', duongDan: `thanh-toan/${mainClosedPeriodId}` });

    const subPaySrc = (await api(t.app, contractOfficer).get(rowM1.nguon.thanhTienThanhToanGiaoThau.duongDanApi).expect(200)).body;
    expect(subPaySrc.tongSoLuong).toBe('40.0000');
    expect(subPaySrc.tongGiaTri).toBe('64000000');
    expect(subPaySrc.banGhi[0]).toMatchObject({ id: subClosedPeriodId, loai: 'KY_THANH_TOAN', duongDan: `thanh-toan/${subClosedPeriodId}` });
  });

  it('M25 B.9 số 3 & 4: người không có XEM_DON_GIA_GIAO_THAU không thấy đơn giá, thành tiền giao thầu (cả API, nguồn lẫn Excel); xuất Excel ghi nhật ký truy cập', async () => {
    // 1. Chỉ huy trưởng (có DU_AN_XEM, KHÔNG có XEM_DON_GIA_GIAO_THAU) chạy báo cáo:
    const res = await api(t.app, siteManagerA)
      .get(`/bao-cao/${SUBCONTRACT_COMPARISON_REPORT_CODE}?projectId=${projectA}`)
      .expect(200);
    const out = res.body;

    expect(out.daCheCot).toBe(true);
    expect(out.quyenCotDaMo).toEqual([]);
    const colCodes = out.cot.map((c: { ma: string }) => c.ma);
    expect(colCodes).not.toContain('donGiaGiaoThau');
    expect(colCodes).not.toContain('chenhLechDonGia');
    expect(colCodes).not.toContain('thanhTienThanhToanGiaoThau');
    expect(colCodes).not.toContain('chenhLechThanhTienThanhToan');
    // Vẫn thấy đơn giá nhận thầu và các cột khối lượng hai bên.
    expect(colCodes).toContain('donGiaNhanThau');
    expect(colCodes).toContain('klThanhToanGiaoThau');
    expect(colCodes).toContain('thanhTienThanhToanNhanThau');

    for (const row of out.dong) {
      expect(row.o).not.toHaveProperty('donGiaGiaoThau');
      expect(row.o).not.toHaveProperty('chenhLechDonGia');
      expect(row.o).not.toHaveProperty('thanhTienThanhToanGiaoThau');
      expect(row.o).not.toHaveProperty('chenhLechThanhTienThanhToan');
      expect(row.nguon).not.toHaveProperty('thanhTienThanhToanGiaoThau');
    }
    expect(out.tong).toEqual({ thanhTienThanhToanNhanThau: '306000000' });

    // Không cho mở nguồn cột thành tiền giao thầu -> 403; mở nguồn KL giao thầu thì giaTri = null (không rò tiền).
    const rowM1 = out.dong.find((d: { key: string }) => d.key === `GHEP:${mainContractId}:${mainLineM1Key}`);
    await api(t.app, siteManagerA)
      .get(`/bao-cao/${SUBCONTRACT_COMPARISON_REPORT_CODE}/nguon?projectId=${projectA}&dongKey=${encodeURIComponent(rowM1.key)}&cot=thanhTienThanhToanGiaoThau`)
      .expect(403);
    const subQtySrc = (await api(t.app, siteManagerA).get(rowM1.nguon.klThanhToanGiaoThau.duongDanApi).expect(200)).body;
    expect(subQtySrc.tongSoLuong).toBe('40.0000');
    expect(subQtySrc.tongGiaTri).toBeNull();
    expect(subQtySrc.banGhi[0].giaTri).toBeNull();

    // Xuất Excel với chỉ huy trưởng: KHÔNG có cột và KHÔNG có số đơn giá / thành tiền giao thầu.
    const chtXlsxRes = await api(t.app, siteManagerA)
      .get(`/bao-cao/${SUBCONTRACT_COMPARISON_REPORT_CODE}/xuat-excel?projectId=${projectA}`)
      .buffer(true)
      .parse((resStream, cb) => {
        const chunks: Buffer[] = [];
        resStream.on('data', (c: Buffer) => chunks.push(c));
        resStream.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const chtRows = await readXlsxRows(chtXlsxRes.body as Buffer);
    const chtText = chtRows.map((r) => r.join(' | ')).join('\n');
    expect(chtText).toContain(MANAGEMENT_DISCLAIMER);
    expect(chtText).not.toContain('Đơn giá giao QĐ');
    expect(chtText).not.toContain('Tiền TT chốt giao');
    expect(chtText).not.toContain('1600000');
    expect(chtText).not.toContain('191000000');
    expect(chtText).not.toContain('64000000');

    // 2. Xuất Excel với phòng hợp đồng (có XEM_DON_GIA_GIAO_THAU): đủ cột + ghi AccessLog (B.9 số 4).
    const beforeLogCount = await t.prisma.accessLog.count({
      where: { userId: contractOfficer.id, kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', projectId: projectA },
    });
    const officerXlsxRes = await api(t.app, contractOfficer)
      .get(`/bao-cao/${SUBCONTRACT_COMPARISON_REPORT_CODE}/xuat-excel?projectId=${projectA}`)
      .buffer(true)
      .parse((resStream, cb) => {
        const chunks: Buffer[] = [];
        resStream.on('data', (c: Buffer) => chunks.push(c));
        resStream.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const afterLogCount = await t.prisma.accessLog.count({
      where: { userId: contractOfficer.id, kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', projectId: projectA },
    });
    expect(afterLogCount).toBe(beforeLogCount + 1);

    const officerRows = await readXlsxRows(officerXlsxRes.body as Buffer);
    const officerText = officerRows.map((r) => r.join(' | ')).join('\n');
    expect(officerText).toContain(MANAGEMENT_DISCLAIMER);
    expect(officerText).toContain('TỔNG CỘNG');
    expect(officerText).toContain('306000000');
    expect(officerText).toContain('191000000');
    expect(officerText).toContain('115000000');

    // 3. Lưu bản báo cáo có đơn giá giao thầu: chỉ huy trưởng không có XEM_DON_GIA_GIAO_THAU KHÔNG tải được bản lưu đó.
    const savedRun = (
      await api(t.app, contractOfficer)
        .post(`/bao-cao/${SUBCONTRACT_COMPARISON_REPORT_CODE}/luu`, {
          thamSo: { projectId: projectA },
          ghiChu: 'Bản chốt đối chiếu M25-3',
        })
        .expect(201)
    ).body;
    expect(savedRun.quyenCotDaMo).toEqual(['XEM_DON_GIA_GIAO_THAU']);
    await api(t.app, siteManagerA).get(`/bao-cao/da-luu/${savedRun.id}/tai`).expect(403);

    // 4. Lọc theo denNgay = 2026-09-15: chỉ gồm nhật ký và nghiệm thu ngày 15/09, chưa gồm ngày 16/09 và kỳ thanh toán kết thúc 30/09.
    const cutoffOut = (
      await api(t.app, contractOfficer)
        .get(`/bao-cao/${SUBCONTRACT_COMPARISON_REPORT_CODE}?projectId=${projectA}&denNgay=2026-09-15`)
        .expect(200)
    ).body;
    const cutoffM1 = cutoffOut.dong.find((d: { key: string }) => d.key === `GHEP:${mainContractId}:${mainLineM1Key}`);
    expect(cutoffM1.o.klThucHienNhanThau).toBe('60.0000');
    expect(cutoffM1.o.klThucHienGiaoThau).toBe('0.0000'); // nhật ký giao thầu ngày 16/09
    expect(cutoffOut.tong.thanhTienThanhToanNhanThau).toBe('0'); // kỳ chốt đến ngày 30/09
    expect(cutoffOut.tong.thanhTienThanhToanGiaoThau).toBe('0');
  });
});
