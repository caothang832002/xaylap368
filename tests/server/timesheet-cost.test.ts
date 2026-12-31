// M13-9 (docs/49 mục 4.8, 4.9; kiểm thử bắt buộc 7, 8 phần sổ, 13): sổ chi phí M12 nguồn CHAM_CONG, CA_MAY khi duyệt thẻ chấm công
// (làm tròn một lần mỗi bút toán, tổ thầu phụ/khoán không ghi, máy thuê không ghi, đính chính đảo rồi ghi mới, thiếu đơn giá và ghi bù,
// dựng lại sổ khớp), phiếu xuất cho máy vào khoản mục MTC và máy "đã gồm nhiên liệu", nút "Lấy từ chấm công" ở nhật ký và lệch số người.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { costConfigOf, DEFAULT_COST_CONFIG } from '../../app/server/src/cost/cost-calc.js';
import { laborEntryAmount, machineHourAmount, machineShiftAmount } from '../../app/server/src/cost/timesheet-cost.js';
import { minutesToHoursText } from '../../app/server/src/diary/diary-timesheet.js';
import { machineConfigOf } from '../../app/server/src/machines/machine-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('M13-9: phép tính tiền nhân công, ca máy (hàm thuần)', () => {
  it('bài 7: nhân công = (phút thường + phút làm thêm × hệ số) ÷ phút một công × đơn giá, làm tròn nửa lên MỘT lần đến đồng', () => {
    expect(laborEntryAmount(480, 0, 10_000, 480, 400_000n)).toBe(400_000n);
    expect(laborEntryAmount(450, 0, 10_000, 480, 333_333n)).toBe(312_500n); // 312.499,6875 → 312.500
    expect(laborEntryAmount(180, 60, 10_000, 480, 400_000n)).toBe(200_000n); // hệ số 1,0: làm thêm tính như giờ thường
    expect(laborEntryAmount(180, 60, 15_000, 480, 400_000n)).toBe(225_000n); // hệ số 1,5 do 368 nhập
    expect(laborEntryAmount(1, 0, 10_000, 480, 1n)).toBe(0n); // 0,002 đồng → 0
    expect(laborEntryAmount(240, 0, 10_000, 480, 1n)).toBe(1n); // 0,5 đồng → 1 (nửa lên)
  });

  it('ca máy: theo giờ (giờ chờ chỉ tính khi cấu hình có tỷ lệ); theo ca chia một ca theo phút chạy của từng dòng', () => {
    expect(machineHourAmount(270, 60, 0, 600_000n)).toBe(2_700_000n);
    expect(machineHourAmount(270, 60, 5_000, 600_000n)).toBe(3_000_000n); // 4,5 giờ + 1 giờ chờ × 50%
    expect(machineHourAmount(50, 0, 0, 100_000n)).toBe(83_333n);
    expect([machineShiftAmount(200, 300, 2_000_000n), machineShiftAmount(100, 300, 2_000_000n)]).toEqual([1_333_333n, 666_667n]);
    expect(machineShiftAmount(0, 300, 2_000_000n)).toBe(0n);
    expect(machineConfigOf({}).tyLeGioChoPhanVan).toBe(0); // mặc định giờ chờ không tính
  });

  it('cấu hình chiPhi: hai nguồn mới mặc định NC, MTC; cấu hình lưu trước M13-9 giữ nguyên các nguồn cũ người dùng đã đặt', () => {
    expect(DEFAULT_COST_CONFIG.khoanMucTheoNguon).toMatchObject({ CHAM_CONG: 'NC', CA_MAY: 'MTC', TRAM_TRON: 'VL' });
    expect(DEFAULT_COST_CONFIG.khoanMucXuatChoMay).toBe('MTC');
    const old = costConfigOf({ khoanMucTheoNguon: { KHO_XUAT: 'VL.KHO', THAU_PHU: 'TP', HOA_DON_NCC: 'VL' }, nguongSapVuotPhanVan: 8000, nguongVuotPhanVan: 9000, giaKhoXuat: 'GIA_XUAT_SO_KHO' });
    expect(old.khoanMucTheoNguon).toEqual({ KHO_XUAT: 'VL.KHO', THAU_PHU: 'TP', HOA_DON_NCC: 'VL', CHAM_CONG: 'NC', CA_MAY: 'MTC', TRAM_TRON: 'VL', BANG_LUONG: 'CPC' }); // M19-6: thêm nguồn BANG_LUONG mặc định CPC
    expect(old.nguongSapVuotPhanVan).toBe(8000);
  });

  it('bài 13: giờ máy điền vào nhật ký dạng chuỗi tối đa 4 chữ số lẻ', () => {
    expect([minutesToHoursText(270), minutesToHoursText(480), minutesToHoursText(50), minutesToHoursText(600)]).toEqual(['4.5', '8', '0.8333', '10']);
  });
});

describe.skipIf(!hasDatabase)('M13-9: ghi sổ chi phí khi duyệt thẻ chấm công, nối nhật ký (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let chief: TestUser;
  let engineer: TestUser;
  let accountant: TestUser;
  let foreman: TestUser;
  let outsider: TestUser;
  let otherEngineer: TestUser;
  let otherChief: TestUser;
  let wbs1: string;
  let wbs2: string;
  let crew368: string;
  let crewKhoan: string;
  const w: Record<string, string> = {};
  const m: Record<string, string> = {};
  let sheet1: string;
  let correction1: string;

  const call = async (method: 'post' | 'get' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const codeId = async (code: string) => (await t.prisma.costCode.findUniqueOrThrow({ where: { code } })).id;
  // Bút toán ghi trong cùng giao dịch có cùng thời điểm tạo: xếp theo số tiền giảm dần để so cố định.
  const ledgerOf = async (sheetId: string) => (await t.prisma.costEntry.findMany({ where: { projectId, sourceId: { startsWith: `${sheetId}/` } } })).sort((a, b) => (a.amount === b.amount ? 0 : a.amount > b.amount ? -1 : 1));
  const sum = (rows: { amount: bigint }[]) => rows.reduce((s, r) => s + r.amount, 0n);
  const approve = async (id: string, author = engineer, approver = chief) => {
    await call('post', author, `/cham-cong/${id}/gui-duyet`, {}, 201);
    return call('post', approver, `/cham-cong/${id}/duyet`, {}, 201);
  };
  /** Nội dung thẻ 1: A chia hai dòng (có làm thêm), B lẻ để thấy làm tròn, C chưa có đơn giá; ba máy (368 theo giờ, thuê, 368 theo ca). */
  const sheet1Content = (bMinutes: number) => ({
    congNhan: [
      { congNhanId: w.A, coMat: 'CO_MAT', phutThuong: 480, phutLamThem: 60 },
      { congNhanId: w.B, coMat: 'CO_MAT', phutThuong: bMinutes },
      { congNhanId: w.C, coMat: 'CO_MAT', phutThuong: 480 },
      { congNhanId: w.E, coMat: 'VANG_CO_PHEP' },
    ],
    phanBo: [
      { congNhanId: w.A, hangMucId: wbs1, moTa: 'Buộc thép trụ (giả lập)', phutThuong: 300 },
      { congNhanId: w.A, hangMucId: wbs2, moTa: 'Cốp pha (giả lập)', phutThuong: 180, phutLamThem: 60 },
      { congNhanId: w.B, hangMucId: wbs1, phutThuong: bMinutes },
      { congNhanId: w.C, hangMucId: wbs1, phutThuong: 480 },
    ],
    may: [
      { mayId: m.gio, hangMucId: wbs1, phutChay: 270, phutCho: 60, lyDoCho: 'Chờ vật tư' },
      { mayId: m.thue, hangMucId: wbs1, phutChay: 480 },
      { mayId: m.ca, hangMucId: wbs1, phutChay: 200 },
      { mayId: m.ca, hangMucId: wbs2, phutChay: 100 },
    ],
  });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (sổ chi phí chấm công)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (M13-9)');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    foreman = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    otherEngineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProjectId }]);
    otherChief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    outsider = otherChief;
    wbs1 = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('HM'), name: 'Trụ T1 giả lập', kind: 'TRU' } })).id;
    wbs2 = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('HM'), name: 'Trụ T2 giả lập', kind: 'TRU' } })).id;
    crew368 = (await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Cốt thép giả lập', kind: 'CUA_368', costMode: 'THEO_CONG' } })).id;
    crewKhoan = (await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Khoán giả lập', kind: 'KHOAN', costMode: 'KHONG_GHI' } })).id;
    const trade = `Thợ sắt M13-9 ${uniq('n')}`; // nghề riêng để đơn giá theo nghề của bài khác không lẫn vào
    const worker = async (key: string, extra: object = {}) => {
      w[key] = (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: `Công nhân ${key} giả lập`, trade, kind: 'BIEN_CHE', ...extra } })).id;
    };
    await worker('A', { grade: 3, crewId: crew368 });
    await worker('B', { grade: 2, crewId: crew368 });
    await worker('C', { trade: `Thợ hàn M13-9 ${uniq('n')}`, crewId: crew368 });
    await worker('D', { crewId: crewKhoan, grade: 3 });
    await worker('E', { grade: 3, crewId: crew368 });
    // Đơn giá công: A theo nghề × bậc 3, đổi từ 15/11; B riêng người (ghi đè); C chưa có.
    await t.prisma.laborRate.createMany({
      data: [
        { trade, grade: 3, effectiveFrom: new Date('2026-01-01'), amount: 400_000n },
        { trade, grade: 3, effectiveFrom: new Date('2026-11-15'), amount: 450_000n },
        { trade, grade: 2, effectiveFrom: new Date('2026-01-01'), amount: 350_000n },
        { workerId: w.B, effectiveFrom: new Date('2026-01-01'), amount: 333_333n },
      ],
    });
    const machine = async (key: string, ownership: 'CUA_368' | 'THUE', measure: 'GIO_MAY' | 'CA') => {
      m[key] = (await t.prisma.machine.create({ data: { code: uniq('MAY'), name: `Máy ${key} giả lập`, machineType: 'Máy đào', ownership, measure } })).id;
    };
    await machine('gio', 'CUA_368', 'GIO_MAY');
    await machine('thue', 'THUE', 'GIO_MAY');
    await machine('ca', 'CUA_368', 'CA');
    await t.prisma.machineRate.createMany({
      data: [
        { machineId: m.gio, effectiveFrom: new Date('2026-01-01'), amount: 600_000n, unit: 'GIO' },
        { machineId: m.thue, effectiveFrom: new Date('2026-01-01'), amount: 900_000n, unit: 'GIO' },
        { machineId: m.ca, effectiveFrom: new Date('2026-01-01'), amount: 2_000_000n, unit: 'CA' },
      ],
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('bài 7: duyệt thẻ ghi nhân công theo đơn giá hiệu lực tại ngày thẻ (làm tròn mỗi bút toán), máy 368 theo giờ/ca, không ghi máy thuê, tổ khoán; thiếu đơn giá thì vào danh sách', async () => {
    const created = await call('post', engineer, `/du-an/${projectId}/cham-cong`, { khoaDongBo: uniq('k'), ngay: '2026-11-10', ca: 'CA_NGAY', toDoiId: crew368, ...sheet1Content(450) }, 201);
    sheet1 = created.id;
    expect(await ledgerOf(sheet1)).toEqual([]); // chưa duyệt chưa ghi
    await approve(sheet1);
    const rows = await ledgerOf(sheet1);
    const [nc, mtc] = [await codeId('NC'), await codeId('MTC')];
    const labor = rows.filter((r) => r.source === 'CHAM_CONG');
    const machines = rows.filter((r) => r.source === 'CA_MAY');
    expect(labor.map((r) => [r.amount, r.wbsNodeId, r.costCodeId, r.entryDate.toISOString().slice(0, 10)])).toEqual([
      [312_500n, wbs1, nc, '2026-11-10'], // B 450 / 480 × 333.333 = 312.499,6875 → 312.500
      [250_000n, wbs1, nc, '2026-11-10'], // A 300 phút × 400.000 / 480
      [200_000n, wbs2, nc, '2026-11-10'], // A (180 + 60 × 1,0) / 480 × 400.000
    ]);
    expect(labor[1].description).toContain('Công nhân A giả lập');
    expect(machines.map((r) => [r.amount, r.wbsNodeId, r.costCodeId])).toEqual([
      [2_700_000n, wbs1, mtc], // 4,5 giờ chạy × 600.000 (giờ chờ không tính)
      [1_333_333n, wbs1, mtc], // một ca 2.000.000 chia 200/300
      [666_667n, wbs2, mtc], //                     và 100/300
    ]);
    expect(rows.some((r) => r.description.includes('Máy thue'))).toBe(false); // máy thuê đi qua hóa đơn nhà cung cấp

    // Tổ khoán: không ghi (chi phí đi qua hợp đồng khoán).
    const khoan = await call('post', engineer, `/du-an/${projectId}/cham-cong`, {
      khoaDongBo: uniq('k'), ngay: '2026-11-10', ca: 'CA_NGAY', toDoiId: crewKhoan,
      congNhan: [{ congNhanId: w.D, coMat: 'CO_MAT', phutThuong: 480 }], phanBo: [{ congNhanId: w.D, hangMucId: wbs1, phutThuong: 480 }],
    }, 201);
    await approve(khoan.id);
    expect(await ledgerOf(khoan.id)).toEqual([]);
    // GY-0053: chi tiết thẻ trả cách ghi chi phí của tổ để giao diện báo "không ghi vào Sổ chi phí"; tổ khoán không vào "Chưa có đơn giá".
    expect((await call('get', chief, `/cham-cong/${khoan.id}`, undefined, 200)).cheDoChiPhiToDoi).toBe('KHONG_GHI');
    expect((await call('get', accountant, `/du-an/${projectId}/chi-phi/thieu-don-gia`, undefined, 200)).some((r: { theChamCongId: string }) => r.theChamCongId === khoan.id)).toBe(false);

    // Đơn giá hiệu lực tại ngày thẻ: từ 15/11 A là 450.000.
    const later = await call('post', engineer, `/du-an/${projectId}/cham-cong`, {
      khoaDongBo: uniq('k'), ngay: '2026-11-16', ca: 'CA_NGAY', toDoiId: crew368,
      congNhan: [{ congNhanId: w.A, coMat: 'CO_MAT', phutThuong: 480 }], phanBo: [{ congNhanId: w.A, hangMucId: wbs1, phutThuong: 480 }],
    }, 201);
    await approve(later.id);
    expect((await ledgerOf(later.id)).map((r) => r.amount)).toEqual([450_000n]);

    // C chưa có đơn giá: không có bút toán, có trong danh sách thiếu (không lộ số tiền). Đội trưởng không xem được; người ngoài không thấy dự án.
    const missing = await call('get', accountant, `/du-an/${projectId}/chi-phi/thieu-don-gia`, undefined, 200);
    expect(missing).toEqual([expect.objectContaining({ loai: 'CONG_NHAN', theChamCongId: sheet1, doiTuongId: w.C, ten: 'Công nhân C giả lập', gio: 8 })]);
    await call('get', foreman, `/du-an/${projectId}/chi-phi/thieu-don-gia`, undefined, 403);
    await call('get', outsider, `/du-an/${projectId}/chi-phi/thieu-don-gia`, undefined, 404);
  });

  it('bài 7: đính chính được duyệt thì ghi đảo phần của thẻ cũ rồi ghi theo thẻ mới, trong cùng lần duyệt', async () => {
    const before = await ledgerOf(sheet1);
    const correction = await call('post', engineer, `/cham-cong/${sheet1}/dinh-chinh`, { khoaDongBo: uniq('k'), lyDo: 'B làm đủ 8 giờ (giả lập)', ...sheet1Content(480) }, 201);
    correction1 = correction.id;
    expect((await ledgerOf(sheet1)).length).toBe(before.length); // chờ duyệt: chưa đổi sổ
    expect(correction.trangThai).toBe('CHO_DUYET'); // bản đính chính gửi duyệt ngay
    await call('post', chief, `/cham-cong/${correction1}/duyet`, {}, 201);
    const old = await ledgerOf(sheet1);
    const reversals = old.filter((r) => r.amount < 0n);
    expect(reversals.length).toBe(before.length);
    expect(old.length).toBe(2 * before.length);
    expect(reversals.every((r) => r.amount < 0n && r.description.startsWith('Đảo:'))).toBe(true);
    expect(sum(old)).toBe(0n); // thẻ cũ hết hiệu lực: số ròng 0
    const fresh = await ledgerOf(correction1);
    expect(fresh.filter((r) => r.source === 'CHAM_CONG').map((r) => r.amount)).toEqual([333_333n, 250_000n, 200_000n]); // B 480/480 × 333.333
    expect(sum(fresh.filter((r) => r.source === 'CA_MAY'))).toBe(4_700_000n);
    // Bút toán đảo ghi trước bút toán mới.
    expect(Math.max(...reversals.map((r) => r.createdAt.getTime()))).toBeLessThanOrEqual(Math.min(...fresh.map((r) => r.createdAt.getTime())));
  });

  it('bài 7: bổ sung đơn giá rồi ghi bù; dựng lại sổ ra đúng bằng sổ đang có', async () => {
    // Danh sách thiếu giờ trỏ về thẻ đang hiệu lực (bản đính chính).
    expect((await call('get', accountant, `/du-an/${projectId}/chi-phi/thieu-don-gia`, undefined, 200)).map((r: { theChamCongId: string }) => r.theChamCongId)).toEqual([correction1]);
    await call('post', foreman, `/du-an/${projectId}/chi-phi/thieu-don-gia/ghi-bu`, undefined, 403);
    const worker = await t.prisma.worker.findUniqueOrThrow({ where: { id: w.C } });
    await t.prisma.laborRate.create({ data: { trade: worker.trade, effectiveFrom: new Date('2026-01-01'), amount: 420_000n } });
    const backfill = await call('post', accountant, `/du-an/${projectId}/chi-phi/thieu-don-gia/ghi-bu`, undefined, 201);
    expect(backfill).toMatchObject({ soButToanGhiBu: 1, conThieuDonGia: 0 });
    expect((await ledgerOf(correction1)).filter((r) => r.source === 'CHAM_CONG').map((r) => r.amount)).toEqual([420_000n, 333_333n, 250_000n, 200_000n]);
    expect(await call('post', accountant, `/du-an/${projectId}/chi-phi/thieu-don-gia/ghi-bu`, undefined, 201)).toMatchObject({ soButToanGhiBu: 0 }); // chạy lại không ghi trùng
    expect(await call('get', accountant, `/du-an/${projectId}/chi-phi/thieu-don-gia`, undefined, 200)).toEqual([]);

    const rebuilt = await call('post', accountant, `/du-an/${projectId}/chi-phi/so/dung-lai`, undefined, 201);
    expect(rebuilt).toMatchObject({ khop: true, chenhLech: [], khoanMucThieu: [] });
    const total = sum(await t.prisma.costEntry.findMany({ where: { projectId, source: { in: ['CHAM_CONG', 'CA_MAY'] } } }));
    expect(total).toBe(250_000n + 200_000n + 333_333n + 420_000n + 4_700_000n + 450_000n);
    expect(rebuilt.tongDungLai).toBe(rebuilt.tongSoTuGom);
  });

  it('bài 8 (phần sổ): phiếu xuất cho máy vào khoản mục MTC; máy có đơn giá "đã gồm nhiên liệu" thì dòng nhiên liệu không ghi tiền, phụ tùng vẫn ghi', async () => {
    const supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: null }, { role: 'THU_KHO', projectId: null }]);
    const keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    const equipmentDept = await createUser(t.prisma, [{ role: 'PHONG_THIET_BI', projectId: null }]);
    const diesel = (await call('post', supply, '/vat-tu', { ma: uniq('DAU'), ten: 'Dầu diesel giả lập (M13-9)', donVi: 'lít' }, 201)).id;
    const filter = (await call('post', supply, '/vat-tu', { ma: uniq('LOC'), ten: 'Lọc dầu giả lập (M13-9)', donVi: 'cái' }, 201)).id;
    const warehouseId = (await call('post', supply, '/kho', { ma: uniq('KCT'), ten: 'Kho công trình giả lập (M13-9)', loai: 'CONG_TRINH', projectId }, 201)).id;
    const receipt = await call('post', supply, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_NHAP', ngay: '2026-11-01', dong: [{ vatTuId: diesel, soLuong: '1000', donGia: '20000' }, { vatTuId: filter, soLuong: '10', donGia: '350000' }] }, 201);
    await call('post', supply, `/phieu-kho/${receipt.id}/ghi-so`, {}, 201);
    const withFuel = await t.prisma.machine.create({ data: { code: uniq('MAY'), name: 'Máy lu giả lập (gồm nhiên liệu)', machineType: 'Máy lu', ownership: 'CUA_368', fuelMaterialId: diesel } });
    const plain = await t.prisma.machine.create({ data: { code: uniq('MAY'), name: 'Máy đào giả lập (không gồm nhiên liệu)', machineType: 'Máy đào', ownership: 'CUA_368', fuelMaterialId: diesel } });
    await t.prisma.machineRate.createMany({ data: [{ machineId: withFuel.id, effectiveFrom: new Date('2026-01-01'), amount: 700_000n, unit: 'GIO', includesFuel: true }, { machineId: plain.id, effectiveFrom: new Date('2026-01-01'), amount: 600_000n, unit: 'GIO' }] });
    const order = await call('post', foreman, '/lenh-sua-chua', { mayId: withFuel.id, duAnId: projectId, moTa: 'Thay lọc (giả lập)', mucDo: 'VAN_CHAY' }, 201);
    void equipmentDept;
    const issue = async (machineId: string, lines: object[]) => {
      const v = await call('post', keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-11-20', doiTuongXuat: 'MAY_THI_CONG', mayId: machineId, dong: lines }, 201);
      await call('post', keeper, `/phieu-kho/${v.id}/ghi-so`, {}, 201);
      return t.prisma.costEntry.findMany({ where: { source: 'KHO_XUAT', sourceId: { startsWith: `${v.id}/` } } });
    };
    const mtc = await codeId('MTC');
    const a = await issue(withFuel.id, [{ vatTuId: diesel, soLuong: '50' }, { vatTuId: filter, soLuong: '1', lenhSuaChuaId: order.id }]);
    expect(a.map((r) => [r.amount, r.costCodeId])).toEqual([[350_000n, mtc]]); // chỉ phụ tùng; 50 lít dầu đã nằm trong đơn giá ca máy
    expect(await t.prisma.fuelLog.count({ where: { machineId: withFuel.id } })).toBe(1); // lần đổ vẫn ghi để đối chiếu tiêu hao
    const b = await issue(plain.id, [{ vatTuId: diesel, soLuong: '50' }]);
    expect(b.map((r) => [r.amount, r.costCodeId])).toEqual([[1_000_000n, mtc]]);
    expect((await call('post', accountant, `/du-an/${projectId}/chi-phi/so/dung-lai`, undefined, 201)).khop).toBe(true);
  });

  it('bài 13: "Lấy từ chấm công" chỉ lấy thẻ đã duyệt còn hiệu lực cùng dự án, ngày, ca; nhật ký hiện lệch số người, không chặn', async () => {
    // Nhiễu: thẻ chưa duyệt cùng ngày, thẻ ca đêm đã duyệt, thẻ dự án khác cùng ngày.
    const draftCrew = (await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Nháp giả lập', kind: 'CUA_368', costMode: 'THEO_CONG' } })).id;
    const one = (crewId: string, workerId: string, extra: object = {}) => ({ khoaDongBo: uniq('k'), ngay: '2026-11-10', ca: 'CA_NGAY', toDoiId: crewId, congNhan: [{ congNhanId: workerId, coMat: 'CO_MAT', phutThuong: 240 }], phanBo: [{ congNhanId: workerId, hangMucId: wbs1, phutThuong: 240 }], ...extra });
    await call('post', engineer, `/du-an/${projectId}/cham-cong`, one(draftCrew, w.E), 201);
    const night = await call('post', engineer, `/du-an/${projectId}/cham-cong`, one(draftCrew, w.E, { ca: 'CA_DEM' }), 201);
    await approve(night.id);
    const otherWbs = (await t.prisma.wbsNode.create({ data: { projectId: otherProjectId, code: uniq('HM'), name: 'Mố giả lập', kind: 'TRU' } })).id;
    const elsewhere = await call('post', otherEngineer, `/du-an/${otherProjectId}/cham-cong`, { ...one(draftCrew, w.D), ngay: '2026-11-11', phanBo: [{ congNhanId: w.D, hangMucId: otherWbs, phutThuong: 240 }] }, 201);
    await approve(elsewhere.id, otherEngineer, otherChief);

    await call('get', foreman, `/du-an/${projectId}/nhat-ky/tu-cham-cong?ngay=2026-11-10&ca=CA_NGAY`, undefined, 403);
    await call('get', engineer, `/du-an/${projectId}/nhat-ky/tu-cham-cong?ngay=10/11/2026&ca=CA_NGAY`, undefined, 400);
    const s = await call('get', engineer, `/du-an/${projectId}/nhat-ky/tu-cham-cong?ngay=2026-11-10&ca=CA_NGAY`, undefined, 200);
    expect(s.soThe).toBe(2); // bản đính chính của thẻ 1 và thẻ tổ khoán; thẻ cũ đã hết hiệu lực, thẻ nháp không tính
    expect(s.nhanLuc).toEqual([
      { toDoiId: crew368, ten: 'Tổ Cốt thép giả lập', soLuong: '3', donVi: 'người', donViThiCongId: null }, // A, B, C có mặt; E vắng
      { toDoiId: crewKhoan, ten: 'Tổ Khoán giả lập', soLuong: '1', donVi: 'người', donViThiCongId: null },
    ]);
    expect(s.thietBi).toEqual([
      { mayId: m.ca, ten: expect.stringContaining('Máy ca giả lập'), soLuong: '5', donVi: 'giờ' },
      { mayId: m.gio, ten: expect.stringContaining('Máy gio giả lập'), soLuong: '4.5', donVi: 'giờ' },
      { mayId: m.thue, ten: expect.stringContaining('Máy thue giả lập'), soLuong: '8', donVi: 'giờ' },
    ]);
    expect(JSON.stringify(s)).not.toMatch(/donGia|soTien|amount/);
    const empty = await call('get', engineer, `/du-an/${projectId}/nhat-ky/tu-cham-cong?ngay=2026-11-12&ca=CA_NGAY`, undefined, 200);
    expect(empty).toEqual({ soThe: 0, nhanLuc: [], thietBi: [] });

    // Nhật ký ghi 5 người: lệch +1 so với 4 người có mặt trên thẻ đã duyệt; vẫn gửi xác nhận được.
    const diary = await call('post', engineer, `/du-an/${projectId}/nhat-ky`, {
      khoaDongBo: randomUUID(), ngay: '2026-11-10', ca: 'CA_NGAY', thoiTiet: { sang: 'Nắng' }, congViec: [{ viTri: 'Trụ T1', moTa: 'Buộc thép (giả lập)' }],
      nhanLuc: [{ ten: 'Tổ Cốt thép giả lập', soLuong: '3' }, { ten: 'Tổ Khoán giả lập', soLuong: '2' }], thietBi: s.thietBi.map((x: { ten: string; soLuong: string; donVi: string }) => ({ ten: x.ten, soLuong: x.soLuong, donVi: x.donVi })),
    }, 201);
    const detail = await call('get', engineer, `/nhat-ky/${diary.id}`, undefined, 200);
    expect(detail.chamCong).toMatchObject({ soThe: 2, soNguoiNhatKy: 5, soNguoiChamCong: 4, lech: 1 });
    expect(detail.chamCong.thongBao).toContain('không chặn');
    const other = await call('post', engineer, `/du-an/${projectId}/nhat-ky`, { khoaDongBo: randomUUID(), ngay: '2026-11-12', ca: 'CA_NGAY', thoiTiet: { sang: 'Nắng' }, congViec: [{ viTri: 'Trụ T1', moTa: 'Dọn mặt bằng' }], nhanLuc: [{ ten: 'Công nhân', soLuong: '2' }] }, 201);
    expect((await call('get', engineer, `/nhat-ky/${other.id}`, undefined, 200)).chamCong).toBeNull();
  });
});
