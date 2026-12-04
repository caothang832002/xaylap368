// M12-8 (docs/58 mục A.4.1; kiểm thử bắt buộc A.7 số 1, 2): công việc tiến độ là trung tâm chi phí — API chỉ đọc gom dự trù (định mức
// vật tư M9-2 × khối lượng kế hoạch, công – máy theo định mức M21), thống kê theo ngày (bảng giá thành ngày M21-5), chi phí theo dòng BOQ
// và theo hạng mục (che CHI_PHI_XEM), nhật ký liên quan, nút lập nhanh theo quyền; nguồn chưa có ghi "chưa có", không hiện 0.
// Dữ liệu trong tệp này đều là giả lập (tháng 6/2019 để không đụng tệp khác).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { syncCostDocument } from '../../app/server/src/cost/cost-posting.js';
import { dailyRange, NO_BOQ_NOTE, NO_LABOR_NORM_NOTE, NO_MATERIAL_NORM_NOTE, BY_WBS_NOTE } from '../../app/server/src/schedule/task-cost-center.js';
import { normDemand } from '../../app/server/src/stock/norm-queries.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('M12-8: khoảng ngày của thống kê theo ngày', () => {
  it('mặc định từ ngày bắt đầu (kế hoạch hoặc thực tế, ngày sớm hơn) đến hôm nay; tối đa 366 ngày; chưa bắt đầu thì không có', () => {
    expect(dailyRange({ plannedStart: day('2019-06-03'), actualStart: null }, '2019-06-20')).toEqual({ from: '2019-06-03', to: '2019-06-20', cut: false });
    expect(dailyRange({ plannedStart: day('2019-06-03'), actualStart: day('2019-05-30') }, '2019-06-20')).toEqual({ from: '2019-05-30', to: '2019-06-20', cut: false });
    expect(dailyRange({ plannedStart: day('2019-06-03'), actualStart: null }, '2019-06-01')).toBeNull();
    expect(dailyRange({ plannedStart: day('2018-01-01'), actualStart: null }, '2019-06-20')).toEqual({ from: '2018-06-20', to: '2019-06-20', cut: true });
    expect(dailyRange({ plannedStart: day('2019-06-03'), actualStart: null }, '2026-01-01', '2019-06-05', '2019-06-07')).toEqual({ from: '2019-06-05', to: '2019-06-07', cut: false });
  });
});

interface Cell {
  ngay: string;
  dongBoqKey: string;
  khoiLuong: string | null;
  gioCong: string | null;
  cong: string | null;
  gioMay: { loaiMay: string; gio: string }[] | null;
  vatTu: { vatTuId: string; soLuong: string }[] | null;
  tienNhanCong: string | null;
  tienMay: string | null;
  tienVatTu: string | null;
  co: string[];
  soDinhMuc: { nhanCong: { thucTe: string | null; dinhMuc: string | null; lechPhanVan: number | null }; donGia: { thucTe: string | null } };
  mucHaoPhi: string | null;
}
interface EstimateLine {
  dongBoq: { lineKey: string; ma: string | null };
  khoiLuongKeHoach: string;
  donGia: string | null;
  thanhTien: string | null;
  vatTu: { vatTuId: string; soLuong: string }[] | null;
  ghiChuVatTu: string | null;
  cong: string | null;
  gioMay: { loaiMay: string; gio: string }[] | null;
  ghiChuCongMay: string | null;
}
interface CostBlock { ghiChu: string | null; tong: string; soButToan: number; theoKhoanMuc: { ma: string; soTien: string }[]; butToan: { id: string; soTien: string }[] }
interface CostCenter {
  chuaGanDongBoq: boolean;
  ghiChu: string | null;
  duocXemChiPhi: boolean;
  duTru: { dong: EstimateLine[]; tongThanhTien: string | null } | null;
  thongKeNgay: { tuNgay: string | null; denNgay: string | null; catBot: boolean; ghiChu: string | null; ngay: Cell[] } | null;
  chiPhi: { theoDongBoq: CostBlock | null; theoHangMuc: CostBlock | null } | null;
  nhatKy: { tong: number; dong: { id: string; trangThai: string }[] };
  lapNhanh: { ma: string; dienSan: { duAnId: string; hangMucId: string | null; dongBoqKey: string | null; dongBoqKeys: string[]; congViecTienDoId: string; hopDongId?: string | null; tenCongViec?: string } }[];
}

describe.skipIf(!hasDatabase)('M12-8: công việc – trung tâm chi phí (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let chief: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let outsider: TestUser;
  let officer: TestUser;
  let contract: ContractFixture;
  let bt: string;
  let plain: string;
  let wbsNodeId: string;
  let crew: string;
  let workerA: string;
  let workerB: string;
  let machineId: string;
  let machineType: string;
  let cement: string;
  let warehouseId: string;
  let taskId: string;
  let bareTaskId: string;
  let subTaskId: string;
  const diaryIds: string[] = [];
  const D1 = '2019-06-03';
  const D2 = '2019-06-04';
  const RANGE = 'ngay=2019-06-10&tuNgay=2019-06-01&denNgay=2019-06-10';

  const call = async (method: 'post' | 'get' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const center = async (user: TestUser, id: string, query = RANGE) => (await call('get', user, `/cong-viec-tien-do/${id}/trung-tam-chi-phi?${query}`, undefined, 200)) as CostCenter;
  const diary = async (date: string, quantity: string, status: 'DA_XAC_NHAN' | 'NHAP' = 'DA_XAC_NHAN') => {
    const d = await t.prisma.siteDiary.create({ data: { projectId, contractId: contract.id, date: day(date), shift: 'CA_NGAY', authorId: engineer.id, status, syncKey: uniq('NK') } });
    await t.prisma.siteDiaryWorkLine.create({ data: { projectId, diaryId: d.id, boqLineKey: bt, quantity, description: 'Đổ bê tông bệ trụ giả lập', sortOrder: 0 } });
    diaryIds.push(d.id);
    return d.id;
  };
  const sheet = async (date: string, labor: { worker: string; minutes: number }[], machineMinutes = 0) => {
    const created = await call('post', engineer, `/du-an/${projectId}/cham-cong`, {
      khoaDongBo: uniq('k'), ngay: date, ca: 'CA_NGAY', toDoiId: crew,
      congNhan: labor.map((l) => ({ congNhanId: l.worker, coMat: 'CO_MAT', phutThuong: l.minutes })),
      phanBo: labor.map((l) => ({ congNhanId: l.worker, dongBoqKey: bt, moTa: 'Bê tông bệ trụ (giả lập)', phutThuong: l.minutes })),
      may: machineMinutes ? [{ mayId: machineId, dongBoqKey: bt, phutChay: machineMinutes }] : [],
    }, 201);
    await call('post', engineer, `/cham-cong/${created.id}/gui-duyet`, {}, 201);
    await call('post', chief, `/cham-cong/${created.id}/duyet`, {}, 201);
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
    projectId = await createProject(t.prisma, 'Dự án giả lập M12-8 (trung tâm chi phí)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập M12-8');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);

    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M12-8', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M12-8', ['THANH_VIEN_LIEN_DANH'], true);
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập M12-8', ['THAU_PHU']);
    contract = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-TTCP'), ngayKy: '2019-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000',
      phan: [{ ma: 'P1', ten: 'Cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const boq = async (c: ContractFixture, body: object) => ((await api(t.app, officer).post(`/phien-ban/${c.versions[0].id}/boq`).send({ phanId: c.parts[0].id, ...body }).expect(201)).body as { lineKey: string }).lineKey;
    bt = await boq(contract, { maHieu: 'BT-02', noiDung: 'Bê tông bệ trụ giả lập', donVi: 'm3', khoiLuong: '100', donGia: '2000000' });
    plain = await boq(contract, { maHieu: 'LC-01', noiDung: 'Lan can giả lập (chưa có định mức)', donVi: 'm', khoiLuong: '50', donGia: '300000' });
    await activateVersion(t.prisma, contract.versions[0].id, '2019-01-01');
    // Hợp đồng giao thầu: đơn giá chỉ người có XEM_DON_GIA_GIAO_THAU thấy.
    const sub = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'GIAO_THAU', so: uniq('HDTP-TTCP'), ngayKy: '2019-02-01', benGiaoId: self.id, benNhanId: subPartner.id, giaTri: '100000000', hopDongChaId: contract.id,
      phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const subLine = await boq(sub, { noiDung: 'Bê tông bệ trụ (giao thầu, giả lập)', donVi: 'm3', khoiLuong: '30', donGia: '700000', dongChaLineKey: bt });
    await activateVersion(t.prisma, sub.versions[0].id, '2019-02-01');

    // Loại công việc + định mức hao phí nội bộ đã duyệt: 1,4 giờ công/m3, máy đào 0,2 giờ máy/m3.
    machineType = uniq('Máy đào M12-8');
    const workType = await t.prisma.workType.create({ data: { code: uniq('LCV'), name: 'Bê tông bệ trụ giả lập', standardUnit: 'm3' } });
    await t.prisma.boqLineWorkType.create({ data: { projectId, contractId: contract.id, boqLineKey: bt, workTypeId: workType.id, conversionFactor: '1' } });
    await t.prisma.productivityNorm.create({
      data: { scope: 'LOAI_CONG_VIEC', workTypeId: workType.id, version: 1, status: 'DA_DUYET', effectiveFrom: day('2019-01-01'), laborHoursPerUnit: '1.4', machines: { create: [{ machineType, unit: 'GIO_MAY', ratePerUnit: '0.2' }] } },
    });
    // Vật tư, định mức M9 0,25 tấn/m3 (chỉ dòng BT-02); kho công trình.
    cement = (await t.prisma.material.create({ data: { code: uniq('XM'), name: 'Xi măng giả lập M12-8', unit: 'tấn' } })).id;
    await t.prisma.materialNorm.create({ data: { projectId, contractId: contract.id, versionId: contract.versions[0].id, lineKey: bt, materialId: cement, rate: '0.25' } });
    warehouseId = (await t.prisma.warehouse.create({ data: { projectId, code: uniq('KHO'), name: 'Kho công trình giả lập M12-8', kind: 'CONG_TRINH' } })).id;
    crew = (await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ bê tông giả lập M12-8', kind: 'CUA_368', costMode: 'THEO_CONG' } })).id;
    const trade = `Thợ bê tông M12-8 ${uniq('n')}`;
    workerA = (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân A giả lập', trade, kind: 'BIEN_CHE', crewId: crew } })).id;
    workerB = (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân B giả lập', trade, kind: 'BIEN_CHE', crewId: crew } })).id;
    await t.prisma.laborRate.create({ data: { trade, effectiveFrom: day('2019-01-01'), amount: 480_000n } });
    machineId = (await t.prisma.machine.create({ data: { code: uniq('MAY'), name: 'Máy đào giả lập M12-8', machineType, ownership: 'CUA_368', measure: 'GIO_MAY' } })).id;
    await t.prisma.machineRate.create({ data: { machineId, effectiveFrom: day('2019-01-01'), amount: 600_000n, unit: 'GIO' } });
    wbsNodeId = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('HM'), name: 'Trụ T1 giả lập', kind: 'TRU' } })).id;

    // Bản tiến độ, công việc gắn hai dòng khối lượng; một công việc chưa gắn dòng BOQ; một công việc của hợp đồng giao thầu.
    const schedule = await call('post', chief, `/du-an/${projectId}/tien-do`, { ten: 'Tiến độ giả lập M12-8', hopDongId: contract.id }, 201);
    taskId = (await call('post', chief, `/tien-do/${schedule.id}/cong-viec`, { ten: 'Đổ bê tông bệ trụ T1', batDau: D1, ketThuc: '2019-06-14', hangMucId: wbsNodeId }, 201)).id;
    await call('put', chief, `/cong-viec-tien-do/${taskId}/khoi-luong`, { dong: [{ dongBoqKey: bt, khoiLuong: '40' }, { dongBoqKey: plain, khoiLuong: '12.5' }] }, 200);
    bareTaskId = (await call('post', chief, `/tien-do/${schedule.id}/cong-viec`, { ten: 'Dọn mặt bằng', batDau: D1, ketThuc: D2 }, 201)).id;
    const subSchedule = await call('post', chief, `/du-an/${projectId}/tien-do`, { ten: 'Tiến độ giao thầu giả lập M12-8', hopDongId: sub.id }, 201);
    subTaskId = (await call('post', chief, `/tien-do/${subSchedule.id}/cong-viec`, { ten: 'Thầu phụ đổ bê tông bệ trụ', batDau: D1, ketThuc: '2019-06-14' }, 201)).id;
    await call('put', chief, `/cong-viec-tien-do/${subTaskId}/khoi-luong`, { dong: [{ dongBoqKey: subLine, khoiLuong: '20' }] }, 200);

    // Nguồn: ngày D1 có nhật ký 10 m3 (và một nháp 5 m3 không tính), xuất 3 tấn hoàn 0,5 tấn, thẻ 600 + 540 phút, máy 120 phút;
    // ngày D2 chỉ có nhật ký 8 m3 (chưa có thẻ, chưa xuất vật tư).
    await diary(D1, '10');
    await diary(D1, '5', 'NHAP');
    await diary(D2, '8');
    const v1 = await voucher('PHIEU_XUAT', D1, [{ quantity: '3', value: 4_500_000n, boqLineKey: bt }], { issueTarget: 'HANG_MUC' });
    await voucher('PHIEU_HOAN', D1, [{ quantity: '0.5', value: 750_000n, boqLineKey: null, sourceLineId: v1.lines[0]!.id }], { sourceVoucherId: v1.id });
    await sheet(D1, [{ worker: workerA, minutes: 600 }, { worker: workerB, minutes: 540 }], 120);
    // Bút toán ghi tay chỉ ghi hạng mục (không dòng BOQ): vào khối "theo hạng mục".
    const other = await t.prisma.costCode.findFirstOrThrow({ where: { code: { notIn: ['NC', 'MTC', 'VL'] } } });
    await t.prisma.costEntry.create({ data: { projectId, entryDate: day(D2), wbsNodeId, costCodeId: other.id, amount: 2_000_000n, source: 'NHAP_TAY', reference: 'PC giả lập 01', description: 'Chi phí chung trụ T1 (giả lập)' } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('A.7 số 1 (dự trù): vật tư bằng đúng hàm nhu cầu M9-2 với khối lượng kế hoạch; công – máy theo định mức M21; chưa có định mức thì ghi "chưa có", không hiện 0', async () => {
    const view = await center(chief, taskId);
    expect(view.chuaGanDongBoq).toBe(false);
    const line = view.duTru!.dong.find((d) => d.dongBoq.lineKey === bt);
    const noNorm = view.duTru!.dong.find((d) => d.dongBoq.lineKey === plain);
    expect(line!.dongBoq).toMatchObject({ lineKey: bt, ma: 'BT-02' });
    expect(line!.khoiLuongKeHoach).toBe('40.0000');
    // Cùng hàm nhu cầu M9-2, chỉ đổi khối lượng đầu vào: 0,25 × 40 = 10 tấn.
    const expected = await normDemand(t.prisma as never, projectId, day('2019-06-10'), [bt, plain], new Map([[bt, 400_000n], [plain, 125_000n]]));
    expect(expected.get(`${bt}:${cement}`)).toBe(100_000n);
    expect(line!.vatTu).toEqual([expect.objectContaining({ vatTuId: cement, soLuong: '10.0000' })]);
    expect(line!.ghiChuVatTu).toBeNull();
    // 40 m3 × 1,4 giờ = 56 giờ = 7 công (480 phút một công); máy đào 40 × 0,2 = 8 giờ.
    expect(line!.cong).toBe('7.0000');
    expect(line!.gioMay).toEqual([{ loaiMay: machineType, gio: '8.0000' }]);
    expect(line!.ghiChuCongMay).toBeNull();
    // Hợp đồng nhận thầu: chỉ huy trưởng thấy đơn giá như ở BOQ; 40 × 2.000.000 + 12,5 × 300.000.
    expect([line!.donGia, line!.thanhTien]).toEqual(['2000000', '80000000']);
    expect(view.duTru!.tongThanhTien).toBe('83750000');
    // Dòng chưa có định mức nào: null kèm ghi chú, không phải 0.
    expect(noNorm).toMatchObject({ khoiLuongKeHoach: '12.5000', vatTu: null, ghiChuVatTu: NO_MATERIAL_NORM_NOTE, cong: null, gioMay: null, ghiChuCongMay: NO_LABOR_NORM_NOTE });
  });

  it('A.7 số 1 (thống kê theo ngày): khớp từng số với nhật ký đã xác nhận, phiếu xuất – hoàn, thẻ chấm công đã duyệt; ngày thiếu nguồn ghi null', async () => {
    const stats = (await center(chief, taskId)).thongKeNgay!;
    expect([stats.tuNgay, stats.denNgay, stats.catBot]).toEqual(['2019-06-01', '2019-06-10', false]);
    expect(stats.ngay.map((c) => [c.ngay, c.dongBoqKey])).toEqual([[D1, bt], [D2, bt]]);
    const [d1, d2] = stats.ngay;
    // Đối chiếu nguồn gốc.
    const confirmed = await t.prisma.siteDiaryWorkLine.aggregate({ where: { boqLineKey: bt, diary: { projectId, date: day(D1), status: 'DA_XAC_NHAN' } }, _sum: { quantity: true } });
    expect(d1!.khoiLuong).toBe(confirmed._sum.quantity!.toFixed(4)); // 10, không cộng bản nháp 5
    const minutes = await t.prisma.timesheetLaborLine.aggregate({ where: { projectId, boqLineKey: bt, timesheet: { date: day(D1), status: 'DA_DUYET' } }, _sum: { regularMinutes: true, overtimeMinutes: true } });
    expect((minutes._sum.regularMinutes ?? 0) + (minutes._sum.overtimeMinutes ?? 0)).toBe(1140);
    expect([d1!.gioCong, d1!.cong]).toEqual(['19.0000', '2.3750']);
    expect(d1!.gioMay).toEqual([{ loaiMay: machineType, gio: '2.0000' }]);
    expect(d1!.vatTu).toEqual([expect.objectContaining({ vatTuId: cement, soLuong: '2.5000' })]); // xuất 3 − hoàn 0,5
    expect(d1!.soDinhMuc.nhanCong).toMatchObject({ thucTe: '1.900000', dinhMuc: '1.400000', lechPhanVan: 3571 });
    expect(d1!.mucHaoPhi).toBe('DO');
    // Ngày D2: có khối lượng, chưa có thẻ, chưa xuất vật tư → null (chưa có), không phải 0.
    expect(d2).toMatchObject({ khoiLuong: '8.0000', gioCong: null, cong: null, gioMay: null, vatTu: null, co: ['THIEU_GIO'] });
    // Khoảng chưa bắt đầu: không có thống kê.
    const early = (await center(chief, taskId, 'ngay=2019-06-10&tuNgay=2019-05-01&denNgay=2019-05-02')).thongKeNgay!;
    expect(early.ngay).toEqual([]);
    expect(early.ghiChu).toContain('Chưa có hoạt động');
  });

  it('A.7 số 2: chỉ huy trưởng không có CHI_PHI_XEM nhận null ở thẻ chi phí và tiền thống kê; giám đốc dự án thấy chi phí theo dòng BOQ và theo hạng mục', async () => {
    const chiefView = await center(chief, taskId);
    expect(chiefView.duocXemChiPhi).toBe(false);
    expect(chiefView.chiPhi).toBeNull();
    expect(chiefView.thongKeNgay!.ngay[0]).toMatchObject({ tienNhanCong: null, tienMay: null, tienVatTu: null });
    expect(chiefView.thongKeNgay!.ngay[0]!.soDinhMuc.donGia.thucTe).toBeNull();

    const full = await center(director, taskId);
    expect(full.duocXemChiPhi).toBe(true);
    const ledger = await t.prisma.costEntry.aggregate({ where: { projectId, boqLineKey: { in: [bt, plain] } }, _sum: { amount: true }, _count: { _all: true } });
    expect(full.chiPhi!.theoDongBoq).toMatchObject({ ghiChu: null, tong: ledger._sum.amount!.toString(), soButToan: ledger._count._all });
    expect(full.chiPhi!.theoDongBoq!.tong).toBe(String(1_140_000 + 1_200_000 + 4_500_000 - 750_000));
    expect(full.chiPhi!.theoHangMuc).toMatchObject({ ghiChu: BY_WBS_NOTE, tong: '2000000', soButToan: 1 });
    expect(full.thongKeNgay!.ngay[0]).toMatchObject({ tienNhanCong: '1140000', tienMay: '1200000', tienVatTu: '3750000' });
  });

  it('A.7 số 2: người không xem được đơn giá giao thầu không thấy thành tiền dự trù; người có quyền thì thấy', async () => {
    const chiefView = await center(chief, subTaskId);
    expect(chiefView.duTru!.dong[0]).toMatchObject({ khoiLuongKeHoach: '20.0000', donGia: null, thanhTien: null });
    expect(chiefView.duTru!.tongThanhTien).toBeNull();
    expect(JSON.stringify(chiefView)).not.toContain('700000');
    const directorView = await center(director, subTaskId);
    expect(directorView.duTru!.dong[0]).toMatchObject({ donGia: '700000', thanhTien: '14000000' });
    expect(directorView.duTru!.tongThanhTien).toBe('14000000');
  });

  it('công việc chưa gắn dòng BOQ: dự trù, thống kê ghi "chưa gắn dòng BOQ — gắn ở thẻ Khối lượng"', async () => {
    const view = await center(director, bareTaskId);
    expect(view).toMatchObject({ chuaGanDongBoq: true, ghiChu: NO_BOQ_NOTE, duTru: null, thongKeNgay: null, nhatKy: { tong: 0, dong: [] } });
  });

  it('nhật ký liên quan và nút lập nhanh theo quyền ở phân hệ gốc (điền sẵn dự án – hạng mục – dòng BOQ); người dự án khác không mở được', async () => {
    const view = await center(engineer, taskId);
    expect(view.nhatKy.tong).toBe(3);
    expect(view.nhatKy.dong.map((d) => d.id).sort()).toEqual([...diaryIds].sort());
    const codes = view.lapNhanh.map((a) => a.ma);
    expect(codes).toContain('NHAT_KY'); // kỹ thuật hiện trường có NHAT_KY_LAP
    expect(codes).toContain('THE_CHAM_CONG');
    expect(codes).not.toContain('THU_CHI');
    expect(view.lapNhanh[0]!.dienSan).toMatchObject({ duAnId: projectId, hangMucId: wbsNodeId, dongBoqKey: null, dongBoqKeys: [bt, plain].sort(), congViecTienDoId: taskId });
    // M12-9b: hợp đồng của các dòng BOQ (để form gốc hiện đúng dòng BOQ) và tên công việc (nhãn liên kết khi giao việc).
    expect(view.lapNhanh[0]!.dienSan.hopDongId).toBe(contract.id);
    expect(view.lapNhanh[0]!.dienSan.tenCongViec).toContain('Đổ bê tông bệ trụ T1');
    // Kế toán không lập nhật ký nên không có nút nhật ký.
    const accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    expect((await center(accountant, taskId)).lapNhanh.map((a) => a.ma)).not.toContain('NHAT_KY');
    await call('get', outsider, `/cong-viec-tien-do/${taskId}/trung-tam-chi-phi`, undefined, 404);
    await call('get', chief, `/cong-viec-tien-do/${taskId}/trung-tam-chi-phi?tuNgay=2019-06-10&denNgay=2019-06-01`, undefined, 400);
  });
});
