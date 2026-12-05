import { AiErrors } from './modules/common/errors';
import './env';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  app.useGlobalFilters(new AiErrors());
  await app.listen(Number(process.env.AI_PORT ?? 3004));
}
void bootstrap();
