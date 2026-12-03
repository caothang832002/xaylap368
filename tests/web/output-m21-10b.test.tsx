// M21-10b (docs/54 mục 6.3; quy tắc mục 3.1, 4.5, 4.7; kiểm thử M21 số 12 phần giao diện): màn hình "Năng suất – danh mục" — loại công việc
// dạng cây, gắn dòng BOQ có gợi ý, định mức hao phí nội bộ (phiên bản, trình – duyệt, người lập không tự duyệt, nhập Excel), thư viện bộ số
// liệu tham khảo (ngày bị loại bắt buộc lý do, đơn giá che khi không có CHI_PHI_XEM). Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { visibleMenu } from '../../app/web/src/layout/menu';
import {
  applySuggestions, boqSavePayload, excludedDaysPayload, initialBoqEdits, normPayload, parentOptions, parseRateInput, rateToInput, workTypeIndentLabel,
  type BoqLinkList, type NormDraft, type NormView, type ReferenceSetDetail, type ReferenceSetFull, type WorkTypeRow,
} from '../../app/web/src/output/catalog-model';
import { ProductivityCatalogPage } from '../../app/web/src/pages/ProductivityCatalogPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const PLANNER = { id: 'u-kh', hoTen: 'Phòng kế hoạch giả lập', vaiTro: [{ vaiTro: 'PHONG_KE_HOACH', duAnId: null, quyen: ['NANG_SUAT_SUA', 'DU_AN_XEM'] }], quyenCapRieng: [] };
const CHIEF = { id: 'u-cht', hoTen: 'Chỉ huy trưởng giả lập', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['NANG_SUAT_SUA', 'DU_AN_XEM'] }], quyenCapRieng: [] };
const DIRECTOR = { id: 'u-gd', hoTen: 'Giám đốc giả lập', vaiTro: [{ vaiTro: 'BAN_GIAM_DOC', duAnId: null, quyen: ['NANG_SUAT_DUYET', 'DU_AN_XEM'] }], quyenCapRieng: [] };
const STOREKEEPER = { id: 'u-tk', hoTen: 'Thủ kho giả lập', vaiTro: [{ vaiTro: 'THU_KHO', duAnId: 'p1', quyen: ['KHO_XEM', 'DU_AN_XEM'] }], quyenCapRieng: [] };

const GROUP = 'a0000000-0000-4000-8000-000000000001';
const WT1 = 'a0000000-0000-4000-8000-000000000002';
const WT2 = 'a0000000-0000-4000-8000-000000000003';
const WT_CHILD = 'a0000000-0000-4000-8000-000000000004';
const L1 = 'b0000000-0000-4000-8000-000000000001';
const L2 = 'b0000000-0000-4000-8000-000000000002';
const L3 = 'b0000000-0000-4000-8000-000000000003';

const wtRow = (o: Partial<WorkTypeRow> & Pick<WorkTypeRow, 'id' | 'ma' | 'ten'>): WorkTypeRow => ({
  chaId: null, cap: 1, laNhom: false, nhomId: null, nhomMa: null, nhomTen: null, donViChuan: 'm3', thuTu: 1, trangThai: 'DANG_DUNG', ghiChu: null, ...o,
});
const TYPES: WorkTypeRow[] = [
  wtRow({ id: GROUP, ma: 'NEN', ten: 'Nền đường (nhóm giả lập)', laNhom: true, donViChuan: null }),
  wtRow({ id: WT1, ma: 'NEN-01', ten: 'Đắp nền giả lập', chaId: GROUP, cap: 2 }),
  wtRow({ id: WT_CHILD, ma: 'NEN-01A', ten: 'Đắp nền lớp con giả lập', chaId: WT1, cap: 3 }),
  wtRow({ id: WT2, ma: 'NEN-02', ten: 'Đào nền giả lập', chaId: GROUP, cap: 2, trangThai: 'NGUNG_DUNG' }),
];

const boqList: BoqLinkList = {
  hopDongId: 'c1', phienBanId: 'v1',
  dong: [
    { dongBoqKey: L1, maDong: 'B-01', noiDung: 'Đắp nền K95 giả lập', donViDong: '100m3', hangMucId: null, daGan: { id: 'g1', loaiCongViecId: WT1, maLoaiCongViec: 'NEN-01', tenLoaiCongViec: 'Đắp nền giả lập', donViChuan: 'm3', heSoQuyDoi: '100.000000', ghiChu: null }, goiY: null },
    { dongBoqKey: L2, maDong: 'B-02', noiDung: 'Đắp nền K98 giả lập', donViDong: 'm3', hangMucId: null, daGan: null, goiY: { loaiCongViecId: WT1, maLoaiCongViec: 'NEN-01', tenLoaiCongViec: 'Đắp nền giả lập', donViChuan: 'm3', heSoQuyDoiGoiY: '1.000000', lyDo: 'Trùng tên với dòng đã gắn', soLanDaDung: 3, khacDonViChuan: false } },
    { dongBoqKey: L3, maDong: 'B-03', noiDung: 'Rãnh giả lập', donViDong: 'm', hangMucId: null, daGan: null, goiY: null },
  ],
};

const norm = (o: Partial<NormView>): NormView => ({
  id: 'n1', phamVi: 'LOAI_CONG_VIEC', duAnId: null, hopDongId: null, dongBoqKey: null, loaiCongViecId: WT1, maLoaiCongViec: 'NEN-01', tenLoaiCongViec: 'Đắp nền giả lập', donViChuan: 'm3',
  phienBan: 1, trangThai: 'NHAP', dangHieuLuc: false, tuNgay: '2026-12-01', haoPhiNhanCong: '0.800000', may: [{ id: 'm1', loaiMay: 'MAY_DAO', donVi: 'GIO_MAY', haoPhi: '0.050000', ghiChu: null }],
  nguon: 'NHAP_TAY', maBoThamKhao: null, ghiChuNguon: 'Nhập tay', lyDo: null, ghiChu: null, nguoiLapId: 'u-kh', tenNguoiLap: 'Phòng kế hoạch giả lập', nguoiTrinhId: null, tenNguoiTrinh: null,
  nguoiDuyetId: null, tenNguoiDuyet: null, duyetLuc: null, lyDoTraLai: null, lyDoHuy: null, ...o,
});

const refSet = (o: Partial<ReferenceSetFull>): ReferenceSetFull => ({
  id: 's1', ma: 'TK-2026-0001', loaiCongViecId: WT1, duAnNguonId: 'p1', hangMucId: null, tuNgay: '2026-10-01', denNgay: '2026-10-20', thangGia: '2026-10', trangThai: 'NHAP',
  dieuKien: 'Đất cấp II giả lập', coToThauPhu: false, nhanToThauPhu: null, nguoiLapId: 'u-cht', nguoiTrinhId: null, nguoiDuyetId: null, duyetLuc: null, lyDoTraLai: null, lyDoNgung: null,
  giaTri: [
    { loai: 'GIO_CONG_TREN_DV', loaiMay: null, vatTuId: null, haoPhi: '0.900000', donGia: null, khoiLuongCanCu: '2000.0000', soNgayCoSoLieu: 15, soNgayBiLoai: 0 },
    { loai: 'DON_GIA_TRUC_TIEP', loaiMay: null, vatTuId: null, haoPhi: null, donGia: null, khoiLuongCanCu: '2000.0000', soNgayCoSoLieu: 15, soNgayBiLoai: 0 },
  ],
  ngayBiLoai: [], ...o,
});
const refDetail = (o: Partial<ReferenceSetFull>): ReferenceSetDetail => ({
  ...refSet(o),
  ngay: [
    { ngay: '2026-10-01', khoiLuongChuan: '120.0000', gioCong: '100.0000', gioCongTrenDv: '0.833333', biLoai: false, lyDo: null },
    { ngay: '2026-10-02', khoiLuongChuan: '20.0000', gioCong: '96.0000', gioCongTrenDv: '4.800000', biLoai: false, lyDo: null },
  ],
});

beforeEach(() => {
  setToken('tok');
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

const bodyOf = (calls: { method: string; url: string; body: unknown }[], method: string, url: string) => {
  const c = calls.find((x) => x.method === method && x.url.startsWith(url));
  return c ? JSON.parse(String(c.body)) : undefined;
};

describe('M21-10b: hàm thuần', () => {
  it('đọc hao phí, hệ số kiểu Việt Nam thành chuỗi dấu chấm không qua số thực; hiện lại bỏ số 0 thừa', () => {
    expect(['0,85', '0.85', '1.234,5', '1.000', '12', '0,1234567', 'abc', '', '-1'].map((t) => parseRateInput(t))).toEqual(['0.85', '0.85', '1234.5', '1000', '12', null, null, null, null]);
    expect([parseRateInput('0', false), parseRateInput('0,0', false), parseRateInput('0', true)]).toEqual([null, null, '0']);
    expect([rateToInput('100.000000'), rateToInput('0.050000'), rateToInput(null)]).toEqual(['100', '0,05', '']);
  });

  it('gắn dòng BOQ: "điền gợi ý" chỉ điền dòng chưa gắn có gợi ý; thân PUT chỉ gồm dòng đổi; hệ số sai thì không gửi gì', () => {
    const start = initialBoqEdits(boqList.dong);
    expect(start[L1]).toEqual({ loaiCongViecId: WT1, heSo: '100' });
    expect(boqSavePayload(boqList.dong, start)).toEqual({ payload: null, errors: [] });
    const { edits, filled } = applySuggestions(boqList.dong, start);
    expect(filled).toBe(1);
    expect(edits[L2]).toEqual({ loaiCongViecId: WT1, heSo: '1' });
    expect(edits[L3]).toEqual({ loaiCongViecId: '', heSo: '1' });
    const unlink = { ...edits, [L1]: { loaiCongViecId: '', heSo: '100' } };
    expect(boqSavePayload(boqList.dong, unlink).payload).toEqual({ dong: [{ dongBoqKey: L1, loaiCongViecId: null }, { dongBoqKey: L2, loaiCongViecId: WT1, heSoQuyDoi: '1' }] });
    const bad = boqSavePayload(boqList.dong, { ...edits, [L2]: { loaiCongViecId: WT1, heSo: '0' } });
    expect(bad.payload).toBeNull();
    expect(bad.errors).toEqual(['Dòng B-02: hệ số quy đổi phải là số lớn hơn 0, tối đa 6 chữ số lẻ.']);
  });

  it('kiểm thử 12 (định mức): phiên bản điều chỉnh bắt buộc lý do; nguồn bộ tham khảo phải chọn bộ; loại máy không lặp', () => {
    const d: NormDraft = { loaiCongViecId: WT1, tuNgay: '2026-12-01', haoPhiNhanCong: '0,8', may: [{ loaiMay: 'MAY_DAO', donVi: 'GIO_MAY', haoPhi: '0,05' }], nguon: 'NHAP_TAY', maBoThamKhao: '', lyDo: '', ghiChu: '' };
    expect(normPayload(d, { creating: true, needsReason: false }).body).toEqual({ loaiCongViecId: WT1, tuNgay: '2026-12-01', haoPhiNhanCong: '0.8', may: [{ loaiMay: 'MAY_DAO', donVi: 'GIO_MAY', haoPhi: '0.05' }], nguon: 'NHAP_TAY', maBoThamKhao: null, lyDo: null, ghiChu: null });
    expect(normPayload(d, { creating: true, needsReason: true }).errors).toEqual(['Phiên bản điều chỉnh (đã có bản duyệt) phải ghi lý do.']);
    const dup = normPayload({ ...d, nguon: 'BO_THAM_KHAO', may: [...d.may, { loaiMay: 'MAY_DAO', donVi: 'CA', haoPhi: '1' }] }, { creating: false, needsReason: false });
    expect(dup.body).toBeNull();
    expect(dup.errors).toEqual(['Dòng máy 2: loại máy "MAY_DAO" bị ghi lặp.', 'Nguồn từ bộ số liệu tham khảo phải chọn bộ đã duyệt.']);
    expect(normPayload({ ...d, may: [{ loaiMay: '', donVi: 'GIO_MAY', haoPhi: '' }] }, { creating: false, needsReason: false }).body).toMatchObject({ may: [] });
  });

  it('kiểm thử 12 (bộ tham khảo): ngày bị loại phải có lý do; cây không cho chọn chính nó hoặc mục con làm cha; đường dẫn', () => {
    expect(excludedDaysPayload({ '2026-10-02': '' })).toEqual({ loaiNgay: null, errors: ['Ngày 02/10/2026: loại ngày bất thường phải ghi lý do.'] });
    expect(excludedDaysPayload({ '2026-10-02': ' Mưa, máy chờ ', '2026-10-01': 'Mất điện' }).loaiNgay).toEqual([{ ngay: '2026-10-01', lyDo: 'Mất điện' }, { ngay: '2026-10-02', lyDo: 'Mưa, máy chờ' }]);
    expect(parentOptions(TYPES, WT1).map((t) => t.ma)).toEqual(['NEN', 'NEN-02']);
    expect(parseRoute('#/nang-suat/bo-tham-khao/s1')).toEqual({ page: 'nang-suat-danh-muc', tab: 'bo-tham-khao', id: 's1' });
    expect(parseRoute('#/nang-suat')).toEqual({ page: 'nang-suat-danh-muc', tab: 'loai-cong-viec', id: null });
  });

  it('mục menu chỉ hiện với người có NANG_SUAT_SUA hoặc NANG_SUAT_DUYET', () => {
    const ids = (me: object) => visibleMenu(me as never).flatMap((g) => g.items.map((i) => i.id));
    expect(ids(CHIEF)).toContain('nang-suat-danh-muc');
    expect(ids(DIRECTOR)).toContain('nang-suat-danh-muc');
    expect(ids(STOREKEEPER)).not.toContain('nang-suat-danh-muc');
  });
});

describe('M21-10b: thẻ Loại công việc', () => {
  it('cây thụt lề theo cấp; người có NANG_SUAT_SUA toàn công ty thêm được (gửi đúng thân); chỉ huy trưởng (chỉ trong dự án) chỉ xem', async () => {
    const s = mockServer({ '/api/toi': PLANNER, '/api/loai-cong-viec': TYPES, 'POST /api/loai-cong-viec': { mucMoi: TYPES[1], danhMuc: TYPES } });
    render(<ProductivityCatalogPage tab="loai-cong-viec" id={null} />);
    const table = await screen.findByRole('table', { name: 'Danh mục loại công việc' });
    const child = within(table).getByText((_, el) => el?.tagName === 'TD' && (el.textContent ?? '').includes('NEN-01A Đắp nền lớp con giả lập'));
    expect(child.textContent).toContain(workTypeIndentLabel(TYPES[2]!, 1));
    expect(workTypeIndentLabel(TYPES[2]!, 1).startsWith('\u2003\u2003N')).toBe(true);
    expect(within(table).getByRole('button', { name: 'Dùng lại' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm loại công việc' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Mã/), { target: { value: 'nen-03' } });
    fireEvent.change(within(dialog).getByLabelText(/^Tên/), { target: { value: 'Lu lèn giả lập' } });
    fireEvent.change(within(dialog).getByLabelText('Thuộc nhóm / mục cha'), { target: { value: GROUP } });
    fireEvent.change(within(dialog).getByLabelText(/^Đơn vị chuẩn/), { target: { value: 'm2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(bodyOf(s.calls, 'POST', '/api/loai-cong-viec')).toEqual({ ma: 'nen-03', ten: 'Lu lèn giả lập', chaId: GROUP, laNhom: false, donViChuan: 'm2', ghiChu: null }));
  });

  it('chỉ huy trưởng không có nút thêm, sửa, xóa', async () => {
    mockServer({ '/api/toi': CHIEF, '/api/loai-cong-viec': TYPES });
    render(<ProductivityCatalogPage tab="loai-cong-viec" id={null} />);
    await screen.findByRole('table', { name: 'Danh mục loại công việc' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Thêm loại công việc' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Sửa' })).toBeNull();
  });
});

describe('M21-10b: thẻ Gắn dòng BOQ', () => {
  it('chọn dự án, hợp đồng; điền gợi ý chỉ điền ô (chưa gửi gì); bấm Lưu mới PUT đúng dòng đổi', async () => {
    const s = mockServer({
      '/api/toi': CHIEF, '/api/loai-cong-viec': TYPES, '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án giả lập' }],
      '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01', title: 'Hợp đồng giả lập', direction: 'NHAN_THAU' }],
      '/api/hop-dong/c1/boq-loai-cong-viec': boqList, 'PUT /api/hop-dong/c1/boq-loai-cong-viec': boqList,
      '/api/hop-dong/c1/dinh-muc-hao-phi': { hopDongId: 'c1', ngay: '2026-12-03', phienBan: [] },
    });
    render(<ProductivityCatalogPage tab="gan-boq" id={null} />);
    await screen.findByRole('option', { name: 'DA-GL-01 Dự án giả lập' });
    fireEvent.change(screen.getByLabelText('Dự án'), { target: { value: 'p1' } });
    await screen.findByRole('option', { name: 'HĐ-GL-01 — Hợp đồng giả lập' });
    fireEvent.change(screen.getByLabelText('Hợp đồng'), { target: { value: 'c1' } });
    const table = await screen.findByRole('table', { name: 'Dòng BOQ và loại công việc' });
    expect(within(table).getByText(/Trùng tên với dòng đã gắn \(đã dùng 3 lần\)/)).toBeTruthy();
    expect((within(table).getByLabelText('Loại công việc của dòng B-02') as HTMLSelectElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Điền tất cả gợi ý (1)' }));
    expect((within(table).getByLabelText('Loại công việc của dòng B-02') as HTMLSelectElement).value).toBe(WT1);
    expect(s.calls.some((c) => c.method === 'PUT')).toBe(false);
    // Loại công việc ngừng dùng và nhóm không có trong ô chọn.
    expect(within(within(table).getByLabelText('Loại công việc của dòng B-03')).queryByRole('option', { name: /NEN-02/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu gắn loại công việc' }));
    await waitFor(() => expect(bodyOf(s.calls, 'PUT', '/api/hop-dong/c1/boq-loai-cong-viec')).toEqual({ dong: [{ dongBoqKey: L2, loaiCongViecId: WT1, heSoQuyDoi: '1' }] }));
  });
});

describe('M21-10b: thẻ Định mức hao phí', () => {
  it('kiểm thử 12: người lập không tự duyệt — người trình chỉ thấy dòng nhắc; người duyệt khác thấy Duyệt và gửi đúng', async () => {
    const pending = norm({ trangThai: 'CHO_DUYET', nguoiTrinhId: 'u-gd', tenNguoiTrinh: 'Giám đốc giả lập' });
    mockServer({ '/api/toi': DIRECTOR, '/api/loai-cong-viec': TYPES, '/api/dinh-muc-hao-phi': { ngay: '2026-12-03', phienBan: [pending] }, '/api/bo-tham-khao': [] });
    const { unmount } = render(<ProductivityCatalogPage tab="dinh-muc" id={null} />);
    const table = await screen.findByRole('table', { name: 'Phiên bản định mức hao phí theo loại công việc' });
    expect(within(table).getByText('0,8 /m3')).toBeTruthy();
    expect(within(table).getByText('MAY_DAO: 0,05 giờ máy')).toBeTruthy();
    fireEvent.click(within(table).getByRole('button', { name: 'Xem' }));
    expect(await screen.findByText('Người lập, người trình không tự duyệt.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Duyệt' })).toBeNull();
    unmount();
    vi.unstubAllGlobals();

    const other = { ...DIRECTOR, id: 'u-gd2' };
    const s = mockServer({ '/api/toi': other, '/api/loai-cong-viec': TYPES, '/api/dinh-muc-hao-phi': { ngay: '2026-12-03', phienBan: [pending] }, '/api/bo-tham-khao': [], 'POST /api/dinh-muc-hao-phi/n1/duyet': { ...pending, trangThai: 'DA_DUYET' } });
    render(<ProductivityCatalogPage tab="dinh-muc" id={null} />);
    fireEvent.click(within(await screen.findByRole('table', { name: 'Phiên bản định mức hao phí theo loại công việc' })).getByRole('button', { name: 'Xem' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/dinh-muc-hao-phi/n1/duyet')).toBe(true));
    // Người chỉ có quyền duyệt không có nút lập phiên bản hay nhập Excel.
    expect(screen.queryByRole('button', { name: 'Lập phiên bản định mức' })).toBeNull();
  });

  it('lập phiên bản điều chỉnh: loại đã có bản duyệt mà chưa ghi lý do thì báo lỗi, không gửi; lấy từ bộ đã duyệt điền sẵn số và ghi nguồn', async () => {
    const approved = norm({ trangThai: 'DA_DUYET', dangHieuLuc: true, nguoiDuyetId: 'u-gd' });
    const set = refSet({ trangThai: 'DA_DUYET', giaTri: [{ loai: 'GIO_CONG_TREN_DV', loaiMay: null, vatTuId: null, haoPhi: '0.900000', donGia: null, khoiLuongCanCu: '2000.0000', soNgayCoSoLieu: 15, soNgayBiLoai: 1 }, { loai: 'GIO_MAY_TREN_DV', loaiMay: 'MAY_DAO', vatTuId: null, haoPhi: '0.040000', donGia: null, khoiLuongCanCu: '2000.0000', soNgayCoSoLieu: 15, soNgayBiLoai: 1 }] });
    const s = mockServer({
      '/api/toi': PLANNER, '/api/loai-cong-viec': TYPES, '/api/dinh-muc-hao-phi': { ngay: '2026-12-03', phienBan: [approved] }, '/api/bo-tham-khao': [set],
      '/api/cau-hinh-may-thi-cong': { danhMucLoaiMay: ['MAY_DAO', 'MAY_LU'] }, 'POST /api/dinh-muc-hao-phi': norm({ id: 'n2', phienBan: 2 }),
    });
    render(<ProductivityCatalogPage tab="dinh-muc" id={null} />);
    await screen.findByRole('table', { name: 'Phiên bản định mức hao phí theo loại công việc' });
    expect(screen.getByText('Đang hiệu lực')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lập phiên bản định mức' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Loại công việc/), { target: { value: WT1 } });
    fireEvent.change(within(dialog).getByLabelText('Nguồn số liệu'), { target: { value: 'BO_THAM_KHAO' } });
    fireEvent.change(await within(dialog).findByLabelText('Bộ số liệu tham khảo'), { target: { value: 'TK-2026-0001' } });
    expect((within(dialog).getByLabelText(/^Giờ công\/đv/) as HTMLInputElement).value).toBe('0,9');
    expect((within(dialog).getByLabelText('Hao phí máy dòng 1') as HTMLInputElement).value).toBe('0,04');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu nháp' }));
    expect(await within(dialog).findByText('Phiên bản điều chỉnh (đã có bản duyệt) phải ghi lý do.')).toBeTruthy();
    expect(s.calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.change(within(dialog).getByLabelText(/^Lý do điều chỉnh/), { target: { value: 'Cập nhật theo số liệu thực tế giả lập' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu nháp' }));
    await waitFor(() => expect(bodyOf(s.calls, 'POST', '/api/dinh-muc-hao-phi')).toMatchObject({ loaiCongViecId: WT1, haoPhiNhanCong: '0.9', may: [{ loaiMay: 'MAY_DAO', donVi: 'GIO_MAY', haoPhi: '0.04' }], nguon: 'BO_THAM_KHAO', maBoThamKhao: 'TK-2026-0001', lyDo: 'Cập nhật theo số liệu thực tế giả lập' }));
  });

  it('nhập Excel: đọc thử trước (không ghi); chỉ khi không lỗi mới có nút ghi, ghi gửi ?ghi=1', async () => {
    const s = mockServer({
      '/api/toi': PLANNER, '/api/loai-cong-viec': TYPES, '/api/dinh-muc-hao-phi': { ngay: '2026-12-03', phienBan: [] }, '/api/bo-tham-khao': [],
      'POST /api/dinh-muc-hao-phi/nhap-excel': (_init: RequestInit | undefined, url: string) => ({ body: { trangTinh: 'Định mức hao phí', soDongDoc: 3, soDinhMuc: 2, loi: [], daGhi: url.includes('ghi=1'), daTaoIds: url.includes('ghi=1') ? ['x1', 'x2'] : [] } }),
    });
    render(<ProductivityCatalogPage tab="dinh-muc" id={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nhập Excel' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Tệp Excel định mức'), { target: { files: [new File(['x'], 'dinh-muc.xlsx')] } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đọc thử' }));
    expect(await within(dialog).findByText(/Đọc thử: 2 loại công việc hợp lệ từ 3 dòng/)).toBeTruthy();
    expect(s.calls.filter((c) => c.url.includes('nhap-excel')).every((c) => !c.url.includes('ghi=1'))).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi các phiên bản nháp' }));
    expect(await within(dialog).findByText(/Đã tạo 2 phiên bản nháp/)).toBeTruthy();
    expect(s.calls.some((c) => c.url.includes('nhap-excel') && c.url.includes('ghi=1'))).toBe(true);
  });
});

describe('M21-10b: thư viện bộ số liệu tham khảo', () => {
  it('kiểm thử 12: chi tiết bộ — đơn giá "không được xem" khi máy chủ trả null; loại ngày không lý do thì báo lỗi, có lý do mới gửi', async () => {
    const s = mockServer({
      '/api/toi': CHIEF, '/api/loai-cong-viec': TYPES, '/api/bo-tham-khao/s1': refDetail({}), '/api/bo-tham-khao': [refSet({})],
      'PUT /api/bo-tham-khao/s1': refSet({}),
    });
    render(<ProductivityCatalogPage tab="bo-tham-khao" id="s1" />);
    const list = await screen.findByRole('table', { name: 'Thư viện bộ số liệu tham khảo' });
    expect(within(list).getByText('NEN-01 Đắp nền giả lập')).toBeTruthy();
    const values = await screen.findByRole('table', { name: 'Số liệu của bộ TK-2026-0001' });
    expect(within(values).getByText('không được xem')).toBeTruthy();
    const days = screen.getByRole('table', { name: 'Ngày số liệu của bộ TK-2026-0001' });
    fireEvent.click(within(days).getByLabelText('Loại ngày 02/10/2026'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu và tính lại' }));
    expect(await screen.findByText('Ngày 02/10/2026: loại ngày bất thường phải ghi lý do.')).toBeTruthy();
    expect(s.calls.some((c) => c.method === 'PUT')).toBe(false);
    fireEvent.change(within(days).getByLabelText('Lý do loại ngày 02/10/2026'), { target: { value: 'Mưa, máy chờ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu và tính lại' }));
    await waitFor(() => expect(bodyOf(s.calls, 'PUT', '/api/bo-tham-khao/s1')).toEqual({ loaiNgay: [{ ngay: '2026-10-02', lyDo: 'Mưa, máy chờ' }], dieuKien: 'Đất cấp II giả lập' }));
    expect(screen.getByRole('button', { name: 'Trình duyệt' })).toBeTruthy();
  });

  it('bộ chờ duyệt: người lập không thấy nút Duyệt; người duyệt khác thấy; bộ đã duyệt không sửa, chỉ ngừng dùng có lý do', async () => {
    const pending = refSet({ trangThai: 'CHO_DUYET', nguoiTrinhId: 'u-cht' });
    mockServer({ '/api/toi': { ...CHIEF, vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['NANG_SUAT_SUA', 'NANG_SUAT_DUYET', 'DU_AN_XEM'] }] }, '/api/loai-cong-viec': TYPES, '/api/bo-tham-khao/s1': refDetail({ trangThai: 'CHO_DUYET', nguoiTrinhId: 'u-cht' }), '/api/bo-tham-khao': [pending] });
    const { unmount } = render(<ProductivityCatalogPage tab="bo-tham-khao" id="s1" />);
    expect(await screen.findByText('Người lập, người trình không tự duyệt.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Duyệt' })).toBeNull();
    unmount();
    vi.unstubAllGlobals();

    const s = mockServer({
      '/api/toi': DIRECTOR, '/api/loai-cong-viec': TYPES, '/api/bo-tham-khao/s1': refDetail({ trangThai: 'DA_DUYET', nguoiDuyetId: 'u-gd' }), '/api/bo-tham-khao': [refSet({ trangThai: 'DA_DUYET' })],
      'POST /api/bo-tham-khao/s1/ngung-dung': refSet({ trangThai: 'NGUNG_DUNG' }),
    });
    render(<ProductivityCatalogPage tab="bo-tham-khao" id="s1" />);
    expect(await screen.findByText('Bộ đã duyệt không sửa; sai thì ngừng dùng và lập bộ mới.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Lưu và tính lại' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ngừng dùng' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Lý do ngừng dùng/), { target: { value: 'Số liệu nhập sai giả lập' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(bodyOf(s.calls, 'POST', '/api/bo-tham-khao/s1/ngung-dung')).toEqual({ lyDo: 'Số liệu nhập sai giả lập' }));
  });
});
