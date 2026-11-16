import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { db } from "@/lib/db";
import { pushIsConfigured } from "@/lib/push";

export const runtime = "nodejs";

async function currentStaff() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  return db.staffMember.findUnique({ where: { userId: user.id }, select: { id: true } });
}

export async function GET() {
  const staff = await currentStaff();
  if (!staff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const subscription = await db.pushSubscription.findFirst({ where: { staffId: staff.id }, select: { id: true } });
  return NextResponse.json({ enabled: Boolean(subscription), configured: pushIsConfigured() });
}

export async function POST(request: Request) {
  const staff = await currentStaff();
  if (!staff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!pushIsConfigured()) return NextResponse.json({ error: "Push alerts are not configured on the server." }, { status: 503 });
  try {
    const subscription = await request.json();
    if (typeof subscription?.endpoint !== "string" || typeof subscription?.keys?.p256dh !== "string" || typeof subscription?.keys?.auth !== "string") {
      return NextResponse.json({ error: "Invalid push subscription." }, { status: 400 });
    }
    if (!subscription.endpoint.startsWith("https://") || subscription.endpoint.length > 2048)
      return NextResponse.json({ error: "Invalid push subscription." }, { status: 400 });
    // Android browsers are skipped for people with the Android app (lib/push).
    const isAndroid = /Android/i.test(request.headers.get("user-agent") ?? "");
    const keys = { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth, isAndroid };
    // The browser's subscription follows whoever is signed in on it now.
    await db.pushSubscription.upsert({
      where: { endpoint: subscription.endpoint },
      create: { staffId: staff.id, endpoint: subscription.endpoint, ...keys },
      update: { staffId: staff.id, ...keys },
    });
    return NextResponse.json({ enabled: true });
  } catch {
    return NextResponse.json({ error: "Could not save this device subscription." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const staff = await currentStaff();
  if (!staff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const { endpoint } = await request.json();
    if (typeof endpoint !== "string") return NextResponse.json({ error: "Invalid endpoint." }, { status: 400 });
    await db.pushSubscription.deleteMany({ where: { staffId: staff.id, endpoint } });
    return NextResponse.json({ enabled: false });
  } catch {
    return NextResponse.json({ error: "Could not remove this device." }, { status: 500 });
  }
}
