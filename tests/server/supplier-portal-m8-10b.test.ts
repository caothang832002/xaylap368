// M8-10b (docs/58 mục G.3 "tải tệp báo giá", mục E.2): nhà cung cấp đính kèm tệp vào báo giá của chính mình (Attachment `Quotation`),
// xem lại và tải lại tệp mình đã gửi; không lấy được tệp của nhà cung cấp khác; phòng vật tư tải như cũ qua /tep/:id.
// Dữ liệu trong tệp này đều là giả lập.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SUPPLIER_QUOTATION_FILE_EXTENSIONS } from '../../app/server/src/external/supplier-portal.controller.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const PDF = Buffer.from('%PDF-1.4 Báo giá thép giả lập của nhà cung cấp A');

describe('M8-10b: loại tệp báo giá nhà cung cấp được gửi (hàm thuần)', () => {
  it('chỉ nhận PDF, ảnh, Excel, Word; không nhận tệp chạy được', () => {
    expect(SUPPLIER_QUOTATION_FILE_EXTENSIONS).toEqual(expect.arrayContaining(['.pdf', '.xlsx', '.jpg', '.docx']));
    for (const bad of ['.exe', '.js', '.html', '.bat']) expect(SUPPLIER_QUOTATION_FILE_EXTENSIONS as readonly string[]).not.toContain(bad);
  });
});

describe.skipIf(!hasDatabase)('M8-10b: nhà cung cấp tải tệp báo giá (PostgreSQL)', () => {
  let t: TestApp;
  let p1: string;
  let admin: TestUser;
  let supply: TestUser;
  let keeper: TestUser;
  let nccA: TestUser;
  let nccB: TestUser;
  let supA: string;
  let supB: string;
  let materialId: string;
  let rfqOpen: string;
  let rfqLate: string;
  let lineId: string;
  const PASSWORD = 'mat-khau-gia-lap-ncc-tep';

  const inviteAndLogin = async (partnerId: string): Promise<TestUser> => {
    const res = await api(t.app, admin).post('/tai-khoan-ngoai', { tenDangNhap: uniq('ncc'), hoTen: 'Nhà cung cấp giả lập', matKhau: PASSWORD, duAnId: p1, vaiTro: 'NHA_CUNG_CAP', doiTacId: partnerId });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const token = (await api(t.app).post('/dang-nhap', { tenDangNhap: res.body.username, matKhau: PASSWORD }).expect(200)).body.token;
    return { id: res.body.id, token };
  };
  const download = (user: TestUser, url: string) =>
    api(t.app, user).get(url).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });

  let seq = 0;
  const createRfq = async (invited: string[], deadline: Date) => {
    seq += 1;
    const r = await t.prisma.quotationRequest.create({
      data: {
        projectId: p1, seq, number: `YCBG-T${String(seq).padStart(3, '0')}`, date: new Date('2026-12-01T00:00:00.000Z'), deadline, status: 'DA_GUI',
        lines: { create: [{ projectId: p1, requisitionLineId: randomUUID(), materialId, quantity: '100', estimatedUnitCost: 900_000n, sortOrder: 0 }] },
        invites: { create: invited.map((supplierId) => ({ projectId: p1, supplierId, channel: 'CONG_NHA_CUNG_CAP' as const })) },
      },
      include: { lines: true },
    });
    return r;
  };
  const createQuotation = (requestId: string, requestLineId: string, supplierId: string) =>
    t.prisma.quotation.create({
      data: {
        requestId, projectId: p1, supplierId, receivedAt: new Date(), deliveryDays: 3, subtotal: 44_400_000n, vatAmount: 0n, total: 44_400_000n,
        lines: { create: [{ projectId: p1, requestLineId, unitCost: 444_000n, availableQuantity: '100', lineTotal: 44_400_000n }] },
      },
    });

  beforeAll(async () => {
    t = await createTestApp();
    p1 = await createProject(t.prisma, 'Dự án cầu giả lập (tệp báo giá)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: null }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId: p1 }]);
    supA = (await createPartner(t.prisma, 'Nhà cung cấp tệp giả lập A', ['NHA_CUNG_CAP'])).id;
    supB = (await createPartner(t.prisma, 'Nhà cung cấp tệp giả lập B', ['NHA_CUNG_CAP'])).id;
    materialId = (await t.prisma.material.create({ data: { code: uniq('VT'), name: 'Thép D20 giả lập', unit: 'kg' } })).id;
    nccA = await inviteAndLogin(supA);
    nccB = await inviteAndLogin(supB);
    const open = await createRfq([supA, supB], new Date(Date.now() + 5 * 86_400_000));
    rfqOpen = open.id;
    lineId = open.lines[0]!.id;
    const late = await createRfq([supA], new Date(Date.now() - 86_400_000));
    rfqLate = late.id;
    await createQuotation(rfqLate, late.lines[0]!.id, supA);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('G.3: nhà cung cấp đính kèm tệp vào báo giá của mình, thấy lại trong chi tiết và tải lại đúng nội dung; phòng vật tư tải như cũ', async () => {
    const body = { thoiGianGiaoNgay: 5, dong: [{ dongYeuCauId: lineId, donGia: '480000', soLuongCungCap: '100' }] };
    const sent = (await api(t.app, nccA).post(`/nha-cung-cap/yeu-cau-bao-gia/${rfqOpen}/bao-gia`, body).expect(201)).body;
    const quotationId = sent.baoGiaCuaToi[0].id as string;
    expect(sent.baoGiaCuaToi[0].tep).toEqual([]);

    const up = await api(t.app, nccA).upload(`/nha-cung-cap/bao-gia/${quotationId}/tep`, PDF, 'bao-gia-thep.pdf');
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect(up.body).toMatchObject({ tenTep: 'bao-gia-thep.pdf', kichThuoc: PDF.length, maBam: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(Object.keys(up.body)).not.toContain('storageKey');

    const detail = (await api(t.app, nccA).get(`/nha-cung-cap/yeu-cau-bao-gia/${rfqOpen}`).expect(200)).body;
    expect(detail.baoGiaCuaToi[0].tep).toEqual([expect.objectContaining({ id: up.body.id, tenTep: 'bao-gia-thep.pdf' })]);

    const file = await download(nccA, `/nha-cung-cap/bao-gia/${quotationId}/tep/${up.body.id}`).expect(200);
    expect(Buffer.compare(file.body as Buffer, PDF)).toBe(0);

    // Ghi vào sổ nhật ký thao tác như tệp đính kèm thường.
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'Quotation', entityId: quotationId, action: 'DINH_KEM_TEP' } });
    expect(audit?.userId).toBe(nccA.id);

    // Phòng vật tư: thấy và tải qua đường dẫn tệp chung như trước; thủ kho (không quyền xem giá, đơn mua) không thấy.
    const internalList = (await api(t.app, supply).get(`/tep?doiTuong=Quotation&doiTuongId=${quotationId}`).expect(200)).body;
    expect(internalList.map((f: { id: string }) => f.id)).toContain(up.body.id);
    const internal = await download(supply, `/tep/${up.body.id}`).expect(200);
    expect(Buffer.compare(internal.body as Buffer, PDF)).toBe(0);
    await api(t.app, keeper).get(`/tep/${up.body.id}`).expect(404);
  });

  it('G.3: không lấy được tệp của nhà cung cấp khác; không đính kèm vào báo giá của người khác; đường dẫn tệp chung vẫn đóng', async () => {
    const quotationA = await t.prisma.quotation.findFirstOrThrow({ where: { requestId: rfqOpen, supplierId: supA, isLatest: true } });
    const fileA = await t.prisma.attachment.findFirstOrThrow({ where: { entityType: 'Quotation', entityId: quotationA.id } });

    // Nhà cung cấp B: không đọc được báo giá A, không tải được tệp A (404 như không có), không đính kèm vào báo giá A.
    await api(t.app, nccB).get(`/nha-cung-cap/bao-gia/${quotationA.id}/tep/${fileA.id}`).expect(404);
    expect((await api(t.app, nccB).upload(`/nha-cung-cap/bao-gia/${quotationA.id}/tep`, PDF, 'chen.pdf')).status).toBe(404);
    const quotationB = await createQuotation(rfqOpen, (await t.prisma.quotationRequestLine.findFirstOrThrow({ where: { requestId: rfqOpen } })).id, supB);
    // B mượn báo giá của mình để lấy tệp của A: tệp không thuộc báo giá đó → 404.
    await api(t.app, nccB).get(`/nha-cung-cap/bao-gia/${quotationB.id}/tep/${fileA.id}`).expect(404);
    const detailB = (await api(t.app, nccB).get(`/nha-cung-cap/yeu-cau-bao-gia/${rfqOpen}`).expect(200)).body;
    expect(JSON.stringify(detailB)).not.toContain(fileA.id);
    expect(JSON.stringify(detailB)).not.toContain('bao-gia-thep.pdf');

    // Nhà cung cấp A cũng không đính kèm vào báo giá của B.
    expect((await api(t.app, nccA).upload(`/nha-cung-cap/bao-gia/${quotationB.id}/tep`, PDF, 'chen.pdf')).status).toBe(404);
    // Đường dẫn tệp chung vẫn đóng với tài khoản nhà cung cấp (đọc lẫn ghi).
    expect((await api(t.app, nccA).get(`/tep/${fileA.id}`)).status).toBe(403);
    expect((await api(t.app, nccA).upload('/tep', PDF, 'x.pdf', { doiTuong: 'Quotation', doiTuongId: quotationA.id })).status).toBe(403);
    // Người trong công ty không dùng đường dẫn cổng.
    expect((await api(t.app, supply).get(`/nha-cung-cap/bao-gia/${quotationA.id}/tep/${fileA.id}`)).status).toBe(403);
  });

  it('G.3, E.2: không nhận tệp sai loại; chỉ đính kèm vào lần gửi mới nhất trước hạn; tệp của lần gửi cũ vẫn tải lại được', async () => {
    const v1 = await t.prisma.quotation.findFirstOrThrow({ where: { requestId: rfqOpen, supplierId: supA, isLatest: true } });
    const fileV1 = await t.prisma.attachment.findFirstOrThrow({ where: { entityType: 'Quotation', entityId: v1.id } });

    const bad = await api(t.app, nccA).upload(`/nha-cung-cap/bao-gia/${v1.id}/tep`, Buffer.from('MZ giả lập'), 'bao-gia.exe');
    expect(bad.status).toBe(400);
    expect(bad.body.message).toContain('.pdf');
    expect((await api(t.app, nccA).post(`/nha-cung-cap/bao-gia/${v1.id}/tep`)).status).toBe(400);

    // Gửi lại báo giá: bản mới; đính kèm vào bản cũ bị từ chối, tệp bản cũ giữ nguyên và tải lại được.
    await api(t.app, nccA).post(`/nha-cung-cap/yeu-cau-bao-gia/${rfqOpen}/bao-gia`, { thoiGianGiaoNgay: 4, dong: [{ dongYeuCauId: lineId, donGia: '470000', soLuongCungCap: '100' }] }).expect(201);
    const old = await api(t.app, nccA).upload(`/nha-cung-cap/bao-gia/${v1.id}/tep`, PDF, 'bo-sung.pdf');
    expect(old.status).toBe(409);
    expect(old.body.message).toContain('mới nhất');
    await download(nccA, `/nha-cung-cap/bao-gia/${v1.id}/tep/${fileV1.id}`).expect(200);
    const v2 = await t.prisma.quotation.findFirstOrThrow({ where: { requestId: rfqOpen, supplierId: supA, isLatest: true } });
    expect(v2.id).not.toBe(v1.id);
    await api(t.app, nccA).upload(`/nha-cung-cap/bao-gia/${v2.id}/tep`, Buffer.from('xlsx giả lập'), 'bang-gia.xlsx').expect(201);
    const detail = (await api(t.app, nccA).get(`/nha-cung-cap/yeu-cau-bao-gia/${rfqOpen}`).expect(200)).body;
    expect(detail.baoGiaCuaToi.map((q: { phienBan: number; tep: { tenTep: string }[] }) => [q.phienBan, q.tep.map((f) => f.tenTep)])).toEqual([[2, ['bang-gia.xlsx']], [1, ['bao-gia-thep.pdf']]]);

    // Quá hạn: không đính kèm thêm (báo giá không sửa sau hạn).
    const lateQuote = await t.prisma.quotation.findFirstOrThrow({ where: { requestId: rfqLate, supplierId: supA } });
    const late = await api(t.app, nccA).upload(`/nha-cung-cap/bao-gia/${lateQuote.id}/tep`, PDF, 'tre.pdf');
    expect(late.status).toBe(409);
    expect(late.body.message).toContain('quá hạn');
    expect(await t.prisma.attachment.count({ where: { entityType: 'Quotation', entityId: lateQuote.id } })).toBe(0);
  });
});
