// GL-2 (docs/59 mục 2–3): danh mục ca làm việc là cấu hình (ca 1, 2, 3; tương thích ca ngày/đêm cũ) cho nhật ký và chấm công;
// nguồn vốn chi tiết là danh mục cấu hình gắn nhóm nguồn vốn hiện có (quy tắc pháp lý vẫn đọc nhóm, CHUA-DOI-CHIEU).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_SHIFT_CONFIG, resolveShift, shiftCodeOf, shiftConfigOf, ShiftConfigInput, shiftEndMinutes, shiftLabel, shiftWhere } from '../../app/server/src/labor/shift-config.js';
import { DEFAULT_FUNDING_DETAIL_CONFIG, resolveFunding } from '../../app/server/src/projects/funding-detail.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const cfg = DEFAULT_SHIFT_CONFIG;

describe('GL-2: hàm thuần của danh mục ca', () => {
  it('GL-2: mặc định ba ca; giá trị cũ CA_NGAY → ca 1, CA_DEM → ca 3; ca 2 là ca ngày khác ca 1; hệ số làm đêm để trống', () => {
    expect(cfg.danhSach.map((s) => [s.ma, s.gioBatDau, s.gioKetThuc, s.laCaDem, s.heSoLamDemPhanVan])).toEqual([
      ['CA_1', '06:00', '14:00', false, null],
      ['CA_2', '14:00', '22:00', false, null],
      ['CA_3', '22:00', '06:00', true, null],
    ]);
    expect(resolveShift(cfg, 'CA_NGAY')).toEqual({ shift: 'CA_NGAY', shiftCode: 'CA_1' });
    expect(resolveShift(cfg, 'CA_DEM')).toEqual({ shift: 'CA_DEM', shiftCode: 'CA_3' });
    expect(resolveShift(cfg, 'CA_2')).toEqual({ shift: 'CA_NGAY', shiftCode: 'CA_2' });
    expect(() => resolveShift(cfg, 'CA_9')).toThrow('Ca "CA_9" không có trong danh mục ca làm việc.');
    const stopped = { danhSach: cfg.danhSach.map((s) => (s.ma === 'CA_2' ? { ...s, dangDung: false } : s)) };
    expect(() => resolveShift(stopped, 'CA_2')).toThrow('Ca 2 đã ngừng dùng.');
    // Bản ghi cũ chưa có mã ca: đọc theo cột enum.
    expect(shiftCodeOf(cfg, { shift: 'CA_DEM', shiftCode: null })).toBe('CA_3');
    expect(shiftLabel(cfg, { shift: 'CA_NGAY', shiftCode: 'CA_2' })).toBe('Ca 2');
    expect(shiftWhere(cfg, 'CA_1')).toEqual({ OR: [{ shiftCode: 'CA_1' }, { shiftCode: null, shift: 'CA_NGAY' }] });
    expect(shiftWhere(cfg, 'CA_2')).toEqual({ OR: [{ shiftCode: 'CA_2' }] });
    expect([shiftEndMinutes(cfg, 'CA_1'), shiftEndMinutes(cfg, 'CA_2'), shiftEndMinutes(cfg, 'CA_3')]).toEqual([14 * 60, 22 * 60, 30 * 60]);
  });

  it('GL-2: cấu hình phải có đúng một ca ứng với ca ngày cũ và một ca ứng với ca đêm cũ, mã không trùng; cấu hình hỏng thì dùng mặc định', () => {
    const bad = (danhSach: unknown) => ShiftConfigInput.safeParse({ danhSach }).success;
    expect(bad(cfg.danhSach)).toBe(true);
    expect(bad(cfg.danhSach.map((s) => ({ ...s, tuongThich: s.ma === 'CA_3' ? null : s.tuongThich })))).toBe(false); // thiếu ca đêm cũ
    expect(bad(cfg.danhSach.map((s) => ({ ...s, laCaDem: false })))).toBe(false); // ca đêm cũ phải là ca đêm
    expect(bad([...cfg.danhSach, { ...cfg.danhSach[1] }])).toBe(false); // trùng mã
    expect(bad(cfg.danhSach.map((s) => ({ ...s, gioBatDau: '25:00' })))).toBe(false);
    expect(shiftConfigOf({ danhSach: 'hỏng' })).toEqual(DEFAULT_SHIFT_CONFIG);
    expect(shiftConfigOf(undefined)).toEqual(DEFAULT_SHIFT_CONFIG);
  });
});

describe('GL-2: hàm thuần của nguồn vốn chi tiết', () => {
  const f = DEFAULT_FUNDING_DETAIL_CONFIG;
  it('GL-2: mỗi mục gắn một nhóm nguồn vốn đang có; chọn chi tiết thì nhóm tự lấy; lệch nhóm báo lỗi; đổi nhóm thì bỏ chi tiết không còn thuộc nhóm', () => {
    expect(new Set(f.danhSach.map((x) => x.nhom))).toEqual(new Set(['DAU_TU_CONG', 'PPP', 'TU_NHAN', 'HON_HOP']));
    expect(resolveFunding(f, { nguonVonChiTiet: 'ODA' }, null)).toEqual({ fundingSource: 'DAU_TU_CONG', fundingDetailCode: 'ODA' });
    expect(resolveFunding(f, { nguonVon: 'PPP', nguonVonChiTiet: 'PPP_BOT' }, null)).toEqual({ fundingSource: 'PPP', fundingDetailCode: 'PPP_BOT' });
    expect(() => resolveFunding(f, { nguonVon: 'PPP', nguonVonChiTiet: 'ODA' }, null)).toThrow(/không khớp nhóm nguồn vốn đã chọn/);
    expect(() => resolveFunding(f, { nguonVonChiTiet: 'KHONG_CO' }, null)).toThrow(/không có trong danh mục/);
    expect(resolveFunding(f, { nguonVon: 'TU_NHAN' }, { fundingSource: 'DAU_TU_CONG', fundingDetailCode: 'NSTW' })).toEqual({ fundingSource: 'TU_NHAN', fundingDetailCode: null });
    expect(resolveFunding(f, { nguonVon: 'DAU_TU_CONG' }, { fundingSource: 'DAU_TU_CONG', fundingDetailCode: 'NSTW' })).toEqual({ fundingSource: 'DAU_TU_CONG' });
    expect(resolveFunding(f, {}, { fundingSource: 'PPP', fundingDetailCode: 'PPP_BOT' })).toEqual({});
    expect(resolveFunding(f, { nguonVonChiTiet: null }, { fundingSource: 'PPP', fundingDetailCode: 'PPP_BOT' })).toEqual({ fundingDetailCode: null });
    const stopped = { danhSach: f.danhSach.map((x) => (x.ma === 'ODA' ? { ...x, dangDung: false } : x)) };
    expect(() => resolveFunding(stopped, { nguonVonChiTiet: 'ODA' }, null)).toThrow(/đã ngừng dùng/);
    expect(resolveFunding(stopped, { nguonVonChiTiet: 'ODA' }, { fundingSource: 'DAU_TU_CONG', fundingDetailCode: 'ODA' })).toEqual({ fundingSource: 'DAU_TU_CONG', fundingDetailCode: 'ODA' });
  });
});

describe.skipIf(!hasDatabase)('GL-2: ca làm việc và nguồn vốn chi tiết qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let engineer: TestUser;
  let chief: TestUser;
  let admin: TestUser;
  let contracts: TestUser;
  let wbsId: string;

  const post = async (user: TestUser, url: string, body: object, status = 201) => {
    const res = await api(t.app, user).post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const newWorker = async () => (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân giả lập', trade: 'Thợ bê tông', kind: 'BIEN_CHE' } })).id;
  const newCrew = async () => (await t.prisma.crew.create({ data: { code: uniq('TO'), name: `Tổ ${uniq('gl2')}`, kind: 'CUA_368', costMode: 'THEO_CONG' } })).id;
  const sheet = (crewId: string, workerId: string, ngay: string, ca: string) => ({
    khoaDongBo: uniq('khoa-gl2'), ngay, ca, toDoiId: crewId,
    congNhan: [{ congNhanId: workerId, coMat: 'CO_MAT', gioVao: '06:00', gioRa: '14:00', phutThuong: 480, phutLamThem: 0 }],
    phanBo: [{ congNhanId: workerId, hangMucId: wbsId, moTa: 'Đổ bê tông (giả lập)', phutThuong: 480, phutLamThem: 0 }],
    khoiLuong: [],
  });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    contracts = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('HM'), name: 'Bệ trụ giả lập', kind: 'TRU' } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('GL-2: đọc danh mục ca (mặc định ba ca, ghi chú CHUA-DOI-CHIEU); chỉ người có quyền MAY_CAU_HINH toàn công ty sửa được; cấu hình sai bị từ chối', async () => {
    const got = (await api(t.app, engineer).get('/cau-hinh-ca-lam-viec').expect(200)).body;
    expect(got.danhSach.map((s: { ma: string }) => s.ma)).toEqual(['CA_1', 'CA_2', 'CA_3']);
    expect(got.ghiChuPhapLy).toMatch(/CHUA-DOI-CHIEU/);
    await api(t.app, chief).put('/cau-hinh-ca-lam-viec', DEFAULT_SHIFT_CONFIG).expect(403);
    const noNight = { danhSach: DEFAULT_SHIFT_CONFIG.danhSach.map((s) => ({ ...s, tuongThich: s.ma === 'CA_3' ? null : s.tuongThich })) };
    expect(JSON.stringify((await api(t.app, admin).put('/cau-hinh-ca-lam-viec', noNight).expect(400)).body.chiTiet)).toMatch(/ca đêm/);
    // Lưu lại đúng cấu hình mặc định (không đổi nghĩa, để không ảnh hưởng bài kiểm thử khác chạy song song).
    await api(t.app, admin).put('/cau-hinh-ca-lam-viec', DEFAULT_SHIFT_CONFIG).expect(200);
  });

  it('GL-2: chấm công — cùng tổ, cùng ngày có thể có thẻ ca 1, ca 2, ca 3; CA_NGAY cũ là ca 1 nên trùng; công nhân làm ca 1 rồi ca 2 không bị coi là trùng ca', async () => {
    const crewId = await newCrew();
    const worker = await newWorker();
    const c1 = await post(engineer, `/du-an/${projectId}/cham-cong`, sheet(crewId, worker, '2026-11-10', 'CA_1'));
    expect(c1).toMatchObject({ ca: 'CA_NGAY', maCa: 'CA_1', tenCa: 'Ca 1' });
    const c2 = await post(engineer, `/du-an/${projectId}/cham-cong`, sheet(crewId, worker, '2026-11-10', 'CA_2'));
    expect(c2).toMatchObject({ ca: 'CA_NGAY', maCa: 'CA_2', tenCa: 'Ca 2' });
    const c3 = await post(engineer, `/du-an/${projectId}/cham-cong`, sheet(crewId, worker, '2026-11-10', 'CA_3'));
    expect(c3).toMatchObject({ ca: 'CA_DEM', maCa: 'CA_3' });
    const dup = await post(engineer, `/du-an/${projectId}/cham-cong`, sheet(crewId, worker, '2026-11-10', 'CA_NGAY'), 409);
    expect(dup.theDaCoId).toBe(c1.id);
    await post(engineer, `/du-an/${projectId}/cham-cong`, sheet(crewId, worker, '2026-11-10', 'CA_9'), 400);
    // Ca 1 đã duyệt; gửi ca 2 của cùng công nhân không bị chặn vì "trùng ca".
    await post(engineer, `/cham-cong/${c1.id}/gui-duyet`, {});
    await post(chief, `/cham-cong/${c1.id}/duyet`, {});
    expect((await post(engineer, `/cham-cong/${c2.id}/gui-duyet`, {})).trangThai).toBe('CHO_DUYET');
    const list = (await api(t.app, chief).get(`/du-an/${projectId}/cham-cong?toDoiId=${crewId}`).expect(200)).body as { maCa: string }[];
    expect(list.map((r) => r.maCa).sort()).toEqual(['CA_1', 'CA_2', 'CA_3']);
    // Đính chính giữ đúng mã ca của thẻ gốc.
    const fix = await post(engineer, `/cham-cong/${c1.id}/dinh-chinh`, { ...sheet(crewId, worker, '2026-11-10', 'CA_1'), lyDo: 'Sửa giờ (giả lập)' });
    expect(fix).toMatchObject({ maCa: 'CA_1', dinhChinhChoId: c1.id });
  });

  it('GL-2: dữ liệu cũ chưa có mã ca (ca đêm) được hiểu là ca 3 — lập thẻ ca 3 cùng tổ, cùng ngày bị báo trùng', async () => {
    const crewId = await newCrew();
    const old = await t.prisma.timesheet.create({ data: { projectId, date: new Date('2026-11-11T00:00:00Z'), shift: 'CA_DEM', crewId, authorId: engineer.id, syncKey: uniq('cu') } });
    const dup = await post(engineer, `/du-an/${projectId}/cham-cong`, sheet(crewId, await newWorker(), '2026-11-11', 'CA_3'), 409);
    expect(dup.theDaCoId).toBe(old.id);
    await post(engineer, `/du-an/${projectId}/cham-cong`, sheet(crewId, await newWorker(), '2026-11-11', 'CA_2'));
  });

  it('GL-2: nhật ký — một người lập được nhật ký ca 1 và ca 2 cùng ngày; CA_NGAY cũ trùng ca 1; "Lấy từ chấm công" chỉ lấy thẻ đúng ca', async () => {
    const d1 = await post(engineer, `/du-an/${projectId}/nhat-ky`, { khoaDongBo: randomUUID(), ngay: '2026-11-12', ca: 'CA_1', congViec: [{ moTa: 'Đổ bê tông bệ (giả lập)' }] });
    expect(d1).toMatchObject({ shift: 'CA_NGAY', shiftCode: 'CA_1' });
    const d2 = await post(engineer, `/du-an/${projectId}/nhat-ky`, { khoaDongBo: randomUUID(), ngay: '2026-11-12', ca: 'CA_2', congViec: [{ moTa: 'Bảo dưỡng bê tông (giả lập)' }] });
    expect(d2).toMatchObject({ shift: 'CA_NGAY', shiftCode: 'CA_2' });
    const dup = await post(engineer, `/du-an/${projectId}/nhat-ky`, { khoaDongBo: randomUUID(), ngay: '2026-11-12', ca: 'CA_NGAY', congViec: [] }, 409);
    expect(dup.nhatKyDaCoId).toBe(d1.id);
    await post(engineer, `/du-an/${projectId}/nhat-ky`, { khoaDongBo: randomUUID(), ngay: '2026-11-12', ca: 'CA_9', congViec: [] }, 400);
    expect((await api(t.app, engineer).get(`/nhat-ky/${d2.id}`).expect(200)).body).toMatchObject({ shiftCode: 'CA_2', tenCa: 'Ca 2' });
    // Thẻ chấm công ca 2 đã duyệt: gợi ý cho ca 2 có, cho ca 1 không.
    const crewId = await newCrew();
    const s2 = await post(engineer, `/du-an/${projectId}/cham-cong`, sheet(crewId, await newWorker(), '2026-11-12', 'CA_2'));
    await post(engineer, `/cham-cong/${s2.id}/gui-duyet`, {});
    await post(chief, `/cham-cong/${s2.id}/duyet`, {});
    expect((await api(t.app, engineer).get(`/du-an/${projectId}/nhat-ky/tu-cham-cong?ngay=2026-11-12&ca=CA_2`).expect(200)).body).toMatchObject({ soThe: 1, nhanLuc: [{ soLuong: '1' }] });
    expect((await api(t.app, engineer).get(`/du-an/${projectId}/nhat-ky/tu-cham-cong?ngay=2026-11-12&ca=CA_NGAY`).expect(200)).body).toMatchObject({ soThe: 0 });
    // Không bỏ được ca đã có dữ liệu khỏi danh mục.
    const withoutCa2 = { danhSach: DEFAULT_SHIFT_CONFIG.danhSach.filter((s) => s.ma !== 'CA_2') };
    expect((await api(t.app, admin).put('/cau-hinh-ca-lam-viec', withoutCa2).expect(400)).body.message).toMatch(/Không bỏ được ca đã có nhật ký hoặc thẻ chấm công: CA_2/);
  });

  it('GL-2: dự án lưu nguồn vốn chi tiết, nhóm nguồn vốn tự lấy theo danh mục; lệch nhóm, mã lạ bị từ chối; mục đã dùng không xóa được', async () => {
    const got = (await api(t.app, contracts).get('/cau-hinh-nguon-von-chi-tiet').expect(200)).body;
    expect(got.danhSach.find((x: { ma: string }) => x.ma === 'PPP_BOT')).toMatchObject({ nhom: 'PPP' });
    expect(got.ghiChuPhapLy).toMatch(/CHUA-DOI-CHIEU/);
    const created = await post(contracts, '/du-an', { ma: uniq('GL2'), ten: 'Dự án nguồn vốn ODA giả lập', nguonVonChiTiet: 'ODA' });
    expect(created).toMatchObject({ fundingSource: 'DAU_TU_CONG', fundingDetailCode: 'ODA' });
    await post(contracts, '/du-an', { ma: uniq('GL2'), ten: 'Lệch nhóm', nguonVon: 'PPP', nguonVonChiTiet: 'ODA' }, 400);
    await post(contracts, '/du-an', { ma: uniq('GL2'), ten: 'Mã lạ', nguonVonChiTiet: 'KHONG_CO' }, 400);
    const moved = (await api(t.app, contracts).patch(`/du-an/${created.id}`, { nguonVon: 'TU_NHAN' }).expect(200)).body;
    expect(moved).toMatchObject({ fundingSource: 'TU_NHAN', fundingDetailCode: null });
    const back = (await api(t.app, contracts).patch(`/du-an/${created.id}`, { nguonVonChiTiet: 'NSDP' }).expect(200)).body;
    expect(back).toMatchObject({ fundingSource: 'DAU_TU_CONG', fundingDetailCode: 'NSDP' });
    await api(t.app, engineer).put('/cau-hinh-nguon-von-chi-tiet', DEFAULT_FUNDING_DETAIL_CONFIG).expect(403);
    const withoutNsdp = { danhSach: DEFAULT_FUNDING_DETAIL_CONFIG.danhSach.filter((x) => x.ma !== 'NSDP') };
    expect((await api(t.app, contracts).put('/cau-hinh-nguon-von-chi-tiet', withoutNsdp).expect(400)).body.message).toMatch(/đã có dự án dùng/);
    const regroup = { danhSach: DEFAULT_FUNDING_DETAIL_CONFIG.danhSach.map((x) => (x.ma === 'NSDP' ? { ...x, nhom: 'HON_HOP' } : x)) };
    expect((await api(t.app, contracts).put('/cau-hinh-nguon-von-chi-tiet', regroup).expect(400)).body.message).toMatch(/Không đổi được nhóm/);
    await api(t.app, contracts).put('/cau-hinh-nguon-von-chi-tiet', DEFAULT_FUNDING_DETAIL_CONFIG).expect(200);
  });
});
