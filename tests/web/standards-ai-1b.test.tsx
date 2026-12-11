// AI-1b (docs/75; API AI-1; PL-18 — CHUA-DOI-CHIEU): Kho hồ sơ → Văn bản kỹ thuật — danh sách lọc hiệu lực, loại; khai báo từ tài liệu kho
// công ty; sửa hiệu lực, thay bởi; Tách lại khi chưa có điều khoản; mục lục; ô hỏi đáp chỉ hiện đoạn trích nguyên văn kèm số hiệu, điều,
// khoản, trang và nút mở đúng trang; không có thì hiện đúng câu "Chưa có văn bản trong kho cho câu hỏi này". Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  citationText,
  EMPTY_FORM,
  filterStandards,
  formBody,
  formProblem,
  NO_DOCUMENT_ANSWER,
  openPagePath,
  splitText,
  validityText,
  type Excerpt,
  type StandardRow,
} from '../../app/web/src/docstore/standards-model';
import { parseRoute } from '../../app/web/src/router';
import { StandardsPage } from '../../app/web/src/pages/StandardsPage';
import { mockServer } from './helpers';

const DOC = '00000000-0000-4000-8000-00000000d001';
const row = (over: Partial<StandardRow> = {}): StandardRow => ({
  id: 's1',
  taiLieuId: DOC,
  tenTaiLieu: 'Văn bản giả lập 01.pdf',
  soHieu: 'TCVN 0001:2000',
  ten: 'Kết cấu giả lập — thi công và nghiệm thu',
  nam: 2000,
  loai: 'TCVN',
  loaiNhan: 'Tiêu chuẩn quốc gia',
  hieuLuc: 'CON_HIEU_LUC',
  hieuLucNhan: 'Còn hiệu lực',
  thayBoi: null,
  cachTach: 'DIEU_KHOAN',
  phienBanDaTachId: 'v1',
  tachLuc: '2026-12-10T01:00:00.000Z',
  soDoan: 12,
  capNhatLuc: '2026-12-10T01:00:00.000Z',
  ...over,
});
const excerpt = (over: Partial<Excerpt> = {}): Excerpt => ({
  vanBanId: 's1',
  taiLieuId: DOC,
  phienBanId: 'v1',
  soHieu: 'TCVN 0001:2000',
  ten: 'Kết cấu giả lập — thi công và nghiệm thu',
  nam: 2000,
  hieuLuc: 'CON_HIEU_LUC',
  hieuLucNhan: 'Còn hiệu lực',
  thayBoi: null,
  dieu: '6',
  khoan: '2',
  tieuDe: 'Tháo dỡ ván khuôn',
  trang: 12,
  viTri: 'Điều 6 khoản 2, trang 12',
  trichDan: 'Đoạn giả lập: ván khuôn chỉ được tháo khi bê tông đạt cường độ cần thiết.',
  diem: 3,
  ...over,
});
const ME_EDITOR = { id: 'u1', hoTen: 'Văn thư giả lập', vaiTro: [{ vaiTro: 'VAN_THU', duAnId: null, quyen: ['KHO_HO_SO_XEM', 'KHO_HO_SO_SUA'] }] };
const ME_VIEWER = { id: 'u2', hoTen: 'Kỹ sư giả lập', vaiTro: [{ vaiTro: 'KY_THUAT', duAnId: null, quyen: ['KHO_HO_SO_XEM'] }] };

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('AI-1b: hàm thuần, đường dẫn', () => {
  it('đường dẫn trang, mở đúng trang tài liệu, nhãn hiệu lực, trích dẫn, lọc, kiểm form', () => {
    expect(parseRoute('#/kho-ho-so/van-ban-ky-thuat')).toEqual({ page: 'van-ban-ky-thuat', id: null });
    expect(parseRoute('#/kho-ho-so/van-ban-ky-thuat/s1')).toEqual({ page: 'van-ban-ky-thuat', id: 's1' });
    expect(openPagePath(DOC, 12)).toBe(`tim-ho-so/mo/${DOC}/trang/12`);
    expect(parseRoute(`#/${openPagePath(DOC, 12)}`)).toEqual({ page: 'mo-ho-so', id: DOC, trang: 12 });
    expect(validityText(row({ hieuLuc: 'BI_THAY_THE', hieuLucNhan: 'Bị thay thế', thayBoi: 'TCVN 0002:2020' }))).toBe('Bị thay thế bởi TCVN 0002:2020');
    expect(citationText(excerpt())).toBe('TCVN 0001:2000 — Kết cấu giả lập — thi công và nghiệm thu (2000), Điều 6 khoản 2, trang 12');
    const rows = [row(), row({ id: 's2', soHieu: 'QCVN 0001:2010', ten: 'Quy chuẩn an toàn giả lập', loai: 'QCVN' })];
    expect(filterStandards(rows, 'QCVN', '').map((r) => r.id)).toEqual(['s2']);
    expect(filterStandards(rows, '', 'ket cau').map((r) => r.id)).toEqual(['s1']);
    expect(splitText(row({ soDoan: 0 }))).toMatch(/Tách lại/);
    expect(formProblem(EMPTY_FORM)).toBe('Nhập số hiệu văn bản.');
    expect(formProblem({ ...EMPTY_FORM, soHieu: 'X', ten: 'Y', nam: '95' })).toMatch(/4 chữ số/);
    expect(formProblem({ ...EMPTY_FORM, soHieu: 'X', ten: 'Y', hieuLuc: 'BI_THAY_THE' })).toMatch(/thay thế/);
    expect(formBody({ ...EMPTY_FORM, soHieu: ' X ', ten: 'Y', nam: '2000', thayBoi: 'Z' })).toEqual({ soHieu: 'X', ten: 'Y', nam: 2000, loai: 'TCVN', hieuLuc: 'CON_HIEU_LUC', thayBoi: null });
  });
});

describe('AI-1b: hỏi đáp tiêu chuẩn', () => {
  it('hiện từng đoạn trích nguyên văn kèm số hiệu, điều, khoản, trang và nút mở đúng trang; gửi đúng ô chọn gồm văn bản hết hiệu lực', async () => {
    const server = mockServer({
      '/api/toi': ME_VIEWER,
      '/api/van-ban-ky-thuat': [row()],
      'POST /api/van-ban-ky-thuat/hoi-dap': {
        cheDo: 'TRICH_NGUYEN_VAN',
        traLoi: 'Các đoạn trích nguyên văn từ văn bản trong kho, xếp theo độ khớp. Có đoạn từ văn bản HẾT HIỆU LỰC hoặc BỊ THAY THẾ — chỉ để tham khảo.',
        tuKhoa: ['van', 'khuon'],
        doan: [excerpt(), excerpt({ vanBanId: 's9', soHieu: 'TCVN 0009:1990', hieuLuc: 'BI_THAY_THE', hieuLucNhan: 'Bị thay thế', thayBoi: 'TCVN 0001:2000', viTri: 'mục 4.1, trang 3', dieu: '4.1', khoan: null, trang: 3, trichDan: 'Đoạn cũ giả lập.' })],
      },
    });
    render(<StandardsPage id={null} />);
    fireEvent.change(screen.getByLabelText(/Câu hỏi/), { target: { value: 'tháo ván khuôn' } });
    fireEvent.click(screen.getByLabelText(/Gồm cả văn bản hết hiệu lực/));
    fireEvent.click(screen.getByRole('button', { name: 'Tìm đoạn trích' }));
    const list = await screen.findByRole('list', { name: 'Đoạn trích nguyên văn' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('TCVN 0001:2000 — Kết cấu giả lập — thi công và nghiệm thu (2000), Điều 6 khoản 2, trang 12');
    expect(items[0].querySelector('blockquote')?.textContent).toBe('Đoạn giả lập: ván khuôn chỉ được tháo khi bê tông đạt cường độ cần thiết.');
    expect(within(items[0]).getByRole('link', { name: 'Mở trang 12 của tài liệu' }).getAttribute('href')).toBe(`#/tim-ho-so/mo/${DOC}/trang/12`);
    expect(items[1].textContent).toContain('Bị thay thế bởi TCVN 0001:2000');
    expect(screen.getByText(/HẾT HIỆU LỰC hoặc BỊ THAY THẾ — chỉ để tham khảo/)).toBeTruthy();
    const sent = JSON.parse(String(server.calls.find((c) => c.url === '/api/van-ban-ky-thuat/hoi-dap')?.body));
    expect(sent).toEqual({ cauHoi: 'tháo ván khuôn', gomHetHieuLuc: true });
  });

  it('không có đoạn nào: hiện đúng câu "Chưa có văn bản trong kho cho câu hỏi này", không có đoạn trích nào khác', async () => {
    mockServer({
      '/api/toi': ME_VIEWER,
      '/api/van-ban-ky-thuat': [],
      'POST /api/van-ban-ky-thuat/hoi-dap': { cheDo: 'TRICH_NGUYEN_VAN', traLoi: NO_DOCUMENT_ANSWER, tuKhoa: ['xyz'], doan: [] },
    });
    render(<StandardsPage id={null} />);
    fireEvent.change(screen.getByLabelText(/Câu hỏi/), { target: { value: 'câu hỏi giả lập' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm đoạn trích' }));
    expect(await screen.findByText('Chưa có văn bản trong kho cho câu hỏi này')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Đoạn trích nguyên văn' })).toBeNull();
    // Người chỉ xem kho không có nút khai báo.
    expect(screen.queryByRole('button', { name: 'Khai báo văn bản' })).toBeNull();
  });
});

describe('AI-1b: danh sách, khai báo, chi tiết', () => {
  it('lọc hiệu lực gửi lên máy chủ; khai báo từ tài liệu kho công ty (chọn thư mục, tài liệu) rồi báo khi chưa tách được', async () => {
    const server = mockServer({
      '/api/toi': ME_EDITOR,
      '/api/van-ban-ky-thuat': (_init: RequestInit | undefined, url: string) => ({ body: url.includes('hieuLuc=HET_HIEU_LUC') ? [] : [row()] }),
      '/api/kho-ho-so/thu-muc': [{ id: 'f1', phamVi: 'CONG_TY', donViId: null, maMau: null, ten: 'Tiêu chuẩn, quy chuẩn', chaId: null, thuTu: 1, loai: 'THUONG', tuGom: null, quyenXem: null, loaiMacDinh: null, doMatMacDinh: null, vaiTroTaiLen: [], chiDoc: false }],
      '/api/kho-ho-so/thu-muc/f1': { thuMuc: { id: 'f1' }, taiLieu: [{ id: DOC, ten: 'Văn bản giả lập 01.pdf' }], tuGom: [] },
      'POST /api/van-ban-ky-thuat': { ...row({ soDoan: 0, cachTach: null }), thongBao: 'Tệp chưa trích chữ xong (hoặc là bản quét chưa nhận dạng chữ) nên chưa tách được điều khoản.' },
    });
    render(<StandardsPage id={null} />);
    expect(await screen.findByRole('link', { name: 'TCVN 0001:2000' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Hiệu lực'), { target: { value: 'HET_HIEU_LUC' } });
    expect(await screen.findByText('Chưa có văn bản kỹ thuật.')).toBeTruthy();
    expect(server.calls.some((c) => c.url === '/api/van-ban-ky-thuat?hieuLuc=HET_HIEU_LUC')).toBe(true);

    fireEvent.click(await screen.findByRole('button', { name: 'Khai báo văn bản' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(await within(dialog).findByLabelText('Thư mục kho công ty'), { target: { value: 'f1' } });
    await within(dialog).findByRole('option', { name: 'Văn bản giả lập 01.pdf' });
    fireEvent.change(within(dialog).getByLabelText('Tài liệu'), { target: { value: DOC } });
    expect((within(dialog).getByLabelText(/Tên văn bản/) as HTMLInputElement).value).toBe('Văn bản giả lập 01.pdf');
    fireEvent.change(within(dialog).getByLabelText(/Số hiệu/), { target: { value: 'TCVN 0001:2000' } });
    fireEvent.change(within(dialog).getByLabelText('Năm ban hành'), { target: { value: '2000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Khai báo và tách điều khoản' }));
    expect(await screen.findByText(/chưa tách được điều khoản/)).toBeTruthy();
    const body = JSON.parse(String(server.calls.find((c) => c.method === 'POST' && c.url === '/api/van-ban-ky-thuat')?.body));
    expect(body).toEqual({ taiLieuId: DOC, soHieu: 'TCVN 0001:2000', ten: 'Văn bản giả lập 01.pdf', nam: 2000, loai: 'TCVN', hieuLuc: 'CON_HIEU_LUC', thayBoi: null });
  });

  it('chi tiết: mục lục mở đúng trang; sửa sang Bị thay thế buộc ghi thay bởi; Tách lại khi chưa có điều khoản', async () => {
    let detail = { ...row({ soDoan: 0, cachTach: null }), mucLuc: [] as { dieu: string | null; khoan: string | null; tieuDe: string | null; trang: number; viTri: string }[] };
    const server = mockServer({
      '/api/toi': ME_EDITOR,
      '/api/van-ban-ky-thuat/s1': () => ({ body: detail }),
      'PATCH /api/van-ban-ky-thuat/s1': (init: RequestInit | undefined) => {
        const b = JSON.parse(String(init?.body));
        detail = { ...detail, hieuLuc: b.hieuLuc, hieuLucNhan: 'Bị thay thế', thayBoi: b.thayBoi };
        return { body: detail };
      },
      'POST /api/van-ban-ky-thuat/s1/tach': () => {
        detail = { ...detail, soDoan: 2, cachTach: 'DIEU_KHOAN', mucLuc: [{ dieu: '1', khoan: null, tieuDe: 'Phạm vi áp dụng', trang: 1, viTri: 'Điều 1, trang 1' }, { dieu: '6', khoan: '2', tieuDe: 'Tháo dỡ ván khuôn', trang: 12, viTri: 'Điều 6 khoản 2, trang 12' }] };
        return { body: { ...detail, thongBao: null } };
      },
    });
    render(<StandardsPage id="s1" />);
    expect(await screen.findByText(/Chưa có điều khoản: tệp chưa trích chữ xong/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Tách lại' }));
    expect(await screen.findByText('Đã tách 2 đoạn.')).toBeTruthy();
    expect((await screen.findByRole('link', { name: 'Mở trang 12' })).getAttribute('href')).toBe(`#/tim-ho-so/mo/${DOC}/trang/12`);
    expect(screen.queryByRole('button', { name: 'Tách lại' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Sửa' }));
    fireEvent.change(screen.getByLabelText('Hiệu lực'), { target: { value: 'BI_THAY_THE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    expect(await screen.findByText(/ghi số hiệu văn bản thay thế/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Thay bởi/), { target: { value: 'TCVN 0002:2020' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    expect(await screen.findByText('Bị thay thế bởi TCVN 0002:2020')).toBeTruthy();
    await waitFor(() => expect(JSON.parse(String(server.calls.find((c) => c.method === 'PATCH')?.body)).thayBoi).toBe('TCVN 0002:2020'));
  });
});
