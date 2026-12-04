// M23-10 (docs/56 mục 6.1, 6.4): thẻ Rủi ro – Giấy phép và Sự cố của trang An toàn, ô an toàn trên tổng quan dự án.
// Bài bắt buộc M23 số 10 (phần giao diện, PL-17): người không có quyền đọc chi tiết nhạy cảm chỉ thấy "thông tin hạn chế", giao diện không gọi
// /nhay-cam; người có quyền phải bấm xem mới gọi (máy chủ ghi nhật ký mỗi lần đọc); tên người báo ẩn hiện "ẩn tên".
// Kèm: cảnh báo khi cấp giấy phép chỉ cảnh báo — cấp được khi đã xem và ghi lý do; lưới bước phân tích rủi ro tô ô ma trận theo ngưỡng, lỗi
// theo dòng của máy chủ hiện đủ; nghĩa vụ báo cáo trống ghi "chưa có quy định được nhập"; lệnh dừng lập từ sự cố. Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ProjectSafetyKpis } from '../../app/web/src/pages/SafetyPage';
import { EventDetailDialog, JhaEditor, PermitDetail, RiskPermitTab } from '../../app/web/src/pages/SafetyRiskEvents';
import { parseRoute } from '../../app/web/src/router';
import { cellOf, jhaStepsBody, localToIso, sortPermits, emptyJhaStep } from '../../app/web/src/safety/desk-model';
import { mockServer } from './helpers';

beforeEach(() => {
  setToken('tok');
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

const allow = (...perms: string[]) => (p: string) => perms.includes(p);
const bodyOf = (s: ReturnType<typeof mockServer>, method: string, url: string) => {
  const c = s.calls.find((x) => x.method === method && x.url === url);
  return c ? JSON.parse(String(c.body)) : undefined;
};
const MATRIX = { maTranRuiRo: { nhanKhaNang: ['Hiếm', 'Có thể', 'Thường', 'Hay', 'Chắc chắn'], nhanHauQua: ['Nhẹ', 'Vừa', 'Nặng', 'Rất nặng', 'Thảm họa'], nguong: { THAP: 4, TRUNG_BINH: 9, CAO: 16 } } };
const TYPES = [{ id: 'lv1', ma: 'TREN_CAO', ten: 'Làm việc trên cao', canPhanTichRuiRo: true, canGiayPhep: true, dangDung: true }];

describe('M23-10: hàm thuần, đường dẫn', () => {
  it('thẻ rui-ro, su-co của trang An toàn', () => {
    expect(parseRoute('#/du-an/p1/an-toan/rui-ro')).toEqual({ page: 'an-toan', id: 'p1', tab: 'rui-ro' });
    expect(parseRoute('#/du-an/p1/an-toan/su-co')).toEqual({ page: 'an-toan', id: 'p1', tab: 'su-co' });
  });

  it('giấy phép đang hiệu lực đặt trên cùng (sắp hết giờ trước), rồi quá giờ, tạm dừng, chờ cấp, còn lại theo số mới nhất', () => {
    const rows = [
      { so: 'GP-0001', trangThai: 'DONG', hieuLucDen: null },
      { so: 'GP-0002', trangThai: 'DA_CAP', hieuLucDen: '2026-12-05T10:00:00.000Z' },
      { so: 'GP-0003', trangThai: 'CHO_CAP', hieuLucDen: null },
      { so: 'GP-0004', trangThai: 'DA_CAP', hieuLucDen: '2026-12-05T08:00:00.000Z' },
      { so: 'GP-0005', trangThai: 'HET_HAN', hieuLucDen: '2026-12-04T08:00:00.000Z' },
      { so: 'GP-0006', trangThai: 'TU_CHOI', hieuLucDen: null },
    ];
    expect(sortPermits(rows).map((r) => r.so)).toEqual(['GP-0004', 'GP-0002', 'GP-0005', 'GP-0003', 'GP-0006', 'GP-0001']);
  });

  it('ô ma trận theo ngưỡng; bước trống bị bỏ, biện pháp mỗi dòng một mục; giờ địa phương có múi giờ Việt Nam', () => {
    expect(cellOf(3, 4, MATRIX.maTranRuiRo.nguong)).toEqual({ diem: 12, muc: 'CAO' });
    expect(cellOf(null, 4, MATRIX.maTranRuiRo.nguong)).toBeNull();
    const steps = [{ ...emptyJhaStep(), buoc: ' Lắp giàn ', bienPhap: 'Đeo dây\n\nRào chắn', khaNangTruoc: 3, hauQuaTruoc: 4 }, emptyJhaStep()];
    expect(jhaStepsBody(steps)).toEqual([{ buoc: 'Lắp giàn', moiNguyIds: [], moiNguyKhac: null, khaNangTruoc: 3, hauQuaTruoc: 4, bienPhap: ['Đeo dây', 'Rào chắn'], khaNangSau: null, hauQuaSau: null, nguoiChiuTrachNhiem: null }]);
    expect(localToIso('2026-12-05T07:30')).toBe('2026-12-05T07:30:00+07:00');
  });
});

// ------------------------------------------------------------ Sự cố

const EVENT = {
  id: 'e1', so: 'SC-0001', loai: 'TAI_NAN_LAO_DONG', tenLoai: 'Tai nạn lao động', mucDo: 'NGHIEM_TRONG', tenMucDo: 'Nghiêm trọng', phanLoaiTheoQuyDinh: null,
  thoiDiemXayRa: '2026-12-04T01:00:00.000Z', thoiDiemBao: '2026-12-04T01:05:00.000Z', viTri: 'Trụ T2 giả lập', moTa: 'Ngã từ giàn giáo', nguoiBaoId: null, anTen: true,
  trangThai: 'DA_TIEP_NHAN', tiepNhanLuc: '2026-12-04T02:00:00.000Z', dongLuc: null, daBaoNgay: true, coNguoiBiThuong: true, hangMucId: 'h1',
  nguoiLienQuan: [{ id: 'n1', congNhanId: 'w1', nhanVienId: null, nguoiDungId: null, hoTenNguoiNgoai: null, donViNguoiNgoai: null, vaiTro: 'NGUOI_BI_NAN', loiKhai: null }],
  thongTinHanChe: { noiDung: 'Có người bị thương — thông tin hạn chế.', xemDuoc: false },
  dieuTra: null, nghiaVuBaoCao: [], ghiChuPhapLy: 'Chưa có quy định được nhập (pháp chế nhập tham số của quy tắc).',
  hanhDongKhacPhuc: [{ id: 'a1', tonTaiId: 'i9', so: 'TT-0009', tieuDe: 'Rào chắn mép sàn', trangThai: 'MO', hanSua: '2026-12-06' }], soViecGiaoViecMo: 0, lenhDung: [],
  dieuKienDong: ['Còn 1 hành động khắc phục chưa xong.'], xuLyDuoc: true,
};

describe('M23-10: thẻ Sự cố', () => {
  it('TC M23 số 10 (giao diện) — không có quyền đọc nhạy cảm: chỉ thấy "thông tin hạn chế", không có nút xem, không gọi /nhay-cam; người báo ẩn tên', async () => {
    const s = mockServer({ '/api/an-toan/su-co/e1': EVENT });
    render(<EventDetailDialog projectId="p1" id="e1" can={allow()} onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText('Có người bị thương — thông tin hạn chế.')).toBeTruthy();
    expect(screen.queryByText(/Xem chi tiết/)).toBeNull();
    expect(screen.getByText(/ẩn tên \(chỉ người xử lý sự cố thấy\)/)).toBeTruthy();
    expect(s.calls.some((c) => c.url.includes('/nhay-cam'))).toBe(false);
    // Nghĩa vụ báo cáo trống: tham số PL-69 chưa nhập.
    expect(screen.getAllByText(/Chưa có quy định được nhập/).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'TT-0009' }).getAttribute('href')).toBe('#/du-an/p1/hien-truong/ton-tai/i9');
    // Không có quyền lập lệnh dừng thì không có nút.
    expect(screen.queryByText('Lập lệnh dừng thi công')).toBeNull();
  });

  it('TC M23 số 10 (giao diện) — có quyền: chỉ gọi /nhay-cam khi bấm xem, mỗi lần bấm là một lần đọc', async () => {
    const s = mockServer({
      '/api/an-toan/su-co/e1': { ...EVENT, thongTinHanChe: { noiDung: 'Có người bị thương — thông tin hạn chế.', xemDuoc: true } },
      '/api/an-toan/su-co/e1/nhay-cam': [{ nguoiLienQuanId: 'n1', thuongTich: 'Gãy tay giả lập', noiDieuTri: 'Bệnh viện giả lập', soNgayNghi: 12, ghiChu: null }],
    });
    render(<EventDetailDialog projectId="p1" id="e1" can={allow()} onClose={() => {}} onChanged={() => {}} />);
    const button = await screen.findByText('Xem chi tiết (có ghi nhật ký truy cập)');
    expect(s.calls.filter((c) => c.url.includes('/nhay-cam')).length).toBe(0);
    fireEvent.click(button);
    expect(await screen.findByText(/Gãy tay giả lập/)).toBeTruthy();
    expect(screen.getByText(/nghỉ 12 ngày/)).toBeTruthy();
    expect(s.calls.filter((c) => c.url === '/api/an-toan/su-co/e1/nhay-cam').length).toBe(1);
  });

  it('lập lệnh dừng từ sự cố điền sẵn hạng mục; đóng khi còn việc phải ghi lý do', async () => {
    const s = mockServer({
      '/api/an-toan/su-co/e1': EVENT,
      'POST /api/an-toan/su-co/e1/lenh-dung': { id: 's1' },
      'POST /api/an-toan/su-co/e1/dong': { id: 'e1' },
    });
    render(<EventDetailDialog projectId="p1" id="e1" can={allow('LENH_DUNG_SUA')} onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText(/Chưa đủ điều kiện đóng/)).toBeTruthy();
    fireEvent.click(screen.getByText('Lập lệnh dừng thi công'));
    const stop = screen.getAllByRole('dialog').at(-1)!;
    fireEvent.change(within(stop).getByLabelText(/Lý do dừng/), { target: { value: 'Giàn giáo mất an toàn' } });
    fireEvent.click(within(stop).getByText('Xác nhận'));
    await waitFor(() => expect(bodyOf(s, 'POST', '/api/an-toan/su-co/e1/lenh-dung')).toEqual({ hangMucId: 'h1', lyDo: 'Giàn giáo mất an toàn' }));
    fireEvent.click(await screen.findByText('Đóng sự cố'));
    const close = screen.getAllByRole('dialog').at(-1)!;
    expect(within(close).getByText('Đóng sự cố khi còn việc chưa xong')).toBeTruthy();
    fireEvent.change(within(close).getByLabelText(/Lý do đóng khi còn việc/), { target: { value: 'Giám đốc dự án cho đóng' } });
    fireEvent.click(within(close).getByText('Xác nhận'));
    await waitFor(() => expect(bodyOf(s, 'POST', '/api/an-toan/su-co/e1/dong')).toEqual({ lyDoDongKhiConViec: 'Giám đốc dự án cho đóng' }));
  });
});

// ------------------------------------------------------------ Giấy phép, phân tích rủi ro

const PERMIT = {
  id: 'g1', so: 'GP-0007', loaiViecId: 'lv1', phanTichId: 'j1', viTri: 'Trụ T5 giả lập', tuGio: '2026-12-05T00:00:00.000Z', denGio: '2026-12-05T08:00:00.000Z', hieuLucDen: '2026-12-05T08:00:00.000Z',
  trangThai: 'CHO_CAP', toDoiId: null, congNhanIds: ['w1'], canhBaoKhiCap: null, lyDoVanCap: null, lyDoTuChoi: null, lyDoTamDung: null, giaHan: [], suaDuoc: false, capDuoc: true, dongDuoc: false, kiemTraPhapLy: [],
};

describe('M23-10: giấy phép — cảnh báo khi cấp chỉ cảnh báo', () => {
  it('có cảnh báo (PL-67, PL-08): phải đánh dấu đã xem và ghi lý do mới bấm cấp được; gửi daXemCanhBao kèm lý do', async () => {
    const s = mockServer({
      '/api/an-toan/giay-phep/g1': PERMIT,
      '/api/an-toan/giay-phep/g1/kiem-tra-cap': {
        coCanhBao: true,
        canhBao: [{ ma: 'PL-67', noiDung: 'Công nhân giả lập chưa có thẻ an toàn còn hạn.', mau: 'VANG' }, { ma: 'PL-08', noiDung: 'Hạng mục đang có lệnh dừng thi công.', mau: 'DO' }],
      },
      'POST /api/an-toan/giay-phep/g1/cap': { ...PERMIT, trangThai: 'DA_CAP', capDuoc: false },
    });
    render(<PermitDetail id="g1" typeName={() => 'Làm việc trên cao'} crews={[]} canIssue onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText(/chưa có thẻ an toàn còn hạn/)).toBeTruthy();
    expect(screen.getByText('PL-08').className).toContain('loi');
    const issue = screen.getByText('Cấp giấy phép') as HTMLButtonElement;
    expect(issue.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('Đã xem cảnh báo, vẫn cấp'));
    expect(issue.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Lý do vẫn cấp'), { target: { value: 'Thẻ đang làm lại, có giấy hẹn' } });
    expect(issue.disabled).toBe(false);
    fireEvent.click(issue);
    await waitFor(() => expect(bodyOf(s, 'POST', '/api/an-toan/giay-phep/g1/cap')).toEqual({ daXemCanhBao: true, lyDo: 'Thẻ đang làm lại, có giấy hẹn' }));
    // Xem trước không ghi gì (chỉ GET).
    expect(s.calls.filter((c) => c.url.includes('kiem-tra-cap')).every((c) => c.method === 'GET')).toBe(true);
  });

  it('không có cảnh báo: cấp ngay; không có quyền cấp thì không có nút; giấy phép đã cấp hiện bản chụp lúc cấp', async () => {
    const s = mockServer({
      '/api/an-toan/giay-phep/g1': PERMIT,
      '/api/an-toan/giay-phep/g1/kiem-tra-cap': { coCanhBao: false, canhBao: [] },
      'POST /api/an-toan/giay-phep/g1/cap': { ...PERMIT, trangThai: 'DA_CAP' },
    });
    const { unmount } = render(<PermitDetail id="g1" typeName={() => 'Làm việc trên cao'} crews={[]} canIssue onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText('Không có cảnh báo.')).toBeTruthy();
    fireEvent.click(screen.getByText('Cấp giấy phép'));
    await waitFor(() => expect(bodyOf(s, 'POST', '/api/an-toan/giay-phep/g1/cap')).toEqual({}));
    unmount();

    mockServer({
      '/api/an-toan/giay-phep/g2': {
        ...PERMIT, id: 'g2', trangThai: 'DA_CAP', capDuoc: false, lyDoVanCap: 'Đã kiểm tra lại tại chỗ',
        canhBaoKhiCap: { luc: '2026-12-05T00:10:00.000Z', canhBao: [{ ma: 'PL-11', noiDung: 'Cần trục giả lập hết hạn kiểm định.', mau: 'VANG' }] },
        kiemTraPhapLy: [{ maQuyTac: 'PL-11-KIEM-DINH', phienBan: 2, ketQua: 'CANH_BAO', noiDung: 'x' }],
      },
    });
    render(<PermitDetail id="g2" typeName={() => 'Làm việc trên cao'} crews={[]} canIssue={false} onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText(/hết hạn kiểm định/)).toBeTruthy();
    expect(screen.getByText(/lý do vẫn cấp: Đã kiểm tra lại tại chỗ/)).toBeTruthy();
    expect(screen.getByText(/PL-11-KIEM-DINH \(phiên bản 2\)/)).toBeTruthy();
    expect(screen.queryByText('Cấp giấy phép')).toBeNull();
    expect(screen.queryByText('Tạm dừng')).toBeNull();
  });
});

describe('M23-10: phân tích rủi ro', () => {
  it('lưới bước tô ô ma trận theo ngưỡng cấu hình; lỗi theo dòng của máy chủ hiện đủ; thân gửi đúng', async () => {
    const s = mockServer({
      '/api/an-toan/moi-nguy': [{ id: 'mn1', ma: 'NGA', ten: 'Ngã cao', dangDung: true }],
      'POST /api/du-an/p1/an-toan/phan-tich-rui-ro': () => ({ status: 400, body: { message: 'Bước 1: có mối nguy mà thiếu biện pháp.', loi: ['Bước 1: có mối nguy mà thiếu biện pháp.'] } }),
    });
    render(<JhaEditor projectId="p1" types={TYPES} config={MATRIX} crews={[]} onClose={() => {}} onDone={() => {}} />);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Loại việc nguy hiểm/), { target: { value: 'lv1' } });
    fireEvent.change(within(dialog).getByLabelText(/Mô tả công việc/), { target: { value: 'Lắp giàn giáo trụ T5' } });
    fireEvent.change(within(dialog).getByLabelText('Bước công việc'), { target: { value: 'Dựng giàn' } });
    fireEvent.change(within(dialog).getByLabelText('Khả năng (trước)'), { target: { value: '4' } });
    fireEvent.change(within(dialog).getByLabelText('Hậu quả (trước)'), { target: { value: '5' } });
    expect(within(within(dialog).getByLabelText('Ô ma trận trước biện pháp bước 1')).getByText('20 · Rất cao').className).toContain('loi');
    fireEvent.change(within(dialog).getByLabelText('Khả năng (sau)'), { target: { value: '1' } });
    fireEvent.change(within(dialog).getByLabelText('Hậu quả (sau)'), { target: { value: '4' } });
    expect(within(within(dialog).getByLabelText('Ô ma trận sau biện pháp bước 1')).getByText('4 · Thấp').className).toContain('dat');
    fireEvent.click(within(dialog).getByText('Lưu nháp'));
    expect(await within(dialog).findByText('Bước 1: có mối nguy mà thiếu biện pháp.')).toBeTruthy();
    const body = bodyOf(s, 'POST', '/api/du-an/p1/an-toan/phan-tich-rui-ro');
    expect(body.cacBuoc).toEqual([{ buoc: 'Dựng giàn', moiNguyIds: [], moiNguyKhac: null, khaNangTruoc: 4, hauQuaTruoc: 5, bienPhap: [], khaNangSau: 1, hauQuaSau: 4, nguoiChiuTrachNhiem: null }]);
  });

  it('bảng phân tích có mức còn lại bằng nhãn màu; chỉ người có quyền duyệt mới thấy Duyệt, Trả lại; không có quyền lập thì không có nút lập', async () => {
    const JHA = {
      id: 'j1', so: 'PTR-0001', phienBan: 1, loaiViecId: 'lv1', moTa: 'Lắp giàn giáo giả lập', tuNgay: '2026-12-01', denNgay: '2026-12-31', trangThai: 'CHO_DUYET', mucConLai: 'CAO',
      canDuyetCapCao: true, lyDoTraLai: null, suaDuoc: false, nguoiLapId: 'u2',
      cacBuoc: [{ id: 'b1', buoc: 'Dựng giàn', moiNguyKhac: null, bienPhap: ['Đeo dây'], nguoiChiuTrachNhiem: null, truoc: { diem: 20, muc: 'RAT_CAO', nhan: 'Rất cao' }, sau: { diem: 12, muc: 'CAO', nhan: 'Cao' } }],
    };
    const s = mockServer({
      '/api/du-an/p1/an-toan/phan-tich-rui-ro': [JHA],
      '/api/du-an/p1/an-toan/giay-phep': [],
      '/api/an-toan/loai-viec-nguy-hiem': TYPES,
      '/api/an-toan/cau-hinh': MATRIX,
      '/api/to-doi': [],
      '/api/an-toan/phan-tich-rui-ro/j1': JHA,
      'POST /api/an-toan/phan-tich-rui-ro/j1/duyet': { ...JHA, trangThai: 'DA_DUYET' },
    });
    const { unmount } = render(<RiskPermitTab projectId="p1" can={allow('PHAN_TICH_RUI_RO_DUYET')} />);
    expect((await screen.findByText('Cao')).className).toContain('cho');
    expect(screen.queryByText('Lập phân tích')).toBeNull();
    expect(screen.queryByText('Đề nghị giấy phép')).toBeNull();
    fireEvent.click(screen.getByText('PTR-0001'));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/cần duyệt cấp cao/)).toBeTruthy();
    fireEvent.click(within(dialog).getByText('Duyệt'));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/an-toan/phan-tich-rui-ro/j1/duyet')).toBe(true));
    unmount();

    render(<RiskPermitTab projectId="p1" can={allow('PHAN_TICH_RUI_RO_LAP')} />);
    fireEvent.click(await screen.findByText('PTR-0001'));
    const d2 = await screen.findByRole('dialog');
    await within(d2).findByText('Dựng giàn');
    expect(within(d2).queryByText('Duyệt')).toBeNull();
    expect(within(d2).queryByText('Trả lại')).toBeNull();
  });
});

describe('M23-10: ô an toàn trên tổng quan dự án', () => {
  it('số ngày không tai nạn và tồn tại an toàn quá hạn, bấm mở trang An toàn', async () => {
    mockServer({ '/api/du-an/p1/an-toan/chi-so': { ngayKhongTaiNan: { soNgay: 88, tinhTu: null, coTaiNan: false }, tonTaiQuaHan: { tong: 3, nghiemTrong: 0 } } });
    render(<ProjectSafetyKpis projectId="p1" />);
    expect(await screen.findByText('88')).toBeTruthy();
    expect(screen.getByText('Số ngày không tai nạn').closest('a')?.getAttribute('href')).toBe('#/du-an/p1/an-toan/tong-quan');
    expect(screen.getByText('3')).toBeTruthy();
  });

  it('máy chủ từ chối (không xem được an toàn) thì không hiện ô nào', async () => {
    const s = mockServer({ '/api/du-an/p1/an-toan/chi-so': () => ({ status: 403, body: { message: 'Bạn không có quyền.' } }) });
    const { container } = render(<ProjectSafetyKpis projectId="p1" />);
    await waitFor(() => expect(s.calls.length).toBe(1));
    expect(container.textContent).toBe('');
  });
});
