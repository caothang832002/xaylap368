// M21-8b (docs/54 mục 4.9 gạch cuối; kiểm thử bắt buộc M21 số 14): bảng điều phối M13 có hàng "nhu cầu" theo loại máy và nhân công,
// theo tuần, đọc từ kế hoạch huy động của M21-8 (`buildResourcePlan`). Thiếu tính riêng từng dự án rồi cộng; người xem chỉ thấy dự án
// trong phạm vi của mình. Dữ liệu trong tệp này đều là giả lập (tháng 6/2019).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { boardDemand, type ProjectWeekDemand } from '../../app/server/src/output/resource-plan-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('M21-8b: hàm thuần gộp hàng nhu cầu của bảng điều phối', () => {
  const row = (projectId: string, weekStart: string, workdays: bigint, capW: bigint, machines: [string, bigint][], caps: [string, bigint][]): ProjectWeekDemand => ({
    projectId, weekStart, workdays, capacityWorkdays: capW, machineHours: new Map(machines), capacityMachineHours: new Map(caps),
  });

  it('M21 số 14 (bảng điều phối): thiếu tính riêng từng dự án rồi cộng — dự án thừa máy không bù cho dự án thiếu', () => {
    const r = boardDemand([
      row('A', '2019-06-17', 75_000n, 60_000n, [['Đầm', 24_000n], ['Cẩu', 96_000n]], [['Đầm', 480_000n]]),
      row('B', '2019-06-17', 37_500n, 0n, [['Đầm', 12_000n], ['Cẩu', 48_000n]], []),
      row('A', '2019-06-24', 0n, 60_000n, [], [['Đầm', 480_000n], ['Lu', 80_000n]]),
      row('A', '2019-07-01', 10_000n, 0n, [], []), // tuần ngoài bảng: bỏ qua
    ], ['2019-06-17', '2019-06-24']);
    const dam = r.machines.get('Đầm')!;
    expect(dam[0]).toMatchObject({ demand: 36_000n, capacity: 480_000n, shortage: 12_000n, shortByProject: [{ projectId: 'B', shortage: 12_000n }] });
    // Tuần không có nhu cầu: vẫn cộng khả năng để thấy máy đang rảnh ở đâu.
    expect(dam[1]).toMatchObject({ demand: 0n, capacity: 480_000n, shortage: 0n });
    expect(r.machines.get('Cẩu')![0]).toMatchObject({ demand: 144_000n, capacity: 0n, shortage: 144_000n, shortByProject: [{ projectId: 'A', shortage: 96_000n }, { projectId: 'B', shortage: 48_000n }] });
    expect(r.machines.has('Lu')).toBe(false); // chỉ có khả năng, không có nhu cầu → không lên hàng nhu cầu
    expect(r.labor[0]).toMatchObject({ demand: 112_500n, capacity: 60_000n, shortage: 52_500n });
    expect(r.labor[1]).toMatchObject({ demand: 0n, capacity: 60_000n, shortage: 0n });
  });
});

interface Cell { tuNgay: string; nhuCau: string; coThe: string; thieu: string; coThieu: boolean; thieuTheoDuAn: { duAnId: string; maDuAn: string | null; thieu: string }[] }
interface Board { tuNgay: string; soTuan: number; tuan: string[]; duAnDaTinh: { id: string }[]; may: { loaiMay: string; tuan: Cell[] }[]; nhanCong: { tuan: Cell[] } }

describe.skipIf(!hasDatabase)('M21-8b: hàng nhu cầu của bảng điều phối (PostgreSQL)', () => {
  let t: TestApp;
  let projectA: string;
  let projectB: string;
  let equipment: TestUser;
  let outsider: TestUser;
  const compactor = uniq('Máy đầm M21-8b');
  const crane = uniq('Cần cẩu M21-8b');

  /** Một dự án có hợp đồng nhận thầu, dòng BOQ bê tông gắn loại công việc, kế hoạch sản lượng 2019 đã duyệt: tháng 6 `quantity` m3. */
  async function plannedProject(name: string, workTypeId: string, quantity: string) {
    const projectId = await createProject(t.prisma, name);
    const officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    await t.prisma.scheduleSetting.create({ data: { projectId, holidays: [] } }); // Thứ Hai – Thứ Bảy, không ngày nghỉ
    const investor = await createPartner(t.prisma, `Ban QLDA giả lập ${name}`, ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, `Xây lắp 368 giả lập ${name}`, ['THANH_VIEN_LIEN_DANH'], true);
    const contract = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-8B'), ngayKy: '2019-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000',
      phan: [{ ma: 'P1', ten: 'Cống', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const bt = ((await api(t.app, officer).post(`/phien-ban/${contract.versions[0].id}/boq`).send({
      phanId: contract.parts[0].id, maHieu: 'BT-8B', noiDung: 'Bê tông cống giả lập', donVi: 'm3', khoiLuong: '500', donGia: '2000000',
    }).expect(201)).body as { lineKey: string }).lineKey;
    await activateVersion(t.prisma, contract.versions[0].id, '2019-01-01');
    await t.prisma.boqLineWorkType.create({ data: { projectId, contractId: contract.id, boqLineKey: bt, workTypeId, conversionFactor: '1' } });
    const plan = await t.prisma.outputPlan.create({ data: { projectId, contractId: contract.id, year: 2019, version: 0, status: 'DA_DUYET', effectiveDate: day('2019-01-01') } });
    await t.prisma.outputPlanLine.create({ data: { projectId, planId: plan.id, month: 6, boqLineKey: bt, quantity, amount: 1_000_000n } });
    return projectId;
  }

  beforeAll(async () => {
    t = await createTestApp();
    // Hao phí nội bộ: 2,5 giờ công/m3; đầm 0,1 giờ máy/m3; cẩu 0,05 ca/m3 (× 8 giờ chạy bình quân một ngày).
    const workType = await t.prisma.workType.create({ data: { code: uniq('LCV'), name: 'Bê tông cống giả lập M21-8b', standardUnit: 'm3' } });
    await t.prisma.productivityNorm.create({
      data: { scope: 'LOAI_CONG_VIEC', workTypeId: workType.id, version: 1, status: 'DA_DUYET', effectiveFrom: day('2019-01-01'), laborHoursPerUnit: '2.5', machines: { create: [{ machineType: compactor, unit: 'GIO_MAY', ratePerUnit: '0.1' }, { machineType: crane, unit: 'CA', ratePerUnit: '0.05' }] } },
    });
    projectA = await plannedProject('Dự án A giả lập M21-8b', workType.id, '100');
    projectB = await plannedProject('Dự án B giả lập M21-8b', workType.id, '50');
    const other = await createProject(t.prisma, 'Dự án ngoài giả lập M21-8b');
    equipment = await createUser(t.prisma, [{ role: 'PHONG_THIET_BI', projectId: projectA }, { role: 'PHONG_THIET_BI', projectId: projectB }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: other }]);

    // Dự án A: tổ 1 công nhân (xác nhận) và máy đầm xác nhận từ 17/6; dự án B không có điều động nào. Máy đầm điều động KE_HOACH về B không tính.
    const crew = await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ giả lập M21-8b', kind: 'CUA_368', costMode: 'THEO_CONG' } });
    await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân giả lập M21-8b', trade: 'Thợ', kind: 'BIEN_CHE', crewId: crew.id } });
    await t.prisma.resourceAssignment.create({ data: { projectId: projectA, kind: 'TO_DOI', crewId: crew.id, fromDate: day('2019-06-01'), status: 'XAC_NHAN' } });
    const m1 = await t.prisma.machine.create({ data: { code: uniq('M'), name: 'Máy đầm 1 giả lập M21-8b', machineType: compactor, ownership: 'CUA_368' } });
    const m2 = await t.prisma.machine.create({ data: { code: uniq('M'), name: 'Máy đầm 2 giả lập M21-8b', machineType: compactor, ownership: 'CUA_368' } });
    await t.prisma.resourceAssignment.create({ data: { projectId: projectA, kind: 'MAY', machineId: m1.id, fromDate: day('2019-06-17'), status: 'XAC_NHAN' } });
    await t.prisma.resourceAssignment.create({ data: { projectId: projectB, kind: 'MAY', machineId: m2.id, fromDate: day('2019-06-17'), status: 'KE_HOACH' } });
  });

  afterAll(async () => {
    await t?.close();
  });

  const board = async (user: TestUser, qs: string, status = 200) => {
    const res = await api(t.app, user).get(`/dieu-phoi/nhu-cau?${qs}`);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Board;
  };

  it('M21 số 14 (bảng điều phối): hàng nhu cầu theo loại máy và nhân công, theo tuần; tuần thiếu có dự án thiếu', async () => {
    const b = await board(equipment, 'tuNgay=2019-06-19&soTuan=2'); // giữa tuần → lấy từ thứ Hai 17/6
    expect([b.tuNgay, b.soTuan, b.tuan]).toEqual(['2019-06-17', 2, ['2019-06-17', '2019-06-24']]);
    expect(b.duAnDaTinh.map((p) => p.id).sort()).toEqual([projectA, projectB].sort());
    // Tuần 17–23/6: 6/25 ngày làm việc tháng 6 → A 24 m3, B 12 m3.
    const dam = b.may.find((m) => m.loaiMay === compactor)!.tuan[0]!;
    expect(dam).toMatchObject({ nhuCau: '3.6000', coThe: '48.0000', thieu: '1.2000', coThieu: true }); // A thừa 45,6 giờ nhưng B thiếu 1,2 giờ
    expect(dam.thieuTheoDuAn).toEqual([{ duAnId: projectB, maDuAn: expect.any(String), thieu: '1.2000' }]);
    const cau = b.may.find((m) => m.loaiMay === crane)!.tuan[0]!;
    expect(cau).toMatchObject({ nhuCau: '14.4000', coThe: '0.0000', thieu: '14.4000', coThieu: true }); // (24 + 12) × 0,05 ca × 8 giờ
    expect(cau.thieuTheoDuAn.map((p) => [p.duAnId, p.thieu])).toEqual([[projectA, '9.6000'], [projectB, '4.8000']]);
    // Nhân công: A cần 7,5 công, có 6 (1 người × 6 ngày); B cần 3,75, có 0.
    expect(b.nhanCong.tuan[0]).toMatchObject({ nhuCau: '11.2500', coThe: '6.0000', thieu: '5.2500', coThieu: true });
    // Không có số tiền trong kết quả.
    expect(JSON.stringify(b)).not.toMatch(/giaTri|donGia|thanhTien/);
  });

  it('M21 số 14 (bảng điều phối): lọc theo dự án; người ngoài dự án không thấy nhu cầu của dự án mình không được xem', async () => {
    const onlyA = await board(equipment, `tuNgay=2019-06-17&soTuan=1&duAnId=${projectA}`);
    expect(onlyA.duAnDaTinh.map((p) => p.id)).toEqual([projectA]);
    expect(onlyA.may.find((m) => m.loaiMay === compactor)!.tuan[0]).toMatchObject({ nhuCau: '2.4000', coThe: '48.0000', coThieu: false });
    const out = await board(outsider, 'tuNgay=2019-06-17&soTuan=1');
    expect(out.duAnDaTinh.map((p) => p.id)).not.toContain(projectA);
    expect(out.may.some((m) => m.loaiMay === compactor || m.loaiMay === crane)).toBe(false);
    await board(equipment, 'tuNgay=2019-06-17&soTuan=9', 400); // tầm nhìn tối đa 8 tuần
  });
});
