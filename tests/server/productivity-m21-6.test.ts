// M21-6 (docs/54 mục 3.5, 4.6, 4.7, 4.11; kiểm thử bắt buộc M21 số 11, 12): năng suất thực tế theo loại công việc, tổ đội (chỉ khi xác định
// được khối lượng tổ), máy; không có năng suất từng người; kết thúc hạng mục đề xuất bộ số liệu tham khảo, loại ngày bất thường bắt buộc lý
// do, người lập không tự duyệt, bộ đã duyệt không sửa; hàm tra cứu chỉ trả bộ đã duyệt, rỗng khi chưa có, tiền null khi không có
// CHI_PHI_XEM. Dữ liệu trong tệp này đều là giả lập (tháng 6/2019).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recomputeDailyUnitCost } from '../../app/server/src/output/daily-unit-cost.js';
import {
  idleRatioBp, priceMonthOf, productivityByCrew, productivityByMachine, referenceDays, referenceValues, unitsPerHour, unitsPerWorkday, type CrewDay, type LineDayFact,
} from '../../app/server/src/output/productivity-actual-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const crewDay = (kind: CrewDay['kind'], minutes: number, reported: bigint | null = null): CrewDay => ({ kind, laborMinutes: minutes, workdays: BigInt(Math.round((minutes * 10_000) / 480)), reportedQuantity: reported });
const lineDay = (date: string, quantity: bigint, crews: [string, CrewDay][], machines: [string, { machineType: string; runMinutes: number; idleMinutes: number }][] = []): LineDayFact => ({
  date, boqLineKey: 'bt', workTypeId: 'wt', wbsNodeId: 'hm', conversionFactor: null, quantity, standardQuantity: quantity, crews: new Map(crews), machines: new Map(machines),
});

describe('M21-6: hàm thuần năng suất và bộ số liệu', () => {
  it('đv/công, đv/giờ máy 4 chữ số lẻ; tỷ lệ giờ chờ phần vạn; tháng giá là tháng của ngày giữa', () => {
    expect(unitsPerWorkday(150_000n, 30_000n)).toBe(50_000n);
    expect(unitsPerWorkday(100_000n, 0n)).toBeNull();
    expect(unitsPerHour(100_000n, 120)).toBe(50_000n);
    expect(idleRatioBp(120, 30)).toBe(2000);
    expect(priceMonthOf('2019-06-03', '2019-07-29')).toBe('2019-07-01');
    expect(priceMonthOf('2019-06-03', '2019-06-03')).toBe('2019-06-01');
  });

  it('M21 số 11: năng suất theo tổ — tổ ghi khối lượng thì theo khối lượng tổ; một tổ làm thì cả khối lượng; hai tổ không ghi khối lượng tổ thì không chia', () => {
    const facts = [
      lineDay('2019-06-03', 100_000n, [['to1', crewDay('CUA_368', 960)]]),
      lineDay('2019-06-04', 120_000n, [['to1', crewDay('CUA_368', 900)], ['to2', crewDay('KHOAN', 900)]]),
      lineDay('2019-06-05', 80_000n, [['to1', crewDay('CUA_368', 480, 50_000n)], ['to2', crewDay('KHOAN', 480, 30_000n)]]),
    ];
    const r = productivityByCrew(facts);
    expect(r.unsplit).toBe(1);
    const to1 = r.rows.find((x) => x.crewId === 'to1')!;
    expect([to1.days, to1.standardQuantity, to1.workdays]).toEqual([2, 150_000n, 30_000n]); // 10 + 5 m3 trên 2 + 1 công
    expect(r.rows.find((x) => x.crewId === 'to2')).toMatchObject({ days: 1, standardQuantity: 30_000n });
    // Kết quả chỉ đến tổ: không có trường nào của từng người.
    expect(Object.keys(to1).sort()).toEqual(['crewId', 'days', 'laborMinutes', 'standardQuantity', 'workTypeId', 'workdays']);
    // Theo máy: chỉ ngày máy chạy một mình trên dòng.
    const machineFacts = [
      lineDay('2019-06-03', 100_000n, [['to1', crewDay('CUA_368', 480)]], [['m1', { machineType: 'Máy đào', runMinutes: 120, idleMinutes: 30 }]]),
      lineDay('2019-06-04', 100_000n, [['to1', crewDay('CUA_368', 480)]], [['m1', { machineType: 'Máy đào', runMinutes: 60, idleMinutes: 0 }], ['m2', { machineType: 'Máy đào', runMinutes: 60, idleMinutes: 0 }]]),
    ];
    expect(productivityByMachine(machineFacts)).toEqual([{ machineId: 'm1', machineType: 'Máy đào', workTypeId: 'wt', days: 1, standardQuantity: 100_000n, runMinutes: 120, idleMinutes: 30 }]);
  });

  it('M21 số 12 (phần tính): bộ số liệu tính trên ngày đầy đủ trừ ngày bị loại; đơn giá chỉ khi mọi ngày có giá thành ngày', () => {
    const facts = [
      lineDay('2019-06-03', 100_000n, [['to1', crewDay('CUA_368', 960)]]),
      lineDay('2019-06-04', 120_000n, [['to1', crewDay('CUA_368', 1800)]]),
      lineDay('2019-06-06', 0n, [['to1', crewDay('CUA_368', 480)]]), // có giờ mà không có khối lượng: không phải ngày đầy đủ
    ];
    const costs = new Map([['2019-06-03|bt', { amount: 1_000_000n, materials: new Map([['xm', 25_000n]]) }]]);
    const days = referenceDays(facts, costs);
    expect(days.map((d) => d.date)).toEqual(['2019-06-03', '2019-06-04']);
    const all = referenceValues(days, new Set());
    expect(all.find((v) => v.kind === 'GIO_CONG_TREN_DV')).toMatchObject({ rate: 2_090_909n, basisQuantity: 220_000n, daysWithData: 2, daysExcluded: 0 }); // 46 giờ / 22
    expect(all.some((v) => v.kind === 'DON_GIA_TRUC_TIEP')).toBe(false); // ngày 04 chưa có giá thành ngày
    const cut = referenceValues(days, new Set(['2019-06-04']));
    expect(cut.find((v) => v.kind === 'GIO_CONG_TREN_DV')).toMatchObject({ rate: 1_600_000n, daysWithData: 1, daysExcluded: 1 });
    expect(cut.find((v) => v.kind === 'VAT_TU_TREN_DV')).toMatchObject({ materialId: 'xm', rate: 250_000n });
    expect(cut.find((v) => v.kind === 'DON_GIA_TRUC_TIEP')).toMatchObject({ amount: 100_000n });
    expect(referenceValues(days, new Set(['2019-06-03', '2019-06-04']))).toEqual([]);
  });
});

describe.skipIf(!hasDatabase)('M21-6: năng suất thực tế và bộ số liệu tham khảo (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let chief: TestUser;
  let director: TestUser;
  let outsider: TestUser;
  let officer: TestUser;
  let contract: ContractFixture;
  let bt: string;
  let hm: string;
  let hmChild: string;
  let workTypeId: string;
  let otherWorkTypeId: string;
  const crews: Record<string, string> = {};
  const workers: Record<string, string> = {};
  let m1: string;
  let m2: string;
  let machineType: string;
  let setId: string;

  const call = async (method: 'post' | 'get' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const diary = async (date: string, quantity: string) => {
    const d = await t.prisma.siteDiary.create({ data: { projectId, contractId: contract.id, date: day(date), shift: 'CA_NGAY', authorId: chief.id, status: 'DA_XAC_NHAN', syncKey: uniq('NK') } });
    await t.prisma.siteDiaryWorkLine.create({ data: { projectId, diaryId: d.id, boqLineKey: bt, quantity, description: 'Đắp nền giả lập', sortOrder: 0 } });
  };
  /** Thẻ đã duyệt của một tổ: phút công trên dòng BOQ (một dòng phân bổ mỗi công nhân), khối lượng tổ tự ghi (tùy chọn), giờ máy. */
  const sheet = async (date: string, crew: string, minutes: number[], reported?: string, machines: { id: string; run: number; idle?: number }[] = []) => {
    const s = await t.prisma.timesheet.create({
      data: {
        projectId, date: day(date), shift: 'CA_NGAY', crewId: crews[crew]!, authorId: chief.id, status: 'DA_DUYET', syncKey: uniq('CC'), minutesPerWorkday: 480,
        laborLines: { create: minutes.map((m, i) => ({ projectId, workerId: workers[`${crew}${i}`]!, boqLineKey: bt, regularMinutes: m, sortOrder: i })) },
        quantities: reported ? { create: [{ projectId, boqLineKey: bt, quantity: reported }] } : undefined,
        machineLines: { create: machines.map((m, i) => ({ projectId, machineId: m.id, boqLineKey: bt, runMinutes: m.run, idleMinutes: m.idle ?? 0, sortOrder: i })) },
      },
      include: { laborLines: true },
    });
    return s;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập M21-6 (năng suất)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập M21-6');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M21-6', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M21-6', ['THANH_VIEN_LIEN_DANH'], true);
    hm = (await t.prisma.wbsNode.create({ data: { projectId, kind: 'HANG_MUC', code: uniq('HM'), name: 'Nền đường giả lập', sortOrder: 1 } })).id;
    hmChild = (await t.prisma.wbsNode.create({ data: { projectId, kind: 'HANG_MUC', code: uniq('HM'), name: 'Đoạn Km0 giả lập', parentId: hm, sortOrder: 2 } })).id;
    contract = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-NS'), ngayKy: '2019-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000',
      phan: [{ ma: 'P1', ten: 'Đường', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    bt = ((await api(t.app, officer).post(`/phien-ban/${contract.versions[0].id}/boq`).send({
      phanId: contract.parts[0].id, maHieu: 'DN-01', noiDung: 'Đắp nền K95 giả lập', donVi: 'm3', khoiLuong: '1000', donGia: '100000', hangMucId: hmChild,
    }).expect(201)).body as { lineKey: string }).lineKey;
    await activateVersion(t.prisma, contract.versions[0].id, '2019-01-01');
    workTypeId = (await t.prisma.workType.create({ data: { code: uniq('LCV'), name: 'Đắp nền giả lập', standardUnit: 'm3' } })).id;
    otherWorkTypeId = (await t.prisma.workType.create({ data: { code: uniq('LCV'), name: 'Loại chưa có bộ giả lập', standardUnit: 'm2' } })).id;
    await t.prisma.boqLineWorkType.create({ data: { projectId, contractId: contract.id, boqLineKey: bt, workTypeId, conversionFactor: '1' } });
    for (const [key, kind, costMode] of [['to1', 'CUA_368', 'THEO_CONG'], ['to2', 'KHOAN', 'KHONG_GHI'], ['to3', 'THAU_PHU', 'KHONG_GHI']] as const) {
      crews[key] = (await t.prisma.crew.create({ data: { code: uniq('TO'), name: `Tổ ${key} giả lập`, kind, costMode } })).id;
      for (let i = 0; i < 2; i += 1) workers[`${key}${i}`] = (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: `Người ${key}-${i} giả lập`, trade: 'Phụ hồ giả lập', kind: 'BIEN_CHE', crewId: crews[key] } })).id;
    }
    machineType = uniq('Máy lu M21-6');
    m1 = (await t.prisma.machine.create({ data: { code: uniq('MAY'), name: 'Máy lu 1 giả lập', machineType, ownership: 'CUA_368', measure: 'GIO_MAY' } })).id;
    m2 = (await t.prisma.machine.create({ data: { code: uniq('MAY'), name: 'Máy lu 2 giả lập', machineType, ownership: 'CUA_368', measure: 'GIO_MAY' } })).id;

    // 03/6: tổ 1 làm một mình 960 phút, 10 m3, máy lu 1 chạy một mình 2 giờ (chờ 30 phút).
    await diary('2019-06-03', '10');
    const s1 = await sheet('2019-06-03', 'to1', [480, 480], undefined, [{ id: m1, run: 120, idle: 30 }]);
    // Tiền nhân công trên sổ M12 của ngày 03/6 (để có đơn giá trực tiếp): 3.600.000.
    const nc = (await t.prisma.costCode.findUniqueOrThrow({ where: { code: 'NC' } })).id;
    await t.prisma.costEntry.create({ data: { projectId, entryDate: day('2019-06-03'), costCodeId: nc, amount: 3_600_000n, source: 'CHAM_CONG', sourceId: `${s1.id}/${s1.laborLines[0]!.id}`, boqLineKey: bt, description: 'Nhân công giả lập M21-6' } });
    // 04/6: tổ 1 và tổ 2 cùng làm, không ghi khối lượng tổ (ngày bất thường: mưa) — 12 m3, 1.800 phút; hai máy lu cùng chạy.
    await diary('2019-06-04', '12');
    await sheet('2019-06-04', 'to1', [900], undefined, [{ id: m1, run: 60 }]);
    await sheet('2019-06-04', 'to2', [900], undefined, [{ id: m2, run: 60 }]);
    // 05/6: hai tổ cùng làm, mỗi tổ ghi khối lượng tổ: 5 + 3 m3 (nhật ký 8 m3).
    await diary('2019-06-05', '8');
    await sheet('2019-06-05', 'to1', [480], '5');
    await sheet('2019-06-05', 'to2', [480], '3');
    // 06/6: tổ thầu phụ có chấm công: 6 m3, 480 phút.
    await diary('2019-06-06', '6');
    await sheet('2019-06-06', 'to3', [480]);
    // 07/6: có giờ mà chưa có khối lượng xác nhận — không phải ngày đầy đủ.
    await sheet('2019-06-07', 'to1', [480]);
    await recomputeDailyUnitCost(t.prisma, projectId, '2019-06-01', '2019-06-30');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M21 số 11: API năng suất theo loại công việc, tổ (không chia khi hai tổ không ghi khối lượng tổ), máy; không có năng suất từng người', async () => {
    const r = await call('get', chief, `/du-an/${projectId}/nang-suat?tuNgay=2019-06-01&denNgay=2019-06-30`, undefined, 200);
    expect(r.theoLoaiCongViec).toHaveLength(1);
    // 4 ngày đầy đủ, 36 m3, 4.200 phút = 70 giờ = 8,75 công → 4,1143 m3/công, 1,944444 giờ công/m3.
    expect(r.theoLoaiCongViec[0]).toMatchObject({ soNgay: 4, khoiLuongChuan: '36.0000', cong: '8.7500', donViTrenCong: '4.1143', gioCongTrenDv: '1.944444' });
    expect(r.theoLoaiCongViec[0].may).toEqual([expect.objectContaining({ loaiMay: machineType, tyLeGioChoPhanVan: 1111 })]);
    const byCrew = Object.fromEntries(r.theoTo.map((x: { to: { id: string } }) => [x.to.id, x]));
    expect(byCrew[crews.to1!]).toMatchObject({ soNgay: 2, khoiLuongChuan: '15.0000', cong: '3.0000', donViTrenCong: '5.0000' });
    expect(byCrew[crews.to2!]).toMatchObject({ soNgay: 1, khoiLuongChuan: '3.0000', donViTrenCong: '3.0000' });
    expect(byCrew[crews.to3!]).toMatchObject({ khoiLuongChuan: '6.0000', to: expect.objectContaining({ loai: 'THAU_PHU' }) });
    expect(r.khongTachDuocTheoTo).toBe(1);
    expect(r.theoMay).toEqual([expect.objectContaining({ may: expect.objectContaining({ id: m1 }), soNgay: 1, khoiLuongChuan: '10.0000', donViTrenGioMay: '5.0000' })]);
    // Không lộ người: không có mã, tên công nhân trong kết quả.
    const text = JSON.stringify(r);
    for (const id of Object.values(workers)) expect(text).not.toContain(id);
    expect(text).not.toContain('Người to1');
    await call('get', outsider, `/du-an/${projectId}/nang-suat`, undefined, 404);
  });

  it('M21 số 12: kết thúc hạng mục đề xuất bộ nháp; loại ngày bắt buộc lý do; người lập không tự duyệt; bộ đã duyệt không sửa; tra cứu chỉ trả bộ đã duyệt', async () => {
    // Chưa có bộ: tra cứu rỗng.
    expect(await call('get', director, `/bo-tham-khao/tra-cuu?loaiCongViecId=${workTypeId}`, undefined, 200)).toEqual([]);
    await call('post', director, `/du-an/${projectId}/hang-muc/${hm}/ket-thuc`, undefined, 403); // giám đốc dự án không có NANG_SUAT_SUA
    const proposed = await call('post', chief, `/du-an/${projectId}/hang-muc/${hm}/ket-thuc`, undefined, 201);
    expect(proposed.boDeXuat).toHaveLength(1);
    const set = proposed.boDeXuat[0];
    setId = set.id;
    expect(set).toMatchObject({ trangThai: 'NHAP', loaiCongViecId: workTypeId, hangMucId: hm, tuNgay: '2019-06-03', denNgay: '2019-06-06', thangGia: '2019-06', coToThauPhu: true });
    expect(set.giaTri.find((v: { loai: string }) => v.loai === 'GIO_CONG_TREN_DV')).toMatchObject({ haoPhi: '1.944444', khoiLuongCanCu: '36.0000', soNgayCoSoLieu: 4, soNgayBiLoai: 0 });
    // Bộ nháp của dự án khác không hiện với người ngoài.
    await call('get', outsider, `/bo-tham-khao/${setId}`, undefined, 404);

    // Loại ngày 04/6 (mưa): thiếu lý do thì không được; có lý do thì số liệu tính lại.
    await call('put', chief, `/bo-tham-khao/${setId}`, { loaiNgay: [{ ngay: '2019-06-04', lyDo: ' ' }] }, 400);
    await call('put', chief, `/bo-tham-khao/${setId}`, { loaiNgay: [{ ngay: '2019-06-09', lyDo: 'Không có trong bộ' }] }, 400);
    const edited = await call('put', chief, `/bo-tham-khao/${setId}`, { loaiNgay: [{ ngay: '2019-06-04', lyDo: 'Ngày mưa, máy chờ (giả lập)' }], dieuKien: 'Nền đất sét, mùa khô (giả lập)' }, 200);
    // Còn 3 ngày: 24 m3, 2.400 phút = 40 giờ → 1,666667 giờ công/m3.
    expect(edited.giaTri.find((v: { loai: string }) => v.loai === 'GIO_CONG_TREN_DV')).toMatchObject({ haoPhi: '1.666667', khoiLuongCanCu: '24.0000', soNgayCoSoLieu: 3, soNgayBiLoai: 1 });
    expect(edited.ngayBiLoai).toEqual([{ ngay: '2019-06-04', lyDo: 'Ngày mưa, máy chờ (giả lập)' }]);
    // Đơn giá trực tiếp: 3.600.000 / 24 m3 = 150.000 đ/m3 — chỉ người có CHI_PHI_XEM thấy.
    expect(edited.giaTri.find((v: { loai: string }) => v.loai === 'DON_GIA_TRUC_TIEP')).toMatchObject({ donGia: null });
    const detail = await call('get', director, `/bo-tham-khao/${setId}`, undefined, 200);
    expect(detail.giaTri.find((v: { loai: string }) => v.loai === 'DON_GIA_TRUC_TIEP')).toMatchObject({ donGia: '150000' });
    expect(detail.ngay.map((d: { ngay: string; biLoai: boolean }) => [d.ngay, d.biLoai])).toEqual([['2019-06-03', false], ['2019-06-04', true], ['2019-06-05', false], ['2019-06-06', false]]);

    // Trình; người lập không tự duyệt (chỉ huy trưởng không có NANG_SUAT_DUYET); giám đốc dự án duyệt.
    await call('post', chief, `/bo-tham-khao/${setId}/trinh`, undefined, 201);
    await call('post', chief, `/bo-tham-khao/${setId}/duyet`, undefined, 403);
    const approved = await call('post', director, `/bo-tham-khao/${setId}/duyet`, undefined, 201);
    expect(approved).toMatchObject({ trangThai: 'DA_DUYET', nguoiDuyetId: director.id });
    await call('put', chief, `/bo-tham-khao/${setId}`, { dieuKien: 'Sửa sau duyệt' }, 409);

    // Tra cứu: bộ đã duyệt, tiền null với người không có CHI_PHI_XEM; người ngoài dự án (có NANG_SUAT_SUA ở dự án khác) thấy hao phí.
    const forDirector = await call('get', director, `/bo-tham-khao/tra-cuu?loaiCongViecId=${workTypeId}&loai=DON_GIA_TRUC_TIEP`, undefined, 200);
    expect(forDirector).toEqual([expect.objectContaining({ maBo: approved.ma, donGia: '150000', soNgayCoSoLieu: 3, thangGia: '2019-06' })]);
    const forOutsider = await call('get', outsider, `/bo-tham-khao/tra-cuu?loaiCongViecId=${workTypeId}&loai=DON_GIA_TRUC_TIEP`, undefined, 200);
    expect(forOutsider).toEqual([expect.objectContaining({ maBo: approved.ma, donGia: null })]);
    const labor = await call('get', outsider, `/bo-tham-khao/tra-cuu?loaiCongViecId=${workTypeId}`, undefined, 200);
    expect(labor).toEqual([expect.objectContaining({ haoPhi: '1.666667', dieuKien: 'Nền đất sét, mùa khô (giả lập)', coToThauPhu: true })]);
    expect(JSON.stringify(labor)).not.toContain('Người to');
    expect(await call('get', director, `/bo-tham-khao/tra-cuu?loaiCongViecId=${otherWorkTypeId}`, undefined, 200)).toEqual([]);

    // Ngừng dùng: bắt buộc lý do; sau đó tra cứu không còn.
    await call('post', director, `/bo-tham-khao/${setId}/ngung-dung`, {}, 400);
    await call('post', director, `/bo-tham-khao/${setId}/ngung-dung`, { lyDo: 'Phát hiện sai số liệu (giả lập)' }, 201);
    expect(await call('get', director, `/bo-tham-khao/tra-cuu?loaiCongViecId=${workTypeId}`, undefined, 200)).toEqual([]);
    // Kết thúc hạng mục lần nữa: lập bộ nháp mới (bộ cũ đã ngừng dùng giữ nguyên).
    const again = await call('post', chief, `/du-an/${projectId}/hang-muc/${hm}/ket-thuc`, undefined, 201);
    expect(again.boDeXuat).toHaveLength(1);
    expect(again.boDeXuat[0].id).not.toBe(setId);
    const library = await call('get', director, `/bo-tham-khao?loaiCongViecId=${workTypeId}`, undefined, 200);
    expect(library.map((s: { trangThai: string }) => s.trangThai).sort()).toEqual(['NGUNG_DUNG', 'NHAP']);
  });
});
