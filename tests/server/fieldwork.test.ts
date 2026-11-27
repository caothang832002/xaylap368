// M10-1 (docs/46 mục M10): đề trình hồ sơ, hỏi đáp kỹ thuật, tồn tại hiện trường — dữ liệu, API, nhắc hạn.
// Bài bắt buộc của đặc tả: quá hạn sinh nhắc; trình lại giữ lịch sử các vòng; người mở không tự đóng (IAM-02); người của dự án
// khác không thấy (tài khoản ngoài của tư vấn, chủ đầu tư là việc M8-2 — ở đây kiểm bằng người dùng chỉ có vai trò ở dự án khác).
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { canResubmit, DEFAULT_FIELDWORK_CONFIG, dueLevel, fieldworkConfigFrom, numberOf, overdueDays, selfCloseBlocked, submittalStatusAfter } from '../../app/server/src/fieldwork/fieldwork-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
/** Ngày cách hôm nay `offset` ngày, dạng YYYY-MM-DD (hạn phải từ hôm nay trở đi nên bài kiểm thử tính theo ngày thật). */
const fromToday = (offset: number) => new Date(Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`) + offset * 86_400_000).toISOString().slice(0, 10);

describe('M10-1: hàm thuần', () => {
  it('quá hạn và mức nhắc: đúng ngày hạn chưa quá hạn; quá hạn luôn nhắc; trong số ngày nhắc trước thì nhắc; xa hơn thì chưa', () => {
    expect(overdueDays(day('2026-12-10'), day('2026-12-10'))).toBe(0);
    expect(overdueDays(day('2026-12-10'), day('2026-12-13'))).toBe(3);
    expect(overdueDays(day('2026-12-10'), day('2026-12-01'))).toBe(0);
    expect(dueLevel(day('2026-12-10'), day('2026-12-11'), 2)).toEqual({ kind: 'QUA_HAN', daysLeft: -1 });
    expect(dueLevel(day('2026-12-10'), day('2026-12-10'), 2)).toEqual({ kind: 'MOC', moc: 2, daysLeft: 0 });
    expect(dueLevel(day('2026-12-10'), day('2026-12-08'), 2)).toEqual({ kind: 'MOC', moc: 2, daysLeft: 2 });
    expect(dueLevel(day('2026-12-10'), day('2026-12-07'), 2)).toBeNull();
    expect(dueLevel(day('2026-12-10'), day('2026-12-10'), 0)).toEqual({ kind: 'MOC', moc: 0, daysLeft: 0 });
  });

  it('trạng thái đề trình mang kết quả vòng mới nhất; chỉ trình lại khi bị yêu cầu trình lại hoặc không chấp thuận', () => {
    expect(submittalStatusAfter('CHAP_THUAN_CO_Y_KIEN')).toBe('CHAP_THUAN_CO_Y_KIEN');
    expect((['NHAP', 'CHO_TRA_LOI', 'CHAP_THUAN', 'CHAP_THUAN_CO_Y_KIEN', 'KHONG_CHAP_THUAN', 'TRINH_LAI', 'HUY'] as const).filter(canResubmit)).toEqual(['KHONG_CHAP_THUAN', 'TRINH_LAI']);
    expect(numberOf('DT', 7)).toBe('DT-0007');
  });

  it('cấu hình là dữ liệu: thiếu hoặc sai kiểu thì lấy mặc định; người mở không tự đóng chỉ áp cho loại trong cấu hình (IAM-02)', () => {
    expect(fieldworkConfigFrom(undefined)).toEqual(DEFAULT_FIELDWORK_CONFIG);
    expect(DEFAULT_FIELDWORK_CONFIG).toEqual({ nhacTruocNgay: 2, loaiKhongTuDong: ['CHAT_LUONG'], batBuocAnhSauSua: true });
    expect(fieldworkConfigFrom({ nhacTruocNgay: 5, loaiKhongTuDong: ['AN_TOAN', 'SAI', 'CHAT_LUONG'], batBuocAnhSauSua: false })).toEqual({ nhacTruocNgay: 5, loaiKhongTuDong: ['CHAT_LUONG', 'AN_TOAN'], batBuocAnhSauSua: false });
    expect(fieldworkConfigFrom({ nhacTruocNgay: -1, loaiKhongTuDong: 'CHAT_LUONG', batBuocAnhSauSua: 'co' })).toEqual(DEFAULT_FIELDWORK_CONFIG);
    expect(fieldworkConfigFrom({ loaiKhongTuDong: [] }).loaiKhongTuDong).toEqual([]);
    expect(selfCloseBlocked('CHAT_LUONG', 'u1', 'u1', DEFAULT_FIELDWORK_CONFIG)).toBe(true);
    expect(selfCloseBlocked('CHAT_LUONG', 'u1', 'u2', DEFAULT_FIELDWORK_CONFIG)).toBe(false);
    expect(selfCloseBlocked('AN_TOAN', 'u1', 'u1', DEFAULT_FIELDWORK_CONFIG)).toBe(false);
    expect(selfCloseBlocked('AN_TOAN', 'u1', 'u1', { ...DEFAULT_FIELDWORK_CONFIG, loaiKhongTuDong: ['AN_TOAN'] })).toBe(true);
    expect(selfCloseBlocked('CHAT_LUONG', null, 'u1', DEFAULT_FIELDWORK_CONFIG)).toBe(false);
  });
});

describe.skipIf(!hasDatabase)('M10-1: đề trình, hỏi đáp, tồn tại (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let engineer: TestUser; // kỹ thuật hiện trường: lập đề trình, hỏi đáp; mở tồn tại, báo đã sửa
  let engineer2: TestUser;
  let chief: TestUser; // chỉ huy trưởng: thêm ghi nhận trả lời, đóng tồn tại
  let director: TestUser;
  let keeper: TestUser; // thủ kho: chỉ xem
  let outsider: TestUser; // chỉ huy trưởng của dự án khác
  let admin: TestUser;
  let wbsId: string;

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  const reminders = async (user: TestUser, ngay: string, id: string) => ((await get(user, `/nhac-han?ngay=${ngay}`)).muc as { loai: string; id: string; moTa: string; hetHan: string; muc: { kind: string; daysLeft: number; moc?: number } }[]).filter((m) => m.id === id);
  const draft = (extra: object = {}) => ({ loai: 'BIEN_PHAP_THI_CONG', tieuDe: 'Biện pháp thi công thân trụ T2 (giả lập)', nguoiNhan: 'Tư vấn giám sát giả lập', ...extra });
  const issue = (extra: object = {}) => ({ loai: 'CHAT_LUONG', mucDo: 'TRUNG_BINH', tieuDe: 'Rỗ bề mặt bê tông thân trụ T2 (giả lập)', viTri: 'Trụ T2, mặt thượng lưu', nguoiChiuTrachNhiem: 'Tổ bê tông giả lập', hanSua: fromToday(5), ...extra });
  const photo = (user: TestUser, doiTuong: string, doiTuongId: string, name = 'anh-gia-lap.jpg') => api(t.app, user).upload('/tep', Buffer.from(`ảnh giả lập ${name} ${Math.random()}`), name, { doiTuong, doiTuongId });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án đề trình giả lập');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (đề trình)');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    engineer2 = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'T2', name: 'Trụ T2 (giả lập)', kind: 'TRU' } })).id;
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'hien-truong.cau-hinh' } });
    await t?.close();
  });

  it('đề trình: lập nháp, sửa, trình có hạn trả lời; chỉ người có quyền lập; người chỉ xem thì xem được, không lập được', async () => {
    await post(keeper, `/du-an/${projectId}/de-trinh`, draft(), 403);
    await post(engineer, `/du-an/${projectId}/de-trinh`, draft({ tieuDe: ' ' }), 400);
    await post(engineer, `/du-an/${projectId}/de-trinh`, draft({ hangMucId: (await t.prisma.wbsNode.create({ data: { projectId: otherProjectId, code: 'X', name: 'Hạng mục dự án khác', kind: 'HANG_MUC' } })).id }), 400);
    const created = await post(engineer, `/du-an/${projectId}/de-trinh`, draft({ hangMucId: wbsId }));
    expect(created).toMatchObject({ so: expect.stringMatching(/^DT-\d{4}$/), trangThai: 'NHAP', soVong: 0, vong: [], hangMucId: wbsId, quaHan: false, hanTraLoi: null });
    await put(engineer2, `/de-trinh/${created.id}`, draft(), 403); // chỉ người lập sửa nháp
    expect(await put(engineer, `/de-trinh/${created.id}`, draft({ loai: 'VAT_LIEU', tieuDe: 'Thép D16 lô 05 (giả lập)' }))).toMatchObject({ loai: 'VAT_LIEU', tieuDe: 'Thép D16 lô 05 (giả lập)', hangMucId: null });
    await post(engineer, `/de-trinh/${created.id}/gui`, { noiDung: 'Trình chứng chỉ lô thép', hanTraLoi: fromToday(-1) }, 400); // hạn không được trước hôm nay
    await post(engineer2, `/de-trinh/${created.id}/gui`, { noiDung: 'Trình hộ', hanTraLoi: fromToday(7) }, 403);
    const sent = await post(engineer, `/de-trinh/${created.id}/gui`, { noiDung: 'Trình chứng chỉ lô thép', hanTraLoi: fromToday(7) });
    expect(sent).toMatchObject({ trangThai: 'CHO_TRA_LOI', soVong: 1, quaHan: false });
    expect(sent.vong).toHaveLength(1);
    expect(sent.vong[0]).toMatchObject({ vong: 1, noiDung: 'Trình chứng chỉ lô thép', ketQua: null, nguoiTrinh: 'Người dùng giả lập' });
    expect(sent.hanTraLoi.slice(0, 10)).toBe(fromToday(7));
    await put(engineer, `/de-trinh/${created.id}`, draft(), 409); // đã trình thì không sửa
    await post(engineer, `/de-trinh/${created.id}/gui`, { noiDung: 'Trình lần nữa', hanTraLoi: fromToday(7) }, 409);
    // Người chỉ xem (thủ kho của dự án) xem được danh sách và chi tiết.
    const list = (await get(keeper, `/du-an/${projectId}/de-trinh?trangThai=CHO_TRA_LOI`)) as { id: string }[];
    expect(list.some((r) => r.id === created.id)).toBe(true);
    expect((await get(keeper, `/de-trinh/${created.id}`)).lichSu.map((h: { thaoTac: string }) => h.thaoTac)).toEqual(['LAP', 'SUA', 'TRINH']);
  });

  it('bài bắt buộc — trình lại giữ lịch sử các vòng: vòng cũ còn nguyên nội dung, kết quả, ý kiến, tệp; đã chấp thuận thì không trình lại', async () => {
    const s = await post(engineer, `/du-an/${projectId}/de-trinh`, draft());
    const r1 = await post(engineer, `/de-trinh/${s.id}/gui`, { noiDung: 'Vòng 1: biện pháp đổ bê tông', hanTraLoi: fromToday(5) });
    expect((await photo(engineer, 'SubmittalRound', r1.vong[0].id, 'bien-phap-v1.pdf')).status).toBe(201);
    // Kỹ thuật không có quyền trả lời; kết quả khác "chấp thuận" phải có ý kiến.
    await post(engineer, `/de-trinh/${s.id}/tra-loi`, { ketQua: 'CHAP_THUAN' }, 403);
    await post(director, `/de-trinh/${s.id}/tra-loi`, { ketQua: 'TRINH_LAI' }, 400);
    await post(engineer, `/de-trinh/${s.id}/trinh-lai`, { noiDung: 'Vòng 2', hanTraLoi: fromToday(5) }, 409); // chưa có trả lời thì chưa trình lại
    const back = await post(director, `/de-trinh/${s.id}/tra-loi`, { ketQua: 'TRINH_LAI', yKien: 'Bổ sung tính toán ván khuôn', nguoiTraLoi: 'Kỹ sư tư vấn giả lập' });
    expect(back).toMatchObject({ trangThai: 'TRINH_LAI', duocTrinhLai: true });
    await post(director, `/de-trinh/${s.id}/tra-loi`, { ketQua: 'CHAP_THUAN' }, 409); // vòng đã có kết quả
    // Người khác có quyền lập trong dự án trình lại được (người lập vắng).
    const r2 = await post(engineer2, `/de-trinh/${s.id}/trinh-lai`, { noiDung: 'Vòng 2: đã bổ sung tính toán ván khuôn', hanTraLoi: fromToday(9) });
    expect(r2).toMatchObject({ trangThai: 'CHO_TRA_LOI', soVong: 2 });
    expect(r2.vong).toHaveLength(2);
    expect(r2.vong[0]).toMatchObject({ id: r1.vong[0].id, vong: 1, noiDung: 'Vòng 1: biện pháp đổ bê tông', ketQua: 'TRINH_LAI', yKien: 'Bổ sung tính toán ván khuôn', nguoiTraLoi: 'Kỹ sư tư vấn giả lập' });
    expect(r2.vong[0].hanTraLoi.slice(0, 10)).toBe(fromToday(5));
    expect(r2.vong[1]).toMatchObject({ vong: 2, noiDung: 'Vòng 2: đã bổ sung tính toán ván khuôn', ketQua: null, yKien: null });
    expect(r2.hanTraLoi.slice(0, 10)).toBe(fromToday(9));
    const files = await get(keeper, `/tep?doiTuong=SubmittalRound&doiTuongId=${r1.vong[0].id}`);
    expect(files.map((f: { fileName: string }) => f.fileName)).toEqual(['bien-phap-v1.pdf']); // tệp của vòng 1 vẫn nằm ở vòng 1
    // Người trình ghi nhận kết quả cho hồ sơ mình trình: phải ghi tên người trả lời của bên nhận.
    const mine = await post(chief, `/du-an/${projectId}/de-trinh`, draft({ loai: 'NHA_THAU_PHU', tieuDe: 'Thầu phụ cốt thép giả lập' }));
    await post(chief, `/de-trinh/${mine.id}/gui`, { noiDung: 'Trình hồ sơ năng lực thầu phụ', hanTraLoi: fromToday(3) });
    await post(chief, `/de-trinh/${mine.id}/tra-loi`, { ketQua: 'CHAP_THUAN' }, 400);
    expect(await post(chief, `/de-trinh/${mine.id}/tra-loi`, { ketQua: 'KHONG_CHAP_THUAN', yKien: 'Thiếu chứng chỉ năng lực', nguoiTraLoi: 'Ban quản lý dự án giả lập' })).toMatchObject({ trangThai: 'KHONG_CHAP_THUAN', duocTrinhLai: true });
    // Vòng 2 được chấp thuận có ý kiến: xong, không trình lại, không hủy được.
    const done = await post(chief, `/de-trinh/${s.id}/tra-loi`, { ketQua: 'CHAP_THUAN_CO_Y_KIEN', yKien: 'Lưu ý bảo dưỡng 7 ngày' });
    expect(done).toMatchObject({ trangThai: 'CHAP_THUAN_CO_Y_KIEN', duocTrinhLai: false, soVong: 2 });
    expect(done.vong.map((v: { ketQua: string }) => v.ketQua)).toEqual(['TRINH_LAI', 'CHAP_THUAN_CO_Y_KIEN']);
    await post(engineer, `/de-trinh/${s.id}/trinh-lai`, { noiDung: 'Vòng 3', hanTraLoi: fromToday(5) }, 409);
    await post(engineer, `/de-trinh/${s.id}/huy`, { lyDo: 'Thử hủy' }, 409);
    expect(done.lichSu.map((h: { thaoTac: string }) => h.thaoTac)).toEqual(['LAP', 'TRINH', 'TRA_LOI', 'TRINH_LAI', 'TRA_LOI']);
    // Số vòng trong cơ sở dữ liệu đúng là hai dòng riêng, không ghi đè.
    expect(await t.prisma.submittalRound.count({ where: { submittalId: s.id } })).toBe(2);
    // Hủy đề trình bị không chấp thuận: phải có lý do, các vòng vẫn giữ.
    await post(chief, `/de-trinh/${mine.id}/huy`, {}, 400);
    expect((await post(chief, `/de-trinh/${mine.id}/huy`, { lyDo: 'Đổi thầu phụ khác' })).vong).toHaveLength(1);
  });

  it('bài bắt buộc — quá hạn sinh nhắc: đề trình chờ trả lời vào bảng nhắc hạn khi gần hạn và khi quá hạn, mỗi việc một mục; có trả lời thì hết nhắc', async () => {
    const s = await post(engineer, `/du-an/${projectId}/de-trinh`, draft({ tieuDe: 'Bản vẽ thi công mố M1 (giả lập)', loai: 'BAN_VE_THI_CONG' }));
    expect(await reminders(engineer, fromToday(30), s.id)).toEqual([]); // còn nháp: chưa có hạn
    await post(engineer, `/de-trinh/${s.id}/gui`, { noiDung: 'Trình bản vẽ', hanTraLoi: fromToday(10) });
    expect(await reminders(engineer, fromToday(7), s.id)).toEqual([]); // còn 3 ngày, mốc nhắc trước mặc định 2 ngày
    const near = await reminders(engineer, fromToday(8), s.id);
    expect(near).toHaveLength(1);
    expect(near[0]).toMatchObject({ loai: 'DE_TRINH', muc: { kind: 'MOC', moc: 2, daysLeft: 2 } });
    const late = await reminders(chief, fromToday(13), s.id);
    expect(late).toHaveLength(1); // không nhắc trùng
    expect(late[0]).toMatchObject({ loai: 'DE_TRINH', muc: { kind: 'QUA_HAN', daysLeft: -3 } });
    expect(late[0].moTa).toMatch(/Đề trình DT-\d{4} \(vòng 1\) chờ Tư vấn giám sát giả lập trả lời: Bản vẽ thi công mố M1/);
    expect(late[0].hetHan.slice(0, 10)).toBe(fromToday(10));
    // Danh sách và chi tiết cũng báo quá hạn theo ngày xét.
    expect(await get(engineer, `/de-trinh/${s.id}?ngay=${fromToday(13)}`)).toMatchObject({ quaHan: true, soNgayQuaHan: 3 });
    expect(((await get(engineer, `/du-an/${projectId}/de-trinh?ngay=${fromToday(13)}`)) as { id: string; quaHan: boolean }[]).find((r) => r.id === s.id)).toMatchObject({ quaHan: true, soNgayQuaHan: 3 });
    expect(await get(engineer, `/de-trinh/${s.id}?ngay=${fromToday(10)}`)).toMatchObject({ quaHan: false, soNgayQuaHan: 0 });
    // Yêu cầu trình lại: hết nhắc cho tới khi trình lại với hạn mới.
    await post(director, `/de-trinh/${s.id}/tra-loi`, { ketQua: 'TRINH_LAI', yKien: 'Sửa cao độ đáy mố' });
    expect(await reminders(engineer, fromToday(13), s.id)).toEqual([]);
    await post(engineer, `/de-trinh/${s.id}/trinh-lai`, { noiDung: 'Đã sửa cao độ', hanTraLoi: fromToday(20) });
    expect(await reminders(engineer, fromToday(13), s.id)).toEqual([]);
    expect((await reminders(engineer, fromToday(21), s.id))[0]).toMatchObject({ muc: { kind: 'QUA_HAN', daysLeft: -1 } });
    expect((await reminders(engineer, fromToday(21), s.id))[0].moTa).toMatch(/\(vòng 2\)/);
    await post(director, `/de-trinh/${s.id}/tra-loi`, { ketQua: 'CHAP_THUAN' });
    expect(await reminders(engineer, fromToday(21), s.id)).toEqual([]);
  });

  it('hỏi đáp kỹ thuật: hỏi gắn bản vẽ, vị trí; trả lời kèm ảnh hưởng chi phí, tiến độ; hỏi lại giữ từng lượt; người hỏi đóng; quá hạn sinh nhắc', async () => {
    const body = { tieuDe: 'Chiều dài neo thép chờ thân trụ (giả lập)', cauHoi: 'Bản vẽ không ghi chiều dài neo thép chờ D25, đề nghị làm rõ.', banVe: 'KC-T2-03 (giả lập)', viTri: 'Trụ T2, cao độ +5.200', hangMucId: wbsId, nguoiTraLoi: 'Tư vấn thiết kế giả lập', hanTraLoi: fromToday(4) };
    await post(keeper, `/du-an/${projectId}/hoi-dap`, body, 403);
    await post(engineer, `/du-an/${projectId}/hoi-dap`, { ...body, hanTraLoi: fromToday(-2) }, 400);
    const q = await post(engineer, `/du-an/${projectId}/hoi-dap`, body);
    expect(q).toMatchObject({ so: expect.stringMatching(/^HOI-\d{4}$/), trangThai: 'CHO_TRA_LOI', banVe: 'KC-T2-03 (giả lập)', viTri: 'Trụ T2, cao độ +5.200', anhHuongChiPhi: null, anhHuongTienDo: null });
    expect(q.luot).toHaveLength(1);
    expect(q.luot[0]).toMatchObject({ loai: 'HOI', noiDung: body.cauHoi });
    // Quá hạn sinh nhắc.
    expect(await reminders(chief, fromToday(1), q.id)).toEqual([]);
    expect((await reminders(chief, fromToday(6), q.id))[0]).toMatchObject({ loai: 'HOI_DAP', muc: { kind: 'QUA_HAN', daysLeft: -2 } });
    // Kỹ thuật không trả lời được; chỉ huy trưởng ghi nhận trả lời kèm ảnh hưởng.
    await post(engineer, `/hoi-dap/${q.id}/tra-loi`, { noiDung: 'Tự trả lời' }, 403);
    await post(engineer, `/hoi-dap/${q.id}/dong`, {}, 409); // chưa có trả lời thì chưa đóng
    const a = await post(chief, `/hoi-dap/${q.id}/tra-loi`, { noiDung: 'Neo 40d theo ghi chú chung.', nguoiTraLoi: 'Kỹ sư thiết kế giả lập', anhHuongChiPhi: false, anhHuongTienDo: true, ghiChuAnhHuong: 'Chờ 2 ngày gia công lại' });
    expect(a).toMatchObject({ trangThai: 'DA_TRA_LOI', anhHuongChiPhi: false, anhHuongTienDo: true, ghiChuAnhHuong: 'Chờ 2 ngày gia công lại', quaHan: false });
    expect(await reminders(chief, fromToday(6), q.id)).toEqual([]);
    // Hỏi lại: thêm lượt, hạn mới; trả lời lần hai không gửi ảnh hưởng thì giữ đánh giá cũ.
    const again = await post(engineer, `/hoi-dap/${q.id}/hoi-lai`, { noiDung: 'Neo 40d tính từ mặt bệ hay mạch ngừng?', hanTraLoi: fromToday(8) });
    expect(again).toMatchObject({ trangThai: 'CHO_TRA_LOI' });
    expect(again.hanTraLoi.slice(0, 10)).toBe(fromToday(8));
    const a2 = await post(director, `/hoi-dap/${q.id}/tra-loi`, { noiDung: 'Tính từ mạch ngừng.' });
    expect(a2.luot.map((l: { loai: string }) => l.loai)).toEqual(['HOI', 'TRA_LOI', 'HOI', 'TRA_LOI']);
    expect(a2.luot[1]).toMatchObject({ noiDung: 'Neo 40d theo ghi chú chung.', nguoiTraLoi: 'Kỹ sư thiết kế giả lập' });
    expect(a2).toMatchObject({ anhHuongChiPhi: false, anhHuongTienDo: true });
    // Chỉ người hỏi đóng; khi đóng cập nhật được đánh giá ảnh hưởng.
    await post(engineer2, `/hoi-dap/${q.id}/dong`, {}, 403);
    const closed = await post(engineer, `/hoi-dap/${q.id}/dong`, { anhHuongChiPhi: true, ghiChuAnhHuong: 'Phát sinh thép chờ' });
    expect(closed).toMatchObject({ trangThai: 'DONG', anhHuongChiPhi: true, anhHuongTienDo: true, ghiChuAnhHuong: 'Phát sinh thép chờ', nguoiDong: 'Người dùng giả lập' });
    await post(chief, `/hoi-dap/${q.id}/tra-loi`, { noiDung: 'Trả lời thêm' }, 409);
    // Người hỏi tự ghi nhận câu trả lời cho phiếu của mình: phải ghi tên người trả lời. Hủy phiếu chưa có trả lời.
    const own = await post(chief, `/du-an/${projectId}/hoi-dap`, { ...body, tieuDe: 'Mác bê tông bệ trụ (giả lập)' });
    await post(chief, `/hoi-dap/${own.id}/tra-loi`, { noiDung: 'M300' }, 400);
    await post(engineer, `/hoi-dap/${own.id}/huy`, { lyDo: 'Không phải phiếu của tôi' }, 403);
    expect(await post(chief, `/hoi-dap/${own.id}/huy`, { lyDo: 'Đã có trong bản vẽ sửa đổi' })).toMatchObject({ trangThai: 'HUY', lyDoHuy: 'Đã có trong bản vẽ sửa đổi' });
    const rows = (await get(keeper, `/du-an/${projectId}/hoi-dap?trangThai=DONG`)) as { id: string }[];
    expect(rows.map((r) => r.id)).toEqual([q.id]);
  });

  it('bài bắt buộc — người mở không tự đóng tồn tại chất lượng (IAM-02); báo đã sửa phải có ảnh sau sửa; trả lại thì phải sửa và chụp lại', async () => {
    await post(keeper, `/du-an/${projectId}/ton-tai`, issue(), 403);
    const opened = await post(chief, `/du-an/${projectId}/ton-tai`, issue({ hangMucId: wbsId, moTa: 'Rỗ tổ ong diện tích khoảng 0,5 m2' }));
    expect(opened).toMatchObject({ so: expect.stringMatching(/^TT-\d{4}$/), trangThai: 'MO', loai: 'CHAT_LUONG', mucDo: 'TRUNG_BINH', soAnh: 0, soAnhSauSua: 0, soLanTraLai: 0, nguoiMoKhongTuDong: true });
    expect((await photo(chief, 'SiteIssue', opened.id)).status).toBe(201);
    expect((await photo(keeper, 'SiteIssue', opened.id)).status).toBe(403); // người chỉ xem không đính kèm được
    // Sửa nội dung khi còn mở: chỉ người mở.
    await put(engineer, `/ton-tai/${opened.id}`, issue({ mucDo: 'NGHIEM_TRONG' }), 403);
    expect(await put(chief, `/ton-tai/${opened.id}`, issue({ mucDo: 'NGHIEM_TRONG', hangMucId: wbsId }))).toMatchObject({ mucDo: 'NGHIEM_TRONG', soAnh: 1 });
    // Chưa báo sửa thì chưa đóng được; báo đã sửa phải có ảnh sau sửa.
    await post(director, `/ton-tai/${opened.id}/dong`, {}, 409);
    await post(keeper, `/ton-tai/${opened.id}/da-sua`, {}, 403);
    await post(engineer, `/ton-tai/${opened.id}/da-sua`, { ghiChu: 'Đã đục, trám vữa không co ngót' }, 400);
    expect((await photo(engineer, 'SiteIssueFix', opened.id, 'sau-sua-1.jpg')).status).toBe(201);
    expect(await post(engineer, `/ton-tai/${opened.id}/da-sua`, { ghiChu: 'Đã đục, trám vữa không co ngót' })).toMatchObject({ trangThai: 'DA_SUA', ghiChuSua: 'Đã đục, trám vữa không co ngót', soAnhSauSua: 1, quaHan: false });
    // Người mở (chỉ huy trưởng) có quyền đóng nhưng KHÔNG tự đóng tồn tại chất lượng do mình mở.
    const refused = await post(chief, `/ton-tai/${opened.id}/dong`, { ghiChu: 'Tự đóng' }, 403);
    expect(refused.message).toMatch(/Người mở không được tự đóng/);
    await post(engineer, `/ton-tai/${opened.id}/dong`, {}, 403); // kỹ thuật không có quyền đóng
    // Giám đốc dự án kiểm tra: trả lại vì chưa đạt → về mở, đếm số lần; sửa lại phải có ảnh MỚI.
    await post(director, `/ton-tai/${opened.id}/tra-lai`, {}, 400);
    expect(await post(director, `/ton-tai/${opened.id}/tra-lai`, { lyDo: 'Bề mặt còn lệch màu, mài lại' })).toMatchObject({ trangThai: 'MO', soLanTraLai: 1, lyDoTraLai: 'Bề mặt còn lệch màu, mài lại' });
    await post(engineer, `/ton-tai/${opened.id}/da-sua`, { ghiChu: 'Đã mài' }, 400); // ảnh cũ không tính cho lần sửa mới
    expect((await photo(engineer, 'SiteIssueFix', opened.id, 'sau-sua-2.jpg')).status).toBe(201);
    await post(engineer, `/ton-tai/${opened.id}/da-sua`, { ghiChu: 'Đã mài' });
    const closed = await post(director, `/ton-tai/${opened.id}/dong`, { ghiChu: 'Đạt' });
    expect(closed).toMatchObject({ trangThai: 'DONG', ghiChuDong: 'Đạt', nguoiDong: 'Người dùng giả lập', soAnhSauSua: 2, soLanTraLai: 1 });
    expect(closed.lichSu.map((h: { thaoTac: string }) => h.thaoTac).filter((a: string) => a !== 'DINH_KEM_TEP')).toEqual(['MO', 'SUA', 'DA_SUA', 'TRA_LAI', 'DA_SUA', 'DONG']);
    await post(director, `/ton-tai/${opened.id}/dong`, {}, 409);
    // Tồn tại an toàn không nằm trong cấu hình cấm tự đóng: người mở đóng được.
    const safety = await post(chief, `/du-an/${projectId}/ton-tai`, issue({ loai: 'AN_TOAN', tieuDe: 'Lan can sàn công tác thiếu thanh giữa (giả lập)' }));
    expect(safety.nguoiMoKhongTuDong).toBe(false);
    await photo(engineer, 'SiteIssueFix', safety.id);
    await post(engineer, `/ton-tai/${safety.id}/da-sua`, {});
    expect(await post(chief, `/ton-tai/${safety.id}/dong`, {})).toMatchObject({ trangThai: 'DONG' });
  });

  it('tồn tại chưa sửa quá hạn sinh nhắc; đã báo sửa thì hết nhắc, bị trả lại thì nhắc lại theo hạn cũ; hủy phải có lý do', async () => {
    const opened = await post(engineer, `/du-an/${projectId}/ton-tai`, issue({ loai: 'MOI_TRUONG', mucDo: 'NHE', tieuDe: 'Bùn đất rơi vãi cổng công trường (giả lập)', hanSua: fromToday(3) }));
    expect(await reminders(keeper, fromToday(0), opened.id)).toEqual([]);
    const late = await reminders(keeper, fromToday(5), opened.id);
    expect(late).toHaveLength(1);
    expect(late[0]).toMatchObject({ loai: 'TON_TAI', muc: { kind: 'QUA_HAN', daysLeft: -2 } });
    expect(late[0].moTa).toMatch(/Tồn tại TT-\d{4} \(mức nhẹ\) chưa sửa — Tổ bê tông giả lập: Bùn đất rơi vãi/);
    expect(((await get(keeper, `/du-an/${projectId}/ton-tai?trangThai=MO&ngay=${fromToday(5)}`)) as { id: string; quaHan: boolean; soNgayQuaHan: number }[]).find((r) => r.id === opened.id)).toMatchObject({ quaHan: true, soNgayQuaHan: 2 });
    await photo(engineer, 'SiteIssueFix', opened.id);
    await post(engineer, `/ton-tai/${opened.id}/da-sua`, {});
    expect(await reminders(keeper, fromToday(5), opened.id)).toEqual([]);
    await post(chief, `/ton-tai/${opened.id}/tra-lai`, { lyDo: 'Chưa rửa đường' });
    expect(await reminders(keeper, fromToday(5), opened.id)).toHaveLength(1);
    await post(chief, `/ton-tai/${opened.id}/huy`, { lyDo: 'Không phải của tôi' }, 403);
    await post(engineer, `/ton-tai/${opened.id}/huy`, {}, 400);
    expect(await post(engineer, `/ton-tai/${opened.id}/huy`, { lyDo: 'Mở trùng với TT khác' })).toMatchObject({ trangThai: 'HUY', lyDoHuy: 'Mở trùng với TT khác' });
    expect(await reminders(keeper, fromToday(5), opened.id)).toEqual([]);
  });

  it('bài bắt buộc — người của dự án khác không thấy, không trả lời, không nhận nhắc của dự án này (lớp lọc phạm vi)', async () => {
    const s = await post(engineer, `/du-an/${projectId}/de-trinh`, draft({ tieuDe: 'Hồ sơ chỉ dự án này thấy (giả lập)' }));
    await post(engineer, `/de-trinh/${s.id}/gui`, { noiDung: 'Trình', hanTraLoi: fromToday(2) });
    const q = await post(engineer, `/du-an/${projectId}/hoi-dap`, { tieuDe: 'Câu hỏi chỉ dự án này thấy', cauHoi: 'Nội dung', nguoiTraLoi: 'Tư vấn giả lập', hanTraLoi: fromToday(2) });
    const i = await post(engineer, `/du-an/${projectId}/ton-tai`, issue({ hanSua: fromToday(2) }));
    for (const url of [`/du-an/${projectId}/de-trinh`, `/du-an/${projectId}/hoi-dap`, `/du-an/${projectId}/ton-tai`, `/de-trinh/${s.id}`, `/hoi-dap/${q.id}`, `/ton-tai/${i.id}`]) await get(outsider, url, 404);
    await post(outsider, `/de-trinh/${s.id}/tra-loi`, { ketQua: 'CHAP_THUAN' }, 404);
    await post(outsider, `/hoi-dap/${q.id}/tra-loi`, { noiDung: 'Trả lời từ dự án khác' }, 404);
    await post(outsider, `/ton-tai/${i.id}/dong`, {}, 404);
    await post(outsider, `/du-an/${projectId}/ton-tai`, issue(), 404);
    expect((await photo(outsider, 'SiteIssue', i.id)).status).toBe(404);
    expect((await photo(outsider, 'SubmittalRound', (await get(engineer, `/de-trinh/${s.id}`)).vong[0].id)).status).toBe(404);
    const theirs = (await get(outsider, `/nhac-han?ngay=${fromToday(9)}`)).muc as { id: string; duAnId: string }[];
    expect(theirs.filter((m) => [s.id, q.id, i.id].includes(m.id) || m.duAnId === projectId)).toEqual([]);
    // Người trong dự án thì nhận đủ ba mục, mỗi việc một mục.
    const mine = ((await get(chief, `/nhac-han?ngay=${fromToday(9)}`)).muc as { id: string; loai: string }[]).filter((m) => [s.id, q.id, i.id].includes(m.id));
    expect(mine.map((m) => m.loai).sort()).toEqual(['DE_TRINH', 'HOI_DAP', 'TON_TAI']);
    // Người của dự án khác vẫn làm việc bình thường ở dự án của mình, số chứng từ đánh riêng theo dự án.
    expect(await post(outsider, `/du-an/${otherProjectId}/ton-tai`, issue())).toMatchObject({ so: 'TT-0001', projectId: otherProjectId });
  });

  it('cấu hình là dữ liệu, không viết cứng: chỉ quản trị sửa; đổi số ngày nhắc trước, loại cấm tự đóng, bỏ buộc ảnh sau sửa đều có hiệu lực ngay', async () => {
    expect(await get(engineer, '/cau-hinh/hien-truong')).toEqual({ nhacTruocNgay: 2, loaiKhongTuDong: ['CHAT_LUONG'], batBuocAnhSauSua: true });
    const next = { nhacTruocNgay: 5, loaiKhongTuDong: ['AN_TOAN'], batBuocAnhSauSua: false };
    await put(chief, '/cau-hinh/hien-truong', next, 403);
    await put(admin, '/cau-hinh/hien-truong', { ...next, loaiKhongTuDong: ['SAI_LOAI'] }, 400);
    expect(await put(admin, '/cau-hinh/hien-truong', next)).toEqual(next);
    try {
      // Nhắc trước 5 ngày.
      const opened = await post(chief, `/du-an/${projectId}/ton-tai`, issue({ hanSua: fromToday(12) }));
      expect((await reminders(chief, fromToday(7), opened.id))[0]).toMatchObject({ muc: { kind: 'MOC', moc: 5, daysLeft: 5 } });
      expect(await reminders(chief, fromToday(6), opened.id)).toEqual([]);
      // Không buộc ảnh sau sửa; tồn tại chất lượng nay người mở tự đóng được, tồn tại an toàn thì không.
      await post(engineer, `/ton-tai/${opened.id}/da-sua`, {});
      expect(await post(chief, `/ton-tai/${opened.id}/dong`, {})).toMatchObject({ trangThai: 'DONG' });
      const safety = await post(chief, `/du-an/${projectId}/ton-tai`, issue({ loai: 'AN_TOAN' }));
      await post(engineer, `/ton-tai/${safety.id}/da-sua`, {});
      await post(chief, `/ton-tai/${safety.id}/dong`, {}, 403);
      await post(director, `/ton-tai/${safety.id}/dong`, {});
    } finally {
      await put(admin, '/cau-hinh/hien-truong', { nhacTruocNgay: 2, loaiKhongTuDong: ['CHAT_LUONG'], batBuocAnhSauSua: true });
    }
  });
});
