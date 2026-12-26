import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  walInitialized?: boolean;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

/**
 * Enables SQLite WAL mode once per process so background updates
 * and concurrent UI reads never contend on file locks.
 * Automatically skipped when connected to PostgreSQL (e.g. Vercel/Neon).
 */
export async function ensureSqliteWal(): Promise<void> {
  if (globalForPrisma.walInitialized) return;
  const dbUrl = process.env.DATABASE_URL || "";
  if (!dbUrl.startsWith("file:")) {
    globalForPrisma.walInitialized = true;
    return;
  }
  try {
    await prisma.$queryRawUnsafe("PRAGMA journal_mode = WAL;");
    await prisma.$queryRawUnsafe("PRAGMA busy_timeout = 5000;");
    globalForPrisma.walInitialized = true;
  } catch {
    // Non-fatal in case another connection is initializing
  }
}
