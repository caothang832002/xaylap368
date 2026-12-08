// TQ-1 (docs/46, mục "Tổng quan lãnh đạo"): API tổng quan — giá trị hợp đồng phần 368, đã nghiệm thu, đã xuất hóa đơn, đã thu, công nợ
// quá hạn, tạm ứng chưa thu hồi, bảo lãnh sắp hết hạn, vượt định mức, nhật ký chưa xác nhận; theo dự án và toàn công ty.
// Kiểm: số khớp với danh sách gốc của từng phân hệ; liên danh chỉ tính phần của 368 (CON-02); số cần quyền riêng trả null chứ không
// trả 0 (chỉ huy trưởng không thấy công nợ — docs/44 mục 4; không có quyền xem đơn giá giao thầu thì không thấy số thầu phụ);
// mỗi người chỉ thấy dự án của mình.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AWAITING_DECISION_STATUSES } from '../../app/server/src/changes/changes-calc.js';
import { outstandingAdvance, overviewTotals, type OverviewRow, changeOverview } from '../../app/server/src/overview/overview-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const TR = 1_000_000n;
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const AT = '2026-12-15';

describe('TQ-1: hàm thuần', () => {
  const row = (change: Partial<OverviewRow>): OverviewRow => ({
    giaTriHopDong368: 0n, daNghiemThu368: 0n, daXuatHoaDon368: 0n, daThu368: 0n, conPhaiThu368: 0n, phaiThuQuaHan368: 0n, conPhaiTra: 0n, phaiTraQuaHan: 0n, tamUngNhanChuaThuHoi368: 0n, tamUngGiaoChuaThuHoi: 0n,
    baoLanhSapHetHan: 0, baoLanhQuaHan: 0, nhatKyChoXacNhan: 0, nhatKyQuaHanXacNhan: 0, vuotDinhMucCanhBao: 0, vuotDinhMucCanDuyet: 0,
    phatSinhChoChapThuan: 0n, soPhatSinhChoChapThuan: 0, giaHanChoChapThuan: 0, soNgayGiaHanChoChapThuan: 0, mocQuaHan: 0, ...change,
  });

  it('M11-7 (docs/47 mục 10; TC-PL-018): phát sinh, gia hạn chờ chấp thuận chỉ đếm và cộng số ĐỀ NGHỊ đã lưu của thay đổi đã trình; mốc quá hạn là mốc chưa đạt có số ngày chậm; cộng toàn công ty bằng số nguyên', () => {
    const big = 9_007_199_254_740_993n;
    const result = changeOverview(
      [{ kind: 'PHAT_SINH', proposedAmount: big, proposedDays: 0 }, { kind: 'PHAT_SINH', proposedAmount: -3n, proposedDays: 0 }, { kind: 'GIA_HAN', proposedAmount: 0n, proposedDays: 20 }, { kind: 'GIA_HAN', proposedAmount: 0n, proposedDays: -5 }, { kind: 'DIEU_CHINH_GIA', proposedAmount: 77n, proposedDays: 0 }],
      [{ daDat: false, soNgayCham: 12 }, { daDat: true, soNgayCham: 4 }, { daDat: false, soNgayCham: 0 }],
    );
    // Điều chỉnh giá không vào ô phát sinh; mốc đã đạt (dù đạt chậm) và mốc chưa đến hạn không tính là quá hạn.
    expect(result).toEqual({ phatSinhChoChapThuan: big - 3n, soPhatSinhChoChapThuan: 2, giaHanChoChapThuan: 2, soNgayGiaHanChoChapThuan: 15, mocQuaHan: 1 });
    expect(changeOverview([], [])).toEqual({ phatSinhChoChapThuan: 0n, soPhatSinhChoChapThuan: 0, giaHanChoChapThuan: 0, soNgayGiaHanChoChapThuan: 0, mocQuaHan: 0 });
    expect([...AWAITING_DECISION_STATUSES]).toEqual(['CHO_DUYET', 'DA_DUYET', 'DA_GUI']); // nháp và thay đổi đã có quyết định không phải "chờ chấp thuận"
    expect(overviewTotals([row(result), row({ phatSinhChoChapThuan: 5n, mocQuaHan: 2, giaHanChoChapThuan: 1 })])).toMatchObject({ phatSinhChoChapThuan: big + 2n, soPhatSinhChoChapThuan: 2, giaHanChoChapThuan: 3, mocQuaHan: 3 });
  });

  it('tổng toàn công ty: cộng số nguyên đồng; số bị che (null) không coi là 0 mà được đếm là dự án không cộng được', () => {
    const big = 9_007_199_254_740_993n; // lớn hơn số nguyên an toàn của số thực: cộng không được mất chữ số
    const total = overviewTotals([
      row({ giaTriHopDong368: big, daNghiemThu368: 200n * TR, phaiThuQuaHan368: 50n * TR, baoLanhSapHetHan: 1, vuotDinhMucCanDuyet: 2 }),
      row({ giaTriHopDong368: 2n, daNghiemThu368: null, phaiThuQuaHan368: null, tamUngGiaoChuaThuHoi: null, nhatKyChoXacNhan: 3, vuotDinhMucCanhBao: null, vuotDinhMucCanDuyet: null }),
      row({ daNghiemThu368: null, phaiThuQuaHan368: 1n, baoLanhSapHetHan: 2 }),
    ]);
    expect(total).toMatchObject({ giaTriHopDong368: big + 2n, daNghiemThu368: 200n * TR, phaiThuQuaHan368: 50n * TR + 1n, tamUngGiaoChuaThuHoi: 0n, baoLanhSapHetHan: 3, nhatKyChoXacNhan: 3, vuotDinhMucCanhBao: 0, vuotDinhMucCanDuyet: 2 });
    expect(total.soDuAnKhongCong).toEqual({ daNghiemThu368: 2, phaiThuQuaHan368: 1, tamUngGiaoChuaThuHoi: 1, vuotDinhMucCanhBao: 1, vuotDinhMucCanDuyet: 1 });
    expect(overviewTotals([])).toMatchObject({ giaTriHopDong368: 0n, baoLanhQuaHan: 0, soDuAnKhongCong: {} });
  });

  it('tạm ứng chưa thu hồi: chỉ tính lần cấp đã duyệt, trừ phần đã thu hồi; không âm', () => {
    const advance = { disbursements: [{ amount: 100n * TR, status: 'DA_DUYET' }, { amount: 50n * TR, status: 'CHO_DUYET' }, { amount: 7n, status: 'TU_CHOI' }], recoveries: [{ amount: 30n * TR }, { amount: 1n }] };
    expect(outstandingAdvance(advance)).toBe(70n * TR - 1n);
    expect(outstandingAdvance({ disbursements: [], recoveries: [] })).toBe(0n);
    expect(outstandingAdvance({ disbursements: [{ amount: 5n, status: 'DA_DUYET' }], recoveries: [{ amount: 9n }] })).toBe(0n);
  });
});

describe.skipIf(!hasDatabase)('TQ-1: API tổng quan (PostgreSQL)', () => {
  let t: TestApp;
  let p1: string;
  let p2: string;
  let p3: string;
  let editor: TestUser;
  let director: TestUser;
  let twoProjects: TestUser;
  let accountant: TestUser;
  let legal: TestUser;
  let engineer: TestUser;
  let chief: TestUser;
  let outsider: TestUser;
  let counter = 0;

  interface Row {
    duAnId: string; ma: string; ten: string; coLienDanh: boolean; soHopDongGiaoThauBiChe: number;
    giaTriHopDong368: string; daNghiemThu368: string | null; daXuatHoaDon368: string | null; daThu368: string | null; conPhaiThu368: string | null; phaiThuQuaHan368: string | null; conPhaiTra: string | null; phaiTraQuaHan: string | null;
    tamUngNhanChuaThuHoi368: string; tamUngGiaoChuaThuHoi: string | null; baoLanhSapHetHan: number; baoLanhQuaHan: number; nhatKyChoXacNhan: number; nhatKyQuaHanXacNhan: number; vuotDinhMucCanhBao: number | null; vuotDinhMucCanDuyet: number | null;
  }
  interface Overview { ngay: string; duAn: Row[]; tong: Omit<Row, 'duAnId' | 'ma' | 'ten' | 'coLienDanh' | 'soHopDongGiaoThauBiChe'> & { soDuAnKhongCong: Record<string, number> }; ghiChu: string[] }
  const overview = async (user: TestUser) => (await api(t.app, user).get(`/tong-quan?ngay=${AT}`).expect(200)).body as Overview;
  const rowOf = (o: Overview, projectId: string) => o.duAn.find((r) => r.duAnId === projectId)!;

  const P1_FULL = {
    giaTriHopDong368: '1400000000', daNghiemThu368: '320000000', daXuatHoaDon368: '200000000', daThu368: '150000000', conPhaiThu368: '150000000', phaiThuQuaHan368: '150000000', conPhaiTra: '108000000', phaiTraQuaHan: '108000000',
    tamUngNhanChuaThuHoi368: '90000000', tamUngGiaoChuaThuHoi: '20000000', baoLanhSapHetHan: 1, baoLanhQuaHan: 1, nhatKyChoXacNhan: 2, nhatKyQuaHanXacNhan: 1, vuotDinhMucCanhBao: 1, vuotDinhMucCanDuyet: 1,
  };

  beforeAll(async () => {
    t = await createTestApp();
    p1 = await createProject(t.prisma, 'Dự án cầu giả lập (tổng quan)');
    p2 = await createProject(t.prisma, 'Dự án đường giả lập (tổng quan)');
    p3 = await createProject(t.prisma, 'Dự án khác giả lập (tổng quan)');
    await t.prisma.project.update({ where: { id: p1 }, data: { fundingSource: 'DAU_TU_CONG' } });
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: p1 }, { role: 'PHONG_HOP_DONG', projectId: p2 }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: p1 }]);
    twoProjects = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: p1 }, { role: 'GIAM_DOC_DU_AN', projectId: p2 }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: p1 }]);
    legal = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId: p1 }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: p1 }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: p1 }]);
    outsider = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: p3 }]);
    const investorId = (await createPartner(t.prisma, 'Chủ đầu tư giả lập (tổng quan)', ['CHU_DAU_TU'])).id;
    const selfId = (await createPartner(t.prisma, 'Xây lắp 368 (giả lập, tổng quan)', ['THANH_VIEN_LIEN_DANH'], true)).id;
    const leadId = (await createPartner(t.prisma, 'Công ty đứng đầu liên danh giả lập (tổng quan)', ['THANH_VIEN_LIEN_DANH'])).id;
    const subPartnerId = (await createPartner(t.prisma, 'Thầu phụ giả lập (tổng quan)', ['THAU_PHU'])).id;
    const bankId = (await createPartner(t.prisma, 'Ngân hàng giả lập (tổng quan)', ['NGAN_HANG'])).id;
    await api(t.app, chief).put(`/du-an/${p1}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } }).expect(200);

    const addLine = async (versionId: string, phanId: string, noiDung: string, khoiLuong: string) =>
      (await api(t.app, editor).post(`/phien-ban/${versionId}/boq`, { phanId, noiDung, donVi: 'm3', khoiLuong, donGia: '2000000' }).expect(201)).body.lineKey as string;
    const newContract = (projectId: string, so: string, giaTri: string) =>
      createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so, ngayKy: '2026-08-01', benGiaoId: investorId, benNhanId: selfId, giaTri, thueGtgtPhanVan: 1000, phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }] });
    const confirmRegime = async (hopDongId: string) => {
      await api(t.app, director).put(`/hop-dong/${hopDongId}/quy-dinh-ap-dung`, { quyDinhChon: 'QUY_DINH_TU_MOC_CHUYEN_TIEP', canCu: 'Biên bản thống nhất giả lập về quy định áp dụng' }).expect(200);
      await api(t.app, legal).post(`/hop-dong/${hopDongId}/quy-dinh-ap-dung/xac-nhan`).expect(201);
    };
    const accept = async (hopDongId: string, ngay: string, dong: { dongBoqKey: string; khoiLuong: string }[]) => {
      const record = (await api(t.app, engineer).post(`/du-an/${p1}/nghiem-thu/bien-ban`, { hopDongId, loai: 'CONG_VIEC', so: `BB-TQ-${++counter}`, ngay, viTri: 'Trụ T5', ketLuan: 'DAT', tonTai: null, dong }).expect(201)).body;
      await api(t.app, engineer).post(`/nghiem-thu/bien-ban/${record.id}/trinh-ky`).expect(201);
      expect((await api(t.app, chief).post(`/nghiem-thu/bien-ban/${record.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' }).expect(201)).body.status).toBe('DA_KY');
    };
    const sendPeriod = async (hopDongId: string, ngayGui: string) => {
      const id = (await api(t.app, editor).post(`/hop-dong/${hopDongId}/thanh-toan/ky`, { tuNgay: '2026-09-01', denNgay: '2026-09-30' }).expect(201)).body.id as string;
      await api(t.app, editor).post(`/thanh-toan/ky/${id}/trinh-duyet`).expect(201);
      await api(t.app, director).post(`/thanh-toan/ky/${id}/duyet`, { dongY: true }).expect(201);
      expect((await api(t.app, editor).post(`/thanh-toan/ky/${id}/gui`, { ngayGui }).expect(201)).body.status).toBe('DA_GUI');
      return id;
    };
    const advance = async (projectId: string, contractId: string, disbursed: [bigint, 'DA_DUYET' | 'CHO_DUYET'][], recovered: bigint[]) => {
      const a = await t.prisma.advance.create({ data: { projectId, contractId, agreedAmount: 200n * TR, recoveryMethod: 'NHAP_TAY' } });
      for (const [amount, status] of disbursed) await t.prisma.advanceDisbursement.create({ data: { projectId, advanceId: a.id, date: day('2026-08-10'), amount, document: 'UNC giả lập', status, createdById: accountant.id } });
      for (const amount of recovered) await t.prisma.advanceRecovery.create({ data: { projectId, advanceId: a.id, date: day('2026-10-01'), amount } });
    };

    // ---- Dự án 1.
    // c1: 368 tự làm, 1 tỷ. Nghiệm thu 100 m3 = 200 triệu; kỳ 1 gửi 01/10 (hạn 31/10); hóa đơn 200 triệu gắn kỳ; đã thu 150 triệu.
    const c1 = await newContract(p1, 'HĐ-TQ-01', '1000000000');
    const line = await addLine(c1.versions[0].id, c1.parts[0].id, 'Bê tông thân trụ (giả lập)', '500');
    await activateViaApi(t.app, editor, director, c1.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    await confirmRegime(c1.id);
    await accept(c1.id, '2026-09-20', [{ dongBoqKey: line, khoiLuong: '100' }]);
    const period1 = await sendPeriod(c1.id, '2026-10-01');
    await api(t.app, accountant).post(`/hop-dong/${c1.id}/hoa-don`, { so: '0000101', kyHieu: '1C26TGL', ngay: '2026-10-02', giaTriTruocThue: '181818182', thueSuatPhanVan: 1000, kyThanhToanId: period1 }).expect(201);
    await api(t.app, accountant).post(`/hop-dong/${c1.id}/thu-chi`, { ngay: '2026-10-20', soTien: '150000000', chungTu: 'BC giả lập TQ-01', phanBo: [{ kyThanhToanId: period1, soTien: '150000000' }] }).expect(201);
    await advance(p1, c1.id, [[100n * TR, 'DA_DUYET'], [50n * TR, 'CHO_DUYET']], [30n * TR]);

    // cJv: liên danh 1 tỷ — thành viên đứng đầu 600 triệu, 368 400 triệu. Nghiệm thu 300 triệu (đứng đầu 200, 368 100); kỳ gửi 05/10, chưa thu.
    const cj = await newContract(p1, 'HĐ-TQ-LD', '1000000000');
    const l1 = await addLine(cj.versions[0].id, cj.parts[0].id, 'Kết cấu nhịp (giả lập) — thành viên đứng đầu làm', '300');
    const l2 = await addLine(cj.versions[0].id, cj.parts[0].id, 'Mố trụ (giả lập) — 368 làm', '200');
    const leadMember = (await api(t.app, editor).post(`/hop-dong/${cj.id}/lien-danh/thanh-vien`, { doiTacId: leadId, vaiTro: 'DUNG_DAU', giaTri: '600000000' }).expect(201)).body.id;
    const selfMember = (await api(t.app, editor).post(`/hop-dong/${cj.id}/lien-danh/thanh-vien`, { doiTacId: selfId, vaiTro: 'THANH_VIEN', giaTri: '400000000' }).expect(201)).body.id;
    await api(t.app, editor).put(`/phien-ban/${cj.versions[0].id}/lien-danh/pham-vi`, { thanhVienId: leadMember, dongBoq: [l1] }).expect(200);
    await api(t.app, editor).put(`/phien-ban/${cj.versions[0].id}/lien-danh/pham-vi`, { thanhVienId: selfMember, dongBoq: [l2] }).expect(200);
    await activateViaApi(t.app, editor, director, cj.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    await confirmRegime(cj.id);
    await accept(cj.id, '2026-09-25', [{ dongBoqKey: l1, khoiLuong: '100' }, { dongBoqKey: l2, khoiLuong: '50' }]);
    await sendPeriod(cj.id, '2026-10-05');
    await advance(p1, cj.id, [[50n * TR, 'DA_DUYET']], []);

    // Hợp đồng giao thầu: hóa đơn mua vào 108 triệu chưa trả (hạn 09/11), đã ứng cho thầu phụ 20 triệu.
    const sub = await createContractViaApi(t.app, editor, p1, { chieu: 'GIAO_THAU', so: 'HĐTP-TQ-01', ngayKy: '2026-08-15', benGiaoId: selfId, benNhanId: subPartnerId, giaTri: '210000000', hopDongChaId: c1.id, phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }] });
    await api(t.app, accountant).post(`/hop-dong/${sub.id}/hoa-don`, { so: '0000456', kyHieu: '1C26TTP', ngay: '2026-10-10', giaTriTruocThue: '100000000', thueSuatPhanVan: 800 }).expect(201);
    await advance(p1, sub.id, [[20n * TR, 'DA_DUYET']], []);

    // Bảo lãnh: một cái còn 2 ngày, một cái đã quá hạn, một cái còn xa, một cái đã thu hồi.
    const guarantee = (expiry: string, status: 'HIEU_LUC' | 'DA_THU_HOI' = 'HIEU_LUC') =>
      t.prisma.guarantee.create({ data: { projectId: p1, type: 'THUC_HIEN_HD', bankId, letterNumber: uniq('BL-TQ'), beneficiaryId: investorId, amount: 100n * TR, issueDate: day('2026-08-01'), expiryDate: day(expiry), status } });
    await guarantee('2026-12-17');
    await guarantee('2026-12-01');
    await guarantee('2028-12-31');
    await guarantee('2026-12-16', 'DA_THU_HOI');

    // Nhật ký: hai bản chờ xác nhận (một bản gửi từ lâu, một bản vừa gửi), một bản đã xác nhận.
    const diary = (date: string, status: 'CHO_XAC_NHAN' | 'DA_XAC_NHAN', submittedAt: string) =>
      t.prisma.siteDiary.create({ data: { projectId: p1, date: day(date), shift: 'CA_NGAY', authorId: engineer.id, status, syncKey: uniq('nk-tq'), submittedAt: new Date(submittedAt) } });
    await diary('2026-06-01', 'CHO_XAC_NHAN', '2026-06-01T10:00:00.000Z');
    await diary('2026-12-14', 'CHO_XAC_NHAN', '2026-12-14T23:00:00.000Z');
    await diary('2026-12-10', 'DA_XAC_NHAN', '2026-12-10T10:00:00.000Z');

    // Vượt định mức (so với khối lượng hợp đồng 500 m3): vật tư A định mức 0,4 → 200, đã xuất 206 (103%: cảnh báo);
    // vật tư B định mức 0,1 → 50, đã xuất 60 (120%: cần duyệt); vật tư C trong định mức.
    await t.prisma.stockNormSetting.create({ data: { projectId: p1, basis: 'KHOI_LUONG_HOP_DONG' } });
    const warehouse = await t.prisma.warehouse.create({ data: { projectId: p1, code: uniq('KCT'), name: 'Kho công trình giả lập (tổng quan)', kind: 'CONG_TRINH' } });
    const voucher = await t.prisma.stockVoucher.create({ data: { projectId: p1, warehouseId: warehouse.id, kind: 'PHIEU_XUAT', seq: 1, number: uniq('PX-TQ'), status: 'DA_GHI_SO', date: day('2026-11-01') } });
    for (const [rate, issued] of [['0.4', '206'], ['0.1', '60'], ['1', '100']] as const) {
      const material = await t.prisma.material.create({ data: { code: uniq('VT-TQ'), name: 'Vật tư giả lập (tổng quan)', unit: 'tấn' } });
      await t.prisma.materialNorm.create({ data: { projectId: p1, contractId: c1.id, versionId: c1.versions[0].id, lineKey: line, materialId: material.id, rate } });
      await t.prisma.stockVoucherLine.create({ data: { projectId: p1, voucherId: voucher.id, materialId: material.id, quantity: issued, boqLineKey: line } });
    }

    // ---- Dự án 2: một hợp đồng 500 triệu 368 tự làm, chưa có gì khác.
    await newContract(p2, 'HĐ-TQ-02', '500000000');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('giám đốc dự án: đủ các số của dự án; liên danh chỉ tính phần 368; số khớp với danh sách gốc của từng phân hệ', async () => {
    const o = await overview(director);
    expect(o.ngay).toBe(`${AT}T00:00:00.000Z`);
    expect(o.duAn.map((r) => r.duAnId)).toEqual([p1]);
    const row = rowOf(o, p1);
    // Giá trị: 1 tỷ + 400 triệu của 368 trong liên danh (không phải 2 tỷ). Đã nghiệm thu: 200 triệu + 40% của 300 triệu.
    // Còn phải thu: 50 triệu + 1/3 của 300 triệu (theo phần việc của kỳ, như báo cáo công nợ). Tạm ứng nhận: 70 triệu + 40% của 50 triệu.
    expect(row).toMatchObject({ ...P1_FULL, coLienDanh: true, soHopDongGiaoThauBiChe: 0 });
    expect(o.tong).toMatchObject({ ...P1_FULL, soDuAnKhongCong: {} });
    expect(o.ghiChu.join(' ')).toMatch(/chỉ tính phần việc của 368/);

    // Bấm vào số nào ra danh sách gốc số đó: các số phải bằng số của chính danh sách gốc.
    expect((await api(t.app, director).get(`/du-an/${p1}/bao-cao/gia-tri`).expect(200)).body.tongGiaTri368).toBe(row.giaTriHopDong368);
    const debt = (await api(t.app, director).get(`/du-an/${p1}/cong-no?ngay=${AT}`).expect(200)).body;
    expect([debt.phaiThu.conLai368, debt.phaiThu.quaHan368, debt.phaiTra.conLai368, debt.phaiTra.quaHan368]).toEqual([row.conPhaiThu368, row.phaiThuQuaHan368, row.conPhaiTra, row.phaiTraQuaHan]);
    const contracts = (await api(t.app, director).get(`/du-an/${p1}/hop-dong`).expect(200)).body as { id: string; number: string }[];
    const own = contracts.find((c) => c.number === 'HĐ-TQ-01')!;
    const summary = (await api(t.app, director).get(`/hop-dong/${own.id}/dong-tien/tong-hop`).expect(200)).body;
    expect([summary.daNghiemThu, summary.hoaDon.tong, summary.thuChi.tong]).toEqual(['200000000', row.daXuatHoaDon368, row.daThu368]);
    const norms = (await api(t.app, director).get(`/hop-dong/${own.id}/dinh-muc/doi-chieu?ngay=${AT}`).expect(200)).body.dong as { mucVuot: number }[];
    expect([norms.filter((n) => n.mucVuot === 1).length, norms.filter((n) => n.mucVuot === 2).length]).toEqual([row.vuotDinhMucCanhBao, row.vuotDinhMucCanDuyet]);
  });

  it('số thay đổi theo ngày xét: trước hạn thanh toán thì chưa có nợ quá hạn; bảo lãnh, nhật ký tính theo ngày đó', async () => {
    const early = rowOf((await api(t.app, director).get('/tong-quan?ngay=2026-10-25').expect(200)).body as Overview, p1);
    expect(early).toMatchObject({ conPhaiThu368: '150000000', phaiThuQuaHan368: '0', conPhaiTra: '108000000', phaiTraQuaHan: '0', baoLanhQuaHan: 0, nhatKyQuaHanXacNhan: 1 });
    await api(t.app, director).get('/tong-quan?ngay=hom-nay').expect(400);
  });

  it('toàn công ty: tổng bằng tổng các dự án người xem được thấy; dự án chưa có gì vẫn có dòng với số 0', async () => {
    const o = await overview(twoProjects);
    expect(o.duAn.map((r) => r.duAnId).sort()).toEqual([p1, p2].sort());
    expect(rowOf(o, p2)).toMatchObject({ giaTriHopDong368: '500000000', daNghiemThu368: '0', phaiThuQuaHan368: '0', tamUngGiaoChuaThuHoi: '0', baoLanhSapHetHan: 0, vuotDinhMucCanDuyet: 0, coLienDanh: false });
    expect(o.tong).toMatchObject({ ...P1_FULL, giaTriHopDong368: '1900000000', soDuAnKhongCong: {} });
    // Kế toán của dự án 1 thấy cùng số tiền của dự án 1 như giám đốc dự án.
    expect(rowOf(await overview(accountant), p1)).toMatchObject(P1_FULL);
  });

  it('chỉ huy trưởng không thấy công nợ và số thầu phụ: trả null (không phải 0), tổng ghi rõ dự án không cộng được; vẫn thấy việc hiện trường', async () => {
    const o = await overview(chief);
    const row = rowOf(o, p1);
    expect(row).toMatchObject({
      giaTriHopDong368: '1400000000', daNghiemThu368: null, daXuatHoaDon368: null, daThu368: null, conPhaiThu368: null, phaiThuQuaHan368: null, conPhaiTra: null, phaiTraQuaHan: null,
      tamUngNhanChuaThuHoi368: '90000000', tamUngGiaoChuaThuHoi: null, soHopDongGiaoThauBiChe: 1, baoLanhSapHetHan: 1, baoLanhQuaHan: 1, nhatKyChoXacNhan: 2, nhatKyQuaHanXacNhan: 1, vuotDinhMucCanhBao: 1, vuotDinhMucCanDuyet: 1,
    });
    expect(o.tong).toMatchObject({ daNghiemThu368: '0', phaiThuQuaHan368: '0', tamUngGiaoChuaThuHoi: '0' });
    expect(o.tong.soDuAnKhongCong).toEqual({ daNghiemThu368: 1, daXuatHoaDon368: 1, daThu368: 1, conPhaiThu368: 1, phaiThuQuaHan368: 1, conPhaiTra: 1, phaiTraQuaHan: 1, tamUngGiaoChuaThuHoi: 1 });
    // Không có số tiền thầu phụ nào lọt ra: 108 triệu (hóa đơn thầu phụ), 20 triệu (tạm ứng thầu phụ).
    expect(JSON.stringify(o)).not.toMatch(/108000000|"20000000"/);

    // Pháp chế không có quyền xem kho và dòng tiền: vượt định mức cũng là null.
    const legalRow = rowOf(await overview(legal), p1);
    expect(legalRow).toMatchObject({ daThu368: null, vuotDinhMucCanhBao: null, vuotDinhMucCanDuyet: null, nhatKyChoXacNhan: 2 });
    // Được cấp riêng quyền xem đơn giá giao thầu thì thấy tạm ứng cho thầu phụ, nhưng công nợ vẫn cần quyền xem dòng tiền.
    const granted = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: p1 }], [{ projectId: p1, permission: 'XEM_DON_GIA_GIAO_THAU' }]);
    expect(rowOf(await overview(granted), p1)).toMatchObject({ tamUngGiaoChuaThuHoi: '20000000', soHopDongGiaoThauBiChe: 0, conPhaiTra: null, phaiTraQuaHan: null });
  });

  it('GD-14 (docs/60 mục 15.8): xếp hạng tỉnh do máy chủ cộng đúng giá trị hợp đồng 368 của các dự án người xem được thấy', async () => {
    await t.prisma.project.update({ where: { id: p1 }, data: { location: 'Khu vực Quỳnh Lưu, tỉnh Nghệ An, lý trình Km1 – Km2' } });
    await t.prisma.project.update({ where: { id: p2 }, data: { location: null } });
    await t.prisma.project.update({ where: { id: p3 }, data: { location: 'Quận Giả, thành phố Hà Nội' } });
    try {
      const o = (await api(t.app, twoProjects).get(`/tong-quan?ngay=${AT}`).expect(200)).body as Overview & { theoTinh: { dong: { tinh: string | null; soDuAn: number; giaTriHopDong368: string; tyTrongPhanVan: number | null; duAnIds: string[] }[]; tongGiaTriHopDong368: string; soDuAnChuaRoTinh: number } };
      // GD-15: mỗi tỉnh thêm số dự án theo màu đèn và màu xấu nhất (kiểm kỹ ở project-health-gd15.test.ts).
      const LIGHTS = { demDen: expect.any(Object), denXauNhat: expect.any(String) };
      expect(o.theoTinh).toEqual({
        dong: [
          // GD-14b: tên đọc từ Địa điểm khớp danh mục tỉnh thì có mã tỉnh và vùng bản đồ.
          { tinh: 'Nghệ An', maTinh: 'NGHE_AN', maBanDo: 'NGHE_AN', soDuAn: 1, giaTriHopDong368: '1400000000', tyTrongPhanVan: 7368, duAnIds: [p1], ...LIGHTS },
          { tinh: null, maTinh: null, maBanDo: null, soDuAn: 1, giaTriHopDong368: '500000000', tyTrongPhanVan: 2631, duAnIds: [p2], ...LIGHTS },
        ],
        tongGiaTriHopDong368: o.tong.giaTriHopDong368,
        soDuAnChuaRoTinh: 1,
        soDuAnDocTuDiaDiem: 1,
      });
      // GD-14b: trường tỉnh của dự án được ưu tiên hơn ô Địa điểm.
      await t.prisma.project.update({ where: { id: p2 }, data: { provinceCode: 'HA_TINH' } });
      const o2 = (await api(t.app, twoProjects).get(`/tong-quan?ngay=${AT}`).expect(200)).body as { theoTinh: { dong: { tinh: string | null; maBanDo: string | null; duAnIds: string[] }[]; soDuAnDocTuDiaDiem: number } };
      expect(o2.theoTinh.dong.map((r) => [r.tinh, r.maBanDo, r.duAnIds])).toEqual([['Nghệ An', 'NGHE_AN', [p1]], ['Hà Tĩnh', 'HA_TINH', [p2]]]);
      expect(o2.theoTinh.soDuAnDocTuDiaDiem).toBe(1);
      // Người ngoài dự án 1, 2 không thấy tỉnh, giá trị của các dự án đó.
      const outside = (await api(t.app, outsider).get(`/tong-quan?ngay=${AT}`).expect(200)).body as { theoTinh: { dong: { tinh: string | null; duAnIds: string[] }[] } };
      expect(outside.theoTinh.dong).toEqual([expect.objectContaining({ tinh: 'Hà Nội', duAnIds: [p3] })]);
    } finally {
      await t.prisma.project.updateMany({ where: { id: { in: [p1, p2, p3] } }, data: { location: null, provinceCode: null } });
    }
  });

  it('mỗi người chỉ thấy dự án của mình; chưa đăng nhập thì bị từ chối', async () => {
    const o = await overview(outsider);
    expect(o.duAn.map((r) => r.duAnId)).toEqual([p3]);
    expect(o.tong).toMatchObject({ giaTriHopDong368: '0', daNghiemThu368: '0', baoLanhSapHetHan: 0, nhatKyChoXacNhan: 0 });
    expect(JSON.stringify(o)).not.toMatch(/1400000000|HĐ-TQ|Dự án cầu giả lập/);
    await api(t.app).get('/tong-quan').expect(401);
  });
});
