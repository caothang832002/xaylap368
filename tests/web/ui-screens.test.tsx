// GD-2 (docs/60 mục 3), phần 1: các màn hình dùng chung và M1 đầu tiên chuyển sang bộ thành phần — nhãn trạng thái, khung tải,
// thông báo lỗi, danh sách và chi tiết dự án, nhắc hạn, sổ bảo lãnh. Chi tiết hợp đồng, nhật ký, nghiệm thu: việc GD-3.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { Badge, Status, type Loaded } from '../../app/web/src/components/common';
import { GuaranteeBookPage } from '../../app/web/src/pages/GuaranteeBookPage';
import { ProjectDetailPage, ProjectsPage } from '../../app/web/src/pages/ProjectsPage';
import { RemindersPage } from '../../app/web/src/pages/RemindersPage';
import { mockServer } from './helpers';

beforeEach(() => setToken('tok'));
afterEach(() => vi.unstubAllGlobals());

const loaded = <T,>(patch: Partial<Loaded<T>>): Loaded<T> => ({ data: null, error: null, loading: false, reload: () => undefined, ...patch });

describe('GD-2: thành phần dùng chung của các màn hình cũ', () => {
  it('nhãn trạng thái theo màu chuẩn: xanh lá (đạt, hiệu lực), vàng (chờ), đỏ (lỗi, hết hạn), xám (nháp)', () => {
    render(
      <>
        <Badge code="HIEU_LUC" />
        <Badge code="CHO_KY" />
        <Badge code="HET_HAN" />
        <Badge code="NHAP" />
        <Badge code="NHAP" tone="ok" />
      </>,
    );
    expect(screen.getByText('Hiệu lực')).toHaveClass('ui-nhan', 'ui-nhan-dat');
    expect(screen.getByText('Chờ ký')).toHaveClass('ui-nhan-cho');
    expect(screen.getByText('Hết hạn')).toHaveClass('ui-nhan-loi');
    const drafts = screen.getAllByText('Nháp');
    expect(drafts[0]).toHaveClass('ui-nhan-nhap');
    expect(drafts[1]).toHaveClass('ui-nhan-dat');
  });

  it('đang tải thì hiện khung tải (không chồng vùng trạng thái của trang); lỗi hiện trong thông báo đỏ', () => {
    const { container, unmount } = render(<Status state={loaded<string>({ loading: true })}>{(d) => <p>{d}</p>}</Status>);
    expect(container.querySelector('.ui-khung-tai')).not.toBeNull();
    expect(screen.getByText('Đang tải…')).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
    unmount();
    render(<Status state={loaded<string>({ error: 'Bạn không có quyền với dữ liệu của dự án này.' })}>{(d) => <p>{d}</p>}</Status>);
    expect(screen.getByRole('alert')).toHaveClass('ui-thong-bao', 'ui-thong-bao-loi');
    expect(screen.getByRole('alert')).toHaveTextContent('Bạn không có quyền với dữ liệu của dự án này.');
  });
});

describe('GD-2: dự án', () => {
  it('danh sách dự án: bảng chuẩn; chưa có dự án thì hiện ô trống có hướng dẫn', async () => {
    mockServer({ '/api/toi': { vaiTro: [] }, '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập', location: null, fundingSource: 'DAU_TU_CONG', workGrade: 'II', investor: { name: 'Ban QLDA giả lập' } }] });
    const { unmount } = render(<ProjectsPage />);
    const table = await screen.findByRole('table', { name: 'Danh sách dự án' });
    expect(table).toHaveClass('ui-bang');
    expect(within(table).getByRole('link', { name: 'DA-GL-01' })).toHaveAttribute('href', '#/du-an/p1');
    expect(within(table).getByText('Dự án cầu giả lập')).toHaveClass('ui-cot-rong');
    expect(screen.getByRole('heading', { level: 1, name: 'Dự án' })).toBeInTheDocument();
    unmount();
    mockServer({ '/api/toi': { vaiTro: [] }, '/api/du-an': [] });
    render(<ProjectsPage />);
    expect(await screen.findByText('Bạn chưa được giao dự án nào.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('chi tiết dự án: đường dẫn vị trí, tên, ô số liệu chính, bảng hợp đồng có cột tiền căn phải dạng 1.234.567.890', async () => {
    mockServer({
      '/api/toi': { vaiTro: [] },
      '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập', location: 'Tỉnh giả lập', fundingSource: 'DAU_TU_CONG', workGrade: 'II', investor: { name: 'Ban QLDA giả lập' }, pmu: null, supervisor: null, investmentDecisionDate: '2026-03-01T00:00:00.000Z', bidPackages: [{ id: 'g1', code: 'XL-02', name: 'Gói xây lắp giả lập', hsmtIssuedDate: null, bidClosingDate: null }] },
      '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU', signedDate: '2026-08-01T00:00:00.000Z', value: '100000000000', regimeStatus: 'DA_XAC_NHAN', partyA: { name: 'Ban QLDA giả lập' }, partyB: { name: 'Xây lắp 368 (giả lập)' } }],
      '/api/du-an/p1/nhan-su': [{ id: 'n1', personName: 'Chỉ huy trưởng giả lập', role: 'CHI_HUY_TRUONG', certGrade: 'II', certExpiry: null, requiredGrade: 'I', assessment: 'CHUA_DANH_GIA', canhBao: [{ ruleCode: 'PL-09', outcome: 'CANH_BAO', message: 'Hạng chứng chỉ thấp hơn yêu cầu.' }] }],
      '/api/du-an/p1/bao-cao/gia-tri': { tongGiaTri368: '40000000000' },
    });
    render(<ProjectDetailPage id="p1" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Dự án cầu giả lập' })).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Vị trí' })).getByRole('link', { name: 'Dự án' })).toHaveAttribute('href', '#/du-an');
    expect(screen.getByRole('link', { name: 'Nhật ký thi công' })).toHaveAttribute('href', '#/du-an/p1/nhat-ky');
    expect(screen.getByRole('link', { name: 'Nghiệm thu' })).toHaveClass('ui-nut', 'ui-nut-phu');
    // Ô số liệu: giá trị của 368 (không phải cả gói), số hợp đồng, gói thầu, nhân sự (có cảnh báo).
    expect(await screen.findByText('40.000.000.000 đ')).toHaveClass('ui-so-lieu-gia-tri');
    const kpi = (name: string) => screen.getByText(name, { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu') as HTMLElement;
    await waitFor(() => expect(kpi('Hợp đồng')).toHaveTextContent('Hợp đồng1'));
    expect(kpi('Gói thầu')).toHaveTextContent('Gói thầu1');
    await waitFor(() => expect(kpi('Nhân sự chủ chốt')).toHaveClass('ui-so-lieu-cho'));
    expect(kpi('Nhân sự chủ chốt')).toHaveTextContent('có cảnh báo cần xem');
    // GD-13: bảng hợp đồng nằm ở thẻ "Hợp đồng và gói thầu", thông tin đầy đủ ở thẻ "Thông tin dự án".
    fireEvent.click(screen.getByRole('tab', { name: 'Hợp đồng và gói thầu' }));
    const table = await screen.findByRole('table', { name: 'Hợp đồng của dự án' });
    expect(within(table).getByRole('columnheader', { name: 'Giá trị (đồng)' })).toHaveClass('num');
    expect(within(table).getByText('100.000.000.000')).toHaveClass('num');
    expect(within(table).getByText('Đã xác nhận')).toHaveClass('ui-nhan-dat');
    fireEvent.click(screen.getByRole('tab', { name: 'Thông tin dự án' }));
    expect(screen.getByRole('heading', { name: 'Thông tin dự án' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Nhân sự chủ chốt' }));
    expect(screen.getByText('Hạng chứng chỉ thấp hơn yêu cầu.')).toBeInTheDocument();
  });

  it('dự án chưa có hợp đồng, chưa có nhân sự: ô trống nói việc cần làm tiếp', async () => {
    mockServer({ '/api/toi': { vaiTro: [] }, '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập', bidPackages: [] }, '/api/du-an/p1/hop-dong': [], '/api/du-an/p1/nhan-su': [], '/api/du-an/p1/bao-cao/gia-tri': { tongGiaTri368: '0' } });
    render(<ProjectDetailPage id="p1" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Hợp đồng và gói thầu' }));
    expect(await screen.findByText('Dự án chưa có hợp đồng.')).toBeInTheDocument();
    expect(screen.getByText('Chưa có gói thầu.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Nhân sự chủ chốt' }));
    expect(await screen.findByText('Chưa có nhân sự chủ chốt.')).toBeInTheDocument();
  });
});

describe('GD-2: nhắc hạn và sổ bảo lãnh', () => {
  it('nhắc hạn: ô số liệu quá hạn và sắp đến hạn, bảng tô đỏ dòng quá hạn; không có gì thì hiện ô trống', async () => {
    mockServer({
      '/api/nhac-han': { mocNgay: [30, 15, 7], muc: [
        { loai: 'BAO_LANH', id: 'b1', moTa: 'Bảo lãnh thực hiện hợp đồng giả lập', hetHan: '2026-12-06T00:00:00.000Z', muc: { kind: 'MOC', moc: 15, daysLeft: 9 } },
        { loai: 'CHUNG_CHI', id: 'c1', moTa: 'Chứng chỉ chỉ huy trưởng giả lập', hetHan: '2026-11-20T00:00:00.000Z', muc: { kind: 'QUA_HAN', daysLeft: -7 } },
      ] },
    });
    const { unmount } = render(<RemindersPage />);
    const table = await screen.findByRole('table', { name: 'Các hạn cần nhắc' });
    const overdue = within(table).getByText('Chứng chỉ chỉ huy trưởng giả lập').closest('tr')!;
    expect(overdue).toHaveClass('ui-dong-loi');
    expect(overdue).toHaveTextContent('Hết hạn');
    expect(overdue).toHaveTextContent('hết hạn 20/11/2026');
    expect(overdue).toHaveTextContent('quá hạn 7 ngày');
    const soon = within(table).getByText('Bảo lãnh thực hiện hợp đồng giả lập').closest('tr')!;
    expect(soon).not.toHaveClass('ui-dong-loi');
    expect(soon).toHaveTextContent('còn 9 ngày, mốc 15 ngày');
    const kpi = (name: string) => screen.getByText(name, { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu') as HTMLElement;
    expect(kpi('Đã quá hạn')).toHaveClass('ui-so-lieu-loi');
    expect(kpi('Đã quá hạn')).toHaveTextContent('Đã quá hạn1');
    expect(kpi('Sắp đến hạn')).toHaveClass('ui-so-lieu-cho');
    expect(screen.getByText('Mốc nhắc: 30, 15, 7 ngày trước hạn.')).toBeInTheDocument();
    unmount();
    mockServer({ '/api/nhac-han': { mocNgay: [30], muc: [] } });
    render(<RemindersPage />);
    expect(await screen.findByText('Không có hạn nào cần nhắc.')).toBeInTheDocument();
    expect(screen.getByText('Đã quá hạn', { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu')).toHaveClass('ui-so-lieu-dat');
  });

  it('sổ bảo lãnh: hàng lọc có nhãn trên ô; đổi bộ lọc thì gọi lại máy chủ với tham số lọc', async () => {
    const { calls } = mockServer({ '/api/toi': { vaiTro: [] }, '/api/bao-lanh': [], '/api/doi-tac': [{ id: 'nh1', name: 'Ngân hàng giả lập' }], '/api/du-an': [] });
    render(<GuaranteeBookPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Sổ bảo lãnh' })).toBeInTheDocument();
    expect(screen.getByLabelText('Hết hạn trước ngày')).toHaveAttribute('type', 'date');
    await waitFor(() => expect(within(screen.getByLabelText('Ngân hàng')).getByRole('option', { name: 'Ngân hàng giả lập' })).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Loại'), { target: { value: 'TAM_UNG' } });
    fireEvent.change(screen.getByLabelText('Ngân hàng'), { target: { value: 'nh1' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/bao-lanh?nganHangId=nh1&loai=TAM_UNG')).toBe(true));
  });
});
