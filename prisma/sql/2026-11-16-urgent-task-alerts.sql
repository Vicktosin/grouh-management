-- Urgent task alerts (additive only: new tables and nullable/defaulted
-- columns; nothing is dropped or rewritten). Safe to run more than once.
-- Apply with: node scripts/apply-sql.mjs prisma/sql/2026-11-16-urgent-task-alerts.sql

ALTER TABLE "Task" ADD COLUMN IF NOT EXISTS "urgentAlert" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Task" ADD COLUMN IF NOT EXISTS "alarmAt" TIMESTAMP(3);
ALTER TABLE "Task" ADD COLUMN IF NOT EXISTS "alarmClaimedAt" TIMESTAMP(3);
ALTER TABLE "Task" ADD COLUMN IF NOT EXISTS "alarmSentAt" TIMESTAMP(3);
ALTER TABLE "Task" ADD COLUMN IF NOT EXISTS "alarmAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Task" ADD COLUMN IF NOT EXISTS "alarmFailedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "Task_alarm_due_idx" ON "Task" ("alarmAt") WHERE "urgentAlert" = true AND "alarmSentAt" IS NULL;

CREATE TABLE IF NOT EXISTS "PushSubscription" (
  "id" TEXT NOT NULL,
  "staffId" TEXT NOT NULL,
  "endpoint" TEXT NOT NULL,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "isAndroid" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PushSubscription_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "StaffMember"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");

CREATE TABLE IF NOT EXISTS "FcmDevice" (
  "id" TEXT NOT NULL,
  "staffId" TEXT NOT NULL,
  "token" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FcmDevice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FcmDevice_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "StaffMember"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FcmDevice_token_key" ON "FcmDevice"("token");
