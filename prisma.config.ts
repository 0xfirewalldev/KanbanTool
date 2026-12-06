import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "prisma/config";

// Load .env.local then .env when present (without failing if absent in CI/prod).
for (const file of [".env.local", ".env"]) {
  const filePath = path.resolve(process.cwd(), file);
  if (fs.existsSync(filePath)) {
    process.loadEnvFile(filePath);
  }
}

const rawMigrationUrl =
  process.env.DATABASE_URL_UNPOOLED ??
  process.env.DIRECT_URL ??
  process.env.DATABASE_URL;

// Neon scale-to-zero cold starts can take >5s; ensure a generous connect_timeout.
const migrationUrl =
  rawMigrationUrl && !rawMigrationUrl.includes("connect_timeout=")
    ? `${rawMigrationUrl}${rawMigrationUrl.includes("?") ? "&" : "?"}connect_timeout=15`
    : rawMigrationUrl;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // Prefer unpooled/direct connection for Prisma CLI migrations (Neon's pooler
    // does not support advisory locks used by `prisma migrate`).
    url: migrationUrl,
  },
});
