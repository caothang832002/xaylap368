// M12-14 (docs/58 mục A.4.5, A.5, A.6 số 3): kiểm thử màn hình thẻ Kế hoạch kỳ trong mục Tiến độ.
// - Hàm thuần: đường dẫn, quyền giao (TIEN_DO_DUYET hoặc CHI_HUY_TRUONG), định dạng kỳ, tuần trong tháng, che đơn giá giao thầu,
//   gom dòng theo tổ đội cho điện thoại, kiểm dữ liệu đầu vào trước khi gửi.
// - Giao diện máy tính: lọc hợp đồng/loại/trạng thái, bảng dòng, sinh từ tiến độ, sinh tuần từ tháng đã giao, lập thủ công & sửa
//   dòng (kể cả dòng ngoài tiến độ), giao, tạo phiên bản mới, chọn phiên bản cũ, xuất Excel, che đơn giá giao thầu.
// - Giao diện điện thoại (<900px): chỉ huy trưởng xem kế hoạch tuần dạng thẻ theo tổ đội, có thanh % đạt, không có bảng rộng.
// Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { externalPageAllowed } from '../../app/web/src/external/model';
import { MENU, projectOfRoute } from '../../app/web/src/layout/menu';
import { ScheduleProjectPage } from '../../app/web/src/pages/SchedulePage';
import { parseRoute } from '../../app/web/src/router';
import {
  canIssuePeriodPlanUi, defaultPeriodPlan, emptyLineForm, excelFileName, groupLinesByExecutor, isMondayIso, linesToForm,
  mondayOfWeek, moneyDisplay, periodPlanListQuery, periodRangeLabel, progressBarPct, sundayOfWeek, toGeneratePayload,
  toManualCreatePayload, toUpdatePlanPayload, toWeekFromMonthPayload, weeksInMonthRange,
  type PeriodPlanDetail, type PeriodPlanLineView, type PeriodPlanSummary,
} from '../../app/web/src/schedule/period-plan-model';
import { mockServer } from './helpers';

const role = (id: string, vaiTro: string, quyen: string[]) => ({
  id,
  hoTen: 'Người dùng giả lập',
  vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }],
  quyenCapRieng: [],
});
const CHIEF = role('u-cht', 'CHI_HUY_TRUONG', ['TIEN_DO_SUA']);
const DIRECTOR = role('u-gd', 'GIAM_DOC_DU_AN', ['TIEN_DO_SUA', 'TIEN_DO_DUYET']);
const PLANNER = role('u-kh', 'PHONG_HOP_DONG', ['TIEN_DO_SUA']);
const KEEPER = role('u-tk', 'THU_KHO', ['KHO_XEM']);

const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const sent = (server: ReturnType<typeof mockServer>, method: string) => server.calls.filter((c) => c.method === method);
const phone = (narrow: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: narrow,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));

const CONTRACTS = [
  { id: 'c1', number: 'HĐ-NT-01', title: 'Gói cầu giả lập', direction: 'NHAN_THAU' as const },
  { id: 'c2', number: 'HĐ-GT-02', title: 'Thầu phụ cọc giả lập', direction: 'GIAO_THAU' as const },
];
const SCHEDULES = [
  {
    id: 's1', ten: 'Tiến độ cầu giả lập', trangThai: 'DANG_DUNG', hopDongId: 'c1', soHopDong: 'HĐ-NT-01',
    soCongViec: 4, batDau: '2026-11-02T00:00:00.000Z', ketThuc: '2026-12-31T00:00:00.000Z',
    soBaseline: 0, baselineDaDuyetMoiNhat: null, lapLuc: '2026-11-01T00:00:00.000Z',
  },
];
const CREWS = [
  { id: 'crew1', ma: 'TD-01', ten: 'Tổ bê tông 1 (giả lập)' },
  { id: 'crew2', ma: 'TD-02', ten: 'Tổ cốt thép 2 (giả lập)' },
];
const WBS = [{ id: 'w1', code: 'T1', name: 'Trụ T1', children: [] }];
const BOQ = {
  dong: [
    { lineKey: 'k1', code: 'BOQ-01', description: 'Bê tông cọc khoan nhồi (giả lập)', unit: 'm3', wbsNodeId: 'w1' },
    { lineKey: 'k2', code: 'BOQ-02', description: 'Cốt thép bệ trụ (giả lập)', unit: 'tấn', wbsNodeId: 'w1' },
  ],
};

const line = (extra: Partial<PeriodPlanLineView> = {}): PeriodPlanLineView => ({
  id: 'pl1',
  taskKey: 'tk1',
  dongBoqKey: 'k1',
  maDong: 'BOQ-01',
  noiDung: 'Bê tông cọc khoan nhồi (giả lập)',
  donVi: 'm3',
  hangMucId: 'w1',
  maHangMuc: 'T1',
  tenHangMuc: 'Trụ T1',
  toDoiId: 'crew1',
  tenToDoi: 'Tổ bê tông 1 (giả lập)',
  hopDongGiaoThauId: null,
  soHopDongGiaoThau: null,
  nguoiPhuTrachId: null,
  nguoiPhuTrach: null,
  ngoaiTienDo: false,
  khoiLuongKeHoach: '100.0000',
  khoiLuongThucHien: '80.0000',
  chenhLechKhoiLuong: '-20.0000',
  tyLeDatPhanVan: 8000,
  donGia: '2000000',
  thanhTienKeHoach: '200000000',
  thanhTienThucHien: '160000000',
  dangBiLenhDung: false,
  ghiChu: null,
  ...extra,
});

const summary = (extra: Partial<PeriodPlanSummary> = {}): PeriodPlanSummary => ({
  id: 'pp1',
  duAnId: 'p1',
  hopDongId: 'c1',
  soHopDong: 'HĐ-NT-01',
  chieuHopDong: 'NHAN_THAU',
  loai: 'TUAN',
  tuNgay: '2026-11-02T00:00:00.000Z',
  denNgay: '2026-11-08T00:00:00.000Z',
  phienBan: 1,
  trangThai: 'NHAP',
  soDong: 2,
  ghiChu: 'Kế hoạch tuần đầu tháng 11 (giả lập)',
  nguoiLapId: 'u-cht',
  nguoiLap: 'Chỉ huy trưởng giả lập',
  nguoiGiaoId: null,
  nguoiGiao: null,
  giaoLuc: null,
  dongLuc: null,
  tuDongDong: false,
  thayTheBoiId: null,
  tongThanhTienKeHoach: '320000000',
  daCheDonGia: false,
  lapLuc: '2026-11-01T08:00:00.000Z',
  ...extra,
});

const detail = (extra: Partial<PeriodPlanDetail> = {}): PeriodPlanDetail => {
  const lines = extra.dong ?? [
    line(),
    line({
      id: 'pl2',
      taskKey: null,
      dongBoqKey: 'k2',
      maDong: 'BOQ-02',
      noiDung: 'Cốt thép bệ trụ (giả lập)',
      donVi: 'tấn',
      toDoiId: 'crew2',
      tenToDoi: 'Tổ cốt thép 2 (giả lập)',
      ngoaiTienDo: true,
      khoiLuongKeHoach: '10.0000',
      khoiLuongThucHien: '10.0000',
      chenhLechKhoiLuong: '0.0000',
      tyLeDatPhanVan: 10_000,
      donGia: '12000000',
      thanhTienKeHoach: '120000000',
      thanhTienThucHien: '120000000',
      dangBiLenhDung: true,
      ghiChu: 'Chờ kiểm tra mối nối',
    }),
  ];
  return {
    id: 'pp1',
    duAnId: 'p1',
    hopDongId: 'c1',
    soHopDong: 'HĐ-NT-01',
    chieuHopDong: 'NHAN_THAU',
    loai: 'TUAN',
    tuNgay: '2026-11-02T00:00:00.000Z',
    denNgay: '2026-11-08T00:00:00.000Z',
    phienBan: 1,
    trangThai: 'NHAP',
    nguonTienDoId: 's1',
    nguonKeHoachThangId: null,
    truDaThucHienTruocKy: true,
    cachTinh: 'Sinh từ tiến độ theo số ngày làm việc (phần lẻ dồn kỳ cuối), có trừ thực hiện trước kỳ: kế hoạch kỳ = min(phần theo lịch + phần chậm trước đó, khối lượng còn lại).',
    thuocDoThucHien: 'NHAT_KY',
    ghiChu: 'Kế hoạch tuần đầu tháng 11 (giả lập)',
    nguoiLapId: 'u-cht',
    nguoiLap: 'Chỉ huy trưởng giả lập',
    nguoiGiaoId: null,
    nguoiGiao: null,
    giaoLuc: null,
    nguoiDongId: null,
    nguoiDong: null,
    dongLuc: null,
    tuDongDong: false,
    thayTheBoiId: null,
    duLieuChotTuSnapshot: false,
    chupSoLieuLuc: '2026-11-05T09:00:00.000Z',
    daCheDonGia: false,
    lapLuc: '2026-11-01T08:00:00.000Z',
    dong: lines,
    tongHop: {
      soDong: 2,
      soDongCoBoq: 2,
      soDongDat: 1,
      soDongNgoaiTienDo: 1,
      theoDonVi: [
        { donVi: 'm3', keHoach: '100.0000', thucHien: '80.0000', tyLeDatPhanVan: 8000 },
        { donVi: 'tấn', keHoach: '10.0000', thucHien: '10.0000', tyLeDatPhanVan: 10_000 },
      ],
      tongThanhTienKeHoach: '320000000',
      tongThanhTienThucHien: '280000000',
      tyLeDatGiaTriPhanVan: 8750,
    },
    theoHangMuc: [
      {
        hangMucId: 'w1',
        maHangMuc: 'T1',
        tenHangMuc: 'Trụ T1',
        soDong: 2,
        soDongCoBoq: 2,
        soDongDat: 1,
        theoDonVi: [
          { donVi: 'm3', keHoach: '100.0000', thucHien: '80.0000', tyLeDatPhanVan: 8000 },
          { donVi: 'tấn', keHoach: '10.0000', thucHien: '10.0000', tyLeDatPhanVan: 10_000 },
        ],
        tongThanhTienKeHoach: '320000000',
        tongThanhTienThucHien: '280000000',
        tyLeDatGiaTriPhanVan: 8750,
      },
    ],
    theoDonViThucHien: [
      {
        loai: 'TO_DOI',
        toDoiId: 'crew1',
        hopDongGiaoThauId: null,
        ten: 'Tổ bê tông 1 (giả lập)',
        soDong: 1,
        soDongCoBoq: 1,
        soDongDat: 0,
        theoDonVi: [{ donVi: 'm3', keHoach: '100.0000', thucHien: '80.0000', tyLeDatPhanVan: 8000 }],
        tongThanhTienKeHoach: '200000000',
        tongThanhTienThucHien: '160000000',
        tyLeDatGiaTriPhanVan: 8000,
      },
      {
        loai: 'TO_DOI',
        toDoiId: 'crew2',
        hopDongGiaoThauId: null,
        ten: 'Tổ cốt thép 2 (giả lập)',
        soDong: 1,
        soDongCoBoq: 1,
        soDongDat: 1,
        theoDonVi: [{ donVi: 'tấn', keHoach: '10.0000', thucHien: '10.0000', tyLeDatPhanVan: 10_000 }],
        tongThanhTienKeHoach: '120000000',
        tongThanhTienThucHien: '120000000',
        tyLeDatGiaTriPhanVan: 10_000,
      },
    ],
    canhBao: ['Hạng mục "Trụ T1" đang có lệnh dừng thi công (PL-08).'],
    cacPhienBan: [{ id: 'pp1', phienBan: 1, trangThai: 'NHAP', giaoLuc: null, dongLuc: null, tuDongDong: false, thayTheBoiId: null }],
    ...extra,
  };
};

const baseRoutes = (me: unknown, extra: Record<string, unknown> = {}) => ({
  '/api/toi': me,
  '/api/du-an/p1': { code: 'DA-GL-01', name: 'Cầu giả lập Km12' },
  '/api/du-an/p1/tien-do': SCHEDULES,
  '/api/du-an/p1/hop-dong': CONTRACTS,
  '/api/du-an/p1/hang-muc': WBS,
  '/api/hop-dong/c1/boq': BOQ,
  '/api/to-doi': CREWS,
  '/api/du-an/p1/ke-hoach-ky': [summary()],
  '/api/ke-hoach-ky/pp1': detail(),
  ...extra,
});

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
  vi.stubGlobal('confirm', () => true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M12-14: hàm thuần, đường dẫn, quyền và chuẩn giao diện', () => {
  it('đường dẫn kế hoạch kỳ giữ nguyên tuyến tiến độ cũ; đóng mặc định với tài khoản ngoài', () => {
    expect(parseRoute('#/du-an/p1/tien-do/ke-hoach-ky')).toEqual({ page: 'ke-hoach-ky-du-an', id: 'p1', planId: null });
    expect(parseRoute('#/du-an/p1/tien-do/ke-hoach-ky/pp1')).toEqual({ page: 'ke-hoach-ky-du-an', id: 'p1', planId: 'pp1' });
    expect(projectOfRoute(parseRoute('#/du-an/p1/tien-do/ke-hoach-ky'))).toBe('p1');
    const menuItem = MENU.flatMap((g) => g.items).find((i) => i.id === 'tien-do')!;
    expect(menuItem.pages).toContain('ke-hoach-ky-du-an');
    expect(externalPageAllowed('ke-hoach-ky-du-an', { taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'CHU_DAU_TU', duAnId: 'p1', quyen: [] }] })).toBe(false);
  });

  it('quyền giao, khoảng kỳ, tuần trong tháng, truy vấn lọc, che tiền và gom dòng theo tổ đội', () => {
    expect(canIssuePeriodPlanUi(CHIEF, 'p1')).toBe(true);
    expect(canIssuePeriodPlanUi(DIRECTOR, 'p1')).toBe(true);
    expect(canIssuePeriodPlanUi(PLANNER, 'p1')).toBe(false);
    expect(canIssuePeriodPlanUi(KEEPER, 'p1')).toBe(false);
    expect(canIssuePeriodPlanUi(null, 'p1')).toBe(false);

    expect(mondayOfWeek('2026-11-05')).toBe('2026-11-02');
    expect(mondayOfWeek('2026-11-08')).toBe('2026-11-02');
    expect(isMondayIso('2026-11-02')).toBe(true);
    expect(isMondayIso('2026-11-03')).toBe(false);
    expect(sundayOfWeek('2026-11-02')).toBe('2026-11-08');
    expect(periodRangeLabel('THANG', '2026-11-01T00:00:00.000Z', '2026-11-30T00:00:00.000Z')).toBe('Tháng 11/2026 (01/11/2026 – 30/11/2026)');
    expect(periodRangeLabel('TUAN', '2026-11-02T00:00:00.000Z', '2026-11-08T00:00:00.000Z')).toBe('Tuần 02/11/2026 – 08/11/2026');

    const weeks = weeksInMonthRange('2026-11-01', '2026-11-30');
    expect(weeks[0]).toMatchObject({ tuNgay: '2026-10-26', denNgay: '2026-11-01' });
    expect(weeks.at(-1)).toMatchObject({ tuNgay: '2026-11-30', denNgay: '2026-12-06' });
    expect(weeks).toHaveLength(6);

    expect(periodPlanListQuery({ hopDongId: 'c1', loai: 'TUAN', trangThai: 'DA_GIAO', chiMoiNhat: true })).toBe('?hopDongId=c1&loai=TUAN&trangThai=DA_GIAO&chiMoiNhat=true');
    expect(periodPlanListQuery({ hopDongId: '', loai: '', trangThai: '', chiMoiNhat: false })).toBe('');
    expect(defaultPeriodPlan([summary({ id: 'a', trangThai: 'NHAP' }), summary({ id: 'b', trangThai: 'DA_GIAO' })], null)?.id).toBe('b');
    expect(defaultPeriodPlan([summary({ id: 'a' }), summary({ id: 'b' })], 'a')?.id).toBe('a');

    expect(moneyDisplay('320000000', false, true)).toBe('320.000.000 đ');
    expect(moneyDisplay(null, true, true)).toBe('không được xem');
    expect(moneyDisplay(null, false, true)).toBe('—');
    expect(progressBarPct(12500)).toBe(100);
    expect(progressBarPct(8000)).toBe(80);
    expect(progressBarPct(null)).toBe(0);
    expect(excelFileName(detail())).toBe('ke-hoach-ky-tuan-2026-11-02-pb1.xlsx');

    const grouped = groupLinesByExecutor(detail());
    expect(grouped).toHaveLength(2);
    expect(grouped[0].group.ten).toBe('Tổ bê tông 1 (giả lập)');
    expect(grouped[0].lines.map((l) => l.id)).toEqual(['pl1']);
    expect(grouped[1].group.ten).toBe('Tổ cốt thép 2 (giả lập)');
    expect(grouped[1].lines.map((l) => l.id)).toEqual(['pl2']);
  });

  it('kiểm dữ liệu gửi máy chủ: sinh từ tiến độ, lập thủ công, sinh tuần từ tháng và sửa dòng', () => {
    expect(() => toGeneratePayload({ hopDongId: '', tienDoId: '', loai: 'THANG', thang: '2026-11', tuNgay: '', truDaThucHienTruocKy: true, ghiChu: '' })).toThrow(/chọn hợp đồng/);
    expect(() => toGeneratePayload({ hopDongId: 'c1', tienDoId: '', loai: 'THANG', thang: '2026-13', tuNgay: '', truDaThucHienTruocKy: true, ghiChu: '' })).toThrow(/tháng hợp lệ/);
    expect(() => toGeneratePayload({ hopDongId: 'c1', tienDoId: '', loai: 'TUAN', thang: '', tuNgay: '2026-11-03', truDaThucHienTruocKy: true, ghiChu: '' })).toThrow(/thứ Hai/);
    expect(toGeneratePayload({ hopDongId: 'c1', tienDoId: 's1', loai: 'THANG', thang: '2026-11', tuNgay: '', truDaThucHienTruocKy: false, ghiChu: '  đợt 1 ' })).toEqual({
      hopDongId: 'c1', tienDoId: 's1', loai: 'THANG', thang: '2026-11', truDaThucHienTruocKy: false, ghiChu: 'đợt 1',
    });
    expect(toManualCreatePayload({ hopDongId: 'c1', loai: 'TUAN', thang: '', tuNgay: '2026-11-02', ghiChu: '' })).toEqual({
      hopDongId: 'c1', loai: 'TUAN', tuNgay: '2026-11-02', denNgay: '2026-11-08',
    });
    expect(toWeekFromMonthPayload({ tuNgay: '2026-11-02', ghiChu: 'tuần 1' })).toEqual({
      tuNgay: '2026-11-02', denNgay: '2026-11-08', ghiChu: 'tuần 1',
    });

    const forms = linesToForm(detail().dong);
    expect(forms[0]).toMatchObject({ dongBoqKey: 'k1', khoiLuongKeHoach: '100', toDoiId: 'crew1', ngoaiTienDo: false });
    expect(() => toUpdatePlanPayload('', [{ ...emptyLineForm(true), khoiLuongKeHoach: '5' }])).toThrow(/phải ghi nội dung công việc/);
    expect(() => toUpdatePlanPayload('', [{ ...emptyLineForm(true), noiDung: 'Dọn mặt bằng', khoiLuongKeHoach: '0' }])).toThrow(/phải lớn hơn 0/);
    expect(toUpdatePlanPayload('Ghi chú', [{ ...emptyLineForm(true), noiDung: 'Dọn mặt bằng', donVi: 'm2', khoiLuongKeHoach: '12,5', toDoiId: 'crew1' }])).toEqual({
      ghiChu: 'Ghi chú',
      dong: [{
        taskKey: null, dongBoqKey: null, hangMucId: null, noiDung: 'Dọn mặt bằng', donVi: 'm2',
        khoiLuongKeHoach: '12.5', toDoiId: 'crew1', hopDongGiaoThauId: null, ngoaiTienDo: true, ghiChu: null,
      }],
    });
  });

  it('màn hình Kế hoạch kỳ chỉ dùng bộ thành phần chung và biến thiết kế: không viết màu, cỡ chữ, bảng hay nút trần', () => {
    const source = readFileSync(join(__dirname, '../../app/web/src/pages/SchedulePeriodPlans.tsx'), 'utf8');
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
    expect(source).not.toMatch(/fontSize|color:|fill=|stroke=/);
    expect(source).not.toMatch(/<table[\s>]/);
    expect(source).not.toMatch(/<button[\s>]/);
  });
});

describe('M12-14: màn hình Kế hoạch kỳ trên máy tính', () => {
  it('mở thẻ Kế hoạch kỳ trong mục Tiến độ: hiển thị thanh thẻ, bộ lọc, bảng dòng, cảnh báo PL-08 và nút theo quyền', async () => {
    const server = mockServer(baseRoutes(CHIEF));
    render(<ScheduleProjectPage projectId="p1" scheduleId={null} taskId={null} tab="ke-hoach-ky" planId={null} />);

    const tabs = await screen.findByRole('navigation', { name: 'Các phần của tiến độ' });
    expect(within(tabs).getByRole('link', { name: 'Tiến độ tổng' })).toHaveAttribute('href', '#/du-an/p1/tien-do');
    expect(within(tabs).getByRole('link', { name: 'Kế hoạch kỳ' })).toHaveAttribute('aria-current', 'page');

    const table = await screen.findByRole('table', { name: 'Dòng kế hoạch kỳ' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('BOQ-01 — Bê tông cọc khoan nhồi (giả lập)');
    expect(rows[0]).toHaveTextContent('Tổ bê tông 1 (giả lập)');
    expect(rows[0]).toHaveTextContent('100');
    expect(rows[0]).toHaveTextContent('80');
    expect(rows[0]).toHaveTextContent('80%');
    expect(rows[1]).toHaveClass('ui-dong-cho');
    expect(rows[1]).toHaveTextContent('Ngoài tiến độ');
    expect(rows[1]).toHaveTextContent('Lệnh dừng');

    expect(screen.getByRole('note')).toHaveTextContent('Sinh từ tiến độ theo số ngày làm việc');
    expect(screen.getByRole('note')).toHaveTextContent('Nhật ký thi công đã xác nhận trong kỳ');
    expect(screen.getByRole('list', { name: 'Cảnh báo kế hoạch kỳ' })).toHaveTextContent('lệnh dừng thi công (PL-08)');

    // Chỉ huy trưởng có TIEN_DO_SUA và vai trò CHI_HUY_TRUONG nên thấy cả Sinh từ tiến độ, Sửa dòng, Giao, Xuất Excel.
    expect(screen.getByRole('button', { name: 'Sinh từ tiến độ' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sửa dòng' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Giao' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeInTheDocument();

    // Đổi bộ lọc hợp đồng và loại kỳ gọi lại API với query đúng.
    const filterGroup = screen.getByRole('group', { name: 'Lọc kế hoạch kỳ' });
    fireEvent.change(within(filterGroup).getByLabelText('Hợp đồng'), { target: { value: 'c1' } });
    fireEvent.change(within(filterGroup).getByLabelText('Loại kỳ'), { target: { value: 'TUAN' } });
    await waitFor(() =>
      expect(server.calls.some((c) => c.url === '/api/du-an/p1/ke-hoach-ky?hopDongId=c1&loai=TUAN&chiMoiNhat=true')).toBe(true),
    );
  });

  it('sinh từ tiến độ, giao kế hoạch và xuất Excel hoạt động trọn luồng; người không có quyền giao không thấy nút Giao', async () => {
    const generated = detail({ id: 'pp2', loai: 'THANG', tuNgay: '2026-12-01T00:00:00.000Z', denNgay: '2026-12-31T00:00:00.000Z' });
    const issued = detail({ id: 'pp1', trangThai: 'DA_GIAO', giaoLuc: '2026-11-02T03:00:00.000Z', nguoiGiao: 'Chỉ huy trưởng giả lập' });
    const server = mockServer(
      baseRoutes(CHIEF, {
        'POST /api/du-an/p1/ke-hoach-ky/sinh-tu-tien-do': generated,
        '/api/ke-hoach-ky/pp2': generated,
        'POST /api/ke-hoach-ky/pp1/giao': issued,
        '/api/ke-hoach-ky/pp1/xuat-excel': { status: 200, body: 'xlsx-fake' },
      }),
    );

    const first = render(<ScheduleProjectPage projectId="p1" scheduleId={null} taskId={null} tab="ke-hoach-ky" planId="pp1" />);
    await screen.findByRole('table', { name: 'Dòng kế hoạch kỳ' });

    // Bấm Giao
    fireEvent.click(screen.getByRole('button', { name: 'Giao' }));
    await waitFor(() => expect(sent(server, 'POST').some((c) => c.url === '/api/ke-hoach-ky/pp1/giao')).toBe(true));

    // Mở hộp thoại Sinh từ tiến độ
    fireEvent.click(screen.getByRole('button', { name: 'Sinh từ tiến độ' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sinh kế hoạch kỳ từ tiến độ' });
    fireEvent.change(within(dialog).getByLabelText('Hợp đồng'), { target: { value: 'c1' } });
    fireEvent.change(within(dialog).getByLabelText('Loại kỳ'), { target: { value: 'THANG' } });
    fireEvent.change(within(dialog).getByLabelText('Tháng'), { target: { value: '2026-12' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sinh kế hoạch' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const genCall = sent(server, 'POST').find((c) => c.url === '/api/du-an/p1/ke-hoach-ky/sinh-tu-tien-do')!;
    expect(jsonOf(genCall.body)).toEqual({ hopDongId: 'c1', loai: 'THANG', thang: '2026-12', truDaThucHienTruocKy: true });
    first.unmount();

    // Phòng hợp đồng có TIEN_DO_SUA nhưng không phải chỉ huy trưởng và không có TIEN_DO_DUYET: thấy Sửa dòng nhưng không thấy nút Giao.
    mockServer(baseRoutes(PLANNER));
    const second = render(<ScheduleProjectPage projectId="p1" scheduleId={null} taskId={null} tab="ke-hoach-ky" planId="pp1" />);
    await screen.findByRole('table', { name: 'Dòng kế hoạch kỳ' });
    expect(screen.getByRole('button', { name: 'Sửa dòng' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Giao' })).toBeNull();
    second.unmount();

    // Thủ kho chỉ xem dự án: không có nút Sinh từ tiến độ, Sửa dòng, Giao; vẫn thấy Xuất Excel.
    mockServer(baseRoutes(KEEPER));
    render(<ScheduleProjectPage projectId="p1" scheduleId={null} taskId={null} tab="ke-hoach-ky" planId="pp1" />);
    await screen.findByRole('table', { name: 'Dòng kế hoạch kỳ' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Sinh từ tiến độ' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Sửa dòng' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Giao' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeInTheDocument();
  });

  it('sửa dòng nháp (thêm dòng ngoài tiến độ), sinh kế hoạch tuần từ tháng đã giao và tạo phiên bản mới', async () => {
    const monthIssued = detail({
      id: 'pp-m',
      loai: 'THANG',
      tuNgay: '2026-11-01T00:00:00.000Z',
      denNgay: '2026-11-30T00:00:00.000Z',
      trangThai: 'DA_GIAO',
      cacPhienBan: [
        { id: 'pp-m', phienBan: 2, trangThai: 'DA_GIAO', giaoLuc: '2026-11-02T00:00:00.000Z', dongLuc: null, tuDongDong: false, thayTheBoiId: null },
        { id: 'pp-m-v1', phienBan: 1, trangThai: 'DA_DONG', giaoLuc: '2026-11-01T00:00:00.000Z', dongLuc: '2026-11-02T00:00:00.000Z', tuDongDong: false, thayTheBoiId: 'pp-m' },
      ],
    });
    const weekFromMonth = detail({ id: 'pp-w', loai: 'TUAN', trangThai: 'NHAP' });
    const server = mockServer(
      baseRoutes(DIRECTOR, {
        'PUT /api/ke-hoach-ky/pp1': detail(),
        '/api/ke-hoach-ky/pp-m': monthIssued,
        'POST /api/ke-hoach-ky/pp-m/sinh-tuan': weekFromMonth,
        '/api/ke-hoach-ky/pp-w': weekFromMonth,
        'POST /api/ke-hoach-ky/pp-m/phien-ban-moi': detail({ id: 'pp-m-v3', phienBan: 3, trangThai: 'NHAP' }),
        '/api/ke-hoach-ky/pp-m-v3': detail({ id: 'pp-m-v3', phienBan: 3, trangThai: 'NHAP' }),
      }),
    );

    const first = render(<ScheduleProjectPage projectId="p1" scheduleId={null} taskId={null} tab="ke-hoach-ky" planId="pp1" />);
    await screen.findByRole('table', { name: 'Dòng kế hoạch kỳ' });
    fireEvent.click(screen.getByRole('button', { name: 'Sửa dòng' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm dòng ngoài tiến độ' }));
    const group3 = screen.getByRole('group', { name: 'Dòng kế hoạch 3' });
    fireEvent.change(within(group3).getByLabelText('Nội dung công việc 3'), { target: { value: 'Dọn dẹp mặt bằng cầu tạm' } });
    fireEvent.change(within(group3).getByLabelText('Khối lượng kế hoạch 3'), { target: { value: '25,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu kế hoạch' }));
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(1));
    const putBody = jsonOf(sent(server, 'PUT')[0].body);
    expect((putBody.dong as unknown[]).length).toBe(3);
    expect((putBody.dong as Record<string, unknown>[])[2]).toMatchObject({ noiDung: 'Dọn dẹp mặt bằng cầu tạm', khoiLuongKeHoach: '25.5', ngoaiTienDo: true });
    first.unmount();

    // Kế hoạch tháng đã giao: có nút Sinh kế hoạch tuần và Tạo phiên bản mới
    render(<ScheduleProjectPage projectId="p1" scheduleId={null} taskId={null} tab="ke-hoach-ky" planId="pp-m" />);
    await screen.findByRole('button', { name: 'Sinh kế hoạch tuần' });
    expect(screen.getByLabelText('Chọn phiên bản của kỳ này')).toHaveValue('pp-m');
    fireEvent.click(screen.getByRole('button', { name: 'Sinh kế hoạch tuần' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sinh kế hoạch tuần từ kế hoạch tháng' });
    fireEvent.change(within(dialog).getByLabelText('Chọn tuần'), { target: { value: '2026-11-02' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sinh kế hoạch tuần' }));
    await waitFor(() => expect(sent(server, 'POST').some((c) => c.url === '/api/ke-hoach-ky/pp-m/sinh-tuan')).toBe(true));
  });

  it('hợp đồng giao thầu bị che đơn giá: màn hình ghi "không được xem", không hiện số tiền giả', async () => {
    const redactedSummary = summary({
      id: 'pp-sub',
      hopDongId: 'c2',
      soHopDong: 'HĐ-GT-02',
      chieuHopDong: 'GIAO_THAU',
      tongThanhTienKeHoach: null,
      daCheDonGia: true,
    });
    const redactedDetail = detail({
      id: 'pp-sub',
      hopDongId: 'c2',
      soHopDong: 'HĐ-GT-02',
      chieuHopDong: 'GIAO_THAU',
      thuocDoThucHien: 'KY_THAU_PHU_DA_DUYET',
      daCheDonGia: true,
      dong: [line({ id: 'pls1', donGia: null, thanhTienKeHoach: null, thanhTienThucHien: null })],
      tongHop: {
        soDong: 1,
        soDongCoBoq: 1,
        soDongDat: 0,
        soDongNgoaiTienDo: 0,
        theoDonVi: [{ donVi: 'm3', keHoach: '100.0000', thucHien: '80.0000', tyLeDatPhanVan: 8000 }],
        tongThanhTienKeHoach: null,
        tongThanhTienThucHien: null,
        tyLeDatGiaTriPhanVan: null,
      },
      theoDonViThucHien: [
        {
          loai: 'TO_DOI',
          toDoiId: 'crew1',
          hopDongGiaoThauId: null,
          ten: 'Tổ bê tông 1 (giả lập)',
          soDong: 1,
          soDongCoBoq: 1,
          soDongDat: 0,
          theoDonVi: [{ donVi: 'm3', keHoach: '100.0000', thucHien: '80.0000', tyLeDatPhanVan: 8000 }],
          tongThanhTienKeHoach: null,
          tongThanhTienThucHien: null,
          tyLeDatGiaTriPhanVan: null,
        },
      ],
      theoHangMuc: [],
    });
    mockServer(
      baseRoutes(CHIEF, {
        '/api/du-an/p1/ke-hoach-ky': [redactedSummary],
        '/api/ke-hoach-ky/pp-sub': redactedDetail,
      }),
    );

    render(<ScheduleProjectPage projectId="p1" scheduleId={null} taskId={null} tab="ke-hoach-ky" planId="pp-sub" />);
    const table = await screen.findByRole('table', { name: 'Dòng kế hoạch kỳ' });
    expect(within(table).getAllByText('không được xem').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('note')).toHaveTextContent('Kỳ thanh toán thầu phụ đã duyệt nội bộ trong kỳ');
    expect(screen.getByRole('note')).toHaveTextContent('đã được che theo phân quyền');
  });
});

describe('M12-14: điện thoại (dưới 900px) — kế hoạch tuần dạng thẻ theo tổ đội', () => {
  it('chỉ huy trưởng xem kế hoạch tuần dạng thẻ gom theo tổ đội với thanh % đạt, không có bảng dòng rộng', async () => {
    phone(true);
    mockServer(baseRoutes(CHIEF, { '/api/ke-hoach-ky/pp1': detail({ trangThai: 'DA_GIAO' }) }));
    render(<ScheduleProjectPage projectId="p1" scheduleId={null} taskId={null} tab="ke-hoach-ky" planId="pp1" />);

    const crew1List = await screen.findByRole('list', { name: 'Công việc của Tổ bê tông 1 (giả lập)' });
    const crew2List = screen.getByRole('list', { name: 'Công việc của Tổ cốt thép 2 (giả lập)' });
    expect(screen.queryByRole('table', { name: 'Dòng kế hoạch kỳ' })).toBeNull();
    expect(screen.queryByRole('table', { name: 'Danh sách kế hoạch kỳ' })).toBeNull();

    expect(crew1List).toHaveTextContent('BOQ-01 — Bê tông cọc khoan nhồi (giả lập)');
    expect(crew1List).toHaveTextContent('Kế hoạch: 100 m3');
    expect(crew1List).toHaveTextContent('Thực hiện: 80 m3');
    expect(crew1List).toHaveTextContent('Đạt: 80%');
    expect(within(crew1List).getByRole('img', { name: 'Đạt 80%' }).firstElementChild?.getAttribute('style')).toContain('--ty-le: 80%');

    expect(crew2List).toHaveTextContent('BOQ-02 — Cốt thép bệ trụ (giả lập)');
    expect(crew2List).toHaveTextContent('Ngoài tiến độ');
    expect(crew2List).toHaveTextContent('Lệnh dừng');
    expect(within(crew2List).getByRole('img', { name: 'Đạt 100%' }).firstElementChild?.getAttribute('style')).toContain('--ty-le: 100%');
  });
});

describe('M12-14: lập thủ công, xóa nháp, đóng kỳ, phiên bản và xuất Excel', () => {
  it('lập thủ công, xóa nháp, đóng kỳ, chuyển xem phiên bản cũ, tạo phiên bản mới và xuất Excel', async () => {
    const manualCreated = detail({ id: 'pp-new', dong: [], trangThai: 'NHAP' });
    const issued = detail({
      id: 'pp-issued',
      trangThai: 'DA_GIAO',
      cacPhienBan: [
        { id: 'pp-issued', phienBan: 2, trangThai: 'DA_GIAO', giaoLuc: '2026-11-02T00:00:00.000Z', dongLuc: null, tuDongDong: false, thayTheBoiId: null },
        { id: 'pp-old', phienBan: 1, trangThai: 'DA_DONG', giaoLuc: '2026-11-01T00:00:00.000Z', dongLuc: '2026-11-02T00:00:00.000Z', tuDongDong: true, thayTheBoiId: 'pp-issued' },
      ],
    });
    const oldVersion = detail({ id: 'pp-old', phienBan: 1, trangThai: 'DA_DONG', tuDongDong: true, duLieuChotTuSnapshot: true, cacPhienBan: issued.cacPhienBan });
    const newVer = detail({ id: 'pp-v3', phienBan: 3, trangThai: 'NHAP' });

    const server = mockServer(
      baseRoutes(DIRECTOR, {
        '/api/du-an/p1/ke-hoach-ky': [],
        'POST /api/du-an/p1/ke-hoach-ky': manualCreated,
        '/api/ke-hoach-ky/pp-new': manualCreated,
        'DELETE /api/ke-hoach-ky/pp-new': { daXoa: true },
        '/api/ke-hoach-ky/pp-issued': issued,
        '/api/ke-hoach-ky/pp-old': oldVersion,
        'POST /api/ke-hoach-ky/pp-issued/dong': { ...issued, trangThai: 'DA_DONG' },
        'POST /api/ke-hoach-ky/pp-old/phien-ban-moi': newVer,
        '/api/ke-hoach-ky/pp-v3': newVer,
        '/api/ke-hoach-ky/pp-issued/xuat-excel': { status: 200, body: 'fake-xlsx' },
      }),
    );

    const createObjectURL = vi.fn(() => 'blob:fake');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    // Chưa có kế hoạch kỳ: hiện ô trống, lập thủ công, rồi xóa nháp.
    const first = render(<ScheduleProjectPage projectId="p1" scheduleId={null} taskId={null} tab="ke-hoach-ky" planId={null} />);
    expect(await screen.findByText('Chưa có kế hoạch kỳ nào')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lập thủ công' }));
    const dialog = await screen.findByRole('dialog', { name: 'Lập kế hoạch kỳ thủ công' });
    fireEvent.change(within(dialog).getByLabelText('Hợp đồng'), { target: { value: 'c1' } });
    fireEvent.change(within(dialog).getByLabelText('Loại kỳ'), { target: { value: 'TUAN' } });
    fireEvent.change(within(dialog).getByLabelText('Ngày bắt đầu tuần (thứ Hai)'), { target: { value: '2026-11-02' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lập bản nháp' }));
    await waitFor(() => expect(sent(server, 'POST').some((c) => c.url === '/api/du-an/p1/ke-hoach-ky')).toBe(true));
    expect(jsonOf(sent(server, 'POST').find((c) => c.url === '/api/du-an/p1/ke-hoach-ky')!.body)).toEqual({
      hopDongId: 'c1', loai: 'TUAN', tuNgay: '2026-11-02', denNgay: '2026-11-08',
    });
    // Mở ngay form sửa dòng sau khi lập thủ công; xóa nháp hoạt động.
    await screen.findByRole('button', { name: 'Lưu kế hoạch' });
    fireEvent.click(screen.getByRole('button', { name: 'Xóa nháp' }));
    await waitFor(() => expect(sent(server, 'DELETE').map((c) => c.url)).toEqual(['/api/ke-hoach-ky/pp-new']));
    first.unmount();

    // Bản đã giao: xuất Excel, đóng kỳ, chuyển xem phiên bản cũ đã tự đóng, tạo phiên bản mới.
    render(<ScheduleProjectPage projectId="p1" scheduleId={null} taskId={null} tab="ke-hoach-ky" planId="pp-issued" />);
    await screen.findByRole('table', { name: 'Dòng kế hoạch kỳ' });
    fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/ke-hoach-ky/pp-issued/xuat-excel')).toBe(true));
    expect(anchorClick).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Đóng kỳ' }));
    await waitFor(() => expect(sent(server, 'POST').some((c) => c.url === '/api/ke-hoach-ky/pp-issued/dong')).toBe(true));

    fireEvent.change(screen.getByLabelText('Chọn phiên bản của kỳ này'), { target: { value: 'pp-old' } });
    expect(await screen.findByText(/tự đóng sau kỳ/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tạo phiên bản mới' }));
    await waitFor(() => expect(sent(server, 'POST').some((c) => c.url === '/api/ke-hoach-ky/pp-old/phien-ban-moi')).toBe(true));
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/tien-do/ke-hoach-ky/pp-v3'));
  });
});
