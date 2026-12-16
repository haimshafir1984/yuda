-- AlterTable
ALTER TABLE "StudyClubMember" ADD COLUMN "launchBonusDate" TEXT;

-- AlterTable
ALTER TABLE "StudySeries" ADD COLUMN "pointsClosedAt" DATETIME;

-- AlterTable
ALTER TABLE "StudySeriesRegistration" ADD COLUMN "bonusDate" TEXT;
ALTER TABLE "StudySeriesRegistration" ADD COLUMN "bonusPoints" INTEGER;

ALTER TABLE "StudySeriesAttendance" ADD COLUMN "onTime" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "StudySeriesAttendance" ADD COLUMN "backOnTime" BOOLEAN NOT NULL DEFAULT false;
