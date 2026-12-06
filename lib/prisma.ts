import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/lib/generated/prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

function createPrismaClient() {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("DATABASE_URL is required to initialize Prisma.");
  }

  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString,
      // Neon's pooler fans many client connections onto a few Postgres
      // sessions, so each process only needs a small pool. Without this the pg
      // default (10) can be multiplied across every serverless instance.
      max: 5,
      // The pg adapter defaults to no connection timeout; Neon cold starts take
      // a few hundred ms to a few seconds, so bound it instead of hanging.
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 30_000,
    }),
  });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
