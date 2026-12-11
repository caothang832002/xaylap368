// VC-8 (docs/74): khung "So sánh phiên bản" của mô hình BIM. Số liệu giả lập; mọi kết quả do máy chủ trả.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { BimDiffSection, changeText, type ModelDiff } from '../../app/web/src/bim/BimDiffSection';
import type { ModelVersionBrief } from '../../app/web/src/bim/model';
import { mockServer } from './helpers';

const v = (id: string, thuTu: number): ModelVersionBrief => ({ id, thuTu, kyHieu: null, ten: 'Kết cấu giả lập', trangThai: 'NHAP', luc: '2026-12-10T02:00:00.000Z', ngayDuyet: null }) as ModelVersionBrief;
const DIFF: ModelDiff = {
  banTruoc: { id: 'm1', ten: 'Kết cấu giả lập', thuTu: 1, nhan: null },
  banSau: { id: 'm2', ten: 'Kết cấu giả lập', thuTu: 2, nhan: null },
  dungSaiMm: 5,
  ghiChu: 'So sánh theo mã cấu kiện (GlobalId) và hộp bao — để biết bản mới đổi gì; vẫn phải đọc thuyết minh thay đổi của thiết kế.',
  them: [{ globalId: '1a1b2c3d4e5f6g7h8i9j0d', expressIdTruoc: null, expressIdSau: 87, loaiIfc: 'IFCSLAB', ten: 'Sàn S1' }],
  bot: [{ globalId: '1a1b2c3d4e5f6g7h8i9j0c', expressIdTruoc: 77, expressIdSau: null, loaiIfc: 'IFCWALL', ten: 'Tường W1' }],
  doi: [
    {
      globalId: '1a1b2c3d4e5f6g7h8i9j0a', expressIdTruoc: 40, expressIdSau: 40, loaiIfc: 'IFCBEAM', ten: 'Dầm D1',
      thayDoi: [
        { loai: 'KICH_THUOC', muc: 'Hộp bao', truoc: '10000 × 1000 × 1000 mm', sau: '12000 × 1000 × 1000 mm' },
        { loai: 'VI_TRI', muc: 'Tâm hộp bao', truoc: null, sau: 'dời 1.000 mm' },
        { loai: 'KHOI_LUONG', muc: 'NetVolume', truoc: '10 m³', sau: '12 m³' },
        { loai: 'THUOC_TINH', muc: 'Pset_BeamCommon.Mác bê tông', truoc: 'B25', sau: 'B30' },
      ],
    },
  ],
  tong: { them: 1, bot: 1, doi: 1, khongDoi: 7, truoc: 9, sau: 9 },
  cat: false,
};

beforeEach(() => setToken('tok'));
afterEach(() => setToken(null));

describe('VC-8: so sánh phiên bản mô hình', () => {
  it('chữ một thay đổi dễ đọc', () => {
    expect(changeText({ loai: 'KHOI_LUONG', muc: 'NetVolume', truoc: '10 m³', sau: '12 m³' })).toBe('Khối lượng NetVolume: 10 m³ → 12 m³');
    expect(changeText({ loai: 'VI_TRI', muc: 'Tâm hộp bao', truoc: null, sau: 'dời 500 mm' })).toBe('Vị trí: dời 500 mm');
    expect(changeText({ loai: 'THUOC_TINH', muc: 'Pset.X', truoc: null, sau: 'Có' })).toBe('Thuộc tính Pset.X: (không có) → Có');
  });

  it('chỉ một phiên bản: không hiện khung so sánh', () => {
    mockServer({});
    const { container } = render(<BimDiffSection model={{ id: 'm1', thuTu: 1, cacPhienBan: [v('m1', 1)] }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('mặc định so với bản liền trước; hiện tổng, bảng Đổi, chuyển sang Thêm, Bớt', async () => {
    const { calls } = mockServer({ '/api/mo-hinh/m3/so-sanh': DIFF });
    render(<BimDiffSection model={{ id: 'm3', thuTu: 3, cacPhienBan: [v('m1', 1), v('m2', 2), v('m3', 3)] }} />);
    expect((screen.getByLabelText('So với') as HTMLSelectElement).value).toBe('m2');
    fireEvent.click(screen.getByRole('button', { name: 'So sánh' }));
    const table = await screen.findByRole('table', { name: 'Cấu kiện đổi' });
    expect(calls.some((c) => c.url === '/api/mo-hinh/m3/so-sanh?voi=m2')).toBe(true);
    expect(screen.getByText(/giữ nguyên 7 cấu kiện/)).toBeInTheDocument();
    expect(within(table).getByText('Dầm D1').closest('tr')).toHaveTextContent('Thuộc tính Pset_BeamCommon.Mác bê tông: B25 → B30');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm (1)' }));
    expect(within(screen.getByRole('table', { name: 'Cấu kiện thêm' })).getByText('Sàn S1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Bớt (1)' }));
    expect(within(screen.getByRole('table', { name: 'Cấu kiện bớt' })).getByText('Tường W1')).toBeInTheDocument();
  });

  it('máy chủ báo lỗi (tệp quá lớn): hiện lời báo', async () => {
    mockServer({ '/api/mo-hinh/m2/so-sanh': () => ({ status: 413, body: { message: 'Tệp mô hình lớn quá (trên 80 MB) để so sánh trên máy chủ.' } }) });
    render(<BimDiffSection model={{ id: 'm2', thuTu: 2, cacPhienBan: [v('m1', 1), v('m2', 2)] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'So sánh' }));
    expect(await screen.findByText(/lớn quá/)).toBeInTheDocument();
  });
});
