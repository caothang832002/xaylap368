// M16-1 (docs/51 mục M16.3, M16.4, M16.5, M16.7; MIX-01): trạm trộn — cấp phối có phiên bản và căn cứ duyệt, mẻ trộn tự lấy phiên bản
// hiệu lực (bài bắt buộc M16 số 1), sai số cân và mẻ cần xử lý (số 2, phần đánh dấu; phần nhắc ở trung tâm nhắc hạn là việc M16-1b),
// gom tiêu hao thành phiếu xuất kho NHÁP (số 6), đơn giá chuyển nội bộ bị che. Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import {
  aggregateConsumption,
  DEFAULT_MIXING_CONFIG,
  designVersionAt,
  evaluateTolerance,
  exactTarget,
  mixingConfigOf,
  roundToQuantity,
  transferPriceAt,
  vietnamDayOf,
} from '../../app/server/src/mixing/mixing-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('M16-1: hàm thuần của trạm trộn', () => {
  it('M16 số 1 (MIX-01): chỉ phiên bản đã duyệt hiệu lực tại ngày trộn được chọn; nhiều phiên bản cùng hiệu lực thì số lớn nhất thắng', () => {
    const v = (id: string, version: number, status: 'NHAP' | 'DA_DUYET' | 'HET_HIEU_LUC', from: string, to: string | null = null) => ({ id, version, status, effectiveFrom: d(from), effectiveTo: to ? d(to) : null });
    const versions = [v('a', 1, 'DA_DUYET', '2026-01-01', '2026-06-30'), v('b', 2, 'DA_DUYET', '2026-06-01'), v('c', 3, 'NHAP', '2026-01-01'), v('e', 4, 'HET_HIEU_LUC', '2026-01-01')];
    expect(designVersionAt(versions, d('2026-05-31'))?.id).toBe('a');
    expect(designVersionAt(versions, d('2026-06-15'))?.id).toBe('b'); // a và b cùng hiệu lực: b (phiên bản 2)
    expect(designVersionAt(versions, d('2026-07-01'))?.id).toBe('b');
    expect(designVersionAt(versions, d('2025-12-31'))).toBeNull();
    expect(designVersionAt([v('c', 3, 'NHAP', '2026-01-01')], d('2026-06-01'))).toBeNull();
  });

  it('M16 số 2: sai số so trên số chính xác; đúng bằng giới hạn chưa vượt; thành phần không có sai số cho phép không đánh giá', () => {
    const target = exactTarget(3_500_000n, 20_000n); // 350 kg/m3 × 2 m3 = 700 kg (× 10^8)
    expect(roundToQuantity(target)).toBe(7_000_000n);
    expect(evaluateTolerance(target, 7_140_000n, 200)).toEqual({ deviationBp: 200, exceeded: false }); // +2% đúng giới hạn
    expect(evaluateTolerance(target, 7_140_001n, 200)).toEqual({ deviationBp: 200, exceeded: true }); // vượt một chút
    expect(evaluateTolerance(target, 6_790_000n, 200)).toEqual({ deviationBp: -300, exceeded: true });
    expect(evaluateTolerance(target, 9_000_000n, null)).toEqual({ deviationBp: 2857, exceeded: false });
    expect(evaluateTolerance(0n, 1n, 100)).toEqual({ deviationBp: null, exceeded: true });
    expect(evaluateTolerance(0n, 0n, 100)).toEqual({ deviationBp: null, exceeded: false });
  });

  it('M16 số 6: gom thực cân theo vật tư; ngày trộn theo giờ Việt Nam; đơn giá hiệu lực; cấu hình mặc định không có sai số', () => {
    expect(aggregateConsumption([{ materialId: 'xm', actualQuantity: 7_000_000n }, { materialId: 'cat', actualQuantity: 15_000_000n }, { materialId: 'xm', actualQuantity: 3_505_000n }, { materialId: 'pg', actualQuantity: 0n }])).toEqual([
      { materialId: 'xm', quantity: 10_505_000n },
      { materialId: 'cat', quantity: 15_000_000n },
    ]);
    expect(vietnamDayOf(new Date('2026-11-29T18:30:00.000Z')).toISOString().slice(0, 10)).toBe('2026-11-30');
    expect(vietnamDayOf(new Date('2026-11-29T16:59:59.000Z')).toISOString().slice(0, 10)).toBe('2026-11-29');
    const prices = [
      { id: 'p1', effectiveFrom: d('2026-01-01'), createdAt: new Date(1) },
      { id: 'p2', effectiveFrom: d('2026-07-01'), createdAt: new Date(2) },
      { id: 'p3', effectiveFrom: d('2026-07-01'), createdAt: new Date(3) },
    ];
    expect(transferPriceAt(prices, d('2026-06-30'))?.id).toBe('p1');
    expect(transferPriceAt(prices, d('2026-07-01'))?.id).toBe('p3');
    expect(transferPriceAt(prices, d('2025-12-31'))).toBeNull();
    expect(mixingConfigOf(null)).toEqual(DEFAULT_MIXING_CONFIG);
    expect(mixingConfigOf({ soVe: 'LUNG_TUNG' })).toEqual(DEFAULT_MIXING_CONFIG);
    expect(JSON.stringify(DEFAULT_MIXING_CONFIG)).not.toMatch(/saiSo/i);
  });

  it('M16.5: vai trò trưởng trạm có quyền trạm trộn, không có DU_AN_XEM và không xem đơn giá nội bộ; chỉ huy trưởng không xem đơn giá', () => {
    expect(ROLE_PERMISSIONS.TRAM_TRUONG).toEqual(expect.arrayContaining(['TRAM_TRON_XEM', 'CAP_PHOI_SUA', 'TRAM_TRON_GHI', 'CHUYEN_XE_GHI']));
    expect(ROLE_PERMISSIONS.TRAM_TRUONG).not.toContain('DU_AN_XEM');
    expect(ROLE_PERMISSIONS.TRAM_TRUONG).not.toContain('DON_GIA_NOI_BO_XEM');
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).toEqual(expect.arrayContaining(['TRAM_TRON_XEM', 'TRAM_TRON_NHAN', 'CHUYEN_XE_XAC_NHAN']));
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).not.toContain('DON_GIA_NOI_BO_XEM');
    expect(ROLE_PERMISSIONS.KE_TOAN_TRUONG).toEqual(expect.arrayContaining(['CAP_PHOI_SUA', 'DON_GIA_NOI_BO_XEM']));
  });
});

describe.skipIf(!hasDatabase)('M16-1: trạm trộn qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let station: TestUser; // trưởng trạm (toàn công ty)
  let chiefAccountant: TestUser;
  let chief: TestUser;
  let legal: TestUser;
  let companyWarehouseId: string;
  let projectWarehouseId: string;
  let cement: string;
  let sand: string;
  let admixture: string;

  const call = async (method: 'post' | 'patch' | 'put', user: TestUser, url: string, body: object, status: number) => {
    const res = await api(t.app, user)[method](url).send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const newPlant = async () => call('post', station, '/tram-tron', { ma: uniq('TRAM'), ten: 'Trạm trộn giả lập', loaiSanPham: 'BE_TONG_XI_MANG', khoId: companyWarehouseId }, 201);
  const designBody = (extra: object = {}) => ({
    ma: uniq('CP'),
    tenSanPham: 'Bê tông mác giả lập',
    donVi: 'M3',
    hieuLucTu: '2026-01-01',
    thanhPhan: [
      { vatTuId: cement, khoiLuong: '350', saiSoChoPhep: 200 },
      { vatTuId: sand, khoiLuong: '0,75' },
    ],
    ...extra,
  });
  const approve = (id: string) => call('post', station, `/cap-phoi/${id}/duyet`, { soVanBan: 'VB-GL-01/2026', ngayVanBan: '2026-01-01', benDuyet: 'Tư vấn giám sát giả lập' }, 201);
  const batchBody = (code: string, extra: object = {}) => ({
    so: uniq('ME'),
    thoiDiemTron: '2026-11-20T08:00:00+07:00',
    maCapPhoi: code,
    khoiLuong: '2',
    thanhPhan: [
      { vatTuId: cement, thucCan: '700' },
      { vatTuId: sand, thucCan: '1,5' },
    ],
    ...extra,
  });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (trạm trộn)');
    station = await createUser(t.prisma, [{ role: 'TRAM_TRUONG', projectId: null }]);
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    legal = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId: null }]);
    companyWarehouseId = (await t.prisma.warehouse.create({ data: { projectId: null, code: uniq('KCTY'), name: 'Kho nguyên liệu trạm giả lập', kind: 'CONG_TY' } })).id;
    projectWarehouseId = (await t.prisma.warehouse.create({ data: { projectId, code: uniq('KCT'), name: 'Kho công trình giả lập', kind: 'CONG_TRINH' } })).id;
    cement = (await t.prisma.material.create({ data: { code: uniq('XM'), name: 'Xi măng giả lập', unit: 'kg' } })).id;
    sand = (await t.prisma.material.create({ data: { code: uniq('CAT'), name: 'Cát vàng giả lập', unit: 'm3' } })).id;
    admixture = (await t.prisma.material.create({ data: { code: uniq('PG'), name: 'Phụ gia giả lập', unit: 'lít' } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('trạm: kho nguyên liệu phải là kho công ty; loại sản phẩm theo cấu hình; chỉ huy trưởng xem được, không lập; pháp chế không xem', async () => {
    const bad = await call('post', station, '/tram-tron', { ma: uniq('TRAM'), ten: 'Trạm sai kho', loaiSanPham: 'TAU_VU_TRU', khoId: projectWarehouseId }, 400);
    expect(bad.chiTiet).toEqual([
      'Loại sản phẩm "TAU_VU_TRU" chưa có trong cấu hình trạm trộn.',
      'Kho nguyên liệu của trạm phải là kho công ty (không thuộc dự án), để nguyên liệu không ghi vào chi phí dự án.',
    ]);
    const plant = await newPlant();
    expect(plant).toMatchObject({ loaiSanPham: 'BE_TONG_XI_MANG', khoId: companyWarehouseId, dangDung: true });
    await call('post', chief, '/tram-tron', { ma: uniq('TRAM'), ten: 'x', loaiSanPham: 'KHAC', khoId: companyWarehouseId }, 403);
    expect((await api(t.app, chief).get('/tram-tron').expect(200)).body.some((p: { id: string }) => p.id === plant.id)).toBe(true);
    await api(t.app, legal).get('/tram-tron').expect(403);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'MixingPlant', entityId: plant.id } })).toBe(1);
  });

  it('TT-UI-1: danh mục chọn khi lập trạm chỉ có kho công ty đang dùng, người nội bộ (mã, họ tên); chỉ người lập được trạm gọi được; sửa trạm, ngừng dùng', async () => {
    const options = (await api(t.app, station).get('/tram-tron/lua-chon').expect(200)).body;
    expect(options.loaiSanPham.map((k: { ma: string }) => k.ma)).toContain('BE_TONG_XI_MANG');
    expect(options.kho.some((w: { id: string }) => w.id === companyWarehouseId)).toBe(true);
    expect(options.kho.some((w: { id: string }) => w.id === projectWarehouseId)).toBe(false);
    const me = options.nguoi.find((u: { id: string }) => u.id === station.id);
    expect(me).toBeDefined();
    expect(Object.keys(me).sort()).toEqual(['hoTen', 'id']);
    await api(t.app, chief).get('/tram-tron/lua-chon').expect(403);
    await api(t.app, legal).get('/tram-tron/lua-chon').expect(403);
    const plant = await newPlant();
    const updated = await call('patch', station, `/tram-tron/${plant.id}`, { ten: 'Trạm giả lập đã sửa', diaDiem: 'Bãi giả lập', truongTramId: station.id, dangDung: false }, 200);
    expect(updated).toMatchObject({ ma: plant.ma, ten: 'Trạm giả lập đã sửa', diaDiem: 'Bãi giả lập', truongTramId: station.id, dangDung: false });
    await call('patch', station, `/tram-tron/${plant.id}`, { khoId: projectWarehouseId }, 400);
  });

  it('M16 số 1 (MIX-01): mẻ tự lấy phiên bản cấp phối hiệu lực tại thời điểm trộn; phiên bản đã duyệt không sửa; cấp phối chưa duyệt không dùng được', async () => {
    const plant = await newPlant();
    const body = designBody();
    const v1 = await call('post', station, `/tram-tron/${plant.id}/cap-phoi`, body, 201);
    expect(v1).toMatchObject({ phienBan: 1, trangThai: 'NHAP', canCuDuyet: null, thanhPhan: [{ vatTuId: cement, khoiLuong: '350.0000', saiSoChoPhep: 200 }, { vatTuId: sand, khoiLuong: '0.7500', saiSoChoPhep: null }] });
    const draftUse = await call('post', station, `/tram-tron/${plant.id}/me-tron`, batchBody(body.ma), 400);
    expect(draftUse.message).toContain('chưa có phiên bản đã duyệt hiệu lực ngày 20/11/2026');
    await call('post', chief, `/cap-phoi/${v1.id}/duyet`, { soVanBan: 'x', ngayVanBan: '2026-01-01', benDuyet: 'x' }, 403);
    await call('post', station, `/cap-phoi/${v1.id}/duyet`, { soVanBan: 'VB-01' }, 400); // thiếu ngày, bên duyệt
    const approved = await approve(v1.id);
    expect(approved).toMatchObject({ trangThai: 'DA_DUYET', canCuDuyet: { soVanBan: 'VB-GL-01/2026', ngayVanBan: '2026-01-01', benDuyet: 'Tư vấn giám sát giả lập' } });
    const { ma: _ma, ...edit } = designBody({ tenSanPham: 'Đổi tên' });
    await call('put', station, `/cap-phoi/${v1.id}`, edit, 409);
    await call('post', station, `/cap-phoi/${v1.id}/duyet`, { soVanBan: 'VB-02', ngayVanBan: '2026-01-02', benDuyet: 'x' }, 409);

    const v2 = await call('post', station, `/cap-phoi/${v1.id}/phien-ban-moi`, { hieuLucTu: '2026-12-01' }, 201);
    expect(v2).toMatchObject({ ma: body.ma, phienBan: 2, trangThai: 'NHAP', hieuLucTu: '2026-12-01' });
    const v2edited = await call('put', station, `/cap-phoi/${v2.id}`, { ...edit, hieuLucTu: '2026-12-01', thanhPhan: [{ vatTuId: cement, khoiLuong: '360', saiSoChoPhep: 200 }, { vatTuId: sand, khoiLuong: '0,75' }] }, 200);
    expect(v2edited.thanhPhan[0].khoiLuong).toBe('360.0000');
    // Phiên bản 2 còn nháp: mẻ ngày 01/12 vẫn dùng phiên bản 1.
    const early = await call('post', station, `/tram-tron/${plant.id}/me-tron`, batchBody(body.ma, { thoiDiemTron: '2026-12-01T07:00:00+07:00' }), 201);
    expect(early.capPhoi).toMatchObject({ id: v1.id, phienBan: 1 });
    await approve(v2.id);
    const before = await call('post', station, `/tram-tron/${plant.id}/me-tron`, batchBody(body.ma, { thoiDiemTron: '2026-11-30T23:30:00+07:00' }), 201);
    const after = await call('post', station, `/tram-tron/${plant.id}/me-tron`, batchBody(body.ma, { thoiDiemTron: '2026-11-30T17:30:00Z' }), 201); // = 01/12 00:30 giờ Việt Nam
    expect(before.capPhoi).toMatchObject({ id: v1.id, phienBan: 1 });
    expect(after.capPhoi).toMatchObject({ id: v2.id, phienBan: 2 });
    expect(after.ngay).toBe('2026-12-01');
    expect(after.thanhPhan[0]).toMatchObject({ vatTuId: cement, dat: '720.0000', thucCan: '700.0000', lech: -278, vuot: true });
    // Phiên bản 2 hết hiệu lực: mẻ sau đó quay về phiên bản 1 (còn hiệu lực, đã duyệt).
    await call('post', station, `/cap-phoi/${v2.id}/het-hieu-luc`, {}, 201);
    const back = await call('post', station, `/tram-tron/${plant.id}/me-tron`, batchBody(body.ma, { thoiDiemTron: '2026-12-02T08:00:00+07:00' }), 201);
    expect(back.capPhoi.id).toBe(v1.id);
    // Mẻ trùng số cùng trạm cùng ngày bị từ chối.
    const dup = batchBody(body.ma);
    await call('post', station, `/tram-tron/${plant.id}/me-tron`, dup, 201);
    await call('post', station, `/tram-tron/${plant.id}/me-tron`, { ...dup, thoiDiemTron: '2026-11-20T15:00:00+07:00' }, 409);
    await call('post', station, `/tram-tron/${plant.id}/me-tron`, { ...dup, thoiDiemTron: '2026-11-21T08:00:00+07:00' }, 201);
  });

  it('M16 số 2: vượt sai số cho phép thì mẻ CAN_XU_LY; thành phần chưa có sai số không đánh giá; ghi cách xử lý thành DA_XU_LY', async () => {
    const plant = await newPlant();
    const body = designBody();
    const design = await call('post', station, `/tram-tron/${plant.id}/cap-phoi`, body, 201);
    await approve(design.id);
    // Xi măng đặt 700 kg (350 × 2), sai số ±2%: 714 chưa vượt; cát không có sai số: lệch nhiều vẫn không đánh giá.
    const ok = await call('post', station, `/tram-tron/${plant.id}/me-tron`, batchBody(body.ma, { thanhPhan: [{ vatTuId: cement, thucCan: '714' }, { vatTuId: sand, thucCan: '3' }] }), 201);
    expect(ok.trangThai).toBe('BINH_THUONG');
    expect(ok.thanhPhan).toEqual([
      expect.objectContaining({ vatTuId: cement, dat: '700.0000', thucCan: '714.0000', saiSoChoPhep: 200, lech: 200, vuot: false }),
      expect.objectContaining({ vatTuId: sand, dat: '1.5000', thucCan: '3.0000', saiSoChoPhep: null, lech: 10000, vuot: false }),
    ]);
    const off = await call('post', station, `/tram-tron/${plant.id}/me-tron`, batchBody(body.ma, { thanhPhan: [{ vatTuId: cement, thucCan: '714,5', soLo: 'LO-XM-GL-01' }, { vatTuId: sand, thucCan: '1,5' }, { vatTuId: admixture, thucCan: '4' }] }), 201);
    expect(off.trangThai).toBe('CAN_XU_LY');
    expect(off.thanhPhan.map((c: { vatTuId: string; vuot: boolean }) => [c.vatTuId, c.vuot])).toEqual([[cement, true], [sand, false], [admixture, false]]);
    expect(off.thanhPhan[0].soLo).toBe('LO-XM-GL-01');
    expect(off.thanhPhan[2]).toMatchObject({ dat: '0.0000', saiSoChoPhep: null, lech: null }); // vật tư ngoài cấp phối
    // Khối lượng đặt do máy trạm ghi sẵn được dùng thay số tính.
    const preset = await call('post', station, `/tram-tron/${plant.id}/me-tron`, batchBody(body.ma, { thanhPhan: [{ vatTuId: cement, thucCan: '714,5', dat: '714' }, { vatTuId: sand, thucCan: '1,5' }] }), 201);
    expect(preset).toMatchObject({ trangThai: 'BINH_THUONG' });
    const missing = await call('post', station, `/tram-tron/${plant.id}/me-tron`, batchBody(body.ma, { thanhPhan: [{ vatTuId: cement, thucCan: '700' }] }), 400);
    expect(missing.chiTiet[0]).toMatch(/^Thiếu khối lượng thực cân của vật tư CAT/);
    expect((await api(t.app, station).get(`/tram-tron/${plant.id}/me-tron?trangThai=CAN_XU_LY`).expect(200)).body.map((b: { id: string }) => b.id)).toEqual([off.id]);
    expect((await api(t.app, station).get('/tram-tron').expect(200)).body.find((p: { id: string }) => p.id === plant.id).soMeCanXuLy).toBe(1);

    await call('post', chief, `/me-tron/${off.id}/xu-ly`, { cachXuLy: 'x' }, 403);
    await call('post', station, `/me-tron/${ok.id}/xu-ly`, { cachXuLy: 'x' }, 409);
    const done = await call('post', station, `/me-tron/${off.id}/xu-ly`, { cachXuLy: 'Đã báo tư vấn giám sát giả lập, lấy mẫu kiểm tra thêm' }, 201);
    expect(done).toMatchObject({ trangThai: 'DA_XU_LY', xuLy: { cachXuLy: 'Đã báo tư vấn giám sát giả lập, lấy mẫu kiểm tra thêm', nguoiXuLyId: station.id } });
    await call('post', station, `/me-tron/${off.id}/xu-ly`, { cachXuLy: 'lần hai' }, 409);
  });

  it('M16 số 6: gom tiêu hao đúng tổng thực cân theo vật tư thành MỘT phiếu xuất NHÁP ở kho trạm, không tự ghi sổ, không gom lại', async () => {
    const plant = await newPlant();
    const body = designBody();
    const design = await call('post', station, `/tram-tron/${plant.id}/cap-phoi`, body, 201);
    await approve(design.id);
    await call('post', station, `/tram-tron/${plant.id}/me-tron`, batchBody(body.ma, { thoiDiemTron: '2026-11-25T07:00:00+07:00', thanhPhan: [{ vatTuId: cement, thucCan: '701,25' }, { vatTuId: sand, thucCan: '1,5' }] }), 201);
    await call('post', station, `/tram-tron/${plant.id}/me-tron`, batchBody(body.ma, { thoiDiemTron: '2026-11-25T09:00:00+07:00', khoiLuong: '1', thanhPhan: [{ vatTuId: cement, thucCan: '349,5' }, { vatTuId: sand, thucCan: '0,7525' }, { vatTuId: admixture, thucCan: '2' }] }), 201);
    await call('post', station, `/tram-tron/${plant.id}/me-tron`, batchBody(body.ma, { thoiDiemTron: '2026-11-26T07:00:00+07:00' }), 201); // ngày khác
    await call('post', chief, `/tram-tron/${plant.id}/gom-tieu-hao`, { ngay: '2026-11-25' }, 403);
    const result = await call('post', station, `/tram-tron/${plant.id}/gom-tieu-hao`, { ngay: '2026-11-25' }, 201);
    expect(result).toMatchObject({ trangThai: 'NHAP', ngay: '2026-11-25', soMe: 2 });
    expect(result.dong).toEqual([
      { vatTuId: cement, soLuong: '1050.7500' },
      { vatTuId: sand, soLuong: '2.2525' },
      { vatTuId: admixture, soLuong: '2.0000' },
    ]);
    const voucher = await t.prisma.stockVoucher.findUniqueOrThrow({ where: { id: result.phieuKhoId }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
    expect(voucher).toMatchObject({ kind: 'PHIEU_XUAT', status: 'NHAP', warehouseId: companyWarehouseId, projectId: null, issueTarget: 'TO_DOI', postedAt: null });
    expect(voucher.crewName).toContain(plant.ma);
    expect(voucher.lines.map((l) => [l.materialId, l.quantity.toFixed(4)])).toEqual([[cement, '1050.7500'], [sand, '2.2525'], [admixture, '2.0000']]);
    expect(await t.prisma.stockEntry.count({ where: { voucherId: voucher.id } })).toBe(0); // chưa ghi sổ kho
    expect(await t.prisma.mixBatch.count({ where: { plantId: plant.id, consumptionVoucherId: voucher.id } })).toBe(2);
    await call('post', station, `/tram-tron/${plant.id}/gom-tieu-hao`, { ngay: '2026-11-25' }, 409); // đã gom hết
    const next = await call('post', station, `/tram-tron/${plant.id}/gom-tieu-hao`, { ngay: '2026-11-26' }, 201);
    expect(next.soPhieu).not.toBe(result.soPhieu);
  });

  it('đơn giá chuyển nội bộ: kế toán trưởng đặt và xem; trưởng trạm, chỉ huy trưởng không xem, không đặt được', async () => {
    const plant = await newPlant();
    const body = designBody();
    await call('post', station, `/tram-tron/${plant.id}/cap-phoi`, body, 201);
    await call('post', station, `/tram-tron/${plant.id}/don-gia-chuyen-noi-bo`, { maCapPhoi: body.ma, tuNgay: '2026-01-01', donGia: '1250000' }, 403);
    await call('post', chiefAccountant, `/tram-tron/${plant.id}/don-gia-chuyen-noi-bo`, { maCapPhoi: 'KHONG-CO', tuNgay: '2026-01-01', donGia: '1250000' }, 400);
    await call('post', chiefAccountant, `/tram-tron/${plant.id}/don-gia-chuyen-noi-bo`, { maCapPhoi: body.ma, tuNgay: '2026-01-01', donGia: '1250000,5' }, 400);
    const price = await call('post', chiefAccountant, `/tram-tron/${plant.id}/don-gia-chuyen-noi-bo`, { maCapPhoi: body.ma, tuNgay: '2026-01-01', donGia: '1250000' }, 201);
    expect(price).toMatchObject({ maCapPhoi: body.ma, tuNgay: '2026-01-01', donGia: '1250000' });
    expect((await api(t.app, chiefAccountant).get(`/tram-tron/${plant.id}/don-gia-chuyen-noi-bo`).expect(200)).body).toHaveLength(1);
    await api(t.app, station).get(`/tram-tron/${plant.id}/don-gia-chuyen-noi-bo`).expect(403);
    await api(t.app, chief).get(`/tram-tron/${plant.id}/don-gia-chuyen-noi-bo`).expect(403);
    const detail = (await api(t.app, chief).get(`/tram-tron/${plant.id}`).expect(200)).body;
    expect(JSON.stringify(detail)).not.toContain('1250000');
  });
});
