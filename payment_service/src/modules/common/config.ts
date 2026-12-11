import { z } from 'zod';

const positiveInt = (defaultValue: number): z.ZodType<number> =>
  z.coerce.number().int().positive().default(defaultValue);

const nonNegativeInt = (defaultValue: number): z.ZodType<number> =>
  z.coerce.number().int().nonnegative().default(defaultValue);

export const config = z
  .object({
    NODE_ENV: z.string().default('development'),
    PAYMENT_PORT: positiveInt(3005),
    PAYMENT_TRUSTED_PROXY_CIDRS: z.string().optional(),
    PAYMENT_RUNTIME_DATABASE_URL: z.string().optional(),
    PAYMENT_DATABASE_URL: z.string().optional(),
    DATABASE_URL: z.string().optional(),
    DB_HOST: z.string().default('localhost'),
    DB_PORT: positiveInt(5432),
    DB_NAME: z.string().default('classmanage'),
    DB_USER: z.string().default('postgres'),
    DB_PASSWORD: z.string().default(''),
    DB_POOL_MIN: nonNegativeInt(0),
    DB_POOL_MAX: positiveInt(5),
    DB_STATEMENT_TIMEOUT_MS: positiveInt(15000),
    PGSSLMODE: z.string().optional(),
    PGSSLROOTCERT: z.string().optional(),
    NODE_EXTRA_CA_CERTS: z.string().optional(),
    PAYMENT_INTERNAL_TOKEN: z.string().optional(),
    JWT_SECRET: z.string().optional(),
    JWT_ISSUER: z.string().optional(),
    JWT_AUDIENCE: z.string().optional(),
    PAYMENT_TIMEZONE: z.string().default('Asia/Kolkata'),
    PAYMENT_REMINDER_COOLDOWN_MINUTES: positiveInt(60),
  })
  .parse(process.env);

export type PaymentConfig = typeof config;
