// M18-2b (docs/51 mục M18.6): API ô "Chỉ tiêu kỳ này" ở tổng quan lãnh đạo (GET /chi-tieu/ky-nay) và các thao tác sửa mà màn hình mới
// dùng: sửa dòng bộ đang theo dõi (tổng trọng số vẫn phải đủ 10.000 — kiểm thử M18 số 5), thôi dùng mẫu, lập bộ đơn vị với chỉ tiêu
// nhập tay. Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe.skipIf(!hasDatabase)('M18-2b: chỉ tiêu kỳ này, sửa dòng, mẫu, bộ đơn vị (PostgreSQL)', () => {
  let t: TestApp;
  let p1: string;
  let p2: string;
  let board: TestUser;
  let chief1: TestUser;
  let engineer: TestUser;
  let unitId: string;
  const code = uniq('KT_NHAP_TAY').toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  const band = (nguong: number | string, diem: string) => ({ nguong: String(nguong), diem });

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);

  beforeAll(async () => {
    t = await createTestApp();
    p1 = await createProject(t.prisma, 'Dự án chỉ tiêu kỳ này 1 giả lập');
    p2 = await createProject(t.prisma, 'Dự án chỉ tiêu kỳ này 2 giả lập');
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    chief1 = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: p1 }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: p1 }]);
    unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Phòng chỉ tiêu 2b giả lập', type: 'PHONG', validFrom: new Date('2026-01-01T00:00:00Z') } })).id;
    await post(board, '/chi-tieu/dinh-nghia', { ma: code, ten: 'Hồ sơ đúng hạn (giả lập)', donVi: 'PHAN_VAN', chieuTot: 'CAO_TOT', apDung: ['DU_AN', 'DON_VI'] });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('chỉ tiêu kỳ này: mỗi dự án một bộ có kỳ chứa ngày xem, ưu tiên tháng; tổng điểm như chi tiết bộ; lọc theo phạm vi; không có quyền thì rỗng', async () => {
    // Dự án 1: bộ quý và bộ tháng 11 cùng chứa 15/11 → lấy bộ tháng. Dự án 2: chỉ có bộ năm.
    const quarter = await post(board, '/chi-tieu/bo', { doiTuong: 'DU_AN', duAnId: p1, loaiKy: 'QUY', tuNgay: '2026-10-01', denNgay: '2026-12-31' });
    const month = await post(board, '/chi-tieu/bo', { doiTuong: 'DU_AN', duAnId: p1, loaiKy: 'THANG', tuNgay: '2026-11-01', denNgay: '2026-11-30' });
    await post(board, '/chi-tieu/bo', { doiTuong: 'DU_AN', duAnId: p1, loaiKy: 'THANG', tuNgay: '2026-10-01', denNgay: '2026-10-31' }); // kỳ khác, không lấy
    const year = await post(board, '/chi-tieu/bo', { doiTuong: 'DU_AN', duAnId: p2, loaiKy: 'NAM', tuNgay: '2026-01-01', denNgay: '2026-12-31' });
    expect(quarter.id).not.toBe(month.id);

    const lines = await put(board, `/chi-tieu/bo/${month.id}/dong`, { dong: [{ maChiTieu: code, trongSoPhanVan: 10_000, bac: [band(9000, '10'), band(5000, '5')] }] });
    await post(board, `/chi-tieu/bo/${month.id}/theo-doi`);
    await post(board, `/chi-tieu/bo/${month.id}/dong/${lines.dong[0].id}/nhap-tay`, { giaTri: '6000', minhChung: 'Sổ hồ sơ tháng 11 (giả lập)' });
    const detail = await get(board, `/chi-tieu/bo/${month.id}`);
    expect(detail.tongDiem).toBe('5.0000');

    const all = await get(board, '/chi-tieu/ky-nay?ngay=2026-11-15');
    expect(all.ngay).toBe('2026-11-15');
    const mine = all.duAn.filter((r: { duAnId: string }) => r.duAnId === p1 || r.duAnId === p2);
    expect(mine).toHaveLength(2);
    const r1 = mine.find((r: { duAnId: string }) => r.duAnId === p1);
    expect(r1).toMatchObject({ boId: month.id, loaiKy: 'THANG', tuNgay: '2026-11-01', denNgay: '2026-11-30', trangThai: 'DANG_THEO_DOI', tongDiem: detail.tongDiem, soChiTieu: 1 });
    expect(mine.find((r: { duAnId: string }) => r.duAnId === p2)).toMatchObject({ boId: year.id, loaiKy: 'NAM', tongDiem: '0.0000', soChiTieu: 0 });

    // Ngày khác: tháng 10 → bộ tháng 10 của dự án 1.
    const oct = await get(board, '/chi-tieu/ky-nay?ngay=2026-10-20');
    expect(oct.duAn.find((r: { duAnId: string }) => r.duAnId === p1)).toMatchObject({ loaiKy: 'THANG', tuNgay: '2026-10-01' });

    // Chỉ huy trưởng dự án 1 chỉ thấy dự án mình; kỹ thuật (không có quyền chỉ tiêu) nhận danh sách rỗng, không lỗi.
    const chiefView = await get(chief1, '/chi-tieu/ky-nay?ngay=2026-11-15');
    expect(chiefView.duAn.map((r: { duAnId: string }) => r.duAnId)).toEqual([p1]);
    expect(await get(engineer, '/chi-tieu/ky-nay?ngay=2026-11-15')).toEqual({ ngay: '2026-11-15', duAn: [] });
    await get(board, '/chi-tieu/ky-nay?ngay=15-11-2026', 400);
  });

  it('kiểm thử M18 số 5 (sửa dòng khi đang theo dõi): ghi lại dòng phải giữ đủ 10.000; bộ đã chốt không sửa dòng', async () => {
    const card = await post(board, '/chi-tieu/bo', { doiTuong: 'DU_AN', duAnId: p2, loaiKy: 'THANG', tuNgay: '2026-09-01', denNgay: '2026-09-30' });
    await put(board, `/chi-tieu/bo/${card.id}/dong`, { dong: [{ maChiTieu: code, mucTieu: '9000', trongSoPhanVan: 4000, bac: [band(9000, '10')] }] }); // nháp: chưa cần đủ
    await post(board, `/chi-tieu/bo/${card.id}/theo-doi`, undefined, 400);
    await put(board, `/chi-tieu/bo/${card.id}/dong`, { dong: [{ maChiTieu: code, mucTieu: '9000', trongSoPhanVan: 10_000, bac: [band(9000, '10')] }] });
    await post(board, `/chi-tieu/bo/${card.id}/theo-doi`);
    const bad = await put(board, `/chi-tieu/bo/${card.id}/dong`, { dong: [{ maChiTieu: code, trongSoPhanVan: 7000, bac: [band(9000, '10')] }] }, 400);
    expect(JSON.stringify(bad)).toContain('10.000');
    const edited = await put(board, `/chi-tieu/bo/${card.id}/dong`, { dong: [{ maChiTieu: code, mucTieu: '9500', trongSoPhanVan: 10_000, bac: [band(9500, '10'), band(8000, '7.5')] }] });
    expect(edited.dong[0]).toMatchObject({ mucTieu: '9500', bac: [{ nguong: '9500', diem: '10' }, { nguong: '8000', diem: '7.5' }] });
    await put(chief1, `/chi-tieu/bo/${card.id}/dong`, { dong: [] }, 404); // không xem được dự án 2
  });

  it('mẫu thôi dùng không lập bộ mới được, dùng lại thì được; bộ đơn vị lập từ mẫu đơn vị với chỉ tiêu nhập tay', async () => {
    const dong = [{ maChiTieu: code, mucTieu: null, trongSoPhanVan: 10_000, bac: [band(9000, '10'), band(0, '0')] }];
    const tpl = await post(board, '/chi-tieu/mau', { ten: 'Mẫu phòng ban giả lập', doiTuong: 'DON_VI', dong });
    await put(board, `/chi-tieu/mau/${tpl.id}`, { ten: tpl.ten, doiTuong: 'DON_VI', dangDung: false, dong });
    const period = { doiTuong: 'DON_VI', donViId: unitId, loaiKy: 'THANG', tuNgay: '2026-11-01', denNgay: '2026-11-30', mauId: tpl.id };
    await post(board, '/chi-tieu/bo', period, 400);
    await put(chief1, `/chi-tieu/mau/${tpl.id}`, { ten: tpl.ten, doiTuong: 'DON_VI', dangDung: true, dong }, 403);
    await put(board, `/chi-tieu/mau/${tpl.id}`, { ten: tpl.ten, doiTuong: 'DON_VI', dangDung: true, dong });
    const unitCard = await post(board, '/chi-tieu/bo', period);
    expect(unitCard).toMatchObject({ doiTuong: 'DON_VI', donViId: unitId, tongTrongSoPhanVan: 10_000 });
    expect(unitCard.dong.map((l: { maChiTieu: string }) => l.maChiTieu)).toEqual([code]);
    // Bộ đơn vị không vào ô "Chỉ tiêu kỳ này" theo dự án.
    const now = await get(board, '/chi-tieu/ky-nay?ngay=2026-11-15');
    expect(now.duAn.some((r: { boId: string }) => r.boId === unitCard.id)).toBe(false);
  });
});
