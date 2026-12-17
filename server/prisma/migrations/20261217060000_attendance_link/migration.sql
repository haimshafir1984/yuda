-- CreateTable
CREATE TABLE "AttendanceLink" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "sessionId" INTEGER NOT NULL,
    "token" TEXT NOT NULL,
    "sentTo" TEXT NOT NULL,
    "createdBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    CONSTRAINT "AttendanceLink_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "WorkshopSession" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceLink_token_key" ON "AttendanceLink"("token");

-- CreateIndex
CREATE INDEX "AttendanceLink_sessionId_idx" ON "AttendanceLink"("sessionId");

