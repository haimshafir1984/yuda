-- CreateTable
CREATE TABLE "FinancialBody" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true
);

-- CreateTable
CREATE TABLE "ExpenseSubcategory" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "category" TEXT NOT NULL,
    "groupName" TEXT,
    "name" TEXT NOT NULL,
    "systemKey" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true
);

-- CreateTable
CREATE TABLE "ExpenseOrder" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "ordererId" INTEGER,
    "ordererName" TEXT NOT NULL,
    "subcategoryId" INTEGER NOT NULL,
    "workshopId" INTEGER,
    "memberId" INTEGER,
    "vendorId" INTEGER,
    "newVendorName" TEXT,
    "newVendorContact" TEXT,
    "newVendorPhone" TEXT,
    "businessName" TEXT,
    "details" TEXT,
    "arrangement" TEXT,
    "arrangementEmail" TEXT,
    "arrangementNote" TEXT,
    "approvedByText" TEXT,
    "rejectReason" TEXT,
    "decidedByName" TEXT,
    "decidedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "ExpenseOrderLine" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "orderId" INTEGER NOT NULL,
    "sessionId" INTEGER,
    "month" TEXT,
    "amount" REAL NOT NULL,
    CONSTRAINT "ExpenseOrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "ExpenseOrder" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "month" TEXT NOT NULL,
    "dueDate" TEXT NOT NULL,
    "paidDate" TEXT,
    "amount" REAL,
    "subcategoryId" INTEGER NOT NULL,
    "volunteerAreaId" INTEGER,
    "description" TEXT,
    "workshopId" INTEGER,
    "sessionId" INTEGER,
    "memberId" INTEGER,
    "treatmentId" INTEGER,
    "therapistReportId" INTEGER,
    "orderId" INTEGER,
    "recurringId" INTEGER,
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "payeeType" TEXT NOT NULL,
    "vendorId" INTEGER,
    "payeeName" TEXT NOT NULL,
    "ordererName" TEXT,
    "bodyId" INTEGER,
    "method" TEXT,
    "payerName" TEXT,
    "checkNumber" TEXT,
    "notes" TEXT,
    "cancelledAt" DATETIME,
    "cancelReason" TEXT,
    "createdByName" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "RecurringExpense" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "subcategoryId" INTEGER NOT NULL,
    "description" TEXT,
    "vendorId" INTEGER,
    "payeeName" TEXT NOT NULL,
    "bodyId" INTEGER,
    "method" TEXT,
    "amount" REAL,
    "everyMonths" INTEGER NOT NULL DEFAULT 1,
    "startMonth" TEXT NOT NULL,
    "dayOfMonth" INTEGER NOT NULL DEFAULT 18,
    "active" BOOLEAN NOT NULL DEFAULT true
);

-- CreateTable
CREATE TABLE "WorkshopFacilitator" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "workshopId" INTEGER NOT NULL,
    "vendorId" INTEGER NOT NULL,
    "sessionRate" REAL
);

-- AlterTable: columns are added in place, without rebuilding the existing table
ALTER TABLE "FileAsset" ADD COLUMN "expenseId" INTEGER REFERENCES "Expense" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FileAsset" ADD COLUMN "orderId" INTEGER REFERENCES "ExpenseOrder" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "FileAsset_expenseId_idx" ON "FileAsset"("expenseId");

-- CreateIndex
CREATE INDEX "FileAsset_orderId_idx" ON "FileAsset"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialBody_name_key" ON "FinancialBody"("name");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseSubcategory_systemKey_key" ON "ExpenseSubcategory"("systemKey");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseSubcategory_category_name_key" ON "ExpenseSubcategory"("category", "name");

-- CreateIndex
CREATE INDEX "ExpenseOrder_status_idx" ON "ExpenseOrder"("status");

-- CreateIndex
CREATE INDEX "ExpenseOrder_ordererId_idx" ON "ExpenseOrder"("ordererId");

-- CreateIndex
CREATE INDEX "ExpenseOrderLine_orderId_idx" ON "ExpenseOrderLine"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_therapistReportId_key" ON "Expense"("therapistReportId");

-- CreateIndex
CREATE INDEX "Expense_dueDate_idx" ON "Expense"("dueDate");

-- CreateIndex
CREATE INDEX "Expense_vendorId_idx" ON "Expense"("vendorId");

-- CreateIndex
CREATE INDEX "Expense_workshopId_idx" ON "Expense"("workshopId");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_recurringId_month_key" ON "Expense"("recurringId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "WorkshopFacilitator_workshopId_vendorId_key" ON "WorkshopFacilitator"("workshopId", "vendorId");

