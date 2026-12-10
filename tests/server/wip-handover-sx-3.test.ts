// SX-3 (docs/73): biên bản bàn giao dở dang giữa tổ đội, thầu phụ — khối lượng đã làm, còn lại (lấy khối lượng giao từ hợp đồng giao thầu),
// vật tư thiết bị để lại, ảnh; trình cần đủ ảnh theo cấu hình; hai bên xác nhận bởi hai người khác nhau; xác nhận xong thì khóa.
// Mẫu biên bản CHUA-DOI-CHIEU (cấu hình). Dữ liệu giả lập.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import {
  DEFAULT_WIP_HANDOVER_CONFIG, confirmError, handoverNumberOf, lineRemaining, samePartyError, wipHandoverConfigOf,
} from '../../app/server/src/subcontracts/wip-handover-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

describe('SX-3: phần tính biên bản bàn giao dở dang (không cần cơ sở dữ liệu)', () => {
  it('còn lại = giao − đã làm (bigint 4 chữ số lẻ); vượt thì báo, không biết khối lượng giao thì không tính', () => {
    expect(lineRemaining({ assigned: 1_000_000n, done: 625_000n })).toEqual({ remaining: 375_000n, over: false });
    expect(lineRemaining({ assigned: 1_000_000n, done: 1_000_000n })).toEqual({ remaining: 0n, over: false });
    expect(lineRemaining({ assigned: 1_000_000n, done: 1_200_500n })).toEqual({ remaining: -200_500n, over: true });
    expect(lineRemaining({ assigned: null, done: 5n })).toEqual({ remaining: null, over: false });
  });

  it('bên giao khác bên nhận; xác nhận hai bên phải do hai người khác nhau', () => {
    const crewA = { kind: 'TO_DOI' as const, crewId: 'a', contractId: null };
    expect(samePartyError(crewA, { ...crewA })).toMatch(/khác nhau/);
    expect(samePartyError(crewA, { kind: 'HOP_DONG_GIAO_THAU', crewId: null, contractId: 'a' })).toBeNull();
    expect(confirmError('GIAO', { fromConfirmedById: null, toConfirmedById: null }, 'u1')).toBeNull();
    expect(confirmError('NHAN', { fromConfirmedById: 'u1', toConfirmedById: null }, 'u1')).toMatch(/cả hai bên/);
    expect(confirmError('NHAN', { fromConfirmedById: 'u1', toConfirmedById: null }, 'u2')).toBeNull();
    expect(confirmError('GIAO', { fromConfirmedById: 'u1', toConfirmedById: null }, 'u2')).toMatch(/đã xác nhận/);
  });

  it('cấu hình mẫu là tham số: giá trị sai thì dùng mặc định; số biên bản BGDD-0001', () => {
    expect(wipHandoverConfigOf(undefined)).toEqual(DEFAULT_WIP_HANDOVER_CONFIG);
    expect(wipHandoverConfigOf({ tieuDe: '', soAnhToiThieuKhiTrinh: 1, cauCuoi: '' })).toEqual(DEFAULT_WIP_HANDOVER_CONFIG);
    expect(wipHandoverConfigOf({ tieuDe: 'Mẫu 368', soAnhToiThieuKhiTrinh: 3, cauCuoi: 'x' }).soAnhToiThieuKhiTrinh).toBe(3);
    expect(handoverNumberOf(7)).toBe('BGDD-0007');
  });

  it('quyền: chỉ huy trưởng, giám đốc dự án lập và xác nhận; kỹ thuật hiện trường chỉ lập; đội trưởng chỉ xác nhận; thầu phụ (tài khoản ngoài) không có', () => {
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).toEqual(expect.arrayContaining(['BAN_GIAO_DO_DANG_LAP', 'BAN_GIAO_DO_DANG_XAC_NHAN']));
    expect(ROLE_PERMISSIONS.GIAM_DOC_DU_AN).toEqual(expect.arrayContaining(['BAN_GIAO_DO_DANG_LAP', 'BAN_GIAO_DO_DANG_XAC_NHAN']));
    expect(ROLE_PERMISSIONS.KY_THUAT_HIEN_TRUONG).toContain('BAN_GIAO_DO_DANG_LAP');
    expect(ROLE_PERMISSIONS.KY_THUAT_HIEN_TRUONG).not.toContain('BAN_GIAO_DO_DANG_XAC_NHAN');
    expect(ROLE_PERMISSIONS.DOI_TRUONG).toContain('BAN_GIAO_DO_DANG_XAC_NHAN');
    expect(ROLE_PERMISSIONS.THAU_PHU).not.toContain('BAN_GIAO_DO_DANG_LAP');
    expect(ROLE_PERMISSIONS.THAU_PHU).not.toContain('BAN_GIAO_DO_DANG_XAC_NHAN');
    expect(ROLE_PERMISSIONS.BAN_GIAM_DOC).toContain('BAN_GIAO_DO_DANG_CAU_HINH');
  });
});

type Detail = {
  id: string; so: string; trangThai: string; khoa: boolean; soAnh: number; canhBao: string[]; trangThaiMau: string;
  benGiao: { loai: string; ten: string } | null; benNhan: { loai: string; ten: string } | null;
  dong: { noiDung: string; donVi: string | null; khoiLuongGiao: string | null; khoiLuongDaLam: string; khoiLuongConLai: string | null; vuot: boolean }[];
  vatTuThietBi: { loai: string; ten: string; soLuong: string }[];
  xacNhanBenGiao: { nguoiDaiDien: string } | null; xacNhanBenNhan: { nguoiDaiDien: string } | null;
  thaoTac: Record<string, boolean>;
};

describe.skipIf(!hasDatabase)('SX-3: biên bản bàn giao dở dang qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let chief: TestUser;
  let engineer: TestUser;
  let foreman: TestUser;
  let director: TestUser;
  let outsider: TestUser;
  let board: TestUser;
  let subcontractId: string;
  let otherSubcontractId: string;
  let crewId: string;
  const keyPile = randomUUID();
  const keyCap = randomUUID();
  const keyOther = randomUUID();

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body ?? {});
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };

  const subcontractWithBoq = async (project: string, partner: string, self: string, lines: { key: string; parent: string | null; desc: string; unit: string; qty: string }[]) => {
    const c = await t.prisma.contract.create({ data: { projectId: project, direction: 'GIAO_THAU', number: uniq('HĐGT'), signedDate: new Date('2026-06-01T00:00:00Z'), partyAId: self, partyBId: partner, value: 1_000_000_000n } });
    const part = await t.prisma.contractPart.create({ data: { projectId: project, contractId: c.id, code: 'P1', name: 'Phần giả lập', priceType: 'DON_GIA_CO_DINH' } });
    const v = await t.prisma.contractVersion.create({ data: { projectId: project, contractId: c.id, seq: 1, kind: 'GOC', status: 'HIEU_LUC', effectiveDate: new Date('2026-06-01T00:00:00Z'), value: 1_000_000_000n } });
    for (const [i, l] of lines.entries()) {
      await t.prisma.boqLine.create({
        data: { projectId: project, contractId: c.id, versionId: v.id, partId: part.id, lineKey: l.key, parentLineKey: l.parent, description: l.desc, unit: l.unit, quantity: l.qty, unitPrice: 1_000_000n, amount: 1_000_000n, isSubcontract: true, sortOrder: i },
      });
    }
    return c.id;
  };

  const body = (o: Partial<Record<string, unknown>> = {}) => ({
    ngayBanGiao: '2026-12-09',
    benGiao: { loai: 'HOP_DONG_GIAO_THAU', hopDongId: subcontractId },
    benNhan: { loai: 'TO_DOI', toDoiId: crewId },
    viTri: 'Trụ T3 – T5 (giả lập)',
    lyDo: 'Thầu phụ giả lập rút khỏi công trường',
    dong: [
      { dongBoqLineKey: keyPile, khoiLuongDaLam: '62.5' },
      { dongBoqLineKey: keyCap, khoiLuongDaLam: '13,25', ghiChu: 'Đổ xong 2 bệ' },
      { noiDung: 'Dọn mặt bằng (nhập tay)', donVi: 'm2', khoiLuongGiao: '200', khoiLuongDaLam: '150' },
    ],
    vatTuThietBi: [
      { loai: 'VAT_TU', ten: 'Thép D16 (giả lập)', donVi: 'kg', soLuong: '1250.5', tinhTrang: 'Còn tốt' },
      { loai: 'THIET_BI', ten: 'Máy đầm dùi (giả lập)', donVi: 'cái', soLuong: 2 },
    ],
    ...o,
  });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (bàn giao dở dang SX-3)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (SX-3)');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    foreman = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    const self = (await createPartner(t.prisma, 'Công ty giả lập (SX-3)', ['THANH_VIEN_LIEN_DANH'], true)).id;
    const partner = (await createPartner(t.prisma, 'Thầu phụ giả lập (SX-3)', ['THAU_PHU'])).id;
    // Dòng cọc: trỏ dòng cha keyPile của hợp đồng nhận thầu (tìm theo parentLineKey); dòng bệ: lineKey riêng của hợp đồng giao thầu.
    subcontractId = await subcontractWithBoq(projectId, partner, self, [
      { key: randomUUID(), parent: keyPile, desc: 'Khoan cọc nhồi D1000 (giả lập)', unit: 'm', qty: '100.0000' },
      { key: keyCap, parent: null, desc: 'Bê tông bệ trụ (giả lập)', unit: 'm3', qty: '12.0000' },
    ]);
    otherSubcontractId = await subcontractWithBoq(otherProjectId, partner, self, [{ key: keyOther, parent: null, desc: 'Khác', unit: 'm', qty: '1' }]);
    crewId = (await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ cọc giả lập', kind: 'CUA_368', costMode: 'THEO_CONG' } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('lập: khối lượng giao lấy từ hợp đồng giao thầu, còn lại tự tính, vượt có cảnh báo; vật tư thiết bị để lại; không hiện giá', async () => {
    const d = (await call('post', engineer, `/du-an/${projectId}/ban-giao-do-dang`, body(), 201)) as Detail;
    expect(d).toMatchObject({ so: 'BGDD-0001', trangThai: 'NHAP', khoa: false, trangThaiMau: 'CHUA-DOI-CHIEU' });
    expect(d.benGiao).toMatchObject({ loai: 'HOP_DONG_GIAO_THAU' });
    expect(d.benGiao!.ten).toMatch(/Thầu phụ giả lập/);
    expect(d.benNhan).toMatchObject({ loai: 'TO_DOI' });
    expect(d.dong).toEqual([
      expect.objectContaining({ noiDung: 'Khoan cọc nhồi D1000 (giả lập)', donVi: 'm', khoiLuongGiao: '100.0000', khoiLuongDaLam: '62.5000', khoiLuongConLai: '37.5000', vuot: false }),
      expect.objectContaining({ noiDung: 'Bê tông bệ trụ (giả lập)', donVi: 'm3', khoiLuongGiao: '12.0000', khoiLuongDaLam: '13.2500', khoiLuongConLai: '-1.2500', vuot: true }),
      expect.objectContaining({ noiDung: 'Dọn mặt bằng (nhập tay)', khoiLuongGiao: '200.0000', khoiLuongConLai: '50.0000' }),
    ]);
    expect(d.canhBao).toHaveLength(1);
    expect(d.canhBao[0]).toMatch(/vượt khối lượng giao/);
    expect(d.vatTuThietBi).toEqual([expect.objectContaining({ loai: 'VAT_TU', soLuong: '1250.5000' }), expect.objectContaining({ loai: 'THIET_BI', soLuong: '2.0000' })]);
    expect(JSON.stringify(d)).not.toMatch(/donGia|unitPrice|thanhTien/);
    const list = await call('get', director, `/du-an/${projectId}/ban-giao-do-dang`, undefined, 200);
    expect(list[0]).toMatchObject({ so: 'BGDD-0001', soDong: 3, soVatTuThietBi: 2, coVuot: true });
  });

  it('chặn nhập sai: tự nhập khối lượng giao khác hợp đồng, dòng BOQ ngoài hợp đồng bên giao, hai bên trùng, hợp đồng dự án khác, số âm, không quyền', async () => {
    await call('post', engineer, `/du-an/${projectId}/ban-giao-do-dang`, body({ dong: [{ dongBoqLineKey: keyCap, khoiLuongGiao: '20', khoiLuongDaLam: '1' }] }), 400);
    await call('post', engineer, `/du-an/${projectId}/ban-giao-do-dang`, body({ dong: [{ dongBoqLineKey: randomUUID(), khoiLuongDaLam: '1' }] }), 400);
    await call('post', engineer, `/du-an/${projectId}/ban-giao-do-dang`, body({ benNhan: { loai: 'HOP_DONG_GIAO_THAU', hopDongId: subcontractId } }), 400);
    await call('post', engineer, `/du-an/${projectId}/ban-giao-do-dang`, body({ benNhan: { loai: 'HOP_DONG_GIAO_THAU', hopDongId: otherSubcontractId } }), 400);
    await call('post', engineer, `/du-an/${projectId}/ban-giao-do-dang`, body({ dong: [{ noiDung: 'x', khoiLuongDaLam: '-1' }] }), 400);
    await call('post', engineer, `/du-an/${projectId}/ban-giao-do-dang`, body({ dong: [{ khoiLuongDaLam: '1' }] }), 400);
    await call('post', foreman, `/du-an/${projectId}/ban-giao-do-dang`, body(), 403);
    await call('post', outsider, `/du-an/${projectId}/ban-giao-do-dang`, body(), 403);
  });

  it('trình cần đủ ảnh theo cấu hình; hai bên xác nhận bởi hai người khác nhau; xác nhận xong thì khóa (không sửa, không hủy, không thêm ảnh)', async () => {
    const d = (await call('post', engineer, `/du-an/${projectId}/ban-giao-do-dang`, body(), 201)) as Detail;
    // Cấu hình: ít nhất 1 ảnh khi trình (đặt rõ, không phụ thuộc lượt chạy trước).
    await call('put', board, '/cau-hinh/ban-giao-do-dang', { ...DEFAULT_WIP_HANDOVER_CONFIG, soAnhToiThieuKhiTrinh: 1 }, 200);
    await call('post', engineer, `/ban-giao-do-dang/${d.id}/trinh`, {}, 400);
    const up = await api(t.app, engineer).upload('/tep', Buffer.from('anh-gia-lap'), 'hien-truong.jpg', { doiTuong: 'WipHandover', doiTuongId: d.id });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const submitted = (await call('post', engineer, `/ban-giao-do-dang/${d.id}/trinh`, {}, 201)) as Detail;
    expect(submitted).toMatchObject({ trangThai: 'CHO_XAC_NHAN', soAnh: 1 });
    await call('put', engineer, `/ban-giao-do-dang/${d.id}`, body(), 409);
    await call('post', engineer, `/ban-giao-do-dang/${d.id}/xac-nhan`, { ben: 'GIAO', nguoiDaiDien: 'Ông A (giả lập)' }, 403);

    const one = (await call('post', chief, `/ban-giao-do-dang/${d.id}/xac-nhan`, { ben: 'GIAO', nguoiDaiDien: 'Ông A (giả lập)' }, 201)) as Detail;
    expect(one).toMatchObject({ trangThai: 'CHO_XAC_NHAN', xacNhanBenGiao: { nguoiDaiDien: 'Ông A (giả lập)' }, xacNhanBenNhan: null });
    expect(one.thaoTac.xacNhanBenNhan).toBe(false); // người đã xác nhận bên giao không thấy nút bên nhận
    await call('post', chief, `/ban-giao-do-dang/${d.id}/xac-nhan`, { ben: 'NHAN', nguoiDaiDien: 'Ông B' }, 403);
    await call('post', foreman, `/ban-giao-do-dang/${d.id}/xac-nhan`, { ben: 'GIAO', nguoiDaiDien: 'Ông C' }, 409);
    await call('post', foreman, `/ban-giao-do-dang/${d.id}/xac-nhan`, { ben: 'NHAN', nguoiDaiDien: '' }, 400);
    const done = (await call('post', foreman, `/ban-giao-do-dang/${d.id}/xac-nhan`, { ben: 'NHAN', nguoiDaiDien: 'Tổ trưởng D (giả lập)' }, 201)) as Detail;
    expect(done).toMatchObject({ trangThai: 'DA_XAC_NHAN', khoa: true, xacNhanBenNhan: { nguoiDaiDien: 'Tổ trưởng D (giả lập)' } });
    expect(Object.values(done.thaoTac).every((v) => v === false)).toBe(true);

    await call('put', engineer, `/ban-giao-do-dang/${d.id}`, body(), 409);
    await call('post', engineer, `/ban-giao-do-dang/${d.id}/huy`, { lyDo: 'thử' }, 409);
    await call('post', director, `/ban-giao-do-dang/${d.id}/tra-lai`, { lyDo: 'thử' }, 409);
    const late = await api(t.app, engineer).upload('/tep', Buffer.from('anh-muon'), 'muon.jpg', { doiTuong: 'WipHandover', doiTuongId: d.id });
    expect(late.status).toBe(404);
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'WipHandover', entityId: d.id }, orderBy: { at: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['TAO', 'DINH_KEM_TEP', 'TRINH', 'XAC_NHAN_BEN_GIAO', 'XAC_NHAN_BEN_NHAN']);
  });

  it('trả lại xóa các xác nhận đã có, sửa lại được; hủy phải có lý do; người dự án khác không xem được', async () => {
    await call('put', board, '/cau-hinh/ban-giao-do-dang', { tieuDe: 'Biên bản bàn giao dở dang (mẫu 368 giả lập)', soAnhToiThieuKhiTrinh: 0, cauCuoi: 'Hai bên thống nhất.' }, 200);
    await call('put', chief, '/cau-hinh/ban-giao-do-dang', { tieuDe: 'x', soAnhToiThieuKhiTrinh: 0, cauCuoi: '' }, 403);
    const d = (await call('post', chief, `/du-an/${projectId}/ban-giao-do-dang`, body({ benGiao: { loai: 'TO_DOI', toDoiId: crewId }, benNhan: { loai: 'HOP_DONG_GIAO_THAU', hopDongId: subcontractId }, dong: [{ dongBoqLineKey: keyCap, khoiLuongGiao: '5', khoiLuongDaLam: '2' }] }), 201)) as Detail & { tieuDe: string };
    // Bên giao là tổ đội: khối lượng giao nhập tay, nội dung lấy theo dòng BOQ của dự án.
    expect(d.tieuDe).toBe('Biên bản bàn giao dở dang (mẫu 368 giả lập)');
    expect(d.dong[0]).toMatchObject({ noiDung: 'Bê tông bệ trụ (giả lập)', khoiLuongGiao: '5.0000', khoiLuongConLai: '3.0000' });
    await call('post', chief, `/ban-giao-do-dang/${d.id}/trinh`, {}, 201);
    await call('post', director, `/ban-giao-do-dang/${d.id}/xac-nhan`, { ben: 'GIAO', nguoiDaiDien: 'Ông E' }, 201);
    await call('post', foreman, `/ban-giao-do-dang/${d.id}/tra-lai`, {}, 400);
    const back = (await call('post', foreman, `/ban-giao-do-dang/${d.id}/tra-lai`, { lyDo: 'Đo lại khối lượng bệ' }, 201)) as Detail & { lyDoTraLai: string };
    expect(back).toMatchObject({ trangThai: 'NHAP', xacNhanBenGiao: null, xacNhanBenNhan: null, lyDoTraLai: 'Đo lại khối lượng bệ' });
    await call('put', chief, `/ban-giao-do-dang/${d.id}`, body({ benGiao: { loai: 'TO_DOI', toDoiId: crewId }, benNhan: { loai: 'HOP_DONG_GIAO_THAU', hopDongId: subcontractId }, dong: [{ noiDung: 'Bệ trụ đo lại', khoiLuongDaLam: '2.4' }] }), 200);
    await call('post', chief, `/ban-giao-do-dang/${d.id}/huy`, {}, 400);
    expect((await call('post', chief, `/ban-giao-do-dang/${d.id}/huy`, { lyDo: 'Lập nhầm' }, 201)).trangThai).toBe('HUY');
    await call('get', outsider, `/ban-giao-do-dang/${d.id}`, undefined, 404);
    await call('get', outsider, `/du-an/${projectId}/ban-giao-do-dang`, undefined, 403);
  });
});
