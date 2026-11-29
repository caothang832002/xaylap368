// M16-2 (docs/51 mục M16.3, M16.4, M16.5, M16.7; MIX-02, EQP-04): vé giao duy nhất và phiếu cân chỉ gắn một lần (bài bắt buộc M16 số 3),
// nhận thiếu trên đối chiếu và nhắc vé chưa nhận quá 24 giờ (số 4), ghi sổ chi phí đúng tiền, vé thầu phụ thành khoản cấp hộ, kho trạm
// không vào chi phí dự án (số 5), che đơn giá chuyển nội bộ với chỉ huy trưởng (số 9), gợi ý "Lấy từ vé giao" cho nhật ký.
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { autoTicketNumber, batchRemaining, receiptStatus, reconcile, ticketAmount, unreceivedOverdue, weighNet } from '../../app/server/src/mixing/delivery-calc.js';
import { DEFAULT_COST_CONFIG, costConfigOf } from '../../app/server/src/cost/cost-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

describe('M16-2: hàm thuần của vé giao', () => {
  it('M16 số 4: nhận < xuất − loại là nhận thiếu; nhận + loại vượt xuất là lỗi', () => {
    expect(receiptStatus(80_000n, 80_000n, 0n)).toEqual({ status: 'DA_NHAN', shortage: 0n });
    expect(receiptStatus(80_000n, 70_000n, 10_000n)).toEqual({ status: 'DA_NHAN', shortage: 0n }); // loại 1 m3 có lý do: đủ
    expect(receiptStatus(80_000n, 75_000n, 0n)).toEqual({ status: 'NHAN_THIEU', shortage: 5_000n });
    expect(receiptStatus(80_000n, 75_000n, 10_000n)).toHaveProperty('error');
    expect(weighNet(325_000_000n, 125_000_000n)).toBe(200_000_000n);
    expect(weighNet(1n, 1n)).toBeNull();
    expect(batchRemaining(20_000n, 15_000n, 5_000n)).toBe(0n);
    expect(batchRemaining(20_000n, 15_000n, 5_001n)).toBe(-1n);
    expect(autoTicketNumber(12)).toBe('000012');
    const dep = new Date('2026-11-20T08:00:00+07:00');
    expect(unreceivedOverdue(dep, new Date('2026-11-21T08:00:00+07:00'), 24)).toBe(false);
    expect(unreceivedOverdue(dep, new Date('2026-11-21T08:00:01+07:00'), 24)).toBe(true);
  });

  it('M16 số 5: tiền vé = khối lượng nhận × đơn giá, làm tròn MỘT lần mỗi vé, nửa lên đến đồng; nguồn TRAM_TRON mặc định khoản mục VL', () => {
    expect(ticketAmount(73_333n, 1_250_001n)).toBe(9_166_632n); // 7,3333 × 1.250.001 = 9.166.632,33 → 9.166.632
    expect(ticketAmount(10_000n, 1_250_000n)).toBe(1_250_000n);
    expect(ticketAmount(5n, 1_000_000n)).toBe(500n); // 0,0005 × 1.000.000 = 500
    expect(ticketAmount(1n, 5_000n)).toBe(1n); // 0,0001 × 5.000 = 0,5 → nửa lên = 1
    expect(DEFAULT_COST_CONFIG.khoanMucTheoNguon.TRAM_TRON).toBe('VL');
    // Cấu hình lưu trước M16-2 (chưa có nguồn TRAM_TRON) vẫn đọc được, nguồn mới lấy mặc định.
    expect(costConfigOf({ khoanMucTheoNguon: { KHO_XUAT: 'VL', THAU_PHU: 'TP', HOA_DON_NCC: 'VL' } }).khoanMucTheoNguon.TRAM_TRON).toBe('VL');
  });

  it('M16 số 4: đối chiếu theo ngày, trạm, sản phẩm, dự án — sản xuất, xuất, nhận, loại, chênh; vé hủy không tính; dự án không được xem ẩn dòng', () => {
    const t = (projectId: string, status: 'DA_XUAT' | 'DA_NHAN' | 'NHAN_THIEU' | 'HUY', issued: bigint, received: bigint | null = null, rejected: bigint | null = null) => ({ day: '2026-11-20', plantId: 'p', designCode: 'C30', projectId, status, issued, received, rejected });
    const groups = reconcile(
      [{ day: '2026-11-20', plantId: 'p', designCode: 'C30', quantity: 300_000n }],
      [t('a', 'DA_NHAN', 80_000n, 70_000n, 10_000n), t('a', 'NHAN_THIEU', 80_000n, 75_000n, 0n), t('a', 'DA_XUAT', 60_000n), t('a', 'HUY', 80_000n), t('b', 'DA_NHAN', 70_000n, 70_000n, 0n)],
      (id) => id === 'a',
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ sanXuat: 300_000n, xuat: 290_000n, chenhTram: 10_000n });
    expect(groups[0].duAn).toEqual([{ projectId: 'a', soVe: 3, xuat: 220_000n, nhan: 145_000n, loai: 10_000n, chenh: 5_000n, veChuaNhan: 1, xuatChuaNhan: 60_000n, veNhanThieu: 1 }]);
  });
});

describe.skipIf(!hasDatabase)('M16-2: vé giao, phiếu cân, nhận ở công trường (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let station: TestUser; // trưởng trạm (toàn công ty)
  let chiefAccountant: TestUser;
  let chief: TestUser; // chỉ huy trưởng dự án
  let engineer: TestUser; // kỹ thuật hiện trường dự án (nhận vé, lập nhật ký)
  let outsider: TestUser; // chỉ huy trưởng dự án khác
  let director: TestUser; // giám đốc dự án (có DON_GIA_NOI_BO_XEM ở dự án)
  let warehouseId: string;
  let cement: string;
  let sand: string;
  let scaleId: string;
  let truckId: string;

  const call = async (method: 'post' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = method === 'post' ? await req.send(body ?? {}) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };

  /** Trạm + cấp phối đã duyệt + đơn giá chuyển nội bộ 1.250.000 đồng/m3 + một mẻ 8 m3. */
  const setup = async () => {
    const plant = await call('post', station, '/tram-tron', { ma: uniq('TRAM'), ten: 'Trạm trộn giả lập (vé)', loaiSanPham: 'BE_TONG_XI_MANG', khoId: warehouseId, canMayId: scaleId }, 201);
    const code = uniq('CP');
    const design = await call('post', station, `/tram-tron/${plant.id}/cap-phoi`, { ma: code, tenSanPham: 'Bê tông mác giả lập', donVi: 'M3', hieuLucTu: '2026-01-01', thanhPhan: [{ vatTuId: cement, khoiLuong: '350' }, { vatTuId: sand, khoiLuong: '0,75' }] }, 201);
    await call('post', station, `/cap-phoi/${design.id}/duyet`, { soVanBan: 'VB-GL-02/2026', ngayVanBan: '2026-01-01', benDuyet: 'Tư vấn giám sát giả lập' }, 201);
    await call('post', chiefAccountant, `/tram-tron/${plant.id}/don-gia-chuyen-noi-bo`, { maCapPhoi: code, tuNgay: '2026-01-01', donGia: '1250000' }, 201);
    await call('post', chiefAccountant, `/tram-tron/${plant.id}/don-gia-chuyen-noi-bo`, { maCapPhoi: code, tuNgay: '2026-11-21', donGia: '1300001' }, 201);
    const batch = await call('post', station, `/tram-tron/${plant.id}/me-tron`, { so: uniq('ME'), thoiDiemTron: '2026-11-20T07:30:00+07:00', maCapPhoi: code, khoiLuong: '24', thanhPhan: [{ vatTuId: cement, thucCan: '8400' }, { vatTuId: sand, thucCan: '18' }] }, 201);
    return { plant, code, batch };
  };
  const ticketBody = (batchId: string, extra: object = {}) => ({ duAnId: projectId, me: [{ meId: batchId, khoiLuong: '8' }], bienSoXe: '29C-000.01', tenTaiXe: 'Tài xế giả lập', gioDi: '2026-11-20T08:00:00+07:00', viTri: 'Trụ T3 (giả lập)', ...extra });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (vé giao)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (vé giao)');
    station = await createUser(t.prisma, [{ role: 'TRAM_TRUONG', projectId: null }]);
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    warehouseId = (await t.prisma.warehouse.create({ data: { projectId: null, code: uniq('KCTY'), name: 'Kho nguyên liệu trạm giả lập (vé)', kind: 'CONG_TY' } })).id;
    cement = (await t.prisma.material.create({ data: { code: uniq('XM'), name: 'Xi măng giả lập', unit: 'kg' } })).id;
    sand = (await t.prisma.material.create({ data: { code: uniq('CAT'), name: 'Cát vàng giả lập', unit: 'm3' } })).id;
    scaleId = (await t.prisma.machine.create({ data: { code: uniq('CAN'), name: 'Cân trạm giả lập', machineType: 'CAN', ownership: 'CUA_368', requiresInspection: true } })).id;
    truckId = (await t.prisma.machine.create({ data: { code: uniq('XE'), name: 'Xe bồn giả lập', machineType: 'XE_BON', ownership: 'CUA_368', plateNumber: '29C-000.02' } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M16 số 3 (MIX-02, EQP-04): gửi hai lần cùng số vé chỉ có một vé; một phiếu cân không gắn được cho hai vé', async () => {
    const { plant, batch } = await setup();
    const weigh = await call('post', station, '/phieu-can', { so: uniq('PC'), canMayId: scaleId, tramId: plant.id, xeMayId: truckId, tongVao: '32500', biRa: '12500', gioVao: '2026-11-20T07:55:00+07:00' }, 201);
    expect(weigh).toMatchObject({ khoiLuongHang: '20000.0000', ganVoi: null });
    expect(weigh.canhBao).toEqual([expect.stringContaining('PL-55 (chỉ cảnh báo)')]); // cân cần kiểm định mà chưa có: chỉ cảnh báo
    const again = await call('post', station, '/phieu-can', { so: weigh.so, canMayId: scaleId, xeMayId: truckId, tongVao: '32500', biRa: '12500', gioVao: '2026-11-20T07:55:00+07:00' }, 201);
    expect(again).toMatchObject({ id: weigh.id, daCo: true });
    await call('post', station, '/phieu-can', { so: weigh.so, canMayId: scaleId, xeMayId: truckId, tongVao: '30000', biRa: '12500', gioVao: '2026-11-20T07:55:00+07:00' }, 409);

    const so = uniq('VE');
    await call('post', chief, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { so }), 403);
    const first = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { so, phieuCanId: weigh.id, xeMayId: truckId }), 201);
    expect(first).toMatchObject({ so, trangThai: 'DA_XUAT', khoiLuongXuat: '8.0000', phieuCanId: weigh.id, ngayXuat: '2026-11-20' });
    const resent = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { so, phieuCanId: weigh.id, xeMayId: truckId }), 201);
    expect(resent).toMatchObject({ id: first.id, daCo: true });
    expect(await t.prisma.deliveryTicket.count({ where: { plantId: plant.id, number: so } })).toBe(1);
    await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { so, me: [{ meId: batch.id, khoiLuong: '7' }] }), 409); // cùng số, khác nội dung
    // Phiếu cân đã gắn vé trên: vé thứ hai (số khác) không gắn được.
    const second = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { so: uniq('VE'), phieuCanId: weigh.id }), 400);
    expect(second.chiTiet).toEqual([expect.stringContaining('một phiếu cân chỉ gắn một vé hoặc một chuyến')]);
    expect((await t.prisma.weighTicket.findUniqueOrThrow({ where: { id: weigh.id } })).usedById).toBe(first.id);
    // Số tự tăng khi không ghi số; không lấy quá khối lượng mẻ (24 m3: đã lấy 8).
    const auto1 = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id), 201);
    expect(auto1.so).toBe('000001');
    const over = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '8,5' }] }), 400);
    expect(over.chiTiet[0]).toContain('chỉ còn 8.0000');
    // Hủy vé thì phiếu cân được trả lại, gắn được vé khác.
    await call('post', station, `/ve-giao/${first.id}/huy`, { lyDo: 'Xe hỏng giữa đường (giả lập)' }, 201);
    expect((await t.prisma.weighTicket.findUniqueOrThrow({ where: { id: weigh.id } })).usedById).toBeNull();
    const reuse = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { so: uniq('VE'), phieuCanId: weigh.id }), 201);
    expect(reuse.phieuCanId).toBe(weigh.id);
  });

  it('M16 số 4: nhận thiếu hiện trên đối chiếu đúng số chênh; vé chưa nhận quá 24 giờ vào nhắc của người nhận ở dự án', async () => {
    const { plant, code, batch } = await setup();
    const a = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id), 201);
    const b = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id), 201);
    const c = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id), 201);
    await call('post', outsider, `/ve-giao/${a.id}/nhan`, { khoiLuongNhan: '8' }, 403);
    await call('post', engineer, `/ve-giao/${a.id}/nhan`, { khoiLuongNhan: '7', khoiLuongLoai: '1' }, 400); // loại mà không có lý do
    await call('post', engineer, `/ve-giao/${a.id}/nhan`, { khoiLuongNhan: '7,5', khoiLuongLoai: '1', lyDoLoai: 'HONG' }, 400); // vượt xuất
    const short = await call('post', engineer, `/ve-giao/${a.id}/nhan`, { khoiLuongNhan: '7,25', gioDen: '2026-11-20T08:40:00+07:00' }, 201);
    expect(short).toMatchObject({ trangThai: 'NHAN_THIEU', khoiLuongNhan: '7.2500', khoiLuongLoai: '0.0000', chenh: '0.7500', ngayNhan: '2026-11-20' });
    const again = await call('post', engineer, `/ve-giao/${a.id}/nhan`, { khoiLuongNhan: '7,25' }, 201); // gửi lại cùng số liệu
    expect(again.id).toBe(a.id);
    await call('post', engineer, `/ve-giao/${a.id}/nhan`, { khoiLuongNhan: '8' }, 409);
    const full = await call('post', engineer, `/ve-giao/${b.id}/nhan`, { khoiLuongNhan: '7', khoiLuongLoai: '1', lyDoLoai: 'QUA_GIO', gioDen: '2026-11-20T10:00:00+07:00' }, 201);
    expect(full).toMatchObject({ trangThai: 'DA_NHAN', lyDoLoaiTen: 'Quá giờ', chenh: '0.0000' });

    const recon = await call('get', chief, `/tram-tron-doi-chieu?tuNgay=2026-11-20&denNgay=2026-11-20&tramId=${plant.id}`, undefined, 200);
    expect(recon).toEqual([
      {
        ngay: '2026-11-20', tramId: plant.id, maCapPhoi: code, sanXuat: '24.0000', xuat: '24.0000', chenhTram: '0.0000',
        duAn: [{ duAnId: projectId, soVe: 3, xuat: '24.0000', nhan: '14.2500', loai: '1.0000', chenh: '0.7500', veChuaNhan: 1, xuatChuaNhan: '8.0000', veNhanThieu: 1 }],
      },
    ]);
    // Chỉ huy trưởng dự án khác: thấy sản xuất của trạm nhưng không thấy dòng của dự án này, không xem được vé.
    const foreign = await call('get', outsider, `/tram-tron-doi-chieu?tuNgay=2026-11-20&denNgay=2026-11-20&tramId=${plant.id}`, undefined, 200);
    expect(foreign[0].duAn).toEqual([]);
    await call('get', outsider, `/ve-giao/${a.id}`, undefined, 404);
    expect((await call('get', outsider, `/ve-giao?tramId=${plant.id}`, undefined, 200))).toEqual([]);

    // Vé c (đi 20/11 08:00) chưa nhận: ngày 20/11 chưa nhắc; ngày 21/11 (hết ngày, quá 24 giờ) nhắc kỹ thuật hiện trường của dự án.
    const remindedIds = async (user: TestUser, ngay: string) => ((await call('get', user, `/nhac-han?ngay=${ngay}&loai=TRAM_TRON`, undefined, 200)).muc as { id: string; duAnId: string }[]);
    expect((await remindedIds(engineer, '2026-11-20')).map((m) => m.id)).not.toContain(c.id);
    const next = await remindedIds(engineer, '2026-11-21');
    expect(next.find((m) => m.id === c.id)).toMatchObject({ duAnId: projectId });
    expect(next.map((m) => m.id)).not.toContain(a.id); // đã nhận thì không nhắc
    expect((await remindedIds(outsider, '2026-11-21')).map((m) => m.id)).not.toContain(c.id);
  });

  it('M16 số 5 và số 9: vé đã nhận ghi sổ chi phí dự án đúng tiền; vé thầu phụ sinh khoản cấp hộ, không ghi chi phí; kho trạm không vào chi phí; chỉ huy trưởng không thấy đơn giá, tiền', async () => {
    const { plant, batch } = await setup();
    // Vé thường, nhận 7,3333 m3 ngày 21/11 (đơn giá hiệu lực từ 21/11: 1.300.001) → 9.533.297,33 → 9.533.297 đồng (làm tròn một lần).
    const own = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { gioDi: '2026-11-20T23:30:00+07:00' }), 201);
    await call('post', engineer, `/ve-giao/${own.id}/nhan`, { khoiLuongNhan: '7,3333', gioDen: '2026-11-21T00:15:00+07:00' }, 201);
    const entries = await t.prisma.costEntry.findMany({ where: { projectId, source: 'TRAM_TRON', sourceId: `${own.id}/VE` } });
    expect(entries).toHaveLength(1);
    const vl = await t.prisma.costCode.findUniqueOrThrow({ where: { code: 'VL' } });
    expect(entries[0]).toMatchObject({ amount: 9_533_297n, costCodeId: vl.id, reference: `Vé ${own.so}` });
    expect(entries[0].entryDate.toISOString().slice(0, 10)).toBe('2026-11-21');

    // Che (M16 số 9): chỉ huy trưởng thấy vé, khối lượng; đơn giá, tiền là null. Giám đốc dự án (có DON_GIA_NOI_BO_XEM) thấy.
    const seenByChief = await call('get', chief, `/ve-giao/${own.id}`, undefined, 200);
    expect(seenByChief).toMatchObject({ khoiLuongNhan: '7.3333', donGiaChuyenNoiBo: null, thanhTien: null, thieuDonGia: null });
    const seenByDirector = await call('get', director, `/ve-giao/${own.id}`, undefined, 200);
    expect(seenByDirector).toMatchObject({ donGiaChuyenNoiBo: '1300001', thanhTien: '9533297', thieuDonGia: false });
    expect(JSON.stringify(await call('get', chief, `/ve-giao?tramId=${plant.id}`, undefined, 200))).not.toContain('1300001');

    // Vé giao cho thầu phụ: không ghi chi phí dự án; sinh khoản cấp hộ ở kỳ thầu phụ còn nháp (8 m3 × 1.250.000 = 10.000.000).
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập, M16-2)', ['THANH_VIEN_LIEN_DANH'], true);
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập (M16-2)', ['THAU_PHU']);
    const contract = await t.prisma.contract.create({ data: { projectId, direction: 'GIAO_THAU', number: uniq('HĐTP-VE'), signedDate: new Date('2026-08-01T00:00:00Z'), partyAId: self.id, partyBId: subPartner.id, value: 500_000_000n } });
    const period = await t.prisma.paymentPeriod.create({ data: { projectId, contractId: contract.id, periodNo: 1, fromDate: new Date('2026-11-01T00:00:00Z'), toDate: new Date('2026-11-30T00:00:00Z') } });
    await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { hopDongGiaoThauId: contract.id, duAnId: otherProjectId }), 400); // hợp đồng khác dự án
    const sub = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { hopDongGiaoThauId: contract.id }), 201);
    await call('post', engineer, `/ve-giao/${sub.id}/nhan`, { khoiLuongNhan: '8', gioDen: '2026-11-20T09:00:00+07:00' }, 201);
    expect(await t.prisma.costEntry.count({ where: { source: 'TRAM_TRON', sourceId: { startsWith: sub.id } } })).toBe(0);
    const deductions = await t.prisma.paymentDeduction.findMany({ where: { periodId: period.id } });
    expect(deductions).toHaveLength(1);
    expect(deductions[0]).toMatchObject({ category: 'VAT_TU_CAP_HO', amount: 10_000_000n, deliveryTicketId: sub.id, stockVoucherId: null });
    expect(deductions[0].description).toContain(`vé giao ${sub.so}`);

    // Gom tiêu hao nguyên liệu của trạm ra phiếu xuất ở KHO CÔNG TY (không thuộc dự án) → không có bút toán chi phí dự án nào.
    const consume = await call('post', station, `/tram-tron/${plant.id}/gom-tieu-hao`, { ngay: '2026-11-20' }, 201);
    const voucher = await t.prisma.stockVoucher.findUniqueOrThrow({ where: { id: consume.phieuKhoId } });
    expect(voucher.projectId).toBeNull();
    expect(await t.prisma.costEntry.count({ where: { sourceId: { startsWith: voucher.id } } })).toBe(0);
    // Trong hai vé của trạm này, sổ chi phí của dự án chỉ có bút toán của vé thường.
    const ofThisPlant = await t.prisma.costEntry.aggregate({ where: { projectId, source: 'TRAM_TRON', OR: [own.id, sub.id].map((id) => ({ sourceId: { startsWith: id } })) }, _sum: { amount: true } });
    expect(ofThisPlant._sum.amount).toBe(9_533_297n);
  });

  it('nhật ký: "Lấy từ vé giao" gợi ý vật tư từ vé đã nhận cùng ngày của dự án; người không lập nhật ký không gọi được', async () => {
    const { plant, code, batch } = await setup();
    const one = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id), 201);
    const two = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id), 201);
    await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id), 201); // chưa nhận: không gợi ý
    await call('post', engineer, `/ve-giao/${one.id}/nhan`, { khoiLuongNhan: '8', gioDen: '2026-11-25T09:00:00+07:00' }, 201);
    await call('post', engineer, `/ve-giao/${two.id}/nhan`, { khoiLuongNhan: '6,5', khoiLuongLoai: '1,5', lyDoLoai: 'TRA_VE', gioDen: '2026-11-25T10:00:00+07:00' }, 201);
    const suggestion = await call('get', engineer, `/du-an/${projectId}/nhat-ky/tu-ve-giao?ngay=2026-11-25`, undefined, 200);
    expect(suggestion).toEqual({ soVe: 2, vatTu: [{ ten: `Bê tông mác giả lập (${code})`, soLuong: '14.5000', donVi: 'm3', lo: `Vé ${one.so}, ${two.so}` }] });
    expect(JSON.stringify(suggestion)).not.toContain('1250000');
    expect((await call('get', engineer, `/du-an/${projectId}/nhat-ky/tu-ve-giao?ngay=2026-11-26`, undefined, 200)).soVe).toBe(0);
    await call('get', station, `/du-an/${projectId}/nhat-ky/tu-ve-giao?ngay=2026-11-25`, undefined, 403);
  });
});
