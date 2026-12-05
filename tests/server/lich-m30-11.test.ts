// M30-11 (docs/63 mục 3.5, 4.7, 4.8, 7 số 12, 13; PL-17, PL-45 — CHUA-DOI-CHIEU): lịch và đường dẫn lịch iCalendar.
// Số 12: lịch cá nhân gộp họp, hạn việc, nghỉ, ngày lễ; lịch đơn vị chỉ ghi "Vắng"; mục không có quyền chỉ "Bận"; lịch dự án chỉ cho người có vai trò.
// Số 13: cấu hình tắt → 404; mã sai, thu hồi, tài khoản khóa, nghỉ việc → 404 như nhau; chỉ lưu mã băm; tạo mới thu hồi cũ; quá 60 lần/giờ → 429;
// tệp .ics đúng định dạng; không có mô tả việc, số tiền, loại nghỉ, tên người ngoài; mục riêng tư và CHI_BAN ghi "Bận". Dữ liệu giả lập.
import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LICH_CONFIG, lichConfigFrom } from '../../app/server/src/work/calendar-config.js';
import { feedEvent, hashFeedSecret, newFeedSecret, secretFromFile } from '../../app/server/src/work/calendar-feed.js';
import type { CalendarItem } from '../../app/server/src/work/calendar.js';
import { buildIcs, escapeText, foldLine, sequenceFrom, vnLocalStamp } from '../../app/server/src/work/icalendar.js';
import { vnDate } from '../../app/server/src/work/work-calendar.js';
import { appendStatusHistory } from '../../app/server/src/personnel/employee-dispatch.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

/** Bộ kiểm định dạng nhỏ theo RFC 5545: CRLF, dòng ≤ 75 byte, cặp BEGIN/END, bỏ gập dòng. */
function checkIcs(body: string): { lines: string[]; events: Record<string, string>[] } {
  expect(body.endsWith('\r\n')).toBe(true);
  const raw = body.slice(0, -2).split('\r\n');
  for (const line of raw) {
    expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    expect(line.includes('\n')).toBe(false);
  }
  const lines: string[] = [];
  for (const line of raw) {
    if (line.startsWith(' ')) lines[lines.length - 1] += line.slice(1);
    else lines.push(line);
  }
  const stack: string[] = [];
  const events: Record<string, string>[] = [];
  let current: Record<string, string> | null = null;
  for (const line of lines) {
    if (line.startsWith('BEGIN:')) {
      stack.push(line.slice(6));
      if (line === 'BEGIN:VEVENT') current = {};
    } else if (line.startsWith('END:')) {
      expect(stack.pop()).toBe(line.slice(4));
      if (line === 'END:VEVENT' && current) {
        events.push(current);
        current = null;
      }
    } else if (current) {
      const colon = line.indexOf(':');
      const name = line.slice(0, colon).split(';')[0];
      current[name] = line.slice(colon + 1);
      current[`${name}#raw`] = line;
    }
  }
  expect(stack).toEqual([]);
  expect(lines[0]).toBe('BEGIN:VCALENDAR');
  expect(lines).toContain('VERSION:2.0');
  expect(lines).toContain('BEGIN:VTIMEZONE');
  expect(lines).toContain('TZID:Asia/Ho_Chi_Minh');
  for (const event of events) {
    expect(event.UID).toBeTruthy();
    expect(event.DTSTAMP).toMatch(/^\d{8}T\d{6}Z$/);
    expect(event.SEQUENCE).toMatch(/^\d+$/);
  }
  return { lines, events };
}

function item(over: Partial<CalendarItem> = {}): CalendarItem {
  return {
    khoa: 'CUOC_HOP-1', nguon: 'CUOC_HOP', doiTuongId: '1', tieuDe: 'Giao ban, tuần; 49', caNgay: false,
    batDau: '2031-03-10T02:00:00.000Z', ketThuc: '2031-03-10T03:00:00.000Z', tuNgay: null, denNgay: null,
    diaDiem: 'Phòng họp tầng 2', duongDan: 'cuoc-hop/1', ban: false, mo: false, rieng: false, capNhat: '2026-12-01T00:00:00.000Z', ...over,
  };
}

describe('M30-11: bộ sinh iCalendar và quy tắc che (không cần cơ sở dữ liệu)', () => {
  it('thoát ký tự đặc biệt , ; \\ và xuống dòng', () => {
    expect(escapeText('a,b;c\\d\ne\r\nf')).toBe('a\\,b\\;c\\\\d\\ne\\nf');
  });

  it('gập dòng ≤ 75 byte, không cắt giữa ký tự tiếng Việt, bỏ gập ra đúng chuỗi gốc', () => {
    const line = `SUMMARY:${'Họp kỹ thuật hiện trường đường dẫn nước ở khu đô thị mới '.repeat(4)}`;
    const folded = foldLine(line);
    const parts = folded.split('\r\n');
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(Buffer.byteLength(part, 'utf8')).toBeLessThanOrEqual(75);
    expect(parts.slice(1).every((part) => part.startsWith(' '))).toBe(true);
    expect(parts.map((part, i) => (i === 0 ? part : part.slice(1))).join('')).toBe(line);
    expect(foldLine('UID:ngan')).toBe('UID:ngan');
  });

  it('tệp có VCALENDAR, VTIMEZONE, sự kiện có giờ theo giờ Việt Nam, sự kiện cả ngày DTEND là ngày hôm sau', () => {
    const body = buildIcs({
      name: 'Lịch 368',
      events: [
        { uid: 'CUOC_HOP-a@xaylap368', dtstamp: new Date('2026-12-05T10:00:00Z'), sequence: 3, summary: 'Họp, giao ban; tuần', start: new Date('2031-03-10T02:00:00Z'), end: new Date('2031-03-10T03:30:00Z'), location: 'Phòng 1' },
        { uid: 'HAN_VIEC-b@xaylap368', dtstamp: new Date('2026-12-05T10:00:00Z'), sequence: 0, summary: 'Hạn việc', allDay: { from: '2031-03-12', to: '2031-03-12' } },
      ],
    });
    const { events } = checkIcs(body);
    expect(events).toHaveLength(2);
    expect(events[0]['DTSTART#raw']).toBe('DTSTART;TZID=Asia/Ho_Chi_Minh:20310310T090000');
    expect(events[0]['DTEND#raw']).toBe('DTEND;TZID=Asia/Ho_Chi_Minh:20310310T103000');
    expect(events[0].SUMMARY).toBe('Họp\\, giao ban\\; tuần');
    expect(events[1]['DTSTART#raw']).toBe('DTSTART;VALUE=DATE:20310312');
    expect(events[1]['DTEND#raw']).toBe('DTEND;VALUE=DATE:20310313');
    expect(vnLocalStamp(new Date('2031-03-10T17:30:00Z'))).toBe('20310311T003000');
  });

  it('SEQUENCE tăng khi đối tượng bị sửa sau đó', () => {
    expect(sequenceFrom(new Date('2026-12-01T00:10:00Z'))).toBeGreaterThan(sequenceFrom(new Date('2026-12-01T00:00:00Z')));
    expect(sequenceFrom(new Date('2020-01-01T00:00:00Z'))).toBe(0);
  });

  it('che mục: HAN_CHE → Bận, việc riêng tư → Hạn việc, CHI_BAN → mọi mục Bận/Hạn việc, không địa điểm, không đường dẫn', () => {
    const stamp = new Date('2026-12-05T00:00:00Z');
    const normal = feedEvent(item(), { detail: 'DAY_DU', dtstamp: stamp, baseUrl: 'https://phan-mem.gia-lap' });
    expect(normal.summary).toBe('Giao ban, tuần; 49');
    expect(normal.location).toBe('Phòng họp tầng 2');
    expect(normal.url).toBe('https://phan-mem.gia-lap/#/cuoc-hop/1');
    expect(normal.uid).toBe('CUOC_HOP-1@xaylap368');
    const restricted = feedEvent(item({ rieng: true }), { detail: 'DAY_DU', dtstamp: stamp, baseUrl: 'https://phan-mem.gia-lap' });
    expect([restricted.summary, restricted.location, restricted.url]).toEqual(['Bận', null, null]);
    const privateTask = feedEvent(item({ nguon: 'HAN_VIEC', khoa: 'HAN_VIEC-2', rieng: true, diaDiem: null }), { detail: 'DAY_DU', dtstamp: stamp });
    expect(privateTask.summary).toBe('Hạn việc');
    const busyMode = feedEvent(item(), { detail: 'CHI_BAN', dtstamp: stamp, baseUrl: 'https://phan-mem.gia-lap' });
    expect([busyMode.summary, busyMode.location, busyMode.url]).toEqual(['Bận', null, null]);
    expect(feedEvent(item({ nguon: 'HAN_VIEC' }), { detail: 'CHI_BAN', dtstamp: stamp }).summary).toBe('Hạn việc');
    expect(feedEvent(item({ nguon: 'NGHI', tieuDe: 'Nghỉ (có nửa ngày)' }), { detail: 'DAY_DU', dtstamp: stamp }).summary).toBe('Nghỉ');
  });

  it('mã bí mật 32 byte, chỉ lưu mã băm SHA-256; tên tệp sai dạng thì không nhận', () => {
    const secret = newFeedSecret();
    expect(Buffer.from(secret, 'base64url')).toHaveLength(32);
    expect(hashFeedSecret(secret)).toBe(createHash('sha256').update(secret).digest('hex'));
    expect(secretFromFile(`${secret}.ics`)).toBe(secret);
    expect(secretFromFile(secret)).toBeNull();
    expect(secretFromFile('abc.ics')).toBeNull();
  });

  it('cấu hình lich mặc định tắt đồng bộ ra ngoài; chỉ đúng true mới bật', () => {
    expect(DEFAULT_LICH_CONFIG.dongBoRaNgoai).toBe(false);
    expect(lichConfigFrom(undefined).dongBoRaNgoai).toBe(false);
    expect(lichConfigFrom({ dongBoRaNgoai: 'true' }).dongBoRaNgoai).toBe(false);
    expect(lichConfigFrom({ dongBoRaNgoai: true, ngaySau: -5 })).toEqual({ ...DEFAULT_LICH_CONFIG, dongBoRaNgoai: true });
  });
});

describe.skipIf(!hasDatabase)('M30-11: lịch và đường dẫn lịch (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let admin: TestUser;
  let chair: TestUser;
  let me: TestUser;
  let mate: TestUser;
  let outsider: TestUser;
  let external: TestUser;
  let unitId: string;
  let meEmployeeId: string;
  const LEAVE_SYMBOL = `OM-BI-MAT-${randomUUID().slice(0, 6)}`;
  const TASK_DESCRIPTION = 'Mô tả việc bí mật 123.456.789 đồng';
  const EXTERNAL_NAME = `Ông Tư Vấn ${randomUUID().slice(0, 6)}`;
  // Ngày giả lập tương đối với hôm nay để nằm trong khoảng mặc định của đường dẫn lịch (30 ngày trước, 180 ngày sau).
  const plus = (days: number) => vnDate(new Date(Date.now() + days * 86_400_000));
  const DAY = plus(40);
  const HOLIDAY = plus(43);
  const at = (time: string) => new Date(`${DAY}T${time}:00+07:00`).toISOString();
  let meetingId: string;
  let restrictedId: string;
  let declinedId: string;
  let taskId: string;
  let mateTaskId: string;
  let matePrivateTaskId: string;
  let unitMeetingId: string;
  let seq = 2_000_000 + Math.floor(Math.random() * 100_000_000);

  const setConfig = (body: Partial<typeof DEFAULT_LICH_CONFIG>) => api(t.app, admin).put('/lich/cau-hinh', { ...DEFAULT_LICH_CONFIG, ...body }).expect(200);
  const readIcs = (secret: string) => request(t.app.getHttpServer()).get(`/api/lich/ics/${secret}.ics`);
  const meeting = async (by: TestUser, body: Record<string, unknown>) => (await api(t.app, by).post('/cuoc-hop', {
    loai: 'HOP_DU_AN', chuTriId: by.id, batDau: at('09:00'), ketThuc: at('10:00'), ...body,
  }).expect(201)).body.id as string;
  const task = async (data: { assignerId: string; assigneeId: string; private?: boolean; title: string; projectId?: string | null }) => {
    seq += 1;
    const due = new Date(`${DAY}T16:59:59.999Z`);
    return (await t.prisma.workTask.create({
      data: {
        seq, number: `CV-LICH-${seq}`, title: data.title, description: TASK_DESCRIPTION, assignerId: data.assignerId, assigneeId: data.assigneeId,
        originalDueAt: due, effectiveDueAt: due, needsResultApproval: true, status: 'DANG_LAM', private: data.private ?? false, projectId: data.projectId ?? null,
      },
    })).id;
  };
  const view = (user: TestUser, query: string) => api(t.app, user).get(`/lich?tu=${plus(39)}&den=${plus(45)}${query}`);

  beforeAll(async () => {
    t = await createTestApp();
    await t.prisma.appSetting.deleteMany({ where: { key: 'lich' } });
    projectId = await createProject(t.prisma, 'Dự án lịch giả lập');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    chair = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    me = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    mate = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, []);
    external = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    await t.prisma.user.update({ where: { id: external.id }, data: { external: true } });
    unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Phòng lịch giả lập', type: 'PHONG', validFrom: new Date('2020-01-01T00:00:00.000Z') } })).id;
    meEmployeeId = (await t.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Người xem lịch giả lập', orgUnitId: unitId, userId: me.id } })).id;
    const mateEmployee = await t.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Đồng nghiệp vắng giả lập', orgUnitId: unitId, userId: mate.id } });
    await t.prisma.leaveRequest.create({ data: { employeeId: mateEmployee.id, symbol: LEAVE_SYMBOL, reason: 'Lý do nghỉ bí mật', fromDate: new Date(`${DAY}T00:00:00.000Z`), toDate: new Date(`${DAY}T00:00:00.000Z`), status: 'DA_DUYET' } });
    await t.prisma.leaveRequest.create({ data: { employeeId: meEmployeeId, symbol: LEAVE_SYMBOL, fromDate: new Date(`${plus(41)}T00:00:00.000Z`), toDate: new Date(`${plus(42)}T00:00:00.000Z`), status: 'DA_DUYET' } });
    await t.prisma.leaveRequest.create({ data: { employeeId: meEmployeeId, symbol: LEAVE_SYMBOL, fromDate: new Date(`${plus(44)}T00:00:00.000Z`), toDate: new Date(`${plus(44)}T00:00:00.000Z`), status: 'NHAP' } });
    await t.prisma.holiday.upsert({ where: { date: new Date(`${HOLIDAY}T00:00:00.000Z`) }, create: { date: new Date(`${HOLIDAY}T00:00:00.000Z`), name: 'Ngày lễ giả lập' }, update: {} });

    meetingId = await meeting(chair, {
      tieuDe: 'Giao ban, công trường; tuần 11', diaDiem: 'Lán trại số 2', duAnId: projectId,
      nguoiDu: [{ nguoiDungId: me.id }, { hoTen: EXTERNAL_NAME, donVi: 'Tư vấn giả lập' }],
    });
    restrictedId = await meeting(chair, { tieuDe: 'Họp kín về nhân sự', doRiengTu: 'HAN_CHE', batDau: at('13:00'), ketThuc: at('14:00'), diaDiem: 'Phòng giám đốc', nguoiDu: [{ nguoiDungId: me.id }] });
    declinedId = await meeting(chair, { tieuDe: 'Họp tôi không dự', batDau: at('15:00'), ketThuc: at('16:00'), nguoiDu: [{ nguoiDungId: me.id }] });
    await api(t.app, me).post(`/cuoc-hop/${declinedId}/phan-hoi`, { phanHoi: 'KHONG_THAM_DU' }).expect(201);
    unitMeetingId = await meeting(chair, { tieuDe: 'Họp phòng hạn chế', doRiengTu: 'HAN_CHE', donViId: unitId, batDau: at('16:00'), ketThuc: at('17:00'), nguoiDu: [{ nguoiDungId: mate.id }] });
    taskId = await task({ assignerId: chair.id, assigneeId: me.id, title: 'Nộp hồ sơ hoàn công', projectId });
    mateTaskId = await task({ assignerId: chair.id, assigneeId: mate.id, title: 'Việc thường của đồng nghiệp' });
    matePrivateTaskId = await task({ assignerId: chair.id, assigneeId: mate.id, title: 'Việc riêng của đồng nghiệp', private: true });
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'lich' } });
    await t?.close();
  });

  it('số 12: lịch cá nhân gộp họp (họp đã từ chối hiện mờ), hạn việc, đơn nghỉ đã duyệt (không loại nghỉ), ngày lễ', async () => {
    const res = await view(me, '').expect(200);
    const items = res.body.muc as CalendarItem[];
    const byKey = new Map(items.map((row) => [row.khoa, row]));
    expect(byKey.get(`CUOC_HOP-${meetingId}`)).toMatchObject({ tieuDe: 'Giao ban, công trường; tuần 11', diaDiem: 'Lán trại số 2', duongDan: `cuoc-hop/${meetingId}`, ban: false, mo: false });
    expect(byKey.get(`CUOC_HOP-${restrictedId}`)).toMatchObject({ tieuDe: 'Họp kín về nhân sự', rieng: true, ban: false });
    expect(byKey.get(`CUOC_HOP-${declinedId}`)?.mo).toBe(true);
    expect(byKey.get(`HAN_VIEC-${taskId}`)).toMatchObject({ caNgay: true, tuNgay: DAY, denNgay: DAY, duongDan: `cong-viec/${taskId}` });
    const leaves = items.filter((row) => row.nguon === 'NGHI');
    expect(leaves).toHaveLength(1);
    expect(leaves[0]).toMatchObject({ tieuDe: 'Nghỉ', tuNgay: plus(41), denNgay: plus(42) });
    expect(items.some((row) => row.nguon === 'NGAY_LE' && row.tuNgay === HOLIDAY)).toBe(true);
    expect(items.some((row) => row.khoa === `CUOC_HOP-${unitMeetingId}`)).toBe(false);
    expect(JSON.stringify(res.body)).not.toContain(LEAVE_SYMBOL);
    expect(JSON.stringify(res.body)).not.toContain(TASK_DESCRIPTION);
    // Tắt nguồn họp thì không còn mục họp.
    const noMeetings = await view(me, '&hop=0').expect(200);
    expect((noMeetings.body.muc as CalendarItem[]).some((row) => row.nguon === 'CUOC_HOP')).toBe(false);
  });

  it('số 12: lịch đơn vị chỉ ghi "Vắng" không loại nghỉ; họp hạn chế và việc không có quyền chỉ "Bận"; việc riêng tư không hiện', async () => {
    const res = await view(me, `&phamVi=DON_VI&ma=${unitId}`).expect(200);
    const items = res.body.muc as CalendarItem[];
    const absent = items.filter((row) => row.nguon === 'VANG');
    expect(absent.length).toBeGreaterThanOrEqual(2);
    expect(absent.every((row) => row.tieuDe.startsWith('Vắng'))).toBe(true);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(LEAVE_SYMBOL);
    expect(text).not.toContain('Lý do nghỉ bí mật');
    expect(items.find((row) => row.khoa === `CUOC_HOP-${unitMeetingId}`)).toMatchObject({ tieuDe: 'Bận', ban: true, duongDan: null, diaDiem: null, doiTuongId: null });
    expect(text).not.toContain('Họp phòng hạn chế');
    expect(items.find((row) => row.khoa === `HAN_VIEC-${mateTaskId}`)).toMatchObject({ tieuDe: 'Bận', ban: true, duongDan: null });
    expect(items.some((row) => row.khoa === `HAN_VIEC-${matePrivateTaskId}`)).toBe(false);
    // Người ngoài đơn vị không xem được; tắt "mọi thành viên xem" thì thành viên thường cũng không.
    await view(outsider, `&phamVi=DON_VI&ma=${unitId}`).expect(403);
    await setConfig({ thanhVienXemLichDonVi: false });
    await view(me, `&phamVi=DON_VI&ma=${unitId}`).expect(403);
    await setConfig({});
    // Quản trị (xem toàn công ty) mở được họp hạn chế của đơn vị.
    const adminView = await view(admin, `&phamVi=DON_VI&ma=${unitId}`).expect(200);
    expect((adminView.body.muc as CalendarItem[]).find((row) => row.khoa === `CUOC_HOP-${unitMeetingId}`)?.tieuDe).toBe('Họp phòng hạn chế');
  });

  it('số 12: lịch dự án chỉ cho người có vai trò ở dự án; tài khoản ngoài bị chặn', async () => {
    const res = await view(me, `&phamVi=DU_AN&ma=${projectId}`).expect(200);
    const keys = (res.body.muc as CalendarItem[]).map((row) => row.khoa);
    expect(keys).toContain(`CUOC_HOP-${meetingId}`);
    expect(keys).toContain(`HAN_VIEC-${taskId}`);
    await view(outsider, `&phamVi=DU_AN&ma=${projectId}`).expect(403);
    await view(external, '').expect(403);
    await api(t.app, external).get('/lich/duong-dan').expect(403);
  });

  it('số 13: cấu hình tắt thì không tạo được đường dẫn; chỉ quản trị bật được', async () => {
    await api(t.app, me).post('/lich/duong-dan', {}).expect(409);
    await api(t.app, me).put('/lich/cau-hinh', { ...DEFAULT_LICH_CONFIG, dongBoRaNgoai: true }).expect(403);
    const read = await api(t.app, me).get('/lich/cau-hinh').expect(200);
    expect(read.body.dongBoRaNgoai).toBe(false);
  });

  it('số 13: chỉ lưu mã băm; tệp .ics đúng định dạng, UID ổn định, che đúng, không lộ mô tả, tiền, loại nghỉ, người ngoài', async () => {
    await setConfig({ dongBoRaNgoai: true });
    const created = await api(t.app, me).post('/lich/duong-dan', {}).expect(201);
    const secret = created.body.maBiMat as string;
    expect(created.body.duongDan).toBe(`/api/lich/ics/${secret}.ics`);
    const row = await t.prisma.calendarFeedToken.findUniqueOrThrow({ where: { id: created.body.id } });
    expect(row.tokenHash).toBe(createHash('sha256').update(secret).digest('hex'));
    expect(JSON.stringify(row)).not.toContain(secret);
    const status = await api(t.app, me).get('/lich/duong-dan').expect(200);
    expect(JSON.stringify(status.body)).not.toContain(secret);
    expect(JSON.stringify(status.body)).not.toContain(row.tokenHash);

    const first = await readIcs(secret).expect(200);
    expect(first.headers['content-type']).toContain('text/calendar');
    const body = first.text;
    const { events } = checkIcs(body);
    const byUid = new Map(events.map((event) => [event.UID, event]));
    const open = byUid.get(`CUOC_HOP-${meetingId}@xaylap368`);
    expect(open?.SUMMARY).toBe('Giao ban\\, công trường\\; tuần 11');
    expect(open?.LOCATION).toBe('Lán trại số 2');
    expect(open?.['DTSTART#raw']).toMatch(/^DTSTART;TZID=Asia\/Ho_Chi_Minh:\d{8}T090000$/);
    const restricted = byUid.get(`CUOC_HOP-${restrictedId}@xaylap368`);
    expect(restricted?.SUMMARY).toBe('Bận');
    expect(restricted?.LOCATION).toBeUndefined();
    expect(byUid.has(`CUOC_HOP-${declinedId}@xaylap368`)).toBe(false);
    expect(byUid.get(`HAN_VIEC-${taskId}@xaylap368`)?.SUMMARY).toBe('Nộp hồ sơ hoàn công');
    const leave = events.find((event) => event.UID.startsWith('NGHI-'));
    expect(leave?.SUMMARY).toBe('Nghỉ');
    for (const forbidden of [TASK_DESCRIPTION, '123.456.789', LEAVE_SYMBOL, EXTERNAL_NAME, 'Họp kín về nhân sự', 'Phòng giám đốc', 'DESCRIPTION', 'ATTENDEE']) {
      expect(body).not.toContain(forbidden);
    }
    const second = await readIcs(secret).expect(200);
    expect(checkIcs(second.text).events.map((event) => event.UID).sort()).toEqual(events.map((event) => event.UID).sort());
    const after = await t.prisma.calendarFeedToken.findUniqueOrThrow({ where: { id: row.id } });
    expect(after.readCount).toBe(2);
    expect(after.lastReadAt).not.toBeNull();

    // Chế độ CHI_BAN: mọi mục "Bận"/"Hạn việc", không địa điểm.
    const busy = await api(t.app, me).post('/lich/duong-dan', { cheDo: 'CHI_BAN' }).expect(201);
    const busyIcs = checkIcs((await readIcs(busy.body.maBiMat).expect(200)).text);
    expect(busyIcs.events.length).toBeGreaterThan(0);
    for (const event of busyIcs.events) {
      expect(['Bận', 'Hạn việc']).toContain(event.SUMMARY);
      expect(event.LOCATION).toBeUndefined();
    }
    // Tạo mới đã thu hồi cái cũ.
    await readIcs(secret).expect(404);
    expect((await t.prisma.calendarFeedToken.findUniqueOrThrow({ where: { id: row.id } })).revokedReason).toBe('TAO_MOI');
    expect(await t.prisma.calendarFeedToken.count({ where: { userId: me.id, revokedAt: null } })).toBe(1);
  });

  it('số 13: mã sai, thu hồi, tài khoản khóa, nghỉ việc, cấu hình tắt → 404 như nhau; quá 60 lần mỗi giờ → 429', async () => {
    await setConfig({ dongBoRaNgoai: true });
    const fresh = await api(t.app, me).post('/lich/duong-dan', {}).expect(201);
    const secret = fresh.body.maBiMat as string;
    await readIcs(secret).expect(200);
    const wrong = await readIcs(newFeedSecret()).expect(404);
    const malformed = await readIcs('khong-phai-ma').expect(404);
    expect(malformed.body).toEqual(wrong.body);

    await setConfig({ dongBoRaNgoai: false });
    expect((await readIcs(secret).expect(404)).body).toEqual(wrong.body);
    await setConfig({ dongBoRaNgoai: true });

    await t.prisma.user.update({ where: { id: me.id }, data: { active: false } });
    expect((await readIcs(secret).expect(404)).body).toEqual(wrong.body);
    await t.prisma.user.update({ where: { id: me.id }, data: { active: true } });

    await t.prisma.employee.update({ where: { id: meEmployeeId }, data: { status: 'DA_NGHI' } });
    expect((await readIcs(secret).expect(404)).body).toEqual(wrong.body);
    await t.prisma.employee.update({ where: { id: meEmployeeId }, data: { status: 'CHINH_THUC' } });
    await readIcs(secret).expect(200);

    // Giới hạn 60 lần mỗi giờ.
    await t.prisma.calendarFeedToken.update({ where: { id: fresh.body.id }, data: { rateWindowStart: new Date(), rateWindowCount: 59 } });
    await readIcs(secret).expect(200);
    await readIcs(secret).expect(429);
    await t.prisma.calendarFeedToken.update({ where: { id: fresh.body.id }, data: { rateWindowStart: new Date(Date.now() - 61 * 60 * 1000) } });
    await readIcs(secret).expect(200);

    // Tự thu hồi.
    await api(t.app, me).post('/lich/duong-dan/thu-hoi').expect(200);
    expect((await readIcs(secret).expect(404)).body).toEqual(wrong.body);
  });

  it('số 13: nhân viên chuyển DA_NGHI thì tự thu hồi; quản trị thu hồi của người khác có ghi nhật ký', async () => {
    await setConfig({ dongBoRaNgoai: true });
    const created = await api(t.app, me).post('/lich/duong-dan', {}).expect(201);
    await appendStatusHistory(t.prisma, { employeeId: meEmployeeId, status: 'DA_NGHI', effectiveDate: new Date('2026-12-01T00:00:00.000Z'), userId: admin.id });
    const revoked = await t.prisma.calendarFeedToken.findUniqueOrThrow({ where: { id: created.body.id } });
    expect(revoked.revokedReason).toBe('NGHI_VIEC');
    await readIcs(created.body.maBiMat).expect(404);

    const mine = await api(t.app, mate).post('/lich/duong-dan', {}).expect(201);
    await api(t.app, me).get('/lich/duong-dan/tat-ca').expect(403);
    await api(t.app, me).post(`/lich/duong-dan/${mine.body.id}/thu-hoi`).expect(403);
    const list = await api(t.app, admin).get('/lich/duong-dan/tat-ca').expect(200);
    expect(list.body.some((row: { id: string }) => row.id === mine.body.id)).toBe(true);
    expect(JSON.stringify(list.body)).not.toContain(mine.body.maBiMat);
    await api(t.app, admin).post(`/lich/duong-dan/${mine.body.id}/thu-hoi`).expect(200);
    await readIcs(mine.body.maBiMat).expect(404);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'CalendarFeedToken', entityId: mine.body.id, action: 'THU_HOI', userId: admin.id } })).toBe(1);
  });
});
