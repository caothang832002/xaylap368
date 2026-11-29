// M12-2 (docs/48 mục 4.1): nhập tiến độ từ tệp XML Microsoft Project và Excel theo mẫu; xem trước, lỗi chặn, nhập lại khớp việc;
// xuất Excel. Mục 7: bài 1 (đọc tệp XML mẫu), bài 2 (XXE, quá kích thước, vòng lặp, kết thúc trước bắt đầu), bài 3 (nhập lại
// khớp UID giữ taskKey), bài 4 (Excel theo mẫu, "3FS+2", lỗi theo dòng tiếng Việt). Tệp mẫu là tệp GIẢ LẬP tự soạn.
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readWorkbook } from '../../app/server/src/boq/excel.js';
import { cellDate, looksLikeXml, MAX_SCHEDULE_IMPORT_BYTES, parseMspXml, parsePredecessors, parseScheduleSheets, ScheduleFileError, writeScheduleXlsx } from '../../app/server/src/schedule/schedule-import-files.js';
import { cyclicNodes, planImport, type ExistingTask } from '../../app/server/src/schedule/schedule-import-plan.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const SAMPLE = readFileSync(new URL('../../data/gia-lap/tien-do-mau-msp.xml', import.meta.url));
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const iso = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);
const xml = (tasks: string) => Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><Project xmlns="http://schemas.microsoft.com/project"><Tasks>${tasks}</Tasks></Project>`);
const mspTask = (uid: number, name: string, start: string, finish: string, extra = '') => `<Task><UID>${uid}</UID><Name>${name}</Name><OutlineLevel>1</OutlineLevel><Start>${start}T08:00:00</Start><Finish>${finish}T17:00:00</Finish>${extra}</Task>`;
const link = (uid: number, type = 1) => `<PredecessorLink><PredecessorUID>${uid}</PredecessorUID><Type>${type}</Type><LinkLag>0</LinkLag><LagFormat>7</LagFormat></PredecessorLink>`;

type Row = (string | number | Date | null)[];
async function workbook(rows: Row[], sheet = 'Tiến độ'): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheet);
  for (const row of rows) ws.addRow(row);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const HEADER: Row = ['STT', 'Mã WBS', 'Tên công việc', 'Cấp', 'Bắt đầu', 'Kết thúc', 'Việc trước', 'Mã dòng BOQ', 'Mã hạng mục'];

describe('M12-2: đọc tệp tiến độ (hàm thuần)', () => {
  it('M12 bài 1 (phần đọc): tệp XML mẫu của Microsoft Project — đúng số việc, cấp, ngày, mốc, găng, phụ thuộc kiểu và độ trễ, baseline 0; lịch, nguồn lực, chi phí bị bỏ qua có báo', () => {
    expect(looksLikeXml(SAMPLE)).toBe(true);
    const file = parseMspXml(SAMPLE);
    expect(file.kind).toBe('MSP_XML');
    expect(file.errors).toEqual([]);
    // Dòng tổng của dự án (UID 0) và dòng trống (IsNull) không phải công việc.
    expect(file.tasks.map((t) => [t.uid, t.wbs, t.level, iso(t.start), iso(t.end), t.milestone])).toEqual([
      ['1', '1', 1, '2026-11-02', '2026-11-25', false],
      ['2', '1.1', 2, '2026-11-02', '2026-11-07', false],
      ['3', '1.2', 2, '2026-11-09', '2026-11-14', false],
      ['4', '1.3', 2, '2026-11-18', '2026-11-25', false],
      ['5', '2', 1, '2026-11-09', '2026-11-28', false],
      ['6', '2.1', 2, '2026-11-09', '2026-11-28', false],
      ['7', '3', 1, '2026-11-30', '2026-11-30', true],
    ]);
    expect(file.tasks[3].name).toBe('Đổ bê tông thân mố M1 & hoàn thiện'); // thực thể chuẩn &amp; vẫn đọc được
    expect(file.tasks.map((t) => t.critical)).toEqual([false, true, true, true, false, false, true]);
    expect(file.tasks[2].percentComplete).toBe(40);
    // Kiểu liên kết: 0 = FF, 1 = FS, 3 = SS; độ trễ 9600 phần mười phút = 2 ngày làm việc 8 giờ, -4800 = -1 ngày.
    expect(file.tasks[2].links).toEqual([{ ref: '2', kind: 'FS', lagDays: 0 }]);
    expect(file.tasks[3].links).toEqual([{ ref: '3', kind: 'FS', lagDays: 2 }, { ref: '2', kind: 'SS', lagDays: -1 }]);
    expect(file.tasks[5].links).toEqual([{ ref: '2', kind: 'FF', lagDays: 0 }]);
    expect(file.tasks[6].links.map((l) => l.ref)).toEqual(['6', '4']);
    expect(file.tasks.map((t) => (t.baseline ? `${iso(t.baseline.start)}..${iso(t.baseline.end)}` : null))).toEqual([null, '2026-11-02..2026-11-06', '2026-11-09..2026-11-13', '2026-11-17..2026-11-24', null, '2026-11-09..2026-11-27', '2026-11-28..2026-11-28']);
    expect(file.ignored.join(' | ')).toMatch(/Lịch trong tệp \(1 lịch\).*Nguồn lực trong tệp \(2 nguồn lực\).*Phân công nguồn lực trong tệp \(2 dòng\).*Chi phí ghi trong tệp/);

    const plan = planImport(file, []);
    expect(plan.errors).toEqual([]);
    expect(plan.counts).toEqual({ them: 7, sua: 0, giuNguyen: 0, vang: 0 });
    expect(plan.tasks.map((t) => [t.kind, t.parentIndex, t.sortOrder])).toEqual([['TOM_TAT', null, 0], ['CONG_VIEC', 0, 0], ['CONG_VIEC', 0, 1], ['CONG_VIEC', 0, 2], ['TOM_TAT', null, 1], ['CONG_VIEC', 4, 0], ['MOC', null, 2]]);
    expect(plan.links).toHaveLength(6);
    expect(plan.hasBaseline0).toBe(true);
  });

  it('M12 bài 2 (phần đọc): tệp có DOCTYPE hoặc thực thể ngoài (XXE) bị từ chối; tệp hỏng, tệp XML không phải của Microsoft Project bị từ chối bằng lời tiếng Việt', () => {
    const xxe = Buffer.from('<?xml version="1.0"?><!DOCTYPE Project [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><Project xmlns="http://schemas.microsoft.com/project"><Tasks><Task><UID>1</UID><Name>&xxe;</Name></Task></Tasks></Project>');
    expect(() => parseMspXml(xxe)).toThrow(ScheduleFileError);
    expect(() => parseMspXml(xxe)).toThrow(/DOCTYPE hoặc thực thể/);
    expect(() => parseMspXml(Buffer.from('<?xml version="1.0"?><!doctype a><Project><Tasks/></Project>'))).toThrow(/DOCTYPE/);
    expect(() => parseMspXml(Buffer.from('<Project><Tasks><Task></Tasks></Project>'))).toThrow(/Không đọc được tệp XML/);
    expect(() => parseMspXml(Buffer.from('<?xml version="1.0"?><html><body>Không phải tiến độ</body></html>'))).toThrow(/không phải tệp tiến độ của Microsoft Project/);
    expect(looksLikeXml(Buffer.from('PK\u0003\u0004'))).toBe(false);
    expect(MAX_SCHEDULE_IMPORT_BYTES).toBe(20 * 1024 * 1024);
  });

  it('M12 bài 2 (phần kế hoạch nhập): vòng lặp phụ thuộc, kết thúc trước bắt đầu, việc trước không tồn tại, UID trùng, cấp nhảy cóc là lỗi chặn', () => {
    const cyc = planImport(parseMspXml(xml(mspTask(1, 'A', '2026-11-02', '2026-11-07', link(3)) + mspTask(2, 'B', '2026-11-09', '2026-11-14', link(1)) + mspTask(3, 'C', '2026-11-16', '2026-11-21', link(2)) + mspTask(4, 'D', '2026-11-23', '2026-11-28', link(3)))), []);
    expect(cyc.errors).toEqual(['Phụ thuộc tạo thành vòng lặp giữa các công việc: "A", "B", "C".']);
    const bad = planImport(parseMspXml(xml(mspTask(1, 'Kết thúc trước', '2026-11-10', '2026-11-05') + mspTask(2, 'Việc trước lạ', '2026-11-09', '2026-11-14', link(99)) + mspTask(2, 'Trùng UID', '2026-11-09', '2026-11-14') + '<Task><UID>5</UID><Name>Nhảy cấp</Name><OutlineLevel>3</OutlineLevel><Start>2026-11-09T08:00:00</Start><Finish>2026-11-10T17:00:00</Finish></Task><Task><UID>6</UID><Name>Thiếu ngày</Name><OutlineLevel>1</OutlineLevel></Task>')), []);
    expect(bad.errors).toEqual(expect.arrayContaining([
      'Công việc thứ 1 ("Kết thúc trước"): ngày kết thúc trước ngày bắt đầu.',
      'Công việc thứ 2 ("Việc trước lạ"): việc trước "99" không có trong tệp.',
      'Công việc thứ 3 ("Trùng UID"): UID "2" bị trùng.',
      'Công việc thứ 4 ("Nhảy cấp"): cấp 3 nhảy cóc (việc ngay trên ở cấp 1).',
      'Công việc thứ 5 ("Thiếu ngày"): thiếu ngày bắt đầu.',
    ]));
    expect(cyclicNodes(3, [{ from: 0, to: 1 }, { from: 1, to: 2 }])).toEqual([]);
    expect(cyclicNodes(3, [{ from: 0, to: 1 }, { from: 1, to: 0 }])).toEqual([0, 1]);
  });

  it('M12 bài 3 (phần kế hoạch nhập): khớp theo UID rồi theo mã WBS; việc khớp giữ nguyên bản ghi; việc không còn trong tệp được liệt kê; không đổi gì thì là giữ nguyên', () => {
    const e = (id: string, over: Partial<ExistingTask>): ExistingTask => ({ id, taskKey: `key-${id}`, externalUid: null, wbsCode: null, name: id, parentId: null, sortOrder: 0, kind: 'CONG_VIEC', plannedStart: day('2026-11-02'), plannedEnd: day('2026-11-07'), critical: false, progressMode: 'THEO_KHOI_LUONG', hasQuantities: false, missingFromFile: false, ...over });
    const existing = [e('a', { externalUid: '1', name: 'A', sortOrder: 0 }), e('b', { wbsCode: 'W2', name: 'B cũ', sortOrder: 1 }), e('c', { externalUid: '77', name: 'Bị bỏ', sortOrder: 2 }), e('d', { externalUid: '4', name: 'Thành mốc', sortOrder: 3, hasQuantities: true })];
    const file = parseMspXml(xml(mspTask(1, 'A', '2026-11-02', '2026-11-07') + mspTask(2, 'B mới', '2026-11-09', '2026-11-14', '<WBS>W2</WBS>') + mspTask(3, 'Việc mới', '2026-11-16', '2026-11-21') + mspTask(4, 'Thành mốc', '2026-11-21', '2026-11-21', '<Milestone>1</Milestone>')));
    const plan = planImport(file, existing);
    expect(plan.errors).toEqual([]);
    expect(plan.tasks.map((t) => [t.source.name, t.action, t.existing?.id ?? null])).toEqual([['A', 'GIU_NGUYEN', 'a'], ['B mới', 'SUA', 'b'], ['Việc mới', 'THEM', null], ['Thành mốc', 'SUA', 'd']]);
    expect(plan.missing.map((m) => m.id)).toEqual(['c']);
    expect(plan.counts).toEqual({ them: 1, sua: 2, giuNguyen: 1, vang: 1 });
    expect(plan.tasks[3].dropQuantities).toBe(true);
    expect(plan.warnings.join(' ')).toContain('dòng khối lượng đang gắn với công việc này sẽ bị gỡ');
    // Việc đã bị đánh dấu vắng mặt mà có lại trong tệp thì được sửa (bỏ dấu).
    expect(planImport(parseMspXml(xml(mspTask(1, 'A', '2026-11-02', '2026-11-07'))), [e('a', { externalUid: '1', name: 'A', missingFromFile: true })]).tasks[0].action).toBe('SUA');
  });

  it('M12 bài 4 (phần đọc): cột "việc trước" dạng "3FS+2" đọc đúng; ngày dạng ngày/tháng/năm; lỗi theo dòng bằng tiếng Việt; tệp xuất ra đọc lại được', async () => {
    expect(parsePredecessors('3FS+2')).toEqual({ links: [{ ref: '3', kind: 'FS', lagDays: 2 }], invalid: [] });
    expect(parsePredecessors('3; 5ss-1, 1.2FF, 7 SF + 10 ngày').links).toEqual([{ ref: '3', kind: 'FS', lagDays: 0 }, { ref: '5', kind: 'SS', lagDays: -1 }, { ref: '1.2', kind: 'FF', lagDays: 0 }, { ref: '7', kind: 'SF', lagDays: 10 }]);
    expect(parsePredecessors('3FS+hai').invalid).toEqual(['3FS+hai']);
    expect(parsePredecessors('').links).toEqual([]);
    expect(iso(cellDate('05/11/2026') as Date)).toBe('2026-11-05');
    expect(iso(cellDate('2026-11-05') as Date)).toBe('2026-11-05');
    expect(iso(cellDate(46331) as Date)).toBe('2026-11-05'); // số sê-ri của Excel
    expect(cellDate('31/02/2026')).toBe('INVALID');
    expect(cellDate('hôm qua')).toBe('INVALID');
    expect(cellDate(null)).toBeNull();

    const file = parseScheduleSheets(await readWorkbook(await workbook([
      ['Tiến độ thi công (giả lập)'], [],
      HEADER,
      [1, '1', 'Thi công mố M1', 1, null, null, null, null, 'M1'],
      [2, '1.1', 'Đào hố móng', 2, '02/11/2026', '07/11/2026', null, null, null],
      [3, '1.2', 'Đổ bê tông bệ mố', 2, new Date('2026-11-09T00:00:00.000Z'), '14/11/2026', '2', 'BT-M1', null],
      [4, '1.3', 'Đổ bê tông thân mố', 2, '18/11/2026', '25/11/2026', '3FS+2; 1.1SS-1', 'BT-M1; BT-T1', null],
      [5, null, 'Hoàn thành mố', null, '26/11/2026', null, '4', null, null],
    ])));
    expect(file.errors).toEqual([]);
    expect(file.excel).toMatchObject({ trangTinh: 'Tiến độ', dongTieuDe: 3, banGhep: { stt: 0, wbs: 1, name: 2, level: 3, start: 4, end: 5, predecessors: 6, boq: 7, wbsNode: 8 } });
    expect(file.tasks.map((t) => [t.row, t.ref, t.level, iso(t.start), iso(t.end), t.milestone])).toEqual([[4, '1', 1, null, null, false], [5, '2', 2, '2026-11-02', '2026-11-07', false], [6, '3', 2, '2026-11-09', '2026-11-14', false], [7, '4', 2, '2026-11-18', '2026-11-25', false], [8, '5', 1, '2026-11-26', null, true]]);
    expect(file.tasks[3].links).toEqual([{ ref: '3', kind: 'FS', lagDays: 2 }, { ref: '1.1', kind: 'SS', lagDays: -1 }]);
    expect(file.tasks[3].boqCodes).toEqual(['BT-M1', 'BT-T1']);
    expect(file.tasks[0].wbsNodeCode).toBe('M1');
    const plan = planImport(file, []);
    expect(plan.errors).toEqual([]);
    expect(plan.tasks.map((t) => [t.kind, iso(t.start), iso(t.end)])).toEqual([['TOM_TAT', '2026-11-02', '2026-11-25'], ['CONG_VIEC', '2026-11-02', '2026-11-07'], ['CONG_VIEC', '2026-11-09', '2026-11-14'], ['CONG_VIEC', '2026-11-18', '2026-11-25'], ['MOC', '2026-11-26', '2026-11-26']]);
    expect(plan.links.map((l) => [l.predecessorIndex, l.successorIndex, l.kind, l.lagDays])).toEqual([[1, 2, 'FS', 0], [2, 3, 'FS', 2], [1, 3, 'SS', -1], [3, 4, 'FS', 0]]); // "1.1" trỏ theo mã WBS

    const broken = parseScheduleSheets(await readWorkbook(await workbook([
      HEADER,
      [1, null, null, 1, '02/11/2026', '07/11/2026', null, null, null],
      [2, null, 'Ngày sai', 1, '32/11/2026', 'mai', null, null, null],
      [3, null, 'Cấp sai', 'hai', '02/11/2026', '07/11/2026', '2FS+', null, null],
      [4, null, 'Kết thúc trước bắt đầu', 1, '10/11/2026', '05/11/2026', '9', null, null],
    ])));
    expect(planImport(broken, []).errors).toEqual(expect.arrayContaining([
      'Dòng 2: thiếu tên công việc.',
      'Dòng 3: ngày bắt đầu không đọc được (ghi dạng ngày/tháng/năm).',
      'Dòng 3: ngày kết thúc không đọc được (ghi dạng ngày/tháng/năm).',
      'Dòng 4: cấp phải là số nguyên từ 1 đến 20.',
      'Dòng 4: việc trước "2FS+" không đúng dạng (ví dụ 3FS+2).',
      'Dòng 5: ngày kết thúc trước ngày bắt đầu.',
      'Dòng 5: việc trước "9" không có trong tệp.',
    ]));
    await expect(async () => parseScheduleSheets(await readWorkbook(await workbook([['Cột A', 'Cột B'], ['x', 'y']])))).rejects.toThrow(/Không nhận dạng được dòng tiêu đề/);

    // Tệp do phần mềm xuất (có tiêu đề, ghi chú, cột thời lượng, găng, khóa) đọc lại đúng.
    const key = '3f0c6a52-0f0e-4c0e-9d57-1c1d3b6a7e10';
    const exported = await writeScheduleXlsx('Tiến độ thi công: thử', [
      { stt: 1, wbs: 'A', name: 'Việc A', level: 1, start: day('2026-11-02'), end: day('2026-11-07'), predecessors: '', boq: 'BT-M1', wbsNode: 'M1', durationDays: 6, critical: true, key },
      { stt: 2, wbs: '', name: 'Mốc B', level: 1, start: day('2026-11-09'), end: null, predecessors: '1FS+1', boq: '', wbsNode: '' },
    ], true, ['Ghi chú']);
    const back = parseScheduleSheets(await readWorkbook(exported));
    expect(back.errors).toEqual([]);
    expect(back.tasks.map((t) => [t.ref, t.wbs, t.name, iso(t.start), iso(t.end), t.milestone, t.taskKey])).toEqual([['1', 'A', 'Việc A', '2026-11-02', '2026-11-07', false, key], ['2', null, 'Mốc B', '2026-11-09', null, true, null]]);
    expect(back.tasks[1].links).toEqual([{ ref: '1', kind: 'FS', lagDays: 1 }]);
  });
});

describe.skipIf(!hasDatabase)('M12-2: nhập và xuất tiến độ qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let chief: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let outsider: TestUser;
  let contractId: string;
  let lineA: string;
  let lineB: string;
  let wbsId: string;
  let scheduleId: string;

  type TaskView = { id: string; taskKey: string; ma: string; maWbs: string | null; ten: string; chaId: string | null; cap: number; loai: string; batDau: string; ketThuc: string; gang: boolean; maNgoai: string | null; cachTinh: string; tyLeTayPhanVan: number | null; hangMucId: string | null; khoiLuong: { dongBoqKey: string; khoiLuong: string }[] };
  type ScheduleView = { id: string; congViec: TaskView[]; phuThuoc: { viecTruocId: string; viecSauId: string; kieu: string; doTre: number; viPham: boolean }[]; baseline: { id: string; so: number; ten: string; trangThai: string }[]; canhBao: string[] };
  type Preview = { loai: string; soViecTrongTep: number; soThem: number; soSua: number; soKhongDoi: number; viecVang: { id: string; ten: string }[]; loi: string[]; canhBao: string[]; boQua: string[]; baseline0: { coTrongTep: boolean; seGhi: boolean; soDong: number }; congViec: { ten: string; hanhDong: string; loai: string; goiY: { hangMuc: { id: string } | null; dongBoq: { dongBoqKey: string } | null }; viecTruoc: { ten: string; kieu: string; doTre: number }[] }[] };
  const upload = async (user: TestUser, step: 'doc-thu' | 'ghi', file: Buffer, name: string, fields: Record<string, string> = {}, status = 201, id = scheduleId) => {
    const res = await api(t.app, user).upload(`/tien-do/${id}/nhap-tep/${step}`, file, name, fields);
    expect(res.status, JSON.stringify(res.body).slice(0, 1500)).toBe(status);
    return res.body;
  };
  const view = async (id = scheduleId) => (await api(t.app, chief).get(`/tien-do/${id}`).expect(200)).body as ScheduleView;
  const byName = (v: ScheduleView, ten: string) => v.congViec.find((c) => c.ten === ten)!;
  const newSchedule = async (ten: string) => (await api(t.app, chief).post(`/du-an/${projectId}/tien-do`, { ten, hopDongId: contractId }).expect(201)).body.id as string;
  const dates = (task: TaskView) => [task.batDau.slice(0, 10), task.ketThuc.slice(0, 10)];

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (nhập tiến độ)');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (nhập tiến độ)');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    const editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (nhập tiến độ)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const main = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-NTD-01', ngayKy: '2026-10-20', ngayHieuLuc: '2026-11-01', thoiHanNgay: 120, benGiaoId: investor.id, benNhanId: self.id, giaTri: '4000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH', thuTu: 1 }],
    });
    contractId = main.id;
    const boq = async (maHieu: string, noiDung: string, khoiLuong: string) => (await api(t.app, editor).post(`/phien-ban/${main.versions[0].id}/boq`, { phanId: main.parts[0].id, maHieu, noiDung, donVi: 'm3', khoiLuong, donGia: '2500000' }).expect(201)).body.lineKey as string;
    lineA = await boq('BT-M1', 'Đổ bê tông bệ mố M1', '400');
    lineB = await boq('BT-T1', 'Bê tông thân trụ T1 C30', '600');
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2026-11-01' });
    wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'M1', name: 'Thi công mố M1', kind: 'MO' } })).id;
    scheduleId = await newSchedule('Tiến độ nhập từ Microsoft Project (giả lập)');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M12 bài 1: nhập tệp XML mẫu — xem trước không ghi gì; ghi xong đúng số việc, cây, ngày, mốc, phụ thuộc kiểu và độ trễ, baseline 0 (nháp); phần bị bỏ qua có báo; tệp gốc lưu kèm mã băm', async () => {
    await upload(engineer, 'doc-thu', SAMPLE, 'tien-do-mau-msp.xml', {}, 403);
    await upload(outsider, 'doc-thu', SAMPLE, 'tien-do-mau-msp.xml', {}, 404);
    const res = await api(t.app, chief).post(`/tien-do/${scheduleId}/nhap-tep/doc-thu`, {});
    expect(res.status).toBe(400); // chưa gửi tệp

    const preview = (await upload(chief, 'doc-thu', SAMPLE, 'tien-do-mau-msp.xml')) as Preview;
    expect(preview).toMatchObject({ loai: 'MSP_XML', soViecTrongTep: 7, soThem: 7, soSua: 0, soKhongDoi: 0, viecVang: [], loi: [], baseline0: { coTrongTep: true, seGhi: true, soDong: 5 } });
    expect(preview.boQua).toHaveLength(5); // lịch, nguồn lực, phân công, chi phí, % hoàn thành của việc lấy % từ nhật ký
    expect(preview.boQua.join(' ')).toMatch(/Lịch trong tệp.*Nguồn lực.*Chi phí.*% hoàn thành ghi trong tệp của 2 công việc/);
    expect(preview.canhBao.join(' ')).toContain('công việc chưa gắn hạng mục');
    expect(preview.congViec.map((c) => [c.hanhDong, c.loai])).toEqual([['THEM', 'TOM_TAT'], ['THEM', 'CONG_VIEC'], ['THEM', 'CONG_VIEC'], ['THEM', 'CONG_VIEC'], ['THEM', 'TOM_TAT'], ['THEM', 'CONG_VIEC'], ['THEM', 'MOC']]);
    expect(preview.congViec[3].viecTruoc).toEqual([{ dong: 3, ten: 'Đổ bê tông bệ mố M1', kieu: 'FS', doTre: 2 }, { dong: 2, ten: 'Đào hố móng mố M1', kieu: 'SS', doTre: -1 }]);
    // Gợi ý theo tên trùng (không tự gắn): dòng BOQ "Đổ bê tông bệ mố M1".
    expect(preview.congViec[2].goiY.dongBoq).toMatchObject({ dongBoqKey: lineA });
    expect(preview.congViec[1].goiY.dongBoq).toBeNull();
    expect((await view()).congViec).toEqual([]); // xem trước không ghi

    const done = await upload(chief, 'ghi', SAMPLE, 'tien-do-mau-msp.xml');
    expect(done).toMatchObject({ daThem: 7, daSua: 0, daXoa: 0, giuVaDanhDau: 0, daGhiBaseline0: true });
    const v = done.tienDo as ScheduleView;
    expect(v.congViec.map((c) => [c.ma, c.ten, c.cap, c.loai, c.maNgoai])).toEqual([
      ['1', 'Thi công mố M1', 1, 'TOM_TAT', '1'], ['1.1', 'Đào hố móng mố M1', 2, 'CONG_VIEC', '2'], ['1.2', 'Đổ bê tông bệ mố M1', 2, 'CONG_VIEC', '3'], ['1.3', 'Đổ bê tông thân mố M1 & hoàn thiện', 2, 'CONG_VIEC', '4'],
      ['2', 'Thi công trụ T1', 1, 'TOM_TAT', '5'], ['2.1', 'Khoan cọc trụ T1', 2, 'CONG_VIEC', '6'], ['3', 'Hoàn thành kết cấu phần dưới', 1, 'MOC', '7'],
    ]);
    expect(dates(byName(v, 'Thi công mố M1'))).toEqual(['2026-11-02', '2026-11-25']);
    expect(dates(byName(v, 'Hoàn thành kết cấu phần dưới'))).toEqual(['2026-11-30', '2026-11-30']);
    expect(v.congViec.map((c) => c.gang)).toEqual([false, true, true, true, false, false, true]);
    expect(v.congViec.map((c) => c.cachTinh)).toEqual(['THEO_VIEC_CON', 'THEO_KHOI_LUONG', 'THEO_KHOI_LUONG', 'THEO_KHOI_LUONG', 'THEO_VIEC_CON', 'THEO_KHOI_LUONG', 'NHAP_TAY']);
    expect(v.congViec.every((c) => c.hangMucId === null && c.khoiLuong.length === 0)).toBe(true); // gợi ý không tự gắn
    const name = (id: string) => v.congViec.find((c) => c.id === id)!.ten;
    expect(v.phuThuoc.map((d) => `${name(d.viecTruocId)} > ${name(d.viecSauId)} ${d.kieu}${d.doTre}`).sort()).toEqual([
      'Khoan cọc trụ T1 > Hoàn thành kết cấu phần dưới FS0', 'Đào hố móng mố M1 > Khoan cọc trụ T1 FF0', 'Đào hố móng mố M1 > Đổ bê tông bệ mố M1 FS0',
      'Đào hố móng mố M1 > Đổ bê tông thân mố M1 & hoàn thiện SS-1', 'Đổ bê tông bệ mố M1 > Đổ bê tông thân mố M1 & hoàn thiện FS2', 'Đổ bê tông thân mố M1 & hoàn thiện > Hoàn thành kết cấu phần dưới FS0',
    ].sort());
    expect(v.phuThuoc.every((d) => !d.viPham)).toBe(true);

    // Baseline 0 của tệp: thành baseline nháp, người nhập không tự duyệt được.
    expect(v.baseline).toMatchObject([{ so: 0, ten: 'Baseline 0 (từ tệp Microsoft Project)', trangThai: 'NHAP' }]);
    const baseline = (await api(t.app, chief).get(`/baseline-tien-do/${v.baseline[0].id}`).expect(200)).body as { dong: { ten: string; batDau: string; ketThuc: string }[] };
    expect(baseline.dong).toHaveLength(5);
    expect(baseline.dong.find((d) => d.ten === 'Đổ bê tông thân mố M1 & hoàn thiện')).toMatchObject({ batDau: '2026-11-17T00:00:00.000Z', ketThuc: '2026-11-24T00:00:00.000Z' });
    await api(t.app, director).post(`/baseline-tien-do/${v.baseline[0].id}/duyet`).expect(201);

    // Lần nhập và tệp gốc (có mã băm, tải lại được, kiểm toàn vẹn).
    const imports = (await api(t.app, engineer).get(`/tien-do/${scheduleId}/lan-nhap`).expect(200)).body as { id: string; loai: string; tep: string; tepId: string; soThem: number; canhBao: string[] }[];
    expect(imports).toMatchObject([{ id: done.lanNhapId, loai: 'MSP_XML', tep: 'tien-do-mau-msp.xml', soThem: 7 }]);
    expect(imports[0].canhBao.join(' ')).toContain('Nguồn lực trong tệp');
    expect((await api(t.app, chief).get(`/tep/${imports[0].tepId}/kiem-tra`).expect(200)).body).toMatchObject({ toanVen: true });
    await api(t.app, outsider).get(`/tien-do/${scheduleId}/lan-nhap`).expect(404);
    await api(t.app, outsider).get(`/tep/${imports[0].tepId}`).expect(404);
  });

  it('M12 bài 2: tệp có thực thể ngoài (XXE) hoặc vượt kích thước bị từ chối; vòng lặp phụ thuộc và kết thúc trước bắt đầu là lỗi chặn ở bước xem trước, bước ghi không ghi gì', async () => {
    const id = await newSchedule('Tiến độ thử tệp lỗi (giả lập)');
    const xxe = Buffer.from('<?xml version="1.0"?><!DOCTYPE Project [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><Project xmlns="http://schemas.microsoft.com/project"><Tasks><Task><UID>1</UID><Name>&xxe;</Name><OutlineLevel>1</OutlineLevel><Start>2026-11-02T08:00:00</Start><Finish>2026-11-03T17:00:00</Finish></Task></Tasks></Project>');
    for (const step of ['doc-thu', 'ghi'] as const) {
      const refused = await upload(chief, step, xxe, 'xxe.xml', {}, 400, id);
      expect(JSON.stringify(refused)).toContain('DOCTYPE hoặc thực thể');
      expect(JSON.stringify(refused)).not.toContain('root:');
    }
    await upload(chief, 'doc-thu', Buffer.from('không phải xml cũng không phải excel'), 'la.txt', {}, 400, id);
    const tooBig = Buffer.concat([Buffer.from('<?xml version="1.0"?><Project><Tasks><!--'), Buffer.alloc(MAX_SCHEDULE_IMPORT_BYTES, 0x20), Buffer.from('--></Tasks></Project>')]);
    await upload(chief, 'doc-thu', tooBig, 'qua-lon.xml', {}, 413, id);
    await upload(chief, 'ghi', tooBig, 'qua-lon.xml', {}, 413, id);

    const bad = xml(mspTask(1, 'A', '2026-11-02', '2026-11-07', link(2)) + mspTask(2, 'B', '2026-11-09', '2026-11-14', link(1)) + mspTask(3, 'Kết thúc trước bắt đầu', '2026-11-20', '2026-11-10'));
    const preview = (await upload(chief, 'doc-thu', bad, 'loi.xml', {}, 201, id)) as Preview;
    expect(preview.loi).toEqual(expect.arrayContaining(['Phụ thuộc tạo thành vòng lặp giữa các công việc: "A", "B".', 'Công việc thứ 3 ("Kết thúc trước bắt đầu"): ngày kết thúc trước ngày bắt đầu.']));
    const refused = await upload(chief, 'ghi', bad, 'loi.xml', {}, 400, id);
    expect(refused.message).toContain('chưa có gì được ghi');
    expect(refused.loi).toHaveLength(2);
    expect((await view(id)).congViec).toEqual([]);
    expect((await api(t.app, chief).get(`/tien-do/${id}/lan-nhap`).expect(200)).body).toEqual([]);
    expect(await t.prisma.attachment.count({ where: { projectId, entityType: 'ScheduleImport' } })).toBe(1); // chỉ có tệp của lần nhập thành công ở bài 1
  });

  it('M12 bài 3: nhập lại tệp đã sửa — việc khớp UID giữ taskKey, % tay, dòng khối lượng, hạng mục; việc bị bỏ khỏi tệp mặc định được giữ và đánh dấu; chọn xóa thì xóa; baseline đã có không bị ghi đè', async () => {
    const before = await view();
    const keyOf = Object.fromEntries(before.congViec.map((c) => [c.maNgoai, c.taskKey]));
    const base = byName(before, 'Đổ bê tông bệ mố M1');
    const milestone = byName(before, 'Hoàn thành kết cấu phần dưới');
    // Người dùng gắn dòng BOQ, hạng mục và ghi % tay sau lần nhập đầu.
    await api(t.app, chief).put(`/cong-viec-tien-do/${base.id}/khoi-luong`, { dong: [{ dongBoqKey: lineA, khoiLuong: '380' }] }).expect(200);
    await api(t.app, chief).put(`/cong-viec-tien-do/${base.id}`, { ten: base.ten, ma: base.maWbs, batDau: '2026-11-09', ketThuc: '2026-11-14', hangMucId: wbsId, gang: true, maNgoai: '3' }).expect(200);
    await api(t.app, chief).post(`/cong-viec-tien-do/${milestone.id}/phan-tram-tay`, { tyLePhanVan: 2500, ngay: '2026-11-20' }).expect(201);

    // Tệp sửa: đổi tên và ngày UID 3, đổi mã WBS UID 4, bỏ UID 6 (và liên kết tới nó), thêm UID 8, mốc ghi 60%.
    // Mẫu trên Windows có thể là CR LF; các mẫu thay thế bên dưới viết bằng LF.
    let text = SAMPLE.toString('utf8').replace(/\r\n/g, '\n');
    text = text.replace('<Name>Đổ bê tông bệ mố M1</Name>', '<Name>Đổ bê tông bệ mố M1 (đợt 1)</Name>').replace('<Finish>2026-11-14T17:00:00</Finish>', '<Finish>2026-11-16T17:00:00</Finish>');
    text = text.replace('<WBS>1.3</WBS>', '<WBS>1.9</WBS>');
    text = text.replace(/\s*<Task>\s*<UID>6<\/UID>[\s\S]*?<\/Task>/, '').replace(/\s*<PredecessorLink>\s*<PredecessorUID>6<\/PredecessorUID>[\s\S]*?<\/PredecessorLink>/, '');
    text = text.replace('<PercentComplete>0</PercentComplete>\n      <PredecessorLink>\n        <PredecessorUID>4</PredecessorUID>', '<PercentComplete>60</PercentComplete>\n      <PredecessorLink>\n        <PredecessorUID>4</PredecessorUID>');
    text = text.replace('  </Tasks>', `${mspTask(8, 'Lắp gối cầu mố M1', '2026-11-26', '2026-11-28', '<WBS>4</WBS>' + link(4))}\n  </Tasks>`);
    expect(text).not.toContain('<UID>6</UID>');
    expect(text).toContain('<PercentComplete>60</PercentComplete>');
    const edited = Buffer.from(text);

    const preview = (await upload(chief, 'doc-thu', edited, 'tien-do-sua.xml')) as Preview;
    expect(preview).toMatchObject({ soViecTrongTep: 7, soThem: 1, loi: [], baseline0: { coTrongTep: true, seGhi: false } });
    expect(preview.viecVang.map((m) => m.ten)).toEqual(['Khoan cọc trụ T1']);
    expect(Object.fromEntries(preview.congViec.map((c) => [c.ten, c.hanhDong]))).toMatchObject({ 'Đào hố móng mố M1': 'GIU_NGUYEN', 'Đổ bê tông bệ mố M1 (đợt 1)': 'SUA', 'Đổ bê tông thân mố M1 & hoàn thiện': 'SUA', 'Lắp gối cầu mố M1': 'THEM', 'Thi công trụ T1': 'GIU_NGUYEN' }); // việc con được giữ nên vẫn là việc tóm tắt
    expect(preview.boQua.join(' ')).toContain('bản tiến độ đã có baseline');

    const done = await upload(chief, 'ghi', edited, 'tien-do-sua.xml');
    expect(done).toMatchObject({ daThem: 1, daXoa: 0, giuVaDanhDau: 1, daGhiBaseline0: false });
    const after = done.tienDo as ScheduleView;
    expect(after.congViec).toHaveLength(8);
    const renamed = byName(after, 'Đổ bê tông bệ mố M1 (đợt 1)');
    expect(renamed).toMatchObject({ id: base.id, taskKey: keyOf['3'], hangMucId: wbsId, maNgoai: '3', khoiLuong: [{ dongBoqKey: lineA, khoiLuong: '380.0000' }] });
    expect(dates(renamed)).toEqual(['2026-11-09', '2026-11-16']);
    expect(byName(after, 'Đổ bê tông thân mố M1 & hoàn thiện')).toMatchObject({ taskKey: keyOf['4'], maWbs: '1.9' });
    // Mốc lấy % bằng cách nhập tay: % trong tệp được nhận, có dòng lịch sử.
    expect(byName(after, 'Hoàn thành kết cấu phần dưới')).toMatchObject({ taskKey: keyOf['7'], tyLeTayPhanVan: 6000 });
    const history = (await api(t.app, chief).get(`/cong-viec-tien-do/${milestone.id}/phan-tram-tay`).expect(200)).body as { tyLePhanVan: number; ghiChu: string | null }[];
    expect(history.map((h) => h.tyLePhanVan).sort()).toEqual([2500, 6000]);
    expect(history.find((h) => h.tyLePhanVan === 6000)!.ghiChu).toContain('tien-do-sua.xml');
    // Việc bị bỏ khỏi tệp: còn nguyên, được đánh dấu; việc tóm tắt cha của nó vẫn là việc tóm tắt.
    const kept = byName(after, 'Khoan cọc trụ T1');
    expect(kept.taskKey).toBe(keyOf['6']);
    expect((await t.prisma.scheduleTask.findUniqueOrThrow({ where: { id: kept.id } })).missingFromFile).toBe(true);
    expect(byName(after, 'Thi công trụ T1').loai).toBe('TOM_TAT');
    expect(after.baseline).toHaveLength(1); // baseline đã duyệt không bị đụng tới
    expect(after.baseline[0].trangThai).toBe('DA_DUYET');
    expect(after.phuThuoc.some((d) => d.viecTruocId === kept.id && d.viecSauId === base.id)).toBe(false);
    expect(after.phuThuoc.filter((d) => d.viecSauId === kept.id)).toHaveLength(1); // phụ thuộc cũ của việc vắng mặt được giữ

    // Nhập lại đúng tệp đó: không còn gì để thêm, sửa.
    const again = (await upload(chief, 'doc-thu', edited, 'tien-do-sua.xml')) as Preview;
    expect(again).toMatchObject({ soThem: 0, soSua: 0, soKhongDoi: 7 });
    // Chọn xóa việc vắng mặt.
    const removed = await upload(chief, 'ghi', edited, 'tien-do-sua.xml', { xoaViecVang: 'true' });
    expect(removed).toMatchObject({ daThem: 0, daXoa: 1, giuVaDanhDau: 0 });
    expect((removed.tienDo as ScheduleView).congViec.map((c) => c.ten)).not.toContain('Khoan cọc trụ T1');
    expect(byName(removed.tienDo as ScheduleView, 'Thi công trụ T1').loai).toBe('CONG_VIEC'); // hết việc con thì trở lại công việc thường
    // Nhập lại tệp gốc: việc UID 6 có lại (việc mới, khóa mới), việc UID 8 vắng mặt.
    const back = (await upload(chief, 'doc-thu', SAMPLE, 'tien-do-mau-msp.xml')) as Preview;
    expect(back.soThem).toBe(1);
    expect(back.viecVang.map((m) => m.ten)).toEqual(['Lắp gối cầu mố M1']);
    expect((await api(t.app, chief).get(`/tien-do/${scheduleId}/lan-nhap`).expect(200)).body).toHaveLength(3);
  });

  it('M12 bài 4: nhập Excel theo mẫu — tải mẫu, "3FS+2" đọc đúng, gắn hạng mục và dòng BOQ theo mã, lỗi theo dòng bằng tiếng Việt; xuất Excel rồi nhập lại không đổi gì', async () => {
    const template = await api(t.app, engineer).get('/tep-mau-tien-do').buffer().parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); }).expect(200);
    const sheets = await readWorkbook(template.body as Buffer);
    expect(sheets[0].rows.some((r) => r.join('|') === HEADER.join('|'))).toBe(true);

    const id = await newSchedule('Tiến độ nhập từ Excel (giả lập)');
    const broken = await workbook([HEADER, [1, null, 'Việc sai ngày', 1, '10/11/2026', '05/11/2026', '7FS+1', null, null], [2, null, null, 1, '02/11/2026', '03/11/2026', null, null, null]]);
    const refused = await upload(chief, 'ghi', broken, 'tien-do-loi.xlsx', {}, 400, id);
    expect(refused.loi).toEqual(expect.arrayContaining(['Dòng 2: ngày kết thúc trước ngày bắt đầu.', 'Dòng 2: việc trước "7" không có trong tệp.', 'Dòng 3: thiếu tên công việc.']));
    expect((await view(id)).congViec).toEqual([]);
    await upload(chief, 'doc-thu', await workbook([['Cột lạ', 'Cột khác'], ['a', 'b']]), 'khong-tieu-de.xlsx', {}, 400, id);

    const file = await workbook([
      ['Tiến độ thi công mố M1 (giả lập)'], [],
      HEADER,
      [1, 'A', 'Thi công mố M1 đợt 2', 1, null, null, null, null, 'M1'],
      [2, 'A.1', 'Đào hố móng', 2, '02/11/2026', '07/11/2026', null, 'KHONG-CO', 'M1'],
      [3, 'A.2', 'Đổ bê tông bệ mố', 2, '09/11/2026', '14/11/2026', '2', 'BT-M1', 'M1'],
      [4, 'A.3', 'Đổ bê tông thân trụ', 2, '18/11/2026', '25/11/2026', '3FS+2; A.1SS-1', 'BT-T1', 'SAI-MA'],
      [5, 'B', 'Hoàn thành mố', 1, '26/11/2026', null, '4', null, null],
    ]);
    const preview = (await upload(chief, 'doc-thu', file, 'tien-do.xlsx', {}, 201, id)) as Preview & { trangTinh: string; dongTieuDe: number };
    expect(preview).toMatchObject({ loai: 'EXCEL', trangTinh: 'Tiến độ', dongTieuDe: 3, soViecTrongTep: 5, soThem: 5, loi: [], baseline0: { coTrongTep: false, seGhi: false } });
    expect(preview.canhBao).toEqual(expect.arrayContaining(['Dòng 5: mã dòng BOQ "KHONG-CO" không có trong hợp đồng nên không gắn.', 'Dòng 7: mã hạng mục "SAI-MA" không có trong dự án nên không gắn.']));
    expect(preview.congViec[3].viecTruoc).toEqual([{ dong: 6, ten: 'Đổ bê tông bệ mố', kieu: 'FS', doTre: 2 }, { dong: 5, ten: 'Đào hố móng', kieu: 'SS', doTre: -1 }]);

    const done = await upload(chief, 'ghi', file, 'tien-do.xlsx', {}, 201, id);
    const v = done.tienDo as ScheduleView;
    expect(v.congViec.map((c) => [c.ma, c.loai, c.cap, c.hangMucId === wbsId])).toEqual([['A', 'TOM_TAT', 1, true], ['A.1', 'CONG_VIEC', 2, true], ['A.2', 'CONG_VIEC', 2, true], ['A.3', 'CONG_VIEC', 2, false], ['B', 'MOC', 1, false]]);
    expect(dates(byName(v, 'Thi công mố M1 đợt 2'))).toEqual(['2026-11-02', '2026-11-25']);
    expect(byName(v, 'Đổ bê tông bệ mố').khoiLuong).toMatchObject([{ dongBoqKey: lineA, khoiLuong: '400.0000' }]); // khối lượng BOQ vì dòng chỉ gắn một việc
    expect(byName(v, 'Đổ bê tông thân trụ').khoiLuong).toMatchObject([{ dongBoqKey: lineB, khoiLuong: '600.0000' }]);
    expect(byName(v, 'Đào hố móng').khoiLuong).toEqual([]);
    const name = (taskId: string) => v.congViec.find((c) => c.id === taskId)!.ten;
    expect(v.phuThuoc.map((d) => `${name(d.viecTruocId)} > ${name(d.viecSauId)} ${d.kieu}${d.doTre}`).sort()).toEqual(['Đào hố móng > Đổ bê tông bệ mố FS0', 'Đào hố móng > Đổ bê tông thân trụ SS-1', 'Đổ bê tông bệ mố > Đổ bê tông thân trụ FS2', 'Đổ bê tông thân trụ > Hoàn thành mố FS0'].sort());

    // Xuất Excel: ai xem được dự án cũng xuất được; nhập lại tệp vừa xuất thì không có gì đổi (khớp theo cột Khóa).
    const exported = (await api(t.app, engineer).get(`/tien-do/${id}/xuat-excel`).buffer().parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); }).expect(200)).body as Buffer;
    await api(t.app, outsider).get(`/tien-do/${id}/xuat-excel`).expect(404);
    const grid = (await readWorkbook(exported))[0].rows;
    expect(grid.find((r) => r[2] === 'Đổ bê tông thân trụ')!.slice(0, 9)).toEqual([4, 'A.3', 'Đổ bê tông thân trụ', 2, '18/11/2026', '25/11/2026', '2SS-1; 3FS+2', 'BT-T1', null]);
    expect(grid.find((r) => r[2] === 'Hoàn thành mố')!.slice(4, 7)).toEqual(['26/11/2026', null, '4FS']);
    expect(JSON.stringify(grid)).not.toMatch(/2500000|đơn giá|thành tiền/i);
    const roundTrip = (await upload(chief, 'doc-thu', exported, 'tien-do-xuat.xlsx', {}, 201, id)) as Preview;
    expect(roundTrip).toMatchObject({ loai: 'EXCEL', soViecTrongTep: 5, soThem: 0, soSua: 0, soKhongDoi: 5, viecVang: [], loi: [] });

    // Sửa tệp xuất (đổi tên, đổi mã) rồi nhập lại: vẫn khớp đúng việc nhờ cột Khóa, dòng khối lượng còn nguyên.
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(exported as unknown as ArrayBuffer);
    wb.worksheets[0].eachRow((row) => {
      if (row.getCell(3).value === 'Đổ bê tông bệ mố') {
        row.getCell(3).value = 'Đổ bê tông bệ mố (đã đổi tên)';
        row.getCell(2).value = 'A.20';
      }
    });
    const changed = await upload(chief, 'ghi', Buffer.from(await wb.xlsx.writeBuffer()), 'tien-do-xuat-sua.xlsx', {}, 201, id);
    expect(changed).toMatchObject({ daThem: 0, daSua: 1, khongDoi: 4, giuVaDanhDau: 0 });
    expect(byName(changed.tienDo as ScheduleView, 'Đổ bê tông bệ mố (đã đổi tên)')).toMatchObject({ id: byName(v, 'Đổ bê tông bệ mố').id, taskKey: byName(v, 'Đổ bê tông bệ mố').taskKey, maWbs: 'A.20', khoiLuong: [{ dongBoqKey: lineA, khoiLuong: '400.0000' }] });

    // Bản tiến độ đã lưu trữ không nhập được.
    await api(t.app, director).post(`/tien-do/${id}/dat-dang-dung`).expect(201);
    await api(t.app, director).post(`/tien-do/${id}/luu-tru`).expect(201);
    await upload(chief, 'doc-thu', file, 'tien-do.xlsx', {}, 409, id);
  });
});
