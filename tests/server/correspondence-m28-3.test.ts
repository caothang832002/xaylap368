// M28-3 (docs/61 mục 7 số 10 — PL-72 CHUA-DOI-CHIEU): văn thư — sổ và mục sổ.
// Cấp số trong giao dịch có khóa dòng sổ (20 lượt đồng thời → 20 số liên tiếp), hủy giữ số, văn bản đi chỉ có số khi phát hành,
// sổ năm mới bắt đầu từ 1, hạn xử lý theo độ khẩn, quyền xem mục sổ (mục 4.9), liên kết trả lời, tự gom vào thư mục kho công ty và
// thư mục 15 của hồ sơ dự án. Văn bản, nơi gửi, nội dung tệp đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { vnDate } from '../../app/server/src/work/work-calendar.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

interface EntryView {
  id: string;
  soId: string;
  namSo: number | null;
  so: number | null;
  kyHieu: string | null;
  trangThai: string;
  trichYeu: string;
  hanChe: boolean;
  mucXem: string;
  hanXuLy?: string | null;
  doMat: string;
}

interface BookView {
  id: string;
  ma: string;
  nam: number;
  soHienTai: number;
  chieu: string;
}

describe.skipIf(!hasDatabase)('M28-3: văn thư — sổ, cấp số, mục sổ (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let clerk: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let external: TestUser;
  let projectId: string;
  let projectCode: string;
  const thisYear = Number(vnDate(new Date()).slice(0, 4));

  const createBook = async (user: TestUser, body: Record<string, unknown>, status = 201) => {
    const res = await api(t.app, user).post('/van-thu/so', body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as BookView;
  };

  const register = async (user: TestUser, bookId: string, body: Record<string, unknown> = {}, status = 201) => {
    const res = await api(t.app, user).post(`/van-thu/so/${bookId}/vao-so`, { trichYeu: 'Công văn giả lập về tiến độ', noiGui: 'Ban quản lý dự án giả lập', ...body });
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as EntryView;
  };

  const companyFolder = async (code: string) => {
    const res = await api(t.app, admin).get('/kho-ho-so/thu-muc?phamVi=CONG_TY');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const found = (res.body as { id: string; maMau: string | null }[]).find((folder) => folder.maMau === code);
    expect(found, code).toBeTruthy();
    return found!.id;
  };

  const upload = async (user: TestUser, folderId: string, name: string, fields: Record<string, string> = {}) => {
    const res = await api(t.app, user).upload('/kho-ho-so/tai-lieu', Buffer.from(`%PDF-1.4\nvan-ban-gia-lap-${name}-${uniq('x')}`), `${name}.pdf`, { thuMucId: folderId, ten: name, ...fields });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.id as string;
  };

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    clerk = await createUser(t.prisma, [{ role: 'VAN_THU', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    projectCode = uniq('DAVT');
    const created = await api(t.app, admin).post('/du-an', { ma: projectCode, ten: 'Dự án văn thư giả lập' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    projectId = created.body.id as string;
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    external = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    await t.prisma.user.update({ where: { id: external.id }, data: { external: true } });
    const seeded = await api(t.app, admin).post('/kho-ho-so/cong-ty/bo-sung-tu-mau');
    expect(seeded.status, JSON.stringify(seeded.body)).toBe(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('PL-72 kiểm thử 10: 20 lượt vào sổ đồng thời cho cùng sổ ra 20 số liên tiếp không trùng', async () => {
    const book = await createBook(clerk, { ma: uniq('DEN'), ten: 'Sổ đến kiểm thử đồng thời', chieu: 'DEN', phamVi: 'CONG_TY', mauSo: '{so}' });
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        api(t.app, clerk).post(`/van-thu/so/${book.id}/vao-so`, { trichYeu: `Văn bản giả lập số ${index + 1}`, noiGui: 'Sở giả lập' })),
    );
    for (const res of results) expect(res.status, JSON.stringify(res.body)).toBe(201);
    const numbers = results.map((res) => (res.body as EntryView).so!).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 20 }, (_, index) => index + 1));
    const books = await api(t.app, clerk).get(`/van-thu/so?phamVi=CONG_TY`);
    expect((books.body as BookView[]).find((row) => row.id === book.id)!.soHienTai).toBe(20);
  });

  it('PL-72 kiểm thử 10: hủy mục giữ số — số không dùng lại; hủy phải ghi lý do', async () => {
    const book = await createBook(clerk, { ma: uniq('DEN'), ten: 'Sổ đến kiểm thử hủy', chieu: 'DEN', phamVi: 'CONG_TY', mauSo: '{so}' });
    const first = await register(clerk, book.id);
    const second = await register(clerk, book.id);
    expect([first.so, second.so]).toEqual([1, 2]);
    const noReason = await api(t.app, clerk).post(`/van-thu/muc/${second.id}/huy`, {});
    expect(noReason.status).toBe(400);
    const cancelled = await api(t.app, clerk).post(`/van-thu/muc/${second.id}/huy`, { lyDo: 'Vào sổ nhầm văn bản' });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(201);
    expect(cancelled.body).toMatchObject({ trangThai: 'HUY', so: 2, lyDoHuy: 'Vào sổ nhầm văn bản' });
    const third = await register(clerk, book.id);
    expect(third.so).toBe(3);
    // Người không giữ sổ không vào sổ, không hủy được.
    await register(engineer, book.id, {}, 403);
    expect((await api(t.app, engineer).post(`/van-thu/muc/${first.id}/huy`, { lyDo: 'Thử hủy' })).status).toBe(404);
  });

  it('PL-72 kiểm thử 10: văn bản đi chỉ có số khi phát hành; số theo mẫu ký hiệu của sổ', async () => {
    const code = uniq('CVDI');
    const book = await createBook(clerk, { ma: code, ten: 'Sổ công văn đi kiểm thử', chieu: 'DI', phamVi: 'CONG_TY', mauSo: '{so}/{nam}/CV-GL' });
    const draft = await api(t.app, director).post(`/van-thu/so/${book.id}/du-thao`, {
      trichYeu: 'Công văn giả lập đề nghị nghiệm thu', nguoiKy: 'Người ký giả lập', noiNhan: [{ loai: 'KHAC', ten: 'Chủ đầu tư giả lập' }],
    });
    expect(draft.status, JSON.stringify(draft.body)).toBe(201);
    expect(draft.body).toMatchObject({ trangThai: 'NHAP', so: null, kyHieu: null });
    // Chưa duyệt thì không phát hành (luồng trình duyệt M14 là việc M28-4).
    const early = await api(t.app, clerk).post(`/van-thu/muc/${draft.body.id}/phat-hanh`, {});
    expect(early.status).toBe(400);
    expect((await api(t.app, clerk).get(`/van-thu/so?phamVi=CONG_TY`)).body.find((row: BookView) => row.id === book.id).soHienTai).toBe(0);
    // Mô phỏng đã duyệt xong (M28-4 sẽ đặt trạng thái qua M14).
    await t.prisma.correspondence.update({ where: { id: draft.body.id as string }, data: { status: 'DA_DUYET' } });
    const notClerk = await api(t.app, director).post(`/van-thu/muc/${draft.body.id}/phat-hanh`, {});
    expect(notClerk.status).toBe(403);
    const issued = await api(t.app, clerk).post(`/van-thu/muc/${draft.body.id}/phat-hanh`, { cachGui: 'THU_DIEN_TU' });
    expect(issued.status, JSON.stringify(issued.body)).toBe(201);
    expect(issued.body).toMatchObject({ trangThai: 'DA_PHAT_HANH', so: 1, kyHieu: `1/${thisYear}/CV-GL`, cachNhanGui: 'THU_DIEN_TU' });
    // Phát hành lại không cấp số lần hai.
    const again = await api(t.app, clerk).post(`/van-thu/muc/${draft.body.id}/phat-hanh`, {});
    expect(again.status).toBe(400);
    // Ràng buộc CSDL: nháp không được mang số.
    const other = await api(t.app, director).post(`/van-thu/so/${book.id}/du-thao`, { trichYeu: 'Nháp thứ hai giả lập' });
    await expect(t.prisma.correspondence.update({ where: { id: other.body.id as string }, data: { number: 99 } })).rejects.toThrow();
  });

  it('PL-72 kiểm thử 10: sang năm mới dùng sổ năm mới cùng mã, số bắt đầu lại từ 1', async () => {
    const code = uniq('DENNAM');
    const old = await createBook(clerk, { ma: code, ten: 'Sổ đến kiểm thử năm', chieu: 'DEN', phamVi: 'CONG_TY', nam: thisYear - 1, mauSo: '{so}' });
    const a = await register(clerk, old.id, { ngayDen: `${thisYear - 1}-03-02` });
    const b = await register(clerk, old.id, { ngayDen: `${thisYear - 1}-05-04` });
    expect([a.so, b.so, a.namSo, b.namSo]).toEqual([1, 2, thisYear - 1, thisYear - 1]);
    const c = await register(clerk, old.id, {});
    expect(c.so).toBe(1);
    expect(c.namSo).toBe(thisYear);
    expect(c.soId).not.toBe(old.id);
    const books = (await api(t.app, clerk).get('/van-thu/so?phamVi=CONG_TY')).body as BookView[];
    expect(books.filter((row) => row.ma === code).map((row) => [row.nam, row.soHienTai])).toEqual([[thisYear, 1], [thisYear - 1, 2]]);
    // Gửi vào sổ năm mới hay sổ năm cũ, cùng năm vẫn ra số tiếp theo.
    const d = await register(clerk, c.soId, { ngayDen: `${thisYear - 1}-12-30` });
    expect([d.namSo, d.so]).toEqual([thisYear - 1, 3]);
    // Ngày đến sau hôm nay bị từ chối.
    await register(clerk, old.id, { ngayDen: `${thisYear + 1}-01-01` }, 400);
  });

  it('Hạn xử lý mặc định theo độ khẩn (ngày làm việc), sửa được; độ khẩn lạ bị từ chối', async () => {
    const book = await createBook(clerk, { ma: uniq('DEN'), ten: 'Sổ đến kiểm thử hạn', chieu: 'DEN', phamVi: 'CONG_TY', mauSo: '{so}' });
    // 02/06/2025 là thứ hai: Khẩn 3 ngày làm việc → thứ năm 05/06; Thường 7 → thứ tư 11/06 (bỏ thứ bảy, chủ nhật 07–08/06).
    const urgent = await register(clerk, book.id, { ngayDen: '2025-06-02', doKhan: 'KHAN' });
    expect(urgent.hanXuLy).toBe('2025-06-05');
    const normal = await register(clerk, book.id, { ngayDen: '2025-06-02' });
    expect(normal.hanXuLy).toBe('2025-06-11');
    const fixed = await register(clerk, book.id, { ngayDen: '2025-06-02', doKhan: 'HOA_TOC', hanXuLy: '2025-06-20' });
    expect(fixed.hanXuLy).toBe('2025-06-20');
    await register(clerk, book.id, { doKhan: 'SIEU_KHAN' }, 400);
    await register(clerk, book.id, { noiGui: undefined }, 400);
  });

  it('Quyền xem mục sổ (docs/61 mục 4.9): văn thư thấy mục của sổ mình, mục MAT chỉ thấy số; người khác thấy khi xem được tài liệu', async () => {
    const book = await createBook(clerk, { ma: uniq('DEN'), ten: 'Sổ đến kiểm thử quyền', chieu: 'DEN', phamVi: 'CONG_TY', mauSo: '{so}' });
    const legal = await companyFolder('01');
    const openDoc = await upload(director, legal, 'thong-bao-gia-lap');
    const secretDoc = await upload(director, legal, 'quyet-dinh-mat-gia-lap', { doMat: 'MAT' });
    const plain = await register(clerk, book.id, { trichYeu: 'Văn bản không gắn tài liệu' });
    const withDoc = await register(director, book.id, { trichYeu: 'Thông báo có tài liệu', taiLieuId: openDoc }, 403);
    expect(withDoc).toBeTruthy();
    // Văn thư không xem được tài liệu MAT nên không gắn được (404 như không có).
    await register(clerk, book.id, { trichYeu: 'Gắn tài liệu mật', taiLieuId: secretDoc }, 404);
    const linked = await register(clerk, book.id, { trichYeu: 'Thông báo có tài liệu', taiLieuId: openDoc });
    // Mục MAT: lập tay (văn thư ghi độ mật), không gắn tài liệu — ban giám đốc không giữ sổ, không lập nên không thấy.
    const secret = await register(clerk, book.id, { trichYeu: 'Nội dung mật giả lập', doMat: 'MAT' });
    expect(secret.mucXem).toBe('DAY_DU'); // người lập
    await t.prisma.correspondence.update({ where: { id: secret.id }, data: { createdById: director.id } });
    const limited = await api(t.app, clerk).get(`/van-thu/muc/${secret.id}`);
    expect(limited.status).toBe(200);
    expect(limited.body).toMatchObject({ hanChe: true, trichYeu: 'Văn bản mật', so: secret.so });
    expect(JSON.stringify(limited.body)).not.toContain('Nội dung mật giả lập');
    // Tìm theo chữ không lộ mục mật bị che.
    const search = await api(t.app, clerk).get(`/van-thu/muc?soId=${book.id}&q=${encodeURIComponent('mật giả lập')}`);
    expect((search.body.muc as EntryView[]).map((row) => row.id)).not.toContain(secret.id);
    // Kỹ thuật hiện trường: không giữ sổ — chỉ thấy mục có tài liệu mình xem được.
    expect((await api(t.app, engineer).get(`/van-thu/muc/${plain.id}`)).status).toBe(404);
    expect((await api(t.app, engineer).get(`/van-thu/muc/${linked.id}`)).status).toBe(200);
    const list = await api(t.app, engineer).get(`/van-thu/muc?soId=${book.id}`);
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    expect((list.body.muc as EntryView[]).map((row) => row.id)).toEqual([linked.id]);
    // Một tài liệu chỉ gắn một mục sổ.
    await register(clerk, book.id, { taiLieuId: openDoc }, 409);
    // Tài khoản ngoài không dùng sổ văn thư (đường dẫn không khai báo cho tài khoản ngoài → chặn ở lớp thứ nhất).
    expect((await api(t.app, external).get('/van-thu/so')).status).toBe(403);
    expect((await api(t.app, external).get(`/van-thu/muc/${linked.id}`)).status).toBe(403);
  });

  it('Liên kết trả lời hai chiều giữa văn bản đến và văn bản đi', async () => {
    const incoming = await createBook(clerk, { ma: uniq('DEN'), ten: 'Sổ đến kiểm thử trả lời', chieu: 'DEN', phamVi: 'CONG_TY', mauSo: '{so}' });
    const outgoing = await createBook(clerk, { ma: uniq('DI'), ten: 'Sổ đi kiểm thử trả lời', chieu: 'DI', phamVi: 'CONG_TY', mauSo: '{so}/{nam}/TL-GL' });
    const asked = await register(clerk, incoming.id, { trichYeu: 'Đề nghị giải trình giả lập' });
    const other = await register(clerk, incoming.id, { trichYeu: 'Văn bản đến khác' });
    const reply = await api(t.app, clerk).post(`/van-thu/so/${outgoing.id}/du-thao`, { trichYeu: 'Trả lời đề nghị giải trình', traLoiChoId: asked.id });
    expect(reply.status, JSON.stringify(reply.body)).toBe(201);
    const detail = await api(t.app, clerk).get(`/van-thu/muc/${asked.id}`);
    expect(detail.body.duocTraLoiBoi.map((row: { id: string }) => row.id)).toEqual([reply.body.id]);
    const back = await api(t.app, clerk).get(`/van-thu/muc/${reply.body.id}`);
    expect(back.body.traLoiCho).toMatchObject({ id: asked.id, so: asked.so });
    // Đến ↔ đến không liên kết.
    const wrong = await api(t.app, clerk).patch(`/van-thu/muc/${other.id}`, { traLoiChoId: asked.id });
    expect(wrong.status).toBe(400);
  });

  it('Bộ sổ mặc định và tự gom: thư mục "Văn bản đến" của kho công ty, thư mục 15 của hồ sơ dự án (không gom nháp)', async () => {
    const companyDefaults = await api(t.app, clerk).post('/van-thu/so/mac-dinh', { phamVi: 'CONG_TY' });
    expect(companyDefaults.status, JSON.stringify(companyDefaults.body)).toBe(201);
    const again = await api(t.app, clerk).post('/van-thu/so/mac-dinh', { phamVi: 'CONG_TY' });
    expect(again.body.them).toBe(0);
    expect((await api(t.app, engineer).post('/van-thu/so/mac-dinh', { phamVi: 'CONG_TY' })).status).toBe(403);

    // Kho công ty: mục sổ đến công ty hiện trong thư mục 03 (tự gom), kèm tệp khi người xem được tải.
    const companyIn = (await api(t.app, clerk).get('/van-thu/so?phamVi=CONG_TY&chieu=DEN')).body as BookView[];
    const legal = await companyFolder('01');
    const docId = await upload(clerk, legal, 'cong-van-den-gia-lap');
    const entry = await register(clerk, companyIn[0]!.id, { trichYeu: 'Công văn đến gom vào kho', taiLieuId: docId });
    const incomingFolder = await companyFolder('03');
    const view = await api(t.app, clerk).get(`/kho-ho-so/thu-muc/${incomingFolder}`);
    expect(view.status, JSON.stringify(view.body)).toBe(200);
    const item = (view.body.tuGom as { ten: string; lienKet: string; tep: { tenTep: string }[] }[]).find((row) => row.lienKet === `van-thu/muc/${entry.id}`);
    expect(item, JSON.stringify(view.body.tuGom)).toBeTruthy();
    expect(item!.ten).toContain('Công văn đến gom vào kho');
    expect(item!.tep).toHaveLength(1);
    expect(JSON.stringify(view.body.tuGom)).not.toContain('storageKey');

    // Dự án: sổ đến, sổ đi mặc định mang mã dự án; thư mục 15 là tự gom văn thư.
    const projectDefaults = await api(t.app, clerk).post('/van-thu/so/mac-dinh', { phamVi: 'DU_AN', duAnId: projectId });
    expect(projectDefaults.status, JSON.stringify(projectDefaults.body)).toBe(201);
    expect(projectDefaults.body.ma).toEqual([`${projectCode}-DEN`, `${projectCode}-DI`]);
    const projectBooks = (await api(t.app, clerk).get(`/van-thu/so?phamVi=DU_AN&duAnId=${projectId}`)).body as BookView[];
    const projectIn = projectBooks.find((row) => row.chieu === 'DEN')!;
    const projectOut = projectBooks.find((row) => row.chieu === 'DI')!;
    const received = await register(clerk, projectIn.id, { trichYeu: 'Văn bản đến của dự án giả lập' });
    const draft = await api(t.app, clerk).post(`/van-thu/so/${projectOut.id}/du-thao`, { trichYeu: 'Nháp văn bản đi dự án' });
    expect(draft.status).toBe(201);
    await t.prisma.correspondence.update({ where: { id: draft.body.id as string }, data: { status: 'DA_DUYET' } });
    const issued = await api(t.app, clerk).post(`/van-thu/muc/${draft.body.id}/phat-hanh`, {});
    expect(issued.body.kyHieu).toBe(`1/${thisYear}/${projectCode}`);
    const unsent = await api(t.app, clerk).post(`/van-thu/so/${projectOut.id}/du-thao`, { trichYeu: 'Nháp chưa phát hành' });
    expect(unsent.status).toBe(201);

    const tree = await api(t.app, clerk).get(`/du-an/${projectId}/ho-so/thu-muc`);
    expect(tree.status, JSON.stringify(tree.body)).toBe(200);
    const folder15 = (tree.body as { id: string; maMau: string; loai: string; tuGom: string }[]).find((row) => row.maMau === '15')!;
    expect(folder15).toMatchObject({ loai: 'TU_GOM', tuGom: 'VAN_THU' });
    const content = await api(t.app, clerk).get(`/du-an/${projectId}/ho-so/thu-muc/${folder15.id}`);
    expect(content.status, JSON.stringify(content.body)).toBe(200);
    const links = (content.body.tuGom as { lienKet: string }[]).map((row) => row.lienKet);
    expect(links).toContain(`van-thu/muc/${received.id}`);
    expect(links).toContain(`van-thu/muc/${draft.body.id}`);
    expect(links).not.toContain(`van-thu/muc/${unsent.body.id}`);
    // Kỹ thuật hiện trường của dự án: mục không gắn tài liệu mình xem được thì không hiện.
    const engineerView = await api(t.app, engineer).get(`/du-an/${projectId}/ho-so/thu-muc/${folder15.id}`);
    expect(engineerView.status, JSON.stringify(engineerView.body)).toBe(200);
    expect(engineerView.body.tuGom).toEqual([]);
    // Thư mục tự gom không nhận tải lên.
    const put = await api(t.app, clerk).upload(`/du-an/${projectId}/ho-so/tai-lieu`, Buffer.from('%PDF-1.4\ngia-lap'), 'thu.pdf', { thuMucId: folder15.id, ten: 'thu' });
    expect(put.status).toBe(400);
  });

  it('Cấu hình văn thư: ai cũng đọc được trong nội bộ, chỉ KHO_HO_SO_CAU_HINH sửa; độ khẩn mặc định phải có trong danh sách', async () => {
    const read = await api(t.app, engineer).get('/cau-hinh/van-thu');
    expect(read.status).toBe(200);
    expect(read.body.phapLy.congTacVanThu).toContain('CHUA-DOI-CHIEU');
    const value = { ...read.body.giaTri, doKhanMacDinh: 'KHONG_CO' };
    expect((await api(t.app, clerk).put('/cau-hinh/van-thu', read.body.giaTri)).status).toBe(403);
    expect((await api(t.app, admin).put('/cau-hinh/van-thu', value)).status).toBe(400);
    expect((await api(t.app, admin).put('/cau-hinh/van-thu', read.body.giaTri)).status).toBe(200);
  });
});
