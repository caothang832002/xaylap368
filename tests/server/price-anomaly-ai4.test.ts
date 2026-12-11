// AI-4 (docs/75 mục AI-4): cảnh báo đơn giá bất thường ở đơn mua — so trung vị các lần mua cùng vật tư trong 12 tháng (cần ít nhất
// 3 lần), cờ vàng quá ±20%, đỏ quá ±50% (cấu hình); chỉ cảnh báo, không chặn; người duyệt ghi lý do chấp nhận; người không có quyền
// xem giá không thấy cờ; trung vị chỉ tính đơn mua của dự án người xem được thấy giá. Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  checkPrice, DEFAULT_PRICE_ANOMALY_CONFIG, describeCheck, deviationBp, flagLevel, medianPrice, priceAnomalyConfigFrom, windowStart, worseFlag,
} from '../../app/server/src/ai/price-anomaly-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const cfg = DEFAULT_PRICE_ANOMALY_CONFIG;

describe('AI-4: hàm thuần cảnh báo đơn giá', () => {
  it('trung vị bằng số nguyên đồng: lẻ lấy số giữa, chẵn lấy trung bình hai số giữa làm tròn nửa lên; rỗng là null', () => {
    expect(medianPrice([])).toBeNull();
    expect(medianPrice([1_200_000n, 1_000_000n, 1_100_000n])).toBe(1_100_000n);
    expect(medianPrice([1n, 2n])).toBe(2n); // 1,5 → nửa lên
    expect(medianPrice([10n, 30n, 20n, 40n])).toBe(25n);
    expect(medianPrice([900_000_000_000_000_001n, 900_000_000_000_000_002n])).toBe(900_000_000_000_000_002n);
  });

  it('phần vạn lệch cắt phần lẻ; đúng bằng ngưỡng chưa gắn cờ; quá 20% vàng, quá 50% đỏ, cả hai chiều', () => {
    expect(deviationBp(1_400_000n, 1_100_000n)).toBe(2727);
    expect(deviationBp(800_000n, 1_100_000n)).toBe(-2727);
    expect(deviationBp(1n, 0n)).toBeNull();
    expect(flagLevel(2000, cfg)).toBeNull();
    expect(flagLevel(2001, cfg)).toBe('VANG');
    expect(flagLevel(-2001, cfg)).toBe('VANG');
    expect(flagLevel(5000, cfg)).toBe('VANG');
    expect(flagLevel(5001, cfg)).toBe('DO');
    expect(flagLevel(-6000, cfg)).toBe('DO');
    expect(flagLevel(null, cfg)).toBeNull();
    expect(worseFlag('VANG', 'DO')).toBe('DO');
    expect(worseFlag(null, 'VANG')).toBe('VANG');
    expect(worseFlag(null, null)).toBeNull();
  });

  it('cấu hình hỏng về mặc định; ngưỡng đỏ nhỏ hơn vàng thì cả hai về mặc định', () => {
    expect(priceAnomalyConfigFrom(null)).toEqual({ nguongVangPhanVan: 2000, nguongDoPhanVan: 5000, soLanMuaToiThieu: 3, soThangSoSanh: 12 });
    expect(priceAnomalyConfigFrom({ nguongVangPhanVan: 3000, nguongDoPhanVan: 1000 })).toMatchObject({ nguongVangPhanVan: 2000, nguongDoPhanVan: 5000 });
    expect(priceAnomalyConfigFrom({ nguongVangPhanVan: 1500, soLanMuaToiThieu: 0, soThangSoSanh: 6.5 })).toEqual({ nguongVangPhanVan: 1500, nguongDoPhanVan: 5000, soLanMuaToiThieu: 3, soThangSoSanh: 12 });
  });

  it('cửa sổ 12 tháng theo lịch; ngày 31 lùi vào tháng ngắn về ngày cuối tháng', () => {
    expect(windowStart(day('2026-11-05'), 12)).toEqual(day('2025-11-05'));
    expect(windowStart(day('2026-03-31'), 1)).toEqual(day('2026-02-28'));
    expect(windowStart(day('2026-01-15'), 2)).toEqual(day('2025-11-15'));
  });

  it('kiểm một dòng: chưa đủ số lần mua thì không so trung vị; có đơn giá dự toán thì so thêm và lấy cờ nặng hơn', () => {
    const s = (n: bigint) => ({ unitCost: n, source: String(n) });
    expect(checkPrice(1n, [], null, cfg)).toBeNull();
    const few = checkPrice(5_000_000n, [s(1_000_000n), s(1_100_000n)], null, cfg)!;
    expect(few).toMatchObject({ muc: null, soVoiTrungVi: { soLanMua: 2, trungVi: null, lechPhanVan: null, muc: null }, soVoiDuToan: null });
    expect(describeCheck(few, 3, 12)).toMatch(/mới có 2 lần mua trong 12 tháng, cần ít nhất 3 lần/);
    const red = checkPrice(1_700_000n, [s(1_000_000n), s(1_100_000n), s(1_200_000n)], 1_600_000n, cfg)!;
    expect(red).toMatchObject({ muc: 'DO', soVoiTrungVi: { trungVi: 1_100_000n, lechPhanVan: 5454, muc: 'DO', chungTu: ['1000000', '1100000', '1200000'] }, soVoiDuToan: { donGiaDuToan: 1_600_000n, lechPhanVan: 625, muc: null } });
    expect(describeCheck(red, 3, 12)).toBe('Cờ đỏ: đơn giá cao hơn 54,54% so với trung vị 3 lần mua trong 12 tháng; cao hơn 6,25% so với đơn giá dự toán. Chỉ là cảnh báo, không chặn.');
    // Chỉ lệch dự toán: vẫn gắn cờ dù chưa đủ lần mua.
    expect(checkPrice(700_000n, [], 1_000_000n, cfg)).toMatchObject({ muc: 'VANG', soVoiDuToan: { lechPhanVan: -3000 } });
  });
});

describe.skipIf(!hasDatabase)('AI-4: cờ đơn giá trên đơn mua (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let chief: TestUser;
  let director: TestUser;
  let supply: TestUser;
  let keeper: TestUser;
  let board: TestUser;
  let admin: TestUser;
  let otherChief: TestUser;
  let otherDirector: TestUser;
  let otherSupply: TestUser;
  let supplierId: string;
  let material: string;
  let reqLine: string;
  let otherReqLine: string;

  const call = async (method: 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = await api(t.app, user)[method](url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  const get = async (user: TestUser, url: string, status = 200) => {
    const res = await api(t.app, user).get(url);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const draft = (by: TestUser, pid: string, line: string, ngay: string, donGia: string) =>
    post(by, `/du-an/${pid}/don-mua`, { ngay, nhaCungCapId: supplierId, dong: [{ dongDeXuatId: line, soLuong: '1', donGia }] });
  const approved = async (by: TestUser, approver: TestUser, pid: string, line: string, ngay: string, donGia: string) => {
    const o = await draft(by, pid, line, ngay, donGia);
    await post(by, `/don-mua/${o.id}/trinh`);
    return post(approver, `/don-mua/${o.id}/duyet`, {});
  };
  const requisition = async (by: TestUser, approver: TestUser, pid: string) => {
    const r = await post(by, `/du-an/${pid}/de-xuat-vat-tu`, { ngay: '2025-05-01', dong: [{ vatTuId: material, soLuong: '1000' }] });
    await post(by, `/de-xuat-vat-tu/${r.id}/gui`);
    await post(approver, `/de-xuat-vat-tu/${r.id}/duyet`, {});
    return r.dong[0].id as string;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cảnh báo đơn giá giả lập');
    otherProjectId = await createProject(t.prisma, 'Dự án khác cảnh báo đơn giá giả lập');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    otherChief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    otherDirector = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: otherProjectId }]);
    otherSupply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: otherProjectId }]);
    supplierId = (await createPartner(t.prisma, 'Nhà cung cấp đá giả lập (AI-4)', ['NHA_CUNG_CAP'])).id;
    material = (await post(supply, '/vat-tu', { ma: uniq('DA'), ten: 'Đá 1x2 giả lập (AI-4)', donVi: 'm3' })).id;
    reqLine = await requisition(chief, director, projectId);
    otherReqLine = await requisition(otherChief, otherDirector, otherProjectId);
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'CANH_BAO_DON_GIA' } });
    await t?.close();
  });

  it('chưa đủ 3 lần mua trong 12 tháng: có số liệu nhưng không gắn cờ; lần mua quá 12 tháng không tính', async () => {
    await approved(supply, director, projectId, reqLine, '2025-06-01', '100'); // quá 12 tháng trước 05/11/2026: không tính
    await approved(supply, director, projectId, reqLine, '2026-02-10', '1000000');
    await approved(supply, director, projectId, reqLine, '2026-06-10', '1200000');
    const o = await draft(supply, projectId, reqLine, '2026-11-05', '5000000');
    expect(o.dong[0].canhBaoGia).toMatchObject({ muc: null, soVoiTrungVi: { soLanMua: 2, trungVi: null }, soVoiDuToan: null, chapNhan: null });
    expect(o.dong[0].canhBaoGia.noiDung).toMatch(/cần ít nhất 3 lần/);
    await post(supply, `/don-mua/${o.id}/huy`, { lyDo: 'Đơn thử (giả lập)' });
  });

  it('đủ 3 lần: lệch quá 20% cờ vàng, quá 50% cờ đỏ, trong ngưỡng không cờ; không chặn lưu, trình, duyệt; thủ kho không xem được', async () => {
    await approved(supply, director, projectId, reqLine, '2026-09-10', '1100000');
    // Đơn ở dự án khác giá rất thấp: giám đốc dự án này không có quyền xem giá ở đó nên không tính vào trung vị của họ.
    await approved(otherSupply, otherDirector, otherProjectId, otherReqLine, '2026-10-01', '10');

    const ok = await draft(supply, projectId, reqLine, '2026-11-05', '1300000');
    expect(ok.dong[0].canhBaoGia).toMatchObject({ muc: null, soVoiTrungVi: { soLanMua: 3, trungVi: '1100000', lechPhanVan: 1818, muc: null } });
    const yellow = await draft(supply, projectId, reqLine, '2026-11-05', '1400000');
    expect(yellow.dong[0].canhBaoGia).toMatchObject({ muc: 'VANG', soVoiTrungVi: { trungVi: '1100000', lechPhanVan: 2727 } });
    expect(yellow.dong[0].canhBaoGia.noiDung).toBe('Cờ vàng: đơn giá cao hơn 27,27% so với trung vị 3 lần mua trong 12 tháng. Chỉ là cảnh báo, không chặn.');
    const red = await draft(supply, projectId, reqLine, '2026-11-05', '1700000');
    expect(red.dong[0].canhBaoGia).toMatchObject({ muc: 'DO', soVoiTrungVi: { lechPhanVan: 5454 } });
    expect(red.dong[0].canhBaoGia.soVoiTrungVi.chungTu.map((c: { donGia: string }) => c.donGia)).toEqual(['1100000', '1200000', '1000000']);
    expect(red.dong[0].canhBaoGia.soVoiTrungVi.chungTu[0]).toMatchObject({ projectId, soDonMua: expect.stringMatching(/^DM-\d{4}$/) });

    // Ban giám đốc thấy giá mọi dự án: có 4 lần mua (kể cả đơn giá 10 đồng ở dự án khác) → trung vị khác.
    const seenByBoard = await get(board, `/don-mua/${red.id}`);
    expect(seenByBoard.dong[0].canhBaoGia.soVoiTrungVi).toMatchObject({ soLanMua: 4, trungVi: '1050000' });
    // Người không có quyền xem giá không thấy đơn mua, không thấy cờ.
    await get(keeper, `/don-mua/${red.id}`, 403);
    await get(otherDirector, `/don-mua/${red.id}`, 404);

    // Không chặn: trình và duyệt được đơn cờ đỏ.
    await post(supply, `/don-mua/${yellow.id}/trinh`);
    expect(await post(director, `/don-mua/${yellow.id}/duyet`, {})).toMatchObject({ trangThai: 'DA_DUYET' });
    await post(supply, `/don-mua/${ok.id}/huy`, { lyDo: 'Đơn thử (giả lập)' });
    await post(supply, `/don-mua/${red.id}/huy`, { lyDo: 'Đơn thử (giả lập)' });
  });

  it('người duyệt ghi lý do chấp nhận cờ: chỉ người đang được chờ duyệt, phải có lý do, dòng phải có cờ, đơn phải đang chờ duyệt; có lưu vết', async () => {
    const red = await draft(supply, projectId, reqLine, '2026-11-06', '2000000');
    await post(director, `/don-mua/${red.id}/dong/${red.dong[0].id}/chap-nhan-gia`, { lyDo: 'Giá thị trường tăng (giả lập)' }, 409); // còn nháp
    await post(supply, `/don-mua/${red.id}/trinh`);
    await post(supply, `/don-mua/${red.id}/dong/${red.dong[0].id}/chap-nhan-gia`, { lyDo: 'Tự chấp nhận (giả lập)' }, 403); // người lập
    await post(board, `/don-mua/${red.id}/dong/${red.dong[0].id}/chap-nhan-gia`, { lyDo: 'Không thuộc bậc (giả lập)' }, 403); // đơn nhỏ: bậc giám đốc dự án
    await post(keeper, `/don-mua/${red.id}/dong/${red.dong[0].id}/chap-nhan-gia`, { lyDo: 'x' }, 403);
    await post(director, `/don-mua/${red.id}/dong/${red.dong[0].id}/chap-nhan-gia`, { lyDo: '  ' }, 400);
    await post(director, `/don-mua/${red.id}/dong/00000000-0000-4000-8000-000000000000/chap-nhan-gia`, { lyDo: 'x' }, 404);
    expect(await post(director, `/don-mua/${red.id}/dong/${red.dong[0].id}/chap-nhan-gia`, { lyDo: 'Đá khan hiếm mùa mưa (giả lập)' })).toMatchObject({ muc: 'DO', nguoiChapNhanId: director.id });
    await post(director, `/don-mua/${red.id}/dong/${red.dong[0].id}/chap-nhan-gia`, { lyDo: 'Đá khan hiếm, đã hỏi 3 nhà cung cấp (giả lập)' });
    const view = await get(supply, `/don-mua/${red.id}`);
    expect(view.dong[0].canhBaoGia).toMatchObject({ muc: 'DO', chapNhan: { lyDo: 'Đá khan hiếm, đã hỏi 3 nhà cung cấp (giả lập)', mucLucChapNhan: 'DO', nguoiChapNhanId: director.id } });
    const audits = await t.prisma.auditLog.findMany({ where: { entityId: red.id, action: 'CHAP_NHAN_GIA' } });
    expect(audits).toHaveLength(2);
    expect(await post(director, `/don-mua/${red.id}/duyet`, {})).toMatchObject({ trangThai: 'DA_DUYET' });

    // Dòng trong ngưỡng: không có cờ để chấp nhận.
    const ok = await draft(supply, projectId, reqLine, '2026-11-06', '1150000');
    await post(supply, `/don-mua/${ok.id}/trinh`);
    await post(director, `/don-mua/${ok.id}/dong/${ok.dong[0].id}/chap-nhan-gia`, { lyDo: 'x' }, 409);
    await post(director, `/don-mua/${ok.id}/tra-lai`, { lyDo: 'Đơn thử (giả lập)' });
  });

  it('cấu hình ngưỡng: chỉ quản trị sửa, ngưỡng đỏ không nhỏ hơn vàng, có lưu vết; đổi ngưỡng thì cờ đổi theo', async () => {
    expect(await get(supply, '/cau-hinh/canh-bao-don-gia')).toEqual({ nguongVangPhanVan: 2000, nguongDoPhanVan: 5000, soLanMuaToiThieu: 3, soThangSoSanh: 12 });
    await put(director, '/cau-hinh/canh-bao-don-gia', { nguongVangPhanVan: 3000 }, 403);
    await put(admin, '/cau-hinh/canh-bao-don-gia', { nguongVangPhanVan: 6000 }, 400);
    await put(admin, '/cau-hinh/canh-bao-don-gia', { soLanMuaToiThieu: 0 }, 400);
    expect(await put(admin, '/cau-hinh/canh-bao-don-gia', { nguongVangPhanVan: 3000, soThangSoSanh: 6 })).toEqual({ nguongVangPhanVan: 3000, nguongDoPhanVan: 5000, soLanMuaToiThieu: 3, soThangSoSanh: 6 });
    expect(await t.prisma.auditLog.count({ where: { entityId: 'CANH_BAO_DON_GIA' } })).toBeGreaterThan(0);
    // Trong 6 tháng trước 05/11/2026 (từ 05/05/2026): các đơn đã duyệt 10/06, 10/09, 05/11 của dự án (đơn 06/11 sau ngày đơn) → đủ 3 lần, trung vị 1.200.000.
    const o = await draft(supply, projectId, reqLine, '2026-11-05', '1400000');
    expect(o.dong[0].canhBaoGia.soVoiTrungVi.chungTu.every((c: { ngay: string }) => c.ngay >= '2026-05-05')).toBe(true);
    expect(o.dong[0].canhBaoGia.muc).toBeNull(); // 1.400.000 so trung vị: lệch dưới 30%
    await post(supply, `/don-mua/${o.id}/huy`, { lyDo: 'Đơn thử (giả lập)' });
    await t.prisma.appSetting.deleteMany({ where: { key: 'CANH_BAO_DON_GIA' } });
  });
});
