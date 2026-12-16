-- CreateTable
CREATE TABLE "RequestQuestion" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "requestType" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "options" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "removedAt" DATETIME
);

-- CreateIndex
CREATE INDEX "RequestQuestion_requestType_idx" ON "RequestQuestion"("requestType");

