-- CreateTable
CREATE TABLE "ScholarshipCycle" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "weekday" INTEGER,
    "startDate" TEXT,
    "endDate" TEXT,
    "status" TEXT NOT NULL DEFAULT 'UPCOMING',
    "nationalInsurance" BOOLEAN NOT NULL DEFAULT false,
    "marketingUrl" TEXT,
    "bonusMinPercent" INTEGER,
    "bonusAmount" REAL,
    "registrationOpen" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ScholarshipLecturer" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "cycleId" INTEGER NOT NULL,
    "vendorId" INTEGER NOT NULL,
    "pricePerSession" REAL NOT NULL,
    CONSTRAINT "ScholarshipLecturer_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "ScholarshipCycle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ScholarshipLecturer_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ScholarshipSession" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "cycleId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'STUDY',
    "name" TEXT,
    "date" TEXT NOT NULL,
    "startTime" TEXT,
    "endTime" TEXT,
    "topic" TEXT,
    "vendorId" INTEGER,
    "price" REAL,
    "held" BOOLEAN,
    "paid" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "ScholarshipSession_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "ScholarshipCycle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ScholarshipSession_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ScholarshipCandidate" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "cycleId" INTEGER NOT NULL,
    "memberId" INTEGER NOT NULL,
    "answers" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "submittedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "interviewDate" TEXT,
    "interviewer" TEXT,
    "interviewNote" TEXT,
    "rejectionReason" TEXT,
    "decidedAt" DATETIME,
    "decidedByName" TEXT,
    CONSTRAINT "ScholarshipCandidate_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "ScholarshipCycle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ScholarshipCandidate_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ScholarshipParticipant" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "cycleId" INTEGER NOT NULL,
    "memberId" INTEGER NOT NULL,
    "participation" TEXT NOT NULL DEFAULT 'FULL',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "leftAt" TEXT,
    "acceptedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ScholarshipParticipant_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "ScholarshipCycle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ScholarshipParticipant_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ScholarshipAttendance" (
    "sessionId" INTEGER NOT NULL,
    "participantId" INTEGER NOT NULL,

    PRIMARY KEY ("sessionId", "participantId"),
    CONSTRAINT "ScholarshipAttendance_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ScholarshipSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ScholarshipAttendance_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "ScholarshipParticipant" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ScholarshipTask" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "cycleId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isGroup" BOOLEAN NOT NULL DEFAULT false,
    "bonusAmount" REAL,
    CONSTRAINT "ScholarshipTask_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "ScholarshipCycle" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ScholarshipSubmission" (
    "taskId" INTEGER NOT NULL,
    "participantId" INTEGER NOT NULL,

    PRIMARY KEY ("taskId", "participantId"),
    CONSTRAINT "ScholarshipSubmission_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "ScholarshipTask" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ScholarshipSubmission_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "ScholarshipParticipant" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ScholarshipLecturer_cycleId_vendorId_key" ON "ScholarshipLecturer"("cycleId", "vendorId");

-- CreateIndex
CREATE INDEX "ScholarshipSession_cycleId_date_idx" ON "ScholarshipSession"("cycleId", "date");

-- CreateIndex
CREATE INDEX "ScholarshipCandidate_memberId_idx" ON "ScholarshipCandidate"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "ScholarshipCandidate_cycleId_memberId_key" ON "ScholarshipCandidate"("cycleId", "memberId");

-- CreateIndex
CREATE INDEX "ScholarshipParticipant_memberId_idx" ON "ScholarshipParticipant"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "ScholarshipParticipant_cycleId_memberId_key" ON "ScholarshipParticipant"("cycleId", "memberId");

