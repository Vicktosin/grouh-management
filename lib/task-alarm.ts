import { db } from "@/lib/db";
import { sendUrgentPush } from "@/lib/push";
import { sendNativeUrgentPush } from "@/lib/fcm";

// Delivers a task's urgent alarm to its assignee: the in-app incoming-task
// alert (a critical Notification), web push (PWA) and FCM (Android app).
// Used by task creation/updates (immediate alarms) and the scheduler
// (app/api/cron/urgent-alarms, every minute) for scheduled alarms and retries.
//
// No duplicates: a run first claims the task atomically (alarmClaimedAt);
// another run (an overlapping scheduler tick, or task creation racing the
// scheduler) can't claim it until that claim is released or goes stale.
// The in-app notification is created once per alarm.

export const MAX_ALARM_ATTEMPTS = 10;
const STALE_CLAIM_MS = 5 * 60 * 1000;

export type AlarmOutcome = "sent" | "retrying" | "failed" | "skipped";

const claimable = (now: Date) => ({
  urgentAlert: true,
  alarmAt: { lte: now },
  alarmSentAt: null,
  alarmFailedAt: null,
  status: { not: "completed" },
  OR: [{ alarmClaimedAt: null }, { alarmClaimedAt: { lt: new Date(now.getTime() - STALE_CLAIM_MS) } }],
});

/** Tasks whose alarm is due and not yet delivered (for the scheduler). */
export function dueAlarmTaskIds(now = new Date(), take = 100) {
  return db.task
    .findMany({ where: claimable(now), select: { id: true }, orderBy: { alarmAt: "asc" }, take })
    .then((rows) => rows.map((row) => row.id));
}

export async function deliverTaskAlarm(taskId: string, now = new Date()): Promise<AlarmOutcome> {
  const claimed = await db.task.updateMany({ where: { id: taskId, ...claimable(now) }, data: { alarmClaimedAt: now } });
  if (!claimed.count) return "skipped";

  const task = await db.task.findUnique({
    where: { id: taskId },
    select: { id: true, title: true, companyId: true, assigneeId: true, alarmAt: true, alarmAttempts: true },
  });
  if (!task) return "skipped";

  try {
    // One in-app alert per alarm (a re-armed alarm gets a new one).
    const since = task.alarmAt ?? now;
    const existing = await db.notification.findFirst({
      where: { staffId: task.assigneeId, type: "task_alarm", relatedId: task.id, createdAt: { gte: since } },
      select: { id: true },
    });
    if (!existing)
      await db.notification.create({
        data: {
          staffId: task.assigneeId,
          companyId: task.companyId,
          type: "task_alarm",
          urgency: "critical",
          title: "Urgent task",
          message: task.title,
          relatedId: task.id,
        },
      });

    const alert = { title: "Urgent task", body: task.title, taskId: task.id };
    const results = await Promise.allSettled([sendUrgentPush(task.assigneeId, alert), sendNativeUrgentPush(task.assigneeId, alert)]);
    // "Delivered" = accepted by the push service for at least one device.
    const delivered = results.some((r) => r.status === "fulfilled" && r.value.sent > 0);
    const attempts = task.alarmAttempts + 1;
    const outcome: AlarmOutcome = delivered ? "sent" : attempts >= MAX_ALARM_ATTEMPTS ? "failed" : "retrying";
    await db.task.updateMany({
      where: { id: task.id, alarmClaimedAt: now },
      data: {
        alarmClaimedAt: null,
        alarmAttempts: attempts,
        ...(outcome === "sent" && { alarmSentAt: new Date() }),
        ...(outcome === "failed" && { alarmFailedAt: new Date() }),
      },
    });
    return outcome;
  } catch (error) {
    // Release the claim so the scheduler retries it.
    await db.task.updateMany({ where: { id: task.id, alarmClaimedAt: now }, data: { alarmClaimedAt: null } }).catch(() => undefined);
    throw error;
  }
}

/** Fields that (re)arm a task's alarm: immediate when alarmAt is omitted. */
export function armAlarm(alarmAt: Date | null) {
  return {
    alarmAt: alarmAt ?? new Date(),
    alarmClaimedAt: null,
    alarmSentAt: null,
    alarmFailedAt: null,
    alarmAttempts: 0,
  };
}

export const DISARMED_ALARM = {
  alarmAt: null,
  alarmClaimedAt: null,
  alarmSentAt: null,
  alarmFailedAt: null,
  alarmAttempts: 0,
};
