// M30-8 (docs/63 mục 3.4, 4.6, 7 số 10): cuộc họp — mẫu 60 ngày, cảnh báo trùng, nhắc CUOC_HOP.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { ReminderNotificationService } from '../../app/server/src/reminders/notifier.js';
import { JOIN_WINDOW_MESSAGE } from '../../app/server/src/work/meeting-call.js';
import { DEFAULT_CUOC_HOP_CONFIG } from '../../app/server/src/work/meeting-config.js';
import { PROJECT_ACCESS_WARNING } from '../../app/server/src/work/meeting-conflicts.js';
import { meetingReminders } from '../../app/server/src/work/meeting-reminders.js';
import { addCalendarMonths, generateMeetingOccurrences, seriesOccurrenceDates, withinTwelveMonths } from '../../app/server/src/work/meeting-series.js';
import { addCalendarDays, vnDate, weekday } from '../../app/server/src/work/work-calendar.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const SECRET_TITLE = 'BI-MAT-HOP-HAN-CHE-9981';
const SECRET_PLACE = 'DIA-DIEM-BI-MAT-9981';
const SECRET_LEAVE = 'LOAI-NGHI-BI-MAT-9981';
const EXTERNAL_ROLES = ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU', 'NHA_CUNG_CAP'] as const; // M8-10: thêm nhà cung cấp.

function modelBlock(source: string, name: string): string {
  return source.match(new RegExp(`model ${name} \\{[\\s\\S]*?\\n\\}`))?.[0] ?? '';
}

function tableSlice(sql: string, name: string): string {
  const start = sql.indexOf(`CREATE TABLE "${name}"`);
  if (start < 0) return '';
  const next = sql.indexOf('CREATE TABLE "', start + 20);
  return sql.slice(start, next < 0 ? undefined : next);
}

describe('M30-8: ngày sinh mẫu họp và quyền lập cuộc họp', () => {
  it('mẫu tuần và mẫu tháng trong 60 ngày kể từ 2026-03-02, chạy đúng các mốc đã chốt', () => {
    const from = '2026-03-02';
    const through = addCalendarDays(from, 60);
    expect(weekday('2026-03-01')).toBe(7);
    expect(weekday(from)).toBe(1);
    expect(through).toBe('2026-05-01');
    const weekly = seriesOccurrenceDates(
      { rule: 'HANG_TUAN', weekday: 1, monthDay: null, monthOrdinal: null, startsOn: from, endsOn: '2027-03-02' },
      from,
      through,
    );
    expect(weekly).toEqual(['2026-03-02', '2026-03-09', '2026-03-16', '2026-03-23', '2026-03-30', '2026-04-06', '2026-04-13', '2026-04-20', '2026-04-27']);
    expect(seriesOccurrenceDates(
      { rule: 'HANG_THANG', weekday: null, monthDay: 15, monthOrdinal: null, startsOn: from, endsOn: '2027-03-02' },
      from,
      through,
    )).toEqual(['2026-03-15', '2026-04-15']);
    expect(seriesOccurrenceDates(
      { rule: 'HANG_THANG', weekday: 1, monthDay: null, monthOrdinal: 2, startsOn: from, endsOn: '2027-03-02' },
      from,
      through,
    )).toEqual(['2026-03-09', '2026-04-13']);
    expect(seriesOccurrenceDates(
      { rule: 'HANG_THANG', weekday: 1, monthDay: null, monthOrdinal: 5, startsOn: '2026-02-01', endsOn: '2026-02-28' },
      '2026-02-01',
      '2026-02-28',
    )).toEqual([]);
    expect(seriesOccurrenceDates(
      { rule: 'HANG_THANG', weekday: 1, monthDay: null, monthOrdinal: 5, startsOn: '2026-03-01', endsOn: '2026-03-31' },
      '2026-03-01',
      '2026-03-31',
    )).toEqual(['2026-03-30']);
    expect(seriesOccurrenceDates(
      { rule: 'HANG_TUAN', weekday: 1, monthDay: null, monthOrdinal: null, startsOn: '2026-03-04', endsOn: through },
      from,
      through,
    )[0]).toBe('2026-03-09');
    expect(withinTwelveMonths(from, addCalendarMonths(from, 12))).toBe(true);
    expect(withinTwelveMonths(from, '2027-03-03')).toBe(false);
  });

  it('mọi vai trò nội bộ lập được cuộc họp; xem toàn công ty và cấu hình lịch chỉ đúng vai trò', () => {
    const roles = Object.keys(ROLE_PERMISSIONS) as (keyof typeof ROLE_PERMISSIONS)[];
    for (const role of roles) {
      if ((EXTERNAL_ROLES as readonly string[]).includes(role)) expect(ROLE_PERMISSIONS[role]).not.toContain('CUOC_HOP_LAP');
      else expect(ROLE_PERMISSIONS[role]).toContain('CUOC_HOP_LAP');
    }
    expect(roles.filter((role) => ROLE_PERMISSIONS[role].includes('CUOC_HOP_XEM_TOAN_CONG_TY')).sort()).toEqual(['BAN_GIAM_DOC', 'PHO_GIAM_DOC_THUONG_TRUC', 'QUAN_TRI']); // M32-3: PGĐ thường trực có quyền xem toàn công ty của BGĐ
    expect(roles.filter((role) => ROLE_PERMISSIONS[role].includes('LICH_CAU_HINH'))).toEqual(['QUAN_TRI']);
    expect(ROLE_PERMISSIONS.QUAN_TRI).toEqual(expect.arrayContaining(['CUOC_HOP_LAP', 'CUOC_HOP_XEM_TOAN_CONG_TY', 'LICH_CAU_HINH']));
  });

  it('người dự không có cột thư điện tử hay điện thoại', () => {
    const schema = readFileSync(new URL('../../app/server/prisma/schema.prisma', import.meta.url), 'utf8');
    const sql = readFileSync(new URL('../../app/server/prisma/migrations/20261202120000_viec_m30_8_cuoc_hop/migration.sql', import.meta.url), 'utf8');
    const blocks = [
      modelBlock(schema, 'MeetingAttendee'),
      modelBlock(schema, 'MeetingSeriesAttendee'),
      tableSlice(sql, 'MeetingAttendee'),
      tableSlice(sql, 'MeetingSeriesAttendee'),
    ];
    for (const block of blocks) {
      expect(block.length).toBeGreaterThan(40);
      expect(block).not.toMatch(/email|phone|dienThoai|soDienThoai/i);
    }
  });
});

describe.skipIf(!hasDatabase)('M30-8: API cuộc họp (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let admin: TestUser;
  let engineer: TestUser;
  let hr: TestUser;
  let accountant: TestUser;
  let outsider: TestUser;
  let guest: TestUser;

  function hop(over: Record<string, unknown> = {}) {
    const start = new Date(Date.now() + 3 * 60 * 60 * 1000);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    return {
      tieuDe: `Họp ${uniq('hop')}`,
      loai: 'GIAO_BAN_TUAN',
      chuTriId: admin.id,
      batDau: start.toISOString(),
      ketThuc: end.toISOString(),
      ...over,
    };
  }

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cuộc họp giả lập');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    outsider = await createUser(t.prisma, []);
    guest = await createUser(t.prisma, [{ role: 'THAU_PHU', projectId }]);
    await t.prisma.user.update({ where: { id: hr.id }, data: { fullName: 'Nhân sự chưa vào dự án' } });
    await t.prisma.user.update({ where: { id: guest.id }, data: { external: true } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('không có quyền hoặc tài khoản ngoài thì không lập được; cấu hình chỉ quản trị sửa', async () => {
    await api(t.app, outsider).post('/cuoc-hop', {}).expect(403);
    await api(t.app, guest).post('/cuoc-hop', {}).expect(403);
    await t.prisma.appSetting.deleteMany({ where: { key: 'cuocHop' } });
    const fresh = await api(t.app, admin).get('/cuoc-hop/cau-hinh').expect(200);
    expect(fresh.body.loai).toHaveLength(6);
    expect(fresh.body.luuVaoKho).toBe(true);
    expect(fresh.body.loai).toEqual(DEFAULT_CUOC_HOP_CONFIG.loai);
    expect(fresh.body.loai.map((item: { ten: string }) => item.ten)).toContain('Họp với chủ đầu tư – tư vấn giám sát');
    await api(t.app, accountant).put('/cuoc-hop/cau-hinh', { ...fresh.body, luuVaoKho: false }).expect(403);
    const saved = await api(t.app, admin).put('/cuoc-hop/cau-hinh', { ...fresh.body, luuVaoKho: false }).expect(200);
    expect(saved.body.luuVaoKho).toBe(false);
    expect((await api(t.app, admin).get('/cuoc-hop/cau-hinh').expect(200)).body.luuVaoKho).toBe(false);
    await t.prisma.appSetting.deleteMany({ where: { key: 'cuocHop' } });
  });

  it('người chưa có quyền xem dự án vẫn được mời, kèm đúng câu cảnh báo', async () => {
    const res = await api(t.app, admin).post('/cuoc-hop', hop({
      duAnId: projectId,
      nguoiDu: [{ nguoiDungId: engineer.id }, { nguoiDungId: hr.id }],
    })).expect(201);
    expect(res.body.id).toEqual(expect.any(String));
    expect(res.body.trangThai).toBe('DU_KIEN');
    expect(res.body.canhBaoDuAn).toEqual([
      { nguoiDungId: hr.id, hoTen: 'Nhân sự chưa vào dự án', noiDung: PROJECT_ACCESS_WARNING },
    ]);
  });

  it('người ngoài chỉ lưu họ tên và đơn vị', async () => {
    const email = `thu-${uniq('ngoai')}@example.test`;
    const phone = '09090009981';
    const res = await api(t.app, admin).post('/cuoc-hop', hop({
      nguoiDu: [{ hoTen: 'Nguyễn Văn Ngoài', donVi: 'Tư vấn ngoài', email, dienThoai: phone }],
    })).expect(201);
    const person = res.body.nguoiDu.find((row: { hoTen: string }) => row.hoTen === 'Nguyễn Văn Ngoài');
    expect(person).toMatchObject({ nguoiDungId: null, hoTen: 'Nguyễn Văn Ngoài', donVi: 'Tư vấn ngoài' });
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain(email);
    expect(raw).not.toContain(phone);
  });

  it('trùng giờ và trùng ngày nghỉ chỉ báo Bận hoặc Nghỉ, không lộ cuộc họp hạn chế hay loại nghỉ', async () => {
    const start = new Date(Date.now() + 4 * 60 * 60 * 1000);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    const busy = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    const resting = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    const hidden = await api(t.app, admin).post('/cuoc-hop', hop({
      tieuDe: SECRET_TITLE,
      diaDiem: SECRET_PLACE,
      doRiengTu: 'HAN_CHE',
      duAnId: projectId,
      batDau: start.toISOString(),
      ketThuc: end.toISOString(),
      nguoiDu: [{ nguoiDungId: busy.id }],
    })).expect(201);
    const unit = await t.prisma.orgUnit.create({
      data: { code: uniq('DV'), name: 'Phòng họp giả lập', type: 'PHONG', validFrom: new Date('2020-01-01T00:00:00.000Z') },
    });
    const employee = await t.prisma.employee.create({
      data: { code: uniq('NV'), fullName: 'Người nghỉ giả lập', orgUnitId: unit.id, userId: resting.id },
    });
    const day = vnDate(start);
    await t.prisma.leaveRequest.create({
      data: {
        employeeId: employee.id,
        symbol: SECRET_LEAVE,
        fromDate: new Date(`${day}T00:00:00.000Z`),
        toDate: new Date(`${day}T00:00:00.000Z`),
        status: 'DA_DUYET',
      },
    });
    const warned = await api(t.app, admin).post('/cuoc-hop/canh-bao', {
      batDau: start.toISOString(),
      ketThuc: end.toISOString(),
      duAnId: projectId,
      nguoiDu: [{ nguoiDungId: busy.id }, { nguoiDungId: resting.id }],
    }).expect(201);
    expect(warned.body.canhBao).toEqual(expect.arrayContaining([
      expect.objectContaining({ nguoiDungId: busy.id, noiDung: 'Bận' }),
      expect.objectContaining({ nguoiDungId: resting.id, noiDung: 'Nghỉ' }),
    ]));
    expect(warned.body.canhBao.every((row: { noiDung: string }) => row.noiDung === 'Bận' || row.noiDung === 'Nghỉ')).toBe(true);
    const raw = JSON.stringify(warned.body);
    expect(raw).not.toContain(SECRET_TITLE);
    expect(raw).not.toContain(SECRET_PLACE);
    expect(raw).not.toContain(SECRET_LEAVE);
    const peek = await api(t.app, engineer).get(`/cuoc-hop/${hidden.body.id}`).expect(200);
    expect(peek.body).toEqual({
      id: hidden.body.id,
      tieuDe: 'Bận',
      batDau: expect.any(String),
      ketThuc: expect.any(String),
      biMat: true,
    });
    const peekRaw = JSON.stringify(peek.body);
    expect(peekRaw).not.toContain(SECRET_TITLE);
    expect(peekRaw).not.toContain(SECRET_PLACE);
    const listed = await api(t.app, engineer).get(`/cuoc-hop?duAnId=${projectId}`).expect(200);
    expect(JSON.stringify(listed.body)).not.toContain(SECRET_TITLE);
    expect(listed.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: hidden.body.id, tieuDe: 'Bận', biMat: true })]));
    const plain = await api(t.app, admin).post('/cuoc-hop', hop()).expect(201);
    expect(plain.body.biMat).toBe(false);
    await api(t.app, engineer).get(`/cuoc-hop/${plain.body.id}`).expect(404);
    await api(t.app, admin).get('/cuoc-hop/00000000-0000-4000-8000-000000000099').expect(404);
    await api(t.app, engineer).post(`/cuoc-hop/${hidden.body.id}/vao-hop`).expect(404);
  });

  it('vào họp trực tuyến trả liên kết ngoài; ngoài khung giờ thì từ chối', async () => {
    const soon = new Date(Date.now() + 5 * 60 * 1000);
    const soonEnd = new Date(soon.getTime() + 60 * 60 * 1000);
    const open = await api(t.app, admin).post('/cuoc-hop', hop({
      trucTuyen: true,
      duongDanNgoai: 'https://hop.example/phong-gia-lap',
      batDau: soon.toISOString(),
      ketThuc: soonEnd.toISOString(),
    })).expect(201);
    const joined = await api(t.app, admin).post(`/cuoc-hop/${open.body.id}/vao-hop`).expect(201);
    expect(joined.body).toMatchObject({
      kieu: 'LIEN_KET_NGOAI',
      duongDan: 'https://hop.example/phong-gia-lap',
      goiM29: false,
    });
    expect(joined.body.nhac).toContain('không kiểm soát');
    const later = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const laterEnd = new Date(later.getTime() + 60 * 60 * 1000);
    const closed = await api(t.app, admin).post('/cuoc-hop', hop({
      trucTuyen: true,
      duongDanNgoai: 'https://hop.example/chua-toi',
      batDau: later.toISOString(),
      ketThuc: laterEnd.toISOString(),
    })).expect(201);
    const denied = await api(t.app, admin).post(`/cuoc-hop/${closed.body.id}/vao-hop`).expect(400);
    expect(denied.body.message).toBe(JOIN_WINDOW_MESSAGE);
  });

  it('nhắc CUOC_HOP không gửi trùng và không gửi cho người không tham dự', async () => {
    await t.prisma.appSetting.deleteMany({ where: { key: 'cuocHop' } });
    const going = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    const declining = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    const start = new Date(Date.now() + 10 * 60 * 1000);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    const created = await api(t.app, admin).post('/cuoc-hop', hop({
      batDau: start.toISOString(),
      ketThuc: end.toISOString(),
      nguoiDu: [{ nguoiDungId: going.id }, { nguoiDungId: declining.id }],
    })).expect(201);
    await api(t.app, declining).post(`/cuoc-hop/${created.body.id}/phan-hoi`, { phanHoi: 'KHONG_THAM_DU' }).expect(201);
    const goingCtx = await loadUserContext(t.prisma, going.id);
    const decliningCtx = await loadUserContext(t.prisma, declining.id);
    expect(goingCtx && decliningCtx).toBeTruthy();
    const declinedItems = await meetingReminders(t.prisma, decliningCtx!, new Date());
    expect(declinedItems.filter((item) => item.id === created.body.id)).toEqual([]);
    const service = t.app.get(ReminderNotificationService);
    expect(await service.dispatchFor(goingCtx!, new Date())).toBe(1);
    expect(await service.dispatchFor(goingCtx!, new Date())).toBe(0);
    const goingKeys = await t.prisma.reminderNotification.findMany({
      where: { userId: going.id, key: { contains: 'MOC-15' } },
    });
    expect(goingKeys.filter((row) => row.key.includes(created.body.id))).toHaveLength(1);
    const declinedKeys = await t.prisma.reminderNotification.findMany({
      where: { userId: declining.id, key: { contains: 'MOC-15' } },
    });
    expect(declinedKeys.filter((row) => row.key.includes(created.body.id))).toHaveLength(0);
  });

  it('mẫu sinh đúng buổi trong 60 ngày, chạy lại không trùng, sửa một buổi không đụng buổi khác', async () => {
    const today = vnDate(new Date());
    const title = `Họp tuần ${uniq('tuan')}`;
    const endsOn = addCalendarMonths(today, 6);
    const spec = {
      rule: 'HANG_TUAN' as const,
      weekday: weekday(today),
      monthDay: null,
      monthOrdinal: null,
      startsOn: today,
      endsOn,
    };
    const created = await api(t.app, admin).post('/cuoc-hop', {
      tieuDe: title,
      loai: 'GIAO_BAN_TUAN',
      chuTriId: admin.id,
      batDau: `${today}T09:00:00+07:00`,
      ketThuc: `${today}T10:00:00+07:00`,
      lap: { quyLuat: 'HANG_TUAN', thu: weekday(today), tuNgay: today, denNgay: endsOn },
    }).expect(201);
    const expected = seriesOccurrenceDates(spec, today, addCalendarDays(today, 60));
    expect(expected.length).toBeGreaterThan(1);
    expect(expected.every((day) => day >= today && day <= addCalendarDays(today, 60))).toBe(true);
    const sessions = (created.body.cacBuoi as { id: string; ngayBuoi: string; tieuDe: string }[])
      .slice()
      .sort((a, b) => a.ngayBuoi.localeCompare(b.ngayBuoi));
    expect(sessions.map((row) => row.ngayBuoi)).toEqual(expected);
    const seriesId = created.body.mau.id as string;
    const before = await t.prisma.meeting.count({ where: { seriesId } });
    await generateMeetingOccurrences(t.prisma, new Date());
    expect(await t.prisma.meeting.count({ where: { seriesId } })).toBe(before);
    const second = sessions[1];
    const edited = await api(t.app, admin).put(`/cuoc-hop/${second.id}`, { tieuDe: 'Sửa riêng buổi này' }).expect(200);
    expect(edited.body).toMatchObject({ tieuDe: 'Sửa riêng buổi này', suaRieng: true });
    const untouched = await t.prisma.meeting.findMany({ where: { seriesId, id: { not: second.id } } });
    expect(untouched.every((row) => row.title === title && row.detached === false)).toBe(true);
    const yesterday = addCalendarDays(today, -1);
    await t.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cuoc-hop-m30'))`;
      const max = await tx.meeting.aggregate({ _max: { seq: true } });
      const seq = (max._max.seq ?? 0) + 1;
      await tx.meeting.create({
        data: {
          seq,
          number: `HOP-${String(seq).padStart(4, '0')}`,
          title,
          kind: 'GIAO_BAN_TUAN',
          chairId: admin.id,
          startsAt: new Date(`${yesterday}T09:00:00+07:00`),
          endsAt: new Date(`${yesterday}T10:00:00+07:00`),
          createdById: admin.id,
          seriesId,
          occurrenceOn: new Date(`${yesterday}T00:00:00.000Z`),
          status: 'DU_KIEN',
          detached: false,
        },
      });
    });
    await api(t.app, admin).put(`/cuoc-hop/mau/${seriesId}`, { tieuDe: 'Tên mẫu mới' }).expect(200);
    const rows = await t.prisma.meeting.findMany({ where: { seriesId } });
    const detached = rows.find((row) => row.id === second.id);
    expect(detached).toMatchObject({ title: 'Sửa riêng buổi này', detached: true });
    const past = rows.find((row) => row.occurrenceOn?.toISOString().slice(0, 10) === yesterday);
    expect(past).toMatchObject({ title, detached: false });
    const open = rows.filter((row) => row.id !== second.id && row.id !== past?.id);
    expect(open.length).toBeGreaterThan(0);
    expect(open.every((row) => row.title === 'Tên mẫu mới' && row.detached === false && row.status === 'DU_KIEN')).toBe(true);
  });
});
