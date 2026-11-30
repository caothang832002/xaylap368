// M26-1 (docs/58 mục C.6 số 1, 2): trang Hôm nay — gộp nguồn việc, nguồn lỗi không làm mất mục khác,
// người một dự án không thấy dự án khác, nút làm nhanh theo quyền ở dự án đang chọn, trang đầu theo người.
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { UserContext } from '../../app/server/src/access/user-context.js';
import { today } from '../../app/server/src/contracts/versioning.js';
import { issueToken } from '../../app/server/src/auth/token.js';
import { HOME_PREF_CODE, RECENT_PREF_CODE, rememberProject, resolveHomePage, visibleRecent } from '../../app/server/src/today/home-page.js';
import { QUICK_ACTION_SETTING_KEY, defaultQuickConfig, quickActionConfigFrom, quickActionsFor } from '../../app/server/src/today/quick-actions.js';
import { registerTaskSource, unregisterTaskSource } from '../../app/server/src/today/task-sources.js';
import { compareTasks, currentWeek, urgencyOf } from '../../app/server/src/today/task-item.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const user = (roles: UserContext['roles'], grants: UserContext['grants'] = []): UserContext => ({ userId: 'u', username: 'u', fullName: 'Người giả lập', roles, grants });
const item = (title: string, due: string | null, urgent: boolean) => ({ title, due: due ? day(due) : null, urgent, entityId: title });

describe('M26-1 C.6: hàm thuần trang Hôm nay', () => {
  it('C.6 số 1: sắp quá hạn, đến hạn hôm nay, khẩn, rồi phần còn lại', () => {
    const homNay = day('2026-11-29');
    expect(urgencyOf(day('2026-11-28'), true, homNay)).toBe('QUA_HAN');
    expect(urgencyOf(homNay, true, homNay)).toBe('DEN_HAN');
    expect(urgencyOf(null, true, homNay)).toBe('KHAN');
    expect(urgencyOf(day('2026-12-01'), false, homNay)).toBe('BINH_THUONG');
    const sorted = [item('Bình thường', '2026-12-01', false), item('Khẩn', null, true), item('Đến hạn', '2026-11-29', true), item('Quá hạn muộn', '2026-11-28', false), item('Quá hạn sớm', '2026-11-20', true)].sort((a, b) => compareTasks(a, b, homNay));
    expect(sorted.map((row) => row.title)).toEqual(['Quá hạn sớm', 'Quá hạn muộn', 'Đến hạn', 'Khẩn', 'Bình thường']);
  });

  it('C.6 số 1: tuần tính từ thứ Hai đến Chủ nhật', () => {
    const sunday = currentWeek(day('2026-11-29'));
    expect(sunday.from.toISOString().slice(0, 10)).toBe('2026-11-23');
    expect(sunday.to.toISOString().slice(0, 10)).toBe('2026-11-29');
    const monday = currentWeek(day('2026-11-23'));
    expect(monday.from.toISOString().slice(0, 10)).toBe('2026-11-23');
    expect(monday.to.toISOString().slice(0, 10)).toBe('2026-11-29');
  });

  it('C.6 số 1: nút làm nhanh chỉ khi có quyền ở dự án đang chọn; phân hệ chưa có thì bỏ', () => {
    const config = defaultQuickConfig();
    const chief = user([{ role: 'CHI_HUY_TRUONG', projectId: 'a' }]);
    expect(quickActionsFor(config, chief, 'a').map((button) => button.ma)).toEqual(['DE_XUAT_VAT_TU', 'MO_TON_TAI']);
    const keeper = user([{ role: 'THU_KHO', projectId: 'a' }]);
    expect(quickActionsFor(config, keeper, 'a').map((button) => button.ma)).toEqual(['PHIEU_NHAP', 'PHIEU_XUAT']);
    expect(quickActionsFor(config, user([{ role: 'THU_KHO', projectId: 'khac' }]), 'a')).toEqual([]);
    expect(quickActionsFor(config, user([{ role: 'PHONG_VAT_TU', projectId: 'a' }]), 'a').map((button) => button.ma)).toEqual(['DON_MUA']);
    expect(quickActionsFor(config, user([{ role: 'GIAM_DOC_DU_AN', projectId: 'a' }]), 'a')).toEqual([]);
    expect(quickActionsFor(config, user([{ role: 'CHI_HUY_TRUONG', projectId: null }]), 'a').map((button) => button.ma)).toEqual(['DE_XUAT_VAT_TU', 'MO_TON_TAI']);
    const engineer = user([{ role: 'KY_THUAT_HIEN_TRUONG', projectId: 'a' }]);
    expect(quickActionsFor(config, engineer, 'a').map((button) => button.ma)).toEqual(['LAP_NHAT_KY', 'MO_TON_TAI']);
  });

  it('C.6 số 1: cấu hình hỏng về mặc định; vai trò và hành động lạ bị bỏ', () => {
    expect(quickActionConfigFrom(undefined).macDinh).toBe(true);
    expect(quickActionConfigFrom(undefined).config).toEqual(defaultQuickConfig());
    expect(quickActionConfigFrom({ theoVaiTro: 'sai' }).macDinh).toBe(true);
    expect(quickActionConfigFrom({ theoVaiTro: [{ vaiTro: 'KHONG_CO', hanhDong: ['MO_TON_TAI'] }] }).macDinh).toBe(true);
    const custom = quickActionConfigFrom({ theoVaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', hanhDong: ['MO_TON_TAI', 'KHONG_CO'] }] });
    expect(custom.macDinh).toBe(false);
    expect(custom.config.theoVaiTro).toEqual([{ vaiTro: 'CHI_HUY_TRUONG', hanhDong: ['MO_TON_TAI'] }]);
    expect(quickActionsFor(custom.config, user([{ role: 'CHI_HUY_TRUONG', projectId: 'a' }]), 'a').map((button) => button.ma)).toEqual(['MO_TON_TAI']);
  });

  it('C.6 số 2: trang đầu mặc định, trang đã lưu, và tài khoản ngoài', () => {
    expect(resolveHomePage(false, null)).toMatchObject({ trang: 'HOM_NAY', macDinh: true, doiDuoc: true });
    expect(resolveHomePage(false, { trang: 'TONG_QUAN' })).toMatchObject({ trang: 'TONG_QUAN', macDinh: false, doiDuoc: true });
    expect(resolveHomePage(false, { trang: 'SAI' })).toMatchObject({ trang: 'HOM_NAY', macDinh: true });
    expect(resolveHomePage(false, { cot: ['a'] })).toMatchObject({ trang: 'HOM_NAY', macDinh: true });
    expect(resolveHomePage(true, { trang: 'HOM_NAY' })).toEqual({ trang: 'DU_AN_RUT_GON', macDinh: true, doiDuoc: false, luaChon: [] });
  });

  it('C.6 số 1: dự án gần đây đưa lên đầu, bỏ trùng, giữ 5, bỏ dự án không còn thấy', () => {
    let ids: string[] = [];
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) ids = rememberProject(ids, id, () => true);
    expect(ids).toEqual(['f', 'e', 'd', 'c', 'b']);
    expect(rememberProject(['b', 'a'], 'a', () => true)).toEqual(['a', 'b']);
    expect(visibleRecent(['b', 'a', 'c'], (id) => id !== 'b')).toEqual(['a', 'c']);
  });
});

interface TaskView {
  maNguon: string;
  loai: string;
  duAnId: string | null;
  han: string | null;
  mucGap: string;
  duongDan: string;
  nhom: string;
  doiTuongId: string;
}

interface TodayBody {
  kpi: { quaHan: number; denHanHomNay: number; choToiXuLy: number; nhacHanChuaDoc: number };
  muc: TaskView[];
  loiNguon: { ma: string; ten: string; ghiChu: string }[];
  keHoachTuan: { coPhanHe: boolean; ghiChu: string | null };
  banTinSang: { coPhanHe: boolean; ghiChu: string | null };
  lamNhanh: { ma: string }[];
  duAnDangChon: string | null;
  ghiChuLamNhanh: string | null;
  nhacHan: { chuaDoc: number; muc: { noiDung: string; duAnId: string | null }[] };
}

describe.skipIf(!hasDatabase)('M26-1 C.6: trang Hôm nay (PostgreSQL)', () => {
  let t: TestApp;
  let projectA: string;
  let projectB: string;
  let projectC: string;
  let projectD: string;
  let chief: TestUser;
  let storekeeper: TestUser;
  let director: TestUser;
  let admin: TestUser;
  let member: TestUser;
  let outsider: TestUser;
  let savedConfig: { value: object } | null = null;
  let diaryA = '';
  let diaryD = '';
  let issueId = '';
  let rfiId = '';
  let timesheetId = '';
  let requisitionA = '';
  let requisitionB = '';
  let appendixId = '';
  let ownAppendixId = '';
  let contractId = '';
  const hidden = { ownDiary: '', ownIssue: '', openIssue: '', diaryB: '' };

  beforeAll(async () => {
    t = await createTestApp();
    const existing = await t.prisma.appSetting.findUnique({ where: { key: QUICK_ACTION_SETTING_KEY } });
    savedConfig = existing ? { value: existing.value as object } : null;
    if (existing) await t.prisma.appSetting.delete({ where: { key: QUICK_ACTION_SETTING_KEY } });

    projectA = await createProject(t.prisma, 'Dự án Hôm nay A');
    projectB = await createProject(t.prisma, 'Dự án Hôm nay B');
    projectC = await createProject(t.prisma, 'Dự án Hôm nay C');
    projectD = await createProject(t.prisma, 'Dự án Hôm nay D');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }, { role: 'CHI_HUY_TRUONG', projectId: projectD }]);
    const engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    storekeeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId: projectA }], [{ projectId: projectC, permission: 'DU_AN_XEM' }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: projectA }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    member = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    const external = await t.prisma.user.create({
      data: {
        username: uniq('ngoai'),
        fullName: 'Tài khoản ngoài giả lập',
        passwordHash: 'khong-dang-nhap-bang-mat-khau',
        external: true,
        roles: { create: [{ role: 'TU_VAN_GIAM_SAT', projectId: projectA }] },
      },
    });
    outsider = { id: external.id, token: issueToken(external.id) };

    const homNay = today();
    const yesterday = new Date(homNay.getTime() - 86_400_000);
    const seq = () => Math.floor(Math.random() * 1_000_000_000);
    const diary = (projectId: string, authorId: string) => t.prisma.siteDiary.create({
      data: { projectId, date: homNay, shift: 'CA_NGAY', authorId, status: 'CHO_XAC_NHAN', syncKey: uniq('nk'), round: 1 },
    });
    diaryA = (await diary(projectA, engineer.id)).id;
    hidden.diaryB = (await diary(projectB, engineer.id)).id;
    hidden.ownDiary = (await diary(projectA, chief.id)).id;
    diaryD = (await diary(projectD, engineer.id)).id;

    const issue = (projectId: string, createdById: string, status: 'DA_SUA' | 'MO', title: string) => t.prisma.siteIssue.create({
      data: {
        projectId, seq: seq(), number: uniq('TT'), kind: 'CHAT_LUONG', severity: 'NGHIEM_TRONG', title, location: 'Mố M1',
        responsibleName: 'Tổ giả lập', dueDate: yesterday, status, createdById,
      },
    });
    issueId = (await issue(projectA, engineer.id, 'DA_SUA', 'Tồn tại đã sửa chờ đóng')).id;
    hidden.ownIssue = (await issue(projectA, chief.id, 'DA_SUA', 'Tồn tại do chỉ huy mở')).id;
    hidden.openIssue = (await issue(projectA, engineer.id, 'MO', 'Tồn tại còn mở')).id;

    rfiId = (await t.prisma.rfi.create({
      data: { projectId: projectA, seq: seq(), number: uniq('RFI'), subject: 'Hỏi đáp giả lập chờ trả lời', assigneeName: 'Tư vấn giả lập', dueDate: homNay, status: 'CHO_TRA_LOI', createdById: engineer.id },
    })).id;
    const requisition = (projectId: string) => t.prisma.materialRequisition.create({
      data: { projectId, seq: seq(), number: uniq('DX'), status: 'CHO_DUYET', date: homNay, createdById: engineer.id },
    });
    requisitionA = (await requisition(projectA)).id;
    requisitionB = (await requisition(projectB)).id;

    const partyA = await t.prisma.partner.create({ data: { code: uniq('CDT'), name: 'Chủ đầu tư giả lập', roles: ['CHU_DAU_TU'] } });
    const partyB = await t.prisma.partner.create({ data: { code: uniq('NT'), name: 'Nhà thầu giả lập', roles: ['THAU_PHU'], isInternal: true } });
    contractId = (await t.prisma.contract.create({
      data: { projectId: projectA, direction: 'NHAN_THAU', number: uniq('HD'), signedDate: homNay, partyAId: partyA.id, partyBId: partyB.id, value: 0n },
    })).id;
    appendixId = (await t.prisma.contractVersion.create({
      data: { projectId: projectA, contractId, seq: 1, kind: 'PHU_LUC', status: 'CHO_KY', value: 0n, number: uniq('PL'), createdById: engineer.id },
    })).id;
    ownAppendixId = (await t.prisma.contractVersion.create({
      data: { projectId: projectA, contractId, seq: 2, kind: 'PHU_LUC', status: 'CHO_KY', value: 0n, createdById: director.id },
    })).id;

    const crew = await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ giả lập', kind: 'CUA_368', costMode: 'THEO_CONG' } });
    timesheetId = (await t.prisma.timesheet.create({
      data: { projectId: projectA, date: homNay, shift: 'CA_NGAY', crewId: crew.id, authorId: engineer.id, syncKey: uniq('the'), status: 'CHO_DUYET' },
    })).id;

    await t.prisma.reminderNotification.create({
      data: { userId: chief.id, projectId: projectA, key: uniq('nhac'), kind: 'TON_TAI', entityId: issueId, message: 'Nhắc hạn giả lập của dự án A', dueDate: homNay, level: 'MOC', channels: ['UNG_DUNG'] },
    });
    await t.prisma.reminderNotification.create({
      data: { userId: chief.id, projectId: projectB, key: uniq('nhac'), kind: 'TON_TAI', entityId: issueId, message: 'Nhắc hạn giả lập của dự án B', dueDate: homNay, level: 'MOC', channels: ['UNG_DUNG'] },
    });
    await t.prisma.reminderNotification.create({
      data: { userId: chief.id, projectId: projectA, key: uniq('nhac'), kind: 'TON_TAI', entityId: issueId, message: 'Nhắc hạn đã đọc', dueDate: homNay, level: 'MOC', channels: ['UNG_DUNG'], readAt: new Date() },
    });
  });

  afterAll(async () => {
    if (t) {
      if (savedConfig) {
        await t.prisma.appSetting.upsert({ where: { key: QUICK_ACTION_SETTING_KEY }, create: { key: QUICK_ACTION_SETTING_KEY, value: savedConfig.value }, update: { value: savedConfig.value } });
      } else {
        await t.prisma.appSetting.deleteMany({ where: { key: QUICK_ACTION_SETTING_KEY } });
      }
      await t.close();
    }
  });

  it('C.6 số 1: Hôm nay gộp đúng từ các nguồn đã đăng ký; nguồn lỗi thì các nguồn khác vẫn hiện kèm ghi chú; người theo dự án không thấy mục của dự án khác', async () => {
    registerTaskSource({ code: 'nguon-loi', label: 'Nguồn giả lập lỗi', pendingFor: async () => { throw new Error('LOI_NOI_BO_KHONG_LO'); } });
    try {
      const selected = await api(t.app, chief).get(`/hom-nay?duAnId=${projectA}`);
      expect(selected.status, JSON.stringify(selected.body)).toBe(200);
      const body = selected.body as TodayBody;
      const ids = new Set(body.muc.map((row) => row.doiTuongId));
      expect(ids.has(diaryA)).toBe(true);
      expect(ids.has(diaryD)).toBe(true);
      expect(ids.has(issueId)).toBe(true);
      expect(ids.has(rfiId)).toBe(true);
      expect(ids.has(timesheetId)).toBe(true);
      expect(ids.has(hidden.diaryB)).toBe(false);
      expect(ids.has(hidden.ownDiary)).toBe(false);
      expect(ids.has(hidden.ownIssue)).toBe(false);
      expect(ids.has(hidden.openIssue)).toBe(false);
      expect(ids.has(requisitionA)).toBe(false);
      expect(ids.has(appendixId)).toBe(false);
      expect(body.muc.every((row) => row.duAnId === projectA || row.duAnId === projectD)).toBe(true);
      expect(body.muc.find((row) => row.doiTuongId === issueId)).toMatchObject({ mucGap: 'QUA_HAN', nhom: 'TOI_DUYET', duongDan: `du-an/${projectA}/hien-truong/ton-tai/${issueId}` });
      expect(body.muc.find((row) => row.doiTuongId === rfiId)).toMatchObject({ mucGap: 'DEN_HAN', duongDan: `du-an/${projectA}/hien-truong/hoi-dap/${rfiId}` });
      expect(body.muc.find((row) => row.doiTuongId === diaryA)?.duongDan).toBe(`nhat-ky/${diaryA}`);
      expect(body.muc.find((row) => row.doiTuongId === timesheetId)?.han).toBeNull();
      const gaps = body.muc.map((row) => row.mucGap);
      expect(gaps[0]).toBe('QUA_HAN');
      expect(gaps.indexOf('DEN_HAN')).toBeLessThan(gaps.indexOf('BINH_THUONG'));
      expect(body.kpi).toEqual({ quaHan: 1, denHanHomNay: 1, choToiXuLy: body.muc.length, nhacHanChuaDoc: 1 });
      expect(body.muc).toHaveLength(5);
      expect(body.loiNguon).toContainEqual({ ma: 'nguon-loi', ten: 'Nguồn giả lập lỗi', ghiChu: 'Không tải được mục của Nguồn giả lập lỗi.' });
      expect(JSON.stringify(body)).not.toContain('LOI_NOI_BO_KHONG_LO');
      // M12-13 đã nối loader kế hoạch tuần vào trang Hôm nay.
      expect(body.keHoachTuan.coPhanHe).toBe(true);
      expect(body.keHoachTuan.ghiChu).toBeNull();
      expect(body.banTinSang.coPhanHe).toBe(false);
      expect(body.nhacHan.chuaDoc).toBe(1);
      expect(body.nhacHan.muc.map((row) => row.noiDung)).toEqual(['Nhắc hạn giả lập của dự án A']);
      expect(body.lamNhanh.map((button) => button.ma)).toEqual(['DE_XUAT_VAT_TU', 'MO_TON_TAI']);
      expect(body.duAnDangChon).toBe(projectA);
      expect(body.ghiChuLamNhanh).toBeNull();

      const open = await api(t.app, chief).get('/hom-nay');
      expect(open.status, JSON.stringify(open.body)).toBe(200);
      const plain = open.body as TodayBody;
      expect(plain.muc).toHaveLength(5);
      expect(plain.lamNhanh).toEqual([]);
      expect(plain.ghiChuLamNhanh).toBe('Chọn dự án để hiện nút làm nhanh.');

      const other = await api(t.app, director).get('/hom-nay');
      expect(other.status, JSON.stringify(other.body)).toBe(200);
      const directorIds = new Set((other.body as TodayBody).muc.map((row) => row.doiTuongId));
      expect(directorIds.has(requisitionA)).toBe(true);
      expect(directorIds.has(requisitionB)).toBe(false);
      expect(directorIds.has(appendixId)).toBe(true);
      expect(directorIds.has(ownAppendixId)).toBe(false);
      expect(directorIds.has(diaryA)).toBe(false);
      expect(directorIds.has(diaryD)).toBe(false);
      const appendix = (other.body as TodayBody).muc.find((row) => row.doiTuongId === appendixId);
      expect(appendix?.duongDan).toBe(`hop-dong/${contractId}`);
      const proposal = (other.body as TodayBody).muc.find((row) => row.doiTuongId === requisitionA);
      expect(proposal?.duongDan).toBe(`du-an/${projectA}/kho/de-xuat/${requisitionA}`);
    } finally {
      unregisterTaskSource('nguon-loi');
    }
  });

  it('C.6 số 1: nút làm nhanh chỉ hiện khi có quyền ở dự án đang chọn', async () => {
    const keeper = await api(t.app, storekeeper).get(`/hom-nay?duAnId=${projectA}`);
    expect(keeper.status, JSON.stringify(keeper.body)).toBe(200);
    expect((keeper.body as TodayBody).lamNhanh.map((button) => button.ma)).toEqual(['PHIEU_NHAP', 'PHIEU_XUAT']);

    const elsewhere = await api(t.app, storekeeper).get(`/hom-nay?duAnId=${projectC}`);
    expect(elsewhere.status, JSON.stringify(elsewhere.body)).toBe(200);
    expect((elsewhere.body as TodayBody).lamNhanh).toEqual([]);

    const denied = await api(t.app, chief).get(`/hom-nay?duAnId=${projectB}`);
    expect(denied.status, JSON.stringify(denied.body)).toBe(404);

    const boss = await api(t.app, director).get(`/hom-nay?duAnId=${projectA}`);
    expect(boss.status, JSON.stringify(boss.body)).toBe(200);
    expect((boss.body as TodayBody).lamNhanh).toEqual([]);
  });

  it('C.6 số 1: cấu hình trangHomNay.lamNhanh lọc nút theo vai trò và quyền', async () => {
    const before = await t.prisma.appSetting.findUnique({ where: { key: QUICK_ACTION_SETTING_KEY } });
    try {
      const saved = await api(t.app, admin).put('/cau-hinh/trang-hom-nay', { theoVaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', hanhDong: ['MO_TON_TAI'] }] });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      const page = await api(t.app, chief).get(`/hom-nay?duAnId=${projectA}`);
      expect(page.status, JSON.stringify(page.body)).toBe(200);
      expect((page.body as TodayBody).lamNhanh.map((button) => button.ma)).toEqual(['MO_TON_TAI']);
      const refused = await api(t.app, chief).put('/cau-hinh/trang-hom-nay', { theoVaiTro: [] });
      expect(refused.status).toBe(403);
    } finally {
      if (before) await t.prisma.appSetting.update({ where: { key: QUICK_ACTION_SETTING_KEY }, data: { value: before.value as object } });
      else await t.prisma.appSetting.deleteMany({ where: { key: QUICK_ACTION_SETTING_KEY } });
    }
  });

  it('C.6 số 2: trang đầu — người nội bộ vào Hôm nay, tài khoản ngoài vào trang rút gọn, đổi trang đầu được lưu', async () => {
    const first = await api(t.app, member).get('/trang-dau');
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body).toMatchObject({ trang: 'HOM_NAY', macDinh: true, doiDuoc: true });

    const saved = await api(t.app, member).put('/trang-dau', { trang: 'TONG_QUAN' });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body).toMatchObject({ trang: 'TONG_QUAN', macDinh: false });
    const again = await api(t.app, member).get('/trang-dau');
    expect(again.body).toMatchObject({ trang: 'TONG_QUAN', macDinh: false, doiDuoc: true });
    const row = await t.prisma.userTablePreference.findUnique({ where: { userId_code: { userId: member.id, code: HOME_PREF_CODE } } });
    expect(row?.value).toEqual({ trang: 'TONG_QUAN' });

    const invalid = await api(t.app, member).put('/trang-dau', { trang: 'SAI' });
    expect(invalid.status).toBe(400);
    const kept = await api(t.app, member).get('/trang-dau');
    expect(kept.body).toMatchObject({ trang: 'TONG_QUAN' });

    const externalPage = await api(t.app, outsider).get('/trang-dau');
    expect(externalPage.status, JSON.stringify(externalPage.body)).toBe(200);
    expect(externalPage.body).toMatchObject({ trang: 'DU_AN_RUT_GON', macDinh: true, doiDuoc: false });
    const blocked = await api(t.app, outsider).put('/trang-dau', { trang: 'HOM_NAY' });
    expect(blocked.status).toBe(403);
    expect(blocked.body.message).toBe('Tài khoản ngoài không được dùng chức năng này.');
    const todayBlocked = await api(t.app, outsider).get('/hom-nay');
    expect(todayBlocked.status).toBe(403);
    expect(todayBlocked.body.message).toBe('Tài khoản ngoài không được dùng chức năng này.');
  });

  it('C.6 số 1: dự án gần đây lưu theo người, tối đa 5, không ghi dự án không được xem', async () => {
    const denied = await api(t.app, chief).post('/hom-nay/du-an-gan-day', { duAnId: projectB });
    expect(denied.status, JSON.stringify(denied.body)).toBe(404);
    const first = await api(t.app, chief).post('/hom-nay/du-an-gan-day', { duAnId: projectA });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const second = await api(t.app, chief).post('/hom-nay/du-an-gan-day', { duAnId: projectD });
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect((second.body as { duAnGanDay: { id: string }[] }).duAnGanDay.map((row) => row.id)).toEqual([projectD, projectA]);

    await t.prisma.userTablePreference.upsert({
      where: { userId_code: { userId: chief.id, code: RECENT_PREF_CODE } },
      create: { userId: chief.id, code: RECENT_PREF_CODE, value: { duAnIds: [projectB, projectA] } },
      update: { value: { duAnIds: [projectB, projectA] } },
    });
    const dropped = await api(t.app, chief).get('/hom-nay');
    expect((dropped.body as { duAnGanDay: { id: string }[] }).duAnGanDay.map((row) => row.id)).toEqual([projectA]);

    const ids: string[] = [];
    for (let index = 0; index < 6; index += 1) ids.push(await createProject(t.prisma, `Dự án gần đây ${index}`));
    const reader = await createUser(t.prisma, ids.map((id) => ({ role: 'CHI_HUY_TRUONG' as const, projectId: id })));
    for (const id of ids) {
      const saved = await api(t.app, reader).post('/hom-nay/du-an-gan-day', { duAnId: id });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    }
    const page = await api(t.app, reader).get('/hom-nay');
    expect((page.body as { duAnGanDay: { id: string }[] }).duAnGanDay.map((row) => row.id)).toEqual([...ids].reverse().slice(0, 5));
  });
});
