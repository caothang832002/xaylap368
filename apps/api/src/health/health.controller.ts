import { Controller, Get } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';

export interface HealthStatus {
  ung_dung: 'chay';
  co_so_du_lieu: 'ket_noi' | 'loi';
  phien_ban: string;
}

@Controller('health')
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Get()
  async check(): Promise<HealthStatus> {
    const ok = await this.database.ping();
    return { ung_dung: 'chay', co_so_du_lieu: ok ? 'ket_noi' : 'loi', phien_ban: process.env.APP_VERSION ?? '0.1.0' };
  }
}
