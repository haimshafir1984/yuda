-- CreateTable
CREATE TABLE "ShabbatMeal" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "date" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "invitationText" TEXT,
    "responseDays" INTEGER NOT NULL DEFAULT 2,
    "expensesAmount" REAL,
    "expensesNote" TEXT,
    "notes" TEXT,
    "createdByName" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ShabbatInvitation" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "mealId" INTEGER NOT NULL,
    "memberId" INTEGER NOT NULL,
    "token" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'INVITED',
    "invitedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    "respondedAt" DATETIME,
    "confirmedAt" DATETIME,
    "attended" BOOLEAN,
    CONSTRAINT "ShabbatInvitation_mealId_fkey" FOREIGN KEY ("mealId") REFERENCES "ShabbatMeal" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ShabbatInvitation_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ShabbatMeal_date_idx" ON "ShabbatMeal"("date");

-- CreateIndex
CREATE UNIQUE INDEX "ShabbatInvitation_token_key" ON "ShabbatInvitation"("token");

-- CreateIndex
CREATE INDEX "ShabbatInvitation_memberId_idx" ON "ShabbatInvitation"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "ShabbatInvitation_mealId_memberId_key" ON "ShabbatInvitation"("mealId", "memberId");
