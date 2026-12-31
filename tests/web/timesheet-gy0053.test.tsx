// GY-0053 (M13-9, docs/49 mục 4.9): thẻ chấm công của tổ khoán, tổ thầu phụ (cách ghi KHONG_GHI) duyệt xong không vào Sổ chi phí phần
// nhân công và không vào "Chưa có đơn giá" — đúng thiết kế, nhưng trang thẻ không nói nên người thử chờ sổ tăng. Trang thẻ nay ghi rõ.
// Chỉ đổi giao diện; không đổi cách ghi sổ. Dữ liệu trong tệp này đều là giả lập.
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { TimesheetDetailPage } from '../../app/web/src/pages/TimesheetPage';
import { crewCostNotice, type SheetDetail } from '../../app/web/src/timesheet/model';
import { mockServer } from './helpers';

const CHIEF = { id: 'u2', hoTen: 'Chỉ huy giả lập', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'CHAM_CONG_XEM', 'CHAM_CONG_DUYET'] }], quyenCapRieng: [] };

const SHEET: SheetDetail = {
  id: 's1', duAnId: 'p1', ngay: '2026-11-26', ca: 'CA_NGAY', toDoiId: 'c13', tenToDoi: 'Tổ khoán nề giả lập', trangThai: 'DA_DUYET', nguoiLapId: 'u1', nguoiLap: 'Kỹ thuật giả lập', nguoiDuyet: 'Chỉ huy giả lập', duyetLuc: '2026-11-26T10:00:00.000Z', nguoiTuChoi: null, lyDoTuChoi: null,
  dinhChinhChoId: null, lyDoDinhChinh: null, conHieuLuc: true, dinhChinhBoi: [], ghiChu: null, khoaDongBo: 'khoa-1', phutMotCong: 480,
  congNhan: [{ congNhanId: 'w1', ma: 'CN-01', hoTen: 'Nguyễn Văn Giả', nghe: 'NE', coMat: 'CO_MAT', gioVao: null, gioRa: null, phutThuong: 480, phutLamThem: 0, ghiChu: null, congThuong: '1.0000', congLamThem: '0.0000' }],
  phanBo: [{ congNhanId: 'w1', hoTen: 'Nguyễn Văn Giả', hangMucId: null, dongBoqKey: null, congViecTienDoId: null, moTa: 'Xây tường', phutThuong: 480, phutLamThem: 0 }],
  khoiLuong: [], loi: [], canhBao: [], gioLamThem: { coNguong: false, thongBao: null }, kiemTraPhapLy: [],
};

beforeEach(() => setToken('tok'));

describe('GY-0053: thẻ chấm công của tổ không ghi chi phí theo công', () => {
  it('chỉ tổ KHONG_GHI có câu báo; tổ ghi theo công hoặc thẻ cũ chưa có thông tin thì không báo', () => {
    expect(crewCostNotice('KHONG_GHI')).toContain('không thêm bút toán nhân công vào Sổ chi phí');
    expect(crewCostNotice('THEO_CONG')).toBeNull();
    expect(crewCostNotice(null)).toBeNull();
    expect(crewCostNotice(undefined)).toBeNull();
  });

  it('trang thẻ của tổ khoán ghi rõ không vào Sổ chi phí, không vào "Chưa có đơn giá"; tổ của 368 thì không có câu này', async () => {
    mockServer({ '/api/toi': CHIEF, '/api/cham-cong/s1': { ...SHEET, cheDoChiPhiToDoi: 'KHONG_GHI' } });
    const view = render(<TimesheetDetailPage id="s1" />);
    expect(await screen.findByText(/Tổ này không ghi chi phí nhân công theo công/)).toBeInTheDocument();
    expect(screen.getByText(/không vào mục "Chưa có đơn giá"/)).toBeInTheDocument();
    view.unmount();
    mockServer({ '/api/toi': CHIEF, '/api/cham-cong/s1': { ...SHEET, cheDoChiPhiToDoi: 'THEO_CONG' } });
    render(<TimesheetDetailPage id="s1" />);
    expect(await screen.findByText('Tổ khoán nề giả lập', { exact: false, selector: 'h1' })).toBeInTheDocument();
    expect(screen.queryByText(/Tổ này không ghi chi phí nhân công theo công/)).toBeNull();
  });
});
