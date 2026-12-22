-- AlterTable
ALTER TABLE "TreatmentMonthlyReport" ADD COLUMN "copayPaidAt" DATETIME;
ALTER TABLE "TreatmentMonthlyReport" ADD COLUMN "copayPayToken" TEXT;

-- CreateTable
CREATE TABLE "TreatmentCopayPayment" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "reportId" INTEGER NOT NULL,
    "ref" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "nedarimId" TEXT,
    "historyId" TEXT,
    "confirmation" TEXT,
    "lastNum" TEXT,
    "errorMessage" TEXT,
    "paidAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TreatmentCopayPayment_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "TreatmentMonthlyReport" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "TreatmentCopayPayment_ref_key" ON "TreatmentCopayPayment"("ref");

-- CreateIndex
CREATE UNIQUE INDEX "TreatmentMonthlyReport_copayPayToken_key" ON "TreatmentMonthlyReport"("copayPayToken");
