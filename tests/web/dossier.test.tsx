// M6-3 (docs/46 mục M6): màn hình hồ sơ hoàn thành, hồ sơ vật liệu, bản vẽ. Phần giao diện của các bài bắt buộc của M6:
// PL-05 mục bắt buộc thiếu thì hồ sơ chưa đủ (hiện theo kết quả máy chủ); PL-06 thiếu chứng nhận hợp quy thì cảnh báo; PL-07 bản
// điều chỉnh chưa duyệt không phải bản hiện hành; tải gói xuất. Giao diện không tự tính, không tự quyết; nút chỉ ẩn bớt theo quyền.
// Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  currentText, drawingToForm, EMPTY_APPROVE_FORM, EMPTY_DRAWING_FORM, EMPTY_ITEM_FORM, EMPTY_LOT_FORM, EMPTY_REVISION_FORM, isDossierTab, itemToForm, lotDocText, lotToForm, ratioText, toApprovePayload, toDrawingPayload,
  toItemCreatePayload, toItemUpdatePayload, toLotPayload, toRevisionPayload, toStatusPayload,
  type DossierItem, type DossierItemDetail, type DossierTree, type Drawing, type LotDetail, type Revision,
} from '../../app/web/src/dossier/model';
import { MENU, projectOfRoute, visibleMenu } from '../../app/web/src/layout/menu';
import { CompletionTab, DossierProjectPage, DrawingsTab, LotsTab } from '../../app/web/src/pages/DossierPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (id: string, vaiTro: string, quyen: string[], duAnId: string | null = 'p1') => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId, quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const ENGINEER = role('u-kt', 'KY_THUAT_HIEN_TRUONG', ['HO_SO_HOAN_THANH_SUA', 'HO_SO_VAT_LIEU_SUA', 'BAN_VE_SUA']);
const CHIEF = role('u-cht', 'CHI_HUY_TRUONG', ['HO_SO_HOAN_THANH_SUA', 'HO_SO_VAT_LIEU_SUA', 'BAN_VE_SUA', 'BAN_VE_DUYET']);
const SUPPLY = role('u-vt', 'PHONG_VAT_TU', ['HO_SO_VAT_LIEU_SUA', 'KHO_DANH_MUC_SUA', 'KHO_XEM'], null);
const KEEPER = role('u-tk', 'THU_KHO', ['KHO_XEM']);
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const sent = (server: ReturnType<typeof mockServer>, method: string) => server.calls.filter((c) => c.method === method);
const WBS = [{ id: 'w1', code: 'CAU', name: 'Cầu chính', children: [] }];
const BASE = { '/api/du-an/p1/hang-muc': WBS, '/api/tep': [] };

const item = (ma: string, ten: string, cap: number, extra: Partial<DossierItem> = {}): DossierItem => ({
  id: `m-${ma}`, projectId: 'p1', ma, ten, mucChaId: null, cap, laNhom: false, benChiuTrachNhiem: 'NHA_THAU', ghiChuBenChiuTrachNhiem: null, batBuoc: true, trangThai: 'CHUA_CO', trangThaiDaGhi: 'CHUA_CO', lyDoKhongApDung: null,
  nguonTuGom: null, hangMucId: null, soTaiLieuTuGom: 0, soTep: 0, ghiChu: null, canhBao: null, ...extra,
});
// Số tỷ lệ cố ý "lạ" (7/9, 41%) để thấy màn hình hiện đúng số máy chủ trả, không tự tính lại từ các dòng.
const TREE: DossierTree = {
  duAnId: 'p1', daKhoiTao: true, trangThaiDoiChieu: 'CHUA-DOI-CHIEU', du: false,
  thieu: [{ id: 'm-B.1', ma: 'B.1', ten: 'Nhật ký thi công', trangThai: 'DANG_LAP' }, { id: 'm-B.2.CAU', ma: 'B.2.CAU', ten: 'Biên bản nghiệm thu — Cầu chính', trangThai: 'CHUA_CO' }],
  tong: { soMucBatBuoc: 9, soMucDu: 7, tyLePhanTram: 41 },
  theoHangMuc: [{ hangMucId: null, maHangMuc: null, tenHangMuc: 'Chung của dự án', soMucBatBuoc: 3, soMucDu: 2, tyLePhanTram: 66 }, { hangMucId: 'w1', maHangMuc: 'CAU', tenHangMuc: 'Cầu chính', soMucBatBuoc: 2, soMucDu: 0, tyLePhanTram: 0 }],
  muc: [
    item('A', 'Hợp đồng', 1, { laNhom: true, trangThai: null, trangThaiDaGhi: null, tyLe: { soMucBatBuoc: 1, soMucDu: 1, tyLePhanTram: 100 } }),
    item('A.1', 'Hợp đồng thi công và các phụ lục', 2, { mucChaId: 'm-A', trangThai: 'DU', trangThaiDaGhi: 'DU', nguonTuGom: 'HOP_DONG', soTaiLieuTuGom: 1 }),
    item('B', 'Hồ sơ quản lý chất lượng thi công', 1, { laNhom: true, trangThai: null, trangThaiDaGhi: null, tyLe: { soMucBatBuoc: 3, soMucDu: 0, tyLePhanTram: 0 } }),
    item('B.1', 'Nhật ký thi công', 2, { mucChaId: 'm-B', trangThai: 'DANG_LAP', nguonTuGom: 'NHAT_KY', soTaiLieuTuGom: 30 }),
    item('B.2.CAU', 'Biên bản nghiệm thu — Cầu chính', 2, { mucChaId: 'm-B', hangMucId: 'w1', nguonTuGom: 'BIEN_BAN_NGHIEM_THU' }),
    item('B.3', 'Hồ sơ vật liệu', 2, { mucChaId: 'm-B', trangThai: 'DU', trangThaiDaGhi: 'DU', nguonTuGom: 'CHUNG_CHI_VAT_LIEU', canhBao: 'Mục đã ghi "đủ" nhưng hiện không còn tài liệu nào (tài liệu gốc có thể đã bị hủy).' }),
    item('C', 'Tài liệu khác theo yêu cầu của chủ đầu tư', 1, { batBuoc: false }),
  ],
};
const DETAIL: DossierItemDetail = {
  ...item('B.1', 'Nhật ký thi công', 2, { mucChaId: 'm-B', trangThai: 'DANG_LAP', nguonTuGom: 'NHAT_KY', soTaiLieuTuGom: 2, soTep: 1 }),
  nguoiGhiTrangThai: null, ghiTrangThaiLuc: null, nguoiLap: 'Kỹ thuật giả lập',
  taiLieuTuGom: [{ loai: 'NHAT_KY', id: 'n1', ten: 'Nhật ký thi công ngày 01/09/2026 (ca ngày)', ngay: '2026-09-01T00:00:00.000Z' }, { loai: 'NHAT_KY', id: 'n2', ten: 'Nhật ký thi công ngày 02/09/2026 (ca ngày)', ngay: '2026-09-02T00:00:00.000Z' }],
  tep: [{ id: 'f1', tenTep: 'so-nhat-ky-quet.pdf', kichThuoc: 100, taiLenLuc: '2026-11-20T02:00:00.000Z' }],
  lichSu: [{ thaoTac: 'DINH_KEM_TEP', luc: '2026-11-20T02:00:00.000Z', nguoi: 'Kỹ thuật giả lập', ghiChu: null }],
};

const LOT: LotDetail = {
  id: 'l1', projectId: 'p1', so: 'HSVL-0001', vatTu: { id: 'vt1', ma: 'THEP-D16', ten: 'Thép D16 giả lập', donVi: 'kg', thuocDienHopQuy: true }, soLo: 'L05', nhaCungCapId: 'dt1', tenNhaCungCap: 'Nhà cung cấp thép giả lập', nhaSanXuat: 'Nhà máy thép giả lập',
  soLuong: '12500.0000', ngayNhap: '2026-09-20T00:00:00.000Z', phieuNhap: { id: 'pn1', so: 'PN-KCT-0001', ngay: '2026-09-20T00:00:00.000Z' }, bienBanNghiemThu: [{ id: 'bb1', so: 'BB-01', phienBan: 1, trangThai: 'DA_KY' }], hangMucId: 'w1',
  ketQuaThiNghiem: 'DAT', ghiChuThiNghiem: null, ghiChu: null, daHuy: false, lyDoHuy: null, trangThaiDoiChieu: 'CHUA-DOI-CHIEU',
  taiLieu: [{ loai: 'XUAT_XU', batBuoc: true, soTep: 1 }, { loai: 'CHAT_LUONG', batBuoc: true, soTep: 1 }, { loai: 'THI_NGHIEM', batBuoc: false, soTep: 0 }, { loai: 'HOP_QUY', batBuoc: true, soTep: 0 }],
  du: false, thieu: ['HOP_QUY'], canhBao: ['Vật liệu "Thép D16 giả lập" lô L05 (HSVL-0001) thuộc diện phải có chứng nhận hợp quy nhưng hồ sơ chưa có chứng nhận hợp quy (PL-06).'],
  nguoiLap: 'Kỹ thuật giả lập', lichSu: [{ thaoTac: 'LAP', luc: '2026-09-21T02:00:00.000Z', nguoi: 'Kỹ thuật giả lập', ghiChu: null }],
};
const LOT_OK: LotDetail = { ...LOT, id: 'l2', so: 'HSVL-0002', vatTu: { id: 'vt2', ma: 'CAT', ten: 'Cát vàng giả lập', donVi: 'm3', thuocDienHopQuy: false }, soLo: 'C01', phieuNhap: null, bienBanNghiemThu: [], du: true, thieu: [], canhBao: [], taiLieu: LOT.taiLieu.map((d) => (d.loai === 'HOP_QUY' ? { ...d, batBuoc: false } : d)) };
const MATERIALS = [{ id: 'vt1', ma: 'THEP-D16', ten: 'Thép D16 giả lập', donVi: 'kg', thuocDienHopQuy: true }, { id: 'vt2', ma: 'CAT', ten: 'Cát vàng giả lập', donVi: 'm3', thuocDienHopQuy: false }];
const LOT_BASE = { ...BASE, '/api/vat-tu': MATERIALS, '/api/du-an/p1/nghiem-thu/bien-ban': [{ id: 'bb1', number: 'BB-01', version: 1, status: 'DA_KY', date: '2026-10-05T00:00:00.000Z' }, { id: 'bb2', number: 'BB-02', version: 1, status: 'HUY', date: '2026-10-06T00:00:00.000Z' }], '/api/kho': [{ id: 'k1' }], '/api/kho/k1/phieu': [{ id: 'pn1', soPhieu: 'PN-KCT-0001', ngay: '2026-09-20T00:00:00.000Z' }] };

const rev = (id: string, kyHieu: string, loai: string, trangThai: string, extra: Partial<Revision> = {}): Revision => ({
  id, thuTu: 1, kyHieu, loai, trangThai, noiDungThayDoi: null, nguoiDuyet: null, vanBanDuyet: null, ngayDuyet: null, lyDoHuy: null, nguoiLapId: 'u-kt', lapLuc: '2026-08-10T02:00:00.000Z', nguoiLap: 'Kỹ thuật giả lập', nguoiGhiNhanDuyet: null, ghiNhanLuc: null,
  soTep: 1, laBanHienHanh: false, laBanHoanCongHienHanh: false, nguoiLapKhongTuDuyet: false, ...extra,
});
const REV_A = rev('r1', 'A', 'THIET_KE', 'DA_DUYET', { nguoiDuyet: 'Chủ đầu tư giả lập', vanBanDuyet: 'QĐ-01/2026 (giả lập)', ngayDuyet: '2026-08-15T00:00:00.000Z', nguoiGhiNhanDuyet: 'Chỉ huy trưởng giả lập', ghiNhanLuc: '2026-08-16T02:00:00.000Z', laBanHienHanh: true });
const REV_B = rev('r2', 'B', 'DIEU_CHINH', 'NHAP', { thuTu: 2, noiDungThayDoi: 'Tăng chiều dày bệ trụ (giả lập)' });
const DRAWING: Drawing = {
  id: 'bv1', projectId: 'p1', soHieu: 'KC-T2-01', ten: 'Kết cấu trụ T2 (giả lập)', boMon: 'Kết cấu', hangMucId: 'w1', soPhienBan: 2, banHienHanh: REV_A, banHoanCong: null, soBanChoDuyet: 1, nguoiLap: 'Kỹ thuật giả lập', phienBan: [REV_A, REV_B],
  lichSu: [{ thaoTac: 'LAP', luc: '2026-08-10T02:00:00.000Z', nguoi: 'Kỹ thuật giả lập', ghiChu: null }, { thaoTac: 'DUYET_PHIEN_BAN', luc: '2026-08-16T02:00:00.000Z', nguoi: 'Chỉ huy trưởng giả lập', ghiChu: 'A: Chủ đầu tư giả lập, QĐ-01/2026 (giả lập)' }],
};
const header = (d: Drawing) => ({ ...d, phienBan: undefined, lichSu: undefined, nguoiLap: undefined });

beforeEach(() => {
  setToken('token-thu');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M6-3: hàm thuần, đường dẫn, menu', () => {
  it('mục hồ sơ: thêm mục phải có mã hợp lệ và tên; nhóm không gửi nguồn tự gom, hạng mục; "không áp dụng" phải có lý do; chữ tỷ lệ theo số máy chủ trả', () => {
    expect(() => toItemCreatePayload(EMPTY_ITEM_FORM)).toThrow('Cần ghi mã mục.');
    expect(() => toItemCreatePayload({ ...EMPTY_ITEM_FORM, ma: 'D 1', ten: 'An toàn' })).toThrow(/Mã mục chỉ gồm/);
    expect(() => toItemCreatePayload({ ...EMPTY_ITEM_FORM, ma: 'D.1', ten: ' ' })).toThrow('Cần ghi tên mục.');
    expect(toItemCreatePayload({ ...EMPTY_ITEM_FORM, ma: ' D.1 ', ten: ' Hồ sơ an toàn ', mucChaId: 'm-B', nguonTuGom: 'NHAT_KY', hangMucId: 'w1', batBuoc: false })).toEqual({
      ma: 'D.1', mucChaId: 'm-B', laNhom: false, ten: 'Hồ sơ an toàn', benChiuTrachNhiem: 'NHA_THAU', ghiChuBenChiuTrachNhiem: null, batBuoc: false, nguonTuGom: 'NHAT_KY', hangMucId: 'w1', ghiChu: null,
    });
    expect(toItemCreatePayload({ ...EMPTY_ITEM_FORM, ma: 'D', ten: 'Nhóm D', laNhom: true, nguonTuGom: 'NHAT_KY', hangMucId: 'w1' })).toMatchObject({ laNhom: true, nguonTuGom: null, hangMucId: null, mucChaId: null });
    const form = itemToForm(DETAIL);
    expect(form).toMatchObject({ ma: 'B.1', ten: 'Nhật ký thi công', mucChaId: 'm-B', nguonTuGom: 'NHAT_KY', batBuoc: true });
    expect(toItemUpdatePayload(form)).toEqual({ ten: 'Nhật ký thi công', benChiuTrachNhiem: 'NHA_THAU', ghiChuBenChiuTrachNhiem: null, batBuoc: true, nguonTuGom: 'NHAT_KY', hangMucId: null, ghiChu: null });
    expect(() => toStatusPayload({ trangThai: '', lyDo: '', ghiChu: '' })).toThrow('Cần chọn trạng thái.');
    expect(() => toStatusPayload({ trangThai: 'KHONG_AP_DUNG', lyDo: ' ', ghiChu: '' })).toThrow(/cần ghi lý do/);
    expect(toStatusPayload({ trangThai: 'KHONG_AP_DUNG', lyDo: ' Đơn vị khác làm ', ghiChu: '' })).toEqual({ trangThai: 'KHONG_AP_DUNG', lyDo: 'Đơn vị khác làm' });
    expect(toStatusPayload({ trangThai: 'DU', lyDo: 'bỏ qua', ghiChu: ' Đã đủ ' })).toEqual({ trangThai: 'DU', ghiChu: 'Đã đủ' });
    expect(ratioText({ soMucBatBuoc: 6, soMucDu: 2, tyLePhanTram: 33 })).toBe('2/6 mục (33%)');
    expect(ratioText({ soMucBatBuoc: 0, soMucDu: 0, tyLePhanTram: null })).toBe('không có mục bắt buộc');
  });

  it('hồ sơ lô: phải có vật tư và số lô; số lượng là số dương tối đa 4 chữ số lẻ (nhận dấu phẩy); sửa giữ nhà cung cấp đang gắn; chữ chứng từ theo kết quả máy chủ', () => {
    expect(() => toLotPayload(EMPTY_LOT_FORM)).toThrow('Cần chọn vật tư.');
    expect(() => toLotPayload({ ...EMPTY_LOT_FORM, vatTuId: 'vt1' })).toThrow('Cần ghi số lô.');
    expect(() => toLotPayload({ ...EMPTY_LOT_FORM, vatTuId: 'vt1', soLo: 'L1', soLuong: '-5' })).toThrow(/Số lượng/);
    expect(() => toLotPayload({ ...EMPTY_LOT_FORM, vatTuId: 'vt1', soLo: 'L1', soLuong: '1.23456' })).toThrow(/Số lượng/);
    expect(toLotPayload({ ...EMPTY_LOT_FORM, vatTuId: 'vt1', soLo: ' L1 ', soLuong: '12,5', bienBanNghiemThuIds: ['bb1'] })).toEqual({
      vatTuId: 'vt1', soLo: 'L1', nhaCungCapId: null, tenNhaCungCap: null, nhaSanXuat: null, soLuong: '12.5', ngayNhap: null, phieuNhapId: null, bienBanNghiemThuIds: ['bb1'], hangMucId: null, ketQuaThiNghiem: null, ghiChuThiNghiem: null, ghiChu: null,
    });
    const form = lotToForm(LOT);
    expect(form).toMatchObject({ vatTuId: 'vt1', soLo: 'L05', soLuong: '12500', ngayNhap: '2026-09-20', phieuNhapId: 'pn1', bienBanNghiemThuIds: ['bb1'], hangMucId: 'w1', ketQuaThiNghiem: 'DAT' });
    expect(toLotPayload(form, LOT.nhaCungCapId)).toMatchObject({ nhaCungCapId: 'dt1', tenNhaCungCap: 'Nhà cung cấp thép giả lập', soLuong: '12500', phieuNhapId: 'pn1' });
    expect(lotDocText(LOT)).toBe('Thiếu: chứng nhận hợp quy');
    expect(lotDocText(LOT_OK)).toBe('Đủ chứng từ bắt buộc');
  });

  it('bản vẽ: phải có số hiệu, tên; phiên bản phải có ký hiệu, loại, bản điều chỉnh phải ghi nội dung thay đổi; ghi nhận duyệt phải đủ người duyệt, văn bản, ngày', () => {
    expect(() => toDrawingPayload(EMPTY_DRAWING_FORM)).toThrow('Cần ghi số hiệu bản vẽ.');
    expect(() => toDrawingPayload({ ...EMPTY_DRAWING_FORM, soHieu: 'KC-01' })).toThrow('Cần ghi tên bản vẽ.');
    expect(toDrawingPayload(drawingToForm(DRAWING))).toEqual({ soHieu: 'KC-T2-01', ten: 'Kết cấu trụ T2 (giả lập)', boMon: 'Kết cấu', hangMucId: 'w1' });
    expect(() => toRevisionPayload(EMPTY_REVISION_FORM)).toThrow('Cần ghi ký hiệu phiên bản.');
    expect(() => toRevisionPayload({ ...EMPTY_REVISION_FORM, kyHieu: 'B' })).toThrow('Cần chọn loại phiên bản.');
    expect(() => toRevisionPayload({ kyHieu: 'B', loai: 'DIEU_CHINH', noiDungThayDoi: ' ' })).toThrow(/nội dung thay đổi/);
    expect(toRevisionPayload({ kyHieu: ' A ', loai: 'THIET_KE', noiDungThayDoi: '' })).toEqual({ kyHieu: 'A', loai: 'THIET_KE', noiDungThayDoi: null });
    expect(() => toApprovePayload(EMPTY_APPROVE_FORM)).toThrow(/người hoặc đơn vị duyệt/);
    expect(() => toApprovePayload({ ...EMPTY_APPROVE_FORM, nguoiDuyet: 'Chủ đầu tư' })).toThrow(/văn bản duyệt/);
    expect(() => toApprovePayload({ nguoiDuyet: 'Chủ đầu tư', vanBanDuyet: 'QĐ-01', ngayDuyet: '' })).toThrow('Cần chọn ngày duyệt.');
    expect(toApprovePayload({ nguoiDuyet: ' Chủ đầu tư ', vanBanDuyet: ' QĐ-01 ', ngayDuyet: '2026-08-15' })).toEqual({ nguoiDuyet: 'Chủ đầu tư', vanBanDuyet: 'QĐ-01', ngayDuyet: '2026-08-15' });
    expect(currentText(REV_A)).toBe('A (thiết kế)');
    expect(currentText(null)).toBe('Chưa có bản được duyệt');
  });

  it('đường dẫn và menu: du-an/<mã>/ho-so/<thẻ>/<mục>; mục "Hồ sơ hoàn thành" hiện với mọi người xem được dự án', () => {
    expect(parseRoute('#/du-an/p1/ho-so')).toEqual({ page: 'ho-so-du-an', id: 'p1', tab: 'hoan-thanh', itemId: null });
    expect(parseRoute('#/du-an/p1/ho-so/ban-ve/bv1')).toEqual({ page: 'ho-so-du-an', id: 'p1', tab: 'ban-ve', itemId: 'bv1' });
    expect(parseRoute('#/du-an/p1/ho-so/khong-co')).toMatchObject({ tab: 'hoan-thanh' });
    expect(isDossierTab('vat-lieu')).toBe(true);
    expect(projectOfRoute(parseRoute('#/du-an/p1/ho-so/vat-lieu'))).toBe('p1');
    const menuItem = MENU.flatMap((g) => g.items).find((i) => i.id === 'ho-so')!;
    expect(menuItem.path('p1')).toBe('du-an/p1/ho-so');
    expect(menuItem.soon).toBeUndefined();
    expect(visibleMenu(KEEPER).flatMap((g) => g.items).some((i) => i.id === 'ho-so')).toBe(true);
  });
});

describe('M6-3: hồ sơ hoàn thành', () => {
  it('dự án chưa có danh mục: báo rõ bộ mục mặc định CHUA-DOI-CHIEU; người có quyền khởi tạo; người chỉ xem không có nút', async () => {
    const empty: DossierTree = { ...TREE, daKhoiTao: false, muc: [], thieu: [], theoHangMuc: [], tong: { soMucBatBuoc: 0, soMucDu: 0, tyLePhanTram: null } };
    const server = mockServer({ ...BASE, '/api/toi': ENGINEER, '/api/du-an/p1/ho-so-hoan-thanh': empty, 'POST /api/du-an/p1/ho-so-hoan-thanh/khoi-tao': () => ({ status: 201, body: TREE }) });
    const { unmount } = render(<CompletionTab projectId="p1" itemId={null} />);
    expect(await screen.findByText('Dự án chưa có danh mục hồ sơ hoàn thành')).toBeInTheDocument();
    expect(screen.getByText('Bộ mục mặc định: CHUA-DOI-CHIEU')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Khởi tạo danh mục' }));
    await waitFor(() => expect(sent(server, 'POST').map((c) => c.url)).toEqual(['/api/du-an/p1/ho-so-hoan-thanh/khoi-tao']));
    unmount();

    mockServer({ ...BASE, '/api/toi': KEEPER, '/api/du-an/p1/ho-so-hoan-thanh': empty });
    render(<CompletionTab projectId="p1" itemId={null} />);
    expect(await screen.findByText('Dự án chưa có danh mục hồ sơ hoàn thành')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Khởi tạo danh mục' })).toBeNull());
  });

  it('PL-05 (giao diện): hồ sơ "chưa đủ", số mục bắt buộc còn thiếu, tỷ lệ chung và theo hạng mục hiện đúng số máy chủ trả; cây mục có bên chịu trách nhiệm, trạng thái; ghi rõ CHUA-DOI-CHIEU', async () => {
    mockServer({ ...BASE, '/api/toi': KEEPER, '/api/du-an/p1/ho-so-hoan-thanh': TREE });
    render(<CompletionTab projectId="p1" itemId={null} />);
    const table = await screen.findByRole('table', { name: 'Danh mục hồ sơ hoàn thành' });
    expect(screen.getByText('Hồ sơ hoàn thành').closest('div')?.parentElement).toHaveTextContent('Chưa đủ');
    expect(screen.getByText('Mục bắt buộc đã đủ').closest('div')?.parentElement).toHaveTextContent('41%');
    expect(screen.getByText('7/9 mục (41%)')).toBeInTheDocument();
    expect(screen.getByText('Mục bắt buộc còn thiếu').closest('div')?.parentElement).toHaveTextContent('2');
    expect(screen.getByText('Danh mục: CHUA-DOI-CHIEU')).toBeInTheDocument();
    expect(screen.getByText(/không khẳng định hồ sơ đã đủ theo quy định/)).toBeInTheDocument();
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(8);
    expect(rows[1]).toHaveTextContent('Hợp đồng');
    expect(rows[1]).toHaveTextContent('1/1 mục (100%)'); // nhóm: tỷ lệ của các mục bên trong, theo số máy chủ
    expect(rows[2]).toHaveTextContent('— A.1');
    expect(rows[2]).toHaveTextContent('Nhà thầu');
    expect(rows[2]).toHaveTextContent('Đủ');
    expect(rows[4]).toHaveTextContent('Đang lập');
    expect(rows[4]).toHaveTextContent('30');
    expect(rows[5]).toHaveTextContent('Chưa có');
    expect(rows[6]).toHaveTextContent('cần xem lại');
    expect(within(table).getByRole('link', { name: 'Nhật ký thi công' })).toHaveAttribute('href', '#/du-an/p1/ho-so/hoan-thanh/m-B.1');
    expect(within(table).queryByRole('link', { name: 'Hợp đồng' })).toBeNull(); // nhóm không có trang riêng
    const byWbs = screen.getByRole('table', { name: 'Tỷ lệ hoàn thành hồ sơ theo hạng mục' });
    expect(within(byWbs).getAllByRole('row')[1]).toHaveTextContent('Chung của dự án');
    expect(within(byWbs).getAllByRole('row')[1]).toHaveTextContent('66%');
    expect(within(byWbs).getAllByRole('row')[2]).toHaveTextContent('CAU — Cầu chính');
    expect(within(byWbs).getAllByRole('row')[2]).toHaveTextContent('0%');
    // Người chỉ xem không có form thêm mục.
    await waitFor(() => expect(screen.queryByText('Thêm mục hồ sơ')).toBeNull());
  });

  it('hồ sơ đủ: ô số liệu ghi "Đủ" kèm chú thích "theo danh mục của dự án"', async () => {
    mockServer({ ...BASE, '/api/toi': KEEPER, '/api/du-an/p1/ho-so-hoan-thanh': { ...TREE, du: true, thieu: [], tong: { soMucBatBuoc: 6, soMucDu: 6, tyLePhanTram: 100 } } });
    render(<CompletionTab projectId="p1" itemId={null} />);
    await screen.findByRole('table', { name: 'Danh mục hồ sơ hoàn thành' });
    const kpi = screen.getByText('Hồ sơ hoàn thành').closest('div')?.parentElement;
    expect(kpi).toHaveTextContent('Đủ');
    expect(kpi).not.toHaveTextContent('Chưa đủ');
    expect(kpi).toHaveTextContent('theo danh mục của dự án');
    expect(screen.getByText('Mục bắt buộc còn thiếu').closest('div')?.parentElement).toHaveTextContent('0');
  });

  it('tải mục lục Excel và gói tệp nén gọi đúng API xuất của máy chủ', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:gia-lap'), revokeObjectURL: vi.fn() }));
    const server = mockServer({ ...BASE, '/api/toi': KEEPER, '/api/du-an/p1/ho-so-hoan-thanh': TREE, '/api/du-an/p1/ho-so-hoan-thanh/muc-luc/xuat-excel': { ok: true }, '/api/du-an/p1/ho-so-hoan-thanh/goi': { ok: true } });
    render(<CompletionTab projectId="p1" itemId={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tải mục lục (Excel)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tải gói hồ sơ (tệp nén)' }));
    await waitFor(() => expect(server.calls.map((c) => c.url)).toEqual(expect.arrayContaining(['/api/du-an/p1/ho-so-hoan-thanh/muc-luc/xuat-excel', '/api/du-an/p1/ho-so-hoan-thanh/goi'])));
  });

  it('một mục: hiện tài liệu tự gom và tệp; ghi "không áp dụng" phải có lý do; ghi trạng thái gửi đúng API; người chỉ xem không có form', async () => {
    const server = mockServer({ ...BASE, '/api/toi': ENGINEER, '/api/du-an/p1/ho-so-hoan-thanh': TREE, '/api/ho-so-hoan-thanh/muc/m-B.1': DETAIL, 'POST /api/ho-so-hoan-thanh/muc/m-B.1/trang-thai': () => ({ status: 201, body: DETAIL }) });
    const { unmount } = render(<CompletionTab projectId="p1" itemId="m-B.1" />);
    const docs = await screen.findByRole('group', { name: 'Tài liệu tự gom' });
    expect(within(docs).getAllByRole('listitem')).toHaveLength(2);
    expect(docs).toHaveTextContent('Nhật ký thi công ngày 01/09/2026 (ca ngày)');
    expect(screen.getByRole('group', { name: 'Tệp đính kèm của mục (1)' })).toBeInTheDocument();
    expect(screen.getByLabelText('Chọn tệp của mục hồ sơ')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Trạng thái'), { target: { value: 'KHONG_AP_DUNG' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi trạng thái' }));
    expect(await screen.findByText('Ghi "không áp dụng" thì cần ghi lý do.')).toBeInTheDocument();
    expect(sent(server, 'POST')).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Lý do không áp dụng'), { target: { value: 'Chủ đầu tư không yêu cầu (giả lập)' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi trạng thái' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(sent(server, 'POST')[0].url).toBe('/api/ho-so-hoan-thanh/muc/m-B.1/trang-thai');
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ trangThai: 'KHONG_AP_DUNG', lyDo: 'Chủ đầu tư không yêu cầu (giả lập)' });
    unmount();

    mockServer({ ...BASE, '/api/toi': KEEPER, '/api/du-an/p1/ho-so-hoan-thanh': TREE, '/api/ho-so-hoan-thanh/muc/m-B.1': DETAIL });
    render(<CompletionTab projectId="p1" itemId="m-B.1" />);
    await screen.findByRole('group', { name: 'Tài liệu tự gom' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Ghi trạng thái' })).toBeNull());
    expect(screen.queryByLabelText('Chọn tệp của mục hồ sơ')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Xóa mục' })).toBeNull();
  });

  it('mục đã ghi "đủ" nhưng không còn tài liệu: hiện cảnh báo của máy chủ; mục không áp dụng hiện lý do', async () => {
    const warned: DossierItemDetail = { ...DETAIL, id: 'm-B.3', ma: 'B.3', ten: 'Hồ sơ vật liệu', trangThai: 'DU', trangThaiDaGhi: 'DU', taiLieuTuGom: [], soTep: 0, tep: [], canhBao: 'Mục đã ghi "đủ" nhưng hiện không còn tài liệu nào (tài liệu gốc có thể đã bị hủy).' };
    mockServer({ ...BASE, '/api/toi': KEEPER, '/api/du-an/p1/ho-so-hoan-thanh': TREE, '/api/ho-so-hoan-thanh/muc/m-B.3': warned });
    const { unmount } = render(<CompletionTab projectId="p1" itemId="m-B.3" />);
    expect(await screen.findByText(/hiện không còn tài liệu nào/)).toBeInTheDocument();
    expect(screen.getByText('Chưa có tài liệu nào trong phần mềm cho mục này.')).toBeInTheDocument();
    unmount();
    mockServer({ ...BASE, '/api/toi': KEEPER, '/api/du-an/p1/ho-so-hoan-thanh': TREE, '/api/ho-so-hoan-thanh/muc/m-B.3': { ...warned, trangThai: 'KHONG_AP_DUNG', trangThaiDaGhi: 'KHONG_AP_DUNG', canhBao: null, lyDoKhongApDung: 'Đơn vị khác thi công (giả lập)' } });
    render(<CompletionTab projectId="p1" itemId="m-B.3" />);
    expect(await screen.findByText(/Không áp dụng. Lý do: Đơn vị khác thi công \(giả lập\)/)).toBeInTheDocument();
  });

  it('thêm mục vào danh mục của dự án: chọn nhóm, bên chịu trách nhiệm, nguồn tự gom; gửi đúng dữ liệu', async () => {
    const server = mockServer({ ...BASE, '/api/toi': ENGINEER, '/api/du-an/p1/ho-so-hoan-thanh': TREE, 'POST /api/du-an/p1/ho-so-hoan-thanh/muc': () => ({ status: 201, body: DETAIL }) });
    render(<CompletionTab projectId="p1" itemId={null} />);
    fireEvent.click(await screen.findByText('Thêm mục hồ sơ'));
    fireEvent.click(screen.getByRole('button', { name: 'Thêm mục' }));
    expect(await screen.findByText('Cần ghi mã mục.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Mã mục'), { target: { value: 'B.9' } });
    fireEvent.change(screen.getByLabelText('Tên mục'), { target: { value: 'Biên bản huấn luyện an toàn (giả lập)' } });
    expect(within(screen.getByLabelText('Thuộc nhóm')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Không thuộc nhóm nào', 'A Hợp đồng', 'B Hồ sơ quản lý chất lượng thi công']);
    fireEvent.change(screen.getByLabelText('Thuộc nhóm'), { target: { value: 'm-B' } });
    fireEvent.change(screen.getByLabelText('Bên chịu trách nhiệm'), { target: { value: 'THAU_PHU' } });
    fireEvent.change(screen.getByLabelText('Tự gom tài liệu từ'), { target: { value: 'NHAT_KY' } });
    fireEvent.click(screen.getByLabelText('Mục bắt buộc'));
    fireEvent.click(screen.getByRole('button', { name: 'Thêm mục' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ ma: 'B.9', mucChaId: 'm-B', laNhom: false, ten: 'Biên bản huấn luyện an toàn (giả lập)', benChiuTrachNhiem: 'THAU_PHU', ghiChuBenChiuTrachNhiem: null, batBuoc: false, nguonTuGom: 'NHAT_KY', hangMucId: null, ghiChu: null });
  });
});

describe('M6-3: hồ sơ vật liệu', () => {
  it('danh sách lô: số lô thiếu chứng từ, thiếu chứng nhận hợp quy theo kết quả máy chủ; ghi rõ cấu hình CHUA-DOI-CHIEU; lập hồ sơ lô gửi đúng dữ liệu', async () => {
    const server = mockServer({ ...LOT_BASE, '/api/toi': ENGINEER, '/api/du-an/p1/ho-so-vat-lieu': [LOT, LOT_OK], 'POST /api/du-an/p1/ho-so-vat-lieu': () => ({ status: 201, body: { id: 'l9' } }) });
    render(<LotsTab projectId="p1" itemId={null} />);
    const table = await screen.findByRole('table', { name: 'Hồ sơ vật liệu theo lô' });
    expect(within(table).getByRole('link', { name: 'HSVL-0001' })).toHaveAttribute('href', '#/du-an/p1/ho-so/vat-lieu/l1');
    expect(within(table).getByText('Thiếu: chứng nhận hợp quy')).toBeInTheDocument();
    expect(within(table).getByText('Đủ chứng từ bắt buộc')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'PN-KCT-0001' })).toHaveAttribute('href', '#/phieu-kho/pn1');
    expect(screen.getByText('Lô thiếu chứng từ bắt buộc').closest('div')?.parentElement).toHaveTextContent('1');
    expect(screen.getByText('Lô thiếu chứng nhận hợp quy').closest('div')?.parentElement).toHaveTextContent('1');
    expect(screen.getByText('Chứng từ bắt buộc: CHUA-DOI-CHIEU')).toBeInTheDocument();
    expect(screen.getByText(/phần mềm cảnh báo.*không chặn/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Lập hồ sơ lô vật liệu'));
    fireEvent.click(screen.getByRole('button', { name: 'Lập hồ sơ lô' }));
    expect(await screen.findByText('Cần chọn vật tư.')).toBeInTheDocument();
    await waitFor(() => expect(within(screen.getByLabelText('Vật liệu')).getAllByRole('option')).toHaveLength(3));
    expect(within(screen.getByLabelText('Vật liệu')).getAllByRole('option')[1]).toHaveTextContent('thuộc diện hợp quy');
    fireEvent.change(screen.getByLabelText('Vật liệu'), { target: { value: 'vt1' } });
    fireEvent.change(screen.getByLabelText('Số lô'), { target: { value: 'L06' } });
    fireEvent.change(screen.getByLabelText('Số lượng của lô'), { target: { value: '8000,5' } });
    await waitFor(() => expect(within(screen.getByLabelText('Phiếu nhập kho')).getAllByRole('option')).toHaveLength(2));
    fireEvent.change(screen.getByLabelText('Phiếu nhập kho'), { target: { value: 'pn1' } });
    // Chỉ biên bản chưa hủy mới chọn được.
    const records = await screen.findByRole('group', { name: 'Biên bản nghiệm thu dùng lô này' });
    expect(within(records).getAllByRole('checkbox')).toHaveLength(1);
    fireEvent.click(within(records).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Lập hồ sơ lô' }));
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/ho-so/vat-lieu/l9'));
    expect(jsonOf(sent(server, 'POST')[0].body)).toMatchObject({ vatTuId: 'vt1', soLo: 'L06', soLuong: '8000.5', phieuNhapId: 'pn1', bienBanNghiemThuIds: ['bb1'], nhaCungCapId: null });
  });

  it('PL-06 (giao diện): lô của vật tư thuộc diện hợp quy thiếu chứng nhận thì hiện cảnh báo của máy chủ; bốn loại chứng từ, loại bắt buộc ghi rõ; đính kèm chứng nhận hợp quy đúng đối tượng', async () => {
    const server = mockServer({ ...LOT_BASE, '/api/toi': ENGINEER, '/api/du-an/p1/ho-so-vat-lieu': [LOT], '/api/ho-so-vat-lieu/l1': LOT, 'POST /api/tep': () => ({ status: 201, body: { id: 'f9' } }) });
    render(<LotsTab projectId="p1" itemId="l1" />);
    expect(await screen.findByText(/thuộc diện phải có chứng nhận hợp quy nhưng hồ sơ chưa có chứng nhận hợp quy \(PL-06\)/)).toBeInTheDocument();
    expect(screen.getByText(/Phần mềm chỉ cảnh báo, không chặn/)).toBeInTheDocument();
    for (const name of ['Chứng từ xuất xứ (1) — bắt buộc', 'Chứng chỉ chất lượng (1) — bắt buộc', 'Kết quả thí nghiệm (0)', 'Chứng nhận hợp quy (0) — bắt buộc']) expect(screen.getByRole('group', { name })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'BB-01' })).toHaveAttribute('href', '#/nghiem-thu/bb1');
    // Kỹ thuật hiện trường không có quyền danh mục vật tư: không có nút đánh dấu thuộc diện hợp quy.
    await waitFor(() => expect(screen.queryByRole('button', { name: /thuộc diện hợp quy/ })).toBeNull());
    const group = screen.getByRole('group', { name: 'Chứng nhận hợp quy (0) — bắt buộc' });
    const input = within(group).getByLabelText('Chọn tệp chứng nhận hợp quy') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['giả lập'], 'hop-quy-thep.pdf', { type: 'application/pdf' })] } });
    fireEvent.click(within(group).getByRole('button', { name: 'Tải lên' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    const form = sent(server, 'POST')[0].body as FormData;
    expect(form.get('doiTuong')).toBe('MaterialDocConformity');
    expect(form.get('doiTuongId')).toBe('l1');
  });

  it('người chỉ xem: xem được hồ sơ lô, không có ô tải chứng từ, không sửa, không hủy; lô đã hủy hiện lý do và không còn thao tác', async () => {
    mockServer({ ...LOT_BASE, '/api/toi': KEEPER, '/api/du-an/p1/ho-so-vat-lieu': [LOT], '/api/ho-so-vat-lieu/l1': LOT });
    const { unmount } = render(<LotsTab projectId="p1" itemId="l1" />);
    expect(await screen.findByRole('group', { name: 'Chứng nhận hợp quy (0) — bắt buộc' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByLabelText('Chọn tệp chứng nhận hợp quy')).toBeNull());
    expect(screen.queryByText('Sửa hồ sơ lô')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hủy hồ sơ lô' })).toBeNull();
    unmount();
    mockServer({ ...LOT_BASE, '/api/toi': ENGINEER, '/api/du-an/p1/ho-so-vat-lieu': [], '/api/ho-so-vat-lieu/l1': { ...LOT, daHuy: true, lyDoHuy: 'Lập nhầm lô (giả lập)', canhBao: [] } });
    render(<LotsTab projectId="p1" itemId="l1" />);
    expect(await screen.findByText(/Hồ sơ đã hủy. Lý do: Lập nhầm lô \(giả lập\)/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Hủy hồ sơ lô' })).toBeNull());
    expect(screen.queryByLabelText('Chọn tệp chứng nhận hợp quy')).toBeNull();
  });

  it('đánh dấu vật tư thuộc diện hợp quy: chỉ người có quyền danh mục vật tư; gọi API danh mục vật tư, giao diện không tự suy', async () => {
    const server = mockServer({ ...LOT_BASE, '/api/toi': SUPPLY, '/api/du-an/p1/ho-so-vat-lieu': [LOT_OK], '/api/ho-so-vat-lieu/l2': LOT_OK, 'PATCH /api/vat-tu/vt2': () => ({ status: 200, body: { id: 'vt2', thuocDienHopQuy: true } }) });
    render(<LotsTab projectId="p1" itemId="l2" />);
    expect(await screen.findByText(/chưa được đánh dấu thuộc diện hợp quy/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Đánh dấu thuộc diện hợp quy' }));
    await waitFor(() => expect(sent(server, 'PATCH')).toHaveLength(1));
    expect(sent(server, 'PATCH')[0].url).toBe('/api/vat-tu/vt2');
    expect(jsonOf(sent(server, 'PATCH')[0].body)).toEqual({ thuocDienHopQuy: true });
  });

  it('sửa hồ sơ lô: giữ nhà cung cấp đang gắn, ghi kết quả thí nghiệm không đạt; hủy phải có lý do', async () => {
    const server = mockServer({ ...LOT_BASE, '/api/toi': ENGINEER, '/api/du-an/p1/ho-so-vat-lieu': [LOT], '/api/ho-so-vat-lieu/l1': LOT, 'PUT /api/ho-so-vat-lieu/l1': () => ({ status: 200, body: LOT }), 'POST /api/ho-so-vat-lieu/l1/huy': () => ({ status: 201, body: LOT }) });
    render(<LotsTab projectId="p1" itemId="l1" />);
    fireEvent.click(await screen.findByText('Sửa hồ sơ lô'));
    fireEvent.change(screen.getByLabelText('Kết quả thí nghiệm (sửa)'), { target: { value: 'KHONG_DAT' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu hồ sơ lô đã sửa' }));
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(1));
    expect(jsonOf(sent(server, 'PUT')[0].body)).toMatchObject({ vatTuId: 'vt1', soLo: 'L05', nhaCungCapId: 'dt1', ketQuaThiNghiem: 'KHONG_DAT', phieuNhapId: 'pn1', bienBanNghiemThuIds: ['bb1'] });
    fireEvent.click(screen.getByRole('button', { name: 'Hủy hồ sơ lô' }));
    expect(await screen.findByText('Cần ghi lý do hủy hồ sơ.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Lý do hủy hồ sơ'), { target: { value: 'Lập nhầm lô (giả lập)' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hủy hồ sơ lô' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ lyDo: 'Lập nhầm lô (giả lập)' });
  });
});

describe('M6-3: bản vẽ', () => {
  it('danh sách bản vẽ: bản hiện hành, bản chờ ghi nhận duyệt theo máy chủ; bản vẽ chưa có bản được duyệt báo rõ; lập bản vẽ', async () => {
    const rows = [header(DRAWING), { ...header(DRAWING), id: 'bv2', soHieu: 'KC-T3-01', ten: 'Kết cấu trụ T3 (giả lập)', banHienHanh: null, soBanChoDuyet: 0, soPhienBan: 0 }];
    const server = mockServer({ ...BASE, '/api/toi': ENGINEER, '/api/du-an/p1/ban-ve': rows, 'POST /api/du-an/p1/ban-ve': () => ({ status: 201, body: { id: 'bv9' } }) });
    render(<DrawingsTab projectId="p1" itemId={null} />);
    const table = await screen.findByRole('table', { name: 'Bản vẽ của công trình' });
    const [, first, second] = within(table).getAllByRole('row');
    expect(first).toHaveTextContent('A (thiết kế)');
    expect(first).toHaveTextContent('1 bản');
    expect(second).toHaveTextContent('Chưa có bản được duyệt');
    expect(within(table).getByRole('link', { name: 'KC-T2-01' })).toHaveAttribute('href', '#/du-an/p1/ho-so/ban-ve/bv1');
    expect(screen.getByText('Chưa có bản được duyệt', { selector: '.ui-so-lieu-nhan' }).parentElement).toHaveTextContent('1');
    fireEvent.click(screen.getByText('Lập bản vẽ', { selector: 'summary' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lập bản vẽ' }));
    expect(await screen.findByText('Cần ghi số hiệu bản vẽ.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Số hiệu bản vẽ'), { target: { value: 'KC-T4-01' } });
    fireEvent.change(screen.getByLabelText('Tên bản vẽ'), { target: { value: 'Kết cấu trụ T4 (giả lập)' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập bản vẽ' }));
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/ho-so/ban-ve/bv9'));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ soHieu: 'KC-T4-01', ten: 'Kết cấu trụ T4 (giả lập)', boMon: null, hangMucId: null });
  });

  it('PL-07 (giao diện): bản điều chỉnh chưa duyệt không phải bản hiện hành — nhãn "Bản hiện hành" chỉ ở bản máy chủ chỉ định, có thông báo thi công theo bản nào; bản đã duyệt không có ô thêm tệp', async () => {
    mockServer({ ...BASE, '/api/toi': ENGINEER, '/api/du-an/p1/ban-ve': [header(DRAWING)], '/api/ban-ve/bv1': DRAWING });
    render(<DrawingsTab projectId="p1" itemId="bv1" />);
    expect(await screen.findByText('Bản hiện hành: A (thiết kế)')).toBeInTheDocument();
    expect(screen.getByText('Có 1 phiên bản chờ ghi nhận duyệt')).toBeInTheDocument();
    expect(screen.getByText(/Phiên bản chưa được ghi nhận duyệt không phải bản hiện hành. Thi công theo bản hiện hành: A \(thiết kế\)/)).toBeInTheDocument();
    const cardA = screen.getByRole('heading', { name: 'Phiên bản A — thiết kế' }).closest('section')!;
    const cardB = screen.getByRole('heading', { name: 'Phiên bản B — điều chỉnh' }).closest('section')!;
    expect(within(cardA).getByText('Bản hiện hành')).toBeInTheDocument();
    expect(within(cardA).getByText('Đã duyệt')).toBeInTheDocument();
    expect(cardA).toHaveTextContent('Duyệt: Chủ đầu tư giả lập, văn bản QĐ-01/2026 (giả lập)');
    expect(within(cardB).queryByText('Bản hiện hành')).toBeNull();
    expect(within(cardB).getByText('Chờ ghi nhận duyệt')).toBeInTheDocument();
    expect(cardB).toHaveTextContent('Tăng chiều dày bệ trụ (giả lập)');
    // Bản cũ giữ nguyên: bản đã duyệt không có ô chọn tệp; bản nháp thì có.
    expect(within(cardA).queryByLabelText('Chọn tệp bản vẽ của Thiết kế A')).toBeNull();
    expect(within(cardA).getByText(/Bản đã duyệt giữ nguyên/)).toBeInTheDocument();
    expect(within(cardB).getByLabelText('Chọn tệp bản vẽ của Điều chỉnh B')).toBeInTheDocument();
    // Kỹ thuật hiện trường không có quyền ghi nhận duyệt: không có form duyệt.
    await waitFor(() => expect(screen.queryByRole('button', { name: /Ghi nhận đã duyệt/ })).toBeNull());
  });

  it('ghi nhận duyệt bản điều chỉnh: người khác có quyền ghi đủ người duyệt, số văn bản, ngày; người lập thì máy chủ báo không tự ghi nhận và màn hình không có form', async () => {
    const server = mockServer({ ...BASE, '/api/toi': CHIEF, '/api/du-an/p1/ban-ve': [header(DRAWING)], '/api/ban-ve/bv1': DRAWING, 'POST /api/ban-ve/phien-ban/r2/duyet': () => ({ status: 201, body: DRAWING }) });
    const { unmount } = render(<DrawingsTab projectId="p1" itemId="bv1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ghi nhận đã duyệt Điều chỉnh B' }));
    expect(await screen.findByText('Cần ghi người hoặc đơn vị duyệt.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Người hoặc đơn vị duyệt Điều chỉnh B'), { target: { value: 'Tư vấn thiết kế giả lập' } });
    fireEvent.change(screen.getByLabelText('Số văn bản duyệt Điều chỉnh B'), { target: { value: 'CV-22/2026 (giả lập)' } });
    fireEvent.change(screen.getByLabelText('Ngày duyệt Điều chỉnh B'), { target: { value: '2026-09-10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi nhận đã duyệt Điều chỉnh B' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(sent(server, 'POST')[0].url).toBe('/api/ban-ve/phien-ban/r2/duyet');
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ nguoiDuyet: 'Tư vấn thiết kế giả lập', vanBanDuyet: 'CV-22/2026 (giả lập)', ngayDuyet: '2026-09-10' });
    // Người có quyền ghi nhận duyệt hủy được bản đã duyệt ghi nhầm (có lý do).
    expect(screen.getByRole('button', { name: 'Hủy Thiết kế A' })).toBeInTheDocument();
    unmount();

    const mine: Drawing = { ...DRAWING, phienBan: [REV_A, { ...REV_B, nguoiLapId: 'u-cht', nguoiLapKhongTuDuyet: true }] };
    mockServer({ ...BASE, '/api/toi': CHIEF, '/api/du-an/p1/ban-ve': [header(mine)], '/api/ban-ve/bv1': mine });
    render(<DrawingsTab projectId="p1" itemId="bv1" />);
    expect(await screen.findByText('Bạn là người lập phiên bản này')).toBeInTheDocument();
    expect(screen.getByText(/không tự ghi nhận duyệt cho bản của mình/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ghi nhận đã duyệt/ })).toBeNull();
  });

  it('thêm phiên bản: bản điều chỉnh phải ghi nội dung thay đổi; gửi đúng API; người chỉ xem không có form thêm, sửa', async () => {
    const server = mockServer({ ...BASE, '/api/toi': ENGINEER, '/api/du-an/p1/ban-ve': [header(DRAWING)], '/api/ban-ve/bv1': DRAWING, 'POST /api/ban-ve/bv1/phien-ban': () => ({ status: 201, body: DRAWING }) });
    const { unmount } = render(<DrawingsTab projectId="p1" itemId="bv1" />);
    fireEvent.click(await screen.findByText('Thêm phiên bản', { selector: 'summary' }));
    fireEvent.change(screen.getByLabelText('Loại phiên bản'), { target: { value: 'DIEU_CHINH' } });
    fireEvent.change(screen.getByLabelText('Ký hiệu phiên bản'), { target: { value: 'C' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm phiên bản' }));
    expect(await screen.findByText('Bản điều chỉnh cần ghi nội dung thay đổi.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Nội dung thay đổi'), { target: { value: 'Đổi mác bê tông (giả lập)' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm phiên bản' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(sent(server, 'POST')[0].url).toBe('/api/ban-ve/bv1/phien-ban');
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ kyHieu: 'C', loai: 'DIEU_CHINH', noiDungThayDoi: 'Đổi mác bê tông (giả lập)' });
    unmount();

    mockServer({ ...BASE, '/api/toi': KEEPER, '/api/du-an/p1/ban-ve': [header(DRAWING)], '/api/ban-ve/bv1': DRAWING });
    render(<DrawingsTab projectId="p1" itemId="bv1" />);
    expect(await screen.findByText('Bản hiện hành: A (thiết kế)')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Thêm phiên bản')).toBeNull());
    expect(screen.queryByText('Sửa thông tin bản vẽ')).toBeNull();
    expect(screen.queryByLabelText('Chọn tệp bản vẽ của Điều chỉnh B')).toBeNull();
  });
});

describe('M6-3: trang hồ sơ của dự án', () => {
  it('ba thẻ Hồ sơ hoàn thành, Hồ sơ vật liệu, Bản vẽ; mở đúng thẻ theo đường dẫn', async () => {
    mockServer({ ...LOT_BASE, '/api/toi': KEEPER, '/api/du-an/p1': { code: 'DA-GL-01', name: 'Cầu vượt sông giả lập' }, '/api/du-an/p1/ho-so-vat-lieu': [LOT_OK] });
    render(<DossierProjectPage projectId="p1" tab="vat-lieu" itemId={null} />);
    expect(await screen.findByRole('heading', { name: /Hồ sơ hoàn thành, vật liệu, bản vẽ — Cầu vượt sông giả lập/ })).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Các phần của hồ sơ' });
    expect(within(tabs).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['Hồ sơ hoàn thành', '#/du-an/p1/ho-so/hoan-thanh'], ['Hồ sơ vật liệu', '#/du-an/p1/ho-so/vat-lieu'], ['Bản vẽ', '#/du-an/p1/ho-so/ban-ve']]);
    expect(await screen.findByRole('table', { name: 'Hồ sơ vật liệu theo lô' })).toBeInTheDocument();
  });
});
