// PostgreSQL through Prisma 7. One client per process, created on first use,
// so modules can be imported (e.g. by tests) without a database.
import { createPrisma } from '../src/db.js';
import type { PrismaClient } from '../generated/prisma/client.js';

let prisma: PrismaClient | undefined;

export const getPrisma = (): PrismaClient => {
  // Vercel: the pooled URL at runtime; locally only DATABASE_URL is set
  prisma ??= createPrisma(
    process.env.DATABASE_URL_POOLED || process.env.DATABASE_URL || '',
  );
  return prisma;
};

const connectDB = async () => {
  try {
    const client = getPrisma();
    await client.$connect();
    await client.$queryRaw`SELECT 1`; // fail fast if the database is unreachable
    console.log('PostgreSQL connected successfully ✅');
  } catch (err) {
    console.error(
      'PostgreSQL connection error:',
      err instanceof Error ? err.message : err,
    );
    process.exit(1); // Exit process if DB is critical for your app
  }
};

// Handle process termination gracefully
process.on('SIGINT', () => {
  void (async () => {
    if (prisma) await prisma.$disconnect();
    console.log('PostgreSQL connection closed due to app termination');
    process.exit(0);
  })();
});

export default connectDB;
