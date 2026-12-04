// M13-5 (docs/49 mục 3.3, 4.5, 4.6, 6.7; kiểm thử bắt buộc 8 phần nhiên liệu – tiêu hao, 9): nhiên liệu (phiếu xuất kho đối tượng
// MAY_THI_CONG tạo lần đổ, đổ ngoài, tiêu hao thực tế so định mức), kế hoạch bảo dưỡng (đến hạn theo giờ máy hoặc ngày, đúng một lệnh
// mở), lệnh sửa chữa (báo hỏng dừng máy → HONG, xong về đúng trạng thái, thời gian dừng máy), phụ tùng gắn lệnh, nhắc MAY_THI_CONG.
// Phần "máy có cờ đã gồm nhiên liệu thì không ghi thêm tiền vào sổ" của bài 8 thuộc việc ghi sổ M13-9. Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { downtimeMinutes, fuelConsumption, planState, restoredMachineStatus, transitionProblem } from '../../app/server/src/machines/maintenance-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const q = (n: number) => BigInt(Math.round(n * 10_000));

describe('M13-5: hàm thuần nhiên liệu, bảo dưỡng, sửa chữa', () => {
  it('bài 8: tiêu hao thực tế = lít ÷ giờ chạy (÷ ca, ÷ km × 100); lệch quá ±15% là bất thường; chưa có định mức thì không đánh giá', () => {
    const base = { measure: 'GIO_MAY' as const, norm: q(10), liters: q(80), runMinutes: 480, shifts: 1, km: 0n };
    expect(fuelConsumption(base, 15)).toMatchObject({ thucTe: q(10), lechPhanVan: 0, batThuong: false, donVi: 'lít/giờ' });
    expect(fuelConsumption({ ...base, liters: q(92) }, 15)).toMatchObject({ thucTe: q(11.5), lechPhanVan: 1500, batThuong: false }); // đúng 15%: chưa quá
    const high = fuelConsumption({ ...base, liters: q(93) }, 15);
    expect(high).toMatchObject({ lechPhanVan: 1625, batThuong: true });
    expect(high.ghiChu).toBe('Thực tế 11,625 lít/giờ, định mức 10 lít/giờ (lệch +16,25%, quá ngưỡng ±15%).');
    expect(fuelConsumption({ ...base, liters: q(60) }, 15)).toMatchObject({ lechPhanVan: -2500, batThuong: true });
    expect(fuelConsumption({ ...base, norm: null }, 15)).toMatchObject({ batThuong: false, lechPhanVan: null, ghiChu: 'Chưa có định mức nên không đánh giá.', thucTe: q(10) });
    expect(fuelConsumption({ ...base, runMinutes: 0 }, 15)).toMatchObject({ thucTe: null, batThuong: false });
    expect(fuelConsumption({ ...base, measure: 'CA', norm: q(40), liters: q(90), shifts: 2 }, 15)).toMatchObject({ thucTe: q(45), donVi: 'lít/ca', lechPhanVan: 1250, batThuong: false });
    expect(fuelConsumption({ ...base, measure: 'KM', norm: q(30), liters: q(36), km: q(100) }, 15)).toMatchObject({ thucTe: q(36), donVi: 'lít/100 km', batThuong: true });
  });

  it('bài 9: kế hoạch đến hạn theo giờ máy hoặc theo ngày, cái nào trước; sắp đến hạn theo mức báo trước (mặc định 10% chu kỳ)', () => {
    const cycle = { intervalHours: q(250), intervalDays: 180, warnHours: null, warnDays: null };
    const last = { meter: q(1000), date: d('2026-06-01') };
    expect(planState(cycle, last, { meter: q(1200), date: d('2026-07-01') }).trangThai).toBe('CHUA_DEN_HAN');
    expect(planState(cycle, last, { meter: q(1230), date: d('2026-07-01') })).toMatchObject({ trangThai: 'SAP_DEN_HAN', conGio: q(20), lyDo: 'còn 20 giờ máy' });
    expect(planState(cycle, last, { meter: q(1250), date: d('2026-07-01') })).toMatchObject({ trangThai: 'DEN_HAN', lyDo: 'đã chạy 250 giờ từ lần làm gần nhất (chu kỳ 250 giờ)' });
    // Theo ngày đến trước dù giờ máy còn xa.
    expect(planState(cycle, last, { meter: q(1010), date: d('2026-11-28') })).toMatchObject({ trangThai: 'DEN_HAN', lyDo: 'đã 180 ngày từ lần làm gần nhất (chu kỳ 180 ngày)' });
    expect(planState(cycle, last, { meter: q(1010), date: d('2026-11-12') })).toMatchObject({ trangThai: 'SAP_DEN_HAN', conNgay: 16 });
    // Không biết số đồng hồ thì chỉ xét theo ngày.
    expect(planState(cycle, { meter: null, date: d('2026-06-01') }, { meter: q(5000), date: d('2026-07-01') }).trangThai).toBe('CHUA_DEN_HAN');
  });

  it('luồng trạng thái lệnh, trạng thái máy khi xong và thời gian dừng máy', () => {
    expect(transitionProblem('MOI', 'DA_DUYET')).toBeNull();
    expect(transitionProblem('MOI', 'XONG')).toBe('Lệnh đang ở trạng thái "mới" nên không chuyển sang "xong" được.');
    expect(transitionProblem('DONG', 'DANG_SUA')).not.toBeNull();
    expect(restoredMachineStatus('HONG', 'DANG_LAM')).toBe('DANG_LAM');
    expect(restoredMachineStatus('DANG_SUA', null)).toBe('SAN_SANG');
    expect(restoredMachineStatus('NGUNG_DUNG', 'DANG_LAM')).toBe('NGUNG_DUNG');
    const from = new Date('2026-11-20T01:00:00Z');
    expect(downtimeMinutes({ downtimeFrom: from, finishedAt: new Date('2026-11-21T03:30:00Z') }, new Date())).toBe(26 * 60 + 30);
    expect(downtimeMinutes({ downtimeFrom: null, finishedAt: new Date() }, new Date())).toBe(0);
  });
});

describe.skipIf(!hasDatabase)('M13-5: nhiên liệu, bảo dưỡng, sửa chữa qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let equipmentDept: TestUser;
  let accountant: TestUser;
  let chief: TestUser;
  let engineer: TestUser;
  let foreman: TestUser;
  let keeper: TestUser;
  let supply: TestUser;
  let wbsId: string;
  let diesel: string;
  let filter: string;
  let warehouseId: string;

  const call = async (method: 'post' | 'patch' | 'put' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const machineBody = (extra: object = {}) => ({ ma: uniq('MAY'), ten: 'Máy đào giả lập (M13-5)', loaiMay: 'Máy đào', soHuu: 'CUA_368', cachDo: 'GIO_MAY', ...extra });
  const board = async (user: TestUser, ngay = '2026-11-28') => (await call('get', user, `/nhac-han?ngay=${ngay}&loai=MAY_THI_CONG`, undefined, 200)).muc as { loai: string; id: string; moTa: string; duAnId: string; muc: { kind: string } }[];

  /** Thẻ chấm công đã duyệt có một dòng máy (kỹ thuật lập, chỉ huy trưởng duyệt). */
  const approvedSheet = async (machineId: string, date: string, runMinutes: number) => {
    const crew = await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ máy giả lập (M13-5)', kind: 'CUA_368', costMode: 'THEO_CONG' } });
    const worker = await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Lái máy giả lập (M13-5)', trade: 'Lái máy', kind: 'BIEN_CHE', crewId: crew.id } });
    // M23-6b: chứng chỉ vận hành máy ở bảng chứng chỉ chung (chủ thể công nhân).
    await t.prisma.employeeCertificate.create({ data: { workerId: worker.id, certType: 'VAN_HANH_MAY', machineType: 'Máy đào' } });
    const sheet = await call('post', engineer, `/du-an/${projectId}/cham-cong`, {
      khoaDongBo: uniq('khoa'), ngay: date, ca: 'CA_NGAY', toDoiId: crew.id,
      congNhan: [{ congNhanId: worker.id, coMat: 'CO_MAT', phutThuong: 480 }], phanBo: [{ congNhanId: worker.id, hangMucId: wbsId, phutThuong: 480 }],
      may: [{ mayId: machineId, nguoiVanHanhId: worker.id, hangMucId: wbsId, phutChay: runMinutes }],
    }, 201);
    await call('post', engineer, `/cham-cong/${sheet.id}/gui-duyet`, {}, 201);
    await call('post', chief, `/cham-cong/${sheet.id}/duyet`, {}, 201);
    return sheet.id as string;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (nhiên liệu, bảo dưỡng)');
    equipmentDept = await createUser(t.prisma, [{ role: 'PHONG_THIET_BI', projectId: null }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    foreman = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: null }, { role: 'THU_KHO', projectId: null }]);
    wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('HM'), name: 'Nền đường giả lập', kind: 'TRU' } })).id;
    diesel = (await call('post', supply, '/vat-tu', { ma: uniq('DAU'), ten: 'Dầu diesel giả lập', donVi: 'lít' }, 201)).id;
    filter = (await call('post', supply, '/vat-tu', { ma: uniq('LOC'), ten: 'Lọc dầu máy giả lập', donVi: 'cái' }, 201)).id;
    warehouseId = (await call('post', supply, '/kho', { ma: uniq('KCT'), ten: 'Kho công trình giả lập (M13-5)', loai: 'CONG_TRINH', projectId }, 201)).id;
    const receipt = await call('post', supply, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_NHAP', ngay: '2026-11-01', dong: [{ vatTuId: diesel, soLuong: '5000', donGia: '20000' }, { vatTuId: filter, soLuong: '20', donGia: '350000' }] }, 201);
    await call('post', supply, `/phieu-kho/${receipt.id}/ghi-so`, {}, 201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('bài 8: phiếu xuất kho đối tượng MAY_THI_CONG ghi sổ thì tạo lần đổ (dòng gắn lệnh là phụ tùng, không tính); phiếu hoàn trừ lại; tiêu hao lệch định mức quá ngưỡng thì nhắc MAY_THI_CONG', async () => {
    const machine = await call('post', equipmentDept, '/may', machineBody({ dinhMucNhienLieu: '10', nhienLieuVatTuId: diesel }), 201);
    const order = await call('post', foreman, '/lenh-sua-chua', { mayId: machine.id, duAnId: projectId, moTa: 'Rò dầu thủy lực (giả lập)', mucDo: 'VAN_CHAY' }, 201);
    // Kiểm tra đầu vào: phải chọn máy; chỉ phiếu xuất cho máy mới gắn lệnh.
    const noMachine = await call('post', keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-11-20', doiTuongXuat: 'MAY_THI_CONG', dong: [{ vatTuId: diesel, soLuong: '10' }] }, 400);
    expect(noMachine.chiTiet).toContain('Xuất cho máy thi công phải chọn máy trong danh mục.');
    const wrongTarget = await call('post', keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-11-20', doiTuongXuat: 'HANG_MUC', hangMucId: wbsId, dong: [{ vatTuId: filter, soLuong: '1', lenhSuaChuaId: order.id }] }, 400);
    expect(wrongTarget.chiTiet).toEqual(['Dòng 1: chỉ phiếu xuất cho máy thi công mới gắn lệnh sửa chữa.']);

    const issue = await call('post', keeper, `/kho/${warehouseId}/phieu`, {
      loai: 'PHIEU_XUAT', ngay: '2026-11-20', doiTuongXuat: 'MAY_THI_CONG', mayId: machine.id,
      dong: [{ vatTuId: diesel, soLuong: '100' }, { vatTuId: filter, soLuong: '1', lenhSuaChuaId: order.id }],
    }, 201);
    expect(issue).toMatchObject({ doiTuongXuat: 'MAY_THI_CONG', mayId: machine.id, dong: [{ lenhSuaChuaId: null }, { lenhSuaChuaId: order.id }] });
    expect(await t.prisma.fuelLog.count({ where: { machineId: machine.id } })).toBe(0); // nháp chưa tạo lần đổ
    const posted = await call('post', keeper, `/phieu-kho/${issue.id}/ghi-so`, {}, 201);
    const logs = await t.prisma.fuelLog.findMany({ where: { machineId: machine.id } });
    expect(logs.map((l) => [l.source, l.quantity.toFixed(4), l.projectId, l.stockVoucherLineId])).toEqual([['KHO', '100.0000', projectId, posted.dong[0].id]]);
    // Phụ tùng hiện ở chi tiết lệnh.
    const detail = await call('get', equipmentDept, `/lenh-sua-chua/${order.id}`, undefined, 200);
    expect(detail.phuTung).toMatchObject([{ phieuId: issue.id, vatTuId: filter, soLuong: '1.0000' }]);
    // Hoàn 20 lít: lần đổ âm.
    const ret = await call('post', keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_HOAN', ngay: '2026-11-21', phieuGocId: issue.id, dong: [{ dongGocId: posted.dong[0].id, soLuong: '20' }] }, 201);
    await call('post', keeper, `/phieu-kho/${ret.id}/ghi-so`, {}, 201);
    expect((await t.prisma.fuelLog.findMany({ where: { machineId: machine.id }, orderBy: { date: 'asc' } })).map((l) => l.quantity.toFixed(4))).toEqual(['100.0000', '-20.0000']);

    // 80 lít ÷ 4 giờ chạy đã duyệt = 20 lít/giờ, định mức 10: lệch +100% → bất thường.
    await approvedSheet(machine.id, '2026-11-20', 240);
    const fuel = await call('get', chief, `/may/${machine.id}/nhien-lieu?tuNgay=2026-11-01&denNgay=2026-11-28&duAnId=${projectId}`, undefined, 200);
    expect(fuel.lanDo).toHaveLength(2);
    expect(fuel.tieuHao).toMatchObject({ tongLit: '80.0000', phutChay: 240, thucTe: '20.0000', dinhMuc: '10.0000', lechPhanTram: 100, batThuong: true, donVi: 'lít/giờ' });
    expect(fuel.ghiChuTieuHao).toContain('không phải định mức nhà nước');
    const items = await board(chief);
    expect(items.filter((i) => i.id === machine.id && i.moTa.startsWith('Tiêu hao nhiên liệu bất thường'))).toMatchObject([{ loai: 'MAY_THI_CONG', duAnId: projectId }]);
    expect((await board(equipmentDept)).some((i) => i.id === machine.id && i.moTa.startsWith('Tiêu hao'))).toBe(true);
    // Đội trưởng (không duyệt chấm công, không xử lý lệnh) không nhận nhắc này; người dự án khác không thấy lần đổ.
    expect((await board(foreman)).some((i) => i.id === machine.id)).toBe(false);
    const outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: await createProject(t.prisma, 'Dự án khác giả lập (M13-5)') }]);
    expect((await call('get', outsider, `/may/${machine.id}/nhien-lieu?tuNgay=2026-11-01&denNgay=2026-11-28`, undefined, 200)).lanDo).toEqual([]);
  });

  it('bài 8: đổ ngoài chỉ lưu số lít (tiền che với người không có đơn giá nội bộ); máy chưa có định mức không đánh giá và không nhắc', async () => {
    const machine = await call('post', equipmentDept, '/may', machineBody({ ten: 'Máy đào chưa định mức giả lập' }), 201);
    await call('post', foreman, `/may/${machine.id}/nhien-lieu`, { duAnId: projectId, ngay: '2026-11-22', soLit: '0', soTien: '0' }, 400);
    const outside = await call('post', foreman, `/may/${machine.id}/nhien-lieu`, { duAnId: projectId, ngay: '2026-11-22', soLit: '50,5', soChungTu: 'HĐ-XĂNG-GL-01', soTien: '1010000', soDongHo: '820' }, 201);
    expect(outside).toMatchObject({ nguon: 'NGOAI', soLit: '50.5000', soTien: null, soDongHo: '820.0000', canhBaoDongHo: null });
    expect((await t.prisma.machineMeterReading.findMany({ where: { machineId: machine.id } })).map((r) => r.source)).toEqual(['NHIEN_LIEU']);
    expect((await call('get', accountant, `/may/${machine.id}/nhien-lieu?tuNgay=2026-11-01&denNgay=2026-11-28`, undefined, 200)).lanDo[0].soTien).toBe('1010000');
    const hidden = await call('get', chief, `/may/${machine.id}/nhien-lieu?tuNgay=2026-11-01&denNgay=2026-11-28&duAnId=${projectId}`, undefined, 200);
    expect(hidden.lanDo[0].soTien).toBeNull();
    expect(JSON.stringify(hidden)).not.toContain('1010000');
    expect(hidden.tieuHao).toMatchObject({ batThuong: false, dinhMuc: null, ghiChu: 'Chưa có định mức nên không đánh giá.' });
    // Không có sổ chi phí nào từ lần đổ ngoài (M13 không ghi tiền nhiên liệu đổ ngoài để tránh trùng).
    expect(await t.prisma.costEntry.count({ where: { projectId, sourceId: { contains: outside.id } } })).toBe(0);
    expect((await board(chief)).some((i) => i.id === machine.id)).toBe(false);
  });

  it('bài 9: kế hoạch theo giờ máy — sắp đến hạn rồi đến hạn tự tạo đúng một lệnh mở; lệnh xong cập nhật lần làm gần nhất, máy về sẵn sàng; nhắc bảo dưỡng ở dự án nơi máy làm', async () => {
    const machine = await call('post', equipmentDept, '/may', machineBody(), 201);
    // Máy có lần đổ ở dự án để biết nơi máy đang làm.
    await call('post', foreman, `/may/${machine.id}/nhien-lieu`, { duAnId: projectId, ngay: '2026-11-25', soLit: '30', soDongHo: '1000' }, 201);
    await call('post', foreman, '/bao-duong', { mayId: machine.id, ten: 'Thay dầu máy', chuKyGio: 250 }, 403);
    const plan = await call('post', equipmentDept, '/bao-duong', { mayId: machine.id, ten: 'Thay dầu máy', chuKyGio: 250, lanGanNhatDongHo: '1000', lanGanNhatNgay: '2026-11-25' }, 201);
    expect(plan).toMatchObject({ chuKyGio: '250.0000', baoTruocMacDinh: '10% chu kỳ' });
    await call('post', foreman, `/may/${machine.id}/dong-ho`, { soDongHo: '1230' }, 201);
    let states = await call('get', chief, `/bao-duong?mayId=${machine.id}`, undefined, 200);
    expect(states[0].mayApDung).toMatchObject([{ trangThai: 'SAP_DEN_HAN', conGio: '20.0000', lenhMoId: null }]);
    expect((await board(chief)).filter((i) => i.moTa.includes('Sắp đến hạn bảo dưỡng') && i.moTa.includes(machine.ma))).toHaveLength(1);

    await call('post', foreman, `/may/${machine.id}/dong-ho`, { soDongHo: '1251' }, 201);
    const open = await t.prisma.workOrder.findMany({ where: { machineId: machine.id } });
    expect(open.map((o) => [o.kind, o.status, o.planId, o.projectId])).toEqual([['BAO_DUONG', 'MOI', plan.id, projectId]]);
    // Đồng hồ tăng tiếp, quét lại: vẫn đúng một lệnh mở.
    await call('post', foreman, `/may/${machine.id}/dong-ho`, { soDongHo: '1260' }, 201);
    expect((await call('post', equipmentDept, '/bao-duong/quet', {}, 201)).soLenhMoi).toBe(0);
    expect(await t.prisma.workOrder.count({ where: { machineId: machine.id } })).toBe(1);
    expect((await board(chief)).filter((i) => i.id === open[0].id)).toMatchObject([{ moTa: expect.stringContaining('Bảo dưỡng đến hạn'), duAnId: projectId, muc: { kind: 'QUA_HAN' } }]);

    const id = open[0].id;
    await call('post', chief, `/lenh-sua-chua/${id}/chuyen`, { trangThai: 'DA_DUYET' }, 403); // chỉ huy trưởng không xử lý lệnh
    await call('post', equipmentDept, `/lenh-sua-chua/${id}/chuyen`, { trangThai: 'XONG', ketQua: 'x', soDongHo: '1262' }, 409); // phải theo luồng
    await call('post', equipmentDept, `/lenh-sua-chua/${id}/chuyen`, { trangThai: 'DA_DUYET', tenNguoiSua: 'Thợ máy giả lập' }, 201);
    await call('post', equipmentDept, `/lenh-sua-chua/${id}/chuyen`, { trangThai: 'DANG_SUA' }, 201);
    expect((await t.prisma.machine.findUniqueOrThrow({ where: { id: machine.id } })).status).toBe('DANG_SUA');
    const missing = await call('post', equipmentDept, `/lenh-sua-chua/${id}/chuyen`, { trangThai: 'XONG' }, 400);
    expect(missing.chiTiet).toEqual(['Lệnh xong phải ghi kết quả sửa chữa, bảo dưỡng.', 'Lệnh xong phải ghi số đồng hồ của máy.']);
    const done = await call('post', equipmentDept, `/lenh-sua-chua/${id}/chuyen`, { trangThai: 'XONG', ketQua: 'Đã thay dầu, lọc (giả lập)', soDongHo: '1262' }, 201);
    expect(done).toMatchObject({ trangThai: 'XONG', soDongHoLucXong: '1262.0000', phutDungMay: 0 });
    expect(done.lichSu.map((e: { sangTrangThai: string }) => e.sangTrangThai)).toEqual(['MOI', 'DA_DUYET', 'DANG_SUA', 'XONG']);
    expect((await t.prisma.machine.findUniqueOrThrow({ where: { id: machine.id } })).status).toBe('SAN_SANG');
    const updated = await t.prisma.maintenancePlan.findUniqueOrThrow({ where: { id: plan.id } });
    expect(updated.lastDoneMeter?.toFixed(4)).toBe('1262.0000');
    states = await call('get', chief, `/bao-duong?mayId=${machine.id}`, undefined, 200);
    expect(states[0].mayApDung).toMatchObject([{ trangThai: 'CHUA_DEN_HAN', lanGanNhat: { soDongHo: '1262.0000', nguon: 'LENH' }, lenhMoId: null }]);
    expect((await board(chief)).some((i) => i.id === id)).toBe(false);
  });

  it('bài 9: kế hoạch theo ngày (cái nào trước) và kế hoạch theo loại máy — đến hạn thì có lệnh, mỗi máy một lệnh mở', async () => {
    const a = await call('post', equipmentDept, '/may', machineBody({ loaiMay: 'Cần cẩu', cachDo: 'CA' }), 201);
    const plan = await call('post', equipmentDept, '/bao-duong', { mayId: a.id, ten: 'Kiểm tra cáp tời', chuKyGio: 500, chuKyNgay: 30, lanGanNhatNgay: '2026-09-01' }, 201);
    expect((await t.prisma.workOrder.findMany({ where: { machineId: a.id } })).map((o) => [o.planId, o.status, o.projectId])).toEqual([[plan.id, 'MOI', null]]);
    // Theo loại máy: hai máy cùng loại, mỗi máy một lệnh khi đến hạn (lập kế hoạch lùi ngày để giả lập đã quá chu kỳ ngày).
    const type = uniq('Máy phát');
    await call('put', equipmentDept, '/cau-hinh-may-thi-cong', { danhMucLoaiMay: ['Máy đào', 'Máy lu', 'Cần cẩu', 'Ô tô tự đổ', 'Trạm phát điện', type], phutLechDongHoChoPhep: 30, nguongLechTieuHaoPhanTram: 15, soNgayDanhGiaTieuHao: 30, soNgayNhacLenhTon: 3 }, 403);
    await t.prisma.appSetting.upsert({ where: { key: 'mayThiCong' }, create: { key: 'mayThiCong', value: { danhMucLoaiMay: ['Máy đào', 'Máy lu', 'Cần cẩu', 'Ô tô tự đổ', 'Trạm phát điện', type] } }, update: { value: { danhMucLoaiMay: ['Máy đào', 'Máy lu', 'Cần cẩu', 'Ô tô tự đổ', 'Trạm phát điện', type] } } });
    const m1 = await call('post', equipmentDept, '/may', machineBody({ loaiMay: type }), 201);
    const m2 = await call('post', equipmentDept, '/may', machineBody({ loaiMay: type }), 201);
    await call('post', equipmentDept, '/bao-duong', { loaiMay: type, ten: 'Thay lọc gió', chuKyNgay: 7, lanGanNhatNgay: '2026-01-01' }, 400); // theo loại không ghi lần làm gần nhất
    const byType = await call('post', equipmentDept, '/bao-duong', { loaiMay: type, ten: 'Thay lọc gió', chuKyNgay: 7 }, 201);
    expect(await t.prisma.workOrder.count({ where: { planId: byType.id } })).toBe(0);
    await t.prisma.maintenancePlan.update({ where: { id: byType.id }, data: { createdAt: new Date(Date.now() - 10 * 86_400_000) } });
    expect((await call('post', equipmentDept, '/bao-duong/quet', {}, 201)).soLenhMoi).toBe(2);
    expect((await call('post', equipmentDept, '/bao-duong/quet', {}, 201)).soLenhMoi).toBe(0);
    expect((await t.prisma.workOrder.findMany({ where: { planId: byType.id } })).map((o) => o.machineId).sort()).toEqual([m1.id, m2.id].sort());
    // Chỉ mục duy nhất ở cơ sở dữ liệu chặn lệnh mở thứ hai cho cùng kế hoạch × máy.
    await expect(t.prisma.workOrder.create({ data: { seq: 999_999, number: uniq('LSC-X'), machineId: m1.id, kind: 'BAO_DUONG', planId: byType.id, description: 'x', severity: 'VAN_CHAY' } })).rejects.toThrow();
  });

  it('bài 9: báo hỏng mức dừng máy chuyển máy sang HONG; xong về đúng trạng thái trước (đang làm); thời gian dừng máy tính từ lúc báo đến lúc xong; lệnh tồn quá 3 ngày thì nhắc', async () => {
    const machine = await call('post', equipmentDept, '/may', machineBody(), 201);
    await call('patch', equipmentDept, `/may/${machine.id}`, { trangThai: 'DANG_LAM' }, 200);
    const outsider = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: await createProject(t.prisma, 'Dự án ngoài giả lập (M13-5)') }]);
    await call('post', outsider, '/lenh-sua-chua', { mayId: machine.id, duAnId: projectId, moTa: 'Gãy răng gầu (giả lập)', mucDo: 'DUNG_MAY' }, 403);
    await call('post', foreman, '/lenh-sua-chua', { mayId: machine.id, moTa: 'Gãy răng gầu (giả lập)', mucDo: 'DUNG_MAY' }, 403); // phải chọn dự án
    const order = await call('post', foreman, '/lenh-sua-chua', { mayId: machine.id, duAnId: projectId, moTa: 'Gãy răng gầu (giả lập)', mucDo: 'DUNG_MAY' }, 201);
    expect(order).toMatchObject({ loai: 'SUA_CHUA', mucDo: 'DUNG_MAY', trangThai: 'MOI', dangDungMay: true, duAnId: projectId });
    expect(order.soLenh).toMatch(/^LSC-\d{5}$/);
    expect((await t.prisma.machine.findUniqueOrThrow({ where: { id: machine.id } })).status).toBe('HONG');
    // Người ngoài dự án không thấy lệnh.
    await call('get', outsider, `/lenh-sua-chua/${order.id}`, undefined, 404);

    // Lệnh mới quá 3 ngày chưa duyệt: nhắc.
    await t.prisma.workOrder.update({ where: { id: order.id }, data: { statusChangedAt: new Date(Date.now() - 5 * 86_400_000) } });
    const today = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
    expect((await board(equipmentDept, today)).filter((i) => i.id === order.id).map((i) => i.moTa)).toEqual([`Lệnh sửa chữa ${order.soLenh} của máy ${machine.ma} – ${machine.ten} chưa được duyệt quá 3 ngày`]);

    await call('post', equipmentDept, `/lenh-sua-chua/${order.id}/chuyen`, { trangThai: 'DA_DUYET' }, 201);
    await call('post', equipmentDept, `/lenh-sua-chua/${order.id}/chuyen`, { trangThai: 'DANG_SUA', chiPhiNgoai: '2500000', soChungTuChiPhi: 'HĐ-SC-GL-01' }, 201);
    expect((await t.prisma.machine.findUniqueOrThrow({ where: { id: machine.id } })).status).toBe('DANG_SUA');
    // Giả lập đã báo hỏng 3 giờ trước.
    await t.prisma.workOrder.update({ where: { id: order.id }, data: { downtimeFrom: new Date(Date.now() - 3 * 3600 * 1000) } });
    const done = await call('post', equipmentDept, `/lenh-sua-chua/${order.id}/chuyen`, { trangThai: 'XONG', ketQua: 'Thay răng gầu (giả lập)', soDongHo: '500' }, 201);
    expect(done.phutDungMay).toBeGreaterThanOrEqual(179);
    expect(done.phutDungMay).toBeLessThanOrEqual(181);
    expect(done.dangDungMay).toBe(false);
    expect((await t.prisma.machine.findUniqueOrThrow({ where: { id: machine.id } })).status).toBe('DANG_LAM');
    // Chi phí ngoài: chỉ người có đơn giá nội bộ xem được.
    expect(done.chiPhiNgoai).toBeNull();
    expect((await call('get', accountant, `/lenh-sua-chua/${order.id}`, undefined, 200)).chiPhiNgoai).toBe('2500000');
    await call('post', equipmentDept, `/lenh-sua-chua/${order.id}/chuyen`, { trangThai: 'DONG' }, 201);
    await call('post', equipmentDept, `/lenh-sua-chua/${order.id}/chuyen`, { trangThai: 'DANG_SUA' }, 409);

    // Hai lệnh dừng máy cùng lúc: hủy một lệnh, máy vẫn hỏng vì lệnh kia còn mở.
    const first = await call('post', foreman, '/lenh-sua-chua', { mayId: machine.id, duAnId: projectId, moTa: 'Hỏng bơm (giả lập)', mucDo: 'DUNG_MAY' }, 201);
    const second = await call('post', foreman, '/lenh-sua-chua', { mayId: machine.id, duAnId: projectId, moTa: 'Báo trùng (giả lập)', mucDo: 'DUNG_MAY' }, 201);
    await call('post', equipmentDept, `/lenh-sua-chua/${second.id}/chuyen`, { trangThai: 'HUY', ghiChu: 'Báo trùng' }, 201);
    expect((await t.prisma.machine.findUniqueOrThrow({ where: { id: machine.id } })).status).toBe('HONG');
    await call('post', equipmentDept, `/lenh-sua-chua/${first.id}/chuyen`, { trangThai: 'HUY' }, 201);
    expect((await t.prisma.machine.findUniqueOrThrow({ where: { id: machine.id } })).status).toBe('DANG_LAM');
    const list = await call('get', chief, `/lenh-sua-chua?mayId=${machine.id}&trangThai=HUY`, undefined, 200);
    expect(list.map((o: { id: string }) => o.id).sort()).toEqual([first.id, second.id].sort());
  });
});
