import "dotenv/config";
import { defineConfig } from "prisma/config";

/**
 * Prisma 7 no longer reads the connection URL from `schema.prisma`, and the CLI
 * does not load `.env` on its own — hence the `dotenv/config` import above.
 *
 * Neon exposes two endpoints:
 *   DATABASE_URL  → pooled (`-pooler`) endpoint used by the app at runtime.
 *   DIRECT_URL    → unpooled endpoint, required for migrations (DDL cannot run
 *                   through a transaction-mode pooler reliably).
 *
 * `prisma generate` runs during `next build` and does not need a URL, so the
 * value is read from `process.env` rather than the throwing `env()` helper.
 */
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "",
  },
});
