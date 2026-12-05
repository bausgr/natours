import { defineConfig } from 'prisma/config';

// Prisma 7 does not load .env on its own. Ignore a missing file so
// `prisma generate` still works on a fresh install (postinstall).
try {
  process.loadEnvFile();
} catch {
  // no .env file
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // Empty string (not a throw) when unset, so `prisma generate` works without it.
    // DIRECT_URL (direct connection) is preferred for migrations when set.
    url: process.env.DIRECT_URL || process.env.DATABASE_URL || '',
  },
});
