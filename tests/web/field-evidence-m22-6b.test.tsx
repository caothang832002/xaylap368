// M22-6b (docs/55 mục 4.5, 6.4; kiểm thử M22 số 10 — phần giao diện hàng đợi; PL-16 chỉ CANH_BAO, CHUA-DOI-CHIEU):
// ảnh hiện trường có dấu trên màn hình — mã băm tính trên máy, mã thiết bị, hàng đợi khi mất mạng giữ giờ chụp gốc và cờ
// gửi sau, bản in dấu, cảnh báo độ tin cậy, "Thông tin ảnh", Xóa khi nháp / Không dùng có lý do, ô tọa độ công trường.
// Dữ liệu giả lập.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { DiaryQueue, draftPhotoForm, memoryPhotoStore, startAutoSync, type DiaryDraft, type KeyValueStore } from '../../app/web/src/diary/queue';
import { emptyContent } from '../../app/web/src/diary/model';
import { EvidencePhotos } from '../../app/web/src/evidence/EvidencePhotos';
import { captureMeta, deviceId, evidenceForm, sha256Hex, type EvidenceAttachment } from '../../app/web/src/evidence/photo';
import { SiteLocationCard, siteLocationPayload } from '../../app/web/src/evidence/SiteLocationCard';
import { DiaryEditPage } from '../../app/web/src/pages/DiaryEditPage';
import { mockServer } from './helpers';

// SHA-256 của chuỗi "abc" (giá trị chuẩn FIPS 180-2).
const SHA_ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

let online = true;
function setOnline(value: boolean) {
  online = value;
  act(() => void window.dispatchEvent(new Event(value ? 'online' : 'offline')));
}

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
});

describe('M22-6b: ghi thông tin ảnh trên máy', () => {
  it('mã băm SHA-256 tính trên máy trước khi lưu; mã thiết bị tự sinh, lưu trong máy, giữ nguyên giữa các lần', async () => {
    expect(await sha256Hex(new Blob(['abc']))).toBe(SHA_ABC);
    const store = memoryStore();
    const id = deviceId(store);
    expect(id).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect(deviceId(store)).toBe(id);
    expect(deviceId(memoryStore())).not.toBe(id); // máy khác có mã khác, không phải mã phần cứng
  });

  it('ảnh chụp trong ứng dụng: giờ chụp là lúc chụp, tọa độ và độ chính xác, cờ chụp khi mất mạng; trình duyệt không tính được mã băm thì ghi là ảnh thư viện', async () => {
    const now = new Date('2026-12-04T03:00:00.000Z');
    const file = new File(['abc'], 'tru-t1.jpg', { type: 'image/jpeg', lastModified: Date.parse('2026-12-01T00:00:00.000Z') });
    online = false;
    const meta = await captureMeta(file, 'UNG_DUNG', { viDo: '21.028500', kinhDo: '105.854200', doChinhXacViTri: '8' }, { now, store: memoryStore() });
    expect(meta).toMatchObject({ nguonAnh: 'UNG_DUNG', maBamThietBi: SHA_ABC, thoiDiemChup: now.toISOString(), viDo: '21.028500', doChinhXacViTri: '8', chupKhiMatMang: true });
    online = true;
    const lib = await captureMeta(file, 'THU_VIEN', null, { now, store: memoryStore() });
    expect(lib).toMatchObject({ nguonAnh: 'THU_VIEN', thoiDiemChup: '2026-12-01T00:00:00.000Z', viDo: null, chupKhiMatMang: false });

    vi.spyOn(crypto.subtle, 'digest').mockRejectedValueOnce(new Error('không hỗ trợ'));
    const noHash = await captureMeta(file, 'UNG_DUNG', null, { now, store: memoryStore() });
    expect(noHash).toMatchObject({ nguonAnh: 'THU_VIEN', maBamThietBi: null });
  });

  it('biểu mẫu gửi có đủ trường máy chủ cần: nguồn, mã băm, giờ chụp gốc, giờ gửi, mã thiết bị, cờ gửi sau khi mất mạng', async () => {
    const file = new File(['abc'], 'a.jpg', { type: 'image/jpeg' });
    const meta = await captureMeta(file, 'UNG_DUNG', { viDo: '21.0', kinhDo: '105.8', doChinhXacViTri: '5' }, { now: new Date('2026-12-01T01:00:00.000Z'), store: memoryStore() });
    const form = evidenceForm(file, 'a.jpg', { doiTuong: 'SiteDiary', doiTuongId: 'd1' }, meta, { sentAt: new Date('2026-12-02T09:00:00.000Z'), queued: true });
    expect(Object.fromEntries([...form.entries()].filter(([k]) => k !== 'tep'))).toEqual({
      doiTuong: 'SiteDiary', doiTuongId: 'd1', nguonAnh: 'UNG_DUNG', maBamThietBi: SHA_ABC, thoiDiemChup: '2026-12-01T01:00:00.000Z',
      viDo: '21.0', kinhDo: '105.8', doChinhXacViTri: '5', maThietBi: meta.maThietBi, gioThietBiGui: '2026-12-02T09:00:00.000Z', guiSauMatMang: 'true',
    });
    // Nháp cũ (trước M22-6b) không có thông tin chụp: gửi như tải lên, giữ giờ chụp và tọa độ đã có.
    const old = draftPhotoForm(file, { khoa: 'k', ten: 'a.jpg', thoiDiemChup: '2026-11-01T00:00:00.000Z', viDo: '21.0', kinhDo: '105.8', daGui: false }, 'd1');
    expect(old.get('nguonAnh')).toBeNull();
    expect(old.get('thoiDiemChup')).toBe('2026-11-01T00:00:00.000Z');
  });
});

describe('M22 số 10 (giao diện hàng đợi): chụp khi mất mạng, có mạng thì gửi, giữ giờ chụp gốc và cờ gửi muộn', () => {
  const LISTS = {
    '/api/toi': { id: 'u1', hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP'] }], quyenCapRieng: [] },
    '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' },
    '/api/du-an/p1/hop-dong': [],
    '/api/du-an/p1/hang-muc': [],
    '/api/doi-tac': [],
    '/api/du-an/p1/nhat-ky/mau': { truongBatBuoc: [], trangThaiDoiChieu: 'CHUA-DOI-CHIEU', cacTruong: [] },
  };

  it('ảnh nằm trong hàng đợi kèm mã băm; mất mạng lúc lưu thì chờ; có mạng tự gửi với giờ chụp gốc, cờ guiSauMatMang và mã băm khớp', async () => {
    const queue = new DiaryQueue(memoryStore(), memoryPhotoStore());
    const routes: Record<string, unknown> = {
      ...LISTS,
      'POST /api/du-an/p1/nhat-ky': { id: 'd1', status: 'NHAP', daCo: false },
      'POST /api/tep': { id: 'f1' },
    };
    const wrapped: Record<string, unknown> = {};
    for (const [key, body] of Object.entries(routes)) {
      wrapped[key] = () => {
        if (!online) throw new TypeError('Failed to fetch');
        return { body };
      };
    }
    const s = mockServer(wrapped);
    render(<DiaryEditPage projectId="p1" syncKey="khoa-anh-0001" queue={queue} />);
    await screen.findByText(/Đang có mạng/);
    setOnline(false);
    fireEvent.change(screen.getByLabelText('Sáng'), { target: { value: 'Nắng' } });
    fireEvent.change(screen.getByLabelText('Chụp ảnh'), { target: { files: [new File(['abc'], 'be-tru.jpg', { type: 'image/jpeg' })] } });
    const list = await screen.findByRole('list', { name: 'Ảnh trong nháp' });
    expect(list).toHaveTextContent('Chụp trong ứng dụng');
    expect(list).toHaveTextContent(`mã băm ${SHA_ABC.slice(0, 8)}`);
    expect(list).toHaveTextContent('chờ có mạng để gửi (giữ giờ chụp gốc)');
    const photo = queue.get('khoa-anh-0001')!.anh[0];
    expect(photo).toMatchObject({ nguonAnh: 'UNG_DUNG', maBamThietBi: SHA_ABC, choMang: true, daGui: false });
    const takenAt = photo.thoiDiemChup!;

    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
    expect(await screen.findByText(/Đã lưu trong máy\. Chưa gửi được lên máy chủ/)).toBeInTheDocument();
    expect(s.calls.filter((c) => c.url === '/api/tep')).toHaveLength(0);

    const results: unknown[] = [];
    const stop = startAutoSync(queue, 'u1', (o) => results.push(...o));
    setOnline(true);
    await waitFor(() => expect(results).toEqual([{ khoaDongBo: 'khoa-anh-0001', ketQua: 'DA_GUI', nhatKyId: 'd1' }]));
    stop();
    const upload = s.calls.find((c) => c.method === 'POST' && c.url === '/api/tep')!.body as FormData;
    expect(upload.get('thoiDiemChup')).toBe(takenAt);
    expect(upload.get('guiSauMatMang')).toBe('true');
    expect(upload.get('maBamThietBi')).toBe(SHA_ABC);
    expect(upload.get('nguonAnh')).toBe('UNG_DUNG');
    expect(Date.parse(String(upload.get('gioThietBiGui')))).toBeGreaterThanOrEqual(Date.parse(takenAt));
    expect(queue.list('u1')).toEqual([]);
  });

  it('chụp khi có mạng nhưng lần gửi đầu mất mạng: ảnh được đánh dấu chờ mạng để máy chủ xét gửi muộn', async () => {
    const queue = new DiaryQueue(memoryStore(), memoryPhotoStore());
    await queue.photos.put('k/1', new Blob(['abc']));
    const base: DiaryDraft = {
      khoaDongBo: 'k', nguoiLapId: 'u1', duAnId: 'p1', ngay: '2026-12-01', ca: 'CA_NGAY', noiDung: emptyContent(), trangThai: 'CHO_GUI', guiXacNhan: false,
      nhatKyId: 'd1', daGhiNoiDung: true, nhatKyTrungId: null, loi: null, capNhatLuc: '2026-12-01T00:00:00.000Z',
      anh: [{ khoa: 'k/1', ten: 'a.jpg', thoiDiemChup: '2026-12-01T01:00:00.000Z', viDo: null, kinhDo: null, daGui: false, nguonAnh: 'UNG_DUNG', maBamThietBi: SHA_ABC, maThietBi: 'tb-gia-lap-01', choMang: false }],
    };
    queue.save(base);
    mockServer({ 'POST /api/tep': () => { throw new TypeError('Failed to fetch'); } });
    expect(await queue.sync('u1')).toEqual([{ khoaDongBo: 'k', ketQua: 'CHO_MANG' }]);
    expect(queue.get('k')!.anh[0].choMang).toBe(true);
  });
});

describe('M22-6b: thành phần ảnh có dấu dùng chung', () => {
  const ROW: EvidenceAttachment = {
    id: 'a1', fileName: 'tru-t1.jpg', mimeType: 'image/jpeg', sha256: 'f'.repeat(64), createdAt: '2026-12-01T02:00:05.000Z',
    capturedAt: '2026-12-01T02:00:00.000Z', receivedAt: '2026-12-01T02:00:05.000Z', clockSkewSeconds: 420, queuedOffline: false,
    latitude: '21.058500', longitude: '105.854200', locationAccuracyM: 9, captureSource: 'THU_VIEN', evidenceLocked: false,
    unusedAt: null, unusedReason: null, coBanInDau: true, nguoiChup: 'Kỹ thuật giả lập', khoangCachCongTruongM: 3336, coTheXoa: true,
    canhBao: [
      { ma: 'KHONG_CHUP_TRONG_UNG_DUNG', noiDung: 'Ảnh không chụp trong ứng dụng.' },
      { ma: 'LECH_GIO', noiDung: 'Giờ điện thoại lệch 420 giây so với máy chủ.' },
      { ma: 'NGOAI_CONG_TRUONG', noiDung: 'Chụp ngoài công trường (cách 3.336 m).' },
    ],
    ghiChuDauThoiGian: 'Dấu thời gian do phần mềm ghi, không phải dấu thời gian của tổ chức cung cấp dịch vụ chứng thực (PL-16, CHUA-DOI-CHIEU).',
  };

  it('M22 số 10: hiện bản in dấu, nguồn ảnh, các cảnh báo cạnh ảnh và ghi chú dấu thời gian; Thông tin ảnh có giờ, lệch giờ, khoảng cách, người chụp, mã băm, khóa', async () => {
    const s = mockServer({ '/api/tep': [ROW] });
    render(<EvidencePhotos title="Ảnh hiện trường" doiTuong="SiteDiary" doiTuongId="d1" canAdd />);
    const item = await screen.findByRole('listitem', { name: 'Ảnh tru-t1.jpg' });
    expect(within(item).getByText('Ảnh thư viện')).toBeInTheDocument();
    const warnings = within(item).getByRole('list', { name: 'Cảnh báo độ tin cậy của tru-t1.jpg' });
    expect(within(warnings).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '⚠ Ảnh không chụp trong ứng dụng.', '⚠ Giờ điện thoại lệch 420 giây so với máy chủ.', '⚠ Chụp ngoài công trường (cách 3.336 m).',
    ]);
    expect(item).toHaveTextContent(/không phải dấu thời gian của tổ chức cung cấp dịch vụ chứng thực/);
    await waitFor(() => expect(s.calls.some((c) => c.url === '/api/tep/a1/ban-xem')).toBe(true)); // lấy bản in dấu, không lấy tệp gốc
    fireEvent.click(within(item).getByRole('button', { name: 'Thông tin ảnh' }));
    const info = within(item).getByLabelText('Thông tin ảnh tru-t1.jpg');
    expect(info).toHaveTextContent('01/12/2026 09:00'); // giờ chụp theo giờ Việt Nam
    expect(info).toHaveTextContent('420 giây');
    expect(info).toHaveTextContent('21.058500, 105.854200 (sai số khoảng 9 m) · cách tâm công trường 3.336 m');
    expect(info).toHaveTextContent('Kỹ thuật giả lập');
    expect(info).toHaveTextContent('f'.repeat(64));
    expect(info).toHaveTextContent('Chưa khóa');
  });

  it('chứng từ nháp: nút Xóa gọi DELETE; chứng từ đã khóa: không có Xóa, chỉ "Không dùng" bắt buộc lý do', async () => {
    let rows: EvidenceAttachment[] = [ROW];
    const s = mockServer({ '/api/tep': () => ({ body: rows }), 'DELETE /api/tep/a1': () => { rows = []; return { body: { daXoa: true } }; } });
    const { unmount } = render(<EvidencePhotos title="Ảnh hiện trường" doiTuong="SiteDiary" doiTuongId="d1" canAdd />);
    fireEvent.click(await screen.findByRole('button', { name: 'Xóa' }));
    expect(await screen.findByText('Chưa có ảnh.')).toBeInTheDocument();
    expect(s.calls.some((c) => c.method === 'DELETE' && c.url === '/api/tep/a1')).toBe(true);
    unmount();

    const locked = { ...ROW, coTheXoa: false, evidenceLocked: true, canhBao: [] };
    let marked: EvidenceAttachment = locked;
    const s2 = mockServer({ '/api/tep': () => ({ body: [marked] }), 'POST /api/tep/a1/khong-dung': (init: RequestInit | undefined) => {
      marked = { ...locked, unusedAt: '2026-12-02T00:00:00.000Z', unusedReason: JSON.parse(String(init?.body)).lyDo };
      return { status: 201, body: marked };
    } });
    render(<EvidencePhotos title="Ảnh hiện trường" doiTuong="SiteDiary" doiTuongId="d1" canAdd={false} canManage />);
    const item = await screen.findByRole('listitem', { name: 'Ảnh tru-t1.jpg' });
    expect(within(item).getByText('Đã khóa')).toBeInTheDocument();
    expect(within(item).queryByRole('button', { name: 'Xóa' })).toBeNull();
    expect(screen.queryByLabelText('Chụp ảnh')).toBeNull(); // không thêm ảnh khi không được thêm
    fireEvent.click(within(item).getByRole('button', { name: 'Không dùng' }));
    fireEvent.click(within(item).getByRole('button', { name: 'Ghi không dùng' }));
    expect(await within(item).findByText('Cần ghi lý do (ít nhất 3 ký tự).')).toBeInTheDocument();
    fireEvent.change(within(item).getByLabelText('Lý do không dùng ảnh'), { target: { value: 'Chụp nhầm hạng mục' } });
    fireEvent.click(within(item).getByRole('button', { name: 'Ghi không dùng' }));
    expect(await screen.findByText('Lý do không dùng: Chụp nhầm hạng mục')).toBeInTheDocument();
    expect(JSON.parse(String(s2.calls.find((c) => c.url === '/api/tep/a1/khong-dung')!.body))).toEqual({ lyDo: 'Chụp nhầm hạng mục' });
  });

  it('M22 số 10: không cảnh báo nào chặn việc lưu — ảnh thư viện vẫn gửi được; chụp trong ứng dụng gửi kèm mã băm', async () => {
    let rows: EvidenceAttachment[] = [];
    const s = mockServer({ '/api/tep': () => ({ body: rows }), 'POST /api/tep': () => { rows = [{ ...ROW, coTheXoa: true }]; return { status: 201, body: { id: 'a1' } }; } });
    render(<EvidencePhotos title="Ảnh tồn tại" doiTuong="SiteIssue" doiTuongId="t1" canAdd />);
    expect(await screen.findByText('Chưa có ảnh.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Chọn ảnh có sẵn'), { target: { files: [new File(['abc'], 'thu-vien.jpg', { type: 'image/jpeg' })] } });
    expect(await screen.findByRole('listitem', { name: 'Ảnh tru-t1.jpg' })).toBeInTheDocument();
    const first = s.calls.find((c) => c.method === 'POST' && c.url === '/api/tep')!.body as FormData;
    expect(first.get('nguonAnh')).toBe('TAI_LEN'); // máy tính (không cảm ứng): tải lên
    expect(first.get('doiTuong')).toBe('SiteIssue');
    fireEvent.change(screen.getByLabelText('Chụp ảnh'), { target: { files: [new File(['abc'], 'chup.jpg', { type: 'image/jpeg' })] } });
    await waitFor(() => expect(s.calls.filter((c) => c.method === 'POST' && c.url === '/api/tep')).toHaveLength(2));
    const second = s.calls.filter((c) => c.method === 'POST' && c.url === '/api/tep')[1].body as FormData;
    expect([second.get('nguonAnh'), second.get('maBamThietBi')]).toEqual(['UNG_DUNG', SHA_ABC]);
  });
});

describe('M22-6b: tọa độ và bán kính công trường trong màn hình dự án', () => {
  it('kiểm ô nhập: phải đủ cả vĩ độ, kinh độ hoặc trống cả hai; bán kính từ 50 m', () => {
    expect(siteLocationPayload('21.0285', '', '2000')).toEqual({ error: 'Cần nhập cả vĩ độ và kinh độ, hoặc để trống cả hai.' });
    expect(siteLocationPayload('95', '105.8', '2000')).toMatchObject({ error: expect.stringMatching(/Vĩ độ/) });
    expect(siteLocationPayload('21.0285', '105.8542', '10')).toMatchObject({ error: expect.stringMatching(/Bán kính/) });
    expect(siteLocationPayload('', '', '2000')).toEqual({ body: { viDoCongTruong: null, kinhDoCongTruong: null, banKinhCongTruongM: 2000 } });
  });

  it('người sửa được dự án nhập tọa độ và bán kính rồi lưu; người không sửa được chỉ xem', async () => {
    const s = mockServer({ 'PATCH /api/du-an/p1': { id: 'p1' } });
    const saved = vi.fn();
    const { unmount } = render(<SiteLocationCard projectId="p1" site={{ siteLatitude: null, siteLongitude: null, siteRadiusM: 2000 }} canEdit onSaved={saved} />);
    fireEvent.change(screen.getByLabelText('Vĩ độ tâm công trường'), { target: { value: '21.028500' } });
    fireEvent.change(screen.getByLabelText('Kinh độ tâm công trường'), { target: { value: '105.854200' } });
    fireEvent.change(screen.getByLabelText('Bán kính chấp nhận (m)'), { target: { value: '5000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu vị trí công trường' }));
    expect(await screen.findByText('Đã lưu vị trí công trường.')).toBeInTheDocument();
    expect(JSON.parse(String(s.calls.find((c) => c.method === 'PATCH')!.body))).toEqual({ viDoCongTruong: '21.028500', kinhDoCongTruong: '105.854200', banKinhCongTruongM: 5000 });
    expect(saved).toHaveBeenCalled();
    unmount();
    render(<SiteLocationCard projectId="p1" site={{ siteLatitude: null, siteLongitude: null, siteRadiusM: 2000 }} canEdit={false} />);
    expect(screen.getByText(/Chưa nhập tọa độ công trường — ảnh hiện trường không được kiểm vị trí/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lưu vị trí công trường' })).toBeNull();
  });
});
