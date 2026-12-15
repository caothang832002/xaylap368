// GD-22b: hồ sơ kỹ thuật giả lập — mô hình BIM (tệp IFC mẫu tự sinh, chuỗi phiên bản, đã duyệt, ghim tồn tại, gắn tiến độ), ghim lỗi
// trên ảnh 360 hiện mặc định (ảnh đầu mỗi điểm chụp), hồ sơ hoàn thành (khởi tạo danh mục, đính kèm PDF giả lập, trạng thái). Mọi tệp
// đều do máy tự dựng và ghi "giả lập".
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { companyUnits, lateUnits, loadCompanyStep, memoryProgressStore, moneyProjects } from '../../app/server/src/seed/fake-company-loader.js';
import { completionPlan, PINS_360, sampleIfcPath } from '../../app/server/src/seed/fake-company-tech-docs.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const CODE = 'GLC-NA-01';
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => p.ma === CODE) };

describe('GD-22b: hồ sơ kỹ thuật giả lập — phần tính thuần', () => {
  it('mỗi dự án có phần tiền có một phần ho-so-ky-thuat:<mã>, nối sau cùng (sau ảnh GL-8b)', () => {
    const units = companyUnits(full);
    const tech = units.filter((u) => u.startsWith('ho-so-ky-thuat:'));
    expect(tech).toEqual(moneyProjects(full).map((p: Json) => `ho-so-ky-thuat:${p.ma}`));
    // GD-22: bốn đợt GD-22a–d nối sau GL-8e; các phần của một đợt liền một khối trong nhóm GL-8 (đợt khác có thể đứng sau).
    { const i = units.indexOf(tech[0]!); expect(units.slice(i, i + tech.length)).toEqual(tech); expect(i).toBeGreaterThan(units.lastIndexOf(units.find((u) => u.startsWith('tai-chinh:'))!)); }
    expect(lateUnits(units)).toEqual(expect.arrayContaining(tech));
    expect(units.indexOf(tech[0]!)).toBeGreaterThan(units.indexOf(`anh:${moneyProjects(full)[0].ma}`));
  });

  it('tệp IFC mẫu có trong data/gia-lap và là IFC4; ghim 360 ghi giả lập', () => {
    const text = readFileSync(sampleIfcPath(), 'utf8');
    expect(text.startsWith('ISO-10303-21')).toBe(true);
    expect(text).toContain("FILE_SCHEMA(('IFC4'))");
    expect(PINS_360.every((p) => p.tieuDe.includes('(giả lập)'))).toBe(true);
  });

  it('kế hoạch hồ sơ hoàn thành: mục cuối không áp dụng, còn lại chia đủ / đang lập, không trùng', () => {
    const ids = Array.from({ length: 9 }, (_, i) => `m${i}`);
    const p = completionPlan(ids);
    expect(p.khongApDung).toBe('m8');
    expect(p.du).toEqual(['m0', 'm2', 'm4', 'm6']);
    expect(p.dangLap).toEqual(['m1', 'm5']);
    expect(completionPlan(['a', 'b']).khongApDung).toBeNull();
  });
});

describe.skipIf(!hasDatabase)('GD-22b: nạp hồ sơ kỹ thuật qua API (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gd22b')}`;
  const store = memoryProgressStore();
  let projectId = '';

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-hskt');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    // Phần GL-8 không liên quan (mua hàng, công trường, văn phòng, tài chính): đánh dấu đã nạp để bài chạy nhanh hơn. Cần ảnh GL-8b.
    const skip = lateUnits(companyUnits(data)).filter((u) => !u.startsWith('anh:') && !u.startsWith('ho-so-ky-thuat:'));
    store.value = { daNap: skip, dangDo: [], dangLam: null };
    const r = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 1_200_000 }, store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
    expect(store.value!.daNap).toContain(`ho-so-ky-thuat:${CODE}`);
    projectId = (await t.prisma.project.findUniqueOrThrow({ where: { code: `${CODE}${suffix}` } })).id;
  }, 1_200_000);

  afterAll(async () => {
    await t?.close();
  });

  it('mô hình BIM: bản A đã duyệt (văn bản giả lập) và bản B đang soạn cùng chuỗi; có ghim tồn tại và gắn tiến độ', async () => {
    const models = await t.prisma.bimModel.findMany({ where: { projectId }, orderBy: { seq: 'asc' } });
    expect(models.map((m) => [m.label, m.status, m.seq])).toEqual([['A', 'DA_DUYET', 1], ['B', 'NHAP', 2]]);
    expect(models[1]!.seriesId).toBe(models[0]!.id);
    expect(models[0]!.approvalRef).toMatch(/giả lập/);
    expect(models[0]!.elementCount).toBeGreaterThanOrEqual(20);
    const pins = await t.prisma.bimPin.findMany({ where: { modelId: models[0]!.id } });
    expect(pins.some((p) => p.kind === 'TON_TAI' && p.siteIssueId)).toBe(true);
    expect(await t.prisma.bimElementTask.count({ where: { modelId: models[0]!.id } })).toBeGreaterThanOrEqual(1);
  });

  it('ảnh 360: ảnh đầu của mỗi điểm chụp (ảnh trang mở mặc định) có ghim lỗi mở phiếu khắc phục', async () => {
    const engineer = data.nguoiDung.find((u: Json) => u.vaiTro === 'KY_THUAT_HIEN_TRUONG' && u.duAn.includes(CODE));
    const token = await client.login(`${engineer.tenDangNhap}${suffix}`, password);
    const board = await client.call('GET', `/du-an/${projectId}/anh-360`, {}, token);
    expect(board.anh[0].soGhim).toBeGreaterThanOrEqual(1);
    for (const group of (board.diem as Json[]).slice(0, PINS_360.length)) expect(group.anh[0].soGhim).toBeGreaterThanOrEqual(1);
  });

  it('hồ sơ hoàn thành: đã khởi tạo; có mục đủ kèm PDF, mục đang lập, một mục không áp dụng có lý do', async () => {
    const engineer = data.nguoiDung.find((u: Json) => u.vaiTro === 'KY_THUAT_HIEN_TRUONG' && u.duAn.includes(CODE));
    const token = await client.login(`${engineer.tenDangNhap}${suffix}`, password);
    const tree = await client.call('GET', `/du-an/${projectId}/ho-so-hoan-thanh`, {}, token);
    expect(tree.daKhoiTao).toBe(true);
    const leaves = (tree.muc as Json[]).filter((m) => !m.laNhom);
    expect(leaves.filter((m) => m.trangThai === 'DU' && m.soTep > 0).length).toBeGreaterThanOrEqual(2);
    expect(leaves.some((m) => m.trangThai === 'DANG_LAP')).toBe(true);
    const na = leaves.filter((m) => m.trangThai === 'KHONG_AP_DUNG');
    expect(na).toHaveLength(1);
    expect(na[0].lyDoKhongApDung).toMatch(/giả lập/);
    const files = await t.prisma.attachment.findMany({ where: { entityType: 'CompletionItem', projectId } });
    expect(files.length).toBeGreaterThanOrEqual(2);
    expect(files.every((f) => f.mimeType === 'application/pdf')).toBe(true);
  });

  it('chạy lại không nhân đôi', async () => {
    const count = () => Promise.all([t.prisma.bimModel.count({ where: { projectId } }), t.prisma.sitePhoto360Pin.count({ where: { projectId } }), t.prisma.completionItem.count({ where: { projectId } })]);
    const before = await count();
    store.value!.daNap = store.value!.daNap.filter((u) => !u.startsWith('ho-so-ky-thuat:'));
    const again = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 300_000 }, store);
    expect(again.dangDo).toEqual([`ho-so-ky-thuat:${CODE}`]);
    expect(await count()).toEqual(before);
  }, 300_000);
});
