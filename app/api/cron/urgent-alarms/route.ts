import { NextResponse } from "next/server";
import { deliverTaskAlarm, dueAlarmTaskIds } from "@/lib/task-alarm";

export const runtime = "nodejs";

// The urgent-alarm scheduler, called every minute (Supabase pg_cron, see
// prisma/sql/urgent-alarm-scheduler.sql; or Vercel Cron on a Pro plan) with
// "Authorization: Bearer <CRON_SECRET>". Sends scheduled alarms that are due
// and retries immediate ones no device received (lib/task-alarm).
async function run(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const counts = { sent: 0, retrying: 0, failed: 0, skipped: 0, errors: 0 };
  for (const id of await dueAlarmTaskIds()) {
    try {
      counts[await deliverTaskAlarm(id)] += 1;
    } catch (error) {
      console.error("Urgent alarm delivery failed:", id, error);
      counts.errors += 1;
    }
  }
  return NextResponse.json(counts);
}

export const GET = run;
export const POST = run;
