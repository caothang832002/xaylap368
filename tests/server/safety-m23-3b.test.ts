// M23-3b (docs/56 mục 3.3, 4.3; kiểm thử M23 số 5, 6): giấy phép làm việc — thiếu phân tích đã duyệt không chuyển CHO_CAP; vượt thời hạn
// tối đa bị từ chối; quá giờ chuyển HET_HAN và có nhắc; lệnh dừng mới phủ hạng mục chuyển TAM_DUNG; gia hạn không sửa giờ gốc.
// Kiểm khi cấp PL-67, PL-54, PL-11, PL-08, PL-68 đều chỉ CẢNH BÁO, có LegalCheckResult (mã, phiên bản quy tắc), cấp vẫn được khi ghi lý do;
// quy tắc luôn CANH_BAO, cố bật CHAN khi chưa PHAP_CHE_XAC_NHAN bị ràng buộc cơ sở dữ liệu từ chối. Dữ liệu giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { DEFAULT_SAFETY_CONFIG, PL67_CODE, PL68_CODE } from '../../app/server/src/safety/safety-config.js';
import {
  certificateProblems, effectiveEnd, extensionProblem, failedPreChecks, numberOfPermit, permitMaxHours, permitsOverlap, stopOrderCovers, validityProblem,
} from '../../app/server/src/safety/safety-permit-calc.js';
import { expirePermits, runPermitJobs } from '../../app/server/src/safety/safety-permit-jobs.js';
import { PL08_SAFETY_CODE, PL11_CODE, PL54_CODE } from '../../app/server/src/safety/safety-permits.controller.js';
import { safetyReminders } from '../../app/server/src/safety/safety-reminders.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const H = 3_600_000;
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const t0 = new Date('2026-12-04T01:00:00.000Z');
const plus = (h: number, base = t0) => new Date(base.getTime() + h * H);

describe('M23-3b: hàm thuần của giấy phép làm việc', () => {
  it('TC M23 số 5 — thời hạn tối đa theo loại việc (trống thì theo anToan); vượt thời hạn hoặc từ sau đến bị từ chối', () => {
    expect(permitMaxHours({ maxPermitHours: null }, DEFAULT_SAFETY_CONFIG)).toBe(12);
    expect(permitMaxHours({ maxPermitHours: 4 }, DEFAULT_SAFETY_CONFIG)).toBe(4);
    expect(validityProblem(t0, plus(8), 8)).toBeNull();
    expect(validityProblem(t0, plus(8.5), 8)).toBe('Hiệu lực vượt thời hạn tối đa 8 giờ của loại việc này.');
    expect(validityProblem(t0, t0, 8)).toBe('Giờ bắt đầu hiệu lực phải trước giờ kết thúc.');
    expect(numberOfPermit(7)).toBe('GP-0007');
  });

  it('TC M23 số 5 — gia hạn: giờ hiệu lực = giờ gia hạn sau cùng, giờ gốc giữ nguyên; mỗi lần không quá thời hạn tối đa', () => {
    expect(effectiveEnd(plus(4), [])).toEqual(plus(4));
    expect(effectiveEnd(plus(4), [{ newTo: plus(6) }, { newTo: plus(5) }])).toEqual(plus(6));
    expect(extensionProblem(plus(4), plus(4), 8)).toBe('Giờ gia hạn phải sau giờ hết hiệu lực hiện tại.');
    expect(extensionProblem(plus(4), plus(13), 8)).toBe('Mỗi lần gia hạn không quá 8 giờ (thời hạn tối đa của loại việc).');
    expect(extensionProblem(plus(4), plus(12), 8)).toBeNull();
  });

  it('lệnh dừng phủ: toàn dự án phủ mọi giấy phép; lệnh ở hạng mục cha phủ hạng mục con; hạng mục khác không phủ (PL-08)', () => {
    const parentOf = new Map<string, string | null>([['cau', null], ['tru', 'cau'], ['duong', null]]);
    expect(stopOrderCovers({ wbsNodeId: null }, null, parentOf)).toBe(true);
    expect(stopOrderCovers({ wbsNodeId: 'cau' }, 'tru', parentOf)).toBe(true);
    expect(stopOrderCovers({ wbsNodeId: 'tru' }, 'tru', parentOf)).toBe(true);
    expect(stopOrderCovers({ wbsNodeId: 'tru' }, 'cau', parentOf)).toBe(false);
    expect(stopOrderCovers({ wbsNodeId: 'cau' }, 'duong', parentOf)).toBe(false);
    expect(stopOrderCovers({ wbsNodeId: 'cau' }, null, parentOf)).toBe(false);
  });

  it('chồng giờ cùng loại, cùng vị trí (bỏ hoa thường, khoảng trắng); chứng chỉ thiếu hoặc hết hạn; mục kiểm không đạt', () => {
    const a = { workTypeId: 'w', location: 'Trụ T2  tầng 3', from: t0, to: plus(4) };
    expect(permitsOverlap(a, { ...a, location: 'trụ t2 tầng 3', from: plus(3), to: plus(6) })).toBe(true);
    expect(permitsOverlap(a, { ...a, from: plus(4), to: plus(6) })).toBe(false); // nối tiếp, không chồng
    expect(permitsOverlap(a, { ...a, workTypeId: 'khac' })).toBe(false);
    expect(permitsOverlap(a, { ...a, location: 'Trụ T3' })).toBe(false);
    const at = d('2026-12-04');
    expect(certificateProblems([], [], at)).toEqual([]);
    expect(certificateProblems(['THE_AT'], [], at)).toEqual(['chưa có chứng chỉ/thẻ "THE_AT"']);
    expect(certificateProblems(['THE_AT'], [{ certType: 'THE_AT', expiryDate: d('2026-12-03') }], at)).toEqual(['chứng chỉ/thẻ "THE_AT" đã hết hạn từ ngày 03/12/2026']);
    expect(certificateProblems(['THE_AT'], [{ certType: 'THE_AT', expiryDate: d('2026-12-03') }, { certType: 'THE_AT', expiryDate: null }], at)).toEqual([]);
    expect(failedPreChecks([{ muc: 'Lan can', ketQua: 'DAT' }, { muc: 'Dây an toàn', ketQua: 'KHONG_DAT' }, { muc: 'Lưới', ketQua: 'KHONG_AP_DUNG' }]).map((i) => i.muc)).toEqual(['Dây an toàn']);
  });
});

describe.skipIf(!hasDatabase)('M23-3b: giấy phép làm việc qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let engineer: TestUser; // đề nghị
  let officer: TestUser; // cán bộ an toàn: cấp
  let chief: TestUser; // chỉ huy trưởng: lập lệnh dừng, cấp
  let director: TestUser; // giám đốc dự án: không có quyền cấp
  let outsider: TestUser;
  let workTypeId: string; // cần phân tích, cần chứng chỉ, yêu cầu nghiêm ngặt, tối đa 8 giờ
  let simpleTypeId: string; // không cần phân tích, không yêu cầu chứng chỉ
  let jhaId: string;
  let bridgeId: string;
  let pierId: string;
  let roadId: string;
  let newWorkerId: string; // chưa phổ biến nội quy, không có thẻ
  let machineId: string;
  let operatorId: string; // không có chứng chỉ vận hành
  let equipmentId: string; // hết hạn kiểm định

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = method === 'get' ? api(t.app, user).get(url) : api(t.app, user)[method](url, body);
    const res = await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const now = () => new Date();
  const body = (over: object = {}) => ({
    loaiViecId: workTypeId, phanTichId: jhaId, viTri: 'Trụ T2 — sàn công tác (giả lập)', hangMucId: pierId,
    tuGio: new Date(now().getTime() - H).toISOString(), denGio: new Date(now().getTime() + 4 * H).toISOString(), giamSatId: engineer.id, ...over,
  });
  const createAndSubmit = async (over: object = {}) => {
    const p = await call('post', engineer, `/du-an/${projectId}/an-toan/giay-phep`, body(over), 201);
    return call('post', engineer, `/an-toan/giay-phep/${p.id}/gui`, {}, 201);
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (giấy phép làm việc M23-3b)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (M23-3b)');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    officer = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    workTypeId = (await t.prisma.hazardousWorkType.create({
      data: { code: uniq('LV'), name: 'Làm việc trên cao (giả lập)', issuerRoles: ['CAN_BO_AN_TOAN', 'CHI_HUY_TRUONG'], maxPermitHours: 8, requiredCertTypes: ['THE_AT_GIA_LAP'], strictRegulated: true },
    })).id;
    simpleTypeId = (await t.prisma.hazardousWorkType.create({ data: { code: uniq('LV'), name: 'Hàn cắt (giả lập)', needsJha: false, needsInspectedEquipment: false } })).id;
    bridgeId = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('C'), name: 'Cầu giả lập', kind: 'HANG_MUC' } })).id;
    pierId = (await t.prisma.wbsNode.create({ data: { projectId, parentId: bridgeId, code: uniq('T'), name: 'Trụ T2 giả lập', kind: 'TRU' } })).id;
    roadId = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('N'), name: 'Nền đường giả lập', kind: 'HANG_MUC' } })).id;
    newWorkerId = (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân mới giả lập', trade: 'Thợ', kind: 'BIEN_CHE' } })).id;
    operatorId = (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Thợ vận hành giả lập', trade: 'Lái máy', kind: 'BIEN_CHE' } })).id;
    machineId = (await t.prisma.machine.create({ data: { code: uniq('M'), name: 'Cẩu giả lập', machineType: 'CAU_TU_HANH', ownership: 'CUA_368', requiresInspection: true } })).id;
    equipmentId = (await t.prisma.equipment.create({ data: { projectId, code: uniq('TB'), name: 'Vận thăng giả lập', requiresInspection: true } })).id;
    await t.prisma.equipmentInspection.create({
      data: { projectId, equipmentId, inspectionType: 'Định kỳ', certificateNumber: 'GL-001', inspectorName: 'Đơn vị kiểm định giả lập', inspectedDate: d('2025-01-01'), expiryDate: d('2025-12-31') },
    });
    // Phân tích rủi ro đã duyệt (M23-3) cho loại việc cần phân tích.
    const hazardId = (await t.prisma.hazard.create({ data: { code: uniq('MN'), name: 'Ngã cao (giả lập)', group: 'NGA_CAO' } })).id;
    const j = await call('post', engineer, `/du-an/${projectId}/an-toan/phan-tich-rui-ro`, {
      loaiViecId: workTypeId, moTa: 'Làm việc trên cao (giả lập)', tuNgay: '2026-01-01', denNgay: '2099-12-31',
      cacBuoc: [{ buoc: 'Lắp sàn công tác', moiNguyIds: [hazardId], khaNangTruoc: 3, hauQuaTruoc: 3, bienPhap: ['Dây an toàn'], khaNangSau: 1, hauQuaSau: 2 }],
    }, 201);
    await call('post', engineer, `/an-toan/phan-tich-rui-ro/${j.id}/gui-duyet`, {}, 201);
    await call('post', officer, `/an-toan/phan-tich-rui-ro/${j.id}/duyet`, {}, 201);
    jhaId = j.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('TC M23 số 5 — thiếu phân tích đã duyệt (cấu hình bật) không chuyển CHO_CAP; vượt thời hạn tối đa bị từ chối; phân tích hết hiệu lực không chọn được', async () => {
    const draft = await call('post', engineer, `/du-an/${projectId}/an-toan/giay-phep`, body({ phanTichId: null }), 201);
    expect(draft).toMatchObject({ trangThai: 'NHAP', suaDuoc: true });
    expect(draft.so).toMatch(/^GP-\d{4}$/);
    const err = await call('post', engineer, `/an-toan/giay-phep/${draft.id}/gui`, {}, 400);
    expect(err.loi[0]).toMatch(/cần phân tích rủi ro đã duyệt còn hiệu lực/);
    // Phân tích chưa duyệt cũng không đủ.
    const pending = await call('post', engineer, `/du-an/${projectId}/an-toan/phan-tich-rui-ro`, { loaiViecId: workTypeId, moTa: 'Bản nháp (giả lập)', tuNgay: '2026-01-01', denNgay: '2099-12-31' }, 201);
    await call('put', engineer, `/an-toan/giay-phep/${draft.id}`, body({ phanTichId: pending.id }), 200);
    await call('post', engineer, `/an-toan/giay-phep/${draft.id}/gui`, {}, 400);
    // Phân tích đã hết hiệu lực không chọn được khi lập giấy phép (docs/56 mục 4.2).
    await t.prisma.jobHazardAnalysis.update({ where: { id: pending.id }, data: { status: 'HET_HIEU_LUC' } });
    const expired = await call('put', engineer, `/an-toan/giay-phep/${draft.id}`, body({ phanTichId: pending.id }), 400);
    expect(expired.loi).toContain('Phân tích rủi ro đã hết hiệu lực hoặc bị trả lại, không chọn được.');
    // Vượt thời hạn tối đa 8 giờ của loại việc.
    const tooLong = await call('post', engineer, `/du-an/${projectId}/an-toan/giay-phep`, body({ denGio: new Date(now().getTime() + 8 * H).toISOString() }), 400);
    expect(tooLong.loi).toContain('Hiệu lực vượt thời hạn tối đa 8 giờ của loại việc này.');
    // Có phân tích đã duyệt thì gửi được; loại việc không cần phân tích thì không bắt buộc.
    await call('put', engineer, `/an-toan/giay-phep/${draft.id}`, body(), 200);
    expect((await call('post', engineer, `/an-toan/giay-phep/${draft.id}/gui`, {}, 201)).trangThai).toBe('CHO_CAP');
    await call('put', engineer, `/an-toan/giay-phep/${draft.id}`, body(), 409); // đã gửi thì không sửa
    const simple = await createAndSubmit({ loaiViecId: simpleTypeId, phanTichId: null, viTri: 'Bãi gia công (giả lập)' });
    expect(simple.trangThai).toBe('CHO_CAP');
    // Tắt cấu hình (368 tắt được) thì không bắt buộc — kiểm bằng cấu hình lưu, trả lại sau.
    await t.prisma.appSetting.upsert({ where: { key: 'anToan' }, create: { key: 'anToan', value: { giayPhepCanPhanTichDaDuyet: false } }, update: { value: { giayPhepCanPhanTichDaDuyet: false } } });
    try {
      const noJha = await createAndSubmit({ phanTichId: null, viTri: 'Trụ T2 — tắt cấu hình (giả lập)' });
      expect(noJha.trangThai).toBe('CHO_CAP');
    } finally {
      await t.prisma.appSetting.delete({ where: { key: 'anToan' } });
    }
  });

  it('TC M23 số 6 — kiểm khi cấp PL-67, PL-54, PL-11, PL-08, PL-68 chỉ cảnh báo; cấp được khi "Đã xem cảnh báo" kèm lý do; LegalCheckResult có mã và phiên bản', async () => {
    const stop = await call('post', chief, `/du-an/${projectId}/lenh-dung`, { hangMucId: bridgeId, lyDo: 'Sạt lở mái taluy (giả lập)', dieuKienThiCongLai: 'Gia cố mái (giả lập)' }, 201);
    const p = await createAndSubmit({
      congNhanIds: [newWorkerId], may: [{ mayId: machineId, nguoiVanHanhId: operatorId }], thietBiIds: [equipmentId],
      kiemTraTruoc: [{ muc: 'Lan can tạm', ketQua: 'DAT' }, { muc: 'Lưới chống rơi', ketQua: 'KHONG_DAT', ghiChu: 'Rách một góc' }],
    });
    const preview = await call('get', officer, `/an-toan/giay-phep/${p.id}/kiem-tra-cap`, undefined, 200);
    const codes = preview.canhBao.map((c: { ma: string }) => c.ma);
    for (const code of ['PL-67', 'PL-54', 'PL-11', 'PL-08', 'PL-68', 'KIEM_TRA_TRUOC']) expect(codes).toContain(code);
    expect(preview.canhBao.find((c: { noiDung: string }) => /lệnh dừng thi công/.test(c.noiDung))).toMatchObject({ ma: 'PL-08', mau: 'DO' });
    expect(preview.canhBao.find((c: { ma: string }) => c.ma === 'PL-11').noiDung).toMatch(/Vận thăng giả lập.*hết hạn/);
    // Không chặn pháp lý: chưa xác nhận đã xem thì máy chủ yêu cầu xác nhận kèm lý do; người đề nghị không tự cấp; giám đốc dự án không có quyền cấp.
    const needAck = await call('post', officer, `/an-toan/giay-phep/${p.id}/cap`, {}, 400);
    expect(needAck).toMatchObject({ canXacNhan: true });
    await call('post', officer, `/an-toan/giay-phep/${p.id}/cap`, { daXemCanhBao: true, lyDo: ' ' }, 400);
    await call('post', director, `/an-toan/giay-phep/${p.id}/cap`, { daXemCanhBao: true, lyDo: 'x' }, 403);
    await call('post', outsider, `/an-toan/giay-phep/${p.id}/cap`, { daXemCanhBao: true, lyDo: 'x' }, 404);
    const issued = await call('post', officer, `/an-toan/giay-phep/${p.id}/cap`, { daXemCanhBao: true, lyDo: 'Đã bố trí người hướng dẫn kèm, thay lưới trước khi làm (giả lập)' }, 201);
    expect(issued).toMatchObject({ trangThai: 'DA_CAP', nguoiCapId: officer.id, lyDoVanCap: 'Đã bố trí người hướng dẫn kèm, thay lưới trước khi làm (giả lập)' });
    expect(issued.canhBaoKhiCap.canhBao.length).toBeGreaterThanOrEqual(6);

    const results = await t.prisma.legalCheckResult.findMany({ where: { entityType: 'WorkPermit', entityId: p.id } });
    const rules = await t.prisma.legalRule.findMany({ where: { code: { in: [PL67_CODE, PL54_CODE, PL11_CODE, PL08_SAFETY_CODE, PL68_CODE] }, supersededAt: null } });
    expect(rules).toHaveLength(5);
    for (const r of rules) {
      expect(r.action).toBe('CANH_BAO');
      const mine = results.filter((x) => x.ruleCode === r.code);
      expect(mine.length, r.code).toBeGreaterThan(0);
      expect(mine.every((x) => x.ruleVersion === r.version && x.ruleId === r.id)).toBe(true);
      expect(mine.some((x) => x.outcome === 'CANH_BAO'), r.code).toBe(true);
      expect(mine.some((x) => x.outcome === 'CHAN')).toBe(false);
    }
    const detail = await call('get', engineer, `/an-toan/giay-phep/${p.id}`, undefined, 200);
    expect(detail.kiemTraPhapLy.map((k: { maQuyTac: string }) => k.maQuyTac)).toEqual(expect.arrayContaining([PL67_CODE, PL54_CODE, PL11_CODE, PL08_SAFETY_CODE, PL68_CODE]));
    // Lệnh dừng đang hiệu lực lúc cấp đã được cảnh báo đỏ: không làm giấy phép tạm dừng ngay sau khi cấp.
    expect((await call('get', officer, `/an-toan/giay-phep/${p.id}`, undefined, 200)).trangThai).toBe('DA_CAP');
    await call('post', chief, `/lenh-dung/${stop.id}/cho-thi-cong-lai`, { chungCu: 'Đã gia cố mái (giả lập)' }, 201);

    // Cố bật CHAN khi chưa PHAP_CHE_XAC_NHAN bị ràng buộc cơ sở dữ liệu từ chối.
    const pl08 = rules.find((r) => r.code === PL08_SAFETY_CODE)!;
    await expect(t.prisma.legalRule.update({ where: { id: pl08.id }, data: { action: 'CHAN' } })).rejects.toThrow();
    expect((await t.prisma.legalRule.findUniqueOrThrow({ where: { id: pl08.id } })).action).toBe('CANH_BAO');
  });

  it('PL-68 không cảnh báo khi người cấp là người phụ trách an toàn của dự án; không có cảnh báo thì cấp không cần xác nhận; chồng giờ cùng vị trí thì cảnh báo', async () => {
    await t.prisma.keyPersonnel.create({ data: { projectId, personName: 'Cán bộ an toàn giả lập', role: 'PHU_TRACH_AN_TOAN', userId: officer.id } });
    const place = `Bãi gia công ${uniq('V')} (giả lập)`;
    const a = await createAndSubmit({ loaiViecId: simpleTypeId, phanTichId: null, viTri: place, hangMucId: roadId });
    const clean = await call('post', officer, `/an-toan/giay-phep/${a.id}/cap`, {}, 201);
    expect(clean.trangThai).toBe('DA_CAP');
    expect(clean.canhBaoKhiCap.canhBao).toEqual([]);
    const b = await createAndSubmit({ loaiViecId: simpleTypeId, phanTichId: null, viTri: place.toUpperCase(), hangMucId: roadId });
    const preview = await call('get', chief, `/an-toan/giay-phep/${b.id}/kiem-tra-cap`, undefined, 200);
    expect(preview.canhBao).toEqual([expect.objectContaining({ ma: 'CHONG_GIO', noiDung: expect.stringContaining(a.so) })]);
    // Loại việc nghiêm ngặt: người cấp là người phụ trách an toàn → PL-68 đạt.
    const strict = await createAndSubmit({ viTri: `Trụ T2 ${uniq('V')} (giả lập)` });
    const sp = await call('get', officer, `/an-toan/giay-phep/${strict.id}/kiem-tra-cap`, undefined, 200);
    expect(sp.canhBao.map((c: { ma: string }) => c.ma)).not.toContain('PL-68');
    expect(sp.ketQuaPhapLy.find((k: { maQuyTac: string }) => k.maQuyTac === PL68_CODE)).toMatchObject({ ketQua: 'DAT' });
    const sc = await call('get', chief, `/an-toan/giay-phep/${strict.id}/kiem-tra-cap`, undefined, 200);
    expect(sc.canhBao.map((c: { ma: string }) => c.ma)).toContain('PL-68');
  });

  it('TC M23 số 5 — lệnh dừng mới phủ hạng mục chuyển TAM_DUNG (hạng mục khác không); mở lại cần lý do của người cấp', async () => {
    const onPier = await createAndSubmit({ loaiViecId: simpleTypeId, phanTichId: null, viTri: `Trụ T2 ${uniq('V')} (giả lập)`, hangMucId: pierId });
    const onRoad = await createAndSubmit({ loaiViecId: simpleTypeId, phanTichId: null, viTri: `Nền đường ${uniq('V')} (giả lập)`, hangMucId: roadId });
    for (const p of [onPier, onRoad]) await call('post', chief, `/an-toan/giay-phep/${p.id}/cap`, { daXemCanhBao: true, lyDo: 'Đã xem (giả lập)' }, 201);
    // Lệnh dừng ở hạng mục cha (cầu) phủ trụ T2.
    const stop = await call('post', chief, `/du-an/${projectId}/lenh-dung`, { hangMucId: bridgeId, lyDo: 'Nứt dầm tạm (giả lập)', dieuKienThiCongLai: 'Kiểm định dầm (giả lập)' }, 201);
    const paused = await call('get', engineer, `/an-toan/giay-phep/${onPier.id}`, undefined, 200);
    expect(paused).toMatchObject({ trangThai: 'TAM_DUNG' });
    expect(paused.lyDoTamDung).toMatch(/Nứt dầm tạm \(giả lập\)/);
    expect((await call('get', engineer, `/an-toan/giay-phep/${onRoad.id}`, undefined, 200)).trangThai).toBe('DA_CAP');
    await call('post', officer, `/an-toan/giay-phep/${onPier.id}/mo-lai`, { lyDo: '' }, 400);
    await call('post', engineer, `/an-toan/giay-phep/${onPier.id}/mo-lai`, { lyDo: 'x' }, 403);
    const reopened = await call('post', officer, `/an-toan/giay-phep/${onPier.id}/mo-lai`, { lyDo: 'Đã có biện pháp riêng cho trụ T2 (giả lập)' }, 201);
    expect(reopened).toMatchObject({ trangThai: 'DA_CAP', lyDoMoLai: 'Đã có biện pháp riêng cho trụ T2 (giả lập)' });
    expect(reopened.canhBao[0]).toMatch(/vẫn có lệnh dừng/);
    // Chính lệnh đó không làm tạm dừng lại; tiến trình nền cũng vậy.
    await runPermitJobs(t.prisma, new Date());
    expect((await call('get', engineer, `/an-toan/giay-phep/${onPier.id}`, undefined, 200)).trangThai).toBe('DA_CAP');
    await call('post', chief, `/lenh-dung/${stop.id}/cho-thi-cong-lai`, { chungCu: 'Đã xử lý (giả lập)' }, 201);
    // Lệnh dừng toàn dự án (không hạng mục) phủ mọi giấy phép đang cấp.
    const all = await call('post', chief, `/du-an/${projectId}/lenh-dung`, { lyDo: 'Bão (giả lập)', dieuKienThiCongLai: 'Hết bão (giả lập)' }, 201);
    expect((await call('get', engineer, `/an-toan/giay-phep/${onRoad.id}`, undefined, 200)).trangThai).toBe('TAM_DUNG');
    await call('post', chief, `/lenh-dung/${all.id}/cho-thi-cong-lai`, { chungCu: 'Hết bão (giả lập)' }, 201);
  });

  it('TC M23 số 5 — gia hạn không sửa giờ gốc; quá giờ chuyển HET_HAN và có nhắc AN_TOAN; đóng cần xác nhận hiện trường an toàn', async () => {
    const p = await createAndSubmit({ loaiViecId: simpleTypeId, phanTichId: null, viTri: `Xưởng ${uniq('V')} (giả lập)` });
    const issued = await call('post', officer, `/an-toan/giay-phep/${p.id}/cap`, { daXemCanhBao: true, lyDo: 'Đã xem (giả lập)' }, 201);
    const originalTo = issued.denGio;
    const tooFar = new Date(new Date(issued.hieuLucDen).getTime() + 13 * H).toISOString();
    expect((await call('post', officer, `/an-toan/giay-phep/${p.id}/gia-han`, { denGio: tooFar, lyDo: 'Thêm giờ (giả lập)' }, 400)).message).toMatch(/không quá 12 giờ/);
    const newTo = new Date(new Date(issued.hieuLucDen).getTime() + 2 * H).toISOString();
    await call('post', engineer, `/an-toan/giay-phep/${p.id}/gia-han`, { denGio: newTo, lyDo: 'x' }, 403);
    const extended = await call('post', officer, `/an-toan/giay-phep/${p.id}/gia-han`, { denGio: newTo, lyDo: 'Đổ bê tông kéo dài (giả lập)' }, 201);
    expect(extended.denGio).toBe(originalTo); // giờ gốc giữ nguyên
    expect(extended.hieuLucDen).toBe(newTo);
    expect(extended.giaHan).toEqual([expect.objectContaining({ tuGio: originalTo, denGio: newTo, lyDo: 'Đổ bê tông kéo dài (giả lập)', nguoiDuyetId: officer.id })]);
    expect((await t.prisma.workPermit.findUniqueOrThrow({ where: { id: p.id } })).validTo.toISOString()).toBe(originalTo);

    // Chưa quá giờ gia hạn thì chưa hết hạn; quá giờ (giả lập đồng hồ) thì HET_HAN.
    expect(await expirePermits(t.prisma, new Date(new Date(originalTo).getTime() + H))).not.toContainEqual(expect.objectContaining({ id: p.id }));
    const later = new Date(new Date(newTo).getTime() + 60_000);
    expect(await expirePermits(t.prisma, later)).toContainEqual(expect.objectContaining({ id: p.id }));
    const row = await t.prisma.workPermit.findUniqueOrThrow({ where: { id: p.id } });
    expect(row).toMatchObject({ status: 'HET_HAN' });
    const me = (await loadUserContext(t.prisma, officer.id))!;
    const reminders = (await safetyReminders(t.prisma, me, later, DEFAULT_SAFETY_CONFIG)).filter((i) => i.id === p.id);
    expect(reminders).toEqual([expect.objectContaining({ loai: 'AN_TOAN', khoaId: `giay-phep-het-han:${p.id}`, muc: { kind: 'QUA_HAN', daysLeft: 0 } })]);
    const supervisorMe = (await loadUserContext(t.prisma, engineer.id))!;
    expect((await safetyReminders(t.prisma, supervisorMe, later, DEFAULT_SAFETY_CONFIG)).some((i) => i.id === p.id)).toBe(true);
    const outsiderMe = (await loadUserContext(t.prisma, outsider.id))!;
    expect((await safetyReminders(t.prisma, outsiderMe, later, DEFAULT_SAFETY_CONFIG)).some((i) => i.id === p.id)).toBe(false);
    await call('post', officer, `/an-toan/giay-phep/${p.id}/mo-lai`, { lyDo: 'x' }, 409);

    // Đóng: chỉ người giám sát tại chỗ hoặc người cấp; phải xác nhận hiện trường an toàn.
    await call('post', chief, `/an-toan/giay-phep/${p.id}/dong`, { hienTruongAnToan: true }, 403);
    await call('post', engineer, `/an-toan/giay-phep/${p.id}/dong`, { hienTruongAnToan: false }, 400);
    const closed = await call('post', engineer, `/an-toan/giay-phep/${p.id}/dong`, { hienTruongAnToan: true, ghiChu: 'Đã thu dọn (giả lập)' }, 201);
    expect(closed).toMatchObject({ trangThai: 'DONG', hienTruongAnToan: true, nguoiDongId: engineer.id });
    expect((await safetyReminders(t.prisma, me, later, DEFAULT_SAFETY_CONFIG)).some((i) => i.id === p.id)).toBe(false);
  });

  it('từ chối có lý do, hủy của người đề nghị, tạm dừng tay; buổi họp đầu ca chỉ nhận giấy phép, phân tích của chính dự án', async () => {
    const p = await createAndSubmit({ loaiViecId: simpleTypeId, phanTichId: null, viTri: `Kho ${uniq('V')} (giả lập)` });
    await call('post', officer, `/an-toan/giay-phep/${p.id}/tu-choi`, {}, 400);
    expect(await call('post', officer, `/an-toan/giay-phep/${p.id}/tu-choi`, { lyDo: 'Thiếu người giám sát (giả lập)' }, 201)).toMatchObject({ trangThai: 'TU_CHOI', lyDoTuChoi: 'Thiếu người giám sát (giả lập)' });
    await call('post', officer, `/an-toan/giay-phep/${p.id}/cap`, { daXemCanhBao: true, lyDo: 'x' }, 409);
    const q = await createAndSubmit({ loaiViecId: simpleTypeId, phanTichId: null, viTri: `Kho ${uniq('V')} (giả lập)` });
    await call('post', officer, `/an-toan/giay-phep/${q.id}/huy`, {}, 403);
    expect((await call('post', engineer, `/an-toan/giay-phep/${q.id}/huy`, {}, 201)).trangThai).toBe('HUY');
    const r = await createAndSubmit({ loaiViecId: simpleTypeId, phanTichId: null, viTri: `Kho ${uniq('V')} (giả lập)` });
    await call('post', officer, `/an-toan/giay-phep/${r.id}/cap`, { daXemCanhBao: true, lyDo: 'Đã xem (giả lập)' }, 201);
    expect(await call('post', officer, `/an-toan/giay-phep/${r.id}/tam-dung`, { lyDo: 'Mưa to (giả lập)' }, 201)).toMatchObject({ trangThai: 'TAM_DUNG', lyDoTamDung: 'Mưa to (giả lập)' });
    // Phạm vi: người dự án khác không thấy danh sách, chi tiết.
    await call('get', outsider, `/du-an/${projectId}/an-toan/giay-phep`, undefined, 404);
    await call('get', outsider, `/an-toan/giay-phep/${r.id}`, undefined, 404);
    expect((await call('get', director, `/du-an/${projectId}/an-toan/giay-phep`, undefined, 200)).map((x: { id: string }) => x.id)).toContain(r.id);

    // Buổi họp đầu ca: giấy phép, phân tích liên quan phải thuộc dự án (kiểm tồn tại).
    const otherPermitId = (await t.prisma.workPermit.create({
      data: { projectId: otherProjectId, seq: 1, number: 'GP-0001', workTypeId: simpleTypeId, location: 'Nơi khác (giả lập)', validFrom: plus(0, now()), validTo: plus(2, now()), createdById: outsider.id },
    })).id;
    const brief = (ids: string[]) => ({ khoaDongBo: uniq('hat-gp'), ngay: '2026-12-04', ca: 'CA_NGAY', giayPhepIds: ids, phanTichIds: [jhaId], nguoiDu: [] });
    await call('post', engineer, `/du-an/${projectId}/an-toan/hop-dau-ca`, brief([otherPermitId]), 400);
    const ok = await call('post', engineer, `/du-an/${projectId}/an-toan/hop-dau-ca`, brief([r.id]), 201);
    expect(ok).toMatchObject({ giayPhepIds: [r.id], phanTichIds: [jhaId] });
  });
});
