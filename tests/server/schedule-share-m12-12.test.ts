// M12-12 (docs/58 mục A.3, A.4.4; kiểm thử A.7 số 6): chia sẻ tiến độ chỉ đọc cho chủ đầu tư, tư vấn giám sát.
// Cờ `ownerSchedule` / `supervisorSchedule` (mặc định tắt); chỉ bản đang dùng của hợp đồng nhận thầu; không tiền, không dòng BOQ,
// không lịch sử chỉnh; dự án khác không mở; thầu phụ không xem được. Dữ liệu giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXTERNAL_FEATURES, EXTERNAL_FEATURES_OFF, featureFlagsOf } from '../../app/server/src/access/external-access.js';
import type { ExternalFeatureFlags } from '../../app/server/src/access/user-context.js';
import { issueToken } from '../../app/server/src/auth/token.js';
import type { Role } from '../../app/server/src/generated/prisma/enums.js';
import { SHARED_TASK_FIELDS } from '../../app/server/src/schedule/schedule-share.controller.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner } from './helpers/fixtures.js';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const on = (...names: (keyof ExternalFeatureFlags)[]): ExternalFeatureFlags => ({ ...EXTERNAL_FEATURES_OFF, ...Object.fromEntries(names.map((n) => [n, true])) });

describe('M12-12: cờ chia sẻ tiến độ (hàm thuần)', () => {
  it('M12-12 bài A.7 số 6: hai cờ mới mặc định tắt, đúng vai trò và cột; danh sách trường chia sẻ không có tiền, khối lượng, BOQ, cảnh báo', () => {
    expect(EXTERNAL_FEATURES_OFF).toMatchObject({ chuDauTuXemTienDo: false, tuVanGiamSatXemTienDo: false });
    expect(EXTERNAL_FEATURES.find((f) => f.ma === 'chuDauTuXemTienDo')).toMatchObject({ vaiTro: 'CHU_DAU_TU', cot: 'ownerSchedule' });
    expect(EXTERNAL_FEATURES.find((f) => f.ma === 'tuVanGiamSatXemTienDo')).toMatchObject({ vaiTro: 'TU_VAN_GIAM_SAT', cot: 'supervisorSchedule' });
    expect(featureFlagsOf({ ownerSchedule: true })).toMatchObject({ chuDauTuXemTienDo: true, tuVanGiamSatXemTienDo: false });
    for (const field of SHARED_TASK_FIELDS) expect(field).not.toMatch(/thanhTien|khoiLuong|canhBao|taskKey|mocHopDong|hangMuc/);
  });
});

describe.skipIf(!hasDatabase)('M12-12: chia sẻ tiến độ chỉ đọc (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let admin: TestUser;
  let chief: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let officer: TestUser;
  let owner: TestUser;
  let tvgs: TestUser;
  let tvgsOther: TestUser;
  let sub: TestUser;
  let activeId: string;
  let draftId: string;
  let subScheduleId: string;
  const ids = { S: '', A: '', M: '' };

  const send = async (method: 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = await api(t.app, user)[method](url).send(body ?? {});
    expect(res.status, `${method} ${url} ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const shared = async (user: TestUser, status = 200, project = projectId) => {
    const res = await api(t.app, user).get(`/du-an/${project}/tien-do/chia-se?ngay=2026-11-07`);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const setFlags = (...names: (keyof ExternalFeatureFlags)[]) => send('put', admin, `/du-an/${projectId}/tai-khoan-ngoai/pham-vi`, on(...names), 200);
  const external = async (role: Role, project: string, partnerId: string | null = null): Promise<TestUser> => {
    const user = await t.prisma.user.create({
      data: { username: uniq('ngoai'), fullName: `Tài khoản ngoài giả lập ${role}`, passwordHash: 'khong-dang-nhap-bang-mat-khau', external: true, partnerId, roles: { create: [{ role, projectId: project }] } },
    });
    return { id: user.id, token: issueToken(user.id) };
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập M12-12');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập M12-12');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập M12-12', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M12-12', ['THANH_VIEN_LIEN_DANH'], true);
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập M12-12', ['THAU_PHU']);
    owner = await external('CHU_DAU_TU', projectId);
    tvgs = await external('TU_VAN_GIAM_SAT', projectId);
    tvgsOther = await external('TU_VAN_GIAM_SAT', otherProjectId);
    sub = await external('THAU_PHU', projectId, subPartner.id);

    const main = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HD-M1212'), ngayKy: '2026-10-20', ngayHieuLuc: '2026-11-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '4000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const boq = async (c: typeof main, body: object) => ((await api(t.app, officer).post(`/phien-ban/${c.versions[0].id}/boq`).send({ phanId: c.parts[0].id, ...body }).expect(201)).body as { lineKey: string }).lineKey;
    const lineA = await boq(main, { maHieu: 'BT-M1-1212', noiDung: 'Bê tông mố M1 (giả lập 1212)', donVi: 'm3', khoiLuong: '400', donGia: '2500000' });
    await activateVersion(t.prisma, main.versions[0].id, '2026-11-01');

    activeId = (await send('post', chief, `/du-an/${projectId}/tien-do`, { ten: 'Tiến độ đang dùng M12-12', hopDongId: main.id }, 201)).id;
    ids.S = (await send('post', chief, `/tien-do/${activeId}/cong-viec`, { ten: 'Kết cấu phần dưới', batDau: '2026-11-02', ketThuc: '2026-11-28' }, 201)).id;
    ids.A = (await send('post', chief, `/tien-do/${activeId}/cong-viec`, { ten: 'Bê tông mố M1', chaId: ids.S, batDau: '2026-11-02', ketThuc: '2026-11-14' }, 201)).id;
    ids.M = (await send('post', chief, `/tien-do/${activeId}/cong-viec`, { ten: 'Xong mố M1', loai: 'MOC', batDau: '2026-11-14' }, 201)).id;
    await send('put', chief, `/cong-viec-tien-do/${ids.A}/khoi-luong`, { dong: [{ dongBoqKey: lineA }] }, 200);
    await t.prisma.siteDiary.create({
      data: { projectId, contractId: main.id, date: day('2026-11-03'), shift: 'CA_NGAY', authorId: engineer.id, status: 'DA_XAC_NHAN', syncKey: uniq('nk-m1212'), workLines: { create: [{ projectId, boqLineKey: lineA, quantity: '220', description: 'Thi công (giả lập)' }] } },
    });
    const b0 = await send('post', chief, `/tien-do/${activeId}/baseline`, {}, 201);
    await send('post', director, `/baseline-tien-do/${b0.id}/duyet`, {}, 201);
    await send('post', director, `/tien-do/${activeId}/dat-dang-dung`, {}, 201);
    // Chỉnh ngày có lý do nội bộ: lịch sử chỉnh không được lộ ra ngoài.
    await send('put', chief, `/cong-viec-tien-do/${ids.A}`, { ten: 'Bê tông mố M1', chaId: ids.S, batDau: '2026-11-02', ketThuc: '2026-11-16', lyDo: 'Lý do nội bộ bí mật (giả lập)' }, 200);

    // Bản nháp của cùng hợp đồng: không chia sẻ.
    draftId = (await send('post', chief, `/du-an/${projectId}/tien-do`, { ten: 'Tiến độ nháp M12-12', hopDongId: main.id }, 201)).id;
    await send('post', chief, `/tien-do/${draftId}/cong-viec`, { ten: 'Việc nháp', batDau: '2026-11-02', ketThuc: '2026-11-05' }, 201);

    // Hợp đồng giao thầu có bản đang dùng: không chia sẻ.
    const subContract = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'GIAO_THAU', so: uniq('HDTP-M1212'), ngayKy: '2026-10-25', benGiaoId: self.id, benNhanId: subPartner.id, giaTri: '100000000', hopDongChaId: main.id,
      phan: [{ ma: 'P1', ten: 'Bê tông mố', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    await activateVersion(t.prisma, subContract.versions[0].id, '2026-11-01');
    subScheduleId = (await send('post', chief, `/du-an/${projectId}/tien-do`, { ten: 'Tiến độ thầu phụ M12-12', hopDongId: subContract.id }, 201)).id;
    await send('post', chief, `/tien-do/${subScheduleId}/cong-viec`, { ten: 'Việc thầu phụ', batDau: '2026-11-02', ketThuc: '2026-11-10' }, 201);
    await send('post', director, `/tien-do/${subScheduleId}/dat-dang-dung`, {}, 201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M12-12 bài A.7 số 6: cờ tắt → chủ đầu tư, tư vấn giám sát nhận 403; các đường dẫn tiến độ khác luôn đóng với tài khoản ngoài', async () => {
    await setFlags();
    await shared(owner, 403);
    await shared(tvgs, 403);
    // Cờ của vai trò này tắt, cờ của vai trò kia bật: vẫn đóng.
    await setFlags('tuVanGiamSatXemTienDo');
    await shared(owner, 403);
    await setFlags('chuDauTuXemTienDo');
    await shared(tvgs, 403);
    await setFlags('chuDauTuXemTienDo', 'tuVanGiamSatXemTienDo');
    for (const url of [`/du-an/${projectId}/tien-do`, `/tien-do/${activeId}`, `/tien-do/${activeId}/tinh-hinh`, `/tien-do/${activeId}/lich-su-chinh`, `/tien-do/${activeId}/xuat-excel`]) {
      expect((await api(t.app, owner).get(url)).status, url).toBe(403);
    }
  });

  it('M12-12 bài A.7 số 6: cờ bật → chỉ bản đang dùng của hợp đồng nhận thầu; % thực tế, % kế hoạch, baseline, mốc; không tiền, không dòng BOQ, không lịch sử chỉnh', async () => {
    await setFlags('chuDauTuXemTienDo', 'tuVanGiamSatXemTienDo');
    for (const user of [owner, tvgs]) {
      const body = await shared(user);
      expect(body.chiDoc).toBe(true);
      expect(body.banTienDo.map((b: { id: string }) => b.id)).toEqual([activeId]);
      const [s] = body.banTienDo;
      expect(s.baseline).toMatchObject({ so: 0 });
      expect(s.kieuSo).toBe('BASELINE_THUC_TE');
      const a = s.congViec.find((c: { id: string }) => c.id === ids.A);
      // 220/400 = 55%; kế hoạch theo baseline 02/11–14/11 đến 07/11 (lịch mặc định nghỉ Chủ nhật).
      expect(a).toMatchObject({ ten: 'Bê tông mố M1', tyLeThucTePhanVan: 5500, baselineKetThuc: '2026-11-14T00:00:00.000Z', ketThuc: '2026-11-16T00:00:00.000Z', lechKetThucNgay: 2 });
      expect(a.tyLeKeHoachPhanVan).toBeGreaterThan(0);
      expect(Object.keys(a).sort()).toEqual([...SHARED_TASK_FIELDS].sort());
      expect(s.moc).toEqual([expect.objectContaining({ id: ids.M, ten: 'Xong mố M1', daDat: false })]);
      const text = JSON.stringify(body);
      for (const forbidden of ['thanhTien', 'khoiLuong', 'dongBoqKey', 'BT-M1-1212', 'lyDo', 'Lý do nội bộ', 'canhBao', 'nguoiChup', 'nguoiDuyet', 'mocHopDong', 'xemDuocTien', '2500000', draftId, subScheduleId]) {
        expect(text, forbidden).not.toContain(forbidden);
      }
    }
    // Người trong công ty xem trước đúng phần bên ngoài thấy.
    expect((await shared(chief)).banTienDo.map((b: { id: string }) => b.id)).toEqual([activeId]);
  });

  it('M12-12 bài A.7 số 6: dự án khác không mở; thầu phụ không xem được kể cả khi cờ bật', async () => {
    await setFlags('chuDauTuXemTienDo', 'tuVanGiamSatXemTienDo');
    await shared(tvgsOther, 403);
    await shared(owner, 403, otherProjectId);
    await shared(sub, 403);
    expect((await api(t.app, sub).get(`/tien-do/${subScheduleId}/tinh-hinh`)).status).toBe(403);
    await setFlags();
  });
});
