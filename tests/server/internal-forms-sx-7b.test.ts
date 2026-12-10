// SX-7b (docs/73 mục SX-7): biểu mẫu nội bộ nối luồng duyệt chung M14 — cờ "cần duyệt" là cấu hình của từng biểu mẫu; bản ghi trình,
// duyệt, trả lại (bắt buộc lý do), rút trình; bản ghi chờ duyệt, đã duyệt bị khóa. Loại chứng từ BIEU_MAU_NOI_BO, bảng mặc định một cấp
// chỉ huy trưởng hoặc giám đốc dự án (chưa phải quy chế của 368). Dữ liệu giả lập.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_TIERS, DOC_TYPE_DEFS, DOC_TYPES } from '../../app/server/src/approvals/approval-doc-types.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

describe('SX-7b: loại chứng từ biểu mẫu nội bộ (không cần cơ sở dữ liệu)', () => {
  it('có loại BIEU_MAU_NOI_BO, không có số tiền; bảng mặc định một cấp chỉ huy trưởng hoặc giám đốc dự án của dự án', () => {
    expect(DOC_TYPES).toContain('BIEU_MAU_NOI_BO');
    expect(DOC_TYPE_DEFS.BIEU_MAU_NOI_BO).toMatchObject({ ten: 'Biểu mẫu nội bộ', soTien: 'KHONG', quyenXemTien: null });
    expect(DOC_TYPE_DEFS.BIEU_MAU_NOI_BO.docInfo).not.toBeNull();
    expect(DEFAULT_TIERS.BIEU_MAU_NOI_BO).toEqual([
      { bac: 1, dieuKien: [], cap: [{ cap: 1, vaiTro: ['CHI_HUY_TRUONG', 'GIAM_DOC_DU_AN'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24 }] },
    ]);
  });
});

type Form = { id: string; canDuyet: boolean; phienBan: number };
type Entry = {
  id: string; so: string; trangThai: string; canDuyet: boolean; lyDoTraLai: string | null; trinhLuc: string | null; duyetLuc: string | null;
  thaoTac: { sua: boolean; huy: boolean; trinh: boolean; rutTrinh: boolean };
};

describe.skipIf(!hasDatabase)('SX-7b: trình, duyệt bản ghi biểu mẫu nội bộ qua luồng duyệt chung (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let board: TestUser;
  let engineer: TestUser;
  let chief: TestUser;
  let accountant: TestUser;
  let formId: string;
  const code = `KT-${randomUUID().slice(0, 8).toUpperCase()}`;
  const truong = [
    { ma: 'noi_dung', nhan: 'Nội dung kiểm tra', loai: 'VAN_BAN', batBuoc: true },
    { ma: 'dat', nhan: 'Đạt', loai: 'CO_KHONG', batBuoc: false },
  ];

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body ?? {});
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (biểu mẫu nội bộ cần duyệt SX-7b)');
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('cờ "cần duyệt" là cấu hình của biểu mẫu: mặc định tắt (không trình được), bật không lập phiên bản mới', async () => {
    const f = (await call('post', board, '/bieu-mau-noi-bo', { ma: code, ten: 'Phiếu kiểm tra nội bộ (giả lập)', loai: 'BIEU_MAU', truong, vaiTroNhap: ['KY_THUAT_HIEN_TRUONG'] }, 201)) as Form;
    expect(f.canDuyet).toBe(false);
    formId = f.id;
    const e = (await call('post', engineer, `/du-an/${projectId}/bieu-mau-noi-bo/${formId}/ban-ghi`, { giaTri: { noi_dung: 'Kiểm tra cốp pha (giả lập)' } }, 201)) as Entry;
    expect(e.thaoTac).toEqual({ sua: true, huy: true, trinh: false, rutTrinh: false });
    const refused = await call('post', engineer, `/ban-ghi-bieu-mau/${e.id}/trinh-duyet`, {}, 409);
    expect(JSON.stringify(refused)).toMatch(/không bật/);
    // Sửa định nghĩa không gửi canDuyet thì giữ như cũ; bật thì vẫn phiên bản 1.
    const kept = (await call('put', board, `/bieu-mau-noi-bo/${formId}`, { ten: 'Phiếu kiểm tra nội bộ (giả lập)', dangDung: true, truong, vaiTroNhap: ['KY_THUAT_HIEN_TRUONG'] }, 200)) as Form;
    expect(kept.canDuyet).toBe(false);
    const on = (await call('put', board, `/bieu-mau-noi-bo/${formId}`, { ten: 'Phiếu kiểm tra nội bộ (giả lập)', dangDung: true, canDuyet: true, truong, vaiTroNhap: ['KY_THUAT_HIEN_TRUONG'] }, 200)) as Form;
    expect(on).toMatchObject({ canDuyet: true, phienBan: 1 });
    await call('put', engineer, `/bieu-mau-noi-bo/${formId}`, { ten: 'x', dangDung: true, canDuyet: false, truong, vaiTroNhap: ['KY_THUAT_HIEN_TRUONG'] }, 403);
  });

  it('trình → khóa → trả lại có lý do → sửa, trình lại → rút trình → trình lại → duyệt → khóa hẳn; tách nhiệm vụ; có nhật ký', async () => {
    const url = `/du-an/${projectId}/bieu-mau-noi-bo/${formId}/ban-ghi`;
    const e = (await call('post', engineer, url, { giaTri: { noi_dung: 'Kiểm tra cốt thép trụ T3 (giả lập)', dat: true } }, 201)) as Entry;
    expect(e).toMatchObject({ trangThai: 'NHAP', canDuyet: true, thaoTac: { trinh: true, rutTrinh: false } });

    // Người không giữ vai trò được nhập không trình được.
    await call('post', accountant, `/ban-ghi-bieu-mau/${e.id}/trinh-duyet`, {}, 403);
    const sent = (await call('post', engineer, `/ban-ghi-bieu-mau/${e.id}/trinh-duyet`, {}, 201)) as Entry;
    expect(sent).toMatchObject({ trangThai: 'CHO_DUYET', thaoTac: { sua: false, huy: false, trinh: false, rutTrinh: true } });
    expect(sent.trinhLuc).not.toBeNull();
    await call('post', engineer, `/ban-ghi-bieu-mau/${e.id}/trinh-duyet`, {}, 409);
    // Đang chờ duyệt: không sửa, không hủy.
    expect(JSON.stringify(await call('put', engineer, `/ban-ghi-bieu-mau/${e.id}`, { giaTri: { noi_dung: 'sửa' } }, 409))).toMatch(/đang chờ duyệt/);
    await call('post', engineer, `/ban-ghi-bieu-mau/${e.id}/huy`, { lyDo: 'thử' }, 409);

    // Người lập không tự duyệt; người không thuộc bậc duyệt bị bộ chung chặn.
    await call('post', engineer, `/ban-ghi-bieu-mau/${e.id}/duyet`, {}, 403);
    expect(JSON.stringify(await call('post', accountant, `/ban-ghi-bieu-mau/${e.id}/duyet`, {}, 403))).toMatch(/bậc duyệt/);

    // Trả lại phải có lý do.
    await call('post', chief, `/ban-ghi-bieu-mau/${e.id}/tra-lai`, { lyDo: '' }, 400);
    const back = (await call('post', chief, `/ban-ghi-bieu-mau/${e.id}/tra-lai`, { lyDo: 'Thiếu ảnh nghiệm thu (giả lập)' }, 201)) as Entry;
    // Người duyệt không giữ vai trò được nhập nên không thấy nút sửa; người nhập thấy sửa, trình lại.
    expect(back).toMatchObject({ trangThai: 'NHAP', lyDoTraLai: 'Thiếu ảnh nghiệm thu (giả lập)', thaoTac: { sua: false, trinh: false } });
    expect(((await call('get', engineer, `/ban-ghi-bieu-mau/${e.id}`, undefined, 200)) as Entry).thaoTac).toEqual({ sua: true, huy: true, trinh: true, rutTrinh: false });
    await call('put', engineer, `/ban-ghi-bieu-mau/${e.id}`, { giaTri: { noi_dung: 'Kiểm tra cốt thép trụ T3 (giả lập, bổ sung)', dat: true } }, 200);
    const again = (await call('post', engineer, `/ban-ghi-bieu-mau/${e.id}/trinh-duyet`, {}, 201)) as Entry;
    expect(again).toMatchObject({ trangThai: 'CHO_DUYET', lyDoTraLai: null });

    // Rút trình: phải có lý do, người giữ vai trò được nhập mới rút được; phiên duyệt đang dở bị hủy.
    await call('post', accountant, `/ban-ghi-bieu-mau/${e.id}/rut-trinh`, { lyDo: 'thử' }, 403);
    await call('post', engineer, `/ban-ghi-bieu-mau/${e.id}/rut-trinh`, { lyDo: '' }, 400);
    const pulled = (await call('post', engineer, `/ban-ghi-bieu-mau/${e.id}/rut-trinh`, { lyDo: 'Cần đổi nội dung (giả lập)' }, 201)) as Entry;
    expect(pulled.trangThai).toBe('NHAP');

    await call('post', engineer, `/ban-ghi-bieu-mau/${e.id}/trinh-duyet`, {}, 201);
    const done = (await call('post', chief, `/ban-ghi-bieu-mau/${e.id}/duyet`, { yKien: 'Đạt (giả lập)' }, 201)) as Entry;
    expect(done).toMatchObject({ trangThai: 'DA_DUYET', thaoTac: { sua: false, huy: false, trinh: false, rutTrinh: false } });
    expect(done.duyetLuc).not.toBeNull();

    // Đã duyệt: khóa hẳn.
    expect(JSON.stringify(await call('put', engineer, `/ban-ghi-bieu-mau/${e.id}`, { giaTri: { noi_dung: 'sửa' } }, 409))).toMatch(/đã duyệt và bị khóa/);
    await call('post', engineer, `/ban-ghi-bieu-mau/${e.id}/huy`, { lyDo: 'thử' }, 409);
    await call('post', engineer, `/ban-ghi-bieu-mau/${e.id}/trinh-duyet`, {}, 409);
    await call('post', chief, `/ban-ghi-bieu-mau/${e.id}/duyet`, {}, 409);
    await call('post', chief, `/ban-ghi-bieu-mau/${e.id}/tra-lai`, { lyDo: 'thử' }, 409);

    // Truy vết ở bộ chung: lần 1 trả lại, lần 2 hủy (rút trình), lần 3 đã duyệt.
    const requests = await t.prisma.approvalRequest.findMany({ where: { docType: 'BIEU_MAU_NOI_BO', docId: e.id }, orderBy: { round: 'asc' } });
    expect(requests.map((r) => [r.round, r.status])).toEqual([[1, 'TRA_LAI'], [2, 'HUY'], [3, 'DA_DUYET']]);
    expect(requests[2]!.title).toBe(`${e.so} — Phiếu kiểm tra nội bộ (giả lập)`);
    expect(requests[2]!.projectId).toBe(projectId);

    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'InternalFormEntry', entityId: e.id } });
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['TRINH_DUYET', 'TRA_LAI', 'RUT_TRINH', 'DUYET']));
  });

  it('tắt "cần duyệt" sau đó: bản ghi đã duyệt vẫn khóa; bản ghi nháp mới không trình được', async () => {
    await call('put', board, `/bieu-mau-noi-bo/${formId}`, { ten: 'Phiếu kiểm tra nội bộ (giả lập)', dangDung: true, canDuyet: false, truong, vaiTroNhap: ['KY_THUAT_HIEN_TRUONG'] }, 200);
    const book = (await call('get', engineer, `/du-an/${projectId}/bieu-mau-noi-bo/${formId}/ban-ghi`, undefined, 200)) as { banGhi: Entry[] };
    const approved = book.banGhi.find((x) => x.trangThai === 'DA_DUYET')!;
    expect(approved.thaoTac).toEqual({ sua: false, huy: false, trinh: false, rutTrinh: false });
    const draft = book.banGhi.find((x) => x.trangThai === 'NHAP')!;
    expect(draft.thaoTac.trinh).toBe(false);
    await call('post', engineer, `/ban-ghi-bieu-mau/${draft.id}/trinh-duyet`, {}, 409);
  });
});
