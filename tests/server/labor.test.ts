// M13-1 (docs/49 mục 3.1, 3.4 cấu hình, 4.11, 5, 10): danh mục nhân công — tổ đội, công nhân (không lưu căn cước, tài khoản, điện thoại),
// đơn giá công nội bộ có hiệu lực và che theo DON_GIA_NOI_BO_XEM (phần che của bài kiểm thử bắt buộc 12), hai vai trò mới, cấu hình
// chamCong, phiếu xuất kho cho tổ đội trỏ về danh mục (crewId). PL-17: công nhân chỉ có dữ liệu tối thiểu.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { DEFAULT_LABOR_CONFIG, defaultCostMode, laborConfigOf, laborRateAt, type RateRow } from '../../app/server/src/labor/labor-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
type RateSpec = { trade?: string; grade?: number; workerId?: string; effectiveFrom: string; amount: number };
const rate = (id: string, p: RateSpec): RateRow => ({ id, trade: p.trade ?? null, grade: p.grade ?? null, workerId: p.workerId ?? null, effectiveFrom: d(p.effectiveFrom), amount: BigInt(p.amount) });

describe('M13-1: hàm thuần — đơn giá công hiệu lực, cấu hình, vai trò', () => {
  it('đơn giá công tại ngày: riêng công nhân → nghề × bậc → nghề; lấy dòng hiệu lực mới nhất không sau ngày tra; không có thì null', () => {
    const rates = [
      rate('nghe', { trade: 'Thợ sắt', effectiveFrom: '2026-01-01', amount: 300_000 }),
      rate('nghe-moi', { trade: 'Thợ sắt', effectiveFrom: '2026-07-01', amount: 320_000 }),
      rate('bac3', { trade: 'Thợ sắt', grade: 3, effectiveFrom: '2026-03-01', amount: 350_000 }),
      rate('rieng', { workerId: 'w1', effectiveFrom: '2026-10-01', amount: 400_000 }),
    ];
    const w1 = { id: 'w1', trade: 'Thợ sắt', grade: 3 };
    expect(laborRateAt(rates, w1, d('2026-02-01'))).toMatchObject({ source: 'NGHE', rate: { id: 'nghe' } }); // bậc 3 chưa hiệu lực
    expect(laborRateAt(rates, w1, d('2026-03-01'))).toMatchObject({ source: 'NGHE_BAC', rate: { id: 'bac3' } });
    expect(laborRateAt(rates, w1, d('2026-10-01'))).toMatchObject({ source: 'RIENG_CONG_NHAN', rate: { amount: 400_000n } });
    expect(laborRateAt(rates, { id: 'w2', trade: 'Thợ sắt', grade: 2 }, d('2026-08-01'))).toMatchObject({ source: 'NGHE', rate: { id: 'nghe-moi' } });
    expect(laborRateAt(rates, { id: 'w3', trade: 'Thợ sắt', grade: null }, d('2025-12-31'))).toBeNull();
    expect(laborRateAt(rates, { id: 'w4', trade: 'Thợ nề', grade: 3 }, d('2026-12-01'))).toBeNull(); // không đoán từ nghề khác
  });

  it('cấu hình chamCong: thiếu trường lấy mặc định (8 giờ một công, hệ số làm thêm 1,0), hỏng thì dùng mặc định; giờ ghi bằng phút', () => {
    expect(laborConfigOf(null)).toEqual(DEFAULT_LABOR_CONFIG);
    expect(DEFAULT_LABOR_CONFIG).toMatchObject({ phutMotCong: 480, buocPhut: 15, heSoLamThemPhanVan: 10_000, soNgayNhacChuaDuyet: 2 });
    expect(laborConfigOf({ phutMotCong: 420 })).toMatchObject({ phutMotCong: 420, danhMucNghe: DEFAULT_LABOR_CONFIG.danhMucNghe });
    expect(laborConfigOf({ phutMotCong: 'tám giờ' })).toEqual(DEFAULT_LABOR_CONFIG);
    expect([defaultCostMode('CUA_368'), defaultCostMode('THAU_PHU'), defaultCostMode('KHOAN')]).toEqual(['THEO_CONG', 'KHONG_GHI', 'KHONG_GHI']);
  });

  it('hai vai trò mới: đội trưởng chỉ lập chấm công, báo hỏng máy; phòng thiết bị quản lý máy, điều phối; chỉ huy trưởng và đội trưởng không xem đơn giá nội bộ', () => {
    expect([...ROLE_PERMISSIONS.DOI_TRUONG].sort()).toEqual(['AN_TOAN_XEM', 'BAN_GIAO_DO_DANG_XAC_NHAN', 'CHAM_CONG_LAP', 'CHAT_LUONG_XEM', 'CHUYEN_XE_GHI', 'CONG_CU_XEM', 'CUOC_HOP_LAP', 'DU_AN_XEM', 'GIAO_VIEC', 'HOAN_UNG_LAP', 'HOP_AN_TOAN_LAP', 'HO_SO_DU_AN_SUA', 'KHO_HO_SO_XEM', 'LIEN_LAC_DUNG', 'LIEN_LAC_GOI', 'LIEN_LAC_NHOM_TAO', 'MAY_BAO_HONG', 'PHAN_TICH_RUI_RO_LAP', 'SU_CO_BAO']); // SX-3: ghi nhận xác nhận biên bản bàn giao dở dang. M32-15b: lập đề nghị hoàn ứng của đội. M28-1: xem kho hồ sơ công ty. M23-1: xem an toàn tổ mình, báo sự cố, lập họp đầu ca, phân tích rủi ro. M16-1: thêm ghi chuyến xe. M20-1: giao việc. M27-1: tải hồ sơ dự án. M31-10: xem công cụ của tổ mình. M29-1: nhắn tin. M30-8: lập cuộc họp. M31-1: xem chất lượng.
    expect(ROLE_PERMISSIONS.PHONG_THIET_BI).toEqual(expect.arrayContaining(['MAY_SUA', 'MAY_SUA_CHUA_XU_LY', 'DIEU_PHOI_SUA']));
    for (const role of ['DOI_TRUONG', 'CHI_HUY_TRUONG', 'KY_THUAT_HIEN_TRUONG', 'PHONG_THIET_BI'] as const) expect(ROLE_PERMISSIONS[role]).not.toContain('DON_GIA_NOI_BO_XEM');
    for (const role of ['KE_TOAN', 'KE_TOAN_TRUONG', 'GIAM_DOC_DU_AN', 'BAN_GIAM_DOC'] as const) expect(ROLE_PERMISSIONS[role]).toContain('DON_GIA_NOI_BO_XEM');
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).toEqual(expect.arrayContaining(['CHAM_CONG_LAP', 'CHAM_CONG_DUYET', 'NHAN_CONG_DANH_MUC_SUA']));
    expect(ROLE_PERMISSIONS.QUAN_TRI).toContain('MAY_CAU_HINH');
  });
});

describe.skipIf(!hasDatabase)('M13-1: danh mục nhân công qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let admin: TestUser;
  let chief: TestUser;
  let director: TestUser;
  let accountant: TestUser;
  let foreman: TestUser;
  let keeper: TestUser;
  let foremanId: string;
  const post = async (user: TestUser, url: string, body: object, status = 201) => {
    const res = await api(t.app, user).post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    foreman = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    foremanId = foreman.id;
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('tổ đội: chỉ huy trưởng lập; tổ thầu phụ phải có đối tác thầu phụ và mặc định không ghi chi phí; trùng mã bị chặn; đội trưởng không sửa được danh mục', async () => {
    const crew = await post(chief, '/to-doi', { ma: uniq('TO'), ten: 'Tổ cốp pha giả lập', loai: 'CUA_368', toTruongId: foremanId });
    expect(crew).toMatchObject({ loai: 'CUA_368', cachGhiChiPhi: 'THEO_CONG', toTruongId: foremanId, dangDung: true, soCongNhan: 0 });
    await post(chief, '/to-doi', { ma: crew.ma, ten: 'Trùng mã', loai: 'CUA_368' }, 409);
    const noPartner = await post(chief, '/to-doi', { ma: uniq('TO'), ten: 'Tổ thầu phụ giả lập', loai: 'THAU_PHU' }, 400);
    expect(JSON.stringify(noPartner)).toMatch(/đối tác thầu phụ/);
    const supplier = await t.prisma.partner.create({ data: { code: uniq('NCC'), name: 'Nhà cung cấp giả lập', roles: ['NHA_CUNG_CAP'] } });
    await post(chief, '/to-doi', { ma: uniq('TO'), ten: 'Tổ thầu phụ giả lập', loai: 'THAU_PHU', doiTacId: supplier.id }, 400);
    const sub = await t.prisma.partner.create({ data: { code: uniq('TP'), name: 'Thầu phụ giả lập', roles: ['THAU_PHU'] } });
    const subCrew = await post(chief, '/to-doi', { ma: uniq('TO'), ten: 'Tổ thầu phụ giả lập', loai: 'THAU_PHU', doiTacId: sub.id });
    expect(subCrew).toMatchObject({ cachGhiChiPhi: 'KHONG_GHI', tenDoiTac: 'Thầu phụ giả lập' });
    // Đổi loại tổ sang khoán mà không ghi cách ghi chi phí: lấy mặc định của loại mới.
    expect((await api(t.app, chief).patch(`/to-doi/${crew.id}`, { loai: 'KHOAN' }).expect(200)).body).toMatchObject({ loai: 'KHOAN', cachGhiChiPhi: 'KHONG_GHI' });
    await api(t.app, foreman).post('/to-doi', { ma: uniq('TO'), ten: 'Không được', loai: 'CUA_368' }).expect(403);
    // Đội trưởng xem được danh mục (để chọn khi chấm công); thủ kho không có quyền chấm công nên không xem.
    expect(((await api(t.app, foreman).get('/to-doi').expect(200)).body as { id: string }[]).some((c) => c.id === crew.id)).toBe(true);
    await api(t.app, keeper).get('/to-doi').expect(403);
  });

  it('PL-17, bài 12 (phần dữ liệu cá nhân): công nhân chỉ có dữ liệu tối thiểu — trường căn cước, điện thoại, tài khoản bị từ chối; đầu ra không có; nghề phải có trong danh mục', async () => {
    const crew = await post(chief, '/to-doi', { ma: uniq('TO'), ten: 'Tổ sắt giả lập', loai: 'CUA_368' });
    const base = { ma: uniq('CN'), hoTen: 'Nguyễn Văn Giả', toDoiId: crew.id, nghe: 'Thợ sắt', bac: 3, loai: 'BIEN_CHE', chungChi: [{ loaiMay: 'Cần cẩu', so: 'CC-GL-01', hetHan: '2027-06-30' }], ngayVao: '2026-01-05' };
    for (const extra of [{ soCanCuoc: 'không lưu' }, { soDienThoai: 'không lưu' }, { soTaiKhoan: 'không lưu' }]) {
      await post(chief, '/cong-nhan', { ...base, ma: uniq('CN'), ...extra }, 400);
    }
    await post(chief, '/cong-nhan', { ...base, ma: uniq('CN'), nghe: 'Nghề không có' }, 400);
    const worker = await post(chief, '/cong-nhan', base);
    expect(worker).toMatchObject({ hoTen: 'Nguyễn Văn Giả', tenToDoi: 'Tổ sắt giả lập', nghe: 'Thợ sắt', bac: 3, chungChi: [{ loaiMay: 'Cần cẩu', so: 'CC-GL-01', hetHan: '2027-06-30' }], ngayVao: '2026-01-05', dangDung: true, coHoSoNhanSu: false });
    expect(Object.keys(worker).filter((k) => /can.?cuoc|cccd|cmnd|dien.?thoai|tai.?khoan|phone|bank/i.test(k))).toEqual([]);
    const columns = Object.keys(await t.prisma.worker.findUniqueOrThrow({ where: { id: worker.id } }));
    expect(columns.filter((k) => /citizen|identity|phone|bank|account/i.test(k))).toEqual([]);
    // Tổ còn công nhân đang làm thì không ngừng dùng được; ngày nghỉ trước ngày vào bị chặn.
    await api(t.app, chief).patch(`/to-doi/${crew.id}`, { dangDung: false }).expect(409);
    await api(t.app, chief).patch(`/cong-nhan/${worker.id}`, { ngayNghi: '2025-12-31' }).expect(400);
    expect((await api(t.app, chief).get(`/to-doi/${crew.id}`).expect(200)).body.congNhan.map((w: { id: string }) => w.id)).toEqual([worker.id]);
  });

  it('M13 bài 12 (phần che): đơn giá công có hiệu lực — kế toán ghi theo nghề × bậc và riêng công nhân; chỉ huy trưởng, đội trưởng nhận null; dòng đã hiệu lực không xóa', async () => {
    const worker = await post(chief, '/cong-nhan', { ma: uniq('CN'), hoTen: 'Trần Thị Giả', nghe: 'Thợ bê tông', bac: 2, loai: 'THOI_VU' });
    await api(t.app, chief).post('/don-gia-cong', { nghe: 'Thợ bê tông', tuNgay: '2026-01-01', soTien: '300000' }).expect(403);
    await post(accountant, '/don-gia-cong', { nghe: 'Thợ bê tông', congNhanId: worker.id, tuNgay: '2026-01-01', soTien: '300000' }, 400); // hoặc nghề, hoặc công nhân
    await post(accountant, '/don-gia-cong', { nghe: 'Thợ bê tông', tuNgay: '2026-01-01', soTien: '1.5' }, 400); // tiền là số nguyên đồng
    const tradeRate = await post(accountant, '/don-gia-cong', { nghe: 'Thợ bê tông', bac: 2, tuNgay: '2026-01-01', soTien: '310000' });
    expect(tradeRate).toMatchObject({ nghe: 'Thợ bê tông', bac: 2, tuNgay: '2026-01-01', soTien: '310000' });
    await post(director, '/don-gia-cong', { congNhanId: worker.id, tuNgay: '2026-06-01', soTien: '345000', ghiChu: 'Thợ giỏi (giả lập)' });
    const asOf = async (ngay: string) => (await api(t.app, accountant).get(`/cong-nhan/${worker.id}/don-gia?ngay=${ngay}`).expect(200)).body;
    expect(await asOf('2026-03-01')).toMatchObject({ donGia: '310000', nguon: 'NGHE_BAC' });
    expect(await asOf('2026-06-01')).toMatchObject({ donGia: '345000', nguon: 'RIENG_CONG_NHAN' });
    expect(await asOf('2025-12-31')).toMatchObject({ donGia: null, nguon: null });
    expect((await api(t.app, accountant).get(`/cong-nhan/${worker.id}`).expect(200)).body).toMatchObject({ duocXemDonGia: true, donGiaCongHienHanh: '345000', nguonDonGia: 'RIENG_CONG_NHAN' });
    for (const user of [chief, foreman]) {
      expect((await api(t.app, user).get(`/cong-nhan/${worker.id}`).expect(200)).body).toMatchObject({ duocXemDonGia: false, donGiaCongHienHanh: null, nguonDonGia: null });
      await api(t.app, user).get('/don-gia-cong').expect(403);
      await api(t.app, user).get(`/cong-nhan/${worker.id}/don-gia`).expect(403);
    }
    // Dòng đã có hiệu lực không xóa được (có thể đã dùng tính chi phí); dòng tương lai nhập nhầm thì xóa được.
    await api(t.app, accountant).delete(`/don-gia-cong/${tradeRate.id}`).expect(409);
    const future = await post(accountant, '/don-gia-cong', { nghe: 'Thợ bê tông', tuNgay: '2099-01-01', soTien: '999000' });
    await api(t.app, accountant).delete(`/don-gia-cong/${future.id}`).expect(200);
    const list = (await api(t.app, accountant).get(`/don-gia-cong?congNhanId=${worker.id}`).expect(200)).body as { soTien: string; tenCongNhan: string }[];
    expect(list).toMatchObject([{ soTien: '345000', tenCongNhan: 'Trần Thị Giả' }]);
  });

  it('cấu hình chamCong: ai cũng đọc được; chỉ quản trị toàn công ty sửa; số giờ tối đa một ca không nhỏ hơn một công; nghề mới dùng được ngay', async () => {
    const current = (await api(t.app, foreman).get('/cau-hinh-cham-cong').expect(200)).body;
    expect(current.macDinh).toEqual(DEFAULT_LABOR_CONFIG);
    const { macDinh: _macDinh, ...config } = current;
    await api(t.app, director).put('/cau-hinh-cham-cong', config).expect(403); // vai trò theo dự án
    await api(t.app, admin).put('/cau-hinh-cham-cong', { ...config, phutMotCong: 600, phutToiDaMotCa: 480 }).expect(400);
    const trade = `Thợ điện ${uniq('gl')}`;
    const saved = (await api(t.app, admin).put('/cau-hinh-cham-cong', { ...config, danhMucNghe: [...config.danhMucNghe, trade, trade] }).expect(200)).body;
    expect(saved.danhMucNghe.filter((n: string) => n === trade)).toHaveLength(1);
    await post(chief, '/cong-nhan', { ma: uniq('CN'), hoTen: 'Lê Văn Giả', nghe: trade, loai: 'THOI_VU' });
  });

  it('phiếu xuất kho cho tổ đội chọn từ danh mục: giữ mã tổ, tên tổ lấy theo danh mục; tổ đã ngừng dùng bị chặn', async () => {
    const warehouse = await t.prisma.warehouse.create({ data: { projectId, code: uniq('KHO'), name: 'Kho giả lập', kind: 'CONG_TRINH' } });
    const material = await t.prisma.material.create({ data: { code: uniq('VT'), name: 'Đinh giả lập', unit: 'kg' } });
    const crew = await post(chief, '/to-doi', { ma: uniq('TO'), ten: 'Tổ nề giả lập', loai: 'CUA_368' });
    const issue = await post(keeper, `/kho/${warehouse.id}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-11-20', doiTuongXuat: 'TO_DOI', toDoiId: crew.id, dong: [{ vatTuId: material.id, soLuong: '5' }] });
    expect(issue).toMatchObject({ doiTuongXuat: 'TO_DOI', toDoiId: crew.id, toDoi: 'Tổ nề giả lập' });
    // Tên tổ dạng chữ (bộ phận không có trong danh mục) vẫn dùng được như trước.
    expect(await post(keeper, `/kho/${warehouse.id}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-11-20', doiTuongXuat: 'TO_DOI', toDoi: 'Bộ phận bảo vệ giả lập', dong: [{ vatTuId: material.id, soLuong: '1' }] })).toMatchObject({ toDoiId: null, toDoi: 'Bộ phận bảo vệ giả lập' });
    await api(t.app, chief).patch(`/to-doi/${crew.id}`, { dangDung: false }).expect(200);
    await post(keeper, `/kho/${warehouse.id}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-11-20', doiTuongXuat: 'TO_DOI', toDoiId: crew.id, dong: [{ vatTuId: material.id, soLuong: '1' }] }, 400);
  });
});
