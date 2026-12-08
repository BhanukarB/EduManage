import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { RbacModule } from './modules/rbac/rbac.module';
import { UsersModule } from './modules/users/users.module';
import { OrganisationsModule } from './modules/organisations/organisations.module';
import { StorageModule } from './modules/storage/storage.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { AssessmentModule } from './modules/assessment/assessment.module';
import { MigrationsService } from './db/migrations.service';
import { DatabaseExceptionFilter } from './db/database-errors';

@Module({
  imports: [StorageModule, NotificationsModule, RbacModule, UsersModule, OrganisationsModule, AssessmentModule],
  providers: [
    MigrationsService,
    {
      provide: APP_FILTER,
      useClass: DatabaseExceptionFilter,
    },
  ],
})
export class AppModule {}
