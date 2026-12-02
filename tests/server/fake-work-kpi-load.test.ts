// M20-7c (docs/53 mục 6, 7; data/gia-lap/README.md): nạp bộ giả lập giao việc – báo cáo định kỳ – KPI cá nhân QUA API trên cơ sở dữ liệu
// kiểm thử: tài khoản cho 5 nhân viên GL-NS-xxx, việc ở đủ trạng thái, bộ chỉ tiêu cá nhân quý hiện tại, mẫu báo cáo tháng có một bản đã nộp;
// chạy lại thì bỏ qua; chưa có nhân viên M19 thì bỏ qua. Cấu hình kpiCaNhan là chung toàn công ty nên bài này KHÔNG ghi cấu hình
// (ghiCauHinh: false) — bộ cấu hình mẫu được kiểm bằng hàm thuần. Nhân viên tạo thẳng trong CSDL kiểm thử với hậu tố mã riêng.
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { gradeTableProblems, kpiCaNhanConfigFrom, regulationNotice } from '../../app/server/src/kpi/kpi-personal.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { kpiConfigIsBlank, loadWorkKpi, quarterOf, type WorkKpiSeedResult } from '../../app/server/src/seed/fake-work-kpi-loader.js';
import { createProject, createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const spec: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/m20-giao-viec-kpi.json', import.meta.url), 'utf8'));
const hrSpec: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/m19-nang-luc-dao-tao.json', import.meta.url), 'utf8'));

describe('M20-7c: hàm thuần và bộ dữ liệu', () => {
  it('quý của ngày nạp theo giờ Việt Nam', () => {
    expect(quarterOf(new Date('2026-12-02T03:00:00Z'))).toEqual({ tuNgay: '2026-10-01', denNgay: '2026-12-31' });
    expect(quarterOf(new Date('2026-02-15T03:00:00Z'))).toEqual({ tuNgay: '2026-01-01', denNgay: '2026-03-31' });
    // 31/03 lúc 20:00 UTC đã là 01/04 giờ Việt Nam → quý 2.
    expect(quarterOf(new Date('2026-03-31T20:00:00Z'))).toEqual({ tuNgay: '2026-04-01', denNgay: '2026-06-30' });
  });

  it('chỉ ghi cấu hình mẫu khi cấu hình kpiCaNhan còn trống', () => {
    expect(kpiConfigIsBlank(null)).toBe(true);
    expect(kpiConfigIsBlank({ xepLoai: [], thuong: [] })).toBe(true);
    expect(kpiConfigIsBlank({ xepLoai: [{}], thuong: [] })).toBe(false);
    expect(kpiConfigIsBlank({ xepLoai: [], thuong: [{}] })).toBe(false);
  });

  it('cấu hình mẫu hợp lệ, ghi rõ là ví dụ, quy chế trống (PL-63: chỉ để tham khảo)', () => {
    const c = spec.cauHinhKpiCaNhan;
    const normalized = kpiCaNhanConfigFrom(c);
    expect(normalized.xepLoai).toHaveLength(1);
    expect(normalized.thuong).toHaveLength(c.thuong.length);
    for (const table of c.xepLoai) expect(gradeTableProblems(table)).toEqual([]);
    const names = new Set(c.xepLoai[0].muc.map((m: Json) => m.ten));
    for (const m of c.xepLoai[0].muc) expect(m.ten).toContain('ví dụ');
    for (const t of c.thuong) {
      expect(names.has(t.xepLoai)).toBe(true);
      expect(t.soTien ?? null).toBeNull(); // không ghi số tiền, chỉ hệ số ví dụ
    }
    for (const p of c.phanBo) expect(names.has(p.xepLoai)).toBe(true);
    expect(c.quyChe).toEqual({ danhGia: null, thuong: null });
    expect(regulationNotice(normalized).chiDeThamKhao).toBe(true);
    expect(spec.ghiChuCauHinh).toContain('VÍ DỤ');
  });

  it('mẫu chỉ tiêu đủ trọng số 10.000; nhân viên khớp bộ M19; tài khoản đều giả lập', () => {
    expect(spec.mauKpi.dong.reduce((s: number, l: Json) => s + l.trongSoPhanVan, 0)).toBe(10_000);
    const hrCodes = new Set(hrSpec.nhanVien.map((e: Json) => e.ma));
    const keys = new Set(spec.taiKhoanNhanVien.map((a: Json) => a.khoa));
    for (const a of spec.taiKhoanNhanVien) {
      expect(hrCodes.has(a.nhanVien)).toBe(true);
      expect(a.tenDangNhap).toContain('gialap');
    }
    for (const u of spec.nguoiDung) expect(u.tenDangNhap).toContain('gialap');
    for (const v of spec.viec) {
      expect(keys.has(v.nguoiGiao) && keys.has(v.nguoiThucHien)).toBe(true);
      expect(v.tieuDe).toContain('giả lập');
    }
    for (const k of [...spec.boKpi, ...spec.baoCao.nguoiLap, spec.baoCao.nop.nguoiLap]) expect(keys.has(k)).toBe(true);
    expect(spec.baoCao.phan.some((p: Json) => p.loai === 'VIET_TAY' && p.batBuoc)).toBe(true);
  });
});

describe.skipIf(!hasDatabase)('M20-7c: nạp bộ giao việc – KPI qua API', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  let projectId: string;
  let first: WorkKpiSeedResult;
  const password = 'mat-khau-gia-lap-m20';
  const suffix = `_${uniq('T').slice(2).toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
  const run = (s = suffix) =>
    loadWorkKpi(client, {
      today: new Date(), duAnId: projectId, suffix: s, password, adminToken, ghiCauHinh: false,
      employeeByCode: (code) => t.prisma.employee.findUnique({ where: { code }, select: { id: true, userId: true } }),
    }, spec);

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-m20');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    projectId = await createProject(t.prisma, 'Dự án giả lập M20-7c');
    const unit = await t.prisma.orgUnit.create({ data: { code: uniq('DV-M20'), name: 'Phòng giả lập M20-7c', type: 'PHONG', validFrom: new Date('2010-01-01') } });
    for (const e of hrSpec.nhanVien) {
      await t.prisma.employee.create({ data: { code: `${e.ma}${suffix}`, fullName: e.hoTen, orgUnitId: unit.id } });
    }
    first = await run();
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('mỗi nhân viên GL-NS-xxx có tài khoản giả lập đã nối hồ sơ, đúng vai trò', async () => {
    expect(first.boQua).toBe(false);
    for (const a of spec.taiKhoanNhanVien) {
      const emp = await t.prisma.employee.findUniqueOrThrow({ where: { code: `${a.nhanVien}${suffix}` }, include: { user: { include: { roles: true } } } });
      expect(emp.userId).toBe(first.nguoiDungIds[a.khoa]);
      expect(emp.user?.username).toBe(`${a.tenDangNhap}${suffix.toLowerCase()}`);
      expect(emp.user?.roles).toEqual([expect.objectContaining({ role: a.vaiTro, projectId: a.theoDuAn ? projectId : null })]);
    }
    expect(first.cauHinh).toBe('KHONG_GHI');
  });

  it('việc giao ở đủ trạng thái; việc đã duyệt có điểm chất lượng', async () => {
    const byKey = async (k: string) => t.prisma.workTask.findUniqueOrThrow({ where: { id: first.viecIds[k] }, include: { review: true, checks: true } });
    const status = Object.fromEntries(await Promise.all(spec.viec.map(async (v: Json) => [v.khoa, (await byKey(v.khoa)).status])));
    expect(status).toEqual({ v1: 'DA_NHAN', v2: 'CHO_NHAN', v3: 'HOAN_THANH', v4: 'CHO_DUYET_KET_QUA' });
    const done = await byKey('v3');
    expect(done.review?.quality).toBe(4);
    expect(done.assignerId).toBe(first.nguoiDungIds.cht1);
    expect(done.assigneeId).toBe(first.nguoiDungIds.ks3);
    expect((await byKey('v1')).checks).toHaveLength(3);
  });

  it('mỗi nhân viên một bộ chỉ tiêu cá nhân quý hiện tại theo mẫu giả lập', async () => {
    const q = quarterOf(new Date());
    const cards = await t.prisma.kpiScorecard.findMany({ where: { id: { in: Object.values(first.boKpiIds) } }, include: { lines: true } });
    expect(cards).toHaveLength(spec.boKpi.length);
    for (const c of cards) {
      expect(c.objectKind).toBe('CA_NHAN');
      expect(c.templateId).toBe(first.mauKpiId);
      expect(c.fromDate.toISOString().slice(0, 10)).toBe(q.tuNgay);
      expect(c.toDate.toISOString().slice(0, 10)).toBe(q.denNgay);
      expect(c.lines.map((l) => l.kpiCode).sort()).toEqual(spec.mauKpi.dong.map((l: Json) => l.maChiTieu).sort());
    }
    const template = await t.prisma.kpiTemplate.findUniqueOrThrow({ where: { id: first.mauKpiId! } });
    expect(template.jobTitleId).toBeNull(); // không chen vào mẫu theo chức danh
  });

  it('mẫu báo cáo tháng sinh một kỳ cho mỗi người lập; một bản đã nộp có phần viết tay', async () => {
    const reports = await t.prisma.periodicReport.findMany({ where: { templateId: first.mauBaoCaoId! } });
    expect(reports).toHaveLength(spec.baoCao.nguoiLap.length);
    expect(first.baoCaoSinhMoi).toBe(spec.baoCao.nguoiLap.length);
    const submitted = reports.filter((r) => r.status === 'DA_NOP');
    expect(submitted.map((r) => r.id)).toEqual([first.baoCaoDaNopId]);
    expect(submitted[0].authorId).toBe(first.nguoiDungIds[spec.baoCao.nop.nguoiLap]);
    expect(Object.values(submitted[0].manualContent as Record<string, string>)).toContain(spec.baoCao.nop.vietTay);
  });

  it('chạy lại thì bỏ qua cả bộ; chưa có nhân viên M19 thì bỏ qua và ghi lý do', async () => {
    const again = await run();
    expect(again.boQua).toBe(true);
    expect(again.lyDoBoQua).toContain('đã nối tài khoản');
    const missing = await run(`_${uniq('X').slice(2).toUpperCase().replace(/[^A-Z0-9]/g, '')}`);
    expect(missing.boQua).toBe(true);
    expect(missing.lyDoBoQua).toContain('Chưa có nhân viên');
    expect(await t.prisma.workTask.count({ where: { assigneeId: first.nguoiDungIds.ks1 } })).toBe(2);
  });
});
