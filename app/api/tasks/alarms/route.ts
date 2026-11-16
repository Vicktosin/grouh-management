import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { db } from "@/lib/db";

export const runtime = "nodejs";

// The signed-in person's urgent task alarms, for the Android app: it sets a
// local alarm for each one, so the phone rings at that time even when the
// app is closed (no push service needed). Due in the next 14 days, or due in
// the last 30 minutes (an immediate alert the phone hasn't rung yet).
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const staff = await db.staffMember.findUnique({ where: { userId: user.id }, select: { id: true } });
  if (!staff) return NextResponse.json({ alarms: [] });

  const now = Date.now();
  const tasks = await db.task.findMany({
    where: {
      assigneeId: staff.id,
      urgentAlert: true,
      status: { not: "completed" },
      alarmAt: { gte: new Date(now - 30 * 60 * 1000), lte: new Date(now + 14 * 24 * 60 * 60 * 1000) },
    },
    select: { id: true, title: true, alarmAt: true },
    orderBy: { alarmAt: "asc" },
    take: 100,
  });
  return NextResponse.json(
    { alarms: tasks.map((t) => ({ id: t.id, title: t.title, alarmAt: t.alarmAt!.toISOString() })) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
