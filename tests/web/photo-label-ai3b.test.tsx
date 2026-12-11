// AI-3b (docs/75 mục AI-3): nút "Gợi ý loại lỗi" trên form mở tồn tại (chọn ảnh, nguồn TAI_LEN, không lưu ảnh) và thẻ quản trị
// (thống kê tỷ lệ chọn, sửa danh mục nhãn, địa chỉ bộ tại chỗ). Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { checkLabels, PhotoLabelAdmin } from '../../app/web/src/ai/PhotoLabelAdmin';
import { fileToPhotoSource, PhotoLabelSuggest } from '../../app/web/src/ai/PhotoLabelSuggest';
import { ISSUE_KIND_OF_LABEL_GROUP } from '../../app/web/src/fieldwork/model';
import { mockServer } from './helpers';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const pngFile = () => new File([PNG], 'ton-tai.png', { type: 'image/png' });

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('AI-3b: gợi ý từ ảnh chọn trên form', () => {
  it('đọc ảnh thành base64; ảnh không phải JPEG/PNG thì không gửi', async () => {
    const src = await fileToPhotoSource(pngFile(), 'AN_TOAN');
    expect(src).toEqual({ nguon: 'TAI_LEN', anh: btoa(String.fromCharCode(...PNG)), nhom: 'AN_TOAN' });
    expect(await fileToPhotoSource(new File(['x'], 'a.gif', { type: 'image/gif' }))).toBeNull();
  });

  it('nhóm vệ sinh điền loại tồn tại Môi trường', () => {
    expect(ISSUE_KIND_OF_LABEL_GROUP).toEqual({ AN_TOAN: 'AN_TOAN', CHAT_LUONG: 'CHAT_LUONG', VE_SINH: 'MOI_TRUONG' });
  });

  it('form mở tồn tại: chưa chọn ảnh thì nút khóa; chọn ảnh rồi bấm gửi TAI_LEN, chọn nhãn thì báo về', async () => {
    const onPick = vi.fn();
    const { calls } = mockServer({
      '/api/du-an/p1/ai/goi-y-loai-loi': { coSan: true },
      'POST /api/du-an/p1/ai/goi-y-loai-loi': () => ({ status: 201, body: { goiYId: 'g2', nhan: [{ ma: 'VS_RAC_THAI', ten: 'Rác thải chưa thu gom', nhom: 'VE_SINH', doTinCayBp: 7700 }], ghiChu: 'Gợi ý của máy.' } }),
      'POST /api/ai/goi-y-loai-loi/g2/chon': () => ({ status: 201, body: { goiYId: 'g2', daChon: 'VS_RAC_THAI' } }),
    });
    render(<PhotoLabelSuggest projectId="p1" onPick={onPick} />);
    const button = await screen.findByRole('button', { name: 'Gợi ý loại lỗi' });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Ảnh để máy gợi ý loại lỗi/), { target: { files: [pngFile()] } });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('button', { name: 'Rác thải chưa thu gom · Vệ sinh · 77%' }));
    await waitFor(() => expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ ma: 'VS_RAC_THAI', nhom: 'VE_SINH' })));
    const sent = JSON.parse(String(calls.find((c) => c.method === 'POST' && c.url === '/api/du-an/p1/ai/goi-y-loai-loi')!.body));
    expect(sent).toEqual({ nguon: 'TAI_LEN', anh: btoa(String.fromCharCode(...PNG)) });
  });

  it('không có bộ phân loại: không hiện ô chọn ảnh lẫn nút', async () => {
    const { calls } = mockServer({ '/api/du-an/p1/ai/goi-y-loai-loi': { coSan: false } });
    render(<PhotoLabelSuggest projectId="p1" onPick={() => undefined} />);
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(screen.queryByLabelText(/Ảnh để máy gợi ý/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Gợi ý loại lỗi' })).toBeNull();
  });
});

const CONFIG = {
  soNhanToiDa: 3,
  doTinCayToiThieuBp: 3000,
  taiCho: { diaChi: '', moHinh: '' },
  nhan: [{ ma: 'AT_KHONG_MU', ten: 'Không đội mũ bảo hộ', nhom: 'AN_TOAN', moTa: 'Không đội mũ bảo hộ.' }],
  macDinh: {},
};
const STATS = { tongLanGoiY: 5, boQua: 2, chuaQuyet: 1, nhan: [{ ma: 'AT_KHONG_MU', ten: 'Không đội mũ bảo hộ', nhom: 'AN_TOAN', soLanGoiY: 4, soLanDuocChon: 1, tyLeChonBp: 2500 }] };

describe('AI-3b: thẻ quản trị gợi ý loại lỗi', () => {
  it('kiểm danh mục: mã sai dạng, trùng, thiếu mô tả', () => {
    expect(checkLabels([{ ma: 'ab', ten: 'x', nhom: 'AN_TOAN', moTa: 'y' }])).toMatch(/Dòng 1: mã nhãn/);
    expect(checkLabels([{ ma: 'AB', ten: 'x', nhom: 'AN_TOAN', moTa: 'y' }, { ma: 'AB', ten: 'z', nhom: 'VE_SINH', moTa: 'y' }])).toMatch(/Dòng 2: mã AB bị trùng/);
    expect(checkLabels([{ ma: 'AB', ten: 'x', nhom: 'AN_TOAN', moTa: ' ' }])).toMatch(/chưa có mô tả/);
    expect(checkLabels(CONFIG.nhan as never)).toBeNull();
  });

  it('hiện thống kê tỷ lệ chọn; thêm nhãn, đặt địa chỉ tại chỗ rồi lưu đúng dữ liệu', async () => {
    const { calls } = mockServer({
      '/api/ai/goi-y-loai-loi/cau-hinh': CONFIG,
      '/api/ai/goi-y-loai-loi/thong-ke': STATS,
      'PUT /api/ai/goi-y-loai-loi/cau-hinh': () => ({ status: 200, body: {} }),
    });
    render(<PhotoLabelAdmin canEdit />);
    expect(await screen.findByText('Không đội mũ bảo hộ (AT_KHONG_MU)')).toBeInTheDocument();
    expect(screen.getByText('25%')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm nhãn' }));
    fireEvent.change(screen.getByLabelText('Mã nhãn 2'), { target: { value: 'cl_tham' } });
    fireEvent.change(screen.getByLabelText('Tên nhãn 2'), { target: { value: 'Thấm nước' } });
    fireEvent.change(screen.getByLabelText('Nhóm nhãn 2'), { target: { value: 'CHAT_LUONG' } });
    fireEvent.change(screen.getByLabelText('Mô tả nhãn 2'), { target: { value: 'Tường, sàn bị thấm nước.' } });
    fireEvent.change(screen.getByLabelText('Ngưỡng tin cậy tối thiểu (%)'), { target: { value: '45' } });
    fireEvent.change(screen.getByLabelText(/Địa chỉ bộ phân loại tại chỗ/), { target: { value: 'http://127.0.0.1:7801' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục' }));
    await screen.findByText(/Đã lưu/);
    const put = JSON.parse(String(calls.find((c) => c.method === 'PUT')!.body));
    expect(put).toEqual({
      soNhanToiDa: 3,
      doTinCayToiThieuBp: 4500,
      nhan: [CONFIG.nhan[0], { ma: 'CL_THAM', ten: 'Thấm nước', nhom: 'CHAT_LUONG', moTa: 'Tường, sàn bị thấm nước.' }],
      taiCho: { diaChi: 'http://127.0.0.1:7801', moHinh: '' },
    });
  });

  it('không có quyền sửa toàn công ty: chỉ xem, không có nút lưu', async () => {
    mockServer({ '/api/ai/goi-y-loai-loi/cau-hinh': CONFIG, '/api/ai/goi-y-loai-loi/thong-ke': STATS });
    render(<PhotoLabelAdmin canEdit={false} />);
    expect(await screen.findByText(/Chỉ người có quyền cấu hình AI toàn công ty/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lưu danh mục' })).toBeNull();
    expect(screen.getByLabelText('Mã nhãn 1')).toBeDisabled();
  });
});
