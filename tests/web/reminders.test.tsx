// M7-2 (docs/46 mục M7): màn hình trung tâm nhắc hạn — ô số liệu và bảng theo số máy chủ trả, lọc theo loại và dự án (máy chủ
// lọc), bấm sang mục gốc, thông báo mới (mỗi mục mỗi mốc một lần) và đánh dấu đã xem.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { RemindersPage } from '../../app/web/src/pages/RemindersPage';
import { boardQuery, KIND_LABELS, kindLabel, kindOption, notificationKindOptions, notificationPath, remainingText, sourcePath, type Board, type Inbox, type Item } from '../../app/web/src/reminders/model';
import { mockServer } from './helpers';

const item = (loai: Item['loai'], id: string, moTa: string, muc: Item['muc'], duAnId = 'p1'): Item => ({ loai, id, duAnId, moTa, hetHan: '2026-12-06T00:00:00.000Z', khoa: `${loai}:${id}`, muc });
const ITEMS: Item[] = [
  item('KIEM_DINH', 'kd1', 'Kiểm định an toàn của thiết bị CT-01 – Cần trục giả lập — đã hết hạn, thiết bị không đủ điều kiện sử dụng', { kind: 'QUA_HAN', daysLeft: -4 }),
  item('BAO_HIEM', 'bh1', 'Bảo hiểm công trình số BH-GL-001 (Bảo hiểm Giả lập) — bên mua: Chủ đầu tư giả lập', { kind: 'MOC', moc: 15, daysLeft: 9 }),
  item('BAO_HANH', 'w1', 'Hết thời hạn bảo hành Cầu giả lập nhưng chưa có xác nhận hoàn thành bảo hành', { kind: 'QUA_HAN', daysLeft: -12 }, 'p2'),
  item('DE_TRINH', 'dt1', 'Đề trình DT-0001 (vòng 2) chờ trả lời', { kind: 'MOC', moc: 2, daysLeft: 1 }),
  item('TON_TAI_NGHIEM_THU', 'bb1', 'Tồn tại của biên bản nghiệm thu BBNT-GL-77 chưa ghi nhận sửa xong', { kind: 'QUA_HAN', daysLeft: -3 }),
];
const CAC_LOAI = Object.keys(KIND_LABELS) as Item['loai'][];
// Bảng đếm cố ý KHÔNG khớp số dòng (máy chủ mới là nơi đếm): màn hình phải hiện đúng số máy chủ trả.
const BOARD: Board = { mocNgay: [30, 15, 7], cacLoai: CAC_LOAI, tongHop: { tong: 9, quaHan: 4, sapDenHan: 5, theoLoai: { KIEM_DINH: { quaHan: 1, sapDenHan: 0 }, BAO_HIEM: { quaHan: 0, sapDenHan: 2 }, BAO_HANH: { quaHan: 1, sapDenHan: 1 } } }, muc: ITEMS };
const PROJECTS = [{ id: 'p1', code: 'DA-GL-01', name: 'Cầu vượt sông giả lập' }, { id: 'p2', code: 'DA-GL-02', name: 'Đường nối giả lập' }];
const note = (id: string, loai: Item['loai'], noiDung: string, mucNhac: 'QUA_HAN' | 'MOC', doiTuongId = 'x1') => ({ id, loai, doiTuongId, duAnId: 'p1', noiDung, hetHan: '2026-12-06T00:00:00.000Z', mucNhac, moc: mucNhac === 'MOC' ? 15 : null, soNgayConLai: 9, guiLuc: '2026-11-27T02:00:00.000Z', daDocLuc: null });
const INBOX: Inbox = { chuaDoc: 2, muc: [note('n1', 'BAO_HIEM', 'Bảo hiểm công trình số BH-GL-001 sắp hết hạn', 'MOC'), note('n2', 'DE_TRINH', 'Đề trình DT-0001 quá hạn trả lời', 'QUA_HAN', 'dt1')] };

beforeEach(() => {
  setToken('tok');
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M7-2: hàm thuần của trung tâm nhắc hạn', () => {
  it('tên loại đủ 13 loại; tham số lọc; câu còn lại; tên loại kèm số đếm của máy chủ', () => {
    expect(Object.keys(KIND_LABELS)).toHaveLength(33); // M28-5: thêm bản vẽ. M23-1: thêm an toàn. M24-7: thêm camera. M21-3: thêm sản lượng. M19-1: thêm nhân sự; M11-3: thêm thay đổi hợp đồng, mốc hợp đồng; M12-3: thêm tiến độ; M12-6: thêm chi phí; M13-2: thêm chấm công; M13-5: thêm máy thi công; M14-1: thêm chờ duyệt; M16-1b: thêm trạm trộn; M17-1: thêm đấu thầu; M20-2: thêm công việc
    expect(kindLabel('CONG_VIEC')).toBe('Công việc'); // M20-2
    expect(sourcePath('CONG_VIEC', 'cv1', null)).toBe('cong-viec/cv1');
    expect(sourcePath('CONG_VIEC', 'tom-tat', null, 'CONG_VIEC:tom-tat:2026-06-18:QUA_HAN')).toBe('cong-viec');
    expect(sourcePath('CONG_VIEC', 'mau1', null, 'CONG_VIEC:mau1:mau:MOC-0')).toBe('cong-viec/dinh-ky/mau1');
    expect(kindLabel('TRAM_TRON')).toBe('Trạm trộn'); // M16-1b
    expect(sourcePath('TRAM_TRON', 'b1', null)).toBeNull(); // M16-1b: không thuộc dự án, màn hình Trạm trộn ở M16-4
    expect(kindLabel('TIEN_DO')).toBe('Tiến độ');
    expect(kindLabel('CHI_PHI')).toBe('Chi phí'); // M12-6
    expect(kindLabel('CHAM_CONG')).toBe('Chấm công'); // M13-2
    expect(sourcePath('CHAM_CONG', 't1', 'p1')).toBe('cham-cong/t1'); // M13-3: mở đúng thẻ chấm công
    expect(sourcePath('CHI_PHI', 'p1', 'p1')).toBe('du-an/p1/chi-phi');
    expect(kindLabel('KIEM_DINH')).toBe('Kiểm định thiết bị');
    expect(kindLabel('LOAI_MOI')).toBe('LOAI_MOI'); // loại máy chủ thêm sau vẫn hiện được
    expect(boardQuery({ loai: '', duAnId: '' })).toBe('');
    expect(boardQuery({ loai: 'BAO_HIEM', duAnId: '' })).toBe('?loai=BAO_HIEM');
    expect(boardQuery({ loai: 'BAO_HIEM', duAnId: 'p1' })).toBe('?loai=BAO_HIEM&duAnId=p1');
    expect(remainingText({ kind: 'QUA_HAN', daysLeft: -7 })).toBe('quá hạn 7 ngày');
    expect(remainingText({ kind: 'MOC', moc: 15, daysLeft: 9 })).toBe('còn 9 ngày, mốc 15 ngày');
    expect(kindOption('BAO_HIEM', { quaHan: 1, sapDenHan: 2 })).toBe('Bảo hiểm (1 quá hạn, 2 sắp đến hạn)');
    expect(kindOption('BAO_HIEM', { quaHan: 0, sapDenHan: 2 })).toBe('Bảo hiểm (2 sắp đến hạn)');
    expect(kindOption('BAO_HIEM', undefined)).toBe('Bảo hiểm');
  });

  it('bấm từ dòng nhắc sang đúng mục gốc (M7-3: cả bảo hiểm, kiểm định, bảo hành); dòng thiếu mã dự án thì không có liên kết', () => {
    expect(sourcePath('BAO_LANH', 'b1', 'p1')).toBe('bao-lanh');
    expect(sourcePath('NHAT_KY', 'n1')).toBe('nhat-ky/n1');
    expect(sourcePath('TON_TAI_NGHIEM_THU', 'bb1', 'p1')).toBe('nghiem-thu/bb1');
    expect(sourcePath('DE_TRINH', 'dt1', 'p1')).toBe('du-an/p1/hien-truong/de-trinh/dt1');
    expect(sourcePath('HOI_DAP', 'h1', 'p1')).toBe('du-an/p1/hien-truong/hoi-dap/h1');
    expect(sourcePath('TON_TAI', 't1', 'p1')).toBe('du-an/p1/hien-truong/ton-tai/t1');
    expect(sourcePath('THANH_TOAN', 'k1', 'p1')).toBe('du-an/p1/dong-tien/cong-no');
    expect(sourcePath('HOA_DON', 'o1', 'p1')).toBe('du-an/p1/dong-tien/hoa-don');
    expect(sourcePath('CHUNG_CHI', 'c1', 'p1')).toBe('du-an/p1');
    expect(sourcePath('DE_TRINH', 'dt1')).toBeNull();
    expect(sourcePath('BAO_HIEM', 'bh1', 'p1')).toBe('du-an/p1/bao-hiem-bao-hanh/bao-hiem/bh1');
    expect(sourcePath('KIEM_DINH', 'kd1', 'p1')).toBe('du-an/p1/bao-hiem-bao-hanh/thiet-bi');
    expect(sourcePath('BAO_HANH', 'w1', 'p1')).toBe('du-an/p1/bao-hiem-bao-hanh/bao-hanh/w1');
    expect(sourcePath('SUA_CHUA_BAO_HANH', 'yc1', 'p1')).toBe('du-an/p1/bao-hiem-bao-hanh/bao-hanh');
    for (const k of ['BAO_HIEM', 'KIEM_DINH', 'BAO_HANH', 'SUA_CHUA_BAO_HANH'] as const) expect(sourcePath(k, 'x')).toBeNull();
  });
});

describe('M7-2: màn hình trung tâm nhắc hạn', () => {
  it('ô số liệu lấy số đếm của máy chủ; bảng có đủ loại mới, tên dự án, dòng quá hạn tô đỏ, liên kết sang mục gốc', async () => {
    mockServer({ '/api/nhac-han': BOARD, '/api/du-an': PROJECTS, '/api/thong-bao': { chuaDoc: 0, muc: [] } });
    render(<RemindersPage />);
    const table = await screen.findByRole('table', { name: 'Các hạn cần nhắc' });
    const kpi = (name: string) => screen.getByText(name, { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu') as HTMLElement;
    expect(kpi('Đã quá hạn')).toHaveTextContent('Đã quá hạn4'); // số máy chủ trả, không phải 3 dòng đang hiện
    expect(kpi('Đã quá hạn')).toHaveClass('ui-so-lieu-loi');
    expect(kpi('Sắp đến hạn')).toHaveTextContent('Sắp đến hạn5');
    const row = (text: RegExp) => within(table).getByText(text).closest('tr')!;
    const equipment = row(/thiết bị CT-01/);
    expect(equipment).toHaveClass('ui-dong-loi');
    expect(equipment).toHaveTextContent('Kiểm định thiết bị');
    expect(equipment).toHaveTextContent('không đủ điều kiện sử dụng');
    expect(equipment).toHaveTextContent('quá hạn 4 ngày');
    await waitFor(() => expect(equipment).toHaveTextContent('DA-GL-01'));
    expect(within(equipment).getByRole('link')).toHaveAttribute('href', '#/du-an/p1/bao-hiem-bao-hanh/thiet-bi'); // M7-3
    const insurance = row(/BH-GL-001/);
    expect(insurance).not.toHaveClass('ui-dong-loi');
    expect(insurance).toHaveTextContent('còn 9 ngày, mốc 15 ngày');
    expect(row(/chưa có xác nhận hoàn thành bảo hành/)).toHaveTextContent('DA-GL-02');
    expect(within(row(/DT-0001/)).getByRole('link', { name: /Mở: Đề trình DT-0001/ })).toHaveAttribute('href', '#/du-an/p1/hien-truong/de-trinh/dt1');
    expect(within(row(/BBNT-GL-77/)).getByRole('link')).toHaveAttribute('href', '#/nghiem-thu/bb1');
    // Ô lọc loại ghi số đếm của máy chủ bên cạnh tên loại.
    const kindSelect = screen.getByLabelText('Loại') as HTMLSelectElement;
    await waitFor(() => expect(within(kindSelect).getByRole('option', { name: 'Bảo hiểm (2 sắp đến hạn)' })).toBeInTheDocument());
    expect(within(kindSelect).getByRole('option', { name: 'Bảo hành (1 quá hạn, 1 sắp đến hạn)' })).toBeInTheDocument();
    expect(within(kindSelect).getAllByRole('option')).toHaveLength(34); // "Tất cả các loại" + 28 loại (M28-5 thêm bản vẽ) (M23-1 thêm an toàn) (M24-7 thêm camera) (M21-3 thêm sản lượng) (M19-1 thêm nhân sự) (M20-2 thêm công việc) (M17-1 thêm đấu thầu) (M11-3 thêm thay đổi hợp đồng, mốc hợp đồng; M12-3 thêm tiến độ; M12-6 thêm chi phí; M13-2 thêm chấm công; M13-5 thêm máy thi công; M14-1 thêm chờ duyệt; M16-1b thêm trạm trộn)
  });

  it('lọc theo loại và dự án thì gọi lại máy chủ với tham số lọc; giao diện không tự lọc', async () => {
    const { calls } = mockServer({
      '/api/nhac-han': (_init: RequestInit | undefined, url: string) => ({ body: url.includes('loai=BAO_HIEM') ? { ...BOARD, tongHop: { tong: 1, quaHan: 0, sapDenHan: 1, theoLoai: {} }, muc: [ITEMS[1]] } : BOARD }),
      '/api/du-an': PROJECTS,
      '/api/thong-bao': { chuaDoc: 0, muc: [] },
    });
    render(<RemindersPage />);
    await screen.findByText(/thiết bị CT-01/);
    fireEvent.change(screen.getByLabelText('Loại'), { target: { value: 'BAO_HIEM' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/nhac-han?loai=BAO_HIEM')).toBe(true));
    await waitFor(() => expect(screen.queryByText(/thiết bị CT-01/)).toBeNull());
    expect(screen.getByText(/BH-GL-001/)).toBeInTheDocument();
    expect(screen.getByText('Đã quá hạn', { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu')).toHaveClass('ui-so-lieu-dat');
    await waitFor(() => expect(within(screen.getByLabelText('Dự án')).getByRole('option', { name: 'DA-GL-02 – Đường nối giả lập' })).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Dự án'), { target: { value: 'p2' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/nhac-han?loai=BAO_HIEM&duAnId=p2')).toBe(true));
  });

  it('thông báo mới: hiện các lần nhắc chưa xem, đánh dấu đã xem từng cái và tất cả', async () => {
    let inbox: Inbox = INBOX;
    const { calls } = mockServer({
      '/api/nhac-han': BOARD,
      '/api/du-an': PROJECTS,
      '/api/thong-bao': () => ({ body: inbox }),
      'POST /api/thong-bao/n1/da-doc': () => {
        inbox = { chuaDoc: 1, muc: [INBOX.muc[1]] };
        return { status: 201, body: { id: 'n1', chuaDoc: 1 } };
      },
      'POST /api/thong-bao/da-doc-tat-ca': () => {
        inbox = { chuaDoc: 0, muc: [] };
        return { status: 201, body: { daDanhDau: 1, chuaDoc: 0 } };
      },
    });
    render(<RemindersPage />);
    const table = await screen.findByRole('table', { name: 'Thông báo nhắc hạn chưa xem' });
    expect(screen.getByRole('heading', { name: 'Thông báo mới (2)' })).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/thong-bao?chuaDoc=1')).toBe(true);
    const first = within(table).getByText('Bảo hiểm công trình số BH-GL-001 sắp hết hạn').closest('tr')!;
    expect(first).not.toHaveClass('ui-dong-loi');
    const second = within(table).getByText('Đề trình DT-0001 quá hạn trả lời').closest('tr')!;
    expect(second).toHaveClass('ui-dong-loi');
    expect(within(second).getByRole('link')).toHaveAttribute('href', '#/du-an/p1/hien-truong/de-trinh/dt1');
    expect(screen.getByText(/Mỗi mục chỉ được nhắc một lần cho mỗi mốc/)).toBeInTheDocument();
    fireEvent.click(within(first).getByRole('button', { name: 'Đã xem' }));
    await screen.findByRole('heading', { name: 'Thông báo mới (1)' });
    expect(screen.queryByText('Bảo hiểm công trình số BH-GL-001 sắp hết hạn')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Đánh dấu đã xem tất cả' }));
    expect(await screen.findByText('Không có thông báo mới.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đánh dấu đã xem tất cả' })).toBeNull();
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(['/api/thong-bao/n1/da-doc', '/api/thong-bao/da-doc-tat-ca']);
  });

  it('CAM-2: thông báo ngay và báo vượt cấp của camera có nút "Đã nhận" (gọi đúng sự kiện); nhắc camera khác vẫn là "Đã xem"', async () => {
    const camNote = (id: string, khoa: string, noiDung: string) => ({ ...note(id, 'CAMERA', noiDung, 'QUA_HAN', 'ev-1'), khoa });
    let inbox: Inbox = {
      chuaDoc: 2,
      muc: [
        camNote('c1', 'CAMERA:VUOT_CAP:ev-1:1', 'Báo vượt cấp (bậc 1): sau 15 phút chưa ai bấm "Đã nhận". Camera báo vào vùng cấm (giả lập).'),
        camNote('c2', 'CAMERA:mat-tin-hieu:cam-1', 'Camera CAM-01 mất tín hiệu (giả lập)'),
      ],
    };
    const { calls } = mockServer({
      '/api/nhac-han': BOARD,
      '/api/du-an': PROJECTS,
      '/api/thong-bao': () => ({ body: inbox }),
      'POST /api/camera/vuot-cap/ev-1/da-nhan': () => {
        inbox = { chuaDoc: 1, muc: [inbox.muc[1]!] };
        return { status: 201, body: { daNhan: true, moi: true } };
      },
    });
    render(<RemindersPage />);
    const table = await screen.findByRole('table', { name: 'Thông báo nhắc hạn chưa xem' });
    const escalated = within(table).getByText(/Báo vượt cấp \(bậc 1\)/).closest('tr')!;
    const signal = within(table).getByText(/mất tín hiệu/).closest('tr')!;
    expect(within(escalated).queryByRole('button', { name: 'Đã xem' })).toBeNull();
    expect(within(signal).getByRole('button', { name: 'Đã xem' })).toBeInTheDocument();
    expect(within(signal).queryByRole('button', { name: 'Đã nhận' })).toBeNull();
    fireEvent.click(within(escalated).getByRole('button', { name: 'Đã nhận' }));
    await screen.findByRole('heading', { name: 'Thông báo mới (1)' });
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(['/api/camera/vuot-cap/ev-1/da-nhan']);
  });

  it('máy chủ bản cũ (không có bảng đếm, không có API thông báo): vẫn hiện bảng, đếm theo số dòng, không hiện khối thông báo', async () => {
    mockServer({ '/api/nhac-han': { mocNgay: [30], muc: [ITEMS[0], ITEMS[1]] } });
    render(<RemindersPage />);
    await screen.findByRole('table', { name: 'Các hạn cần nhắc' });
    expect(screen.getByText('Đã quá hạn', { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu')).toHaveTextContent('Đã quá hạn1');
    expect(screen.queryByText(/Thông báo mới/)).toBeNull();
    expect(within(screen.getByLabelText('Loại')).getAllByRole('option')).toHaveLength(34); // M28-5: thêm bản vẽ; M23-1: thêm an toàn; M24-7: thêm camera; M21-3: thêm sản lượng; M19-1: thêm nhân sự; M20-2: thêm công việc; M17-1: thêm đấu thầu
  });
  it('GY-0048, GY-0049: ô "Loại thông báo" đưa "Kết quả duyệt", "Đội tự quyết" lên đầu, chọn thì máy chủ lọc đúng loại', async () => {
    expect(notificationKindOptions({ BAO_HIEM: 300, TU_QUYET: 1, KET_QUA_DUYET: 2, DE_TRINH: 5 }, '').map((o) => o.loai)).toEqual(['TU_QUYET', 'KET_QUA_DUYET', 'BAO_HIEM', 'DE_TRINH']);
    expect(notificationKindOptions({ BAO_HIEM: 3 }, 'KET_QUA_DUYET')).toEqual([{ loai: 'KET_QUA_DUYET', soLuong: 0 }, { loai: 'BAO_HIEM', soLuong: 3 }]);
    expect(notificationKindOptions(undefined, '')).toEqual([]);
    const ketQua = { ...INBOX.muc[0]!, id: 'kq1', loai: 'KET_QUA_DUYET' as Inbox['muc'][number]['loai'], noiDung: 'Đơn mua — DM-0047: đã duyệt xong mọi cấp.' };
    const { calls } = mockServer({
      '/api/nhac-han': BOARD,
      '/api/du-an': PROJECTS,
      '/api/thong-bao': (_init: unknown, url: string) => ({
        body: url.includes('loai=KET_QUA_DUYET') ? { chuaDoc: 3, theoLoai: { BAO_HIEM: 2, KET_QUA_DUYET: 1 }, muc: [ketQua] } : { ...INBOX, chuaDoc: 3, theoLoai: { BAO_HIEM: 2, KET_QUA_DUYET: 1 } },
      }),
    });
    render(<RemindersPage />);
    const select = await screen.findByLabelText('Loại thông báo');
    const names = within(select).getAllByRole('option').map((o) => o.textContent);
    expect(names).toEqual(['Tất cả thông báo chưa xem (3)', 'Kết quả duyệt (1)', 'Bảo hiểm (2)']);
    fireEvent.change(select, { target: { value: 'KET_QUA_DUYET' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/thong-bao?chuaDoc=1&loai=KET_QUA_DUYET')).toBe(true));
    expect(await screen.findByText('Đơn mua — DM-0047: đã duyệt xong mọi cấp.')).toBeInTheDocument();
  });
  it('GY-0048, GY-0049 (mở lại): "Kết quả duyệt", "Đội tự quyết" có nút "Xem đơn" mở trang đơn mua, ghi giờ gửi; xem cả thông báo đã xem', async () => {
    type Row = Inbox['muc'][number];
    const kq: Row = { ...INBOX.muc[0]!, id: 'kq2', loai: 'KET_QUA_DUYET' as Row['loai'], doiTuongId: 'phien1', noiDung: 'Đơn mua — DM-0047: đã duyệt xong mọi cấp.', guiLuc: '2026-12-29T01:05:00.000Z', chungTu: { loai: 'DON_MUA', id: 'dm47' } };
    const tq: Row = { ...kq, id: 'tq1', loai: 'TU_QUYET' as Row['loai'], doiTuongId: 'phien2', noiDung: 'Đơn mua — DM-0045: đội trưởng tự quyết theo hạn mức.', chungTu: { loai: 'DON_MUA', id: 'dm45' }, daDocLuc: '2026-12-29T02:00:00.000Z' };
    expect(notificationPath(kq)).toBe('du-an/p1/kho/don-mua/dm47');
    expect(notificationPath({ ...kq, chungTu: null })).toBeNull();
    expect(notificationPath({ ...kq, chungTu: undefined })).toBeNull();
    expect(notificationPath(INBOX.muc[1]!)).toBe(sourcePath('DE_TRINH', 'dt1', 'p1'));
    const { calls } = mockServer({
      '/api/nhac-han': BOARD,
      '/api/du-an': PROJECTS,
      '/api/thong-bao': (_init: unknown, url: string) => ({ body: url.includes('chuaDoc=1') ? { chuaDoc: 1, theoLoai: { KET_QUA_DUYET: 1 }, muc: [kq] } : { chuaDoc: 1, theoLoai: { KET_QUA_DUYET: 1 }, muc: [kq, tq] } }),
    });
    render(<RemindersPage />);
    const link = await screen.findByRole('link', { name: 'Xem đơn: Đơn mua — DM-0047: đã duyệt xong mọi cấp.' });
    expect(link).toHaveAttribute('href', '#/du-an/p1/kho/don-mua/dm47');
    expect(screen.getByText('29/12/2026 08:05')).toBeInTheDocument();
    expect(screen.queryByText(/DM-0045/)).toBeNull();
    fireEvent.click(screen.getByLabelText('Hiện cả thông báo đã xem'));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/thong-bao?')).toBe(true));
    expect(await screen.findByRole('link', { name: 'Xem đơn: Đơn mua — DM-0045: đội trưởng tự quyết theo hạn mức.' })).toHaveAttribute('href', '#/du-an/p1/kho/don-mua/dm45');
    expect(screen.getByText('Đã xem 29/12/2026 09:00')).toBeInTheDocument();
  });
});
