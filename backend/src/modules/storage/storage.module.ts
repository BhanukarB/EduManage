import { Global, Module } from '@nestjs/common';
import { S3Client } from '@aws-sdk/client-s3';
import { AuthModule } from '../auth/auth.module';
import { RbacModule } from '../rbac/rbac.module';
import { StorageController } from './storage.controller';
import { StorageRepository } from './storage.repository';
import { S3_CLIENT, StorageService } from './storage.service';

@Global()
@Module({
  imports: [AuthModule, RbacModule],
  controllers: [StorageController],
  providers: [
    {
      provide: S3_CLIENT,
      useFactory: (): S3Client => {
        const region = process.env.AWS_REGION?.trim() || 'ap-southeast-2';
        return new S3Client({ region });
      },
    },
    StorageRepository,
    StorageService,
  ],
  exports: [StorageService],
})
export class StorageModule {}
