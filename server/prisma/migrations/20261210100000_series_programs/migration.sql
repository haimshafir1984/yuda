-- CreateTable
CREATE TABLE "SeriesProgram" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "coordinatorMemberId" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SeriesProgram_coordinatorMemberId_fkey" FOREIGN KEY ("coordinatorMemberId") REFERENCES "Member" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "SeriesProgram_name_key" ON "SeriesProgram"("name");

-- תכניות שכבר בשימוש באירועים קיימים, ו"החצר של יודית" שהייתה עד עכשיו רשימה קבועה בקוד
INSERT INTO "SeriesProgram" ("name", "updatedAt")
SELECT DISTINCT "seriesName", CURRENT_TIMESTAMP FROM "Workshop" WHERE "seriesName" IS NOT NULL AND TRIM("seriesName") <> '';

INSERT OR IGNORE INTO "SeriesProgram" ("name", "updatedAt") VALUES ('החצר של יודית', CURRENT_TIMESTAMP);
