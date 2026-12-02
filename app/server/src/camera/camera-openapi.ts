// M24-2 (docs/57 mục 4.1, 8): tài liệu OpenAPI của cổng nhận sự kiện, SINH TỪ lược đồ trong mã (camera-event-schema.ts)
// để hợp đồng không lệch. Gói máy phân tích (gói riêng) chỉ phụ thuộc tài liệu này. Không chứa bí mật.
import { z } from 'zod';
import { EVENT_DATA_SCHEMAS, EventBatchInput, EventInput, HeartbeatInput, CAMERA_EVENT_KINDS } from './camera-event-schema.js';
import { HEADER_ANALYZER, HEADER_EVENT_KEY, HEADER_SIGNATURE, HEADER_TIMESTAMP, MAX_BATCH_EVENTS, MAX_EVENTS_BODY_BYTES, MAX_SNAPSHOT_BYTES } from './camera-signing.js';

const schema = (s: z.ZodType) => z.toJSONSchema(s, { target: 'openapi-3.0', unrepresentable: 'any' });

export function buildCameraOpenApi() {
  const authHeaders = [
    { name: HEADER_ANALYZER, in: 'header', required: true, schema: { type: 'string' }, description: 'Mã máy phân tích.' },
    { name: HEADER_TIMESTAMP, in: 'header', required: true, schema: { type: 'string' }, description: 'Mili giây Unix; lệch quá 5 phút so với máy chủ thì bị từ chối.' },
    {
      name: HEADER_SIGNATURE,
      in: 'header',
      required: true,
      schema: { type: 'string' },
      description:
        'HMAC-SHA256 (hex) của chuỗi PHƯƠNG THỨC\\nĐƯỜNG DẪN (không có chuỗi truy vấn)\\nDẤU THỜI GIAN\\nSHA-256(thân yêu cầu, hex). Khóa ký = SHA-256(bí mật, hex). Mỗi chữ ký chỉ dùng một lần trong 10 phút.',
    },
  ];
  const errors = {
    '400': { description: 'Thân yêu cầu sai khung.' },
    '401': { description: 'Thiếu tiêu đề, chữ ký sai, dấu thời gian lệch hoặc chữ ký bị dùng lại.' },
    '403': { description: 'Máy phân tích đang tạm tắt hoặc đã thu hồi.' },
    '413': { description: 'Thân yêu cầu vượt giới hạn.' },
    '429': { description: 'Vượt giới hạn tần suất theo máy (mặc định 20 yêu cầu/giây).' },
  };
  return {
    openapi: '3.0.3',
    info: { title: 'Cổng nhận sự kiện camera — Xây lắp 368', version: '1.0.0', description: 'Máy phân tích gọi vào (chiều đi ra). Phần mềm không nhận, không lưu video; không nhận trường danh tính hay đặc trưng khuôn mặt.' },
    servers: [{ url: '/api/camera-ingest' }],
    paths: {
      '/events': {
        post: {
          summary: `Gửi lô sự kiện (tối đa ${MAX_BATCH_EVENTS} sự kiện, thân tối đa ${MAX_EVENTS_BODY_BYTES} byte)`,
          parameters: authHeaders,
          requestBody: { required: true, content: { 'application/json': { schema: schema(EventBatchInput) } } },
          responses: { '200': { description: '{ nhanMoi, daCo, loi: [{ chiSo, eventKey, loi }] } — sự kiện đúng vẫn nhận, eventKey đã có không tạo trùng.' }, ...errors },
          'x-schemaSuKien': schema(EventInput),
          'x-soLieuTheoLoai': Object.fromEntries(CAMERA_EVENT_KINDS.map((k) => [k, schema(EVENT_DATA_SCHEMAS[k])])),
        },
      },
      '/snapshots': {
        post: {
          summary: `Gửi ảnh minh chứng (JPEG/PNG, tối đa ${MAX_SNAPSHOT_BYTES} byte), thân là chính tệp ảnh`,
          parameters: [...authHeaders, { name: HEADER_EVENT_KEY, in: 'header', required: true, schema: { type: 'string' }, description: 'eventKey của sự kiện đã gửi.' }],
          requestBody: { required: true, content: { 'image/jpeg': { schema: { type: 'string', format: 'binary' } }, 'image/png': { schema: { type: 'string', format: 'binary' } } } },
          responses: { '200': { description: '{ id, sha256, daCo }' }, '404': { description: 'Chưa có sự kiện.' }, '415': { description: 'Không phải ảnh JPEG/PNG thật.' }, '422': { description: 'Quá 3 ảnh cho một sự kiện.' }, ...errors },
        },
      },
      '/heartbeat': {
        post: {
          summary: 'Gửi nhịp (tải máy, tín hiệu từng camera, số sự kiện đang chờ gửi)',
          parameters: authHeaders,
          requestBody: { required: true, content: { 'application/json': { schema: schema(HeartbeatInput) } } },
          responses: { '200': { description: '{ nhan, thoiDiemMayChu }' }, ...errors },
        },
      },
      '/config': {
        get: {
          summary: 'Lấy cấu hình của chính máy gọi (camera, thời kỳ, vùng hiện hành, lịch chụp, ngưỡng). Không có mật khẩu, tài khoản, IP hay địa chỉ luồng.',
          parameters: authHeaders,
          responses: { '200': { description: 'Cấu hình.' }, ...errors },
        },
      },
    },
  };
}
