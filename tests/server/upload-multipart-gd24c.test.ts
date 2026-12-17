// GD-24c (Zalo nhóm Xây lắp 368, Phi Vt 17/12 — mục 8d): báo sự cố trên điện thoại, ảnh sự cố "Không gửi được · Multipart: Unexpected end of form".
// Tái hiện phía máy chủ: báo sự cố (JSON) rồi gửi ảnh qua POST /tep như hàng đợi an toàn của điện thoại.
// - Biểu mẫu nhiều phần hợp lệ có ảnh: nhận, gắn vào sự cố.
// - Thân rỗng (Safari/iOS 26.5 gửi tệp đọc lại từ IndexedDB với Content-Length: 0 — WebKit bug 319985) hoặc thân bị cắt giữa chừng:
//   busboy báo "Unexpected end of form". Máy chủ vẫn trả 400 nhưng lời báo phải là tiếng Việt dễ hiểu, có mã để giao diện nhận ra,
//   không hiện câu tiếng Anh thô cho công nhân.
// Dữ liệu giả lập.
import jpeg from 'jpeg-js';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UPLOAD_INCOMPLETE_CODE } from '../../app/server/src/common/upload-errors.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

function tinyJpeg(): Buffer {
  const width = 8;
  const height = 8;
  const data = Buffer.alloc(width * height * 4, 200);
  return Buffer.from(jpeg.encode({ data, width, height }, 80).data);
}

const BOUNDARY = '----WebKitFormBoundaryGD24cGiaLap';

describe.runIf(hasDatabase)('GD-24c: gửi ảnh báo sự cố qua biểu mẫu nhiều phần', () => {
  let t: TestApp;
  let projectId: string;
  let engineer: TestUser;
  let eventId: string;

  const raw = (body: Buffer) =>
    request(t.app.getHttpServer())
      .post('/api/tep')
      .set('Authorization', `Bearer ${engineer.token}`)
      .set('Content-Type', `multipart/form-data; boundary=${BOUNDARY}`)
      .send(body);

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (GD-24c)');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const created = await api(t.app, engineer).post(`/du-an/${projectId}/an-toan/su-co`, { khoaDongBo: uniq('su-co-gd24c'), loai: 'SUYT_XAY_RA', moTa: 'Vật rơi gần lối đi (giả lập)' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    eventId = created.body.id;
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('biểu mẫu hợp lệ có ảnh: nhận và gắn vào sự cố', async () => {
    const res = await api(t.app, engineer).upload('/tep', tinyJpeg(), 'anh-su-co.jpg', { doiTuong: 'SafetyEvent', doiTuongId: eventId, guiSauMatMang: 'true' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ id: expect.any(String) });
  });

  it('thân rỗng (Content-Length: 0 như Safari/iOS gửi tệp đọc lại từ IndexedDB): 400, lời báo tiếng Việt, không có câu "Multipart"', async () => {
    const res = await raw(Buffer.alloc(0));
    expect(res.status).toBe(400);
    expect(res.body.ma).toBe(UPLOAD_INCOMPLETE_CODE);
    expect(res.body.message).toContain('Tệp gửi lên bị thiếu dữ liệu');
    expect(JSON.stringify(res.body)).not.toMatch(/Multipart|Unexpected end/);
  });

  it('thân bị cắt giữa ảnh (mất mạng giữa chừng): cùng lời báo tiếng Việt', async () => {
    const head = Buffer.from(
      `--${BOUNDARY}\r\nContent-Disposition: form-data; name="doiTuong"\r\n\r\nSafetyEvent\r\n` +
        `--${BOUNDARY}\r\nContent-Disposition: form-data; name="tep"; filename="anh.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`,
    );
    const res = await raw(Buffer.concat([head, tinyJpeg().subarray(0, 40)]));
    expect(res.status).toBe(400);
    expect(res.body.ma).toBe(UPLOAD_INCOMPLETE_CODE);
    expect(JSON.stringify(res.body)).not.toMatch(/Multipart|Unexpected end/);
  });

  it('lỗi nghiệp vụ 400 khác của /tep giữ nguyên lời báo (chỉ đổi lỗi của bộ đọc tệp)', async () => {
    const res = await api(t.app, engineer).upload('/tep', tinyJpeg(), 'anh.jpg', { doiTuong: 'KhongCo', doiTuongId: eventId });
    expect(res.status).toBe(400);
    expect(res.body.ma).toBeUndefined();
    expect(res.body.message).toContain('Không đính kèm tệp được vào "KhongCo"');
  });
});
