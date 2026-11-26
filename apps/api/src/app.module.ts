import { Module } from '@nestjs/common';
import { DatabaseService } from './db/database.service';
import { HealthController } from './health/health.controller';

@Module({
  controllers: [HealthController],
  providers: [DatabaseService],
  exports: [DatabaseService],
})
export class AppModule {}
