// M28-12 (docs/61 mục 4.8, 6 số 4, 5; PL-72, PL-73 — CHUA-DOI-CHIEU): màn hình Tìm hồ sơ (ô hỏi, thẻ bộ lọc đã hiểu bấm để sửa – bỏ,
// trích đoạn có tô, "trang 3 / tệp X.pdf", Mở đúng trang, Đúng/Không đúng, ô tìm nhanh) và Quản trị → Kho hồ sơ. Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  blankRow, codeProblems, docTypeColumns, numberPatternProblems, orderedTemplateRows, parseCell, retentionLegalLabel, retentionText, templateProblems, toggleMulti,
  DESCRIPTION_FIELD_OPTIONS,
} from '../../app/web/src/admin/docstore-admin';
import { ADMIN_TAB_PERMISSION, visibleAdminTabs } from '../../app/web/src/admin/model';
import {
  filterChips, formToManual, hasCondition, locationText, numberDateText, openPath, searchPath, snippetParts, toManual, withoutChip,
  type ParsedFilters, type SearchHit, type SearchResponse,
} from '../../app/web/src/docstore/search-model';
import { MENU, visibleMenu } from '../../app/web/src/layout/menu';
import { DocStoreAdminTab } from '../../app/web/src/pages/DocStoreAdmin';
import { DocSearchPage } from '../../app/web/src/pages/DocSearchPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

beforeEach(() => setToken('gia-lap'));
afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
  window.location.hash = '';
});

const FILTERS: ParsedFilters = {
  loai: { ma: 'BIEN_BAN_NGHIEM_THU', ten: 'Biên bản nghiệm thu' },
  duAn: null,
  hangMuc: { ten: 'Trụ T3', ids: ['wbs-t3'] },
  donVi: null,
  chieu: null,
  tuNgay: '2026-09-01',
  denNgay: '2026-09-30',
  noiGui: null,
  tuKhoa: ['cọc'],
};

const HIT: SearchHit = {
  taiLieuId: 'tl-1', ten: 'Biên bản nghiệm thu cọc trụ T3 (giả lập)', phamVi: 'DU_AN', duAn: { id: 'p1', ma: 'GL-01', ten: 'Cầu giả lập' },
  thuMuc: { id: 'tm-1', ten: 'Nghiệm thu' }, loai: 'BIEN_BAN_NGHIEM_THU', doMat: 'BINH_THUONG', trangThai: 'HIEN_HANH', soVanBan: '12/BBNT-GL',
  ngayVanBan: '2026-09-15T00:00:00.000Z', trichYeu: 'Nghiệm thu cọc trụ T3', tep: { id: 'tep-1', tenTep: 'bbnt-tru-t3.pdf', phienBanId: 'pb-1' }, trang: 3,
  khop: 'NOI_DUNG', trichDoan: { chu: 'Đã đóng cọc số 4 trụ T3 đạt yêu cầu', toSang: [[8, 11]] },
};

function response(patch: Partial<SearchResponse> = {}): SearchResponse {
  return {
    nhatKyId: '11111111-1111-4111-8111-111111111111', nhaCungCap: 'MAU_CAU', boLoc: FILTERS,
    boLocDaHieu: ['Loại: biên bản nghiệm thu', 'Hạng mục: Trụ T3', 'Thời gian: 01/09–30/09/2026', 'Từ khóa: cọc'],
    tong: 1, trang: 1, soDong: 20, ketQua: [HIT], thongBao: null, ...patch,
  };
}

describe('M28-12 Tìm hồ sơ — hàm thuần', () => {
  it('thẻ bộ lọc cùng chữ với bộ lọc đã hiểu của máy chủ, mỗi thẻ một khóa', () => {
    const chips = filterChips(FILTERS);
    expect(chips.map((chip) => chip.label)).toEqual(['Loại: biên bản nghiệm thu', 'Hạng mục: Trụ T3', 'Thời gian: 01/09–30/09/2026', 'Từ khóa: cọc']);
    expect(chips.map((chip) => chip.key)).toEqual(['loai', 'hangMuc', 'thoiGian', 'tuKhoa']);
    // Loại "Công văn đến" đã nói chiều → không hiện thẻ chiều riêng; bỏ loại thì bỏ luôn chiều.
    const incoming: ParsedFilters = { ...FILTERS, loai: { ma: 'CONG_VAN_DEN', ten: 'Công văn đến' }, chieu: 'DEN' };
    expect(filterChips(incoming).some((chip) => chip.key === 'chieu')).toBe(false);
    expect(withoutChip(incoming, 'loai').chieu).toBeUndefined();
  });

  it('bỏ một thẻ giữ các điều kiện còn lại, đổi sang bộ lọc chọn tay', () => {
    expect(toManual(FILTERS)).toEqual({ loai: 'BIEN_BAN_NGHIEM_THU', hangMuc: 'Trụ T3', tuNgay: '2026-09-01', denNgay: '2026-09-30', tuKhoa: ['cọc'] });
    expect(withoutChip(FILTERS, 'thoiGian')).toEqual({ loai: 'BIEN_BAN_NGHIEM_THU', hangMuc: 'Trụ T3', tuKhoa: ['cọc'] });
    expect(hasCondition({})).toBe(false);
    expect(hasCondition({ tuKhoa: [] })).toBe(false);
    expect(hasCondition({ hangMuc: 'Trụ T3' })).toBe(true);
  });

  it('hộp sửa: kiểm từ ngày trước đến ngày, tách từ khóa theo dấu phẩy, giữ đơn vị đã hiểu', () => {
    const base = { loai: '', duAnId: '', hangMuc: '', chieu: '' as const, tuNgay: '', denNgay: '', noiGui: '', tuKhoa: '' };
    expect(formToManual({ ...base, tuNgay: '2026-10-01', denNgay: '2026-09-01' }, FILTERS)).toBe('Từ ngày phải trước đến ngày.');
    expect(formToManual(base, FILTERS)).toBe('Giữ lại ít nhất một điều kiện.');
    expect(formToManual({ ...base, tuKhoa: 'cọc,  khoan nhồi ,' }, FILTERS)).toEqual({ tuKhoa: ['cọc', 'khoan nhồi'] });
    expect(formToManual({ ...base, hangMuc: ' Mố M1 ' }, { ...FILTERS, donVi: { id: 'dv-1', ten: 'Phòng kỹ thuật' } })).toEqual({ hangMuc: 'Mố M1', donViId: 'dv-1' });
  });

  it('trích đoạn tách phần tô, gộp khoảng chồng nhau, cắt khoảng lệch', () => {
    expect(snippetParts({ chu: 'đóng cọc trụ', toSang: [[5, 8]] })).toEqual([{ text: 'đóng ', mark: false }, { text: 'cọc', mark: true }, { text: ' trụ', mark: false }]);
    expect(snippetParts({ chu: 'abcdef', toSang: [[3, 5], [1, 4], [10, 20]] })).toEqual([{ text: 'a', mark: false }, { text: 'bcde', mark: true }, { text: 'f', mark: false }]);
    expect(snippetParts(null)).toEqual([]);
  });

  it('vị trí, số – ngày, đường dẫn mở đúng trang và câu hỏi trên đường dẫn', () => {
    expect(locationText(HIT)).toBe('trang 3 / tệp bbnt-tru-t3.pdf');
    expect(locationText({ ...HIT, trang: null })).toBe('tệp bbnt-tru-t3.pdf');
    expect(locationText({ ...HIT, tep: null })).toBeNull();
    expect(numberDateText(HIT)).toBe('12/BBNT-GL · 15/09/2026');
    expect(numberDateText({ soVanBan: null, ngayVanBan: null })).toBe('—');
    expect(openPath(HIT)).toBe('tim-ho-so/mo/tl-1/trang/3');
    expect(parseRoute(`#/${openPath(HIT)}`)).toEqual({ page: 'mo-ho-so', id: 'tl-1', trang: 3 });
    expect(parseRoute('#/tim-ho-so/mo/tl-1')).toEqual({ page: 'mo-ho-so', id: 'tl-1', trang: null });
    expect(parseRoute('#/tim-ho-so/mo/tai-lieu/tl-2')).toEqual({ page: 'mo-ho-so', id: 'tl-2', trang: null });
    expect(parseRoute(`#/${searchPath('BBNT trụ T3 / tháng 9')}`)).toEqual({ page: 'tim-ho-so', q: 'BBNT trụ T3 / tháng 9' });
    expect(parseRoute('#/tim-ho-so')).toEqual({ page: 'tim-ho-so', q: null });
    expect(searchPath('  ')).toBe('tim-ho-so');
  });

  it('menu nhóm Văn phòng có Tìm hồ sơ cho người có quyền xem kho hoặc xem dự án; tài khoản ngoài không có', () => {
    const office = MENU.find((group) => group.title === 'Văn phòng')!;
    expect(office.items.map((item) => item.id)).toEqual(expect.arrayContaining(['kho-ho-so-cong-ty', 'van-thu', 'tim-ho-so']));
    const engineer = { hoTen: 'Kỹ sư', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM'] }] };
    expect(visibleMenu(engineer).flatMap((group) => group.items).some((item) => item.id === 'tim-ho-so')).toBe(true);
    const outsider = { hoTen: 'TVGS', taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'TU_VAN_GIAM_SAT', duAnId: 'p1', quyen: ['DU_AN_XEM'] }] };
    expect(visibleMenu(outsider).flatMap((group) => group.items).some((item) => item.id === 'tim-ho-so')).toBe(false);
  });
});

describe('M28-12 Tìm hồ sơ — màn hình', () => {
  it('hỏi bằng lời: gửi câu hỏi, hiện thẻ bộ lọc, trích đoạn tô, trang – tệp, nút Mở đúng trang, ghi đúng/không đúng', async () => {
    const server = mockServer({
      'GET /api/cau-hinh/kho-ho-so': { loaiHoSo: [{ ma: 'BIEN_BAN_NGHIEM_THU', ten: 'Biên bản nghiệm thu' }] },
      'POST /api/kho-ho-so/tim-bang-loi': response(),
      'POST /api/kho-ho-so/tim/11111111-1111-4111-8111-111111111111/danh-gia': { nhatKyId: '11111111-1111-4111-8111-111111111111', dung: true },
    });
    render(<DocSearchPage q={null} />);
    fireEvent.change(screen.getByLabelText(/Cần tìm hồ sơ gì/), { target: { value: 'bien ban nghiem thu coc tru T3 thang 9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm' }));
    const chips = await screen.findByRole('list', { name: 'Bộ lọc đã hiểu' });
    expect(within(chips).getByRole('button', { name: 'Sửa Hạng mục: Trụ T3' })).toBeInTheDocument();
    const sent = server.calls.find((call) => call.url === '/api/kho-ho-so/tim-bang-loi')!;
    expect(JSON.parse(String(sent.body))).toEqual({ cauHoi: 'bien ban nghiem thu coc tru T3 thang 9', trang: 1, soDong: 20 });
    expect(window.location.hash).toBe(`#/${searchPath('bien ban nghiem thu coc tru T3 thang 9')}`);
    const results = screen.getByRole('list', { name: 'Kết quả tìm' });
    expect(within(results).getByText('cọc').tagName).toBe('MARK');
    expect(within(results).getByText(/trang 3 \/ tệp bbnt-tru-t3\.pdf/)).toBeInTheDocument();
    expect(within(results).getByRole('link', { name: 'Mở đúng trang 3' })).toHaveAttribute('href', '#/tim-ho-so/mo/tl-1/trang/3');
    expect(within(results).getByText(/Biên bản nghiệm thu · 12\/BBNT-GL · 15\/09\/2026/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Đúng' }));
    expect(await screen.findByText(/Đã ghi nhận: kết quả đúng/)).toBeInTheDocument();
    const feedback = server.calls.find((call) => call.url.endsWith('/danh-gia'))!;
    expect(JSON.parse(String(feedback.body))).toEqual({ dung: true });
  });

  it('bỏ một thẻ thì tìm lại với bộ lọc chọn tay còn lại (không gửi lại câu hỏi cho bộ phân tích)', async () => {
    const bodies: unknown[] = [];
    mockServer({
      'GET /api/cau-hinh/kho-ho-so': () => ({ status: 403, body: { message: 'Không có quyền.' } }),
      'POST /api/kho-ho-so/tim-bang-loi': (init: RequestInit | undefined) => {
        const body = JSON.parse(String(init?.body));
        bodies.push(body);
        return { body: body.boLoc ? response({ nhaCungCap: 'NGUOI_TIM_SUA', boLoc: { ...FILTERS, tuNgay: null, denNgay: null } }) : response() };
      },
    });
    render(<DocSearchPage q="biên bản nghiệm thu cọc trụ T3 tháng 9" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bỏ Thời gian: 01/09–30/09/2026' }));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toEqual({
      cauHoi: 'biên bản nghiệm thu cọc trụ T3 tháng 9', trang: 1, soDong: 20,
      boLoc: { loai: 'BIEN_BAN_NGHIEM_THU', hangMuc: 'Trụ T3', tuKhoa: ['cọc'] },
    });
    expect(await screen.findByText(/Bộ lọc anh\/chị đã sửa/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Bỏ Thời gian/ })).toBeNull();
  });

  it('bấm thẻ mở hộp sửa; sửa hạng mục rồi tìm lại', async () => {
    const bodies: { boLoc?: unknown }[] = [];
    mockServer({
      'GET /api/cau-hinh/kho-ho-so': { loaiHoSo: [{ ma: 'BIEN_BAN_NGHIEM_THU', ten: 'Biên bản nghiệm thu' }, { ma: 'HOP_DONG', ten: 'Hợp đồng' }] },
      'GET /api/du-an': [{ id: 'p1', code: 'GL-01', name: 'Cầu giả lập' }],
      'POST /api/kho-ho-so/tim-bang-loi': (init: RequestInit | undefined) => {
        bodies.push(JSON.parse(String(init?.body)));
        return { body: response() };
      },
    });
    render(<DocSearchPage q="bbnt coc tru T3" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa Hạng mục: Trụ T3' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sửa bộ lọc' });
    fireEvent.change(within(dialog).getByLabelText(/Hạng mục/), { target: { value: 'Mố M1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tìm lại' }));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]!.boLoc).toEqual({ loai: 'BIEN_BAN_NGHIEM_THU', hangMuc: 'Mố M1', tuNgay: '2026-09-01', denNgay: '2026-09-30', tuKhoa: ['cọc'] });
  });

  it('không có kết quả: báo trong phạm vi được xem, không hiện số tài liệu không được xem', async () => {
    const message = 'Không tìm thấy hồ sơ phù hợp trong phạm vi anh/chị được xem. Thử bỏ bớt điều kiện (loại, thời gian, hạng mục) hoặc từ khóa.';
    mockServer({
      'GET /api/cau-hinh/kho-ho-so': { loaiHoSo: [] },
      'POST /api/kho-ho-so/tim-bang-loi': response({ tong: 0, ketQua: [], thongBao: message }),
    });
    render(<DocSearchPage q="hồ sơ mật" />);
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByText('Kết quả (0)')).toBeInTheDocument();
    expect(screen.queryByText(/không được xem\b.*\d/)).toBeNull();
  });

  it('câu hỏi trống thì báo, không gọi máy chủ; máy chủ từ chối thì hiện lỗi', async () => {
    const server = mockServer({ 'GET /api/cau-hinh/kho-ho-so': { loaiHoSo: [] }, 'POST /api/kho-ho-so/tim-bang-loi': () => ({ status: 403, body: { message: 'Tài khoản ngoài không dùng được tìm hồ sơ.' } }) });
    render(<DocSearchPage q={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tìm' }));
    expect(await screen.findByText('Nhập câu hỏi.')).toBeInTheDocument();
    expect(server.calls.some((call) => call.method === 'POST')).toBe(false);
    fireEvent.change(screen.getByLabelText(/Cần tìm hồ sơ gì/), { target: { value: 'hợp đồng' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm' }));
    expect(await screen.findByText('Tài khoản ngoài không dùng được tìm hồ sơ.')).toBeInTheDocument();
  });
});

describe('M28-12 Quản trị → Kho hồ sơ — hàm thuần', () => {
  it('thẻ Kho hồ sơ cần KHO_HO_SO_CAU_HINH', () => {
    expect(ADMIN_TAB_PERMISSION['kho-ho-so']).toBe('KHO_HO_SO_CAU_HINH');
    const clerk = { hoTen: 'Văn thư', vaiTro: [{ vaiTro: 'VAN_THU', duAnId: null, quyen: ['KHO_HO_SO_XEM'] }] };
    expect(visibleAdminTabs(clerk)).not.toContain('kho-ho-so');
    const admin = { hoTen: 'QT', vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['KHO_HO_SO_CAU_HINH'] }] };
    expect(visibleAdminTabs(admin)).toContain('kho-ho-so');
  });

  it('ô nhập: số trống thành null khi cho trống, danh sách tách dấu phẩy, chọn nhiều giữ thứ tự', () => {
    expect(parseCell({ kind: 'number', nullable: true }, '')).toBeNull();
    expect(parseCell({ kind: 'number' }, '12')).toBe(12);
    expect(parseCell({ kind: 'text', nullable: true }, '  ')).toBeNull();
    expect(parseCell({ kind: 'list' }, 'bbnt, biên bản nghiệm thu,')).toEqual(['bbnt', 'biên bản nghiệm thu']);
    expect(toggleMulti(['trichYeu'], 'soVanBan', DESCRIPTION_FIELD_OPTIONS)).toEqual(['soVanBan', 'trichYeu']);
    expect(toggleMulti(['soVanBan', 'trichYeu'], 'soVanBan', DESCRIPTION_FIELD_OPTIONS)).toEqual(['trichYeu']);
    expect(blankRow(docTypeColumns([]))).toEqual({ ma: '', ten: '', nhomThoiHan: null, doMatMacDinh: 'BINH_THUONG', truongBatBuoc: [], khoaKhiBanHanh: false, canOcr: false, tuKhoa: [] });
  });

  it('lỗi thấy trước: mã lặp, mã cha không có, mẫu số thiếu {so}', () => {
    expect(codeProblems([{ ma: 'A' }, { ma: 'A' }, { ma: '' }], 'ma', 'Mã')).toEqual(['Mã "A" bị lặp.', 'Dòng 3: thiếu Mã.']);
    expect(codeProblems([{ vietTat: 'HĐ' }, { vietTat: 'hđ' }], 'vietTat', 'Từ viết tắt', true)).toEqual(['Từ viết tắt "hđ" bị lặp.']);
    expect(templateProblems([{ ma: '01', maCha: null }, { ma: '02', maCha: '09' }, { ma: '03', maCha: '03' }])).toEqual([
      'Thư mục "02": mã cha "09" không có trong cây.',
      'Thư mục "03" không được là cha của chính nó.',
    ]);
    expect(numberPatternProblems([{ ma: 'DEN', mauSo: '{so}/{nam}' }, { ma: 'DI', mauSo: '{nam}' }])).toEqual(['Sổ "DI": mẫu số phải có {so}.']);
  });

  it('PL-73: nhóm thời hạn trống số năm hoặc căn cứ mang nhãn CHUA-DOI-CHIEU và không đến hạn', () => {
    expect(retentionLegalLabel({ soNam: null, vinhVien: false, canCu: null })).toBe('CHUA-DOI-CHIEU');
    expect(retentionLegalLabel({ soNam: 10, vinhVien: false, canCu: null })).toBe('CHUA-DOI-CHIEU');
    expect(retentionLegalLabel({ soNam: 10, vinhVien: false, canCu: 'Văn bản giả lập, điều 1' })).toBe('CO-CAN-CU');
    expect(retentionText({ soNam: null, vinhVien: false })).toBe('Chưa có số năm — không đến hạn');
    expect(retentionText({ soNam: null, vinhVien: true })).toBe('Vĩnh viễn');
  });

  it('cây mẫu xếp cha trước con theo thứ tự', () => {
    const rows = orderedTemplateRows([{ ma: '02', ten: 'B', maCha: null, thuTu: 2 }, { ma: '01a', ten: 'A1', maCha: '01', thuTu: 1 }, { ma: '01', ten: 'A', maCha: null, thuTu: 1 }]);
    expect(rows.map((row) => `${row.ma}:${row.cap}`)).toEqual(['01:0', '01a:1', '02:0']);
  });
});

describe('M28-12 Quản trị → Kho hồ sơ — màn hình', () => {
  const NODES = [{ ma: '01', ten: 'Pháp lý doanh nghiệp', maCha: null, thuTu: 1, tuGom: null, loaiMacDinh: null, doMatMacDinh: null, quyenXem: null }];
  const CONFIG = {
    cayMauCongTy: NODES, cayMauDonVi: NODES,
    loaiHoSo: [{ ma: 'HOP_DONG', ten: 'Hợp đồng', nhomThoiHan: 'XAY_DUNG', doMatMacDinh: 'BINH_THUONG', truongBatBuoc: ['soVanBan'], khoaKhiBanHanh: true, canOcr: true, tuKhoa: ['hợp đồng', 'hđ'] }],
    thoiHanLuu: [{ ma: 'XAY_DUNG', ten: 'Hồ sơ xây dựng công trình', soNam: null, vinhVien: false, mocTinh: 'KET_THUC_DU_AN', canCu: null }],
    trichChu: { bat: true, soTrangOcrToiDa: 200, kyTuToiThieuMoiTrang: 20, soTrangLon: 50, gioChayLon: { tu: '19:00', den: '06:00' }, mau: { so: ['^So (.+)$'], ngay: ['(?<d>\\d+)/(?<m>\\d+)/(?<y>\\d+)'], trichYeu: ['^V/v (.+)$'], noiBanHanh: ['^(.+)$'], nguoiKy: ['^(.+)$'] } },
    tuDienTim: [{ vietTat: 'BBNT', dayDu: 'biên bản nghiệm thu' }],
    macDinh: {} as Record<string, unknown>,
  };
  CONFIG.macDinh = { cayMauCongTy: NODES, cayMauDonVi: NODES, loaiHoSo: CONFIG.loaiHoSo, thoiHanLuu: CONFIG.thoiHanLuu, trichChu: CONFIG.trichChu, tuDienTim: CONFIG.tuDienTim };
  const VAN_THU = {
    doKhan: [{ ma: 'THUONG', ten: 'Thường', hanNgayLamViec: 7 }], doKhanMacDinh: 'THUONG', cachNhanGui: [{ ma: 'GIAY', ten: 'Bản giấy' }],
    soCongTy: [{ ma: 'DEN', ten: 'Sổ văn bản đến', chieu: 'DEN', mauSo: '{so}', loaiVanBan: [] }], soDuAn: [], noiBanHanh: 'Công ty giả lập',
  };

  it('hiện các phần, nhãn CHUA-DOI-CHIEU ở thời hạn lưu; sửa từ điển rồi lưu gửi đúng phần cấu hình', async () => {
    const server = mockServer({
      'GET /api/cau-hinh/kho-ho-so': CONFIG,
      'GET /api/cau-hinh/van-thu': { giaTri: VAN_THU, macDinh: VAN_THU },
      'GET /api/kho-ho-so/quan-tri/tai-lieu-mat': [{ thuMucId: 'tm-7', thuMuc: 'Tài chính – kế toán', phamVi: 'CONG_TY', donViId: null, soTaiLieuMat: 2 }],
      'PUT /api/cau-hinh/kho-ho-so/tu-dien-tim': { khoa: 'khoHoSo.tuDienTim' },
      'PUT /api/cau-hinh/van-thu': VAN_THU,
    });
    render(<DocStoreAdminTab />);
    for (const title of ['Cây mẫu công ty', 'Cây mẫu đơn vị', 'Loại hồ sơ', 'Thời hạn lưu', 'Sổ văn thư, độ khẩn', 'Từ điển tìm', 'Trích chữ và nhận dạng chữ', 'Tài liệu mật theo thư mục']) {
      expect(await screen.findByText(title, { selector: 'summary' })).toBeInTheDocument();
    }
    expect(screen.getAllByText('CHUA-DOI-CHIEU').length).toBeGreaterThan(0);
    expect(screen.getByText('Chưa có số năm — không đến hạn')).toBeInTheDocument();
    expect(await screen.findByText('Tài chính – kế toán')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Viết tắt, đồng nghĩa dòng 1'), { target: { value: 'BBNT' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Thêm dòng' }).at(-1)!);
    fireEvent.change(screen.getByLabelText('Viết tắt, đồng nghĩa dòng 2'), { target: { value: 'NKTC' } });
    fireEvent.change(screen.getByLabelText('Cụm đầy đủ dòng 2'), { target: { value: 'nhật ký thi công' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu từ điển tìm' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'PUT' && call.url.endsWith('/tu-dien-tim'))).toBe(true));
    const put = server.calls.find((call) => call.method === 'PUT' && call.url.endsWith('/tu-dien-tim'))!;
    expect(JSON.parse(String(put.body))).toEqual({ muc: [{ vietTat: 'BBNT', dayDu: 'biên bản nghiệm thu' }, { vietTat: 'NKTC', dayDu: 'nhật ký thi công' }] });
  });

  it('mã lặp thì ẩn nút lưu và báo; mẫu số văn thư thiếu {so} cũng vậy', async () => {
    mockServer({
      'GET /api/cau-hinh/kho-ho-so': CONFIG,
      'GET /api/cau-hinh/van-thu': { giaTri: VAN_THU, macDinh: VAN_THU },
      'GET /api/kho-ho-so/quan-tri/tai-lieu-mat': [],
    });
    render(<DocStoreAdminTab />);
    await screen.findByText('Từ điển tìm', { selector: 'summary' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Thêm dòng' }).at(-1)!);
    fireEvent.change(screen.getByLabelText('Viết tắt, đồng nghĩa dòng 2'), { target: { value: 'bbnt' } });
    fireEvent.change(screen.getByLabelText('Cụm đầy đủ dòng 2'), { target: { value: 'biên bản' } });
    expect(await screen.findByText('Từ viết tắt "bbnt" bị lặp.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lưu từ điển tìm' })).toBeNull();
    const mau = await screen.findByLabelText('Mẫu số dòng 1');
    fireEvent.change(mau, { target: { value: '{nam}' } });
    expect(screen.getByText('Sổ "DEN": mẫu số phải có {so}.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lưu sổ văn thư, độ khẩn' })).toBeNull();
  });
});
