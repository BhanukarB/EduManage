import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { json, urlencoded } from 'express';
import { config } from './modules/common/config';
import { PaymentErrors } from './modules/common/errors';

export const DEFAULT_JSON_LIMIT = '100kb';

export function configurePaymentApp(
  app: NestExpressApplication,
): NestExpressApplication {
  if (config.PAYMENT_TRUSTED_PROXY_CIDRS) {
    app.set('trust proxy', config.PAYMENT_TRUSTED_PROXY_CIDRS.split(','));
  }
  app.setGlobalPrefix('api/payments', { exclude: ['health'] });
  app.use(json({ limit: DEFAULT_JSON_LIMIT }));
  app.use(urlencoded({ extended: true, limit: DEFAULT_JSON_LIMIT }));
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.enableShutdownHooks();
  app.useGlobalFilters(new PaymentErrors());
  return app;
}
