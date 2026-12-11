// SX-9 (docs/73): tô màu tiến độ trên mô hình IFC theo trạng thái cấu kiện, bóc khối lượng đã nghiệm thu từ mô hình để đối chiếu.
// Dữ liệu đều là giả lập. Số từ mô hình chỉ để đối chiếu, không thay số nghiệm thu.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { allocateAccepted, elementState, summaryAccepted, taskState } from '../../app/server/src/bim/bim-progress.js';
import { readIfcQuantities, splitStepArgs, stepRealScaled, stepStatements, toQuantity4 } from '../../app/server/src/bim/ifc-quantities.js';
import { formatQuantity } from '../../app/server/src/money/money.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

// Đơn vị dài của dự án là mm (như tệp xuất từ Revit); diện tích, thể tích là m², m³. Một thực thể viết trên hai dòng.
const IFC = `ISO-10303-21;
HEADER;
FILE_NAME('gia-lap.ifc','2026-12-11',(''),(''),'','','');
ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#2=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);
#3=IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.);
#4=IFCUNITASSIGNMENT((#1,#2,#3));
#10=IFCWALL('0a1b2c3d4e5f6g7h8i9j0k',#5,'Tuong T1',$,$,#20,#21,$);
#11=IFCWALL('1a1b2c3d4e5f6g7h8i9j0k',#5,'Tuong T2; tang 1',$,$,#20,#21,$);
#12=IFCSLAB('2a1b2c3d4e5f6g7h8i9j0k',#5,'San tang 1',$,$,#20,#21,$);
#13=IFCCOLUMN('3a1b2c3d4e5f6g7h8i9j0k',#5,'Cot C1',$,$,#20,#21,$);
#30=IFCQUANTITYLENGTH('Length',$,$,4500.,$);
#31=IFCQUANTITYVOLUME('NetVolume',$,$,2.25,$);
#32=IFCELEMENTQUANTITY('4a1b2c3d4e5f6g7h8i9j0k',#5,'Qto_WallBaseQuantities',$,$,(#30,#31));
#33=IFCRELDEFINESBYPROPERTIES('5a1b2c3d4e5f6g7h8i9j0k',#5,$,$,(#10,#11),#32);
#40=IFCQUANTITYVOLUME('NetVolume',$,$,1.E1);
#41=IFCQUANTITYAREA('NetArea',$,$,
  36.123456);
#42=IFCELEMENTQUANTITY('6a1b2c3d4e5f6g7h8i9j0k',#5,'Qto_SlabBaseQuantities',$,$,(#40,#41));
#43=IFCRELDEFINESBYPROPERTIES('7a1b2c3d4e5f6g7h8i9j0k',#5,$,$,(#12),#42);
#50=IFCCONVERSIONBASEDUNIT(#51,.VOLUMEUNIT.,'CUBIC FOOT',#52);
#53=IFCQUANTITYVOLUME('GrossVolume',$,#50,35.3,$);
#54=IFCQUANTITYCOUNT('Count',$,$,2.,$);
#55=IFCELEMENTQUANTITY('8a1b2c3d4e5f6g7h8i9j0k',#5,'Qto_ColumnBaseQuantities',$,$,(#53,#54));
#56=IFCRELDEFINESBYPROPERTIES('9a1b2c3d4e5f6g7h8i9j0k',#5,$,$,(#13),#55);
ENDSEC;
END-ISO-10303-21;
`;

const q4 = (value: bigint) => formatQuantity(toQuantity4(value));

describe('SX-9: đọc khối lượng IFC (hàm thuần)', () => {
  it('tách câu lệnh STEP kể cả câu viết trên nhiều dòng và dấu chấm phẩy trong chuỗi', () => {
    const list = [...stepStatements(IFC)];
    expect(list.find((s) => s.id === 41)?.type).toBe('IFCQUANTITYAREA');
    expect(list.find((s) => s.id === 11)?.args).toContain("'Tuong T2; tang 1'");
    expect(splitStepArgs("'a,b',(#1,#2),$,1.5")).toEqual(["'a,b'", '(#1,#2)', '$', '1.5']);
  });

  it('đổi số thực STEP sang số nguyên theo lũy thừa 10, không qua số thực', () => {
    expect(stepRealScaled('1.E1', 0)).toBe(10n);
    expect(stepRealScaled('4500.', -3 + 4)).toBe(45_000n);
    expect(stepRealScaled('0.00005', 4)).toBe(1n); // làm tròn nửa lên
    expect(stepRealScaled('-2.5E-1', 4)).toBe(-2_500n);
    expect(stepRealScaled('IFCVOLUMEMEASURE(1.5)', 4)).toBe(15_000n);
    expect(stepRealScaled('$', 4)).toBeNull();
  });

  it('bóc khối lượng theo cấu kiện, đổi mm sang m, bỏ đơn vị không phải SI', () => {
    const result = readIfcQuantities(IFC);
    const wall = result.byElement.get(10)!;
    expect(wall.map((q) => [q.name, q.kind, q4(q.value)])).toEqual([['Length', 'DAI', '4.5000'], ['NetVolume', 'THE_TICH', '2.2500']]);
    expect(result.byElement.get(11)!.length).toBe(2);
    const slab = result.byElement.get(12)!;
    expect(slab.map((q) => [q.name, q4(q.value)])).toEqual([['NetVolume', '10.0000'], ['NetArea', '36.1235']]);
    // Cột: thể tích theo foot khối bị bỏ qua (đếm vào skipped), số lượng giữ.
    expect(result.byElement.get(13)!.map((q) => [q.name, q.kind, q4(q.value)])).toEqual([['Count', 'SO_LUONG', '2.0000']]);
    expect(result.skipped).toBe(1);
    expect(result.typeOf.get(12)).toBe('IFCSLAB');
  });
});

describe('SX-9: trạng thái cấu kiện và chia lũy kế nghiệm thu (hàm thuần)', () => {
  it('trạng thái công việc theo thứ tự ưu tiên', () => {
    expect(taskState({ accepted: true, actualBp: 0, actualStart: null, actualEnd: null })).toBe('DA_NGHIEM_THU');
    expect(taskState({ accepted: false, actualBp: 10_000, actualStart: null, actualEnd: null })).toBe('DA_XONG');
    expect(taskState({ accepted: false, actualBp: 0, actualStart: null, actualEnd: '2026-12-01' })).toBe('DA_XONG');
    expect(taskState({ accepted: false, actualBp: 1, actualStart: null, actualEnd: null })).toBe('DANG_LAM');
    expect(taskState({ accepted: false, actualBp: 0, actualStart: '2026-12-01', actualEnd: null })).toBe('DANG_LAM');
    expect(taskState({ accepted: false, actualBp: 0, actualStart: null, actualEnd: null })).toBe('CHUA_LAM');
  });

  it('cấu kiện gắn nhiều việc', () => {
    expect(elementState([])).toBe('CHUA_GAN');
    expect(elementState(['DA_NGHIEM_THU', 'DA_NGHIEM_THU'])).toBe('DA_NGHIEM_THU');
    expect(elementState(['DA_NGHIEM_THU', 'DA_XONG'])).toBe('DA_XONG');
    expect(elementState(['CHUA_LAM', 'CHUA_LAM'])).toBe('CHUA_LAM');
    expect(elementState(['DA_NGHIEM_THU', 'CHUA_LAM'])).toBe('DANG_LAM');
  });

  it('một dòng BOQ gắn nhiều việc: lũy kế phủ việc bắt đầu sớm hơn trước', () => {
    const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
    const result = allocateAccepted(
      [
        { id: 'sau', start: d('2026-12-10'), end: d('2026-12-20'), sortOrder: 1, lines: [{ lineKey: 'L', planned: 50_000n }] },
        { id: 'truoc', start: d('2026-12-01'), end: d('2026-12-09'), sortOrder: 2, lines: [{ lineKey: 'L', planned: 100_000n }, { lineKey: 'M', planned: 0n }] },
        { id: 'khong-dong', start: d('2026-12-01'), end: d('2026-12-02'), sortOrder: 3, lines: [] },
      ],
      new Map([['L', 120_000n]]),
    );
    expect(result.get('truoc')).toEqual({ accepted: true, lines: new Map([['L', 100_000n], ['M', 0n]]) });
    expect(result.get('sau')).toEqual({ accepted: false, lines: new Map([['L', 20_000n]]) });
    expect(result.get('khong-dong')!.accepted).toBe(false);
  });

  it('việc tóm tắt đã nghiệm thu khi mọi việc con đã nghiệm thu', () => {
    const children = new Map([['tt', ['a', 'b']], ['b', ['b1']]]);
    expect(summaryAccepted('tt', children, (id) => id === 'a' || id === 'b1')).toBe(true);
    expect(summaryAccepted('tt', children, (id) => id === 'a')).toBe(false);
    expect(summaryAccepted('khong-con', children, () => true)).toBe(false);
  });
});

describe.skipIf(!hasDatabase)('SX-9: tiến độ và bóc khối lượng trên mô hình (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let engineer: TestUser;
  let modelId: string;
  const contractId = randomUUID();
  const lineKey = randomUUID();
  const ids: Record<string, string> = {};
  const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án tô màu BIM giả lập');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }, { role: 'CHI_HUY_TRUONG', projectId }]);
    const scheduleId = (await t.prisma.schedule.create({ data: { projectId, contractId, name: 'Tiến độ giả lập SX-9', createdById: engineer.id } })).id;
    const task = async (key: string, name: string, start: string, end: string, extra: Record<string, unknown> = {}) => {
      ids[key] = (await t.prisma.scheduleTask.create({ data: { projectId, scheduleId, name, plannedStart: day(start), plannedEnd: day(end), progressMode: 'NHAP_TAY', createdById: engineer.id, ...extra } })).id;
    };
    await task('t1', 'Xây tường đợt 1 (giả lập)', '2026-11-01', '2026-11-10', { sortOrder: 1 });
    await task('t2', 'Xây tường đợt 2 (giả lập)', '2026-11-11', '2026-11-20', { sortOrder: 2 });
    await task('t3', 'Đổ sàn (giả lập)', '2026-11-05', '2026-11-25', { sortOrder: 3, actualEnd: day('2026-11-25') });
    await task('t4', 'Đổ cột (giả lập)', '2026-12-20', '2026-12-30', { sortOrder: 4 });
    await t.prisma.scheduleTaskQuantity.createMany({ data: [
      { projectId, taskId: ids.t1, boqLineKey: lineKey, plannedQuantity: '10' },
      { projectId, taskId: ids.t2, boqLineKey: lineKey, plannedQuantity: '5' },
    ] });
    await t.prisma.scheduleTaskManualProgress.createMany({ data: [
      { projectId, taskId: ids.t1, percentBp: 10_000, recordedDate: day('2026-11-10') },
      { projectId, taskId: ids.t2, percentBp: 5_000, recordedDate: day('2026-11-15') },
    ] });
    const record = (number: string, type: 'CONG_VIEC' | 'NOI_BO', conclusion: 'DAT' | 'KHONG_DAT', quantity: string) =>
      t.prisma.acceptanceRecord.create({ data: { projectId, contractId, type, number, date: day('2026-11-12'), authorId: engineer.id, conclusion, status: 'DA_KY', signedAt: new Date(), lines: { create: [{ projectId, boqLineKey: lineKey, quantity }] } } });
    await record(uniq('BBNT'), 'CONG_VIEC', 'DAT', '10'); // phủ đủ đợt 1
    await record(uniq('BBNT'), 'NOI_BO', 'DAT', '5'); // nội bộ: không tính
    await record(uniq('BBNT'), 'CONG_VIEC', 'KHONG_DAT', '5'); // không đạt: không tính
    modelId = (await api(t.app, engineer).upload(`/du-an/${projectId}/mo-hinh`, Buffer.from(IFC), 'tuong.ifc', { ten: 'Mô hình giả lập SX-9' }).expect(201)).body.id;
    for (const [expressId, key] of [[10, 't1'], [11, 't2'], [12, 't3'], [13, 't4'], [13, 't1']] as const) {
      await api(t.app, engineer).post(`/mo-hinh/${modelId}/gan-tien-do`, { expressId, congViecId: ids[key] }).expect(201);
    }
  });

  afterAll(async () => {
    await t?.close();
  });

  it('trạng thái và màu của từng cấu kiện theo tiến độ và nghiệm thu', async () => {
    const body = (await api(t.app, engineer).get(`/mo-hinh/${modelId}/tien-do?ngay=2026-12-11`).expect(200)).body;
    const state = Object.fromEntries(body.phanTu.map((e: { expressId: number; trangThai: string }) => [e.expressId, e.trangThai]));
    expect(state).toEqual({ 10: 'DA_NGHIEM_THU', 11: 'DANG_LAM', 12: 'DA_XONG', 13: 'DANG_LAM' });
    expect(body.phanTu.find((e: { expressId: number }) => e.expressId === 10).mau).toBe('#2f9e44');
    const legend = Object.fromEntries(body.chuThich.map((c: { trangThai: string; soPhanTu: number }) => [c.trangThai, c.soPhanTu]));
    expect(legend).toMatchObject({ DA_NGHIEM_THU: 1, DANG_LAM: 2, DA_XONG: 1, CHUA_LAM: 0 });
    expect(body.ghiChu).toMatch(/không tính nội bộ/);
    // Trước ngày ký biên bản thì chưa nghiệm thu.
    const before = (await api(t.app, engineer).get(`/mo-hinh/${modelId}/tien-do?ngay=2026-11-11`).expect(200)).body;
    expect(before.phanTu.find((e: { expressId: number }) => e.expressId === 10).trangThai).toBe('DA_XONG');
    await api(t.app, engineer).get(`/mo-hinh/${modelId}/tien-do?ngay=11-12-2026`).expect(400);
  });

  it('bóc khối lượng: theo loại cấu kiện và đối chiếu theo công việc, không có tiền', async () => {
    const body = (await api(t.app, engineer).get(`/mo-hinh/${modelId}/boc-khoi-luong?ngay=2026-12-11`).expect(200)).body;
    expect(body.ghiChu).toMatch(/chỉ để đối chiếu/);
    const wallVolume = body.nhom.find((g: { loaiIfc: string; tenKhoiLuong: string }) => g.loaiIfc === 'IFCWALL' && g.tenKhoiLuong === 'NetVolume');
    expect(wallVolume).toMatchObject({ donVi: 'm³', soPhanTu: 2, toanMoHinh: '4.5000', daGanTienDo: '4.5000', daNghiemThu: '2.2500', soPhanTuDaNghiemThu: 1 });
    const wallLength = body.nhom.find((g: { tenKhoiLuong: string }) => g.tenKhoiLuong === 'Length');
    expect(wallLength).toMatchObject({ donVi: 'm', toanMoHinh: '9.0000', daNghiemThu: '4.5000' });
    expect(body.canhBao.join(' ')).toMatch(/1 khối lượng bỏ qua/);
    const t1 = body.theoCongViec.find((r: { congViecId: string }) => r.congViecId === ids.t1);
    expect(t1.trangThai).toBe('DA_NGHIEM_THU');
    expect(t1.dongBoq).toEqual([expect.objectContaining({ dongBoqKey: lineKey, keHoach: '10.0000', daNghiemThu: '10.0000' })]);
    expect(t1.khoiLuongMoHinh).toEqual(expect.arrayContaining([expect.objectContaining({ tenKhoiLuong: 'NetVolume', tong: '2.2500' }), expect.objectContaining({ tenKhoiLuong: 'Count', tong: '2.0000' })]));
    const t2 = body.theoCongViec.find((r: { congViecId: string }) => r.congViecId === ids.t2);
    expect(t2.dongBoq[0]).toMatchObject({ keHoach: '5.0000', daNghiemThu: '0.0000' });
    expect(JSON.stringify(body)).not.toMatch(/donGia|thanhTien/);
  });

  it('người dự án khác không xem được (404)', async () => {
    const other = await createProject(t.prisma);
    const outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: other }]);
    await api(t.app, outsider).get(`/mo-hinh/${modelId}/tien-do`).expect(404);
    await api(t.app, outsider).get(`/mo-hinh/${modelId}/boc-khoi-luong`).expect(404);
  });
});
