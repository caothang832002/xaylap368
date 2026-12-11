// VC-5 (docs/74): kiểm thử bảng điều hành hồ sơ kỹ thuật — hàm thuần (trạng thái, đơn vị, hạng mục/lý trình,
// quá hạn, xu hướng theo tuần) và API thật với PostgreSQL (phạm vi dự án, lọc dự án, chặn tài khoản ngoài, khớp API M10).
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildTechnicalDashboard,
  buildWeekBuckets,
  clampWeekCount,
  extractChainageFromText,
  formatChainageRange,
  isoWeekMeta,
  isoWeekMonday,
} from '../../app/server/src/fieldwork/technical-dashboard.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

const utcDay = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const utcTs = (iso: string) => new Date(`${iso}T08:00:00.000Z`);

describe('VC-5: hàm thuần bảng điều hành hồ sơ kỹ thuật', () => {
  it('chuẩn hóa lý trình, đọc lý trình từ ô vị trí và tính cửa sổ tuần ISO', () => {
    expect(formatChainageRange(1250, null)).toBe('Km1+250');
    expect(formatChainageRange(1500, 1250)).toBe('Km1+250 – Km1+500');
    expect(formatChainageRange(null, 1500)).toBeNull();
    expect(extractChainageFromText('Mặt cầu tại Km1+250 hướng Nam')).toBe('Km1+250');
    expect(extractChainageFromText('Đoạn Km2+100 đến Km2+350')).toBe('Km2+100 – Km2+350');
    expect(extractChainageFromText('Trụ T2 thân cầu')).toBeNull();

    expect(clampWeekCount(undefined)).toBe(8);
    expect(clampWeekCount(2)).toBe(4);
    expect(clampWeekCount(40)).toBe(26);
    expect(clampWeekCount(12)).toBe(12);

    // 2026-12-10 là Thứ Năm → Thứ Hai cùng tuần là 2026-12-07 (tuần W50)
    const monday = isoWeekMonday(utcDay('2026-12-10'));
    expect(monday.toISOString().slice(0, 10)).toBe('2026-12-07');
    expect(isoWeekMeta(monday)).toEqual({ maTuan: '2026-W50', nhan: '07/12', tuNgay: '2026-12-07', denNgay: '2026-12-13' });
    const buckets = buildWeekBuckets(utcDay('2026-12-10'), 4);
    expect(buckets.map((b) => b.maTuan)).toEqual(['2026-W47', '2026-W48', '2026-W49', '2026-W50']);
  });

  it('tổng hợp đúng trạng thái, đơn vị (gộp trùng tên giữa các loại), hạng mục/lý trình, quá hạn và xu hướng tuần', () => {
    const result = buildTechnicalDashboard({
      at: utcDay('2026-12-10'),
      duAnId: null,
      weekCount: 4,
      projects: [{ id: 'p1', code: 'DA-01', name: 'Cầu giả lập 1' }],
      wbsNodes: [{ id: 'w1', projectId: 'p1', code: 'T2', name: 'Trụ T2', chainageFromM: 1200, chainageToM: 1350 }],
      partnerNames: new Map([['dt-tvgs', 'Tư vấn giám sát A']]),
      issues: [
        // Đang mở, nghiêm trọng, quá hạn 4 ngày (2026-12-06 → 2026-12-10)
        {
          id: 'i1', projectId: 'p1', number: 'TT-0001', title: 'Rỗ bê tông thân trụ', kind: 'CHAT_LUONG', severity: 'NGHIEM_TRONG',
          status: 'MO', location: 'Thân trụ T2', wbsNodeId: 'w1', responsibleName: 'Tổ bê tông 1', responsiblePartnerId: null,
          dueDate: utcDay('2026-12-06'), createdAt: utcTs('2026-11-24'), closedAt: null,
        },
        // Đã sửa chờ kiểm tra (vẫn tính đang mở, nhưng không tính quá hạn vì đã báo sửa)
        {
          id: 'i2', projectId: 'p1', number: 'TT-0002', title: 'Lan can tạm thiếu thanh', kind: 'AN_TOAN', severity: 'TRUNG_BINH',
          status: 'DA_SUA', location: 'Đoạn Km2+400', wbsNodeId: null, responsibleName: 'Tổ bê tông 1', responsiblePartnerId: null,
          dueDate: utcDay('2026-12-01'), createdAt: utcTs('2026-11-25'), closedAt: null,
        },
        // Đã đóng trong tuần W49
        {
          id: 'i3', projectId: 'p1', number: 'TT-0003', title: 'Vệ sinh hố móng', kind: 'MOI_TRUONG', severity: 'NHE',
          status: 'DONG', location: 'Hố móng M1', wbsNodeId: null, responsibleName: 'Tổ bê tông 1', responsiblePartnerId: null,
          dueDate: utcDay('2026-11-30'), createdAt: utcTs('2026-11-20'), closedAt: utcTs('2026-12-03'),
        },
        // Đã hủy — vẫn nằm trong tongTatCa & theoTrangThai, không vào bảng tắc nghẽn và xu hướng
        {
          id: 'i4', projectId: 'p1', number: 'TT-0004', title: 'Lập nhầm', kind: 'KHAC', severity: 'NHE',
          status: 'HUY', location: 'Bãi đúc', wbsNodeId: null, responsibleName: 'Tổ bê tông 1', responsiblePartnerId: null,
          dueDate: utcDay('2026-12-01'), createdAt: utcTs('2026-12-02'), closedAt: null,
        },
      ],
      rfis: [
        // Chờ trả lời, quá hạn 2 ngày, ảnh hưởng chi phí + tiến độ; tên trùng partner TVGS A
        {
          id: 'r1', projectId: 'p1', number: 'HOI-0001', subject: 'Cao độ đáy bệ trụ', status: 'CHO_TRA_LOI',
          location: 'Mặt bằng Km2+400', wbsNodeId: null, assigneeName: '  tư vấn giám sát a  ', dueDate: utcDay('2026-12-08'),
          costImpact: true, scheduleImpact: true, createdAt: utcTs('2026-12-01'), closedAt: null,
        },
        // Đã đóng trong tuần W50
        {
          id: 'r2', projectId: 'p1', number: 'HOI-0002', subject: 'Chủng loại thép neo', status: 'DONG',
          location: null, wbsNodeId: 'w1', assigneeName: 'Tư vấn giám sát A', dueDate: utcDay('2026-12-05'),
          costImpact: false, scheduleImpact: null, createdAt: utcTs('2026-11-26'), closedAt: utcTs('2026-12-08'),
        },
      ],
      submittals: [
        // Chờ trả lời, quá hạn 5 ngày — gắn recipientPartnerId dt-tvgs (gộp chung dòng TVGS A với RFI)
        {
          id: 's1', projectId: 'p1', number: 'DT-0001', title: 'Biện pháp lao dầm', kind: 'BIEN_PHAP_THI_CONG',
          status: 'CHO_TRA_LOI', recipientName: 'TVGS cũ', recipientPartnerId: 'dt-tvgs', wbsNodeId: 'w1',
          createdAt: utcTs('2026-11-24'), latestRoundDueDate: utcDay('2026-12-05'), latestRoundRespondedAt: null,
        },
        // Yêu cầu trình lại (đang mở, không tính quá hạn vì chưa gửi vòng mới)
        {
          id: 's2', projectId: 'p1', number: 'DT-0002', title: 'Cấp phối bê tông C40', kind: 'VAT_LIEU',
          status: 'TRINH_LAI', recipientName: 'Tư vấn giám sát A', recipientPartnerId: null, wbsNodeId: null,
          createdAt: utcTs('2026-12-02'), latestRoundDueDate: utcDay('2026-12-04'), latestRoundRespondedAt: utcTs('2026-12-04'),
        },
      ],
    });

    expect(result.tongHop).toMatchObject({
      tongTatCa: 8,
      tongDangMo: 5, // i1, i2, r1, s1, s2
      tongQuaHan: 3, // s1 (5d), i1 (4d), r1 (2d)
      tongDaXong: 2, // i3, r2
      tongDaHuy: 1,  // i4
      tonTai: { tong: 4, dangMo: 2, choXuLy: 1, quaHan: 1, daXong: 1, daHuy: 1, nghiemTrongDangMo: 1 },
      hoiDap: { tong: 2, dangMo: 1, choXuLy: 1, quaHan: 1, daXong: 1, daHuy: 0, coAnhHuongChiPhi: 1, coAnhHuongTienDo: 1 },
      deTrinh: { tong: 2, dangMo: 2, choXuLy: 1, quaHan: 1, daXong: 0, daHuy: 0, canTrinhLai: 1 },
    });

    // Đơn vị: TVGS A đứng đầu (2 quá hạn: r1 + s1, 3 đang mở: r1 + s1 + s2), tiếp theo Tổ bê tông 1 (1 quá hạn: i1, 2 đang mở)
    expect(result.theoDonVi).toHaveLength(2);
    expect(result.theoDonVi[0]).toMatchObject({
      ten: 'Tư vấn giám sát A',
      doiTacId: 'dt-tvgs',
      tonTaiMo: 0,
      hoiDapMo: 1,
      deTrinhMo: 2,
      dangMo: 3,
      quaHan: 2,
      quaHanMaxNgay: 5,
      daXong: 1,
      tong: 4,
    });
    expect(result.theoDonVi[1]).toMatchObject({
      ten: 'Tổ bê tông 1',
      tonTaiMo: 2,
      dangMo: 2,
      quaHan: 1,
      quaHanMaxNgay: 4,
      daXong: 1,
      tong: 3,
    });

    // Hạng mục / lý trình: WBS T2 (2 quá hạn: i1 + s1), Lý trình Km2+400 (1 quá hạn: r1, gộp cả i2 + r1), Hố móng M1, Chưa gắn (s2)
    expect(result.theoHangMucLyTrinh[0]).toMatchObject({
      loaiNhom: 'HANG_MUC',
      ten: 'T2 — Trụ T2',
      lyTrinh: 'Km1+200 – Km1+350',
      quaHan: 2,
      dangMo: 2,
      tong: 3,
    });
    expect(result.theoHangMucLyTrinh[1]).toMatchObject({
      loaiNhom: 'LY_TRINH',
      ten: 'Km2+400',
      lyTrinh: 'Km2+400',
      tonTaiMo: 1,
      hoiDapMo: 1,
      dangMo: 2,
      quaHan: 1,
      tong: 2,
    });

    // Danh sách quá hạn xếp giảm dần theo số ngày quá hạn
    expect(result.quaHan.map((q) => [q.so, q.soNgayQuaHan, q.duongDan])).toEqual([
      ['DT-0001', 5, 'du-an/p1/hien-truong/de-trinh/s1'],
      ['TT-0001', 4, 'du-an/p1/hien-truong/ton-tai/i1'],
      ['HOI-0001', 2, 'du-an/p1/hien-truong/hoi-dap/r1'],
    ]);

    // Xu hướng 4 tuần (W47..W50): cuối tuần W50 tồn đọng = 5 (đúng bằng tongDangMo)
    expect(result.xuHuongTuan).toHaveLength(4);
    expect(result.xuHuongTuan[0]).toMatchObject({ maTuan: '2026-W47', moMoi: 1, daDong: 0, tonDongCuoiTuan: 1 }); // i3
    expect(result.xuHuongTuan[1]).toMatchObject({ maTuan: '2026-W48', moMoi: 4, daDong: 0, tonDongCuoiTuan: 5 }); // i1, i2, r2, s1
    expect(result.xuHuongTuan[2]).toMatchObject({ maTuan: '2026-W49', moMoi: 2, daDong: 1, tonDongCuoiTuan: 6 }); // mở r1, s2; đóng i3
    expect(result.xuHuongTuan[3]).toMatchObject({ maTuan: '2026-W50', moMoi: 0, daDong: 1, tonDongCuoiTuan: 5 }); // đóng r2
  });
});

describe.skipIf(!hasDatabase)('VC-5: API bảng điều hành hồ sơ kỹ thuật (PostgreSQL)', () => {
  let t: TestApp;
  let projectA: string;
  let projectB: string;
  let admin: TestUser;
  let chiefA: TestUser;
  let outsiderB: TestUser;
  let supervisorExternal: TestUser;
  let partnerId: string;
  let wbsA: string;

  const fromToday = (offset: number) =>
    new Date(Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`) + offset * 86_400_000).toISOString().slice(0, 10);

  beforeAll(async () => {
    t = await createTestApp();
    projectA = await createProject(t.prisma, 'Dự án VC-5 A (giả lập)');
    projectB = await createProject(t.prisma, 'Dự án VC-5 B (giả lập)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    chiefA = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    outsiderB = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectB }]);
    supervisorExternal = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId: projectA }]);
    await t.prisma.user.update({ where: { id: supervisorExternal.id }, data: { external: true } });

    partnerId = (
      await t.prisma.partner.create({
        data: { code: `DT-VC5-${Date.now()}`, name: 'Tư vấn giám sát VC-5 (giả lập)' },
      })
    ).id;
    wbsA = (
      await t.prisma.wbsNode.create({
        data: { projectId: projectA, code: 'T5', name: 'Trụ T5 (giả lập)', kind: 'TRU', chainageFromM: 3200, chainageToM: 3350 },
      })
    ).id;

    // Tạo dữ liệu thật qua API M10 cho dự án A: 1 tồn tại nghiêm trọng, 1 RFI, 1 đề trình chờ trả lời
    await api(t.app, chiefA)
      .post(`/du-an/${projectA}/ton-tai`, {
        loai: 'CHAT_LUONG',
        mucDo: 'NGHIEM_TRONG',
        tieuDe: 'Nứt mối nối dầm T5 (giả lập)',
        viTri: 'Trụ T5',
        hangMucId: wbsA,
        nguoiChiuTrachNhiem: 'Tổ dầm A',
        hanSua: fromToday(2),
      })
      .expect(201);

    await api(t.app, chiefA)
      .post(`/du-an/${projectA}/hoi-dap`, {
        tieuDe: 'Xác nhận cao độ gối cầu (giả lập)',
        cauHoi: 'Bản vẽ K-01 lệch 10mm so với mặt cắt.',
        viTri: 'Gối cầu Km3+500',
        nguoiTraLoi: 'Tư vấn giám sát VC-5 (giả lập)',
        hanTraLoi: fromToday(1),
      })
      .expect(201);

    const sub = (
      await api(t.app, chiefA)
        .post(`/du-an/${projectA}/de-trinh`, {
          loai: 'BIEN_PHAP_THI_CONG',
          tieuDe: 'Biện pháp thi công trụ T5 (giả lập)',
          nguoiNhan: 'TVGS ghi tay',
          nguoiNhanDoiTacId: partnerId,
          hangMucId: wbsA,
        })
        .expect(201)
    ).body;
    await api(t.app, chiefA)
      .post(`/de-trinh/${sub.id}/gui`, { noiDung: 'Trình vòng 1', hanTraLoi: fromToday(3) })
      .expect(201);

    // Tạo 1 tồn tại ở dự án B (chỉ admin và outsiderB thấy)
    await api(t.app, outsiderB)
      .post(`/du-an/${projectB}/ton-tai`, {
        loai: 'AN_TOAN',
        mucDo: 'TRUNG_BINH',
        tieuDe: 'Thiếu biển cảnh báo (giả lập)',
        viTri: 'Km9+100',
        nguoiChiuTrachNhiem: 'Đội thi công B',
        hanSua: fromToday(1),
      })
      .expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('tính đúng số liệu theo dự án, khớp ngày quá hạn và khớp tổng với các API danh sách M10', async () => {
    const checkDate = fromToday(5); // sau tất cả hạn (1, 2, 3 ngày) → cả 3 phiếu ở dự án A đều quá hạn
    const res = await api(t.app, chiefA).get(`/bang-dieu-hanh-ky-thuat?duAnId=${projectA}&soTuan=6&ngay=${checkDate}`).expect(200);
    const body = res.body;

    expect(body.duAnId).toBe(projectA);
    expect(body.ngayTinh).toBe(checkDate);
    expect(body.soTuan).toBe(6);
    expect(body.xuHuongTuan).toHaveLength(6);

    // Đối chiếu trực tiếp với API gốc của M10
    const [issuesList, rfisList, submittalsList] = await Promise.all([
      api(t.app, chiefA).get(`/du-an/${projectA}/ton-tai?ngay=${checkDate}`).expect(200),
      api(t.app, chiefA).get(`/du-an/${projectA}/hoi-dap?ngay=${checkDate}`).expect(200),
      api(t.app, chiefA).get(`/du-an/${projectA}/de-trinh?ngay=${checkDate}`).expect(200),
    ]);

    expect(body.tongHop.tonTai.tong).toBe(issuesList.body.length);
    expect(body.tongHop.hoiDap.tong).toBe(rfisList.body.length);
    expect(body.tongHop.deTrinh.tong).toBe(submittalsList.body.length);
    expect(body.tongHop.tongDangMo).toBe(3);
    expect(body.tongHop.tongQuaHan).toBe(3);
    expect(body.tongHop.tonTai.nghiemTrongDangMo).toBe(1);

    // Đơn vị TVGS VC-5 gộp cả RFI (tên trùng) và Đề trình (qua recipientPartnerId)
    const tvgs = body.theoDonVi.find((u: { ten: string }) => u.ten === 'Tư vấn giám sát VC-5 (giả lập)');
    expect(tvgs).toMatchObject({ hoiDapMo: 1, deTrinhMo: 1, dangMo: 2, quaHan: 2, doiTacId: partnerId });

    // Hạng mục T5 có lý trình từ WbsNode; RFI có lý trình đọc từ vị trí Km3+500
    expect(body.theoHangMucLyTrinh).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ loaiNhom: 'HANG_MUC', maHangMuc: 'T5', lyTrinh: 'Km3+200 – Km3+350', dangMo: 2, quaHan: 2 }),
        expect.objectContaining({ loaiNhom: 'LY_TRINH', ten: 'Km3+500', lyTrinh: 'Km3+500', hoiDapMo: 1, quaHan: 1 }),
      ]),
    );

    // Quá hạn xếp giảm dần: RFI (4 ngày) > Tồn tại (3 ngày) > Đề trình (2 ngày)
    expect(body.quaHan.map((q: { loai: string; soNgayQuaHan: number }) => [q.loai, q.soNgayQuaHan])).toEqual([
      ['HOI_DAP', 4],
      ['TON_TAI', 3],
      ['DE_TRINH', 2],
    ]);
  });

  it('lọc đúng phạm vi dự án, chặn tài khoản ngoài và báo lỗi đầu vào sai', async () => {
    const checkDate = fromToday(5);
    // Chỉ huy trưởng dự án A gọi toàn phạm vi chỉ thấy đúng dự án A, không lọt dữ liệu dự án B
    const scopedA = (await api(t.app, chiefA).get(`/bang-dieu-hanh-ky-thuat?ngay=${checkDate}`).expect(200)).body;
    expect(scopedA.theoDuAn.map((p: { duAnId: string }) => p.duAnId)).toEqual([projectA]);
    expect(scopedA.tongHop.tongDangMo).toBe(3);

    // Chỉ huy trưởng dự án A không xem được dự án B → 404
    await api(t.app, chiefA).get(`/bang-dieu-hanh-ky-thuat?duAnId=${projectB}`).expect(404);

    // Quản trị xem được cả hai dự án
    const company = (await api(t.app, admin).get(`/bang-dieu-hanh-ky-thuat?ngay=${checkDate}`).expect(200)).body;
    const projectIds = company.theoDuAn.map((p: { duAnId: string }) => p.duAnId);
    expect(projectIds).toEqual(expect.arrayContaining([projectA, projectB]));

    // Tài khoản ngoài bị chặn mặc định (403)
    await api(t.app, supervisorExternal).get(`/bang-dieu-hanh-ky-thuat?duAnId=${projectA}`).expect(403);

    // Tham số sai dạng → 400 hoặc 404
    await api(t.app, chiefA).get('/bang-dieu-hanh-ky-thuat?soTuan=2').expect(400);
    await api(t.app, chiefA).get('/bang-dieu-hanh-ky-thuat?soTuan=99').expect(400);
    await api(t.app, chiefA).get('/bang-dieu-hanh-ky-thuat?ngay=khong-hop-le').expect(400);
    await api(t.app, chiefA).get('/bang-dieu-hanh-ky-thuat?duAnId=khong-phai-uuid').expect(404);
  });
});
