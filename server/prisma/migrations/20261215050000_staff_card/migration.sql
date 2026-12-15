-- AlterTable
ALTER TABLE "AppUser" ADD COLUMN "staffMemberId" INTEGER;
ALTER TABLE "AppUser" ADD COLUMN "staffNotes" TEXT;

-- AlterTable
ALTER TABLE "FileAsset" ADD COLUMN "staffId" INTEGER;
