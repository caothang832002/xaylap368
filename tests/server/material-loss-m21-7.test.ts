// M21-7 (docs/54 mục 3.6, 4.8, 4.10; kiểm thử bắt buộc M21 số 13): hao hụt vật tư — được phép bằng đúng số bảng đối chiếu định mức M9,
// xuất ròng trừ hoàn và không tính cấp hộ thầu phụ, trừ tồn hiện trường khi có kiểm kê, chênh lệch kiểm kê kho tách riêng, nhắc SAN_LUONG
// khi vượt hao hụt cho phép, thủ kho/chỉ huy trưởng thấy lượng nhưng giá trị là null. Dữ liệu trong tệp này đều là giả lập (tháng 6–7/2019).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  allowanceFor, allowedWithLoss, constructionLoss, lossLevel, lossRateBp, siteStockChange, warehouseLossOver, type LossAllowanceRow,
} from '../../app/server/src/output/material-loss-calc.js';
import { lineInfos, normResolver } from '../../app/server/src/output/daily-unit-cost.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const M9 = { warnBp: 10_000, approveBp: 10_500 };
const allowance = (over: Partial<LossAllowanceRow> = {}): LossAllowanceRow => ({ id: 'a', materialId: 'vt', materialGroup: null, allowanceBp: 300, normIncludesLoss: true, effectiveFrom: day('2019-01-01'), ...over });

describe('M21-7: hàm thuần hao hụt vật tư', () => {
  it('M21 số 13 (phần tính): hao hụt cho phép theo vật tư ưu tiên hơn nhóm, theo ngày hiệu lực; cờ "chưa gồm" cộng thêm vào được phép', () => {
    const rows = [
      allowance({ id: 'nhom', materialId: null, materialGroup: 'Xi măng', allowanceBp: 200 }),
      allowance({ id: 'cu', allowanceBp: 300 }),
      allowance({ id: 'moi', allowanceBp: 500, effectiveFrom: day('2019-07-01') }),
    ];
    expect(allowanceFor(rows, { id: 'vt', group: 'Xi măng' }, day('2019-06-30'))?.id).toBe('cu');
    expect(allowanceFor(rows, { id: 'vt', group: 'Xi măng' }, day('2019-07-01'))?.id).toBe('moi');
    expect(allowanceFor(rows, { id: 'khac', group: 'Xi măng' }, day('2019-06-30'))?.id).toBe('nhom');
    expect(allowanceFor(rows, { id: 'khac', group: null }, day('2019-06-30'))).toBeNull();
    expect(allowedWithLoss(25_000n, allowance())).toBe(25_000n); // đã gồm: không cộng
    expect(allowedWithLoss(25_000n, allowance({ normIncludesLoss: false }))).toBe(25_750n); // 2,5 + 3% = 2,575
    expect(allowedWithLoss(3n, allowance({ normIncludesLoss: false, allowanceBp: 5000 }))).toBe(5n); // 0,0003 × 1,5 = 0,00045 → nửa lên
    expect(lossRateBp(1_000n, 25_000n)).toBe(400);
    expect(lossRateBp(1n, 0n)).toBeNull();
  });

  it('mức hao hụt: có cấu hình thì vượt cho phép là đỏ; chưa cấu hình thì theo ngưỡng M9 (mức 1 vàng, mức 2 đỏ); biên so bằng số nguyên', () => {
    expect(lossLevel(750n, 25_000n, allowance(), M9)).toBe('XANH'); // đúng 3%: chưa vượt
    expect(lossLevel(751n, 25_000n, allowance(), M9)).toBe('DO');
    expect(lossLevel(1n, 25_750n, allowance({ normIncludesLoss: false }), M9)).toBe('DO'); // chưa gồm: hao hụt > 0 là vượt
    expect(lossLevel(0n, 25_750n, allowance({ normIncludesLoss: false }), M9)).toBe('XANH');
    expect(lossLevel(1_250n, 25_000n, null, M9)).toBe('VANG'); // đúng 5%: chưa quá mức 2
    expect(lossLevel(1_251n, 25_000n, null, M9)).toBe('DO');
    expect(lossLevel(-100n, 25_000n, null, M9)).toBe('XANH');
    expect(lossLevel(5n, 0n, null, M9)).toBeNull();
  });

  it('tồn hiện trường: trừ phần thay đổi trong kỳ theo kiểm kê gần nhất; chưa kiểm kê thì không trừ', () => {
    const c = (date: string, quantity: bigint) => ({ wbsNodeId: null, materialId: 'vt', date: day(date), quantity });
    expect(siteStockChange([], day('2019-06-01'), day('2019-06-30'))).toEqual({ counted: false, change: 0n, endQuantity: null, countDate: null });
    expect(siteStockChange([c('2019-06-30', 2_000n)], day('2019-06-01'), day('2019-06-30'))).toMatchObject({ counted: true, change: 2_000n });
    expect(siteStockChange([c('2019-06-30', 2_000n)], day('2019-07-01'), day('2019-07-31'))).toMatchObject({ counted: true, change: 0n, endQuantity: 2_000n });
    expect(siteStockChange([c('2019-06-30', 2_000n), c('2019-07-31', 500n)], day('2019-07-01'), day('2019-07-31'))).toMatchObject({ counted: true, change: -1_500n });
    expect(siteStockChange([c('2019-07-15', 500n)], day('2019-06-01'), day('2019-06-30')).counted).toBe(false);
    const r = constructionLoss({ normAllowed: 25_000n, netIssued: 28_000n, netIssuedValue: 4_200_000n, site: siteStockChange([c('2019-06-30', 2_000n)], day('2019-06-01'), day('2019-06-30')), allowance: null }, M9);
    expect(r).toEqual({ allowed: 25_000n, loss: 1_000n, rateBp: 400, level: 'VANG', value: 150_000n });
    expect(constructionLoss({ normAllowed: null, netIssued: 5n, netIssuedValue: 1n, site: siteStockChange([], day('2019-06-01'), day('2019-06-30')), allowance: null }, M9)).toEqual({ allowed: null, loss: null, rateBp: null, level: null, value: null });
  });

  it('hao hụt kho: chỉ chênh lệch âm quá cho phép mới là vượt', () => {
    expect(warehouseLossOver(-10_000n, 100_000n, allowance(), M9)).toEqual({ rateBp: -1000, over: true });
    expect(warehouseLossOver(-3_000n, 100_000n, allowance(), M9)).toEqual({ rateBp: -300, over: false });
    expect(warehouseLossOver(10_000n, 100_000n, allowance(), M9)).toEqual({ rateBp: 1000, over: false });
    expect(warehouseLossOver(-6_000n, 100_000n, null, M9).over).toBe(true); // 6% > ngưỡng mức 2 (5%)
    expect(warehouseLossOver(-1n, 0n, null, M9)).toEqual({ rateBp: null, over: false });
  });
});

interface LossView {
  hangMucId: string | null;
  vatTuId: string;
  coDinhMuc: boolean;
  duocPhep: string | null;
  daXuatRong: string;
  tonHienTruong: string | null;
  thayDoiTonHienTruong: string | null;
  ghiChuTon: string | null;
  haoHut: string | null;
  tyLePhanVan: number | null;
  muc: string | null;
  choPhep: { phanVan: number; nguon: string };
  giaTriHaoHut: string | null;
  giaTriXuatRong: string | null;
}
interface WarehouseView { khoId: string; vatTuId: string; tonSo: string; chenhLech: string; tyLePhanVan: number | null; vuotChoPhep: boolean; giaTriChenhLech: string | null }
interface Report { duocXemGiaTri: boolean; thiCong: LossView[]; tongTheoVatTu: LossView[]; kho: WarehouseView[] }

describe.skipIf(!hasDatabase)('M21-7: hao hụt vật tư (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let chief: TestUser;
  let director: TestUser;
  let storekeeper: TestUser;
  let engineer: TestUser;
  let supply: TestUser;
  let accountant: TestUser;
  let outsider: TestUser;
  let officer: TestUser;
  let admin: TestUser;
  let contract: ContractFixture;
  let bt: string;
  let wbs: string;
  let cement: string;
  let sand: string;
  let warehouseId: string;
  let seq = 0;

  const call = async (method: 'post' | 'get' | 'delete', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const report = async (user: TestUser, from: string, to: string) => (await call('get', user, `/du-an/${projectId}/hao-hut?tuNgay=${from}&denNgay=${to}`, undefined, 200)) as Report;
  const diary = async (date: string, quantity: string) => {
    const d = await t.prisma.siteDiary.create({ data: { projectId, contractId: contract.id, date: day(date), shift: 'CA_NGAY', authorId: engineer.id, status: 'DA_XAC_NHAN', syncKey: uniq('NK') } });
    await t.prisma.siteDiaryWorkLine.create({ data: { projectId, diaryId: d.id, boqLineKey: bt, quantity, description: 'Đổ bê tông giả lập', sortOrder: 0 } });
  };
  const voucher = async (kind: 'PHIEU_XUAT' | 'PHIEU_HOAN' | 'KIEM_KE', date: string, lines: { materialId?: string; quantity: string; value: bigint; boqLineKey?: string | null; sourceLineId?: string; bookQuantity?: string }[], extra: object = {}) => {
    seq += 1;
    return t.prisma.stockVoucher.create({
      data: {
        projectId, warehouseId, kind, seq, number: uniq('PK'), status: 'DA_GHI_SO', date: day(date), ...extra,
        lines: { create: lines.map((l, i) => ({ projectId, materialId: l.materialId ?? cement, quantity: l.quantity, value: l.value, boqLineKey: l.boqLineKey ?? null, sourceLineId: l.sourceLineId ?? null, bookQuantity: l.bookQuantity ?? null, sortOrder: i })) },
      },
      include: { lines: true },
    });
  };
  type Board = { muc: { loai: string; duAnId: string; moTa: string; khoa: string }[] };
  const board = async (user: TestUser, ngay: string) => ((await api(t.app, user).get(`/nhac-han?ngay=${ngay}&loai=SAN_LUONG`).expect(200)).body as Board).muc.filter((m) => m.duAnId === projectId && m.moTa.startsWith('Hao hụt'));

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập M21-7 (hao hụt)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập M21-7');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    storekeeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);

    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M21-7', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M21-7', ['THANH_VIEN_LIEN_DANH'], true);
    contract = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-HH'), ngayKy: '2019-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000',
      phan: [{ ma: 'P1', ten: 'Cống', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    bt = ((await api(t.app, officer).post(`/phien-ban/${contract.versions[0].id}/boq`).send({
      phanId: contract.parts[0].id, maHieu: 'BT-HH', noiDung: 'Bê tông cống giả lập', donVi: 'm3', khoiLuong: '100', donGia: '2000000',
    }).expect(201)).body as { lineKey: string }).lineKey;
    await activateVersion(t.prisma, contract.versions[0].id, '2019-01-01');
    wbs = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('HM'), name: 'Cống hộp Km1 giả lập', kind: 'HANG_MUC' } })).id;
    await t.prisma.boqLine.updateMany({ where: { lineKey: bt }, data: { wbsNodeId: wbs } });
    const group = uniq('Xi măng nhóm');
    cement = (await t.prisma.material.create({ data: { code: uniq('XM'), name: 'Xi măng giả lập M21-7', unit: 'tấn', group } })).id;
    sand = (await t.prisma.material.create({ data: { code: uniq('CAT'), name: 'Cát giả lập M21-7', unit: 'm3' } })).id;
    await t.prisma.materialNorm.create({ data: { projectId, contractId: contract.id, versionId: contract.versions[0].id, lineKey: bt, materialId: cement, rate: '0.25' } });
    warehouseId = (await t.prisma.warehouse.create({ data: { projectId, code: uniq('KHO'), name: 'Kho công trình giả lập M21-7', kind: 'CONG_TRINH' } })).id;

    // Tháng 6: nhật ký xác nhận 10 m3 (được phép 2,5 tấn); xuất 3 tấn 4.500.000 đ, hoàn 0,2 tấn 300.000 đ; cấp hộ thầu phụ 5 tấn (không tính);
    // xuất 1 m3 cát không gắn dòng BOQ (chỉ hiện lượng).
    await diary('2019-06-10', '10');
    const x = await voucher('PHIEU_XUAT', '2019-06-11', [{ quantity: '3', value: 4_500_000n, boqLineKey: bt }], { issueTarget: 'HANG_MUC', wbsNodeId: wbs });
    await voucher('PHIEU_HOAN', '2019-06-12', [{ quantity: '0.2', value: 300_000n, sourceLineId: x.lines[0]!.id }], { sourceVoucherId: x.id });
    const sub = await voucher('PHIEU_XUAT', '2019-06-13', [{ quantity: '5', value: 7_500_000n, boqLineKey: bt }], { issueTarget: 'THAU_PHU' });
    await voucher('PHIEU_HOAN', '2019-06-14', [{ quantity: '1', value: 1_500_000n, sourceLineId: sub.lines[0]!.id }], { sourceVoucherId: sub.id });
    await voucher('PHIEU_XUAT', '2019-06-15', [{ materialId: sand, quantity: '1', value: 200_000n }], { issueTarget: 'HANG_MUC', wbsNodeId: wbs });
    // Tháng 7: nhật ký 8 m3 (được phép 2,0), xuất 2,2 tấn.
    await diary('2019-07-05', '8');
    await voucher('PHIEU_XUAT', '2019-07-06', [{ quantity: '2.2', value: 3_300_000n, boqLineKey: bt }], { issueTarget: 'HANG_MUC', wbsNodeId: wbs });
    // Kiểm kê kho 20/6: xi măng sổ 10 tấn, đếm được 9 tấn (thiếu 1 tấn, −1.500.000 đ).
    const kk = await voucher('KIEM_KE', '2019-06-20', [{ quantity: '9', bookQuantity: '10', value: 1_500_000n }]);
    await t.prisma.stockEntry.create({ data: { projectId, warehouseId, materialId: cement, voucherId: kk.id, voucherLineId: kk.lines[0]!.id, date: day('2019-06-20'), quantity: '-1', value: -1_500_000n, seq: 9000 } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M21 số 13: được phép bằng đúng số của bảng đối chiếu định mức M9 cùng ngày; xuất ròng trừ hoàn, không tính cấp hộ; chưa kiểm kê hiện trường thì ghi "chưa trừ tồn"', async () => {
    const m9 = (await call('get', director, `/hop-dong/${contract.id}/dinh-muc/doi-chieu?ngay=2019-06-30`, undefined, 200)) as { dong: { vatTuId: string; duocPhepDenNay: string }[] };
    const june = await report(director, '2019-06-01', '2019-06-30');
    const row = june.thiCong.find((r) => r.vatTuId === cement && r.coDinhMuc)!;
    expect(row.duocPhep).toBe(m9.dong.find((d) => d.vatTuId === cement)!.duocPhepDenNay); // 2.5000, từ đầu dự án đến 30/6 = kỳ tháng 6
    expect(row).toMatchObject({ hangMucId: wbs, duocPhep: '2.5000', daXuatRong: '2.8000', tonHienTruong: null, thayDoiTonHienTruong: null, ghiChuTon: 'chưa trừ tồn hiện trường', haoHut: '0.3000', tyLePhanVan: 1200, muc: 'DO', choPhep: { phanVan: 500, nguon: 'NGUONG_M9' } });
    expect(row.giaTriXuatRong).toBe('4200000');
    expect(row.giaTriHaoHut).toBe('450000'); // 0,3 × 4.200.000 ÷ 2,8
    const sandRow = june.thiCong.find((r) => r.vatTuId === sand)!;
    expect(sandRow).toMatchObject({ coDinhMuc: false, daXuatRong: '1.0000', duocPhep: null, haoHut: null, tyLePhanVan: null, muc: null });
    // Kỳ tháng 7 chỉ có phần của tháng 7 (lũy kế 30/6 trừ đi).
    const july = await report(director, '2019-07-01', '2019-07-31');
    expect(july.thiCong.find((r) => r.vatTuId === cement)).toMatchObject({ duocPhep: '2.0000', daXuatRong: '2.2000', haoHut: '0.2000', tyLePhanVan: 1000 });
  });

  it('M21 số 13: thủ kho, chỉ huy trưởng thấy lượng và tỷ lệ nhưng giá trị là null; người ngoài dự án không thấy; chỉ thủ kho/chỉ huy trưởng ghi được kiểm kê hiện trường', async () => {
    for (const user of [storekeeper, chief]) {
      const v = await report(user, '2019-06-01', '2019-06-30');
      expect(v.duocXemGiaTri).toBe(false);
      const row = v.thiCong.find((r) => r.vatTuId === cement && r.coDinhMuc)!;
      expect(row).toMatchObject({ haoHut: '0.3000', tyLePhanVan: 1200, giaTriHaoHut: null, giaTriXuatRong: null });
      expect(v.kho[0]).toMatchObject({ chenhLech: '-1.0000', giaTriChenhLech: null });
      expect(JSON.stringify(v)).not.toContain('450000');
    }
    await call('get', outsider, `/du-an/${projectId}/hao-hut?tuNgay=2019-06-01&denNgay=2019-06-30`, undefined, 404);
    await call('post', engineer, `/du-an/${projectId}/kiem-ke-hien-truong`, { ngay: '2019-06-30', hangMucId: wbs, dong: [{ vatTuId: cement, soLuong: '0.2' }] }, 403);
    await call('post', storekeeper, `/du-an/${projectId}/kiem-ke-hien-truong`, { ngay: '2019-06-30', hangMucId: otherProjectId, dong: [{ vatTuId: cement, soLuong: '0.2' }] }, 400);
    await call('post', storekeeper, `/du-an/${projectId}/kiem-ke-hien-truong`, { ngay: '2019-06-30', hangMucId: wbs, dong: [{ vatTuId: cement, soLuong: '-1' }] }, 400);
  });

  it('M21 số 13: có kiểm kê hiện trường thì trừ tồn; kỳ sau trừ phần thay đổi so với lần kiểm kê trước', async () => {
    await call('post', storekeeper, `/du-an/${projectId}/kiem-ke-hien-truong`, { ngay: '2019-06-30', hangMucId: wbs, dong: [{ vatTuId: cement, soLuong: '0.2' }], ghiChu: 'Còn 4 bao trên công trường (giả lập)' }, 201);
    const june = await report(director, '2019-06-01', '2019-06-30');
    expect(june.thiCong.find((r) => r.vatTuId === cement && r.coDinhMuc)).toMatchObject({ tonHienTruong: '0.2000', thayDoiTonHienTruong: '0.2000', ghiChuTon: null, haoHut: '0.1000', tyLePhanVan: 400, muc: 'VANG', giaTriHaoHut: '150000' });
    expect(june.tongTheoVatTu.find((r) => r.vatTuId === cement)).toMatchObject({ haoHut: '0.1000', tyLePhanVan: 400, ghiChuTon: null });
    const july = await report(director, '2019-07-01', '2019-07-31');
    expect(july.thiCong.find((r) => r.vatTuId === cement)).toMatchObject({ tonHienTruong: '0.2000', thayDoiTonHienTruong: '0.0000', haoHut: '0.2000' });
    const list = await call('get', chief, `/du-an/${projectId}/kiem-ke-hien-truong`, undefined, 200);
    expect(list).toEqual([expect.objectContaining({ ngay: '2019-06-30', hangMucId: wbs, vatTuId: cement, soLuong: '0.2000' })]);
  });

  it('M21 số 13: chênh lệch kiểm kê kho tách riêng khỏi hao hụt thi công; giá trị chỉ cho người có CHI_PHI_XEM', async () => {
    const june = await report(director, '2019-06-01', '2019-06-30');
    expect(june.kho).toEqual([expect.objectContaining({ khoId: warehouseId, vatTuId: cement, tonSo: '10.0000', chenhLech: '-1.0000', tyLePhanVan: -1000, vuotChoPhep: true, giaTriChenhLech: '-1500000' })]);
    expect(june.thiCong.find((r) => r.vatTuId === cement && r.coDinhMuc)!.daXuatRong).toBe('2.8000'); // kiểm kê không vào xuất ròng
    expect((await report(director, '2019-07-01', '2019-07-31')).kho).toEqual([]);
  });

  it('M21 số 13: hao hụt cho phép cấu hình được (chỉ quản trị); vượt thì nhắc SAN_LUONG đúng người, không có tiền', async () => {
    await call('post', director, '/hao-hut-cho-phep', { vatTuId: cement, tyLeChoPhepPhanVan: 300, hieuLucTu: '2019-01-01' }, 403);
    await call('post', admin, '/hao-hut-cho-phep', { vatTuId: cement, nhomVatTu: 'X', tyLeChoPhepPhanVan: 300, hieuLucTu: '2019-01-01' }, 400);
    const { id } = await call('post', admin, '/hao-hut-cho-phep', { vatTuId: cement, tyLeChoPhepPhanVan: 300, hieuLucTu: '2019-01-01' }, 201);
    const june = await report(chief, '2019-06-01', '2019-06-30');
    expect(june.thiCong.find((r) => r.vatTuId === cement && r.coDinhMuc)).toMatchObject({ tyLePhanVan: 400, muc: 'DO', choPhep: { phanVan: 300, nguon: 'CAU_HINH' } });
    expect(june.kho[0]).toMatchObject({ vuotChoPhep: true });

    // Nhắc tháng 6 (xét vào 30/6): hao hụt thi công → chỉ huy trưởng, phòng vật tư; hao hụt kho → phòng vật tư, kế toán.
    const chiefItems = await board(chief, '2019-06-30');
    expect(chiefItems).toHaveLength(1);
    expect(chiefItems[0]!.khoa).toBe(`SAN_LUONG:${projectId}:2019-06:HAO_HUT:${cement}:MOC-0`);
    expect(chiefItems[0]!.moTa).toContain('Hao hụt thi công tháng 06/2019 — Xi măng giả lập M21-7: hao hụt 0,1');
    expect(chiefItems[0]!.moTa).not.toMatch(/ đ\b|\d{1,3}(\.\d{3})+/);
    const supplyItems = await board(supply, '2019-06-30');
    expect(supplyItems.map((i) => i.moTa.slice(0, 20)).sort()).toEqual(['Hao hụt kho tháng 06', 'Hao hụt thi công thá']);
    const accItems = await board(accountant, '2019-06-30');
    expect(accItems).toHaveLength(1);
    expect(accItems[0]!.moTa).toContain('kiểm kê thiếu 1');
    expect(await board(engineer, '2019-06-30')).toEqual([]);

    // Cờ "định mức chưa gồm hao hụt": được phép cộng 3% → 2,575; hao hụt 0,025 > 0 vẫn vượt.
    await call('post', admin, '/hao-hut-cho-phep', { vatTuId: cement, tyLeChoPhepPhanVan: 300, dinhMucDaGomHaoHut: false, hieuLucTu: '2019-02-01' }, 201);
    expect((await report(director, '2019-06-01', '2019-06-30')).thiCong.find((r) => r.vatTuId === cement && r.coDinhMuc)).toMatchObject({ duocPhep: '2.5750', haoHut: '0.0250', muc: 'DO' });
    // Giá thành ngày M21-5 so vật tư với định mức đã cộng hao hụt cho phép khi cờ "chưa gồm": 0,25 × 1,03 = 0,2575.
    const resolve = await normResolver(t.prisma, projectId, await lineInfos(t.prisma, projectId, [bt]));
    expect((await resolve(bt, '2019-06-30')).materials.get(cement)).toBe(257_500n);
    const list = (await call('get', chief, '/hao-hut-cho-phep', undefined, 200)) as { id: string; vatTuId: string }[];
    expect(list.filter((r) => r.vatTuId === cement)).toHaveLength(2);
    await call('delete', admin, `/hao-hut-cho-phep/${id}`, undefined, 200);
  });
});
