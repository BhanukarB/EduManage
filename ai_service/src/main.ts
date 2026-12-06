import type { NestExpressApplication } from '@nestjs/platform-express';
import { json } from 'express';
import { AiErrors } from './modules/common/errors';
import './env';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  if (process.env.AI_TRUSTED_PROXY_CIDRS)
    app.set('trust proxy', process.env.AI_TRUSTED_PROXY_CIDRS.split(','));
  app.use('/internal/jobs', json({ limit: '2mb' }));
  app.enableShutdownHooks();
  app.useGlobalFilters(new AiErrors());
  await app.listen(Number(process.env.AI_PORT ?? 3004));
}
void bootstrap();
