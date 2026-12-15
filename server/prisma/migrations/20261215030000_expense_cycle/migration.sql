ALTER TABLE "Expense" ADD COLUMN "cycleId" INTEGER;
ALTER TABLE "Expense" ADD COLUMN "cycleSessionId" INTEGER;
ALTER TABLE "Expense" ADD COLUMN "cycleKind" TEXT;
CREATE INDEX "Expense_cycleId_idx" ON "Expense"("cycleId");
