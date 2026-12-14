// GL-8f (docs/48; docs/46 mục M7): trang Nhắc hạn chỉ tính nguồn có loại được hỏi.
// - Lọc theo loại cho đúng các mục như khi tính cả bảng rồi lọc (mọi loại trong `cacLoai`, và lọc nhiều loại cách nhau dấu phẩy).
// - Lọc một loại không chạy nguồn của loại khác (ví dụ hỏi BAO_LANH thì không tính công nợ THANH_TOAN, HOA_DON).
// Dữ liệu giả lập; người xem chỉ có vai trò ở dự án riêng của bài, nên bài không phụ thuộc dữ liệu các tệp kiểm thử khác.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ReminderCenterService } from '../../app/server/src/reminders/reminder-center.service.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

describe.skipIf(!hasDatabase)('GL-8f: nhắc hạn chỉ tính loại được hỏi (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let accountant: TestUser;
  const NGAY = '2027-03-01';

  type Item = { loai: string; id: string; khoa: string; hetHan: string };
  type Board = { muc: Item[]; cacLoai: string[]; tongHop: { tong: number; quaHan: number; sapDenHan: number; theoLoai: Record<string, { quaHan: number; sapDenHan: number }> } };
  const board = async (query: string): Promise<Board> => {
    const res = await api(t.app, accountant).get(`/nhac-han?ngay=${NGAY}&duAnId=${projectId}${query}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as Board;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án nhắc hạn GL-8f giả lập');
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }, { role: 'GIAM_DOC_DU_AN', projectId }]);
    const bank = await createPartner(t.prisma, 'Ngân hàng Giả lập GL-8f', ['NGAN_HANG']);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập GL-8f', ['CHU_DAU_TU']);
    // Bảo lãnh và chứng chỉ đã quá hạn: luôn ra mục, không phụ thuộc mốc nhắc đang cấu hình.
    await t.prisma.guarantee.create({ data: { projectId, type: 'THUC_HIEN_HD', bankId: bank.id, letterNumber: 'BL-GL8F-01', beneficiaryId: investor.id, amount: 1_000_000_000n, issueDate: new Date('2026-01-01'), expiryDate: new Date('2027-02-20') } });
    await t.prisma.keyPersonnel.create({ data: { projectId, personName: 'Nguyễn Văn Giả Lập', role: 'CHI_HUY_TRUONG', certExpiry: new Date('2027-02-25') } });
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await t?.close();
  });

  it('GL-8f: lọc theo từng loại cho đúng các mục của bảng đầy đủ; lọc nhiều loại và bảng đếm khớp', async () => {
    const full = await board('');
    expect(full.muc.map((i) => i.loai).sort()).toEqual(['BAO_LANH', 'CHUNG_CHI']);
    for (const kind of full.cacLoai) {
      const filtered = await board(`&loai=${kind}`);
      expect(filtered.muc, kind).toEqual(full.muc.filter((i) => i.loai === kind));
    }
    const two = await board('&loai=BAO_LANH,%20CHUNG_CHI');
    expect(two.muc).toEqual(full.muc);
    expect(two.tongHop).toEqual(full.tongHop);
    const one = await board('&loai=CHUNG_CHI');
    expect(one.tongHop).toEqual({ tong: 1, quaHan: 1, sapDenHan: 0, theoLoai: { CHUNG_CHI: { quaHan: 1, sapDenHan: 0 } } });
  });

  it('GL-8f: hỏi một loại không tính nguồn của loại khác (công nợ chỉ tính khi hỏi THANH_TOAN, HOA_DON hoặc cả bảng)', async () => {
    const service = t.app.get(ReminderCenterService);
    const spy = vi.spyOn(service as unknown as { cashflowItems: (...a: unknown[]) => Promise<unknown[]> }, 'cashflowItems');
    await board('&loai=BAO_LANH');
    await board('&loai=CHUNG_CHI,NHAT_KY');
    expect(spy).not.toHaveBeenCalled();
    await board('&loai=HOA_DON');
    expect(spy).toHaveBeenCalledTimes(1);
    await board('');
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
