-- CreateTable
CREATE TABLE "ScholarshipQuestion" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "cycleId" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "ScholarshipQuestion_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "ScholarshipCycle" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ScholarshipQuestionOption" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "questionId" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "ScholarshipQuestionOption_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "ScholarshipQuestion" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ScholarshipQuestion_cycleId_idx" ON "ScholarshipQuestion"("cycleId");

-- CreateIndex
CREATE INDEX "ScholarshipQuestionOption_questionId_idx" ON "ScholarshipQuestionOption"("questionId");
