// M14-2c (docs/51 mục M14.4 "Nối các phân hệ"; kiểm thử bắt buộc M14 số 4 — phần thay đổi hợp đồng M11): duyệt nội bộ thay đổi hợp đồng đi
// qua bộ luồng duyệt chung. Bảng mặc định đọc cấu hình `capDuyet` hiện có (bài kiểm thử cũ tests/server/contract-changes*.test.ts vẫn đạt);
// trình mở phiên duyệt, khung các cấp và lịch sử đọc từ phiên duyệt; ủy quyền dùng được ở trang thay đổi; hủy thay đổi thì hủy phiên; bước
// duyệt cũ (ContractChangeApproval) chép sang phiên duyệt bằng migration và thay đổi đang chờ vẫn duyệt tiếp được. Dữ liệu đều là giả lập.
//
// Không lập bảng hạn mức HIEU_LUC cho THAY_DOI_HOP_DONG ở đây: bảng hạn mức là cấu hình toàn hệ thống, tệp kiểm thử M11 chạy song song đổi
// cấu hình `capDuyet` và cần bảng mặc định.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { changeTiers } from '../../app/server/src/approvals/approval-doc-types.js';
import { selectTier, type DocValues } from '../../app/server/src/approvals/approval-calc.js';
import { DEFAULT_CHANGE_CONFIG, type ChangeConfig } from '../../app/server/src/changes/changes-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const values = (v: Partial<DocValues>): DocValues => ({ amount: null, contractValue: null, days: null, fundingSource: null, unitId: null, ...v });

describe('M14-2c: bảng mặc định của thay đổi hợp đồng theo cấu hình capDuyet (hàm thuần)', () => {
  const roles = (config: ChangeConfig, v: Partial<DocValues>) => changeTiers(config, values(v))[0]!.cap.map((c) => c.vaiTro.join(','));

  it('bài 4: có giá trị chứng từ thì đúng các cấp như M11 (bằng ngưỡng chưa cần cấp 2, hơn 1 đồng thì cần)', () => {
    expect(roles(DEFAULT_CHANGE_CONFIG, { amount: 250_000_000n, contractValue: 5_000_000_000n, days: 0 })).toEqual(['GIAM_DOC_DU_AN']);
    expect(roles(DEFAULT_CHANGE_CONFIG, { amount: 250_000_001n, contractValue: 5_000_000_000n, days: 0 })).toEqual(['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC']);
    expect(roles(DEFAULT_CHANGE_CONFIG, { amount: -2_000_000_001n, contractValue: 10n ** 15n, days: 0 })).toEqual(['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC']);
    expect(roles(DEFAULT_CHANGE_CONFIG, { amount: 0n, contractValue: 10n ** 15n, days: 31 })).toEqual(['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC']);
    // Ba cấp với ngưỡng độc lập (bậc "hoặc" không diễn đạt được): vẫn đúng từng trường hợp.
    const three: ChangeConfig = {
      ...DEFAULT_CHANGE_CONFIG,
      capDuyet: [
        { cap: 1, vaiTro: 'GIAM_DOC_DU_AN', luonCan: true, vuotTyLeGiaHopDongPhanVan: null, vuotGiaTri: null, vuotSoNgayGiaHan: null },
        { cap: 2, vaiTro: 'KE_TOAN_TRUONG', luonCan: false, vuotTyLeGiaHopDongPhanVan: null, vuotGiaTri: '100000000', vuotSoNgayGiaHan: null },
        { cap: 3, vaiTro: 'BAN_GIAM_DOC', luonCan: false, vuotTyLeGiaHopDongPhanVan: null, vuotGiaTri: null, vuotSoNgayGiaHan: 30 },
      ],
    };
    expect(roles(three, { amount: 0n, contractValue: 1n, days: 31 })).toEqual(['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC']);
    expect(roles(three, { amount: 100_000_001n, contractValue: 1n, days: 0 })).toEqual(['GIAM_DOC_DU_AN', 'KE_TOAN_TRUONG']);
    expect(changeTiers(three, values({ amount: 0n, days: 0 }))[0]!.cap.map((c) => c.cap)).toEqual([1]);
  });

  it('bài 4: không có giá trị (danh sách bảng, ủy quyền) thì hai bậc, chọn bậc trùng với bảng mặc định cũ của M14-1', () => {
    const tiers = changeTiers(DEFAULT_CHANGE_CONFIG);
    expect(tiers).toHaveLength(2);
    expect(selectTier(tiers, values({ amount: 2_000_000_000n, contractValue: 10n ** 15n, days: 30 }))!.cap.map((c) => c.vaiTro[0])).toEqual(['GIAM_DOC_DU_AN']);
    expect(selectTier(tiers, values({ amount: 2_000_000_001n, contractValue: 10n ** 15n, days: 0 }))!.cap.map((c) => c.vaiTro[0])).toEqual(['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC']);
    expect(tiers[0]!.cap.every((c) => c.phamVi === 'THEO_DU_AN' && c.cach === 'MOT_NGUOI')).toBe(true);
  });
});

describe.skipIf(!hasDatabase)('M14-2c: thay đổi hợp đồng qua bộ luồng duyệt chung (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let editor: TestUser;
  let director: TestUser;
  let board: TestUser;
  let contractId: string;
  let lineA: string;

  type Change = { id: string; trangThai: string; capDuyet: { cap: number; vaiTro: string; daDuyet: boolean; nguoi: string | null }[]; lichSuDuyet: { lanTrinh: number; cap: number; quyetDinh: string; nguoi: string | null; thayCho?: string | null }[] };
  type Trace = { lan: number; trangThai: string; capDangCho: number | null; bangHanMuc: { macDinh: boolean }; nguoiTrinh: { id: string }; cap: { cap: number; buoc: { nguoi: { id: string }; thayCho: { id: string } | null }[] }[] };
  const call = async (method: 'post' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const post = (user: TestUser, url: string, body: object = {}, status = 201) => call('post', user, url, body, status);
  const view = async (id: string) => (await call('get', director, `/thay-doi/${id}`, undefined, 200)) as Change;
  const trace = async (id: string) => ((await call('get', board, `/luong-duyet?loai=THAY_DOI_HOP_DONG&chungTuId=${id}`, undefined, 200)).lanTrinh as Trace[]).sort((a, b) => a.lan - b.lan); // API trả lần mới nhất trước
  const draft = async (khoiLuong: string) => (await post(editor, `/hop-dong/${contractId}/thay-doi`, { loai: 'PHAT_SINH', tieuDe: 'Bổ sung bê tông (giả lập luồng duyệt)', nguonGoc: 'THAY_DOI_THIET_KE', ngaySuViec: '2026-10-05', dong: [{ dongBoqKey: lineA, khoiLuong }] })) as Change;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (luồng duyệt thay đổi hợp đồng)');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (luồng duyệt thay đổi)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập luồng duyệt thay đổi)', ['THANH_VIEN_LIEN_DANH'], true);
    const main = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-LD-TĐ-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH', thuTu: 1 }],
    });
    contractId = main.id;
    lineA = (await api(t.app, editor).post(`/phien-ban/${main.versions[0].id}/boq`, { phanId: main.parts[0].id, noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000' }).expect(201)).body.lineKey as string;
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2026-08-01' });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('bài 4: trình mở phiên duyệt theo bảng mặc định; vượt 5% cần hai cấp, xong cấp 1 vẫn chờ duyệt; trả lại rồi trình lại là lần trình mới', async () => {
    const big = await draft('120'); // 300.000.000 đồng > 5% của 5 tỷ
    await post(editor, `/thay-doi/${big.id}/trinh-duyet`);
    const [first] = await trace(big.id);
    expect(first).toMatchObject({ lan: 1, trangThai: 'DANG_DUYET', capDangCho: 1, bangHanMuc: { macDinh: true }, nguoiTrinh: { id: editor.id } });
    expect(first!.cap.map((c) => c.cap)).toEqual([1, 2]);
    // M14-3: hộp Chờ tôi duyệt của giám đốc dự án có thay đổi này, kèm mã, tên dự án.
    const inbox = (await call('get', director, '/cho-toi-duyet?loai=THAY_DOI_HOP_DONG', undefined, 200)) as { muc: { chungTuId: string; maDuAn: string | null; tenDuAn: string | null; cap: number; tongCap: number }[] };
    expect(inbox.muc.find((m) => m.chungTuId === big.id)).toMatchObject({ maDuAn: expect.any(String), tenDuAn: 'Dự án giả lập (luồng duyệt thay đổi hợp đồng)', cap: 1, tongCap: 2 });
    await post(director, `/thay-doi/${big.id}/tra-lai`, { lyDo: 'Bổ sung bản vẽ (giả lập)' });
    expect((await trace(big.id))[0]!.trangThai).toBe('TRA_LAI');
    await post(editor, `/thay-doi/${big.id}/trinh-duyet`);
    expect(await post(director, `/thay-doi/${big.id}/duyet`, { ghiChu: 'Đồng ý (giả lập)' })).toMatchObject({ trangThai: 'CHO_DUYET' });
    const mid = await view(big.id);
    expect(mid.capDuyet.map((c) => [c.cap, c.daDuyet])).toEqual([[1, true], [2, false]]);
    expect((await trace(big.id)).map((r) => [r.lan, r.trangThai, r.capDangCho])).toEqual([[1, 'TRA_LAI', null], [2, 'DANG_DUYET', 2]]);
    expect(await post(board, `/thay-doi/${big.id}/duyet`)).toMatchObject({ trangThai: 'DA_DUYET' });
    const done = await view(big.id);
    expect(done.lichSuDuyet.map((a) => [a.lanTrinh, a.cap, a.quyetDinh])).toEqual([[1, 1, 'TRA_LAI'], [2, 1, 'DUYET'], [2, 2, 'DUYET']]);
    expect((await trace(big.id))[1]!.trangThai).toBe('DA_DUYET');
  });

  it('bài 4: ủy quyền dùng được ở trang thay đổi (ghi "duyệt thay cho"); hủy thay đổi đang chờ duyệt thì hủy phiên đang dở', async () => {
    const start = new Date(Date.now() - 60_000).toISOString();
    const end = new Date(Date.now() + 86_400_000).toISOString();
    const small = await draft('2'); // 5.000.000 đồng: một cấp giám đốc dự án
    await post(editor, `/thay-doi/${small.id}/trinh-duyet`);
    await post(board, `/thay-doi/${small.id}/duyet`, {}, 403); // ban giám đốc không giữ vai trò cấp 1
    await post(director, '/uy-quyen', { nguoiDuocUyQuyenId: board.id, loaiChungTu: ['THAY_DOI_HOP_DONG'], duAnIds: [projectId], tuLuc: start, denLuc: end, lyDo: 'Đi công tác (giả lập)' });
    expect(await post(board, `/thay-doi/${small.id}/duyet`)).toMatchObject({ trangThai: 'DA_DUYET' });
    const approved = await view(small.id);
    expect(approved.lichSuDuyet.at(-1)).toMatchObject({ quyetDinh: 'DUYET', nguoi: expect.any(String), thayCho: expect.any(String) });
    expect((await trace(small.id))[0]!.cap[0]!.buoc[0]).toMatchObject({ nguoi: { id: board.id }, thayCho: { id: director.id } });

    const dropped = await draft('3');
    await post(editor, `/thay-doi/${dropped.id}/trinh-duyet`);
    expect(await post(editor, `/thay-doi/${dropped.id}/huy`, { lyDo: 'Lập nhầm (giả lập)' })).toMatchObject({ trangThai: 'HUY' });
    expect((await trace(dropped.id))[0]!.trangThai).toBe('HUY');
  });

  it('bài 4: bước duyệt cũ chép sang phiên duyệt bằng migration — thay đổi đang chờ cấp 2 duyệt tiếp được, lịch sử giữ nguyên', async () => {
    // Dựng trạng thái như trước khi nối bộ chung: thay đổi chờ duyệt lần trình 2, cấp 1 đã duyệt; lần trình 1 bị trả lại.
    const legacy = await draft('150');
    const at = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    await t.prisma.contractChange.update({ where: { id: legacy.id }, data: { status: 'CHO_DUYET', approvalRound: 2, approvalPlan: [{ cap: 1, vaiTro: 'GIAM_DOC_DU_AN' }, { cap: 2, vaiTro: 'BAN_GIAM_DOC' }], proposedAmount: 375_000_000n, submittedById: editor.id, submittedAt: at(30) } });
    await t.prisma.contractChangeApproval.createMany({ data: [
      { projectId, changeId: legacy.id, round: 1, level: 1, requiredRole: 'GIAM_DOC_DU_AN', decision: 'TRA_LAI', userId: director.id, at: at(50), note: 'Thiếu căn cứ (giả lập)' },
      { projectId, changeId: legacy.id, round: 2, level: 1, requiredRole: 'GIAM_DOC_DU_AN', decision: 'DUYET', userId: director.id, at: at(20), note: null },
    ] });
    // Thay đổi đã hủy khi đang chờ duyệt (không có bước nào).
    const cancelled = await draft('4');
    await t.prisma.contractChange.update({ where: { id: cancelled.id }, data: { status: 'HUY', approvalRound: 1, approvalPlan: [{ cap: 1, vaiTro: 'GIAM_DOC_DU_AN' }], submittedById: editor.id, submittedAt: at(40), cancelledById: editor.id, cancelledAt: at(10), cancelReason: 'Lập nhầm (giả lập)' } });

    // Chạy lại phần chép dữ liệu của migration (có điều kiện "chưa có phiên" nên chạy lại không sinh trùng).
    const sql = readFileSync(new URL('../../app/server/prisma/migrations/20261128170000_viec_m14_2c_duyet_thay_doi/migration.sql', import.meta.url), 'utf8');
    const copyPart = sql.slice(0, sql.indexOf('-- Bước duyệt của bộ luồng duyệt chung CHỈ THÊM'));
    const statements = copyPart.split(/;\s*\n/).map((s) => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean);
    expect(statements).toHaveLength(2);
    // Chỉ chép thay đổi của bài này (bước đã chép ở các bài khác, nếu chạy lại lệnh chép bước, sẽ bị nhân đôi).
    for (const s of statements) await t.prisma.$executeRawUnsafe(s.replace('WHERE c."approvalRound" > 0', `WHERE c."approvalRound" > 0 AND c."id" IN ('${legacy.id}', '${cancelled.id}')`).replace('JOIN "ApprovalRequest" q ON', `JOIN "ApprovalRequest" q ON a."changeId" IN ('${legacy.id}', '${cancelled.id}') AND`));

    expect((await trace(legacy.id)).map((r) => [r.lan, r.trangThai, r.capDangCho])).toEqual([[1, 'TRA_LAI', null], [2, 'DANG_DUYET', 2]]);
    expect((await trace(cancelled.id)).map((r) => [r.lan, r.trangThai])).toEqual([[1, 'HUY']]);
    const before = await view(legacy.id);
    expect(before.capDuyet.map((c) => [c.cap, c.vaiTro, c.daDuyet, c.nguoi])).toEqual([[1, 'GIAM_DOC_DU_AN', true, expect.any(String)], [2, 'BAN_GIAM_DOC', false, null]]);
    expect(before.lichSuDuyet.map((a) => [a.lanTrinh, a.quyetDinh])).toEqual([[1, 'TRA_LAI'], [2, 'DUYET']]);
    await post(director, `/thay-doi/${legacy.id}/duyet`, {}, 403); // giám đốc dự án đã duyệt cấp 1, không giữ vai trò cấp 2
    expect(await post(board, `/thay-doi/${legacy.id}/duyet`)).toMatchObject({ trangThai: 'DA_DUYET' });
    expect((await view(legacy.id)).lichSuDuyet.map((a) => [a.lanTrinh, a.cap, a.quyetDinh])).toEqual([[1, 1, 'TRA_LAI'], [2, 1, 'DUYET'], [2, 2, 'DUYET']]);
  });
});
