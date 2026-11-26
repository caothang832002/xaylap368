// Mọi kết quả API đi qua đây: đổi bigint/Decimal thành chuỗi và che trường theo quyền (docs/40 mục 5).
import { CallHandler, ExecutionContext, Injectable, NestInterceptor, StreamableFile } from '@nestjs/common';
import { map, type Observable } from 'rxjs';
import { outputContextFor, toOutput } from '../access/redaction.js';
import type { AuthedRequest } from '../auth/auth.guard.js';

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    return next.handle().pipe(
      map((body) => {
        // Tệp xuất (Excel…) đã được che trường khi tạo, xem src/access/redaction.ts.
        if (body instanceof StreamableFile || Buffer.isBuffer(body)) return body;
        return toOutput(body, outputContextFor(request.user));
      }),
    );
  }
}
