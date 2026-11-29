// M15-4 (docs/51 mục M15.6): phần máy chủ phục vụ màn hình "Kết nối kế toán" — nhóm lỗi kèm mã nội bộ còn thiếu (bấm "Sửa ánh xạ" ngay),
// ứng viên mã nội bộ để thêm ánh xạ, nhãn trạng thái kế toán ở trang chứng từ gốc (qua lớp lọc phạm vi dự án). Dữ liệu đều là giả lập.
// Ánh xạ loại chứng từ, khoản mục là dữ liệu toàn công ty mà bài kiểm thử khác xóa, nên bài này không phụ thuộc chúng.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { currentOutboxRecord, missingRefOf, type VoucherContent } from '../../app/server/src/accounting/accounting-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const content: VoucherContent = { loai: 'THU', ngay: '2026-10-05', so: 'PT-01', dienGiai: 'Thu giả lập', canAnhXa: [{ loai: 'DOI_TUONG', maNoiBo: 'p1', ten: 'Chủ đầu tư giả lập' }] } as VoucherContent;

describe('M15-4: hàm thuần màn hình kết nối kế toán', () => {
  it('mã còn thiếu ứng với câu lỗi; bản ghi hiện ở trang chứng từ gốc là bản đang hiệu lực, không có thì bản mới nhất', () => {
    expect(missingRefOf(content, 'Đối tác "Chủ đầu tư giả lập" chưa có mã đối tượng bên kế toán.')).toEqual({ loai: 'DOI_TUONG', maNoiBo: 'p1', ten: 'Chủ đầu tư giả lập' });
    expect(missingRefOf(content, 'Loại chứng từ "Phiếu thu" chưa có mã loại chứng từ bên kế toán.')).toEqual({ loai: 'LOAI_CHUNG_TU', maNoiBo: 'THU', ten: 'Phiếu thu' });
    expect(missingRefOf(content, 'Câu lỗi khác')).toBeNull();
    expect(missingRefOf(null, 'x')).toBeNull();
    expect(missingRefOf({ loai: 'KHONG_CO', canAnhXa: [] } as never, 'x')).toBeNull();

    expect(currentOutboxRecord([])).toBeNull();
    expect(currentOutboxRecord([{ status: 'CAN_HUY', revision: 1 }, { status: 'DA_XUAT', revision: 2 }])).toEqual({ status: 'DA_XUAT', revision: 2 });
    expect(currentOutboxRecord([{ status: 'DA_HACH_TOAN', revision: 1 }, { status: 'DA_HUY', revision: 2 }])).toEqual({ status: 'DA_HACH_TOAN', revision: 1 });
    expect(currentOutboxRecord([{ status: 'CAN_HUY', revision: 1 }, { status: 'DA_HUY', revision: 2 }])).toEqual({ status: 'DA_HUY', revision: 2 });
  });
});

describe.skipIf(!hasDatabase)('M15-4: API phục vụ màn hình kết nối kế toán (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let accountant: TestUser;
  let chiefAccountant: TestUser;
  let chief: TestUser;
  let outsider: TestUser;
  let entryId: string;

  const get = async (user: TestUser, url: string, status = 200) => {
    const res = await api(t.app, user).get(url);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const post = async (user: TestUser, url: string, body: object, status = 201) => {
    const res = await api(t.app, user).post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (màn hình kế toán)');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (màn hình kế toán)');
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: otherProjectId }]);
    const codes = (await get(accountant, '/khoan-muc-chi-phi')) as { id: string; ma: string }[];
    const entry = await post(accountant, `/du-an/${projectId}/chi-phi/so`, { ngay: '2026-11-20', khoanMucId: codes[0]!.id, soTien: '1200000', chungTu: uniq('PC'), moTa: 'Chi phí ghi tay giả lập (M15-4)' });
    entryId = entry.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('thẻ Lỗi: mỗi nhóm kèm mã nội bộ còn thiếu để mở ngay hộp thêm ánh xạ', async () => {
    const groups = await get(accountant, '/ke-toan/hop-thu-di/loi');
    const project = groups.nhom.find((g: { loi: string }) => g.loi.includes('Dự án giả lập (màn hình kế toán)'));
    expect(project).toBeTruthy();
    expect(project.anhXa).toMatchObject({ loai: 'CONG_TRINH', maNoiBo: projectId });
  });

  it('ứng viên mã nội bộ: tìm theo mã hoặc tên, kèm mã kế toán đang có; cần quyền ánh xạ hoặc kết nối', async () => {
    const name = uniq('Nhà cung cấp tìm ánh xạ giả lập');
    const partner = await createPartner(t.prisma, name, ['NHA_CUNG_CAP']);
    let found = await get(accountant, `/ke-toan/anh-xa/ung-vien?loai=DOI_TUONG&q=${encodeURIComponent(name)}`);
    expect(found).toEqual([{ maNoiBo: partner.id, ten: `${partner.code} – ${name}`, maKeToan: null }]);
    await post(chiefAccountant, '/ke-toan/anh-xa', { loai: 'DOI_TUONG', maNoiBo: partner.id, maKeToan: 'NCC-UV', hieuLucTu: '2026-01-01' });
    found = await get(accountant, `/ke-toan/anh-xa/ung-vien?loai=DOI_TUONG&q=${encodeURIComponent(partner.code)}`);
    expect(found[0].maKeToan).toBe('NCC-UV');
    const kinds = await get(accountant, '/ke-toan/anh-xa/ung-vien?loai=LOAI_CHUNG_TU&q=phiếu thu');
    expect(kinds.map((k: { maNoiBo: string }) => k.maNoiBo)).toEqual(['THU']);
    await get(accountant, '/ke-toan/anh-xa/ung-vien?loai=KHONG_CO', 400);
    await get(chief, '/ke-toan/anh-xa/ung-vien?loai=DOI_TUONG', 403);
  });

  it('nhãn trạng thái kế toán ở trang chứng từ gốc: ai xem được dự án thì thấy, theo phạm vi dự án; đã hạch toán kèm mã', async () => {
    const before = await get(chief, `/ke-toan/trang-thai?nguon=CHI_PHI_GHI_TAY&ids=${entryId}`);
    expect(['LOI', 'CHO_XUAT']).toContain(before[entryId].trangThai);
    expect(before[entryId]).toMatchObject({ loai: 'CHI_PHI_GHI_TAY', lanThayDoi: 1, maHachToan: null });
    expect(await get(outsider, `/ke-toan/trang-thai?nguon=CHI_PHI_GHI_TAY&ids=${entryId}`)).toEqual({});
    // Sai nguồn thì không thấy (nguồn khác không có bản ghi của chứng từ này).
    expect(await get(chief, `/ke-toan/trang-thai?nguon=PHIEU_KHO&ids=${entryId}`)).toEqual({});
    await t.prisma.accountingOutbox.updateMany({ where: { sourceId: entryId }, data: { status: 'DA_HACH_TOAN', accountingRef: 'PK-0042' } });
    const after = await get(chief, `/ke-toan/trang-thai?nguon=CHI_PHI_GHI_TAY&ids=${entryId},khong-phai-ma`);
    expect(after).toEqual({ [entryId]: { loai: 'CHI_PHI_GHI_TAY', trangThai: 'DA_HACH_TOAN', maHachToan: 'PK-0042', lanThayDoi: 1, soLoi: expect.any(Number) } });
    await get(chief, '/ke-toan/trang-thai?nguon=KHONG_CO&ids=a', 400);
  });
});
