// M21-10c (docs/54 mục 3.1, 4.5, 6.3; docs/60 mục 18; kiểm thử M21 số 12 phần giao diện): định mức hao phí ghi đè theo dòng BOQ của hợp đồng
// trong thẻ Gắn dòng BOQ — lập (tay hoặc từ bộ tham khảo đã duyệt của loại công việc đã gắn), sửa nháp, trình – duyệt – trả lại – hủy,
// nhập Excel theo mã dòng BOQ (đọc thử rồi ghi). Người lập, người trình không tự duyệt (IAM-02). Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  boqNormPayload, hasApprovedBoqNorm, hasOpenBoqNorm, type BoqLinkList, type NormDraft, type NormView, type ReferenceSetFull,
} from '../../app/web/src/output/catalog-model';
import { ProductivityCatalogPage } from '../../app/web/src/pages/ProductivityCatalogPage';
import { mockServer } from './helpers';

const CHIEF = { id: 'u-cht', hoTen: 'Chỉ huy trưởng giả lập', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['NANG_SUAT_SUA', 'DU_AN_XEM'] }], quyenCapRieng: [] };
const PM = { id: 'u-gdda', hoTen: 'Giám đốc dự án giả lập', vaiTro: [{ vaiTro: 'GIAM_DOC_DU_AN', duAnId: 'p1', quyen: ['NANG_SUAT_DUYET', 'DU_AN_XEM'] }], quyenCapRieng: [] };
const VIEWER = { id: 'u-xem', hoTen: 'Người xem giả lập', vaiTro: [{ vaiTro: 'THU_KHO', duAnId: 'p1', quyen: ['DU_AN_XEM'] }], quyenCapRieng: [] };

const WT1 = 'a0000000-0000-4000-8000-000000000002';
const L1 = 'b0000000-0000-4000-8000-000000000001';
const L2 = 'b0000000-0000-4000-8000-000000000002';
const L3 = 'b0000000-0000-4000-8000-000000000003';

const TYPES = [
  { id: WT1, ma: 'NEN-01', ten: 'Đắp nền giả lập', chaId: null, cap: 1, laNhom: false, nhomId: null, nhomMa: null, nhomTen: null, donViChuan: 'm3', thuTu: 1, trangThai: 'DANG_DUNG', ghiChu: null },
];
const linked = { id: 'g1', loaiCongViecId: WT1, maLoaiCongViec: 'NEN-01', tenLoaiCongViec: 'Đắp nền giả lập', donViChuan: 'm3', heSoQuyDoi: '100.000000', ghiChu: null };
const boqList: BoqLinkList = {
  hopDongId: 'c1', phienBanId: 'v1',
  dong: [
    { dongBoqKey: L1, maDong: 'B-01', noiDung: 'Đắp nền K95 giả lập', donViDong: '100m3', hangMucId: null, daGan: linked, goiY: null },
    { dongBoqKey: L2, maDong: 'B-02', noiDung: 'Đắp nền K98 giả lập', donViDong: 'm3', hangMucId: null, daGan: { ...linked, id: 'g2', heSoQuyDoi: '1.000000' }, goiY: null },
    { dongBoqKey: L3, maDong: 'B-03', noiDung: 'Rãnh giả lập', donViDong: 'm', hangMucId: null, daGan: null, goiY: null },
  ],
};

const norm = (o: Partial<NormView>): NormView => ({
  id: 'n1', phamVi: 'DONG_BOQ', duAnId: 'p1', hopDongId: 'c1', dongBoqKey: L1, loaiCongViecId: WT1, maLoaiCongViec: 'NEN-01', tenLoaiCongViec: 'Đắp nền giả lập', donViChuan: 'm3',
  phienBan: 1, trangThai: 'DA_DUYET', dangHieuLuc: true, tuNgay: '2026-11-01', haoPhiNhanCong: '0.700000', may: [],
  nguon: 'NHAP_TAY', maBoThamKhao: null, ghiChuNguon: 'Nhập tay', lyDo: null, ghiChu: null, nguoiLapId: 'u-cht', tenNguoiLap: 'Chỉ huy trưởng giả lập', nguoiTrinhId: 'u-cht', tenNguoiTrinh: 'Chỉ huy trưởng giả lập',
  nguoiDuyetId: 'u-gd', tenNguoiDuyet: 'Giám đốc giả lập', duyetLuc: '2026-11-02T03:00:00.000Z', lyDoTraLai: null, lyDoHuy: null, ...o,
});
const approvedSet: ReferenceSetFull = {
  id: 's1', ma: 'TK-2026-0001', loaiCongViecId: WT1, duAnNguonId: 'p9', hangMucId: null, tuNgay: '2026-10-01', denNgay: '2026-10-20', thangGia: '2026-10', trangThai: 'DA_DUYET',
  dieuKien: 'Đất cấp II giả lập', coToThauPhu: false, nhanToThauPhu: null, nguoiLapId: 'u-x', nguoiTrinhId: 'u-x', nguoiDuyetId: 'u-gd', duyetLuc: '2026-10-25T03:00:00.000Z', lyDoTraLai: null, lyDoNgung: null,
  giaTri: [
    { loai: 'GIO_CONG_TREN_DV', loaiMay: null, vatTuId: null, haoPhi: '0.650000', donGia: null, khoiLuongCanCu: '2000.0000', soNgayCoSoLieu: 15, soNgayBiLoai: 0 },
    { loai: 'GIO_MAY_TREN_DV', loaiMay: 'MAY_LU', vatTuId: null, haoPhi: '0.030000', donGia: null, khoiLuongCanCu: '2000.0000', soNgayCoSoLieu: 15, soNgayBiLoai: 0 },
  ],
  ngayBiLoai: [],
};

const bodyOf = (calls: { method: string; url: string; body: unknown }[], method: string, url: string) => {
  const c = calls.find((x) => x.method === method && x.url === url);
  return c ? JSON.parse(String(c.body)) : undefined;
};

const baseRoutes = (me: unknown, norms: NormView[], extra: Record<string, unknown> = {}) => ({
  '/api/toi': me, '/api/loai-cong-viec': TYPES, '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án giả lập' }],
  '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01', title: 'Hợp đồng giả lập', direction: 'NHAN_THAU' }],
  '/api/hop-dong/c1/boq-loai-cong-viec': boqList,
  '/api/hop-dong/c1/dinh-muc-hao-phi': { hopDongId: 'c1', ngay: '2026-12-03', phienBan: norms },
  '/api/bo-tham-khao': [approvedSet], '/api/cau-hinh-may-thi-cong': { danhMucLoaiMay: ['MAY_DAO', 'MAY_LU'] },
  ...extra,
});

async function openOverrides() {
  render(<ProductivityCatalogPage tab="gan-boq" id={null} />);
  await screen.findByRole('option', { name: 'DA-GL-01 Dự án giả lập' });
  fireEvent.change(screen.getByLabelText('Dự án'), { target: { value: 'p1' } });
  await screen.findByRole('option', { name: 'HĐ-GL-01 — Hợp đồng giả lập' });
  fireEvent.change(screen.getByLabelText('Hợp đồng'), { target: { value: 'c1' } });
  await screen.findByRole('table', { name: 'Dòng BOQ và loại công việc' });
  fireEvent.click(screen.getByText('Định mức ghi đè theo dòng BOQ của hợp đồng'));
  // Danh sách rỗng thì bảng hiện dòng "Chưa có phiên bản định mức nào." thay cho bảng.
  await waitFor(() => expect(screen.queryByRole('table', { name: 'Định mức ghi đè theo dòng BOQ' }) ?? screen.queryByText('Chưa có phiên bản định mức nào.')).toBeTruthy());
  return screen.queryByRole('table', { name: 'Định mức ghi đè theo dòng BOQ' }) as HTMLElement;
}

beforeEach(() => {
  setToken('tok');
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M21-10c: hàm thuần', () => {
  const draft: NormDraft = { loaiCongViecId: '', tuNgay: '2026-12-05', haoPhiNhanCong: '0,75', may: [{ loaiMay: 'MAY_LU', donVi: 'CA', haoPhi: '0,004' }], nguon: 'NHAP_TAY', maBoThamKhao: '', lyDo: '', ghiChu: '' };

  it('thân lập ghi đè có dongBoqKey, không có loaiCongViecId; chưa chọn dòng hoặc thiếu lý do điều chỉnh thì không gửi', () => {
    expect(boqNormPayload(draft, '', { creating: true, needsReason: false })).toEqual({ body: null, errors: ['Phải chọn dòng BOQ.'] });
    expect(boqNormPayload(draft, L1, { creating: true, needsReason: true }).errors).toEqual(['Phiên bản điều chỉnh (đã có bản duyệt) phải ghi lý do.']);
    const ok = boqNormPayload({ ...draft, lyDo: 'Đất yếu giả lập' }, L1, { creating: true, needsReason: true });
    expect(ok.body).toEqual({ dongBoqKey: L1, tuNgay: '2026-12-05', haoPhiNhanCong: '0.75', may: [{ loaiMay: 'MAY_LU', donVi: 'CA', haoPhi: '0.004' }], nguon: 'NHAP_TAY', maBoThamKhao: null, lyDo: 'Đất yếu giả lập', ghiChu: null });
    expect(ok.body).not.toHaveProperty('loaiCongViecId');
    // Sửa nháp: không gửi dongBoqKey (dòng BOQ không đổi được).
    expect(boqNormPayload(draft, L1, { creating: false, needsReason: false }).body).not.toHaveProperty('dongBoqKey');
  });

  it('bản duyệt, bản đang mở được xét theo từng dòng BOQ', () => {
    const list = [norm({}), norm({ id: 'n2', dongBoqKey: L2, trangThai: 'CHO_DUYET' }), norm({ id: 'n3', dongBoqKey: L3, trangThai: 'HUY' })];
    expect([L1, L2, L3].map((k) => hasApprovedBoqNorm(list, k))).toEqual([true, false, false]);
    expect([L1, L2, L3].map((k) => hasOpenBoqNorm(list, k))).toEqual([false, true, false]);
  });
});

describe('M21-10c: định mức ghi đè trong thẻ Gắn dòng BOQ', () => {
  it('lập ghi đè từ bộ tham khảo đã duyệt của loại công việc đã gắn; dòng đã có bản duyệt bắt buộc lý do; dòng đang có bản mở không chọn được', async () => {
    const s = mockServer(baseRoutes(CHIEF, [norm({}), norm({ id: 'n2', dongBoqKey: L2, trangThai: 'NHAP', dangHieuLuc: false, nguoiTrinhId: null })], {
      'POST /api/hop-dong/c1/dinh-muc-hao-phi': norm({ id: 'n9', phienBan: 2, trangThai: 'NHAP', dangHieuLuc: false }),
    }));
    const table = await openOverrides();
    expect(within(table).getByText('B-01')).toBeTruthy();
    expect(within(table).getByText('Đang hiệu lực')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lập định mức ghi đè' }));
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByRole('option', { name: /^B-02 .*đang có bản nháp\/chờ duyệt/ }) as HTMLOptionElement).disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu nháp' }));
    expect(await within(dialog).findByText(/Phải chọn dòng BOQ\./)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/^Dòng BOQ/), { target: { value: L1 } });
    expect(within(dialog).getByText(/Loại công việc đã gắn: NEN-01 Đắp nền giả lập — hao phí ghi trên một m3 \(hệ số quy đổi 100\)/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Nguồn số liệu'), { target: { value: 'BO_THAM_KHAO' } });
    fireEvent.change(await within(dialog).findByLabelText('Bộ số liệu tham khảo'), { target: { value: 'TK-2026-0001' } });
    expect((within(dialog).getByLabelText(/^Giờ công\/đv/) as HTMLInputElement).value).toBe('0,65');
    expect((within(dialog).getByLabelText('Hao phí máy dòng 1') as HTMLInputElement).value).toBe('0,03');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu nháp' }));
    expect(await within(dialog).findByText('Phiên bản điều chỉnh (đã có bản duyệt) phải ghi lý do.')).toBeTruthy();
    expect(s.calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.change(within(dialog).getByLabelText(/^Lý do điều chỉnh/), { target: { value: 'Nền đất yếu đoạn giả lập' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu nháp' }));
    await waitFor(() => expect(bodyOf(s.calls, 'POST', '/api/hop-dong/c1/dinh-muc-hao-phi')).toEqual({
      dongBoqKey: L1, tuNgay: expect.any(String), haoPhiNhanCong: '0.65', may: [{ loaiMay: 'MAY_LU', donVi: 'GIO_MAY', haoPhi: '0.03' }], nguon: 'BO_THAM_KHAO', maBoThamKhao: 'TK-2026-0001', lyDo: 'Nền đất yếu đoạn giả lập', ghiChu: null,
    }));
    // Không gọi API định mức theo loại công việc.
    expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/dinh-muc-hao-phi')).toBe(false);
  });

  it('dòng chưa gắn loại công việc: có lời nhắc, vẫn lập được ghi đè nhập tay', async () => {
    const s = mockServer(baseRoutes(CHIEF, [], { 'POST /api/hop-dong/c1/dinh-muc-hao-phi': norm({ id: 'n9', dongBoqKey: L3, trangThai: 'NHAP', dangHieuLuc: false }) }));
    await openOverrides();
    fireEvent.click(screen.getByRole('button', { name: 'Lập định mức ghi đè' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Dòng BOQ/), { target: { value: L3 } });
    expect(within(dialog).getByText(/Dòng BOQ này chưa gắn loại công việc/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/^Giờ công\/đv/), { target: { value: '0,2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu nháp' }));
    await waitFor(() => expect(bodyOf(s.calls, 'POST', '/api/hop-dong/c1/dinh-muc-hao-phi')).toMatchObject({ dongBoqKey: L3, haoPhiNhanCong: '0.2', nguon: 'NHAP_TAY', lyDo: null }));
  });

  it('bản nháp: sửa (PUT không đổi dòng) và trình duyệt; người chỉ xem không có nút lập, nhập Excel', async () => {
    const draft = norm({ id: 'n5', phienBan: 1, trangThai: 'NHAP', dangHieuLuc: false, nguoiTrinhId: null, tenNguoiTrinh: null, nguoiDuyetId: null, tenNguoiDuyet: null, duyetLuc: null });
    const s = mockServer(baseRoutes(CHIEF, [draft], { 'PUT /api/dinh-muc-hao-phi/n5': draft, 'POST /api/dinh-muc-hao-phi/n5/trinh-duyet': { ...draft, trangThai: 'CHO_DUYET' } }));
    const table = await openOverrides();
    fireEvent.click(within(table).getByRole('button', { name: 'Xem' }));
    expect(await screen.findByText(/Dòng B-01 — Đắp nền K95 giả lập \(100m3\) — phiên bản 1/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sửa nháp' }));
    const dialog = await screen.findByRole('dialog', { name: /Sửa nháp định mức B-01 — phiên bản 1/ });
    expect(within(dialog).queryByLabelText(/^Dòng BOQ/)).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/^Giờ công\/đv/), { target: { value: '0,72' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu nháp' }));
    await waitFor(() => expect(bodyOf(s.calls, 'PUT', '/api/dinh-muc-hao-phi/n5')).toMatchObject({ haoPhiNhanCong: '0.72' }));
    expect(bodyOf(s.calls, 'PUT', '/api/dinh-muc-hao-phi/n5')).not.toHaveProperty('dongBoqKey');
    fireEvent.click(await screen.findByRole('button', { name: 'Trình duyệt' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/dinh-muc-hao-phi/n5/trinh-duyet')).toBe(true));
  });

  it('người chỉ có quyền xem dự án: thấy bảng ghi đè nhưng không có nút lập, nhập Excel', async () => {
    mockServer(baseRoutes(VIEWER, [norm({})]));
    await openOverrides();
    expect(screen.queryByRole('button', { name: 'Lập định mức ghi đè' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Nhập Excel theo mã dòng BOQ' })).toBeNull();
  });

  it('kiểm thử 12: người trình không tự duyệt; người duyệt khác duyệt hoặc trả lại có lý do', async () => {
    const pending = norm({ id: 'n7', trangThai: 'CHO_DUYET', dangHieuLuc: false, nguoiLapId: 'u-gdda', nguoiTrinhId: 'u-gdda', nguoiDuyetId: null, duyetLuc: null });
    mockServer(baseRoutes(PM, [pending]));
    let table = await openOverrides();
    fireEvent.click(within(table).getByRole('button', { name: 'Xem' }));
    expect(await screen.findByText('Người lập, người trình không tự duyệt.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Duyệt' })).toBeNull();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();

    const other = { ...PM, id: 'u-gdda2' };
    const s = mockServer(baseRoutes(other, [pending], {
      'POST /api/dinh-muc-hao-phi/n7/tra-lai': { ...pending, trangThai: 'NHAP', lyDoTraLai: 'Thiếu căn cứ giả lập' },
      'POST /api/dinh-muc-hao-phi/n7/duyet': { ...pending, trangThai: 'DA_DUYET' },
    }));
    table = await openOverrides();
    fireEvent.click(within(table).getByRole('button', { name: 'Xem' }));
    expect(await screen.findByRole('button', { name: 'Duyệt' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Trả lại' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));
    expect(await within(dialog).findByText('Phải ghi lý do.')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/^Lý do trả lại/), { target: { value: 'Thiếu căn cứ giả lập' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(bodyOf(s.calls, 'POST', '/api/dinh-muc-hao-phi/n7/tra-lai')).toEqual({ lyDo: 'Thiếu căn cứ giả lập' }));
  });

  it('nhập Excel theo mã dòng BOQ: đọc thử trước (gửi phienBanId, không ghi); không lỗi mới có nút ghi; có lỗi thì không có nút ghi', async () => {
    let withErrors = true;
    const s = mockServer(baseRoutes(CHIEF, [], {
      'POST /api/hop-dong/c1/dinh-muc-hao-phi/nhap-excel': (_init: RequestInit | undefined, url: string) => ({
        body: withErrors
          ? { hopDongId: 'c1', trangTinh: 'Định mức hao phí', soDongDoc: 2, soDinhMuc: 1, loi: ['Dòng 3: không có dòng BOQ mã "B-99" trong phiên bản hợp đồng này.'], daGhi: false, daTaoIds: [] }
          : { hopDongId: 'c1', trangTinh: 'Định mức hao phí', soDongDoc: 2, soDinhMuc: 2, loi: [], daGhi: url.includes('ghi=1'), daTaoIds: url.includes('ghi=1') ? ['x1', 'x2'] : [] },
      }),
    }));
    await openOverrides();
    fireEvent.click(screen.getByRole('button', { name: 'Nhập Excel theo mã dòng BOQ' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nhập định mức ghi đè theo dòng BOQ từ Excel' });
    fireEvent.change(within(dialog).getByLabelText('Tệp Excel định mức'), { target: { files: [new File(['x'], 'ghi-de.xlsx')] } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đọc thử' }));
    expect(await within(dialog).findByText(/không có dòng BOQ mã "B-99"/)).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Ghi các phiên bản nháp' })).toBeNull();
    withErrors = false;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đọc thử' }));
    expect(await within(dialog).findByText(/Đọc thử: 2 dòng BOQ hợp lệ từ 2 dòng/)).toBeTruthy();
    const uploads = s.calls.filter((c) => c.url.startsWith('/api/hop-dong/c1/dinh-muc-hao-phi/nhap-excel'));
    expect(uploads.every((c) => c.url.includes('phienBanId=v1') && !c.url.includes('ghi=1'))).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi các phiên bản nháp' }));
    expect(await within(dialog).findByText(/Đã tạo 2 phiên bản nháp/)).toBeTruthy();
    expect(s.calls.some((c) => c.url.startsWith('/api/hop-dong/c1/dinh-muc-hao-phi/nhap-excel') && c.url.includes('ghi=1'))).toBe(true);
    expect(s.calls.some((c) => c.url.startsWith('/api/dinh-muc-hao-phi/nhap-excel'))).toBe(false);
  });
});
