// M26-5 (docs/58 mục C.3, C.6 số 5): hai mẫu giả lập cầu và đường tạo được dự án đủ cây;
// tạo hai lần không đụng mã; nạp mẫu lần hai thì bỏ qua mã đã có.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { forbiddenContentKeys, ProjectTemplateContent } from '../../app/server/src/projects/template-content.js';
import { loadSampleTemplates, readSampleTemplates, SAMPLE_DISCLAIMER, type TemplateSeedApi } from '../../app/server/src/seed/sample-templates.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const directory = resolve(dirname(fileURLToPath(import.meta.url)), '../../data/gia-lap/du-an-mau');

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

describe('M26-5: tệp mẫu giả lập cầu và đường', () => {
  it('đúng hai mẫu, có câu minh họa, không có đơn giá hay hao phí kiểu định mức', () => {
    const names = readdirSync(directory).filter((name) => name.endsWith('.json')).sort();
    expect(names).toEqual(['cau-be-tong-cot-thep.json', 'duong-be-tong-nhua.json']);
    for (const name of names) {
      const raw = readFileSync(resolve(directory, name), 'utf8');
      expect(raw).not.toMatch(/donGia|soTien|unitPrice|thanhTien/);
      expect(raw).toContain(SAMPLE_DISCLAIMER);
    }
    const samples = readSampleTemplates();
    expect(samples.map((sample) => sample.ma)).toEqual(['MAU-CAU-GIAN-DON', 'MAU-DUONG-CAP-III']);
    expect(samples[0]?.linhVuc).toBe('GT_CAU');
    expect(samples[1]?.linhVuc).toBe('GT_DUONG');
    expect(samples[1]?.ten).toContain('cấp III');
    expect(samples[1]?.moTa).toMatch(/không phải định mức đường cấp III/);
    for (const sample of samples) {
      expect(sample.moTa).toContain(SAMPLE_DISCLAIMER);
      expect(forbiddenContentKeys(sample.noiDung)).toEqual([]);
      expect(sample.noiDung.tyLeDuToan.reduce((sum, row) => sum + row.tyLePhanVan, 0)).toBe(10_000);
      expect(sample.noiDung.dinhMuc.map((row) => row.haoPhi)).not.toContain('320');
      expect(sample.noiDung.dinhMuc.map((row) => row.haoPhi)).not.toContain('5.5');
      expect(sample.noiDung.kiemTraAnToan).toEqual([]);
    }
  });

  it('nạp lần hai thì bỏ qua cả hai mã, không tạo thêm', async () => {
    const stored: { ma: string; id: string }[] = [];
    let next = 0;
    const calls: string[] = [];
    const client: TemplateSeedApi = {
      async call(method, path, body) {
        calls.push(`${method} ${path}`);
        if (method === 'GET' && path === '/du-an-mau') return stored.map((row) => ({ ma: row.ma, id: row.id }));
        if (method === 'POST' && path === '/du-an-mau') {
          const ma = (body as { ma: string }).ma;
          if (stored.some((row) => row.ma === ma)) throw new Error('trùng mã');
          const id = `mau-${++next}`;
          stored.push({ ma, id });
          return { id, ma };
        }
        if (method === 'POST' && path.endsWith('/bat-dau-dung')) return { trangThai: 'DANG_DUNG' };
        throw new Error(`${method} ${path}`);
      },
    };
    const first = await loadSampleTemplates(client, 'tok');
    expect(first.nap).toEqual(['MAU-CAU-GIAN-DON', 'MAU-DUONG-CAP-III']);
    expect(first.boQua).toEqual([]);
    expect(stored).toHaveLength(2);
    const second = await loadSampleTemplates(client, 'tok');
    expect(second.nap).toEqual([]);
    expect(second.boQua).toEqual(['MAU-CAU-GIAN-DON', 'MAU-DUONG-CAP-III']);
    expect(stored).toHaveLength(2);
    expect(calls.filter((call) => call.startsWith('POST /du-an-mau/'))).toHaveLength(2);
  });
});

describe.skipIf(!hasDatabase)('M26-5, C.6 số 5: hai mẫu nạp sẵn tạo được dự án, tạo hai lần không đụng mã', () => {
  let t: TestApp;
  let admin: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  async function ensureReady(sample: ReturnType<typeof readSampleTemplates>[number]): Promise<string> {
    const http = api(t.app, admin);
    const existing = await t.prisma.projectTemplate.findUnique({ where: { code: sample.ma } });
    if (!existing) {
      const created = await http.post('/du-an-mau', {
        ma: sample.ma, ten: sample.ten, moTa: sample.moTa, linhVuc: sample.linhVuc, noiDung: sample.noiDung,
      }).expect(201);
      await http.post(`/du-an-mau/${created.body.id}/bat-dau-dung`).expect(201);
      return created.body.id as string;
    }
    let status = existing.status;
    if (status === 'LUU_TRU') {
      await http.post(`/du-an-mau/${existing.id}/bat-dau-dung`).expect(201);
      status = 'DANG_DUNG';
    }
    const parsed = ProjectTemplateContent.safeParse(existing.content);
    if (!parsed.success || stable(parsed.data) !== stable(sample.noiDung)) {
      await http.put(`/du-an-mau/${existing.id}`, {
        ten: sample.ten, moTa: sample.moTa, linhVuc: sample.linhVuc, noiDung: sample.noiDung,
      }).expect(200);
    }
    if (status !== 'DANG_DUNG') await http.post(`/du-an-mau/${existing.id}/bat-dau-dung`).expect(201);
    return existing.id;
  }

  it('mỗi mẫu tạo được hai dự án khác mã; cùng mã thì từ chối; không có hợp đồng', async () => {
    const http = api(t.app, admin);
    for (const sample of readSampleTemplates()) {
      const templateId = await ensureReady(sample);
      const firstCode = uniq('DA');
      const secondCode = uniq('DA');
      const first = await http.post(`/du-an-mau/${templateId}/tao-du-an`, {
        ma: firstCode, ten: `Dự án từ ${sample.ma}`, ngayKhoiCong: '2026-12-07',
      }).expect(201);
      const second = await http.post(`/du-an-mau/${templateId}/tao-du-an`, {
        ma: secondCode, ten: `Dự án từ ${sample.ma} lần 2`, ngayKhoiCong: '2026-12-07',
      }).expect(201);
      expect(first.body.duAnId).not.toBe(second.body.duAnId);
      expect(first.body).toMatchObject({
        ma: firstCode,
        mauId: templateId,
        soHangMuc: sample.noiDung.cayHangMuc.length,
        soCongViec: sample.noiDung.tienDo.congViec.length,
        soThuMuc: sample.noiDung.cayThuMuc.length,
        soHoSo: sample.noiDung.hoSoHoanThanh.length,
        soBuoc: 0,
      });
      expect(second.body.soHangMuc).toBe(sample.noiDung.cayHangMuc.length);
      const duplicate = await http.post(`/du-an-mau/${templateId}/tao-du-an`, {
        ma: firstCode, ten: 'Trùng mã', ngayKhoiCong: '2026-12-07',
      }).expect(409);
      expect(duplicate.body.message).toMatch(/Mã dự án đã có/);
      for (const body of [first.body, second.body]) {
        const schedule = await t.prisma.schedule.findUniqueOrThrow({ where: { id: body.tienDoId } });
        expect(schedule.status).toBe('NHAP');
        expect(schedule.contractId).toBeNull();
        expect(await t.prisma.scheduleTask.count({ where: { scheduleId: schedule.id } })).toBe(sample.noiDung.tienDo.congViec.length);
        expect(await t.prisma.wbsNode.count({ where: { projectId: body.duAnId } })).toBe(sample.noiDung.cayHangMuc.length);
        const folders = await t.prisma.projectFolder.findMany({ where: { projectId: body.duAnId } });
        const sampleCodes = new Set(sample.noiDung.cayThuMuc.map((folder) => folder.ma));
        const fromSample = folders.filter((folder) => folder.templateCode != null && sampleCodes.has(folder.templateCode));
        expect(fromSample).toHaveLength(sample.noiDung.cayThuMuc.length);
        expect(fromSample.every((folder) => folder.kind === 'THUONG' && folder.externalRoles.length === 0 && folder.requiredPermission === null)).toBe(true);
        // M27-1: thêm mã hồ sơ mặc định còn thiếu, không đếm tổng vì cây mẫu có thể đang được sửa ở bài khác.
        for (const code of ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15']) {
          expect(folders.some((folder) => folder.templateCode === code), code).toBe(true);
        }
        expect(await t.prisma.completionItem.count({ where: { projectId: body.duAnId } })).toBe(sample.noiDung.hoSoHoanThanh.length);
        expect(await t.prisma.contract.count({ where: { projectId: body.duAnId } })).toBe(0);
        const project = await t.prisma.project.findUniqueOrThrow({ where: { id: body.duAnId } });
        expect(project.fieldCode).toBe(sample.linhVuc);
      }
      const again = await http.post('/du-an-mau', { ma: sample.ma, ten: 'Mẫu trùng', noiDung: sample.noiDung }).expect(409);
      expect(again.body.message).toMatch(/Mã dự án mẫu đã có/);
    }
  }, 120_000);
});
