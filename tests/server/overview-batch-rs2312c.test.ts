// RS-2312c (rà soát 23/12; docs/59 mục 5): Tổng quan, Điều hành đọc số của MỌI dự án một lần — mỗi bảng đọc một lần cho cả danh sách,
// không còn đọc lặp theo từng dự án, từng hợp đồng (trước đây khoảng 120 truy vấn một dự án, 1.800–2.600 truy vấn cho bộ 20 dự án).
// Kiểm:
// - số truy vấn của GET /tong-quan và GET /tong-quan/den-suc-khoe KHÔNG tăng theo số dự án (2 dự án và 6 dự án cùng dạng dữ liệu);
// - số không đổi: dòng của một dự án giống nhau khi xem cùng 1 dự án hay cùng 6 dự án; đèn của danh sách đúng bằng đèn khi hỏi riêng
//   từng dự án (`?duAnId=`).
// Đo trên máy làm việc với 7 dự án của bộ công ty giả lập: 850 → 196 truy vấn mỗi lần gọi, kết quả trả về giống hệt từng ký tự.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const TR = 1_000_000n;
const AT = '2026-12-15';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
let counting = false;
let queries = 0;
const ClientProto = (pg as Json).Client.prototype;
const originalQuery = ClientProto.query;

describe.skipIf(!hasDatabase)('RS-2312c: tổng quan gom truy vấn theo danh sách dự án (PostgreSQL)', () => {
  let t: TestApp;
  const projects: string[] = [];
  let editor: TestUser;
  let director: TestUser;
  let one: TestUser;
  let two: TestUser;
  let six: TestUser;

  const countQueries = async (user: TestUser, path: string) => {
    await api(t.app, user).get(path).expect(200); // lần đầu: nạp cấu hình, kết nối
    queries = 0;
    counting = true;
    const body = (await api(t.app, user).get(path).expect(200)).body;
    counting = false;
    return { body, queries };
  };

  beforeAll(async () => {
    ClientProto.query = function (this: unknown, ...args: unknown[]) {
      if (counting) queries += 1;
      return originalQuery.apply(this, args);
    };
    t = await createTestApp();
    for (let i = 0; i < 6; i++) projects.push(await createProject(t.prisma, `Dự án giả lập RS-2312c số ${i + 1}`));
    editor = await createUser(t.prisma, projects.map((projectId) => ({ role: 'PHONG_HOP_DONG' as const, projectId })));
    director = await createUser(t.prisma, projects.map((projectId) => ({ role: 'GIAM_DOC_DU_AN' as const, projectId })));
    one = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: projects[0] }]);
    two = await createUser(t.prisma, projects.slice(0, 2).map((projectId) => ({ role: 'GIAM_DOC_DU_AN' as const, projectId })));
    six = await createUser(t.prisma, projects.map((projectId) => ({ role: 'GIAM_DOC_DU_AN' as const, projectId })));
    const investorId = (await createPartner(t.prisma, 'Chủ đầu tư giả lập (RS-2312c)', ['CHU_DAU_TU'])).id;
    const selfId = (await createPartner(t.prisma, 'Xây lắp 368 (giả lập, RS-2312c)', ['THANH_VIEN_LIEN_DANH'], true)).id;
    // Mỗi dự án cùng một dạng: một hợp đồng nhận thầu đã hiệu lực có một dòng BOQ, một khoản tạm ứng đã cấp một phần.
    for (const [i, projectId] of projects.entries()) {
      const c = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so: `HĐ-RS2312C-${i + 1}`, ngayKy: '2026-08-01', benGiaoId: investorId, benNhanId: selfId, giaTri: `${(i + 1) * 100}000000`, thueGtgtPhanVan: 1000, phan: [{ ma: 'P1', ten: 'Phần đường', loaiGia: 'DON_GIA_CO_DINH' }] });
      await api(t.app, editor).post(`/phien-ban/${c.versions[0].id}/boq`, { phanId: c.parts[0].id, noiDung: 'Đắp nền (giả lập)', donVi: 'm3', khoiLuong: '100', donGia: '1000000' }).expect(201);
      await activateViaApi(t.app, editor, director, c.versions[0].id, { ngayHieuLuc: '2026-08-01' });
      const a = await t.prisma.advance.create({ data: { projectId, contractId: c.id, agreedAmount: 50n * TR, recoveryMethod: 'NHAP_TAY' } });
      await t.prisma.advanceDisbursement.create({ data: { projectId, advanceId: a.id, date: new Date('2026-08-10T00:00:00.000Z'), amount: BigInt(i + 1) * 10n * TR, document: 'UNC giả lập', status: 'DA_DUYET', createdById: director.id } });
    }
  }, 120_000);

  afterAll(async () => {
    ClientProto.query = originalQuery;
    await t?.close();
  });

  it('RS-2312c: số truy vấn của GET /tong-quan và GET /tong-quan/den-suc-khoe không tăng theo số dự án', async () => {
    for (const path of [`/tong-quan?ngay=${AT}`, `/tong-quan/den-suc-khoe?ngay=${AT}`]) {
      const small = await countQueries(two, path);
      const big = await countQueries(six, path);
      expect(small.body.duAn).toHaveLength(2);
      expect(big.body.duAn).toHaveLength(6);
      // Trước RS-2312c mỗi dự án thêm khoảng 20–120 truy vấn; nay cùng dạng dữ liệu thì cùng số truy vấn (cho phép lệch rất nhỏ).
      expect(big.queries - small.queries, path).toBeLessThanOrEqual(2);
    }
  }, 60_000);

  it('RS-2312c: số không đổi — dòng của dự án giống nhau khi xem 1 hay 6 dự án; đèn của danh sách bằng đèn hỏi riêng từng dự án', async () => {
    const alone = (await api(t.app, one).get(`/tong-quan?ngay=${AT}`).expect(200)).body;
    const all = (await api(t.app, six).get(`/tong-quan?ngay=${AT}`).expect(200)).body;
    expect(alone.duAn).toHaveLength(1);
    expect(all.duAn.find((r: Json) => r.duAnId === projects[0])).toEqual(alone.duAn[0]);
    // Số từng dự án đúng theo dữ liệu đã tạo: giá trị hợp đồng phần 368 và tạm ứng chưa thu hồi.
    for (const [i, projectId] of projects.entries()) {
      const row = all.duAn.find((r: Json) => r.duAnId === projectId);
      expect(row.giaTriHopDong368).toBe(`${(i + 1) * 100}000000`);
      expect(row.tamUngNhanChuaThuHoi368).toBe(`${(i + 1) * 10}000000`);
    }
    const lights = (await api(t.app, six).get(`/tong-quan/den-suc-khoe?ngay=${AT}`).expect(200)).body;
    for (const projectId of projects) {
      const single = (await api(t.app, six).get(`/tong-quan/den-suc-khoe?ngay=${AT}&duAnId=${projectId}`).expect(200)).body;
      expect(single.duAn).toHaveLength(1);
      expect(lights.duAn.find((r: Json) => r.duAnId === projectId)).toEqual(single.duAn[0]);
      expect(all.duAn.find((r: Json) => r.duAnId === projectId).den).toEqual(single.duAn[0].den);
    }
  }, 60_000);
});
