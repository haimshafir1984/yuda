-- CreateTable
CREATE TABLE "MutualCycle" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'UPCOMING',
    "scholarshipAmount" REAL NOT NULL DEFAULT 1200,
    "deductionPerAbsence" REAL NOT NULL DEFAULT 0,
    "plannedSessions" INTEGER NOT NULL DEFAULT 0,
    "capacity" INTEGER NOT NULL DEFAULT 40,
    "registrationOpen" BOOLEAN NOT NULL DEFAULT false,
    "startDate" TEXT,
    "endDate" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
-- CreateTable
CREATE TABLE "MutualSession" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "cycleId" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "topic" TEXT,
    "held" BOOLEAN,
    CONSTRAINT "MutualSession_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "MutualCycle" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
-- CreateTable
CREATE TABLE "MutualCandidate" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "cycleId" INTEGER NOT NULL,
    "memberId" INTEGER NOT NULL,
    "answers" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "submittedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rejectionReason" TEXT,
    "decidedAt" DATETIME,
    "decidedByName" TEXT,
    CONSTRAINT "MutualCandidate_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "MutualCycle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MutualCandidate_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
-- CreateTable
CREATE TABLE "MutualParticipant" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "cycleId" INTEGER NOT NULL,
    "memberId" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "leftAt" TEXT,
    "acceptedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MutualParticipant_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "MutualCycle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MutualParticipant_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
-- CreateTable
CREATE TABLE "MutualAttendance" (
    "sessionId" INTEGER NOT NULL,
    "participantId" INTEGER NOT NULL,
    PRIMARY KEY ("sessionId", "participantId"),
    CONSTRAINT "MutualAttendance_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "MutualSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MutualAttendance_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "MutualParticipant" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
-- CreateIndex
CREATE INDEX "MutualSession_cycleId_date_idx" ON "MutualSession"("cycleId", "date");
-- CreateIndex
CREATE INDEX "MutualCandidate_memberId_idx" ON "MutualCandidate"("memberId");
-- CreateIndex
CREATE UNIQUE INDEX "MutualCandidate_cycleId_memberId_key" ON "MutualCandidate"("cycleId", "memberId");
-- CreateIndex
CREATE INDEX "MutualParticipant_memberId_idx" ON "MutualParticipant"("memberId");
-- CreateIndex
CREATE UNIQUE INDEX "MutualParticipant_cycleId_memberId_key" ON "MutualParticipant"("cycleId", "memberId");
