// M16-3 (docs/51 mục M16.3, M16.4, M16.5, M16.7; EQP-04): chấm chuyến xe — chuyến theo thùng xe thiếu hệ số đầy thì không lưu, theo
// phiếu cân lấy đúng khối lượng phiếu, một phiếu cân không gắn hai chuyến (bài bắt buộc M16 số 7, số 3 phần chuyến); bảng kê tháng xe
// thuê khác số tiền hóa đơn thì duyệt trả phải có giải trình, khớp thì duyệt bình thường (số 8); tuyến có hiệu lực từ ngày; đối chiếu
// nhiên liệu theo km và nhắc khi lệch quá ngưỡng. Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bodyQuantity, explanationRequired, haulStatement, routeAt, totalKm } from '../../app/server/src/mixing/haul-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

describe('M16-3: hàm thuần chuyến xe', () => {
  it('tuyến hiệu lực tại ngày chuyến: mới nhất có ngày hiệu lực ≤ ngày; cùng ngày thì dòng ghi sau thắng', () => {
    const d = (s: string) => new Date(`${s}T00:00:00Z`);
    const rows = [
      { id: 'a', effectiveFrom: d('2026-01-01'), createdAt: d('2026-01-01') },
      { id: 'b', effectiveFrom: d('2026-11-15'), createdAt: d('2026-11-01') },
      { id: 'c', effectiveFrom: d('2026-11-15'), createdAt: d('2026-11-02') },
    ];
    expect(routeAt(rows, d('2026-11-14'))?.id).toBe('a');
    expect(routeAt(rows, d('2026-11-15'))?.id).toBe('c');
    expect(routeAt(rows, d('2025-12-31'))).toBeNull();
  });

  it('M16 số 7: khối lượng theo thùng xe = dung tích × hệ số đầy, làm tròn một lần đến 4 chữ số lẻ', () => {
    expect(bodyQuantity(120_000n, 8_500n)).toBe(102_000n); // 12 m3 × 0,85 = 10,2 m3
    expect(bodyQuantity(123_457n, 3_333n)).toBe(41_148n); // 12,3457 × 0,3333 = 4,11482… → 4,1148
  });

  it('tổng km: cự ly × 2 khi tuyến có chiều về; chuyến chưa có cự ly đếm riêng', () => {
    expect(totalKm([{ distanceKm: 125_000n, roundTrip: true }, { distanceKm: 150_000n, roundTrip: false }, { distanceKm: null, roundTrip: true }])).toEqual({ km: 400_000n, thieuCuLy: 1 });
  });

  it('M16 số 8: bảng kê theo chuyến, m3, tấn, tấn × km (làm tròn một lần); khác bảng kê hoặc chưa có giá thì phải giải trình', () => {
    const trips = [
      { quantity: 220_000n, unit: 'TAN' as const, distanceKm: 125_000n },
      { quantity: 102_000n, unit: 'M3' as const, distanceKm: 150_000n },
      { quantity: 33_333n, unit: 'TAN' as const, distanceKm: null },
    ];
    expect(haulStatement('CHUYEN', 450_000n, trips)).toMatchObject({ soChuyen: 3, soLuong: 30_000n, giaTri: 1_350_000n, soChuyenKhongTinh: 0 });
    expect(haulStatement('TAN', 100_001n, trips)).toMatchObject({ soLuong: 253_333n, giaTri: 2_533_355n, soChuyenKhongTinh: 1 }); // 25,3333 tấn × 100.001 = 2.533.355,33… → làm tròn một lần
    expect(haulStatement('M3', 90_000n, trips)).toMatchObject({ soLuong: 102_000n, giaTri: 918_000n, soChuyenKhongTinh: 2 });
    // 22 tấn × 12,5 km = 275 tấn.km × 5.001 đồng = 1.375.275 đồng; chuyến m3 và chuyến thiếu cự ly không tính.
    expect(haulStatement('TAN_KM', 5_001n, trips)).toMatchObject({ soLuong: 2_750_000n, giaTri: 1_375_275n, soChuyenKhongTinh: 2 });
    expect(haulStatement('TAN_KM', null, trips).giaTri).toBeNull();
    expect(explanationRequired(1_375_275n, 1_375_275n)).toBe(false);
    expect(explanationRequired(1_375_276n, 1_375_275n)).toBe(true);
    expect(explanationRequired(1n, null)).toBe(true);
  });
});

describe.skipIf(!hasDatabase)('M16-3: chuyến xe qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let equipmentDept: TestUser; // phòng thiết bị (toàn công ty): địa điểm, tuyến, xác nhận chuyến, hợp đồng thuê
  let foreman: TestUser; // đội trưởng dự án: ghi chuyến
  let chief: TestUser; // chỉ huy trưởng dự án: xác nhận chuyến
  let chiefForeman: TestUser; // vừa ghi vừa có quyền xác nhận: không tự xác nhận chuyến mình ghi
  let accountant: TestUser;
  let chiefAccountant: TestUser;
  let supply: TestUser;
  let keeper: TestUser;
  let director: TestUser;
  let supplierId: string;
  let truck: { id: string };
  let scale: string;
  let quarry: { id: string };
  let site: { id: string };

  const call = async (method: 'post' | 'patch' | 'put' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = method === 'get' ? await req : await req.send(body ?? {});
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const tripBody = (extra: object) => ({ xeMayId: truck.id, tenTaiXe: 'Tài xế giả lập', ngay: '2026-11-10', diemNhanId: quarry.id, diemDoId: site.id, ...extra });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (chuyến xe)');
    equipmentDept = await createUser(t.prisma, [{ role: 'PHONG_THIET_BI', projectId: null }]);
    foreman = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    chiefForeman = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }, { role: 'DOI_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    supplierId = (await createPartner(t.prisma, 'Đơn vị cho thuê xe giả lập', ['NHA_CUNG_CAP'])).id;
    // Xe tự đổ thuê: đo theo km, định mức 40 lít/100 km, dung tích thùng 12 m3 (hồ sơ máy).
    truck = await call('post', equipmentDept, '/may', { ma: uniq('XTD'), ten: 'Xe tự đổ thuê giả lập', loaiMay: 'Ô tô tự đổ', soHuu: 'THUE', cachDo: 'KM', dinhMucNhienLieu: '40' }, 201);
    await call('patch', equipmentDept, `/may/${truck.id}`, { dungTichThung: '0' }, 400);
    expect(await call('patch', equipmentDept, `/may/${truck.id}`, { dungTichThung: '12' }, 200)).toMatchObject({ dungTichThung: '12.0000' });
    scale = (await t.prisma.machine.create({ data: { code: uniq('CAN'), name: 'Cân mỏ giả lập', machineType: 'Cân', ownership: 'CUA_368' } })).id;
    // Địa điểm và tuyến: cự ly 12,5 km từ 01/01; đổi thành 15 km từ 15/11 (chỉ thêm dòng mới).
    await call('post', foreman, '/dia-diem-van-chuyen', { ma: uniq('MO'), ten: 'Mỏ đá giả lập', loai: 'MO' }, 403);
    await call('post', equipmentDept, '/dia-diem-van-chuyen', { ma: uniq('CT'), ten: 'Công trường thiếu dự án', loai: 'CONG_TRUONG' }, 400);
    quarry = await call('post', equipmentDept, '/dia-diem-van-chuyen', { ma: uniq('MO'), ten: 'Mỏ đá giả lập', loai: 'MO' }, 201);
    site = await call('post', equipmentDept, '/dia-diem-van-chuyen', { ma: uniq('CT'), ten: 'Công trường giả lập', loai: 'CONG_TRUONG', duAnId: projectId, lyTrinh: 'Km2+300' }, 201);
    await call('post', chief, '/tuyen-van-chuyen', { diemDiId: quarry.id, diemDenId: site.id, cuLyKm: '12,5', hieuLucTu: '2026-01-01' }, 201);
    await call('post', equipmentDept, '/tuyen-van-chuyen', { diemDiId: quarry.id, diemDenId: site.id, cuLyKm: '15', hieuLucTu: '2026-11-15' }, 201);
    await call('post', foreman, '/tuyen-van-chuyen', { diemDiId: quarry.id, diemDenId: site.id, cuLyKm: '1', hieuLucTu: '2026-11-16' }, 403);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M16 số 7 (EQP-04): thùng xe thiếu hệ số đầy thì không lưu; phiếu cân lấy đúng khối lượng phiếu; một phiếu cân không gắn hai chuyến; người ghi không tự xác nhận', async () => {
    const weigh = await call('post', foreman, '/phieu-can', { so: uniq('PC'), canMayId: scale, xeMayId: truck.id, canVao: '32,5', canRa: '10,5' }, 201);
    const byWeigh = await call('post', foreman, '/chuyen-xe', tripBody({ cachTinh: 'PHIEU_CAN', phieuCanId: weigh.id }), 201);
    expect(byWeigh).toMatchObject({ cachTinh: 'PHIEU_CAN', khoiLuong: '22.0000', donVi: 'TAN', cuLyKm: '12.5000', coChieuVe: true, duAnId: projectId, trangThai: 'NHAP', phieuCanId: weigh.id, daCo: false });
    expect((await t.prisma.weighTicket.findUniqueOrThrow({ where: { id: weigh.id } })).usedByKind).toBe('CHUYEN_XE');
    const reuse = await call('post', foreman, '/chuyen-xe', tripBody({ cachTinh: 'PHIEU_CAN', phieuCanId: weigh.id }), 400);
    expect(reuse.chiTiet).toContain('Phiếu cân này đã gắn với một vé giao hoặc chuyến xe khác.');
    await call('post', foreman, '/chuyen-xe', tripBody({ cachTinh: 'PHIEU_CAN' }), 400); // thiếu phiếu cân

    // Thùng xe: không có hệ số đầy (cấu hình mặc định trống) → không lưu; có hệ số → 12 × 0,85 = 10,2 m3, cự ly mới 15 km từ 15/11.
    const missing = await call('post', foreman, '/chuyen-xe', tripBody({ cachTinh: 'THUNG_XE', ngay: '2026-11-20' }), 400);
    expect(missing.chiTiet).toContain('Chuyến tính theo thùng xe phải nhập hệ số đầy.');
    const key = `dt-${uniq('k')}`;
    const byBody = await call('post', foreman, '/chuyen-xe', tripBody({ cachTinh: 'THUNG_XE', ngay: '2026-11-20', heSoDay: '0,85', maYeuCau: key }), 201);
    expect(byBody).toMatchObject({ khoiLuong: '10.2000', donVi: 'M3', dungTichThung: '12.0000', heSoDay: '0.8500', cuLyKm: '15.0000' });
    const again = await call('post', foreman, '/chuyen-xe', tripBody({ cachTinh: 'THUNG_XE', ngay: '2026-11-20', heSoDay: '0,85', maYeuCau: key }), 201);
    expect(again).toMatchObject({ id: byBody.id, daCo: true });
    expect(await t.prisma.haulTrip.count({ where: { vehicleMachineId: truck.id } })).toBe(2);

    // Xác nhận: người ghi không tự xác nhận; đội trưởng không có quyền xác nhận; chỉ huy trưởng, phòng thiết bị xác nhận được.
    const own = await call('post', chiefForeman, '/chuyen-xe', tripBody({ cachTinh: 'THUNG_XE', ngay: '2026-11-21', heSoDay: '1' }), 201);
    expect((await call('post', chiefForeman, `/chuyen-xe/${own.id}/xac-nhan`, {}, 403)).message).toContain('không tự xác nhận');
    await call('post', chiefForeman, `/chuyen-xe/${own.id}/huy`, { lyDo: 'Ghi thử (giả lập)' }, 201);
    await call('post', foreman, `/chuyen-xe/${byWeigh.id}/xac-nhan`, {}, 403);
    expect(await call('post', chief, `/chuyen-xe/${byWeigh.id}/xac-nhan`, {}, 201)).toMatchObject({ trangThai: 'DA_XAC_NHAN', nguoiXacNhanId: chief.id });
    await call('post', equipmentDept, `/chuyen-xe/${byBody.id}/xac-nhan`, {}, 201);
    await call('post', equipmentDept, `/chuyen-xe/${byBody.id}/xac-nhan`, {}, 409);
    const list = await call('get', chief, `/chuyen-xe?xeMayId=${truck.id}&trangThai=DA_XAC_NHAN`, undefined, 200);
    expect(list.map((x: { id: string }) => x.id).sort()).toEqual([byWeigh.id, byBody.id].sort());

    // Đối chiếu nhiên liệu: km = 12,5 × 2 + 15 × 2 = 55; 22 lít → 40 lít/100 km = định mức; đổ thêm 10 lít → 58,18 lít/100 km quá ngưỡng 15%.
    await t.prisma.fuelLog.create({ data: { projectId, machineId: truck.id, date: new Date('2026-11-10T00:00:00Z'), quantity: '22', source: 'NGOAI' } });
    const ok = await call('get', chief, `/chuyen-xe-doi-chieu-nhien-lieu?xeMayId=${truck.id}&tuNgay=2026-11-01&denNgay=2026-11-30`, undefined, 200);
    expect(ok).toMatchObject({ soChuyen: 2, tongKm: '55.0000', tongLit: '22.0000', thucTe: '40.0000', dinhMuc: '40.0000', batThuong: false });
    expect((await call('get', chief, '/nhac-han?ngay=2026-11-28&loai=MAY_THI_CONG', undefined, 200)).muc.map((m: { id: string }) => m.id)).not.toContain(truck.id);
    await t.prisma.fuelLog.create({ data: { projectId, machineId: truck.id, date: new Date('2026-11-20T00:00:00Z'), quantity: '10', source: 'NGOAI' } });
    const high = await call('get', chief, `/chuyen-xe-doi-chieu-nhien-lieu?xeMayId=${truck.id}&tuNgay=2026-11-01&denNgay=2026-11-30`, undefined, 200);
    expect(high).toMatchObject({ tongLit: '32.0000', thucTe: '58.1818', batThuong: true });
    const board = await call('get', chief, '/nhac-han?ngay=2026-11-28&loai=MAY_THI_CONG', undefined, 200);
    expect(board.muc.find((m: { id: string }) => m.id === truck.id)).toMatchObject({ loai: 'MAY_THI_CONG', duAnId: projectId });
    expect(board.muc.find((m: { id: string }) => m.id === truck.id).moTa).toContain('theo chuyến xe');
  });

  it('M16 số 8 (EQP-04): bảng kê tháng xe thuê theo tấn × km; hóa đơn khác bảng kê thì duyệt trả phải có giải trình, khớp thì duyệt bình thường', async () => {
    // Xe thuê theo tấn × km, đơn giá 5.001 đồng; chuyến xác nhận trong tháng 11: 22 tấn × 12,5 km = 275 tấn.km (chuyến m3 không tính).
    await call('post', equipmentDept, '/thue-may', { mayId: truck.id, duAnId: projectId, nhaCungCapId: supplierId, ngayNhan: '2026-11-01', ngayTraDuKien: '2026-12-31', donViTinh: 'TAN_KM', toiThieu: { soLuong: '1', theo: 'THANG' } }, 400);
    const rental = await call('post', equipmentDept, '/thue-may', { mayId: truck.id, duAnId: projectId, nhaCungCapId: supplierId, ngayNhan: '2026-11-01', ngayTraDuKien: '2026-12-31', donViTinh: 'TAN_KM' }, 201);
    expect(rental.namKhong).toMatchObject({ soNgay: 0, canhBao: false });
    await call('patch', accountant, `/thue-may/${rental.id}`, { donGia: '5001' }, 200);
    const statement = await call('get', accountant, `/thue-may/${rental.id}/bang-ke?thang=2026-11`, undefined, 200);
    expect(statement).toMatchObject({ thang: '2026-11', soChuyen: 2, soLuongTinhTien: '275.0000', giaTri: '1375275', hoaDon: [] });
    expect(statement.dienGiai.some((x: string) => x.includes('1 chuyến không tính được'))).toBe(true);
    expect((await call('get', chief, `/thue-may/${rental.id}/bang-ke?thang=2026-11`, undefined, 200)).giaTri).toBeNull();

    // Đơn mua dịch vụ thuê xe → nhập (biên bản nghiệm thu khối lượng vận chuyển) → hóa đơn.
    const material = (await call('post', supply, '/vat-tu', { ma: uniq('TXE'), ten: 'Thuê xe vận chuyển (tấn.km) giả lập', donVi: 'tấn.km' }, 201)).id;
    const warehouseId = (await call('post', supply, '/kho', { ma: uniq('KCT'), ten: 'Kho công trình giả lập (chuyến xe)', loai: 'CONG_TRINH', projectId }, 201)).id;
    const requisition = await call('post', chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-11-01', dong: [{ vatTuId: material, soLuong: '2000' }] }, 201);
    await call('post', chief, `/de-xuat-vat-tu/${requisition.id}/gui`, {}, 201);
    await call('post', director, `/de-xuat-vat-tu/${requisition.id}/duyet`, {}, 201);
    const order = await call('post', supply, `/du-an/${projectId}/don-mua`, { ngay: '2026-11-01', nhaCungCapId: supplierId, dong: [{ dongDeXuatId: requisition.dong[0].id, soLuong: '2000', donGia: '5001' }] }, 201);
    await call('post', supply, `/don-mua/${order.id}/trinh`, {}, 201);
    const po = await call('post', director, `/don-mua/${order.id}/duyet`, {}, 201);
    const voucher = await call('post', keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_NHAP', ngay: '2026-11-30', donMuaId: po.id, soChungTu: 'BB khối lượng vận chuyển giả lập', dong: [{ dongDonMuaId: po.dong[0].id, soLuong: '1000' }] }, 201);
    await call('post', keeper, `/phieu-kho/${voucher.id}/ghi-so`, {}, 201);
    const invoice = (soLuong: string) => ({ donMuaId: po.id, so: uniq('HD'), kyHieu: 'GL/26X', ngay: '2026-11-30', dong: [{ dongDonMuaId: po.dong[0].id, soLuong, donGia: '5001' }], thueMayId: rental.id, kyThueTu: '2026-11-01', kyThueDen: '2026-11-30' });

    // Khớp bảng kê: duyệt bình thường, không cần giải trình.
    const matched = await call('post', accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, invoice('275'), 201);
    expect(matched.doiChieuThueMay).toMatchObject({ donViTinh: 'TAN_KM', soLuongTinhTien: '275.0000', giaTriTheoChamCong: '1375275', lech: false, canGiaiTrinh: false });
    expect(await call('post', chiefAccountant, `/hoa-don-nha-cung-cap/${matched.id}/duyet-tra`, {}, 201)).toMatchObject({ trangThai: 'DA_DUYET' });

    // Lệch bảng kê (300 tấn.km): không giải trình thì không duyệt; có giải trình thì duyệt và lưu giải trình.
    const over = await call('post', accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, invoice('300'), 201);
    expect(over.doiChieuThueMay).toMatchObject({ lech: true, canGiaiTrinh: true });
    expect(over.canhBao).toContain('Số tiền hóa đơn trước thuế cao hơn giá trị bảng kê chuyến xe 125.025 đồng. Duyệt trả phải ghi giải trình.');
    const refused = await call('post', chiefAccountant, `/hoa-don-nha-cung-cap/${over.id}/duyet-tra`, {}, 400);
    expect(refused.message).toContain('phải ghi giải trình');
    const approved = await call('post', chiefAccountant, `/hoa-don-nha-cung-cap/${over.id}/duyet-tra`, { giaiTrinh: 'Nhà cung cấp tính thêm 25 tấn.km quay đầu (giả lập)' }, 201);
    expect(approved).toMatchObject({ trangThai: 'DA_DUYET', doiChieuThueMay: { giaiTrinh: 'Nhà cung cấp tính thêm 25 tấn.km quay đầu (giả lập)' } });

    const month = await call('get', accountant, `/thue-may/${rental.id}/bang-ke?thang=2026-11`, undefined, 200);
    expect(month.hoaDon.map((h: { hoaDonId: string; chenh: string; giaiTrinh: string | null }) => [h.hoaDonId, h.chenh, h.giaiTrinh])).toEqual([
      [matched.id, '0', null],
      [over.id, '125025', 'Nhà cung cấp tính thêm 25 tấn.km quay đầu (giả lập)'],
    ]);
    await call('get', accountant, `/thue-may/${rental.id}/bang-ke?thang=2026-13`, undefined, 400);
  });
});
