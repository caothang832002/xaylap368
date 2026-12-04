// M23-3 (docs/56 mục 3.3, 4.2; kiểm thử M23 số 4): phân tích rủi ro công việc — thiếu biện pháp không gửi được (lỗi theo dòng tiếng
// Việt), mức rủi ro tính đúng theo ma trận cấu hình (công cụ nội bộ), rủi ro còn lại cao cần người duyệt cấp cao hơn, người lập không tự
// duyệt, sửa bản đã duyệt tạo phiên bản mới, hết "đến ngày" thì hết hiệu lực, mẫu dùng lại cấp công ty. Dữ liệu giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_SAFETY_CONFIG } from '../../app/server/src/safety/safety-config.js';
import { hasRoleAt, jhaUsableOn, needsSeniorApproval, residualMax, stepRisk, submitProblems, type JhaStepLike } from '../../app/server/src/safety/safety-jha-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const step = (over: Partial<JhaStepLike> = {}): JhaStepLike => ({
  step: 'Lắp dựng giàn giáo', hazardIds: ['h1'], hazardText: null, likelihoodBefore: 4, consequenceBefore: 5, controls: ['Đeo dây an toàn'], likelihoodAfter: 2, consequenceAfter: 2, ...over,
});

describe('M23-3: hàm thuần của phân tích rủi ro', () => {
  const c = DEFAULT_SAFETY_CONFIG;

  it('TC M23 số 4 — mức rủi ro theo ma trận cấu hình; mức còn lại = sau biện pháp (chưa có thì trước), lấy cao nhất', () => {
    expect(stepRisk(c, step())).toMatchObject({ truoc: { diem: 20, muc: 'RAT_CAO' }, sau: { diem: 4, muc: 'THAP' }, conLai: { diem: 4, muc: 'THAP' } });
    expect(stepRisk(c, step({ likelihoodAfter: null, consequenceAfter: null })).conLai).toEqual({ diem: 20, muc: 'RAT_CAO' });
    expect(residualMax(c, [step(), step({ likelihoodAfter: 3, consequenceAfter: 4 })])).toBe('CAO');
    expect(residualMax(c, [])).toBeNull();
    // Ma trận đổi (3×3, ngưỡng khác) thì cùng bậc ra mức khác: không viết cứng.
    const small = { ...c, maTranRuiRo: { nhanKhaNang: ['a', 'b', 'c'], nhanHauQua: ['x', 'y', 'z'], nguong: { THAP: 2, TRUNG_BINH: 4, CAO: 6 } } };
    expect(stepRisk(small, step({ likelihoodAfter: 2, consequenceAfter: 2 })).sau).toEqual({ diem: 4, muc: 'TRUNG_BINH' });
    expect(stepRisk(small, step()).truoc).toBeNull(); // bậc 4, 5 nằm ngoài ma trận 3×3
    expect(needsSeniorApproval(c, 'CAO')).toBe(true);
    expect(needsSeniorApproval(c, 'TRUNG_BINH')).toBe(false);
    expect(needsSeniorApproval({ ...c, mucCanDuyetCapCao: 'RAT_CAO' }, 'CAO')).toBe(false);
  });

  it('TC M23 số 4 — gửi duyệt: chưa có bước, bước có mối nguy thiếu biện pháp, có biện pháp mà chưa chấm lại — lỗi theo dòng', () => {
    expect(submitProblems(c, [])).toEqual(['Phân tích chưa có bước công việc nào.']);
    expect(submitProblems(c, [step(), step({ controls: [] , likelihoodAfter: null, consequenceAfter: null }), step({ likelihoodAfter: null, consequenceAfter: null }), step({ hazardIds: [], hazardText: null })])).toEqual([
      'Bước 2: có mối nguy nhưng chưa có biện pháp kiểm soát.',
      'Bước 3: chưa chấm khả năng và hậu quả sau biện pháp.',
      'Bước 4: chưa ghi mối nguy.',
    ]);
    expect(submitProblems(c, [step({ likelihoodAfter: 6, consequenceAfter: 1 })])).toEqual(['Bước 1 (sau biện pháp): Khả năng phải từ 1 đến 5.']);
    expect(submitProblems(c, [step({ hazardIds: [], hazardText: 'Vật rơi từ trên cao' })])).toEqual([]);
  });

  it('vai trò duyệt cấp cao theo dự án hoặc toàn công ty; phân tích dùng được khi đã duyệt và trong khoảng ngày', () => {
    const me = { userId: 'u', username: 'u', fullName: 'U', grants: [], roles: [{ role: 'GIAM_DOC_DU_AN' as const, projectId: 'p1' }] };
    expect(hasRoleAt(me, ['GIAM_DOC_DU_AN'], 'p1')).toBe(true);
    expect(hasRoleAt(me, ['GIAM_DOC_DU_AN'], 'p2')).toBe(false);
    expect(hasRoleAt({ ...me, roles: [{ role: 'GIAM_DOC_DU_AN', projectId: null }] }, ['GIAM_DOC_DU_AN'], 'p2')).toBe(true);
    const j = { status: 'DA_DUYET', fromDate: d('2026-12-01'), toDate: d('2026-12-10') };
    expect(jhaUsableOn(j, d('2026-12-10'))).toBe(true);
    expect(jhaUsableOn(j, d('2026-12-11'))).toBe(false);
    expect(jhaUsableOn({ ...j, status: 'HET_HIEU_LUC' }, d('2026-12-05'))).toBe(false);
  });

  it('cấu hình mặc định: vai trò duyệt cấp cao là giám đốc dự án (luồng duyệt nội bộ, 368 sửa)', () => {
    expect(c.vaiTroDuyetCapCao).toEqual(['GIAM_DOC_DU_AN']);
    expect(c.mucCanDuyetCapCao).toBe('CAO');
  });
});

describe.skipIf(!hasDatabase)('M23-3: phân tích rủi ro qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let engineer: TestUser; // lập
  let officer: TestUser; // cán bộ an toàn theo dự án: duyệt rủi ro thường
  let director: TestUser; // giám đốc dự án: duyệt cấp cao
  let chief: TestUser;
  let companyOfficer: TestUser; // cán bộ an toàn toàn công ty: lưu mẫu
  let outsider: TestUser;
  let workTypeId: string;
  let hazardId: string;

  const call = async (method: 'get' | 'post' | 'put' | 'patch', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = method === 'get' ? api(t.app, user).get(url) : api(t.app, user)[method](url, body);
    const res = await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const lowStep = { buoc: 'Lắp giàn giáo (giả lập)', moiNguyIds: [] as string[], khaNangTruoc: 3, hauQuaTruoc: 4, bienPhap: ['Đeo dây an toàn', 'Lan can tạm'], khaNangSau: 1, hauQuaSau: 3, nguoiChiuTrachNhiem: 'Tổ trưởng giả lập' };
  const body = (over: object = {}) => ({ loaiViecId: workTypeId, moTa: 'Thi công dầm trên cao (giả lập)', tuNgay: '2026-12-01', denNgay: '2099-12-31', cacBuoc: [{ ...lowStep, moiNguyIds: [hazardId] }], ...over });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (phân tích rủi ro M23-3)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (M23-3)');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    officer = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    companyOfficer = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId: null }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    workTypeId = (await t.prisma.hazardousWorkType.create({ data: { code: uniq('LV'), name: 'Làm việc trên cao (giả lập)', issuerRoles: ['CAN_BO_AN_TOAN', 'CHI_HUY_TRUONG'] } })).id;
    hazardId = (await t.prisma.hazard.create({ data: { code: uniq('MN'), name: 'Ngã từ trên cao (giả lập)', group: 'NGA_CAO' } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('TC M23 số 4 — thiếu biện pháp không gửi được (lỗi theo dòng); mức tính theo ma trận; người lập không tự duyệt; trả lại rồi sửa, gửi lại', async () => {
    const bad = { ...lowStep, moiNguyIds: [hazardId], bienPhap: [], khaNangSau: null, hauQuaSau: null };
    const j = await call('post', engineer, `/du-an/${projectId}/an-toan/phan-tich-rui-ro`, body({ cacBuoc: [{ ...lowStep, moiNguyIds: [hazardId] }, bad] }), 201);
    expect(j).toMatchObject({ trangThai: 'NHAP', phienBan: 1, suaDuoc: true });
    expect(j.so).toMatch(/^PTR-\d{4}$/);
    expect(j.cacBuoc[0]).toMatchObject({ truoc: { diem: 12, muc: 'CAO', nhan: 'Cao' }, sau: { diem: 3, muc: 'THAP' } });
    expect(j.cacBuoc[1]).toMatchObject({ truoc: { diem: 12, muc: 'CAO' }, sau: null });
    // Bước 2 chưa có biện pháp → mức còn lại = trước biện pháp (Cao).
    expect(j).toMatchObject({ mucConLai: 'CAO', canDuyetCapCao: true });
    const err = await call('post', engineer, `/an-toan/phan-tich-rui-ro/${j.id}/gui-duyet`, {}, 400);
    expect(err.loi).toEqual(['Bước 2: có mối nguy nhưng chưa có biện pháp kiểm soát.']);
    // Bậc ngoài ma trận bị từ chối khi lưu.
    const outOfMatrix = await call('put', engineer, `/an-toan/phan-tich-rui-ro/${j.id}`, body({ cacBuoc: [{ ...lowStep, khaNangTruoc: 9 }] }), 400);
    expect(outOfMatrix.message).toMatch(/Bước 1 \(trước biện pháp\): Khả năng phải từ 1 đến 5/);
    await call('put', officer, `/an-toan/phan-tich-rui-ro/${j.id}`, body(), 403); // không phải người lập

    const fixed = await call('put', engineer, `/an-toan/phan-tich-rui-ro/${j.id}`, body(), 200);
    expect(fixed).toMatchObject({ mucConLai: 'THAP', canDuyetCapCao: false });
    const sent = await call('post', engineer, `/an-toan/phan-tich-rui-ro/${j.id}/gui-duyet`, {}, 201);
    expect(sent.trangThai).toBe('CHO_DUYET');
    await call('put', engineer, `/an-toan/phan-tich-rui-ro/${j.id}`, body(), 409);
    // Người lập không tự duyệt kể cả khi có quyền duyệt (chỉ huy trưởng lập rồi tự duyệt).
    const own = await call('post', chief, `/du-an/${projectId}/an-toan/phan-tich-rui-ro`, body(), 201);
    await call('post', chief, `/an-toan/phan-tich-rui-ro/${own.id}/gui-duyet`, {}, 201);
    await call('post', chief, `/an-toan/phan-tich-rui-ro/${own.id}/duyet`, {}, 403);
    await call('post', engineer, `/an-toan/phan-tich-rui-ro/${j.id}/duyet`, {}, 403); // kỹ thuật không có quyền duyệt

    await call('post', officer, `/an-toan/phan-tich-rui-ro/${j.id}/tra-lai`, { lyDo: ' ' }, 400);
    const returned = await call('post', officer, `/an-toan/phan-tich-rui-ro/${j.id}/tra-lai`, { lyDo: 'Bổ sung biện pháp che chắn (giả lập)' }, 201);
    expect(returned).toMatchObject({ trangThai: 'TRA_LAI', lyDoTraLai: 'Bổ sung biện pháp che chắn (giả lập)', suaDuoc: false });
    expect((await call('get', engineer, `/an-toan/phan-tich-rui-ro/${j.id}`, undefined, 200)).suaDuoc).toBe(true);
    await call('put', engineer, `/an-toan/phan-tich-rui-ro/${j.id}`, body({ cacBuoc: [{ ...lowStep, moiNguyIds: [hazardId], bienPhap: [...lowStep.bienPhap, 'Lưới chống rơi'] }] }), 200);
    await call('post', engineer, `/an-toan/phan-tich-rui-ro/${j.id}/gui-duyet`, {}, 201);
    const approved = await call('post', officer, `/an-toan/phan-tich-rui-ro/${j.id}/duyet`, {}, 201);
    expect(approved).toMatchObject({ trangThai: 'DA_DUYET', nguoiDuyetId: officer.id, suaDuoc: false });
  });

  it('TC M23 số 4 — rủi ro còn lại cao cần người duyệt cấp cao hơn (giám đốc dự án); cán bộ an toàn không duyệt được', async () => {
    const high = { ...lowStep, moiNguyIds: [hazardId], khaNangSau: 3, hauQuaSau: 4 }; // 12 điểm → Cao
    const j = await call('post', engineer, `/du-an/${projectId}/an-toan/phan-tich-rui-ro`, body({ cacBuoc: [high] }), 201);
    const sent = await call('post', engineer, `/an-toan/phan-tich-rui-ro/${j.id}/gui-duyet`, {}, 201);
    expect(sent).toMatchObject({ mucConLai: 'CAO', canDuyetCapCao: true });
    const denied = await call('post', officer, `/an-toan/phan-tich-rui-ro/${j.id}/duyet`, {}, 403);
    expect(denied.message).toMatch(/Rủi ro còn lại mức Cao: cần người duyệt cấp cao hơn/);
    expect((await call('post', director, `/an-toan/phan-tich-rui-ro/${j.id}/duyet`, {}, 201)).trangThai).toBe('DA_DUYET');
  });

  it('TC M23 số 4 — sửa bản đã duyệt tạo phiên bản mới (chép bước), bản cũ còn hiệu lực đến khi bản mới được duyệt; hết đến ngày thì hết hiệu lực', async () => {
    const j = await call('post', engineer, `/du-an/${projectId}/an-toan/phan-tich-rui-ro`, body(), 201);
    await call('post', engineer, `/an-toan/phan-tich-rui-ro/${j.id}/phien-ban-moi`, {}, 409); // chưa duyệt
    await call('post', engineer, `/an-toan/phan-tich-rui-ro/${j.id}/gui-duyet`, {}, 201);
    await call('post', officer, `/an-toan/phan-tich-rui-ro/${j.id}/duyet`, {}, 201);
    const v2 = await call('post', engineer, `/an-toan/phan-tich-rui-ro/${j.id}/phien-ban-moi`, {}, 201);
    expect(v2).toMatchObject({ so: j.so, phienBan: 2, phienBanTruocId: j.id, trangThai: 'NHAP' });
    expect(v2.cacBuoc).toHaveLength(1);
    expect(v2.cacBuoc[0]).toMatchObject({ buoc: lowStep.buoc, bienPhap: lowStep.bienPhap });
    await call('post', engineer, `/an-toan/phan-tich-rui-ro/${j.id}/phien-ban-moi`, {}, 409); // đang có phiên bản chưa duyệt
    let list = await call('get', officer, `/du-an/${projectId}/an-toan/phan-tich-rui-ro`, undefined, 200);
    expect(list.find((x: { so: string }) => x.so === j.so)).toMatchObject({ id: j.id, trangThai: 'DA_DUYET' });
    await call('put', engineer, `/an-toan/phan-tich-rui-ro/${v2.id}`, body({ moTa: 'Thi công dầm trên cao — bổ sung (giả lập)' }), 200);
    await call('post', engineer, `/an-toan/phan-tich-rui-ro/${v2.id}/gui-duyet`, {}, 201);
    await call('post', officer, `/an-toan/phan-tich-rui-ro/${v2.id}/duyet`, {}, 201);
    const detail = await call('get', officer, `/an-toan/phan-tich-rui-ro/${j.id}`, undefined, 200);
    expect(detail.trangThai).toBe('HET_HIEU_LUC');
    expect(detail.phienBan).toEqual([expect.objectContaining({ phienBan: 2, trangThai: 'DA_DUYET' }), expect.objectContaining({ phienBan: 1, trangThai: 'HET_HIEU_LUC' })]);

    // Hết "đến ngày" → HET_HIEU_LUC khi đọc.
    await t.prisma.jobHazardAnalysis.update({ where: { id: v2.id }, data: { fromDate: d('2026-01-01'), toDate: d('2026-01-31') } });
    list = await call('get', officer, `/du-an/${projectId}/an-toan/phan-tich-rui-ro?tatCaPhienBan=1`, undefined, 200);
    expect(list.find((x: { id: string }) => x.id === v2.id).trangThai).toBe('HET_HIEU_LUC');
    // Gửi duyệt khi đến ngày đã qua bị từ chối.
    const past = await call('post', engineer, `/du-an/${projectId}/an-toan/phan-tich-rui-ro`, body({ tuNgay: '2026-01-01', denNgay: '2026-01-31' }), 201);
    expect((await call('post', engineer, `/an-toan/phan-tich-rui-ro/${past.id}/gui-duyet`, {}, 400)).message).toMatch(/Đến ngày áp dụng đã qua/);
    await call('post', engineer, `/du-an/${projectId}/an-toan/phan-tich-rui-ro`, body({ tuNgay: '2026-12-10', denNgay: '2026-12-01' }), 400);
  });

  it('mẫu dùng lại cấp công ty: lưu từ bản đã duyệt (chỉ cấu hình an toàn), lập mới từ mẫu chép bước; tham chiếu phải có thật; phạm vi dự án', async () => {
    const j = await call('post', engineer, `/du-an/${projectId}/an-toan/phan-tich-rui-ro`, body(), 201);
    await call('post', companyOfficer, `/an-toan/phan-tich-rui-ro/${j.id}/luu-mau`, { ma: uniq('MAU'), ten: 'Mẫu làm việc trên cao' }, 409); // chưa duyệt
    await call('post', engineer, `/an-toan/phan-tich-rui-ro/${j.id}/gui-duyet`, {}, 201);
    await call('post', officer, `/an-toan/phan-tich-rui-ro/${j.id}/duyet`, {}, 201);
    await call('post', officer, `/an-toan/phan-tich-rui-ro/${j.id}/luu-mau`, { ma: uniq('MAU'), ten: 'x' }, 403); // cán bộ theo dự án
    const tpl = await call('post', companyOfficer, `/an-toan/phan-tich-rui-ro/${j.id}/luu-mau`, { ma: uniq('MAU'), ten: 'Mẫu làm việc trên cao (giả lập)' }, 201);
    expect(tpl).toMatchObject({ loaiViecId: workTypeId, tuPhanTichId: j.id, dangDung: true });
    expect(tpl.cacBuoc[0]).toMatchObject({ buoc: lowStep.buoc, khaNangSau: 1, hauQuaSau: 3 });
    await call('post', companyOfficer, `/an-toan/phan-tich-rui-ro/${j.id}/luu-mau`, { ma: tpl.ma, ten: 'Trùng mã' }, 409);
    expect((await call('get', engineer, '/an-toan/mau-phan-tich-rui-ro', undefined, 200)).some((x: { id: string }) => x.id === tpl.id)).toBe(true);

    const { cacBuoc: _omit, ...noSteps } = body();
    const fromTpl = await call('post', engineer, `/du-an/${projectId}/an-toan/phan-tich-rui-ro`, { ...noSteps, mauId: tpl.id }, 201);
    expect(fromTpl).toMatchObject({ mauId: tpl.id, trangThai: 'NHAP' });
    expect(fromTpl.cacBuoc.map((s: { buoc: string }) => s.buoc)).toEqual([lowStep.buoc]);
    await call('patch', companyOfficer, `/an-toan/mau-phan-tich-rui-ro/${tpl.id}`, { dangDung: false }, 200);
    await call('post', engineer, `/du-an/${projectId}/an-toan/phan-tich-rui-ro`, { ...noSteps, mauId: tpl.id }, 400);

    await call('post', engineer, `/du-an/${projectId}/an-toan/phan-tich-rui-ro`, body({ loaiViecId: hazardId }), 400); // loại việc không có
    await call('post', engineer, `/du-an/${projectId}/an-toan/phan-tich-rui-ro`, body({ cacBuoc: [{ ...lowStep, moiNguyIds: [workTypeId] }] }), 400); // mối nguy không có
    await call('get', outsider, `/an-toan/phan-tich-rui-ro/${j.id}`, undefined, 404);
    await call('get', outsider, `/du-an/${projectId}/an-toan/phan-tich-rui-ro`, undefined, 404);
  });
});
