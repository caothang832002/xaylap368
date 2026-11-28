// M14-2 (docs/51 mục M14.4 "Nối các phân hệ"; kiểm thử bắt buộc M14 số 4 — phần đề xuất vật tư, đơn mua): đề xuất vật tư và đơn mua đi
// qua bộ luồng duyệt chung. Không có bảng hạn mức thì bảng mặc định giữ đúng hành vi M9-3 (bài kiểm thử cũ tests/server/purchasing.test.ts
// vẫn đạt nguyên); có bảng hạn mức nhiều cấp thì chứng từ chỉ sang "đã duyệt" khi xong mọi cấp; ủy quyền dùng được ở trang chứng từ gốc;
// chứng từ đã trình trước khi nối bộ chung vẫn duyệt được. Dữ liệu đều là giả lập.
//
// Bảng hạn mức là cấu hình toàn hệ thống mà các tệp kiểm thử chạy song song dùng chung, nên bảng đơn mua lập ở đây chỉ khác bảng mặc
// định ở bậc riêng cho dự án nguồn vốn HON_HOP (không tệp nào khác dùng); các bậc còn lại giống hệt mặc định (500.000.000 đồng).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

describe.skipIf(!hasDatabase)('M14-2: đề xuất vật tư và đơn mua qua bộ luồng duyệt chung (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let chief: TestUser;
  let director: TestUser;
  let director2: TestUser;
  let supply: TestUser;
  let board: TestUser;
  let admin: TestUser;
  let treasurer: TestUser;
  let supplierId: string;
  let cement: string;
  let policyId: string;

  const call = async (method: 'post' | 'put' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const post = (user: TestUser, url: string, body: object = {}, status = 201) => call('post', user, url, body, status);
  const trace = async (user: TestUser, loai: string, id: string) => (await call('get', user, `/luong-duyet?loai=${loai}&chungTuId=${id}`, undefined, 200)).lanTrinh as { trangThai: string; capDangCho: number | null; bangHanMuc: { macDinh: boolean; bac: number }; nguoiTrinh: { id: string }; cap: { buoc: { nguoi: { id: string }; thayCho: { id: string } | null }[] }[] }[];
  const approvedRequisitionLine = async (soLuong = '1000') => {
    const r = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-11-01', dong: [{ vatTuId: cement, soLuong }] });
    await post(chief, `/de-xuat-vat-tu/${r.id}/gui`);
    await post(director, `/de-xuat-vat-tu/${r.id}/duyet`);
    return r.dong[0].id as string;
  };
  const draftOrder = async (soLuong: string, donGia: string) => post(supply, `/du-an/${projectId}/don-mua`, { ngay: '2026-11-05', nhaCungCapId: supplierId, dong: [{ dongDeXuatId: await approvedRequisitionLine(soLuong), soLuong, donGia }] });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập vốn hỗn hợp (luồng duyệt mua hàng)');
    await t.prisma.project.update({ where: { id: projectId }, data: { fundingSource: 'HON_HOP' } });
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    director2 = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    treasurer = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId }]);
    supplierId = (await createPartner(t.prisma, 'Nhà cung cấp giả lập (luồng duyệt mua hàng)', ['NHA_CUNG_CAP'])).id;
    cement = (await post(supply, '/vat-tu', { ma: uniq('XM'), ten: 'Xi măng giả lập (luồng duyệt)', donVi: 'tấn' })).id;
  });

  afterAll(async () => {
    if (policyId) await post(board, `/han-muc/${policyId}/het-hieu-luc`, { lyDo: 'Kết thúc bài kiểm thử' });
    await t?.close();
  });

  it('bài 4: đề xuất vật tư theo bảng mặc định (người có quyền duyệt đề xuất); từ chối là trả lại; hủy thì hủy phiên đang dở', async () => {
    const r = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-11-01', dong: [{ vatTuId: cement, soLuong: '10' }] });
    await post(chief, `/de-xuat-vat-tu/${r.id}/gui`);
    const [first] = await trace(director, 'DE_XUAT_VAT_TU', r.id);
    expect(first).toMatchObject({ trangThai: 'DANG_DUYET', capDangCho: 1, bangHanMuc: { macDinh: true }, nguoiTrinh: { id: chief.id } });
    expect(await post(director, `/de-xuat-vat-tu/${r.id}/tu-choi`, { lyDo: 'Chưa rõ hạng mục (giả lập)' })).toMatchObject({ trangThai: 'TU_CHOI' });
    expect((await trace(director, 'DE_XUAT_VAT_TU', r.id))[0].trangThai).toBe('TRA_LAI');
    // Tờ trình đề xuất không duyệt qua API chung (trang gốc giữ nút duyệt).
    await post(director, `/luong-duyet/phien/${(await t.prisma.approvalRequest.findFirstOrThrow({ where: { docId: r.id } })).id}/quyet-dinh`, { quyetDinh: 'DUYET' }, 409);

    const second = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-11-02', dong: [{ vatTuId: cement, soLuong: '5' }] });
    await post(chief, `/de-xuat-vat-tu/${second.id}/gui`);
    await post(chief, `/de-xuat-vat-tu/${second.id}/huy`, { lyDo: 'Lập nhầm (giả lập)' });
    expect((await trace(director, 'DE_XUAT_VAT_TU', second.id))[0].trangThai).toBe('HUY');
  });

  it('bài 4: đơn mua theo bảng hạn mức hai cấp — xong cấp 1 vẫn chờ duyệt, xong cấp 2 mới "đã duyệt"; một người không duyệt hai cấp', async () => {
    const p = await post(admin, '/han-muc', {
      loai: 'DON_MUA',
      hieuLucTu: new Date().toISOString().slice(0, 10),
      ghiChu: 'Bảng giả lập: dự án vốn hỗn hợp cần thêm ban giám đốc; các bậc còn lại như mặc định',
      bac: [
        { dieuKien: [{ loai: 'NGUON_VON', thuoc: ['HON_HOP'] }], cap: [{ vaiTro: ['GIAM_DOC_DU_AN'] }, { vaiTro: ['BAN_GIAM_DOC'] }] },
        { dieuKien: [{ loai: 'SO_TIEN', den: '500000000' }], cap: [{ vaiTro: ['GIAM_DOC_DU_AN'] }] },
        { dieuKien: [], cap: [{ vaiTro: ['BAN_GIAM_DOC'] }] },
      ],
    });
    await post(admin, `/han-muc/${p.id}/trinh`);
    policyId = (await post(board, `/han-muc/${p.id}/duyet`)).id;

    const order = await draftOrder('10', '1000000');
    await post(supply, `/don-mua/${order.id}/trinh`);
    expect((await trace(director, 'DON_MUA', order.id))[0]).toMatchObject({ bangHanMuc: { macDinh: false, bac: 1 } });
    await post(supply, `/don-mua/${order.id}/duyet`, {}, 403); // phòng vật tư không thuộc bậc duyệt
    expect(await post(director, `/don-mua/${order.id}/duyet`, { ghiChu: 'Cấp 1 đồng ý (giả lập)' })).toMatchObject({ trangThai: 'CHO_DUYET' });
    expect((await trace(director, 'DON_MUA', order.id))[0].capDangCho).toBe(2);
    expect((await post(director2, `/don-mua/${order.id}/duyet`, {}, 403)).message).toMatch(/thuộc bậc duyệt của: BAN_GIAM_DOC/);
    expect(await post(board, `/don-mua/${order.id}/duyet`)).toMatchObject({ trangThai: 'DA_DUYET', nguoiQuyetDinhId: board.id });

    // Trả lại ở cấp 2: đơn về nháp; trình lại là lần trình mới.
    const second = await draftOrder('5', '1000000');
    await post(supply, `/don-mua/${second.id}/trinh`);
    await post(director, `/don-mua/${second.id}/duyet`);
    await post(board, `/don-mua/${second.id}/tra-lai`, {}, 400);
    expect(await post(board, `/don-mua/${second.id}/tra-lai`, { lyDo: 'Xem lại giá (giả lập)' })).toMatchObject({ trangThai: 'NHAP' });
    await post(supply, `/don-mua/${second.id}/trinh`);
    expect((await trace(board, 'DON_MUA', second.id)).map((l) => l.trangThai)).toEqual(['DANG_DUYET', 'TRA_LAI']);
    // Hủy đơn đang chờ duyệt thì hủy phiên.
    await post(supply, `/don-mua/${second.id}/huy`, { lyDo: 'Không mua nữa (giả lập)' });
    expect((await trace(board, 'DON_MUA', second.id))[0].trangThai).toBe('HUY');
  });

  it('bài 4: người được ủy quyền duyệt được ở trang đơn mua (ghi "duyệt thay cho"); đơn trình trước khi nối bộ chung vẫn duyệt được', async () => {
    const start = new Date(Date.now() - 60_000).toISOString();
    const end = new Date(Date.now() + 86_400_000).toISOString();
    await post(director2, '/uy-quyen', { nguoiDuocUyQuyenId: treasurer.id, loaiChungTu: ['DON_MUA'], duAnIds: [projectId], tuLuc: start, denLuc: end, lyDo: 'Đi công tác (giả lập)' });
    const order = await draftOrder('3', '1000000');
    await post(supply, `/don-mua/${order.id}/trinh`);
    expect(await post(treasurer, `/don-mua/${order.id}/duyet`)).toMatchObject({ trangThai: 'CHO_DUYET' });
    const [r] = await trace(board, 'DON_MUA', order.id);
    expect(r.cap[0].buoc[0]).toMatchObject({ nguoi: { id: treasurer.id }, thayCho: { id: director2.id } });

    // Đơn đã "chờ duyệt" từ trước khi nối (không có phiên duyệt): lần duyệt đầu dựng phiên với người trình là người lập gốc.
    const legacy = await draftOrder('2', '1000000');
    await t.prisma.purchaseOrder.update({ where: { id: legacy.id }, data: { status: 'CHO_DUYET', submittedAt: new Date(Date.now() - 3_600_000) } });
    expect(await post(director, `/don-mua/${legacy.id}/duyet`)).toMatchObject({ trangThai: 'CHO_DUYET' });
    const [l] = await trace(board, 'DON_MUA', legacy.id);
    expect(l).toMatchObject({ nguoiTrinh: { id: supply.id }, capDangCho: 2 });
    expect(await post(board, `/don-mua/${legacy.id}/duyet`)).toMatchObject({ trangThai: 'DA_DUYET' });
  });
});
