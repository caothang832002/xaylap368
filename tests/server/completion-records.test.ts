// M6-2 (docs/46 mục M6; PL-06, PL-07, PL-02): hồ sơ vật liệu, bản vẽ, xuất mục lục và gói tệp nén.
// Bài bắt buộc của đặc tả: PL-06 vật tư thuộc diện hợp quy thiếu chứng nhận thì cảnh báo ở nghiệm thu; PL-07 bản vẽ điều chỉnh
// chưa duyệt không thành bản hiện hành; gói xuất đúng cây và đủ tệp. Dữ liệu trong tệp này đều là giả lập.
import { createHash } from 'node:crypto';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { treeOrder } from '../../app/server/src/completion/completion-calc.js';
import {
  canAddRevision, currentRevisions, DEFAULT_MATERIAL_DOC_CONFIG, lotStatus, lotWarnings, materialDocConfigFrom, requiredDocKinds, safeFileName, safePathPart, selfApprovalBlocked, uniqueName,
  type RevisionState,
} from '../../app/server/src/completion/records-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const rev = (seq: number, kind: RevisionState['kind'], status: RevisionState['status']): RevisionState => ({ id: `r${seq}`, seq, kind, status });

describe('M6-2: hàm thuần', () => {
  it('PL-06: chứng nhận hợp quy chỉ bắt buộc khi vật tư thuộc diện; thiếu thì có cảnh báo riêng; chứng từ bắt buộc khác theo cấu hình CHUA-DOI-CHIEU', () => {
    expect(DEFAULT_MATERIAL_DOC_CONFIG).toEqual({ trangThaiDoiChieu: 'CHUA-DOI-CHIEU', batBuoc: ['XUAT_XU', 'CHAT_LUONG'] });
    expect(requiredDocKinds(DEFAULT_MATERIAL_DOC_CONFIG, false)).toEqual(['XUAT_XU', 'CHAT_LUONG']);
    expect(requiredDocKinds(DEFAULT_MATERIAL_DOC_CONFIG, true)).toEqual(['XUAT_XU', 'CHAT_LUONG', 'HOP_QUY']);
    expect(materialDocConfigFrom({ batBuoc: ['THI_NGHIEM', 'HOP_QUY', 'SAI'], trangThaiDoiChieu: 'DA-DOI-CHIEU' })).toEqual({ trangThaiDoiChieu: 'CHUA-DOI-CHIEU', batBuoc: ['THI_NGHIEM'] });
    expect(materialDocConfigFrom('sai')).toEqual(DEFAULT_MATERIAL_DOC_CONFIG);
    // Vật tư không thuộc diện: không có chứng nhận hợp quy vẫn đủ.
    expect(lotStatus(DEFAULT_MATERIAL_DOC_CONFIG, false, { XUAT_XU: 1, CHAT_LUONG: 2 })).toMatchObject({ du: true, thieu: [] });
    const flagged = lotStatus(DEFAULT_MATERIAL_DOC_CONFIG, true, { XUAT_XU: 1, CHAT_LUONG: 2 });
    expect(flagged).toMatchObject({ du: false, thieu: ['HOP_QUY'] });
    expect(flagged.taiLieu).toEqual([{ loai: 'XUAT_XU', batBuoc: true, soTep: 1 }, { loai: 'CHAT_LUONG', batBuoc: true, soTep: 2 }, { loai: 'THI_NGHIEM', batBuoc: false, soTep: 0 }, { loai: 'HOP_QUY', batBuoc: true, soTep: 0 }]);
    const lot = { number: 'HSVL-0001', lotNumber: 'L05', materialName: 'Thép D16 giả lập', testResult: 'KHONG_DAT' as const };
    const warnings = lotWarnings(lot, ['XUAT_XU', 'HOP_QUY']);
    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toContain('thuộc diện phải có chứng nhận hợp quy');
    expect(warnings[1]).toContain('còn thiếu chứng từ xuất xứ');
    expect(warnings[2]).toContain('KHÔNG ĐẠT');
    expect(lotWarnings({ ...lot, testResult: 'DAT' }, [])).toEqual([]);
  });

  it('PL-07: bản hiện hành là bản đã duyệt mới nhất; bản điều chỉnh chưa duyệt hoặc đã hủy không thành bản hiện hành; hoàn công tính riêng', () => {
    expect(currentRevisions([])).toEqual({ thiCong: null, hoanCong: null });
    expect(currentRevisions([rev(1, 'THIET_KE', 'NHAP')]).thiCong).toBeNull();
    const list = [rev(1, 'THIET_KE', 'DA_DUYET'), rev(2, 'DIEU_CHINH', 'NHAP')];
    expect(currentRevisions(list).thiCong?.id).toBe('r1'); // bản điều chỉnh chưa duyệt không thay bản thiết kế
    expect(currentRevisions([rev(1, 'THIET_KE', 'DA_DUYET'), rev(2, 'DIEU_CHINH', 'DA_DUYET'), rev(3, 'DIEU_CHINH', 'NHAP')]).thiCong?.id).toBe('r2');
    expect(currentRevisions([rev(1, 'THIET_KE', 'DA_DUYET'), rev(2, 'DIEU_CHINH', 'HUY')]).thiCong?.id).toBe('r1');
    const withAsBuilt = currentRevisions([rev(1, 'THIET_KE', 'DA_DUYET'), rev(2, 'HOAN_CONG', 'DA_DUYET'), rev(3, 'HOAN_CONG', 'NHAP')]);
    expect([withAsBuilt.thiCong?.id, withAsBuilt.hoanCong?.id]).toEqual(['r1', 'r2']);
    expect(canAddRevision('DIEU_CHINH', [])).toBe(false);
    expect(canAddRevision('DIEU_CHINH', [rev(1, 'THIET_KE', 'NHAP')])).toBe(false);
    expect(canAddRevision('DIEU_CHINH', [rev(1, 'THIET_KE', 'DA_DUYET')])).toBe(true);
    expect(canAddRevision('HOAN_CONG', [])).toBe(true);
    // Người lập bản điều chỉnh, hoàn công không tự ghi nhận duyệt; bản thiết kế gốc thì được.
    expect(selfApprovalBlocked('DIEU_CHINH', 'u1', 'u1')).toBe(true);
    expect(selfApprovalBlocked('HOAN_CONG', 'u1', 'u1')).toBe(true);
    expect(selfApprovalBlocked('DIEU_CHINH', 'u1', 'u2')).toBe(false);
    expect(selfApprovalBlocked('THIET_KE', 'u1', 'u1')).toBe(false);
  });

  it('gói nén: tên thư mục, tên tệp an toàn và không trùng; cây mục xếp cha trước con', () => {
    expect(safePathPart('B.2 Biên bản: nghiệm thu / giai đoạn?')).toBe('B.2 Biên bản- nghiệm thu - giai đoạn-');
    expect(safePathPart('  ..  ')).toBe('khong-ten');
    expect(safeFileName('bản vẽ: trụ T2.pdf')).toBe('bản vẽ- trụ T2.pdf');
    expect(safeFileName('../../etc/passwd')).toBe('-..-etc-passwd');
    const used = new Set<string>();
    expect([uniqueName('a.pdf', used), uniqueName('A.pdf', used), uniqueName('a.pdf', used), uniqueName('khong-duoi', used), uniqueName('khong-duoi', used)]).toEqual(['a.pdf', 'A (2).pdf', 'a (3).pdf', 'khong-duoi', 'khong-duoi (2)']);
    const rows = [{ id: 'b', parentId: null, sortOrder: 1, code: 'B' }, { id: 'a1', parentId: 'a', sortOrder: 0, code: 'A.1' }, { id: 'a', parentId: null, sortOrder: 0, code: 'A' }];
    expect(treeOrder(rows).map((r) => [r.row.code, r.level, r.ancestors.map((x) => x.code)])).toEqual([['A', 1, []], ['A.1', 2, ['A']], ['B', 1, []]]);
  });
});

describe.skipIf(!hasDatabase)('M6-2: hồ sơ vật liệu, bản vẽ, gói xuất (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let engineer: TestUser; // kỹ thuật hiện trường: lập hồ sơ vật liệu, bản vẽ; không ghi nhận duyệt bản vẽ
  let chief: TestUser; // chỉ huy trưởng: thêm ghi nhận duyệt bản vẽ
  let director: TestUser;
  let keeper: TestUser; // thủ kho: chỉ xem
  let supply: TestUser; // phòng vật tư: danh mục vật tư, hồ sơ vật liệu
  let outsider: TestUser;
  let admin: TestUser;
  let editor: TestUser;
  let bridgeId: string;
  let steelId: string; // vật tư thuộc diện hợp quy
  let sandId: string;
  let contractId: string;
  let recordId: string;
  let voucherId: string;

  const call = async (method: 'get' | 'post' | 'put' | 'patch', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  const contents = new Map<string, Buffer>();
  const upload = async (user: TestUser, doiTuong: string, doiTuongId: string, name: string, status = 201) => {
    const content = Buffer.from(`tệp giả lập ${name} ${Math.random()}`);
    const res = await api(t.app, user).upload('/tep', content, name, { doiTuong, doiTuongId });
    expect(res.status, `tải ${name}: ${JSON.stringify(res.body)}`).toBe(status);
    if (status === 201) contents.set(name, content);
    return res.body;
  };
  const download = async (url: string, user: TestUser, status = 200) => {
    const res = await api(t.app, user).get(url).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(status);
    return res.body as Buffer;
  };
  const lot = (extra: object = {}) => ({ vatTuId: steelId, soLo: 'L05', tenNhaCungCap: 'Nhà cung cấp thép giả lập', ...extra });

  beforeAll(async () => {
    t = await createTestApp();
    await t.prisma.appSetting.deleteMany({ where: { key: 'ho-so-vat-lieu.cau-hinh' } });
    projectId = await createProject(t.prisma, 'Dự án hồ sơ vật liệu giả lập');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (hồ sơ vật liệu)');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: null }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    bridgeId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'CAU', name: 'Cầu chính (giả lập)', kind: 'CAU' } })).id;
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (hồ sơ vật liệu)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const main = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so: 'HĐ-HSVL-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000', phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }] });
    contractId = main.id;
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    recordId = (await t.prisma.acceptanceRecord.create({ data: { projectId, contractId, type: 'CONG_VIEC', number: 'BB-VL-01', date: day('2026-10-05'), wbsNodeId: bridgeId, status: 'DA_KY', conclusion: 'DAT', authorId: engineer.id, signedAt: new Date() } })).id;
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'ho-so-vat-lieu.cau-hinh' } });
    await t?.close();
  });

  it('danh mục vật tư: đánh dấu vật tư thuộc diện phải có chứng nhận hợp quy (mặc định không); chỉ người có quyền danh mục đánh dấu', async () => {
    const steel = await post(supply, '/vat-tu', { ma: uniq('THEP'), ten: 'Thép D16 giả lập', donVi: 'kg', thuocDienHopQuy: true });
    expect(steel.thuocDienHopQuy).toBe(true);
    steelId = steel.id;
    const sand = await post(supply, '/vat-tu', { ma: uniq('CAT'), ten: 'Cát vàng giả lập', donVi: 'm3' });
    expect(sand.thuocDienHopQuy).toBe(false);
    sandId = sand.id;
    await call('patch', engineer, `/vat-tu/${sandId}`, { thuocDienHopQuy: true }, 403);
    expect((await call('patch', supply, `/vat-tu/${sandId}`, { thuocDienHopQuy: true }, 200)).thuocDienHopQuy).toBe(true);
    expect((await call('patch', supply, `/vat-tu/${sandId}`, { thuocDienHopQuy: false }, 200)).thuocDienHopQuy).toBe(false);
  });

  it('hồ sơ vật liệu theo lô: lập, sửa, liên kết phiếu nhập kho và biên bản nghiệm thu đúng dự án; chứng từ theo từng loại; đủ hay thiếu; hủy có lý do; đúng quyền', async () => {
    const warehouse = await t.prisma.warehouse.create({ data: { projectId, code: uniq('KCT'), name: 'Kho công trình giả lập (hồ sơ vật liệu)', kind: 'CONG_TRINH' } });
    voucherId = (await t.prisma.stockVoucher.create({ data: { projectId, warehouseId: warehouse.id, kind: 'PHIEU_NHAP', seq: 1, number: 'PN-GL-0001', date: day('2026-09-20'), lines: { create: [{ projectId, materialId: sandId, quantity: '50' }] } } })).id;
    const foreignRecord = await t.prisma.acceptanceRecord.create({ data: { projectId: otherProjectId, contractId, type: 'CONG_VIEC', number: 'BB-KHAC', date: day('2026-10-05'), authorId: engineer.id } });
    await post(keeper, `/du-an/${projectId}/ho-so-vat-lieu`, lot(), 403);
    await post(engineer, `/du-an/${projectId}/ho-so-vat-lieu`, lot({ soLo: ' ' }), 400);
    await post(engineer, `/du-an/${projectId}/ho-so-vat-lieu`, lot({ soLuong: '-3' }), 400);
    await post(engineer, `/du-an/${projectId}/ho-so-vat-lieu`, lot({ phieuNhapId: voucherId }), 400); // phiếu nhập không có vật tư này
    await post(engineer, `/du-an/${projectId}/ho-so-vat-lieu`, lot({ bienBanNghiemThuIds: [foreignRecord.id] }), 400);
    const created = await post(supply, `/du-an/${projectId}/ho-so-vat-lieu`, lot({ vatTuId: sandId, soLo: 'C01', phieuNhapId: voucherId, soLuong: '50', ngayNhap: '2026-09-20', hangMucId: bridgeId }));
    expect(created).toMatchObject({ so: 'HSVL-0001', soLo: 'C01', soLuong: '50.0000', phieuNhap: { id: voucherId, so: 'PN-GL-0001' }, vatTu: { id: sandId, thuocDienHopQuy: false }, du: false, thieu: ['XUAT_XU', 'CHAT_LUONG'], daHuy: false, trangThaiDoiChieu: 'CHUA-DOI-CHIEU' });
    expect(created.canhBao).toHaveLength(1);
    // Người chỉ xem không đính kèm được; chứng từ đính kèm theo từng loại.
    await upload(keeper, 'MaterialDocOrigin', created.id, 'xuat-xu-cat.pdf', 403);
    await upload(supply, 'MaterialDocOrigin', created.id, 'xuat-xu-cat.pdf');
    await upload(engineer, 'MaterialDocQuality', created.id, 'chat-luong-cat.pdf');
    const full = await get(keeper, `/ho-so-vat-lieu/${created.id}`);
    expect(full).toMatchObject({ du: true, thieu: [], canhBao: [] });
    expect((full.lichSu as { thaoTac: string }[]).map((h) => h.thaoTac)).toEqual(['LAP', 'DINH_KEM_TEP', 'DINH_KEM_TEP']);
    // Kết quả thí nghiệm không đạt thì có cảnh báo (không chặn).
    const tested = await put(engineer, `/ho-so-vat-lieu/${created.id}`, lot({ vatTuId: sandId, soLo: 'C01', phieuNhapId: voucherId, hangMucId: bridgeId, ketQuaThiNghiem: 'KHONG_DAT', ghiChuThiNghiem: 'Hàm lượng bùn sét vượt (giả lập)' }));
    expect(tested.ketQuaThiNghiem).toBe('KHONG_DAT');
    expect(tested.canhBao.join(' ')).toContain('KHÔNG ĐẠT');
    await put(engineer, `/ho-so-vat-lieu/${created.id}`, lot({ vatTuId: sandId, soLo: 'C01', phieuNhapId: voucherId, hangMucId: bridgeId, ketQuaThiNghiem: 'DAT' }));
    // Hủy hồ sơ lập nhầm.
    const wrong = await post(engineer, `/du-an/${projectId}/ho-so-vat-lieu`, lot({ soLo: 'NHAM' }));
    await post(engineer, `/ho-so-vat-lieu/${wrong.id}/huy`, {}, 400);
    expect(await post(engineer, `/ho-so-vat-lieu/${wrong.id}/huy`, { lyDo: 'Lập nhầm lô (giả lập)' })).toMatchObject({ daHuy: true, lyDoHuy: 'Lập nhầm lô (giả lập)', canhBao: [] });
    await put(engineer, `/ho-so-vat-lieu/${wrong.id}`, lot(), 409);
    expect(((await get(keeper, `/du-an/${projectId}/ho-so-vat-lieu`)) as { so: string }[]).map((l) => l.so)).toEqual(['HSVL-0001']);
    expect(((await get(keeper, `/du-an/${projectId}/ho-so-vat-lieu?gomHuy=1`)) as { so: string }[]).map((l) => l.so)).toEqual(['HSVL-0002', 'HSVL-0001']);
    // Phạm vi dự án.
    await get(outsider, `/du-an/${projectId}/ho-so-vat-lieu`, 404);
    await get(outsider, `/ho-so-vat-lieu/${created.id}`, 404);
    await upload(outsider, 'MaterialDocTest', created.id, 'trom.pdf', 404);
  });

  it('PL-06: vật tư thuộc diện hợp quy thiếu chứng nhận hợp quy thì cảnh báo ở biên bản nghiệm thu gắn lô đó; có chứng nhận thì hết cảnh báo; chỉ cảnh báo, không chặn', async () => {
    const before = await get(engineer, `/nghiem-thu/bien-ban/${recordId}`);
    expect(before.canhBao).toEqual([]);
    const steelLot = await post(engineer, `/du-an/${projectId}/ho-so-vat-lieu`, lot({ bienBanNghiemThuIds: [recordId], hangMucId: bridgeId }));
    await upload(engineer, 'MaterialDocOrigin', steelLot.id, 'xuat-xu-thep.pdf');
    await upload(engineer, 'MaterialDocQuality', steelLot.id, 'chat-luong-thep.pdf');
    const view = await get(engineer, `/ho-so-vat-lieu/${steelLot.id}`);
    expect(view).toMatchObject({ du: false, thieu: ['HOP_QUY'], bienBanNghiemThu: [{ id: recordId, so: 'BB-VL-01' }] });
    expect(view.taiLieu.find((d: { loai: string }) => d.loai === 'HOP_QUY')).toEqual({ loai: 'HOP_QUY', batBuoc: true, soTep: 0 });
    const warned = await get(engineer, `/nghiem-thu/bien-ban/${recordId}`);
    expect(warned.canhBao).toHaveLength(1);
    expect(warned.canhBao[0]).toContain('Thép D16 giả lập');
    expect(warned.canhBao[0]).toContain('chứng nhận hợp quy');
    expect(warned.canhBao[0]).toContain('PL-06');
    expect(warned.status).toBe('DA_KY'); // chỉ cảnh báo: biên bản không bị đổi trạng thái, không bị chặn
    // Lô cát (không thuộc diện) gắn cùng biên bản thì không sinh cảnh báo hợp quy.
    const sandLot = ((await get(engineer, `/du-an/${projectId}/ho-so-vat-lieu?vatTuId=${sandId}`)) as { id: string }[])[0];
    await put(engineer, `/ho-so-vat-lieu/${sandLot.id}`, lot({ vatTuId: sandId, soLo: 'C01', phieuNhapId: voucherId, hangMucId: bridgeId, ketQuaThiNghiem: 'DAT', bienBanNghiemThuIds: [recordId] }));
    expect((await get(engineer, `/nghiem-thu/bien-ban/${recordId}`)).canhBao).toHaveLength(1);
    await upload(engineer, 'MaterialDocConformity', steelLot.id, 'hop-quy-thep.pdf');
    expect(await get(engineer, `/ho-so-vat-lieu/${steelLot.id}`)).toMatchObject({ du: true, thieu: [] });
    expect((await get(engineer, `/nghiem-thu/bien-ban/${recordId}`)).canhBao).toEqual([]);
  });

  it('cấu hình chứng từ bắt buộc: chỉ quản trị sửa, có lưu vết, không tự nâng trạng thái đối chiếu', async () => {
    expect(await get(engineer, '/cau-hinh/ho-so-vat-lieu')).toEqual({ trangThaiDoiChieu: 'CHUA-DOI-CHIEU', batBuoc: ['XUAT_XU', 'CHAT_LUONG'] });
    await put(chief, '/cau-hinh/ho-so-vat-lieu', { batBuoc: [] }, 403);
    await put(admin, '/cau-hinh/ho-so-vat-lieu', { batBuoc: ['HOP_QUY'] }, 400);
    expect(await put(admin, '/cau-hinh/ho-so-vat-lieu', { batBuoc: ['THI_NGHIEM', 'XUAT_XU', 'CHAT_LUONG'], trangThaiDoiChieu: 'DA-DOI-CHIEU' })).toEqual({ trangThaiDoiChieu: 'CHUA-DOI-CHIEU', batBuoc: ['XUAT_XU', 'CHAT_LUONG', 'THI_NGHIEM'] });
    const lots = (await get(engineer, `/du-an/${projectId}/ho-so-vat-lieu`)) as { du: boolean; thieu: string[] }[];
    expect(lots.every((l) => !l.du && l.thieu.includes('THI_NGHIEM'))).toBe(true);
    await put(admin, '/cau-hinh/ho-so-vat-lieu', { batBuoc: ['XUAT_XU', 'CHAT_LUONG'] });
    expect(await t.prisma.auditLog.count({ where: { entityType: 'AppSetting', entityId: 'ho-so-vat-lieu.cau-hinh', userId: admin.id } })).toBe(2);
  });

  let drawingId: string;
  type Rev = { id: string; kyHieu: string; loai: string; trangThai: string; laBanHienHanh: boolean; laBanHoanCongHienHanh: boolean; soTep: number; nguoiDuyet: string | null; vanBanDuyet: string | null };
  type Drawing = { id: string; soHieu: string; banHienHanh: { kyHieu: string; loai: string } | null; banHoanCong: { kyHieu: string } | null; soBanChoDuyet: number; soPhienBan: number; phienBan: Rev[]; lichSu: { thaoTac: string }[] };
  const approval = (extra: object = {}) => ({ nguoiDuyet: 'Chủ đầu tư giả lập', vanBanDuyet: 'QĐ-01/2026 (giả lập)', ngayDuyet: '2026-08-15', ...extra });
  const revOf = (d: Drawing, kyHieu: string) => d.phienBan.find((r) => r.kyHieu === kyHieu) as Rev;

  it('bản vẽ: lập bản vẽ và phiên bản thiết kế; ghi nhận duyệt phải có tệp, người duyệt, văn bản duyệt; bản đã duyệt giữ nguyên (không sửa, không thêm tệp)', async () => {
    const body = { soHieu: 'KC-T2-01', ten: 'Kết cấu trụ T2 (giả lập)', boMon: 'Kết cấu', hangMucId: bridgeId };
    await post(keeper, `/du-an/${projectId}/ban-ve`, body, 403);
    const created = (await post(engineer, `/du-an/${projectId}/ban-ve`, body)) as Drawing;
    drawingId = created.id;
    expect(created).toMatchObject({ soHieu: 'KC-T2-01', banHienHanh: null, banHoanCong: null, soPhienBan: 0, phienBan: [] });
    await post(engineer, `/du-an/${projectId}/ban-ve`, body, 409); // trùng số hiệu
    await post(engineer, `/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'DC1', loai: 'DIEU_CHINH' }, 409); // chưa có bản thiết kế được duyệt
    let d = (await post(engineer, `/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'A', loai: 'THIET_KE' })) as Drawing;
    const a = revOf(d, 'A');
    expect(a).toMatchObject({ trangThai: 'NHAP', laBanHienHanh: false, soTep: 0 });
    expect(d).toMatchObject({ banHienHanh: null, soBanChoDuyet: 1 });
    await post(chief, `/ban-ve/phien-ban/${a.id}/duyet`, approval(), 400); // chưa có tệp bản vẽ
    await upload(engineer, 'DrawingRevision', a.id, 'KC-T2-01-A.pdf');
    await post(engineer, `/ban-ve/phien-ban/${a.id}/duyet`, approval(), 403); // kỹ thuật hiện trường không có quyền ghi nhận duyệt
    await post(chief, `/ban-ve/phien-ban/${a.id}/duyet`, approval({ vanBanDuyet: ' ' }), 400);
    // GY-0033: tên gõ bừa, số văn bản chỉ có số, ngày duyệt ở tương lai thì không nhận.
    await post(chief, `/ban-ve/phien-ban/${a.id}/duyet`, approval({ nguoiDuyet: 'vtpp' }), 400);
    await post(chief, `/ban-ve/phien-ban/${a.id}/duyet`, approval({ vanBanDuyet: '113' }), 400);
    await post(chief, `/ban-ve/phien-ban/${a.id}/duyet`, approval({ ngayDuyet: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10) }), 400);
    d = (await post(chief, `/ban-ve/phien-ban/${a.id}/duyet`, approval())) as Drawing;
    expect(revOf(d, 'A')).toMatchObject({ trangThai: 'DA_DUYET', laBanHienHanh: true, nguoiDuyet: 'Chủ đầu tư giả lập', vanBanDuyet: 'QĐ-01/2026 (giả lập)', soTep: 1 });
    expect(d).toMatchObject({ banHienHanh: { kyHieu: 'A', loai: 'THIET_KE' }, soBanChoDuyet: 0 });
    // Bản đã duyệt giữ nguyên.
    await put(engineer, `/ban-ve/phien-ban/${a.id}`, { kyHieu: 'A1' }, 409);
    await upload(engineer, 'DrawingRevision', a.id, 'them-sau-khi-duyet.pdf', 404);
    await post(chief, `/ban-ve/phien-ban/${a.id}/duyet`, approval(), 409);
    await get(outsider, `/ban-ve/${drawingId}`, 404);
    await get(outsider, `/du-an/${projectId}/ban-ve`, 404);
  });

  it('PL-07: bản vẽ điều chỉnh chưa duyệt không thành bản hiện hành; người lập không tự ghi nhận duyệt; duyệt xong mới thay bản cũ, bản cũ vẫn giữ; hủy bản đã duyệt thì lùi về bản trước', async () => {
    // Chỉ huy trưởng lập bản điều chỉnh (có cả quyền ghi nhận duyệt) để kiểm "người lập không tự ghi nhận".
    let d = (await post(chief, `/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'B', loai: 'DIEU_CHINH', noiDungThayDoi: 'Tăng chiều dày bệ trụ (giả lập)' })) as Drawing;
    const b = revOf(d, 'B');
    await upload(chief, 'DrawingRevision', b.id, 'KC-T2-01-B.pdf');
    d = (await get(keeper, `/ban-ve/${drawingId}`)) as Drawing;
    // Bản điều chỉnh đã có tệp nhưng CHƯA duyệt: bản hiện hành vẫn là bản thiết kế A.
    expect(d).toMatchObject({ banHienHanh: { kyHieu: 'A', loai: 'THIET_KE' }, soBanChoDuyet: 1 });
    expect(revOf(d, 'B')).toMatchObject({ trangThai: 'NHAP', laBanHienHanh: false });
    expect(revOf(d, 'A').laBanHienHanh).toBe(true);
    expect(((await get(keeper, `/du-an/${projectId}/ban-ve`)) as Drawing[])[0]).toMatchObject({ banHienHanh: { kyHieu: 'A' }, soBanChoDuyet: 1 });
    await post(chief, `/ban-ve/phien-ban/${b.id}/duyet`, approval(), 403); // người lập không tự ghi nhận duyệt (PL-07, IAM-02)
    expect(((await get(keeper, `/ban-ve/${drawingId}`)) as Drawing).banHienHanh).toMatchObject({ kyHieu: 'A' });
    await post(engineer, `/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'b', loai: 'DIEU_CHINH' }, 409); // trùng ký hiệu
    d = (await post(director, `/ban-ve/phien-ban/${b.id}/duyet`, approval({ nguoiDuyet: 'Tư vấn thiết kế giả lập', vanBanDuyet: 'CV-22/2026 (giả lập)', ngayDuyet: '2026-09-10' }))) as Drawing;
    expect(d.banHienHanh).toMatchObject({ kyHieu: 'B', loai: 'DIEU_CHINH' });
    // Bản cũ giữ nguyên: vẫn còn, vẫn là bản đã duyệt, chỉ không còn là bản hiện hành.
    expect(revOf(d, 'A')).toMatchObject({ trangThai: 'DA_DUYET', laBanHienHanh: false, soTep: 1, vanBanDuyet: 'QĐ-01/2026 (giả lập)' });
    expect(d.phienBan.map((r) => r.kyHieu)).toEqual(['A', 'B']);
    // Hủy bản đã duyệt ghi nhầm: cần quyền ghi nhận duyệt và lý do; bản hiện hành lùi về bản trước.
    await post(engineer, `/ban-ve/phien-ban/${b.id}/huy`, { lyDo: 'Hủy trộm' }, 403);
    await post(director, `/ban-ve/phien-ban/${b.id}/huy`, {}, 400);
    d = (await post(director, `/ban-ve/phien-ban/${b.id}/huy`, { lyDo: 'Ghi nhầm văn bản duyệt (giả lập)' })) as Drawing;
    expect(d.banHienHanh).toMatchObject({ kyHieu: 'A' });
    expect(revOf(d, 'B')).toMatchObject({ trangThai: 'HUY', laBanHienHanh: false });
    expect(d.lichSu.map((h) => h.thaoTac)).toEqual(['LAP', 'THEM_PHIEN_BAN', 'DUYET_PHIEN_BAN', 'THEM_PHIEN_BAN', 'DUYET_PHIEN_BAN', 'HUY_PHIEN_BAN']);
    // Bản hoàn công: tính riêng, không thay bản để thi công; người lập không tự ghi nhận duyệt.
    d = (await post(engineer, `/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'HC1', loai: 'HOAN_CONG' })) as Drawing;
    const hc = revOf(d, 'HC1');
    await upload(engineer, 'DrawingRevision', hc.id, 'KC-T2-01-HC1.pdf');
    expect(((await get(keeper, `/ban-ve/${drawingId}`)) as Drawing).banHoanCong).toBeNull();
    d = (await post(chief, `/ban-ve/phien-ban/${hc.id}/duyet`, approval({ ngayDuyet: '2026-11-01' }))) as Drawing;
    expect(d).toMatchObject({ banHienHanh: { kyHieu: 'A' }, banHoanCong: { kyHieu: 'HC1' } });
    expect(revOf(d, 'HC1')).toMatchObject({ laBanHoanCongHienHanh: true, laBanHienHanh: false });
  });

  it('gói xuất đúng cây và đủ tệp: thư mục theo cây danh mục, đủ tệp của mục và của tài liệu tự gom (hợp đồng, biên bản, chứng từ lô vật liệu, bản vẽ hoàn công hiện hành), nội dung tệp nguyên vẹn, có mục lục', async () => {
    type Entry = { ma: string; duongDan: string; trangThai: string | null; taiLieu: { nguon: string; ten: string; tep: { tenTep: string; duongDan: string; sha256: string }[] }[]; tep: { tenTep: string; duongDan: string; sha256: string }[] };
    await post(engineer, `/du-an/${projectId}/ho-so-hoan-thanh/khoi-tao`);
    const tree = (await get(engineer, `/du-an/${projectId}/ho-so-hoan-thanh`)).muc as { id: string; ma: string; soTaiLieuTuGom: number; trangThai: string | null }[];
    const idOf = (ma: string) => tree.find((m) => m.ma === ma)!.id;
    // Tự gom từ hai nguồn mới của M6-2: hai lô vật liệu có chứng từ (lô đã hủy không tính); bản vẽ có bản hoàn công đã duyệt.
    expect(tree.find((m) => m.ma === 'B.3')).toMatchObject({ soTaiLieuTuGom: 2, trangThai: 'DANG_LAP' });
    expect(tree.find((m) => m.ma === 'B.4.CAU')).toMatchObject({ soTaiLieuTuGom: 1, trangThai: 'DANG_LAP' });
    await upload(editor, 'Contract', contractId, 'hop-dong-da-ky.pdf');
    await t.prisma.attachment.create({ data: { projectId, entityType: 'AcceptanceRecord', entityId: recordId, fileName: 'bien-ban-da-ky.pdf', mimeType: 'application/pdf', size: 3, sha256: 'sai-ma-bam', storageKey: 'khong/co-tep' } }); // tệp hỏng: không được lọt vào gói
    await upload(engineer, 'AcceptanceRecord', recordId, 'bien-ban-da-ky.pdf');
    await upload(engineer, 'CompletionItem', idOf('C'), 'van-ban: yeu cau cua chu dau tu.pdf');
    await upload(engineer, 'CompletionItem', idOf('C'), 'trung-ten.pdf');
    await upload(engineer, 'CompletionItem', idOf('C'), 'trung-ten.pdf'); // trùng tên: trong gói thành "trung-ten (2).pdf"
    await post(engineer, `/ho-so-hoan-thanh/muc/${idOf('B.2.CAU')}/trang-thai`, { trangThai: 'DU' });
    await post(engineer, `/ho-so-hoan-thanh/muc/${idOf('B.1')}/trang-thai`, { trangThai: 'KHONG_AP_DUNG', lyDo: 'Kiểm thử gói xuất (giả lập)' });

    const index = await get(keeper, `/du-an/${projectId}/ho-so-hoan-thanh/muc-luc`);
    const entries = index.muc as Entry[];
    expect(index).toMatchObject({ du: false, trangThaiDoiChieu: 'CHUA-DOI-CHIEU' });
    expect(entries.map((e) => e.duongDan)).toEqual([
      'A Hợp đồng', 'A Hợp đồng/A.1 Hợp đồng thi công và các phụ lục',
      'B Hồ sơ quản lý chất lượng thi công', 'B Hồ sơ quản lý chất lượng thi công/B.1 Nhật ký thi công',
      'B Hồ sơ quản lý chất lượng thi công/B.2 Biên bản nghiệm thu', 'B Hồ sơ quản lý chất lượng thi công/B.2 Biên bản nghiệm thu/B.2.CAU Biên bản nghiệm thu — Cầu chính (giả lập)',
      'B Hồ sơ quản lý chất lượng thi công/B.3 Hồ sơ vật liệu- chứng từ xuất xứ, chất lượng, kết quả thí nghiệm',
      'B Hồ sơ quản lý chất lượng thi công/B.4 Bản vẽ hoàn công', 'B Hồ sơ quản lý chất lượng thi công/B.4 Bản vẽ hoàn công/B.4.CAU Bản vẽ hoàn công — Cầu chính (giả lập)',
      'C Tài liệu khác theo yêu cầu của chủ đầu tư',
    ]);
    const entry = (ma: string) => entries.find((e) => e.ma === ma) as Entry;
    const pathsOf = (e: Entry) => [...e.tep, ...e.taiLieu.flatMap((d) => d.tep)].map((f) => f.duongDan);
    expect(pathsOf(entry('A.1'))).toEqual(['A Hợp đồng/A.1 Hợp đồng thi công và các phụ lục/Hợp đồng HĐ-HSVL-01/hop-dong-da-ky.pdf']);
    expect(entry('B.3').taiLieu.map((d) => d.tep.map((f) => f.tenTep))).toEqual([['xuat-xu-cat.pdf', 'chat-luong-cat.pdf'], ['xuat-xu-thep.pdf', 'chat-luong-thep.pdf', 'hop-quy-thep.pdf']]);
    // Chỉ bản hoàn công hiện hành vào gói; bản thiết kế, bản điều chỉnh đã hủy không vào mục bản vẽ hoàn công.
    expect(entry('B.4.CAU').taiLieu.map((d) => d.tep.map((f) => f.tenTep))).toEqual([['KC-T2-01-HC1.pdf']]);
    expect(entry('C').tep.map((f) => f.duongDan)).toEqual(['van-ban- yeu cau cua chu dau tu.pdf', 'trung-ten.pdf', 'trung-ten (2).pdf'].map((n) => `C Tài liệu khác theo yêu cầu của chủ đầu tư/${n}`));
    expect(entry('B.2.CAU').trangThai).toBe('DU');

    const zip = await JSZip.loadAsync(await download(`/du-an/${projectId}/ho-so-hoan-thanh/goi`, keeper));
    const files = Object.values(zip.files).filter((f) => !f.dir).map((f) => f.name).sort();
    const listed = entries.flatMap(pathsOf);
    const broken = listed.filter((p) => p.endsWith('bien-ban-da-ky.pdf'))[0]; // bản ghi tệp hỏng tạo trước nên giữ tên gốc
    // Đủ tệp: mọi tệp trong mục lục (trừ tệp hỏng) đều có trong gói, không thừa tệp nào ngoài mục lục và danh sách tệp lỗi.
    expect(files).toEqual([...listed.filter((p) => p !== broken), 'MUC-LUC.xlsx', 'TEP-LOI.txt'].sort());
    expect(listed).toHaveLength(12);
    expect(await zip.file('TEP-LOI.txt')!.async('string')).toContain(broken);
    // Đúng cây: mọi mục áp dụng có thư mục (kể cả mục chưa có tệp); mục "không áp dụng" không có thư mục.
    const dirs = new Set(Object.values(zip.files).filter((f) => f.dir).map((f) => f.name.replace(/\/$/, '')));
    for (const e of entries) expect(dirs.has(e.duongDan), e.duongDan).toBe(e.trangThai !== 'KHONG_AP_DUNG');
    // Nội dung nguyên vẹn: mã băm của tệp trong gói khớp mã băm lưu lúc tải lên và khớp nội dung đã tải.
    for (const e of entries) {
      for (const f of [...e.tep, ...e.taiLieu.flatMap((d) => d.tep)]) {
        if (f.duongDan === broken) continue;
        const data = await zip.file(f.duongDan)!.async('nodebuffer');
        expect(createHash('sha256').update(data).digest('hex'), f.duongDan).toBe(f.sha256);
      }
    }
    const lastName = (p: string) => p.slice(p.lastIndexOf('/') + 1);
    for (const p of listed.filter((x) => x !== broken && !lastName(x).startsWith('trung-ten') && !lastName(x).startsWith('bien-ban') && !lastName(x).startsWith('van-ban'))) {
      expect((await zip.file(p)!.async('nodebuffer')).equals(contents.get(lastName(p))!), p).toBe(true);
    }
    // Mục lục trong gói: có dòng cho từng tệp, ghi rõ tệp lỗi và mục không áp dụng kèm lý do.
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await zip.file('MUC-LUC.xlsx')!.async('nodebuffer')) as unknown as ArrayBuffer);
    const text = JSON.stringify(wb.worksheets[0].getSheetValues());
    for (const name of ['hop-dong-da-ky.pdf', 'hop-quy-thep.pdf', 'KC-T2-01-HC1.pdf', 'KHÔNG CÓ TRONG GÓI', 'Không áp dụng: Kiểm thử gói xuất (giả lập)', 'CHUA-DOI-CHIEU']) expect(text).toContain(name);
    // Xuất riêng mục lục Excel; mỗi lần xuất gói có ghi nhật ký; người dự án khác không xuất được.
    const wb2 = new ExcelJS.Workbook();
    await wb2.xlsx.load((await download(`/du-an/${projectId}/ho-so-hoan-thanh/muc-luc/xuat-excel`, keeper)) as unknown as ArrayBuffer);
    expect(JSON.stringify(wb2.worksheets[0].getSheetValues())).toContain('hop-quy-thep.pdf');
    expect(await t.prisma.auditLog.count({ where: { entityType: 'CompletionDossier', entityId: projectId, action: 'XUAT_GOI', userId: keeper.id } })).toBe(1);
    await download(`/du-an/${projectId}/ho-so-hoan-thanh/goi`, outsider, 404);
    await get(outsider, `/du-an/${projectId}/ho-so-hoan-thanh/muc-luc`, 404);
  });
});
