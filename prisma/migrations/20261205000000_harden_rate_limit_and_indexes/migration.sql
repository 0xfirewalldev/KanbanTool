-- CreateTable
-- IF NOT EXISTS keeps this safe for databases where the previous runtime DDL
-- already created the table.
CREATE TABLE IF NOT EXISTS "RateLimit" (
    "key" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "expireAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RateLimit_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RateLimit_expireAt_idx" ON "RateLimit"("expireAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Message_teamId_createdAt_idx" ON "Message"("teamId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Task_createdAt_idx" ON "Task"("createdAt");
