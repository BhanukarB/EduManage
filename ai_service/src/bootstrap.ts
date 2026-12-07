import type { NestExpressApplication } from '@nestjs/platform-express';
import { json, urlencoded } from 'express';
import { AiErrors } from './modules/common/errors';

export const INTERNAL_JOBS_JSON_LIMIT = '2mb';
export const DEFAULT_JSON_LIMIT = '100kb';

export function configureAiApp(
  app: NestExpressApplication,
): NestExpressApplication {
  if (process.env.AI_TRUSTED_PROXY_CIDRS)
    app.set('trust proxy', process.env.AI_TRUSTED_PROXY_CIDRS.split(','));
  app.use('/internal/jobs', json({ limit: INTERNAL_JOBS_JSON_LIMIT }));
  app.use(json({ limit: DEFAULT_JSON_LIMIT }));
  app.use(urlencoded({ extended: true, limit: DEFAULT_JSON_LIMIT }));
  app.enableShutdownHooks();
  app.useGlobalFilters(new AiErrors());
  return app;
}
