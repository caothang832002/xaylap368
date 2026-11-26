import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthController, InitialAdminBootstrap } from './auth/auth.controller.js';
import { AuthGuard } from './auth/auth.guard.js';
import { ResponseInterceptor } from './common/response.interceptor.js';
import { HealthController } from './health/health.controller.js';
import { OrgUnitsController } from './org/org-units.controller.js';
import { PartnersController } from './partners/partners.controller.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { ProjectsController } from './projects/projects.controller.js';
import { UsersController } from './users/users.controller.js';
import { WbsController } from './wbs/wbs.controller.js';

@Module({
  imports: [PrismaModule],
  controllers: [
    HealthController,
    AuthController,
    UsersController,
    ProjectsController,
    OrgUnitsController,
    PartnersController,
    WbsController,
  ],
  providers: [
    InitialAdminBootstrap,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
  ],
})
export class AppModule {}
