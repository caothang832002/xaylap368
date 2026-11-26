import type { INestApplication } from '@nestjs/common';

/** Tiền tố chung cho mọi API, để web và máy chủ dùng chung một tên miền. */
export const API_PREFIX = 'api';

/** Cấu hình dùng chung cho máy chủ thật và bài kiểm thử. */
export function configureApp(app: INestApplication): INestApplication {
  app.setGlobalPrefix(API_PREFIX);
  app.enableShutdownHooks();
  return app;
}
