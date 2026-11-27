// M11-2 (docs/47 mục 4.4, 4.8): tạo phụ lục nháp từ thay đổi đã chấp thuận (chép BOQ, đổi khối lượng, thêm dòng mới), trạng thái của
// thay đổi theo phụ lục, đẩy thay đổi xuống hợp đồng thầu phụ, xuất Excel sổ thay đổi đã che giá.
// Mục 7: bài 4 (phụ lục từ hai thay đổi, trần thanh toán, hủy phụ lục) và bài 11 (hợp đồng giao thầu, che đơn giá ở API và Excel,
// cảnh báo khi đẩy xuống thầu phụ vượt khối lượng phát sinh dòng cha).
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

describe.skipIf(!hasDatabase)('M11-2: phụ lục từ thay đổi, thầu phụ (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let editor: TestUser;
  let director: TestUser;
  let chief: TestUser;
  let contractId: string;
  let subContractId: string;
  let partUnit: string;
  let lineA: string;
  let subLine: string;

  const base = { loai: 'PHAT_SINH', tieuDe: 'Bổ sung thân trụ T2 (giả lập)', nguonGoc: 'CDT_YEU_CAU', ngaySuViec: '2026-10-05' };
  type Change = { id: string; so: string; trangThai: string; giaTriChapThuan: string | null; dong: { id: string; dongBoqKey: string | null; dongMoiKey: string | null }[]; canhBao: string[]; phuLuc: { id: string; trangThai: string } | null };
  const post = async (user: TestUser, url: string, body?: object, status = 201) => {
    const res = await api(t.app, user).post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const get = async (user: TestUser, url: string) => (await api(t.app, user).get(url).expect(200)).body;
  /** Lập → trình → giám đốc dự án duyệt → gửi (chưa ghi quyết định). */
  const sent = async (dong: object[]): Promise<Change> => {
    const created = await post(editor, `/hop-dong/${contractId}/thay-doi`, { ...base, dong });
    await post(editor, `/thay-doi/${created.id}/trinh-duyet`);
    await post(director, `/thay-doi/${created.id}/duyet`);
    return post(editor, `/thay-doi/${created.id}/gui`);
  };
  const boqOf = async (hopDongId: string, versionId: string) => (await get(editor, `/hop-dong/${hopDongId}/boq?phienBanId=${versionId}`)).dong as { lineKey: string; description: string; quantity: string; unitPrice: string; amount: string }[];
  const ceiling = async () => (await get(editor, `/hop-dong/${contractId}/tran`)).tran as string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (phụ lục từ thay đổi)');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (phụ lục)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập (phụ lục)', ['THAU_PHU']);
    const main = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-PL-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH', thuTu: 1 }],
    });
    contractId = main.id;
    partUnit = main.parts[0].id;
    const add = async (versionId: string, body: Record<string, unknown>) => (await api(t.app, editor).post(`/phien-ban/${versionId}/boq`, body).expect(201)).body.lineKey as string;
    lineA = await add(main.versions[0].id, { phanId: partUnit, noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000' });
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    const sub = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'GIAO_THAU', so: 'HĐTP-PL-01', ngayKy: '2026-08-15', benGiaoId: self.id, benNhanId: subPartner.id, giaTri: '420000000', hopDongChaId: main.id,
      phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    subContractId = sub.id;
    subLine = await add(sub.versions[0].id, { phanId: sub.parts[0].id, noiDung: 'Bê tông thân trụ (giao thầu)', donVi: 'm3', khoiLuong: '200', donGia: '2100000', dongChaLineKey: lineA });
    await activateViaApi(t.app, editor, director, sub.versions[0].id, { ngayHieuLuc: '2026-08-15' });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M11 bài 4: phụ lục nháp từ hai thay đổi đã chấp thuận có đúng khối lượng mới và dòng mới; trần chưa đổi khi còn nháp; hiệu lực → DA_VAO_PHU_LUC và trần tăng đúng tổng chấp thuận; hủy phụ lục → thay đổi về trạng thái đã chấp thuận', async () => {
    // Thay đổi 1: +20 m3 theo đơn giá hợp đồng và một công việc mới → chấp thuận nguyên: 50.000.000 + 4.115.182.
    const first = await sent([{ dongBoqKey: lineA, khoiLuong: '20' }, { phanId: partUnit, noiDung: 'Khoan cọc bổ sung', donVi: 'm', khoiLuong: '3.3333', donGia: '1234567', canCuDonGia: 'DON_GIA_MOI' }]);
    expect(await post(editor, `/thay-doi/${first.id}/ket-qua`, { ketQua: 'CHAP_THUAN', ngay: '2026-11-20', soVanBan: 'QĐ-GL-11' })).toMatchObject({ trangThai: 'CHAP_THUAN', giaTriChapThuan: '54115182' });
    // Thay đổi 2: giảm 10,5 m3 và thêm 2 m3 với đơn giá tương tự → chấp thuận một phần: −10 × 2.500.000 + 2 × 2.600.000 = −19.800.000.
    const second = await sent([{ dongBoqKey: lineA, khoiLuong: '-10.5' }, { dongBoqKey: lineA, khoiLuong: '2', donGia: '2600000', canCuDonGia: 'DON_GIA_TUONG_TU' }]);
    const secondDecided = await post(editor, `/thay-doi/${second.id}/ket-qua`, { ketQua: 'CHAP_THUAN_MOT_PHAN', ngay: '2026-11-21', soVanBan: 'QĐ-GL-12', dong: [{ id: second.dong[0].id, khoiLuong: '-10', donGia: '2500000' }, { id: second.dong[1].id, khoiLuong: '2', donGia: '2600000' }] });
    expect(secondDecided).toMatchObject({ trangThai: 'CHAP_THUAN_MOT_PHAN', giaTriChapThuan: '-19800000' });
    const pending = await sent([{ dongBoqKey: lineA, khoiLuong: '1' }]); // đã gửi, chưa có quyết định

    const body = { thayDoiIds: [first.id, second.id], so: 'PL-01/GL', ngayKy: '2026-11-25', ngayHieuLuc: '2026-11-25' };
    await post(director, `/hop-dong/${contractId}/thay-doi/tao-phu-luc`, body, 403); // cần quyền sửa hợp đồng
    await post(editor, `/hop-dong/${contractId}/thay-doi/tao-phu-luc`, { ...body, thayDoiIds: [first.id, pending.id] }, 409); // chưa được chấp thuận
    await post(editor, `/hop-dong/${subContractId}/thay-doi/tao-phu-luc`, body, 400); // thay đổi của hợp đồng khác
    const made = await post(editor, `/hop-dong/${contractId}/thay-doi/tao-phu-luc`, body);
    expect(made).toMatchObject({ phienBan: { so: 'PL-01/GL', trangThai: 'NHAP', giaTri: '5034315182' }, thayDoi: [first.so, second.so], tongChapThuan: '34315182', soDongDoiKhoiLuong: 1, soDongMoi: 2 });
    const versionId = made.phienBan.id as string;

    // Phụ lục nháp: dòng có sẵn 800 + 20 − 10 = 810; hai dòng mới (công việc mới, và phần đơn giá khác đơn giá hợp đồng).
    const boq = await boqOf(contractId, versionId);
    expect(boq).toHaveLength(3);
    expect(boq.find((l) => l.lineKey === lineA)).toMatchObject({ quantity: '810', unitPrice: '2500000', amount: '2025000000' });
    const fresh = boq.find((l) => l.description === 'Khoan cọc bổ sung')!;
    expect(fresh).toMatchObject({ quantity: '3.3333', unitPrice: '1234567', amount: '4115182' });
    expect(boq.find((l) => l.description === `Bê tông thân trụ C30 (phát sinh ${second.so})`)).toMatchObject({ quantity: '2', unitPrice: '2600000', amount: '5200000' });
    // Thay đổi đã gắn phụ lục nhưng chưa đổi trạng thái; khóa dòng mới ghi lại ở dòng thay đổi; trần chưa đổi khi phụ lục còn nháp.
    const firstNow = (await get(editor, `/thay-doi/${first.id}`)) as Change;
    expect(firstNow).toMatchObject({ trangThai: 'CHAP_THUAN', phuLuc: { id: versionId, trangThai: 'NHAP' } });
    expect(firstNow.dong.map((d) => d.dongMoiKey)).toEqual([null, fresh.lineKey]);
    expect(await ceiling()).toBe('5000000000');
    // Một thay đổi chỉ thuộc một phụ lục chưa hủy.
    await post(editor, `/hop-dong/${contractId}/thay-doi/tao-phu-luc`, { ...body, so: 'PL-02/GL', thayDoiIds: [first.id] }, 409);

    // Phụ lục hiệu lực (luồng duyệt phụ lục có sẵn) → thay đổi DA_VAO_PHU_LUC, trần tăng đúng tổng chấp thuận.
    await activateViaApi(t.app, editor, director, versionId);
    expect([(await get(editor, `/thay-doi/${first.id}`)).trangThai, (await get(editor, `/thay-doi/${second.id}`)).trangThai]).toEqual(['DA_VAO_PHU_LUC', 'DA_VAO_PHU_LUC']);
    expect(await ceiling()).toBe('5034315182');
    expect(BigInt(await ceiling()) - 5_000_000_000n).toBe(54_115_182n - 19_800_000n);
    const payable = ((await get(editor, `/hop-dong/${contractId}/thay-doi/duoc-thanh-toan`)) as { id: string }[]).map((c) => c.id);
    expect(payable).toEqual(expect.arrayContaining([first.id, second.id]));
    expect(payable).not.toContain(pending.id);

    // Hủy phụ lục đã hiệu lực → thay đổi quay về đúng trạng thái đã chấp thuận, gỡ khỏi phụ lục; trần quay về.
    await post(director, `/phien-ban/${versionId}/huy`, { lyDo: 'Hủy phụ lục giả lập', vanBan: 'CV-GL-99' });
    const firstBack = (await get(editor, `/thay-doi/${first.id}`)) as Change;
    expect(firstBack).toMatchObject({ trangThai: 'CHAP_THUAN', phuLuc: null, giaTriChapThuan: '54115182' });
    expect(firstBack.dong.map((d) => d.dongMoiKey)).toEqual([null, null]);
    expect((await get(editor, `/thay-doi/${second.id}`)).trangThai).toBe('CHAP_THUAN_MOT_PHAN');
    expect(await ceiling()).toBe('5000000000');
    // Đưa lại vào phụ lục khác được; hủy phụ lục khi còn nháp cũng gỡ thay đổi ra.
    const again = await post(editor, `/hop-dong/${contractId}/thay-doi/tao-phu-luc`, { thayDoiIds: [first.id], so: 'PL-02/GL' });
    expect(again).toMatchObject({ phienBan: { giaTri: '5054115182' }, soDongDoiKhoiLuong: 1, soDongMoi: 1 });
    expect((await boqOf(contractId, again.phienBan.id)).find((l) => l.lineKey === lineA)).toMatchObject({ quantity: '820', amount: '2050000000' });
    await post(editor, `/phien-ban/${again.phienBan.id}/huy`, { lyDo: 'Lập nhầm (giả lập)' });
    expect(await get(editor, `/thay-doi/${first.id}`)).toMatchObject({ trangThai: 'CHAP_THUAN', phuLuc: null });
    const history = ((await get(editor, `/thay-doi/${first.id}/lich-su`)) as { thaoTac: string }[]).map((h) => h.thaoTac);
    expect(history.slice(-5)).toEqual(['GAN_PHU_LUC', 'VAO_PHU_LUC', 'PHU_LUC_HUY', 'GAN_PHU_LUC', 'PHU_LUC_HUY']);
  });

  it('M11 bài 11: đẩy xuống thầu phụ chép dòng có dòng giao thầu tương ứng với đơn giá giao thầu; vượt khối lượng phát sinh dòng cha thì cảnh báo; hợp đồng giao thầu không có bước gửi; chỉ huy trưởng không thấy đơn giá, thành tiền ở cả API và Excel', async () => {
    const parent = await sent([{ dongBoqKey: lineA, khoiLuong: '8' }, { phanId: partUnit, noiDung: 'Gia cố hố móng (giả lập)', donVi: 'm2', khoiLuong: '15', donGia: '700000', canCuDonGia: 'DON_GIA_MOI' }]);
    await post(editor, `/thay-doi/${parent.id}/ket-qua`, { ketQua: 'CHAP_THUAN', ngay: '2026-11-22', soVanBan: 'QĐ-GL-21' });
    await post(chief, `/thay-doi/${parent.id}/tao-cho-thau-phu`, { hopDongThauPhuId: subContractId }, 403);
    await post(editor, `/thay-doi/${parent.id}/tao-cho-thau-phu`, { hopDongThauPhuId: contractId }, 400); // không phải hợp đồng giao thầu con
    const child = await post(editor, `/thay-doi/${parent.id}/tao-cho-thau-phu`, { hopDongThauPhuId: subContractId });
    // Chỉ dòng có dòng giao thầu tương ứng được chép; đơn giá lấy theo hợp đồng giao thầu (2.100.000), không phải đơn giá của 368.
    expect(child).toMatchObject({ trangThai: 'NHAP', chieuHopDong: 'GIAO_THAU', hopDongId: subContractId, thayDoiChaId: parent.id, giaTriDeNghi: '16800000' });
    expect(child.dong).toHaveLength(1);
    expect(child.dong[0]).toMatchObject({ dongBoqKey: subLine, khoiLuong: '8.0000', unitPrice: '2100000', canCuDonGia: 'DON_GIA_HOP_DONG', amount: '16800000' });
    expect(child.canhBao.filter((w: string) => w.includes('vượt khối lượng phát sinh'))).toEqual([]);
    expect((await get(editor, `/thay-doi/${parent.id}`)).thayDoiThauPhu).toEqual([{ id: child.id, so: child.so, hopDongId: subContractId, trangThai: 'NHAP' }]);

    // Người lập sửa được: nâng lên 9 m3, vượt 8 m3 phát sinh của dòng cha → cảnh báo, không chặn.
    const raised = (await api(t.app, editor).put(`/thay-doi/${child.id}`, { tieuDe: child.tieuDe, nguonGoc: 'CDT_YEU_CAU', ngaySuViec: '2026-10-05', dong: [{ dongBoqKey: subLine, khoiLuong: '9' }] }).expect(200)).body;
    expect(raised.canhBao.filter((w: string) => w.includes('vượt'))).toEqual([`Dòng "Bê tông thân trụ C30": tổng khối lượng phát sinh cho thầu phụ 9.0000 vượt khối lượng phát sinh 8.0000 của dòng cha theo thay đổi ${parent.so}.`]);
    // Hợp đồng giao thầu: không có bước gửi, duyệt đủ cấp là chấp thuận.
    await post(editor, `/thay-doi/${child.id}/trinh-duyet`);
    await post(editor, `/thay-doi/${child.id}/gui`, undefined, 409);
    const approved = await post(director, `/thay-doi/${child.id}/duyet`);
    expect(approved).toMatchObject({ trangThai: 'CHAP_THUAN', giaTriChapThuan: '18900000' });
    expect(approved.canhBao.join(' ')).toContain('vượt khối lượng phát sinh 8.0000');

    // Chỉ huy trưởng: API che đơn giá, thành tiền của thay đổi trên hợp đồng giao thầu.
    const seen = await get(chief, `/thay-doi/${child.id}`);
    expect(seen).toMatchObject({ giaTriDeNghi: null, giaTriChapThuan: null, daCheDonGia: true });
    expect(seen.dong[0]).toMatchObject({ khoiLuong: '9.0000', unitPrice: null, amount: null, approvedUnitPrice: null, approvedAmount: null, daCheDonGia: true });
    // Excel: cùng lớp che trường — dòng của hợp đồng giao thầu không lộ đơn giá, thành tiền; dòng của hợp đồng nhận thầu vẫn có.
    const sheet = async (user: TestUser, query = '') => {
      const file = await api(t.app, user)
        .get(`/du-an/${projectId}/thay-doi/xuat-excel${query}`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(file.body as ArrayBuffer);
      return wb.worksheets[0].getSheetValues().flat().map(String).join(' | ');
    };
    const hidden = await sheet(chief, `?hopDongId=${subContractId}`);
    expect(hidden).toContain('Bê tông thân trụ (giao thầu)');
    expect(hidden).toContain('9.0000');
    expect(hidden).toContain('(không có quyền xem)');
    for (const secret of ['2100000', '18900000']) expect(hidden).not.toContain(secret);
    const whole = await sheet(chief);
    expect(whole).toContain('Gia cố hố móng (giả lập)');
    expect(whole).toContain('10500000'); // 15 × 700.000 của hợp đồng nhận thầu: chỉ huy trưởng vẫn thấy
    expect(whole).not.toContain('18900000');
    const open = await sheet(editor, `?hopDongId=${subContractId}`);
    expect(open).toContain('2100000');
    expect(open).toContain('18900000');
    expect(open).not.toContain('(không có quyền xem)');

    // Thay đổi của thầu phụ vào phụ lục hợp đồng giao thầu: 200 + 9 = 209 (SUB-01 có sẵn kiểm tra khi phụ lục hiệu lực).
    const made = await post(editor, `/hop-dong/${subContractId}/thay-doi/tao-phu-luc`, { thayDoiIds: [child.id], so: 'PLTP-01/GL', ngayKy: '2026-11-26', ngayHieuLuc: '2026-11-26' });
    expect(made).toMatchObject({ phienBan: { giaTri: '438900000' }, soDongDoiKhoiLuong: 1, soDongMoi: 0 });
    expect((await boqOf(subContractId, made.phienBan.id))[0]).toMatchObject({ quantity: '209', amount: '438900000' });
    await activateViaApi(t.app, editor, director, made.phienBan.id);
    expect((await get(editor, `/thay-doi/${child.id}`)).trangThai).toBe('DA_VAO_PHU_LUC');
    // Thay đổi đã hủy thì không đẩy xuống thầu phụ.
    const dropped = await sent([{ dongBoqKey: lineA, khoiLuong: '1' }]);
    await post(editor, `/thay-doi/${dropped.id}/huy`, { lyDo: 'Rút (giả lập)' });
    await post(editor, `/thay-doi/${dropped.id}/tao-cho-thau-phu`, { hopDongThauPhuId: subContractId }, 409);
  });
});
