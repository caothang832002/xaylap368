// docs/71: hàng đợi chấm vào/ra, nghiệm thu, đề xuất vật tư — mất mạng, tự gửi, xung đột.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../../app/web/src/api';
import { FieldQueue, newSyncKey, type FieldItem } from '../../app/web/src/offline/field-queue';
import { SyncStatus } from '../../app/web/src/offline/SyncStatus';
import type { KeyValueStore } from '../../app/web/src/offline/store';

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => void map.set(key, value), removeItem: (key) => void map.delete(key) };
}

function item(over: Partial<FieldItem> = {}): Omit<FieldItem, 'trangThai' | 'banTrungId' | 'loi' | 'capNhatLuc' | 'chapNhanTrung' | 'ghiDeNhap'> {
  return {
    khoaDongBo: 'nt-abcdef0123456789',
    loai: 'CHAM_CONG',
    nguoiLapId: 'u1',
    duAnId: 'p1',
    duongDan: '/du-an/p1/cham-cong-vi-tri',
    tieuDe: 'Chấm vào 07:00',
    noiDung: { loai: 'VAO', viDo: 21, kinhDo: 105 },
    ...over,
  };
}

describe('hàng đợi hiện trường (docs/71)', () => {
  it('mất mạng thì giữ, trùng thì xung đột, giữ cả hai thì gửi lại', async () => {
    const bodies: unknown[] = [];
    let mode: 'mang' | 'trung' | 'xong' = 'mang';
    const queue = new FieldQueue(memoryStore(), async (_path, body) => {
      bodies.push(body);
      if (mode === 'mang') throw new TypeError('Failed to fetch');
      if (mode === 'trung') throw new ApiError(409, 'Đã có lượt chấm cùng loại trong cùng phút.', { ma: 'XUNG_DOT', banTrungId: 'ban-1' });
      return { id: 'moi' };
    });
    queue.enqueue(item());
    expect((await queue.sync('u1'))[0]).toMatchObject({ ketQua: 'CHO_MANG' });
    expect(queue.get('nt-abcdef0123456789')?.trangThai).toBe('CHO_GUI');

    mode = 'trung';
    expect((await queue.sync('u1'))[0]).toMatchObject({ ketQua: 'XUNG_DOT', banTrungId: 'ban-1' });
    expect(queue.counts('u1')).toEqual({ choGui: 0, xungDot: 1, loi: 0 });

    queue.keepLocal('nt-abcdef0123456789');
    mode = 'xong';
    expect((await queue.sync('u1'))[0]).toMatchObject({ ketQua: 'DA_GUI', id: 'moi' });
    expect(queue.list('u1')).toEqual([]);
    expect(bodies.at(-1)).toMatchObject({ khoaDongBo: 'nt-abcdef0123456789', chapNhanTrung: true });
  });

  it('nghiệm thu trùng số: đổi số rồi gửi, hoặc bỏ bản trong máy', async () => {
    const sent: { so?: string; ghiDeNhap?: boolean }[] = [];
    const queue = new FieldQueue(memoryStore(), async (_path, body) => {
      const row = body as { so?: string; ghiDeNhap?: boolean };
      sent.push(row);
      if (row.so === 'NT-01' && !row.ghiDeNhap) throw new ApiError(409, 'Đã có biên bản.', { ma: 'XUNG_DOT', banTrungId: 'bb-1' });
      return { id: 'bb-2' };
    });
    queue.enqueue(item({ loai: 'NGHIEM_THU', duongDan: '/du-an/p1/nghiem-thu/bien-ban', tieuDe: 'Biên bản NT-01', noiDung: { so: 'NT-01', loai: 'CONG_VIEC' } }));
    expect((await queue.sync('u1'))[0].ketQua).toBe('XUNG_DOT');
    queue.changeNumber('nt-abcdef0123456789', 'NT-02');
    expect((await queue.sync('u1'))[0]).toMatchObject({ ketQua: 'DA_GUI', id: 'bb-2' });
    expect(sent.at(-1)?.so).toBe('NT-02');

    queue.enqueue(item({ khoaDongBo: 'nt-bbbbbbbbbbbbbbbb', loai: 'NGHIEM_THU', noiDung: { so: 'NT-01' }, tieuDe: 'Biên bản NT-01' }));
    await queue.sync('u1');
    queue.keepServer('nt-bbbbbbbbbbbbbbbb');
    expect(queue.get('nt-bbbbbbbbbbbbbbbb')).toBeNull();
  });

  it('khóa đồng bộ đủ dài và thanh trạng thái hiện xung đột', async () => {
    expect(newSyncKey()).toMatch(/^nt-[0-9a-f]{18}$/);
    const queue = new FieldQueue(memoryStore(), async () => {
      throw new ApiError(409, 'Đã có đề xuất cùng ngày.', { ma: 'XUNG_DOT', banTrungId: 'dx-1' });
    });
    queue.enqueue(item({ loai: 'DE_XUAT_VAT_TU', tieuDe: 'Đề xuất ngày 2026-12-08', duongDan: '/du-an/p1/de-xuat-vat-tu' }));
    await queue.sync('u1');
    render(<SyncStatus ownerId="u1" queue={queue} />);
    expect(screen.getByRole('button', { name: 'Trạng thái đồng bộ' })).toHaveTextContent('Xung đột 1');
    fireEvent.click(screen.getByRole('button', { name: 'Trạng thái đồng bộ' }));
    expect(screen.getByText(/Đề xuất vật tư/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Giữ cả hai' })).toBeInTheDocument();
  });

  it('khi biết người đăng nhập sau thì vẫn thấy hàng đợi đã lưu', async () => {
    const queue = new FieldQueue(memoryStore(), async () => {
      throw new TypeError('Failed to fetch');
    });
    queue.enqueue(item({ khoaDongBo: 'nt-cccccccccccccccccc' }));
    const view = render(<SyncStatus ownerId={null} queue={queue} />);
    expect(screen.getByRole('button', { name: 'Trạng thái đồng bộ' })).toHaveTextContent('Đã đồng bộ');
    view.rerender(<SyncStatus ownerId="u1" queue={queue} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Trạng thái đồng bộ' })).toHaveTextContent(/Chờ gửi|Đang gửi/));
  });
});
