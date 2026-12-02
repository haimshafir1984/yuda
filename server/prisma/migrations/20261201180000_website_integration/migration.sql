-- AlterTable
ALTER TABLE "Registration" ADD COLUMN "paymentAmount" REAL;
ALTER TABLE "Registration" ADD COLUMN "paymentReference" TEXT;
ALTER TABLE "Registration" ADD COLUMN "paymentReportedAt" DATETIME;

-- CreateTable
CREATE TABLE "ContactMessage" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "message" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "handledBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "ContactMessage_status_idx" ON "ContactMessage"("status");

