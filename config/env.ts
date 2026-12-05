// Checks the environment at startup, so a missing or unsafe value stops the
// server with a clear message instead of failing later on a request.
import { z } from 'zod';
import { issueMessages } from '../utils/validation.js';

const missing = (v: unknown) => v === undefined || v === '';

const envSchema = z
  .object({
    NODE_ENV: z.string().optional(),
    BASE_URL: z
      .string({
        error:
          'BASE_URL is missing (e.g. http://localhost:3000; https:// in production)',
      })
      .min(1, {
        error:
          'BASE_URL is missing (e.g. http://localhost:3000; https:// in production)',
        abort: true,
      })
      .pipe(z.url({ error: 'BASE_URL is not a valid URL', abort: true }))
      .refine((url) => !url.endsWith('/'), {
        error: 'BASE_URL must not end with a slash',
      }),
    DATABASE_URL: z
      .string({
        error:
          'DATABASE_URL is missing (e.g. postgresql://USER:PASSWORD@localhost:5432/natours)',
      })
      .min(1, {
        error:
          'DATABASE_URL is missing (e.g. postgresql://USER:PASSWORD@localhost:5432/natours)',
        abort: true,
      })
      .regex(/^postgres(ql)?:\/\//, {
        error: 'DATABASE_URL must start with postgresql://',
      }),
    JWT_SECRET: z
      .string({ error: 'JWT_SECRET must be at least 32 characters' })
      .min(32, { error: 'JWT_SECRET must be at least 32 characters' }),
    JWT_EXPIRES_IN: z
      .string({ error: 'JWT_EXPIRES_IN is missing (e.g. 90d)' })
      .min(1, { error: 'JWT_EXPIRES_IN is missing (e.g. 90d)' }),
    JWT_COOKIE_EXPIRES_IN: z
      .string({
        error: 'JWT_COOKIE_EXPIRES_IN must be a number of days (e.g. 90)',
      })
      .regex(/^\d+(\.\d+)?$/, {
        error: 'JWT_COOKIE_EXPIRES_IN must be a number of days (e.g. 90)',
      }),
    STRIPE_SECRET_KEY: z
      .string({ error: 'STRIPE_SECRET_KEY is missing (sk_test_... locally)' })
      .min(1, { error: 'STRIPE_SECRET_KEY is missing (sk_test_... locally)' }),
    STRIPE_WEBHOOK_SECRET: z
      .string({
        error:
          'STRIPE_WEBHOOK_SECRET is missing (whsec_... from stripe listen)',
      })
      .min(1, {
        error:
          'STRIPE_WEBHOOK_SECRET is missing (whsec_... from stripe listen)',
      }),
    TRUST_PROXY: z
      .string()
      .regex(/^\d*$/, {
        error: 'TRUST_PROXY must be a whole number of proxy hops (e.g. 1)',
      })
      .optional(),
  })
  .refine(
    (env) => {
      const base: unknown = env.BASE_URL;
      return !(
        env.NODE_ENV === 'production' &&
        typeof base === 'string' &&
        URL.canParse(base) &&
        new URL(base).protocol !== 'https:'
      );
    },
    {
      error: 'BASE_URL must start with https:// in production',
      // Also checked when other variables are wrong, so all problems are listed
      when: () => true,
    },
  );

// An empty variable (FOO=) counts as missing, like an unset one
const present = (env: NodeJS.ProcessEnv) =>
  Object.fromEntries(Object.entries(env).filter(([, v]) => !missing(v)));

// The problems with the environment (empty list = all good)
export const checkEnv = (env: NodeJS.ProcessEnv = process.env): string[] => {
  const result = envSchema.safeParse(present(env));
  return result.success ? [] : issueMessages(result.error);
};

// Origins allowed to send state-changing requests (also used by CORS).
export const allowedOrigins = (): string[] => {
  // The local front-end dev server is only trusted outside production
  const origins =
    process.env.NODE_ENV === 'production' ? [] : ['http://localhost:8000'];
  const base = process.env.BASE_URL;
  if (base && URL.canParse(base)) origins.push(new URL(base).origin);
  // Vercel Preview deployments have their own host, which BASE_URL cannot match
  if (process.env.VERCEL_ENV === 'preview') {
    for (const host of [
      process.env.VERCEL_URL,
      process.env.VERCEL_BRANCH_URL,
    ]) {
      if (host) origins.push(`https://${host}`);
    }
  }
  return origins;
};
