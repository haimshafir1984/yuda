ALTER TABLE "ScholarshipCycle" ADD COLUMN "sitePublished" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ScholarshipCycle" ADD COLUMN "registrationOpensAt" TEXT;
ALTER TABLE "ScholarshipCycle" ADD COLUMN "closedNote" TEXT;
ALTER TABLE "ScholarshipCycle" ADD COLUMN "applyUntil" TEXT;
ALTER TABLE "ScholarshipCycle" ADD COLUMN "seats" INTEGER;
ALTER TABLE "ScholarshipCycle" ADD COLUMN "applyNote" TEXT;
UPDATE "ScholarshipCycle" SET "sitePublished" = true WHERE "registrationOpen" = true;
