// M16-1b (docs/51 mục M16.4; kiểm thử M16 số 2 phần nhắc): nhập tệp xuất từ máy tính điều khiển trạm trộn — tự dò dòng tiêu đề và cột,
// cách ghép cột gửi kèm hoặc đã lưu, xem trước không ghi, có dòng lỗi thì không ghi dòng nào, mẻ trùng số cùng trạm cùng ngày bỏ qua và
// báo, mẻ nguồn TEP_TRAM dùng cùng hàm tính sai số với nhập tay; nhắc TRAM_TRON (không thuộc dự án) ở trung tâm nhắc hạn và hộp thông
// báo. Tệp trạm, mã vật tư, số liệu trong tệp này đều là GIẢ LẬP (chưa có tệp mẫu thật của máy trạm — CHUA-DOI-CHIEU).
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cellQuantity, detectStationHeader, findDuplicates, parseMixTime, parseStationRows, type StationColumnMapping } from '../../app/server/src/mixing/mixing-import.js';
import { readWorkbook } from '../../app/server/src/boq/excel.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

type Row = (string | number | Date | null)[];
async function workbook(rows: Row[], sheetName = 'Bao cao me'): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('M16-1b: đọc tệp trạm (hàm thuần)', () => {
  it('thời điểm trộn: một ô ngày giờ, ô ngày + ô giờ, số ngày kiểu Excel; luôn hiểu là giờ Việt Nam; sai thì null', () => {
    expect(parseMixTime('20/11/2026 08:15')).toBe('2026-11-20T08:15:00+07:00');
    expect(parseMixTime('2026-11-20 23:59:30')).toBe('2026-11-20T23:59:30+07:00');
    expect(parseMixTime('2026-11-20T07:05')).toBe('2026-11-20T07:05:00+07:00');
    expect(parseMixTime('20/11/2026', '06:30')).toBe('2026-11-20T06:30:00+07:00');
    expect(parseMixTime('2026-11-20', '1899-12-30 06:30:00')).toBe('2026-11-20T06:30:00+07:00'); // ô giờ của Excel
    expect(parseMixTime('2026-11-20', '1899-12-30')).toBe('2026-11-20T00:00:00+07:00'); // ô giờ đúng 00:00
    expect(parseMixTime('2026-11-20', 0.25)).toBe('2026-11-20T06:00:00+07:00');
    expect(parseMixTime(46346.5)).toBe('2026-11-20T12:00:00+07:00');
    expect(parseMixTime('31/02/2026 08:00')).toBeNull();
    expect(parseMixTime('2026-11-20 25:00')).toBeNull();
    expect(parseMixTime('hôm qua')).toBeNull();
    expect(parseMixTime(null)).toBeNull();
    expect(cellQuantity(0.1 + 0.2)).toBe(3_000n);
    expect(cellQuantity('1,25')).toBe(12_500n);
    expect(cellQuantity('abc')).toBeNull();
  });

  it('tự dò dòng tiêu đề theo từ khóa (bỏ dấu) và cột vật tư theo mã: "<mã>", "Đặt <mã>", "Số lô <mã>"', () => {
    const sheet = {
      name: 'x',
      rows: [
        ['TRẠM TRỘN GIẢ LẬP — BÁO CÁO MẺ'],
        [],
        ['Số mẻ', 'Thời điểm', 'Mã cấp phối', 'Khối lượng', 'Độ ẩm', 'XM-GL', 'Đặt XM-GL', 'Số lô XM-GL', 'Thực cân CAT-GL', 'Ghi chú'],
        ['M001', '20/11/2026 08:00', 'CP1', 2, null, 700, 700, 'LO1', 1.5, null],
      ],
    };
    const found = detectStationHeader(sheet, ['XM-GL', 'CAT-GL', 'DA-GL']);
    expect(found).toEqual({
      headerRow: 2,
      mapping: { so: 0, thoiDiem: 1, maCapPhoi: 2, khoiLuong: 3, doAm: 4, thanhPhan: [{ maVatTu: 'XM-GL', thucCan: 5, dat: 6, soLo: 7 }, { maVatTu: 'CAT-GL', thucCan: 8 }] },
    });
    expect(detectStationHeader(sheet, ['KHONG-CO'])).toBeNull(); // không có cột vật tư nào → không nhận
    const twoCols = { name: 'y', rows: [['Mẻ số', 'Ngày', 'Giờ', 'Cấp phối', 'KL', 'xm-gl']] };
    expect(detectStationHeader(twoCols, ['XM-GL'])?.mapping).toMatchObject({ so: 0, ngay: 1, gio: 2, maCapPhoi: 3, khoiLuong: 4, thanhPhan: [{ maVatTu: 'XM-GL', thucCan: 5 }] });
  });

  it('đọc dòng: bỏ dòng trống và dòng tổng; ô thực cân trống = không dùng; báo lỗi theo số dòng của tệp; trùng số cùng ngày đánh dấu', () => {
    const mapping: StationColumnMapping = { so: 0, thoiDiem: 1, maCapPhoi: 2, khoiLuong: 3, thanhPhan: [{ maVatTu: 'XM', thucCan: 4, dat: 5 }, { maVatTu: 'PG', thucCan: 6 }] };
    const sheet = {
      name: 'x',
      rows: [
        ['Số mẻ', 'Thời điểm', 'Cấp phối', 'Khối lượng', 'XM', 'Đặt XM', 'PG'],
        ['M1', '20/11/2026 08:00', 'CP1', 2, 700, 700, null],
        [],
        ['M2', 'sai giờ', 'CP1', 0, 'bảy trăm', null, null],
        ['M1', '20/11/2026 15:00', 'CP1', 1, 350, null, 2],
        ['M1', '21/11/2026 07:00', 'CP1', 1, 350, null, null],
        ['Tổng cộng', null, null, 4, 1400, null, 2],
      ],
    };
    const { dong, loi } = parseStationRows(sheet, 0, mapping);
    expect(loi).toEqual(['Dòng 4: thời điểm trộn không đọc được (cần dạng 20/11/2026 08:15 hoặc 2026-11-20 08:15); khối lượng mẻ phải là số lớn hơn 0; thực cân của XM phải là số không âm.']);
    expect(dong.map((r) => [r.dongTep, r.so, r.thoiDiemTron, r.thanhPhan.map((c) => c.maVatTu)])).toEqual([
      [2, 'M1', '2026-11-20T08:00:00+07:00', ['XM']],
      [5, 'M1', '2026-11-20T15:00:00+07:00', ['XM', 'PG']],
      [6, 'M1', '2026-11-21T07:00:00+07:00', ['XM']],
    ]);
    expect(dong[0].thanhPhan[0]).toEqual({ maVatTu: 'XM', thucCan: 7_000_000n, dat: 7_000_000n, soLo: null });
    expect([...findDuplicates(dong, new Set(['2026-11-21|M1']))]).toEqual([[1, 'TRUNG_TRONG_TEP'], [2, 'DA_CO']]);
  });

  it('đọc tệp Excel giữ giờ của ô ngày giờ khi bật keepTime; mặc định (BOQ, các phân hệ khác) vẫn chỉ lấy ngày', async () => {
    const buf = await workbook([['Thời điểm'], [new Date(Date.UTC(2026, 10, 20, 8, 15, 0))], [new Date(Date.UTC(2026, 10, 21))]]);
    expect((await readWorkbook(buf, { keepTime: true }))[0].rows.slice(1)).toEqual([['2026-11-20 08:15:00'], ['2026-11-21']]);
    expect((await readWorkbook(buf))[0].rows.slice(1)).toEqual([['2026-11-20'], ['2026-11-21']]);
  });
});

describe.skipIf(!hasDatabase)('M16-1b: nhập tệp trạm và nhắc TRAM_TRON qua API (PostgreSQL)', () => {
  let t: TestApp;
  let station: TestUser;
  let chief: TestUser;
  let warehouseId: string;
  let cementCode: string;
  let sandCode: string;
  let cement: string;
  let sand: string;

  const call = async (method: 'get' | 'post', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user).post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const upload = async (user: TestUser, url: string, buf: Buffer, fields: Record<string, string>, status: number) => {
    const res = await api(t.app, user).upload(url, buf, 'tram-gia-lap.xlsx', fields);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  /** Trạm có một cấp phối đã duyệt: xi măng 350 kg/m3 (sai số ±2%), cát 0,75 m3/m3. */
  const plantWithDesign = async () => {
    const plant = await call('post', station, '/tram-tron', { ma: uniq('TRAM'), ten: 'Trạm trộn giả lập', loaiSanPham: 'BE_TONG_XI_MANG', khoId: warehouseId }, 201);
    const code = uniq('CP');
    const design = await call('post', station, `/tram-tron/${plant.id}/cap-phoi`, { ma: code, tenSanPham: 'Bê tông giả lập', donVi: 'M3', hieuLucTu: '2026-01-01', thanhPhan: [{ vatTuId: cement, khoiLuong: '350', saiSoChoPhep: 200 }, { vatTuId: sand, khoiLuong: '0,75' }] }, 201);
    await call('post', station, `/cap-phoi/${design.id}/duyet`, { soVanBan: 'VB-GL-01/2026', ngayVanBan: '2026-01-01', benDuyet: 'Tư vấn giám sát giả lập' }, 201);
    return { plant, code };
  };
  const header = () => ['Số mẻ', 'Thời điểm', 'Mã cấp phối', 'Khối lượng', cementCode, `Số lô ${cementCode}`, `Thực cân ${sandCode}`];

  beforeAll(async () => {
    t = await createTestApp();
    const projectId = await createProject(t.prisma, 'Dự án giả lập (nhập tệp trạm)');
    station = await createUser(t.prisma, [{ role: 'TRAM_TRUONG', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    warehouseId = (await t.prisma.warehouse.create({ data: { projectId: null, code: uniq('KCTY'), name: 'Kho nguyên liệu trạm giả lập', kind: 'CONG_TY' } })).id;
    cementCode = uniq('XM');
    sandCode = uniq('CAT');
    cement = (await t.prisma.material.create({ data: { code: cementCode, name: 'Xi măng giả lập', unit: 'kg' } })).id;
    sand = (await t.prisma.material.create({ data: { code: sandCode, name: 'Cát vàng giả lập', unit: 'm3' } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M16.4: xem trước tự dò cột, không ghi gì; nhập ghi mẻ nguồn TEP_TRAM cùng hàm sai số với nhập tay; nhập lại cùng tệp thì bỏ qua mẻ trùng và báo', async () => {
    const { plant, code } = await plantWithDesign();
    const buf = await workbook([
      ['TRẠM TRỘN GIẢ LẬP — XUẤT TỪ MÁY TRẠM (dữ liệu giả)'],
      header(),
      ['ME-001', '20/11/2026 07:30', code, 2, 714, 'LO-XM-GL-01', 1.5],
      ['ME-002', new Date(Date.UTC(2026, 10, 20, 9, 45, 0)), code, 1, 360, null, 0.75], // ô ngày giờ Excel; xi măng +2,86% → vượt
      ['ME-001', '20/11/2026 15:00', code, 1, 350, null, 0.75], // trùng số cùng ngày trong tệp
    ]);
    await upload(chief, `/tram-tron/${plant.id}/me-tron/doc-thu`, buf, {}, 403);
    const preview = await upload(station, `/tram-tron/${plant.id}/me-tron/doc-thu`, buf, {}, 201);
    expect(preview).toMatchObject({ trangTinh: 'Bao cao me', dongTieuDe: 2, nguonBanGhep: 'TU_NHAN', loi: [], tongHop: { soDong: 3, soMeMoi: 2, soMeTrung: 1, soMeCanXuLy: 1, soDongLoi: 0 } });
    expect(preview.dong.map((d: { so: string; thoiDiemTron: string; trangThaiDuKien: string | null; trung: string | null; phienBanCapPhoi: number | null }) => [d.so, d.thoiDiemTron, d.trangThaiDuKien, d.trung, d.phienBanCapPhoi])).toEqual([
      ['ME-001', '2026-11-20T07:30:00+07:00', 'BINH_THUONG', null, 1],
      ['ME-002', '2026-11-20T09:45:00+07:00', 'CAN_XU_LY', null, 1],
      ['ME-001', '2026-11-20T15:00:00+07:00', null, 'TRUNG_TRONG_TEP', null],
    ]);
    expect(preview.dong[0].thanhPhan[0]).toMatchObject({ maVatTu: cementCode, vatTuId: cement, dat: '700.0000', thucCan: '714.0000', soLo: 'LO-XM-GL-01', lech: 200, vuot: false });
    expect(await t.prisma.mixBatch.count({ where: { plantId: plant.id } })).toBe(0); // xem trước không ghi

    const done = await upload(station, `/tram-tron/${plant.id}/me-tron/nhap-tep`, buf, {}, 201);
    expect(done).toMatchObject({ daNhap: 2, soMeCanXuLy: 1, daLuuBanGhep: false, boQuaTrung: [{ dongTep: 5, so: 'ME-001', ngay: '2026-11-20', lyDo: 'TRUNG_TRONG_TEP' }] });
    const saved = await t.prisma.mixBatch.findMany({ where: { plantId: plant.id }, include: { components: { orderBy: { sortOrder: 'asc' } } }, orderBy: { mixedAt: 'asc' } });
    expect(saved.map((b) => [b.number, b.source, b.status, b.mixedAt.toISOString()])).toEqual([
      ['ME-001', 'TEP_TRAM', 'BINH_THUONG', '2026-11-20T00:30:00.000Z'],
      ['ME-002', 'TEP_TRAM', 'CAN_XU_LY', '2026-11-20T02:45:00.000Z'],
    ]);
    expect(saved[1].components[0]).toMatchObject({ materialId: cement, exceeded: true, deviationBp: 286 });
    expect(await t.prisma.auditLog.count({ where: { entityType: 'MixingPlant', entityId: plant.id, action: 'NHAP_TEP_TRAM' } })).toBe(1);

    const again = await upload(station, `/tram-tron/${plant.id}/me-tron/nhap-tep`, buf, {}, 201);
    expect(again.daNhap).toBe(0);
    expect(again.boQuaTrung.map((d: { so: string; lyDo: string }) => [d.so, d.lyDo])).toEqual([['ME-001', 'DA_CO'], ['ME-002', 'DA_CO'], ['ME-001', 'DA_CO']]);
    expect(await t.prisma.mixBatch.count({ where: { plantId: plant.id } })).toBe(2);
  });

  it('M16.4: có dòng lỗi (cấp phối không có, thiếu thành phần, mã vật tư lạ) thì không ghi dòng nào; cách ghép cột gửi kèm và lưu để dùng lại', async () => {
    const { plant, code } = await plantWithDesign();
    const bad = await workbook([
      header(),
      ['ME-101', '21/11/2026 07:00', code, 1, 350, null, 0.75],
      ['ME-102', '21/11/2026 08:00', 'CP-KHONG-CO', 1, 350, null, 0.75],
      ['ME-103', '21/11/2026 09:00', code, 1, 350, null, null], // thiếu cát (thành phần của cấp phối)
    ]);
    const res = await upload(station, `/tram-tron/${plant.id}/me-tron/nhap-tep`, bad, {}, 400);
    expect(res.loi).toEqual([`Dòng 3: Trạm chưa có cấp phối mã "CP-KHONG-CO".`, `Dòng 4: Thiếu khối lượng thực cân của vật tư ${sandCode} (thành phần của cấp phối).`]);
    expect(await t.prisma.mixBatch.count({ where: { plantId: plant.id } })).toBe(0);

    // Tệp không có tiêu đề nhận dạng được: phải chỉ rõ dòng tiêu đề và cách ghép cột.
    const odd = await workbook([
      ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
      ['22/11/2026', '06:15', 'ME-201', code, 2, 700, 1.5],
    ]);
    const unknownLayout = await upload(station, `/tram-tron/${plant.id}/me-tron/doc-thu`, odd, {}, 400);
    expect(unknownLayout.message).toContain('Không nhận dạng được dòng tiêu đề');
    const strange = { so: 2, ngay: 0, gio: 1, maCapPhoi: 3, khoiLuong: 4, thanhPhan: [{ maVatTu: 'VT-KHONG-CO', thucCan: 5 }] };
    const unknownCode = await upload(station, `/tram-tron/${plant.id}/me-tron/doc-thu`, odd, { dongTieuDe: '1', banGhep: JSON.stringify(strange) }, 201);
    expect(unknownCode.loi[0]).toBe('Mã vật tư "VT-KHONG-CO" trong cách ghép cột không có trong danh mục vật tư.');
    const mapping = { so: 2, ngay: 0, gio: 1, maCapPhoi: 3, khoiLuong: 4, thanhPhan: [{ maVatTu: cementCode, thucCan: 5 }, { maVatTu: sandCode, thucCan: 6 }] };
    await upload(station, `/tram-tron/${plant.id}/me-tron/doc-thu`, odd, { dongTieuDe: '1', banGhep: '{sai' }, 400);
    const done = await upload(station, `/tram-tron/${plant.id}/me-tron/nhap-tep`, odd, { dongTieuDe: '1', banGhep: JSON.stringify(mapping), luuBanGhep: 'true' }, 201);
    expect(done).toMatchObject({ daNhap: 1, daLuuBanGhep: true });
    const detail = await call('get', station, `/tram-tron/${plant.id}`, undefined, 200);
    expect(detail.mauTepTram).toEqual({ trangTinh: 'Bao cao me', dongTieuDe: 1, banGhep: mapping });
    // Lần sau không gửi cách ghép cột: dùng mẫu đã lưu.
    const next = await workbook([
      ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
      ['23/11/2026', '06:15', 'ME-301', code, 1, 350, 0.75],
    ]);
    const preview = await upload(station, `/tram-tron/${plant.id}/me-tron/doc-thu`, next, {}, 201);
    expect(preview).toMatchObject({ nguonBanGhep: 'DA_LUU', dongTieuDe: 1, tongHop: { soMeMoi: 1 } });
    expect(preview.dong[0].thoiDiemTron).toBe('2026-11-23T06:15:00+07:00');
  });

  it('M16 số 2 (phần nhắc): mẻ CAN_XU_LY sinh nhắc TRAM_TRON không thuộc dự án cho người có TRAM_TRON_GHI, vào hộp thông báo một lần; xử lý xong thì hết nhắc', async () => {
    const { plant, code } = await plantWithDesign();
    const buf = await workbook([header(), ['ME-401', '24/11/2026 07:00', code, 1, 400, null, 0.75]]);
    const done = await upload(station, `/tram-tron/${plant.id}/me-tron/nhap-tep`, buf, {}, 201);
    const batchId = done.meIds[0] as string;
    const board = await call('get', station, '/nhac-han?ngay=2026-11-25&loai=TRAM_TRON', undefined, 200);
    expect(board.cacLoai).toContain('TRAM_TRON');
    const item = board.muc.find((m: { id: string }) => m.id === batchId);
    expect(item).toMatchObject({ loai: 'TRAM_TRON', duAnId: null, khoa: `TRAM_TRON:${batchId}:QUA_HAN`, muc: { kind: 'QUA_HAN', daysLeft: -1 } });
    expect(item.moTa).toContain('ME-401');
    expect(item.moTa).toContain(plant.ma);
    // Trước ngày trộn chưa nhắc; chỉ huy trưởng (không có TRAM_TRON_GHI) không thấy.
    expect((await call('get', station, '/nhac-han?ngay=2026-11-23&loai=TRAM_TRON', undefined, 200)).muc.some((m: { id: string }) => m.id === batchId)).toBe(false);
    expect((await call('get', chief, '/nhac-han?ngay=2026-11-25&loai=TRAM_TRON', undefined, 200)).muc).toEqual([]);

    // Hộp thông báo: trưởng trạm không có DU_AN_XEM vẫn thấy thông báo không thuộc dự án của mình; mở lại không gửi trùng.
    const inbox = await call('get', station, '/thong-bao', undefined, 200);
    const notice = inbox.muc.find((n: { doiTuongId: string }) => n.doiTuongId === batchId);
    expect(notice).toMatchObject({ loai: 'TRAM_TRON', duAnId: null, daDocLuc: null });
    await call('get', station, '/thong-bao', undefined, 200);
    expect(await t.prisma.reminderNotification.count({ where: { userId: station.id, entityId: batchId } })).toBe(1);
    const read = await call('post', station, `/thong-bao/${notice.id}/da-doc`, {}, 201);
    expect(read.id).toBe(notice.id);
    await call('post', chief, `/thong-bao/${notice.id}/da-doc`, {}, 404); // không phải thông báo của mình
    expect((await t.prisma.reminderNotification.findUniqueOrThrow({ where: { id: notice.id } })).readAt).not.toBeNull();

    await call('post', station, `/me-tron/${batchId}/xu-ly`, { cachXuLy: 'Lấy mẫu kiểm tra thêm (giả lập)' }, 201);
    expect((await call('get', station, '/nhac-han?ngay=2026-11-25&loai=TRAM_TRON', undefined, 200)).muc.some((m: { id: string }) => m.id === batchId)).toBe(false);
  });
});
