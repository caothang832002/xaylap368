// GD-14 (docs/60 mục 15.8, đợt 3): Tổng quan thêm thẻ "Dự án theo tỉnh" (xếp hạng do máy chủ cộng, giao diện không tính lại) và ô
// "Nhận định của trợ lý" cạnh biểu đồ (gọi trợ lý hỏi đáp sẵn có khi người xem bấm, ghi nhãn AI gợi ý, chữ là câu trả lời của trợ lý).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { buildProvinceBars } from '../../app/web/src/overview/dashboard-v2';
import type { Overview, OverviewProject, ProvinceRanking } from '../../app/web/src/overview/model';
import { INSIGHT_QUESTION } from '../../app/web/src/overview/OverviewInsight';
import { OverviewDashboardV2 } from '../../app/web/src/pages/OverviewDashboardV2';
import { mockServer } from './helpers';

const NUMBERS = {
  giaTriHopDong368: '0', daNghiemThu368: '0', daXuatHoaDon368: '0', daThu368: '0', conPhaiThu368: '0', phaiThuQuaHan368: '0', conPhaiTra: '0', phaiTraQuaHan: '0',
  tamUngNhanChuaThuHoi368: '0', tamUngGiaoChuaThuHoi: '0', baoLanhSapHetHan: 0, baoLanhQuaHan: 0, nhatKyChoXacNhan: 0, nhatKyQuaHanXacNhan: 0, vuotDinhMucCanhBao: 0, vuotDinhMucCanDuyet: 0,
  phatSinhChoChapThuan: '0', soPhatSinhChoChapThuan: 0, giaHanChoChapThuan: 0, soNgayGiaHanChoChapThuan: 0, mocQuaHan: 0,
};
const project = (id: string, value: string): OverviewProject => ({ duAnId: id, ma: `DA-${id}`, ten: `Dự án giả lập ${id}`, coLienDanh: false, soHopDongGiaoThauBiChe: 0, ...NUMBERS, giaTriHopDong368: value });

const RANKING: ProvinceRanking = {
  dong: [
    { tinh: 'Nghệ An', soDuAn: 2, giaTriHopDong368: '9007199254740993', tyTrongPhanVan: 9000, duAnIds: ['p1', 'p2'] },
    { tinh: 'Hà Tĩnh', soDuAn: 1, giaTriHopDong368: '500000000', tyTrongPhanVan: 750, duAnIds: ['p3'] },
    { tinh: null, soDuAn: 1, giaTriHopDong368: '100000000', tyTrongPhanVan: 250, duAnIds: ['p4'] },
  ],
  tongGiaTriHopDong368: '9007199854740993',
  soDuAnChuaRoTinh: 1,
};

const OVERVIEW: Overview = {
  ngay: '2026-12-07T00:00:00.000Z',
  mocNhacBaoLanhNgay: [30],
  nhatKyChoXacNhanNgay: 3,
  duAn: [project('p1', '9000000000000000'), project('p2', '7199254740993'), project('p3', '500000000'), project('p4', '100000000')],
  tong: { ...NUMBERS, giaTriHopDong368: '9007199854740993', soDuAnKhongCong: {} },
  ghiChu: [],
  theoTinh: RANKING,
};

const TURN = {
  luotId: 'l1',
  phienId: 's1',
  cauHoi: INSIGHT_QUESTION,
  traLoi: 'Sản lượng tháng 12 đạt 80% kế hoạch (câu trả lời từ trợ lý giả lập).',
  traLoiDuoc: true,
  bang: [],
  nguon: [{ loai: 'SAN_LUONG', ma: 'p1', nhan: 'Sản lượng DA-p1', duongDan: '#/du-an/p1/san-luong' }],
  nhaCungCap: { ma: 'MAU_CAU', ten: 'Mẫu câu trong máy chủ', guiRaNgoai: false },
  kiemSo: { hopLe: true, soKhongCoNguon: [], soDaKiem: 1 },
  daThay: false,
};

function setup(extra: Record<string, unknown> = {}) {
  return mockServer({
    '/api/dau-thau/co-hoi': [],
    '/api/du-an': [],
    '/api/cong-no': { ngay: '2026-12-07', dong: [] },
    '/api/nhac-han': { mocNgay: [30], muc: [] },
    '/api/san-luong/cong-ty': { nam: 2026, thang: [] },
    'POST /api/tro-ly/hoi': TURN,
    ...extra,
  });
}

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GD-14: thanh xếp hạng tỉnh', () => {
  it('giữ đúng thứ tự và số máy chủ trả (số lớn không mất chữ số); nhóm "Chưa rõ tỉnh" màu trung tính; một dự án thì mở dự án', () => {
    const bars = buildProvinceBars(RANKING);
    expect(bars.map((b) => [b.label, b.value, b.sublabel, b.color, b.href])).toEqual([
      ['Nghệ An', '9007199254740993', '2 dự án · 90,0%', 'chinh', '#/du-an'],
      ['Hà Tĩnh', '500000000', '1 dự án · 7,5%', 'chinh', '#/du-an/p3'],
      ['Chưa rõ tỉnh', '100000000', '1 dự án · 2,5%', 'nhap', '#/du-an/p4'],
    ]);
    expect(buildProvinceBars(undefined)).toEqual([]);
    expect(buildProvinceBars(RANKING, 1)).toHaveLength(1);
  });
});

describe('GD-14: thẻ Dự án theo tỉnh và ô Nhận định của trợ lý trên Tổng quan', () => {
  it('thẻ tỉnh vẽ thanh từ số máy chủ và ghi số dự án chưa rõ tỉnh; trợ lý chỉ được hỏi khi bấm, câu trả lời có nhãn AI gợi ý và nguồn', async () => {
    const server = setup();
    render(<OverviewDashboardV2 overview={OVERVIEW} supplement={null} supplementLoading={false} phases={[]} activePhase="" />);

    const provinceCard = screen.getByRole('heading', { name: 'Dự án theo tỉnh' }).closest('section')!;
    const chart = within(provinceCard).getByRole('img', { name: 'Giá trị hợp đồng 368 theo tỉnh' });
    expect(within(chart).getByRole('link', { name: 'Hà Tĩnh: 500.000.000 đ' })).toHaveAttribute('href', '#/du-an/p3');
    expect(provinceCard).toHaveTextContent('1 dự án chưa ghi tỉnh nằm ở nhóm "Chưa rõ tỉnh"');

    const insightCard = screen.getByRole('heading', { name: 'Nhận định của trợ lý' }).closest('section')!;
    expect(within(insightCard).getByText('AI gợi ý')).toBeInTheDocument();
    // Chưa bấm: không có câu nhận định viết sẵn, không gọi trợ lý.
    expect(insightCard).not.toHaveTextContent('kế hoạch (câu trả lời');
    expect(server.calls.some((c) => c.url.includes('/tro-ly/hoi'))).toBe(false);

    fireEvent.click(within(insightCard).getByRole('button', { name: 'Xin nhận định của trợ lý' }));
    expect(await within(insightCard).findByText(TURN.traLoi)).toBeInTheDocument();
    const call = server.calls.find((c) => c.method === 'POST' && c.url === '/api/tro-ly/hoi')!;
    expect(JSON.parse(String(call.body))).toEqual({ cauHoi: INSIGHT_QUESTION });
    expect(within(insightCard).getByRole('link', { name: 'Sản lượng DA-p1' })).toHaveAttribute('href', '#/du-an/p1/san-luong');
    expect(insightCard).toHaveTextContent('Trả lời bởi:');
    expect(within(insightCard).getByRole('button', { name: 'Hỏi lại trợ lý' })).toBeEnabled();
  });

  it('một dự án đang lọc thì hỏi trợ lý trong dự án đó; không dùng được trợ lý thì nói lý do của máy chủ', async () => {
    const server = setup({ 'POST /api/tro-ly/hoi': () => ({ status: 403, body: { message: 'Bạn không có quyền dùng trợ lý (cần quyền TRO_LY_HOI).' } }) });
    const single: Overview = { ...OVERVIEW, duAn: [OVERVIEW.duAn[0]!], theoTinh: undefined };
    render(<OverviewDashboardV2 overview={single} supplement={null} supplementLoading={false} phases={[]} activePhase="" />);

    const provinceCard = screen.getByRole('heading', { name: 'Dự án theo tỉnh' }).closest('section')!;
    expect(provinceCard).toHaveTextContent('Chưa có dự án để xếp hạng theo tỉnh.');

    const insightCard = screen.getByRole('heading', { name: 'Nhận định của trợ lý' }).closest('section')!;
    fireEvent.click(within(insightCard).getByRole('button', { name: 'Xin nhận định của trợ lý' }));
    expect(await within(insightCard).findByRole('alert')).toHaveTextContent('cần quyền TRO_LY_HOI');
    const call = server.calls.find((c) => c.method === 'POST')!;
    expect(JSON.parse(String(call.body))).toEqual({ cauHoi: INSIGHT_QUESTION, duAnId: 'p1' });
  });

  it('kiểu dáng ô nhận định chỉ dùng biến chủ đề', () => {
    const css = readFileSync(join(process.cwd(), 'app/web/src/overview/tong-quan-dau.css'), 'utf8');
    const section = css.slice(css.indexOf('/* GD-14'));
    expect(section).toContain('.tq-nhan-dinh');
    expect(section).not.toMatch(/#[0-9a-f]{3,6}\b|\d+px/i);
  });
});
