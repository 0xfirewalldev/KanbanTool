-- AlterTable
-- IF NOT EXISTS keeps this safe on databases where `prisma db push` already
-- added the column outside the migration history.
ALTER TABLE "Profile" ADD COLUMN IF NOT EXISTS "lastActiveAt" TIMESTAMP(3);
