// KT-VT-5 (issue #53, mục cuối danh sách GPT): nút "Yêu cầu nghiệm thu", nhập/xuất kho, thu chi và ngày thử việc.
// 1) Việc làm nhanh và lệnh tìm "Yêu cầu nghiệm thu" mở thẻ Yêu cầu nghiệm thu, không mở thẳng lập biên bản. Lập biên bản có lệnh riêng.
// 2) Nhập/xuất kho là MỘT thẻ "Nhập, xuất" theo một quyền KHO_NHAP_XUAT; thu chi là MỘT thẻ "Thu chi". Không có hai nút khác tên
//    dùng chung đường dẫn; khóa lại để lần sau ai tách nút thì phải tách đích theo.
// 3) Ngày kết thúc thử việc trước ngày bắt đầu: báo ngay trên giao diện, cùng câu báo với máy chủ (labor-contracts.controller.ts).
// Dữ liệu giả lập. Không đổi chính sách quyền.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { CASHFLOW_TABS } from '../../app/web/src/cashflow/model';
import { contractDraftProblems, emptyContractDraft, probationDateProblem } from '../../app/web/src/hr/model';
import { AppShell } from '../../app/web/src/layout/AppShell';
import { LaborContractEditPage } from '../../app/web/src/pages/EmployeeForms';
import { STOCK_TABS } from '../../app/web/src/stock/model';
import { parseRoute } from '../../app/web/src/router';
import { CashflowProjectPage, cashDirectionOf } from '../../app/web/src/pages/CashflowPage';
import { voucherFormOf } from '../../app/web/src/pages/StockPage';
import { commandHit } from '../../app/web/src/ux/search';
import { mockServer } from './helpers';

const projects = [
  { id: 'p1', code: 'GL-01', name: 'Dự án cầu giả lập', status: 'DANG_THI_CONG' },
  { id: 'p2', code: 'GL-02', name: 'Dự án đường giả lập', status: 'DANG_THI_CONG' },
];
// Kiêm nhiệm: kỹ thuật lập nghiệm thu ở p1, kế toán ở p2 (không có NGHIEM_THU_LAP).
const kiemNhiem = {
  hoTen: 'Người kiêm nhiệm giả lập',
  vaiTro: [
    { vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP', 'NGHIEM_THU_LAP'] },
    { vaiTro: 'KE_TOAN', duAnId: 'p2', quyen: ['DU_AN_XEM', 'DONG_TIEN_XEM'] },
  ],
};

beforeEach(() => {
  localStorage.clear();
  setToken('token-gia-lap-kt-vt-4');
});
afterEach(() => {
  localStorage.clear();
  setToken(null);
});

describe('KT-VT-5: nút Yêu cầu nghiệm thu', () => {
  it('KT-VT-5: việc làm nhanh mở thẻ Yêu cầu nghiệm thu của dự án đang chọn, chỉ hiện ở dự án có quyền lập', () => {
    mockServer({ '/api/du-an': projects, '/api/nhac-han': { muc: [] } });
    const { unmount } = render(
      <AppShell me={kiemNhiem} route={{ page: 'nhat-ky-du-an', id: 'p1', tab: 'cua-toi' }} onLogout={() => undefined}>
        <p>x</p>
      </AppShell>,
    );
    const links = screen.getAllByRole('link', { name: 'Yêu cầu nghiệm thu' });
    expect(links.length).toBeGreaterThan(0);
    for (const a of links) expect(a).toHaveAttribute('href', '#/du-an/p1/nghiem-thu/yeu-cau');
    unmount();
    // Ở p2 người này là kế toán, không có NGHIEM_THU_LAP: không có nút.
    render(
      <AppShell me={kiemNhiem} route={{ page: 'nhat-ky-du-an', id: 'p2', tab: 'cua-toi' }} onLogout={() => undefined}>
        <p>x</p>
      </AppShell>,
    );
    expect(screen.queryByRole('link', { name: 'Yêu cầu nghiệm thu' })).toBeNull();
  });

  it('KT-VT-5: lệnh tìm "yêu cầu nghiệm thu" và "lập biên bản nghiệm thu" mở hai đích khác nhau', () => {
    expect(commandHit('yêu cầu nghiệm thu', 'p1')).toEqual({ kind: 'viec', label: 'Yêu cầu nghiệm thu', path: 'du-an/p1/nghiem-thu/yeu-cau' });
    expect(commandHit('lập biên bản nghiệm thu', 'p1')).toEqual({ kind: 'viec', label: 'Lập biên bản nghiệm thu', path: 'du-an/p1/nghiem-thu/lap' });
    expect(commandHit('lap nghiem thu', 'p1')?.path).toBe('du-an/p1/nghiem-thu/lap');
    expect(commandHit('yeu cau nghiem thu', null)?.path).toBe('du-an');
  });
});

describe('KT-VT-5: nhập/xuất kho và thu chi', () => {
  it('KT-VT-5: kho có đúng một thẻ "Nhập, xuất", dòng tiền có đúng một thẻ "Thu chi"; không có thẻ trùng mã', () => {
    const stockCodes = STOCK_TABS.map(([code]) => code);
    expect(new Set(stockCodes).size).toBe(stockCodes.length);
    expect(STOCK_TABS.filter(([, text]) => /^(nhập|xuất)|, xuất$/i.test(text)).map(([code, text]) => [code, text])).toEqual([['phieu', 'Nhập, xuất']]);
    const cashCodes = CASHFLOW_TABS.map(([code]) => code);
    expect(new Set(cashCodes).size).toBe(cashCodes.length);
    expect(CASHFLOW_TABS.filter(([, text]) => /thu|chi/i.test(text))).toEqual([['thu-chi', 'Thu chi']]);
  });
});

describe('KT-VT-5: nút làm nhanh Phiếu nhập / Phiếu xuất, Ghi thu / Ghi chi mở đúng chỗ', () => {
  it('KT-VT-5: địa chỉ kho/phieu/nhap|xuat và thu-chi/thu|chi được bộ định tuyến giữ lại, trang hiểu đúng', () => {
    expect(parseRoute('#/du-an/p1/kho/phieu/nhap')).toMatchObject({ page: 'kho-du-an', id: 'p1', tab: 'phieu', itemId: 'nhap' });
    expect(voucherFormOf('nhap')).toBe('nhap');
    expect(voucherFormOf('xuat')).toBe('xuat');
    expect(voucherFormOf('c1a2-ma-kho')).toBeNull();
    expect(parseRoute('#/du-an/p1/dong-tien/thu-chi/chi')).toMatchObject({ page: 'dong-tien-du-an', id: 'p1', tab: 'thu-chi', contractId: 'chi' });
    expect(cashDirectionOf('thu')).toBe('NHAN_THAU');
    expect(cashDirectionOf('chi')).toBe('GIAO_THAU');
    expect(cashDirectionOf('hd1')).toBeNull();
  });

  it('KT-VT-5: "Ghi chi" mở sổ thu chi của hợp đồng giao thầu, "Ghi thu" của hợp đồng nhận thầu', async () => {
    const routes = {
      '/api/du-an/p1': { code: 'GL-01', name: 'Dự án cầu giả lập' },
      '/api/du-an/p1/hop-dong': [
        { id: 'hd-nhan', number: 'HĐ-NT-GL', direction: 'NHAN_THAU' },
        { id: 'hd-giao', number: 'HĐ-GT-GL', direction: 'GIAO_THAU' },
      ],
      '/api/hop-dong/hd-nhan/thu-chi': [],
      '/api/hop-dong/hd-giao/thu-chi': [],
      '/api/hop-dong/hd-nhan/hoa-don': [],
      '/api/hop-dong/hd-giao/hoa-don': [],
      '/api/hop-dong/hd-nhan/dong-tien/tong-hop': null,
      '/api/hop-dong/hd-giao/dong-tien/tong-hop': null,
      '/api/toi': kiemNhiem,
    };
    mockServer(routes);
    const { unmount } = render(<CashflowProjectPage projectId="p1" tab="thu-chi" contractId="chi" />);
    expect(await screen.findByDisplayValue(/HĐ-GT-GL/)).toBeInTheDocument();
    unmount();
    render(<CashflowProjectPage projectId="p1" tab="thu-chi" contractId="thu" />);
    expect(await screen.findByDisplayValue(/HĐ-NT-GL/)).toBeInTheDocument();
  });
});

describe('KT-VT-5: ngày thử việc', () => {
  const draft = { ...emptyContractDraft(), so: 'HD-GL-01', loai: 'XAC_DINH', hieuLucTu: '2026-12-01', luong: '9000000', thuViec: true };

  it('KT-VT-5: kết thúc thử việc trước ngày bắt đầu bị chặn, cùng câu báo với máy chủ; cùng ngày hoặc sau thì không', () => {
    expect(probationDateProblem({ ...draft, thuViecTu: '2026-12-10', thuViecDen: '2026-12-05' })).toBe('Ngày kết thúc thử việc phải sau ngày bắt đầu.');
    expect(probationDateProblem({ ...draft, thuViecTu: '2026-12-10', thuViecDen: '2026-12-10' })).toBeNull();
    expect(probationDateProblem({ ...draft, thuViecTu: '2026-12-10', thuViecDen: '2027-02-10' })).toBeNull();
    // Không có thử việc thì không xét ngày.
    expect(probationDateProblem({ ...draft, thuViec: false, thuViecTu: '2026-12-10', thuViecDen: '2026-12-05' })).toBeNull();
    expect(contractDraftProblems({ ...draft, thuViecTu: '2026-12-10', thuViecDen: '2026-12-05' }, [])).toContain('Ngày kết thúc thử việc phải sau ngày bắt đầu.');
  });

  it('KT-VT-5: biểu mẫu hợp đồng báo lỗi ngay ở ô "Thử việc đến" và không gửi máy chủ', async () => {
    let posted = 0;
    mockServer({
      '/api/nhan-vien/e1': { id: 'e1', ma: 'NV-GL-01', hoTen: 'Nhân viên giả lập', chucDanh: null, donVi: { id: 'u1', name: 'Đội giả lập' } },
      '/api/hop-dong-lao-dong/loai': { doiChieu: 'CHUA-DOI-CHIEU', loai: [{ ma: 'XAC_DINH', ten: 'Xác định thời hạn', coThoiHan: true }] },
      '/api/chuc-danh': [],
      '/api/don-vi': [{ id: 'u1', name: 'Đội giả lập' }],
      '/api/nhan-vien/e1/hop-dong-lao-dong': () => {
        posted += 1;
        return { id: 'c1' };
      },
    });
    render(<LaborContractEditPage employeeId="e1" fromId={null} editId={null} />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Có thử việc' }));
    fireEvent.change(screen.getByLabelText('Thử việc từ'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('Thử việc đến'), { target: { value: '2026-12-05' } });
    // Báo ngay ở ô, trước khi bấm lưu.
    expect(screen.getByLabelText('Thử việc đến')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByText('Ngày kết thúc thử việc phải sau ngày bắt đầu.').length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Thử việc đến'), { target: { value: '2027-02-10' } });
    expect(screen.getByLabelText('Thử việc đến')).not.toHaveAttribute('aria-invalid');
    expect(posted).toBe(0);
  });
});
