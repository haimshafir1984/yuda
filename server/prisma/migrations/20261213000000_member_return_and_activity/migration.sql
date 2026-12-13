-- AlterTable
ALTER TABLE "Member" ADD COLUMN "activityConfirmedAt" DATETIME;
ALTER TABLE "Member" ADD COLUMN "inactiveReason" TEXT;

-- AlterTable
ALTER TABLE "MemberRemoval" ADD COLUMN "contactContent" TEXT;
ALTER TABLE "MemberRemoval" ADD COLUMN "contactDate" DATETIME;
ALTER TABLE "MemberRemoval" ADD COLUMN "contactMethod" TEXT;
ALTER TABLE "MemberRemoval" ADD COLUMN "contactedPerson" TEXT;
ALTER TABLE "MemberRemoval" ADD COLUMN "returnConditions" TEXT;

