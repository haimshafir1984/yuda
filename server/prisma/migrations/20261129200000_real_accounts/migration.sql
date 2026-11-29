-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    "revokedAt" DATETIME,
    "ip" TEXT,
    "userAgent" TEXT,
    CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AppUser" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AccessLog" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" INTEGER,
    "userName" TEXT,
    "role" TEXT,
    "method" TEXT,
    "path" TEXT,
    "status" INTEGER,
    "ip" TEXT,
    "event" TEXT,
    "detail" TEXT
);

-- AlterTable
ALTER TABLE "AppUser" ADD COLUMN "email" TEXT;

-- AlterTable
ALTER TABLE "AppUser" ADD COLUMN "phone" TEXT;

-- AlterTable
ALTER TABLE "AppUser" ADD COLUMN "passwordHash" TEXT;

-- AlterTable
ALTER TABLE "AppUser" ADD COLUMN "totpSecret" TEXT;

-- AlterTable
ALTER TABLE "AppUser" ADD COLUMN "totpEnabledAt" DATETIME;

-- AlterTable
ALTER TABLE "AppUser" ADD COLUMN "totpLastStep" INTEGER;

-- AlterTable
ALTER TABLE "AppUser" ADD COLUMN "recoveryCodes" TEXT;

-- AlterTable
ALTER TABLE "AppUser" ADD COLUMN "failedAttempts" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "AppUser" ADD COLUMN "lockedUntil" DATETIME;

-- AlterTable
ALTER TABLE "AppUser" ADD COLUMN "lastLoginAt" DATETIME;

-- AlterTable
ALTER TABLE "AppUser" ADD COLUMN "inviteTokenHash" TEXT;

-- AlterTable
ALTER TABLE "AppUser" ADD COLUMN "inviteExpiresAt" DATETIME;

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "AccessLog_at_idx" ON "AccessLog"("at");

-- CreateIndex
CREATE INDEX "AccessLog_userId_at_idx" ON "AccessLog"("userId", "at");


-- CreateIndex
CREATE UNIQUE INDEX "AppUser_email_key" ON "AppUser"("email");

-- CreateIndex
CREATE UNIQUE INDEX "AppUser_inviteTokenHash_key" ON "AppUser"("inviteTokenHash");
