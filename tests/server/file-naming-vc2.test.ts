// VC-2 (docs/74): quy ước đặt tên tệp là cấu hình của 368, mặc định tắt. Khi bật, tải lên vẫn thành công; chỉ thêm quyUocTen khi tên lệch.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  checkFileName,
  DEFAULT_FILE_NAME_CONVENTION,
  FILE_NAME_SETTING_KEY,
  fileNameConventionFrom,
  withNamingWarning,
  type FileNameConvention,
} from '../../app/server/src/completion/file-naming.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

const ON: FileNameConvention = {
  dauNgan: '-',
  thuTu: ['DU_AN', 'KHU_VUC_LY_TRINH', 'LOAI', 'BO_MON', 'SO'],
  loai: [{ ma: 'IFC', ten: 'Mô hình IFC' }, { ma: 'BV', ten: 'Bản vẽ' }],
  boMon: [{ ma: 'KC', ten: 'Kết cấu' }],
};

describe('VC-2: so tên tệp', () => {
  it('mặc định tắt; JSON hỏng thì bỏ mục hỏng', () => {
    expect(checkFileName(DEFAULT_FILE_NAME_CONVENTION, 'bat-ky.pdf')).toEqual({ bat: false, khop: true, canhBao: null, tenGoiY: null, mau: '' });
    expect(fileNameConventionFrom(null)).toEqual(DEFAULT_FILE_NAME_CONVENTION);
    expect(fileNameConventionFrom({
      dauNgan: '?',
      thuTu: ['DU_AN', 'DU_AN', 'NO', 'SO'],
      loai: [{ ma: 'ab', ten: 'x' }, { ma: 'IFC', ten: 'Mô hình' }, { ma: 'IFC', ten: 'trùng' }, null, { ma: '!!!', ten: 'hỏng' }],
      boMon: 'không phải danh sách',
    })).toEqual({ dauNgan: '-', thuTu: ['DU_AN', 'SO'], loai: [{ ma: 'AB', ten: 'x' }, { ma: 'IFC', ten: 'Mô hình' }], boMon: [] });
  });

  it('đủ phần, danh mục không phân biệt hoa thường, lý trình có dấu +', () => {
    expect(checkFileName(ON, 'P1-Km1+250-ifc-kc-001.pdf', { duAn: 'P1' })).toMatchObject({ bat: true, khop: true, tenGoiY: null });
    const zoneOnly: FileNameConvention = { ...ON, thuTu: ['KHU_VUC_LY_TRINH'] };
    expect(checkFileName(zoneOnly, 'Km1+250.pdf').khop).toBe(true);
  });

  it('lệch thì gợi ý, không chặn bằng lỗi; mã dự án có dấu ngăn được bỏ khi so', () => {
    const bad = checkFileName(ON, 'tuong.ifc', { duAn: 'DA-ab12' });
    expect(bad.khop).toBe(false);
    expect(bad.tenGoiY).toBe('DAab12-KV-IFC-KC-001.ifc');
    expect(bad.canhBao).toContain('Dự án-Khu vực hoặc lý trình-Loại-Bộ môn-Số');
    expect(checkFileName(ON, 'DAab12-Km1+250-IFC-KC-7.ifc', { duAn: 'DA-ab12' }).khop).toBe(true);
    expect(checkFileName(ON, 'P9-Km1+250-IFC-KC-7.ifc', { duAn: 'DA-ab12' }).tenGoiY).toBe('DAab12-Km1+250-IFC-KC-7.ifc');
  });

  it('dấu chấm ngăn không nuốt đuôi tệp; mã dự án không dùng được thì bỏ qua', () => {
    const dotted: FileNameConvention = { dauNgan: '.', thuTu: ['DU_AN', 'LOAI'], loai: [{ ma: 'IFC', ten: 'Mô hình' }], boMon: [] };
    expect(checkFileName(dotted, 'P1.IFC.pdf').khop).toBe(true);
    expect(checkFileName(dotted, 'P1.pdf').tenGoiY).toBe('DUAN.IFC.pdf');
    const skipped = checkFileName({ ...ON, thuTu: ['DU_AN'] }, 'P1.pdf', { duAn: '---' });
    expect(skipped.khop).toBe(true);
  });

  it('phần số sai và phần trống thì không khớp; cảnh báo null thì không thêm trường', () => {
    expect(checkFileName(ON, 'P1-Km1+250-IFC-KC-A.ifc', { duAn: 'P1' }).khop).toBe(false);
    expect(checkFileName(ON, 'P1--IFC-KC-1.ifc', { duAn: 'P1' }).khop).toBe(false);
    const body = { id: '1' };
    expect(withNamingWarning(body, null)).toBe(body);
  });
});

const IFC = `ISO-10303-21;
HEADER;
ENDSEC;
DATA;
#10=IFCWALL('0a1b2c3d4e5f6g7h8i9j0k',#5,'Tuong T1',$,$,#20,#21,$);
#11=IFCSLAB('1a1b2c3d4e5f6g7h8i9j0k',#5,'San tang 1',$,$,#20,#21,$);
ENDSEC;
END-ISO-10303-21;
`;

describe.skipIf(!hasDatabase)('VC-2: cấu hình và tải lên (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let engineer: TestUser;
  let admin: TestUser;

  const clear = () => t.prisma.appSetting.deleteMany({ where: { key: FILE_NAME_SETTING_KEY } });

  beforeAll(async () => {
    t = await createTestApp();
    await clear();
    projectId = await createProject(t.prisma, 'Dự án quy ước tên tệp giả lập');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
  });

  afterEach(async () => {
    if (t) await clear();
  });

  afterAll(async () => {
    if (t) await clear();
    await t?.close();
  });

  it('mặc định trống; kỹ thuật không sửa được; quản trị sửa, thiếu trường thì giữ cũ; thử tên không ghi nhật ký', async () => {
    expect((await api(t.app, engineer).get('/cau-hinh/quy-uoc-dat-ten-tep').expect(200)).body).toEqual(DEFAULT_FILE_NAME_CONVENTION);
    await api(t.app, engineer).put('/cau-hinh/quy-uoc-dat-ten-tep', { thuTu: ['DU_AN'] }).expect(403);
    await api(t.app, admin).put('/cau-hinh/quy-uoc-dat-ten-tep', { thuTu: ['SAI'] }).expect(400);
    await api(t.app, admin).put('/cau-hinh/quy-uoc-dat-ten-tep', { thuTu: ['SO', 'SO'] }).expect(400);
    const audits = () => t.prisma.auditLog.count({ where: { entityType: 'AppSetting', entityId: FILE_NAME_SETTING_KEY, action: 'SUA' } });
    const before = await audits();
    const saved = (await api(t.app, admin).put('/cau-hinh/quy-uoc-dat-ten-tep', {
      thuTu: ['DU_AN', 'SO'],
      loai: [{ ma: 'IFC', ten: 'Mô hình IFC' }],
    }).expect(200)).body;
    expect(saved).toEqual({ dauNgan: '-', thuTu: ['DU_AN', 'SO'], loai: [{ ma: 'IFC', ten: 'Mô hình IFC' }], boMon: [] });
    expect(await audits()).toBe(before + 1);
    const kept = (await api(t.app, admin).put('/cau-hinh/quy-uoc-dat-ten-tep', { dauNgan: '_' }).expect(200)).body;
    expect(kept).toMatchObject({ dauNgan: '_', thuTu: ['DU_AN', 'SO'], loai: [{ ma: 'IFC', ten: 'Mô hình IFC' }] });
    const marks = await audits();
    const tried = (await api(t.app, engineer).post('/cau-hinh/quy-uoc-dat-ten-tep/kiem-tra', { tenTep: 'a.pdf', duAn: 'P1' }).expect(201)).body;
    expect(tried.tenGoiY).toBe('P1_001.pdf');
    expect(tried.khop).toBe(false);
    expect(await audits()).toBe(marks);
    await api(t.app, engineer).post('/cau-hinh/quy-uoc-dat-ten-tep/kiem-tra', {}).expect(400);
    const off = (await api(t.app, admin).put('/cau-hinh/quy-uoc-dat-ten-tep', { thuTu: [] }).expect(200)).body;
    expect(off.thuTu).toEqual([]);
    expect((await api(t.app, engineer).post('/cau-hinh/quy-uoc-dat-ten-tep/kiem-tra', { tenTep: 'a.pdf' }).expect(201)).body).toEqual({
      bat: false, khop: true, canhBao: null, tenGoiY: null, mau: '',
    });
  });

  it('tải IFC lệch tên vẫn 201; chỉ có quyUocTen khi quy ước bật và tên không khớp', async () => {
    const code = `P${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    await t.prisma.project.update({ where: { id: projectId }, data: { code } });
    const upload = (name: string) => api(t.app, engineer).upload(`/du-an/${projectId}/mo-hinh`, Buffer.from(IFC), name, { ten: 'Mô hình giả lập' });
    const off = (await upload('tuong.ifc').expect(201)).body;
    expect(off.quyUocTen).toBeUndefined();
    expect(off.soPhanTu).toBe(2);
    await api(t.app, admin).put('/cau-hinh/quy-uoc-dat-ten-tep', {
      dauNgan: '-',
      thuTu: ['DU_AN', 'LOAI', 'SO'],
      loai: [{ ma: 'IFC', ten: 'Mô hình IFC' }],
    }).expect(200);
    const bad = (await upload('tuong.ifc').expect(201)).body;
    expect(bad.soPhanTu).toBe(2);
    expect(bad.quyUocTen.khop).toBe(false);
    expect(bad.quyUocTen.tenGoiY).toBe(`${code}-IFC-001.ifc`);
    const good = (await upload(`${code}-IFC-001.ifc`).expect(201)).body;
    expect(good.quyUocTen).toBeUndefined();
    expect(good.soPhanTu).toBe(2);
    await api(t.app, admin).put('/cau-hinh/quy-uoc-dat-ten-tep', { thuTu: [] }).expect(200);
    expect((await upload('tuong.ifc').expect(201)).body.quyUocTen).toBeUndefined();
  });
});
