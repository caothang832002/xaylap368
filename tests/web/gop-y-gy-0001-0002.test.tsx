// GY-0001 (phiếu góp ý): nút Trao đổi, Họp nhanh ở đầu trang công việc lệch hàng với các nút khác.
// GY-0002 (phiếu góp ý, mục 1): giao bằng lời nói mà câu không có ngày → chọn Hạn bằng tay thì ghi chú "Chưa rõ hạn." phải mất.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { WorkAssignPage } from '../../app/web/src/pages/WorkAssignPage';
import type { TaskDraft } from '../../app/web/src/work/voice-task';
import { mockServer } from './helpers';

const src = (p: string) => readFileSync(resolve(__dirname, '../../app/web/src', p), 'utf8');

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

describe('GY-0001 — hàng nút đầu trang công việc thẳng hàng', () => {
  it('hàng nút lồng trong hàng nút không có lề trên/dưới riêng', () => {
    expect(src('components/ui/ui.css')).toMatch(/\.ui-thanh > \.ui-thanh \{\s*margin: 0;/);
    // Trao đổi, Họp nhanh là một hàng nút (ui-thanh) đặt trong hàng nút của trang chi tiết công việc.
    expect(src('chat/ObjectChatActions.tsx')).toContain('<span className="ui-thanh">');
  });
});

const empty = <T,>() => ({ giaTri: null as T | null, doChac: 0, cauGoc: null });
const NAM = '22222222-2222-4222-8222-222222222222';
const DRAFT = '55555555-5555-4555-8555-555555555555';
const noDate: TaskDraft = {
  tieuDe: { giaTri: 'Lập báo cáo tuần', doChac: 60, cauGoc: 'lập báo cáo tuần' },
  nguoiThucHien: { giaTri: { id: NAM, hoTen: 'Nguyễn Văn Nam' }, doChac: 90, cauGoc: 'Nam' },
  han: empty(),
  uuTien: empty(),
  duAn: empty(),
  phoiHop: empty(),
  danhMuc: empty(),
  moHo: [{ truong: 'han', ghiChu: 'Chưa rõ hạn.' }],
};

describe('GY-0002 — chọn Hạn bằng tay sau khi điền từ câu nói', () => {
  it('câu nói không có ngày: chọn ngày ở ô Hạn thì bỏ ghi chú "Chưa rõ hạn." và giữ ngày đã chọn', async () => {
    window.location.hash = '#/cong-viec/giao';
    mockServer({
      '/api/toi': { id: '11111111-1111-4111-8111-111111111111', hoTen: 'Tôi giả lập', vaiTro: [] },
      '/api/du-an': [],
      '/api/don-vi': [],
      '/api/cong-viec/nguoi': [],
      '/api/cau-hinh/giao-viec-giong-noi': { batNutMicro: false, khaDung: true, lyDo: [], ghiChuNhanDang: '' },
      'POST /api/cong-viec/soan-tu-loi-noi': { deXuatId: DRAFT, cauNoi: 'x', banNhap: noDate, ghiChu: [], nhaCungCap: { ma: 'MAU_CAU', guiRaNgoai: false } },
      [`POST /api/cong-viec/soan-tu-loi-noi/${DRAFT}/bo-qua`]: { deXuatId: DRAFT, daBoQua: true },
    });
    setToken('t');
    render(<WorkAssignPage />);
    fireEvent.change(await screen.findByLabelText('Câu giao việc'), { target: { value: 'Giao anh Nam lập báo cáo tuần' } });
    fireEvent.click(screen.getByRole('button', { name: 'Điền sẵn từ câu nói' }));
    expect(await screen.findByText('Chưa rõ hạn.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Hạn'), { target: { value: '2026-12-20' } });
    expect(screen.getByLabelText('Hạn')).toHaveValue('2026-12-20');
    await waitFor(() => expect(screen.queryByText('Chưa rõ hạn.')).toBeNull());
  });
});
