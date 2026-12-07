// M33-2 (docs/68 mục 9): hộp thư góp ý cho trợ lý AI — xuất phiếu còn mở ra thư mục, nhập tệp trả lời (không trùng, lỗi thì giữ tệp).
import { mkdtemp, readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AI_BOT_NAME, exportInbox, importReplies, needsReply } from '../../app/server/src/feedback/feedback-bridge.js';
import { encodeSolidPng } from '../../app/server/src/overview/field-photo-thumbnail.js';
import { api, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

describe('M33-2: phiếu nào cần trợ lý trả lời', () => {
  const t = (m: number) => new Date(Date.UTC(2026, 11, 7, 2, m));
  it('phiếu mới, người gửi nhắn sau tin cuối của đội hỗ trợ thì cần; chờ xác nhận, đã đóng thì không', () => {
    expect(needsReply({ status: 'MOI', createdAt: t(0), reporterTimes: [], handlerTimes: [] })).toBe(true);
    expect(needsReply({ status: 'DA_TIEP_NHAN', createdAt: t(0), reporterTimes: [], handlerTimes: [t(5)] })).toBe(false);
    expect(needsReply({ status: 'DA_TIEP_NHAN', createdAt: t(0), reporterTimes: [t(9)], handlerTimes: [t(5)] })).toBe(true);
    expect(needsReply({ status: 'MO_LAI', createdAt: t(0), reporterTimes: [t(9)], handlerTimes: [t(5)] })).toBe(true);
    expect(needsReply({ status: 'CHO_XAC_NHAN', createdAt: t(0), reporterTimes: [t(9)], handlerTimes: [] })).toBe(false);
    expect(needsReply({ status: 'DA_DONG', createdAt: t(0), reporterTimes: [], handlerTimes: [] })).toBe(false);
  });
});

describe.skipIf(!hasDatabase)('M33-2: xuất, nhập hộp thư', () => {
  let ctx: TestApp;
  let reporter: TestUser;
  let dir: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    reporter = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: null }]);
    dir = await mkdtemp(join(tmpdir(), 'hop-thu-gop-y-'));
  }, 60_000);

  afterAll(async () => {
    await ctx.close();
  });

  it('xuất phiếu kèm ảnh; trợ lý trả lời, đổi trạng thái; nhập lại không trùng; tệp sai giữ lại kèm lý do', async () => {
    const request = (await import('supertest')).default;
    const res = await request(ctx.app.getHttpServer())
      .post('/api/gop-y')
      .set('Authorization', `Bearer ${reporter.token}`)
      .field('loai', 'HOI')
      .field('tieuDe', 'Duyệt đơn mua ở đâu?')
      .field('noiDung', 'Em không thấy nút duyệt đơn mua.')
      .field('trang', 'du-an/p1/don-mua')
      .attach('tep', encodeSolidPng(4, 4), 'chup.png');
    expect(res.status).toBe(201);
    const code = res.body.ma as string;

    const summary = await exportInbox(ctx.prisma, dir);
    expect(summary.canTraLoi).toContain(code);
    const ticket = JSON.parse(await readFile(join(dir, 'phieu', code, 'phieu.json'), 'utf8'));
    expect(ticket).toMatchObject({ ma: code, canTraLoi: true, loai: 'HOI', nguCanh: { trang: 'du-an/p1/don-mua' } });
    expect(ticket.tep[0].tep).toMatch(/^tep\//);
    expect((await readdir(join(dir, 'phieu', code, 'tep'))).length).toBe(1);
    const index = JSON.parse(await readFile(join(dir, 'tong-hop.json'), 'utf8'));
    expect(index.canTraLoi).toContain(code);

    await mkdir(join(dir, 'tra-loi'), { recursive: true });
    const reply = { ma: code, maTraLoi: `${code}-lan-1`, noiDung: 'Anh vào mục Chờ tôi duyệt ở menu trái nhé.', trangThai: 'CHO_XAC_NHAN' };
    await writeFile(join(dir, 'tra-loi', 'a.json'), JSON.stringify(reply));
    await writeFile(join(dir, 'tra-loi', 'b.json'), JSON.stringify({ ma: 'GY-99999', maTraLoi: 'khong-co-phieu', noiDung: 'x' }));
    const results = await importReplies(ctx.prisma, dir);
    expect(results).toEqual([
      { tep: 'a.json', ma: code, ketQua: 'DA_GHI' },
      { tep: 'b.json', ketQua: 'LOI', loi: 'Không có phiếu GY-99999.' },
    ]);
    expect((await readdir(join(dir, 'tra-loi'))).sort()).toEqual(['b.json']);
    expect(JSON.parse(await readFile(join(dir, 'ket-qua-nhap.json'), 'utf8')).ketQua).toHaveLength(2);

    // Người gửi thấy tin của trợ lý AI (ghi rõ là trợ lý AI), phiếu chờ xác nhận.
    const seen = await api(ctx.app, reporter).get(`/gop-y/${res.body.id}`);
    expect(seen.body.trangThai).toBe('CHO_XAC_NHAN');
    expect(seen.body.tin).toEqual([expect.objectContaining({ noiDung: reply.noiDung, nguoiViet: AI_BOT_NAME, tuDoiHoTro: true })]);

    // Nhập lại đúng mã trả lời: bỏ qua, không thành hai tin.
    await writeFile(join(dir, 'tra-loi', 'a.json'), JSON.stringify(reply));
    expect((await importReplies(ctx.prisma, dir)).find((r) => r.tep === 'a.json')?.ketQua).toBe('DA_CO');
    expect((await api(ctx.app, reporter).get(`/gop-y/${res.body.id}`)).body.tin).toHaveLength(1);

    // Chờ xác nhận thì không còn trong danh sách cần trả lời; người gửi báo chưa ổn thì cần lại.
    expect((await exportInbox(ctx.prisma, dir)).canTraLoi).not.toContain(code);
    await api(ctx.app, reporter).post(`/gop-y/${res.body.id}/xac-nhan`, { daOn: false, lyDo: 'Vẫn chưa thấy' });
    expect((await exportInbox(ctx.prisma, dir)).canTraLoi).toContain(code);

    // Không chuyển được về Mới; ghi chú nội bộ không làm người gửi thấy tin mới.
    await writeFile(join(dir, 'tra-loi', 'c.json'), JSON.stringify({ ma: code, maTraLoi: `${code}-lan-2`, trangThai: 'MOI' }));
    await writeFile(join(dir, 'tra-loi', 'd.json'), JSON.stringify({ ma: code, maTraLoi: `${code}-lan-3`, noiDung: 'Lỗi ở quyền DON_MUA_DUYET, đã thêm việc', noiBo: true, trangThai: 'DANG_XU_LY' }));
    const again = await importReplies(ctx.prisma, dir);
    expect(again.find((r) => r.tep === 'c.json')?.ketQua).toBe('LOI');
    expect(again.find((r) => r.tep === 'd.json')?.ketQua).toBe('DA_GHI');
    const after = await api(ctx.app, reporter).get(`/gop-y/${res.body.id}`);
    expect(after.body.trangThai).toBe('DANG_XU_LY');
    expect(after.body.tin.some((m: { noiDung: string }) => m.noiDung.includes('DON_MUA_DUYET'))).toBe(false);
  });
});
