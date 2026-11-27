// M9-2 (docs/45): định mức vật tư theo dòng BOQ, nhu cầu, cảnh báo vượt định mức.
// Mục 6: bài 4 (vượt định mức mức 1 cảnh báo, mức 2 cần duyệt), bài 5 (định mức đổi theo phụ lục thì "được phép dùng" tính theo
// phiên bản tại ngày xét). Dữ liệu trong tệp này đều là giả lập.
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compareRow, formatNormRate, normKey, normQuantity, overNormLevel, parseNormRate, resolveNorms, usageBp } from '../../app/server/src/stock/norm-calc.js';
import { normChainFor } from '../../app/server/src/stock/norm-queries.js';
import { findNormTable } from '../../app/server/src/stock/norms.controller.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const Q = 10_000n;
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('M9-2: hàm thuần định mức', () => {
  it('định mức 6 chữ số lẻ, không qua số thực; số lượng theo định mức làm tròn một lần đến 4 chữ số lẻ', () => {
    expect(parseNormRate('0.35')).toBe(350_000n);
    expect(parseNormRate('1,025')).toBe(1_025_000n);
    expect(parseNormRate('0.000001')).toBe(1n);
    for (const bad of ['', '-1', '0.1234567', 'abc', '1e3']) expect(parseNormRate(bad)).toBeNull();
    expect(formatNormRate(350_000n)).toBe('0.350000');
    expect(normQuantity(350_000n, 100n * Q)).toBe(35n * Q);
    expect(normQuantity(333_333n, 10_000n)).toBe(3_333n); // 0,333333 × 1 = 0,3333
    expect(normQuantity(1n, 500_000n)).toBe(1n); // 0,000001 × 50 = 0,00005 → nửa lên 0,0001
    expect(normQuantity(1_025_000n, 900_000_000_000_000_000n)).toBe(922_500_000_000_000_000n);
  });

  it('M9 bài 4 (phần tính): đúng 100% và đúng 105% chưa vượt; trên 100% là mức 1, trên 105% là mức 2; ngưỡng là cấu hình', () => {
    const allowed = 35n * Q;
    expect(overNormLevel(35n * Q, allowed)).toBe(0);
    expect(overNormLevel(35n * Q + 1n, allowed)).toBe(1);
    expect(overNormLevel(367_500n, allowed)).toBe(1); // đúng 105%
    expect(overNormLevel(367_501n, allowed)).toBe(2);
    expect(overNormLevel(1n, 0n)).toBe(2); // chưa có lượng được phép mà đã xuất
    expect(overNormLevel(0n, 0n)).toBe(0);
    expect(overNormLevel(40n * Q, allowed, { warnBp: 11_000, approveBp: 12_000 })).toBe(1);
    expect(overNormLevel(38n * Q, allowed, { warnBp: 11_000, approveBp: 12_000 })).toBe(0);
    expect(usageBp(36n * Q, allowed)).toBe(10_285);
    expect(usageBp(1n, 0n)).toBeNull();
    const row = compareRow({ lineKey: 'a', materialId: 'xm', rate: 350_000n, contractQuantity: 800n * Q, doneQuantity: 100n * Q, issued: 37n * Q }, 'NHAT_KY_XAC_NHAN', { warnBp: 10_000, approveBp: 10_500 });
    expect(row).toMatchObject({ demand: 280n * Q, allowedToDate: 35n * Q, allowed: 35n * Q, remaining: -2n * Q, level: 2 });
    expect(compareRow({ ...row }, 'KHOI_LUONG_HOP_DONG', { warnBp: 10_000, approveBp: 10_500 })).toMatchObject({ allowed: 280n * Q, level: 0 });
  });

  it('M9 bài 5 (phần tính): mỗi cặp dòng BOQ – vật tư lấy định mức của phiên bản mới nhất có ghi; 0 là không dùng nữa; phiên bản ngoài chuỗi không tính', () => {
    const rows = [
      { versionId: 'v1', lineKey: 'a', materialId: 'xm', rate: 350_000n },
      { versionId: 'v1', lineKey: 'a', materialId: 'cat', rate: 500_000n },
      { versionId: 'v1', lineKey: 'b', materialId: 'thep', rate: 120_000_000n },
      { versionId: 'v2', lineKey: 'a', materialId: 'xm', rate: 400_000n },
      { versionId: 'v2', lineKey: 'a', materialId: 'cat', rate: 0n },
      { versionId: 'v3', lineKey: 'b', materialId: 'thep', rate: 1n },
    ];
    const v1 = resolveNorms(['v1'], rows);
    expect(v1.get(normKey('a', 'xm'))?.rate).toBe(350_000n);
    expect(v1.size).toBe(3);
    const v2 = resolveNorms(['v1', 'v2'], rows);
    expect(v2.get(normKey('a', 'xm'))?.rate).toBe(400_000n);
    expect(v2.has(normKey('a', 'cat'))).toBe(false);
    expect(v2.get(normKey('b', 'thep'))?.rate).toBe(120_000_000n); // kế thừa
    // Chuỗi phiên bản: theo ngày hiệu lực rồi số thứ tự; phiên bản nháp kế thừa các phiên bản đã hiệu lực trước nó.
    const versions = [
      { id: 'v1', seq: 1, status: 'HIEU_LUC', effectiveDate: day('2026-08-01') },
      { id: 'v2', seq: 2, status: 'HIEU_LUC', effectiveDate: day('2026-11-01') },
      { id: 'v3', seq: 3, status: 'HUY', effectiveDate: day('2026-09-01') },
      { id: 'v4', seq: 4, status: 'NHAP', effectiveDate: null },
    ];
    expect(normChainFor(versions, versions[0])).toEqual(['v1']);
    expect(normChainFor(versions, versions[1])).toEqual(['v1', 'v2']);
    expect(normChainFor(versions, versions[3])).toEqual(['v1', 'v2', 'v4']);
  });

  it('tệp định mức: tìm dòng tiêu đề có đủ ba cột dù nằm dưới vài dòng tên công trình', () => {
    const table = findNormTable([
      { name: 'Bia', rows: [['Trang bìa giả lập']] },
      { name: 'Dinh muc', rows: [['CÔNG TRÌNH GIẢ LẬP'], [], ['STT', 'Mã hiệu', 'Tên vật tư', 'Mã vật tư', 'Đơn vị', 'Định mức hao phí'], [1, 'AF.11213', 'Xi măng', 'XM40', 'tấn', 0.35]] },
    ]);
    expect(table?.sheetName).toBe('Dinh muc');
    expect(table?.rows[0]).toMatchObject({ rowNumber: 4, boq: 'AF.11213', material: 'XM40', rate: '0.35' });
    expect(findNormTable([{ name: 'A', rows: [['Mã hiệu', 'Nội dung', 'Khối lượng']] }])).toBeNull();
  });
});

describe.skipIf(!hasDatabase)('M9-2: định mức, nhu cầu, cảnh báo vượt định mức (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let editor: TestUser; // phòng hợp đồng
  let director: TestUser;
  let chief: TestUser;
  let engineer: TestUser;
  let keeper: TestUser;
  let supply: TestUser;
  let outsider: TestUser;
  let contractId: string;
  let v1: string;
  let v2: string;
  let partId: string;
  let lineA: string;
  let lineB: string;
  let codeA: string;
  let codeB: string;
  let cement: string;
  let cementCode: string;
  let steel: string;
  let steelCode: string;
  let warehouseId: string;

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
  const get = async (user: TestUser, url: string, status = 200) => {
    const res = await api(t.app, user).get(url);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const issue = (materialId: string, soLuong: string, lineKey: string | null, ngay = '2026-10-10', extra: object = {}) => ({
    loai: 'PHIEU_XUAT', ngay, doiTuongXuat: 'TO_DOI', toDoi: 'Tổ bê tông giả lập', dong: [{ vatTuId: materialId, soLuong, ...(lineKey ? { dongBoqKey: lineKey } : {}) }], ...extra,
  });
  const compareAt = async (ngay: string, lineKey: string, materialId: string) =>
    ((await get(chief, `/hop-dong/${contractId}/dinh-muc/doi-chieu?ngay=${ngay}`)).dong as Record<string, unknown>[]).find((r) => r.dongBoqKey === lineKey && r.vatTuId === materialId);
  const diary = async (ngay: string, lineKey: string, khoiLuong: string) => {
    const created = await post(engineer, `/du-an/${projectId}/nhat-ky`, {
      khoaDongBo: randomUUID(), ngay, ca: 'CA_NGAY', hopDongId: contractId, thoiTiet: { sang: 'Nắng' },
      congViec: [{ dongBoqKey: lineKey, viTri: 'Trụ T2', moTa: 'Đổ bê tông', khoiLuong, donVi: 'm3' }],
      nhanLuc: [{ ten: 'Công nhân', soLuong: '8' }], thietBi: [{ ten: 'Cẩu', soLuong: '1' }],
    });
    await post(engineer, `/nhat-ky/${created.id}/gui-xac-nhan`);
    await post(chief, `/nhat-ky/${created.id}/xac-nhan`);
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án định mức giả lập');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (định mức)');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: null }, { role: 'THU_KHO', projectId: null }]);
    outsider = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: otherProjectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (định mức)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const contract = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HĐ-ĐM'), ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    contractId = contract.id;
    v1 = contract.versions[0].id;
    partId = contract.parts[0].id;
    codeA = uniq('AF');
    codeB = uniq('AF');
    lineA = (await post(editor, `/phien-ban/${v1}/boq`, { phanId: partId, maHieu: codeA, noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000' })).lineKey;
    lineB = (await post(editor, `/phien-ban/${v1}/boq`, { phanId: partId, maHieu: codeB, noiDung: 'Cốt thép thân trụ', donVi: 'tấn', khoiLuong: '60', donGia: '24000000' })).lineKey;
    await activateViaApi(t.app, editor, director, v1, { ngayHieuLuc: '2026-08-01' });

    cementCode = uniq('XM');
    steelCode = uniq('THEP');
    cement = (await post(supply, '/vat-tu', { ma: cementCode, ten: 'Xi măng PCB40 giả lập', donVi: 'tấn' })).id;
    steel = (await post(supply, '/vat-tu', { ma: steelCode, ten: 'Thép D16 giả lập', donVi: 'kg' })).id;
    warehouseId = (await post(supply, '/kho', { ma: uniq('KCT'), ten: 'Kho công trình giả lập', loai: 'CONG_TRINH', projectId })).id;
    const receipt = await post(supply, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_NHAP', ngay: '2026-09-15', dong: [{ vatTuId: cement, soLuong: '500', donGia: '1500000' }, { vatTuId: steel, soLuong: '90000', donGia: '18000' }] });
    await post(supply, `/phieu-kho/${receipt.id}/ghi-so`);
    await diary('2026-10-01', lineA, '100');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('nhập định mức tay: chỉ người có quyền; dòng BOQ phải thuộc phiên bản; nhu cầu = định mức × khối lượng hợp đồng', async () => {
    const body = { dong: [{ dongBoqKey: lineA, vatTuId: cement, dinhMuc: '0.35' }] };
    await put(keeper, `/phien-ban/${v1}/dinh-muc`, body, 403);
    await put(chief, `/phien-ban/${v1}/dinh-muc`, body, 403);
    await put(outsider, `/phien-ban/${v1}/dinh-muc`, body, 404);
    await put(editor, `/phien-ban/${v1}/dinh-muc`, { dong: [{ dongBoqKey: randomUUID(), vatTuId: cement, dinhMuc: '0.35' }] }, 400);
    await put(editor, `/phien-ban/${v1}/dinh-muc`, { dong: [{ dongBoqKey: lineA, vatTuId: cement, dinhMuc: '0.3500001' }] }, 400);
    await put(editor, `/phien-ban/${v1}/dinh-muc`, { dong: [{ dongBoqKey: lineA, vatTuId: cement, dinhMuc: '-1' }] }, 400);
    const saved = await put(editor, `/phien-ban/${v1}/dinh-muc`, body);
    const row = saved.dong.find((d: { dongBoqKey: string }) => d.dongBoqKey === lineA);
    expect(row).toMatchObject({ khoiLuong: '800.0000', vatTu: [{ vatTuId: cement, dinhMuc: '0.350000', nhuCau: '280.0000', cuaPhienBanNay: true }] });
    // Thủ kho, chỉ huy trưởng xem được; kỹ thuật hiện trường không có quyền xem kho.
    await get(keeper, `/phien-ban/${v1}/dinh-muc`);
    await get(engineer, `/phien-ban/${v1}/dinh-muc`, 403);
    await get(engineer, `/hop-dong/${contractId}/dinh-muc/doi-chieu`, 403);
    await get(outsider, `/hop-dong/${contractId}/dinh-muc/doi-chieu`, 404);
    expect(JSON.stringify(saved)).not.toContain('2500000'); // không lộ đơn giá BOQ
  });

  it('nhập định mức từ tệp Excel: đọc thử trước, có lỗi thì không ghi dòng nào; ghi được thì áp theo mã công việc và mã vật tư', async () => {
    const file = async (rows: (string | number)[][]) => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Dinh muc');
      ws.addRow(['BẢNG ĐỊNH MỨC VẬT TƯ (dữ liệu giả lập)']);
      ws.addRow(['Mã công việc', 'Mã vật tư', 'Định mức']);
      for (const r of rows) ws.addRow(r);
      return Buffer.from(await wb.xlsx.writeBuffer());
    };
    const upload = async (rows: (string | number)[][], commit: boolean, user = editor, status = 201) => {
      const res = await api(t.app, user).upload(`/phien-ban/${v1}/dinh-muc/nhap-excel${commit ? '?ghi=1' : ''}`, await file(rows), 'dinh-muc-gia-lap.xlsx');
      expect(res.status, JSON.stringify(res.body)).toBe(status);
      return res.body;
    };
    await upload([[codeB, steelCode, 1020.5]], true, keeper, 403);
    const bad = await upload([[codeB, steelCode, 1020.5], [codeB, 'KHONG-CO', 1], ['MA-LA', steelCode, 1], [codeA, cementCode, 'abc']], true);
    expect(bad).toMatchObject({ daGhi: false, soDongDoc: 4 });
    expect(bad.loi).toHaveLength(3);
    expect(bad.loi[0]).toMatch(/Dòng 4: không có vật tư mã "KHONG-CO"/);
    expect(await t.prisma.materialNorm.count({ where: { versionId: v1, lineKey: lineB } })).toBe(0);
    const preview = await upload([[codeB, steelCode, 1020.5]], false);
    expect(preview).toMatchObject({ daGhi: false, loi: [], soCapDinhMuc: 1 });
    expect(await t.prisma.materialNorm.count({ where: { versionId: v1, lineKey: lineB } })).toBe(0);
    expect(await upload([[codeB, steelCode, 1020.5]], true)).toMatchObject({ daGhi: true, loi: [] });
    const list = await get(keeper, `/phien-ban/${v1}/dinh-muc`);
    expect(list.dong.find((d: { dongBoqKey: string }) => d.dongBoqKey === lineB).vatTu).toEqual([expect.objectContaining({ vatTuId: steel, dinhMuc: '1020.500000', nhuCau: '61230.0000' })]);
  });

  it('M9 bài 4: trong định mức thì xuất bình thường; vượt mức 1 chỉ cảnh báo; vượt mức 2 phải có giải trình và giám đốc dự án duyệt mới ghi sổ được', async () => {
    // Được phép dùng đến nay = 0,35 × 100 m3 nhật ký đã xác nhận = 35 tấn.
    expect(await compareAt('2026-10-10', lineA, cement)).toMatchObject({ dinhMuc: '0.350000', khoiLuongDaXacNhan: '100.0000', duocPhepDenNay: '35.0000', nhuCau: '280.0000', daXuat: '0.0000', conDuocDung: '35.0000', mucVuot: 0 });

    const first = await post(keeper, `/kho/${warehouseId}/phieu`, issue(cement, '35', lineA));
    expect(first.dinhMuc).toEqual({ canhBao: [], canDuyet: false, daDuyet: false });
    const firstPosted = await post(keeper, `/phieu-kho/${first.id}/ghi-so`);
    expect(firstPosted.dong[0]).toMatchObject({ mucVuotDinhMuc: 0, duocPhepLucGhiSo: '35.0000', luyKeXuatLucGhiSo: '35.0000' });

    // Mức 1: lũy kế 36 > 35 (102,8%) — cảnh báo, vẫn ghi sổ, mức vượt lưu trên dòng.
    const second = await post(keeper, `/kho/${warehouseId}/phieu`, issue(cement, '1', lineA));
    expect(second.dinhMuc).toMatchObject({ canDuyet: false });
    expect(second.dinhMuc.canhBao[0]).toMatchObject({ muc: 1 });
    expect(second.dinhMuc.canhBao[0].noiDung).toMatch(/lũy kế xuất 36\.0000 vượt lượng được phép 35\.0000 \(định mức 0\.350000 × khối lượng nhật ký đã xác nhận 100\.0000\)\.$/);
    expect((await post(keeper, `/phieu-kho/${second.id}/ghi-so`)).dong[0]).toMatchObject({ mucVuotDinhMuc: 1, luyKeXuatLucGhiSo: '36.0000' });

    // Mức 2: lũy kế 37 > 105% × 35 = 36,75 — không ghi sổ được khi chưa duyệt.
    const third = await post(keeper, `/kho/${warehouseId}/phieu`, issue(cement, '1', lineA));
    expect(third.dinhMuc).toMatchObject({ canDuyet: true, daDuyet: false });
    const refused = await post(keeper, `/phieu-kho/${third.id}/ghi-so`, undefined, 409);
    expect(refused).toMatchObject({ canDuyetVuotDinhMuc: true });
    expect(refused.chiTiet[0]).toMatch(/quá ngưỡng cần duyệt/);
    expect((await get(keeper, `/phieu-kho/${third.id}`)).trangThai).toBe('NHAP');
    // Chưa có giải trình thì chưa duyệt được; thủ kho, chỉ huy trưởng không có quyền duyệt.
    await post(director, `/phieu-kho/${third.id}/duyet-vuot-dinh-muc`, {}, 409);
    await put(keeper, `/phieu-kho/${third.id}`, { ...issue(cement, '1', lineA, '2026-10-10', { lyDo: 'Bê tông đổ bù do vỡ ván khuôn (giả lập)' }), loai: undefined });
    await post(keeper, `/phieu-kho/${third.id}/duyet-vuot-dinh-muc`, {}, 403);
    await post(chief, `/phieu-kho/${third.id}/duyet-vuot-dinh-muc`, {}, 403);
    const approved = await post(director, `/phieu-kho/${third.id}/duyet-vuot-dinh-muc`, { ghiChu: 'Đồng ý, đã kiểm tra hiện trường (giả lập)' });
    expect(approved).toMatchObject({ nguoiDuyetVuotDinhMucId: director.id, dinhMuc: { canDuyet: true, daDuyet: true } });
    // Sửa phiếu sau khi duyệt thì phải duyệt lại.
    await put(keeper, `/phieu-kho/${third.id}`, { ...issue(cement, '2', lineA, '2026-10-10', { lyDo: 'Bê tông đổ bù do vỡ ván khuôn (giả lập)' }), loai: undefined });
    await post(keeper, `/phieu-kho/${third.id}/ghi-so`, undefined, 409);
    await post(director, `/phieu-kho/${third.id}/duyet-vuot-dinh-muc`, {});
    const posted = await post(keeper, `/phieu-kho/${third.id}/ghi-so`);
    expect(posted.dong[0]).toMatchObject({ mucVuotDinhMuc: 2, duocPhepLucGhiSo: '35.0000', luyKeXuatLucGhiSo: '38.0000' });
    expect(await compareAt('2026-10-10', lineA, cement)).toMatchObject({ daXuat: '38.0000', conDuocDung: '-3.0000', tyLePhanVan: 10857, mucVuot: 2 });

    // Phiếu đã ghi sổ thì không còn gì để duyệt.
    await post(director, `/phieu-kho/${first.id}/duyet-vuot-dinh-muc`, {}, 409);
    // Hoàn lại 3 tấn của phiếu đầu: lũy kế ròng về 35, hết vượt.
    const back = await post(keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_HOAN', ngay: '2026-10-10', phieuGocId: first.id, dong: [{ dongGocId: firstPosted.dong[0].id, soLuong: '3' }] });
    await post(keeper, `/phieu-kho/${back.id}/ghi-so`);
    expect(await compareAt('2026-10-10', lineA, cement)).toMatchObject({ daXuat: '35.0000', mucVuot: 0 });
  });

  it('dòng xuất không gắn dòng BOQ hoặc chưa có định mức thì không đối chiếu; đã xuất cho dòng chưa có định mức vẫn hiện trong bảng', async () => {
    const free = await post(keeper, `/kho/${warehouseId}/phieu`, issue(cement, '50', null));
    expect((await post(keeper, `/phieu-kho/${free.id}/ghi-so`)).dong[0]).toMatchObject({ mucVuotDinhMuc: null });
    const noNorm = await post(keeper, `/kho/${warehouseId}/phieu`, issue(cement, '2', lineB));
    expect(noNorm.dinhMuc.canhBao).toEqual([]);
    await post(keeper, `/phieu-kho/${noNorm.id}/ghi-so`);
    expect(await compareAt('2026-10-10', lineB, cement)).toMatchObject({ coDinhMuc: false, dinhMuc: null, daXuat: '2.0000', mucVuot: 0 });
    // Thép cho dòng B: chưa có nhật ký xác nhận nên được phép = 0 → xuất là vượt mức 2.
    const steelIssue = await post(keeper, `/kho/${warehouseId}/phieu`, issue(steel, '100', lineB));
    expect(steelIssue.dinhMuc).toMatchObject({ canDuyet: true });
    await post(keeper, `/phieu-kho/${steelIssue.id}/ghi-so`, undefined, 409);
    const totals = (await get(chief, `/hop-dong/${contractId}/dinh-muc/doi-chieu?ngay=2026-10-10`)).theoVatTu as Record<string, string>[];
    expect(totals.find((r) => r.vatTuId === cement)).toMatchObject({ nhuCau: '280.0000', duocPhep: '35.0000', daXuat: '37.0000', tonKhoDuAn: '413.0000' });
    expect(JSON.stringify(totals)).not.toMatch(/1500000|18000"/);
  });

  it('M9 bài 5: phụ lục ghi định mức mới — trước ngày hiệu lực tính theo định mức cũ, từ ngày hiệu lực tính theo định mức mới', async () => {
    const created = await post(editor, `/hop-dong/${contractId}/phu-luc`, { so: 'PL-01-GL', giaTri: '5000000000', ngayKy: '2026-10-28', ngayHieuLuc: '2026-11-01' });
    v2 = created.id;
    // Phiên bản nháp kế thừa định mức của phiên bản đang hiệu lực, rồi ghi định mức riêng.
    const inherited = (await get(editor, `/phien-ban/${v2}/dinh-muc`)).dong.find((d: { dongBoqKey: string }) => d.dongBoqKey === lineA);
    expect(inherited.vatTu).toEqual([expect.objectContaining({ dinhMuc: '0.350000', cuaPhienBanNay: false })]);
    await put(editor, `/phien-ban/${v2}/dinh-muc`, { nguon: 'Dự toán điều chỉnh giả lập', dong: [{ dongBoqKey: lineA, vatTuId: cement, dinhMuc: '0.4' }] });
    // Phụ lục chưa hiệu lực: mọi ngày vẫn tính theo định mức cũ.
    expect(await compareAt('2026-11-15', lineA, cement)).toMatchObject({ dinhMuc: '0.350000', duocPhepDenNay: '35.0000' });
    await activateViaApi(t.app, editor, director, v2);
    expect(await compareAt('2026-10-31', lineA, cement)).toMatchObject({ dinhMuc: '0.350000', duocPhepDenNay: '35.0000', nhuCau: '280.0000' });
    expect(await compareAt('2026-11-01', lineA, cement)).toMatchObject({ dinhMuc: '0.400000', duocPhepDenNay: '40.0000', nhuCau: '320.0000' });
    // Định mức thép của dòng B không ghi lại ở phụ lục: kế thừa.
    expect(await compareAt('2026-11-15', lineB, steel)).toMatchObject({ dinhMuc: '1020.500000' });

    // Phiếu xuất cũng xét theo phiên bản tại NGÀY CHỨNG TỪ: lũy kế 35 + 4 = 39.
    const before = await post(keeper, `/kho/${warehouseId}/phieu`, issue(cement, '4', lineA, '2026-10-31'));
    expect(before.dinhMuc).toMatchObject({ canDuyet: true }); // 39 > 105% × 35
    await api(t.app, keeper).delete(`/phieu-kho/${before.id}`).expect(200);
    const after = await post(keeper, `/kho/${warehouseId}/phieu`, issue(cement, '4', lineA, '2026-11-02'));
    expect(after.dinhMuc).toEqual({ canhBao: [], canDuyet: false, daDuyet: false }); // 39 ≤ 40
    expect((await post(keeper, `/phieu-kho/${after.id}/ghi-so`)).dong[0]).toMatchObject({ mucVuotDinhMuc: 0, duocPhepLucGhiSo: '40.0000', luyKeXuatLucGhiSo: '39.0000' });
    // Bỏ định mức riêng của phụ lục (null) thì về lại kế thừa 0,35.
    await put(editor, `/phien-ban/${v2}/dinh-muc`, { dong: [{ dongBoqKey: lineA, vatTuId: cement, dinhMuc: null }] });
    expect(await compareAt('2026-11-15', lineA, cement)).toMatchObject({ dinhMuc: '0.350000', mucVuot: 2 });
  });

  it('ngưỡng cảnh báo là cấu hình theo dự án: chỉ người có quyền duyệt vượt định mức sửa; đổi cơ sở sang khối lượng hợp đồng', async () => {
    expect(await get(keeper, `/du-an/${projectId}/kho/cau-hinh-dinh-muc`)).toEqual({ mucCanhBaoPhanVan: 10000, mucCanDuyetPhanVan: 10500, coSo: 'NHAT_KY_XAC_NHAN', laMacDinh: true });
    const body = { mucCanhBaoPhanVan: 9000, mucCanDuyetPhanVan: 10000, coSo: 'KHOI_LUONG_HOP_DONG' };
    await put(keeper, `/du-an/${projectId}/kho/cau-hinh-dinh-muc`, body, 403);
    await put(supply, `/du-an/${projectId}/kho/cau-hinh-dinh-muc`, body, 403);
    await put(director, `/du-an/${projectId}/kho/cau-hinh-dinh-muc`, { ...body, mucCanDuyetPhanVan: 8000 }, 400);
    expect(await put(director, `/du-an/${projectId}/kho/cau-hinh-dinh-muc`, body)).toMatchObject({ ...body, laMacDinh: false });
    // So với nhu cầu cả hợp đồng 280 tấn: đã xuất 39 thì còn trong định mức.
    expect(await compareAt('2026-11-15', lineA, cement)).toMatchObject({ duocPhep: '280.0000', duocPhepDenNay: '35.0000', daXuat: '39.0000', mucVuot: 0 });
    // Trên 90% × 280 = 252 thì cảnh báo, trên 280 thì cần duyệt.
    const warn = await post(keeper, `/kho/${warehouseId}/phieu`, issue(cement, '214', lineA, '2026-11-16'));
    expect(warn.dinhMuc.canhBao[0]).toMatchObject({ muc: 1 });
    expect(warn.dinhMuc.canhBao[0].noiDung).toMatch(/khối lượng hợp đồng 800\.0000/);
    expect(warn.dinhMuc.canDuyet).toBe(false);
  });

  // M9-8: màn hình lập đề xuất và xuất kho chọn dòng BOQ bằng các API đã có. Bài này giữ cho đúng hai vai trò dùng form (thủ kho,
  // chỉ huy trưởng) đọc được danh sách để chọn, và nội dung gửi đúng dạng của form thì được đối chiếu định mức; bỏ trống thì không.
  it('M9-8: thủ kho và chỉ huy trưởng đọc được hợp đồng, dòng BOQ theo ngày để chọn; có dongBoqKey thì đề xuất và phiếu xuất được đối chiếu định mức, không có thì không', async () => {
    for (const user of [keeper, chief]) {
      const contracts = (await get(user, `/du-an/${projectId}/hop-dong`)) as { id: string; number: string; direction: string }[];
      expect(contracts.find((c) => c.id === contractId)).toMatchObject({ direction: 'NHAN_THAU' });
      const lines = (await get(user, `/hop-dong/${contractId}/boq?ngay=2026-11-16`)).dong as Record<string, unknown>[];
      expect(lines.find((l) => l.lineKey === lineA)).toMatchObject({ code: codeA, description: 'Bê tông thân trụ C30', unit: 'm3' });
      expect(lines.some((l) => l.lineKey === lineB)).toBe(true);
      const compared = (await get(user, `/hop-dong/${contractId}/dinh-muc/doi-chieu?ngay=2026-11-16`)).dong as Record<string, unknown>[];
      expect(compared.find((r) => r.dongBoqKey === lineA && r.vatTuId === cement)).toMatchObject({ coDinhMuc: true });
      expect(JSON.stringify(compared)).not.toMatch(/donGia|giaTri/); // bảng đối chiếu không có giá
    }
    // Phiếu xuất đúng dạng form trên màn hình gửi: dòng có dongBoqKey được đối chiếu, dòng không có thì không.
    const header = { loai: 'PHIEU_XUAT', ngay: '2026-11-16', doiTuongXuat: 'TO_DOI', hangMucId: null, toDoi: 'Tổ bê tông giả lập', hopDongThauPhuId: null, lyDo: null };
    const linked = await post(keeper, `/kho/${warehouseId}/phieu`, { ...header, dong: [{ vatTuId: cement, soLuong: '300', dongBoqKey: lineA }] });
    expect(linked.dong[0].dongBoqKey).toBe(lineA);
    expect(linked.dinhMuc.canhBao).toHaveLength(1); // lũy kế 39 + 300 vượt nhu cầu 280
    expect(linked.dinhMuc.canDuyet).toBe(true);
    const plain = await post(keeper, `/kho/${warehouseId}/phieu`, { ...header, dong: [{ vatTuId: cement, soLuong: '300' }] });
    expect(plain.dong[0].dongBoqKey ?? null).toBeNull();
    expect(plain.dinhMuc).toEqual({ canhBao: [], canDuyet: false, daDuyet: false });
    // Sửa phiếu nháp để gắn bổ sung dòng BOQ (form sửa của M9-8) thì được đối chiếu lại.
    const fixed = await put(keeper, `/phieu-kho/${plain.id}`, { ...header, dong: [{ id: plain.dong[0].id, vatTuId: cement, soLuong: '300', soLo: null, dongBoqKey: lineA }] });
    expect(fixed.dinhMuc.canDuyet).toBe(true);
    for (const v of [linked, plain]) await api(t.app, keeper).delete(`/phieu-kho/${v.id}`).expect(200);
    // Dòng BOQ của dự án khác hoặc không có thật: từ chối, không lưu.
    await post(keeper, `/kho/${warehouseId}/phieu`, { ...header, dong: [{ vatTuId: cement, soLuong: '1', dongBoqKey: randomUUID() }] }, 400);

    // Đề xuất đúng dạng form gửi: có dongBoqKey thì so với nhu cầu theo định mức (280 tấn), không có thì không so.
    const wanted = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-11-16', ghiChu: null, giaiTrinh: null, dong: [{ vatTuId: cement, soLuong: '300', ngayCan: null, dongBoqKey: lineA }, { vatTuId: steel, soLuong: '100', ngayCan: null }] });
    expect(wanted.vuotNhuCau).toBe(true);
    expect(wanted.dong[0]).toMatchObject({ dongBoqKey: lineA, dinhMuc: { vuot: true } });
    expect(wanted.dong[1].dinhMuc).toBeNull();
    const loose = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-11-16', ghiChu: null, giaiTrinh: null, dong: [{ vatTuId: cement, soLuong: '300', ngayCan: null }] });
    expect(loose.vuotNhuCau).toBe(false);
    expect(loose.dong[0].dinhMuc).toBeNull();
  });
});
