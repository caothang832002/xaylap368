// Issue #52 ca X16 (kiểm lại 14/12): chọn vùng A ở Tổng quan, bấm đèn đỏ ở dải đèn đầu trang thì danh sách dự án vẫn hiện cả vùng B.
// Nguyên nhân: đường dẫn của dải đèn đầu trang (du-an/den/DO) không mang bộ lọc, trang Dự án mở với bộ lọc trống.
// Dữ liệu trong tệp này đều là giả lập.
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setToken } from '../../app/web/src/api';
import type { Overview } from '../../app/web/src/overview/model';
import { OverviewPage } from '../../app/web/src/pages/OverviewPage';
import { ProjectsPage } from '../../app/web/src/pages/ProjectsPage';
import { resetProjectHealthCache } from '../../app/web/src/projects/health-model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const NUM = {
  giaTriHopDong368: '0', daNghiemThu368: '0', daXuatHoaDon368: '0', daThu368: '0', conPhaiThu368: '0', phaiThuQuaHan368: '0', conPhaiTra: '0', phaiTraQuaHan: '0',
  tamUngNhanChuaThuHoi368: '0', tamUngGiaoChuaThuHoi: '0', phatSinhChoChapThuan: '0', soPhatSinhChoChapThuan: 0, giaHanChoChapThuan: 0, soNgayGiaHanChoChapThuan: 0,
  mocQuaHan: 0, baoLanhSapHetHan: 0, baoLanhQuaHan: 0, nhatKyChoXacNhan: 0, nhatKyQuaHanXacNhan: 0, vuotDinhMucCanhBao: 0, vuotDinhMucCanDuyet: 0,
};
const OVERVIEW: Overview = {
  ngay: '2026-12-14T00:00:00.000Z', mocNhacBaoLanhNgay: [30], nhatKyChoXacNhanNgay: 3, duAn: [], ghiChu: [],
  tong: { ...NUM, soDuAnKhongCong: { daNghiemThu368: 0, daXuatHoaDon368: 0, daThu368: 0, conPhaiThu368: 0, phaiThuQuaHan368: 0, conPhaiTra: 0, phaiTraQuaHan: 0, vuotDinhMucCanhBao: 0, vuotDinhMucCanDuyet: 0 } },
  demDen: { DO: 1, VANG: 0, XANH: 0, CHUA_RO: 0 },
} as unknown as Overview;
const DENY = () => ({ status: 403, body: { message: 'Không có quyền (giả lập).' } });

beforeEach(() => {
  setToken('gia-lap');
  resetProjectHealthCache();
});
afterEach(() => {
  setToken(null);
  window.location.hash = '';
});

describe('X16: dải đèn đầu trang Tổng quan giữ bộ lọc vùng, đội, giai đoạn', () => {
  it('đường dẫn đèn đỏ mang theo Giai đoạn, Khu vực, Đội đang chọn', async () => {
    window.location.hash = '#/tong-quan?giaiDoan=THI_CONG&khuVucId=kv-a&doiId=doi-1';
    mockServer({ '/api/tong-quan': OVERVIEW, '/api/tong-quan/bo-sung': DENY, '/api/cau-hinh-khoi-tao-du-an': DENY, '/api/tong-quan/san-luong': DENY });
    render(<OverviewPage tab="tien" />);
    const red = await screen.findByRole('link', { name: /1 dự án .* mở danh sách/ });
    expect(red.getAttribute('href')).toBe('#/du-an/den/DO?giaiDoan=THI_CONG&khuVucId=kv-a&doiId=doi-1');
    // Các thẻ của Tổng quan cũng giữ bộ lọc.
    expect(screen.getByRole('link', { name: 'Thi công' }).getAttribute('href')).toBe('#/tong-quan/thi-cong?giaiDoan=THI_CONG&khuVucId=kv-a&doiId=doi-1');
  });

  it('bộ định tuyến nhận ra màu đèn khi đường dẫn có bộ lọc', () => {
    expect(parseRoute('#/du-an/den/DO?khuVucId=kv-a')).toEqual({ page: 'du-an', den: 'DO' });
    expect(parseRoute('#/du-an/den/VANG')).toEqual({ page: 'du-an', den: 'VANG' });
  });

  it('trang Dự án mở từ đèn đỏ: hỏi máy chủ đúng vùng, chỉ hiện dự án đỏ của vùng A và đúng giai đoạn', async () => {
    window.location.hash = '#/du-an/den/DO?giaiDoan=THI_CONG&khuVucId=kv-a';
    const project = (id: string, code: string, regionUnitId: string, phaseCode: string) => ({ id, code, name: `Dự án giả lập ${code}`, location: null, fundingSource: null, workGrade: null, regionUnitId, teamUnitId: null, phaseCode });
    const light = (duAnId: string) => ({ duAnId, den: { tong: { mau: 'DO', lyDo: ['Chậm tiến độ (giả lập)'] } } });
    const s = mockServer({
      // Máy chủ lọc theo khu vực: chỉ trả dự án vùng A khi có khuVucId=kv-a.
      '/api/du-an': (_init: unknown, url: string) => ({ body: url.includes('khuVucId=kv-a')
        ? [project('a1', 'VA-01', 'kv-a', 'THI_CONG'), project('a2', 'VA-02', 'kv-a', 'CHUAN_BI')]
        : [project('a1', 'VA-01', 'kv-a', 'THI_CONG'), project('b1', 'VB-01', 'kv-b', 'THI_CONG')] }),
      '/api/tong-quan/den-suc-khoe': { duAn: [light('a1'), light('a2'), light('b1')] },
      '/api/toi': { id: 'u', vaiTro: [] },
    });
    render(<ProjectsPage den="DO" />);
    await waitFor(() => expect(s.calls.some((c) => c.url.startsWith('/api/du-an?') && c.url.includes('khuVucId=kv-a'))).toBe(true));
    expect(await screen.findByRole('link', { name: 'VA-01' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/Đang lọc các dự án có đèn sức khỏe/)).toBeTruthy());
    expect(screen.queryByRole('link', { name: 'VB-01' })).toBeNull(); // vùng B không hiện
    expect(screen.queryByRole('link', { name: 'VA-02' })).toBeNull(); // khác giai đoạn
    expect(screen.getByText(/Chỉ hiện dự án ở giai đoạn/)).toBeTruthy();
  });
});
