-- AlterTable
ALTER TABLE "Member" ADD COLUMN "childrenCount" INTEGER;

-- AlterTable
ALTER TABLE "MediationContact" ADD COLUMN "externalMeetingId" INTEGER;
ALTER TABLE "MediationContact" ADD COLUMN "whoAttended" TEXT;

-- CreateTable
CREATE TABLE "PersonalPlan" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "memberId" INTEGER NOT NULL,
    "requestId" INTEGER,
    "socialWorker" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "subsidized" BOOLEAN NOT NULL DEFAULT true,
    "exceptionApproved" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" DATETIME,
    "plannedEndDate" DATETIME,
    "endedAt" DATETIME,
    "background" TEXT,
    "needs" TEXT,
    "externalCurrent" TEXT,
    "responses" TEXT,
    "endReason" TEXT,
    "successRating" INTEGER,
    "difficulties" TEXT,
    "whatHelped" TEXT,
    "followUpNeeded" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PersonalPlan_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Consultation" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "memberId" INTEGER NOT NULL,
    "requestId" INTEGER,
    "socialWorker" TEXT NOT NULL,
    "natures" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "startDate" DATETIME NOT NULL,
    "endDate" DATETIME,
    "endNotes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Consultation_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CareEntry" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "planId" INTEGER,
    "consultationId" INTEGER,
    "kind" TEXT NOT NULL,
    "date" DATETIME NOT NULL,
    "topics" TEXT,
    "interventions" TEXT,
    "claimTypes" TEXT,
    "needCodes" TEXT,
    "partnerName" TEXT,
    "format" TEXT,
    "duration" TEXT,
    "summary" TEXT,
    "contactName" TEXT,
    "contactRole" TEXT,
    "responseCode" TEXT,
    "author" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CareEntry_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PersonalPlan" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CareEntry_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CareReferral" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "planId" INTEGER,
    "consultationId" INTEGER,
    "orgName" TEXT NOT NULL,
    "referredAt" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REFERRED',
    "statusUpdatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CareReferral_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PersonalPlan" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CareReferral_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ExternalParentsMeeting" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "date" DATETIME NOT NULL,
    "place" TEXT,
    "facilitator" TEXT,
    "participants" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Workshop" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "subtitle" TEXT,
    "description" TEXT,
    "facilitator" TEXT,
    "format" TEXT NOT NULL,
    "startTime" TEXT,
    "endTime" TEXT,
    "isPaid" BOOLEAN NOT NULL DEFAULT false,
    "price" REAL,
    "nationalInsurance" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "registrationOpen" BOOLEAN NOT NULL DEFAULT true,
    "registrationRequired" BOOLEAN NOT NULL DEFAULT true,
    "genderRestriction" TEXT,
    "minAge" INTEGER,
    "maxAge" INTEGER,
    "requireNationalInsurance" BOOLEAN NOT NULL DEFAULT false,
    "summary" TEXT,
    "registrationMode" TEXT NOT NULL DEFAULT 'REQUIRED',
    "autoCloseRegistration" BOOLEAN NOT NULL DEFAULT false,
    "priceType" TEXT NOT NULL DEFAULT 'FIXED',
    "excludeParticipantsOfWorkshopId" INTEGER,
    "eventType" TEXT,
    "activityType" TEXT NOT NULL DEFAULT 'REGULAR',
    "fixedType" TEXT,
    "seriesName" TEXT,
    "socialType" TEXT,
    "isHoliday" BOOLEAN NOT NULL DEFAULT false,
    "isAnniversary" BOOLEAN NOT NULL DEFAULT false,
    "dayBeforeReminder" BOOLEAN NOT NULL DEFAULT false,
    "coordinatorId" INTEGER,
    "rejectMessage" TEXT,
    "closedMessage" TEXT,
    "completionMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Workshop" ("autoCloseRegistration", "closedMessage", "completionMessage", "createdAt", "description", "endTime", "eventType", "excludeParticipantsOfWorkshopId", "facilitator", "format", "genderRestriction", "id", "isPaid", "kind", "maxAge", "minAge", "name", "nationalInsurance", "price", "priceType", "registrationMode", "registrationOpen", "registrationRequired", "rejectMessage", "requireNationalInsurance", "startTime", "status", "subtitle", "summary", "updatedAt") SELECT "autoCloseRegistration", "closedMessage", "completionMessage", "createdAt", "description", "endTime", "eventType", "excludeParticipantsOfWorkshopId", "facilitator", "format", "genderRestriction", "id", "isPaid", "kind", "maxAge", "minAge", "name", "nationalInsurance", "price", "priceType", "registrationMode", "registrationOpen", "registrationRequired", "rejectMessage", "requireNationalInsurance", "startTime", "status", "subtitle", "summary", "updatedAt" FROM "Workshop";
DROP TABLE "Workshop";
ALTER TABLE "new_Workshop" RENAME TO "Workshop";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "PersonalPlan_memberId_idx" ON "PersonalPlan"("memberId");

-- CreateIndex
CREATE INDEX "PersonalPlan_status_idx" ON "PersonalPlan"("status");

-- CreateIndex
CREATE INDEX "Consultation_memberId_idx" ON "Consultation"("memberId");

-- CreateIndex
CREATE INDEX "CareEntry_planId_idx" ON "CareEntry"("planId");

-- CreateIndex
CREATE INDEX "CareEntry_consultationId_idx" ON "CareEntry"("consultationId");

-- CreateIndex
CREATE INDEX "CareReferral_planId_idx" ON "CareReferral"("planId");

-- CreateIndex
CREATE INDEX "CareReferral_consultationId_idx" ON "CareReferral"("consultationId");


-- העברת סוגי האירוע הקודמים למבנה החדש (העמודה הישנה eventType נשמרת)
UPDATE "Workshop" SET "activityType" = 'SERIES', "seriesName" = 'החצר של יודית' WHERE "eventType" = 'YODIT';
UPDATE "Workshop" SET "activityType" = 'SOCIAL', "socialType" = "eventType" WHERE "eventType" IN ('STUDENT_DAY', 'SCHOLARSHIP_FAIR');
UPDATE "Workshop" SET "activityType" = 'SOCIAL', "socialType" = 'BUREAUCRACY_HAPPENING' WHERE "eventType" = 'BUREAUCRACY';
UPDATE "Workshop" SET "activityType" = 'SOCIAL', "socialType" = 'OTHER' WHERE "eventType" = 'OTHER';
