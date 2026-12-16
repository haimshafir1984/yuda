-- סוציאלי הפך לתיבת סימון נפרדת מסוג הפעילות
ALTER TABLE "Workshop" ADD COLUMN "isSocial" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Workshop" SET "isSocial" = true WHERE "activityType" = 'SOCIAL';
