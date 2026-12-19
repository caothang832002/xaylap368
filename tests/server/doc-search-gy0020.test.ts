// GY-0020 (phiếu góp ý; docs/61 mục 4.8, 4.11; PL-17, PL-18 CHUA-DOI-CHIEU): trang Tìm hồ sơ, gõ "bien ban nghiem thu" ra 0 kết quả.
// - Tài liệu kho CHƯA GẮN LOẠI nhưng tên, trích yếu, tên tệp hoặc đầu trang 1 ghi "biên bản nghiệm thu" phải ra; loại khác thì không.
// - Biên bản lập ở mục Nghiệm thu (M3) ra ở mục `bienBanNghiemThu`, đúng phạm vi dự án của người tìm, không có tiền.
// Dữ liệu đều giả lập.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { foldVietnamese } from '../../app/server/src/doc-store/text-extract/extractors.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

interface Body {
  tong: number;
  thongBao: string | null;
  boLocDaHieu: string[];
  ketQua: { taiLieuId: string; loai: string | null }[];
  bienBanNghiemThu?: { tong: number; muc: { id: string; so: string; phienBan: number; ngay: string; trangThai: string; hangMuc: string | null; duAn: { id: string } }[] };
}

describe.skipIf(!hasDatabase)('GY-0020: tìm "biên bản nghiệm thu" trong hồ sơ (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let siteA: TestUser;
  let siteB: TestUser;
  let outsider: TestUser;
  let projectA: string;
  let projectB: string;
  let emptyProject: string;
  let siteEmpty: TestUser;
  const docs: Record<string, string> = {};
  const records: Record<string, string> = {};

  const put = async (projectId: string, folderId: string, fileName: string, fields: Record<string, string>, pages: string[] = []) => {
    const res = await api(t.app, admin).upload(`/du-an/${projectId}/ho-so/tai-lieu`, Buffer.from(`%PDF-1.4\n${randomUUID()}\n%%EOF`), fileName, { thuMucId: folderId, ...fields });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const id = res.body.id as string;
    if (pages.length) {
      const version = await t.prisma.projectDocumentVersion.findFirstOrThrow({ where: { documentId: id } });
      const file = await t.prisma.attachment.findFirstOrThrow({ where: { entityType: 'ProjectDocumentVersion', entityId: version.id } });
      await t.prisma.fileTextPage.createMany({ data: pages.map((text, i) => ({ attachmentId: file.id, pageNumber: i + 1, text, textFolded: foldVietnamese(text) })) });
    }
    return id;
  };
  const ask = async (user: TestUser, cauHoi: string, extra: Record<string, unknown> = {}) => {
    const res = await api(t.app, user).post('/kho-ho-so/tim-bang-loi', { cauHoi, soDong: 50, ...extra });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as Body;
  };
  const recordIds = (body: Body) => (body.bienBanNghiemThu?.muc ?? []).map((row) => row.id).sort();
  const docIds = (body: Body) => body.ketQua.map((hit) => hit.taiLieuId);

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    projectA = await createProject(t.prisma, `Cầu Khe Sậy ${uniq('a')}`);
    projectB = await createProject(t.prisma, `Đường Đồi Chè ${uniq('b')}`);
    emptyProject = await createProject(t.prisma, `Kè Bãi Dâu ${uniq('c')}`);
    siteA = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    siteB = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectB }]);
    siteEmpty = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: emptyProject }]);
    outsider = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId: projectA }]);
    await t.prisma.user.update({ where: { id: outsider.id }, data: { external: true } });

    const folder = await t.prisma.projectFolder.create({ data: { projectId: projectA, scope: 'DU_AN', name: 'Hồ sơ giả lập' } });
    docs.typed = await put(projectA, folder.id, 'a.pdf', { ten: 'Tài liệu giả lập 1', loai: 'BIEN_BAN_NGHIEM_THU' });
    docs.byName = await put(projectA, folder.id, 'b.pdf', { ten: 'Biên bản nghiệm thu ván khuôn' });
    docs.byFile = await put(projectA, folder.id, 'BBNT_dot-2.pdf', { ten: 'Tài liệu giả lập 2' });
    docs.byTitle = await put(projectA, folder.id, 'scan-01.pdf', { ten: 'Bản quét 01' }, ['CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\nBIÊN BẢN NGHIỆM THU CÔNG VIỆC (giả lập)']);
    // Chỉ nhắc tới ở trang sau, hoặc đã gắn loại khác: không tính là biên bản nghiệm thu.
    docs.mention = await put(projectA, folder.id, 'cong-van.pdf', { ten: 'Thư nhắc việc' }, ['Kính gửi ban quản lý (giả lập)', 'Gửi kèm biên bản nghiệm thu.']);
    docs.otherType = await put(projectA, folder.id, 'bao-cao.pdf', { ten: 'Báo cáo về biên bản nghiệm thu', loai: 'BAO_CAO' });

    const wbs = await t.prisma.wbsNode.create({ data: { projectId: projectA, code: 'T5', name: 'Trụ T5', kind: 'TRU' } });
    const contractOf = async (projectId: string) => {
      const [owner, self] = await Promise.all(['Chủ đầu tư giả lập GY-0020', 'Nhà thầu giả lập GY-0020'].map((name) => t.prisma.partner.create({ data: { code: uniq('DT'), name: uniq(name) } })));
      const day = new Date('2026-01-05T00:00:00.000Z');
      return t.prisma.contract.create({ data: { projectId, direction: 'NHAN_THAU', number: uniq('HD-GY20'), signedDate: day, effectiveDate: day, partyAId: owner.id, partyBId: self.id, value: 1_000_000_000n } });
    };
    const contractA = await contractOf(projectA);
    const contractB = await contractOf(projectB);
    const part = await t.prisma.contractPart.create({ data: { projectId: projectA, contractId: contractA.id, code: 'P1', name: 'Phần giả lập', priceType: 'DON_GIA_CO_DINH' } });
    const version = await t.prisma.contractVersion.create({ data: { projectId: projectA, contractId: contractA.id, seq: 0, kind: 'GOC', value: 1_000_000_000n, status: 'HIEU_LUC', effectiveDate: new Date('2026-01-05') } });
    const lineKey = randomUUID();
    await t.prisma.boqLine.create({ data: { projectId: projectA, contractId: contractA.id, versionId: version.id, partId: part.id, lineKey, description: 'Cọc khoan nhồi D1200', unit: 'm', quantity: '100', unitPrice: 7_654_321n, amount: 765_432_100n, isSubcontract: false } });
    const record = async (projectId: string, contractId: string, number: string, date: string, patch: Record<string, unknown> = {}) =>
      (await t.prisma.acceptanceRecord.create({ data: { projectId, contractId, type: 'CONG_VIEC', number, date: new Date(`${date}T00:00:00.000Z`), authorId: siteA.id, status: 'DA_KY', conclusion: 'DAT', signedAt: new Date(), ...patch } as never })).id;
    records.pile = await record(projectA, contractA.id, 'BB-01', '2026-09-30', { wbsNodeId: wbs.id, lines: { create: [{ projectId: projectA, boqLineKey: lineKey, quantity: '10' }] } });
    records.old = await record(projectA, contractA.id, 'BB-02', '2026-10-01', { location: 'Mố M1' });
    records.fixed = await record(projectA, contractA.id, 'BB-02', '2026-10-01', { location: 'Mố M1', version: 2, previousVersionId: records.old });
    records.waiting = await record(projectA, contractA.id, 'BB-03', '2026-10-31', { status: 'CHO_KY', signedAt: null });
    records.cancelled = await record(projectA, contractA.id, 'BB-04', '2026-10-05', { status: 'HUY', cancelledAt: new Date(), cancelReason: 'Giả lập' });
    records.otherProject = await record(projectB, contractB.id, 'BB-01', '2026-09-30');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('gõ không dấu "bien ban nghiem thu": ra tài liệu đã gắn loại, tài liệu chưa gắn loại đúng tên, và biên bản ở mục Nghiệm thu', async () => {
    const body = await ask(siteA, 'bien ban nghiem thu');
    expect(body.boLocDaHieu).toEqual(['Loại: biên bản nghiệm thu']);
    expect(docIds(body)).toEqual(expect.arrayContaining([docs.typed, docs.byName, docs.byFile, docs.byTitle]));
    expect(docIds(body)).not.toContain(docs.mention);
    expect(docIds(body)).not.toContain(docs.otherType);
    expect(body.tong).toBe(body.ketQua.length);
    // Bỏ bản đã hủy, bản đã có phiên bản sau được ký.
    expect(recordIds(body)).toEqual([records.pile, records.fixed, records.waiting].sort());
    expect(body.bienBanNghiemThu!.tong).toBe(3);
    expect(body.bienBanNghiemThu!.muc[0]).toMatchObject({ id: records.waiting, so: 'BB-03', ngay: '2026-10-31', trangThai: 'CHO_KY' });
    expect(JSON.stringify(body.bienBanNghiemThu)).not.toMatch(/7654321|765432100/);
    expect(recordIds(await ask(siteA, 'biên bản nghiệm thu'))).toEqual(recordIds(body));
  });

  it('đúng phạm vi dự án: người dự án B chỉ thấy biên bản dự án B; tài khoản ngoài bị chặn; chỉ trang 1 có mục này', async () => {
    const b = await ask(siteB, 'bien ban nghiem thu');
    expect(recordIds(b)).toEqual([records.otherProject]);
    expect(b.bienBanNghiemThu!.tong).toBe(1);
    for (const id of Object.values(docs)) expect(docIds(b)).not.toContain(id);
    expect((await api(t.app, outsider).post('/kho-ho-so/tim-bang-loi', { cauHoi: 'bien ban nghiem thu' })).status).toBe(403);
    expect((await ask(siteA, 'bien ban nghiem thu', { trang: 2 })).bienBanNghiemThu).toBeUndefined();
  });

  it('lọc theo hạng mục, công việc, thời gian, số biên bản', async () => {
    expect(recordIds(await ask(siteA, 'bien ban nghiem thu coc tru T5'))).toEqual([records.pile]);
    // Biên trên của khoảng ngày tính cả ngày cuối tháng.
    expect(recordIds(await ask(siteA, 'biên bản nghiệm thu tháng 9 năm 2026'))).toEqual([records.pile]);
    expect(recordIds(await ask(siteA, 'biên bản nghiệm thu tháng 10 năm 2026'))).toEqual([records.fixed, records.waiting].sort());
    expect(recordIds(await ask(siteA, 'BB-03'))).toEqual([records.waiting]);
  });

  it('lọc loại hồ sơ khác thì không có mục biên bản nghiệm thu; chỉ có biên bản ở mục Nghiệm thu thì không báo "không tìm thấy"', async () => {
    expect((await ask(siteA, 'quyết định')).bienBanNghiemThu).toBeUndefined();
    const only = await ask(siteA, 'bien ban nghiem thu coc tru T5');
    expect(only.tong).toBe(0);
    expect(only.thongBao).toBeNull();
    const none = await ask(siteEmpty, `bien ban nghiem thu ${uniq('khongco').replace('-', '')}`);
    expect(none).toMatchObject({ tong: 0, bienBanNghiemThu: { tong: 0, muc: [] } });
    expect(none.thongBao).toMatch(/Không tìm thấy hồ sơ phù hợp/);
  });
});
