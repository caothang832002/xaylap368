// GD-22a: cộng tác giả lập cho các mục demo còn trống — tin nhắn (nhóm lãnh đạo công ty, nhóm ban chỉ huy, một-một), chuyển giao việc
// (lô tạm thời khi kỹ thuật nghỉ phép, lô trả lại), sổ nội bộ (bản ghi biểu mẫu GL-8d khi dự án chưa có). Phần tính chạy không cần cơ sở
// dữ liệu; phần nạp qua API chạy trên PostgreSQL với tệp thu gọn. Mọi số liệu là giả lập (data/gia-lap).
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { COLLAB_COMPANY_UNIT, companyGroupName, siteGroupName, stableMessageId } from '../../app/server/src/seed/fake-company-collab.js';
import { companyUnits, lateUnits, loadCompanyStep, memoryProgressStore, moneyProjects } from '../../app/server/src/seed/fake-company-loader.js';
import { OFFICE_FORM_CODES, officeFormCode } from '../../app/server/src/seed/fake-company-office.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));

describe('GD-22a: cộng tác giả lập — phần tính', () => {
  it('phần toàn công ty đứng trước, rồi mỗi dự án có phần tiền một phần cong-tac, nối sau cùng (sau GL-8e)', () => {
    const units = companyUnits(full);
    const collab = units.filter((u) => u.startsWith('cong-tac:'));
    expect(collab).toEqual([COLLAB_COMPANY_UNIT, ...moneyProjects(full).map((p: Json) => `cong-tac:${p.ma}`)]);
    expect(lateUnits(units)).toEqual(expect.arrayContaining(collab));
    expect(units.indexOf(COLLAB_COMPANY_UNIT)).toBeGreaterThan(units.lastIndexOf(units.find((u) => u.startsWith('tai-chinh:'))!));
  });

  it('mã tin nhắn cố định theo khóa, đúng dạng UUID; tên nhóm có chữ giả lập', () => {
    expect(stableMessageId('a')).toBe(stableMessageId('a'));
    expect(stableMessageId('a')).not.toBe(stableMessageId('b'));
    expect(stableMessageId('GLC-NA-01:nhom:0')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(siteGroupName('GLC-NA-01', '')).toContain('(giả lập)');
    expect(companyGroupName('')).toContain('(giả lập)');
  });
});

const CODE = 'GLC-NA-01';
/** Tệp thu gọn: một dự án có phần tiền và một dự án đã hoàn thành (như bài GL-8d). */
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => [CODE, 'GLC-NA-05'].includes(p.ma)) };

describe.skipIf(!hasDatabase)('GD-22a: nạp cộng tác qua API (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gd22a')}`;
  const store = memoryProgressStore();
  const opts = () => ({ today: new Date(), suffix, password, budgetMs: 1_500_000 });
  const projectOf = () => t.prisma.project.findUniqueOrThrow({ where: { code: `${CODE}${suffix}` } });
  const userOf = (tenDangNhap: string) => t.prisma.user.findUniqueOrThrow({ where: { username: `${tenDangNhap}${suffix}` } });
  const actorName = (role: string) => data.nguoiDung.find((u: Json) => u.vaiTro === role && !u.taiKhoanNgoai && (u.duAn ?? []).includes(CODE)).tenDangNhap as string;
  const counts = async () => {
    const project = await projectOf();
    const engineer = await userOf(actorName('KY_THUAT_HIEN_TRUONG'));
    return Promise.all([
      t.prisma.chatConversation.count({ where: { name: { in: [siteGroupName(CODE, suffix), companyGroupName(suffix)] } } }),
      t.prisma.chatMessage.count({ where: { conversation: { name: { in: [siteGroupName(CODE, suffix), companyGroupName(suffix)] } } } }),
      t.prisma.workTaskTransferBatch.count({ where: { sourceUserId: engineer.id } }),
      t.prisma.internalFormEntry.count({ where: { projectId: project.id } }),
    ]);
  };

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-ct');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    // Như máy chạy thử: phần văn phòng của dự án đã "nạp" trước khi có biểu mẫu công ty, nên dự án chưa có bản ghi sổ nội bộ; phần cộng
    // tác bổ sung. Phần tài chính GL-8e có bài riêng (fake-company-finance.test.ts) và khóa kỳ quản trị toàn công ty nên bỏ qua.
    store.value = { daNap: [`van-phong:${CODE}`, ...companyUnits(data).filter((u) => u.startsWith('tai-chinh:'))], dangDo: [], dangLam: null };
    const r = await loadCompanyStep(client, adminToken, data, opts(), store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
    expect(store.value!.daNap).toEqual(expect.arrayContaining([COLLAB_COMPANY_UNIT, `cong-tac:${CODE}`]));
  }, 1_500_000);

  afterAll(async () => {
    await t?.close();
  });

  it('tin nhắn: nhóm lãnh đạo công ty và nhóm ban chỉ huy dự án có tin; giám đốc thấy cả hai trong danh sách trò chuyện', async () => {
    const project = await projectOf();
    const site = await t.prisma.chatConversation.findFirstOrThrow({ where: { name: siteGroupName(CODE, suffix) } });
    expect(site.projectId).toBe(project.id);
    expect(await t.prisma.chatMessage.count({ where: { conversationId: site.id, kind: 'VAN_BAN' } })).toBeGreaterThanOrEqual(5);
    const company = await t.prisma.chatConversation.findFirstOrThrow({ where: { name: companyGroupName(suffix) } });
    expect(await t.prisma.chatMessage.count({ where: { conversationId: company.id, kind: 'VAN_BAN' } })).toBeGreaterThanOrEqual(4);
    const bossToken = await client.login(`tgd.cty.gialap${suffix}`, password);
    const list = (await client.call('GET', '/lien-lac/cuoc-tro-chuyen', null, bossToken)) as Json;
    const names = (list.cuoc ?? []).map((x: Json) => x.ten);
    expect(names).toEqual(expect.arrayContaining([siteGroupName(CODE, suffix), companyGroupName(suffix)]));
    // Một-một chỉ huy trưởng – kỹ thuật.
    const manager = await userOf(actorName('CHI_HUY_TRUONG'));
    const direct = await t.prisma.chatConversation.findFirst({ where: { kind: 'MOT_MOT', members: { some: { userId: manager.id } } } });
    expect(direct).not.toBeNull();
  });

  it('chuyển giao việc: lô tạm thời khi kỹ thuật nghỉ phép (dự án đầu có thêm lô trả lại); giám đốc xem được qua API', async () => {
    const engineer = await userOf(actorName('KY_THUAT_HIEN_TRUONG'));
    const batches = await t.prisma.workTaskTransferBatch.findMany({ where: { sourceUserId: engineer.id }, include: { lines: true }, orderBy: { createdAt: 'asc' } });
    expect(batches.length).toBe(moneyProjects(data).findIndex((p: Json) => p.ma === CODE) % 3 === 0 ? 2 : 1);
    expect(batches[0]!.temporary).toBe(true);
    expect(batches[0]!.reason).toBe('NGHI_PHEP');
    expect(batches[0]!.lines.filter((l) => l.result === 'DA_CHUYEN')).toHaveLength(3);
    if (batches[1]) expect(batches[1].revertsBatchId).toBe(batches[0]!.id);
    const bossToken = await client.login(`tgd.cty.gialap${suffix}`, password);
    const list = (await client.call('GET', `/cong-viec/chuyen-giao?nguoiId=${engineer.id}`, null, bossToken)) as Json[];
    expect(list.length).toBe(batches.length);
  });

  it('sổ nội bộ: dự án chưa có bản ghi thì có sổ xe ra vào và phiếu đề nghị bảo hộ lao động', async () => {
    const project = await projectOf();
    const forms = await t.prisma.internalForm.findMany({ where: { code: { in: [officeFormCode(OFFICE_FORM_CODES.xe, suffix), officeFormCode(OFFICE_FORM_CODES.bhld, suffix)] } } });
    expect(forms).toHaveLength(2);
    for (const f of forms) expect(await t.prisma.internalFormEntry.count({ where: { projectId: project.id, formId: f.id } })).toBeGreaterThan(0);
  });

  it('chạy lại không nhân đôi: các phần cộng tác thành dở dang, số tin, lô, bản ghi giữ nguyên', async () => {
    const before = await counts();
    store.value!.daNap = store.value!.daNap.filter((u) => !u.startsWith('cong-tac:'));
    const again = await loadCompanyStep(client, adminToken, data, opts(), store);
    expect(again.dangDo).toEqual(expect.arrayContaining([COLLAB_COMPANY_UNIT, `cong-tac:${CODE}`]));
    expect(await counts()).toEqual(before);
  }, 300_000);
});
