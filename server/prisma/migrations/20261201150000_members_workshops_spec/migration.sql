-- AlterTable
ALTER TABLE "FileAsset" ADD COLUMN "answerMemberId" INTEGER;
ALTER TABLE "FileAsset" ADD COLUMN "answerWorkshopId" INTEGER;

-- AlterTable
ALTER TABLE "MessageTemplate" ADD COLUMN "preview" TEXT;

-- AlterTable
ALTER TABLE "RegistrationAnswer" ADD COLUMN "fileId" INTEGER;

-- AlterTable
ALTER TABLE "WorkshopFacilitator" ADD COLUMN "paymentMethod" TEXT;

-- AlterTable
ALTER TABLE "Workshop" ADD COLUMN "isInternal" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "MemberManualException" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "memberId" INTEGER NOT NULL,
    "date" DATETIME NOT NULL,
    "text" TEXT NOT NULL,
    "createdByName" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MemberManualException_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "MemberManualException_memberId_idx" ON "MemberManualException"("memberId");
