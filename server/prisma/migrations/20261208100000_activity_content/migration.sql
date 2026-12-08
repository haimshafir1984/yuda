ALTER TABLE "Workshop" ADD COLUMN "facilitatorBio" TEXT;
ALTER TABLE "Workshop" ADD COLUMN "facilitatorLink" TEXT;
ALTER TABLE "Workshop" ADD COLUMN "facilitatorIsMember" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Workshop" ADD COLUMN "location" TEXT;
ALTER TABLE "Workshop" ADD COLUMN "audienceNote" TEXT;
ALTER TABLE "Workshop" ADD COLUMN "imageFileId" INTEGER;
ALTER TABLE "Workshop" ADD COLUMN "facilitatorImageFileId" INTEGER;
