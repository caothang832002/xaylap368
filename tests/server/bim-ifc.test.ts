// docs/71: đọc IFC, ghim tồn tại lên phần tử, gắn công việc tiến độ. Bộ xem 3D không chạy trong bài này.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodeIfcString, readIfcElements } from '../../app/server/src/bim/ifc-elements.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const IFC = `ISO-10303-21;
HEADER;
ENDSEC;
DATA;
#10=IFCWALL('0a1b2c3d4e5f6g7h8i9j0k',#5,'Tuong T1',$,$,#20,#21,$);
#11=IFCSLAB('1a1b2c3d4e5f6g7h8i9j0k',#5,'San tang 1',$,$,#20,#21,$);
#12=IFCCARTESIANPOINT((0.,0.,0.));
ENDSEC;
END-ISO-10303-21;
`;

describe('đọc phần tử IFC', () => {
  it('lấy tường và sàn, bỏ điểm hình học', () => {
    const index = readIfcElements(IFC);
    expect(index.truncated).toBe(false);
    expect(index.elements).toEqual([
      { expressId: 10, type: 'IFCWALL', globalId: '0a1b2c3d4e5f6g7h8i9j0k', name: 'Tuong T1' },
      { expressId: 11, type: 'IFCSLAB', globalId: '1a1b2c3d4e5f6g7h8i9j0k', name: 'San tang 1' },
    ]);
  });

  it('trang mô hình và ứng dụng không kéo web-ifc vào bó chính', () => {
    const app = readFileSync(new URL('../../app/web/src/App.tsx', import.meta.url), 'utf8');
    const page = readFileSync(new URL('../../app/web/src/pages/BimPage.tsx', import.meta.url), 'utf8');
    expect(app).not.toMatch(/web-ifc|from 'three'/);
    expect(page).not.toMatch(/from 'web-ifc'|from 'three'/);
    expect(page).toContain("import('../bim/IfcViewport')");
  });
});

describe.skipIf(!hasDatabase)('mô hình IFC (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let engineer: TestUser;
  let modelId: string;
  let issueId: string;
  let taskId: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án BIM giả lập');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }, { role: 'CHI_HUY_TRUONG', projectId }]);
    issueId = (await t.prisma.siteIssue.create({
      data: { projectId, seq: 1, number: uniq('TT'), kind: 'CHAT_LUONG', severity: 'NHE', title: 'Nứt giả lập', location: 'Tường T1', responsibleName: 'Tổ giả lập', dueDate: new Date('2026-12-20T00:00:00.000Z'), createdById: engineer.id },
    })).id;
    const scheduleId = (await t.prisma.schedule.create({ data: { projectId, name: 'Tiến độ giả lập BIM', createdById: engineer.id } })).id;
    taskId = (await t.prisma.scheduleTask.create({
      data: { projectId, scheduleId, name: 'Xây tường giả lập', plannedStart: new Date('2026-12-01T00:00:00.000Z'), plannedEnd: new Date('2026-12-20T00:00:00.000Z'), progressMode: 'NHAP_TAY', createdById: engineer.id },
    })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('tải IFC, ghim tồn tại, gắn công việc; người dự án khác không thấy', async () => {
    const created = (await api(t.app, engineer).upload(`/du-an/${projectId}/mo-hinh`, Buffer.from(IFC), 'tuong.ifc', { ten: 'Tường giả lập' }).expect(201)).body;
    modelId = created.id;
    expect(created.soPhanTu).toBe(2);
    const detail = (await api(t.app, engineer).get(`/mo-hinh/${modelId}`).expect(200)).body;
    expect(detail.phanTu.map((item: { expressId: number }) => item.expressId)).toEqual([10, 11]);
    const pin = (await api(t.app, engineer).post(`/mo-hinh/${modelId}/ghim`, { loai: 'TON_TAI', expressId: 10, globalId: '0a1b2c3d4e5f6g7h8i9j0k', tonTaiId: issueId }).expect(201)).body;
    expect(pin.tieuDe).toMatch(/Nứt giả lập/);
    const link = (await api(t.app, engineer).post(`/mo-hinh/${modelId}/gan-tien-do`, { expressId: 10, congViecId: taskId }).expect(201)).body;
    expect(link.tenCongViec).toBe('Xây tường giả lập');
    const again = (await api(t.app, engineer).post(`/mo-hinh/${modelId}/gan-tien-do`, { expressId: 10, congViecId: taskId }).expect(201)).body;
    expect(again.id).toBe(link.id);
    const otherProject = await createProject(t.prisma);
    const outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProject }]);
    await api(t.app, outsider).get(`/mo-hinh/${modelId}`).expect(404);
    const otherSchedule = (await t.prisma.schedule.create({ data: { projectId: otherProject, name: 'Tiến độ dự án khác' } })).id;
    const otherTask = (await t.prisma.scheduleTask.create({
      data: { projectId: otherProject, scheduleId: otherSchedule, name: 'Việc dự án khác', plannedStart: new Date('2026-12-01T00:00:00.000Z'), plannedEnd: new Date('2026-12-02T00:00:00.000Z'), progressMode: 'NHAP_TAY' },
    })).id;
    await api(t.app, engineer).post(`/mo-hinh/${modelId}/gan-tien-do`, { expressId: 11, congViecId: otherTask }).expect(400);
  });
});

describe('docs/71: giải mã tên tiếng Việt trong tệp IFC (chuỗi STEP)', () => {
  it('giải \\X2\\, \\X4\\, \\X\\, \\S\\, \\\\ và dấu nháy kép', () => {
    expect(decodeIfcString('Th\\X2\\00E2\\X0\\n tr\\X2\\1EE5\\X0\\ T1')).toBe('Thân trụ T1');
    expect(decodeIfcString('\\X2\\0110\\X0\\\\X2\\1EA7\\X0\\u')).toBe('Đầu');
    expect(decodeIfcString('C\\X\\E1')).toBe('Cá');
    expect(decodeIfcString('\\S\\a')).toBe('á');
    expect(decodeIfcString('\\X4\\0001F309\\X0\\')).toBe('🌉');
    expect(decodeIfcString('a\\\\b')).toBe('a\\b');
    expect(decodeIfcString("M\\PA\\\\X2\\1ED1\\X0\\ M1 ''c\\X2\\0169\\X0\\''")).toBe("Mố M1 'cũ'");
  });

  it('chỉ mục phần tử trả tên đã giải mã', () => {
    const text = "#80=IFCCOLUMN('2P2TFv_FnNpvrH7rsA3JgT',#5,'Th\\X2\\00E2\\X0\\n tr\\X2\\1EE5\\X0\\ T1',$,$,#69,#79,'T1-TT',.COLUMN.);";
    expect(readIfcElements(text).elements[0].name).toBe('Thân trụ T1');
  });
});
