-- CreateTable
CREATE TABLE "MutualQuestion" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "cycleId" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "MutualQuestion_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "MutualCycle" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
-- CreateTable
CREATE TABLE "MutualQuestionOption" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "questionId" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "MutualQuestionOption_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "MutualQuestion" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
-- AlterTable
ALTER TABLE "MutualCycle" ADD COLUMN "sitePublished" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MutualCycle" ADD COLUMN "registrationOpensAt" TEXT;
ALTER TABLE "MutualCycle" ADD COLUMN "applyUntil" TEXT;
ALTER TABLE "MutualCycle" ADD COLUMN "closedNote" TEXT;
ALTER TABLE "MutualCycle" ADD COLUMN "applyNote" TEXT;
ALTER TABLE "MutualCycle" ADD COLUMN "subtitle" TEXT;
ALTER TABLE "MutualCycle" ADD COLUMN "shortDescription" TEXT;
ALTER TABLE "MutualCycle" ADD COLUMN "richDescription" TEXT;
ALTER TABLE "MutualCycle" ADD COLUMN "audienceNote" TEXT;
ALTER TABLE "MutualCycle" ADD COLUMN "uniqueTrait1" TEXT;
ALTER TABLE "MutualCycle" ADD COLUMN "uniqueTrait2" TEXT;
-- CreateIndex
CREATE INDEX "MutualQuestion_cycleId_idx" ON "MutualQuestion"("cycleId");
-- CreateIndex
CREATE INDEX "MutualQuestionOption_questionId_idx" ON "MutualQuestionOption"("questionId");
