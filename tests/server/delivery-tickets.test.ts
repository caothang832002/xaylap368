// M16-2 (docs/51 mục M16.3, M16.4, M16.5, M16.7; MIX-02, EQP-04): vé giao duy nhất, phiếu cân chỉ gắn một lần (bài bắt buộc M16 số 3),
// nhận thiếu trên đối chiếu và nhắc vé chưa nhận quá 24 giờ (số 4), ghi sổ chi phí TRAM_TRON làm tròn một lần mỗi vé, vé giao thầu phụ
// thành khoản cấp hộ không ghi chi phí, nguyên liệu kho trạm không vào chi phí dự án (số 5), che đơn giá chuyển nội bộ (số 9),
// "Lấy từ vé giao" ở nhật ký. Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { batchRemaining, diaryMaterialsFromTickets, isOverdueUnreceived, netWeight, receiveOutcome, reconcile, ticketAmount } from '../../app/server/src/mixing/delivery-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner } from './helpers/fixtures.js';

describe('M16-2: hàm thuần vé giao', () => {
  it('phiếu cân: hàng = tổng − bì; bì lớn hơn tổng là sai', () => {
    expect(netWeight(325_000_000n, 105_000_000n)).toBe(220_000_000n);
    expect(netWeight(1n, 2n)).toBeNull();
  });

  it('M16 số 4: nhận < xuất − loại là NHAN_THIEU, bằng là DA_NHAN; nhận + loại không vượt xuất', () => {
    expect(receiveOutcome(60_000n, 60_000n, 0n)).toEqual({ status: 'DA_NHAN', shortfall: 0n });
    expect(receiveOutcome(60_000n, 50_000n, 10_000n)).toEqual({ status: 'DA_NHAN', shortfall: 0n });
    expect(receiveOutcome(60_000n, 55_000n, 2_500n)).toEqual({ status: 'NHAN_THIEU', shortfall: 2_500n });
    expect(receiveOutcome(60_000n, 60_000n, 1n)).toEqual({ error: 'Khối lượng nhận cộng khối lượng loại vượt khối lượng xuất của vé.' });
    const t0 = new Date('2026-11-20T08:00:00+07:00');
    expect(isOverdueUnreceived('DA_XUAT', t0, new Date('2026-11-21T08:00:00+07:00'), 24)).toBe(false); // đúng 24 giờ chưa quá
    expect(isOverdueUnreceived('DA_XUAT', t0, new Date('2026-11-21T08:00:01+07:00'), 24)).toBe(true);
    expect(isOverdueUnreceived('NHAN_THIEU', t0, new Date('2026-12-21T08:00:00+07:00'), 24)).toBe(false);
  });

  it('M16 số 5: tiền một vé = khối lượng nhận × đơn giá, làm tròn một lần nửa lên đến đồng; chưa có đơn giá thì null', () => {
    expect(ticketAmount(55_555n, 1_250_001n)).toBe(6_944_381n); // 5,5555 × 1.250.001 = 6.944.380,5555… → làm tròn một lần
    expect(ticketAmount(55_555n, 1_250_001n)).toBe((55_555n * 1_250_001n + 5_000n) / 10_000n);
    expect(ticketAmount(5_000n, 3n)).toBe(2n); // 0,5 × 3 = 1,5 → 2
    expect(ticketAmount(10_000n, null)).toBeNull();
    expect(batchRemaining(60_000n, [20_000n, 15_000n])).toBe(25_000n);
  });

  it('đối chiếu: sản xuất – xuất theo trạm; theo dự án: nhận, loại, chưa xác nhận, chênh; vé hủy không tính; lọc dự án theo quyền', () => {
    const rows = reconcile(
      [{ day: '2026-11-20', plantId: 'T', designCode: 'C30', quantity: 120_000n }],
      [
        { day: '2026-11-20', plantId: 'T', designCode: 'C30', projectId: 'A', status: 'NHAN_THIEU', quantity: 60_000n, received: 55_000n, rejected: 2_500n },
        { day: '2026-11-20', plantId: 'T', designCode: 'C30', projectId: 'A', status: 'DA_XUAT', quantity: 30_000n, received: null, rejected: null },
        { day: '2026-11-20', plantId: 'T', designCode: 'C30', projectId: 'B', status: 'DA_NHAN', quantity: 20_000n, received: 20_000n, rejected: 0n },
        { day: '2026-11-20', plantId: 'T', designCode: 'C30', projectId: 'B', status: 'HUY', quantity: 10_000n, received: null, rejected: null },
      ],
      (p) => p === 'A',
    );
    expect(rows).toEqual([
      {
        day: '2026-11-20', plantId: 'T', designCode: 'C30', sanXuat: 120_000n, xuat: 110_000n, chuaLenVe: 10_000n,
        duAn: [{ projectId: 'A', soVe: 2, xuat: 90_000n, nhan: 55_000n, loai: 2_500n, chuaXacNhan: 30_000n, soVeChuaXacNhan: 1, chenh: 2_500n, soVeNhanThieu: 1 }],
      },
    ]);
  });

  it('"Lấy từ vé giao": gom khối lượng nhận theo sản phẩm, ghi số vé ở cột lô', () => {
    expect(
      diaryMaterialsFromTickets([
        { number: '000001', designCode: 'C30', productName: 'Bê tông C30', unit: 'M3', received: 60_000n },
        { number: '000002', designCode: 'C30', productName: 'Bê tông C30', unit: 'M3', received: 55_000n },
        { number: '000003', designCode: 'CP', productName: 'Cấp phối đá', unit: 'TAN', received: 0n },
      ]),
    ).toEqual([{ ten: 'Bê tông C30 (C30)', khoiLuong: 115_000n, donVi: 'm3', soLo: 'Vé 000001, 000002' }]);
  });
});

describe.skipIf(!hasDatabase)('M16-2: vé giao qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let station: TestUser; // trưởng trạm (toàn công ty)
  let chiefAccountant: TestUser; // xem đơn giá chuyển nội bộ
  let chief: TestUser; // chỉ huy trưởng dự án nhận
  let engineer: TestUser; // kỹ thuật hiện trường dự án nhận
  let otherChief: TestUser; // chỉ huy trưởng dự án khác
  let editor: TestUser; // phòng hợp đồng (lập kỳ thanh toán thầu phụ)
  let companyWarehouseId: string;
  let cement: string;
  let sand: string;
  let scale: string;
  let truck: string;

  const call = async (method: 'post' | 'put' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = method === 'get' ? await req : await req.send(body ?? {});
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };

  /** Trạm + cấp phối đã duyệt + đơn giá chuyển nội bộ 1.250.001 đồng/m3 từ 01/01/2026 + mẻ trộn 6 m3 ngày 20/11. */
  const setup = async () => {
    const plant = await call('post', station, '/tram-tron', { ma: uniq('TRAM'), ten: 'Trạm trộn giả lập (vé giao)', loaiSanPham: 'BE_TONG_XI_MANG', khoId: companyWarehouseId }, 201);
    const code = uniq('C30');
    const design = await call('post', station, `/tram-tron/${plant.id}/cap-phoi`, { ma: code, tenSanPham: 'Bê tông C30 giả lập', donVi: 'M3', hieuLucTu: '2026-01-01', thanhPhan: [{ vatTuId: cement, khoiLuong: '350' }, { vatTuId: sand, khoiLuong: '0,75' }] }, 201);
    await call('post', station, `/cap-phoi/${design.id}/duyet`, { soVanBan: 'VB-GL-02/2026', ngayVanBan: '2026-01-01', benDuyet: 'Tư vấn giám sát giả lập' }, 201);
    await call('post', chiefAccountant, `/tram-tron/${plant.id}/don-gia-chuyen-noi-bo`, { maCapPhoi: code, tuNgay: '2026-01-01', donGia: '1250001' }, 201);
    const batch = await call('post', station, `/tram-tron/${plant.id}/me-tron`, { so: uniq('ME'), thoiDiemTron: '2026-11-20T07:00:00+07:00', maCapPhoi: code, khoiLuong: '6', thanhPhan: [{ vatTuId: cement, thucCan: '2100' }, { vatTuId: sand, thucCan: '4,5' }] }, 201);
    return { plant, code, batch };
  };
  const ticketBody = (batchId: string, extra: object = {}) => ({ me: [{ meId: batchId, khoiLuong: '6' }], xeMayId: truck, tenTaiXe: 'Tài xế giả lập', gioDi: '2026-11-20T08:00:00+07:00', duAnId: projectId, viTri: 'Trụ T3 (giả lập)', ...extra });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (vé giao)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (vé giao)');
    station = await createUser(t.prisma, [{ role: 'TRAM_TRUONG', projectId: null }]);
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    otherChief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    companyWarehouseId = (await t.prisma.warehouse.create({ data: { projectId: null, code: uniq('KCTY'), name: 'Kho nguyên liệu trạm giả lập (vé giao)', kind: 'CONG_TY' } })).id;
    cement = (await t.prisma.material.create({ data: { code: uniq('XM'), name: 'Xi măng giả lập', unit: 'kg' } })).id;
    sand = (await t.prisma.material.create({ data: { code: uniq('CAT'), name: 'Cát vàng giả lập', unit: 'm3' } })).id;
    scale = (await t.prisma.machine.create({ data: { code: uniq('CAN'), name: 'Cân trạm giả lập', machineType: 'Cân', ownership: 'CUA_368' } })).id;
    truck = (await t.prisma.machine.create({ data: { code: uniq('XB'), name: 'Xe bồn giả lập', machineType: 'Xe bồn', ownership: 'CUA_368' } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M16 số 3 (MIX-02, EQP-04): gửi hai lần cùng số vé (hoặc cùng mã yêu cầu) chỉ có một vé; một phiếu cân không gắn được cho hai vé', async () => {
    const { plant, batch } = await setup();
    const weigh = await call('post', station, '/phieu-can', { so: uniq('PC'), canMayId: scale, xeMayId: truck, canVao: '32500', canRa: '10500' }, 201);
    expect(weigh).toMatchObject({ khoiLuongHang: '22000.0000', daGanVoi: null });
    expect(weigh.canhBao).toEqual([expect.objectContaining({ ma: 'PL-55', mucDo: 'CANH_BAO' })]); // cân chưa kiểm định: chỉ cảnh báo
    await call('post', station, '/phieu-can', { so: weigh.so, canMayId: scale, xeMayId: truck, canVao: '1', canRa: '0' }, 409); // số phiếu trùng cùng cân
    await call('post', station, '/phieu-can', { so: uniq('PC'), canMayId: scale, xeMayId: truck, canVao: '1', canRa: '2' }, 400);

    const so = uniq('VE');
    const first = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '3' }], so, phieuCanId: weigh.id }), 201);
    expect(first).toMatchObject({ so, khoiLuongXuat: '3.0000', trangThai: 'DA_XUAT', phieuCanId: weigh.id, daCo: false, me: [{ meId: batch.id, khoiLuong: '3.0000' }] });
    const again = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '3' }], so, phieuCanId: weigh.id }), 201);
    expect(again).toMatchObject({ id: first.id, daCo: true });
    await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '2' }], so }), 409); // cùng số, khác vé
    // Số tự tăng + mã yêu cầu: điện thoại gửi lại khi mạng chập chờn.
    const key = `dt-${uniq('k')}`;
    const auto = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '2' }], maYeuCau: key }), 201);
    expect(auto.so).toBe('000001');
    const autoAgain = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '2' }], maYeuCau: key }), 201);
    expect(autoAgain).toMatchObject({ id: auto.id, so: '000001', daCo: true });
    expect(await t.prisma.deliveryTicket.count({ where: { plantId: plant.id } })).toBe(2);
    // Phiếu cân đã gắn vé đầu: gắn vé khác bị chặn. Mẻ chỉ còn 1 m3 chưa lên vé.
    const reuse = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '1' }], phieuCanId: weigh.id }), 400);
    expect(reuse.chiTiet).toContain('Phiếu cân này đã gắn với một vé giao hoặc chuyến xe khác.');
    const over = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '1,5' }] }), 400);
    expect(over.chiTiet[0]).toMatch(/chỉ còn 1\.0000 chưa lên vé/);
    expect((await t.prisma.weighTicket.findUniqueOrThrow({ where: { id: weigh.id } })).usedById).toBe(first.id);
    // Chỉ huy trưởng không lập vé; hủy vé trả phiếu cân để gắn vé khác.
    await call('post', chief, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '1' }] }), 403);
    await call('post', station, `/ve-giao/${first.id}/huy`, { lyDo: 'Lập nhầm xe (giả lập)' }, 201);
    const relinked = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '4' }], phieuCanId: weigh.id }), 201);
    expect(relinked.phieuCanId).toBe(weigh.id);
    // Cấu hình số in sẵn: phải ghi số vé.
    const config = await call('get', station, '/cau-hinh-tram-tron', undefined, 200);
    const { macDinh: _m, ...current } = config;
    await call('put', chiefAccountant, '/cau-hinh-tram-tron', { ...current, soVe: 'IN_SAN' }, 200);
    try {
      const printed = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '0,5' }] }), 400);
      expect(printed.message).toContain('số vé in sẵn');
    } finally {
      await call('put', chiefAccountant, '/cau-hinh-tram-tron', current, 200);
    }
  });

  it('M16 số 4: nhận thiếu hiện trên đối chiếu trạm – công trường đúng số chênh; vé chưa nhận quá 24 giờ vào nhắc của người nhận', async () => {
    const { plant, code, batch } = await setup();
    const short = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '4' }] }), 201);
    const waiting = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '1' }] }), 201);
    const fresh = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '0,5' }], gioDi: new Date().toISOString() }), 201);

    await call('post', otherChief, `/ve-giao/${short.id}/nhan`, { khoiLuongNhan: '3' }, 404); // dự án khác không thấy vé
    await call('post', station, `/ve-giao/${short.id}/nhan`, { khoiLuongNhan: '3' }, 403); // trạm không tự xác nhận nhận
    await call('post', engineer, `/ve-giao/${short.id}/nhan`, { khoiLuongNhan: '3', khoiLuongLoai: '0,5' }, 400); // loại phải có lý do
    await call('post', engineer, `/ve-giao/${short.id}/nhan`, { khoiLuongNhan: '4', khoiLuongLoai: '0,5', lyDoLoai: 'HONG' }, 400); // vượt xuất
    const received = await call('post', engineer, `/ve-giao/${short.id}/nhan`, { khoiLuongNhan: '3,25', khoiLuongLoai: '0,5', lyDoLoai: 'QUA_GIO', ghiChuLoai: 'Xe đến muộn (giả lập)' }, 201);
    expect(received).toMatchObject({ trangThai: 'NHAN_THIEU', khoiLuongNhan: '3.2500', khoiLuongLoai: '0.5000', lyDoLoai: 'QUA_GIO', nguoiNhanId: engineer.id });
    await call('post', engineer, `/ve-giao/${short.id}/nhan`, { khoiLuongNhan: '3,25' }, 409); // nhận một lần

    const recon = await call('get', chief, `/doi-chieu-tram-tron?tuNgay=2026-11-20&denNgay=2026-11-20&tramId=${plant.id}`, undefined, 200);
    expect(recon.dong).toHaveLength(1);
    expect(recon.dong[0]).toMatchObject({ ngay: '2026-11-20', maCapPhoi: code, sanXuat: '6.0000', xuat: '5.0000', chuaLenVe: '1.0000' });
    expect(recon.dong[0].duAn).toEqual([expect.objectContaining({ duAnId: projectId, soVe: 2, xuat: '5.0000', nhan: '3.2500', loai: '0.5000', chuaXacNhan: '1.0000', soVeChuaXacNhan: 1, chenh: '0.2500', soVeNhanThieu: 1 })]);
    expect(recon.veNhanThieu).toEqual([expect.objectContaining({ id: short.id, thieu: '0.2500' })]);
    // Chỉ huy trưởng dự án khác: thấy tổng của trạm nhưng không thấy dòng dự án này.
    const others = await call('get', otherChief, `/doi-chieu-tram-tron?tuNgay=2026-11-20&denNgay=2026-11-20&tramId=${plant.id}`, undefined, 200);
    expect(others.dong[0].duAn).toEqual([]);
    expect(others.veNhanThieu).toEqual([]);

    // Nhắc: vé chờ từ 20/11 (quá 24 giờ) có; vé vừa xuất chưa; vé đã nhận không.
    const board = await call('get', engineer, '/nhac-han?loai=TRAM_TRON', undefined, 200);
    const ids = board.muc.map((m: { id: string }) => m.id);
    expect(ids).toContain(waiting.id);
    expect(ids).not.toContain(fresh.id);
    expect(ids).not.toContain(short.id);
    expect(board.muc.find((m: { id: string }) => m.id === waiting.id)).toMatchObject({ loai: 'TRAM_TRON', duAnId: projectId });
    const otherBoard = await call('get', otherChief, '/nhac-han?loai=TRAM_TRON', undefined, 200);
    expect(otherBoard.muc.map((m: { id: string }) => m.id)).not.toContain(waiting.id);
  });

  it('M16 số 5: vé đã nhận ghi sổ chi phí đúng tiền (làm tròn một lần); vé giao thầu phụ sinh khoản cấp hộ, không ghi chi phí; nguyên liệu kho trạm không vào chi phí dự án', async () => {
    const { plant, batch } = await setup();
    const ticket = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '3' }] }), 201);
    await call('post', engineer, `/ve-giao/${ticket.id}/nhan`, { khoiLuongNhan: '2,9999', khoiLuongLoai: '0,0001', lyDoLoai: 'KHAC' }, 201);
    const entries = await t.prisma.costEntry.findMany({ where: { projectId, source: 'TRAM_TRON', sourceId: `${ticket.id}/VE` } });
    expect(entries).toHaveLength(1);
    expect(entries[0]!.amount).toBe(3_749_878n); // 2,9999 × 1.250.001 = 3.749.877,9999 → 3.749.878 (một lần, nửa lên)
    const vl = await t.prisma.costCode.findUnique({ where: { code: 'VL' } });
    if (vl) expect(entries[0]!.costCodeId).toBe(vl.id);
    // Dựng lại sổ: trùng sổ đang có, không ghi thêm.
    const { rebuildProjectLedger } = await import('../../app/server/src/cost/cost-posting.js');
    const rebuilt = await rebuildProjectLedger(t.prisma, projectId, false, null);
    expect(rebuilt.diffs.filter((d) => d.source === 'TRAM_TRON')).toEqual([]);

    // Gom tiêu hao nguyên liệu ở kho trạm (kho công ty) rồi ghi sổ phiếu: không có bút toán chi phí nào của dự án từ phiếu đó.
    const consumed = await call('post', station, `/tram-tron/${plant.id}/gom-tieu-hao`, { ngay: '2026-11-20' }, 201);
    const voucher = await t.prisma.stockVoucher.findUniqueOrThrow({ where: { id: consumed.phieuKhoId } });
    expect(voucher.projectId).toBeNull();
    expect(await t.prisma.costEntry.count({ where: { sourceId: { startsWith: `${voucher.id}/` } } })).toBe(0);

    // Vé giao cho thầu phụ: khoản cấp hộ ở kỳ nháp của hợp đồng giao thầu, không ghi chi phí dự án.
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập, M16-2)', ['THANH_VIEN_LIEN_DANH'], true);
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập (M16-2)', ['THAU_PHU']);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (M16-2)', ['CHU_DAU_TU']);
    const main = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so: uniq('HĐ-VG'), ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000', phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }] });
    await activateVersion(t.prisma, main.versions[0]!.id, '2026-08-01');
    const sub = await createContractViaApi(t.app, editor, projectId, { chieu: 'GIAO_THAU', so: uniq('HĐTP-VG'), ngayKy: '2026-08-15', benGiaoId: self.id, benNhanId: subPartner.id, giaTri: '420000000', hopDongChaId: main.id, phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }] });
    await activateVersion(t.prisma, sub.versions[0]!.id, '2026-08-15');
    const period = await call('post', editor, `/hop-dong/${sub.id}/thanh-toan/ky`, { tuNgay: '2026-11-01', denNgay: '2026-12-31' }, 201);
    await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '1' }], hopDongThauPhuId: otherProjectId }), 400);
    const supplied = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '2' }], hopDongThauPhuId: sub.id }), 201);
    await call('post', engineer, `/ve-giao/${supplied.id}/nhan`, { khoiLuongNhan: '2' }, 201);
    expect(await t.prisma.costEntry.count({ where: { sourceId: { startsWith: `${supplied.id}/` } } })).toBe(0);
    const summary = (await call('get', editor, `/thanh-toan/ky/${period.id}`, undefined, 200)).tongHop;
    expect(summary.khauTruCapHo).toEqual([expect.objectContaining({ loai: 'VAT_TU_CAP_HO', soTien: '2500002', veGiaoId: supplied.id, phieuKhoId: null })]);
    expect(summary.khauTruCapHo[0].dienGiai).toContain(`vé giao trạm trộn ${supplied.so}`);
    // Sửa khấu trừ nhập tay không xóa khoản cấp hộ do hệ thống sinh.
    await call('put', editor, `/thanh-toan/ky/${period.id}/tong-hop`, { khauTruKhac: [] }, 200);
    expect((await call('get', editor, `/thanh-toan/ky/${period.id}`, undefined, 200)).tongHop.khauTruCapHo).toHaveLength(1);
  });

  it('M16 số 9: chỉ huy trưởng thấy vé, khối lượng nhưng đơn giá chuyển nội bộ và tiền là null; kế toán trưởng thấy; dự án khác không thấy vé', async () => {
    const { plant, batch } = await setup();
    const ticket = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '2' }] }), 201);
    await call('post', chief, `/ve-giao/${ticket.id}/nhan`, { khoiLuongNhan: '2' }, 201);
    const seen = await call('get', chief, `/ve-giao/${ticket.id}`, undefined, 200);
    expect(seen).toMatchObject({ khoiLuongXuat: '2.0000', khoiLuongNhan: '2.0000', trangThai: 'DA_NHAN', donGia: null, thanhTien: null });
    const list = await call('get', chief, `/du-an/${projectId}/ve-giao`, undefined, 200);
    expect(list.find((x: { id: string }) => x.id === ticket.id)).toMatchObject({ donGia: null, thanhTien: null });
    expect(JSON.stringify(list)).not.toContain('1250001');
    const priced = await call('get', chiefAccountant, `/ve-giao/${ticket.id}`, undefined, 200);
    expect(priced).toMatchObject({ donGia: '1250001', thanhTien: '2500002' });
    await call('get', otherChief, `/ve-giao/${ticket.id}`, undefined, 404);
    await call('get', otherChief, `/du-an/${projectId}/ve-giao`, undefined, 403);
    expect((await call('get', otherChief, `/tram-tron/${plant.id}/ve-giao`, undefined, 200)).map((x: { id: string }) => x.id)).not.toContain(ticket.id);
    expect((await call('get', station, `/tram-tron/${plant.id}/ve-giao?ngay=2026-11-20`, undefined, 200)).map((x: { id: string }) => x.id)).toContain(ticket.id);
  });

  it('"Lấy từ vé giao": gợi ý vật tư nhật ký từ vé đã nhận cùng ngày của dự án', async () => {
    const { plant, code, batch } = await setup();
    const a = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '2' }] }), 201);
    const b = await call('post', station, `/tram-tron/${plant.id}/ve-giao`, ticketBody(batch.id, { me: [{ meId: batch.id, khoiLuong: '1,5' }] }), 201);
    await call('post', engineer, `/ve-giao/${a.id}/nhan`, { khoiLuongNhan: '2' }, 201);
    await call('post', engineer, `/ve-giao/${b.id}/nhan`, { khoiLuongNhan: '1,25' }, 201);
    const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
    const s = await call('get', engineer, `/du-an/${projectId}/nhat-ky/lay-tu-ve-giao?ngay=${today}`, undefined, 200);
    const row = s.vatTu.find((r: { ten: string }) => r.ten.endsWith(`(${code})`));
    expect(row).toMatchObject({ ten: expect.stringContaining('Bê tông C30 giả lập'), donVi: 'm3' });
    expect(row.soLo).toContain(b.so);
    expect(row.khoiLuong).toBe('3.2500');
    await call('get', otherChief, `/du-an/${projectId}/nhat-ky/lay-tu-ve-giao?ngay=${today}`, undefined, 403);
  });
});
