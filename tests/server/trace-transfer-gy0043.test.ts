// GY-0043 (phiếu góp ý 24/12; M9-3 bài 7, docs/45): truy vết phiếu xuất ở kho công trình khi vật tư chuyển từ kho công ty về.
// Trước đây thủ kho công trình bấm "Truy vết về đơn mua, đề xuất" nhận "không tìm thấy phiếu nhập nguồn" vì phiếu điều chuyển nằm ở
// kho công ty (ngoài phạm vi xem). Nay thấy phiếu điều chuyển (số, ngày, số lượng như trên Sổ kho), không lộ gì của kho công ty.
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe.skipIf(!hasDatabase)('GY-0043: truy vết vật tư chuyển từ kho công ty (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let keeper: TestUser;
  let supply: TestUser;
  let steel: string;
  let siteId: string;
  let companyId: string;

  const post = async (user: TestUser, url: string, body?: object, status = 201) => {
    const res = await api(t.app, user).post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const get = async (user: TestUser, url: string, status = 200) => {
    const res = await api(t.app, user).get(url);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án truy vết giả lập (GY-0043)');
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: null }, { role: 'THU_KHO', projectId: null }]);
    steel = (await post(supply, '/vat-tu', { ma: uniq('THEP'), ten: 'Thép CB400 D18 giả lập', donVi: 'tấn' })).id;
    siteId = (await post(supply, '/kho', { ma: uniq('KCT'), ten: 'Kho công trình giả lập', loai: 'CONG_TRINH', projectId })).id;
    companyId = (await post(supply, '/kho', { ma: uniq('KTY'), ten: 'Kho công ty giả lập', loai: 'CONG_TY' })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('GY-0043: thủ kho công trình thấy phiếu điều chuyển từ kho công ty, không thấy phiếu nhập, giá của kho công ty; người xem được kho công ty truy tiếp được', async () => {
    const stockIn = await post(supply, `/kho/${companyId}/phieu`, { loai: 'PHIEU_NHAP', ngay: '2026-12-01', soChungTu: 'TDK giả lập', lyDo: 'Tồn kho tổng chuyển sang phần mềm (giả lập)', dong: [{ vatTuId: steel, soLuong: '50', donGia: '17123457' }] });
    await post(supply, `/phieu-kho/${stockIn.id}/ghi-so`);
    const transfer = await post(supply, `/kho/${companyId}/phieu`, { loai: 'DIEU_CHUYEN', ngay: '2026-12-05', khoNhanId: siteId, dong: [{ vatTuId: steel, soLuong: '30' }] });
    await post(supply, `/phieu-kho/${transfer.id}/ghi-so`);
    const issue = await post(keeper, `/kho/${siteId}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-12-06', doiTuongXuat: 'TO_DOI', toDoi: 'Tổ cốt thép giả lập', dong: [{ vatTuId: steel, soLuong: '19.644' }] });
    await post(keeper, `/phieu-kho/${issue.id}/ghi-so`);

    // Thủ kho công trình không xem được kho công ty: chỉ thấy số phiếu điều chuyển, ngày, số lượng; không lần vào kho đi.
    await get(keeper, `/phieu-kho/${transfer.id}`, 404);
    const own = (await get(keeper, `/phieu-kho/${issue.id}/truy-vet`)).dong[0].nguon;
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({ loai: 'DIEU_CHUYEN', ngoaiPhamVi: true, phieuDieuChuyen: { id: transfer.id, soPhieu: transfer.soPhieu, soLuong: '30.0000', tuKhoId: null }, nguon: [] });
    const text = JSON.stringify(own);
    expect(text).not.toContain(stockIn.soPhieu);
    expect(text).not.toContain(companyId);
    expect(text).not.toMatch(/17123457/);

    // Người xem được kho công ty: truy qua điều chuyển về phiếu nhập ở kho công ty như cũ, không bị trùng dòng ngoài phạm vi.
    const full = (await get(supply, `/phieu-kho/${issue.id}/truy-vet`)).dong[0].nguon;
    expect(full).toHaveLength(1);
    expect(full[0]).toMatchObject({ loai: 'DIEU_CHUYEN', phieuDieuChuyen: { soPhieu: transfer.soPhieu, tuKhoId: companyId } });
    expect(full[0].ngoaiPhamVi).toBeUndefined();
    expect(full[0].nguon[0]).toMatchObject({ loai: 'PHIEU_NHAP', phieuNhap: { soPhieu: stockIn.soPhieu }, donMua: null });
  });
});
