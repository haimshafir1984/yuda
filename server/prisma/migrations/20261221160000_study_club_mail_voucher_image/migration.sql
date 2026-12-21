-- AlterTable
ALTER TABLE "StudyVoucher" ADD COLUMN "imageFileId" INTEGER;

-- CreateTable
CREATE TABLE "StudyClubMail" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "kind" TEXT NOT NULL,
    "subject" TEXT,
    "text" TEXT,
    "sentCount" INTEGER NOT NULL,
    "totalCount" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
