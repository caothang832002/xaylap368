// SX-7d (docs/73 mục SX-7): xuất Excel sổ theo dõi nội bộ theo dự án — cột theo phiên bản (hiện hành trước, trường chỉ có ở phiên bản cũ
// sau), số giữ 4 chữ số lẻ dạng chữ (không số thực), có/không thành chữ, danh mục thành tên, bản ghi đã hủy chỉ khi `?huy=1`, có nhật ký.
// Dữ liệu giả lập.
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findSensitiveRoute, NON_SENSITIVE_EXPORTS } from '../../app/server/src/access/sensitive-routes.js';
import { exportCell, exportFields, exportFileName, vnDateTimeText, type FieldDef } from '../../app/server/src/internal-forms/internal-form-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

const ROUTE = 'du-an/:projectId/bieu-mau-noi-bo/:formId/ban-ghi/xuat-excel';

describe('SX-7d: hàm xuất sổ nội bộ (không cần cơ sở dữ liệu)', () => {
  it('cột: phiên bản hiện hành trước, trường chỉ có ở phiên bản cũ nối sau, không trùng mã', () => {
    const v2: FieldDef[] = [
      { ma: 'ngay', nhan: 'Ngày đổ', loai: 'NGAY', batBuoc: true },
      { ma: 'kl', nhan: 'Khối lượng', loai: 'SO', batBuoc: true, donVi: 'm3' },
    ];
    const v1: FieldDef[] = [
      { ma: 'kl', nhan: 'KL cũ', loai: 'SO', batBuoc: false },
      { ma: 'ghi_chu', nhan: 'Ghi chú', loai: 'VAN_BAN', batBuoc: false },
    ];
    expect(exportFields(v2, [v1]).map((f) => `${f.ma}:${f.nhan}`)).toEqual(['ngay:Ngày đổ', 'kl:Khối lượng', 'ghi_chu:Ghi chú']);
  });

  it('ô: số giữ chuỗi, có/không thành chữ, ngày dd/mm/yyyy, danh mục thành tên, trường không thuộc phiên bản để trống', () => {
    const so: FieldDef = { ma: 'kl', nhan: 'KL', loai: 'SO', batBuoc: false };
    expect(exportCell(so, '12.3457', undefined)).toBe('12.3457');
    expect(exportCell({ ma: 'd', nhan: 'Đạt', loai: 'CO_KHONG', batBuoc: false }, false, undefined)).toBe('Không');
    expect(exportCell({ ma: 'n', nhan: 'Ngày', loai: 'NGAY', batBuoc: false }, '2026-12-10', undefined)).toBe('10/12/2026');
    expect(exportCell({ ma: 'h', nhan: 'HM', loai: 'DANH_MUC', batBuoc: false, danhMuc: 'HANG_MUC' }, 'x', 'T3 Trụ T3')).toBe('T3 Trụ T3');
    expect(exportCell({ ma: 'h', nhan: 'HM', loai: 'DANH_MUC', batBuoc: false, danhMuc: 'HANG_MUC' }, 'x', undefined)).toBe('(mục đã xóa khỏi danh mục)');
    expect(exportCell(undefined, 'abc', undefined)).toBe('');
    expect(exportCell(so, null, undefined)).toBe('');
    expect(vnDateTimeText(new Date('2026-12-10T17:30:00.000Z'))).toBe('11/12/2026 00:30');
    expect(exportFileName('DA-Cầu Đá', 'SO-BT')).toBe('so-noi-bo-DA-Cau-Da-SO-BT.xlsx');
  });

  it('đường xuất được phân loại là không nhạy cảm (sổ nội bộ không có trường tiền)', () => {
    expect(NON_SENSITIVE_EXPORTS[ROUTE]).toMatch(/không có trường tiền/);
    expect(findSensitiveRoute('GET', `/api/${ROUTE}`)).toBeNull();
  });
});

describe.skipIf(!hasDatabase)('SX-7d: xuất Excel sổ theo dõi nội bộ qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let board: TestUser;
  let engineer: TestUser;
  let accountant: TestUser;
  let outsider: TestUser;
  let formId: string;
  let wbsId: string;
  const code = `SO-${randomUUID().slice(0, 8).toUpperCase()}`;

  const rowsOf = async (user: TestUser, url: string) => {
    const res = await api(t.app, user).get(url).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status, String(res.body)).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toContain(`so-noi-bo-`);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as unknown as ArrayBuffer);
    const texts: string[] = [];
    wb.worksheets[0]!.eachRow((row) => texts.push((row.values as unknown[]).slice(1).map((v) => (v === null || v === undefined ? '' : String(v))).join('|')));
    return texts;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (sổ nội bộ SX-7d)');
    const other = await createProject(t.prisma, 'Dự án giả lập khác (SX-7d)');
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: other }]);
    wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'T3', name: 'Trụ T3 (giả lập)', kind: 'HANG_MUC' } })).id;
    const v1 = {
      ma: code,
      ten: 'Sổ đổ bê tông (giả lập)',
      loai: 'SO_THEO_DOI',
      truong: [
        { ma: 'noi_dung', nhan: 'Nội dung', loai: 'VAN_BAN', batBuoc: true },
        { ma: 'ghi_chu_cu', nhan: 'Ghi chú cũ', loai: 'VAN_BAN', batBuoc: false },
      ],
      vaiTroNhap: ['KY_THUAT_HIEN_TRUONG'],
    };
    formId = ((await api(t.app, board).post('/bieu-mau-noi-bo').send(v1).expect(201)).body as { id: string }).id;
    await api(t.app, engineer).post(`/du-an/${projectId}/bieu-mau-noi-bo/${formId}/ban-ghi`).send({ giaTri: { noi_dung: 'Bản ghi phiên bản 1', ghi_chu_cu: 'ghi chú cũ giả lập' } }).expect(201);
    // Phiên bản 2: bỏ "Ghi chú cũ", thêm khối lượng, có/không, hạng mục.
    await api(t.app, board).put(`/bieu-mau-noi-bo/${formId}`).send({
      ten: v1.ten,
      dangDung: true,
      truong: [
        { ma: 'noi_dung', nhan: 'Nội dung', loai: 'VAN_BAN', batBuoc: true },
        { ma: 'khoi_luong', nhan: 'Khối lượng', loai: 'SO', batBuoc: false, donVi: 'm3' },
        { ma: 'dat', nhan: 'Đạt', loai: 'CO_KHONG', batBuoc: false },
        { ma: 'hang_muc', nhan: 'Hạng mục', loai: 'DANH_MUC', batBuoc: false, danhMuc: 'HANG_MUC' },
      ],
      vaiTroNhap: ['KY_THUAT_HIEN_TRUONG'],
    }).expect(200);
    await api(t.app, engineer).post(`/du-an/${projectId}/bieu-mau-noi-bo/${formId}/ban-ghi`).send({ giaTri: { noi_dung: 'Bản ghi phiên bản 2', khoi_luong: '12,5', dat: true, hang_muc: wbsId } }).expect(201);
    const third = (await api(t.app, engineer).post(`/du-an/${projectId}/bieu-mau-noi-bo/${formId}/ban-ghi`).send({ giaTri: { noi_dung: 'Bản ghi sẽ hủy' } }).expect(201)).body as { id: string };
    await api(t.app, engineer).post(`/ban-ghi-bieu-mau/${third.id}/huy`).send({ lyDo: 'Nhập nhầm (giả lập)' }).expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('người xem được dự án xuất được: cột theo phiên bản, số không đổi sang số thực, danh mục ra tên, không gồm bản đã hủy; có nhật ký', async () => {
    const rows = await rowsOf(accountant, `/du-an/${projectId}/bieu-mau-noi-bo/${formId}/ban-ghi/xuat-excel`);
    const header = rows.find((r) => r.startsWith('Số|'))!;
    expect(header).toBe('Số|Ngày lập|Trạng thái|Phiên bản biểu mẫu|Nội dung|Khối lượng (m3)|Đạt|Hạng mục|Ghi chú cũ|Lý do hủy / trả lại');
    const r1 = rows.find((r) => r.startsWith(`${code}-0001|`))!;
    expect(r1.split('|').slice(2)).toEqual(['Nháp', '1', 'Bản ghi phiên bản 1', '', '', '', 'ghi chú cũ giả lập', '']);
    const r2 = rows.find((r) => r.startsWith(`${code}-0002|`))!;
    expect(r2.split('|').slice(2)).toEqual(['Nháp', '2', 'Bản ghi phiên bản 2', '12.5000', 'Có', 'T3 Trụ T3 (giả lập)', '', '']);
    expect(rows.some((r) => r.startsWith(`${code}-0003|`))).toBe(false);
    expect(rows.join('\n')).toContain('không phải biểu mẫu pháp định');
    expect(await t.prisma.auditLog.count({ where: { entityType: 'InternalForm', entityId: formId, action: 'XUAT_EXCEL', projectId } })).toBe(1);
  });

  it('?huy=1 gồm bản ghi đã hủy kèm lý do; người dự án khác bị chặn; mã sai trả 404', async () => {
    const rows = await rowsOf(engineer, `/du-an/${projectId}/bieu-mau-noi-bo/${formId}/ban-ghi/xuat-excel?huy=1`);
    const r3 = rows.find((r) => r.startsWith(`${code}-0003|`))!;
    expect(r3).toContain('|Đã hủy|');
    expect(r3.endsWith('|Nhập nhầm (giả lập)')).toBe(true);
    expect((await api(t.app, outsider).get(`/du-an/${projectId}/bieu-mau-noi-bo/${formId}/ban-ghi/xuat-excel`)).status).toBe(403);
    expect((await api(t.app, accountant).get(`/du-an/${projectId}/bieu-mau-noi-bo/${randomUUID()}/ban-ghi/xuat-excel`)).status).toBe(404);
    expect((await api(t.app, accountant).get(`/du-an/khong-phai-ma/bieu-mau-noi-bo/${formId}/ban-ghi/xuat-excel`)).status).toBe(404);
  });
});
