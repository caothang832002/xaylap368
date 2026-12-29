// SX-10 (docs/73): kiểm thử giao diện Báo cáo tuần nhanh trên điện thoại và máy tính.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { MENU, projectOfRoute, visibleMenu } from '../../app/web/src/layout/menu';
import { WeeklyQuickReportPage } from '../../app/web/src/pages/WeeklyQuickReportPage';
import { parseRoute } from '../../app/web/src/router';
import {
  normalizeQuantityInput,
  nextOpenWeekMonday,
  shiftMondayIso,
  toSaveWeekPayload,
  validateDraftLines,
  varianceWorkdaysText,
  type WeeklyQuickWeekView,
} from '../../app/web/src/schedule/weekly-quick-model';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mockServer } from './helpers';

const WEEK_VIEW: WeeklyQuickWeekView = {
  id: 'r1',
  duAnId: 'p1',
  maDuAn: 'DA-GL-01',
  tenDuAn: 'Dự án cầu giả lập',
  tuan: { maKy: '2026-W50', tuNgay: '2026-12-07', denNgay: '2026-12-13' },
  trangThai: 'NHAP',
  ghiChu: 'Tuần thời tiết đẹp',
  lyDoTraLai: null,
  nguoiLapId: 'u1',
  nguoiLap: 'Kỹ thuật giả lập',
  nguoiGuiId: null,
  nguoiGui: null,
  guiLuc: null,
  nguoiXacNhanId: null,
  nguoiXacNhan: null,
  xacNhanLuc: null,
  capNhatLuc: '2026-12-10T08:00:00.000Z',
  coTienDoDangDung: true,
  tenBanTienDo: 'Tiến độ tổng thể',
  coKeHoachTuan: true,
  tongHop: {
    soHangMuc: 2,
    soHangMucDaDien: 1,
    soHangMucDatKeHoachTuan: 1,
    soHangMucCham: 1,
    soHangMucHoanThanh: 0,
    tyLeLuyKeThucTePhanVan: 4500,
    tyLeLuyKeKeHoachPhanVan: 5000,
    chenhLechPhanVan: -500,
    ngayKetThucKeHoach: '2026-12-26',
    duBaoNgayXong: '2027-01-05',
    chenhLechNgayDuBao: 8,
    mucCanhBaoDuAn: 'VANG',
    soHangMucChuaDuBaoDuoc: 0,
    tuyenBoUocTinh: 'Dự báo ngày xong chỉ là ước tính tham khảo dựa trên tốc độ thực hiện gần đây, không thay thế tiến độ đã duyệt.',
  },
  dong: [
    {
      itemKey: 'BOQ:k1',
      hangMucId: 'w1',
      maHangMuc: 'T1',
      tenHangMuc: 'T1 – Trụ T1',
      dongBoqKey: 'k1',
      maBoq: 'AF.100',
      noiDung: 'Bê tông bệ trụ T1',
      donVi: 'm3',
      nguon: 'TIEN_DO',
      keHoachTuan: '100.0000',
      nhatKyTuanNay: '85.5000',
      thucHienTuanNay: '80.0000',
      tyLeTuanPhanVan: 8000,
      thucHienTruocTuan: '100.0000',
      luyKeThucHien: '180.0000',
      keHoachLuyKeDenTuan: '200.0000',
      tongKeHoach: '400.0000',
      tongKeHoachNhapTay: null,
      conLai: '220.0000',
      tyLeLuyKeThucTePhanVan: 4500,
      tyLeLuyKeKeHoachPhanVan: 5000,
      chenhLechPhanVan: -500,
      ngayBatDauKeHoach: '2026-11-30',
      ngayKetThucKeHoach: '2026-12-26',
      trangThaiDuBao: 'UOC_TINH',
      duBaoNgayXong: '2027-01-05',
      soNgayLamViecCanThem: 20,
      tocDoTuanUocTinh: '90.0000',
      soTuanTinhTocDo: 2,
      chenhLechNgayDuBao: 8,
      mucCanhBao: 'VANG',
      ghiChuDuBao: 'Ước tính tham khảo theo tốc độ TB 90/tuần (2 tuần có thi công gần nhất), cần thêm khoảng 20 ngày làm việc.',
      ghiChu: null,
    },
    {
      itemKey: 'BOQ:k2',
      hangMucId: 'w2',
      maHangMuc: 'T2',
      tenHangMuc: 'T2 – Trụ T2',
      dongBoqKey: 'k2',
      maBoq: 'AF.200',
      noiDung: 'Cốt thép thân trụ T2',
      donVi: 'tấn',
      nguon: 'TIEN_DO',
      keHoachTuan: '20.0000',
      nhatKyTuanNay: '0.0000',
      thucHienTuanNay: '0.0000',
      tyLeTuanPhanVan: 0,
      thucHienTruocTuan: '10.0000',
      luyKeThucHien: '10.0000',
      keHoachLuyKeDenTuan: '30.0000',
      tongKeHoach: '100.0000',
      tongKeHoachNhapTay: null,
      conLai: '90.0000',
      tyLeLuyKeThucTePhanVan: 1000,
      tyLeLuyKeKeHoachPhanVan: 3000,
      chenhLechPhanVan: -2000,
      ngayBatDauKeHoach: '2026-11-30',
      ngayKetThucKeHoach: '2026-12-26',
      trangThaiDuBao: 'CHUA_DU_DU_LIEU',
      duBaoNgayXong: null,
      soNgayLamViecCanThem: null,
      tocDoTuanUocTinh: null,
      soTuanTinhTocDo: 0,
      chenhLechNgayDuBao: null,
      mucCanhBao: 'VANG',
      ghiChuDuBao: 'Chưa có khối lượng thực hiện trong 4 tuần gần nhất để ước tính tốc độ.',
      ghiChu: null,
    },
  ],
  hangMuc: [
    { id: 'w1', chaId: null, ma: 'T1', ten: 'Trụ T1' },
    { id: 'w2', chaId: null, ma: 'T2', ten: 'Trụ T2' },
  ],
  thaoTac: { luu: true, gui: true, xacNhan: false, traLai: false },
};

function stubMatchMedia(narrow: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: narrow && query.includes('900px'),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  stubMatchMedia(false);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('SX-10: mô hình, định tuyến và mục menu', () => {
  it('parseRoute và projectOfRoute nhận đúng đường dẫn báo cáo tuần nhanh; menu thuộc Thi công và ẩn với tài khoản ngoài', () => {
    expect(parseRoute('#/du-an/p1/bao-cao-tuan-nhanh')).toEqual({ page: 'bao-cao-tuan-nhanh', id: 'p1', week: null });
    expect(parseRoute('#/du-an/p1/bao-cao-tuan-nhanh/2026-W50')).toEqual({
      page: 'bao-cao-tuan-nhanh',
      id: 'p1',
      week: '2026-W50',
    });
    expect(projectOfRoute({ page: 'bao-cao-tuan-nhanh', id: 'p1', week: null })).toBe('p1');

    const group = MENU.find((g) => g.items.some((i) => i.id === 'bao-cao-tuan-nhanh'));
    expect(group?.title).toBe('Thi công');
    expect(
      visibleMenu({ taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'CHU_DAU_TU', duAnId: 'p1', quyen: ['DU_AN_XEM'] }] })
        .flatMap((g) => g.items.map((i) => i.id)),
    ).not.toContain('bao-cao-tuan-nhanh');
  });

  it('chuẩn hóa số Việt Nam không qua số thực, kiểm tra lỗi nhập và dịch tuần', () => {
    expect(normalizeQuantityInput('12,5')).toBe('12.5');
    expect(normalizeQuantityInput('1.250,75')).toBe('1250.75');
    expect(shiftMondayIso('2026-12-07', -1)).toBe('2026-11-30');
    expect(shiftMondayIso('2026-12-07', 1)).toBe('2026-12-14');
    expect(varianceWorkdaysText(0)).toBe('Đúng ngày kết thúc kế hoạch');
    expect(varianceWorkdaysText(5)).toBe('Chậm 5 ngày làm việc so với kế hoạch');
    expect(varianceWorkdaysText(-3)).toBe('Sớm 3 ngày làm việc so với kế hoạch');

    const errors = validateDraftLines([
      { itemKey: 'k1', hangMucId: 'w1', dongBoqKey: null, noiDung: 'Đổ bê tông', donVi: 'm3', thucHienTuanNay: '-5', tongKeHoachNhapTay: '', ghiChu: '' },
    ]);
    expect(errors.length).toBe(1);

    const payload = toSaveWeekPayload('2026-W50', 'Ghi chú tuần', [
      { itemKey: 'BOQ:k1', hangMucId: 'w1', dongBoqKey: 'k1', noiDung: 'Bê tông', donVi: 'm3', thucHienTuanNay: '85,5', tongKeHoachNhapTay: '', ghiChu: 'Ổn' },
    ]);
    expect(payload.dong[0].thucHienTuanNay).toBe('85.5');
  });
});

describe('SX-10: màn hình Báo cáo tuần nhanh', () => {
  it('trên máy tính: hiện ghi chú ước tính, bảng khối lượng, điền nhanh từ nhật ký, lưu nháp và gửi báo cáo tuần', async () => {
    const server = mockServer({
      'GET /api/du-an/p1/bao-cao-tuan-nhanh/tuan': WEEK_VIEW,
      'PUT /api/du-an/p1/bao-cao-tuan-nhanh/tuan': {
        ...WEEK_VIEW,
        dong: [{ ...WEEK_VIEW.dong[0], thucHienTuanNay: '85.5000' }, WEEK_VIEW.dong[1]],
      },
      'GET /api/du-an/p1/bao-cao-tuan-nhanh': [],
      'POST /api/bao-cao-tuan-nhanh/r1/gui': {
        ...WEEK_VIEW,
        trangThai: 'DA_GUI',
        thaoTac: { luu: false, gui: false, xacNhan: false, traLai: true },
      },
    });

    render(<WeeklyQuickReportPage projectId="p1" initialWeek="2026-W50" />);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Báo cáo tuần nhanh');
    expect(screen.getByRole('note')).toHaveTextContent(/ước tính tham khảo/i);
    expect(await screen.findByRole('table', { name: 'Bảng khối lượng báo cáo tuần nhanh' })).toHaveClass('ui-bang');

    // Điền nhanh từ nhật ký (85.5)
    fireEvent.click(screen.getByRole('button', { name: /Điền nhanh từ nhật ký/ }));
    const qtyInput = screen.getByLabelText('Khối lượng tuần — Bê tông bệ trụ T1') as HTMLInputElement;
    expect(qtyInput.value).toBe('85.5');

    // Lưu nháp → gọi PUT với 85.5
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'PUT')).toBe(true));
    const putRaw = server.calls.find((c) => c.method === 'PUT')?.body;
    const putBody = JSON.parse(String(putRaw)) as { dong: { thucHienTuanNay: string }[] };
    expect(putBody.dong[0].thucHienTuanNay).toBe('85.5');

    // Gửi báo cáo tuần
    fireEvent.click(screen.getByRole('button', { name: 'Gửi báo cáo tuần' }));
    await waitFor(() => expect(server.calls.some((c) => c.url.includes('/gui'))).toBe(true));
  });

  it('trên điện thoại (< 900px): hiện thẻ xếp dọc thay bảng, không có thẻ bảng tràn ngang, hiện rõ dự báo ước tính', async () => {
    stubMatchMedia(true);
    mockServer({
      '/api/du-an/p1/bao-cao-tuan-nhanh/tuan': WEEK_VIEW,
      '/api/du-an/p1/bao-cao-tuan-nhanh': [],
    });

    render(<WeeklyQuickReportPage projectId="p1" initialWeek="2026-W50" />);
    expect(await screen.findByText('Bê tông bệ trụ T1')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText(/Dự báo xong \(ước tính\): 05\/01\/2027 \(ước tính\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Lấy từ nhật ký/ })).toBeInTheDocument();
  });

  it('GY-0036: báo cáo đã gửi thì nói rõ vì sao ô khối lượng khóa; người gửi trả được về nháp ngay ở đầu trang, người không có quyền thì không có nút', async () => {
    stubMatchMedia(true);
    const sentView: WeeklyQuickWeekView = { ...WEEK_VIEW, trangThai: 'DA_GUI', nguoiGui: 'Kỹ thuật giả lập', thaoTac: { luu: false, gui: false, xacNhan: false, traLai: true } };
    mockServer({ '/api/du-an/p1/bao-cao-tuan-nhanh/tuan': sentView, '/api/du-an/p1/bao-cao-tuan-nhanh': [] });
    const { unmount } = render(<WeeklyQuickReportPage projectId="p1" initialWeek="2026-W50" />);
    expect(await screen.findByText('Báo cáo tuần này đã gửi (Kỹ thuật giả lập) nên các ô khối lượng đang khóa')).toBeInTheDocument();
    expect((await screen.findAllByLabelText(/Khối lượng tuần này/))[0]).toHaveAttribute('readonly');
    fireEvent.click(screen.getByRole('button', { name: 'Trả về nháp để sửa' }));
    expect(await screen.findByLabelText('Lý do trả lại')).toBeInTheDocument();
    unmount();

    mockServer({ '/api/du-an/p1/bao-cao-tuan-nhanh/tuan': { ...sentView, thaoTac: { ...sentView.thaoTac, traLai: false } }, '/api/du-an/p1/bao-cao-tuan-nhanh': [] });
    render(<WeeklyQuickReportPage projectId="p1" initialWeek="2026-W50" />);
    expect(await screen.findByText(/nhờ người gửi hoặc chỉ huy trưởng trả báo cáo về nháp/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Trả về nháp để sửa' })).toBeNull();
  });

  it('người duyệt xác nhận hoặc trả lại có lý do qua hộp thoại; chuyển thẻ Lịch sử xem các tuần cũ', async () => {
    const submittedView: WeeklyQuickWeekView = {
      ...WEEK_VIEW,
      trangThai: 'DA_GUI',
      thaoTac: { luu: false, gui: false, xacNhan: true, traLai: true },
    };
    const server = mockServer({
      'GET /api/du-an/p1/bao-cao-tuan-nhanh/tuan': submittedView,
      'GET /api/du-an/p1/bao-cao-tuan-nhanh': [
        {
          id: 'r1',
          maTuan: '2026-W50',
          tuNgay: '2026-12-07',
          denNgay: '2026-12-13',
          trangThai: 'DA_GUI',
          soHangMuc: 2,
          soHangMucDaDien: 1,
          tyLeLuyKeThucTePhanVan: 4500,
          tyLeLuyKeKeHoachPhanVan: 5000,
          duBaoNgayXong: '2027-01-05',
          mucCanhBaoDuAn: 'VANG',
          nguoiLap: 'Kỹ thuật giả lập',
          nguoiGui: 'Kỹ thuật giả lập',
          nguoiXacNhan: null,
          capNhatLuc: '2026-12-10T08:00:00.000Z',
        },
      ],
      'POST /api/bao-cao-tuan-nhanh/r1/tra-lai': WEEK_VIEW,
    });

    render(<WeeklyQuickReportPage projectId="p1" initialWeek="2026-W50" />);
    expect(await screen.findByRole('button', { name: 'Xác nhận báo cáo tuần' })).toBeInTheDocument();

    // Mở hộp thoại Trả lại về nháp, kiểm tra lý do bắt buộc rồi gửi
    fireEvent.click(screen.getByRole('button', { name: 'Trả lại về nháp' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận trả lại' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Phải ghi rõ lý do');
    fireEvent.change(within(dialog).getByLabelText('Lý do trả lại'), { target: { value: 'Bổ sung khối lượng trụ T2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận trả lại' }));
    await waitFor(() => expect(server.calls.some((c) => c.url.includes('/tra-lai'))).toBe(true));

    // Mở thẻ Lịch sử các tuần
    fireEvent.click(screen.getByRole('tab', { name: /Lịch sử các tuần/ }));
    const historyPanel = screen.getByRole('tabpanel');
    expect(await within(historyPanel).findByRole('button', { name: /2026-W50/ })).toBeInTheDocument();
    expect(within(historyPanel).getByText(/05\/01\/2027 \(ước tính\)/)).toBeInTheDocument();
  });
});

// GY-0036b (phiếu GY-0036 mở lại lần 2): trên điện thoại cỡ 375px trang rất dài, người dùng không thấy
// chỗ chọn tuần, trả về nháp, Lưu nháp. Nay: chọn tuần sát tiêu đề, lưu ý thu gọn, thanh nút dính đáy màn hình.
describe('GY-0036b: Báo cáo tuần nhanh trên điện thoại 375px', () => {
  function stub375() {
    stubMatchMedia(true);
    vi.stubGlobal('innerWidth', 375);
  }

  it('hộp chọn tuần đứng ngay dưới tiêu đề (trước thẻ mục), lưu ý về dự báo thu gọn nhưng vẫn ghi là ước tính', async () => {
    stub375();
    mockServer({ '/api/du-an/p1/bao-cao-tuan-nhanh/tuan': WEEK_VIEW, '/api/du-an/p1/bao-cao-tuan-nhanh': [] });
    const { container } = render(<WeeklyQuickReportPage projectId="p1" initialWeek="2026-W50" />);
    const prev = await screen.findByRole('button', { name: 'Tuần trước' });
    expect(screen.getByRole('button', { name: 'Tuần sau' })).toBeInTheDocument();
    const tabs = screen.getByRole('tablist');
    // Nút chọn tuần nằm trước dãy thẻ mục và trước bảng khối lượng
    expect(prev.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector('.ui-bctn-tuan-gon')).not.toBeNull();
    const luuY = container.querySelector('details.ui-bctn-luu-y') as HTMLDetailsElement;
    expect(luuY).not.toBeNull();
    expect(luuY.open).toBe(false);
    expect(within(luuY).getByText(/^Lưu ý về dự báo ngày xong \(ước tính tham khảo\)$/)).toBeInTheDocument();
  });

  it('bản nháp: thanh nút dính đáy có Lưu nháp và Gửi báo cáo tuần, mỗi nút chỉ một lần trên trang', async () => {
    stub375();
    mockServer({ '/api/du-an/p1/bao-cao-tuan-nhanh/tuan': WEEK_VIEW, '/api/du-an/p1/bao-cao-tuan-nhanh': [] });
    render(<WeeklyQuickReportPage projectId="p1" initialWeek="2026-W50" />);
    const bar = await screen.findByRole('region', { name: 'Thao tác báo cáo tuần' });
    expect(bar).toHaveClass('ui-bctn-thanh-nut');
    expect(within(bar).getByRole('button', { name: 'Lưu nháp' })).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: /Gửi báo cáo tuần/ })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Lưu nháp' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /Gửi báo cáo tuần/ })).toHaveLength(1);
  });

  it('tuần đã gửi: nút Trả về nháp để sửa nằm ở thanh dính đáy, không có Lưu nháp; không đổi quyền (không có quyền thì không có nút)', async () => {
    stub375();
    const sentView: WeeklyQuickWeekView = { ...WEEK_VIEW, trangThai: 'DA_GUI', nguoiGui: 'Kỹ thuật giả lập', thaoTac: { luu: false, gui: false, xacNhan: false, traLai: true } };
    mockServer({ '/api/du-an/p1/bao-cao-tuan-nhanh/tuan': sentView, '/api/du-an/p1/bao-cao-tuan-nhanh': [] });
    const { unmount } = render(<WeeklyQuickReportPage projectId="p1" initialWeek="2026-W50" />);
    const bar = await screen.findByRole('region', { name: 'Thao tác báo cáo tuần' });
    expect(within(bar).getByRole('button', { name: 'Trả về nháp để sửa' })).toBeInTheDocument();
    expect(within(bar).queryByRole('button', { name: 'Lưu nháp' })).toBeNull();
    expect(screen.getByText(/thanh nút cuối màn hình/)).toBeInTheDocument();
    unmount();

    mockServer({ '/api/du-an/p1/bao-cao-tuan-nhanh/tuan': { ...sentView, thaoTac: { ...sentView.thaoTac, traLai: false } }, '/api/du-an/p1/bao-cao-tuan-nhanh': [] });
    render(<WeeklyQuickReportPage projectId="p1" initialWeek="2026-W50" />);
    const bar2 = await screen.findByRole('region', { name: 'Thao tác báo cáo tuần' });
    expect(within(bar2).queryAllByRole('button')).toHaveLength(0);
  });

  it('GY-0036c: tuần đã xác nhận, người xem không trả lại được: nói đúng ai mở được, có nút sang tuần sau nhập được, ô khóa nhìn khác ô gõ được', async () => {
    stub375();
    const confirmed: WeeklyQuickWeekView = { ...WEEK_VIEW, trangThai: 'DA_XAC_NHAN', nguoiXacNhan: 'Chỉ huy trưởng giả lập', thaoTac: { luu: false, gui: false, xacNhan: false, traLai: false } };
    const server = mockServer({ '/api/du-an/p1/bao-cao-tuan-nhanh/tuan': confirmed, '/api/du-an/p1/bao-cao-tuan-nhanh': [] });
    render(<WeeklyQuickReportPage projectId="p1" initialWeek="2026-W50" />);
    expect(await screen.findByText(/chỉ chỉ huy trưởng hoặc giám đốc dự án trả về nháp được/)).toBeInTheDocument();
    // Người gửi không còn trả lại được bản đã xác nhận: không được chỉ sai sang người gửi.
    expect(screen.queryByText(/nhờ người gửi/)).toBeNull();
    const bar = screen.getByRole('region', { name: 'Thao tác báo cáo tuần' });
    expect(within(bar).getByText('Tuần này đang khóa, chỉ xem.')).toBeInTheDocument();
    expect(within(bar).queryAllByRole('button')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /Mở tuần còn nhập được/ }));
    const nextMonday = shiftMondayIso(confirmed.tuan.tuNgay, 1);
    await waitFor(() => expect(server.calls.some((c) => decodeURIComponent(c.url).includes(nextMonday))).toBe(true));
    const css = readFileSync(join(__dirname, '..', '..', 'app', 'web', 'src', 'schedule', 'weekly-quick.css'), 'utf8');
    expect(css).toMatch(/\.ui-bctn-ds-the input:read-only,[\s\S]*?border-style: dashed/);
  });

  it('GY-0036 mở lại lần 4: các tuần sau cũng đã gửi, đã xác nhận thì nút mở thẳng tuần gần nhất còn nhập được', async () => {
    // Hàm thuần: bỏ qua tuần đã gửi, đã xác nhận; tuần nháp hoặc chưa lập là nhập được.
    const hist = [
      { tuNgay: '2026-12-14', trangThai: 'DA_XAC_NHAN' as const },
      { tuNgay: '2026-12-21T00:00:00.000Z', trangThai: 'DA_GUI' as const },
      { tuNgay: '2026-12-28', trangThai: 'NHAP' as const },
    ];
    expect(nextOpenWeekMonday('2026-12-07', hist)).toBe('2026-12-28');
    expect(nextOpenWeekMonday('2026-12-07', [])).toBe('2026-12-14');
    expect(nextOpenWeekMonday('2026-12-21', hist)).toBe('2026-12-28');
    stub375();
    const confirmed: WeeklyQuickWeekView = { ...WEEK_VIEW, trangThai: 'DA_XAC_NHAN', nguoiXacNhan: 'Chỉ huy trưởng giả lập', thaoTac: { luu: false, gui: false, xacNhan: false, traLai: false } };
    const history = [
      { id: 'h2', maTuan: '2026-W52', tuNgay: '2026-12-21', denNgay: '2026-12-27', trangThai: 'DA_GUI' },
      { id: 'h1', maTuan: '2026-W51', tuNgay: '2026-12-14', denNgay: '2026-12-20', trangThai: 'DA_XAC_NHAN' },
      { id: 'h0', maTuan: '2026-W50', tuNgay: '2026-12-07', denNgay: '2026-12-13', trangThai: 'DA_XAC_NHAN' },
    ];
    const server = mockServer({ '/api/du-an/p1/bao-cao-tuan-nhanh/tuan': confirmed, '/api/du-an/p1/bao-cao-tuan-nhanh': history });
    render(<WeeklyQuickReportPage projectId="p1" initialWeek="2026-W50" />);
    const button = await screen.findByRole('button', { name: /Mở tuần còn nhập được \(từ 28\/12\/2026\)/ });
    fireEvent.click(button);
    await waitFor(() => expect(server.calls.some((c) => decodeURIComponent(c.url).includes('tuan=2026-12-28'))).toBe(true));
  });

  it('GY-0036c: tuần còn nhập được thì không có nút mở tuần sau, không có dòng báo khóa; gõ được khối lượng', async () => {
    stub375();
    mockServer({ '/api/du-an/p1/bao-cao-tuan-nhanh/tuan': WEEK_VIEW, '/api/du-an/p1/bao-cao-tuan-nhanh': [] });
    render(<WeeklyQuickReportPage projectId="p1" initialWeek="2026-W50" />);
    const input = (await screen.findAllByLabelText(/Khối lượng tuần này/))[0] as HTMLInputElement;
    fireEvent.change(input, { target: { value: '12,5' } });
    expect(input.value).toBe('12,5');
    expect(screen.queryByRole('button', { name: /Mở tuần còn nhập được/ })).toBeNull();
    expect(screen.queryByText('Tuần này đang khóa, chỉ xem.')).toBeNull();
  });

  it('kiểu dáng: thanh nút dính ngay trên thanh dưới (không che), chừa chỗ bên phải cho nút Thêm nhanh', () => {
    const css = readFileSync(join(__dirname, '..', '..', 'app', 'web', 'src', 'schedule', 'weekly-quick.css'), 'utf8');
    const block = css.slice(css.indexOf('.ui-bctn-thanh-nut {'), css.indexOf('}', css.indexOf('.ui-bctn-thanh-nut {')));
    expect(block).toContain('position: sticky');
    expect(block).toContain('bottom: calc(var(--thanh-duoi-cao) + env(safe-area-inset-bottom, 0px))');
    expect(block).toMatch(/padding: 8px calc\(56px \+ 2 \* var\(--kc-4\)\)/);
  });

  it('máy tính không đổi: không có thanh dính đáy, lưu ý vẫn hiện đầy đủ', async () => {
    mockServer({ '/api/du-an/p1/bao-cao-tuan-nhanh/tuan': WEEK_VIEW, '/api/du-an/p1/bao-cao-tuan-nhanh': [] });
    render(<WeeklyQuickReportPage projectId="p1" initialWeek="2026-W50" />);
    expect(await screen.findByRole('button', { name: /Tuần trước/ })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Thao tác báo cáo tuần' })).toBeNull();
    expect(screen.getByText('Lưu ý về dự báo ngày xong')).toBeInTheDocument();
  });
});
