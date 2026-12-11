import { z } from 'zod';

const positiveInt = (defaultValue: number): z.ZodType<number> =>
  z.coerce.number().int().positive().default(defaultValue);

const nonNegativeInt = (defaultValue: number): z.ZodType<number> =>
  z.coerce.number().int().nonnegative().default(defaultValue);

export const config = z
  .object({
    PAYMENT_PORT: positiveInt(3005),
    PAYMENT_TRUSTED_PROXY_CIDRS: z.string().optional(),
    PAYMENT_DATABASE_URL: z.string().optional(),
    DATABASE_URL: z.string().optional(),
    DB_HOST: z.string().default('localhost'),
    DB_PORT: positiveInt(5432),
    DB_NAME: z.string().default('classmanage'),
    DB_USER: z.string().default('postgres'),
    DB_PASSWORD: z.string().default(''),
    DB_POOL_MIN: nonNegativeInt(0),
    DB_POOL_MAX: positiveInt(5),
    PAYMENT_INTERNAL_TOKEN: z.string().optional(),
    JWT_SECRET: z.string().optional(),
    PAYMENT_TIMEZONE: z.string().default('Asia/Kolkata'),
    PAYMENT_REMINDER_COOLDOWN_MINUTES: positiveInt(60),
  })
  .parse(process.env);

export type PaymentConfig = typeof config;
