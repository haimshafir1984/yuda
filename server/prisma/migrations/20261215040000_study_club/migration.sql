-- CreateTable
CREATE TABLE "StudyClubMember" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "memberId" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "joinedAt" TEXT NOT NULL,
    "leftAt" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StudyClubMember_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StudyRejectReason" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "label" TEXT NOT NULL,
    "messageText" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true
);

-- CreateTable
CREATE TABLE "StudyClubCandidate" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "memberId" INTEGER NOT NULL,
    "answers" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "submittedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" DATETIME,
    "decidedByName" TEXT,
    "rejectReasonId" INTEGER,
    "rejectionReason" TEXT,
    "lastReminderAt" DATETIME,
    CONSTRAINT "StudyClubCandidate_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StudySeries" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "season" TEXT NOT NULL,
    "weekday" INTEGER,
    "sessionsCount" INTEGER,
    "vendorId" INTEGER,
    "startDate" TEXT,
    "endDate" TEXT,
    "pageUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "minAge" INTEGER,
    "maxAge" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "StudySeriesSession" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "seriesId" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "startTime" TEXT,
    "endTime" TEXT,
    "held" BOOLEAN,
    "lecturerFee" REAL,
    CONSTRAINT "StudySeriesSession_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "StudySeries" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StudySeriesRegistration" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "seriesId" INTEGER NOT NULL,
    "memberId" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" DATETIME,
    "decidedByName" TEXT,
    "rejectionReason" TEXT,
    CONSTRAINT "StudySeriesRegistration_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "StudySeries" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StudySeriesRegistration_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StudySeriesAttendance" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "sessionId" INTEGER NOT NULL,
    "registrationId" INTEGER NOT NULL,
    CONSTRAINT "StudySeriesAttendance_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "StudySeriesSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StudySeriesAttendance_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "StudySeriesRegistration" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StudyVoteItem" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "openNow" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "StudyVoteWindow" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "itemId" INTEGER NOT NULL,
    "openedAt" TEXT NOT NULL,
    "closedAt" TEXT,
    CONSTRAINT "StudyVoteWindow_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "StudyVoteItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StudyVoteUnit" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "memberId" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "freeTitle" TEXT,
    "freeText" TEXT,
    CONSTRAINT "StudyVoteUnit_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StudyVoteChoice" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "unitId" INTEGER NOT NULL,
    "itemId" INTEGER NOT NULL,
    CONSTRAINT "StudyVoteChoice_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "StudyVoteUnit" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StudyVoteChoice_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "StudyVoteItem" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "StudyClubMember_memberId_key" ON "StudyClubMember"("memberId");

-- CreateIndex
CREATE INDEX "StudyClubCandidate_status_idx" ON "StudyClubCandidate"("status");

-- CreateIndex
CREATE UNIQUE INDEX "StudySeriesRegistration_seriesId_memberId_key" ON "StudySeriesRegistration"("seriesId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "StudySeriesAttendance_sessionId_registrationId_key" ON "StudySeriesAttendance"("sessionId", "registrationId");

-- CreateIndex
CREATE UNIQUE INDEX "StudyVoteChoice_unitId_itemId_key" ON "StudyVoteChoice"("unitId", "itemId");

