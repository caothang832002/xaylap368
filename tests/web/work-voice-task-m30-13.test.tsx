// M30-13 (docs/63 mục 4.9, 6.8; kiểm thử số 14 phần giao diện): giao việc bằng giọng nói — hộp thoại Giao việc điền sẵn từ câu nói,
// ô "AI điền", chỗ mơ hồ có danh sách chọn, "Giao việc" gửi kèm aiDeXuatId, rời trang không giao → bỏ qua; trợ lý mở hộp thoại.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { AssistantPanel } from '../../app/web/src/assistant/AssistantPanel';
import { WorkAssignPage } from '../../app/web/src/pages/WorkAssignPage';
import { AI_FILLED_LABEL, applyDraft, draftIdFromHash, isAssignIntentTurn, type TaskDraft } from '../../app/web/src/work/voice-task';
import { mockServer } from './helpers';

const ME = '11111111-1111-4111-8111-111111111111';
const NAM = '22222222-2222-4222-8222-222222222222';
const HUNG1 = '33333333-3333-4333-8333-333333333333';
const HUNG2 = '44444444-4444-4444-8444-444444444444';
const DRAFT = '55555555-5555-4555-8555-555555555555';
const TASK = '66666666-6666-4666-8666-666666666666';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

const empty = <T,>() => ({ giaTri: null as T | null, doChac: 0, cauGoc: null });
const draft: TaskDraft = {
  tieuDe: { giaTri: 'Lập báo cáo tuần', doChac: 60, cauGoc: 'lập báo cáo tuần' },
  nguoiThucHien: { giaTri: { id: NAM, hoTen: 'Nguyễn Văn Nam' }, doChac: 90, cauGoc: 'Nam' },
  han: { giaTri: '2026-12-11', doChac: 85, cauGoc: 'trước thứ sáu' },
  uuTien: { giaTri: 'KHAN', doChac: 85, cauGoc: 'gấp' },
  duAn: empty(),
  phoiHop: empty(),
  danhMuc: { giaTri: ['Số liệu', 'Ảnh'], doChac: 75, cauGoc: 'gồm số liệu, ảnh' },
  moHo: [{ truong: 'phoiHop', ghiChu: 'Có 2 người tên "Hùng" — chọn người phối hợp.', luaChon: [{ id: HUNG1, hoTen: 'Lê Văn Hùng' }, { id: HUNG2, hoTen: 'Phạm Quốc Hùng' }] }],
};
const viewer = () => ({ id: ME, hoTen: 'Tôi giả lập', vaiTro: [{ vaiTro: 'BAN_GIAM_DOC', duAnId: null, quyen: ['GIAO_VIEC'] }] });
const voiceOn = { batNutMicro: true, khaDung: true, lyDo: [], ghiChuNhanDang: 'Nhận dạng giọng nói do trình duyệt làm; phần mềm không lưu âm thanh.' };

describe('M30-13 — mô hình giao việc bằng giọng nói', () => {
  it('áp bản nháp: ô AI điền được đánh dấu, ô AI để trống giữ nguyên; mã bản nháp trên đường dẫn', () => {
    const applied = applyDraft(draft);
    expect(applied.aiFields).toEqual(['tieuDe', 'nguoiThucHien', 'han', 'uuTien', 'danhMuc']);
    expect(applied.projectId).toBeNull();
    expect(applied.helpers).toBeNull();
    expect(applied.assignee).toMatchObject({ id: NAM, hoTen: 'Nguyễn Văn Nam' });
    expect(draftIdFromHash(`#/cong-viec/giao?deXuat=${DRAFT}`)).toBe(DRAFT);
    expect(draftIdFromHash('#/cong-viec/giao?deXuat=abc')).toBeNull();
    expect(isAssignIntentTurn({ yDinh: 'SOAN_GIAO_VIEC' })).toBe(true);
    expect(isAssignIntentTurn({ luotId: 'x' })).toBe(false);
  });

  it('CSS ô AI điền: viền nét đứt, chỉ dùng biến màu', () => {
    const css = readFileSync(join(__dirname, '../../app/web/src/work/voice-task.css'), 'utf8');
    expect(css).toMatch(/\.gv-ai-dien\s*\{[^}]*dashed/);
    expect(css).not.toMatch(/#[0-9a-f]{3,6}\b|rgb\(/i);
  });
});

describe('M30-13 — hộp thoại Giao việc điền sẵn từ câu nói', () => {
  it('gõ câu → điền sẵn có nhãn "AI điền"; mơ hồ có danh sách chọn; "Giao việc" gửi kèm aiDeXuatId và giá trị người đã sửa', async () => {
    window.location.hash = '#/cong-viec/giao';
    const server = mockServer({
      '/api/toi': viewer(),
      '/api/du-an': [],
      '/api/cong-viec/nguoi': [],
      '/api/cau-hinh/giao-viec-giong-noi': voiceOn,
      'POST /api/cong-viec/soan-tu-loi-noi': { deXuatId: DRAFT, cauNoi: 'x', banNhap: draft, ghiChu: [], nhaCungCap: { ma: 'MAU_CAU', guiRaNgoai: false } },
      'POST /api/cong-viec': { id: TASK, suKien: [] },
    });
    setToken('t');
    render(<WorkAssignPage />);
    expect(await screen.findByText(voiceOn.ghiChuNhanDang)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Câu giao việc'), { target: { value: 'Giao anh Nam lập báo cáo tuần trước thứ sáu, phối hợp với Hùng, gấp' } });
    fireEvent.click(screen.getByRole('button', { name: 'Điền sẵn từ câu nói' }));
    await waitFor(() => expect(screen.getByLabelText('Tiêu đề')).toHaveValue('Lập báo cáo tuần'));
    expect(screen.getByLabelText('Hạn')).toHaveValue('2026-12-11');
    expect(screen.getByLabelText('Mức ưu tiên')).toHaveValue('KHAN');
    expect(screen.getByText('Nguyễn Văn Nam')).toBeInTheDocument();
    expect(screen.getByLabelText('Mục kiểm 2')).toHaveValue('Ảnh');
    expect(screen.getAllByText(AI_FILLED_LABEL).length).toBe(5);
    expect(screen.getByText('Có 2 người tên "Hùng" — chọn người phối hợp.')).toBeInTheDocument();
    const sent = JSON.parse(String(server.calls.find((c) => c.url === '/api/cong-viec/soan-tu-loi-noi')?.body)) as { cauNoi: string };
    expect(sent.cauNoi).toContain('Giao anh Nam');

    fireEvent.click(screen.getByRole('button', { name: 'Chọn Phạm Quốc Hùng' }));
    fireEvent.change(screen.getByLabelText('Tiêu đề'), { target: { value: 'Lập báo cáo tuần 49' } });
    expect(screen.getAllByText(AI_FILLED_LABEL).length).toBe(4);
    fireEvent.click(screen.getByRole('button', { name: 'Giao việc' }));
    await waitFor(() => expect(window.location.hash).toBe(`#/cong-viec/${TASK}`));
    const body = JSON.parse(String(server.calls.find((c) => c.method === 'POST' && c.url === '/api/cong-viec')?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ aiDeXuatId: DRAFT, tieuDe: 'Lập báo cáo tuần 49', nguoiThucHienId: NAM, han: '2026-12-11', uuTien: 'KHAN', phoiHop: [HUNG2] });
    cleanup();
    // Đã giao: rời trang không ghi "bỏ qua".
    expect(server.calls.some((c) => c.url.endsWith('/bo-qua'))).toBe(false);
  });

  it('mở từ trợ lý (?deXuat=…) → điền sẵn; rời trang mà không giao → bản nháp ghi "bỏ qua"; tắt micro thì ẩn dòng nhận dạng', async () => {
    window.location.hash = `#/cong-viec/giao?deXuat=${DRAFT}`;
    const server = mockServer({
      '/api/toi': viewer(),
      '/api/du-an': [],
      '/api/cong-viec/nguoi': [],
      '/api/cau-hinh/giao-viec-giong-noi': { ...voiceOn, batNutMicro: false },
      [`/api/cong-viec/soan-tu-loi-noi/${DRAFT}`]: { deXuatId: DRAFT, cauNoi: 'Giao anh Nam lập báo cáo tuần', banNhap: draft, ghiChu: [], nhaCungCap: { ma: 'MAU_CAU', guiRaNgoai: false }, daXemLai: false },
      [`POST /api/cong-viec/soan-tu-loi-noi/${DRAFT}/bo-qua`]: { deXuatId: DRAFT, daBoQua: true },
    });
    setToken('t');
    render(<WorkAssignPage />);
    await waitFor(() => expect(screen.getByLabelText('Tiêu đề')).toHaveValue('Lập báo cáo tuần'));
    expect(screen.getByLabelText('Câu giao việc')).toHaveValue('Giao anh Nam lập báo cáo tuần');
    expect(screen.queryByText(voiceOn.ghiChuNhanDang)).toBeNull();
    expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/cong-viec')).toBe(false);
    cleanup();
    expect(server.calls.some((c) => c.method === 'POST' && c.url === `/api/cong-viec/soan-tu-loi-noi/${DRAFT}/bo-qua`)).toBe(true);
  });
});

describe('M30-13 — trợ lý nhận ý định giao việc', () => {
  it('câu "giao …" → thẻ có nút mở hộp thoại Giao việc điền sẵn; không gọi API tạo việc', async () => {
    const server = mockServer({
      '/api/tro-ly/cau-hoi-mau': { cauHoi: [] },
      'POST /api/tro-ly/hoi': { yDinh: 'SOAN_GIAO_VIEC', cauHoi: 'Giao anh Nam lập báo cáo', traLoi: 'Đã soạn sẵn hộp thoại Giao việc từ câu của bạn.', deXuatId: DRAFT, banNhap: draft, duongDan: `cong-viec/giao?deXuat=${DRAFT}` },
    });
    setToken('t');
    render(<AssistantPanel />);
    fireEvent.change(await screen.findByLabelText('Câu hỏi'), { target: { value: 'Giao anh Nam lập báo cáo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hỏi' }));
    const link = await screen.findByRole('link', { name: 'Mở hộp thoại Giao việc' });
    expect(link.getAttribute('href')).toBe(`#/cong-viec/giao?deXuat=${DRAFT}`);
    expect(screen.getByText('Người thực hiện: Nguyễn Văn Nam')).toBeInTheDocument();
    expect(screen.getByText('Hạn: 11/12/2026')).toBeInTheDocument();
    expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/cong-viec')).toBe(false);
  });
});
