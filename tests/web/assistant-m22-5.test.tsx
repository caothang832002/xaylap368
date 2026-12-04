// M22-5 (docs/55 mục 6.2, 6.5, 4.3, 4.8; kiểm thử M22 số 5, 6, 15 phần giao diện): trợ lý hỏi đáp — ngăn bên (máy tính), trang #/tro-ly
// (điện thoại), bảng số liệu có ô "không được xem", nguồn bấm được, nhãn nhà cung cấp, Đúng/Sai, lịch sử của mình; thẻ Quản trị → Trợ lý AI
// (cấu hình troLyAi và thứ tự ưu tiên, câu hỏi mẫu, từ điển nghiệp vụ, vết và câu bị đánh dấu sai). Dữ liệu giả lập; mọi số do máy chủ trả.
// TC-PL-015, TC-PL-016: máy chủ kiểm số và chọn nhà cung cấp; giao diện chỉ hiện đúng nhãn và lời báo của máy chủ.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { visibleAdminTabs } from '../../app/web/src/admin/model';
import { AssistantAdminTab } from '../../app/web/src/assistant/AssistantAdmin';
import { AssistantPanel } from '../../app/web/src/assistant/AssistantPanel';
import { AssistantDrawer, canUseAssistant } from '../../app/web/src/assistant/AssistantShell';
import {
  allSources, cellText, chronological, hasHiddenCells, moveItem, OPEN_ASSISTANT_EVENT, parseKeywords, providerLabel, sampleErrors, sourceHref,
  type AssistantTurnView, type ToolResult,
} from '../../app/web/src/assistant/model';
import { AppShell } from '../../app/web/src/layout/AppShell';
import { CommandCenterPage } from '../../app/web/src/pages/CommandCenterPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const DIRECTOR = { id: 'u-bgd', hoTen: 'Giám đốc giả lập', vaiTro: [{ vaiTro: 'BAN_GIAM_DOC', duAnId: null, quyen: ['DU_AN_XEM', 'DIEU_HANH_XEM', 'TRO_LY_HOI', 'DONG_TIEN_XEM'] }], quyenCapRieng: [] };
const CHIEF = { id: 'u-cht', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'TRO_LY_HOI'] }], quyenCapRieng: [] };
const ENGINEER = { id: 'u-kt', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM'] }], quyenCapRieng: [] };
const SUPERVISOR = { id: 'u-tvgs', taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'TU_VAN_GIAM_SAT', duAnId: 'p1', quyen: ['DU_AN_XEM', 'TRO_LY_HOI'] }], quyenCapRieng: [] };
const ADMIN = { id: 'u-qt', vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['AI_QUAN_TRI'] }], quyenCapRieng: [] };

const debtTable = (hidden: boolean): ToolResult => ({
  congCu: 'CONG_NO_PHAI_THU',
  tieuDe: 'Công nợ phải thu theo dự án',
  cot: [
    { khoa: 'duAn', nhan: 'Dự án', kieu: 'CHU' },
    { khoa: 'conPhaiThu', nhan: 'Còn phải thu', kieu: 'TIEN' },
    { khoa: 'quaHan', nhan: 'Quá hạn', kieu: 'TIEN' },
    { khoa: 'tyLe', nhan: 'Tỷ lệ đã thu', kieu: 'PHAN_VAN' },
    { khoa: 'hanCuoi', nhan: 'Hạn gần nhất', kieu: 'NGAY' },
  ],
  dong: [{ duAn: 'GL-CAU-01 – Cầu giả lập', conPhaiThu: hidden ? null : '1250000000', quaHan: hidden ? null : '300000000', tyLe: 6250, hanCuoi: '2026-12-15' }],
  nguon: [{ loai: 'DU_AN', ma: 'p1', nhan: 'Dòng tiền GL-CAU-01', duongDan: '#/du-an/p1/dong-tien' }],
  ghiChu: ['Chỉ tính phần việc của 368 trong liên danh.'],
  tongHop: { soDong: 1 },
});

const turn = (o: Partial<AssistantTurnView> = {}): AssistantTurnView => ({
  luotId: 't1', phienId: 's1', cauHoi: 'Còn bao nhiêu tiền chưa thu, bao nhiêu quá hạn?',
  traLoi: 'Còn phải thu 1.250.000.000 đồng, trong đó quá hạn 300.000.000 đồng.', traLoiDuoc: true,
  bang: [debtTable(false)], nguon: [{ loai: 'DU_AN', ma: 'p1', nhan: 'Dòng tiền GL-CAU-01', duongDan: '#/du-an/p1/dong-tien' }],
  nhaCungCap: { ma: 'MAU_CAU', ten: 'Mẫu câu', guiRaNgoai: false }, kiemSo: { hopLe: true, soKhongCoNguon: [], soDaKiem: 2 }, daThay: false, goiY: [],
  ...o,
});

const SAMPLES = { cauHoi: [{ cauHoi: 'Còn bao nhiêu tiền chưa thu, bao nhiêu quá hạn?', congCu: 'CONG_NO_PHAI_THU' }, { cauHoi: 'Dự án nào đang chậm tiến độ, chậm ở đâu?', congCu: 'TIEN_DO_DU_AN' }] };

beforeEach(() => {
  setToken('tok');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M22-5: hàm thuần', () => {
  it('nhãn nhà cung cấp: mẫu câu ghi "không gửi ra ngoài"; nhà cung cấp ngoài và tại chỗ ghi rõ; lịch sử chỉ có mã kèm cờ gửi ra ngoài', () => {
    expect(providerLabel(turn())).toBe('Trả lời theo mẫu câu, không gửi ra ngoài');
    expect(providerLabel({ nhaCungCap: 'MAU_CAU', guiRaNgoai: false })).toBe('Trả lời theo mẫu câu, không gửi ra ngoài');
    expect(providerLabel({ nhaCungCap: { ma: 'LLM_NGOAI', ten: 'Mô hình ngoài giả lập', guiRaNgoai: true } })).toContain('nhà cung cấp ngoài');
    expect(providerLabel({ nhaCungCap: 'LLM_TAI_CHO', guiRaNgoai: false })).toContain('chạy tại máy chủ');
  });

  it('ô bảng: tiền chèn dấu chấm, số bị che hiện "không được xem" (không suy ra), phần vạn thành phần trăm, ngày dd/mm/yyyy', () => {
    expect(cellText('1250000000', 'TIEN')).toBe('1.250.000.000');
    expect(cellText(null, 'TIEN')).toBe('không được xem');
    expect(cellText(null, 'CHU')).toBe('');
    expect(cellText(6250, 'PHAN_VAN')).toBe('62,5%');
    expect(cellText('2026-12-15', 'NGAY')).toBe('15/12/2026');
    expect(cellText(1234, 'SO')).toBe('1.234');
    expect(hasHiddenCells(debtTable(true))).toBe(true);
    expect(hasHiddenCells(debtTable(false))).toBe(false);
  });

  it('nguồn: gom không trùng; chỉ nhận đường dẫn trong ứng dụng, bỏ đường dẫn ngoài hoặc javascript:', () => {
    expect(allSources(turn())).toHaveLength(1);
    expect(sourceHref('#/du-an/p1/dong-tien')).toBe('#/du-an/p1/dong-tien');
    expect(sourceHref('du-an/p1')).toBe('#/du-an/p1');
    expect(sourceHref('javascript:alert(1)')).toBeNull();
    expect(sourceHref('https://example.com')).toBeNull();
  });

  it('thứ tự ưu tiên, từ khóa, kiểm câu hỏi mẫu, lịch sử theo thời gian', () => {
    expect(moveItem(['A', 'B', 'C'], 2, -1)).toEqual(['A', 'C', 'B']);
    expect(moveItem(['A', 'B'], 0, -1)).toEqual(['A', 'B']);
    expect(parseKeywords(' công nợ, phải thu; công nợ ,, ')).toEqual(['công nợ', 'phải thu']);
    expect(sampleErrors([{ cauHoi: 'ab', congCu: '', tuKhoa: [] }], ['CONG_NO_PHAI_THU'])).toHaveLength(3);
    expect(sampleErrors([{ cauHoi: 'Câu hỏi?', congCu: 'KHONG_CO', tuKhoa: ['x'] }], ['CONG_NO_PHAI_THU'])[0]).toContain('không có trong danh mục');
    expect(sampleErrors([{ cauHoi: 'Câu hỏi?', congCu: 'CONG_NO_PHAI_THU', tuKhoa: ['x'] }], ['CONG_NO_PHAI_THU'])).toEqual([]);
    expect(chronological([{ luc: '2026-12-04T02:00:00Z' }, { luc: '2026-12-04T01:00:00Z' }])[0]!.luc).toBe('2026-12-04T01:00:00Z');
  });

  it('lối vào: chỉ người có TRO_LY_HOI, tài khoản ngoài không thấy (kiểm thử M22 số 15); đường dẫn #/tro-ly; thẻ Quản trị chỉ với AI_QUAN_TRI', () => {
    expect(canUseAssistant(DIRECTOR)).toBe(true);
    expect(canUseAssistant(CHIEF)).toBe(true);
    expect(canUseAssistant(ENGINEER)).toBe(false);
    expect(canUseAssistant(SUPERVISOR)).toBe(false);
    expect(canUseAssistant(null)).toBe(false);
    expect(parseRoute('tro-ly')).toEqual({ page: 'tro-ly' });
    expect(parseRoute('quan-tri/tro-ly')).toEqual({ page: 'quan-tri', tab: 'tro-ly' });
    expect(visibleAdminTabs(ADMIN)).toContain('tro-ly');
    expect(visibleAdminTabs(DIRECTOR)).not.toContain('tro-ly');
  });
});

describe('M22-5: ô hỏi và câu trả lời', () => {
  it('bấm câu gợi ý: gửi câu hỏi; câu trả lời có chữ, bảng số liệu, nguồn bấm được, nhãn mẫu câu; câu sau gửi kèm mã phiên', async () => {
    const { calls } = mockServer({
      '/api/tro-ly/cau-hoi-mau': SAMPLES,
      'POST /api/tro-ly/hoi': () => ({ body: turn() }),
    });
    render(<AssistantPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Còn bao nhiêu tiền chưa thu, bao nhiêu quá hạn?' }));
    const card = await screen.findByRole('article', { name: /Hỏi: Còn bao nhiêu tiền/ });
    expect(within(card).getByText(/Còn phải thu 1.250.000.000 đồng/)).toBeInTheDocument();
    const table = within(card).getByRole('table');
    expect(within(table).getByText('1.250.000.000')).toBeInTheDocument();
    expect(within(table).getByText('62,5%')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Dòng tiền GL-CAU-01' })).toHaveAttribute('href', '#/du-an/p1/dong-tien');
    expect(within(card).getByText('Trả lời theo mẫu câu, không gửi ra ngoài')).toBeInTheDocument();
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.body))).toEqual({ cauHoi: 'Còn bao nhiêu tiền chưa thu, bao nhiêu quá hạn?' });

    fireEvent.change(screen.getByLabelText('Câu hỏi'), { target: { value: 'Dự án nào chậm?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hỏi' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2));
    expect(JSON.parse(String(calls.filter((c) => c.method === 'POST')[1]!.body))).toEqual({ cauHoi: 'Dự án nào chậm?', phienId: 's1' });
  });

  it('kiểm thử M22 số 6: người không có quyền xem tiền thấy "không được xem" trong bảng, không có số; mở từ Điều hành gửi kèm dự án', async () => {
    const { calls } = mockServer({
      '/api/tro-ly/cau-hoi-mau': SAMPLES,
      'POST /api/tro-ly/hoi': () => ({ body: turn({ traLoi: 'Còn phải thu: không được xem.', bang: [debtTable(true)] }) }),
    });
    render(<AssistantPanel projectId="p1" />);
    fireEvent.change(await screen.findByLabelText('Câu hỏi'), { target: { value: 'Còn bao nhiêu tiền chưa thu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hỏi' }));
    const table = await screen.findByRole('table');
    expect(within(table).getAllByText('không được xem')).toHaveLength(2);
    expect(within(table).queryByText(/1\.250/)).toBeNull();
    expect(screen.getByText(/trợ lý không suy ra số đó/)).toBeInTheDocument();
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.body))).toEqual({ cauHoi: 'Còn bao nhiêu tiền chưa thu', duAnId: 'p1' });
  });

  it('TC-PL-015: câu trả lời bị thay vì số không có nguồn được ghi rõ; câu không trả lời được không có bảng, có gợi ý câu gần nhất bấm được', async () => {
    let n = 0;
    mockServer({
      '/api/tro-ly/cau-hoi-mau': SAMPLES,
      'POST /api/tro-ly/hoi': () => {
        n += 1;
        return n === 1
          ? { body: turn({ luotId: 't1', daThay: true, kiemSo: { hopLe: false, soKhongCoNguon: ['2 tỷ'], soDaKiem: 3 } }) }
          : { body: turn({ luotId: 't2', cauHoi: 'Thời tiết mai thế nào?', traLoi: 'Chưa trả lời được câu này bằng số liệu trong phần mềm.', traLoiDuoc: false, bang: [], nguon: [], goiY: ['Dự án nào đang chậm tiến độ, chậm ở đâu?'] }) };
      },
    });
    render(<AssistantPanel />);
    fireEvent.change(await screen.findByLabelText('Câu hỏi'), { target: { value: 'Còn bao nhiêu tiền chưa thu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hỏi' }));
    expect(await screen.findByText(/đã được thay bằng bảng số liệu vì bản viết tự do có số không có nguồn/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Câu hỏi'), { target: { value: 'Thời tiết mai thế nào?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hỏi' }));
    const card = await screen.findByRole('article', { name: 'Hỏi: Thời tiết mai thế nào?' });
    expect(within(card).queryByRole('table')).toBeNull();
    expect(within(card).getByRole('button', { name: 'Dự án nào đang chậm tiến độ, chậm ở đâu?' })).toBeInTheDocument();
  });

  it('Đúng/Sai gửi đánh giá của lượt; câu "Sai" báo đã gửi quản trị xem lại', async () => {
    const { calls } = mockServer({
      '/api/tro-ly/cau-hoi-mau': SAMPLES,
      'POST /api/tro-ly/hoi': () => ({ body: turn() }),
      'PUT /api/tro-ly/luot/t1/danh-gia': (init: RequestInit | undefined) => ({ body: { ...turn(), danhGia: JSON.parse(String(init?.body)).danhGia } }),
    });
    render(<AssistantPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Còn bao nhiêu tiền chưa thu, bao nhiêu quá hạn?' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sai' }));
    expect(await screen.findByText(/Đã gửi cho quản trị xem lại/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sai' })).toHaveAttribute('aria-pressed', 'true');
    expect(JSON.parse(String(calls.find((c) => c.method === 'PUT')!.body))).toEqual({ danhGia: 'SAI' });
  });

  it('lỗi của máy chủ hiện nguyên văn tiếng Việt; trợ lý bị tắt hoặc tài khoản ngoài: không hiện ô hỏi (kiểm thử M22 số 15)', async () => {
    mockServer({ '/api/tro-ly/cau-hoi-mau': () => ({ status: 403, body: { message: 'Tài khoản ngoài không dùng được trợ lý.' } }) });
    const { unmount } = render(<AssistantPanel />);
    expect(await screen.findByText('Tài khoản ngoài không dùng được trợ lý.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Câu hỏi')).toBeNull();
    unmount();

    mockServer({ '/api/tro-ly/cau-hoi-mau': SAMPLES, 'POST /api/tro-ly/hoi': () => ({ status: 400, body: { message: 'Câu hỏi không quá 1000 ký tự.' } }) });
    render(<AssistantPanel />);
    fireEvent.change(await screen.findByLabelText('Câu hỏi'), { target: { value: 'Câu hỏi dài' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hỏi' }));
    expect(await screen.findByText('Câu hỏi không quá 1000 ký tự.')).toBeInTheDocument();
  });

  it('lịch sử của tôi: hiện các lượt cũ (cũ trước), nhãn nhà cung cấp theo mã', async () => {
    mockServer({
      '/api/tro-ly/cau-hoi-mau': SAMPLES,
      '/api/tro-ly/lich-su': { luot: [
        { ...turn({ luotId: 'h2', cauHoi: 'Câu hỏi sau' }), nhaCungCap: 'MAU_CAU', guiRaNgoai: false, luc: '2026-12-04T03:00:00Z', danhGia: 'DUNG' },
        { ...turn({ luotId: 'h1', cauHoi: 'Câu hỏi trước' }), nhaCungCap: 'MAU_CAU', guiRaNgoai: false, luc: '2026-12-03T03:00:00Z' },
      ] },
    });
    render(<AssistantPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lịch sử của tôi' }));
    const history = await screen.findByRole('region', { name: 'Lịch sử hỏi đáp của tôi' });
    const cards = await within(history).findAllByRole('article');
    expect(cards.map((c) => c.getAttribute('aria-label'))).toEqual(['Hỏi: Câu hỏi trước', 'Hỏi: Câu hỏi sau']);
    expect(within(cards[1]!).getByRole('button', { name: 'Đúng' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('M22-5: lối mở từ thanh trên và từ Điều hành', () => {
  const wide = (matches: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches, media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));

  it('thanh trên có nút Hỏi trợ lý với người có quyền; màn hình rộng mở ngăn bên phải, Esc đóng', async () => {
    wide(true);
    mockServer({ '/api/du-an': [], '/api/tro-ly/cau-hoi-mau': SAMPLES });
    render(<AppShell me={DIRECTOR as never} route={{ page: 'du-an' }} onLogout={() => undefined}>{null}</AppShell>);
    const link = screen.getByRole('link', { name: 'Hỏi trợ lý' });
    expect(link).toHaveAttribute('href', '#/tro-ly');
    fireEvent.click(link);
    const drawer = await screen.findByRole('dialog', { name: 'Trợ lý hỏi đáp' });
    expect(await within(drawer).findByRole('button', { name: 'Dự án nào đang chậm tiến độ, chậm ở đâu?' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Trợ lý hỏi đáp' })).toBeNull());
  });

  it('điện thoại: nút là đường dẫn sang trang #/tro-ly (không mở ngăn); người không có quyền và tài khoản ngoài không có nút', () => {
    wide(false);
    mockServer({ '/api/du-an': [] });
    const { unmount } = render(<AppShell me={CHIEF as never} route={{ page: 'du-an' }} onLogout={() => undefined}>{null}</AppShell>);
    const link = screen.getByRole('link', { name: 'Hỏi trợ lý' });
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    expect(screen.queryByRole('dialog', { name: 'Trợ lý hỏi đáp' })).toBeNull();
    unmount();
    render(<AppShell me={ENGINEER as never} route={{ page: 'du-an' }} onLogout={() => undefined}>{null}</AppShell>);
    expect(screen.queryByRole('link', { name: 'Hỏi trợ lý' })).toBeNull();
  });

  it('ngăn bên nhận dự án khi mở từ Điều hành đang lọc dự án', async () => {
    const { calls } = mockServer({ '/api/tro-ly/cau-hoi-mau': SAMPLES, 'POST /api/tro-ly/hoi': () => ({ body: turn() }) });
    render(<AssistantDrawer />);
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_ASSISTANT_EVENT, { detail: { projectId: 'p1' } }));
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Còn bao nhiêu tiền chưa thu, bao nhiêu quá hạn?' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.body)).duAnId).toBe('p1');
  });

  it('Điều hành: nút "Hỏi trợ lý" đã dùng được (không còn "sắp có"), là đường dẫn tới trợ lý', async () => {
    wide(false);
    mockServer({
      '/api/toi': DIRECTOR,
      '/api/du-an': [],
      '/api/dieu-hanh/viec-can-xu-ly': { ngay: '2026-12-04', quyTacXepHang: '', tongHop: { tong: 0, do: 0, vang: 0, dangAn: 0, hienToiDa: 30 }, viec: [] },
      '/api/dieu-hanh/du-bao': { ngay: '2026-12-04', nhan: '', quyTac: { tienDo: '', chiPhi: '', soNgayDonGia: 30 }, nguong: { treDoNgayLamViec: 10, soNgayNangSuat: 14, vuotDoPhanVan: 500 }, tongHop: { mocNguyCoTre: 0, tienDoDo: 0, tienDoVang: 0, chiPhiDo: 0, chiPhiVang: 0 }, duAn: [] },
      '/api/dieu-hanh/du-bao/xu-huong': { ngay: '2026-12-04', soTuan: 8, chup: [] },
    });
    render(<CommandCenterPage />);
    const link = await screen.findByRole('link', { name: 'Hỏi trợ lý' });
    expect(link).toHaveAttribute('href', '#/tro-ly');
    expect(screen.queryByText(/sắp có/)).toBeNull();
  });
});

describe('M22-5: Quản trị → Trợ lý AI', () => {
  const CONFIG = { batDieuHanh: true, batTroLy: true, choPhepNhaCungCapNgoai: false, gioBanTinSang: '06:30', soViecToiDa: 30, uuTien: ['MOC_HOP_DONG', 'BAO_LANH'], nguongDuBao: { treDoNgayLamViec: 10, soNgayNangSuat: 14, vuotDoPhanVan: 500 } };
  const TOOLS = { congCu: [{ ma: 'CONG_NO_PHAI_THU', moTa: 'Công nợ phải thu', thamSo: ['duAnId'] }, { ma: 'TIEN_DO_DU_AN', moTa: 'Tiến độ dự án', thamSo: ['duAnId'] }] };
  const routes = (extra: Record<string, unknown> = {}) => ({
    '/api/cau-hinh/tro-ly-ai': { ...CONFIG, macDinh: CONFIG },
    'PUT /api/cau-hinh/tro-ly-ai': (init: RequestInit | undefined) => ({ body: JSON.parse(String(init?.body)) }),
    '/api/tro-ly/quan-tri/cau-hoi-mau': { dangDungMacDinh: true, cauHoi: [{ cauHoi: 'Còn bao nhiêu tiền chưa thu?', congCu: 'CONG_NO_PHAI_THU', tuKhoa: ['chưa thu', 'công nợ'] }], macDinh: [] },
    'PUT /api/tro-ly/quan-tri/cau-hoi-mau': () => ({ body: { dangDungMacDinh: false, cauHoi: [], macDinh: [] } }),
    '/api/tro-ly/cong-cu': TOOLS,
    '/api/tro-ly/quan-tri/tu-dien': { muc: [{ id: 'k1', thuatNgu: 'sản lượng', dongNghia: ['giá trị thực hiện'], yNghia: null, congCu: 'TIEN_DO_DU_AN', duAnId: null, daXacNhan: false, xacNhanLuc: null }], ghiChu: 'Mục chưa xác nhận thì trợ lý không dùng.' },
    'PUT /api/tro-ly/quan-tri/tu-dien/k1/xac-nhan': { id: 'k1', daXacNhan: true },
    'POST /api/tro-ly/quan-tri/tu-dien': { id: 'k2', daXacNhan: false },
    '/api/tro-ly/quan-tri/vet': (_: unknown, url: string) => ({
      body: { tong: 1, trang: 1, luot: [{ ...turn({ luotId: 'v1', cauHoi: url.includes('sai=1') ? 'Câu bị đánh dấu sai' : 'Câu bình thường' }), nhaCungCap: 'MAU_CAU', guiRaNgoai: false, danhGia: url.includes('sai=1') ? 'SAI' : null, nguoiHoi: 'Giám đốc giả lập', keHoach: [], luc: '2026-12-04T02:00:00Z' }] },
    }),
    ...extra,
  });

  it('cấu hình: đổi thứ tự ưu tiên rồi lưu gửi đúng danh sách; bật nhà cung cấp ngoài hiện lời nhắc điều kiện từng dự án', async () => {
    const { calls } = mockServer(routes());
    render(<AssistantAdminTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Đưa Bảo lãnh lên' }));
    fireEvent.click(screen.getByText('Cho phép trợ lý dùng nhà cung cấp AI ngoài (còn cần từng dự án bật)'));
    expect(screen.getByText(/mọi dự án mà câu hỏi chạm tới đều đã bật/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/cau-hinh/tro-ly-ai')).toBe(true));
    const body = JSON.parse(String(calls.find((c) => c.method === 'PUT' && c.url === '/api/cau-hinh/tro-ly-ai')!.body));
    expect(body.uuTien).toEqual(['BAO_LANH', 'MOC_HOP_DONG']);
    expect(body.choPhepNhaCungCapNgoai).toBe(true);
    expect(body).not.toHaveProperty('macDinh');
  });

  it('câu hỏi mẫu: sửa từ khóa rồi lưu gửi cả bộ; câu thiếu công cụ thì không cho lưu; "Quay về bộ mặc định" gửi mảng rỗng', async () => {
    const { calls } = mockServer(routes());
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<AssistantAdminTab />);
    fireEvent.change(await screen.findByLabelText('Từ khóa'), { target: { value: 'chưa thu, công nợ, nợ đọng' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu câu hỏi mẫu' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT' && c.url === '/api/tro-ly/quan-tri/cau-hoi-mau')).toHaveLength(1));
    expect(JSON.parse(String(calls.find((c) => c.method === 'PUT' && c.url === '/api/tro-ly/quan-tri/cau-hoi-mau')!.body))).toEqual([
      { cauHoi: 'Còn bao nhiêu tiền chưa thu?', congCu: 'CONG_NO_PHAI_THU', tuKhoa: ['chưa thu', 'công nợ', 'nợ đọng'] },
    ]);
  });

  it('câu hỏi mẫu mới chưa chọn công cụ: nút Lưu bị khóa và có lời báo; quay về mặc định gửi mảng rỗng', async () => {
    const { calls } = mockServer(routes());
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<AssistantAdminTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm câu hỏi mẫu' }));
    expect(screen.getByRole('button', { name: 'Lưu câu hỏi mẫu' })).toBeDisabled();
    expect(screen.getByText(/Câu 2: câu hỏi quá ngắn/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Quay về bộ mặc định' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/tro-ly/quan-tri/cau-hoi-mau')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'PUT' && c.url === '/api/tro-ly/quan-tri/cau-hoi-mau')!.body))).toEqual([]);
  });

  it('từ điển: mục chưa xác nhận ghi "chưa dùng", bấm Xác nhận gọi đúng API; vết mặc định lọc câu bị đánh dấu sai, bỏ lọc thì xem mọi lượt', async () => {
    const { calls } = mockServer(routes());
    render(<AssistantAdminTab />);
    expect(await screen.findByText('Chưa xác nhận — chưa dùng')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/tro-ly/quan-tri/tu-dien/k1/xac-nhan')).toBe(true));
    expect(await screen.findByText('Câu bị đánh dấu sai')).toBeInTheDocument();
    expect(calls.some((c) => c.url.startsWith('/api/tro-ly/quan-tri/vet?') && c.url.includes('sai=1'))).toBe(true);
    fireEvent.click(screen.getByText('Chỉ câu trả lời bị đánh dấu sai'));
    expect(await screen.findByText('Câu bình thường')).toBeInTheDocument();
  });
});
