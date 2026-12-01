// M19-8 (docs/52 mục 6.1, 6.2, 6.8; kiểm thử M19 số 17 — phần hồ sơ): màn hình nhân sự. Kiểm: nhóm menu "Nhân sự" hiện theo quyền,
// đường dẫn, ô số liệu của danh sách, ô "Không được xem" ở thẻ Thông tin, hợp đồng, lương theo đúng dữ liệu máy chủ đã che,
// "lập hợp đồng tiếp" điền sẵn từ hợp đồng cũ, kiểm biểu mẫu hợp đồng. Tràn ngang 390px đo bằng trình duyệt thật (scripts/chup-anh-giao-dien.cjs);
// bài này kiểm mã nguồn không dùng bảng, nút trần.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  contractBody,
  contractDraftProblems,
  contractEndingSoon,
  emptyContractDraft,
  employeeKpis,
  HIDDEN_TEXT,
  maskedText,
  monthsText,
  nextContractDraft,
  type ContractDetail,
  type EmployeeDetail,
  type EmployeeListItem,
} from '../../app/web/src/hr/model';
import { visibleMenu } from '../../app/web/src/layout/menu';
import { EmployeeDetailPage } from '../../app/web/src/pages/EmployeeDetailPage';
import { contractListQuery, EmployeesPage } from '../../app/web/src/pages/EmployeesPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const EMP = '11111111-1111-4111-8111-111111111111';
const CONTRACT = '22222222-2222-4222-8222-222222222222';
const UNIT = { id: '33333333-3333-4333-8333-333333333333', ma: 'PKT', ten: 'Phòng kỹ thuật giả lập' };

function viewer(quyen: string[], duAnId: string | null = null) {
  return { id: 'u1', hoTen: 'Người xem giả lập', vaiTro: [{ vaiTro: 'PHONG_NHAN_SU', duAnId, quyen }] };
}

function item(over: Partial<EmployeeListItem> = {}): EmployeeListItem {
  return {
    id: EMP, ma: 'NV-GL-001', hoTen: 'Nguyễn Văn Giả Lập', donVi: UNIT, chucDanh: null, loai: 'VAN_PHONG', trangThai: 'CHINH_THUC', ngayVao: '2024-01-01', ngayNghi: null,
    dangODuAn: [], coHopDongHieuLuc: true, hopDongDen: null, chungChiSapHet: 0, chungChiHetHan: 0, ...over,
  };
}

function detail(over: Partial<EmployeeDetail> = {}): EmployeeDetail {
  return {
    id: EMP, ma: 'NV-GL-001', hoTen: 'Nguyễn Văn Giả Lập', donVi: UNIT, chucDanh: null, loai: 'VAN_PHONG', trangThai: 'CHINH_THUC', ngayVao: '2024-01-01', ngayNghi: null,
    gioiTinh: 'NAM', ngaySinh: '1990-05-01', quanLy: null, trinhDo: 'DAI_HOC', chuyenNganh: 'Cầu đường', soThangKinhNghiemTruoc: 26, tongKinhNghiemThang: 50,
    lichSuTrangThai: [], lyDoNghi: null, ghiChu: null, taiKhoan: null, congNhan: null, ...over,
  };
}

const PRIVATE_EMPTY = Object.fromEntries(['soDinhDanh', 'ngayCap', 'noiCap', 'maSoThue', 'soSoBaoHiem', 'nganHang', 'soTaiKhoan', 'dienThoai', 'thuCaNhan', 'diaChiThuongTru', 'choOHienTai', 'lienHeKhanCapTen', 'lienHeKhanCapQuanHe', 'lienHeKhanCapDienThoai', 'soNguoiPhuThuoc', 'phuThuocTuThang'].map((k) => [k, null]));

function contract(over: Partial<ContractDetail> = {}): ContractDetail {
  return {
    id: CONTRACT, so: 'HDLD-GL-01', loai: 'XAC_DINH_THOI_HAN', tenLoai: 'Xác định thời hạn', nhanVien: { id: EMP, ma: 'NV-GL-001', hoTen: 'Nguyễn Văn Giả Lập', trangThai: 'CHINH_THUC' },
    ngayKy: '2025-01-01', hieuLucTu: '2025-01-01', hieuLucDen: '2025-12-31', denNgayThucTe: '2026-06-30', thuViec: false, thuViecTu: null, thuViecDen: null, trangThai: 'HIEU_LUC',
    ngayChamDut: null, soPhuLuc: 1, chucDanhId: null, donViId: UNIT.id, noiLamViec: 'Trụ sở giả lập', duAnNoiLamViecId: null, duocXemLuong: true, luong: '15000000', donViLuong: 'THANG',
    phuCap: [{ thanhPhan: 'Ăn trưa', soTien: '730000' }], luongDongBaoHiem: '12000000', lyDoChamDut: null, ghiChu: null,
    phuLuc: [{ id: 'pl1', so: 'PL-01', ngayKy: null, hieuLucTu: '2025-12-01', trangThai: 'HIEU_LUC', ghiChu: null, thayDoi: { luong: '18000000', giaHanDen: '2026-06-30' } }],
    tep: [],
    hieuLucHomNay: { luong: '18000000', donViLuong: 'THANG', phuCap: [{ thanhPhan: 'Ăn trưa', soTien: '730000' }], chucDanhId: null, noiLamViec: 'Trụ sở giả lập', duAnNoiLamViecId: null, denNgay: '2026-06-30', phuLucDaAp: ['PL-01'] },
    phapLy: [{ ma: 'PL-57', coThamSo: false, thongBao: 'Chưa có tham số — chờ pháp chế nhập (PL-57, CHUA-DOI-CHIEU).', checks: [] }],
    ...over,
  };
}

afterEach(() => {
  setToken(null);
  window.location.hash = '';
});

describe('M19-8 đường dẫn và menu', () => {
  it('đường dẫn nhân sự', () => {
    expect(parseRoute('#/nhan-su')).toEqual({ page: 'nhan-su' });
    expect(parseRoute('#/nhan-su/hop-dong')).toEqual({ page: 'hop-dong-lao-dong' });
    expect(parseRoute('#/nhan-su/cau-hinh')).toEqual({ page: 'cau-hinh-nhan-su' });
    expect(parseRoute('#/nhan-su/lap')).toEqual({ page: 'lap-nhan-vien' });
    expect(parseRoute(`#/nhan-su/${EMP}`)).toEqual({ page: 'nhan-vien', id: EMP, tab: 'thong-tin' });
    expect(parseRoute(`#/nhan-su/${EMP}/luong`)).toEqual({ page: 'nhan-vien', id: EMP, tab: 'luong' });
    expect(parseRoute(`#/nhan-su/${EMP}/khong-co`)).toEqual({ page: 'nhan-vien', id: EMP, tab: 'thong-tin' });
    expect(parseRoute(`#/nhan-su/${EMP}/sua`)).toEqual({ page: 'sua-nhan-vien', id: EMP });
    expect(parseRoute(`#/nhan-su/${EMP}/hop-dong/lap`)).toEqual({ page: 'lap-hop-dong-ld', id: EMP, fromId: null, editId: null });
    expect(parseRoute(`#/nhan-su/${EMP}/hop-dong/lap/${CONTRACT}`)).toEqual({ page: 'lap-hop-dong-ld', id: EMP, fromId: CONTRACT, editId: null });
    expect(parseRoute(`#/nhan-su/${EMP}/hop-dong/sua/${CONTRACT}`)).toEqual({ page: 'lap-hop-dong-ld', id: EMP, fromId: null, editId: CONTRACT });
  });

  it('nhóm menu "Nhân sự" chỉ hiện với người có quyền nhân sự; mục cấu hình cần NHAN_SU_CAU_HINH', () => {
    const groupOf = (quyen: string[]) => visibleMenu(viewer(quyen)).find((g) => g.title === 'Nhân sự');
    expect(groupOf(['DU_AN_XEM'])).toBeUndefined();
    expect(groupOf(['NHAN_SU_HO_SO_XEM'])?.items.map((i) => i.id)).toEqual(['nhan-su', 'hop-dong-lao-dong', 'cham-cong-vp', 'don-nghi', 'nang-luc-dao-tao']);
    expect(groupOf(['NHAN_SU_HO_SO_SUA', 'NHAN_SU_CAU_HINH'])?.items.map((i) => i.id)).toEqual(['nhan-su', 'hop-dong-lao-dong', 'nang-luc-dao-tao', 'cau-hinh-nhan-su']);
    // Tài khoản ngoài không thấy nhóm này.
    expect(visibleMenu({ ...viewer(['NHAN_SU_HO_SO_XEM']), taiKhoanNgoai: true }).some((g) => g.title === 'Nhân sự')).toBe(false);
  });
});

describe('M19-8 hàm thuần', () => {
  it('ô số liệu: đang làm, thử việc, hợp đồng sắp hết theo số ngày báo trước, chứng chỉ, chưa có hợp đồng (bỏ người đã nghỉ)', () => {
    const rows = [
      item({ id: 'a', hopDongDen: '2026-12-20' }),
      item({ id: 'b', trangThai: 'THU_VIEC', coHopDongHieuLuc: false }),
      item({ id: 'c', hopDongDen: '2027-06-01', chungChiSapHet: 1 }),
      item({ id: 'd', chungChiHetHan: 2 }),
      item({ id: 'e', trangThai: 'DA_NGHI', coHopDongHieuLuc: false, chungChiHetHan: 1 }),
    ];
    expect(employeeKpis(rows, '2026-12-01', 30)).toEqual({ dangLam: 4, thuViec: 1, hopDongSapHet: 1, chungChiSapHet: 2, chuaCoHopDong: 1 });
    expect(contractEndingSoon(item({ hopDongDen: '2026-11-30' }), '2026-12-01', 30)).toBe(false);
    expect(contractEndingSoon(item({ hopDongDen: null }), '2026-12-01', 30)).toBe(false);
    expect(monthsText(50)).toBe('4 năm 2 tháng');
    expect(monthsText(0)).toBe('0 tháng');
  });

  it('ô bị che hiện "Không được xem"; được xem mà trống hiện "—"', () => {
    expect(maskedText(null, false)).toBe(HIDDEN_TEXT);
    expect(maskedText(null, true)).toBe('—');
    expect(maskedText('…1234', false)).toBe('…1234');
  });

  it('"lập hợp đồng tiếp" điền sẵn từ hợp đồng cũ: hiệu lực từ ngày sau ngày kết thúc thực tế, lương theo giá trị hiệu lực (sau phụ lục); số để trống', () => {
    const draft = nextContractDraft(contract());
    expect(draft).toMatchObject({ so: '', loai: 'XAC_DINH_THOI_HAN', hieuLucTu: '2026-07-01', luong: '18000000', noiLamViec: 'Trụ sở giả lập', donViId: UNIT.id, luongDongBaoHiem: '12000000' });
    expect(draft.phuCap).toEqual([{ thanhPhan: 'Ăn trưa', soTien: '730000' }]);
    // Không được xem lương: ô lương để trống, không đoán.
    const hidden = nextContractDraft(contract({ duocXemLuong: false, luong: null, phuCap: null, luongDongBaoHiem: null, hieuLucHomNay: { ...contract().hieuLucHomNay!, luong: null, phuCap: null } }));
    expect(hidden.luong).toBe('');
    expect(hidden.phuCap).toEqual([]);
  });

  it('kiểm biểu mẫu hợp đồng: tiền là chuỗi số nguyên đồng, hợp đồng có thời hạn cần ngày đến; thân gửi máy chủ giữ chuỗi tiền', () => {
    const types = [{ ma: 'XAC_DINH_THOI_HAN', ten: 'Xác định thời hạn', coThoiHan: true, laHopDongLaoDong: true, tinhBaoHiemBatBuoc: true }];
    const empty = contractDraftProblems(emptyContractDraft(), types);
    expect(empty).toEqual(expect.arrayContaining(['Cần số hợp đồng.', 'Cần chọn loại hợp đồng.', 'Mức lương theo hợp đồng là số nguyên đồng.']));
    const d = { ...emptyContractDraft(), so: 'HD-1', loai: 'XAC_DINH_THOI_HAN', hieuLucTu: '2026-01-01', luong: '15000000.5' };
    expect(contractDraftProblems(d, types)).toEqual(['Hợp đồng có thời hạn cần ngày hiệu lực đến.', 'Mức lương theo hợp đồng là số nguyên đồng.']);
    const ok = { ...d, hieuLucDen: '2026-12-31', luong: '15000000', phuCap: [{ thanhPhan: 'Xăng xe', soTien: '500000' }] };
    expect(contractDraftProblems(ok, types)).toEqual([]);
    expect(contractBody(ok)).toMatchObject({ so: 'HD-1', luong: '15000000', phuCap: [{ thanhPhan: 'Xăng xe', soTien: '500000' }], ngayKy: null, thuViecTu: null });
  });

  it('lọc danh sách hợp đồng: sắp hết 30/60/90 ngày, sắp hết thử việc theo cấu hình', () => {
    expect(contractListQuery('het-60', '', 15)).toBe('sapHetTrongNgay=60');
    expect(contractListQuery('thu-viec', 'HIEU_LUC', 15)).toBe('hetThuViecTrongNgay=15&trangThai=HIEU_LUC');
    expect(contractListQuery('', '', 15)).toBe('');
  });
});

describe('M19-8 màn hình (kiểm thử M19 số 17 — phần hồ sơ)', () => {
  const common = {
    '/api/cau-hinh/nhan-su': { baoTruocHetHanNgay: 30, baoTruocHetThuViecNgay: 15 },
    '/api/don-vi': [{ id: UNIT.id, code: UNIT.ma, name: UNIT.ten }],
    '/api/chuc-danh': [],
    '/api/du-an': [],
  };

  it('danh sách: ô số liệu, bảng có đang ở dự án, hợp đồng đến, chứng chỉ; nút lập hồ sơ chỉ với người sửa hồ sơ', async () => {
    mockServer({
      ...common,
      '/api/toi': viewer(['NHAN_SU_HO_SO_XEM']),
      '/api/nhan-vien': [
        item({ dangODuAn: [{ id: 'p1', ma: 'DA-GL-01', ten: 'Dự án giả lập' }], hopDongDen: '2099-01-01', chungChiSapHet: 1 }),
        item({ id: 'x2', ma: 'NV-GL-002', hoTen: 'Trần Thị Giả Lập', coHopDongHieuLuc: false, trangThai: 'THU_VIEC' }),
      ],
    });
    render(<EmployeesPage />);
    expect(await screen.findByText('Trần Thị Giả Lập')).toBeTruthy();
    expect(screen.getByText('DA-GL-01')).toBeTruthy();
    expect(screen.getByText('01/01/2099')).toBeTruthy();
    expect(screen.getByText('1 sắp hết')).toBeTruthy();
    expect(screen.getAllByText('Chưa có').length).toBeGreaterThan(0);
    expect(screen.getByText('Chưa có hợp đồng').parentElement?.textContent).toContain('1');
    expect(screen.queryByText('Lập hồ sơ nhân viên')).toBeNull();
  });

  it('thẻ Thông tin: không có quyền riêng tư thì mọi ô riêng tư hiện "Không được xem"', async () => {
    mockServer({ '/api/toi': viewer(['NHAN_SU_HO_SO_XEM']), [`/api/nhan-vien/${EMP}`]: detail(), [`/api/nhan-vien/${EMP}/rieng-tu`]: { duocXem: 'KHONG', ...PRIVATE_EMPTY } });
    render(<EmployeeDetailPage id={EMP} tab="thong-tin" />);
    expect(await screen.findByText('Bạn không được xem dữ liệu riêng tư của nhân viên này.')).toBeTruthy();
    const card = screen.getByText('Dữ liệu riêng tư').closest('section, div') as HTMLElement;
    expect(within(card).getAllByText(HIDDEN_TEXT)).toHaveLength(16);
    expect(screen.getByText('4 năm 2 tháng')).toBeTruthy();
  });

  it('thẻ Thông tin: người lập lương chỉ thấy 4 số cuối; chính mình (hoặc phòng nhân sự) thấy đủ', async () => {
    mockServer({ '/api/toi': viewer(['LUONG_LAP']), [`/api/nhan-vien/${EMP}`]: detail(), [`/api/nhan-vien/${EMP}/rieng-tu`]: { duocXem: 'BON_SO_CUOI', ...PRIVATE_EMPTY, soDinhDanh: '…0001', soTaiKhoan: '…9999' } });
    const { unmount } = render(<EmployeeDetailPage id={EMP} tab="thong-tin" />);
    expect(await screen.findByText('…0001')).toBeTruthy();
    expect(screen.getByText('…9999')).toBeTruthy();
    expect(screen.getAllByText(HIDDEN_TEXT)).toHaveLength(14);
    unmount();

    mockServer({ '/api/toi': viewer([]), [`/api/nhan-vien/${EMP}`]: detail(), [`/api/nhan-vien/${EMP}/rieng-tu`]: { duocXem: 'DAY_DU', ...PRIVATE_EMPTY, soDinhDanh: '000000000001', dienThoai: '0900000000' } });
    render(<EmployeeDetailPage id={EMP} tab="thong-tin" />);
    expect(await screen.findByText('000000000001')).toBeTruthy();
    expect(screen.queryByText(HIDDEN_TEXT)).toBeNull();
  });

  it('thẻ Lương: không có quyền xem lương thì lương, phụ cấp hiện "Không được xem"; có quyền thì hiện số tiền dạng 1.234.567 đồng', async () => {
    const row = { ...contract(), hieuLucHomNay: { ...contract().hieuLucHomNay!, luong: null, phuCap: null } };
    mockServer({ '/api/toi': viewer(['NHAN_SU_HO_SO_XEM']), [`/api/nhan-vien/${EMP}`]: detail(), [`/api/nhan-vien/${EMP}/hop-dong-lao-dong`]: [row] });
    const { unmount } = render(<EmployeeDetailPage id={EMP} tab="luong" />);
    await waitFor(() => expect(screen.getAllByText(HIDDEN_TEXT)).toHaveLength(2));
    expect(document.body.textContent).not.toContain('18.000.000');
    unmount();

    mockServer({ '/api/toi': viewer(['LUONG_XEM']), [`/api/nhan-vien/${EMP}`]: detail(), [`/api/nhan-vien/${EMP}/hop-dong-lao-dong`]: [contract()] });
    render(<EmployeeDetailPage id={EMP} tab="luong" />);
    expect(await screen.findByText('18.000.000 đồng/tháng')).toBeTruthy();
    expect(screen.getByText('Ăn trưa: 730.000 đồng')).toBeTruthy();
  });

  it('thẻ Hợp đồng: thẻ hợp đồng có hiệu lực hôm nay, nút "lập hợp đồng tiếp" với người sửa hợp đồng; lương bị che hiện "Không được xem"', async () => {
    const row = { ...contract(), hieuLucHomNay: { ...contract().hieuLucHomNay!, luong: null, phuCap: null } };
    mockServer({ '/api/toi': viewer(['NHAN_SU_HO_SO_XEM', 'HOP_DONG_LD_SUA']), [`/api/nhan-vien/${EMP}`]: detail(), [`/api/nhan-vien/${EMP}/hop-dong-lao-dong`]: [row] });
    render(<EmployeeDetailPage id={EMP} tab="hop-dong" />);
    expect(await screen.findByText('HDLD-GL-01 — Xác định thời hạn')).toBeTruthy();
    expect(screen.getByText(/Hôm nay: lương Không được xem/)).toBeTruthy();
    const next = screen.getByText('Lập hợp đồng tiếp (điền từ HDLD-GL-01)').closest('a')!;
    expect(next.getAttribute('href')).toBe(`#/nhan-su/${EMP}/hop-dong/lap/${CONTRACT}`);
  });
});

describe('M19-8 mã nguồn theo bộ thành phần (docs/60)', () => {
  it('màn hình nhân sự không viết <table>, <button> trần, không dùng lớp kiểu cũ, không viết màu', () => {
    for (const file of ['EmployeesPage.tsx', 'EmployeeDetailPage.tsx', 'EmployeeForms.tsx', 'HrConfigPage.tsx']) {
      const src = readFileSync(join(__dirname, '../../app/web/src/pages', file), 'utf8');
      expect(src, file).not.toMatch(/<table|<button/);
      expect(src, file).not.toMatch(/className="(card|toolbar|table-wrap|badge)"/);
      expect(src, file).not.toMatch(/#[0-9a-fA-F]{6}\b|style=\{\{/);
    }
  });
});
