-- AlterTable
ALTER TABLE "PsychologicalTreatment" ADD COLUMN "smatReferralDate" TEXT;

-- AlterTable
ALTER TABLE "TreatmentMonthlyReport" ADD COLUMN "paymentRequestFileId" INTEGER;
ALTER TABLE "TreatmentMonthlyReport" ADD COLUMN "reportedTherapistName" TEXT;
ALTER TABLE "TreatmentMonthlyReport" ADD COLUMN "requestId" INTEGER;

-- CreateTable
CREATE TABLE "TreatmentIntake" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "memberId" INTEGER NOT NULL,
    "socialWorker" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "familyBackground" TEXT,
    "physicalHealth" TEXT,
    "mentalHealth" TEXT,
    "therapyHistory" TEXT,
    "sexualAbuse" TEXT,
    "selfHarm" TEXT,
    "activeAddiction" TEXT,
    "referralReason" TEXT,
    "niDisability" BOOLEAN,
    "rehabBasket" BOOLEAN,
    "hmo" TEXT,
    "therapistRequests" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "treatmentId" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TreatmentIntake_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "TreatmentIntake_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "PsychologicalTreatment" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "FileAsset" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "category" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storedName" TEXT NOT NULL,
    "treatmentId" INTEGER,
    "intakeId" INTEGER,
    "requestId" INTEGER,
    "uploadedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FileAsset_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "PsychologicalTreatment" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "FileAsset_intakeId_fkey" FOREIGN KEY ("intakeId") REFERENCES "TreatmentIntake" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TherapistReportRequest" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "therapistId" INTEGER,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "token" TEXT NOT NULL,
    "sentTo" TEXT,
    "submittedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "TreatmentIntake_memberId_idx" ON "TreatmentIntake"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "FileAsset_storedName_key" ON "FileAsset"("storedName");

-- CreateIndex
CREATE INDEX "FileAsset_treatmentId_idx" ON "FileAsset"("treatmentId");

-- CreateIndex
CREATE INDEX "FileAsset_intakeId_idx" ON "FileAsset"("intakeId");

-- CreateIndex
CREATE UNIQUE INDEX "TherapistReportRequest_key_key" ON "TherapistReportRequest"("key");

-- CreateIndex
CREATE UNIQUE INDEX "TherapistReportRequest_token_key" ON "TherapistReportRequest"("token");

