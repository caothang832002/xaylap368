// M13-2 (docs/49 mục 3.2, 4.1–4.4, 4.12): thẻ chấm công theo tổ – ngày – ca. Bài kiểm thử bắt buộc 1 (khóa đồng bộ, một thẻ hiệu lực,
// đính chính), 2 (phân bổ lệch, trùng ca hai dự án), 3 (người lập không tự duyệt, đội trưởng chỉ tổ mình, người ngoài không thấy),
// 5 (PL-52: ngưỡng trống thì không cảnh báo; có ngưỡng thì cảnh báo, vẫn duyệt được; luôn CANH_BAO). Quy đổi công, nhắc CHAM_CONG.
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { INITIAL_RULES } from '../../app/server/src/legal/initial-rules.js';
import { hoursText, overtimeBreaches, overtimeLimitsOf, PL52_RULE_CODE, sheetProblems, workdays } from '../../app/server/src/labor/timesheet-calc.js';
import { monthRange } from '../../app/server/src/labor/timesheet-report.controller.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('M13-2: hàm thuần của thẻ chấm công', () => {
  const name = (id: string) => ({ a: 'Công nhân A', b: 'Công nhân B', c: 'Công nhân C' })[id] ?? id;

  it('bài 2: tổng phân bổ lệch giờ đã chấm, vắng mà có giờ, vượt mức một ca, phân bổ cho người không có trên thẻ — mỗi lỗi một câu có tên người', () => {
    const problems = sheetProblems(
      [
        { workerId: 'a', attendance: 'CO_MAT', regularMinutes: 480, overtimeMinutes: 60 },
        { workerId: 'b', attendance: 'NGHI_OM', regularMinutes: 240, overtimeMinutes: 0 },
      ],
      [
        { workerId: 'a', regularMinutes: 300, overtimeMinutes: 60 },
        { workerId: 'a', regularMinutes: 150, overtimeMinutes: 0 },
        { workerId: 'b', regularMinutes: 240, overtimeMinutes: 0 },
        { workerId: 'c', regularMinutes: 60, overtimeMinutes: 0 },
      ],
      500,
      name,
    );
    expect(problems).toEqual([
      'Công nhân A: 9 giờ trong một ca, vượt mức tối đa 8,33 giờ (cấu hình chấm công).',
      'Công nhân A: đã phân bổ 7,5 giờ thường cho các dòng công việc, khác 8 giờ thường đã chấm.',
      'Công nhân B: vắng mặt nhưng có giờ công.',
      'Công nhân C: có phân bổ giờ công nhưng không có trong danh sách công nhân của thẻ.',
    ]);
    expect(sheetProblems([{ workerId: 'a', attendance: 'CO_MAT', regularMinutes: 480, overtimeMinutes: 0 }], [{ workerId: 'a', regularMinutes: 480, overtimeMinutes: 0 }], 1440, name)).toEqual([]);
  });

  it('quy đổi công: phút ÷ phút một công, 4 chữ số lẻ, làm tròn nửa lên một lần; giờ hiển thị dùng dấu phẩy', () => {
    expect([workdays(480, 480), workdays(450, 480), workdays(160, 480), workdays(0, 480)]).toEqual(['1.0000', '0.9375', '0.3333', '0.0000']);
    expect(workdays(500, 480)).toBe('1.0417');
    expect([hoursText(450), hoursText(480), hoursText(15)]).toEqual(['7,5', '8', '0,25']);
  });

  it('bài 5 (PL-52): ngưỡng trống thì không đánh giá; chỉ so với ngưỡng đã nhập (giờ), theo ngày, tháng, năm', () => {
    const seed = INITIAL_RULES.find((r) => r.code === PL52_RULE_CODE)!;
    expect(seed).toMatchObject({ legalStatus: 'CHUA_DOI_CHIEU', params: { gioiHanGioNgay: null, gioiHanGioThang: null, gioiHanGioNam: null } });
    expect(overtimeLimitsOf(seed.params)).toEqual({ gioiHanGioNgay: null, gioiHanGioThang: null, gioiHanGioNam: null });
    expect(overtimeLimitsOf({ gioiHanGioNgay: 'bốn', gioiHanGioThang: -1, gioiHanGioNam: 0 })).toEqual({ gioiHanGioNgay: null, gioiHanGioThang: null, gioiHanGioNam: null });
    const limits = overtimeLimitsOf({ gioiHanGioNgay: 4, gioiHanGioThang: 40 });
    expect(overtimeBreaches({ day: 240, month: 2400, year: 9000 }, limits)).toEqual([]);
    expect(overtimeBreaches({ day: 270, month: 2430, year: 9000 }, limits)).toEqual(['4,5 giờ làm thêm trong ngày, vượt ngưỡng 4 giờ', '40,5 giờ làm thêm trong tháng, vượt ngưỡng 40 giờ']);
  });
});

describe('M13-3: tháng của bảng công', () => {
  it('tháng dạng YYYY-MM ra đủ ngày (tháng 2 năm thường 28 ngày); sai dạng thì báo lỗi tiếng Việt', () => {
    const feb = monthRange('2026-02');
    expect(feb.days).toHaveLength(28);
    expect([feb.days[0], feb.days.at(-1), feb.to.toISOString().slice(0, 10)]).toEqual(['2026-02-01', '2026-02-28', '2026-03-01']);
    expect(monthRange('2028-02').days).toHaveLength(29);
    expect(() => monthRange('2026-13')).toThrow('Tháng phải có dạng YYYY-MM.');
    expect(() => monthRange(undefined)).toThrow('Tháng phải có dạng YYYY-MM.');
  });
});

describe.skipIf(!hasDatabase)('M13-2: thẻ chấm công qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let chief: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let foreman: TestUser;
  let otherChief: TestUser;
  let otherDirector: TestUser;
  let outsider: TestUser;
  let wbsId: string;

  /** Nhật ký truy cập ghi sau khi trả lời xong: chờ một chút cho đủ số dòng. */
  const waitForAccessLog = async (count: () => Promise<number>, expected: number) => {
    for (let i = 0; i < 40 && (await count()) < expected; i += 1) await new Promise((r) => setTimeout(r, 25));
    expect(await count()).toBe(expected);
  };
  const post = async (user: TestUser, url: string, body: object, status = 201) => {
    const res = await api(t.app, user).post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const newWorker = async (fullName: string) => (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName, trade: 'Thợ sắt', kind: 'BIEN_CHE' } })).id;
  const newCrew = async (leaderUserId: string | null = null) => (await t.prisma.crew.create({ data: { code: uniq('TO'), name: `Tổ ${uniq('gl')}`, kind: 'CUA_368', costMode: 'THEO_CONG', leaderUserId } })).id;
  /** Thẻ một người, phân bổ đủ giờ vào một hạng mục. */
  const sheetBody = (crewId: string, workerId: string, ngay: string, extra: { phutThuong?: number; phutLamThem?: number; ca?: string; khoaDongBo?: string } = {}) => {
    const regular = extra.phutThuong ?? 480;
    const overtime = extra.phutLamThem ?? 0;
    return {
      khoaDongBo: extra.khoaDongBo ?? uniq('khoa-cham-cong'), ngay, ca: extra.ca ?? 'CA_NGAY', toDoiId: crewId,
      congNhan: [{ congNhanId: workerId, coMat: 'CO_MAT', gioVao: '07:00', gioRa: '17:00', phutThuong: regular, phutLamThem: overtime }],
      phanBo: [{ congNhanId: workerId, hangMucId: wbsId, moTa: 'Buộc cốt thép (giả lập)', phutThuong: regular, phutLamThem: overtime }],
      khoiLuong: [{ hangMucId: wbsId, khoiLuong: '1,25', donVi: 'tấn' }],
    };
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma);
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    foreman = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    otherChief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    otherDirector = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: otherProjectId }]);
    outsider = otherChief;
    wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('HM'), name: 'Trụ T1 giả lập', kind: 'TRU' } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('bài 1: gửi lại cùng khóa đồng bộ không tạo thẻ trùng; một dự án, ngày, ca, tổ chỉ một thẻ; đã duyệt không sửa; đính chính tạo thẻ mới, duyệt lại; quy đổi công khi duyệt', async () => {
    const crewId = await newCrew();
    const worker = await newWorker('Phạm Văn Giả');
    const body = sheetBody(crewId, worker, '2026-11-02', { phutThuong: 450 });
    const first = await post(engineer, `/du-an/${projectId}/cham-cong`, body);
    expect(first).toMatchObject({ daCo: false, trangThai: 'NHAP', ngay: '2026-11-02', loi: [], khoiLuong: [{ khoiLuong: '1.2500', donVi: 'tấn' }] });
    const again = await post(engineer, `/du-an/${projectId}/cham-cong`, body);
    expect(again).toMatchObject({ id: first.id, daCo: true });
    expect(await t.prisma.timesheet.count({ where: { projectId, crewId } })).toBe(1);
    const dup = await post(chief, `/du-an/${projectId}/cham-cong`, { ...body, khoaDongBo: uniq('khac') }, 409);
    expect(dup.theDaCoId).toBe(first.id);
    await api(t.app, chief).post(`/cham-cong/${first.id}/duyet`).expect(409); // chưa gửi
    await post(engineer, `/cham-cong/${first.id}/gui-duyet`, {});
    const approved = await post(chief, `/cham-cong/${first.id}/duyet`, {});
    expect(approved).toMatchObject({ trangThai: 'DA_DUYET', congDaChot: true, phutMotCong: 480, congNhan: [{ phutThuong: 450, congThuong: '0.9375', congLamThem: '0.0000' }] });
    await api(t.app, engineer).put(`/cham-cong/${first.id}`, { congNhan: [] }).expect(409);
    await api(t.app, engineer).post(`/cham-cong/${first.id}/dinh-chinh`, { ...sheetBody(crewId, worker, '2026-11-02'), lyDo: '' }).expect(400); // phải có lý do
    const correction = await post(engineer, `/cham-cong/${first.id}/dinh-chinh`, { ...sheetBody(crewId, worker, '2026-11-02', { phutThuong: 480 }), lyDo: 'Chấm thiếu nửa giờ (giả lập)' });
    expect(correction).toMatchObject({ trangThai: 'CHO_DUYET', dinhChinhChoId: first.id, lyDoDinhChinh: 'Chấm thiếu nửa giờ (giả lập)', ngay: '2026-11-02' });
    await post(engineer, `/cham-cong/${first.id}/dinh-chinh`, { ...sheetBody(crewId, worker, '2026-11-02'), lyDo: 'Lần hai' }, 409); // đang có bản chờ
    expect((await api(t.app, chief).get(`/cham-cong/${first.id}`).expect(200)).body).toMatchObject({ conHieuLuc: true, dinhChinhBoi: [{ id: correction.id }] });
    await post(chief, `/cham-cong/${correction.id}/duyet`, {});
    expect((await api(t.app, chief).get(`/cham-cong/${first.id}`).expect(200)).body).toMatchObject({ trangThai: 'DA_DUYET', conHieuLuc: false, congNhan: [{ congThuong: '0.9375' }] });
    expect((await api(t.app, chief).get(`/cham-cong/${correction.id}`).expect(200)).body).toMatchObject({ conHieuLuc: true, congNhan: [{ congThuong: '1.0000' }] });
    const list = (await api(t.app, director).get(`/du-an/${projectId}/cham-cong?toDoiId=${crewId}`).expect(200)).body as { id: string; conHieuLuc: boolean; laDinhChinh: boolean }[];
    expect(list.map((r) => [r.id, r.laDinhChinh, r.conHieuLuc]).sort()).toEqual([[correction.id, true, true], [first.id, false, false]].sort());
    await post(engineer, `/du-an/${projectId}/cham-cong`, { ...body, khoaDongBo: uniq('tuong-lai'), ngay: '2099-01-01' }, 400); // ngày chưa đến
  });

  it('bài 2: phân bổ lệch tổng giờ thì không gửi được, báo theo dòng bằng tiếng Việt; cùng công nhân có giờ ở thẻ cùng ngày cùng ca của dự án khác bị chặn, khác ca thì được', async () => {
    const crewId = await newCrew();
    const worker = await newWorker('Hoàng Thị Giả');
    const body = sheetBody(crewId, worker, '2026-11-03');
    const draft = await post(engineer, `/du-an/${projectId}/cham-cong`, { ...body, phanBo: [{ ...body.phanBo[0], phutThuong: 420 }] });
    expect(draft.loi).toEqual(['Hoàng Thị Giả: đã phân bổ 7 giờ thường cho các dòng công việc, khác 8 giờ thường đã chấm.']);
    const refused = await post(engineer, `/cham-cong/${draft.id}/gui-duyet`, {}, 400);
    expect(refused.chiTiet).toEqual(draft.loi);
    // Vắng mà có giờ cũng bị chặn.
    await api(t.app, engineer).put(`/cham-cong/${draft.id}`, { ...body, congNhan: [{ ...body.congNhan[0], coMat: 'VANG_CO_PHEP' }] }).expect(200);
    expect(JSON.stringify((await post(engineer, `/cham-cong/${draft.id}/gui-duyet`, {}, 400)).chiTiet)).toMatch(/vắng mặt nhưng có giờ công/);
    await api(t.app, engineer).put(`/cham-cong/${draft.id}`, body).expect(200);
    // Dự án khác đã duyệt thẻ có cùng công nhân, cùng ngày, cùng ca → bị chặn (kể cả khác dự án).
    const otherCrew = await newCrew();
    const otherWbs = (await t.prisma.wbsNode.create({ data: { projectId: otherProjectId, code: uniq('HM'), name: 'Mố giả lập', kind: 'MO' } })).id;
    const elsewhere = { ...body, khoaDongBo: uniq('khac-du-an'), toDoiId: otherCrew, phanBo: [{ ...body.phanBo[0], hangMucId: otherWbs }], khoiLuong: [] };
    const foreign = await post(otherChief, `/du-an/${otherProjectId}/cham-cong`, elsewhere);
    await post(otherChief, `/cham-cong/${foreign.id}/gui-duyet`, {});
    await post(otherDirector, `/cham-cong/${foreign.id}/duyet`, {});
    const clash = await post(engineer, `/cham-cong/${draft.id}/gui-duyet`, {}, 400);
    expect(clash.chiTiet).toEqual(['Hoàng Thị Giả: đã có giờ ở một thẻ chấm công khác cùng ngày 03/11/2026, cùng ca (có thể ở dự án khác).']);
    // Ca đêm cùng ngày thì không trùng.
    const night = await post(engineer, `/du-an/${projectId}/cham-cong`, sheetBody(crewId, worker, '2026-11-03', { ca: 'CA_DEM' }));
    expect((await post(engineer, `/cham-cong/${night.id}/gui-duyet`, {})).trangThai).toBe('CHO_DUYET');
    // Hai bản trong cùng thẻ: công nhân lặp bị chặn ngay khi lưu.
    await post(engineer, `/du-an/${projectId}/cham-cong`, { ...sheetBody(await newCrew(), worker, '2026-11-04'), congNhan: [body.congNhan[0], body.congNhan[0]] }, 400);
  });

  it('bài 3: người lập không tự duyệt; đội trưởng chỉ lập thẻ cho tổ mình phụ trách và chỉ thấy thẻ của mình, tổ mình; người ngoài dự án không thấy thẻ', async () => {
    const ownCrew = await newCrew(foreman.id);
    const otherCrew = await newCrew();
    const worker = await newWorker('Đỗ Văn Giả');
    await post(foreman, `/du-an/${projectId}/cham-cong`, sheetBody(otherCrew, worker, '2026-11-05'), 403);
    const mine = await post(foreman, `/du-an/${projectId}/cham-cong`, sheetBody(ownCrew, worker, '2026-11-05'));
    await post(foreman, `/cham-cong/${mine.id}/gui-duyet`, {});
    await api(t.app, foreman).post(`/cham-cong/${mine.id}/duyet`).expect(403); // đội trưởng không có quyền duyệt
    // Chỉ huy trưởng lập thẻ cho tổ khác (được, vì có quyền lập qua vai trò chỉ huy trưởng) nhưng không tự duyệt thẻ mình lập.
    const byChief = await post(chief, `/du-an/${projectId}/cham-cong`, sheetBody(otherCrew, await newWorker('Vũ Thị Giả'), '2026-11-05'));
    await post(chief, `/cham-cong/${byChief.id}/gui-duyet`, {});
    const self = await post(chief, `/cham-cong/${byChief.id}/duyet`, {}, 403);
    expect(self.message).toMatch(/IAM-02/);
    await post(director, `/cham-cong/${byChief.id}/duyet`, {});
    // Từ chối phải có lý do; người lập sửa và gửi lại được.
    await post(chief, `/cham-cong/${mine.id}/tu-choi`, { lyDo: '' }, 400);
    expect(await post(chief, `/cham-cong/${mine.id}/tu-choi`, { lyDo: 'Thiếu giờ ra (giả lập)' })).toMatchObject({ trangThai: 'TU_CHOI', lyDoTuChoi: 'Thiếu giờ ra (giả lập)' });
    await api(t.app, foreman).put(`/cham-cong/${mine.id}`, sheetBody(ownCrew, worker, '2026-11-05')).expect(200);
    expect((await post(foreman, `/cham-cong/${mine.id}/gui-duyet`, {})).lanGui).toBe(2);
    // Đội trưởng chỉ thấy thẻ của mình, của tổ mình.
    const seen = ((await api(t.app, foreman).get(`/du-an/${projectId}/cham-cong`).expect(200)).body as { id: string }[]).map((r) => r.id);
    expect(seen).toContain(mine.id);
    expect(seen).not.toContain(byChief.id);
    await api(t.app, foreman).get(`/cham-cong/${byChief.id}`).expect(404);
    // Người ngoài dự án: không thấy danh sách, không thấy thẻ.
    await api(t.app, outsider).get(`/du-an/${projectId}/cham-cong`).expect(404);
    await api(t.app, outsider).get(`/cham-cong/${mine.id}`).expect(404);
    // Duyệt nhiều thẻ một lần: thẻ lỗi không làm hỏng thẻ khác.
    const batch = await post(chief, `/du-an/${projectId}/cham-cong/duyet-nhieu`, { ids: [mine.id, byChief.id] });
    expect(batch.soDaDuyet).toBe(1);
    expect(batch.ketQua).toMatchObject([{ id: mine.id, daDuyet: true }, { id: byChief.id, daDuyet: false }]);
  });

  it('bài 5 (PL-52): ngưỡng trống thì không cảnh báo, ghi "chưa có ngưỡng"; pháp chế nhập ngưỡng thì cảnh báo người vượt, vẫn duyệt được; quy tắc luôn CANH_BAO', async () => {
    const rule = await t.prisma.legalRule.findFirstOrThrow({ where: { code: PL52_RULE_CODE, supersededAt: null } });
    expect(rule).toMatchObject({ action: 'CANH_BAO', legalStatus: 'CHUA_DOI_CHIEU' });
    const crewId = await newCrew();
    const worker = await newWorker('Bùi Văn Giả');
    const plain = await post(engineer, `/du-an/${projectId}/cham-cong`, sheetBody(crewId, worker, '2026-11-06', { phutLamThem: 300 }));
    expect(plain.gioLamThem).toEqual({ coNguong: false, thongBao: 'Chưa có ngưỡng giờ làm thêm — chờ pháp chế nhập (PL-52, CHUA-DOI-CHIEU).' });
    expect((await post(engineer, `/cham-cong/${plain.id}/gui-duyet`, {})).kiemTraPhapLy).toEqual([]);
    const original = rule.params;
    try {
      await t.prisma.legalRule.update({ where: { id: rule.id }, data: { params: { gioiHanGioNgay: 4, gioiHanGioThang: null, gioiHanGioNam: null } } });
      const over = await post(engineer, `/du-an/${projectId}/cham-cong`, sheetBody(await newCrew(), await newWorker('Lý Thị Giả'), '2026-11-06', { phutLamThem: 300 }));
      expect(over.gioLamThem.coNguong).toBe(true);
      expect(over.canhBao).toEqual(['Lý Thị Giả: 5 giờ làm thêm trong ngày, vượt ngưỡng 4 giờ (PL-52, chỉ cảnh báo)']);
      const sent = await post(engineer, `/cham-cong/${over.id}/gui-duyet`, {});
      expect(sent.kiemTraPhapLy).toMatchObject([{ maQuyTac: PL52_RULE_CODE, ketQua: 'CANH_BAO' }]);
      expect(sent.kiemTraPhapLy.every((k: { ketQua: string }) => k.ketQua !== 'CHAN')).toBe(true);
      expect((await post(chief, `/cham-cong/${over.id}/duyet`, {})).trangThai).toBe('DA_DUYET'); // cảnh báo, không chặn
    } finally {
      await t.prisma.legalRule.update({ where: { id: rule.id }, data: { params: original ?? {} } });
    }
  });

  it('nhắc CHAM_CONG: thẻ đã gửi mà chưa duyệt quá 2 ngày (cấu hình) hiện ở trung tâm nhắc hạn của người duyệt, không hiện với đội trưởng', async () => {
    const crewId = await newCrew(foreman.id);
    const sheet = await post(foreman, `/du-an/${projectId}/cham-cong`, sheetBody(crewId, await newWorker('Ngô Văn Giả'), '2026-11-07'));
    await post(foreman, `/cham-cong/${sheet.id}/gui-duyet`, {});
    const sentDay = new Date(Date.now()).toISOString().slice(0, 10);
    const later = new Date(Date.parse(`${sentDay}T00:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10);
    const board = async (user: TestUser, ngay: string) => ((await api(t.app, user).get(`/nhac-han?ngay=${ngay}&duAnId=${projectId}&loai=CHAM_CONG`).expect(200)).body.muc as { id: string; loai: string; muc: { kind: string } }[]).filter((i) => i.id === sheet.id);
    expect(await board(chief, sentDay)).toEqual([]);
    expect(await board(chief, later)).toMatchObject([{ loai: 'CHAM_CONG', muc: { kind: 'QUA_HAN' } }]);
    expect(await board(foreman, later)).toEqual([]);
  });
  it('M13-3 bảng công tháng: chỉ thẻ đã duyệt còn hiệu lực (bản đính chính thay bản cũ), công theo ngày theo người nhóm theo tổ, giờ theo dòng công việc; chỉ người xem/duyệt chấm công xem được; PL-52 khi có ngưỡng; xuất Excel không có tiền', async () => {
    const crewId = await newCrew();
    const a = await newWorker('Hoàng Văn Bảng');
    const b = await newWorker('Đặng Thị Bảng');
    const approve = async (body: object) => {
      const sheet = await post(engineer, `/du-an/${projectId}/cham-cong`, body);
      await post(engineer, `/cham-cong/${sheet.id}/gui-duyet`, {});
      return post(chief, `/cham-cong/${sheet.id}/duyet`, {});
    };
    // Ngày 5: hai người, A có 2 giờ làm thêm; phân bổ A vào hạng mục, B vào hạng mục kèm mô tả khác.
    const day5 = {
      khoaDongBo: uniq('khoa-bang-cong'), ngay: '2026-10-05', ca: 'CA_NGAY', toDoiId: crewId,
      congNhan: [
        { congNhanId: a, coMat: 'CO_MAT', phutThuong: 480, phutLamThem: 120 },
        { congNhanId: b, coMat: 'CO_MAT', phutThuong: 240, phutLamThem: 0 },
      ],
      phanBo: [
        { congNhanId: a, hangMucId: wbsId, moTa: 'Buộc cốt thép (giả lập)', phutThuong: 480, phutLamThem: 120 },
        { congNhanId: b, hangMucId: wbsId, moTa: 'Buộc cốt thép (giả lập)', phutThuong: 240, phutLamThem: 0 },
      ],
    };
    const first = await approve(day5);
    // Ngày 6 ca đêm: A nửa công, rồi đính chính thành 6 giờ — bảng chỉ lấy bản đính chính.
    const night = await approve(sheetBody(crewId, a, '2026-10-06', { phutThuong: 240, ca: 'CA_DEM' }));
    const corrected = await post(engineer, `/cham-cong/${night.id}/dinh-chinh`, { ...sheetBody(crewId, a, '2026-10-06', { phutThuong: 360 }), lyDo: 'Chấm thiếu (giả lập)' });
    await post(chief, `/cham-cong/${corrected.id}/duyet`, {});
    // Ngày 7: thẻ nháp (chưa duyệt) không tính.
    await post(engineer, `/du-an/${projectId}/cham-cong`, sheetBody(crewId, b, '2026-10-07'));

    const month = (await api(t.app, director).get(`/du-an/${projectId}/cham-cong/bang-cong?thang=2026-10`).expect(200)).body;
    expect(month.ngay).toHaveLength(31);
    const mine = month.congNhan.filter((w: { toDoiId: string }) => w.toDoiId === crewId);
    expect(mine).toHaveLength(2);
    const rowOf = (id: string) => mine.find((w: { congNhanId: string }) => w.congNhanId === id);
    expect(rowOf(a)).toMatchObject({ hoTen: 'Hoàng Văn Bảng', theoNgay: { '2026-10-05': '1.0000', '2026-10-06': '0.7500' }, tongCong: '1.7500', tongCongLamThem: '0.2500', tongPhutLamThem: 120, vuotPL52: [] });
    expect(rowOf(b)).toMatchObject({ theoNgay: { '2026-10-05': '0.5000' }, tongCong: '0.5000', tongPhutThuong: 240 });
    expect(month.gioLamThem).toMatchObject({ coNguong: false, thongBao: expect.stringContaining('Chưa có ngưỡng') });
    const line = month.theoDongCongViec.find((l: { hangMucId: string; moTa: string }) => l.hangMucId === wbsId && l.moTa === 'Buộc cốt thép (giả lập)');
    // 480+120 (A ngày 5) + 240 (B ngày 5) + 360 (A ngày 6, bản đính chính) phút thường/làm thêm; công mỗi dòng làm tròn một lần.
    expect(line).toMatchObject({ phutThuong: 1080, phutLamThem: 120, cong: '2.5000' });
    expect(line.hangMuc).toContain('Trụ T1 giả lập');
    expect(JSON.stringify(month)).not.toMatch(/donGia|soTien|thanhTien/);
    expect(first.trangThai).toBe('DA_DUYET');

    // Quyền: kỹ thuật, đội trưởng chỉ có quyền lập thì không xem bảng công; người ngoài dự án không thấy dự án; tháng sai dạng bị từ chối.
    await api(t.app, engineer).get(`/du-an/${projectId}/cham-cong/bang-cong?thang=2026-10`).expect(403);
    await api(t.app, foreman).get(`/du-an/${projectId}/cham-cong/bang-cong?thang=2026-10`).expect(403);
    await api(t.app, outsider).get(`/du-an/${projectId}/cham-cong/bang-cong?thang=2026-10`).expect(404);
    await api(t.app, chief).get(`/du-an/${projectId}/cham-cong/bang-cong?thang=10-2026`).expect(400);

    // PL-52: có ngưỡng tháng 1 giờ thì A (2 giờ làm thêm) bị cảnh báo, B không.
    const rule = await t.prisma.legalRule.findFirstOrThrow({ where: { code: PL52_RULE_CODE, supersededAt: null } });
    const original = rule.params;
    try {
      await t.prisma.legalRule.update({ where: { id: rule.id }, data: { params: { gioiHanGioNgay: null, gioiHanGioThang: 1, gioiHanGioNam: null } } });
      const warned = (await api(t.app, chief).get(`/du-an/${projectId}/cham-cong/bang-cong?thang=2026-10`).expect(200)).body;
      expect(warned.gioLamThem.coNguong).toBe(true);
      const byId = new Map(warned.congNhan.map((w: { congNhanId: string; vuotPL52: string[] }) => [w.congNhanId, w.vuotPL52]));
      expect(byId.get(a)).toEqual(['2 giờ làm thêm trong tháng, vượt ngưỡng 1 giờ']);
      expect(byId.get(b)).toEqual([]);
    } finally {
      await t.prisma.legalRule.update({ where: { id: rule.id }, data: { params: original ?? {} } });
    }

    // Xuất Excel theo người và theo dòng công việc.
    const download = async (url: string) => {
      const file = await api(t.app, director).get(url).buffer(true).parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      }).expect(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(file.body as ArrayBuffer);
      return { ws: wb.worksheets[0], headers: file.headers };
    };
    const people = await download(`/du-an/${projectId}/cham-cong/bang-cong/xuat-excel?thang=2026-10`);
    expect(people.headers['content-disposition']).toContain('bang-cong-2026-10.xlsx');
    const header = (people.ws.getRow(3).values as unknown[]).slice(1);
    expect(header.slice(0, 4)).toEqual(['Tổ đội', 'Mã công nhân', 'Họ tên', '01']);
    expect(header).toContain('Tổng công');
    const rowA = people.ws.getRows(4, people.ws.rowCount - 3)!.find((r) => r.getCell(3).value === 'Hoàng Văn Bảng')!;
    expect(rowA.getCell(3 + 5).value).toBe('1.0000'); // cột ngày 05
    expect(rowA.getCell(header.indexOf('Tổng công') + 1).value).toBe('1.7500');
    const lines = await download(`/du-an/${projectId}/cham-cong/bang-cong/xuat-excel?thang=2026-10&kieu=cong-viec`);
    expect((lines.ws.getRow(3).values as unknown[]).slice(1)).toEqual(['Hạng mục', 'Dòng BOQ', 'Công việc tiến độ', 'Mô tả', 'Giờ thường', 'Giờ làm thêm', 'Công']);
    expect(await t.prisma.auditLog.count({ where: { entityId: projectId, action: 'XUAT_EXCEL_BANG_CONG' } })).toBe(2);
    // Tệp có họ tên, ngày công theo người: nhật ký truy cập ghi là xuất dữ liệu nhạy cảm nhóm hồ sơ nhân sự (M8-2).
    await waitForAccessLog(() => t.prisma.accessLog.count({ where: { userId: director.id, kind: 'XUAT_NHAY_CAM', category: 'HO_SO_NHAN_SU', projectId } }), 2);
  });
});
