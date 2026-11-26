// Việc 9: các màn hình M1 — định dạng tiền, nhập BOQ từ Excel, che đơn giá, sổ bảo lãnh.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { formatDate, formatMoney, formatQuantity, formatRateBp } from '../../app/web/src/format';
import { BoqImport, type Preview } from '../../app/web/src/pages/BoqImportPage';
import { ContractPage } from '../../app/web/src/pages/ContractPage';
import { guaranteeQuery } from '../../app/web/src/pages/GuaranteeBookPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

beforeEach(() => setToken('tok'));
afterEach(() => vi.unstubAllGlobals());

describe('Định dạng hiển thị (tiền không qua số thực)', () => {
  it('tiền lớn giữ đủ chữ số, khối lượng và tỷ lệ kiểu Việt Nam', () => {
    expect(formatMoney('999999999999999999')).toBe('999.999.999.999.999.999');
    expect(formatMoney('-1234567')).toBe('-1.234.567');
    expect(formatMoney(null)).toBe('—');
    expect(formatQuantity('1250.5000')).toBe('1.250,5');
    expect(formatQuantity('8.0000')).toBe('8');
    expect(formatRateBp(1000)).toBe('10%');
    expect(formatRateBp(333)).toBe('3,33%');
    expect(formatDate('2026-11-26T00:00:00.000Z')).toBe('26/11/2026');
  });

  it('đường dẫn màn hình', () => {
    expect(parseRoute('#/hop-dong/abc/boq')).toEqual({ page: 'hop-dong', id: 'abc', tab: 'boq' });
    expect(parseRoute('#/hop-dong/abc/nhap-boq')).toEqual({ page: 'nhap-boq', id: 'abc' });
    expect(parseRoute('')).toEqual({ page: 'du-an' });
    expect(guaranteeQuery({ hetHanTruoc: '2026-12-31', nganHangId: '', loai: 'TAM_UNG' })).toBe('?hetHanTruoc=2026-12-31&loai=TAM_UNG');
  });
});

const contract = {
  id: 'c1',
  number: 'HĐTP-01',
  parts: [{ id: 'part1', code: 'P1', name: 'Phần cầu' }],
  versions: [{ id: 'v0', seq: 0, kind: 'GOC', number: 'HĐTP-01', status: 'NHAP' }],
};

const preview: Preview = {
  tep: 'boq.xlsx',
  phanMem: { ma: 'chung', ten: 'Bảng khối lượng chung (không rõ phần mềm)', trangThaiMau: 'DA_DOI_CHIEU_TEP_MAU' },
  trangTinh: 'BOQ',
  cacTrangTinh: ['Thong tin', 'BOQ'],
  dongTieuDe: 1,
  banGhep: { code: 0, description: 1, unit: 2, quantity: 3, unitPrice: 4, amount: 5 },
  tieuDeCot: ['Mã CV', 'Danh mục công việc', 'ĐVT', 'KL', 'Đ.Giá', 'T.Tiền'],
  dong: [
    { sourceRow: 2, section: null, code: 'DD.001', description: 'Đắp nền đường K95', unit: 'm3', quantity: '1250.5000', unitPrice: '85000', amount: '106292500', fileAmount: '106292500', mismatch: false },
    { sourceRow: 3, section: null, code: 'DD.002', description: 'Rải thảm bê tông nhựa', unit: 'm2', quantity: '3400.0000', unitPrice: '210000', amount: '714000000', fileAmount: '700000000', mismatch: true },
  ],
  loi: [],
  dongLech: [3],
  tongTinhLai: '820292500',
  tongDongTep: '806292500',
  tongCongTep: null,
  tongLech: true,
};

describe('Màn hình nhập BOQ từ Excel (6.3)', () => {
  it('đọc thử hiện phần mềm, cách ghép cột, dòng lệch; phải xác nhận dòng lệch mới nhận được', async () => {
    const server = mockServer({
      'POST /api/hop-dong/c1/boq/doc-thu': preview,
      'POST /api/hop-dong/c1/boq/nhap': { daNhan: 2, tong: '820292500' },
    });
    render(<BoqImport contract={contract} />);
    const file = new File(['x'], 'boq.xlsx');
    fireEvent.change(screen.getByLabelText('Tệp Excel (.xlsx)'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Đọc thử' }));

    expect(await screen.findByText('Bảng khối lượng chung (không rõ phần mềm)')).toBeInTheDocument();
    expect(screen.getByText('Dòng lệch thành tiền (số dòng Excel): 3')).toBeInTheDocument();
    expect(screen.getByText('Tổng lệch so với tệp gốc.')).toBeInTheDocument();
    expect(screen.getByLabelText('Cột Khối lượng')).toHaveValue('3');
    const row = screen.getByText('Rải thảm bê tông nhựa').closest('tr')!;
    expect(row).toHaveClass('ui-dong-loi');
    expect(within(row).getByText('714.000.000')).toBeInTheDocument();

    const importButton = screen.getByRole('button', { name: /Nhận 2 dòng/ });
    expect(importButton).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Tôi đã kiểm tra các dòng lệch/));
    expect(importButton).toBeEnabled();

    // Sửa cách ghép cột rồi đọc thử lại: gửi kèm banGhep.
    fireEvent.change(screen.getByLabelText('Cột Thành tiền (để đối chiếu)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đọc thử lại với cách ghép mới' }));
    await waitFor(() => expect(server.calls.filter((c) => c.url.endsWith('/doc-thu'))).toHaveLength(2));
    const sent = server.calls.filter((c) => c.url.endsWith('/doc-thu'))[1].body as FormData;
    expect(JSON.parse(String(sent.get('banGhep')))).toEqual({ code: 0, description: 1, unit: 2, quantity: 3, unitPrice: 4 });

    fireEvent.click(await screen.findByLabelText(/Tôi đã kiểm tra các dòng lệch/));
    fireEvent.click(screen.getByRole('button', { name: /Nhận 2 dòng/ }));
    expect(await screen.findByText('Đã nhận 2 dòng, tổng 820.292.500 đồng.')).toBeInTheDocument();
    const imported = server.calls.find((c) => c.url.endsWith('/boq/nhap'))!.body as FormData;
    expect(imported.get('phienBanId')).toBe('v0');
    expect(imported.get('chapNhanLech')).toBe('true');
  });

  it('tệp có dòng lỗi thì liệt kê lỗi theo số dòng và không cho nhận', async () => {
    mockServer({
      'POST /api/hop-dong/c1/boq/doc-thu': { ...preview, dongLech: [], tongLech: false, loi: [{ sourceRow: 4, message: 'Dòng 4: khối lượng "abc" không phải số.' }] },
    });
    render(<BoqImport contract={contract} />);
    fireEvent.change(screen.getByLabelText('Tệp Excel (.xlsx)'), { target: { files: [new File(['x'], 'loi.xlsx')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Đọc thử' }));
    const errors = await screen.findByRole('list', { name: 'Dòng lỗi' });
    expect(errors).toHaveTextContent('Dòng 4: khối lượng "abc" không phải số.');
    expect(screen.getByRole('button', { name: /Nhận 2 dòng/ })).toBeDisabled();
  });

  it('hợp đồng không có phiên bản nháp thì nhắc lập phụ lục, không sửa đè phiên bản hiệu lực', () => {
    mockServer({});
    render(<BoqImport contract={{ ...contract, versions: [{ ...contract.versions[0], status: 'HIEU_LUC' }] }} />);
    expect(screen.getByText(/Hãy lập phụ lục để nhập BOQ mới/)).toBeInTheDocument();
  });
});

describe('Chi tiết hợp đồng (6.2)', () => {
  it('BOQ giao thầu bị máy chủ che đơn giá thì hiện "không có quyền xem"', async () => {
    mockServer({
      '/api/hop-dong/c1': {
        id: 'c1', projectId: 'p1', number: 'HĐTP-01', title: null, direction: 'GIAO_THAU', signedDate: '2026-08-15', effectiveDate: null, value: '1500000000',
        vatRateBp: null, durationDays: null, paymentTerms: null, roundingMode: 'HALF_UP', roundingUnit: '1', regimeStatus: 'CHUA_XAC_DINH',
        partyA: { name: 'Xây lắp 368 (giả lập)' }, partyB: { name: 'Thầu phụ giả lập' }, parentContract: { id: 'c0', number: 'HĐ-01' }, subcontracts: [],
        parts: [{ id: 'part1', code: 'P1', name: 'Bê tông trụ', priceType: 'DON_GIA_CO_DINH' }],
        versions: [{ id: 'v0', seq: 0, kind: 'GOC', number: 'HĐTP-01', status: 'HIEU_LUC', signedDate: '2026-08-15', effectiveDate: '2026-08-15', value: '1500000000', cancelledReason: null }],
      },
      '/api/hop-dong/c1/boq': {
        phienBan: { id: 'v0', seq: 0, kind: 'GOC', number: 'HĐTP-01', status: 'HIEU_LUC' },
        dong: [{ id: 'l1', lineKey: 'k1', code: 'AF.11213', description: 'Bê tông trụ cầu', unit: 'm3', quantity: '800.0000', unitPrice: null, amount: null, daCheDonGia: true, section: null, part: { code: 'P1', name: 'Bê tông trụ', priceType: 'DON_GIA_CO_DINH' } }],
        tong: '0',
      },
    });
    render(<ContractPage id="c1" tab="boq" />);
    const row = (await screen.findByText('Bê tông trụ cầu')).closest('tr')!;
    expect(within(row).getAllByText('không có quyền xem')).toHaveLength(2);
    expect(within(row).getByText('800')).toBeInTheDocument();
  });
});
