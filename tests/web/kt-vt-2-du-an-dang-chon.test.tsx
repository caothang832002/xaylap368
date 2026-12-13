// KT-VT-2 (issue #53, góp ý ngày 13/12/2026): giữ đúng dự án đang chọn khi Quay lại/Tiến tới, và mục menu "Hợp đồng"
// mở thẳng thẻ "Hợp đồng và gói thầu" của dự án. Dữ liệu giả lập.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { AppShell } from '../../app/web/src/layout/AppShell';
import { projectOfRoute } from '../../app/web/src/layout/menu';
import { ProjectDetailPage } from '../../app/web/src/pages/ProjectsPage';
import { parseRoute, type Route } from '../../app/web/src/router';
import { mockServer } from './helpers';

const PROJECTS = [
  { id: 'p1', code: 'DA-01', name: 'Cầu giả lập một', location: null, fundingSource: null, workGrade: null },
  { id: 'p2', code: 'DA-02', name: 'Đường giả lập hai', location: null, fundingSource: null, workGrade: null },
];

beforeEach(() => {
  localStorage.clear();
  setToken('token-gia-lap');
});
afterEach(() => {
  localStorage.clear();
  setToken(null);
});

describe('KT-VT-2: dự án của trang đang mở', () => {
  it('KT-VT-2: mọi trang mà bộ định tuyến đọc từ `du-an/<mã>/…` đều trả về đúng mã dự án', () => {
    // Đọc thẳng router.ts: dòng nào tách `du-an/<mã>` (parts[1] là mã dự án) thì lấy tên trang trả về.
    const source = readFileSync(join(__dirname, '../../app/web/src/router.ts'), 'utf8');
    const pages = new Set<string>();
    // Một nhánh có thể viết một dòng, hoặc mở khối `{ … }` nhiều dòng (kết thúc ở dòng `  }`).
    let inBlock = false;
    for (const line of source.split('\n')) {
      const opens = /parts\[0\] === 'du-an' && parts\[1\][ )&]/.test(line);
      if (!opens && !inBlock) continue;
      if (opens && line.trimEnd().endsWith('{')) inBlock = true;
      else if (inBlock && line === '  }') inBlock = false;
      for (const m of line.matchAll(/page: '([a-z0-9-]+)', id: parts\[1\]/g)) pages.add(m[1]);
    }
    expect(pages.size).toBeGreaterThan(30);
    const missing = [...pages].filter((page) => projectOfRoute({ page, id: 'p7' } as unknown as Route) !== 'p7');
    expect(missing).toEqual([]);
  });

  it('KT-VT-2: sáu trang GPT nêu (sản lượng, nhận về, mô hình, ảnh 360, album ảnh, bàn giao dở dang) nay nhận ra dự án', () => {
    for (const hash of ['#/du-an/p2/san-luong', '#/du-an/p2/nhan-ve', '#/du-an/p2/mo-hinh', '#/du-an/p2/anh-360', '#/du-an/p2/album-anh', '#/du-an/p2/ban-giao-do-dang']) {
      expect(projectOfRoute(parseRoute(hash)), hash).toBe('p2');
    }
  });

  it('KT-VT-2: mở Sản lượng của dự án B (như khi bấm Quay lại) thì ô "Dự án đang làm" đổi sang B, menu dẫn tới B', async () => {
    localStorage.setItem('xaylap368.du-an-dang-lam', 'p1');
    mockServer({ '/api/du-an': PROJECTS, '/api/tong-quan/den-suc-khoe': { ngay: '2026-12-13', duAn: [], demDen: {} }, '/api/nhac-han/dem': { chuaDoc: 0 } });
    render(
      <AppShell me={{ hoTen: 'Người giả lập', vaiTro: [] }} route={parseRoute('#/du-an/p2/san-luong')} onLogout={() => undefined}>
        <p>x</p>
      </AppShell>,
    );
    const select = screen.getByLabelText('Dự án đang làm') as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('p2'));
    await waitFor(() => expect(localStorage.getItem('xaylap368.du-an-dang-lam')).toBe('p2'));
  });
});

describe('KT-VT-2: mục menu Hợp đồng', () => {
  it('KT-VT-2: địa chỉ `du-an/<mã>/hop-dong` là trang dự án ở thẻ Hợp đồng; `du-an/<mã>` vẫn như cũ', () => {
    expect(parseRoute('#/du-an/p1/hop-dong')).toEqual({ page: 'chi-tiet-du-an', id: 'p1', tab: 'hop-dong' });
    expect(parseRoute('#/du-an/p1')).toEqual({ page: 'chi-tiet-du-an', id: 'p1' });
    expect(projectOfRoute(parseRoute('#/du-an/p1/hop-dong'))).toBe('p1');
  });

  it('KT-VT-2: trang dự án mở với thẻ Hợp đồng thì thẻ "Hợp đồng và gói thầu" đang chọn sẵn', async () => {
    mockServer({
      '/api/toi': { vaiTro: [] },
      '/api/du-an/p1': { id: 'p1', code: 'DA-01', name: 'Cầu giả lập một', location: null, fundingSource: null, workGrade: null, investor: null, pmu: null, supervisor: null, investmentDecisionDate: null, bidPackages: [] },
      '/api/du-an/p1/hop-dong': [],
      '/api/du-an/p1/nhan-su': [],
      '/api/du-an/p1/bao-cao/gia-tri': { tongGiaTri368: '0' },
      '/api/tong-quan/den-suc-khoe': null,
    });
    const { rerender } = render(<ProjectDetailPage id="p1" tab="hop-dong" />);
    const tab = await screen.findByRole('tab', { name: 'Hợp đồng và gói thầu' });
    expect(tab).toHaveAttribute('aria-selected', 'true');
    // Mở lại `du-an/p1` (bấm mục Dự án) thì về thẻ Tổng quan.
    rerender(<ProjectDetailPage id="p1" />);
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Tổng quan' })).toHaveAttribute('aria-selected', 'true'));
  });
});
