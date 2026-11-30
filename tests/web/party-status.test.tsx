// M27-4 (docs/58 mục F.6 số 2): quy tắc nút, lọc và nội dung gửi của trạng thái theo bên trên giao diện.
// Máy chủ vẫn là nơi quyết định. Dữ liệu trong tệp này đều là giả lập.
import { describe, expect, it } from 'vitest';
import {
  allPartiesAgreed, columnsOf, matchesPartyFilter, partyActionLabel, partyDotText, partyUpdateTargets, rowParties, toPartyPayload,
  type PartyAccountFlags, type PartyViewer,
} from '../../app/web/src/fieldwork/party-status';

const engineer: PartyViewer = { external: false, roles: ['KY_THUAT_HIEN_TRUONG'], permissions: ['TON_TAI_SUA', 'DE_TRINH_LAP'] };
const director: PartyViewer = { external: false, roles: ['GIAM_DOC_DU_AN'], permissions: ['TON_TAI_DONG', 'DE_TRINH_TRA_LOI'] };
const tvgs: PartyViewer = { external: true, roles: ['TU_VAN_GIAM_SAT'], permissions: ['DE_TRINH_TRA_LOI'] };
const none: PartyAccountFlags = { TU_VAN_GIAM_SAT: false, CHU_DAU_TU: false };
const both: PartyAccountFlags = { TU_VAN_GIAM_SAT: true, CHU_DAU_TU: true };

describe('M27-4: nút, lọc, nội dung gửi trạng thái theo bên', () => {
  it('tài khoản ngoài chỉ cột của bên mình; người trong công ty ghi nhận hộ khi bên đó chưa có tài khoản', () => {
    expect(partyUpdateTargets(tvgs, 'TON_TAI', ['NHA_THAU', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU'], null)).toEqual([{ ben: 'TU_VAN_GIAM_SAT', mode: 'tu-cap-nhat' }]);
    expect(partyUpdateTargets(tvgs, 'TON_TAI', ['NHA_THAU'], null)).toEqual([]);
    expect(partyUpdateTargets({ ...tvgs, roles: ['CHU_DAU_TU'] }, 'DE_TRINH', ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU'], null)).toEqual([{ ben: 'CHU_DAU_TU', mode: 'tu-cap-nhat' }]);
    expect(partyUpdateTargets(director, 'TON_TAI', ['NHA_THAU', 'TU_VAN_GIAM_SAT'], none)).toEqual([]);
    expect(partyUpdateTargets(engineer, 'TON_TAI', ['NHA_THAU', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU'], null)).toEqual([{ ben: 'NHA_THAU', mode: 'nha-thau' }]);
    expect(partyUpdateTargets(engineer, 'TON_TAI', ['NHA_THAU', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU'], both)).toEqual([{ ben: 'NHA_THAU', mode: 'nha-thau' }]);
    expect(partyUpdateTargets(engineer, 'TON_TAI', ['NHA_THAU', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU'], { TU_VAN_GIAM_SAT: true, CHU_DAU_TU: false })).toEqual([
      { ben: 'NHA_THAU', mode: 'nha-thau' },
      { ben: 'CHU_DAU_TU', mode: 'ghi-nhan-ho' },
    ]);
    expect(partyUpdateTargets(engineer, 'TON_TAI', ['TU_VAN_GIAM_SAT'], none)).toEqual([{ ben: 'TU_VAN_GIAM_SAT', mode: 'ghi-nhan-ho' }]);
    expect(partyUpdateTargets(director, 'DE_TRINH', ['TU_VAN_GIAM_SAT'], none)).toEqual([{ ben: 'TU_VAN_GIAM_SAT', mode: 'ghi-nhan-ho' }]);
  });

  it('nhãn nút, ba chấm, lọc và cột thẻ', () => {
    expect(partyActionLabel({ ben: 'NHA_THAU', mode: 'nha-thau' })).toBe('Cập nhật cột nhà thầu');
    expect(partyActionLabel({ ben: 'TU_VAN_GIAM_SAT', mode: 'ghi-nhan-ho' })).toBe('Ghi nhận hộ cột tư vấn giám sát');
    expect(partyActionLabel({ ben: 'CHU_DAU_TU', mode: 'tu-cap-nhat' })).toBe('Cập nhật cột chủ đầu tư');
    expect(partyDotText([{ ben: 'TU_VAN_GIAM_SAT', trangThai: 'DONG_Y' }])).toBe('Nhà thầu: Không theo dõi, Tư vấn giám sát: Đồng ý, Chủ đầu tư: Không theo dõi');
    expect(allPartiesAgreed([])).toBe(false);
    expect(allPartiesAgreed([{ trangThai: 'DONG_Y' }, { trangThai: 'DONG_Y' }])).toBe(true);
    expect(allPartiesAgreed([{ trangThai: 'DONG_Y' }, { trangThai: 'DANG_XEM' }])).toBe(false);
    expect(columnsOf([{ trangThai: 'HUY' }, { trangThai: 'LA' }], ['MO', 'DA_SUA', 'DONG', 'HUY'])).toEqual(['MO', 'DA_SUA', 'DONG', 'HUY', 'LA']);
    const rows = [{ ben: 'NHA_THAU', trangThai: 'CHUA_XEM' }, { ben: 'TU_VAN_GIAM_SAT', trangThai: 'DONG_Y' }];
    expect(matchesPartyFilter(undefined, { ben: 'NHA_THAU', trangThai: 'DONG_Y' })).toBe(true);
    expect(matchesPartyFilter(rows, { ben: '', trangThai: '' })).toBe(true);
    expect(matchesPartyFilter(rows, { ben: 'TU_VAN_GIAM_SAT', trangThai: 'DONG_Y' })).toBe(true);
    expect(matchesPartyFilter(rows, { ben: 'CHU_DAU_TU', trangThai: 'DONG_Y' })).toBe(false);
    expect(matchesPartyFilter(rows, { ben: 'NHA_THAU', trangThai: '' })).toBe(true);
    expect(matchesPartyFilter(rows, { ben: '', trangThai: 'DONG_Y' })).toBe(true);
    const board = new Map([['a', rows]]);
    expect(rowParties(false, board, 'a')).toBeUndefined();
    expect(rowParties(true, board, 'a')).toEqual(rows);
    expect(rowParties(true, board, 'khong-co')).toEqual([]);
  });

  it('cột tự cập nhật không gửi tên hay tệp; ghi nhận hộ bắt buộc tên và tệp', () => {
    expect(toPartyPayload({ ben: 'NHA_THAU', trangThai: 'DONG_Y', ghiChu: '  ', tenNguoi: 'Đội trưởng giả lập' }, 'nha-thau', 'tep-khong-gui')).toEqual({ ben: 'NHA_THAU', trangThai: 'DONG_Y', ghiChu: null });
    expect(toPartyPayload({ ben: 'CHU_DAU_TU', trangThai: 'DANG_XEM', ghiChu: ' Đã xem ', tenNguoi: ' Ông A giả lập ' }, 'ghi-nhan-ho', 'tep1')).toEqual({
      ben: 'CHU_DAU_TU', trangThai: 'DANG_XEM', ghiChu: 'Đã xem', tenNguoi: 'Ông A giả lập', tepDinhKemId: 'tep1',
    });
    expect(() => toPartyPayload({ ben: 'NHA_THAU', trangThai: '', ghiChu: '', tenNguoi: '' }, 'nha-thau', null)).toThrow('Cần chọn trạng thái.');
    expect(() => toPartyPayload({ ben: 'CHU_DAU_TU', trangThai: 'DONG_Y', ghiChu: '', tenNguoi: '  ' }, 'ghi-nhan-ho', 'tep1')).toThrow('Ghi nhận hộ phải ghi tên người của bên đó.');
    expect(() => toPartyPayload({ ben: 'CHU_DAU_TU', trangThai: 'DONG_Y', ghiChu: '', tenNguoi: 'Ông A giả lập' }, 'ghi-nhan-ho', null)).toThrow('Ghi nhận hộ phải đính kèm văn bản hoặc tệp.');
  });
});
