-- AlterTable
ALTER TABLE "AppUser" ADD COLUMN "jobTitle" TEXT;
ALTER TABLE "AppUser" ADD COLUMN "systemAccess" BOOLEAN NOT NULL DEFAULT true;
