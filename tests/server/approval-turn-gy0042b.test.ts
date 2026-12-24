// GY-0042b (phiếu GY-0040, GY-0042; anh Cao Thắng duyệt 24/12/2026): bảng hạn mức mẫu 368 giao các cấp duyệt trả hóa đơn nhà cung cấp và duyệt kỳ thanh toán cho
// Ban điều hành khu vực, Phòng Tổng hợp, PGĐ khu vực, Phòng Tài chính, PGĐ thường trực — những vai trò không có quyền duyệt chung của phân hệ. Người đang đến lượt
// mở và duyệt được ĐÚNG chứng từ đó; chưa tới lượt, hết lượt, chứng từ khác thì không. Quyền gốc của vai trò không đổi. Dữ liệu đều là giả lập.
// Các cấp của mẫu 368 được đặt thẳng vào phiên duyệt (không bật bảng hạn mức thật để khỏi đụng các tệp kiểm thử chạy song song).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '../../app/server/src/generated/prisma/enums.js';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { GY0040C_UNIT } from '../../app/server/src/seed/fake-company-gy0040c.js';
import { GY0042B_UNIT, openInvoiceApprovals } from '../../app/server/src/seed/fake-company-gy0042b.js';
import { companyUnits, lateUnits } from '../../app/server/src/seed/fake-company-loader.js';
import type { ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

type Who = 'ketoan' | 'ktt' | 'vattu' | 'kho' | 'gdda' | 'cht' | 'bdh' | 'bdhKhac' | 'pth' | 'pgd' | 'pgdtt' | 'hopdong' | 'kythuat';
const template = JSON.parse(readFileSync(join(__dirname, '../../app/server/config-templates/mau-368.json'), 'utf8')) as { hanMuc: { loai: string; bac: { cap: object[] }[] }[] };
const levels368 = (docType: string, tier = 0) => template.hanMuc.find((h) => h.loai === docType)!.bac[tier]!.cap.map((c, i) => ({ ...c, cap: i + 1 }));

describe('GY-0042b: quyền gốc của vai trò không đổi', () => {
  it('Ban điều hành khu vực vẫn không có quyền xem công nợ, duyệt trả, duyệt kỳ thanh toán nói chung', () => {
    for (const p of ['CONG_NO_NCC_XEM', 'HOA_DON_NCC_DUYET_TRA', 'THANH_TOAN_DUYET', 'DONG_TIEN_XEM', 'LUONG_XEM'] as const) expect(ROLE_PERMISSIONS.BAN_DIEU_HANH_KV).not.toContain(p);
    expect(ROLE_PERMISSIONS.PHONG_TONG_HOP).not.toContain('HOA_DON_NCC_DUYET_TRA');
  });
});

describe('GY-0042b: phần nạp bù cho hóa đơn cũ', () => {
  it('là phần GL-8 trở đi, đứng ngay sau GY-0040c', () => {
    const units = companyUnits(JSON.parse(readFileSync(join(__dirname, '../../data/gia-lap/cong-ty-gia-lap.json'), 'utf8')));
    expect(lateUnits(units)).toContain(GY0042B_UNIT);
    expect(units.indexOf(GY0042B_UNIT)).toBe(units.indexOf(GY0040C_UNIT) + 1);
  });

  it('chỉ đối chiếu lại hóa đơn chờ duyệt chưa có phiên đang duyệt', async () => {
    const posts: string[] = [];
    const client = {
      call: async (method: string, path: string) => {
        if (method === 'POST') return void posts.push(path);
        if (path === '/du-an/p1/hoa-don-nha-cung-cap?trangThai=CHO_DUYET') return [{ id: 'cu' }, { id: 'da-trong-luong' }, { id: 'phien-huy' }];
        if (path.endsWith('=da-trong-luong')) return { lanTrinh: [{ trangThai: 'HUY' }, { trangThai: 'DANG_DUYET' }] };
        if (path.endsWith('=phien-huy')) return { lanTrinh: [{ trangThai: 'HUY' }] };
        return path.startsWith('/luong-duyet') ? { lanTrinh: [] } : [];
      },
    } as unknown as ApiClient;
    expect(await openInvoiceApprovals(client, 'qt', ['p1', 'p2'])).toBe(2);
    expect(posts).toEqual(['/hoa-don-nha-cung-cap/cu/doi-chieu-lai', '/hoa-don-nha-cung-cap/phien-huy/doi-chieu-lai']);
  });
});

describe.skipIf(!hasDatabase)('GY-0042b: người đang đến lượt duyệt được đúng chứng từ của mình (PostgreSQL)', () => {
  let t: TestApp;
  let pid: string;
  let orderId: string;
  let orderLine: string;
  let invoice: string;
  let other: string;
  const u = {} as Record<Who, TestUser>;

  const send = async (who: Who, url: string, body: object | undefined, status: number) => {
    const r = await api(t.app, u[who]).post(url, body);
    expect(r.status, `${who} ${url} ${JSON.stringify(r.body)}`).toBe(status);
    return r.body;
  };
  const get = async (who: Who, url: string, status = 200) => {
    const r = await api(t.app, u[who]).get(url);
    expect(r.status, `${who} ${url} ${JSON.stringify(r.body)}`).toBe(status);
    return r.body;
  };
  const waitingFor = async (who: Who, docId: string) => (await get(who, '/cho-toi-duyet')).muc.some((m: { chungTuId: string }) => m.chungTuId === docId);
  const use368 = async (docType: string, docId: string, tier = 0) => {
    const r = await t.prisma.approvalRequest.findFirstOrThrow({ where: { docType, docId, status: 'DANG_DUYET' } });
    await t.prisma.approvalRequest.update({ where: { id: r.id }, data: { levels: levels368(docType, tier) } });
  };
  const newInvoice = async (so: string, soLuong: string) =>
    send('ketoan', `/du-an/${pid}/hoa-don-nha-cung-cap`, { donMuaId: orderId, so, kyHieu: 'GL/26E', ngay: '2026-10-10', thueSuatPhanVan: 1000, dong: [{ dongDonMuaId: orderLine, soLuong, donGia: '1500000' }] }, 201);
  const receive = async (soLuong: string, warehouseId: string) => {
    const v = await send('kho', `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_NHAP', ngay: '2026-10-05', donMuaId: orderId, soChungTu: 'BBGN giả lập', dong: [{ dongDonMuaId: orderLine, soLuong }] }, 201);
    await send('kho', `/phieu-kho/${v.id}/ghi-so`, undefined, 201);
  };
  const PTC = { nhanh: 'PTC', viecKiem: ['CONG_NO', 'HO_SO_TC', 'HOA_DON'].map((ma) => ({ ma, ketQua: 'DAT' })) };
  const PGD = { nhanh: 'PGD_KV', viecKiem: [{ ma: 'CHAP_THUAN', ketQua: 'DAT' }] };
  let warehouse: string;

  beforeAll(async () => {
    t = await createTestApp();
    pid = await createProject(t.prisma, 'Dự án giả lập (GY-0042b)');
    const pid2 = await createProject(t.prisma, 'Dự án khác giả lập (GY-0042b)');
    const make = async (who: Who, role: Role, projectId: string | null) => {
      u[who] = await createUser(t.prisma, [{ role, projectId }]);
    };
    await make('ketoan', 'KE_TOAN', pid);
    await make('ktt', 'KE_TOAN_TRUONG', null);
    await make('vattu', 'PHONG_VAT_TU', pid);
    await make('kho', 'THU_KHO', pid);
    await make('gdda', 'GIAM_DOC_DU_AN', pid);
    await make('cht', 'CHI_HUY_TRUONG', pid);
    await make('bdh', 'BAN_DIEU_HANH_KV', pid);
    await make('bdhKhac', 'BAN_DIEU_HANH_KV', pid2);
    await make('pth', 'PHONG_TONG_HOP', null);
    await make('pgd', 'PHO_GIAM_DOC_KHU_VUC', pid);
    await make('pgdtt', 'PHO_GIAM_DOC_THUONG_TRUC', null);
    await make('hopdong', 'PHONG_HOP_DONG', pid);
    await make('kythuat', 'KY_THUAT_HIEN_TRUONG', pid);
    const supplier = (await createPartner(t.prisma, 'Nhà cung cấp giả lập (GY-0042b)', ['NHA_CUNG_CAP'])).id;
    const material = (await send('vattu', '/vat-tu', { ma: uniq('XM'), ten: 'Xi măng giả lập', donVi: 'tấn' }, 201)).id;
    warehouse = (await send('vattu', '/kho', { ma: uniq('KCT'), ten: 'Kho giả lập', loai: 'CONG_TRINH', projectId: pid }, 201)).id;
    const rq = await send('cht', `/du-an/${pid}/de-xuat-vat-tu`, { ngay: '2026-10-01', dong: [{ vatTuId: material, soLuong: '100' }] }, 201);
    await send('cht', `/de-xuat-vat-tu/${rq.id}/gui`, undefined, 201);
    // Bài 3 bước 2: theo mẫu 368 giám đốc dự án không thuộc cấp duyệt đề xuất; Ban điều hành khu vực duyệt ít hơn số đề xuất.
    await use368('DE_XUAT_VAT_TU', rq.id);
    await send('gdda', `/de-xuat-vat-tu/${rq.id}/duyet`, {}, 403);
    await send('bdh', `/de-xuat-vat-tu/${rq.id}/duyet`, { dong: [{ id: rq.dong[0].id, soLuongDuyet: '80' }] }, 201);
    const po = await send('vattu', `/du-an/${pid}/don-mua`, { ngay: '2026-10-02', nhaCungCapId: supplier, thueSuatPhanVan: 1000, dong: [{ dongDeXuatId: rq.dong[0].id, soLuong: '60', donGia: '1500000' }] }, 201);
    await send('vattu', `/don-mua/${po.id}/trinh`, undefined, 201);
    await send('gdda', `/don-mua/${po.id}/duyet`, {}, 201);
    orderId = po.id;
    orderLine = po.dong[0].id;
    await receive('30', warehouse);
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('hóa đơn khớp thì vào luồng duyệt ngay lúc nhập; bảng mặc định vẫn là kế toán trưởng', async () => {
    invoice = (await newInvoice('0001', '20')).id;
    other = (await newInvoice('0002', '10')).id;
    expect(await waitingFor('ktt', invoice)).toBe(true);
    expect(await get('ktt', `/hoa-don-nha-cung-cap/${other}`)).toMatchObject({ trangThai: 'CHO_DUYET', choToiDuyet: true });
    expect(await get('ketoan', `/hoa-don-nha-cung-cap/${other}`)).toMatchObject({ choToiDuyet: false });
    await get('bdh', `/hoa-don-nha-cung-cap/${other}`, 403);
  });

  it('mẫu 368 (bài 3 bước 4): duyệt đủ bốn cấp; mỗi người chỉ duyệt đúng lượt, Ban điều hành khu vực chỉ xem hóa đơn đang chờ mình', async () => {
    await use368('HOA_DON_NCC_TRA', invoice);
    const url = `/hoa-don-nha-cung-cap/${invoice}`;
    // Cấp 1: Ban điều hành khu vực của dự án.
    expect(await waitingFor('bdh', invoice)).toBe(true);
    expect(await get('bdh', url)).toMatchObject({ tong: '33000000', choToiDuyet: true });
    await get('bdh', `/hoa-don-nha-cung-cap/${other}`, 403); // hóa đơn khác cùng dự án
    await get('bdh', `/du-an/${pid}/hoa-don-nha-cung-cap`, 403);
    await get('bdh', `/du-an/${pid}/cong-no-nha-cung-cap`, 403);
    await get('bdhKhac', url, 404);
    expect(await get('ktt', url)).toMatchObject({ choToiDuyet: false });
    for (const who of ['ktt', 'pth', 'pgd', 'pgdtt', 'gdda', 'ketoan'] as const) await send(who, `${url}/duyet-tra`, undefined, 403);
    expect(await send('bdh', `${url}/duyet-tra`, undefined, 201)).toMatchObject({ trangThai: 'CHO_DUYET', choToiDuyet: false });
    // Hết lượt thì hết xem, không duyệt lần hai.
    await get('bdh', url, 403);
    await send('bdh', `${url}/duyet-tra`, undefined, 403);
    // Cấp 2: Phòng Tổng hợp. Cấp 3: hai nhánh song song. Cấp 4: Phó giám đốc thường trực.
    await send('pth', `${url}/duyet-tra`, undefined, 201);
    await send('ktt', `${url}/duyet-tra`, PTC, 201);
    await send('pgdtt', `${url}/duyet-tra`, undefined, 403);
    expect(await send('pgd', `${url}/duyet-tra`, PGD, 201)).toMatchObject({ trangThai: 'CHO_DUYET' });
    expect(await send('pgdtt', `${url}/duyet-tra`, undefined, 201)).toMatchObject({ trangThai: 'DA_DUYET', nguoiDuyetId: u.pgdtt.id });
    await send('pgdtt', `${url}/duyet-tra`, undefined, 403); // phiên đã xong, không còn lượt
  });

  it('hóa đơn bị giữ lại thì rút khỏi luồng duyệt, người ở cấp chờ không còn xem; khớp lại thì trình lại từ cấp đầu', async () => {
    const held = await newInvoice('0003', '5'); // đã nhập 30, hai hóa đơn trước lên đủ 30
    expect(held).toMatchObject({ trangThai: 'GIU_LAI', choToiDuyet: false });
    expect(await t.prisma.approvalRequest.count({ where: { docType: 'HOA_DON_NCC_TRA', docId: held.id } })).toBe(0);
    await receive('5', warehouse);
    expect(await send('ketoan', `/hoa-don-nha-cung-cap/${held.id}/doi-chieu-lai`, undefined, 201)).toMatchObject({ trangThai: 'CHO_DUYET' });
    await use368('HOA_DON_NCC_TRA', held.id);
    expect(await waitingFor('bdh', held.id)).toBe(true);
    // Đối chiếu lại lúc vẫn khớp không mở thêm phiên.
    await send('ketoan', `/hoa-don-nha-cung-cap/${held.id}/doi-chieu-lai`, undefined, 201);
    expect(await t.prisma.approvalRequest.count({ where: { docType: 'HOA_DON_NCC_TRA', docId: held.id } })).toBe(1);
    // Số nhập kho giảm (giả lập bằng cách giảm thẳng số đặt mua) → lệch → giữ lại, phiên hủy.
    await t.prisma.purchaseOrderLine.update({ where: { id: orderLine }, data: { quantity: '32' } });
    await send('bdh', `/hoa-don-nha-cung-cap/${held.id}/duyet-tra`, undefined, 409);
    expect(await waitingFor('bdh', held.id)).toBe(false);
    await get('bdh', `/hoa-don-nha-cung-cap/${held.id}`, 403);
    await t.prisma.purchaseOrderLine.update({ where: { id: orderLine }, data: { quantity: '60' } });
    await send('ketoan', `/hoa-don-nha-cung-cap/${held.id}/doi-chieu-lai`, undefined, 201);
    expect((await t.prisma.approvalRequest.findMany({ where: { docId: held.id }, orderBy: { round: 'asc' } })).map((r) => r.status)).toEqual(['HUY', 'DANG_DUYET']);
  });

  it('mẫu 368 (bài 4 bước 4): kỳ thanh toán hợp đồng nhận thầu — Ban điều hành và Phòng Tổng hợp duyệt song song, rồi PGĐ khu vực và Phòng Tài chính; người chưa đến lượt không trả lại được', async () => {
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (GY-0042b)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập, GY-0042b)', ['THANH_VIEN_LIEN_DANH'], true);
    const contract = await createContractViaApi(t.app, u.hopdong, pid, { chieu: 'NHAN_THAU', so: uniq('HĐ-GY42B'), ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000', phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }] });
    const line = (await send('hopdong', `/phien-ban/${contract.versions[0].id}/boq`, { phanId: contract.parts[0].id, noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000' }, 201)).lineKey;
    await activateViaApi(t.app, u.hopdong, u.gdda, contract.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    const put = await api(t.app, u.cht).put(`/du-an/${pid}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    const record = await send('kythuat', `/du-an/${pid}/nghiem-thu/bien-ban`, { hopDongId: contract.id, loai: 'CONG_VIEC', so: uniq('BB-GY42B'), ngay: '2026-10-08', viTri: 'Trụ T1', ketLuan: 'DAT', tonTai: null, dong: [{ dongBoqKey: line, khoiLuong: '40' }] }, 201);
    await send('kythuat', `/nghiem-thu/bien-ban/${record.id}/trinh-ky`, undefined, 201);
    await send('cht', `/nghiem-thu/bien-ban/${record.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' }, 201);
    const period = (await send('hopdong', `/hop-dong/${contract.id}/thanh-toan/ky`, { tuNgay: '2026-10-01', denNgay: '2026-10-31' }, 201)).id;
    const url = `/thanh-toan/ky/${period}`;
    await send('hopdong', `${url}/trinh-duyet`, undefined, 201);
    expect(await get('gdda', url)).toMatchObject({ choToiDuyet: true }); // bảng mặc định: giám đốc dự án
    expect(await get('bdh', url)).toMatchObject({ choToiDuyet: false });
    await use368('KY_THANH_TOAN', period);
    const check = (nhanh: string, ma: string[]) => ({ dongY: true, nhanh, viecKiem: ma.map((x) => ({ ma: x, ketQua: 'DAT' })) });
    expect(await get('gdda', url)).toMatchObject({ choToiDuyet: false });
    expect(await get('bdh', url)).toMatchObject({ choToiDuyet: true });
    await send('gdda', `${url}/duyet`, { dongY: true }, 403);
    await send('ktt', `${url}/duyet`, check('PTC', ['GIA_TRI', 'HOA_DON', 'TRU_TAM_UNG', 'XUAT_HOA_DON']), 403);
    await send('ktt', `${url}/tra-lai`, { lyDo: 'Chưa tới lượt' }, 403);
    await send('bdh', `${url}/duyet`, check('BDH', ['KIEM_TRA']), 201);
    await send('bdh', `${url}/tra-lai`, { lyDo: 'Đã duyệt rồi' }, 403);
    await send('pth', `${url}/duyet`, check('PTH', ['KIEM_TRA']), 201);
    await send('ktt', `${url}/duyet`, check('PTC', ['GIA_TRI', 'HOA_DON', 'TRU_TAM_UNG', 'XUAT_HOA_DON']), 201);
    expect(await send('pgd', `${url}/duyet`, check('PGD_KV', ['KIEM_TRA']), 201)).toMatchObject({ status: 'DA_DUYET' });
    // Kỳ đã duyệt xong: người chỉ có lượt duyệt không trả lại được nữa.
    await send('bdh', `${url}/tra-lai`, { lyDo: 'Kỳ đã duyệt' }, 403);
    expect(await get('bdh', url)).toMatchObject({ choToiDuyet: false });
  });
});
