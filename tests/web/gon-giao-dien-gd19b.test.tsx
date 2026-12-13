// GD-19 phần 2 (docs/60 mục 15.13): trang điện thoại không tràn ngang, danh sách dài được chia trang hoặc gập lại.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MOBILE_PAGE_SIZE, PAGE_SIZE, PagedDataTable } from '../../app/web/src/components/ui';
import { PERSON_FIRST, PersonSearch } from '../../app/web/src/work/PersonSearch';
import { mockServer } from './helpers';

const src = (p: string) => readFileSync(resolve(__dirname, '../../app/web/src', p), 'utf8');
const rows = Array.from({ length: 60 }, (_, i) => ({ id: `d${i + 1}`, ten: `Dòng ${i + 1}` }));
const table = () => (
  <PagedDataTable caption="Thử" columns={[{ key: 'ten', header: 'Tên', render: (r: { id: string; ten: string }) => r.ten }]} rows={rows} rowKey={(r) => r.id} />
);

function phone(on: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: on && q.includes('640px'), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
}

afterEach(() => vi.unstubAllGlobals());

describe('GD-19 phần 2', () => {
  it('bảng phân trang trên điện thoại chỉ hiện ít dòng một trang (mỗi dòng là một thẻ cao)', () => {
    phone(true);
    render(table());
    expect(document.querySelectorAll('tbody tr')).toHaveLength(MOBILE_PAGE_SIZE);
    expect(screen.getByText(`1–${MOBILE_PAGE_SIZE} trong 60`)).toBeTruthy();
  });

  it('trên máy tính giữ trang 50 dòng như cũ', () => {
    phone(false);
    render(table());
    expect(document.querySelectorAll('tbody tr')).toHaveLength(PAGE_SIZE);
  });

  it('ô tìm người chỉ hiện vài người đầu, bấm "Xem thêm người" mới mở tiếp', async () => {
    const people = Array.from({ length: 20 }, (_, i) => ({ id: `n${i}`, hoTen: `Người ${i + 1}`, donViId: null, tenDonVi: null, capDuoi: false, cungDuAn: false }));
    mockServer({ '/api/don-vi': [], '/api/cong-viec/nguoi': people });
    render(<PersonSearch actions={[{ label: 'Làm', onPick: () => {} }]} />);
    expect(await screen.findByText('Người 1')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Làm' })).toHaveLength(PERSON_FIRST);
    fireEvent.click(screen.getByRole('button', { name: `Xem thêm người (còn ${20 - PERSON_FIRST})` }));
    expect(screen.getAllByRole('button', { name: 'Làm' })).toHaveLength(20);
  });

  it('các bảng, danh sách dài nhất trên điện thoại đã chia trang', () => {
    for (const f of ['pages/AdminPage.tsx', 'pages/MachinePage.tsx', 'pages/DossierReadinessPage.tsx', 'pages/ApprovalInboxPage.tsx', 'pages/RemindersPage.tsx']) expect(src(f)).toContain('<PagedDataTable');
    expect(src('pages/WorkRecurringPage.tsx')).toContain('pageRows(rows, page, RECURRING_PAGE_SIZE)');
    expect(src('pages/TodayPage.tsx')).toContain('rows.slice(0, shown)');
  });

  it('không tràn ngang: danh sách chỉ hiện trên điện thoại xếp dọc, thẻ bấm được xuống dòng, cụm không xuống dòng trong ô thẻ được bẻ', () => {
    expect(src('layout/layout.css')).toMatch(/ul\.bo-cuc-chi-dien-thoai,\s*ol\.bo-cuc-chi-dien-thoai \{/);
    const ui = src('components/ui/ui.css');
    expect(ui).toMatch(/a\.ui-the\.ui-the-chon \{\s*display: block;/);
    expect(ui).toContain('.ui-bang-the td .ui-khong-xuong-dong { white-space: normal;');
  });
});
