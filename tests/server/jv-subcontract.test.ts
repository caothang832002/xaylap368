// CON-02, CON-04 (liên danh, mục 4.4) và SUB-01 (giao thầu, mục 4.5).
// Mục 8: bài 3 (CON-02 / T02: gói 100 tỷ, 368 nhận 40 tỷ, báo cáo chỉ hiện 40 tỷ),
//        bài 4 (SUB-01: giao thầu vượt khối lượng 368 bị chặn; có phê duyệt thì cho qua và lưu vết).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jvAllocate, jvBalance, selfShare } from '../../app/server/src/jv/joint-venture.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const TY = 1_000_000_000n;

describe('CON-02: liên danh (hàm thuần)', () => {
  const members = [
    { id: 'lead', role: 'DUNG_DAU' as const, value: 60n * TY, isInternal: false },
    { id: 'self', role: 'THANH_VIEN' as const, value: 40n * TY, isInternal: true },
  ];
  it('tổng thành viên phải bằng giá trị hợp đồng; dòng chờ phân bổ có ghi chú thì hợp lệ', () => {
    expect(jvBalance(100n * TY, members, null).hopLe).toBe(true);
    const short = jvBalance(105n * TY, members, null);
    expect(short.hopLe).toBe(false);
    expect(short.chenhLech).toBe(5n * TY);
    expect(jvBalance(105n * TY, members, { amount: 5n * TY, note: 'Chờ chủ đầu tư phân bổ phần đường gom' }).hopLe).toBe(true);
    expect(jvBalance(105n * TY, members, { amount: 5n * TY, note: ' ' }).hopLe).toBe(false);
  });
  it('phần của 368 chỉ tính thành viên là pháp nhân 368; chia tiền dồn phần lẻ vào thành viên đứng đầu', () => {
    expect(selfShare(100n * TY, members, true)).toBe(40n * TY);
    const shares = jvAllocate(1_000_000_001n, members);
    expect(shares).toEqual([
      { memberId: 'lead', amount: 600_000_001n },
      { memberId: 'self', amount: 400_000_000n },
    ]);
  });
});

describe.skipIf(!hasDatabase)('CON-02, SUB-01: liên danh và giao thầu qua API', () => {
  let t: TestApp;
  let projectId: string;
  let editor: TestUser;
  let director: TestUser;
  let main: ContractFixture;
  let pierKey: string;
  let deckKey: string;
  let selfMemberId: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu đường giả lập T02');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    const investor = await createPartner(t.prisma, 'Ban QLDA Giao thông giả lập', ['CHU_DAU_TU']);
    const leader = await createPartner(t.prisma, 'Tổng công ty Giả lập Gamma', ['THANH_VIEN_LIEN_DANH']);
    const self = await createPartner(t.prisma, 'Công ty CP Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);

    main = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU',
      so: 'HĐ-LD-01',
      ngayKy: '2026-08-01',
      benGiaoId: investor.id,
      benNhanId: leader.id,
      giaTri: (100n * TY).toString(),
      phan: [{ ma: 'P1', ten: 'Toàn gói', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const v0 = main.versions[0].id;
    const add = (body: object) => api(t.app, editor).post(`/phien-ban/${v0}/boq`, { phanId: main.parts[0].id, ...body }).expect(201);
    pierKey = (await add({ maHieu: 'AF.11213', noiDung: 'Bê tông trụ cầu', donVi: 'm3', khoiLuong: '1000', donGia: '2000000' })).body.lineKey;
    deckKey = (await add({ maHieu: 'AD.23224', noiDung: 'Bê tông nhựa mặt đường', donVi: 'm2', khoiLuong: '50000', donGia: '200000' })).body.lineKey;

    const lead = await api(t.app, editor).post(`/hop-dong/${main.id}/lien-danh/thanh-vien`, { doiTacId: leader.id, vaiTro: 'DUNG_DAU', giaTri: (60n * TY).toString() }).expect(201);
    const mine = await api(t.app, editor)
      .post(`/hop-dong/${main.id}/lien-danh/thanh-vien`, { doiTacId: self.id, vaiTro: 'THANH_VIEN', giaTri: (40n * TY).toString(), dauMoiNhanTien: 'Phòng tài chính 368 (giả lập)' })
      .expect(201);
    expect(lead.body.id).toBeDefined();
    selfMemberId = mine.body.id;
    // Phạm vi của 368 trong phiên bản gốc: chỉ phần trụ cầu.
    await api(t.app, editor).put(`/phien-ban/${v0}/lien-danh/pham-vi`, { thanhVienId: selfMemberId, dongBoq: [pierKey] }).expect(200);
    await activateViaApi(t.app, editor, director, v0, { ngayHieuLuc: '2026-08-01' });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('CON-02 / T02: gói 100 tỷ, 368 nhận 40 tỷ, báo cáo chỉ hiện 40 tỷ', async () => {
    const jv = (await api(t.app, editor).get(`/hop-dong/${main.id}/lien-danh`).expect(200)).body;
    expect(jv.doiChieu.hopLe).toBe(true);
    expect(jv.phanCua368).toBe('40000000000');
    const report = (await api(t.app, director).get(`/du-an/${projectId}/bao-cao/gia-tri`).expect(200)).body;
    expect(report.dong[0]).toMatchObject({ giaTriCaGoi: '100000000000', laLienDanh: true, giaTri368: '40000000000' });
    expect(report.tongGiaTri368).toBe('40000000000');
  });

  it('CON-04: chia một khoản tiền theo thành viên, tổng đúng bằng số gốc', async () => {
    const res = (await api(t.app, editor).get(`/hop-dong/${main.id}/lien-danh/chia?soTien=1000000001`).expect(200)).body;
    expect(res.tong).toBe('1000000001');
  });

  let sub: ContractFixture;
  it('SUB-01: giao thầu vượt khối lượng 368 bị chặn; có phê duyệt thì cho qua và lưu vết', async () => {
    const subPartner = await createPartner(t.prisma, 'Thầu phụ Giả lập Delta', ['THAU_PHU']);
    const self = await t.prisma.partner.findFirstOrThrow({ where: { jvMemberships: { some: { id: selfMemberId } } } });
    sub = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'GIAO_THAU',
      so: 'HĐTP-01',
      ngayKy: '2026-08-15',
      benGiaoId: self.id,
      benNhanId: subPartner.id,
      giaTri: '1500000000',
      hopDongChaId: main.id,
      phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const v = sub.versions[0].id;
    const line = { phanId: sub.parts[0].id, noiDung: 'Bê tông trụ cầu (giao thầu)', donVi: 'm3', donGia: '1500000' };

    // Trong phạm vi: 800 ≤ 1000 m3 của 368.
    const ok = await api(t.app, editor).post(`/phien-ban/${v}/boq`, { ...line, khoiLuong: '800', dongChaLineKey: pierKey }).expect(201);
    // Thêm 300 m3 → tổng 1.100 > 1.000: bị chặn, không ghi.
    const blocked = await api(t.app, editor).post(`/phien-ban/${v}/boq`, { ...line, khoiLuong: '300', dongChaLineKey: pierKey }).expect(400);
    expect(blocked.body.message).toMatch(/SUB-01/);
    expect(blocked.body.viPham[0]).toMatchObject({ khoiLuong368: '1000.0000', khoiLuongGiaoThau: '1100.0000' });
    expect(await t.prisma.boqLine.count({ where: { versionId: v } })).toBe(1);
    // Dòng mặt đường thuộc phần việc của thành viên khác: khối lượng của 368 là 0, giao thầu bị chặn.
    await api(t.app, editor).post(`/phien-ban/${v}/boq`, { ...line, noiDung: 'Mặt đường', khoiLuong: '1', dongChaLineKey: deckKey }).expect(400);

    // Đề nghị điều chỉnh, người đề nghị không tự duyệt; giám đốc dự án duyệt.
    const req = await api(t.app, editor).post(`/hop-dong/${sub.id}/de-nghi-giao-vuot`, { dongChaLineKey: pierKey, khoiLuongDuyet: '1100', lyDo: 'Khối lượng phát sinh do địa chất, chờ phụ lục' }).expect(201);
    await api(t.app, editor).post(`/de-nghi-giao-vuot/${req.body.id}/quyet-dinh`, { dongY: true }).expect(403);
    await api(t.app, director).post(`/de-nghi-giao-vuot/${req.body.id}/quyet-dinh`, { dongY: true }).expect(201);

    await api(t.app, editor).post(`/phien-ban/${v}/boq`, { ...line, khoiLuong: '300', dongChaLineKey: pierKey }).expect(201);
    const trail = await t.prisma.auditLog.findMany({ where: { entityId: v, action: 'GIAO_THAU_VUOT_DA_DUYET' } });
    expect(trail).toHaveLength(1);
    expect(trail[0].after).toMatchObject({ dong: [{ khoiLuongGiaoThau: '1100.0000', gioiHanDaDuyet: '1100.0000' }] });
    // Vượt cả giới hạn đã duyệt thì vẫn chặn.
    await api(t.app, editor).patch(`/boq/${ok.body.id}`, { khoiLuong: '900' }).expect(400);

    await activateViaApi(t.app, editor, director, v, { ngayHieuLuc: '2026-08-15' });
    const summary = (await api(t.app, editor).get(`/hop-dong/${main.id}/giao-thau`).expect(200)).body;
    const pier = summary.dong.find((d: { lineKey: string }) => d.lineKey === pierKey);
    expect(pier).toMatchObject({ khoiLuong368: '1000.0000', daGiaoThau: '1100.0000', vuot: true });
  });

  it('SUB-01: hợp đồng giao thầu thứ hai cũng bị tính chung vào khối lượng đã giao trên dòng cha', async () => {
    const self = await t.prisma.partner.findFirstOrThrow({ where: { jvMemberships: { some: { id: selfMemberId } } } });
    const another = await createPartner(t.prisma, 'Thầu phụ Giả lập Epsilon', ['THAU_PHU']);
    const second = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'GIAO_THAU',
      so: 'HĐTP-02',
      ngayKy: '2026-09-01',
      benGiaoId: self.id,
      benNhanId: another.id,
      giaTri: '10000000',
      hopDongChaId: main.id,
      phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    // Đã giao 1.100 = đúng giới hạn duyệt; thêm 1 m3 ở hợp đồng khác là vượt.
    await api(t.app, editor)
      .post(`/phien-ban/${second.versions[0].id}/boq`, { phanId: second.parts[0].id, noiDung: 'Bê tông trụ', donVi: 'm3', khoiLuong: '1', donGia: '1', dongChaLineKey: pierKey })
      .expect(400);
  });
});
