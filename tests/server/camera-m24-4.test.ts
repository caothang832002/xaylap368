// M24-4 (docs/57 mục 3.3, 4.4, 4.6; kiểm thử M24 số 7, 8, 9, 12 phần đối chiếu, 14 phần đối chiếu): đối chiếu camera — xe – kho,
// người – chấm công, máy – ca máy. Chỉ cảnh báo; không sửa chứng từ nguồn. Mọi dữ liệu là dữ liệu giả, không có camera thật.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CAMERA_CONFIG, cameraConfig } from '../../app/server/src/camera/camera-config.js';
import { generateCameraKey } from '../../app/server/src/camera/camera-keys.js';
import {
  cameraIdleNote,
  clockMinutes,
  decideRecon,
  evaluateDiff,
  lossIntervals,
  lostWorkingMinutes,
  reconcileProjectDay,
  shiftCovers,
} from '../../app/server/src/camera/camera-reconcile.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const MIN = 60_000;

describe('M24-4: ngưỡng kép và quyết định đối chiếu (không cần cơ sở dữ liệu)', () => {
  it('số 7 (khung): chỉ vượt CẢ ngưỡng tuyệt đối LẪN tỷ lệ mới là lệch; vượt một ngưỡng thì khớp', () => {
    const { luot, tyLeBp } = DEFAULT_CAMERA_CONFIG.nguongLechXe;
    expect([luot, tyLeBp]).toEqual([2, 2000]);
    expect(evaluateDiff(10, 7, luot, tyLeBp).exceeded).toBe(true); // lệch 3 lượt, 30%
    expect(evaluateDiff(100, 99, luot, tyLeBp).exceeded).toBe(false); // lệch 1 lượt: dưới ngưỡng tuyệt đối
    expect(evaluateDiff(100, 97, luot, tyLeBp).exceeded).toBe(false); // lệch 3 lượt nhưng chỉ 3%: dưới ngưỡng tỷ lệ
    expect(evaluateDiff(3, 1, luot, tyLeBp).exceeded).toBe(true); // lệch 2 lượt, 66%
    expect(evaluateDiff(5, 5, 0, 0).exceeded).toBe(false); // hai số bằng nhau không bao giờ lệch
  });

  it('tỷ lệ lệch tính theo phần vạn so với số lớn hơn, làm tròn xuống, không chia cho 0', () => {
    expect(evaluateDiff(10, 7, 0, 0)).toMatchObject({ diffAbs: 3, diffBp: 3000 });
    expect(evaluateDiff(7, 10, 0, 0)).toMatchObject({ diffAbs: 3, diffBp: 3000 });
    expect(evaluateDiff(0, 0, 0, 0)).toMatchObject({ diffAbs: 0, diffBp: 0, exceeded: false });
    expect(evaluateDiff(1, 3, 0, 0).diffBp).toBe(6666);
  });

  it('số 8 (khung): camera không phủ hết khu làm việc thì BO_QUA dù lệch lớn; phủ hết và vượt ngưỡng thì CHO_XEM', () => {
    const { nguoi, tyLeBp } = DEFAULT_CAMERA_CONFIG.nguongLechNguoi;
    expect([nguoi, tyLeBp]).toEqual([5, 2500]);
    const partial = decideRecon({ camera: 30, system: 10, minAbs: nguoi, minBp: tyLeBp, cameraCoversAll: false });
    expect(partial).toMatchObject({ status: 'BO_QUA', autoReason: 'CAMERA_KHONG_PHU_HET', exceeded: false });
    expect(partial.diffAbs).toBe(20); // vẫn hiện hai số để tham khảo
    expect(decideRecon({ camera: 30, system: 10, minAbs: nguoi, minBp: tyLeBp, cameraCoversAll: true }).status).toBe('CHO_XEM');
    expect(decideRecon({ camera: 12, system: 10, minAbs: nguoi, minBp: tyLeBp, cameraCoversAll: true }).status).toBe('KHOP');
  });

  it('số 9 (khung): chưa có số liệu hệ thống thì BO_QUA ghi rõ, không phải lệch', () => {
    const d = decideRecon({ camera: 120, system: null, minAbs: 60, minBp: 2500 });
    expect(d).toMatchObject({ status: 'BO_QUA', autoReason: 'CHUA_CO_SO_LIEU_HE_THONG', exceeded: false });
  });

  it('số 14 (khung): mất tín hiệu quá 25% giờ làm việc thì BO_QUA; đúng 25% thì chưa', () => {
    expect(DEFAULT_CAMERA_CONFIG.matTinHieuBoQuaBp).toBe(2500);
    expect(decideRecon({ camera: 10, system: 1, minAbs: 2, minBp: 2000, lostBp: 2501, lostLimitBp: 2500 }).autoReason).toBe('MAT_TIN_HIEU_QUA_NGUONG');
    expect(decideRecon({ camera: 10, system: 1, minAbs: 2, minBp: 2000, lostBp: 2500, lostLimitBp: 2500 }).status).toBe('CHO_XEM');
  });

  it('ca làm việc bao trùm khung giờ, kể cả ca đêm vắt qua nửa đêm', () => {
    expect(shiftCovers('06:00', '14:00', clockMinutes('08:30'))).toBe(true);
    expect(shiftCovers('06:00', '14:00', clockMinutes('14:30'))).toBe(false);
    expect(shiftCovers('14:00', '22:00', clockMinutes('14:30'))).toBe(true);
    expect(shiftCovers('22:00', '06:00', clockMinutes('23:30'))).toBe(true);
    expect(shiftCovers('22:00', '06:00', clockMinutes('05:00'))).toBe(true);
    expect(shiftCovers('22:00', '06:00', clockMinutes('10:00'))).toBe(false);
  });

  it('số 14 (khung): khoảng mất tín hiệu ghép từ các lần đổi trạng thái và chỉ tính giờ làm việc', () => {
    const dayStart = new Date('2026-11-19T17:00:00Z'); // nửa đêm giờ Việt Nam ngày 20/11
    const to = new Date(dayStart.getTime() + 24 * 60 * MIN);
    // mất 08:00 (VN) đến 10:00, rồi mất lại 16:00 đến hết ngày
    const at = (h: number) => new Date(dayStart.getTime() + h * 60 * MIN);
    const intervals = lossIntervals(
      [
        { at: at(8), to: 'MAT' },
        { at: at(10), to: 'CO' },
        { at: at(16), to: 'MAT' },
      ],
      dayStart,
      to,
    );
    expect(intervals).toHaveLength(2);
    expect(lostWorkingMinutes(intervals, dayStart, { tu: '06:00', den: '18:00' })).toBe(120 + 120); // 16–18 giờ trong giờ làm việc
    // đã mất từ trước đầu ngày và có lại lúc 07:00
    const carried = lossIntervals([{ at: at(7), to: 'CO' }], dayStart, to, true);
    expect(lostWorkingMinutes(carried, dayStart, { tu: '06:00', den: '18:00' })).toBe(60);
  });

  it('ngưỡng, cửa sổ đếm người, hạn tính lại và giờ chạy đối chiếu là cấu hình, không viết cứng', () => {
    expect(DEFAULT_CAMERA_CONFIG.nguongLechGioMay).toEqual({ phut: 60, tyLeBp: 2500 });
    expect(DEFAULT_CAMERA_CONFIG.cuaSoDemNguoiPhut).toBe(15);
    expect(DEFAULT_CAMERA_CONFIG.doiChieuTinhLaiNgay).toBe(7);
    expect(DEFAULT_CAMERA_CONFIG.gioChayDoiChieu).toBe('21:00');
  });
});

describe.skipIf(!hasDatabase)('M24-4: đối chiếu camera với chứng từ nguồn', () => {
  let ctx: TestApp;
  let analyzerId: string;
  let projectA: string;
  let projectB: string;
  let admin: TestUser;
  let chiefA: TestUser;
  let chiefB: TestUser;
  let storekeeperA: TestUser;
  let outsider: TestUser;
  let seq = 0;
  let plantWarehouseId: string;

  // Ngày đối chiếu; mỗi bài dùng dự án riêng nên không lẫn số.
  const DAY = '2026-11-20';
  const dayDate = new Date(`${DAY}T00:00:00.000Z`);
  const vnMidnight = new Date(`${DAY}T00:00:00+07:00`).getTime();
  const at = (clock: string) => new Date(vnMidnight + clockMinutes(clock) * MIN);

  async function newProject() {
    return createProject(ctx.prisma, uniq('Dự án đối chiếu camera'));
  }
  async function makeCamera(projectId: string, over: { purposes?: ('CONG_RA_VAO' | 'DEM_NGUOI' | 'MAY_THI_CONG')[]; coversWholeSite?: boolean } = {}) {
    return ctx.prisma.camera.create({
      data: {
        code: uniq('CAM'),
        name: 'Camera giả lập M24-4',
        analyzerId,
        channelNo: 1,
        purposes: over.purposes ?? ['CONG_RA_VAO'],
        coversWholeSite: over.coversWholeSite ?? false,
        periods: { create: [{ projectId, fromDate: new Date('2020-01-01') }] },
      },
    });
  }
  async function makeZone(cameraId: string, kind: 'VACH_CONG' | 'VUNG_LAM_VIEC' | 'VUNG_MAY', extra: { vehicleTypes?: string[]; machineId?: string; machineType?: string } = {}) {
    return ctx.prisma.cameraZone.create({
      data: { zoneKey: randomUUID(), version: 1, cameraId, name: `Vùng ${kind}`, kind, geometry: { diem: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }, vehicleTypes: extra.vehicleTypes ?? [], machineId: extra.machineId ?? null, machineType: extra.machineType ?? null },
    });
  }
  async function hourly(projectId: string, cameraId: string, zoneKey: string, hour: string, vehicleType: string, value: number) {
    await ctx.prisma.cameraHourlyCount.create({ data: { projectId, cameraId, zoneKey, hourStart: at(hour), metric: 'XE_VAO', vehicleType, value } });
  }
  async function people(projectId: string, cameraId: string, zone: { zoneKey: string; version: number }, clock: string, soNguoi: number) {
    seq += 1;
    await ctx.prisma.cameraEvent.create({
      data: { eventKey: `nguoi-${seq}-${randomUUID()}`, analyzerId, cameraId, projectId, kind: 'DEM_NGUOI', startedAt: at(clock), endedAt: at(clock), sentAt: at(clock), zoneKey: zone.zoneKey, zoneVersion: zone.version, data: { soNguoi }, source: 'GIA_LAP', status: 'DA_TONG_HOP' },
    });
  }
  async function warehouse(projectId: string | null) {
    return ctx.prisma.warehouse.create({ data: { code: uniq('KHO'), name: 'Kho giả lập M24-4', kind: projectId ? 'CONG_TRINH' : 'CONG_TY', projectId } });
  }
  let voucherSeq = 0;
  async function voucher(warehouseId: string, projectId: string, status: 'NHAP' | 'DA_GHI_SO') {
    voucherSeq += 1;
    return ctx.prisma.stockVoucher.create({ data: { projectId, warehouseId, kind: 'PHIEU_NHAP', seq: voucherSeq, number: uniq('PN'), status, date: dayDate } });
  }
  async function machine(machineType = 'May-dao') {
    return ctx.prisma.machine.create({ data: { code: uniq('M'), name: 'Máy giả lập M24-4', machineType, ownership: 'CUA_368' } });
  }
  async function timesheet(projectId: string, over: { status?: 'DA_DUYET' | 'NHAP'; shiftCode?: string; workers?: number; machineId?: string; runMinutes?: number } = {}) {
    const crew = await ctx.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ giả lập', kind: 'CUA_368', costMode: 'THEO_CONG' } });
    const workerIds: string[] = [];
    for (let i = 0; i < (over.workers ?? 0); i += 1) {
      const w = await ctx.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân giả lập', trade: 'Thợ', kind: 'BIEN_CHE' } });
      workerIds.push(w.id);
    }
    return ctx.prisma.timesheet.create({
      data: {
        projectId,
        date: dayDate,
        shift: 'CA_NGAY',
        shiftCode: over.shiftCode ?? 'CA_1',
        crewId: crew.id,
        authorId: admin.id,
        status: over.status ?? 'DA_DUYET',
        syncKey: randomUUID(),
        workers: { create: workerIds.map((workerId) => ({ projectId, workerId, attendance: 'CO_MAT' as const })) },
        machineLines: over.machineId ? { create: [{ projectId, machineId: over.machineId, runMinutes: over.runMinutes ?? 0 }] } : undefined,
      },
    });
  }
  async function segment(projectId: string, cameraId: string, zoneKey: string, machineId: string, fromClock: string, toClock: string, state = 'CHAY') {
    await ctx.prisma.cameraMachineSegment.create({ data: { projectId, cameraId, zoneKey, machineId, fromAt: at(fromClock), toAt: at(toClock), state } });
  }
  const rowsOf = (projectId: string, kind: 'XE_KHO' | 'NGUOI_CHAM_CONG' | 'MAY_CA_MAY') => ctx.prisma.cameraReconciliation.findMany({ where: { projectId, kind }, orderBy: { subjectKey: 'asc' } });

  beforeAll(async () => {
    ctx = await createTestApp();
    projectA = await newProject();
    projectB = await newProject();
    const key = generateCameraKey();
    analyzerId = (await ctx.prisma.cameraAnalyzer.create({ data: { code: uniq('MPT'), name: 'Máy giả lập M24-4', keyHash: key.keyHash, keyPrefix: key.keyPrefix } })).id;
    plantWarehouseId = (await warehouse(null)).id;
    admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    chiefA = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    chiefB = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectB }]);
    storekeeperA = await createUser(ctx.prisma, [{ role: 'THU_KHO', projectId: projectA }]);
    outsider = await createUser(ctx.prisma, [{ role: 'THAU_PHU', projectId: projectA }]);
  });
  afterAll(async () => {
    await ctx?.close();
  });

  // ------------------------------------------------------------------------------------------------ số 7: xe – kho
  it('số 7: xe – kho chỉ đếm loại xe được chọn ở vạch cổng; số hệ thống = phiếu nhập ghi sổ + vé giao đã nhận + chuyến xe, không đếm trùng chuyến đã gắn vé', async () => {
    const project = await newProject();
    const camera = await makeCamera(project);
    const gate = await makeZone(camera.id, 'VACH_CONG', { vehicleTypes: ['XE_TAI_BEN', 'XE_BON_BE_TONG'] });
    await hourly(project, camera.id, gate.zoneKey, '09:00', 'XE_TAI_BEN', 6);
    await hourly(project, camera.id, gate.zoneKey, '10:00', 'XE_BON_BE_TONG', 3);
    await hourly(project, camera.id, gate.zoneKey, '10:00', 'XE_CON', 9); // loại xe không được chọn: không tính
    const wh = await warehouse(project);
    await voucher(wh.id, project, 'DA_GHI_SO');
    await voucher(wh.id, project, 'DA_GHI_SO');
    await voucher(wh.id, project, 'NHAP'); // chưa ghi sổ: không tính
    const plant = await ctx.prisma.mixingPlant.create({ data: { code: uniq('TRAM'), name: 'Trạm giả lập', productKind: 'BE_TONG_XI_MANG', warehouseId: plantWarehouseId } });
    const ticket = await ctx.prisma.deliveryTicket.create({
      data: { plantId: plant.id, number: uniq('VE'), designCode: 'M300', unit: 'M3', departedAt: at('09:00'), issueDay: dayDate, projectId: project, quantity: 6, status: 'DA_NHAN', receivedDay: dayDate },
    });
    const truck = await machine('Xe-ben');
    const from = await ctx.prisma.haulLocation.create({ data: { code: uniq('DD'), name: 'Mỏ giả lập', kind: 'MO' } });
    const to = await ctx.prisma.haulLocation.create({ data: { code: uniq('DD'), name: 'Công trường giả lập', kind: 'CONG_TRUONG', projectId: project } });
    const trip = (deliveryTicketId: string | null) =>
      ctx.prisma.haulTrip.create({ data: { vehicleMachineId: truck.id, tripDate: dayDate, fromLocationId: from.id, toLocationId: to.id, method: 'THUNG_XE', quantity: 1, unit: 'M3', status: 'DA_XAC_NHAN', projectId: project, deliveryTicketId } });
    await trip(ticket.id); // đã gắn vé đã đếm: chỉ đếm một lần
    await trip(null); // chuyến riêng: tính
    const before = { vouchers: await ctx.prisma.stockVoucher.findMany({ where: { projectId: project }, orderBy: { number: 'asc' } }), ticket };

    await reconcileProjectDay(ctx.prisma, project, dayDate);
    const [row] = await rowsOf(project, 'XE_KHO');
    expect(row).toMatchObject({ cameraValue: 9, systemValue: 4, diffAbs: 5, exceeded: true, status: 'CHO_XEM' }); // 2 phiếu + 1 vé + 1 chuyến riêng
    const details = row!.details as { theoCong: { soLuot: number }[]; chungTuNguon: { phieuNhapKho: unknown[]; veGiao: unknown[]; chuyenXe: unknown[] } };
    expect(details.theoCong).toHaveLength(1);
    expect(details.chungTuNguon.phieuNhapKho).toHaveLength(2);
    expect(details.chungTuNguon.veGiao).toHaveLength(1);
    expect(details.chungTuNguon.chuyenXe).toHaveLength(1);

    // Không sửa chứng từ nguồn nào.
    expect(await ctx.prisma.stockVoucher.findMany({ where: { projectId: project }, orderBy: { number: 'asc' } })).toEqual(before.vouchers);
    expect(await ctx.prisma.deliveryTicket.findUniqueOrThrow({ where: { id: ticket.id } })).toEqual(before.ticket);
  });

  it('số 7: lệch chỉ một ngưỡng thì KHOP; xe chưa có phiếu nào vẫn là lệch cần xem, không phải kết luận', async () => {
    const project = await newProject();
    const camera = await makeCamera(project);
    const gate = await makeZone(camera.id, 'VACH_CONG');
    await hourly(project, camera.id, gate.zoneKey, '09:00', 'XE_TAI_BEN', 100); // vạch không khai loại xe: dùng danh sách mặc định của cấu hình
    const wh = await warehouse(project);
    for (let i = 0; i < 97; i += 1) await voucher(wh.id, project, 'DA_GHI_SO'); // lệch 3 lượt = 3%: vượt ngưỡng tuyệt đối, chưa vượt tỷ lệ
    await reconcileProjectDay(ctx.prisma, project, dayDate);
    const [row] = await rowsOf(project, 'XE_KHO');
    expect(row).toMatchObject({ cameraValue: 100, systemValue: 97, diffAbs: 3, diffBp: 300, exceeded: false, status: 'KHOP' });

    const empty = await newProject();
    const cam2 = await makeCamera(empty);
    const gate2 = await makeZone(cam2.id, 'VACH_CONG');
    await hourly(empty, cam2.id, gate2.zoneKey, '09:00', 'XE_TAI_BEN', 4);
    await reconcileProjectDay(ctx.prisma, empty, dayDate);
    const [none] = await rowsOf(empty, 'XE_KHO');
    expect(none).toMatchObject({ cameraValue: 4, systemValue: 0, status: 'CHO_XEM' });
    expect((none!.details as { nhan: string }).nhan).toContain('không phải kết luận');
  });

  it('tính lại cùng số liệu không tạo dòng thứ hai và không đổi kết quả', async () => {
    const project = await newProject();
    const camera = await makeCamera(project);
    const gate = await makeZone(camera.id, 'VACH_CONG');
    await hourly(project, camera.id, gate.zoneKey, '09:00', 'XE_TAI_BEN', 8);
    const first = await reconcileProjectDay(ctx.prisma, project, dayDate);
    const second = await reconcileProjectDay(ctx.prisma, project, dayDate);
    expect(second).toEqual(first);
    expect(await rowsOf(project, 'XE_KHO')).toHaveLength(1);
  });

  // ------------------------------------------------------------------------------------------- số 8: người – chấm công
  it('số 8: camera không phủ toàn bộ khu làm việc thì chỉ hiện hai số để tham khảo (BO_QUA), không cảnh báo', async () => {
    const project = await newProject();
    const camera = await makeCamera(project, { purposes: ['DEM_NGUOI'], coversWholeSite: false });
    const zone = await makeZone(camera.id, 'VUNG_LAM_VIEC');
    await people(project, camera.id, zone, '10:00', 30);
    await timesheet(project, { workers: 10 });
    await reconcileProjectDay(ctx.prisma, project, dayDate);
    const row = (await rowsOf(project, 'NGUOI_CHAM_CONG')).find((r) => r.subjectKey === '10:00')!;
    expect(row).toMatchObject({ cameraValue: 30, systemValue: 10, status: 'BO_QUA', autoReason: 'CAMERA_KHONG_PHU_HET', exceeded: false });
  });

  it('số 8: camera phủ toàn bộ và lệch vượt ngưỡng thì CHO_XEM; số hệ thống chỉ lấy thẻ đã duyệt; lấy số lớn nhất quanh mốc', async () => {
    const project = await newProject();
    const camera = await makeCamera(project, { purposes: ['DEM_NGUOI'], coversWholeSite: true });
    const zone = await makeZone(camera.id, 'VUNG_LAM_VIEC');
    await people(project, camera.id, zone, '09:56', 18);
    await people(project, camera.id, zone, '10:03', 25); // cùng cửa sổ 15 phút quanh 10:00: lấy số lớn nhất
    await people(project, camera.id, zone, '10:20', 99); // ngoài cửa sổ
    await timesheet(project, { workers: 12 });
    await timesheet(project, { status: 'NHAP', workers: 50 }); // chưa duyệt: không tính
    await timesheet(project, { shiftCode: 'CA_2', workers: 40 }); // ca 2 (14–22) không bao trùm 10:00: không tính
    await reconcileProjectDay(ctx.prisma, project, dayDate);
    const row = (await rowsOf(project, 'NGUOI_CHAM_CONG')).find((r) => r.subjectKey === '10:00')!;
    expect(row).toMatchObject({ cameraValue: 25, systemValue: 12, diffAbs: 13, status: 'CHO_XEM', exceeded: true });
    expect((row.details as { nhan: string }).nhan).toContain('cán bộ');
  });

  it('số 8/9: chưa có thẻ chấm công đã duyệt nào bao trùm khung giờ thì "chưa có số liệu hệ thống", không báo lệch', async () => {
    const project = await newProject();
    const camera = await makeCamera(project, { purposes: ['DEM_NGUOI'], coversWholeSite: true });
    const zone = await makeZone(camera.id, 'VUNG_LAM_VIEC');
    await people(project, camera.id, zone, '10:00', 30);
    await timesheet(project, { status: 'NHAP', workers: 30 });
    await reconcileProjectDay(ctx.prisma, project, dayDate);
    const row = (await rowsOf(project, 'NGUOI_CHAM_CONG'))[0]!;
    expect(row).toMatchObject({ systemValue: null, status: 'BO_QUA', autoReason: 'CHUA_CO_SO_LIEU_HE_THONG' });
  });

  // ----------------------------------------------------------------------------------------------- số 9: máy – ca máy
  it('số 9: giờ chạy theo camera cộng các đoạn CHAY; vượt cả hai ngưỡng thì CHO_XEM; lệch nhỏ thì KHOP; không sửa thẻ chấm công', async () => {
    const project = await newProject();
    const camera = await makeCamera(project, { purposes: ['MAY_THI_CONG'] });
    const m1 = await machine();
    const m2 = await machine();
    const z1 = await makeZone(camera.id, 'VUNG_MAY', { machineId: m1.id });
    const z2 = await makeZone(camera.id, 'VUNG_MAY', { machineId: m2.id });
    await segment(project, camera.id, z1.zoneKey, m1.id, '07:00', '11:00'); // 240 phút
    await segment(project, camera.id, z1.zoneKey, m1.id, '13:00', '15:00'); // + 120 = 360
    await segment(project, camera.id, z1.zoneKey, m1.id, '15:00', '17:00', 'DUNG_YEN'); // không tính
    await segment(project, camera.id, z2.zoneKey, m2.id, '07:00', '12:00'); // 300
    await timesheet(project, { machineId: m1.id, runMinutes: 180 }); // lệch 180 phút = 50%
    await timesheet(project, { machineId: m2.id, runMinutes: 270 }); // lệch 30 phút: dưới ngưỡng 60 phút
    const sheet = await ctx.prisma.timesheetMachineLine.findMany({ where: { projectId: project }, orderBy: { runMinutes: 'asc' } });

    await reconcileProjectDay(ctx.prisma, project, dayDate);
    const rows = await rowsOf(project, 'MAY_CA_MAY');
    const r1 = rows.find((r) => r.subjectKey === m1.id)!;
    const r2 = rows.find((r) => r.subjectKey === m2.id)!;
    expect(r1).toMatchObject({ cameraValue: 360, systemValue: 180, diffAbs: 180, diffBp: 5000, status: 'CHO_XEM' });
    expect(r2).toMatchObject({ cameraValue: 300, systemValue: 270, status: 'KHOP' });
    expect(await ctx.prisma.timesheetMachineLine.findMany({ where: { projectId: project }, orderBy: { runMinutes: 'asc' } })).toEqual(sheet);
  });

  it('số 9: loại máy chỉ được ghép khi ngày đó dự án có đúng một máy loại đó được điều động; chưa có thẻ chấm công thì "chưa có số liệu hệ thống"', async () => {
    const project = await newProject();
    const camera = await makeCamera(project, { purposes: ['MAY_THI_CONG'] });
    const only = await machine('Loai-duy-nhat');
    const twinA = await machine('Loai-hai-may');
    const twinB = await machine('Loai-hai-may');
    for (const m of [only, twinA, twinB]) await ctx.prisma.resourceAssignment.create({ data: { projectId: project, kind: 'MAY', machineId: m.id, fromDate: new Date('2026-11-01'), status: 'XAC_NHAN' } });
    const zOnly = await makeZone(camera.id, 'VUNG_MAY', { machineType: 'Loai-duy-nhat' });
    const zTwin = await makeZone(camera.id, 'VUNG_MAY', { machineType: 'Loai-hai-may' });
    const seg = (zoneKey: string, machineType: string) => ctx.prisma.cameraMachineSegment.create({ data: { projectId: project, cameraId: camera.id, zoneKey, machineType, fromAt: at('07:00'), toAt: at('09:00'), state: 'CHAY' } });
    await seg(zOnly.zoneKey, 'Loai-duy-nhat');
    await seg(zTwin.zoneKey, 'Loai-hai-may');
    await reconcileProjectDay(ctx.prisma, project, dayDate);
    const rows = await rowsOf(project, 'MAY_CA_MAY');
    expect(rows).toHaveLength(1); // loại có hai máy: không biết máy nào, không đối chiếu
    expect(rows[0]).toMatchObject({ subjectKey: only.id, cameraValue: 120, systemValue: null, status: 'BO_QUA', autoReason: 'CHUA_CO_SO_LIEU_HE_THONG' });
  });

  it('số 9: máy thuê nằm không — thêm ghi chú camera vào cảnh báo nằm không của M13, không tạo cảnh báo thứ hai', async () => {
    const project = await newProject();
    const camera = await makeCamera(project, { purposes: ['MAY_THI_CONG'] });
    const idle = await machine();
    const busy = await machine();
    const unseen = await machine();
    await makeZone(camera.id, 'VUNG_MAY', { machineId: idle.id });
    const zBusy = await makeZone(camera.id, 'VUNG_MAY', { machineId: busy.id });
    await segment(project, camera.id, zBusy.zoneKey, busy.id, '08:00', '10:00');
    const from = new Date('2026-11-15T00:00:00Z');
    const to = new Date('2026-11-21T00:00:00Z');
    expect(await cameraIdleNote(ctx.prisma, idle.id, from, to)).toContain('camera cũng thấy máy nằm không');
    expect(await cameraIdleNote(ctx.prisma, busy.id, from, to)).toBeNull(); // camera thấy máy chạy
    expect(await cameraIdleNote(ctx.prisma, unseen.id, from, to)).toBeNull(); // camera không nhìn thấy máy này
  });

  // ------------------------------------------------------------------------------------------ số 14: mất tín hiệu
  it('số 14: camera mất tín hiệu quá 25% giờ làm việc thì đối chiếu ngày đó chuyển BO_QUA kèm khoảng mất tín hiệu; đúng ngưỡng thì chưa', async () => {
    const lossy = await newProject();
    const cam = await makeCamera(lossy);
    const gate = await makeZone(cam.id, 'VACH_CONG');
    await hourly(lossy, cam.id, gate.zoneKey, '09:00', 'XE_TAI_BEN', 10);
    // giờ làm việc 06:00–18:00 = 720 phút; mất 08:00–11:30 = 210 phút = 29,2%
    await ctx.prisma.cameraSignalLog.createMany({
      data: [
        { subjectType: 'CAMERA', subjectId: cam.id, fromStatus: 'HOAT_DONG', toStatus: 'MAT_TIN_HIEU', at: at('08:00') },
        { subjectType: 'CAMERA', subjectId: cam.id, fromStatus: 'MAT_TIN_HIEU', toStatus: 'HOAT_DONG', at: at('11:30') },
      ],
    });
    await reconcileProjectDay(ctx.prisma, lossy, dayDate);
    const [row] = await rowsOf(lossy, 'XE_KHO');
    expect(row).toMatchObject({ status: 'BO_QUA', autoReason: 'MAT_TIN_HIEU_QUA_NGUONG' });
    const loss = (row!.details as { matTinHieu: { phutMat: number; khoang: unknown[] }[] }).matTinHieu;
    expect(loss[0]).toMatchObject({ phutMat: 210 });
    expect(loss[0]!.khoang).toHaveLength(1);

    const mild = await newProject();
    const cam2 = await makeCamera(mild);
    const gate2 = await makeZone(cam2.id, 'VACH_CONG');
    await hourly(mild, cam2.id, gate2.zoneKey, '09:00', 'XE_TAI_BEN', 10);
    await ctx.prisma.cameraSignalLog.createMany({
      data: [
        { subjectType: 'CAMERA', subjectId: cam2.id, fromStatus: 'HOAT_DONG', toStatus: 'MAT_TIN_HIEU', at: at('08:00') },
        { subjectType: 'CAMERA', subjectId: cam2.id, fromStatus: 'MAT_TIN_HIEU', toStatus: 'HOAT_DONG', at: at('11:00') }, // đúng 180 phút = 25%
      ],
    });
    await reconcileProjectDay(ctx.prisma, mild, dayDate);
    expect((await rowsOf(mild, 'XE_KHO'))[0]).toMatchObject({ status: 'CHO_XEM', autoReason: null });
  });

  // ------------------------------------------------------------------------------ giải thích, bỏ qua, tính lại, quyền
  async function pendingRow(project: string, cameraValue = 9) {
    const camera = await makeCamera(project);
    const gate = await makeZone(camera.id, 'VACH_CONG');
    await hourly(project, camera.id, gate.zoneKey, '09:00', 'XE_TAI_BEN', cameraValue);
    await reconcileProjectDay(ctx.prisma, project, dayDate);
    return { row: (await rowsOf(project, 'XE_KHO'))[0]!, camera, gate };
  }

  it('số 12: chỉ người có CAMERA_DOI_CHIEU_XU_LY của dự án giải thích được; lý do phải nằm trong danh mục cấu hình; "Khác" cần chữ', async () => {
    const { row } = await pendingRow(projectA);
    expect(row.status).toBe('CHO_XEM');
    const reasons = (await cameraConfig(ctx.prisma)).lyDoGiaiThichDoiChieu;
    expect((await api(ctx.app, outsider).post(`/camera/doi-chieu/${row.id}/giai-thich`, { lyDo: reasons[0] })).status).toBe(403);
    expect((await api(ctx.app, chiefB).post(`/camera/doi-chieu/${row.id}/giai-thich`, { lyDo: reasons[0] })).status).toBe(404); // dự án khác: không thấy dòng
    expect((await api(ctx.app, chiefA).post(`/camera/doi-chieu/${row.id}/giai-thich`, { lyDo: 'Lý do tự bịa' })).status).toBe(400);
    expect((await api(ctx.app, chiefA).post(`/camera/doi-chieu/${row.id}/giai-thich`, { lyDo: 'Khác' })).status).toBe(400);
    const ok = await api(ctx.app, storekeeperA).post(`/camera/doi-chieu/${row.id}/giai-thich`, { lyDo: 'Khác', ghiChu: 'Xe chở đá cho nhà thầu bên cạnh' });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ trangThai: 'DA_GIAI_THICH', lyDoGiaiThich: 'Khác: Xe chở đá cho nhà thầu bên cạnh', nguoiXemId: storekeeperA.id });
    const audit = await ctx.prisma.auditLog.findFirst({ where: { entityType: 'CameraReconciliation', entityId: row.id, action: 'GIAI_THICH' } });
    expect(audit).not.toBeNull();
  });

  it('tính lại khi số đổi: dòng đã giải thích giữ lời giải thích và bật "số đã đổi sau khi giải thích"; số không đổi thì không bật', async () => {
    const project = await newProject();
    const { row, camera, gate } = await pendingRow(project);
    await ctx.prisma.cameraReconciliation.update({ where: { id: row.id }, data: { status: 'DA_GIAI_THICH', explanation: 'Camera bị che', explainedById: admin.id, explainedAt: new Date() } });
    await reconcileProjectDay(ctx.prisma, project, dayDate);
    let again = await ctx.prisma.cameraReconciliation.findUniqueOrThrow({ where: { id: row.id } });
    expect(again).toMatchObject({ status: 'DA_GIAI_THICH', explanation: 'Camera bị che', changedAfterExplain: false });
    await hourly(project, camera.id, gate.zoneKey, '14:00', 'XE_TAI_BEN', 5); // sự kiện trễ làm số camera đổi
    await reconcileProjectDay(ctx.prisma, project, dayDate);
    again = await ctx.prisma.cameraReconciliation.findUniqueOrThrow({ where: { id: row.id } });
    expect(again).toMatchObject({ status: 'DA_GIAI_THICH', explanation: 'Camera bị che', cameraValue: 14, changedAfterExplain: true });
  });

  it('bỏ qua một dòng: giữ nguyên khi tính lại; người không có quyền không bỏ qua được', async () => {
    const project = await newProject();
    const { row } = await pendingRow(project);
    const chief = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: project }]);
    const sub = await createUser(ctx.prisma, [{ role: 'THAU_PHU', projectId: project }]);
    expect((await api(ctx.app, sub).post(`/camera/doi-chieu/${row.id}/bo-qua`)).status).toBe(403);
    expect((await api(ctx.app, outsider).post(`/camera/doi-chieu/${row.id}/bo-qua`)).status).toBe(404); // dự án khác: không thấy dòng
    const res = await api(ctx.app, chief).post(`/camera/doi-chieu/${row.id}/bo-qua`);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ trangThai: 'BO_QUA', lyDoTuDong: 'Người kiểm đã bỏ qua' });
    await reconcileProjectDay(ctx.prisma, project, dayDate);
    expect((await ctx.prisma.cameraReconciliation.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('BO_QUA');
  });

  it('số 12: người dự án khác không thấy đối chiếu; người có CAMERA_XEM xem được; tài khoản ngoài không xem được; có nhãn "số camera — tham khảo"', async () => {
    const project = await newProject();
    await pendingRow(project);
    const viewer = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: project }]);
    const res = await api(ctx.app, viewer).get(`/camera/doi-chieu?duAnId=${project}&tuNgay=${DAY}&denNgay=${DAY}`);
    expect(res.status).toBe(200);
    expect(res.body.nhan).toBe('Số camera — tham khảo.');
    expect(res.body.doiChieu).toHaveLength(1);
    expect(res.body.doiChieu[0]).toMatchObject({ loai: 'XE_KHO', soCamera: 9, trangThai: 'CHO_XEM' });
    expect(res.body.tongKet).toMatchObject({ choXem: 1, khop: 0 });
    expect((await api(ctx.app, chiefB).get(`/camera/doi-chieu?duAnId=${project}`)).status).toBe(403);
    expect((await api(ctx.app, outsider).get(`/camera/doi-chieu?duAnId=${projectA}`)).status).toBe(403);
    expect((await api(ctx.app, viewer).get('/camera/doi-chieu')).status).toBe(400);
  });

  it('chạy đối chiếu theo yêu cầu: chỉ người cấu hình camera; tính ra các dòng của ngày', async () => {
    const project = await newProject();
    const camera = await makeCamera(project);
    const gate = await makeZone(camera.id, 'VACH_CONG');
    await hourly(project, camera.id, gate.zoneKey, '09:00', 'XE_TAI_BEN', 3);
    expect((await api(ctx.app, chiefA).post('/camera/doi-chieu/chay', { duAnId: project, ngay: DAY })).status).toBe(403);
    const res = await api(ctx.app, admin).post('/camera/doi-chieu/chay', { duAnId: project, ngay: DAY });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ ngay: DAY, soDong: 1, choXem: 1 });
  });
});
