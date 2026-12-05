-- CreateTable
CREATE TABLE IF NOT EXISTS "TeamMember" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'member',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TeamMember_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "TeamMember_teamId_userId_key" ON "TeamMember"("teamId", "userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TeamMember_userId_idx" ON "TeamMember"("userId");

-- AddForeignKey
ALTER TABLE "TeamMember" ADD CONSTRAINT "TeamMember_teamId_fkey"
  FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMember" ADD CONSTRAINT "TeamMember_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Migrate existing implicit many-to-many rows. The implicit join table is
-- `_TeamMembers` with A = Profile id and B = Team id (alphabetical model order).
DO $$
BEGIN
  IF to_regclass('"_TeamMembers"') IS NOT NULL THEN
    INSERT INTO "TeamMember" ("id", "teamId", "userId", "role", "createdAt")
    SELECT gen_random_uuid()::text,
           m."B",
           m."A",
           CASE WHEN t."creatorId" = m."A" THEN 'owner' ELSE 'member' END,
           CURRENT_TIMESTAMP
    FROM "_TeamMembers" m
    JOIN "Team" t ON t."id" = m."B"
    ON CONFLICT ("teamId", "userId") DO NOTHING;
  END IF;
END $$;

-- The explicit team ensures the creator keeps an owner membership even if the
-- implicit table never contained that row.
INSERT INTO "TeamMember" ("id", "teamId", "userId", "role", "createdAt")
SELECT gen_random_uuid()::text, t."id", t."creatorId", 'owner', CURRENT_TIMESTAMP
FROM "Team" t
WHERE t."creatorId" IS NOT NULL
ON CONFLICT ("teamId", "userId") DO UPDATE SET "role" = 'owner';

-- DropTable (implicit many-to-many join table)
DROP TABLE IF EXISTS "_TeamMembers";
