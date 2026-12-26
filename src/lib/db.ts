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
 */
export async function ensureSqliteWal(): Promise<void> {
  if (globalForPrisma.walInitialized) return;
  try {
    await prisma.$queryRawUnsafe("PRAGMA journal_mode = WAL;");
    await prisma.$queryRawUnsafe("PRAGMA busy_timeout = 5000;");
    globalForPrisma.walInitialized = true;
  } catch {
    // Non-fatal in case another connection is initializing
  }
}
