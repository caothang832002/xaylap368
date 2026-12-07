// Nhập công trình từ tệp JSON nằm ngoài kho (app/server/src/seed/import-projects.ts). Dữ liệu trong bài kiểm thử là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { insideRepo } from '../../app/server/src/seed/import-projects-cli.js';
import { daysBetween, importProjects, investorCode, type ImportFile } from '../../app/server/src/seed/import-projects.js';
import { httpApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, createUser, hasDatabase, type TestApp } from './helpers/app.js';

describe('nhập công trình: phần thuần', () => {
  it('mã chủ đầu tư bỏ dấu; số ngày giữa hai ngày; chặn tệp trong kho', () => {
    expect(investorCode('Ban QLDA Giao thông Giả Lập')).toBe('CDT-BAN-QLDA-GIAO-THONG-GIA-LAP');
    expect(investorCode('Cty ĐCT VĐ4')).toBe('CDT-CTY-DCT-VD4');
    expect(daysBetween('2026-01-01', '2026-01-31')).toBe(30);
    expect(daysBetween('2026-01-31', '2026-01-01')).toBeNull();
    expect(insideRepo('/kho/data/a.json', '/kho')).toBe(true);
    expect(insideRepo('/cau-hinh/a.json', '/kho')).toBe(false);
  });
});

describe.skipIf(!hasDatabase)('nhập công trình qua API', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it('tạo chủ đầu tư, dự án, hợp đồng hiệu lực đúng giá trị; công trình chưa có giá trị chỉ tạo dự án; chạy lại không trùng', async () => {
    const port = (t.app.getHttpServer().address() as { port: number }).port;
    const api = httpApiClient(`http://127.0.0.1:${port}/api`);
    const admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const editor = await createUser(t.prisma, []);
    const approver = await createUser(t.prisma, []);
    const sfx = Date.now().toString(36).toUpperCase();
    if (!(await t.prisma.partner.findFirst({ where: { isInternal: true } }))) {
      await api.call('POST', '/doi-tac', { ma: `GL368-${sfx}`, ten: 'Pháp nhân 368 giả lập', vaiTro: ['THANH_VIEN_LIEN_DANH'], laPhapNhan368: true }, admin.token);
    }
    const file: ImportFile = {
      nguon: 'bảng giả lập',
      congTrinh: [
        { ma: `GTA${sfx}`, ten: 'Cầu Giả Lập A', chuDauTu: `Ban QLDA Giả Lập ${sfx}`, batDau: '2025-08-12', ketThuc: '2027-02-03', giaTriHopDong: '558564000000' },
        { ma: `GTB${sfx}`, ten: 'Đường Giả Lập B', chuDauTu: `Ban QLDA Giả Lập ${sfx}`, batDau: null, ketThuc: null, giaTriHopDong: null },
      ],
    };
    const actors = { admin: admin.token, contractEditor: { id: editor.id, token: editor.token }, contractApprover: { id: approver.id, token: approver.token } };
    expect(await importProjects(api, actors, file)).toEqual([
      { ma: `GTA${sfx}`, ketQua: 'DA_TAO', hopDong: 'DA_HIEU_LUC' },
      { ma: `GTB${sfx}`, ketQua: 'DA_TAO', hopDong: 'KHONG_CO_GIA_TRI' },
    ]);
    const a = await t.prisma.project.findUniqueOrThrow({ where: { code: `GTA${sfx}` }, include: { investor: true } });
    expect(a.investor?.name).toBe(`Ban QLDA Giả Lập ${sfx}`);
    const contract = await t.prisma.contract.findFirstOrThrow({ where: { projectId: a.id }, include: { versions: true } });
    expect(contract.versions[0]).toMatchObject({ status: 'HIEU_LUC', value: 558564000000n });
    expect(contract.versions[0]!.approvedById).toBe(approver.id);
    expect(await t.prisma.partner.count({ where: { name: `Ban QLDA Giả Lập ${sfx}` } })).toBe(1);

    expect((await importProjects(api, actors, file)).map((r) => r.ketQua)).toEqual(['DA_CO', 'DA_CO']);
    expect(await t.prisma.contract.count({ where: { projectId: a.id } })).toBe(1);
  });
});
