-- CreateTable
CREATE TABLE "ScholarshipReminderRequest" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "memberId" INTEGER NOT NULL,
    "requestedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" DATETIME,
    "sentCycleId" INTEGER,
    CONSTRAINT "ScholarshipReminderRequest_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ScholarshipReminderRequest_sentAt_idx" ON "ScholarshipReminderRequest"("sentAt");

-- CreateIndex
CREATE INDEX "ScholarshipReminderRequest_memberId_idx" ON "ScholarshipReminderRequest"("memberId");

