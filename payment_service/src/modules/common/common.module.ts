import { Global, Module } from '@nestjs/common';
import { AuthGuard } from './auth.guard';
import { Database } from './database';
import { HealthController } from './health.controller';
import { PermissionGuard } from './permission.guard';
import { RbacRepository } from './rbac.repository';

@Global()
@Module({
  controllers: [HealthController],
  providers: [Database, RbacRepository, AuthGuard, PermissionGuard],
  exports: [Database, RbacRepository, AuthGuard, PermissionGuard],
})
export class CommonModule {}
