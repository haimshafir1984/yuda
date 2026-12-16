-- CreateTable
CREATE TABLE "StudyVoucher" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "vendorId" INTEGER,
    "cashValue" REAL,
    "details" TEXT,
    "infoUrl" TEXT,
    "validUntil" TEXT,
    "initialStock" INTEGER,
    "maxPerMember" INTEGER,
    "stopped" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "StudyVoucherCode" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "voucherId" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "issueId" INTEGER,
    CONSTRAINT "StudyVoucherCode_voucherId_fkey" FOREIGN KEY ("voucherId") REFERENCES "StudyVoucher" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "StudyVoucherCode_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "StudyVoucherIssue" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StudyVoucherIssue" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "voucherId" INTEGER NOT NULL,
    "memberId" INTEGER NOT NULL,
    "points" INTEGER NOT NULL,
    "cashValue" REAL,
    "date" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "redeemedAt" DATETIME,
    "handlingNote" TEXT,
    "paymentId" INTEGER,
    "lastSentAt" DATETIME,
    CONSTRAINT "StudyVoucherIssue_voucherId_fkey" FOREIGN KEY ("voucherId") REFERENCES "StudyVoucher" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "StudyVoucherIssue_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "StudyVoucherPayment" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StudyVoucherPayment" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "vendorId" INTEGER NOT NULL,
    "fromDate" TEXT NOT NULL,
    "toDate" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "amount" REAL NOT NULL,
    "paidDate" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "expenseId" INTEGER,
    "createdBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "StudyVoucherCode_issueId_key" ON "StudyVoucherCode"("issueId");

-- CreateIndex
CREATE INDEX "StudyVoucherCode_voucherId_issueId_idx" ON "StudyVoucherCode"("voucherId", "issueId");

-- CreateIndex
CREATE INDEX "StudyVoucherIssue_memberId_idx" ON "StudyVoucherIssue"("memberId");

-- CreateIndex
CREATE INDEX "StudyVoucherIssue_voucherId_idx" ON "StudyVoucherIssue"("voucherId");

