-- AlterTable
ALTER TABLE "Workshop" ADD COLUMN "familyType" TEXT;
ALTER TABLE "Workshop" ADD COLUMN "linkedWorkshopId" INTEGER;

-- AlterTable
ALTER TABLE "Registration" ADD COLUMN "approval" TEXT;
ALTER TABLE "Registration" ADD COLUMN "familyChoice" TEXT;

-- AlterTable
ALTER TABLE "ServiceRequest" ADD COLUMN "happeningDate" TEXT;
ALTER TABLE "ServiceRequest" ADD COLUMN "happeningOutcome" TEXT;

-- CreateTable
CREATE TABLE "RegistrationGuest" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "registrationId" INTEGER NOT NULL,
    "relation" TEXT NOT NULL,
    "relationOther" TEXT,
    CONSTRAINT "RegistrationGuest_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "Registration" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "GuestAttendance" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "guestId" INTEGER NOT NULL,
    "sessionId" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    CONSTRAINT "GuestAttendance_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "RegistrationGuest" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GuestAttendance_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "WorkshopSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ParentParticipant" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "workshopId" INTEGER NOT NULL,
    "memberId" INTEGER NOT NULL,
    "relation" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ParentParticipant_workshopId_fkey" FOREIGN KEY ("workshopId") REFERENCES "Workshop" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ParentParticipant_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "OutreachMark" (
    "workshopId" INTEGER NOT NULL,
    "memberId" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("workshopId", "memberId"),
    CONSTRAINT "OutreachMark_workshopId_fkey" FOREIGN KEY ("workshopId") REFERENCES "Workshop" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "OutreachMark_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- AlterTable
ALTER TABLE "Member" ADD COLUMN "familySuitable" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "RegistrationGuest_registrationId_idx" ON "RegistrationGuest"("registrationId");

-- CreateIndex
CREATE UNIQUE INDEX "GuestAttendance_guestId_sessionId_key" ON "GuestAttendance"("guestId", "sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "ParentParticipant_workshopId_memberId_relation_key" ON "ParentParticipant"("workshopId", "memberId", "relation");

