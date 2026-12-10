// SX-7 (docs/73): trình tạo biểu mẫu và sổ theo dõi nội bộ của 368 (cấu hình, không lập trình) — định nghĩa có phiên bản, trường bắt
// buộc, lựa chọn, danh mục gốc (hạng mục của dự án, tổ đội, đối tác), vai trò được nhập; bản ghi theo dự án giữ phiên bản lúc lập.
// Biểu mẫu pháp định không dựng bằng trình này. Dữ liệu giả lập.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import {
  canEnter, checkValues, definitionErrors, entryNumberOf, normalizeFields, sameDefinition, type FieldDef,
} from '../../app/server/src/internal-forms/internal-form-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const FIELDS: FieldDef[] = [
  { ma: 'noi_dung', nhan: 'Nội dung', loai: 'VAN_BAN', batBuoc: true },
  { ma: 'khoi_luong', nhan: 'Khối lượng', loai: 'SO', batBuoc: false, donVi: 'm3' },
  { ma: 'ngay', nhan: 'Ngày', loai: 'NGAY', batBuoc: true },
  { ma: 'dat', nhan: 'Đạt', loai: 'CO_KHONG', batBuoc: false },
  { ma: 'ca', nhan: 'Ca', loai: 'CHON', batBuoc: false, luaChon: ['Ngày', 'Đêm'] },
  { ma: 'hang_muc', nhan: 'Hạng mục', loai: 'DANH_MUC', batBuoc: false, danhMuc: 'HANG_MUC' },
];

describe('SX-7: phần tính biểu mẫu nội bộ (không cần cơ sở dữ liệu)', () => {
  it('kiểm bộ trường: trùng mã, chọn thiếu lựa chọn, danh mục thiếu danh mục gốc, đơn vị sai loại, vai trò lạ', () => {
    expect(definitionErrors(FIELDS, ['KY_THUAT_HIEN_TRUONG'])).toEqual([]);
    const bad: FieldDef[] = [
      { ma: 'a', nhan: 'A', loai: 'VAN_BAN', batBuoc: false, donVi: 'm' },
      { ma: 'a', nhan: 'A2', loai: 'CHON', batBuoc: false, luaChon: [] },
      { ma: 'b', nhan: 'B', loai: 'DANH_MUC', batBuoc: false },
    ];
    const errors = definitionErrors(bad, ['KHONG_CO']).join(' ');
    expect(errors).toMatch(/bị trùng/);
    expect(errors).toMatch(/ít nhất một lựa chọn/);
    expect(errors).toMatch(/chọn danh mục gốc/);
    expect(errors).toMatch(/chỉ loại số mới có đơn vị/);
    expect(errors).toMatch(/KHONG_CO/);
  });

  it('kiểm giá trị: bắt buộc, số 4 chữ số lẻ (không số thực), ngày có thật, lựa chọn đúng danh sách, trường lạ bị báo', () => {
    const ok = checkValues(FIELDS, { noi_dung: '  Đổ bê tông bệ T3 (giả lập) ', khoi_luong: '12,345678', ngay: '2026-12-10', dat: true, ca: 'Đêm', hang_muc: 'ABCDEF01-0000-4000-8000-000000000001' });
    expect(ok.errors).toEqual([]);
    expect(ok.values).toEqual({ noi_dung: 'Đổ bê tông bệ T3 (giả lập)', khoi_luong: '12.3457', ngay: '2026-12-10', dat: true, ca: 'Đêm', hang_muc: 'abcdef01-0000-4000-8000-000000000001' });
    expect(ok.refs).toEqual([{ ma: 'hang_muc', danhMuc: 'HANG_MUC', id: 'abcdef01-0000-4000-8000-000000000001' }]);
    const bad = checkValues(FIELDS, { khoi_luong: 'mười', ngay: '2026-02-30', dat: 'có', ca: 'Chiều', hang_muc: 'Trụ T3', la: 1 });
    const text = bad.errors.join(' ');
    expect(text).toMatch(/Phải nhập "Nội dung"/);
    expect(text).toMatch(/"Khối lượng" phải là số/);
    expect(text).toMatch(/"Ngày" phải là ngày/);
    expect(text).toMatch(/"Đạt" chỉ nhận có hoặc không/);
    expect(text).toMatch(/"Ca" phải là một trong các lựa chọn/);
    expect(text).toMatch(/"Hạng mục" phải chọn từ danh mục/);
    expect(text).toMatch(/Trường "la" không có/);
  });

  it('vai trò được nhập theo dự án hoặc toàn công ty; quản trị luôn được; tài khoản ngoài không; số bản ghi theo mã biểu mẫu', () => {
    expect(canEnter([{ role: 'KY_THUAT_HIEN_TRUONG', projectId: 'p1' }], ['KY_THUAT_HIEN_TRUONG'], 'p1')).toBe(true);
    expect(canEnter([{ role: 'KY_THUAT_HIEN_TRUONG', projectId: 'p2' }], ['KY_THUAT_HIEN_TRUONG'], 'p1')).toBe(false);
    expect(canEnter([{ role: 'KE_TOAN', projectId: null }], ['KE_TOAN'], 'p1')).toBe(true);
    expect(canEnter([{ role: 'QUAN_TRI', projectId: null }], ['KE_TOAN'], 'p1')).toBe(true);
    expect(canEnter([{ role: 'TU_VAN_GIAM_SAT', projectId: 'p1' }], ['TU_VAN_GIAM_SAT'], 'p1', true)).toBe(false);
    expect(entryNumberOf('SO-BT', 7)).toBe('SO-BT-0007');
    expect(sameDefinition({ truong: normalizeFields(FIELDS), vaiTroNhap: ['A', 'B'] }, { truong: normalizeFields(FIELDS), vaiTroNhap: ['B', 'A'] })).toBe(true);
    expect(sameDefinition({ truong: normalizeFields(FIELDS), vaiTroNhap: ['A'] }, { truong: normalizeFields(FIELDS.slice(1)), vaiTroNhap: ['A'] })).toBe(false);
    // Cột JSONB sắp lại khóa: vẫn coi là giống nhau.
    expect(sameDefinition({ truong: [{ nhan: 'A', ma: 'a' }], vaiTroNhap: [] }, { truong: [{ ma: 'a', nhan: 'A' }], vaiTroNhap: [] })).toBe(true);
  });

  it('quyền cấu hình: ban giám đốc có, chỉ huy trưởng, kỹ thuật hiện trường không', () => {
    expect(ROLE_PERMISSIONS.BAN_GIAM_DOC).toContain('BIEU_MAU_NOI_BO_CAU_HINH');
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).not.toContain('BIEU_MAU_NOI_BO_CAU_HINH');
    expect(ROLE_PERMISSIONS.KY_THUAT_HIEN_TRUONG).not.toContain('BIEU_MAU_NOI_BO_CAU_HINH');
  });
});

type Form = { id: string; ma: string; phienBan: number; dangDung: boolean; truong: FieldDef[]; vaiTroNhap: string[]; cacPhienBan: { phienBan: number }[] };
type Entry = { id: string; so: string; phienBan: number; trangThai: string; giaTri: Record<string, unknown>; tenDanhMuc: Record<string, string | null>; thaoTac: { sua: boolean; huy: boolean }; lyDoHuy: string | null };

describe.skipIf(!hasDatabase)('SX-7: biểu mẫu, sổ theo dõi nội bộ qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let board: TestUser;
  let chief: TestUser;
  let engineer: TestUser;
  let accountant: TestUser;
  let outsider: TestUser;
  let wbsId: string;
  let otherWbsId: string;
  let crewId: string;
  let partnerId: string;
  let formId: string;
  const code = `SO-${randomUUID().slice(0, 8).toUpperCase()}`;

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body ?? {});
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };

  const definition = {
    ma: code,
    ten: 'Sổ theo dõi đổ bê tông (giả lập)',
    loai: 'SO_THEO_DOI',
    moTa: 'Biểu mẫu nội bộ giả lập',
    truong: [
      { ma: 'noi_dung', nhan: 'Nội dung', loai: 'VAN_BAN', batBuoc: true },
      { ma: 'khoi_luong', nhan: 'Khối lượng', loai: 'SO', batBuoc: true, donVi: 'm3' },
      { ma: 'ca', nhan: 'Ca', loai: 'CHON', batBuoc: false, luaChon: ['Ngày', 'Đêm'] },
      { ma: 'hang_muc', nhan: 'Hạng mục', loai: 'DANH_MUC', batBuoc: false, danhMuc: 'HANG_MUC' },
      { ma: 'to_doi', nhan: 'Tổ đội', loai: 'DANH_MUC', batBuoc: false, danhMuc: 'TO_DOI' },
      { ma: 'nha_cung_cap', nhan: 'Nhà cung cấp', loai: 'DANH_MUC', batBuoc: false, danhMuc: 'DOI_TAC' },
    ],
    vaiTroNhap: ['KY_THUAT_HIEN_TRUONG', 'CHI_HUY_TRUONG'],
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (biểu mẫu nội bộ SX-7)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (SX-7)');
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProjectId }]);
    wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'T3', name: 'Trụ T3 (giả lập)', kind: 'HANG_MUC' } })).id;
    otherWbsId = (await t.prisma.wbsNode.create({ data: { projectId: otherProjectId, code: 'T9', name: 'Trụ T9 (giả lập)', kind: 'HANG_MUC' } })).id;
    crewId = (await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ bê tông giả lập', kind: 'CUA_368', costMode: 'THEO_CONG' } })).id;
    partnerId = (await createPartner(t.prisma, 'Nhà cung cấp bê tông giả lập (SX-7)', ['NHA_CUNG_CAP'])).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('chỉ người có quyền cấu hình lập biểu mẫu; định nghĩa sai bị chặn; mã trùng bị chặn', async () => {
    await call('post', chief, '/bieu-mau-noi-bo', definition, 403);
    const bad = await call('post', board, '/bieu-mau-noi-bo', { ...definition, truong: [{ ma: 'ca', nhan: 'Ca', loai: 'CHON', batBuoc: false }] }, 400);
    expect(JSON.stringify(bad)).toMatch(/ít nhất một lựa chọn/);
    const f = (await call('post', board, '/bieu-mau-noi-bo', definition, 201)) as Form;
    expect(f).toMatchObject({ ma: code, phienBan: 1, dangDung: true, vaiTroNhap: definition.vaiTroNhap });
    expect(f.truong).toHaveLength(6);
    formId = f.id;
    await call('post', board, '/bieu-mau-noi-bo', definition, 409);
    const list = (await call('get', accountant, '/bieu-mau-noi-bo', undefined, 200)) as Form[];
    expect(list.map((x) => x.id)).toContain(formId);
  });

  it('lập bản ghi: vai trò được nhập mới lập được; kiểm bắt buộc, số, lựa chọn; danh mục gốc phải có thật và hạng mục phải của dự án', async () => {
    const url = `/du-an/${projectId}/bieu-mau-noi-bo/${formId}/ban-ghi`;
    const good = { giaTri: { noi_dung: 'Đổ bê tông bệ T3 (giả lập)', khoi_luong: '45,5', ca: 'Đêm', hang_muc: wbsId, to_doi: crewId, nha_cung_cap: partnerId } };
    await call('post', accountant, url, good, 403);
    await call('post', outsider, url, good, 403);
    const missing = await call('post', engineer, url, { giaTri: { ca: 'Chiều' } }, 400);
    expect(JSON.stringify(missing)).toMatch(/Phải nhập/);
    const wrongProject = await call('post', engineer, url, { giaTri: { ...good.giaTri, hang_muc: otherWbsId } }, 400);
    expect(JSON.stringify(wrongProject)).toMatch(/hạng mục phải thuộc dự án này/);
    const e = (await call('post', engineer, url, good, 201)) as Entry;
    expect(e).toMatchObject({ so: `${code}-0001`, phienBan: 1, trangThai: 'NHAP', thaoTac: { sua: true, huy: true } });
    expect(e.giaTri).toMatchObject({ khoi_luong: '45.5000', ca: 'Đêm', hang_muc: wbsId });
    expect(e.tenDanhMuc).toEqual({ hang_muc: 'T3 Trụ T3 (giả lập)', to_doi: 'Tổ bê tông giả lập', nha_cung_cap: 'Nhà cung cấp bê tông giả lập (SX-7)' });
    const e2 = (await call('post', chief, url, { giaTri: { noi_dung: 'Đổ bê tông xà mũ (giả lập)', khoi_luong: 12 } }, 201)) as Entry;
    expect(e2.so).toBe(`${code}-0002`);
    // Người xem được dự án xem sổ; người dự án khác không.
    const book = (await call('get', accountant, url, undefined, 200)) as { coTheLap: boolean; banGhi: Entry[] };
    expect(book.coTheLap).toBe(false);
    expect(book.banGhi.map((x) => x.so)).toEqual([`${code}-0002`, `${code}-0001`]);
    expect(book.banGhi[0].thaoTac).toEqual({ sua: false, huy: false, trinh: false, rutTrinh: false });
    await call('get', outsider, url, undefined, 403);
    await call('get', outsider, `/ban-ghi-bieu-mau/${e.id}`, undefined, 404);
  });

  it('đổi bộ trường lập phiên bản mới; bản ghi cũ giữ phiên bản cũ; sửa, hủy có lý do; ngừng dùng thì không lập mới; có nhật ký', async () => {
    const url = `/du-an/${projectId}/bieu-mau-noi-bo/${formId}/ban-ghi`;
    const same = (await call('put', board, `/bieu-mau-noi-bo/${formId}`, { ten: 'Sổ theo dõi đổ bê tông (giả lập, đổi tên)', dangDung: true, truong: definition.truong, vaiTroNhap: [...definition.vaiTroNhap].reverse() }, 200)) as Form;
    expect(same.phienBan).toBe(1);
    const v2 = (await call('put', board, `/bieu-mau-noi-bo/${formId}`, {
      ten: 'Sổ theo dõi đổ bê tông (giả lập)', dangDung: true,
      truong: [...definition.truong, { ma: 'nhiet_do', nhan: 'Nhiệt độ', loai: 'SO', batBuoc: true }], vaiTroNhap: definition.vaiTroNhap,
    }, 200)) as Form;
    expect(v2.phienBan).toBe(2);
    expect(v2.cacPhienBan.map((v) => v.phienBan)).toEqual([2, 1]);

    const book = (await call('get', engineer, url, undefined, 200)) as { banGhi: Entry[] };
    const old = book.banGhi.find((x) => x.so === `${code}-0001`)!;
    expect(old.phienBan).toBe(1);
    // Sửa bản ghi cũ: kiểm theo phiên bản 1 (không đòi trường mới).
    const edited = (await call('put', engineer, `/ban-ghi-bieu-mau/${old.id}`, { giaTri: { noi_dung: 'Đổ bê tông bệ T3 (giả lập, sửa)', khoi_luong: '46' } }, 200)) as Entry;
    expect(edited.giaTri).toMatchObject({ khoi_luong: '46.0000', hang_muc: null });
    await call('put', accountant, `/ban-ghi-bieu-mau/${old.id}`, { giaTri: { noi_dung: 'x', khoi_luong: 1 } }, 403);
    // Bản ghi mới phải theo phiên bản 2.
    await call('post', engineer, url, { giaTri: { noi_dung: 'Mới', khoi_luong: 1 } }, 400);
    const e3 = (await call('post', engineer, url, { giaTri: { noi_dung: 'Mới', khoi_luong: 1, nhiet_do: '31.5' } }, 201)) as Entry;
    expect(e3.phienBan).toBe(2);

    await call('post', engineer, `/ban-ghi-bieu-mau/${old.id}/huy`, { lyDo: '' }, 400);
    const cancelled = (await call('post', engineer, `/ban-ghi-bieu-mau/${old.id}/huy`, { lyDo: 'Nhập trùng (giả lập)' }, 201)) as Entry;
    expect(cancelled).toMatchObject({ trangThai: 'HUY', lyDoHuy: 'Nhập trùng (giả lập)', thaoTac: { sua: false, huy: false } });
    await call('put', engineer, `/ban-ghi-bieu-mau/${old.id}`, { giaTri: { noi_dung: 'x', khoi_luong: 1 } }, 409);
    const visible = (await call('get', engineer, url, undefined, 200)) as { banGhi: Entry[] };
    expect(visible.banGhi.map((x) => x.so)).not.toContain(`${code}-0001`);
    const all = (await call('get', engineer, `${url}?huy=1`, undefined, 200)) as { banGhi: Entry[] };
    expect(all.banGhi.map((x) => x.so)).toContain(`${code}-0001`);

    await call('put', board, `/bieu-mau-noi-bo/${formId}`, { ten: 'Sổ theo dõi đổ bê tông (giả lập)', dangDung: false, truong: v2.truong, vaiTroNhap: v2.vaiTroNhap }, 200);
    await call('post', engineer, url, { giaTri: { noi_dung: 'Mới', khoi_luong: 1, nhiet_do: 30 } }, 409);

    const audit = await t.prisma.auditLog.findMany({ where: { entityId: { in: [formId, old.id] } } });
    expect(audit.map((a) => a.action).sort()).toEqual(expect.arrayContaining(['TAO', 'SUA', 'HUY']));
  });
});
