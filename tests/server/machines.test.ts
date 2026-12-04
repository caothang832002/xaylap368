// M13-4 (docs/49 mục 3.3, 4.2, 4.11, 4.12, 10): máy thi công — hồ sơ máy toàn công ty, đơn giá giờ máy có hiệu lực (che với người
// không có DON_GIA_NOI_BO_XEM), đồng hồ giờ máy (chỉ thêm, nhỏ hơn số trước thì cảnh báo, thay đồng hồ có lý do), kiểm định gắn máy
// (bảng kiểm định của M7, đúng một trong hai thiết bị/máy, nhắc KIEM_DINH tính cả máy), giờ máy trên thẻ chấm công và bài kiểm thử
// bắt buộc 6 (cảnh báo, không chặn: máy hỏng có giờ chạy, hết kiểm định PL-11, người vận hành thiếu chứng chỉ PL-54; phần "không được
// điều động" là việc M13-8). Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { INITIAL_RULES } from '../../app/server/src/legal/initial-rules.js';
import { DEFAULT_MACHINE_CONFIG, machineConfigOf, machineRateAt, meterMismatch, meterWarning, operatorCertificateProblem, parseMeter } from '../../app/server/src/machines/machine-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('M13-4: hàm thuần của máy thi công', () => {
  it('đơn giá giờ máy hiệu lực tại ngày: mới nhất không quá ngày tra, cùng ngày thì dòng ghi sau thắng; chưa có thì null', () => {
    const rates = [
      { id: 'a', effectiveFrom: d('2026-01-01'), amount: 300_000n, createdAt: new Date(1) },
      { id: 'b', effectiveFrom: d('2026-06-01'), amount: 350_000n, createdAt: new Date(2) },
      { id: 'c', effectiveFrom: d('2026-06-01'), amount: 360_000n, createdAt: new Date(3) },
      { id: 'e', effectiveFrom: d('2027-01-01'), amount: 400_000n, createdAt: new Date(4) },
    ];
    expect(machineRateAt(rates, d('2026-05-31'))?.id).toBe('a');
    expect(machineRateAt(rates, d('2026-06-01'))?.id).toBe('c');
    expect(machineRateAt(rates, d('2025-12-31'))).toBeNull();
  });

  it('đồng hồ: nhỏ hơn số trước thì cảnh báo (thay đồng hồ thì không); giờ chạy lệch (cuối − đầu) quá 0,5 giờ thì cảnh báo, máy theo km chỉ soát cuối < đầu', () => {
    expect(parseMeter('1250,5')).toBe(12_505_000n);
    expect(parseMeter('-1')).toBeNull();
    expect(meterWarning(12_505_000n, 12_000_000n, false)).toBe('Số đồng hồ 1200 nhỏ hơn số trước 1250,5. Nếu đã thay đồng hồ, hãy ghi lại với lý do "thay đồng hồ".');
    expect([meterWarning(12_505_000n, 12_000_000n, true), meterWarning(null, 1n, false), meterWarning(10n, 10n, false)]).toEqual([null, null, null]);
    const line = (start: string, end: string, runMinutes: number) => ({ meterStart: parseMeter(start), meterEnd: parseMeter(end), runMinutes });
    expect(meterMismatch(line('1000', '1008', 480), 'GIO_MAY', 30)).toBeNull();
    expect(meterMismatch(line('1000', '1008,5', 480), 'GIO_MAY', 30)).toBeNull(); // lệch đúng 0,5 giờ: chưa quá
    expect(meterMismatch(line('1000', '1009', 480), 'GIO_MAY', 30)).toBe('giờ chạy 8 giờ lệch số đồng hồ (cuối − đầu) 9 giờ');
    expect(meterMismatch(line('1000', '990', 60), 'GIO_MAY', 30)).toBe('số đồng hồ cuối ca 990 nhỏ hơn đầu ca 1000');
    expect(meterMismatch(line('5000', '5120', 480), 'KM', 30)).toBeNull();
    expect(meterMismatch({ meterStart: null, meterEnd: parseMeter('1'), runMinutes: 480 }, 'GIO_MAY', 30)).toBeNull();
  });

  it('PL-54: không có chứng chỉ loại máy, hoặc mọi chứng chỉ loại đó hết hạn tại ngày thẻ thì cảnh báo; không ghi hạn coi là còn hạn', () => {
    const at = d('2026-11-10');
    expect(operatorCertificateProblem([], 'Máy đào', at)).toBe('không có chứng chỉ vận hành loại máy "Máy đào"');
    expect(operatorCertificateProblem([{ loaiMay: 'Máy lu' }], 'Máy đào', at)).toBe('không có chứng chỉ vận hành loại máy "Máy đào"');
    expect(operatorCertificateProblem([{ loaiMay: ' máy đào ', hetHan: '2026-11-09' }], 'Máy đào', at)).toBe('chứng chỉ vận hành loại máy "Máy đào" đã hết hạn từ ngày 09/11/2026');
    expect(operatorCertificateProblem([{ loaiMay: 'Máy đào', hetHan: '2026-11-10' }], 'Máy đào', at)).toBeNull();
    expect(operatorCertificateProblem([{ loaiMay: 'Máy đào', hetHan: null }], 'Máy đào', at)).toBeNull();
  });

  it('cấu hình mặc định theo ví dụ của đặc tả; quy tắc PL-11 (máy), PL-54 nạp sẵn ở mức cảnh báo, không có quy tắc CHAN', () => {
    expect(machineConfigOf(null)).toEqual(DEFAULT_MACHINE_CONFIG);
    expect(machineConfigOf({ phutLechDongHoChoPhep: -5 })).toEqual(DEFAULT_MACHINE_CONFIG);
    expect(DEFAULT_MACHINE_CONFIG.phutLechDongHoChoPhep).toBe(30);
    const pl54 = INITIAL_RULES.find((r) => r.code === 'PL-54-CHUNG-CHI-VAN-HANH')!;
    expect(pl54).toMatchObject({ legalStatus: 'CHUA_DOI_CHIEU', params: {} });
    expect(INITIAL_RULES.find((r) => r.code === 'PL-11-KIEM-DINH-MAY')).toBeDefined();
  });
});

describe.skipIf(!hasDatabase)('M13-4: máy thi công qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let equipmentDept: TestUser; // phòng thiết bị (toàn công ty)
  let accountant: TestUser;
  let chief: TestUser;
  let engineer: TestUser;
  let foreman: TestUser;
  let legal: TestUser;
  let wbsId: string;

  const call = async (method: 'post' | 'patch' | 'put', user: TestUser, url: string, body: object, status: number) => {
    const res = await api(t.app, user)[method](url).send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const machineBody = (extra: object = {}) => ({ ma: uniq('MAY'), ten: 'Máy đào bánh xích giả lập', loaiMay: 'Máy đào', soHuu: 'CUA_368', cachDo: 'GIO_MAY', canKiemDinh: true, ...extra });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (máy thi công)');
    equipmentDept = await createUser(t.prisma, [{ role: 'PHONG_THIET_BI', projectId: null }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    foreman = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    legal = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId: null }]);
    wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('HM'), name: 'Nền đường giả lập', kind: 'TRU' } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('hồ sơ máy: phòng thiết bị lập, sửa, đổi trạng thái; loại máy phải trong danh mục; mã trùng bị từ chối; đội trưởng xem được nhưng không sửa; người không liên quan không xem', async () => {
    const body = machineBody({ dinhMucNhienLieu: '12,5', bienSo: '29C-000.00 (giả lập)' });
    const created = await call('post', equipmentDept, '/may', body, 201);
    expect(created).toMatchObject({ ma: body.ma, loaiMay: 'Máy đào', soHuu: 'CUA_368', cachDo: 'GIO_MAY', trangThai: 'SAN_SANG', dinhMucNhienLieu: '12.5000', canKiemDinh: true, donGiaHienHanh: null });
    await call('post', equipmentDept, '/may', body, 409);
    const bad = await call('post', equipmentDept, '/may', machineBody({ loaiMay: 'Tàu vũ trụ' }), 400);
    expect(bad.chiTiet).toEqual(['Loại máy "Tàu vũ trụ" chưa có trong danh mục loại máy (cấu hình máy thi công).']);
    await call('post', foreman, '/may', machineBody(), 403);
    expect((await api(t.app, foreman).get('/may').expect(200)).body.some((m: { id: string }) => m.id === created.id)).toBe(true);
    await api(t.app, legal).get('/may').expect(403);
    const broken = await call('patch', equipmentDept, `/may/${created.id}`, { trangThai: 'HONG' }, 200);
    expect(broken.trangThai).toBe('HONG');
    await call('patch', equipmentDept, `/may/${created.id}`, { trangThai: 'DA_TRA' }, 400); // máy của 368 không "trả"
    expect(await t.prisma.auditLog.count({ where: { entityType: 'Machine', entityId: created.id } })).toBe(2);
  });

  it('đơn giá giờ máy: chỉ người có DON_GIA_NOI_BO_XEM thêm, xem; người khác nhận null trong danh sách và bị từ chối ở đường dẫn đơn giá; dòng đã hiệu lực không xóa', async () => {
    const machine = await call('post', equipmentDept, '/may', machineBody(), 201);
    await call('post', equipmentDept, `/may/${machine.id}/don-gia`, { tuNgay: '2026-01-01', soTien: '350000', donVi: 'GIO' }, 403);
    const rate = await call('post', accountant, `/may/${machine.id}/don-gia`, { tuNgay: '2026-01-01', soTien: '350000', donVi: 'GIO' }, 201);
    expect(rate).toMatchObject({ tuNgay: '2026-01-01', soTien: '350000', donVi: 'GIO', daGomNhienLieu: false });
    const future = await call('post', accountant, `/may/${machine.id}/don-gia`, { tuNgay: '2099-01-01', soTien: '500000', donVi: 'GIO' }, 201);
    const seen = (await api(t.app, accountant).get(`/may/${machine.id}`).expect(200)).body;
    expect(seen).toMatchObject({ duocXemDonGia: true, donGiaHienHanh: '350000', donViDonGia: 'GIO' });
    expect(seen.donGia).toHaveLength(2);
    const hidden = (await api(t.app, chief).get(`/may/${machine.id}`).expect(200)).body;
    expect(hidden).toMatchObject({ duocXemDonGia: false, donGiaHienHanh: null, donGia: null });
    expect(JSON.stringify(hidden)).not.toContain('350000');
    await api(t.app, chief).get(`/may/${machine.id}/don-gia`).expect(403);
    await api(t.app, foreman).get(`/may/${machine.id}/don-gia`).expect(403);
    await api(t.app, accountant).delete(`/don-gia-may/${rate.id}`).expect(409);
    await api(t.app, accountant).delete(`/don-gia-may/${future.id}`).expect(200);
  });

  it('đồng hồ giờ máy: chỉ thêm; nhỏ hơn số trước thì ghi kèm cảnh báo; thay đồng hồ phải có lý do và tính lại từ mốc mới; máy chấm theo ca không có đồng hồ', async () => {
    const machine = await call('post', equipmentDept, '/may', machineBody(), 201);
    expect((await call('post', foreman, `/may/${machine.id}/dong-ho`, { soDongHo: '1250,5' }, 201)).canhBao).toBeNull();
    const lower = await call('post', foreman, `/may/${machine.id}/dong-ho`, { soDongHo: 1200 }, 201);
    expect(lower.canhBao).toContain('nhỏ hơn số trước 1250,5');
    await call('post', foreman, `/may/${machine.id}/dong-ho`, { soDongHo: 5, thayDongHo: true }, 400);
    const reset = await call('post', foreman, `/may/${machine.id}/dong-ho`, { soDongHo: 5, thayDongHo: true, lyDo: 'Thay đồng hồ (giả lập)' }, 201);
    expect(reset).toMatchObject({ canhBao: null, thayDongHo: true });
    expect((await call('post', foreman, `/may/${machine.id}/dong-ho`, { soDongHo: 12 }, 201)).canhBao).toBeNull();
    const detail = (await api(t.app, chief).get(`/may/${machine.id}`).expect(200)).body;
    expect(detail.dongHoHienTai).toBe('12.0000');
    expect(detail.dongHo.map((m: { soDongHo: string }) => m.soDongHo)).toEqual(['12.0000', '5.0000', '1200.0000', '1250.5000']);
    await call('post', legal, `/may/${machine.id}/dong-ho`, { soDongHo: 13 }, 403);
    const perShift = await call('post', equipmentDept, '/may', machineBody({ cachDo: 'CA' }), 201);
    await call('post', foreman, `/may/${perShift.id}/dong-ho`, { soDongHo: 1 }, 400);
  });

  it('kiểm định của máy: ghi vào bảng kiểm định của M7 theo dự án; hết hạn thì "không đủ điều kiện sử dụng" và vào nhắc KIEM_DINH của dự án; bảng giữ đúng một trong hai thiết bị/máy', async () => {
    const machine = await call('post', equipmentDept, '/may', machineBody(), 201);
    expect((await api(t.app, chief).get(`/may/${machine.id}`).expect(200)).body.dieuKienSuDung).toMatchObject({ duDieuKienSuDung: false, lyDo: ['Chưa có kết quả kiểm định.'] });
    await call('post', chief, `/may/${machine.id}/kiem-dinh`, { duAnId: projectId, loaiKiemDinh: 'An toàn kỹ thuật', soGiayChungNhan: 'KD-GL-01', toChucKiemDinh: 'Trung tâm kiểm định giả lập', ngayKiemDinh: '2025-10-01', hanKiemDinh: '2026-10-31', ketQua: 'DAT' }, 403);
    const after = await call('post', equipmentDept, `/may/${machine.id}/kiem-dinh`, { duAnId: projectId, loaiKiemDinh: 'An toàn kỹ thuật', soGiayChungNhan: 'KD-GL-01', toChucKiemDinh: 'Trung tâm kiểm định giả lập', ngayKiemDinh: '2025-10-01', hanKiemDinh: '2026-10-31', ketQua: 'DAT' }, 201);
    expect(after).toMatchObject({ kiemDinhConHanDen: '2026-10-31', kiemDinh: [{ loaiKiemDinh: 'An toàn kỹ thuật', hanKiemDinh: '2026-10-31', duAnId: projectId }] });
    expect(after.dieuKienSuDung.duDieuKienSuDung).toBe(false); // hôm nay đã qua 31/10/2026
    const board = (await api(t.app, chief).get(`/nhac-han?ngay=2026-11-28&duAnId=${projectId}&loai=KIEM_DINH`).expect(200)).body.muc as { loai: string; moTa: string; muc: { kind: string } }[];
    expect(board.filter((m) => m.moTa.includes(machine.ma))).toMatchObject([{ loai: 'KIEM_DINH', muc: { kind: 'QUA_HAN' } }]);
    expect(board.find((m) => m.moTa.includes(machine.ma))!.moTa).toContain('máy không đủ điều kiện sử dụng');
    // Người của dự án khác không thấy dòng nhắc kiểm định máy ghi ở dự án này.
    const otherProject = await createProject(t.prisma, 'Dự án khác giả lập (máy)');
    const otherChief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProject }]);
    const otherBoard = (await api(t.app, otherChief).get('/nhac-han?ngay=2026-11-28&loai=KIEM_DINH').expect(200)).body.muc as { moTa: string }[];
    expect(otherBoard.some((m) => m.moTa.includes(machine.ma))).toBe(false);
    // Ràng buộc của bảng: không được thiếu cả hai hay có cả hai.
    const base = { projectId, inspectionType: 'X', certificateNumber: 'X', inspectorName: 'X', inspectedDate: d('2026-01-01'), expiryDate: d('2027-01-01') };
    await expect(t.prisma.equipmentInspection.create({ data: base })).rejects.toThrow();
    const equipment = await t.prisma.equipment.create({ data: { projectId, code: uniq('TB'), name: 'Vận thăng giả lập', requiresInspection: true } });
    await expect(t.prisma.equipmentInspection.create({ data: { ...base, equipmentId: equipment.id, machineId: machine.id } })).rejects.toThrow();
  });

  it('bài 6: giờ máy trên thẻ chấm công — cảnh báo không chặn: máy hỏng có giờ chạy, hết kiểm định (PL-11), người vận hành thiếu chứng chỉ (PL-54), lệch đồng hồ; giờ chờ phải có lý do; duyệt xong ghi số đồng hồ', async () => {
    const broken = await call('post', equipmentDept, '/may', machineBody({ ten: 'Máy đào hỏng giả lập' }), 201);
    await call('patch', equipmentDept, `/may/${broken.id}`, { trangThai: 'HONG' }, 200);
    await call('post', equipmentDept, `/may/${broken.id}/kiem-dinh`, { duAnId: projectId, loaiKiemDinh: 'An toàn kỹ thuật', soGiayChungNhan: 'KD-GL-02', toChucKiemDinh: 'Trung tâm kiểm định giả lập', ngayKiemDinh: '2025-10-01', hanKiemDinh: '2026-10-31', ketQua: 'DAT' }, 201);
    const fine = await call('post', equipmentDept, '/may', machineBody({ ten: 'Máy lu giả lập', loaiMay: 'Máy lu', canKiemDinh: false }), 201);
    const crew = await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ máy giả lập', kind: 'CUA_368', costMode: 'THEO_CONG' } });
    const noCert = await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Lái máy chưa chứng chỉ giả lập', trade: 'Lái máy', kind: 'BIEN_CHE', crewId: crew.id } });
    const certified = await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Lái máy có chứng chỉ giả lập', trade: 'Lái máy', kind: 'BIEN_CHE', crewId: crew.id } });
    // M23-6b: chứng chỉ vận hành máy ở bảng chứng chỉ chung (chủ thể công nhân).
    await t.prisma.employeeCertificate.create({ data: { workerId: certified.id, certType: 'VAN_HANH_MAY', machineType: 'Máy lu', number: 'CC-GL-01', expiryDate: new Date('2030-01-01T00:00:00.000Z') } });
    const people = [noCert.id, certified.id].map((id) => ({ congNhanId: id, coMat: 'CO_MAT', phutThuong: 480 }));
    const labor = [noCert.id, certified.id].map((id) => ({ congNhanId: id, hangMucId: wbsId, phutThuong: 480 }));
    const body = {
      khoaDongBo: uniq('khoa-may'), ngay: '2026-11-10', ca: 'CA_NGAY', toDoiId: crew.id, congNhan: people, phanBo: labor,
      may: [
        { mayId: broken.id, nguoiVanHanhId: noCert.id, hangMucId: wbsId, dongHoDau: '1000', dongHoCuoi: '1009', phutChay: 480 },
        { mayId: fine.id, nguoiVanHanhId: certified.id, hangMucId: wbsId, phutChay: 360, phutCho: 60, lyDoCho: 'Chờ vật tư' },
      ],
    };
    // Giờ chờ không có lý do: báo lỗi theo dòng, không lưu.
    const bad = await call('post', engineer, `/du-an/${projectId}/cham-cong`, { ...body, khoaDongBo: uniq('khoa-may'), may: [{ mayId: fine.id, phutCho: 60 }] }, 400);
    expect(bad.chiTiet).toEqual(['Dòng máy 1: có giờ chờ thì phải ghi lý do chờ.']);

    const sheet = await call('post', engineer, `/du-an/${projectId}/cham-cong`, body, 201);
    expect(sheet.may).toMatchObject([
      { mayId: broken.id, maMay: broken.ma, nguoiVanHanh: 'Lái máy chưa chứng chỉ giả lập', dongHoDau: '1000.0000', dongHoCuoi: '1009.0000', phutChay: 480, phutCho: 0 },
      { mayId: fine.id, nguoiVanHanh: 'Lái máy có chứng chỉ giả lập', phutChay: 360, phutCho: 60, lyDoCho: 'Chờ vật tư' },
    ]);
    expect(sheet.loi).toEqual([]); // cảnh báo máy không chặn
    const warnings = sheet.canhBao as string[];
    expect(warnings).toEqual(expect.arrayContaining([
      `Máy ${broken.ma} – Máy đào hỏng giả lập đang hỏng mà có giờ chạy trên thẻ.`,
      expect.stringMatching(new RegExp(`^Máy ${broken.ma} – Máy đào hỏng giả lập: Kiểm định An toàn kỹ thuật hết hạn từ ngày 31/10/2026\\. Không đủ điều kiện sử dụng mà có giờ chạy \\(PL-11, chỉ cảnh báo\\)\\.$`)),
      `Dòng máy 1 (${broken.ma}): giờ chạy 8 giờ lệch số đồng hồ (cuối − đầu) 9 giờ.`,
      `Lái máy chưa chứng chỉ giả lập vận hành máy ${broken.ma}: không có chứng chỉ vận hành loại máy "Máy đào" (PL-54, chỉ cảnh báo).`,
    ]));
    expect(warnings.some((w) => w.includes('Lái máy có chứng chỉ'))).toBe(false);

    const sent = (await api(t.app, engineer).post(`/cham-cong/${sheet.id}/gui-duyet`).expect(201)).body;
    const legal = sent.kiemTraPhapLy as { maQuyTac: string; ketQua: string }[];
    expect(legal.filter((k) => k.maQuyTac === 'PL-11-KIEM-DINH-MAY').map((k) => k.ketQua)).toEqual(['CANH_BAO']);
    expect(legal.filter((k) => k.maQuyTac === 'PL-54-CHUNG-CHI-VAN-HANH').map((k) => k.ketQua).sort()).toEqual(['CANH_BAO', 'DAT']);
    expect(legal.every((k) => k.ketQua !== 'CHAN')).toBe(true);

    const approved = (await api(t.app, chief).post(`/cham-cong/${sheet.id}/duyet`).expect(201)).body;
    expect(approved.trangThai).toBe('DA_DUYET'); // cảnh báo, vẫn duyệt được
    const readings = await t.prisma.machineMeterReading.findMany({ where: { machineId: broken.id } });
    expect(readings.map((r) => [r.value.toFixed(4), r.source, r.sourceId])).toEqual([['1009.0000', 'THE_CHAM_CONG', sheet.id]]);
    expect(await t.prisma.machineMeterReading.count({ where: { machineId: fine.id } })).toBe(0); // không ghi số đồng hồ thì không thêm
    // Máy thuộc dự án nào cũng được dùng trên thẻ; người ngoài dự án không thấy giờ máy của thẻ (lớp lọc phạm vi).
    const outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: await createProject(t.prisma, 'Dự án ngoài giả lập') }]);
    await api(t.app, outsider).get(`/cham-cong/${sheet.id}`).expect(404);
  });
});
