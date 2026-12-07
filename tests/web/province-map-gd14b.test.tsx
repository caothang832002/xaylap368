// GD-14b (docs/60 mục 15.8): bản đồ Việt Nam ở thẻ "Dự án theo tỉnh" — tô màu theo số máy chủ trả trong `theoTinh`, luôn vẽ
// quần đảo Hoàng Sa (Đà Nẵng) và Trường Sa (Khánh Hòa); ô Tỉnh, thành phố ở form lập dự án lấy từ danh mục cấu hình.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import type { ProvinceRanking } from '../../app/web/src/overview/model';
import { buildProvinceMapCells, ProvinceMap } from '../../app/web/src/overview/ProvinceMap';
import { ProjectCreateForm } from '../../app/web/src/pages/CreateForms';
import { mockServer } from './helpers';

const RANKING: ProvinceRanking = {
  dong: [
    { tinh: 'Đà Nẵng', maTinh: 'DA_NANG', maBanDo: 'DA_NANG', soDuAn: 2, giaTriHopDong368: '9007199254740993', tyTrongPhanVan: 9000, duAnIds: ['p1', 'p2'] },
    { tinh: 'Khánh Hòa', maTinh: 'KHANH_HOA', maBanDo: 'KHANH_HOA', soDuAn: 1, giaTriHopDong368: '2000000000', tyTrongPhanVan: 700, duAnIds: ['p3'] },
    { tinh: 'Quảng Nam', maTinh: null, maBanDo: null, soDuAn: 1, giaTriHopDong368: '100000000', tyTrongPhanVan: 200, duAnIds: ['p4'] },
    { tinh: null, maTinh: null, maBanDo: null, soDuAn: 1, giaTriHopDong368: '50000000', tyTrongPhanVan: 100, duAnIds: ['p5'] },
  ],
  tongGiaTriHopDong368: '9007201304740993',
  soDuAnChuaRoTinh: 1,
  soDuAnDocTuDiaDiem: 2,
};

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GD-14b: mức màu của bản đồ', () => {
  it('GD-14b: gom theo vùng bản đồ từ số máy chủ (số lớn không mất chữ số), 4 mức so với vùng lớn nhất; dòng không có vùng thì đếm riêng', () => {
    const { cells, soDuAnKhongTo, max } = buildProvinceMapCells(RANKING);
    expect(max).toBe(9007199254740993n);
    expect(cells.get('DA_NANG')).toMatchObject({ soDuAn: 2, giaTri: 9007199254740993n, muc: 4, duAnIds: ['p1', 'p2'] });
    expect(cells.get('KHANH_HOA')).toMatchObject({ soDuAn: 1, muc: 1 });
    expect(cells.has('HA_NOI')).toBe(false);
    expect(soDuAnKhongTo).toBe(2);
    expect(buildProvinceMapCells(undefined)).toEqual({ cells: new Map(), soDuAnKhongTo: 0, max: 0n });
  });
});

describe('GD-14b: bản đồ Việt Nam', () => {
  it('GD-14b: vẽ 34 vùng, tô tỉnh có dự án và mở dự án khi bấm; luôn có quần đảo Hoàng Sa, Trường Sa tô cùng mức tỉnh quản lý', () => {
    const { container } = render(<ProvinceMap ranking={RANKING} />);
    const map = screen.getByRole('img', { name: /Bản đồ Việt Nam .*2 tỉnh, thành phố có dự án.*Hoàng Sa.*Trường Sa/ });
    expect(container.querySelectorAll('path.tq-ban-do-vung')).toHaveLength(34);
    expect(container.querySelector('path[data-ma="DA_NANG"]')).toHaveClass('tq-ban-do-muc-4');
    expect(container.querySelector('path[data-ma="KHANH_HOA"]')).toHaveClass('tq-ban-do-muc-1');
    expect(container.querySelector('path[data-ma="HA_NOI"]')).toHaveClass('tq-ban-do-muc-0');
    expect(within(map).getByRole('link', { name: 'Khánh Hòa: 2.000.000.000 đ · 1 dự án' })).toHaveAttribute('href', '#/du-an/p3');
    expect(within(map).getByRole('link', { name: /^Đà Nẵng: .* · 2 dự án$/ })).toHaveAttribute('href', '#/du-an');

    const hoangSa = container.querySelector('g.tq-ban-do-dao[data-ma="HOANG_SA"]')!;
    const truongSa = container.querySelector('g.tq-ban-do-dao[data-ma="TRUONG_SA"]')!;
    expect(hoangSa).toHaveTextContent('Quần đảo Hoàng Sa');
    expect(hoangSa).toHaveTextContent('(Đà Nẵng)');
    expect(truongSa).toHaveTextContent('Quần đảo Trường Sa');
    expect(truongSa).toHaveTextContent('(Khánh Hòa)');
    expect(hoangSa.querySelectorAll('circle.tq-ban-do-muc-4').length).toBeGreaterThan(0);
    expect(truongSa.querySelectorAll('circle.tq-ban-do-muc-1').length).toBeGreaterThan(0);
    // Chữ ghi tên quần đảo nằm trong khung hình.
    const [, , w, h] = map.getAttribute('viewBox')!.split(' ').map(Number);
    for (const text of container.querySelectorAll('text')) {
      expect(Number(text.getAttribute('x'))).toBeLessThanOrEqual(w!);
      expect(Number(text.getAttribute('y'))).toBeLessThanOrEqual(h!);
      expect(Number(text.getAttribute('y'))).toBeGreaterThan(0);
    }

    expect(container).toHaveTextContent('2 dự án chưa xác định được tỉnh trên bản đồ');
    expect(container).toHaveTextContent('Natural Earth');
  });

  it('GD-14b: chưa có dự án thì mọi vùng để trống, vẫn có Hoàng Sa, Trường Sa', () => {
    const { container } = render(<ProvinceMap ranking={{ dong: [], tongGiaTriHopDong368: '0', soDuAnChuaRoTinh: 0 }} />);
    expect(container.querySelectorAll('path.tq-ban-do-muc-0')).toHaveLength(34);
    expect(container.querySelectorAll('a')).toHaveLength(0);
    expect(container).toHaveTextContent('Quần đảo Hoàng Sa');
    expect(container).toHaveTextContent('Quần đảo Trường Sa');
  });

  it('GD-14b: kiểu dáng bản đồ chỉ dùng biến chủ đề', () => {
    const css = readFileSync(join(process.cwd(), 'app/web/src/overview/tong-quan-dau.css'), 'utf8');
    const section = css.slice(css.indexOf('/* GD-14b'));
    expect(section).toContain('.tq-ban-do-muc-4');
    expect(section).not.toMatch(/#[0-9a-f]{3,6}\b|\d+px/i);
  });
});

describe('GD-14b: ô Tỉnh, thành phố khi lập dự án', () => {
  it('GD-14b: chọn trong danh mục cấu hình (bỏ mục ngừng dùng) và gửi mã tỉnh lên máy chủ', async () => {
    const server = mockServer({
      '/api/toi': { id: 'u-hd', hoTen: 'Phòng hợp đồng giả lập', vaiTro: [{ vaiTro: 'PHONG_HOP_DONG', duAnId: null, quyen: ['DU_AN_XEM', 'DU_AN_SUA'] }] },
      '/api/doi-tac': [],
      '/api/cau-hinh-nguon-von-chi-tiet': { danhSach: [] },
      '/api/cau-hinh/ma-cong-trinh/quy-uoc': null,
      '/api/cau-hinh-danh-muc-tinh': {
        danhSach: [
          { ma: 'HA_NOI', ten: 'Hà Nội', dangDung: true },
          { ma: 'DA_NANG', ten: 'Đà Nẵng', dangDung: true },
          { ma: 'CU', ten: 'Tỉnh ngừng dùng', dangDung: false },
        ],
      },
      'POST /api/du-an': { id: 'moi', canhBaoMa: null },
    });
    render(<ProjectCreateForm />);
    const select = await screen.findByLabelText('Tỉnh, thành phố');
    expect(within(select).queryByText('Tỉnh ngừng dùng')).toBeNull();
    fireEvent.change(select, { target: { value: 'DA_NANG' } });
    fireEvent.change(screen.getByLabelText('Mã dự án'), { target: { value: 'DA-GD14B' } });
    fireEvent.change(screen.getByLabelText('Tên dự án'), { target: { value: 'Dự án giả lập' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập dự án' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/du-an')).toBe(true));
    const call = server.calls.find((c) => c.method === 'POST' && c.url === '/api/du-an')!;
    expect(JSON.parse(String(call.body))).toMatchObject({ ma: 'DA-GD14B', ten: 'Dự án giả lập', tinh: 'DA_NANG' });
  });
});
