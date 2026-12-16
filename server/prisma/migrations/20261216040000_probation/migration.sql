-- CreateTable
CREATE TABLE "MemberProbation" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "memberId" INTEGER NOT NULL,
    "startDate" DATETIME NOT NULL,
    "workshopId" INTEGER,
    "seriesName" TEXT,
    "activityText" TEXT,
    "note" TEXT,
    "startedBy" TEXT,
    "endedAt" DATETIME,
    "endedBy" TEXT,
    "endNote" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MemberProbation_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MemberProbationNote" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "probationId" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "author" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MemberProbationNote_probationId_fkey" FOREIGN KEY ("probationId") REFERENCES "MemberProbation" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "MemberProbation_memberId_endedAt_idx" ON "MemberProbation"("memberId", "endedAt");

-- CreateIndex
CREATE INDEX "MemberProbationNote_probationId_idx" ON "MemberProbationNote"("probationId");

