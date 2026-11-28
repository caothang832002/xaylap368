// M13-3 (docs/49 mục 6.1): màn hình chấm công. Bài bắt buộc 4 của docs/49: "Lưu nháp khi mất mạng (giao diện): nháp và danh mục còn
// trong máy, có mạng thì tự gửi, xung đột giữ cả hai bản" — jsdom với hàng đợi giả lập. Kèm: phân bổ giờ (hiện giờ còn thiếu), duyệt
// nhiều thẻ (người lập không tự duyệt), chi tiết có lỗi – cảnh báo – PL-52 của máy chủ, đính chính, bảng công tháng, xuất Excel.
// Giao diện không tự quyết lỗi, cảnh báo, PL-52 hay quy đổi công. Dữ liệu trong tệp này đều là giả lập.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import type { KeyValueStore } from '../../app/web/src/diary/queue';
import { startAutoSync } from '../../app/web/src/diary/queue';
import { MENU, projectOfRoute, visibleMenu } from '../../app/web/src/layout/menu';
import { crewsFor, MonthTab, SheetList, SyncPanel, TimesheetCorrectionPage, TimesheetDetailPage, TimesheetEditPage } from '../../app/web/src/pages/TimesheetPage';
import { sourcePath } from '../../app/web/src/reminders/model';
import { parseRoute } from '../../app/web/src/router';
import {
  contentFromSheet, emptyTimesheetContent, hoursText, isTimesheetTab, newAllocation, parseHours, stepMinutes, toggleAttendance, toTimesheetPayload, unallocated, workdayText, workerEntryOf, type SheetDetail, type TimesheetContent,
} from '../../app/web/src/timesheet/model';
import { TimesheetQueue, type TimesheetDraft } from '../../app/web/src/timesheet/queue';
import { mockServer } from './helpers';

const role = (id: string, vaiTro: string, quyen: string[]) => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const ENGINEER = role('u1', 'KY_THUAT_HIEN_TRUONG', ['CHAM_CONG_LAP']);
const CHIEF = role('u2', 'CHI_HUY_TRUONG', ['CHAM_CONG_LAP', 'CHAM_CONG_DUYET', 'CHAM_CONG_XEM']);
const FOREMAN = role('u3', 'DOI_TRUONG', ['CHAM_CONG_LAP']);
const KEEPER = role('u9', 'THU_KHO', ['KHO_XEM']);

const CREWS = [
  { id: 'c1', ma: 'TO-01', ten: 'Tổ sắt giả lập', loai: 'CUA_368', toTruongId: 'u3', dangDung: true },
  { id: 'c2', ma: 'TO-02', ten: 'Tổ bê tông giả lập', loai: 'CUA_368', toTruongId: null, dangDung: true },
];
const WORKERS = [
  { id: 'w1', ma: 'CN-01', hoTen: 'Nguyễn Văn Giả' },
  { id: 'w2', ma: 'CN-02', hoTen: 'Trần Thị Giả' },
];
const LISTS = {
  '/api/to-doi': CREWS,
  '/api/cong-nhan': WORKERS,
  '/api/cau-hinh-cham-cong': { phutMotCong: 480 },
  '/api/du-an/p1/hang-muc': [{ id: 'h1', code: 'T1', name: 'Trụ T1', children: [] }],
  '/api/du-an/p1/hop-dong': [{ id: 'k1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' }],
  '/api/hop-dong/k1/boq': { dong: [{ lineKey: 'b1', code: 'AF.61', description: 'Cốt thép trụ', unit: 'tấn' }] },
};

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}
const newQueue = () => new TimesheetQueue(memoryStore());

let online = true;
function setOnline(value: boolean) {
  online = value;
  act(() => void window.dispatchEvent(new Event(value ? 'online' : 'offline')));
}
/** Máy chủ giả: đang "mất mạng" thì mọi lệnh gọi hỏng như trình duyệt thật (TypeError). */
function server(routes: Record<string, unknown>) {
  const wrapped: Record<string, unknown> = {};
  for (const [key, route] of Object.entries(routes)) {
    wrapped[key] = (init: RequestInit | undefined, url: string) => {
      if (!online) throw new TypeError('Failed to fetch');
      return typeof route === 'function' ? route(init, url) : { body: route };
    };
  }
  return mockServer(wrapped);
}
const bodyOf = (call: { body?: unknown }) => JSON.parse(String(call.body));
const posts = (s: ReturnType<typeof mockServer>) => s.calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url}`);

const content = (change: Partial<TimesheetContent> = {}): TimesheetContent => ({
  ...emptyTimesheetContent(),
  congNhan: [workerEntryOf({ id: 'w1', ma: 'CN-01', hoTen: 'Nguyễn Văn Giả' }, 480)],
  phanBo: [{ hangMucId: 'h1', dongBoqKey: '', congViecTienDoId: '', moTa: 'Buộc thép', congNhanIds: ['w1'], phutThuong: 480, phutLamThem: 0 }],
  ...change,
});
function draft(change: Partial<TimesheetDraft> = {}): TimesheetDraft {
  return {
    khoaDongBo: 'khoa-cham-cong-01', nguoiLapId: 'u1', duAnId: 'p1', ngay: '2026-11-20', ca: 'CA_NGAY', toDoiId: 'c1', tenToDoi: 'TO-01 – Tổ sắt giả lập', noiDung: content(), trangThai: 'CHO_GUI', guiDuyet: false, theId: null,
    daGhiNoiDung: false, dinhChinhChoId: null, lyDoDinhChinh: '', theTrungId: null, loi: null, capNhatLuc: '2026-11-20T10:00:00.000Z', ...change,
  };
}

const SHEET: SheetDetail = {
  id: 's1', duAnId: 'p1', ngay: '2026-11-20', ca: 'CA_NGAY', toDoiId: 'c1', tenToDoi: 'Tổ sắt giả lập', trangThai: 'CHO_DUYET', nguoiLapId: 'u1', nguoiLap: 'Kỹ thuật giả lập', nguoiDuyet: null, duyetLuc: null, nguoiTuChoi: null, lyDoTuChoi: null,
  dinhChinhChoId: null, lyDoDinhChinh: null, conHieuLuc: true, dinhChinhBoi: [], ghiChu: null, khoaDongBo: 'khoa-may-chu', phutMotCong: 480,
  congNhan: [
    { congNhanId: 'w1', ma: 'CN-01', hoTen: 'Nguyễn Văn Giả', nghe: 'Thợ sắt', coMat: 'CO_MAT', gioVao: null, gioRa: null, phutThuong: 480, phutLamThem: 60, ghiChu: null, congThuong: '1.0000', congLamThem: '0.1250' },
    { congNhanId: 'w2', ma: 'CN-02', hoTen: 'Trần Thị Giả', nghe: 'Thợ sắt', coMat: 'CO_MAT', gioVao: null, gioRa: null, phutThuong: 480, phutLamThem: 0, ghiChu: null, congThuong: '1.0000', congLamThem: '0.0000' },
  ],
  phanBo: [
    { congNhanId: 'w1', hoTen: 'Nguyễn Văn Giả', hangMucId: 'h1', dongBoqKey: null, congViecTienDoId: null, moTa: 'Buộc thép', phutThuong: 480, phutLamThem: 60 },
    { congNhanId: 'w2', hoTen: 'Trần Thị Giả', hangMucId: 'h1', dongBoqKey: null, congViecTienDoId: null, moTa: 'Buộc thép', phutThuong: 480, phutLamThem: 0 },
  ],
  khoiLuong: [{ hangMucId: 'h1', dongBoqKey: null, congViecTienDoId: null, moTa: null, khoiLuong: '1.2500', donVi: 'tấn' }],
  loi: [], canhBao: ['Hạng mục T1 – Trụ T1 đang có lệnh dừng thi công (PL-08)'], gioLamThem: { coNguong: false, thongBao: 'Chưa có ngưỡng giờ làm thêm — chờ pháp chế nhập (PL-52, CHUA-DOI-CHIEU).' }, kiemTraPhapLy: [],
};

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  online = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M13-3: hàm thuần, đường dẫn, menu', () => {
  it('giờ: phút ↔ chữ giờ dấu phẩy, bước 0,5 giờ không âm không quá 24 giờ; ô giờ sai dạng báo lỗi tiếng Việt', () => {
    expect([hoursText(480), hoursText(510), hoursText(495), hoursText(-30)]).toEqual(['8', '8,5', '8,25', '-0,5']);
    expect([parseHours('8,5', 'Giờ'), parseHours(' ', 'Giờ'), parseHours('8.25', 'Giờ')]).toEqual([510, 0, 495]);
    expect(() => parseHours('tám', 'Giờ thường')).toThrow('Giờ thường: ghi số giờ, ví dụ 8 hoặc 8,5.');
    expect([stepMinutes(0, -30), stepMinutes(480, 30), stepMinutes(1440, 30)]).toEqual([0, 510, 1440]);
    expect([workdayText('1.0000'), workdayText('0.9375'), workdayText(null)]).toEqual(['1', '0,9375', '']);
  });

  it('có mặt/vắng một chạm: vắng thì giờ về 0 (máy chủ chặn vắng mà có giờ), có mặt lại thì đủ một công', () => {
    const present = workerEntryOf({ id: 'w1', ma: 'CN-01', hoTen: 'A' }, 480);
    const absent = toggleAttendance({ ...present, phutLamThem: 60 }, 480);
    expect(absent).toMatchObject({ coMat: 'VANG_KHONG_PHEP', phutThuong: 0, phutLamThem: 0 });
    expect(toggleAttendance(absent, 480)).toMatchObject({ coMat: 'CO_MAT', phutThuong: 480 });
  });

  it('giờ chưa phân bổ của từng người (dương: còn thiếu, âm: quá); dòng phân bổ mới lấy cả tổ có mặt và giờ còn lại chung', () => {
    const c = content({ congNhan: [workerEntryOf({ id: 'w1', ma: null, hoTen: 'A' }, 480), { ...workerEntryOf({ id: 'w2', ma: null, hoTen: 'B' }, 480), phutLamThem: 60 }, toggleAttendance(workerEntryOf({ id: 'w3', ma: null, hoTen: 'C' }, 480), 480)] });
    expect(unallocated(c)).toEqual([
      { congNhanId: 'w1', hoTen: 'A', phutThuong: 0, phutLamThem: 0 },
      { congNhanId: 'w2', hoTen: 'B', phutThuong: 480, phutLamThem: 60 },
    ]);
    expect(newAllocation(c)).toMatchObject({ congNhanIds: ['w1', 'w2'], phutThuong: 0 }); // A còn 0, B còn 480: không chung
    expect(newAllocation({ ...c, phanBo: [] })).toMatchObject({ congNhanIds: ['w1', 'w2'], phutThuong: 480 });
  });

  it('dữ liệu gửi máy chủ: dòng phân bổ tách theo từng người, khối lượng dùng dấu chấm; thiếu dòng công việc, thiếu người, thiếu giờ thì báo lỗi', () => {
    const c = content({ phanBo: [{ hangMucId: 'h1', dongBoqKey: 'b1', congViecTienDoId: '', moTa: ' ', congNhanIds: ['w1', 'w2'], phutThuong: 240, phutLamThem: 30 }], khoiLuong: [{ hangMucId: '', dongBoqKey: 'b1', moTa: '', khoiLuong: '1,25', donVi: 'tấn' }], ghiChu: ' Mưa chiều ' });
    expect(toTimesheetPayload(c)).toMatchObject({
      ghiChu: 'Mưa chiều',
      congNhan: [{ congNhanId: 'w1', coMat: 'CO_MAT', phutThuong: 480, phutLamThem: 0, gioVao: null }],
      phanBo: [
        { congNhanId: 'w1', hangMucId: 'h1', dongBoqKey: 'b1', congViecTienDoId: null, moTa: null, phutThuong: 240, phutLamThem: 30 },
        { congNhanId: 'w2', hangMucId: 'h1', dongBoqKey: 'b1', phutThuong: 240, phutLamThem: 30 },
      ],
      khoiLuong: [{ dongBoqKey: 'b1', khoiLuong: '1.25', donVi: 'tấn' }],
    });
    expect(() => toTimesheetPayload(emptyTimesheetContent())).toThrow(/chưa có công nhân/);
    expect(() => toTimesheetPayload(content({ phanBo: [{ ...c.phanBo[0], hangMucId: '', dongBoqKey: '' }] }))).toThrow('Dòng phân bổ 1: chọn hạng mục hoặc dòng BOQ.');
    expect(() => toTimesheetPayload(content({ phanBo: [{ ...c.phanBo[0], congNhanIds: [] }] }))).toThrow('Dòng phân bổ 1: chọn ít nhất một người.');
    expect(() => toTimesheetPayload(content({ phanBo: [{ ...c.phanBo[0], phutThuong: 0, phutLamThem: 0 }] }))).toThrow('Dòng phân bổ 1: chưa có giờ.');
    expect(() => toTimesheetPayload(content({ khoiLuong: [{ hangMucId: 'h1', dongBoqKey: '', moTa: '', khoiLuong: '', donVi: '' }] }))).toThrow('Dòng khối lượng 1: chưa ghi khối lượng.');
  });

  it('thẻ trên máy chủ → form: dòng phân bổ cùng dòng công việc, cùng giờ gộp lại một dòng', () => {
    const c = contentFromSheet(SHEET);
    expect(c.phanBo).toEqual([
      { hangMucId: 'h1', dongBoqKey: '', congViecTienDoId: '', moTa: 'Buộc thép', congNhanIds: ['w1'], phutThuong: 480, phutLamThem: 60 },
      { hangMucId: 'h1', dongBoqKey: '', congViecTienDoId: '', moTa: 'Buộc thép', congNhanIds: ['w2'], phutThuong: 480, phutLamThem: 0 },
    ]);
    expect(c.khoiLuong).toEqual([{ hangMucId: 'h1', dongBoqKey: '', moTa: '', khoiLuong: '1,25', donVi: 'tấn' }]);
    expect(contentFromSheet({ ...SHEET, phanBo: SHEET.phanBo.map((l) => ({ ...l, phutLamThem: 0 })) }).phanBo).toEqual([{ hangMucId: 'h1', dongBoqKey: '', congViecTienDoId: '', moTa: 'Buộc thép', congNhanIds: ['w1', 'w2'], phutThuong: 480, phutLamThem: 0 }]);
  });

  it('đường dẫn, menu theo quyền, dòng nhắc CHAM_CONG mở đúng thẻ; đội trưởng chỉ thấy tổ mình là tổ trưởng', () => {
    expect(parseRoute('#/du-an/p1/cham-cong')).toEqual({ page: 'cham-cong-du-an', id: 'p1', tab: 'the' });
    expect(parseRoute('#/du-an/p1/cham-cong/bang-cong')).toEqual({ page: 'cham-cong-du-an', id: 'p1', tab: 'bang-cong' });
    expect(parseRoute('#/du-an/p1/cham-cong/lap/khoa-1')).toEqual({ page: 'lap-cham-cong', id: 'p1', key: 'khoa-1' });
    expect(parseRoute('#/du-an/p1/cham-cong/lap')).toEqual({ page: 'lap-cham-cong', id: 'p1', key: null });
    expect(parseRoute('#/cham-cong/s1')).toEqual({ page: 'cham-cong', id: 's1' });
    expect(parseRoute('#/cham-cong/s1/dinh-chinh')).toEqual({ page: 'dinh-chinh-cham-cong', id: 's1' });
    expect(isTimesheetTab('theo-cong-viec')).toBe(true);
    expect(projectOfRoute({ page: 'lap-cham-cong', id: 'p1', key: null })).toBe('p1');
    const item = MENU.flatMap((g) => g.items).find((i) => i.id === 'cham-cong')!;
    expect(item.path('p1')).toBe('du-an/p1/cham-cong');
    const has = (me: typeof ENGINEER) => visibleMenu(me).some((g) => g.items.some((i) => i.id === 'cham-cong'));
    expect([has(ENGINEER), has(CHIEF), has(FOREMAN), has(KEEPER)]).toEqual([true, true, true, false]);
    expect(sourcePath('CHAM_CONG', 's1', 'p1')).toBe('cham-cong/s1');
    expect(crewsFor(FOREMAN, CREWS, 'p1').map((c) => c.id)).toEqual(['c1']);
    expect(crewsFor(ENGINEER, CREWS, 'p1').map((c) => c.id)).toEqual(['c1', 'c2']);
  });
});

describe('M13-3: lập thẻ trên điện thoại, lưu trong máy khi mất mạng (bài bắt buộc 4)', () => {
  it('nháp và danh mục còn trong máy khi mất mạng; bấm lưu thì ở lại máy; có mạng tự gửi và gửi duyệt; hàng đợi trống sau khi gửi', async () => {
    const queue = newQueue();
    const s = server({
      '/api/toi': ENGINEER,
      ...LISTS,
      'POST /api/du-an/p1/cham-cong': (init: RequestInit) => ({ body: { id: 's9', trangThai: 'NHAP', daCo: false, khoaDongBo: bodyOf(init).khoaDongBo } }),
      'POST /api/cham-cong/s9/gui-duyet': { id: 's9', trangThai: 'CHO_DUYET' },
    });
    // Lần đầu mở form khi có mạng: danh mục (tổ, công nhân của tổ, hạng mục, BOQ) được giữ một bản trong máy.
    const first = render(<TimesheetEditPage projectId="p1" syncKey="khoa-truoc" queue={queue} />);
    await screen.findByRole('option', { name: 'TO-01 – Tổ sắt giả lập' });
    fireEvent.change(await screen.findByLabelText('Tổ đội'), { target: { value: 'c1' } });
    expect(await screen.findByRole('group', { name: 'Nguyễn Văn Giả' })).toBeInTheDocument();
    first.unmount();

    // Mất mạng, mở thẻ mới: vẫn chọn được tổ, công nhân điền sẵn từ bản trong máy.
    setOnline(false);
    render(<TimesheetEditPage projectId="p1" syncKey="khoa-offline-01" queue={queue} />);
    expect(await screen.findByText(/Đang mất mạng\. Thẻ lưu trong máy/)).toBeInTheDocument();
    await screen.findByRole('option', { name: 'TO-01 – Tổ sắt giả lập' });
    fireEvent.change(await screen.findByLabelText('Tổ đội'), { target: { value: 'c1' } });
    const a = await screen.findByRole('group', { name: 'Nguyễn Văn Giả' });
    const b = screen.getByRole('group', { name: 'Trần Thị Giả' });
    // B vắng (một chạm); A thêm 1 giờ làm thêm (hai lần 0,5 giờ).
    fireEvent.click(within(b).getByRole('button', { name: 'Có mặt' }));
    expect(within(b).getByLabelText('Lý do vắng')).toBeInTheDocument();
    fireEvent.click(within(a).getByRole('button', { name: 'Tăng giờ làm thêm 0,5 giờ' }));
    fireEvent.click(within(a).getByRole('button', { name: 'Tăng giờ làm thêm 0,5 giờ' }));
    expect(within(a).getByLabelText('Giờ làm thêm: 1 giờ')).toBeInTheDocument();
    // Chưa phân bổ: hiện giờ còn thiếu (đỏ).
    expect(screen.getByRole('list', { name: 'Giờ chưa phân bổ' })).toHaveTextContent('Nguyễn Văn Giả: còn 8 giờ thường, 1 giờ làm thêm chưa phân bổ');

    fireEvent.click(screen.getByRole('button', { name: 'Thêm dòng phân bổ' }));
    const row = screen.getByRole('group', { name: 'Phân bổ 1' });
    fireEvent.change(within(row).getByLabelText('Hạng mục'), { target: { value: 'h1' } });
    fireEvent.change(within(row).getByLabelText('Dòng BOQ'), { target: { value: 'b1' } });
    expect(within(row).getByLabelText('Giờ thường mỗi người: 8 giờ')).toBeInTheDocument(); // giờ còn lại chung của người có mặt
    fireEvent.click(within(row).getByRole('button', { name: 'Tăng giờ làm thêm mỗi người 0,5 giờ' }));
    fireEvent.click(within(row).getByRole('button', { name: 'Tăng giờ làm thêm mỗi người 0,5 giờ' }));
    expect(screen.getByRole('list', { name: 'Giờ chưa phân bổ' })).toHaveTextContent('Nguyễn Văn Giả: đã phân bổ đủ');
    // Mỗi thay đổi đã nằm trong máy trước khi bấm lưu.
    expect(queue.get('khoa-offline-01')).toMatchObject({ trangThai: 'TRONG_MAY', nguoiLapId: 'u1', toDoiId: 'c1' });

    fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi duyệt' }));
    expect(await screen.findByText(/Đã lưu trong máy\. Chưa gửi được lên máy chủ; phần mềm sẽ tự gửi và gửi duyệt khi có mạng\./)).toBeInTheDocument();
    expect(queue.get('khoa-offline-01')).toMatchObject({ trangThai: 'CHO_GUI', guiDuyet: true, theId: null });

    // Có mạng trở lại: tự gửi, không cần bấm gì.
    const results: unknown[] = [];
    const stop = startAutoSync(queue, 'u1', (o) => results.push(...o));
    setOnline(true);
    await waitFor(() => expect(results).toEqual([{ khoaDongBo: 'khoa-offline-01', ketQua: 'DA_GUI', theId: 's9' }]));
    stop();
    const created = s.calls.filter((c) => c.method === 'POST' && c.url === '/api/du-an/p1/cham-cong').at(-1)!;
    expect(bodyOf(created)).toMatchObject({
      khoaDongBo: 'khoa-offline-01', ngay: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), ca: 'CA_NGAY', toDoiId: 'c1',
      congNhan: [{ congNhanId: 'w1', coMat: 'CO_MAT', phutThuong: 480, phutLamThem: 60 }, { congNhanId: 'w2', coMat: 'VANG_KHONG_PHEP', phutThuong: 0, phutLamThem: 0 }],
      phanBo: [{ congNhanId: 'w1', hangMucId: 'h1', dongBoqKey: 'b1', phutThuong: 480, phutLamThem: 60 }],
    });
    expect(posts(s)).toEqual(['POST /api/du-an/p1/cham-cong', 'POST /api/du-an/p1/cham-cong', 'POST /api/cham-cong/s9/gui-duyet']); // lần đầu lúc mất mạng không tới máy chủ
    // Còn lại đúng thẻ đang soạn dở lúc đầu (chưa bấm lưu thì không tự gửi).
    expect(queue.list('u1').map((d) => [d.khoaDongBo, d.trangThai])).toEqual([['khoa-truoc', 'TRONG_MAY']]);
  });

  it('mất mạng ngay sau khi máy chủ đã nhận: gửi lại cùng khóa đồng bộ, không tạo thẻ thứ hai; nháp của người khác không bị gửi', async () => {
    const queue = newQueue();
    queue.save(draft());
    queue.save(draft({ khoaDongBo: 'khoa-nguoi-khac', nguoiLapId: 'u9' }));
    const onServer = new Map<string, string>();
    let dropReply = true;
    const s = server({
      'POST /api/du-an/p1/cham-cong': (init: RequestInit) => {
        const key = bodyOf(init).khoaDongBo as string;
        const existed = onServer.has(key);
        if (!existed) onServer.set(key, `s${onServer.size + 1}`);
        if (dropReply) {
          dropReply = false;
          throw new TypeError('Failed to fetch');
        }
        return { body: { id: onServer.get(key), trangThai: 'NHAP', daCo: existed } };
      },
      'PUT /api/cham-cong/s1': { id: 's1', trangThai: 'NHAP' },
    });
    expect(await queue.sync('u1')).toEqual([{ khoaDongBo: 'khoa-cham-cong-01', ketQua: 'CHO_MANG' }]);
    expect(await queue.sync('u1')).toEqual([{ khoaDongBo: 'khoa-cham-cong-01', ketQua: 'DA_GUI', theId: 's1' }]);
    expect(onServer.size).toBe(1);
    expect(posts(s)).toEqual(['POST /api/du-an/p1/cham-cong', 'POST /api/du-an/p1/cham-cong', 'PUT /api/cham-cong/s1']);
    expect(queue.get('khoa-nguoi-khac')).not.toBeNull();
  });

  it('xung đột (tổ đã có thẻ cho ngày, ca đó): giữ cả hai bản; chọn giữ bản trong máy thì ghi vào thẻ đã có, chọn bản máy chủ thì bỏ bản trong máy', async () => {
    const queue = newQueue();
    queue.save(draft());
    queue.save(draft({ khoaDongBo: 'khoa-cham-cong-02', ca: 'CA_DEM' }));
    const s = server({
      'POST /api/du-an/p1/cham-cong': () => ({ status: 409, body: { message: 'Tổ này đã có thẻ chấm công cho ngày và ca này. Hãy mở thẻ đã có để sửa hoặc đính chính.', theDaCoId: 's-cu' } }),
      'PUT /api/cham-cong/s-cu': { id: 's-cu', trangThai: 'NHAP' },
    });
    render(<SyncPanel projectId="p1" ownerId="u1" queue={queue} />);
    const cards = await screen.findAllByText(/Phần mềm giữ cả hai bản, bạn chọn bản cần giữ/);
    expect(cards).toHaveLength(2);
    expect(queue.get('khoa-cham-cong-01')).toMatchObject({ trangThai: 'XUNG_DOT', theTrungId: 's-cu' });
    const first = cards[0].closest('li')!;
    expect(within(first).getByRole('link', { name: 'xem bản trên máy chủ' })).toHaveAttribute('href', '#/cham-cong/s-cu');
    expect(posts(s).filter((c) => c.startsWith('PUT'))).toEqual([]);

    fireEvent.click(within(first).getByRole('button', { name: 'Giữ bản trong máy' }));
    await waitFor(() => expect(queue.list('u1')).toHaveLength(1));
    expect(bodyOf(s.calls.find((c) => c.method === 'PUT')!).phanBo[0]).toMatchObject({ congNhanId: 'w1', hangMucId: 'h1', phutThuong: 480 });
    fireEvent.click(screen.getByRole('button', { name: 'Giữ bản trên máy chủ' }));
    await waitFor(() => expect(queue.list('u1')).toEqual([]));
  });

  it('máy chủ từ chối gửi duyệt (phân bổ lệch): nháp ở lại máy kèm lời báo theo dòng, nội dung đã ghi không gửi lại', async () => {
    const queue = newQueue();
    queue.save(draft({ guiDuyet: true }));
    const s = server({
      'POST /api/du-an/p1/cham-cong': { id: 's5', trangThai: 'NHAP', daCo: false },
      'POST /api/cham-cong/s5/gui-duyet': () => ({ status: 400, body: { message: 'Thẻ chấm công còn lỗi, chưa gửi duyệt được.', chiTiet: ['Nguyễn Văn Giả: đã phân bổ 7 giờ thường cho các dòng công việc, khác 8 giờ thường đã chấm.'] } }),
    });
    const [outcome] = await queue.sync('u1');
    expect(outcome).toMatchObject({ ketQua: 'LOI', thongBao: expect.stringContaining('Nguyễn Văn Giả: đã phân bổ 7 giờ thường') });
    expect(queue.get('khoa-cham-cong-01')).toMatchObject({ trangThai: 'LOI', theId: 's5', daGhiNoiDung: true });
    expect(posts(s)).toEqual(['POST /api/du-an/p1/cham-cong', 'POST /api/cham-cong/s5/gui-duyet']);
  });
});

describe('M13-3: danh sách, chi tiết, đính chính trên web', () => {
  const LIST = [
    { id: 's1', ngay: '2026-11-20', ca: 'CA_NGAY', toDoiId: 'c1', tenToDoi: 'Tổ sắt giả lập', trangThai: 'CHO_DUYET', nguoiLapId: 'u1', nguoiLap: 'Kỹ thuật giả lập', soCongNhan: 2, tongPhutThuong: 960, tongPhutLamThem: 60, laDinhChinh: false, conHieuLuc: true },
    { id: 's2', ngay: '2026-11-20', ca: 'CA_NGAY', toDoiId: 'c2', tenToDoi: 'Tổ bê tông giả lập', trangThai: 'CHO_DUYET', nguoiLapId: 'u1', nguoiLap: 'Kỹ thuật giả lập', soCongNhan: 1, tongPhutThuong: 480, tongPhutLamThem: 0, laDinhChinh: false, conHieuLuc: true },
    { id: 's3', ngay: '2026-11-19', ca: 'CA_NGAY', toDoiId: 'c1', tenToDoi: 'Tổ sắt giả lập', trangThai: 'CHO_DUYET', nguoiLapId: 'u2', nguoiLap: 'Chỉ huy trưởng giả lập', soCongNhan: 1, tongPhutThuong: 480, tongPhutLamThem: 0, laDinhChinh: false, conHieuLuc: true },
  ];

  it('duyệt nhiều thẻ: chỉ thẻ chờ duyệt của người khác có ô chọn (người lập không tự duyệt); thẻ lỗi báo riêng, thẻ khác vẫn duyệt; lọc theo trạng thái gửi lên máy chủ', async () => {
    const s = mockServer({
      '/api/du-an/p1/cham-cong': LIST,
      '/api/to-doi': CREWS,
      'POST /api/du-an/p1/cham-cong/duyet-nhieu': { soDaDuyet: 1, ketQua: [{ id: 's1', daDuyet: true, loi: null }, { id: 's2', daDuyet: false, loi: 'Thẻ chấm công còn lỗi, chưa duyệt được. Trần Thị Giả: trùng ca.' }] },
    });
    render(<SheetList projectId="p1" canApprove meId="u2" />);
    await screen.findByRole('table', { name: 'Danh sách thẻ chấm công' });
    expect(screen.getAllByRole('checkbox')).toHaveLength(2); // s3 do chính người duyệt lập: không chọn được
    fireEvent.click(screen.getByLabelText('Chọn thẻ Tổ sắt giả lập ngày 20/11/2026'));
    fireEvent.click(screen.getByLabelText('Chọn thẻ Tổ bê tông giả lập ngày 20/11/2026'));
    fireEvent.click(screen.getByRole('button', { name: 'Duyệt các thẻ đã chọn (2)' }));
    expect(await screen.findByText('Đã duyệt 1/2 thẻ')).toBeInTheDocument();
    expect(screen.getByText(/Tổ bê tông giả lập ngày 20\/11\/2026: Thẻ chấm công còn lỗi/)).toBeInTheDocument();
    expect(bodyOf(s.calls.find((c) => c.method === 'POST')!)).toEqual({ ids: ['s1', 's2'] });
    fireEvent.change(screen.getByLabelText('Trạng thái'), { target: { value: 'DA_DUYET' } });
    await waitFor(() => expect(s.calls.some((c) => c.url === '/api/du-an/p1/cham-cong?trangThai=DA_DUYET')).toBe(true));
  });

  it('chi tiết: cảnh báo của máy chủ, PL-52 "chưa có ngưỡng"; người lập không có nút duyệt; người duyệt từ chối phải ghi lý do', async () => {
    const s = mockServer({ '/api/toi': CHIEF, '/api/cham-cong/s1': SHEET, 'POST /api/cham-cong/s1/tu-choi': { ...SHEET, trangThai: 'TU_CHOI', lyDoTuChoi: 'Thiếu giờ vào ra' } });
    render(<TimesheetDetailPage id="s1" />);
    expect(await screen.findByText('Hạng mục T1 – Trụ T1 đang có lệnh dừng thi công (PL-08)')).toBeInTheDocument();
    expect(screen.getByText(/Giờ làm thêm \(PL-52\): chưa có ngưỡng\./)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Duyệt' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Từ chối' }));
    expect(await screen.findByText('Phải ghi lý do từ chối.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Lý do từ chối'), { target: { value: 'Thiếu giờ vào ra' } });
    fireEvent.click(screen.getByRole('button', { name: 'Từ chối' }));
    await waitFor(() => expect(bodyOf(s.calls.find((c) => c.method === 'POST')!)).toEqual({ lyDo: 'Thiếu giờ vào ra' }));
  });

  it('người lập xem thẻ chờ duyệt của mình: không có nút duyệt, có dòng "không tự duyệt"; thẻ nháp có nút sửa (chép về máy cùng khóa đồng bộ) và gửi duyệt', async () => {
    mockServer({ '/api/toi': ENGINEER, '/api/cham-cong/s1': SHEET });
    const view = render(<TimesheetDetailPage id="s1" />);
    expect(await screen.findByText('Bạn là người lập nên không tự duyệt thẻ này.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Duyệt' })).toBeNull();
    view.unmount();
    vi.unstubAllGlobals();
    const queue = newQueue();
    mockServer({ '/api/toi': ENGINEER, '/api/cham-cong/s1': { ...SHEET, trangThai: 'NHAP' } });
    render(<TimesheetDetailPage id="s1" queue={queue} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa thẻ' }));
    expect(queue.get('khoa-may-chu')).toMatchObject({ theId: 's1', toDoiId: 'c1', daGhiNoiDung: true, nguoiLapId: 'u1' });
    expect(window.location.hash).toBe('#/du-an/p1/cham-cong/lap/khoa-may-chu');
    expect(screen.getByRole('button', { name: 'Gửi duyệt' })).toBeInTheDocument();
  });

  it('đính chính thẻ đã duyệt: nội dung chép sẵn, phải ghi lý do; gửi lên là thẻ mới qua hàng đợi (khóa đồng bộ mới)', async () => {
    const queue = newQueue();
    const approved = { ...SHEET, trangThai: 'DA_DUYET', nguoiDuyet: 'Chỉ huy trưởng giả lập' };
    const s = server({ '/api/toi': ENGINEER, ...LISTS, '/api/cham-cong/s1': approved, 'POST /api/cham-cong/s1/dinh-chinh': { id: 's1b', trangThai: 'CHO_DUYET', daCo: false } });
    render(<TimesheetCorrectionPage id="s1" queue={queue} />);
    const a = await screen.findByRole('group', { name: 'Nguyễn Văn Giả' });
    expect(screen.getByLabelText('Tổ đội')).toBeDisabled();
    fireEvent.click(within(a).getByRole('button', { name: 'Giảm giờ làm thêm 0,5 giờ' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi bản đính chính' }));
    expect(await screen.findByText('Phải ghi lý do đính chính.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Lý do đính chính'), { target: { value: 'Chấm thừa nửa giờ làm thêm' } });
    // Phân bổ đang lệch 0,5 giờ: sửa dòng phân bổ của A rồi gửi.
    const row = screen.getByRole('group', { name: 'Phân bổ 1' });
    fireEvent.click(within(row).getByRole('button', { name: 'Giảm giờ làm thêm mỗi người 0,5 giờ' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi bản đính chính' }));
    await waitFor(() => expect(window.location.hash).toBe('#/cham-cong/s1b'));
    const sent = bodyOf(s.calls.find((c) => c.method === 'POST')!);
    expect(sent).toMatchObject({ lyDo: 'Chấm thừa nửa giờ làm thêm', congNhan: [{ congNhanId: 'w1', phutLamThem: 30 }, { congNhanId: 'w2' }] });
    expect(sent.khoaDongBo).not.toBe('khoa-may-chu');
    expect(queue.list('u1')).toEqual([]);
  });
});

describe('M13-3: bảng công tháng, xuất Excel', () => {
  const REPORT = {
    duAn: 'DA-GL-01 – Dự án cầu giả lập', thang: '2026-11', ngay: Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`), soThe: 3,
    congNhan: [
      { congNhanId: 'w1', ma: 'CN-01', hoTen: 'Nguyễn Văn Giả', toDoiId: 'c1', tenToDoi: 'Tổ sắt giả lập', theoNgay: { '2026-11-02': '1.0000', '2026-11-03': '0.5000' }, tongCong: '1.5000', tongCongLamThem: '0.2500', tongPhutThuong: 720, tongPhutLamThem: 120, vuotPL52: ['2 giờ làm thêm trong tháng, vượt ngưỡng 1 giờ'] },
      { congNhanId: 'w2', ma: 'CN-02', hoTen: 'Trần Thị Giả', toDoiId: 'c1', tenToDoi: 'Tổ sắt giả lập', theoNgay: { '2026-11-02': '1.0000' }, tongCong: '1.0000', tongCongLamThem: '0.0000', tongPhutThuong: 480, tongPhutLamThem: 0, vuotPL52: [] },
    ],
    theoDongCongViec: [{ hangMucId: 'h1', hangMuc: 'T1 – Trụ T1', dongBoqKey: 'b1', dongBoq: 'AF.61 – Cốt thép trụ', congViecTienDoId: null, congViecTienDo: null, moTa: 'Buộc thép', phutThuong: 1200, phutLamThem: 120, cong: '2.7500' }],
    tong: { cong: '2.5000', congLamThem: '0.2500', phutLamThem: 120, congTheoDong: '2.7500' },
    gioLamThem: { coNguong: true, thongBao: null, soNguoiVuot: 1 },
    gioMay: 'Giờ máy theo dòng công việc có khi thẻ chấm công có giờ máy (việc M13-4).',
  };

  it('theo người: nhóm theo tổ, ô là công theo ngày, tổng công, giờ làm thêm, cảnh báo PL-52 (chỉ cảnh báo); xuất Excel đúng tháng và kiểu', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:gia-lap'), revokeObjectURL: vi.fn() }));
    const s = mockServer({ '/api/du-an/p1/cham-cong/bang-cong': REPORT, '/api/du-an/p1/cham-cong/bang-cong/xuat-excel': {} });
    render(<MonthTab projectId="p1" kind="nguoi" />);
    const table = await screen.findByRole('table', { name: /Bảng công tháng .* theo người/ });
    expect(within(table).getByRole('rowheader', { name: 'Tổ sắt giả lập' })).toBeInTheDocument();
    const rowA = within(table).getAllByRole('row').find((r) => r.textContent?.startsWith('Nguyễn Văn Giả'))!;
    const cells = within(rowA).getAllByRole('cell').map((c) => c.textContent);
    expect(cells.slice(0, 3)).toEqual(['', '1', '0,5']);
    expect(cells.slice(-2)).toEqual(['1,5', '2']);
    expect(rowA).toHaveTextContent('PL-52 2 giờ làm thêm trong tháng, vượt ngưỡng 1 giờ (chỉ cảnh báo)');
    expect(screen.getByText('Vượt giờ làm thêm (PL-52)').parentElement).toHaveTextContent('Vượt giờ làm thêm (PL-52)1');
    expect(screen.queryByText(/đơn giá/i)).toHaveTextContent('Chỉ tính thẻ đã duyệt còn hiệu lực. Bảng không có đơn giá, tiền công.');
    fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));
    await waitFor(() => expect(s.calls.some((c) => c.url.startsWith('/api/du-an/p1/cham-cong/bang-cong/xuat-excel?thang=') && c.url.endsWith('&kieu=nguoi'))).toBe(true));
  });

  it('theo dòng công việc: giờ thường, làm thêm, công theo hạng mục và dòng BOQ; chưa có ngưỡng PL-52 thì ghi rõ', async () => {
    mockServer({ '/api/du-an/p1/cham-cong/bang-cong': { ...REPORT, gioLamThem: { coNguong: false, thongBao: 'Chưa có ngưỡng giờ làm thêm — chờ pháp chế nhập (PL-52, CHUA-DOI-CHIEU).', soNguoiVuot: 0 } } });
    render(<MonthTab projectId="p1" kind="cong-viec" />);
    const table = await screen.findByRole('table', { name: /theo dòng công việc/ });
    expect(within(table).getByText('AF.61 – Cốt thép trụ').closest('tr')).toHaveTextContent('T1 – Trụ T1AF.61 – Cốt thép trụ—Buộc thép2022,75');
    expect(screen.getByText(/Chưa có ngưỡng giờ làm thêm/)).toBeInTheDocument();
    expect(screen.getByText('chưa có ngưỡng')).toBeInTheDocument();
  });
});

describe('M13-4b: khối "Máy" trên thẻ chấm công', () => {
  const MACHINES = [
    { id: 'm1', ma: 'MAY-01', ten: 'Máy đào giả lập', loaiMay: 'Máy đào', cachDo: 'GIO_MAY', trangThai: 'HONG', dieuKienSuDung: { duDieuKienSuDung: false, nhan: 'Không đủ điều kiện sử dụng', lyDo: ['Kiểm định hết hạn.'] } },
    { id: 'm2', ma: 'MAY-02', ten: 'Trạm phát điện giả lập', loaiMay: 'Trạm phát điện', cachDo: 'CA', trangThai: 'SAN_SANG', dieuKienSuDung: null },
    { id: 'm3', ma: 'MAY-03', ten: 'Máy lu đã trả giả lập', loaiMay: 'Máy lu', cachDo: 'GIO_MAY', trangThai: 'DA_TRA', dieuKienSuDung: null },
  ];
  const machine = (change: object = {}) => ({ mayId: 'm1', nguoiVanHanhId: 'w1', hangMucId: 'h1', dongBoqKey: '', congViecTienDoId: '', moTa: '', dongHoDau: '1000', dongHoCuoi: '1008,5', phutChay: 480, phutCho: 0, lyDoCho: '', ...change });

  it('dữ liệu gửi máy chủ: đồng hồ dùng dấu chấm, giờ chờ kèm lý do; thiếu máy, thiếu giờ, giờ chờ không lý do thì báo lỗi; nháp cũ không có máy vẫn gửi được', () => {
    expect(toTimesheetPayload(content({ may: [machine(), machine({ mayId: 'm2', nguoiVanHanhId: '', dongHoDau: '', dongHoCuoi: '', phutChay: 0, phutCho: 240, lyDoCho: ' Chờ vật tư ' })] })).may).toEqual([
      { mayId: 'm1', nguoiVanHanhId: 'w1', hangMucId: 'h1', dongBoqKey: null, congViecTienDoId: null, moTa: null, dongHoDau: '1000', dongHoCuoi: '1008.5', phutChay: 480, phutCho: 0, lyDoCho: null },
      { mayId: 'm2', nguoiVanHanhId: null, hangMucId: 'h1', dongBoqKey: null, congViecTienDoId: null, moTa: null, dongHoDau: null, dongHoCuoi: null, phutChay: 0, phutCho: 240, lyDoCho: 'Chờ vật tư' },
    ]);
    expect(() => toTimesheetPayload(content({ may: [machine({ mayId: '' })] }))).toThrow('Dòng máy 1: chọn máy.');
    expect(() => toTimesheetPayload(content({ may: [machine({ phutChay: 0 })] }))).toThrow('Dòng máy 1: chưa có giờ chạy hoặc giờ chờ.');
    expect(() => toTimesheetPayload(content({ may: [machine({ phutCho: 30 })] }))).toThrow('Dòng máy 1: có giờ chờ thì phải chọn lý do chờ.');
    expect(() => toTimesheetPayload(content({ may: [machine({ dongHoCuoi: '1.008,5' })] }))).not.toThrow();
    expect(() => toTimesheetPayload(content({ may: [machine({ dongHoCuoi: 'tám' })] }))).toThrow(/Đồng hồ cuối ca dòng máy 1/);
    expect(toTimesheetPayload({ ...content(), may: undefined }).may).toEqual([]);
    const sheet = { ...SHEET, may: [{ mayId: 'm1', maMay: 'MAY-01', tenMay: 'Máy đào giả lập', cachDo: 'GIO_MAY', nguoiVanHanhId: 'w1', nguoiVanHanh: 'Nguyễn Văn Giả', hangMucId: 'h1', dongBoqKey: null, congViecTienDoId: 't9', moTa: null, dongHoDau: '1000.0000', dongHoCuoi: '1008.5000', phutChay: 480, phutCho: 0, lyDoCho: null }] };
    expect(contentFromSheet(sheet).may).toEqual([machine({ congViecTienDoId: 't9' })]);
  });

  it('lập thẻ: chọn máy (máy đã trả không có trong danh sách; máy hỏng, hết kiểm định có lời nhắc từ máy chủ), người vận hành, giờ chạy, giờ chờ có lý do theo danh mục; máy chấm theo ca không có ô đồng hồ; lưu gửi kèm giờ máy', async () => {
    const queue = newQueue();
    const s = server({
      '/api/toi': ENGINEER,
      ...LISTS,
      '/api/cau-hinh-cham-cong': { phutMotCong: 480, lyDoMayCho: ['Chờ việc', 'Chờ vật tư', 'Thời tiết', 'Hỏng'] },
      '/api/may': MACHINES,
      'POST /api/du-an/p1/cham-cong': (init: RequestInit) => ({ body: { id: 's7', trangThai: 'NHAP', daCo: false, khoaDongBo: bodyOf(init).khoaDongBo } }),
    });
    render(<TimesheetEditPage projectId="p1" syncKey="khoa-may-01" queue={queue} />);
    await screen.findByRole('option', { name: 'TO-01 – Tổ sắt giả lập' });
    fireEvent.change(screen.getByLabelText('Tổ đội'), { target: { value: 'c1' } });
    await screen.findByRole('group', { name: 'Nguyễn Văn Giả' });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm dòng phân bổ' }));
    fireEvent.change(within(screen.getByRole('group', { name: 'Phân bổ 1' })).getByLabelText('Hạng mục'), { target: { value: 'h1' } });

    fireEvent.click(screen.getByRole('button', { name: 'Thêm máy' }));
    const first = screen.getByRole('group', { name: 'Máy 1' });
    await within(first).findByRole('option', { name: 'MAY-01 – Máy đào giả lập' });
    expect(within(first).queryByRole('option', { name: /MAY-03/ })).toBeNull();
    fireEvent.change(within(first).getByLabelText('Máy'), { target: { value: 'm1' } });
    expect(within(first).getByText('Máy đang hỏng. Không đủ điều kiện sử dụng (PL-11).')).toBeInTheDocument();
    fireEvent.change(within(first).getByLabelText('Người vận hành'), { target: { value: 'w1' } });
    for (let k = 0; k < 4; k += 1) fireEvent.click(within(first).getByRole('button', { name: 'Tăng giờ chạy 0,5 giờ' }));
    fireEvent.change(within(first).getByLabelText('Đồng hồ đầu ca'), { target: { value: '1000' } });
    fireEvent.change(within(first).getByLabelText('Đồng hồ cuối ca'), { target: { value: '1002' } });

    fireEvent.click(screen.getByRole('button', { name: 'Thêm máy' }));
    const second = screen.getByRole('group', { name: 'Máy 2' });
    fireEvent.change(within(second).getByLabelText('Máy'), { target: { value: 'm2' } });
    expect(within(second).queryByLabelText('Đồng hồ đầu ca')).toBeNull(); // máy chấm theo ca
    expect(within(second).queryByLabelText('Lý do chờ')).toBeNull();
    fireEvent.click(within(second).getByRole('button', { name: 'Tăng giờ chờ 0,5 giờ' }));
    // Giờ chờ chưa có lý do: không gửi, báo lỗi theo dòng.
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
    expect(await screen.findByText('Dòng máy 2: có giờ chờ thì phải chọn lý do chờ.')).toBeInTheDocument();
    fireEvent.change(within(second).getByLabelText('Lý do chờ'), { target: { value: 'Chờ vật tư' } });
    expect(queue.get('khoa-may-01')?.noiDung.may).toHaveLength(2); // khối máy cũng lưu trong máy theo từng thay đổi

    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
    await waitFor(() => expect(window.location.hash).toBe('#/cham-cong/s7'));
    expect(bodyOf(s.calls.find((c) => c.method === 'POST')!).may).toEqual([
      { mayId: 'm1', nguoiVanHanhId: 'w1', hangMucId: null, dongBoqKey: null, congViecTienDoId: null, moTa: null, dongHoDau: '1000', dongHoCuoi: '1002', phutChay: 120, phutCho: 0, lyDoCho: null },
      { mayId: 'm2', nguoiVanHanhId: null, hangMucId: null, dongBoqKey: null, congViecTienDoId: null, moTa: null, dongHoDau: null, dongHoCuoi: null, phutChay: 0, phutCho: 30, lyDoCho: 'Chờ vật tư' },
    ]);
  });

  it('chi tiết thẻ: bảng giờ máy và cảnh báo máy của máy chủ (PL-11, PL-54 chỉ cảnh báo)', async () => {
    const sheet = {
      ...SHEET,
      may: [{ mayId: 'm1', maMay: 'MAY-01', tenMay: 'Máy đào giả lập', cachDo: 'GIO_MAY', nguoiVanHanhId: 'w1', nguoiVanHanh: 'Nguyễn Văn Giả', hangMucId: 'h1', dongBoqKey: null, congViecTienDoId: null, moTa: 'Đào đất nền', dongHoDau: '1000.0000', dongHoCuoi: '1008.5000', phutChay: 480, phutCho: 60, lyDoCho: 'Thời tiết' }],
      canhBao: ['Nguyễn Văn Giả vận hành máy MAY-01: không có chứng chỉ vận hành loại máy "Máy đào" (PL-54, chỉ cảnh báo).'],
    };
    mockServer({ '/api/toi': CHIEF, '/api/cham-cong/s1': sheet });
    render(<TimesheetDetailPage id="s1" />);
    const table = await screen.findByRole('table', { name: 'Giờ máy của thẻ' });
    expect(within(table).getByText('MAY-01 – Máy đào giả lập').closest('tr')).toHaveTextContent('MAY-01 – Máy đào giả lậpNguyễn Văn GiảĐào đất nền81 (Thời tiết)1000 – 1008,5');
    expect(screen.getByText(/không có chứng chỉ vận hành loại máy "Máy đào" \(PL-54, chỉ cảnh báo\)/)).toBeInTheDocument();
  });
});
