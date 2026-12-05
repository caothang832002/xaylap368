// M28-2d (docs/61 mục 3.2, 4.4; mục 7 số 9 — PL-73 CHUA-DOI-CHIEU): mốc kết thúc hợp đồng cho thời hạn lưu nhóm KET_THUC_HOP_DONG.
// Gắn tài liệu hồ sơ dự án với hợp đồng cùng dự án, ngày kết thúc/thanh lý hợp đồng (cần quyền sửa hợp đồng, ghi vết), tính lại hạn lưu
// khi ghi hoặc xóa ngày kết thúc (cùng cách syncProjectEnd của M28-2c). Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RETENTION_KEY } from '../../app/server/src/doc-store/config.js';
import { computeRetentionUntil, recomputeDocumentRetention, syncContractEnd } from '../../app/server/src/doc-store/lifecycle.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const pdf = (text: string) => Buffer.from(`%PDF-1.4\n${text}-${uniq('x')}\n%%EOF`);
const day = (text: string) => new Date(`${text}T00:00:00.000Z`);

describe('M28-2d: mốc KET_THUC_HOP_DONG (hàm thuần)', () => {
  const group = { ma: 'HD', ten: 'Hồ sơ hợp đồng giả lập', soNam: 5, vinhVien: false, mocTinh: 'KET_THUC_HOP_DONG' as const, canCu: null };
  const anchors = { documentDate: day('2026-03-01'), issuedAt: day('2026-03-02') };

  it('docs/61 mục 4.4 (PL-73): hợp đồng chưa kết thúc → trống; đã kết thúc → ngày kết thúc + số năm; nhóm để trống số năm → không đến hạn', () => {
    expect(computeRetentionUntil(group, anchors)).toBeNull();
    expect(computeRetentionUntil(group, { ...anchors, contractEndedAt: null })).toBeNull();
    expect(computeRetentionUntil(group, { ...anchors, contractEndedAt: day('2027-02-28') })?.toISOString().slice(0, 10)).toBe('2032-02-28');
    // Ngày kết thúc dự án không thay cho mốc hợp đồng.
    expect(computeRetentionUntil(group, { ...anchors, projectEndedAt: day('2027-02-28') })).toBeNull();
    expect(computeRetentionUntil({ ...group, soNam: null }, { ...anchors, contractEndedAt: day('2027-02-28') })).toBeNull();
    expect(computeRetentionUntil({ ...group, vinhVien: true }, { ...anchors, contractEndedAt: day('2027-02-28') })).toBeNull();
  });
});

interface DocView { id: string; hopDongId: string | null }

describe.skipIf(!hasDatabase)('M28-2d: gắn hợp đồng, ngày kết thúc hợp đồng, tính lại hạn lưu (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let director: TestUser;
  let viewer: TestUser;
  let projectId: string;
  let otherProjectId: string;
  let contractId: string;
  let otherContractId: string;
  let legalFolder: string;
  let groupCode: string;
  let db: TestApp['prisma'];

  const upload = (user: TestUser, name: string, fields: Record<string, string> = {}) =>
    api(t.app, user).upload(`/du-an/${projectId}/ho-so/tai-lieu`, pdf(name), `${name}.pdf`, { thuMucId: legalFolder, ten: name, ...fields });

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    const project = await api(t.app, admin).post('/du-an', { ma: uniq('DA'), ten: 'Dự án giả lập M28-2d' });
    expect(project.status).toBe(201);
    projectId = project.body.id as string;
    otherProjectId = (await api(t.app, admin).post('/du-an', { ma: uniq('DA'), ten: 'Dự án khác giả lập M28-2d' })).body.id as string;
    viewer = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]); // không có HOP_DONG_SUA
    const investor = await t.prisma.partner.create({ data: { code: uniq('CDT'), name: 'Chủ đầu tư giả lập M28-2d', roles: ['CHU_DAU_TU'] } });
    const self = await t.prisma.partner.create({ data: { code: uniq('368'), name: 'Pháp nhân 368 giả lập M28-2d', roles: ['THANH_VIEN_LIEN_DANH'], isInternal: true } });
    const make = (pid: string) => t.prisma.contract.create({
      data: { projectId: pid, direction: 'NHAN_THAU', number: uniq('HD-M28-2d'), signedDate: day('2025-01-10'), effectiveDate: day('2025-01-10'), partyAId: investor.id, partyBId: self.id, value: 1_000_000_000n },
    });
    contractId = (await make(projectId)).id;
    otherContractId = (await make(otherProjectId)).id;
    const tree = (await api(t.app, director).get(`/du-an/${projectId}/ho-so/thu-muc`)).body as { id: string; maMau: string | null }[];
    legalFolder = tree.find((folder) => folder.maMau === '01')!.id;

    // Nhóm thời hạn có số năm chỉ trong bài này (không sửa cấu hình chung đang dùng ở bài khác chạy song song).
    groupCode = uniq('HD').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40);
    const groups = { nhom: [{ ma: groupCode, ten: 'Hồ sơ hợp đồng giả lập', soNam: 2, vinhVien: false, mocTinh: 'KET_THUC_HOP_DONG', canCu: null }] };
    db = new Proxy(t.prisma, {
      get(target, prop, receiver) {
        if (prop === 'appSetting') {
          return { findUnique: async (args: { where: { key: string } }) => (args.where.key === RETENTION_KEY ? { value: groups } : target.appSetting.findUnique(args)) };
        }
        return Reflect.get(target, prop, receiver);
      },
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('docs/61 mục 4.4 (M28-2d): tải lên gắn hợp đồng cùng dự án; hợp đồng dự án khác bị từ chối; sửa mô tả đổi hoặc bỏ hợp đồng có ghi vết', async () => {
    const res = await upload(director, 'hop-dong-goc', { hopDongId: contractId });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const doc = res.body as DocView;
    expect(doc.hopDongId).toBe(contractId);
    expect((await t.prisma.projectDocument.findUniqueOrThrow({ where: { id: doc.id } })).contractId).toBe(contractId);

    const wrong = await upload(director, 'hop-dong-sai', { hopDongId: otherContractId });
    expect(wrong.status).toBe(400);
    expect(String(wrong.body.message)).toMatch(/không thuộc dự án/);

    const cleared = await api(t.app, director).patch(`/du-an/${projectId}/ho-so/tai-lieu/${doc.id}`, { hopDongId: null });
    expect(cleared.status, JSON.stringify(cleared.body)).toBe(200);
    expect((cleared.body as DocView).hopDongId).toBeNull();
    const wrongPatch = await api(t.app, director).patch(`/du-an/${projectId}/ho-so/tai-lieu/${doc.id}`, { hopDongId: otherContractId });
    expect(wrongPatch.status).toBe(400);
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'ProjectDocument', entityId: doc.id, action: 'SUA' }, orderBy: { at: 'desc' } });
    expect(audit?.before).toEqual({ hopDongId: contractId });
  });

  it('docs/61 mục 4.4 (PL-73): ngày kết thúc hợp đồng cần quyền sửa hợp đồng, không trước ngày ký, có ghi vết; ghi và xóa ngày thì tính lại hạn lưu nhóm KET_THUC_HOP_DONG', async () => {
    const res = await upload(director, 'thanh-ly-hop-dong', { hopDongId: contractId });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const docId = (res.body as DocView).id;
    await t.prisma.projectDocument.update({ where: { id: docId }, data: { issuedAt: day('2025-03-02'), documentDate: day('2025-03-01'), retentionGroup: groupCode } });

    // Quyền: người không có HOP_DONG_SUA ở dự án không ghi được.
    const denied = await api(t.app, viewer).post(`/hop-dong/${contractId}/ket-thuc`, { ngayKetThuc: '2025-12-31' });
    expect([403, 404]).toContain(denied.status);
    const early = await api(t.app, admin).post(`/hop-dong/${contractId}/ket-thuc`, { ngayKetThuc: '2024-12-31' });
    expect(early.status).toBe(400);

    // Qua API: ghi ngày kết thúc, có nhật ký.
    const ended = await api(t.app, admin).post(`/hop-dong/${contractId}/ket-thuc`, { ngayKetThuc: '2025-12-31', lyDo: 'Đã ký biên bản thanh lý (giả lập)' });
    expect(ended.status, JSON.stringify(ended.body)).toBe(201);
    expect(ended.body.daDoi).toBe(true);
    expect(String(ended.body.ngayKetThuc).slice(0, 10)).toBe('2025-12-31');
    expect((await t.prisma.contract.findUniqueOrThrow({ where: { id: contractId } })).endedAt?.toISOString().slice(0, 10)).toBe('2025-12-31');
    expect(await t.prisma.auditLog.count({ where: { entityType: 'Contract', entityId: contractId, action: 'KET_THUC_HOP_DONG' } })).toBe(1);
    const shown = await api(t.app, admin).get(`/hop-dong/${contractId}`);
    expect(String(shown.body.endedAt).slice(0, 10)).toBe('2025-12-31');

    // Tính lại theo nhóm có số năm: ngày kết thúc + 2 năm. Gọi lại cùng ngày → không đổi, không ghi vết thêm.
    const sync = await syncContractEnd(db, contractId, day('2025-12-31'), admin.id, null);
    expect(sync.changed).toBe(false);
    expect(sync.recomputed).toBe(1);
    expect((await t.prisma.projectDocument.findUniqueOrThrow({ where: { id: docId } })).retentionUntil?.toISOString().slice(0, 10)).toBe('2027-12-31');
    expect((await syncContractEnd(db, contractId, day('2025-12-31'), admin.id, null)).recomputed).toBe(0);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'Contract', entityId: contractId, action: 'KET_THUC_HOP_DONG' } })).toBe(1);

    // Đến hạn rồi bỏ ngày kết thúc (hợp đồng chưa thanh lý): hạn trống, tài liệu đến hạn về KHONG; tài liệu không bị xóa.
    await t.prisma.projectDocument.update({ where: { id: docId }, data: { disposalStatus: 'DEN_HAN' } });
    const reopened = await syncContractEnd(db, contractId, null, admin.id, 'Nhập nhầm ngày (giả lập)');
    expect(reopened.changed).toBe(true);
    const back = await t.prisma.projectDocument.findUniqueOrThrow({ where: { id: docId } });
    expect(back.retentionUntil).toBeNull();
    expect(back.disposalStatus).toBe('KHONG');
    expect(back.status).not.toBe('HUY');
    expect(await t.prisma.auditLog.count({ where: { entityType: 'Contract', entityId: contractId, action: 'BO_KET_THUC_HOP_DONG' } })).toBe(1);
    expect((await t.prisma.contract.findUniqueOrThrow({ where: { id: contractId } })).endedAt).toBeNull();

    // Tài liệu đã trong đề nghị hủy giữ nguyên trạng thái khi tính lại.
    await t.prisma.projectDocument.update({ where: { id: docId }, data: { disposalStatus: 'DE_NGHI_HUY' } });
    await syncContractEnd(db, contractId, day('2020-01-31'), admin.id, null);
    const kept = await t.prisma.projectDocument.findUniqueOrThrow({ where: { id: docId } });
    expect(kept.disposalStatus).toBe('DE_NGHI_HUY');
    expect(kept.retentionUntil?.toISOString().slice(0, 10)).toBe('2022-01-31');
  });

  it('docs/61 mục 4.4 (M28-2d): đổi hợp đồng gắn của tài liệu đã ban hành thì tính lại hạn lưu theo hợp đồng mới; nhóm để trống số năm không bao giờ đến hạn', async () => {
    const first = await t.prisma.contract.findUniqueOrThrow({ where: { id: contractId } });
    const second = await t.prisma.contract.create({
      data: { projectId, direction: 'NHAN_THAU', number: uniq('HD-M28-2d-b'), signedDate: day('2024-01-10'), partyAId: first.partyAId, partyBId: first.partyBId, value: 1n, endedAt: day('2024-06-30') },
    });
    const res = await upload(director, 'phu-luc-hop-dong');
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const docId = (res.body as DocView).id;
    await t.prisma.projectDocument.update({ where: { id: docId }, data: { issuedAt: day('2024-03-02'), retentionGroup: groupCode, contractId: second.id } });
    expect(await recomputeDocumentRetention(db, docId)).toBe(true);
    expect((await t.prisma.projectDocument.findUniqueOrThrow({ where: { id: docId } })).retentionUntil?.toISOString().slice(0, 10)).toBe('2026-06-30');
    // Bỏ gắn hợp đồng → hạn trống.
    await t.prisma.projectDocument.update({ where: { id: docId }, data: { contractId: null } });
    expect(await recomputeDocumentRetention(db, docId)).toBe(true);
    expect((await t.prisma.projectDocument.findUniqueOrThrow({ where: { id: docId } })).retentionUntil).toBeNull();
    // Cấu hình chung (nhóm chưa có số năm): không có tài liệu nào được tính hạn.
    await t.prisma.projectDocument.update({ where: { id: docId }, data: { contractId: second.id } });
    expect(await recomputeDocumentRetention(t.prisma, docId)).toBe(false);
    expect((await t.prisma.projectDocument.findUniqueOrThrow({ where: { id: docId } })).retentionUntil).toBeNull();
  });
});
