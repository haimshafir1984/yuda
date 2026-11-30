-- CreateTable
CREATE TABLE "VendorDomain" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true
);

-- CreateTable
CREATE TABLE "Vendor" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "domainId" INTEGER,
    "description" TEXT,
    "redFlag" BOOLEAN NOT NULL DEFAULT false,
    "blackFlag" BOOLEAN NOT NULL DEFAULT false,
    "guidelinesSentAt" DATETIME,
    "createdByName" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Vendor_domainId_fkey" FOREIGN KEY ("domainId") REFERENCES "VendorDomain" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "VendorContact" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "vendorId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "phone" TEXT,
    "email" TEXT,
    CONSTRAINT "VendorContact_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- AlterTable: columns are added in place, without rebuilding existing tables
ALTER TABLE "Therapist" ADD COLUMN "vendorId" INTEGER REFERENCES "Vendor" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FileAsset" ADD COLUMN "vendorId" INTEGER REFERENCES "Vendor" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FileAsset" ADD COLUMN "therapistId" INTEGER REFERENCES "Therapist" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "FileAsset_vendorId_idx" ON "FileAsset"("vendorId");

-- CreateIndex
CREATE UNIQUE INDEX "VendorDomain_name_key" ON "VendorDomain"("name");

-- CreateIndex
CREATE INDEX "Vendor_kind_idx" ON "Vendor"("kind");

-- CreateIndex
CREATE INDEX "VendorContact_vendorId_idx" ON "VendorContact"("vendorId");

