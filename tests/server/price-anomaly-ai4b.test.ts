// AI-4b (docs/75 mục AI-4): cảnh báo đơn giá bất thường — hợp đồng giao thầu (đơn giá dòng giao thầu so với dòng BOQ cha), dự toán chi
// phí nội bộ (đơn giá nội bộ so với dòng BOQ đã gắn), đề xuất vật tư (chỉ giá tham khảo trung vị cho người xem được giá mua). Chỉ cảnh
// báo, không chặn; người duyệt ghi lý do chấp nhận; người không có quyền xem giá không thấy cờ. Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

describe.skipIf(!hasDatabase)('AI-4b: cờ đơn giá ở hợp đồng giao thầu, dự toán nội bộ; giá tham khảo ở đề xuất vật tư (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let editor: TestUser;
  let director: TestUser;
  let board: TestUser;
  let chief: TestUser;
  let supply: TestUser;
  let outsider: TestUser;
  let mainId: string;
  let lineA: string;
  let lineB: string;
  let subVersion: string;
  let subParts: { id: string }[];
  let codeVl: string;

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body: object = {}, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cảnh báo đơn giá AI-4b giả lập');
    const otherProject = await createProject(t.prisma, 'Dự án khác AI-4b giả lập');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: otherProject }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (AI-4b)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập (AI-4b)', ['THANH_VIEN_LIEN_DANH'], true);
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập (AI-4b)', ['THAU_PHU']);
    const main = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-AI4B-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    mainId = main.id;
    const add = async (versionId: string, body: Record<string, unknown>) => (await post(editor, `/phien-ban/${versionId}/boq`, body)) as { id: string; lineKey: string };
    lineA = (await add(main.versions[0].id, { phanId: main.parts[0].id, noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000' })).lineKey;
    lineB = (await add(main.versions[0].id, { phanId: main.parts[0].id, noiDung: 'Cốt thép thân trụ', donVi: 'tấn', khoiLuong: '100', donGia: '20000000' })).lineKey;
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    const sub = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'GIAO_THAU', so: 'HĐTP-AI4B-01', ngayKy: '2026-08-15', benGiaoId: self.id, benNhanId: subPartner.id, giaTri: '900000000', hopDongChaId: main.id,
      phan: [{ ma: 'P1', ten: 'Bê tông, cốt thép trụ', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    subVersion = sub.versions[0].id;
    subParts = sub.parts;
    codeVl = ((await get(editor, '/khoan-muc-chi-phi')) as { id: string; ma: string }[]).find((c) => c.ma === 'VL')!.id;
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'CANH_BAO_DON_GIA' } });
    await t?.close();
  });

  it('AI-4b giao thầu: đơn giá dòng giao thầu so dòng BOQ cha — quá 20% vàng, quá 50% đỏ, trong ngưỡng không cờ; người không xem được đơn giá giao thầu không thấy cờ', async () => {
    const add = (body: Record<string, unknown>) => post(editor, `/phien-ban/${subVersion}/boq`, { phanId: subParts[0].id, ...body });
    const ok = await add({ noiDung: 'Bê tông thân trụ (giao thầu)', donVi: 'm3', khoiLuong: '100', donGia: '2100000', dongChaLineKey: lineA }); // −16%
    const yellow = await add({ noiDung: 'Cốt thép thân trụ (giao thầu)', donVi: 'tấn', khoiLuong: '10', donGia: '24500000', dongChaLineKey: lineB }); // +22,5%
    const red = await add({ noiDung: 'Bê tông bổ sung (giao thầu)', donVi: 'm3', khoiLuong: '10', donGia: '1000000', dongChaLineKey: lineA }); // −60%
    const flags = await get(director, `/phien-ban/${subVersion}/canh-bao-don-gia`);
    const byId = new Map((flags.dong as { dongId: string; muc: string | null }[]).map((d) => [d.dongId, d]));
    expect(byId.get(ok.id)).toMatchObject({ muc: null, soVoiDuToan: { donGiaDuToan: '2500000', lechPhanVan: -1600, muc: null } });
    expect(byId.get(yellow.id)).toMatchObject({ muc: 'VANG', soVoiDuToan: { donGiaDuToan: '20000000', lechPhanVan: 2250 }, dongBoq: { lineKey: lineB, noiDung: 'Cốt thép thân trụ', hopDongId: mainId }, chapNhan: null });
    expect(byId.get(red.id)).toMatchObject({ muc: 'DO', noiDung: 'Cờ đỏ: đơn giá thấp hơn 60,00% so với đơn giá dòng BOQ của hợp đồng nhận thầu. Chỉ là cảnh báo, không chặn.' });
    // Chỉ huy trưởng không có quyền xem đơn giá giao thầu: không có cờ. Người dự án khác không thấy phiên bản.
    expect((await get(chief, `/phien-ban/${subVersion}/canh-bao-don-gia`)).dong).toEqual([]);
    await get(outsider, `/phien-ban/${subVersion}/canh-bao-don-gia`, 404);
    // Hợp đồng nhận thầu: không phải giao thầu nên không có cờ.
    expect((await get(director, `/phien-ban/${(await t.prisma.contractVersion.findFirstOrThrow({ where: { contractId: mainId } })).id}/canh-bao-don-gia`)).dong).toEqual([]);
    // Xem cờ ghi nhật ký truy cập nhóm đơn giá.
    expect(await t.prisma.accessLog.count({ where: { userId: director.id, category: 'DON_GIA', projectId } })).toBeGreaterThan(0);
  });

  it('AI-4b giao thầu: người duyệt (có quyền duyệt phụ lục, không phải người lập) ghi lý do khi phiên bản chờ ký; không chặn đưa vào hiệu lực', async () => {
    const red = (await get(director, `/phien-ban/${subVersion}/canh-bao-don-gia`)).dong.find((d: { muc: string | null }) => d.muc === 'DO');
    const ok = (await get(director, `/phien-ban/${subVersion}/canh-bao-don-gia`)).dong.find((d: { muc: string | null }) => d.muc === null);
    const url = (lineId: string) => `/phien-ban/${subVersion}/dong/${lineId}/chap-nhan-gia`;
    await post(director, url(red.dongId), { lyDo: 'Đã đàm phán (giả lập)' }, 409); // còn nháp
    await post(editor, `/phien-ban/${subVersion}/trinh-ky`);
    await post(editor, url(red.dongId), { lyDo: 'Tự chấp nhận (giả lập)' }, 403); // không có quyền duyệt phụ lục
    await post(chief, url(red.dongId), { lyDo: 'x' }, 403);
    await post(director, url(red.dongId), { lyDo: ' ' }, 400);
    await post(director, url(ok.dongId), { lyDo: 'x' }, 409); // dòng không có cờ
    expect(await post(director, url(red.dongId), { lyDo: 'Thầu phụ tự cấp vật liệu chính (giả lập)' })).toMatchObject({ muc: 'DO', nguoiChapNhanId: director.id });
    const after = (await get(director, `/phien-ban/${subVersion}/canh-bao-don-gia`)).dong.find((d: { dongId: string }) => d.dongId === red.dongId);
    expect(after.chapNhan).toMatchObject({ lyDo: 'Thầu phụ tự cấp vật liệu chính (giả lập)', mucLucChapNhan: 'DO', nguoiChapNhanId: director.id });
    expect(await t.prisma.auditLog.count({ where: { entityType: 'ContractVersion', entityId: subVersion, action: 'CHAP_NHAN_GIA' } })).toBe(1);
    // Không chặn: đưa vào hiệu lực được dù còn cờ vàng chưa chấp nhận.
    expect(await post(director, `/phien-ban/${subVersion}/hieu-luc`, { ngayHieuLuc: '2026-08-15' })).toMatchObject({ status: 'HIEU_LUC' });
    await post(director, url(red.dongId), { lyDo: 'x' }, 409); // đã hiệu lực
  });

  it('AI-4b dự toán nội bộ: đơn giá nội bộ so dòng BOQ đã gắn; dòng không gắn BOQ hoặc không có đơn giá nội bộ thì không có cờ; người duyệt đang chờ ghi lý do; không chặn duyệt', async () => {
    const budget = await post(editor, `/du-an/${projectId}/chi-phi/du-toan`, { ngayHieuLuc: '2026-09-01' });
    const view = await put(editor, `/du-toan-chi-phi/${budget.id}/dong`, {
      dong: [
        { khoanMucId: codeVl, dongBoqKey: lineA, khoiLuong: '800', donGiaNoiBo: '2200000' }, // −12%: không cờ
        { khoanMucId: codeVl, dongBoqKey: lineB, khoiLuong: '100', donGiaNoiBo: '31000000' }, // +55%: đỏ
        { khoanMucId: codeVl, soTien: '50000000' }, // không gắn BOQ
        { khoanMucId: codeVl, dongBoqKey: lineA, soTien: '10000000' }, // gắn BOQ nhưng không có đơn giá nội bộ
      ],
    });
    expect(view.dong.map((d: { canhBaoGia: { muc: string | null } | null }) => (d.canhBaoGia === null ? 'KHONG' : d.canhBaoGia.muc))).toEqual([null, 'DO', 'KHONG', 'KHONG']);
    expect(view.dong[1].canhBaoGia).toMatchObject({ soVoiDuToan: { donGiaDuToan: '20000000', lechPhanVan: 5500, muc: 'DO' }, dongBoq: { lineKey: lineB }, chapNhan: null });
    expect(view.dong[1].canhBaoGia.noiDung).toBe('Cờ đỏ: đơn giá cao hơn 55,00% so với đơn giá dòng BOQ đã gắn. Chỉ là cảnh báo, không chặn.');
    // Chỉ huy trưởng không xem được số tiền dự toán: không có cờ.
    const seenByChief = await get(chief, `/du-toan-chi-phi/${budget.id}`);
    expect(seenByChief.duocXemSoTien).toBe(false);
    expect(seenByChief.dong.every((d: { canhBaoGia: unknown; donGiaNoiBo: unknown }) => d.canhBaoGia === null && d.donGiaNoiBo === null)).toBe(true);

    const redLine = view.dong[1].id as string;
    const url = (lineId: string) => `/du-toan-chi-phi/${budget.id}/dong/${lineId}/chap-nhan-gia`;
    await post(director, url(redLine), { lyDo: 'x' }, 409); // còn nháp
    await post(editor, `/du-toan-chi-phi/${budget.id}/trinh-duyet`);
    await post(editor, url(redLine), { lyDo: 'x' }, 403); // người lập không có quyền duyệt
    await post(director, url(redLine), { lyDo: '' }, 400);
    await post(director, url(view.dong[0].id), { lyDo: 'x' }, 409); // dòng không có cờ
    await post(director, url('00000000-0000-4000-8000-000000000000'), { lyDo: 'x' }, 404);
    expect(await post(director, url(redLine), { lyDo: 'Giá thép tăng, đã có thay đổi hợp đồng kèm theo (giả lập)' })).toMatchObject({ muc: 'DO', nguoiChapNhanId: director.id });
    const detail = await get(director, `/du-toan-chi-phi/${budget.id}`);
    expect(detail.dong[1].canhBaoGia.chapNhan).toMatchObject({ lyDo: 'Giá thép tăng, đã có thay đổi hợp đồng kèm theo (giả lập)', mucLucChapNhan: 'DO' });
    expect(await t.prisma.auditLog.count({ where: { entityType: 'CostBudget', entityId: budget.id, action: 'CHAP_NHAN_GIA' } })).toBe(1);
    expect(await post(director, `/du-toan-chi-phi/${budget.id}/duyet`)).toMatchObject({ trangThai: 'DA_DUYET' });
    await post(director, url(redLine), { lyDo: 'x' }, 409); // đã duyệt
  });

  it('AI-4b đề xuất vật tư: không gắn cờ, chỉ hiện giá tham khảo trung vị cho người xem được giá mua; chưa đủ số lần mua thì báo thiếu', async () => {
    const supplierId = (await createPartner(t.prisma, 'Nhà cung cấp thép giả lập (AI-4b)', ['NHA_CUNG_CAP'])).id;
    const material = (await post(supply, '/vat-tu', { ma: uniq('THEP'), ten: 'Thép D16 giả lập (AI-4b)', donVi: 'kg' })).id as string;
    const requisition = async (ngay: string) => {
      const r = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay, dong: [{ vatTuId: material, soLuong: '1000' }] });
      await post(chief, `/de-xuat-vat-tu/${r.id}/gui`);
      await post(director, `/de-xuat-vat-tu/${r.id}/duyet`, {});
      return r;
    };
    const source = await requisition('2026-05-01');
    const buy = async (ngay: string, donGia: string) => {
      const o = await post(supply, `/du-an/${projectId}/don-mua`, { ngay, nhaCungCapId: supplierId, dong: [{ dongDeXuatId: source.dong[0].id, soLuong: '1', donGia }] });
      await post(supply, `/don-mua/${o.id}/trinh`);
      await post(director, `/don-mua/${o.id}/duyet`, {});
    };
    await buy('2026-06-01', '15000');
    await buy('2026-07-01', '16000');
    const r = await requisition('2026-11-01');
    const few = await get(supply, `/de-xuat-vat-tu/${r.id}`);
    expect(few.dong[0].giaThamKhao).toMatchObject({ soLanMua: 2, trungVi: null });
    expect(few.dong[0].giaThamKhao.noiDung).toMatch(/cần ít nhất 3 lần/);
    expect(few.dong[0]).not.toHaveProperty('canhBaoGia');
    await buy('2026-08-01', '18000');
    await buy('2026-12-01', '1'); // sau ngày đề xuất: không tính
    const enough = await get(director, `/de-xuat-vat-tu/${r.id}`);
    expect(enough.dong[0].giaThamKhao).toMatchObject({ soLanMua: 3, trungVi: '16000' });
    expect(enough.dong[0].giaThamKhao.chungTu.map((c: { donGia: string }) => c.donGia)).toEqual(['18000', '16000', '15000']);
    expect(enough.dong[0].giaThamKhao.chungTu[0]).toMatchObject({ projectId, soDonMua: expect.stringMatching(/^DM-\d{4}$/) });
    // Chỉ huy trưởng lập đề xuất nhưng không xem được giá mua: không có giá tham khảo.
    expect((await get(chief, `/de-xuat-vat-tu/${r.id}`)).dong[0].giaThamKhao).toBeNull();
    expect((await get(board, `/de-xuat-vat-tu/${r.id}`)).dong[0].giaThamKhao).toMatchObject({ trungVi: '16000' });
  });
});
