-- AlterTable
ALTER TABLE "PsychologicalTreatment" ADD COLUMN "checkInDate" TEXT;
ALTER TABLE "PsychologicalTreatment" ADD COLUMN "smatReminderAt" DATETIME;
ALTER TABLE "PsychologicalTreatment" ADD COLUMN "tenLeftSentAt" DATETIME;

-- AlterTable
ALTER TABLE "TreatmentMonthlyReport" ADD COLUMN "accountingAt" DATETIME;
ALTER TABLE "TreatmentMonthlyReport" ADD COLUMN "copayDemandSentAt" DATETIME;
ALTER TABLE "TreatmentMonthlyReport" ADD COLUMN "copayLastReminderAt" DATETIME;
ALTER TABLE "TreatmentMonthlyReport" ADD COLUMN "copayOverdueAt" DATETIME;

-- CreateTable
CREATE TABLE "TreatmentFeedbackTemplate" (
    "kind" TEXT NOT NULL PRIMARY KEY,
    "questions" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "TreatmentFeedback" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "treatmentId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "questions" TEXT NOT NULL,
    "answers" TEXT,
    "sentAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastReminderAt" DATETIME,
    "overdueAt" DATETIME,
    "submittedAt" DATETIME,
    CONSTRAINT "TreatmentFeedback_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "PsychologicalTreatment" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "TreatmentFeedback_token_key" ON "TreatmentFeedback"("token");

-- CreateIndex
CREATE UNIQUE INDEX "TreatmentFeedback_treatmentId_kind_key" ON "TreatmentFeedback"("treatmentId", "kind");

