// GL-8d (docs/59): phần văn phòng của bộ công ty giả lập — nhân sự, chỉ tiêu, biểu mẫu nội bộ, văn thư, họp, hỏi đáp, giao việc, báo
// cáo tuần nhanh. Phần tính thuần chạy không cần cơ sở dữ liệu; phần nạp qua API chạy trên PostgreSQL với tệp thu gọn (một dự án đang
// thi công có phần tiền và một dự án đã hoàn thành). Mọi số liệu là giả lập (data/gia-lap).
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { lateUnits, companyUnits, loadCompanyStep, memoryProgressStore, moneyProjects } from '../../app/server/src/seed/fake-company-loader.js';
import { fakeSalary, FAKE_HOLIDAYS_2026, mondayOf, officeFormCode, officeKpiCode, raisedSalary, workingDay } from '../../app/server/src/seed/fake-company-office.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));

describe('GL-8d: phần văn phòng — phần tính', () => {
  it('phần toàn công ty rồi từng dự án có phần tiền, nối sau cùng (sau chuỗi mua hàng)', () => {
    const units = companyUnits(full);
    const office = units.filter((u) => u.startsWith('van-phong:'));
    expect(office).toEqual(['van-phong:cong-ty', ...moneyProjects(full).map((p: Json) => `van-phong:${p.ma}`)]);
    // Nằm liền một khối trong nhóm GL-8 (nối sau tài khoản kiêm nhiệm); các đợt GL-8 khác có thể đứng sau.
    const late = lateUnits(units);
    expect(late.slice(late.indexOf(office[0]!), late.indexOf(office[0]!) + office.length)).toEqual(office);
    expect(units.indexOf('van-phong:cong-ty')).toBeGreaterThan(units.lastIndexOf(units.find((u) => u.startsWith('mua-hang:'))!));
  });

  it('lương giả lập là số nguyên đồng; phụ lục tăng 8% làm tròn xuống đến 100.000 đồng', () => {
    expect(fakeSalary('Tổng giám đốc')).toBe(45_000_000n);
    expect(fakeSalary('Phó tổng giám đốc phụ trách thi công')).toBe(38_000_000n);
    expect(fakeSalary('Trưởng phòng hợp đồng')).toBe(26_000_000n);
    expect(fakeSalary('Kỹ sư dự toán')).toBe(16_500_000n);
    expect(raisedSalary(16_500_000n)).toBe(17_800_000n);
    expect(raisedSalary(13_500_000n)).toBe(14_500_000n);
    for (const e of full.nhanVien) expect(raisedSalary(fakeSalary(e.chucDanh)) > fakeSalary(e.chucDanh)).toBe(true);
  });

  it('ngày làm việc bỏ thứ Bảy, Chủ nhật; thứ Hai của tuần', () => {
    expect(workingDay('2026-12-11', 1)).toBe('2026-12-14'); // thứ Sáu + 1 = thứ Bảy → thứ Hai
    expect(workingDay('2026-12-14', 0)).toBe('2026-12-14');
    expect(mondayOf('2026-12-17')).toBe('2026-12-14');
    expect(mondayOf('2026-12-14', -1)).toBe('2026-12-07');
    expect(mondayOf('2026-12-20', 1)).toBe('2026-12-21');
  });

  it('ngày lễ ghi rõ giả lập (danh sách theo luật CHUA-DOI-CHIEU); mã chỉ tiêu, biểu mẫu kèm hậu tố hợp lệ', () => {
    expect(FAKE_HOLIDAYS_2026.every((h) => h.ten.includes('giả lập') && h.ngay.startsWith('2026-'))).toBe(true);
    expect(new Set(FAKE_HOLIDAYS_2026.map((h) => h.ngay)).size).toBe(FAKE_HOLIDAYS_2026.length);
    expect(officeKpiCode('GL_VP_HO_SO_DUNG_HAN', '.gl8d-ab1')).toMatch(/^[A-Z0-9_]{2,60}$/);
    expect(officeFormCode('GL-SO-XE', '.gl8d-ab12cd')).toMatch(/^[A-Z][A-Z0-9-]{1,19}$/);
    expect(officeKpiCode('GL_VP_HO_SO_DUNG_HAN', '')).toBe('GL_VP_HO_SO_DUNG_HAN');
  });
});

const CODE = 'GLC-NA-01';
/** Tệp thu gọn: một dự án có phần tiền và một dự án đã hoàn thành (cho công trình đã làm của chỉ huy trưởng). */
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => [CODE, 'GLC-NA-05'].includes(p.ma)) };

describe.skipIf(!hasDatabase)('GL-8d: nạp phần văn phòng qua API (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gl8d')}`;
  const store = memoryProgressStore();
  const opts = () => ({ today: new Date(), suffix, password, budgetMs: 1_500_000 });
  const projectOf = () => t.prisma.project.findUniqueOrThrow({ where: { code: `${CODE}${suffix}` } });
  const userOf = (tenDangNhap: string) => t.prisma.user.findUniqueOrThrow({ where: { username: `${tenDangNhap}${suffix}` } });
  const employeeIds = () => t.prisma.employee.findMany({ where: { code: { endsWith: suffix } }, select: { id: true } }).then((r) => r.map((x) => x.id));

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-vp');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    const r = await loadCompanyStep(client, adminToken, data, opts(), store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
    expect(store.value!.daNap).toContain('van-phong:cong-ty');
    expect(store.value!.daNap).toContain(`van-phong:${CODE}`);
  }, 1_800_000);

  afterAll(async () => {
    await t?.close();
  });

  it('nhân sự: phép năm mọi nhân viên; đơn nghỉ đủ trạng thái, người duyệt khác người lập; tạm ứng lương do kế toán lập, người khác duyệt', async () => {
    const ids = await employeeIds();
    expect(await t.prisma.leaveBalance.count({ where: { employeeId: { in: ids } } })).toBe(full.nhanVien.length);
    const leaves = await t.prisma.leaveRequest.findMany({ where: { employeeId: { in: ids } } });
    expect(leaves).toHaveLength(10);
    expect(new Set(leaves.map((l) => l.status))).toEqual(new Set(['DA_DUYET', 'CHO_DUYET', 'TU_CHOI', 'NHAP']));
    for (const l of leaves.filter((x) => x.approverId)) expect(l.approverId).not.toBe(l.createdById);
    const advances = await t.prisma.salaryAdvance.findMany({ where: { employeeId: { in: ids } } });
    expect(advances).toHaveLength(6);
    expect(advances.filter((a) => a.status === 'DA_DUYET')).toHaveLength(4);
    expect(advances.filter((a) => a.status === 'CHO_DUYET')).toHaveLength(1);
    expect(advances.filter((a) => a.status === 'TU_CHOI')).toHaveLength(1);
    const accountant = await userOf('ketoan.tonghop.gialap');
    for (const a of advances) {
      expect(a.createdById).toBe(accountant.id);
      expect(a.amount > 0n).toBe(true);
      if (a.decidedById) expect(a.decidedById).not.toBe(a.createdById);
    }
  });

  it('hợp đồng lao động văn phòng có hiệu lực; phụ lục tăng lương 8 đã hiệu lực, 1 nháp; tệp hồ sơ, công trình đã làm (người nhập không tự xác nhận)', async () => {
    const ids = await employeeIds();
    const contracts = await t.prisma.laborContract.findMany({ where: { employeeId: { in: ids } }, include: { amendments: true } });
    expect(contracts.length).toBeGreaterThan(20);
    expect(contracts.every((c) => c.status === 'HIEU_LUC')).toBe(true);
    const amendments = contracts.flatMap((c) => c.amendments);
    expect(amendments.filter((a) => a.status === 'HIEU_LUC')).toHaveLength(8);
    expect(amendments.filter((a) => a.status === 'NHAP')).toHaveLength(1);
    expect(await t.prisma.employeeFile.count({ where: { employeeId: { in: ids } } })).toBeGreaterThanOrEqual(30);
    const history = await t.prisma.employeeProjectHistory.findMany({ where: { employeeId: { in: ids } } });
    expect(history.length).toBeGreaterThan(0);
    expect(history.some((h) => h.confirmedAt)).toBe(true);
    for (const h of history.filter((x) => x.confirmedById)) expect(h.confirmedById).not.toBe(h.createdById);
  });

  it('chỉ tiêu: ba chỉ tiêu nhập tay; bộ cá nhân đã tự đánh giá và có người đánh giá thay quản lý; biểu mẫu nội bộ có bản ghi ở dự án', async () => {
    expect(await t.prisma.kpiDefinition.count({ where: { code: { endsWith: officeKpiCode('', suffix) } } })).toBe(3);
    const reviews = await t.prisma.kpiPersonalReview.findMany({ where: { scorecard: { employee: { code: { endsWith: suffix } } } } });
    expect(reviews.filter((r) => r.step === 'TU_DANH_GIA')).toHaveLength(3);
    expect(reviews.filter((r) => r.step === 'QUAN_LY_DANH_GIA')).toHaveLength(3);
    const project = await projectOf();
    const entries = await t.prisma.internalFormEntry.findMany({ where: { projectId: project.id } });
    expect(entries.length).toBe(4);
  });

  it('văn thư: văn bản đến từ đúng chủ đầu tư của dự án, đã giao chỉ huy trưởng xử lý chính (sinh việc); văn bản đi trả lời văn bản đến', async () => {
    const project = await projectOf();
    const p = full.duAn.find((x: Json) => x.ma === CODE);
    const owner = full.doiTac.find((x: Json) => x.khoa === p.chuDauTu);
    const ownerRow = await t.prisma.partner.findUniqueOrThrow({ where: { code: `${owner.ma}${suffix}` } });
    const incoming = await t.prisma.correspondence.findMany({ where: { projectId: project.id, direction: 'DEN' }, include: { routings: true } });
    expect(incoming).toHaveLength(1);
    expect(incoming[0]!.senderPartnerId).toBe(ownerRow.id);
    const manager = full.nguoiDung.find((u: Json) => u.vaiTro === 'CHI_HUY_TRUONG' && u.duAn.includes(CODE));
    const managerRow = await userOf(manager.tenDangNhap);
    expect(incoming[0]!.routings.some((r) => r.role === 'XU_LY_CHINH' && r.receiverId === managerRow.id)).toBe(true);
    const outgoing = await t.prisma.correspondence.findMany({ where: { projectId: project.id, direction: 'DI' } });
    expect(outgoing).toHaveLength(1);
    expect(outgoing[0]!.replyToId).toBe(incoming[0]!.id);
    expect(outgoing[0]!.documentId).not.toBeNull();
  });

  it('họp: giao ban đã họp có biên bản phát hành, kết luận giao người nội bộ sinh việc, người ngoài không sinh việc; có chuỗi họp hằng tuần', async () => {
    const project = await projectOf();
    const minutes = await t.prisma.meetingMinutes.findMany({ where: { meeting: { projectId: project.id } }, include: { actions: true, meeting: true } });
    expect(minutes).toHaveLength(1);
    expect(minutes[0]!.status).not.toBe('NHAP');
    expect(minutes[0]!.meeting.status).toBe('DA_HOP');
    const internal = minutes[0]!.actions.filter((a) => a.assigneeId);
    const external = minutes[0]!.actions.filter((a) => a.externalAssigneeName);
    expect(internal.length).toBe(2);
    expect(internal.every((a) => a.workTaskId)).toBe(true);
    expect(external.every((a) => !a.workTaskId)).toBe(true);
    expect(await t.prisma.meetingSeries.count({ where: { projectId: project.id } })).toBe(1);
    expect(await t.prisma.meeting.count({ where: { projectId: project.id, seriesId: { not: null } } })).toBeGreaterThan(0);
  });

  it('hiện trường: hỏi đáp một đóng một chờ; việc giao có phối hợp, nhãn, báo và chấm tiến độ, gia hạn được duyệt; báo cáo tuần đã xác nhận', async () => {
    const project = await projectOf();
    const rfis = await t.prisma.rfi.findMany({ where: { projectId: project.id } });
    expect(rfis.map((r) => r.status).sort()).toEqual(['CHO_TRA_LOI', 'DONG']);
    const tasks = await t.prisma.workTask.findMany({ where: { projectId: project.id }, include: { labels: true, members: true, progressReports: true, progressAssessments: true, extensions: true } });
    expect(tasks.some((x) => x.labels.length > 0)).toBe(true);
    expect(tasks.some((x) => x.members.length > 0)).toBe(true);
    expect(tasks.some((x) => x.progressReports.length > 0 && x.progressAssessments.length > 0)).toBe(true);
    expect(tasks.some((x) => x.extensions.some((e) => e.status === 'DA_DUYET'))).toBe(true);
    expect(await t.prisma.recurringTask.count({ where: { projectId: project.id } })).toBe(1);
    const weekly = await t.prisma.weeklyQuickReport.findMany({ where: { projectId: project.id }, include: { lines: true } });
    expect(weekly).toHaveLength(1);
    expect(weekly[0]!.status).toBe('DA_XAC_NHAN');
    expect(weekly[0]!.lines.length).toBeGreaterThan(0);
  });

  it('chạy lại không nhân đôi', async () => {
    const project = await projectOf();
    const count = () => Promise.all([t.prisma.rfi.count({ where: { projectId: project.id } }), t.prisma.meeting.count({ where: { projectId: project.id } }), t.prisma.kpiDefinition.count({ where: { code: { endsWith: officeKpiCode('', suffix) } } })]);
    const before = await count();
    store.value!.daNap = store.value!.daNap.filter((u) => !u.startsWith('van-phong:'));
    const again = await loadCompanyStep(client, adminToken, data, opts(), store);
    expect(again.dangDo).toEqual(expect.arrayContaining(['van-phong:cong-ty', `van-phong:${CODE}`]));
    expect(await count()).toEqual(before);
  }, 300_000);

  it('GD-21b: phần văn phòng công ty hỏng sau mục chỉ tiêu (máy chạy thử) thì lượt sau nạp tiếp từ biểu mẫu; hồ sơ nhân viên chưa nối tài khoản được nối lại', async () => {
    // Như máy chạy thử: nhân viên của một tài khoản văn phòng chưa nối tài khoản, phần van-phong:cong-ty dừng sau mục 8 (chưa có biểu mẫu).
    const account = full.nguoiDung.find((u: Json) => u.tenDangNhap === 'vanthu.gialap');
    const employee = await t.prisma.employee.findUniqueOrThrow({ where: { code: `${account.maNhanVien}${suffix}` } });
    const user = await userOf(account.tenDangNhap);
    expect(employee.userId).toBe(user.id);
    await t.prisma.employee.update({ where: { id: employee.id }, data: { userId: null } });
    const formCodes = [officeFormCode('GL-SO-XE', suffix), officeFormCode('GL-BHLD', suffix)];
    const forms = await t.prisma.internalForm.findMany({ where: { code: { in: formCodes } }, select: { id: true } });
    expect(forms.length).toBe(2);
    // Biểu mẫu đã có phiếu nhập ở phần dự án nên không xóa được: đổi mã đi để giống như chưa có.
    for (const [k, f] of forms.entries()) await t.prisma.internalForm.update({ where: { id: f.id }, data: { code: `CU${k}${f.id.replace(/-/g, '').slice(0, 12).toUpperCase()}` } });
    store.value!.daNap = store.value!.daNap.filter((u) => u !== 'van-phong:cong-ty');
    store.value!.dangDo = store.value!.dangDo.filter((u) => u !== 'van-phong:cong-ty');
    const logs: string[] = [];
    const r = await loadCompanyStep(client, adminToken, data, { ...opts(), log: (m) => logs.push(m) }, store);
    expect(r.daNapLanNay).toContain('van-phong:cong-ty');
    expect(logs.some((m) => m.includes('nạp tiếp từ biểu mẫu'))).toBe(true);
    expect(await t.prisma.internalForm.count({ where: { code: { in: formCodes } } })).toBe(2);
    expect((await t.prisma.employee.findUniqueOrThrow({ where: { id: employee.id } })).userId).toBe(user.id);
  }, 300_000);

  it('GD-21c: van-phong:cong-ty đang dở dang được thử lại đúng một lần; đã đủ thì vẫn là dở dang, không tạo trùng', async () => {
    store.value!.daNap = store.value!.daNap.filter((u) => u !== 'van-phong:cong-ty');
    store.value!.dangDo = [...store.value!.dangDo.filter((u) => u !== 'van-phong:cong-ty'), 'van-phong:cong-ty'];
    store.value!.daThuLai = [];
    const forms = () => t.prisma.internalForm.count({ where: { code: { in: [officeFormCode('GL-SO-XE', suffix), officeFormCode('GL-BHLD', suffix)] } } });
    const before = await forms();
    const logs: string[] = [];
    const r = await loadCompanyStep(client, adminToken, data, { ...opts(), log: (m) => logs.push(m) }, store);
    expect(logs.filter((m) => m.includes('Thử lại một lần phần dở dang van-phong:cong-ty'))).toHaveLength(1);
    expect(r.dangDo).toContain('van-phong:cong-ty');
    expect(store.value!.daThuLai).toEqual(['van-phong:cong-ty']);
    expect(await forms()).toBe(before);
    const logs2: string[] = [];
    await loadCompanyStep(client, adminToken, data, { ...opts(), log: (m) => logs2.push(m) }, store);
    expect(logs2.some((m) => m.includes('Thử lại'))).toBe(false);
  }, 300_000);

  it('GD-21b: tài khoản thêm vào tệp sau khi máy đã nạp phần khung được tạo trước phần GL-8 đầu tiên của lượt (máy chạy thử thiếu trưởng trạm, cán bộ an toàn, chất lượng nên phần cong-truong bị 401)', async () => {
    const base = full.nguoiDung.find((u: Json) => u.vaiTro === 'TRAM_TRUONG' && !u.taiKhoanNgoai);
    const added = { ...base, tenDangNhap: `them-sau.${base.tenDangNhap}`, hoTen: 'Trưởng trạm thêm sau (giả lập)', toanCongTy: true };
    const later: Json = { ...data, nguoiDung: [added, ...data.nguoiDung] };
    const username = `${added.tenDangNhap}${suffix}`;
    expect(await t.prisma.user.findUnique({ where: { username } })).toBeNull();
    store.value!.daNap = store.value!.daNap.filter((u) => u !== 'van-phong:cong-ty');
    store.value!.dangDo = store.value!.dangDo.filter((u) => u !== 'van-phong:cong-ty');
    await loadCompanyStep(client, adminToken, later, opts(), store);
    const user = await t.prisma.user.findUniqueOrThrow({ where: { username }, include: { roles: true } });
    expect(user.roles.map((r) => [r.role, r.projectId])).toEqual([['TRAM_TRUONG', null]]);
    expect(await client.login(username, password)).toBeTruthy();
  }, 300_000);
});
