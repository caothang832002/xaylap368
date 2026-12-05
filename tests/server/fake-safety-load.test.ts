// M23-10b (docs/56 mục 3.6, 6.1; data/gia-lap/m23-an-toan.json): nạp bộ giả lập an toàn — huấn luyện và thẻ — QUA API trên cơ sở dữ liệu
// kiểm thử: nhóm thử A/B ghi rõ giả lập, yêu cầu ví dụ, thẻ có mã QR (không chứa họ tên), một thẻ sắp hết hạn, buổi họp có phổ biến nội quy;
// bảng Huấn luyện – Thẻ ra đúng người thiếu và người sắp hết hạn; chạy lại thì bỏ qua; chưa có công nhân thì bỏ qua. Công nhân và điều động
// tạo thẳng trong CSDL kiểm thử với hậu tố mã riêng (thay cho bộ toàn chuỗi).
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { loadSafetyTraining, type SafetySeedResult } from '../../app/server/src/seed/fake-safety-loader.js';
import { createProject, createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const spec: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/m23-an-toan.json', import.meta.url), 'utf8'));
const chain: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/chuoi-toan-trinh.json', import.meta.url), 'utf8'));

describe('M23-10b: bộ dữ liệu an toàn giả lập', () => {
  it('ghi rõ giả lập, chưa đối chiếu; công nhân khớp bộ toàn chuỗi; không có số giấy tờ, sức khỏe', () => {
    expect(spec.moTa).toContain('GIẢ LẬP');
    expect(spec.moTa).toContain('CHUA-DOI-CHIEU');
    for (const g of spec.nhomDoiTuong) expect(g.ten).toContain('(giả lập)');
    for (const r of spec.yeuCauHuanLuyen) expect(r.ten).toContain('(giả lập)');
    const codes = new Set(chain.nhanCongMay.congNhan.map((w: Json) => w.ma));
    for (const code of [...spec.hoSo.map((h: Json) => h.congNhan), ...spec.the.map((c: Json) => c.congNhan), ...spec.hopDauCa.nguoiDu]) expect(codes.has(code)).toBe(true);
    for (const c of spec.the) expect(c.so).toMatch(/^GL-THE-/);
    const text = JSON.stringify(spec);
    for (const banned of ['cccd', 'canCuoc', 'soDienThoai', 'taiKhoanNganHang', 'sucKhoe']) expect(text).not.toContain(banned);
  });
});

describe.skipIf(!hasDatabase)('M23-10b: nạp bộ an toàn giả lập qua API', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  let projectId: string;
  let first: SafetySeedResult;
  const password = 'mat-khau-gia-lap-m23';
  const suffix = `_${uniq('T').slice(2).toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
  const run = (s = suffix, duAnId = projectId) =>
    loadSafetyTraining(client, {
      // Mốc HOM_NAY±n theo ngày lịch Việt Nam (máy chủ tính "còn ngày" theo giờ Việt Nam): từ 0h đến 7h giờ Việt Nam ngày UTC còn là hôm trước.
      today: new Date(Date.now() + 7 * 3_600_000), duAnId, suffix: s, password, adminToken,
      workerByCode: (code) => t.prisma.worker.findUnique({ where: { code }, select: { id: true } }),
    }, spec);

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-m23');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    projectId = await createProject(t.prisma, 'Dự án giả lập M23-10b');
    for (const w of chain.nhanCongMay.congNhan) {
      const worker = await t.prisma.worker.create({ data: { code: `${w.ma}${suffix}`, fullName: w.hoTen, trade: w.nghe, kind: 'THAU_PHU' } });
      await t.prisma.resourceAssignment.create({ data: { projectId, kind: 'CONG_NHAN', workerId: worker.id, fromDate: new Date('2026-01-01T00:00:00Z'), status: 'DANG_O' } });
    }
    first = await run();
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('nhóm, yêu cầu, thẻ có mã QR, buổi họp có phổ biến nội quy; mã QR không chứa họ tên; không quy tắc nào bị bật CHAN', async () => {
    expect(first.boQua).toBe(false);
    expect(Object.keys(first.nhom)).toEqual(['A', 'B']);
    expect(first.yeuCauIds).toHaveLength(2);
    expect(first.soMaQr).toBe(3);
    const cards = await t.prisma.employeeCertificate.findMany({ where: { id: { in: Object.values(first.theIds) } } });
    expect(cards).toHaveLength(4);
    for (const c of cards.filter((x) => x.qrToken)) for (const w of chain.nhanCongMay.congNhan) for (const part of String(w.hoTen).split(' ')) if (part.length > 2) expect(c.qrToken).not.toContain(part);
    const course = await t.prisma.trainingCourse.findUniqueOrThrow({ where: { projectId } });
    const attendees = await t.prisma.trainingAttendance.count({ where: { present: true, session: { courseId: course.id, safetyBriefingId: first.hopDauCaId } } });
    expect(attendees).toBe(3);
    expect(await t.prisma.legalRule.count({ where: { action: 'CHAN', code: { startsWith: 'PL-67' } } })).toBe(0);
  });

  it('bảng Huấn luyện – Thẻ: thiếu = chưa phổ biến nội quy hoặc thiếu thẻ nhóm A; sắp hết hạn = thẻ còn 12 ngày', async () => {
    const officer = await client.login(first.taiKhoan.CAN_BO_AN_TOAN, password);
    const all = await client.call('GET', `/du-an/${projectId}/an-toan/huan-luyen`, {}, officer);
    expect(all.tong).toBe(chain.nhanCongMay.congNhan.length);
    const name = (code: string) => chain.nhanCongMay.congNhan.find((w: Json) => w.ma === code).hoTen;
    expect([...first.congNhanThieu].sort()).toEqual([name('GL-CN-03'), name('GL-CN-05'), name('GL-CN-06')].sort());
    const soon = await client.call('GET', `/du-an/${projectId}/an-toan/huan-luyen?loc=sap-het-han`, {}, officer);
    expect(soon.nguoi.map((r: Json) => r.hoTen)).toEqual([name('GL-CN-02')]);
    expect(soon.nguoi[0].sapHetHan[0]).toMatchObject({ loai: 'AN_TOAN', conNgay: 12 });
    const four = all.nguoi.find((r: Json) => r.hoTen === name('GL-CN-04'));
    expect(four.loaiViec[first.loaiViec.TREN_CAO]).toBe('DU');
    const one = all.nguoi.find((r: Json) => r.hoTen === name('GL-CN-01'));
    expect(one.loaiViec[first.loaiViec.TREN_CAO]).toBe('THIEU');
    expect(one.duDieuKienChung).toBe('DU');
  });

  it('chạy lại thì bỏ qua; chưa có công nhân giả lập thì bỏ qua, không tạo gì', async () => {
    const again = await run();
    expect(again).toMatchObject({ boQua: true });
    const users = await t.prisma.user.count({ where: { username: { startsWith: spec.nguoiDung.tenDangNhap } } });
    const other = `_${uniq('K').slice(2).toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
    const missing = await run(other);
    expect(missing.boQua).toBe(true);
    expect(missing.lyDoBoQua).toContain('Chưa có công nhân giả lập');
    expect(await t.prisma.user.count({ where: { username: { startsWith: spec.nguoiDung.tenDangNhap } } })).toBe(users);
  });
});
