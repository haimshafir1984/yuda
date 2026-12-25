-- CreateTable
CREATE TABLE "StudyAttendanceLink" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "sessionId" INTEGER NOT NULL,
    "token" TEXT NOT NULL,
    "sentTo" TEXT NOT NULL,
    "createdBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    CONSTRAINT "StudyAttendanceLink_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "StudySeriesSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
-- CreateIndex
CREATE UNIQUE INDEX "StudyAttendanceLink_token_key" ON "StudyAttendanceLink"("token");
-- CreateIndex
CREATE INDEX "StudyAttendanceLink_sessionId_idx" ON "StudyAttendanceLink"("sessionId");
