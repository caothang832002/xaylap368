// Rà soát 23/12: cột "Cho phép" của thẻ Hao hụt hiện "NaN,NaN%" vì máy chủ trả { phanVan, nguon } mà giao diện đọc như một con số.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LossTab } from '../../app/web/src/pages/OutputMore';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('thẻ Hao hụt hiện tỷ lệ cho phép đúng định dạng, không có NaN', async () => {
  const row = { hangMucId: null, hangMuc: null, vatTuId: 'v1', maVatTu: 'VT-01', vatTu: 'Xi măng giả lập', donVi: 'tấn', coDinhMuc: true, duocPhepTheoDinhMuc: '10', duocPhep: '10', daXuatRong: '10.2', tonHienTruong: null, thayDoiTonHienTruong: null, ngayKiemKeHienTruong: null, ghiChuTon: null, haoHut: '0.2', tyLePhanVan: 200, muc: 'VANG', choPhep: { phanVan: 150, nguon: 'CAU_HINH' }, dinhMucDaGomHaoHut: true, ghiChu: null, giaTriXuatRong: null, giaTriHaoHut: null };
  const report = { nhan: 'Hao hụt vật tư', duocXemGiaTri: false, thiCong: [row], tongTheoVatTu: [row], kho: [] };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(String(url).includes('/hao-hut') ? report : []), { status: 200, headers: { 'Content-Type': 'application/json' } })));
  render(<LossTab projectId="p1" />);
  expect((await screen.findAllByText('1,5%')).length).toBeGreaterThan(0);
  expect(document.body.textContent).not.toContain('NaN');
});
