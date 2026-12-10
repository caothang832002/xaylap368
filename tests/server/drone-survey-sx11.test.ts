// SX-11 (docs/73): kiểm thử ảnh flycam, ảnh toàn tuyến theo đợt, gắn lý trình và ngày, so hai đợt.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  batchNameOf,
  chainageSpanOfPhotos,
  compareDroneBatches,
  formatChainageSpan,
  overlapsChainageRange,
  parseOptionalChainage,
  type DronePhotoView,
} from '../../app/server/src/photos/drone-survey.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

function png(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

function makePhotoView(partial: Partial<DronePhotoView> & { id: string; loai: 'FLYCAM' | 'TOAN_TUYEN'; lyTrinhTuM: number }): DronePhotoView {
  const toM = partial.lyTrinhDenM ?? null;
  return {
    duAnId: 'p1',
    dotId: 'b1',
    tenLoai: partial.loai === 'TOAN_TUYEN' ? 'Ảnh toàn tuyến' : 'Ảnh flycam',
    tieuDe: null,
    ngayChup: '2026-12-01',
    lyTrinhDenM: toM,
    lyTrinhTu: formatChainageSpan(partial.lyTrinhTuM, null)!,
    lyTrinhDen: toM !== null ? formatChainageSpan(toM, null) : null,
    lyTrinh: formatChainageSpan(partial.lyTrinhTuM, toM)!,
    hangMucId: null,
    tenHangMuc: null,
    doCaoMet: null,
    huongDo: null,
    tep: `${partial.id}.png`,
    kichThuoc: 1024,
    rong: 1920,
    cao: 1080,
    ghiChu: null,
    luc: new Date('2026-12-01T00:00:00.000Z'),
    ...partial,
  };
}

describe('SX-11: hàm thuần lý trình và so hai đợt ảnh flycam, toàn tuyến', () => {
  it('chuẩn hóa tên đợt, đọc và hiển thị lý trình, kiểm giao đoạn lý trình', () => {
    expect(batchNameOf('  Đợt   1 — Tuyến chính  ')).toBe('Đợt 1 — Tuyến chính');
    expect(parseOptionalChainage('Km1+250')).toEqual({ value: 1250, error: null });
    expect(parseOptionalChainage('   ')).toEqual({ value: null, error: null });
    expect(parseOptionalChainage('abc').error).toMatch(/Km1\+250/);

    expect(formatChainageSpan(null, null)).toBeNull();
    expect(formatChainageSpan(1250, null)).toBe('Km1+250');
    expect(formatChainageSpan(1250, 1250)).toBe('Km1+250');
    expect(formatChainageSpan(1000, 1500)).toBe('Km1+000 – Km1+500');

    expect(overlapsChainageRange(1000, 1500, 1400, 2000)).toBe(true);
    expect(overlapsChainageRange(1000, 1500, 1600, 2000)).toBe(false);
    expect(overlapsChainageRange(500, null, 0, 500)).toBe(true);

    expect(chainageSpanOfPhotos([])).toBeNull();
    expect(
      chainageSpanOfPhotos([
        { chainageFromM: 500, chainageToM: null },
        { chainageFromM: 100, chainageToM: 1200 },
      ]),
    ).toEqual({ fromM: 100, toM: 1200, text: 'Km0+100 – Km1+200' });
  });

  it('ghép cặp đúng loại ảnh theo lý trình trong dung sai, tách riêng ảnh ngoài dung sai và lọc theo khoảng lý trình', () => {
    const left: DronePhotoView[] = [
      makePhotoView({ id: 'l-tt', loai: 'TOAN_TUYEN', lyTrinhTuM: 0, lyTrinhDenM: 1000 }),
      makePhotoView({ id: 'l-1', loai: 'FLYCAM', lyTrinhTuM: 250 }),
      makePhotoView({ id: 'l-2', loai: 'FLYCAM', lyTrinhTuM: 500 }),
      makePhotoView({ id: 'l-only', loai: 'FLYCAM', lyTrinhTuM: 1200 }),
    ];
    const right: DronePhotoView[] = [
      makePhotoView({ id: 'r-tt', loai: 'TOAN_TUYEN', lyTrinhTuM: 0, lyTrinhDenM: 1000 }),
      makePhotoView({ id: 'r-1', loai: 'FLYCAM', lyTrinhTuM: 250 }),
      makePhotoView({ id: 'r-2', loai: 'FLYCAM', lyTrinhTuM: 520 }),
      makePhotoView({ id: 'r-only', loai: 'FLYCAM', lyTrinhTuM: 1800 }),
    ];

    const compared = compareDroneBatches(left, right, { toleranceM: 50 });
    expect(compared.thongKe).toEqual({
      tongDong: 5,
      soCapKhop: 3,
      chiDotTruoc: 1,
      chiDotSau: 1,
      dungSaiMet: 50,
    });
    expect(compared.cap.map((c) => [c.loai, c.trangThai, c.trai?.id ?? null, c.phai?.id ?? null, c.lechMet])).toEqual([
      ['TOAN_TUYEN', 'KHOP', 'l-tt', 'r-tt', 0],
      ['FLYCAM', 'KHOP', 'l-1', 'r-1', 0],
      ['FLYCAM', 'KHOP', 'l-2', 'r-2', 20],
      ['FLYCAM', 'CHI_DOT_TRUOC', 'l-only', null, null],
      ['FLYCAM', 'CHI_DOT_SAU', null, 'r-only', null],
    ]);

    // Dung sai 0 m: Km0+500 và Km0+520 không còn ghép chung.
    const strict = compareDroneBatches(left, right, { toleranceM: 0, kind: 'FLYCAM' });
    expect(strict.thongKe.soCapKhop).toBe(1);
    expect(strict.thongKe.chiDotTruoc).toBe(2);
    expect(strict.thongKe.chiDotSau).toBe(2);

    // Lọc đoạn lý trình Km0+200 – Km0+600: chỉ còn ảnh giao đoạn này.
    const ranged = compareDroneBatches(left, right, { kind: 'FLYCAM', fromM: 200, toM: 600, toleranceM: 50 });
    expect(ranged.cap).toHaveLength(2);
    expect(ranged.cap.every((c) => c.trangThai === 'KHOP')).toBe(true);
  });

  it('không bao giờ ghép nhầm ảnh flycam với ảnh toàn tuyến dù cùng lý trình', () => {
    const left = [makePhotoView({ id: 'l-f', loai: 'FLYCAM', lyTrinhTuM: 500 })];
    const right = [makePhotoView({ id: 'r-t', loai: 'TOAN_TUYEN', lyTrinhTuM: 500 })];
    const res = compareDroneBatches(left, right, { toleranceM: 100 });
    expect(res.thongKe.soCapKhop).toBe(0);
    expect(res.thongKe.chiDotTruoc).toBe(1);
    expect(res.thongKe.chiDotSau).toBe(1);
    // Cùng lý trình 500 m: ảnh toàn tuyến xếp trước ảnh flycam.
    expect(res.cap.map((c) => c.loai)).toEqual(['TOAN_TUYEN', 'FLYCAM']);
  });
});

describe.skipIf(!hasDatabase)('SX-11: API ảnh flycam, ảnh toàn tuyến theo đợt (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let wbsId: string;
  let otherWbsId: string;
  let engineer: TestUser;
  let director: TestUser;
  let accountant: TestUser;
  let outsider: TestUser;
  let externalSupervisor: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Tuyến đường cao tốc giả lập SX-11');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập SX-11');
    wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('ND'), name: 'Nền đường đoạn 1', kind: 'TRU' } })).id;
    otherWbsId = (await t.prisma.wbsNode.create({ data: { projectId: otherProjectId, code: uniq('NDK'), name: 'Hạng mục dự án khác', kind: 'TRU' } })).id;
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProjectId }]);
    externalSupervisor = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    await t.prisma.user.update({ where: { id: externalSupervisor.id }, data: { external: true } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('lập đợt, tải ảnh flycam & toàn tuyến gắn lý trình và ngày, sửa lý trình, so hai đợt, kiểm quyền và phạm vi dự án', async () => {
    // Kiểm ràng buộc đầu vào & phân quyền khi lập đợt
    await api(t.app, accountant).post(`/du-an/${projectId}/anh-tuyen/dot`, { ten: 'Đợt kế toán', ngayChup: '2026-12-01' }).expect(403);
    await api(t.app, externalSupervisor).get(`/du-an/${projectId}/anh-tuyen/dot`).expect(403);
    await api(t.app, outsider).get(`/du-an/${projectId}/anh-tuyen/dot`).expect(404);
    await api(t.app, engineer).post(`/du-an/${projectId}/anh-tuyen/dot`, { ten: 'Đợt lỗi lý trình', ngayChup: '2026-12-01', lyTrinhTu: 'sai' }).expect(400);
    await api(t.app, engineer).post(`/du-an/${projectId}/anh-tuyen/dot`, { ten: 'Đợt ngược', ngayChup: '2026-12-01', lyTrinhTu: 'Km2+000', lyTrinhDen: 'Km1+000' }).expect(400);
    await api(t.app, engineer).post(`/du-an/${projectId}/anh-tuyen/dot`, { ten: 'Đợt thiếu đầu', ngayChup: '2026-12-01', lyTrinhDen: 'Km1+000' }).expect(400);

    // Lập đợt 1 (kỹ thuật hiện trường có BAN_VE_SUA) và đợt 2 (giám đốc dự án có TIEN_DO_SUA)
    const batch1 = (
      await api(t.app, engineer)
        .post(`/du-an/${projectId}/anh-tuyen/dot`, {
          ten: '  Đợt  1 — Trước đắp nền ',
          ngayChup: '2026-12-01',
          lyTrinhTu: 'Km0+000',
          lyTrinhDen: 'Km2+000',
          ghiChu: 'Trời nắng, bay cao 80m',
        })
        .expect(201)
    ).body;
    expect(batch1.ten).toBe('Đợt 1 — Trước đắp nền');
    expect(batch1.ngayChup).toBe('2026-12-01');
    expect(batch1.lyTrinh).toBe('Km0+000 – Km2+000');

    // Trùng tên đợt trong cùng dự án -> 409
    await api(t.app, engineer).post(`/du-an/${projectId}/anh-tuyen/dot`, { ten: 'Đợt 1 — Trước đắp nền', ngayChup: '2026-12-02' }).expect(409);

    const batch2 = (
      await api(t.app, director)
        .post(`/du-an/${projectId}/anh-tuyen/dot`, {
          ten: 'Đợt 2 — Sau đắp K95',
          ngayChup: '2026-12-10',
          lyTrinhTu: 'Km0+000',
          lyTrinhDen: 'Km2+500',
        })
        .expect(201)
    ).body;

    // Đợt thuộc dự án khác để kiểm chặn so chéo dự án
    const otherBatch = (
      await api(t.app, outsider)
        .post(`/du-an/${otherProjectId}/anh-tuyen/dot`, { ten: 'Đợt dự án khác', ngayChup: '2026-12-01' })
        .expect(201)
    ).body;

    // Kiểm lỗi khi tải ảnh: thiếu lý trình, sai tệp, sai hạng mục, thiếu quyền
    await api(t.app, accountant).upload(`/anh-tuyen/dot/${batch1.id}/anh`, png(1600, 900), 'kt.png', { loai: 'FLYCAM', lyTrinhTu: 'Km0+500' }).expect(403);
    await api(t.app, engineer).upload(`/anh-tuyen/dot/${batch1.id}/anh`, png(1600, 900), 'no-km.png', { loai: 'FLYCAM' }).expect(400);
    await api(t.app, engineer).upload(`/anh-tuyen/dot/${batch1.id}/anh`, Buffer.from('khong phai anh'), 'text.txt', { loai: 'FLYCAM', lyTrinhTu: 'Km0+500' }).expect(400);
    await api(t.app, engineer)
      .upload(`/anh-tuyen/dot/${batch1.id}/anh`, png(1600, 900), 'bad-wbs.png', { loai: 'FLYCAM', lyTrinhTu: 'Km0+500', hangMucId: otherWbsId })
      .expect(400);

    // Tải ảnh vào đợt 1
    const raw1 = png(1920, 1080);
    const p1Corridor = (
      await api(t.app, engineer)
        .upload(`/anh-tuyen/dot/${batch1.id}/anh`, raw1, 'toan-tuyen-d1.png', {
          loai: 'TOAN_TUYEN',
          lyTrinhTu: 'Km0+000',
          lyTrinhDen: 'Km1+000',
          tieuDe: 'Bình đồ ảnh đoạn Km0 – Km1',
          doCaoMet: '120',
          huongDo: '90',
        })
        .expect(201)
    ).body;
    expect(p1Corridor.loai).toBe('TOAN_TUYEN');
    expect(p1Corridor.lyTrinh).toBe('Km0+000 – Km1+000');
    expect(p1Corridor.ngayChup).toBe('2026-12-01');
    expect(p1Corridor.doCaoMet).toBe(120);
    expect(p1Corridor.huongDo).toBe(90);
    expect(p1Corridor.rong).toBe(1920);
    expect(p1Corridor.cao).toBe(1080);

    const p1FlycamA = (
      await api(t.app, engineer)
        .upload(`/anh-tuyen/dot/${batch1.id}/anh`, png(1280, 720), 'fc-d1-a.png', {
          loai: 'FLYCAM',
          lyTrinhTu: 'Km0+500',
          ngayChup: '2026-12-02',
          tieuDe: 'Cống hộp Km0+500',
          hangMucId: wbsId,
        })
        .expect(201)
    ).body;
    expect(p1FlycamA.ngayChup).toBe('2026-12-02');
    expect(p1FlycamA.tenHangMuc).toBe('Nền đường đoạn 1');

    const p1FlycamB = (
      await api(t.app, engineer)
        .upload(`/anh-tuyen/dot/${batch1.id}/anh`, png(1280, 720), 'fc-d1-b.png', {
          loai: 'FLYCAM',
          lyTrinhTu: 'Km1+800',
          tieuDe: 'Mố cầu vượt',
        })
        .expect(201)
    ).body;

    // Tải ảnh vào đợt 2
    const p2Corridor = (
      await api(t.app, director)
        .upload(`/anh-tuyen/dot/${batch2.id}/anh`, png(1920, 1080), 'toan-tuyen-d2.png', {
          loai: 'TOAN_TUYEN',
          lyTrinhTu: 'Km0+000',
          lyTrinhDen: 'Km1+000',
          tieuDe: 'Bình đồ ảnh đợt 2 đoạn Km0 – Km1',
        })
        .expect(201)
    ).body;

    const p2FlycamA = (
      await api(t.app, director)
        .upload(`/anh-tuyen/dot/${batch2.id}/anh`, png(1280, 720), 'fc-d2-a.png', {
          loai: 'FLYCAM',
          lyTrinhTu: 'Km0+525',
          tieuDe: 'Cống hộp sau đắp nền',
        })
        .expect(201)
    ).body;

    const p2FlycamNew = (
      await api(t.app, director)
        .upload(`/anh-tuyen/dot/${batch2.id}/anh`, png(1280, 720), 'fc-d2-new.png', {
          loai: 'FLYCAM',
          lyTrinhTu: 'Km2+400',
          tieuDe: 'Điểm mới mở rộng',
        })
        .expect(201)
    ).body;

    // Danh sách đợt: kế toán xem được (duocSua = false), thống kê số ảnh và phạm vi lý trình
    const listAcc = (await api(t.app, accountant).get(`/du-an/${projectId}/anh-tuyen/dot`).expect(200)).body;
    expect(listAcc.duocSua).toBe(false);
    expect(listAcc.dot.map((d: { id: string }) => d.id)).toEqual([batch2.id, batch1.id]);
    const b1Summary = listAcc.dot.find((d: { id: string }) => d.id === batch1.id);
    expect(b1Summary.soAnh).toBe(3);
    expect(b1Summary.soAnhFlycam).toBe(2);
    expect(b1Summary.soAnhToanTuyen).toBe(1);
    expect(b1Summary.phamViAnh).toBe('Km0+000 – Km1+800');

    // Chi tiết đợt & lọc theo loại + khoảng lý trình
    const detailFiltered = (await api(t.app, accountant).get(`/anh-tuyen/dot/${batch1.id}?loai=FLYCAM&lyTrinhTu=${encodeURIComponent('Km0+400')}&lyTrinhDen=${encodeURIComponent('Km1+000')}`).expect(200)).body;
    expect(detailFiltered.anh.map((a: { id: string }) => a.id)).toEqual([p1FlycamA.id]);

    // Tải tệp ảnh: kế toán xem được, người dự án khác bị 404
    const fileRes = await api(t.app, accountant).get(`/anh-tuyen/anh/${p1Corridor.id}/tep`).expect(200);
    expect(fileRes.headers['content-type']).toMatch(/image\/png/);
    expect(Buffer.compare(fileRes.body, raw1)).toBe(0);
    await api(t.app, outsider).get(`/anh-tuyen/anh/${p1Corridor.id}/tep`).expect(404);

    // Sửa thông tin ảnh (cập nhật lý trình)
    const editedPhoto = (
      await api(t.app, engineer)
        .put(`/anh-tuyen/anh/${p1FlycamB.id}`, { lyTrinhTu: 'Km1+850', ghiChu: 'Cập nhật lại lý trình thực đo' })
        .expect(200)
    ).body;
    expect(editedPhoto.lyTrinh).toBe('Km1+850');
    expect(editedPhoto.ghiChu).toBe('Cập nhật lại lý trình thực đo');

    // So hai đợt
    await api(t.app, accountant).get(`/du-an/${projectId}/anh-tuyen/so-sanh?dotTruoc=${batch1.id}&dotSau=${batch1.id}`).expect(400);
    await api(t.app, engineer).get(`/du-an/${projectId}/anh-tuyen/so-sanh?dotTruoc=${batch1.id}&dotSau=${otherBatch.id}`).expect(404);
    await api(t.app, outsider).get(`/du-an/${projectId}/anh-tuyen/so-sanh?dotTruoc=${batch1.id}&dotSau=${batch2.id}`).expect(404);

    const compared = (
      await api(t.app, accountant)
        .get(`/du-an/${projectId}/anh-tuyen/so-sanh?dotTruoc=${batch1.id}&dotSau=${batch2.id}&dungSaiMet=50`)
        .expect(200)
    ).body;
    expect(compared.dotTruoc.id).toBe(batch1.id);
    expect(compared.dotSau.id).toBe(batch2.id);
    expect(compared.thongKe).toEqual({
      tongDong: 4,
      soCapKhop: 2,
      chiDotTruoc: 1,
      chiDotSau: 1,
      dungSaiMet: 50,
    });
    expect(compared.cap.map((c: { loai: string; trangThai: string; lechMet: number | null; trai: { id: string } | null; phai: { id: string } | null }) => [
      c.loai,
      c.trangThai,
      c.trai?.id ?? null,
      c.phai?.id ?? null,
      c.lechMet,
    ])).toEqual([
      ['TOAN_TUYEN', 'KHOP', p1Corridor.id, p2Corridor.id, 0],
      ['FLYCAM', 'KHOP', p1FlycamA.id, p2FlycamA.id, 25],
      ['FLYCAM', 'CHI_DOT_TRUOC', p1FlycamB.id, null, null],
      ['FLYCAM', 'CHI_DOT_SAU', null, p2FlycamNew.id, null],
    ]);

    // Sửa đợt và xóa ảnh, xóa đợt
    const updatedBatch = (
      await api(t.app, engineer)
        .put(`/anh-tuyen/dot/${batch1.id}`, { ten: 'Đợt 1 — Trước đắp nền (đã rà)', lyTrinhDen: 'Km2+100' })
        .expect(200)
    ).body;
    expect(updatedBatch.ten).toBe('Đợt 1 — Trước đắp nền (đã rà)');
    expect(updatedBatch.lyTrinh).toBe('Km0+000 – Km2+100');

    await api(t.app, accountant).delete(`/anh-tuyen/anh/${p1FlycamB.id}`).expect(403);
    await api(t.app, engineer).delete(`/anh-tuyen/anh/${p1FlycamB.id}`).expect(200);
    await api(t.app, engineer).get(`/anh-tuyen/anh/${p1FlycamB.id}/tep`).expect(404);

    await api(t.app, director).delete(`/anh-tuyen/dot/${batch2.id}`).expect(200);
    await api(t.app, director).get(`/anh-tuyen/dot/${batch2.id}`).expect(404);
  });
});
