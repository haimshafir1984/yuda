-- AlterTable
ALTER TABLE "Expense" ADD COLUMN "seriesId" INTEGER;

-- AlterTable
ALTER TABLE "StudySeriesRegistration" ADD COLUMN "answers" TEXT;

-- CreateTable
CREATE TABLE "StudySeriesQuestion" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "seriesId" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "StudySeriesQuestion_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "StudySeries" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StudySeriesQuestionOption" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "questionId" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "StudySeriesQuestionOption_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "StudySeriesQuestion" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- AlterTable
ALTER TABLE "StudySeries" ADD COLUMN "registrationOpen" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "StudySeries" ADD COLUMN "excludeSeriesId" INTEGER;
ALTER TABLE "StudySeries" ADD COLUMN "lecturerFee" REAL;

-- CreateIndex
CREATE INDEX "StudySeriesQuestion_seriesId_idx" ON "StudySeriesQuestion"("seriesId");

-- CreateIndex
CREATE INDEX "StudySeriesQuestionOption_questionId_idx" ON "StudySeriesQuestionOption"("questionId");

