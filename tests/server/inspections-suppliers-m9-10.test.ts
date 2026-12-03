// M9-10 (docs/58 mục E.2, E.3, E.4; kiểm thử bắt buộc E.6 số 5, 6; PL-06):
// - Biên bản kiểm nhận trên phiếu nhập nháp: số lượng đạt vào sổ kho, phần không đạt có lý do không vào kho (đơn mua còn mở đúng phần đó),
//   chất lượng CHUA_KIEM (chờ thí nghiệm) vẫn ghi sổ kèm cảnh báo và cảnh báo khi dùng cho nghiệm thu (nối hồ sơ vật liệu M6),
//   ghi sổ vật tư thuộc diện hợp quy chưa có biên bản → cảnh báo, không chặn.
// - Chứng từ trả lại nhà cung cấp (TRA_NCC): không ghi bút toán sổ kho, không vượt số không đạt trên biên bản kiểm nhận.
// - Đánh giá nhà cung cấp (theo kỳ / theo đơn mua đã đóng) và 5 chỉ số tự động (tính khi xem, không lưu), nối điểm đánh giá vào bảng so sánh báo giá M9-9.
// - Quyền mới KIEM_NHAN_LAP, NCC_DANH_GIA; thủ kho không thấy giá.
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS, ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import {
  missingInspectionWarnings,
  pendingTestInspectionWarnings,
  validateInspectionLines,
} from '../../app/server/src/purchasing/inspection-calc.js';
import { DEFAULT_PROCUREMENT_CONFIG } from '../../app/server/src/purchasing/quotation-calc.js';
import {
  computeSupplierMetrics,
  defaultQuarterLabel,
  validateEvaluationScores,
} from '../../app/server/src/purchasing/supplier-evaluation-calc.js';
import { buildPosting } from '../../app/server/src/stock/stock-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner } from './helpers/fixtures.js';

const Q = 10_000n;

describe('M9-10: hàm thuần kiểm nhận, TRA_NCC, đánh giá nhà cung cấp, chỉ số tự động và quyền', () => {
  it('quyền mới KIEM_NHAN_LAP, NCC_DANH_GIA đúng mặc định (docs/58 mục E.4)', () => {
    expect(PERMISSIONS).toContain('KIEM_NHAN_LAP');
    expect(PERMISSIONS).toContain('NCC_DANH_GIA');
    // KIEM_NHAN_LAP: mặc định thủ kho, kỹ thuật hiện trường, chỉ huy trưởng (+ quản trị).
    for (const role of ['THU_KHO', 'KY_THUAT_HIEN_TRUONG', 'CHI_HUY_TRUONG', 'QUAN_TRI'] as const) {
      expect(ROLE_PERMISSIONS[role], role).toContain('KIEM_NHAN_LAP');
    }
    for (const role of ['PHONG_VAT_TU', 'KE_TOAN', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU'] as const) {
      expect(ROLE_PERMISSIONS[role], role).not.toContain('KIEM_NHAN_LAP');
    }
    // NCC_DANH_GIA: mặc định phòng vật tư, chỉ huy trưởng, giám đốc dự án (+ quản trị).
    for (const role of ['PHONG_VAT_TU', 'CHI_HUY_TRUONG', 'GIAM_DOC_DU_AN', 'QUAN_TRI'] as const) {
      expect(ROLE_PERMISSIONS[role], role).toContain('NCC_DANH_GIA');
    }
    for (const role of ['THU_KHO', 'KY_THUAT_HIEN_TRUONG', 'KE_TOAN', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU'] as const) {
      expect(ROLE_PERMISSIONS[role], role).not.toContain('NCC_DANH_GIA');
    }
  });

  it('validateInspectionLines kiểm đúng tổng đạt + không đạt = giao, lý do không đạt bắt buộc và kết quả chung', () => {
    const pass = validateInspectionLines([
      { voucherLineId: 'l1', materialName: 'Thép D16', deliveredQuantity: 50n * Q, acceptedQuantity: 50n * Q, rejectedQuantity: 0n, rejectReason: null, qualityStatus: 'DAT' },
    ]);
    expect(pass).toEqual({ overallResult: 'DAT', problems: [] });

    const partial = validateInspectionLines([
      { voucherLineId: 'l1', materialName: 'Thép D16', deliveredQuantity: 50n * Q, acceptedQuantity: 40n * Q, rejectedQuantity: 10n * Q, rejectReason: 'HU_HONG', qualityStatus: 'CHUA_KIEM' },
    ]);
    expect(partial).toEqual({ overallResult: 'DAT_MOT_PHAN', problems: [] });

    const fail = validateInspectionLines([
      { voucherLineId: 'l1', materialName: 'Thép D16', deliveredQuantity: 50n * Q, acceptedQuantity: 0n, rejectedQuantity: 50n * Q, rejectReason: 'SAI_QUY_CACH', qualityStatus: 'KHONG_DAT' },
    ]);
    expect(fail).toEqual({ overallResult: 'KHONG_DAT', problems: [] });

    // Không khớp tổng, thiếu lý do không đạt, chất lượng KHONG_DAT mà vẫn ghi số lượng đạt > 0.
    const bad = validateInspectionLines([
      { voucherLineId: 'l1', materialName: 'Thép D16', deliveredQuantity: 50n * Q, acceptedQuantity: 30n * Q, rejectedQuantity: 10n * Q, rejectReason: null, qualityStatus: 'KHONG_DAT' },
    ]);
    expect(bad.problems.length).toBe(3);
  });

  it('PL-06: cảnh báo thiếu biên bản kiểm nhận cho vật tư thuộc diện hợp quy / nhóm cấu hình và cảnh báo CHUA_KIEM', () => {
    const warnings = missingInspectionWarnings(
      { vatTuHopQuy: true, nhomVatTu: ['Thép'] },
      [
        { id: 'm1', code: 'VT-HQ', name: 'Xi măng PCB40', group: 'Xi măng', conformityRequired: true },
        { id: 'm2', code: 'VT-TH', name: 'Thép cây D18', group: 'Thép', conformityRequired: false },
        { id: 'm3', code: 'VT-BT', name: 'Cát san lấp', group: 'Cát đá', conformityRequired: false },
      ],
    );
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('PL-06');
    expect(warnings[1]).toContain('Thép');

    const pending = pendingTestInspectionWarnings([
      { materialName: 'Xi măng PCB40', materialCode: 'VT-HQ', qualityStatus: 'CHUA_KIEM', acceptedQuantity: 20n * Q, inspectionNumber: 'BBKN-0001' },
      { materialName: 'Cát vàng', materialCode: 'VT-CV', qualityStatus: 'DAT', acceptedQuantity: 10n * Q, inspectionNumber: 'BBKN-0001' },
    ]);
    expect(pending).toHaveLength(1);
    expect(pending[0]).toContain('CHUA_KIEM');
  });

  it('buildPosting: TRA_NCC không tạo bút toán sổ kho; PHIEU_NHAP có kiểm nhận bỏ qua dòng đạt = 0', () => {
    const ret = buildPosting(
      'TRA_NCC',
      'wh1',
      null,
      [{ id: 'l1', materialId: 'm1', materialName: 'Thép D16', quantity: 20n * Q, unitCost: 15_000n }],
      new Map(),
    );
    expect(ret.problems).toEqual([]);
    expect(ret.entries).toEqual([]);
    expect(ret.lines.get('l1')?.value).toBe(300_000n);

    const partialReceipt = buildPosting(
      'PHIEU_NHAP',
      'wh1',
      null,
      [
        { id: 'l1', materialId: 'm1', materialName: 'Thép D16', quantity: 40n * Q, unitCost: 10_000n },
        { id: 'l2', materialId: 'm2', materialName: 'Xi măng', quantity: 0n, unitCost: 2_000n },
      ],
      new Map(),
      { hasInspection: true },
    );
    expect(partialReceipt.problems).toEqual([]);
    expect(partialReceipt.entries).toHaveLength(1);
    expect(partialReceipt.entries[0]?.materialId).toBe('m1');
    expect(partialReceipt.entries[0]?.quantity).toBe(40n * Q);
    expect(partialReceipt.lines.get('l2')?.value).toBe(0n);
  });

  it('validateEvaluationScores và computeSupplierMetrics tính đúng 5 chỉ số tự động bằng số nguyên phần vạn', () => {
    expect(defaultQuarterLabel(new Date('2026-12-03T00:00:00.000Z'))).toBe('2026-Q4');
    const valid = validateEvaluationScores(DEFAULT_PROCUREMENT_CONFIG.tieuChiDanhGiaNcc, [
      { ma: 'CHAT_LUONG', diem: 5 },
      { ma: 'HO_SO_CHUNG_TU', diem: 4 },
      { ma: 'PHUC_VU', diem: 4 },
    ]);
    expect(valid.problems).toEqual([]);
    expect(valid.averageScoreThousandths).toBe(4333);

    const invalid = validateEvaluationScores(DEFAULT_PROCUREMENT_CONFIG.tieuChiDanhGiaNcc, [
      { ma: 'CHAT_LUONG', diem: 6 },
      { ma: 'LA', diem: 3 },
    ]);
    expect(invalid.problems.length).toBeGreaterThanOrEqual(3);

    const metrics = computeSupplierMetrics({
      deliveryLines: [
        { receiptDate: new Date('2026-12-08T00:00:00.000Z'), orderExpectedDate: new Date('2026-12-10T00:00:00.000Z') },
        { receiptDate: new Date('2026-12-10T00:00:00.000Z'), orderExpectedDate: new Date('2026-12-10T00:00:00.000Z') },
        { receiptDate: new Date('2026-12-12T00:00:00.000Z'), orderExpectedDate: new Date('2026-12-10T00:00:00.000Z') },
        { receiptDate: new Date('2026-12-12T00:00:00.000Z'), orderExpectedDate: null }, // không có hạn dự kiến → bỏ qua
      ],
      inspectionLines: [
        { inspectionId: 'i1', deliveredQuantity: 100n * Q, rejectedQuantity: 20n * Q },
        { inspectionId: 'i2', deliveredQuantity: 100n * Q, rejectedQuantity: 0n },
      ],
      invoices: [
        { status: 'CHO_DUYET', matched: true },
        { status: 'GIU_LAI', matched: false },
        { status: 'HUY', matched: false }, // hóa đơn hủy bỏ qua
      ],
      quotations: [
        { requestId: 'r1', status: 'HOP_LE', won: true },
        { requestId: 'r2', status: 'HOP_LE', won: false },
      ],
      priceLines: [
        { requestQuantity: 10n * Q, supplierUnitCost: 100_000n, lowestValidUnitCost: 100_000n },
        { requestQuantity: 10n * Q, supplierUnitCost: 120_000n, lowestValidUnitCost: 100_000n },
      ],
    });
    expect(metrics.giaoDungHan).toEqual({ soDungHan: 2, tongSoLanGiao: 3, tyLePhanVan: 6667 });
    expect(metrics.khongDatKiemNhan).toEqual({ soLuongKhongDat: '20.0000', soLuongGiao: '200.0000', soBienBan: 2, tyLePhanVan: 1000 });
    expect(metrics.hoaDonLechBaChieu).toEqual({ soHoaDonLech: 1, tongHoaDon: 2, tyLePhanVan: 5000 });
    expect(metrics.baoGia).toEqual({ soDaGui: 2, soDaTrung: 1, tyLeTrungPhanVan: 5000 });
    // (1.000.000 + 1.200.000 - 2.000.000) / 2.000.000 = +10% = 1000 phần vạn.
    expect(metrics.doLechGiaThapNhat).toEqual({ doLechPhanVan: 1000, soDongSoSanh: 2 });
  });
});

describe.skipIf(!hasDatabase)('M9-10: kiểm nhận, trả lại nhà cung cấp, đánh giá nhà cung cấp và chỉ số tự động (PostgreSQL)', () => {
  let t: TestApp;
  let project1Id: string;
  let project2Id: string;
  let warehouseId: string;
  let supplierAId: string;
  let supplierBId: string;
  let matConformityId: string;
  let matRegularId: string;
  let boqLineKey: string;
  let contractId: string;
  let wbsId: string;

  let editor: TestUser; // PHONG_HOP_DONG (project1)
  let supply: TestUser; // PHONG_VAT_TU (toàn công ty)
  let director: TestUser; // GIAM_DOC_DU_AN (project1)
  let chief: TestUser; // CHI_HUY_TRUONG (project1)
  let engineer: TestUser; // KY_THUAT_HIEN_TRUONG (project1)
  let keeper: TestUser; // THU_KHO (project1)
  let accountant: TestUser; // KE_TOAN (project1)
  let outsider: TestUser; // GIAM_DOC_DU_AN (project2)

  const send = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url} ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => send('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => send('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => send('put', user, url, body, status);

  beforeAll(async () => {
    t = await createTestApp();
    project1Id = await createProject(t.prisma, 'Dự án kiểm nhận M9-10 A');
    project2Id = await createProject(t.prisma, 'Dự án kiểm nhận M9-10 B');

    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: project1Id }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: project1Id }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: project1Id }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: project1Id }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId: project1Id }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: project1Id }]);
    outsider = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: project2Id }]);

    supplierAId = (await createPartner(t.prisma, 'Nhà cung cấp A giả lập M9-10', ['NHA_CUNG_CAP'])).id;
    supplierBId = (await createPartner(t.prisma, 'Nhà cung cấp B giả lập M9-10', ['NHA_CUNG_CAP'])).id;
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập M9-10', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập M9-10)', ['THANH_VIEN_LIEN_DANH'], true);

    // Kho công trình 1 + 2 vật tư (1 thuộc diện hợp quy PL-06, 1 thông thường).
    warehouseId = (await post(supply, '/kho', { loai: 'CONG_TRINH', projectId: project1Id, ma: uniq('K1'), ten: 'Kho CT1 M9-10' })).id;
    matConformityId = (
      await post(supply, '/vat-tu', { ma: uniq('VT-HQ'), ten: 'Xi măng PCB40 hợp quy', donVi: 'tấn', thuocDienHopQuy: true })
    ).id;
    matRegularId = (
      await post(supply, '/vat-tu', { ma: uniq('VT-TH'), ten: 'Cát xây tô', donVi: 'm3', thuocDienHopQuy: false })
    ).id;

    // Tạo hạng mục WBS + hợp đồng + BOQ để kiểm cảnh báo CHUA_KIEM khi xuất kho và lập biên bản nghiệm thu (PL-06).
    wbsId = (await post(editor, `/du-an/${project1Id}/hang-muc`, { ma: uniq('HM'), ten: 'Móng trụ T1', loai: 'HANG_MUC' })).id;
    const contract = await createContractViaApi(t.app, editor, project1Id, {
      chieu: 'NHAN_THAU',
      so: uniq('HD-M910'),
      ngayKy: '2026-08-01',
      benGiaoId: investor.id,
      benNhanId: self.id,
      giaTri: '1000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    contractId = contract.id;
    boqLineKey = (
      await post(editor, `/phien-ban/${contract.versions[0].id}/boq`, {
        phanId: contract.parts[0].id,
        noiDung: 'Đổ bê tông móng',
        donVi: 'm3',
        khoiLuong: '100',
        donGia: '1000000',
        hangMucId: wbsId,
      })
    ).lineKey as string;
    await activateVersion(t.prisma, contract.versions[0].id, '2026-08-01');
  });

  afterAll(async () => {
    await t?.close();
  });

  async function createApprovedPo(
    supplierId: string,
    expectedDate: string,
    lines: { materialId: string; quantity: string; unitCost: string }[],
  ) {
    const req = await post(chief, `/du-an/${project1Id}/de-xuat-vat-tu`, {
      ngay: '2026-11-01',
      dong: lines.map((l) => ({ vatTuId: l.materialId, soLuong: l.quantity })),
    });
    const reqLines: { id: string; vatTuId: string }[] = req.dong;
    await post(chief, `/de-xuat-vat-tu/${req.id}/gui`);
    await post(director, `/de-xuat-vat-tu/${req.id}/duyet`, {});

    const po = await post(supply, `/du-an/${project1Id}/don-mua`, {
      nhaCungCapId: supplierId,
      ngay: '2026-11-02',
      ngayGiaoDuKien: expectedDate,
      dong: lines.map((l, idx) => ({
        dongDeXuatId: reqLines[idx]!.id,
        soLuong: l.quantity,
        donGia: l.unitCost,
      })),
    });
    await post(supply, `/don-mua/${po.id}/trinh`);
    await post(director, `/don-mua/${po.id}/duyet`, {});
    return (await get(supply, `/don-mua/${po.id}`)) as { id: string; so: string; dong: { id: string; vatTuId: string }[] };
  }

  it('bài bắt buộc E.6 số 5 + PL-06: kiểm nhận lấy số lượng đạt vào kho, không đạt không vào sổ và đơn mua còn mở, TRA_NCC không ghi sổ kho, CHUA_KIEM cảnh báo ở nghiệm thu, thiếu kiểm nhận hợp quy cảnh báo không chặn', async () => {
    const po = await createApprovedPo(supplierAId, '2026-11-10', [
      { materialId: matConformityId, quantity: '100', unitCost: '1500000' },
      { materialId: matRegularId, quantity: '50', unitCost: '300000' },
    ]);
    const poLineHQ = po.dong.find((l) => l.vatTuId === matConformityId)!;
    const poLineReg = po.dong.find((l) => l.vatTuId === matRegularId)!;

    // 1. Tạo hồ sơ vật liệu M6 cho lô xi măng hợp quy.
    const dossier = await post(engineer, `/du-an/${project1Id}/ho-so-vat-lieu`, {
      vatTuId: matConformityId,
      soLo: 'LO-XM-01',
      nhaCungCapId: supplierAId,
      soLuong: '40',
    });
    const dossierId = dossier.id as string;

    // 2. Thủ kho lập phiếu nhập nháp theo đơn mua: giao 60 tấn xi măng + 50 m3 cát.
    const receipt = await post(keeper, `/kho/${warehouseId}/phieu`, {
      loai: 'PHIEU_NHAP',
      ngay: '2026-11-08',
      donMuaId: po.id,
      soChungTu: 'PGH-001',
      dong: [
        { dongDonMuaId: poLineHQ.id, soLuong: '60', soLuongChungTu: '60' },
        { dongDonMuaId: poLineReg.id, soLuong: '50', soLuongChungTu: '50' },
      ],
    });
    const receiptId = receipt.id as string;
    const lineHQId = receipt.dong.find((d: { vatTuId: string }) => d.vatTuId === matConformityId).id as string;
    const lineRegId = receipt.dong.find((d: { vatTuId: string }) => d.vatTuId === matRegularId).id as string;

    // Người không có quyền KIEM_NHAN_LAP (phòng vật tư) không lập được biên bản kiểm nhận.
    await post(
      supply,
      `/phieu-kho/${receiptId}/kiem-nhan`,
      {
        dong: [
          { dongPhieuNhapId: lineHQId, soLuongGiao: '60', soLuongDat: '40', soLuongKhongDat: '20', lyDoKhongDat: 'SAI_QUY_CACH', chatLuong: 'CHUA_KIEM' },
          { dongPhieuNhapId: lineRegId, soLuongGiao: '50', soLuongDat: '50', soLuongKhongDat: '0', chatLuong: 'DAT' },
        ],
      },
      403,
    );

    // 3. Kỹ thuật hiện trường lập biên bản kiểm nhận: 40 tấn đạt (CHUA_KIEM chờ thí nghiệm, gắn HSVL M6), 20 tấn không đạt (SAI_QUY_CACH); cát 50 m3 đạt.
    const insp = await post(engineer, `/phieu-kho/${receiptId}/kiem-nhan`, {
      diaDiem: 'Bãi tập kết công trường CT1',
      thanhPhanNoiBoIds: [engineer.id, keeper.id],
      daiDienNhaCungCap: 'Ông Nguyễn Văn Giao (giả lập)',
      tuVanGiamSat: 'Ông Trần Văn Giám (giả lập)',
      dong: [
        {
          dongPhieuNhapId: lineHQId,
          soLuongGiao: '60',
          soLuongDat: '40',
          soLuongKhongDat: '20',
          lyDoKhongDat: 'SAI_QUY_CACH',
          ghiChuKhongDat: '20 tấn bị ẩm vón cục',
          tinhTrangBaoBi: 'Một số bao rách',
          chatLuong: 'CHUA_KIEM',
          hoSoVatLieuId: dossierId,
        },
        {
          dongPhieuNhapId: lineRegId,
          soLuongGiao: '50',
          soLuongDat: '50',
          soLuongKhongDat: '0',
          tinhTrangBaoBi: 'Đổ rời đạt yêu cầu',
          chatLuong: 'DAT',
        },
      ],
    });
    const inspectionId = insp.id as string;
    const inspLineHQId = insp.dong.find((d: { vatTuId: string }) => d.vatTuId === matConformityId).id as string;
    expect(insp.ketQuaChung).toBe('DAT_MOT_PHAN');
    expect(insp.canhBao.some((w: string) => w.includes('CHUA_KIEM'))).toBe(true);

    // Người dự án khác không xem được biên bản kiểm nhận (lớp lọc phạm vi).
    await get(outsider, `/kiem-nhan/${inspectionId}`, 404);

    // Thủ kho không được tự sửa phiếu nhập sang số khác số lượng đạt (60 thay vì 40) khi đã có biên bản kiểm nhận!
    await put(
      keeper,
      `/phieu-kho/${receiptId}`,
      {
        ngay: '2026-11-08',
        donMuaId: po.id,
        dong: [
          { id: lineHQId, dongDonMuaId: poLineHQ.id, soLuong: '60', soLuongChungTu: '60' },
          { id: lineRegId, dongDonMuaId: poLineReg.id, soLuong: '50', soLuongChungTu: '50' },
        ],
      },
      409,
    );

    // 4. Ghi sổ phiếu nhập: số lượng vào sổ = số lượng đạt (40 tấn xi măng, 50 m3 cát); có cảnh báo CHUA_KIEM (không chặn).
    const posted = await post(keeper, `/phieu-kho/${receiptId}/ghi-so`);
    expect(posted.trangThai).toBe('DA_GHI_SO');
    expect(posted.dong.find((d: { vatTuId: string }) => d.vatTuId === matConformityId).soLuong).toBe('40.0000');
    expect(posted.canhBaoKiemNhan.some((w: string) => w.includes('CHUA_KIEM'))).toBe(true);

    // Kiểm tra tồn kho thực tế: đúng 40 tấn xi măng, 50 m3 cát (20 tấn không đạt KHÔNG vào kho).
    const stock = await get(supply, `/kho/${warehouseId}/ton`);
    const tonHQ = stock.dong.find((r: { vatTuId: string }) => r.vatTuId === matConformityId);
    const tonReg = stock.dong.find((r: { vatTuId: string }) => r.vatTuId === matRegularId);
    expect(tonHQ.soLuong).toBe('40.0000');
    expect(tonHQ.giaTri).toBe('60000000'); // 40 × 1.500.000
    expect(tonReg.soLuong).toBe('50.0000');

    // Đơn mua còn mở đúng phần chưa nhận (100 - 40 = 60 tấn xi măng).
    const poAfter = await get(supply, `/don-mua/${po.id}`);
    const poLineAfter = poAfter.dong.find((d: { id: string }) => d.id === poLineHQ.id);
    expect(poLineAfter.daNhan).toBe('40.0000');
    expect(poLineAfter.conNhan).toBe('60.0000');

    // Đối chiếu ba chiều M9-4 dùng số lượng đã ghi sổ (40): hóa đơn 60 bị GIU_LAI, hóa đơn 40 khớp CHO_DUYET.
    const badInv = await post(accountant, `/du-an/${project1Id}/hoa-don-nha-cung-cap`, {
      donMuaId: po.id,
      so: uniq('HD-LECH'),
      kyHieu: '1C26T',
      ngay: '2026-11-09',
      dong: [{ dongDonMuaId: poLineHQ.id, soLuong: '60', donGia: '1500000' }],
    });
    expect(badInv.trangThai).toBe('GIU_LAI');

    const okInv = await post(accountant, `/du-an/${project1Id}/hoa-don-nha-cung-cap`, {
      donMuaId: po.id,
      so: uniq('HD-KHOP'),
      kyHieu: '1C26T',
      ngay: '2026-11-09',
      dong: [{ dongDonMuaId: poLineHQ.id, soLuong: '40', donGia: '1500000' }],
    });
    expect(okInv.trangThai).toBe('CHO_DUYET');

    // 5. Lập và xác nhận chứng từ trả lại nhà cung cấp (TRA_NCC) cho 20 tấn không đạt → KHÔNG ghi bút toán sổ kho!
    const ret = await post(keeper, `/kiem-nhan/${inspectionId}/phieu-tra-ncc`, { ngay: '2026-11-08' });
    expect(ret.loai).toBe('TRA_NCC');
    expect(ret.kiemNhanId).toBe(inspectionId);
    expect(ret.dong).toHaveLength(1);
    expect(ret.dong[0].soLuong).toBe('20.0000');
    expect(ret.daCheGia).toBe(true);
    expect(ret.dong[0].donGia).toBeNull();

    await post(keeper, `/phieu-kho/${ret.id}/ghi-so`);
    // Tồn kho vẫn đúng 40 (TRA_NCC không tạo StockEntry).
    const stockAfterRet = await get(supply, `/kho/${warehouseId}/ton`);
    expect(stockAfterRet.dong.find((r: { vatTuId: string }) => r.vatTuId === matConformityId).soLuong).toBe('40.0000');
    const ledgerEntries = await t.prisma.stockEntry.count({ where: { voucherId: ret.id } });
    expect(ledgerEntries).toBe(0);
    // Lập trả lần nữa khi đã trả đủ 20 → bị từ chối.
    await post(keeper, `/kiem-nhan/${inspectionId}/phieu-tra-ncc`, {}, 409);

    // 6. Nối CHUA_KIEM → hồ sơ vật liệu M6 → xuất kho → biên bản nghiệm thu (PL-06 cảnh báo, không chặn).
    const dossierCheck = await get(engineer, `/ho-so-vat-lieu/${dossierId}`);
    expect(dossierCheck.canhBao.some((w: string) => w.includes('CHUA_KIEM'))).toBe(true);

    const issue = await post(keeper, `/kho/${warehouseId}/phieu`, {
      loai: 'PHIEU_XUAT',
      ngay: '2026-11-09',
      doiTuongXuat: 'HANG_MUC',
      hangMucId: wbsId,
      dong: [{ vatTuId: matConformityId, soLuong: '10', dongBoqKey: boqLineKey }],
    });
    expect(issue.canhBaoChatLuong.some((w: string) => w.includes('CHUA_KIEM'))).toBe(true);
    await post(keeper, `/phieu-kho/${issue.id}/ghi-so`);

    // Lập biên bản nghiệm thu cho dòng BOQ đã xuất xi măng CHUA_KIEM → hiện cảnh báo PL-06.
    const acc = await post(engineer, `/du-an/${project1Id}/nghiem-thu/bien-ban`, {
      hopDongId: contractId,
      loai: 'CONG_VIEC',
      so: uniq('BB-M910'),
      ngay: '2026-11-10',
      viTri: 'Trụ T1',
      ketLuan: 'DAT',
      dong: [{ dongBoqKey: boqLineKey, khoiLuong: '10' }],
    });
    expect(acc.canhBao.some((w: string) => w.includes('CHUA_KIEM') && w.includes('PL-06'))).toBe(true);

    // Sau khi có kết quả thí nghiệm đạt → cập nhật chất lượng thành DAT → hết cảnh báo CHUA_KIEM ở biên bản nghiệm thu!
    await put(engineer, `/kiem-nhan/${inspectionId}/chat-luong`, { dong: [{ dongKiemNhanId: inspLineHQId, chatLuong: 'DAT' }] });
    const accAfter = await get(engineer, `/nghiem-thu/bien-ban/${acc.id}`);
    expect(accAfter.canhBao.some((w: string) => w.includes('CHUA_KIEM'))).toBe(false);

    // 7. Ghi sổ phiếu nhập vật tư thuộc diện hợp quy CHƯA có biên bản kiểm nhận → CẢNH BÁO, KHÔNG CHẶN (E.6 số 5).
    const noInspReceipt = await post(keeper, `/kho/${warehouseId}/phieu`, {
      loai: 'PHIEU_NHAP',
      ngay: '2026-11-15', // giao trễ so với ngày giao dự kiến 2026-11-10 (dùng cho bài chỉ số giao đúng hạn ở dưới)
      donMuaId: po.id,
      soChungTu: 'PGH-002',
      dong: [{ dongDonMuaId: poLineHQ.id, soLuong: '20', soLuongChungTu: '20' }],
    });
    const postedNoInsp = await post(keeper, `/phieu-kho/${noInspReceipt.id}/ghi-so`);
    expect(postedNoInsp.trangThai).toBe('DA_GHI_SO');
    expect(postedNoInsp.canhBaoKiemNhan.length).toBeGreaterThan(0);
    expect(postedNoInsp.canhBaoKiemNhan[0]).toContain('PL-06');

    // 8. Phiếu nhập có biên bản kiểm nhận KHONG_DAT 100% (đạt = 0) → không ghi sổ nhập kho được, lập được TRA_NCC.
    const allFailReceipt = await post(keeper, `/kho/${warehouseId}/phieu`, {
      loai: 'PHIEU_NHAP',
      ngay: '2026-11-16',
      donMuaId: po.id,
      dong: [{ dongDonMuaId: poLineHQ.id, soLuong: '10', soLuongChungTu: '10' }],
    });
    const failLineId = allFailReceipt.dong[0].id as string;
    const failInsp = await post(keeper, `/phieu-kho/${allFailReceipt.id}/kiem-nhan`, {
      dong: [{ dongPhieuNhapId: failLineId, soLuongGiao: '10', soLuongDat: '0', soLuongKhongDat: '10', lyDoKhongDat: 'HU_HONG', chatLuong: 'KHONG_DAT' }],
    });
    expect(failInsp.ketQuaChung).toBe('KHONG_DAT');
    await post(keeper, `/phieu-kho/${allFailReceipt.id}/ghi-so`, {}, 409);
    const failRet = await post(keeper, `/kiem-nhan/${failInsp.id}/phieu-tra-ncc`, { xacNhanNgay: true });
    expect(failRet.trangThai).toBe('DA_GHI_SO');
    expect(await t.prisma.stockEntry.count({ where: { voucherId: failRet.id } })).toBe(0);

    // Đóng đơn mua để dùng ở bài đánh giá theo đơn mua đã đóng.
    await post(supply, `/don-mua/${po.id}/dong`, { lyDo: 'Đóng đơn để thử đánh giá M9-10' });
  });

  it('bài bắt buộc E.6 số 6: chỉ số tự động nhà cung cấp tính đúng từ phiếu nhập, kiểm nhận, đối chiếu ba chiều, báo giá; đánh giá nhà cung cấp nối vào bảng so sánh báo giá M9-9; thủ kho không thấy giá', async () => {
    // Dựng thêm 1 yêu cầu báo giá có 2 nhà cung cấp (supplierA & supplierB) để kiểm đầy đủ cả 5 chỉ số tự động.
    const req = await post(chief, `/du-an/${project1Id}/de-xuat-vat-tu`, {
      ngay: '2026-11-01',
      dong: [{ vatTuId: matRegularId, soLuong: '20' }],
    });
    const reqLineId = req.dong[0].id as string;
    await post(chief, `/de-xuat-vat-tu/${req.id}/gui`);
    await post(director, `/de-xuat-vat-tu/${req.id}/duyet`, {});

    const deadline = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const rfq = await post(supply, `/du-an/${project1Id}/yeu-cau-bao-gia`, {
      ngay: '2026-12-03',
      hanNhan: deadline,
      moiNhaCungCap: [{ nhaCungCapId: supplierAId }, { nhaCungCapId: supplierBId }],
      dong: [{ dongDeXuatId: reqLineId, soLuong: '20' }],
    });
    const rfqId = rfq.id as string;
    const rfqLineId = rfq.dong[0].id as string;
    await post(supply, `/yeu-cau-bao-gia/${rfqId}/gui`);

    // Supplier A báo 220.000đ (+10% so với giá thấp nhất 200.000đ của Supplier B); chọn Supplier B thắng.
    await post(supply, `/yeu-cau-bao-gia/${rfqId}/bao-gia`, {
      nhaCungCapId: supplierAId,
      thoiGianGiaoNgay: 5,
      soNgayNo: 30,
      dong: [{ dongYeuCauId: rfqLineId, donGia: '220000', soLuongCungCap: '20' }],
    });
    const qB = await post(supply, `/yeu-cau-bao-gia/${rfqId}/bao-gia`, {
      nhaCungCapId: supplierBId,
      thoiGianGiaoNgay: 7,
      soNgayNo: 15,
      dong: [{ dongYeuCauId: rfqLineId, donGia: '200000', soLuongCungCap: '20' }],
    });

    // Chấm đánh giá nhà cung cấp A theo kỳ 2026-Q4 (5, 4, 4 → trung bình 4,333 / 5 = 8.666 / 10.000).
    // Thủ kho không có quyền NCC_DANH_GIA → 403.
    await post(
      keeper,
      `/nha-cung-cap/${supplierAId}/danh-gia`,
      {
        phamVi: 'THEO_KY',
        ky: '2026-Q4',
        projectId: project1Id,
        diem: [
          { ma: 'CHAT_LUONG', diem: 5 },
          { ma: 'HO_SO_CHUNG_TU', diem: 4 },
          { ma: 'PHUC_VU', diem: 4 },
        ],
      },
      403,
    );

    const evalRes = await post(chief, `/nha-cung-cap/${supplierAId}/danh-gia`, {
      phamVi: 'THEO_KY',
      ky: '2026-Q4',
      projectId: project1Id,
      diem: [
        { ma: 'CHAT_LUONG', diem: 5 },
        { ma: 'HO_SO_CHUNG_TU', diem: 4 },
        { ma: 'PHUC_VU', diem: 4 },
      ],
      nhanXet: 'Giao hàng ổn định, cần cải thiện khâu bảo quản bao bì.',
    });
    expect(evalRes.diemTrungBinhPhanNghin).toBe(4333);

    // Kiểm tra bảng so sánh báo giá M9-9 nay lấy điểm thật của Supplier A (4.333/5 → 8666/10000) và Supplier B chưa đánh giá lấy trung vị (8666)!
    const comp = await get(supply, `/yeu-cau-bao-gia/${rfqId}/so-sanh`);
    const compA = comp.baoGia.find((b: { nhaCungCapId: string }) => b.nhaCungCapId === supplierAId);
    const compB = comp.baoGia.find((b: { nhaCungCapId: string }) => b.nhaCungCapId === supplierBId);
    expect(compA.diemDanhGiaNcc).toBe(8666);
    expect(compA.danhGiaNccTuTrungVi).toBe(false);
    expect(compB.diemDanhGiaNcc).toBe(8666);
    expect(compB.danhGiaNccTuTrungVi).toBe(true);

    // Chọn Supplier B trúng báo giá này → Supplier A có 1 báo giá gửi, 0 trúng; Supplier B có 1 gửi, 1 trúng.
    await post(supply, `/yeu-cau-bao-gia/${rfqId}/chon`, { cachChon: 'CA_YEU_CAU', baoGiaId: qB.id, lyDo: 'Giá thấp nhất hợp lệ' });

    // Kiểm tra toàn bộ 5 chỉ số tự động của Supplier A (từ dữ liệu thật đã tạo trong bài 1 + bài 2):
    // 1. Giao đúng hạn: phiếu 1 ngày 08/12 (2 dòng ≤ 10/12 → 2 đúng hạn) + phiếu 2 ngày 15/12 (1 dòng > 10/12 → 1 trễ) ⇒ 2/3 = 6667 phần vạn.
    // 2. Không đạt kiểm nhận: biên bản 1 giao 60+50=110 (không đạt 20), biên bản 2 giao 10 (không đạt 10) ⇒ 30/120 = 2500 phần vạn.
    // 3. Hóa đơn lệch 3 chiều: 1 GIU_LAI + 1 CHO_DUYET ⇒ 1/2 = 5000 phần vạn.
    // 4. Báo giá: 1 gửi, 0 trúng ⇒ 0 phần vạn.
    // 5. Độ lệch giá thấp nhất: báo 220.000 vs thấp nhất 200.000 ⇒ +10% = 1000 phần vạn.
    const detailA = await get(supply, `/nha-cung-cap/${supplierAId}/chi-so?projectId=${project1Id}`);
    expect(detailA.chiSo.giaoDungHan).toEqual({ soDungHan: 2, tongSoLanGiao: 3, tyLePhanVan: 6667 });
    expect(detailA.chiSo.khongDatKiemNhan).toEqual({ soLuongKhongDat: '30.0000', soLuongGiao: '120.0000', soBienBan: 2, tyLePhanVan: 2500 });
    expect(detailA.chiSo.hoaDonLechBaChieu).toEqual({ soHoaDonLech: 1, tongHoaDon: 2, tyLePhanVan: 5000 });
    expect(detailA.chiSo.baoGia).toEqual({ soDaGui: 1, soDaTrung: 0, tyLeTrungPhanVan: 0 });
    expect(detailA.chiSo.doLechGiaThapNhat).toEqual({ doLechPhanVan: 1000, soDongSoSanh: 1 });
    expect(detailA.diemGanNhatPhanNghin).toBe(4333);

    // Supplier B: 1 gửi, 1 trúng (10000 phần vạn), độ lệch giá 0 phần vạn.
    const detailB = await get(supply, `/nha-cung-cap/${supplierBId}/chi-so?projectId=${project1Id}`);
    expect(detailB.chiSo.baoGia).toEqual({ soDaGui: 1, soDaTrung: 1, tyLeTrungPhanVan: 10000 });
    expect(detailB.chiSo.doLechGiaThapNhat).toEqual({ doLechPhanVan: 0, soDongSoSanh: 1 });

    // Đánh giá theo đơn mua: đơn mua còn nháp / chưa đóng → bị từ chối; đơn đã đóng → thành công!
    const openPoId = detailB.lichSuDonMua[0].id as string;
    await post(
      supply,
      `/nha-cung-cap/${supplierBId}/danh-gia`,
      {
        phamVi: 'THEO_DON_MUA',
        donMuaId: openPoId,
        diem: [
          { ma: 'CHAT_LUONG', diem: 5 },
          { ma: 'HO_SO_CHUNG_TU', diem: 5 },
          { ma: 'PHUC_VU', diem: 5 },
        ],
      },
      400,
    );

    const closedPoId = detailA.lichSuDonMua[0].id as string;
    const evalByPo = await post(director, `/nha-cung-cap/${supplierAId}/danh-gia`, {
      phamVi: 'THEO_DON_MUA',
      donMuaId: closedPoId,
      diem: [
        { ma: 'CHAT_LUONG', diem: 4 },
        { ma: 'HO_SO_CHUNG_TU', diem: 4 },
        { ma: 'PHUC_VU', diem: 5 },
      ],
      nhanXet: 'Hoàn thành đơn mua.',
    });
    expect(evalByPo.donMuaId).toBe(closedPoId);
    expect(evalByPo.diemTrungBinhPhanNghin).toBe(4333);

    // Thủ kho xem chi tiết nhà cung cấp bị che toàn bộ giá và độ lệch giá!
    const keeperView = await get(keeper, `/nha-cung-cap/${supplierAId}/chi-so?projectId=${project1Id}`);
    expect(keeperView.daCheGia).toBe(true);
    expect(keeperView.chiSo.doLechGiaThapNhat).toBeNull();
    expect(keeperView.lichSuDonMua.every((o: { tongTien: unknown }) => o.tongTien === null)).toBe(true);
    expect(keeperView.lichSuBaoGia.every((q: { tongTien: unknown }) => q.tongTien === null)).toBe(true);

    // Tổng hợp danh sách nhà cung cấp trả đủ cả hai nhà cung cấp; người dự án 2 không thấy số liệu dự án 1.
    const summaryRes = await get(supply, `/nha-cung-cap/danh-gia-tong-hop?projectId=${project1Id}`);
    const sumA = summaryRes.nhaCungCap.find((n: { id: string }) => n.id === supplierAId);
    expect(sumA.soLanDanhGia).toBe(2);
    expect(sumA.chiSo.hoaDonLechBaChieu.tyLePhanVan).toBe(5000);

    const outsiderSummary = await get(outsider, `/nha-cung-cap/danh-gia-tong-hop`);
    const outA = outsiderSummary.nhaCungCap.find((n: { id: string }) => n.id === supplierAId);
    expect(outA.chiSo.giaoDungHan.tongSoLanGiao).toBe(0);
    expect(outA.chiSo.khongDatKiemNhan.soBienBan).toBe(0);
    expect(outA.chiSo.hoaDonLechBaChieu.tongHoaDon).toBe(0);
  });

  it('sửa và xóa biên bản kiểm nhận trên phiếu nhập nháp khôi phục số lượng; đính kèm tệp biên bản kiểm nhận và chặn tài khoản ngoài', async () => {
    // Lập phiếu nhập nháp không theo đơn mua (có đơn giá do phòng vật tư ghi sau).
    const draft = await post(keeper, `/kho/${warehouseId}/phieu`, {
      loai: 'PHIEU_NHAP',
      ngay: '2026-11-18',
      nhaCungCapId: supplierBId,
      dong: [{ vatTuId: matRegularId, soLuong: '30', soLuongChungTu: '30' }],
    });
    const draftLineId = draft.dong[0].id as string;

    // Lập biên bản kiểm nhận (đạt 25, không đạt 5).
    const created = await post(keeper, `/phieu-kho/${draft.id}/kiem-nhan`, {
      dong: [{ dongPhieuNhapId: draftLineId, soLuongGiao: '30', soLuongDat: '25', soLuongKhongDat: '5', lyDoKhongDat: 'THIEU_CHUNG_TU', chatLuong: 'DAT' }],
    });
    expect(created.ketQuaChung).toBe('DAT_MOT_PHAN');
    expect((await get(keeper, `/phieu-kho/${draft.id}`)).dong[0].soLuong).toBe('25.0000');

    // Sửa biên bản kiểm nhận sang đạt đủ 30.
    const updated = await put(keeper, `/phieu-kho/${draft.id}/kiem-nhan`, {
      dong: [{ dongPhieuNhapId: draftLineId, soLuongGiao: '30', soLuongDat: '30', soLuongKhongDat: '0', chatLuong: 'DAT' }],
    });
    expect(updated.ketQuaChung).toBe('DAT');
    expect((await get(keeper, `/phieu-kho/${draft.id}`)).dong[0].soLuong).toBe('30.0000');

    // Đính kèm ảnh/phiếu giao vào biên bản kiểm nhận (kèm tọa độ thời điểm chụp).
    const uploadRes = await api(t.app, keeper)
      .upload('/tep', Buffer.from('anh-kiem-nhan-gia-lap'), 'kiem-nhan.jpg', {
        doiTuong: 'ReceiptInspection',
        doiTuongId: created.id,
        thoiDiemChup: '2026-11-18T08:30:00+07:00',
        viDo: '21.028511',
        kinhDo: '105.804817',
      })
      .expect(201);
    expect(uploadRes.body.entityType).toBe('ReceiptInspection');

    // Xóa biên bản kiểm nhận khi phiếu nhập còn nháp → khôi phục số lượng phiếu nhập về 30.
    await api(t.app, keeper).delete(`/phieu-kho/${draft.id}/kiem-nhan`).expect(200);
    await get(keeper, `/phieu-kho/${draft.id}/kiem-nhan`, 404);
    const afterDelete = await get(keeper, `/phieu-kho/${draft.id}`);
    expect(afterDelete.kiemNhan).toBeNull();
    expect(afterDelete.dong[0].soLuong).toBe('30.0000');

    // Tài khoản ngoài bị chặn mặc định ở tất cả đường dẫn mới của M9-10.
    const admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const extUsername = uniq('ngoai-m910');
    await post(admin, '/tai-khoan-ngoai', {
      tenDangNhap: extUsername,
      hoTen: 'Giám sát ngoài giả lập',
      matKhau: 'mat-khau-gia-lap-m910',
      vaiTro: 'TU_VAN_GIAM_SAT',
      duAnId: project1Id,
    });
    const extToken = (await api(t.app).post('/dang-nhap', { tenDangNhap: extUsername, matKhau: 'mat-khau-gia-lap-m910' }).expect(200)).body.token as string;
    const extUser: TestUser = { id: 'ext', token: extToken };
    await get(extUser, `/du-an/${project1Id}/kiem-nhan`, 403);
    await get(extUser, `/nha-cung-cap/danh-gia-tong-hop`, 403);
    await get(extUser, `/nha-cung-cap/${supplierAId}/chi-so`, 403);
  });
});
