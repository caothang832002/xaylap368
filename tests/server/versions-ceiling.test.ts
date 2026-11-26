// CON-03, docs/40 mục 3 và 4.3 — phiên bản, phụ lục, trần thanh toán.
// Mục 8: bài 2 (CON-03 trần theo phụ lục), bài 13 (hủy phụ lục, ký lùi ngày có kỳ đã chốt), bài 14 (BOQ theo phiên bản).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

describe.skipIf(!hasDatabase)('CON-03: phiên bản, phụ lục, trần thanh toán', () => {
  let t: TestApp;
  let projectId: string;
  let editor: TestUser;
  let director: TestUser;
  let contract: ContractFixture;
  let lineKeyPier: string;

  const tran = async (ngay: string) => (await api(t.app, editor).get(`/hop-dong/${contract.id}/tran?ngay=${ngay}`).expect(200)).body.tran;

  /** Lập phụ lục, trình ký và (nếu cần) đưa vào hiệu lực qua API, đúng luồng duyệt. */
  async function amendment(body: object, activate?: object): Promise<{ id: string; canhBao: string[] }> {
    const created = await api(t.app, editor).post(`/hop-dong/${contract.id}/phu-luc`, body);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    await api(t.app, editor).post(`/phien-ban/${created.body.id}/trinh-ky`).expect(201);
    if (!activate) return { id: created.body.id as string, canhBao: [] };
    const res = await api(t.app, director).post(`/phien-ban/${created.body.id}/hieu-luc`, activate);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as { id: string; canhBao: string[] };
  }

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    contract = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU',
      so: 'HĐ-CAU-01',
      ngayKy: '2026-08-01',
      benGiaoId: investor.id,
      benNhanId: self.id,
      giaTri: '10000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const original = contract.versions[0];
    const part = contract.parts[0];
    const add = (body: object) => api(t.app, editor).post(`/phien-ban/${original.id}/boq`, { phanId: part.id, ...body }).expect(201);
    lineKeyPier = (await add({ maHieu: 'AF.11213', noiDung: 'Bê tông trụ T12', donVi: 'm3', khoiLuong: '100', donGia: '2000000' })).body.lineKey;
    await add({ maHieu: 'AF.61120', noiDung: 'Cốt thép trụ T12', donVi: 'tấn', khoiLuong: '10', donGia: '25000000' });

    // Bản gốc: trình ký rồi giám đốc dự án đưa vào hiệu lực.
    await api(t.app, editor).post(`/phien-ban/${original.id}/trinh-ky`).expect(201);
    await api(t.app, director).post(`/phien-ban/${original.id}/hieu-luc`, { ngayHieuLuc: '2026-08-01' }).expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('IAM-02: người lập phụ lục không tự đưa vào hiệu lực; chỉ huy trưởng không duyệt được', async () => {
    const both = await createUser(t.prisma, [
      { role: 'PHONG_HOP_DONG', projectId },
      { role: 'GIAM_DOC_DU_AN', projectId },
    ]);
    const created = await api(t.app, both).post(`/hop-dong/${contract.id}/phu-luc`, { so: 'PL-tu-duyet', giaTri: '1', ngayKy: '2026-08-02', ngayHieuLuc: '2026-08-02' }).expect(201);
    await api(t.app, both).post(`/phien-ban/${created.body.id}/trinh-ky`).expect(201);
    const self = await api(t.app, both).post(`/phien-ban/${created.body.id}/hieu-luc`).expect(403);
    expect(self.body.message).toMatch(/không được tự duyệt/);
    const cht = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    await api(t.app, cht).post(`/phien-ban/${created.body.id}/hieu-luc`).expect(403);
    await api(t.app, both).post(`/phien-ban/${created.body.id}/huy`, { lyDo: 'Lập thử' }).expect(201);
  });

  it('CON-03: phụ lục nháp không đổi trần; sau khi hiệu lực, trần mới đúng; truy được trần cũ', async () => {
    expect(await tran('2026-08-15')).toBe('10000000000');
    const draft = await amendment({ so: 'PL01', ngayKy: '2026-09-10', ngayHieuLuc: '2026-09-10', giaTri: '12000000000' });
    // NHAP rồi CHO_KY: trần không đổi.
    expect(await tran('2026-09-15')).toBe('10000000000');

    const res = await api(t.app, director).post(`/phien-ban/${draft.id}/hieu-luc`).expect(201);
    expect(res.body.canhBao).toEqual([]);
    expect(await tran('2026-09-15')).toBe('12000000000');
    // Trần cũ trước ngày hiệu lực của phụ lục vẫn truy được.
    expect(await tran('2026-09-09')).toBe('10000000000');
    expect(await tran('2026-07-31')).toBeNull();

    const history = (await api(t.app, editor).get(`/hop-dong/${contract.id}/tran/lich-su`).expect(200)).body;
    const pl01 = history.find((h: { so: string }) => h.so === 'PL01');
    expect(pl01).toMatchObject({ tranTruoc: '10000000000', tranSau: '12000000000' });
  });

  it('BOQ theo phiên bản: phụ lục đổi khối lượng một dòng, truy vấn tại ngày trước phụ lục vẫn ra khối lượng cũ', async () => {
    const draft = await amendment({ so: 'PL02', ngayKy: '2026-10-01', ngayHieuLuc: '2026-10-01', giaTri: '12100000000' });
    // Phụ lục chép đủ dòng, giữ lineKey; sửa trên bản chép.
    await api(t.app, editor).post(`/phien-ban/${draft.id}/trinh-ky`).expect(409); // đã trình ký trong amendment()
    const copied = await t.prisma.boqLine.findMany({ where: { versionId: draft.id } });
    expect(copied).toHaveLength(2);
    // Phiên bản đang CHO_KY: không sửa được; tạo lại phụ lục nháp để sửa.
    await api(t.app, editor).post(`/phien-ban/${draft.id}/huy`, { lyDo: 'Lập lại để sửa khối lượng' }).expect(201);

    const created = await api(t.app, editor).post(`/hop-dong/${contract.id}/phu-luc`, { so: 'PL02', ngayKy: '2026-10-01', ngayHieuLuc: '2026-10-01', giaTri: '12100000000' }).expect(201);
    const pier = await t.prisma.boqLine.findFirst({ where: { versionId: created.body.id, lineKey: lineKeyPier } });
    await api(t.app, editor).patch(`/boq/${pier!.id}`, { khoiLuong: '150' }).expect(200);
    await api(t.app, editor).post(`/phien-ban/${created.body.id}/trinh-ky`).expect(201);
    await api(t.app, director).post(`/phien-ban/${created.body.id}/hieu-luc`).expect(201);

    const qtyAt = async (ngay: string) => {
      const res = await api(t.app, editor).get(`/hop-dong/${contract.id}/boq?ngay=${ngay}`).expect(200);
      return res.body.dong.find((l: { lineKey: string }) => l.lineKey === lineKeyPier).quantity;
    };
    expect(await qtyAt('2026-09-30')).toBe('100');
    expect(await qtyAt('2026-10-01')).toBe('150');
    // Dòng của phiên bản cũ không bị sửa đè.
    const original = await t.prisma.boqLine.findFirst({ where: { versionId: contract.versions[0].id, lineKey: lineKeyPier } });
    expect(original!.quantity.toString()).toBe('100');
  });

  it('CON-03: hủy phụ lục đã hiệu lực thì trần quay về đúng phiên bản trước; có lưu vết', async () => {
    expect(await tran('2026-10-15')).toBe('12100000000');
    const pl02 = await t.prisma.contractVersion.findFirst({ where: { contractId: contract.id, number: 'PL02', status: 'HIEU_LUC' } });
    await api(t.app, director).post(`/phien-ban/${pl02!.id}/huy`, { lyDo: 'Chủ đầu tư rút phụ lục' }).expect(400); // thiếu văn bản
    await api(t.app, editor).post(`/phien-ban/${pl02!.id}/huy`, { lyDo: 'x', vanBan: 'y' }).expect(403); // cần quyền duyệt
    const cancelled = await api(t.app, director)
      .post(`/phien-ban/${pl02!.id}/huy`, { lyDo: 'Chủ đầu tư rút phụ lục', vanBan: 'Văn bản giả lập số 15/CV' })
      .expect(201);
    expect(cancelled.body.status).toBe('HUY');
    expect(await tran('2026-10-15')).toBe('12000000000');
    const still = await t.prisma.contractVersion.findUnique({ where: { id: pl02!.id } });
    expect(still).toMatchObject({ status: 'HUY', cancelledDocument: 'Văn bản giả lập số 15/CV' }); // không xóa bản ghi
    const audit = await t.prisma.auditLog.findMany({ where: { entityId: pl02!.id, action: 'HUY' } });
    expect(audit).toHaveLength(1);
  });

  it('CON-03: phụ lục ký lùi ngày có kỳ đã chốt thì cảnh báo, không sửa kỳ cũ', async () => {
    const period = await t.prisma.paymentPeriod.create({
      data: {
        projectId,
        contractId: contract.id,
        periodNo: 1,
        fromDate: new Date('2026-11-01T00:00:00Z'),
        toDate: new Date('2026-11-30T00:00:00Z'),
        lockedAt: new Date('2026-12-05T00:00:00Z'),
      },
    });
    const res = await amendment(
      { so: 'PL03', ngayKy: '2026-12-10', ngayHieuLuc: '2026-11-15', giaTri: '12500000000' },
      {},
    );
    expect(res.canhBao.join(' ')).toMatch(/ký lùi ngày/);
    expect(res.canhBao.join(' ')).toMatch(/Kỳ 1 đã chốt.*cần điều chỉnh ở kỳ sau/);
    // Kỳ cũ giữ nguyên; có ghi nhận cần điều chỉnh cho M4.
    const after = await t.prisma.paymentPeriod.findUnique({ where: { id: period.id } });
    expect(after).toEqual(period);
    const pending = await t.prisma.pendingAdjustment.findMany({ where: { periodId: period.id } });
    expect(pending).toHaveLength(1);
    expect(await tran('2026-11-20')).toBe('12500000000');
  });
});
