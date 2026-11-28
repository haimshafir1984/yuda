-- AlterTable
ALTER TABLE "Registration" ADD COLUMN "token" TEXT;

-- CreateTable
CREATE TABLE "AttendanceConfirmation" (
    "registrationId" INTEGER NOT NULL,
    "sessionId" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("registrationId", "sessionId"),
    CONSTRAINT "AttendanceConfirmation_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "Registration" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AttendanceConfirmation_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "WorkshopSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WaitlistEntry" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "workshopId" INTEGER NOT NULL,
    "memberId" INTEGER NOT NULL,
    "answers" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WaitlistEntry_workshopId_fkey" FOREIGN KEY ("workshopId") REFERENCES "Workshop" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "WaitlistEntry_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SoonCard" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "line2" TEXT,
    "line3" TEXT,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "sentAt" DATETIME,
    "sentChannel" TEXT,
    "sentText" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "SoonInterest" (
    "cardId" INTEGER NOT NULL,
    "memberId" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("cardId", "memberId"),
    CONSTRAINT "SoonInterest_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "SoonCard" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SoonInterest_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Proposal" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "addedDate" TEXT NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "ProposalVote" (
    "proposalId" INTEGER NOT NULL,
    "memberId" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("proposalId", "memberId"),
    CONSTRAINT "ProposalVote_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "Proposal" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ProposalVote_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MemberIdea" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "memberId" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MemberIdea_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- AlterTable
ALTER TABLE "Workshop" ADD COLUMN "attendanceRequired" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Workshop" ADD COLUMN "hasAcceptance" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Workshop" ADD COLUMN "acceptanceMessage" TEXT;

-- AlterTable
ALTER TABLE "Workshop" ADD COLUMN "waitlistEnabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Workshop" ADD COLUMN "morningReminderTime" TEXT;

-- AlterTable
ALTER TABLE "Workshop" ADD COLUMN "morningReminderText" TEXT;

-- AlterTable
ALTER TABLE "Workshop" ADD COLUMN "dayBeforeTime" TEXT;

-- AlterTable
ALTER TABLE "Workshop" ADD COLUMN "dayBeforeText" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "WaitlistEntry_workshopId_memberId_key" ON "WaitlistEntry"("workshopId", "memberId");

-- CreateIndex
CREATE INDEX "ProposalVote_memberId_createdAt_idx" ON "ProposalVote"("memberId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Registration_token_key" ON "Registration"("token");

