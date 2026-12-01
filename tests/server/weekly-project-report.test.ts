// M25-4 (docs/58 mục B.4 số 1, B.5, G.2, F.3; kiểm thử bắt buộc B.9 số 6; PL-71 CHUA-DOI-CHIEU):
// Báo cáo dựng sẵn "Báo cáo tuần của dự án" (`TUAN_DU_AN`) và nối báo cáo định kỳ M20:
// - 9 khối dữ liệu lấy từ phân hệ gốc (kết quả tuần so kế hoạch tuần A.4.5, tiến độ M12-3, nghiệm thu M3,
//   đề trình – hỏi đáp – tồn tại M10, sự việc & lệnh dừng M2/PL-08, an toàn M23 ghi chưa có số liệu,
//   vật tư nhập chính M9 che giá theo KHO_XEM_GIA, ảnh tiêu biểu, kế hoạch tuần tới đã giao hoặc sinh từ tiến độ).
// - Phần BAO_CAO_DUNG_SAN trong M20; mẫu mặc định "Báo cáo tuần của dự án" nạp ở trạng thái TẮT;
//   bật thì sinh kỳ cho chỉ huy trưởng dự án đang thi công (THI_CONG), người nhận giám đốc dự án;
//   nộp chụp số liệu bất biến; thao tác Gửi chỉ sau khi người nhận duyệt (DA_DUYET_GUI -> DA_GUI) kèm tệp Excel chụp lúc gửi;
//   cờ ownerReports trên ExternalAccessSetting (mặc định tắt) kiểm soát quyền xem của Chủ đầu tư.
// Dữ liệu trong tệp này đều là giả lập.

import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { UserContext } from '../../app/server/src/access/user-context.js';
import { findReport } from '../../app/server/src/reports/catalog/index.js';
import {
  aggregateWeeklyReceipts,
  aggregateWeeklyWork,
  nextWeekWindow,
  parseWeekParam,
  redactWeeklyProjectBlocks,
  type WeeklyProjectBlocks,
} from '../../app/server/src/reports/catalog/weekly-project-calc.js';
import { WEEKLY_PROJECT_REPORT_CODE } from '../../app/server/src/reports/catalog/weekly-project.report.js';
import { MANAGEMENT_DISCLAIMER } from '../../app/server/src/reports/report-excel.js';
import {
  DEFAULT_WEEKLY_PROJECT_TEMPLATE_CODE,
  DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF,
} from '../../app/server/src/work/periodic-report-default-templates.js';
import {
  redactAutoSections,
  type AutoSectionsSnapshot,
  type BuiltinReportSectionData,
} from '../../app/server/src/work/periodic-report-metrics.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const Q = 10_000n;
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO2nX1gAAAAASUVORK5CYII=',
  'base64',
);

const binaryParse = (
  resStream: { on(event: 'data', fn: (chunk: Buffer) => void): void; on(event: 'end', fn: () => void): void },
  cb: (err: Error | null, body: Buffer) => void,
) => {
  const chunks: Buffer[] = [];
  resStream.on('data', (c: Buffer) => chunks.push(c));
  resStream.on('end', () => cb(null, Buffer.concat(chunks)));
};

async function readXlsxText(buffer: Buffer): Promise<string> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const lines: string[] = [];
  wb.worksheets[0].eachRow((row) => {
    const vals = (row.values as unknown[]).slice(1).map((v) => (v == null ? '' : String(v)));
    lines.push(vals.join(' | '));
  });
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// 1. Kiểm thử hàm thuần (không cần CSDL)
// ---------------------------------------------------------------------------

describe('M25-4: hàm thuần báo cáo tuần của dự án (TUAN_DU_AN) và che quyền BAO_CAO_DUNG_SAN', () => {
  it('giải mã tham số tuần (ISO YYYY-Www và YYYY-MM-DD) đúng thứ Hai – Chủ nhật và tuần kế tiếp', () => {
    expect(parseWeekParam('2026-W48')).toEqual({
      periodKey: '2026-W48',
      from: '2026-11-23',
      to: '2026-11-29',
    });
    expect(parseWeekParam('2026-11-26')).toEqual({
      periodKey: '2026-W48',
      from: '2026-11-23',
      to: '2026-11-29',
    });
    expect(nextWeekWindow('2026-11-23')).toEqual({
      periodKey: '2026-W49',
      from: '2026-11-30',
      to: '2026-12-06',
    });
    expect(parseWeekParam('2026-W54')).toBeNull();
    expect(parseWeekParam('2026-02-30')).toBeNull();
    expect(parseWeekParam('khong-hop-le')).toBeNull();
  });

  it('tổng hợp khối lượng nhật ký theo hạng mục, so kế hoạch tuần A.4.5 và gộp phiếu nhập kho bằng số nguyên', () => {
    const rows = aggregateWeeklyWork(
      [
        { diaryId: 'd1', wbsNodeId: 'w1', boqLineKey: 'b1', description: 'Đổ bê tông trụ', unit: 'm3', quantity: 30n * Q },
        { diaryId: 'd2', wbsNodeId: 'w1', boqLineKey: 'b1', description: 'Đổ bê tông trụ', unit: 'm3', quantity: 45n * Q },
        { diaryId: 'd2', wbsNodeId: null, boqLineKey: null, description: 'Dọn dẹp mặt bằng', unit: 'm2', quantity: 100n * Q },
      ],
      [
        { wbsNodeId: 'w1', boqLineKey: 'b1', description: 'Đổ bê tông trụ', unit: 'm3', plannedQuantity: 100n * Q },
      ],
    );
    const b1 = rows.find((r) => r.dongBoqKey === 'b1')!;
    expect(b1.keHoach).toBe(100n * Q);
    expect(b1.thucHien).toBe(75n * Q);
    expect(b1.tyLeDatPhanVan).toBe(7500); // 75.00%
    expect(b1.diaryIds).toEqual(['d1', 'd2']);

    const extra = rows.find((r) => r.dongBoqKey === null)!;
    expect(extra.keHoach).toBeNull();
    expect(extra.thucHien).toBe(100n * Q);
    expect(extra.tyLeDatPhanVan).toBeNull();

    const receipts = aggregateWeeklyReceipts([
      { voucherId: 'v1', materialId: 'm1', quantity: 10n * Q, value: 15_000_000n },
      { voucherId: 'v2', materialId: 'm1', quantity: 5n * Q, value: 7_500_000n },
      { voucherId: 'v2', materialId: 'm2', quantity: 2n * Q, value: 40_000_000n },
    ]);
    expect(receipts[0]).toMatchObject({ materialId: 'm2', quantity: 2n * Q, value: 40_000_000n });
    expect(receipts[1]).toMatchObject({ materialId: 'm1', quantity: 15n * Q, value: 22_500_000n, voucherIds: ['v1', 'v2'] });
  });

  it('che cột tiền trong phần BAO_CAO_DUNG_SAN và khối TUAN_DU_AN theo quyền người xem (không lộ giá cho người thiếu quyền hoặc tài khoản ngoài)', () => {
    const projectId = '11111111-1111-1111-1111-111111111111';
    const blocks: WeeklyProjectBlocks = {
      tuan: { maKy: '2026-W48', tuNgay: '2026-11-23', denNgay: '2026-11-29' },
      ketQuaTuan: { soNhatKyXacNhan: 2, coKeHoachTuan: false, keHoachTuanId: null, dong: [] },
      tienDo: { coTienDo: false, tenBanTienDo: null, tyLeThucTePhanVan: null, tyLeKeHoachPhanVan: null, chenhLechPhanVan: null, soViecCham: 0, viecCham: [], ghiChu: null },
      nghiemThu: { tongSo: 0, daKy: 0, dat: 0, datCoDieuKien: 0, khongDat: 0, danhSach: [] },
      deTrinhHoiDapTonTai: { deTrinhMo: 0, deTrinhQuaHan: 0, hoiDapMo: 0, hoiDapQuaHan: 0, tonTaiMo: 0, tonTaiQuaHan: 0 },
      suViecLenhDung: { soSuViec: 0, soLenhDungDangHieuLuc: 0, suViec: [], lenhDung: [] },
      anToan: { coDuLieu: false, soHopDauCa: null, soSuCoAnToan: null, ghiChu: 'Chưa có số liệu (phân hệ An toàn M23 chưa triển khai).' },
      vatTuNhapChinh: {
        coQuyenXemGia: true,
        daCheGiaTri: false,
        soPhieuNhap: 1,
        tongGiaTri: '50000000',
        vatTu: [{ vatTuId: 'm1', ma: 'XM', ten: 'Xi măng', donVi: 'tấn', soLuong: '25.0000', giaTri: '50000000' }],
        ghiChu: null,
      },
      anhTieuBieu: { tongSoAnhTrongTuan: 0, soAnhDaChon: 0, danhSach: [] },
      keHoachTuanToi: { maKy: '2026-W49', tuNgay: '2026-11-30', denNgay: '2026-12-06', nguon: 'CHUA_CO', keHoachTuanId: null, dong: [], ghiChu: null },
    };

    const maskedBlocks = redactWeeklyProjectBlocks(blocks, false);
    expect(maskedBlocks.vatTuNhapChinh.daCheGiaTri).toBe(true);
    expect(maskedBlocks.vatTuNhapChinh.tongGiaTri).toBeNull();
    expect(maskedBlocks.vatTuNhapChinh.vatTu[0].giaTri).toBeNull();

    const snap: AutoSectionsSnapshot = {
      tinhLuc: '2026-11-27T10:00:00.000Z',
      phan: {
        s1: {
          loai: 'BAO_CAO_DUNG_SAN',
          maBaoCao: WEEKLY_PROJECT_REPORT_CODE,
          tenBaoCao: 'Báo cáo tuần của dự án',
          nhom: 'TIEN_DO',
          nhanThamSo: 'Tuần 2026-W48',
          cachTinh: 'Theo dữ liệu gốc',
          cot: [
            { ma: 'chiTieu', ten: 'Chỉ tiêu', kieu: 'chu' },
            { ma: 'thucHien', ten: 'Thực hiện', kieu: 'khoiLuong', coNguon: true },
            { ma: 'giaTriVatTu', ten: 'Giá trị vật tư', kieu: 'tien', quyenXem: 'KHO_XEM_GIA', coTong: true, coNguon: true },
          ],
          dong: [
            {
              key: 'vat-tu:m1',
              nhom: '7. Vật tư nhập chính',
              o: { chiTieu: 'Xi măng', thucHien: '25.0000', giaTriVatTu: '50000000' },
              nguon: {
                thucHien: { dongKey: 'vat-tu:m1', cot: 'thucHien', duongDanApi: '/bao-cao/TUAN_DU_AN/nguon?...' },
                giaTriVatTu: { dongKey: 'vat-tu:m1', cot: 'giaTriVatTu', duongDanApi: '/bao-cao/TUAN_DU_AN/nguon?...' },
              },
            },
          ],
          tong: { giaTriVatTu: '50000000' },
          daCheCot: false,
          ghiChu: [],
          khoi: blocks as unknown as Record<string, unknown>,
          loi: null,
        },
      },
    };

    const chiefCtx: UserContext = {
      userId: 'u-cht',
      username: 'cht',
      fullName: 'Chỉ huy trưởng',
      roles: [{ role: 'CHI_HUY_TRUONG', projectId }],
      grants: [],
    };
    const accountantCtx: UserContext = {
      userId: 'u-kt',
      username: 'kt',
      fullName: 'Kế toán',
      roles: [{ role: 'KE_TOAN', projectId: null }],
      grants: [],
    };
    const ownerCtx: UserContext = {
      userId: 'u-cdt',
      username: 'cdt',
      fullName: 'Chủ đầu tư',
      external: true,
      roles: [{ role: 'CHU_DAU_TU', projectId }],
      grants: [],
    };

    const forChief = redactAutoSections(snap, chiefCtx, projectId)!.phan.s1 as BuiltinReportSectionData;
    expect(forChief.daCheCot).toBe(true);
    expect(forChief.cot.map((c) => c.ma)).toEqual(['chiTieu', 'thucHien']);
    expect(forChief.dong[0].o).not.toHaveProperty('giaTriVatTu');
    expect(forChief.tong).not.toHaveProperty('giaTriVatTu');
    expect((forChief.khoi as unknown as WeeklyProjectBlocks).vatTuNhapChinh.tongGiaTri).toBeNull();

    const forAccountant = redactAutoSections(snap, accountantCtx, projectId)!.phan.s1 as BuiltinReportSectionData;
    expect(forAccountant.daCheCot).toBe(false);
    expect(forAccountant.cot.map((c) => c.ma)).toContain('giaTriVatTu');
    expect(forAccountant.dong[0].o.giaTriVatTu).toBe('50000000');

    const forOwner = redactAutoSections(snap, ownerCtx, projectId)!.phan.s1 as BuiltinReportSectionData;
    expect(forOwner.daCheCot).toBe(true);
    expect(forOwner.cot.map((c) => c.ma)).not.toContain('giaTriVatTu');
    expect(forOwner.dong[0].nguon).toEqual({});
  });

  it('định nghĩa mẫu mặc định "Báo cáo tuần của dự án" đúng đặc tả B.5 (b) và TUAN_DU_AN đã đăng ký trong danh mục M25', () => {
    expect(findReport(WEEKLY_PROJECT_REPORT_CODE)?.ten).toBe('Báo cáo tuần của dự án');
    expect(DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.code).toBe(DEFAULT_WEEKLY_PROJECT_TEMPLATE_CODE);
    expect(DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.enabled).toBe(false);
    expect(DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.subjectType).toBe('DU_AN');
    expect(DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.cycle).toBe('TUAN');
    expect(DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.appliesTo).toEqual({
      giaiDoanDuAn: ['THI_CONG'],
      vaiTroLap: 'CHI_HUY_TRUONG',
    });
    expect(DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.recipients).toEqual({ quyTac: ['GIAM_DOC_DU_AN'] });
    expect(DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.sections.map((s) => s.kind)).toEqual([
      'BAO_CAO_DUNG_SAN',
      'VIET_TAY',
      'KE_HOACH_KY_SAU',
    ]);
  });
});

// ---------------------------------------------------------------------------
// 2. Kiểm thử tích hợp với PostgreSQL thật (B.4 số 1, B.5, B.9 số 6, G.2, F.3)
// ---------------------------------------------------------------------------

describe.skipIf(!hasDatabase)('M25-4: báo cáo tuần của dự án (TUAN_DU_AN) và nối M20 (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let prepProjectId: string;
  let scheduleOnlyProjectId: string;
  let admin: TestUser;
  let director: TestUser;
  let commander: TestUser;
  let engineer: TestUser;
  let editor: TestUser;
  let accountant: TestUser;
  let supply: TestUser;
  let owner: TestUser;
  let otherOwner: TestUser;
  let tvgs: TestUser;
  let sub: TestUser;

  let wbsId: string;
  let boqLineKey: string;
  let diaryPhotoId: string;
  let otherProjectPhotoId: string;
  let confirmedDiaryId: string;
  let acceptanceId: string;
  let submittalId: string;
  let rfiId: string;
  let issueId: string;
  let stopOrderId: string;
  let receiptVoucherId: string;
  let materialId: string;

  const PASSWORD = 'mat-khau-gia-lap-m254';

  const inviteAndLogin = async (duAnId: string, body: Record<string, unknown>): Promise<TestUser> => {
    const username = uniq('ngoai-m254');
    const created = (
      await api(t.app, admin)
        .post('/tai-khoan-ngoai', { tenDangNhap: username, hoTen: `Tài khoản ngoài ${body.vaiTro}`, matKhau: PASSWORD, duAnId, ...body })
        .expect(201)
    ).body as { id: string };
    const token = (await api(t.app).post('/dang-nhap', { tenDangNhap: username, matKhau: PASSWORD }).expect(200)).body.token as string;
    return { id: created.id, token };
  };

  beforeAll(async () => {
    t = await createTestApp();
    // 1. Dự án đang thi công (THI_CONG), dự án chuẩn bị (CHUAN_BI) và dự án chỉ có tiến độ (không kế hoạch tuần tới).
    projectId = await createProject(t.prisma, 'Dự án cầu vượt giả lập M25-4');
    prepProjectId = await createProject(t.prisma, 'Dự án chuẩn bị giả lập M25-4');
    scheduleOnlyProjectId = await createProject(t.prisma, 'Dự án sinh tuần tới từ tiến độ M25-4');
    await t.prisma.project.update({ where: { id: projectId }, data: { phaseCode: 'THI_CONG' } });
    await t.prisma.project.update({ where: { id: prepProjectId }, data: { phaseCode: 'CHUAN_BI' } });
    await t.prisma.project.update({ where: { id: scheduleOnlyProjectId }, data: { phaseCode: 'CHUAN_BI' } });

    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [
      { role: 'GIAM_DOC_DU_AN', projectId },
      { role: 'GIAM_DOC_DU_AN', projectId: prepProjectId },
      { role: 'GIAM_DOC_DU_AN', projectId: scheduleOnlyProjectId },
    ]);
    commander = await createUser(t.prisma, [
      { role: 'CHI_HUY_TRUONG', projectId },
      { role: 'CHI_HUY_TRUONG', projectId: prepProjectId },
      { role: 'CHI_HUY_TRUONG', projectId: scheduleOnlyProjectId },
    ]);
    engineer = await createUser(t.prisma, [
      { role: 'KY_THUAT_HIEN_TRUONG', projectId },
      { role: 'KY_THUAT_HIEN_TRUONG', projectId: prepProjectId },
    ]);
    editor = await createUser(t.prisma, [
      { role: 'PHONG_HOP_DONG', projectId },
      { role: 'PHONG_HOP_DONG', projectId: scheduleOnlyProjectId },
    ]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    supply = await createUser(t.prisma, [
      { role: 'PHONG_VAT_TU', projectId },
      { role: 'THU_KHO', projectId },
    ]);

    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập M25-4', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập M25-4)', ['THANH_VIEN_LIEN_DANH'], true);
    const supplier = await createPartner(t.prisma, 'Nhà cung cấp vật tư giả lập M25-4', ['NHA_CUNG_CAP']);
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập M25-4', ['THAU_PHU']);

    // Tài khoản ngoài: chủ đầu tư của projectId, chủ đầu tư dự án khác, tư vấn giám sát, thầu phụ.
    owner = await inviteAndLogin(projectId, { vaiTro: 'CHU_DAU_TU', doiTacId: investor.id });
    otherOwner = await inviteAndLogin(prepProjectId, { vaiTro: 'CHU_DAU_TU', doiTacId: investor.id });
    tvgs = await inviteAndLogin(projectId, { vaiTro: 'TU_VAN_GIAM_SAT' });
    sub = await inviteAndLogin(projectId, { vaiTro: 'THAU_PHU', doiTacId: subPartner.id });

    // Hạng mục WBS và hợp đồng nhận thầu + BOQ cho projectId
    const wbs = (
      await api(t.app, editor)
        .post(`/du-an/${projectId}/hang-muc`, { ma: 'HM-TRU', ten: 'Hạng mục trụ cầu T1', loai: 'HANG_MUC' })
        .expect(201)
    ).body as { id: string };
    wbsId = wbs.id;

    const mainContract = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU',
      so: uniq('HD-M254'),
      ngayKy: '2026-10-01',
      benGiaoId: investor.id,
      benNhanId: self.id,
      giaTri: '12000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const boqLine = (
      await api(t.app, editor)
        .post(`/phien-ban/${mainContract.versions[0].id}/boq`, {
          phanId: mainContract.parts[0].id,
          hangMucId: wbsId,
          ma: 'BT-T1',
          noiDung: 'Bê tông thân trụ C30',
          donVi: 'm3',
          khoiLuong: '200',
          donGia: '2500000',
        })
        .expect(201)
    ).body as { lineKey: string };
    boqLineKey = boqLine.lineKey;
    await activateViaApi(t.app, editor, director, mainContract.versions[0].id, { ngayHieuLuc: '2026-10-01' });

    // Khởi tạo thư mục hồ sơ dự án (M27) để kiểm tra thư mục 12 Báo cáo tự gom
    await api(t.app, admin).post(`/du-an/${projectId}/ho-so/bo-sung-tu-mau`).expect(201);

    // 2. Tiến độ đang dùng (M12) có công việc gắn BOQ chạy qua tuần 2026-W48 (2026-11-23..2026-11-29) & W49 (2026-11-30..2026-12-06)
    const sched = (
      await api(t.app, director)
        .post(`/du-an/${projectId}/tien-do`, { ten: 'Tiến độ thi công M25-4', hopDongId: mainContract.id })
        .expect(201)
    ).body as { id: string };
    const task1 = (
      await api(t.app, director)
        .post(`/tien-do/${sched.id}/cong-viec`, {
          ten: 'Đổ bê tông thân trụ T1',
          loai: 'CONG_VIEC',
          hangMucId: wbsId,
          batDau: '2026-11-16',
          ketThuc: '2026-12-04',
          cachTinh: 'THEO_KHOI_LUONG',
        })
        .expect(201)
    ).body as { id: string };
    await api(t.app, director)
      .put(`/cong-viec-tien-do/${task1.id}/khoi-luong`, { dong: [{ dongBoqKey: boqLineKey, khoiLuongKeHoach: '200' }] })
      .expect(200);
    await api(t.app, director).post(`/tien-do/${sched.id}/dat-dang-dung`).expect(201);

    // 3. Kế hoạch tuần A.4.5 đã giao cho tuần 2026-W48 (60 m3) và tuần 2026-W49 (80 m3)
    const planW48 = (
      await api(t.app, director)
        .post(`/du-an/${projectId}/ke-hoach-ky`, {
          hopDongId: mainContract.id,
          loai: 'TUAN',
          tuNgay: '2026-11-23',
          denNgay: '2026-11-29',
          dong: [{ dongBoqKey: boqLineKey, hangMucId: wbsId, noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuongKeHoach: '60' }],
        })
        .expect(201)
    ).body as { id: string };
    await api(t.app, director).post(`/ke-hoach-ky/${planW48.id}/giao`).expect(200);

    const planW49 = (
      await api(t.app, director)
        .post(`/du-an/${projectId}/ke-hoach-ky`, {
          hopDongId: mainContract.id,
          loai: 'TUAN',
          tuNgay: '2026-11-30',
          denNgay: '2026-12-06',
          dong: [{ dongBoqKey: boqLineKey, hangMucId: wbsId, noiDung: 'Bê tông thân trụ C30 tuần tới', donVi: 'm3', khoiLuongKeHoach: '80' }],
        })
        .expect(201)
    ).body as { id: string };
    await api(t.app, director).post(`/ke-hoach-ky/${planW49.id}/giao`).expect(200);

    // 4. Nhật ký tuần W48: một nhật ký gốc (20 m3) bị đính chính bởi bản đính chính (45 m3 + sự việc + ảnh PNG)
    const origDiary = (
      await api(t.app, engineer)
        .post(`/du-an/${projectId}/nhat-ky`, {
          khoaDongBo: randomUUID(),
          ngay: '2026-11-24',
          ca: 'CA_NGAY',
          hopDongId: mainContract.id,
          thoiTiet: { sang: 'Nắng nhẹ' },
          congViec: [{ viTri: 'Trụ T1', moTa: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '20', dongBoqKey: boqLineKey, hangMucId: wbsId }],
          nhanLuc: [{ ten: 'Công nhân bê tông', soLuong: '10' }],
          thietBi: [{ ten: 'Bơm bê tông', soLuong: '1' }],
        })
        .expect(201)
    ).body as { id: string };
    await api(t.app, engineer).post(`/nhat-ky/${origDiary.id}/gui-xac-nhan`).expect(201);
    await api(t.app, commander).post(`/nhat-ky/${origDiary.id}/xac-nhan`).expect(201);

    const corrDiary = (
      await api(t.app, engineer)
        .post(`/nhat-ky/${origDiary.id}/dinh-chinh`, {
          khoaDongBo: randomUUID(),
          ngay: '2026-11-24',
          ca: 'CA_NGAY',
          hopDongId: mainContract.id,
          lyDo: 'Cập nhật lại khối lượng sau đo đạc',
          thoiTiet: { sang: 'Nắng nhẹ' },
          congViec: [{ viTri: 'Trụ T1', moTa: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '45', dongBoqKey: boqLineKey, hangMucId: wbsId }],
          nhanLuc: [{ ten: 'Công nhân bê tông', soLuong: '10' }],
          thietBi: [{ ten: 'Bơm bê tông', soLuong: '1' }],
          suViec: [{ loai: 'CHAT_LUONG', mucDo: 'NHE', moTa: 'Vết rỗ nhỏ mặt ngoài ván khuôn trụ T1' }],
        })
        .expect(201)
    ).body as { id: string };
    await api(t.app, commander).post(`/nhat-ky/${corrDiary.id}/xac-nhan`).expect(201);
    confirmedDiaryId = corrDiary.id;

    // Ảnh đính kèm nhật ký (PNG 1x1) và một ảnh ở dự án khác
    const photoRes = await api(t.app, engineer)
      .upload('/tep', PNG_1X1, 'anh-tru-t1.png', { doiTuong: 'SiteDiary', doiTuongId: confirmedDiaryId })
      .expect(201);
    diaryPhotoId = photoRes.body.id as string;

    const otherDiary = (
      await api(t.app, engineer)
        .post(`/du-an/${prepProjectId}/nhat-ky`, {
          khoaDongBo: randomUUID(),
          ngay: '2026-11-24',
          ca: 'CA_NGAY',
          thoiTiet: { sang: 'Nắng' },
          congViec: [{ viTri: 'Bãi', moTa: 'Khảo sát mặt bằng' }],
          nhanLuc: [{ ten: 'Kỹ sư', soLuong: '2' }],
          thietBi: [{ ten: 'Máy toàn đạc', soLuong: '1' }],
        })
        .expect(201)
    ).body as { id: string };
    const otherPhotoRes = await api(t.app, engineer)
      .upload('/tep', PNG_1X1, 'anh-du-an-khac.png', { doiTuong: 'SiteDiary', doiTuongId: otherDiary.id })
      .expect(201);
    otherProjectPhotoId = otherPhotoRes.body.id as string;

    // Lệnh dừng thi công (PL-08)
    const stopRes = (
      await api(t.app, commander)
        .post(`/du-an/${projectId}/lenh-dung`, { lyDo: 'Chờ kết quả thí nghiệm mẫu bê tông', hangMucId: wbsId })
        .expect(201)
    ).body as { id: string };
    stopOrderId = stopRes.id;

    // 5. Biên bản nghiệm thu trong tuần W48 (M3)
    const accRes = (
      await api(t.app, engineer)
        .post(`/du-an/${projectId}/nghiem-thu/bien-ban`, {
          hopDongId: mainContract.id,
          loai: 'CONG_VIEC',
          so: uniq('NT-W48'),
          ngay: '2026-11-26',
          hangMucId: wbsId,
          ketLuan: 'DAT',
          dong: [{ dongBoqKey: boqLineKey, khoiLuong: '45' }],
        })
        .expect(201)
    ).body as { id: string };
    acceptanceId = accRes.id;

    // 6. Đề trình, hỏi đáp, tồn tại (M10) — tạo qua API rồi lùi hạn về trong tuần W48 để kiểm đếm mở & quá hạn tại 2026-11-29
    const subRes = (
      await api(t.app, commander)
        .post(`/du-an/${projectId}/de-trinh`, { loai: 'VAT_LIEU', tieuDe: 'Đề trình cấp phối bê tông C30', nguoiNhan: 'TVGS' })
        .expect(201)
    ).body as { id: string };
    await api(t.app, commander)
      .post(`/de-trinh/${subRes.id}/gui`, { noiDung: 'Trình phê duyệt lần 1', hanTraLoi: '2027-01-15' })
      .expect(201);
    submittalId = subRes.id;
    await t.prisma.submittalRound.updateMany({ where: { submittalId }, data: { dueDate: new Date('2026-11-25T00:00:00.000Z') } });

    const rfiRes = (
      await api(t.app, commander)
        .post(`/du-an/${projectId}/hoi-dap`, {
          tieuDe: 'Làm rõ thép tăng cường mũ trụ',
          cauHoi: 'Cần xác nhận bước cốt đai tại đỉnh trụ.',
          nguoiTraLoi: 'Tư vấn thiết kế',
          hanTraLoi: '2027-01-15',
        })
        .expect(201)
    ).body as { id: string };
    rfiId = rfiRes.id;
    await t.prisma.rfi.update({ where: { id: rfiId }, data: { dueDate: new Date('2026-11-26T00:00:00.000Z') } });

    const issueRes = (
      await api(t.app, director)
        .post(`/du-an/${projectId}/ton-tai`, {
          loai: 'CHAT_LUONG',
          mucDo: 'TRUNG_BINH',
          tieuDe: 'Ván khuôn bị hở chân trụ T1',
          viTri: 'Trụ T1',
          nguoiChiuTrachNhiem: 'Tổ bê tông 1',
          hanSua: '2027-01-15',
        })
        .expect(201)
    ).body as { id: string };
    issueId = issueRes.id;
    await t.prisma.siteIssue.update({ where: { id: issueId }, data: { dueDate: new Date('2026-11-27T00:00:00.000Z') } });

    // 7. Vật tư nhập kho đã ghi sổ trong tuần W48 (M9): 10 tấn xi măng × 1.500.000 = 15.000.000 đ
    const mat = (
      await api(t.app, supply)
        .post('/vat-tu', { ma: uniq('XM-M254'), ten: 'Xi măng PCB40 giả lập', donVi: 'tấn' })
        .expect(201)
    ).body as { id: string };
    materialId = mat.id;
    const wh = (
      await api(t.app, supply)
        .post('/kho', { projectId, loai: 'CONG_TRINH', ma: uniq('K-M254'), ten: 'Kho công trường M25-4' })
        .expect(201)
    ).body as { id: string };
    const voucher = (
      await api(t.app, supply)
        .post(`/kho/${wh.id}/phieu`, {
          loai: 'PHIEU_NHAP',
          ngay: '2026-11-25',
          nhaCungCapId: supplier.id,
          lyDo: 'Nhập xi măng phục vụ đổ bê tông trụ T1',
          dong: [{ vatTuId: materialId, soLuong: '10', donGia: '1500000' }],
        })
        .expect(201)
    ).body as { id: string };
    await api(t.app, supply).post(`/phieu-kho/${voucher.id}/ghi-so`, {}).expect(201);
    receiptVoucherId = voucher.id;

    // 8. Dự án thứ 3 chỉ có bản tiến độ đang dùng (KHÔNG có kế hoạch tuần tới đã giao) để kiểm nhánh SINH_TU_TIEN_DO
    const c3 = await createContractViaApi(t.app, editor, scheduleOnlyProjectId, {
      chieu: 'NHAN_THAU',
      so: uniq('HD-TD'),
      ngayKy: '2026-10-01',
      benGiaoId: investor.id,
      benNhanId: self.id,
      giaTri: '3000000000',
      phan: [{ ma: 'P1', ten: 'Phần đường', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const b3 = (
      await api(t.app, editor)
        .post(`/phien-ban/${c3.versions[0].id}/boq`, {
          phanId: c3.parts[0].id,
          ma: 'DD-01',
          noiDung: 'Đắp đất nền đường K98',
          donVi: 'm3',
          khoiLuong: '120',
          donGia: '150000',
        })
        .expect(201)
    ).body as { lineKey: string };
    await activateViaApi(t.app, editor, director, c3.versions[0].id, { ngayHieuLuc: '2026-10-01' });
    const s3 = (
      await api(t.app, director)
        .post(`/du-an/${scheduleOnlyProjectId}/tien-do`, { ten: 'Tiến độ dự án 3', hopDongId: c3.id })
        .expect(201)
    ).body as { id: string };
    const t3 = (
      await api(t.app, director)
        .post(`/tien-do/${s3.id}/cong-viec`, {
          ten: 'Đắp nền đường K98',
          loai: 'CONG_VIEC',
          batDau: '2026-11-30',
          ketThuc: '2026-12-05',
          cachTinh: 'THEO_KHOI_LUONG',
        })
        .expect(201)
    ).body as { id: string };
    await api(t.app, director)
      .put(`/cong-viec-tien-do/${t3.id}/khoi-luong`, { dong: [{ dongBoqKey: b3.lineKey, khoiLuongKeHoach: '120' }] })
      .expect(200);
    await api(t.app, director).post(`/tien-do/${s3.id}/dat-dang-dung`).expect(201);
  }, 30_000);

  afterAll(async () => {
    await t?.close();
  });

  it('M25 B.4 số 1: chạy báo cáo dựng sẵn TUAN_DU_AN đúng đủ 9 khối, che giá vật tư theo KHO_XEM_GIA, liên kết nguồn và xuất Excel', async () => {
    // Kế toán (có KHO_XEM_GIA) thấy đầy đủ cột giá trị vật tư nhập
    const repAcc = (
      await api(t.app, accountant).get(`/bao-cao/TUAN_DU_AN?projectId=${projectId}&tuan=2026-W48`).expect(200)
    ).body;
    expect(repAcc.maBaoCao).toBe('TUAN_DU_AN');
    expect(repAcc.daCheCot).toBe(false);
    expect(repAcc.cot.map((c: { ma: string }) => c.ma)).toContain('giaTriVatTu');
    expect(repAcc.tong.giaTriVatTu).toBe('15000000');

    const k = repAcc.khoi as WeeklyProjectBlocks;
    // Khối 1: nhật ký đính chính thay bản gốc → đúng 45 m3 (không phải 20 + 45 = 65!), kế hoạch tuần 60 m3 -> 75% (7500 bp)
    expect(k.ketQuaTuan.soNhatKyXacNhan).toBe(1);
    expect(k.ketQuaTuan.coKeHoachTuan).toBe(true);
    expect(k.ketQuaTuan.dong[0]).toMatchObject({ keHoach: '60.0000', thucHien: '45.0000', tyLeDatPhanVan: 7500 });
    // Khối 2: tiến độ M12-3
    expect(k.tienDo.coTienDo).toBe(true);
    expect(k.tienDo.tyLeThucTePhanVan).toBe(2250); // 45 / 200 = 22.50%
    // Khối 3: nghiệm thu trong tuần
    expect(k.nghiemThu.tongSo).toBe(1);
    expect(k.nghiemThu.dat).toBe(1);
    expect(k.nghiemThu.danhSach[0].id).toBe(acceptanceId);
    // Khối 4: đề trình – hỏi đáp – tồn tại mở & quá hạn
    expect(k.deTrinhHoiDapTonTai).toEqual({
      deTrinhMo: 1,
      deTrinhQuaHan: 1,
      hoiDapMo: 1,
      hoiDapQuaHan: 1,
      tonTaiMo: 1,
      tonTaiQuaHan: 1,
    });
    // Khối 5: sự việc & lệnh dừng
    expect(k.suViecLenhDung.soSuViec).toBe(1);
    expect(k.suViecLenhDung.soLenhDungDangHieuLuc).toBe(1);
    expect(k.suViecLenhDung.lenhDung[0].id).toBe(stopOrderId);
    // Khối 6: an toàn (M23 chưa triển khai → không hiện 0 giả)
    expect(k.anToan.coDuLieu).toBe(false);
    expect(k.anToan.soHopDauCa).toBeNull();
    expect(k.anToan.soSuCoAnToan).toBeNull();
    // Khối 7: vật tư nhập chính
    expect(k.vatTuNhapChinh.soPhieuNhap).toBe(1);
    expect(k.vatTuNhapChinh.tongGiaTri).toBe('15000000');
    expect(k.vatTuNhapChinh.vatTu[0]).toMatchObject({ vatTuId: materialId, soLuong: '10.0000', giaTri: '15000000' });
    // Khối 8: ảnh tiêu biểu
    expect(k.anhTieuBieu.tongSoAnhTrongTuan).toBe(1);
    expect(k.anhTieuBieu.danhSach[0].tepId).toBe(diaryPhotoId);
    // Khối 9: kế hoạch tuần tới lấy từ PeriodPlan đã giao
    expect(k.keHoachTuanToi.maKy).toBe('2026-W49');
    expect(k.keHoachTuanToi.nguon).toBe('KE_HOACH_TUAN_DA_GIAO');
    expect(k.keHoachTuanToi.dong[0].khoiLuongKeHoach).toBe('80.0000');

    // Khối 9 nhánh dự phòng: dự án không có kế hoạch tuần tới đã giao thì sinh tự động từ tiến độ đang dùng (120 m3)
    const repS3 = (
      await api(t.app, director).get(`/bao-cao/TUAN_DU_AN?projectId=${scheduleOnlyProjectId}&tuan=2026-W48`).expect(200)
    ).body;
    const k3 = repS3.khoi as WeeklyProjectBlocks;
    expect(k3.keHoachTuanToi.nguon).toBe('SINH_TU_TIEN_DO');
    expect(k3.keHoachTuanToi.dong[0].khoiLuongKeHoach).toBe('120.0000');

    // Chỉ huy trưởng KHÔNG có KHO_XEM_GIA → cột giaTriVatTu và giá trị vật tư bị che
    const repChief = (
      await api(t.app, commander).get(`/bao-cao/TUAN_DU_AN?projectId=${projectId}&tuan=2026-W48`).expect(200)
    ).body;
    expect(repChief.daCheCot).toBe(true);
    expect(repChief.cot.map((c: { ma: string }) => c.ma)).not.toContain('giaTriVatTu');
    expect((repChief.khoi as WeeklyProjectBlocks).vatTuNhapChinh.tongGiaTri).toBeNull();

    // Liên kết nguồn từng ô trả đúng chứng từ gốc
    const srcDiary = (
      await api(t.app, commander)
        .get(`/bao-cao/TUAN_DU_AN/nguon?projectId=${projectId}&tuan=2026-W48&dongKey=ket-qua:0&cot=thucHien`)
        .expect(200)
    ).body;
    expect(srcDiary.banGhi.map((b: { id: string }) => b.id)).toEqual([confirmedDiaryId]);

    const srcAcc = (
      await api(t.app, commander)
        .get(`/bao-cao/TUAN_DU_AN/nguon?projectId=${projectId}&tuan=2026-W48&dongKey=nghiem-thu:tong&cot=thucHien`)
        .expect(200)
    ).body;
    expect(srcAcc.banGhi.map((b: { id: string }) => b.id)).toEqual([acceptanceId]);

    const srcSub = (
      await api(t.app, commander)
        .get(`/bao-cao/TUAN_DU_AN/nguon?projectId=${projectId}&tuan=2026-W48&dongKey=m10:de-trinh&cot=thucHien`)
        .expect(200)
    ).body;
    expect(srcSub.banGhi.map((b: { id: string }) => b.id)).toEqual([submittalId]);

    const srcRfi = (
      await api(t.app, commander)
        .get(`/bao-cao/TUAN_DU_AN/nguon?projectId=${projectId}&tuan=2026-W48&dongKey=m10:hoi-dap&cot=thucHien`)
        .expect(200)
    ).body;
    expect(srcRfi.banGhi.map((b: { id: string }) => b.id)).toEqual([rfiId]);

    const srcIssue = (
      await api(t.app, commander)
        .get(`/bao-cao/TUAN_DU_AN/nguon?projectId=${projectId}&tuan=2026-W48&dongKey=m10:ton-tai&cot=thucHien`)
        .expect(200)
    ).body;
    expect(srcIssue.banGhi.map((b: { id: string }) => b.id)).toEqual([issueId]);

    const srcStock = (
      await api(t.app, accountant)
        .get(`/bao-cao/TUAN_DU_AN/nguon?projectId=${projectId}&tuan=2026-W48&dongKey=vat-tu:${materialId}&cot=giaTriVatTu`)
        .expect(200)
    ).body;
    expect(srcStock.banGhi.map((b: { id: string }) => b.id)).toEqual([receiptVoucherId]);
    expect(srcStock.tongGiaTri).toBe('15000000');

    // Xuất Excel TUAN_DU_AN ghi nhật ký truy cập và che giá với chỉ huy trưởng
    const xlsChief = await api(t.app, commander)
      .get(`/bao-cao/TUAN_DU_AN/xuat-excel?projectId=${projectId}&tuan=2026-W48`)
      .buffer(true)
      .parse(binaryParse)
      .expect(200);
    const xlsText = await readXlsxText(xlsChief.body as Buffer);
    expect(xlsText).toContain(MANAGEMENT_DISCLAIMER);
    expect(xlsText).not.toContain('15000000');

    // Tài khoản ngoài bị chặn ở danh mục báo cáo M25
    await api(t.app, owner).get(`/bao-cao/TUAN_DU_AN?projectId=${projectId}&tuan=2026-W48`).expect(403);
  });

  it('M25 B.9 số 6 (bài bắt buộc): mẫu mặc định nạp tắt -> bật sinh kỳ cho CHT dự án THI_CONG -> nộp chụp số liệu -> Gửi chỉ sau duyệt -> ownerReports chặn/mở Chủ đầu tư và tự gom M27', async () => {
    // 1. Mẫu mặc định "Báo cáo tuần của dự án" đã nạp sẵn ở trạng thái TẮT (enabled = false)
    const templates = (await api(t.app, admin).get('/bao-cao-dinh-ky/mau').expect(200)).body as {
      id: string;
      ma: string;
      ten: string;
      dangBat: boolean;
      phan: { id: string; loai: string; tieuDe: string; cauHinh: Record<string, unknown> | null }[];
    }[];
    const defaultTpl = templates.find((m) => m.ma === DEFAULT_WEEKLY_PROJECT_TEMPLATE_CODE);
    expect(defaultTpl).toBeDefined();
    expect(defaultTpl!.ten).toBe('Báo cáo tuần của dự án');
    expect(defaultTpl!.dangBat).toBe(false);
    expect(defaultTpl!.phan.map((p) => p.loai)).toEqual(['BAO_CAO_DUNG_SAN', 'VIET_TAY', 'KE_HOACH_KY_SAU']);
    expect(defaultTpl!.phan[0].cauHinh).toEqual({ maBaoCao: 'TUAN_DU_AN' });

    // Khi mẫu đang TẮT, chạy tiến trình cho mẫu này không sinh kỳ nào
    const genOff = (
      await api(t.app, admin)
        .post('/bao-cao-dinh-ky/tien-trinh', { luc: '2026-11-25T02:00:00.000Z', mauId: defaultTpl!.id })
        .expect(201)
    ).body as { sinhMoi: number };
    expect(genOff.sinhMoi).toBe(0);

    // 2. Quản trị bật mẫu → chạy tiến trình sinh kỳ 2026-W48 (tuần 23–29/11/2026) và W49 cho CHT dự án THI_CONG
    //    Lưu ý: tắt lại ngay trong `finally` để không ảnh hưởng kiểm thử song song khác.
    let reportW48Id = '';
    let reportW49Id = '';
    await api(t.app, admin).put(`/bao-cao-dinh-ky/mau/${defaultTpl!.id}`, { dangBat: true }).expect(200);
    try {
      await api(t.app, admin)
        .post('/bao-cao-dinh-ky/tien-trinh', { luc: '2026-11-25T02:00:00.000Z', mauId: defaultTpl!.id })
        .expect(201);
      await api(t.app, admin)
        .post('/bao-cao-dinh-ky/tien-trinh', { luc: '2026-12-02T02:00:00.000Z', mauId: defaultTpl!.id })
        .expect(201);
    } finally {
      await api(t.app, admin).put(`/bao-cao-dinh-ky/mau/${defaultTpl!.id}`, { dangBat: false }).expect(200);
    }

    const myW48 = (
      await api(t.app, commander)
        .get(`/bao-cao-dinh-ky/cua-toi?mauId=${defaultTpl!.id}&maKy=2026-W48`)
        .expect(200)
    ).body.baoCao as { id: string; duAnId: string }[];
    const ownW48 = myW48.find((r) => r.duAnId === projectId);
    expect(ownW48).toBeDefined();
    // Dự án ở giai đoạn CHUAN_BI không được sinh kỳ
    expect(myW48.some((r) => r.duAnId === prepProjectId)).toBe(false);
    reportW48Id = ownW48!.id;

    const myW49 = (
      await api(t.app, commander)
        .get(`/bao-cao-dinh-ky/cua-toi?mauId=${defaultTpl!.id}&maKy=2026-W49`)
        .expect(200)
    ).body.baoCao as { id: string; duAnId: string }[];
    reportW49Id = myW49.find((r) => r.duAnId === projectId)!.id;

    // 3. Chỉ huy trưởng lưu nháp: chọn ảnh tiêu biểu, viết tay "Khó khăn, kiến nghị" (từ chối ảnh dự án khác)
    const manualSecId = defaultTpl!.phan.find((p) => p.loai === 'VIET_TAY')!.id;
    const planSecId = defaultTpl!.phan.find((p) => p.loai === 'KE_HOACH_KY_SAU')!.id;

    await api(t.app, commander)
      .put(`/bao-cao-dinh-ky/${reportW48Id}`, { anhTieuBieuIds: [otherProjectPhotoId] })
      .expect(400);

    const draft = (
      await api(t.app, commander)
        .put(`/bao-cao-dinh-ky/${reportW48Id}`, {
          anhTieuBieuIds: [diaryPhotoId],
          noiDungVietTay: { [manualSecId]: 'Đề nghị chủ đầu tư sớm bàn giao mặt bằng mố M2.' },
          keHoachKySau: [
            { phanId: planSecId, tieuDe: 'Hoàn thành đổ bê tông đốt 2 trụ T1', nguoiThucHienId: commander.id, han: '2026-12-04' },
          ],
        })
        .expect(200)
    ).body;
    expect(draft.trangThai).toBe('NHAP');
    expect(draft.anhTieuBieuIds).toEqual([diaryPhotoId]);

    // 4. Nộp báo cáo → chụp số liệu bất biến; thêm tồn tại mới sau khi nộp KHÔNG làm đổi bản chụp
    const submitted = (await api(t.app, commander).post(`/bao-cao-dinh-ky/${reportW48Id}/nop`, {}).expect(201)).body;
    expect(submitted.trangThai).toBe('DA_NOP');
    expect(submitted.daChupSoLieu).toBe(true);
    const builtinAtSubmit = submitted.phan[0].duLieuTuDong as BuiltinReportSectionData;
    expect(builtinAtSubmit.loai).toBe('BAO_CAO_DUNG_SAN');
    expect(builtinAtSubmit.maBaoCao).toBe('TUAN_DU_AN');
    // Chỉ huy trưởng đọc lại vẫn bị che giá trị vật tư
    expect(builtinAtSubmit.daCheCot).toBe(true);
    expect((builtinAtSubmit.khoi as unknown as WeeklyProjectBlocks).vatTuNhapChinh.tongGiaTri).toBeNull();
    expect((builtinAtSubmit.khoi as unknown as WeeklyProjectBlocks).anhTieuBieu.soAnhDaChon).toBe(1);
    expect((builtinAtSubmit.khoi as unknown as WeeklyProjectBlocks).deTrinhHoiDapTonTai.tonTaiMo).toBe(1);

    // Quản trị (có KHO_XEM_GIA) đọc cùng bản chụp lại thấy giá trị vật tư gốc 15.000.000 đ
    const asAdmin = (await api(t.app, admin).get(`/bao-cao-dinh-ky/${reportW48Id}`).expect(200)).body;
    expect(((asAdmin.phan[0].duLieuTuDong as BuiltinReportSectionData).khoi as unknown as WeeklyProjectBlocks).vatTuNhapChinh.tongGiaTri).toBe(
      '15000000',
    );

    // Thêm một tồn tại mới SAU KHI NỘP — số tồn tại trong bản chụp đã nộp KHÔNG ĐỔI (vẫn = 1)
    await api(t.app, director)
      .post(`/du-an/${projectId}/ton-tai`, {
        loai: 'AN_TOAN',
        mucDo: 'NHE',
        tieuDe: 'Tồn tại phát sinh sau khi nộp báo cáo',
        viTri: 'Trụ T1',
        nguoiChiuTrachNhiem: 'Tổ 1',
        hanSua: '2027-01-20',
      })
      .expect(201);
    const afterMutation = (await api(t.app, director).get(`/bao-cao-dinh-ky/${reportW48Id}`).expect(200)).body;
    expect(
      ((afterMutation.phan[0].duLieuTuDong as BuiltinReportSectionData).khoi as unknown as WeeklyProjectBlocks).deTrinhHoiDapTonTai
        .tonTaiMo,
    ).toBe(1);

    // 5. "Gửi" CHỈ sau khi người nhận duyệt để gửi (DA_DUYET_GUI)
    // Khi đang DA_NOP -> Gửi bị từ chối (409)
    await api(t.app, director).post(`/bao-cao-dinh-ky/${reportW48Id}/gui`, { noiGui: 'Chủ đầu tư' }).expect(409);
    // Người nhận mới chỉ bấm Đã xem (DA_XEM) -> Gửi vẫn bị từ chối (409)
    await api(t.app, director).post(`/bao-cao-dinh-ky/${reportW48Id}/xem`, { nhanXet: 'Đã đọc qua' }).expect(201);
    await api(t.app, director).post(`/bao-cao-dinh-ky/${reportW48Id}/gui`, { noiGui: 'Chủ đầu tư' }).expect(409);
    // Người lập không tự duyệt báo cáo của chính mình (403)
    await api(t.app, commander).post(`/bao-cao-dinh-ky/${reportW48Id}/duyet-gui`, {}).expect(403);

    // Giám đốc dự án (người nhận) duyệt để gửi → DA_DUYET_GUI
    const approved = (
      await api(t.app, director)
        .post(`/bao-cao-dinh-ky/${reportW48Id}/duyet-gui`, { nhanXet: 'Số liệu khớp, đồng ý gửi chủ đầu tư.' })
        .expect(201)
    ).body;
    expect(approved.trangThai).toBe('DA_DUYET_GUI');
    expect(approved.coTheGui).toBe(true);
    expect(approved.coMoBaoCaoChoChuDauTu).toBe(false);

    // Chủ đầu tư chưa thấy gì vì cờ ownerReports đang TẮT và báo cáo cũng chưa gửi
    await api(t.app, owner).get(`/du-an/${projectId}/chu-dau-tu/bao-cao-tuan`).expect(403);

    // 6. Thực hiện thao tác Gửi khi ownerReports đang TẮT → ghi nhận đã gửi ngoài phần mềm (NGOAI_PHAN_MEM) + chụp tệp Excel
    const sent = (
      await api(t.app, director)
        .post(`/bao-cao-dinh-ky/${reportW48Id}/gui`, {
          noiGui: 'Chủ đầu tư và Tư vấn giám sát',
          ghiChu: 'Đã gửi qua công văn tuần 48',
        })
        .expect(201)
    ).body;
    expect(sent.trangThai).toBe('DA_GUI');
    expect(sent.noiGui).toBe('Chủ đầu tư và Tư vấn giám sát');
    expect(sent.kenhGui).toBe('NGOAI_PHAN_MEM');
    expect(sent.tepGui).toBeTruthy();
    expect(sent.tepGui.tepDinhKemId).toBeTruthy();

    // Báo cáo đã gửi không trả lại được và không gửi lại lần hai được
    await api(t.app, director).post(`/bao-cao-dinh-ky/${reportW48Id}/tra-lai`, { lyDo: 'Thử trả lại' }).expect(409);
    await api(t.app, director).post(`/bao-cao-dinh-ky/${reportW48Id}/gui`, { noiGui: 'Gửi lại' }).expect(409);

    // Tải tệp Excel chụp lúc gửi: có nội dung viết tay, câu miễn trừ PL-71, KHÔNG chứa giá trị vật tư nội bộ 15000000
    const sentXlsRes = await api(t.app, director).get(sent.tepGui.duongDanTai).buffer(true).parse(binaryParse).expect(200);
    const sentXlsText = await readXlsxText(sentXlsRes.body as Buffer);
    expect(sentXlsText).toContain('Báo cáo tuần của dự án');
    expect(sentXlsText).toContain('Chủ đầu tư và Tư vấn giám sát');
    expect(sentXlsText).toContain('Đề nghị chủ đầu tư sớm bàn giao mặt bằng mố M2.');
    expect(sentXlsText).toContain(MANAGEMENT_DISCLAIMER);
    expect(sentXlsText).not.toContain('15000000');

    // Thư mục 12 Báo cáo trong Hồ sơ dự án (M27) tự gom tệp báo cáo tuần đã gửi
    const folders = (await api(t.app, director).get(`/du-an/${projectId}/ho-so/thu-muc`).expect(200)).body as {
      id: string;
      maMau: string | null;
      tuGom: string | null;
    }[];
    const reportFolder = folders.find((f) => f.tuGom === 'BAO_CAO');
    expect(reportFolder).toBeDefined();
    const folderDetail = (
      await api(t.app, director).get(`/du-an/${projectId}/ho-so/thu-muc/${reportFolder!.id}`).expect(200)
    ).body as { tuGom: { ten: string; tep: { id: string }[] }[] };
    expect(folderDetail.tuGom.some((item) => item.tep.some((f) => f.id === sent.tepGui.tepDinhKemId))).toBe(true);

    // 7. Cờ ownerReports: khi TẮT chủ đầu tư KHÔNG thấy báo cáo (403); khi BẬT chủ đầu tư thấy báo cáo đã gửi của đúng dự án mình
    await api(t.app, owner).get(`/du-an/${projectId}/chu-dau-tu/bao-cao-tuan`).expect(403);
    await api(t.app, owner).get(`/chu-dau-tu/bao-cao-tuan/${reportW48Id}`).expect(403);
    await api(t.app, owner).get(`/chu-dau-tu/bao-cao-tuan/${reportW48Id}/tep`).expect(403);

    // Kiểm tra trạng thái cờ mặc định tắt và bật cờ bởi quản trị (ghi AccessLog DOI_QUYEN)
    const flagBefore = (await api(t.app, admin).get(`/du-an/${projectId}/tai-khoan-ngoai/bao-cao-tuan`).expect(200)).body;
    expect(flagBefore).toEqual({ projectId, bat: false });
    const flagOn = (
      await api(t.app, admin).put(`/du-an/${projectId}/tai-khoan-ngoai/bao-cao-tuan`, { bat: true }).expect(200)
    ).body;
    expect(flagOn).toEqual({ projectId, bat: true });

    // Chủ đầu tư dự án này xem được danh sách báo cáo tuần ĐÃ GỬI (không thấy W49 chưa gửi!)
    const ownerList = (
      await api(t.app, owner).get(`/du-an/${projectId}/chu-dau-tu/bao-cao-tuan`).expect(200)
    ).body as { id: string; maKy: string }[];
    expect(ownerList.map((r) => r.id)).toEqual([reportW48Id]);
    expect(ownerList.some((r) => r.id === reportW49Id)).toBe(false);

    // Chủ đầu tư đọc chi tiết: thấy phần viết tay và TUAN_DU_AN đã che toàn bộ giá trị vật tư + không có nhận xét nội bộ
    const ownerDetail = (await api(t.app, owner).get(`/chu-dau-tu/bao-cao-tuan/${reportW48Id}`).expect(200)).body;
    expect(ownerDetail.noiGui).toBe('Chủ đầu tư và Tư vấn giám sát');
    expect(ownerDetail.phan[1].noiDungVietTay).toBe('Đề nghị chủ đầu tư sớm bàn giao mặt bằng mố M2.');
    const ownerBuiltin = ownerDetail.phan[0].duLieuTuDong as BuiltinReportSectionData;
    expect(ownerBuiltin.cot.map((c) => c.ma)).not.toContain('giaTriVatTu');
    expect((ownerBuiltin.khoi as unknown as WeeklyProjectBlocks).vatTuNhapChinh.tongGiaTri).toBeNull();
    expect(ownerDetail).not.toHaveProperty('nhanXet');

    // Chủ đầu tư tải được tệp Excel chụp lúc gửi
    const ownerFileRes = await api(t.app, owner).get(`/chu-dau-tu/bao-cao-tuan/${reportW48Id}/tep`).buffer(true).parse(binaryParse).expect(200);
    expect(await readXlsxText(ownerFileRes.body as Buffer)).toContain('Báo cáo tuần của dự án');

    // Chủ đầu tư dự án khác, tư vấn giám sát, thầu phụ đều bị chặn
    await api(t.app, otherOwner).get(`/du-an/${projectId}/chu-dau-tu/bao-cao-tuan`).expect(404);
    await api(t.app, otherOwner).get(`/chu-dau-tu/bao-cao-tuan/${reportW48Id}`).expect(404);
    await api(t.app, tvgs).get(`/du-an/${projectId}/chu-dau-tu/bao-cao-tuan`).expect(403);
    await api(t.app, sub).get(`/du-an/${projectId}/chu-dau-tu/bao-cao-tuan`).expect(403);

    // Gửi kỳ W49 khi cờ ownerReports đang BẬT → ghi kênh CONG_NGOAI và hiện ngay cho chủ đầu tư
    await api(t.app, commander).post(`/bao-cao-dinh-ky/${reportW49Id}/nop`, {}).expect(201);
    await api(t.app, director).post(`/bao-cao-dinh-ky/${reportW49Id}/duyet-gui`, {}).expect(201);
    const sentW49 = (
      await api(t.app, director).post(`/bao-cao-dinh-ky/${reportW49Id}/gui`, { noiGui: 'Chủ đầu tư' }).expect(201)
    ).body;
    expect(sentW49.trangThai).toBe('DA_GUI');
    expect(sentW49.kenhGui).toBe('CONG_NGOAI');

    const ownerList2 = (
      await api(t.app, owner).get(`/du-an/${projectId}/chu-dau-tu/bao-cao-tuan`).expect(200)
    ).body as { id: string }[];
    expect(ownerList2.map((r) => r.id)).toContain(reportW49Id);

    // Tắt lại cờ ownerReports → chủ đầu tư lập tức bị chặn lại (403)
    await api(t.app, admin).put(`/du-an/${projectId}/tai-khoan-ngoai/bao-cao-tuan`, { bat: false }).expect(200);
    await api(t.app, owner).get(`/du-an/${projectId}/chu-dau-tu/bao-cao-tuan`).expect(403);
  });
});
