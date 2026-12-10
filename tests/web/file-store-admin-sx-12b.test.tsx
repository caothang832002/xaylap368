// SX-12b (docs/73 mục SX-12): thẻ Quản trị → Lưu tệp — xem kiểu lưu, cấu hình (không có khóa), lỗi cấu hình, tiến độ chép tệp cũ lên S3,
// nút Kiểm tra kết nối. Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyProgressText, probeText, statusRows, type FileStoreStatusView } from '../../app/web/src/admin/file-store-model';
import { ADMIN_MENU_PERMISSIONS, ADMIN_TAB_LABELS, ADMIN_TAB_PERMISSION, ADMIN_TABS, visibleAdminTabs } from '../../app/web/src/admin/model';
import { setToken } from '../../app/web/src/api';
import { FileStoreAdminTab } from '../../app/web/src/pages/FileStoreAdmin';
import { mockServer } from './helpers';

const s3Status: FileStoreStatusView = {
  kieu: 'S3',
  moTa: 'Tệp lưu ở thư mục trên máy chủ ứng dụng (bản đệm) và kho S3 tại máy chủ của công ty (bản giữ lâu dài).',
  s3: { diaChi: 'http://10.0.0.5:9000', thung: 'tep-368', vung: 'us-east-1', tienTo: null, kieuDuongDan: 'DUONG_DAN', daDatKhoaTruyCap: true },
  loiCauHinh: [],
  chepLenS3: { daXet: 120, daChep: 100, daCoSan: 18, loi: 2, xong: false, capNhatLuc: '2026-12-11T01:00:00.000Z', cacLoi: [{ key: 'ab/tep-gia-lap', loi: 'Kho S3 trả lỗi 507.' }] },
};

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('SX-12b: mô hình thẻ Lưu tệp', () => {
  it('thẻ Lưu tệp chỉ cho người có LUU_TEP_CAU_HINH toàn công ty', () => {
    expect(ADMIN_TABS).toContain('luu-tep');
    expect(ADMIN_TAB_LABELS['luu-tep']).toBe('Lưu tệp');
    expect(ADMIN_TAB_PERMISSION['luu-tep']).toBe('LUU_TEP_CAU_HINH');
    expect(ADMIN_MENU_PERMISSIONS).toContain('LUU_TEP_CAU_HINH');
    expect(visibleAdminTabs({ vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['LUU_TEP_CAU_HINH'] }] })).toContain('luu-tep');
    expect(visibleAdminTabs({ vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['LUU_TEP_CAU_HINH'] }] })).not.toContain('luu-tep');
  });

  it('dòng cấu hình, câu tiến độ, câu kết quả thử kết nối', () => {
    const rows = statusRows(s3Status);
    expect(rows.find((r) => r.label === 'Thùng chứa')?.value).toBe('tep-368');
    expect(rows.find((r) => r.label === 'Khóa truy cập')?.value).toBe('Đã đặt ở máy chủ');
    expect(statusRows({ ...s3Status, kieu: 'THU_MUC', s3: null })).toHaveLength(1);
    expect(copyProgressText(null)).toMatch(/Chưa chạy lệnh/);
    expect(copyProgressText(s3Status.chepLenS3)).toMatch(/chép mới 100.*lỗi 2.*--tiep/);
    expect(copyProgressText({ ...s3Status.chepLenS3!, xong: true })).toMatch(/Đã xét hết/);
    expect(probeText({ dat: true, thoiGianMs: 12, loi: null })).toMatch(/Kết nối tốt.*12 ms/);
    expect(probeText({ dat: false, thoiGianMs: 0, loi: 'Kho S3 trả lỗi 403.' })).toMatch(/Chưa kết nối được: Kho S3 trả lỗi 403/);
  });
});

describe('SX-12b: màn hình Quản trị → Lưu tệp', () => {
  it('kho S3: hiện cấu hình, tiến độ chép, tệp lỗi; bấm Kiểm tra kết nối thì gọi máy chủ và hiện kết quả', async () => {
    const server = mockServer({ '/api/quan-tri/luu-tep': s3Status, 'POST /api/quan-tri/luu-tep/kiem-tra': { dat: true, thoiGianMs: 15, loi: null } });
    render(<FileStoreAdminTab />);
    expect(await screen.findByText('tep-368')).toBeTruthy();
    expect(screen.getByText('Đã đặt ở máy chủ')).toBeTruthy();
    expect(screen.getByText(/Đã xét 120 tệp/)).toBeTruthy();
    expect(screen.getByText(/ab\/tep-gia-lap/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra kết nối' }));
    expect(await screen.findByText(/Kết nối tốt.*15 ms/)).toBeTruthy();
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/quan-tri/luu-tep/kiem-tra')).toBe(true));
  });

  it('thư mục (mặc định): không có nút kiểm tra, không có mục chép; lỗi cấu hình hiện rõ', async () => {
    mockServer({ '/api/quan-tri/luu-tep': { ...s3Status, kieu: 'THU_MUC', s3: null, chepLenS3: null, loiCauHinh: ['FILE_STORE chỉ nhận "local" hoặc "s3" (đang là "ftp").'] } });
    render(<FileStoreAdminTab />);
    expect(await screen.findByText('Thư mục trên máy chủ ứng dụng')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kiểm tra kết nối' })).toBeNull();
    expect(screen.queryByText('Chép tệp cũ lên kho S3')).toBeNull();
    expect(screen.getByRole('alert').textContent).toMatch(/FILE_STORE chỉ nhận/);
  });
});
