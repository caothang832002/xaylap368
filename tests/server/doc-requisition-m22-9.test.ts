// M22-9 (docs/58 mục H; PL-17, PL-18 — CHUA-DOI-CHIEU): đọc phiếu đề nghị vật tư bằng giấy → đề xuất vật tư NHÁP (M9-3).
// Kiểm thử bắt buộc mục H: (1) bộ giả lập trích đúng dòng, ghép đúng vật tư qua bí danh sau lần chọn tay đầu; (2) chỉ tạo đề xuất nháp,
// không trình, không duyệt; (3) cảnh báo vượt "được phép dùng" và thiếu định mức; (4) chức năng tắt ở sổ AI hoặc OCR chưa cấu hình → nút
// ẩn, API từ chối bằng lời tiếng Việt; (5) AiProposal.reviewed ghi các ô người kiểm đã sửa. Dữ liệu đều là giả lập.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AI_FUNCTIONS } from '../../app/server/src/ai/ai-registry.js';
import { DEFAULT_DOC_PHIEU_CONFIG, extractDocument, extractRequisition, mergeDocPhieuConfig } from '../../app/server/src/ai/document-extract.js';
import { matchWbs, requisitionWarnings } from '../../app/server/src/ai/document-match.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner } from './helpers/fixtures.js';

const SAMPLES = JSON.parse(readFileSync(new URL('../../data/gia-lap/m22-van-ban-phieu-mau.json', import.meta.url), 'utf8')) as { mau: { deNghiVatTu: string[] } };
const fill = (values: Record<string, string>, lowLine?: number) =>
  SAMPLES.mau.deNghiVatTu.map((l, i) => (lowLine !== undefined && i === lowLine ? '[40%] ' : '') + l.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => values[k] ?? '')).join('\n');
const blocksOf = (text: string) => text.split('\n').map((t) => ({ page: 1, text: t, confidence: 9500, box: null }));
const config = DEFAULT_DOC_PHIEU_CONFIG;
const Q = 10_000n;
const BASE = {
  tenCongTruong: 'CẦU GIẢ LẬP', soPhieu: 'DN-0012',
  tenVatTu1: 'XM PC40 bao', donVi1: 'tấn', sl1: '18', ngayCan1: '10/12', hangMuc1: 'HM-01 Mố cầu M1', ghiChu1: 'Đổ bê tông mố',
  tenVatTu2: 'Thép D16', donVi2: 'kg', sl2: '1.250,5', ngayCan2: '12/12/2026', hangMuc2: 'Trụ cầu T1', ghiChu2: '',
};

describe('M22-9: trích phiếu đề nghị vật tư (hàm thuần)', () => {
  it('H số 1: nhận loại phiếu, số phiếu, ngày; trích đúng các dòng (ngày cần "dd/mm" lấy năm của phiếu); không trích họ tên người đề nghị', () => {
    const blocks = blocksOf(fill(BASE));
    expect(extractDocument(blocks, config).loai).toBe('DE_NGHI_VAT_TU');
    const r = extractRequisition(blocks, config);
    expect(r.truong.soChungTu?.giaTri).toBe('DN-0012');
    expect(r.truong.ngay?.giaTri).toBe('2026-12-05');
    expect(r.dong).toHaveLength(2);
    expect(r.dong[0]).toMatchObject({ tenHang: 'XM PC40 bao', donVi: 'tấn', soLuong: '18.0000', ngayCan: '2026-12-10', hangMuc: 'HM-01 Mố cầu M1', ghiChu: 'Đổ bê tông mố' });
    expect(r.dong[1]).toMatchObject({ tenHang: 'Thép D16', donVi: 'kg', soLuong: '1250.5000', ngayCan: '2026-12-12', hangMuc: 'Trụ cầu T1' });
    expect(r.dong[0]!.doTinCay.soLuong).toBe(9500);
    expect(JSON.stringify(r)).not.toContain('Trần Văn Giả');
  });

  it('chữ viết tay đọc kém: độ tin cậy dòng thấp truyền sang từng ô (ô đỏ dưới ngưỡng cấu hình)', () => {
    const lines = fill(BASE).split('\n');
    const blocks = lines.map((t, i) => ({ page: 1, text: t, confidence: i === 5 ? 4000 : 9500, box: null }));
    const r = extractRequisition(blocks, config);
    expect(r.dong[0]!.doTinCay.ten).toBeLessThan(config.nguongDo);
    expect(r.dong[1]!.doTinCay.ten).toBeGreaterThanOrEqual(config.nguongVang);
  });

  it('gợi ý hạng mục theo mã hoặc tên gần đúng; mơ hồ thì không gợi ý', () => {
    const nodes = [{ id: 'a', code: 'HM-01', name: 'Mố cầu M1' }, { id: 'b', code: 'HM-02', name: 'Trụ cầu T1' }, { id: 'c', code: 'HM-03', name: 'Trụ cầu T2' }];
    expect(matchWbs('HM-01 Mố cầu M1', nodes, config)).toEqual({ wbsNodeId: 'a', cach: 'MA' });
    expect(matchWbs('Trụ cầu T1', nodes, config)).toEqual({ wbsNodeId: 'b', cach: 'TEN_GAN_DUNG' });
    expect(matchWbs('Trụ cầu', nodes, config)).toBeNull();
    expect(matchWbs(null, nodes, config)).toBeNull();
  });

  it('H số 3 (hàm): vượt được phép dùng tính lũy kế đề xuất khác + các dòng trước của phiếu; thiếu định mức khi dòng BOQ hoặc hạng mục không có định mức', () => {
    const demand = new Map([['L1:M1', 35n * Q]]);
    const requested = new Map([['L1:M1', 20n * Q]]);
    const line = (extra: object) => ({ tenHang: 'XM', materialId: 'M1', materialName: 'Xi măng', wbsNodeId: 'W1', wbsName: 'HM-01', boqLineKey: 'L1', mainQuantity: 10n * Q, normCandidates: 1, ...extra });
    const w = requisitionWarnings([line({}), line({ mainQuantity: 6n * Q }), line({ boqLineKey: null, wbsNodeId: 'W2', normCandidates: 0 }), line({ boqLineKey: 'L9' })], demand, requested);
    expect(w.map((x) => [x.ma, x.dong])).toEqual([['VUOT_DUOC_PHEP_DUNG', 2], ['THIEU_DINH_MUC', 3], ['THIEU_DINH_MUC', 4]]);
    expect(w[0]!.noiDung).toContain('36.0000');
  });

  it('sổ AI có chức năng DOC_DE_NGHI_VAT_TU; cấu hình cũ chưa có phần đề nghị vật tư vẫn đọc được (dùng mặc định)', () => {
    expect(AI_FUNCTIONS.some((f) => f.ma === 'DOC_DE_NGHI_VAT_TU')).toBe(true);
    const { deNghiVatTu: _omit, ...old } = DEFAULT_DOC_PHIEU_CONFIG;
    const merged = mergeDocPhieuConfig({ ...old, dichVuOcr: 'gia-lap' });
    expect(merged.dichVuOcr).toBe('gia-lap');
    expect(merged.deNghiVatTu.tieuDeCot.tenVatTu).toEqual(DEFAULT_DOC_PHIEU_CONFIG.deNghiVatTu.tieuDeCot.tenVatTu);
  });
});

type View = {
  id: string; loai: string; trangThai: string; vetAiId: string; deXuatId: string | null;
  truong: Record<string, { giaTri: string }>;
  dong: { id: string; tenHang: string; vatTuId: string | null; cachGhep: string | null; soLuong: string; heSoQuyDoi: string | null; ngayCan: string | null; hangMucId: string | null; dongBoqKey: string | null; doTinCay: { ten: { mau: string } | null } }[];
  canhBao: { ma: string; dong?: number; noiDung: string }[];
};

describe.skipIf(!hasDatabase)('M22-9: đọc phiếu đề nghị vật tư qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let chief: TestUser;
  let keeper: TestUser;
  let engineer: TestUser;
  let admin: TestUser;
  let cementId: string;
  let steelId: string;
  let wbs1: string;
  let wbs2: string;
  let lineA: string;
  const tag = uniq('dn').replace(/-/g, '');
  const cementName = `Xi măng PC40 ${tag}`;
  const steelName = `Thép D16 ${tag}`;
  const slipCement = `Ximang PC40 bao ${tag}`;
  let seq = 0;

  const values = (extra: Record<string, string> = {}) => ({ ...BASE, tenVatTu1: slipCement, tenVatTu2: steelName, soPhieu: `DN-${tag}-${++seq}`, ...extra });
  const send = async (user: TestUser, text: string, status = 201, fields: Record<string, string> = { loai: 'DE_NGHI_VAT_TU' }) => {
    const res = await api(t.app, user).upload(`/du-an/${projectId}/doc-phieu`, Buffer.from(text, 'utf8'), `phieu-de-nghi-${++seq}.txt`, fields);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const call = async (method: 'post' | 'put' | 'get', user: TestUser, url: string, body?: object, status = method === 'post' ? 201 : 200) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const toggle = (dangBat: boolean) => call('put', admin, '/ai/so-dang-ky/DOC_DE_NGHI_VAT_TU/dang-bat', { dangBat });
  const setOcr = (dichVuOcr: string) => call('put', admin, '/cau-hinh/doc-phieu', { ...DEFAULT_DOC_PHIEU_CONFIG, dichVuOcr });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (đọc phiếu đề nghị)');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }]);
    const officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    cementId = (await call('post', supply, '/vat-tu', { ma: uniq('XM'), ten: cementName, donVi: 'tấn' })).id;
    steelId = (await call('post', supply, '/vat-tu', { ma: uniq('THEP'), ten: steelName, donVi: 'kg' })).id;
    wbs1 = (await t.prisma.wbsNode.create({ data: { projectId, kind: 'HANG_MUC', code: 'HM-01', name: 'Mố cầu M1', sortOrder: 1 } })).id;
    wbs2 = (await t.prisma.wbsNode.create({ data: { projectId, kind: 'HANG_MUC', code: 'HM-02', name: 'Trụ cầu T1', sortOrder: 2 } })).id;
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (M22-9)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập (M22-9)', ['THANH_VIEN_LIEN_DANH'], true);
    const contract = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-M22-9'), ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000', phan: [{ ma: 'P1', ten: 'Cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const v1 = contract.versions[0].id;
    const boq = async (maHieu: string, hangMucId: string) => (await call('post', officer, `/phien-ban/${v1}/boq`, { phanId: contract.parts[0].id, maHieu, noiDung: `Bê tông ${maHieu}`, donVi: 'm3', khoiLuong: '100', donGia: '2500000', hangMucId })).lineKey as string;
    lineA = await boq('BT-01', wbs1);
    await boq('BT-02', wbs2);
    await activateVersion(t.prisma, v1, '2026-08-01');
    // Định mức: 0,35 tấn xi măng / m3 bê tông mố → được phép dùng 35 tấn. Trụ T1 không có định mức thép.
    await call('put', officer, `/phien-ban/${v1}/dinh-muc`, { dong: [{ dongBoqKey: lineA, vatTuId: cementId, dinhMuc: '0.35' }] }, 200);
    // Đã có đề xuất khác 20 tấn đang chờ duyệt cho cùng dòng BOQ.
    const earlier = await call('post', chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-11-20', dong: [{ vatTuId: cementId, soLuong: '20', dongBoqKey: lineA, hangMucId: wbs1 }] });
    await call('post', chief, `/de-xuat-vat-tu/${earlier.id}/gui`, undefined);
  });

  afterAll(async () => {
    await t?.prisma.aiFunctionRegistration.deleteMany({ where: { code: 'DOC_DE_NGHI_VAT_TU' } });
    await t?.prisma.appSetting.deleteMany({ where: { key: 'docPhieu' } });
    await t?.app.close();
  });

  it('H số 4: OCR chưa cấu hình hoặc chức năng bị tắt ở sổ AI → không khả dụng (nút ẩn), API từ chối bằng lời tiếng Việt; người không có quyền bị chặn', async () => {
    await t.prisma.appSetting.deleteMany({ where: { key: 'docPhieu' } });
    const off = await call('get', chief, `/du-an/${projectId}/doc-phieu/kha-dung?loai=DE_NGHI_VAT_TU`);
    expect(off.khaDung).toBe(false);
    expect((await send(chief, fill(values()), 409)).message).toMatch(/Chưa cấu hình dịch vụ đọc chữ/);
    await setOcr('gia-lap');
    expect((await call('get', chief, `/du-an/${projectId}/doc-phieu/kha-dung?loai=DE_NGHI_VAT_TU`)).khaDung).toBe(true);
    await toggle(false);
    const disabled = await call('get', chief, `/du-an/${projectId}/doc-phieu/kha-dung?loai=DE_NGHI_VAT_TU`);
    expect(disabled.khaDung).toBe(false);
    expect(disabled.lyDo.join(' ')).toMatch(/đọc phiếu đề nghị vật tư đã bị người giám sát tắt/);
    expect((await send(chief, fill(values()), 409)).message).toMatch(/đọc phiếu đề nghị vật tư đã bị người giám sát tắt/);
    // Tắt riêng chức năng này không ảnh hưởng nút "Đọc phiếu" giao hàng của M22-7.
    expect((await call('get', keeper, `/du-an/${projectId}/doc-phieu/kha-dung`)).khaDung).toBe(true);
    await toggle(true);
    // Kỹ thuật hiện trường không có VAT_TU_DE_XUAT hay DOC_PHIEU.
    await send(engineer, fill(values()), 403);
    // Chỉ huy trưởng (người lập đề xuất) không đọc được phiếu giao hàng (cần DOC_PHIEU).
    await send(chief, fill(values()), 403, { loai: 'PHIEU_GIAO' });
  });

  it('H số 1, 2, 3, 5: đọc → ghép vật tư, hạng mục, dòng BOQ, cảnh báo; ô đỏ phải chọn lại; chỉ tạo đề xuất NHÁP; vết AiProposal; lần sau ghép qua bí danh', async () => {
    // Dòng 1 viết tay đọc kém (40%).
    const view = (await send(chief, fill(values(), 5))) as View;
    expect(view).toMatchObject({ loai: 'DE_NGHI_VAT_TU', trangThai: 'CHO_KIEM' });
    expect(view.truong.ngay!.giaTri).toBe('2026-12-05');
    expect(view.dong).toHaveLength(2);
    // Tên trên phiếu "XM PC40 bao …" chưa ghép được; thép ghép theo tên, hạng mục theo tên gần đúng.
    expect(view.dong[0]).toMatchObject({ tenHang: slipCement, vatTuId: null, ngayCan: '2026-12-10', hangMucId: wbs1, soLuong: '18.0000' });
    expect(view.dong[0]!.doTinCay.ten!.mau).toBe('DO');
    expect(view.dong[1]).toMatchObject({ vatTuId: steelId, cachGhep: 'TEN_GAN_DUNG', hangMucId: wbs2, soLuong: '1250.5000', heSoQuyDoi: '1.0000', dongBoqKey: null });
    expect(view.canhBao.map((w) => [w.ma, w.dong])).toEqual([['CHUA_GHEP', 1], ['THIEU_DINH_MUC', 2]]);
    const proposal = await t.prisma.aiProposal.findUnique({ where: { id: view.vetAiId } });
    expect(proposal).toMatchObject({ feature: 'DOC_DE_NGHI_VAT_TU', providerCode: 'gia-lap', external: false, reviewedAt: null });

    // Chưa chọn lại ô đỏ: không tạo được.
    const missing = await call('post', chief, `/doc-phieu/${view.id}/tao-de-xuat`, {}, 400);
    expect(missing.chiTiet.join(' ')).toMatch(/Dòng 1: chưa chọn vật tư/);
    // Người kiểm chọn vật tư (nhớ bí danh), nhập lại số lượng, ngày cần, hạng mục → tự gợi ý dòng BOQ có định mức → cảnh báo vượt được phép dùng.
    let reviewed = (await call('put', chief, `/doc-phieu/${view.id}`, { dong: [{ id: view.dong[0]!.id, vatTuId: cementId, soLuong: '18' }] })) as View;
    expect(reviewed.dong[0]).toMatchObject({ vatTuId: cementId, cachGhep: 'NGUOI_CHON', dongBoqKey: lineA });
    expect(reviewed.canhBao.map((w) => w.ma)).toEqual(['VUOT_DUOC_PHEP_DUNG', 'THIEU_DINH_MUC']);
    expect(reviewed.canhBao[0]!.noiDung).toMatch(/38\.0000.*35\.0000/);
    const red = await call('post', chief, `/doc-phieu/${view.id}/tao-de-xuat`, {}, 400);
    expect(red.chiTiet.join(' ')).toMatch(/Dòng 1: ngày cần đọc kém \(ô đỏ\)/);
    expect(red.chiTiet.join(' ')).toMatch(/Dòng 1: hạng mục đọc kém \(ô đỏ\)/);
    reviewed = (await call('put', chief, `/doc-phieu/${view.id}`, { dong: [{ id: view.dong[0]!.id, ngayCan: '2026-12-11', hangMucId: wbs1, ghiChu: 'Đổ bê tông mố M1' }] })) as View;

    // Thủ kho (DOC_PHIEU, không có VAT_TU_DE_XUAT) kiểm được nhưng không tạo được đề xuất.
    await call('get', keeper, `/doc-phieu/${view.id}`);
    await call('post', keeper, `/doc-phieu/${view.id}/tao-de-xuat`, {}, 403);
    // Cảnh báo không chặn: vẫn tạo được đề xuất NHÁP, chưa gửi, chưa duyệt.
    const made = await call('post', chief, `/doc-phieu/${view.id}/tao-de-xuat`, {});
    expect(made.lanDoc).toMatchObject({ trangThai: 'DA_TAO_NHAP', deXuatId: made.deXuatId });
    const requisition = await call('get', chief, `/de-xuat-vat-tu/${made.deXuatId}`);
    expect(requisition).toMatchObject({ trangThai: 'NHAP', guiLuc: null, nguoiQuyetDinhId: null, nguoiLapId: chief.id });
    expect(requisition.dong.map((d: { vatTuId: string; soLuong: string; ngayCan: string; hangMucId: string; dongBoqKey: string | null }) => [d.vatTuId, d.soLuong, String(d.ngayCan).slice(0, 10), d.hangMucId, d.dongBoqKey])).toEqual([
      [cementId, '18.0000', '2026-12-11', wbs1, lineA],
      [steelId, '1250.5000', '2026-12-12', wbs2, null],
    ]);
    expect(requisition.dong[0].dinhMuc).toMatchObject({ vuot: true });
    // Ảnh phiếu gốc đính kèm vào đề xuất, cùng mã băm.
    const attached = await t.prisma.attachment.findMany({ where: { entityType: 'MaterialRequisition', entityId: made.deXuatId } });
    expect(attached).toHaveLength(1);
    // H số 5: AiProposal.reviewed ghi đúng các ô người kiểm đã sửa (không ghi ô không đổi).
    const after = await t.prisma.aiProposal.findUnique({ where: { id: view.vetAiId } });
    expect(after!.reviewedById).toBe(chief.id);
    const edits = (after!.reviewed as { loaiNhap: string; cacTruongDaSua: { truong: string; giaTriAi: unknown; giaTriNguoi: unknown }[] });
    expect(edits.loaiNhap).toBe('DE_NGHI_VAT_TU');
    expect(edits.cacTruongDaSua.map((e) => e.truong).sort()).toEqual(['dong[1].dongBoqKey', 'dong[1].ghiChu', 'dong[1].heSoQuyDoi', 'dong[1].ngayCan', 'dong[1].vatTuId']);
    expect(edits.cacTruongDaSua.find((e) => e.truong === 'dong[1].ngayCan')).toMatchObject({ giaTriAi: '2026-12-10', giaTriNguoi: '2026-12-11' });

    // Lần đọc sau: tên trên phiếu ghép qua bí danh người kiểm đã chọn; cùng ảnh → cảnh báo trùng ảnh.
    const again = (await send(chief, fill(values()))) as View;
    expect(again.dong[0]).toMatchObject({ vatTuId: cementId, cachGhep: 'BI_DANH', dongBoqKey: lineA });
    const text = fill(values());
    await send(chief, text);
    const dup = (await send(chief, text)) as View;
    expect(dup.canhBao.some((w) => w.ma === 'TRUNG_MA_BAM_ANH')).toBe(true);
  });
});
