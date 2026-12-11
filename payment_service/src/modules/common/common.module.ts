import { Global, Module } from '@nestjs/common';
import { PaymentAuthGuard } from './auth.guard';
import { Database } from './database';
import { HealthController } from './health.controller';
import { RbacRepository } from './rbac.repository';

@Global()
@Module({
  controllers: [HealthController],
  providers: [Database, RbacRepository, PaymentAuthGuard],
  exports: [Database, RbacRepository, PaymentAuthGuard],
})
export class CommonModule {}
