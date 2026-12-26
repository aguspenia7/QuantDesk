import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  walInitialized?: boolean;
};

function buildDatasourceUrl(): string | undefined {
  const raw = process.env.DATABASE_URL;
  if (!raw) return undefined;

  // On serverless Postgres (Vercel + Prisma Postgres / Neon), cap pool to 1 connection per lambda
  // so concurrent API routes never exhaust the free-tier max connection limit.
  if (
    process.env.VERCEL === "1" &&
    (raw.startsWith("postgres://") || raw.startsWith("postgresql://")) &&
    !raw.includes("connection_limit=")
  ) {
    const sep = raw.includes("?") ? "&" : "?";
    return `${raw}${sep}connection_limit=1&pool_timeout=20`;
  }
  return raw;
}

const datasourceUrl = buildDatasourceUrl();

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(datasourceUrl ? { datasources: { db: { url: datasourceUrl } } } : {}),
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

// Always cache singleton on globalThis (both dev and warm serverless production instances)
globalForPrisma.prisma = prisma;

/**
 * Enables SQLite WAL mode once per process so background updates
 * and concurrent UI reads never contend on file locks.
 * Automatically skipped when connected to PostgreSQL (e.g. Vercel).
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
