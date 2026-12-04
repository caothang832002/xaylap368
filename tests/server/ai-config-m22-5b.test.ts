// M22-5b (docs/55 mục 4.6 "Vết", 6.5; PL-18 — CHUA-DOI-CHIEU): tỷ lệ đọc phiếu đúng theo nhà cung cấp đọc và nhà cung cấp hàng (máy chủ),
// và cấu hình `docPhieu`, `anhHienTruong` chỉ AI_QUAN_TRI sửa được (thẻ Quản trị → Trợ lý AI). Dữ liệu giả lập, mã nhà cung cấp đọc riêng
// cho bài này để không lẫn với các bài khác dùng chung cơ sở dữ liệu.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accuracyBy, aiFilledCells, fieldGroupOf, scoreOne, type AccuracyInput } from '../../app/server/src/ai/document-accuracy.js';
import { DEFAULT_DOC_PHIEU_CONFIG } from '../../app/server/src/ai/document-extract.js';
import { DEFAULT_ANH_HIEN_TRUONG_CONFIG } from '../../app/server/src/attachments/field-evidence.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const output = (o: { truong?: Record<string, string | null>; ncc?: string | null; donMua?: string | null; dong?: Record<string, string | null>[] }) => ({
  loai: 'PHIEU_GIAO',
  truong: Object.fromEntries(Object.entries(o.truong ?? {}).map(([k, v]) => [k, v === null ? undefined : { giaTri: v, doTinCay: 9000, khoi: 1 }]).filter(([, v]) => v)),
  ghep: { nhaCungCapId: o.ncc ?? null, donMuaId: o.donMua ?? null },
  dong: (o.dong ?? []).map((d, i) => ({ thuTu: i + 1, tenHang: null, donVi: null, soLuong: null, donGia: null, thanhTien: null, vatTuId: null, dongDonMuaId: null, heSoQuyDoi: null, ...d })),
});
const reviewed = (edits: { truong: string; giaTriAi: unknown; giaTriNguoi?: unknown }[]) => ({ loaiNhap: 'PHIEU_NHAP', cacTruongDaSua: edits.map((e) => ({ giaTriNguoi: 'x', ...e })) });

describe('M22-5b: cách đo tỷ lệ đọc đúng (hàm thuần)', () => {
  it('ô AI đọc ra: trường đầu phiếu, ghép nhà cung cấp, đơn mua, từng ô của dòng; bỏ cacMaSoThue và ô trống', () => {
    const o = output({ truong: { soChungTu: 'PG-1', ngay: '2026-12-01', bienSo: null }, ncc: 's1', dong: [{ tenHang: 'Cát', soLuong: '10.0000', vatTuId: 'm1' }, { tenHang: 'Đá' }] });
    expect(aiFilledCells({ ...o, truong: { ...o.truong, cacMaSoThue: ['0099000001'] } })).toBe(2 + 1 + 3 + 1);
    expect(aiFilledCells(null)).toBe(0);
    expect(aiFilledCells({ dong: [null, 'x'] })).toBe(0);
  });

  it('ô kiểm = ô AI đọc + ô AI để trống mà người kiểm điền; ô sai = số ô người kiểm sửa; chưa kiểm thì không chấm', () => {
    const o = output({ truong: { soChungTu: 'PG-1', ngay: '2026-12-01' }, ncc: 's1', dong: [{ tenHang: 'Cát', soLuong: '10.0000' }] });
    expect(scoreOne(o, null)).toBeNull();
    expect(scoreOne(o, { loaiNhap: 'PHIEU_NHAP' })).toBeNull();
    expect(scoreOne(o, reviewed([]))).toEqual({ soOKiem: 5, soOSai: 0, truong: [] });
    expect(scoreOne(o, reviewed([{ truong: 'ngay', giaTriAi: '2026-12-01' }, { truong: 'dong[1].vatTuId', giaTriAi: null }, { truong: 'dong[1].soLuong', giaTriAi: '10.0000' }]))).toEqual({
      soOKiem: 6, soOSai: 3, truong: ['ngay', 'dong.vatTuId', 'dong.soLuong'],
    });
    expect(fieldGroupOf('dong[12].donGia')).toBe('dong.donGia');
    expect(fieldGroupOf('maSoThue')).toBe('maSoThue');
  });

  it('gom theo khóa: lần bỏ qua, chờ kiểm chỉ đếm số lần; tỷ lệ phần vạn làm tròn xuống; trường hay sai xếp theo số lần', () => {
    const o = output({ truong: { soChungTu: 'A', ngay: 'B' }, dong: [{ tenHang: 'X' }] }); // 3 ô
    const rows: AccuracyInput[] = [
      { providerCode: 'p', external: false, supplierId: 's1', status: 'DA_TAO_NHAP', output: o, reviewed: reviewed([]) },
      { providerCode: 'p', external: false, supplierId: 's1', status: 'DA_TAO_NHAP', output: o, reviewed: reviewed([{ truong: 'ngay', giaTriAi: 'B' }]) },
      { providerCode: 'p', external: false, supplierId: 's2', status: 'DA_TAO_NHAP', output: o, reviewed: reviewed([{ truong: 'ngay', giaTriAi: 'B' }, { truong: 'dong[1].tenHang', giaTriAi: 'X' }]) },
      { providerCode: 'p', external: false, supplierId: 's2', status: 'BO_QUA', output: o, reviewed: null },
      { providerCode: 'q', external: true, supplierId: null, status: 'CHO_KIEM', output: o, reviewed: null },
    ];
    const byReader = accuracyBy(rows, (r) => r.providerCode);
    expect(byReader[0]).toMatchObject({ ma: 'p', soLanDoc: 4, daKiem: 3, boQua: 1, khongPhaiSua: 1, soOKiem: 9, soOSai: 3, tyLeDung: 6666 });
    expect(byReader[0]!.truongHaySai).toEqual([{ truong: 'ngay', soLan: 2 }, { truong: 'dong.tenHang', soLan: 1 }]);
    expect(byReader[1]).toMatchObject({ ma: 'q', soLanDoc: 1, daKiem: 0, tyLeDung: null, truongHaySai: [] });
    const bySupplier = accuracyBy(rows, (r) => r.supplierId);
    expect(bySupplier.map((g) => [g.ma, g.tyLeDung])).toEqual([['s1', 8333], ['s2', 3333], [null, null]]);
  });
});

describe.skipIf(!hasDatabase)('M22-5b: API tỷ lệ đọc đúng và quyền sửa cấu hình (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let keeper: TestUser;
  let projectId: string;
  let supplierId: string;
  const reader = uniq('kt-doc');
  const otherReader = uniq('kt-ngoai');

  const seed = async (o: { provider: string; external?: boolean; at: string; status: 'DA_TAO_NHAP' | 'BO_QUA' | 'CHO_KIEM'; supplier: string | null; out: object; rev: object | null }) => {
    const p = await t.prisma.aiProposal.create({
      data: { projectId, feature: 'DOC_PHIEU_GIAO', providerCode: o.provider, external: o.external ?? false, requestedById: keeper.id, inputText: 'văn bản giả lập', output: o.out as never, ...(o.rev ? { reviewed: o.rev as never, reviewedById: keeper.id, reviewedAt: new Date(o.at) } : {}), createdAt: new Date(o.at) },
    });
    await t.prisma.documentExtraction.create({ data: { projectId, createdById: keeper.id, providerCode: o.provider, external: o.external ?? false, pageCount: 1, status: o.status, supplierId: o.supplier, proposalId: p.id } });
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (tỷ lệ đọc phiếu)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    supplierId = (await createPartner(t.prisma, `Công ty TNHH Vật liệu ${reader}`, ['NHA_CUNG_CAP'])).id;
    const o = output({ truong: { soChungTu: 'PG-1', ngay: '2026-12-01', maSoThue: '0099000001' }, ncc: supplierId, dong: [{ tenHang: 'Cát giả lập' }] }); // 5 ô
    // 2026-11-30T17:30Z = 00:30 ngày 01/12 giờ Việt Nam; 2026-11-30T16:30Z = 23:30 ngày 30/11 giờ Việt Nam.
    await seed({ provider: reader, at: '2026-11-30T17:30:00Z', status: 'DA_TAO_NHAP', supplier: supplierId, out: o, rev: reviewed([]) });
    await seed({ provider: reader, at: '2026-12-02T03:00:00Z', status: 'DA_TAO_NHAP', supplier: supplierId, out: o, rev: reviewed([{ truong: 'ngay', giaTriAi: '2026-12-01' }, { truong: 'dong[1].vatTuId', giaTriAi: null }]) });
    await seed({ provider: reader, at: '2026-11-30T16:30:00Z', status: 'BO_QUA', supplier: null, out: o, rev: null });
    await seed({ provider: otherReader, external: true, at: '2026-12-02T03:00:00Z', status: 'CHO_KIEM', supplier: supplierId, out: o, rev: null });
  });

  afterAll(async () => {
    await t.prisma.appSetting.deleteMany({ where: { key: { in: ['docPhieu', 'anhHienTruong'] } } });
    await t?.close();
  });

  it('tỷ lệ theo nhà cung cấp đọc (tách trong mạng / dịch vụ ngoài) và theo nhà cung cấp hàng có tên; có lời giải thích cách tính', async () => {
    const res = await api(t.app, admin).get('/doc-phieu/quan-tri/ty-le-doc-dung');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const mine = res.body.theoNhaCungCapDoc.find((g: { ma: string }) => g.ma === reader);
    expect(mine).toMatchObject({ goiRaNgoai: false, soLanDoc: 3, daKiem: 2, boQua: 1, khongPhaiSua: 1, soOKiem: 11, soOSai: 2, tyLeDung: 8181 });
    expect(mine.truongHaySai).toEqual([{ truong: 'dong.vatTuId', soLan: 1 }, { truong: 'ngay', soLan: 1 }]);
    expect(res.body.theoNhaCungCapDoc.find((g: { ma: string }) => g.ma === otherReader)).toMatchObject({ goiRaNgoai: true, soLanDoc: 1, daKiem: 0, tyLeDung: null });
    const supplier = res.body.theoNhaCungCapHang.find((g: { ma: string }) => g.ma === supplierId);
    expect(supplier).toMatchObject({ ten: `Công ty TNHH Vật liệu ${reader}`, soLanDoc: 3, daKiem: 2, tyLeDung: 8181 });
    expect(res.body.cachTinh).toMatch(/người kiểm phải sửa tính là sai/);
  });

  it('lọc theo ngày đọc tính theo giờ Việt Nam; từ ngày sau đến ngày bị từ chối; ngày sai dạng bị từ chối', async () => {
    const day1 = await api(t.app, admin).get('/doc-phieu/quan-tri/ty-le-doc-dung?tuNgay=2026-12-01&denNgay=2026-12-01');
    expect(day1.status).toBe(200);
    expect(day1.body).toMatchObject({ tuNgay: '2026-12-01', denNgay: '2026-12-01' });
    expect(day1.body.theoNhaCungCapDoc.find((g: { ma: string }) => g.ma === reader)).toMatchObject({ soLanDoc: 1, daKiem: 1, tyLeDung: 10_000 });
    const nov = await api(t.app, admin).get('/doc-phieu/quan-tri/ty-le-doc-dung?denNgay=2026-11-30');
    expect(nov.body.theoNhaCungCapDoc.find((g: { ma: string }) => g.ma === reader)).toMatchObject({ soLanDoc: 1, boQua: 1, tyLeDung: null });
    expect((await api(t.app, admin).get('/doc-phieu/quan-tri/ty-le-doc-dung?tuNgay=2026-12-02&denNgay=2026-12-01')).status).toBe(400);
    expect((await api(t.app, admin).get('/doc-phieu/quan-tri/ty-le-doc-dung?tuNgay=01-12-2026')).status).toBe(400);
  });

  it('chỉ AI_QUAN_TRI xem tỷ lệ và sửa cấu hình docPhieu, anhHienTruong; thủ kho xem cấu hình được nhưng không sửa được', async () => {
    expect((await api(t.app, keeper).get('/doc-phieu/quan-tri/ty-le-doc-dung')).status).toBe(403);
    expect((await api(t.app, keeper).put('/cau-hinh/doc-phieu', DEFAULT_DOC_PHIEU_CONFIG)).status).toBe(403);
    expect((await api(t.app, keeper).put('/cau-hinh/anh-hien-truong', DEFAULT_ANH_HIEN_TRUONG_CONFIG)).status).toBe(403);
    expect((await api(t.app, keeper).get('/cau-hinh/doc-phieu')).status).toBe(200);
    const saved = await api(t.app, admin).put('/cau-hinh/anh-hien-truong', { ...DEFAULT_ANH_HIEN_TRUONG_CONFIG, mauDau: ['GIO_CHUP', 'TEN_DU_AN'], nguongLechGioGiay: 600 });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect((await api(t.app, keeper).get('/cau-hinh/anh-hien-truong')).body).toMatchObject({ mauDau: ['GIO_CHUP', 'TEN_DU_AN'], nguongLechGioGiay: 600 });
    const doc = await api(t.app, admin).put('/cau-hinh/doc-phieu', { ...DEFAULT_DOC_PHIEU_CONFIG, nguongVang: 8500, tieuDeCot: { ...DEFAULT_DOC_PHIEU_CONFIG.tieuDeCot, soLuong: ['so luong', 'kl giao'] } });
    expect(doc.status, JSON.stringify(doc.body)).toBe(200);
    expect((await api(t.app, keeper).get('/cau-hinh/doc-phieu')).body).toMatchObject({ nguongVang: 8500, tieuDeCot: { soLuong: ['so luong', 'kl giao'] } });
    // Ngưỡng đỏ lớn hơn ngưỡng vàng bị từ chối (máy chủ kiểm lại dù giao diện đã chặn).
    expect((await api(t.app, admin).put('/cau-hinh/doc-phieu', { ...DEFAULT_DOC_PHIEU_CONFIG, nguongDo: 9000 })).status).toBe(400);
  });
});
