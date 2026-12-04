// M22-4 (docs/55 mục 3.2, 4.3, 4.7, 4.8): trợ lý hỏi đáp — máy chủ.
// Kiểm thử M22 số 5 (TC-PL-015), 6 (theo quyền), 7 (TC-PL-016), 8 (MAU_CAU), 15 (phạm vi, nhật ký truy cập).
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerAssistantProvider, type AssistantProvider } from '../../app/server/src/ai/ai-provider.js';
import { AI_FUNCTIONS } from '../../app/server/src/ai/ai-registry.js';
import { checkNumbers } from '../../app/server/src/assistant/number-check.js';
import { filterForExternal, REDACTED } from '../../app/server/src/assistant/privacy-filter.js';
import { DEFAULT_SAMPLE_QUESTIONS, visibleSamples } from '../../app/server/src/assistant/sample-questions.js';
import { formatBasisPoints, planByTemplate, writeByTemplate } from '../../app/server/src/assistant/template-provider.js';
import { parseTimeRange, vietnamToday } from '../../app/server/src/assistant/text.js';
import { ASSISTANT_TOOLS } from '../../app/server/src/assistant/tools/index.js';
import type { ToolResult } from '../../app/server/src/assistant/types.js';
import { DEFAULT_TRO_LY_AI_CONFIG } from '../../app/server/src/command/attention.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

const TODAY = '2026-12-04'; // thứ Sáu
const PROJECTS = [
  { id: '00000000-0000-4000-8000-000000000001', code: 'DA-HN', name: 'Dự án Hà Nội' },
  { id: '00000000-0000-4000-8000-000000000002', code: 'DA-HP', name: 'Dự án cầu Hải Phòng' },
];

const result = (over: Partial<ToolResult> = {}): ToolResult => ({
  congCu: 'CONG_NO_PHAI_THU',
  tieuDe: 'Công nợ phải thu',
  cot: [
    { khoa: 'ma', nhan: 'Mã dự án', kieu: 'CHU' },
    { khoa: 'ten', nhan: 'Dự án', kieu: 'CHU' },
    { khoa: 'conPhaiThu', nhan: 'Còn phải thu', kieu: 'TIEN' },
    { khoa: 'tyLe', nhan: 'Tỷ lệ', kieu: 'PHAN_VAN' },
    { khoa: 'hetHan', nhan: 'Hạn', kieu: 'NGAY' },
  ],
  dong: [{ ma: 'DA-HN', ten: 'Dự án Hà Nội', conPhaiThu: '1248000000', tyLe: 4550, hetHan: '2026-12-20' }],
  nguon: [],
  ghiChu: [],
  tongHop: { soDuAn: 1 },
  ...over,
});

describe('M22-4: nhà cung cấp MAU_CAU (kiểm thử M22 số 8)', () => {
  it('có ít nhất 15 câu hỏi mẫu mặc định, mỗi câu gắn một công cụ đã đăng ký', () => {
    expect(DEFAULT_SAMPLE_QUESTIONS.length).toBeGreaterThanOrEqual(15);
    const codes = new Set(ASSISTANT_TOOLS.map((t) => t.ma));
    for (const s of DEFAULT_SAMPLE_QUESTIONS) expect(codes.has(s.congCu), s.congCu).toBe(true);
  });

  for (const sample of DEFAULT_SAMPLE_QUESTIONS) {
    it(`câu mẫu "${sample.cauHoi}" → đúng công cụ ${sample.congCu}`, () => {
      const plan = planByTemplate(sample.cauHoi, { samples: DEFAULT_SAMPLE_QUESTIONS, projects: PROJECTS, todayIso: TODAY });
      expect(plan.calls.map((c) => c.congCu)).toEqual([sample.congCu]);
    });
  }

  it('nhận dự án theo tên (có/không dấu, theo mã) và tách nhiều vế thành nhiều công cụ', () => {
    const plan = planByTemplate('Dự án Hà Nội tuần này chậm ở đâu, còn bao nhiêu tiền chưa thu?', { samples: DEFAULT_SAMPLE_QUESTIONS, projects: PROJECTS, todayIso: TODAY });
    expect(plan.calls).toEqual([
      { congCu: 'TIEN_DO_DU_AN', thamSo: { duAnId: PROJECTS[0]!.id, tuNgay: '2026-11-30', denNgay: TODAY } },
      { congCu: 'CONG_NO_PHAI_THU', thamSo: { duAnId: PROJECTS[0]!.id, tuNgay: '2026-11-30', denNgay: TODAY } },
    ]);
    expect(planByTemplate('lai gop du an cau hai phong', { samples: DEFAULT_SAMPLE_QUESTIONS, projects: PROJECTS, todayIso: TODAY }).calls[0]!.thamSo.duAnId).toBe(PROJECTS[1]!.id);
    expect(planByTemplate('Sản lượng DA-HP tháng này?', { samples: DEFAULT_SAMPLE_QUESTIONS, projects: PROJECTS, todayIso: TODAY }).calls[0]!.thamSo.duAnId).toBe(PROJECTS[1]!.id);
  });

  it('khoảng thời gian theo giờ Việt Nam: tuần này, tháng này, quý này, năm nay, hôm qua', () => {
    expect(parseTimeRange('tuần này', TODAY)).toEqual({ nhan: 'tuần này', tuNgay: '2026-11-30', denNgay: TODAY });
    expect(parseTimeRange('tháng này', TODAY)).toEqual({ nhan: 'tháng này', tuNgay: '2026-12-01', denNgay: TODAY });
    expect(parseTimeRange('quý này', TODAY)).toMatchObject({ tuNgay: '2026-10-01' });
    expect(parseTimeRange('năm nay', TODAY)).toMatchObject({ tuNgay: '2026-01-01' });
    expect(parseTimeRange('hôm qua', TODAY)).toEqual({ nhan: 'hôm qua', tuNgay: '2026-12-03', denNgay: '2026-12-03' });
    expect(parseTimeRange('tuần này', '2026-11-30')).toMatchObject({ tuNgay: '2026-11-30' }); // thứ Hai
    expect(parseTimeRange('tuần này', '2026-12-06')).toMatchObject({ tuNgay: '2026-11-30' }); // Chủ nhật
    // 18:00 UTC ngày 04/12 đã là ngày 05/12 ở Việt Nam.
    expect(vietnamToday(new Date('2026-12-04T18:00:00Z'))).toBe('2026-12-05');
    expect(vietnamToday(new Date('2026-12-04T16:59:00Z'))).toBe('2026-12-04');
  });

  it('dự án đang chọn dùng khi câu không nêu dự án; "toàn công ty" thì bỏ dự án đang chọn', () => {
    const base = { samples: DEFAULT_SAMPLE_QUESTIONS, projects: PROJECTS, todayIso: TODAY, selectedProjectId: PROJECTS[1]!.id };
    expect(planByTemplate('Nhật ký nào chưa xác nhận?', base).calls[0]!.thamSo.duAnId).toBe(PROJECTS[1]!.id);
    expect(planByTemplate('Nhật ký nào chưa xác nhận toàn công ty?', base).calls[0]!.thamSo.duAnId).toBeUndefined();
  });

  it('không khớp công cụ nào → kế hoạch rỗng và gợi ý câu mẫu gần nhất (không đoán)', () => {
    const plan = planByTemplate('Thời tiết ngày mai thế nào?', { samples: DEFAULT_SAMPLE_QUESTIONS, projects: PROJECTS, todayIso: TODAY });
    expect(plan.calls).toEqual([]);
    expect(plan.goiY.length).toBeGreaterThan(0);
  });

  it('từ điển nghiệp vụ đã xác nhận: thuật ngữ trỏ tới công cụ, bí danh trỏ tới dự án', () => {
    const terms = [
      { thuatNgu: 'dòng tiền vào', dongNghia: ['tiền vào'], congCu: 'CONG_NO_PHAI_THU', duAnId: null },
      { thuatNgu: 'cầu HP', dongNghia: [], congCu: null, duAnId: PROJECTS[1]!.id },
    ];
    const plan = planByTemplate('Dòng tiền vào của cầu HP?', { samples: DEFAULT_SAMPLE_QUESTIONS, terms, projects: PROJECTS, todayIso: TODAY });
    expect(plan.calls).toEqual([{ congCu: 'CONG_NO_PHAI_THU', thamSo: { duAnId: PROJECTS[1]!.id, tuNgay: TODAY, denNgay: TODAY } }]);
    expect(planByTemplate('Dòng tiền vào của cầu HP?', { samples: DEFAULT_SAMPLE_QUESTIONS, projects: PROJECTS, todayIso: TODAY }).calls).toEqual([]);
  });

  it('công cụ của phân hệ chưa có (hoặc người hỏi không đủ quyền) thì câu mẫu không hiện', () => {
    const samples = [...DEFAULT_SAMPLE_QUESTIONS, { cauHoi: 'Câu của phân hệ chưa có', congCu: 'CONG_CU_CHUA_CO', tuKhoa: ['chưa có'] }];
    const shown = visibleSamples(samples, ASSISTANT_TOOLS.filter((t) => t.ma !== 'LAI_GOP_DU_AN'));
    expect(shown.some((s) => s.congCu === 'CONG_CU_CHUA_CO')).toBe(false);
    expect(shown.some((s) => s.congCu === 'LAI_GOP_DU_AN')).toBe(false);
    expect(shown.length).toBe(DEFAULT_SAMPLE_QUESTIONS.length - 1);
  });
});

describe('M22-4: kiểm số TC-PL-015 (kiểm thử M22 số 5) và lọc dữ liệu cá nhân (số 7)', () => {
  it('câu do mẫu sinh luôn qua kiểm số; số bị che ghi "không được xem"', () => {
    const r = result({ dong: [{ ma: 'DA-HN', ten: 'Dự án Hà Nội', conPhaiThu: null, tyLe: 4550, hetHan: '2026-12-20' }] });
    const text = writeByTemplate([r, result()], { nhan: 'tuần này', tuNgay: '2026-11-30', denNgay: TODAY });
    expect(text).toMatch(/còn phải thu không được xem/);
    expect(text).toMatch(/1\.248\.000\.000 đồng/);
    expect(text).toMatch(/45,5%/);
    expect(checkNumbers(text, [r, result()])).toMatchObject({ hopLe: true, soKhongCoNguon: [] });
  });

  it('chấp nhận cách viết khác theo quy tắc hiển thị: tỷ, triệu (làm tròn), %, ngày, dấu phân cách kiểu Anh', () => {
    const rs = [result()];
    for (const ok of ['Còn 1,25 tỷ', 'Còn 1,2 tỷ', 'Còn 1248 triệu', 'Còn 1.248 triệu', 'đạt 45,5% và 46%', 'hạn 20/12/2026', 'hạn 2026-12-20', 'còn 1,248,000,000 đồng', 'có 1 dự án'])
      expect(checkNumbers(ok, rs).hopLe, ok).toBe(true);
    for (const bad of ['Còn 1,3 tỷ', 'Còn 987.654.321 đồng', 'đạt 47%', 'hạn 21/12/2026', 'có 3 dự án', 'Còn 1,2481 tỷ'])
      expect(checkNumbers(bad, rs).hopLe, bad).toBe(false);
    expect(formatBasisPoints(10000)).toBe('100%');
    expect(formatBasisPoints(-125)).toBe('-1,25%');
  });

  it('lọc trước khi gửi ra ngoài: bỏ cột có thể chứa tên người, khóa trong bảng kê M8-3, che số điện thoại/căn cước/thư; giữ tiền', () => {
    const r = result({
      cot: [
        { khoa: 'ten', nhan: 'Dự án', kieu: 'CHU' },
        { khoa: 'moTa', nhan: 'Nội dung', kieu: 'CHU', caNhan: true },
        { khoa: 'fullName', nhan: 'Họ tên', kieu: 'CHU' },
        { khoa: 'ghiChu', nhan: 'Ghi chú', kieu: 'CHU' },
        { khoa: 'conPhaiThu', nhan: 'Còn phải thu', kieu: 'TIEN' },
      ],
      dong: [{ ten: 'Dự án Hà Nội', moTa: 'Anh Nguyễn Văn Giả gọi', fullName: 'Nguyễn Văn Giả', ghiChu: 'Gọi 0912345678 hoặc gia.lap@vidu.vn, CCCD 001099012345', conPhaiThu: '123456789' }],
    });
    const [sent] = filterForExternal([r]);
    const json = JSON.stringify(sent);
    expect(sent!.cot.map((c) => c.khoa)).toEqual(['ten', 'ghiChu', 'conPhaiThu']);
    expect(json).not.toMatch(/Nguyễn Văn Giả|0912345678|gia\.lap@vidu\.vn|001099012345/);
    expect(sent!.dong[0]!.ghiChu).toContain(REDACTED);
    expect(sent!.dong[0]!.conPhaiThu).toBe('123456789');
  });

  it('sổ đăng ký AI có TRO_LY_HOI_DAP, DU_BAO_TIEN_DO, DU_BAO_CHI_PHI (docs/55 mục 4.7)', () => {
    for (const ma of ['TRO_LY_HOI_DAP', 'DU_BAO_TIEN_DO', 'DU_BAO_CHI_PHI']) expect(AI_FUNCTIONS.some((f) => f.ma === ma), ma).toBe(true);
  });
});

describe.skipIf(!hasDatabase)('M22-4: trợ lý hỏi đáp (PostgreSQL)', () => {
  let t: TestApp;
  let projectA: string;
  let projectB: string;
  let codeA: string;
  let chief: TestUser;
  let director: TestUser;
  let external: TestUser;
  let admin: TestUser;
  let staff: TestUser;
  const ask = async (u: TestUser, cauHoi: string, extra: object = {}) => (await api(t.app, u).post('/tro-ly/hoi', { cauHoi, ...extra }).expect(201)).body;
  const setConfig = (choPhep: boolean) =>
    t.prisma.appSetting.upsert({
      where: { key: 'troLyAi' },
      create: { key: 'troLyAi', value: { ...DEFAULT_TRO_LY_AI_CONFIG, choPhepNhaCungCapNgoai: choPhep } },
      update: { value: { ...DEFAULT_TRO_LY_AI_CONFIG, choPhepNhaCungCapNgoai: choPhep } },
    });

  beforeAll(async () => {
    t = await createTestApp();
    projectA = await createProject(t.prisma, 'Công trình Trợ Lý Anpha');
    projectB = await createProject(t.prisma, 'Công trình Trợ Lý Bêta');
    codeA = (await t.prisma.project.findUniqueOrThrow({ where: { id: projectA } })).code;
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    // Ban giám đốc gán theo dự án A để trợ lý chỉ đọc dự án A (dữ liệu kiểm thử có rất nhiều dự án).
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: projectA }]);
    external = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId: projectA }]);
    await t.prisma.user.update({ where: { id: external.id }, data: { external: true } });
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    staff = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('TC-PL-015: câu trả lời có số không có trong kết quả công cụ bị thay bằng câu do mẫu sinh và có ghi vết', async () => {
    const provider: AssistantProvider = {
      code: 'GIA_LAP_TAI_CHO_SAI_SO',
      name: 'Mô hình tại chỗ giả lập (viết sai số)',
      external: false,
      planTools: async () => [{ congCu: 'CONG_NO_PHAI_THU', thamSo: { duAnId: projectA } }],
      writeAnswer: async () => 'Dự án còn phải thu 987.654.321 đồng.',
    };
    const off = registerAssistantProvider(provider);
    try {
      const body = await ask(director, 'Còn bao nhiêu tiền chưa thu?');
      expect(body.nhaCungCap).toMatchObject({ ma: 'GIA_LAP_TAI_CHO_SAI_SO', guiRaNgoai: false });
      expect(body.daThay).toBe(true);
      expect(body.traLoi).not.toMatch(/987/);
      expect(body.traLoi).toMatch(/Công nợ phải thu/);
      expect(body.ghiChuVet.join(' ')).toMatch(/Đã thay câu trả lời vì có số không có nguồn/);
      const turn = await t.prisma.assistantTurn.findUniqueOrThrow({ where: { id: body.luotId } });
      expect(turn).toMatchObject({ replaced: true, providerCode: 'GIA_LAP_TAI_CHO_SAI_SO' });
      expect((turn.numberCheck as { soKhongCoNguon: string[] }).soKhongCoNguon).toContain('987.654.321');
      const proposal = await t.prisma.aiProposal.findUniqueOrThrow({ where: { id: turn.aiProposalId! } });
      expect(proposal).toMatchObject({ feature: 'TRO_LY_HOI_DAP', projectId: projectA, external: false, inputText: 'Còn bao nhiêu tiền chưa thu?' });
    } finally {
      off();
    }
  }, 60_000);

  it('TC-PL-015: câu trả lời đúng số của nhà cung cấp được giữ; câu không gọi được công cụ nào → "chưa trả lời được", không có số', async () => {
    const off = registerAssistantProvider({
      code: 'GIA_LAP_TAI_CHO_DUNG',
      name: 'Mô hình tại chỗ giả lập',
      external: false,
      planTools: async () => [{ congCu: 'TIEN_DO_DU_AN', thamSo: { duAnId: projectA } }],
      writeAnswer: async () => 'Dự án chưa có bản tiến độ đang dùng.',
    });
    try {
      const body = await ask(director, 'Tiến độ ra sao?');
      expect(body).toMatchObject({ daThay: false, traLoi: 'Dự án chưa có bản tiến độ đang dùng.', traLoiDuoc: true });
    } finally {
      off();
    }
    const none = await ask(director, 'Thời tiết ngày mai thế nào?');
    expect(none.traLoiDuoc).toBe(false);
    expect(none.traLoi).toMatch(/^Chưa trả lời được câu này bằng số liệu trong phần mềm/);
    expect(none.traLoi).not.toMatch(/\d/);
    expect(none.bang).toEqual([]);
    expect(none.goiY.length).toBeGreaterThan(0);
    expect(none.nhaCungCap.ma).toBe('MAU_CAU');
  }, 60_000);

  it('theo quyền: chỉ huy trưởng không có DONG_TIEN_XEM hỏi tiền chưa thu → "không được xem", không có số tiền', async () => {
    const body = await ask(chief, 'Còn bao nhiêu tiền chưa thu?');
    expect(body.nhaCungCap.ma).toBe('MAU_CAU');
    expect(body.keHoach.map((c: { congCu: string }) => c.congCu)).toEqual(['CONG_NO_PHAI_THU']);
    const table = body.bang[0];
    expect(table.dong).toHaveLength(1);
    expect(table.dong[0]).toMatchObject({ ma: codeA, daThu: null, conPhaiThu: null, quaHan: null });
    expect(body.traLoi).toMatch(/còn phải thu không được xem/);
    expect(body.kiemSo.hopLe).toBe(true);
    // Không có số tiền nào → không ghi nhật ký truy cập.
    expect(await t.prisma.accessLog.count({ where: { userId: chief.id, path: 'tro-ly/hoi' } })).toBe(0);
  }, 60_000);

  it('theo quyền: hỏi dự án ngoài phạm vi → công cụ bị bỏ, không nhắc số liệu dự án đó; công cụ không tồn tại bị bỏ và ghi lý do', async () => {
    const outside = (await t.prisma.project.findUniqueOrThrow({ where: { id: projectB } })).name;
    const body = await ask(chief, `Nhật ký nào chưa xác nhận ở ${outside}?`);
    expect(body.keHoach).toEqual([]);
    expect(body.boKhoiKeHoach[0]).toMatchObject({ congCu: 'NHAT_KY_CHUA_XAC_NHAN', lyDo: 'Dự án nằm ngoài phạm vi của người hỏi.' });
    expect(body.bang).toEqual([]);
    expect(body.traLoiDuoc).toBe(false);

    const off = registerAssistantProvider({
      code: 'GIA_LAP_KE_HOACH_LA',
      name: 'Mô hình tại chỗ giả lập',
      external: false,
      planTools: async () => [
        { congCu: 'XOA_DU_LIEU', thamSo: {} },
        { congCu: 'CHI_PHI_DU_AN', thamSo: { duAnId: projectA } },
        { congCu: 'NHAT_KY_CHUA_XAC_NHAN', thamSo: { duAnId: projectA } },
      ],
      writeAnswer: async () => 'Xem bảng số liệu.',
    });
    try {
      const planned = await ask(chief, 'Câu hỏi bất kỳ');
      const reasons = planned.boKhoiKeHoach.map((d: { congCu: string; lyDo: string }) => `${d.congCu}: ${d.lyDo}`);
      expect(reasons).toContain('XOA_DU_LIEU: Công cụ XOA_DU_LIEU không tồn tại trong danh mục.');
      expect(reasons.find((r: string) => r.startsWith('CHI_PHI_DU_AN'))).toMatch(/không đủ quyền CHI_PHI_XEM/);
      expect(planned.keHoach.map((c: { congCu: string }) => c.congCu)).toEqual(['NHAT_KY_CHUA_XAC_NHAN']);
      const turn = await t.prisma.assistantTurn.findUniqueOrThrow({ where: { id: planned.luotId } });
      expect(JSON.stringify(turn.plan)).toMatch(/XOA_DU_LIEU/);
    } finally {
      off();
    }
  }, 60_000);

  it('TC-PL-016: cấu hình công ty tắt hoặc dự án chưa bật allowExternal → không gọi nhà cung cấp ngoài (0 lần), chạy MAU_CAU; được phép thì dữ liệu gửi đi đã lọc', async () => {
    const calls: { plan: number; write: number; questions: string[]; sent: unknown[] } = { plan: 0, write: 0, questions: [], sent: [] };
    const off = registerAssistantProvider({
      code: 'GIA_LAP_NGOAI',
      name: 'Nhà cung cấp ngoài giả lập',
      external: true,
      planTools: async (question) => {
        calls.plan++;
        calls.questions.push(question);
        return [{ congCu: 'VIEC_QUA_HAN', thamSo: {} }, { congCu: 'CONG_NO_PHAI_THU', thamSo: { duAnId: projectB } }];
      },
      writeAnswer: async (_q, results) => {
        calls.write++;
        calls.sent.push(...results);
        return 'Xem bảng số liệu bên dưới.';
      },
    });
    try {
      await setConfig(false);
      await t.prisma.projectAiSetting.upsert({ where: { projectId: projectA }, create: { projectId: projectA, allowExternal: true }, update: { allowExternal: true } });
      const a = await ask(director, 'Việc quá hạn của đơn vị? Gọi 0912345678');
      expect(a.nhaCungCap).toMatchObject({ ma: 'MAU_CAU', guiRaNgoai: false });
      expect(calls).toMatchObject({ plan: 0, write: 0 });

      await setConfig(true);
      await t.prisma.projectAiSetting.update({ where: { projectId: projectA }, data: { allowExternal: false } });
      const b = await ask(director, 'Việc quá hạn của đơn vị? Gọi 0912345678');
      expect(b.nhaCungCap.ma).toBe('MAU_CAU');
      expect(b.ghiChuVet.join(' ')).toMatch(/chưa bật cho phép gửi dữ liệu ra ngoài/);
      expect(calls).toMatchObject({ plan: 0, write: 0 });

      await t.prisma.projectAiSetting.update({ where: { projectId: projectA }, data: { allowExternal: true } });
      const c = await ask(director, 'Việc quá hạn của đơn vị? Gọi 0912345678');
      expect(c.nhaCungCap).toMatchObject({ ma: 'GIA_LAP_NGOAI', guiRaNgoai: true });
      expect(calls.plan).toBe(1);
      expect(calls.write).toBe(1);
      expect(calls.questions[0]).not.toMatch(/0912345678/);
      // Dự án B ngoài phạm vi bị bỏ; kết quả gửi đi không có cột có thể chứa tên người.
      expect(c.boKhoiKeHoach.map((d: { congCu: string }) => d.congCu)).toContain('CONG_NO_PHAI_THU');
      const sent = calls.sent as ToolResult[];
      expect(sent).toHaveLength(1);
      expect(sent[0]!.cot.some((col) => col.caNhan || col.khoa === 'moTa')).toBe(false);
      const turn = await t.prisma.assistantTurn.findUniqueOrThrow({ where: { id: c.luotId } });
      expect(turn.external).toBe(true);
    } finally {
      off();
      await setConfig(false);
      await t.prisma.projectAiSetting.update({ where: { projectId: projectA }, data: { allowExternal: false } });
    }
  }, 90_000);

  it('phạm vi: tài khoản ngoài và người không có TRO_LY_HOI không gọi được trợ lý; lượt có số tiền ghi nhật ký truy cập', async () => {
    await api(t.app, external).post('/tro-ly/hoi', { cauHoi: 'Còn bao nhiêu tiền chưa thu?' }).expect(403);
    await api(t.app, external).get('/tro-ly/lich-su').expect(403);
    await api(t.app, staff).post('/tro-ly/hoi', { cauHoi: 'Còn bao nhiêu tiền chưa thu?' }).expect(403);
    const body = await ask(director, 'Còn bao nhiêu tiền chưa thu?');
    expect(body.bang[0].dong[0].conPhaiThu).not.toBeNull();
    const logs = await t.prisma.accessLog.findMany({ where: { userId: director.id, path: 'tro-ly/hoi' } });
    expect(logs.some((l) => (l.detail as { luotId?: string }).luotId === body.luotId)).toBe(true);
  }, 60_000);

  it('người giám sát tắt TRO_LY_HOI_DAP trong sổ AI → API từ chối', async () => {
    await t.prisma.aiFunctionRegistration.upsert({ where: { code: 'TRO_LY_HOI_DAP' }, create: { code: 'TRO_LY_HOI_DAP', enabled: false }, update: { enabled: false } });
    try {
      const res = await api(t.app, director).post('/tro-ly/hoi', { cauHoi: 'Còn bao nhiêu tiền chưa thu?' }).expect(403);
      expect(res.body.message).toMatch(/sổ đăng ký AI/);
    } finally {
      await t.prisma.aiFunctionRegistration.update({ where: { code: 'TRO_LY_HOI_DAP' }, data: { enabled: true } });
    }
  });

  it('câu hỏi mẫu theo quyền; lịch sử của ai người đó xem; đánh dấu sai vào danh sách cho quản trị', async () => {
    const chiefSamples = (await api(t.app, chief).get('/tro-ly/cau-hoi-mau').expect(200)).body.cauHoi.map((s: { congCu: string }) => s.congCu);
    expect(chiefSamples).not.toContain('CHI_PHI_DU_AN');
    expect(chiefSamples).not.toContain('DU_BAO_CHI_PHI');
    expect(chiefSamples).toContain('NHAT_KY_CHUA_XAC_NHAN');

    const turn = await ask(chief, 'Nhật ký nào chưa xác nhận?');
    expect(turn.nguon[0]).toMatchObject({ duongDan: '#/nhac-han' });
    await api(t.app, director).put(`/tro-ly/luot/${turn.luotId}/danh-gia`, { danhGia: 'SAI' }).expect(404);
    await api(t.app, chief).put(`/tro-ly/luot/${turn.luotId}/danh-gia`, { danhGia: 'SAI', ghiChu: 'Thiếu nhật ký hôm qua' }).expect(200);
    const mine = (await api(t.app, chief).get('/tro-ly/lich-su').expect(200)).body.luot;
    expect(mine.some((l: { luotId: string }) => l.luotId === turn.luotId)).toBe(true);
    const others = (await api(t.app, director).get('/tro-ly/lich-su').expect(200)).body.luot;
    expect(others.some((l: { luotId: string }) => l.luotId === turn.luotId)).toBe(false);

    await api(t.app, chief).get('/tro-ly/quan-tri/vet?sai=1').expect(403);
    const wrong = (await api(t.app, admin).get('/tro-ly/quan-tri/vet?sai=1').expect(200)).body.luot;
    expect(wrong.find((l: { luotId: string }) => l.luotId === turn.luotId)).toMatchObject({ danhGia: 'SAI', ghiChuDanhGia: 'Thiếu nhật ký hôm qua' });
  }, 60_000);

  it('từ điển nghiệp vụ: chưa xác nhận thì không dùng, xác nhận rồi mới dùng; quản trị sửa bộ câu hỏi mẫu', async () => {
    const term = `dòng tiền vào anpha ${Date.now()}`;
    await api(t.app, chief).post('/tro-ly/quan-tri/tu-dien', { thuatNgu: term, congCu: 'CONG_NO_PHAI_THU' }).expect(403);
    await api(t.app, admin).post('/tro-ly/quan-tri/tu-dien', { thuatNgu: 'không trỏ đâu' }).expect(400);
    const { id } = (await api(t.app, admin).post('/tro-ly/quan-tri/tu-dien', { thuatNgu: term, congCu: 'CONG_NO_PHAI_THU' }).expect(201)).body;
    try {
      expect((await ask(director, `${term} thế nào`)).keHoach).toEqual([]);
      await api(t.app, admin).put(`/tro-ly/quan-tri/tu-dien/${id}/xac-nhan`).expect(200);
      expect((await ask(director, `${term} thế nào`)).keHoach.map((c: { congCu: string }) => c.congCu)).toEqual(['CONG_NO_PHAI_THU']);
    } finally {
      await api(t.app, admin).delete(`/tro-ly/quan-tri/tu-dien/${id}`).expect(200);
    }

    await api(t.app, admin).put('/tro-ly/quan-tri/cau-hoi-mau', [{ cauHoi: 'Câu lạ', congCu: 'KHONG_CO', tuKhoa: ['lạ'] }]).expect(400);
    const before = (await api(t.app, admin).get('/tro-ly/quan-tri/cau-hoi-mau').expect(200)).body;
    expect(before.cauHoi.length).toBeGreaterThanOrEqual(15);
  }, 60_000);
});
