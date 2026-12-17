// Thân lỗi trả ra cũng đi qua toOutput(): đổi bigint thành chuỗi và che trường theo quyền (docs/40 mục 5),
// vì lỗi kiểm tra có thể kèm dữ liệu (ví dụ bản đọc thử BOQ có đơn giá).
import { ArgumentsHost, Catch, HttpException } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { outputContextFor, toOutput } from '../access/redaction.js';
import type { AuthedRequest } from '../auth/auth.guard.js';
import { uploadErrorBody } from './upload-errors.js';

@Catch()
export class HttpExceptionFilter extends BaseExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') return;
    if (!(exception instanceof HttpException)) {
      super.catch(exception, host);
      return;
    }
    const http = host.switchToHttp();
    const request = http.getRequest<AuthedRequest>();
    const response = http.getResponse<{ status(code: number): { json(body: unknown): void } }>();
    const raw = exception.getResponse();
    // GD-24c: lỗi đọc tệp gửi lên (multer/busboy) đổi sang lời tiếng Việt (common/upload-errors.ts).
    const body = uploadErrorBody(exception) ?? (typeof raw === 'string' ? { statusCode: exception.getStatus(), message: raw } : raw);
    response.status(exception.getStatus()).json(toOutput(body, outputContextFor(request.user)));
  }
}
