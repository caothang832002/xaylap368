// M6-1 (docs/46 mục M6; PL-05): danh mục hồ sơ hoàn thành — cây mục, tự gom tài liệu đã có, tỷ lệ theo hạng mục.
// Bài bắt buộc của đặc tả thuộc việc này: PL-05 mục bắt buộc thiếu thì hồ sơ chưa đủ. (PL-06, PL-07, gói xuất: việc M6-2.)
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  completeness, completionTemplateFrom, DEFAULT_COMPLETION_TEMPLATE, effectiveStatus, flattenTemplate, planFromTemplate, ratioOf, wbsSubtree, type LeafState,
} from '../../app/server/src/completion/completion-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const leaf = (code: string, status: LeafState['status'], extra: Partial<LeafState> = {}): LeafState => ({ id: code, code, name: `Mục ${code}`, required: true, status, wbsNodeId: null, ...extra });

describe('M6-1: hàm thuần', () => {
  it('PL-05: thiếu một mục bắt buộc thì hồ sơ chưa đủ; mục không bắt buộc thiếu không cản; "không áp dụng" không tính là thiếu; danh mục rỗng là chưa đủ', () => {
    expect(completeness([]).du).toBe(false);
    const rows = [leaf('A.1', 'DU'), leaf('B.1', 'DANG_LAP'), leaf('B.2', 'KHONG_AP_DUNG'), leaf('C', 'CHUA_CO', { required: false })];
    const result = completeness(rows);
    expect(result.du).toBe(false);
    expect(result.thieu.map((m) => m.ma)).toEqual(['B.1']);
    expect(result.tong).toEqual({ soMucBatBuoc: 2, soMucDu: 1, tyLePhanTram: 50 });
    expect(completeness([leaf('A.1', 'DU'), leaf('B.2', 'KHONG_AP_DUNG'), leaf('C', 'CHUA_CO', { required: false })])).toMatchObject({ du: true, thieu: [], tong: { soMucBatBuoc: 1, soMucDu: 1, tyLePhanTram: 100 } });
  });

  it('tỷ lệ theo hạng mục: tính riêng từng hạng mục và phần chung, làm tròn xuống; không có mục bắt buộc áp dụng thì không có tỷ lệ', () => {
    const rows = [leaf('A.1', 'DU'), leaf('B.2.T1', 'DU', { wbsNodeId: 't1' }), leaf('B.4.T1', 'CHUA_CO', { wbsNodeId: 't1' }), leaf('B.5.T1', 'CHUA_CO', { wbsNodeId: 't1' }), leaf('B.2.T2', 'KHONG_AP_DUNG', { wbsNodeId: 't2' })];
    expect(completeness(rows).theoHangMuc).toEqual([
      { hangMucId: null, soMucBatBuoc: 1, soMucDu: 1, tyLePhanTram: 100 },
      { hangMucId: 't1', soMucBatBuoc: 3, soMucDu: 1, tyLePhanTram: 33 },
      { hangMucId: 't2', soMucBatBuoc: 0, soMucDu: 0, tyLePhanTram: null },
    ]);
    expect(ratioOf([])).toEqual({ soMucBatBuoc: 0, soMucDu: 0, tyLePhanTram: null });
  });

  it('trạng thái hiển thị: có tài liệu thì "đang lập", phần mềm không tự ghi "đủ"; "đủ" và "không áp dụng" do người ghi thì giữ nguyên', () => {
    expect(effectiveStatus('CHUA_CO', 0)).toBe('CHUA_CO');
    expect(effectiveStatus('CHUA_CO', 12)).toBe('DANG_LAP');
    expect(effectiveStatus('DANG_LAP', 0)).toBe('DANG_LAP');
    expect(effectiveStatus('DU', 0)).toBe('DU');
    expect(effectiveStatus('KHONG_AP_DUNG', 5)).toBe('KHONG_AP_DUNG');
  });

  it('bộ mục là cấu hình CHUA-DOI-CHIEU: sai dạng hoặc trùng mã thì lấy mặc định; không tự nâng trạng thái đối chiếu; mục theo hạng mục được tách theo hạng mục gốc', () => {
    expect(DEFAULT_COMPLETION_TEMPLATE.trangThaiDoiChieu).toBe('CHUA-DOI-CHIEU');
    expect(completionTemplateFrom(undefined)).toEqual(DEFAULT_COMPLETION_TEMPLATE);
    expect(completionTemplateFrom({ muc: [{ ma: 'X', ten: 'Thiếu bên chịu trách nhiệm', batBuoc: true }] })).toEqual(DEFAULT_COMPLETION_TEMPLATE);
    const dup = { ma: 'X', ten: 'Mục X', benChiuTrachNhiem: 'NHA_THAU', batBuoc: true };
    expect(completionTemplateFrom({ muc: [dup, dup] })).toEqual(DEFAULT_COMPLETION_TEMPLATE);
    expect(completionTemplateFrom({ phienBan: 3, trangThaiDoiChieu: 'DA-DOI-CHIEU', muc: [dup] })).toMatchObject({ phienBan: 3, trangThaiDoiChieu: 'CHUA-DOI-CHIEU', muc: [{ ma: 'X', nguonTuGom: null }] });
    // Mỗi mục lá của bộ mặc định đều ghi rõ bên chịu trách nhiệm (PL-05).
    expect(flattenTemplate(DEFAULT_COMPLETION_TEMPLATE.muc).every((m) => Boolean(m.benChiuTrachNhiem))).toBe(true);

    const plan = planFromTemplate(DEFAULT_COMPLETION_TEMPLATE, [{ id: 'w1', code: 'CAU', name: 'Cầu chính' }, { id: 'w2', code: 'DUONG', name: 'Đường dẫn' }]);
    expect(plan.filter((p) => p.parentCode === 'B.2').map((p) => [p.code, p.wbsNodeId, p.autoSource, p.isGroup])).toEqual([['B.2.CAU', 'w1', 'BIEN_BAN_NGHIEM_THU', false], ['B.2.DUONG', 'w2', 'BIEN_BAN_NGHIEM_THU', false]]);
    expect(plan.find((p) => p.code === 'B.2')).toMatchObject({ isGroup: true, autoSource: null });
    expect(plan.find((p) => p.code === 'B.1')).toMatchObject({ isGroup: false, autoSource: 'NHAT_KY', parentCode: 'B' });
    // Dự án chưa có hạng mục: giữ một mục chung, vẫn tự gom.
    expect(planFromTemplate(DEFAULT_COMPLETION_TEMPLATE, []).find((p) => p.code === 'B.2')).toMatchObject({ isGroup: false, autoSource: 'BIEN_BAN_NGHIEM_THU', wbsNodeId: null });
    expect([...wbsSubtree([{ id: 'a', parentId: null }, { id: 'b', parentId: 'a' }, { id: 'c', parentId: 'b' }, { id: 'd', parentId: null }], 'a')].sort()).toEqual(['a', 'b', 'c']);
  });
});

describe.skipIf(!hasDatabase)('M6-1: danh mục hồ sơ hoàn thành (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let engineer: TestUser; // kỹ thuật hiện trường: lập và cập nhật danh mục
  let chief: TestUser;
  let keeper: TestUser; // thủ kho: chỉ xem
  let outsider: TestUser; // chỉ huy trưởng của dự án khác
  let admin: TestUser;
  let editor: TestUser;
  let director: TestUser;
  let bridgeId: string;
  let pierId: string;
  let roadId: string;
  let contractId: string;

  type Item = { id: string; ma: string; ten: string; mucChaId: string | null; cap: number; laNhom: boolean; trangThai: string | null; trangThaiDaGhi: string | null; soTaiLieuTuGom: number; soTep: number; hangMucId: string | null; nguonTuGom: string | null; nguonChuaCo: boolean; batBuoc: boolean; canhBao: string | null; tyLe?: { soMucBatBuoc: number; soMucDu: number; tyLePhanTram: number | null } };
  type Tree = { daKhoiTao: boolean; trangThaiDoiChieu: string; du: boolean; thieu: { ma: string }[]; tong: { soMucBatBuoc: number; soMucDu: number; tyLePhanTram: number | null }; theoHangMuc: { hangMucId: string | null; maHangMuc: string | null; tenHangMuc: string | null; soMucBatBuoc: number; soMucDu: number; tyLePhanTram: number | null }[]; muc: Item[] };

  const call = async (method: 'get' | 'post' | 'put' | 'delete', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' || method === 'delete' ? await api(t.app, user)[method](url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  const tree = async (user: TestUser = engineer, id = projectId) => (await get(user, `/du-an/${id}/ho-so-hoan-thanh`)) as Tree;
  const item = async (ma: string) => (await tree()).muc.find((m) => m.ma === ma) as Item;
  const upload = (user: TestUser, id: string, name = 'tai-lieu-gia-lap.pdf') => api(t.app, user).upload('/tep', Buffer.from(`tài liệu giả lập ${name} ${Math.random()}`), name, { doiTuong: 'CompletionItem', doiTuongId: id });
  const setStatus = (user: TestUser, id: string, body: object, status = 201) => post(user, `/ho-so-hoan-thanh/muc/${id}/trang-thai`, body, status);
  const record = (number: string, wbsNodeId: string | null, extra: object = {}) =>
    t.prisma.acceptanceRecord.create({ data: { projectId, contractId, type: 'CONG_VIEC', number, date: day('2026-10-05'), wbsNodeId, status: 'DA_KY', conclusion: 'DAT', authorId: engineer.id, signedAt: new Date(), ...extra } });

  beforeAll(async () => {
    t = await createTestApp();
    await t.prisma.appSetting.deleteMany({ where: { key: 'ho-so-hoan-thanh.danh-muc' } });
    projectId = await createProject(t.prisma, 'Dự án hồ sơ hoàn thành giả lập');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (hồ sơ hoàn thành)');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    bridgeId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'CAU', name: 'Cầu chính (giả lập)', kind: 'CAU', sortOrder: 1 } })).id;
    pierId = (await t.prisma.wbsNode.create({ data: { projectId, parentId: bridgeId, code: 'T2', name: 'Trụ T2 (giả lập)', kind: 'TRU' } })).id;
    roadId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'DUONG', name: 'Đường dẫn (giả lập)', kind: 'DUONG', sortOrder: 2 } })).id;
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'ho-so-hoan-thanh.danh-muc' } });
    await t?.close();
  });

  it('khởi tạo danh mục từ bộ mục mặc định (CHUA-DOI-CHIEU): cây mục, mỗi mục có bên chịu trách nhiệm, mục theo hạng mục tách theo hạng mục gốc; chỉ khởi tạo một lần; đúng quyền', async () => {
    const empty = await tree();
    expect(empty).toMatchObject({ daKhoiTao: false, du: false, muc: [], trangThaiDoiChieu: 'CHUA-DOI-CHIEU' });
    await post(keeper, `/du-an/${projectId}/ho-so-hoan-thanh/khoi-tao`, undefined, 403);
    const created = (await post(engineer, `/du-an/${projectId}/ho-so-hoan-thanh/khoi-tao`)) as Tree;
    expect(created.daKhoiTao).toBe(true);
    expect(created.trangThaiDoiChieu).toBe('CHUA-DOI-CHIEU');
    expect(created.muc.map((m) => [m.ma, m.cap, m.laNhom])).toEqual([
      ['A', 1, true], ['A.1', 2, false],
      ['B', 1, true], ['B.1', 2, false], ['B.2', 2, true], ['B.2.CAU', 3, false], ['B.2.DUONG', 3, false], ['B.3', 2, false], ['B.4', 2, true], ['B.4.CAU', 3, false], ['B.4.DUONG', 3, false],
      ['C', 1, false],
    ]);
    expect(created.muc.every((m) => typeof (m as unknown as { benChiuTrachNhiem: string }).benChiuTrachNhiem === 'string')).toBe(true);
    expect(created.muc.find((m) => m.ma === 'B.2.CAU')).toMatchObject({ hangMucId: bridgeId, nguonTuGom: 'BIEN_BAN_NGHIEM_THU', trangThai: 'CHUA_CO', nguonChuaCo: false });
    expect(created.muc.find((m) => m.ma === 'B.3')).toMatchObject({ nguonTuGom: 'CHUNG_CHI_VAT_LIEU', nguonChuaCo: false });
    expect(created.muc.find((m) => m.ma === 'B')).toMatchObject({ trangThai: null, tyLe: { soMucBatBuoc: 6, soMucDu: 0, tyLePhanTram: 0 } });
    // PL-05: chưa có gì thì chưa đủ, mọi mục bắt buộc đều nằm trong danh sách thiếu (mục C không bắt buộc thì không).
    expect(created.du).toBe(false);
    expect(created.thieu.map((m) => m.ma)).toEqual(['A.1', 'B.1', 'B.2.CAU', 'B.2.DUONG', 'B.3', 'B.4.CAU', 'B.4.DUONG']);
    expect(created.tong).toEqual({ soMucBatBuoc: 7, soMucDu: 0, tyLePhanTram: 0 });
    await post(engineer, `/du-an/${projectId}/ho-so-hoan-thanh/khoi-tao`, undefined, 409);
    // Người chỉ xem của dự án xem được.
    expect((await tree(keeper)).muc).toHaveLength(12);
  });

  it('tự gom tài liệu đã có: hợp đồng nhận thầu có hiệu lực, nhật ký đã xác nhận, biên bản nghiệm thu đã ký theo đúng hạng mục (kể cả hạng mục con); bản nháp, đã hủy, nội bộ, bản cũ không gom', async () => {
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (hồ sơ hoàn thành)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const sub = await createPartner(t.prisma, 'Thầu phụ giả lập (hồ sơ hoàn thành)', ['THAU_PHU']);
    const main = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so: 'HĐ-HSHT-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000', phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }] });
    contractId = main.id;
    expect((await item('A.1')).soTaiLieuTuGom).toBe(0); // hợp đồng chưa có hiệu lực thì chưa gom
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    // Hợp đồng giao thầu phụ không thuộc hồ sơ hoàn thành nộp chủ đầu tư.
    const given = await createContractViaApi(t.app, editor, projectId, { chieu: 'GIAO_THAU', so: 'HĐ-HSHT-TP', ngayKy: '2026-08-10', benGiaoId: self.id, benNhanId: sub.id, giaTri: '100000000', hopDongChaId: main.id, phan: [{ ma: 'P1', ten: 'Phần giao', loaiGia: 'DON_GIA_CO_DINH' }] });
    await t.prisma.contractVersion.update({ where: { id: given.versions[0].id }, data: { status: 'HIEU_LUC', effectiveDate: day('2026-08-10') } });
    expect(await item('A.1')).toMatchObject({ soTaiLieuTuGom: 1, trangThai: 'DANG_LAP', trangThaiDaGhi: 'CHUA_CO' });

    const diary = (date: string, status: 'NHAP' | 'DA_XAC_NHAN', wbsNodeId: string | null) =>
      t.prisma.siteDiary.create({ data: { projectId, date: day(date), shift: 'CA_NGAY', authorId: engineer.id, status, syncKey: uniq('nk-hsht'), workLines: { create: [{ projectId, wbsNodeId, description: 'Đổ bê tông (giả lập)' }] } } });
    await diary('2026-09-01', 'DA_XAC_NHAN', pierId);
    await diary('2026-09-02', 'DA_XAC_NHAN', roadId);
    await diary('2026-09-03', 'NHAP', pierId);
    expect((await item('B.1')).soTaiLieuTuGom).toBe(2);

    const old = await record('BB-01', pierId); // trụ T2 thuộc cầu chính
    await record('BB-01', pierId, { version: 2, previousVersionId: old.id }); // phiên bản sau thay bản trước
    await record('BB-02', bridgeId);
    await record('BB-03', pierId, { status: 'NHAP', signedAt: null });
    await record('BB-04', bridgeId, { status: 'HUY', signedAt: null });
    await record('BB-05', bridgeId, { type: 'NOI_BO' });
    expect(await item('B.2.CAU')).toMatchObject({ soTaiLieuTuGom: 2, trangThai: 'DANG_LAP' });
    expect(await item('B.2.DUONG')).toMatchObject({ soTaiLieuTuGom: 0, trangThai: 'CHUA_CO' });
    const detail = await get(keeper, `/ho-so-hoan-thanh/muc/${(await item('B.2.CAU')).id}`);
    expect((detail.taiLieuTuGom as { ten: string; loai: string }[]).map((d) => d.ten)).toEqual(['Biên bản nghiệm thu công việc số BB-01 (phiên bản 2)', 'Biên bản nghiệm thu công việc số BB-02']);
    // Chưa có hồ sơ lô vật liệu, bản vẽ hoàn công nào (bài riêng ở completion-records.test.ts) thì không gom được gì.
    expect(await item('B.3')).toMatchObject({ soTaiLieuTuGom: 0, trangThai: 'CHUA_CO' });
    // Tự gom không làm hồ sơ thành "đủ": phần mềm không tự ghi "đủ".
    expect((await tree()).tong.soMucDu).toBe(0);
  });

  it('ghi trạng thái: "đủ" chỉ khi mục đã có tài liệu; "không áp dụng" phải có lý do; nhóm không có trạng thái; đính kèm tệp cho mục chưa có nguồn; lưu lịch sử', async () => {
    const a1 = await item('A.1');
    const b3 = await item('B.3');
    const roadRecords = await item('B.2.DUONG');
    await setStatus(keeper, a1.id, { trangThai: 'DU' }, 403);
    await setStatus(engineer, (await item('B')).id, { trangThai: 'DU' }, 400);
    await setStatus(engineer, b3.id, { trangThai: 'DU' }, 400); // chưa có tài liệu nào
    await setStatus(engineer, roadRecords.id, { trangThai: 'KHONG_AP_DUNG' }, 400); // thiếu lý do
    expect(await setStatus(engineer, a1.id, { trangThai: 'DU' })).toMatchObject({ trangThai: 'DU', nguoiGhiTrangThai: 'Người dùng giả lập' });
    expect(await setStatus(chief, roadRecords.id, { trangThai: 'KHONG_AP_DUNG', lyDo: 'Đường dẫn do đơn vị khác thi công (giả lập)' })).toMatchObject({ trangThai: 'KHONG_AP_DUNG', lyDoKhongApDung: 'Đường dẫn do đơn vị khác thi công (giả lập)' });
    // Mục chưa có nguồn tự gom: đính kèm tệp rồi mới ghi "đủ" được. Người chỉ xem không đính kèm được.
    expect((await upload(keeper, b3.id)).status).toBe(403);
    expect((await upload(engineer, b3.id, 'chung-chi-thep-gia-lap.pdf')).status).toBe(201);
    expect(await item('B.3')).toMatchObject({ soTep: 1, trangThai: 'DANG_LAP' });
    const done = await setStatus(engineer, b3.id, { trangThai: 'DU', ghiChu: 'Đã đủ chứng chỉ lô thép (giả lập)' });
    expect(done).toMatchObject({ trangThai: 'DU', ghiChu: 'Đã đủ chứng chỉ lô thép (giả lập)' });
    expect((done.tep as { tenTep: string }[]).map((f) => f.tenTep)).toEqual(['chung-chi-thep-gia-lap.pdf']);
    expect((done.lichSu as { thaoTac: string }[]).map((h) => h.thaoTac)).toEqual(['DINH_KEM_TEP', 'TRANG_THAI']);
    // Mở lại mục: xóa lý do không áp dụng.
    expect(await setStatus(chief, roadRecords.id, { trangThai: 'CHUA_CO' })).toMatchObject({ trangThai: 'CHUA_CO', lyDoKhongApDung: null });
    await setStatus(chief, roadRecords.id, { trangThai: 'KHONG_AP_DUNG', lyDo: 'Đường dẫn do đơn vị khác thi công (giả lập)' });
  });

  it('PL-05: mục bắt buộc còn thiếu thì hồ sơ chưa đủ; đủ hết mục bắt buộc (hoặc không áp dụng có lý do) mới đủ; tỷ lệ hoàn thành theo hạng mục', async () => {
    let now = await tree();
    expect(now.du).toBe(false);
    expect(now.thieu.map((m) => m.ma)).toEqual(['B.1', 'B.2.CAU', 'B.4.CAU', 'B.4.DUONG']);
    expect(now.tong).toEqual({ soMucBatBuoc: 6, soMucDu: 2, tyLePhanTram: 33 });
    expect(now.theoHangMuc.map((h) => [h.maHangMuc, h.tenHangMuc, h.soMucBatBuoc, h.soMucDu, h.tyLePhanTram])).toEqual([
      [null, 'Chung của dự án', 3, 2, 66],
      ['CAU', 'Cầu chính (giả lập)', 2, 0, 0],
      ['DUONG', 'Đường dẫn (giả lập)', 1, 0, 0],
    ]);
    await setStatus(engineer, (await item('B.1')).id, { trangThai: 'DU' });
    await setStatus(engineer, (await item('B.2.CAU')).id, { trangThai: 'DU' });
    for (const ma of ['B.4.CAU', 'B.4.DUONG']) {
      const row = await item(ma);
      expect((await upload(engineer, row.id, `ban-ve-hoan-cong-${ma}.pdf`)).status).toBe(201);
      await setStatus(engineer, row.id, { trangThai: 'DU' });
      // Còn thiếu đúng một mục bắt buộc thì vẫn chưa đủ.
      if (ma === 'B.4.CAU') expect(await tree()).toMatchObject({ du: false, thieu: [{ ma: 'B.4.DUONG' }] });
    }
    now = await tree();
    expect(now).toMatchObject({ du: true, thieu: [], tong: { soMucBatBuoc: 6, soMucDu: 6, tyLePhanTram: 100 } });
    expect(now.theoHangMuc.map((h) => h.tyLePhanTram)).toEqual([100, 100, 100]);
    expect(now.muc.find((m) => m.ma === 'C')).toMatchObject({ batBuoc: false, trangThai: 'CHUA_CO' }); // mục không bắt buộc thiếu không cản
    // Mở lại một mục bắt buộc thì hồ sơ lại chưa đủ.
    await setStatus(chief, (await item('B.1')).id, { trangThai: 'DANG_LAP' });
    expect(await tree()).toMatchObject({ du: false, thieu: [{ ma: 'B.1', trangThai: 'DANG_LAP' }] });
    await setStatus(chief, (await item('B.1')).id, { trangThai: 'DU' });
    // Tài liệu gốc bị hủy sau khi đã ghi "đủ": mục vẫn giữ "đủ" nhưng có cảnh báo để người phụ trách xem lại.
    await t.prisma.acceptanceRecord.updateMany({ where: { projectId, status: 'DA_KY' }, data: { status: 'HUY' } });
    expect(await item('B.2.CAU')).toMatchObject({ trangThai: 'DU', soTaiLieuTuGom: 0, canhBao: expect.stringContaining('không còn tài liệu') });
  });

  it('sửa danh mục theo dự án: thêm mục, nhóm, sửa, xóa; mã không trùng; mục cha phải là nhóm; hạng mục phải thuộc dự án; mục đã có tệp không xóa được', async () => {
    const body = (extra: object = {}) => ({ ma: 'D', ten: 'Hồ sơ an toàn (giả lập)', benChiuTrachNhiem: 'NHA_THAU', batBuoc: false, ...extra });
    await post(keeper, `/du-an/${projectId}/ho-so-hoan-thanh/muc`, body(), 403);
    await post(engineer, `/du-an/${projectId}/ho-so-hoan-thanh/muc`, body({ ma: 'A.1' }), 409);
    await post(engineer, `/du-an/${projectId}/ho-so-hoan-thanh/muc`, body({ ma: 'sai mã' }), 400);
    await post(engineer, `/du-an/${projectId}/ho-so-hoan-thanh/muc`, body({ mucChaId: (await item('A.1')).id }), 400); // cha không phải nhóm
    const foreignWbs = (await t.prisma.wbsNode.create({ data: { projectId: otherProjectId, code: 'X', name: 'Hạng mục dự án khác', kind: 'HANG_MUC' } })).id;
    await post(engineer, `/du-an/${projectId}/ho-so-hoan-thanh/muc`, body({ hangMucId: foreignWbs }), 400);
    const group = await post(engineer, `/du-an/${projectId}/ho-so-hoan-thanh/muc`, body({ laNhom: true, nguonTuGom: 'NHAT_KY', hangMucId: roadId }));
    expect(group).toMatchObject({ ma: 'D', laNhom: true, trangThai: null, nguonTuGom: null, hangMucId: null, mucChaId: null });
    const child = await post(engineer, `/du-an/${projectId}/ho-so-hoan-thanh/muc`, body({ ma: 'D.1', ten: 'Biên bản huấn luyện an toàn (giả lập)', batBuoc: true, mucChaId: group.id, benChiuTrachNhiem: 'THAU_PHU', ghiChuBenChiuTrachNhiem: 'Thầu phụ giả lập' }));
    expect(child).toMatchObject({ ma: 'D.1', mucChaId: group.id, trangThai: 'CHUA_CO', benChiuTrachNhiem: 'THAU_PHU', ghiChuBenChiuTrachNhiem: 'Thầu phụ giả lập', batBuoc: true });
    expect((await tree()).du).toBe(false); // thêm mục bắt buộc mới thì hồ sơ lại chưa đủ
    const edited = await put(engineer, `/ho-so-hoan-thanh/muc/${child.id}`, { ten: 'Biên bản huấn luyện an toàn lao động (giả lập)', benChiuTrachNhiem: 'NHA_THAU', batBuoc: false, nguonTuGom: 'NHAT_KY', hangMucId: roadId });
    expect(edited).toMatchObject({ ten: 'Biên bản huấn luyện an toàn lao động (giả lập)', benChiuTrachNhiem: 'NHA_THAU', batBuoc: false, hangMucId: roadId, soTaiLieuTuGom: 1, trangThai: 'DANG_LAP', ghiChuBenChiuTrachNhiem: null });
    expect((edited.lichSu as { thaoTac: string }[]).map((h) => h.thaoTac)).toEqual(['LAP', 'SUA']);
    expect((await tree()).du).toBe(true);
    await call('delete', engineer, `/ho-so-hoan-thanh/muc/${group.id}`, undefined, 409); // nhóm còn mục con
    await call('delete', keeper, `/ho-so-hoan-thanh/muc/${child.id}`, undefined, 403);
    await call('delete', engineer, `/ho-so-hoan-thanh/muc/${(await item('B.3')).id}`, undefined, 409); // đã có tệp
    await call('delete', engineer, `/ho-so-hoan-thanh/muc/${child.id}`, undefined, 200);
    await call('delete', engineer, `/ho-so-hoan-thanh/muc/${group.id}`, undefined, 200);
    expect((await tree()).muc.some((m) => m.ma.startsWith('D'))).toBe(false);
    // Lịch sử thay đổi của mục đã xóa vẫn còn.
    expect(await t.prisma.auditLog.count({ where: { entityType: 'CompletionItem', entityId: child.id, action: 'XOA' } })).toBe(1);
  });

  it('phạm vi dự án: người của dự án khác không xem, không sửa, không đính kèm được; dự án khác có danh mục riêng', async () => {
    const a1 = await item('A.1');
    await get(outsider, `/du-an/${projectId}/ho-so-hoan-thanh`, 404);
    await get(outsider, `/ho-so-hoan-thanh/muc/${a1.id}`, 404);
    await setStatus(outsider, a1.id, { trangThai: 'CHUA_CO' }, 404);
    await put(outsider, `/ho-so-hoan-thanh/muc/${a1.id}`, { ten: 'Sửa trộm', benChiuTrachNhiem: 'NHA_THAU', batBuoc: false }, 404);
    await post(outsider, `/du-an/${projectId}/ho-so-hoan-thanh/khoi-tao`, undefined, 404);
    expect((await upload(outsider, a1.id)).status).toBe(404);
    const own = (await post(outsider, `/du-an/${otherProjectId}/ho-so-hoan-thanh/khoi-tao`)) as Tree;
    // Dự án khác chỉ có một hạng mục gốc (X, tạo ở bài trước) và không thấy tài liệu của dự án này.
    expect(own.muc.filter((m) => m.ma.startsWith('B.2.')).map((m) => m.ma)).toEqual(['B.2.X']);
    expect(own.muc.every((m) => m.soTaiLieuTuGom === 0 && m.soTep === 0)).toBe(true);
    await post(engineer, `/du-an/${projectId}/ho-so-hoan-thanh/muc`, { ma: 'E', ten: 'Mục gắn cha dự án khác', benChiuTrachNhiem: 'NHA_THAU', batBuoc: false, mucChaId: own.muc.find((m) => m.ma === 'B')!.id }, 400);
  });

  it('bộ mục mặc định là cấu hình: chỉ quản trị sửa, mỗi lần sửa tăng phiên bản và lưu vết, không tự nâng trạng thái đối chiếu; dự án khởi tạo sau dùng bộ mới, dự án đã có giữ nguyên', async () => {
    const before = await get(engineer, '/cau-hinh/ho-so-hoan-thanh');
    expect(before).toMatchObject({ phienBan: 0, trangThaiDoiChieu: 'CHUA-DOI-CHIEU', nguonDaCo: ['HOP_DONG', 'NHAT_KY', 'BIEN_BAN_NGHIEM_THU', 'CHUNG_CHI_VAT_LIEU', 'BAN_VE_HOAN_CONG', 'HO_SO_CHAT_LUONG'] }); // M31-4 thêm nguồn hồ sơ chất lượng
    const muc = [
      { ma: 'I', ten: 'Nhóm một (giả lập)', benChiuTrachNhiem: 'CHU_DAU_TU', batBuoc: true, mucCon: [{ ma: 'I.1', ten: 'Nhật ký (giả lập)', benChiuTrachNhiem: 'NHA_THAU', batBuoc: true, nguonTuGom: 'NHAT_KY' }] },
      { ma: 'II', ten: 'Biên bản theo hạng mục (giả lập)', benChiuTrachNhiem: 'TU_VAN_GIAM_SAT', batBuoc: false, nguonTuGom: 'BIEN_BAN_NGHIEM_THU', theoHangMuc: true },
    ];
    await put(chief, '/cau-hinh/ho-so-hoan-thanh', { muc }, 403);
    await put(admin, '/cau-hinh/ho-so-hoan-thanh', { muc: [] }, 400);
    await put(admin, '/cau-hinh/ho-so-hoan-thanh', { muc: [muc[0], { ...muc[1], ma: 'I.1' }] }, 400); // trùng mã
    const saved = await put(admin, '/cau-hinh/ho-so-hoan-thanh', { muc, trangThaiDoiChieu: 'DA-DOI-CHIEU' });
    expect(saved).toMatchObject({ phienBan: 1, trangThaiDoiChieu: 'CHUA-DOI-CHIEU' });
    expect(await t.prisma.auditLog.count({ where: { entityType: 'AppSetting', entityId: 'ho-so-hoan-thanh.danh-muc', userId: admin.id } })).toBe(1);
    const fresh = await createProject(t.prisma, 'Dự án mới giả lập (hồ sơ hoàn thành)');
    await t.prisma.wbsNode.create({ data: { projectId: fresh, code: 'HM1', name: 'Hạng mục một (giả lập)', kind: 'HANG_MUC' } });
    const created = (await post(admin, `/du-an/${fresh}/ho-so-hoan-thanh/khoi-tao`)) as Tree;
    expect(created.muc.map((m) => [m.ma, m.cap, m.laNhom, m.batBuoc])).toEqual([['I', 1, true, true], ['I.1', 2, false, true], ['II', 1, true, false], ['II.HM1', 2, false, false]]);
    expect((created.muc[0] as unknown as { benChiuTrachNhiem: string }).benChiuTrachNhiem).toBe('CHU_DAU_TU');
    // Dự án đã khởi tạo từ trước giữ nguyên danh mục của mình.
    expect((await tree()).muc.some((m) => m.ma === 'A.1')).toBe(true);
  });
});
