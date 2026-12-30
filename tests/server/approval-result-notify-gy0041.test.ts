// GY-0041 (phiếu góp ý): duyệt xong cấp cuối hoặc trả lại thì người lập, người trình nhận thông báo trong ứng dụng (chuông).
// Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { approvalResultMessage, approvalResultRecipients } from '../../app/server/src/approvals/approval-result-notify.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('GY-0041: người nhận và câu thông báo kết quả duyệt', () => {
  it('người lập và người trình (bỏ trùng), trừ người vừa quyết định', () => {
    expect(approvalResultRecipients({ creatorId: 'a', submittedById: 'b' }, 'c')).toEqual(['a', 'b']);
    expect(approvalResultRecipients({ creatorId: 'a', submittedById: 'a' }, 'c')).toEqual(['a']);
    expect(approvalResultRecipients({ creatorId: null, submittedById: 'b' }, 'b')).toEqual([]);
  });
  it('câu thông báo ghi tên chứng từ, kết quả và lý do trả lại', () => {
    expect(approvalResultMessage({ docType: 'DON_MUA', title: 'DM-0012' }, 'DA_DUYET')).toBe('Đơn mua — DM-0012: đã duyệt xong mọi cấp.');
    expect(approvalResultMessage({ docType: 'DE_XUAT_VAT_TU', title: null }, 'TRA_LAI', ' Thiếu khối lượng ')).toBe('Đề xuất vật tư: bị trả lại. Lý do: Thiếu khối lượng.');
  });
});

describe.skipIf(!hasDatabase)('GY-0041: thông báo kết quả duyệt trong ứng dụng (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let chief: TestUser;
  let director: TestUser;
  let cement: string;

  type Inbox = { muc: { loai: string; doiTuongId: string; noiDung: string }[] };
  const post = async (user: TestUser, url: string, body: object = {}, status = 201) => {
    const res = await api(t.app, user).post(url).send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const inbox = async (user: TestUser) => ((await api(t.app, user).get('/thong-bao')).body as Inbox).muc.filter((m) => m.loai === 'KET_QUA_DUYET');
  const requestId = async (docId: string) => (await t.prisma.approvalRequest.findFirstOrThrow({ where: { docId }, orderBy: { round: 'desc' } })).id;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập thông báo kết quả duyệt (GY-0041)');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    const supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }]);
    cement = (await post(supply, '/vat-tu', { ma: uniq('XM'), ten: 'Xi măng giả lập (GY-0041)', donVi: 'tấn' })).id;
  });
  afterAll(async () => {
    await t?.close();
  });

  it('duyệt xong: người lập nhận "đã duyệt xong mọi cấp", người duyệt không nhận; gọi lại không trùng', async () => {
    const r = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-12-01', dong: [{ vatTuId: cement, soLuong: '7' }] });
    await post(chief, `/de-xuat-vat-tu/${r.id}/gui`);
    expect(await inbox(chief)).toHaveLength(0);
    await post(director, `/de-xuat-vat-tu/${r.id}/duyet`);
    const id = await requestId(r.id);
    const mine = (await inbox(chief)).filter((m) => m.doiTuongId === id);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.noiDung).toMatch(/^Đề xuất vật tư.*đã duyệt xong mọi cấp\.$/);
    expect((await inbox(director)).filter((m) => m.doiTuongId === id)).toHaveLength(0);
    expect((await inbox(chief)).filter((m) => m.doiTuongId === id)).toHaveLength(1);
  });

  it('trả lại: người lập nhận thông báo kèm lý do', async () => {
    const r = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-12-02', dong: [{ vatTuId: cement, soLuong: '3' }] });
    await post(chief, `/de-xuat-vat-tu/${r.id}/gui`);
    await post(director, `/de-xuat-vat-tu/${r.id}/tu-choi`, { lyDo: 'Chưa rõ hạng mục (giả lập)' });
    const id = await requestId(r.id);
    const mine = (await inbox(chief)).filter((m) => m.doiTuongId === id);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.noiDung).toMatch(/bị trả lại\. Lý do: Chưa rõ hạng mục \(giả lập\)\.$/);
  });
  it('GY-0048, GY-0049: lọc hộp thông báo theo loại (?loai=), đếm chưa xem theo loại; loại sai thì 400', async () => {
    const r = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-12-03', dong: [{ vatTuId: cement, soLuong: '2' }] });
    await post(chief, `/de-xuat-vat-tu/${r.id}/gui`);
    await post(director, `/de-xuat-vat-tu/${r.id}/duyet`);
    // Một nhắc hạn loại khác chưa xem của chính người đó, để chắc bộ lọc loại đi.
    await t.prisma.reminderNotification.create({ data: { userId: chief.id, projectId, key: uniq('BAO_HIEM:gy0048'), kind: 'BAO_HIEM', entityId: r.id, message: 'Nhắc giả lập (GY-0048)', dueDate: new Date(), level: 'MOC', milestone: 7, channels: ['UNG_DUNG'] } });
    const all = (await api(t.app, chief).get('/thong-bao?chuaDoc=1')).body as Inbox & { theoLoai: Record<string, number> };
    expect(all.theoLoai.KET_QUA_DUYET).toBeGreaterThanOrEqual(1);
    expect(all.theoLoai.BAO_HIEM).toBeGreaterThanOrEqual(1);
    const only = (await api(t.app, chief).get('/thong-bao?chuaDoc=1&loai=KET_QUA_DUYET')).body as Inbox;
    expect(only.muc.length).toBeGreaterThanOrEqual(1);
    expect(only.muc.every((m) => m.loai === 'KET_QUA_DUYET')).toBe(true);
    expect((await api(t.app, director).get('/thong-bao?chuaDoc=1&loai=KET_QUA_DUYET')).body.muc.filter((m: { doiTuongId: string }) => m.doiTuongId === r.id)).toHaveLength(0);
    expect((await api(t.app, chief).get('/thong-bao?loai=abc;drop')).status).toBe(400);
  });
  it('GY-0050: không chọn loại thì "Kết quả duyệt" đứng đầu hộp thông báo dù có hơn 200 nhắc hạn mới hơn', async () => {
    const r = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-12-05', dong: [{ vatTuId: cement, soLuong: '5' }] });
    await post(chief, `/de-xuat-vat-tu/${r.id}/gui`);
    await post(director, `/de-xuat-vat-tu/${r.id}/duyet`);
    const id = await requestId(r.id);
    const later = new Date(Date.now() + 60_000);
    await t.prisma.reminderNotification.createMany({
      data: Array.from({ length: 210 }, (_, i) => ({ userId: chief.id, projectId, key: uniq(`BAO_HIEM:gy0050:${i}`), kind: 'BAO_HIEM', entityId: r.id, message: `Nhắc giả lập ${i} (GY-0050)`, dueDate: new Date(), level: 'MOC', milestone: 7, channels: ['UNG_DUNG'], createdAt: later })),
    });
    const body = (await api(t.app, chief).get('/thong-bao?chuaDoc=1')).body as Inbox & { chuaDoc: number };
    expect(body.chuaDoc).toBeGreaterThan(200);
    expect(body.muc).toHaveLength(200);
    expect(body.muc[0]!.loai).toBe('KET_QUA_DUYET');
    expect(body.muc.some((m) => m.loai === 'KET_QUA_DUYET' && m.doiTuongId === id)).toBe(true);
    expect(new Set(body.muc.map((m) => (m as unknown as { id: string }).id)).size).toBe(200);
    // Chọn đúng một loại thì chỉ loại đó, như cũ.
    const other = (await api(t.app, chief).get('/thong-bao?chuaDoc=1&loai=BAO_HIEM')).body as Inbox;
    expect(other.muc.every((m) => m.loai === 'BAO_HIEM')).toBe(true);
    // Người khác không thấy thông báo của người lập.
    expect(((await api(t.app, director).get('/thong-bao')).body as Inbox).muc.some((m) => m.doiTuongId === id && m.loai === 'KET_QUA_DUYET')).toBe(false);
  });
  it('GY-0048, GY-0049 (mở lại): thông báo kết quả duyệt trả kèm loại, mã chứng từ để mở trang chứng từ; nhắc hạn loại khác không có', async () => {
    const r = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-12-04', dong: [{ vatTuId: cement, soLuong: '4' }] });
    await post(chief, `/de-xuat-vat-tu/${r.id}/gui`);
    await post(director, `/de-xuat-vat-tu/${r.id}/duyet`);
    const id = await requestId(r.id);
    type Row = { id: string; loai: string; doiTuongId: string; chungTu?: { loai: string; id: string } | null; daDocLuc: string | null };
    const rows = ((await api(t.app, chief).get('/thong-bao?loai=KET_QUA_DUYET')).body as { muc: Row[] }).muc;
    const mine = rows.find((m) => m.doiTuongId === id)!;
    expect(mine.chungTu).toEqual({ loai: 'DE_XUAT_VAT_TU', id: r.id });
    // Bấm "Đã xem" rồi vẫn mở lại được khi xem cả thông báo đã xem (không có ?chuaDoc=1).
    await post(chief, `/thong-bao/${mine.id}/da-doc`);
    expect(((await api(t.app, chief).get('/thong-bao?chuaDoc=1&loai=KET_QUA_DUYET')).body as { muc: Row[] }).muc.some((m) => m.id === mine.id)).toBe(false);
    const again = ((await api(t.app, chief).get('/thong-bao?loai=KET_QUA_DUYET')).body as { muc: Row[] }).muc.find((m) => m.id === mine.id)!;
    expect(again.daDocLuc).not.toBeNull();
    expect(again.chungTu).toEqual({ loai: 'DE_XUAT_VAT_TU', id: r.id });
    const other = ((await api(t.app, chief).get('/thong-bao?loai=BAO_HIEM')).body as { muc: Row[] }).muc;
    expect(other.every((m) => !('chungTu' in m))).toBe(true);
  });
});
