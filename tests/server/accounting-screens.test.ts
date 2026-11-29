// M15-4 (docs/51 mục M15.6): phần máy chủ phục vụ màn hình "Kết nối kế toán" — nhóm lỗi kèm mã nội bộ còn thiếu (bấm "Sửa ánh xạ" ngay),
// ứng viên mã nội bộ để thêm ánh xạ, nhãn trạng thái kế toán ở trang chứng từ gốc (qua lớp lọc phạm vi dự án). Dữ liệu đều là giả lập.
// M15-4b: nhập ánh xạ từ Excel (xem trước, thêm, sửa, giữ nguyên, lỗi thì không ghi dòng nào).
// Ánh xạ loại chứng từ, khoản mục là dữ liệu toàn công ty mà bài kiểm thử khác xóa, nên bài này không phụ thuộc chúng.
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { currentOutboxRecord, missingRefOf, type VoucherContent } from '../../app/server/src/accounting/accounting-calc.js';
import { parseMappingDate, parseMappingKind, parseMappingSheets, planMappingLine } from '../../app/server/src/accounting/mapping-import-calc.js';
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

describe('M15-4b: hàm thuần đọc tệp ánh xạ', () => {
  it('loại theo mã hoặc tên; ngày dd/mm/yyyy hoặc YYYY-MM-DD; lỗi ở một dòng thì không nhận dòng nào; cách áp từng dòng', () => {
    expect([parseMappingKind('DOI_TUONG'), parseMappingKind('vật tư'), parseMappingKind('Đối tượng'), parseMappingKind('Công trình (dự án)'), parseMappingKind('khác')]).toEqual(['DOI_TUONG', 'VAT_TU', 'DOI_TUONG', 'CONG_TRINH', null]);
    expect([parseMappingDate('01/02/2026'), parseMappingDate('2026-02-01'), parseMappingDate('31/02/2026'), parseMappingDate('x')]).toEqual(['2026-02-01', '2026-02-01', null, null]);
    const header = ['Loại', 'Mã nội bộ', 'Mã bên kế toán', 'Tên bên kế toán', 'Hiệu lực từ'];
    const ok = parseMappingSheets([{ name: 'Anh xa', rows: [['Tiêu đề tự do'], header, ['Đối tượng', 'DT-01', 'KH001', 'Khách 1', null], ['VAT_TU', 'XM', 'VT-XM', null, '15/03/2026'], []] }], '2000-01-01');
    expect(ok.loi).toEqual([]);
    expect(ok.dong).toEqual([
      { rowNo: 3, kind: 'DOI_TUONG', internalCode: 'DT-01', externalCode: 'KH001', externalName: 'Khách 1', effectiveFrom: '2000-01-01' },
      { rowNo: 4, kind: 'VAT_TU', internalCode: 'XM', externalCode: 'VT-XM', externalName: null, effectiveFrom: '2026-03-15' },
    ]);
    const bad = parseMappingSheets([{ name: 'S', rows: [header, ['Đối tượng', 'DT-01', 'KH001'], ['Lạ', 'A', 'B'], ['Kho', 'K1', ''], ['Đối tượng', 'DT-01', 'KH009']] }], '2000-01-01');
    expect(bad.dong).toEqual([]);
    expect(bad.loi).toEqual([expect.stringMatching(/^Dòng 3: loại "Lạ" không có/), 'Dòng 4: thiếu mã bên kế toán.', expect.stringMatching(/^Dòng 5: .*DT-01 hiệu lực từ 2000-01-01 lặp lại \(đã có ở dòng 2\)\.$/)]);
    expect(parseMappingSheets([{ name: 'S', rows: [['A', 'B']] }], '2000-01-01').loi[0]).toMatch(/không thấy dòng tiêu đề/);
    // Không có cột tên thì giữ tên đang có.
    expect(parseMappingSheets([{ name: 'S', rows: [['Loại', 'Mã nội bộ', 'Mã bên kế toán'], ['Kho', 'K1', 'KHO-1']] }], '2000-01-01').dong[0]!.externalName).toBeUndefined();
    expect(planMappingLine(null, { externalCode: 'A', externalName: null })).toBe('TAO');
    expect(planMappingLine({ externalCode: 'A', externalName: 'Tên' }, { externalCode: 'A', externalName: undefined })).toBe('GIU');
    expect(planMappingLine({ externalCode: 'A', externalName: 'Tên' }, { externalCode: 'A', externalName: null })).toBe('SUA');
    expect(planMappingLine({ externalCode: 'A', externalName: null }, { externalCode: 'B', externalName: null })).toBe('SUA');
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

  it('M15-4b: nhập ánh xạ từ Excel — xem trước không ghi; ghi thêm mới; nhập lại thì giữ nguyên hoặc sửa; một dòng sai thì không ghi dòng nào', async () => {
    const partner = await createPartner(t.prisma, uniq('Đối tác nhập ánh xạ giả lập'), ['NHA_CUNG_CAP']);
    const project = await t.prisma.project.findUniqueOrThrow({ where: { id: projectId } });
    const file = async (rows: (string | null)[][]) => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Anh xa');
      ws.addRow(['Loại', 'Mã nội bộ', 'Mã bên kế toán', 'Tên bên kế toán', 'Hiệu lực từ']);
      rows.forEach((r) => ws.addRow(r));
      return Buffer.from(await wb.xlsx.writeBuffer());
    };
    const upload = async (user: TestUser, buf: Buffer, fields: Record<string, string>, status: number) => {
      const res = await api(t.app, user).upload('/ke-toan/anh-xa/nhap', buf, 'anh-xa.xlsx', fields);
      expect(res.status, JSON.stringify(res.body)).toBe(status);
      return res.body;
    };
    const mine = () => t.prisma.accountingMapping.findMany({ where: { internalId: { in: [partner.id, projectId] } }, orderBy: { kind: 'asc' } });
    const first = await file([['Đối tượng', partner.code, 'NCC-X1', 'Nhà cung cấp X1', null], ['CONG_TRINH', project.code, 'CT-X1', null, '01/01/2026']]);

    await upload(accountant, first, {}, 403);
    await get(accountant, '/ke-toan/anh-xa/mau'); // xem được thì tải được tệp mẫu
    const preview = await upload(chiefAccountant, first, { xemTruoc: '1' }, 201);
    expect(preview.tong).toEqual({ TAO: 2, SUA: 0, GIU: 0 });
    expect(preview.dong[0]).toMatchObject({ dong: 2, loai: 'DOI_TUONG', maNoiBo: partner.code, tenNoiBo: `${partner.code} – ${partner.name}`, maKeToan: 'NCC-X1', viec: 'TAO' });
    expect(await mine()).toHaveLength(0);

    expect((await upload(chiefAccountant, first, {}, 201)).tong).toEqual({ TAO: 2, SUA: 0, GIU: 0 });
    expect((await mine()).map((m) => [m.kind, m.externalCode, m.externalName, m.effectiveFrom.toISOString().slice(0, 10)]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))).toEqual([
      ['CONG_TRINH', 'CT-X1', null, '2026-01-01'],
      ['DOI_TUONG', 'NCC-X1', 'Nhà cung cấp X1', '2000-01-01'],
    ]);
    const again = await upload(chiefAccountant, await file([['Đối tượng', partner.code, 'NCC-X1', 'Nhà cung cấp X1', null], ['CONG_TRINH', project.code, 'CT-X2', null, '2026-01-01']]), {}, 201);
    expect(again.tong).toEqual({ TAO: 0, SUA: 1, GIU: 1 });
    expect(again.dong[1]).toMatchObject({ viec: 'SUA', maCu: 'CT-X1', maKeToan: 'CT-X2' });

    const bad = await upload(chiefAccountant, await file([['Đối tượng', partner.code, 'NCC-MOI', null, '01/06/2026'], ['Vật tư', 'KHONG-CO-MA-NAY', 'VT-1', null, null]]), {}, 400);
    expect(bad.chiTiet).toEqual(['Dòng 3: không tìm thấy vật tư có mã "KHONG-CO-MA-NAY".']);
    expect(await mine()).toHaveLength(2);
  });
});
