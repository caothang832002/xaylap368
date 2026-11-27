// M11-5 (docs/47 mục 6.1, 6.2, 6.3, 6.5; PL-25, PL-26, PL-27, PL-30 — CHUA-DOI-CHIEU; TC-PL-018): màn hình thay đổi hợp đồng — sổ thay
// đổi của dự án, chi tiết một thay đổi, thẻ "Thay đổi" của hợp đồng và tạo phụ lục, form lập nhanh trên điện thoại.
// Giao diện không tự tính tiền, không tự chọn đơn giá; quyền và ràng buộc do máy chủ quyết định. Mọi tên, số ở đây là dữ liệu giả lập.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  amendable, approvedLinesPayload, availableActions, basisOptions, emptyLine, initialDecision, parseSignedQuantity, registerKpis, registerQuery, splitWarning, toAmendmentPayload, toDecisionPayload, toHeaderPayload, toLineDrafts, toLinesPayload,
  todayInput, type ChangeDetail, type ChangeHeader, type ChangeLine, type ChangeRights,
} from '../../app/web/src/changes/model';
import { MENU, projectOfRoute, visibleMenu } from '../../app/web/src/layout/menu';
import { ChangeCreatePage } from '../../app/web/src/pages/ChangeCreatePage';
import { ChangeDetailPage } from '../../app/web/src/pages/ChangeDetailPage';
import { ChangesProjectPage, ContractChangesTab } from '../../app/web/src/pages/ChangeListPage';
import { ContractPage } from '../../app/web/src/pages/ContractPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const SRC = join(process.cwd(), 'app/web/src');
const role = (vaiTro: string, quyen: string[], id = 'u1') => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const EDITOR = role('PHONG_HOP_DONG', ['HOP_DONG_SUA', 'XEM_DON_GIA_GIAO_THAU', 'THAY_DOI_LAP', 'THAY_DOI_GHI_KET_QUA']);
const DIRECTOR = role('GIAM_DOC_DU_AN', ['XEM_DON_GIA_GIAO_THAU', 'THAY_DOI_DUYET'], 'u2');
const CHIEF = role('CHI_HUY_TRUONG', ['THAY_DOI_LAP_NHAP'], 'u3');
const VIEWER = role('KE_TOAN', [], 'u4');

const header = (change: Partial<ChangeHeader> = {}): ChangeHeader => ({
  id: 'td1', projectId: 'p1', hopDongId: 'c1', soHopDong: 'HĐ-GL-01', chieuHopDong: 'NHAN_THAU', so: 'PS-001', loai: 'PHAT_SINH', tieuDe: 'Bổ sung bê tông thân trụ T3', moTa: 'Chủ đầu tư yêu cầu nâng cao độ đỉnh trụ.', nguonGoc: 'CDT_YEU_CAU',
  ngaySuViec: '2026-11-02T00:00:00.000Z', hanThongBao: '2026-11-30T00:00:00.000Z', ngayThongBao: null, vanBanThongBao: null, trangThai: 'NHAP', quaHanThongBao: false, hopDongChuaKhaiHanThongBao: false,
  giaTriDeNghi: '26250000', soNgayDeNghi: 0, giaTriChapThuan: null, soNgayChapThuan: null, ngayQuyetDinh: null, soVanBanQuyetDinh: null, ghiChuQuyetDinh: null, phuLucId: null, thayDoiChaId: null,
  nguoiLapId: 'u1', lapLuc: '2026-11-03T02:00:00.000Z', trinhLuc: null, guiLuc: null, lyDoHuy: null, huyLuc: null, duocThanhToan: false, ...change,
});
const line = (change: Partial<ChangeLine> = {}): ChangeLine => ({
  id: 'l1', phanId: 'part1', maPhan: 'P1', loaiGia: 'DON_GIA_CO_DINH', dongBoqKey: 'k1', congViecMoi: false, ma: 'AF.GL-01', noiDung: 'Bê tông thân trụ', donVi: 'm3', hangMucId: 'w1', muc: 'Trụ T3', khoiLuong: '10.5000', unitPrice: '2500000',
  canCuDonGia: 'DON_GIA_HOP_DONG', ghiChuCanCu: null, amount: '26250000', khoiLuongChapThuan: null, approvedUnitPrice: null, approvedAmount: null, dongMoiKey: null, ...change,
});
const detail = (change: Partial<ChangeDetail> = {}): ChangeDetail => ({
  ...header(), nguoiLap: 'Phòng hợp đồng giả lập', nguoiTrinh: null, nguoiGui: null, nguoiGhiQuyetDinh: null, capDuyet: [], lichSuDuyet: [], canCu: [{ loai: 'RFI', banGhiId: 'h1', nhan: 'Phiếu hỏi đáp HD-0003: Cao độ đỉnh trụ T3' }],
  dong: [line()], dieuChinhGia: [], canDieuChinhKyThanhToan: [], giaHan: [], phuLuc: null, thayDoiThauPhu: [], soTepDinhKem: 0, kiemTraPhapLy: [], canhBao: [], ...change,
});

const PROJECT = { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' };
const CONTRACTS = [
  { id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' },
  { id: 'c2', number: 'HĐTP-GL-01', direction: 'GIAO_THAU' },
];
const CONTRACT = {
  id: 'c1', projectId: 'p1', number: 'HĐ-GL-01', title: 'Thi công cầu giả lập', direction: 'NHAN_THAU', signedDate: '2026-08-01T00:00:00.000Z', effectiveDate: null, value: '100000000000', vatRateBp: 800, durationDays: 540, paymentTerms: null,
  roundingMode: 'HALF_UP', roundingUnit: '1', regimeStatus: 'DA_XAC_NHAN', partyA: { name: 'Ban QLDA giả lập' }, partyB: { name: 'Xây lắp 368 (giả lập)' }, parentContract: null, subcontracts: [{ id: 'c2', number: 'HĐTP-GL-01' }],
  parts: [{ id: 'part1', code: 'P1', name: 'Phần cầu', priceType: 'DON_GIA_CO_DINH' }, { id: 'part2', code: 'P2', name: 'Lán trại', priceType: 'TRON_GOI' }],
  versions: [{ id: 'v0', seq: 0, kind: 'GOC', number: 'HĐ-GL-01', status: 'HIEU_LUC', signedDate: '2026-08-01T00:00:00.000Z', effectiveDate: '2026-08-01T00:00:00.000Z', value: '100000000000', cancelledReason: null }],
};
const BOQ = {
  phienBan: CONTRACT.versions[0],
  dong: [
    { id: 'b1', lineKey: 'k1', code: 'AF.GL-01', description: 'Bê tông thân trụ', unit: 'm3', quantity: '800.0000', unitPrice: '2500000', amount: '2000000000' },
    { id: 'b2', lineKey: 'k2', code: 'AF.GL-02', description: 'Cốt thép thân trụ', unit: 'tấn', quantity: '120.0000', unitPrice: '21000000', amount: '2520000000' },
  ],
  tong: '4520000000',
};
const LEADS = {
  hoiDap: [{ loai: 'RFI', banGhiId: 'h1', so: 'HD-0003', tieuDe: 'Cao độ đỉnh trụ T3', anhHuongChiPhi: true, anhHuongTienDo: false, ghiChuAnhHuong: 'Tăng khối lượng bê tông' }],
  lenhDung: [{ loai: 'LENH_DUNG', banGhiId: 's1', lyDo: 'Mưa lũ ngập hố móng', ngayDung: '2026-10-20T00:00:00.000Z', dangDung: false, soNgayDung: 6 }],
};
const EVENTS = {
  ngay: '2026-11-27T00:00:00.000Z', tongNgayDungThamKhao: 6,
  lenhDung: [{ loai: 'LENH_DUNG', banGhiId: 's1', lyDo: 'Mưa lũ ngập hố móng', ngayDung: '2026-10-20T00:00:00.000Z', ngayChoThiCongLai: '2026-10-26T00:00:00.000Z', dangDung: false, soNgayDung: 6 }],
  suViec: [{ loai: 'SU_VIEC_NHAT_KY', banGhiId: 'i1', loaiSuViec: 'THAY_DOI_THIET_KE', ngay: '2026-11-01T00:00:00.000Z', noiDung: 'Tư vấn thiết kế đổi cao độ đỉnh trụ' }],
  hoiDap: [{ loai: 'RFI', banGhiId: 'h2', so: 'HD-0005', tieuDe: 'Chờ bản vẽ sửa đổi mố M1', ghiChuAnhHuong: null }],
  phatSinh: [],
};
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const kpi = (name: string) => screen.getByText(name, { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu') as HTMLElement;

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M11-5: hàm thuần và đường dẫn', () => {
  it('PL-25: ô nhập dòng phát sinh → dữ liệu gửi máy chủ — dòng BOQ để trống đơn giá thì không gửi đơn giá (máy chủ lấy đơn giá hợp đồng); công việc mới bắt buộc đơn giá và căn cứ; tiền không qua số thực', () => {
    const existing = { ...emptyLine(false), dongBoqKey: 'k1', khoiLuong: '-12,5' };
    const added = { ...emptyLine(true), phanId: 'part1', ma: ' PS.01 ', noiDung: ' Khoan cấy thép chờ ', donVi: 'cái', khoiLuong: '1250', donGia: '123456789012345678901', canCuDonGia: 'DON_GIA_MOI' as const, ghiChuCanCu: 'Báo giá giả lập' };
    expect(toLinesPayload([existing, added])).toEqual([
      { dongBoqKey: 'k1', khoiLuong: '-12.5', donGia: null, canCuDonGia: null, ghiChuCanCu: null },
      { dongBoqKey: null, phanId: 'part1', ma: 'PS.01', noiDung: 'Khoan cấy thép chờ', donVi: 'cái', muc: null, hangMucId: null, khoiLuong: '1250', donGia: '123456789012345678901', canCuDonGia: 'DON_GIA_MOI', ghiChuCanCu: 'Báo giá giả lập' },
    ]);
    // Dòng BOQ ghi đơn giá riêng thì phải có căn cứ; giữ hạng mục của dòng đã lưu khi lưu lại.
    expect(toLinesPayload([{ ...existing, donGia: '2600000', canCuDonGia: 'DON_GIA_TUONG_TU' }])).toEqual([{ dongBoqKey: 'k1', khoiLuong: '-12.5', donGia: '2600000', canCuDonGia: 'DON_GIA_TUONG_TU', ghiChuCanCu: null }]);
    expect(toLineDrafts([line({ congViecMoi: true, dongBoqKey: null, khoiLuong: '-3.2500', canCuDonGia: 'DON_GIA_MOI' })])[0]).toMatchObject({ moi: true, dongBoqKey: '', hangMucId: 'w1', khoiLuong: '-3,25', donGia: '2500000', canCuDonGia: 'DON_GIA_MOI' });
    expect(() => toLinesPayload([{ ...existing, khoiLuong: '0' }])).toThrow('Cần nhập khối lượng tăng giảm khác 0 cho dòng 1.');
    expect(() => toLinesPayload([{ ...existing, dongBoqKey: '' }])).toThrow('Cần chọn dòng BOQ cho dòng 1.');
    expect(() => toLinesPayload([{ ...existing, donGia: '2600000', canCuDonGia: '' }])).toThrow(/Cần chọn căn cứ đơn giá cho dòng 1/);
    expect(() => toLinesPayload([existing, { ...added, donGia: '' }])).toThrow('Cần ghi đơn giá đề nghị cho dòng 2: phần mềm không tự chọn đơn giá cho công việc mới.');
    expect(() => toLinesPayload([{ ...added, canCuDonGia: '' }])).toThrow('Cần chọn căn cứ đơn giá cho dòng 1.');
    expect(() => toLinesPayload([{ ...added, phanId: '' }])).toThrow(/Cần chọn phần hợp đồng cho dòng 1/);
    expect(() => toLinesPayload([{ ...existing, khoiLuong: '1.250' }])).toThrow(/dễ nhầm/);
    expect(parseSignedQuantity('+7,5', 'Khối lượng')).toBe('7.5');
    expect(parseSignedQuantity('-0', 'Khối lượng')).toBe('0');
    expect(parseSignedQuantity(' ', 'Khối lượng')).toBeNull();
  });

  it('TC-PL-018 (PL-25): ô số liệu của sổ tách phát sinh CHỜ chấp thuận khỏi phần ĐÃ chấp thuận chưa vào phụ lục; cộng bằng số nguyên, giá trị bị che không cộng mà đếm riêng', () => {
    const rows = [
      header({ id: 'a', trangThai: 'NHAP', giaTriDeNghi: '5' }), // nháp: chưa tính là chờ chấp thuận
      header({ id: 'b', trangThai: 'CHO_DUYET', giaTriDeNghi: '900000000000000000001' }),
      header({ id: 'c', trangThai: 'DA_GUI', giaTriDeNghi: '2' }),
      header({ id: 'd', trangThai: 'DA_DUYET', giaTriDeNghi: null, daCheDonGia: true }),
      header({ id: 'e', trangThai: 'CHAP_THUAN', giaTriDeNghi: '70', giaTriChapThuan: '70', duocThanhToan: true }),
      header({ id: 'f', loai: 'DIEU_CHINH_GIA', trangThai: 'CHAP_THUAN_MOT_PHAN', giaTriDeNghi: '50', giaTriChapThuan: '-30', duocThanhToan: true }),
      header({ id: 'g', trangThai: 'DA_VAO_PHU_LUC', giaTriChapThuan: '1000', phuLucId: 'v1' }),
      header({ id: 'h', loai: 'GIA_HAN', trangThai: 'DA_GUI', giaTriDeNghi: '0', soNgayDeNghi: 20, quaHanThongBao: true }),
      header({ id: 'i', loai: 'GIA_HAN', trangThai: 'CHO_DUYET', giaTriDeNghi: '0', soNgayDeNghi: -5 }),
      header({ id: 'k', loai: 'GIA_HAN', trangThai: 'CHAP_THUAN', giaTriDeNghi: '0', soNgayDeNghi: 15, soNgayChapThuan: 15 }),
    ];
    expect(registerKpis(rows)).toEqual({
      phatSinhChoChapThuan: { tong: '900000000000000000003', biChe: 1, soThayDoi: 3 },
      daChapThuanChuaVaoPhuLuc: { tong: '40', biChe: 0, soThayDoi: 2 },
      ngayGiaHanChoChapThuan: 15,
      quaHanThongBao: 1,
    });
    expect(registerQuery({ hopDongId: '', loai: '', trangThai: '' })).toBe('');
    expect(registerQuery({ hopDongId: 'c1', loai: '', trangThai: 'DA_GUI' })).toBe('?hopDongId=c1&trangThai=DA_GUI');
    // Chỉ thay đổi đã chấp thuận và chưa thuộc phụ lục nào mới đưa được vào phụ lục.
    expect(rows.filter(amendable).map((r) => r.id)).toEqual(['e', 'f', 'k']);
  });

  it('nút theo trạng thái và quyền: người lập không có nút duyệt; chỉ huy trưởng chỉ sửa, hủy nháp của mình (không trình); hợp đồng giao thầu không có bước gửi', () => {
    const none: ChangeRights = { lap: false, lapNhap: false, duyet: false, ghiKetQua: false, laNguoiLap: false };
    const of = (trangThai: ChangeHeader['trangThai'], can: Partial<ChangeRights>, more: Partial<ChangeHeader> = {}) => availableActions(header({ trangThai, ...more }), { ...none, ...can });
    expect(of('NHAP', { lap: true })).toEqual(['SUA_NHAP', 'TRINH_DUYET', 'HUY', 'DA_THONG_BAO']);
    expect(of('NHAP', { lapNhap: true, laNguoiLap: true })).toEqual(['SUA_NHAP', 'HUY']);
    expect(of('NHAP', { lapNhap: true, laNguoiLap: false })).toEqual([]);
    expect(of('NHAP', { lapNhap: true, laNguoiLap: true }, { loai: 'DIEU_CHINH_GIA' })).toEqual([]);
    expect(of('NHAP', { duyet: true })).toEqual([]);
    expect(of('CHO_DUYET', { lap: true })).toEqual(['HUY', 'DA_THONG_BAO']);
    expect(of('CHO_DUYET', { duyet: true })).toEqual(['DUYET', 'TRA_LAI']);
    expect(of('CHO_DUYET', { lapNhap: true, laNguoiLap: true })).toEqual([]);
    expect(of('DA_DUYET', { lap: true })).toEqual(['GUI', 'HUY', 'DA_THONG_BAO']);
    expect(of('DA_DUYET', { lap: true }, { chieuHopDong: 'GIAO_THAU' })).toEqual(['HUY', 'DA_THONG_BAO']);
    expect(of('DA_GUI', { lap: true, ghiKetQua: true })).toEqual(['GHI_KET_QUA', 'HUY', 'DA_THONG_BAO']);
    expect(of('DA_GUI', { duyet: true })).toEqual([]);
    for (const status of ['CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN', 'KHONG_CHAP_THUAN', 'DA_VAO_PHU_LUC'] as const) expect(of(status, { lap: true, duyet: true, ghiKetQua: true })).toEqual(['DA_THONG_BAO']);
    expect(of('HUY', { lap: true, lapNhap: true, duyet: true, ghiKetQua: true, laNguoiLap: true })).toEqual([]);
  });

  it('đường dẫn màn hình; mục "Thay đổi hợp đồng" của menu nằm trong nhóm hợp đồng, hiện với người có quyền xem dự án, ẩn với tài khoản ngoài', () => {
    expect(parseRoute('#/du-an/p1/thay-doi')).toEqual({ page: 'thay-doi-du-an', id: 'p1' });
    expect(parseRoute('#/du-an/p1/thay-doi/lap')).toEqual({ page: 'lap-thay-doi', id: 'p1', presetKind: null, presetId: null });
    expect(parseRoute('#/du-an/p1/thay-doi/lap/RFI/h1')).toEqual({ page: 'lap-thay-doi', id: 'p1', presetKind: 'RFI', presetId: 'h1' });
    expect(parseRoute('#/du-an/p1/thay-doi/lap/hop-dong/c1')).toEqual({ page: 'lap-thay-doi', id: 'p1', presetKind: 'hop-dong', presetId: 'c1' });
    expect(parseRoute('#/thay-doi/td1')).toEqual({ page: 'thay-doi', id: 'td1', tab: 'noi-dung' });
    expect(parseRoute('#/thay-doi/td1/dong')).toEqual({ page: 'thay-doi', id: 'td1', tab: 'dong' });
    expect(parseRoute('#/thay-doi/td1/khong-co')).toEqual({ page: 'thay-doi', id: 'td1', tab: 'noi-dung' });
    expect(parseRoute('#/hop-dong/c1/thay-doi')).toEqual({ page: 'hop-dong', id: 'c1', tab: 'thay-doi' });
    expect(projectOfRoute({ page: 'thay-doi-du-an', id: 'p1' })).toBe('p1');
    const group = MENU.find((g) => g.items.some((i) => i.id === 'thay-doi'))!;
    expect(group.items.map((i) => i.id).slice(0, 2)).toEqual(['hop-dong', 'thay-doi']);
    const item = group.items.find((i) => i.id === 'thay-doi')!;
    expect(item).toMatchObject({ label: 'Thay đổi hợp đồng', needsProject: true, anyPermission: ['DU_AN_XEM'], pages: ['thay-doi-du-an', 'lap-thay-doi', 'thay-doi'] });
    expect(item.path('p1')).toBe('du-an/p1/thay-doi');
    expect(item.path(null)).toBe('du-an');
    const labels = (me: Parameters<typeof visibleMenu>[0]) => visibleMenu(me).flatMap((g) => g.items.map((i) => i.label));
    expect(labels(CHIEF)).toContain('Thay đổi hợp đồng');
    expect(labels({ vaiTro: [{ vaiTro: 'VAI_TRO_KHAC', duAnId: 'p1', quyen: [] }] })).not.toContain('Thay đổi hợp đồng');
    expect(labels({ taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'THAU_PHU', duAnId: 'p1', quyen: ['DU_AN_XEM'] }] })).not.toContain('Thay đổi hợp đồng');
  });

  it('thân yêu cầu: phần đầu và căn cứ, ghi quyết định (chấp thuận một phần phải ghi số từng dòng), tạo phụ lục; cảnh báo có mã quy tắc pháp lý được tách mã', () => {
    expect(toHeaderPayload({ tieuDe: ' Gia hạn do mưa lũ ', moTa: ' ', nguonGoc: 'BAT_KHA_KHANG', ngaySuViec: '2026-10-20' }, ['LENH_DUNG:s1', 'RFI:h1'])).toEqual({
      tieuDe: 'Gia hạn do mưa lũ', moTa: null, nguonGoc: 'BAT_KHA_KHANG', ngaySuViec: '2026-10-20', canCu: [{ loai: 'LENH_DUNG', banGhiId: 's1' }, { loai: 'RFI', banGhiId: 'h1' }],
    });
    expect(() => toHeaderPayload({ tieuDe: ' ', moTa: '', nguonGoc: 'KHAC', ngaySuViec: '2026-10-20' }, [])).toThrow('Cần ghi tiêu đề.');
    // Căn cứ đã gắn (kể cả loại gắn từ nơi khác) luôn có trong danh sách chọn; không trùng.
    expect(basisOptions(EVENTS as never, LEADS as never, [{ loai: 'BAN_VE', banGhiId: 'bv1', nhan: 'Bản vẽ BV-01 (B): Mặt bằng trụ' }]).map((o) => o.key)).toEqual(['BAN_VE:bv1', 'RFI:h2', 'RFI:h1', 'SU_VIEC_NHAT_KY:i1', 'LENH_DUNG:s1']);

    const variation = detail({ trangThai: 'DA_GUI' });
    const form = { ...initialDecision(variation), ngay: '2026-11-20', soVanBan: ' 123/QĐ-GL ' };
    expect(form.dong).toEqual({ l1: { khoiLuong: '10,5', donGia: '2500000' } });
    expect(toDecisionPayload(variation, form)).toEqual({ ketQua: 'CHAP_THUAN', ngay: '2026-11-20', soVanBan: '123/QĐ-GL', ghiChu: null });
    expect(toDecisionPayload(variation, { ...form, ketQua: 'CHAP_THUAN_MOT_PHAN', dong: { l1: { khoiLuong: '8', donGia: '2400000' } } })).toEqual({ ketQua: 'CHAP_THUAN_MOT_PHAN', ngay: '2026-11-20', soVanBan: '123/QĐ-GL', ghiChu: null, dong: [{ id: 'l1', khoiLuong: '8', donGia: '2400000' }] });
    expect(() => toDecisionPayload(variation, { ...form, soVanBan: '' })).toThrow('Cần ghi số văn bản quyết định.');
    expect(() => toDecisionPayload(variation, { ...form, ketQua: 'CHAP_THUAN_MOT_PHAN', dong: { l1: { khoiLuong: '', donGia: '1' } } })).toThrow(/Cần ghi khối lượng được chấp thuận của "Bê tông thân trụ"/);
    // PL-27: gia hạn — số ngày nguyên theo từng mốc. PL-26: điều chỉnh giá — đơn giá (trống = không chấp thuận dòng) hoặc số tiền có dấu.
    const extension = detail({ loai: 'GIA_HAN', dong: [], giaHan: [{ id: 'g1', mocId: 'm1', maMoc: 'HT', tenMoc: 'Hoàn thành', soNgay: 20, soNgayChapThuan: null }] });
    expect(approvedLinesPayload(extension, { ...initialDecision(extension), giaHan: { m1: '12' } })).toEqual({ giaHan: [{ mocId: 'm1', soNgay: 12 }] });
    expect(() => approvedLinesPayload(extension, { ...initialDecision(extension), giaHan: { m1: '1,5' } })).toThrow(/phải là số nguyên/);
    const price = detail({ loai: 'DIEU_CHINH_GIA', dong: [], dieuChinhGia: [
      { id: 'p1', cach: 'DON_GIA', maPhan: 'P1', loaiGia: 'DON_GIA_DIEU_CHINH', dongBoqKey: 'k1', dienGiai: 'Bê tông thân trụ', tuNgay: '2026-10-01T00:00:00.000Z', denNgay: '2026-12-31T00:00:00.000Z', kyThanhToanId: null, donGiaHopDong: '2500000', donGia: '2650000', donGiaChapThuan: null, soTien: null, soTienChapThuan: null },
      { id: 'p2', cach: 'SO_TIEN', maPhan: null, loaiGia: null, dongBoqKey: null, dienGiai: 'Bù giá thép quý III', tuNgay: null, denNgay: null, kyThanhToanId: null, donGiaHopDong: null, donGia: null, donGiaChapThuan: null, soTien: '-40000000', soTienChapThuan: null },
    ] });
    expect(initialDecision(price).dieuChinhGia).toEqual({ p1: '2650000', p2: '-40000000' });
    expect(approvedLinesPayload(price, { ...initialDecision(price), dieuChinhGia: { p1: '', p2: '-35000000' } })).toEqual({ dieuChinhGia: [{ id: 'p1', donGia: null }, { id: 'p2', soTien: '-35000000' }] });

    expect(toAmendmentPayload(['td2', 'td3'], { so: ' PL-GL-02 ', ngayKy: '2026-11-25', ngayHieuLuc: '', ghiChu: '' })).toEqual({ thayDoiIds: ['td2', 'td3'], so: 'PL-GL-02', ngayKy: '2026-11-25', ngayHieuLuc: null, ghiChu: null });
    expect(() => toAmendmentPayload([], { so: 'PL', ngayKy: '', ngayHieuLuc: '', ghiChu: '' })).toThrow('Cần chọn ít nhất một thay đổi đã chấp thuận.');
    expect(() => toAmendmentPayload(['td2'], { so: ' ', ngayKy: '', ngayHieuLuc: '', ghiChu: '' })).toThrow('Cần ghi số phụ lục.');
    expect(splitWarning('Phần trọn gói: kiểm tra điều khoản hợp đồng về phát sinh. [PL-25-TRON-GOI]')).toEqual({ noiDung: 'Phần trọn gói: kiểm tra điều khoản hợp đồng về phát sinh.', maQuyTac: 'PL-25-TRON-GOI' });
    expect(splitWarning('Chưa đính kèm tệp văn bản quyết định của bên giao thầu.')).toEqual({ noiDung: 'Chưa đính kèm tệp văn bản quyết định của bên giao thầu.', maQuyTac: null });
  });
});

describe('M11-5: sổ thay đổi của dự án (docs/47 mục 6.1)', () => {
  const rows = [
    header({ id: 'td1', so: 'PS-001', trangThai: 'DA_GUI', giaTriDeNghi: '1250000000', quaHanThongBao: true, hanThongBao: '2026-11-10T00:00:00.000Z' }),
    header({ id: 'td2', so: 'PS-002', tieuDe: 'Gia cố mái taluy mố M1', trangThai: 'CHAP_THUAN_MOT_PHAN', giaTriDeNghi: '800000001', giaTriChapThuan: '640000001', ngayThongBao: '2026-10-05T00:00:00.000Z', duocThanhToan: true }),
    header({ id: 'td3', so: 'GH-003', loai: 'GIA_HAN', tieuDe: 'Gia hạn do mưa lũ', trangThai: 'CHO_DUYET', giaTriDeNghi: '0', soNgayDeNghi: 20 }),
    header({ id: 'td4', so: 'PS-001', hopDongId: 'c2', soHopDong: 'HĐTP-GL-01', chieuHopDong: 'GIAO_THAU', tieuDe: 'Phát sinh của thầu phụ', trangThai: 'CHO_DUYET', giaTriDeNghi: null, daCheDonGia: true, hanThongBao: null, hopDongChuaKhaiHanThongBao: true }),
    header({ id: 'td5', so: 'DCG-004', loai: 'DIEU_CHINH_GIA', tieuDe: 'Bù giá thép', trangThai: 'NHAP', giaTriDeNghi: '5000000' }),
  ];
  const routes = { '/api/toi': EDITOR, '/api/du-an/p1': PROJECT, '/api/du-an/p1/hop-dong': CONTRACTS, '/api/du-an/p1/thay-doi/dau-moi': LEADS, '/api/du-an/p1/thay-doi': rows };

  it('TC-PL-018, PL-30: bốn ô số liệu (chỉ hợp đồng nhận thầu khi chưa lọc), bảng có trạng thái theo màu, tiền căn phải, giá trị bị che, hạn thông báo và nhãn quá hạn; cảnh báo hợp đồng chưa khai hạn ghi CHUA-DOI-CHIEU', async () => {
    mockServer(routes);
    render(<ChangesProjectPage projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Sổ thay đổi hợp đồng của dự án' });
    expect(table).toHaveClass('ui-bang');
    expect(screen.getByRole('heading', { level: 1, name: /Thay đổi hợp đồng — Dự án cầu giả lập/ })).toBeInTheDocument();
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Số hiệu', 'Loại', 'Tiêu đề', 'Hợp đồng', 'Giá trị đề nghị (đồng)', 'Giá trị chấp thuận (đồng)', 'Số ngày đề nghị – chấp thuận', 'Trạng thái', 'Hạn thông báo']);
    const row = (title: string) => within(table).getByText(title).closest('tr')!;
    const first = row('Bổ sung bê tông thân trụ T3');
    expect(within(first).getByRole('link', { name: 'PS-001' })).toHaveAttribute('href', '#/thay-doi/td1');
    expect(within(first).getByRole('link', { name: 'HĐ-GL-01' })).toHaveAttribute('href', '#/hop-dong/c1/thay-doi');
    expect(within(first).getByText('1.250.000.000')).toHaveClass('num');
    expect(within(first).getByText('Đã gửi bên giao thầu')).toHaveClass('ui-nhan', 'ui-nhan-cho');
    expect(within(first).getByText('Quá hạn thông báo')).toHaveClass('ui-nhan-loi');
    expect(first).toHaveClass('ui-dong-loi');
    expect(first).toHaveTextContent('10/11/2026');
    expect(within(row('Gia cố mái taluy mố M1')).getByText('Chấp thuận một phần')).toHaveClass('ui-nhan-dat');
    expect(row('Gia cố mái taluy mố M1')).toHaveTextContent('640.000.001');
    expect(row('Gia cố mái taluy mố M1')).toHaveTextContent('Đã thông báo 05/10/2026');
    expect(row('Gia hạn do mưa lũ')).toHaveTextContent('20 – —');
    // Hợp đồng giao thầu: giá trị bị máy chủ che → "(không có quyền xem)", không hiện số 0.
    expect(within(row('Phát sinh của thầu phụ')).getAllByText('(không có quyền xem)')).toHaveLength(2); // đề nghị và chấp thuận
    expect(row('Phát sinh của thầu phụ')).toHaveTextContent('Hợp đồng chưa khai');

    expect(kpi('Phát sinh chờ chấp thuận')).toHaveTextContent('1.250.000.000 đ');
    expect(kpi('Phát sinh chờ chấp thuận')).toHaveTextContent('1 thay đổi · các hợp đồng nhận thầu');
    expect(kpi('Đã chấp thuận chưa vào phụ lục')).toHaveTextContent('640.000.001 đ');
    expect(kpi('Số ngày gia hạn chờ chấp thuận')).toHaveTextContent('20 ngày');
    expect(kpi('Thay đổi quá hạn thông báo')).toHaveClass('ui-so-lieu-loi');
    expect(kpi('Thay đổi quá hạn thông báo')).toHaveTextContent('Thay đổi quá hạn thông báo1');
    const notice = screen.getByText('Hợp đồng chưa khai thời hạn thông báo:').closest('.ui-thong-bao')!;
    expect(notice).toHaveTextContent('HĐTP-GL-01');
    expect(notice).toHaveTextContent('PL-30-HAN-THONG-BAO, CHUA-DOI-CHIEU — chỉ cảnh báo');
    await waitFor(() => expect(screen.getByRole('link', { name: 'Lập thay đổi' })).toHaveAttribute('href', '#/du-an/p1/thay-doi/lap'));
    expect(screen.getByRole('button', { name: /Xuất Excel/ })).toBeInTheDocument();
  });

  it('hàng lọc hợp đồng, loại, trạng thái: gọi lại máy chủ với tham số lọc; ô số liệu tính theo hợp đồng đang lọc; không khớp thì hiện ô trống', async () => {
    const { calls } = mockServer({
      ...routes,
      '/api/du-an/p1/thay-doi': (_init: RequestInit | undefined, url: string) => ({ body: url.includes('trangThai=HUY') ? [] : url.includes('hopDongId=c2') ? [rows[3]] : url.includes('loai=GIA_HAN') ? [rows[2]] : rows }),
    });
    render(<ChangesProjectPage projectId="p1" />);
    const filters = within(await screen.findByRole('group', { name: 'Lọc sổ thay đổi' }));
    await waitFor(() => expect(within(filters.getByLabelText('Hợp đồng')).getByRole('option', { name: 'HĐTP-GL-01 (giao thầu)' })).toBeInTheDocument());
    expect(within(filters.getByLabelText('Loại')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Tất cả loại', 'Phát sinh', 'Điều chỉnh giá', 'Gia hạn']);
    fireEvent.change(filters.getByLabelText('Loại'), { target: { value: 'GIA_HAN' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/du-an/p1/thay-doi?loai=GIA_HAN')).toBe(true));
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Sổ thay đổi hợp đồng của dự án' })).getAllByRole('row')).toHaveLength(2));
    expect(screen.getByText('Gia hạn do mưa lũ')).toBeInTheDocument();
    // Lọc loại không đổi ô số liệu (vẫn tính trên toàn bộ thay đổi của các hợp đồng nhận thầu).
    expect(kpi('Phát sinh chờ chấp thuận')).toHaveTextContent('1.250.000.000 đ');
    fireEvent.change(filters.getByLabelText('Loại'), { target: { value: '' } });
    fireEvent.change(filters.getByLabelText('Hợp đồng'), { target: { value: 'c2' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/du-an/p1/thay-doi?hopDongId=c2')).toBe(true));
    await waitFor(() => expect(kpi('Phát sinh chờ chấp thuận')).toHaveTextContent('(không có quyền xem)'));
    expect(kpi('Phát sinh chờ chấp thuận')).toHaveTextContent('1 thay đổi · của hợp đồng đang lọc');
    fireEvent.change(filters.getByLabelText('Trạng thái'), { target: { value: 'HUY' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/du-an/p1/thay-doi?hopDongId=c2&trangThai=HUY')).toBe(true));
    expect(await screen.findByText('Không có thay đổi nào khớp bộ lọc.')).toBeInTheDocument();
  });

  it('khối "Đầu mối chưa xử lý": phiếu hỏi đáp có ảnh hưởng và lệnh dừng chưa gắn, dẫn tới form lập kèm sẵn căn cứ; chỉ huy trưởng lập được, người chỉ xem thì không có nút lập', async () => {
    mockServer({ ...routes, '/api/toi': CHIEF, '/api/du-an/p1/thay-doi': [] });
    const view = render(<ChangesProjectPage projectId="p1" />);
    const card = within(await screen.findByRole('region', { name: 'Đầu mối chưa xử lý' }));
    const list = within(await card.findByRole('list', { name: 'Phiếu hỏi đáp và lệnh dừng chưa gắn vào thay đổi' }));
    const items = list.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByRole('link', { name: 'Phiếu hỏi đáp HD-0003' })).toHaveAttribute('href', '#/du-an/p1/hien-truong/hoi-dap/h1');
    expect(within(items[0]).getByText('Ảnh hưởng chi phí')).toHaveClass('ui-nhan-cho');
    expect(within(items[0]).queryByText('Ảnh hưởng tiến độ')).toBeNull();
    expect(items[0]).toHaveTextContent('Tăng khối lượng bê tông');
    expect(items[1]).toHaveTextContent('Lệnh dừng thi công ngày 20/10/2026: Mưa lũ ngập hố móng');
    expect(items[1]).toHaveTextContent('6 ngày dừng (tham khảo)');
    await waitFor(() => expect(within(items[1]).getByRole('link', { name: 'Lập thay đổi từ đầu mối này' })).toHaveAttribute('href', '#/du-an/p1/thay-doi/lap/LENH_DUNG/s1'));
    expect(within(items[0]).getByRole('link', { name: 'Lập thay đổi từ đầu mối này' })).toHaveAttribute('href', '#/du-an/p1/thay-doi/lap/RFI/h1');
    expect(screen.getByText('Dự án chưa có thay đổi hợp đồng nào.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Lập thay đổi' })).toBeInTheDocument();
    view.unmount();

    mockServer({ ...routes, '/api/toi': VIEWER, '/api/du-an/p1/thay-doi': [], '/api/du-an/p1/thay-doi/dau-moi': { hoiDap: [], lenhDung: [] } });
    render(<ChangesProjectPage projectId="p1" />);
    expect(await screen.findByText(/Không còn phiếu hỏi đáp có ảnh hưởng hay lệnh dừng thi công nào chưa gắn/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Lập thay đổi' })).toBeNull());
  });
});

describe('M11-5: chi tiết thay đổi (docs/47 mục 6.2)', () => {
  const base = { '/api/toi': EDITOR, '/api/hop-dong/c1/boq': BOQ, '/api/hop-dong/c1/thay-doi/su-kien-can-cu': EVENTS, '/api/hop-dong/c1': CONTRACT, '/api/du-an/p1/thay-doi/dau-moi': LEADS };
  const stepBar = () => screen.queryByRole('group', { name: 'Các bước của thay đổi' });
  const buttons = () => (stepBar() ? within(stepBar()!).queryAllByRole('button').map((b) => b.textContent) : []);

  it('PL-25: đầu trang (số hiệu, trạng thái, 3 ô số liệu), năm thẻ; cảnh báo pháp lý hiện bằng Notice ghi rõ CHUA-DOI-CHIEU; lỗi máy chủ khi trình duyệt hiện ngay cạnh nút', async () => {
    const { calls } = mockServer({
      ...base,
      '/api/thay-doi/td1': detail({ canhBao: ['Phần trọn gói: kiểm tra điều khoản hợp đồng về phát sinh. [PL-25-TRON-GOI]', 'Hợp đồng chưa khai thời hạn thông báo với bên giao thầu nên chưa tính được hạn thông báo.'], hanThongBao: null, hopDongChuaKhaiHanThongBao: true }),
      'POST /api/thay-doi/td1/trinh-duyet': () => ({ status: 400, body: { message: 'Thay đổi chưa đủ điều kiện.', chiTiet: ['Dòng 1: công việc mới phải có căn cứ đơn giá.'] } }),
    });
    render(<ChangeDetailPage id="td1" tab="noi-dung" />);
    expect(await screen.findByRole('heading', { level: 1, name: /PS-001 — Bổ sung bê tông thân trụ T3/ })).toBeInTheDocument();
    expect(within(screen.getByRole('heading', { level: 1 })).getByText('Nháp')).toHaveClass('ui-nhan', 'ui-nhan-nhap');
    const crumbs = within(screen.getByRole('navigation', { name: 'Vị trí' }));
    expect(crumbs.getByRole('link', { name: 'Thay đổi hợp đồng' })).toHaveAttribute('href', '#/du-an/p1/thay-doi');
    expect(crumbs.getByRole('link', { name: 'Hợp đồng HĐ-GL-01' })).toHaveAttribute('href', '#/hop-dong/c1/thay-doi');
    expect(document.querySelectorAll('.ui-so-lieu')).toHaveLength(3);
    expect(kpi('Giá trị đề nghị')).toHaveTextContent('26.250.000 đ');
    expect(kpi('Giá trị chấp thuận')).toHaveTextContent('Chưa có quyết định');
    expect(kpi('Giá trị chấp thuận')).toHaveTextContent('chưa chấp thuận thì chưa thanh toán'); // TC-PL-018
    expect(kpi('Hạn thông báo')).toHaveTextContent('Chưa tính');
    const tabs = within(screen.getByRole('navigation', { name: 'Các phần của thay đổi' }));
    expect(tabs.getAllByRole('link').map((a) => a.textContent)).toEqual(['Nội dung', 'Dòng', 'Duyệt', 'Tệp', 'Lịch sử']);
    expect(tabs.getByRole('link', { name: 'Nội dung' })).toHaveAttribute('aria-current', 'page');
    expect(tabs.getByRole('link', { name: 'Dòng' })).toHaveAttribute('href', '#/thay-doi/td1/dong');

    const legal = screen.getByText('Cảnh báo pháp lý PL-25-TRON-GOI (CHUA-DOI-CHIEU):').closest('.ui-thong-bao')!;
    expect(legal).toHaveClass('ui-thong-bao-cho');
    expect(legal).toHaveAttribute('role', 'note');
    expect(legal).toHaveTextContent('Phần trọn gói: kiểm tra điều khoản hợp đồng về phát sinh.');
    expect(legal).toHaveTextContent('Quy tắc chưa đối chiếu văn bản gốc — chỉ cảnh báo, không chặn.');
    expect(legal).not.toHaveTextContent('[PL-25-TRON-GOI]');
    expect(screen.getByText(/Hợp đồng chưa khai thời hạn thông báo với bên giao thầu/).closest('.ui-thong-bao')).toHaveClass('ui-thong-bao-cho');

    expect(buttons()).toEqual(['Trình duyệt', 'Hủy thay đổi']);
    fireEvent.click(screen.getByRole('button', { name: 'Trình duyệt' }));
    const error = await within(stepBar()!).findByRole('alert');
    expect(error).toHaveTextContent('Thay đổi chưa đủ điều kiện. Dòng 1: công việc mới phải có căn cứ đơn giá.');
    expect(error).toHaveClass('ui-chu-loi');
    expect(error.closest('.ui-hanh-dong')).toContainElement(screen.getByRole('button', { name: 'Trình duyệt' }));
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(['/api/thay-doi/td1/trinh-duyet']);
    // Thẻ Nội dung: thông tin và căn cứ.
    expect(screen.getByRole('heading', { name: 'Thông tin' })).toBeInTheDocument();
    expect(await screen.findByLabelText('Phiếu hỏi đáp HD-0003: Cao độ đỉnh trụ T3')).toBeChecked();
  });

  it('nút theo trạng thái và quyền: giám đốc dự án duyệt, trả lại (bắt buộc lý do); phòng hợp đồng gửi, hủy; hợp đồng giao thầu không có nút gửi; đã hủy thì không còn nút', async () => {
    const waiting = detail({ trangThai: 'CHO_DUYET', nguoiLapId: 'u9', trinhLuc: '2026-11-04T03:00:00.000Z', capDuyet: [{ cap: 1, vaiTro: 'GIAM_DOC_DU_AN', daDuyet: false, nguoi: null, luc: null, yKien: null }] });
    const server = mockServer({ ...base, '/api/toi': DIRECTOR, '/api/thay-doi/td1': waiting, 'POST /api/thay-doi/td1/duyet': waiting, 'POST /api/thay-doi/td1/tra-lai': waiting });
    const view = render(<ChangeDetailPage id="td1" tab="noi-dung" />);
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(buttons()).toEqual(['Duyệt', 'Trả lại']));
    expect(screen.queryByRole('form', { name: 'Sửa thông tin và căn cứ' })).toBeNull();
    // M11-5b: duyệt, trả lại, hủy mở hộp thoại của phần mềm (không dùng window.prompt, window.confirm của trình duyệt).
    const prompt = vi.spyOn(window, 'prompt');
    fireEvent.click(screen.getByRole('button', { name: 'Duyệt' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Duyệt thay đổi' })).getByRole('button', { name: 'Xác nhận duyệt' }));
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/thay-doi/td1/duyet')).toBe(true));
    expect(jsonOf(server.calls.find((c) => c.url === '/api/thay-doi/td1/duyet')!.body)).toEqual({});
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Trả lại' }));
    const back = within(screen.getByRole('dialog', { name: 'Trả lại thay đổi' }));
    fireEvent.change(back.getByLabelText(/Lý do trả lại/), { target: { value: '  ' } });
    fireEvent.click(back.getByRole('button', { name: 'Xác nhận trả lại' }));
    expect(await back.findByRole('alert')).toHaveTextContent('Cần ghi lý do.');
    expect(server.calls.some((c) => c.url === '/api/thay-doi/td1/tra-lai')).toBe(false);
    fireEvent.change(back.getByLabelText(/Lý do trả lại/), { target: { value: ' Thiếu bản vẽ kèm theo ' } });
    fireEvent.click(back.getByRole('button', { name: 'Xác nhận trả lại' }));
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/thay-doi/td1/tra-lai')).toBe(true));
    expect(jsonOf(server.calls.find((c) => c.url === '/api/thay-doi/td1/tra-lai')!.body)).toEqual({ lyDo: 'Thiếu bản vẽ kèm theo' });
    view.unmount();

    // Người lập (phòng hợp đồng) ở trạng thái chờ duyệt: không có nút duyệt, chỉ hủy được.
    mockServer({ ...base, '/api/thay-doi/td1': waiting });
    const editorView = render(<ChangeDetailPage id="td1" tab="noi-dung" />);
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(buttons()).toEqual(['Hủy thay đổi']));
    editorView.unmount();

    const approved = detail({ trangThai: 'DA_DUYET' });
    const sendServer = mockServer({ ...base, '/api/thay-doi/td1': approved, 'POST /api/thay-doi/td1/gui': approved, 'POST /api/thay-doi/td1/huy': approved });
    const sendView = render(<ChangeDetailPage id="td1" tab="noi-dung" />);
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(buttons()).toEqual(['Gửi bên giao thầu', 'Hủy thay đổi']));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Gửi bên giao thầu' }));
    await waitFor(() => expect(sendServer.calls.some((c) => c.method === 'POST' && c.url === '/api/thay-doi/td1/gui')).toBe(true));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Gửi thay đổi cho bên giao thầu?'));
    fireEvent.click(screen.getByRole('button', { name: 'Hủy thay đổi' }));
    const cancel = within(screen.getByRole('dialog', { name: 'Hủy thay đổi' }));
    fireEvent.change(cancel.getByLabelText(/Lý do hủy/), { target: { value: 'Chủ đầu tư rút yêu cầu' } });
    fireEvent.click(cancel.getByRole('button', { name: 'Xác nhận hủy' }));
    await waitFor(() => expect(sendServer.calls.some((c) => c.url === '/api/thay-doi/td1/huy')).toBe(true));
    expect(jsonOf(sendServer.calls.find((c) => c.url === '/api/thay-doi/td1/huy')!.body)).toEqual({ lyDo: 'Chủ đầu tư rút yêu cầu' });
    expect(prompt).not.toHaveBeenCalled();
    sendView.unmount();

    mockServer({ ...base, '/api/thay-doi/td1': detail({ trangThai: 'DA_DUYET', hopDongId: 'c1', chieuHopDong: 'GIAO_THAU' }) });
    const ownView = render(<ChangeDetailPage id="td1" tab="duyet" />);
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(buttons()).toEqual(['Hủy thay đổi']));
    expect(screen.getByText('Hợp đồng giao thầu không có bước gửi: duyệt đủ các cấp nội bộ là quyết định của 368.')).toBeInTheDocument();
    ownView.unmount();

    mockServer({ ...base, '/api/thay-doi/td1': detail({ trangThai: 'HUY', lyDoHuy: 'Chủ đầu tư rút yêu cầu' }) });
    render(<ChangeDetailPage id="td1" tab="noi-dung" />);
    expect(await screen.findByText('Thay đổi đã hủy. Lý do: Chủ đầu tư rút yêu cầu')).toBeInTheDocument();
    await waitFor(() => expect(stepBar()).toBeNull());
    expect(screen.queryByText('Ghi đã thông báo cho bên giao thầu')).toBeNull();
  });

  it('chỉ huy trưởng: nháp của mình thì sửa, hủy được nhưng không trình; nháp của người khác chỉ xem; hợp đồng giao thầu bị che giá thì hiện "(không có quyền xem)" và không có form sửa dòng', async () => {
    mockServer({ ...base, '/api/toi': CHIEF, '/api/thay-doi/td1': detail({ nguoiLapId: 'u3' }) });
    const own = render(<ChangeDetailPage id="td1" tab="noi-dung" />);
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(buttons()).toEqual(['Hủy thay đổi']));
    expect(screen.getByRole('form', { name: 'Sửa thông tin và căn cứ' })).toBeInTheDocument();
    expect(screen.queryByText('Ghi đã thông báo cho bên giao thầu')).toBeNull();
    own.unmount();

    mockServer({ ...base, '/api/toi': CHIEF, '/api/thay-doi/td1': detail({ nguoiLapId: 'u1' }) });
    const other = render(<ChangeDetailPage id="td1" tab="dong" />);
    await screen.findByRole('table', { name: 'Dòng phát sinh' });
    await waitFor(() => expect(stepBar()).toBeNull());
    expect(screen.queryByRole('form', { name: 'Sửa dòng phát sinh' })).toBeNull();
    other.unmount();

    const hidden = detail({
      nguoiLapId: 'u3', hopDongId: 'c2', soHopDong: 'HĐTP-GL-01', chieuHopDong: 'GIAO_THAU', trangThai: 'CHAP_THUAN', giaTriDeNghi: null, giaTriChapThuan: null, soNgayChapThuan: 0, ngayQuyetDinh: '2026-11-20T00:00:00.000Z', daCheDonGia: true,
      dong: [line({ unitPrice: null, amount: null, khoiLuongChapThuan: '10.5000', approvedUnitPrice: null, approvedAmount: null, daCheDonGia: true })],
    });
    mockServer({ ...base, '/api/toi': CHIEF, '/api/thay-doi/td1': hidden, '/api/hop-dong/c2': { ...CONTRACT, id: 'c2', direction: 'GIAO_THAU', subcontracts: [] } });
    render(<ChangeDetailPage id="td1" tab="dong" />);
    const table = await screen.findByRole('table', { name: 'Dòng phát sinh' });
    expect(kpi('Giá trị đề nghị')).toHaveTextContent('(không có quyền xem)');
    expect(kpi('Giá trị chấp thuận')).toHaveTextContent('(không có quyền xem)');
    const row = within(table).getByText('Bê tông thân trụ').closest('tr')!;
    expect(within(row).getAllByText('(không có quyền xem)')).toHaveLength(4); // đơn giá, thành tiền đề nghị và chấp thuận
    expect(within(row).getAllByText('10,5')).toHaveLength(2); // khối lượng không phải số tiền nên vẫn hiện
    expect(table).not.toHaveTextContent('26.250.000');
    expect(screen.queryByRole('form', { name: 'Sửa dòng phát sinh' })).toBeNull();
  });

  it('PL-25: thẻ Dòng — bảng dòng phát sinh hiện số máy chủ tính; sửa dòng BOQ có sẵn, thêm công việc mới, lưu gửi đúng thân yêu cầu; thiếu đơn giá công việc mới thì báo ngay cạnh nút', async () => {
    const saved = detail({ dong: [line(), line({ id: 'l2', dongBoqKey: null, congViecMoi: true, ma: 'PS.01', noiDung: 'Khoan cấy thép chờ', donVi: 'cái', muc: null, hangMucId: null, khoiLuong: '40.0000', unitPrice: '150000', canCuDonGia: 'DON_GIA_MOI', amount: '6000000' })], giaTriDeNghi: '32250000' });
    let stored = detail();
    const { calls } = mockServer({
      ...base,
      '/api/thay-doi/td1': () => ({ body: stored }),
      'PUT /api/thay-doi/td1': () => {
        stored = saved;
        return { body: saved };
      },
    });
    render(<ChangeDetailPage id="td1" tab="dong" />);
    const table = await screen.findByRole('table', { name: 'Dòng phát sinh' });
    const note = screen.getByText('PL-25 (CHUA-DOI-CHIEU):').closest('.ui-thong-bao')!;
    expect(note).toHaveTextContent('Phần mềm không tự chọn hay tự tính đơn giá phát sinh.');
    const row = within(table).getByText('Bê tông thân trụ').closest('tr')!;
    expect(within(row).getByText('10,5')).toHaveClass('num');
    expect(within(row).getByText('2.500.000')).toHaveClass('num');
    expect(row).toHaveTextContent('Đơn giá hợp đồng');
    expect(within(table).getAllByText('26.250.000')).toHaveLength(2); // thành tiền dòng và tổng — số của máy chủ

    const form = within(await screen.findByRole('form', { name: 'Sửa dòng phát sinh' }));
    expect(form.getByLabelText('Khối lượng tăng giảm 1')).toHaveValue('10,5');
    await waitFor(() => expect(within(form.getByLabelText('Dòng BOQ 1')).getByRole('option', { name: 'AF.GL-02 — Cốt thép thân trụ' })).toBeInTheDocument());
    expect(form.getByLabelText('Dòng BOQ 1')).toHaveValue('k1');
    expect(form.getByText('Hợp đồng: 800 m3 · đơn giá 2.500.000 đồng')).toBeInTheDocument();
    // Dòng đã lưu theo đơn giá hợp đồng: có đơn giá nên hiện ô căn cứ.
    expect(form.getByLabelText('Căn cứ đơn giá 1')).toHaveValue('DON_GIA_HOP_DONG');
    fireEvent.change(form.getByLabelText('Khối lượng tăng giảm 1'), { target: { value: '-12,5' } });
    fireEvent.change(form.getByLabelText('Đơn giá đề nghị 1 (đồng)'), { target: { value: '' } });
    expect(form.queryByLabelText('Căn cứ đơn giá 1')).toBeNull(); // để trống đơn giá = đơn giá hợp đồng, không cần chọn căn cứ

    fireEvent.click(form.getByRole('button', { name: 'Thêm công việc mới' }));
    await waitFor(() => expect(within(form.getByLabelText('Phần hợp đồng 2')).getByRole('option', { name: 'P2 — Lán trại (trọn gói)' })).toBeInTheDocument());
    fireEvent.change(form.getByLabelText('Phần hợp đồng 2'), { target: { value: 'part1' } });
    fireEvent.change(form.getByLabelText('Nội dung công việc 2'), { target: { value: 'Khoan cấy thép chờ' } });
    fireEvent.change(form.getByLabelText('Đơn vị 2'), { target: { value: 'cái' } });
    fireEvent.change(form.getByLabelText('Khối lượng tăng giảm 2'), { target: { value: '40' } });
    fireEvent.click(form.getByRole('button', { name: 'Lưu dòng' }));
    expect(await form.findByRole('alert')).toHaveTextContent('Cần ghi đơn giá đề nghị cho dòng 2: phần mềm không tự chọn đơn giá cho công việc mới.');
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    fireEvent.change(form.getByLabelText('Đơn giá đề nghị 2 (đồng)'), { target: { value: '150.000' } });
    expect(form.getByText('150.000 đồng')).toBeInTheDocument();
    fireEvent.change(form.getByLabelText('Căn cứ đơn giá 2'), { target: { value: 'DON_GIA_MOI' } });
    fireEvent.change(form.getByLabelText('Ghi chú căn cứ 2'), { target: { value: 'Báo giá giả lập' } });
    fireEvent.click(form.getByRole('button', { name: 'Lưu dòng' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(jsonOf(calls.find((c) => c.method === 'PUT')!.body)).toEqual({
      tieuDe: 'Bổ sung bê tông thân trụ T3', moTa: 'Chủ đầu tư yêu cầu nâng cao độ đỉnh trụ.', nguonGoc: 'CDT_YEU_CAU', ngaySuViec: '2026-11-02', canCu: [{ loai: 'RFI', banGhiId: 'h1' }],
      dong: [
        { dongBoqKey: 'k1', khoiLuong: '-12.5', donGia: null, canCuDonGia: null, ghiChuCanCu: null },
        { dongBoqKey: null, phanId: 'part1', ma: null, noiDung: 'Khoan cấy thép chờ', donVi: 'cái', muc: null, hangMucId: null, khoiLuong: '40', donGia: '150000', canCuDonGia: 'DON_GIA_MOI', ghiChuCanCu: 'Báo giá giả lập' },
      ],
    });
    // Sau khi lưu: bảng và ô nhập theo số máy chủ trả về (giao diện không tự tính thành tiền).
    const added = (await within(screen.getByRole('table', { name: 'Dòng phát sinh' })).findByText('Khoan cấy thép chờ')).closest('tr')!;
    expect(within(added).getByText('Công việc mới')).toHaveClass('ui-nhan-tin');
    expect(added).toHaveTextContent('6.000.000');
    expect(kpi('Giá trị đề nghị')).toHaveTextContent('32.250.000 đ');
    await waitFor(() => expect(form.getByLabelText('Khối lượng tăng giảm 1')).toHaveValue('10,5'));
    fireEvent.click(form.getByRole('button', { name: 'Bỏ dòng 2' }));
    expect(form.queryByLabelText('Nội dung công việc 2')).toBeNull();
  });

  it('thẻ Nội dung khi còn nháp: sửa tiêu đề, chọn thêm căn cứ từ phiếu hỏi đáp, sự việc, lệnh dừng — lưu không gửi dòng (dòng giữ nguyên)', async () => {
    const { calls } = mockServer({ ...base, '/api/thay-doi/td1': detail(), 'PUT /api/thay-doi/td1': detail() });
    render(<ChangeDetailPage id="td1" tab="noi-dung" />);
    const form = within(await screen.findByRole('form', { name: 'Sửa thông tin và căn cứ' }));
    expect(form.getByLabelText('Ngày xảy ra sự việc')).toHaveValue('2026-11-02');
    fireEvent.change(form.getByLabelText('Tiêu đề'), { target: { value: 'Bổ sung bê tông thân trụ T3, T4' } });
    fireEvent.click(await form.findByLabelText('Lệnh dừng thi công: Mưa lũ ngập hố móng (đã cho thi công lại, 6 ngày)'));
    fireEvent.click(form.getByLabelText('Sự việc nhật ký 01/11/2026: Tư vấn thiết kế đổi cao độ đỉnh trụ'));
    fireEvent.click(form.getByRole('button', { name: 'Lưu thông tin' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(jsonOf(calls.find((c) => c.method === 'PUT')!.body)).toEqual({
      tieuDe: 'Bổ sung bê tông thân trụ T3, T4', moTa: 'Chủ đầu tư yêu cầu nâng cao độ đỉnh trụ.', nguonGoc: 'CDT_YEU_CAU', ngaySuViec: '2026-11-02',
      canCu: [{ loai: 'RFI', banGhiId: 'h1' }, { loai: 'LENH_DUNG', banGhiId: 's1' }, { loai: 'SU_VIEC_NHAT_KY', banGhiId: 'i1' }],
    });
    // Phòng hợp đồng đẩy được thay đổi phát sinh của hợp đồng nhận thầu xuống hợp đồng thầu phụ.
    expect(await screen.findByRole('button', { name: 'Tạo thay đổi cho thầu phụ' })).toBeInTheDocument();
    expect(within(screen.getByLabelText('Hợp đồng thầu phụ')).getByRole('option', { name: 'HĐTP-GL-01' })).toBeInTheDocument();
  });

  it('thẻ Duyệt: các cấp cần và đã duyệt; ghi quyết định của bên giao thầu — chấp thuận một phần gửi số được chấp thuận từng dòng, thiếu ngày thì báo cạnh nút, thiếu tệp chỉ cảnh báo', async () => {
    const sent = detail({
      trangThai: 'DA_GUI', trinhLuc: '2026-11-04T03:00:00.000Z', guiLuc: '2026-11-06T03:00:00.000Z', nguoiTrinh: 'Phòng hợp đồng giả lập', nguoiGui: 'Phòng hợp đồng giả lập',
      capDuyet: [{ cap: 1, vaiTro: 'GIAM_DOC_DU_AN', daDuyet: true, nguoi: 'Giám đốc dự án giả lập', luc: '2026-11-05T03:00:00.000Z', yKien: 'Đồng ý' }, { cap: 2, vaiTro: 'BAN_GIAM_DOC', daDuyet: true, nguoi: 'Ban giám đốc giả lập', luc: '2026-11-05T08:00:00.000Z', yKien: null }],
      lichSuDuyet: [{ lanTrinh: 1, cap: 1, vaiTro: 'GIAM_DOC_DU_AN', quyetDinh: 'TRA_LAI', nguoi: 'Giám đốc dự án giả lập', luc: '2026-11-03T03:00:00.000Z', yKien: 'Thiếu bản vẽ' }],
      kiemTraPhapLy: [{ maQuyTac: 'PL-25-CAN-CU-DON-GIA', phienBanQuyTac: 1, ketQua: 'CANH_BAO', noiDung: 'Kiểm tra căn cứ xác định đơn giá theo hợp đồng và quy định.', luc: '2026-11-06T03:00:00.000Z' }],
    });
    const { calls } = mockServer({ ...base, '/api/thay-doi/td1': sent, 'POST /api/thay-doi/td1/ket-qua': sent });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<ChangeDetailPage id="td1" tab="duyet" />);
    const levels = await screen.findByRole('table', { name: 'Các cấp duyệt nội bộ' });
    const second = within(levels).getByText('Cấp 2').closest('tr')!;
    expect(second).toHaveTextContent('Ban giám đốc');
    expect(within(second).getByText('Đã duyệt')).toHaveClass('ui-nhan-dat');
    expect(within(levels).getByText('Cấp 1').closest('tr')).toHaveTextContent('Giám đốc dự ánĐã duyệtGiám đốc dự án giả lập');
    expect(screen.getByRole('list', { name: 'Lịch sử duyệt' })).toHaveTextContent('Lần trình 1, cấp 1 (Giám đốc dự án): Trả lại — Giám đốc dự án giả lập');
    expect(screen.getByRole('link', { name: 'Ghi quyết định của bên giao thầu' })).toHaveAttribute('href', '#/thay-doi/td1/duyet');
    const rules = screen.getByRole('table', { name: 'Kết quả kiểm tra quy tắc pháp lý' });
    expect(within(rules).getByText('PL-25-CAN-CU-DON-GIA').closest('tr')).toHaveTextContent('Cảnh báo');
    expect(screen.getByText(/PL-25, PL-26, PL-27, PL-30 .* đang ở trạng thái CHUA-DOI-CHIEU/)).toBeInTheDocument();

    const form = within(screen.getByRole('form', { name: 'Ghi quyết định của bên giao thầu' }));
    expect(form.getByText(/Chưa đính kèm tệp văn bản quyết định/).closest('.ui-thong-bao')).toHaveClass('ui-thong-bao-cho');
    expect(form.queryByLabelText('Khối lượng được chấp thuận — Bê tông thân trụ')).toBeNull(); // chấp thuận toàn bộ: lấy nguyên số đề nghị
    fireEvent.change(form.getByLabelText('Kết quả'), { target: { value: 'CHAP_THUAN_MOT_PHAN' } });
    expect(form.getByLabelText('Khối lượng được chấp thuận — Bê tông thân trụ')).toHaveValue('10,5');
    expect(form.getByLabelText('Đơn giá được chấp thuận (đồng) — Bê tông thân trụ')).toHaveValue('2500000');
    fireEvent.change(form.getByLabelText('Khối lượng được chấp thuận — Bê tông thân trụ'), { target: { value: '8' } });
    fireEvent.change(form.getByLabelText('Số văn bản quyết định'), { target: { value: '123/QĐ-GL' } });
    fireEvent.click(form.getByRole('button', { name: 'Ghi quyết định' }));
    expect(await form.findByRole('alert')).toHaveTextContent('Cần ghi ngày quyết định.');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.change(form.getByLabelText('Ngày quyết định'), { target: { value: '2026-11-20' } });
    fireEvent.click(form.getByRole('button', { name: 'Ghi quyết định' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/thay-doi/td1/ket-qua')).toBe(true));
    expect(jsonOf(calls.find((c) => c.url === '/api/thay-doi/td1/ket-qua')!.body)).toEqual({ ketQua: 'CHAP_THUAN_MOT_PHAN', ngay: '2026-11-20', soVanBan: '123/QĐ-GL', ghiChu: null, dong: [{ id: 'l1', khoiLuong: '8', donGia: '2500000' }] });
  });

  it('PL-30: ghi đã thông báo cho bên giao thầu (ngày, văn bản); quá hạn thông báo hiện cảnh báo đỏ và ô số liệu đỏ, không chặn; người không có quyền ghi kết quả chỉ thấy quyết định đã ghi', async () => {
    const overdue = detail({ trangThai: 'DA_GUI', quaHanThongBao: true, hanThongBao: '2026-11-10T00:00:00.000Z', canhBao: ['Quá hạn thông báo với bên giao thầu mà chưa ghi đã thông báo.'] });
    const { calls } = mockServer({ ...base, '/api/thay-doi/td1': overdue, 'POST /api/thay-doi/td1/da-thong-bao': overdue });
    const view = render(<ChangeDetailPage id="td1" tab="noi-dung" />);
    expect((await screen.findByText('Quá hạn thông báo với bên giao thầu mà chưa ghi đã thông báo.')).closest('.ui-thong-bao')).toHaveClass('ui-thong-bao-loi');
    expect(kpi('Hạn thông báo')).toHaveClass('ui-so-lieu-loi');
    expect(kpi('Hạn thông báo')).toHaveTextContent('10/11/2026');
    const form = within(screen.getByRole('form', { name: 'Ghi đã thông báo' }));
    fireEvent.click(form.getByRole('button', { name: 'Ghi đã thông báo' }));
    expect(await form.findByRole('alert')).toHaveTextContent('Cần ghi ngày đã thông báo.');
    fireEvent.change(form.getByLabelText('Ngày đã thông báo'), { target: { value: '2026-11-12' } });
    fireEvent.change(form.getByLabelText('Văn bản thông báo'), { target: { value: ' CV 45/XL368-GL ' } });
    fireEvent.click(form.getByRole('button', { name: 'Ghi đã thông báo' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/thay-doi/td1/da-thong-bao')).toBe(true));
    expect(jsonOf(calls.find((c) => c.url === '/api/thay-doi/td1/da-thong-bao')!.body)).toEqual({ ngay: '2026-11-12', vanBan: 'CV 45/XL368-GL' });
    view.unmount();

    const decided = detail({ trangThai: 'CHAP_THUAN', giaTriChapThuan: '26250000', soNgayChapThuan: 0, ngayQuyetDinh: '2026-11-20T00:00:00.000Z', soVanBanQuyetDinh: '123/QĐ-GL', nguoiGhiQuyetDinh: 'Phòng hợp đồng giả lập', duocThanhToan: true, ngayThongBao: '2026-11-12T00:00:00.000Z' });
    mockServer({ ...base, '/api/toi': VIEWER, '/api/thay-doi/td1': decided });
    render(<ChangeDetailPage id="td1" tab="duyet" />);
    expect(await screen.findByText('123/QĐ-GL')).toBeInTheDocument();
    expect(kpi('Giá trị chấp thuận')).toHaveTextContent('26.250.000 đ');
    expect(kpi('Giá trị chấp thuận')).toHaveTextContent('được đưa vào kỳ thanh toán'); // TC-PL-018
    expect(kpi('Hạn thông báo')).toHaveTextContent('đã thông báo 12/11/2026');
    expect(screen.queryByRole('form', { name: 'Ghi quyết định của bên giao thầu' })).toBeNull();
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Ghi đã thông báo' })).toBeNull());
  });

  it('PL-27, PL-26: thay đổi đã trình duyệt — dòng gia hạn theo mốc và dòng điều chỉnh giá chỉ HIỂN THỊ (không có ô nhập; nhập khi còn nháp: M11-6); ô số liệu của gia hạn là số ngày; ghi chú PL-26 ghi CHUA-DOI-CHIEU', async () => {
    const extension = detail({
      id: 'td3', so: 'GH-003', loai: 'GIA_HAN', trangThai: 'CHO_DUYET', tieuDe: 'Gia hạn do mưa lũ', giaTriDeNghi: '0', soNgayDeNghi: 20, dong: [],
      giaHan: [{ id: 'g1', mocId: 'm1', maMoc: 'HT', tenMoc: 'Hoàn thành toàn bộ công trình', soNgay: 20, soNgayChapThuan: null }],
      canhBao: ['Gia hạn chưa gắn căn cứ nào. [PL-27-CAN-CU-GIA-HAN]'],
    });
    mockServer({ ...base, '/api/thay-doi/td3': extension });
    const view = render(<ChangeDetailPage id="td3" tab="dong" />);
    const table = await screen.findByRole('table', { name: 'Dòng gia hạn theo mốc' });
    expect(within(table).getByText('Hoàn thành toàn bộ công trình').closest('tr')).toHaveTextContent('HTHoàn thành toàn bộ công trình20—');
    expect(kpi('Số ngày đề nghị')).toHaveTextContent('20 ngày');
    expect(kpi('Số ngày chấp thuận')).toHaveTextContent('Chưa có quyết định');
    expect(screen.queryByText('Giá trị đề nghị', { selector: '.ui-so-lieu-nhan' })).toBeNull();
    expect(screen.getByText('Cảnh báo pháp lý PL-27-CAN-CU-GIA-HAN (CHUA-DOI-CHIEU):')).toBeInTheDocument();
    // Đã trình duyệt: thẻ Dòng của gia hạn không có form nhập, không có nút thêm dòng (số đề nghị đã chụp).
    expect(screen.queryByRole('form', { name: /Sửa dòng/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Thêm|Lưu dòng/ })).toBeNull();
    expect(document.querySelectorAll('.ui-bang input, .ui-bang select')).toHaveLength(0);
    view.unmount();

    const price = detail({
      id: 'td5', so: 'DCG-004', loai: 'DIEU_CHINH_GIA', trangThai: 'CHO_DUYET', tieuDe: 'Bù giá thép', giaTriDeNghi: '-40000000', dong: [],
      dieuChinhGia: [
        { id: 'p1', cach: 'DON_GIA', maPhan: 'P1', loaiGia: 'DON_GIA_DIEU_CHINH', dongBoqKey: 'k1', dienGiai: 'Bê tông thân trụ', tuNgay: '2026-10-01T00:00:00.000Z', denNgay: '2026-12-31T00:00:00.000Z', kyThanhToanId: null, donGiaHopDong: '2500000', donGia: '2650000', donGiaChapThuan: null, soTien: null, soTienChapThuan: null },
        { id: 'p2', cach: 'SO_TIEN', maPhan: null, loaiGia: null, dongBoqKey: null, dienGiai: 'Bù giá thép quý III', tuNgay: null, denNgay: null, kyThanhToanId: null, donGiaHopDong: null, donGia: null, donGiaChapThuan: null, soTien: '-40000000', soTienChapThuan: null },
      ],
    });
    mockServer({ ...base, '/api/thay-doi/td5': price });
    render(<ChangeDetailPage id="td5" tab="dong" />);
    const priceTable = await screen.findByRole('table', { name: 'Dòng điều chỉnh giá' });
    expect(within(priceTable).getByText('Bê tông thân trụ').closest('tr')).toHaveTextContent('Theo đơn giáBê tông thân trụPhần P1 · đơn giá điều chỉnh01/10/2026 – 31/12/20262.500.0002.650.000');
    expect(within(priceTable).getByText('-40.000.000')).toHaveClass('num');
    expect(within(priceTable).getByText('Bù giá thép quý III').closest('tr')).toHaveTextContent('Chưa đưa vào kỳ');
    expect(screen.getByText('PL-26 (CHUA-DOI-CHIEU):').closest('.ui-thong-bao')).toHaveTextContent('Phần mềm không tính công thức điều chỉnh giá theo chỉ số');
    expect(kpi('Giá trị đề nghị')).toHaveTextContent('-40.000.000 đ');
    expect(screen.queryByRole('form', { name: /Sửa dòng/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Thêm|Lưu dòng/ })).toBeNull();
    expect(document.querySelectorAll('.ui-bang input, .ui-bang select')).toHaveLength(0);
  });

  it('thẻ Tệp và thẻ Lịch sử: tải tệp lên gắn vào thay đổi; lịch sử thao tác có nhãn tiếng Việt, người, ghi chú', async () => {
    const files = [{ id: 'f1', fileName: 'anh-tru-t3-gia-lap.jpg', createdAt: '2026-11-03T02:10:00.000Z' }];
    const { calls } = mockServer({ ...base, '/api/thay-doi/td1': detail({ soTepDinhKem: 1 }), '/api/tep': files, 'POST /api/tep': { id: 'f2' } });
    const view = render(<ChangeDetailPage id="td1" tab="tep" />);
    expect(await screen.findByRole('button', { name: 'anh-tru-t3-gia-lap.jpg' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tệp (1)' })).toHaveAttribute('aria-current', 'page');
    expect(calls.some((c) => c.url === '/api/tep?doiTuong=ContractChange&doiTuongId=td1')).toBe(true);
    fireEvent.change(screen.getByLabelText('Tệp đính kèm'), { target: { files: [new File(['x'], 'quyet-dinh-gia-lap.pdf')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Tải lên' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/tep')).toBe(true));
    const sent = calls.find((c) => c.method === 'POST' && c.url === '/api/tep')!.body as FormData;
    expect(sent.get('doiTuong')).toBe('ContractChange');
    expect(sent.get('doiTuongId')).toBe('td1');
    view.unmount();

    mockServer({ ...base, '/api/thay-doi/td1': detail(), '/api/thay-doi/td1/lich-su': [
      { thaoTac: 'LAP', luc: '2026-11-03T02:00:00.000Z', nguoi: 'Phòng hợp đồng giả lập', ghiChu: null },
      { thaoTac: 'TRA_LAI', luc: '2026-11-04T02:00:00.000Z', nguoi: 'Giám đốc dự án giả lập', ghiChu: 'Thiếu bản vẽ' },
    ] });
    render(<ChangeDetailPage id="td1" tab="lich-su" />);
    const items = within(await screen.findByRole('list', { name: 'Lịch sử thao tác' })).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent(/03\/11\/2026 .* — Lập — Phòng hợp đồng giả lập/);
    expect(items[1]).toHaveTextContent(/— Trả lại — Giám đốc dự án giả lập: Thiếu bản vẽ/);
  });
});

describe('M11-5: thẻ "Thay đổi" trong chi tiết hợp đồng (docs/47 mục 6.3)', () => {
  const rows = [
    header({ id: 'td1', so: 'PS-001', trangThai: 'DA_GUI' }),
    header({ id: 'td2', so: 'PS-002', tieuDe: 'Gia cố mái taluy mố M1', trangThai: 'CHAP_THUAN', giaTriDeNghi: '800000000', giaTriChapThuan: '800000000', duocThanhToan: true }),
    header({ id: 'td3', so: 'PS-003', tieuDe: 'Bổ sung lan can', trangThai: 'CHAP_THUAN_MOT_PHAN', giaTriDeNghi: '90000000', giaTriChapThuan: '60000000', duocThanhToan: true }),
    header({ id: 'td4', so: 'PS-004', tieuDe: 'Đã nằm trong phụ lục nháp', trangThai: 'CHAP_THUAN', giaTriChapThuan: '10000000', phuLucId: 'v1' }),
  ];
  const routes = { '/api/toi': EDITOR, '/api/du-an/p1/thay-doi': rows };

  it('chi tiết hợp đồng có thẻ "Thay đổi" ngay sau thẻ phiên bản, phụ lục; hiện danh sách thay đổi của đúng hợp đồng', async () => {
    const { calls } = mockServer({ ...routes, '/api/hop-dong/c1': CONTRACT });
    render(<ContractPage id="c1" tab="thay-doi" />);
    const tabs = within(await screen.findByRole('navigation', { name: 'Các phần của hợp đồng' }));
    const labels = tabs.getAllByRole('link').map((a) => a.textContent);
    expect(labels.slice(labels.indexOf('Phiên bản, phụ lục'), labels.indexOf('Phiên bản, phụ lục') + 2)).toEqual(['Phiên bản, phụ lục', 'Thay đổi']);
    expect(tabs.getByRole('link', { name: 'Thay đổi' })).toHaveAttribute('aria-current', 'page');
    expect(labels[labels.indexOf('Thay đổi') + 1]).toBe('Mốc'); // M11-6: thẻ Mốc ngay sau thẻ Thay đổi
    const table = await screen.findByRole('table', { name: 'Thay đổi của hợp đồng' });
    expect(calls.some((c) => c.url === '/api/du-an/p1/thay-doi?hopDongId=c1')).toBe(true);
    expect(within(table).getByRole('link', { name: 'PS-002' })).toHaveAttribute('href', '#/thay-doi/td2');
    expect(within(table).queryByRole('columnheader', { name: 'Hợp đồng' })).toBeNull();
    expect(within(table).getByText('Đã nằm trong phụ lục nháp').closest('tr')).toHaveTextContent('Trong phụ lục chưa hiệu lực');
    expect(await screen.findByRole('link', { name: 'Lập thay đổi' })).toHaveAttribute('href', '#/du-an/p1/thay-doi/lap/hop-dong/c1');
  });

  it('tạo phụ lục từ thay đổi đã chấp thuận: chỉ chọn được thay đổi đã chấp thuận chưa thuộc phụ lục; gửi các thay đổi đã chọn, số phụ lục, ngày ký, ngày hiệu lực; báo kết quả và nhắc trần thanh toán chưa đổi', async () => {
    const onAmendment = vi.fn();
    const { calls } = mockServer({
      ...routes,
      'POST /api/hop-dong/c1/thay-doi/tao-phu-luc': { phienBan: { id: 'v2', seq: 2, so: 'PL-GL-02', trangThai: 'NHAP', giaTri: '100860000000' }, thayDoi: ['PS-002', 'PS-003'], tongChapThuan: '860000000', soDongDoiKhoiLuong: 1, soDongMoi: 2, soDongDoiDonGia: 0, chenhDoDoiDonGia: '0', chepTuPhienBan: 0 },
    });
    render(<ContractChangesTab contractId="c1" projectId="p1" onAmendment={onAmendment} />);
    const form = within(await screen.findByRole('form', { name: 'Tạo phụ lục từ thay đổi đã chấp thuận' }));
    expect(screen.queryByLabelText('Chọn thay đổi PS-001 để đưa vào phụ lục')).toBeNull(); // chưa chấp thuận
    expect(screen.queryByLabelText('Chọn thay đổi PS-004 để đưa vào phụ lục')).toBeNull(); // đã thuộc một phụ lục chưa hủy
    expect(form.getByText(/đã chọn 0\/2/)).toBeInTheDocument();
    fireEvent.change(form.getByLabelText('Số phụ lục'), { target: { value: 'PL-GL-02' } });
    fireEvent.click(form.getByRole('button', { name: 'Tạo phụ lục từ thay đổi đã chấp thuận' }));
    expect(await form.findByRole('alert')).toHaveTextContent('Cần chọn ít nhất một thay đổi đã chấp thuận.');
    fireEvent.click(screen.getByLabelText('Chọn thay đổi PS-002 để đưa vào phụ lục'));
    fireEvent.click(screen.getByLabelText('Chọn thay đổi PS-003 để đưa vào phụ lục'));
    expect(form.getByText(/đã chọn 2\/2/)).toBeInTheDocument();
    fireEvent.change(form.getByLabelText('Ngày ký'), { target: { value: '2026-11-25' } });
    fireEvent.change(form.getByLabelText('Ngày hiệu lực'), { target: { value: '2026-12-01' } });
    fireEvent.click(form.getByRole('button', { name: 'Tạo phụ lục từ thay đổi đã chấp thuận' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(jsonOf(calls.find((c) => c.method === 'POST')!.body)).toEqual({ thayDoiIds: ['td2', 'td3'], so: 'PL-GL-02', ngayKy: '2026-11-25', ngayHieuLuc: '2026-12-01', ghiChu: null });
    const done = (await screen.findByText(/Đã tạo phụ lục nháp PL-GL-02 từ thay đổi PS-002, PS-003/)).closest('.ui-thong-bao')!;
    expect(done).toHaveTextContent('1 dòng đổi khối lượng, 2 dòng mới, 0 dòng đổi đơn giá; tổng chấp thuận 860.000.000 đồng');
    expect(done).toHaveTextContent('Phụ lục còn nháp nên trần thanh toán chưa đổi');
    expect(within(done as HTMLElement).getByRole('link')).toHaveAttribute('href', '#/hop-dong/c1/phien-ban');
    expect(onAmendment).toHaveBeenCalledTimes(1);
  });

  it('lỗi máy chủ khi tạo phụ lục hiện cạnh nút; người không có quyền sửa hợp đồng không thấy form tạo phụ lục', async () => {
    mockServer({ ...routes, 'POST /api/hop-dong/c1/thay-doi/tao-phu-luc': () => ({ status: 409, body: { message: 'Thay đổi PS-002 đã thuộc một phụ lục chưa hủy. Một thay đổi chỉ thuộc một phụ lục.' } }) });
    const view = render(<ContractChangesTab contractId="c1" projectId="p1" />);
    const form = within(await screen.findByRole('form', { name: 'Tạo phụ lục từ thay đổi đã chấp thuận' }));
    fireEvent.click(screen.getByLabelText('Chọn thay đổi PS-002 để đưa vào phụ lục'));
    fireEvent.change(form.getByLabelText('Số phụ lục'), { target: { value: 'PL-GL-02' } });
    fireEvent.click(form.getByRole('button', { name: 'Tạo phụ lục từ thay đổi đã chấp thuận' }));
    expect(await form.findByRole('alert')).toHaveTextContent('Thay đổi PS-002 đã thuộc một phụ lục chưa hủy.');
    view.unmount();

    mockServer({ ...routes, '/api/toi': CHIEF });
    render(<ContractChangesTab contractId="c1" projectId="p1" />);
    await screen.findByRole('table', { name: 'Thay đổi của hợp đồng' });
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Tạo phụ lục từ thay đổi đã chấp thuận' })).toBeNull());
    expect(screen.queryByLabelText('Chọn thay đổi PS-002 để đưa vào phụ lục')).toBeNull();
    expect(screen.getByRole('link', { name: 'Lập thay đổi' })).toBeInTheDocument(); // chỉ huy trưởng vẫn lập nháp được
  });
});

describe('M11-5: form lập nhanh trên điện thoại (docs/47 mục 6.5)', () => {
  const routes = {
    '/api/toi': CHIEF, '/api/du-an/p1/hop-dong': CONTRACTS, '/api/du-an/p1/thay-doi/dau-moi': LEADS, '/api/du-an/p1': PROJECT,
    '/api/hop-dong/c1/thay-doi/su-kien-can-cu': EVENTS, '/api/hop-dong/c1/boq': BOQ,
  };

  it('chỉ huy trưởng lập đề xuất phát sinh: tiêu đề, mô tả, ảnh, căn cứ, dòng khối lượng không bắt buộc — lưu NHÁP, gửi đúng thân yêu cầu, ảnh đính kèm vào nháp vừa lưu', async () => {
    const { calls } = mockServer({ ...routes, 'POST /api/hop-dong/c1/thay-doi': { id: 'td9', so: 'PS-004' }, 'POST /api/tep': { id: 'f1' } });
    render(<ChangeCreatePage projectId="p1" presetKind={null} presetId={null} />);
    const form = within(await screen.findByRole('form', { name: 'Lập thay đổi hợp đồng' }));
    // Chỉ huy trưởng chỉ lập phát sinh và gia hạn (không có điều chỉnh giá); hợp đồng nhận thầu được chọn sẵn.
    await waitFor(() => expect(within(form.getByLabelText('Loại thay đổi')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Phát sinh', 'Gia hạn']));
    expect(form.getByLabelText('Hợp đồng')).toHaveValue('c1');
    expect(form.getByLabelText('Ngày xảy ra sự việc')).toHaveValue(todayInput());
    // Không có ô nhập đơn giá trên form này (PL-25: phần mềm và người ở công trường không tự chọn đơn giá).
    expect(form.queryByLabelText(/Đơn giá/)).toBeNull();

    fireEvent.click(form.getByRole('button', { name: 'Lưu nháp' }));
    expect(await form.findByRole('alert')).toHaveTextContent('Cần ghi tiêu đề.');
    fireEvent.change(form.getByLabelText('Tiêu đề'), { target: { value: 'Đá mồ côi tại hố móng trụ T4' } });
    fireEvent.change(form.getByLabelText('Mô tả'), { target: { value: 'Gặp đá mồ côi ở cao độ -6,5 m, phải phá đá.' } });
    fireEvent.change(form.getByLabelText('Ngày xảy ra sự việc'), { target: { value: '2026-11-26' } });
    fireEvent.click(await form.findByLabelText('Phiếu hỏi đáp HD-0003: Cao độ đỉnh trụ T3'));
    fireEvent.click(form.getByLabelText('Sự việc nhật ký 01/11/2026: Tư vấn thiết kế đổi cao độ đỉnh trụ'));
    fireEvent.click(await form.findByRole('button', { name: 'Thêm dòng khối lượng' }));
    fireEvent.change(form.getByLabelText('Dòng BOQ 1'), { target: { value: 'k2' } });
    expect(form.getByText('Hợp đồng: 120 tấn')).toBeInTheDocument();
    fireEvent.change(form.getByLabelText('Khối lượng tăng giảm 1'), { target: { value: '2,75' } });
    const picker = form.getByLabelText(/Chụp hoặc chọn ảnh/);
    expect(picker).toHaveAttribute('accept', 'image/*');
    expect(picker).toHaveAttribute('capture', 'environment');
    fireEvent.change(picker, { target: { files: [new File(['a'], 'ho-mong-1-gia-lap.jpg', { type: 'image/jpeg' }), new File(['b'], 'ho-mong-2-gia-lap.jpg', { type: 'image/jpeg' })] } });
    expect(within(form.getByRole('list', { name: 'Ảnh đã chọn' })).getAllByRole('listitem')).toHaveLength(2);

    fireEvent.click(form.getByRole('button', { name: 'Lưu nháp' }));
    const done = (await screen.findByText(/Đã lưu nháp thay đổi PS-004, tải lên 2\/2 ảnh/)).closest('.ui-thong-bao')!;
    expect(done).toHaveClass('ui-thong-bao-dat');
    expect(done).toHaveTextContent('Nháp chưa được trình duyệt: phòng hợp đồng sẽ hoàn thiện dòng, đơn giá rồi trình.');
    expect(screen.getByRole('link', { name: 'Mở nháp PS-004' })).toHaveAttribute('href', '#/thay-doi/td9');
    expect(window.location.hash).toBe(''); // chỉ huy trưởng ở lại trang, không bị chuyển sang màn hình hoàn thiện
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts.map((c) => c.url)).toEqual(['/api/hop-dong/c1/thay-doi', '/api/tep', '/api/tep']);
    expect(jsonOf(posts[0].body)).toEqual({
      loai: 'PHAT_SINH', tieuDe: 'Đá mồ côi tại hố móng trụ T4', moTa: 'Gặp đá mồ côi ở cao độ -6,5 m, phải phá đá.', nguonGoc: 'DIEU_KIEN_HIEN_TRUONG', ngaySuViec: '2026-11-26',
      canCu: [{ loai: 'RFI', banGhiId: 'h1' }, { loai: 'SU_VIEC_NHAT_KY', banGhiId: 'i1' }],
      dong: [{ dongBoqKey: 'k2', khoiLuong: '2.75', donGia: null, canCuDonGia: null, ghiChuCanCu: null }],
      khoaDongBo: expect.any(String), // M11-5b: khóa đồng bộ chống lập trùng khi gửi lại
    });
    const upload = posts[1].body as FormData;
    expect(upload.get('doiTuong')).toBe('ContractChange');
    expect(upload.get('doiTuongId')).toBe('td9');
    expect((upload.get('tep') as File).name).toBe('ho-mong-1-gia-lap.jpg');
    // Không có lệnh trình duyệt nào được gọi: form chỉ lưu nháp.
    expect(calls.some((c) => c.url.includes('trinh-duyet'))).toBe(false);
  });

  it('PL-27: lập gia hạn từ đầu mối lệnh dừng — căn cứ chọn sẵn, không gửi dòng; tổng ngày dừng chỉ để tham khảo; ảnh lỗi thì báo tên ảnh, không lập lại nháp', async () => {
    let uploads = 0;
    const { calls } = mockServer({
      ...routes,
      'POST /api/hop-dong/c1/thay-doi': { id: 'td10', so: 'GH-005' },
      'POST /api/tep': () => (++uploads === 1 ? { status: 413, body: { message: 'Tệp quá lớn.' } } : { body: { id: 'f2' } }),
    });
    render(<ChangeCreatePage projectId="p1" presetKind="LENH_DUNG" presetId="s1" />);
    const form = within(await screen.findByRole('form', { name: 'Lập thay đổi hợp đồng' }));
    expect(form.getByLabelText('Loại thay đổi')).toHaveValue('GIA_HAN');
    expect(await form.findByLabelText('Lệnh dừng thi công: Mưa lũ ngập hố móng (đã cho thi công lại, 6 ngày)')).toBeChecked();
    const note = form.getByText(/PL-27-CAN-CU-GIA-HAN, CHUA-DOI-CHIEU/).closest('.ui-thong-bao')!;
    await waitFor(() => expect(note).toHaveTextContent('Tổng số ngày dừng theo các lệnh dừng của dự án: 6 ngày — chỉ để tham khảo, phần mềm không đề xuất số ngày gia hạn.'));
    expect(form.queryByRole('button', { name: 'Thêm dòng khối lượng' })).toBeNull();
    expect(form.getByText('Số ngày gia hạn theo từng mốc hợp đồng do phòng hợp đồng nhập khi hoàn thiện nháp.')).toBeInTheDocument();
    fireEvent.change(form.getByLabelText('Tiêu đề'), { target: { value: 'Gia hạn do mưa lũ tháng 10' } });
    fireEvent.change(form.getByLabelText('Nguồn gốc'), { target: { value: 'BAT_KHA_KHANG' } });
    fireEvent.change(form.getByLabelText('Ngày xảy ra sự việc'), { target: { value: '2026-10-20' } });
    fireEvent.change(form.getByLabelText(/Chụp hoặc chọn ảnh/), { target: { files: [new File(['a'], 'ngap-ho-mong-gia-lap.jpg'), new File(['b'], 'muc-nuoc-gia-lap.jpg')] } });
    fireEvent.click(form.getByRole('button', { name: 'Lưu nháp' }));
    const done = (await screen.findByText(/Đã lưu nháp thay đổi GH-005, tải lên 1\/2 ảnh/)).closest('.ui-thong-bao')!;
    expect(done).toHaveClass('ui-thong-bao-cho');
    expect(done).toHaveTextContent('Chưa tải lên được: ngap-ho-mong-gia-lap.jpg — mở nháp, vào thẻ Tệp để đính kèm lại.');
    const created = calls.filter((c) => c.url === '/api/hop-dong/c1/thay-doi');
    expect(created).toHaveLength(1);
    expect(jsonOf(created[0].body)).toEqual({ loai: 'GIA_HAN', tieuDe: 'Gia hạn do mưa lũ tháng 10', moTa: null, nguonGoc: 'BAT_KHA_KHANG', ngaySuViec: '2026-10-20', canCu: [{ loai: 'LENH_DUNG', banGhiId: 's1' }], khoaDongBo: expect.any(String) });
    expect(screen.queryByRole('button', { name: 'Lưu nháp' })).toBeNull(); // không bấm lưu lần nữa được → không trùng nháp
  });

  it('phòng hợp đồng dùng cùng form: có thêm loại điều chỉnh giá, lưu xong mở thẻ Dòng để hoàn thiện; lỗi máy chủ hiện cạnh nút lưu; hợp đồng giao thầu bị che giá thì không ghi dòng', async () => {
    const server = mockServer({ ...routes, '/api/toi': EDITOR, 'POST /api/hop-dong/c1/thay-doi': () => ({ status: 400, body: { message: 'Thay đổi chưa hợp lệ.', chiTiet: ['Ngày xảy ra sự việc không được sau hôm nay.'] } }) });
    const view = render(<ChangeCreatePage projectId="p1" presetKind="hop-dong" presetId="c1" />);
    const form = within(await screen.findByRole('form', { name: 'Lập thay đổi hợp đồng' }));
    await waitFor(() => expect(within(form.getByLabelText('Loại thay đổi')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Phát sinh', 'Gia hạn', 'Điều chỉnh giá']));
    fireEvent.change(form.getByLabelText('Tiêu đề'), { target: { value: 'Bù giá thép quý III' } });
    fireEvent.change(form.getByLabelText('Loại thay đổi'), { target: { value: 'DIEU_CHINH_GIA' } });
    fireEvent.click(form.getByRole('button', { name: 'Lưu nháp' }));
    const error = await form.findByRole('alert');
    expect(error).toHaveTextContent('Thay đổi chưa hợp lệ. Ngày xảy ra sự việc không được sau hôm nay.');
    expect(error.closest('.ui-nut-cuoi')).not.toBeNull(); // lỗi nằm ngay cạnh nút lưu, trong thanh cố định cuối màn hình
    expect(jsonOf(server.calls.find((c) => c.method === 'POST')!.body)).toMatchObject({ loai: 'DIEU_CHINH_GIA', tieuDe: 'Bù giá thép quý III' });
    view.unmount();

    mockServer({ ...routes, '/api/toi': EDITOR, 'POST /api/hop-dong/c1/thay-doi': { id: 'td11', so: 'PS-006' } });
    const okView = render(<ChangeCreatePage projectId="p1" presetKind={null} presetId={null} />);
    const okForm = within(await screen.findByRole('form', { name: 'Lập thay đổi hợp đồng' }));
    await waitFor(() => expect(within(okForm.getByLabelText('Loại thay đổi')).getAllByRole('option')).toHaveLength(3));
    fireEvent.change(okForm.getByLabelText('Tiêu đề'), { target: { value: 'Bổ sung lan can' } });
    fireEvent.click(okForm.getByRole('button', { name: 'Lưu nháp' }));
    await waitFor(() => expect(window.location.hash).toBe('#/thay-doi/td11/dong'));
    okView.unmount();

    mockServer({ ...routes, '/api/hop-dong/c2/thay-doi/su-kien-can-cu': EVENTS, '/api/hop-dong/c2/boq': { dong: [{ lineKey: 'k9', code: 'TP.01', description: 'Bê tông thân trụ (giao thầu)', unit: 'm3', quantity: '200.0000', unitPrice: null, daCheDonGia: true }] } });
    render(<ChangeCreatePage projectId="p1" presetKind="hop-dong" presetId="c2" />);
    const subForm = within(await screen.findByRole('form', { name: 'Lập thay đổi hợp đồng' }));
    expect(subForm.getByLabelText('Hợp đồng')).toHaveValue('c2');
    expect(await subForm.findByText(/Bạn không được xem đơn giá giao thầu nên không ghi dòng khối lượng cho hợp đồng này/)).toBeInTheDocument();
    expect(subForm.queryByRole('button', { name: 'Thêm dòng khối lượng' })).toBeNull();
  });

  it('bố cục điện thoại: nút lưu trong thanh cố định cuối màn hình, mọi ô có nhãn, chỉ dùng lớp của bộ thành phần (vùng bấm ≥ 44px, lưới ô tự xuống dòng ở 390px), không viết kiểu dáng rời rạc', async () => {
    mockServer(routes);
    const { container } = render(<ChangeCreatePage projectId="p1" presetKind={null} presetId={null} />);
    const form = await screen.findByRole('form', { name: 'Lập thay đổi hợp đồng' });
    await within(form).findByRole('button', { name: 'Thêm dòng khối lượng' });
    const save = within(form).getByRole('button', { name: 'Lưu nháp' });
    expect(save).toHaveClass('ui-nut', 'ui-nut-chinh');
    expect(save.closest('.ui-nut-cuoi')).not.toBeNull();
    // Mọi ô nhập, ô chọn, ô đánh dấu đều có nhãn đọc được.
    for (const field of form.querySelectorAll('input, select, textarea')) expect(field.closest('label') ?? form.querySelector(`label[for="${field.id}"]`), field.outerHTML).not.toBeNull();
    // Nút và ô đánh dấu trong form là thành phần chuẩn (có vùng bấm tối thiểu theo biến --vung-bam).
    for (const button of form.querySelectorAll('button, a.ui-nut')) expect(button).toHaveClass('ui-nut');
    for (const box of form.querySelectorAll('input[type="checkbox"]')) expect(box.closest('label')).toHaveClass('ui-o-chon');
    expect(container.querySelectorAll('[style]')).toHaveLength(0);

    const theme = readFileSync(join(SRC, 'theme.css'), 'utf8');
    const css = readFileSync(join(SRC, 'components/ui/ui.css'), 'utf8').replace(/\s+/g, ' ');
    expect(theme).toMatch(/--vung-bam:\s*44px/);
    const phone = css.slice(css.indexOf('@media (max-width: 720px)'));
    expect(phone).toMatch(/\.ui-nut \{ min-height: var\(--vung-bam\); \}/);
    expect(phone).toMatch(/\.ui-o input, \.ui-o select, \.ui-o textarea \{ min-height: var\(--vung-bam\); \}/);
    expect(phone).toMatch(/\.ui-nut-cuoi \{ position: sticky;/);
    expect(css).toMatch(/\.ui-o-chon \{[^}]*min-height: var\(--vung-bam\)/);
    // Lưới ô: cột tối thiểu 220px nên ở khung 390px mỗi hàng một ô, không ép trang rộng hơn khung nhìn.
    expect(css).toMatch(/\.ui-luoi-o \{ display: grid; grid-template-columns: repeat\(auto-fill, minmax\(220px, 1fr\)\);/);
    // Mã nguồn ba màn hình mới: chỉ lớp ui-…, không thuộc tính style, không thẻ bảng hay nút trần (docs/60).
    for (const file of ['pages/ChangeListPage.tsx', 'pages/ChangeDetailPage.tsx', 'pages/ChangeCreatePage.tsx']) {
      const source = readFileSync(join(SRC, file), 'utf8');
      const classes = [...source.matchAll(/className="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/));
      expect(classes.filter((c) => !c.startsWith('ui-') && c !== 'num'), file).toEqual([]);
      expect(source, file).not.toMatch(/style=|<table[\s>]|<button[\s>]/);
    }
  });
});
