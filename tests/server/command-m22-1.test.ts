// M22-1 (docs/55 mục 3.1, 3.5, 4.1, 4.8, 5): trung tâm điều hành — việc cần xử lý.
// Kiểm thử M22 số 1 (gom, một bản ghi một việc, xếp hạng, che tiền, phạm vi, ẩn tạm) và số 2 (giao việc chỉ điền sẵn form M20).
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  buildAttentionItems,
  DEFAULT_TRO_LY_AI_CONFIG,
  isHidden,
  rankAttentionItems,
  TroLyAiConfigInput,
  type ReminderLike,
} from '../../app/server/src/command/attention.js';
import { ReminderCenterService } from '../../app/server/src/reminders/reminder-center.service.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

// Vai trò toàn công ty đọc trung tâm nhắc hạn trên toàn bộ dữ liệu kiểm thử: chậm khi máy tải nặng.
const SLOW = 120_000;
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const r = (over: Partial<ReminderLike> & Pick<ReminderLike, 'loai' | 'id'>): ReminderLike => ({
  duAnId: 'p1',
  moTa: `Mục ${over.id}`,
  hetHan: day('2027-01-10'),
  muc: { kind: 'MOC', moc: 15, daysLeft: 10 },
  khoa: `${over.loai}:${over.id}:MOC-15`,
  ...over,
});
const late = (days: number) => ({ kind: 'QUA_HAN' as const, daysLeft: -days });

describe('M22-1: việc cần xử lý — hàm thuần (kiểm thử M22 số 1)', () => {
  it('một bản ghi nguồn chỉ thành một việc: gộp các cảnh báo cùng bản ghi, lấy mức cao nhất', () => {
    const items = buildAttentionItems(
      [r({ loai: 'TIEN_DO', id: 'a' }), r({ loai: 'TIEN_DO', id: 'a', muc: late(3), khoa: 'TIEN_DO:a:QUA_HAN' }), r({ loai: 'TIEN_DO', id: 'b' }), r({ loai: 'CHI_PHI', id: 'a' })],
      () => true,
    );
    expect(items).toHaveLength(3);
    const a = items.find((i) => i.khoa === 'TIEN_DO:a')!;
    expect(a).toMatchObject({ muc: 'DO', soCanhBao: 2, soNgayQuaHan: 3, khoaNhac: 'TIEN_DO:a:QUA_HAN', deXuat: expect.stringMatching(/chỉ huy trưởng/) });
    expect(a.lyDo).toMatch(/quá hạn 3 ngày/);
    expect(items.find((i) => i.khoa === 'TIEN_DO:b')!.muc).toBe('VANG');
  });

  it('xếp hạng: đỏ trước vàng → loại ưu tiên → quá hạn lâu hơn → số tiền lớn hơn → hạn sớm hơn', () => {
    const items = buildAttentionItems(
      [
        r({ loai: 'TON_TAI', id: 'vang-ton-tai' }),
        r({ loai: 'TON_TAI', id: 'do-ton-tai', muc: late(30) }),
        r({ loai: 'THANH_TOAN', id: 'do-tien-nho', muc: late(5), soTien: 1_000_000n }),
        r({ loai: 'THANH_TOAN', id: 'do-tien-lon', muc: late(5), soTien: 9_000_000n }),
        r({ loai: 'THANH_TOAN', id: 'do-lau', muc: late(9), soTien: 1n }),
        r({ loai: 'MOC_HOP_DONG', id: 'do-moc', muc: late(1) }),
      ],
      () => true,
    );
    const order = rankAttentionItems(items, DEFAULT_TRO_LY_AI_CONFIG.uuTien).map((i) => i.nguonId);
    expect(order).toEqual(['do-moc', 'do-lau', 'do-tien-lon', 'do-tien-nho', 'do-ton-tai', 'vang-ton-tai']);
    // Đổi thứ tự ưu tiên trong cấu hình: tồn tại lên đầu.
    expect(rankAttentionItems(items, ['TON_TAI']).map((i) => i.nguonId).slice(0, 2)).toEqual(['do-ton-tai', 'do-lau']);
  });

  it('người không xem được tiền: số tiền null và không bị xếp theo tiền (xếp theo hạn)', () => {
    const items = buildAttentionItems(
      [
        r({ loai: 'THANH_TOAN', id: 'nho-han-som', muc: late(5), hetHan: day('2026-11-01'), soTien: 1n }),
        r({ loai: 'THANH_TOAN', id: 'lon-han-muon', muc: late(5), hetHan: day('2026-11-02'), soTien: 99_000_000n }),
      ],
      () => false,
    );
    expect(items.every((i) => i.soTien === null)).toBe(true);
    expect(rankAttentionItems(items, DEFAULT_TRO_LY_AI_CONFIG.uuTien).map((i) => i.nguonId)).toEqual(['nho-han-som', 'lon-han-muon']);
    const seen = buildAttentionItems([r({ loai: 'THANH_TOAN', id: 'x', soTien: 5n })], () => true);
    expect(seen[0]!.soTien).toBe(5n);
  });

  it('ẩn đến ngày: còn ẩn trước ngày đó; đến ngày thì hiện lại; mức nặng lên thì hiện lại ngay', () => {
    const state = { itemKey: 'BAO_HIEM:x', level: 'VANG' as const, status: 'TAM_AN' as const, hiddenUntil: day('2027-01-05'), workTaskId: null };
    expect(isHidden(state, 'VANG', day('2027-01-04'))).toBe(true);
    expect(isHidden(state, 'VANG', day('2027-01-05'))).toBe(false);
    expect(isHidden(state, 'DO', day('2027-01-04'))).toBe(false);
    expect(isHidden({ ...state, status: 'DA_XEM', hiddenUntil: null }, 'VANG', day('2027-01-04'))).toBe(false);
    expect(isHidden(undefined, 'DO', day('2027-01-04'))).toBe(false);
  });

  it('cấu hình troLyAi: mặc định nhà cung cấp ngoài tắt, 30 việc, bản tin 06:30; từ chối giờ sai và loại lặp', () => {
    expect(DEFAULT_TRO_LY_AI_CONFIG).toMatchObject({ choPhepNhaCungCapNgoai: false, soViecToiDa: 30, gioBanTinSang: '06:30', batDieuHanh: true });
    expect(TroLyAiConfigInput.safeParse(DEFAULT_TRO_LY_AI_CONFIG).success).toBe(true);
    expect(TroLyAiConfigInput.safeParse({ ...DEFAULT_TRO_LY_AI_CONFIG, gioBanTinSang: '25:00' }).success).toBe(false);
    expect(TroLyAiConfigInput.safeParse({ ...DEFAULT_TRO_LY_AI_CONFIG, uuTien: ['TON_TAI', 'TON_TAI'] }).success).toBe(false);
  });
});

describe.skipIf(!hasDatabase)('M22-1: trung tâm điều hành (PostgreSQL)', () => {
  let t: TestApp;
  let center: ReminderCenterService;
  let projectA: string;
  let projectB: string;
  let director: TestUser;
  let chief: TestUser;
  let editor: TestUser;
  let staff: TestUser;
  let external: TestUser;
  let admin: TestUser;
  let policyA: string;
  let policyB: string;
  const base = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
  const plus = (n: number) => new Date(base.getTime() + n * 86_400_000).toISOString().slice(0, 10);
  const policy = (so: string, den: string) => ({ loai: 'BEN_THU_BA', benCoNghiaVu: 'NHA_THAU', tenBenMua: 'Xây lắp 368 (giả lập)', doanhNghiepBaoHiem: 'Bảo hiểm Giả lập Omega', soHopDong: so, hieuLucTu: plus(-300), hieuLucDen: den });
  const list = async (u: TestUser, q: string) => (await api(t.app, u).get(`/dieu-hanh/viec-can-xu-ly?${q}`).expect(200)).body;

  beforeAll(async () => {
    t = await createTestApp();
    center = t.app.get(ReminderCenterService);
    projectA = await createProject(t.prisma, 'Dự án điều hành A giả lập');
    projectB = await createProject(t.prisma, 'Dự án điều hành B giả lập');
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: projectA }, { role: 'PHONG_HOP_DONG', projectId: projectB }]);
    staff = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    external = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId: projectA }]);
    await t.prisma.user.update({ where: { id: external.id }, data: { external: true } });
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    policyA = (await api(t.app, editor).post(`/du-an/${projectA}/bao-hiem`, policy('BH-DH-A', plus(10))).expect(201)).body.id;
    policyB = (await api(t.app, editor).post(`/du-an/${projectB}/bao-hiem`, policy('BH-DH-B', plus(12))).expect(201)).body.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('gom từ nguồn thật (bảo hiểm sắp hết hạn) theo phạm vi: chỉ huy trưởng dự án A không thấy việc của dự án B', async () => {
    const a = await list(director, `duAnId=${projectA}`);
    expect(a.quyTacXepHang).toMatch(/đỏ trước vàng/);
    const item = a.viec.find((v: { khoa: string }) => v.khoa === `BAO_HIEM:${policyA}`);
    expect(item).toMatchObject({ loai: 'BAO_HIEM', muc: 'VANG', duAnId: projectA, soTien: null, trangThai: null, daGiaoViec: null, deXuat: expect.stringMatching(/gia hạn bảo hiểm/) });
    expect(item.lyDo).toMatch(/BH-DH-A.*còn 10 ngày/);
    expect((await list(director, `duAnId=${projectB}`)).viec.map((v: { khoa: string }) => v.khoa)).toContain(`BAO_HIEM:${policyB}`);

    const mine = await list(chief, '');
    expect(mine.viec.map((v: { khoa: string }) => v.khoa)).toContain(`BAO_HIEM:${policyA}`);
    expect(mine.viec.some((v: { duAnId: string }) => v.duAnId === projectB)).toBe(false);
    expect((await list(chief, `duAnId=${projectB}`)).viec).toEqual([]);
  }, SLOW);

  it('quyền và tài khoản ngoài: không có DIEU_HANH_XEM hoặc là tài khoản ngoài thì bị chặn', async () => {
    await api(t.app, staff).get('/dieu-hanh/viec-can-xu-ly').expect(403);
    await api(t.app, editor).get('/dieu-hanh/viec-can-xu-ly').expect(403);
    await api(t.app, external).get('/dieu-hanh/viec-can-xu-ly').expect(403);
    await api(t.app, external).put('/dieu-hanh/viec-can-xu-ly/trang-thai', { khoa: `BAO_HIEM:${policyA}`, trangThai: 'DA_XEM' }).expect(403);
  }, SLOW);

  it('tiền theo quyền gốc: người có DONG_TIEN_XEM thấy số và được xếp theo tiền (ghi nhật ký truy cập); chỉ huy trưởng thấy null', async () => {
    const fake = (duAnId: string) => async () => ({
      muc: [
        { loai: 'THANH_TOAN' as const, id: `${duAnId}-nho`, duAnId, moTa: 'Còn phải thu (giả lập) nhỏ', hetHan: day('2026-01-01'), muc: late(5), khoa: 'x1', soTien: 2_000_000n },
        { loai: 'THANH_TOAN' as const, id: `${duAnId}-lon`, duAnId, moTa: 'Còn phải thu (giả lập) lớn', hetHan: day('2026-01-02'), muc: late(5), khoa: 'x2', soTien: 7_000_000n },
      ],
    });
    const spy = vi.spyOn(center, 'board');
    spy.mockImplementationOnce(fake(projectA) as never);
    const seen = await list(director, `duAnId=${projectA}`);
    expect(seen.viec.map((v: { soTien: string | null }) => v.soTien)).toEqual(['7000000', '2000000']);
    const logs = await t.prisma.accessLog.findMany({ where: { userId: director.id, path: 'dieu-hanh/viec-can-xu-ly' } });
    expect(logs.length).toBeGreaterThan(0);
    expect(logs[0]).toMatchObject({ kind: 'XEM_NHAY_CAM', category: 'CONG_NO' });

    spy.mockImplementationOnce(fake(projectA) as never);
    const hidden = await list(chief, '');
    expect(hidden.viec.map((v: { soTien: string | null }) => v.soTien)).toEqual([null, null]);
    expect(hidden.viec.map((v: { nguonId: string }) => v.nguonId)).toEqual([`${projectA}-nho`, `${projectA}-lon`]); // không xếp theo tiền: theo hạn
    expect(await t.prisma.accessLog.count({ where: { userId: chief.id, path: 'dieu-hanh/viec-can-xu-ly' } })).toBe(0);

    spy.mockImplementationOnce(fake(projectB) as never);
    expect((await list(chief, '')).viec).toEqual([]); // việc của dự án ngoài phạm vi bị bỏ
    spy.mockRestore();
  }, SLOW);

  it('ẩn đến ngày: ẩn khỏi danh sách, đến đúng ngày thì hiện lại; mức nặng lên (quá hạn) thì hiện lại sớm', async () => {
    const key = `BAO_HIEM:${policyA}`;
    await api(t.app, chief).put('/dieu-hanh/viec-can-xu-ly/trang-thai', { khoa: key, trangThai: 'TAM_AN' }).expect(400);
    await api(t.app, chief).put('/dieu-hanh/viec-can-xu-ly/trang-thai', { khoa: key, trangThai: 'TAM_AN', anDenNgay: plus(0) }).expect(400);
    await api(t.app, chief).put('/dieu-hanh/viec-can-xu-ly/trang-thai', { khoa: `BAO_HIEM:${policyB}`, trangThai: 'DA_XEM' }).expect(404);
    await api(t.app, chief).put('/dieu-hanh/viec-can-xu-ly/trang-thai', { khoa: key, trangThai: 'TAM_AN', anDenNgay: plus(5) }).expect(200);
    const now = await list(chief, `duAnId=${projectA}`);
    expect(now.viec.map((v: { khoa: string }) => v.khoa)).not.toContain(key);
    expect(now.tongHop.dangAn).toBeGreaterThanOrEqual(1);
    expect((await list(chief, `duAnId=${projectA}&ngay=${plus(4)}`)).viec.map((v: { khoa: string }) => v.khoa)).not.toContain(key);
    expect((await list(chief, `duAnId=${projectA}&ngay=${plus(5)}`)).viec.map((v: { khoa: string }) => v.khoa)).toContain(key);
    // Ẩn lâu hơn hạn bảo hiểm: khi quá hạn (mức đỏ) thì hiện lại dù chưa tới ngày.
    await api(t.app, chief).put('/dieu-hanh/viec-can-xu-ly/trang-thai', { khoa: key, trangThai: 'TAM_AN', anDenNgay: plus(30) }).expect(200);
    expect((await list(chief, `duAnId=${projectA}&ngay=${plus(9)}`)).viec.map((v: { khoa: string }) => v.khoa)).not.toContain(key);
    const red = (await list(chief, `duAnId=${projectA}&ngay=${plus(11)}`)).viec.find((v: { khoa: string }) => v.khoa === key);
    expect(red).toMatchObject({ muc: 'DO', trangThai: 'TAM_AN' });
    // Người khác không bị ảnh hưởng bởi trạng thái của chỉ huy trưởng.
    expect((await list(director, `duAnId=${projectA}`)).viec.map((v: { khoa: string }) => v.khoa)).toContain(key);
    await api(t.app, chief).put('/dieu-hanh/viec-can-xu-ly/trang-thai', { khoa: key, trangThai: 'BO_DANH_DAU' }).expect(200);
    expect((await list(chief, `duAnId=${projectA}`)).viec.find((v: { khoa: string }) => v.khoa === key)).toMatchObject({ trangThai: null });
  }, SLOW);

  it('kiểm thử M22 số 2: "Giao việc" chỉ trả dữ liệu điền sẵn, không tạo việc M20; gửi xong ghi "đã giao việc" kèm liên kết', async () => {
    const key = `BAO_HIEM:${policyA}`;
    const before = await t.prisma.workTask.count({ where: { assignerId: director.id } });
    const item = (await list(director, `duAnId=${projectA}`)).viec.find((v: { khoa: string }) => v.khoa === key);
    expect(item.giaoViec).toMatchObject({ duAnId: projectA, han: plus(10), lienKet: null });
    expect(item.giaoViec.tieuDe).toMatch(/gia hạn bảo hiểm.*BH-DH-A/);
    const params = new URLSearchParams(item.giaoViec.duongDan.split('?')[1]);
    expect(item.giaoViec.duongDan.startsWith('cong-viec/giao?')).toBe(true);
    expect(params.get('dieuHanh')).toBe(key);
    expect(params.get('duAnId')).toBe(projectA);
    expect(await t.prisma.workTask.count({ where: { assignerId: director.id } })).toBe(before);

    // Người giao bấm gửi ở form M20 → việc được tạo; form ghi trạng thái DA_GIAO_VIEC.
    const task = (await api(t.app, director).post('/cong-viec', { tieuDe: item.giaoViec.tieuDe, han: item.giaoViec.han, nguoiThucHienId: editor.id, duAnId: projectA }).expect(201)).body;
    const other = (await api(t.app, chief).post('/cong-viec', { tieuDe: 'Việc của người khác giả lập', han: plus(3), nguoiThucHienId: chief.id, duAnId: projectA }).expect(201)).body;
    await api(t.app, director).put('/dieu-hanh/viec-can-xu-ly/trang-thai', { khoa: key, trangThai: 'DA_GIAO_VIEC' }).expect(400);
    await api(t.app, director).put('/dieu-hanh/viec-can-xu-ly/trang-thai', { khoa: key, trangThai: 'DA_GIAO_VIEC', viecId: other.id }).expect(400);
    await api(t.app, director).put('/dieu-hanh/viec-can-xu-ly/trang-thai', { khoa: key, trangThai: 'DA_GIAO_VIEC', viecId: task.id }).expect(200);
    const after = (await list(director, `duAnId=${projectA}`)).viec.find((v: { khoa: string }) => v.khoa === key);
    expect(after).toMatchObject({ trangThai: 'DA_GIAO_VIEC', daGiaoViec: { id: task.id, so: task.so, duongDan: `cong-viec/${task.id}` } });
  }, SLOW);

  it('cấu hình troLyAi: chỉ AI_QUAN_TRI sửa được; số việc tối đa và thứ tự ưu tiên có tác dụng; tắt trung tâm thì bị chặn', async () => {
    const current = (await api(t.app, director).get('/cau-hinh/tro-ly-ai').expect(200)).body;
    expect(current.macDinh.choPhepNhaCungCapNgoai).toBe(false);
    const { macDinh: _m, ...config } = current;
    await api(t.app, director).put('/cau-hinh/tro-ly-ai', config).expect(403);
    await api(t.app, admin).put('/cau-hinh/tro-ly-ai', { ...config, soViecToiDa: 0 }).expect(400);
    try {
      await api(t.app, admin).put('/cau-hinh/tro-ly-ai', { ...config, soViecToiDa: 1 }).expect(200);
      const one = await list(director, `duAnId=${projectA}`);
      expect(one.viec).toHaveLength(1);
      expect(one.tongHop.hienToiDa).toBe(1);
      await api(t.app, admin).put('/cau-hinh/tro-ly-ai', { ...config, batDieuHanh: false }).expect(200);
      await api(t.app, director).get('/dieu-hanh/viec-can-xu-ly').expect(403);
    } finally {
      await api(t.app, admin).put('/cau-hinh/tro-ly-ai', config).expect(200);
    }
  }, SLOW);
});
