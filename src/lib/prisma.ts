import { PrismaClient } from "@prisma/client";

const PRODUCTION_SUPABASE_PROJECT_REF = "tdpdwyaxamdfesxeesfh";

/**
 * Development & Staging safety guard:
 * 1. Rejects any connection to the Production Supabase project when running
 *    locally or in non-production environments (VERCEL_ENV !== "production").
 * 2. Prevents uncontrolled blanket deletes (unfiltered deleteMany) on the
 *    shared Staging database.
 */
export function assertSafeDatabaseEnvironment(): void {
  const isVercelProduction = process.env.VERCEL_ENV === "production";
  if (!isVercelProduction) {
    const dbUrl = process.env.DATABASE_URL ?? "";
    const directUrl = process.env.DIRECT_URL ?? "";
    if (
      dbUrl.includes(PRODUCTION_SUPABASE_PROJECT_REF) ||
      directUrl.includes(PRODUCTION_SUPABASE_PROJECT_REF)
    ) {
      throw new Error(
        `[DB SAFETY GUARD] Refusing to connect to Production database (${PRODUCTION_SUPABASE_PROJECT_REF}) outside Vercel Production. Configure local .env to use Staging.`
      );
    }
  }
}

assertSafeDatabaseEnvironment();

declare global {
  // eslint-disable-next-line no-var
  var prisma: PrismaClient | undefined;
}

function createGuardedPrismaClient(): PrismaClient {
  const client = new PrismaClient({
    log:
      process.env.NODE_ENV === "development"
        ? ["query", "error", "warn"]
        : ["error"],
  });

  // Prohibit uncontrolled blanket deletions (unfiltered deleteMany) on shared databases
  client.$use(async (params, next) => {
    if (params.action === "deleteMany") {
      const where = params.args?.where;
      if (!where || (typeof where === "object" && Object.keys(where).length === 0)) {
        throw new Error(
          `[DB SAFETY GUARD] Unfiltered deleteMany() on model "${params.model ?? "unknown"}" is prohibited to protect shared Staging/Production data. Always scope deletions to specific test IDs.`
        );
      }
    }

    if (params.action === "executeRaw") {
      const queryText = String(params.args?.[0] ?? "").toUpperCase();
      if (
        /\bTRUNCATE\b/.test(queryText) ||
        /\bDROP\s+(TABLE|SCHEMA|DATABASE)\b/.test(queryText)
      ) {
        throw new Error(
          `[DB SAFETY GUARD] Destructive raw SQL (TRUNCATE / DROP) is prohibited on shared Staging/Production databases.`
        );
      }
    }

    return next(params);
  });

  return client;
}

export const prisma = global.prisma || createGuardedPrismaClient();

if (process.env.NODE_ENV !== "production") {
  global.prisma = prisma;
}

export default prisma;
