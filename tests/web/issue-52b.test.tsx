// Issue #52, xác minh bằng tài khoản thử ba mức quyền (13/12/2026): ba chỗ còn thiếu tìm thấy khi đăng nhập thật.
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ExecutiveSummary, progressCell } from '../../app/web/src/command/ExecutiveSummary';
import { errorText, NETWORK_ERROR_TEXT } from '../../app/web/src/components/common';
import type { OverviewProject } from '../../app/web/src/overview/model';
import { mockServer } from './helpers';

afterEach(() => { vi.unstubAllGlobals(); setToken(null); });

describe('Issue #52 — xác minh với tài khoản thử', () => {
  it('dự án đỏ vì mốc hợp đồng quá hạn mà chưa có bản tiến độ: hiện lý do, không hiện "— / — · lệch —"', () => {
    const p = { tienDoThucTePhanVan: null, tienDoKeHoachPhanVan: null, tienDoChenhLechPhanVan: null, den: { tienDo: { mau: 'DO', lyDo: ['1 mốc hợp đồng đã quá hạn mà chưa đạt.'] } } } as unknown as OverviewProject;
    render(<>{progressCell(p)}</>);
    expect(screen.getByText('1 mốc hợp đồng đã quá hạn mà chưa đạt.')).toBeTruthy();
    expect(document.body.textContent).not.toContain('lệch');
  });

  it('dự án có bản tiến độ vẫn hiện thực tế / kế hoạch · lệch', () => {
    const p = { tienDoThucTePhanVan: 4299, tienDoKeHoachPhanVan: 6078, tienDoChenhLechPhanVan: -1779, den: { tienDo: { mau: 'DO', lyDo: ['Chậm'] } } } as unknown as OverviewProject;
    render(<>{progressCell(p)}</>);
    expect(document.body.textContent).toContain('42,99% / 60,78% · lệch');
  });

  it('lỗi mạng hiện câu tiếng Việt thay cho "Failed to fetch"', () => {
    expect(errorText(new TypeError('Failed to fetch'))).toBe(NETWORK_ERROR_TEXT);
    expect(errorText(new TypeError('NetworkError when attempting to fetch resource.'))).toBe(NETWORK_ERROR_TEXT);
    expect(errorText(new Error('Lỗi khác'))).toBe('Lỗi khác');
  });

  it('Điều hành: không tải được số tổng quan thì báo lỗi kèm nút Thử lại, không im lặng ẩn khối', async () => {
    setToken('t');
    mockServer({ '/api/tong-quan': () => ({ status: 500, body: { message: 'Máy chủ lỗi thử.' } }), '/api/cho-toi-duyet': { tong: 0 } });
    render(<ExecutiveSummary />);
    expect(await screen.findByText('Chưa tải được số liệu tổng quan')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeTruthy();
  });

  it('Điều hành: không có quyền xem tổng quan (403) thì không hiện khối, không báo lỗi', async () => {
    setToken('t');
    const s = mockServer({ '/api/tong-quan': () => ({ status: 403, body: { message: 'Không có quyền.' } }), '/api/cho-toi-duyet': { tong: 0 } });
    const { container } = render(<ExecutiveSummary />);
    await vi.waitFor(() => expect(s.calls.some((c) => c.url === '/api/tong-quan')).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(container.textContent).toBe('');
  });
});
