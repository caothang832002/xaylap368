// Việc M8-1 (docs/46): form lập mới trên giao diện cho các đối tượng M1 — dự án, hợp đồng, tạm ứng, bảo lãnh, nhân sự.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { canDo } from '../../app/web/src/components/common';
import { parsePercentBp } from '../../app/web/src/format';
import { AdvanceCreateForm, ContractCreateForm, GuaranteeCreateForm, PersonnelCreateForm, ProjectCreateForm } from '../../app/web/src/pages/CreateForms';
import { mockServer } from './helpers';

beforeEach(() => setToken('tok'));
afterEach(() => vi.unstubAllGlobals());

const P1 = '11111111-1111-4111-8111-111111111111';
const partners = [
  { id: 'cdt', code: 'CDT-GL', name: 'Ban QLDA giả lập', roles: ['CHU_DAU_TU', 'BAN_QUAN_LY'] },
  { id: 'x368', code: 'XL368-GL', name: 'Xây lắp 368 (giả lập)', roles: ['THANH_VIEN_LIEN_DANH'] },
  { id: 'tp', code: 'TP-GL', name: 'Thầu phụ giả lập', roles: ['THAU_PHU'] },
  { id: 'nh', code: 'NH-GL', name: 'Ngân hàng giả lập', roles: ['NGAN_HANG'] },
];
/** Người dùng có đủ quyền lập mới ở mọi dự án. */
const admin = { vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['DU_AN_SUA', 'HOP_DONG_SUA', 'TAM_UNG_SUA', 'BAO_LANH_SUA', 'NHAN_SU_SUA'] }], quyenCapRieng: [] };

const type = (labelText: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(labelText), { target: { value } });
const sentBody = (server: ReturnType<typeof mockServer>, method: string, url: string) => {
  const call = server.calls.find((c) => c.method === method && c.url === url);
  return call ? (JSON.parse(String(call.body)) as Record<string, unknown>) : undefined;
};

describe('M8-1: tỷ lệ phần trăm và quyền hiện form', () => {
  it('M8-1: đổi phần trăm sang phần vạn bằng số nguyên, sai dạng thì báo lỗi tiếng Việt', () => {
    expect(parsePercentBp('10')).toBe(1000);
    expect(parsePercentBp('3,33')).toBe(333);
    expect(parsePercentBp('12.5')).toBe(1250);
    expect(parsePercentBp('0,07')).toBe(7);
    expect(parsePercentBp('100')).toBe(10000);
    expect(parsePercentBp('  ')).toBeNull();
    expect(() => parsePercentBp('101', 'Thuế GTGT')).toThrow('Thuế GTGT phải là số phần trăm từ 0 đến 100');
    expect(() => parsePercentBp('mười')).toThrow('Tỷ lệ phải là số phần trăm');
    expect(() => parsePercentBp('3,333')).toThrow();
  });

  it('M8-1: quyền theo dự án, toàn công ty và quyền cấp riêng', () => {
    const accountant = { vaiTro: [{ vaiTro: 'KE_TOAN', duAnId: P1, quyen: ['TAM_UNG_SUA'] }], quyenCapRieng: [{ projectId: 'p2', permission: 'BAO_LANH_SUA' }] };
    expect(canDo(accountant, 'TAM_UNG_SUA', P1)).toBe(true);
    expect(canDo(accountant, 'TAM_UNG_SUA', 'p2')).toBe(false);
    expect(canDo(accountant, 'BAO_LANH_SUA', 'p2')).toBe(true);
    expect(canDo(accountant, 'BAO_LANH_SUA', 'BAT_KY')).toBe(true);
    expect(canDo(accountant, 'TAM_UNG_SUA', null)).toBe(false);
    expect(canDo(admin, 'DU_AN_SUA', null)).toBe(true);
    expect(canDo(admin, 'HOP_DONG_SUA', P1)).toBe(true);
  });

  it('M8-1: người không có quyền lập dự án thì không thấy form', async () => {
    const server = mockServer({ '/api/toi': { vaiTro: [{ vaiTro: 'KE_TOAN', duAnId: P1, quyen: ['DU_AN_XEM'] }], quyenCapRieng: [] }, '/api/doi-tac': partners });
    render(<ProjectCreateForm />);
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/toi')).toBe(true));
    await waitFor(() => expect(screen.queryByText('Lập dự án mới')).not.toBeInTheDocument());
  });
});

describe('M8-1: lập dự án', () => {
  it('M8-1: thiếu ô bắt buộc thì báo ngay, không gọi máy chủ; đủ thì gửi đúng dữ liệu', async () => {
    const server = mockServer({ '/api/toi': admin, '/api/doi-tac': partners, 'POST /api/du-an': { id: 'p-moi' } });
    const onCreated = vi.fn();
    render(<ProjectCreateForm onCreated={onCreated} />);
    await screen.findAllByRole('option', { name: 'CDT-GL — Ban QLDA giả lập' });

    type('Mã dự án', 'DA-GL-02');
    fireEvent.click(screen.getByRole('button', { name: 'Lập dự án' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần nhập tên dự án.');
    expect(server.calls.some((c) => c.method === 'POST')).toBe(false);

    type('Tên dự án', 'Đường tỉnh giả lập');
    type('Nguồn vốn', 'DAU_TU_CONG');
    type('Cấp công trình', 'II');
    type('Chủ đầu tư', 'cdt');
    type('Ngày quyết định đầu tư', '2026-03-01');
    fireEvent.click(screen.getByRole('button', { name: 'Lập dự án' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: 'p-moi' }));
    expect(sentBody(server, 'POST', '/api/du-an')).toEqual({
      ma: 'DA-GL-02', ten: 'Đường tỉnh giả lập', diaDiem: null, loaiCongTrinh: null, capCongTrinh: 'II', nguonVon: 'DAU_TU_CONG',
      chuDauTuId: 'cdt', banQuanLyId: null, tuVanGiamSatId: null, ngayQuyetDinhDauTu: '2026-03-01',
    });
    // Lập xong thì form trở về trống.
    expect(screen.getByLabelText('Mã dự án')).toHaveValue('');
  });

  it('M8-1: máy chủ từ chối (thiếu quyền) thì hiện đúng lời máy chủ', async () => {
    mockServer({ '/api/doi-tac': partners, 'POST /api/du-an': () => ({ status: 403, body: { message: 'Bạn không có quyền thực hiện thao tác này.' } }) });
    render(<ProjectCreateForm />);
    type('Mã dự án', 'DA-GL-03');
    type('Tên dự án', 'Cầu giả lập');
    fireEvent.click(screen.getByRole('button', { name: 'Lập dự án' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Bạn không có quyền thực hiện thao tác này.');
  });
});

describe('M8-1: lập hợp đồng', () => {
  const props = {
    projectId: P1,
    bidPackages: [{ id: 'gt1', code: 'GT-01', name: 'Gói xây lắp giả lập' }],
    contracts: [
      { id: 'c0', number: 'HĐ-01', direction: 'NHAN_THAU' },
      { id: 'c9', number: 'HĐTP-09', direction: 'GIAO_THAU' },
    ],
  };

  it('M8-1: tiền gửi dạng chuỗi số nguyên đồng, thuế đổi sang phần vạn, nhiều phần mỗi phần một loại giá', async () => {
    const server = mockServer({ '/api/toi': admin, '/api/doi-tac': partners, [`POST /api/du-an/${P1}/hop-dong`]: { id: 'c-moi' } });
    const onCreated = vi.fn();
    render(<ContractCreateForm {...props} onCreated={onCreated} />);
    await screen.findAllByRole('option', { name: 'CDT-GL — Ban QLDA giả lập' });

    type('Chiều hợp đồng', 'NHAN_THAU');
    expect(screen.queryByLabelText('Hợp đồng nhận thầu (hợp đồng cha)')).not.toBeInTheDocument();
    type('Số hợp đồng', 'HĐ-02');
    type('Gói thầu', 'gt1');
    type('Bên giao', 'cdt');
    type('Bên nhận', 'x368');
    type('Ngày ký', '2026-09-01');
    // Gõ có dấu chấm phân cách vẫn chỉ giữ chữ số; số lớn không qua số thực.
    type('Giá trị hợp đồng (đồng)', '123.456.789.012.345.678');
    expect(screen.getByText('123.456.789.012.345.678 đồng')).toBeInTheDocument();
    type('Thuế GTGT (%)', '8');
    type('Thời hạn (ngày)', '540');
    type('Mã phần 1', 'P1');
    type('Tên phần 1', 'Phần cầu');
    type('Loại giá phần 1', 'DON_GIA_CO_DINH');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm phần' }));
    type('Mã phần 2', 'P2');
    type('Tên phần 2', 'Phần đường');

    fireEvent.click(screen.getByRole('button', { name: 'Lập hợp đồng' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần nhập loại giá phần 2.');
    type('Loại giá phần 2', 'TRON_GOI');
    fireEvent.click(screen.getByRole('button', { name: 'Lập hợp đồng' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: 'c-moi' }));
    expect(sentBody(server, 'POST', `/api/du-an/${P1}/hop-dong`)).toEqual({
      chieu: 'NHAN_THAU', so: 'HĐ-02', goiThauId: 'gt1', ngayKy: '2026-09-01', ngayHieuLuc: null, benGiaoId: 'cdt', benNhanId: 'x368',
      giaTri: '123456789012345678', thueGtgtPhanVan: 800, thoiHanNgay: 540, dieuKhoanThanhToan: null, hopDongChaId: null,
      lamTron: { cach: 'HALF_UP', donVi: '1' },
      phan: [
        { ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' },
        { ma: 'P2', ten: 'Phần đường', loaiGia: 'TRON_GOI' },
      ],
    });
  });

  it('M8-1: hợp đồng giao thầu phải chọn hợp đồng cha, chỉ chọn được hợp đồng nhận thầu', async () => {
    const server = mockServer({ '/api/toi': admin, '/api/doi-tac': partners, [`POST /api/du-an/${P1}/hop-dong`]: { id: 'c-tp' } });
    render(<ContractCreateForm {...props} />);
    await screen.findAllByRole('option', { name: 'TP-GL — Thầu phụ giả lập' });
    type('Chiều hợp đồng', 'GIAO_THAU');
    expect(screen.getByRole('option', { name: 'HĐ-01' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'HĐTP-09' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lập hợp đồng' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần nhập hợp đồng nhận thầu (hợp đồng cha).');

    type('Hợp đồng nhận thầu (hợp đồng cha)', 'c0');
    type('Số hợp đồng', 'HĐTP-10');
    type('Bên giao', 'x368');
    type('Bên nhận', 'tp');
    type('Ngày ký', '2026-09-10');
    type('Giá trị hợp đồng (đồng)', '1500000000');
    type('Thuế GTGT (%)', 'tám');
    type('Mã phần 1', 'P1');
    type('Tên phần 1', 'Bê tông trụ');
    type('Loại giá phần 1', 'DON_GIA_CO_DINH');
    fireEvent.click(screen.getByRole('button', { name: 'Lập hợp đồng' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Thuế GTGT phải là số phần trăm từ 0 đến 100'));
    expect(server.calls.some((c) => c.method === 'POST')).toBe(false);

    type('Thuế GTGT (%)', '');
    fireEvent.click(screen.getByRole('button', { name: 'Lập hợp đồng' }));
    await waitFor(() => expect(sentBody(server, 'POST', `/api/du-an/${P1}/hop-dong`)).toMatchObject({ chieu: 'GIAO_THAU', hopDongChaId: 'c0', thueGtgtPhanVan: null, giaTri: '1500000000' }));
  });
});

describe('M8-1: lập tạm ứng', () => {
  it('M8-1: thu hồi theo tỷ lệ cần tỷ lệ; lập xong hiện cảnh báo pháp lý máy chủ trả về (chỉ cảnh báo, không chặn)', async () => {
    const server = mockServer({
      '/api/toi': admin,
      'POST /api/hop-dong/c1/tam-ung': { id: 'a1', canhBao: [{ ruleCode: 'PL-14', outcome: 'CANH_BAO', message: 'Mức tạm ứng vượt mức tham chiếu, cần pháp chế xem xét.' }] },
    });
    const onCreated = vi.fn();
    render(<AdvanceCreateForm contractId="c1" projectId={P1} guarantees={[{ id: 'g1', letterNumber: 'BL-TU-01' }]} onCreated={onCreated} />);

    type('Giá trị tạm ứng theo hợp đồng (đồng)', '300000000');
    type('Cách thu hồi', 'THEO_TY_LE');
    fireEvent.click(screen.getByRole('button', { name: 'Lập tạm ứng' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần nhập tỷ lệ thu hồi.');

    type('Tỷ lệ thu hồi mỗi kỳ (%)', '12,5');
    type('Bắt đầu thu hồi khi thanh toán đạt (%)', '20');
    type('Thu hồi hết khi thanh toán đạt (%)', '80');
    type('Bảo lãnh tạm ứng', 'g1');
    fireEvent.click(screen.getByRole('button', { name: 'Lập tạm ứng' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(sentBody(server, 'POST', '/api/hop-dong/c1/tam-ung')).toEqual({
      giaTri: '300000000', cachThuHoi: 'THEO_TY_LE', baoLanhId: 'g1', quyetDinhVuotMuc: null, ghiChu: null,
      tyLeThuHoiPhanVan: 1250, batDauThuHoiPhanVan: 2000, ketThucThuHoiPhanVan: 8000,
    });
    expect(screen.getByText('Mức tạm ứng vượt mức tham chiếu, cần pháp chế xem xét.')).toBeInTheDocument();
    expect(screen.getByText('Cảnh báo')).toBeInTheDocument();
  });

  it('M8-1: thu hồi theo mốc và theo lịch nhập tay gửi danh sách dòng, tiền dạng chuỗi', async () => {
    const server = mockServer({ '/api/toi': admin, 'POST /api/hop-dong/c1/tam-ung': { id: 'a2', canhBao: [] } });
    render(<AdvanceCreateForm contractId="c1" projectId={P1} guarantees={[]} />);
    type('Giá trị tạm ứng theo hợp đồng (đồng)', '200000000');
    type('Cách thu hồi', 'THEO_MOC');
    type('Mã mốc 1', 'M1');
    type('Số tiền thu hồi mốc 1 (đồng)', '120000000');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm mốc' }));
    type('Mã mốc 2', 'M2');
    type('Mô tả mốc 2', 'Xong mố trụ');
    type('Số tiền thu hồi mốc 2 (đồng)', '80000000');
    fireEvent.click(screen.getByRole('button', { name: 'Lập tạm ứng' }));
    await waitFor(() =>
      expect(sentBody(server, 'POST', '/api/hop-dong/c1/tam-ung')).toMatchObject({
        cachThuHoi: 'THEO_MOC',
        cacMoc: [
          { ma: 'M1', soTien: '120000000' },
          { ma: 'M2', moTa: 'Xong mố trụ', soTien: '80000000' },
        ],
      }),
    );

    server.calls.length = 0;
    await waitFor(() => expect(screen.getByLabelText('Cách thu hồi')).toHaveValue(''));
    type('Giá trị tạm ứng theo hợp đồng (đồng)', '50000000');
    type('Cách thu hồi', 'NHAP_TAY');
    type('Kỳ thanh toán số (dòng 1)', '2');
    type('Số tiền thu hồi (dòng 1, đồng)', '50000000');
    fireEvent.click(screen.getByRole('button', { name: 'Lập tạm ứng' }));
    await waitFor(() => expect(sentBody(server, 'POST', '/api/hop-dong/c1/tam-ung')).toMatchObject({ cachThuHoi: 'NHAP_TAY', lichNhapTay: [{ ky: 2, soTien: '50000000' }] }));
  });
});

describe('M8-1: lập bảo lãnh', () => {
  it('M8-1: trong hợp đồng thì gắn sẵn dự án và hợp đồng; ngày hết hạn trước ngày phát hành thì báo lỗi', async () => {
    const server = mockServer({ '/api/toi': admin, '/api/doi-tac': partners, 'POST /api/bao-lanh': { id: 'g-moi' } });
    const onCreated = vi.fn();
    render(<GuaranteeCreateForm projectId={P1} contractId="c1" onCreated={onCreated} />);
    await screen.findAllByRole('option', { name: 'NH-GL — Ngân hàng giả lập' });
    expect(screen.queryByLabelText('Dự án')).not.toBeInTheDocument();
    // Ngân hàng phát hành chỉ liệt kê đối tác có vai trò ngân hàng.
    expect(screen.getByLabelText('Ngân hàng phát hành').querySelectorAll('option')).toHaveLength(2);

    type('Loại bảo lãnh', 'THUC_HIEN_HD');
    type('Ngân hàng phát hành', 'nh');
    type('Số thư bảo lãnh', 'BL-GL-0002');
    type('Bên nhận bảo lãnh', 'cdt');
    type('Giá trị bảo lãnh (đồng)', '450000000');
    type('Ngày phát hành', '2026-09-01');
    type('Ngày hết hạn', '2026-08-01');
    fireEvent.click(screen.getByRole('button', { name: 'Lập bảo lãnh' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ngày hết hạn phải sau ngày phát hành.');
    expect(server.calls.some((c) => c.method === 'POST')).toBe(false);

    type('Ngày hết hạn', '2027-12-31');
    fireEvent.click(screen.getByRole('button', { name: 'Lập bảo lãnh' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(sentBody(server, 'POST', '/api/bao-lanh')).toEqual({
      duAnId: P1, hopDongId: 'c1', loai: 'THUC_HIEN_HD', nganHangId: 'nh', soThu: 'BL-GL-0002', benNhanId: 'cdt', giaTri: '450000000',
      ngayPhatHanh: '2026-09-01', ngayHetHan: '2027-12-31', ghiChu: null,
    });
  });

  it('M8-1: ở sổ bảo lãnh thì chọn dự án rồi mới chọn hợp đồng của dự án đó', async () => {
    const server = mockServer({
      '/api/toi': admin,
      '/api/doi-tac': partners,
      '/api/du-an': [{ id: P1, code: 'DA-GL-01', name: 'Dự án cầu giả lập' }],
      [`/api/du-an/${P1}/hop-dong`]: [{ id: 'c1', number: 'HĐ-01' }],
      'POST /api/bao-lanh': { id: 'g-moi' },
    });
    render(<GuaranteeCreateForm />);
    await screen.findByRole('option', { name: 'DA-GL-01 — Dự án cầu giả lập' });
    fireEvent.click(screen.getByRole('button', { name: 'Lập bảo lãnh' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần nhập dự án.');

    type('Dự án', P1);
    await screen.findByRole('option', { name: 'HĐ-01' });
    type('Loại bảo lãnh', 'DU_THAU');
    type('Ngân hàng phát hành', 'nh');
    type('Số thư bảo lãnh', 'BL-GL-0003');
    type('Bên nhận bảo lãnh', 'cdt');
    type('Giá trị bảo lãnh (đồng)', '90000000');
    type('Ngày phát hành', '2026-09-01');
    type('Ngày hết hạn', '2026-12-31');
    fireEvent.click(screen.getByRole('button', { name: 'Lập bảo lãnh' }));
    await waitFor(() => expect(sentBody(server, 'POST', '/api/bao-lanh')).toMatchObject({ duAnId: P1, hopDongId: null, loai: 'DU_THAU' }));
  });
});

describe('M8-1: thêm nhân sự chủ chốt (PL-09)', () => {
  it('PL-09: gửi đúng dữ liệu và hiện cảnh báo điều kiện năng lực máy chủ trả về', async () => {
    const server = mockServer({
      '/api/toi': admin,
      [`POST /api/du-an/${P1}/nhan-su`]: { id: 'ns1', canhBao: [{ ruleCode: 'PL-09', outcome: 'CANH_BAO', message: 'Hạng chứng chỉ thấp hơn hạng yêu cầu của công trình.' }] },
    });
    const onCreated = vi.fn();
    render(<PersonnelCreateForm projectId={P1} onCreated={onCreated} />);
    type('Họ tên', 'Nguyễn Văn Giả Lập');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm nhân sự' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần nhập vai trò.');

    type('Vai trò', 'CHI_HUY_TRUONG');
    type('Trình độ', 'DAI_HOC');
    type('Số tháng kinh nghiệm', '84');
    type('Hạng chứng chỉ', 'III');
    type('Hạn chứng chỉ', '2027-06-30');
    type('Hạng yêu cầu của công trình', 'II');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm nhân sự' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(sentBody(server, 'POST', `/api/du-an/${P1}/nhan-su`)).toEqual({
      hoTen: 'Nguyễn Văn Giả Lập', vaiTro: 'CHI_HUY_TRUONG', quyetDinhGiao: null, trinhDo: 'DAI_HOC', chuyenNganh: null, soThangKinhNghiem: 84,
      linhVucChungChi: null, hangChungChi: 'III', soChungChi: null, hanChungChi: '2027-06-30', hangYeuCau: 'II', nguoiTrongHoSoDuThau: null,
    });
    expect(screen.getByText('Hạng chứng chỉ thấp hơn hạng yêu cầu của công trình.')).toBeInTheDocument();
  });
});
