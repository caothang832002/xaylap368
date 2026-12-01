// M20-4 (docs/53 mục 3.4, 4.7, 4.8, 4.9, 5; kiểm thử M20 số 14): báo cáo định kỳ — dữ liệu và API.
// Kiểm tra: hàm thuần kỳ/hạn nộp/che tiền; mẫu & phần (xem trước); mỗi mẫu – đối tượng – kỳ đúng một bản;
// phần bắt buộc trống không nộp được; nộp chụp số liệu (đổi số gốc không đổi báo cáo đã nộp); che tiền null theo người xem;
// nộp trễ và trả lại nộp lại tính theo lần nộp đầu; kế hoạch kỳ sau sinh việc nguồn BAO_CAO (áp tự nhận quản lý/trưởng đơn vị);
// khối tham khảo đơn vị; việc riêng tư không lộ chi tiết; nhắc đến hạn, quá hạn, chờ xem; tệp đính kèm; chặn tài khoản ngoài.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import type { UserContext } from '../../app/server/src/access/user-context.js';
import { ReminderCenterService } from '../../app/server/src/reminders/reminder-center.service.js';
import {
  redactAutoSections,
  type AutoSectionsSnapshot,
} from '../../app/server/src/work/periodic-report-metrics.js';
import {
  computeReportDueAt,
  isSubmissionLate,
  periodForDate,
} from '../../app/server/src/work/periodic-report-schedule.js';
import type { WorkCalendar } from '../../app/server/src/work/work-calendar.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner } from './helpers/fixtures.js';

const WEEKDAY: WorkCalendar = { ngayLamViec: [1, 2, 3, 4, 5], ngayNghi: ['2026-09-02'] };

describe('M20-4: hàm thuần kỳ báo cáo, hạn nộp theo lịch làm việc và lớp che theo người xem', () => {
  it('tính kỳ TUAN (ISO T2–CN), THANG (tháng 2 ngắn), QUY chính xác', () => {
    expect(periodForDate('TUAN', '2026-11-25')).toEqual({
      periodKey: '2026-W48',
      from: '2026-11-23',
      to: '2026-11-29',
    });
    expect(periodForDate('THANG', '2026-02-14')).toEqual({
      periodKey: '2026-02',
      from: '2026-02-01',
      to: '2026-02-28',
    });
    expect(periodForDate('QUY', '2026-11-01')).toEqual({
      periodKey: '2026-Q4',
      from: '2026-10-01',
      to: '2026-12-31',
    });
  });

  it('tính hạn nộp theo lịch làm việc: rơi ngày lễ hoặc cuối tuần thì dời sang ngày làm việc kế tiếp', () => {
    const week = periodForDate('TUAN', '2026-11-25');
    // Thứ sáu 27/11/2026 17:00 (+07) = 10:00Z
    expect(computeReportDueAt('TUAN', week, 5, '17:00', WEEKDAY).toISOString()).toBe('2026-11-27T10:00:00.000Z');
    // Thứ tư 02/09/2026 là ngày lễ → dời sang thứ năm 03/09/2026 17:00 (+07)
    const holidayWeek = periodForDate('TUAN', '2026-09-02');
    expect(computeReportDueAt('TUAN', holidayWeek, 3, '17:00', WEEKDAY).toISOString()).toBe('2026-09-03T10:00:00.000Z');
    // Tháng 2/2026 ngày 31 kẹp về 28/02 (thứ bảy) → dời sang thứ hai 02/03/2026
    const feb = periodForDate('THANG', '2026-02-10');
    expect(computeReportDueAt('THANG', feb, 31, '16:30', WEEKDAY).toISOString()).toBe('2026-03-02T09:30:00.000Z');
  });

  it('kiểm tra nộp trễ so mốc hạn chính xác tới từng mili-giây', () => {
    const due = new Date('2026-11-27T10:00:00.000Z');
    expect(isSubmissionLate(new Date('2026-11-27T10:00:00.000Z'), due)).toBe(false);
    expect(isSubmissionLate(new Date('2026-11-27T10:00:00.001Z'), due)).toBe(true);
  });

  it('che số liệu tiền theo quyền của người xem và ẩn chi tiết việc riêng tư với người ngoài', () => {
    const projectId = '11111111-1111-1111-1111-111111111111';
    const raw: AutoSectionsSnapshot = {
      tinhLuc: '2026-11-27T08:00:00.000Z',
      phan: {
        s1: {
          loai: 'SO_LIEU_DU_AN',
          ghiChu: null,
          muc: [
            {
              ma: 'THU_TIEN',
              ten: 'Tiền thực thu',
              daChe: false,
              quyenXemTien: 'DONG_TIEN_XEM',
              soLuong: 1,
              giaTri: '300000000',
              chiTiet: [{ id: 'c1', nhan: 'Thu đợt 1', ngay: '2026-11-24', giaTri: '300000000', duongDan: null }],
            },
          ],
        },
        s2: {
          loai: 'VIEC_TRONG_KY',
          tongHop: { hoanThanh: 2, dangLam: 0, quaHan: 0, riengTu: 1, tuKeHoachKyTruoc: 0 },
          hoanThanh: [
            {
              id: 't1',
              so: 'CV-00001',
              tieuDe: 'Việc thường',
              trangThai: 'HOAN_THANH',
              nguoiThucHienId: 'u-author',
              nguoiThucHien: 'An',
              hanHieuLuc: '2026-11-27T16:59:59.999Z',
              lucHoanThanh: '2026-11-26T08:00:00.000Z',
              nguon: 'TAY',
              phanTram: 100,
              duongDan: 'cong-viec/t1',
            },
            {
              id: 't2',
              so: 'CV-00002',
              tieuDe: 'Việc riêng tư nhạy cảm',
              trangThai: 'HOAN_THANH',
              nguoiThucHienId: 'u-author',
              nguoiThucHien: 'An',
              hanHieuLuc: '2026-11-27T16:59:59.999Z',
              lucHoanThanh: '2026-11-26T09:00:00.000Z',
              nguon: 'TAY',
              phanTram: 100,
              duongDan: 'cong-viec/t2',
              _riengTu: true,
              _lienQuanIds: ['u-author'],
            },
          ],
          dangLam: [],
          quaHan: [],
          tuKeHoachKyTruoc: [],
        },
      },
    };

    const viewerNoMoney: UserContext = {
      userId: 'u-other',
      username: 'other',
      fullName: 'Khác',
      external: false,
      roles: [{ role: 'CHI_HUY_TRUONG', projectId }],
      grants: [],
    };
    const masked = redactAutoSections(raw, viewerNoMoney, projectId)!;
    const projSec = masked.phan.s1;
    expect(projSec.loai).toBe('SO_LIEU_DU_AN');
    if (projSec.loai === 'SO_LIEU_DU_AN') {
      expect(projSec.muc[0].daChe).toBe(true);
      expect(projSec.muc[0].giaTri).toBeNull();
      expect(projSec.muc[0].chiTiet?.[0].giaTri).toBeNull();
    }
    const workSec = masked.phan.s2;
    expect(workSec.loai).toBe('VIEC_TRONG_KY');
    if (workSec.loai === 'VIEC_TRONG_KY') {
      expect(workSec.tongHop.riengTu).toBe(1);
      expect(workSec.hoanThanh.map((t) => t.id)).toEqual(['t1']);
    }

    const viewerWithMoney: UserContext = {
      userId: 'u-dir',
      username: 'dir',
      fullName: 'Giám đốc',
      external: false,
      roles: [{ role: 'GIAM_DOC_DU_AN', projectId }],
      grants: [],
    };
    const visible = redactAutoSections(raw, viewerWithMoney, projectId)!;
    if (visible.phan.s1.loai === 'SO_LIEU_DU_AN') {
      expect(visible.phan.s1.muc[0].daChe).toBe(false);
      expect(visible.phan.s1.muc[0].giaTri).toBe('300000000');
    }
  });
});

describe.skipIf(!hasDatabase)('M20-4: báo cáo định kỳ — API đầy đủ và kiểm thử M20 số 14 (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let partyAId: string;
  let unitId: string;
  let childUnitId: string;
  let hr: TestUser;
  let board: TestUser;
  let director: TestUser;
  let commander: TestUser;
  let contractStaff: TestUser;
  let unitHead: TestUser;
  let staffA: TestUser;
  let staffB: TestUser;
  let outsider: TestUser;
  let external: TestUser;

  async function call(method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method.toUpperCase()} ${url} → ${JSON.stringify(res.body)}`).toBe(status);
    return res.body as Record<string, unknown>;
  }

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, uniq('DA-BaoCao'));

    const unit = await t.prisma.orgUnit.create({
      data: { code: uniq('DV-CHINH'), name: 'Phòng Kỹ thuật giả lập', type: 'PHONG', validFrom: new Date('2026-01-01') },
    });
    unitId = unit.id;
    const childUnit = await t.prisma.orgUnit.create({
      data: { code: uniq('DV-CON'), name: 'Ban chỉ huy hiện trường', type: 'BAN_CHI_HUY', parentId: unitId, validFrom: new Date('2026-01-01') },
    });
    childUnitId = childUnit.id;

    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    commander = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    contractStaff = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    unitHead = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    staffA = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    staffB = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    external = await createUser(t.prisma, [{ role: 'THAU_PHU', projectId }]);
    await t.prisma.user.update({ where: { id: external.id }, data: { external: true } });

    const headEmp = await t.prisma.employee.create({
      data: { code: uniq('NV-TDV'), fullName: 'Trưởng phòng giả', orgUnitId: unitId, userId: unitHead.id },
    });
    await t.prisma.orgUnit.update({ where: { id: unitId }, data: { headEmployeeId: headEmp.id } });
    await t.prisma.employee.create({
      data: { code: uniq('NV-A'), fullName: 'Nhân viên A', orgUnitId: unitId, managerId: headEmp.id, userId: staffA.id },
    });
    await t.prisma.employee.create({
      data: { code: uniq('NV-B'), fullName: 'Nhân viên B', orgUnitId: childUnitId, managerId: headEmp.id, userId: staffB.id },
    });
    await t.prisma.employee.create({
      data: { code: uniq('NV-CHT'), fullName: 'Chỉ huy trưởng', orgUnitId: unitId, userId: commander.id },
    });

    // Dữ liệu phân hệ gốc cho dự án trong tuần 2026-W48 (2026-11-23 .. 2026-11-29):
    // 1. Nhật ký đã xác nhận + khối lượng
    const diary = await t.prisma.siteDiary.create({
      data: {
        projectId,
        date: new Date('2026-11-24T00:00:00.000Z'),
        shift: 'CA_NGAY',
        authorId: staffA.id,
        status: 'DA_XAC_NHAN',
        submittedAt: new Date('2026-11-24T10:00:00.000Z'),
        confirmedAt: new Date('2026-11-24T11:00:00.000Z'),
        syncKey: uniq('nk-bc'),
        workLines: {
          create: [
            { projectId, description: 'Đổ bê tông móng M1', quantity: '125.5000', unit: 'm3', sortOrder: 0 },
            { projectId, description: 'Đổ bê tông móng M1', quantity: '24.5000', unit: 'm3', sortOrder: 1 },
          ],
        },
      },
    });
    expect(diary.id).toBeTruthy();

    // 2. Hợp đồng nhận thầu + sự kiện nghiệm thu (500.000.000 đ) + bút toán thu (300.000.000 đ)
    const partyA = await createPartner(t.prisma, 'Chủ đầu tư giả', ['CHU_DAU_TU']);
    partyAId = partyA.id;
    const partyB = await createPartner(t.prisma, 'Xây lắp 368 giả', ['THANH_VIEN_LIEN_DANH'], true);
    const contract = await createContractViaApi(t.app, contractStaff, projectId, {
      so: uniq('HD-BC'),
      ten: 'Hợp đồng cầu giả lập',
      chieu: 'NHAN_THAU',
      benGiaoId: partyA.id,
      benNhanId: partyB.id,
      ngayKy: '2026-01-10',
      giaTri: '2000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH', giaTri: '2000000000' }],
    });
    await activateVersion(t.prisma, contract.versions[0].id, '2026-01-10');

    const accRecord = await t.prisma.acceptanceRecord.create({
      data: {
        projectId,
        contractId: contract.id,
        type: 'CONG_VIEC',
        number: uniq('NT-BC'),
        date: new Date('2026-11-25T00:00:00.000Z'),
        conclusion: 'DAT',
        status: 'DA_KY',
        authorId: commander.id,
      },
    });
    await t.prisma.acceptanceEvent.create({
      data: {
        projectId,
        contractId: contract.id,
        recordId: accRecord.id,
        acceptedDate: new Date('2026-11-25T00:00:00.000Z'),
        amount: 500_000_000n,
        lines: [],
      },
    });
    await t.prisma.cashEntry.create({
      data: {
        projectId,
        contractId: contract.id,
        partnerId: partyA.id,
        direction: 'THU',
        date: new Date('2026-11-26T00:00:00.000Z'),
        amount: 300_000_000n,
        documentRef: uniq('PT-BC'),
        createdById: board.id,
      },
    });

    // 3. Tồn tại hiện trường đang mở
    await t.prisma.siteIssue.create({
      data: {
        projectId,
        seq: 1,
        number: uniq('TT-BC'),
        kind: 'CHAT_LUONG',
        severity: 'TRUNG_BINH',
        title: 'Nứt bề mặt bê tông mố M1',
        description: 'Cần xử lý trước khi nghiệm thu.',
        location: 'Mố M1',
        responsibleName: 'Tổ bê tông 1',
        dueDate: new Date('2026-11-26T00:00:00.000Z'),
        status: 'MO',
        createdById: commander.id,
      },
    });
  }, 60_000);

  afterAll(async () => {
    await t?.close();
  });

  it('chặn tài khoản ngoài và kiểm tra quyền lập, sửa, xem trước mẫu báo cáo', async () => {
    await call('get', external, '/bao-cao-dinh-ky/cua-toi', undefined, 403);
    await call('get', external, '/bao-cao-dinh-ky/mau', undefined, 403);
    await call('get', staffA, '/bao-cao-dinh-ky', undefined, 403);
    await call(
      'post',
      staffA,
      '/bao-cao-dinh-ky/mau',
      {
        ma: uniq('BC_CAM').toUpperCase(),
        ten: 'Không có quyền',
        doiTuong: 'CA_NHAN',
        chuKy: 'TUAN',
        hanNgayTrongKy: 5,
        phan: [{ loai: 'VIET_TAY', tieuDe: 'Kết quả' }],
      },
      403,
    );

    const tpl = await call(
      'post',
      hr,
      '/bao-cao-dinh-ky/mau',
      {
        ma: uniq('BC_XEM_TRUOC').toUpperCase(),
        ten: 'Mẫu xem trước dự án',
        doiTuong: 'DU_AN',
        chuKy: 'TUAN',
        hanNgayTrongKy: 5,
        hanGio: '17:00',
        apCho: { duAnIds: [projectId] },
        nguoiNhan: { quyTac: ['GIAM_DOC_DU_AN'] },
        dangBat: false,
        phan: [
          { loai: 'SO_LIEU_DU_AN', tieuDe: 'Số liệu dự án' },
          { loai: 'CHI_TIEU', tieuDe: 'Chỉ tiêu', cauHinh: { maChiTieu: ['THU_TIEN_KY'] } },
        ],
      },
      201,
    );

    // Ban giám đốc có DONG_TIEN_XEM → thấy tiền khi xem trước
    const previewBoard = await call(
      'post',
      board,
      `/bao-cao-dinh-ky/mau/${tpl.id}/xem-truoc`,
      { doiTuongId: projectId, tuNgay: '2026-11-23', denNgay: '2026-11-29' },
      201,
    );
    const boardSections = previewBoard.phan as { loai: string; duLieuTuDong: { muc?: { ma: string; giaTri?: string | null; daChe: boolean }[]; chiTieu?: { ma: string; giaTri: string | null; daChe: boolean }[] } }[];
    const thuBoard = boardSections[0].duLieuTuDong.muc?.find((m) => m.ma === 'THU_TIEN');
    expect(thuBoard?.giaTri).toBe('300000000');
    expect(thuBoard?.daChe).toBe(false);
    expect(boardSections[1].duLieuTuDong.chiTieu?.[0].giaTri).toBe('300000000');

    // Sửa mẫu đổi tên và thứ tự phần
    const updated = await call(
      'put',
      hr,
      `/bao-cao-dinh-ky/mau/${tpl.id}`,
      { ten: 'Mẫu xem trước đã đổi tên', dangBat: false },
      200,
    );
    expect(updated.ten).toBe('Mẫu xem trước đã đổi tên');
  });

  it('kiểm thử M20 số 14: mỗi mẫu–đối tượng–kỳ đúng 1 bản; chặn phần bắt buộc trống; nộp chụp số liệu; che tiền null theo người xem; trễ giữ theo lần nộp đầu; kế hoạch kỳ sau tạo việc BAO_CAO', async () => {
    // Tạo mẫu báo cáo dự án tuần (áp cho đúng projectId, người lập là CHI_HUY_TRUONG, người nhận là GIAM_DOC_DU_AN + PHONG_HOP_DONG)
    const template = await call(
      'post',
      hr,
      '/bao-cao-dinh-ky/mau',
      {
        ma: uniq('BC_TUAN_DA').toUpperCase(),
        ten: 'Báo cáo tuần ban chỉ huy',
        doiTuong: 'DU_AN',
        chuKy: 'TUAN',
        hanNgayTrongKy: 5,
        hanGio: '17:00',
        ngayChoXem: 2,
        apCho: { duAnIds: [projectId], vaiTroLap: 'CHI_HUY_TRUONG' },
        nguoiNhan: { quyTac: ['GIAM_DOC_DU_AN'], nguoiDungIds: [contractStaff.id] },
        dangBat: true,
        phan: [
          { loai: 'SO_LIEU_DU_AN', tieuDe: 'Số liệu thi công & tài chính' },
          { loai: 'CHI_TIEU', tieuDe: 'Chỉ tiêu kỳ', cauHinh: { maChiTieu: ['THU_TIEN_KY', 'GIA_TRI_NGHIEM_THU_KY'] } },
          { loai: 'VIET_TAY', tieuDe: 'Vướng mắc và kiến nghị', goiY: 'Nêu rõ vướng mắc mặt bằng, vật tư.', batBuoc: true },
          { loai: 'KE_HOACH_KY_SAU', tieuDe: 'Kế hoạch tuần tới', batBuoc: true },
          { loai: 'VIEC_TRONG_KY', tieuDe: 'Công việc trong kỳ' },
        ],
      },
      201,
    );
    const sections = template.phan as { id: string; loai: string; tieuDe: string }[];
    const secManual = sections.find((s) => s.loai === 'VIET_TAY')!;
    const secPlan = sections.find((s) => s.loai === 'KE_HOACH_KY_SAU')!;

    // 1. Tạo kỳ 2026-W48 (2026-11-23 .. 2026-11-29) — chạy 2 lần vào 2 ngày khác nhau trong cùng tuần vẫn chỉ sinh ĐÚNG 1 bản
    const gen1 = await call('post', hr, '/bao-cao-dinh-ky/tien-trinh', { luc: '2026-11-23T01:00:00.000Z', mauId: template.id }, 201);
    expect(gen1.sinhMoi).toBe(1);
    const gen2 = await call('post', hr, '/bao-cao-dinh-ky/tien-trinh', { luc: '2026-11-25T02:00:00.000Z', mauId: template.id }, 201);
    expect(gen2.sinhMoi).toBe(0);
    expect(gen2.daCo).toBe(1);

    // Chỉ huy trưởng thấy báo cáo trong /cua-toi; người nhận thấy trong /toi-nhan và danhSachChuaNop
    const mine = await call('get', commander, `/bao-cao-dinh-ky/cua-toi?mauId=${template.id}`, undefined, 200);
    const myList = mine.baoCao as { id: string; maKy: string; trangThai: string }[];
    expect(myList).toHaveLength(1);
    expect(myList[0].maKy).toBe('2026-W48');
    expect(myList[0].trangThai).toBe('CHUA_LAP');
    const reportId = myList[0].id;

    const inboxBefore = await call('get', director, `/bao-cao-dinh-ky/toi-nhan?mauId=${template.id}`, undefined, 200);
    expect((inboxBefore.danhSachChuaNop as { id: string }[]).map((r) => r.id)).toContain(reportId);

    // Người ngoài không được xem
    await call('get', outsider, `/bao-cao-dinh-ky/${reportId}`, undefined, 404);

    // 2. Đặt dueAt ở tương lai xa để kiểm tra nộp đúng hạn trước, rồi trả lại và nộp lại sau hạn
    const futureDue = new Date(Date.now() + 2 * 86_400_000);
    await t.prisma.periodicReport.update({ where: { id: reportId }, data: { dueAt: futureDue } });

    // Mở bản nháp: Chỉ huy trưởng KHÔNG có DONG_TIEN_XEM nên số tiền phải là null (daChe: true)
    const draftView = await call('get', commander, `/bao-cao-dinh-ky/${reportId}`, undefined, 200);
    expect(draftView.daChupSoLieu).toBe(false);
    expect(draftView.tinhSoLieuLuc).toBeTruthy();
    const draftProjSec = (draftView.phan as { loai: string; duLieuTuDong: { muc: { ma: string; soLuong?: number; giaTri?: string | null; daChe: boolean; khoiLuong?: { tongKhoiLuong: string }[] }[] } }[]).find((p) => p.loai === 'SO_LIEU_DU_AN')!;
    expect(draftProjSec.duLieuTuDong.muc.find((m) => m.ma === 'NHAT_KY_XAC_NHAN')?.khoiLuong?.[0].tongKhoiLuong).toBe('150.0000');
    expect(draftProjSec.duLieuTuDong.muc.find((m) => m.ma === 'THU_TIEN')?.giaTri).toBeNull();
    expect(draftProjSec.duLieuTuDong.muc.find((m) => m.ma === 'THU_TIEN')?.daChe).toBe(true);
    expect(draftProjSec.duLieuTuDong.muc.find((m) => m.ma === 'NGHIEM_THU_DAT')?.giaTri).toBeNull();

    // 3. Phần bắt buộc trống thì không nộp được
    const errEmptyManual = await call('post', commander, `/bao-cao-dinh-ky/${reportId}/nop`, {}, 400);
    expect(String(errEmptyManual.message)).toContain('Vướng mắc');

    await call(
      'put',
      commander,
      `/bao-cao-dinh-ky/${reportId}`,
      { noiDungVietTay: [{ phanId: secManual.id, noiDung: 'Thiếu cát san lấp 200m3, đề nghị bổ sung.' }] },
      200,
    );
    const errEmptyPlan = await call('post', commander, `/bao-cao-dinh-ky/${reportId}/nop`, {}, 400);
    expect(String(errEmptyPlan.message)).toContain('Kế hoạch tuần tới');

    // Đính kèm tệp khi còn nháp
    const fileBytes = Buffer.from('Noi dung dinh kem bao cao tuan gia lap', 'utf8');
    const upRes = await api(t.app, commander).upload(`/bao-cao-dinh-ky/${reportId}/tep`, fileBytes, 'phu-luc-tuan.txt');
    expect(upRes.status).toBe(201);
    const uploadedFileId = (upRes.body as { id: string }).id;

    // 4. Lưu kế hoạch kỳ sau (2 dòng: 1 cho staffA cùng dự án → Chỉ huy trưởng giao sẽ TỰ NHẬN; 1 cho chính mình → tự nhận) và nộp
    const submitted = await call(
      'post',
      commander,
      `/bao-cao-dinh-ky/${reportId}/nop`,
      {
        keHoachKySau: [
          {
            id: 'plan-1',
            phanId: secPlan.id,
            tieuDe: 'Xử lý vết nứt mố M1',
            nguoiThucHienId: staffA.id,
            han: '2026-12-03',
            uuTien: 'CAO',
          },
          {
            id: 'plan-2',
            phanId: secPlan.id,
            tieuDe: 'Tổng hợp khối lượng đổ bê tông tuần 49',
            nguoiThucHienId: commander.id,
            han: '2026-12-04',
          },
        ],
      },
      201,
    );
    expect(submitted.trangThai).toBe('DA_NOP');
    expect(submitted.nopTre).toBe(false);
    expect(submitted.daChupSoLieu).toBe(true);
    const firstSubmittedAt = submitted.nopLanDauLuc as string;
    expect(firstSubmittedAt).toBeTruthy();

    // Kiểm tra kế hoạch kỳ sau tạo đúng 2 việc nguồn BAO_CAO
    const createdTasks = await t.prisma.workTask.findMany({
      where: { periodicReportId: reportId },
      orderBy: { seq: 'asc' },
    });
    expect(createdTasks).toHaveLength(2);
    expect(createdTasks.every((task) => task.source === 'BAO_CAO')).toBe(true);
    // Chỉ huy trưởng của dự án giao cho nhân viên trên cùng dự án → tự nhận (DA_NHAN)
    const taskForStaffA = createdTasks.find((task) => task.assigneeId === staffA.id)!;
    expect(taskForStaffA.status).toBe('DA_NHAN');
    expect(taskForStaffA.projectId).toBe(projectId);

    // 5. ĐỔI SỐ LIỆU GỐC SAU KHI NỘP: thêm bút toán thu 200.000.000 đ và đóng tồn tại hiện trường!
    const contractRow = await t.prisma.contract.findFirstOrThrow({ where: { projectId } });
    await t.prisma.cashEntry.create({
      data: {
        projectId,
        contractId: contractRow.id,
        partnerId: partyAId,
        direction: 'THU',
        date: new Date('2026-11-27T00:00:00.000Z'),
        amount: 200_000_000n,
        documentRef: uniq('PT-SAU-NOP'),
        createdById: board.id,
      },
    });
    await t.prisma.siteIssue.updateMany({ where: { projectId }, data: { status: 'DONG', closedAt: new Date('2026-11-27T08:00:00.000Z') } });

    // Giám đốc dự án (CÓ DONG_TIEN_XEM) xem báo cáo đã nộp:
    // → PHẢI thấy đúng bản CHỤP lúc nộp (THU_TIEN = 300.000.000, không phải 500.000.000; TON_TAI_MO = 1, không phải 0)!
    const viewDirector = await call('get', director, `/bao-cao-dinh-ky/${reportId}`, undefined, 200);
    const dirProjSec = (viewDirector.phan as { loai: string; duLieuTuDong: { muc: { ma: string; soLuong?: number; giaTri?: string | null; daChe: boolean }[] } }[]).find((p) => p.loai === 'SO_LIEU_DU_AN')!;
    const dirKpiSec = (viewDirector.phan as { loai: string; duLieuTuDong: { chiTieu: { ma: string; giaTri: string | null; daChe: boolean }[] } }[]).find((p) => p.loai === 'CHI_TIEU')!;
    expect(dirProjSec.duLieuTuDong.muc.find((m) => m.ma === 'THU_TIEN')?.giaTri).toBe('300000000');
    expect(dirProjSec.duLieuTuDong.muc.find((m) => m.ma === 'NGHIEM_THU_DAT')?.giaTri).toBe('500000000');
    expect(dirProjSec.duLieuTuDong.muc.find((m) => m.ma === 'TON_TAI_MO')?.soLuong).toBe(1);
    expect(dirKpiSec.duLieuTuDong.chiTieu.find((c) => c.ma === 'THU_TIEN_KY')?.giaTri).toBe('300000000');

    // Phòng hợp đồng (NGƯỜI NHẬN KHÔNG CÓ DONG_TIEN_XEM) xem CÙNG báo cáo đã nộp:
    // → Mọi số tiền trong phần tự động phải là NULL (daChe: true), số lượng và phần không phải tiền vẫn hiện!
    const viewNoMoney = await call('get', contractStaff, `/bao-cao-dinh-ky/${reportId}`, undefined, 200);
    const nmProjSec = (viewNoMoney.phan as { loai: string; duLieuTuDong: { muc: { ma: string; soLuong?: number; giaTri?: string | null; daChe: boolean; chiTiet?: { giaTri: string | null }[] }[] } }[]).find((p) => p.loai === 'SO_LIEU_DU_AN')!;
    const nmKpiSec = (viewNoMoney.phan as { loai: string; duLieuTuDong: { chiTieu: { ma: string; giaTri: string | null; daChe: boolean }[] } }[]).find((p) => p.loai === 'CHI_TIEU')!;
    expect(nmProjSec.duLieuTuDong.muc.find((m) => m.ma === 'THU_TIEN')?.giaTri).toBeNull();
    expect(nmProjSec.duLieuTuDong.muc.find((m) => m.ma === 'THU_TIEN')?.daChe).toBe(true);
    expect(nmProjSec.duLieuTuDong.muc.find((m) => m.ma === 'THU_TIEN')?.chiTiet?.[0].giaTri).toBeNull();
    expect(nmProjSec.duLieuTuDong.muc.find((m) => m.ma === 'NGHIEM_THU_DAT')?.giaTri).toBeNull();
    expect(nmProjSec.duLieuTuDong.muc.find((m) => m.ma === 'TON_TAI_MO')?.soLuong).toBe(1);
    expect(nmKpiSec.duLieuTuDong.chiTieu.find((c) => c.ma === 'THU_TIEN_KY')?.giaTri).toBeNull();
    expect(nmKpiSec.duLieuTuDong.chiTieu.find((c) => c.ma === 'THU_TIEN_KY')?.daChe).toBe(true);

    // Tải tệp đính kèm: người nhận tải được đúng nội dung, người ngoài 404
    const dlRes = await api(t.app, director).get(`/bao-cao-dinh-ky/${reportId}/tep/${uploadedFileId}`);
    expect(dlRes.status).toBe(200);
    expect(dlRes.text).toBe(fileBytes.toString('utf8'));
    await call('get', outsider, `/bao-cao-dinh-ky/${reportId}/tep/${uploadedFileId}`, undefined, 404);

    // 6. Người lập không tự xem / tự trả lại; người nhận đánh dấu đã xem, nhận xét, rồi trả lại
    await call('post', commander, `/bao-cao-dinh-ky/${reportId}/xem`, {}, 403);
    const viewed = await call('post', director, `/bao-cao-dinh-ky/${reportId}/xem`, { nhanXet: 'Số liệu rõ ràng.' }, 201);
    expect(viewed.trangThai).toBe('DA_XEM');
    expect(viewed.xemLuc).toBeTruthy();

    await call('post', director, `/bao-cao-dinh-ky/${reportId}/tra-lai`, { lyDo: '' }, 400);
    const returned = await call(
      'post',
      director,
      `/bao-cao-dinh-ky/${reportId}/tra-lai`,
      { lyDo: 'Bổ sung tiến độ nhập cát san lấp.' },
      201,
    );
    expect(returned.trangThai).toBe('TRA_LAI');
    expect(returned.lyDoTraLai).toBe('Bổ sung tiến độ nhập cát san lấp.');
    expect(returned.soLanTraLai).toBe(1);

    // Dời hạn nộp sang quá khứ trước khi nộp lại → vì lần nộp ĐẦU đúng hạn nên nộp lại vẫn KHÔNG bị tính trễ!
    const pastDue = new Date(new Date(firstSubmittedAt).getTime() + 60_000);
    await t.prisma.periodicReport.update({ where: { id: reportId }, data: { dueAt: pastDue } });

    const resubmitted = await call(
      'post',
      commander,
      `/bao-cao-dinh-ky/${reportId}/nop`,
      {
        noiDungVietTay: [{ phanId: secManual.id, noiDung: 'Đã bổ sung kế hoạch nhập cát ngày 30/11.' }],
        keHoachKySau: [
          { id: 'plan-1', phanId: secPlan.id, tieuDe: 'Xử lý vết nứt mố M1', nguoiThucHienId: staffA.id, han: '2026-12-03', uuTien: 'CAO' },
          { id: 'plan-2', phanId: secPlan.id, tieuDe: 'Tổng hợp khối lượng đổ bê tông tuần 49', nguoiThucHienId: commander.id, han: '2026-12-04' },
          { id: 'plan-3', phanId: secPlan.id, tieuDe: 'Kiểm tra bãi tập kết cát', nguoiThucHienId: staffB.id, han: '2026-12-05' },
        ],
      },
      201,
    );
    expect(resubmitted.trangThai).toBe('DA_NOP');
    expect(resubmitted.nopLanDauLuc).toBe(firstSubmittedAt);
    expect(resubmitted.nopTre).toBe(false);

    // Không tạo trùng 2 việc cũ; chỉ tạo thêm 1 việc mới cho plan-3 (tổng 3 việc)
    const tasksAfterResubmit = await t.prisma.workTask.findMany({ where: { periodicReportId: reportId } });
    expect(tasksAfterResubmit).toHaveLength(3);

    // 7. Kỳ sau (2026-W49): phần VIEC_TRONG_KY hiển thị trạng thái các việc tạo từ kế hoạch kỳ trước
    await call('post', hr, '/bao-cao-dinh-ky/tien-trinh', { luc: '2026-12-01T01:00:00.000Z', mauId: template.id }, 201);
    const week49List = (await call('get', commander, `/bao-cao-dinh-ky/cua-toi?mauId=${template.id}&maKy=2026-W49`, undefined, 200)).baoCao as { id: string }[];
    expect(week49List).toHaveLength(1);
    const week49Detail = await call('get', commander, `/bao-cao-dinh-ky/${week49List[0].id}`, undefined, 200);
    const workSec49 = (week49Detail.phan as { loai: string; duLieuTuDong: { tuKeHoachKyTruoc: { id: string; nguon: string }[] } }[]).find((p) => p.loai === 'VIEC_TRONG_KY')!;
    expect(workSec49.duLieuTuDong.tuKeHoachKyTruoc.map((v) => v.id)).toContain(taskForStaffA.id);
    expect(workSec49.duLieuTuDong.tuKeHoachKyTruoc.every((v) => v.nguon === 'BAO_CAO')).toBe(true);
  });

  it('nộp sau hạn đánh dấu trễ (kể cả khi trả lại và nộp lại), khối tham khảo đơn vị, việc riêng tư không lộ chi tiết, và nhắc hạn CONG_VIEC', async () => {
    // Tạo 1 việc riêng tư của staffA thuộc unitId để kiểm chứng việc riêng tư không vào danh sách báo cáo đơn vị
    await call(
      'post',
      staffA,
      '/cong-viec',
      {
        tieuDe: 'Việc riêng tư cá nhân không được lộ ra báo cáo đơn vị',
        nguoiThucHienId: staffA.id,
        donViId: unitId,
        han: '2026-10-15',
        riengTu: true,
      },
      201,
    );

    // Mẫu báo cáo cá nhân (áp cho nhân viên phòng unitId và tổ con childUnitId, gửi quản lý trực tiếp)
    const personalTpl = await call(
      'post',
      hr,
      '/bao-cao-dinh-ky/mau',
      {
        ma: uniq('BC_CN_THANG').toUpperCase(),
        ten: 'Báo cáo tháng cá nhân',
        doiTuong: 'CA_NHAN',
        chuKy: 'THANG',
        hanNgayTrongKy: 25,
        hanGio: '17:00',
        ngayChoXem: 2,
        apCho: { donViIds: [unitId, childUnitId] },
        nguoiNhan: { quyTac: ['QUAN_LY_TRUC_TIEP'] },
        dangBat: true,
        phan: [
          { loai: 'VIET_TAY', tieuDe: 'Kết quả tháng', batBuoc: true },
        ],
      },
      201,
    );
    const personalManualId = (personalTpl.phan as { id: string }[])[0].id;

    // Mẫu báo cáo đơn vị (áp cho unitId, người lập là trưởng đơn vị unitHead, người nhận là Ban giám đốc)
    const unitTpl = await call(
      'post',
      hr,
      '/bao-cao-dinh-ky/mau',
      {
        ma: uniq('BC_DV_THANG').toUpperCase(),
        ten: 'Báo cáo tháng phòng kỹ thuật',
        doiTuong: 'DON_VI',
        chuKy: 'THANG',
        hanNgayTrongKy: 28,
        hanGio: '17:00',
        apCho: { donViIds: [unitId] },
        nguoiNhan: { vaiTroToanCongTy: ['BAN_GIAM_DOC'] },
        dangBat: true,
        phan: [
          { loai: 'VIEC_TRONG_KY', tieuDe: 'Tổng hợp việc đơn vị' },
          { loai: 'VIET_TAY', tieuDe: 'Tổng hợp chung', batBuoc: true },
          { loai: 'KE_HOACH_KY_SAU', tieuDe: 'Kế hoạch tháng sau' },
        ],
      },
      201,
    );
    const unitSections = unitTpl.phan as { id: string; loai: string }[];
    const unitManualId = unitSections.find((s) => s.loai === 'VIET_TAY')!.id;
    const unitPlanId = unitSections.find((s) => s.loai === 'KE_HOACH_KY_SAU')!.id;

    // Sinh kỳ tháng 2026-10 (hạn đã qua xa so với hiện tại → nộp sẽ là TRỄ)
    await call('post', hr, '/bao-cao-dinh-ky/tien-trinh', { luc: '2026-10-05T01:00:00.000Z', mauId: personalTpl.id }, 201);
    await call('post', hr, '/bao-cao-dinh-ky/tien-trinh', { luc: '2026-10-05T01:00:00.000Z', mauId: unitTpl.id }, 201);

    const reportA = ((await call('get', staffA, `/bao-cao-dinh-ky/cua-toi?mauId=${personalTpl.id}&maKy=2026-10`, undefined, 200)).baoCao as { id: string }[])[0];
    const reportB = ((await call('get', staffB, `/bao-cao-dinh-ky/cua-toi?mauId=${personalTpl.id}&maKy=2026-10`, undefined, 200)).baoCao as { id: string }[])[0];
    const unitReport = ((await call('get', unitHead, `/bao-cao-dinh-ky/cua-toi?mauId=${unitTpl.id}&maKy=2026-10`, undefined, 200)).baoCao as { id: string }[])[0];

    // Kiểm tra nhắc hạn cho staffA: đúng ngày hạn (2026-10-26 vì 25/10 là chủ nhật) → nhắc đến hạn; ngày 27/10 → nhắc quá hạn
    const reminders = t.app.get(ReminderCenterService);
    const staffACtx = (await loadUserContext(t.prisma, staffA.id))!;
    const dueBoard = await reminders.board(staffACtx, new Date('2026-10-26T02:00:00.000Z'), undefined, 'CONG_VIEC');
    expect(dueBoard.muc.some((m) => m.id === reportA.id && m.moTa.includes('đến hạn nộp hôm nay'))).toBe(true);
    const overdueBoard = await reminders.board(staffACtx, new Date('2026-10-27T02:00:00.000Z'), undefined, 'CONG_VIEC');
    expect(overdueBoard.muc.some((m) => m.id === reportA.id && m.muc.kind === 'QUA_HAN')).toBe(true);

    // staffA nộp trễ (hạn 26/10/2026 đã qua; hiện tại là 2026-12-01), staffB chưa nộp (để kiểm tra khối tham khảo chỉ lấy đã nộp)
    const submittedA = await call(
      'post',
      staffA,
      `/bao-cao-dinh-ky/${reportA.id}/nop`,
      { noiDungVietTay: [{ phanId: personalManualId, noiDung: 'Hoàn thành bản vẽ thiết kế thi công cầu.' }] },
      201,
    );
    expect(submittedA.nopTre).toBe(true);

    // Kiểm tra nhắc "chưa xem sau N ngày làm việc" cho người nhận (unitHead)
    const unitHeadCtx = (await loadUserContext(t.prisma, unitHead.id))!;
    const futureWaitCheck = new Date(Date.now() + 7 * 86_400_000);
    const waitBoard = await reminders.board(unitHeadCtx, futureWaitCheck, undefined, 'CONG_VIEC');
    expect(waitBoard.muc.some((m) => m.id === reportA.id && m.moTa.includes('chờ xem'))).toBe(true);

    // Trả lại báo cáo trễ rồi nộp lại → vẫn đánh dấu trễ
    await call('post', unitHead, `/bao-cao-dinh-ky/${reportA.id}/tra-lai`, { lyDo: 'Ghi thêm số hiệu bản vẽ.' }, 201);
    const resubmittedLate = await call(
      'post',
      staffA,
      `/bao-cao-dinh-ky/${reportA.id}/nop`,
      { noiDungVietTay: [{ phanId: personalManualId, noiDung: 'Hoàn thành bản vẽ BV-01..05.' }] },
      201,
    );
    expect(resubmittedLate.nopTre).toBe(true);
    expect(resubmittedLate.nopLanDauLuc).toBe(submittedA.nopLanDauLuc);

    // Sau khi unitHead bấm xem, nhắc "chờ xem" biến mất
    await call('post', unitHead, `/bao-cao-dinh-ky/${reportA.id}/xem`, {}, 201);
    const afterViewBoard = await reminders.board(unitHeadCtx, futureWaitCheck, undefined, 'CONG_VIEC');
    expect(afterViewBoard.muc.some((m) => m.id === reportA.id && m.moTa.includes('chờ xem'))).toBe(false);

    // Khối tham khảo đơn vị trên báo cáo của unitHead:
    // - Có báo cáo đã nộp của staffA; KHÔNG có báo cáo chưa nộp của staffB
    // - Phần VIEC_TRONG_KY đếm riengTu >= 1 nhưng KHÔNG lộ tiêu đề việc riêng tư vào danh sách!
    const unitDetail = await call('get', unitHead, `/bao-cao-dinh-ky/${unitReport.id}`, undefined, 200);
    const refs = unitDetail.thamKhaoDonVi as { baoCaoId: string; phanVietTay: { noiDung: string }[] }[];
    expect(refs.map((r) => r.baoCaoId)).toContain(reportA.id);
    expect(refs.map((r) => r.baoCaoId)).not.toContain(reportB.id);
    expect(refs.find((r) => r.baoCaoId === reportA.id)?.phanVietTay[0].noiDung).toContain('BV-01..05');

    const unitWorkSec = (unitDetail.phan as { loai: string; duLieuTuDong: { tongHop: { riengTu: number }; hoanThanh: { tieuDe: string }[]; dangLam: { tieuDe: string }[]; quaHan: { tieuDe: string }[] } }[]).find((p) => p.loai === 'VIEC_TRONG_KY')!;
    expect(unitWorkSec.duLieuTuDong.tongHop.riengTu).toBeGreaterThanOrEqual(1);
    const allTitles = [
      ...unitWorkSec.duLieuTuDong.hoanThanh,
      ...unitWorkSec.duLieuTuDong.dangLam,
      ...unitWorkSec.duLieuTuDong.quaHan,
    ].map((x) => x.tieuDe);
    expect(allTitles.some((title) => title.includes('riêng tư'))).toBe(false);

    // Báo cáo đơn vị nộp có kế hoạch kỳ sau giao cho nhân viên ở tổ con (staffB) → áp quy tắc tự nhận (DA_NHAN)
    await call(
      'post',
      unitHead,
      `/bao-cao-dinh-ky/${unitReport.id}/nop`,
      {
        noiDungVietTay: [{ phanId: unitManualId, noiDung: 'Phòng hoàn thành kế hoạch tháng 10.' }],
        keHoachKySau: [
          { phanId: unitPlanId, tieuDe: 'Kiểm tra hồ sơ hoàn công tháng 11', nguoiThucHienId: staffB.id, han: '2026-11-15' },
        ],
      },
      201,
    );
    const taskFromUnit = await t.prisma.workTask.findFirstOrThrow({ where: { periodicReportId: unitReport.id } });
    expect(taskFromUnit.source).toBe('BAO_CAO');
    expect(taskFromUnit.assigneeId).toBe(staffB.id);
    expect(taskFromUnit.status).toBe('DA_NHAN');

    // Ban giám đốc (có BAO_CAO_XEM_TAT_CA) xem danh sách toàn công ty
    const allReports = await call('get', board, `/bao-cao-dinh-ky?mauId=${unitTpl.id}`, undefined, 200);
    expect((allReports.baoCao as { id: string }[]).map((r) => r.id)).toContain(unitReport.id);
  });

  it('áp dụng theo chức danh M19, vai trò dự án, người nhận TRUONG_DON_VI và gọi sinh kỳ qua tiến trình chung /cong-viec/tien-trinh', async () => {
    const jt = await t.prisma.jobTitle.create({
      data: { code: uniq('CD-KS'), name: 'Kỹ sư hiện trường giả', group: 'KY_THUAT' },
    });
    await t.prisma.employee.update({ where: { userId: staffA.id }, data: { jobTitleId: jt.id } });

    const jobTpl = await call(
      'post',
      hr,
      '/bao-cao-dinh-ky/mau',
      {
        ma: uniq('BC_CD_QUY').toUpperCase(),
        ten: 'Báo cáo quý theo chức danh',
        doiTuong: 'CA_NHAN',
        chuKy: 'QUY',
        hanNgayTrongKy: 28,
        hanGio: '17:00',
        apCho: { chucDanhIds: [jt.id] },
        nguoiNhan: { quyTac: ['TRUONG_DON_VI'] },
        dangBat: true,
        phan: [
          { loai: 'CHI_TIEU', tieuDe: 'Chỉ tiêu công việc', cauHinh: { maChiTieu: ['VIEC_HOAN_THANH_KY', 'BAO_CAO_DUNG_HAN'] } },
          { loai: 'VIET_TAY', tieuDe: 'Tổng kết quý', batBuoc: true },
        ],
      },
      201,
    );

    // Gọi tiến trình chung của M20 (/cong-viec/tien-trinh) phải tự sinh kỳ báo cáo định kỳ
    const ran = await call('post', board, '/cong-viec/tien-trinh', { luc: '2026-08-10T01:00:00.000Z' }, 201);
    expect(Number(ran.baoCaoSinhMoi)).toBeGreaterThanOrEqual(1);

    const mine = await call('get', staffA, `/bao-cao-dinh-ky/cua-toi?mauId=${jobTpl.id}&maKy=2026-Q3`, undefined, 200);
    const list = mine.baoCao as { id: string }[];
    expect(list).toHaveLength(1);

    // Trưởng đơn vị nhận được báo cáo này qua quy tắc TRUONG_DON_VI
    const detail = await call('get', unitHead, `/bao-cao-dinh-ky/${list[0].id}`, undefined, 200);
    expect((detail.nguoiNhan as { nguoiDungId: string }[]).map((r) => r.nguoiDungId)).toContain(unitHead.id);
    const kpiSec = (detail.phan as { loai: string; duLieuTuDong: { chiTieu: { ma: string }[] } }[]).find((p) => p.loai === 'CHI_TIEU')!;
    expect(kpiSec.duLieuTuDong.chiTieu.map((c) => c.ma)).toEqual(['VIEC_HOAN_THANH_KY', 'BAO_CAO_DUNG_HAN']);

    // Tắt mẫu để không ảnh hưởng kỳ khác
    await call('put', hr, `/bao-cao-dinh-ky/mau/${jobTpl.id}`, { dangBat: false }, 200);
  });
});
