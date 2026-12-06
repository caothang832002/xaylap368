// M31-6 (docs/64 mục 3.2, 3.3, 4.2, 4.3, 6.1; kiểm thử M31 số 15 phần lập phiếu và thí nghiệm; PL-55, PL-77, PL-78 — CANH_BAO, CHUA-DOI-CHIEU):
// màn hình Phiếu kiểm tra (lập trên điện thoại từng mục một thẻ, ảnh, quét tem thiết bị đo, Mở NCR, lưu nháp khi mất mạng dùng lại hàng đợi
// nhật ký) và Thí nghiệm (các tuổi, nhập kết quả, kết luận, đính chính). jsdom với hàng đợi và máy chủ giả lập; dữ liệu đều là giả lập.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { memoryPhotoStore, type KeyValueStore } from '../../app/web/src/offline/store';
import { InspectionsTab, templateForItem } from '../../app/web/src/pages/QualityInspections';
import { QualityPage } from '../../app/web/src/pages/QualityPage';
import { TestsTab } from '../../app/web/src/pages/QualityTests';
import {
  ageState, decimalInput, defaultFixDate, inspectionProblems, ncrOpenBody, previewAges, requirementText, resultEntryBody, suggestedOutcome, toolCodeFromScan,
  type QualityTestView, type TestResultRow,
} from '../../app/web/src/quality/field-model';
import { QUALITY_TABS, type PlanItem, type Template } from '../../app/web/src/quality/model';
import { inspectionCreateBody, QualityQueue, type QualityQueueItem } from '../../app/web/src/quality/queue';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}
const newQueue = () => new QualityQueue(memoryStore(), memoryPhotoStore());

let online = true;
function setOnline(value: boolean) {
  online = value;
  act(() => void window.dispatchEvent(new Event(value ? 'online' : 'offline')));
}
/** Máy chủ giả: đang "mất mạng" thì mọi lệnh gọi hỏng như trình duyệt thật (TypeError). */
function server(routes: Record<string, unknown>) {
  const wrapped: Record<string, unknown> = {};
  for (const [key, route] of Object.entries(routes)) {
    wrapped[key] = (init: RequestInit | undefined, url: string) => {
      if (!online) throw new TypeError('Failed to fetch');
      return typeof route === 'function' ? route(init, url) : { body: route };
    };
  }
  return mockServer(wrapped);
}
const writes = (s: ReturnType<typeof mockServer>) => s.calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url}`);
const bodyOf = (s: ReturnType<typeof mockServer>, call: string) => {
  const found = s.calls.find((c) => `${c.method} ${c.url}` === call);
  return found ? JSON.parse(String(found.body)) : null;
};

const ME = (quyen: string[]) => ({ id: 'u1', hoTen: 'Cán bộ chất lượng giả lập', vaiTro: [{ vaiTro: 'CAN_BO_CHAT_LUONG', duAnId: 'p1', quyen }], quyenCapRieng: [] });
const CAN_ALL = (p: string) => ['CHAT_LUONG_XEM', 'CHAT_LUONG_LAP', 'CHAT_LUONG_KET_LUAN'].includes(p);
const TPL = {
  id: 't1', ma: 'KTCL-CT', ten: 'Kiểm tra cốt thép giả lập', nhom: 'CHAT_LUONG', trangThai: 'HIEU_LUC',
  cacMuc: [
    { id: 'm1', thuTu: 0, nhomCon: null, noiDung: 'Đường kính, số lượng thanh', mucDo: 'NGHIEM_TRONG', batBuocAnh: true },
    { id: 'm2', thuTu: 1, nhomCon: null, noiDung: 'Lớp bê tông bảo vệ', mucDo: 'TRUNG_BINH', batBuocAnh: false },
  ],
};
const SAFETY_TPL = { ...TPL, id: 't9', ma: 'KT-GIAN', ten: 'Mẫu an toàn', nhom: 'AN_TOAN' };
const NODES = [{ id: 'n1', chaId: null, ma: 'T3', ten: 'Trụ T3 giả lập', dem: {}, co: { conThieuTheoKeHoach: 0, diemDungChuaChapThuan: 0, ncrMo: 0, thiNghiemChoKetQua: 0 } }];
const PLAN_ITEM = (over: Partial<PlanItem> = {}) => ({
  id: 'i1', keHoachId: 'k1', thuTu: 1, noiDung: 'Kiểm tra cốt thép trụ', loai: 'KIEM_TRA_HIEN_TRUONG', thamChieuTieuChuan: null, trangThaiDoiChieu: 'CHUA-DOI-CHIEU', tanSuat: 'MOI_LAN',
  khoiLuongMoiLan: null, donVi: 'tấn', soLanCoDinh: null, loaiDiem: 'NOI_BO', benThucHien: 'NHA_THAU', loaiThiNghiemId: null, canNghiemThu: false, hangMucId: 'n1', dongBoqKey: null,
  khoiLuongThietKe: null, nguoiPhuTrachId: null, ghiChu: null, mau: { ma: 'MKH-1', phienBan: 1, dongMauId: 'd1' }, khoiLuongDaThiCong: null, nguonKhoiLuong: null, soDotThiCong: 0,
  soLanYeuCau: null, soLanTheoThietKe: null, daLam: 0, conThieu: null, diemDung: null, ...over,
});
const TEST_ITEM = PLAN_ITEM({ id: 'i2', noiDung: 'Lấy mẫu bê tông trụ', loai: 'THI_NGHIEM_VAT_LIEU', mau: null });
const PLAN_TEMPLATE = { id: 'mk1', ma: 'MKH-1', phienBan: 1, ten: 'Mẫu kế hoạch giả lập', loaiCongViec: null, trangThai: 'HIEU_LUC', cacDong: [{ id: 'd1', noiDung: 'Kiểm tra cốt thép', maMauPhieu: 'KTCL-CT' }] };
const HEADER = (over: Record<string, unknown> = {}) => ({
  id: 'k1', duAnId: 'p1', so: 'KTCL-0001', mauId: 't1', mucKeHoachId: 'i1', ngayGio: '2026-12-05T02:00:00.000Z', viTri: 'Trụ T3 — đợt 1', hangMucId: 'n1', dongBoqKey: null,
  khoiLuongKiemTra: '12.5', donViKhoiLuong: 'tấn', lyTrinh: null, thietBiDoIds: [], moiTvgs: false, ghiChu: null, trangThai: 'DA_GUI', ketQuaChung: 'DAT', ketQuaChungGoiY: 'DAT',
  soMuc: { DAT: 2, KHONG_DAT: 0, KHONG_AP_DUNG: 0, CHUA_CHAM: 0 }, canhBao: [], tonTaiTuMoId: null, ...over,
});

let seq = 0;
const tepId = () => `00000000-0000-4000-8000-00000000000${++seq}`;
function routes(extra: Record<string, unknown> = {}) {
  return {
    '/api/toi': ME(['CHAT_LUONG_XEM', 'CHAT_LUONG_LAP', 'CHAT_LUONG_KET_LUAN']),
    '/api/du-an/p1/chat-luong/kiem-tra': [HEADER()],
    '/api/du-an/p1/chat-luong/ho-so': { duAnId: 'p1', hangMuc: NODES, ghiChu: '' },
    '/api/du-an/p1/chat-luong/ke-hoach': [{ id: 'k1', ten: 'Kế hoạch giả lập', trangThai: 'HIEU_LUC', soMuc: 2 }],
    '/api/chat-luong/ke-hoach/k1': { id: 'k1', cacMuc: [PLAN_ITEM(), TEST_ITEM] },
    '/api/an-toan/mau-kiem-tra': [TPL, SAFETY_TPL],
    '/api/chat-luong/mau-ke-hoach': [PLAN_TEMPLATE],
    'POST /api/du-an/p1/chat-luong/kiem-tra': { id: 'k2', so: 'KTCL-0002' },
    'PUT /api/chat-luong/kiem-tra/k2': { id: 'k2' },
    'POST /api/chat-luong/kiem-tra/k2/gui': { id: 'k2', trangThai: 'DA_GUI' },
    'POST /api/tep': () => ({ body: { id: tepId() } }),
    ...extra,
  };
}

function queued(over: Partial<QualityQueueItem> = {}): QualityQueueItem {
  return {
    khoaDongBo: 'ktcl-khoa-0001', nguoiLapId: 'u1', duAnId: 'p1', trangThai: 'CHO_GUI', maMayChu: null, so: null, anh: [], daGui: false, loi: null, capNhatLuc: '',
    noiDung: {
      mauId: 't1', tenMau: TPL.ten, mucKeHoachId: 'i1', hangMucId: 'n1', viTri: 'Trụ T3 — đợt 2', lyTrinh: null, khoiLuongKiemTra: '12.5', donViKhoiLuong: 'tấn', thietBiDoIds: ['tool-1'],
      moiTvgs: true, ghiChu: null, ngayGio: '2026-12-06T02:00:00.000Z', ketQuaChung: 'KHONG_DAT',
      ketQua: [{ mucId: 'm1', ketQua: 'KHONG_DAT', ghiChu: 'Thiếu 2 thanh' }, { mucId: 'm2', ketQua: 'DAT', ghiChu: null }],
    },
    ...over,
  };
}

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  online = true;
  seq = 0;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M31-6: hàm thuần và đường dẫn', () => {
  it('thẻ Phiếu kiểm tra, Thí nghiệm có đường dẫn riêng; mã sau thẻ là phiếu / mẫu', () => {
    expect(QUALITY_TABS).toEqual(['ho-so', 'ke-hoach', 'kiem-tra', 'thi-nghiem', 'ncr']);
    expect(parseRoute('#/du-an/p1/chat-luong/kiem-tra')).toEqual({ page: 'chat-luong', id: 'p1', tab: 'kiem-tra', itemId: null });
    expect(parseRoute('#/du-an/p1/chat-luong/kiem-tra/k1')).toEqual({ page: 'chat-luong', id: 'p1', tab: 'kiem-tra', itemId: 'k1' });
    expect(parseRoute('#/du-an/p1/chat-luong/thi-nghiem/s1')).toEqual({ page: 'chat-luong', id: 'p1', tab: 'thi-nghiem', itemId: 's1' });
  });

  it('kết quả chung: có mục không đạt thì gợi ý không đạt; kiểm thiếu (mục chưa chọn, ảnh bắt buộc, chưa chọn kết quả chung)', () => {
    expect(suggestedOutcome({ m1: 'DAT', m2: 'KHONG_AP_DUNG' })).toBe('DAT');
    expect(suggestedOutcome({ m1: 'DAT', m2: 'KHONG_DAT' })).toBe('KHONG_DAT');
    expect(inspectionProblems(TPL.cacMuc, { m1: 'KHONG_DAT' }, {}, null)).toEqual(['Mục 1: không đạt phải có ảnh.', 'Mục 2: chưa chọn kết quả.', 'Chưa chọn kết quả chung của phiếu.']);
    expect(inspectionProblems(TPL.cacMuc, { m1: 'KHONG_DAT', m2: 'KHONG_DAT' }, { m1: 1 }, 'DAT_CO_DIEU_KIEN')).toEqual([]);
  });

  it('ô số: dấu phẩy kiểu Việt Nam đổi thành dấu chấm, không qua số thực; trống → null', () => {
    expect(decimalInput('12,5')).toBe('12.5');
    expect(decimalInput('1.234,5')).toBe('1234.5');
    expect(decimalInput(' 30.0001 ')).toBe('30.0001');
    expect(decimalInput('')).toBeNull();
  });

  it('mã tem thiết bị đo: lấy đoạn cuối đường dẫn, viết hoa; sai dạng thì không tra', () => {
    expect(toolCodeFromScan('TB-0012')).toBe('TB-0012');
    expect(toolCodeFromScan('https://368.example/cong-cu/tb-0012')).toBe('TB-0012');
    expect(toolCodeFromScan('  ')).toBeNull();
    expect(toolCodeFromScan('a b c')).toBeNull();
  });

  it('màu tuổi thí nghiệm theo ngày lịch: có kết luận, quá hạn, sắp đến (≤ 1 ngày), chờ, đã đính chính; xem trước ngày dự kiến', () => {
    const row = (ngayDuKien: string, ketLuan: string | null = null, daBiDinhChinh = false) => ({ ngayDuKien, ketLuan, daBiDinhChinh });
    expect(ageState(row('2026-12-01', 'DAT'), '2026-12-06')).toBe('co-ket-qua');
    expect(ageState(row('2026-12-05'), '2026-12-06')).toBe('qua-han');
    expect(ageState(row('2026-12-07'), '2026-12-06')).toBe('sap-den');
    expect(ageState(row('2026-12-06'), '2026-12-06')).toBe('sap-den');
    expect(ageState(row('2026-12-10'), '2026-12-06')).toBe('cho');
    expect(ageState(row('2026-12-10', 'DAT', true), '2026-12-06')).toBe('da-dinh-chinh');
    expect(previewAges('2026-12-28', [28, 7, 7])).toEqual([{ tuoiNgay: 7, ngayDuKien: '2027-01-04' }, { tuoiNgay: 28, ngayDuKien: '2027-01-25' }]);
    expect(previewAges('2026-12-06', [])).toEqual([{ tuoiNgay: null, ngayDuKien: '2026-12-06' }]);
  });

  it('yêu cầu thiết kế: chữ hiển thị; thân nhập kết quả chỉ giữ số theo kiểu so sánh', () => {
    const show = (v: string | null) => v ?? '?';
    expect(requirementText({ kieuSoSanh: '>=', yeuCauToiThieu: '30', yeuCauToiDa: null }, show)).toBe('≥ 30');
    expect(requirementText({ kieuSoSanh: 'TRONG_KHOANG', yeuCauToiThieu: '1', yeuCauToiDa: '2' }, show)).toBe('1 – 2');
    expect(requirementText({ kieuSoSanh: null, yeuCauToiThieu: null, yeuCauToiDa: null }, show)).toBe('Chưa nhập');
    expect(resultEntryBody({ giaTri: '32,4', ngayCoKetQua: '', kieuSoSanh: '>=', yeuCauToiThieu: '30', yeuCauToiDa: '40', soPhieuKetQua: ' ' }))
      .toEqual({ giaTri: '32.4', ngayCoKetQua: null, kieuSoSanh: '>=', yeuCauToiThieu: '30', yeuCauToiDa: null, soPhieuKetQua: null });
    expect(resultEntryBody({ giaTri: '', ngayCoKetQua: '', kieuSoSanh: '', yeuCauToiThieu: '30', yeuCauToiDa: '', soPhieuKetQua: '' }).yeuCauToiThieu).toBeNull();
  });

  it('mở NCR: nguồn hệ thống, nguồn phát hiện theo nguồn, hạn sửa mặc định +7 ngày lịch', () => {
    expect(defaultFixDate('2026-12-28')).toBe('2027-01-04');
    const f = { tieuDe: ' NCR ', moTa: '', viTri: 'Trụ T3', mucDo: 'NGHIEM_TRONG', hanSua: '2026-12-13' };
    expect(ncrOpenBody({ nguon: 'KIEM_TRA_CHAT_LUONG', nguonId: 'k1', nguonSo: 'KTCL-0001', hangMucId: 'n1', dongBoqKey: 'b1', viTri: 'x' }, f, 'u1')).toEqual({
      tieuDe: 'NCR', moTa: null, viTri: 'Trụ T3', hangMucId: 'n1', mucDo: 'NGHIEM_TRONG', hanSua: '2026-12-13', nguon: { loai: 'KIEM_TRA_CHAT_LUONG', id: 'k1' },
      nguonPhatHien: 'KIEM_TRA_NOI_BO', nguoiXuLyId: 'u1', dongBoqKey: 'b1',
    });
    expect(ncrOpenBody({ nguon: 'THI_NGHIEM', nguonId: 's1', nguonSo: 'TN-0001', hangMucId: null, viTri: null }, f, 'u1').nguonPhatHien).toBe('THI_NGHIEM');
  });

  it('mẫu phiếu theo mục kế hoạch: dòng mẫu kế hoạch ghi mã mẫu phiếu → phiên bản hiệu lực; không có thì để người lập chọn', () => {
    const cat = { templates: [TPL], planTemplates: [PLAN_TEMPLATE as unknown as Template] };
    expect(templateForItem(PLAN_ITEM() as PlanItem, cat)?.id).toBe('t1');
    expect(templateForItem(PLAN_ITEM({ mau: null }) as PlanItem, cat)).toBeNull();
    expect(templateForItem(undefined, cat)).toBeNull();
  });

  it('thân lập phiếu: chỉ mục đã chấm, kèm khóa đồng bộ, mục kế hoạch, thiết bị đo, có mời tư vấn giám sát', () => {
    const body = inspectionCreateBody('ktcl-khoa-0001', { ...queued().noiDung, ketQua: [{ mucId: 'm1', ketQua: 'DAT', ghiChu: null }, { mucId: 'm2', ketQua: null, ghiChu: null }] });
    expect(body).toMatchObject({ khoaDongBo: 'ktcl-khoa-0001', mauId: 't1', mucKeHoachId: 'i1', hangMucId: 'n1', khoiLuongKiemTra: '12.5', thietBiDoIds: ['tool-1'], moiTvgs: true });
    expect(body.ketQua).toEqual([{ mucId: 'm1', ketQua: 'DAT', ghiChu: null }]);
  });
});

describe('M31-6: hàng đợi phiếu kiểm tra khi mất mạng (TC M31 số 15)', () => {
  it('mất mạng: phiếu nằm trong máy, không gửi gì; có mạng: lập → tải ảnh → gắn ảnh → gửi với kết quả chung, đúng một lần', async () => {
    const queue = newQueue();
    const anh = [await queue.keepPhoto(new Blob(['anh'], { type: 'image/jpeg' }), 'cot-thep.jpg', 'm1')];
    queue.add(queued({ anh }));
    online = false;
    const s = server(routes());
    expect((await queue.sync('u1')).map((o) => o.ketQua)).toEqual(['CHO_MANG']);
    expect(writes(s)).toEqual(['POST /api/du-an/p1/chat-luong/kiem-tra']);
    expect(queue.get('ktcl-khoa-0001')!.maMayChu).toBeNull();
    s.calls.splice(0);

    online = true;
    const sent = await queue.sync('u1');
    expect(sent).toEqual([{ khoaDongBo: 'ktcl-khoa-0001', ketQua: 'DA_GUI', so: 'KTCL-0002', maMayChu: 'k2', ketQuaChung: 'KHONG_DAT' }]);
    expect(writes(s)).toEqual(['POST /api/du-an/p1/chat-luong/kiem-tra', 'POST /api/tep', 'PUT /api/chat-luong/kiem-tra/k2', 'POST /api/chat-luong/kiem-tra/k2/gui']);
    const upload = s.calls.find((c) => c.method === 'POST' && c.url === '/api/tep')!.body as FormData;
    expect(upload.get('doiTuong')).toBe('QualityInspection');
    expect(upload.get('doiTuongId')).toBe('k2');
    expect(bodyOf(s, 'PUT /api/chat-luong/kiem-tra/k2')).toEqual({ ketQua: [{ mucId: 'm1', anhIds: ['00000000-0000-4000-8000-000000000001'] }] });
    expect(bodyOf(s, 'POST /api/chat-luong/kiem-tra/k2/gui')).toEqual({ ketQuaChung: 'KHONG_DAT' });
    expect(bodyOf(s, 'POST /api/du-an/p1/chat-luong/kiem-tra').khoaDongBo).toBe('ktcl-khoa-0001');
    expect(queue.list('u1')).toEqual([]);
    expect(await queue.sync('u1')).toEqual([]);
  });

  it('mất mạng giữa chừng (phiếu đã lập, chưa gửi): lần sau gửi tiếp, không lập phiếu thứ hai; người khác dùng chung máy không gửi phiếu của người lập', async () => {
    const queue = newQueue();
    queue.add(queued());
    let failGui = true;
    const s = server(routes({ 'POST /api/chat-luong/kiem-tra/k2/gui': () => { if (failGui) throw new TypeError('Failed to fetch'); return { body: { id: 'k2' } }; } }));
    expect((await queue.sync('u1')).map((o) => o.ketQua)).toEqual(['CHO_MANG']);
    expect(queue.get('ktcl-khoa-0001')!.maMayChu).toBe('k2');
    expect(await queue.sync('u2')).toEqual([]);
    failGui = false;
    s.calls.splice(0);
    expect((await queue.sync('u1')).map((o) => o.ketQua)).toEqual(['DA_GUI']);
    expect(writes(s)).toEqual(['POST /api/chat-luong/kiem-tra/k2/gui']);
  });

  it('máy chủ từ chối: giữ trong máy với lý do; gửi lại sau khi sửa được', async () => {
    const queue = newQueue();
    queue.add(queued());
    let reject = true;
    server(routes({ 'POST /api/chat-luong/kiem-tra/k2/gui': () => (reject ? { status: 400, body: { message: 'Mục 1 "Đường kính": không đạt phải có ảnh.' } } : { body: { id: 'k2' } }) }));
    const out = await queue.sync('u1');
    expect(out[0]).toMatchObject({ ketQua: 'LOI', thongBao: 'Mục 1 "Đường kính": không đạt phải có ảnh.' });
    expect(queue.get('ktcl-khoa-0001')!.trangThai).toBe('LOI');
    expect(await queue.sync('u1')).toEqual([]);
    reject = false;
    queue.retry('ktcl-khoa-0001');
    expect((await queue.sync('u1')).map((o) => o.ketQua)).toEqual(['DA_GUI']);
  });
});

describe('M31-6: màn hình Phiếu kiểm tra', () => {
  it('TC M31 số 15: lập phiếu từng mục một thẻ khi mất mạng — lưu trong máy, hiện "Chờ gửi"; có sóng tự gửi đúng mẫu theo mục kế hoạch và kết quả chung', async () => {
    const queue = newQueue();
    const s = server(routes());
    render(<InspectionsTab projectId="p1" can={CAN_ALL} meId="u1" itemId={null} queue={queue} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lập phiếu kiểm tra' }));
    // Chọn mục kế hoạch thì mẫu phiếu theo dòng mẫu kế hoạch được chọn sẵn; mục loại thí nghiệm không có trong danh sách.
    const itemSelect = await screen.findByLabelText('Mục kế hoạch');
    expect(within(itemSelect).queryByText('Lấy mẫu bê tông trụ')).toBeNull();
    expect(within(screen.getByLabelText('Mẫu phiếu')).queryByText(/Mẫu an toàn/)).toBeNull();
    fireEvent.change(itemSelect, { target: { value: 'i1' } });
    expect((screen.getByLabelText('Mẫu phiếu') as HTMLSelectElement).value).toBe('t1');
    expect((screen.getByLabelText('Hạng mục') as HTMLSelectElement).value).toBe('n1');
    fireEvent.change(screen.getByLabelText('Vị trí / đợt'), { target: { value: 'Trụ T3 — đợt 2' } });
    fireEvent.change(screen.getByLabelText('Khối lượng được kiểm'), { target: { value: '12,5' } });
    expect(screen.getByText('Mục 1/2')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Kết quả mục' })).getByRole('button', { name: 'Không đạt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mục sau' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Kết quả mục' })).getByRole('button', { name: 'Đạt' }));
    expect(screen.getByText(/Máy gợi ý: Không đạt/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi phiếu' }));
    expect(await screen.findByText(/Mục 1: không đạt phải có ảnh\. Chưa chọn kết quả chung của phiếu\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mục trước' }));
    fireEvent.change(screen.getByLabelText('Chụp ảnh'), { target: { files: [new File(['anh'], 'cot-thep.jpg', { type: 'image/jpeg' })] } });
    expect(await screen.findByText('1 ảnh (bắt buộc)')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Chọn kết quả chung' })).getByRole('button', { name: 'Không đạt' }));

    setOnline(false);
    s.calls.splice(0);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi phiếu' }));
    expect(await screen.findByText('Phiếu đã lưu trong máy, sẽ tự gửi khi có sóng.')).toBeTruthy();
    expect(screen.getByText('Đang mất mạng — phiếu kiểm tra lưu trong máy và tự gửi khi có sóng.')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Phiếu chờ gửi' })).getByText('Chờ gửi')).toBeTruthy();
    expect(writes(s)).toEqual([]);

    setOnline(true);
    await waitFor(() => expect(writes(s)).toEqual(['POST /api/du-an/p1/chat-luong/kiem-tra', 'POST /api/tep', 'PUT /api/chat-luong/kiem-tra/k2', 'POST /api/chat-luong/kiem-tra/k2/gui']));
    expect(bodyOf(s, 'POST /api/du-an/p1/chat-luong/kiem-tra')).toMatchObject({
      mauId: 't1', mucKeHoachId: 'i1', hangMucId: 'n1', viTri: 'Trụ T3 — đợt 2', khoiLuongKiemTra: '12.5', donViKhoiLuong: 'tấn', moiTvgs: false,
      ketQua: [{ mucId: 'm1', ketQua: 'KHONG_DAT', ghiChu: null }, { mucId: 'm2', ketQua: 'DAT', ghiChu: null }],
    });
    expect(bodyOf(s, 'POST /api/chat-luong/kiem-tra/k2/gui')).toEqual({ ketQuaChung: 'KHONG_DAT' });
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Phiếu chờ gửi' })).toBeNull());
  });

  it('thiết bị đo: gõ mã tem → tra danh mục công cụ của dự án; thiết bị chưa đủ điều kiện đo có nhãn và cảnh báo PL-55 (không chặn); mã trùng không thêm', async () => {
    const queue = newQueue();
    const s = server(routes({
      '/api/cong-cu/cai': [{ id: 'tool-1', ma: 'TB-0012', maQr: 'TB-0012', tenLoai: 'Thước kẹp giả lập', hieuChuan: { chuaDuDieuKienDo: true, nhan: 'Quá hạn hiệu chuẩn' } }],
    }));
    render(<InspectionsTab projectId="p1" can={CAN_ALL} meId="u1" itemId={null} queue={queue} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lập phiếu kiểm tra' }));
    fireEvent.change(await screen.findByLabelText('Hoặc gõ mã tem thiết bị đo'), { target: { value: 'tb-0012' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm thiết bị' }));
    const list = await screen.findByRole('list', { name: 'Thiết bị đo trên phiếu' });
    expect(within(list).getByText('TB-0012 — Thước kẹp giả lập')).toBeTruthy();
    expect(within(list).getByText('Chưa đủ điều kiện đo (Quá hạn hiệu chuẩn)')).toBeTruthy();
    expect(screen.getByText(/PL-55, chỉ cảnh báo, vẫn lưu được phiếu/)).toBeTruthy();
    expect(s.calls.some((c) => c.url === '/api/cong-cu/cai?projectId=p1&tim=TB-0012')).toBe(true);
    fireEvent.change(screen.getByLabelText('Hoặc gõ mã tem thiết bị đo'), { target: { value: 'TB-0012' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm thiết bị' }));
    expect(await screen.findByText('Thiết bị TB-0012 đã có trong phiếu.')).toBeTruthy();
    // Máy không có BarcodeDetector: báo gõ mã, không mở máy ảnh.
    fireEvent.click(screen.getByRole('button', { name: 'Quét tem thiết bị đo' }));
    expect(await screen.findByText('Máy này không đọc được mã QR bằng máy ảnh. Gõ mã in dưới tem.')).toBeTruthy();
  });

  it('danh sách lọc theo kết quả chung; chi tiết phiếu không đạt: cảnh báo của phiếu, nút Mở NCR điền sẵn, gửi đúng nguồn', async () => {
    const detail = {
      ...HEADER({ ketQuaChung: 'KHONG_DAT', canhBao: ['PL-77 (cảnh báo, chưa đối chiếu): chưa có chấp thuận điểm dừng của tư vấn giám sát cho "Nghiệm thu cốp pha" tại "Trụ T3 — đợt 1".'] }),
      tenMau: TPL.ten, maMau: TPL.ma, suaDuoc: false, tonTaiTuMo: null, goiYMoNcr: true,
      ncrDienSan: { nguon: 'KIEM_TRA_CHAT_LUONG', nguonId: 'k1', nguonSo: 'KTCL-0001', hangMucId: 'n1', dongBoqKey: null, viTri: 'Trụ T3 — đợt 1', anhIds: [], moTa: 'Mục 1: Đường kính, số lượng thanh' },
      ketQua: [{ id: 'r1', mucId: 'm1', thuTu: 0, nhomCon: null, noiDung: 'Đường kính, số lượng thanh', batBuocAnh: true, ketQua: 'KHONG_DAT', ghiChu: null, anhIds: ['a1'] }],
    };
    const s = server(routes({ '/api/chat-luong/kiem-tra/k1': detail, 'POST /api/du-an/p1/chat-luong/ncr': { id: 'nc1', so: 'NCR-0001' } }));
    render(<InspectionsTab projectId="p1" can={CAN_ALL} meId="u1" itemId="k1" queue={newQueue()} />);
    expect(await screen.findByText(/PL-77 \(cảnh báo, chưa đối chiếu\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mở NCR' }));
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByLabelText(/Tiêu đề/) as HTMLInputElement).value).toBe('Không đạt kiểm tra chất lượng — KTCL-0001');
    expect((within(dialog).getByLabelText(/Mô tả/) as HTMLTextAreaElement).value).toBe('Mục 1: Đường kính, số lượng thanh');
    fireEvent.change(within(dialog).getByLabelText('Mức độ'), { target: { value: 'NGHIEM_TRONG' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mở NCR' }));
    expect(await screen.findByText('Đã mở NCR NCR-0001.')).toBeTruthy();
    expect(bodyOf(s, 'POST /api/du-an/p1/chat-luong/ncr')).toMatchObject({
      viTri: 'Trụ T3 — đợt 1', hangMucId: 'n1', mucDo: 'NGHIEM_TRONG', nguon: { loai: 'KIEM_TRA_CHAT_LUONG', id: 'k1' }, nguonPhatHien: 'KIEM_TRA_NOI_BO', nguoiXuLyId: 'u1',
    });
  });

  it('người chỉ có quyền xem: không có nút lập phiếu; danh sách có bộ lọc, phiếu đạt hiện nhãn', async () => {
    server(routes({ '/api/du-an/p1/chat-luong/kiem-tra': [HEADER(), HEADER({ id: 'k3', so: 'KTCL-0003', ketQuaChung: 'KHONG_DAT' })] }));
    render(<InspectionsTab projectId="p1" can={(p) => p === 'CHAT_LUONG_XEM'} meId="u1" itemId={null} queue={newQueue()} />);
    expect(await screen.findByText('KTCL-0003')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Lập phiếu kiểm tra' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Lọc kết quả'), { target: { value: 'KHONG_DAT' } });
    expect(screen.queryByText('KTCL-0001')).toBeNull();
    expect(screen.getByText('KTCL-0003')).toBeTruthy();
  });

  it('TC M31 số 15 (điện thoại 390px): phiếu kiểm tra dạng thẻ gọn, không có bảng; trang Chất lượng có thẻ Phiếu kiểm tra, Thí nghiệm', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    server(routes());
    render(<QualityPage projectId="p1" tab="kiem-tra" />);
    const card = await screen.findByRole('article', { name: 'Phiếu KTCL-0001' });
    expect(card.closest('.ui-ds-the')).not.toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('link', { name: 'Phiếu kiểm tra' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Thí nghiệm' })).toBeTruthy();
  });
});

describe('M31-6: màn hình Thí nghiệm', () => {
  const RESULT = (over: Partial<TestResultRow> = {}): TestResultRow => ({
    id: 'r7', tuoiNgay: 7, motLan: false, ngayDuKien: '2020-01-08', ngayCoKetQua: null, giaTri: null, kieuSoSanh: null, yeuCauToiThieu: null, yeuCauToiDa: null, goiYCuaMay: 'KHONG_SO',
    ketLuan: null, soPhieuKetQua: null, tepId: null, daBiDinhChinh: false, lyDoDinhChinh: null, thayChoId: null, suaDuoc: true, ...over,
  });
  const SAMPLE = (results: TestResultRow[], over: Partial<QualityTestView> = {}): QualityTestView => ({
    id: 's1', duAnId: 'p1', so: 'TN-0001', hangMucId: 'n1', mucKeHoachId: null, loaiThiNghiemId: 'tt1', soHieuMau: 'BT-T3-01', ngayLayMau: '2020-01-01', viTriLayMau: 'Trụ T3',
    lyTrinh: null, khoiLuongDaiDien: null, donViKhoiLuong: null, hoSoVatLieuId: null, phongThiNghiemId: null, phongThiNghiemHienTruong: true, nguoiLayMau: null, tvgsChungKien: false,
    tenTvgs: null, trangThai: 'DA_GUI', ghiChu: null, lyDoHuy: null, ghiChuCongThuc: 'Công thức đánh giá theo tiêu chuẩn: chưa đối chiếu (PL-78). Máy chỉ so giá trị với yêu cầu thiết kế do người nhập.',
    duocKetLuan: true, goiYMoNcr: false, ncrDienSan: null, goiYTraHang: false, ketQua: results, ...over,
  });
  const TYPES = [{ id: 'tt1', ma: 'BT-NEN', ten: 'Nén mẫu bê tông giả lập', donViKetQua: 'MPa', cacTuoi: [7, 28], soMauMotTo: 3, dangDung: true }];
  const testRoutes = (extra: Record<string, unknown> = {}) => routes({ '/api/chat-luong/loai-thi-nghiem': TYPES, ...extra });

  it('danh sách mẫu: các tuổi với ngày dự kiến và màu (quá hạn, có kết quả); lập mẫu xem trước dòng theo tuổi và gửi đúng phòng thí nghiệm hiện trường', async () => {
    const s = server(testRoutes({
      '/api/du-an/p1/chat-luong/thi-nghiem': [SAMPLE([RESULT(), RESULT({ id: 'r28', tuoiNgay: 28, ngayDuKien: '2020-01-29', ketLuan: 'DAT', suaDuoc: false })])],
      '/api/doi-tac': [{ id: 'lab1', code: 'PTN-01', name: 'Phòng thí nghiệm giả lập' }],
      'POST /api/du-an/p1/chat-luong/thi-nghiem': { id: 's2' },
    }));
    render(<TestsTab projectId="p1" can={CAN_ALL} meId="u1" itemId={null} />);
    expect(await screen.findByText('7 ngày · 08/01/2020 · Quá hạn')).toBeTruthy();
    expect(screen.getByText('28 ngày · 29/01/2020 · Có kết quả')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lập mẫu thí nghiệm' }));
    const date = await screen.findByLabelText(/Ngày lấy mẫu/);
    fireEvent.change(date, { target: { value: '2026-12-28' } });
    expect(screen.getByText(/Sẽ sinh 2 dòng kết quả: 7 ngày \(04\/01\/2027\), 28 ngày \(25\/01\/2027\)/)).toBeTruthy();
    expect(within(screen.getByLabelText('Mục kế hoạch')).getByText('Lấy mẫu bê tông trụ')).toBeTruthy();
    expect(within(screen.getByLabelText('Mục kế hoạch')).queryByText('Kiểm tra cốt thép trụ')).toBeNull();
    fireEvent.change(screen.getByLabelText(/Số hiệu mẫu/), { target: { value: 'BT-T3-02' } });
    fireEvent.change(screen.getByLabelText(/Vị trí lấy mẫu/), { target: { value: 'Trụ T3 đợt 2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập mẫu' }));
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/chat-luong/thi-nghiem/s2'));
    expect(bodyOf(s, 'POST /api/du-an/p1/chat-luong/thi-nghiem')).toMatchObject({
      loaiThiNghiemId: 'tt1', soHieuMau: 'BT-T3-02', ngayLayMau: '2026-12-28', viTriLayMau: 'Trụ T3 đợt 2', phongThiNghiemHienTruong: true, phongThiNghiemId: null, tvgsChungKien: false,
    });
  });

  it('chi tiết: dòng PL-78; nhập kết quả gửi giá trị và yêu cầu theo kiểu so sánh; kết luận bắt buộc chọn tệp phiếu kết quả', async () => {
    const s = server(testRoutes({
      '/api/chat-luong/thi-nghiem/s1': SAMPLE([RESULT({ giaTri: '25.4', kieuSoSanh: '>=', yeuCauToiThieu: '30', goiYCuaMay: 'KHONG_DAT' }), RESULT({ id: 'r28', tuoiNgay: 28, ngayDuKien: '2099-01-01' })]),
      'PUT /api/chat-luong/thi-nghiem-ket-qua/r28': SAMPLE([]),
      'POST /api/chat-luong/thi-nghiem-ket-qua/r7/ket-luan': SAMPLE([]),
      '/api/tep': [{ id: 'f1', fileName: 'phieu-ket-qua.pdf' }],
    }));
    render(<TestsTab projectId="p1" can={CAN_ALL} meId="u1" itemId="s1" />);
    expect(await screen.findByText(/Công thức đánh giá theo tiêu chuẩn: chưa đối chiếu \(PL-78\)/)).toBeTruthy();
    expect(screen.getByText('25,4 MPa')).toBeTruthy();
    expect(screen.getByText('≥ 30')).toBeTruthy();
    // Dòng 28 ngày chưa có giá trị: chỉ nhập, chưa kết luận được.
    const buttons = screen.getAllByRole('button', { name: 'Nhập kết quả' });
    expect(screen.getAllByRole('button', { name: 'Kết luận' })).toHaveLength(1);
    fireEvent.click(buttons[1]);
    let dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Giá trị'), { target: { value: '31,2' } });
    fireEvent.change(within(dialog).getByLabelText('Kiểu so sánh với yêu cầu thiết kế'), { target: { value: 'TRONG_KHOANG' } });
    fireEvent.change(within(dialog).getByLabelText('Yêu cầu tối thiểu'), { target: { value: '30' } });
    fireEvent.change(within(dialog).getByLabelText('Yêu cầu tối đa'), { target: { value: '40' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(bodyOf(s, 'PUT /api/chat-luong/thi-nghiem-ket-qua/r28')).toEqual({ giaTri: '31.2', ngayCoKetQua: null, kieuSoSanh: 'TRONG_KHOANG', yeuCauToiThieu: '30', yeuCauToiDa: '40', soPhieuKetQua: null }));

    fireEvent.click(await screen.findByRole('button', { name: 'Kết luận' }));
    dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByLabelText('Kết luận') as HTMLSelectElement).value).toBe('KHONG_DAT');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi kết luận' }));
    expect(await within(dialog).findByText(/Kết luận phải chọn tệp phiếu kết quả/)).toBeTruthy();
    expect(writes(s).filter((w) => w.includes('ket-luan'))).toEqual([]);
    await within(dialog).findByRole('option', { name: 'phieu-ket-qua.pdf' });
    fireEvent.change(within(dialog).getByLabelText(/Tệp phiếu kết quả/), { target: { value: 'f1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi kết luận' }));
    await waitFor(() => expect(bodyOf(s, 'POST /api/chat-luong/thi-nghiem-ket-qua/r7/ket-luan')).toEqual({ ketLuan: 'KHONG_DAT', tepId: 'f1', soPhieuKetQua: null }));
  });

  it('kết luận rồi: dòng cũ gạch khi đã đính chính; đính chính bắt lý do; không đạt có nút Mở NCR nguồn thí nghiệm và gợi ý trả hàng; người không có quyền kết luận không thấy nút', async () => {
    const results = [
      RESULT({ giaTri: '25', ketLuan: 'KHONG_DAT', suaDuoc: false, daBiDinhChinh: true }),
      RESULT({ id: 'r7b', giaTri: '26', ketLuan: 'KHONG_DAT', suaDuoc: false, thayChoId: 'r7', lyDoDinhChinh: 'Nhập nhầm số' }),
    ];
    const sample = SAMPLE(results, { goiYMoNcr: true, goiYTraHang: true, ncrDienSan: { nguon: 'THI_NGHIEM', nguonId: 's1', nguonSo: 'TN-0001', hangMucId: 'n1', viTri: 'Trụ T3' } });
    const s = server(testRoutes({
      '/api/chat-luong/thi-nghiem/s1': sample,
      'POST /api/chat-luong/thi-nghiem-ket-qua/r7b/dinh-chinh': sample,
      'POST /api/du-an/p1/chat-luong/ncr': { id: 'nc2', so: 'NCR-0002' },
    }));
    const { unmount } = render(<TestsTab projectId="p1" can={CAN_ALL} meId="u1" itemId="s1" />);
    expect(await screen.findByText('Đính chính: Nhập nhầm số')).toBeTruthy();
    expect(screen.getByText('25 MPa').tagName).toBe('S');
    expect(screen.getByText(/hồ sơ vật liệu đã nhận "không đạt"/)).toBeTruthy();
    const corrections = screen.getAllByRole('button', { name: 'Đính chính' });
    expect(corrections).toHaveLength(1);
    fireEvent.click(corrections[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Giá trị'), { target: { value: '27' } });
    fireEvent.change(within(dialog).getByLabelText(/Lý do đính chính/), { target: { value: 'Phòng thí nghiệm sửa phiếu' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(bodyOf(s, 'POST /api/chat-luong/thi-nghiem-ket-qua/r7b/dinh-chinh')).toMatchObject({ giaTri: '27', lyDo: 'Phòng thí nghiệm sửa phiếu' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Mở NCR' }));
    const ncr = await screen.findByRole('dialog');
    expect((within(ncr).getByLabelText(/Tiêu đề/) as HTMLInputElement).value).toBe('Thí nghiệm không đạt — TN-0001');
    fireEvent.click(within(ncr).getByRole('button', { name: 'Mở NCR' }));
    expect(await screen.findByText('Đã mở NCR NCR-0002.')).toBeTruthy();
    expect(bodyOf(s, 'POST /api/du-an/p1/chat-luong/ncr')).toMatchObject({ nguon: { loai: 'THI_NGHIEM', id: 's1' }, nguonPhatHien: 'THI_NGHIEM', viTri: 'Trụ T3', hangMucId: 'n1' });
    unmount();

    server(testRoutes({ '/api/chat-luong/thi-nghiem/s1': { ...sample, duocKetLuan: false } }));
    render(<TestsTab projectId="p1" can={(p) => p === 'CHAT_LUONG_XEM'} meId="u1" itemId="s1" />);
    expect(await screen.findByText('Đính chính: Nhập nhầm số')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Đính chính' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mở NCR' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hủy mẫu' })).toBeNull();
  });

  it('TC M31 số 15 (điện thoại 390px): danh sách mẫu thí nghiệm dạng thẻ gọn, không có bảng', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    server(testRoutes({ '/api/du-an/p1/chat-luong/thi-nghiem': [SAMPLE([RESULT()])] }));
    render(<TestsTab projectId="p1" can={CAN_ALL} meId="u1" itemId={null} />);
    const card = await screen.findByRole('article', { name: 'Mẫu TN-0001' });
    expect(card.closest('.ui-ds-the')).not.toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
