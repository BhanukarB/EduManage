import './env';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configurePaymentApp } from './bootstrap';
import { config } from './modules/common/config';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });
  configurePaymentApp(app);
  await app.listen(config.PAYMENT_PORT);
}
void bootstrap();
