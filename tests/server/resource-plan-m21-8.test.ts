// M21-8 (docs/54 mục 3.7, 4.9, 4.10; kiểm thử bắt buộc M21 số 14): kế hoạch huy động nguồn lực — nhu cầu công, giờ máy, vật tư đúng
// phép nhân; khả năng đáp ứng theo điều động M13 (đã xác nhận); thiếu thì đánh dấu; "Tạo đề xuất vật tư" chỉ điền sẵn, không tạo đề xuất.
// Dữ liệu trong tệp này đều là giả lập (tháng 6–8/2019).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assignmentWorkdays, capacityOf, gapOf, horizonPeriods, isoDay, lineDemand, monthQuantityInWeeks, suggestedRequisition,
} from '../../app/server/src/output/resource-plan-calc.js';
import { monthRange, weeksCovering } from '../../app/server/src/schedule/period-plan-calc.js';
import type { WorkCalendar } from '../../app/server/src/schedule/schedule-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
// Thứ Hai – thứ Bảy làm việc, không ngày nghỉ.
const CAL: WorkCalendar = { workdays: new Set([1, 2, 3, 4, 5, 6]), holidays: new Set() };

describe('M21-8: hàm thuần kế hoạch huy động', () => {
  it('M21 số 14 (kỳ): tầm nhìn 3 tháng từ tháng hiện tại, 4 tuần đầu từ thứ Hai của tuần hiện tại', () => {
    const { months, weeks } = horizonPeriods(day('2019-12-12'), 3, 4);
    expect(months.map((m) => isoDay(m.from))).toEqual(['2019-12-01', '2020-01-01', '2020-02-01']);
    expect(isoDay(months[2]!.to)).toBe('2020-02-29');
    expect(weeks.map((w) => `${isoDay(w.from)}..${isoDay(w.to)}`)).toEqual(['2019-12-09..2019-12-15', '2019-12-16..2019-12-22', '2019-12-23..2019-12-29', '2019-12-30..2020-01-05']);
  });

  it('M21 số 14 (chia tuần): khối lượng tháng chia theo ngày làm việc, tổng các tuần bằng đúng khối lượng tháng', () => {
    const june = monthRange(2019, 6); // 25 ngày làm việc
    const all = monthQuantityInWeeks(CAL, june, 1_000_000n, weeksCovering(june.from, june.to));
    expect([...all.values()].reduce((a, b) => a + b, 0n)).toBe(1_000_000n);
    expect(all.get('2019-06-10')).toBe(240_000n); // 6/25 của 100
    expect(all.get('2019-05-27')).toBe(40_000n); // chỉ thứ Bảy 1/6
    // Chỉ lấy một tuần vẫn đúng phần của tuần đó (không dồn cả tháng vào tuần được chọn).
    expect([...monthQuantityInWeeks(CAL, june, 1_000_000n, [{ from: day('2019-06-10'), to: day('2019-06-16') }])]).toEqual([['2019-06-10', 240_000n]]);
  });

  it('M21 số 14 (phép nhân): công = KL chuẩn × giờ công/đv ÷ giờ một công; giờ máy (ca × giờ chạy bình quân); vật tư = KL × định mức M9', () => {
    const d = lineDemand(1_000_000n, null, {
      laborHoursPerUnit: 2_500_000n,
      machines: new Map([['Đầm', { unit: 'GIO_MAY' as const, rate: 100_000n }], ['Cẩu', { unit: 'CA' as const, rate: 50_000n }]]),
      materials: new Map([['xm', 250_000n]]),
    }, 480, 8);
    expect(d.workdays).toBe(312_500n); // 100 × 2,5 ÷ 8 = 31,25 công
    expect(d.machineHours.get('Đầm')).toBe(100_000n); // 10 giờ
    expect(d.machineHours.get('Cẩu')).toBe(400_000n); // 5 ca × 8 = 40 giờ
    expect(d.materials.get('xm')).toBe(250_000n); // 25 tấn
    // Hệ số quy đổi sang đơn vị chuẩn áp cho công, máy; vật tư theo đơn vị dòng BOQ.
    const c = lineDemand(1_000_000n, 2_000_000n, { laborHoursPerUnit: 1_000_000n, machines: new Map(), materials: new Map([['xm', 1_000_000n]]) }, 480, 8);
    expect(c.workdays).toBe(250_000n); // 200 đv chuẩn × 1 giờ ÷ 8
    expect(c.materials.get('xm')).toBe(1_000_000n);
    expect(lineDemand(1n, null, { laborHoursPerUnit: null, machines: new Map(), materials: new Map() }, 480, 8).workdays).toBeNull();
  });

  it('M21 số 14 (đáp ứng): người × ngày làm việc, máy × ngày × giờ chạy; chênh âm là thiếu; số đề nghị không âm', () => {
    const june = monthRange(2019, 6);
    expect(assignmentWorkdays(CAL, { fromDate: day('2019-06-17'), toDate: null }, june)).toBe(12);
    const cap = capacityOf(CAL, [
      { kind: 'TO_DOI', fromDate: day('2019-05-01'), toDate: null, headcount: 3, machineType: null },
      { kind: 'CONG_NHAN', fromDate: day('2019-06-24'), toDate: day('2019-06-25'), headcount: 1, machineType: null },
      { kind: 'MAY', fromDate: day('2019-06-17'), toDate: null, headcount: 0, machineType: 'Đầm' },
    ], june, 8);
    expect(cap.workdays).toBe(770_000n); // 3 × 25 + 2 = 77 công
    expect(cap.machineHours.get('Đầm')).toBe(960_000n); // 12 ngày × 8 giờ
    expect(gapOf(250_000n, 312_500n)).toEqual({ gap: -62_500n, short: true });
    expect(gapOf(312_500n, 312_500n)).toEqual({ gap: 0n, short: false });
    expect(suggestedRequisition(250_000n, 100_000n, 50_000n)).toBe(100_000n);
    expect(suggestedRequisition(100_000n, 100_000n, 50_000n)).toBe(0n);
    expect(suggestedRequisition(100_000n, -20_000n, 0n)).toBe(100_000n);
  });
});

interface Period {
  loaiKy: string;
  tuNgay: string;
  nhanCong: { nhuCauCong: string; coTheCong: string; chenhCong: string; thieu: boolean };
  may: { loaiMay: string; nhuCauGio: string; coTheGio: string; chenhGio: string; thieu: boolean }[];
  vatTu: { vatTuId: string; nhuCau: string }[];
}
interface Plan {
  ky: Period[];
  keHoachVatTuThang: { thang: string; dong: { vatTuId: string; nhuCau: string; tonKhoDuAn: string; deXuatDangCho: string; deNghiThem: string }[] }[];
  nguonHaoPhiTheoDong: Record<string, number>;
  keHoachChuaCoKhoiLuong: { thang: string; ghiChu: string }[];
  keHoachDangDung: { phienBan: number }[];
  ghiChuDieuPhoi: { id: string; noiDung: string; trangThai: string; lienKetId: string | null }[];
  duocGhiChu: boolean;
}

describe.skipIf(!hasDatabase)('M21-8: kế hoạch huy động nguồn lực (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let chief: TestUser;
  let engineer: TestUser;
  let equipment: TestUser;
  let outsider: TestUser;
  let officer: TestUser;
  let contract: ContractFixture;
  let bt: string;
  let cement: string;
  let compactor: string;
  let crane: string;
  let referenceCode: string;
  let requisitionId: string;

  const call = async (method: 'post' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const plan = async (user: TestUser, extra = '') => (await call('get', user, `/du-an/${projectId}/huy-dong?ngay=2019-06-12${extra}`, undefined, 200)) as Plan;
  const period = (p: Plan, kind: string, from: string) => p.ky.find((k) => k.loaiKy === kind && k.tuNgay === from)!;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập M21-8 (huy động)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập M21-8');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    equipment = await createUser(t.prisma, [{ role: 'PHONG_THIET_BI', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    await t.prisma.scheduleSetting.create({ data: { projectId, holidays: [] } }); // lịch Thứ Hai – Thứ Bảy, không ngày nghỉ

    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M21-8', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M21-8', ['THANH_VIEN_LIEN_DANH'], true);
    contract = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-HD'), ngayKy: '2019-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000',
      phan: [{ ma: 'P1', ten: 'Cống', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    bt = ((await api(t.app, officer).post(`/phien-ban/${contract.versions[0].id}/boq`).send({
      phanId: contract.parts[0].id, maHieu: 'BT-HD', noiDung: 'Bê tông cống giả lập', donVi: 'm3', khoiLuong: '500', donGia: '2000000',
    }).expect(201)).body as { lineKey: string }).lineKey;
    await activateVersion(t.prisma, contract.versions[0].id, '2019-01-01');
    const wbs = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('HM'), name: 'Cống hộp giả lập M21-8', kind: 'HANG_MUC' } })).id;

    // Hao phí nội bộ đã duyệt: 2,5 giờ công/m3; đầm 0,1 giờ máy/m3; cẩu 0,05 ca/m3. Định mức vật tư M9: xi măng 0,25 tấn/m3.
    compactor = uniq('Máy đầm M21-8');
    crane = uniq('Cần cẩu M21-8');
    const workType = await t.prisma.workType.create({ data: { code: uniq('LCV'), name: 'Bê tông cống giả lập', standardUnit: 'm3' } });
    await t.prisma.boqLineWorkType.create({ data: { projectId, contractId: contract.id, boqLineKey: bt, workTypeId: workType.id, conversionFactor: '1' } });
    await t.prisma.productivityNorm.create({
      data: { scope: 'LOAI_CONG_VIEC', workTypeId: workType.id, version: 1, status: 'DA_DUYET', effectiveFrom: day('2019-01-01'), laborHoursPerUnit: '2.5', machines: { create: [{ machineType: compactor, unit: 'GIO_MAY', ratePerUnit: '0.1' }, { machineType: crane, unit: 'CA', ratePerUnit: '0.05' }] } },
    });
    cement = (await t.prisma.material.create({ data: { code: uniq('XM'), name: 'Xi măng giả lập M21-8', unit: 'tấn' } })).id;
    await t.prisma.materialNorm.create({ data: { projectId, contractId: contract.id, versionId: contract.versions[0].id, lineKey: bt, materialId: cement, rate: '0.25' } });

    // Kế hoạch sản lượng 2019 đã duyệt (phiên bản 0): tháng 6 100 m3, tháng 7 48 m3, tháng 6 một dòng chỉ có giá trị; bản nháp phiên bản 1 không tính.
    const v0 = await t.prisma.outputPlan.create({ data: { projectId, contractId: contract.id, year: 2019, version: 0, status: 'DA_DUYET', effectiveDate: day('2019-01-01') } });
    await t.prisma.outputPlanLine.createMany({ data: [
      { projectId, planId: v0.id, month: 6, wbsNodeId: wbs, boqLineKey: bt, quantity: '100', amount: 200_000_000n },
      { projectId, planId: v0.id, month: 7, wbsNodeId: wbs, boqLineKey: bt, quantity: '48', amount: 96_000_000n },
      { projectId, planId: v0.id, month: 6, wbsNodeId: wbs, amount: 5_000_000n, note: 'Chỉ có giá trị' },
    ] });
    const v1 = await t.prisma.outputPlan.create({ data: { projectId, contractId: contract.id, year: 2019, version: 1, status: 'NHAP', effectiveDate: day('2019-06-01'), reason: 'Nháp giả lập' } });
    await t.prisma.outputPlanLine.create({ data: { projectId, planId: v1.id, month: 6, wbsNodeId: wbs, boqLineKey: bt, quantity: '999', amount: 1n } });

    // Điều động: tổ 1 công nhân (xác nhận), một công nhân điều động KE_HOACH (chưa tính), máy đầm xác nhận từ 17/6.
    const crew = await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ giả lập M21-8', kind: 'CUA_368', costMode: 'THEO_CONG' } });
    await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân giả lập M21-8', trade: 'Thợ', kind: 'BIEN_CHE', crewId: crew.id } });
    await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân nghỉ giả lập M21-8', trade: 'Thợ', kind: 'BIEN_CHE', crewId: crew.id, active: false } });
    const lone = await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân lẻ giả lập M21-8', trade: 'Thợ', kind: 'BIEN_CHE' } });
    await t.prisma.resourceAssignment.create({ data: { projectId, kind: 'TO_DOI', crewId: crew.id, fromDate: day('2019-06-01'), status: 'XAC_NHAN' } });
    await t.prisma.resourceAssignment.create({ data: { projectId, kind: 'CONG_NHAN', workerId: lone.id, fromDate: day('2019-06-01'), status: 'KE_HOACH' } });
    const machine = await t.prisma.machine.create({ data: { code: uniq('M'), name: 'Máy đầm giả lập M21-8', machineType: compactor, ownership: 'CUA_368' } });
    await t.prisma.resourceAssignment.create({ data: { projectId, kind: 'MAY', machineId: machine.id, fromDate: day('2019-06-17'), status: 'XAC_NHAN' } });

    // Kho dự án có 10 tấn xi măng; đề xuất vật tư đang chờ duyệt 5 tấn.
    const warehouseId = (await t.prisma.warehouse.create({ data: { projectId, code: uniq('KHO'), name: 'Kho giả lập M21-8', kind: 'CONG_TRINH' } })).id;
    const nk = await t.prisma.stockVoucher.create({ data: { projectId, warehouseId, kind: 'PHIEU_NHAP', seq: 1, number: uniq('PN'), status: 'DA_GHI_SO', date: day('2019-06-01'), lines: { create: [{ projectId, materialId: cement, quantity: '10', value: 15_000_000n, sortOrder: 0 }] } }, include: { lines: true } });
    await t.prisma.stockEntry.create({ data: { projectId, warehouseId, materialId: cement, voucherId: nk.id, voucherLineId: nk.lines[0]!.id, date: day('2019-06-01'), quantity: '10', value: 15_000_000n, seq: 1 } });
    requisitionId = (await t.prisma.materialRequisition.create({ data: { projectId, seq: 1, number: uniq('DX'), status: 'CHO_DUYET', date: day('2019-06-05'), lines: { create: [{ projectId, materialId: cement, quantity: '5' }] } } })).id;

    // Bộ số liệu tham khảo đã duyệt cùng loại công việc: 1,6 giờ công/m3, đầm 0,2 giờ máy/m3.
    referenceCode = uniq('BTK');
    await t.prisma.productivityReferenceSet.create({ data: {
      code: referenceCode, workTypeId: workType.id, sourceProjectId: otherProjectId, fromDate: day('2018-01-01'), toDate: day('2018-03-31'), priceMonth: day('2018-02-01'), status: 'DA_DUYET',
      values: { create: [
        { kind: 'GIO_CONG_TREN_DV', rate: '1.6', basisQuantity: '300', daysWithData: 20, daysExcluded: 0 },
        { kind: 'GIO_MAY_TREN_DV', machineType: compactor, rate: '0.2', basisQuantity: '300', daysWithData: 20, daysExcluded: 0 },
      ] },
    } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M21 số 14: nhu cầu công, giờ máy, vật tư đúng phép nhân từ kế hoạch đã duyệt; dòng chưa có khối lượng không tính', async () => {
    const p = await plan(chief);
    expect(p.keHoachDangDung).toEqual([expect.objectContaining({ phienBan: 0 })]);
    const june = period(p, 'THANG', '2019-06-01');
    expect(june.nhanCong.nhuCauCong).toBe('31.2500'); // 100 × 2,5 ÷ 8
    expect(june.may.find((m) => m.loaiMay === compactor)).toMatchObject({ nhuCauGio: '10.0000' });
    expect(june.may.find((m) => m.loaiMay === crane)).toMatchObject({ nhuCauGio: '40.0000' }); // 5 ca × 8 giờ
    expect(june.vatTu).toEqual([expect.objectContaining({ vatTuId: cement, nhuCau: '25.0000' })]);
    const july = period(p, 'THANG', '2019-07-01');
    expect(july.nhanCong.nhuCauCong).toBe('15.0000');
    expect(july.vatTu[0]).toMatchObject({ nhuCau: '12.0000' });
    expect(period(p, 'THANG', '2019-08-01').nhanCong.nhuCauCong).toBe('0.0000');
    // Tuần 10–16/6: 6/25 ngày làm việc của tháng 6 → 24 m3 → 7,5 công.
    expect(period(p, 'TUAN', '2019-06-10').nhanCong.nhuCauCong).toBe('7.5000');
    expect(p.keHoachChuaCoKhoiLuong).toEqual([expect.objectContaining({ thang: '2019-06', ghiChu: 'kế hoạch chưa có khối lượng' })]);
    expect(p.nguonHaoPhiTheoDong).toEqual({ NOI_BO: 2 });
    // Không có số tiền trong kết quả.
    expect(JSON.stringify(p)).not.toMatch(/giaTri|donGia|thanhTien/);
  });

  it('M21 số 14: khả năng đáp ứng theo điều động đã xác nhận (KE_HOACH và công nhân nghỉ không tính); thiếu thì đánh dấu đỏ', async () => {
    const p = await plan(equipment);
    const june = period(p, 'THANG', '2019-06-01');
    expect(june.nhanCong).toEqual({ nhuCauCong: '31.2500', coTheCong: '25.0000', chenhCong: '-6.2500', thieu: true }); // 1 người × 25 ngày
    expect(june.may.find((m) => m.loaiMay === compactor)).toMatchObject({ coTheGio: '96.0000', chenhGio: '86.0000', thieu: false }); // 12 ngày × 8 giờ
    expect(june.may.find((m) => m.loaiMay === crane)).toMatchObject({ coTheGio: '0.0000', chenhGio: '-40.0000', thieu: true });
    expect(period(p, 'THANG', '2019-07-01').nhanCong).toMatchObject({ coTheCong: '27.0000', chenhCong: '12.0000', thieu: false });
  });

  it('M21 số 14: chọn nguồn hao phí — bộ tham khảo áp cho dòng cùng loại công việc; bộ không tồn tại thì báo lỗi', async () => {
    const p = await plan(chief, `&nguon=BO_THAM_KHAO&maBo=${encodeURIComponent(referenceCode)}`);
    const june = period(p, 'THANG', '2019-06-01');
    expect(june.nhanCong.nhuCauCong).toBe('20.0000'); // 100 × 1,6 ÷ 8
    expect(june.may.find((m) => m.loaiMay === compactor)).toMatchObject({ nhuCauGio: '20.0000' });
    expect(june.vatTu[0]).toMatchObject({ nhuCau: '25.0000' }); // vật tư vẫn theo định mức M9
    expect(p.nguonHaoPhiTheoDong).toEqual({ BO_THAM_KHAO: 2 });
    await call('get', chief, `/du-an/${projectId}/huy-dong?ngay=2019-06-12&nguon=BO_THAM_KHAO&maBo=KHONG-CO`, undefined, 400);
    // Thực tế 30 ngày: dự án chưa có số liệu → dùng định mức nội bộ cho dòng.
    expect((await plan(chief, '&nguon=THUC_TE_30')).nguonHaoPhiTheoDong).toEqual({ NOI_BO: 2 });
  });

  it('M21 số 14: kế hoạch vật tư tháng cạnh tồn kho và đề xuất đang chờ; "Tạo đề xuất vật tư" chỉ điền sẵn, không tạo đề xuất', async () => {
    const p = await plan(chief);
    expect(p.keHoachVatTuThang.find((m) => m.thang === '2019-06')!.dong).toEqual([expect.objectContaining({ vatTuId: cement, nhuCau: '25.0000', tonKhoDuAn: '10.0000', deXuatDangCho: '5.0000', deNghiThem: '10.0000' })]);
    const before = await t.prisma.materialRequisition.count({ where: { projectId } });
    const draft = await call('get', chief, `/du-an/${projectId}/huy-dong/de-xuat-vat-tu?thang=2019-06&ngay=2019-06-12`, undefined, 200);
    expect(draft.dong).toEqual([{ vatTuId: cement, soLuong: '10.0000', ngayCan: '2019-06-01', ghiChu: 'Theo kế hoạch huy động tháng 2019-06' }]);
    expect(await t.prisma.materialRequisition.count({ where: { projectId } })).toBe(before);
    await call('get', chief, `/du-an/${projectId}/huy-dong/de-xuat-vat-tu?thang=2020-06&ngay=2019-06-12`, undefined, 400); // ngoài tầm nhìn
    await call('get', equipment, `/du-an/${projectId}/huy-dong/de-xuat-vat-tu?thang=2019-06&ngay=2019-06-12`, undefined, 403); // không có VAT_TU_DE_XUAT
  });

  it('M21 số 14, 15: ghi chú điều phối theo quyền; đánh dấu đã xử lý kèm liên kết đề xuất; người ngoài dự án không thấy gì', async () => {
    const note = await call('post', equipment, `/du-an/${projectId}/huy-dong/ghi-chu`, { loaiKy: 'TUAN', tuNgay: '2019-06-17', doiTuong: 'MAY', doiTuongChu: crane, noiDung: 'Cần thêm 1 cần cẩu từ tuần này' }, 201);
    await call('post', engineer, `/du-an/${projectId}/huy-dong/ghi-chu`, { loaiKy: 'THANG', tuNgay: '2019-06-01', doiTuong: 'CHUNG', noiDung: 'x' }, 403);
    await call('post', chief, `/du-an/${projectId}/huy-dong/ghi-chu`, { loaiKy: 'THANG', tuNgay: '2019-06-03', doiTuong: 'CHUNG', noiDung: 'x' }, 400);
    await call('post', chief, `/du-an/${projectId}/huy-dong/ghi-chu`, { loaiKy: 'THANG', tuNgay: '2019-06-01', doiTuong: 'VAT_TU', noiDung: 'Thiếu vật tư' }, 400);
    const cementNote = await call('post', chief, `/du-an/${projectId}/huy-dong/ghi-chu`, { loaiKy: 'THANG', tuNgay: '2019-06-01', doiTuong: 'VAT_TU', vatTuId: cement, noiDung: 'Lập đề xuất thêm xi măng' }, 201);
    const done = await call('post', chief, `/huy-dong/ghi-chu/${cementNote.id}/da-xu-ly`, { loaiLienKet: 'DE_XUAT_VAT_TU', lienKetId: requisitionId }, 201);
    expect(done).toMatchObject({ trangThai: 'DA_XU_LY', loaiLienKet: 'DE_XUAT_VAT_TU', lienKetId: requisitionId });
    await call('post', chief, `/huy-dong/ghi-chu/${cementNote.id}/da-xu-ly`, {}, 400); // đã xử lý rồi
    const p = await plan(engineer);
    expect(p.duocGhiChu).toBe(false);
    expect(p.ghiChuDieuPhoi.map((n) => n.id)).toEqual(expect.arrayContaining([note.id, cementNote.id]));
    await call('get', outsider, `/du-an/${projectId}/huy-dong?ngay=2019-06-12`, undefined, 404);
    await call('post', outsider, `/huy-dong/ghi-chu/${note.id}/da-xu-ly`, {}, 404);
  });
});
