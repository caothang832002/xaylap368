// M30-13 (docs/63 mục 3.6, 4.9, 7 số 14; PL-17, PL-18 — CHUA-DOI-CHIEU): giao việc bằng giọng nói — bộ soạn MAU_CAU (hàm thuần).
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerTaskDraftProvider, type TaskDraftProvider } from '../../app/server/src/ai/ai-provider.js';
import { AI_FUNCTIONS } from '../../app/server/src/ai/ai-registry.js';
import { DEFAULT_TRO_LY_AI_CONFIG, TRO_LY_AI_SETTING_KEY } from '../../app/server/src/command/attention.js';
import { PERSONAL_DATA_INVENTORY } from '../../app/server/src/privacy/personal-data.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { draftTaskFromText, editedFields, isAssignIntent, matchPerson, resolveRawDraft, type DraftContext } from '../../app/server/src/work/voice-task.js';

interface Sample {
  cau: string;
  mongDoi: { tieuDe: string | null; nguoiThucHien: string | null; han: string | null; uuTien: string | null; duAn: string | null; phoiHop: string[] | null; danhMuc: string[] | null; moHo: string[] };
}
const data = JSON.parse(readFileSync(new URL('../../data/gia-lap/m30-giao-viec-giong-noi.json', import.meta.url), 'utf8')) as DraftContext & { cau: Sample[] };
const ctx: DraftContext = { homNay: data.homNay, nguoi: data.nguoi, duAn: data.duAn, lich: data.lich };

describe('M30-13 — bộ soạn giao việc MAU_CAU (docs/63 kiểm thử số 14)', () => {
  it('bộ 20 câu mẫu tự soạn cho ra đúng tiêu đề, người, hạn, ưu tiên, dự án, người phối hợp, danh mục kiểm', () => {
    expect(data.cau).toHaveLength(20);
    for (const sample of data.cau) {
      const d = draftTaskFromText(sample.cau, ctx);
      const got = {
        tieuDe: d.tieuDe.giaTri,
        nguoiThucHien: d.nguoiThucHien.giaTri?.id ?? null,
        han: d.han.giaTri,
        uuTien: d.uuTien.giaTri,
        duAn: d.duAn.giaTri?.id ?? null,
        phoiHop: d.phoiHop.giaTri?.map((p) => p.id) ?? null,
        danhMuc: d.danhMuc.giaTri,
        moHo: [...new Set(d.moHo.map((m) => m.truong))],
      };
      expect(got, sample.cau).toEqual(sample.mongDoi);
    }
  });

  it('hai người trùng tên → ô người thực hiện trống kèm danh sách chọn', () => {
    const d = draftTaskFromText('Giao anh Hùng kiểm tra cốp pha hôm nay', ctx);
    expect(d.nguoiThucHien.giaTri).toBeNull();
    const amb = d.moHo.find((m) => m.truong === 'nguoiThucHien')!;
    expect(amb.luaChon?.map((p) => p.hoTen).sort()).toEqual(['Lê Văn Hùng', 'Phạm Quốc Hùng']);
    // Có dấu khớp trước: "Hùng" không lẫn với "Hưng".
    expect(amb.luaChon?.some((p) => p.hoTen === 'Bùi Văn Hưng')).toBe(false);
  });

  it('tên không có trong danh sách được giao → trống kèm lý do; không hiểu hạn → trống, "chưa rõ hạn"', () => {
    const d = draftTaskFromText('Nhờ anh Long đo đạc mặt bằng ngày kia', ctx);
    expect(d.nguoiThucHien.giaTri).toBeNull();
    expect(d.moHo.find((m) => m.truong === 'nguoiThucHien')?.ghiChu).toBe('Không tìm thấy "Long" trong những người anh/chị giao việc được.');
    const e = draftTaskFromText('Giao chị Hoa làm hồ sơ dự thầu, hạn chót sắp tới', ctx);
    expect(e.han.giaTri).toBeNull();
    expect(e.moHo.find((m) => m.truong === 'han')?.ghiChu).toMatch(/^Chưa rõ hạn/);
  });

  it('mỗi trường có độ chắc chắn và đoạn chữ gốc; gõ không dấu vẫn ra cùng người, hạn', () => {
    const d = draftTaskFromText('Giao anh Nam lập báo cáo tuần trước thứ sáu, gấp', ctx);
    expect(d.nguoiThucHien).toMatchObject({ cauGoc: 'Nam', doChac: 90 });
    expect(d.han.cauGoc).toBe('trước thứ sáu');
    expect(d.uuTien.cauGoc).toBe('gấp');
    const plain = draftTaskFromText('giao anh nam lap bao cao tuan truoc thu sau, gap', ctx);
    expect(plain.nguoiThucHien.giaTri?.hoTen).toBe('Nguyễn Văn Nam');
    expect(plain.han.giaTri).toBe('2026-12-04');
    expect(plain.uuTien.giaTri).toBe('KHAN');
    // "gặp" (gặp mặt) không phải "gấp".
    expect(draftTaskFromText('Giao anh Nam gặp chủ đầu tư ngày mai', ctx).uuTien.giaTri).toBeNull();
    // "chị Mai" là tên người, không phải "mai" = ngày mai.
    expect(draftTaskFromText('Giao chị Mai tổng hợp khối lượng', ctx).han.giaTri).toBeNull();
  });

  it('ý định giao việc: câu lệnh giao/nhờ/phân công/yêu cầu; câu hỏi đọc số liệu thì không', () => {
    expect(isAssignIntent('Giao anh Nam lập báo cáo tuần trước thứ sáu')).toBe(true);
    expect(isAssignIntent('Trợ lý, nhờ chị Lan kiểm tra hồ sơ')).toBe(true);
    expect(isAssignIntent('Phân công Tuấn đổ bê tông')).toBe(true);
    expect(isAssignIntent('Yêu cầu anh Minh làm báo cáo')).toBe(true);
    expect(isAssignIntent('Việc tôi giao còn bao nhiêu việc quá hạn?')).toBe(false);
    expect(isAssignIntent('Giao cho ai bao nhiêu việc tuần này')).toBe(false);
    expect(isAssignIntent('Dự án nào đang chậm tiến độ')).toBe(false);
  });

  it('bản nháp thô của nhà cung cấp mô hình ngôn ngữ: máy chủ tự ghép tên với người dùng, trường sai dạng để trống', () => {
    const d = resolveRawDraft({ tieuDe: 'Kiểm tra thép', tenNguoiThucHien: 'Nam', han: '2026-13-40', uuTien: 'CAO', tenDuAn: 'CT-002', tenPhoiHop: ['Hùng', 'Thảo'], danhMuc: ['a', ''] }, ctx);
    expect(d.nguoiThucHien.giaTri?.hoTen).toBe('Nguyễn Văn Nam');
    expect(d.han.giaTri).toBeNull();
    expect(d.duAn.giaTri?.ma).toBe('CT-002');
    expect(d.phoiHop.giaTri?.map((p) => p.hoTen)).toEqual(['Đặng Phương Thảo']);
    expect(d.moHo.find((m) => m.truong === 'phoiHop')?.luaChon).toHaveLength(2);
    expect(d.danhMuc.giaTri).toEqual(['a']);
    expect(matchPerson('Hưng', ctx.nguoi).person?.hoTen).toBe('Bùi Văn Hưng');
  });

  it('so bản AI với bản người bấm "Giao việc": ghi đúng trường đã sửa (giá trị AI → giá trị người)', () => {
    const d = draftTaskFromText('Giao anh Nam lập báo cáo tuần trước thứ sáu, gấp', ctx);
    const nam = d.nguoiThucHien.giaTri!.id;
    const { daSua, giuNguyen } = editedFields(d, { tieuDe: 'Lập báo cáo tuần 49', nguoiThucHienId: nam, han: '2026-12-04', uuTien: 'KHAN', duAnId: null, phoiHop: [], danhMuc: [] });
    expect(daSua).toEqual([{ truong: 'tieuDe', ai: 'Lập báo cáo tuần', nguoi: 'Lập báo cáo tuần 49' }]);
    expect(giuNguyen).toEqual(['nguoiThucHien', 'han', 'uuTien', 'duAn', 'phoiHop', 'danhMuc']);
  });
});

describe('M30-13 — sổ đăng ký AI và bảng kê dữ liệu cá nhân (PL-18, PL-17)', () => {
  it('GIAO_VIEC_GIONG_NOI có trong sổ chức năng AI và bảng kê dữ liệu cá nhân', () => {
    expect(AI_FUNCTIONS.find((f) => f.ma === 'GIAO_VIEC_GIONG_NOI')?.nguoiQuyetDinh).toMatch(/KHÔNG BAO GIỜ tự tạo việc/);
    expect(PERSONAL_DATA_INVENTORY.find((e) => e.ma === 'GIAO_VIEC_GIONG_NOI')?.truong).toContain('AiProposal.inputText');
  });
});

/** Chữ cái ngẫu nhiên làm tên riêng để không trùng người của bài kiểm thử khác dùng chung cơ sở dữ liệu. */
const tag = () => randomUUID().replace(/[^a-f]/g, '').slice(0, 5).padEnd(5, 'x');

describe.skipIf(!hasDatabase)('M30-13 — giao việc bằng giọng nói: API (PostgreSQL)', () => {
  let t: TestApp;
  let boss: TestUser;
  let other: TestUser;
  let worker: { id: string; given: string };
  let helper: { id: string; given: string };
  let twinName: string;
  let projectId: string;
  let projectName: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectName = `Kho Bãi ${tag()}`;
    projectId = await createProject(t.prisma, projectName);
    boss = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    other = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    const person = async (fullName: string) => {
      const u = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
      await t.prisma.user.update({ where: { id: u.id }, data: { fullName } });
      return u.id;
    };
    const g1 = `Q${tag()}`;
    const g2 = `V${tag()}`;
    twinName = `T${tag()}`;
    worker = { id: await person(`Nguyễn Văn ${g1}`), given: g1 };
    helper = { id: await person(`Trần Thị ${g2}`), given: g2 };
    await person(`Lê Văn ${twinName}`);
    await person(`Phạm Quốc ${twinName}`);
  });
  afterAll(async () => {
    await t?.close();
  });

  const post = async (user: TestUser, url: string, body: object, status = 201) => {
    const res = await api(t.app, user).post(url).send(body);
    expect(res.status, `${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const taskCount = () => t.prisma.workTask.count();

  it('soạn bản nháp KHÔNG tạo việc; ghi AiProposal GIAO_VIEC_GIONG_NOI chạy MAU_CAU trong máy chủ', async () => {
    const before = await taskCount();
    const body = await post(boss, '/cong-viec/soan-tu-loi-noi', { cauNoi: `Giao anh ${worker.given} kiểm tra kho dự án ${projectName} ngày mai, phối hợp với chị ${helper.given}, gấp` });
    expect(await taskCount()).toBe(before);
    expect(body.banNhap.nguoiThucHien.giaTri.id).toBe(worker.id);
    expect(body.banNhap.duAn.giaTri.id).toBe(projectId);
    expect(body.banNhap.phoiHop.giaTri.map((p: { id: string }) => p.id)).toEqual([helper.id]);
    expect(body.banNhap.uuTien.giaTri).toBe('KHAN');
    expect(body.banNhap.tieuDe.giaTri).toBe('Kiểm tra kho');
    expect(body.nhaCungCap).toMatchObject({ ma: 'MAU_CAU', guiRaNgoai: false });
    const row = await t.prisma.aiProposal.findUniqueOrThrow({ where: { id: body.deXuatId } });
    expect(row).toMatchObject({ feature: 'GIAO_VIEC_GIONG_NOI', providerCode: 'MAU_CAU', external: false, requestedById: boss.id, reviewedAt: null });
    expect(row.inputText).toContain('kiểm tra kho');
  });

  it('hai người trùng tên → người thực hiện trống kèm danh sách chọn', async () => {
    const body = await post(boss, '/cong-viec/soan-tu-loi-noi', { cauNoi: `Nhờ anh ${twinName} dọn kho hôm nay` });
    expect(body.banNhap.nguoiThucHien.giaTri).toBeNull();
    const amb = body.banNhap.moHo.find((m: { truong: string }) => m.truong === 'nguoiThucHien');
    expect(amb.luaChon).toHaveLength(2);
  });

  it('bấm "Giao việc" tạo việc có aiProposalId; reviewed ghi đúng trường người đã sửa; dùng lại hoặc của người khác bị từ chối', async () => {
    const draft = await post(boss, '/cong-viec/soan-tu-loi-noi', { cauNoi: `Giao anh ${worker.given} lập báo cáo kho trước 20/12` });
    await post(other, '/cong-viec', { tieuDe: 'x', nguoiThucHienId: worker.id, han: draft.banNhap.han.giaTri, aiDeXuatId: draft.deXuatId }, 400);
    const before = await taskCount();
    const task = await post(boss, '/cong-viec', { tieuDe: 'Lập báo cáo kho tháng 12', nguoiThucHienId: worker.id, han: draft.banNhap.han.giaTri, uuTien: 'CAO', aiDeXuatId: draft.deXuatId });
    expect(await taskCount()).toBe(before + 1);
    expect(task.aiDeXuatId).toBe(draft.deXuatId);
    const row = await t.prisma.aiProposal.findUniqueOrThrow({ where: { id: draft.deXuatId } });
    expect(row.reviewedById).toBe(boss.id);
    const reviewed = row.reviewed as { ketQua: string; viecId: string; daSua: { truong: string; ai: unknown; nguoi: unknown }[]; giuNguyen: string[] };
    expect(reviewed.ketQua).toBe('GIAO_VIEC');
    expect(reviewed.viecId).toBe(task.id);
    expect(reviewed.daSua).toEqual([
      { truong: 'tieuDe', ai: 'Lập báo cáo kho', nguoi: 'Lập báo cáo kho tháng 12' },
      { truong: 'uuTien', ai: 'BINH_THUONG', nguoi: 'CAO' },
    ]);
    expect(reviewed.giuNguyen).toContain('nguoiThucHien');
    await post(boss, '/cong-viec', { tieuDe: 'Lần hai', nguoiThucHienId: worker.id, han: draft.banNhap.han.giaTri, aiDeXuatId: draft.deXuatId }, 409);
  });

  it('đóng hộp thoại không giao → "bỏ qua"; sau đó không giao bằng bản nháp đó được; người khác không xem được bản nháp', async () => {
    const draft = await post(boss, '/cong-viec/soan-tu-loi-noi', { cauNoi: `Giao anh ${worker.given} kiểm kê kho tuần sau` });
    expect((await api(t.app, other).get(`/cong-viec/soan-tu-loi-noi/${draft.deXuatId}`)).status).toBe(404);
    expect((await api(t.app, boss).get(`/cong-viec/soan-tu-loi-noi/${draft.deXuatId}`)).body.banNhap.nguoiThucHien.giaTri.id).toBe(worker.id);
    expect(await post(boss, `/cong-viec/soan-tu-loi-noi/${draft.deXuatId}/bo-qua`, {})).toMatchObject({ daBoQua: true });
    const row = await t.prisma.aiProposal.findUniqueOrThrow({ where: { id: draft.deXuatId } });
    expect(row.reviewed).toEqual({ ketQua: 'BO_QUA' });
    await post(boss, '/cong-viec', { tieuDe: 'x', nguoiThucHienId: worker.id, han: draft.banNhap.han.giaTri, aiDeXuatId: draft.deXuatId }, 409);
  });

  it('trợ lý nhận ý định "giao việc": trả bản nháp để mở hộp thoại, không có đường nào tự tạo việc', async () => {
    const before = await taskCount();
    const body = await post(boss, '/tro-ly/hoi', { cauHoi: `Giao anh ${worker.given} kiểm tra kho ngày mai` });
    expect(body.yDinh).toBe('SOAN_GIAO_VIEC');
    expect(body.duongDan).toBe(`cong-viec/giao?deXuat=${body.deXuatId}`);
    expect(body.banNhap.nguoiThucHien.giaTri.id).toBe(worker.id);
    expect(await taskCount()).toBe(before);
    expect((await t.prisma.aiProposal.findUniqueOrThrow({ where: { id: body.deXuatId } })).feature).toBe('GIAO_VIEC_GIONG_NOI');
  });

  it('nhà cung cấp ngoài: không gọi khi cấu hình AI ngoài tắt; bật thì chỉ nhận câu nói (đã lọc số điện thoại), không nhận danh sách người', async () => {
    const calls: unknown[][] = [];
    const provider: TaskDraftProvider = {
      code: 'NGOAI_THU',
      name: 'Nhà cung cấp ngoài giả',
      external: true,
      draftTask: async (...args) => {
        calls.push(args);
        return { tieuDe: 'Gọi nhà cung cấp', tenNguoiThucHien: worker.given, han: '2026-12-20' };
      },
    };
    const off = registerTaskDraftProvider(provider);
    const saved = await t.prisma.appSetting.findUnique({ where: { key: TRO_LY_AI_SETTING_KEY } });
    try {
      const a = await post(boss, '/cong-viec/soan-tu-loi-noi', { cauNoi: `Giao anh ${worker.given} gọi số 0912345678 ngày mai` });
      expect(calls).toHaveLength(0);
      expect(a.nhaCungCap.ma).toBe('MAU_CAU');
      await t.prisma.appSetting.upsert({ where: { key: TRO_LY_AI_SETTING_KEY }, create: { key: TRO_LY_AI_SETTING_KEY, value: { ...DEFAULT_TRO_LY_AI_CONFIG, choPhepNhaCungCapNgoai: true } }, update: { value: { ...DEFAULT_TRO_LY_AI_CONFIG, choPhepNhaCungCapNgoai: true } } });
      const b = await post(boss, '/cong-viec/soan-tu-loi-noi', { cauNoi: `Giao anh ${worker.given} gọi số 0912345678 ngày mai` });
      expect(calls).toHaveLength(1);
      expect(calls[0]).toHaveLength(2);
      expect(String(calls[0]![0])).not.toContain('0912345678');
      expect(Object.keys(calls[0]![1] as object)).toEqual(['homNay']);
      expect(b.nhaCungCap).toMatchObject({ ma: 'NGOAI_THU', guiRaNgoai: true });
      expect(b.banNhap.nguoiThucHien.giaTri.id).toBe(worker.id);
      expect((await t.prisma.aiProposal.findUniqueOrThrow({ where: { id: b.deXuatId } })).external).toBe(true);
    } finally {
      off();
      if (saved) await t.prisma.appSetting.update({ where: { key: TRO_LY_AI_SETTING_KEY }, data: { value: saved.value ?? {} } });
      else await t.prisma.appSetting.deleteMany({ where: { key: TRO_LY_AI_SETTING_KEY } });
    }
  });

  it('người giám sát tắt chức năng trong sổ AI → từ chối; tài khoản ngoài bị chặn', async () => {
    await t.prisma.aiFunctionRegistration.upsert({ where: { code: 'GIAO_VIEC_GIONG_NOI' }, create: { code: 'GIAO_VIEC_GIONG_NOI', enabled: false }, update: { enabled: false } });
    try {
      await post(boss, '/cong-viec/soan-tu-loi-noi', { cauNoi: `Giao anh ${worker.given} kiểm tra kho` }, 403);
      expect((await api(t.app, boss).get('/cau-hinh/giao-viec-giong-noi')).body).toMatchObject({ batNutMicro: true, khaDung: false });
    } finally {
      await t.prisma.aiFunctionRegistration.update({ where: { code: 'GIAO_VIEC_GIONG_NOI' }, data: { enabled: true } });
    }
    const outsider = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    await t.prisma.user.update({ where: { id: outsider.id }, data: { external: true } });
    expect((await api(t.app, outsider).post('/cong-viec/soan-tu-loi-noi').send({ cauNoi: 'Giao anh Nam kiểm tra kho' })).status).toBe(403);
  });
});
