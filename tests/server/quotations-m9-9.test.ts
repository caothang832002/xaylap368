// M9-9 (docs/58 mục E.2, E.3, E.4; kiểm thử bắt buộc E.6 số 1–4, 7):
// - Yêu cầu báo giá từ đề xuất đã duyệt (dự án & mua chung toàn công ty), mời nhà cung cấp.
// - Báo giá có hạn (sau hạn không nhận), bản gửi lại trước hạn tạo phiên bản mới và giữ nguyên bản cũ.
// - Bảng so sánh: giá thấp nhất theo dòng, điểm tổng hợp theo trọng số cấu hình `muaSam`, số báo giá tối thiểu (cảnh báo, buộc lý do).
// - Chọn (cả yêu cầu / theo từng dòng) → đơn mua nháp theo nhà cung cấp, giữ liên kết báo giá, không vượt đề xuất, người chọn không duyệt được đơn mua đó.
// - Thủ kho không thấy giá báo giá qua API, tệp đính kèm và Excel.
// Dữ liệu trong tệp này đều là giả lập.
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS, ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import {
  compareQuotations,
  compositeScore,
  DEFAULT_PROCUREMENT_CONFIG,
  evaluateAwardWarnings,
  isQuotationLate,
  minQuotesRequired,
  NEUTRAL_SUPPLIER_SCORE,
  procurementConfigFrom,
} from '../../app/server/src/purchasing/quotation-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const Q = 10_000n;

describe('M9-9: hàm thuần cấu hình mua sắm, so sánh báo giá và quyền', () => {
  it('quyền mới BAO_GIA_LAP, BAO_GIA_CHON đúng mặc định (docs/58 mục E.4)', () => {
    expect(PERMISSIONS).toContain('BAO_GIA_LAP');
    expect(PERMISSIONS).toContain('BAO_GIA_CHON');
    expect(ROLE_PERMISSIONS.PHONG_VAT_TU).toEqual(expect.arrayContaining(['BAO_GIA_LAP', 'BAO_GIA_CHON']));
    expect(ROLE_PERMISSIONS.GIAM_DOC_DU_AN).toContain('BAO_GIA_CHON');
    expect(ROLE_PERMISSIONS.GIAM_DOC_DU_AN).not.toContain('BAO_GIA_LAP');
    expect(ROLE_PERMISSIONS.THU_KHO).not.toContain('BAO_GIA_LAP');
    expect(ROLE_PERMISSIONS.THU_KHO).not.toContain('BAO_GIA_CHON');
    expect(ROLE_PERMISSIONS.THU_KHO).not.toContain('KHO_XEM_GIA');
    expect(ROLE_PERMISSIONS.THU_KHO).not.toContain('DON_MUA_XEM');
  });

  it('cấu hình muaSam: mặc định ngưỡng 50 triệu cần 3 báo giá, trọng số 60/15/10/15; cấu hình hỏng về mặc định', () => {
    expect(procurementConfigFrom(null)).toEqual(DEFAULT_PROCUREMENT_CONFIG);
    expect(minQuotesRequired(49_999_999n, DEFAULT_PROCUREMENT_CONFIG)).toBe(0);
    expect(minQuotesRequired(50_000_000n, DEFAULT_PROCUREMENT_CONFIG)).toBe(3);
    expect(minQuotesRequired(250_000_000n, DEFAULT_PROCUREMENT_CONFIG)).toBe(3);

    // Trọng số không cộng đúng 10.000 phần vạn → rơi về mặc định.
    const badWeights = procurementConfigFrom({ trongSoSoSanh: { giaPhanVan: 5000, thoiGianGiaoPhanVan: 1500, thanhToanPhanVan: 1000, danhGiaNccPhanVan: 1000 } });
    expect(badWeights.trongSoSoSanh).toEqual(DEFAULT_PROCUREMENT_CONFIG.trongSoSoSanh);

    // Ngưỡng hợp lệ tùy chỉnh.
    const custom = procurementConfigFrom({
      soBaoGiaToiThieu: [{ tuGiaTri: '100000000', soBaoGiaToiThieu: 4 }, { tuGiaTri: '0', soBaoGiaToiThieu: 2 }],
      trongSoSoSanh: { giaPhanVan: 5000, thoiGianGiaoPhanVan: 2000, thanhToanPhanVan: 2000, danhGiaNccPhanVan: 1000 },
    });
    expect(minQuotesRequired(10_000_000n, custom)).toBe(2);
    expect(minQuotesRequired(100_000_000n, custom)).toBe(4);
    expect(custom.trongSoSoSanh.giaPhanVan).toBe(5000);
  });

  it('kiểm tra hạn nhận báo giá và bảng so sánh có điểm tổng hợp, trung vị đánh giá nhà cung cấp, cảnh báo chọn', () => {
    const deadline = new Date('2026-12-10T17:00:00.000Z');
    expect(isQuotationLate(deadline, new Date('2026-12-10T16:00:00.000Z'), new Date('2026-12-10T16:30:00.000Z'))).toBe(false);
    expect(isQuotationLate(deadline, new Date('2026-12-10T16:00:00.000Z'), new Date('2026-12-10T17:00:01.000Z'))).toBe(true);
    expect(isQuotationLate(deadline, new Date('2026-12-10T18:00:00.000Z'), new Date('2026-12-10T16:00:00.000Z'))).toBe(true);

    // 3 nhà cung cấp được mời: NCC1 có điểm 4/5 (8000), NCC2 có điểm 5/5 (10000), NCC3 chưa có đánh giá → lấy trung vị (8000+10000)/2 = 9000.
    const ratings = new Map<string, number>([['ncc1', 4], ['ncc2', 5]]);
    const comp = compareQuotations({
      requestLines: [{ id: 'rl1', materialId: 'm1', quantity: 100n * Q, estimatedUnitCost: null }],
      invitedSupplierIds: ['ncc1', 'ncc2', 'ncc3'],
      latestQuotations: [
        {
          id: 'q1', supplierId: 'ncc1', revision: 1, status: 'HOP_LE', disqualifyReason: null,
          deliveryDays: 10, paymentDays: 15, paymentTerms: '15 ngày', vatRateBp: 1000,
          subtotal: 100_000_000n, vatAmount: 10_000_000n, total: 110_000_000n,
          lines: [{ id: 'ql1', requestLineId: 'rl1', unitCost: 1_000_000n, availableQuantity: 100n * Q, lineTotal: 100_000_000n, substituteNote: null }],
        },
        {
          id: 'q2', supplierId: 'ncc2', revision: 1, status: 'HOP_LE', disqualifyReason: null,
          deliveryDays: 5, paymentDays: 30, paymentTerms: '30 ngày', vatRateBp: 1000,
          subtotal: 125_000_000n, vatAmount: 12_500_000n, total: 137_500_000n,
          lines: [{ id: 'ql2', requestLineId: 'rl1', unitCost: 1_250_000n, availableQuantity: 100n * Q, lineTotal: 125_000_000n, substituteNote: null }],
        },
        {
          id: 'q3', supplierId: 'ncc3', revision: 1, status: 'BI_LOAI', disqualifyReason: 'Hồ sơ không đạt',
          deliveryDays: 2, paymentDays: 60, paymentTerms: '60 ngày', vatRateBp: 1000,
          subtotal: 80_000_000n, vatAmount: 8_000_000n, total: 88_000_000n,
          lines: [{ id: 'ql3', requestLineId: 'rl1', unitCost: 800_000n, availableQuantity: 100n * Q, lineTotal: 80_000_000n, substituteNote: null }],
        },
      ],
      config: DEFAULT_PROCUREMENT_CONFIG,
      supplierRatings: ratings,
    });

    // q3 bị loại không tham gia so sánh → giá thấp nhất là 1.000.000 (q1), chỉ có 2 báo giá hợp lệ (< 3 với 100 triệu).
    expect(comp.soBaoGiaHopLe).toBe(2);
    expect(comp.soBaoGiaToiThieu).toBe(3);
    expect(comp.thieuBaoGiaToiThieu).toBe(true);
    expect(comp.giaTongThapNhat).toBe(100_000_000n);
    expect(comp.dong[0].giaThapNhat).toBe(1_000_000n);

    const b1 = comp.baoGia.find((b) => b.baoGiaId === 'q1')!;
    const b2 = comp.baoGia.find((b) => b.baoGiaId === 'q2')!;
    const b3 = comp.baoGia.find((b) => b.baoGiaId === 'q3')!;
    expect(b1).toMatchObject({ laGiaThapNhat: true, diemGia: 10000, diemThoiGianGiao: 5000, diemThanhToan: 5000, diemDanhGiaNcc: 8000 });
    expect(b1.diemTongHop).toBe(compositeScore({ gia: 10000, thoiGianGiao: 5000, thanhToan: 5000, danhGiaNcc: 8000 }, DEFAULT_PROCUREMENT_CONFIG.trongSoSoSanh));
    expect(b2).toMatchObject({ laGiaThapNhat: false, diemGia: 8000, diemThoiGianGiao: 10000, diemThanhToan: 10000, diemDanhGiaNcc: 10000 });
    expect(b2.diemTongHop).toBe(8800); // 60%*8000 + 15%*10000 + 10%*10000 + 15%*10000 = 4800+1500+1000+1500
    expect(b3).toMatchObject({ trangThai: 'BI_LOAI', diemTongHop: null, laGiaThapNhat: false });

    // Nếu ncc3 hợp lệ và chưa có đánh giá → nhận trung vị 9000 từ ncc1 (8000) & ncc2 (10000).
    const compWithUnrated = compareQuotations({
      requestLines: [{ id: 'rl1', materialId: 'm1', quantity: 10n * Q, estimatedUnitCost: null }],
      invitedSupplierIds: ['ncc1', 'ncc2', 'ncc3'],
      latestQuotations: [
        {
          id: 'q3', supplierId: 'ncc3', revision: 1, status: 'HOP_LE', disqualifyReason: null,
          deliveryDays: 5, paymentDays: 0, paymentTerms: null, vatRateBp: null,
          subtotal: 10_000_000n, vatAmount: 0n, total: 10_000_000n,
          lines: [{ id: 'ql3', requestLineId: 'rl1', unitCost: 1_000_000n, availableQuantity: 10n * Q, lineTotal: 10_000_000n, substituteNote: null }],
        },
      ],
      config: DEFAULT_PROCUREMENT_CONFIG,
      supplierRatings: ratings,
    });
    expect(compWithUnrated.baoGia[0]).toMatchObject({ diemDanhGiaNcc: 9000, danhGiaNccTuTrungVi: true });

    // Khi không có ai có đánh giá → điểm trung tính 5000 và ghi rõ.
    const compNoRating = compareQuotations({
      requestLines: [{ id: 'rl1', materialId: 'm1', quantity: 10n * Q, estimatedUnitCost: null }],
      invitedSupplierIds: ['ncc3'],
      latestQuotations: [
        {
          id: 'q3', supplierId: 'ncc3', revision: 1, status: 'HOP_LE', disqualifyReason: null,
          deliveryDays: 5, paymentDays: 0, paymentTerms: null, vatRateBp: null,
          subtotal: 10_000_000n, vatAmount: 0n, total: 10_000_000n,
          lines: [{ id: 'ql3', requestLineId: 'rl1', unitCost: 1_000_000n, availableQuantity: 10n * Q, lineTotal: 10_000_000n, substituteNote: null }],
        },
      ],
      config: DEFAULT_PROCUREMENT_CONFIG,
    });
    expect(compNoRating.baoGia[0]).toMatchObject({ diemDanhGiaNcc: NEUTRAL_SUPPLIER_SCORE, danhGiaNccTuTrungVi: true });

    // Cảnh báo khi chọn: q2 vừa thiếu báo giá tối thiểu vừa không phải giá thấp nhất.
    const w2 = evaluateAwardWarnings(comp, { mode: 'CA_YEU_CAU', quotationId: 'q2' });
    expect(w2.batBuocLyDo).toBe(true);
    expect(w2.canhBao.map((x) => x.ma)).toEqual(['THIEU_BAO_GIA_TOI_THIEU', 'KHONG_CHON_GIA_THAP_NHAT']);
  });
});

describe.skipIf(!hasDatabase)('M9-9: yêu cầu báo giá, báo giá, so sánh, chọn → đơn mua nháp (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let project2Id: string;
  let admin: TestUser;
  let supply: TestUser; // phòng vật tư dự án 1
  let supplyCompany: TestUser; // phòng vật tư toàn công ty (mua chung)
  let director: TestUser; // giám đốc dự án 1 (có BAO_GIA_CHON và thuộc bậc duyệt đơn mua ≤ 500 triệu)
  let director2: TestUser; // giám đốc dự án 1 thứ hai (để duyệt đơn mua do director chọn)
  let chief: TestUser;
  let chief2: TestUser;
  let keeper: TestUser;
  let outsider: TestUser;
  let externalUser: TestUser;
  let supA: string;
  let supB: string;
  let supC: string;
  let notSupplier: string;
  let cement: string;
  let steel: string;

  // Đề xuất đã duyệt dự án 1 và dự án 2
  let reqCementLine: string;
  let reqSteelLine: string;
  let draftReqLine: string;
  let p2ReqLine: string;

  const futureDeadline = () => new Date(Date.now() + 7 * 86_400_000).toISOString();
  const pastDeadline = () => '2025-01-10T17:00:00.000Z';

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
    projectId = await createProject(t.prisma, 'Dự án báo giá giả lập 1');
    project2Id = await createProject(t.prisma, 'Dự án báo giá giả lập 2');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (báo giá)');

    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }]);
    supplyCompany = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    director2 = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    const directorP2 = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: project2Id }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    chief2 = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: project2Id }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: otherProjectId }]);

    // Tài khoản ngoài (đường dẫn M9-9 đóng theo mặc định)
    const extUsername = uniq('ngoai-bg');
    const extCreated = await post(admin, '/tai-khoan-ngoai', { tenDangNhap: extUsername, hoTen: 'Bên ngoài giả lập', matKhau: 'mat-khau-gia-lap-bg', vaiTro: 'TU_VAN_GIAM_SAT', duAnId: projectId });
    const extToken = (await api(t.app).post('/dang-nhap', { tenDangNhap: extUsername, matKhau: 'mat-khau-gia-lap-bg' }).expect(200)).body.token as string;
    externalUser = { id: extCreated.id, token: extToken };

    supA = (await createPartner(t.prisma, 'Nhà cung cấp A giả lập', ['NHA_CUNG_CAP'])).id;
    supB = (await createPartner(t.prisma, 'Nhà cung cấp B giả lập', ['NHA_CUNG_CAP'])).id;
    supC = (await createPartner(t.prisma, 'Nhà cung cấp C giả lập', ['NHA_CUNG_CAP'])).id;
    notSupplier = (await createPartner(t.prisma, 'Chủ đầu tư giả lập (không phải NCC)', ['CHU_DAU_TU'])).id;

    cement = (await post(supply, '/vat-tu', { ma: uniq('XM-BG'), ten: 'Xi măng PCB40 giả lập', donVi: 'tấn' })).id;
    steel = (await post(supply, '/vat-tu', { ma: uniq('THEP-BG'), ten: 'Thép D16 giả lập', donVi: 'kg' })).id;

    // Lập và duyệt đề xuất dự án 1: 100 tấn xi măng + 5.000 kg thép.
    const req1 = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, {
      ngay: '2026-11-01',
      dong: [
        { vatTuId: cement, soLuong: '100', ngayCan: '2026-12-20' },
        { vatTuId: steel, soLuong: '5000', ngayCan: '2026-12-22' },
      ],
    });
    await post(chief, `/de-xuat-vat-tu/${req1.id}/gui`);
    const approved1 = await post(director, `/de-xuat-vat-tu/${req1.id}/duyet`, {});
    [reqCementLine, reqSteelLine] = approved1.dong.map((d: { id: string }) => d.id);

    // Đề xuất còn nháp (chưa duyệt) để kiểm E.6 #1.
    const draftReq = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-11-02', dong: [{ vatTuId: cement, soLuong: '20' }] });
    draftReqLine = draftReq.dong[0].id;

    // Đề xuất đã duyệt ở dự án 2 để kiểm yêu cầu báo giá mua chung toàn công ty.
    const req2 = await post(chief2, `/du-an/${project2Id}/de-xuat-vat-tu`, { ngay: '2026-11-02', dong: [{ vatTuId: cement, soLuong: '50', ngayCan: '2026-12-25' }] });
    await post(chief2, `/de-xuat-vat-tu/${req2.id}/gui`);
    const approved2 = await post(directorP2, `/de-xuat-vat-tu/${req2.id}/duyet`, {});
    p2ReqLine = approved2.dong[0].id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('E.6 số 1: yêu cầu báo giá chỉ lấy dòng đề xuất đã duyệt còn lại; tổng đặt qua đơn mua từ báo giá không vượt đề xuất', async () => {
    // Không có quyền BAO_GIA_LAP → 403; tài khoản ngoài → 403; người dự án khác → 404.
    await post(keeper, `/du-an/${projectId}/yeu-cau-bao-gia`, { ngay: '2026-11-05', hanNhan: futureDeadline(), dong: [{ dongDeXuatId: reqCementLine, soLuong: '50' }] }, 403);
    await post(externalUser, `/du-an/${projectId}/yeu-cau-bao-gia`, { ngay: '2026-11-05', hanNhan: futureDeadline(), dong: [{ dongDeXuatId: reqCementLine, soLuong: '50' }] }, 403);
    await post(outsider, `/du-an/${projectId}/yeu-cau-bao-gia`, { ngay: '2026-11-05', hanNhan: futureDeadline(), dong: [{ dongDeXuatId: reqCementLine, soLuong: '50' }] }, 404);

    // Dòng đề xuất CHƯA DUYỆT → 400; vượt số duyệt → 400; đối tác không phải NHA_CUNG_CAP → 400.
    await post(supply, `/du-an/${projectId}/yeu-cau-bao-gia`, { ngay: '2026-11-05', hanNhan: futureDeadline(), dong: [{ dongDeXuatId: draftReqLine, soLuong: '10' }] }, 400);
    await post(supply, `/du-an/${projectId}/yeu-cau-bao-gia`, { ngay: '2026-11-05', hanNhan: futureDeadline(), dong: [{ dongDeXuatId: reqCementLine, soLuong: '100.0001' }] }, 400);
    await post(supply, `/du-an/${projectId}/yeu-cau-bao-gia`, {
      ngay: '2026-11-05', hanNhan: futureDeadline(), dong: [{ dongDeXuatId: reqCementLine, soLuong: '50' }],
      moiNhaCungCap: [{ nhaCungCapId: notSupplier }],
    }, 400);

    // Lập YCBG cho 40 tấn xi măng (trong tổng 100 tấn đã duyệt), gửi mời NCC A, nhận báo giá.
    const rfq = await post(supply, `/du-an/${projectId}/yeu-cau-bao-gia`, {
      ngay: '2026-11-05', hanNhan: futureDeadline(), noiGiao: 'Công trường cầu giả lập',
      dong: [{ dongDeXuatId: reqCementLine, soLuong: '40' }],
      moiNhaCungCap: [{ nhaCungCapId: supA }],
    });
    expect(rfq).toMatchObject({ trangThai: 'NHAP', muaChungCongTy: false });
    expect(rfq.so).toMatch(/^YCBG-\d{4}$/);
    await post(supply, `/yeu-cau-bao-gia/${rfq.id}/gui`);

    const qA = await post(supply, `/yeu-cau-bao-gia/${rfq.id}/bao-gia`, {
      nhaCungCapId: supA, thoiGianGiaoNgay: 5, soNgayNo: 30,
      dong: [{ dongYeuCauId: rfq.dong[0].id, donGia: '1000000', soLuongCungCap: '40' }],
    });

    // Một dòng đề xuất vừa ở YCBG vừa ở đơn mua riêng: lập đơn mua riêng chiếm 70 tấn trước → chỉ còn 30 tấn!
    const manualPo = await post(supply, `/du-an/${projectId}/don-mua`, {
      ngay: '2026-11-06', nhaCungCapId: supB, dong: [{ dongDeXuatId: reqCementLine, soLuong: '70', donGia: '1500000' }],
    });

    // Chọn YCBG với đủ 40 tấn (70 + 40 = 110 > 100) → bị CHẶN (400), không vượt đề xuất!
    const overRes = await post(supply, `/yeu-cau-bao-gia/${rfq.id}/chon`, {
      cachChon: 'CA_YEU_CAU', baoGiaId: qA.id, lyDo: 'Thử vượt đề xuất',
    }, 400);
    expect(overRes.chiTiet[0]).toMatch(/chỉ còn mua được 30\.0000/);

    // Hủy đơn mua tay kia và hủy YCBG này để giữ sạch hạn mức đề xuất cho các bài dưới.
    await post(supply, `/don-mua/${manualPo.id}/huy`, { lyDo: 'Hủy đơn thử (giả lập)' });
    const cancelled = await post(supply, `/yeu-cau-bao-gia/${rfq.id}/huy`, { lyDo: 'Đổi phạm vi mua (giả lập)' });
    expect(cancelled.trangThai).toBe('HUY');
  });

  it('E.6 số 2: báo giá sau hạn không nhận; gửi lại trước hạn tạo bản mới và giữ nguyên bản cũ', async () => {
    // 1) YCBG đã quá hạn nhận báo giá.
    const expired = await post(supply, `/du-an/${projectId}/yeu-cau-bao-gia`, {
      ngay: '2025-01-01', hanNhan: pastDeadline(),
      dong: [{ dongDeXuatId: reqCementLine, soLuong: '10' }],
      moiNhaCungCap: [{ nhaCungCapId: supA }],
    });
    await post(supply, `/yeu-cau-bao-gia/${expired.id}/gui`);
    const lateErr = await post(supply, `/yeu-cau-bao-gia/${expired.id}/bao-gia`, {
      nhaCungCapId: supA, thoiGianGiaoNgay: 3,
      dong: [{ dongYeuCauId: expired.dong[0].id, donGia: '1500000', soLuongCungCap: '10' }],
    }, 409);
    expect(lateErr.message).toMatch(/quá hạn/i);

    // 2) YCBG còn hạn: gửi lần 1 rồi gửi lại lần 2 trước hạn → giữ bản cũ (revision 1), bản mới là revision 2.
    const active = await post(supply, `/du-an/${projectId}/yeu-cau-bao-gia`, {
      ngay: '2026-11-05', hanNhan: futureDeadline(),
      dong: [{ dongDeXuatId: reqCementLine, soLuong: '20' }],
      moiNhaCungCap: [{ nhaCungCapId: supA }],
    });
    // Chưa gửi YCBG → không nhận báo giá (409).
    await post(supply, `/yeu-cau-bao-gia/${active.id}/bao-gia`, {
      nhaCungCapId: supA, thoiGianGiaoNgay: 5, dong: [{ dongYeuCauId: active.dong[0].id, donGia: '1600000', soLuongCungCap: '20' }],
    }, 409);
    await post(supply, `/yeu-cau-bao-gia/${active.id}/gui`);

    // Nhà cung cấp không được mời → 400.
    await post(supply, `/yeu-cau-bao-gia/${active.id}/bao-gia`, {
      nhaCungCapId: supB, thoiGianGiaoNgay: 5, dong: [{ dongYeuCauId: active.dong[0].id, donGia: '1600000', soLuongCungCap: '20' }],
    }, 400);

    // Lần 1: giá 1.600.000.
    const rev1 = await post(supply, `/yeu-cau-bao-gia/${active.id}/bao-gia`, {
      nhaCungCapId: supA, thoiGianGiaoNgay: 7, soNgayNo: 15, thueSuatPhanVan: 1000,
      dong: [{ dongYeuCauId: active.dong[0].id, donGia: '1600000', soLuongCungCap: '20' }],
    });
    expect(rev1).toMatchObject({ phienBan: 1, laBanMoiNhat: true, tongTruocThue: '32000000', tienThue: '3200000', tong: '35200000' });

    // Lần 2 trước hạn: giá 1.500.000 → bản mới revision 2, bản cũ revision 1 vẫn nguyên vẹn (laBanMoiNhat: false).
    const rev2 = await post(supply, `/yeu-cau-bao-gia/${active.id}/bao-gia`, {
      nhaCungCapId: supA, thoiGianGiaoNgay: 5, soNgayNo: 30, thueSuatPhanVan: 1000,
      dong: [{ dongYeuCauId: active.dong[0].id, donGia: '1500000', soLuongCungCap: '20' }],
    });
    expect(rev2).toMatchObject({ phienBan: 2, laBanMoiNhat: true, tongTruocThue: '30000000' });

    const oldRead = await get(supply, `/bao-gia/${rev1.id}`);
    expect(oldRead).toMatchObject({ id: rev1.id, phienBan: 1, laBanMoiNhat: false, tongTruocThue: '32000000' });

    const latestOnly = await get(supply, `/yeu-cau-bao-gia/${active.id}/bao-gia`);
    expect(latestOnly.baoGia).toHaveLength(1);
    expect(latestOnly.baoGia[0].phienBan).toBe(2);

    const allRevs = await get(supply, `/yeu-cau-bao-gia/${active.id}/bao-gia?tatCaPhienBan=1`);
    expect(allRevs.baoGia).toHaveLength(2);
    expect(allRevs.baoGia.map((b: { phienBan: number }) => b.phienBan)).toEqual([2, 1]);

    // Đóng nhận báo giá → không nhận thêm nữa (409).
    await post(supply, `/yeu-cau-bao-gia/${active.id}/dong-nhan`);
    await post(supply, `/yeu-cau-bao-gia/${active.id}/bao-gia`, {
      nhaCungCapId: supA, thoiGianGiaoNgay: 4, dong: [{ dongYeuCauId: active.dong[0].id, donGia: '1400000', soLuongCungCap: '20' }],
    }, 409);
  });

  it('E.6 số 3, 4, 7: bảng so sánh theo trọng số muaSam, thiếu báo giá/không chọn giá thấp nhất buộc lý do, chọn → đơn mua nháp + tách nhiệm vụ, thủ kho bị che giá ở API & Excel', async () => {
    // 1) Lập YCBG cho 2 dòng (xi măng 50 tấn + thép 2000 kg), mời 3 NCC (A, B, C).
    const rfq = await post(supply, `/du-an/${projectId}/yeu-cau-bao-gia`, {
      ngay: '2026-11-10',
      hanNhan: futureDeadline(),
      noiGiao: 'Công trường trụ T2 (giả lập)',
      dieuKienGiao: 'Giao đến chân công trình',
      dong: [
        { dongDeXuatId: reqCementLine, soLuong: '50', donGiaUocTinh: '1500000' },
        { dongDeXuatId: reqSteelLine, soLuong: '2000', donGiaUocTinh: '16000' },
      ],
      moiNhaCungCap: [{ nhaCungCapId: supA }, { nhaCungCapId: supB }],
    });
    // Mời thêm NCC C trước khi gửi.
    await post(supply, `/yeu-cau-bao-gia/${rfq.id}/moi`, { nhaCungCap: [{ nhaCungCapId: supC }] });
    await post(supply, `/yeu-cau-bao-gia/${rfq.id}/gui`);
    const [lineCement, lineSteel] = rfq.dong.map((d: { id: string }) => d.id);

    // NCC A: xi măng 1.500.000 (thấp nhất dòng 1), thép 18.000; giao 10 ngày, nợ 15 ngày.
    const qA = await post(supply, `/yeu-cau-bao-gia/${rfq.id}/bao-gia`, {
      nhaCungCapId: supA, thoiGianGiaoNgay: 10, soNgayNo: 15, dieuKhoanThanhToan: 'Nợ 15 ngày', thueSuatPhanVan: 1000,
      dong: [
        { dongYeuCauId: lineCement, donGia: '1500000', soLuongCungCap: '50' },
        { dongYeuCauId: lineSteel, donGia: '18000', soLuongCungCap: '2000' },
      ],
    });
    // NCC B: xi măng 1.600.000, thép 16.000 (thấp nhất dòng 2); giao 5 ngày, nợ 30 ngày.
    const qB = await post(supply, `/yeu-cau-bao-gia/${rfq.id}/bao-gia`, {
      nhaCungCapId: supB, thoiGianGiaoNgay: 5, soNgayNo: 30, dieuKhoanThanhToan: 'Nợ 30 ngày', thueSuatPhanVan: 1000,
      dong: [
        { dongYeuCauId: lineCement, donGia: '1600000', soLuongCungCap: '50', vatTuThayThe: 'Xi măng PCB40 hãng B' },
        { dongYeuCauId: lineSteel, donGia: '16000', soLuongCungCap: '2000' },
      ],
    });

    // Mới có 2 báo giá (< 3 với giá trị ước tính 107 triệu) → bảng so sánh cảnh báo thiếu báo giá tối thiểu.
    const comp2 = await get(supply, `/yeu-cau-bao-gia/${rfq.id}/so-sanh`);
    expect(comp2).toMatchObject({
      daCheGia: false,
      giaTriUocTinh: '107000000',
      soBaoGiaHopLe: 2,
      soBaoGiaToiThieu: 3,
      thieuBaoGiaToiThieu: true,
    });
    expect(comp2.canhBaoThieuBaoGia).toMatch(/tối thiểu 3/);
    // Kiểm giá thấp nhất theo từng dòng: dòng 1 (xi măng) là 1.500.000 (NCC A), dòng 2 (thép) là 16.000 (NCC B).
    expect(comp2.dong[0].giaThapNhat).toBe('1500000');
    expect(comp2.dong[0].baoGia.find((b: { baoGiaId: string }) => b.baoGiaId === qA.id).laGiaThapNhat).toBe(true);
    expect(comp2.dong[0].baoGia.find((b: { baoGiaId: string }) => b.baoGiaId === qB.id).laGiaThapNhat).toBe(false);
    expect(comp2.dong[1].giaThapNhat).toBe('16000');
    expect(comp2.dong[1].baoGia.find((b: { baoGiaId: string }) => b.baoGiaId === qB.id).laGiaThapNhat).toBe(true);

    // Đổi cấu hình muaSam (chỉ admin): kiểm tra điểm tổng hợp đổi đúng theo trọng số mới.
    await put(supply, '/cau-hinh/mua-sam', { trongSoSoSanh: { giaPhanVan: 7000, thoiGianGiaoPhanVan: 1000, thanhToanPhanVan: 1000, danhGiaNccPhanVan: 1000 } }, 403);
    await put(admin, '/cau-hinh/mua-sam', { trongSoSoSanh: { giaPhanVan: 7000, thoiGianGiaoPhanVan: 1000, thanhToanPhanVan: 1000, danhGiaNccPhanVan: 500 } }, 400);
    await put(admin, '/cau-hinh/mua-sam', { trongSoSoSanh: { giaPhanVan: 7000, thoiGianGiaoPhanVan: 1000, thanhToanPhanVan: 1000, danhGiaNccPhanVan: 1000 } });
    const compCustom = await get(supply, `/yeu-cau-bao-gia/${rfq.id}/so-sanh`);
    const bLineCement = compCustom.dong[0].baoGia.find((b: { baoGiaId: string }) => b.baoGiaId === qB.id);
    // diemGia = round(1500000/1600000 * 10000) = 9375, giao=10000, thanhToan=10000, danhGia=5000 (trung tính)
    // diemTongHop = round((7000*9375 + 1000*10000 + 1000*10000 + 1000*5000)/10000) = round(90625000/10000) = 9063
    expect(bLineCement).toMatchObject({ diemGia: 9375, diemThoiGianGiao: 10000, diemThanhToan: 10000, diemDanhGiaNcc: 5000, diemTongHop: 9063 });
    // Trả về trọng số mặc định 60/15/10/15.
    await put(admin, '/cau-hinh/mua-sam', { trongSoSoSanh: { giaPhanVan: 6000, thoiGianGiaoPhanVan: 1500, thanhToanPhanVan: 1000, danhGiaNccPhanVan: 1500 } });

    // E.6 số 7: Thủ kho xem API & Excel so sánh KHÔNG thấy bất kỳ giá nào!
    // Chỉ bắt số đứng riêng: mã định danh ngẫu nhiên (ví dụ "180002e3-…") hay mốc giờ có thể chứa các dãy số này.
    const priceLike = (alts: string) => new RegExp(`(?<![0-9a-f-])(${alts})(?![0-9a-f])`);
    const keeperDetail = await get(keeper, `/yeu-cau-bao-gia/${rfq.id}`);
    expect(keeperDetail.daCheGia).toBe(true);
    expect(JSON.stringify(keeperDetail)).not.toMatch(priceLike('1500000|1600000|18000|16000|75000000|107000000|111000000'));

    const keeperQuote = await get(keeper, `/bao-gia/${qA.id}`);
    expect(keeperQuote).toMatchObject({ daCheGia: true, tongTruocThue: null, tienThue: null, tong: null });
    expect(keeperQuote.dong[0]).toMatchObject({ donGia: null, thanhTien: null });

    const keeperComp = await get(keeper, `/yeu-cau-bao-gia/${rfq.id}/so-sanh`);
    expect(keeperComp).toMatchObject({ daCheGia: true, giaTriUocTinh: null, giaTongThapNhat: null });
    expect(keeperComp.dong[0].giaThapNhat).toBeNull();
    expect(keeperComp.dong[0].baoGia[0]).toMatchObject({ donGia: null, thanhTien: null, laGiaThapNhat: null, diemGia: null, diemTongHop: null });
    expect(JSON.stringify(keeperComp)).not.toMatch(priceLike('1500000|1600000|18000|16000|75000000|107000000|9375'));

    // Đính kèm tệp vào báo giá: phòng vật tư tải được, thủ kho không thấy (404).
    const uploaded = await api(t.app, supply).upload('/tep', Buffer.from('Báo giá PDF giả lập 1500000'), 'bao-gia-ncc-a.pdf', { doiTuong: 'Quotation', doiTuongId: qA.id });
    expect(uploaded.status).toBe(201);
    await api(t.app, supply).get(`/tep/${uploaded.body.id}`).expect(200);
    await api(t.app, keeper).get(`/tep/${uploaded.body.id}`).expect(404);

    // Xuất Excel bảng so sánh:
    const downloadExcelText = async (user: TestUser) => {
      const file = await api(t.app, user).get(`/yeu-cau-bao-gia/${rfq.id}/so-sanh/xuat-excel`).buffer(true).parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      }).expect(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(file.body as ArrayBuffer);
      const cells: string[] = [];
      wb.worksheets[0]!.eachRow((row) => row.eachCell((cell) => cells.push(String(cell.value))));
      return cells.join('\n');
    };
    // - Thủ kho: không có cột giá và không có bất kỳ số tiền nào trong workbook.
    const keeperText = await downloadExcelText(keeper);
    expect(keeperText).not.toMatch(/Đơn giá|Thành tiền|Điểm giá|Điểm tổng hợp|1500000|1600000|75000000|36000000/);

    // - Phòng vật tư: có đủ cột giá, thành tiền, điểm tổng hợp; và nhật ký truy cập ghi XUAT_NHAY_CAM.
    const supplyText = await downloadExcelText(supply);
    expect(supplyText).toMatch(/Đơn giá \(đồng\)/);
    expect(supplyText).toMatch(/1500000/);
    expect(supplyText).toMatch(/Điểm tổng hợp/);

    const logs = (await get(admin, `/nhat-ky-truy-cap?nguoiDungId=${supply.id}&loai=XUAT_NHAY_CAM&soDong=50`)).dong as { duongDan: string; nhom: string; duAnId: string }[];
    expect(logs.some((l) => l.duongDan === `/api/yeu-cau-bao-gia/${rfq.id}/so-sanh/xuat-excel` && l.nhom === 'DON_GIA' && l.duAnId === projectId)).toBe(true);

    // Thử chọn khi MỚI CÓ 2 BÁO GIÁ (thiếu tối thiểu 3) mà KHÔNG ghi lý do → 400!
    const noReasonMin = await post(director, `/yeu-cau-bao-gia/${rfq.id}/chon`, {
      cachChon: 'THEO_DONG',
      dong: [
        { dongYeuCauId: lineCement, baoGiaId: qA.id },
        { dongYeuCauId: lineSteel, baoGiaId: qB.id },
      ],
    }, 400);
    expect(noReasonMin.canhBao.map((w: { ma: string }) => w.ma)).toContain('THIEU_BAO_GIA_TOI_THIEU');

    // Nhập thêm báo giá thứ 3 của NCC C (giá cao hơn cả A và B) → đủ 3 báo giá hợp lệ.
    const qC = await post(supply, `/yeu-cau-bao-gia/${rfq.id}/bao-gia`, {
      nhaCungCapId: supC, thoiGianGiaoNgay: 12, soNgayNo: 10, thueSuatPhanVan: 1000,
      dong: [
        { dongYeuCauId: lineCement, donGia: '1700000', soLuongCungCap: '50' },
        { dongYeuCauId: lineSteel, donGia: '19000', soLuongCungCap: '2000' },
      ],
    });
    expect((await get(supply, `/yeu-cau-bao-gia/${rfq.id}/so-sanh`)).thieuBaoGiaToiThieu).toBe(false);

    // Đủ 3 báo giá nhưng chọn KHÔNG PHẢI GIÁ THẤP NHẤT (chọn qC cho dòng thép) mà không có lý do → 400!
    const noReasonNotLowest = await post(director, `/yeu-cau-bao-gia/${rfq.id}/chon`, {
      cachChon: 'THEO_DONG',
      dong: [
        { dongYeuCauId: lineCement, baoGiaId: qA.id },
        { dongYeuCauId: lineSteel, baoGiaId: qC.id },
      ],
    }, 400);
    expect(noReasonNotLowest.canhBao.map((w: { ma: string }) => w.ma)).toEqual(['KHONG_CHON_GIA_THAP_NHAT']);

    // Thủ kho không có quyền BAO_GIA_CHON → 403.
    await post(keeper, `/yeu-cau-bao-gia/${rfq.id}/chon`, {
      cachChon: 'THEO_DONG',
      dong: [
        { dongYeuCauId: lineCement, baoGiaId: qA.id },
        { dongYeuCauId: lineSteel, baoGiaId: qB.id },
      ],
    }, 403);

    // E.6 số 4: Giám đốc dự án (director) CHỌN theo từng dòng (xi măng → NCC A giá thấp nhất, thép → NCC B giá thấp nhất):
    // Đủ 3 báo giá và đều là giá thấp nhất → không bắt buộc lý do; sinh 2 đơn mua NHÁP cho NCC A và NCC B!
    const awarded = await post(director, `/yeu-cau-bao-gia/${rfq.id}/chon`, {
      cachChon: 'THEO_DONG',
      ngayDonMua: '2026-11-12',
      dong: [
        { dongYeuCauId: lineCement, baoGiaId: qA.id },
        { dongYeuCauId: lineSteel, baoGiaId: qB.id },
      ],
    });
    expect(awarded.canhBao).toEqual([]);
    expect(awarded.donMua).toHaveLength(2);
    expect(awarded.donMua.every((o: { trangThai: string }) => o.trangThai === 'NHAP')).toBe(true);

    const poA = awarded.donMua.find((o: { nhaCungCapId: string }) => o.nhaCungCapId === supA);
    const poB = awarded.donMua.find((o: { nhaCungCapId: string }) => o.nhaCungCapId === supB);
    expect(poA).toMatchObject({ baoGiaId: qA.id, trangThai: 'NHAP', tong: '82500000' }); // 50*1.5M + 10%
    expect(poB).toMatchObject({ baoGiaId: qB.id, trangThai: 'NHAP', tong: '35200000' }); // 2000*16k + 10%

    // Chi tiết đơn mua giữ đầy đủ liên kết baoGiaId, quyetDinhChonId, dong[].baoGiaId, dong[].dongBaoGiaId.
    const poADetail = await get(supply, `/don-mua/${poA.id}`);
    expect(poADetail).toMatchObject({ baoGiaId: qA.id, quyetDinhChonId: awarded.quyetDinhId, trangThai: 'NHAP' });
    expect(poADetail.dong[0]).toMatchObject({ baoGiaId: qA.id, dongDeXuatId: reqCementLine, donGia: '1500000', soLuong: '50.0000' });

    // Tách nhiệm vụ (E.3 & E.6 số 4): phòng vật tư trình đơn mua poA → chính `director` (người chọn báo giá) KHÔNG duyệt được đơn mua đó!
    await post(supply, `/don-mua/${poA.id}/trinh`);
    await post(director, `/don-mua/${poA.id}/duyet`, {}, 403);
    // Giám đốc dự án thứ hai (director2) duyệt được bình thường.
    const approvedPoA = await post(director2, `/don-mua/${poA.id}/duyet`, { ghiChu: 'Duyệt đơn từ báo giá (giả lập)' });
    expect(approvedPoA.trangThai).toBe('DA_DUYET');

    // Không thể chọn lại YCBG đã DA_CHON.
    await post(director, `/yeu-cau-bao-gia/${rfq.id}/chon`, { cachChon: 'CA_YEU_CAU', baoGiaId: qA.id }, 409);
  });

  it('mua chung toàn công ty (projectId = null) cho nhiều dự án và loại báo giá BI_LOAI (có lý do)', async () => {
    // Người chỉ có quyền theo dự án không lập được YCBG mua chung công ty.
    await post(supply, '/yeu-cau-bao-gia', {
      ngay: '2026-11-15', hanNhan: futureDeadline(),
      dong: [{ dongDeXuatId: reqCementLine, soLuong: '10' }, { dongDeXuatId: p2ReqLine, soLuong: '20' }],
      moiNhaCungCap: [{ nhaCungCapId: supA }],
    }, 403);

    // Phòng vật tư toàn công ty lập YCBG mua chung gộp dòng của dự án 1 (10 tấn) và dự án 2 (20 tấn).
    const pooled = await post(supplyCompany, '/yeu-cau-bao-gia', {
      ngay: '2026-11-15', hanNhan: futureDeadline(), noiGiao: 'Giao hai công trường giả lập',
      dong: [
        { dongDeXuatId: reqCementLine, soLuong: '10' },
        { dongDeXuatId: p2ReqLine, soLuong: '20' },
      ],
      moiNhaCungCap: [{ nhaCungCapId: supA }, { nhaCungCapId: supB }],
    });
    expect(pooled).toMatchObject({ projectId: null, muaChungCongTy: true, trangThai: 'NHAP' });
    await post(supplyCompany, `/yeu-cau-bao-gia/${pooled.id}/gui`);
    const [l1, l2] = pooled.dong.map((d: { id: string }) => d.id);

    const qA = await post(supplyCompany, `/yeu-cau-bao-gia/${pooled.id}/bao-gia`, {
      nhaCungCapId: supA, thoiGianGiaoNgay: 6, soNgayNo: 30,
      dong: [
        { dongYeuCauId: l1, donGia: '1480000', soLuongCungCap: '10' },
        { dongYeuCauId: l2, donGia: '1490000', soLuongCungCap: '20' },
      ],
    });
    const qB = await post(supplyCompany, `/yeu-cau-bao-gia/${pooled.id}/bao-gia`, {
      nhaCungCapId: supB, thoiGianGiaoNgay: 4, soNgayNo: 30,
      dong: [
        { dongYeuCauId: l1, donGia: '1200000', soLuongCungCap: '10' },
        { dongYeuCauId: l2, donGia: '1200000', soLuongCungCap: '20' },
      ],
    });

    // Loại báo giá B vì sai quy cách (buộc lý do).
    await post(supplyCompany, `/bao-gia/${qB.id}/loai`, {}, 400);
    const disq = await post(supplyCompany, `/bao-gia/${qB.id}/loai`, { lyDo: 'Không đáp ứng mác PCB40 (giả lập)' });
    expect(disq).toMatchObject({ trangThai: 'BI_LOAI', lyDoLoai: 'Không đáp ứng mác PCB40 (giả lập)' });

    // Không thể chọn báo giá đã bị loại.
    await post(supplyCompany, `/yeu-cau-bao-gia/${pooled.id}/chon`, { cachChon: 'CA_YEU_CAU', baoGiaId: qB.id, lyDo: 'Thử' }, 400);

    // Chọn cả yêu cầu cho NCC A (giá trị 44,6 triệu < 50 triệu → không bị thiếu báo giá tối thiểu) → sinh 2 đơn mua nháp (mỗi dự án 1 đơn).
    const awarded = await post(supplyCompany, `/yeu-cau-bao-gia/${pooled.id}/chon`, {
      cachChon: 'CA_YEU_CAU', baoGiaId: qA.id, ngayDonMua: '2026-11-16',
    });
    expect(awarded.donMua).toHaveLength(2);
    expect(awarded.donMua.map((o: { projectId: string }) => o.projectId).sort()).toEqual([projectId, project2Id].sort());
    expect(awarded.donMua.every((o: { trangThai: string; baoGiaId: string }) => o.trangThai === 'NHAP' && o.baoGiaId === qA.id)).toBe(true);
  });
});
