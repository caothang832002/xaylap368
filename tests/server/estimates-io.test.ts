// M17-3b (docs/51 mục M17.4, M17.7, mục 9.18; BID-02; PL-51 — đề xuất, CHUA-DOI-CHIEU): nhập BOQ mời thầu từ Excel (bộ đọc chung
// boq/readers, chỉ khối lượng), xuất Excel bảng giá phương án và phần chênh tới dòng (bài bắt buộc M17 số 4 — phần xuất), ô tham khảo khi
// nhập hao phí: năng suất thực tế chưa có số liệu, giá mua gần nhất chỉ cho người có DON_MUA_XEM (số 7 — phần giá mua gần nhất), "dùng số
// này" ghi nguồn. Dữ liệu trong tệp này đều là giả lập.
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseBoqRows } from '../../app/server/src/boq/boq-parser.js';
import { invitationLines, mergePlan, moneyCell, useThisNumber } from '../../app/server/src/bidding/estimate-io.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const binary = (res: NodeJS.ReadableStream, cb: (err: Error | null, body: unknown) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

async function invitationFile(rows: (string | number | null)[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('BOQ moi thau');
  ws.addRow(['BẢNG KHỐI LƯỢNG MỜI THẦU (giả lập)']);
  ws.addRow([]);
  ws.addRow(['STT', 'Mã hiệu', 'Nội dung công việc', 'Đơn vị', 'Khối lượng', 'Đơn giá', 'Thành tiền']);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function readSheets(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const out: Record<string, unknown[][]> = {};
  wb.eachSheet((ws) => {
    const rows: unknown[][] = [];
    // eachRow bỏ qua dòng trống: dòng 0 tiêu đề, 1 ghi chú cách tính, 2 tiêu đề cột, từ 3 là dữ liệu.
    ws.eachRow((row) => rows.push((row.values as unknown[]).slice(1)));
    out[ws.name] = rows;
  });
  return out;
}

describe('M17-3b: hàm thuần nhập BOQ mời thầu', () => {
  it('chế độ chỉ khối lượng: không cần cột đơn giá; mã trống tự đặt D<dòng>, mã trùng thêm hậu tố; thiếu đơn vị là lỗi; ghép giữ phân tích theo mã', () => {
    const sheet = {
      name: 'BOQ',
      rows: [
        ['Mã hiệu', 'Nội dung công việc', 'Đơn vị', 'Khối lượng'],
        [null, 'Phần cầu (giả lập)', null, null],
        ['AF.1', 'Bê tông dầm (giả lập)', 'm3', 12.5],
        ['AF.1', 'Bê tông bản mặt (giả lập)', 'm3', '3,25'],
        [null, 'Lan can (giả lập)', 'm', 40],
        ['AK.2', 'Sơn (giả lập)', null, 2],
      ],
    };
    const parsed = parseBoqRows(sheet, 0, { code: 0, description: 1, unit: 2, quantity: 3 }, null, undefined, { quantityOnly: true });
    expect(parsed.errors).toEqual([]);
    const r = invitationLines(parsed.lines);
    expect(r.dong.map((l) => [l.ma, l.khoiLuong, l.hangMuc, l.maTuDat])).toEqual([
      ['AF.1', '12.5000', 'Phần cầu (giả lập)', false],
      ['AF.1#2', '3.2500', 'Phần cầu (giả lập)', true],
      ['D5', '40.0000', 'Phần cầu (giả lập)', true],
    ]);
    expect(r.loi).toEqual([{ sourceRow: 6, message: 'Dòng 6: thiếu đơn vị tính.' }]);
    // Không ở chế độ chỉ khối lượng thì vẫn bắt cột đơn giá như cũ (không đổi hành vi bộ đọc BOQ hợp đồng).
    expect(parseBoqRows(sheet, 0, { code: 0, description: 1, unit: 2, quantity: 3 }, null).errors.length).toBeGreaterThan(0);
    expect(mergePlan(['AF.1', 'CU'], r.dong)).toEqual({ giuPhanTich: ['AF.1'], dongMoi: ['AF.1#2', 'D5'], dongBo: ['CU'] });
    expect(moneyCell(12n)).toBe(12);
    expect(moneyCell(2n ** 60n)).toBe((2n ** 60n).toString());
    expect(useThisNumber({ donMuaId: 'x', dongId: 'd1', soDon: 'DM-1', ngay: new Date(), duAnId: 'p', nhaCungCapId: 's', nhaCungCap: null, donGia: 18_000n, donVi: 'kg' })).toEqual({ nguon: 'GIA_MUA_GAN_NHAT', maNguon: 'DON_MUA:DM-1:d1', donGia: 18_000n });
  });
});

describe.skipIf(!hasDatabase)('M17-3b: nhập Excel, xuất Excel, tham khảo (PostgreSQL)', () => {
  let t: TestApp;
  let planning: TestUser; // phòng kế hoạch: GIA_DU_THAU_SUA, không có DON_MUA_XEM
  let board: TestUser; // ban giám đốc: GIA_DU_THAU_XEM, DON_MUA_XEM toàn công ty
  let contractsDept: TestUser; // phòng hợp đồng: DAU_THAU_XEM, không GIA_DU_THAU_XEM
  let projectBuyer: TestUser; // kế hoạch toàn công ty + đơn mua ở đúng một dự án
  let opportunityId: string;
  let materialId: string;
  let projectA: string;
  let projectB: string;

  const call = async (method: 'post' | 'put' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body ?? {});
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    planning = await createUser(t.prisma, [{ role: 'PHONG_KE_HOACH', projectId: null }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    contractsDept = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    projectA = await createProject(t.prisma, 'Dự án A giả lập (giá mua)');
    projectB = await createProject(t.prisma, 'Dự án B giả lập (giá mua)');
    projectBuyer = await createUser(t.prisma, [{ role: 'PHONG_KE_HOACH', projectId: null }, { role: 'PHONG_VAT_TU', projectId: projectA }]);
    const o = await t.prisma.bidOpportunity.create({ data: { code: uniq('CH-IO'), packageName: 'Gói thầu giả lập M17-3b', submissionDeadline: new Date(Date.now() + 30 * 86_400_000), requirements: {}, jvPlan: [], status: 'THAM_GIA' } });
    opportunityId = o.id;
    const material = await t.prisma.material.create({ data: { code: uniq('THEP'), name: 'Thép cốt giả lập', unit: 'kg' } });
    materialId = material.id;
    const supplierA = await createPartner(t.prisma, 'Nhà cung cấp thép A giả lập', ['NHA_CUNG_CAP']);
    const supplierB = await createPartner(t.prisma, 'Nhà cung cấp thép B giả lập', ['NHA_CUNG_CAP']);
    const order = async (projectId: string, seq: number, status: 'DA_DUYET' | 'DA_DONG' | 'NHAP' | 'CHO_DUYET', date: string, supplierId: string, unitCost: bigint) =>
      t.prisma.purchaseOrder.create({
        data: {
          projectId, seq, number: uniq('DM'), status, date: new Date(`${date}T00:00:00Z`), supplierId, subtotal: unitCost, vatAmount: 0n, total: unitCost, createdById: board.id,
          lines: { create: [{ projectId, materialId, quantity: '1', unitCost, lineTotal: unitCost, requisitionLineId: randomUUID() }] },
        },
      });
    await order(projectA, 1, 'DA_DUYET', '2026-10-05', supplierA.id, 17_800n);
    await order(projectA, 2, 'DA_DONG', '2026-11-02', supplierA.id, 18_200n);
    await order(projectA, 3, 'NHAP', '2026-11-25', supplierA.id, 99_999n); // nháp: không tính
    await order(projectA, 4, 'CHO_DUYET', '2026-11-26', supplierA.id, 88_888n); // chưa duyệt: không tính
    await order(projectB, 1, 'DA_DUYET', '2026-11-20', supplierB.id, 18_900n); // dự án B: chỉ người có quyền ở B (hoặc toàn công ty) thấy
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('nhập BOQ mời thầu từ Excel: đọc thử không ghi; nhận dòng; nhập lại giữ phân tích của dòng cùng mã; bản không phải nháp không nhập được', async () => {
    const e = await call('post', planning, `/dau-thau/co-hoi/${opportunityId}/gia-du-thau`, {}, 201);
    const file = await invitationFile([
      [null, null, 'HẠNG MỤC 1: KẾT CẤU NHỊP (giả lập)', null, null, null, null],
      [1, 'AF.11', 'Bê tông dầm (giả lập)', 'm3', 12.5, null, null],
      [2, 'AF.61', 'Cốt thép dầm (giả lập)', 'tấn', '3,125', null, null],
      [null, null, 'HẠNG MỤC 2: MẶT CẦU (giả lập)', null, null, null, null],
      [3, null, 'Lớp phủ mặt cầu (giả lập)', 'm2', 250, null, null],
    ]);
    const up = (user: TestUser, f: Buffer, fields: Record<string, string> = {}) => api(t.app, user).upload(`/dau-thau/gia-du-thau/${e.id}/nhap-excel`, f, 'boq-moi-thau-gia-lap.xlsx', fields);
    expect((await up(contractsDept, file)).status).toBe(403);
    const preview = await up(planning, file, { docThu: 'true' });
    expect(preview.status, JSON.stringify(preview.body)).toBe(201);
    expect(preview.body.dong.map((l: { ma: string; khoiLuong: string; hangMuc: string }) => [l.ma, l.khoiLuong, l.hangMuc])).toEqual([
      ['AF.11', '12.5000', 'HẠNG MỤC 1: KẾT CẤU NHỊP (giả lập)'],
      ['AF.61', '3.1250', 'HẠNG MỤC 1: KẾT CẤU NHỊP (giả lập)'],
      ['D8', '250.0000', 'HẠNG MỤC 2: MẶT CẦU (giả lập)'],
    ]);
    expect(preview.body.loi).toEqual([]);
    expect((await call('get', planning, `/dau-thau/gia-du-thau/${e.id}`, undefined, 200)).dong).toHaveLength(0);

    const done = await up(planning, file);
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(done.body).toMatchObject({ daNhan: 3, giuPhanTich: 0, dongMoi: 3 });
    expect(done.body.giaDuThau.dong.map((l: { ma: string; donVi: string }) => [l.ma, l.donVi])).toEqual([['AF.11', 'm3'], ['AF.61', 'tấn'], ['D8', 'm2']]);

    // Lập phân tích cho AF.11, rồi nhập lại tệp đã sửa khối lượng và bỏ dòng D8: phân tích AF.11 còn nguyên.
    const cur = await call('get', planning, `/dau-thau/gia-du-thau/${e.id}`, undefined, 200);
    const dong = cur.dong.map((l: { ma: string; noiDung: string; donVi: string; khoiLuong: string; hangMuc: string }) => ({ ma: l.ma, noiDung: l.noiDung, donVi: l.donVi, khoiLuong: l.khoiLuong, hangMuc: l.hangMuc, phanTich: l.ma === 'AF.11' ? [{ loai: 'NHAN_CONG', ma: 'NC4', ten: 'Nhân công 4/7 (giả lập)', haoPhi: '2', donGia: '300000' }] : [] }));
    await call('put', planning, `/dau-thau/gia-du-thau/${e.id}/dong`, { dong }, 200);
    const file2 = await invitationFile([
      [1, 'AF.11', 'Bê tông dầm (giả lập)', 'm3', 13, null, null],
      [2, 'AF.61', 'Cốt thép dầm (giả lập)', 'tấn', 3.125, null, null],
    ]);
    const again = await up(planning, file2);
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(again.body).toMatchObject({ giuPhanTich: 2, dongMoi: 0, dongBo: ['D8'] });
    const af11 = again.body.giaDuThau.dong.find((l: { ma: string }) => l.ma === 'AF.11');
    expect(af11).toMatchObject({ khoiLuong: '13.0000', donGia: '600000', thanhTien: '7800000' });
    expect(af11.phanTich).toHaveLength(1);

    // Dòng thiếu đơn vị: không nhận, báo lỗi theo dòng Excel.
    const bad = await up(planning, await invitationFile([[1, 'X1', 'Thiếu đơn vị (giả lập)', null, 5, null, null]]));
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body.loi)).toContain('thiếu đơn vị');
    // Không phải tệp Excel.
    expect((await up(planning, Buffer.from('khong phai excel'))).status).toBe(400);
    // Đã trình → không nhập được.
    await call('post', planning, `/dau-thau/gia-du-thau/${e.id}/trinh`, {}, 201);
    expect((await up(planning, file2)).status).toBe(409);
  });

  it('M17 số 4 (phần xuất): xuất Excel bảng giá phương án và phần chênh tới dòng giữa hai phương án; người không có GIA_DU_THAU_XEM không xuất được', async () => {
    const a = await call('post', planning, `/dau-thau/co-hoi/${opportunityId}/gia-du-thau`, {}, 201);
    await call('put', planning, `/dau-thau/gia-du-thau/${a.id}/dong`, {
      dong: [
        { ma: 'L1', noiDung: 'Cốt thép (giả lập)', donVi: 'tấn', khoiLuong: '2', phanTich: [{ loai: 'VAT_LIEU', ma: 'THEP', ten: 'Thép (giả lập)', haoPhi: '1020', nguon: 'BANG_GIA_PHUONG_AN' }] },
        { ma: 'L2', noiDung: 'Nhân công (giả lập)', donVi: 'công', khoiLuong: '10', phanTich: [{ loai: 'NHAN_CONG', ma: 'NC', ten: 'Nhân công (giả lập)', haoPhi: '1', donGia: '350000' }] },
      ],
    }, 200);
    await call('put', planning, `/dau-thau/gia-du-thau/${a.id}/bang-gia`, { bangGia: [{ loai: 'VAT_LIEU', ma: 'THEP', ten: 'Thép (giả lập)', donVi: 'kg', donGia: '18500' }] }, 200);
    const b = await call('post', planning, `/dau-thau/co-hoi/${opportunityId}/gia-du-thau`, { tuGiaDuThauId: a.id }, 201);
    await call('put', planning, `/dau-thau/gia-du-thau/${b.id}/bang-gia`, { bangGia: [{ loai: 'VAT_LIEU', ma: 'THEP', ten: 'Thép (giả lập)', donVi: 'kg', donGia: '20000' }] }, 200);

    expect((await api(t.app, contractsDept).get(`/dau-thau/gia-du-thau/${a.id}/xuat-excel`)).status).toBe(403);
    const est = await api(t.app, board).get(`/dau-thau/gia-du-thau/${a.id}/xuat-excel`).buffer(true).parse(binary as never);
    expect(est.status).toBe(200);
    const s1 = await readSheets(est.body as Buffer);
    expect(Object.keys(s1)).toEqual(['Tong hop', 'Dong', 'Phan tich', 'Bang gia']);
    // L1: 1.020 × 18.500 = 18.870.000 đ/tấn × 2 = 37.740.000; L2: 350.000 × 10 = 3.500.000.
    expect(s1['Dong']!.slice(3).map((r) => [r[0], r[5], r[6]])).toEqual([['L1', 18_870_000, 37_740_000], ['L2', 350_000, 3_500_000]]);
    expect(s1['Tong hop']![3]).toEqual(['Tổng chi phí trực tiếp', '', 41_240_000]);
    expect(String(s1['Tong hop']![1]![0])).toContain('không phải cấu trúc dự toán');
    expect(s1['Bang gia']![3]).toEqual(['Vật liệu', 'THEP', 'Thép (giả lập)', 'kg', 18_500]);

    expect((await api(t.app, contractsDept).get(`/dau-thau/co-hoi/${opportunityId}/so-sanh-gia/xuat-excel?a=${a.id}&b=${b.id}`)).status).toBe(403);
    const cmp = await api(t.app, board).get(`/dau-thau/co-hoi/${opportunityId}/so-sanh-gia/xuat-excel?a=${a.id}&b=${b.id}`).buffer(true).parse(binary as never);
    expect(cmp.status).toBe(200);
    const s2 = await readSheets(cmp.body as Buffer);
    // Chỉ L1 chênh: B = 1.020 × 20.000 = 20.400.000 × 2 = 40.800.000; chênh 3.060.000.
    expect(s2['Chenh theo dong']!.slice(3)).toEqual([['L1', 'Cốt thép (giả lập)', 'tấn', 'Cả hai', 18_870_000, 20_400_000, 37_740_000, 40_800_000, 3_060_000]]);
    expect(s2['Tong']![3]).toEqual(['Tổng chi phí trực tiếp', 41_240_000, 44_300_000, 3_060_000]);
    // Xuất là thao tác nhạy cảm: ghi nhật ký truy cập.
    const logs = await t.prisma.accessLog.findMany({ where: { userId: board.id, kind: 'XUAT_NHAY_CAM', path: { contains: 'xuat-excel' } } });
    expect(logs.length).toBeGreaterThanOrEqual(2);
  });

  it('M17 số 7 (phần giá mua gần nhất): chỉ người có DON_MUA_XEM thấy, chỉ đơn đã duyệt ở dự án người đó có quyền, mới nhất trước; năng suất thực tế chưa có số liệu; "dùng số này" ghi nguồn', async () => {
    const q = `/dau-thau/gia-du-thau-tham-khao?loai=VAT_LIEU&vatTuId=${materialId}`;
    await call('get', contractsDept, q, undefined, 403);
    const noBuy = await call('get', planning, q, undefined, 200);
    expect(noBuy.thucTe).toMatchObject({ coSoLieu: false, thongBao: 'Chưa có số liệu thực tế', bo: [] });
    expect(noBuy.giaMuaGanNhat).toMatchObject({ duocXem: false, dong: null });
    expect(JSON.stringify(noBuy)).not.toContain('18200');

    const all = await call('get', board, q, undefined, 200);
    expect(all.giaMuaGanNhat.duocXem).toBe(true);
    expect(all.giaMuaGanNhat.dong.map((r: { donGia: string; ngay: string; nhaCungCap: string }) => [r.donGia, r.ngay, r.nhaCungCap])).toEqual([
      ['18900', '2026-11-20', 'Nhà cung cấp thép B giả lập'],
      ['18200', '2026-11-02', 'Nhà cung cấp thép A giả lập'],
      ['17800', '2026-10-05', 'Nhà cung cấp thép A giả lập'],
    ]);
    const onlyA = await call('get', projectBuyer, q, undefined, 200);
    expect(onlyA.giaMuaGanNhat.dong.map((r: { donGia: string; duAnId: string }) => [r.donGia, r.duAnId])).toEqual([['18200', projectA], ['17800', projectA]]);
    expect(JSON.stringify(onlyA)).not.toContain(projectB);

    // Thành phần không phải vật tư: chỉ có ô thực tế.
    expect((await call('get', planning, '/dau-thau/gia-du-thau-tham-khao?loai=NHAN_CONG', undefined, 200)).giaMuaGanNhat).toBeNull();

    // "Dùng số này": thành phần gửi kèm nguồn GIA_MUA_GAN_NHAT và mã nguồn; thiếu mã nguồn hoặc vật tư thì bị từ chối.
    const pick = onlyA.giaMuaGanNhat.dong[0].dungSoNay;
    expect(pick).toMatchObject({ nguon: 'GIA_MUA_GAN_NHAT', donGia: '18200' });
    const e = await call('post', projectBuyer, `/dau-thau/co-hoi/${opportunityId}/gia-du-thau`, {}, 201);
    const line = (cost: object) => ({ dong: [{ ma: 'T1', noiDung: 'Cốt thép (giả lập)', donVi: 'kg', khoiLuong: '100', phanTich: [{ loai: 'VAT_LIEU', ma: 'THEP', ten: 'Thép (giả lập)', haoPhi: '1.02', ...cost }] }] });
    await call('put', projectBuyer, `/dau-thau/gia-du-thau/${e.id}/dong`, line({ vatTuId: materialId, donGia: pick.donGia, nguon: 'GIA_MUA_GAN_NHAT' }), 400);
    await call('put', projectBuyer, `/dau-thau/gia-du-thau/${e.id}/dong`, line({ donGia: pick.donGia, nguon: 'GIA_MUA_GAN_NHAT', maNguon: pick.maNguon }), 400);
    await call('put', projectBuyer, `/dau-thau/gia-du-thau/${e.id}/dong`, line({ donGia: '1', nguon: 'THUC_TE_CONG_TRINH' }), 400);
    const saved = await call('put', projectBuyer, `/dau-thau/gia-du-thau/${e.id}/dong`, line({ vatTuId: materialId, donGia: pick.donGia, nguon: pick.nguon, maNguon: pick.maNguon }), 200);
    expect(saved.dong[0].phanTich[0]).toMatchObject({ nguon: 'GIA_MUA_GAN_NHAT', maNguon: pick.maNguon, donGia: '18200' });
    expect(saved.dong[0]).toMatchObject({ donGia: '18564', thanhTien: '1856400' }); // 1,02 × 18.200 = 18.564 × 100
  });
});
