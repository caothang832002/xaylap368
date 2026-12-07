// M30-2 (docs/63 mục 6.1, kiểm thử 3 và phần Kanban của 15): kéo thả, hộp thoại, bàn phím, điện thoại.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { WorkBoardPage } from '../../app/web/src/pages/WorkBoardPage';
import {
  applySaved,
  barPercent,
  blocksDrag,
  boardPath,
  columnFromPoint,
  decideDrop,
  emptyKanbanFilter,
  toSavedBody,
  visibleLabels,
  KANBAN_COLUMN_ORDER,
  type KanbanBoard,
  type KanbanCard,
  type KanbanMoves,
} from '../../app/web/src/work/kanban';
import { mockServer } from './helpers';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const TASK = '33333333-3333-4333-8333-333333333333';
const LABEL = '55555555-5555-4555-8555-555555555555';

function card(over: Partial<KanbanCard> = {}): KanbanCard {
  return {
    id: TASK,
    so: 'CV-1',
    tieuDe: 'Đổ bê tông',
    trangThai: 'DANG_LAM',
    uuTien: 'BINH_THUONG',
    nguoiThucHien: { id: ME, hoTen: 'Tôi giả lập' },
    nguoiGiao: { id: OTHER, hoTen: 'Người giao' },
    hanHieuLuc: '2026-06-20',
    quaHan: false,
    duAnId: null,
    donViId: null,
    nhan: [],
    buocChuyen: { buoc: [], chan: [] },
    phanTram: 40,
    viecCon: { xong: 0, tong: 0 },
    danhMuc: { xong: 0, tong: 0 },
    ...over,
  };
}

function boardOf(cards: KanbanCard[], extra: Partial<KanbanBoard> = {}): KanbanBoard {
  const cot = extra.cot ?? KANBAN_COLUMN_ORDER.map((trangThai) => ({ trangThai, the: cards.filter((item) => item.trangThai === trangThai), an: 0 }));
  return {
    cat: false,
    thongBao: null,
    tong: cards.length,
    gioiHan: 300,
    hang: null,
    ...extra,
    cot,
  };
}

function posts(server: { calls: { method: string; url: string; body: unknown }[] }) {
  return server.calls.filter((call) => call.method === 'POST');
}

function openBoard(routes: Record<string, unknown>, narrow = false) {
  const server = mockServer({ '/api/cong-viec/bang': boardOf([card()]), ...routes });
  setToken('t');
  const view = render(<WorkBoardPage narrow={narrow} />);
  return { server, ...view };
}

function pointAt(column: Element | null) {
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, writable: true, value: () => column });
  Object.defineProperty(document, 'elementsFromPoint', { configurable: true, writable: true, value: () => (column ? [column] : []) });
}

function drag(cardEl: Element, column: Element | null) {
  pointAt(column);
  fireEvent.pointerDown(cardEl, { clientX: 0, clientY: 0, button: 0, pointerId: 1 });
  fireEvent.pointerMove(cardEl, { clientX: 40, clientY: 0, button: 0, pointerId: 1 });
  fireEvent.pointerUp(cardEl, { clientX: 40, clientY: 0, button: 0, pointerId: 1 });
}

afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M30-2 hàm thuần', () => {
  const moves = (buoc: KanbanMoves['buoc'], chan: KanbanMoves['chan'] = []): KanbanMoves => ({ buoc, chan });

  it('thả hợp lệ thì gọi ngay, báo xong và bước có lý do thì mở hộp thoại, cột chặn thì ở lại kèm lý do', () => {
    expect(decideDrop(moves([{ den: 'DA_NHAN', ma: 'NHAN', batBuoc: [] }]), 'DA_NHAN')).toMatchObject({ kind: 'goi-ngay', path: 'nhan' });
    expect(decideDrop(moves([{ den: 'HOAN_THANH', ma: 'BAO_XONG', batBuoc: [] }]), 'HOAN_THANH').kind).toBe('hop-thoai');
    expect(decideDrop(moves([{ den: 'TU_CHOI_NHAN', ma: 'TU_CHOI', batBuoc: ['lyDo'] }]), 'TU_CHOI_NHAN').kind).toBe('hop-thoai');
    expect(decideDrop(moves([], [{ den: 'CHO_DUYET_KET_QUA', ma: 'BAO_XONG', lyDo: 'Việc còn 2 việc con chưa xong' }]), 'CHO_DUYET_KET_QUA')).toEqual({
      kind: 'o-lai',
      lyDo: 'Việc còn 2 việc con chưa xong',
    });
    expect(decideDrop(moves([]), 'HUY')).toEqual({ kind: 'o-lai', lyDo: 'Không chuyển được sang trạng thái này.' });
    expect(decideDrop(moves([{ den: 'X', ma: 'LA', batBuoc: [] }]), 'X').kind).toBe('o-lai');
  });

  it('đường dẫn bảng bỏ trường trống, bỏ hạn khoảng khi thiếu ngày, bỏ 14 ngày hoàn thành', () => {
    const empty = emptyKanbanFilter();
    expect(boardPath(empty)).toBe('/cong-viec/bang');
    expect(boardPath({ ...empty, uuTien: 'KHAN', gomNguoi: true, hoanThanhNgay: '14' })).toBe('/cong-viec/bang?uuTien=KHAN&gomNguoi=1');
    expect(boardPath({ ...empty, han: 'KHOANG', tuNgay: '2026-06-01' })).toBe('/cong-viec/bang');
    const range = new URLSearchParams(boardPath({ ...empty, han: 'KHOANG', tuNgay: '2026-06-01', denNgay: '2026-06-30', hoanThanhNgay: '7' }).split('?')[1]);
    expect(range.get('han')).toBe('KHOANG');
    expect(range.get('tuNgay')).toBe('2026-06-01');
    expect(range.get('hoanThanhNgay')).toBe('7');
    const labels = new URLSearchParams(boardPath({ ...empty, nhanIds: ['a', 'b'], kieuNhan: 'TAT_CA' }).split('?')[1]);
    expect(labels.get('nhanIds')).toBe('a,b');
    expect(labels.get('kieuNhan')).toBe('TAT_CA');
    const saved = applySaved({ ...empty, gomNguoi: true, uuTien: 'THAP' }, { ten: 'Gấp', uuTien: 'KHAN' });
    expect(saved.gomNguoi).toBe(true);
    expect(saved.uuTien).toBe('KHAN');
    expect(saved.tenBoLoc).toBe('Gấp');
    expect(toSavedBody({ ...empty, han: 'KHOANG', tuNgay: '2026-06-02' }, 'Thiếu ngày')).toEqual({ ten: 'Thiếu ngày' });
    expect(toSavedBody({ ...empty, hoanThanhNgay: '3', uuTien: 'CAO' }, ' Cao ').hoanThanhNgay).toBe(3);
  });

  it('thanh tiến độ, nhãn thấy được, cột dưới con trỏ và chỗ không được kéo', () => {
    expect(barPercent({})).toBeNull();
    expect(barPercent({ phanTram: 0 })).toBe(0);
    expect(barPercent({ phanTram: 10, phanTramHieuLuc: 4000 })).toBe(40);
    expect(barPercent({ phanTramHieuLuc: -50 })).toBe(0);
    expect(barPercent({ phanTramHieuLuc: 20000 })).toBe(100);
    const labels = [0, 1, 2, 3, 4].map((index) => ({ id: String(index), ten: String(index), mau: 'dp-mau-0', dangDung: true }));
    expect(visibleLabels(labels).shown).toHaveLength(3);
    expect(visibleLabels(labels).extra).toBe(2);
    expect(blocksDrag(document.createElement('button'))).toBe(true);
    expect(blocksDrag(document.createElement('a'))).toBe(false);
    expect(blocksDrag(null)).toBe(false);
    document.body.innerHTML = '<section data-cot="DA_NHAN" id="cot"></section>';
    const cot = document.getElementById('cot')!;
    const the = document.createElement('li');
    pointAt(the);
    Object.defineProperty(document, 'elementsFromPoint', { configurable: true, writable: true, value: () => [the, cot] });
    expect(columnFromPoint(1, 1, the)).toBe(cot);
    document.body.innerHTML = '';
  });
});

describe('M30-2 bảng việc', () => {
  it('thả vào cột không hợp lệ thì không gọi máy chủ, thẻ ở lại và hiện lý do', async () => {
    const item = card({
      buocChuyen: { buoc: [], chan: [{ den: 'CHO_DUYET_KET_QUA', ma: 'BAO_XONG', lyDo: 'Việc còn 2 việc con chưa xong' }] },
    });
    const { server } = openBoard({ '/api/cong-viec/bang': boardOf([item]) });
    const title = await screen.findByText(/Đổ bê tông/);
    const the = title.closest('li')!;
    drag(the, document.querySelector('[data-cot="CHO_DUYET_KET_QUA"]')!);
    expect(posts(server)).toEqual([]);
    expect(the.closest('[data-cot]')?.getAttribute('data-cot')).toBe('DANG_LAM');
    expect(screen.getByText('CV-1: Việc còn 2 việc con chưa xong')).toBeInTheDocument();
  });

  it('khi đang kéo thì cột thả được có viền, cột khác mờ', async () => {
    const item = card({ trangThai: 'CHO_NHAN', buocChuyen: { buoc: [{ den: 'DA_NHAN', ma: 'NHAN', batBuoc: [] }], chan: [] } });
    openBoard({ '/api/cong-viec/bang': boardOf([item]) });
    const the = (await screen.findByText(/Đổ bê tông/)).closest('li')!;
    pointAt(document.querySelector('[data-cot="DA_NHAN"]'));
    fireEvent.pointerDown(the, { clientX: 0, clientY: 0, button: 0, pointerId: 1 });
    fireEvent.pointerMove(the, { clientX: 40, clientY: 0, button: 0, pointerId: 1 });
    expect(document.querySelector('[data-cot="DA_NHAN"]')).toHaveClass('ui-kanban-cot-tha');
    expect(document.querySelector('[data-cot="DANG_LAM"]')).toHaveClass('ui-kanban-cot-mo');
    fireEvent.pointerUp(the, { clientX: 40, clientY: 0, button: 0, pointerId: 1 });
  });

  it('thả vào cột nhận thì gọi nhận ngay', async () => {
    const item = card({ trangThai: 'CHO_NHAN', buocChuyen: { buoc: [{ den: 'DA_NHAN', ma: 'NHAN', batBuoc: [] }], chan: [] } });
    const { server } = openBoard({
      '/api/cong-viec/bang': boardOf([item]),
      [`POST /api/cong-viec/${TASK}/nhan`]: { id: TASK, suKien: [] },
    });
    const the = (await screen.findByText(/Đổ bê tông/)).closest('li')!;
    drag(the, document.querySelector('[data-cot="DA_NHAN"]')!);
    await waitFor(() => expect(server.calls.some((call) => call.method === 'POST' && call.url === `/api/cong-viec/${TASK}/nhan`)).toBe(true));
  });

  it('thả vào cột báo xong mở hộp thoại, hủy thì không gọi máy chủ và thẻ ở lại', async () => {
    const item = card({ buocChuyen: { buoc: [{ den: 'HOAN_THANH', ma: 'BAO_XONG', batBuoc: [] }], chan: [] } });
    const { server } = openBoard({
      '/api/cong-viec/bang': boardOf([item]),
      [`/api/cong-viec/${TASK}`]: { danhMuc: [], cheDoTienDo: 'NHAP_TAY', phanTram: 40, suKien: [] },
    });
    const the = (await screen.findByText(/Đổ bê tông/)).closest('li')!;
    drag(the, document.querySelector('[data-cot="HOAN_THANH"]')!);
    expect(await screen.findByRole('heading', { name: 'Báo xong' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(posts(server)).toEqual([]);
    expect(the.closest('[data-cot]')?.getAttribute('data-cot')).toBe('DANG_LAM');
  });

  it('nút Chuyển sang… mở bằng mũi tên và Enter gọi đúng đường nhận', async () => {
    const item = card({
      trangThai: 'CHO_NHAN',
      buocChuyen: {
        buoc: [
          { den: 'DA_NHAN', ma: 'NHAN', batBuoc: [] },
          { den: 'TU_CHOI_NHAN', ma: 'TU_CHOI', batBuoc: ['lyDo'] },
        ],
        chan: [],
      },
    });
    const { server } = openBoard({
      '/api/cong-viec/bang': boardOf([item]),
      [`POST /api/cong-viec/${TASK}/nhan`]: { id: TASK, suKien: [] },
    });
    const button = await screen.findByRole('button', { name: 'Chuyển sang…' });
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    expect(screen.getByRole('menuitem', { name: 'Chuyển sang Đã nhận' })).toBeInTheDocument();
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    button.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    await waitFor(() => expect(server.calls.some((call) => call.method === 'POST' && call.url === `/api/cong-viec/${TASK}/nhan`)).toBe(true));
    expect(server.calls.some((call) => call.url.includes('gan-nhan'))).toBe(false);
  });

  it('bước có lý do mở hộp thoại, Escape không gọi máy chủ', async () => {
    const item = card({
      trangThai: 'CHO_NHAN',
      buocChuyen: {
        buoc: [
          { den: 'DA_NHAN', ma: 'NHAN', batBuoc: [] },
          { den: 'TU_CHOI_NHAN', ma: 'TU_CHOI', batBuoc: ['lyDo'] },
        ],
        chan: [],
      },
    });
    const { server } = openBoard({ '/api/cong-viec/bang': boardOf([item]) });
    const button = await screen.findByRole('button', { name: 'Chuyển sang…' });
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    fireEvent.keyDown(button, { key: 'Enter' });
    expect(await screen.findByRole('heading', { name: 'Từ chối nhận' })).toBeInTheDocument();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Từ chối nhận' })).toBeNull());
    expect(posts(server)).toEqual([]);
  });

  it('máy chủ từ chối thì hiện lỗi và thẻ ở lại cột cũ', async () => {
    const item = card({ trangThai: 'CHO_NHAN', buocChuyen: { buoc: [{ den: 'DA_NHAN', ma: 'NHAN', batBuoc: [] }], chan: [] } });
    const { server } = openBoard({
      '/api/cong-viec/bang': boardOf([item]),
      [`POST /api/cong-viec/${TASK}/nhan`]: () => ({ status: 400, body: { message: 'Không nhận được.' } }),
    });
    const button = await screen.findByRole('button', { name: 'Chuyển sang…' });
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    fireEvent.keyDown(button, { key: 'Enter' });
    expect(await screen.findByText('Không nhận được.')).toBeInTheDocument();
    expect(document.querySelector(`[data-the="${TASK}"]`)?.closest('[data-cot]')?.getAttribute('data-cot')).toBe('CHO_NHAN');
    expect(server.calls.filter((call) => call.method === 'POST' && call.url.includes('gan-nhan'))).toEqual([]);
  });

  it('công tắc Danh sách bỏ kéo thả, Bảng trả lại cột cuộn', async () => {
    openBoard({ '/api/cong-viec/bang': boardOf([card()]) });
    expect(await screen.findByText(/Đổ bê tông/)).toBeInTheDocument();
    expect(document.querySelector('.ui-kanban')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bảng' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Danh sách' }));
    expect(document.querySelector('.ui-kanban-hang')).toBeNull();
    expect(document.querySelector('[data-keo="khong"]')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bảng' }));
    expect(document.querySelector('.ui-kanban[data-keo="co"]')).toBeTruthy();
  });

  it('gom theo người gửi gomNguoi=1 và hiện tên cùng số việc', async () => {
    const row = card();
    const cot = KANBAN_COLUMN_ORDER.map((trangThai) => ({ trangThai, the: trangThai === 'DANG_LAM' ? [row] : [], an: 0 }));
    const { server } = openBoard({
      '/api/cong-viec/bang': (_init: RequestInit | undefined, url: string) => ({
        body: url.includes('gomNguoi=1')
          ? { ...boardOf([row]), hang: [{ nguoiThucHien: { id: ME, hoTen: 'Nguyễn An' }, soViec: 2, cot }] }
          : boardOf([row]),
      }),
    });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Gom theo người' }));
    expect(await screen.findByRole('heading', { name: 'Nguyễn An — 2 việc' })).toBeInTheDocument();
    expect(server.calls.some((call) => call.url.includes('gomNguoi=1'))).toBe(true);
  });

  it('chọn bộ lọc đã lưu thì tải lại theo từng trường, không chỉ gửi tên', async () => {
    const { server } = openBoard({
      '/api/cong-viec/bang/bo-loc': { boLoc: [{ ten: 'Việc gấp', uuTien: 'KHAN' }] },
      '/api/cong-viec/bang': (_init: RequestInit | undefined, url: string) => ({
        body: boardOf([card({ tieuDe: url.includes('uuTien=KHAN') ? 'Việc khẩn' : 'Đổ bê tông', uuTien: url.includes('uuTien=KHAN') ? 'KHAN' : 'BINH_THUONG' })]),
      }),
    });
    fireEvent.change(await screen.findByLabelText('Bộ lọc đã lưu'), { target: { value: 'Việc gấp' } });
    expect(await screen.findByText(/Việc khẩn/)).toBeInTheDocument();
    const hit = server.calls.find((call) => call.url.includes('uuTien=KHAN'));
    expect(hit?.url).not.toContain('tenBoLoc');
  });

  it('gắn nhãn gọi gan-nhan', async () => {
    const { server } = openBoard({
      '/api/cong-viec/bang': boardOf([card()]),
      '/api/cong-viec/nhan': { nhan: [{ id: LABEL, ten: 'Gấp', mau: 'dp-mau-0', phamVi: 'CA_NHAN', dangDung: true }] },
      [`POST /api/cong-viec/${TASK}/gan-nhan`]: { nhan: [] },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Nhãn' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Gắn' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'POST' && call.url === `/api/cong-viec/${TASK}/gan-nhan`)).toBe(true));
    const posted = server.calls.find((call) => call.method === 'POST' && call.url === `/api/cong-viec/${TASK}/gan-nhan`);
    expect(JSON.parse(String(posted?.body))).toEqual({ nhanId: LABEL });
  });

  it('thẻ hiện nguồn báo, cờ trễ, ba nhãn và phần còn lại', async () => {
    const item = card({
      nguonTienDo: 'BAO',
      duKienTre: true,
      viecCon: { xong: 1, tong: 2 },
      nhan: [
        { id: '1', ten: 'Cũ', mau: 'dp-mau-1', dangDung: false },
        { id: '2', ten: 'Móng', mau: 'dp-mau-0', dangDung: true },
        { id: '3', ten: 'Đổ', mau: 'dp-mau-2', dangDung: true },
        { id: '4', ten: 'Khuất', mau: 'dp-mau-3', dangDung: true },
        { id: '5', ten: 'Ẩn', mau: 'dp-mau-4', dangDung: true },
      ],
    });
    openBoard({ '/api/cong-viec/bang': boardOf([item]) });
    expect(await screen.findByText('báo')).toBeInTheDocument();
    expect(screen.getByText('Dự kiến trễ')).toBeInTheDocument();
    expect(screen.getByText('Việc con 1/2')).toBeInTheDocument();
    expect(screen.getByText('Cũ')).toHaveClass('ui-kanban-nhan-ngung');
    expect(screen.getByText('Móng')).toHaveClass('ui-dp-mau-0');
    expect(screen.getByText('+2')).toBeInTheDocument();
    expect(screen.queryByText('Ẩn')).toBeNull();
    expect(document.querySelector('.ui-tien-trinh')?.getAttribute('style') ?? '').toContain('40%');
    expect(document.querySelector('.ui-tien-trinh')).toHaveAttribute('aria-label', 'Tiến độ 40%, nguồn báo');
  });

  it('bộ lọc trống thì không vẽ cột', async () => {
    const { container } = openBoard({ '/api/cong-viec/bang': boardOf([], { tong: 0 }) });
    expect(await screen.findByText('Chưa có việc trong bộ lọc này.')).toBeInTheDocument();
    expect(container.querySelector('[data-cot]')).toBeNull();
  });

  it('điện thoại xếp dọc, không kéo, không tràn ngang theo mã nguồn', async () => {
    const item = card({ trangThai: 'CHO_NHAN', buocChuyen: { buoc: [{ den: 'DA_NHAN', ma: 'NHAN', batBuoc: [] }], chan: [] } });
    const { server } = openBoard({ '/api/cong-viec/bang': boardOf([item]) }, true);
    expect(await screen.findByText(/Đổ bê tông/)).toBeInTheDocument();
    expect(document.querySelector('.ui-kanban-doc')).toBeTruthy();
    expect(document.querySelector('[data-keo="khong"]')).toBeTruthy();
    expect(document.querySelector('.ui-kanban-hang')).toBeNull();
    expect(document.querySelector('details')).toBeTruthy();
    expect((document.querySelector('[data-cot="CHO_NHAN"] details') as HTMLDetailsElement).open).toBe(true);
    expect((document.querySelector('[data-cot="TAM_DUNG"] details') as HTMLDetailsElement).open).toBe(false);
    const the = screen.getByText(/Đổ bê tông/).closest('li')!;
    drag(the, document.querySelector('[data-cot="DA_NHAN"]'));
    expect(posts(server)).toEqual([]);
    for (const file of ['WorkBoardPage.tsx', 'WorkKanban.tsx']) {
      const source = readFileSync(join(process.cwd(), 'app/web/src/pages', file), 'utf8');
      for (const match of source.matchAll(/min-width:\s*(\d+)px/g)) expect(Number(match[1]), file).toBeLessThanOrEqual(390);
    }
    const css = readFileSync(join(process.cwd(), 'app/web/src/components/ui/ui.css'), 'utf8');
    // Chỉ xét khối M30-2 (đến chú thích đầu dòng kế tiếp); khối biểu đồ GD-9 có min-width riêng nằm trong khung cuộn ngang.
    const start = css.indexOf('/* M30-2');
    const next = css.indexOf('\n/* ', start + 1);
    const block = css.slice(start, next === -1 ? undefined : next);
    expect(block).toContain('overflow-x: auto');
    expect(block).toContain('max-width: 100%');
    expect(block).not.toMatch(/min-width:\s*(39[1-9]|[4-9]\d{2}|\d{4,})px/);
    expect(document.querySelector('.ui-kanban')).toBeNull();
  });

  it('trên điện thoại người nhận bấm Báo xong khi bị chặn thì thấy lý do, không gọi máy chủ', async () => {
    const item = card({
      trangThai: 'DANG_LAM',
      buocChuyen: { buoc: [], chan: [{ den: 'HOAN_THANH', ma: 'BAO_XONG', lyDo: 'Việc còn 2 việc con chưa xong' }] },
    });
    const { server } = openBoard({
      '/api/cong-viec/bang': boardOf([item]),
      '/api/toi': { id: ME, hoTen: 'Tôi giả lập', vaiTro: [{ vaiTro: 'DOI_TRUONG', duAnId: null, quyen: ['GIAO_VIEC'] }] },
    }, true);
    fireEvent.click(await screen.findByRole('button', { name: 'Báo xong' }));
    expect(await screen.findByText('CV-1: Việc còn 2 việc con chưa xong')).toBeInTheDocument();
    expect(posts(server)).toEqual([]);
  });
});
