// SX-1 (docs/73): kiểm thử ghim lỗi an toàn, vệ sinh, chất lượng trên ảnh 360 và phiếu khắc phục (giao người, hạn, ảnh sau khắc phục).
// Dữ liệu đều là dữ liệu giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bpToSphericalDeg, defaultPinLocation, matchAssigneeByText, pinKindToIssueKind, sphericalDegToBp, summarize360Pins } from '../../app/server/src/photos/photo360-pins.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

function png(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

const dayOffset = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

describe('SX-1 ghim lỗi ảnh 360: hàm thuần', () => {
  it('đổi phần vạn sang góc nhìn 360 và ngược lại; kẹp giá trị ngoài biên', () => {
    expect(bpToSphericalDeg(5000, 5000)).toEqual({ gocNgangDo: 0, gocDocDo: 0 });
    expect(bpToSphericalDeg(0, 0)).toEqual({ gocNgangDo: -180, gocDocDo: 90 });
    expect(bpToSphericalDeg(10000, 10000)).toEqual({ gocNgangDo: 180, gocDocDo: -90 });
    expect(bpToSphericalDeg(-10, 12000)).toEqual({ gocNgangDo: -180, gocDocDo: -90 });
    expect(sphericalDegToBp(0, 0)).toEqual({ xPhanVan: 5000, yPhanVan: 5000 });
    expect(sphericalDegToBp(90, -45)).toEqual({ xPhanVan: 7500, yPhanVan: 7500 });
  });

  it('ánh xạ loại lỗi 360 sang loại tồn tại (an toàn, vệ sinh → môi trường, chất lượng) và tính tổng hợp', () => {
    expect(pinKindToIssueKind('AN_TOAN')).toBe('AN_TOAN');
    expect(pinKindToIssueKind('VE_SINH')).toBe('MOI_TRUONG');
    expect(pinKindToIssueKind('CHAT_LUONG')).toBe('CHAT_LUONG');
    expect(defaultPinLocation('Trụ T1', 5000, 5000)).toContain('Trụ T1');
    expect(
      summarize360Pins([
        { trangThai: 'MO', quaHan: true },
        { trangThai: 'MO', quaHan: false },
        { trangThai: 'DA_SUA', quaHan: false },
        { trangThai: 'DONG', quaHan: false },
      ]),
    ).toEqual({ tong: 4, dangMo: 2, daSua: 1, daDong: 1, quaHan: 1 });
  });
});

describe('GY-0047 nhận người xử lý theo chữ đã gõ: hàm thuần', () => {
  const people = [
    { id: 'a', fullName: 'Trần Công Tùng', username: 'antoan.tb.gialap' },
    { id: 'b', fullName: 'Dương Trọng Tùng', username: 'bdh.khuvuc.gialap' },
    { id: 'c', fullName: 'Nguyễn Văn An', username: 'kt1.gialap' },
    { id: 'd', fullName: 'Nguyễn Văn An', username: 'kt2.gialap' },
  ];
  it('trùng đúng tên đăng nhập hoặc họ tên của một người thì nhận; trùng nhiều người, gần giống hoặc tên tổ đội thì không', () => {
    expect(matchAssigneeByText('antoan.tb.gialap', people)?.id).toBe('a');
    expect(matchAssigneeByText('  ANTOAN.TB.GIALAP ', people)?.id).toBe('a');
    expect(matchAssigneeByText('trần  công tùng', people)?.id).toBe('a');
    expect(matchAssigneeByText('Nguyễn Văn An', people)).toBeNull();
    expect(matchAssigneeByText('Tùng', people)).toBeNull();
    expect(matchAssigneeByText('Tổ an toàn giả lập', people)).toBeNull();
    expect(matchAssigneeByText('', people)).toBeNull();
    expect(matchAssigneeByText(undefined, people)).toBeNull();
  });
});

describe.skipIf(!hasDatabase)('SX-1 ghim lỗi trên ảnh 360 và phiếu khắc phục (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let safetyOfficer: TestUser;
  let engineer: TestUser;
  let commander: TestUser;
  let teamLead: TestUser;
  let outsider: TestUser;
  let photoId: string;
  let secondPhotoId: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Công trường ghim lỗi 360 giả lập');
    otherProjectId = await createProject(t.prisma, 'Công trường khác giả lập');
    safetyOfficer = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    commander = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    teamLead = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId: otherProjectId }]);

    const drawingId = (
      await t.prisma.drawing.create({
        data: { projectId, number: uniq('BV360'), title: 'Mặt bằng tầng 1 giả lập', createdById: engineer.id },
      })
    ).id;
    const revisionId = (
      await t.prisma.drawingRevision.create({
        data: { projectId, drawingId, seq: 1, label: 'A', kind: 'THIET_KE', createdById: engineer.id },
      })
    ).id;

    photoId = (
      await api(t.app, engineer)
        .upload(`/ban-ve/phien-ban/${revisionId}/anh-360`, png(2000, 1000), 'moc-1.png', {
          diem: 'Sàn trụ T2',
          xPhanVan: '2500',
          yPhanVan: '4000',
          ngay: '2026-12-08',
        })
        .expect(201)
    ).body.id as string;

    secondPhotoId = (
      await api(t.app, engineer)
        .upload(`/ban-ve/phien-ban/${revisionId}/anh-360`, png(2000, 1000), 'moc-2.png', {
          diem: 'Bãi thép',
          xPhanVan: '6000',
          yPhanVan: '5000',
          ngay: '2026-12-09',
        })
        .expect(201)
    ).body.id as string;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('cán bộ an toàn ghim lỗi an toàn, vệ sinh, chất lượng và tự sinh phiếu khắc phục (giao người, hạn, nhắc hạn)', async () => {
    const assignees = (await api(t.app, safetyOfficer).get(`/du-an/${projectId}/anh-360/nguoi-giao`).expect(200)).body as { id: string; hoTen: string }[];
    expect(assignees.some((u) => u.id === engineer.id)).toBe(true);

    // 1. Lỗi an toàn giao tài khoản kỹ thuật (tự điền tên chịu trách nhiệm)
    const safetyPin = (
      await api(t.app, safetyOfficer)
        .post(`/anh-360/${photoId}/ghim`, {
          xPhanVan: 7500,
          yPhanVan: 4000,
          loai: 'AN_TOAN',
          mucDo: 'NGHIEM_TRONG',
          tieuDe: 'Thiếu lan can an toàn mép sàn trụ T2',
          moTa: 'Đoạn dài 4m chưa lắp lưới và lan can tạm.',
          nguoiXuLyId: engineer.id,
          hanSua: dayOffset(-2), // Quá hạn 2 ngày để kiểm nhắc hạn
          ghiChu: 'Ghim từ ảnh 360 sáng 08/12',
        })
        .expect(201)
    ).body;

    expect(safetyPin).toMatchObject({
      anh360Id: photoId,
      diem: 'Sàn trụ T2',
      xPhanVan: 7500,
      yPhanVan: 4000,
      gocNgangDo: 90,
      gocDocDo: 18,
      loai: 'AN_TOAN',
      nguoiXuLyId: engineer.id,
      phieu: {
        loai: 'AN_TOAN',
        mucDo: 'NGHIEM_TRONG',
        tieuDe: 'Thiếu lan can an toàn mép sàn trụ T2',
        trangThai: 'MO',
        quaHan: true,
        soNgayQuaHan: 2,
      },
    });
    expect(safetyPin.phieu.so).toMatch(/^TT-/);
    expect(safetyPin.phieu.nguoiChiuTrachNhiem).toBeTruthy();

    // 2. Lỗi vệ sinh → ánh xạ sang SiteIssue loại MOI_TRUONG
    const hygienePin = (
      await api(t.app, safetyOfficer)
        .post(`/anh-360/${secondPhotoId}/ghim`, {
          xPhanVan: 2000,
          yPhanVan: 6500,
          loai: 'VE_SINH',
          mucDo: 'NHE',
          tieuDe: 'Xà bần và bao xi măng chưa thu gom',
          nguoiChiuTrachNhiem: 'Tổ vệ sinh số 1 giả lập',
          hanSua: dayOffset(3),
        })
        .expect(201)
    ).body;

    expect(hygienePin.loai).toBe('VE_SINH');
    expect(hygienePin.phieu.loai).toBe('MOI_TRUONG');
    expect(hygienePin.phieu.nguoiChiuTrachNhiem).toBe('Tổ vệ sinh số 1 giả lập');

    // Phiếu xuất hiện trong danh sách Tồn tại hiện trường & Trung tâm nhắc hạn
    const issues = (await api(t.app, safetyOfficer).get(`/du-an/${projectId}/ton-tai`).expect(200)).body as { id: string }[];
    expect(issues.map((i) => i.id)).toEqual(expect.arrayContaining([safetyPin.phieu.id, hygienePin.phieu.id]));

    const reminders = (await api(t.app, safetyOfficer).get(`/nhac-han?duAnId=${projectId}`).expect(200)).body as { muc: { loai: string; id: string }[] };
    expect(reminders.muc.some((m) => m.loai === 'TON_TAI' && m.id === safetyPin.phieu.id)).toBe(true);

    // Bảng ảnh 360 trả kèm số lượng ghim và ghim mở
    const photoBoard = (await api(t.app, safetyOfficer).get(`/du-an/${projectId}/anh-360`).expect(200)).body as { anh: { id: string; soGhim: number; soGhimMo: number }[] };
    const firstShot = photoBoard.anh.find((a) => a.id === photoId);
    expect(firstShot?.soGhim).toBeGreaterThanOrEqual(1);
    expect(firstShot?.soGhimMo).toBeGreaterThanOrEqual(1);

    // Lọc danh sách ghim toàn dự án theo loại
    const onlyHygiene = (await api(t.app, safetyOfficer).get(`/du-an/${projectId}/anh-360/ghim?loai=VE_SINH`).expect(200)).body as { tong: number; ghim: { id: string }[] };
    expect(onlyHygiene.tong).toBe(1);
    expect(onlyHygiene.ghim[0].id).toBe(hygienePin.id);
  });

  it('luồng khắc phục: bắt buộc ảnh sau khắc phục, IAM-02 cấm người mở tự đóng lỗi chất lượng, người khác đóng đạt và khóa sửa ghim', async () => {
    // Kỹ thuật ghim lỗi chất lượng trên ảnh 360
    const qualityPin = (
      await api(t.app, commander)
        .post(`/anh-360/${photoId}/ghim`, {
          xPhanVan: 4000,
          yPhanVan: 5500,
          loai: 'CHAT_LUONG',
          mucDo: 'TRUNG_BINH',
          tieuDe: 'Rỗ tổ ong mặt trụ T2',
          nguoiXuLyId: engineer.id,
          hanSua: dayOffset(4),
        })
        .expect(201)
    ).body;
    const issueId = qualityPin.phieu.id as string;

    // Di chuyển vị trí ghim được khi phiếu còn MO
    const moved = (
      await api(t.app, commander)
        .put(`/anh-360/ghim/${qualityPin.id}`, { xPhanVan: 4200, yPhanVan: 5600, ghiChu: 'Chỉnh lại đúng vết rỗ' })
        .expect(200)
    ).body;
    expect(moved.xPhanVan).toBe(4200);
    expect(moved.ghiChu).toBe('Chỉnh lại đúng vết rỗ');

    // Chưa có ảnh sau khắc phục thì máy chủ từ chối báo đã sửa
    await api(t.app, engineer).post(`/ton-tai/${issueId}/da-sua`, { ghiChu: 'Đã trát vữa không co ngót' }).expect(400);

    // Đính kèm ảnh sau khắc phục (SiteIssueFix)
    await api(t.app, engineer)
      .upload('/tep', png(640, 480), 'sau-khac-phuc.png', { doiTuong: 'SiteIssueFix', doiTuongId: issueId })
      .expect(201);

    // Báo đã khắc phục thành công
    await api(t.app, engineer).post(`/ton-tai/${issueId}/da-sua`, { ghiChu: 'Đã xử lý rỗ bê tông đạt yêu cầu' }).expect(201);

    // Đã báo sửa thì không sửa vị trí ghim được nữa
    await api(t.app, commander).put(`/anh-360/ghim/${qualityPin.id}`, { xPhanVan: 5000 }).expect(409);

    // IAM-02: Chỉ huy trưởng là người mở lỗi chất lượng → không được tự đóng (403)
    await api(t.app, commander).post(`/ton-tai/${issueId}/dong`, { ghiChu: 'Tự đóng' }).expect(403);

    // Cán bộ chất lượng (người khác có TON_TAI_DONG) kiểm tra và đóng đạt
    const qa = await createUser(t.prisma, [{ role: 'CAN_BO_CHAT_LUONG', projectId }]);
    await api(t.app, qa).post(`/ton-tai/${issueId}/dong`, { ghiChu: 'Kiểm tra thực tế đạt' }).expect(201);

    // Trạng thái trên ghim ảnh 360 tự đồng bộ sang DONG kèm số ảnh sau sửa = 1
    const photoPins = (await api(t.app, qa).get(`/anh-360/${photoId}/ghim`).expect(200)).body as { id: string; phieu: { trangThai: string; soAnhSauSua: number } }[];
    const updated = photoPins.find((p) => p.id === qualityPin.id);
    expect(updated?.phieu.trangThai).toBe('DONG');
    expect(updated?.phieu.soAnhSauSua).toBe(1);
  });

  it('IAM-01 & phân quyền: người không có quyền mở tồn tại bị 403; người dự án khác bị 404; không gán tài khoản ngoài làm người xử lý', async () => {
    // Đội trưởng không có quyền TON_TAI_MO
    await api(t.app, teamLead)
      .post(`/anh-360/${photoId}/ghim`, {
        xPhanVan: 5000,
        yPhanVan: 5000,
        loai: 'AN_TOAN',
        tieuDe: 'Thử ghim không quyền',
        nguoiChiuTrachNhiem: 'Tổ 1',
        hanSua: dayOffset(2),
      })
      .expect(403);

    // Người dự án khác không thấy ảnh hay ghim
    await api(t.app, outsider).get(`/anh-360/${photoId}/ghim`).expect(404);
    await api(t.app, outsider).get(`/du-an/${projectId}/anh-360/ghim`).expect(404);
    await api(t.app, outsider).get(`/du-an/${projectId}/anh-360/nguoi-giao`).expect(404);
    await api(t.app, outsider)
      .post(`/anh-360/${photoId}/ghim`, {
        xPhanVan: 5000,
        yPhanVan: 5000,
        loai: 'AN_TOAN',
        tieuDe: 'Thử dự án khác',
        nguoiChiuTrachNhiem: 'Tổ 1',
        hanSua: dayOffset(2),
      })
      .expect(404);

    // Kiểm lỗi đầu vào thiếu người chịu trách nhiệm / thiếu hạn / vượt biên tọa độ
    await api(t.app, safetyOfficer)
      .post(`/anh-360/${photoId}/ghim`, { xPhanVan: 10001, yPhanVan: 5000, loai: 'AN_TOAN', tieuDe: 'Sai tọa độ', nguoiChiuTrachNhiem: 'Tổ 1', hanSua: dayOffset(1) })
      .expect(400);
    await api(t.app, safetyOfficer)
      .post(`/anh-360/${photoId}/ghim`, { xPhanVan: 5000, yPhanVan: 5000, loai: 'AN_TOAN', tieuDe: 'Thiếu người giao', hanSua: dayOffset(1) })
      .expect(400);

    // Không cho gán tài khoản ngoài làm nguoiXuLyId
    const ext = await t.prisma.user.create({
      data: {
        username: uniq('tvgs-ngoai'),
        fullName: 'Tư vấn ngoài giả lập',
        passwordHash: 'khong-dang-nhap-bang-mat-khau',
        external: true,
        roles: { create: [{ role: 'TU_VAN_GIAM_SAT', projectId }] },
      },
    });
    await api(t.app, safetyOfficer)
      .post(`/anh-360/${photoId}/ghim`, {
        xPhanVan: 5000,
        yPhanVan: 5000,
        loai: 'AN_TOAN',
        tieuDe: 'Gán sai tài khoản ngoài',
        nguoiXuLyId: ext.id,
        hanSua: dayOffset(2),
      })
      .expect(400);
  });

  it('GY-0029: người được giao thấy phiếu ở Việc của tôi (nhóm Tôi làm) tới khi báo đã sửa; không giao cho người thiếu quyền báo sửa', async () => {
    const accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    const base = { xPhanVan: 3000, yPhanVan: 5000, loai: 'AN_TOAN', tieuDe: 'Thiếu nắp che lỗ mở sàn (giả lập)', hanSua: dayOffset(3) };

    // Kế toán không có quyền báo đã sửa: không có trong danh sách chọn, gửi thẳng cũng bị từ chối kèm lý do.
    const list = (await api(t.app, commander).get(`/du-an/${projectId}/anh-360/nguoi-giao`).expect(200)).body as { id: string }[];
    expect(list.map((u) => u.id)).toEqual(expect.arrayContaining([engineer.id, commander.id, safetyOfficer.id]));
    expect(list.map((u) => u.id)).not.toContain(accountant.id);
    const refused = await api(t.app, commander).post(`/anh-360/${photoId}/ghim`, { ...base, nguoiXuLyId: accountant.id }).expect(400);
    expect(refused.body.message).toMatch(/không có quyền báo đã khắc phục/);

    const pin = (await api(t.app, commander).post(`/anh-360/${photoId}/ghim`, { ...base, nguoiXuLyId: engineer.id }).expect(201)).body as { phieu: { id: string; so: string } };
    const mine = async (user: TestUser) =>
      ((await api(t.app, user).get('/viec-cua-toi').expect(200)).body as { muc: { doiTuongId: string; nhom: string; tieuDe: string; duongDan: string }[] }).muc.filter((m) => m.doiTuongId === pin.phieu.id);
    expect(await mine(engineer)).toEqual([expect.objectContaining({ nhom: 'TOI_LAM', tieuDe: `${pin.phieu.so}: ${base.tieuDe}`, duongDan: `du-an/${projectId}/hien-truong/ton-tai/${pin.phieu.id}` })]);
    // Người khác cùng dự án và người dự án khác không thấy.
    expect(await mine(teamLead)).toEqual([]);
    expect(await mine(outsider)).toEqual([]);

    // Báo đã sửa xong thì hết việc của người được giao.
    await t.prisma.siteIssue.update({ where: { id: pin.phieu.id }, data: { status: 'DA_SUA' } });
    expect(await mine(engineer)).toEqual([]);
  });

  it('GY-0040b: cán bộ an toàn cấp công ty được giao ghim ảnh 360 thấy việc ở Việc của tôi', async () => {
    const companySafety = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId: null }]);
    const base = { xPhanVan: 3500, yPhanVan: 4500, loai: 'AN_TOAN', tieuDe: 'Lan can tạm thiếu (giả lập GY-0040b)', hanSua: dayOffset(2) };
    const pin = (await api(t.app, commander).post(`/anh-360/${photoId}/ghim`, { ...base, nguoiXuLyId: companySafety.id }).expect(201)).body as { phieu: { id: string; so: string } };
    const body = (await api(t.app, companySafety).get('/viec-cua-toi').expect(200)).body as { muc: { doiTuongId: string; nhom: string }[]; loiNguon: unknown[] };
    expect(body.loiNguon).toEqual([]);
    expect(body.muc.filter((m) => m.doiTuongId === pin.phieu.id)).toEqual([expect.objectContaining({ nhom: 'TOI_LAM' })]);
  });

  it('GY-0047: chỉ gõ tên đăng nhập của cán bộ an toàn cấp công ty vào ô chịu trách nhiệm vẫn giao đúng người; tên tổ đội không giao ai, giao sau ở chi tiết ghim thì có việc', async () => {
    const companySafety = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId: null }]);
    const account = await t.prisma.user.findUniqueOrThrow({ where: { id: companySafety.id }, select: { username: true, fullName: true } });
    const mine = async (issueId: string) =>
      ((await api(t.app, companySafety).get('/viec-cua-toi').expect(200)).body as { muc: { doiTuongId: string; nhom: string }[] }).muc.filter((m) => m.doiTuongId === issueId);

    const typed = (await api(t.app, commander)
      .post(`/anh-360/${photoId}/ghim`, { xPhanVan: 3600, yPhanVan: 4600, loai: 'AN_TOAN', tieuDe: 'Thiếu dây cứu sinh (giả lập GY-0047)', hanSua: dayOffset(2), nguoiChiuTrachNhiem: account.username })
      .expect(201)).body as { id: string; nguoiXuLyId: string | null; phieu: { id: string; nguoiChiuTrachNhiem: string } };
    expect(typed.nguoiXuLyId).toBe(companySafety.id);
    expect(typed.phieu.nguoiChiuTrachNhiem).toBe(account.fullName);
    expect(await mine(typed.phieu.id)).toEqual([expect.objectContaining({ nhom: 'TOI_LAM' })]);

    const crew = (await api(t.app, commander)
      .post(`/anh-360/${photoId}/ghim`, { xPhanVan: 3700, yPhanVan: 4700, loai: 'AN_TOAN', tieuDe: 'Thiếu biển báo (giả lập GY-0047)', hanSua: dayOffset(2), nguoiChiuTrachNhiem: 'Tổ an toàn giả lập' })
      .expect(201)).body as { id: string; nguoiXuLyId: string | null; phieu: { id: string; nguoiChiuTrachNhiem: string } };
    expect(crew.nguoiXuLyId).toBeNull();
    expect(crew.phieu.nguoiChiuTrachNhiem).toBe('Tổ an toàn giả lập');
    expect(await mine(crew.phieu.id)).toEqual([]);

    await api(t.app, commander).put(`/anh-360/ghim/${crew.id}`, { nguoiXuLyId: companySafety.id }).expect(200);
    expect(await mine(crew.phieu.id)).toEqual([expect.objectContaining({ nhom: 'TOI_LAM' })]);
  });
});
