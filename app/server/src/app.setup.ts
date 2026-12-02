import type { INestApplication } from '@nestjs/common';
import { cameraRawBody } from './camera/camera-raw-body.js';

/** Tiền tố chung cho mọi API, để web và máy chủ dùng chung một tên miền. */
export const API_PREFIX = 'api';

/** Cấu hình dùng chung cho máy chủ thật và bài kiểm thử. */
export function configureApp(app: INestApplication): INestApplication {
  app.setGlobalPrefix(API_PREFIX);
  // M24-2: cổng nhận sự kiện camera cần nguyên văn thân yêu cầu để kiểm chữ ký.
  app.use(cameraRawBody);
  app.enableShutdownHooks();
  return app;
}
