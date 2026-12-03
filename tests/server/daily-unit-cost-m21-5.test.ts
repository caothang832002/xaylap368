// M21-5 (docs/54 mục 3.4, 4.4, 10; kiểm thử bắt buộc M21 số 8, 9, 10): giá thành theo ngày — cột dòng BOQ trên sổ chi phí M12, bảng
// DailyUnitCost từ nhật ký đã xác nhận, thẻ chấm công đã duyệt, phiếu xuất/hoàn đã ghi sổ và bút toán sổ chi phí cùng ngày cùng dòng; cờ
// thiếu số liệu, ngưỡng khối lượng tối thiểu, so định mức hao phí – định mức vật tư M9 – dự toán theo dòng, dựng lại, tính lại khi đính
// chính, báo lệch SAN_LUONG không lộ tiền. Dữ liệu trong tệp này đều là giả lập (tháng 5/2019 để không đụng tệp khác).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { syncCostDocument } from '../../app/server/src/cost/cost-posting.js';
import {
  averageQuantity, dailyFlags, deviationBp, deviationMessage, evaluateDaily, hoursPerUnit, levelOf, materialPerUnit, maskEvaluation, unitCostOf, workdaysOf,
} from '../../app/server/src/output/daily-unit-cost-calc.js';
import { onDailyCostSourceChanged, recomputeDailyUnitCost } from '../../app/server/src/output/daily-unit-cost.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const T = { nguongLechVangPhanVan: 1000, nguongLechDoPhanVan: 2000 };

describe('M21-5: hàm thuần giá thành ngày', () => {
  it('M21 số 8 (phần tính): hao phí trên đơn vị 6 chữ số lẻ, đơn giá trực tiếp làm tròn một lần đến đồng, số công theo phút một công', () => {
    expect(hoursPerUnit(1140, 100_000n)).toBe(1_900_000n); // 19 giờ / 10 m3 = 1,9
    expect(hoursPerUnit(100, 30_000n)).toBe(555_556n); // 1,6667 giờ / 3 = 0,555556 (nửa lên)
    expect(hoursPerUnit(60, 0n)).toBeNull();
    expect(materialPerUnit(25_000n, 100_000n)).toBe(250_000n);
    expect(unitCostOf(6_090_000n, 100_000n)).toBe(609_000n);
    expect(unitCostOf(1_000_000n, 30_000n)).toBe(333_333n);
    expect(unitCostOf(5n, 20_000n)).toBe(3n); // 2,5 → 3 (nửa lên)
    expect(workdaysOf(1140, 480)).toBe(23_750n); // 2,375 công
  });

  it('mức lệch phần vạn và màu theo ngưỡng; thiếu định mức thì không đánh giá', () => {
    expect(deviationBp(1_900_000n, 1_400_000n)).toBe(3571);
    expect(deviationBp(1_000_000n, 1_400_000n)).toBe(-2857);
    expect(deviationBp(1n, null)).toBeNull();
    expect(deviationBp(1n, 0n)).toBeNull();
    expect([levelOf(3571, T), levelOf(1712, T), levelOf(999, T), levelOf(-500, T), levelOf(null, T)]).toEqual(['DO', 'VANG', 'XANH', 'XANH', null]);
  });

  it('cờ thiếu số liệu và ngưỡng khối lượng tối thiểu (5% bình quân ngày)', () => {
    const base = { laborMinutes: 0, machineMinutes: 0, materialQuantity: 0n, averageQuantity: null, minimumBp: 500 };
    expect(dailyFlags({ ...base, quantity: 0n, laborMinutes: 480 })).toEqual(['THIEU_KHOI_LUONG']);
    expect(dailyFlags({ ...base, quantity: 0n, materialQuantity: 5n })).toEqual(['THIEU_KHOI_LUONG']);
    expect(dailyFlags({ ...base, quantity: 80_000n })).toEqual(['THIEU_GIO']);
    expect(averageQuantity([100_000n, 1_000n, 0n])).toBe(50_500n);
    expect(dailyFlags({ ...base, quantity: 1_000n, laborMinutes: 60, averageQuantity: 50_500n })).toEqual(['DUOI_KHOI_LUONG_TOI_THIEU']);
    expect(dailyFlags({ ...base, quantity: 3_000n, laborMinutes: 60, averageQuantity: 50_500n })).toEqual([]);
  });

  it('M21 số 10 (phần nội dung): người không có CHI_PHI_XEM chỉ thấy hao phí, không một số tiền nào; có quyền thì thấy đơn giá và tiền lệch', () => {
    const amounts = { quantity: 100_000n, standardQuantity: 100_000n, laborMinutes: 1140, machineMinutes: new Map([['Máy đào', 120]]), materials: new Map([['vt', 25_000n]]), laborAmount: 1_140_000n, machineAmount: 1_200_000n, materialAmount: 3_750_000n };
    const norms = { source: 'LOAI_CONG_VIEC' as const, laborHoursPerUnit: 1_400_000n, machines: new Map([['Máy đào', { unit: 'GIO_MAY' as const, rate: 200_000n }]]), materials: new Map([['vt', 250_000n]]), budgetUnitCost: 520_000n };
    const r = evaluateDaily(amounts, norms, T, true);
    expect(r.consumptionLevel).toBe('DO');
    expect(r.costLevel).toBe('VANG');
    expect(r.evaluation.donGia).toEqual({ thucTe: '609000', duToan: '520000', lechPhanVan: 1712, lechTien: '89000', muc: 'VANG' });
    const masked = maskEvaluation(r.evaluation, false);
    expect(masked.donGia).toEqual({ thucTe: null, duToan: null, lechPhanVan: null, lechTien: null, muc: null });
    const plain = deviationMessage({ label: 'BT-01 Bê tông mố M1', unit: 'm3', standardUnit: 'm3', evaluation: r.evaluation, money: false, thresholds: T });
    expect(plain).toContain('1,9 giờ công/m3, định mức 1,4 — vượt 35,7%');
    expect(plain).not.toMatch(/đ\b|\d{1,3}(\.\d{3})+/);
    const rich = deviationMessage({ label: 'BT-01 Bê tông mố M1', unit: 'm3', standardUnit: 'm3', evaluation: r.evaluation, money: true, thresholds: T });
    expect(rich).toContain('đơn giá trực tiếp 609.000 đ/m3, dự toán 520.000 đ — lệch 89.000 đ');
    // Có cờ (không đánh giá): không có mức lệch nào.
    const flagged = evaluateDaily(amounts, norms, T, false);
    expect([flagged.consumptionLevel, flagged.costLevel, flagged.evaluation.nhanCong.muc]).toEqual([null, null, null]);
    expect(flagged.evaluation.nhanCong.thucTe).toBe('1.900000');
  });
});

interface DayRow {
  ngay: string;
  dongBoq: { lineKey: string; ma: string | null };
  khoiLuong: string;
  gioCong: string;
  cong: string;
  gioMay: { loaiMay: string; gio: string }[];
  vatTu: { vatTuId: string; soLuong: string }[];
  tienNhanCong: string | null;
  tienMay: string | null;
  tienVatTu: string | null;
  tongTien: string | null;
  co: string[];
  danhGia: { nhanCong: { thucTe: string | null; dinhMuc: string | null; lechPhanVan: number | null; muc: string | null }; may: { loaiMay: string; muc: string | null }[]; vatTu: { muc: string | null }[]; donGia: { thucTe: string | null; duToan: string | null; muc: string | null } };
  mucHaoPhi: string | null;
  mucDonGia: string | null;
  luyKe: { soNgay: number; khoiLuong: string; mucHaoPhi: string | null };
}
interface DayReport { ngay: string; nhan: string; duocXemTien: boolean; dong: DayRow[] }

describe.skipIf(!hasDatabase)('M21-5: giá thành theo ngày (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let chief: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let accountant: TestUser;
  let outsider: TestUser;
  let officer: TestUser;
  let contract: ContractFixture;
  let bt: string;
  let crew: string;
  let workerA: string;
  let workerB: string;
  let workerC: string;
  let machineId: string;
  let machineType: string;
  let cement: string;
  let warehouseId: string;
  let diary1: string;
  let sheet1: string;
  let issue1: string;
  const D1 = '2019-05-06';

  const call = async (method: 'post' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const report = async (user: TestUser, ngay: string) => (await call('get', user, `/du-an/${projectId}/gia-thanh-ngay?ngay=${ngay}`, undefined, 200)) as DayReport;
  const rowOf = async (date: string) => t.prisma.dailyUnitCost.findUnique({ where: { projectId_date_boqLineKey: { projectId, date: day(date), boqLineKey: bt } } });
  const diary = async (date: string, quantity: string, status: 'DA_XAC_NHAN' | 'NHAP' = 'DA_XAC_NHAN', extra: object = {}) => {
    const d = await t.prisma.siteDiary.create({ data: { projectId, contractId: contract.id, date: day(date), shift: 'CA_NGAY', authorId: engineer.id, status, syncKey: uniq('NK'), ...extra } });
    await t.prisma.siteDiaryWorkLine.create({ data: { projectId, diaryId: d.id, boqLineKey: bt, quantity, description: 'Đổ bê tông mố giả lập', sortOrder: 0 } });
    return d.id;
  };
  const sheet = async (date: string, labor: { worker: string; minutes: number }[], machineMinutes = 0, approve = true, ca = 'CA_NGAY') => {
    const created = await call('post', engineer, `/du-an/${projectId}/cham-cong`, {
      khoaDongBo: uniq('k'), ngay: date, ca, toDoiId: crew,
      congNhan: labor.map((l) => ({ congNhanId: l.worker, coMat: 'CO_MAT', phutThuong: l.minutes })),
      phanBo: labor.map((l) => ({ congNhanId: l.worker, dongBoqKey: bt, moTa: 'Bê tông mố (giả lập)', phutThuong: l.minutes })),
      may: machineMinutes ? [{ mayId: machineId, dongBoqKey: bt, phutChay: machineMinutes }] : [],
    }, 201);
    await call('post', engineer, `/cham-cong/${created.id}/gui-duyet`, {}, 201);
    if (approve) await call('post', chief, `/cham-cong/${created.id}/duyet`, {}, 201);
    return created.id as string;
  };
  let seq = 0;
  const voucher = async (kind: 'PHIEU_XUAT' | 'PHIEU_HOAN', date: string, lines: { quantity: string; value: bigint; boqLineKey: string | null; sourceLineId?: string }[], extra: object = {}) => {
    seq += 1;
    const v = await t.prisma.stockVoucher.create({
      data: {
        projectId, warehouseId, kind, seq, number: uniq('PX'), status: 'DA_GHI_SO', date: day(date), ...extra,
        lines: { create: lines.map((l, i) => ({ projectId, materialId: cement, quantity: l.quantity, value: l.value, boqLineKey: l.boqLineKey, sourceLineId: l.sourceLineId ?? null, sortOrder: i })) },
      },
      include: { lines: true },
    });
    await syncCostDocument(t.prisma, 'PHIEU_KHO', v.id, null);
    return v;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập M21-5 (giá thành ngày)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập M21-5');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);

    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M21-5', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M21-5', ['THANH_VIEN_LIEN_DANH'], true);
    contract = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-GT'), ngayKy: '2019-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000',
      phan: [{ ma: 'P1', ten: 'Cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    bt = ((await api(t.app, officer).post(`/phien-ban/${contract.versions[0].id}/boq`).send({
      phanId: contract.parts[0].id, maHieu: 'BT-01', noiDung: 'Bê tông mố M1 giả lập', donVi: 'm3', khoiLuong: '100', donGia: '2000000',
    }).expect(201)).body as { lineKey: string }).lineKey;
    await activateVersion(t.prisma, contract.versions[0].id, '2019-01-01');

    // Loại công việc + định mức hao phí nội bộ đã duyệt: 1,4 giờ công/m3, máy đào 0,2 giờ máy/m3.
    machineType = uniq('Máy đào M21-5');
    const workType = await t.prisma.workType.create({ data: { code: uniq('LCV'), name: 'Bê tông mố giả lập', standardUnit: 'm3' } });
    await t.prisma.boqLineWorkType.create({ data: { projectId, contractId: contract.id, boqLineKey: bt, workTypeId: workType.id, conversionFactor: '1' } });
    await t.prisma.productivityNorm.create({
      data: { scope: 'LOAI_CONG_VIEC', workTypeId: workType.id, version: 1, status: 'DA_DUYET', effectiveFrom: day('2019-01-01'), laborHoursPerUnit: '1.4', machines: { create: [{ machineType, unit: 'GIO_MAY', ratePerUnit: '0.2' }] } },
    });
    // Vật tư, định mức M9 0,25 tấn/m3; kho công trình.
    cement = (await t.prisma.material.create({ data: { code: uniq('XM'), name: 'Xi măng giả lập M21-5', unit: 'tấn' } })).id;
    await t.prisma.materialNorm.create({ data: { projectId, contractId: contract.id, versionId: contract.versions[0].id, lineKey: bt, materialId: cement, rate: '0.25' } });
    warehouseId = (await t.prisma.warehouse.create({ data: { projectId, code: uniq('KHO'), name: 'Kho công trình giả lập M21-5', kind: 'CONG_TRINH' } })).id;
    // Tổ, công nhân, đơn giá công 480.000/công; máy của 368 600.000/giờ.
    crew = (await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ bê tông giả lập', kind: 'CUA_368', costMode: 'THEO_CONG' } })).id;
    const trade = `Thợ bê tông M21-5 ${uniq('n')}`;
    workerA = (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân A giả lập', trade, kind: 'BIEN_CHE', crewId: crew } })).id;
    workerB = (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân B giả lập', trade, kind: 'BIEN_CHE', crewId: crew } })).id;
    await t.prisma.laborRate.create({ data: { trade, effectiveFrom: day('2019-01-01'), amount: 480_000n } });
    workerC = (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân C giả lập', trade, kind: 'BIEN_CHE', crewId: crew } })).id;
    machineId = (await t.prisma.machine.create({ data: { code: uniq('MAY'), name: 'Máy đào giả lập M21-5', machineType, ownership: 'CUA_368', measure: 'GIO_MAY' } })).id;
    await t.prisma.machineRate.create({ data: { machineId, effectiveFrom: day('2019-01-01'), amount: 600_000n, unit: 'GIO' } });
    // Dự toán nội bộ đã duyệt có dòng BOQ: NC 100.000 + MTC 120.000 + VL 300.000 = 520.000 đ/m3 (dòng thầu phụ không tính vào giá thành tự làm).
    const code = async (c: string) => (await t.prisma.costCode.findUniqueOrThrow({ where: { code: c } })).id;
    const tp = await t.prisma.costCode.findFirst({ where: { code: { notIn: ['NC', 'MTC', 'VL'] } } });
    await t.prisma.costBudget.create({
      data: {
        projectId, version: 0, status: 'DA_DUYET', effectiveDate: day('2019-01-01'),
        lines: { create: [
          { projectId, costCodeId: await code('NC'), amount: 10_000_000n, boqLineKey: bt, quantity: '100', internalUnitPrice: 100_000n },
          { projectId, costCodeId: await code('MTC'), amount: 12_000_000n, boqLineKey: bt, quantity: '100', internalUnitPrice: 120_000n },
          { projectId, costCodeId: await code('VL'), amount: 30_000_000n, boqLineKey: bt, quantity: '100' },
          { projectId, costCodeId: tp!.id, amount: 99_999_900n, boqLineKey: bt, quantity: '100', internalUnitPrice: 999_999n },
        ] },
      },
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M21 số 8: sổ chi phí mang dòng BOQ của dòng nguồn; khối lượng chỉ từ nhật ký đã xác nhận, giờ chỉ từ thẻ đã duyệt, tiền bằng đúng bút toán cùng ngày cùng dòng, không tính cấp hộ thầu phụ', async () => {
    diary1 = await diary(D1, '10');
    await diary(D1, '5', 'NHAP'); // nháp: không tính
    // Phiếu xuất 3 tấn (4.500.000), phiếu hoàn 0,5 tấn (dòng hoàn không ghi dòng BOQ → theo dòng xuất gốc), phiếu cấp hộ thầu phụ 7 tấn.
    const v1 = await voucher('PHIEU_XUAT', D1, [{ quantity: '3', value: 4_500_000n, boqLineKey: bt }], { issueTarget: 'HANG_MUC' });
    issue1 = v1.id;
    await voucher('PHIEU_HOAN', D1, [{ quantity: '0.5', value: 750_000n, boqLineKey: null, sourceLineId: v1.lines[0]!.id }], { sourceVoucherId: v1.id });
    await voucher('PHIEU_XUAT', D1, [{ quantity: '7', value: 1_000_000n, boqLineKey: bt }], { issueTarget: 'THAU_PHU' });
    const kho = await t.prisma.costEntry.findMany({ where: { projectId, source: 'KHO_XUAT' } });
    expect(kho.map((e) => [e.amount, e.boqLineKey]).sort()).toEqual([[-750_000n, bt], [4_500_000n, bt]]);

    // Thẻ duyệt qua API: A 600 phút, B 540 phút, máy đào 120 phút — duyệt xong thì bảng của ngày đó được tính theo sự kiện.
    sheet1 = await sheet(D1, [{ worker: workerA, minutes: 600 }, { worker: workerB, minutes: 540 }], 120);
    const posted = await t.prisma.costEntry.findMany({ where: { projectId, sourceId: { startsWith: `${sheet1}/` } } });
    expect(posted.map((e) => [e.source, e.amount, e.boqLineKey]).sort()).toEqual([['CA_MAY', 1_200_000n, bt], ['CHAM_CONG', 540_000n, bt], ['CHAM_CONG', 600_000n, bt]]);
    expect(await rowOf(D1)).not.toBeNull(); // tính theo sự kiện duyệt thẻ
    await sheet(D1, [{ worker: workerC, minutes: 300 }], 0, false, 'CA_DEM'); // chờ duyệt: không tính

    await recomputeDailyUnitCost(t.prisma, projectId, '2019-05-01', '2019-05-31');
    const row = (await rowOf(D1))!;
    expect(row.quantity.toFixed(4)).toBe('10.0000');
    expect(row.laborMinutes).toBe(1140);
    expect(row.workdays.toFixed(4)).toBe('2.3750');
    expect(row.machineMinutes).toEqual([{ loaiMay: machineType, phut: 120 }]);
    expect(row.materials).toEqual([{ vatTuId: cement, soLuong: '2.5000' }]);
    const ledger = await t.prisma.costEntry.groupBy({ by: ['source'], where: { projectId, entryDate: day(D1), boqLineKey: bt }, _sum: { amount: true } });
    const sumOf = (s: string) => ledger.find((l) => l.source === s)?._sum.amount ?? 0n;
    expect([row.laborAmount, row.machineAmount, row.materialAmount]).toEqual([sumOf('CHAM_CONG'), sumOf('CA_MAY'), sumOf('KHO_XUAT')]);
    expect([row.laborAmount, row.machineAmount, row.materialAmount]).toEqual([1_140_000n, 1_200_000n, 3_750_000n]);
    expect(row.flags).toEqual([]);
    expect([row.consumptionLevel, row.costLevel]).toEqual(['DO', 'VANG']); // 1,9 so 1,4 giờ công/m3; 609.000 so 520.000 đ/m3

    // Ngày 07: có giờ mà chưa có khối lượng xác nhận; ngày 08: khối lượng 0,1 dưới 5% bình quân; ngày 09: có khối lượng mà không có giờ.
    await sheet('2019-05-07', [{ worker: workerA, minutes: 480 }]);
    await diary('2019-05-08', '0.1');
    await sheet('2019-05-08', [{ worker: workerA, minutes: 60 }]);
    await diary('2019-05-09', '8');
    await recomputeDailyUnitCost(t.prisma, projectId, '2019-05-01', '2019-05-31');
    expect([(await rowOf('2019-05-07'))!.flags, (await rowOf('2019-05-08'))!.flags, (await rowOf('2019-05-09'))!.flags]).toEqual([['THIEU_KHOI_LUONG'], ['DUOI_KHOI_LUONG_TOI_THIEU'], ['THIEU_GIO']]);
    for (const d of ['2019-05-07', '2019-05-08', '2019-05-09']) expect([(await rowOf(d))!.consumptionLevel, (await rowOf(d))!.costLevel]).toEqual([null, null]);

    // Sổ chi phí dựng lại vẫn khớp, kể cả cột dòng BOQ.
    const ledgerCheck = await call('post', director, `/du-an/${projectId}/chi-phi/so/dung-lai`, undefined, 201);
    expect(ledgerCheck).toMatchObject({ khop: true, soButToanLechDongBoq: 0 });
  });

  it('M21 số 8, 15: API giá thành ngày — chỉ huy trưởng thấy hao phí, tiền là null; giám đốc dự án thấy tiền; người ngoài không thấy dự án', async () => {
    const chiefView = await report(chief, D1);
    expect(chiefView.nhan).toContain('trực tiếp tự làm');
    expect(chiefView.duocXemTien).toBe(false);
    expect(chiefView.dong).toHaveLength(1);
    const r = chiefView.dong[0]!;
    expect(r).toMatchObject({ khoiLuong: '10.0000', gioCong: '19.0000', cong: '2.3750', tienNhanCong: null, tienMay: null, tienVatTu: null, tongTien: null, mucHaoPhi: 'DO', mucDonGia: null });
    expect(r.danhGia.nhanCong).toEqual({ thucTe: '1.900000', dinhMuc: '1.400000', lechPhanVan: 3571, muc: 'DO' });
    expect(r.danhGia.may).toEqual([expect.objectContaining({ loaiMay: machineType, muc: 'XANH' })]);
    expect(r.danhGia.vatTu).toEqual([expect.objectContaining({ muc: 'XANH' })]);
    expect(r.danhGia.donGia).toEqual({ thucTe: null, duToan: null, lechPhanVan: null, lechTien: null, muc: null });
    expect(JSON.stringify(chiefView)).not.toContain('609000');
    expect(r.luyKe).toMatchObject({ soNgay: 1, khoiLuong: '10.0000', mucHaoPhi: 'DO' });

    const full = await report(director, D1);
    expect(full.duocXemTien).toBe(true);
    expect(full.dong[0]).toMatchObject({ tongTien: '6090000', mucDonGia: 'VANG' });
    expect(full.dong[0]!.danhGia.donGia).toMatchObject({ thucTe: '609000', duToan: '520000', muc: 'VANG' });
    // Lũy kế đến 09/5: 18,1 m3 (ngày 07 không có khối lượng), có giờ nên vẫn đánh giá.
    const later = await report(director, '2019-05-09');
    expect(later.dong[0]!.luyKe).toMatchObject({ soNgay: 4, khoiLuong: '18.1000' });
    await call('get', outsider, `/du-an/${projectId}/gia-thanh-ngay?ngay=${D1}`, undefined, 404);
    const series = await call('get', chief, `/du-an/${projectId}/gia-thanh-ngay/dong/${bt}?tuNgay=2019-05-01&denNgay=2019-05-31`, undefined, 200);
    expect(series.ngay.map((x: DayRow) => x.ngay)).toEqual(['2019-05-06', '2019-05-07', '2019-05-08', '2019-05-09']);
    const goc = await call('get', chief, `/du-an/${projectId}/gia-thanh-ngay/goc?ngay=${D1}&dongBoq=${bt}`, undefined, 200);
    expect(goc.nhatKy.map((x: { id: string }) => x.id)).toEqual([diary1]);
    expect(goc.theChamCong.map((x: { id: string }) => x.id)).toEqual([sheet1]);
    expect(goc.phieuKho.map((x: { id: string }) => x.id)).toContain(issue1);
    expect(goc.phieuKho).toHaveLength(1); // phiếu cấp hộ thầu phụ không hiện; phiếu hoàn không ghi dòng BOQ
  });

  it('M21 số 10: dòng vượt định mức hao phí từ 20% tạo đúng một nhắc SAN_LUONG trong ngày; chỉ huy trưởng không thấy tiền, giám đốc dự án thấy đơn giá và tiền lệch', async () => {
    type Board = { muc: { loai: string; duAnId: string; moTa: string; khoa: string }[] };
    const board = async (user: TestUser, ngay: string) => ((await api(t.app, user).get(`/nhac-han?ngay=${ngay}&loai=SAN_LUONG`).expect(200)).body as Board).muc.filter((m) => m.duAnId === projectId);
    const chiefItems = await board(chief, D1);
    expect(chiefItems).toHaveLength(1);
    expect(chiefItems[0]!.khoa).toBe(`SAN_LUONG:${projectId}:${D1}:${bt}:MOC-0`);
    expect(chiefItems[0]!.moTa).toContain('1,9 giờ công/m3, định mức 1,4 — vượt 35,7%');
    expect(chiefItems[0]!.moTa).not.toMatch(/ đ\b|\d{1,3}(\.\d{3})+/);
    const directorItems = await board(director, D1);
    expect(directorItems).toHaveLength(1);
    expect(directorItems[0]!.moTa).toContain('đơn giá trực tiếp 609.000 đ/m3, dự toán 520.000 đ');
    // Kỹ thuật hiện trường, kế toán không nhận; ngày không lệch không nhắc.
    expect(await board(engineer, D1)).toEqual([]);
    expect(await board(accountant, D1)).toEqual([]);
    expect(await board(chief, '2019-05-20')).toEqual([]);
  });

  it('M21 số 9: dựng lại ra đúng bảng đang có; đính chính nhật ký hoặc thẻ chấm công làm các ngày liên quan được tính lại', async () => {
    const range = { tuNgay: '2019-05-01', denNgay: '2019-05-31' };
    expect(await call('post', chief, `/du-an/${projectId}/gia-thanh-ngay/dung-lai`, range, 201)).toMatchObject({ khop: true, soDongDangCo: 4, soDongDungLai: 4, lech: [] });

    // Đính chính nhật ký 06/5 (đã xác nhận): 12 m3 thay 10 m3. Trước khi tính lại, dựng lại thấy lệch đúng ngày đó.
    await diary(D1, '12', 'DA_XAC_NHAN', { correctsDiaryId: diary1, correctionReason: 'Đo lại khối lượng (giả lập)' });
    const before = await call('post', chief, `/du-an/${projectId}/gia-thanh-ngay/dung-lai`, range, 201);
    expect(before.khop).toBe(false);
    expect(before.lech).toEqual(expect.arrayContaining([{ ngay: D1, dongBoq: bt, loai: 'KHAC_SO' }]));
    await onDailyCostSourceChanged(t.prisma, projectId, [day(D1)]);
    expect((await rowOf(D1))!.quantity.toFixed(4)).toBe('12.0000');
    expect(await call('post', chief, `/du-an/${projectId}/gia-thanh-ngay/dung-lai`, range, 201)).toMatchObject({ khop: true });

    // Đính chính thẻ chấm công qua API: B làm 480 phút thay 540 — duyệt đính chính thì ngày 06/5 tự tính lại.
    const correction = await call('post', engineer, `/cham-cong/${sheet1}/dinh-chinh`, {
      khoaDongBo: uniq('k'), lyDo: 'B làm 8 giờ (giả lập)', ngay: D1, ca: 'CA_NGAY', toDoiId: crew,
      congNhan: [{ congNhanId: workerA, coMat: 'CO_MAT', phutThuong: 600 }, { congNhanId: workerB, coMat: 'CO_MAT', phutThuong: 480 }],
      phanBo: [{ congNhanId: workerA, dongBoqKey: bt, phutThuong: 600 }, { congNhanId: workerB, dongBoqKey: bt, phutThuong: 480 }],
      may: [{ mayId: machineId, dongBoqKey: bt, phutChay: 120 }],
    }, 201);
    await call('post', chief, `/cham-cong/${correction.id}/duyet`, {}, 201);
    const row = (await rowOf(D1))!;
    expect(row.laborMinutes).toBe(1080);
    expect(row.laborAmount).toBe(1_080_000n); // bút toán đảo thẻ cũ + ghi thẻ mới, cùng ngày cùng dòng
    expect(await call('post', chief, `/du-an/${projectId}/gia-thanh-ngay/dung-lai`, range, 201)).toMatchObject({ khop: true });

    // Ghi đè bảng cần NANG_SUAT_SUA (chỉ huy trưởng có, kế toán không).
    await call('post', accountant, `/du-an/${projectId}/gia-thanh-ngay/dung-lai`, { ...range, ghi: true }, 403);
    await t.prisma.dailyUnitCost.deleteMany({ where: { projectId, date: day('2019-05-09') } });
    expect(await call('post', chief, `/du-an/${projectId}/gia-thanh-ngay/dung-lai`, range, 201)).toMatchObject({ khop: false, lech: [{ ngay: '2019-05-09', dongBoq: bt, loai: 'THIEU_TRONG_BANG' }] });
    expect(await call('post', chief, `/du-an/${projectId}/gia-thanh-ngay/dung-lai`, { ...range, ghi: true }, 201)).toMatchObject({ daGhi: true });
    expect(await call('post', chief, `/du-an/${projectId}/gia-thanh-ngay/dung-lai`, range, 201)).toMatchObject({ khop: true, soDongDangCo: 4 });
  });
});
