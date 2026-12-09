// PL-01, docs/70: gợi ý thời tiết cho nhật ký theo tọa độ công trường. Không ghi vào nhật ký —
// người lập sửa rồi lưu như đang nhập tay. API lỗi hoặc mất mạng trả 200 kèm `loi`, không chặn.
import { Controller, Get, NotFoundException, Param, Query } from '@nestjs/common';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { loadWeather } from './weather.js';

@Controller()
export class WeatherController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/thoi-tiet')
  async forDay(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay?: string) {
    if (!zUuid.safeParse(projectId).success) throw new NotFoundException('Không tìm thấy dự án.');
    const date = parseInput(zDate, ngay);
    const project = await this.prisma.forUser(me).project.findUnique({
      where: { id: projectId },
      select: { siteLatitude: true, siteLongitude: true },
    });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    const latitude = project.siteLatitude === null ? null : Number(project.siteLatitude);
    const longitude = project.siteLongitude === null ? null : Number(project.siteLongitude);
    if (latitude === null || longitude === null || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return {
        layDuoc: false,
        sang: null,
        chieu: null,
        dem: null,
        nguon: null,
        loi: 'Dự án chưa có tọa độ công trường. Hãy nhập thời tiết bằng tay, hoặc khai báo vĩ độ và kinh độ của công trường.',
      };
    }
    const day = date.toISOString().slice(0, 10);
    return loadWeather(latitude, longitude, day);
  }
}
