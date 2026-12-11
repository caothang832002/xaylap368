// VC-7 (docs/74): màn hình kiểm xung đột hai mô hình IFC theo hộp bao cấu kiện, tạo tồn tại ghim trên mô hình.
// Giao diện không tự tính hình học; kết quả từ máy chủ luôn hiện lưu ý chỉ là gợi ý để kỹ sư xem lại. Dữ liệu đều là giả lập.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  clashElementText, toBatchClashIssuePayload, toClashIssuePayload, toRunClashPayload,
  type ClashRunDetail, type ClashRunSummary, type ModelRow,
} from '../../app/web/src/bim/model';
import { BimProjectPage } from '../../app/web/src/pages/BimPage';
import { mockServer } from './helpers';

const ENGINEER = {
  id: 'u-kt',
  hoTen: 'Kỹ thuật giả lập',
  vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'BAN_VE_SUA', 'TON_TAI_MO'] }],
  quyenCapRieng: [],
};

const MODELS: ModelRow[] = [
  { id: 'm-kc', ten: 'Kết cấu giả lập', tep: 'ket-cau.ifc', kichThuoc: 1200, soPhanTu: 10, chuoiId: 'c1', thuTu: 1, kyHieu: 'A', trangThai: 'DA_DUYET', trangThaiVongDoi: 'PHAT_HANH', nhanTrangThaiVongDoi: 'Phát hành', duocDungThiCong: true, laBanHienHanh: true },
  { id: 'm-mep', ten: 'Đường ống giả lập', tep: 'duong-ong.ifc', kichThuoc: 900, soPhanTu: 8, chuoiId: 'c2', thuTu: 1, kyHieu: 'A', trangThai: 'NHAP', trangThaiVongDoi: 'DANG_SOAN', nhanTrangThaiVongDoi: 'Đang soạn', duocDungThiCong: false, laBanHienHanh: false },
];

const RUN_SUMMARY: ClashRunSummary = {
  id: 'run-1',
  duAnId: 'p1',
  moHinhAId: 'm-kc',
  moHinhBId: 'm-mep',
  tenMoHinhA: 'Kết cấu giả lập (Bản 1 - A)',
  tenMoHinhB: 'Đường ống giả lập (Bản 1 - A)',
  dungSaiMm: 10,
  soHopBaoA: 2,
  soHopBaoB: 4,
  soXungDot: 2,
  cat: false,
  ghiChu: 'Kiểm tra giao cắt (giả lập)',
  nguoiKiem: 'Kỹ thuật giả lập',
  luc: '2026-12-11T03:00:00.000Z',
  demTrangThai: { choXem: 1, daTaoTonTai: 0, boQua: 1 },
};

const RUN_DETAIL: ClashRunDetail = {
  ...RUN_SUMMARY,
  luuY: 'Kết quả kiểm xung đột theo hộp bao cấu kiện chỉ là gợi ý để kỹ sư xem lại, không thay thế kiểm tra thiết kế chi tiết.',
  xungDot: [
    {
      id: 'cl-1',
      thuTu: 1,
      trangThai: 'CHO_XEM',
      cauKienA: { expressId: 40, globalId: '1a1b2c3d4e5f6g7h8i9j0a', loai: 'IFCBEAM', ten: 'Dầm D1' },
      cauKienB: { expressId: 50, globalId: '2a1b2c3d4e5f6g7h8i9j0a', loai: 'IFCPIPESEGMENT', ten: 'Ống thoát nước D400' },
      doXamNhapMm: 400,
      vungGiaoMm: { x: 400, y: 400, z: 600 },
      tamM: { x: 5, y: 0, z: 3.5 },
      tonTai: null,
      ghimAId: null,
      ghimBId: null,
      lyDoBoQua: null,
      nguoiBoQua: null,
      boQuaLuc: null,
    },
    {
      id: 'cl-2',
      thuTu: 2,
      trangThai: 'BO_QUA',
      cauKienA: { expressId: 41, globalId: null, loai: 'IFCCOLUMN', ten: 'Cột C1' },
      cauKienB: { expressId: 51, globalId: null, loai: 'IFCPIPESEGMENT', ten: 'Ống cấp nước D200' },
      doXamNhapMm: 120,
      vungGiaoMm: { x: 120, y: 200, z: 300 },
      tamM: { x: 0.6, y: 0, z: 1.5 },
      tonTai: null,
      ghimAId: null,
      ghimBId: null,
      lyDoBoQua: 'Hộp bao rộng hơn tiết diện thật (giả lập)',
      nguoiBoQua: 'Kỹ thuật giả lập',
      boQuaLuc: '2026-12-11T03:10:00.000Z',
    },
  ],
};

const posts = (s: ReturnType<typeof mockServer>) => s.calls.filter((c) => c.method === 'POST');

beforeEach(() => {
  setToken('gia-lap');
  window.location.hash = '';
});
afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
});

describe('VC-7: hàm thuần và quy chuẩn mã nguồn', () => {
  it('kiểm dữ liệu chạy kiểm xung đột, tạo tồn tại đơn và hàng loạt', () => {
    expect(() => toRunClashPayload({ moHinhAId: 'a', moHinhBId: 'a', dungSaiMm: '0', ghiChu: '' })).toThrow('khác nhau');
    expect(() => toRunClashPayload({ moHinhAId: 'a', moHinhBId: 'b', dungSaiMm: '-5', ghiChu: '' })).toThrow('0 đến 5000');
    expect(toRunClashPayload({ moHinhAId: 'a', moHinhBId: 'b', dungSaiMm: '15', ghiChu: '  Ghi chú  ' })).toEqual({
      moHinhAId: 'a',
      moHinhBId: 'b',
      dungSaiMm: 15,
      ghiChu: 'Ghi chú',
    });
    expect(() => toClashIssuePayload({ loai: 'CHAT_LUONG', mucDo: 'NHE', tieuDe: '', viTri: '', moTa: '', nguoiChiuTrachNhiem: '', hanSua: '2026-12-20' })).toThrow('chịu trách nhiệm');
    expect(toBatchClashIssuePayload(['cl-1'], { loai: 'CHAT_LUONG', mucDo: 'TRUNG_BINH', nguoiChiuTrachNhiem: 'Tổ MEP', hanSua: '2026-12-25' })).toEqual({
      xungDotIds: ['cl-1'],
      loai: 'CHAT_LUONG',
      mucDo: 'TRUNG_BINH',
      nguoiChiuTrachNhiem: 'Tổ MEP',
      hanSua: '2026-12-25',
    });
    expect(clashElementText({ expressId: 40, globalId: null, loai: 'IFCBEAM', ten: 'Dầm D1' })).toBe('Dầm D1 (#40, IFCBEAM)');
  });

  it('BimClashSection chỉ dùng bộ thành phần ui, không kéo web-ifc hay three', () => {
    const src = readFileSync(join(process.cwd(), 'app/web/src/bim/BimClashSection.tsx'), 'utf8');
    expect(src).not.toMatch(/<table[\s>]|<button[\s>]/);
    expect(src).not.toMatch(/web-ifc|from 'three'/);
  });
});

describe('VC-7: màn hình kiểm xung đột trên trang Mô hình BIM', () => {
  it('chạy kiểm xung đột giữa hai mô hình, hiện cảnh báo chỉ là gợi ý và danh sách cặp cấu kiện', async () => {
    let runs: ClashRunSummary[] = [];
    const s = mockServer({
      '/api/toi': ENGINEER,
      '/api/du-an/p1/mo-hinh': MODELS,
      '/api/du-an/p1/mo-hinh/xung-dot': () => ({ body: runs }),
      'POST /api/du-an/p1/mo-hinh/kiem-xung-dot': () => {
        runs = [RUN_SUMMARY];
        return { status: 201, body: RUN_DETAIL };
      },
      '/api/luot-xung-dot-bim/run-1': RUN_DETAIL,
    });
    render(<BimProjectPage projectId="p1" />);
    await screen.findByRole('heading', { name: 'Kiểm xung đột giữa hai mô hình IFC (hộp bao cấu kiện)' });
    expect(screen.getAllByText(/chỉ là gợi ý để kỹ sư xem lại/).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Mô hình A'), { target: { value: 'm-kc' } });
    fireEvent.change(screen.getByLabelText('Mô hình B'), { target: { value: 'm-mep' } });
    fireEvent.change(screen.getByLabelText('Dung sai (mm)'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Chạy kiểm xung đột' }));

    await waitFor(() => expect(posts(s)).toHaveLength(1));
    expect(posts(s)[0]!.url).toBe('/api/du-an/p1/mo-hinh/kiem-xung-dot');
    expect(JSON.parse(String(posts(s)[0]!.body))).toEqual({ moHinhAId: 'm-kc', moHinhBId: 'm-mep', dungSaiMm: 10 });

    const table = await screen.findByRole('table', { name: 'Danh sách cặp cấu kiện xung đột' });
    expect(within(table).getByText('Dầm D1 (#40, IFCBEAM)')).toBeInTheDocument();
    expect(within(table).getByText('Ống thoát nước D400 (#50, IFCPIPESEGMENT)')).toBeInTheDocument();
    expect(within(table).getByText('400')).toBeInTheDocument();
  });

  it('tạo tồn tại từ một xung đột, bỏ qua xung đột và tạo tồn tại hàng loạt gửi đúng API', async () => {
    const s = mockServer({
      '/api/toi': ENGINEER,
      '/api/du-an/p1/mo-hinh': MODELS,
      '/api/du-an/p1/mo-hinh/xung-dot': [RUN_SUMMARY],
      '/api/luot-xung-dot-bim/run-1': RUN_DETAIL,
      'POST /api/xung-dot-bim/cl-1/tao-ton-tai': () => ({ status: 201, body: { xungDotId: 'cl-1', trangThai: 'DA_TAO_TON_TAI', tonTai: { id: 'tt-1', so: 'TT-0001' } } }),
      'POST /api/xung-dot-bim/cl-1/bo-qua': () => ({ status: 201, body: { id: 'cl-1', trangThai: 'BO_QUA' } }),
      'POST /api/xung-dot-bim/cl-2/mo-lai': () => ({ status: 201, body: { id: 'cl-2', trangThai: 'CHO_XEM' } }),
      'POST /api/luot-xung-dot-bim/run-1/tao-ton-tai-hang-loat': () => ({ status: 201, body: { daTao: 1, boQua: 0, danhSach: [] } }),
    });

    render(<BimProjectPage projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Danh sách cặp cấu kiện xung đột' });

    // Tạo tồn tại đơn từ xung đột #1
    fireEvent.click(within(table).getByRole('button', { name: 'Tạo tồn tại' }));
    const dialog = await screen.findByRole('dialog', { name: 'Tạo tồn tại từ xung đột #1' });
    fireEvent.change(within(dialog).getByLabelText('Người / đơn vị chịu trách nhiệm'), { target: { value: 'Tổ MEP giả lập' } });
    fireEvent.change(within(dialog).getByLabelText('Hạn sửa'), { target: { value: '2026-12-25' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo tồn tại và ghim trên mô hình' }));
    await waitFor(() => expect(posts(s).some((c) => c.url === '/api/xung-dot-bim/cl-1/tao-ton-tai')).toBe(true));
    const singleBody = JSON.parse(String(posts(s).find((c) => c.url === '/api/xung-dot-bim/cl-1/tao-ton-tai')!.body));
    expect(singleBody).toMatchObject({ loai: 'CHAT_LUONG', mucDo: 'TRUNG_BINH', nguoiChiuTrachNhiem: 'Tổ MEP giả lập', hanSua: '2026-12-25' });

    // Bỏ qua xung đột #1
    fireEvent.click(within(table).getByRole('button', { name: 'Bỏ qua' }));
    const ignoreDialog = await screen.findByRole('dialog', { name: 'Bỏ qua xung đột #1' });
    fireEvent.change(within(ignoreDialog).getByLabelText('Lý do bỏ qua'), { target: { value: 'Không chạm thật (giả lập)' } });
    fireEvent.click(within(ignoreDialog).getByRole('button', { name: 'Xác nhận bỏ qua' }));
    await waitFor(() => expect(posts(s).some((c) => c.url === '/api/xung-dot-bim/cl-1/bo-qua')).toBe(true));

    // Mở lại xung đột #2 đang bị bỏ qua
    fireEvent.click(within(table).getByRole('button', { name: 'Mở lại' }));
    await waitFor(() => expect(posts(s).some((c) => c.url === '/api/xung-dot-bim/cl-2/mo-lai')).toBe(true));

    // Tạo tồn tại hàng loạt cho xung đột đã chọn
    fireEvent.click(within(table).getByLabelText('Chọn xung đột #1'));
    fireEvent.click(screen.getByRole('button', { name: 'Tạo tồn tại cho 1 xung đột đã chọn' }));
    const batchDialog = await screen.findByRole('dialog', { name: 'Tạo tồn tại cho 1 xung đột đã chọn' });
    fireEvent.change(within(batchDialog).getByLabelText('Người / đơn vị chịu trách nhiệm chung'), { target: { value: 'Ban chỉ huy giả lập' } });
    fireEvent.change(within(batchDialog).getByLabelText('Hạn sửa chung'), { target: { value: '2026-12-30' } });
    fireEvent.click(within(batchDialog).getByRole('button', { name: 'Xác nhận tạo hàng loạt' }));
    await waitFor(() => expect(posts(s).some((c) => c.url === '/api/luot-xung-dot-bim/run-1/tao-ton-tai-hang-loat')).toBe(true));
    const batchBody = JSON.parse(String(posts(s).find((c) => c.url === '/api/luot-xung-dot-bim/run-1/tao-ton-tai-hang-loat')!.body));
    expect(batchBody).toEqual({
      xungDotIds: ['cl-1'],
      loai: 'CHAT_LUONG',
      mucDo: 'TRUNG_BINH',
      nguoiChiuTrachNhiem: 'Ban chỉ huy giả lập',
      hanSua: '2026-12-30',
    });
  });
});
