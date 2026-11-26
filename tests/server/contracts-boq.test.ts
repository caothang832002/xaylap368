// CON-01, IAM-01, mục 3 và 5 của docs/40 — hợp đồng, BOQ theo phiên bản, nhập và xuất Excel, che đơn giá.
// Mục 8: bài 1 (CON-01), bài 11 (IAM-01 / T01), bài 16 (IAM: API và xuất Excel không lộ đơn giá giao thầu).
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { g8StyleBoq, genericBoqWithProblems } from './helpers/boq-files.js';
import { activateVersion, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

describe.skipIf(!hasDatabase)('CON-01: hợp đồng và BOQ theo phiên bản', () => {
  let t: TestApp;
  let projectA: string;
  let projectB: string;
  let editorA: TestUser;
  let chtA: TestUser;
  let mainContract: ContractFixture;
  let subContract: ContractFixture;
  let contractB: ContractFixture;

  beforeAll(async () => {
    t = await createTestApp();
    projectA = await createProject(t.prisma, 'Dự án A giả lập');
    projectB = await createProject(t.prisma, 'Dự án B giả lập');
    editorA = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: projectA }]);
    chtA = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    const editorB = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: projectB }]);

    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Công ty Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const sub = await createPartner(t.prisma, 'Thầu phụ Giả lập Beta', ['THAU_PHU']);

    mainContract = await createContractViaApi(t.app, editorA, projectA, {
      chieu: 'NHAN_THAU',
      so: '01/2026/HĐXD',
      ngayKy: '2026-03-01',
      benGiaoId: investor.id,
      benNhanId: self.id,
      giaTri: '100000000000',
      phan: [
        { ma: 'P1', ten: 'Phần cầu (trọn gói)', loaiGia: 'TRON_GOI' },
        { ma: 'P2', ten: 'Phần đường (đơn giá điều chỉnh)', loaiGia: 'DON_GIA_DIEU_CHINH' },
      ],
    });
    subContract = await createContractViaApi(t.app, editorA, projectA, {
      chieu: 'GIAO_THAU',
      so: '01/2026/HĐTP',
      ngayKy: '2026-04-01',
      benGiaoId: self.id,
      benNhanId: sub.id,
      giaTri: '5000000000',
      hopDongChaId: mainContract.id,
      phan: [{ ma: 'P1', ten: 'Thi công cọc', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    contractB = await createContractViaApi(t.app, editorB, projectB, {
      chieu: 'NHAN_THAU',
      so: 'B-01',
      ngayKy: '2026-03-01',
      benGiaoId: investor.id,
      benNhanId: self.id,
      giaTri: '1000000',
      phan: [{ ma: 'P1', ten: 'Toàn bộ', loaiGia: 'TRON_GOI' }],
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('CON-01: một hợp đồng hai phần với hai loại giá, thành tiền từng dòng đúng (làm tròn theo dòng)', async () => {
    const [p1, p2] = mainContract.parts;
    expect(p1.priceType).toBe('TRON_GOI');
    expect(p2.priceType).toBe('DON_GIA_DIEU_CHINH');
    const version = mainContract.versions[0];
    expect(version).toMatchObject({ seq: 0, status: 'NHAP' });

    const add = (body: object) => api(t.app, editorA).post(`/phien-ban/${version.id}/boq`, body).expect(201);
    const l1 = await add({ phanId: p1.id, maHieu: 'AF.11213', noiDung: 'Bê tông trụ', donVi: 'm3', khoiLuong: '125.5', donGia: '1850000' });
    const l2 = await add({ phanId: p2.id, maHieu: 'AD.11222', noiDung: 'Móng đường', donVi: '100m3', khoiLuong: '12.5', donGia: '35000001' });
    expect(l1.body.amount).toBe('232175000');
    expect(l2.body.amount).toBe('437500013'); // 437.500.012,5 → 437.500.013
    expect(l1.body.isSubcontract).toBe(false);

    const list = await api(t.app, editorA).get(`/hop-dong/${mainContract.id}/boq?phienBanId=${version.id}`).expect(200);
    expect(list.body.tong).toBe('669675013');
    expect(list.body.dong.map((l: { part: { priceType: string } }) => l.part.priceType)).toEqual(['TRON_GOI', 'DON_GIA_DIEU_CHINH']);
  });

  it('mục 3: không sửa đè dòng BOQ của phiên bản đã hiệu lực', async () => {
    const version = mainContract.versions[0];
    const list = await api(t.app, editorA).get(`/hop-dong/${mainContract.id}/boq?phienBanId=${version.id}`).expect(200);
    await activateVersion(t.prisma, version.id, '2026-03-01');
    const lineId = list.body.dong[0].id;
    const res = await api(t.app, editorA).patch(`/boq/${lineId}`, { khoiLuong: '200' }).expect(409);
    expect(res.body.message).toMatch(/lập phụ lục/);
    await api(t.app, editorA).delete(`/boq/${lineId}`).expect(409);
    // Tra theo ngày: trước ngày hiệu lực chưa có phiên bản; sau đó ra phiên bản gốc.
    const before = await api(t.app, editorA).get(`/hop-dong/${mainContract.id}/boq?ngay=2026-02-01`).expect(200);
    expect(before.body.phienBan).toBeNull();
    const after = await api(t.app, editorA).get(`/hop-dong/${mainContract.id}/boq?ngay=2026-03-15`).expect(200);
    expect(after.body.phienBan.id).toBe(version.id);
  });

  it('CON-01: nhập BOQ từ Excel: đọc thử báo phần mềm, dòng lệch; nhận vào phiên bản nháp', async () => {
    const version = subContract.versions[0];
    const part = subContract.parts[0];
    const preview = await api(t.app, editorA).upload(`/hop-dong/${subContract.id}/boq/doc-thu`, await g8StyleBoq(), 'du-toan.xlsx').expect(201);
    expect(preview.body.phanMem.ma).toBe('g8');
    expect(preview.body.dongTieuDe).toBe(5);
    expect(preview.body.dong).toHaveLength(3);
    expect(preview.body.tongTinhLai).toBe('1294627500');
    expect(preview.body.tongLech).toBe(false);

    const imported = await api(t.app, editorA)
      .upload(`/hop-dong/${subContract.id}/boq/nhap`, await g8StyleBoq(), 'du-toan.xlsx', { phienBanId: version.id, phanId: part.id })
      .expect(201);
    expect(imported.body.daNhan).toBe(3);
    const lines = await t.prisma.boqLine.findMany({ where: { versionId: version.id } });
    expect(lines.every((l) => l.isSubcontract)).toBe(true);

    // Tệp có dòng lỗi thì không nhận; có dòng lệch phải xác nhận chapNhanLech.
    const bad = await api(t.app, editorA)
      .upload(`/hop-dong/${subContract.id}/boq/nhap`, await genericBoqWithProblems(), 'loi.xlsx', { phienBanId: version.id, phanId: part.id })
      .expect(400);
    expect(bad.body.loi[0].message).toMatch(/Dòng 4/);
    expect(bad.body.dongLech).toEqual([3]);
  });

  it('IAM-01 / T01: chỉ huy trưởng dự án A không xem được hợp đồng dự án B', async () => {
    await api(t.app, chtA).get(`/hop-dong/${mainContract.id}`).expect(200);
    await api(t.app, chtA).get(`/hop-dong/${contractB.id}`).expect(404);
    await api(t.app, chtA).get(`/hop-dong/${contractB.id}/boq`).expect(404);
    await api(t.app, chtA).get(`/du-an/${projectB}/hop-dong`).expect(404);
    const list = await api(t.app, chtA).get(`/du-an/${projectA}/hop-dong`).expect(200);
    expect(list.body.map((c: { id: string }) => c.id)).not.toContain(contractB.id);
  });

  it('IAM: chỉ huy trưởng gọi thẳng API và xuất Excel đều không thấy đơn giá giao thầu', async () => {
    const version = subContract.versions[0];
    const viaApi = await api(t.app, chtA).get(`/hop-dong/${subContract.id}/boq?phienBanId=${version.id}`).expect(200);
    expect(viaApi.body.dong.length).toBeGreaterThan(0);
    for (const line of viaApi.body.dong) {
      expect(line.unitPrice).toBeNull();
      expect(line.amount).toBeNull();
      expect(line.daCheDonGia).toBe(true);
    }
    // Số tổng suy ra từ đơn giá cũng bị che: tổng thành tiền BOQ và chi tiết lịch sử nhập BOQ.
    expect(viaApi.body.tong).toBeNull();
    const history = await api(t.app, chtA).get(`/hop-dong/${subContract.id}/lich-su`).expect(200);
    expect(history.body.length).toBeGreaterThan(0);
    expect(JSON.stringify(history.body)).not.toContain('1294627500');
    expect(history.body.every((h: { before: unknown; after: unknown }) => h.before === null && h.after === null)).toBe(true);
    // Phòng hợp đồng vẫn thấy.
    const editorView = await api(t.app, editorA).get(`/hop-dong/${subContract.id}/boq?phienBanId=${version.id}`).expect(200);
    expect(editorView.body.dong[0].unitPrice).toBe('1850000');
    expect(editorView.body.tong).toBe('1294627500');

    const file = await api(t.app, chtA)
      .get(`/hop-dong/${subContract.id}/boq/xuat-excel?phienBanId=${version.id}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.body as ArrayBuffer);
    const values = wb.worksheets[0].getSheetValues().flat().map(String).join(' | ');
    expect(values).toContain('Bê tông móng trụ T1');
    expect(values).not.toContain('1850000');
    expect(values).not.toContain('232175000');
    expect(values).toContain('(không có quyền xem)');

    // Được cấp quyền riêng thì thấy.
    await t.prisma.permissionGrant.create({ data: { userId: chtA.id, projectId: projectA, permission: 'XEM_DON_GIA_GIAO_THAU' } });
    const granted = await api(t.app, chtA).get(`/hop-dong/${subContract.id}/boq?phienBanId=${version.id}`).expect(200);
    expect(granted.body.dong[0].unitPrice).toBe('1850000');
    await t.prisma.permissionGrant.deleteMany({ where: { userId: chtA.id } });
  });

  it('hợp đồng giao thầu phải gắn hợp đồng nhận thầu cùng dự án; chỉ huy trưởng không lập được hợp đồng', async () => {
    const partners = await t.prisma.partner.findMany({ take: 2, where: { mergedIntoId: null } });
    await api(t.app, editorA)
      .post(`/du-an/${projectA}/hop-dong`, {
        chieu: 'GIAO_THAU',
        so: 'TP-x',
        ngayKy: '2026-04-01',
        benGiaoId: partners[0].id,
        benNhanId: partners[1].id,
        giaTri: '1',
        phan: [{ ma: 'P1', ten: 'x', loaiGia: 'TRON_GOI' }],
      })
      .expect(400);
    await api(t.app, chtA)
      .post(`/du-an/${projectA}/hop-dong`, {
        chieu: 'NHAN_THAU',
        so: 'X',
        ngayKy: '2026-04-01',
        benGiaoId: partners[0].id,
        benNhanId: partners[1].id,
        giaTri: '1',
        phan: [{ ma: 'P1', ten: 'x', loaiGia: 'TRON_GOI' }],
      })
      .expect(403);
  });

  it('tệp đính kèm lưu mã băm SHA-256 và kiểm được toàn vẹn; người dự án khác không tải được', async () => {
    const content = Buffer.from('Bản scan hợp đồng giả lập');
    const res = await api(t.app, editorA)
      .upload('/tep', content, 'hop-dong-ky.pdf', { doiTuong: 'Contract', doiTuongId: mainContract.id })
      .expect(201);
    expect(res.body.sha256).toMatch(/^[0-9a-f]{64}$/);
    const check = await api(t.app, editorA).get(`/tep/${res.body.id}/kiem-tra`).expect(200);
    expect(check.body.toanVen).toBe(true);
    const outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectB }]);
    await api(t.app, outsider).get(`/tep/${res.body.id}`).expect(404);
  });
});
