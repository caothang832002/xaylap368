// M20-5 (docs/53 mục 6.2; kiểm thử M20 số 15 phần báo cáo): màn hình báo cáo định kỳ —
// Báo cáo của tôi, lập (lưu nháp trong máy khi mất mạng và tự gửi khi có mạng), báo cáo tôi nhận, mẫu báo cáo có sắp thứ tự và xem trước.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import type { KeyValueStore } from '../../app/web/src/diary/queue';
import { MENU, visibleMenu } from '../../app/web/src/layout/menu';
import { PeriodicReportDetailPage } from '../../app/web/src/pages/PeriodicReportDetailPage';
import { PeriodicReportListPage } from '../../app/web/src/pages/PeriodicReportListPage';
import { PeriodicReportTemplatePage } from '../../app/web/src/pages/PeriodicReportTemplatePage';
import { sourcePath } from '../../app/web/src/reminders/model';
import { parseRoute } from '../../app/web/src/router';
import {
  formatAutoKpiValue,
  formatDueSchedule,
  missingRequiredSections,
  moveItem,
  visibleReportTabs,
  type ReportDetail,
  type ReportTemplate,
} from '../../app/web/src/work/periodic-report-model';
import { PeriodicReportQueue } from '../../app/web/src/work/periodic-report-queue';
import { mockServer } from './helpers';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const MANAGER_ID = '22222222-2222-4222-8222-222222222222';
const REPORT_ID = '33333333-3333-4333-8333-333333333333';
const TEMPLATE_ID = '44444444-4444-4444-8444-444444444444';
const PROJECT_ID = '55555555-5555-4555-8555-555555555555';
const SEC_AUTO = '66666666-6666-4666-8666-666666666661';
const SEC_KPI = '66666666-6666-4666-8666-666666666662';
const SEC_PROJ = '66666666-6666-4666-8666-666666666663';
const SEC_TEXT = '66666666-6666-4666-8666-666666666664';
const SEC_PLAN = '66666666-6666-4666-8666-666666666665';

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

function parseJsonBody(init: RequestInit | undefined): unknown {
  return init?.body ? JSON.parse(String(init.body)) : {};
}

function user(quyen: string[], extra: Record<string, unknown> = {}) {
  return { id: USER_ID, hoTen: 'Kỹ sư giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: null, quyen }], ...extra };
}

function sampleReport(over: Partial<ReportDetail> = {}): ReportDetail {
  return {
    id: REPORT_ID,
    mauId: TEMPLATE_ID,
    maMau: 'BC_TUAN_DA',
    tenMau: 'Báo cáo tuần dự án',
    chuKy: 'TUAN',
    maKy: '2026-W48',
    tuNgay: '2026-11-23',
    denNgay: '2026-11-29',
    doiTuong: 'DU_AN',
    doiTuongId: PROJECT_ID,
    tenDoiTuong: 'DA-GL-01 — Cầu giả lập',
    duAnId: PROJECT_ID,
    donViId: null,
    nguoiLap: { id: USER_ID, hoTen: 'Kỹ sư giả lập' },
    hanNop: '2026-11-27T10:00:00.000Z',
    trangThai: 'NHAP',
    nopLuc: null,
    nopLanDauLuc: null,
    nopTre: false,
    tinhSoLieuLuc: '2026-11-27T02:30:00.000Z',
    daChupSoLieu: false,
    nguoiXem: null,
    xemLuc: null,
    lyDoTraLai: null,
    nguoiTraLai: null,
    traLaiLuc: null,
    soLanTraLai: 0,
    phan: [
      {
        id: SEC_AUTO,
        thuTu: 0,
        loai: 'VIEC_TRONG_KY',
        tieuDe: 'Công việc trong kỳ',
        goiY: null,
        batBuoc: false,
        duLieuTuDong: {
          loai: 'VIEC_TRONG_KY',
          tongHop: { hoanThanh: 2, dangLam: 1, quaHan: 0, riengTu: 1, tuKeHoachKyTruoc: 1 },
          hoanThanh: [
            {
              id: 't1',
              so: 'CV-00010',
              tieuDe: 'Nghiệm thu cọc khoan nhồi',
              trangThai: 'HOAN_THANH',
              nguoiThucHienId: USER_ID,
              nguoiThucHien: 'Kỹ sư giả lập',
              hanHieuLuc: '2026-11-26T10:00:00.000Z',
              lucHoanThanh: '2026-11-26T08:00:00.000Z',
              nguon: 'BAO_CAO',
              phanTram: 100,
              duongDan: 'cong-viec/t1',
            },
          ],
          dangLam: [],
          quaHan: [],
          tuKeHoachKyTruoc: [],
        },
      },
      {
        id: SEC_KPI,
        thuTu: 1,
        loai: 'CHI_TIEU',
        tieuDe: 'Chỉ tiêu kỳ',
        goiY: null,
        batBuoc: false,
        duLieuTuDong: {
          loai: 'CHI_TIEU',
          chiTieu: [
            { ma: 'VIEC_DUNG_HAN', ten: 'Tỷ lệ việc hoàn thành đúng hạn', donVi: 'PHAN_VAN', giaTri: '8500', daChe: false, quyenXemTien: null, ghiChu: null, soBanGhi: 2 },
            { ma: 'GIA_TRI_NGHIEM_THU_KY', ten: 'Giá trị nghiệm thu kỳ', donVi: 'DONG', giaTri: null, daChe: true, quyenXemTien: 'DONG_TIEN_XEM', ghiChu: null, soBanGhi: 1 },
          ],
        },
      },
      {
        id: SEC_PROJ,
        thuTu: 2,
        loai: 'SO_LIEU_DU_AN',
        tieuDe: 'Số liệu dự án',
        goiY: null,
        batBuoc: false,
        duLieuTuDong: {
          loai: 'SO_LIEU_DU_AN',
          ghiChu: null,
          muc: [
            { ma: 'THU_TIEN', ten: 'Tiền thực thu trong kỳ (phần 368)', daChe: true, quyenXemTien: 'DONG_TIEN_XEM', soLuong: 2, giaTri: null },
            { ma: 'TIEN_DO', ten: 'Tiến độ thi công tại cuối kỳ', daChe: false, quyenXemTien: null, coTienDo: true, tyLeThucTePhanVan: 4250, tyLeKeHoachPhanVan: 4500, chenhLechPhanVan: -250, soViecCham: 1 },
          ],
        },
      },
      {
        id: SEC_TEXT,
        thuTu: 3,
        loai: 'VIET_TAY',
        tieuDe: 'Kết quả và vướng mắc',
        goiY: 'Ghi vắn tắt khó khăn chính tại công trường.',
        batBuoc: true,
        duLieuTuDong: null,
        noiDungVietTay: '',
      },
      {
        id: SEC_PLAN,
        thuTu: 4,
        loai: 'KE_HOACH_KY_SAU',
        tieuDe: 'Kế hoạch tuần tới',
        goiY: 'Nhập việc cần làm tuần sau.',
        batBuoc: false,
        duLieuTuDong: null,
        keHoachKySau: [],
      },
    ],
    nguoiNhan: [{ nguoiDungId: MANAGER_ID, hoTen: 'Giám đốc dự án giả lập', xemLuc: null }],
    nhanXet: [],
    tep: [],
    thamKhaoDonVi: [],
    coTheSua: true,
    coTheNop: true,
    coTheXem: false,
    coTheTraLai: false,
    ...over,
  };
}

function sampleTemplate(over: Partial<ReportTemplate> = {}): ReportTemplate {
  return {
    id: TEMPLATE_ID,
    ma: 'BC_TUAN_DA',
    ten: 'Báo cáo tuần dự án',
    doiTuong: 'DU_AN',
    chuKy: 'TUAN',
    hanNgayTrongKy: 5,
    hanGio: '17:00',
    ngayChoXem: 3,
    apCho: { duAnIds: [PROJECT_ID], vaiTroLap: 'CHI_HUY_TRUONG' },
    nguoiNhan: { quyTac: ['GIAM_DOC_DU_AN'] },
    dangBat: true,
    soKyDaTao: 2,
    phan: [
      { id: SEC_AUTO, thuTu: 0, loai: 'VIEC_TRONG_KY', tieuDe: 'Công việc trong kỳ', goiY: null, batBuoc: false, cauHinh: null },
      { id: SEC_TEXT, thuTu: 1, loai: 'VIET_TAY', tieuDe: 'Kết quả và vướng mắc', goiY: 'Ghi ngắn gọn', batBuoc: true, cauHinh: null },
      { id: SEC_PLAN, thuTu: 2, loai: 'KE_HOACH_KY_SAU', tieuDe: 'Kế hoạch tuần tới', goiY: null, batBuoc: false, cauHinh: null },
    ],
    ...over,
  };
}

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  window.location.hash = '';
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M20-5: hàm thuần, đường dẫn, menu và nhắc hạn', () => {
  it('định tuyến báo cáo định kỳ, mục menu trong nhóm Công việc, nhắc hạn bc: mở đúng kỳ', () => {
    expect(parseRoute('#/bao-cao-dinh-ky')).toEqual({ page: 'bao-cao-dinh-ky', tab: 'cua-toi' });
    expect(parseRoute('#/bao-cao-dinh-ky/toi-nhan')).toEqual({ page: 'bao-cao-dinh-ky', tab: 'toi-nhan' });
    expect(parseRoute('#/bao-cao-dinh-ky/tat-ca')).toEqual({ page: 'bao-cao-dinh-ky', tab: 'tat-ca' });
    expect(parseRoute('#/bao-cao-dinh-ky/mau')).toEqual({ page: 'bao-cao-dinh-ky', tab: 'mau' });
    expect(parseRoute('#/bao-cao-dinh-ky/mau/lap')).toEqual({ page: 'mau-bao-cao-dinh-ky', id: null });
    expect(parseRoute(`#/bao-cao-dinh-ky/mau/${TEMPLATE_ID}`)).toEqual({ page: 'mau-bao-cao-dinh-ky', id: TEMPLATE_ID });
    expect(parseRoute(`#/bao-cao-dinh-ky/${REPORT_ID}`)).toEqual({ page: 'chi-tiet-bao-cao-dinh-ky', id: REPORT_ID });
    expect(sourcePath('CONG_VIEC', REPORT_ID, PROJECT_ID, `bc:${REPORT_ID}:den-han`)).toBe(`bao-cao-dinh-ky/${REPORT_ID}`);

    const workGroup = MENU.find((g) => g.title === 'Công việc');
    const item = workGroup?.items.find((i) => i.id === 'bao-cao-dinh-ky');
    expect(item?.label).toBe('Báo cáo định kỳ');
    expect(item?.anyPermission).toEqual(['GIAO_VIEC']);
    expect(item?.externalRoles).toBeUndefined();
    expect(visibleMenu({ taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'CHU_DAU_TU', duAnId: 'p1', quyen: ['GIAO_VIEC'] }] }).flatMap((g) => g.items.map((i) => i.id))).not.toContain('bao-cao-dinh-ky');

    expect(visibleReportTabs(user(['GIAO_VIEC']))).toEqual(['cua-toi', 'toi-nhan']);
    expect(visibleReportTabs(user(['GIAO_VIEC', 'BAO_CAO_MAU_SUA']))).toEqual(['cua-toi', 'toi-nhan', 'mau']);
    expect(visibleReportTabs(user(['GIAO_VIEC', 'BAO_CAO_XEM_TAT_CA']))).toEqual(['cua-toi', 'toi-nhan', 'tat-ca', 'mau']);
  });

  it('che tiền, định dạng hạn nộp, đổi thứ tự phần, kiểm phần bắt buộc', () => {
    expect(formatAutoKpiValue({ giaTri: null, donVi: 'DONG', daChe: true })).toBe('Không có quyền xem');
    expect(formatAutoKpiValue({ giaTri: '1250000000', donVi: 'DONG', daChe: false })).toBe('1.250.000.000 đ');
    expect(formatAutoKpiValue({ giaTri: '8500', donVi: 'PHAN_VAN', daChe: false })).toBe('85%');
    expect(formatDueSchedule('TUAN', 5, '17:00')).toBe('Thứ sáu · 17:00');
    expect(formatDueSchedule('THANG', 28, '16:30')).toBe('Ngày 28 hằng tháng · 16:30');
    expect(moveItem(['A', 'B', 'C'], 1, -1)).toEqual(['B', 'A', 'C']);
    expect(moveItem(['A', 'B', 'C'], 0, 1)).toEqual(['B', 'A', 'C']);
    expect(moveItem(['A', 'B', 'C'], 0, -1)).toEqual(['A', 'B', 'C']);
    expect(
      missingRequiredSections(
        [
          { id: 's1', loai: 'VIET_TAY', tieuDe: 'Kết quả', batBuoc: true },
          { id: 's2', loai: 'KE_HOACH_KY_SAU', tieuDe: 'Kế hoạch', batBuoc: true },
        ],
        { s1: '   ' },
        [],
      ),
    ).toEqual(['Kết quả', 'Kế hoạch']);
  });
});

describe('M20-5 (kiểm thử M20 số 15 phần báo cáo): lưu nháp khi mất mạng và tự gửi khi có mạng', () => {
  it('mất mạng bấm Lưu nháp thì giữ trong hàng đợi máy; khi có mạng trở lại tự gửi lên máy chủ', async () => {
    const queue = new PeriodicReportQueue(memoryStore());
    let online = false;
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
    const putBodies: unknown[] = [];
    let currentReport = sampleReport();

    mockServer({
      '/api/toi': user(['GIAO_VIEC']),
      [`GET /api/bao-cao-dinh-ky/${REPORT_ID}`]: () => ({ body: currentReport }),
      [`PUT /api/bao-cao-dinh-ky/${REPORT_ID}`]: (init: RequestInit | undefined) => {
        const parsed = parseJsonBody(init) as { noiDungVietTay: Record<string, string> };
        putBodies.push(parsed);
        currentReport = sampleReport({
          phan: sampleReport().phan.map((s) =>
            s.id === SEC_TEXT ? { ...s, noiDungVietTay: parsed.noiDungVietTay[SEC_TEXT] } : s,
          ),
        });
        return { body: currentReport };
      },
      '/api/cong-viec/nguoi': [{ id: USER_ID, hoTen: 'Kỹ sư giả lập', donViId: null, tenDonVi: 'Ban CH', capDuoi: false, cungDuAn: true }],
      '/api/du-an': [{ id: PROJECT_ID, code: 'DA-GL-01', name: 'Cầu giả lập' }],
    });

    render(<PeriodicReportDetailPage id={REPORT_ID} queue={queue} />);
    const textarea = await screen.findByLabelText('Kết quả và vướng mắc');
    fireEvent.change(textarea, { target: { value: 'Đổ xong bê tông trụ T1, không có sự cố.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));

    // Mất mạng: không gọi PUT, lưu trong hàng đợi máy và báo rõ cho người lập.
    expect(await screen.findByText(/Đang mất mạng — đã lưu nháp trong máy/)).toBeInTheDocument();
    expect(putBodies).toHaveLength(0);
    const saved = queue.get(USER_ID, REPORT_ID);
    expect(saved).not.toBeNull();
    expect(saved?.noiDungVietTay[SEC_TEXT]).toBe('Đổ xong bê tông trụ T1, không có sự cố.');
    expect(saved?.nopKhiCoMang).toBe(false);

    // Có mạng trở lại: sự kiện online tự kích hoạt đồng bộ gửi PUT lên máy chủ và xóa nháp khỏi hàng đợi.
    online = true;
    window.dispatchEvent(new Event('online'));

    await waitFor(() => expect(putBodies).toHaveLength(1));
    expect((putBodies[0] as { noiDungVietTay: Record<string, string> }).noiDungVietTay[SEC_TEXT]).toBe(
      'Đổ xong bê tông trụ T1, không có sự cố.',
    );
    await waitFor(() => expect(queue.get(USER_ID, REPORT_ID)).toBeNull());
    expect(await screen.findByText(/Đã tự động gửi nháp báo cáo lưu trong máy lên máy chủ/)).toBeInTheDocument();
  });

  it.each([
    ['trả về', false],
    ['báo lỗi', true],
  ])('M20-5b: người đăng nhập tải chậm rồi %s — form chỉ mở sau đó, chữ đã gõ không bị xóa', async (_label, fails) => {
    const queue = new PeriodicReportQueue(memoryStore());
    const { calls, fetchMock } = mockServer({
      '/api/toi': () => (fails ? { status: 500, body: { message: 'Lỗi máy chủ.' } } : { body: user(['GIAO_VIEC']) }),
      [`GET /api/bao-cao-dinh-ky/${REPORT_ID}`]: sampleReport(),
      '/api/cong-viec/nguoi': [],
      '/api/du-an': [],
    });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const answer = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input) === '/api/toi') await gate;
      return answer(input, init);
    });

    render(<PeriodicReportDetailPage id={REPORT_ID} queue={queue} />);
    // Báo cáo đã tải xong (tên mẫu hiện ở đường dẫn đầu trang) nhưng chưa biết người đăng nhập: chưa cho gõ.
    expect((await screen.findAllByText(/2026-W48/)).length).toBeGreaterThan(0);
    expect(calls.some((c) => c.url === `/api/bao-cao-dinh-ky/${REPORT_ID}`)).toBe(true);
    expect(screen.queryByLabelText('Kết quả và vướng mắc')).toBeNull();

    release();
    const textarea = await screen.findByLabelText('Kết quả và vướng mắc');
    fireEvent.change(textarea, { target: { value: 'Chữ gõ ngay khi form mở.' } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByLabelText('Kết quả và vướng mắc')).toHaveValue('Chữ gõ ngay khi form mở.');
  });

  it('M20-7d: gõ ngay khoảnh khắc form vừa hiện ra thì chữ không bị phần nạp nháp xóa', async () => {
    mockServer({ '/api/toi': user(['GIAO_VIEC']), [`GET /api/bao-cao-dinh-ky/${REPORT_ID}`]: sampleReport(), '/api/cong-viec/nguoi': [], '/api/du-an': [] });
    let typed = false;
    const observer = new MutationObserver(() => {
      const box = screen.queryByLabelText('Kết quả và vướng mắc');
      if (!box || typed) return;
      typed = true;
      fireEvent.change(box, { target: { value: 'Gõ rất sớm.' } });
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const before = env.IS_REACT_ACT_ENVIRONMENT;
    render(<PeriodicReportDetailPage id={REPORT_ID} queue={new PeriodicReportQueue(memoryStore())} />);
    try {
      // Tắt chế độ gom lượt vẽ của bài kiểm thử để React chạy theo đúng nhịp của trình duyệt thật.
      env.IS_REACT_ACT_ENVIRONMENT = false;
      for (let i = 0; i < 40 && !typed; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
      await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
      observer.disconnect();
      env.IS_REACT_ACT_ENVIRONMENT = before;
    }
    expect(typed).toBe(true);
    expect(screen.getByLabelText('Kết quả và vướng mắc')).toHaveValue('Gõ rất sớm.');
  });

  it('M20-7d: gửi nhận xét làm trang tải lại, chữ báo cáo đang gõ dở vẫn còn; nhận xét mới hiện ra', async () => {
    const base = sampleReport();
    let loads = 0;
    const { calls } = mockServer({
      '/api/toi': user(['GIAO_VIEC']),
      [`GET /api/bao-cao-dinh-ky/${REPORT_ID}`]: () => { loads += 1; return { body: structuredClone(base) }; },
      [`POST /api/bao-cao-dinh-ky/${REPORT_ID}/nhan-xet`]: { id: 'nx-1' },
      '/api/cong-viec/nguoi': [],
      '/api/du-an': [],
    });
    render(<PeriodicReportDetailPage id={REPORT_ID} queue={new PeriodicReportQueue(memoryStore())} />);
    fireEvent.change(await screen.findByLabelText('Kết quả và vướng mắc'), { target: { value: 'Đang gõ dở.' } });
    fireEvent.change(screen.getByLabelText('Thêm nhận xét'), { target: { value: 'Nhận xét giả lập' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi nhận xét' }));
    await waitFor(() => expect(loads).toBe(2));
    expect(calls.some((c) => c.method === 'POST')).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByLabelText('Kết quả và vướng mắc')).toHaveValue('Đang gõ dở.');
  });

  it('mất mạng khi đang gọi API (lỗi mạng): tự rơi về hàng đợi máy và giữ thanh nút cố định cuối màn hình cho 390px', async () => {
    const queue = new PeriodicReportQueue(memoryStore());
    const report = sampleReport();

    mockServer({
      '/api/toi': user(['GIAO_VIEC']),
      [`GET /api/bao-cao-dinh-ky/${REPORT_ID}`]: report,
      [`PUT /api/bao-cao-dinh-ky/${REPORT_ID}`]: () => {
        throw new TypeError('Failed to fetch');
      },
      '/api/cong-viec/nguoi': [{ id: USER_ID, hoTen: 'Kỹ sư giả lập', donViId: null, tenDonVi: null, capDuoi: false, cungDuAn: true }],
      '/api/du-an': [],
    });

    render(<PeriodicReportDetailPage id={REPORT_ID} queue={queue} />);
    const textarea = await screen.findByLabelText('Kết quả và vướng mắc');

    // Nút lưu và nộp nằm trong thanh cố định cuối màn hình (.ui-nut-cuoi) cho điện thoại 390px.
    expect(screen.getByRole('button', { name: 'Lưu nháp' }).closest('.ui-nut-cuoi')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Nộp báo cáo' }).closest('.ui-nut-cuoi')).not.toBeNull();

    // Phần tự động hiện "Tính lúc …" và tiền bị che hiện "Không có quyền xem", tuyệt đối không hiện 0 đ.
    expect(screen.getAllByText(/Tính lúc /).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Không có quyền xem').length).toBeGreaterThanOrEqual(2);

    fireEvent.change(textarea, { target: { value: 'Nội dung soạn lúc sóng chập chờn.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));

    expect(await screen.findByText(/đã lưu nháp trong máy/i)).toBeInTheDocument();
    expect(queue.get(USER_ID, REPORT_ID)?.noiDungVietTay[SEC_TEXT]).toBe('Nội dung soạn lúc sóng chập chờn.');
  });

  it('hàng đợi báo cáo: máy chủ từ chối (400) chuyển trạng thái LOI; sửa và gửi lại thành công', async () => {
    const queue = new PeriodicReportQueue(memoryStore());
    queue.save({
      baoCaoId: REPORT_ID,
      nguoiLapId: USER_ID,
      tenMau: 'Báo cáo tuần dự án',
      maKy: '2026-W48',
      noiDungVietTay: { [SEC_TEXT]: 'Bản chờ nộp' },
      keHoachKySau: [],
      nopKhiCoMang: true,
    });
    let failOnce = true;
    mockServer({
      [`POST /api/bao-cao-dinh-ky/${REPORT_ID}/nop`]: () => {
        if (failOnce) {
          failOnce = false;
          return { status: 400, body: { message: 'Phần bắt buộc chưa có nội dung.' } };
        }
        return { body: sampleReport({ trangThai: 'DA_NOP' }) };
      },
    });

    const first = await queue.sync(USER_ID);
    expect(first).toEqual([{ baoCaoId: REPORT_ID, ketQua: 'LOI', thongBao: 'Phần bắt buộc chưa có nội dung.' }]);
    expect(queue.get(USER_ID, REPORT_ID)?.trangThai).toBe('LOI');

    queue.retry(USER_ID, REPORT_ID);
    const second = await queue.sync(USER_ID);
    expect(second).toEqual([{ baoCaoId: REPORT_ID, ketQua: 'DA_GUI', daNop: true }]);
    expect(queue.get(USER_ID, REPORT_ID)).toBeNull();
  });
});

describe('M20-5: Báo cáo của tôi, Báo cáo tôi nhận, xem – nhận xét – trả lại và nộp kèm kế hoạch kỳ sau', () => {
  it('Báo cáo của tôi và Báo cáo tôi nhận hiển thị đúng ô số, danh sách chưa nộp và thao tác', async () => {
    const summary = {
      id: REPORT_ID,
      mauId: TEMPLATE_ID,
      maMau: 'BC_TUAN_DA',
      tenMau: 'Báo cáo tuần dự án',
      chuKy: 'TUAN',
      maKy: '2026-W48',
      tuNgay: '2026-11-23',
      denNgay: '2026-11-29',
      doiTuong: 'DU_AN',
      doiTuongId: PROJECT_ID,
      tenDoiTuong: 'DA-GL-01 — Cầu giả lập',
      duAnId: PROJECT_ID,
      donViId: null,
      nguoiLapId: USER_ID,
      nguoiLap: 'Kỹ sư giả lập',
      hanNop: '2026-11-27T10:00:00.000Z',
      trangThai: 'TRA_LAI',
      nopLuc: '2026-11-28T02:00:00.000Z',
      nopLanDauLuc: '2026-11-28T02:00:00.000Z',
      nopTre: true,
      quaHanChuaNop: true,
      xemLuc: null,
      soLanTraLai: 1,
      soNhanXet: 1,
    };

    mockServer({
      '/api/toi': user(['GIAO_VIEC', 'BAO_CAO_MAU_SUA']),
      '/api/bao-cao-dinh-ky/mau': [sampleTemplate()],
      '/api/bao-cao-dinh-ky/cua-toi': {
        tongHop: { tong: 1, chuaLap: 0, nhap: 0, traLai: 1, daNop: 0, daXem: 0, quaHanChuaNop: 1 },
        baoCao: [summary],
      },
      '/api/bao-cao-dinh-ky/toi-nhan': {
        tongHop: { tong: 1, daNop: 0, daXem: 0, chuaNop: 1, traLai: 1, nopTre: 1, quaHanChuaNop: 1 },
        baoCao: [summary],
        danhSachChuaNop: [summary],
      },
    });

    const first = render(<PeriodicReportListPage tab="cua-toi" queue={new PeriodicReportQueue(memoryStore())} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Báo cáo định kỳ' })).toBeInTheDocument();
    expect(await screen.findByText('Báo cáo tuần dự án')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sửa và nộp lại' })).toHaveAttribute('href', `#/bao-cao-dinh-ky/${REPORT_ID}`);
    first.unmount();

    render(<PeriodicReportListPage tab="toi-nhan" queue={new PeriodicReportQueue(memoryStore())} />);
    expect(await screen.findByText('Danh sách chưa nộp (1)')).toBeInTheDocument();
    expect(screen.getByLabelText('Chỉ hiện kỳ chưa nộp')).toBeInTheDocument();
    expect(screen.getByLabelText('Chỉ hiện kỳ nộp trễ')).toBeInTheDocument();
  });

  it('người lập thêm dòng kế hoạch kỳ sau và nộp; phần bắt buộc trống thì báo lỗi ngay; khối tham khảo đơn vị hiển thị', async () => {
    const submittedBodies: unknown[] = [];
    const unitReport = sampleReport({
      doiTuong: 'DON_VI',
      thamKhaoDonVi: [
        {
          baoCaoId: 'r-member-1',
          nguoiLapId: USER_ID,
          nguoiLap: 'Nguyễn Văn A (giả lập)',
          maMau: 'BC_TUAN_CN',
          tenMau: 'Báo cáo tuần cá nhân',
          maKy: '2026-W48',
          nopLuc: '2026-11-27T08:00:00.000Z',
          nopTre: false,
          phanVietTay: [{ phanId: SEC_TEXT, tieuDe: 'Kết quả chính', noiDung: 'Đã hoàn thành bản vẽ thi công.' }],
        },
      ],
    });
    mockServer({
      '/api/toi': user(['GIAO_VIEC']),
      [`GET /api/bao-cao-dinh-ky/${REPORT_ID}`]: unitReport,
      [`POST /api/bao-cao-dinh-ky/${REPORT_ID}/nop`]: (init: RequestInit | undefined) => {
        submittedBodies.push(parseJsonBody(init));
        return { body: sampleReport({ trangThai: 'DA_NOP', coTheSua: false, coTheNop: false, daChupSoLieu: true }) };
      },
      '/api/cong-viec/nguoi': [{ id: USER_ID, hoTen: 'Kỹ sư giả lập', donViId: null, tenDonVi: 'Ban CH', capDuoi: false, cungDuAn: true }],
      '/api/du-an': [{ id: PROJECT_ID, code: 'DA-GL-01', name: 'Cầu giả lập' }],
    });

    render(<PeriodicReportDetailPage id={REPORT_ID} queue={new PeriodicReportQueue(memoryStore())} />);
    expect(await screen.findByLabelText('Kết quả và vướng mắc')).toBeInTheDocument();
    expect(screen.getByText('Tham khảo báo cáo cá nhân trong đơn vị (1)')).toBeInTheDocument();
    expect(screen.getByText('Đã hoàn thành bản vẽ thi công.')).toBeInTheDocument();

    // Phần bắt buộc trống: chặn ngay trên giao diện, không gọi /nop.
    fireEvent.click(screen.getByRole('button', { name: 'Nộp báo cáo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Chưa điền đủ các phần bắt buộc: Kết quả và vướng mắc.');
    expect(submittedBodies).toHaveLength(0);

    // Điền phần viết tay + thêm 1 dòng kế hoạch kỳ sau rồi nộp.
    fireEvent.change(screen.getByLabelText('Kết quả và vướng mắc'), { target: { value: 'Hoàn thành đổ bê tông mố M1.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm dòng kế hoạch' }));
    fireEvent.change(screen.getByLabelText('Tiêu đề việc #1'), { target: { value: 'Tháo ván khuôn mố M1' } });
    fireEvent.change(screen.getByLabelText('Hạn hoàn thành #1'), { target: { value: '2026-12-03' } });
    fireEvent.click(screen.getByRole('button', { name: 'Nộp báo cáo' }));

    await waitFor(() => expect(submittedBodies).toHaveLength(1));
    const body = submittedBodies[0] as { noiDungVietTay: Record<string, string>; keHoachKySau: { tieuDe: string; han: string }[] };
    expect(body.noiDungVietTay[SEC_TEXT]).toBe('Hoàn thành đổ bê tông mố M1.');
    expect(body.keHoachKySau).toHaveLength(1);
    expect(body.keHoachKySau[0].tieuDe).toBe('Tháo ván khuôn mố M1');
    expect(body.keHoachKySau[0].han).toBe('2026-12-03');
  });

  it('người nhận xác nhận đã xem và trả lại báo cáo qua hộp thoại có lý do', async () => {
    const viewedBodies: unknown[] = [];
    const returnedBodies: unknown[] = [];
    const submitted = sampleReport({
      trangThai: 'DA_NOP',
      coTheSua: false,
      coTheNop: false,
      coTheXem: true,
      coTheTraLai: true,
      daChupSoLieu: true,
      nopLuc: '2026-11-27T09:00:00.000Z',
    });

    mockServer({
      '/api/toi': { id: MANAGER_ID, hoTen: 'Giám đốc dự án giả lập', vaiTro: [{ vaiTro: 'GIAM_DOC_DU_AN', duAnId: PROJECT_ID, quyen: ['GIAO_VIEC'] }] },
      [`GET /api/bao-cao-dinh-ky/${REPORT_ID}`]: submitted,
      [`POST /api/bao-cao-dinh-ky/${REPORT_ID}/xem`]: (init: RequestInit | undefined) => {
        viewedBodies.push(parseJsonBody(init));
        return { body: { ...submitted, trangThai: 'DA_XEM' } };
      },
      [`POST /api/bao-cao-dinh-ky/${REPORT_ID}/tra-lai`]: (init: RequestInit | undefined) => {
        const parsed = parseJsonBody(init) as { lyDo: string };
        returnedBodies.push(parsed);
        return { body: { ...submitted, trangThai: 'TRA_LAI', lyDoTraLai: parsed.lyDo } };
      },
      '/api/cong-viec/nguoi': [],
      '/api/du-an': [],
    });

    render(<PeriodicReportDetailPage id={REPORT_ID} queue={new PeriodicReportQueue(memoryStore())} />);
    expect(await screen.findByRole('button', { name: 'Xác nhận đã xem' })).toBeInTheDocument();

    // Xác nhận đã xem kèm nhận xét
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đã xem' }));
    const viewDialog = await screen.findByRole('dialog', { name: 'Xác nhận đã xem báo cáo' });
    fireEvent.change(within(viewDialog).getByLabelText('Nhận xét kèm theo (tùy chọn)'), { target: { value: 'Số liệu rõ ràng.' } });
    fireEvent.click(within(viewDialog).getByRole('button', { name: 'Xác nhận đã xem' }));
    await waitFor(() => expect(viewedBodies).toEqual([{ nhanXet: 'Số liệu rõ ràng.' }]));

    // Trả lại bắt buộc lý do
    fireEvent.click(screen.getByRole('button', { name: 'Trả lại' }));
    const retDialog = await screen.findByRole('dialog', { name: 'Trả lại báo cáo' });
    fireEvent.click(within(retDialog).getByRole('button', { name: 'Xác nhận trả lại' }));
    expect(await within(retDialog).findByRole('alert')).toHaveTextContent('Phải ghi lý do trả lại báo cáo.');
    fireEvent.change(within(retDialog).getByLabelText('Lý do trả lại'), { target: { value: 'Thiếu tiến độ giải ngân tuần.' } });
    fireEvent.click(within(retDialog).getByRole('button', { name: 'Xác nhận trả lại' }));
    await waitFor(() => expect(returnedBodies).toEqual([{ lyDo: 'Thiếu tiến độ giải ngân tuần.' }]));
  });
});

describe('M20-5: Mẫu báo cáo — sắp thứ tự bằng nút lên/xuống và xem trước với dữ liệu đối tượng', () => {
  it('đổi thứ tự phần bằng nút Lên/Xuống, lưu mẫu và xem trước số liệu thật của dự án', async () => {
    const putBodies: unknown[] = [];
    const previewBodies: unknown[] = [];
    const tpl = sampleTemplate();

    mockServer({
      '/api/toi': user(['GIAO_VIEC', 'BAO_CAO_MAU_SUA']),
      [`GET /api/bao-cao-dinh-ky/mau/${TEMPLATE_ID}`]: tpl,
      [`PUT /api/bao-cao-dinh-ky/mau/${TEMPLATE_ID}`]: (init: RequestInit | undefined) => {
        putBodies.push(parseJsonBody(init));
        return { body: tpl };
      },
      [`POST /api/bao-cao-dinh-ky/mau/${TEMPLATE_ID}/xem-truoc`]: (init: RequestInit | undefined) => {
        previewBodies.push(parseJsonBody(init));
        return {
          body: {
            mauId: TEMPLATE_ID,
            maMau: tpl.ma,
            tenMau: tpl.ten,
            doiTuong: 'DU_AN',
            doiTuongId: PROJECT_ID,
            tenDoiTuong: 'DA-GL-01 — Cầu giả lập',
            tuNgay: '2026-11-23',
            denNgay: '2026-11-29',
            tinhLuc: '2026-11-27T03:00:00.000Z',
            phan: [
              {
                id: SEC_AUTO,
                thuTu: 0,
                loai: 'VIEC_TRONG_KY',
                tieuDe: 'Công việc trong kỳ',
                goiY: null,
                batBuoc: false,
                duLieuTuDong: {
                  loai: 'VIEC_TRONG_KY',
                  tongHop: { hoanThanh: 3, dangLam: 2, quaHan: 1, riengTu: 0, tuKeHoachKyTruoc: 0 },
                  hoanThanh: [],
                  dangLam: [],
                  quaHan: [],
                  tuKeHoachKyTruoc: [],
                },
              },
              {
                id: SEC_TEXT,
                thuTu: 1,
                loai: 'VIET_TAY',
                tieuDe: 'Kết quả và vướng mắc',
                goiY: 'Ghi ngắn gọn',
                batBuoc: true,
                duLieuTuDong: null,
              },
            ],
          },
        };
      },
      '/api/don-vi': [],
      '/api/du-an': [{ id: PROJECT_ID, code: 'DA-GL-01', name: 'Cầu giả lập' }],
      '/api/cong-viec/nguoi': [],
      '/api/chuc-danh': [],
      '/api/chi-tieu/thu-vien': { chiTieu: [] },
    });

    render(<PeriodicReportTemplatePage id={TEMPLATE_ID} />);
    expect(await screen.findByDisplayValue('Báo cáo tuần dự án')).toBeInTheDocument();

    // Đưa phần 2 ("Kết quả và vướng mắc") lên vị trí 1
    fireEvent.click(screen.getByRole('button', { name: 'Đưa phần 2 lên' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu mẫu báo cáo' }));

    await waitFor(() => expect(putBodies).toHaveLength(1));
    const savedSections = (putBodies[0] as { phan: { tieuDe: string; thuTu: number }[] }).phan;
    expect(savedSections.map((s) => s.tieuDe)).toEqual(['Kết quả và vướng mắc', 'Công việc trong kỳ', 'Kế hoạch tuần tới']);
    expect(savedSections.map((s) => s.thuTu)).toEqual([0, 1, 2]);

    // Xem trước với dự án DA-GL-01
    fireEvent.change(screen.getByLabelText('Chọn dự án để xem trước'), { target: { value: PROJECT_ID } });
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }));

    await waitFor(() => expect(previewBodies).toEqual([{ doiTuongId: PROJECT_ID }]));
    expect(await screen.findByText(/Xem trước: Báo cáo tuần dự án — DA-GL-01 — Cầu giả lập/)).toBeInTheDocument();
    expect(screen.getByText(/Phần viết tay — người lập sẽ điền nội dung/)).toBeInTheDocument();
  });
});
