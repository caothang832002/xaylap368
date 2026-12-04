import type { INestApplication } from '@nestjs/common';
import { cameraRawBody } from './camera/camera-raw-body.js';
import { callWebhookRawBody } from './chat/call-raw-body.js';
import { WsAdapter } from '@nestjs/platform-ws';

/** Tiền tố chung cho mọi API, để web và máy chủ dùng chung một tên miền. */
export const API_PREFIX = 'api';

/** Cấu hình dùng chung cho máy chủ thật và bài kiểm thử. */
export function configureApp(app: INestApplication): INestApplication {
  // Trước init(): gắn kênh vào đúng máy chủ HTTP (M29-4, đường dẫn /api/lien-lac/kenh).
  app.useWebSocketAdapter(new WsAdapter(app));
  app.setGlobalPrefix(API_PREFIX);
  // M24-2: cổng nhận sự kiện camera cần nguyên văn thân yêu cầu để kiểm chữ ký.
  app.use(cameraRawBody);
  app.use(callWebhookRawBody);
  app.enableShutdownHooks();
  return app;
}
